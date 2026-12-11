import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import {
  GlbViewport,
  type GlbPartInfo,
  type ViewportCameraPreset,
  type ViewportLightingPreset,
  type ViewportShadingMode,
} from './glb-viewport.js';
import {
  MediaViewport,
  type MediaCompareMode,
  type MediaCropGuide,
  type MediaViewportMeta,
  type MediaZoomPreset,
} from './media-viewport.js';
import {
  DataViewport,
  type DataChartType,
  type DataViewMode,
  type StudioChartData,
  type StudioTableData,
} from './data-viewport.js';

interface PresentMetric {
  label: string;
  value: string;
  delta?: string;
}

interface PresentFile {
  path: string;
  title?: string;
  sizeBytes?: number;
}

interface PresentControlOption {
  label: string;
  value: string;
  tag?: string;
  color?: string;
  accent?: string;
  metallic?: boolean;
}

type StudioTab = 'design' | 'material' | 'light' | 'render';
type PresentLayout = 'card' | 'studio_3d' | 'studio_media' | 'studio_data';

interface PresentControl {
  id: string;
  label: string;
  type: 'slider' | 'select' | 'toggle' | 'button' | 'text' | 'cards' | 'swatches' | 'segmented';
  section?: string;
  value?: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: PresentControlOption[];
  primary?: boolean;
}

interface PresentBackendMeta {
  httpUrl?: string;
  token?: string;
  expiresAt?: number;
  port?: number;
  actionPath?: string;
  healthPath?: string;
  modelPath?: string;
}

interface PresentSnapshot {
  ok?: boolean;
  kind?: 'preview' | 'hybrid_app';
  layout?: PresentLayout;
  title?: string;
  subtitle?: string;
  previewDataUrl?: string;
  beforePreviewDataUrl?: string;
  modelBase64?: string;
  mediaMeta?: MediaViewportMeta;
  chart?: StudioChartData;
  table?: StudioTableData;
  previewNote?: string;
  markdown?: string;
  metrics?: PresentMetric[];
  files?: PresentFile[];
  controls?: PresentControl[];
  state?: Record<string, unknown>;
  openUrl?: string;
  hasBackend?: boolean;
  statusText?: string;
}

interface BackendActionReply {
  imageBase64?: string;
  beforeImageBase64?: string;
  mimeType?: string;
  previewDataUrl?: string;
  beforePreviewDataUrl?: string;
  modelBase64?: string;
  mediaMeta?: MediaViewportMeta;
  chart?: StudioChartData;
  table?: StudioTableData;
  viewMode?: '3d' | 'render';
  subtitle?: string;
  markdown?: string;
  metrics?: PresentMetric[];
  files?: PresentFile[];
  state?: Record<string, unknown>;
  statusText?: string;
}

// Card mode elements
const elCardRoot = document.getElementById('card-root') as HTMLDivElement;
const elDot = document.getElementById('card-dot') as HTMLSpanElement;
const elBadge = document.getElementById('card-badge') as HTMLSpanElement;
const elTitle = document.getElementById('card-title') as HTMLDivElement;
const elSubtitle = document.getElementById('card-subtitle') as HTMLDivElement;
const elBtnOpen = document.getElementById('btn-open') as HTMLButtonElement;
const elVisualWrap = document.getElementById('visual-wrap') as HTMLDivElement;
const elVisual3d = document.getElementById('visual-3d') as HTMLCanvasElement;
const elVisualImg = document.getElementById('visual-img') as HTMLImageElement;
const elHudView = document.getElementById('hud-view') as HTMLDivElement;
const elBtnView3d = document.getElementById('btn-view-3d') as HTMLButtonElement;
const elBtnViewRender = document.getElementById('btn-view-render') as HTMLButtonElement;
const elHudShade = document.getElementById('hud-shade') as HTMLDivElement;
const elBtnShadeStudio = document.getElementById('btn-shade-studio') as HTMLButtonElement;
const elBtnShadeClay = document.getElementById('btn-shade-clay') as HTMLButtonElement;
const elBtnShadeWire = document.getElementById('btn-shade-wire') as HTMLButtonElement;
const elBtnSpin = document.getElementById('btn-spin') as HTMLButtonElement;
const elHudStats = document.getElementById('hud-stats') as HTMLDivElement;
const elVisualBusy = document.getElementById('visual-busy') as HTMLDivElement;
const elPreviewNote = document.getElementById('preview-note') as HTMLDivElement;
const elMetrics = document.getElementById('metrics-grid') as HTMLDivElement;
const elControlsWrap = document.getElementById('controls-wrap') as HTMLDivElement;
const elMarkdown = document.getElementById('markdown-body') as HTMLDivElement;
const elFiles = document.getElementById('files-row') as HTMLDivElement;
const elStatusFoot = document.getElementById('status-foot') as HTMLDivElement;

// Full 3-pane Studio Workbench elements
const elStudioRoot = document.getElementById('studio-root') as HTMLDivElement;
const elStBtnOutliner = document.getElementById('st-btn-outliner') as HTMLButtonElement;
const elStOutliner = document.getElementById('st-outliner') as HTMLElement;
const elStTitle = document.getElementById('st-title') as HTMLDivElement;
const elStBadgeWrap = document.getElementById('st-badge-wrap') as HTMLSpanElement;
const elStDot = document.getElementById('st-dot') as HTMLSpanElement;
const elStBadge = document.getElementById('st-badge') as HTMLSpanElement;
const elStTools3d = document.getElementById('st-tools-3d') as HTMLDivElement;
const elStToolsMedia = document.getElementById('st-tools-media') as HTMLDivElement;
const elStToolsData = document.getElementById('st-tools-data') as HTMLDivElement;
const elStView3d = document.getElementById('st-view-3d') as HTMLButtonElement;
const elStViewRender = document.getElementById('st-view-render') as HTMLButtonElement;
const elStShadeStudio = document.getElementById('st-shade-studio') as HTMLButtonElement;
const elStShadeClay = document.getElementById('st-shade-clay') as HTMLButtonElement;
const elStShadeWire = document.getElementById('st-shade-wire') as HTMLButtonElement;
const elStBtnSpin = document.getElementById('st-btn-spin') as HTMLButtonElement;
const elStMvHold = document.getElementById('st-mv-hold') as HTMLButtonElement;
const elStMvHist = document.getElementById('st-mv-hist') as HTMLButtonElement;
const elStDvAskAi = document.getElementById('st-dv-ask-ai') as HTMLButtonElement;
const elStBtnUndo = document.getElementById('st-btn-undo') as HTMLButtonElement;
const elStBtnRedo = document.getElementById('st-btn-redo') as HTMLButtonElement;
const elStPartCount = document.getElementById('st-part-count') as HTMLSpanElement;
const elStPartList = document.getElementById('st-part-list') as HTMLDivElement;
const elStBtnAttachCtx = document.getElementById('st-btn-attach-ctx') as HTMLButtonElement;
const elStCanvas = document.getElementById('st-canvas') as HTMLCanvasElement;
const elStRenderImg = document.getElementById('st-render-img') as HTMLImageElement;
const elStGizmo = document.getElementById('st-gizmo') as HTMLCanvasElement;
const elStDimPill = document.getElementById('st-dim-pill') as HTMLDivElement;
const elStFpsPill = document.getElementById('st-fps-pill') as HTMLDivElement;
const elStMediaStage = document.getElementById('st-media-stage') as HTMLDivElement;
const elStDataStage = document.getElementById('st-data-stage') as HTMLDivElement;
const elStBusy = document.getElementById('st-busy') as HTMLDivElement;
const elStInspectorBody = document.getElementById('st-inspector-body') as HTMLDivElement;
const elStStatusText = document.getElementById('st-status-text') as HTMLDivElement;
const elStStatusRight = document.getElementById('st-status-right') as HTMLDivElement;

const app = new App({ name: 'Hi0 Studio', version: '0.3.0' }, {});

