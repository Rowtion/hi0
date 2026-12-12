import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import type { DevPortProxyManager } from './dev-port-proxy.js';
import { isValidDevPort } from './dev-port-proxy.js';
import { HI0_STUDIO_KIT_CSS, HI0_STUDIO_KIT_JS } from './studio-kit.js';

export const HI0_MCP_PRESENT_RESOURCE_URI = 'ui://hi0/present-card.html';
export const HI0_MCP_PRESENT_TOOL_NAME = 'hi0_present';
export const HI0_MCP_PRESENT_RPC_TOOL_NAME = 'hi0_present_rpc';

const DEFAULT_PRESENT_GRANT_TTL_MS = 2 * 60 * 60 * 1000;
const DEFAULT_STUDIO_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_MAX_ACTIVE_STUDIOS = 3;
const MAX_PRESENT_GRANTS = 128;
const MAX_INLINE_IMAGE_BYTES = 480 * 1024; // Keeps CallToolResult safely under Antigravity's 1 MiB cap
const MAX_PROXY_REQ_BODY_BYTES = 4 * 1024 * 1024;
const MAX_KIT_STATE_BODY_BYTES = 32 * 1024;
const MAX_STORED_KIT_STATES = 64;
const SAFE_APP_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const SAFE_STUDIO_SCRIPT_RE = /^\/workspace\/[a-zA-Z0-9._/-]+\.(?:py|mjs|js)$/;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export interface PresentBackendGrant {
  token: string;
  sessionKey: string;
  userId: string;
  targetPort: number;
  entryPath: string;
  healthPath: string;
  scriptPath?: string;
  expiresAt: number;
}

export interface PresentAppMeta {
  httpUrl: string;
  frameUrl: string;
  token: string;
  expiresAt: number;
  port: number;
  entryPath: string;
  healthPath: string;
  canWake?: boolean;
}

export class McpPresentGrantStore {
  private readonly grantsByToken = new Map<string, PresentBackendGrant>();
  private readonly tokensBySession = new Map<string, Set<string>>();
  private readonly ttlMs: number;

  constructor(ttlMs = DEFAULT_PRESENT_GRANT_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  private pruneExpired(now = Date.now()): void {
    for (const [token, grant] of this.grantsByToken) {
      if (grant.expiresAt <= now) {
        this.grantsByToken.delete(token);
        const set = this.tokensBySession.get(grant.sessionKey);
        if (set) {
          set.delete(token);
          if (set.size === 0) this.tokensBySession.delete(grant.sessionKey);
        }
      }
    }
  }

  issue(params: {
    sessionKey: string;
    userId: string;
    targetPort: number;
    entryPath: string;
    healthPath: string;
    scriptPath?: string;
  }): PresentBackendGrant {
    const now = Date.now();
    this.pruneExpired(now);

    if (this.grantsByToken.size >= MAX_PRESENT_GRANTS) {
      const oldest = this.grantsByToken.keys().next().value;
      if (oldest !== undefined) {
        const dropped = this.grantsByToken.get(oldest);
        this.grantsByToken.delete(oldest);
        if (dropped) {
          const set = this.tokensBySession.get(dropped.sessionKey);
          set?.delete(oldest);
          if (set && set.size === 0) this.tokensBySession.delete(dropped.sessionKey);
        }
      }
    }

    const token = randomBytes(32).toString('hex');
    const grant: PresentBackendGrant = {
      token,
      sessionKey: params.sessionKey,
      userId: params.userId,
      targetPort: params.targetPort,
      entryPath: params.entryPath,
      healthPath: params.healthPath,
      ...(params.scriptPath ? { scriptPath: params.scriptPath } : {}),
      expiresAt: now + this.ttlMs,
    };
    this.grantsByToken.set(token, grant);
    let set = this.tokensBySession.get(params.sessionKey);
    if (!set) {
      set = new Set<string>();
      this.tokensBySession.set(params.sessionKey, set);
    }
    set.add(token);
    return grant;
  }

  validate(candidate: string | null | undefined): PresentBackendGrant | null {
    if (!candidate || candidate.length < 16) return null;
    const now = Date.now();
    this.pruneExpired(now);
    const direct = this.grantsByToken.get(candidate);
    if (!direct || direct.expiresAt <= now) return null;
    const a = Buffer.from(direct.token, 'utf8');
    const b = Buffer.from(candidate, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return direct;
  }

  revokeSession(sessionKey: string): void {
    const set = this.tokensBySession.get(sessionKey);
    if (!set) return;
    for (const token of set) {
      this.grantsByToken.delete(token);
    }
    this.tokensBySession.delete(sessionKey);
  }
}

export const HI0_PRESENT_TOOL_DEFINITION = {
  name: HI0_MCP_PRESENT_TOOL_NAME,
  title: 'Hi0 Studio App',
  description:
    'Present a deliverable or mount an interactive Studio App inline in the conversation (with one-click pop-out to a full browser tab). Pass `app: { port, path, scriptPath }` pointing to your container HTTP server — Hi0 serves the offline Hi0 Studio Kit (`./__hi0/studio.css` & `./__hi0/studio.js`, Quick Look capsule layout + 6 standard controls + automatic Undo/Redo via `window.hi0.kit.mount`) and injects `window.hi0` (`revealFile`, `askAI`, `sendMessage`, `openDesktopApp`, `switchToDesktop`, `theme`). Passing `scriptPath` enables Scale-to-Zero idle sleep with 0.3s Click-to-Wake. Always include `imagePath` and `files` so history stays viewable offline.',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short studio or deliverable title in the user language.' },
      subtitle: { type: 'string', description: 'Optional concise metadata subtitle.' },
      app: {
        type: 'object',
        description:
          'Container HTTP server serving your Deliverable Studio UI (recommended: load `./__hi0/studio.css` + `./__hi0/studio.js` for unified Stage + Inspector + Action Dock grammar, with live backend APIs on `./api/...`).',
        properties: {
          port: { type: 'number', description: 'Container TCP port (1024-65535).' },
          alias: { type: 'string', description: 'Optional registered DevPortProxy alias.' },
          path: { type: 'string', description: 'Entry HTML path on that port (default "/").' },
          healthPath: {
            type: 'string',
            description: 'Optional GET liveness path (default "/health", falls back to entry path).',
          },
          scriptPath: {
            type: 'string',
            description:
              'Optional container script path under /workspace/ (e.g. from `hi0.studio.serve_http()["scriptPath"]`) enabling automatic Scale-to-Zero idle stop and one-click Wake Studio.',
          },
        },
        additionalProperties: false,
      },
      height: {
        type: 'number',
        description: 'Optional preferred height in px (360-780) when rendered inline on non-side-pane hosts.',
      },
      imagePath: {
        type: 'string',
        description:
          'Optional workspace image path (e.g. "/workspace/out/preview.jpg") embedded as an offline-safe snapshot.',
      },
      markdown: { type: 'string', description: 'Optional crisp Markdown summary for static preview / offline fallback.' },
      metrics: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            value: { type: 'string' },
            delta: { type: 'string' },
          },
          required: ['label', 'value'],
          additionalProperties: false,
        },
      },
      files: {
        type: 'array',
        description: 'Deliverable files inside /workspace shown in the Studio header for one-click Finder reveal.',
        items: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            title: { type: 'string' },
            sizeBytes: { type: 'number' },
          },
          required: ['path'],
          additionalProperties: false,
        },
      },
      openUrl: { type: 'string', description: 'Optional http/https URL for the Open button.' },
    },
    required: ['title'],
    additionalProperties: false,
  },
  _meta: {
    ui: { resourceUri: HI0_MCP_PRESENT_RESOURCE_URI },
    'ui/resourceUri': HI0_MCP_PRESENT_RESOURCE_URI,
  },
} as const;

