import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { InputArbiter } from '../src/index.js';
import {
  createMcpRuntime,
  isAllowedNavigationUrl,
  type McpVmController,
} from '../src/mcp-runtime.js';
import { AppleContainerVmDriver, type CdpBatchCommand } from '../src/vm-driver.js';

function makeBaseVm(overrides: Partial<McpVmController> = {}): McpVmController {
  return {
    status: async () => ({
      engine: 'mock',
      name: 'hi0-space',
      image: 'hi0-runtime:v1',
      running: true,
      waylandReady: true,
      firewallActive: true,
      blockedCidrs: [],
      displayPort: 48080,
      launcherPort: 48081,
      apps: [],
    }),
    ensureRunning: async () => ({
      engine: 'mock',
      name: 'hi0-space',
      image: 'hi0-runtime:v1',
      running: true,
      waylandReady: true,
      firewallActive: true,
      blockedCidrs: [],
      displayPort: 48080,
      launcherPort: 48081,
      apps: [],
    }),
    launchApp: async (app) => ({ ok: true, app, pid: 100 }),
    installApp: async () => ({ ok: true }),
    reset: async () => ({
      engine: 'mock',
      name: 'hi0-space',
      image: 'hi0-runtime:v1',
      running: true,
      waylandReady: true,
      firewallActive: true,
      blockedCidrs: [],
      displayPort: 48080,
      launcherPort: 48081,
      apps: [],
    }),
    ...overrides,
  };
}

test('isAllowedNavigationUrl enforces strict scheme, host, userinfo, and /workspace file bounds', () => {
  assert.equal(isAllowedNavigationUrl('https://example.com/path?q=1'), true);
  assert.equal(isAllowedNavigationUrl('http://127.0.0.1:3000/app'), true);
  assert.equal(isAllowedNavigationUrl('about:blank'), true);
  assert.equal(isAllowedNavigationUrl('ABOUT:BLANK'), true);
  assert.equal(isAllowedNavigationUrl('file:///workspace/out/report.html'), true);
  assert.equal(isAllowedNavigationUrl('file://localhost/workspace/index.html'), true);

  // Blocked dangerous schemes, userinfo spoofing, traversal, and control chars
  for (const bad of [
    '',
    '   ',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'chrome://settings',
    'devtools://devtools/bundled/inspector.html',
    'about:srcdoc',
    'about:config',
    'https://github.com@evil.example/login',
    'http://user:pass@example.com/',
    'https://',
    'https://example.com/\r\nInjected: 1',
    'file:///etc/passwd',
    'file:///workspace/../etc/passwd',
    'file://evil.example/workspace/report.html',
    'file:///workspace/a%00b.html',
  ]) {
    assert.equal(isAllowedNavigationUrl(bad), false, `Expected rejected URL: ${JSON.stringify(bad)}`);
  }
});

