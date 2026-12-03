import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import type { GuestAppInfo } from './vm-driver.js';

export interface ResolvedAppIcon {
  data: Buffer;
  contentType: string;
  ext: string;
}

const VALID_ICON_ID_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const MAX_ICON_BYTES = 512 * 1024;
const MAX_HTML_BYTES = 256 * 1024;
const NEGATIVE_CACHE_TTL_MS = 15 * 1000;

const ICON_EXTS: ReadonlyArray<{ ext: string; contentType: string }> = [
  { ext: 'svg', contentType: 'image/svg+xml' },
  { ext: 'png', contentType: 'image/png' },
  { ext: 'webp', contentType: 'image/webp' },
  { ext: 'ico', contentType: 'image/x-icon' },
  { ext: 'jpg', contentType: 'image/jpeg' },
];

export function isValidAppIconId(id: string): boolean {
  return VALID_ICON_ID_RE.test(id) && !id.includes('..');
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const ipVer = isIP(host);
  if (ipVer === 4) {
    const parts = host.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (ipVer === 6) {
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) return true;
    return false;
  }
  return false;
}

export function isPublicIconUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (isPrivateOrLocalHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function detectImageFromBuffer(
  buf: Buffer,
  contentTypeHeader: string | null,
): { ext: string; contentType: string } | null {
  if (buf.length < 12 || buf.length > MAX_ICON_BYTES) return null;

  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }

  // JPEG magic: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }

  // WEBP magic: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }

  // ICO / CUR magic: 00 00 01 00 or 00 00 02 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && (buf[2] === 0x01 || buf[2] === 0x02) && buf[3] === 0x00) {
    return { ext: 'ico', contentType: 'image/x-icon' };
  }

  // SVG text check (reject HTML pages masquerading as icons)
  const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').trimStart().toLowerCase();
  if (
    head.startsWith('<svg') ||
    (head.startsWith('<?xml') && head.includes('<svg')) ||
    (head.startsWith('<!--') && head.includes('<svg'))
  ) {
    if (!head.includes('<html') && !head.includes('<!doctype html')) {
      return { ext: 'svg', contentType: 'image/svg+xml' };
    }
  }

  const ct = (contentTypeHeader ?? '').split(';')[0].trim().toLowerCase();
  if (ct === 'image/svg+xml' && head.includes('<svg')) {
    return { ext: 'svg', contentType: 'image/svg+xml' };
  }

  return null;
}

export function getRasterMinDimension(buf: Buffer, ext: string): number {
  if (ext === 'svg') return 1024;
  // PNG: IHDR chunk starts at offset 16 (4-byte width, 4-byte height, big-endian)
  if (ext === 'png' && buf.length >= 24) {
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    return Math.min(w, h);
  }
  // ICO: directory count at offset 4, each entry 16 bytes starting at offset 6 (0 means 256)
  if (ext === 'ico' && buf.length >= 22) {
    const count = Math.min(buf.readUInt16LE(4), 16);
    let best = 0;
    for (let i = 0; i < count; i += 1) {
      const off = 6 + i * 16;
      if (off + 2 > buf.length) break;
      const w = buf[off] === 0 ? 256 : buf[off]!;
      const h = buf[off + 1] === 0 ? 256 : buf[off + 1]!;
      best = Math.max(best, Math.min(w, h));
    }
    return best;
  }
  // JPEG: scan SOF0..SOF3 markers for height/width
  if (ext === 'jpg' && buf.length >= 12) {
    let off = 2;
    while (off + 9 < buf.length) {
      if (buf[off] !== 0xff) break;
      const marker = buf[off + 1]!;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        off += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = buf.readUInt16BE(off + 2);
      if (segLen < 2) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const h = buf.readUInt16BE(off + 5);
        const w = buf.readUInt16BE(off + 7);
        return Math.min(w, h);
      }
      off += 2 + segLen;
    }
  }
  // WebP: VP8X (bytes 24..30) or VP8L (bytes 21..25)
  if (ext === 'webp' && buf.length >= 30) {
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') {
      const w = 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16));
      const h = 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16));
      return Math.min(w, h);
    }
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return Math.min(w, h);
    }
  }
  return 0;
}