let currentSnapshot: PresentSnapshot = {};
let backendMeta: PresentBackendMeta | null = null;
let backendOnline = false;
let backendBusy = false;
let canCallServerTools = true;
let canOpenLinks = false;
let canUpdateModelContext = false;
let controlValues: Record<string, unknown> = {};
let controlsDomKey = '';
let studioDomKey = '';
let latestActionSeq = 0;
let probeInFlight = false;
let activeLayout: PresentLayout = 'card';
let studioMode = false;
let activeStudioTab: StudioTab = 'design';
let outlinerOpen = true;
let glbViewport: GlbViewport | null = null;
let mediaViewport: MediaViewport | null = null;
let dataViewport: DataViewport | null = null;
let glbCanvasHost: HTMLCanvasElement | null = null;
let glbInitFailed = false;
let has3dLoaded = false;
let activeVisualMode: '3d' | 'render' = 'render';
let lastModelTriangles = 0;
let lastModelFps = 0;
let lastDimsMm: [number, number, number] = [0, 0, 0];
let sceneParts: GlbPartInfo[] = [];
let lightExposureValue = 1.0;

const undoStack: Array<Record<string, unknown>> = [];
const redoStack: Array<Record<string, unknown>> = [];
const debounceTimers = new Map<string, number>();

interface ControlBinding {
  syncValue: (val: unknown) => void;
  setDisabled: (offline: boolean, busy: boolean) => void;
}
const controlBindings = new Map<string, ControlBinding>();
const studioBindings = new Map<string, ControlBinding>();

function formatTriCount(tris: number): string {
  if (tris >= 1000) return `${(tris / 1000).toFixed(1)}k tris`;
  return `${tris} tris`;
}

function formatBytes(n?: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function basenameOf(p: string): string {
  const parts = p.split('/');
  return parts[parts.length - 1] || p;
}

function resolveStudioLayout(snap: PresentSnapshot): PresentLayout {
  if (snap.layout === 'studio_3d' || snap.layout === 'studio_media' || snap.layout === 'studio_data') {
    return snap.layout;
  }
  if (snap.chart || snap.table) return 'studio_data';
  if (snap.beforePreviewDataUrl) return 'studio_media';
  if (
    snap.controls?.some(
      (c) =>
        c.section !== undefined ||
        c.type === 'cards' ||
        c.type === 'swatches' ||
        c.type === 'segmented',
    )
  ) {
    return 'studio_3d';
  }
  return 'card';
}

function normalizeControlSection(raw: string | undefined, type: PresentControl['type']): StudioTab {
  switch (raw) {
    case 'design':
    case 'looks':
    case 'model':
      return 'design';
    case 'material':
    case 'color':
    case 'drivers':
      return 'material';
    case 'light':
    case 'detail':
    case 'chart':
      return 'light';
    case 'render':
    case 'export':
      return 'render';
    default:
      return type === 'button' ? 'render' : 'design';
  }
}

const STUDIO_TAB_LABELS: Record<'studio_3d' | 'studio_media' | 'studio_data', Record<StudioTab, string>> = {
  studio_3d: { design: 'Design', material: 'Material', light: 'Light', render: 'Export' },
  studio_media: { design: 'Looks', material: 'Color', light: 'Detail', render: 'Export' },
  studio_data: { design: 'Model', material: 'Drivers', light: 'Chart', render: 'Export' },
};

function ensureMediaViewport(): MediaViewport {
  if (!mediaViewport) {
    mediaViewport = new MediaViewport({
      container: elStMediaStage,
      onStateChange: () => {
        if (activeLayout === 'studio_media') syncMediaToolbar();
      },
    });
  }
  return mediaViewport;
}

function ensureDataViewport(): DataViewport {
  if (!dataViewport) {
    dataViewport = new DataViewport({
      container: elStDataStage,
      onSelectRow: (row, idx) => {
        if (activeLayout !== 'studio_data') return;
        const showAsk = Boolean(row && canUpdateModelContext);
        elStDvAskAi.style.display = showAsk ? 'inline-flex' : 'none';
        if (row) {
          const firstVal = Object.values(row)[0];
          elStDvAskAi.textContent = `Ask AI: ${String(firstVal ?? `Row ${idx + 1}`).slice(0, 14)}`;
          currentSnapshot = {
            ...currentSnapshot,
            statusText: `Selected row "${String(firstVal ?? idx + 1)}" · click Ask AI to discuss`,
          };
          elStStatusText.textContent = currentSnapshot.statusText ?? 'Ready';
        }
      },
      onStateChange: () => {
        if (activeLayout === 'studio_data') syncDataToolbar();
      },
    });
  }
  return dataViewport;
}

function syncMediaToolbar(): void {
  const mv = mediaViewport;
  if (!mv) return;
  const cmp = mv.getCompareMode();
  const crop = mv.getCropGuide();
  const zoom = mv.getZoomPreset();
  const hasBefore = mv.hasBeforeImage();
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mv-cmp]'))) {
    b.classList.toggle('active', b.dataset.mvCmp === cmp);
    if (b.dataset.mvCmp !== 'after') b.disabled = !hasBefore;
  }
  elStMvHold.disabled = !hasBefore;
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mv-crop]'))) {
    b.classList.toggle('active', b.dataset.mvCrop === crop);
  }
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mv-zoom]'))) {
    b.classList.toggle('active', b.dataset.mvZoom === zoom);
  }
  elStMvHist.classList.toggle('active', mv.getShowHistogram());
}

function syncDataToolbar(): void {
  const dv = dataViewport;
  if (!dv) return;
  const view = dv.getViewMode();
  const cType = dv.getActiveChartType();
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-dv-view]'))) {
    b.classList.toggle('active', b.dataset.dvView === view);
  }
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-dv-chart]'))) {
    b.classList.toggle('active', b.dataset.dvChart === cType);
  }
}

function updateHudStats(): void {
  const parts: string[] = [];
  if (lastModelFps > 0) parts.push(`${lastModelFps} FPS`);
  if (lastModelTriangles > 0) parts.push(formatTriCount(lastModelTriangles));
  const text = parts.join(' · ');

  if (studioMode) {
    if (activeLayout === 'studio_3d') {
      const show = has3dLoaded && activeVisualMode === '3d';
      elStFpsPill.textContent = text;
      elStFpsPill.style.display = show && text ? 'block' : 'none';
      const [dx, dy, dz] = lastDimsMm;
      const hasDims = dx > 0 || dy > 0 || dz > 0;
      elStDimPill.textContent = hasDims ? `${dx} × ${dy} × ${dz} mm` : '';
      elStDimPill.style.display = show && hasDims ? 'block' : 'none';
      elStStatusRight.textContent = hasDims
        ? `${dx}×${dy}×${dz}mm · ${formatTriCount(lastModelTriangles)}`
        : text;
    } else if (activeLayout === 'studio_media') {
      elStFpsPill.style.display = 'none';
      elStDimPill.style.display = 'none';
      const mm = currentSnapshot.mediaMeta;
      elStStatusRight.textContent =
        mm?.width && mm?.height
          ? `${mm.width}×${mm.height}${mm.format ? ` · ${mm.format.toUpperCase()}` : ''} · 120 FPS`
          : 'Media Studio · 120 FPS';
    } else if (activeLayout === 'studio_data') {
      elStFpsPill.style.display = 'none';
      elStDimPill.style.display = 'none';
      const rows = currentSnapshot.table?.rows.length ?? 0;
      const series = currentSnapshot.chart?.series.length ?? 0;
      elStStatusRight.textContent =
        rows || series ? `${series} series · ${rows} rows` : 'Data Studio';
    }
    return;
  }

  if (!has3dLoaded || activeVisualMode !== '3d') {
    elHudStats.style.display = 'none';
    return;
  }
  elHudStats.textContent = text;
  elHudStats.style.display = text ? 'block' : 'none';
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const clean = b64.includes(',') ? b64.slice(b64.indexOf(',') + 1) : b64;
  const bin = window.atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

function ensureGlbViewport(): GlbViewport | null {
  const targetCanvas = studioMode ? elStCanvas : elVisual3d;
  if (glbViewport && glbCanvasHost === targetCanvas) return glbViewport;
  if (glbViewport && glbCanvasHost !== targetCanvas) {
    glbViewport.destroy();
    glbViewport = null;
    glbCanvasHost = null;
  }
  if (glbInitFailed) return null;
  try {
    glbViewport = new GlbViewport(targetCanvas, {
      gizmoCanvas: studioMode ? elStGizmo : null,
      onStats: ({ fps, triangles }) => {
        lastModelFps = fps;
        lastModelTriangles = triangles;
        updateHudStats();
      },
      onSelectPart: (partName) => {
        if (studioMode) {
          if (partName) {
            currentSnapshot = {
              ...currentSnapshot,
              statusText: `Selected "${partName}" · click Ask AI to refine`,
            };
          }
          renderStudioOutliner();
          elStStatusText.textContent =
            currentSnapshot.statusText?.trim() || currentSnapshot.subtitle?.trim() || 'Ready';
        }
      },
    });
    glbCanvasHost = targetCanvas;
    return glbViewport;
  } catch {
    glbInitFailed = true;
    return null;
  }
}

function loadGlbBase64(b64: string, preserveCamera: boolean): boolean {
  const vp = ensureGlbViewport();
  if (!vp) return false;
  try {
    const buf = base64ToArrayBuffer(b64);
    const stats = vp.loadGlb(buf, preserveCamera);
    has3dLoaded = true;
    lastModelTriangles = stats.triangles;
    lastDimsMm = stats.dimensionsMm;
    sceneParts = stats.parts;
    return true;
  } catch {
    return false;
  }
}

function applyHostContext(hostCtx: McpUiHostContext | undefined): void {
  if (!hostCtx) return;
  if (hostCtx.theme) {
    applyDocumentTheme(hostCtx.theme);
    document.documentElement.dataset.hi0Theme = hostCtx.theme === 'light' ? 'light' : 'dark';
    glbViewport?.requestRender();
  }
  if (hostCtx.styles?.variables) {
    applyHostStyleVariables(hostCtx.styles.variables);
  }
}

// ---------- Safe DOM-only Markdown renderer (Card mode) ----------

function renderInlineMarkdown(parent: HTMLElement, line: string): void {
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > last) {
      parent.appendChild(document.createTextNode(line.slice(last, match.index)));
    }
    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = tok.slice(1, -1);
      parent.appendChild(code);
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = tok.slice(2, -2);
      parent.appendChild(strong);
    }
    last = match.index + tok.length;
  }
  if (last < line.length) {
    parent.appendChild(document.createTextNode(line.slice(last)));
  }
}

