import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react';
import {
  Check,
  Copy,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  Globe,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { openInFinder } from '../chat/space-types';
import { useI18n } from '../i18n';
import {
  ACTIVITY_IMAGE_EXTS,
  extOfName,
  formatByteSize,
  normalizeWorkspaceRel,
} from '../native-apps/activity-helpers';
import { AUDIO_EXTS, classifyWorkspaceFile, VIDEO_EXTS } from '../native-apps/file-types';
import './space-files-canvas.css';

export interface SpaceCanvasNode {
  /** Workspace-relative path (e.g. `out/chart.png`, `host/repo/src`, `downloads`) */
  path: string;
  name: string;
  isDirectory: boolean;
  size: number;
  mtimeMs: number;
  clusterId?: string;
  clusterLabel?: string;
  clusterColor?: string;
  ownerDisplayName?: string;
  ownerColor?: string;
}

export interface SpaceFilesCanvasProps {
  /** Unique key representing the current scope/folder — triggers top-anchored readable framing */
  viewKey: string;
  nodes: readonly SpaceCanvasNode[];
  loading?: boolean;
  /** Extra top padding when floating breadcrumb bar is visible */
  topInset?: number;
  emptyLabel?: string;
  onOpenFolder: (relPath: string) => void;
  onOpenFile: (node: SpaceCanvasNode) => void;
  onOpenInFinder?: () => void;
}

type NodeKind =
  | 'folder'
  | 'image'
  | 'pdf'
  | 'html'
  | 'markdown'
  | 'data'
  | 'code'
  | 'video'
  | 'audio'
  | 'archive'
  | 'file';

interface PlacedNode {
  node: SpaceCanvasNode;
  kind: NodeKind;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PlacedCluster {
  id: string;
  label: string;
  color: string;
  count: number;
  x: number;
  y: number;
}

const MIN_ZOOM = 0.35;
const READABLE_MIN_ZOOM = 0.78;
const MAX_ZOOM = 2.2;
const CARD_W = 224;
const HOVER_SPRING = { type: 'spring' as const, stiffness: 440, damping: 32, mass: 0.72 };
const CARD_SPRING = { type: 'spring' as const, stiffness: 360, damping: 32, mass: 0.85 };

// Module-level snippet cache so revisiting folders is instant
const SNIPPET_CACHE = new Map<string, string>();

function classifyNodeKind(node: SpaceCanvasNode): NodeKind {
  if (node.isDirectory) return 'folder';
  const ext = extOfName(node.name);
  if (ACTIVITY_IMAGE_EXTS.has(ext)) return 'image';
  if (ext === '.pdf') return 'pdf';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (ext === '.md' || ext === '.markdown' || ext === '.txt') return 'markdown';
  if (ext === '.csv' || ext === '.tsv') return 'data';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  const cls = classifyWorkspaceFile(node.name);
  if (cls.kind === 'archive') return 'archive';
  if (cls.isCode) return 'code';
  return 'file';
}

function cardHeight(kind: NodeKind): number {
  if (kind === 'folder') return 112;
  if (kind === 'image') return 196;
  if (kind === 'markdown' || kind === 'code' || kind === 'data') return 168;
  if (kind === 'pdf' || kind === 'html') return 154;
  return 134;
}

function layoutNodes(nodes: readonly SpaceCanvasNode[]): {
  placed: PlacedNode[];
  clusters: PlacedCluster[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
} {
  if (nodes.length === 0) {
    return { placed: [], clusters: [], bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 } };
  }

  const hasExplicitClusters = nodes.some((n) => Boolean(n.clusterId));
  const groups: Array<{ id: string; label: string; color: string; items: SpaceCanvasNode[] }> = [];

  if (hasExplicitClusters) {
    const byId = new Map<
      string,
      { id: string; label: string; color: string; items: SpaceCanvasNode[] }
    >();
    for (const n of nodes) {
      const cid = n.clusterId || 'default';
      let g = byId.get(cid);
      if (!g) {
        g = {
          id: cid,
          label: n.clusterLabel || cid,
          color: n.clusterColor || '#1868c4',
          items: [],
        };
        byId.set(cid, g);
        groups.push(g);
      }
      g.items.push(n);
    }
  } else {
    const dirs = nodes.filter((n) => n.isDirectory);
    const files = nodes.filter((n) => !n.isDirectory);
    if (dirs.length > 0) {
      groups.push({ id: '__folders__', label: '', color: '#1868c4', items: dirs });
    }
    if (files.length > 0) {
      groups.push({ id: '__files__', label: '', color: '#525866', items: files });
    }
  }

  const placed: PlacedNode[] = [];
  const clusters: PlacedCluster[] = [];
  const GAP_X = 18;
  const GAP_Y = 18;
  const GROUP_GAP_Y = 36;
  const COLS = 4;

  let cursorY = 24;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const group of groups) {
    const count = group.items.length;
    const cols = Math.min(COLS, Math.max(1, count));

    if (group.label) {
      clusters.push({
        id: group.id,
        label: group.label,
        color: group.color,
        count,
        x: 24,
        y: cursorY,
      });
      minX = Math.min(minX, 24);
      minY = Math.min(minY, cursorY);
      cursorY += 26;
    }

    // Strict left-to-right row order so newest item is ALWAYS top-left (#1)
    let rowY = cursorY;
    for (let start = 0; start < count; start += cols) {
      const slice = group.items.slice(start, start + cols);
      let rowMaxH = 0;
      for (let c = 0; c < slice.length; c++) {
        const node = slice[c];
        const kind = classifyNodeKind(node);
        const h = cardHeight(kind);
        const x = 24 + c * (CARD_W + GAP_X);
        const y = rowY;
        placed.push({ node, kind, x, y, w: CARD_W, h });
        rowMaxH = Math.max(rowMaxH, h);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + CARD_W);
        maxY = Math.max(maxY, y + h);
      }
      rowY += rowMaxH + GAP_Y;
    }

    cursorY = rowY + GROUP_GAP_Y - GAP_Y;
  }

  return {
    placed,
    clusters,
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
    },
  };
}

