import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  File,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  Layers,
  X,
} from 'lucide-react';
import type { LiveWorkspaceOutput } from '../AgentActivityDrawer';
import { openInFinder } from '../chat/space-types';
import { useI18n } from '../i18n';
import { detectClientHostOs } from '../lib/host-platform';
import {
  ACTIVITY_IMAGE_EXTS,
  extOfName,
  normalizeWorkspaceRel,
} from '../native-apps/activity-helpers';
import { classifyWorkspaceFile } from '../native-apps/file-types';
import './space-outputs-board.css';

export type OutputSortMode = 'created' | 'modified' | 'user' | 'type';

export interface SpaceOutputsBoardProps {
  outputs: readonly LiveWorkspaceOutput[];
  sortMode: OutputSortMode;
  emptyTitle: string;
  onOpenOutput: (item: LiveWorkspaceOutput, orderedSiblings: LiveWorkspaceOutput[]) => void;
  onRemoveOutput?: (item: LiveWorkspaceOutput) => void;
  onOpenHostFileManager?: () => void;
}

type DeliverableKind = 'web' | 'image' | 'doc' | 'data' | 'other';

interface BoardGroup {
  id: string;
  label: string;
  color: string;
  items: LiveWorkspaceOutput[];
}

const SNIPPET_CACHE = new Map<string, string>();

function classifyDeliverableKind(name: string): DeliverableKind {
  const ext = extOfName(name);
  if (ext === '.html' || ext === '.htm') return 'web';
  if (ACTIVITY_IMAGE_EXTS.has(ext)) return 'image';
  if (ext === '.csv' || ext === '.tsv' || ext === '.xlsx' || ext === '.parquet') return 'data';
  if (
    ext === '.pdf' ||
    ext === '.md' ||
    ext === '.markdown' ||
    ext === '.txt' ||
    ext === '.docx' ||
    classifyWorkspaceFile(name).kind === 'editor'
  ) {
    return 'doc';
  }
  return 'other';
}

function deliverableKindMeta(
  kind: DeliverableKind,
  isZh: boolean,
): { label: string; color: string; order: number } {
  switch (kind) {
    case 'web':
      return { label: isZh ? '网页' : 'Web Pages', color: '#1868c4', order: 0 };
    case 'image':
      return { label: isZh ? '图片' : 'Images', color: '#d97706', order: 1 };
    case 'doc':
      return { label: isZh ? '文档' : 'Documents', color: '#6e56cf', order: 2 };
    case 'data':
      return { label: isZh ? '数据' : 'Data', color: '#218358', order: 3 };
    default:
      return { label: isZh ? '其他' : 'Other', color: '#6b7280', order: 4 };
  }
}

function buildThumbUrl(item: LiveWorkspaceOutput): string {
  const rel = normalizeWorkspaceRel(item.path);
  const ext = extOfName(item.name);
  const qs = item.mtimeMs ? `&t=${Math.round(item.mtimeMs)}` : '';
  if (ext === '.svg') {
    return `/api/space/file?path=${encodeURIComponent(rel)}${qs}`;
  }
  return `/api/space/thumb?path=${encodeURIComponent(rel)}&w=520${qs}`;
}

function toDisplayPath(rawPath: string): string {
  const clean = normalizeWorkspaceRel(rawPath);
  if (clean.startsWith('host/') || clean.startsWith('projects/')) {
    return `/${clean}`;
  }
  return `/workspace/${clean}`;
}

function formatCompactTime(ms: number, locale: string): string {
  if (!ms || !Number.isFinite(ms)) return '';
  try {
    const now = new Date();
    const d = new Date(ms);
    const sameDay =
      now.getFullYear() === d.getFullYear() &&
      now.getMonth() === d.getMonth() &&
      now.getDate() === d.getDate();
    if (sameDay) {
      return new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(d);
    }
    return new Intl.DateTimeFormat(locale, {
      month: 'numeric',
      day: 'numeric',
    }).format(d);
  } catch {
    return '';
  }
}

function timeBucket(
  ms: number,
  todayStart: number,
  yesterdayStart: number,
  isZh: boolean,
): { id: string; label: string; color: string; order: number } {
  if (ms >= todayStart) {
    return { id: 'today', label: isZh ? '今天' : 'Today', color: '#1868c4', order: 0 };
  }
  if (ms >= yesterdayStart) {
    return { id: 'yesterday', label: isZh ? '昨天' : 'Yesterday', color: '#d97706', order: 1 };
  }
  return { id: 'earlier', label: isZh ? '更早' : 'Earlier', color: '#6b7280', order: 2 };
}

