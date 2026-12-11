import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import {
  HI0_MCP_APP_RESOURCE_URI,
  MCP_APP_EXTENSION_ID,
  MCP_APP_MIME_TYPE,
} from '../src/mcp-app.js';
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
    assert.equal(toolsByName.size, 7);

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
    assert.equal(toolsByName.get('hi0_screenshot')?._meta, undefined);
    assert.equal(toolsByName.get('hi0_search')?._meta, undefined);

    for (const hiddenName of ['hi0_app_frame', 'hi0_app_control', 'hi0_app_input']) {
      assert.deepEqual(toolsByName.get(hiddenName)?._meta?.ui, { visibility: ['app'] });
    }

    // 3. resources/list and resources/read serve single-file MCP App HTML with dynamic port CSP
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
