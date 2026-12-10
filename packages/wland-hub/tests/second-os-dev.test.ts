import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DevPortProxyManager,
  isValidDevPort,
  parsePortlessHost,
} from '../src/dev-port-proxy.ts';
import {
  detectHostDockerSocket,
  DockerRequestPathRewriter,
  HostDockerRelayManager,
  rewriteDockerCreatePayload,
  translateContainerPathToHost,
} from '../src/docker-relay.ts';
import { InputArbiter } from '../src/index.ts';
import { createMcpRuntime } from '../src/mcp-runtime.ts';
import { createHubServer } from '../src/server.ts';
import { ShadowCompositor } from '../src/shadow-compositor.ts';
import { resolveAllowedShellCwd } from '../src/vm-driver.ts';

const HERE_DIR = dirname(fileURLToPath(import.meta.url));
const DOCKER_PROXY_SCRIPT = resolve(HERE_DIR, '../../../container/hi0_docker_proxy.py');

test('parsePortlessHost and isValidDevPort validate portless subdomains and reserved ports', () => {
  assert.deepEqual(parsePortlessHost('5173.hi0.localhost:17700'), {
    label: '5173',
    directPort: 5173,
  });
  assert.deepEqual(parsePortlessHost('my-app.hi0.localhost'), {
    label: 'my-app',
    directPort: null,
  });
  assert.deepEqual(parsePortlessHost('48080.hi0.localhost:17700'), {
    label: '48080',
    directPort: null,
  });
  assert.equal(parsePortlessHost('127.0.0.1:17700'), null);
  assert.equal(parsePortlessHost('localhost:17700'), null);
  assert.equal(parsePortlessHost('a.b.hi0.localhost'), null);
  assert.equal(isValidDevPort(5173), true);
  assert.equal(isValidDevPort(48080), false);
  assert.equal(isValidDevPort(48081), false);
  assert.equal(isValidDevPort(9222), false);
});

