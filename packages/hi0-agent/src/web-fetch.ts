import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export const WEB_FETCH_TIMEOUT_MS = 15_000;
export const WEB_FETCH_MAX_BYTES = 2 * 1024 * 1024;
export const WEB_FETCH_DEFAULT_MAX_CHARS = 24_000;
export const WEB_FETCH_MAX_REDIRECTS = 5;

export interface WebFetchInput {
  url: string;
  maxChars?: number;
}

export interface WebFetchResult {
  ok: true;
  url: string;
  status: number;
  contentType: string;
  title: string;
  content: string;
  truncated: boolean;
  totalChars: number;
}

export interface WebFetchErrorResult {
  ok: false;
  url: string;
  error: string;
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export interface WebFetchDeps {
  lookup?: DnsLookupFn;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    val = ((val << 8) | num) >>> 0;
  }
  return val;
}

function isBlockedIpv4Uint32(ip: number): boolean {
  const first = (ip >>> 24) & 0xff;
  const second = (ip >>> 16) & 0xff;

  // 0.0.0.0/8 (unspecified / "this network")
  if (first === 0) return true;
  // 10.0.0.0/8 (RFC1918)
  if (first === 10) return true;
  // 100.64.0.0/10 (CGNAT / RFC6598)
  if (first === 100 && second >= 64 && second <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (first === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata)
  if (first === 169 && second === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (first === 172 && second >= 16 && second <= 31) return true;
  // 192.168.0.0/16 (RFC1918)
  if (first === 192 && second === 168) return true;
  // Multicast / reserved >= 224.0.0.0
  if (first >= 224) return true;
  return false;
}

function expandIpv6ToBytes(ipRaw: string): Uint8Array | null {
  // Strip zone index (e.g. fe80::1%en0)
  const zoneIdx = ipRaw.indexOf('%');
  const ip = zoneIdx >= 0 ? ipRaw.slice(0, zoneIdx) : ipRaw;
  if (!ip) return null;

  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i]!;
      if (token.includes('.')) {
        // Embedded IPv4 only valid at the end
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4ToUint32(token);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(token)) return null;
        groups.push(Number.parseInt(token, 16));
      }
    }
    return groups;
  };

  let allGroups: number[];
  if (doubleColonParts.length === 2) {
    const left = parseSide(doubleColonParts[0]!);
    const right = parseSide(doubleColonParts[1]!);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    allGroups = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const groups = parseSide(ip);
    if (!groups || groups.length !== 8) return null;
    allGroups = groups;
  }

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i += 1) {
    bytes[i * 2] = (allGroups[i]! >>> 8) & 0xff;
    bytes[i * 2 + 1] = allGroups[i]! & 0xff;
  }
  return bytes;
}

export function isPrivateOrBlockedIp(rawIp: string): boolean {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, '');
  const zoneIdx = cleaned.indexOf('%');
  const ipNoZone = zoneIdx >= 0 ? cleaned.slice(0, zoneIdx) : cleaned;
  const family = isIP(ipNoZone);
  if (family === 4) {
    const v4 = parseIpv4ToUint32(ipNoZone);
    return v4 === null ? true : isBlockedIpv4Uint32(v4);
  }
  if (family === 6) {
    const bytes = expandIpv6ToBytes(cleaned);
    if (!bytes) return true;

    const allZero = bytes.every((b) => b === 0);
    // :: (unspecified)
    if (allZero) return true;
    // ::1 (loopback)
    if (bytes.slice(0, 15).every((b) => b === 0) && bytes[15] === 1) return true;

    // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::0:0/96
    const isV4Mapped =
      bytes.slice(0, 10).every((b) => b === 0) &&
      bytes[10] === 0xff &&
      bytes[11] === 0xff;
    const isV4Compatible = bytes.slice(0, 12).every((b) => b === 0);
    if (isV4Mapped || isV4Compatible) {
      const embeddedV4 =
        (((bytes[12]! << 24) |
          (bytes[13]! << 16) |
          (bytes[14]! << 8) |
          bytes[15]!) >>>
          0);
      return isBlockedIpv4Uint32(embeddedV4);
    }

    // Unique-local IPv6: fc00::/7 (first byte 0xfc or 0xfd)
    if ((bytes[0]! & 0xfe) === 0xfc) return true;
    // Link-local IPv6: fe80::/10 (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80)
    if (bytes[0] === 0xfe && (bytes[1]! & 0xc0) === 0x80) return true;
    // Multicast: ff00::/8
    if (bytes[0] === 0xff) return true;

    return false;
  }

  return true;
}

