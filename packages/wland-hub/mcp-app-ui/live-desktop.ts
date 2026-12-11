import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import {
  basenameOf,
  callPresentProxyRpc,
  formatBytes,
  postBridgeInit,
  renderFallbackSnapshot,
  wireStudioIframeBridge,
  type ActiveStudioPayload,
  type PresentAppMeta,
} from './studio-bridge.js';

interface ViewerGrantMeta {
  wsUrl?: string;
  httpUrl?: string;
  token?: string;
  expiresAt?: number;
  controlState?: string;
  epoch?: number;
}

interface WindowBadge {
  id: string;
  title: string;
  appId?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  focused?: boolean;
  maximized?: boolean;
  order?: number;
}

interface ViewerStateSnapshot {
  controlState: 'AGENT_CONTROL' | 'AWAITING_HUMAN' | 'HUMAN_TAKEOVER' | 'PAUSED' | string;
  epoch: number;
  locked: boolean;
  takeoverReason?: string | null;
  takeoverKind?: string | null;
  activePhase?: string | null;
  vmRunning?: boolean;
  waylandReady?: boolean;
  width?: number;
  height?: number;
  windows?: WindowBadge[];
  pinnedWindowId?: string | null;
  viewer?: ViewerGrantMeta;
}

interface FrameToolPayload {
  ok?: boolean;
  unchanged?: boolean;
  hasWindow?: boolean;
  commitSeq?: number;
  width?: number;
  height?: number;
  offsetX?: number;
  offsetY?: number;
  windowId?: string | null;
  dataBase64?: string;
  mimeType?: string;
  state?: ViewerStateSnapshot;
  viewer?: ViewerGrantMeta;
}

const elDot = document.getElementById('status-dot') as HTMLSpanElement;
const elStatusLabel = document.getElementById('status-label') as HTMLSpanElement;
const elSubLabel = document.getElementById('sub-label') as HTMLSpanElement;
const elModeSeg = document.getElementById('stage-mode-seg') as HTMLDivElement;
const elModeStudio = document.getElementById('btn-mode-studio') as HTMLButtonElement;
const elModeDesktop = document.getElementById('btn-mode-desktop') as HTMLButtonElement;
const elWindows = document.getElementById('window-pills') as HTMLDivElement;
const elBtnTakeover = document.getElementById('btn-takeover') as HTMLButtonElement;
const elBtnStudioFiles = document.getElementById('btn-studio-files') as HTMLButtonElement;
const elStudioFilesMenu = document.getElementById('studio-files-menu') as HTMLDivElement;
const elBtnStudioClose = document.getElementById('btn-studio-close') as HTMLButtonElement;
const elBtnOpen = document.getElementById('btn-open') as HTMLButtonElement;
const elStage = document.getElementById('stage') as HTMLDivElement;
const elCanvas = document.getElementById('screen') as HTMLCanvasElement;
const elEmpty = document.getElementById('empty-state') as HTMLDivElement;
const elEmptyLabel = document.getElementById('empty-label') as HTMLSpanElement;
const elHandoffBar = document.getElementById('handoff-bar') as HTMLDivElement;
const elHandoffReason = document.getElementById('handoff-reason') as HTMLSpanElement;
const elBtnHandoffDone = document.getElementById('btn-handoff-done') as HTMLButtonElement;
const elStudioStage = document.getElementById('studio-stage') as HTMLDivElement;
const elStudioFrame = document.getElementById('studio-frame') as HTMLIFrameElement;
const elStudioFallback = document.getElementById('studio-fallback') as HTMLDivElement;
const elImeSink = document.getElementById('ime-sink') as HTMLInputElement;
const ctx2d = elCanvas.getContext('2d', { alpha: false });

const app = new App({ name: 'Hi0 Computer', version: '0.2.1' }, {});

let currentGrant: ViewerGrantMeta | null = null;
let currentState: ViewerStateSnapshot = {
  controlState: 'AGENT_CONTROL',
  epoch: 0,
  locked: false,
  vmRunning: false,
  waylandReady: false,
  windows: [],
};

let transportMode: 'idle' | 'ws' | 'poll' = 'idle';
let ws: WebSocket | null = null;
let wsConnectTimer: number | null = null;
let wsReconnectTimer: number | null = null;
let pollTimer: number | null = null;
let pollInFlight = false;
let lastCommitSeq = -1;
let frameWidth = 0;
let frameHeight = 0;
let frameOffsetX = 0;
let frameOffsetY = 0;
let activeWindowId: string | null = null;
let selectedWindowId: string | null = null;
let hasFrame = false;
let decodingFrame = false;
let pendingBlob: Blob | null = null;
let pointerDown = false;
let lastMoveSentAt = 0;
let imeComposing = false;
let canCallServerTools = true;
let canOpenLinks = false;
let canUpdateModelContext = false;
let canSendMessage = false;
let currentTheme: 'dark' | 'light' = 'dark';