export const HI0_PRESENT_RPC_TOOL_DEFINITION = {
  name: HI0_MCP_PRESENT_RPC_TOOL_NAME,
  description:
    'Internal MCP App bridge: proxy Deliverable Studio hydration, health checks, Scale-to-Zero sleep/wake, host Finder reveal, and desktop app handoff.',
  inputSchema: {
    type: 'object',
    properties: {
      presentToken: { type: 'string' },
      kind: { type: 'string', enum: ['health', 'reveal', 'open_desktop_app', 'hydrate', 'wake', 'sleep'] },
      payload: { type: 'object' },
    },
    required: ['kind'],
    additionalProperties: false,
  },
  _meta: {
    ui: { visibility: ['app'] },
  },
} as const;

export function sanitizeStudioScriptPath(
  workspaceDir: string | undefined,
  raw: unknown,
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return undefined;
  const normalized = trimmed.startsWith('/workspace/')
    ? trimmed
    : trimmed.startsWith('/')
      ? ''
      : `/workspace/${trimmed.replace(/^\.\/+/, '')}`;
  if (!normalized || normalized.includes('..') || !SAFE_STUDIO_SCRIPT_RE.test(normalized)) {
    return undefined;
  }
  if (workspaceDir && !resolveConfinedWorkspaceFile(workspaceDir, normalized)) {
    return undefined;
  }
  return normalized;
}

export function sanitizeBackendPath(raw: unknown, fallback: string): string | null {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.length > 512) return null;
  if (/[\r\n\0]/.test(trimmed) || trimmed.includes('..') || trimmed.startsWith('//')) {
    return null;
  }
  return trimmed;
}

function sanitizeOpenUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Reject non-http(s) URLs
  }
  return undefined;
}

function resolveConfinedWorkspaceFile(workspaceDir: string | undefined, rawPath: string): string | null {
  if (!workspaceDir) return null;
  const cleaned = rawPath.trim().replace(/^\/workspace\/?/, '').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  try {
    const rootReal = realpathSync(workspaceDir);
    const candidate = resolve(rootReal, cleaned);
    if (candidate !== rootReal && !candidate.startsWith(rootReal + sep)) {
      return null;
    }
    if (!existsSync(candidate)) return null;
    const realTarget = realpathSync(candidate);
    if (realTarget !== rootReal && !realTarget.startsWith(rootReal + sep)) {
      return null;
    }
    return realTarget;
  } catch {
    return null;
  }
}

function loadPreviewImageSnapshot(
  workspaceDir: string | undefined,
  rawImagePath: string,
): { previewDataUrl?: string; previewNote?: string } {
  const fullPath = resolveConfinedWorkspaceFile(workspaceDir, rawImagePath);
  if (!fullPath) {
    return { previewNote: `Preview file not found in workspace: ${rawImagePath}` };
  }
  const ext = extname(fullPath).toLowerCase();
  const mime = IMAGE_MIME_BY_EXT[ext];
  if (!mime) {
    return { previewNote: `Unsupported preview image format: ${ext || 'unknown'}` };
  }
  try {
    const st = statSync(fullPath);
    if (!st.isFile()) return { previewNote: 'Preview target is not a file.' };
    if (st.size > MAX_INLINE_IMAGE_BYTES) {
      return {
        previewNote: `Preview image (${(st.size / 1024).toFixed(0)} KB) exceeds inline snapshot cap (${Math.round(MAX_INLINE_IMAGE_BYTES / 1024)} KB).`,
      };
    }
    const bytes = readFileSync(fullPath);
    return {
      previewDataUrl: `data:${mime};base64,${bytes.toString('base64')}`,
    };
  } catch {
    return { previewNote: 'Failed to read preview image.' };
  }
}

export interface PersistedStudioKitState {
  state: Record<string, string | number | boolean>;
  stageView?: string;
  updatedAt: number;
}

export interface BridgeInjectionOptions {
  initialTheme?: 'light' | 'dark';
  initialKitState?: PersistedStudioKitState | null;
}

