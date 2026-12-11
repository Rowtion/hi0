import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { DevPortProxyManager } from '../src/dev-port-proxy.js';
import {
  detectMcpAppHostProfile,
  HI0_MCP_APP_RESOURCE_URI,
  MCP_APP_EXTENSION_ID,
  MCP_APP_MIME_TYPE,
} from '../src/mcp-app.js';
import {
  HI0_MCP_PRESENT_RESOURCE_URI,
  HI0_MCP_PRESENT_RPC_TOOL_NAME,
  HI0_MCP_PRESENT_TOOL_NAME,
  HI0_PRESENT_TOOL_DEFINITION,
} from '../src/mcp-present.js';
import { searchCodeModeRecipes } from '../src/code-mode-recipes.js';
import { HI0_PYTHON_STUDIO_SDK_SOURCE } from '../src/studio-sdk-runtime.js';
import { parseGlb } from '../mcp-app-ui/glb-viewport.js';
import { createHubServer } from '../src/server.js';

function waitWsFailure(url: string, headers?: Record<string, string>): Promise<number | string> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('Timed out waiting for WebSocket failure'));
    }, 4000);
    ws.once('open', () => {
      clearTimeout(timer);
      ws.close();
      reject(new Error(`Expected WS rejection, but connected: ${url}`));
    });
    ws.once('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      ws.terminate();
      resolve(res.statusCode ?? 0);
    });
    ws.once('error', (err) => {
      clearTimeout(timer);
      resolve(err.message);
    });
  });
}

interface BufferedWs {
  ws: WebSocket;
  nextJson: (
    predicate: (msg: Record<string, unknown>) => boolean,
    timeoutMs?: number,
  ) => Promise<Record<string, unknown>>;
  close: () => void;
}

function connectWs(url: string, headers?: Record<string, string>): Promise<BufferedWs> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const queue: Array<Record<string, unknown>> = [];
    const waiters: Array<{
      predicate: (msg: Record<string, unknown>) => boolean;
      resolve: (msg: Record<string, unknown>) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];

    ws.on('message', (raw) => {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      const idx = waiters.findIndex((w) => w.predicate(parsed));
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(parsed);
      } else {
        queue.push(parsed);
      }
    });

    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error(`Timed out connecting WS: ${url}`));
    }, 4000);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve({
        ws,
        nextJson: (predicate, timeoutMs = 4000) => {
          const queuedIdx = queue.findIndex(predicate);
          if (queuedIdx >= 0) {
            const [hit] = queue.splice(queuedIdx, 1);
            return Promise.resolve(hit);
          }
          return new Promise((resolveMsg, rejectMsg) => {
            const waitTimer = setTimeout(() => {
              const i = waiters.findIndex((w) => w.resolve === resolveMsg);
              if (i >= 0) waiters.splice(i, 1);
              rejectMsg(new Error('Timed out waiting for WS JSON message'));
            }, timeoutMs);
            waiters.push({ predicate, resolve: resolveMsg, timer: waitTimer });
          });
        },
        close: () => ws.close(),
      });
    });
    ws.once('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      reject(new Error(`WS rejected with HTTP ${res.statusCode}`));
    });
    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

