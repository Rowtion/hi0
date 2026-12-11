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
  postBridgeCommand,
  postBridgeInit,
  renderFallbackSnapshot,
  wireStudioIframeBridge,
  type ActiveStudioPayload,
  type PresentAppMeta,
  type StudioHistoryState,
} from './studio-bridge.js';

const elShell = document.getElementById('present-shell') as HTMLDivElement;
const elDot = document.getElementById('p-dot') as HTMLSpanElement;
const elTitle = document.getElementById('p-title') as HTMLDivElement;
const elSub = document.getElementById('p-sub') as HTMLSpanElement;
const elHistoryGroup = document.getElementById('p-history-group') as HTMLDivElement;
const elBtnUndo = document.getElementById('p-btn-undo') as HTMLButtonElement;
const elBtnRedo = document.getElementById('p-btn-redo') as HTMLButtonElement;
const elBtnFiles = document.getElementById('p-btn-files') as HTMLButtonElement;
const elFilesMenu = document.getElementById('p-files-menu') as HTMLDivElement;
const elBtnReopen = document.getElementById('p-btn-reopen') as HTMLButtonElement;
const elBtnOpen = document.getElementById('p-btn-open') as HTMLButtonElement;
const elBtnClose = document.getElementById('p-btn-close') as HTMLButtonElement;
const elBody = document.getElementById('p-body') as HTMLDivElement;
const elFrame = document.getElementById('p-frame') as HTMLIFrameElement;
const elFallback = document.getElementById('p-fallback') as HTMLDivElement;

const app = new App({ name: 'Hi0 Studio', version: '0.3.0' }, {});

let currentStudio: ActiveStudioPayload | null = null;
let studioOnline = false;
let viewportAsleep = false;
let userClosed = false;
let wakingStudio = false;
let sleepTimer: number | null = null;
let offlineReason = '';
let loadedUrl = '';
let filesMenuOpen = false;
let historyState: StudioHistoryState = { supported: false, canUndo: false, canRedo: false };
let toastText = '';
let toastTimer: number | null = null;
let currentTheme: 'dark' | 'light' = 'dark';
let appConnected = false;
let canCallServerTools = true;
let hydratingId = '';
let canOpenLinks = false;
let canUpdateModelContext = false;
let canSendMessage = false;

function showToast(msg: string): void {
  toastText = msg;
  render();
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastTimer = null;
    toastText = '';
    render();
  }, 3200);
}

function applyHostContext(hostCtx: McpUiHostContext | undefined): void {
  if (!hostCtx) return;
  if (hostCtx.theme) {
    applyDocumentTheme(hostCtx.theme);
    currentTheme = hostCtx.theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.hi0Theme = currentTheme;
    postBridgeInit(elFrame, currentTheme, currentStudio?.files);
  }
  if (hostCtx.styles?.variables) {
    applyHostStyleVariables(hostCtx.styles.variables);
  }
}

function renderFilesMenu(): void {
  const files = currentStudio?.files ?? [];
  elFilesMenu.innerHTML = '';
  if (!filesMenuOpen || files.length === 0) {
    elFilesMenu.style.display = 'none';
    return;
  }
  elFilesMenu.style.display = 'flex';
  for (const f of files) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'files-menu-row';
    row.title = currentStudio?.token ? `Reveal ${f.path} in Finder` : f.path;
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
      render();
      if (!currentStudio?.token) return;
      void callPresentProxyRpc({
        httpUrl: currentStudio.httpUrl,
        token: currentStudio.token,
        kind: 'reveal',
        payload: { path: f.path },
        app,
        canCallServerTools,
      }).then((r) => {
        if (!r.ok) showToast(r.error || 'Reveal failed');
      });
    });
    elFilesMenu.appendChild(row);
  }
}

async function probeStudio(studio: ActiveStudioPayload): Promise<void> {
  if (!studio.hasApp || !studio.frameUrl || !studio.token) {
    studioOnline = false;
    offlineReason = '';
    render();
    return;
  }
  const id = studio.id;
  const res = await callPresentProxyRpc({
    httpUrl: studio.httpUrl,
    token: studio.token,
    kind: 'health',
    app,
    canCallServerTools,
  });
  if (currentStudio?.id !== id) return;
  studioOnline = res.ok;
  offlineReason = res.ok ? '' : res.error || 'Studio backend offline — showing snapshot';
  render();
}