function serializeInlineScriptJson(value: unknown): string {
  return JSON.stringify(value ?? null)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function sanitizePersistedKitState(raw: unknown): PersistedStudioKitState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawState = obj.state;
  const cleanState: Record<string, string | number | boolean> = {};
  if (rawState && typeof rawState === 'object' && !Array.isArray(rawState)) {
    const entries = Object.entries(rawState as Record<string, unknown>).slice(0, 48);
    for (const [k, v] of entries) {
      const key = k.trim().slice(0, 64);
      if (!key) continue;
      if (typeof v === 'boolean') {
        cleanState[key] = v;
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        cleanState[key] = v;
      } else if (typeof v === 'string') {
        cleanState[key] = v.slice(0, 512);
      }
    }
  }
  const stageView =
    typeof obj.stageView === 'string' && obj.stageView.trim()
      ? obj.stageView.trim().slice(0, 64)
      : undefined;
  return {
    state: cleanState,
    ...(stageView ? { stageView } : {}),
    updatedAt: Date.now(),
  };
}

function buildInjectedBridgeScript(baseHref: string, opts?: BridgeInjectionOptions): string {
  const safeBaseHref = baseHref.replace(/["<>]/g, '');
  const explicitThemeJson =
    opts?.initialTheme === 'light' || opts?.initialTheme === 'dark'
      ? JSON.stringify(opts.initialTheme)
      : 'null';
  const savedStateJson = serializeInlineScriptJson(opts?.initialKitState ?? null);
  const bridgeJs = `(function(){
if(window.hi0&&window.hi0.__bridge)return;
var pending={};var seq=0;var themeListeners=[];var cmdListeners=[];
var standalone=(function(){try{return window.parent===window;}catch(_){return false;}})();
var frameMatch=/^\\/api\\/mcp-app-proxy\\/frame\\/([^\\/]+)/.exec(location.pathname||'');
var standaloneToken=frameMatch?decodeURIComponent(frameMatch[1]):'';
var explicitTheme=${explicitThemeJson};
var sysLight=Boolean(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches);
var defaultTheme=explicitTheme||(sysLight?'light':'dark');
function stampTheme(t){
  document.documentElement.dataset.theme=t;
  document.documentElement.dataset.hi0Theme=t;
}
stampTheme(defaultTheme);
var hi0={
  __bridge:true,
  isStandalone:standalone,
  theme:defaultTheme,
  initialKitState:${savedStateJson},
  files:[],
  onThemeChange:function(fn){if(typeof fn==='function'){themeListeners.push(fn);fn(hi0.theme);}},
  onCommand:function(fn){if(typeof fn==='function'){cmdListeners.push(fn);}},
  setHistoryState:function(info){
    if(standalone||!info||typeof info!=='object')return;
    try{window.parent.postMessage({type:'hi0:bridge:history',supported:Boolean(info.supported),canUndo:Boolean(info.canUndo),canRedo:Boolean(info.canRedo)},'*');}catch(_){}
  },
  saveKitState:function(snap){
    if(!snap||typeof snap!=='object')return Promise.resolve({ok:false});
    hi0.initialKitState=snap;
    return fetch('./__hi0/state',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(snap)}).then(function(r){return r.json().catch(function(){return {ok:r.ok};});}).catch(function(){return {ok:false};});
  },
  _call:function(action,payload){
    if(standalone&&standaloneToken&&(action==='reveal'||action==='open_desktop_app')){
      var ep=action==='reveal'?'/api/mcp-app-proxy/reveal':'/api/mcp-app-proxy/open-desktop';
      return fetch(ep,{method:'POST',headers:{'Content-Type':'application/json','X-Hi0-Present-Token':standaloneToken},body:JSON.stringify(payload||{})}).then(function(r){return r.json().catch(function(){return {ok:r.ok};});}).catch(function(e){return {ok:false,error:String(e)};});
    }
    if(standalone&&action==='open_link'&&payload&&payload.url){
      try{window.open(String(payload.url),'_blank','noopener');return Promise.resolve({ok:true});}catch(e){return Promise.resolve({ok:false,error:String(e)});}
    }
    return new Promise(function(resolve){
      var id='h'+(++seq)+'_'+Date.now();
      pending[id]=resolve;
      try{window.parent.postMessage({type:'hi0:bridge:req',id:id,action:action,payload:payload||{}},'*');}
      catch(e){delete pending[id];resolve({ok:false,error:String(e)});}
      setTimeout(function(){if(pending[id]){delete pending[id];resolve({ok:false,error:'timeout'});}},15000);
    });
  },
  revealFile:function(path){return hi0._call('reveal',{path:String(path||'')});},
  askAI:function(text,label){return hi0._call('ask_ai',{text:String(text||''),label:label?String(label):undefined});},
  sendMessage:function(text){return hi0._call('send_message',{text:String(text||'')});},
  openDesktopApp:function(app,args){return hi0._call('open_desktop_app',{app:String(app||''),args:Array.isArray(args)?args.map(String):[]});},
  switchToDesktop:function(){return hi0._call('switch_to_desktop',{});},
  openLink:function(url){return hi0._call('open_link',{url:String(url||'')});}
};
window.addEventListener('message',function(ev){
  var d=ev.data;if(!d||typeof d!=='object')return;
  if(d.type==='hi0:bridge:res'&&d.id&&pending[d.id]){var fn=pending[d.id];delete pending[d.id];fn(d.result||{ok:true});}
  else if(d.type==='hi0:bridge:init'){
    if(d.theme==='light'||d.theme==='dark'){hi0.theme=d.theme;stampTheme(d.theme);themeListeners.forEach(function(fn){try{fn(d.theme);}catch(_){}});}
    if(Array.isArray(d.files))hi0.files=d.files;
  }
  else if(d.type==='hi0:bridge:cmd'&&typeof d.command==='string'){
    cmdListeners.forEach(function(fn){try{fn(d.command);}catch(_){}});
  }
});
window.hi0=hi0;
try{window.parent.postMessage({type:'hi0:bridge:ready'},'*');}catch(_){}
})();`;
  return `<base href="${safeBaseHref}"><script>${bridgeJs}</script>`;
}

export function injectHi0BridgeIntoHtml(
  html: string,
  baseHref: string,
  opts?: BridgeInjectionOptions,
): string {
  const snippet = buildInjectedBridgeScript(baseHref, opts);
  // Avoid adding duplicate <base> if the page already defines one
  const hasBase = /<base\b/i.test(html);
  const toInsert = hasBase ? snippet.replace(/<base[^>]*>/i, '') : snippet;
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${toInsert}`);
  }
  if (/<html\b[^>]*>/i.test(html)) {
    return html.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>${toInsert}</head>`);
  }
  return `${toInsert}\n${html}`;
}