export function parseHtmlManifestUrl(html: string, baseUrl: string): string | null {
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of linkTags) {
    const relMatch = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? relMatch?.[3] ?? '').toLowerCase();
    if (rel !== 'manifest') continue;
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim();
    if (!href) continue;
    try {
      const resolved = new URL(href, baseUrl);
      if (isPublicIconUrl(resolved.href)) return resolved.href;
    } catch {
      // Ignore malformed manifest URL
    }
  }
  return null;
}

function parseManifestIconUrls(rawJson: string, manifestUrl: string): string[] {
  try {
    const parsed = JSON.parse(rawJson) as {
      icons?: Array<{ src?: string; sizes?: string; type?: string }>;
    };
    if (!Array.isArray(parsed?.icons)) return [];
    const candidates: HtmlIconCandidate[] = [];
    for (const ic of parsed.icons) {
      if (!ic?.src || typeof ic.src !== 'string' || ic.src.startsWith('data:')) continue;
      try {
        const resolved = new URL(ic.src, manifestUrl);
        if (!isPublicIconUrl(resolved.href)) continue;
        let score = parseSizeScore(ic.sizes);
        const type = (ic.type ?? '').toLowerCase();
        if (type.includes('svg') || resolved.pathname.toLowerCase().endsWith('.svg')) score += 300;
        else if (type.includes('png') || resolved.pathname.toLowerCase().endsWith('.png')) score += 100;
        candidates.push({ url: resolved.href, score });
      } catch {
        // Ignore invalid icon src
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates.map((c) => c.url);
  } catch {
    return [];
  }
}

interface HtmlIconCandidate {
  url: string;
  score: number;
}

function parseSizeScore(sizesAttr: string | undefined): number {
  if (!sizesAttr) return 0;
  const lower = sizesAttr.toLowerCase();
  if (lower.includes('any')) return 260;
  let best = 0;
  for (const match of lower.matchAll(/(\d{2,4})x(\d{2,4})/g)) {
    const dim = Number(match[1]);
    if (Number.isFinite(dim) && dim > best) best = dim;
  }
  return best;
}

export function parseHtmlIconLinks(html: string, baseUrl: string): string[] {
  const candidates: HtmlIconCandidate[] = [];
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];

  for (const tag of linkTags) {
    const relMatch = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? relMatch?.[3] ?? '').toLowerCase();
    if (!rel || (!rel.includes('icon') && !rel.includes('apple-touch-icon'))) continue;

    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim();
    if (!href || href.startsWith('data:')) continue;

    const sizesMatch = tag.match(/\bsizes\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const sizes = sizesMatch?.[1] ?? sizesMatch?.[2] ?? sizesMatch?.[3];

    const typeMatch = tag.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const type = (typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3] ?? '').toLowerCase();

    try {
      const resolved = new URL(href, baseUrl);
      if (!isPublicIconUrl(resolved.href)) continue;

      let score = parseSizeScore(sizes);
      if (rel.includes('apple-touch-icon')) score += 180;
      if (type.includes('svg') || resolved.pathname.toLowerCase().endsWith('.svg')) score += 220;
      else if (type.includes('png') || resolved.pathname.toLowerCase().endsWith('.png')) score += 120;
      else if (resolved.pathname.toLowerCase().endsWith('.ico')) score += 40;
      if (score >= 120 && score <= 512) score += 20;

      candidates.push({ url: resolved.href, score });
    } catch {
      // Ignore invalid relative URL
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.url)) continue;
    seen.add(c.url);
    deduped.push(c.url);
  }
  return deduped;
}