async function closeStudioManually(): Promise<void> {
  const s = currentStudio;
  if (!s || !s.hasApp) return;
  cancelViewportSleep();
  userClosed = true;
  viewportAsleep = false;
  studioOnline = false;
  historyState = { supported: false, canUndo: false, canRedo: false };
  loadedUrl = '';
  elFrame.src = 'about:blank';
  offlineReason = 'Closed · backend stopped';
  render();
  if (s.token) {
    await callPresentProxyRpc({
      httpUrl: s.httpUrl,
      token: s.token,
      kind: 'sleep',
      app,
      canCallServerTools,
    });
  }
}

async function wakeOrResumeStudio(): Promise<void> {
  const s = currentStudio;
  if (!s || !s.hasApp || wakingStudio) return;
  if (viewportAsleep && studioOnline && !userClosed && s.frameUrl) {
    viewportAsleep = false;
    loadedUrl = '';
    render();
    return;
  }
  if (!s.token) return;
  wakingStudio = true;
  offlineReason = 'Starting Studio…';
  render();
  try {
    const res = await callPresentProxyRpc({
      httpUrl: s.httpUrl,
      token: s.token,
      kind: 'wake',
      app,
      canCallServerTools,
    });
    if (currentStudio?.id !== s.id) return;
    if (res.ok) {
      userClosed = false;
      viewportAsleep = false;
      studioOnline = true;
      offlineReason = '';
      loadedUrl = '';
    } else {
      studioOnline = false;
      offlineReason = res.error || 'Studio offline — showing snapshot';
    }
  } finally {
    wakingStudio = false;
    render();
  }
}

function scheduleViewportSleep(): void {
  if (sleepTimer !== null) return;
  sleepTimer = window.setTimeout(() => {
    sleepTimer = null;
    if (!currentStudio?.hasApp || !studioOnline || viewportAsleep) return;
    viewportAsleep = true;
    loadedUrl = '';
    elFrame.src = 'about:blank';
    render();
  }, 15_000);
}

function cancelViewportSleep(): void {
  if (sleepTimer !== null) {
    window.clearTimeout(sleepTimer);
    sleepTimer = null;
  }
}

if (typeof IntersectionObserver !== 'undefined') {
  const io = new IntersectionObserver(
    (entries) => {
      const visible = entries.some((e) => e.isIntersecting);
      if (visible) {
        cancelViewportSleep();
      } else {
        scheduleViewportSleep();
      }
    },
    { threshold: 0.01, rootMargin: '120px' },
  );
  io.observe(elShell);
}