function readRawRequestBody(req: IncomingMessage, maxBytes = MAX_PROXY_REQ_BODY_BYTES): Promise<Buffer> {
  return new Promise((resolvePromise, rejectPromise) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        rejectPromise(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => resolvePromise(Buffer.concat(chunks)));
    req.on('error', rejectPromise);
  });
}

export interface McpPresentControllerDeps {
  devPortProxy: Pick<
    DevPortProxyManager,
    'resolveGuestBackendPort' | 'requestGuestJson' | 'requestGuestHttp'
  >;
  grantStore: McpPresentGrantStore;
  getWorkspaceDir: () => string | undefined;
  getHttpOrigin: () => string;
  readJsonBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  revealWorkspaceFile?: (absoluteHostPath: string) => Promise<void>;
  launchDesktopApp?: (app: string, args: string[]) => Promise<{ ok: boolean; error?: string }>;
  stopStudioBackend?: (target: { port: number; scriptPath?: string }) => Promise<void>;
  wakeStudioBackend?: (target: {
    port: number;
    scriptPath: string;
    healthPath: string;
    entryPath: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  idleTimeoutMs?: number;
  maxActiveStudios?: number;
}

const MAX_STORED_PRESENTATIONS = 64;

export function createMcpPresentController(deps: McpPresentControllerDeps) {
  const presentationsById = new Map<string, PresentAppMeta>();
  const kitStateByKey = new Map<string, PersistedStudioKitState>();
  const activeStudios = new Map<number, { port: number; scriptPath?: string; lastActivityAt: number }>();
  const idleTimeoutMs = deps.idleTimeoutMs ?? DEFAULT_STUDIO_IDLE_TIMEOUT_MS;
  const maxActiveStudios = Math.max(1, deps.maxActiveStudios ?? DEFAULT_MAX_ACTIVE_STUDIOS);

  const kitStateKeyForGrant = (grant: PresentBackendGrant): string =>
    `${grant.userId}:${grant.scriptPath || `port:${grant.targetPort}`}:${grant.entryPath}`;

  const resolveConfinedKitStateFile = (grant: PresentBackendGrant): string | null => {
    if (!grant.scriptPath) return null;
    const wsDir = deps.getWorkspaceDir();
    if (!wsDir) return null;
    const realScript = resolveConfinedWorkspaceFile(wsDir, grant.scriptPath);
    if (!realScript) return null;
    try {
      const rootReal = realpathSync(wsDir);
      const scriptDir = dirname(realScript);
      if (scriptDir !== rootReal && !scriptDir.startsWith(rootReal + sep)) return null;
      // Only persist alongside studio subdirectory scripts (never clutter workspace root)
      if (scriptDir === rootReal) return null;
      return join(scriptDir, '.hi0-kit-state.json');
    } catch {
      return null;
    }
  };

  const readKitStateForGrant = (grant: PresentBackendGrant): PersistedStudioKitState | null => {
    const key = kitStateKeyForGrant(grant);
    const mem = kitStateByKey.get(key);
    if (mem) return mem;
    const diskFile = resolveConfinedKitStateFile(grant);
    if (!diskFile || !existsSync(diskFile)) return null;
    try {
      const st = statSync(diskFile);
      if (!st.isFile() || st.size > MAX_KIT_STATE_BODY_BYTES) return null;
      const parsed = JSON.parse(readFileSync(diskFile, 'utf8')) as unknown;
      const clean = sanitizePersistedKitState(parsed);
      if (clean) {
        if (kitStateByKey.size >= MAX_STORED_KIT_STATES) {
          const oldest = kitStateByKey.keys().next().value;
          if (oldest !== undefined) kitStateByKey.delete(oldest);
        }
        kitStateByKey.set(key, clean);
      }
      return clean;
    } catch {
      return null;
    }
  };

  const saveKitStateForGrant = (grant: PresentBackendGrant, next: PersistedStudioKitState): void => {
    const key = kitStateKeyForGrant(grant);
    kitStateByKey.delete(key);
    if (kitStateByKey.size >= MAX_STORED_KIT_STATES) {
      const oldest = kitStateByKey.keys().next().value;
      if (oldest !== undefined) kitStateByKey.delete(oldest);
    }
    kitStateByKey.set(key, next);
    const diskFile = resolveConfinedKitStateFile(grant);
    if (diskFile) {
      try {
        writeFileSync(diskFile, JSON.stringify(next), 'utf8');
      } catch {
        // Non-fatal if workspace is read-only
      }
    }
  };

  const touchStudioPort = (port: number, scriptPath?: string): void => {
    const existing = activeStudios.get(port);
    activeStudios.set(port, {
      port,
      scriptPath: scriptPath || existing?.scriptPath,
      lastActivityAt: Date.now(),
    });
  };

  const enforceStudioLruCap = (keepPort: number): void => {
    if (activeStudios.size <= maxActiveStudios) return;
    const candidates = [...activeStudios.values()]
      .filter((s) => s.port !== keepPort)
      .sort((a, b) => a.lastActivityAt - b.lastActivityAt);
    while (activeStudios.size > maxActiveStudios && candidates.length > 0) {
      const victim = candidates.shift()!;
      activeStudios.delete(victim.port);
      if (deps.stopStudioBackend) {
        void deps.stopStudioBackend({ port: victim.port, scriptPath: victim.scriptPath }).catch(() => undefined);
      }
    }
  };

  const sweepIdleStudios = (now = Date.now()): number => {
    if (!deps.stopStudioBackend || idleTimeoutMs <= 0) return 0;
    let stopped = 0;
    for (const [port, entry] of activeStudios) {
      if (now - entry.lastActivityAt >= idleTimeoutMs) {
        activeStudios.delete(port);
        stopped += 1;
        void deps.stopStudioBackend({ port: entry.port, scriptPath: entry.scriptPath }).catch(() => undefined);
      }
    }
    return stopped;
  };

  const sweepTimer =
    deps.stopStudioBackend && idleTimeoutMs > 0
      ? setInterval(() => {
          sweepIdleStudios();
        }, Math.min(60_000, Math.max(1_000, Math.floor(idleTimeoutMs / 2))))
      : null;
  sweepTimer?.unref?.();

  const dispose = (): void => {
    if (sweepTimer) clearInterval(sweepTimer);
  };

  const listActiveStudios = () => [...activeStudios.values()];

  const rememberPresentationMeta = (id: string, meta: PresentAppMeta): void => {
    if (presentationsById.size >= MAX_STORED_PRESENTATIONS) {
      const oldest = presentationsById.keys().next().value;
      if (oldest !== undefined) presentationsById.delete(oldest);
    }
    presentationsById.set(id, meta);
  };

  const handlePresentToolCall = async (
    args: Record<string, unknown>,
    ctx: { sessionKey: string; userId: string; resourceUri?: string },
  ): Promise<{
    isError: boolean;
    content: Array<Record<string, unknown>>;
    structuredContent: Record<string, unknown>;
    _meta?: Record<string, unknown>;
  }> => {
    const title = typeof args.title === 'string' ? args.title.trim().slice(0, 140) : '';
    if (!title) {
      const err = { ok: false, error: 'hi0_present requires a non-empty `title`.' };
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(err) }],
        structuredContent: err,
      };
    }