function buildThumbUrl(node: SpaceCanvasNode): string {
  const rel = normalizeWorkspaceRel(node.path);
  const ext = extOfName(node.name);
  const qs = node.mtimeMs ? `&t=${Math.round(node.mtimeMs)}` : '';
  if (ext === '.svg') {
    return `/api/space/file?path=${encodeURIComponent(rel)}${qs}`;
  }
  return `/api/space/thumb?path=${encodeURIComponent(rel)}&w=520${qs}`;
}

function toDisplayPath(rel: string): string {
  const clean = normalizeWorkspaceRel(rel);
  if (clean.startsWith('host/') || clean.startsWith('projects/')) {
    return `/${clean}`;
  }
  return `/workspace/${clean}`;
}

function formatShortDate(ms: number, locale: string): string {
  if (!ms || !Number.isFinite(ms)) return '';
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

export function SpaceFilesCanvas({
  viewKey,
  nodes,
  loading = false,
  topInset = 0,
  emptyLabel,
  onOpenFolder,
  onOpenFile,
  onOpenInFinder,
}: SpaceFilesCanvasProps) {
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const reducedMotion = useReducedMotion() ?? false;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const panX = useMotionValue(0);
  const panY = useMotionValue(0);
  const zoom = useMotionValue(1);
  const [zoomPct, setZoomPct] = useState(100);
  const [dragging, setDragging] = useState(false);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [isOverviewMode, setIsOverviewMode] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  const [snippets, setSnippets] = useState<Record<string, string>>({});

  const { placed, clusters, bounds } = useMemo(() => layoutNodes(nodes), [nodes]);

  /**
   * Default readable framing: fits horizontally at comfortable 78%-100% scale
   * anchored to the top so newest files are immediately crisp and legible.
   */
  const computeReadableTransform = useCallback(() => {
    const el = containerRef.current;
    if (!el || placed.length === 0) {
      return { x: 0, y: 0, s: 1 };
    }
    const vw = el.clientWidth || 880;
    const vh = el.clientHeight || 540;
    const contentW = Math.max(1, bounds.maxX - bounds.minX);
    const contentH = Math.max(1, bounds.maxY - bounds.minY);
    const padX = 32;
    const padTop = 24 + topInset;
    const padBottom = 56;
    const availW = Math.max(240, vw - padX * 2);
    const availH = Math.max(200, vh - padTop - padBottom);
    const s = Math.max(READABLE_MIN_ZOOM, Math.min(1, availW / contentW));
    const cx = bounds.minX + contentW / 2;
    const x = Math.round(vw / 2 - cx * s);
    // Gently center vertically when there is only 1-2 short rows; otherwise anchor cleanly to top
    const scaledH = contentH * s;
    const extraY = scaledH < availH ? Math.min(44, Math.round((availH - scaledH) * 0.25)) : 0;
    const y = Math.round(padTop + extraY - bounds.minY * s);
    return { x, y, s };
  }, [bounds, placed.length, topInset]);

  /** Bird's-eye overview framing: fits every card on the board into the viewport */
  const computeOverviewTransform = useCallback(() => {
    const el = containerRef.current;
    if (!el || placed.length === 0) {
      return { x: 0, y: 0, s: 1 };
    }
    const vw = el.clientWidth || 880;
    const vh = el.clientHeight || 540;
    const contentW = Math.max(1, bounds.maxX - bounds.minX);
    const contentH = Math.max(1, bounds.maxY - bounds.minY);
    const padX = 40;
    const padTop = 30 + topInset;
    const padBottom = 60;
    const availW = Math.max(200, vw - padX * 2);
    const availH = Math.max(200, vh - padTop - padBottom);
    const s = Math.max(MIN_ZOOM, Math.min(1, availW / contentW, availH / contentH));
    const cx = bounds.minX + contentW / 2;
    const cy = bounds.minY + contentH / 2;
    const x = Math.round(vw / 2 - cx * s);
    const y = Math.round(padTop + availH / 2 - cy * s);
    return { x, y, s };
  }, [bounds, placed.length, topInset]);

  const applyTransform = useCallback(
    (target: { x: number; y: number; s: number }, instant = false) => {
      setZoomPct(Math.round(target.s * 100));
      if (instant || reducedMotion) {
        panX.set(target.x);
        panY.set(target.y);
        zoom.set(target.s);
      } else {
        const spring = { type: 'spring' as const, stiffness: 320, damping: 32, mass: 0.8 };
        animate(panX, target.x, spring);
        animate(panY, target.y, spring);
        animate(zoom, target.s, spring);
      }
    },
    [panX, panY, zoom, reducedMotion],
  );

  const resetReadableView = useCallback(
    (instant = false) => {
      setIsOverviewMode(false);
      applyTransform(computeReadableTransform(), instant);
    },
    [applyTransform, computeReadableTransform],
  );

  const fitOverview = useCallback(
    (instant = false) => {
      setIsOverviewMode(true);
      applyTransform(computeOverviewTransform(), instant);
    },
    [applyTransform, computeOverviewTransform],
  );

  // Auto-frame at readable top-anchored scale when switching scope / folder / filter
  const lastFitKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${viewKey}::${placed.length > 0 ? 'ready' : 'empty'}`;
    if (key === lastFitKeyRef.current) return;
    lastFitKeyRef.current = key;
    const raf = window.requestAnimationFrame(() => resetReadableView(true));
    return () => window.cancelAnimationFrame(raf);
  }, [viewKey, placed.length, resetReadableView]);

  // Lazily fetch crisp text snippets for markdown/code/csv cards (capped concurrency, cached)
  useEffect(() => {
    let cancelled = false;
    const textTargets = placed
      .filter((p) => p.kind === 'markdown' || p.kind === 'code' || p.kind === 'data')
      .slice(0, 24);

    const immediate: Record<string, string> = {};
    const toFetch: PlacedNode[] = [];
    for (const item of textTargets) {
      const rel = normalizeWorkspaceRel(item.node.path);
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
    const runWorker = async () => {
      while (!cancelled && idx < toFetch.length) {
        const current = toFetch[idx++];
        const rel = normalizeWorkspaceRel(current.node.path);
        try {
          const res = await fetch(`/api/space/text?path=${encodeURIComponent(rel)}`);
          if (!res.ok || cancelled) continue;
          const body = (await res.json().catch(() => null)) as { ok?: boolean; content?: string } | null;
          const text = body?.ok && typeof body.content === 'string' ? body.content.slice(0, 420) : '';
          SNIPPET_CACHE.set(rel, text);
          if (!cancelled && text) {
            setSnippets((prev) => ({ ...prev, [rel]: text }));
          }
        } catch {
          // Non-fatal
        }
      }
    };

    const workers = Array.from({ length: Math.min(4, toFetch.length) }, () => runWorker());
    void Promise.all(workers);
    return () => {
      cancelled = true;
    };
  }, [placed]);

  const zoomAtPoint = useCallback(
    (nextScale: number, clientX: number, clientY: number) => {
      const el = containerRef.current;
      if (!el) return;
      const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextScale));
      const prevScale = zoom.get();
      if (Math.abs(clamped - prevScale) < 0.001) return;
      const rect = el.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const ratio = clamped / prevScale;
      panX.set(px - (px - panX.get()) * ratio);
      panY.set(py - (py - panY.get()) * ratio);
      zoom.set(clamped);
      setZoomPct(Math.round(clamped * 100));
      setIsOverviewMode(false);
    },
    [panX, panY, zoom],
  );

  const stepZoom = useCallback(
    (factor: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      zoomAtPoint(zoom.get() * factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
    },
    [zoom, zoomAtPoint],
  );

  const onPointerDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return;
    if (
      (ev.target as HTMLElement).closest(
        '.hi0-sfc-hud, .hi0-sfc-crumbs-float, .hi0-sfc-empty, .hi0-sfc-card__actions',
      )
    ) {
      return;
    }
    dragRef.current = {
      active: true,
      moved: false,
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      originX: panX.get(),
      originY: panY.get(),
    };
  };

  const onPointerMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active) return;
    const dx = ev.clientX - d.startX;
    const dy = ev.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 6) {
      d.moved = true;
      setDragging(true);
      try {
        ev.currentTarget.setPointerCapture(d.pointerId);
      } catch {
        // Ignore
      }
    }
    if (d.moved) {
      panX.set(d.originX + dx);
      panY.set(d.originY + dy);
    }
  };

  const onPointerUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active) return;
    const wasDragging = d.moved;
    d.active = false;
    setDragging(false);
    if (wasDragging) {
      try {
        ev.currentTarget.releasePointerCapture(d.pointerId);
      } catch {
        // Ignore
      }
      window.setTimeout(() => {
        dragRef.current.moved = false;
      }, 0);
    }
  };

  const onWheel = (ev: ReactWheelEvent<HTMLDivElement>) => {
    ev.preventDefault();
    if (ev.ctrlKey || ev.metaKey) {
      const factor = Math.exp(-ev.deltaY * 0.008);
      zoomAtPoint(zoom.get() * factor, ev.clientX, ev.clientY);
    } else {
      panX.set(panX.get() - ev.deltaX);
      panY.set(panY.get() - ev.deltaY);
    }
  };

  const handleCardOpen = (entry: PlacedNode) => {
    if (dragRef.current.moved) return;
    if (entry.node.isDirectory) {
      onOpenFolder(normalizeWorkspaceRel(entry.node.path));
    } else {
      onOpenFile(entry.node);
    }
  };

  const handleCopyPath = (rel: string) => {
    const display = toDisplayPath(rel);
    void navigator.clipboard?.writeText(display).then(() => {
      setCopiedPath(rel);
      window.setTimeout(() => {
        setCopiedPath((cur) => (cur === rel ? null : cur));
      }, 1200);
    });
  };

  const renderHoverActions = (rel: string, isDir: boolean) => {
    const isCopied = copiedPath === rel;
    return (
      <div
        className="hi0-sfc-card__actions"
        data-copied={isCopied}
        onPointerDown={(ev) => ev.stopPropagation()}
        onClick={(ev) => ev.stopPropagation()}
      >
        <button
          type="button"
          className="hi0-sfc-act-btn"
          data-copied={isCopied}
          title={isCopied ? (isZh ? '已复制路径' : 'Copied') : isZh ? '复制路径' : 'Copy path'}
          aria-label={isZh ? '复制路径' : 'Copy path'}
          onClick={() => handleCopyPath(rel)}
        >
          {isCopied ? <Check size={12.5} aria-hidden="true" /> : <Copy size={12.5} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="hi0-sfc-act-btn"
          title={isDir ? (isZh ? '在 Finder 打开' : 'Open in Finder') : isZh ? '在 Finder 显示' : 'Reveal in Finder'}
          aria-label={isDir ? (isZh ? '在 Finder 打开' : 'Open in Finder') : isZh ? '在 Finder 显示' : 'Reveal in Finder'}
          onClick={() => void openInFinder(rel)}
        >
          <FolderOpen size={12.5} aria-hidden="true" />
        </button>
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className="hi0-sfc-root"
      data-dragging={dragging}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      onDoubleClick={(ev) => {
        if (ev.target !== ev.currentTarget) return;
        if (isOverviewMode) resetReadableView(false);
        else fitOverview(false);
      }}
    >
      {placed.length > 0 ? (
        <motion.div className="hi0-sfc-world" style={{ x: panX, y: panY, scale: zoom }}>
          {clusters.map((cluster) => (
            <div
              key={cluster.id}
              className="hi0-sfc-cluster"
              style={{ transform: `translate3d(${cluster.x}px, ${cluster.y}px, 0)` }}
            >
              <span
                className="hi0-sfc-cluster__dot"
                style={{ backgroundColor: cluster.color }}
                aria-hidden="true"
              />
              <span>{cluster.label}</span>
              <span className="hi0-sfc-cluster__count">{cluster.count}</span>
            </div>
          ))}

          {placed.map((entry) => {
            const rel = normalizeWorkspaceRel(entry.node.path);
            const ext = extOfName(entry.node.name).replace(/^\./, '').toUpperCase();
            const snippet = snippets[rel];

            const sharedCardHandlers = {
              role: 'button' as const,
              tabIndex: 0,
              onClick: () => handleCardOpen(entry),
              onKeyDown: (ev: React.KeyboardEvent) => {
                if (ev.target !== ev.currentTarget) return;
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault();
                  handleCardOpen(entry);
                }
              },
            };

            if (entry.kind === 'folder') {
              return (
                <motion.div
                  key={rel}
                  className="hi0-sfc-card hi0-sfc-card--folder"
                  style={{ left: entry.x, top: entry.y, width: entry.w, height: entry.h }}
                  initial={false}
                  whileHover={reducedMotion ? undefined : { scale: 1.02, y: -2, transition: HOVER_SPRING }}
                  whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                  transition={CARD_SPRING}
                  {...sharedCardHandlers}
                >
                  {renderHoverActions(rel, true)}
                  <div className="hi0-sfc-folder-tab" aria-hidden="true" />
                  <div className="hi0-sfc-folder-body">
                    <div className="hi0-sfc-folder-top">
                      <Folder size={20} strokeWidth={1.7} aria-hidden="true" />
                    </div>
                    <div>
                      <div className="hi0-sfc-folder-name" title={entry.node.name}>
                        {entry.node.name}
                      </div>
                      <div className="hi0-sfc-folder-meta">
                        {formatShortDate(entry.node.mtimeMs, locale) || (isZh ? '文件夹' : 'Folder')}
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            }

            if (entry.kind === 'image') {
              return (
                <motion.div
                  key={rel}
                  className="hi0-sfc-card hi0-sfc-card--image"
                  style={{ left: entry.x, top: entry.y, width: entry.w, height: entry.h }}
                  initial={false}
                  whileHover={reducedMotion ? undefined : { scale: 1.02, y: -2, transition: HOVER_SPRING }}
                  whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                  transition={CARD_SPRING}
                  {...sharedCardHandlers}
                >
                  {renderHoverActions(rel, false)}
                  <div className="hi0-sfc-img-frame">
                    <img
                      src={buildThumbUrl(entry.node)}
                      alt={entry.node.name}
                      className="hi0-sfc-img"
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                    />
                  </div>
                  <div className="hi0-sfc-img-caption">
                    <span className="hi0-sfc-img-name" title={entry.node.name}>
                      {entry.node.ownerColor ? (
                        <span
                          className="hi0-sfc-cluster__dot"
                          style={{ backgroundColor: entry.node.ownerColor }}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span>{entry.node.name}</span>
                    </span>
                    {entry.node.size > 0 ? (
                      <span className="hi0-sfc-img-size">{formatByteSize(entry.node.size)}</span>
                    ) : null}
                  </div>
                </motion.div>
              );
            }

            const badgeTone =
              entry.kind === 'pdf'
                ? 'pdf'
                : entry.kind === 'html'
                  ? 'html'
                  : entry.kind === 'data'
                    ? 'data'
                    : entry.kind === 'code'
                      ? 'code'
                      : 'neutral';

            return (
              <motion.div
                key={rel}
                className="hi0-sfc-card hi0-sfc-card--doc"
                style={{ left: entry.x, top: entry.y, width: entry.w, height: entry.h }}
                initial={false}
                whileHover={reducedMotion ? undefined : { scale: 1.02, y: -2, transition: HOVER_SPRING }}
                whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                transition={CARD_SPRING}
                {...sharedCardHandlers}
              >
                {renderHoverActions(rel, false)}
                <div className="hi0-sfc-doc-top">
                  <span className="hi0-sfc-badge" data-tone={badgeTone}>
                    {ext || 'FILE'}
                  </span>
                  {entry.kind === 'data' ? (
                    <FileSpreadsheet size={13.5} style={{ opacity: 0.55 }} aria-hidden="true" />
                  ) : entry.kind === 'code' ? (
                    <FileCode2 size={13.5} style={{ opacity: 0.55 }} aria-hidden="true" />
                  ) : entry.kind === 'html' ? (
                    <Globe size={13.5} style={{ opacity: 0.55 }} aria-hidden="true" />
                  ) : entry.kind === 'video' ? (
                    <FileVideo size={13.5} style={{ opacity: 0.55 }} aria-hidden="true" />
                  ) : entry.kind === 'audio' ? (
                    <FileAudio size={13.5} style={{ opacity: 0.55 }} aria-hidden="true" />
                  ) : entry.kind === 'archive' ? (
                    <FileArchive size={13.5} style={{ opacity: 0.55 }} aria-hidden="true" />
                  ) : entry.kind === 'markdown' || entry.kind === 'pdf' ? (
                    <FileText size={13.5} style={{ opacity: 0.55 }} aria-hidden="true" />
                  ) : (
                    <File size={13.5} style={{ opacity: 0.55 }} aria-hidden="true" />
                  )}
                </div>

                <div className="hi0-sfc-doc-title" title={entry.node.name}>
                  {entry.node.name}
                </div>

                <div
                  className={`hi0-sfc-doc-lines ${
                    entry.kind === 'code' || entry.kind === 'data' ? 'hi0-sfc-doc-lines--mono' : ''
                  }`}
                >
                  {snippet ? (
                    snippet
                      .split(/\r?\n/)
                      .map((l) => l.trim())
                      .filter(Boolean)
                      .slice(0, 4)
                      .map((line, i) => (
                        <span key={i} className="hi0-sfc-doc-line">
                          {line}
                        </span>
                      ))
                  ) : (
                    <span className="hi0-sfc-doc-line" style={{ opacity: 0.65 }}>
                      {rel}
                    </span>
                  )}
                </div>

                <div className="hi0-sfc-doc-foot">
                  <span className="hi0-sfc-doc-owner">
                    {entry.node.ownerColor ? (
                      <span
                        className="hi0-sfc-cluster__dot"
                        style={{ backgroundColor: entry.node.ownerColor }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>
                      {entry.node.ownerDisplayName ||
                        formatShortDate(entry.node.mtimeMs, locale) ||
                        ext ||
                        'File'}
                    </span>
                  </span>
                  {entry.node.size > 0 ? <span>{formatByteSize(entry.node.size)}</span> : null}
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      ) : (
        <div className="hi0-sfc-empty">
          <span>
            {loading
              ? isZh
                ? '正在读取…'
                : 'Loading…'
              : emptyLabel || (isZh ? '此空间暂无文件' : 'No files here yet')}
          </span>
          {onOpenInFinder && !loading ? (
            <button type="button" className="hi0-files-finder-btn" onClick={onOpenInFinder}>
              <FolderOpen size={13} aria-hidden="true" />
              <span>{isZh ? '在 Finder 打开' : 'Open in Finder'}</span>
            </button>
          ) : null}
        </div>
      )}

      {/* Bottom-Right Minimal Zoom HUD */}
      {placed.length > 0 ? (
        <div className="hi0-sfc-hud" onClick={(ev) => ev.stopPropagation()}>
          <span className="hi0-sfc-hud__count">
            {isZh ? `${placed.length} 项` : `${placed.length}`}
          </span>
          <span className="hi0-sfc-hud__sep" aria-hidden="true" />
          <button
            type="button"
            className="hi0-sfc-hud__btn"
            aria-label={isZh ? '缩小' : 'Zoom out'}
            onClick={() => stepZoom(0.84)}
          >
            <Minus size={11.5} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hi0-sfc-hud__btn"
            title={isZh ? '恢复可读视图' : 'Reset readable view'}
            onClick={() => resetReadableView(false)}
          >
            {zoomPct}%
          </button>
          <button
            type="button"
            className="hi0-sfc-hud__btn"
            aria-label={isZh ? '放大' : 'Zoom in'}
            onClick={() => stepZoom(1.18)}
          >
            <Plus size={11.5} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hi0-sfc-hud__btn"
            title={isOverviewMode ? (isZh ? '恢复可读视图' : 'Readable view') : isZh ? '适配全览' : 'Fit all'}
            aria-label={isZh ? '适配全览' : 'Fit all'}
            onClick={() => (isOverviewMode ? resetReadableView(false) : fitOverview(false))}
          >
            {isOverviewMode ? (
              <RotateCcw size={11.5} aria-hidden="true" />
            ) : (
              <Maximize2 size={11} aria-hidden="true" />
            )}
          </button>
        </div>
      ) : null}
    </div>
  );
}
