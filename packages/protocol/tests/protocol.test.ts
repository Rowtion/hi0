import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MCP_TOOL_NAMES,
  HubServerEventSchema,
  HubClientCommandSchema,
  formatNodeRef,
  parseNodeRef,
  assertRefEpoch,
} from '../src/index.ts';

test('MCP_TOOL_NAMES contains exactly the 12 frozen orthogonal primitives', () => {
  assert.equal(MCP_TOOL_NAMES.length, 12);
  assert.deepEqual([...MCP_TOOL_NAMES], [
    'app_list',
    'app_launch',
    'app_window',
    'ui_observe',
    'ui_act',
    'ui_pointer',
    'ui_type',
    'ui_screenshot',
    'ui_wait',
    'shell_exec',
    'workspace_files',
    'human_takeover',
  ]);
});

test('node ref formatting, parsing, and epoch fencing work deterministically', () => {
  const ref = formatNodeRef(3, 'snap_01', 'e42');
  assert.equal(ref, '@e3:snap_01:e42');
  assert.deepEqual(parseNodeRef(ref), { epoch: 3, snapId: 'snap_01', nodeId: 'e42' });
  assert.equal(parseNodeRef('@snapshot:e42'), null);
  assert.deepEqual(assertRefEpoch(ref, 3), { epoch: 3, snapId: 'snap_01', nodeId: 'e42' });
  assert.throws(() => assertRefEpoch(ref, 4), /Stale node ref epoch/);
});

test('HubServerEvent and HubClientCommand schemas validate canonical payloads', () => {
  const sync = HubServerEventSchema.parse({
    type: 'windows.sync',
    seq: 1,
    epoch: 0,
    viewport: { width: 1280, height: 800, scale: 1 },
    windows: [],
  });
  assert.equal(sync.type, 'windows.sync');

  const cmd = HubClientCommandSchema.parse({
    type: 'control.handback',
    clientId: 'console-1',
    clearClipboard: true,
  });
  assert.equal(cmd.type, 'control.handback');
});
