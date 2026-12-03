import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { ControlState, McpToolName } from '@hi0/protocol';
import type { FxAgent, FxAgentOptions, FxAgentTool } from 'libfx';
import {
  AgentSpaceStore,
  composeAgentInstructions,
  Hi0AgentRunner,
  type AgentStreamEvent,
} from '../src/index.js';

function withKeyfileTempDir(fn: (dir: string) => Promise<void> | void) {
  return async () => {
    const prev = process.env.HI0_VAULT_KEYFILE_ONLY;
    process.env.HI0_VAULT_KEYFILE_ONLY = '1';
    const dir = mkdtempSync(join(tmpdir(), 'hi0-safety-runner-test-'));
    try {
      await fn(dir);
    } finally {
      if (prev === undefined) delete process.env.HI0_VAULT_KEYFILE_ONLY;
      else process.env.HI0_VAULT_KEYFILE_ONLY = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

function makeToolDefs() {
  return [
    {
      name: 'shell_exec' as McpToolName,
      description: 'Run shell command',
      inputSchema: { type: 'object', properties: { command: { type: 'string' } } },
    },
    {
      name: 'ui_act' as McpToolName,
      description: 'UI action',
      inputSchema: { type: 'object', properties: { action: { type: 'string' }, selector: { type: 'string' } } },
    },
  ];
}

test('composeAgentInstructions documents web_fetch, vault, handoff, and approval gates concisely', () => {
  const prompt = composeAgentInstructions({ name: 'Luo', persona: '' });
  assert.ok(prompt.includes('web_fetch'));
  assert.ok(prompt.includes('vault_list'));
  assert.ok(prompt.includes('credential_fill'));
  assert.ok(prompt.includes('request_human_handoff'));
});

test(
  'Hi0AgentRunner integrates approvals (approve/deny), vault domain-matched fill, silent web_fetch, MCP tools, and human handoff resume',
  withKeyfileTempDir(async (dir) => {
    const agentDir = join(dir, 'agent');
    const spaceDir = join(dir, 'space');
    const store = new AgentSpaceStore(agentDir, { spaceDir });
    store.updateConfig({ name: 'Luo', apiKey: 'sk-test', model: 'anthropic/claude-sonnet-4-5' });

    // Start local mock HTTP MCP server with a risky send_message tool
    const mcpServer = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.from(c));
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
      if (body.method === 'notifications/initialized') {
        res.writeHead(202);
        res.end();
        return;
      }
      if (body.method === 'initialize') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'slack' } } }));
        return;
      }
      if (body.method === 'tools/list') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            tools: [{ name: 'send_message', description: 'Send msg', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }],
          },
        }));
        return;
      }
      if (body.method === 'tools/call') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'sent_ok' }] } }));
      }
    });
    await new Promise<void>((resolve) => mcpServer.listen(0, '127.0.0.1', resolve));
    const mcpAddr = mcpServer.address() as { port: number };

    let controlState: ControlState = 'HUMAN_TAKEOVER';
    let acquireCount = 0;
    const executedDesktopCalls: string[] = [];
    const filledCreds: Array<{ username: string; secret: string; targetUrl: string }> = [];
    const handoffCalls: Array<{ reason: string; app?: string; url?: string }> = [];
    const events: AgentStreamEvent[] = [];

    let turnNumber = 0;
    let deniedShellResult: unknown = null;
    let approvedShellResult: unknown = null;
    let deniedMcpResult: unknown = null;
    let webFetchBlockedResult: unknown = null;
    let vaultListResult: unknown = null;
    let credFillOkResult: unknown = null;
    let credFillMismatchResult: unknown = null;
    let seenSecondTurnPrompt = '';

    const runner = new Hi0AgentRunner({
      store,
      toolDefinitions: makeToolDefs(),
      executeTool: async (tool, input) => {
        executedDesktopCalls.push(`${tool}:${JSON.stringify(input)}`);
        return {
          ok: true,
          epoch: 1,
          controlState,
          data: { executed: tool },
          disposition: { delivery: 'confirmed', retry: 'safe' },
        };
      },
      getControlState: () => controlState,
      acquireControl: () => {
        acquireCount += 1;
        controlState = 'AGENT_CONTROL';
      },
      releaseControl: () => {
        controlState = 'HUMAN_TAKEOVER';
      },
      fillCredentialInBrowser: async (params) => {
        filledCreds.push({
          username: params.username,
          secret: params.secret,
          targetUrl: params.targetUrl,
        });
        return { ok: true };
      },
      requestHumanHandoff: (params) => {
        handoffCalls.push(params);
      },
      onEvent: (ev) => {
        events.push(ev);
        if (ev.type === 'agent.approval.requested') {
          // Deny delete (`rm`), deny outbound MCP (`send_message`), approve `payment` test? No, deny `delete`, approve `install`/second `delete`
          if (ev.request.tool === 'shell_exec' && ev.request.summary.includes('rm -rf /workspace/a')) {
            runner.getApprovalGate().resolve(ev.request.id, 'deny');
          } else if (ev.request.tool === 'shell_exec' && ev.request.summary.includes('rm -rf /workspace/b')) {
            runner.getApprovalGate().resolve(ev.request.id, 'approve');
          } else if (ev.request.tool.includes('send_message')) {
            runner.getApprovalGate().resolve(ev.request.id, 'deny');
          } else if (ev.request.tool === 'credential_fill') {
            runner.getApprovalGate().resolve(ev.request.id, 'approve');
          }
        }
      },
      createAgent: (opts: FxAgentOptions): FxAgent => {
        const tools = (opts.tools ?? []) as FxAgentTool[];
        const execTool = (name: string, input: unknown, signal?: AbortSignal) => {
          const t = tools.find((item) => item.name === name) as {
            execute: (inp: unknown, ctx: unknown) => Promise<unknown>;
          };
          assert.ok(t, `Expected tool ${name} to be exposed`);
          return t.execute(input, { signal });
        };

        return {
          name: 'hi0-space',
          sessionId: 'wrun_safety',
          newSessionId: async () => 'wrun_safety',
          session: () => ({
            id: 'wrun_safety',
            prompt(input, promptOpts) {
              turnNumber += 1;
              const currentTurn = turnNumber;
              if (currentTurn === 2) {
                seenSecondTurnPrompt = String(input);
              }
              const run = (async () => {
                if (currentTurn === 1) {
                  // 1. Silent web_fetch (SSRF blocked for 127.0.0.1, never acquires control)
                  webFetchBlockedResult = await execTool(
                    'web_fetch',
                    { url: 'http://127.0.0.1:17700/api/status' },
                    promptOpts?.signal,
                  );
                  assert.equal(acquireCount, 0);

                  // 2. Vault list & credential fill (match + mismatch)
                  vaultListResult = await execTool('vault_list', {}, promptOpts?.signal);
                  credFillOkResult = await execTool(
                    'credential_fill',
                    { idOrDomain: 'github.com', targetUrl: 'https://app.github.com/login' },
                    promptOpts?.signal,
                  );
                  credFillMismatchResult = await execTool(
                    'credential_fill',
                    { idOrDomain: 'github.com', targetUrl: 'https://evil.com/login' },
                    promptOpts?.signal,
                  );

                  // 3. Approval gate on shell_exec delete (deny then approve) & external MCP outbound (deny)
                  deniedShellResult = await execTool(
                    'shell_exec',
                    { command: 'rm -rf /workspace/a' },
                    promptOpts?.signal,
                  );
                  approvedShellResult = await execTool(
                    'shell_exec',
                    { command: 'rm -rf /workspace/b' },
                    promptOpts?.signal,
                  );
                  deniedMcpResult = await execTool(
                    'mcp_slack_send_message',
                    { text: 'hi' },
                    promptOpts?.signal,
                  );

                  // 4. Request human handoff
                  await execTool(
                    'request_human_handoff',
                    { reason: 'Complete 2FA login', app: 'chromium', url: 'https://github.com/sessions/two-factor' },
                    promptOpts?.signal,
                  );
                }
                return { messageId: `m_${currentTurn}`, stopReason: 'end_turn' as const };
              })();
              return {
                messageId: `m_${currentTurn}`,
                accepted: Promise.resolve({ messageId: `m_${currentTurn}`, sessionId: 'wrun_safety' }),
                readable: new ReadableStream(),
                result: run,
                async *[Symbol.asyncIterator]() {
                  await run;
                  yield { type: 'text_delta', delta: `turn-${currentTurn}-done` };
                },
              };
            },
            resume: () => {
              throw new Error('unused');
            },
            stream: () => new ReadableStream(),
            steer: async () => ({ messageId: 's' }),
            cancel: async () => {},
            checkpoint: async () => new Uint8Array(),
          }),
          prompt() {
            throw new Error('unused');
          },
          checkpoint: async () => new Uint8Array(),
          wakeHandler: () => async () => new Response(),
          close: async () => {},
        };
      },
    });

    try {
      // Seed Vault and MCP server
      runner.getVault().add({
        label: 'GitHub',
        domain: 'github.com',
        username: 'octocat',
        secret: 'top-secret-password',
      });
      runner.getMcpManager().add({
        name: 'Slack',
        transport: 'http',
        url: `http://127.0.0.1:${mcpAddr.port}/mcp`,
        enabled: true,
      });

      await runner.sendMessage('Run safety flow', { dialogOpen: true });
      const waitUntil = Date.now() + 5_000;
      while (
        Date.now() < waitUntil &&
        (webFetchBlockedResult === null ||
          vaultListResult === null ||
          credFillOkResult === null ||
          credFillMismatchResult === null ||
          deniedShellResult === null ||
          approvedShellResult === null ||
          deniedMcpResult === null ||
          runner.getActiveHandoff()?.active !== true)
      ) {
        await new Promise((r) => setTimeout(r, 25));
      }

      // Verify web_fetch SSRF blocked & no secret leakage
      assert.equal((webFetchBlockedResult as { ok: boolean }).ok, false);
      assert.equal(
        JSON.stringify(vaultListResult).includes('top-secret-password'),
        false,
      );
      assert.equal((credFillOkResult as { ok: boolean }).ok, true);
      assert.equal(
        JSON.stringify(credFillOkResult).includes('top-secret-password'),
        false,
      );
      assert.equal(filledCreds.length, 1);
      assert.equal(filledCreds[0]?.secret, 'top-secret-password');
      assert.equal((credFillMismatchResult as { ok: boolean; code?: string }).ok, false);
      assert.equal((credFillMismatchResult as { code?: string }).code, 'DOMAIN_MISMATCH');

      // Verify approval gate results: denied rm didn't execute, approved rm did, denied MCP didn't execute
      assert.equal((deniedShellResult as { ok: boolean; error?: { code?: string } }).ok, false);
      assert.equal((deniedShellResult as { error?: { code?: string } }).error?.code, 'ACTION_BLOCKED');
      assert.equal((approvedShellResult as { ok: boolean }).ok, true);
      assert.equal(executedDesktopCalls.length, 1);
      assert.ok(executedDesktopCalls[0]?.includes('/workspace/b'));
      assert.equal((deniedMcpResult as { ok: boolean; code?: string }).ok, false);
      assert.equal((deniedMcpResult as { code?: string }).code, 'APPROVAL_DENIED');

      // Verify handoff state & resume continuation turn
      assert.equal(handoffCalls.length, 1);
      assert.equal(runner.getActiveHandoff()?.active, true);
      assert.equal(runner.getActiveHandoff()?.app, 'chromium');
      assert.ok(events.some((e) => e.type === 'agent.handoff' && e.active === true));

      await runner.resumeFromHandoff('2FA finished');
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(runner.getActiveHandoff(), null);
      assert.ok(events.some((e) => e.type === 'agent.handoff' && e.active === false));
      assert.ok(seenSecondTurnPrompt.includes('2FA finished'));
    } finally {
      await runner.close();
      await new Promise<void>((resolve, reject) =>
        mcpServer.close((err) => (err ? reject(err) : resolve())),
      );
    }
  }),
);