test('Portless HTTP proxy, alias routing, and host local TCP forward work end-to-end through Hub', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hi0-portless-e2e-'));

  // 1. Real target dev server simulating Vite/Next inside container
  const devServer = http.createServer((req, res) => {
    const payload = JSON.stringify({
      ok: true,
      path: req.url,
      seenHost: req.headers.host,
      forwardedHost: req.headers['x-forwarded-host'] ?? null,
    });
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    });
    res.end(payload);
  });
  await new Promise<void>((r) => devServer.listen(0, '127.0.0.1', r));
  const devPort = (devServer.address() as net.AddressInfo).port;

  // 2. Simulated guest_launcher serving GET /dev/ports and CONNECT /dev/tunnel/<port>
  const fakeLauncher = http.createServer((req, res) => {
    if (req.url === '/dev/ports') {
      const body = JSON.stringify({
        ok: true,
        ports: [
          {
            port: devPort,
            bind: '127.0.0.1',
            protocol: 'tcp',
            pid: 999,
            process: 'vite',
            cmdline: 'node vite --port ' + devPort,
            suggestedName: 'frontend',
          },
        ],
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(body);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  fakeLauncher.on('connect', (req, clientSock, head) => {
    const m = /^\/dev\/tunnel\/(\d+)$/.exec(req.url ?? '');
    if (!m) {
      clientSock.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      clientSock.destroy();
      return;
    }
    const targetPort = Number(m[1]);
    const upstream = net.createConnection({ host: '127.0.0.1', port: targetPort }, () => {
      clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) upstream.write(head);
      upstream.pipe(clientSock);
      clientSock.pipe(upstream);
    });
    upstream.on('error', () => clientSock.destroy());
    clientSock.on('error', () => upstream.destroy());
  });
  await new Promise<void>((r) => fakeLauncher.listen(0, '127.0.0.1', r));
  const launcherPort = (fakeLauncher.address() as net.AddressInfo).port;

  const hub = await createHubServer({
    port: 0,
    host: '127.0.0.1',
    baseDataDir: tmp,
    workspaceDir: tmp,
    vm: {
      launcherPort,
      async status() {
        return {
          runtime: 'apple-container',
          vmName: 'hi0-computer',
          image: 'hi0-runtime:v1',
          vmRunning: true,
          waylandReady: true,
          workspaceDir: tmp,
          apps: [],
        };
      },
      async ensureRunning() {
        return await this.status();
      },
      async launchApp(app: string) {
        return { ok: true, app };
      },
      async installApp(app: string) {
        return { ok: true, app };
      },
      async reset() {
        return await this.status();
      },
    },
  });

  try {
    // List discovered dev ports via Hub API
    const listRes = await fetch(`${hub.url}/api/dev-ports`);
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as {
      ok: boolean;
      ports: Array<{ port: number; alias: string; portlessUrl: string; portUrl: string }>;
    };
    assert.equal(listJson.ok, true);
    assert.equal(listJson.ports.length, 1);
    assert.equal(listJson.ports[0].alias, 'frontend');
    assert.equal(listJson.ports[0].portlessUrl, `http://frontend.hi0.localhost:${hub.port}`);

    // Register custom alias "web" -> devPort
    const aliasRes = await fetch(`${hub.url}/api/dev-ports/alias`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'web', port: devPort }),
    });
    assert.equal(aliasRes.status, 200);

    // Hit Hub with Portless Host header `web.hi0.localhost:<hubPort>` via raw http.request
    const portlessBody = await new Promise<string>((resolveBody, rejectBody) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: hub.port,
          path: '/hello?x=1',
          method: 'GET',
          headers: { Host: `web.hi0.localhost:${hub.port}` },
        },
        (res) => {
          let chunks = '';
          res.setEncoding('utf8');
          res.on('data', (c) => (chunks += c));
          res.on('end', () => resolveBody(chunks));
        },
      );
      req.on('error', rejectBody);
      req.end();
    });
    const parsedPortless = JSON.parse(portlessBody) as {
      ok: boolean;
      path: string;
      seenHost: string;
      forwardedHost: string;
    };
    assert.equal(parsedPortless.ok, true);
    assert.equal(parsedPortless.path, '/hello?x=1');
    assert.equal(parsedPortless.seenHost, `localhost:${devPort}`);
    assert.equal(parsedPortless.forwardedHost, `web.hi0.localhost:${hub.port}`);

    // Start host local TCP forward on an ephemeral port (hostPort: 0) and connect directly
    const fwdRes = await fetch(`${hub.url}/api/dev-ports/forward`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guestPort: devPort, hostPort: 0 }),
    });
    assert.equal(fwdRes.status, 200);
    const fwdJson = (await fwdRes.json()) as { ok: boolean; hostPort: number; url: string };
    assert.equal(fwdJson.ok, true);
    assert.ok(fwdJson.hostPort > 0);

    const directRes = await fetch(`${fwdJson.url}/direct`);
    assert.equal(directRes.status, 200);
    const directJson = (await directRes.json()) as { ok: boolean; path: string };
    assert.equal(directJson.ok, true);
    assert.equal(directJson.path, '/direct');

    // Stop forward cleanly
    const stopRes = await fetch(`${hub.url}/api/dev-ports/forward?hostPort=${fwdJson.hostPort}`, {
      method: 'DELETE',
    });
    assert.equal(stopRes.status, 200);
    assert.equal(((await stopRes.json()) as { stopped: boolean }).stopped, true);

    // Ensure standalone DevPortProxyManager also enforces alias validation
    const standalone = new DevPortProxyManager({
      getLauncherPort: () => null,
      getHubPort: () => 17700,
    });
    assert.equal(standalone.setAlias('1234', 3000).ok, false);
    assert.equal(standalone.setAlias('bad_name', 3000).ok, false);
    assert.equal(standalone.setAlias('api', 48080).ok, false);
    assert.equal(standalone.setAlias('api', 3000).ok, true);
    await standalone.close();
  } finally {
    await hub.close();
    await new Promise<void>((r) => fakeLauncher.close(() => r()));
    await new Promise<void>((r) => devServer.close(() => r()));
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Docker path translator and HTTP stream rewriter translate /workspace and /projects bind mounts accurately', () => {
  const ctx = {
    workspaceDir: '/Users/dev/Hi0Space',
    linkedFolders: [
      {
        id: 'lf_1',
        name: 'My Repo',
        mountName: 'my-repo',
        hostPath: '/Users/dev/code/my-repo',
        readOnly: false,
        addedAt: '2026-12-06T00:00:00Z',
      },
    ],
  };

  assert.equal(translateContainerPathToHost('/workspace', ctx), '/Users/dev/Hi0Space');
  assert.equal(translateContainerPathToHost('/workspace/pgdata', ctx), '/Users/dev/Hi0Space/pgdata');
  assert.equal(translateContainerPathToHost('/projects/my-repo/src', ctx), '/Users/dev/code/my-repo/src');
  assert.equal(translateContainerPathToHost('/etc/hosts', ctx), null);

  const createPayload = JSON.stringify({
    Image: 'postgres:16',
    HostConfig: {
      Binds: [
        '/workspace/pgdata:/var/lib/postgresql/data:rw',
        '/projects/my-repo/init.sql:/docker-entrypoint-initdb.d/init.sql:ro',
        'named_vol:/data',
      ],
      Mounts: [
        { Type: 'bind', Source: '/workspace/conf', Target: '/etc/conf' },
        { Type: 'volume', Source: 'pg_vol', Target: '/var/data' },
      ],
    },
  });
  const rewritten = rewriteDockerCreatePayload(createPayload, ctx);
  assert.equal(rewritten.rewritten, true);
  assert.equal(rewritten.translatedCount, 3);
  const parsed = JSON.parse(rewritten.body) as {
    HostConfig: { Binds: string[]; Mounts: Array<{ Source: string }> };
  };
  assert.equal(parsed.HostConfig.Binds[0], '/Users/dev/Hi0Space/pgdata:/var/lib/postgresql/data:rw');
  assert.equal(
    parsed.HostConfig.Binds[1],
    '/Users/dev/code/my-repo/init.sql:/docker-entrypoint-initdb.d/init.sql:ro',
  );
  assert.equal(parsed.HostConfig.Binds[2], 'named_vol:/data');
  assert.equal(parsed.HostConfig.Mounts[0].Source, '/Users/dev/Hi0Space/conf');
  assert.equal(parsed.HostConfig.Mounts[1].Source, 'pg_vol');

  // Verify HTTP stream rewriter updates Content-Length across split chunks
  const rawReq =
    `POST /v1.45/containers/create?name=db HTTP/1.1\r\nHost: docker\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(createPayload)}\r\n\r\n${createPayload}`;
  const rewriter = new DockerRequestPathRewriter(() => ctx);
  const out1 = rewriter.push(Buffer.from(rawReq.slice(0, 60)));
  assert.equal(out1, null);
  const out2 = rewriter.push(Buffer.from(rawReq.slice(60)));
  assert.ok(out2);
  const outStr = out2.toString('utf8');
  assert.ok(outStr.includes(`Content-Length: ${Buffer.byteLength(rewritten.body)}`));
  assert.ok(outStr.includes('/Users/dev/Hi0Space/pgdata'));

  // Verify host Docker detection order (OrbStack preferred when present)
  const detected = detectHostDockerSocket({
    homeDir: '/Users/dev',
    env: {},
    platform: 'darwin',
    socketCheck: (p) => p === '/Users/dev/.orbstack/run/docker.sock',
  });
  assert.deepEqual(detected, {
    available: true,
    provider: 'orbstack',
    socketPath: '/Users/dev/.orbstack/run/docker.sock',
  });
});

