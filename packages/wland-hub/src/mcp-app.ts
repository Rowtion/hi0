import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ControlState } from '@hi0/protocol';
import type { WebSocket } from 'ws';
import type { InputArbiter } from './index.js';
import type { McpToolSchemaDescriptor } from './mcp-runtime.js';
import type { ShadowCompositor } from './shadow-compositor.js';
import type { VmStatus } from './vm-driver.js';

export const MCP_APP_EXTENSION_ID = 'io.modelcontextprotocol/ui';
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';
export const HI0_MCP_APP_RESOURCE_URI = 'ui://hi0/live-desktop.html';

export const HI0_MCP_APP_HIDDEN_TOOL_NAMES = [
  'hi0_app_frame',
  'hi0_app_control',
  'hi0_app_input',
] as const;

export type Hi0McpAppHiddenToolName = (typeof HI0_MCP_APP_HIDDEN_TOOL_NAMES)[number];

const HI0_MCP_APP_HIDDEN_TOOL_SET = new Set<string>(HI0_MCP_APP_HIDDEN_TOOL_NAMES);

export function isHi0McpAppHiddenTool(name: string): name is Hi0McpAppHiddenToolName {
  return HI0_MCP_APP_HIDDEN_TOOL_SET.has(name);
}

/**
 * Check whether an MCP client advertised SEP-1865 MCP Apps UI capability during `initialize`.
 */
export function clientSupportsMcpApps(params: Record<string, unknown> | undefined): boolean {
  if (!params || typeof params !== 'object') return false;
  const caps = params.capabilities as Record<string, unknown> | undefined;
  if (!caps || typeof caps !== 'object') return false;
  const extensions = caps.extensions as Record<string, unknown> | undefined;
  if (!extensions || typeof extensions !== 'object') return false;
  const uiExt = extensions[MCP_APP_EXTENSION_ID];
  if (!uiExt || typeof uiExt !== 'object') return false;
  const mimeTypes = (uiExt as { mimeTypes?: unknown }).mimeTypes;
  if (Array.isArray(mimeTypes)) {
    return mimeTypes.some((m) => typeof m === 'string' && m.toLowerCase().includes('mcp-app'));
  }
  return true;
}

export interface McpAppToolListItem {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

const APP_ONLY_TOOL_DEFINITIONS: readonly McpAppToolListItem[] = [
  {
    name: 'hi0_app_frame',
    description: 'Internal MCP App bridge: fetch live desktop frame and control state.',
    inputSchema: {
      type: 'object',
      properties: {
        sinceSeq: { type: 'number' },
        quality: { type: 'number' },
        theme: { type: 'string', enum: ['dark', 'light'] },
        windowId: { type: 'string' },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'hi0_app_control',
    description: 'Internal MCP App bridge: trigger takeover, handback, or window focus.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['takeover', 'handback', 'focus_window'] },
        windowId: { type: 'string' },
        viewerToken: { type: 'string' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
  {
    name: 'hi0_app_input',
    description: 'Internal MCP App bridge: forward human pointer/keyboard input while in HUMAN_TAKEOVER.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [
            'click',
            'double_click',
            'right_click',
            'move',
            'mouse_down',
            'mouse_up',
            'scroll',
            'type',
            'key',
          ],
        },
        x: { type: 'number' },
        y: { type: 'number' },
        deltaX: { type: 'number' },
        deltaY: { type: 'number' },
        text: { type: 'string' },
        key: { type: 'string' },
        viewerToken: { type: 'string' },
      },
      required: ['kind'],
      additionalProperties: false,
    },
    _meta: {
      ui: { visibility: ['app'] },
    },
  },
];

const INLINE_VIEW_TOOLS = new Set(['human_takeover']);
const ENTRYPOINT_VIEW_TOOLS = new Set(['hi0_execute', 'ui_screenshot']);

export function isHi0McpAppViewTool(name: string): boolean {
  return ENTRYPOINT_VIEW_TOOLS.has(name) || INLINE_VIEW_TOOLS.has(name);
}

export function isLiveViewerEntrypointCall(
  toolName: string,
  args: Record<string, unknown>,
): boolean {
  if (toolName !== 'hi0_execute') return false;
  return args.code === undefined || (typeof args.code === 'string' && args.code.trim().length === 0);
}

export function buildToolListForClient(
  baseTools: readonly McpToolSchemaDescriptor[],
  supportsMcpApps: boolean,
): McpAppToolListItem[] {
  const mapped: McpAppToolListItem[] = baseTools.map((t) => {
    const item: McpAppToolListItem = {
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    };
    if (!supportsMcpApps) return item;

    if (ENTRYPOINT_VIEW_TOOLS.has(t.name)) {
      if (t.name === 'hi0_execute' && Array.isArray(t.inputSchema.required)) {
        const nextReq = (t.inputSchema.required as unknown[]).filter((k) => k !== 'code');
        const nextSchema: Record<string, unknown> = { ...t.inputSchema };
        if (nextReq.length > 0) {
          nextSchema.required = nextReq;
        } else {
          delete nextSchema.required;
        }
        item.inputSchema = nextSchema;
      }
      item.title = 'Hi0 Computer';
      item._meta = {
        ui: { resourceUri: HI0_MCP_APP_RESOURCE_URI },
        'ui/resourceUri': HI0_MCP_APP_RESOURCE_URI,
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: 'Hi0 Computer' },
            { type: 'global', title: 'Hi0 Computer' },
          ],
        },
      };
    } else if (INLINE_VIEW_TOOLS.has(t.name)) {
      item._meta = {
        ui: { resourceUri: HI0_MCP_APP_RESOURCE_URI },
        'ui/resourceUri': HI0_MCP_APP_RESOURCE_URI,
      };
    }
    return item;
  });

  if (supportsMcpApps) {
    mapped.push(...APP_ONLY_TOOL_DEFINITIONS);
  }
  return mapped;
}