function render(): void {
  const s = currentStudio;
  elTitle.textContent = s?.title?.trim() || 'Hi0 Studio';
  // Keep top bar crisp: show transient toast, or subtle status when closed/starting
  const barStatus =
    toastText || (userClosed ? (wakingStudio ? 'Starting…' : 'Closed') : '');
  elSub.textContent = barStatus;
  elSub.style.display = barStatus ? 'inline' : 'none';

  const showLive = Boolean(s?.hasApp && s.frameUrl && studioOnline && !viewportAsleep && !userClosed);

  elDot.className = 'dot';
  if (showLive) {
    elDot.classList.add('dot-live');
  } else {
    elDot.classList.add('dot-offline');
  }

  const filesCount = s?.files?.length ?? 0;
  elHistoryGroup.style.display = showLive && historyState.supported ? 'inline-flex' : 'none';
  elBtnUndo.disabled = !historyState.canUndo;
  elBtnRedo.disabled = !historyState.canRedo;
  elBtnFiles.style.display = filesCount > 0 ? 'inline-flex' : 'none';
  elBtnFiles.title = `Files (${filesCount})`;
  elBtnFiles.setAttribute('aria-label', `Files (${filesCount})`);
  const openHref = s?.openUrl || s?.frameUrl;
  elBtnReopen.style.display = userClosed && s?.hasApp && s?.token ? 'inline-flex' : 'none';
  elBtnReopen.disabled = wakingStudio;
  elBtnOpen.style.display = canOpenLinks && openHref && showLive ? 'inline-flex' : 'none';
  elBtnClose.style.display = showLive ? 'inline-flex' : 'none';
  renderFilesMenu();

  elShell.classList.toggle('is-closed', userClosed);

  if (userClosed) {
    // Fold cleanly into a single 36px strip (expanding slightly only while Files menu is open)
    const closedHeight = filesMenuOpen && filesCount > 0 ? Math.min(260, 52 + filesCount * 32) : 36;
    elShell.style.height = `${closedHeight}px`;
    elBody.style.display = 'none';
    elFrame.style.display = 'none';
    elFallback.style.display = 'none';
    return;
  }

  elBody.style.display = 'flex';
  const targetHeight = Math.max(360, Math.min(780, s?.height ?? 620));
  elShell.style.height = showLive ? `${targetHeight}px` : 'auto';
  elBody.style.height = showLive ? `${targetHeight - 36}px` : 'auto';

  elFrame.style.display = showLive ? 'block' : 'none';
  elFallback.style.display = showLive ? 'none' : 'flex';

  if (showLive && s?.frameUrl && loadedUrl !== s.frameUrl) {
    loadedUrl = s.frameUrl;
    elFrame.src = s.frameUrl;
  }

  if (!showLive && s) {
    const canWakeOrResume = Boolean(
      s.hasApp && s.token && (viewportAsleep || s.canWake || !studioOnline),
    );
    renderFallbackSnapshot(elFallback, s, {
      offlineReason: s.hasApp
        ? viewportAsleep
          ? 'Paused off-screen to save GPU & memory'
          : offlineReason || 'Paused · click to reopen'
        : undefined,
      sleeping: viewportAsleep,
      waking: wakingStudio,
      onWakeStudio: canWakeOrResume ? () => void wakeOrResumeStudio() : undefined,
      onRevealFile: s.token
        ? (path) => {
            void callPresentProxyRpc({
              httpUrl: s.httpUrl,
              token: s.token,
              kind: 'reveal',
              payload: { path },
              app,
              canCallServerTools,
            }).then((r) => {
              if (!r.ok) showToast(r.error || 'Reveal failed');
            });
          }
        : undefined,
    });
  }
}

async function hydrateStudio(presentationId: string): Promise<void> {
  if (!presentationId || !appConnected || !canCallServerTools || hydratingId === presentationId) return;
  hydratingId = presentationId;
  try {
    const res = await app.callServerTool({
      name: 'hi0_present_rpc',
      arguments: {
        kind: 'hydrate',
        payload: { presentationId },
      },
    });
    const sc = (res as { structuredContent?: { ok?: boolean; data?: PresentAppMeta } })?.structuredContent;
    const meta = sc?.ok && sc.data && typeof sc.data === 'object' ? sc.data : null;
    if (!meta || currentStudio?.id !== presentationId) return;
    currentStudio = {
      ...currentStudio,
      ...(meta.frameUrl ? { frameUrl: meta.frameUrl } : {}),
      ...(meta.token ? { token: meta.token } : {}),
      ...(meta.httpUrl ? { httpUrl: meta.httpUrl } : {}),
      ...(meta.port ? { port: meta.port } : {}),
      ...(meta.canWake ? { canWake: true } : {}),
    };
    viewportAsleep = false;
    userClosed = false;
    loadedUrl = '';
    studioOnline = Boolean(currentStudio.hasApp && currentStudio.frameUrl);
    offlineReason = '';
    render();
    if (currentStudio.hasApp && currentStudio.token) {
      void probeStudio(currentStudio);
    }
  } catch {
    // Keep offline snapshot fallback when host blocks server tool calls
  } finally {
    if (hydratingId === presentationId) hydratingId = '';
  }
}