function hostFileManagerLabel(isZh: boolean): { open: string; reveal: string } {
  const os = detectClientHostOs();
  if (os === 'windows') {
    return isZh
      ? { open: '在资源管理器打开', reveal: '在资源管理器显示' }
      : { open: 'Open in Explorer', reveal: 'Reveal in Explorer' };
  }
  if (os === 'linux') {
    return isZh
      ? { open: '在文件管理器打开', reveal: '在文件管理器显示' }
      : { open: 'Open Folder', reveal: 'Show in Folder' };
  }
  return isZh
    ? { open: '在 Finder 打开', reveal: '在 Finder 显示' }
    : { open: 'Open in Finder', reveal: 'Reveal in Finder' };
}

export function SpaceOutputsBoard({
  outputs,
  sortMode,
  emptyTitle,
  onOpenOutput,
  onRemoveOutput,
  onOpenHostFileManager,
}: SpaceOutputsBoardProps) {
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const hostOsLabels = useMemo(() => hostFileManagerLabel(isZh), [isZh]);

  const [copiedRel, setCopiedRel] = useState<string | null>(null);
  const [snippets, setSnippets] = useState<Record<string, string>>({});

  // Group and order deliverables strictly by the active sort dimension
  const { groups, orderedFlat } = useMemo(() => {
    const list = outputs.filter((o) => !o.isDirectory);
    if (list.length === 0) return { groups: [] as BoardGroup[], orderedFlat: [] as LiveWorkspaceOutput[] };

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStart = todayStart - 86_400_000;

    if (sortMode === 'created' || sortMode === 'modified') {
      const getTs = (o: LiveWorkspaceOutput) =>
        sortMode === 'created' ? o.createdAtMs || o.mtimeMs || 0 : o.mtimeMs || o.createdAtMs || 0;
      const sorted = list.slice().sort((a, b) => getTs(b) - getTs(a));
      const map = new Map<string, { order: number; group: BoardGroup }>();
      for (const item of sorted) {
        const b = timeBucket(getTs(item), todayStart, yesterdayStart, isZh);
        let entry = map.get(b.id);
        if (!entry) {
          entry = { order: b.order, group: { id: b.id, label: b.label, color: b.color, items: [] } };
          map.set(b.id, entry);
        }
        entry.group.items.push(item);
      }
      const gs = Array.from(map.values())
        .sort((a, b) => a.order - b.order)
        .map((x) => x.group);
      return { groups: gs, orderedFlat: gs.flatMap((g) => g.items) };
    }

    if (sortMode === 'user') {
      const sorted = list
        .slice()
        .sort((a, b) => (b.mtimeMs || b.createdAtMs || 0) - (a.mtimeMs || a.createdAtMs || 0));
      const map = new Map<string, BoardGroup>();
      for (const item of sorted) {
        const uid = item.ownerUserId || item.ownerDisplayName || '__unknown__';
        const label = item.ownerDisplayName || (isZh ? '未标注 Agent' : 'Agent');
        const color = item.ownerColor || '#1868c4';
        let g = map.get(uid);
        if (!g) {
          g = { id: uid, label, color, items: [] };
          map.set(uid, g);
        }
        g.items.push(item);
      }
      const gs = Array.from(map.values());
      return { groups: gs, orderedFlat: gs.flatMap((g) => g.items) };
    }

    // sortMode === 'type'
    const sorted = list
      .slice()
      .sort((a, b) => (b.createdAtMs || b.mtimeMs || 0) - (a.createdAtMs || a.mtimeMs || 0));
    const map = new Map<DeliverableKind, { order: number; group: BoardGroup }>();
    for (const item of sorted) {
      const kind = classifyDeliverableKind(item.name);
      const meta = deliverableKindMeta(kind, isZh);
      let entry = map.get(kind);
      if (!entry) {
        entry = {
          order: meta.order,
          group: { id: kind, label: meta.label, color: meta.color, items: [] },
        };
        map.set(kind, entry);
      }
      entry.group.items.push(item);
    }
    const gs = Array.from(map.values())
      .sort((a, b) => a.order - b.order)
      .map((x) => x.group);
    return { groups: gs, orderedFlat: gs.flatMap((g) => g.items) };
  }, [outputs, sortMode, isZh]);

  // Lazily load concise text previews for doc/data deliverables
  useEffect(() => {
    let cancelled = false;
    const targets = orderedFlat
      .filter((item) => {
        const kind = classifyDeliverableKind(item.name);
        const ext = extOfName(item.name);
        const isBinaryOffice =
          ext === '.pdf' ||
          ext === '.docx' ||
          ext === '.doc' ||
          ext === '.pptx' ||
          ext === '.ppt' ||
          ext === '.odt' ||
          ext === '.xlsx' ||
          ext === '.xls' ||
          ext === '.ods';
        return !isBinaryOffice && (kind === 'doc' || kind === 'data');
      })
      .slice(0, 24);

    const immediate: Record<string, string> = {};
    const toFetch: LiveWorkspaceOutput[] = [];
    for (const item of targets) {
      const rel = normalizeWorkspaceRel(item.path);
      const cached = SNIPPET_CACHE.get(rel);
      if (cached !== undefined) {
        immediate[rel] = cached;
      } else {
        toFetch.push(item);
      }
    }
    if (Object.keys(immediate).length > 0) {
      setSnippets((prev) => ({ ...prev, ...immediate }));
    }
    if (toFetch.length === 0) return;

    let idx = 0;
    const worker = async () => {
      while (!cancelled && idx < toFetch.length) {
        const cur = toFetch[idx++];
        const rel = normalizeWorkspaceRel(cur.path);
        try {
          const res = await fetch(`/api/space/text?path=${encodeURIComponent(rel)}`);
          if (!res.ok || cancelled) continue;
          const body = (await res.json().catch(() => null)) as { ok?: boolean; content?: string } | null;
          const text = body?.ok && typeof body.content === 'string' ? body.content.slice(0, 360) : '';
          SNIPPET_CACHE.set(rel, text);
          if (!cancelled && text) {
            setSnippets((prev) => ({ ...prev, [rel]: text }));
          }
        } catch {
          // Non-fatal
        }
      }
    };
    const workers = Array.from({ length: Math.min(4, toFetch.length) }, () => worker());
    void Promise.all(workers);
    return () => {
      cancelled = true;
    };
  }, [orderedFlat]);

  const handleCopyPath = (rel: string) => {
    void navigator.clipboard?.writeText(toDisplayPath(rel)).then(() => {
      setCopiedRel(rel);
      window.setTimeout(() => {
        setCopiedRel((cur) => (cur === rel ? null : cur));
      }, 1200);
    });
  };

  if (groups.length === 0) {
    return (
      <div className="hi0-outboard-scroll">
        <div className="hi0-outboard-empty">
          <div className="hi0-outboard-empty__icon" aria-hidden="true">
            <Layers size={20} strokeWidth={1.6} />
          </div>
          <div className="hi0-outboard-empty__title">{emptyTitle}</div>
          {onOpenHostFileManager ? (
            <button
              type="button"
              className="hi0-outboard-os-btn"
              onClick={onOpenHostFileManager}
            >
              <FolderOpen size={13} aria-hidden="true" />
              <span>{hostOsLabels.open}</span>
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="hi0-outboard-scroll">
      <div className="hi0-outboard-inner">
        {groups.map((group) => (
          <section key={group.id} className="hi0-outboard-group" aria-label={group.label}>
            <div className="hi0-outboard-group__head">
              <span
                className="hi0-outboard-group__dot"
                style={{ backgroundColor: group.color }}
                aria-hidden="true"
              />
              <span>{group.label}</span>
              <span className="hi0-outboard-group__count">{group.items.length}</span>
            </div>

            <div className="hi0-outboard-grid">
              {group.items.map((item) => {
                const rel = normalizeWorkspaceRel(item.path);
                const kind = classifyDeliverableKind(item.name);
                const ext = extOfName(item.name).replace(/^\./, '').toUpperCase();
                const displayTitle = item.title?.trim() || item.name;
                const ts =
                  sortMode === 'created'
                    ? item.createdAtMs || item.mtimeMs
                    : item.mtimeMs || item.createdAtMs || 0;
                const snippet = snippets[rel];
                const isCopied = copiedRel === rel;
                const pillTone =
                  kind === 'web'
                    ? 'web'
                    : ext === 'PDF'
                      ? 'pdf'
                      : kind === 'data'
                        ? 'data'
                        : 'neutral';
                const pillText =
                  kind === 'web'
                    ? isZh
                      ? '网页'
                      : 'Web'
                    : kind === 'image'
                      ? ext || (isZh ? '图片' : 'IMG')
                      : ext || (isZh ? '文档' : 'DOC');

                return (
                  <div
                    key={rel}
                    role="button"
                    tabIndex={0}
                    className="hi0-outboard-card"
                    title={`${displayTitle} (${item.name})`}
                    onClick={() => onOpenOutput(item, orderedFlat)}
                    onKeyDown={(ev) => {
                      if (ev.target !== ev.currentTarget) return;
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        onOpenOutput(item, orderedFlat);
                      }
                    }}
                  >
                    {/* Hover Micro-Actions */}
                    <div
                      className="hi0-outboard-card__actions"
                      data-copied={isCopied}
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="hi0-outboard-act-btn"
                        data-copied={isCopied}
                        title={isCopied ? (isZh ? '已复制路径' : 'Copied') : isZh ? '复制路径' : 'Copy path'}
                        aria-label={isZh ? '复制路径' : 'Copy path'}
                        onClick={() => handleCopyPath(rel)}
                      >
                        {isCopied ? (
                          <Check size={12.5} aria-hidden="true" />
                        ) : (
                          <Copy size={12.5} aria-hidden="true" />
                        )}
                      </button>
                      {onOpenHostFileManager ? (
                        <button
                          type="button"
                          className="hi0-outboard-act-btn"
                          title={hostOsLabels.reveal}
                          aria-label={hostOsLabels.reveal}
                          onClick={() => void openInFinder(rel)}
                        >
                          <FolderOpen size={12.5} aria-hidden="true" />
                        </button>
                      ) : null}
                      {onRemoveOutput ? (
                        <button
                          type="button"
                          className="hi0-outboard-act-btn"
                          title={isZh ? '从产出库移除' : 'Remove from Outputs'}
                          aria-label={isZh ? '从产出库移除' : 'Remove from Outputs'}
                          onClick={() => onRemoveOutput(item)}
                        >
                          <X size={12.5} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>

                    {/* Visual Stage */}
                    {kind === 'image' ? (
                      <div className="hi0-outboard-stage hi0-outboard-stage--image">
                        <img
                          src={buildThumbUrl(item)}
                          alt={displayTitle}
                          className="hi0-outboard-img"
                          loading="lazy"
                          decoding="async"
                          draggable={false}
                        />
                      </div>
                    ) : kind === 'web' ? (
                      <div className="hi0-outboard-stage">
                        <div className="hi0-outboard-web">
                          <div className="hi0-outboard-web__bar" aria-hidden="true">
                            <span className="hi0-outboard-web__dot" />
                            <span className="hi0-outboard-web__dot" />
                            <span className="hi0-outboard-web__dot" />
                          </div>
                          <div className="hi0-outboard-web__body">
                            <Globe size={22} strokeWidth={1.6} aria-hidden="true" />
                            <span className="hi0-outboard-web__hint">{item.name}</span>
                          </div>
                        </div>
                        <span className="hi0-outboard-type-pill" data-tone={pillTone}>
                          {pillText}
                        </span>
                      </div>
                    ) : (
                      <div className="hi0-outboard-stage">
                        <div className="hi0-outboard-paper">
                          {snippet ? (
                            snippet
                              .split(/\r?\n/)
                              .map((l) => l.trim())
                              .filter(Boolean)
                              .slice(0, 5)
                              .map((line, i) => (
                                <span
                                  key={i}
                                  className={`hi0-outboard-paper__line ${
                                    kind === 'data' ? 'hi0-outboard-paper__line--mono' : ''
                                  }`}
                                >
                                  {line}
                                </span>
                              ))
                          ) : (
                            <div className="hi0-outboard-paper__placeholder">
                              {kind === 'data' ? (
                                <FileSpreadsheet size={22} strokeWidth={1.5} aria-hidden="true" />
                              ) : kind === 'doc' ? (
                                <FileText size={22} strokeWidth={1.5} aria-hidden="true" />
                              ) : (
                                <File size={22} strokeWidth={1.5} aria-hidden="true" />
                              )}
                            </div>
                          )}
                        </div>
                        <span className="hi0-outboard-type-pill" data-tone={pillTone}>
                          {pillText}
                        </span>
                      </div>
                    )}

                    {/* Human-Readable Title + Owner / Time Footer */}
                    <div className="hi0-outboard-body">
                      <div className="hi0-outboard-title">{displayTitle}</div>
                      <div className="hi0-outboard-meta">
                        <span className="hi0-outboard-owner">
                          {item.ownerColor ? (
                            <span
                              className="hi0-outboard-group__dot"
                              style={{ backgroundColor: item.ownerColor }}
                              aria-hidden="true"
                            />
                          ) : null}
                          <span>{item.ownerDisplayName || item.name}</span>
                        </span>
                        <span className="hi0-outboard-time">
                          {formatCompactTime(ts, locale)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