function renderSafeMarkdown(container: HTMLElement, md: string): void {
  container.innerHTML = '';
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let inCode = false;
  let codeLines: string[] = [];
  let listEl: HTMLUListElement | null = null;

  const flushList = () => {
    if (listEl) {
      container.appendChild(listEl);
      listEl = null;
    }
  };

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith('```')) {
      flushList();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = codeLines.join('\n');
        pre.appendChild(code);
        container.appendChild(pre);
        inCode = false;
        codeLines = [];
      }
      continue;
    }
    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const h = document.createElement('div');
      h.className = `md-h md-h${headingMatch[1].length}`;
      renderInlineMarkdown(h, headingMatch[2]);
      container.appendChild(h);
      continue;
    }
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (!listEl) listEl = document.createElement('ul');
      const li = document.createElement('li');
      renderInlineMarkdown(li, bulletMatch[1]);
      listEl.appendChild(li);
      continue;
    }
    flushList();
    const p = document.createElement('p');
    renderInlineMarkdown(p, trimmed);
    container.appendChild(p);
  }
  flushList();
  if (inCode && codeLines.length > 0) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = codeLines.join('\n');
    pre.appendChild(code);
    container.appendChild(pre);
  }
}

// ---------- Hub Proxy & RPC Transport ----------

