import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildMacAtomicSwapScript,
  isAllowedUpdateDownloadUrl,
  isValidSelfUpdateTargetApp,
  MacAppUpdater,
} from '../src/app-updater.js';
import { createHubServer } from '../src/server.js';
import { checkForHi0Update, clearUpdateCheckCache } from '../src/update-checker.js';

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function makeByteResponse(buf: Buffer, status = 200): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(buf));
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'content-length': String(buf.byteLength) },
  });
}

function createFakeAppBundle(dir: string, name = 'Hi0.app'): string {
  const appPath = join(dir, name);
  mkdirSync(join(appPath, 'Contents'), { recursive: true });
  writeFileSync(join(appPath, 'Contents', 'Info.plist'), '<plist></plist>');
  return appPath;
}

test('isAllowedUpdateDownloadUrl permits only official Hi0 release HTTPS hosts (redirect hosts only on redirects)', () => {
  assert.equal(isAllowedUpdateDownloadUrl('https://dl.hi0.app/Hi0-0.1.3.dmg'), true);
  assert.equal(
    isAllowedUpdateDownloadUrl('https://github.com/Rowtion/hi0-computer/releases/download/v0.1.3/Hi0-0.1.3.dmg'),
    true,
  );
  // Keep legacy Rowtion/hi0 release URL compatibility across repository rename
  assert.equal(
    isAllowedUpdateDownloadUrl('https://github.com/Rowtion/hi0/releases/download/v0.1.3/Hi0-0.1.3.dmg'),
    true,
  );
  assert.equal(
    isAllowedUpdateDownloadUrl('https://github.com/Rowtion/hi0-evil/releases/download/v0.1.3/Hi0-0.1.3.dmg'),
    false,
  );
  // Arbitrary GitHub release CDN assets are NOT allowed as initial URLs (prevents arbitrary repo downloads)
  assert.equal(
    isAllowedUpdateDownloadUrl('https://objects.githubusercontent.com/some/asset.dmg'),
    false,
  );
  // Redirect hops from official GitHub release URLs to GitHub's CDN remain allowed
  assert.equal(
    isAllowedUpdateDownloadUrl('https://objects.githubusercontent.com/some/asset.dmg', {
      allowRedirectHosts: true,
    }),
    true,
  );
  assert.equal(isAllowedUpdateDownloadUrl('http://dl.hi0.app/Hi0-0.1.3.dmg'), false);
  assert.equal(isAllowedUpdateDownloadUrl('https://evil.example.com/Hi0-0.1.3.dmg'), false);
  assert.equal(isAllowedUpdateDownloadUrl('https://github.com/evil/hi0/releases/download/v1/x.dmg'), false);
});

