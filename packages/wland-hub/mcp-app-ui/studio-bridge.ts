import type { App } from '@modelcontextprotocol/ext-apps';

export interface StudioMetricItem {
  label: string;
  value: string;
  delta?: string;
}

export interface StudioFileItem {
  path: string;
  title?: string;
  sizeBytes?: number;
}

export interface PresentAppMeta {
  httpUrl?: string;
  frameUrl?: string;
  token?: string;
  expiresAt?: number;
  port?: number;
  entryPath?: string;
  healthPath?: string;
  canWake?: boolean;
}

export interface ActiveStudioPayload {
  id?: string;
  createdAt?: number;
  kind?: 'app' | 'card';
  title?: string;
  subtitle?: string;
  height?: number;
  frameUrl?: string;
  token?: string;
  httpUrl?: string;
  port?: number;
  canWake?: boolean;
  previewDataUrl?: string;
  previewNote?: string;
  markdown?: string;
  metrics?: StudioMetricItem[];
  files?: StudioFileItem[];
  openUrl?: string;
  hasApp?: boolean;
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

export async function callPresentProxyRpc(params: {
  httpUrl?: string;
  token?: string;
  kind: 'health' | 'reveal' | 'open_desktop_app' | 'wake' | 'sleep';
  payload?: Record<string, unknown>;
  app: App;
  canCallServerTools: boolean;
}): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  const { httpUrl, token, kind, payload, app, canCallServerTools } = params;
  if (!token) return { ok: false, error: 'Missing studio session token' };