let stageMode: 'desktop' | 'studio' = 'desktop';
let activeStudio: ActiveStudioPayload | null = null;
let studioOnline = false;
let studioOfflineReason = '';
let studioLoadedUrl = '';
let filesMenuOpen = false;
let toastText = '';
let toastTimer: number | null = null;

function showToast(msg: string): void {
  toastText = msg;
  renderChrome();
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastTimer = null;
    toastText = '';
    renderChrome();
  }, 3200);
}

function getHubHttpOrigin(): string | undefined {
  if (activeStudio?.httpUrl) return activeStudio.httpUrl;
  if (currentGrant?.httpUrl) return currentGrant.httpUrl;
  if (activeStudio?.frameUrl) {
    try {
      return new URL(activeStudio.frameUrl).origin;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

async function probeStudioBackend(studio: ActiveStudioPayload): Promise<void> {
  if (!studio.hasApp || !studio.frameUrl || !studio.token) {
    studioOnline = false;
    studioOfflineReason = '';
    renderChrome();
    return;
  }
  const probeId = studio.id;
  const res = await callPresentProxyRpc({
    httpUrl: studio.httpUrl || getHubHttpOrigin(),
    token: studio.token,
    kind: 'health',
    app,
    canCallServerTools,
  });
  if (activeStudio?.id !== probeId) return;
  studioOnline = res.ok;
  studioOfflineReason = res.ok ? '' : res.error || 'Studio backend is offline';
  renderChrome();
}

function adoptPresentation(next: ActiveStudioPayload, autoSwitch = true): void {
  const sameId = Boolean(activeStudio?.id && next.id && activeStudio.id === next.id);
  const httpOrigin = next.httpUrl || getHubHttpOrigin();
  activeStudio = {
    ...next,
    ...(httpOrigin ? { httpUrl: httpOrigin } : {}),
  };
  filesMenuOpen = false;
  if (!sameId) {
    studioLoadedUrl = '';
    studioOnline = Boolean(next.hasApp && next.frameUrl);
    studioOfflineReason = '';
    if (autoSwitch) {
      stageMode = 'studio';
    }
    if (next.hasApp && next.token) {
      void probeStudioBackend(activeStudio);
    }
  }
  renderChrome();
}

function renderFilesMenu(): void {
  const files = activeStudio?.files ?? [];
  elStudioFilesMenu.innerHTML = '';
  if (!filesMenuOpen || files.length === 0) {
    elStudioFilesMenu.style.display = 'none';
    return;
  }
  elStudioFilesMenu.style.display = 'flex';
  for (const f of files) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'files-menu-row';
    row.title = activeStudio?.token ? `Reveal ${f.path} in Finder` : f.path;
    const name = document.createElement('span');
    name.className = 'files-menu-name';
    name.textContent = f.title || basenameOf(f.path);
    const sz = document.createElement('span');
    sz.className = 'files-menu-size';
    const b = formatBytes(f.sizeBytes);
    sz.textContent = b ? `${b} ↗` : '↗';
    row.appendChild(name);
    row.appendChild(sz);
    row.addEventListener('click', () => {
      filesMenuOpen = false;
      renderFilesMenu();
      if (!activeStudio?.token) return;
      void callPresentProxyRpc({
        httpUrl: getHubHttpOrigin(),
        token: activeStudio.token,
        kind: 'reveal',
        payload: { path: f.path },
        app,
        canCallServerTools,
      }).then((r) => {
        showToast(r.ok ? `Revealed ${basenameOf(f.path)} in Finder` : r.error || 'Reveal failed');
      });
    });
    elStudioFilesMenu.appendChild(row);
  }
}

function applyHostContext(hostCtx: McpUiHostContext | undefined): void {
  if (!hostCtx) return;
  if (hostCtx.theme) {
    applyDocumentTheme(hostCtx.theme);
    const nextTheme: 'dark' | 'light' = hostCtx.theme === 'light' ? 'light' : 'dark';
    if (nextTheme !== currentTheme) {
      currentTheme = nextTheme;
      document.documentElement.dataset.hi0Theme = currentTheme;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'theme', theme: currentTheme }));
      }
      postBridgeInit(elStudioFrame, currentTheme, activeStudio?.files);
    }
  }
  if (hostCtx.styles?.variables) {
    applyHostStyleVariables(hostCtx.styles.variables);
  }
}

function isInteractive(): boolean {
  return (
    (currentState.controlState === 'HUMAN_TAKEOVER' && currentState.locked) ||
    currentState.controlState === 'AWAITING_HUMAN'
  );
}

