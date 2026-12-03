import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { ControlState, McpToolName } from '@hi0/protocol';
import type { FxAgent, FxAgentOptions, FxAgentTool } from 'libfx';
import {
  AgentSpaceStore,
  composeAgentInstructions,
  Hi0AgentRunner,
  ReminderScheduler,
} from '../src/index.js';
import type { AgentStreamEvent } from '../src/types.js';

function withTempDir(fn: (dir: string) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hi0-space-agent-test-'));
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

function makeToolDefs() {
  return [
    {
      name: 'ui_screenshot' as McpToolName,
      description: 'Take screenshot',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'shell_exec' as McpToolName,
      description: 'Run shell',
      inputSchema: { type: 'object', properties: { command: { type: 'string' } } },
    },
    {
      name: 'workspace_files' as McpToolName,
      description: 'Workspace files',
      inputSchema: { type: 'object', properties: { action: { type: 'string' }, path: { type: 'string' } } },
    },
  ];
}

test(
  'AgentSpaceStore seeds IDENTITY.md, MEMORY.md, and starter skill only when skills dir is empty',
  withTempDir(async (dir) => {
    const agentDir = join(dir, 'agent');
    const spaceA = join(dir, 'space-a');
    const spaceB = join(dir, 'space-b');

    const store = new AgentSpaceStore(agentDir, { spaceDir: spaceA });
    const mem = store.getMemorySnapshot();
    assert.ok(mem.identity.includes('# Zero'));
    assert.ok(mem.memory.includes('# Space Memory'));
    assert.ok(existsSync(join(spaceA, '.hi0', 'skills', 'desktop-workflow', 'SKILL.md')));

    const loaded = await store.loadSkills();
    assert.equal(loaded.skills.length, 1);
    assert.equal(loaded.skills[0]?.name, 'desktop-workflow');
    assert.ok(loaded.instructions.includes('<skill name="desktop-workflow">'));

    const instructions = composeAgentInstructions(store.getConfig(), {
      identity: mem.identity,
      memory: mem.memory,
      skillsInstructions: loaded.instructions,
    });
    assert.ok(instructions.includes('Space Identity (IDENTITY.md)'));
    assert.ok(instructions.includes('Space Memory (MEMORY.md)'));
    assert.ok(instructions.includes('Space Skills'));

    // Replace starter skill with custom skill; re-seeding must not re-create desktop-workflow
    rmSync(join(spaceA, '.hi0', 'skills', 'desktop-workflow'), { recursive: true, force: true });
    mkdirSync(join(spaceA, '.hi0', 'skills', 'custom-note'), { recursive: true });
    writeFileSync(
      join(spaceA, '.hi0', 'skills', 'custom-note', 'SKILL.md'),
      '---\nname: custom-note\ndescription: Custom workflow\n---\nAlways summarize in 2 bullets.\n',
      'utf8',
    );
    store.seedSpaceFiles();
    assert.equal(existsSync(join(spaceA, '.hi0', 'skills', 'desktop-workflow', 'SKILL.md')), false);
    const reloaded = await store.loadSkills();
    assert.deepEqual(
      reloaded.skills.map((s) => s.name),
      ['custom-note'],
    );

    // Switching Space directory seeds the new Space cleanly
    store.setSpaceDir(spaceB);
    assert.ok(existsSync(join(spaceB, '.hi0', 'IDENTITY.md')));
    assert.ok(existsSync(join(spaceB, '.hi0', 'MEMORY.md')));
    assert.ok(existsSync(join(spaceB, '.hi0', 'skills', 'desktop-workflow', 'SKILL.md')));
  }),
);

test(
  'Hi0AgentRunner executes internal memory & reminder tools without desktop takeover and collects attachments',
  withTempDir(async (dir) => {
    const agentDir = join(dir, 'agent');
    const spaceDir = join(dir, 'space');
    const store = new AgentSpaceStore(agentDir, { spaceDir });
    store.updateConfig({ name: 'Luo', apiKey: 'sk-test', model: 'anthropic/claude-sonnet-4-5' });

    let controlState: ControlState = 'HUMAN_TAKEOVER';
    let acquireCalls = 0;
    let seenTools: FxAgentTool[] = [];

    const fakeCreateAgent = (options: FxAgentOptions): FxAgent => {
      seenTools = (options.tools ?? []) as FxAgentTool[];
      return {
        name: 'hi0-space',
        sessionId: 'wrun_space_1',
        newSessionId: async () => 'wrun_space_1',
        session: () => ({
          id: 'wrun_space_1',
          prompt(_input, promptOpts) {
            const run = (async () => {
              const findExec = (name: string) =>
                seenTools.find((t) => t.name === name) as {
                  idempotent: boolean;
                  execute: (inp: unknown, ctx: unknown) => Promise<unknown>;
                };

              // 1. Internal Space tools must NOT acquire desktop control
              const memWrite = findExec('memory_write');
              const memRead = findExec('memory_read');
              const remSched = findExec('reminder_schedule');
              const remList = findExec('reminder_list');
              const remCancel = findExec('reminder_cancel');

              assert.equal(memRead.idempotent, true);
              assert.equal(memWrite.idempotent, false);
              assert.equal(remList.idempotent, true);

              await memWrite.execute(
                { target: 'memory', mode: 'append', content: '- User prefers concise notes.' },
                { signal: promptOpts?.signal },
              );
              const readRes = (await memRead.execute(
                { target: 'memory' },
                { signal: promptOpts?.signal },
              )) as { ok: boolean; memory: string };
              assert.equal(readRes.ok, true);
              assert.ok(readRes.memory.includes('User prefers concise notes.'));

              const schedRes = (await remSched.execute(
                {
                  title: 'Evening check',
                  prompt: 'Summarize progress',
                  kind: 'interval',
                  everyMinutes: 60,
                },
                { signal: promptOpts?.signal },
              )) as { ok: boolean; reminder: { id: string } };
              assert.equal(schedRes.ok, true);

              const listRes = (await remList.execute({}, { signal: promptOpts?.signal })) as {
                reminders: Array<{ id: string }>;
              };
              assert.equal(listRes.reminders.length, 1);

              await remCancel.execute(
                { id: schedRes.reminder.id },
                { signal: promptOpts?.signal },
              );
              const afterCancel = (await remList.execute({}, { signal: promptOpts?.signal })) as {
                reminders: unknown[];
              };
              assert.equal(afterCancel.reminders.length, 0);
              assert.equal(acquireCalls, 0);

              // 2. Desktop screenshot + shell file creation collect inline attachments
              const shotTool = findExec('ui_screenshot');
              const shellTool = findExec('shell_exec');
              await shotTool.execute({}, { signal: promptOpts?.signal });
              await shellTool.execute(
                { command: 'echo "# Report" > /workspace/out/report.md' },
                { signal: promptOpts?.signal },
              );
              return { messageId: 'm1', stopReason: 'end_turn' as const };
            })();

            return {
              messageId: 'm1',
              accepted: Promise.resolve({ messageId: 'm1', sessionId: 'wrun_space_1' }),
              readable: new ReadableStream(),
              result: run,
              async *[Symbol.asyncIterator]() {
                await run;
                yield { type: 'text_delta', delta: 'Saved `/workspace/out/report.md` and screenshot.' };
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
    };

    const runner = new Hi0AgentRunner({
      store,
      toolDefinitions: makeToolDefs(),
      executeTool: async (tool) => {
        if (tool === 'ui_screenshot') {
          return {
            ok: true,
            epoch: 1,
            controlState,
            data: { mimeType: 'image/png', dataBase64: 'iVBORw0KGgo=' },
            disposition: { delivery: 'confirmed', retry: 'safe' },
          };
        }
        if (tool === 'shell_exec') {
          writeFileSync(join(spaceDir, 'out', 'report.md'), '# Report\n', 'utf8');
          writeFileSync(join(spaceDir, 'downloads', 'dataset.csv'), 'a,b\n1,2\n', 'utf8');
          return {
            ok: true,
            epoch: 1,
            controlState,
            data: { exitCode: 0, stdout: '', stderr: '' },
            disposition: { delivery: 'confirmed', retry: 'safe' },
          };
        }
        return {
          ok: true,
          epoch: 1,
          controlState,
          disposition: { delivery: 'confirmed', retry: 'safe' },
        };
      },
      getControlState: () => controlState,
      acquireControl: () => {
        acquireCalls += 1;
        controlState = 'AGENT_CONTROL';
      },
      releaseControl: () => {
        controlState = 'HUMAN_TAKEOVER';
      },
      createAgent: fakeCreateAgent,
    });

    await runner.sendMessage('Run space workflow', { dialogOpen: true });
    await new Promise((r) => setTimeout(r, 60));

    const lastMsg = store.listMessages().at(-1);
    assert.equal(lastMsg?.role, 'assistant');
    assert.ok(lastMsg?.attachments && lastMsg.attachments.length === 3);

    const shotAtt = lastMsg.attachments.find((a) => a.name.startsWith('shot-') && a.name.endsWith('.png'));
    const reportAtt = lastMsg.attachments.find((a) => a.relPath === 'out/report.md');
    const csvAtt = lastMsg.attachments.find((a) => a.relPath === 'downloads/dataset.csv');

    assert.equal(shotAtt?.kind, 'image');
    assert.ok(shotAtt?.url.startsWith('/api/space/file?path=out%2Fshot-'));
    assert.ok(existsSync(join(spaceDir, shotAtt!.relPath)));

    assert.equal(reportAtt?.kind, 'file');
    assert.equal(reportAtt?.url, '/api/space/file?path=out%2Freport.md');
    assert.equal(csvAtt?.kind, 'file');
    assert.equal(csvAtt?.url, '/api/space/file?path=downloads%2Fdataset.csv');

    // Memory persisted on disk
    assert.ok(readFileSync(join(spaceDir, '.hi0', 'MEMORY.md'), 'utf8').includes('User prefers concise notes.'));

    await runner.close();
  }),
);

test(
  'ReminderScheduler triggers silent unread inbox turns and cleans up timers on close',
  withTempDir(async (dir) => {
    const agentDir = join(dir, 'agent');
    const spaceDir = join(dir, 'space');
    const store = new AgentSpaceStore(agentDir, { spaceDir });
    store.updateConfig({ name: 'Luo', apiKey: 'sk-test' });
    const events: AgentStreamEvent[] = [];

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
      onEvent: (ev) => events.push(ev),
      createAgent: () => ({
        name: 'hi0-space',
        sessionId: 'wrun_rem',
        newSessionId: async () => 'wrun_rem',
        session: () => ({
          id: 'wrun_rem',
          prompt() {
            const done = Promise.resolve({ messageId: 'm_rem', stopReason: 'end_turn' as const });
            return {
              messageId: 'm_rem',
              accepted: Promise.resolve({ messageId: 'm_rem', sessionId: 'wrun_rem' }),
              readable: new ReadableStream(),
              result: done,
              async *[Symbol.asyncIterator]() {
                yield { type: 'text_delta', delta: 'Heartbeat check complete.' };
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
      }),
    });

    // Even if user previously opened dialog, reminder fires silently with dialogOpen: false
    runner.setDialogOpen(true);

    const scheduler = runner.getReminderScheduler();
    const once = scheduler.add({
      title: 'Quick Ping',
      prompt: 'Check status',
      schedule: { kind: 'once', runAt: new Date(Date.now() + 25).toISOString() },
    });

    await new Promise((r) => setTimeout(r, 120));

    const msgs = store.listMessages();
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0]?.kind, 'inbox');
    assert.equal(msgs[0]?.read, false);
    assert.equal(msgs[0]?.content, 'Heartbeat check complete.');
    assert.equal(store.getUnreadCount(), 1);
    assert.ok(events.some((e) => e.type === 'agent.inbox' && e.unreadCount === 1));

    const updated = scheduler.list().find((r) => r.id === once.id);
    assert.equal(updated?.enabled, false);
    assert.ok(updated?.lastRunAt);

    // Schedule another short reminder, then close immediately -> must not fire
    scheduler.add({
      title: 'Cancelled on close',
      prompt: 'Should not run',
      schedule: { kind: 'once', runAt: new Date(Date.now() + 40).toISOString() },
    });
    await runner.close();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(store.listMessages().length, 1);
  }),
);

test(
  'ReminderScheduler standalone persistence supports interval and once schedules',
  withTempDir(async (dir) => {
    let triggeredCount = 0;
    const scheduler = new ReminderScheduler({
      spaceDir: dir,
      onTrigger: () => {
        triggeredCount += 1;
      },
    });
    scheduler.start();

    const rem = scheduler.add({
      title: 'Interval test',
      prompt: 'Ping',
      schedule: { kind: 'interval', everyMinutes: 15 },
    });
    assert.equal(scheduler.list().length, 1);
    assert.ok(existsSync(join(dir, '.hi0', 'reminders.json')));

    const toggled = scheduler.update(rem.id, { enabled: false });
    assert.equal(toggled?.enabled, false);
    assert.equal(toggled?.nextRunAt, null);

    assert.equal(scheduler.remove(rem.id), true);
    assert.equal(scheduler.remove(rem.id), false);
    scheduler.close();
    assert.equal(triggeredCount, 0);
  }),
);
