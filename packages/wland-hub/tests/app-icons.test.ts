import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  AppIconStore,
  deriveIconSlugsFromHostname,
  detectImageFromBuffer,
  getRasterMinDimension,
  isPublicIconUrl,
  isValidAppIconId,
  matchesAppStoreTrack,
  parseHtmlIconLinks,
  parseHtmlManifestUrl,
} from '../src/app-icons.js';

test('deriveIconSlugsFromHostname extracts clean registry slugs for selfhst/dashboard-icons', () => {
  assert.deepEqual(deriveIconSlugsFromHostname('www.notion.so'), ['notion']);
  assert.deepEqual(deriveIconSlugsFromHostname('app.linear.app'), ['linear']);
  assert.deepEqual(deriveIconSlugsFromHostname('docs.google.com'), ['google-docs', 'docs', 'google']);
  assert.deepEqual(deriveIconSlugsFromHostname('docs.qq.com'), ['qq-docs', 'docs', 'qq']);
  assert.deepEqual(deriveIconSlugsFromHostname('chat.openai.com'), ['openai-chat', 'chat', 'openai']);
  assert.deepEqual(deriveIconSlugsFromHostname('m365.cloud.microsoft'), [
    'microsoft-m365',
    'm365',
    'microsoft',
  ]);
});

test('isValidAppIconId rejects path traversal and accepts normal app IDs', () => {
  assert.equal(isValidAppIconId('chromium'), true);
  assert.equal(isValidAppIconId('webapp-excalidraw'), true);
  assert.equal(isValidAppIconId('org.xfce.mousepad'), true);
  assert.equal(isValidAppIconId('../etc/passwd'), false);
  assert.equal(isValidAppIconId('a/b'), false);
  assert.equal(isValidAppIconId(''), false);
});

test('isPublicIconUrl blocks loopback, private CIDRs, and non-HTTP schemes', () => {
  assert.ok(isPublicIconUrl('https://excalidraw.com/apple-touch-icon.png'));
  assert.equal(isPublicIconUrl('http://127.0.0.1:8080/icon.png'), null);
  assert.equal(isPublicIconUrl('http://localhost/favicon.ico'), null);
  assert.equal(isPublicIconUrl('http://169.254.169.254/latest/meta-data'), null);
  assert.equal(isPublicIconUrl('http://192.168.1.5/favicon.ico'), null);
  assert.equal(isPublicIconUrl('file:///etc/passwd'), null);
});

test('detectImageFromBuffer recognizes PNG/SVG/ICO and rejects HTML pages', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  assert.deepEqual(detectImageFromBuffer(png, 'image/png'), { ext: 'png', contentType: 'image/png' });

  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"></svg>');
  assert.deepEqual(detectImageFromBuffer(svg, 'image/svg+xml'), {
    ext: 'svg',
    contentType: 'image/svg+xml',
  });

  const html = Buffer.from('<!doctype html><html><body>Not Found</body></html>');
  assert.equal(detectImageFromBuffer(html, 'text/html'), null);
});

test('parseHtmlIconLinks prioritizes apple-touch-icon and SVG over low-res ICO', () => {
  const html = `
    <html><head>
      <link rel="shortcut icon" href="/favicon.ico" />
      <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
      <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
      <link rel="icon" type="image/svg+xml" href="/logo.svg" />
    </head></html>
  `;
  const links = parseHtmlIconLinks(html, 'https://excalidraw.com/');
  assert.equal(links[0], 'https://excalidraw.com/apple-touch-icon.png');
  assert.equal(links[1], 'https://excalidraw.com/logo.svg');
  assert.ok(links.includes('https://excalidraw.com/favicon.ico'));
});

test('getRasterMinDimension reads PNG/SVG sizes and parseHtmlManifestUrl extracts PWA manifest', () => {
  const png192 = Buffer.alloc(24);
  png192.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  png192.writeUInt32BE(192, 16);
  png192.writeUInt32BE(192, 20);
  assert.equal(getRasterMinDimension(png192, 'png'), 192);
  assert.equal(getRasterMinDimension(Buffer.from('<svg></svg>'), 'svg'), 1024);

  const html = '<html><head><link rel="manifest" href="/site.webmanifest" /></head></html>';
  assert.equal(parseHtmlManifestUrl(html, 'https://example.com/app'), 'https://example.com/site.webmanifest');

  assert.equal(matchesAppStoreTrack('腾讯文档', 'docs.qq.com', { trackName: '腾讯文档' }), true);
  assert.equal(matchesAppStoreTrack('语雀', 'www.yuque.com', { trackName: '语雀 - 云端知识库' }), true);
  assert.equal(matchesAppStoreTrack('腾讯文档', 'docs.qq.com', { trackName: 'WPS Office' }), false);
});

test('AppIconStore caches container-extracted icons on disk and invalidates cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hi0-icons-test-'));
  try {
    const store = new AppIconStore(dir);
    let calls = 0;
    const fakeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>');

    const app = {
      id: 'foot',
      title: 'Terminal',
      kind: 'builtin' as const,
      installed: true,
      preinstalled: true,
      running: false,
      pid: null,
    };

    const first = await store.resolveIcon(app, async () => {
      calls++;
      return { data: fakeSvg, contentType: 'image/svg+xml', ext: 'svg' };
    });
    assert.equal(first?.contentType, 'image/svg+xml');
    assert.equal(calls, 1);

    // Second lookup comes from memory/disk cache without invoking container again
    const second = await store.resolveIcon(app, async () => {
      calls++;
      return null;
    });
    assert.equal(second?.data.toString('utf8'), fakeSvg.toString('utf8'));
    assert.equal(calls, 1);

    // Fresh store instance reads directly from disk cache
    const store2 = new AppIconStore(dir);
    const third = await store2.resolveIcon(app, async () => {
      calls++;
      return null;
    });
    assert.equal(third?.contentType, 'image/svg+xml');
    assert.equal(calls, 1);

    // Invalidation clears memory + disk
    store2.invalidate('foot');
    const fourth = await store2.resolveIcon(app, async () => {
      calls++;
      return null;
    });
    assert.equal(fourth, null);
    assert.equal(calls, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