export async function validatePublicUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = (hostname, opts) => dnsLookup(hostname, opts),
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked URL protocol: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) {
    throw new Error('URL hostname is missing');
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(`Blocked private/local hostname: ${hostname}`);
  }

  if (isIP(hostname) !== 0) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error(`Blocked private/reserved IP address: ${hostname}`);
    }
    return parsed;
  }

  const records = await lookupFn(hostname, { all: true });
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`DNS resolution returned no addresses for ${hostname}`);
  }

  for (const record of records) {
    if (!record.address || isPrivateOrBlockedIp(record.address)) {
      throw new Error(`Blocked resolved IP address ${record.address || '(empty)'} for ${hostname}`);
    }
  }

  return parsed;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function htmlToMarkdown(html: string, baseUrl?: string): { title: string; markdown: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]!) : '';

  let cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  // Convert anchor tags before stripping other inline markup
  cleaned = cleaned.replace(
    /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi,
    (_m, dq, sq, bare, inner) => {
      const rawHref = (dq ?? sq ?? bare ?? '').trim();
      const label = stripTags(inner);
      if (!label) return '';
      if (!rawHref || rawHref.startsWith('#') || /^javascript:/i.test(rawHref)) {
        return label;
      }
      let resolvedHref = rawHref;
      if (baseUrl) {
        try {
          const u = new URL(rawHref, baseUrl);
          if (u.protocol === 'http:' || u.protocol === 'https:') {
            resolvedHref = u.toString();
          }
        } catch {
          // Keep original href if URL resolution fails
        }
      }
      return `[${label}](${resolvedHref})`;
    },
  );

  // Convert headings h1..h6
  cleaned = cleaned.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, levelStr, inner) => {
    const level = Number(levelStr);
    const text = stripTags(inner);
    return text ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '\n\n';
  });

  // Convert pre/code blocks
  cleaned = cleaned.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner) => {
    const code = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
    return code ? `\n\n\`\`\`\n${code}\n\`\`\`\n\n` : '';
  });
  cleaned = cleaned.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner) => {
    const code = stripTags(inner);
    return code ? `\`${code}\`` : '';
  });

  // Convert list items and block boundaries
  cleaned = cleaned
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\b[^>]*\/?>/gi, '\n\n---\n\n')
    .replace(/<\/?(?:p|div|section|article|header|footer|main|aside|nav|blockquote|tr|table|ul|ol)\b[^>]*>/gi, '\n\n');

  // Remove all remaining tags
  cleaned = cleaned.replace(/<[^>]+>/g, ' ');
  cleaned = decodeHtmlEntities(cleaned);

  const lines = cleaned
    .split('\n')
    .map((line) => line.replace(/[ \t\r]+/g, ' ').trim());

  const collapsed: string[] = [];
  let blankRun = 0;
  for (const line of lines) {
    if (!line) {
      blankRun += 1;
      if (blankRun <= 1 && collapsed.length > 0) {
        collapsed.push('');
      }
    } else {
      blankRun = 0;
      collapsed.push(line);
    }
  }

  const body = collapsed.join('\n').trim();
  const markdown = title && !body.startsWith(`# ${title}`)
    ? `# ${title}\n\n${body}`.trim()
    : body;

  return { title, markdown };
}

async function readResponseTextBounded(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`Response exceeds maximum allowed size (${maxBytes} bytes)`);
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Response exceeds maximum allowed size (${maxBytes} bytes)`);
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error(`Response exceeds maximum allowed size (${maxBytes} bytes)`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

export async function webFetch(
  input: WebFetchInput,
  deps?: WebFetchDeps,
): Promise<WebFetchResult | WebFetchErrorResult> {
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
  if (!rawUrl) {
    return { ok: false, url: '', error: 'url is required' };
  }

  const maxCharsRaw = typeof input.maxChars === 'number' && Number.isFinite(input.maxChars)
    ? Math.floor(input.maxChars)
    : WEB_FETCH_DEFAULT_MAX_CHARS;
  const maxChars = Math.max(100, Math.min(200_000, maxCharsRaw));

  const lookupFn = deps?.lookup ?? ((hostname, opts) => dnsLookup(hostname, opts));
  const fetchFn = deps?.fetchFn ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? WEB_FETCH_TIMEOUT_MS;
  const maxBytes = deps?.maxBytes ?? WEB_FETCH_MAX_BYTES;
  const maxRedirects = deps?.maxRedirects ?? WEB_FETCH_MAX_REDIRECTS;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('web_fetch timed out')), timeoutMs);

  let currentUrl = rawUrl;
  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const validated = await validatePublicUrl(currentUrl, lookupFn);
      currentUrl = validated.toString();

      response = await fetchFn(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Hi0SpaceBot/2.0 (+https://hi0.ai)',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => undefined);
        if (!location) {
          return {
            ok: false,
            url: currentUrl,
            error: `HTTP ${response.status} redirect missing Location header`,
          };
        }
        if (hop === maxRedirects) {
          return {
            ok: false,
            url: currentUrl,
            error: `Too many redirects (max ${maxRedirects})`,
          };
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      break;
    }

    if (!response) {
      return { ok: false, url: currentUrl, error: 'No HTTP response received' };
    }

    const contentType = response.headers.get('content-type') ?? 'text/plain';
    const rawBody = await readResponseTextBounded(response, maxBytes);

    if (!response.ok) {
      return {
        ok: false,
        url: currentUrl,
        error: `HTTP ${response.status} ${response.statusText}`.trim(),
      };
    }

    let title = '';
    let extracted = rawBody;
    if (/html/i.test(contentType) || /<!doctype html|<html\b/i.test(rawBody.slice(0, 512))) {
      const md = htmlToMarkdown(rawBody, currentUrl);
      title = md.title;
      extracted = md.markdown;
    } else if (/json/i.test(contentType)) {
      try {
        extracted = JSON.stringify(JSON.parse(rawBody), null, 2);
      } catch {
        extracted = rawBody;
      }
    } else {
      extracted = rawBody.trim();
    }

    const totalChars = extracted.length;
    const truncated = totalChars > maxChars;
    const content = truncated ? `${extracted.slice(0, maxChars).trimEnd()}\n\n[truncated]` : extracted;

    return {
      ok: true,
      url: currentUrl,
      status: response.status,
      contentType,
      title,
      content,
      truncated,
      totalChars,
    };
  } catch (err) {
    return {
      ok: false,
      url: currentUrl,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