async function callBackendRpc(
  kind: 'health' | 'action' | 'model' | 'reveal',
  payload?: Record<string, unknown>,
): Promise<{ ok: boolean; data?: BackendActionReply; error?: string }> {
  const token = backendMeta?.token;
  if (!token) {
    return { ok: false, error: 'Backend offline' };
  }

  if (backendMeta?.httpUrl) {
    try {
      const endpoint =
        kind === 'health'
          ? `${backendMeta.httpUrl}/api/mcp-app-proxy/health`
          : kind === 'model'
            ? `${backendMeta.httpUrl}/api/mcp-app-proxy/model`
            : kind === 'reveal'
              ? `${backendMeta.httpUrl}/api/mcp-app-proxy/reveal`
              : `${backendMeta.httpUrl}/api/mcp-app-proxy/action`;
      const isPost = kind === 'action' || kind === 'reveal';
      const res = await fetch(endpoint, {
        method: isPost ? 'POST' : 'GET',
        headers: {
          'X-Hi0-Present-Token': token,
          ...(isPost ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(isPost ? { body: JSON.stringify(payload ?? {}) } : {}),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: BackendActionReply;
        error?: string;
      } | null;
      if (json && typeof json === 'object') {
        return { ok: Boolean(json.ok), data: json.data, error: json.error };
      }
      return { ok: res.ok };
    } catch {
      // Fall back to app-only hidden MCP tool when remote host blocks loopback HTTP
    }
  }

  if (!canCallServerTools) {
    return { ok: false, error: 'Backend unreachable' };
  }

  try {
    const res = await app.callServerTool({
      name: 'hi0_present_rpc',
      arguments: {
        presentToken: token,
        kind,
        ...(payload ? { payload } : {}),
      },
    });
    const obj = res as {
      isError?: boolean;
      structuredContent?: { ok?: boolean; data?: BackendActionReply; error?: string };
    };
    const sc = obj?.structuredContent;
    if (sc && typeof sc === 'object') {
      return { ok: Boolean(sc.ok), data: sc.data, error: sc.error };
    }
    return { ok: !obj?.isError };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

function pushUndoSnapshot(): void {
  const snap = { ...controlValues };
  const prev = undoStack[undoStack.length - 1];
  if (prev && JSON.stringify(prev) === JSON.stringify(snap)) return;
  undoStack.push(snap);
  if (undoStack.length > 30) undoStack.shift();
  redoStack.length = 0;
}

async function triggerBackendAction(
  controlId: string,
  value: unknown,
  recordUndo = false,
): Promise<void> {
  if (!backendOnline || !backendMeta?.token) return;
  if (recordUndo) pushUndoSnapshot();
  const seq = ++latestActionSeq;
  backendBusy = true;
  renderChrome();
  try {
    const res = await callBackendRpc('action', {
      controlId,
      value,
      values: { ...controlValues },
    });
    if (seq !== latestActionSeq) return;
    if (!res.ok) {
      currentSnapshot = {
        ...currentSnapshot,
        statusText: res.error || 'Action failed',
      };
      return;
    }
    const reply = res.data;
    if (reply && typeof reply === 'object') {
      let nextPreviewUrl = currentSnapshot.previewDataUrl;
      if (typeof reply.previewDataUrl === 'string' && reply.previewDataUrl.startsWith('data:image/')) {
        nextPreviewUrl = reply.previewDataUrl;
      } else if (typeof reply.imageBase64 === 'string' && reply.imageBase64.length > 0) {
        const mime =
          typeof reply.mimeType === 'string' && reply.mimeType.startsWith('image/')
            ? reply.mimeType
            : 'image/png';
        nextPreviewUrl = `data:${mime};base64,${reply.imageBase64}`;
      }
      let nextBeforeUrl = currentSnapshot.beforePreviewDataUrl;
      if (typeof reply.beforePreviewDataUrl === 'string' && reply.beforePreviewDataUrl.startsWith('data:image/')) {
        nextBeforeUrl = reply.beforePreviewDataUrl;
      } else if (typeof reply.beforeImageBase64 === 'string' && reply.beforeImageBase64.length > 0) {
        const mime =
          typeof reply.mimeType === 'string' && reply.mimeType.startsWith('image/')
            ? reply.mimeType
            : 'image/jpeg';
        nextBeforeUrl = `data:${mime};base64,${reply.beforeImageBase64}`;
      }
      if (typeof reply.modelBase64 === 'string' && reply.modelBase64.length > 0) {
        if (loadGlbBase64(reply.modelBase64, true) && reply.viewMode !== 'render') {
          activeVisualMode = '3d';
        }
      }
      if (reply.viewMode === 'render' && nextPreviewUrl) {
        activeVisualMode = 'render';
      } else if (reply.viewMode === '3d' && has3dLoaded) {
        activeVisualMode = '3d';
      }
      if (reply.state && typeof reply.state === 'object') {
        controlValues = { ...controlValues, ...reply.state };
      }
      currentSnapshot = {
        ...currentSnapshot,
        ...(nextPreviewUrl ? { previewDataUrl: nextPreviewUrl } : {}),
        ...(nextBeforeUrl ? { beforePreviewDataUrl: nextBeforeUrl } : {}),
        ...(reply.mediaMeta && typeof reply.mediaMeta === 'object' ? { mediaMeta: reply.mediaMeta } : {}),
        ...(reply.chart && typeof reply.chart === 'object' ? { chart: reply.chart } : {}),
        ...(reply.table && typeof reply.table === 'object' ? { table: reply.table } : {}),
        ...(typeof reply.subtitle === 'string' ? { subtitle: reply.subtitle } : {}),
        ...(typeof reply.markdown === 'string' ? { markdown: reply.markdown } : {}),
        ...(Array.isArray(reply.metrics) ? { metrics: reply.metrics } : {}),
        ...(Array.isArray(reply.files) ? { files: reply.files } : {}),
        ...(typeof reply.statusText === 'string' ? { statusText: reply.statusText } : { statusText: '' }),
      };
    }
  } finally {
    if (seq === latestActionSeq) {
      backendBusy = false;
      renderChrome();
    }
  }
}

function scheduleControlAction(
  controlId: string,
  value: unknown,
  delayMs: number,
  recordUndo = true,
): void {
  const existing = debounceTimers.get(controlId);
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  if (delayMs <= 0) {
    debounceTimers.delete(controlId);
    void triggerBackendAction(controlId, value, recordUndo);
    return;
  }
  const timer = window.setTimeout(() => {
    debounceTimers.delete(controlId);
    void triggerBackendAction(controlId, value, recordUndo);
  }, delayMs);
  debounceTimers.set(controlId, timer);
}

// ---------- Reusable Control DOM Builders ----------

function computeControlsSchemaKey(controls: PresentControl[]): string {
  return JSON.stringify(
    controls.map((c) => ({
      id: c.id,
      type: c.type,
      section: c.section,
      label: c.label,
      min: c.min,
      max: c.max,
      step: c.step,
      unit: c.unit,
      primary: c.primary,
      options: c.options,
    })),
  );
}

function buildControlElement(
  ctrl: PresentControl,
  bindingsMap: Map<string, ControlBinding>,
  offline: boolean,
): HTMLElement {
  const val = controlValues[ctrl.id] !== undefined ? controlValues[ctrl.id] : ctrl.value;

  if (ctrl.type === 'button') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = ctrl.primary ? 'btn btn-primary' : 'btn';
    btn.textContent = ctrl.label;
    btn.disabled = offline || backendBusy;
    btn.addEventListener('click', () => {
      scheduleControlAction(ctrl.id, true, 0, false);
    });
    bindingsMap.set(ctrl.id, {
      syncValue: () => {},
      setDisabled: (isOffline, isBusy) => {
        btn.disabled = isOffline || isBusy;
      },
    });
    return btn;
  }

  const row = document.createElement('div');
  row.className = 'ctrl-row';
  const labelEl = document.createElement('label');
  labelEl.className = 'ctrl-label';
  labelEl.textContent = ctrl.label;

  if (ctrl.type === 'cards') {
    row.appendChild(labelEl);
    const grid = document.createElement('div');
    grid.className = 'st-cards-grid';
    const cardBtns: Array<{ val: string; el: HTMLButtonElement }> = [];
    for (const opt of ctrl.options ?? []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-preset-card';
      if (String(val ?? '') === opt.value) b.classList.add('active');
      b.disabled = offline;
      const name = document.createElement('span');
      name.className = 'st-preset-name';
      name.textContent = opt.label;
      b.appendChild(name);
      if (opt.tag) {
        const tag = document.createElement('span');
        tag.className = 'st-preset-tag';
        tag.textContent = opt.tag;
        b.appendChild(tag);
      }
      b.addEventListener('click', () => {
        if (controlValues[ctrl.id] === opt.value) return;
        pushUndoSnapshot();
        controlValues[ctrl.id] = opt.value;
        for (const item of cardBtns) item.el.classList.toggle('active', item.val === opt.value);
        scheduleControlAction(ctrl.id, opt.value, 0, false);
      });
      cardBtns.push({ val: opt.value, el: b });
      grid.appendChild(b);
    }
    row.appendChild(grid);
    bindingsMap.set(ctrl.id, {
      syncValue: (nextVal) => {
        const s = String(nextVal ?? '');
        for (const item of cardBtns) item.el.classList.toggle('active', item.val === s);
      },
      setDisabled: (isOffline) => {
        for (const item of cardBtns) item.el.disabled = isOffline;
      },
    });
    return row;
  }

  if (ctrl.type === 'swatches') {
    const head = document.createElement('div');
    head.className = 'ctrl-head';
    const activeLabel = document.createElement('span');
    activeLabel.className = 'ctrl-val';
    const findOptLabel = (v: string) => ctrl.options?.find((o) => o.value === v)?.label ?? v;
    activeLabel.textContent = findOptLabel(String(val ?? ''));
    head.appendChild(labelEl);
    head.appendChild(activeLabel);
    row.appendChild(head);

    const wrap = document.createElement('div');
    wrap.className = 'st-swatches-row';
    const btns: Array<{ val: string; el: HTMLButtonElement }> = [];
    for (const opt of ctrl.options ?? []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-swatch';
      b.title = opt.label;
      const base = opt.color || '#94a3b8';
      if (opt.metallic) {
        b.style.background = `radial-gradient(circle at 30% 28%, rgba(255,255,255,0.75) 0%, ${base} 46%, rgba(0,0,0,0.45) 100%)`;
      } else {
        b.style.background = `radial-gradient(circle at 32% 30%, rgba(255,255,255,0.28) 0%, ${base} 62%, rgba(0,0,0,0.28) 100%)`;
      }
      if (String(val ?? '') === opt.value) b.classList.add('active');
      b.disabled = offline;
      b.addEventListener('click', () => {
        if (controlValues[ctrl.id] === opt.value) return;
        pushUndoSnapshot();
        controlValues[ctrl.id] = opt.value;
        activeLabel.textContent = opt.label;
        for (const item of btns) item.el.classList.toggle('active', item.val === opt.value);
        scheduleControlAction(ctrl.id, opt.value, 0, false);
      });
      btns.push({ val: opt.value, el: b });
      wrap.appendChild(b);
    }
    row.appendChild(wrap);
    bindingsMap.set(ctrl.id, {
      syncValue: (nextVal) => {
        const s = String(nextVal ?? '');
        activeLabel.textContent = findOptLabel(s);
        for (const item of btns) item.el.classList.toggle('active', item.val === s);
      },
      setDisabled: (isOffline) => {
        for (const item of btns) item.el.disabled = isOffline;
      },
    });
    return row;
  }

  if (ctrl.type === 'segmented') {
    row.appendChild(labelEl);
    const seg = document.createElement('div');
    seg.className = 'st-seg';
    seg.style.width = '100%';
    const btns: Array<{ val: string; el: HTMLButtonElement }> = [];
    for (const opt of ctrl.options ?? []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-seg-btn';
      b.style.flex = '1 1 0';
      b.textContent = opt.label;
      if (String(val ?? '') === opt.value) b.classList.add('active');
      b.disabled = offline;
      b.addEventListener('click', () => {
        if (controlValues[ctrl.id] === opt.value) return;
        pushUndoSnapshot();
        controlValues[ctrl.id] = opt.value;
        for (const item of btns) item.el.classList.toggle('active', item.val === opt.value);
        scheduleControlAction(ctrl.id, opt.value, 0, false);
      });
      btns.push({ val: opt.value, el: b });
      seg.appendChild(b);
    }
    row.appendChild(seg);
    bindingsMap.set(ctrl.id, {
      syncValue: (nextVal) => {
        const s = String(nextVal ?? '');
        for (const item of btns) item.el.classList.toggle('active', item.val === s);
      },
      setDisabled: (isOffline) => {
        for (const item of btns) item.el.disabled = isOffline;
      },
    });
    return row;
  }

  if (ctrl.type === 'slider') {
    const numVal = typeof val === 'number' && Number.isFinite(val) ? val : ctrl.min ?? 0;
    const head = document.createElement('div');
    head.className = 'ctrl-head';
    const valSpan = document.createElement('span');
    valSpan.className = 'ctrl-val';
    valSpan.textContent = `${numVal}${ctrl.unit ?? ''}`;
    head.appendChild(labelEl);
    head.appendChild(valSpan);

    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'ctrl-range';
    input.min = String(ctrl.min ?? 0);
    input.max = String(ctrl.max ?? 100);
    input.step = String(ctrl.step ?? 1);
    input.value = String(numVal);
    input.disabled = offline;
    input.addEventListener('pointerdown', () => {
      pushUndoSnapshot();
    });
    input.addEventListener('input', () => {
      const next = Number(input.value);
      controlValues[ctrl.id] = next;
      valSpan.textContent = `${next}${ctrl.unit ?? ''}`;
      scheduleControlAction(ctrl.id, next, 90, false);
    });
    input.addEventListener('change', () => {
      const next = Number(input.value);
      controlValues[ctrl.id] = next;
      scheduleControlAction(ctrl.id, next, 0, false);
    });
    bindingsMap.set(ctrl.id, {
      syncValue: (nextVal) => {
        if (document.activeElement === input) return;
        const n = typeof nextVal === 'number' && Number.isFinite(nextVal) ? nextVal : Number(nextVal);
        if (Number.isFinite(n)) {
          input.value = String(n);
          valSpan.textContent = `${n}${ctrl.unit ?? ''}`;
        }
      },
      setDisabled: (isOffline) => {
        input.disabled = isOffline;
      },
    });
    row.appendChild(head);
    row.appendChild(input);
    return row;
  }

  if (ctrl.type === 'select') {
    row.classList.add('ctrl-row-inline');
    const select = document.createElement('select');
    select.className = 'ctrl-select';
    select.disabled = offline;
    for (const opt of ctrl.options ?? []) {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (String(val ?? '') === opt.value) o.selected = true;
      select.appendChild(o);
    }
    select.addEventListener('change', () => {
      pushUndoSnapshot();
      controlValues[ctrl.id] = select.value;
      scheduleControlAction(ctrl.id, select.value, 0, false);
    });
    bindingsMap.set(ctrl.id, {
      syncValue: (nextVal) => {
        if (document.activeElement === select) return;
        if (nextVal !== undefined && nextVal !== null) select.value = String(nextVal);
      },
      setDisabled: (isOffline) => {
        select.disabled = isOffline;
      },
    });
    row.appendChild(labelEl);
    row.appendChild(select);
    return row;
  }

  if (ctrl.type === 'toggle') {
    row.classList.add('ctrl-row-inline');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'ctrl-check';
    input.checked = Boolean(val);
    input.disabled = offline;
    input.addEventListener('change', () => {
      pushUndoSnapshot();
      controlValues[ctrl.id] = input.checked;
      scheduleControlAction(ctrl.id, input.checked, 0, false);
    });
    bindingsMap.set(ctrl.id, {
      syncValue: (nextVal) => {
        input.checked = Boolean(nextVal);
      },
      setDisabled: (isOffline) => {
        input.disabled = isOffline;
      },
    });
    row.appendChild(labelEl);
    row.appendChild(input);
    return row;
  }

  row.classList.add('ctrl-row-inline');
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'ctrl-text';
  input.value = typeof val === 'string' ? val : '';
  input.disabled = offline;
  input.addEventListener('change', () => {
    pushUndoSnapshot();
    controlValues[ctrl.id] = input.value;
    scheduleControlAction(ctrl.id, input.value, 0, false);
  });
  bindingsMap.set(ctrl.id, {
    syncValue: (nextVal) => {
      if (document.activeElement === input) return;
      if (typeof nextVal === 'string') input.value = nextVal;
    },
    setDisabled: (isOffline) => {
      input.disabled = isOffline;
    },
  });
  row.appendChild(labelEl);
  row.appendChild(input);
  return row;
}

// ---------- Card Mode Rendering ----------

function renderCardControls(): void {
  const controls = currentSnapshot.controls ?? [];
  if (controls.length === 0) {
    elControlsWrap.innerHTML = '';
    elControlsWrap.style.display = 'none';
    controlsDomKey = '';
    controlBindings.clear();
    return;
  }
  elControlsWrap.style.display = 'flex';
  const offline = !backendOnline;
  const nextKey = computeControlsSchemaKey(controls);

  if (nextKey === controlsDomKey && controlBindings.size > 0) {
    for (const ctrl of controls) {
      const binding = controlBindings.get(ctrl.id);
      if (!binding) continue;
      const val = controlValues[ctrl.id] !== undefined ? controlValues[ctrl.id] : ctrl.value;
      binding.syncValue(val);
      binding.setDisabled(offline, backendBusy);
    }
    return;
  }

  controlsDomKey = nextKey;
  controlBindings.clear();
  elControlsWrap.innerHTML = '';

  const buttonRow = document.createElement('div');
  buttonRow.className = 'ctrl-buttons';
  let hasButtons = false;

  for (const ctrl of controls) {
    const el = buildControlElement(ctrl, controlBindings, offline);
    if (ctrl.type === 'button') {
      hasButtons = true;
      buttonRow.appendChild(el);
    } else {
      elControlsWrap.appendChild(el);
    }
  }
  if (hasButtons) elControlsWrap.appendChild(buttonRow);
}

// ---------- Full 3-Pane Studio Rendering ----------

function renderStudioOutliner(): void {
  elStPartCount.textContent = String(sceneParts.length);
  elStPartList.innerHTML = '';
  const selected = glbViewport?.getSelectedPart() ?? null;

  for (const part of sceneParts) {
    const row = document.createElement('div');
    row.className = 'st-part-row';
    if (selected === part.name) row.classList.add('selected');

    const eye = document.createElement('button');
    eye.type = 'button';
    const vis = glbViewport ? glbViewport.isPartVisible(part.name) : part.visible;
    eye.className = vis ? 'st-part-eye' : 'st-part-eye off';
    eye.textContent = vis ? '●' : '○';
    eye.title = vis ? 'Hide part' : 'Show part';
    eye.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextVis = !glbViewport?.isPartVisible(part.name);
      glbViewport?.setPartVisible(part.name, nextVis);
      renderStudioOutliner();
    });

    const name = document.createElement('span');
    name.className = 'st-part-name';
    name.textContent = part.name;
    name.title = `${part.name} (${part.materialName})`;

    const tris = document.createElement('span');
    tris.className = 'st-part-tris';
    tris.textContent = part.triangles >= 1000 ? `${(part.triangles / 1000).toFixed(1)}k` : String(part.triangles);

    row.addEventListener('click', () => {
      const nextSel = glbViewport?.getSelectedPart() === part.name ? null : part.name;
      glbViewport?.setSelectedPart(nextSel);
      renderStudioOutliner();
    });

    row.appendChild(eye);
    row.appendChild(name);
    row.appendChild(tris);
    elStPartList.appendChild(row);
  }

  elStBtnAttachCtx.style.display = canUpdateModelContext && selected ? 'block' : 'none';
  if (selected) {
    elStBtnAttachCtx.textContent = `Ask AI: ${selected}`;
  }
}

function renderStudioInspector(forceRebuild = false): void {
  const controls = currentSnapshot.controls ?? [];
  const offline = !backendOnline;
  const tabControls = controls.filter((c) => normalizeControlSection(c.section, c.type) === activeStudioTab);

  const filesKey = JSON.stringify(currentSnapshot.files ?? []);
  const metricsKey = activeLayout === 'studio_data' ? '' : JSON.stringify(currentSnapshot.metrics ?? []);
  const schemaKey = `${activeLayout}:${activeStudioTab}:${computeControlsSchemaKey(tabControls)}:${activeStudioTab === 'render' ? filesKey : ''}:${activeStudioTab === 'design' ? metricsKey : ''}`;

  if (!forceRebuild && schemaKey === studioDomKey && !(activeLayout === 'studio_3d' && activeStudioTab === 'light')) {
    for (const ctrl of tabControls) {
      const binding = studioBindings.get(ctrl.id);
      if (!binding) continue;
      const val = controlValues[ctrl.id] !== undefined ? controlValues[ctrl.id] : ctrl.value;
      binding.syncValue(val);
      binding.setDisabled(offline, backendBusy);
    }
    return;
  }

  studioDomKey = schemaKey;
  studioBindings.clear();
  elStInspectorBody.innerHTML = '';

  // Built-in instant 120 FPS Host-GPU Studio Lighting Rig on Light tab (3D Studio only)
  if (activeLayout === 'studio_3d' && activeStudioTab === 'light') {
    const rigLabel = document.createElement('div');
    rigLabel.className = 'st-section-label';
    rigLabel.textContent = 'Viewport Environment (120 FPS)';
    elStInspectorBody.appendChild(rigLabel);

    const rigGrid = document.createElement('div');
    rigGrid.className = 'st-cards-grid';
    const currentRig = glbViewport?.getLightingPreset() ?? 'studio';
    const rigs: Array<{ id: ViewportLightingPreset; name: string; tag: string }> = [
      { id: 'studio', name: 'Softbox', tag: 'Keynote Dark' },
      { id: 'warm', name: 'Gallery', tag: '2700K Warm' },
      { id: 'rim', name: 'Neon Rim', tag: 'High Contrast' },
      { id: 'daylight', name: 'Daylight', tag: 'Bright Studio' },
    ];
    for (const r of rigs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-preset-card';
      if (currentRig === r.id) b.classList.add('active');
      const n = document.createElement('span');
      n.className = 'st-preset-name';
      n.textContent = r.name;
      const t = document.createElement('span');
      t.className = 'st-preset-tag';
      t.textContent = r.tag;
      b.appendChild(n);
      b.appendChild(t);
      b.addEventListener('click', () => {
        glbViewport?.setLightingPreset(r.id);
        renderStudioInspector(true);
      });
      rigGrid.appendChild(b);
    }
    elStInspectorBody.appendChild(rigGrid);

    const expRow = document.createElement('div');
    expRow.className = 'ctrl-row';
    const expHead = document.createElement('div');
    expHead.className = 'ctrl-head';
    const expLbl = document.createElement('label');
    expLbl.className = 'ctrl-label';
    expLbl.textContent = 'Exposure';
    const expVal = document.createElement('span');
    expVal.className = 'ctrl-val';
    expVal.textContent = `${lightExposureValue.toFixed(2)}×`;
    expHead.appendChild(expLbl);
    expHead.appendChild(expVal);
    const expInput = document.createElement('input');
    expInput.type = 'range';
    expInput.className = 'ctrl-range';
    expInput.min = '0.5';
    expInput.max = '1.7';
    expInput.step = '0.05';
    expInput.value = String(lightExposureValue);
    expInput.addEventListener('input', () => {
      lightExposureValue = Number(expInput.value);
      expVal.textContent = `${lightExposureValue.toFixed(2)}×`;
      glbViewport?.setLightExposure(lightExposureValue);
    });
    expRow.appendChild(expHead);
    expRow.appendChild(expInput);
    elStInspectorBody.appendChild(expRow);
  }

  for (const ctrl of tabControls) {
    const el = buildControlElement(ctrl, studioBindings, offline);
    if (ctrl.type === 'button') {
      el.style.width = '100%';
    }
    elStInspectorBody.appendChild(el);
  }

  // Mini engineering metrics on Design tab (skipped in studio_data where KPIs live in top strip)
  if (activeLayout !== 'studio_data' && activeStudioTab === 'design' && (currentSnapshot.metrics?.length ?? 0) > 0) {
    const mGrid = document.createElement('div');
    mGrid.className = 'st-metrics-mini';
    for (const m of (currentSnapshot.metrics ?? []).slice(0, 4)) {
      const cell = document.createElement('div');
      cell.className = 'st-metric-mini';
      const lbl = document.createElement('div');
      lbl.className = 'metric-label';
      lbl.textContent = m.label;
      const val = document.createElement('div');
      val.className = 'metric-value';
      val.textContent = m.value;
      cell.appendChild(lbl);
      cell.appendChild(val);
      mGrid.appendChild(cell);
    }
    elStInspectorBody.appendChild(mGrid);
  }

  // Output files summary on Export tab (click to reveal directly in host Finder / File Manager)
  if (activeStudioTab === 'render' && (currentSnapshot.files?.length ?? 0) > 0) {
    const fLabel = document.createElement('div');
    fLabel.className = 'st-section-label';
    fLabel.textContent = 'Workspace Deliverables';
    elStInspectorBody.appendChild(fLabel);

    const list = document.createElement('div');
    list.className = 'st-export-list';
    for (const f of currentSnapshot.files ?? []) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'st-file-row';
      row.title = backendOnline ? `Reveal ${f.path} in Finder` : f.path;
      row.disabled = !backendOnline;
      const title = document.createElement('span');
      title.className = 'st-file-name';
      title.textContent = f.title || basenameOf(f.path);
      const sz = document.createElement('span');
      sz.className = 'st-file-size';
      sz.textContent = formatBytes(f.sizeBytes) ? `${formatBytes(f.sizeBytes)} ↗` : '↗';
      row.addEventListener('click', () => {
        void callBackendRpc('reveal', { path: f.path }).then((r) => {
          currentSnapshot = {
            ...currentSnapshot,
            statusText: r.ok ? `Revealed ${basenameOf(f.path)} in Finder` : r.error || 'Reveal failed',
          };
          renderChrome();
        });
      });
      row.appendChild(title);
      row.appendChild(sz);
      list.appendChild(row);
    }
    elStInspectorBody.appendChild(list);
  }
}

function renderStudioChrome(): void {
  elCardRoot.classList.add('hidden');
  elStudioRoot.classList.add('active');

  const is3d = activeLayout === 'studio_3d';
  const isMedia = activeLayout === 'studio_media';
  const isData = activeLayout === 'studio_data';
  const defaultTitle = isMedia ? 'Hi0 Media Studio' : isData ? 'Hi0 Data Studio' : 'Hi0 3D Studio';

  elStTitle.textContent = currentSnapshot.title?.trim() || defaultTitle;
  elStDot.className = 'dot';
  if (backendOnline) {
    elStDot.classList.add('dot-live');
    elStBadge.textContent = backendBusy ? 'Syncing' : 'Live';
  } else {
    elStDot.classList.add('dot-snapshot');
    elStBadge.textContent = 'Snapshot';
  }

  // Update inspector tab titles for active studio modality
  const tabLabels =
    STUDIO_TAB_LABELS[
      isMedia ? 'studio_media' : isData ? 'studio_data' : 'studio_3d'
    ];
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('.st-tab'))) {
    const key = b.dataset.tab as StudioTab | undefined;
    if (key && tabLabels[key]) b.textContent = tabLabels[key];
  }

  elStTools3d.style.display = is3d ? 'flex' : 'none';
  elStToolsMedia.style.display = isMedia ? 'flex' : 'none';
  elStToolsData.style.display = isData ? 'flex' : 'none';

  elStBtnOutliner.style.display = is3d ? 'inline-flex' : 'none';
  elStOutliner.style.display = is3d ? 'flex' : 'none';
  if (is3d) {
    elStOutliner.classList.toggle('collapsed', !outlinerOpen);
    elStOutliner.classList.toggle('force-open', outlinerOpen);
  }

  // Stage switching
  elStMediaStage.style.display = isMedia ? 'block' : 'none';
  elStDataStage.style.display = isData ? 'block' : 'none';

  if (is3d) {
    const hasImg = Boolean(currentSnapshot.previewDataUrl);
    const show3d = has3dLoaded && activeVisualMode === '3d';
    elStCanvas.style.display = show3d ? 'block' : 'none';
    elStGizmo.style.display = show3d ? 'block' : 'none';
    elStRenderImg.style.display = !show3d && hasImg ? 'block' : 'none';
    if (hasImg && currentSnapshot.previewDataUrl && elStRenderImg.src !== currentSnapshot.previewDataUrl) {
      elStRenderImg.src = currentSnapshot.previewDataUrl;
    }

    elStView3d.classList.toggle('active', show3d);
    elStViewRender.classList.toggle('active', !show3d);
    elStViewRender.style.display = hasImg ? 'inline-block' : 'none';

    const shade: ViewportShadingMode = glbViewport?.getShadingMode() ?? 'studio';
    elStShadeStudio.classList.toggle('active', shade === 'studio');
    elStShadeClay.classList.toggle('active', shade === 'clay');
    elStShadeWire.classList.toggle('active', shade === 'wire');
    elStBtnSpin.classList.toggle('active', Boolean(glbViewport?.getAutoSpin()));

    if (show3d) glbViewport?.requestRender();
    renderStudioOutliner();
  } else {
    elStCanvas.style.display = 'none';
    elStGizmo.style.display = 'none';
    elStRenderImg.style.display = 'none';
  }

  if (isMedia) {
    const mv = ensureMediaViewport();
    mv.setImages(
      currentSnapshot.previewDataUrl,
      currentSnapshot.beforePreviewDataUrl,
      currentSnapshot.mediaMeta,
    );
    mv.requestRender();
    syncMediaToolbar();
  }

  if (isData) {
    const dv = ensureDataViewport();
    dv.setData({
      metrics: currentSnapshot.metrics,
      chart: currentSnapshot.chart ?? null,
      table: currentSnapshot.table ?? null,
    });
    dv.requestRender();
    syncDataToolbar();
  }

  elStBtnUndo.disabled = !backendOnline || undoStack.length === 0;
  elStBtnRedo.disabled = !backendOnline || redoStack.length === 0;

  elStBusy.style.display = backendBusy ? 'flex' : 'none';
  elStStatusText.textContent =
    currentSnapshot.statusText?.trim() || currentSnapshot.subtitle?.trim() || 'Ready';

  updateHudStats();
  renderStudioInspector(false);
}

