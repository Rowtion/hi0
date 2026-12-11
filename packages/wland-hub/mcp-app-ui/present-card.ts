import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import { GlbViewport, type ViewportShadingMode } from './glb-viewport.js';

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
}

interface PresentControl {
  id: string;
  label: string;
  type: 'slider' | 'select' | 'toggle' | 'button' | 'text';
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
  title?: string;
  subtitle?: string;
  previewDataUrl?: string;
  modelBase64?: string;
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
  mimeType?: string;
  previewDataUrl?: string;
  modelBase64?: string;
  viewMode?: '3d' | 'render';
  subtitle?: string;
  markdown?: string;
  metrics?: PresentMetric[];
  files?: PresentFile[];
  state?: Record<string, unknown>;
  statusText?: string;
}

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

const app = new App({ name: 'Hi0 Present', version: '0.3.0' }, {});

let currentSnapshot: PresentSnapshot = {};
let backendMeta: PresentBackendMeta | null = null;
let backendOnline = false;
let backendBusy = false;
let canCallServerTools = true;
let canOpenLinks = false;
let controlValues: Record<string, unknown> = {};
let controlsDomKey = '';
let latestActionSeq = 0;
let probeInFlight = false;
let glbViewport: GlbViewport | null = null;
let glbInitFailed = false;
let has3dLoaded = false;
let activeVisualMode: '3d' | 'render' = 'render';
let lastModelTriangles = 0;
let lastModelFps = 0;
const debounceTimers = new Map<string, number>();

interface ControlBinding {
  syncValue: (val: unknown) => void;
  setDisabled: (offline: boolean, busy: boolean) => void;
}
const controlBindings = new Map<string, ControlBinding>();

function formatTriCount(tris: number): string {
  if (tris >= 1000) return `${(tris / 1000).toFixed(1)}k tris`;
  return `${tris} tris`;
}