  if (httpUrl) {
    try {
      const origin = httpUrl.replace(/\/+$/, '');
      const pathMap: Record<typeof kind, string> = {
        health: '/api/mcp-app-proxy/health',
        reveal: '/api/mcp-app-proxy/reveal',
        open_desktop_app: '/api/mcp-app-proxy/open-desktop',
        wake: '/api/mcp-app-proxy/wake',
        sleep: '/api/mcp-app-proxy/sleep',
      };
      const init: RequestInit =
        kind === 'health'
          ? { method: 'GET', headers: { 'X-Hi0-Present-Token': token } }
          : {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Hi0-Present-Token': token,
              },
              body: JSON.stringify(payload ?? {}),
            };
      const res = await fetch(`${origin}${pathMap[kind]}`, init);
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; data?: unknown; error?: string }
        | null;
      if (body && typeof body === 'object') {
        return {
          ok: Boolean(body.ok ?? res.ok),
          data: body.data,
          error: body.error,
        };
      }
      return { ok: res.ok, error: res.ok ? undefined : `HTTP ${res.status}` };
    } catch {
      // Fall through to MCP app-only tool fallback
    }
  }

  if (!canCallServerTools) return { ok: false, error: 'Studio backend unreachable' };
  try {
    const res = await app.callServerTool({
      name: 'hi0_present_rpc',
      arguments: {
        presentToken: token,
        kind,
        ...(payload ? { payload } : {}),
      },
    });
    const sc = (res as { structuredContent?: { ok?: boolean; data?: unknown; error?: string } })
      ?.structuredContent;
    if (sc && typeof sc === 'object') {
      return { ok: Boolean(sc.ok), data: sc.data, error: sc.error };
    }
    return { ok: false, error: 'Empty studio proxy response' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface StudioHistoryState {
  supported: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface StudioBridgeHostCallbacks {
  app: App;
  getIframe: () => HTMLIFrameElement | null;
  getStudio: () => ActiveStudioPayload | null;
  getTheme: () => 'dark' | 'light';
  canCallServerTools: () => boolean;
  canOpenLinks: () => boolean;
  canUpdateModelContext: () => boolean;
  canSendMessage: () => boolean;
  onSwitchToDesktop?: () => void;
  onHistoryChange?: (history: StudioHistoryState) => void;
  onFileRevealed?: (path: string) => void;
  onToast?: (msg: string) => void;
}

export function postBridgeInit(
  iframe: HTMLIFrameElement | null,
  theme: 'dark' | 'light',
  files?: StudioFileItem[],
): void {
  try {
    iframe?.contentWindow?.postMessage(
      { type: 'hi0:bridge:init', theme, files: files ?? [] },
      '*',
    );
  } catch {
    // Ignore cross-frame post failure while frame is navigating
  }
}

export function postBridgeCommand(
  iframe: HTMLIFrameElement | null,
  command: 'undo' | 'redo',
): void {
  try {
    iframe?.contentWindow?.postMessage({ type: 'hi0:bridge:cmd', command }, '*');
  } catch {
    // Ignore cross-frame post failure
  }
}

export function wireStudioIframeBridge(cb: StudioBridgeHostCallbacks): () => void {
  const onMessage = (ev: MessageEvent) => {
    const iframe = cb.getIframe();
    if (!iframe || ev.source !== iframe.contentWindow) return;
    const msg = ev.data as {
      type?: string;
      id?: string;
      action?: string;
      payload?: Record<string, unknown>;
      supported?: boolean;
      canUndo?: boolean;
      canRedo?: boolean;
    } | null;
    if (!msg || typeof msg !== 'object') return;

    const studio = cb.getStudio();
    if (msg.type === 'hi0:bridge:ready') {
      postBridgeInit(iframe, cb.getTheme(), studio?.files);
      return;
    }

    if (msg.type === 'hi0:bridge:history') {
      cb.onHistoryChange?.({
        supported: Boolean(msg.supported),
        canUndo: Boolean(msg.canUndo),
        canRedo: Boolean(msg.canRedo),
      });
      return;
    }

    if (msg.type !== 'hi0:bridge:req' || !msg.id || !msg.action) return;
    const reqId = msg.id;
    const reply = (result: Record<string, unknown>) => {
      try {
        iframe.contentWindow?.postMessage({ type: 'hi0:bridge:res', id: reqId, result }, '*');
      } catch {
        // Ignore postMessage failure
      }
    };

    const payload = msg.payload ?? {};
    const action = msg.action;

    if (action === 'reveal') {
      const path = typeof payload.path === 'string' ? payload.path.trim() : '';
      void callPresentProxyRpc({
        httpUrl: studio?.httpUrl,
        token: studio?.token,
        kind: 'reveal',
        payload: { path },
        app: cb.app,
        canCallServerTools: cb.canCallServerTools(),
      }).then((r) => {
        if (r.ok && path) cb.onFileRevealed?.(path);
        if (!r.ok) cb.onToast?.(r.error || 'Reveal failed');
        reply(r);
      });
      return;
    }

    if (action === 'open_desktop_app') {
      const appId = typeof payload.app === 'string' ? payload.app.trim() : '';
      const args = Array.isArray(payload.args) ? payload.args.map(String) : [];
      void callPresentProxyRpc({
        httpUrl: studio?.httpUrl,
        token: studio?.token,
        kind: 'open_desktop_app',
        payload: { app: appId, args },
        app: cb.app,
        canCallServerTools: cb.canCallServerTools(),
      }).then((r) => {
        if (r.ok) {
          cb.onToast?.(`Opened in ${appId}`);
          cb.onSwitchToDesktop?.();
        }
        reply(r);
      });
      return;
    }

    if (action === 'switch_to_desktop') {
      cb.onSwitchToDesktop?.();
      reply({ ok: true });
      return;
    }

    if (action === 'ask_ai') {
      const text = typeof payload.text === 'string' ? payload.text.trim() : '';
      const label = typeof payload.label === 'string' && payload.label.trim() ? payload.label.trim() : undefined;
      if (!text || !cb.canUpdateModelContext()) {
        reply({ ok: false, error: 'Model context attachment unavailable on this surface' });
        return;
      }
      const block: Record<string, unknown> = { type: 'text', text };
      if (label) {
        block._meta = { 'com.google.antigravity/ui': { label } };
      }
      void cb.app
        .updateModelContext({ content: [block as { type: 'text'; text: string }] })
        .then(() => {
          cb.onToast?.(`Attached "${label || 'context'}" to your next message`);
          reply({ ok: true });
        })
        .catch((err) => reply({ ok: false, error: String(err) }));
      return;
    }

    if (action === 'send_message') {
      const text = typeof payload.text === 'string' ? payload.text.trim() : '';
      if (!text || !cb.canSendMessage()) {
        reply({ ok: false, error: 'Message sending unavailable on this surface' });
        return;
      }
      void cb.app
        .sendMessage({ role: 'user', content: [{ type: 'text', text }] })
        .then(() => reply({ ok: true }))
        .catch((err) => reply({ ok: false, error: String(err) }));
      return;
    }

    if (action === 'open_link') {
      const rawUrl = typeof payload.url === 'string' ? payload.url.trim() : '';
      if (cb.canOpenLinks() && /^https?:\/\//i.test(rawUrl)) {
        void cb.app.openLink({ url: rawUrl }).then(() => reply({ ok: true })).catch(() => reply({ ok: false }));
      } else {
        reply({ ok: false, error: 'Link opening unavailable or unsupported URL' });
      }
      return;
    }

    reply({ ok: false, error: `Unknown bridge action: ${action}` });
  };

  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

// ---------- Safe DOM-only Markdown & Offline Snapshot Fallback ----------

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

export function renderSafeMarkdown(container: HTMLElement, md: string): void {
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
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushList();
      const h = document.createElement(headingMatch[1]!.length === 1 ? 'h2' : 'h3');
      renderInlineMarkdown(h, headingMatch[2]!);
      container.appendChild(h);
      continue;
    }
    const listMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    if (listMatch) {
      if (!listEl) listEl = document.createElement('ul');
      const li = document.createElement('li');
      renderInlineMarkdown(li, listMatch[1]!);
      listEl.appendChild(li);
      continue;
    }
    flushList();
    const p = document.createElement('p');
    renderInlineMarkdown(p, trimmed);
    container.appendChild(p);
  }
  flushList();
}

export function renderFallbackSnapshot(
  container: HTMLElement,
  studio: ActiveStudioPayload,
  opts: {
    offlineReason?: string;
    sleeping?: boolean;
    waking?: boolean;
    onWakeStudio?: () => void;
    onRevealFile?: (path: string) => void;
  },
): void {
  container.innerHTML = '';

  const inner = document.createElement('div');
  inner.className = 'fb-inner';

  if (studio.previewDataUrl) {
    const imgWrap = document.createElement('div');
    imgWrap.className = opts.onWakeStudio ? 'fb-img-wrap fb-img-wrap--wakeable' : 'fb-img-wrap';
    const img = document.createElement('img');
    img.className = 'fb-img';
    img.src = studio.previewDataUrl;
    img.alt = studio.title || 'Preview';
    imgWrap.appendChild(img);
    if (opts.onWakeStudio) {
      imgWrap.addEventListener('click', () => opts.onWakeStudio?.());
    }
    inner.appendChild(imgWrap);
  }

  // Quick Look floating caption pill (title + concise subtitle/status)
  if (studio.title || studio.subtitle || opts.offlineReason) {
    const cap = document.createElement('div');
    cap.className = 'fb-ql-caption';
    if (studio.title) {
      const name = document.createElement('div');
      name.className = 'fb-ql-caption-title';
      name.textContent = studio.title;
      cap.appendChild(name);
    }
    const metaText = opts.offlineReason || studio.subtitle || '';
    if (metaText) {
      const meta = document.createElement('div');
      meta.className = 'fb-ql-caption-meta';
      const dot = document.createElement('span');
      dot.className = opts.sleeping ? 'fb-ql-dot fb-ql-dot--sleep' : 'fb-ql-dot';
      meta.appendChild(dot);
      meta.appendChild(document.createTextNode(metaText));
      cap.appendChild(meta);
    }
    inner.appendChild(cap);
  }

  if (studio.metrics && studio.metrics.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'fb-metrics';
    for (const m of studio.metrics.slice(0, 6)) {
      const card = document.createElement('div');
      card.className = 'fb-metric';
      const lbl = document.createElement('div');
      lbl.className = 'fb-metric-label';
      lbl.textContent = m.label;
      const val = document.createElement('div');
      val.className = 'fb-metric-val';
      val.textContent = m.value;
      card.appendChild(lbl);
      card.appendChild(val);
      if (m.delta) {
        const d = document.createElement('div');
        d.className = 'fb-metric-delta';
        d.textContent = m.delta;
        card.appendChild(d);
      }
      grid.appendChild(card);
    }
    inner.appendChild(grid);
  }

  if (studio.markdown?.trim()) {
    const md = document.createElement('div');
    md.className = 'fb-md';
    renderSafeMarkdown(md, studio.markdown);
    inner.appendChild(md);
  }

  // Quick Look floating bottom action capsule (Wake Studio + Finder file pills)
  const hasFiles = Boolean(studio.files && studio.files.length > 0);
  if (opts.onWakeStudio || hasFiles) {
    const bar = document.createElement('div');
    bar.className = 'fb-ql-actions';
    if (opts.onWakeStudio) {
      const wakeBtn = document.createElement('button');
      wakeBtn.type = 'button';
      wakeBtn.className = 'fb-ql-btn fb-ql-btn--primary';
      wakeBtn.disabled = Boolean(opts.waking);
      wakeBtn.textContent = opts.waking
        ? 'Opening Studio…'
        : opts.sleeping
          ? 'Reopen Studio'
          : 'Open Studio';
      wakeBtn.addEventListener('click', () => opts.onWakeStudio?.());
      bar.appendChild(wakeBtn);
    }
    if (studio.files) {
      for (const f of studio.files) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fb-ql-btn';
        btn.title = opts.onRevealFile ? `Reveal ${f.path} in Finder` : f.path;
        const sz = formatBytes(f.sizeBytes);
        btn.textContent = sz
          ? `${f.title || basenameOf(f.path)} · ${sz} ↗`
          : `${f.title || basenameOf(f.path)} ↗`;
        if (opts.onRevealFile && studio.token) {
          btn.addEventListener('click', () => opts.onRevealFile?.(f.path));
        } else {
          btn.disabled = true;
        }
        bar.appendChild(btn);
      }
    }
    inner.appendChild(bar);
  }

  container.appendChild(inner);
}
