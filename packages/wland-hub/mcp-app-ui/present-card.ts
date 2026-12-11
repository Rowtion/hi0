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

const elShell = document.getElementById('present-shell') as HTMLDivElement;
const elDot = document.getElementById('p-dot') as HTMLSpanElement;
const elTitle = document.getElementById('p-title') as HTMLDivElement;
const elSub = document.getElementById('p-sub') as HTMLSpanElement;
const elBtnFiles = document.getElementById('p-btn-files') as HTMLButtonElement;
const elFilesMenu = document.getElementById('p-files-menu') as HTMLDivElement;
const elBtnReload = document.getElementById('p-btn-reload') as HTMLButtonElement;
const elBtnOpen = document.getElementById('p-btn-open') as HTMLButtonElement;
const elBody = document.getElementById('p-body') as HTMLDivElement;
const elFrame = document.getElementById('p-frame') as HTMLIFrameElement;
const elFallback = document.getElementById('p-fallback') as HTMLDivElement;

const app = new App({ name: 'Hi0 Studio', version: '0.3.0' }, {});

let currentStudio: ActiveStudioPayload | null = null;
let studioOnline = false;
let offlineReason = '';
let loadedUrl = '';
let filesMenuOpen = false;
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
      renderFilesMenu();
      if (!currentStudio?.token) return;
      void callPresentProxyRpc({
        httpUrl: currentStudio.httpUrl,
        token: currentStudio.token,
        kind: 'reveal',
        payload: { path: f.path },
        app,
        canCallServerTools,
      }).then((r) => {
        showToast(r.ok ? `Revealed ${basenameOf(f.path)} in Finder` : r.error || 'Reveal failed');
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

function render(): void {
  const s = currentStudio;
  elTitle.textContent = s?.title?.trim() || 'Hi0 Studio';
  const sub = toastText || s?.subtitle?.trim() || '';
  elSub.textContent = sub;
  elSub.style.display = sub && sub !== elTitle.textContent ? 'inline' : 'none';

  elDot.className = 'dot';
  if (s?.hasApp && studioOnline) {
    elDot.classList.add('dot-live');
  } else {
    elDot.classList.add('dot-offline');
  }

  const filesCount = s?.files?.length ?? 0;
  elBtnFiles.style.display = filesCount > 0 ? 'inline-flex' : 'none';
  elBtnFiles.textContent = `Files (${filesCount})`;
  elBtnReload.style.display = s?.hasApp ? 'inline-flex' : 'none';
  elBtnOpen.style.display = canOpenLinks && s?.openUrl ? 'inline-flex' : 'none';
  renderFilesMenu();

  const showLive = Boolean(s?.hasApp && s.frameUrl && studioOnline);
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
    renderFallbackSnapshot(elFallback, s, {
      offlineReason: s.hasApp ? offlineReason : undefined,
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
              showToast(r.ok ? `Revealed ${basenameOf(path)} in Finder` : r.error || 'Reveal failed');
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
    };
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
  };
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

elBtnFiles.addEventListener('click', (e) => {
  e.stopPropagation();
  filesMenuOpen = !filesMenuOpen;
  renderFilesMenu();
});
document.addEventListener('click', (e) => {
  if (!filesMenuOpen) return;
  const t = e.target as Node | null;
  if (t && !elFilesMenu.contains(t) && t !== elBtnFiles) {
    filesMenuOpen = false;
    renderFilesMenu();
  }
});
elBtnReload.addEventListener('click', () => {
  if (!currentStudio?.frameUrl) return;
  loadedUrl = '';
  if (currentStudio.token) {
    void probeStudio(currentStudio);
  } else {
    elFrame.src = currentStudio.frameUrl;
  }
});
elBtnOpen.addEventListener('click', () => {
  if (currentStudio?.openUrl) {
    void app.openLink({ url: currentStudio.openUrl });
  }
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