test('evalPage executes inside cached CDP Isolated JS World, evicts on navigate/epoch, and self-heals stale context', async () => {
  const arbiter = new InputArbiter();
  let createWorldCalls = 0;
  let nextContextId = 100;
  let failStaleOnce = false;
  const evalContexts: Array<number | undefined> = [];

  const vm = makeBaseVm({
    cdpTargets: async () => [
      { targetId: 'tab-1', type: 'page', title: 'App', url: 'https://example.com', attached: true },
    ],
    cdpCommand: async <T>(method: string, params?: Record<string, unknown>, targetId?: string) => {
      if (method === 'Page.getFrameTree') {
        return {
          ok: true,
          targetId: targetId ?? 'tab-1',
          result: { frameTree: { frame: { id: 'frame-main' } } } as T,
        };
      }
      if (method === 'Page.createIsolatedWorld') {
        createWorldCalls += 1;
        assert.equal(params?.frameId, 'frame-main');
        assert.equal(params?.worldName, 'hi0_isolated');
        nextContextId += 1;
        return {
          ok: true,
          targetId: targetId ?? 'tab-1',
          result: { executionContextId: nextContextId } as T,
        };
      }
      if (method === 'Page.navigate') {
        return { ok: true, targetId: targetId ?? 'tab-1', result: {} as T };
      }
      if (method === 'Runtime.evaluate') {
        const ctxId = typeof params?.contextId === 'number' ? params.contextId : undefined;
        evalContexts.push(ctxId);
        if (failStaleOnce) {
          failStaleOnce = false;
          return {
            ok: false,
            targetId: targetId ?? 'tab-1',
            error: 'Cannot find context with specified id',
          };
        }
        const expr = String(params?.expression ?? '');
        if (expr.includes('window.__hi0Refs')) {
          return {
            ok: true,
            targetId: targetId ?? 'tab-1',
            result: {
              result: {
                value: {
                  url: 'https://example.com',
                  title: 'App',
                  viewport: { width: 1280, height: 800 },
                  nodes: [
                    {
                      tag: 'button',
                      role: 'button',
                      name: 'Submit',
                      text: 'Submit',
                      inViewport: true,
                      x: 120,
                      y: 80,
                      width: 90,
                      height: 36,
                    },
                  ],
                },
              },
            } as T,
          };
        }
        return {
          ok: true,
          targetId: targetId ?? 'tab-1',
          result: {
            result: {
              value: {
                url: 'https://example.com/next',
                title: 'Next',
                width: 1280,
                height: 800,
                matched: true,
              },
            },
          } as T,
        };
      }
      return { ok: true, targetId: targetId ?? 'tab-1', result: {} as T };
    },
  });

  const runtime = createMcpRuntime({ arbiter, vm });

  // 1. Two consecutive evaluations reuse the same cached isolated contextId (101)
  const o1 = await runtime.executeTool('ui_observe', { targetId: 'tab-1' });
  const o2 = await runtime.executeTool('ui_observe', { targetId: 'tab-1' });
  assert.equal(o1.ok, true);
  assert.equal(o2.ok, true);
  assert.equal(createWorldCalls, 1);
  assert.deepEqual(evalContexts, [101, 101]);

  // 2. Navigation invalidates cached isolated world so settle evaluation creates a new world (102)
  const nav = await runtime.executeTool('app_window', {
    action: 'navigate',
    targetId: 'tab-1',
    url: 'https://example.com/next',
  });
  assert.equal(nav.ok, true);
  assert.equal(createWorldCalls, 2);
  assert.equal(evalContexts[evalContexts.length - 1], 102);

  // 3. Stale execution context triggers single automatic recovery to fresh isolated world (103)
  failStaleOnce = true;
  const waitRes = await runtime.executeTool('ui_wait', {
    targetId: 'tab-1',
    text: 'Ready',
    timeoutMs: 500,
  });
  assert.equal(waitRes.ok, true);
  assert.equal(createWorldCalls, 3);
  assert.deepEqual(evalContexts.slice(-2), [102, 103]);

  // 4. Epoch increment (human takeover -> handback) forces fresh isolated world (104)
  arbiter.takeover('human-1');
  arbiter.handback('human-1');
  const o3 = await runtime.executeTool('ui_observe', { targetId: 'tab-1' });
  assert.equal(o3.ok, true);
  assert.equal(createWorldCalls, 4);
  assert.equal(evalContexts[evalContexts.length - 1], 104);
});

test('dispatchCdpClick, dispatchCdpKey, and fast CDP strokes pipeline via single cdpBatch RTT', async () => {
  const arbiter = new InputArbiter();
  const batchCalls: Array<{ commands: readonly CdpBatchCommand[]; targetId?: string; cdpPort?: number }> = [];
  const singleMouseOrKeyCalls: string[] = [];

  const vm = makeBaseVm({
    cdpTargets: async () => [
      { targetId: 'tab-fast', type: 'page', title: 'Canvas', url: 'https://excalidraw.com', attached: true },
    ],
    cdpCommand: async <T>(method: string) => {
      if (method === 'Input.dispatchMouseEvent' || method === 'Input.dispatchKeyEvent') {
        singleMouseOrKeyCalls.push(method);
      }
      return { ok: true, targetId: 'tab-fast', result: {} as T };
    },
    cdpBatch: async (commands, targetId, cdpPort) => {
      batchCalls.push({ commands, targetId, cdpPort });
      return {
        ok: true,
        targetId: targetId ?? 'tab-fast',
        results: commands.map(() => ({})),
      };
    },
  });

  const runtime = createMcpRuntime({ arbiter, vm });

  // 1. Click pipelines 3 mouse events in 1 batch call
  const clickRes = await runtime.executeTool('ui_pointer', {
    action: 'click',
    channel: 'cdp',
    targetId: 'tab-fast',
    x: 240,
    y: 180,
  });
  assert.equal(clickRes.ok, true);
  assert.equal(batchCalls.length, 1);
  assert.deepEqual(
    batchCalls[0].commands.map((c) => c.params?.type),
    ['mouseMoved', 'mousePressed', 'mouseReleased'],
  );

  // 2. Key press pipelines keyDown + keyUp in 1 batch call
  const keyRes = await runtime.executeTool('ui_pointer', {
    action: 'key',
    channel: 'cdp',
    targetId: 'tab-fast',
    key: 'Enter',
  });
  assert.equal(keyRes.ok, true);
  assert.equal(batchCalls.length, 2);
  assert.deepEqual(
    batchCalls[1].commands.map((c) => c.params?.type),
    ['keyDown', 'keyUp'],
  );

  // 3. Fast stroke (stepDelayMs=0) pipelines entire stroke in batches (<= 32 commands each)
  const strokeRes = await runtime.executeTool('ui_pointer', {
    action: 'stroke',
    channel: 'cdp',
    targetId: 'tab-fast',
    stepDelayMs: 0,
    points: [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
    ],
  });
  assert.equal(strokeRes.ok, true);
  assert.ok(batchCalls.length >= 3);
  assert.ok(batchCalls.every((b) => b.commands.length <= 32));
  assert.equal(singleMouseOrKeyCalls.length, 0);
});