function clearCanvas(): void {
  hasFrame = false;
  frameWidth = 0;
  frameHeight = 0;
  frameOffsetX = 0;
  frameOffsetY = 0;
  activeWindowId = null;
  if (ctx2d && elCanvas.width > 0 && elCanvas.height > 0) {
    ctx2d.clearRect(0, 0, elCanvas.width, elCanvas.height);
  }
}

function renderChrome(): void {
  const st = currentState.controlState;
  const wins = currentState.windows ?? [];
  const activeWin =
    (activeWindowId ? wins.find((w) => w.id === activeWindowId) : undefined) ??
    wins.find((w) => w.focused) ??
    wins[0];
  const interactive = isInteractive();

  const hasStudio = Boolean(activeStudio);
  if (!hasStudio && stageMode === 'studio') {
    stageMode = 'desktop';
  }
  const inStudio = hasStudio && stageMode === 'studio';

  elModeSeg.style.display = hasStudio ? 'inline-flex' : 'none';
  elModeStudio.classList.toggle('active', inStudio);
  elModeDesktop.classList.toggle('active', !inStudio);

  elDot.className = 'dot';
  if (inStudio && activeStudio) {
    if (activeStudio.hasApp && studioOnline) {
      elDot.classList.add('dot-live');
    } else {
      elDot.classList.add('dot-offline');
    }
    elStatusLabel.textContent = activeStudio.title?.trim() || 'Hi0 Studio';
    const sub = toastText || activeStudio.subtitle?.trim() || '';
    elSubLabel.textContent = sub;
    elSubLabel.style.display = sub && sub !== elStatusLabel.textContent ? 'inline' : 'none';
  } else {
    if (st === 'HUMAN_TAKEOVER' && currentState.locked) {
      elDot.classList.add('dot-takeover');
      elStatusLabel.textContent = 'Takeover';
    } else if (st === 'AWAITING_HUMAN') {
      elDot.classList.add('dot-awaiting');
      elStatusLabel.textContent = 'Awaiting you';
    } else if (st === 'PAUSED') {
      elDot.classList.add('dot-paused');
      elStatusLabel.textContent = 'Paused';
    } else if (hasFrame || wins.length > 0) {
      elDot.classList.add('dot-live');
      elStatusLabel.textContent = activeWin?.title?.trim() || activeWin?.appId || 'Live';
    } else {
      elDot.classList.add('dot-offline');
      elStatusLabel.textContent = currentState.vmRunning ? 'Idle' : 'Hi0 Computer';
    }

    const sub =
      toastText ||
      (st === 'HUMAN_TAKEOVER' && currentState.locked
        ? activeWin?.title?.trim() || ''
        : currentState.activePhase?.trim() || '');
    elSubLabel.textContent = sub;
    elSubLabel.style.display = sub && sub !== elStatusLabel.textContent ? 'inline' : 'none';
  }

  // Right toolbar controls switch cleanly between Studio mode and Desktop mode
  if (inStudio && activeStudio) {
    elWindows.style.display = 'none';
    elBtnTakeover.style.display = 'none';
    const filesCount = activeStudio.files?.length ?? 0;
    elBtnStudioFiles.style.display = filesCount > 0 ? 'inline-flex' : 'none';
    elBtnStudioFiles.title = `Files (${filesCount})`;
    elBtnStudioFiles.setAttribute('aria-label', `Files (${filesCount})`);
    const studioLiveNow = Boolean(activeStudio.hasApp && studioOnline);
    elBtnStudioClose.style.display = studioLiveNow ? 'inline-flex' : 'none';
    const openHref = activeStudio.openUrl || activeStudio.frameUrl || currentGrant?.httpUrl;
    elBtnOpen.style.display = canOpenLinks && openHref && studioLiveNow ? 'inline-flex' : 'none';
    renderFilesMenu();
  } else {
    elBtnStudioFiles.style.display = 'none';
    elBtnStudioClose.style.display = 'none';
    filesMenuOpen = false;
    elStudioFilesMenu.style.display = 'none';

    const pillWins = wins.slice(0, 5);
    elWindows.innerHTML = '';
    if (pillWins.length > 1) {
      elWindows.style.display = 'flex';
      const currentId = activeWindowId ?? activeWin?.id ?? null;
      const pinnedId = currentState.pinnedWindowId ?? selectedWindowId;
      for (const w of pillWins) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isPinned = pinnedId === w.id;
        const isActive = w.id === currentId;
        btn.className = `win-pill${isActive ? ' active' : ''}${isPinned ? ' pinned' : ''}`;
        const label = (w.title || w.appId || w.id).slice(0, 16);
        btn.textContent = isPinned ? `• ${label}` : label;
        btn.title = isPinned ? `${w.title || w.id} (pinned — click to auto-follow)` : `${w.title || w.id} (click to pin)`;
        btn.addEventListener('click', () => {
          const nextPin = isPinned ? null : w.id;
          selectedWindowId = nextPin;
          void sendPinWindow(nextPin);
        });
        elWindows.appendChild(btn);
      }
    } else {
      elWindows.style.display = 'none';
    }

    elBtnTakeover.style.display = hasFrame || interactive || wins.length > 0 ? 'inline-flex' : 'none';
    if (interactive) {
      elBtnTakeover.textContent = 'Hand Back';
      elBtnTakeover.className = st === 'AWAITING_HUMAN' ? 'btn btn-accent' : 'btn btn-primary';
    } else {
      elBtnTakeover.textContent = 'Take Over';
      elBtnTakeover.className = 'btn';
    }

    elBtnOpen.style.display = canOpenLinks && currentGrant?.httpUrl ? 'inline-flex' : 'none';
  }

  // Stage container toggling
  elStage.style.display = inStudio ? 'none' : 'flex';
  elStudioStage.style.display = inStudio ? 'flex' : 'none';

  if (inStudio && activeStudio) {
    const showLiveFrame = Boolean(activeStudio.hasApp && activeStudio.frameUrl && studioOnline);
    elStudioFrame.style.display = showLiveFrame ? 'block' : 'none';
    elStudioFallback.style.display = showLiveFrame ? 'none' : 'flex';
    if (showLiveFrame && activeStudio.frameUrl && studioLoadedUrl !== activeStudio.frameUrl) {
      studioLoadedUrl = activeStudio.frameUrl;
      elStudioFrame.src = activeStudio.frameUrl;
    }
    if (!showLiveFrame) {
      renderFallbackSnapshot(elStudioFallback, activeStudio, {
        offlineReason: activeStudio.hasApp ? studioOfflineReason || 'Studio server paused — click Wake to resume' : undefined,
        onWakeStudio:
          activeStudio.hasApp && activeStudio.token
            ? () => {
                void callPresentProxyRpc({
                  httpUrl: getHubHttpOrigin(),
                  token: activeStudio?.token,
                  kind: 'wake',
                  app,
                  canCallServerTools,
                }).then((r) => {
                  if (r.ok) {
                    studioOnline = true;
                    studioOfflineReason = '';
                    studioLoadedUrl = '';
                    renderChrome();
                  } else {
                    showToast(r.error || 'Wake failed');
                  }
                });
              }
            : undefined,
        onRevealFile: activeStudio.token
          ? (path) => {
              void callPresentProxyRpc({
                httpUrl: getHubHttpOrigin(),
                token: activeStudio?.token,
                kind: 'reveal',
                payload: { path },
                app,
                canCallServerTools,
              }).then((r) => {
                showToast(r.ok ? `Revealed ${basenameOf(path)} in Finder` : r.error || 'Reveal failed');
              });
            }
          : undefined,
      });
    }
    return;
  }

  // Desktop stage interactive styling
  elStage.classList.toggle('takeover', interactive);
  elStage.classList.toggle('awaiting', st === 'AWAITING_HUMAN');

  if (st === 'AWAITING_HUMAN') {
    elHandoffBar.style.display = 'flex';
    elHandoffReason.textContent = currentState.takeoverReason?.trim() || 'Human confirmation needed';
  } else {
    elHandoffBar.style.display = 'none';
  }

  if (hasFrame) {
    elCanvas.style.display = 'block';
    elEmpty.style.display = 'none';
  } else {
    elCanvas.style.display = 'none';
    elEmpty.style.display = 'flex';
    elEmptyLabel.textContent =
      currentState.activePhase?.trim() ||
      (currentState.vmRunning ? 'No active window' : 'Hi0 Computer');
  }
}