test('MCP Apps SEP-1865 negotiation, token isolation, WS viewer stream, and takeover fencing', async () => {
  const wsDir = mkdtempSync(join(tmpdir(), 'hi0-mcp-app-'));
  const hub = await createHubServer({
    port: 0,
    workspaceDir: wsDir,
    initialControlState: 'AGENT_CONTROL',
  });

  try {
    // Register a test agent user (human-confirmed)
    const regRes = await fetch(`${hub.url}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'antigravity-test', displayName: 'Antigravity Test' }),
    });
    assert.equal(regRes.status, 200);

    // 1. Non-UI MCP client keeps exact 4 Code Mode tools with zero _meta.ui noise
    const plainInit = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          clientInfo: { name: 'plain-cli' },
          capabilities: {},
        },
      }),
    });
    assert.equal(plainInit.status, 200);
    const plainSid = plainInit.headers.get('mcp-session-id')!;
    const plainInitBody = (await plainInit.json()) as {
      result: { capabilities: Record<string, unknown> };
    };
    assert.equal(plainInitBody.result.capabilities.extensions, undefined);

    const plainToolsRes = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': plainSid },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    const plainToolsBody = (await plainToolsRes.json()) as {
      result: { tools: Array<{ name: string; _meta?: unknown }> };
    };
    assert.deepEqual(
      plainToolsBody.result.tools.map((t) => t.name),
      ['hi0_search', 'hi0_execute', 'hi0_screenshot', 'human_takeover'],
    );
    assert.equal(
      plainToolsBody.result.tools.some((t) => t._meta !== undefined),
      false,
    );

    // 2. MCP Apps host advertises io.modelcontextprotocol/ui capability
    const uiInit = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          clientInfo: { name: 'antigravity-ui' },
          capabilities: {
            extensions: {
              [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] },
            },
          },
        },
      }),
    });
    assert.equal(uiInit.status, 200);
    const uiSid = uiInit.headers.get('mcp-session-id')!;
    const uiInitBody = (await uiInit.json()) as {
      result: {
        capabilities: {
          extensions?: Record<string, { mimeTypes?: string[] }>;
        };
      };
    };
    assert.deepEqual(uiInitBody.result.capabilities.extensions?.[MCP_APP_EXTENSION_ID]?.mimeTypes, [
      MCP_APP_MIME_TYPE,
    ]);

    // tools/list includes _meta.ui, Antigravity aux_pane + global entrypoints, and 3 app-only tools
    const uiToolsRes = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/list', params: {} }),
    });
    const uiToolsBody = (await uiToolsRes.json()) as {
      result: {
        tools: Array<{
          name: string;
          title?: string;
          inputSchema?: { required?: string[] };
          _meta?: Record<string, unknown>;
        }>;
      };
    };
    const toolsByName = new Map(uiToolsBody.result.tools.map((t) => [t.name, t]));
    assert.equal(toolsByName.size, 9);

    const execTool = toolsByName.get('hi0_execute');
    assert.equal(execTool?.title, 'Hi0 Computer');
    assert.equal(execTool?.inputSchema?.required?.includes('code') ?? false, false);
    assert.deepEqual(execTool?._meta?.ui, { resourceUri: HI0_MCP_APP_RESOURCE_URI });
    assert.equal(execTool?._meta?.['ui/resourceUri'], HI0_MCP_APP_RESOURCE_URI);
    const agyEntrypoints = (
      execTool?._meta?.['com.google.antigravity/ui'] as {
        entrypoints?: Array<{ type: string; title: string }>;
      }
    )?.entrypoints;
    assert.deepEqual(
      agyEntrypoints?.map((e) => e.type),
      ['aux_pane', 'global'],
    );

    assert.deepEqual(toolsByName.get('human_takeover')?._meta?.ui, {
      resourceUri: HI0_MCP_APP_RESOURCE_URI,
    });
    assert.deepEqual(toolsByName.get(HI0_MCP_PRESENT_TOOL_NAME)?._meta?.ui, {
      resourceUri: HI0_MCP_PRESENT_RESOURCE_URI,
    });
    assert.equal(
      toolsByName.get(HI0_MCP_PRESENT_TOOL_NAME)?._meta?.['com.google.antigravity/ui'],
      undefined,
    );
    assert.equal(toolsByName.get('hi0_screenshot')?._meta, undefined);
    assert.equal(toolsByName.get('hi0_search')?._meta, undefined);

    for (const hiddenName of [
      'hi0_app_frame',
      'hi0_app_control',
      'hi0_app_input',
      HI0_MCP_PRESENT_RPC_TOOL_NAME,
    ]) {
      assert.deepEqual(toolsByName.get(hiddenName)?._meta?.ui, { visibility: ['app'] });
    }

    // 3. resources/list and resources/read serve both single-file MCP App HTML bundles with dynamic port CSP
    const resList = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({ jsonrpc: '2.0', id: 12, method: 'resources/list', params: {} }),
    });
    const resListBody = (await resList.json()) as {
      result: {
        resources: Array<{
          uri: string;
          mimeType: string;
          _meta?: { ui?: { csp?: { connectDomains?: string[] } } };
        }>;
      };
    };
    const appDescriptor = resListBody.result.resources.find(
      (r) => r.uri === HI0_MCP_APP_RESOURCE_URI,
    );
    assert.ok(appDescriptor);
    assert.equal(appDescriptor.mimeType, MCP_APP_MIME_TYPE);
    assert.ok(
      appDescriptor._meta?.ui?.csp?.connectDomains?.includes(`ws://127.0.0.1:${hub.port}`),
    );
    const presentDescriptor = resListBody.result.resources.find(
      (r) => r.uri === HI0_MCP_PRESENT_RESOURCE_URI,
    );
    assert.ok(presentDescriptor);
    assert.equal(presentDescriptor.mimeType, MCP_APP_MIME_TYPE);
    assert.ok(
      presentDescriptor._meta?.ui?.csp?.connectDomains?.includes(`http://127.0.0.1:${hub.port}`),
    );

    const resRead = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 13,
        method: 'resources/read',
        params: { uri: HI0_MCP_APP_RESOURCE_URI },
      }),
    });
    const resReadBody = (await resRead.json()) as {
      result: {
        contents: Array<{
          uri: string;
          mimeType: string;
          text: string;
          _meta?: { ui?: { csp?: { connectDomains?: string[] } } };
        }>;
      };
    };
    const appContent = resReadBody.result.contents[0];
    assert.equal(appContent?.uri, HI0_MCP_APP_RESOURCE_URI);
    assert.equal(appContent?.mimeType, MCP_APP_MIME_TYPE);
    assert.ok(appContent.text.startsWith('<!doctype html>'));
    assert.ok(Buffer.byteLength(appContent.text, 'utf8') < 10 * 1024 * 1024);
    assert.doesNotMatch(appContent.text, /<iframe/i);
    assert.doesNotMatch(appContent.text, /<script[^>]+src=/i);
    assert.ok(appContent._meta?.ui?.csp?.connectDomains?.includes(`http://127.0.0.1:${hub.port}`));

    const presentRead = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 130,
        method: 'resources/read',
        params: { uri: HI0_MCP_PRESENT_RESOURCE_URI },
      }),
    });
    const presentReadBody = (await presentRead.json()) as {
      result: {
        contents: Array<{
          uri: string;
          mimeType: string;
          text: string;
          _meta?: { ui?: { csp?: { connectDomains?: string[] } } };
        }>;
      };
    };
    const presentContent = presentReadBody.result.contents[0];
    assert.equal(presentContent?.uri, HI0_MCP_PRESENT_RESOURCE_URI);
    assert.equal(presentContent?.mimeType, MCP_APP_MIME_TYPE);
    assert.ok(presentContent.text.startsWith('<!doctype html>'));
    assert.ok(Buffer.byteLength(presentContent.text, 'utf8') < 10 * 1024 * 1024);
    assert.doesNotMatch(presentContent.text, /<iframe/i);
    assert.doesNotMatch(presentContent.text, /<script[^>]+src=/i);
    assert.ok(
      presentContent._meta?.ui?.csp?.connectDomains?.includes(`http://127.0.0.1:${hub.port}`),
    );

    // 4. Entrypoint launch hi0_execute({}) delivers scoped viewer grant ONLY in _meta, NEVER in content
    const launchRes = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 14,
        method: 'tools/call',
        params: { name: 'hi0_execute', arguments: {} },
      }),
    });
    const launchBody = (await launchRes.json()) as {
      result: {
        isError: boolean;
        content: Array<{ type: string; text?: string }>;
        structuredContent?: { mode?: string };
        _meta?: { 'hi0/viewer'?: { wsUrl: string; httpUrl: string; token: string } };
      };
    };
    assert.equal(launchBody.result.isError, false);
    assert.equal(launchBody.result.structuredContent?.mode, 'live_viewer');
    const viewerMeta = launchBody.result._meta?.['hi0/viewer'];
    assert.ok(viewerMeta?.token && viewerMeta.token.length >= 32);
    assert.equal(viewerMeta.wsUrl, `ws://127.0.0.1:${hub.port}/ws/mcp-viewer`);
    assert.equal(viewerMeta.httpUrl, `http://127.0.0.1:${hub.port}`);
    assert.equal(
      JSON.stringify(launchBody.result.content).includes(viewerMeta.token),
      false,
      'Viewer grant token must never leak into model-visible content',
    );

    // 5. Mutating app-only tools reject missing/forged viewerToken (prevents prompt-injected LLM calls)
    const badCtrlRes = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 15,
        method: 'tools/call',
        params: { name: 'hi0_app_control', arguments: { action: 'takeover' } },
      }),
    });
    const badCtrlBody = (await badCtrlRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    assert.equal(badCtrlBody.result.isError, true);
    assert.match(badCtrlBody.result.content[0]?.text ?? '', /INVALID_VIEWER_TOKEN/);

    // Input rejected while in AGENT_CONTROL even with valid token
    const gatedInputRes = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 16,
        method: 'tools/call',
        params: {
          name: 'hi0_app_input',
          arguments: { kind: 'click', x: 100, y: 100, viewerToken: viewerMeta.token },
        },
      }),
    });
    const gatedInputBody = (await gatedInputRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    assert.equal(gatedInputBody.result.isError, true);
    assert.match(gatedInputBody.result.content[0]?.text ?? '', /TAKEOVER_REQUIRED/);

    // Valid token allows takeover & handback with epoch fencing
    const epochBefore = hub.arbiter.getSnapshot().epoch;
    const takeOverRes = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 17,
        method: 'tools/call',
        params: {
          name: 'hi0_app_control',
          arguments: { action: 'takeover', viewerToken: viewerMeta.token },
        },
      }),
    });
    const takeOverBody = (await takeOverRes.json()) as { result: { isError: boolean } };
    assert.equal(takeOverBody.result.isError, false);
    assert.equal(hub.arbiter.getSnapshot().state, 'HUMAN_TAKEOVER');
    assert.equal(hub.arbiter.getSnapshot().locked, true);

    const handBackRes = await fetch(`${hub.url}/mcp?user=antigravity-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': uiSid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 18,
        method: 'tools/call',
        params: {
          name: 'hi0_app_control',
          arguments: { action: 'handback', viewerToken: viewerMeta.token },
        },
      }),
    });
    const handBackBody = (await handBackRes.json()) as { result: { isError: boolean } };
    assert.equal(handBackBody.result.isError, false);
    assert.equal(hub.arbiter.getSnapshot().state, 'AGENT_CONTROL');
    assert.equal(hub.arbiter.getSnapshot().epoch, epochBefore + 1);

    // 6. /ws/mcp-viewer rejects missing/bad token, accepts sandboxed Origin: null with valid token,
    //    while /ws/control still strictly rejects Origin: null
    const noTokenRejection = await waitWsFailure(viewerMeta.wsUrl, { Origin: 'null' });
    assert.equal(noTokenRejection, 403);

    const controlNullOrigin = await waitWsFailure(
      `ws://127.0.0.1:${hub.port}/ws/control`,
      { Origin: 'null' },
    );
    assert.equal(controlNullOrigin, 403);

    const client = await connectWs(`${viewerMeta.wsUrl}?token=${viewerMeta.token}`, {
      Origin: 'null',
    });
    try {
      const initialStateMsg = await client.nextJson((m) => m.type === 'state');
      assert.equal(
        (initialStateMsg.state as { controlState?: string }).controlState,
        'AGENT_CONTROL',
      );

      // Sending input while AGENT_CONTROL fails closed
      const errPromise = client.nextJson((m) => m.type === 'error');
      client.ws.send(JSON.stringify({ type: 'input', kind: 'click', x: 50, y: 50 }));
      const errMsg = await errPromise;
      assert.match(String(errMsg.error ?? ''), /TAKEOVER_REQUIRED/);

      // Takeover over WS transitions arbiter and pushes updated state
      const takeStatePromise = client.nextJson(
        (m) =>
          m.type === 'state' &&
          (m.state as { controlState?: string })?.controlState === 'HUMAN_TAKEOVER',
      );
      client.ws.send(JSON.stringify({ type: 'takeover' }));
      await takeStatePromise;
      assert.equal(hub.arbiter.getSnapshot().state, 'HUMAN_TAKEOVER');

      // Pin / unpin window over WS keeps pinnedWindowId synced cleanly
      const unpinPromise = client.nextJson(
        (m) => m.type === 'state' && (m.state as { pinnedWindowId?: string | null })?.pinnedWindowId === null,
      );
      client.ws.send(JSON.stringify({ type: 'pin_window', windowId: null }));
      await unpinPromise;

      // Handback over WS returns AGENT_CONTROL and bumps epoch
      const epochBeforeWsHandback = hub.arbiter.getSnapshot().epoch;
      const backStatePromise = client.nextJson(
        (m) =>
          m.type === 'state' &&
          (m.state as { controlState?: string })?.controlState === 'AGENT_CONTROL',
      );
      client.ws.send(JSON.stringify({ type: 'handback' }));
      await backStatePromise;
      assert.equal(hub.arbiter.getSnapshot().epoch, epochBeforeWsHandback + 1);
    } finally {
      client.close();
    }

    // 7. DELETE /mcp revokes viewer grant token
    const delRes = await fetch(`${hub.url}/mcp`, {
      method: 'DELETE',
      headers: { 'Mcp-Session-Id': uiSid },
    });
    assert.equal(delRes.status, 204);

    const revokedRejection = await waitWsFailure(
      `${viewerMeta.wsUrl}?token=${viewerMeta.token}`,
      { Origin: 'null' },
    );
    assert.equal(revokedRejection, 403);
  } finally {
    await hub.close();
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test('MCP Apps host profile routing distinguishes Antigravity vs inline-only hosts (Claude Desktop / ChatGPT)', async () => {
  assert.equal(detectMcpAppHostProfile(undefined), 'none');
  assert.equal(
    detectMcpAppHostProfile({
      clientInfo: { name: 'antigravity-desktop' },
      capabilities: { extensions: { [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] } } },
    }),
    'antigravity',
  );
  assert.equal(
    detectMcpAppHostProfile({
      clientInfo: { name: 'agy' },
      capabilities: { extensions: { [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] } } },
    }),
    'antigravity',
  );
  assert.equal(
    detectMcpAppHostProfile({
      clientInfo: { name: 'custom-ide' },
      capabilities: {
        extensions: {
          [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] },
          'com.google.antigravity/ui': {},
        },
      },
    }),
    'antigravity',
  );
  assert.equal(
    detectMcpAppHostProfile({
      clientInfo: { name: 'claude-desktop' },
      capabilities: { extensions: { [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] } } },
    }),
    'inline',
  );

  const wsDir = mkdtempSync(join(tmpdir(), 'hi0-mcp-inline-'));
  const hub = await createHubServer({
    port: 0,
    workspaceDir: wsDir,
    initialControlState: 'AGENT_CONTROL',
  });

  try {
    const regRes = await fetch(`${hub.url}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'claude-desktop', displayName: 'Claude Desktop' }),
    });
    assert.equal(regRes.status, 200);

    const initRes = await fetch(`${hub.url}/mcp?user=claude-desktop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          clientInfo: { name: 'claude-desktop' },
          capabilities: {
            extensions: {
              [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] },
            },
          },
        },
      }),
    });
    assert.equal(initRes.status, 200);
    const sid = initRes.headers.get('mcp-session-id')!;

    const listRes = await fetch(`${hub.url}/mcp?user=claude-desktop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    const listBody = (await listRes.json()) as {
      result: {
        tools: Array<{
          name: string;
          inputSchema?: { required?: string[] };
          _meta?: Record<string, unknown>;
        }>;
      };
    };
    const toolsByName = new Map(listBody.result.tools.map((t) => [t.name, t]));
    assert.equal(toolsByName.size, 9);

    // Inline hosts MUST NOT attach UI to high-frequency hi0_execute
    const execTool = toolsByName.get('hi0_execute');
    assert.equal(execTool?._meta, undefined);
    assert.equal(execTool?.inputSchema?.required?.includes('code'), true);

    // Inline hosts attach inline live view to hi0_screenshot + human_takeover, and present-card to hi0_present
    assert.deepEqual(toolsByName.get('hi0_screenshot')?._meta?.ui, {
      resourceUri: HI0_MCP_APP_RESOURCE_URI,
    });
    assert.equal(toolsByName.get('hi0_screenshot')?._meta?.['com.google.antigravity/ui'], undefined);
    assert.deepEqual(toolsByName.get('human_takeover')?._meta?.ui, {
      resourceUri: HI0_MCP_APP_RESOURCE_URI,
    });
    assert.deepEqual(toolsByName.get(HI0_MCP_PRESENT_TOOL_NAME)?._meta?.ui, {
      resourceUri: HI0_MCP_PRESENT_RESOURCE_URI,
    });

    // Zero-arg hi0_execute({}) is NOT a live-viewer entrypoint on inline-only hosts
    const emptyExecRes = await fetch(`${hub.url}/mcp?user=claude-desktop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'hi0_execute', arguments: {} },
      }),
    });
    const emptyExecBody = (await emptyExecRes.json()) as {
      result: { isError: boolean; structuredContent?: { mode?: string } };
    };
    assert.equal(emptyExecBody.result.isError, true);
    assert.notEqual(emptyExecBody.result.structuredContent?.mode, 'live_viewer');
  } finally {
    await hub.close();
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test('hi0_present inline preview, Hybrid Hi0 App HTTP proxy, hi0_present_rpc fallback, and token revocation', async () => {
  const wsDir = mkdtempSync(join(tmpdir(), 'hi0-mcp-present-'));
  mkdirSync(join(wsDir, 'out'), { recursive: true });
  writeFileSync(
    join(wsDir, 'out', 'preview.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#2563eb"/></svg>',
    'utf8',
  );

  // Ephemeral mock container HTTP backend
  const backendServer = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      const payload = JSON.stringify({ ok: true, engine: 'blender-mock' });
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      });
      res.end(payload);
      return;
    }
    if (req.method === 'POST' && req.url === '/api/action') {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        controlId?: string;
        value?: unknown;
        state?: Record<string, unknown>;
      };
      const bevel = Number(body.state?.bevel ?? body.value ?? 0.2);
      const updatedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="12" fill="#10b981"/></svg>`;
      const payload = JSON.stringify({
        ok: true,
        statusText: `Rendered bevel=${bevel}`,
        metrics: [{ label: 'Bevel', value: `${bevel}mm` }],
        state: { ...(body.state ?? {}), bevel },
        imageBase64: Buffer.from(updatedSvg, 'utf8').toString('base64'),
        imageMimeType: 'image/svg+xml',
      });
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      });
      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolveListen) => {
    backendServer.listen(0, '127.0.0.1', () => resolveListen());
  });
  const backendPort = (backendServer.address() as net.AddressInfo).port;

  const devPortProxy = new DevPortProxyManager({
    getLauncherPort: () => null,
    getHubPort: () => 0,
    openTunnel: async (guestPort: number) =>
      new Promise((resolveTunnel, rejectTunnel) => {
        const socket = net.createConnection({ host: '127.0.0.1', port: guestPort });
        socket.once('connect', () => resolveTunnel({ socket, initialData: Buffer.alloc(0) }));
        socket.once('error', rejectTunnel);
      }),
  });

  const revealedArgs: string[][] = [];
  const hub = await createHubServer({
    port: 0,
    workspaceDir: wsDir,
    devPortProxy,
    initialControlState: 'AGENT_CONTROL',
    openInFinder: async (args) => {
      revealedArgs.push(args);
    },
  });

  try {
    const regRes = await fetch(`${hub.url}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'antigravity-present', displayName: 'Antigravity Present' }),
    });
    assert.equal(regRes.status, 200);

    const initRes = await fetch(`${hub.url}/mcp?user=antigravity-present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          clientInfo: { name: 'antigravity' },
          capabilities: {
            extensions: {
              [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] },
            },
          },
        },
      }),
    });
    assert.equal(initRes.status, 200);
    const sid = initRes.headers.get('mcp-session-id')!;

    // 1. Path traversal imagePath is safely confined and never leaks host files
    const traversalRes = await fetch(`${hub.url}/mcp?user=antigravity-present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_TOOL_NAME,
          arguments: { title: 'Traversal Check', imagePath: '../../etc/passwd' },
        },
      }),
    });
    const traversalBody = (await traversalRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: { previewDataUrl?: string; previewNote?: string; hasBackend: boolean };
      };
    };
    assert.equal(traversalBody.result.isError, false);
    assert.equal(traversalBody.result.structuredContent.previewDataUrl, undefined);
    assert.match(traversalBody.result.structuredContent.previewNote ?? '', /not found/i);
    assert.equal(traversalBody.result.structuredContent.hasBackend, false);

    // 2. Reserved internal container port is rejected
    const reservedRes = await fetch(`${hub.url}/mcp?user=antigravity-present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_TOOL_NAME,
          arguments: { title: 'Bad Port', backend: { port: 48080 } },
        },
      }),
    });
    const reservedBody = (await reservedRes.json()) as { result: { isError: boolean } };
    assert.equal(reservedBody.result.isError, true);

    // 3. Valid Hybrid Hi0 App presentation embeds offline snapshot + scoped _meta['hi0/present'] token
    const presentRes = await fetch(`${hub.url}/mcp?user=antigravity-present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_TOOL_NAME,
          arguments: {
            title: 'Blender Studio Preview',
            subtitle: 'Cycles 64 spp',
            imagePath: '/workspace/out/preview.svg',
            markdown: '### Ready\n- Exported GLB + SVG preview',
            metrics: [{ label: 'Polygons', value: '12.4k', delta: '+4%' }],
            files: [{ path: '/workspace/out/preview.svg', title: 'Preview SVG' }],
            controls: [
              { id: 'bevel', label: 'Bevel', type: 'slider', min: 0, max: 5, step: 0.5, value: 1.5, unit: 'mm' },
              { id: 'export', label: 'Export GLB', type: 'button', primary: true },
            ],
            state: { bevel: 1.5 },
            backend: { port: backendPort, actionPath: '/api/action', healthPath: '/health' },
          },
        },
      }),
    });
    const presentBody = (await presentRes.json()) as {
      result: {
        isError: boolean;
        content: Array<{ type: string; text?: string }>;
        structuredContent: {
          kind: string;
          previewDataUrl?: string;
          hasBackend: boolean;
          openUrl?: string;
          files?: Array<{ path: string; sizeBytes?: number }>;
        };
        _meta?: { 'hi0/present'?: { httpUrl: string; token: string; port: number } };
      };
    };
    assert.equal(presentBody.result.isError, false);
    assert.equal(presentBody.result.structuredContent.kind, 'hybrid_app');
    assert.equal(presentBody.result.structuredContent.hasBackend, true);
    assert.ok(
      presentBody.result.structuredContent.previewDataUrl?.startsWith('data:image/svg+xml;base64,'),
    );
    assert.ok((presentBody.result.structuredContent.files?.[0]?.sizeBytes ?? 0) > 20);
    assert.equal(
      presentBody.result.structuredContent.openUrl,
      `http://${backendPort}.hi0.localhost:${hub.port}`,
    );

    const presentMeta = presentBody.result._meta?.['hi0/present'];
    assert.ok(presentMeta?.token && presentMeta.token.length >= 32);
    assert.equal(presentMeta.port, backendPort);
    const modelText = JSON.stringify(presentBody.result.content);
    assert.equal(modelText.includes(presentMeta.token), false, 'presentToken must never leak to LLM content');
    assert.equal(modelText.includes('data:image/svg+xml;base64,'), false, 'previewDataUrl must not bloat LLM content');

    // 4. Hub HTTP proxy CORS preflight + strict X-Hi0-Present-Token enforcement (Origin: null allowed with token)
    const preflightRes = await fetch(`${hub.url}/api/mcp-app-proxy/action`, {
      method: 'OPTIONS',
      headers: { Origin: 'null' },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), '*');
    assert.match(preflightRes.headers.get('access-control-allow-headers') ?? '', /X-Hi0-Present-Token/i);

    const noTokenHealth = await fetch(`${hub.url}/api/mcp-app-proxy/health`, {
      headers: { Origin: 'null' },
    });
    assert.equal(noTokenHealth.status, 403);

    const badTokenAction = await fetch(`${hub.url}/api/mcp-app-proxy/action`, {
      method: 'POST',
      headers: {
        Origin: 'null',
        'Content-Type': 'application/json',
        'X-Hi0-Present-Token': 'forged-token-0000000000000000',
      },
      body: JSON.stringify({ controlId: 'bevel', value: 2 }),
    });
    assert.equal(badTokenAction.status, 403);

    const okHealth = await fetch(`${hub.url}/api/mcp-app-proxy/health`, {
      headers: { Origin: 'null', 'X-Hi0-Present-Token': presentMeta.token },
    });
    assert.equal(okHealth.status, 200);
    const okHealthJson = (await okHealth.json()) as {
      ok: boolean;
      data?: { ok: boolean; engine: string };
    };
    assert.equal(okHealthJson.ok, true);
    assert.equal(okHealthJson.data?.engine, 'blender-mock');

    const okAction = await fetch(`${hub.url}/api/mcp-app-proxy/action`, {
      method: 'POST',
      headers: {
        Origin: 'null',
        'Content-Type': 'application/json',
        'X-Hi0-Present-Token': presentMeta.token,
      },
      body: JSON.stringify({ controlId: 'bevel', value: 3.5, state: { bevel: 3.5 } }),
    });
    assert.equal(okAction.status, 200);
    const okActionJson = (await okAction.json()) as {
      ok: boolean;
      data?: { statusText: string; imageBase64: string; state: { bevel: number } };
    };
    assert.equal(okActionJson.ok, true);
    assert.equal(okActionJson.data?.statusText, 'Rendered bevel=3.5');
    assert.equal(okActionJson.data?.state?.bevel, 3.5);
    assert.ok(okActionJson.data?.imageBase64);

    // 5. hi0_present_rpc hidden fallback tool enforces token and proxies health/action
    const badRpcRes = await fetch(`${hub.url}/mcp?user=antigravity-present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_RPC_TOOL_NAME,
          arguments: { presentToken: 'bad-token-0000000000', kind: 'health' },
        },
      }),
    });
    const badRpcBody = (await badRpcRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    assert.equal(badRpcBody.result.isError, true);
    assert.match(badRpcBody.result.content[0]?.text ?? '', /INVALID_PRESENT_TOKEN/);

    const okRpcActionRes = await fetch(`${hub.url}/mcp?user=antigravity-present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_RPC_TOOL_NAME,
          arguments: {
            presentToken: presentMeta.token,
            kind: 'action',
            payload: { controlId: 'bevel', value: 4.0, state: { bevel: 4.0 } },
          },
        },
      }),
    });
    const okRpcActionBody = (await okRpcActionRes.json()) as {
      result: { isError: boolean; structuredContent: { ok: boolean; data?: { statusText: string } } };
    };
    assert.equal(okRpcActionBody.result.isError, false);
    assert.equal(okRpcActionBody.result.structuredContent.data?.statusText, 'Rendered bevel=4');

    // 6. DELETE /mcp revokes presentToken across both HTTP proxy and hi0_present_rpc
    const delRes = await fetch(`${hub.url}/mcp`, {
      method: 'DELETE',
      headers: { 'Mcp-Session-Id': sid },
    });
    assert.equal(delRes.status, 204);

    const revokedHealth = await fetch(`${hub.url}/api/mcp-app-proxy/health`, {
      headers: { Origin: 'null', 'X-Hi0-Present-Token': presentMeta.token },
    });
    assert.equal(revokedHealth.status, 403);
  } finally {
    await hub.close();
    await new Promise<void>((resolveClose) => backendServer.close(() => resolveClose()));
    rmSync(wsDir, { recursive: true, force: true });
  }
});