export interface McpViewerGrant {
  token: string;
  sessionKey: string;
  userId: string;
  expiresAt: number;
}

export interface McpViewerMeta {
  wsUrl: string;
  httpUrl: string;
  token: string;
  expiresAt: number;
  controlState: string;
  epoch: number;
}

const DEFAULT_GRANT_TTL_MS = 60 * 60 * 1000;
const GRANT_REUSE_MARGIN_MS = 10 * 60 * 1000;
const MAX_ACTIVE_GRANTS = 128;

/**
 * Short-lived scoped viewer grant registry for `/ws/mcp-viewer`.
 * Tokens are only delivered to MCP App iframes via `_meta['hi0/viewer']` (never in model-visible text).
 */
export class McpViewerGrantStore {
  private readonly grantsByToken = new Map<string, McpViewerGrant>();
  private readonly tokenBySession = new Map<string, string>();
  private readonly ttlMs: number;

  constructor(ttlMs = DEFAULT_GRANT_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  private pruneExpired(now = Date.now()): void {
    for (const [token, grant] of this.grantsByToken) {
      if (grant.expiresAt <= now) {
        this.grantsByToken.delete(token);
        if (this.tokenBySession.get(grant.sessionKey) === token) {
          this.tokenBySession.delete(grant.sessionKey);
        }
      }
    }
  }

  issue(sessionKey: string, userId: string): McpViewerGrant {
    const now = Date.now();
    this.pruneExpired(now);

    const existingToken = this.tokenBySession.get(sessionKey);
    if (existingToken) {
      const existing = this.grantsByToken.get(existingToken);
      if (existing && existing.expiresAt - now > GRANT_REUSE_MARGIN_MS) {
        return existing;
      }
      this.grantsByToken.delete(existingToken);
      this.tokenBySession.delete(sessionKey);
    }

    if (this.grantsByToken.size >= MAX_ACTIVE_GRANTS) {
      const oldest = this.grantsByToken.keys().next().value;
      if (oldest !== undefined) {
        const dropped = this.grantsByToken.get(oldest);
        this.grantsByToken.delete(oldest);
        if (dropped && this.tokenBySession.get(dropped.sessionKey) === oldest) {
          this.tokenBySession.delete(dropped.sessionKey);
        }
      }
    }

    const token = randomBytes(32).toString('hex');
    const grant: McpViewerGrant = {
      token,
      sessionKey,
      userId,
      expiresAt: now + this.ttlMs,
    };
    this.grantsByToken.set(token, grant);
    this.tokenBySession.set(sessionKey, token);
    return grant;
  }

  validate(candidate: string | null | undefined): McpViewerGrant | null {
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
    const token = this.tokenBySession.get(sessionKey);
    if (!token) return;
    this.tokenBySession.delete(sessionKey);
    this.grantsByToken.delete(token);
  }

  size(): number {
    this.pruneExpired();
    return this.grantsByToken.size;
  }
}

export function resolveMcpAppCspDomains(httpOrigin: string): {
  httpOrigin: string;
  wsOrigin: string;
  connectDomains: string[];
} {
  let cleanHttp = httpOrigin.replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(cleanHttp)) {
    cleanHttp = `http://${cleanHttp}`;
  }
  const wsOrigin = cleanHttp.replace(/^http/i, 'ws');
  const connectDomains = new Set<string>([cleanHttp, wsOrigin]);
  try {
    const parsed = new URL(cleanHttp);
    if (parsed.hostname === '127.0.0.1') {
      const alt = `${parsed.protocol}//localhost${parsed.port ? `:${parsed.port}` : ''}`;
      connectDomains.add(alt);
      connectDomains.add(alt.replace(/^http/i, 'ws'));
    } else if (parsed.hostname === 'localhost') {
      const alt = `${parsed.protocol}//127.0.0.1${parsed.port ? `:${parsed.port}` : ''}`;
      connectDomains.add(alt);
      connectDomains.add(alt.replace(/^http/i, 'ws'));
    }
  } catch {
    // Keep base origins
  }
  return {
    httpOrigin: cleanHttp,
    wsOrigin,
    connectDomains: Array.from(connectDomains),
  };
}

