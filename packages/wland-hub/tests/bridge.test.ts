import assert from 'node:assert/strict';
import { createServer as createHttpServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MCP_TOOL_NAMES } from '@hi0/protocol';
import { WebSocket } from 'ws';
import { InputArbiter } from '../src/index.ts';
import { createMcpRuntime, MCP_TOOL_DEFINITIONS } from '../src/mcp-runtime.ts';
import { createHubServer } from '../src/server.ts';
import { AppleContainerVmDriver, type GuestAppInfo } from '../src/vm-driver.ts';

function withTempDir(fn: (dir: string) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hi0-hub-bridge-test-'));
    const prevKeyfile = process.env.HI0_VAULT_KEYFILE_ONLY;
    process.env.HI0_VAULT_KEYFILE_ONLY = '1';
    try {
      await fn(dir);
    } finally {
      if (prevKeyfile === undefined) {
        delete process.env.HI0_VAULT_KEYFILE_ONLY;
      } else {
        process.env.HI0_VAULT_KEYFILE_ONLY = prevKeyfile;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test(
  'AppleContainerVmDriver injects CAP_NET_ADMIN, reads firewall health, and supports dynamic apps + webapps',
  withTempDir(async (dir) => {
    const apps: GuestAppInfo[] = [
      {
        id: 'chromium',
        title: 'Chromium',
        kind: 'builtin',
        installed: true,
        preinstalled: true,
        running: true,
        pid: 101,
        pinnedInDock: true,
      },
      {
        id: 'mousepad',
        title: 'Mousepad',
        kind: 'catalog',
        installed: false,
        preinstalled: false,
        running: false,
        pid: null,
        pinnedInDock: false,
      },
    ];
    const recordedRequests: Array<{ method: string; url: string; body: unknown }> = [];

    const mockLauncher = createHttpServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      recordedRequests.push({
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        body: parsed,
      });

      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            waylandReady: true,
            firewallActive: true,
            blockedCidrs: ['10.0.0.0/8', '192.168.0.0/16'],
            apps,
          }),
        );
        return;
      }
      if (req.method === 'POST' && url.pathname === '/install') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            app: parsed?.app,
            pkg: parsed?.pkg ?? parsed?.app,
            alreadyInstalled: false,
          }),
        );
        return;
      }
      if (req.method === 'POST' && url.pathname === '/launch') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, app: parsed?.app, pid: 222 }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/apps/webapp') {
        const entry: GuestAppInfo = {
          id: 'webapp-notion',
          title: String(parsed?.title ?? 'Notion'),
          kind: 'webapp',
          url: String(parsed?.url ?? 'https://www.notion.so'),
          installed: true,
          preinstalled: false,
          running: false,
          pid: null,
          pinnedInDock: false,
        };
        apps.push(entry);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, app: entry, apps }));
        return;
      }
      if (req.method === 'DELETE' && url.pathname === '/apps/webapp') {
        const id = url.searchParams.get('id');
        const next = apps.filter((a) => a.id !== id);
        apps.splice(0, apps.length, ...next);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, apps }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolveListen) => {
      mockLauncher.listen(0, '127.0.0.1', resolveListen);
    });
    const addr = mockLauncher.address();
    const launcherPort = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const vm = new AppleContainerVmDriver({
        baseDataDir: join(dir, 'app-support'),
        workspaceDir: join(dir, 'space'),
        launcherPort,
      });

      const runArgs = vm.buildContainerRunArgs();
      const capIdx = runArgs.indexOf('--cap-add');
      assert.ok(capIdx !== -1 && runArgs[capIdx + 1] === 'CAP_NET_ADMIN');

      const st = await vm.status();
      assert.equal(st.waylandReady, true);
      assert.equal(st.firewallActive, true);
      assert.deepEqual(st.blockedCidrs, ['10.0.0.0/8', '192.168.0.0/16']);
      assert.equal(st.apps[0]?.title, 'Chromium');
      assert.equal(st.apps[0]?.kind, 'builtin');

      const installRes = await vm.installApp('mousepad', 'mousepad');
      assert.equal(installRes.ok, true);
      assert.equal(installRes.pkg, 'mousepad');

      const createRes = await vm.createWebApp({ title: 'Notion', url: 'https://www.notion.so' });
      assert.equal(createRes.ok, true);
      assert.equal(createRes.app?.id, 'webapp-notion');

      const launchRes = await vm.launchApp('webapp-notion');
      assert.equal(launchRes.ok, true);

      const delRes = await vm.deleteWebApp('webapp-notion');
      assert.equal(delRes.ok, true);
      assert.equal(delRes.apps?.some((a) => a.id === 'webapp-notion'), false);

      // Verify offline status defaults firewall fields cleanly
      const offlineVm = new AppleContainerVmDriver({
        baseDataDir: join(dir, 'app-support'),
        workspaceDir: join(dir, 'space'),
        launcherPort: 1,
      });
      const offlineStatus = await offlineVm.status();
      assert.equal(offlineStatus.firewallActive, false);
      assert.deepEqual(offlineStatus.blockedCidrs, []);
    } finally {
      await new Promise<void>((resolveClose, rejectClose) => {
        mockLauncher.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    }
  }),
);