function updateHudStats(): void {
  if (!has3dLoaded || activeVisualMode !== '3d') {
    elHudStats.style.display = 'none';
    return;
  }
  const parts: string[] = [];
  if (lastModelFps > 0) parts.push(`${lastModelFps} FPS`);
  if (lastModelTriangles > 0) parts.push(formatTriCount(lastModelTriangles));
  elHudStats.textContent = parts.join(' · ');
  elHudStats.style.display = parts.length > 0 ? 'block' : 'none';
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
  if (glbViewport) return glbViewport;
  if (glbInitFailed) return null;
  try {
    glbViewport = new GlbViewport(elVisual3d, {
      onStats: ({ fps, triangles }) => {
        lastModelFps = fps;
        lastModelTriangles = triangles;
        updateHudStats();
      },
    });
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

async function callBackendRpc(
  kind: 'health' | 'action' | 'model',
  payload?: Record<string, unknown>,
): Promise<{ ok: boolean; data?: BackendActionReply; error?: string }> {
  const token = backendMeta?.token;
  if (!token) {
    return { ok: false, error: 'Backend offline' };
  }

  // Primary path: direct Hub scoped HTTP proxy (fast, low-latency for sliders & live GLB)
  if (backendMeta?.httpUrl) {
    try {
      const endpoint =
        kind === 'health'
          ? `${backendMeta.httpUrl}/api/mcp-app-proxy/health`
          : kind === 'model'
            ? `${backendMeta.httpUrl}/api/mcp-app-proxy/model`
            : `${backendMeta.httpUrl}/api/mcp-app-proxy/action`;
      const res = await fetch(endpoint, {
        method: kind === 'action' ? 'POST' : 'GET',
        headers: {
          'X-Hi0-Present-Token': token,
          ...(kind === 'action' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(kind === 'action' ? { body: JSON.stringify(payload ?? {}) } : {}),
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

async function triggerBackendAction(controlId: string, value: unknown): Promise<void> {
  if (!backendOnline || !backendMeta?.token) return;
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

function scheduleControlAction(controlId: string, value: unknown, delayMs: number): void {
  const existing = debounceTimers.get(controlId);
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  if (delayMs <= 0) {
    debounceTimers.delete(controlId);
    void triggerBackendAction(controlId, value);
    return;
  }
  const timer = window.setTimeout(() => {
    debounceTimers.delete(controlId);
    void triggerBackendAction(controlId, value);
  }, delayMs);
  debounceTimers.set(controlId, timer);
}

function computeControlsSchemaKey(controls: PresentControl[]): string {
  return JSON.stringify(
    controls.map((c) => ({
      id: c.id,
      type: c.type,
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

function renderControls(): void {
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
    const val = controlValues[ctrl.id] !== undefined ? controlValues[ctrl.id] : ctrl.value;

    if (ctrl.type === 'button') {
      hasButtons = true;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = ctrl.primary ? 'btn btn-primary' : 'btn';
      btn.textContent = ctrl.label;
      btn.disabled = offline || backendBusy;
      btn.addEventListener('click', () => {
        scheduleControlAction(ctrl.id, true, 0);
      });
      controlBindings.set(ctrl.id, {
        syncValue: () => {},
        setDisabled: (isOffline, isBusy) => {
          btn.disabled = isOffline || isBusy;
        },
      });
      buttonRow.appendChild(btn);
      continue;
    }

    const row = document.createElement('div');
    row.className = 'ctrl-row';

    const labelEl = document.createElement('label');
    labelEl.className = 'ctrl-label';
    labelEl.textContent = ctrl.label;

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
      input.addEventListener('input', () => {
        const next = Number(input.value);
        controlValues[ctrl.id] = next;
        valSpan.textContent = `${next}${ctrl.unit ?? ''}`;
        scheduleControlAction(ctrl.id, next, 90);
      });
      input.addEventListener('change', () => {
        const next = Number(input.value);
        controlValues[ctrl.id] = next;
        scheduleControlAction(ctrl.id, next, 0);
      });

      controlBindings.set(ctrl.id, {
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
    } else if (ctrl.type === 'select') {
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
        controlValues[ctrl.id] = select.value;
        scheduleControlAction(ctrl.id, select.value, 0);
      });
      controlBindings.set(ctrl.id, {
        syncValue: (nextVal) => {
          if (document.activeElement === select) return;
          if (nextVal !== undefined && nextVal !== null) {
            select.value = String(nextVal);
          }
        },
        setDisabled: (isOffline) => {
          select.disabled = isOffline;
        },
      });
      row.appendChild(labelEl);
      row.appendChild(select);
    } else if (ctrl.type === 'toggle') {
      row.classList.add('ctrl-row-inline');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'ctrl-check';
      input.checked = Boolean(val);
      input.disabled = offline;
      input.addEventListener('change', () => {
        controlValues[ctrl.id] = input.checked;
        scheduleControlAction(ctrl.id, input.checked, 0);
      });
      controlBindings.set(ctrl.id, {
        syncValue: (nextVal) => {
          input.checked = Boolean(nextVal);
        },
        setDisabled: (isOffline) => {
          input.disabled = isOffline;
        },
      });
      row.appendChild(labelEl);
      row.appendChild(input);
    } else if (ctrl.type === 'text') {
      row.classList.add('ctrl-row-inline');
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'ctrl-text';
      input.value = typeof val === 'string' ? val : '';
      input.disabled = offline;
      input.addEventListener('change', () => {
        controlValues[ctrl.id] = input.value;
        scheduleControlAction(ctrl.id, input.value, 0);
      });
      controlBindings.set(ctrl.id, {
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
    }

    elControlsWrap.appendChild(row);
  }

  if (hasButtons) {
    elControlsWrap.appendChild(buttonRow);
  }
}

function renderChrome(): void {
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

  // Visual preview (3D WebGL2 PBR viewport and/or 2D raytraced/snapshot image)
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

    // Top-left 3D / Render switcher appears whenever BOTH live 3D and a 2D render exist
    elHudView.style.display = has3dLoaded && hasImg ? 'inline-flex' : 'none';
    elBtnView3d.classList.toggle('active', show3d);
    elBtnViewRender.classList.toggle('active', !show3d);

    // Bottom-left shading & spin pills appear in 3D mode
    elHudShade.style.display = show3d ? 'inline-flex' : 'none';
    const shade: ViewportShadingMode = glbViewport?.getShadingMode() ?? 'studio';
    elBtnShadeStudio.classList.toggle('active', shade === 'studio');
    elBtnShadeClay.classList.toggle('active', shade === 'clay');
    elBtnShadeWire.classList.toggle('active', shade === 'wire');
    elBtnSpin.classList.toggle('active', Boolean(glbViewport?.getAutoSpin()));

    updateHudStats();
    if (show3d) {
      glbViewport?.requestRender();
    }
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

  // Metrics strip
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

  // Controls
  renderControls();

  // Markdown
  const md = currentSnapshot.markdown?.trim() || '';
  if (md) {
    elMarkdown.style.display = 'block';
    renderSafeMarkdown(elMarkdown, md);
  } else {
    elMarkdown.style.display = 'none';
    elMarkdown.innerHTML = '';
  }

  // Files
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

elBadge.style.cursor = 'pointer';
elBadge.title = 'Click to refresh backend connection';
elBadge.addEventListener('click', () => {
  if (backendMeta?.token && currentSnapshot.hasBackend) {
    void probeBackend();
  }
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
    const nextValues: Record<string, unknown> = { ...(sc.state ?? {}) };
    for (const c of sc.controls ?? []) {
      if (nextValues[c.id] === undefined && c.value !== undefined) {
        nextValues[c.id] = c.value;
      }
    }
    controlValues = nextValues;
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

elBtnOpen.addEventListener('click', () => {
  const href = currentSnapshot.openUrl || backendMeta?.httpUrl;
  if (href) {
    void app.openLink({ url: href });
  }
});

app.ontoolinput = (input) => {
  const args = (input as { arguments?: Record<string, unknown> } | undefined)?.arguments;
  if (args && typeof args.title === 'string' && !currentSnapshot.title) {
    currentSnapshot = { ...currentSnapshot, title: args.title };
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
    renderChrome();
    if (backendMeta?.token && currentSnapshot.hasBackend && !backendOnline) {
      void probeBackend();
    }
  } catch {
    renderChrome();
  }
}

void bootstrap();
