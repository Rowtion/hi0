import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { composeAgentInstructions } from '../src/prompts.js';
import { Hi0AgentRunner } from '../src/runner.js';
import { AgentSpaceStore } from '../src/store.js';
import type { AgentStreamEvent } from '../src/types.js';

test('composeAgentInstructions documents Space Kernel Agent 4-layer tools', () => {
  const prompt = composeAgentInstructions({ name: 'Nova', persona: '' });
  for (const toolName of [
    'system_inspect',
    'clipboard_access',
    'workspace_recent',
    'window_manage',
    'desktop_notify',
  ]) {
    assert.ok(prompt.includes(toolName), `expected prompt to mention ${toolName}`);
  }
});

test('Hi0AgentRunner executes kernel tools (system_inspect, clipboard_access, workspace_recent, window_manage, desktop_notify)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hi0-kernel-tools-'));
  try {
    const spaceDir = join(dir, 'space');
    const agentDir = join(dir, 'agent');
    mkdirSync(join(spaceDir, 'out'), { recursive: true });
    writeFileSync(join(spaceDir, 'out', 'report.md'), '# Hello Space\n', 'utf8');

    const store = new AgentSpaceStore(agentDir, { spaceDir });
    const events: AgentStreamEvent[] = [];
    let clipboardText = 'initial';
    let lastWindowAction: Record<string, unknown> | null = null;

    const runner = new Hi0AgentRunner({
      store,
      toolDefinitions: [],
      executeTool: async () => ({
        ok: true,
        epoch: 0,
        controlState: 'HUMAN_TAKEOVER',
        data: {},
        disposition: { delivery: 'delivered', retry: 'safe' },
      }),
      getControlState: () => 'HUMAN_TAKEOVER',
      acquireControl: () => {},
      releaseControl: () => {},
      inspectSystem: async () => ({
        ok: true,
        uptimeSec: 123.4,
        memory: { totalMb: 4096, availableMb: 3000, usedMb: 1096 },
      }),
      accessClipboard: async ({ action, text }) => {
        if (action === 'write') {
          clipboardText = text ?? '';
          return { ok: true, text: clipboardText };
        }
        return { ok: true, text: clipboardText };
      },
      manageWindow: async (params) => {
        lastWindowAction = params;
        return { ok: true, dispatched: true, ...params };
      },
      onEvent: (ev) => events.push(ev),
    });

    const invoke = (name: string, input: Record<string, unknown>) =>
      (
        runner as unknown as {
          executeInternalSpaceTool: (
            n: string,
            i: Record<string, unknown>,
            tc: { acquired: boolean },
          ) => Promise<Record<string, unknown>>;
        }
      ).executeInternalSpaceTool(name, input, { acquired: false });

    const sys = await invoke('system_inspect', {});
    assert.equal(sys.ok, true);
    assert.equal(sys.uptimeSec, 123.4);

    const clipWrite = await invoke('clipboard_access', { action: 'write', text: 'Hi0 Kernel' });
    assert.equal(clipWrite.ok, true);
    const clipRead = await invoke('clipboard_access', { action: 'read' });
    assert.equal(clipRead.text, 'Hi0 Kernel');

    const recent = await invoke('workspace_recent', { limit: 5 });
    assert.equal(recent.ok, true);
    const files = recent.files as Array<{ path: string }>;
    assert.ok(files.some((f) => f.path === 'out/report.md'));

    const winRes = await invoke('window_manage', { action: 'snap', target: 'chromium', side: 'left' });
    assert.equal(winRes.ok, true);
    assert.deepEqual(lastWindowAction, { action: 'snap', target: 'chromium', side: 'left' });

    const ntfRes = await invoke('desktop_notify', {
      title: 'Done',
      body: 'Summary ready',
      tone: 'success',
    });
    assert.equal(ntfRes.ok, true);
    assert.ok(events.some((e) => e.type === 'agent.notify' && e.notification.title === 'Done'));

    await runner.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