    const subtitle = typeof args.subtitle === 'string' ? args.subtitle.trim().slice(0, 200) : undefined;
    const markdown = typeof args.markdown === 'string' ? args.markdown.slice(0, 16_000) : undefined;
    const height =
      typeof args.height === 'number' && Number.isFinite(args.height)
        ? Math.max(360, Math.min(780, Math.round(args.height)))
        : undefined;
    const workspaceDir = deps.getWorkspaceDir();

    const imageSnap =
      typeof args.imagePath === 'string' && args.imagePath.trim()
        ? loadPreviewImageSnapshot(workspaceDir, args.imagePath.trim())
        : {};

    const metrics = Array.isArray(args.metrics)
      ? args.metrics
          .filter(
            (m): m is { label: string; value: string; delta?: string } =>
              Boolean(
                m &&
                  typeof m === 'object' &&
                  typeof (m as { label?: unknown }).label === 'string' &&
                  typeof (m as { value?: unknown }).value === 'string',
              ),
          )
          .slice(0, 6)
          .map((m) => ({
            label: m.label.slice(0, 64),
            value: m.value.slice(0, 64),
            ...(typeof m.delta === 'string' && m.delta.trim() ? { delta: m.delta.trim().slice(0, 32) } : {}),
          }))
      : undefined;

    const files = Array.isArray(args.files)
      ? args.files
          .filter(
            (f): f is { path: string; title?: string } =>
              Boolean(f && typeof f === 'object' && typeof (f as { path?: unknown }).path === 'string'),
          )
          .slice(0, 12)
          .map((f) => {
            const confined = resolveConfinedWorkspaceFile(workspaceDir, f.path);
            let sizeBytes: number | undefined;
            if (confined) {
              try {
                const st = statSync(confined);
                if (st.isFile()) sizeBytes = st.size;
              } catch {
                // Ignore stat failure
              }
            }
            return {
              path: f.path.trim(),
              ...(typeof f.title === 'string' && f.title.trim() ? { title: f.title.trim().slice(0, 80) } : {}),
              ...(sizeBytes !== undefined ? { sizeBytes } : {}),
            };
          })
      : undefined;

    let presentMeta: PresentAppMeta | undefined;
    let hasApp = false;
    let openUrl = sanitizeOpenUrl(args.openUrl);

