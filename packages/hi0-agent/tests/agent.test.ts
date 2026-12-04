import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { ControlState, McpToolName } from '@hi0/protocol';
import type { FxAgent, FxAgentOptions, FxAgentTool, FxTurnEvent } from 'libfx';
import {
  AgentSpaceStore,
  HI_TURN_PROMPT,
  Hi0AgentRunner,
  probeProvider,
} from '../src/index.js';
import type { AgentStreamEvent } from '../src/types.js';

function withTempDir(fn: (dir: string) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hi0-agent-test-'));
    try {
      await fn(dir);
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Windows SQLite file handles may finish releasing on process exit
      }
    }
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000, stepMs = 15): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

function makeToolDefs() {
  return [
    {
      name: 'app_list' as McpToolName,
      description: 'List apps',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'ui_screenshot' as McpToolName,
      description: 'Take screenshot',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'shell_exec' as McpToolName,
      description: 'Run shell command',
      inputSchema: { type: 'object', properties: { command: { type: 'string' } } },
    },
  ];
}

test(
  'AgentSpaceStore persists config securely, messages, unread inbox count, and avatar',
  withTempDir(async (dir) => {
    const store = new AgentSpaceStore(dir);
    const initial = store.getPublicConfig();
    assert.equal(initial.name, 'Zero');
    assert.equal(initial.hasApiKey, false);

    store.updateConfig({
      name: '小洛',
      model: 'openai/gpt-5',
      apiKey: 'sk-secret-12345678',
      baseUrl: 'https://openrouter.ai/api/v1/',
    });

    const pub = store.getPublicConfig();
    assert.equal(pub.name, '小洛');
    assert.equal(pub.model, 'openai/gpt-5');
    assert.equal(pub.baseUrl, 'https://openrouter.ai/api/v1');
    assert.equal(pub.providerKind, 'custom');
    assert.equal(pub.hasApiKey, true);
    assert.equal(pub.apiKeyPreview, 'sk-se••••5678');

    if (process.platform !== 'win32') {
      const mode = statSync(join(dir, 'config.json')).mode & 0o777;
      assert.equal(mode, 0o600);
    }

    store.appendMessage({
      id: 'm1',
      role: 'user',
      content: '在吗',
      createdAt: new Date().toISOString(),
      kind: 'chat',
      read: true,
    });
    store.appendMessage({
      id: 'm2',
      role: 'assistant',
      content: '我在。\n\n刚检查好桌面了。',
      createdAt: new Date().toISOString(),
      kind: 'inbox',
      read: false,
    });

    assert.equal(store.getUnreadCount(), 1);
    assert.equal(store.searchMessages('桌面').length, 1);

    store.markAllRead();
    assert.equal(store.getUnreadCount(), 0);

    const pngStub = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const savedAvatar = await store.saveAvatar(pngStub, 'image/png');
    assert.match(savedAvatar.url, /^\/api\/agent\/avatar\?v=/);
    assert.equal(store.getAvatar()?.mime, 'image/png');

    store.clearAvatar();
    assert.equal(store.getAvatar(), null);

    store.clearHistory();
    assert.equal(store.listMessages().length, 0);
  }),
);

