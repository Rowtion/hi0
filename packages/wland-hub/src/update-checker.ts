import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkg = require('../package.json') as { version?: string };

export const CURRENT_HI0_VERSION =
  (process.env.HI0_APP_VERSION ?? pkg.version ?? '0.1.0-alpha.2').trim();
export const DEFAULT_RELEASES_API_URL =
  'https://api.github.com/repos/Rowtion/hi0/releases?per_page=8';
export const DEFAULT_RELEASES_PAGE_URL =
  'https://github.com/Rowtion/hi0/releases/latest';

const ALLOWED_EXTERNAL_EXACT_HOSTS = new Set([
  'auth.openai.com',
  'chatgpt.com',
  'accounts.x.ai',
  'x.ai',
  'hi0.app',
  'www.hi0.app',
  'dl.hi0.app',
]);

/**
 * Validates URLs permitted to open in the host default browser via
 * `/api/system/open-external` (OAuth providers + official Hi0 releases/site).
 */
export function parseAllowedExternalHostUrl(rawUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_EXTERNAL_EXACT_HOSTS.has(host)) {
    return parsed;
  }
  if (host === 'github.com' && /^\/rowtion\/hi0(\/|$)/i.test(parsed.pathname)) {
    return parsed;
  }
  return null;
}

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: Array<string | number>;
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  const prerelease = match[4]
    ? match[4].split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
    : [];
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
  };
}

/**
 * Standard SemVer 2.0 comparison supporting prereleases:
 * 0.1.0-alpha.1 < 0.1.0-alpha.2 < 0.1.0-beta.1 < 0.1.0 < 0.2.0
 */
export function compareSemver(aRaw: string, bRaw: string): number {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) return aRaw.localeCompare(bRaw);
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i++) {
    const ai = a.prerelease[i];
    const bi = b.prerelease[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;
    if (typeof ai === 'number' && typeof bi === 'number') return ai - bi;
    if (typeof ai === 'number') return -1;
    if (typeof bi === 'number') return 1;
    return ai.localeCompare(bi);
  }
  return 0;
}

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  prerelease: boolean;
  releaseName: string | null;
  releaseUrl: string;
  downloadUrl: string;
  publishedAt: string | null;
  notes: string | null;
  checkedAt: number;
  error?: string;
}

interface GithubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GithubReleaseItem {
  tag_name?: string;
  name?: string;
  draft?: boolean;
  prerelease?: boolean;
  html_url?: string;
  published_at?: string;
  body?: string;
  assets?: GithubReleaseAsset[];
}

const CACHE_TTL_MS = 30 * 60_000;
let cachedResult: UpdateCheckResult | null = null;

export function clearUpdateCheckCache() {
  cachedResult = null;
}

export function selectReleaseDownloadAsset(
  assets: readonly GithubReleaseAsset[] | undefined,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): GithubReleaseAsset | undefined {
  if (!Array.isArray(assets) || assets.length === 0) return undefined;
  const valid = assets.filter(
    (a): a is { name: string; browser_download_url: string } =>
      typeof a?.name === 'string' &&
      typeof a?.browser_download_url === 'string' &&
      a.browser_download_url.startsWith('https://'),
  );
  if (platform === 'win32') {
    const isArm64 = arch === 'arm64';
    const archRe = isArm64 ? /arm64/i : /(x64|amd64|x86_64)/i;
    return (
      valid.find((a) => archRe.test(a.name) && /\.(exe|msi)$/i.test(a.name)) ??
      valid.find((a) => /\.(exe|msi)$/i.test(a.name) && !/arm64/i.test(a.name)) ??
      valid.find((a) => archRe.test(a.name) && /\.zip$/i.test(a.name))
    );
  }
  if (platform === 'darwin') {
    const isArm64 = arch === 'arm64';
    return (
      valid.find((a) => /\.dmg$/i.test(a.name) && (isArm64 ? /arm64/i.test(a.name) : !/arm64/i.test(a.name))) ??
      valid.find((a) => /\.dmg$/i.test(a.name))
    );
  }
  return valid.find((a) => /\.(appimage|deb|tar\.gz)$/i.test(a.name));
}

