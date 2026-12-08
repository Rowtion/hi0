import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { translateContainerPathToHost } from '../src/docker-relay.ts';
import {
  HostFsRelayManager,
  mapHostPathToHarnessRoot,
  parseMcpRootUriToHostPath,
  resolveHarnessHostPath,
  validateHarnessRootPath,
} from '../src/hostfs-relay.ts';
import { createHubServer } from '../src/server.ts';
import { resolveAllowedShellCwd } from '../src/vm-driver.ts';

test('parseMcpRootUriToHostPath and validateHarnessRootPath enforce sensitive root guardrails', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hi0-root-val-'));
  const projDir = join(tmp, 'my project');
  const filePath = join(tmp, 'just-a-file.txt');
  mkdirSync(projDir, { recursive: true });
  writeFileSync(filePath, 'hi', 'utf8');

  try {
    const uri = pathToFileURL(projDir).href;
    assert.equal(parseMcpRootUriToHostPath(uri), projDir);
    assert.ok(validateHarnessRootPath(uri));
    // Files are not valid root directories
    assert.equal(validateHarnessRootPath(filePath), null);
    // Home root, filesystem root, and ~/.ssh MUST be rejected even if declared by a harness
    assert.equal(validateHarnessRootPath('/'), null);
    assert.equal(validateHarnessRootPath(homedir()), null);
    assert.equal(validateHarnessRootPath(join(homedir(), '.ssh')), null);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('HostFsRelayManager RPC handles POSIX ops, symlink anti-jailbreak, readOnly, and 0ms hot-revoke', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hi0-hostfs-rpc-'));
  const repoA = join(tmp, 'repo-a');
  const repoB = join(tmp, 'repo-b');
  const outsideSecret = join(tmp, 'outside-secret.txt');
  mkdirSync(repoA, { recursive: true });
  mkdirSync(repoB, { recursive: true });
  writeFileSync(join(repoA, 'readme.md'), 'hello-a', 'utf8');
  writeFileSync(join(repoB, 'b.txt'), 'hello-b', 'utf8');
  writeFileSync(outsideSecret, 'DO_NOT_LEAK', 'utf8');
  symlinkSync(outsideSecret, join(repoA, 'escape.txt'));

  const relay = new HostFsRelayManager({ mountpoint: '/host' });
  try {
    // Initially empty virtual root
    const emptyDir = relay.handleRpcRequest('readdir', { ino: 1 });
    assert.equal(emptyDir.ok, true);
    assert.equal((emptyDir.entries as unknown[]).length, 2); // '.' and '..'

    // Hot-add repo-a
    const rootsA = relay.setSessionRoots('s1', [{ path: repoA, name: 'repo-a' }]);
    assert.equal(rootsA.length, 1);
    assert.equal(rootsA[0].containerPath, '/host/repo-a');

    // Lookup /host/repo-a and /host/repo-a/readme.md
    const luRoot = relay.handleRpcRequest('lookup', { parent: 1, name: 'repo-a' });
    assert.equal(luRoot.ok, true);
    const rootIno = (luRoot.attr as { ino: number }).ino;

    const luFile = relay.handleRpcRequest('lookup', { parent: rootIno, name: 'readme.md' });
    assert.equal(luFile.ok, true);
    const fileIno = (luFile.attr as { ino: number }).ino;

    // Open & read
    const openRes = relay.handleRpcRequest('open', { ino: fileIno, flags: 0 });
    assert.equal(openRes.ok, true);
    const fh = openRes.fh as number;
    const readRes = relay.handleRpcRequest('read', { ino: fileIno, fh, offset: 0, size: 64 });
    assert.equal(readRes.ok, true);
    assert.equal(Buffer.from(readRes.dataB64 as string, 'base64').toString('utf8'), 'hello-a');
    relay.handleRpcRequest('release', { fh });

    // Create, write, setattr truncate, rename, unlink
    const createRes = relay.handleRpcRequest('create', {
      parent: rootIno,
      name: 'new.txt',
      flags: 0o102, // O_RDWR | O_CREAT
      mode: 0o644,
    });
    assert.equal(createRes.ok, true);
    const wFh = createRes.fh as number;
    const wIno = (createRes.attr as { ino: number }).ino;
    const writeRes = relay.handleRpcRequest('write', {
      ino: wIno,
      fh: wFh,
      offset: 0,
      dataB64: Buffer.from('abcdef').toString('base64'),
    });
    assert.equal(writeRes.ok, true);
    assert.equal(writeRes.written, 6);
    assert.equal(relay.handleRpcRequest('setattr', { ino: wIno, fh: wFh, size: 3 }).ok, true);
    relay.handleRpcRequest('release', { fh: wFh });
    assert.equal(readFileSync(join(repoA, 'new.txt'), 'utf8'), 'abc');

    assert.equal(
      relay.handleRpcRequest('rename', {
        parent: rootIno,
        name: 'new.txt',
        newParent: rootIno,
        newName: 'moved.txt',
      }).ok,
      true,
    );
    assert.equal(relay.handleRpcRequest('unlink', { parent: rootIno, name: 'moved.txt' }).ok, true);

    // Anti-jailbreak: symlink pointing outside repo-a MUST fail on open, create (O_NOFOLLOW), and readlink
    const luEscape = relay.handleRpcRequest('lookup', { parent: rootIno, name: 'escape.txt' });
    assert.equal(luEscape.ok, true);
    const escIno = (luEscape.attr as { ino: number }).ino;
    const openEsc = relay.handleRpcRequest('open', { ino: escIno, flags: 0 });
    assert.equal(openEsc.ok, false);
    assert.equal(openEsc.errno, 'EACCES');
    const createOverEsc = relay.handleRpcRequest('create', {
      parent: rootIno,
      name: 'escape.txt',
      flags: 0o101, // O_WRONLY | O_CREAT (without O_EXCL)
      mode: 0o644,
    });
    assert.equal(createOverEsc.ok, false);
    assert.equal(createOverEsc.errno, 'EACCES');
    assert.equal(readFileSync(outsideSecret, 'utf8'), 'DO_NOT_LEAK');
    const readlinkEsc = relay.handleRpcRequest('readlink', { ino: escIno });
    assert.equal(readlinkEsc.ok, false);
    assert.equal(readlinkEsc.errno, 'EACCES');

    // Directory rename cascades to nested cached child inodes
    assert.equal(relay.handleRpcRequest('mkdir', { parent: rootIno, name: 'dir-old', mode: 0o755 }).ok, true);
    const dirOldIno = (relay.handleRpcRequest('lookup', { parent: rootIno, name: 'dir-old' }).attr as { ino: number }).ino;
    const nestedCreate = relay.handleRpcRequest('create', {
      parent: dirOldIno,
      name: 'nested.txt',
      flags: 0o102,
      mode: 0o644,
    });
    assert.equal(nestedCreate.ok, true);
    const nestedIno = (nestedCreate.attr as { ino: number }).ino;
    relay.handleRpcRequest('write', {
      ino: nestedIno,
      fh: nestedCreate.fh,
      offset: 0,
      dataB64: Buffer.from('nested-ok').toString('base64'),
    });
    relay.handleRpcRequest('release', { fh: nestedCreate.fh });
    assert.equal(
      relay.handleRpcRequest('rename', {
        parent: rootIno,
        name: 'dir-old',
        newParent: rootIno,
        newName: 'dir-new',
      }).ok,
      true,
    );
    // Previously cached nestedIno MUST still resolve after parent directory rename!
    const nestedAfter = relay.handleRpcRequest('open', { ino: nestedIno, flags: 0 });
    assert.equal(nestedAfter.ok, true);
    const nestedRead = relay.handleRpcRequest('read', {
      ino: nestedIno,
      fh: nestedAfter.fh,
      offset: 0,
      size: 32,
    });
    assert.equal(Buffer.from(nestedRead.dataB64 as string, 'base64').toString('utf8'), 'nested-ok');
    relay.handleRpcRequest('release', { fh: nestedAfter.fh });

    // Session TTL expiry automatically prunes stale sessions
    const expiringRelay = new HostFsRelayManager({ sessionTtlMs: 1_000 });
    expiringRelay.setSessionRoots('stale-s', [{ path: repoA, name: 'repo-a' }]);
    assert.equal(expiringRelay.getActiveRoots().length, 1);
    assert.equal(expiringRelay.pruneExpiredSessions(Date.now() + 2_000), 1);
    assert.equal(expiringRelay.getActiveRoots().length, 0);

    // Anti-jailbreak: creating a symlink escaping repo-a is rejected
    const badSym = relay.handleRpcRequest('symlink', {
      parent: rootIno,
      name: 'bad-link',
      target: '../../etc/passwd',
    });
    assert.equal(badSym.ok, false);
    assert.equal(badSym.errno, 'EACCES');

    // Virtual /host root is read-only
    assert.equal(relay.handleRpcRequest('mkdir', { parent: 1, name: 'evil', mode: 0o755 }).errno, 'EROFS');

    // Hot-swap to read-only repo-b: old repo-a inodes immediately fail, writes to repo-b fail with EROFS
    relay.setSessionRoots('s1', [{ path: repoB, name: 'repo-b', readOnly: true }]);
    assert.equal(relay.handleRpcRequest('getattr', { ino: fileIno }).ok, false);
    const luB = relay.handleRpcRequest('lookup', { parent: 1, name: 'repo-b' });
    assert.equal(luB.ok, true);
    const bIno = (luB.attr as { ino: number }).ino;
    assert.equal(
      relay.handleRpcRequest('mkdir', { parent: bIno, name: 'blocked', mode: 0o755 }).errno,
      'EROFS',
    );

    // Clear session -> completely empty again
    relay.clearSessionRoots('s1');
    assert.equal(relay.getActiveRoots().length, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Hub MCP isolates harness roots per session, translates paths for workspace_files and Docker, and allows /host cwd', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hi0-hostfs-hub-'));
  const wsDir = join(tmp, 'space');
  const repoA = join(tmp, 'alpha');
  const repoB = join(tmp, 'beta');
  mkdirSync(wsDir, { recursive: true });
  mkdirSync(repoA, { recursive: true });
  mkdirSync(repoB, { recursive: true });
  writeFileSync(join(repoA, 'a.txt'), 'alpha-content', 'utf8');
  writeFileSync(join(repoB, 'b.txt'), 'beta-content', 'utf8');

  const hub = await createHubServer({
    port: 0,
    host: '127.0.0.1',
    baseDataDir: join(tmp, 'data'),
    workspaceDir: wsDir,
    vm: {
      status: async () => ({ vmRunning: true, waylandReady: true, apps: [] }),
      launchApp: async () => ({ ok: true }),
    },
  });

  try {
    // Register agents and approve both host folders via human-confirmed Space API first
    for (const [id, name] of [
      ['claude-code', 'Claude Code'],
      ['cursor', 'Cursor'],
    ] as const) {
      const uRes = await fetch(`${hub.url}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, displayName: name }),
      });
      assert.equal(uRes.status, 200);
    }
    for (const [hostPath, name] of [
      [repoA, 'alpha'],
      [repoB, 'beta'],
    ] as const) {
      const linkRes = await fetch(`${hub.url}/api/space/linked-folders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostPath, name }),
      });
      assert.equal(linkRes.status, 200);
    }

    // Register two separate sessions with distinct harness roots
    const regA = await fetch(`${hub.url}/api/mcp/session/roots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-alpha',
        client: 'claude-code',
        roots: [{ uri: pathToFileURL(repoA).href, name: 'alpha' }],
      }),
    });
    assert.equal(regA.status, 200);
    const regABody = (await regA.json()) as { roots: Array<{ containerPath: string }> };
    assert.equal(regABody.roots[0].containerPath, '/host/alpha');

    const regB = await fetch(`${hub.url}/api/mcp/session/roots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-beta',
        client: 'cursor',
        roots: [{ uri: pathToFileURL(repoB).href, name: 'beta' }],
      }),
    });
    assert.equal(regB.status, 200);

    // sess-alpha can read its own /host/alpha/a.txt AND raw host path without linking
    const readOwn = await fetch(`${hub.url}/api/mcp/call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Mcp-Session-Id': 'sess-alpha',
      },
      body: JSON.stringify({
        tool: 'workspace_files',
        input: { action: 'read', path: join(repoA, 'a.txt') },
      }),
    });
    const readOwnBody = (await readOwn.json()) as { ok: boolean; data?: { content?: string } };
    assert.equal(readOwnBody.ok, true);
    assert.equal(readOwnBody.data?.content, 'alpha-content');

    // Cross-session anti-jailbreak: sess-alpha MUST NOT read sess-beta's repo via workspace_files!
    const readOther = await fetch(`${hub.url}/api/mcp/call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Mcp-Session-Id': 'sess-alpha',
      },
      body: JSON.stringify({
        tool: 'workspace_files',
        input: { action: 'read', path: '/host/beta/b.txt' },
      }),
    });
    const readOtherBody = (await readOther.json()) as { ok: boolean };
    assert.equal(readOtherBody.ok, false);

    // app_list surfaces ONLY sess-alpha's harnessRoots
    const listRes = await fetch(`${hub.url}/api/mcp/call`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Mcp-Session-Id': 'sess-alpha',
      },
      body: JSON.stringify({ tool: 'app_list', input: {} }),
    });
    const listBody = (await listRes.json()) as {
      ok: boolean;
      data?: { harnessRoots?: Array<{ containerPath: string }> };
    };
    assert.equal(listBody.ok, true);
    assert.deepEqual(
      listBody.data?.harnessRoots?.map((r) => r.containerPath),
      ['/host/alpha'],
    );

    // Shell cwd and Docker bind path translation support /host/<name>
    assert.equal(resolveAllowedShellCwd('/host/alpha/src'), '/host/alpha/src');
    assert.throws(() => resolveAllowedShellCwd('/host/../etc'), /Working directory must stay inside/);

    const statusRes = await fetch(`${hub.url}/api/hostfs/status`);
    const statusBody = (await statusRes.json()) as { activeRoots: Array<{ mountName: string; hostPath: string; containerPath: string; name: string; source: 'mcp_roots'; readOnly: boolean }> };
    assert.equal(
      translateContainerPathToHost('/host/alpha/src', {
        workspaceDir: wsDir,
        linkedFolders: [],
        harnessRoots: statusBody.activeRoots,
      }),
      join(statusBody.activeRoots.find((r) => r.mountName === 'alpha')!.hostPath, 'src'),
    );

    // Helper mapping tests
    const mapped = mapHostPathToHarnessRoot(join(repoA, 'a.txt'), statusBody.activeRoots);
    assert.equal(mapped?.containerPath, '/host/alpha/a.txt');
    assert.equal(
      resolveHarnessHostPath('/host/alpha/a.txt', statusBody.activeRoots),
      join(statusBody.activeRoots.find((r) => r.mountName === 'alpha')!.hostPath, 'a.txt'),
    );

    // DELETE cleans up session roots cleanly
    const delRes = await fetch(`${hub.url}/api/mcp/session/roots?sessionId=sess-alpha`, {
      method: 'DELETE',
    });
    assert.equal(((await delRes.json()) as { cleared: boolean }).cleared, true);
  } finally {
    await hub.close();
    rmSync(tmp, { recursive: true, force: true });
  }
});