function renderChrome(): void {
  if (studioMode) {
    renderStudioChrome();
    return;
  }
  elStudioRoot.classList.remove('active');
  elCardRoot.classList.remove('hidden');

  elTitle.textContent = currentSnapshot.title?.trim() || 'Hi0 Preview';
  const sub = currentSnapshot.subtitle?.trim() || '';
  elSubtitle.textContent = sub;
  elSubtitle.style.display = sub ? 'block' : 'none';

  const isHybrid = currentSnapshot.kind === 'hybrid_app' || Boolean(currentSnapshot.hasBackend);
  elDot.className = 'dot';
  if (isHybrid && backendOnline) {
    elDot.classList.add('dot-live');
    elBadge.textContent = backendBusy ? 'Updating' : 'Live';
  } else if (isHybrid) {
    elDot.classList.add('dot-snapshot');
    elBadge.textContent = 'Snapshot';
  } else {
    elDot.classList.add('dot-preview');
    elBadge.textContent = 'Preview';
  }

  const openHref = currentSnapshot.openUrl || (backendOnline ? backendMeta?.httpUrl : undefined);
  elBtnOpen.style.display = canOpenLinks && openHref ? 'inline-flex' : 'none';

  const hasImg = Boolean(currentSnapshot.previewDataUrl);
  const show3d = has3dLoaded && activeVisualMode === '3d';
  const showAnyVisual = has3dLoaded || hasImg;

  if (showAnyVisual) {
    elVisualWrap.style.display = 'flex';
    elVisualWrap.classList.toggle('mode-3d', show3d);
    elVisual3d.style.display = show3d ? 'block' : 'none';
    elVisualImg.style.display = !show3d && hasImg ? 'block' : 'none';
    if (hasImg && currentSnapshot.previewDataUrl && elVisualImg.src !== currentSnapshot.previewDataUrl) {
      elVisualImg.src = currentSnapshot.previewDataUrl;
    }

    elHudView.style.display = has3dLoaded && hasImg ? 'inline-flex' : 'none';
    elBtnView3d.classList.toggle('active', show3d);
    elBtnViewRender.classList.toggle('active', !show3d);

    elHudShade.style.display = show3d ? 'inline-flex' : 'none';
    const shade: ViewportShadingMode = glbViewport?.getShadingMode() ?? 'studio';
    elBtnShadeStudio.classList.toggle('active', shade === 'studio');
    elBtnShadeClay.classList.toggle('active', shade === 'clay');
    elBtnShadeWire.classList.toggle('active', shade === 'wire');
    elBtnSpin.classList.toggle('active', Boolean(glbViewport?.getAutoSpin()));

    updateHudStats();
    if (show3d) glbViewport?.requestRender();
    elVisualBusy.style.display = backendBusy ? 'flex' : 'none';
  } else {
    elVisualWrap.style.display = 'none';
    elVisualWrap.classList.remove('mode-3d');
    elHudView.style.display = 'none';
    elHudShade.style.display = 'none';
    elHudStats.style.display = 'none';
  }

  const note = currentSnapshot.previewNote?.trim() || '';
  elPreviewNote.textContent = note;
  elPreviewNote.style.display = note ? 'block' : 'none';

  const metrics = currentSnapshot.metrics ?? [];
  elMetrics.innerHTML = '';
  if (metrics.length > 0) {
    elMetrics.style.display = 'grid';
    for (const m of metrics.slice(0, 6)) {
      const cell = document.createElement('div');
      cell.className = 'metric';
      const lbl = document.createElement('div');
      lbl.className = 'metric-label';
      lbl.textContent = m.label;
      const val = document.createElement('div');
      val.className = 'metric-value';
      val.textContent = m.value;
      cell.appendChild(lbl);
      cell.appendChild(val);
      if (m.delta) {
        const d = document.createElement('div');
        d.className = 'metric-delta';
        d.textContent = m.delta;
        cell.appendChild(d);
      }
      elMetrics.appendChild(cell);
    }
  } else {
    elMetrics.style.display = 'none';
  }

  renderCardControls();

  const md = currentSnapshot.markdown?.trim() || '';
  if (md) {
    elMarkdown.style.display = 'block';
    renderSafeMarkdown(elMarkdown, md);
  } else {
    elMarkdown.style.display = 'none';
    elMarkdown.innerHTML = '';
  }

  const files = currentSnapshot.files ?? [];
  elFiles.innerHTML = '';
  if (files.length > 0) {
    elFiles.style.display = 'flex';
    for (const f of files.slice(0, 8)) {
      const chip = document.createElement('span');
      chip.className = 'file-chip';
      chip.title = f.path;
      const sz = formatBytes(f.sizeBytes);
      chip.textContent = sz ? `${f.title || basenameOf(f.path)} · ${sz}` : f.title || basenameOf(f.path);
      elFiles.appendChild(chip);
    }
  } else {
    elFiles.style.display = 'none';
  }

  const statusText = currentSnapshot.statusText?.trim() || '';
  elStatusFoot.textContent = statusText;
  elStatusFoot.style.display = statusText ? 'block' : 'none';
}