test('DevPortProxyManager.requestGuestJson falls back cleanly on legacy 501 CONNECT guest_launcher', async () => {
  let tunnelAttempts = 0;
  let fallbackCalls = 0;
  const proxy = new DevPortProxyManager({
    getLauncherPort: () => null,
    getHubPort: () => 17700,
    openTunnel: async () => {
      tunnelAttempts += 1;
      throw new Error("Tunnel handshake rejected: HTTP/1.0 501 Unsupported method ('CONNECT')");
    },
    requestGuestJsonFallback: async (guestPort, opts) => {
      fallbackCalls += 1;
      return {
        ok: true,
        status: 200,
        data: { ok: true, guestPort, method: opts.method, path: opts.path, body: opts.body },
      };
    },
  });

  const r1 = await proxy.requestGuestJson(8765, { method: 'GET', path: '/health' });
  assert.equal(r1.ok, true);
  assert.equal(r1.status, 200);
  assert.deepEqual(r1.data, { ok: true, guestPort: 8765, method: 'GET', path: '/health', body: undefined });
  assert.equal(tunnelAttempts, 1);
  assert.equal(fallbackCalls, 1);

  // Subsequent request within 30s TTL skips redundant failed CONNECT handshake
  const r2 = await proxy.requestGuestJson(8765, {
    method: 'POST',
    path: '/api/action',
    body: { controlId: 'yaw', value: 45 },
  });
  assert.equal(r2.ok, true);
  assert.equal(tunnelAttempts, 1);
  assert.equal(fallbackCalls, 2);
});

