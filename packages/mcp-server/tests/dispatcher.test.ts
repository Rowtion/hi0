import assert from 'node:assert/strict';
import test from 'node:test';
import { MCP_TOOL_NAMES } from '@hi0/protocol';
import {
  formatToolCallJsonRpcResult,
  InputArbiter,
  isConcurrentReadOnlyMcpRequest,
} from '@hi0/wland-hub';
import { MCP_TOOL_CATALOG } from '../src/index.ts';

test('MCP_TOOL_CATALOG matches the 12 frozen V1 tools in exact order', () => {
  assert.deepEqual(
    MCP_TOOL_CATALOG.map((item) => item.name),
    [...MCP_TOOL_NAMES],
  );
});

test('McpProtocolCore formats tool replies without leaking _meta and classifies read-only calls', () => {
  const arbiter = new InputArbiter();
  arbiter.takeover('console-1');
  const blocked = arbiter.guardMcpTool('shell_exec');
  assert.ok(blocked);
  assert.equal(blocked.error?.code, 'HUMAN_IN_CONTROL');

  const formatted = formatToolCallJsonRpcResult('hi0_execute', {
    ok: true,
    data: {
      result: { done: true },
      screenshotBase64: 'iVBORw0KGgo=',
      screenshotMimeType: 'image/png',
    },
    _meta: { 'hi0/viewer': { token: 'secret-viewer-token' } },
  });
  assert.equal(formatted.isError, false);
  assert.equal(formatted.content[0]?.type, 'image');
  assert.equal(JSON.stringify(formatted.content).includes('secret-viewer-token'), false);
  assert.deepEqual(formatted._meta, { 'hi0/viewer': { token: 'secret-viewer-token' } });

  assert.equal(isConcurrentReadOnlyMcpRequest({ method: 'tools/list' }), true);
  assert.equal(
    isConcurrentReadOnlyMcpRequest({
      method: 'tools/call',
      params: { name: 'workspace_files', arguments: { action: 'read' } },
    }),
    true,
  );
  assert.equal(
    isConcurrentReadOnlyMcpRequest({
      method: 'tools/call',
      params: { name: 'workspace_files', arguments: { action: 'write' } },
    }),
    false,
  );
});