function mergeState(next?: Partial<ViewerStateSnapshot> | null): void {
  if (!next) return;
  currentState = {
    ...currentState,
    ...next,
    windows: Array.isArray(next.windows) ? next.windows : currentState.windows,
  };
  if (Array.isArray(next.windows) && next.windows.length === 0) {
    clearCanvas();
  }
  if (next.viewer) {
    adoptGrant(next.viewer);
  }
  renderChrome();
}

function drawBitmap(bitmap: ImageBitmap | HTMLImageElement, w: number, h: number): void {
  if (!ctx2d || w <= 0 || h <= 0) return;
  frameWidth = w;
  frameHeight = h;
  if (elCanvas.width !== w || elCanvas.height !== h) {
    elCanvas.width = w;
    elCanvas.height = h;
  }
  ctx2d.drawImage(bitmap, 0, 0, w, h);
  if (!hasFrame) {
    hasFrame = true;
    renderChrome();
  }
}

async function renderBlobFrame(blob: Blob): Promise<void> {
  if (decodingFrame) {
    pendingBlob = blob;
    return;
  }
  decodingFrame = true;
  try {
    let next: Blob | null = blob;
    while (next) {
      const current = next;
      pendingBlob = null;
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(current);
        drawBitmap(bitmap, bitmap.width, bitmap.height);
        bitmap.close();
      } else {
        const url = URL.createObjectURL(current);
        try {
          await new Promise<void>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              drawBitmap(img, img.naturalWidth, img.naturalHeight);
              resolve();
            };
            img.onerror = () => reject(new Error('Image decode failed'));
            img.src = url;
          });
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      next = pendingBlob;
    }
  } catch {
    // Ignore transient decode error on truncated frame
  } finally {
    decodingFrame = false;
  }
}