test(
  'Hi0AgentRunner streams deltas, emits unread inbox when closed, and handles tools + control handoff',
  withTempDir(async (dir) => {
    const store = new AgentSpaceStore(dir);
    store.updateConfig({ name: 'TestAgent', apiKey: 'test-key', model: 'anthropic/claude-sonnet-4-5' });

    let controlState: ControlState = 'HUMAN_TAKEOVER';
    const controlHistory: string[] = [];
    const events: AgentStreamEvent[] = [];
    let toolResultSeenByAgent: unknown = null;

    const fakeCreateAgent = (options: FxAgentOptions): FxAgent => {
      const tools = (options.tools ?? []) as FxAgentTool[];
      return {
        name: options.name ?? 'hi0-space',
        sessionId: 'wrun_test_1',
        async newSessionId() {
          return 'wrun_test_1';
        },
        session(id) {
          return {
            id: id ?? 'wrun_test_1',
            prompt(input, promptOpts) {
              const turnEvents: FxTurnEvent[] = [];
              const resultPromise = (async () => {
                // Execute shell_exec and ui_screenshot via host tools
                const shellTool = tools.find((t) => t.name === 'shell_exec') as {
                  execute: (inp: unknown, ctx: unknown) => Promise<unknown>;
                };
                const shotTool = tools.find((t) => t.name === 'ui_screenshot') as {
                  execute: (inp: unknown, ctx: unknown) => Promise<unknown>;
                };
                if (!String(input).includes(HI_TURN_PROMPT)) {
                  await shellTool.execute({ command: 'echo ok' }, { signal: promptOpts?.signal });
                  toolResultSeenByAgent = await shotTool.execute({}, { signal: promptOpts?.signal });
                }
                return { messageId: promptOpts?.messageId ?? 'm', stopReason: 'end_turn' as const };
              })();

              return {
                messageId: promptOpts?.messageId ?? 'm',
                accepted: Promise.resolve({ messageId: 'm', sessionId: 'wrun_test_1' }),
                readable: new ReadableStream(),
                result: resultPromise,
                async *[Symbol.asyncIterator]() {
                  await resultPromise;
                  const chunks = ['第一句。\n\n', '第二句。'];
                  for (const chunk of chunks) {
                    const ev: FxTurnEvent = { type: 'text_delta', delta: chunk };
                    turnEvents.push(ev);
                    yield ev;
                  }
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
          };
        },
        prompt() {
          throw new Error('unused');
        },
        checkpoint: async () => new Uint8Array(),
        wakeHandler: () => async () => new Response(),
        async close() {},
      };
    };

    const runner = new Hi0AgentRunner({
      store,
      toolDefinitions: makeToolDefs(),
      executeTool: async (tool) => {
        controlHistory.push(`exec:${tool}:${controlState}`);
        if (tool === 'ui_screenshot') {
          return {
            ok: true,
            epoch: 1,
            controlState,
            data: { mimeType: 'image/png', base64: 'iVBORw0KGgo=' },
            disposition: { delivery: 'confirmed', retry: 'safe' },
          };
        }
        return {
          ok: true,
          epoch: 1,
          controlState,
          data: { stdout: 'ok' },
          disposition: { delivery: 'confirmed', retry: 'safe' },
        };
      },
      getControlState: () => controlState,
      acquireControl: () => {
        controlState = 'AGENT_CONTROL';
        controlHistory.push('acquire');
      },
      releaseControl: () => {
        controlState = 'HUMAN_TAKEOVER';
        controlHistory.push('release');
      },
      onEvent: (ev) => events.push(ev),
      createAgent: fakeCreateAgent,
    });

    // Dialog closed -> reply lands as unread inbox message!
    const sent = await runner.sendMessage('帮我截个图看看', { dialogOpen: false });
    assert.equal(sent.queued, false);

    // Wait for background drain to finish
    await waitFor(() => store.getUnreadCount() === 1 && controlState === 'HUMAN_TAKEOVER');

    assert.equal(controlState, 'HUMAN_TAKEOVER');
    assert.deepEqual(controlHistory, [
      'acquire',
      'exec:shell_exec:AGENT_CONTROL',
      'exec:ui_screenshot:AGENT_CONTROL',
      'release',
    ]);
    assert.equal((toolResultSeenByAgent as { type?: string }).type, 'libfx.tool-result');
    assert.equal(store.getUnreadCount(), 1);
    assert.ok(events.some((e) => e.type === 'agent.delta'));
    assert.ok(events.some((e) => e.type === 'agent.inbox' && e.unreadCount === 1));

    runner.setDialogOpen(true);
    assert.equal(store.getUnreadCount(), 0);

    // Trigger Hi Tap
    const hi = runner.triggerHiTap({ dialogOpen: true });
    assert.equal(hi.queued, false);
    await waitFor(() => store.listMessages().at(-1)?.kind === 'hi');
    const last = store.listMessages().at(-1);
    assert.equal(last?.kind, 'hi');
    assert.equal(last?.read, true);

    await runner.close();
  }),
);

test(
  'Hi0AgentRunner queues follow-ups, respects human takeover mid-turn, and reports missing API key',
  withTempDir(async (dir) => {
    const store = new AgentSpaceStore(dir);

    // 1. Missing API key case
    const unconfiguredRunner = new Hi0AgentRunner({
      store,
      toolDefinitions: makeToolDefs(),
      executeTool: async () => {
        throw new Error('should not run');
      },
      getControlState: () => 'HUMAN_TAKEOVER',
      acquireControl: () => {},
      releaseControl: () => {},
    });

    await unconfiguredRunner.sendMessage('hello', { dialogOpen: false });
    await waitFor(() => store.listMessages().at(-1)?.error === 'API_KEY_MISSING');
    const errReply = store.listMessages().at(-1);
    assert.equal(errReply?.error, 'API_KEY_MISSING');
    assert.equal(store.getUnreadCount(), 1);

    // 2. Follow-up queueing + human mid-turn takeover block
    store.updateConfig({ apiKey: 'valid-key' });
    let controlState: ControlState = 'HUMAN_TAKEOVER';
    const capturedPrompts: string[] = [];
    let blockedToolResponse: unknown = null;
    let releaseSlowTurn!: () => void;
    const slowTurnGate = new Promise<void>((resolve) => {
      releaseSlowTurn = resolve;
    });

    const runner = new Hi0AgentRunner({
      store,
      toolDefinitions: makeToolDefs(),
      executeTool: async () => ({
        ok: true,
        epoch: 1,
        controlState,
        disposition: { delivery: 'confirmed', retry: 'safe' },
      }),
      getControlState: () => controlState,
      acquireControl: () => {
        controlState = 'AGENT_CONTROL';
      },
      releaseControl: () => {
        controlState = 'HUMAN_TAKEOVER';
      },
      createAgent: (opts) => {
        const tools = (opts.tools ?? []) as Array<{
          name: string;
          execute: (i: unknown, c: unknown) => Promise<unknown>;
        }>;
        let callIndex = 0;
        return {
          name: 'hi0-space',
          sessionId: 'wrun_2',
          newSessionId: async () => 'wrun_2',
          session: () => ({
            id: 'wrun_2',
            prompt(input, promptOpts) {
              const myIdx = ++callIndex;
              capturedPrompts.push(String(input));
              const done = (async () => {
                if (myIdx === 1) {
                  await slowTurnGate;
                  // Human intervened -> calling tool now must yield HUMAN_IN_CONTROL
                  blockedToolResponse = await tools[0].execute({}, { signal: promptOpts?.signal });
                }
                return { messageId: 'm', stopReason: 'end_turn' as const };
              })();
              return {
                messageId: 'm',
                accepted: Promise.resolve({ messageId: 'm', sessionId: 'wrun_2' }),
                readable: new ReadableStream(),
                result: done,
                async *[Symbol.asyncIterator]() {
                  await done;
                  yield { type: 'text_delta', delta: `reply-${myIdx}` };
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

    const first = await runner.sendMessage('turn-1', { dialogOpen: true });
    const second = await runner.sendMessage('turn-2', { dialogOpen: true });
    assert.equal(first.queued, false);
    assert.equal(second.queued, true);
    assert.equal(runner.getStatus().queuedCount, 1);

    // Human intervenes mid-turn
    controlState = 'HUMAN_TAKEOVER';
    runner.notifyHumanTakeover();
    releaseSlowTurn();

    await waitFor(() => Boolean(blockedToolResponse) && capturedPrompts.length >= 2);
    assert.equal((blockedToolResponse as { error?: { code?: string } })?.error?.code, 'HUMAN_IN_CONTROL');
    assert.equal(capturedPrompts.length, 2);
    assert.ok(capturedPrompts[1]?.includes('turn-2'));

    await runner.close();
  }),
);

test(
  'AgentSpaceStore isolates BYOK credentials across providers and migrates legacy config.json',
  withTempDir(async (dir) => {
    // 1. Write legacy config.json without activeProvider/providers map
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({
        name: '小洛',
        model: 'qwen/qwen3-coder',
        apiKey: 'sk-legacy-123456',
        baseUrl: 'https://openrouter.ai/api/v1/',
      }),
      'utf8',
    );

    const store = new AgentSpaceStore(dir);
    const migrated = store.getPublicConfig();
    assert.equal(migrated.activeProvider, 'custom');
    assert.equal(migrated.model, 'qwen/qwen3-coder');
    assert.equal(migrated.baseUrl, 'https://openrouter.ai/api/v1');
    assert.equal(migrated.hasApiKey, true);

    // 2. Configure OpenRouter and OpenAI separately without overwriting each other
    store.updateConfig({
      activeProvider: 'openrouter',
      providerId: 'openrouter',
      apiKey: 'sk-or-v1-abcde12345',
      model: 'anthropic/claude-sonnet-4.5',
    });
    store.updateConfig({
      activeProvider: 'openai',
      providerId: 'openai',
      apiKey: 'sk-openai-xyz98765',
      model: 'gpt-4.1',
    });

    let pub = store.getPublicConfig();
    assert.equal(pub.activeProvider, 'openai');
    assert.equal(pub.model, 'gpt-4.1');
    assert.equal(pub.apiKeyPreview, 'sk-op••••8765');

    // Switch back to openrouter -> preserves both keys & restores openrouter model
    store.setActiveProvider('openrouter');
    pub = store.getPublicConfig();
    assert.equal(pub.activeProvider, 'openrouter');
    assert.equal(pub.model, 'anthropic/claude-sonnet-4.5');
    assert.equal(pub.apiKeyPreview, 'sk-or••••2345');

    const openaiState = pub.providers.find((p) => p.id === 'openai');
    assert.equal(openaiState?.configured, true);
    assert.equal(openaiState?.keyPreview, 'sk-op••••8765');

    // Clear only openrouter key; openai remains intact
    store.updateConfig({ providerId: 'openrouter', clearApiKey: true });
    const afterClear = store.getPublicConfig();
    assert.equal(afterClear.providers.find((p) => p.id === 'openrouter')?.configured, false);
    assert.equal(afterClear.providers.find((p) => p.id === 'openai')?.configured, true);

    // Env var fallback detection
    const prevEnv = process.env.DEEPSEEK_API_KEY;
    process.env.DEEPSEEK_API_KEY = 'sk-deepseek-env-key';
    try {
      const withEnv = store.getPublicConfig();
      const deepseek = withEnv.providers.find((p) => p.id === 'deepseek');
      assert.equal(deepseek?.configured, true);
      assert.equal(deepseek?.source, 'env');
    } finally {
      if (prevEnv === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = prevEnv;
    }
  }),
);

test('probeProvider discovers models, handles 401 errors, and falls back to /chat/completions', async () => {
  let mode: 'models' | 'unauth' | 'no-models-ok' = 'models';
  const server = createServer((req, res) => {
    if (req.url === '/v1/models') {
      if (mode === 'unauth') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end('{"error":"invalid_api_key"}');
        return;
      }
      if (mode === 'no-models-ok') {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'model-b' }, { id: 'model-a' }] }));
      return;
    }
    if (req.url === '/v1/chat/completions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'chatcmpl-1', choices: [] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/v1`;

  try {
    const okRes = await probeProvider({
      providerId: 'custom',
      baseUrl,
      apiKey: 'sk-test',
    });
    assert.equal(okRes.ok, true);
    assert.deepEqual(okRes.models, ['model-a', 'model-b']);

    mode = 'unauth';
    const errRes = await probeProvider({
      providerId: 'custom',
      baseUrl,
      apiKey: 'bad-key',
    });
    assert.equal(errRes.ok, false);
    assert.equal(errRes.error, 'API Key 无效或没有访问权限');

    mode = 'no-models-ok';
    const fallbackRes = await probeProvider({
      providerId: 'custom',
      baseUrl,
      apiKey: 'sk-test',
      model: 'relay-model',
    });
    assert.equal(fallbackRes.ok, true);
    assert.ok(fallbackRes.models.includes('relay-model'));
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

test(
  'Hi0AgentRunner wires OpenAI-compatible presets and OAuth subscription providers into libfx options',
  withTempDir(async (dir) => {
    const store = new AgentSpaceStore(dir);
    const seenOptions: FxAgentOptions[] = [];

    const runner = new Hi0AgentRunner({
      store,
      toolDefinitions: makeToolDefs(),
      executeTool: async () => ({
        ok: true,
        epoch: 1,
        controlState: 'AGENT_CONTROL',
        disposition: { delivery: 'confirmed', retry: 'safe' },
      }),
      getControlState: () => 'HUMAN_TAKEOVER',
      acquireControl: () => {},
      releaseControl: () => {},
      createAgent: (opts) => {
        seenOptions.push(opts);
        return {
          name: 'hi0-space',
          sessionId: 'wrun_p',
          newSessionId: async () => 'wrun_p',
          session: () => ({
            id: 'wrun_p',
            prompt() {
              const done = Promise.resolve({ messageId: 'm', stopReason: 'end_turn' as const });
              return {
                messageId: 'm',
                accepted: Promise.resolve({ messageId: 'm', sessionId: 'wrun_p' }),
                readable: new ReadableStream(),
                result: done,
                async *[Symbol.asyncIterator]() {
                  yield { type: 'text_delta', delta: 'ok' };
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

    // OpenRouter preset
    store.updateConfig({
      activeProvider: 'openrouter',
      providerId: 'openrouter',
      apiKey: 'sk-or-key',
      model: 'openai/gpt-5',
    });
    await runner.notifyConfigUpdated();
    await runner.sendMessage('hi', { dialogOpen: true });
    await waitFor(() => seenOptions.length >= 1);

    const firstOpts = seenOptions[0] as { provider?: { name?: string; baseUrl?: string } };
    assert.equal(firstOpts.provider?.name, 'hi0-openrouter');
    assert.equal(firstOpts.provider?.baseUrl, 'https://openrouter.ai/api/v1');

    // Codex OAuth subscription
    store.updateProvider(
      'codex',
      { oauth: { accessToken: 'tok-chatgpt', accountId: 'acc_1' }, model: 'gpt-5' },
      { setActive: true },
    );
    await runner.notifyConfigUpdated();
    await runner.sendMessage('hi again', { dialogOpen: true });
    await waitFor(() => seenOptions.length >= 2);

    const secondOpts = seenOptions[1] as { provider?: string };
    assert.equal(secondOpts.provider, 'codex');

    await runner.close();
  }),
);
