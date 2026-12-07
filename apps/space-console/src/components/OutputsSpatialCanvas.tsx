import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  animate,
} from 'motion/react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Maximize2,
  RotateCcw,
  X,
} from 'lucide-react';
import type { LiveWorkspaceOutput } from '../AgentActivityDrawer';
import { openInFinder } from '../chat/space-types';
import { useI18n } from '../i18n';
import {
  ACTIVITY_IMAGE_EXTS,
  extOfName,
  formatByteSize,
  formatFullTimestamp,
  normalizeWorkspaceRel,
  parseDelimitedRows,
} from '../native-apps/activity-helpers';
import { renderHighlightedCode, renderMarkdownDocument } from '../native-apps/editor-render';
import { classifyWorkspaceFile } from '../native-apps/file-types';
import './outputs-spatial-canvas.css';

export interface OutputsSpatialCanvasProps {
  outputs: readonly LiveWorkspaceOutput[];
  onOpenOutput?: (path: string) => void;
  onOpenTraceReplay?: (traceId?: string) => void;
}

interface PlacedItem {
  item: LiveWorkspaceOutput;
  kind: 'image' | 'markdown' | 'data' | 'code' | 'html' | 'trace' | 'doc';
  x: number;
  y: number;
  w: number;
  h: number;
  rotate: number;
  clusterId: string;
}

interface PlacedCluster {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  count: number;
}

interface FocusOriginDelta {
  dx: number;
  dy: number;
  scale: number;
}

// Fast snappy spring matching reference motion spec (response 0.35s, damping ~0.86, zero camera overshoot)
const CAMERA_SPRING = { type: 'spring' as const, visualDuration: 0.35, bounce: 0 };
const CARD_SPRING = { type: 'spring' as const, stiffness: 320, damping: 29, mass: 0.85 };
const HOVER_SPRING = { type: 'spring' as const, stiffness: 420, damping: 26, mass: 0.7 };

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function classifyOutputKind(item: LiveWorkspaceOutput): PlacedItem['kind'] {
  const lower = item.name.toLowerCase();
  const ext = extOfName(item.name);
  if (lower.endsWith('.hi0-trace.html')) return 'trace';
  if (ACTIVITY_IMAGE_EXTS.has(ext)) return 'image';
  if (ext === '.md' || ext === '.markdown' || ext === '.txt') return 'markdown';
  if (ext === '.csv' || ext === '.tsv') return 'data';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (classifyWorkspaceFile(item.name).isCode) return 'code';
  return 'doc';
}

function buildFileUrl(item: LiveWorkspaceOutput, thumb = false): string {
  const rel = normalizeWorkspaceRel(item.path);
  const isSvg = /\.svg$/i.test(item.name);
  const endpoint = thumb && !isSvg ? '/api/space/thumb' : '/api/space/file';
  return `${endpoint}?path=${encodeURIComponent(rel)}&t=${Math.round(item.mtimeMs)}`;
}

/**
 * Extract up to 5 dominant, visually distinct palette swatches from an image via a tiny offscreen canvas.
 */
function extractImagePalette(img: HTMLImageElement): string[] {
  try {
    const canvas = document.createElement('canvas');
    const size = 28;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 180) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Quantize into 24-level RGB buckets
      const qr = Math.round(r / 28) * 28;
      const qg = Math.round(g / 28) * 28;
      const qb = Math.round(b / 28) * 28;
      const key = `${qr},${qg},${qb}`;
      const cur = buckets.get(key);
      if (cur) {
        cur.r += r;
        cur.g += g;
        cur.b += b;
        cur.count += 1;
      } else {
        buckets.set(key, { r, g, b, count: 1 });
      }
    }

    const sorted = Array.from(buckets.values())
      .map((b) => ({
        r: Math.round(b.r / b.count),
        g: Math.round(b.g / b.count),
        b: Math.round(b.b / b.count),
        count: b.count,
      }))
      .sort((a, b) => b.count - a.count);

    const chosen: Array<{ r: number; g: number; b: number }> = [];
    for (const c of sorted) {
      if (chosen.length >= 5) break;
      const tooClose = chosen.some(
        (p) => Math.hypot(p.r - c.r, p.g - c.g, p.b - c.b) < 52,
      );
      if (!tooClose) chosen.push(c);
    }

    const hex = (n: number) => n.toString(16).padStart(2, '0');
    return chosen.map((c) => `#${hex(c.r)}${hex(c.g)}${hex(c.b)}`.toUpperCase());
  } catch {
    return [];
  }
}