test('isValidSelfUpdateTargetApp rejects DMG mounts, AppTranslocation, and non-macOS', () => {
  const root = mkdtempSync(join(tmpdir(), 'hi0-target-test-'));
  try {
    const appPath = createFakeAppBundle(root);
    assert.equal(isValidSelfUpdateTargetApp(appPath, 'darwin'), true);
    assert.equal(isValidSelfUpdateTargetApp(appPath, 'win32'), false);
    assert.equal(isValidSelfUpdateTargetApp('/Volumes/Hi0/Hi0.app', 'darwin'), false);
    assert.equal(
      isValidSelfUpdateTargetApp('/private/var/folders/x/AppTranslocation/abc/d/Hi0.app', 'darwin'),
      false,
    );
    assert.equal(isValidSelfUpdateTargetApp(join(root, 'not-an-app'), 'darwin'), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('checkForHi0Update reads R2 latest.json manifest with sha256 and falls back to GitHub API on failure', async () => {
  clearUpdateCheckCache();
  const manifestFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('latest.json')) {
      return new Response(
        JSON.stringify({
          version: '0.1.3',
          releaseName: 'Hi0 v0.1.3',
          releaseUrl: 'https://github.com/Rowtion/hi0/releases/tag/v0.1.3',
          publishedAt: '2026-12-06T00:00:00Z',
          notes: 'Native in-app self-updater.',
          platforms: {
            'darwin-arm64': {
              url: 'https://dl.hi0.app/Hi0-0.1.3.dmg',
              sha256: 'a'.repeat(64),
              sizeBytes: 60000000,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error('Should not call GitHub when R2 manifest succeeds');
  }) as unknown as typeof fetch;

  const res = await checkForHi0Update({
    currentVersion: '0.1.2',
    force: true,
    platform: 'darwin',
    arch: 'arm64',
    fetchImpl: manifestFetch,
  });
  assert.equal(res.ok, true);
  assert.equal(res.updateAvailable, true);
  assert.equal(res.latestVersion, '0.1.3');
  assert.equal(res.downloadUrl, 'https://dl.hi0.app/Hi0-0.1.3.dmg');
  assert.equal(res.sha256, 'a'.repeat(64));
  assert.equal(res.sizeBytes, 60000000);

  // Fallback test when manifest returns 503
  const fallbackFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('latest.json')) {
      return new Response('unavailable', { status: 503 });
    }
    return new Response(
      JSON.stringify([
        {
          tag_name: 'v0.1.4',
          name: 'Hi0 v0.1.4',
          draft: false,
          html_url: 'https://github.com/Rowtion/hi0/releases/tag/v0.1.4',
          assets: [
            {
              name: 'Hi0-0.1.4.dmg',
              browser_download_url: 'https://github.com/Rowtion/hi0/releases/download/v0.1.4/Hi0-0.1.4.dmg',
            },
          ],
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as unknown as typeof fetch;

  const fallbackRes = await checkForHi0Update({
    currentVersion: '0.1.2',
    force: true,
    platform: 'darwin',
    arch: 'arm64',
    fetchImpl: fallbackFetch,
  });
  assert.equal(fallbackRes.ok, true);
  assert.equal(fallbackRes.latestVersion, '0.1.4');
  assert.equal(
    fallbackRes.downloadUrl,
    'https://github.com/Rowtion/hi0/releases/download/v0.1.4/Hi0-0.1.4.dmg',
  );
});

test('MacAppUpdater downloads, verifies SHA-256 + codesign TeamID + spctl, and spawns atomic swap script', async () => {
  const root = mkdtempSync(join(tmpdir(), 'hi0-updater-ok-'));
  const spawnedScripts: string[] = [];
  try {
    const targetApp = createFakeAppBundle(root, 'Hi0.app');
    const dmgBytes = Buffer.from('fake-notarized-hi0-dmg-payload');
    const dmgSha = sha256Hex(dmgBytes);
    const cmds: string[] = [];

    const updater = new MacAppUpdater({
      cacheDir: join(root, 'cache'),
      targetAppPath: targetApp,
      shellPid: 99999,
      platform: 'darwin',
      fetchFn: async () => makeByteResponse(dmgBytes),
      execFileFn: async (file, args) => {
        cmds.push(`${file} ${args[0] ?? ''}`);
        if (file === 'hdiutil' && args[0] === 'attach') {
          const mountPoint = args[args.indexOf('-mountpoint') + 1]!;
          createFakeAppBundle(mountPoint, 'Hi0.app');
          return { stdout: '', stderr: '' };
        }
        if (file === 'ditto') {
          createFakeAppBundle(join(args[1]!, '..'), 'Hi0.app');
          return { stdout: '', stderr: '' };
        }
        if (file === 'codesign' && args[0] === '-dvv') {
          return {
            stdout: '',
            stderr: 'Identifier=app.hi0.space\nTeamIdentifier=DCPB7FM7QK\n',
          };
        }
        return { stdout: 'accepted', stderr: '' };
      },
      spawnDetachedFn: (scriptPath) => {
        spawnedScripts.push(scriptPath);
      },
    });

    assert.equal(updater.canSelfUpdate(), true);
    const snap = await updater.downloadAndStage({
      version: '0.1.3',
      url: 'https://dl.hi0.app/Hi0-0.1.3.dmg',
      sha256: dmgSha,
      sizeBytes: dmgBytes.byteLength,
    });
    assert.equal(snap.phase, 'ready_to_restart');
    assert.ok(snap.stagedAppPath && existsSync(snap.stagedAppPath));
    assert.ok(cmds.includes('codesign --verify'));
    assert.ok(cmds.includes('codesign -dvv'));
    assert.ok(cmds.includes('spctl -a'));

    const applied = updater.applyUpdateAndRestart();
    assert.equal(applied.phase, 'applying');
    assert.equal(spawnedScripts.length, 1);
    const scriptBody = readFileSync(spawnedScripts[0]!, 'utf8');
    assert.match(scriptBody, /SHELL_PID='99999'/);
    assert.match(scriptBody, /with administrator privileges/);
    assert.match(scriptBody, /\/usr\/bin\/open -n/);
    rmSync(join(spawnedScripts[0]!, '..'), { recursive: true, force: true });
    rmSync(join(snap.stagedAppPath!, '..'), { recursive: true, force: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('MacAppUpdater rejects tampered SHA-256 and wrong Apple Team ID', async () => {
  const root = mkdtempSync(join(tmpdir(), 'hi0-updater-reject-'));
  try {
    const targetApp = createFakeAppBundle(root, 'Hi0.app');
    const dmgBytes = Buffer.from('tampered-bytes');

    // 1. Wrong SHA-256
    const updaterSha = new MacAppUpdater({
      cacheDir: join(root, 'cache1'),
      targetAppPath: targetApp,
      platform: 'darwin',
      fetchFn: async () => makeByteResponse(dmgBytes),
      execFileFn: async () => {
        throw new Error('Should not mount DMG when SHA-256 mismatches');
      },
    });
    const badShaSnap = await updaterSha.downloadAndStage({
      version: '0.1.3',
      url: 'https://dl.hi0.app/Hi0-0.1.3.dmg',
      sha256: 'f'.repeat(64),
    });
    assert.equal(badShaSnap.phase, 'error');
    assert.match(badShaSnap.error ?? '', /checksum mismatch/i);

    // 2. Wrong Apple Team ID
    const updaterTeam = new MacAppUpdater({
      cacheDir: join(root, 'cache2'),
      targetAppPath: targetApp,
      platform: 'darwin',
      fetchFn: async () => makeByteResponse(dmgBytes),
      execFileFn: async (file, args) => {
        if (file === 'hdiutil' && args[0] === 'attach') {
          createFakeAppBundle(args[args.indexOf('-mountpoint') + 1]!, 'Hi0.app');
          return { stdout: '', stderr: '' };
        }
        if (file === 'ditto') {
          createFakeAppBundle(join(args[1]!, '..'), 'Hi0.app');
          return { stdout: '', stderr: '' };
        }
        if (file === 'codesign' && args[0] === '-dvv') {
          return { stdout: '', stderr: 'Identifier=app.hi0.space\nTeamIdentifier=WRONGTEAM9\n' };
        }
        return { stdout: '', stderr: '' };
      },
    });
    const badTeamSnap = await updaterTeam.downloadAndStage({
      version: '0.1.3',
      url: 'https://dl.hi0.app/Hi0-0.1.3.dmg',
      sha256: sha256Hex(dmgBytes),
    });
    assert.equal(badTeamSnap.phase, 'error');
    assert.match(badTeamSnap.error ?? '', /Team ID/i);
    assert.equal(badTeamSnap.stagedAppPath, null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Hub HTTP endpoints expose update-status, update-download, and update-apply', async () => {
  const root = mkdtempSync(join(tmpdir(), 'hi0-hub-updater-'));
  const targetApp = createFakeAppBundle(root, 'Hi0.app');
  const dmgBytes = Buffer.from('hub-dmg-fixture');
  const spawned: string[] = [];

  const updater = new MacAppUpdater({
    cacheDir: join(root, 'cache'),
    targetAppPath: targetApp,
    shellPid: 42424,
    platform: 'darwin',
    fetchFn: async () => makeByteResponse(dmgBytes),
    execFileFn: async (file, args) => {
      if (file === 'hdiutil' && args[0] === 'attach') {
        createFakeAppBundle(args[args.indexOf('-mountpoint') + 1]!, 'Hi0.app');
      } else if (file === 'ditto') {
        createFakeAppBundle(join(args[1]!, '..'), 'Hi0.app');
      } else if (file === 'codesign' && args[0] === '-dvv') {
        return { stdout: '', stderr: 'Identifier=app.hi0.space\nTeamIdentifier=DCPB7FM7QK\n' };
      }
      return { stdout: 'accepted', stderr: '' };
    },
    spawnDetachedFn: (scriptPath) => {
      spawned.push(scriptPath);
    },
  });

  const hub = await createHubServer({
    port: 0,
    appUpdater: updater,
    checkForUpdate: async () => ({
      ok: true,
      currentVersion: '0.1.2',
      latestVersion: '0.1.3',
      updateAvailable: true,
      releaseName: 'Hi0 v0.1.3',
      releaseUrl: 'https://github.com/Rowtion/hi0/releases/tag/v0.1.3',
      downloadUrl: 'https://dl.hi0.app/Hi0-0.1.3.dmg',
      sha256: sha256Hex(dmgBytes),
      sizeBytes: dmgBytes.byteLength,
      publishedAt: null,
      notes: '',
    }),
  });
  try {
    const base = `http://127.0.0.1:${hub.port}`;
    const statusRes = await fetch(`${base}/api/system/update-status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { ok: boolean; canSelfUpdate: boolean; updater: { phase: string } };
    assert.equal(statusJson.ok, true);
    assert.equal(statusJson.canSelfUpdate, true);
    assert.equal(statusJson.updater.phase, 'idle');

    const dlRes = await fetch(`${base}/api/system/update-download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: '0.1.3',
        url: 'https://dl.hi0.app/Hi0-0.1.3.dmg',
        sha256: sha256Hex(dmgBytes),
      }),
    });
    assert.equal(dlRes.status, 200);

    let stagedAppPath: string | null = null;
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const pollRes = await fetch(`${base}/api/system/update-status`);
      const pollJson = (await pollRes.json()) as {
        updater: { phase: string; stagedAppPath?: string | null };
      };
      if (pollJson.updater.phase === 'ready_to_restart') {
        stagedAppPath = pollJson.updater.stagedAppPath ?? null;
        break;
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(updater.getSnapshot().phase, 'ready_to_restart');

    const applyRes = await fetch(`${base}/api/system/update-apply`, { method: 'POST' });
    assert.equal(applyRes.status, 200);
    const applyJson = (await applyRes.json()) as { ok: boolean; updater: { phase: string } };
    assert.equal(applyJson.ok, true);
    assert.equal(applyJson.updater.phase, 'applying');
    assert.equal(spawned.length, 1);

    rmSync(join(spawned[0]!, '..'), { recursive: true, force: true });
    if (stagedAppPath) {
      rmSync(join(stagedAppPath, '..'), { recursive: true, force: true });
    }
  } finally {
    await hub.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildMacAtomicSwapScript safely quotes paths containing spaces', () => {
  const script = buildMacAtomicSwapScript({
    stagedAppPath: '/tmp/my stage/Hi0.app',
    targetAppPath: '/Applications/My Apps/Hi0.app',
    stagingRootDir: '/tmp/my stage',
    shellPid: 1234,
  });
  assert.match(script, /TARGET='\/Applications\/My Apps\/Hi0\.app'/);
  assert.match(script, /STAGED='\/tmp\/my stage\/Hi0\.app'/);
});
