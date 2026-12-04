import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { InputArbiter } from '../src/index.js';
import { createMcpRuntime, type McpVmController } from '../src/mcp-runtime.js';

function makeBaseVm(overrides: Partial<McpVmController> = {}): McpVmController {
  return {
    async status() {
      return {
        runtime: 'container',
        vmName: 'hi0-test',
        image: 'hi0-runtime:v1',
        vmRunning: true,
        waylandReady: true,
        workspaceDir: '/tmp',
        apps: [
          {
            id: 'chromium',
            title: 'Chromium',
            kind: 'builtin',
            installed: true,
            running: true,
            pid: 206,
          },
        ],
      };
    },
    async ensureRunning() {
      return this.status();
    },
    async launchApp(app) {
      return { ok: true, app };
    },
    async installApp(app) {
      return { ok: true, app };
    },
    async reset() {
      return this.status();
    },
    async cdpTargets() {
      return [];
    },
    async atspiApps() {
      return [];
    },
    ...overrides,
  };
}

test('P0 stale ref: older snapshot ref is rejected after a newer ui_observe or navigate', async () => {
  const arbiter = new InputArbiter();

  const vm = makeBaseVm({
    async cdpTargets() {
      return [{ targetId: 'T1', type: 'page', title: 'Form', url: 'https://example.org/form' }];
    },
    async cdpCommand<T>(method: string) {
      if (method === 'Runtime.evaluate') {
        return {
          ok: true,
          targetId: 'T1',
          result: {
            result: {
              value: {
                url: 'https://example.org/form',
                title: 'Form',
                textSample: 'Customer name',
                viewport: { width: 1100, height: 600 },
                nodes: [
                  {
                    tag: 'button',
                    role: 'button',
                    name: 'Submit',
                    text: 'Submit',
                    inViewport: true,
                    x: 100,
                    y: 200,
                    width: 80,
                    height: 32,
                  },
                ],
              },
            },
          } as T,
        };
      }
      if (method === 'Page.navigate') {
        return { ok: true, targetId: 'T1', result: {} as T };
      }
      return { ok: true, targetId: 'T1', result: {} as T };
    },
  });

  const runtime = createMcpRuntime({ arbiter, vm });

  const obs1 = await runtime.executeTool('ui_observe', { targetId: 'T1' });
  assert.equal(obs1.ok, true);
  const data1 = obs1.data as {
    snapshotId: string;
    coordinateSpace: string;
    textSample: string;
    nodes: Array<{ ref: string }>;
  };
  assert.equal(data1.coordinateSpace, 'viewport');
  assert.equal(data1.textSample, 'Customer name');
  const staleRef = data1.nodes[0].ref;

  // Second observe supersedes s1 -> s2
  const obs2 = await runtime.executeTool('ui_observe', { targetId: 'T1' });
  assert.equal(obs2.ok, true);
  const data2 = obs2.data as { snapshotId: string; nodes: Array<{ ref: string }> };
  assert.notEqual(data2.snapshotId, data1.snapshotId);

  const actStale = await runtime.executeTool('ui_act', { action: 'click', ref: staleRef });
  assert.equal(actStale.ok, false);
  assert.equal(actStale.error?.code, 'STALE_REF');

  // Navigate also invalidates s2 ref
  const navRes = await runtime.executeTool('ui_act', {
    action: 'navigate',
    targetId: 'T1',
    url: 'https://example.org/post',
  });
  assert.equal(navRes.ok, true);

  const actAfterNav = await runtime.executeTool('ui_act', {
    action: 'click',
    ref: data2.nodes[0].ref,
  });
  assert.equal(actAfterNav.ok, false);
  assert.equal(actAfterNav.error?.code, 'STALE_REF');
});

test('P0 off-viewport click refuses ok:true instead of silent miss', async () => {
  const arbiter = new InputArbiter();

  const vm = makeBaseVm({
    async cdpCommand<T>(method: string, params?: Record<string, unknown>) {
      if (method === 'Runtime.evaluate') {
        const expr = String(params?.expression ?? '');
        if (expr.includes('window.__hi0Refs') && expr.includes('scrollIntoView')) {
          return {
            ok: true,
            targetId: 'T1',
            result: {
              result: {
                value: {
                  x: 100,
                  y: 650,
                  inViewport: false,
                  hitMatches: false,
                  viewport: { width: 1100, height: 593 },
                },
              },
            } as T,
          };
        }
        return {
          ok: true,
          targetId: 'T1',
          result: {
            result: {
              value: {
                url: 'https://example.org/form',
                title: 'Form',
                viewport: { width: 1100, height: 593 },
                nodes: [
                  {
                    tag: 'button',
                    role: 'button',
                    name: 'Submit',
                    text: 'Submit',
                    inViewport: false,
                    x: 100,
                    y: 650,
                    width: 80,
                    height: 32,
                  },
                ],
              },
            },
          } as T,
        };
      }
      return { ok: true, targetId: 'T1', result: {} as T };
    },
  });

  const runtime = createMcpRuntime({ arbiter, vm });
  const obs = await runtime.executeTool('ui_observe', { targetId: 'T1' });
  const ref = (obs.data as { nodes: Array<{ ref: string }> }).nodes[0].ref;

  const clickRes = await runtime.executeTool('ui_act', { action: 'click', ref });
  assert.equal(clickRes.ok, false);
  assert.equal(clickRes.error?.code, 'ACTION_BLOCKED');
});