function parseChecklistLines(content: string): Array<{ text: string; checked: boolean }> | null {
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items: Array<{ text: string; checked: boolean }> = [];
  for (const line of lines) {
    const m = /^[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (m) {
      items.push({ checked: m[1].toLowerCase() === 'x', text: m[2] });
    }
  }
  return items.length >= 2 ? items : null;
}

export function OutputsSpatialCanvas({
  outputs,
  onOpenOutput,
  onOpenTraceReplay,
}: OutputsSpatialCanvasProps) {
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const reducedMotion = useReducedMotion() ?? false;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const paletteCacheRef = useRef(new Map<string, string[]>());

  // Compositor-only MotionValues for zero-re-render 60fps panning & camera zoom
  const panX = useMotionValue(24);
  const panY = useMotionValue(18);
  const zoom = useMotionValue(1);
  const savedCameraRef = useRef<{ x: number; y: number; zoom: number } | null>(null);

  const [dragging, setDragging] = useState(false);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [focusDelta, setFocusDelta] = useState<FocusOriginDelta>({ dx: 0, dy: 0, scale: 0.72 });
  const [palette, setPalette] = useState<string[]>([]);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [docContent, setDocContent] = useState<{ path: string; loading: boolean; text: string | null }>({
    path: '',
    loading: false,
    text: null,
  });
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  const [snippets, setSnippets] = useState<Record<string, string>>({});

  // Inertia drag state
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    vy: number;
    moved: boolean;
    rafId: number | null;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    originPanX: 0,
    originPanY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    vx: 0,
    vy: 0,
    moved: false,
    rafId: null,
  });

  // Auto-cluster outputs by Agent owner (or area) in an airy non-overlapping spatial grid
  const { clusters, placed } = useMemo(() => {
    const filesOnly = outputs.filter((o) => !o.isDirectory);
    const groups = new Map<string, { label: string; color: string; items: LiveWorkspaceOutput[] }>();
    for (const item of filesOnly) {
      const id = item.ownerUserId || item.area || 'workspace';
      const label =
        item.ownerDisplayName ||
        (item.area === 'downloads'
          ? isZh
            ? '下载文件'
            : 'Downloads'
          : isZh
            ? '交付产物'
            : 'Deliverables');
      const color = item.ownerColor || '#1868c4';
      const existing = groups.get(id);
      if (existing) existing.items.push(item);
      else groups.set(id, { label, color, items: [item] });
    }

    const clusterList: PlacedCluster[] = [];
    const placedList: PlacedItem[] = [];
    let cursorY = 18;
    const colGap = 20;
    const rowGap = 20;
    const cols = 3;

    // Sort clusters so rich visual clusters appear first above the fold
    const sortedGroups = Array.from(groups.entries()).sort(([, a], [, b]) => {
      const aImgs = a.items.filter((it) => classifyOutputKind(it) === 'image').length;
      const bImgs = b.items.filter((it) => classifyOutputKind(it) === 'image').length;
      if (bImgs !== aImgs) return bImgs - aImgs;
      return b.items.length - a.items.length;
    });

    for (const [id, group] of sortedGroups) {
      clusterList.push({
        id,
        label: group.label,
        color: group.color,
        x: 12,
        y: cursorY,
        count: group.items.length,
      });
      const baseTop = cursorY + 26;
      const colHeights = Array.from({ length: cols }, () => baseTop);

      // Put images and interactive checklists at the front of each cluster for instant visual clarity
      const orderedItems = [...group.items].sort((a, b) => {
        const rank = (k: PlacedItem['kind']) => (k === 'image' ? 0 : k === 'markdown' ? 1 : k === 'data' ? 2 : 3);
        return rank(classifyOutputKind(a)) - rank(classifyOutputKind(b));
      });

      for (let i = 0; i < orderedItems.length; i += 1) {
        const item = orderedItems[i];
        const kind = classifyOutputKind(item);
        const hSeed = hashString(item.path);
        const w = kind === 'image' ? 204 + (hSeed % 2) * 14 : kind === 'data' ? 210 : 198;
        const h = kind === 'image' ? 148 + ((hSeed >> 3) % 2) * 18 : kind === 'markdown' ? 164 : 150;
        // Place in shortest column for balanced organic moodboard rhythm
        let bestCol = 0;
        for (let c = 1; c < cols; c += 1) {
          if (colHeights[c] < colHeights[bestCol]) bestCol = c;
        }
        const jitterX = ((hSeed >> 6) % 9) - 4;
        const jitterY = ((hSeed >> 10) % 7) - 3;
        const rotate = (((hSeed >> 14) % 5) - 2) * 0.4;
        const x = 12 + bestCol * (216 + colGap) + jitterX;
        const y = colHeights[bestCol] + jitterY;
        placedList.push({ item, kind, x, y, w, h, rotate, clusterId: id });
        colHeights[bestCol] += h + rowGap;
      }

      cursorY = Math.max(...colHeights) + 26;
    }

    return { clusters: clusterList, placed: placedList };
  }, [outputs, isZh]);

  // Fetch tiny preview snippets for first 8 markdown/text cards so notes look rich on the canvas
  useEffect(() => {
    const textCards = placed
      .filter((p) => (p.kind === 'markdown' || p.kind === 'data' || p.kind === 'code') && !snippets[p.item.path])
      .slice(0, 8);
    if (textCards.length === 0) return;
    let cancelled = false;
    for (const card of textCards) {
      const rel = normalizeWorkspaceRel(card.item.path);
      void fetch(`/api/space/text?path=${encodeURIComponent(rel)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((body: { ok?: boolean; content?: string } | null) => {
          if (cancelled || !body?.ok || typeof body.content !== 'string') return;
          setSnippets((prev) =>
            prev[card.item.path] ? prev : { ...prev, [card.item.path]: body.content!.slice(0, 320) },
          );
        })
        .catch(() => null);
    }
    return () => {
      cancelled = true;
    };
  }, [placed, snippets]);

  const focusedPlaced = useMemo(
    () => (focusedPath ? placed.find((p) => p.item.path === focusedPath) ?? null : null),
    [placed, focusedPath],
  );

  // Load full document text when focusing a non-image file
  useEffect(() => {
    if (!focusedPlaced || focusedPlaced.kind === 'image') return;
    const targetPath = focusedPlaced.item.path;
    const rel = normalizeWorkspaceRel(targetPath);
    setDocContent({ path: targetPath, loading: true, text: null });
    let cancelled = false;
    void fetch(`/api/space/text?path=${encodeURIComponent(rel)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { ok?: boolean; content?: string } | null) => {
        if (cancelled) return;
        setDocContent({
          path: targetPath,
          loading: false,
          text: body?.ok && typeof body.content === 'string' ? body.content : null,
        });
      })
      .catch(() => {
        if (!cancelled) setDocContent({ path: targetPath, loading: false, text: null });
      });
    return () => {
      cancelled = true;
    };
  }, [focusedPlaced]);

  const stopInertia = useCallback(() => {
    const st = dragStateRef.current;
    if (st.rafId !== null) {
      cancelAnimationFrame(st.rafId);
      st.rafId = null;
    }
  }, []);

  const resetView = useCallback(() => {
    stopInertia();
    if (reducedMotion) {
      panX.set(24);
      panY.set(18);
      zoom.set(1);
    } else {
      void animate(panX, 24, CAMERA_SPRING);
      void animate(panY, 18, CAMERA_SPRING);
      void animate(zoom, 1, CAMERA_SPRING);
    }
  }, [panX, panY, zoom, reducedMotion, stopInertia]);

  const dismissFocus = useCallback(() => {
    setFocusedPath(null);
    setPalette([]);
    const saved = savedCameraRef.current;
    savedCameraRef.current = null;
    if (saved) {
      if (reducedMotion) {
        panX.set(saved.x);
        panY.set(saved.y);
        zoom.set(saved.zoom);
      } else {
        void animate(panX, saved.x, CAMERA_SPRING);
        void animate(panY, saved.y, CAMERA_SPRING);
        void animate(zoom, saved.zoom, CAMERA_SPRING);
      }
    }
  }, [panX, panY, zoom, reducedMotion]);

  // Escape key dismisses focused item smoothly (interruptible)
  useEffect(() => {
    if (!focusedPath) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        dismissFocus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [focusedPath, dismissFocus]);

  const focusItem = useCallback(
    (entry: PlacedItem) => {
      stopInertia();
      const root = containerRef.current;
      const cardEl = cardRefs.current.get(entry.item.path);
      if (root && cardEl) {
        const rootRect = root.getBoundingClientRect();
        const cardRect = cardEl.getBoundingClientRect();
        const dx = cardRect.left + cardRect.width / 2 - (rootRect.left + rootRect.width / 2);
        const dy = cardRect.top + cardRect.height / 2 - (rootRect.top + rootRect.height / 2);
        const scale = Math.max(0.32, Math.min(0.85, cardRect.width / 560));
        setFocusDelta({ dx, dy, scale });

        // Save camera only if entering focus from overview (so rapid switching preserves return spot)
        if (!savedCameraRef.current) {
          savedCameraRef.current = { x: panX.get(), y: panY.get(), zoom: zoom.get() };
        }
        // Zoom camera smoothly toward clicked item without overshoot
        const targetZoom = 1.48;
        const itemCenterX = entry.x + entry.w / 2;
        const itemCenterY = entry.y + entry.h / 2;
        const targetPanX = rootRect.width / 2 - itemCenterX * targetZoom;
        const targetPanY = rootRect.height / 2 - itemCenterY * targetZoom;
        if (!reducedMotion) {
          void animate(panX, targetPanX, CAMERA_SPRING);
          void animate(panY, targetPanY, CAMERA_SPRING);
          void animate(zoom, targetZoom, CAMERA_SPRING);
        }
      }

      if (entry.kind === 'image') {
        const cached = paletteCacheRef.current.get(entry.item.path);
        setPalette(cached ?? []);
      } else {
        setPalette([]);
      }
      setFocusedPath(entry.item.path);
    },
    [panX, panY, zoom, reducedMotion, stopInertia],
  );

  // Pointer drag panning with smooth velocity inertia
  const onPointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (focusedPath) return;
    if (ev.button !== 0) return;
    if ((ev.target as HTMLElement).closest('button')) return;
    stopInertia();
    const st = dragStateRef.current;
    st.active = true;
    st.pointerId = ev.pointerId;
    st.startX = ev.clientX;
    st.startY = ev.clientY;
    st.originPanX = panX.get();
    st.originPanY = panY.get();
    st.lastX = ev.clientX;
    st.lastY = ev.clientY;
    st.lastTime = performance.now();
    st.vx = 0;
    st.vy = 0;
    st.moved = false;
    setDragging(true);
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };

  const onPointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || ev.pointerId !== st.pointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - st.lastTime);
    const dx = ev.clientX - st.startX;
    const dy = ev.clientY - st.startY;
    if (Math.hypot(dx, dy) > 4) st.moved = true;
    st.vx = ((ev.clientX - st.lastX) / dt) * 16;
    st.vy = ((ev.clientY - st.lastY) / dt) * 16;
    st.lastX = ev.clientX;
    st.lastY = ev.clientY;
    st.lastTime = now;
    panX.set(st.originPanX + dx);
    panY.set(st.originPanY + dy);
  };

  const onPointerUp = (ev: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || ev.pointerId !== st.pointerId) return;
    st.active = false;
    setDragging(false);
    try {
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    } catch {
      // Ignore
    }
    // Inertial coasting
    if (!reducedMotion && Math.hypot(st.vx, st.vy) > 0.8) {
      let vx = st.vx;
      let vy = st.vy;
      const tick = () => {
        vx *= 0.91;
        vy *= 0.91;
        panX.set(panX.get() + vx);
        panY.set(panY.get() + vy);
        if (Math.hypot(vx, vy) > 0.25) {
          st.rafId = requestAnimationFrame(tick);
        } else {
          st.rafId = null;
        }
      };
      st.rafId = requestAnimationFrame(tick);
    }
  };

  const onWheel = (ev: React.WheelEvent<HTMLDivElement>) => {
    if (focusedPath) return;
    ev.stopPropagation();
    stopInertia();
    if (ev.ctrlKey || ev.metaKey) {
      const nextZoom = Math.max(0.45, Math.min(2.2, zoom.get() * (1 - ev.deltaY * 0.0025)));
      zoom.set(nextZoom);
    } else {
      panX.set(panX.get() - ev.deltaX);
      panY.set(panY.get() - ev.deltaY);
    }
  };

  const handleCopyHex = (hex: string) => {
    void navigator.clipboard?.writeText(hex).then(() => {
      setCopiedHex(hex);
      window.setTimeout(() => setCopiedHex((cur) => (cur === hex ? null : cur)), 1200);
    });
  };

  const handleCopyPath = (path: string) => {
    void navigator.clipboard?.writeText(path).then(() => {
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 1200);
    });
  };

  const checklistItems = useMemo(() => {
    if (!focusedPlaced || focusedPlaced.kind !== 'markdown' || !docContent.text) return null;
    return parseChecklistLines(docContent.text);
  }, [focusedPlaced, docContent.text]);

  return (
    <div
      ref={containerRef}
      className="hi0-canvas-root"
      data-dragging={dragging}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
    >
      {/* Top-right HUD Controls */}
      <div className="hi0-canvas-hud">
        <button type="button" className="hi0-canvas-hud__pill" onClick={resetView}>
          <RotateCcw size={12} aria-hidden="true" />
          <span>{isZh ? '重置视角' : 'Reset view'}</span>
        </button>
        {onOpenTraceReplay ? (
          <button
            type="button"
            className="hi0-canvas-hud__pill"
            onClick={() => onOpenTraceReplay()}
          >
            <Film size={12} aria-hidden="true" />
            <span>{isZh ? '过程回放' : 'Traces'}</span>
          </button>
        ) : null}
      </div>

      {/* Infinite Spatial World (Compositor-only transform) */}
      {placed.length > 0 ? (
        <motion.div
          className="hi0-canvas-world"
          style={{ x: panX, y: panY, scale: zoom }}
        >
          {clusters.map((cluster) => (
            <div
              key={cluster.id}
              className="hi0-canvas-cluster-label"
              style={{ transform: `translate3d(${cluster.x}px, ${cluster.y}px, 0)` }}
            >
              <span
                className="hi0-canvas-cluster-dot"
                style={{ backgroundColor: cluster.color }}
                aria-hidden="true"
              />
              <span>{cluster.label}</span>
              <span style={{ opacity: 0.55 }}>· {cluster.count}</span>
            </div>
          ))}

          {placed.map((entry) => {
            const isHiddenFocused = focusedPath === entry.item.path;
            const snippet = snippets[entry.item.path];
            const isSticky = entry.kind === 'markdown' && /note|todo|need|checklist/i.test(entry.item.name);
            return (
              <motion.button
                key={entry.item.path}
                ref={(el) => {
                  if (el) cardRefs.current.set(entry.item.path, el);
                  else cardRefs.current.delete(entry.item.path);
                }}
                type="button"
                className={`hi0-canvas-card ${
                  entry.kind === 'image'
                    ? 'hi0-canvas-card--image'
                    : isSticky
                      ? 'hi0-canvas-card--sticky'
                      : 'hi0-canvas-card--doc'
                }`}
                style={{
                  left: entry.x,
                  top: entry.y,
                  width: entry.w,
                  height: entry.h,
                }}
                initial={false}
                animate={{
                  rotate: entry.rotate,
                  opacity: isHiddenFocused ? 0 : 1,
                }}
                whileHover={reducedMotion ? undefined : { scale: 1.03, rotate: 0, transition: HOVER_SPRING }}
                whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                transition={CARD_SPRING}
                onClick={() => focusItem(entry)}
              >
                {entry.kind === 'image' ? (
                  <>
                    <img
                      src={buildFileUrl(entry.item, true)}
                      alt={entry.item.name}
                      className="hi0-canvas-card__img"
                      loading="lazy"
                      decoding="async"
                    />
                    <span className="hi0-canvas-card__img-caption">
                      <span
                        className="hi0-canvas-cluster-dot"
                        style={{ backgroundColor: entry.item.ownerColor || '#3b8bf6', flexShrink: 0 }}
                        aria-hidden="true"
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {entry.item.name}
                      </span>
                    </span>
                  </>
                ) : (
                  <>
                    <div className="hi0-canvas-card__doc-top">
                      <span className="hi0-canvas-card__badge">
                        {entry.kind === 'trace'
                          ? 'TRACE'
                          : extOfName(entry.item.name).replace(/^\./, '').toUpperCase() || 'FILE'}
                      </span>
                      {entry.kind === 'data' ? (
                        <FileSpreadsheet size={13} style={{ opacity: 0.55 }} aria-hidden="true" />
                      ) : entry.kind === 'code' || entry.kind === 'html' ? (
                        <FileCode2 size={13} style={{ opacity: 0.55 }} aria-hidden="true" />
                      ) : entry.kind === 'trace' ? (
                        <Film size={13} style={{ opacity: 0.65 }} aria-hidden="true" />
                      ) : (
                        <FileText size={13} style={{ opacity: 0.55 }} aria-hidden="true" />
                      )}
                    </div>
                    <div className="hi0-canvas-card__doc-title">{entry.item.name}</div>
                    <div className="hi0-canvas-card__doc-lines">
                      {snippet
                        ? snippet
                            .split(/\r?\n/)
                            .filter((l) => l.trim())
                            .slice(0, 4)
                            .map((line, i) => (
                              <span
                                key={i}
                                style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                              >
                                {line.trim()}
                              </span>
                            ))
                        : entry.kind === 'trace'
                          ? isZh
                            ? '可交互执行回放文件 · 点击查看'
                            : 'Interactive visual trace replay'
                          : formatByteSize(entry.item.size)}
                    </div>
                    <div className="hi0-canvas-card__doc-foot">
                      <span className="hi0-canvas-card__owner">
                        {entry.item.ownerColor ? (
                          <span
                            className="hi0-canvas-cluster-dot"
                            style={{ backgroundColor: entry.item.ownerColor }}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span>{entry.item.ownerDisplayName || entry.item.area}</span>
                      </span>
                      <span>{formatByteSize(entry.item.size)}</span>
                    </div>
                  </>
                )}
              </motion.button>
            );
          })}
        </motion.div>
      ) : (
        <div className="hi0-canvas-empty">
          {isZh
            ? 'Agent 生成的图片、报告、图表与回放会自动呈现在这里'
            : 'Images, documents, charts, and replays generated by agents appear here'}
        </div>
      )}

      {!focusedPath && placed.length > 0 ? (
        <div className="hi0-canvas-hint">
          {isZh ? '拖拽平移画布 · 点击任意产物放大检视' : 'Drag to pan · Click any deliverable to zoom in'}
        </div>
      ) : null}

      {/* Focused White Stage Overlay (Morph to Center + Palette + Caption + Floating Toolbar) */}
      <AnimatePresence>
        {focusedPlaced ? (
          <motion.div
            key="hi0-canvas-stage"
            className="hi0-stage-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.14 : 0.22 }}
            onClick={(ev) => {
              if (ev.target === ev.currentTarget) dismissFocus();
            }}
          >
            <button
              type="button"
              className="hi0-stage-close"
              aria-label={isZh ? '返回画布 (Esc)' : 'Back to canvas (Esc)'}
              onClick={dismissFocus}
            >
              <X size={15} aria-hidden="true" />
            </button>

            <div className="hi0-stage-center" onClick={(ev) => ev.stopPropagation()}>
              {focusedPlaced.kind === 'image' ? (
                <>
                  <div className="hi0-stage-media-wrap">
                    <motion.img
                      key={focusedPlaced.item.path}
                      src={buildFileUrl(focusedPlaced.item, false)}
                      alt={focusedPlaced.item.name}
                      className="hi0-stage-photo"
                      initial={
                        reducedMotion
                          ? { opacity: 0 }
                          : { x: focusDelta.dx, y: focusDelta.dy, scale: focusDelta.scale, opacity: 0.7 }
                      }
                      animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
                      exit={
                        reducedMotion
                          ? { opacity: 0 }
                          : { x: focusDelta.dx, y: focusDelta.dy, scale: focusDelta.scale, opacity: 0 }
                      }
                      transition={CAMERA_SPRING}
                      onLoad={(ev) => {
                        const extracted = extractImagePalette(ev.currentTarget);
                        if (extracted.length > 0) {
                          paletteCacheRef.current.set(focusedPlaced.item.path, extracted);
                          setPalette(extracted);
                        }
                      }}
                    />

                    {/* Caption / Metadata fades in below */}
                    <motion.div
                      className="hi0-stage-caption"
                      initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2, delay: reducedMotion ? 0 : 0.12 }}
                    >
                      <span className="hi0-stage-caption__name">{focusedPlaced.item.name}</span>
                      <div className="hi0-stage-caption__meta">
                        {focusedPlaced.item.ownerDisplayName ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <span
                              className="hi0-canvas-cluster-dot"
                              style={{ backgroundColor: focusedPlaced.item.ownerColor || '#1868c4' }}
                              aria-hidden="true"
                            />
                            {focusedPlaced.item.ownerDisplayName}
                          </span>
                        ) : null}
                        <span>{formatByteSize(focusedPlaced.item.size)}</span>
                        <span>{formatFullTimestamp(focusedPlaced.item.mtimeMs)}</span>
                      </div>
                    </motion.div>
                  </div>

                  {/* Staggered Vertical Extracted Color Palette Dots */}
                  {palette.length > 0 ? (
                    <motion.div
                      className="hi0-stage-palette"
                      initial={{ opacity: 0, x: reducedMotion ? 0 : -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.18, delay: reducedMotion ? 0 : 0.08 }}
                      aria-label={isZh ? '提取色板' : 'Extracted color palette'}
                    >
                      {palette.map((hex, idx) => (
                        <motion.button
                          key={hex}
                          type="button"
                          className="hi0-stage-swatch"
                          style={{ backgroundColor: hex }}
                          title={copiedHex === hex ? (isZh ? `已复制 ${hex}` : `Copied ${hex}`) : `${hex}`}
                          aria-label={`Copy color ${hex}`}
                          initial={reducedMotion ? { opacity: 0 } : { scale: 0.3, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          whileHover={reducedMotion ? undefined : { scale: 1.18 }}
                          transition={{
                            ...CARD_SPRING,
                            delay: reducedMotion ? 0 : 0.1 + idx * 0.045,
                          }}
                          onClick={() => handleCopyHex(hex)}
                        >
                          {copiedHex === hex ? (
                            <Check size={12} color="#ffffff" aria-hidden="true" />
                          ) : null}
                        </motion.button>
                      ))}
                    </motion.div>
                  ) : null}
                </>
              ) : (
                /* Smoothly Expanded Full Document View (Notes / Checklist / Markdown / CSV / Code) */
                <motion.article
                  key={focusedPlaced.item.path}
                  className="hi0-stage-doc"
                  initial={
                    reducedMotion
                      ? { opacity: 0 }
                      : { x: focusDelta.dx, y: focusDelta.dy, scale: focusDelta.scale, opacity: 0.65 }
                  }
                  animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
                  exit={
                    reducedMotion
                      ? { opacity: 0 }
                      : { x: focusDelta.dx, y: focusDelta.dy, scale: focusDelta.scale, opacity: 0 }
                  }
                  transition={CAMERA_SPRING}
                >
                  <header className="hi0-stage-doc__hdr">
                    <h2 className="hi0-stage-doc__title">{focusedPlaced.item.name}</h2>
                    <span className="hi0-canvas-card__badge">
                      {focusedPlaced.item.ownerDisplayName || formatByteSize(focusedPlaced.item.size)}
                    </span>
                  </header>
                  <div className="hi0-stage-doc__body">
                    {docContent.loading ? (
                      <div style={{ color: 'var(--hi0-ink-tertiary)' }}>
                        {isZh ? '加载文档中…' : 'Loading document…'}
                      </div>
                    ) : checklistItems ? (
                      <ul className="hi0-stage-checklist">
                        {checklistItems.map((ci, idx) => {
                          const key = `${focusedPlaced.item.path}:${idx}`;
                          const checked = checkedMap[key] ?? ci.checked;
                          return (
                            <li key={key}>
                              <label className="hi0-stage-check-item" data-checked={checked}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setCheckedMap((prev) => ({ ...prev, [key]: !checked }))
                                  }
                                />
                                <span>{ci.text}</span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    ) : focusedPlaced.kind === 'markdown' && docContent.text ? (
                      <div className="hi0-md-view">{renderMarkdownDocument(docContent.text)}</div>
                    ) : focusedPlaced.kind === 'data' && docContent.text ? (
                      (() => {
                        const rows = parseDelimitedRows(
                          docContent.text,
                          extOfName(focusedPlaced.item.name) === '.tsv' ? '\t' : ',',
                        );
                        const head = rows[0] ?? [];
                        const body = rows.slice(1, 50);
                        return (
                          <table className="hi0-stage-table">
                            <thead>
                              <tr>
                                {head.map((c, idx) => (
                                  <th key={idx}>{c}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {body.map((r, ri) => (
                                <tr key={ri}>
                                  {r.map((c, ci) => (
                                    <td key={ci}>{c}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        );
                      })()
                    ) : focusedPlaced.kind === 'code' && docContent.text ? (
                      <pre className="hi0-stage-code">
                        {renderHighlightedCode(
                          docContent.text,
                          classifyWorkspaceFile(focusedPlaced.item.name).language,
                        )}
                      </pre>
                    ) : docContent.text ? (
                      <pre className="hi0-stage-code">{docContent.text}</pre>
                    ) : (
                      <div style={{ color: 'var(--hi0-ink-secondary)' }}>
                        {isZh
                          ? '点击下方按钮打开完整预览或在 Finder 中查看。'
                          : 'Use the toolbar below to open full preview or reveal in Finder.'}
                      </div>
                    )}
                  </div>
                </motion.article>
              )}
            </div>

            {/* Floating Bottom Toolbar slides up smoothly */}
            <motion.div
              className="hi0-stage-toolbar"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, x: '-50%' }}
              transition={{ ...CARD_SPRING, delay: reducedMotion ? 0 : 0.06 }}
              onClick={(ev) => ev.stopPropagation()}
            >
              {onOpenOutput ? (
                <button
                  type="button"
                  className="hi0-stage-tool-btn"
                  data-tone="primary"
                  onClick={() => onOpenOutput(focusedPlaced.item.path)}
                >
                  <Maximize2 size={13} aria-hidden="true" />
                  <span>{isZh ? '完整打开' : 'Open'}</span>
                </button>
              ) : null}
              <button
                type="button"
                className="hi0-stage-tool-btn"
                onClick={() => void openInFinder(normalizeWorkspaceRel(focusedPlaced.item.path))}
              >
                <FolderOpen size={13} aria-hidden="true" />
                <span>{isZh ? '在 Finder 显示' : 'Finder'}</span>
              </button>
              <button
                type="button"
                className="hi0-stage-tool-btn"
                onClick={() => handleCopyPath(focusedPlaced.item.path)}
              >
                {copiedPath ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                <span>{copiedPath ? (isZh ? '已复制' : 'Copied') : isZh ? '复制路径' : 'Copy path'}</span>
              </button>
              <a
                href={buildFileUrl(focusedPlaced.item, false)}
                download={focusedPlaced.item.name}
                className="hi0-stage-tool-btn"
                style={{ textDecoration: 'none' }}
              >
                <Download size={13} aria-hidden="true" />
                <span>{isZh ? '下载' : 'Download'}</span>
              </a>
              {focusedPlaced.kind === 'html' || focusedPlaced.kind === 'trace' ? (
                <a
                  href={buildFileUrl(focusedPlaced.item, false)}
                  target="_blank"
                  rel="noreferrer"
                  className="hi0-stage-tool-btn"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  <span>{isZh ? '新标签预览' : 'Preview'}</span>
                </a>
              ) : null}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
