import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createHubServer } from '../src/server.js';
import { resolveSafeSpacePath, SpaceConfigManager } from '../src/space-config.js';
import {
  RuntimeBootstrapManager,
  type RuntimeBootstrapDriver,
} from '../src/runtime-bootstrap.js';

test('resolveSafeSpacePath rejects symlink parent escape even when target file does not exist yet', () => {
  const root = mkdtempSync(join(tmpdir(), 'hi0-sec-space-'));
  const outside = mkdtempSync(join(tmpdir(), 'hi0-sec-outside-'));
  try {
    const spaceDir = join(root, 'space');
    mkdirSync(spaceDir, { recursive: true });
    symlinkSync(outside, join(spaceDir, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');

    assert.throws(
      () => resolveSafeSpacePath(spaceDir, 'escape/new-file.txt'),
      /escapes Space directory/i,
    );
    assert.throws(
      () => resolveSafeSpacePath(spaceDir, 'escape/nested/deep/file.txt'),
      /escapes Space directory/i,
    );

    // Safe non-existent path inside space still resolves cleanly
    const safeTarget = resolveSafeSpacePath(spaceDir, 'docs/new-note.md');
    assert.ok(safeTarget.endsWith(join('docs', 'new-note.md')));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('Hub rejects Origin: null with 403, catches malformed JSON without crashing, and sends CSP sandbox on workspace HTML', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hi0-sec-hub-'));
  const nonEmptyDir = join(dir, 'existing-project');
  mkdirSync(nonEmptyDir, { recursive: true });
  writeFileSync(join(nonEmptyDir, 'README.md'), 'do not overwrite', 'utf8');

  const spaceConfig = new SpaceConfigManager(dir);
  assert.throws(() => spaceConfig.selectSpace(nonEmptyDir), /SPACE_DIR_NOT_EMPTY/);

  const spaceDir = join(dir, 'space');
  spaceConfig.selectSpace(spaceDir);
  writeFileSync(join(spaceDir, 'untrusted.html'), '<h1>hi</h1>', 'utf8');

  const mockBootstrap = new RuntimeBootstrapManager({
    driver: {
      image: 'hi0-runtime:v1',
      async checkContainerCli() { return true; },
      async ensureSystemStarted() {},
      async hasImage() { return true; },
      async loadImageArchive() {},
      async ensureRunning() { return { vmRunning: true, waylandReady: true }; },
    },
    cacheDir: join(dir, 'cache'),
  });

  const hub = await createHubServer({
    port: 0,
    host: '127.0.0.1',
    baseDataDir: dir,
    spaceConfig,
    workspaceDir: spaceDir,
    bootstrap: mockBootstrap,
  });

  try {
    // 1. Origin: null must be rejected (blocks sandboxed iframe CSWSH/CSRF)
    const nullOriginRes = await fetch(`${hub.url}/api/status`, {
      headers: { Origin: 'null' },
    });
    assert.equal(nullOriginRes.status, 403);

    // 2. Malformed JSON on POST must return 400 (never unhandled rejection)
    const badJsonRes = await fetch(`${hub.url}/api/system/bootstrap/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad-json',
    });
    assert.equal(badJsonRes.status, 400);

    // 3. /api/space/file serves HTML with CSP sandbox & nosniff
    const htmlRes = await fetch(`${hub.url}/api/space/file?path=untrusted.html`);
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(htmlRes.headers.get('content-security-policy') ?? '', /sandbox allow-scripts/i);
  } finally {
    await hub.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('RuntimeBootstrapManager fails if waylandReady is false and supports cnMirror ordering + stall abort on forceRetry', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hi0-sec-bs-'));
  try {
    // Case 1: vmRunning=true but waylandReady=false must NOT mark ready
    const halfReadyDriver: RuntimeBootstrapDriver = {
      image: 'hi0-runtime:v1',
      async checkContainerCli() {
        return true;
      },
      async ensureSystemStarted() {},
      async hasImage() {
        return true;
      },
      async loadImageArchive() {},
      async ensureRunning() {
        return { vmRunning: true, waylandReady: false };
      },
    };
    const mgr1 = new RuntimeBootstrapManager({ driver: halfReadyDriver, cacheDir: dir });
    const snap1 = await mgr1.start();
    assert.equal(snap1.phase, 'error');
    assert.equal(snap1.ready, false);
    assert.equal(snap1.errorCode, 'VM_START_FAILED');

    // Case 2: cnMirror prioritizes mirrors first, and stallTimeout aborts hung streams
    const requestedUrls: string[] = [];
    const stalledDriver: RuntimeBootstrapDriver = {
      image: 'hi0-runtime:v1',
      async checkContainerCli() {
        return true;
      },
      async ensureSystemStarted() {},
      async hasImage() {
        return false;
      },
      async loadImageArchive() {},
      async ensureRunning() {
        return { vmRunning: true, waylandReady: true };
      },
    };
    const customFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      if (url.endsWith('/manifest.json')) {
        return new Response(
          JSON.stringify({
            image: 'hi0-runtime:v1',
            url: 'https://primary.example/runtime.tar',
            mirrors: ['https://cn-mirror.example/runtime.tar'],
            sizeBytes: 1024,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      // Return a stream that stalls forever until aborted
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener('abort', () => {
            try {
              controller.error(new Error('aborted'));
            } catch {
              // Ignore
            }
          });
        },
      });
      return new Response(body, {
        status: 200,
        headers: { 'Content-Length': '1024' },
      });
    };

    const mgr2 = new RuntimeBootstrapManager({
      driver: stalledDriver,
      cacheDir: dir,
      manifestUrl: 'https://dl.example/manifest.json',
      fetchFn: customFetch,
      stallTimeoutMs: 120,
    });
    const snap2 = await mgr2.start({ cnMirror: true });
    assert.equal(snap2.phase, 'error');
    assert.equal(snap2.errorCode, 'DOWNLOAD_FAILED');
    // Verify cnMirror tried the mirror URL BEFORE the primary URL
    assert.equal(requestedUrls[1], 'https://cn-mirror.example/runtime.tar');
    assert.equal(requestedUrls[2], 'https://primary.example/runtime.tar');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