let cachedHtmlPath: string | null = null;

function resolveBundledMcpAppHtmlPath(): string | null {
  const envOverride = (process.env.HI0_MCP_APP_HTML ?? '').trim();
  if (envOverride && existsSync(envOverride)) {
    return envOverride;
  }
  if (cachedHtmlPath && existsSync(cachedHtmlPath)) {
    return cachedHtmlPath;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, 'mcp-app-live.html'),
    join(here, '..', 'dist', 'mcp-app-live.html'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      cachedHtmlPath = candidate;
      return candidate;
    }
  }
  return null;
}

export function buildMcpAppResourceDescriptor(httpOrigin: string): {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
  _meta: Record<string, unknown>;
} {
  const { connectDomains } = resolveMcpAppCspDomains(httpOrigin);
  return {
    uri: HI0_MCP_APP_RESOURCE_URI,
    name: 'Hi0 Computer Live Desktop',
    description:
      'Interactive live desktop viewer for Hi0 Computer with one-click Human Takeover and Hand Back.',
    mimeType: MCP_APP_MIME_TYPE,
    _meta: {
      ui: {
        csp: { connectDomains },
        prefersBorder: false,
      },
    },
  };
}

export function readHi0McpAppResource(httpOrigin: string): {
  contents: Array<{
    uri: string;
    mimeType: string;
    text: string;
    _meta: Record<string, unknown>;
  }>;
} | null {
  const htmlPath = resolveBundledMcpAppHtmlPath();
  if (!htmlPath) return null;
  let html: string;
  try {
    html = readFileSync(htmlPath, 'utf8');
  } catch {
    return null;
  }
  const { connectDomains } = resolveMcpAppCspDomains(httpOrigin);
  return {
    contents: [
      {
        uri: HI0_MCP_APP_RESOURCE_URI,
        mimeType: MCP_APP_MIME_TYPE,
        text: html,
        _meta: {
          ui: {
            csp: { connectDomains },
            prefersBorder: false,
          },
        },
      },
    ],
  };
}

export interface McpAppLiveControllerDeps {
  arbiter: Pick<InputArbiter, 'getSnapshot' | 'attachHumanController'>;
  shadow?: ShadowCompositor | null;
  vm?: {
    status: () => Promise<VmStatus>;
    setGuestClipboard?: (text: string) => Promise<void>;
  };
  grantStore: McpViewerGrantStore;
  getHttpOrigin: () => string;
  getActivePhase: () => string | null;
  performHumanTakeover: (clientId: string, locked?: boolean) => void;
  performHumanHandback: (clientId: string, clearClipboard?: boolean) => Promise<{ clipboardCleared: boolean }>;
}