test('ui_wait uses event-driven MutationObserver expression and bounded snapshot cache evicts oldest scopes', async () => {
  const arbiter = new InputArbiter();
  const waitExprs: string[] = [];

  const vm = makeBaseVm({
    cdpTargets: async () => [
      { targetId: 't0', type: 'page', title: 'Page', url: 'https://example.com', attached: true },
    ],
    cdpCommand: async <T>(method: string, params?: Record<string, unknown>, targetId?: string) => {
      if (method === 'Runtime.evaluate') {
        const expr = String(params?.expression ?? '');
        if (expr.includes('MutationObserver')) {
          waitExprs.push(expr);
          return {
            ok: true,
            targetId: targetId ?? 't0',
            result: { result: { value: { matched: true, url: 'https://example.com/done', title: 'Done' } } } as T,
          };
        }
        if (expr.includes('scrollIntoView')) {
          return {
            ok: true,
            targetId: targetId ?? 't0',
            result: {
              result: {
                value: { x: 50, y: 50, inViewport: true, hitMatches: true, viewport: { width: 1280, height: 800 } },
              },
            } as T,
          };
        }
        return {
          ok: true,
          targetId: targetId ?? 't0',
          result: {
            result: {
              value: {
                url: 'https://example.com',
                title: 'Page',
                viewport: { width: 1280, height: 800 },
                nodes: [
                  {
                    tag: 'button',
                    role: 'button',
                    name: 'Go',
                    text: 'Go',
                    inViewport: true,
                    x: 50,
                    y: 50,
                    width: 60,
                    height: 30,
                  },
                ],
              },
            },
          } as T,
        };
      }
      return { ok: true, targetId: targetId ?? 't0', result: {} as T };
    },
  });

  const runtime = createMcpRuntime({ arbiter, vm });

  // Event-driven wait uses MutationObserver and returns immediately
  const started = Date.now();
  const waitRes = await runtime.executeTool('ui_wait', {
    targetId: 't0',
    text: 'Loaded',
    timeoutMs: 1000,
  });
  assert.equal(waitRes.ok, true);
  assert.ok(Date.now() - started < 150);
  assert.equal(waitExprs.length, 1);

  // Observing 72 distinct target scopes evicts earliest snapshots past MAX_SNAPSHOTS (64)
  const firstObs = await runtime.executeTool('ui_observe', { targetId: 'scope-0' });
  assert.equal(firstObs.ok, true);
  const firstRef = (firstObs.data as { nodes: Array<{ ref: string }> }).nodes[0].ref;

  let lastRef = firstRef;
  for (let i = 1; i <= 70; i += 1) {
    const obs = await runtime.executeTool('ui_observe', { targetId: `scope-${i}` });
    assert.equal(obs.ok, true);
    lastRef = (obs.data as { nodes: Array<{ ref: string }> }).nodes[0].ref;
  }

  const evictedClick = await runtime.executeTool('ui_act', {
    action: 'click',
    ref: firstRef,
    returnDelta: false,
  });
  assert.equal(evictedClick.ok, false);
  assert.equal(evictedClick.error?.code, 'STALE_REF');

  const freshClick = await runtime.executeTool('ui_act', {
    action: 'click',
    ref: lastRef,
    returnDelta: false,
  });
  assert.equal(freshClick.ok, true);
});

test('AppleContainerVmDriver.cdpBatch forwards commands, targetId, and optional cdpPort to /cdp/batch', async () => {
  const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      seen.push({ url: req.url ?? '/', body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, targetId: 'T9', sessionId: 'S1', results: [{}, {}] }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const driver = new AppleContainerVmDriver({ launcherPort: port });
    const out = await driver.cdpBatch(
      [
        { method: 'Input.dispatchKeyEvent', params: { type: 'keyDown', key: 'Enter' } },
        { method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key: 'Enter' } },
      ],
      'T9',
      9230,
    );
    assert.equal(out.ok, true);
    assert.equal(out.results?.length, 2);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/cdp/batch');
    assert.equal(seen[0].body.targetId, 'T9');
    assert.equal(seen[0].body.cdpPort, 9230);
    assert.equal((seen[0].body.commands as unknown[]).length, 2);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