function base64ToBlob(b64: string, mimeType = 'image/jpeg'): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function closeWebSocket(): void {
  if (wsConnectTimer !== null) {
    window.clearTimeout(wsConnectTimer);
    wsConnectTimer = null;
  }
  if (wsReconnectTimer !== null) {
    window.clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
  if (ws) {
    try {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.close();
    } catch {
      // Ignore
    }
    ws = null;
  }
}

function startPollingFallback(): void {
  if (!canCallServerTools) return;
  transportMode = 'poll';
  stopPolling();
  const schedule = (delayMs: number) => {
    stopPolling();
    pollTimer = window.setTimeout(() => {
      void pollOnce();
    }, delayMs);
  };
  const pollOnce = async () => {
    if (transportMode !== 'poll' || pollInFlight) return;
    pollInFlight = true;
    let changed = false;
    try {
      const res = await app.callServerTool({
        name: 'hi0_app_frame',
        arguments: {
          sinceSeq: lastCommitSeq,
          quality: 78,
          theme: currentTheme,
          ...(selectedWindowId ? { windowId: selectedWindowId } : {}),
        },
      });
      const payload = extractFramePayload(res);
      if (payload) {
        if (payload.viewer) adoptGrant(payload.viewer);
        if (payload.state) mergeState(payload.state);
        if (typeof payload.commitSeq === 'number') {
          if (payload.commitSeq !== lastCommitSeq) changed = true;
          lastCommitSeq = payload.commitSeq;
        }
        if (payload.hasWindow === false) {
          clearCanvas();
          renderChrome();
        } else {
          if (typeof payload.offsetX === 'number') frameOffsetX = payload.offsetX;
          if (typeof payload.offsetY === 'number') frameOffsetY = payload.offsetY;
          if (typeof payload.windowId === 'string') activeWindowId = payload.windowId;
          if (typeof payload.dataBase64 === 'string' && payload.dataBase64.length > 0) {
            await renderBlobFrame(base64ToBlob(payload.dataBase64, payload.mimeType || 'image/jpeg'));
            renderChrome();
          }
        }
      }
    } catch {
      // Keep retrying gently
    } finally {
      pollInFlight = false;
      if (transportMode === 'poll') {
        schedule(changed || isInteractive() ? 220 : 800);
      }
    }
  };
  void pollOnce();
}

function connectWebSocket(grant: ViewerGrantMeta): void {
  if (!grant.wsUrl || !grant.token) {
    startPollingFallback();
    return;
  }
  closeWebSocket();
  stopPolling();

  const sep = grant.wsUrl.includes('?') ? '&' : '?';
  const targetUrl = `${grant.wsUrl}${sep}token=${encodeURIComponent(grant.token)}`;
  let opened = false;
  try {
    const socket = new WebSocket(targetUrl);
    socket.binaryType = 'blob';
    ws = socket;

    wsConnectTimer = window.setTimeout(() => {
      if (!opened) {
        closeWebSocket();
        startPollingFallback();
      }
    }, 2500);

    socket.onopen = () => {
      opened = true;
      transportMode = 'ws';
      if (wsConnectTimer !== null) {
        window.clearTimeout(wsConnectTimer);
        wsConnectTimer = null;
      }
      socket.send(JSON.stringify({ type: 'theme', theme: currentTheme }));
      renderChrome();
    };

    socket.onmessage = (event) => {
      if (event.data instanceof Blob) {
        void renderBlobFrame(event.data);
        return;
      }
      if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            state?: ViewerStateSnapshot;
            presentation?: ActiveStudioPayload;
            commitSeq?: number;
            offsetX?: number;
            offsetY?: number;
            windowId?: string | null;
          };
          if (msg.type === 'state' && msg.state) {
            mergeState(msg.state);
          } else if (msg.type === 'present' && msg.presentation) {
            adoptPresentation(msg.presentation, true);
          } else if (msg.type === 'frame_meta') {
            if (typeof msg.commitSeq === 'number') lastCommitSeq = msg.commitSeq;
            if (typeof msg.offsetX === 'number') frameOffsetX = msg.offsetX;
            if (typeof msg.offsetY === 'number') frameOffsetY = msg.offsetY;
            if (typeof msg.windowId === 'string') {
              activeWindowId = msg.windowId;
              renderChrome();
            }
          } else if (msg.type === 'no_window') {
            clearCanvas();
            renderChrome();
          }
        } catch {
          // Ignore malformed message
        }
      }
    };

    socket.onerror = () => {
      if (!opened) {
        closeWebSocket();
        startPollingFallback();
      }
    };

    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      if (!opened) {
        startPollingFallback();
        return;
      }
      wsReconnectTimer = window.setTimeout(() => {
        if (currentGrant?.wsUrl && currentGrant?.token) {
          connectWebSocket(currentGrant);
        } else {
          startPollingFallback();
        }
      }, 1500);
    };
  } catch {
    startPollingFallback();
  }
}