interface ViewerWindowBadge {
  id: string;
  title: string;
  appId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  focused?: boolean;
  maximized?: boolean;
  order?: number;
}

export interface McpAppStateSnapshot {
  controlState: ControlState;
  epoch: number;
  locked: boolean;
  takeoverReason: string | null;
  takeoverKind: string | null;
  activePhase: string | null;
  vmRunning: boolean;
  waylandReady: boolean;
  width: number;
  height: number;
  windows: ViewerWindowBadge[];
}

export function createMcpAppLiveController(deps: McpAppLiveControllerDeps) {
  const activeSockets = new Set<WebSocket>();

  const buildViewerMeta = (sessionKey: string, userId: string): McpViewerMeta => {
    const grant = deps.grantStore.issue(sessionKey, userId);
    const { httpOrigin, wsOrigin } = resolveMcpAppCspDomains(deps.getHttpOrigin());
    const snap = deps.arbiter.getSnapshot();
    return {
      wsUrl: `${wsOrigin}/ws/mcp-viewer`,
      httpUrl: httpOrigin,
      token: grant.token,
      expiresAt: grant.expiresAt,
      controlState: snap.state,
      epoch: snap.epoch,
    };
  };

  const buildStateSnapshot = async (): Promise<McpAppStateSnapshot> => {
    const snap = deps.arbiter.getSnapshot();
    const vmSt = deps.vm ? await deps.vm.status().catch(() => null) : null;
    const viewport = deps.shadow?.getViewport() ?? { width: 1280, height: 800 };
    const stageSnap = deps.shadow?.getStageSnapshot();
    const windows: ViewerWindowBadge[] = (stageSnap?.windows ?? [])
      .filter((w) => !w.minimized)
      .sort((a, b) => a.order - b.order)
      .map((w) => ({
        id: w.key,
        title: w.title || w.appId || w.key,
        appId: w.appId,
        x: w.x,
        y: w.y,
        width: w.width,
        height: w.height,
        focused: Boolean(w.focused),
        maximized: Boolean(w.maximized),
        order: w.order,
      }));

    return {
      controlState: snap.state,
      epoch: snap.epoch,
      locked: snap.locked,
      takeoverReason: snap.takeover?.reason ?? null,
      takeoverKind: snap.takeover?.kind ?? null,
      activePhase: deps.getActivePhase(),
      vmRunning: Boolean(vmSt?.vmRunning),
      waylandReady: Boolean(vmSt?.waylandReady || deps.shadow?.isConnected()),
      width: viewport.width,
      height: viewport.height,
      windows,
    };
  };

  const dispatchTakeoverGatedInput = async (
    input: Record<string, unknown>,
    clientId: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const snap = deps.arbiter.getSnapshot();
    const isLockedTakeover = snap.state === 'HUMAN_TAKEOVER' && snap.locked;
    const isAwaitingHuman = snap.state === 'AWAITING_HUMAN';
    if (!isLockedTakeover && !isAwaitingHuman) {
      return { ok: false, error: 'TAKEOVER_REQUIRED: Click Take Over before sending input.' };
    }
    if (
      snap.controllerClientId === null ||
      (snap.controllerClientId !== clientId && snap.controllerClientId.startsWith('mcp-app:'))
    ) {
      try {
        deps.arbiter.attachHumanController(clientId);
      } catch {
        // Ignore if state transitioned concurrently
      }
    }
    if (!deps.shadow) {
      return { ok: false, error: 'Display compositor is not connected.' };
    }
    const kind = typeof input.kind === 'string' ? input.kind : '';
    const x = typeof input.x === 'number' && Number.isFinite(input.x) ? Math.round(input.x) : 0;
    const y = typeof input.y === 'number' && Number.isFinite(input.y) ? Math.round(input.y) : 0;

    if (kind === 'click') {
      await deps.shadow.pointerAction({ action: 'click', x, y, button: 'left' });
    } else if (kind === 'double_click') {
      await deps.shadow.pointerAction({ action: 'dblclick', x, y, button: 'left' });
    } else if (kind === 'right_click') {
      await deps.shadow.pointerAction({ action: 'click', x, y, button: 'right' });
    } else if (kind === 'move') {
      await deps.shadow.pointerAction({ action: 'move', x, y });
    } else if (kind === 'mouse_down') {
      await deps.shadow.pointerAction({ action: 'down', x, y, button: 'left' });
    } else if (kind === 'mouse_up') {
      await deps.shadow.pointerAction({ action: 'up', x, y, button: 'left' });
    } else if (kind === 'scroll') {
      const deltaX = typeof input.deltaX === 'number' && Number.isFinite(input.deltaX) ? input.deltaX : 0;
      const deltaY = typeof input.deltaY === 'number' && Number.isFinite(input.deltaY) ? input.deltaY : 120;
      await deps.shadow.pointerAction({ action: 'wheel', x, y, deltaX, deltaY });
    } else if (kind === 'type') {
      const text = typeof input.text === 'string' ? input.text : '';
      if (text) {
        await deps.shadow.typeText(text, {
          clipboardCopy: deps.vm?.setGuestClipboard
            ? async (txt) => deps.vm!.setGuestClipboard!(txt)
            : undefined,
        });
      }
    } else if (kind === 'key') {
      const key = typeof input.key === 'string' ? input.key.trim() : '';
      if (key) {
        await deps.shadow.pointerAction({ action: 'key', key });
      }
    } else {
      return { ok: false, error: `Unsupported input kind: ${kind}` };
    }
    return { ok: true };
  };

  const applyControlAction = async (
    action: string,
    clientId: string,
    windowId?: string,
  ): Promise<{ ok: boolean; state: McpAppStateSnapshot; error?: string }> => {
    if (action === 'takeover') {
      deps.performHumanTakeover(clientId, true);
    } else if (action === 'handback') {
      await deps.performHumanHandback(clientId, true);
    } else if (action === 'focus_window') {
      if (deps.shadow && windowId) {
        await deps.shadow.windowAction({ windowId }, 'focus').catch(() => undefined);
      }
    } else {
      return {
        ok: false,
        state: await buildStateSnapshot(),
        error: `Unknown control action: ${action}`,
      };
    }
    return { ok: true, state: await buildStateSnapshot() };
  };

  const handleHiddenToolCall = async (
    toolName: Hi0McpAppHiddenToolName,
    args: Record<string, unknown>,
    ctx: { sessionKey: string; userId: string },
  ): Promise<{
    isError: boolean;
    content: Array<Record<string, unknown>>;
    structuredContent: Record<string, unknown>;
    _meta: Record<string, unknown>;
  }> => {
    const viewerMeta = buildViewerMeta(ctx.sessionKey, ctx.userId);
    const clientId = `mcp-app:${ctx.userId}`;

    if (toolName === 'hi0_app_frame') {
      const sinceSeq = typeof args.sinceSeq === 'number' && Number.isFinite(args.sinceSeq) ? args.sinceSeq : -1;
      const quality = typeof args.quality === 'number' && Number.isFinite(args.quality) ? args.quality : 72;

      if (deps.shadow && !deps.shadow.isConnected()) {
        await deps.shadow.ensureConnected(2500).catch(() => null);
      }
      const state = await buildStateSnapshot();
      const currentSeq = deps.shadow?.getCommitSeq() ?? -1;
      if (sinceSeq >= 0 && currentSeq >= 0 && currentSeq === sinceSeq) {
        const payload = {
          ok: true,
          unchanged: true,
          commitSeq: currentSeq,
          width: state.width,
          height: state.height,
          state,
        };
        return {
          isError: false,
          content: [{ type: 'text', text: JSON.stringify(payload) }],
          structuredContent: payload,
          _meta: { 'hi0/viewer': viewerMeta },
        };
      }

      const theme = args.theme === 'light' ? 'light' : 'dark';
      const requestedWindowId = typeof args.windowId === 'string' && args.windowId ? args.windowId : null;
      const frame =
        deps.shadow?.captureActiveWindowJpeg({
          windowKey: requestedWindowId,
          quality,
          matteTheme: theme,
        }) ?? null;
      const payload = {
        ok: true,
        unchanged: false,
        hasWindow: Boolean(frame),
        commitSeq: frame?.commitSeq ?? currentSeq,
        width: frame?.width ?? 0,
        height: frame?.height ?? 0,
        offsetX: frame?.offsetX ?? 0,
        offsetY: frame?.offsetY ?? 0,
        windowId: frame?.windowId ?? null,
        ...(frame ? { dataBase64: frame.data.toString('base64'), mimeType: 'image/jpeg' } : {}),
        state,
      };
      return {
        isError: false,
        content: [{ type: 'text', text: JSON.stringify({ ok: true, commitSeq: payload.commitSeq, state }) }],
        structuredContent: payload,
        _meta: { 'hi0/viewer': viewerMeta },
      };
    }

    if (toolName === 'hi0_app_control') {
      const viewerToken = typeof args.viewerToken === 'string' ? args.viewerToken : undefined;
      if (!deps.grantStore.validate(viewerToken)) {
        const errPayload = {
          ok: false,
          error: 'INVALID_VIEWER_TOKEN: Scoped MCP App viewer token required.',
        };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(errPayload) }],
          structuredContent: errPayload,
          _meta: {},
        };
      }
      const action = typeof args.action === 'string' ? args.action : '';
      const windowId = typeof args.windowId === 'string' ? args.windowId : undefined;
      const res = await applyControlAction(action, clientId, windowId);
      const nextViewerMeta = buildViewerMeta(ctx.sessionKey, ctx.userId);
      return {
        isError: !res.ok,
        content: [{ type: 'text', text: JSON.stringify(res) }],
        structuredContent: res,
        _meta: { 'hi0/viewer': nextViewerMeta },
      };
    }

    // hi0_app_input
    const viewerToken = typeof args.viewerToken === 'string' ? args.viewerToken : undefined;
    if (!deps.grantStore.validate(viewerToken)) {
      const errPayload = {
        ok: false,
        error: 'INVALID_VIEWER_TOKEN: Scoped MCP App viewer token required.',
      };
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(errPayload) }],
        structuredContent: errPayload,
        _meta: {},
      };
    }
    const res = await dispatchTakeoverGatedInput(args, clientId);
    return {
      isError: !res.ok,
      content: [{ type: 'text', text: JSON.stringify(res) }],
      structuredContent: res,
      _meta: { 'hi0/viewer': viewerMeta },
    };
  };

  const attachWebSocket = (ws: WebSocket, grant: McpViewerGrant): void => {
    activeSockets.add(ws);
    const clientId = `mcp-app:${grant.userId}`;
    let lastFrameSig = '';
    let lastStateSig = '';
    let matteTheme: 'dark' | 'light' = 'dark';
    let selectedWindowId: string | null = null;
    let lastReconnectAttemptAt = 0;
    let pumping = false;
    let closed = false;

    const sendJsonMsg = (obj: Record<string, unknown>) => {
      if (closed || ws.readyState !== ws.OPEN) return;
      try {
        ws.send(JSON.stringify(obj));
      } catch {
        // Ignore write error on closing socket
      }
    };

    const pushStateIfChanged = async (force = false): Promise<McpAppStateSnapshot | null> => {
      if (closed || ws.readyState !== ws.OPEN) return null;
      const state = await buildStateSnapshot();
      const sig = JSON.stringify(state);
      if (force || sig !== lastStateSig) {
        lastStateSig = sig;
        sendJsonMsg({ type: 'state', state });
      }
      return state;
    };

    const pumpTick = async (forceFrame = false) => {
      if (closed || pumping || ws.readyState !== ws.OPEN) return;
      pumping = true;
      try {
        const state = await pushStateIfChanged(false);
        if (!deps.shadow) return;
        if (!deps.shadow.isConnected()) {
          const now = Date.now();
          if (state?.vmRunning && now - lastReconnectAttemptAt >= 1500) {
            lastReconnectAttemptAt = now;
            await deps.shadow.ensureConnected(2000).catch(() => null);
          }
          if (!deps.shadow.isConnected()) return;
        }
        const visibleWins = state?.windows ?? [];
        if (selectedWindowId && !visibleWins.some((w) => w.id === selectedWindowId)) {
          selectedWindowId = null;
        }
        const seq = deps.shadow.getCommitSeq();
        const winKey = visibleWins
          .map((w) => `${w.id}@${w.x},${w.y},${w.width}x${w.height}:${w.focused ? 1 : 0}`)
          .join('|');
        const frameSig = `${seq}:${selectedWindowId ?? ''}:${winKey}:${matteTheme}`;
        if ((forceFrame || frameSig !== lastFrameSig) && ws.bufferedAmount < 512 * 1024) {
          const captured = deps.shadow.captureActiveWindowJpeg({
            windowKey: selectedWindowId,
            quality: 78,
            matteTheme,
          });
          if (!closed && ws.readyState === ws.OPEN) {
            lastFrameSig = frameSig;
            if (captured) {
              sendJsonMsg({
                type: 'frame_meta',
                commitSeq: captured.commitSeq,
                width: captured.width,
                height: captured.height,
                offsetX: captured.offsetX,
                offsetY: captured.offsetY,
                windowId: captured.windowId,
              });
              ws.send(captured.data, { binary: true });
            } else {
              sendJsonMsg({ type: 'no_window' });
            }
          }
        }
      } finally {
        pumping = false;
      }
    };

    void (async () => {
      if (deps.shadow && !deps.shadow.isConnected()) {
        lastReconnectAttemptAt = Date.now();
        await deps.shadow.ensureConnected(2500).catch(() => null);
      }
      await pushStateIfChanged(true);
      await pumpTick(true);
    })();

    const interval = setInterval(() => {
      void pumpTick(false);
    }, 33);
    interval.unref?.();

    ws.on('message', (raw) => {
      if (closed) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = typeof msg.type === 'string' ? msg.type : '';
      if (type === 'theme') {
        const nextTheme = msg.theme === 'light' ? 'light' : 'dark';
        if (nextTheme !== matteTheme) {
          matteTheme = nextTheme;
          void pumpTick(true);
        }
      } else if (type === 'focus_window') {
        const windowId = typeof msg.windowId === 'string' && msg.windowId ? msg.windowId : undefined;
        selectedWindowId = windowId ?? null;
        void applyControlAction('focus_window', clientId, windowId).then(async () => {
          await pushStateIfChanged(true);
          await pumpTick(true);
        });
      } else if (type === 'takeover' || type === 'handback') {
        void applyControlAction(type, clientId).then(() => pushStateIfChanged(true));
      } else if (type === 'input') {
        void dispatchTakeoverGatedInput(msg, clientId).then((r) => {
          if (!r.ok) {
            sendJsonMsg({ type: 'error', error: r.error });
          }
        });
      }
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      activeSockets.delete(ws);
      clearInterval(interval);
    };
    ws.on('close', cleanup);
    ws.on('error', cleanup);
  };

  const handleEntrypointLaunch = async (ctx: {
    sessionKey: string;
    userId: string;
  }): Promise<{
    isError: boolean;
    content: Array<Record<string, unknown>>;
    structuredContent: Record<string, unknown>;
    _meta: Record<string, unknown>;
  }> => {
    const state = await buildStateSnapshot();
    const viewerMeta = buildViewerMeta(ctx.sessionKey, ctx.userId);
    const payload = { ok: true, mode: 'live_viewer', state };
    return {
      isError: false,
      content: [{ type: 'text', text: JSON.stringify(payload) }],
      structuredContent: payload,
      _meta: { 'hi0/viewer': viewerMeta },
    };
  };

  return {
    buildViewerMeta,
    buildStateSnapshot,
    handleEntrypointLaunch,
    handleHiddenToolCall,
    attachWebSocket,
    activeViewerCount: () => activeSockets.size,
    closeAll: () => {
      for (const ws of [...activeSockets]) {
        try {
          ws.close();
        } catch {
          // Ignore close error
        }
      }
      activeSockets.clear();
    },
  };
}
