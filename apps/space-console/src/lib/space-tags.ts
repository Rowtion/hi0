export type SpaceTagColor =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'gray';

export interface SpaceTagDef {
  id: SpaceTagColor;
  hex: string;
  zh: string;
  en: string;
}

/** Exact macOS Finder 7-color tag palette. */
export const SPACE_TAG_DEFS: readonly SpaceTagDef[] = [
  { id: 'red', hex: '#ff453a', zh: '红色', en: 'Red' },
  { id: 'orange', hex: '#ff9f0a', zh: '橙色', en: 'Orange' },
  { id: 'yellow', hex: '#ffd60a', zh: '黄色', en: 'Yellow' },
  { id: 'green', hex: '#30d158', zh: '绿色', en: 'Green' },
  { id: 'blue', hex: '#0a84ff', zh: '蓝色', en: 'Blue' },
  { id: 'purple', hex: '#bf5af2', zh: '紫色', en: 'Purple' },
  { id: 'gray', hex: '#98989d', zh: '灰色', en: 'Gray' },
] as const;

export const SPACE_TAG_BY_ID: Record<SpaceTagColor, SpaceTagDef> = Object.fromEntries(
  SPACE_TAG_DEFS.map((t) => [t.id, t]),
) as Record<SpaceTagColor, SpaceTagDef>;

const STORAGE_KEY = 'hi0.space.fileTags.v1';
const SYNC_EVENT = 'hi0:space-tags-changed';

export function normalizeTagPath(rawPath: string): string {
  return rawPath.replace(/^\/workspace\/?/, '').replace(/^\/+/, '').trim();
}

export function readSpaceTagMap(): Record<string, SpaceTagColor[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, SpaceTagColor[]> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(v)) continue;
      const valid = v.filter((c): c is SpaceTagColor => typeof c === 'string' && c in SPACE_TAG_BY_ID);
      if (valid.length > 0) out[normalizeTagPath(k)] = valid;
    }
    return out;
  } catch {
    return {};
  }
}

export function toggleFileSpaceTag(
  rawPath: string,
  color: SpaceTagColor,
): Record<string, SpaceTagColor[]> {
  const key = normalizeTagPath(rawPath);
  const current = readSpaceTagMap();
  if (!key) return current;
  const list = current[key] ?? [];
  const nextList = list.includes(color)
    ? list.filter((c) => c !== color)
    : [...list, color];
  const next: Record<string, SpaceTagColor[]> = { ...current };
  if (nextList.length > 0) next[key] = nextList;
  else delete next[key];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(SYNC_EVENT));
  } catch {
    // Ignore quota errors
  }
  return next;
}

export function subscribeSpaceTags(cb: (map: Record<string, SpaceTagColor[]>) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb(readSpaceTagMap());
  window.addEventListener(SYNC_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SYNC_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

export interface OutputTraceProvenance {
  path: string;
  traceId: string;
  traceTitle: string;
  turnId: string;
  turnIndex: number;
  turnTitle: string;
  stepSeq: number;
  client: string;
  userId?: string;
  userDisplayName?: string;
  userColor?: string;
  at: number;
}

export async function fetchTraceProvenanceMap(): Promise<Record<string, OutputTraceProvenance>> {
  try {
    const res = await fetch('/api/traces/provenance');
    if (!res.ok) return {};
    const body = (await res.json()) as {
      ok?: boolean;
      provenance?: Record<string, OutputTraceProvenance>;
    };
    return body.ok && body.provenance ? body.provenance : {};
  } catch {
    return {};
  }
}