test('MCP runtime keeps 12 frozen V1 tools and relaxes app_launch to dynamic app IDs', async () => {
  assert.deepEqual(
    MCP_TOOL_DEFINITIONS.map((d) => d.name),
    [...MCP_TOOL_NAMES],
  );
  const appLaunchDef = MCP_TOOL_DEFINITIONS.find((d) => d.name === 'app_launch');
  assert.ok(appLaunchDef);
  const props = appLaunchDef.inputSchema.properties as {
    app: { type: string; enum?: unknown; description?: string };
  };
  assert.equal(props.app.type, 'string');
  assert.equal(props.app.enum, undefined);
  assert.ok(props.app.description);

  const launched: Array<{ app: string; args?: string[] }> = [];
  const installed: string[] = [];
  const arbiter = new InputArbiter();
  const runtime = createMcpRuntime({
    arbiter,
    vm: {
      status: async () => ({
        runtime: 'apple-container',
        vmName: 'hi0-space',
        image: 'hi0-runtime:v1',
        vmRunning: true,
        waylandReady: true,
        firewallActive: true,
        blockedCidrs: [],
        workspaceDir: '/tmp/ws',
        apps: [
          {
            id: 'webapp-notion',
            title: 'Notion',
            kind: 'webapp',
            url: 'https://www.notion.so',
            installed: true,
            preinstalled: false,
            running: false,
            pid: null,
          },
          {
            id: 'mousepad',
            title: 'Mousepad',
            kind: 'catalog',
            installed: false,
            preinstalled: false,
            running: false,
            pid: null,
          },
        ],
      }),
      ensureRunning: async () => {
        throw new Error('unused');
      },
      launchApp: async (app, args) => {
        launched.push({ app, args });
        return { ok: true };
      },
      installApp: async (app) => {
        installed.push(app);
        return { ok: true };
      },
      reset: async () => {
        throw new Error('unused');
      },
    },
  });

  const webAppRes = await runtime.executeTool('app_launch', { app: 'webapp-notion' });
  assert.equal(webAppRes.ok, true);

  const catalogRes = await runtime.executeTool('app_launch', {
    app: 'mousepad',
    installIfMissing: true,
  });
  assert.equal(catalogRes.ok, true);
  assert.deepEqual(installed, ['mousepad']);
  assert.deepEqual(launched, [
    { app: 'webapp-notion', args: undefined },
    { app: 'mousepad', args: undefined },
  ]);
});

