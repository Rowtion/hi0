import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkForHi0Update,
  clearUpdateCheckCache,
  compareSemver,
} from '../src/update-checker.js';

test('compareSemver orders alpha, beta, and stable releases accurately', () => {
  assert.ok(compareSemver('0.1.0-alpha.2', '0.1.0-alpha.1') > 0);
  assert.ok(compareSemver('0.1.0-alpha.10', '0.1.0-alpha.2') > 0);
  assert.ok(compareSemver('0.1.0-beta.1', '0.1.0-alpha.9') > 0);
  assert.ok(compareSemver('0.1.0', '0.1.0-beta.1') > 0);
  assert.ok(compareSemver('0.2.0', '0.1.9') > 0);
  assert.equal(compareSemver('v0.1.0-alpha.1', '0.1.0-alpha.1'), 0);
});

test('checkForHi0Update picks highest non-draft release and DMG asset URL', async () => {
  clearUpdateCheckCache();
  const mockFetch = (async () =>
    new Response(
      JSON.stringify([
        {
          tag_name: 'v0.1.0-alpha.99',
          draft: true,
          prerelease: true,
          html_url: 'https://github.com/Rowtion/hi0/releases/tag/v0.1.0-alpha.99',
        },
        {
          tag_name: 'v0.1.0-alpha.2',
          name: 'Hi0 v0.1.0-alpha.2',
          draft: false,
          prerelease: true,
          html_url: 'https://github.com/Rowtion/hi0/releases/tag/v0.1.0-alpha.2',
          published_at: '2026-12-04T00:00:00Z',
          body: 'Bug fixes and speed improvements.',
          assets: [
            {
              name: 'Hi0-0.1.0-alpha.2-arm64.dmg',
              browser_download_url:
                'https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.2/Hi0-0.1.0-alpha.2-arm64.dmg',
            },
            {
              name: 'Hi0-0.1.0-alpha.2-win-x64-setup.exe',
              browser_download_url:
                'https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.2/Hi0-0.1.0-alpha.2-win-x64-setup.exe',
            },
          ],
        },
        {
          tag_name: 'v0.1.0-alpha.1',
          draft: false,
          prerelease: true,
          html_url: 'https://github.com/Rowtion/hi0/releases/tag/v0.1.0-alpha.1',
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as unknown as typeof fetch;

  const res = await checkForHi0Update({
    currentVersion: '0.1.0-alpha.1',
    force: true,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, true);
  assert.equal(res.updateAvailable, true);
  assert.equal(res.latestVersion, '0.1.0-alpha.2');
  const expectedUrl =
    process.platform === 'win32'
      ? 'https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.2/Hi0-0.1.0-alpha.2-win-x64-setup.exe'
      : process.platform === 'darwin'
        ? 'https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.2/Hi0-0.1.0-alpha.2-arm64.dmg'
        : 'https://github.com/Rowtion/hi0/releases/tag/v0.1.0-alpha.2';
  assert.equal(res.downloadUrl, expectedUrl);
  assert.equal(res.notes, 'Bug fixes and speed improvements.');

  const upToDate = await checkForHi0Update({
    currentVersion: '0.1.0-alpha.2',
    force: true,
    fetchImpl: mockFetch,
  });
  assert.equal(upToDate.ok, true);
  assert.equal(upToDate.updateAvailable, false);
});
