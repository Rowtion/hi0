import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  CREDENTIAL_SENTINEL_PREFIX,
  CredentialSentinelRegistry,
  CredentialSubstitutionProxy,
  matchesCredentialHost,
  sanitizeCredentialAllowedHost,
} from '../src/credential-proxy.js';
import { createHubServer } from '../src/server.js';

test('sanitizeCredentialAllowedHost and matchesCredentialHost enforce least-privilege host patterns', () => {
  assert.equal(sanitizeCredentialAllowedHost('api.notion.com'), 'api.notion.com');
  assert.equal(sanitizeCredentialAllowedHost('*.github.com'), '*.github.com');
  assert.equal(sanitizeCredentialAllowedHost('*.com'), null);
  assert.equal(sanitizeCredentialAllowedHost('127.0.0.1'), null);
  assert.equal(sanitizeCredentialAllowedHost('https://api.github.com'), null);
  assert.equal(sanitizeCredentialAllowedHost('localhost'), null);

  assert.equal(matchesCredentialHost('api.github.com', ['*.github.com']), true);
  assert.equal(matchesCredentialHost('github.com', ['*.github.com']), false);
  assert.equal(matchesCredentialHost('github.com', ['github.com', '*.github.com']), true);
});

test('CredentialSubstitutionProxy swaps sentinel on authorized host, blocks laundering & query smuggling, and scrubs echoed secrets', async () => {
  let lastUpstreamAuth = '';
  const upstream = createServer((req, res) => {
    lastUpstreamAuth = String(req.headers.authorization ?? '');
    // Deliberately echo auth header back to verify response scrubbing!
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'X-Echo-Auth': lastUpstreamAuth,
    });
    res.end(JSON.stringify({ ok: true, echoed: lastUpstreamAuth, path: req.url }));
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
  const upPort = (upstream.address() as { port: number }).port;

  const registry = new CredentialSentinelRegistry();
  const reg = registry.register({
    id: 'notion',
    envVar: 'NOTION_API_KEY',
    realValue: 'secret_live_notion_key_999999',
    allowedHosts: ['api.notion.com'],
    methods: ['GET', 'POST'],
  });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  assert.ok(reg.binding.sentinel.startsWith(CREDENTIAL_SENTINEL_PREFIX));
  assert.equal('realValue' in reg.binding, false);

  // Re-registering updates realValue in-place while preserving sentinel
  const reg2 = registry.register({
    id: 'notion',
    envVar: 'NOTION_API_KEY',
    realValue: 'secret_rotated_notion_key_777777',
    allowedHosts: ['api.notion.com'],
    methods: ['GET'],
  });
  assert.equal(reg2.ok, true);
  if (!reg2.ok) return;
  assert.equal(reg2.binding.sentinel, reg.binding.sentinel);
  const sentinel = reg2.binding.sentinel;

  const proxy = new CredentialSubstitutionProxy({
    registry,
    allowLoopbackForTest: true,
    lookupImpl: async () => [{ address: '127.0.0.1', family: 4 }],
  });
  const { url: proxyUrl } = await proxy.start();

  try {
    // 1. Authorized host + method: real secret reaches upstream, echoed secret is scrubbed on return!
    const okRes = await fetch(`${proxyUrl}/forward/api.notion.com/v1/users/me`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${sentinel}`,
        'X-Hi0-Target-Scheme': 'http',
        'X-Hi0-Target-Port': String(upPort),
      },
    });
    assert.equal(okRes.status, 200);
    assert.equal(lastUpstreamAuth, 'Bearer secret_rotated_notion_key_777777');
    const okText = await okRes.text();
    assert.doesNotMatch(okText, /secret_rotated_notion_key_777777/);
    assert.match(okText, /\[REDACTED\]/);
    assert.doesNotMatch(okRes.headers.get('x-echo-auth') ?? '', /secret_rotated_notion_key_777777/);

    // 2. Laundering attempt to unauthorized host is rejected with 403 and never reaches upstream
    lastUpstreamAuth = '';
    const launderRes = await fetch(`${proxyUrl}/forward/evil.example.com/steal`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${sentinel}`,
        'X-Hi0-Target-Scheme': 'http',
        'X-Hi0-Target-Port': String(upPort),
      },
    });
    assert.equal(launderRes.status, 403);
    assert.equal(lastUpstreamAuth, '');

    // 3. Disallowed HTTP method (`DELETE`) is rejected with 403
    const badMethod = await fetch(`${proxyUrl}/forward/api.notion.com/v1/pages/1`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${sentinel}`,
        'X-Hi0-Target-Scheme': 'http',
        'X-Hi0-Target-Port': String(upPort),
      },
    });
    assert.equal(badMethod.status, 403);

    // 4. Smuggling sentinel into URL query string is rejected with 403
    const querySmuggle = await fetch(`${proxyUrl}/forward/api.notion.com/v1/users?key=${sentinel}`, {
      method: 'GET',
      headers: {
        'X-Hi0-Target-Scheme': 'http',
        'X-Hi0-Target-Port': String(upPort),
      },
    });
    assert.equal(querySmuggle.status, 403);

    const audit = proxy.getAuditEvents();
    assert.ok(audit.some((e) => e.outcome === 'substituted'));
    assert.ok(audit.filter((e) => e.outcome === 'blocked_laundering').length >= 3);
  } finally {
    await proxy.stop();
    await new Promise<void>((r) => upstream.close(() => r()));
  }
});

test('Hub exposes /api/credentials/bindings & /api/credentials/audit without ever returning raw secrets', async () => {
  const baseDir = mkdtempSync(join(tmpdir(), 'hi0-cred-proxy-hub-'));
  const spaceDir = join(baseDir, 'space');
  const hub = await createHubServer({ port: 0, baseDataDir: baseDir, workspaceDir: spaceDir });
  try {
    const postRes = await fetch(`${hub.url}/api/credentials/bindings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'github',
        envVar: 'GITHUB_TOKEN',
        realValue: 'ghp_supersecret_never_return_this',
        allowedHosts: ['api.github.com'],
      }),
    });
    assert.equal(postRes.status, 200);
    const postText = await postRes.text();
    assert.doesNotMatch(postText, /ghp_supersecret_never_return_this/);
    const postJson = JSON.parse(postText) as {
      ok: boolean;
      binding: { id: string; sentinel: string };
      proxy: { running: boolean; port: number };
    };
    assert.equal(postJson.ok, true);
    assert.ok(postJson.binding.sentinel.startsWith(CREDENTIAL_SENTINEL_PREFIX));
    assert.equal(postJson.proxy.running, true);

    const listRes = await fetch(`${hub.url}/api/credentials/bindings`);
    const listText = await listRes.text();
    assert.doesNotMatch(listText, /ghp_supersecret_never_return_this/);

    const delRes = await fetch(`${hub.url}/api/credentials/bindings/github`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  } finally {
    await hub.close();
    rmSync(baseDir, { recursive: true, force: true });
  }
});