// ---------- Lifecycle & Event Wiring ----------

async function loadLiveModelIfConfigured(): Promise<void> {
  if (!backendOnline || !backendMeta?.modelPath || !backendMeta?.token) return;
  backendBusy = true;
  renderChrome();
  try {
    const res = await callBackendRpc('model');
    if (res.ok && res.data && typeof res.data.modelBase64 === 'string' && res.data.modelBase64.length > 0) {
      if (loadGlbBase64(res.data.modelBase64, false)) {
        activeVisualMode = '3d';
      }
    }
  } finally {
    backendBusy = false;
    renderChrome();
  }
}

async function probeBackend(): Promise<void> {
  if (probeInFlight) return;
  if (!backendMeta?.token) {
    backendOnline = false;
    renderChrome();
    return;
  }
  probeInFlight = true;
  try {
    const res = await callBackendRpc('health');
    backendOnline = res.ok;
    if (res.ok) {
      if (currentSnapshot.statusText?.startsWith('Offline:')) {
        currentSnapshot = { ...currentSnapshot, statusText: '' };
      }
    } else if (res.error) {
      currentSnapshot = {
        ...currentSnapshot,
        statusText: `Offline: ${res.error}`,
      };
    }
  } finally {
    probeInFlight = false;
    renderChrome();
  }
  if (backendOnline && backendMeta?.modelPath && !has3dLoaded) {
    void loadLiveModelIfConfigured();
  }
}