test('P2 saveAs normalizes /workspace/out/... without duplicating out/out/, and HUMAN_IN_CONTROL includes hint', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hi0-saveas-'));
  try {
    const arbiter = new InputArbiter();

    const vm = makeBaseVm({
      async cdpCommand<T>(method: string) {
        if (method === 'Page.captureScreenshot') {
          return {
            ok: true,
            targetId: 'T1',
            result: { data: Buffer.from('fake-png-bytes').toString('base64') } as T,
          };
        }
        return { ok: true, targetId: 'T1', result: {} as T };
      },
    });
    const runtime = createMcpRuntime({ arbiter, vm, workspaceDir: tmp });

    // In HUMAN_TAKEOVER, error includes actionable hint
    arbiter.takeover('human-1');
    const blocked = await runtime.executeTool('app_list');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error?.code, 'HUMAN_IN_CONTROL');
    assert.ok(blocked.error?.hint && blocked.error.hint.includes('AGENT_CONTROL'));

    arbiter.handback('human-1');

    // Absolute /workspace/out/foo.png writes to <tmp>/out/foo.png (not out/out/foo.png)
    const shotAbs = await runtime.executeTool('ui_screenshot', {
      scope: 'cdp',
      saveAs: '/workspace/out/foo.png',
    });
    assert.equal(shotAbs.ok, true);
    assert.equal((shotAbs.data as { savedPath: string }).savedPath, '/workspace/out/foo.png');
    assert.equal(existsSync(join(tmp, 'out', 'foo.png')), true);
    assert.equal(existsSync(join(tmp, 'out', 'out', 'foo.png')), false);
    assert.equal(readFileSync(join(tmp, 'out', 'foo.png'), 'utf8'), 'fake-png-bytes');

    // Relative nested path still saves under <tmp>/out/nested/bar.png
    const shotRel = await runtime.executeTool('ui_screenshot', {
      scope: 'cdp',
      saveAs: 'nested/bar.png',
    });
    assert.equal(shotRel.ok, true);
    assert.equal((shotRel.data as { savedPath: string }).savedPath, '/workspace/out/nested/bar.png');
    assert.equal(existsSync(join(tmp, 'out', 'nested', 'bar.png')), true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('P1/P2 app_list probes real channels (no cdp when cdpTargets=[]) and reconciles dead chromium', async () => {
  const arbiter = new InputArbiter();

  const fakeShadow = {
    async ensureConnected() {
      return null;
    },
    windows() {
      return [
        {
          key: 'win-1',
          conn: 1,
          surface: 1,
          appId: 'chromium',
          title: 'Chromium',
          x: 0,
          y: 0,
          width: 1100,
          height: 700,
          z: 1,
          focused: true,
          maximized: false,
          minimized: false,
        },
        {
          key: 'win-off',
          conn: 1,
          surface: 2,
          appId: 'chromium',
          title: 'Profile error',
          x: 2822,
          y: -23,
          width: 400,
          height: 200,
          z: 0,
          focused: false,
          maximized: false,
          minimized: false,
        },
      ];
    },
  };

  const vm = makeBaseVm({
    async cdpTargets() {
      return []; // No live CDP pipe!
    },
    async atspiApps() {
      return [];
    },
  });

  const runtime = createMcpRuntime({
    arbiter,
    vm,
    shadow: fakeShadow as unknown as Parameters<typeof createMcpRuntime>[0]['shadow'],
  });

  const listRes = await runtime.executeTool('app_list');
  assert.equal(listRes.ok, true);
  const wins = (
    listRes.data as {
      windows: Array<{ windowId: string; channels: string[]; offscreen: boolean; partiallyOffscreen: boolean }>;
    }
  ).windows;
  assert.deepEqual(wins[0].channels, ['compositor']);
  assert.equal(wins[0].offscreen, false);
  assert.equal(wins[0].partiallyOffscreen, false);
  assert.equal(wins[1].offscreen, true);
  assert.equal(wins[1].partiallyOffscreen, true);
});

test('T2 AT-SPI: uses post-focus window coords, never silently fakes compositor on channel=atspi, and drag echoes endX/endY', async () => {
  const arbiter = new InputArbiter();
  let winX = 1086;

  const fakeShadow = {
    async ensureConnected() {
      return null;
    },
    windows() {
      return [
        {
          key: 'win-nautilus',
          conn: 1,
          surface: 1,
          appId: 'org.gnome.Nautilus',
          title: 'workspace',
          x: winX,
          y: 52,
          width: 844,
          height: 680,
          z: 1,
          focused: winX === 218,
          maximized: false,
          minimized: false,
        },
        {
          key: 'win-partial',
          conn: 1,
          surface: 2,
          appId: 'chromium',
          title: 'Partial',
          x: -650,
          y: 52,
          width: 844,
          height: 680,
          z: 0,
          focused: false,
          maximized: false,
          minimized: false,
        },
      ];
    },
    findWindow(q: { windowId?: string; app?: string }) {
      return this.windows().find((w) => (q.windowId ? w.key === q.windowId : true));
    },
    async windowAction(_q: { windowId?: string; app?: string }, action: string) {
      if (action === 'focus') winX = 218;
      return this.windows()[0];
    },
    async pointerAction() {
      return undefined;
    },
  };

  let atspiShouldFail = false;
  const vm = makeBaseVm({
    async atspiObserve() {
      return {
        ok: true,
        appName: 'org.gnome.Nautilus',
        windowTitle: 'workspace',
        windowBounds: { x: 0, y: 0, width: 844, height: 680 },
        nodes: [
          {
            path: [2, 0, 1],
            role: 'button',
            name: 'Back',
            description: '',
            text: '',
            actions: ['click'],
            states: ['showing', 'visible'],
            bounds: { x: 20, y: 10, width: 40, height: 32 },
            screenBounds: null,
          },
        ],
      };
    },
    async atspiAct() {
      if (atspiShouldFail) {
        return { ok: false, fallbackNeeded: true, error: 'No AT-SPI action' };
      }
      return { ok: true, method: 'atspi_do_action', actionName: 'click' };
    },
  });

  const runtime = createMcpRuntime({
    arbiter,
    vm,
    shadow: fakeShadow as unknown as Parameters<typeof createMcpRuntime>[0]['shadow'],
  });

  // Partially offscreen window at x=-650 (width=844 -> only 194px visible = 23% < 50%) must be offscreen:true
  const listRes = await runtime.executeTool('app_list');
  const partialWin = (
    listRes.data as { windows: Array<{ windowId: string; offscreen: boolean }> }
  ).windows.find((w) => w.windowId === 'win-partial')!;
  assert.equal(partialWin.offscreen, true);

  // ui_observe focuses Nautilus (x: 1086 -> 218) BEFORE fusing node coords: 218 + 20 + 20 = 258
  const obs = await runtime.executeTool('ui_observe', {
    channel: 'atspi',
    windowId: 'win-nautilus',
  });
  assert.equal(obs.ok, true);
  const obsData = obs.data as {
    bboxAnchor: string;
    windowOrigin: { x: number; y: number };
    nodes: Array<{ ref: string; x: number; y: number; inViewport: boolean }>;
  };
  assert.equal(obsData.bboxAnchor, 'center');
  assert.equal(obsData.windowOrigin.x, 218);
  assert.equal(obsData.nodes[0].x, 258);
  assert.equal(obsData.nodes[0].inViewport, true);

  // True AT-SPI act returns channel: 'atspi' and actionUsed
  const okAct = await runtime.executeTool('ui_act', {
    action: 'click',
    channel: 'atspi',
    ref: obsData.nodes[0].ref,
  });
  assert.equal(okAct.ok, true);
  assert.equal((okAct.data as { channel: string; method: string; actionUsed: string }).channel, 'atspi');
  assert.equal((okAct.data as { method: string }).method, 'atspi_do_action');
  assert.equal((okAct.data as { actionUsed: string }).actionUsed, 'click');

  // Strict channel='atspi' must fail with SEMANTIC_UNAVAILABLE instead of silently running compositor
  atspiShouldFail = true;
  const strictFail = await runtime.executeTool('ui_act', {
    action: 'click',
    channel: 'atspi',
    ref: obsData.nodes[0].ref,
  });
  assert.equal(strictFail.ok, false);
  assert.equal(strictFail.error?.code, 'SEMANTIC_UNAVAILABLE');

  // Auto channel degrades cleanly and marks degradedFrom: 'atspi'
  const autoDegrade = await runtime.executeTool('ui_act', {
    action: 'click',
    channel: 'auto',
    ref: obsData.nodes[0].ref,
  });
  assert.equal(autoDegrade.ok, true);
  assert.equal((autoDegrade.data as { channel: string; degradedFrom?: string }).channel, 'compositor');
  assert.equal((autoDegrade.data as { degradedFrom?: string }).degradedFrom, 'atspi');

  // ui_pointer drag echoes endX/endY
  const dragRes = await runtime.executeTool('ui_pointer', {
    action: 'drag',
    x: 100,
    y: 200,
    endX: 320,
    endY: 420,
  });
  assert.equal(dragRes.ok, true);
  assert.equal((dragRes.data as { endX: number; endY: number }).endX, 320);
  assert.equal((dragRes.data as { endX: number; endY: number }).endY, 420);
});

test('Batch 1 (#0 + #6): unlocked temporary takeover allows non-GUI tools while locked blocks all, and app_list includes resources', async () => {
  const arbiter = new InputArbiter();
  assert.equal(arbiter.getSnapshot().state, 'AGENT_CONTROL');
  assert.equal(arbiter.getSnapshot().locked, false);

  // Temporary takeover (locked=false): non-GUI & read-only tools continue working; GUI-mutating tools are blocked
  arbiter.takeover('local-console', { locked: false });
  assert.equal(arbiter.getSnapshot().state, 'HUMAN_TAKEOVER');
  assert.equal(arbiter.getSnapshot().locked, false);
  assert.equal(arbiter.guardMcpTool('shell_exec'), null);
  assert.equal(arbiter.guardMcpTool('app_list'), null);
  assert.equal(arbiter.guardMcpTool('ui_observe'), null);
  assert.equal(arbiter.guardMcpTool('workspace_files'), null);
  const guiBlocked = arbiter.guardMcpTool('ui_act');
  assert.ok(guiBlocked);
  assert.equal(guiBlocked.error?.code, 'HUMAN_IN_CONTROL');

  // Strict lock (locked=true): blocks ALL tools including shell_exec
  arbiter.takeover('local-console', { locked: true });
  assert.equal(arbiter.getSnapshot().locked, true);
  const shellBlocked = arbiter.guardMcpTool('shell_exec');
  assert.ok(shellBlocked);
  assert.equal(shellBlocked.error?.code, 'HUMAN_IN_CONTROL');

  // Handback restores AGENT_CONTROL and clears locked flag
  arbiter.handback('local-console');
  assert.equal(arbiter.getSnapshot().state, 'AGENT_CONTROL');
  assert.equal(arbiter.getSnapshot().locked, false);

  // Resource profile propagates into app_list
  const fakeShadow = {
    async ensureConnected() {
      return null;
    },
    windows() {
      return [];
    },
  };
  const vm = makeBaseVm({
    async status() {
      return {
        runtime: 'apple-container',
        vmName: 'hi0-space',
        image: 'hi0-runtime:v1',
        vmRunning: true,
        waylandReady: true,
        workspaceDir: '/tmp/hi0-test',
        apps: [],
        resources: {
          cpuCores: 4,
          memoryTotalMb: 4096,
          memoryAvailableMb: 2850,
          diskTotalGb: 64,
          diskFreeGb: 48.5,
        },
      };
    },
  });
  const runtime = createMcpRuntime({
    arbiter,
    vm,
    shadow: fakeShadow as unknown as Parameters<typeof createMcpRuntime>[0]['shadow'],
  });
  const listRes = await runtime.executeTool('app_list');
  assert.equal(listRes.ok, true);
  const resources = (listRes.data as { resources?: { cpuCores: number; memoryTotalMb: number; diskFreeGb: number } })
    .resources;
  assert.deepEqual(resources, {
    cpuCores: 4,
    memoryTotalMb: 4096,
    memoryAvailableMb: 2850,
    diskTotalGb: 64,
    diskFreeGb: 48.5,
  });
});

test('Batch 2: hub serves system preferences, theme sync, env inspector, and sandboxed space fs routes', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHubServer } = await import('../src/server.js');

  const tmp = mkdtempSync(join(tmpdir(), 'hi0-batch2-'));
  const wsDir = join(tmp, 'workspace');
  let syncedTheme: string | null = null;
  let lastQuota: { cpus?: number; memoryGb?: number } | null = null;

  const hub = await createHubServer({
    port: 0,
    baseDataDir: tmp,
    workspaceDir: wsDir,
    vm: {
      ...makeBaseVm({}),
      async setTheme(mode: 'light' | 'dark') {
        syncedTheme = mode;
        return { ok: true, theme: mode };
      },
      async getEnvironment() {
        return {
          ok: true,
          python: { executable: '/usr/bin/python3', version: '3.13.0', pipAvailable: true, uvAvailable: false, venvs: [], packages: [{ name: 'numpy', version: '2.1.0', source: 'system' }] },
          cliTools: [{ name: 'python3', installed: true, path: '/usr/bin/python3', version: 'Python 3.13.0' }],
          services: [],
          systemPackageCount: 412,
        };
      },
      setResourceQuota(q) {
        lastQuota = q;
      },
    },
  });

  try {
    const base = hub.url;

    // Theme sync
    const tRes = await fetch(`${base}/api/system/theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: 'light' }),
    });
    assert.equal(tRes.status, 200);
    assert.equal(syncedTheme, 'light');

    // Environment inspector
    const envRes = await fetch(`${base}/api/system/env`);
    const envJson = (await envRes.json()) as { ok: boolean; python: { packages: Array<{ name: string }> } };
    assert.equal(envJson.ok, true);
    assert.equal(envJson.python.packages[0].name, 'numpy');

    // Preferences & Resource Quotas persistence + accurate restartRequired dirty-state (4 -> 6 -> 4)
    const pInit = await fetch(`${base}/api/system/preferences`);
    const pInitJson = (await pInit.json()) as {
      ok: boolean;
      preferences: { resourceQuota: { cpuCores: number; memoryGb: number } };
      restartRequired: boolean;
    };
    assert.equal(pInitJson.ok, true);
    assert.equal(pInitJson.restartRequired, false);
    const origCpu = pInitJson.preferences.resourceQuota.cpuCores;
    const origMem = pInitJson.preferences.resourceQuota.memoryGb;

    const pRes = await fetch(`${base}/api/system/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'en-US', resourceQuota: { cpuCores: origCpu === 2 ? 4 : 2, memoryGb: origMem } }),
    });
    const pJson = (await pRes.json()) as {
      ok: boolean;
      restartRequired: boolean;
      preferences: { language: string; resourceQuota: { cpuCores: number; memoryGb: number } };
    };
    assert.equal(pJson.ok, true);
    // Legacy region-tagged 'en-US' is canonicalized to BCP 47 'en'
    assert.equal(pJson.preferences.language, 'en');
    assert.equal(pJson.restartRequired, true);
    assert.deepEqual(lastQuota, { cpus: origCpu === 2 ? 4 : 2, memoryGb: origMem });

    // Switching back to the currently-applied container quota must clear restartRequired immediately
    const pRevert = await fetch(`${base}/api/system/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'en-US', resourceQuota: { cpuCores: origCpu, memoryGb: origMem } }),
    });
    const pRevertJson = (await pRevert.json()) as { ok: boolean; restartRequired: boolean };
    assert.equal(pRevertJson.ok, true);
    assert.equal(pRevertJson.restartRequired, false);

    // Workspace native app FS routes: mkdir -> write -> ls -> read -> traversal blocked -> delete
    const mk = await fetch(`${base}/api/space/mkdir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes' }),
    });
    assert.equal(mk.status, 200);

    const put = await fetch(`${base}/api/space/text`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'notes/hello.md', content: '# Hi0 Batch 2' }),
    });
    assert.equal(put.status, 200);

    const ls = await fetch(`${base}/api/space/ls?path=notes`);
    const lsJson = (await ls.json()) as { ok: boolean; entries: Array<{ name: string }> };
    assert.equal(lsJson.ok, true);
    assert.equal(lsJson.entries[0].name, 'hello.md');

    const rd = await fetch(`${base}/api/space/text?path=notes/hello.md`);
    const rdJson = (await rd.json()) as { ok: boolean; content: string };
    assert.equal(rdJson.content, '# Hi0 Batch 2');

    // Path escape must return 403
    const esc = await fetch(`${base}/api/space/text?path=../../etc/passwd`);
    assert.equal(esc.status, 403);

    const del = await fetch(`${base}/api/space/entry?path=notes/hello.md`, { method: 'DELETE' });
    assert.equal(del.status, 200);
  } finally {
    await hub.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Batch 3 universal OS primitives: ui_pointer stroke, app_list control, workspace_files write/mkdir/copy, shell_exec background jobs & spill, ui_observe query', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hi0-b3-primitives-'));
  try {
    const arbiter = new InputArbiter();
    const dispatchedMouseEvents: Array<Record<string, unknown>> = [];
    let cancelledSignal = false;
    let resolveBgJob!: (res: { exitCode: number; stdout: string; stderr: string; cwd: string; user: string }) => void;

    const vm = makeBaseVm({
      async cdpCommand<T>(method: string, params?: Record<string, unknown>) {
        if (method === 'Input.dispatchMouseEvent') {
          dispatchedMouseEvents.push(params ?? {});
          return { ok: true, targetId: 'T1', result: {} as T };
        }
        if (method === 'Runtime.evaluate') {
          return {
            ok: true,
            targetId: 'T1',
            result: {
              result: {
                value: {
                  url: 'http://127.0.0.1:8081/apps/draw-guess',
                  title: '你画我猜',
                  viewport: { width: 1000, height: 700 },
                  nodes: [
                    { tag: 'canvas', role: 'img', name: '画板画布', text: '', inViewport: true, x: 400, y: 340, width: 600, height: 420 },
                    { tag: 'button', role: 'button', name: '颜色 红色', text: '', inViewport: true, x: 120, y: 650, width: 24, height: 24 },
                    { tag: 'button', role: 'button', name: '隐藏按钮', text: 'hidden', inViewport: false, x: 120, y: 900, width: 40, height: 20 },
                  ],
                },
              },
            } as T,
          };
        }
        return { ok: true, targetId: 'T1', result: {} as T };
      },
      async execShell(command, opts) {
        if (command.includes('LONG_JOB')) {
          return new Promise((resolve) => {
            resolveBgJob = resolve;
            opts?.onChunk?.('stdout', 'step 1/2\n');
            opts?.signal?.addEventListener('abort', () => {
              cancelledSignal = true;
              resolve({ exitCode: 130, stdout: 'step 1/2\n', stderr: 'Job cancelled', cwd: '/workspace', user: 'shelluser' });
            });
          });
        }
        if (command.includes('BIG_STDOUT')) {
          return {
            exitCode: 0,
            stdout: 'A'.repeat(90_000),
            stderr: '',
            cwd: '/workspace',
            user: 'shelluser',
          };
        }
        return { exitCode: 0, stdout: 'ok\n', stderr: '', cwd: '/workspace', user: 'shelluser' };
      },
    });

    const runtime = createMcpRuntime({ arbiter, vm, workspaceDir: tmp });

    // 1. app_list includes live control snapshot
    const listRes = await runtime.executeTool('app_list', {});
    assert.equal(listRes.ok, true);
    const listData = listRes.data as { control: { state: string; locked: boolean } };
    assert.equal(listData.control.state, 'AGENT_CONTROL');
    assert.equal(listData.control.locked, false);

    // 2. ui_observe supports query + includeOffscreen=false
    const obsFiltered = await runtime.executeTool('ui_observe', {
      targetId: 'T1',
      query: '红色',
      includeOffscreen: false,
    });
    assert.equal(obsFiltered.ok, true);
    const obsData = obsFiltered.data as { totalNodes: number; nodes: Array<{ name: string }> };
    assert.equal(obsData.totalNodes, 3);
    assert.equal(obsData.nodes.length, 1);
    assert.equal(obsData.nodes[0].name, '颜色 红色');

    const obsVisibleOnly = await runtime.executeTool('ui_observe', {
      targetId: 'T1',
      includeOffscreen: false,
    });
    assert.equal((obsVisibleOnly.data as { nodes: unknown[] }).nodes.length, 2);

    // 3. ui_pointer action='stroke' dispatches multi-stroke interpolated mouse events on CDP
    const strokeRes = await runtime.executeTool('ui_pointer', {
      action: 'stroke',
      targetId: 'T1',
      stepDelayMs: 0,
      strokes: [
        [{ x: 100, y: 100 }, { x: 200, y: 150 }],
        [{ x: 250, y: 100 }, { x: 250, y: 200 }],
      ],
    });
    assert.equal(strokeRes.ok, true);
    const strokeData = strokeRes.data as { strokeCount: number; pointCount: number; eventCount: number };
    assert.equal(strokeData.strokeCount, 2);
    assert.equal(strokeData.pointCount, 4);
    assert.ok(strokeData.eventCount > 10);
    assert.equal(dispatchedMouseEvents.filter((e) => e.type === 'mousePressed').length, 2);
    assert.equal(dispatchedMouseEvents.filter((e) => e.type === 'mouseReleased').length, 2);

    // Empty stroke rejected
    const badStroke = await runtime.executeTool('ui_pointer', { action: 'stroke', points: [] });
    assert.equal(badStroke.ok, false);

    // 4. workspace_files write / mkdir / copy + traversal escape guard
    const mkRes = await runtime.executeTool('workspace_files', { action: 'mkdir', path: 'out/charts' });
    assert.equal(mkRes.ok, true);
    const wrRes = await runtime.executeTool('workspace_files', {
      action: 'write',
      path: 'out/charts/summary.md',
      content: '# WGCNA Summary\n',
    });
    assert.equal(wrRes.ok, true);
    const cpRes = await runtime.executeTool('workspace_files', {
      action: 'copy',
      path: 'out/charts/summary.md',
      destPath: 'out/charts/summary-copy.md',
    });
    assert.equal(cpRes.ok, true);
    const rdRes = await runtime.executeTool('workspace_files', {
      action: 'read',
      path: 'out/charts/summary-copy.md',
    });
    assert.equal((rdRes.data as { content: string }).content, '# WGCNA Summary\n');

    const escRes = await runtime.executeTool('workspace_files', {
      action: 'write',
      path: '../../escape.txt',
      content: 'nope',
    });
    assert.equal(escRes.ok, false);

    // 5. shell_exec background job lifecycle + cancel + sync stdout spill > 64KB
    const bgStart = await runtime.executeTool('shell_exec', {
      command: 'LONG_JOB',
      background: true,
    });
    assert.equal(bgStart.ok, true);
    const bgJobId = (bgStart.data as { jobId: string; status: string }).jobId;
    assert.equal((bgStart.data as { status: string }).status, 'running');

    const bgLog = await runtime.executeTool('shell_exec', { jobAction: 'log', jobId: bgJobId });
    assert.equal(bgLog.ok, true);
    assert.ok((bgLog.data as { stdout: string }).stdout.includes('step 1/2'));

    const bgList = await runtime.executeTool('shell_exec', { jobAction: 'list' });
    assert.equal((bgList.data as { jobs: unknown[] }).jobs.length, 1);

    const bgCancel = await runtime.executeTool('shell_exec', { jobAction: 'cancel', jobId: bgJobId });
    assert.equal(bgCancel.ok, true);
    assert.equal((bgCancel.data as { status: string }).status, 'cancelled');
    assert.equal(cancelledSignal, true);
    void resolveBgJob;

    const spillRes = await runtime.executeTool('shell_exec', { command: 'BIG_STDOUT' });
    assert.equal(spillRes.ok, true);
    const spillData = spillRes.data as { stdoutTruncated: boolean; logPath: string; stdout: string };
    assert.equal(spillData.stdoutTruncated, true);
    assert.ok(spillData.logPath.startsWith('/workspace/out/logs/'));
    assert.ok(spillData.stdout.length < 40_000);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Batch 3 Hi0 Store API: catalog, install skill & webapp, and space manifest export', async () => {
  const { createHubServer } = await import('../src/server.js');
  const tmp = mkdtempSync(join(tmpdir(), 'hi0-b3-store-'));
  const addedWebApps: Array<{ id?: string; title: string; url: string }> = [];
  const baseVm = makeBaseVm({
    async status() {
      return {
        runtime: 'apple-container',
        vmName: 'hi0-space',
        image: 'hi0-runtime:v1',
        vmRunning: true,
        waylandReady: true,
        workspaceDir: tmp,
        apps: addedWebApps.map((w) => ({
          id: w.id ?? 'webapp-custom',
          title: w.title,
          kind: 'webapp' as const,
          url: w.url,
          installed: true,
          running: false,
          pid: null,
        })),
      };
    },
  });
  const hub = await createHubServer({
    host: '127.0.0.1',
    port: 0,
    baseDataDir: tmp,
    workspaceDir: tmp,
    vm: {
      ...baseVm,
      async createWebApp(input) {
        addedWebApps.push(input);
        return { ok: true };
      },
    },
  });
  try {
    const base = `http://127.0.0.1:${hub.port}`;

    const catRes = await fetch(`${base}/api/store/catalog`);
    const catJson = (await catRes.json()) as {
      ok: boolean;
      categories: Array<{ id: string; label: string }>;
      items: Array<{
        id: string;
        category: string;
        kind: string;
        installed: boolean;
        verification: { status: string };
      }>;
    };
    assert.equal(catJson.ok, true);
    assert.ok(catJson.categories.some((c) => c.id === 'work'));
    assert.ok(catJson.items.some((i) => i.id === 'webapp-excalidraw' && i.category === 'create'));
    assert.ok(catJson.items.some((i) => i.id === 'bundle-research' && i.category === 'bundles'));
    assert.equal(catJson.items.some((i) => i.kind === 'skill'), false);

    // Install Excalidraw (registers verified webapp only; does NOT write Agent skills)
    const instRes = await fetch(`${base}/api/store/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: 'webapp-excalidraw' }),
    });
    const instJson = (await instRes.json()) as {
      ok: boolean;
      appId: string;
      items: Array<{ id: string; installed: boolean }>;
    };
    assert.equal(instJson.ok, true);
    assert.equal(instJson.appId, 'webapp-excalidraw');
    assert.equal(instJson.items.find((i) => i.id === 'webapp-excalidraw')?.installed, true);

    // Register agent user first (unregistered external agents are rejected)
    await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'cursor', displayName: 'Grok Build' }),
    });

    // MCP HTTP exposes verified app guides as resources and workflows as prompts
    const initRes = await fetch(`${base}/mcp?user=cursor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', clientInfo: { name: 'cursor' } },
      }),
    });
    const initJson = (await initRes.json()) as {
      result: { capabilities: { tools?: unknown; resources?: unknown; prompts?: unknown } };
    };
    assert.ok(initJson.result.capabilities.resources);
    assert.ok(initJson.result.capabilities.prompts);

    const guideRes = await fetch(`${base}/mcp?user=cursor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'resources/read',
        params: { uri: 'hi0://apps/webapp-draw-guess/guide' },
      }),
    });
    const guideJson = (await guideRes.json()) as {
      result: { contents: Array<{ uri: string; text: string }> };
    };
    assert.ok(guideJson.result.contents[0].text.includes('ui_pointer'));

    const promptRes = await fetch(`${base}/mcp?user=cursor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'prompts/get',
        params: { name: 'hi0-draw-guess' },
      }),
    });
    const promptJson = (await promptRes.json()) as {
      result: { messages: Array<{ content: { text: string } }> };
    };
    assert.ok(promptJson.result.messages[0].content.text.includes('webapp-draw-guess'));

    // Export space manifest includes newly installed webapp (without Agent skills)
    const expRes = await fetch(`${base}/api/store/export`);
    const expJson = (await expRes.json()) as {
      ok: boolean;
      manifest: { schema: string; webApps: Array<{ id: string }> };
    };
    assert.equal(expJson.ok, true);
    assert.equal(expJson.manifest.schema, 'hi0.space-manifest.v1');
    assert.ok(expJson.manifest.webApps.some((w) => w.id === 'webapp-excalidraw'));
  } finally {
    await hub.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('ui_observe compacts duplicate text/internal fields and filters noisy GTK AT-SPI actions', async () => {
  const arbiter = new InputArbiter();
  const vm = makeBaseVm({
    atspiObserve: async () => ({
      ok: true,
      appName: 'gnome-text-editor',
      windowTitle: 'Notes',
      nodes: [
        {
          role: 'frame',
          name: 'Notes',
          text: 'Notes',
          actions: ['settings.spellcheck', 'win.close-current-page', 'window.minimize', 'default.activate', 'click'],
          path: '/org/a11y/atspi/accessible/1',
          bounds: { x: 0, y: 0, width: 800, height: 600 },
        },
      ],
    }),
  });
  const runtime = createMcpRuntime({ arbiter, vm });
  const res = await runtime.executeTool('ui_observe', { channel: 'atspi', app: 'gnome-text-editor' });
  assert.equal(res.ok, true);
  const data = res.data as { nodes: Array<Record<string, unknown>> };
  assert.equal(data.nodes.length, 1);
  const node = data.nodes[0];
  assert.equal(node.name, 'Notes');
  assert.equal('text' in node, false);
  assert.equal('channel' in node, false);
  assert.equal('atspiPath' in node, false);
  assert.deepEqual(node.actions, ['click']);
});

test('BaseHttpGuestVmDriver.launchApp routes chromium URL launches through /browser/tabs/new', async () => {
  const { createServer } = await import('node:http');
  const { AppleContainerVmDriver } = await import('../dist/vm-driver.js');
  const seenPaths: string[] = [];
  const srv = createServer((req, res) => {
    seenPaths.push(req.url ?? '');
    if (req.url === '/browser/tabs/new') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          tab: { id: 't2', url: 'https://example.com', targetId: 'TARGET-2' },
          tabs: [{ id: 't1' }, { id: 't2' }],
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  try {
    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const vm = new AppleContainerVmDriver({ launcherPort: port });
    const res = await vm.launchApp('chromium', ['https://example.com']);
    assert.equal(res.ok, true);
    assert.equal(res.tabId, 't2');
    assert.equal(res.targetId, 'TARGET-2');
    assert.equal(res.alreadyRunning, true);
    assert.deepEqual(seenPaths, ['/browser/tabs/new']);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});