export async function checkForHi0Update(options: {
  currentVersion?: string;
  force?: boolean;
  apiUrl?: string;
  fetchImpl?: typeof fetch;
  platform?: NodeJS.Platform;
  arch?: string;
} = {}): Promise<UpdateCheckResult> {
  const currentVersion = (options.currentVersion ?? CURRENT_HI0_VERSION).trim().replace(/^v/i, '');
  const now = Date.now();
  if (
    !options.force &&
    !options.apiUrl &&
    !options.fetchImpl &&
    cachedResult &&
    cachedResult.ok &&
    cachedResult.currentVersion === currentVersion &&
    now - cachedResult.checkedAt < CACHE_TTL_MS
  ) {
    return cachedResult;
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const apiUrl = options.apiUrl ?? DEFAULT_RELEASES_API_URL;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetchFn(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Hi0-OS/${currentVersion}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        currentVersion,
        latestVersion: null,
        updateAvailable: false,
        prerelease: false,
        releaseName: null,
        releaseUrl: DEFAULT_RELEASES_PAGE_URL,
        downloadUrl: DEFAULT_RELEASES_PAGE_URL,
        publishedAt: null,
        notes: null,
        checkedAt: now,
        error: `GitHub API HTTP ${res.status}`,
      };
    }

    const raw = (await res.json()) as unknown;
    const list: GithubReleaseItem[] = Array.isArray(raw) ? raw : [];
    const candidates = list
      .filter((item) => item && !item.draft && typeof item.tag_name === 'string' && parseSemver(item.tag_name))
      .sort((a, b) => compareSemver(b.tag_name ?? '', a.tag_name ?? ''));

    const latest = candidates[0] ?? null;
    if (!latest || !latest.tag_name) {
      const result: UpdateCheckResult = {
        ok: true,
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        prerelease: false,
        releaseName: null,
        releaseUrl: DEFAULT_RELEASES_PAGE_URL,
        downloadUrl: DEFAULT_RELEASES_PAGE_URL,
        publishedAt: null,
        notes: null,
        checkedAt: now,
      };
      if (!options.apiUrl && !options.fetchImpl) cachedResult = result;
      return result;
    }

    const latestVersion = latest.tag_name.trim().replace(/^v/i, '');
    const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
    const releaseUrl =
      typeof latest.html_url === 'string' && latest.html_url.trim()
        ? latest.html_url.trim()
        : DEFAULT_RELEASES_PAGE_URL;
    const matchedAsset = selectReleaseDownloadAsset(latest.assets, options.platform, options.arch);
    const downloadUrl = matchedAsset?.browser_download_url ?? releaseUrl;
    const notesRaw = typeof latest.body === 'string' ? latest.body.trim() : '';
    const notes = notesRaw ? (notesRaw.length > 600 ? `${notesRaw.slice(0, 597)}...` : notesRaw) : null;

    const result: UpdateCheckResult = {
      ok: true,
      currentVersion,
      latestVersion,
      updateAvailable,
      prerelease: Boolean(latest.prerelease),
      releaseName: typeof latest.name === 'string' && latest.name.trim() ? latest.name.trim() : `v${latestVersion}`,
      releaseUrl,
      downloadUrl,
      publishedAt: typeof latest.published_at === 'string' ? latest.published_at : null,
      notes,
      checkedAt: now,
    };
    if (!options.apiUrl && !options.fetchImpl) cachedResult = result;
    return result;
  } catch (err) {
    return {
      ok: false,
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      prerelease: false,
      releaseName: null,
      releaseUrl: DEFAULT_RELEASES_PAGE_URL,
      downloadUrl: DEFAULT_RELEASES_PAGE_URL,
      publishedAt: null,
      notes: null,
      checkedAt: now,
      error: (err as Error)?.name === 'AbortError' ? 'Timeout' : (err as Error)?.message || 'Network error',
    };
  } finally {
    clearTimeout(timeout);
  }
}