test(
  'Hub serves Web App, MCP config/test, Approval policy/resolve, Vault zero-secret, and Handoff resume routes + /ws/agent events',
  withTempDir(async (dir) => {
    const baseDataDir = join(dir, 'app-support');
    const agentDir = join(baseDataDir, 'agent');
    const spaceDir = join(dir, 'space');

    // Mock HTTP MCP server for /api/agent/mcp/test
    const mcpServer = createHttpServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const msg = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        id?: number;
        method?: string;
      };
      if (msg.method === 'notifications/initialized') {
        res.writeHead(202);
        res.end();
        return;
      }
      if (msg.method === 'initialize') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: {},
              serverInfo: { name: 'mock-mcp', version: '1.0.0' },
            },
          }),
        );
        return;
      }
      if (msg.method === 'tools/list') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              tools: [
                {
                  name: 'echo',
                  description: 'Echo text',
                  inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
                },
              ],
            },
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolveListen) => {
      mcpServer.listen(0, '127.0.0.1', resolveListen);
    });
    const mcpAddr = mcpServer.address();
    const mcpPort = typeof mcpAddr === 'object' && mcpAddr ? mcpAddr.port : 0;

    const webApps: GuestAppInfo[] = [];
    const installCalls: Array<{ app: string; pkg?: string }> = [];

    const hub = await createHubServer({
      port: 0,
      baseDataDir,
      agentDir,
      workspaceDir: spaceDir,
      initialControlState: 'AGENT_CONTROL',
      vm: {
        status: async () => ({
          runtime: 'apple-container',
          vmName: 'hi0-space',
          image: 'hi0-runtime:v1',
          vmRunning: true,
          waylandReady: true,
          firewallActive: true,
          blockedCidrs: ['10.0.0.0/8'],
          workspaceDir: spaceDir,
          apps: webApps,
        }),
        ensureRunning: async () => {
          throw new Error('unused');
        },
        launchApp: async () => ({ ok: true }),
        installApp: async (app, pkg) => {
          installCalls.push({ app, pkg });
          return { ok: true };
        },
        reset: async () => {
          throw new Error('unused');
        },
        createWebApp: async (input) => {
          const created: GuestAppInfo = {
            id: input.id ?? 'webapp-notion',
            title: input.title,
            kind: 'webapp',
            url: input.url,
            installed: true,
            preinstalled: false,
            running: false,
            pid: null,
          };
          webApps.push(created);
          return { ok: true, app: created, apps: webApps };
        },
        deleteWebApp: async (id) => {
          const next = webApps.filter((w) => w.id !== id);
          webApps.splice(0, webApps.length, ...next);
          return { ok: true, apps: webApps };
        },
      },
    });

    try {
      // 1. Web App routes + install pkg forwarding
      const badWebApp = await fetch(`${hub.url}/api/apps/webapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Bad', url: 'ftp://example.com' }),
      });
      assert.equal(badWebApp.status, 400);

      const goodWebApp = await fetch(`${hub.url}/api/apps/webapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Notion', url: 'https://www.notion.so' }),
      });
      assert.equal(goodWebApp.status, 200);
      const webAppBody = (await goodWebApp.json()) as {
        ok: boolean;
        app: GuestAppInfo;
        apps: GuestAppInfo[];
      };
      assert.equal(webAppBody.ok, true);
      assert.equal(webAppBody.app.id, 'webapp-notion');

      const delWebApp = await fetch(`${hub.url}/api/apps/webapp?id=webapp-notion`, {
        method: 'DELETE',
      });
      assert.equal(delWebApp.status, 200);
      const delWebAppBody = (await delWebApp.json()) as { ok: boolean; apps: GuestAppInfo[] };
      assert.equal(delWebAppBody.apps.length, 0);

      const installPkgRes = await fetch(`${hub.url}/api/apps/install`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: 'mousepad', pkg: 'mousepad' }),
      });
      assert.equal(installPkgRes.status, 200);
      assert.deepEqual(installCalls, [{ app: 'mousepad', pkg: 'mousepad' }]);

      // 2. MCP config routes + test
      const mcpAddRes = await fetch(`${hub.url}/api/agent/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'mock',
          transport: 'http',
          url: `http://127.0.0.1:${mcpPort}/mcp`,
          enabled: true,
        }),
      });
      assert.equal(mcpAddRes.status, 200);
      const mcpAddBody = (await mcpAddRes.json()) as {
        ok: boolean;
        server: { id: string; enabled: boolean };
        servers: Array<{ id: string }>;
      };
      assert.equal(mcpAddBody.ok, true);
      assert.equal(mcpAddBody.servers.length, 1);
      const serverId = mcpAddBody.server.id;

      const mcpTestRes = await fetch(`${hub.url}/api/agent/mcp/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: serverId }),
      });
      assert.equal(mcpTestRes.status, 200);
      const mcpTestBody = (await mcpTestRes.json()) as {
        ok: boolean;
        toolCount?: number;
        tools?: string[];
      };
      assert.equal(mcpTestBody.ok, true);
      assert.equal(mcpTestBody.toolCount, 1);
      assert.deepEqual(mcpTestBody.tools, ['echo']);

      const mcpToggleRes = await fetch(`${hub.url}/api/agent/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: serverId, enabled: false }),
      });
      assert.equal(mcpToggleRes.status, 200);
      const mcpToggleBody = (await mcpToggleRes.json()) as {
        ok: boolean;
        server: { enabled: boolean; toolCount?: number };
      };
      assert.equal(mcpToggleBody.server.enabled, false);
      assert.equal(mcpToggleBody.server.toolCount, 1);

      const mcpDelRes = await fetch(
        `${hub.url}/api/agent/mcp?id=${encodeURIComponent(serverId)}`,
        { method: 'DELETE' },
      );
      assert.equal(mcpDelRes.status, 200);
      const mcpListAfterDel = (await (await fetch(`${hub.url}/api/agent/mcp`)).json()) as {
        servers: unknown[];
      };
      assert.equal(mcpListAfterDel.servers.length, 0);

      // 3. Approval policy & resolve routes
      const initAppRes = await fetch(`${hub.url}/api/agent/approvals`);
      const initAppBody = (await initAppRes.json()) as {
        ok: boolean;
        policyMode: string;
        pending: unknown[];
      };
      assert.equal(initAppBody.ok, true);
      assert.equal(initAppBody.policyMode, 'full-access');
      assert.deepEqual(initAppBody.pending, []);

      const policyRes = await fetch(`${hub.url}/api/agent/approvals/policy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'permissive' }),
      });
      assert.equal(policyRes.status, 200);
      assert.equal(((await policyRes.json()) as { policyMode: string }).policyMode, 'permissive');

      const missingResolve = await fetch(`${hub.url}/api/agent/approvals/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'apr_missing', decision: 'approve' }),
      });
      assert.equal(missingResolve.status, 404);

      // Verify /ws/agent receives agent.approval.requested & agent.approval.resolved
      const wsEvents: Array<{ type: string; [key: string]: unknown }> = [];
      const agentWs = new WebSocket(`${hub.url.replace('http', 'ws')}/ws/agent`);
      await new Promise<void>((resolveWs) => {
        agentWs.once('open', () => resolveWs());
      });
      agentWs.on('message', (data) => {
        wsEvents.push(JSON.parse(data.toString('utf8')) as { type: string });
      });

      const approvalPromise = hub.agentRunner!.getApprovalGate().requestApproval({
        tool: 'shell_exec',
        risk: 'delete',
        title: '确认删除测试文件',
        summary: 'rm -rf /workspace/out/tmp',
      });

      await new Promise<void>((resolveWait) => {
        const timer = setInterval(() => {
          if (wsEvents.some((ev) => ev.type === 'agent.approval.requested')) {
            clearInterval(timer);
            resolveWait();
          }
        }, 10);
      });

      const pendingRes = await fetch(`${hub.url}/api/agent/approvals`);
      const pendingBody = (await pendingRes.json()) as {
        pending: Array<{ id: string }>;
      };
      assert.equal(pendingBody.pending.length, 1);
      const approvalId = pendingBody.pending[0]!.id;

      const resolveRes = await fetch(`${hub.url}/api/agent/approvals/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: approvalId, decision: 'approve' }),
      });
      assert.equal(resolveRes.status, 200);
      const outcome = await approvalPromise;
      assert.equal(outcome.approved, true);

      await new Promise<void>((resolveWait) => {
        const timer = setInterval(() => {
          if (wsEvents.some((ev) => ev.type === 'agent.approval.resolved')) {
            clearInterval(timer);
            resolveWait();
          }
        }, 10);
      });

      // 4. Vault add/list/delete zero-secret invariant
      const rawSecret = 'super-secret-password-999';
      const vaultAddRes = await fetch(`${hub.url}/api/agent/vault`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: 'GitHub',
          domain: 'github.com',
          username: 'octocat',
          secret: rawSecret,
          kind: 'login',
        }),
      });
      assert.equal(vaultAddRes.status, 200);
      const vaultAddRaw = await vaultAddRes.text();
      assert.equal(vaultAddRaw.includes(rawSecret), false);
      const vaultAddBody = JSON.parse(vaultAddRaw) as {
        ok: boolean;
        item: { id: string; secret?: unknown };
        items: Array<{ id: string; secret?: unknown }>;
      };
      assert.equal(vaultAddBody.ok, true);
      assert.equal(vaultAddBody.item.secret, undefined);
      assert.equal(vaultAddBody.items.length, 1);

      const vaultListRes = await fetch(`${hub.url}/api/agent/vault`);
      const vaultListRaw = await vaultListRes.text();
      assert.equal(vaultListRes.status, 200);
      assert.equal(vaultListRaw.includes(rawSecret), false);

      const vaultDelRes = await fetch(
        `${hub.url}/api/agent/vault?id=${encodeURIComponent(vaultAddBody.item.id)}`,
        { method: 'DELETE' },
      );
      assert.equal(vaultDelRes.status, 200);
      const vaultDelBody = (await vaultDelRes.json()) as { items: unknown[] };
      assert.equal(vaultDelBody.items.length, 0);

      // 5. Handoff resume route transitions AWAITING_HUMAN -> AGENT_CONTROL and emits agent.handoff(active: false)
      hub.arbiter.requestHumanTakeover({
        windowId: 'chromium',
        kind: 'login',
        reason: 'Please complete SSO login',
      });
      assert.equal(hub.arbiter.getSnapshot().state, 'AWAITING_HUMAN');

      const resumeRes = await fetch(`${hub.url}/api/agent/handoff/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(resumeRes.status, 200);
      const resumeBody = (await resumeRes.json()) as { ok: boolean };
      assert.equal(resumeBody.ok, true);
      assert.equal(hub.arbiter.getSnapshot().state, 'AGENT_CONTROL');

      // 5b. External MCP handoff resume unlocks desktop (HUMAN_TAKEOVER, locked=false) without blanking into idle AGENT_CONTROL
      hub.arbiter.requestHumanTakeover({
        windowId: 'chromium',
        kind: 'review',
        reason: 'Please draw on the canvas',
      });
      assert.equal(hub.arbiter.getSnapshot().state, 'AWAITING_HUMAN');
      const extResumeRes = await fetch(`${hub.url}/api/agent/handoff/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'external_ready' }),
      });
      assert.equal(extResumeRes.status, 200);
      const extResumeBody = (await extResumeRes.json()) as { ok: boolean; mode?: string };
      assert.equal(extResumeBody.ok, true);
      assert.equal(extResumeBody.mode, 'external_ready');
      assert.equal(hub.arbiter.getSnapshot().state, 'HUMAN_TAKEOVER');
      assert.equal(hub.arbiter.getSnapshot().locked, false);

      await new Promise<void>((resolveWait) => {
        const timer = setInterval(() => {
          if (wsEvents.some((ev) => ev.type === 'agent.handoff' && ev.active === false)) {
            clearInterval(timer);
            resolveWait();
          }
        }, 10);
      });

      agentWs.close();
    } finally {
      await hub.close();
      await new Promise<void>((resolveClose, rejectClose) => {
        mcpServer.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    }
  }),
);

test(
  'Hub fillCredentialInBrowser validates live CDP URL domain and requestHumanHandoff transitions arbiter to AWAITING_HUMAN',
  withTempDir(async (dir) => {
    const baseDataDir = join(dir, 'app-support');
    const agentDir = join(baseDataDir, 'agent');
    const spaceDir = join(dir, 'space');

    let activeHref = 'https://evil.example.com/login';
    const cdpCalls: Array<{ method: string; params?: Record<string, unknown> }> = [];

    const hub = await createHubServer({
      port: 0,
      baseDataDir,
      agentDir,
      workspaceDir: spaceDir,
      initialControlState: 'HUMAN_TAKEOVER',
      vm: {
        status: async () => ({
          runtime: 'apple-container',
          vmName: 'hi0-space',
          image: 'hi0-runtime:v1',
          vmRunning: true,
          waylandReady: true,
          workspaceDir: spaceDir,
          apps: [],
        }),
        ensureRunning: async () => {
          throw new Error('unused');
        },
        launchApp: async () => ({ ok: true }),
        installApp: async () => ({ ok: true }),
        reset: async () => {
          throw new Error('unused');
        },
        cdpTargets: async () => [
          {
            targetId: 'page-1',
            type: 'page',
            title: 'Login',
            url: activeHref,
          },
        ],
        cdpCommand: async <T = unknown>(
          method: string,
          params?: Record<string, unknown>,
          targetId?: string,
        ) => {
          cdpCalls.push({ method, params });
          if (method === 'Runtime.evaluate' && params?.expression === 'window.location.href') {
            return {
              ok: true,
              targetId: targetId ?? 'page-1',
              result: { result: { value: activeHref } } as T,
            };
          }
          if (method === 'Runtime.evaluate' && params?.expression === 'document.documentElement') {
            return {
              ok: true,
              targetId: targetId ?? 'page-1',
              result: { result: { objectId: 'doc-obj-1' } } as T,
            };
          }
          if (method === 'Runtime.callFunctionOn') {
            return {
              ok: true,
              targetId: targetId ?? 'page-1',
              result: { result: { value: { filledUser: true, filledSecret: true } } } as T,
            };
          }
          return { ok: false, error: `Unexpected CDP call: ${method}` };
        },
      },
    });

    try {
      // Mismatched browser URL fails cleanly without filling
      const mismatch = await hub.fillCredentialInBrowser({
        id: 'cred_1',
        label: 'GitHub',
        domain: 'github.com',
        username: 'octocat',
        secret: 'top-secret-token',
        targetUrl: 'https://github.com/login',
      });
      assert.equal(mismatch.ok, false);
      assert.match(mismatch.error ?? '', /does not match/i);
      assert.equal(cdpCalls.some((c) => c.method === 'Runtime.callFunctionOn'), false);

      // Matching subdomain succeeds via ephemeral CDP callFunctionOn arguments
      activeHref = 'https://gist.github.com/login';
      const okFill = await hub.fillCredentialInBrowser({
        id: 'cred_1',
        label: 'GitHub',
        domain: 'github.com',
        username: 'octocat',
        secret: 'top-secret-token',
        targetUrl: 'https://gist.github.com/login',
      });
      assert.equal(okFill.ok, true);
      const callFn = cdpCalls.find((c) => c.method === 'Runtime.callFunctionOn');
      assert.ok(callFn);
      assert.equal(callFn.params?.objectId, 'doc-obj-1');
      assert.deepEqual(callFn.params?.arguments, [
        { value: 'octocat' },
        { value: 'top-secret-token' },
        { value: '' },
        { value: '' },
        { value: false },
      ]);

      // requestHumanHandoff transitions even from HUMAN_TAKEOVER -> AWAITING_HUMAN
      await hub.requestHumanHandoff({
        reason: 'Please solve CAPTCHA',
        app: 'chromium',
        url: 'https://gist.github.com/login',
      });
      const snap = hub.arbiter.getSnapshot();
      assert.equal(snap.state, 'AWAITING_HUMAN');
      assert.equal(snap.takeover?.kind, 'captcha');
      assert.equal(snap.takeover?.reason, 'Please solve CAPTCHA');
    } finally {
      await hub.close();
    }
  }),
);