function ingestToolResult(result: unknown): void {
  if (!result || typeof result !== 'object') return;
  const obj = result as Record<string, unknown>;
  const meta = obj._meta as Record<string, unknown> | undefined;
  const presentMeta = meta?.['hi0/present'] as PresentBackendMeta | undefined;
  if (presentMeta && typeof presentMeta === 'object') {
    backendMeta = presentMeta;
  }

  const sc = obj.structuredContent as PresentSnapshot | undefined;
  if (sc && typeof sc === 'object') {
    currentSnapshot = { ...sc };
    activeLayout = resolveStudioLayout(sc);
    studioMode = activeLayout !== 'card';
    const nextValues: Record<string, unknown> = { ...(sc.state ?? {}) };
    for (const c of sc.controls ?? []) {
      if (nextValues[c.id] === undefined && c.value !== undefined) {
        nextValues[c.id] = c.value;
      }
    }
    controlValues = nextValues;
    undoStack.length = 0;
    redoStack.length = 0;
    if (typeof sc.modelBase64 === 'string' && sc.modelBase64.length > 0) {
      if (loadGlbBase64(sc.modelBase64, false)) {
        activeVisualMode = '3d';
      }
    }
  }

  renderChrome();
  if (backendMeta?.token && currentSnapshot.hasBackend) {
    void probeBackend();
  }
}