async function fetchBufferWithLimit(
  rawUrl: string,
  maxBytes: number,
  timeoutMs: number,
): Promise<{ data: Buffer; contentType: string | null; finalUrl: string } | null> {
  const parsed = isPublicIconUrl(rawUrl);
  if (!parsed) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(parsed.href, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8,*/*;q=0.5',
      },
    });
    if (!res.ok) return null;
    if (!isPublicIconUrl(res.url || parsed.href)) return null;

    const reader = res.body?.getReader();
    if (!reader) {
      const arr = Buffer.from(await res.arrayBuffer());
      if (arr.length > maxBytes) return null;
      return { data: arr, contentType: res.headers.get('content-type'), finalUrl: res.url || parsed.href };
    }

    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignore cancel error
        }
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    return {
      data: Buffer.concat(chunks, total),
      contentType: res.headers.get('content-type'),
      finalUrl: res.url || parsed.href,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const GENERIC_SUBDOMAINS = new Set([
  'app',
  'web',
  'www',
  'm',
  'my',
  'beta',
  'login',
  'accounts',
  'account',
  'auth',
  'id',
  'sso',
  'portal',
  'cloud',
]);

function extractDomainParts(hostname: string): {
  root: string | null;
  productSub: string | null;
  compoundSlug: string | null;
} {
  const clean = hostname.toLowerCase().replace(/^www\./, '').trim();
  if (!clean) return { root: null, productSub: null, compoundSlug: null };
  const parts = clean.split('.').filter(Boolean);
  let root: string | null = null;
  if (parts.length >= 2) {
    const candidate = parts[parts.length - 2];
    if (candidate && !['co', 'com', 'org', 'net', 'gov', 'edu', 'ac'].includes(candidate)) {
      root = candidate;
    } else if (parts.length >= 3) {
      root = parts[parts.length - 3];
    }
  }
  const first = parts.length >= 3 ? parts[0] : null;
  const isDistinctProduct = Boolean(
    first && root && first !== root && !GENERIC_SUBDOMAINS.has(first),
  );
  // Handle 3-part cloud domains like m365.cloud.microsoft where parts[1] is "cloud"
  let effectiveRoot = root;
  if (parts.length >= 3 && root && GENERIC_SUBDOMAINS.has(root)) {
    effectiveRoot = parts[parts.length - 1];
  }
  const productSub = isDistinctProduct ? first : null;
  const compoundSlug =
    productSub && effectiveRoot ? `${effectiveRoot}-${productSub}` : null;
  return { root: effectiveRoot, productSub, compoundSlug };
}

export function deriveIconSlugsFromHostname(hostname: string): string[] {
  const { root, productSub, compoundSlug } = extractDomainParts(hostname);
  const slugs: string[] = [];
  const pushSlug = (raw: string | null) => {
    if (!raw) return;
    const s = raw.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '');
    if (s && s.length >= 2 && !slugs.includes(s)) {
      slugs.push(s);
    }
  };
  // Specific product subdomain slug FIRST (e.g. docs.qq.com -> qq-docs, docs.google.com -> google-docs)
  // so sub-products never collide with a parent brand icon (e.g. QQ penguin for Tencent Docs).
  if (compoundSlug) {
    pushSlug(compoundSlug);
    pushSlug(productSub);
    pushSlug(root);
  } else {
    pushSlug(root);
  }
  return slugs;
}

const HOST_ICON_SLUG_ALIASES: ReadonlyArray<{ match: RegExp; slugs: readonly string[] }> = [
  {
    match: /(^|\.)(m365\.cloud\.microsoft|office\.com|microsoft365\.com)$/i,
    slugs: ['microsoft-365', 'microsoft-copilot', 'microsoft-office'],
  },
  {
    match: /(^|\.)(feishu\.cn|larksuite\.com)$/i,
    slugs: ['lark', 'feishu'],
  },
];

export function matchesAppStoreTrack(
  titleHint: string,
  siteHostname: string,
  track: { trackName?: string; sellerUrl?: string },
): boolean {
  const host = siteHostname.toLowerCase().replace(/^www\./, '');
  if (track.sellerUrl) {
    try {
      const sellerHost = new URL(track.sellerUrl).hostname.toLowerCase().replace(/^www\./, '');
      if (sellerHost === host || sellerHost.endsWith(`.${host}`) || host.endsWith(`.${sellerHost}`)) {
        return true;
      }
    } catch {
      // Ignore malformed sellerUrl
    }
  }
  const cleanTitle = titleHint.trim().toLowerCase();
  const trackName = (track.trackName ?? '').trim().toLowerCase();
  if (!cleanTitle || !trackName) return false;
  if (trackName === cleanTitle) return true;
  // Match official localized App Store names like "腾讯文档 - 在线协作" or "语雀：云端知识库"
  const prefix = trackName.split(/[\s\-–—:|｜：·(（]/)[0]?.trim() ?? '';
  return prefix.length >= 2 && prefix === cleanTitle;
}

async function fetchAppStoreFallbackIcon(
  siteUrl: URL,
  titleHint?: string,
): Promise<ResolvedAppIcon | null> {
  const cleanTitle = (titleHint ?? '').trim();
  if (cleanTitle.length < 2) return null;
  const hasCjk = /[\u3400-\u9fff]/.test(cleanTitle);
  const host = siteUrl.hostname.toLowerCase();
  const country =
    hasCjk || host.endsWith('.cn') || host.endsWith('.qq.com') ? 'cn' : 'us';
  const searchUrl =
    `https://itunes.apple.com/search?term=${encodeURIComponent(cleanTitle)}` +
    `&country=${country}&entity=software&limit=5`;
  const res = await fetchBufferWithLimit(searchUrl, 128 * 1024, 3500);
  if (!res) return null;
  try {
    const parsed = JSON.parse(res.data.toString('utf8')) as {
      results?: Array<{ trackName?: string; sellerUrl?: string; artworkUrl512?: string; artworkUrl100?: string }>;
    };
    const results = Array.isArray(parsed?.results) ? parsed.results : [];
    const hit = results.find((r) => matchesAppStoreTrack(cleanTitle, host, r));
    const artUrl = hit?.artworkUrl512 || hit?.artworkUrl100;
    if (!artUrl) return null;
    const fetched = await fetchBufferWithLimit(artUrl, MAX_ICON_BYTES, 4000);
    if (!fetched) return null;
    const detected = detectImageFromBuffer(fetched.data, fetched.contentType);
    if (!detected) return null;
    return {
      data: fetched.data,
      contentType: detected.contentType,
      ext: detected.ext,
    };
  } catch {
    return null;
  }
}

export async function fetchWebAppIcon(
  siteUrl: string,
  titleHint?: string,
): Promise<ResolvedAppIcon | null> {
  const parsed = isPublicIconUrl(siteUrl);
  if (!parsed) return null;

  const candidates: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (u: string) => {
    if (!seen.has(u)) {
      seen.add(u);
      candidates.push(u);
    }
  };

  const { root, productSub, compoundSlug } = extractDomainParts(parsed.hostname);
  const normalizeSlug = (raw: string | null): string | null => {
    if (!raw) return null;
    const s = raw.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '');
    return s && s.length >= 2 ? s : null;
  };
  const pushRegistrySlug = (slug: string | null) => {
    if (!slug) return;
    // Prefer infinite-DPI vector SVGs, then 400–512px transparent PNGs from the same curated registries
    pushUnique(`https://cdn.jsdelivr.net/gh/selfhst/icons/svg/${encodeURIComponent(slug)}.svg`);
    pushUnique(
      `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/${encodeURIComponent(slug)}.svg`,
    );
    pushUnique(`https://cdn.jsdelivr.net/gh/selfhst/icons/png/${encodeURIComponent(slug)}.png`);
    pushUnique(
      `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/${encodeURIComponent(slug)}.png`,
    );
  };

  // 1. Open-source curated vector SVG / 512px PNG icon registries:
  //    - Check explicit brand-to-registry aliases first (e.g. m365.cloud.microsoft -> microsoft-365, feishu.cn -> lark).
  //    - For product subdomains (docs.qq.com, drive.google.com), ONLY query the exact compound product slug
  //      before checking the site's own HTML/PWA manifest so parent brands (e.g. "qq") never hijack sub-products.
  const aliasHit = HOST_ICON_SLUG_ALIASES.find((a) => a.match.test(parsed.hostname));
  if (aliasHit) {
    for (const s of aliasHit.slugs) pushRegistrySlug(s);
  }
  if (productSub) {
    pushRegistrySlug(normalizeSlug(compoundSlug));
  } else {
    pushRegistrySlug(normalizeSlug(root));
  }

  // 2. Discover official SVG / PWA manifest (192–512px) / apple-touch-icon / high-res PNG from site HTML
  const htmlRes = await fetchBufferWithLimit(parsed.href, MAX_HTML_BYTES, 4500);
  if (htmlRes) {
    const ct = (htmlRes.contentType ?? '').toLowerCase();
    if (ct.includes('html') || ct.includes('xhtml') || ct === '') {
      const html = htmlRes.data.toString('utf8');
      for (const link of parseHtmlIconLinks(html, htmlRes.finalUrl)) {
        if (!link.toLowerCase().endsWith('.ico')) {
          pushUnique(link);
        }
      }
      const manifestUrl = parseHtmlManifestUrl(html, htmlRes.finalUrl);
      if (manifestUrl) {
        const manRes = await fetchBufferWithLimit(manifestUrl, 128 * 1024, 3000);
        if (manRes) {
          for (const iconUrl of parseManifestIconUrls(manRes.data.toString('utf8'), manRes.finalUrl)) {
            pushUnique(iconUrl);
          }
        }
      }
    }
  }

  // 3. Well-known official high-res root paths & Google 128px favicon fallback (.ico strictly last)
  const origin = parsed.origin;
  pushUnique(`${origin}/favicon.svg`);
  pushUnique(`${origin}/apple-touch-icon.png`);
  pushUnique(`${origin}/favicon.png`);
  pushUnique(
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=128`,
  );
  pushUnique(`${origin}/favicon.ico`);

  // Resolution-aware selection: immediately accept vector SVGs or >= 128px Retina-crisp rasters;
  // never stop early on tiny blurry 32px/48px favicons while higher-res candidates remain.
  let bestFallback: { icon: ResolvedAppIcon; dim: number } | null = null;
  for (const candidate of candidates) {
    const fetched = await fetchBufferWithLimit(candidate, MAX_ICON_BYTES, 3500);
    if (!fetched) continue;
    const detected = detectImageFromBuffer(fetched.data, fetched.contentType);
    if (!detected) continue;
    const icon: ResolvedAppIcon = {
      data: fetched.data,
      contentType: detected.contentType,
      ext: detected.ext,
    };
    const dim = getRasterMinDimension(fetched.data, detected.ext);
    if (detected.ext === 'svg' || dim >= 128) {
      return icon;
    }
    if (!bestFallback || dim > bestFallback.dim) {
      bestFallback = { icon, dim };
    }
  }

  // 4. If the site only provided a tiny blurry favicon (< 96px, e.g. 32x32 .ico on docs.qq.com),
  //    attempt an official 512px App Store icon lookup strictly matched by title/domain.
  if ((!bestFallback || bestFallback.dim < 96) && titleHint) {
    const storeIcon = await fetchAppStoreFallbackIcon(parsed, titleHint);
    if (storeIcon) {
      return storeIcon;
    }
  }

  // 5. Absolute last resort for product subdomains that had zero icon of their own and no App Store match:
  if (!bestFallback && productSub) {
    const parentSlug = normalizeSlug(root);
    if (parentSlug) {
      for (const u of [
        `https://cdn.jsdelivr.net/gh/selfhst/icons/svg/${encodeURIComponent(parentSlug)}.svg`,
        `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/${encodeURIComponent(parentSlug)}.svg`,
      ]) {
        const fetched = await fetchBufferWithLimit(u, MAX_ICON_BYTES, 3500);
        if (!fetched) continue;
        const detected = detectImageFromBuffer(fetched.data, fetched.contentType);
        if (detected) {
          return { data: fetched.data, contentType: detected.contentType, ext: detected.ext };
        }
      }
    }
  }

  return bestFallback?.icon ?? null;
}

export class AppIconStore {
  private readonly iconsDir: string | null;
  private readonly memoryCache = new Map<string, ResolvedAppIcon>();
  private readonly negativeCache = new Map<string, number>();
  private readonly inFlight = new Map<string, Promise<ResolvedAppIcon | null>>();

  constructor(iconsDir: string | null) {
    this.iconsDir = iconsDir;
  }

  private readDiskCache(id: string): ResolvedAppIcon | null {
    if (!this.iconsDir || !existsSync(this.iconsDir)) return null;
    for (const { ext, contentType } of ICON_EXTS) {
      const file = join(this.iconsDir, `${id}.${ext}`);
      if (!existsSync(file)) continue;
      try {
        const data = readFileSync(file);
        if (data.length > 0) {
          return { data, contentType, ext };
        }
      } catch {
        // Ignore broken cache entry
      }
    }
    return null;
  }

  private writeDiskCache(id: string, icon: ResolvedAppIcon): void {
    if (!this.iconsDir) return;
    try {
      mkdirSync(this.iconsDir, { recursive: true });
      for (const { ext } of ICON_EXTS) {
        const old = join(this.iconsDir, `${id}.${ext}`);
        if (ext !== icon.ext && existsSync(old)) {
          try {
            unlinkSync(old);
          } catch {
            // Ignore
          }
        }
      }
      writeFileSync(join(this.iconsDir, `${id}.${icon.ext}`), icon.data);
    } catch {
      // Ignore cache write errors
    }
  }

  invalidate(id: string): void {
    if (!isValidAppIconId(id)) return;
    this.memoryCache.delete(id);
    this.negativeCache.delete(id);
    if (!this.iconsDir || !existsSync(this.iconsDir)) return;
    for (const { ext } of ICON_EXTS) {
      const file = join(this.iconsDir, `${id}.${ext}`);
      if (existsSync(file)) {
        try {
          unlinkSync(file);
        } catch {
          // Ignore
        }
      }
    }
  }

  async resolveIcon(
    app: GuestAppInfo,
    readContainerIcon?: (appId: string) => Promise<ResolvedAppIcon | null>,
  ): Promise<ResolvedAppIcon | null> {
    if (!isValidAppIconId(app.id)) return null;

    const memHit = this.memoryCache.get(app.id);
    if (memHit) return memHit;

    const diskHit = this.readDiskCache(app.id);
    if (diskHit) {
      this.memoryCache.set(app.id, diskHit);
      return diskHit;
    }

    const negAt = this.negativeCache.get(app.id);
    if (negAt !== undefined && Date.now() - negAt < NEGATIVE_CACHE_TTL_MS) {
      return null;
    }

    const existing = this.inFlight.get(app.id);
    if (existing) return existing;

    const task = (async (): Promise<ResolvedAppIcon | null> => {
      try {
        let resolved: ResolvedAppIcon | null = null;
        if (app.kind === 'webapp' && app.url) {
          resolved = await fetchWebAppIcon(app.url, app.title);
        } else if (app.installed && app.kind !== 'cli' && readContainerIcon) {
          resolved = await readContainerIcon(app.id);
        }
        if (resolved) {
          this.memoryCache.set(app.id, resolved);
          this.negativeCache.delete(app.id);
          this.writeDiskCache(app.id, resolved);
          return resolved;
        }
        this.negativeCache.set(app.id, Date.now());
        return null;
      } finally {
        this.inFlight.delete(app.id);
      }
    })();

    this.inFlight.set(app.id, task);
    return task;
  }
}