    if (args.app && typeof args.app === 'object' && !Array.isArray(args.app)) {
      const a = args.app as {
        port?: unknown;
        alias?: unknown;
        path?: unknown;
        healthPath?: unknown;
        scriptPath?: unknown;
      };
      const entryPath = sanitizeBackendPath(a.path, '/');
      const healthPath = sanitizeBackendPath(a.healthPath, '/health');
      if (!entryPath || !healthPath) {
        const err = { ok: false, error: 'Invalid app.path or app.healthPath.' };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(err) }],
          structuredContent: err,
        };
      }
      const rawPort = typeof a.port === 'number' && Number.isInteger(a.port) ? a.port : undefined;
      const rawAlias = typeof a.alias === 'string' ? a.alias.trim() : undefined;
      if (rawPort !== undefined && !isValidDevPort(rawPort)) {
        const err = { ok: false, error: `Invalid or reserved app port: ${rawPort}` };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(err) }],
          structuredContent: err,
        };
      }
      const resolvedPort = await deps.devPortProxy.resolveGuestBackendPort({
        port: rawPort,
        alias: rawAlias,
      });
      if (!resolvedPort) {
        const err = { ok: false, error: 'Unable to resolve container app port or alias.' };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(err) }],
          structuredContent: err,
        };
      }

      const scriptPath = sanitizeStudioScriptPath(workspaceDir, a.scriptPath);
      const canWake = Boolean(scriptPath && deps.wakeStudioBackend);

      const grant = deps.grantStore.issue({
        sessionKey: ctx.sessionKey,
        userId: ctx.userId,
        targetPort: resolvedPort,
        entryPath,
        healthPath,
        ...(scriptPath ? { scriptPath } : {}),
      });
      touchStudioPort(resolvedPort, scriptPath);
      enforceStudioLruCap(resolvedPort);
      const httpUrl = deps.getHttpOrigin().replace(/\/+$/, '');
      const normalizedEntry = entryPath.startsWith('/') ? entryPath : `/${entryPath}`;
      const frameUrl = `${httpUrl}/api/mcp-app-proxy/frame/${grant.token}${normalizedEntry}`;
      presentMeta = {
        httpUrl,
        frameUrl,
        token: grant.token,
        expiresAt: grant.expiresAt,
        port: resolvedPort,
        entryPath: normalizedEntry,
        healthPath,
        ...(canWake ? { canWake: true } : {}),
      };
      hasApp = true;
    }

    const kind: 'app' | 'card' = hasApp ? 'app' : 'card';
    const presentationId = `pres_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;

    if (presentMeta) {
      rememberPresentationMeta(presentationId, presentMeta);
    }

    const structuredContent: Record<string, unknown> = {
      ok: true,
      id: presentationId,
      kind,
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(height ? { height } : {}),
      ...(presentMeta?.canWake ? { canWake: true } : {}),
      ...(imageSnap.previewDataUrl ? { previewDataUrl: imageSnap.previewDataUrl } : {}),
      ...(imageSnap.previewNote ? { previewNote: imageSnap.previewNote } : {}),
      ...(markdown ? { markdown } : {}),
      ...(metrics && metrics.length > 0 ? { metrics } : {}),
      ...(files && files.length > 0 ? { files } : {}),
      ...(openUrl ? { openUrl } : {}),
      hasApp,
    };

    // Model-visible summary MUST NEVER contain previewDataUrl bloat or scoped presentToken
    const modelSummary = {
      ok: true,
      presented: true,
      kind,
      title,
      ...(subtitle ? { subtitle } : {}),
      hasApp,
      ...(presentMeta ? { port: presentMeta.port, entryPath: presentMeta.entryPath } : {}),
      hasPreviewImage: Boolean(imageSnap.previewDataUrl),
      ...(imageSnap.previewNote ? { previewNote: imageSnap.previewNote } : {}),
      ...(files && files.length > 0 ? { files: files.map((f) => f.path) } : {}),
    };

    const effectiveResourceUri = ctx.resourceUri?.trim() || HI0_MCP_PRESENT_RESOURCE_URI;

    return {
      isError: false,
      content: [{ type: 'text', text: JSON.stringify(modelSummary) }],
      structuredContent,
      _meta: {
        ui: { resourceUri: effectiveResourceUri },
        'ui/resourceUri': effectiveResourceUri,
        ...(presentMeta ? { 'hi0/present': presentMeta } : {}),
      },
    };
  };

  const executeRpcForGrant = async (
    token: string | null | undefined,
    kind: 'health' | 'reveal' | 'open_desktop_app' | 'wake' | 'sleep',
    payload?: Record<string, unknown>,
  ): Promise<{ ok: boolean; status: number; data?: unknown; error?: string }> => {
    const grant = deps.grantStore.validate(token);
    if (!grant) {
      return { ok: false, status: 403, error: 'INVALID_PRESENT_TOKEN: Scoped present token required.' };
    }

    if (kind === 'sleep') {
      activeStudios.delete(grant.targetPort);
      if (deps.stopStudioBackend) {
        await deps
          .stopStudioBackend({ port: grant.targetPort, scriptPath: grant.scriptPath })
          .catch(() => undefined);
      }
      return {
        ok: true,
        status: 200,
        data: {
          ok: true,
          port: grant.targetPort,
          stopped: Boolean(deps.stopStudioBackend),
          canWake: Boolean(grant.scriptPath && deps.wakeStudioBackend),
        },
      };
    }

    const probeHealthy = async (): Promise<{ ok: boolean; status: number; error?: string }> => {
      const healthRes = await deps.devPortProxy.requestGuestHttp(grant.targetPort, {
        method: 'GET',
        path: grant.healthPath,
        timeoutMs: 3_500,
        maxResponseBytes: 512 * 1024,
      });
      if (healthRes.ok) return { ok: true, status: 200 };
      if (healthRes.status === 404 && grant.entryPath !== grant.healthPath) {
        const entryRes = await deps.devPortProxy.requestGuestHttp(grant.targetPort, {
          method: 'GET',
          path: grant.entryPath,
          timeoutMs: 3_500,
          maxResponseBytes: 512 * 1024,
        });
        if (entryRes.ok) return { ok: true, status: 200 };
      }
      return {
        ok: false,
        status: healthRes.status || 502,
        error: healthRes.error || `App backend unavailable (HTTP ${healthRes.status})`,
      };
    };

    if (kind === 'wake') {
      const alreadyUp = await probeHealthy();
      if (alreadyUp.ok) {
        touchStudioPort(grant.targetPort, grant.scriptPath);
        enforceStudioLruCap(grant.targetPort);
        return { ok: true, status: 200, data: { ok: true, port: grant.targetPort, woke: false } };
      }
      if (!grant.scriptPath || !deps.wakeStudioBackend) {
        return {
          ok: false,
          status: 503,
          error: 'Studio backend offline (no wake script registered).',
        };
      }
      const woke = await deps.wakeStudioBackend({
        port: grant.targetPort,
        scriptPath: grant.scriptPath,
        healthPath: grant.healthPath,
        entryPath: grant.entryPath,
      });
      if (!woke.ok) {
        return { ok: false, status: 502, error: woke.error || 'Failed to wake Studio backend.' };
      }
      touchStudioPort(grant.targetPort, grant.scriptPath);
      enforceStudioLruCap(grant.targetPort);
      return { ok: true, status: 200, data: { ok: true, port: grant.targetPort, woke: true } };
    }

    if (kind === 'reveal') {
      if (!deps.revealWorkspaceFile) {
        return { ok: false, status: 501, error: 'Host file reveal is unavailable in this environment.' };
      }
      const rawPath = typeof payload?.path === 'string' ? payload.path.trim() : '';
      const confined = rawPath ? resolveConfinedWorkspaceFile(deps.getWorkspaceDir(), rawPath) : null;
      if (!confined) {
        return { ok: false, status: 404, error: `Workspace file not found: ${rawPath || '(empty)'}` };
      }
      try {
        await deps.revealWorkspaceFile(confined);
        return { ok: true, status: 200, data: { ok: true, revealed: rawPath } };
      } catch (err) {
        return { ok: false, status: 500, error: (err as Error).message };
      }
    }

    if (kind === 'open_desktop_app') {
      if (!deps.launchDesktopApp) {
        return { ok: false, status: 501, error: 'Desktop app launch is unavailable in this environment.' };
      }
      const appId = typeof payload?.app === 'string' ? payload.app.trim() : '';
      if (!appId || !SAFE_APP_ID_RE.test(appId)) {
        return { ok: false, status: 400, error: 'Invalid desktop app identifier.' };
      }
      const rawArgs = Array.isArray(payload?.args) ? payload.args.slice(0, 8) : [];
      const safeArgs: string[] = [];
      for (const item of rawArgs) {
        if (typeof item !== 'string') continue;
        const s = item.trim();
        if (!s || s.length > 512 || /[\r\n\0]/.test(s)) continue;
        safeArgs.push(s);
      }
      const res = await deps.launchDesktopApp(appId, safeArgs);
      return res.ok
        ? { ok: true, status: 200, data: { ok: true, app: appId } }
        : { ok: false, status: 502, error: res.error || `Failed to launch ${appId}` };
    }

    // Health check: try configured healthPath first; if 404 (e.g. plain static HTTP server), fall back to entryPath
    const health = await probeHealthy();
    if (health.ok) {
      touchStudioPort(grant.targetPort, grant.scriptPath);
      return { ok: true, status: 200, data: { ok: true, port: grant.targetPort } };
    }
    return {
      ok: false,
      status: health.status,
      error: health.error,
    };
  };

  const handlePresentRpcToolCall = async (args: Record<string, unknown>): Promise<{
    isError: boolean;
    content: Array<Record<string, unknown>>;
    structuredContent: Record<string, unknown>;
  }> => {
    const token = typeof args.presentToken === 'string' ? args.presentToken.trim() : '';
    const kind = args.kind;
    const payload =
      args.payload && typeof args.payload === 'object' && !Array.isArray(args.payload)
        ? (args.payload as Record<string, unknown>)
        : undefined;

    if (kind === 'hydrate') {
      const presId = typeof payload?.presentationId === 'string' ? payload.presentationId.trim() : '';
      const stored = presId ? presentationsById.get(presId) : undefined;
      if (!stored) {
        const err = { ok: false, status: 404, error: 'Presentation session not found or expired.' };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(err) }],
          structuredContent: err,
        };
      }
      const grant = deps.grantStore.validate(stored.token);
      if (!grant) {
        presentationsById.delete(presId);
        const err = { ok: false, status: 403, error: 'Presentation session token has expired or been revoked.' };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(err) }],
          structuredContent: err,
        };
      }
      const out = { ok: true, status: 200, data: stored };
      return {
        isError: false,
        content: [{ type: 'text', text: JSON.stringify(out) }],
        structuredContent: out,
      };
    }

    if (
      kind !== 'health' &&
      kind !== 'reveal' &&
      kind !== 'open_desktop_app' &&
      kind !== 'wake' &&
      kind !== 'sleep'
    ) {
      const err = {
        ok: false,
        error:
          'Invalid hi0_present_rpc kind (expected "health", "reveal", "open_desktop_app", "hydrate", "wake", or "sleep").',
      };
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(err) }],
        structuredContent: err,
      };
    }
    const res = await executeRpcForGrant(token, kind, payload);
    const out = res.ok
      ? { ok: true, status: res.status, data: res.data }
      : { ok: false, status: res.status, error: res.error ?? 'Proxy request failed' };
    return {
      isError: !res.ok,
      content: [{ type: 'text', text: JSON.stringify(out) }],
      structuredContent: out,
    };
  };

  const writeCorsJson = (
    req: IncomingMessage,
    res: ServerResponse,
    status: number,
    payload: unknown,
  ): void => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Hi0-Present-Token');
    res.setHeader('Cache-Control', 'no-store');
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(payload));
  };

  const handleHttpProxyRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<boolean> => {
    // 1. Token-scoped Open Hybrid App reverse proxy: /api/mcp-app-proxy/frame/<token>[/<subpath>]
    const framePrefix = '/api/mcp-app-proxy/frame/';
    if (url.pathname.startsWith(framePrefix)) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, X-Requested-With');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return true;
      }

      const rest = url.pathname.slice(framePrefix.length);
      const slashIdx = rest.indexOf('/');
      const token = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
      const subPathRaw = slashIdx === -1 ? '/' : rest.slice(slashIdx);
      const grant = deps.grantStore.validate(token);
      if (!grant) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Invalid or expired Hi0 Studio session token.');
        return true;
      }

      const subPath = sanitizeBackendPath(subPathRaw, '/');
      if (!subPath) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Invalid studio asset path.');
        return true;
      }

      // Built-in offline Hi0 Studio Kit assets served straight from Hub (zero container round-trip)
      if (subPath === '/__hi0/studio.css' || subPath.endsWith('/__hi0/studio.css')) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        res.end(HI0_STUDIO_KIT_CSS, 'utf8');
        return true;
      }
      if (subPath === '/__hi0/studio.js' || subPath.endsWith('/__hi0/studio.js')) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.end(HI0_STUDIO_KIT_JS, 'utf8');
        return true;
      }
      if (subPath === '/__hi0/state' || subPath.endsWith('/__hi0/state')) {
        const m = (req.method ?? 'GET').toUpperCase();
        if (m === 'GET') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: true, data: readKitStateForGrant(grant) }), 'utf8');
          return true;
        }
        if (m === 'POST') {
          let rawBuf: Buffer;
          try {
            rawBuf = await readRawRequestBody(req, MAX_KIT_STATE_BODY_BYTES);
          } catch (err) {
            res.statusCode = 413;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: (err as Error).message }), 'utf8');
            return true;
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(rawBuf.toString('utf8') || '{}');
          } catch {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), 'utf8');
            return true;
          }
          const clean = sanitizePersistedKitState(parsed);
          if (!clean) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: 'Invalid Studio Kit state payload' }), 'utf8');
            return true;
          }
          saveKitStateForGrant(grant, clean);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: true }), 'utf8');
          return true;
        }
        res.statusCode = 405;
        res.end('Method not allowed');
        return true;
      }

      touchStudioPort(grant.targetPort, grant.scriptPath);

      const methodRaw = (req.method ?? 'GET').toUpperCase();
      if (
        methodRaw !== 'GET' &&
        methodRaw !== 'POST' &&
        methodRaw !== 'PUT' &&
        methodRaw !== 'PATCH' &&
        methodRaw !== 'DELETE' &&
        methodRaw !== 'HEAD'
      ) {
        res.statusCode = 405;
        res.end('Method not allowed');
        return true;
      }

      let reqBody: Buffer | undefined;
      if (methodRaw !== 'GET' && methodRaw !== 'HEAD') {
        try {
          reqBody = await readRawRequestBody(req);
        } catch (err) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end((err as Error).message);
          return true;
        }
      }

      const fwdHeaders: Record<string, string> = {};
      if (typeof req.headers['content-type'] === 'string') {
        fwdHeaders['Content-Type'] = req.headers['content-type'];
      }
      if (typeof req.headers.accept === 'string') {
        fwdHeaders['Accept'] = req.headers.accept;
      }

      const rawThemeParam = url.searchParams.get('__hi0_theme');
      const requestedTheme: 'light' | 'dark' | undefined =
        rawThemeParam === 'light' || rawThemeParam === 'dark' ? rawThemeParam : undefined;
      let cleanSearch = url.search || '';
      if (url.searchParams.has('__hi0_theme')) {
        const fwdParams = new URLSearchParams(url.searchParams);
        fwdParams.delete('__hi0_theme');
        const qs = fwdParams.toString();
        cleanSearch = qs ? `?${qs}` : '';
      }

      const targetPath = `${subPath}${cleanSearch}`;
      const upstream = await deps.devPortProxy.requestGuestHttp(grant.targetPort, {
        method: methodRaw,
        path: targetPath,
        headers: fwdHeaders,
        body: reqBody,
        timeoutMs: 25_000,
        maxResponseBytes: 8 * 1024 * 1024,
      });

      res.statusCode = upstream.status || 502;
      const contentType = upstream.contentType || 'application/octet-stream';
      res.setHeader('Content-Type', contentType);

      if (methodRaw === 'HEAD') {
        res.end();
        return true;
      }

      if (upstream.ok && /^text\/html\b/i.test(contentType)) {
        // Compute base href directory inside /api/mcp-app-proxy/frame/<token>/...
        const dirPath = subPath.endsWith('/') ? subPath : subPath.slice(0, subPath.lastIndexOf('/') + 1) || '/';
        const baseHref = `${framePrefix}${token}${dirPath}`;
        const htmlText = upstream.body.toString('utf8');
        const savedKitState = readKitStateForGrant(grant);
        const injected = injectHi0BridgeIntoHtml(htmlText, baseHref, {
          ...(requestedTheme ? { initialTheme: requestedTheme } : {}),
          ...(savedKitState ? { initialKitState: savedKitState } : {}),
        });
        res.end(injected, 'utf8');
        return true;
      }

      res.end(upstream.body);
      return true;
    }

    // 2. Scoped JSON RPC helper endpoints: health / reveal / open-desktop / wake / sleep
    if (
      url.pathname !== '/api/mcp-app-proxy/health' &&
      url.pathname !== '/api/mcp-app-proxy/reveal' &&
      url.pathname !== '/api/mcp-app-proxy/open-desktop' &&
      url.pathname !== '/api/mcp-app-proxy/wake' &&
      url.pathname !== '/api/mcp-app-proxy/sleep'
    ) {
      return false;
    }

    if (req.method === 'OPTIONS') {
      const origin = req.headers.origin;
      if (origin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      } else {
        res.setHeader('Access-Control-Allow-Origin', '*');
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Hi0-Present-Token');
      res.statusCode = 204;
      res.end();
      return true;
    }

    const headerToken = req.headers['x-hi0-present-token'];
    const token =
      (Array.isArray(headerToken) ? headerToken[0] : headerToken)?.trim() ||
      url.searchParams.get('token')?.trim() ||
      '';

    if (url.pathname === '/api/mcp-app-proxy/health') {
      if (req.method !== 'GET') {
        writeCorsJson(req, res, 405, { ok: false, error: 'Method not allowed' });
        return true;
      }
      const result = await executeRpcForGrant(token, 'health');
      writeCorsJson(req, res, result.ok ? 200 : result.status, result);
      return true;
    }

    if (req.method !== 'POST') {
      writeCorsJson(req, res, 405, { ok: false, error: 'Method not allowed' });
      return true;
    }

    if (url.pathname === '/api/mcp-app-proxy/wake') {
      const result = await executeRpcForGrant(token, 'wake');
      writeCorsJson(req, res, result.ok ? 200 : result.status, result);
      return true;
    }

    if (url.pathname === '/api/mcp-app-proxy/sleep') {
      const result = await executeRpcForGrant(token, 'sleep');
      writeCorsJson(req, res, result.ok ? 200 : result.status, result);
      return true;
    }

    let body: Record<string, unknown>;
    try {
      body = await deps.readJsonBody(req);
    } catch (err) {
      writeCorsJson(req, res, 400, { ok: false, error: (err as Error).message });
      return true;
    }

    const kind = url.pathname === '/api/mcp-app-proxy/reveal' ? 'reveal' : 'open_desktop_app';
    const result = await executeRpcForGrant(token, kind, body);
    writeCorsJson(req, res, result.ok ? 200 : result.status, result);
    return true;
  };

  return {
    listActiveStudios,
    sweepIdleStudios,
    dispose,
    handlePresentToolCall,
    handlePresentRpcToolCall,
    handleHttpProxyRequest,
  };
}