function adoptGrant(grant: ViewerGrantMeta | null | undefined): void {
  if (!grant) return;
  const changed =
    grant.wsUrl !== currentGrant?.wsUrl ||
    grant.token !== currentGrant?.token ||
    grant.httpUrl !== currentGrant?.httpUrl;
  currentGrant = { ...currentGrant, ...grant };
  if (typeof grant.controlState === 'string' || typeof grant.epoch === 'number') {
    currentState = {
      ...currentState,
      ...(typeof grant.controlState === 'string' ? { controlState: grant.controlState } : {}),
      ...(typeof grant.epoch === 'number' ? { epoch: grant.epoch } : {}),
    };
  }
  renderChrome();
  if (changed && currentGrant.wsUrl && currentGrant.token && transportMode !== 'ws') {
    connectWebSocket(currentGrant);
  }
}

function extractFramePayload(result: unknown): FrameToolPayload | null {
  if (!result || typeof result !== 'object') return null;
  const obj = result as Record<string, unknown>;
  const meta = obj._meta as Record<string, unknown> | undefined;
  const metaViewer = meta?.['hi0/viewer'] as ViewerGrantMeta | undefined;
  const sc = obj.structuredContent as FrameToolPayload | undefined;
  if (sc && typeof sc === 'object') {
    return { ...sc, ...(metaViewer ? { viewer: metaViewer } : {}) };
  }
  const content = Array.isArray(obj.content) ? obj.content : [];
  for (const part of content) {
    if (part && typeof part === 'object' && (part as Record<string, unknown>).type === 'text') {
      const text = (part as Record<string, unknown>).text;
      if (typeof text === 'string') {
        try {
          const parsed = JSON.parse(text) as FrameToolPayload;
          if (parsed && typeof parsed === 'object') {
            return { ...parsed, ...(metaViewer ? { viewer: metaViewer } : {}) };
          }
        } catch {
          // Non-JSON text
        }
      }
    }
  }
  return metaViewer ? { viewer: metaViewer } : null;
}

function handleToolResult(result: unknown): void {
  if (!result || typeof result !== 'object') return;
  const obj = result as Record<string, unknown>;
  const meta = obj._meta as Record<string, unknown> | undefined;
  const viewerMeta = meta?.['hi0/viewer'] as ViewerGrantMeta | undefined;
  if (viewerMeta) {
    adoptGrant(viewerMeta);
  }
  const presentMeta = meta?.['hi0/present'] as PresentAppMeta | undefined;
  const sc = obj.structuredContent as Record<string, unknown> | undefined;
  if (sc && typeof sc === 'object' && typeof sc.controlState === 'string') {
    mergeState(sc as Partial<ViewerStateSnapshot>);
  }
  if (
    sc &&
    typeof sc === 'object' &&
    (sc.kind === 'app' || sc.kind === 'card' || typeof sc.hasApp === 'boolean') &&
    typeof sc.title === 'string'
  ) {
    adoptPresentation(
      {
        ...(sc as ActiveStudioPayload),
        ...(presentMeta?.frameUrl ? { frameUrl: presentMeta.frameUrl } : {}),
        ...(presentMeta?.token ? { token: presentMeta.token } : {}),
        ...(presentMeta?.httpUrl ? { httpUrl: presentMeta.httpUrl } : {}),
        ...(presentMeta?.port ? { port: presentMeta.port } : {}),
      },
      true,
    );
  }
}

async function sendPinWindow(windowId: string | null): Promise<void> {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'pin_window', windowId }));
    return;
  }
  if (windowId) {
    await sendControlAction('focus_window', windowId);
  } else {
    currentState = { ...currentState, pinnedWindowId: null };
    renderChrome();
  }
}

