import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { createHubServer } from '@hi0/wland-hub/server';

test('MCP stdio server speaks initialize, tools/list (12 tools), and tools/call against hub', async () => {
  const wsDir = mkdtempSync(join(tmpdir(), 'hi0-mcp-ws-'));
  mkdirSync(join(wsDir, 'out'), { recursive: true });
  writeFileSync(join(wsDir, 'out', 'probe.txt'), 'stdio-verified', 'utf8');

  const hub = await createHubServer({
    port: 0,
    workspaceDir: wsDir,
    initialControlState: 'HUMAN_TAKEOVER',
    initialControllerClientId: 'console',
  });

  const child = spawn(
    process.execPath,
    ['--import', 'tsx', resolve('src/stdio.ts')],
    {
      env: { ...process.env, HI0_HUB_URL: hub.url },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );

  const rl = createInterface({ input: child.stdout });
  const pending = new Map<number, (msg: Record<string, unknown>) => void>();
  rl.on('line', (line) => {
    const msg = JSON.parse(line) as { id?: number };
    if (typeof msg.id === 'number') {
      const resolveWaiter = pending.get(msg.id);
      if (resolveWaiter) {
        pending.delete(msg.id);
        resolveWaiter(msg as Record<string, unknown>);
      }
    }
  });

  const rpc = (id: number, method: string, params?: Record<string, unknown>) =>
    new Promise<Record<string, unknown>>((resolveMsg, rejectMsg) => {
      pending.set(id, resolveMsg);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      setTimeout(() => {
        if (pending.delete(id)) rejectMsg(new Error(`Timeout waiting for ${method}`));
      }, 5000);
    });

  try {
    // Register the stdio agent user in Hi0 OS (matching human-confirmed setup)
    const regRes = await fetch(`${hub.url}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'mcp-stdio', displayName: 'MCP Stdio' }),
    });
    assert.equal(regRes.ok, true);

    const init = (await rpc(1, 'initialize', { protocolVersion: '2024-11-05' })) as {
      result?: { serverInfo?: { name: string }; instructions?: string };
    };
    assert.equal(init.result?.serverInfo?.name, 'hi0-runtime');
    assert.match(init.result?.instructions ?? '', /pure Wayland/i);
    assert.match(init.result?.instructions ?? '', /XWayland/i);
    assert.match(init.result?.instructions ?? '', /First-connection tip/i);

    const listed = (await rpc(2, 'tools/list')) as {
      result?: { tools?: Array<{ name: string; description?: string }> };
    };
    assert.equal(listed.result?.tools?.length, 12);
    const launchTool = listed.result?.tools?.find((t) => t.name === 'app_launch');
    const shellTool = listed.result?.tools?.find((t) => t.name === 'shell_exec');
    assert.match(launchTool?.description ?? '', /pure Wayland|WAYLAND_INCOMPATIBLE/i);
    assert.match(shellTool?.description ?? '', /Pure Wayland/i);

    const blockedCall = (await rpc(3, 'tools/call', {
      name: 'workspace_files',
      arguments: { action: 'read', path: 'out/probe.txt' },
    })) as { result?: { isError: boolean; content: Array<{ text: string }> } };
    assert.equal(blockedCall.result?.isError, true);
    assert.match(blockedCall.result?.content[0]?.text ?? '', /HUMAN_IN_CONTROL/);

    hub.arbiter.handback('console');

    const okCall = (await rpc(4, 'tools/call', {
      name: 'workspace_files',
      arguments: { action: 'read', path: 'out/probe.txt' },
    })) as { result?: { isError: boolean; content: Array<{ text: string }> } };
    assert.equal(okCall.result?.isError, false);
    assert.match(okCall.result?.content[0]?.text ?? '', /stdio-verified/);

    const resourcesRes = (await rpc(5, 'resources/list')) as {
      result?: { resources?: Array<{ uri: string }> };
    };
    assert.ok(resourcesRes.result?.resources?.some((r) => r.uri === 'hi0://space/overview'));

    const guideRes = (await rpc(6, 'resources/read', {
      uri: 'hi0://apps/webapp-excalidraw/guide',
    })) as { result?: { contents?: Array<{ text: string }> } };
    assert.match(guideRes.result?.contents?.[0]?.text ?? '', /Excalidraw/);

    const promptsRes = (await rpc(7, 'prompts/list')) as {
      result?: { prompts?: Array<{ name: string }> };
    };
    assert.ok(promptsRes.result?.prompts?.some((p) => p.name === 'hi0-desktop-workflow'));

    const promptGetRes = (await rpc(8, 'prompts/get', {
      name: 'hi0-desktop-workflow',
    })) as { result?: { messages?: Array<{ content: { text: string } }> } };
    assert.match(promptGetRes.result?.messages?.[0]?.content?.text ?? '', /4-tier|Tiered GUI/i);
  } finally {
    rl.close();
    child.kill();
    await hub.close();
    rmSync(wsDir, { recursive: true, force: true });
  }
});