function ingestToolResult(result: unknown): void {
  if (!result || typeof result !== 'object') return;
  const obj = result as Record<string, unknown>;
  const meta = obj._meta as Record<string, unknown> | undefined;
  const presentMeta = meta?.['hi0/present'] as PresentAppMeta | undefined;
  const sc = obj.structuredContent as ActiveStudioPayload | undefined;
  if (!sc || typeof sc !== 'object') return;

  currentStudio = {
    ...sc,
    ...(presentMeta?.frameUrl ? { frameUrl: presentMeta.frameUrl } : {}),
    ...(presentMeta?.token ? { token: presentMeta.token } : {}),
    ...(presentMeta?.httpUrl ? { httpUrl: presentMeta.httpUrl } : {}),
    ...(presentMeta?.port ? { port: presentMeta.port } : {}),
    ...(presentMeta?.canWake ? { canWake: true } : {}),
  };
  viewportAsleep = false;
  userClosed = false;
  historyState = { supported: false, canUndo: false, canRedo: false };
  loadedUrl = '';
  studioOnline = Boolean(currentStudio.hasApp && currentStudio.frameUrl);
  offlineReason = '';
  render();
  if (currentStudio.hasApp && currentStudio.token) {
    void probeStudio(currentStudio);
  } else if (currentStudio.hasApp && currentStudio.id && !currentStudio.frameUrl) {
    void hydrateStudio(currentStudio.id);
  }
}

elBtnUndo.addEventListener('click', () => {
  if (!historyState.canUndo) return;
  postBridgeCommand(elFrame, 'undo');
});
elBtnRedo.addEventListener('click', () => {
  if (!historyState.canRedo) return;
  postBridgeCommand(elFrame, 'redo');
});
window.addEventListener('keydown', (e) => {
  if (!historyState.supported || userClosed || viewportAsleep) return;
  const mod = e.metaKey || e.ctrlKey;
  if (!mod || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 'z' && !e.shiftKey) {
    if (!historyState.canUndo) return;
    e.preventDefault();
    postBridgeCommand(elFrame, 'undo');
  } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey && e.ctrlKey)) {
    if (!historyState.canRedo) return;
    e.preventDefault();
    postBridgeCommand(elFrame, 'redo');
  }
});
elBtnFiles.addEventListener('click', (e) => {
  e.stopPropagation();
  filesMenuOpen = !filesMenuOpen;
  render();
});
document.addEventListener('click', (e) => {
  if (!filesMenuOpen) return;
  const t = e.target as Node | null;
  if (t && !elFilesMenu.contains(t) && t !== elBtnFiles) {
    filesMenuOpen = false;
    render();
  }
});
elBtnReopen.addEventListener('click', () => {
  void wakeOrResumeStudio();
});
elBtnOpen.addEventListener('click', () => {
  const openHref = currentStudio?.openUrl || currentStudio?.frameUrl;
  if (openHref) {
    void app.openLink({ url: openHref });
  }
});
elBtnClose.addEventListener('click', () => {
  void closeStudioManually();
});

wireStudioIframeBridge({
  app,
  getIframe: () => elFrame,
  getStudio: () => currentStudio,
  getTheme: () => currentTheme,
  canCallServerTools: () => canCallServerTools,
  canOpenLinks: () => canOpenLinks,
  canUpdateModelContext: () => canUpdateModelContext,
  canSendMessage: () => canSendMessage,
  onHistoryChange: (next) => {
    historyState = next;
    render();
  },
  onToast: showToast,
});

app.ontoolinput = (input) => {
  const args = (input as { arguments?: Record<string, unknown> } | undefined)?.arguments;
  if (args && typeof args.title === 'string' && !currentStudio) {
    currentStudio = { title: args.title, hasApp: Boolean(args.app) };
    render();
  }
};
app.ontoolresult = (result) => ingestToolResult(result);
app.onhostcontextchanged = (ctx) => applyHostContext(ctx);

async function bootstrap(): Promise<void> {
  render();
  try {
    await app.connect();
    appConnected = true;
    applyHostContext(app.getHostContext());
    const caps = app.getHostCapabilities();
    canCallServerTools = Boolean(caps?.serverTools !== undefined);
    canOpenLinks = Boolean(caps?.openLinks !== undefined);
    canUpdateModelContext = Boolean(caps?.updateModelContext !== undefined);
    canSendMessage = Boolean(caps?.message !== undefined);
    render();
    if (currentStudio?.hasApp && currentStudio.token && !studioOnline) {
      void probeStudio(currentStudio);
    } else if (currentStudio?.hasApp && currentStudio.id && !currentStudio.frameUrl) {
      void hydrateStudio(currentStudio.id);
    }
  } catch {
    render();
  }
}

void bootstrap();