test(
  'HostDockerRelayManager relays real Unix socket requests through hi0_docker_proxy.py with bind rewrite',
  {
    skip:
      process.platform === 'win32'
        ? 'hi0_docker_proxy.py runs inside Linux guest over AF_UNIX'
        : false,
  },
  async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hi0-docker-relay-'));
  const hostSockPath = join(tmp, 'host-docker.sock');
  const guestSockPath = join(tmp, 'guest-docker.sock');
  let receivedCreateBody: Record<string, unknown> | null = null;

  // Simulated host Docker daemon over Unix domain socket
  const fakeDocker = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (req.method === 'POST' && req.url?.includes('/containers/create')) {
        receivedCreateBody = JSON.parse(text) as Record<string, unknown>;
      }
      const reply = JSON.stringify({ Id: 'fake_container_123', Warnings: [] });
      res.writeHead(201, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(reply),
      });
      res.end(reply);
    });
  });
  await new Promise<void>((r) => fakeDocker.listen(hostSockPath, r));

  const relay = new HostDockerRelayManager({
    configFilePath: join(tmp, 'docker-relay.json'),
    getPathMapping: () => ({
      workspaceDir: '/Users/alice/MyHi0',
      linkedFolders: [],
    }),
    detectSocket: () => ({
      available: true,
      provider: 'orbstack',
      socketPath: hostSockPath,
    }),
    buildRelaySpawnSpec: () => ({
      command: 'python3',
      args: [DOCKER_PROXY_SCRIPT],
      env: {
        ...process.env,
        HI0_DOCKER_PROXY_SOCKET: guestSockPath,
        HI0_DOCKER_SYMLINK: '0',
      },
    }),
  });

  try {
    const st = await relay.setEnabled(true);
    assert.equal(st.enabled, true);
    assert.equal(st.running, true);
    assert.equal(st.guestSocketPath, guestSockPath);

    // Send a real Docker /containers/create HTTP request to the guest Unix socket
    const payload = JSON.stringify({
      Image: 'redis:7',
      HostConfig: { Binds: ['/workspace/redis:/data'] },
    });
    const respText = await new Promise<string>((resolveResp, rejectResp) => {
      const req = http.request(
        {
          socketPath: guestSockPath,
          path: '/v1.45/containers/create',
          method: 'POST',
          headers: {
            Host: 'docker',
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
          },
        },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (c) => (data += c));
          res.on('end', () => resolveResp(data));
        },
      );
      req.on('error', rejectResp);
      req.write(payload);
      req.end();
    });

    assert.equal((JSON.parse(respText) as { Id: string }).Id, 'fake_container_123');
    assert.ok(receivedCreateBody);
    const hc = (receivedCreateBody as { HostConfig: { Binds: string[] } }).HostConfig;
    assert.equal(hc.Binds[0], '/Users/alice/MyHi0/redis:/data');
    assert.equal(relay.getStatus().rewrittenCreates, 1);
  } finally {
    await relay.stop();
    await new Promise<void>((r) => fakeDocker.close(() => r()));
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('resolveAllowedShellCwd allows /workspace and /projects/<mountName> while blocking escapes', () => {
  assert.equal(resolveAllowedShellCwd(undefined), '/workspace');
  assert.equal(resolveAllowedShellCwd('/workspace/app'), '/workspace/app');
  assert.equal(resolveAllowedShellCwd('sub/dir'), '/workspace/sub/dir');
  assert.equal(resolveAllowedShellCwd('/projects'), '/projects');
  assert.equal(resolveAllowedShellCwd('/projects/my-repo'), '/projects/my-repo');
  assert.equal(resolveAllowedShellCwd('/projects/my-repo/packages/web'), '/projects/my-repo/packages/web');

  for (const bad of ['/etc', '/tmp', '/workspace/../etc', '/projects/../etc', '/projects/bad name']) {
    assert.throws(() => resolveAllowedShellCwd(bad), /Working directory must stay inside/);
  }
});

test('MCP runtime surfaces portless devPorts and dockerRelay in app_list and background shell status', async () => {
  const arbiter = new InputArbiter();
  const runtime = createMcpRuntime({
    arbiter,
    vm: {
      status: async () => ({
        vmRunning: true,
        waylandReady: true,
        apps: [],
      }),
      launchApp: async () => ({ ok: true }),
      execShell: async () => ({
        exitCode: 0,
        stdout: 'listening on 5173',
        stderr: '',
        cwd: '/projects/my-web',
        user: 'shelluser' as const,
      }),
    },
    listDevPorts: async () => [
      {
        port: 5173,
        process: 'node',
        suggestedName: 'my-web',
        alias: 'web',
        url: 'http://web.hi0.localhost:17700',
        hostForwardPort: 5173,
      },
    ],
    getDockerRelayStatus: () => ({
      enabled: true,
      active: true,
      guestSocketPath: '/run/hi0-docker/docker.sock',
    }),
  });

  const listRes = await runtime.executeTool('app_list', {});
  assert.equal(listRes.ok, true);
  const listData = listRes.data as {
    devPorts?: Array<{ port: number; name: string; url: string; hostForwardUrl?: string }>;
    dockerRelay?: { active: boolean; guestSocketPath: string };
  };
  assert.deepEqual(listData.devPorts, [
    {
      port: 5173,
      process: 'node',
      name: 'web',
      url: 'http://web.hi0.localhost:17700',
      hostForwardUrl: 'http://127.0.0.1:5173',
    },
  ]);
  assert.deepEqual(listData.dockerRelay, {
    active: true,
    guestSocketPath: '/run/hi0-docker/docker.sock',
  });

  const bgRes = await runtime.executeTool('shell_exec', {
    command: 'pnpm dev',
    cwd: '/projects/my-web',
    background: true,
  });
  assert.equal(bgRes.ok, true);
  const jobId = (bgRes.data as { jobId: string }).jobId;
  const stRes = await runtime.executeTool('shell_exec', { jobAction: 'status', jobId });
  assert.equal(stRes.ok, true);
  const stData = stRes.data as { devPorts?: Array<{ port: number; name: string; url: string }> };
  assert.deepEqual(stData.devPorts, [
    { port: 5173, name: 'web', url: 'http://web.hi0.localhost:17700' },
  ]);
});

test('ShadowCompositor auto-disconnects after idleDisconnectMs when idle and skips while busy', async () => {
  let busy = true;
  let disposed = 0;
  const shadow = new ShadowCompositor({
    upstreamWsUrl: 'ws://127.0.0.1:1/ws',
    idleDisconnectMs: 90,
    isBusy: () => busy,
  });

  // Inject minimal fake headless instance to test idle disconnect timer cleanly without wlandr
  const internals = shadow as unknown as {
    headless: { dispose: () => void } | null;
    synced: boolean;
  };
  internals.headless = {
    dispose: () => {
      disposed += 1;
    },
  };
  internals.synced = true;
  shadow.touchActivity();

  // While busy, idle timer must keep connection alive
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(shadow.isConnected(), true);
  assert.equal(disposed, 0);

  // Once idle, connection automatically drops after idleDisconnectMs
  busy = false;
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(shadow.isConnected(), false);
  assert.equal(disposed, 1);
});

test('DockerRequestPathRewriter rewrites POST /containers/create after GET /_ping on the SAME Keep-Alive connection', () => {
  let rewrites = 0;
  const rewriter = new DockerRequestPathRewriter(
    () => ({
      workspaceDir: '/Users/alice/Hi0',
      linkedFolders: [],
      harnessRoots: [
        {
          mountName: 'my-app',
          hostPath: '/Users/alice/code/my-app',
          containerPath: '/host/my-app',
          name: 'my-app',
          source: 'mcp_roots',
          readOnly: false,
        },
      ],
    }),
    (n) => {
      rewrites += n;
    },
  );

  // 1. Go Docker CLI first sends GET /_ping on the Keep-Alive socket
  const pingReq = Buffer.from('GET /_ping HTTP/1.1\r\nHost: docker\r\n\r\n', 'latin1');
  const pingOut = rewriter.push(pingReq);
  assert.equal(pingOut?.toString('latin1'), pingReq.toString('latin1'));
  assert.equal(rewrites, 0);

  // 2. Then on the SAME socket, sends POST /v1.45/containers/create with /host/my-app bind
  const createBody = JSON.stringify({
    Image: 'node:22',
    HostConfig: { Binds: ['/host/my-app:/app', '/workspace/cache:/cache'] },
  });
  const createReq = Buffer.from(
    `POST /v1.45/containers/create HTTP/1.1\r\nHost: docker\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(createBody)}\r\n\r\n${createBody}`,
    'utf8',
  );
  const createOut = rewriter.push(createReq);
  assert.ok(createOut);
  const outStr = createOut.toString('utf8');
  assert.equal(rewrites, 2);
  assert.ok(outStr.includes('/Users/alice/code/my-app:/app'));
  assert.ok(outStr.includes('/Users/alice/Hi0/cache:/cache'));

  // 3. Upgrade hijack request enters passthrough cleanly without buffering
  const upgradeReq = Buffer.from(
    'POST /v1.45/containers/abc/attach HTTP/1.1\r\nHost: docker\r\nUpgrade: tcp\r\nConnection: Upgrade\r\n\r\nRAW_STDIN',
    'latin1',
  );
  const upOut = rewriter.push(upgradeReq);
  assert.equal(upOut?.toString('latin1'), upgradeReq.toString('latin1'));
});