async function sendControlAction(
  action: 'takeover' | 'handback' | 'focus_window',
  windowId?: string,
): Promise<void> {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: action, ...(windowId ? { windowId } : {}) }));
    if (action === 'takeover') {
      focusImeSink();
    }
    return;
  }
  if (!canCallServerTools) return;
  try {
    const res = await app.callServerTool({
      name: 'hi0_app_control',
      arguments: {
        action,
        ...(windowId ? { windowId } : {}),
        ...(currentGrant?.token ? { viewerToken: currentGrant.token } : {}),
      },
    });
    const payload = extractFramePayload(res);
    if (payload?.viewer) adoptGrant(payload.viewer);
    if (payload?.state) mergeState(payload.state);
    if (action === 'takeover') {
      focusImeSink();
    }
  } catch {
    // Ignore transient failure
  }
}

async function sendInputEvent(input: Record<string, unknown>): Promise<void> {
  if (!isInteractive()) return;
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'input', ...input }));
    return;
  }
  if (!canCallServerTools) return;
  try {
    await app.callServerTool({
      name: 'hi0_app_input',
      arguments: {
        ...input,
        ...(currentGrant?.token ? { viewerToken: currentGrant.token } : {}),
      },
    });
  } catch {
    // Ignore transient failure
  }
}

function mapClientToDesktopCoords(clientX: number, clientY: number): { x: number; y: number } | null {
  const rect = elCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || frameWidth <= 0 || frameHeight <= 0) return null;
  const scale = Math.min(rect.width / frameWidth, rect.height / frameHeight);
  const drawW = frameWidth * scale;
  const drawH = frameHeight * scale;
  const offsetX = rect.left + (rect.width - drawW) / 2;
  const offsetY = rect.top + (rect.height - drawH) / 2;
  const rx = (clientX - offsetX) / drawW;
  const ry = (clientY - offsetY) / drawH;
  if (rx < 0 || rx > 1 || ry < 0 || ry > 1) return null;
  return {
    x: Math.round(frameOffsetX + rx * frameWidth),
    y: Math.round(frameOffsetY + ry * frameHeight),
  };
}

function focusImeSink(): void {
  try {
    elImeSink.focus({ preventScroll: true });
  } catch {
    // Ignore
  }
}

elBtnTakeover.addEventListener('click', () => {
  void sendControlAction(isInteractive() ? 'handback' : 'takeover');
});

elBtnHandoffDone.addEventListener('click', () => {
  void sendControlAction('handback');
});

elModeStudio.addEventListener('click', () => {
  if (!activeStudio) return;
  stageMode = 'studio';
  renderChrome();
});

elModeDesktop.addEventListener('click', () => {
  stageMode = 'desktop';
  filesMenuOpen = false;
  renderChrome();
});

elBtnStudioFiles.addEventListener('click', (e) => {
  e.stopPropagation();
  filesMenuOpen = !filesMenuOpen;
  renderFilesMenu();
});

document.addEventListener('click', (e) => {
  if (!filesMenuOpen) return;
  const target = e.target as Node | null;
  if (target && !elStudioFilesMenu.contains(target) && target !== elBtnStudioFiles) {
    filesMenuOpen = false;
    renderFilesMenu();
  }
});

elBtnStudioClose.addEventListener('click', () => {
  if (!activeStudio?.hasApp) return;
  studioOnline = false;
  studioLoadedUrl = '';
  elStudioFrame.src = 'about:blank';
  studioOfflineReason = 'Closed · backend stopped';
  renderChrome();
  if (activeStudio.token) {
    void callPresentProxyRpc({
      httpUrl: getHubHttpOrigin(),
      token: activeStudio.token,
      kind: 'sleep',
      app,
      canCallServerTools,
    });
  }
});

elBtnOpen.addEventListener('click', () => {
  const href =
    stageMode === 'studio'
      ? activeStudio?.openUrl || activeStudio?.frameUrl || currentGrant?.httpUrl
      : currentGrant?.httpUrl;
  if (href) {
    void app.openLink({ url: href });
  }
});

wireStudioIframeBridge({
  app,
  getIframe: () => elStudioFrame,
  getStudio: () => activeStudio,
  getTheme: () => currentTheme,
  canCallServerTools: () => canCallServerTools,
  canOpenLinks: () => canOpenLinks,
  canUpdateModelContext: () => canUpdateModelContext,
  canSendMessage: () => canSendMessage,
  onSwitchToDesktop: () => {
    stageMode = 'desktop';
    renderChrome();
  },
  onToast: showToast,
});

elCanvas.addEventListener('pointerdown', (e) => {
  if (!isInteractive()) return;
  const pt = mapClientToDesktopCoords(e.clientX, e.clientY);
  if (!pt) return;
  e.preventDefault();
  focusImeSink();
  pointerDown = true;
  if (e.button === 2) {
    void sendInputEvent({ kind: 'right_click', x: pt.x, y: pt.y });
    pointerDown = false;
    return;
  }
  void sendInputEvent({ kind: 'mouse_down', x: pt.x, y: pt.y });
});

