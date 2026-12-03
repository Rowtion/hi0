export interface ParsedCsvCredential {
  rowKey: string;
  label: string;
  domain: string;
  username: string;
  secret: string;
  recommended: boolean;
}

const HI0_STORE_DOMAINS: readonly string[] = [
  'github.com',
  'feishu.cn',
  'larksuite.com',
  'google.com',
  'office.com',
  'microsoft.com',
  'live.com',
  'docs.qq.com',
  'notion.so',
  'notion.com',
  'slack.com',
  'linear.app',
  'airtable.com',
  'overleaf.com',
  'figma.com',
  'canva.com',
  'miro.com',
  'excalidraw.com',
  'hoppscotch.io',
];

function extractDomain(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  let host = trimmed;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      host = new URL(trimmed).hostname.toLowerCase();
    } catch {
      return '';
    }
  } else {
    host = trimmed.split('/')[0] ?? '';
  }
  host = host.replace(/^\[|\]$/g, '').split(':')[0] ?? '';
  host = host.replace(/^www\./, '').replace(/^\.+|\.+$/g, '');
  if (!host || /\s/.test(host)) return '';
  return host;
}

function isRecommendedWorkDomain(domain: string): boolean {
  const clean = extractDomain(domain);
  if (!clean) return false;
  return HI0_STORE_DOMAINS.some((d) => clean === d || clean.endsWith(`.${d}`));
}

/** RFC 4180 CSV parser handling quoted fields, escaped quotes (""), and CRLF/LF newlines. */
export function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
      }
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) {
    rows.push(row);
  }
  return rows;
}

function findColumnIndex(headers: string[], candidates: readonly string[]): number {
  const norm = headers.map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ''));
  for (const cand of candidates) {
    const idx = norm.indexOf(cand);
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Parse password export CSV files from Chrome, Safari, Edge, 1Password, or Bitwarden.
 */
export function parsePasswordExportCsv(csvText: string): ParsedCsvCredential[] {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return [];

  const header = matrix[0]!;
  const nameIdx = findColumnIndex(header, ['name', 'title', 'itemname', 'site', 'label']);
  const urlIdx = findColumnIndex(header, ['url', 'loginuri', 'website', 'origin', 'domain', 'hostname']);
  const userIdx = findColumnIndex(header, ['username', 'loginusername', 'user', 'email', 'account']);
  const passIdx = findColumnIndex(header, ['password', 'loginpassword', 'secret', 'pass']);

  if (passIdx === -1 || (urlIdx === -1 && nameIdx === -1)) {
    return [];
  }

  const results: ParsedCsvCredential[] = [];
  const seen = new Set<string>();

  for (let i = 1; i < matrix.length; i += 1) {
    const cols = matrix[i]!;
    const rawUrl = urlIdx >= 0 ? (cols[urlIdx] ?? '') : '';
    const rawName = nameIdx >= 0 ? (cols[nameIdx] ?? '').trim() : '';
    const username = userIdx >= 0 ? (cols[userIdx] ?? '').trim() : '';
    const secret = cols[passIdx] ?? '';
    if (!secret) continue;

    const domain = extractDomain(rawUrl) || extractDomain(rawName);
    if (!domain) continue;

    const label = rawName || (domain.split('.')[0] ? domain.split('.')[0]!.charAt(0).toUpperCase() + domain.split('.')[0]!.slice(1) : domain);
    const dedupeKey = `${domain}|${username.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      rowKey: `${i}:${dedupeKey}`,
      label: label.slice(0, 48),
      domain,
      username,
      secret,
      recommended: isRecommendedWorkDomain(domain),
    });
  }

  // Sort recommended Hi0 Store work sites to the top for quick selective picking
  results.sort((a, b) => {
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    return a.label.localeCompare(b.label);
  });

  return results;
}