function buildTinyTestGlb(): Buffer {
  // Single right triangle (3 vertices * 3 float32 = 36 bytes, 3 uint16 indices = 6 bytes -> padded to 44 bytes)
  const bin = Buffer.alloc(44);
  const verts = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  verts.forEach((v, i) => bin.writeFloatLE(v, i * 4));
  bin.writeUInt16LE(0, 36);
  bin.writeUInt16LE(1, 38);
  bin.writeUInt16LE(2, 40);

  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, translation: [0.5, 0, 0] }],
    materials: [
      {
        pbrMetallicRoughness: {
          baseColorFactor: [0.8, 0.2, 0.1, 1.0],
          metallicFactor: 0.9,
          roughnessFactor: 0.25,
        },
      },
    ],
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }],
      },
    ],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const pad = (4 - (jsonBuf.length % 4)) % 4;
  if (pad > 0) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(pad, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + bin.length;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0); // 'glTF'
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16); // 'JSON'
  jsonBuf.copy(out, 20);
  const binChunkOff = 20 + jsonBuf.length;
  out.writeUInt32LE(bin.length, binChunkOff);
  out.writeUInt32LE(0x004e4942, binChunkOff + 4); // 'BIN\0'
  bin.copy(out, binChunkOff + 8);
  return out;
}