elCanvas.addEventListener('pointermove', (e) => {
  if (!isInteractive() || !pointerDown) return;
  const now = performance.now();
  if (now - lastMoveSentAt < 28) return;
  const pt = mapClientToDesktopCoords(e.clientX, e.clientY);
  if (!pt) return;
  lastMoveSentAt = now;
  void sendInputEvent({ kind: 'move', x: pt.x, y: pt.y });
});

window.addEventListener('pointerup', (e) => {
  if (!pointerDown) return;
  pointerDown = false;
  if (!isInteractive()) return;
  const pt = mapClientToDesktopCoords(e.clientX, e.clientY);
  if (!pt) return;
  void sendInputEvent({ kind: 'mouse_up', x: pt.x, y: pt.y });
});

elCanvas.addEventListener('dblclick', (e) => {
  if (!isInteractive()) return;
  const pt = mapClientToDesktopCoords(e.clientX, e.clientY);
  if (!pt) return;
  e.preventDefault();
  void sendInputEvent({ kind: 'double_click', x: pt.x, y: pt.y });
});

elCanvas.addEventListener('contextmenu', (e) => {
  if (isInteractive()) e.preventDefault();
});

elCanvas.addEventListener(
  'wheel',
  (e) => {
    if (!isInteractive()) return;
    const pt = mapClientToDesktopCoords(e.clientX, e.clientY);
    if (!pt) return;
    e.preventDefault();
    void sendInputEvent({
      kind: 'scroll',
      x: pt.x,
      y: pt.y,
      deltaX: Math.round(e.deltaX),
      deltaY: Math.round(e.deltaY),
    });
  },
  { passive: false },
);

const SPECIAL_KEYS = new Set([
  'Enter',
  'Backspace',
  'Tab',
  'Escape',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

elImeSink.addEventListener('compositionstart', () => {
  imeComposing = true;
});

elImeSink.addEventListener('compositionend', () => {
  imeComposing = false;
  const text = elImeSink.value;
  elImeSink.value = '';
  if (text && isInteractive()) {
    void sendInputEvent({ kind: 'type', text });
  }
});

elImeSink.addEventListener('input', () => {
  if (imeComposing) return;
  const text = elImeSink.value;
  elImeSink.value = '';
  if (text && isInteractive()) {
    void sendInputEvent({ kind: 'type', text });
  }
});

elImeSink.addEventListener('keydown', (e) => {
  if (!isInteractive() || imeComposing) return;
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey && (mods.length > 0 || SPECIAL_KEYS.has(e.key))) mods.push('shift');

  if (SPECIAL_KEYS.has(e.key) || (mods.length > 0 && e.key.length === 1)) {
    e.preventDefault();
    const combo = [...mods, e.key.length === 1 ? e.key.toLowerCase() : e.key].join('+');
    void sendInputEvent({ kind: 'key', key: combo });
  }
});

// Register MCP Apps lifecycle handlers BEFORE connect() so no initial notification is missed.
app.ontoolinput = () => {
  renderChrome();
};

app.ontoolresult = (result) => {
  handleToolResult(result);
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
    canSendMessage = Boolean(caps?.message !== undefined);
    renderChrome();

    window.setTimeout(async () => {
      if (transportMode !== 'idle' || !canCallServerTools) return;
      try {
        const res = await app.callServerTool({
          name: 'hi0_app_frame',
          arguments: { sinceSeq: -1, quality: 78, theme: currentTheme },
        });
        const payload = extractFramePayload(res);
        if (payload?.state) mergeState(payload.state);
        if (payload?.viewer) adoptGrant(payload.viewer);
        if (typeof payload?.commitSeq === 'number') lastCommitSeq = payload.commitSeq;
        if (typeof payload?.offsetX === 'number') frameOffsetX = payload.offsetX;
        if (typeof payload?.offsetY === 'number') frameOffsetY = payload.offsetY;
        if (typeof payload?.windowId === 'string') activeWindowId = payload.windowId;
        if (typeof payload?.dataBase64 === 'string' && payload.dataBase64.length > 0) {
          await renderBlobFrame(base64ToBlob(payload.dataBase64, payload.mimeType || 'image/jpeg'));
        }
        renderChrome();
        if (transportMode === 'idle') {
          if (currentGrant?.wsUrl && currentGrant?.token) {
            connectWebSocket(currentGrant);
          } else {
            startPollingFallback();
          }
        }
      } catch {
        // Leave clean empty state if server unreachable
      }
    }, 200);
  } catch {
    renderChrome();
  }
}

void bootstrap();