// Card mode listeners
elBadge.style.cursor = 'pointer';
elBadge.addEventListener('click', () => {
  if (backendMeta?.token && currentSnapshot.hasBackend) void probeBackend();
});
elBtnView3d.addEventListener('click', () => {
  if (!has3dLoaded) return;
  activeVisualMode = '3d';
  renderChrome();
});
elBtnViewRender.addEventListener('click', () => {
  if (!currentSnapshot.previewDataUrl) return;
  activeVisualMode = 'render';
  renderChrome();
});
const setShade = (mode: ViewportShadingMode) => {
  glbViewport?.setShadingMode(mode);
  renderChrome();
};
elBtnShadeStudio.addEventListener('click', () => setShade('studio'));
elBtnShadeClay.addEventListener('click', () => setShade('clay'));
elBtnShadeWire.addEventListener('click', () => setShade('wire'));
elBtnSpin.addEventListener('click', () => {
  if (!glbViewport) return;
  glbViewport.setAutoSpin(!glbViewport.getAutoSpin());
  renderChrome();
});
elBtnOpen.addEventListener('click', () => {
  const href = currentSnapshot.openUrl || backendMeta?.httpUrl;
  if (href) void app.openLink({ url: href });
});

// Studio 3-pane listeners
elStBadgeWrap.style.cursor = 'pointer';
elStBadgeWrap.addEventListener('click', () => {
  if (backendMeta?.token && currentSnapshot.hasBackend) void probeBackend();
});
elStBtnOutliner.addEventListener('click', () => {
  outlinerOpen = !outlinerOpen;
  renderChrome();
});
elStView3d.addEventListener('click', () => {
  if (!has3dLoaded) return;
  activeVisualMode = '3d';
  renderChrome();
});
elStViewRender.addEventListener('click', () => {
  if (!currentSnapshot.previewDataUrl) return;
  activeVisualMode = 'render';
  renderChrome();
});
elStShadeStudio.addEventListener('click', () => setShade('studio'));
elStShadeClay.addEventListener('click', () => setShade('clay'));
elStShadeWire.addEventListener('click', () => setShade('wire'));
elStBtnSpin.addEventListener('click', () => {
  if (!glbViewport) return;
  glbViewport.setAutoSpin(!glbViewport.getAutoSpin());
  renderChrome();
});

for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cam]'))) {
  btn.addEventListener('click', () => {
    const preset = btn.dataset.cam as ViewportCameraPreset;
    if (activeVisualMode !== '3d' && has3dLoaded) activeVisualMode = '3d';
    glbViewport?.setCameraPreset(preset);
    renderChrome();
  });
}

// Media Studio toolbar listeners
for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mv-cmp]'))) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mvCmp as MediaCompareMode;
    ensureMediaViewport().setCompareMode(mode);
    syncMediaToolbar();
  });
}
for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mv-crop]'))) {
  btn.addEventListener('click', () => {
    const crop = btn.dataset.mvCrop as MediaCropGuide;
    ensureMediaViewport().setCropGuide(crop);
    syncMediaToolbar();
  });
}
for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mv-zoom]'))) {
  btn.addEventListener('click', () => {
    const zoom = btn.dataset.mvZoom as MediaZoomPreset;
    ensureMediaViewport().setZoomPreset(zoom);
    syncMediaToolbar();
  });
}
elStMvHist.addEventListener('click', () => {
  const mv = ensureMediaViewport();
  mv.setShowHistogram(!mv.getShowHistogram());
  syncMediaToolbar();
});
const setHoldOrig = (on: boolean) => {
  elStMvHold.classList.toggle('active', on);
  ensureMediaViewport().setHoldBefore(on);
};
elStMvHold.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  setHoldOrig(true);
});
elStMvHold.addEventListener('pointerup', () => setHoldOrig(false));
elStMvHold.addEventListener('pointerleave', () => setHoldOrig(false));
elStMvHold.addEventListener('pointercancel', () => setHoldOrig(false));

// Data Studio toolbar listeners
for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-dv-view]'))) {
  btn.addEventListener('click', () => {
    const view = btn.dataset.dvView as DataViewMode;
    ensureDataViewport().setViewMode(view);
    syncDataToolbar();
  });
}
for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-dv-chart]'))) {
  btn.addEventListener('click', () => {
    const cType = btn.dataset.dvChart as DataChartType;
    ensureDataViewport().setChartType(cType);
    syncDataToolbar();
  });
}
elStDvAskAi.addEventListener('click', () => {
  const sel = dataViewport?.getSelectedRow();
  if (!sel || !canUpdateModelContext) return;
  const summary = JSON.stringify({
    studio: currentSnapshot.title,
    selectedRowIndex: sel.index,
    selectedRow: sel.row,
    assumptions: controlValues,
  });
  void app
    .updateModelContext({
      content: [{ type: 'text', text: `Selected data row in Hi0 Studio: ${summary}` }],
    })
    .then(() => {
      currentSnapshot = {
        ...currentSnapshot,
        statusText: `Attached row #${sel.index + 1} context to your next chat message`,
      };
      renderChrome();
    })
    .catch(() => undefined);
});

for (const tabBtn of Array.from(document.querySelectorAll<HTMLButtonElement>('.st-tab'))) {
  tabBtn.addEventListener('click', () => {
    const tab = tabBtn.dataset.tab as StudioTab;
    if (!tab || tab === activeStudioTab) return;
    activeStudioTab = tab;
    for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('.st-tab'))) {
      b.classList.toggle('active', b.dataset.tab === tab);
    }
    renderStudioInspector(true);
  });
}

elStBtnUndo.addEventListener('click', () => {
  const prev = undoStack.pop();
  if (!prev) return;
  redoStack.push({ ...controlValues });
  controlValues = { ...prev };
  renderStudioInspector(false);
  void triggerBackendAction('__restore__', prev, false);
});

elStBtnRedo.addEventListener('click', () => {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push({ ...controlValues });
  controlValues = { ...next };
  renderStudioInspector(false);
  void triggerBackendAction('__restore__', next, false);
});

elStBtnAttachCtx.addEventListener('click', () => {
  const partName = glbViewport?.getSelectedPart();
  if (!partName || !canUpdateModelContext) return;
  const part = sceneParts.find((p) => p.name === partName);
  const summary = JSON.stringify({
    studio: currentSnapshot.title,
    selectedPart: partName,
    material: part?.materialName,
    triangles: part?.triangles,
    dimensionsMm: lastDimsMm,
    state: controlValues,
  });
  void app
    .updateModelContext({
      content: [
        {
          type: 'text',
          text: `Selected 3D part in Hi0 Studio: ${summary}`,
        },
      ],
    })
    .then(() => {
      currentSnapshot = {
        ...currentSnapshot,
        statusText: `Attached "${partName}" context to your next chat message`,
      };
      renderChrome();
    })
    .catch(() => undefined);
});

app.ontoolinput = (input) => {
  const args = (input as { arguments?: Record<string, unknown> } | undefined)?.arguments;
  if (args && typeof args.title === 'string' && !currentSnapshot.title) {
    currentSnapshot = { ...currentSnapshot, title: args.title };
    if (args.layout === 'studio_3d' || args.layout === 'studio_media' || args.layout === 'studio_data') {
      activeLayout = args.layout;
      studioMode = true;
    }
    renderChrome();
  }
};

app.ontoolresult = (result) => {
  ingestToolResult(result);
};

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
};

async function bootstrap(): Promise<void> {
  renderChrome();
  try {
    await app.connect();
    applyHostContext(app.getHostContext());
    const caps = app.getHostCapabilities();
    canCallServerTools = Boolean(caps?.serverTools !== undefined);
    canOpenLinks = Boolean(caps?.openLinks !== undefined);
    canUpdateModelContext = Boolean(caps?.updateModelContext !== undefined);
    renderChrome();
    if (backendMeta?.token && currentSnapshot.hasBackend && !backendOnline) {
      void probeBackend();
    }
  } catch {
    renderChrome();
  }
}

void bootstrap();