test('parseGlb decodes glTF 2.0 binary and hi0_present proxies live/offline 3D GLB models safely', async () => {
  const glbBuf = buildTinyTestGlb();
  const parsed = parseGlb(glbBuf.buffer.slice(glbBuf.byteOffset, glbBuf.byteOffset + glbBuf.byteLength));
  assert.equal(parsed.triangles, 1);
  assert.equal(parsed.primitives.length, 1);
  assert.equal(parsed.parts.length, 1);
  assert.equal(parsed.primitives[0]?.material.metallic, 0.9);
  assert.ok(parsed.radius > 0.4);

  const wsDir = mkdtempSync(join(tmpdir(), 'hi0-mcp-glb-'));
  mkdirSync(join(wsDir, 'out'), { recursive: true });
  writeFileSync(join(wsDir, 'out', 'camera.glb'), glbBuf);

  const glbB64 = glbBuf.toString('base64');
  const backendServer = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      const payload = JSON.stringify({ ok: true, engine: 'blender-5.1-mock' });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
      res.end(payload);
      return;
    }
    if (req.method === 'GET' && req.url === '/api/model') {
      const payload = JSON.stringify({ ok: true, modelBase64: glbB64 });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => backendServer.listen(0, '127.0.0.1', () => r()));
  const backendPort = (backendServer.address() as net.AddressInfo).port;

  const devPortProxy = new DevPortProxyManager({
    getLauncherPort: () => null,
    getHubPort: () => 0,
    openTunnel: async (guestPort) =>
      new Promise((resolveTunnel, rejectTunnel) => {
        const socket = net.createConnection({ host: '127.0.0.1', port: guestPort });
        socket.once('connect', () => resolveTunnel({ socket, initialData: Buffer.alloc(0) }));
        socket.once('error', rejectTunnel);
      }),
  });

  const revealedArgs: string[][] = [];
  const hub = await createHubServer({
    port: 0,
    workspaceDir: wsDir,
    devPortProxy,
    initialControlState: 'AGENT_CONTROL',
    openInFinder: async (args) => {
      revealedArgs.push(args);
    },
  });

  try {
    await fetch(`${hub.url}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'antigravity-glb', displayName: 'Antigravity GLB' }),
    });
    const initRes = await fetch(`${hub.url}/mcp?user=antigravity-glb`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          clientInfo: { name: 'antigravity' },
          capabilities: { extensions: { [MCP_APP_EXTENSION_ID]: { mimeTypes: [MCP_APP_MIME_TYPE] } } },
        },
      }),
    });
    const sid = initRes.headers.get('mcp-session-id')!;

    const presRes = await fetch(`${hub.url}/mcp?user=antigravity-glb`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_TOOL_NAME,
          arguments: {
            title: 'Blender GLB Test',
            layout: 'studio_3d',
            modelPath: '/workspace/out/camera.glb',
            backend: { port: backendPort, modelPath: '/api/model' },
          },
        },
      }),
    });
    const presBody = (await presRes.json()) as {
      result: {
        isError: boolean;
        content: Array<{ text?: string }>;
        structuredContent: { layout?: string; modelBase64?: string };
        _meta?: { 'hi0/present'?: { token: string; modelPath?: string } };
      };
    };
    assert.equal(presBody.result.isError, false);
    assert.equal(presBody.result.structuredContent.layout, 'studio_3d');
    assert.equal(presBody.result.structuredContent.modelBase64, glbB64);
    assert.equal(JSON.stringify(presBody.result.content).includes(glbB64), false);
    const token = presBody.result._meta?.['hi0/present']?.token;
    assert.ok(token);
    assert.equal(presBody.result._meta?.['hi0/present']?.modelPath, '/api/model');

    // Direct HTTP proxy /api/mcp-app-proxy/model
    const modelHttpRes = await fetch(`${hub.url}/api/mcp-app-proxy/model`, {
      headers: { Origin: 'null', 'X-Hi0-Present-Token': token },
    });
    assert.equal(modelHttpRes.status, 200);
    const modelHttpJson = (await modelHttpRes.json()) as { ok: boolean; data?: { modelBase64?: string } };
    assert.equal(modelHttpJson.ok, true);
    assert.equal(modelHttpJson.data?.modelBase64, glbB64);

    // App-only hi0_present_rpc fallback with kind="model"
    const modelRpcRes = await fetch(`${hub.url}/mcp?user=antigravity-glb`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_RPC_TOOL_NAME,
          arguments: { presentToken: token, kind: 'model' },
        },
      }),
    });
    const modelRpcBody = (await modelRpcRes.json()) as {
      result: { isError: boolean; structuredContent: { ok: boolean; data?: { modelBase64?: string } } };
    };
    assert.equal(modelRpcBody.result.isError, false);
    assert.equal(modelRpcBody.result.structuredContent.data?.modelBase64, glbB64);

    // One-click Finder reveal endpoint strictly enforces token & workspace confinement
    const badReveal = await fetch(`${hub.url}/api/mcp-app-proxy/reveal`, {
      method: 'POST',
      headers: { Origin: 'null', 'Content-Type': 'application/json', 'X-Hi0-Present-Token': token },
      body: JSON.stringify({ path: '../../etc/passwd' }),
    });
    assert.equal(badReveal.status, 404);
    assert.equal(revealedArgs.length, 0);

    const okReveal = await fetch(`${hub.url}/api/mcp-app-proxy/reveal`, {
      method: 'POST',
      headers: { Origin: 'null', 'Content-Type': 'application/json', 'X-Hi0-Present-Token': token },
      body: JSON.stringify({ path: '/workspace/out/camera.glb' }),
    });
    assert.equal(okReveal.status, 200);
    assert.equal(revealedArgs.length, 1);
    assert.equal(revealedArgs[0]?.[0], '-R');
    assert.ok(revealedArgs[0]?.[1]?.endsWith('camera.glb'));

    // Hybrid 3D, Media, and Data Studio recipes are all discoverable via hi0_search
    const matched3d = searchCodeModeRecipes('blender 3d 支架');
    assert.ok(matched3d.some((r) => r.id === 'hybrid_3d_blender_studio'));
    const matchedMedia = searchCodeModeRecipes('photo 调色 before after');
    assert.ok(matchedMedia.some((r) => r.id === 'hybrid_media_studio'));
    const matchedData = searchCodeModeRecipes('saas runway 财务预测');
    assert.ok(matchedData.some((r) => r.id === 'hybrid_data_studio'));

    // hi0_present files schema accepts sizeBytes returned directly from studio /health
    const filesItemProps = HI0_PRESENT_TOOL_DEFINITION.inputSchema.properties.files.items.properties;
    assert.equal(filesItemProps.sizeBytes.type, 'number');

    // hi0_present studio_media inlines beforeImagePath safely and passes mediaMeta
    const pngTiny = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
      'base64',
    );
    writeFileSync(join(wsDir, 'out', 'before.png'), pngTiny);
    writeFileSync(join(wsDir, 'out', 'after.png'), pngTiny);
    const mediaPresRes = await fetch(`${hub.url}/mcp?user=antigravity-glb`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_TOOL_NAME,
          arguments: {
            title: 'CineGrade Studio',
            layout: 'studio_media',
            imagePath: '/workspace/out/after.png',
            beforeImagePath: '/workspace/out/before.png',
            mediaMeta: { width: 1440, height: 960, format: 'PNG' },
            controls: [{ id: 'exposure', label: 'Exposure', type: 'slider', section: 'color', value: 0.2 }],
          },
        },
      }),
    });
    const mediaBody = (await mediaPresRes.json()) as {
      result: {
        isError: boolean;
        content: Array<{ text?: string }>;
        structuredContent: {
          layout?: string;
          previewDataUrl?: string;
          beforePreviewDataUrl?: string;
          mediaMeta?: { width?: number; height?: number };
        };
      };
    };
    assert.equal(mediaBody.result.isError, false);
    assert.equal(mediaBody.result.structuredContent.layout, 'studio_media');
    assert.ok(mediaBody.result.structuredContent.beforePreviewDataUrl?.startsWith('data:image/png;base64,'));
    assert.equal(mediaBody.result.structuredContent.mediaMeta?.width, 1440);
    assert.equal(JSON.stringify(mediaBody.result.content).includes('data:image/png;base64,'), false);

    // hi0_present studio_data sanitizes and embeds chart + table offline snapshot
    const dataPresRes = await fetch(`${hub.url}/mcp?user=antigravity-glb`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': sid },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: HI0_MCP_PRESENT_TOOL_NAME,
          arguments: {
            title: 'Runway Studio',
            layout: 'studio_data',
            chart: {
              type: 'area',
              title: 'ARR Projection',
              xLabels: ['M1', 'M2', 'M3'],
              yPrefix: '$',
              series: [{ id: 'arr', label: 'ARR', color: '#3b82f6', values: [480000, 520000, 565000] }],
            },
            table: {
              columns: [
                { key: 'month', label: 'Month' },
                { key: 'arr', label: 'ARR', format: 'currency' },
              ],
              rows: [
                { month: 'M1', arr: 480000 },
                { month: 'M2', arr: 520000 },
              ],
            },
            controls: [{ id: 'growth', label: 'MoM Growth', type: 'slider', section: 'drivers', value: 9 }],
          },
        },
      }),
    });
    const dataBody = (await dataPresRes.json()) as {
      result: {
        isError: boolean;
        structuredContent: {
          layout?: string;
          chart?: { series?: Array<{ id: string }> };
          table?: { rows?: Array<Record<string, unknown>> };
        };
      };
    };
    assert.equal(dataBody.result.isError, false);
    assert.equal(dataBody.result.structuredContent.layout, 'studio_data');
    assert.equal(dataBody.result.structuredContent.chart?.series?.[0]?.id, 'arr');
    assert.equal(dataBody.result.structuredContent.table?.rows?.length, 2);

    // All three Python studio harnesses compile cleanly and parse Python bool/None/unicode initial_state via json.loads
    const pyCheck = execFileSync(
      'python3',
      [
        '-c',
        `
import json, sys
ns = {"json": json, "os": __import__("os"), "time": __import__("time")}
exec(sys.stdin.read(), ns)
init_state = {"show_phone": False, "wireframe": True, "note": None, "label": '极简 "支架"'}
state_lit = json.dumps(json.dumps(init_state, ensure_ascii=False), ensure_ascii=False)
checks = [
    ("blender", ns["_BLENDER_STUDIO_HARNESS"]
        .replace("__HI0_STUDIO_NAME__", json.dumps("stand"))
        .replace("__HI0_STUDIO_PORT__", "8770")
        .replace("__HI0_INITIAL_STATE_JSON__", state_lit)
        .replace("__HI0_INIT_SAMPLES__", "16")
        .replace("__HI0_BUILDER_CODE__", "def build_scene(bpy, bmesh, state, ctx): pass")),
    ("media", ns["_MEDIA_STUDIO_HARNESS"]
        .replace("__HI0_STUDIO_NAME__", json.dumps("grade"))
        .replace("__HI0_STUDIO_PORT__", "8772")
        .replace("__HI0_SOURCE_PATH__", json.dumps("/tmp/src.png"))
        .replace("__HI0_PREVIEW_MAX_PX__", "1200")
        .replace("__HI0_INITIAL_STATE_JSON__", state_lit)
        .replace("__HI0_PROCESSOR_CODE__", "def process_media(img, state, ctx): return img")),
    ("data", ns["_DATA_STUDIO_HARNESS"]
        .replace("__HI0_STUDIO_NAME__", json.dumps("runway"))
        .replace("__HI0_STUDIO_PORT__", "8774")
        .replace("__HI0_INITIAL_STATE_JSON__", state_lit)
        .replace("__HI0_MODEL_CODE__", "def compute_model(state, ctx): pass")),
]
for label, src in checks:
    compile(src, f"{label}.py", "exec")
    state_line = [ln for ln in src.splitlines() if ln.startswith("STATE = ")][0]
    parsed_ns = {"json": json}
    exec(state_line, parsed_ns)
    assert parsed_ns["STATE"] == init_state, (label, parsed_ns["STATE"])
print("OK")
`,
      ],
      { input: HI0_PYTHON_STUDIO_SDK_SOURCE, encoding: 'utf8' },
    );
    assert.equal(pyCheck.trim(), 'OK');
  } finally {
    await hub.close();
    await new Promise<void>((r) => backendServer.close(() => r()));
    rmSync(wsDir, { recursive: true, force: true });
  }
});
