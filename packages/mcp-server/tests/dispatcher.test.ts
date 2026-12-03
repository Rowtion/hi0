import assert from 'node:assert/strict';
import test from 'node:test';
import { MCP_TOOL_NAMES } from '@hi0/protocol';
import { InputArbiter } from '@hi0/wland-hub';
import { MCP_TOOL_CATALOG, createToolDispatcher } from '../src/index.ts';

test('MCP_TOOL_CATALOG matches the 12 frozen V1 tools in exact order', () => {
  assert.deepEqual(
    MCP_TOOL_CATALOG.map((item) => item.name),
    [...MCP_TOOL_NAMES],
  );
});

test('dispatcher enforces InputArbiter freeze during HUMAN_TAKEOVER', async () => {
  const arbiter = new InputArbiter();
  let calls = 0;
  const dispatch = createToolDispatcher(arbiter, {
    shell_exec: (_input, ctx) => {
      calls += 1;
      return {
        ok: true,
        epoch: ctx.epoch,
        controlState: 'AGENT_CONTROL',
        data: { exitCode: 0 },
        disposition: { delivery: 'confirmed', retry: 'safe' },
      };
    },
  });

  const allowed = await dispatch('shell_exec', { command: 'ls' });
  assert.equal(allowed.ok, true);
  assert.equal(calls, 1);

  arbiter.takeover('console-1');
  const blocked = await dispatch('shell_exec', { command: 'ls' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error?.code, 'HUMAN_IN_CONTROL');
  assert.equal(calls, 1);
});
