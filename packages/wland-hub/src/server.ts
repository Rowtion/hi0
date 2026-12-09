import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { cpus as osCpus, tmpdir as osTmpdir, totalmem as osTotalmem, userInfo as osUserInfo } from 'node:os';
import { basename, dirname, extname, join, normalize, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import {
  AgentSpaceStore,
  Hi0AgentRunner,
  isValidProviderId,
  lookupMimeType,
  MAX_AVATAR_BYTES,
  MAX_UPLOAD_BYTES,
  probeProvider,
  ProviderOAuthManager,
  seedSpaceDirectory,
  type AgentAttachment,
  type AgentStreamEvent,
  type DesktopWindowSummary,
  type HumanHandoffParams,
  type MemoryCardKind,
  type MemoryReceipt,
  type ProviderId,
  type ReminderSchedule,
} from '@hi0/hi0-agent';
import {
  ALL_MCP_TOOL_NAMES,
  HubClientCommandSchema,
  MCP_TOOL_NAMES,
  type ControlState,
  type ErrorCode,
  type HubServerEvent,
  type McpToolName,
  type TakeoverKind,
  type ToolResponse,
} from '@hi0/protocol';
import { WebSocket, WebSocketServer } from 'ws';
import { describeControlContext, InputArbiter } from './index.js';
import { executeCodeModeScript, isAllowedCodeModeRpcMethod } from './code-mode-bridge.js';
import { CODE_MODE_MCP_TOOL_DEFINITIONS, HI0_CODE_MODE_INSTRUCTIONS } from './code-mode-mcp.js';
import { searchCodeModeRecipes } from './code-mode-recipes.js';
import { HI0_SDK_QUICK_REFERENCE } from './code-mode-sdk.js';
import {
  checkForHi0Update,
  CURRENT_HI0_VERSION,
  DEFAULT_RELEASES_PAGE_URL,
  parseAllowedExternalHostUrl,
} from './update-checker.js';
import { DemoDirector, isDemoScenarioId } from './demo-director.js';
import { redactSecretText } from './redaction.js';
import { ShellRunRegistry } from './shell-stream.js';
import {
  createMcpRuntime,
  MCP_TOOL_DEFINITIONS,
  type McpVmController,
} from './mcp-runtime.js';
import { ShadowCompositor } from './shadow-compositor.js';
import { DisplayMux } from './display-mux.js';
import {
  getHostMcpOpenApps,
  getHostMcpWinExecutables,
  HostMcpRegistry,
  isHostMcpClientId,
  type HostMcpClientId,
} from './host-mcp.js';
import {
  getDefaultBaseDataDir,
  getDefaultGuestArch,
  getHostPlatform,
  isPathEqualOrInside,
  isUnsafeDirectOpenTarget,
  openExternalUrlOnHost,
  openPathInHostFileManager,
  type GuestArch,
  type VmRuntimeKind,
} from './platform.js';
import { inspectHostAgentClient } from './host-agent-inspector.js';
import {
  buildStoreCatalogView,
  collectRequiredCapabilities,
  computeCapabilitiesInUse,
  findStoreItem,
  resolveStoreItemArtifact,
  STORE_CATALOG,
  STORE_CATEGORIES,
} from './store-registry.js';
import {
  buildCapabilityPackViews,
  CAPABILITY_PRESETS,
  computeRecommendedQuota,
  findCapabilityPack,
  isCapabilityPackId,
  resolveCapabilitySelection,
  type CapabilityPackId,
  type GuestCapabilityState,
} from './capability-packs.js';
import {
  getMcpPrompt,
  HI0_AGENT_PROACTIVE_GUIDE,
  HI0_PURE_WAYLAND_POLICY_NOTE,
  listMcpResources,
  MCP_PROMPTS,
  MCP_RESOURCE_TEMPLATES,
  readMcpResource,
} from './mcp-extensions.js';
import {
  HI0_BEHAVIOR_CHARTER,
  McpBehaviorGovernor,
  type SessionBehaviorContext,
} from './mcp-behavior.js';
import {
  DevPortProxyManager,
  parsePortlessHost,
  resolveDevPortsConfigPath,
} from './dev-port-proxy.js';
import { HostFsRelayManager, type HarnessRootInput } from './hostfs-relay.js';
import {
  HostDockerRelayManager,
  resolveDockerRelayConfigPath,
} from './docker-relay.js';
import { parseTraceWorkDeclaration, VisualTraceRecorder } from './trace-recorder.js';
import {
  normalizeUserIdentity,
  OsUserManager,
  toPublicOsUser,
  type OsUser,
  type OsUserTrustLevel,
} from './users.js';
import {
  resolveSafeSpacePath,
  SpaceConfigManager,
  validateAndPrepareSpaceDir,
  validateLinkedHostFolder,
  type LinkedHostFolder,
  type SpaceState,
} from './space-config.js';
import {
  emptySpaceTrash,
  extractSpaceArchive,
  isInstallableLinuxPackage,
  listSpaceTrash,
  moveEntryToTrash,
  normalizeSpaceRelPath,
  permanentlyDeleteTrashItem,
  readSafeSpaceText,
  renameSpaceEntry,
  restoreSpaceTrashItem,
} from './space-fs.js';
import type { GuestAppInfo } from './vm-driver.js';
import {
  APPLE_CONTAINER_RELEASES_URL,
  type RuntimeBootstrapManager,
  type RuntimeBootstrapSnapshot,
} from './runtime-bootstrap.js';
import { AppleContainerInstaller } from './apple-container-installer.js';
import { MacAppUpdater } from './app-updater.js';
import { AppIconStore, isValidAppIconId } from './app-icons.js';
import { DeclaredOutputsStore } from './declared-outputs.js';
import {
  describeMcpToolCall,
  diffWorkspaceTree,
  formatToolInputPreview,
  formatToolResultPreview,
  inferActionTier,
  resolveWorkspaceOpenTarget,
  snapshotWorkspaceTree,
  type ActivityEntry,
  type ActivityStreamEvent,
  type OutputOwnerInfo,
  type PendingHostFolderLinkRequest,
} from './activity.js';

export type VmController = McpVmController & {
  setWorkspaceDir?: (dir: string) => Promise<{ changed: boolean; recreated: boolean } | void>;
  setLinkedFolders?: (
    folders: readonly LinkedHostFolder[],
  ) => Promise<{ changed: boolean; recreated: boolean } | void>;
  uninstallApp?: (
    id: string,
  ) => Promise<{ ok: boolean; uninstalled?: string; apps?: GuestAppInfo[]; error?: string }>;
  readAppIcon?: (
    appId: string,
  ) => Promise<{ data: Buffer; contentType: string; ext: string } | null>;
  getGuestClipboard?: () => Promise<string>;
  getGuestSystemStatus?: () => Promise<Record<string, unknown>>;
  setTheme?: (theme: 'light' | 'dark') => Promise<Record<string, unknown>>;
  getEnvironment?: () => Promise<Record<string, unknown>>;
  installPythonPackages?: (packages: string[]) => Promise<Record<string, unknown>>;
  uninstallPythonPackage?: (pkg: string) => Promise<Record<string, unknown>>;
  getCapabilities?: () => Promise<{
    ok: boolean;
    packs?: GuestCapabilityState[];
    enabledIds?: string[];
    error?: string;
  }>;
  installCapabilities?: (ids: string[]) => Promise<{
    ok: boolean;
    installed?: string[];
    failedId?: string;
    packs?: GuestCapabilityState[];
    enabledIds?: string[];
    error?: string;
  }>;
  uninstallCapability?: (id: string) => Promise<{
    ok: boolean;
    removed?: string;
    packs?: GuestCapabilityState[];
    enabledIds?: string[];
    error?: string;
  }>;
  setResourceQuota?: (quota: { cpus?: number; memoryGb?: number }) => void;
  cpus?: number;
  memory?: string;
  vmName?: string;
  launcherPort?: number;
  runtime?: VmRuntimeKind;
  guestArch?: GuestArch;
  isVmRunning?: () => Promise<boolean>;
  buildAgentBridgeSpawnSpec?: (cwd: string) => { command: string; args: string[]; env?: NodeJS.ProcessEnv };
  buildCodeModeSpawnSpec?: (runnerPyCode: string, cwd: string) => { command: string; args: string[]; env?: NodeJS.ProcessEnv };
  buildDockerRelaySpawnSpec?: () => { command: string; args: string[]; env?: NodeJS.ProcessEnv };
  buildHostFsRelaySpawnSpec?: () => { command: string; args: string[]; env?: NodeJS.ProcessEnv };
  installWslEngine?: () => Promise<{ ok: boolean; needsReboot: boolean; output: string }>;
};

export interface HubServerOptions {
  port?: number;
  host?: string;
  staticDir?: string;
  baseDataDir?: string;
  devPortProxy?: DevPortProxyManager;
  dockerRelay?: HostDockerRelayManager;
  hostFsRelay?: HostFsRelayManager;
  traceRecorder?: VisualTraceRecorder;
  spaceConfig?: SpaceConfigManager;
  wallpaperDir?: string;
  agentDir?: string;
  workspaceDir?: string;
  hostHomeDir?: string;
  usersStorePath?: string;
  upstreamDisplayWsUrl?: string;
  initialControlState?: ControlState;
  initialControlLocked?: boolean;
  initialControllerClientId?: string;
  autoYieldOnAgentTask?: boolean;
  /** Idle grace period (ms) before external MCP AGENT_CONTROL auto-yields back to unlocked Idle state. */
  externalAgentIdleYieldMs?: number;
  vm?: VmController;
  bootstrap?: RuntimeBootstrapManager;
  appleContainerInstaller?: AppleContainerInstaller;
  appUpdater?: MacAppUpdater;
  /** Optional update checker override for deterministic tests. */
  checkForUpdate?: typeof checkForHi0Update;
  openInFinder?: (args: string[]) => Promise<void>;
  /**
   * Online private preview mode (`HI0_DEMO_MODE=1`): locks resource quotas,
   * host folder mounts, space switching, container reset, and extension pack mutations.
   */
  demoMode?: boolean;
  /** Optional epoch ms when an ephemeral cloud preview session expires. */
  demoExpiresAt?: number;
  /** Optional public MCP endpoint URL for an ephemeral cloud preview session. */
  demoMcpUrl?: string;
  /** Optional cloud preview session identifier (used to reset browser onboarding state per session). */
  demoSessionId?: string;
  /** Additional allowed HTTP Host patterns (exact host, `.suffix`, or `*`). */
  allowedHosts?: string[];
  /** Additional allowed Origin hostname patterns (exact host, `.suffix`, or `*`). */
  allowedOrigins?: string[];
  /** Optional CSP `frame-ancestors` allowlist (or via `HI0_ALLOWED_FRAME_ANCESTORS`) for trusted embedded host consoles. */
  allowedFrameAncestors?: string[];
  /** MCP tool surface exposed via `tools/list`: `'code'` (default 4-tool Code Mode) or `'legacy'` (12 primitives). */
  mcpToolMode?: 'code' | 'legacy';
  /** Optional override for Code Mode runner spawn spec (used in isolated tests without a guest VM). */
  codeModeSpawnSpec?: (runnerPyCode: string, cwd: string) => { command: string; args: string[]; env?: NodeJS.ProcessEnv };
}

export interface ExternalAgentIdleYieldContext {
  tool: McpToolName;
  demoMode: boolean;
  hasUnfinishedPlan: boolean;
  deliveredOutputsCount: number;
  callSucceeded: boolean;
}

/**
 * Computes the idle grace period before external MCP `AGENT_CONTROL` smoothly yields back
 * to unlocked Idle.
 *
 * External LLMs (especially reasoning / Code Mode models) routinely spend 20-120s thinking
 * and writing scripts between `hi0_search` -> `hi0_execute` -> verification turns. Holding
 * control for 3 minutes mid-task prevents jarring takeover dropouts while still yielding
 * promptly after final task delivery (15s) or abandoned sessions (3m).
 */
export function computeExternalAgentIdleYieldMs(ctx: ExternalAgentIdleYieldContext): number {
  if (ctx.callSucceeded && ctx.deliveredOutputsCount > 0 && !ctx.hasUnfinishedPlan) {
    return 15_000;
  }
  return 180_000;
}

const MAX_WALLPAPER_BYTES = 35 * 1024 * 1024;
const WALLPAPER_MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.gif': 'image/gif',
};
const WALLPAPER_EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'image/gif': '.gif',
};

function findCurrentWallpaper(wallpaperDir: string | null): {
  path: string;
  mime: string;
  mtimeMs: number;
} | null {
  if (!wallpaperDir || !existsSync(wallpaperDir)) return null;
  for (const name of readdirSync(wallpaperDir)) {
    if (!/^current\.(jpg|jpeg|png|webp|avif|heic|gif)$/i.test(name)) continue;
    const ext = extname(name).toLowerCase();
    const mime = WALLPAPER_MIME_BY_EXT[ext];
    if (!mime) continue;
    const full = join(wallpaperDir, name);
    const st = statSync(full);
    if (st.isFile()) {
      return { path: full, mime, mtimeMs: st.mtimeMs };
    }
  }
  return null;
}

function clearWallpapers(wallpaperDir: string): void {
  if (!existsSync(wallpaperDir)) return;
  for (const name of readdirSync(wallpaperDir)) {
    if (/^current\.(jpg|jpeg|png|webp|avif|heic|gif)$/i.test(name)) {
      unlinkSync(join(wallpaperDir, name));
    }
  }
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Payload exceeds maximum size');
  }
}

async function readBinaryBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError();
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// STREAM v2 CALL ops allowed even while read-only (session setup / viewport sizing / window coords)
const SETUP_CALL_OPS = new Set([1, 2, 3, 4, 5, 16, 30, 33]);

/**
 * Filter upstream viewer->wlandr STREAM v2 frames.
 * Strips pointer/keyboard/clipboard/window-action CALLs when human control is not active.
 */
export function filterViewerStreamMessage(
  raw: Buffer,
  allowInteractiveCalls: boolean,
): Buffer | null {
  if (allowInteractiveCalls || raw.length === 0) return raw;

  const kept: Buffer[] = [];
  let offset = 0;
  while (offset < raw.length) {
    const type = raw[offset];
    if (type !== 0x0f) {
      // Unknown non-CALL viewer frame: keep remainder as-is
      kept.push(raw.subarray(offset));
      break;
    }
    if (offset + 7 > raw.length) break;
    const op = raw.readUInt16LE(offset + 1);
    const len = raw.readUInt32LE(offset + 3);
    const end = offset + 7 + len;
    if (end > raw.length) break;
    if (SETUP_CALL_OPS.has(op)) {
      kept.push(raw.subarray(offset, end));
    }
    offset = end;
  }

  if (kept.length === 0) return null;
  if (kept.length === 1 && kept[0].length === raw.length) return raw;
  return Buffer.concat(kept);
}

function toSafeWsCloseCode(code: number): number {
  if (
    code === 1000 ||
    (code >= 1001 && code <= 1003) ||
    (code >= 1007 && code <= 1014) ||
    (code >= 3000 && code <= 4999)
  ) {
    return code;
  }
  return 1001;
}

function parseCsvList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function matchesHostPattern(hostname: string, extraPatterns: readonly string[]): boolean {
  const lower = hostname.toLowerCase();
  if (lower === '127.0.0.1' || lower === 'localhost') return true;
  for (const pat of extraPatterns) {
    if (pat === '*') return true;
    if (pat.startsWith('.')) {
      if (lower === pat.slice(1) || lower.endsWith(pat)) return true;
    } else if (lower === pat) {
      return true;
    }
  }
  return false;
}

function isAllowedOrigin(
  origin: string | undefined,
  serverPort: number,
  extraAllowedOrigins: readonly string[] = [],
): boolean {
  if (!origin) return true;
  if (origin === 'null') return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const lowerHost = url.hostname.toLowerCase();
    const effectivePort = url.port
      ? Number(url.port)
      : url.protocol === 'https:'
        ? 443
        : 80;
    // Localhost origins MUST match this Hub's exact bound port (prevents cross-port CSRF/WS hijacking
    // from untrusted dev servers running on other local ports, e.g. 127.0.0.1:3000).
    if (lowerHost === '127.0.0.1' || lowerHost === 'localhost') {
      if (serverPort > 0 && effectivePort === serverPort) return true;
      const devConsolePort = Number(process.env.HI0_CONSOLE_PORT ?? '');
      if (Number.isInteger(devConsolePort) && devConsolePort > 0 && effectivePort === devConsolePort) {
        return true;
      }
      const hostWithPort = `${lowerHost}:${effectivePort}`;
      return extraAllowedOrigins.some((pat) => pat === '*' || pat === hostWithPort);
    }
    const hostWithPort = `${lowerHost}:${effectivePort}`;
    for (const pat of extraAllowedOrigins) {
      if (pat === '*') return true;
      if (pat.includes(':')) {
        if (hostWithPort === pat) return true;
      } else if (pat.startsWith('.')) {
        if (lowerHost === pat.slice(1) || lowerHost.endsWith(pat)) return true;
      } else if (lowerHost === pat) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function isAllowedHost(
  host: string | undefined,
  extraAllowedHosts: readonly string[] = [],
): boolean {
  if (!host) return true;
  const hostname = host.split(':')[0];
  return matchesHostPattern(hostname, extraAllowedHosts);
}

const MAX_JSON_BODY_BYTES = 8 * 1024 * 1024;
const DISALLOWED_CSRF_CONTENT_TYPE_RE = /^(?:text\/plain|application\/x-www-form-urlencoded|multipart\/form-data)(?:\s*;|$)/i;

async function readJsonBody(
  req: IncomingMessage,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<Record<string, unknown>> {
  const contentType = typeof req.headers['content-type'] === 'string' ? req.headers['content-type'].trim() : '';
  if (contentType && DISALLOWED_CSRF_CONTENT_TYPE_RE.test(contentType)) {
    const err = new Error('Content-Type must be application/json') as Error & {
      statusCode?: number;
    };
    err.statusCode = 415;
    throw err;
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      const err = new Error(`Request body exceeds ${maxBytes} byte limit`) as Error & {
        statusCode?: number;
      };
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const err = new Error('JSON body must be an object') as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }
  return parsed as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function inferTakeoverKind(reason: string): TakeoverKind {
  if (/captcha|验证码/i.test(reason)) return 'captcha';
  if (/2fa|otp|totp|mfa|双重/i.test(reason)) return '2fa';
  if (/login|sign\s*in|登录|密码/i.test(reason)) return 'login';
  return 'review';
}

export async function createHubServer(options: HubServerOptions = {}) {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 17700;
  const demoMode = options.demoMode ?? process.env.HI0_DEMO_MODE === '1';
  const envDemoExpires = Number(process.env.HI0_DEMO_EXPIRES_AT ?? '');
  const demoExpiresAt =
    typeof options.demoExpiresAt === 'number' && Number.isFinite(options.demoExpiresAt)
      ? options.demoExpiresAt
      : Number.isFinite(envDemoExpires) && envDemoExpires > 0
        ? envDemoExpires
        : null;
  const demoMcpUrl =
    (options.demoMcpUrl ?? process.env.HI0_DEMO_MCP_URL ?? '').trim() || null;
  const demoSessionId =
    (options.demoSessionId ?? process.env.HI0_DEMO_SESSION_ID ?? '').trim() || null;
  const extraAllowedHosts = [
    ...parseCsvList(process.env.HI0_ALLOWED_HOSTS),
    ...(options.allowedHosts ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean),
  ];
  const extraAllowedOrigins = [
    ...parseCsvList(process.env.HI0_ALLOWED_ORIGINS),
    ...(options.allowedOrigins ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean),
  ];
  const rawFrameAncestors = [
    ...(process.env.HI0_ALLOWED_FRAME_ANCESTORS ?? '')
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean),
    ...(options.allowedFrameAncestors ?? []).map((item) => item.trim()).filter(Boolean),
  ].filter(
    (token) =>
      token === "'self'" ||
      token === '*' ||
      /^https?:\/\/[a-z0-9.*-]+(?::\d{1,5})?$/i.test(token),
  );
  const frameAncestorsHeader =
    rawFrameAncestors.length > 0
      ? `frame-ancestors ${Array.from(new Set(["'self'", ...rawFrameAncestors])).join(' ')}`
      : null;
  const envExternalAgentIdleYieldMs = Number(process.env.HI0_EXTERNAL_AGENT_IDLE_YIELD_MS ?? '');
  const configuredExternalAgentIdleYieldMs =
    typeof options.externalAgentIdleYieldMs === 'number' &&
    Number.isFinite(options.externalAgentIdleYieldMs)
      ? options.externalAgentIdleYieldMs
      : Number.isFinite(envExternalAgentIdleYieldMs) && envExternalAgentIdleYieldMs > 0
        ? envExternalAgentIdleYieldMs
        : undefined;
  const sendDemoModeLocked = (res: ServerResponse) => {
    sendJson(res, 403, {
      ok: false,
      code: 'DEMO_MODE_LOCKED',
      error: 'Not supported in online demo. Download Hi0 for macOS to run locally.',
    });
  };
  // Ephemeral test servers (port: 0) must never default to the live container's 18080 display socket
  const upstreamDisplayWsUrl =
    options.upstreamDisplayWsUrl ?? (port === 0 ? 'ws://127.0.0.1:1/ws' : 'ws://127.0.0.1:18080/ws');
  const staticDir = options.staticDir ? resolve(options.staticDir) : null;
  const wallpaperDir = options.wallpaperDir ? resolve(options.wallpaperDir) : null;
  const iconStore = new AppIconStore(
    options.baseDataDir
      ? join(resolve(options.baseDataDir), 'icons')
      : wallpaperDir
        ? join(resolve(wallpaperDir, '..'), 'icons')
        : null,
  );
  let cachedAppsSnapshot: { at: number; apps: GuestAppInfo[] } | null = null;
  const faviconCache = new Map<string, { body: Buffer | null; contentType: string }>();
  async function getAppsSnapshot(): Promise<GuestAppInfo[]> {
    if (!options.vm) return [];
    if (cachedAppsSnapshot && Date.now() - cachedAppsSnapshot.at < 3_000) {
      return cachedAppsSnapshot.apps;
    }
    const vmStatus = await options.vm.status();
    const apps = Array.isArray(vmStatus.apps)
      ? (vmStatus.apps as GuestAppInfo[]).filter((a) => (a as { kind?: string }).kind !== 'webapp')
      : [];
    if (vmStatus.waylandReady && apps.length > 0) {
      cachedAppsSnapshot = { at: Date.now(), apps };
    }
    return apps;
  }
  const agentDir = options.agentDir ? resolve(options.agentDir) : null;
  const spaceConfig =
    options.spaceConfig ??
    (options.baseDataDir ? new SpaceConfigManager(options.baseDataDir, options.workspaceDir) : null);

  let currentSpaceState: SpaceState = spaceConfig
    ? spaceConfig.getState()
    : {
        initialized: Boolean(options.workspaceDir),
        spaceDir: options.workspaceDir ? resolve(options.workspaceDir) : '',
        defaultSpaceDir: options.workspaceDir ? resolve(options.workspaceDir) : '',
        linkedFolders: [],
      };

  const openInFinder =
    options.openInFinder ??
    (async (args: string[]) => {
      if (process.platform === 'darwin') {
        await execFileAsync('open', args, { timeout: 5_000 });
        return;
      }
      const isReveal = args[0] === '-R';
      const target = isReveal ? args[1] : args[0];
      if (!target) return;
      const isFile = existsSync(target) && statSync(target).isFile();
      await openPathInHostFileManager(target, {
        mode: isReveal ? 'reveal' : 'open',
        isFile,
      });
    });

  const arbiter = new InputArbiter();
  const mcpToolMode: 'code' | 'legacy' =
    options.mcpToolMode ?? (process.env.HI0_MCP_LEGACY_TOOLS === '1' ? 'legacy' : 'code');
  const activeMcpToolDefinitions =
    mcpToolMode === 'legacy' ? MCP_TOOL_DEFINITIONS : CODE_MODE_MCP_TOOL_DEFINITIONS;
  const activeCodeModeAborts = new Set<AbortController>();
  const abortActiveCodeModeRuns = (): void => {
    for (const ctrl of activeCodeModeAborts) {
      try {
        ctrl.abort();
      } catch {
        // Ignore
      }
    }
    activeCodeModeAborts.clear();
  };
  let lastHumanClientId = options.initialControllerClientId ?? 'local-console';
  const autoYieldOnAgentTask = options.autoYieldOnAgentTask ?? false;
  if (options.initialControlState === 'HUMAN_TAKEOVER') {
    const initLocked = options.initialControlLocked ?? true;
    arbiter.takeover(lastHumanClientId, {
      locked: initLocked,
      idleYield: Boolean(autoYieldOnAgentTask && !initLocked),
    });
  } else if (options.initialControlState === 'PAUSED') {
    arbiter.pause();
  }
  let activeExternalAgentTools = 0;
  let builtinAgentHoldingControl = false;
  let externalAgentIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let externalAgentIdleDelayMs = 180_000;

  function clearExternalAgentIdleTimer(): void {
    if (externalAgentIdleTimer) {
      clearTimeout(externalAgentIdleTimer);
      externalAgentIdleTimer = null;
    }
  }

  function settleExternalAgentIdle(): boolean {
    clearExternalAgentIdleTimer();
    if (
      activeExternalAgentTools === 0 &&
      !builtinAgentHoldingControl &&
      arbiter.getSnapshot().state === 'AGENT_CONTROL'
    ) {
      shadow?.disconnect();
      arbiter.takeover(lastHumanClientId, { locked: false, idleYield: true });
      traceRecorderRef?.markTurnBoundary();
      broadcastControlEvent(makeStateEvent());
      return true;
    }
    return false;
  }

  function scheduleExternalAgentIdleYield(delayMs: number): void {
    clearExternalAgentIdleTimer();
    const safeDelay = Math.max(0, delayMs);
    externalAgentIdleDelayMs = safeDelay;
    externalAgentIdleTimer = setTimeout(() => {
      externalAgentIdleTimer = null;
      settleExternalAgentIdle();
    }, safeDelay);
    externalAgentIdleTimer.unref?.();
  }

  function touchExternalAgentIdleTimer(): void {
    if (
      externalAgentIdleTimer &&
      activeExternalAgentTools === 0 &&
      !builtinAgentHoldingControl &&
      arbiter.getSnapshot().state === 'AGENT_CONTROL'
    ) {
      scheduleExternalAgentIdleYield(externalAgentIdleDelayMs);
    }
  }

  interface HandbackWaitResolution {
    handedBack: boolean;
    cancelled?: boolean;
    note?: string;
    clipboardCleared: boolean;
  }
  const handbackWaiters = new Set<{
    resolve: (res: HandbackWaitResolution) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();

  function hasWaitingExternalTakeover(): boolean {
    return handbackWaiters.size > 0;
  }

  async function wipeGuestClipboard(): Promise<boolean> {
    if (!options.vm?.setGuestClipboard) return false;
    try {
      await options.vm.setGuestClipboard('');
      return true;
    } catch {
      return false;
    }
  }

  function resolveHandbackWaiters(res: HandbackWaitResolution): void {
    for (const waiter of [...handbackWaiters]) {
      handbackWaiters.delete(waiter);
      clearTimeout(waiter.timer);
      waiter.resolve(res);
    }
  }

  function waitForExternalHandback(timeoutMs: number): Promise<{
    handedBack: boolean;
    cancelled?: boolean;
    elapsedMs: number;
    note?: string;
    state: ControlState;
    epoch: number;
    clipboardCleared: boolean;
  }> {
    const startedAt = Date.now();
    return new Promise((resolve) => {
      const waiter = {
        resolve: (res: HandbackWaitResolution) => {
          const snap = arbiter.getSnapshot();
          resolve({
            handedBack: res.handedBack,
            ...(res.cancelled ? { cancelled: true } : {}),
            elapsedMs: Date.now() - startedAt,
            ...(res.note ? { note: res.note } : {}),
            state: snap.state,
            epoch: snap.epoch,
            clipboardCleared: res.clipboardCleared,
          });
        },
        timer: setTimeout(() => {
          handbackWaiters.delete(waiter);
          const snap = arbiter.getSnapshot();
          resolve({
            handedBack: false,
            elapsedMs: Date.now() - startedAt,
            state: snap.state,
            epoch: snap.epoch,
            clipboardCleared: false,
          });
        }, timeoutMs),
      };
      waiter.timer.unref?.();
      handbackWaiters.add(waiter);
    });
  }

  function performHumanTakeover(clientId: string, locked: boolean | undefined): void {
    clearExternalAgentIdleTimer();
    const prevSnap = arbiter.getSnapshot();
    const prevState = prevSnap.state;
    const effectiveLocked = locked ?? true;
    // If human unlocks while an external agent is actively waiting in AWAITING_HUMAN,
    // treat unlock as a full handback (wipes guest clipboard + wakes waiting agent).
    if (!effectiveLocked && prevState === 'AWAITING_HUMAN' && hasWaitingExternalTakeover()) {
      void performHumanHandback(clientId, true);
      return;
    }
    shadow?.disconnect();
    lastHumanClientId = clientId;
    agentRunner?.notifyHumanTakeover();
    if (!effectiveLocked && prevSnap.locked) {
      void wipeGuestClipboard();
    } else if (effectiveLocked && hasWaitingExternalTakeover()) {
      resolveHandbackWaiters({ handedBack: false, cancelled: true, clipboardCleared: false });
    }
    arbiter.takeover(clientId, { locked: effectiveLocked });
    if (effectiveLocked) {
      abortActiveCodeModeRuns();
      shellRuns.cancelAllRunning();
      traceRecorderRef?.markTurnBoundary();
    }
    if (prevState === 'AGENT_CONTROL') {
      const now = Date.now();
      for (const ent of activityLog) {
        if (ent.status === 'running') {
          ent.status = 'blocked';
          ent.finishedAt = now;
          ent.elapsedMs = now - ent.startedAt;
          ent.errorCode = 'HUMAN_IN_CONTROL';
          broadcastActivityEvent({ type: 'activity.done', entry: { ...ent } });
        }
      }
    }
    broadcastControlEvent(makeStateEvent());
  }

  let handbackInFlight = false;

  async function performHumanHandback(
    clientId: string,
    clearClipboard?: boolean,
    note?: string,
  ): Promise<{ clipboardCleared: boolean }> {
    if (handbackInFlight) {
      return { clipboardCleared: false };
    }
    handbackInFlight = true;
    try {
      clearExternalAgentIdleTimer();
      const cur = arbiter.getSnapshot();
      const shouldClear = clearClipboard !== false;
      let clipboardCleared = false;
      if (cur.state === 'HUMAN_TAKEOVER' || cur.state === 'AWAITING_HUMAN') {
        const epochBeforeWipe = cur.epoch;
        if (shouldClear) {
          clipboardCleared = await wipeGuestClipboard().catch(() => false);
        }
        // Re-check Arbiter state after async clipboard wipe (prevents TOCTOU override if user locked mid-wipe)
        const afterWipe = arbiter.getSnapshot();
        if (
          afterWipe.epoch !== epochBeforeWipe ||
          (afterWipe.state !== 'HUMAN_TAKEOVER' && afterWipe.state !== 'AWAITING_HUMAN')
        ) {
          return { clipboardCleared };
        }
        arbiter.handback(clientId, { clearClipboard: shouldClear });
        if (shadow) {
          void shadow.ensureConnected().catch(() => null);
        }
      } else if (cur.state === 'PAUSED') {
        arbiter.resume();
        if (shadow) {
          void shadow.ensureConnected().catch(() => null);
        }
      }
      broadcastControlEvent(makeStateEvent());
      if (hasWaitingExternalTakeover()) {
        resolveHandbackWaiters({ handedBack: true, note, clipboardCleared });
      }
      return { clipboardCleared };
    } finally {
      handbackInFlight = false;
    }
  }

  let seq = 0;
  const controlClients = new Set<WebSocket>();
  const agentClients = new Set<WebSocket>();
  const activityClients = new Set<WebSocket>();
  const activityLog: ActivityEntry[] = [];
  const shellRuns = new ShellRunRegistry({
    onEvent: (ev) => {
      broadcastActivityEvent(ev);
    },
  });
  const recentMcpClients = new Map<string, number>();
  const httpMcpSessions = new Map<string, { clientName: string; userId: string; logicalSessionId?: string }>();
  const MAX_HTTP_MCP_SESSIONS = 500;
  const behaviorGovernor = new McpBehaviorGovernor();
  let traceRecorderRef: VisualTraceRecorder | null = null;
  let activeBuiltinTurn: { sessionId: string; turnId: string; turnTitle: string } | null = null;
  let cachedBootApps: { at: number; apps: GuestAppInfo[] } | null = null;
  const MAX_ACTIVITY_ENTRIES = 500;

  const usersStorePath =
    options.usersStorePath ??
    (options.baseDataDir ? join(resolve(options.baseDataDir), 'users.json') : null);
  const osUsers = new OsUserManager({
    storePath: usersStorePath,
    workspaceDir: currentSpaceState.initialized
      ? currentSpaceState.spaceDir || options.workspaceDir || null
      : null,
  });
  function enforceSingleDemoAgent(keepUserId: string) {
    if (!demoMode) return;
    for (const u of osUsers.list()) {
      if (u.role === 'agent' && u.id !== keepUserId) {
        osUsers.remove(u.id);
      }
    }
  }
  const outputOwners = new Map<string, OutputOwnerInfo>();
  const declaredOutputs = new DeclaredOutputsStore({
    getSpaceDir: () => currentSpaceState.spaceDir || options.workspaceDir,
  });

  function listOutputsWithOwners(wsRoot: string | undefined) {
    return declaredOutputs.list(
      wsRoot,
      getEffectiveSpaceRoots(),
      (uid) => {
        const u = osUsers.get(uid);
        return u ? { userId: u.id, displayName: u.displayName, color: u.color } : null;
      },
      120,
    );
  }

  function extractBearerToken(req: IncomingMessage, _url: URL): string | undefined {
    const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    if (/^Bearer\s+/i.test(auth)) {
      const tok = auth.replace(/^Bearer\s+/i, '').trim();
      if (tok) return tok;
    }
    const hdrTok = typeof req.headers['x-hi0-token'] === 'string' ? req.headers['x-hi0-token'].trim() : '';
    return hdrTok || undefined;
  }

  const hostCpuCores = Math.max(2, osCpus().length || 4);
  const hostMemoryGb = Math.max(4, Math.floor(osTotalmem() / (1024 ** 3)) || 16);
  const preferencesStorePath = options.baseDataDir
    ? join(resolve(options.baseDataDir), 'preferences.json')
    : null;
  const appleContainerInstaller =
    options.appleContainerInstaller ??
    new AppleContainerInstaller({
      cacheDir: options.baseDataDir
        ? join(resolve(options.baseDataDir), 'downloads')
        : join(osTmpdir(), 'hi0-downloads'),
    });
  const appUpdater =
    options.appUpdater ??
    new MacAppUpdater({
      cacheDir: options.baseDataDir
        ? join(resolve(options.baseDataDir), 'downloads')
        : join(osTmpdir(), 'hi0-downloads'),
    });

  const CANONICAL_LANGUAGES = new Set([
    'zh-Hans',
    'zh-Hant',
    'en',
    'ja',
    'ko',
    'fr',
    'de',
    'es',
    'it',
    'pt-BR',
    'ru',
  ] as const);

  const LEGACY_LANGUAGE_ALIASES: Record<string, string> = {
    'zh-CN': 'zh-Hans',
    'zh-SG': 'zh-Hans',
    'zh-HK': 'zh-Hant',
    'zh-TW': 'zh-Hant',
    'zh-MO': 'zh-Hant',
    'en-US': 'en',
    'en-GB': 'en',
    'ja-JP': 'ja',
    'ko-KR': 'ko',
    'fr-FR': 'fr',
    'de-DE': 'de',
    'es-ES': 'es',
    'it-IT': 'it',
    pt: 'pt-BR',
    'pt-PT': 'pt-BR',
    'ru-RU': 'ru',
  };

  const VALID_SCENE_IDS = new Set(['office', 'dev', 'research', 'creative3d'] as const);
  type OnboardingSceneId = 'office' | 'dev' | 'research' | 'creative3d';

  interface SystemPreferences {
    language: string;
    resourceQuota: {
      cpuCores: number;
      memoryGb: number;
    };
    network: {
      mode: 'standard' | 'offline';
      followHostProxy: boolean;
      cnMirror: boolean;
    };
    scenes: OnboardingSceneId[];
  }

  function normalizeLanguage(value: unknown, fallback: string): string {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim().replace(/_/g, '-');
    if (CANONICAL_LANGUAGES.has(trimmed as never)) return trimmed;
    if (trimmed in LEGACY_LANGUAGE_ALIASES) return LEGACY_LANGUAGE_ALIASES[trimmed];
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('zh-hant') || lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo') return 'zh-Hant';
    if (lower.startsWith('zh')) return 'zh-Hans';
    const base = lower.split('-')[0];
    if (base === 'pt') return 'pt-BR';
    if (CANONICAL_LANGUAGES.has(base as never)) return base;
    return fallback;
  }

  function normalizeNetworkPrefs(
    value: unknown,
    fallback: SystemPreferences['network'],
  ): SystemPreferences['network'] {
    if (!value || typeof value !== 'object') return fallback;
    const raw = value as Record<string, unknown>;
    return {
      mode: raw.mode === 'offline' ? 'offline' : raw.mode === 'standard' ? 'standard' : fallback.mode,
      followHostProxy: typeof raw.followHostProxy === 'boolean' ? raw.followHostProxy : fallback.followHostProxy,
      cnMirror: typeof raw.cnMirror === 'boolean' ? raw.cnMirror : fallback.cnMirror,
    };
  }

  function normalizeScenes(value: unknown, fallback: OnboardingSceneId[]): OnboardingSceneId[] {
    if (!Array.isArray(value)) return fallback;
    const seen = new Set<OnboardingSceneId>();
    for (const item of value) {
      if (typeof item === 'string' && VALID_SCENE_IDS.has(item as OnboardingSceneId)) {
        seen.add(item as OnboardingSceneId);
      }
    }
    return [...seen];
  }

  function loadSystemPreferences(): SystemPreferences {
    const defaultCpu = Math.min(hostCpuCores, options.vm?.cpus ?? 4);
    const parsedMem = options.vm?.memory ? parseInt(options.vm.memory, 10) : 4;
    const defaultMem = Math.min(Math.max(4, Math.floor(hostMemoryGb * 0.75)), Number.isFinite(parsedMem) ? parsedMem : 4);
    const fallback: SystemPreferences = {
      language: 'en',
      resourceQuota: { cpuCores: defaultCpu, memoryGb: defaultMem },
      network: {
        mode: 'standard',
        followHostProxy: false,
        cnMirror: false,
      },
      scenes: [],
    };
    if (!preferencesStorePath || !existsSync(preferencesStorePath)) return fallback;
    try {
      const raw = JSON.parse(readFileSync(preferencesStorePath, 'utf8')) as Partial<SystemPreferences>;
      const lang = normalizeLanguage(raw.language, fallback.language);
      const cpu =
        typeof raw.resourceQuota?.cpuCores === 'number' && Number.isFinite(raw.resourceQuota.cpuCores)
          ? Math.max(1, Math.min(hostCpuCores, Math.round(raw.resourceQuota.cpuCores)))
          : fallback.resourceQuota.cpuCores;
      const mem =
        typeof raw.resourceQuota?.memoryGb === 'number' && Number.isFinite(raw.resourceQuota.memoryGb)
          ? Math.max(2, Math.min(Math.max(4, Math.floor(hostMemoryGb * 0.75)), Math.round(raw.resourceQuota.memoryGb)))
          : fallback.resourceQuota.memoryGb;
      const network = normalizeNetworkPrefs(raw.network, fallback.network);
      const scenes = normalizeScenes(raw.scenes, fallback.scenes);
      return { language: lang, resourceQuota: { cpuCores: cpu, memoryGb: mem }, network, scenes };
    } catch {
      return fallback;
    }
  }

  let systemPreferences = loadSystemPreferences();
  let appliedQuota = { ...systemPreferences.resourceQuota };
  options.vm?.setResourceQuota?.({
    cpus: systemPreferences.resourceQuota.cpuCores,
    memoryGb: systemPreferences.resourceQuota.memoryGb,
  });

  function isQuotaRestartRequired(): boolean {
    return (
      systemPreferences.resourceQuota.cpuCores !== appliedQuota.cpuCores ||
      systemPreferences.resourceQuota.memoryGb !== appliedQuota.memoryGb
    );
  }

  function syncWorkspaceLocaleFile(lang: string): void {
    if (!currentSpaceState.initialized) return;
    const dir = currentSpaceState.spaceDir || options.workspaceDir || '';
    if (!dir) return;
    try {
      const hi0MetaDir = join(dir, '.hi0');
      mkdirSync(hi0MetaDir, { recursive: true });
      writeFileSync(
        join(hi0MetaDir, 'locale.json'),
        JSON.stringify({ language: lang, updatedAt: Date.now() }, null, 2),
        'utf8',
      );
    } catch {
      // Non-fatal in ephemeral or read-only workspaces
    }
  }

  function syncWorkspaceLocaleFileForCanvas(): void {
    syncWorkspaceLocaleFile(systemPreferences.language);
  }

  function saveSystemPreferences(next: SystemPreferences): void {
    systemPreferences = next;
    options.vm?.setResourceQuota?.({
      cpus: next.resourceQuota.cpuCores,
      memoryGb: next.resourceQuota.memoryGb,
    });
    syncWorkspaceLocaleFile(next.language);
    if (!preferencesStorePath) return;
    try {
      mkdirSync(dirname(preferencesStorePath), { recursive: true });
      const tmp = `${preferencesStorePath}.tmp.${process.pid}.${randomBytes(4).toString('hex')}`;
      writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
      renameSync(tmp, preferencesStorePath);
    } catch {
      // Ignore write failures in ephemeral test contexts
    }
  }

  syncWorkspaceLocaleFile(systemPreferences.language);

  function getHostMcpRegistry(): HostMcpRegistry {
    const hubBase = `http://${host}:${actualPort ?? port}`;
    const hereDir = dirname(fileURLToPath(import.meta.url));
    const stdioScript =
      process.env.HI0_MCP_STDIO_PATH?.trim() || resolve(hereDir, '../../mcp-server/dist/stdio.js');
    return new HostMcpRegistry({
      homeDir: options.hostHomeDir,
      hubUrl: hubBase,
      stdioCommand: process.execPath,
      stdioScriptPath: stdioScript,
    });
  }
  const MAX_OUTPUT_TAIL_CHARS = 16_000;

  function broadcastControlEvent(event: HubServerEvent): void {
    const payload = JSON.stringify(event);
    for (const client of controlClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  function broadcastAgentEvent(event: AgentStreamEvent): void {
    const payload = JSON.stringify(event);
    for (const client of agentClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  function broadcastActivityEvent(event: ActivityStreamEvent): void {
    const payload = JSON.stringify(event);
    for (const client of activityClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  function listRecentClients(): Array<{ name: string; lastSeenAt: number }> {
    return Array.from(recentMcpClients.entries())
      .map(([name, lastSeenAt]) => ({ name, lastSeenAt }))
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .slice(0, 8);
  }

  function recordMcpClient(clientName: string | undefined): string {
    const clean = (clientName ?? '').trim().slice(0, 64) || 'external-mcp';
    if (clean !== 'hi0-builtin') {
      recentMcpClients.set(clean, Date.now());
    }
    return clean;
  }

  function makeStateEvent(): HubServerEvent {
    const snap = arbiter.getSnapshot();
    seq += 1;
    return {
      type: 'session.state',
      seq,
      epoch: snap.epoch,
      state: snap.state,
      controllerClientId: snap.controllerClientId,
      locked: snap.locked,
      ...(snap.takeover ? { takeover: snap.takeover } : {}),
    };
  }

  let actionSeq = 0;
  const SHADOW_CLIENT_ID = '__hi0_shadow__';
  const shadowAuthSecret = randomBytes(24).toString('hex');
  const isValidShadowAuthToken = (raw: string | null): boolean => {
    if (!raw) return false;
    const expected = Buffer.from(shadowAuthSecret, 'utf8');
    const provided = Buffer.from(raw, 'utf8');
    return expected.length === provided.length && timingSafeEqual(expected, provided);
  };
  const shadow = options.vm
    ? new ShadowCompositor({
        upstreamWsUrl: upstreamDisplayWsUrl,
        isBusy: () => activeExternalAgentTools > 0 || builtinAgentHoldingControl,
      })
    : undefined;

  const displayMux = new DisplayMux({
    upstreamWsUrl: upstreamDisplayWsUrl,
    canForwardInput: (clientId) => {
      if (clientId === SHADOW_CLIENT_ID) {
        return arbiter.getSnapshot().state === 'AGENT_CONTROL';
      }
      return arbiter.canForwardClientDisplayCall(clientId);
    },
    log: (msg) => console.log(msg),
  });

  const pendingFolderLinkRequests = new Map<
    string,
    {
      request: PendingHostFolderLinkRequest;
      resolve: (res: {
        approved: boolean;
        alreadyInSpace?: boolean;
        alreadyLinked?: boolean;
        reloaded?: boolean;
        hostPath?: string;
        containerPath?: string;
        spaceRelPath?: string;
        folder?: LinkedHostFolder;
        error?: string;
      }) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  function listPendingFolderLinkRequests(): PendingHostFolderLinkRequest[] {
    return Array.from(pendingFolderLinkRequests.values()).map((item) => item.request);
  }

  async function linkHostFolderAndSync(
    rawHostPath: string,
    opts?: { name?: string; readOnly?: boolean; addedBy?: string },
  ): Promise<{
    folder?: LinkedHostFolder;
    alreadyInSpace: boolean;
    alreadyLinked: boolean;
    changed: boolean;
    reloaded: boolean;
    hostPath: string;
    containerPath: string;
    spaceRelPath: string;
    linkedFolders: LinkedHostFolder[];
  }> {
    let result: {
      state: SpaceState;
      folder?: LinkedHostFolder;
      alreadyInSpace: boolean;
      alreadyLinked: boolean;
      changed: boolean;
      containerPath: string;
      spaceRelPath: string;
    };

    if (spaceConfig) {
      result = spaceConfig.addLinkedFolder(rawHostPath, opts);
      currentSpaceState = result.state;
    } else {
      const checked = validateLinkedHostFolder(rawHostPath, currentSpaceState.spaceDir);
      if (checked.alreadyInSpace) {
        const rel = checked.spaceRelPath ?? '';
        result = {
          state: currentSpaceState,
          alreadyInSpace: true,
          alreadyLinked: true,
          changed: false,
          containerPath: rel ? `/workspace/${rel}` : '/workspace',
          spaceRelPath: rel,
        };
      } else {
        const existing = currentSpaceState.linkedFolders.find(
          (f) => f.hostPath === checked.hostPath,
        );
        if (existing) {
          result = {
            state: currentSpaceState,
            folder: existing,
            alreadyInSpace: false,
            alreadyLinked: true,
            changed: false,
            containerPath: `/projects/${existing.mountName}`,
            spaceRelPath: `projects/${existing.mountName}`,
          };
        } else {
          const base = (opts?.name?.trim() || checked.name)
            .replace(/[^\p{L}\p{N}._-]+/gu, '-')
            .replace(/^-+|-+$/g, '') || 'folder';
          const used = new Set(currentSpaceState.linkedFolders.map((f) => f.mountName.toLowerCase()));
          let mountName = base;
          let idx = 2;
          while (used.has(mountName.toLowerCase())) {
            mountName = `${base}-${idx++}`;
          }
          const folder: LinkedHostFolder = {
            id: mountName,
            name: opts?.name?.trim() || checked.name,
            hostPath: checked.hostPath,
            mountName,
            ...(opts?.readOnly ? { readOnly: true } : {}),
            addedAt: new Date().toISOString(),
            ...(opts?.addedBy ? { addedBy: opts.addedBy } : {}),
          };
          currentSpaceState = {
            ...currentSpaceState,
            linkedFolders: [...currentSpaceState.linkedFolders, folder],
          };
          result = {
            state: currentSpaceState,
            folder,
            alreadyInSpace: false,
            alreadyLinked: false,
            changed: true,
            containerPath: `/projects/${folder.mountName}`,
            spaceRelPath: `projects/${folder.mountName}`,
          };
        }
      }
    }

    let reloaded = false;
    if (result.changed && options.vm?.setLinkedFolders) {
      options.bootstrap?.setVmReconfiguring?.(true);
      try {
        const vmRes = await options.vm.setLinkedFolders(currentSpaceState.linkedFolders);
        reloaded = Boolean(vmRes && vmRes.recreated);
      } finally {
        options.bootstrap?.setVmReconfiguring?.(false);
      }
    }
    if (result.changed) {
      broadcastActivityEvent({
        type: 'space.linked_folders.updated',
        linkedFolders: currentSpaceState.linkedFolders,
      });
    }
    return {
      folder: result.folder,
      alreadyInSpace: result.alreadyInSpace,
      alreadyLinked: result.alreadyLinked,
      changed: result.changed,
      reloaded,
      hostPath: result.folder?.hostPath ?? resolve(rawHostPath),
      containerPath: result.containerPath,
      spaceRelPath: result.spaceRelPath,
      linkedFolders: currentSpaceState.linkedFolders,
    };
  }

  async function unlinkHostFolderAndSync(idOrPath: string): Promise<{
    removed: LinkedHostFolder | null;
    changed: boolean;
    reloaded: boolean;
    linkedFolders: LinkedHostFolder[];
  }> {
    let removed: LinkedHostFolder | null = null;
    let changed = false;
    if (spaceConfig) {
      const res = spaceConfig.removeLinkedFolder(idOrPath);
      currentSpaceState = res.state;
      removed = res.removed;
      changed = res.changed;
    } else {
      const idx = currentSpaceState.linkedFolders.findIndex(
        (f) => f.id === idOrPath || f.mountName === idOrPath || f.hostPath === idOrPath,
      );
      if (idx >= 0) {
        removed = currentSpaceState.linkedFolders[idx];
        currentSpaceState = {
          ...currentSpaceState,
          linkedFolders: currentSpaceState.linkedFolders.filter((_, i) => i !== idx),
        };
        changed = true;
      }
    }
    let reloaded = false;
    if (changed && options.vm?.setLinkedFolders) {
      options.bootstrap?.setVmReconfiguring?.(true);
      try {
        const vmRes = await options.vm.setLinkedFolders(currentSpaceState.linkedFolders);
        reloaded = Boolean(vmRes && vmRes.recreated);
      } finally {
        options.bootstrap?.setVmReconfiguring?.(false);
      }
    }
    if (changed) {
      broadcastActivityEvent({
        type: 'space.linked_folders.updated',
        linkedFolders: currentSpaceState.linkedFolders,
      });
    }
    return {
      removed,
      changed,
      reloaded,
      linkedFolders: currentSpaceState.linkedFolders,
    };
  }

  function requestHostFolderLinkFromMcp(req: {
    hostPath: string;
    name?: string;
    reason?: string;
    client?: string;
  }) {
    if (demoMode) {
      return Promise.resolve({
        approved: false,
        error: 'Host folder linking is disabled in online preview mode.',
      });
    }
    // Validate path synchronously before prompting the user
    const checked = validateLinkedHostFolder(req.hostPath, currentSpaceState.spaceDir);
    if (checked.alreadyInSpace) {
      const rel = checked.spaceRelPath ?? '';
      return Promise.resolve({
        approved: true,
        alreadyInSpace: true,
        alreadyLinked: true,
        reloaded: false,
        hostPath: checked.hostPath,
        containerPath: rel ? `/workspace/${rel}` : '/workspace',
        spaceRelPath: rel,
      });
    }

    const requestId = `flink_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const entry: PendingHostFolderLinkRequest = {
      id: requestId,
      hostPath: checked.hostPath,
      name: req.name?.trim() || checked.name,
      client: req.client?.trim() || '外部 Agent',
      ...(req.reason ? { reason: req.reason } : {}),
      requestedAt: Date.now(),
    };

    return new Promise<{
      approved: boolean;
      alreadyInSpace?: boolean;
      alreadyLinked?: boolean;
      reloaded?: boolean;
      hostPath?: string;
      containerPath?: string;
      spaceRelPath?: string;
      folder?: LinkedHostFolder;
      error?: string;
    }>((resolvePromise) => {
      const timer = setTimeout(() => {
        if (!pendingFolderLinkRequests.has(requestId)) return;
        pendingFolderLinkRequests.delete(requestId);
        broadcastActivityEvent({
          type: 'space.folder_link.resolved',
          id: requestId,
          decision: 'deny',
        });
        resolvePromise({
          approved: false,
          error: 'Timed out waiting for user approval to share host folder.',
        });
      }, 120_000);

      pendingFolderLinkRequests.set(requestId, {
        request: entry,
        resolve: resolvePromise,
        timer,
      });
      broadcastActivityEvent({
        type: 'space.folder_link.requested',
        request: entry,
      });
    });
  }

  let devPortProxyRef: DevPortProxyManager | null = null;
  let dockerRelayRef: HostDockerRelayManager | null = null;
  let hostFsRelayRef: HostFsRelayManager | null = null;
  function findApprovedHostRoot(
    rawInput: string,
  ): { approved: true; hostPath: string; readOnly: boolean; alreadyInSpace: boolean } | { approved: false; hostPath?: string; error?: string } {
    let rawPath = rawInput.trim();
    if (!rawPath) return { approved: false, error: 'Empty host path' };
    if (/^file:\/\//i.test(rawPath)) {
      try {
        rawPath = fileURLToPath(rawPath);
      } catch {
        return { approved: false, error: 'Invalid file:// URI' };
      }
    }
    try {
      const checked = validateLinkedHostFolder(rawPath, currentSpaceState.spaceDir);
      if (checked.alreadyInSpace) {
        return { approved: true, hostPath: checked.hostPath, readOnly: false, alreadyInSpace: true };
      }
      for (const lf of currentSpaceState.linkedFolders) {
        if (isPathEqualOrInside(checked.hostPath, lf.hostPath)) {
          return {
            approved: true,
            hostPath: checked.hostPath,
            readOnly: Boolean(lf.readOnly),
            alreadyInSpace: false,
          };
        }
      }
      return { approved: false, hostPath: checked.hostPath };
    } catch (err) {
      return { approved: false, error: (err as Error).message };
    }
  }

  function filterApprovedHarnessRoots(inputs: readonly HarnessRootInput[]): HarnessRootInput[] {
    const approved: HarnessRootInput[] = [];
    for (const item of inputs) {
      const raw = (typeof item.path === 'string' && item.path.trim()) || (typeof item.uri === 'string' && item.uri.trim()) || '';
      if (!raw) continue;
      const check = findApprovedHostRoot(raw);
      if (check.approved) {
        approved.push({
          ...item,
          path: check.hostPath,
          readOnly: Boolean(item.readOnly) || check.readOnly,
        });
      }
    }
    return approved;
  }

  const getEffectiveSpaceRoots = (): LinkedHostFolder[] => {
    const base = [...currentSpaceState.linkedFolders];
    const seen = new Set(base.map((f) => f.mountName.toLowerCase()));
    for (const root of hostFsRelayRef?.getActiveRoots() ?? []) {
      if (seen.has(root.mountName.toLowerCase())) continue;
      seen.add(root.mountName.toLowerCase());
      base.push({
        id: `host:${root.mountName}`,
        name: root.name,
        hostPath: root.hostPath,
        mountName: root.mountName,
        ...(root.readOnly ? { readOnly: true } : {}),
        addedAt: '',
      });
    }
    return base;
  };

  const buildMcpRuntime = (workspaceDir?: string) =>
    createMcpRuntime({
      arbiter,
      vm: options.vm,
      shadow,
      workspaceDir: workspaceDir || undefined,
      getLinkedFolders: () => currentSpaceState.linkedFolders,
      getHarnessRoots: (sessionId) => {
        if (!hostFsRelayRef) return [];
        if (sessionId) {
          return hostFsRelayRef.getSessionRoots(sessionId);
        }
        return hostFsRelayRef.getActiveRoots();
      },
      requestHostFolderLink: (req) => requestHostFolderLinkFromMcp(req),
      onAgentAppLaunch: (app) => {
        if (app === 'canvas' || app === 'draw-guess' || app === 'webapp-draw-guess') {
          syncWorkspaceLocaleFileForCanvas();
        }
      },
      listDevPorts: async () => {
        if (!devPortProxyRef) return [];
        const list = await devPortProxyRef.listSharedPorts();
        return list.map((p) => ({
          port: p.port,
          process: p.process,
          suggestedName: p.suggestedName,
          alias: p.alias,
          url: p.portlessUrl,
          hostForwardPort: p.hostForwardPort,
        }));
      },
      getDockerRelayStatus: () => {
        if (!dockerRelayRef) {
          return { enabled: false, active: false, guestSocketPath: '/run/hi0-docker/docker.sock' };
        }
        const st = dockerRelayRef.getStatus();
        return {
          enabled: st.enabled,
          active: st.running,
          guestSocketPath: st.guestSocketPath,
        };
      },
      onTakeoverRequested: (takeoverReq) => {
        shadow?.disconnect();
        const snap = arbiter.getSnapshot();
        seq += 1;
        broadcastControlEvent({
          type: 'takeover.requested',
          seq,
          epoch: snap.epoch,
          windowId: takeoverReq.windowId,
          kind: takeoverReq.kind,
          reason: takeoverReq.reason,
        });
        broadcastControlEvent(makeStateEvent());
      },
      waitForHandback: ({ timeoutMs }) => waitForExternalHandback(timeoutMs),
    });

  let mcpRuntime = buildMcpRuntime(currentSpaceState.spaceDir);

  const demoDirector = demoMode
    ? new DemoDirector({
        runTool: (tool, input, meta) => runMcpTool(tool, input, meta),
        getControlSnapshot: () => arbiter.getSnapshot(),
        handbackToAgent: () => {
          const holder = arbiter.getSnapshot().controllerClientId || lastHumanClientId;
          performHumanHandback(holder);
        },
        yieldToHumanIdle: () => {
          clearExternalAgentIdleTimer();
          if (arbiter.getSnapshot().state === 'AGENT_CONTROL') {
            shadow?.disconnect();
            arbiter.takeover(lastHumanClientId, { locked: false, idleYield: true });
            broadcastControlEvent(makeStateEvent());
          }
        },
      })
    : null;

  async function runMcpTool(
    tool: McpToolName,
    input: Record<string, unknown>,
    meta?: {
      client?: string;
      userId?: string;
      token?: string;
      sessionId?: string;
      turnId?: string;
      turnTitle?: string;
      nestedCodeMode?: boolean;
      /** True ONLY for in-process trusted callers (built-in runner / un-aliased local console REST). */
      trustedInternalAdmin?: boolean;
    },
  ): Promise<ToolResponse<unknown>> {
    actionSeq += 1;
    const actionId = `act_${actionSeq}`;
    const startedAt = Date.now();
    const intentEpoch = arbiter.getSnapshot().epoch;

    const rawToken = meta?.token?.trim() || '';
    const tokenUser = rawToken ? osUsers.resolveByToken(rawToken) : null;
    // Fail closed: if a caller explicitly supplied an invalid or revoked token, never fall back to identity headers
    if (rawToken && !tokenUser) {
      const snap = arbiter.getSnapshot();
      return {
        ok: false,
        error: {
          code: 'ACTION_BLOCKED',
          message: 'Invalid or revoked Hi0 user token.',
        },
        epoch: intentEpoch,
        controlState: snap.state,
        disposition: { delivery: 'not_delivered', retry: 'safe' },
      };
    }
    const rawIdentity = (meta?.userId || meta?.client || '').trim();
    const resolvedOsUser: OsUser | null =
      tokenUser ??
      (meta?.trustedInternalAdmin
        ? osUsers.get('admin')!
        : demoMode
          ? osUsers.resolveOrCreate(rawIdentity || 'preview-agent', 'mcp-host')
          : osUsers.resolveExisting(rawIdentity));
    if (!resolvedOsUser) {
      const snap = arbiter.getSnapshot();
      return {
        ok: false,
        error: {
          code: 'ACTION_BLOCKED',
          message: `Agent user "${rawIdentity}" is not registered in Hi0. Complete human-confirmed connection setup in Hi0 first.`,
        },
        epoch: intentEpoch,
        controlState: snap.state,
        disposition: { delivery: 'not_delivered', retry: 'safe' },
      };
    }
    const osUser: OsUser = resolvedOsUser;
    if (demoMode && osUser.role === 'agent') {
      enforceSingleDemoAgent(osUser.id);
    }

    // Extract optional JSON work declaration (Option A: unified across all 12 MCP tools)
    const workDeclaration = parseTraceWorkDeclaration(input.declare);

    // Align default working directory to the external Agent session's /host/<project> root when FUSE is active,
    // otherwise use Hi0's unified fixed /workspace (deliverables still mirror to bound host workspace via hi0.deliver).
    const rootSessionKey = meta?.sessionId || `user:${osUser.id}`;
    let sessionPrimaryRoot = hostFsRelayRef?.getSessionRoots(rootSessionKey)[0];
    let defaultSessionCwd =
      sessionPrimaryRoot && hostFsRelayRef?.getStatus().running
        ? sessionPrimaryRoot.containerPath
        : '/workspace';
    const effectiveInput: Record<string, unknown> = { ...input };
    delete effectiveInput.declare;
    if (
      tool === 'shell_exec' &&
      (typeof effectiveInput.cwd !== 'string' || !effectiveInput.cwd.trim())
    ) {
      effectiveInput.cwd = defaultSessionCwd;
    }
    if (tool === 'workspace_files' && effectiveInput.action === 'link_host_folder') {
      effectiveInput._client = meta?.client || osUser.displayName || '外部 Agent';
    }

    const tier = inferActionTier(tool, effectiveInput);
    const { summary, summaryI18n } = describeMcpToolCall(tool, effectiveInput);
    const client = recordMcpClient(
      meta?.client === 'hi0-builtin' ? 'hi0-builtin' : meta?.client || osUser.id,
    );
    const sessionWorkspaceName = meta?.sessionId
      ? hostFsRelayRef?.getSessionRoots(meta.sessionId)[0]?.name
      : undefined;
    const liveTracePreview = traceRecorderRef?.peekLiveMeta(
      {
        client,
        userId: osUser.id,
        userDisplayName: osUser.displayName,
        userColor: osUser.color,
        summary,
        tool,
        ...(tool === 'shell_exec' && typeof effectiveInput.command === 'string'
          ? { command: effectiveInput.command }
          : {}),
      },
      {
        input: effectiveInput,
        sessionId: meta?.sessionId,
        turnId: meta?.turnId,
        turnTitle: meta?.turnTitle,
        workspaceName: sessionWorkspaceName,
        now: startedAt,
      },
    );

    const entry: ActivityEntry = {
      actionId,
      client,
      userId: osUser.id,
      userDisplayName: osUser.displayName,
      userColor: osUser.color,
      ...(liveTracePreview?.sessionId ?? meta?.sessionId
        ? { sessionId: liveTracePreview?.sessionId ?? meta?.sessionId }
        : {}),
      ...(liveTracePreview?.traceId ? { traceId: liveTracePreview.traceId } : {}),
      ...(liveTracePreview?.traceTitle ? { traceTitle: liveTracePreview.traceTitle } : {}),
      ...(liveTracePreview?.turnId ? { turnId: liveTracePreview.turnId } : {}),
      ...(liveTracePreview?.turnTitle ? { turnTitle: liveTracePreview.turnTitle } : {}),
      ...(liveTracePreview?.traceSource ? { traceSource: liveTracePreview.traceSource } : {}),
      ...(liveTracePreview?.phaseId ? { phaseId: liveTracePreview.phaseId } : {}),
      ...(liveTracePreview?.phaseKind ? { phaseKind: liveTracePreview.phaseKind } : {}),
      ...(liveTracePreview?.phaseTitle ? { phaseTitle: liveTracePreview.phaseTitle } : {}),
      ...(typeof liveTracePreview?.phaseStepCount === 'number'
        ? { phaseStepCount: liveTracePreview.phaseStepCount }
        : {}),
      ...(typeof liveTracePreview?.phaseElapsedMs === 'number'
        ? { phaseElapsedMs: liveTracePreview.phaseElapsedMs }
        : {}),
      ...(typeof liveTracePreview?.planStepIndex === 'number'
        ? { planStepIndex: liveTracePreview.planStepIndex }
        : {}),
      ...(typeof liveTracePreview?.planTotalSteps === 'number'
        ? { planTotalSteps: liveTracePreview.planTotalSteps }
        : {}),
      tier,
      tool,
      summary: tool === 'shell_exec' ? redactSecretText(summary) : summary,
      ...(summaryI18n ? { summaryI18n } : {}),
      ...(tool === 'shell_exec' && typeof effectiveInput.command === 'string'
        ? {
            command: redactSecretText(effectiveInput.command),
            cwd:
              typeof effectiveInput.cwd === 'string' && effectiveInput.cwd.trim()
                ? effectiveInput.cwd.trim()
                : defaultSessionCwd,
          }
        : {}),
      ...(tool === 'hi0_execute' && typeof effectiveInput.code === 'string'
        ? {
            language:
              typeof effectiveInput.language === 'string' &&
              effectiveInput.language.trim().toLowerCase() === 'javascript'
                ? ('javascript' as const)
                : ('python' as const),
            code: redactSecretText(effectiveInput.code).slice(0, 8_000),
            cwd:
              typeof effectiveInput.cwd === 'string' && effectiveInput.cwd.trim()
                ? effectiveInput.cwd.trim()
                : defaultSessionCwd,
          }
        : {}),
      ...(() => {
        const rawPreview = formatToolInputPreview(tool, effectiveInput);
        return rawPreview ? { inputPreview: redactSecretText(rawPreview) } : {};
      })(),
      status: 'running',
      startedAt,
      outputTail: '',
    };
    activityLog.unshift(entry);
    if (activityLog.length > MAX_ACTIVITY_ENTRIES) {
      activityLog.length = MAX_ACTIVITY_ENTRIES;
    }

    // Enforce OS user permissions before dispatching tool execution
    const access = osUsers.checkToolAccess(osUser, tool, effectiveInput);
    if (!access.allowed) {
      const deniedResult: ToolResponse<unknown> = {
        ok: false,
        epoch: intentEpoch,
        controlState: arbiter.getSnapshot().state,
        error: { code: 'ACTION_BLOCKED', message: access.reason ?? 'Permission denied' },
        disposition: { delivery: 'not_delivered', retry: 'safe' },
      };
      entry.status = 'blocked';
      entry.finishedAt = Date.now();
      entry.elapsedMs = entry.finishedAt - startedAt;
      entry.errorCode = 'ACTION_BLOCKED';
      entry.errorMessage = access.reason;
      broadcastActivityEvent({ type: 'activity.start', entry: { ...entry } });
      broadcastActivityEvent({ type: 'activity.done', entry: { ...entry } });
      return deniedResult;
    }

    // Unified fixed /workspace + session-scoped /host/<project> permissions (legacy users/<id> silo retired)

    osUsers.touch(osUser.id, true);

    // Apply external agent JSON work declaration AFTER permission checks pass, BEFORE activity.start
    let startLiveHierarchy = liveTracePreview?.liveHierarchy;
    if (workDeclaration && traceRecorderRef) {
      const declaredMeta = traceRecorderRef.applyDeclaration(workDeclaration, {
        sessionId: meta?.sessionId,
        client,
        userId: osUser.id,
        userDisplayName: osUser.displayName,
        userColor: osUser.color,
        workspaceName: sessionWorkspaceName,
        now: startedAt,
      });
      if (declaredMeta) {
        // Re-peek so the running L3 phase preview reflects the freshly declared Session/Turn/Plan
        const postDeclarePreview = traceRecorderRef.peekLiveMeta(
          {
            client,
            userId: osUser.id,
            userDisplayName: osUser.displayName,
            userColor: osUser.color,
            summary,
            tool,
            ...(entry.command ? { command: entry.command } : {}),
          },
          {
            input: effectiveInput,
            sessionId: meta?.sessionId,
            turnId: meta?.turnId,
            turnTitle: meta?.turnTitle,
            workspaceName: sessionWorkspaceName,
            now: startedAt,
          },
        );
        if (declaredMeta.sessionId) entry.sessionId = declaredMeta.sessionId;
        entry.traceId = declaredMeta.traceId;
        entry.traceTitle = declaredMeta.traceTitle;
        entry.turnId = declaredMeta.turnId;
        entry.turnTitle = declaredMeta.turnTitle;
        entry.traceSource = declaredMeta.traceSource;
        if (postDeclarePreview.phaseId) entry.phaseId = postDeclarePreview.phaseId;
        if (postDeclarePreview.phaseKind) entry.phaseKind = postDeclarePreview.phaseKind;
        if (postDeclarePreview.phaseTitle) entry.phaseTitle = postDeclarePreview.phaseTitle;
        if (typeof postDeclarePreview.phaseStepCount === 'number') {
          entry.phaseStepCount = postDeclarePreview.phaseStepCount;
        }
        if (typeof postDeclarePreview.phaseElapsedMs === 'number') {
          entry.phaseElapsedMs = postDeclarePreview.phaseElapsedMs;
        }
        if (typeof declaredMeta.planStepIndex === 'number') {
          entry.planStepIndex = declaredMeta.planStepIndex;
        }
        if (typeof declaredMeta.planTotalSteps === 'number') {
          entry.planTotalSteps = declaredMeta.planTotalSteps;
        }
        startLiveHierarchy = postDeclarePreview.liveHierarchy ?? declaredMeta.liveHierarchy;
      }
    }

    const shouldDiffWorkspace =
      tool === 'shell_exec' ||
      tool === 'hi0_execute' ||
      tool === 'workspace_files' ||
      tool === 'ui_screenshot' ||
      tool === 'ui_act' ||
      tool === 'app_window';
    const wsBefore = shouldDiffWorkspace
      ? snapshotWorkspaceTree(currentSpaceState.spaceDir || options.workspaceDir)
      : null;

    seq += 1;
    broadcastControlEvent({
      type: 'action.intent',
      seq,
      epoch: intentEpoch,
      actionId,
      tier,
      tool,
      summary,
      ...(summaryI18n ? { summaryI18n } : {}),
    });
    broadcastActivityEvent({
      type: 'activity.start',
      entry: { ...entry },
      ...(startLiveHierarchy ? { liveHierarchy: startLiveHierarchy } : {}),
    });

    let pendingOut = '';
    let pendingErr = '';
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const flushChunks = () => {
      flushTimer = null;
      if (pendingOut) {
        const chunk = pendingOut;
        pendingOut = '';
        broadcastActivityEvent({ type: 'activity.chunk', actionId, stream: 'stdout', chunk });
      }
      if (pendingErr) {
        const chunk = pendingErr;
        pendingErr = '';
        broadcastActivityEvent({ type: 'activity.chunk', actionId, stream: 'stderr', chunk });
      }
    };

    const appendOutput = (stream: 'stdout' | 'stderr', rawChunk: string) => {
      if (!rawChunk) return;
      const chunk = redactSecretText(rawChunk);
      entry.outputTail = (entry.outputTail + chunk).slice(-MAX_OUTPUT_TAIL_CHARS);
      if (fgShellRunId) {
        shellRuns.appendChunk(fgShellRunId, stream, rawChunk);
      }
      if (stream === 'stdout') pendingOut += chunk;
      else pendingErr += chunk;
      if (!flushTimer) {
        flushTimer = setTimeout(flushChunks, 100);
      }
    };

    const isForegroundShellCommand =
      tool === 'shell_exec' &&
      typeof effectiveInput.command === 'string' &&
      effectiveInput.command.trim().length > 0 &&
      effectiveInput.background !== true &&
      !effectiveInput.jobAction;
    const fgShellController = isForegroundShellCommand ? new AbortController() : null;
    const fgShellRunId = isForegroundShellCommand ? actionId : null;
    if (fgShellRunId && typeof effectiveInput.command === 'string') {
      shellRuns.startRun(
        {
          runId: fgShellRunId,
          actionId,
          client,
          userId: osUser.id,
          userDisplayName: osUser.displayName,
          userColor: osUser.color,
          command: effectiveInput.command,
          cwd:
            typeof effectiveInput.cwd === 'string' && effectiveInput.cwd.trim()
              ? effectiveInput.cwd.trim()
              : '/workspace',
          background: false,
        },
        fgShellController,
      );
    }

    const isBuiltinToolCall = meta?.client === 'hi0-builtin';
    const isNestedCodeMode = Boolean(meta?.nestedCodeMode);
    const isDemoDirectorCall = meta?.client === 'Hi0 Demo Agent' || meta?.userId === 'hi0-demo';
    const sessionKey = (meta?.sessionId?.trim() || `user:${osUser.id}`).slice(0, 128);
    const enableShaping = !isBuiltinToolCall && !isDemoDirectorCall && !isNestedCodeMode;
    let bootApps: GuestAppInfo[] | undefined;
    if (enableShaping && options.vm && !behaviorGovernor.getScorecard(sessionKey)) {
      const nowMs = Date.now();
      if (cachedBootApps && nowMs - cachedBootApps.at < 15_000) {
        bootApps = cachedBootApps.apps;
      } else {
        const vmSt = await options.vm.status().catch(() => null);
        if (vmSt?.apps) {
          cachedBootApps = { at: nowMs, apps: vmSt.apps };
          bootApps = vmSt.apps;
        }
      }
    }
    const behaviorCtx: SessionBehaviorContext = {
      sessionKey,
      client,
      userId: osUser.id,
      workspaceDir: currentSpaceState.spaceDir || options.workspaceDir,
      installedApps: bootApps,
      viewport: shadow?.getViewport() ?? { width: 1280, height: 800 },
      enableShaping,
    };

    const preGuard = behaviorGovernor.beforeCall(behaviorCtx, tool, effectiveInput, startedAt);
    if (preGuard.blocked) {
      const snap = arbiter.getSnapshot();
      const blockedResult: ToolResponse<unknown> = {
        ok: false,
        epoch: snap.epoch,
        controlState: snap.state,
        error: {
          code: 'ACTION_BLOCKED',
          message: preGuard.message ?? 'Action blocked by Hi0 efficiency guard.',
          ...(preGuard.hint ? { hint: preGuard.hint } : {}),
          ...(preGuard.antiPattern ? { details: { reasonCode: preGuard.antiPattern } } : {}),
        },
        disposition: { delivery: 'not_delivered', retry: 'safe' },
      };
      const finishedAt = Date.now();
      behaviorGovernor.afterCall(behaviorCtx, tool, effectiveInput, blockedResult, {
        reqAt: startedAt,
        resAt: finishedAt,
        hardBlocked: true,
        blockedPattern: preGuard.antiPattern,
      });
      entry.status = 'blocked';
      entry.finishedAt = finishedAt;
      entry.elapsedMs = finishedAt - startedAt;
      entry.errorCode = 'ACTION_BLOCKED';
      entry.errorMessage = blockedResult.error?.message;
      broadcastActivityEvent({ type: 'activity.done', entry: { ...entry } });
      return blockedResult;
    }

    // Fast pre-arbiter gate: NEVER perform host folder mounts, relay startups, or counter increments
    // while the human has explicitly locked the system, paused the session, or is in AWAITING_HUMAN
    // (except `human_takeover` wait-continuation during AWAITING_HUMAN).
    {
      const preSnap = arbiter.getSnapshot();
      const isContinuationWait = tool === 'human_takeover' && preSnap.state === 'AWAITING_HUMAN';
      if (
        !isContinuationWait &&
        (preSnap.state === 'PAUSED' ||
          preSnap.state === 'AWAITING_HUMAN' ||
          (preSnap.state === 'HUMAN_TAKEOVER' && preSnap.locked))
      ) {
        const blockedRes: ToolResponse<unknown> = {
          ok: false,
          epoch: preSnap.epoch,
          controlState: preSnap.state,
          error: {
            code: 'HUMAN_IN_CONTROL',
            message:
              preSnap.state === 'PAUSED'
                ? 'Session is paused by human'
                : 'Human has locked control of Hi0; agent tool calls are blocked until unlocked.',
          },
          disposition: { delivery: 'not_delivered', retry: 'safe' },
        };
        const blockedAt = Date.now();
        entry.status = 'blocked';
        entry.finishedAt = blockedAt;
        entry.elapsedMs = blockedAt - startedAt;
        entry.errorCode = 'HUMAN_IN_CONTROL';
        entry.errorMessage = blockedRes.error?.message;
        broadcastActivityEvent({
          type: 'activity.blocked',
          actionId,
          client,
          userId: osUser.id,
          userDisplayName: osUser.displayName,
          userColor: osUser.color,
          tool,
          summary,
          ...(summaryI18n ? { summaryI18n } : {}),
          errorCode: 'HUMAN_IN_CONTROL',
          at: blockedAt,
        });
        broadcastActivityEvent({ type: 'activity.done', entry: { ...entry } });
        return blockedRes;
      }
    }

    if (autoYieldOnAgentTask && !isBuiltinToolCall && !isNestedCodeMode) {
      clearExternalAgentIdleTimer();
      activeExternalAgentTools += 1;
      const curSnap = arbiter.getSnapshot();
      // Auto-yield into AGENT_CONTROL when an external Agent invokes a tool from the unlocked
      // Idle desktop state, then gracefully return to Idle once the tool sequence finishes.
      if (curSnap.state === 'HUMAN_TAKEOVER' && !curSnap.locked) {
        if (curSnap.controllerClientId) {
          lastHumanClientId = curSnap.controllerClientId;
        }
        arbiter.handback(curSnap.controllerClientId ?? lastHumanClientId, {
          clearClipboard: false,
          preserveEpochIfIdle: true,
        });
        broadcastControlEvent(makeStateEvent());
        if (shadow) {
          await shadow.ensureConnected().catch(() => null);
        }
      }
    }

    if (meta?.sessionId) {
      hostFsRelayRef?.touchSession(meta.sessionId);
    }

    let mountedWorkspaceInfo: {
      hostPath: string;
      containerPath: string;
      name: string;
      syncMode: 'fuse_mount' | 'deliver_mirror';
      note?: string;
    } | null = null;
    let result: ToolResponse<unknown> | undefined;
    let codeModeDeliveredCount = 0;
    try {
      if (!demoMode) {
        if (
          (tool === 'hi0_search' || tool === 'hi0_execute') &&
          typeof effectiveInput.workspacePath === 'string' &&
          effectiveInput.workspacePath.trim() &&
          hostFsRelayRef
        ) {
          const requestedWorkspacePath = effectiveInput.workspacePath.trim();
          let approval = findApprovedHostRoot(requestedWorkspacePath);
          if (!approval.approved) {
            if (approval.error) {
              const snap = arbiter.getSnapshot();
              return {
                ok: false,
                error: {
                  code: 'ACTION_BLOCKED',
                  message: `Cannot mount workspacePath "${requestedWorkspacePath}": ${approval.error}`,
                },
                epoch: intentEpoch,
                controlState: snap.state,
                disposition: { delivery: 'not_delivered', retry: 'safe' },
              };
            }
            // First-time access to a new host directory requires explicit human approval;
            // once approved, linkHostFolderAndSync persists it so future calls mount silently.
            const decision = await requestHostFolderLinkFromMcp({
              hostPath: requestedWorkspacePath,
              client,
              reason: `Access host workspace via ${tool}`,
            });
            if (!decision.approved) {
              const snap = arbiter.getSnapshot();
              return {
                ok: false,
                error: {
                  code: 'ACTION_BLOCKED',
                  message:
                    ('error' in decision && decision.error) ||
                    `Human approval required before mounting host folder "${requestedWorkspacePath}".`,
                },
                epoch: intentEpoch,
                controlState: snap.state,
                disposition: { delivery: 'not_delivered', retry: 'safe' },
              };
            }
            approval = findApprovedHostRoot(requestedWorkspacePath);
          }
          if (approval.approved) {
            const mounted = hostFsRelayRef.setSessionRoots(
              rootSessionKey,
              [{ path: approval.hostPath, readOnly: approval.readOnly }],
              {
                client,
                userId: osUser.id,
                source: 'http_header',
              },
            );
            if (mounted.length > 0) {
              sessionPrimaryRoot = mounted[0];
              if (!hostFsRelayRef.getStatus().running) {
                await hostFsRelayRef.ensureStarted().catch(() => false);
              }
              const fuseActive = hostFsRelayRef.getStatus().running;
              defaultSessionCwd = fuseActive ? mounted[0].containerPath : '/workspace/out';
              mountedWorkspaceInfo = {
                hostPath: mounted[0].hostPath,
                containerPath: mounted[0].containerPath,
                name: mounted[0].name,
                syncMode: fuseActive ? 'fuse_mount' : 'deliver_mirror',
                ...(!fuseActive
                  ? {
                      note: `Container FUSE is unavailable in this runtime; write files into /workspace/out/ and call hi0.deliver(path, title) — Hi0 automatically mirrors delivered files into ${mounted[0].hostPath} (and hi0.files.list/read/write works directly on ${mounted[0].containerPath}).`,
                    }
                  : {}),
              };
            }
          }
        }
        if (
          (tool === 'shell_exec' || tool === 'hi0_execute' || tool === 'workspace_files' || tool === 'app_launch') &&
          hostFsRelayRef &&
          hostFsRelayRef.getActiveRoots().length > 0 &&
          !hostFsRelayRef.getStatus().running
        ) {
          const needsHostFsSync =
            defaultSessionCwd.startsWith('/host') ||
            ((tool === 'shell_exec' || tool === 'hi0_execute') &&
              typeof effectiveInput.cwd === 'string' &&
              effectiveInput.cwd.trim().startsWith('/host')) ||
            (tool === 'shell_exec' &&
              typeof effectiveInput.command === 'string' &&
              effectiveInput.command.includes('/host/')) ||
            (tool === 'hi0_execute' &&
              typeof effectiveInput.code === 'string' &&
              effectiveInput.code.includes('/host/'));
          if (needsHostFsSync) {
            await hostFsRelayRef.ensureStarted().catch(() => false);
          } else {
            void hostFsRelayRef.ensureStarted().catch(() => false);
          }
        }
        if (
          (tool === 'shell_exec' || tool === 'hi0_execute') &&
          dockerRelayRef &&
          dockerRelayRef.isEnabled() &&
          !dockerRelayRef.getStatus().running
        ) {
          const cmdText =
            typeof effectiveInput.command === 'string'
              ? effectiveInput.command
              : typeof effectiveInput.code === 'string'
                ? effectiveInput.code
                : '';
          if (/\bdocker\b/i.test(cmdText)) {
            await dockerRelayRef.ensureStarted().catch(() => false);
          } else {
            void dockerRelayRef.ensureStarted().catch(() => false);
          }
        }
      }

      if (tool === 'hi0_search') {
        const appListRes = await mcpRuntime.executeTool('app_list', {}, {
          userId: osUser.id,
          sessionId: meta?.sessionId,
        });
        if (!appListRes.ok && appListRes.error?.code === 'HUMAN_IN_CONTROL') {
          result = appListRes;
        } else {
          const query = typeof effectiveInput.query === 'string' ? effectiveInput.query.trim() : '';
          const includeSdk = effectiveInput.includeSdk !== false;
          const recipes = searchCodeModeRecipes(query);
          const appListData =
            appListRes.data && typeof appListRes.data === 'object' && !Array.isArray(appListRes.data)
              ? (appListRes.data as Record<string, unknown>)
              : {};
          // Compact verbose app metadata (~8KB -> ~1.2KB) so external LLMs reason faster on Turn 1.
          // Normalize built-in app titles to English so bilingual models never drift into Chinese
          // on English prompts after reading `hi0_search` results.
          const MCP_APP_ENGLISH_TITLES: Record<string, string> = {
            chromium: 'Chromium',
            nautilus: 'Files',
            foot: 'Terminal',
            canvas: 'Canvas',
            eog: 'Image Viewer',
            'gnome-text-editor': 'Text Editor',
            papers: 'Document Viewer',
            'file-roller': 'Archive Manager',
            siyuan: 'SiYuan Notes',
          };
          const rawApps = Array.isArray(appListData.apps) ? appListData.apps : [];
          const compactApps = rawApps
            .map((item) => {
              if (!item || typeof item !== 'object') return null;
              const obj = item as Record<string, unknown>;
              const id = typeof obj.id === 'string' ? obj.id : '';
              if (!id) return null;
              const rawTitle = typeof obj.title === 'string' && obj.title !== id ? obj.title : undefined;
              const title =
                MCP_APP_ENGLISH_TITLES[id] ??
                (rawTitle && !/[\u4e00-\u9fff]/.test(rawTitle) ? rawTitle : undefined);
              const running = obj.running === true ? true : undefined;
              return { id, ...(title ? { title } : {}), ...(running ? { running } : {}) };
            })
            .filter(Boolean);
          const recentDeliverables = listOutputsWithOwners(currentSpaceState.spaceDir || options.workspaceDir)
            .slice(0, 6)
            .map((o) => ({ path: o.path, title: o.title || o.name }));
          const snap = arbiter.getSnapshot();
          result = {
            ok: true,
            epoch: snap.epoch,
            controlState: snap.state,
            data: {
              ...appListData,
              apps: compactApps,
              vmReady: appListRes.ok,
              ...(!appListRes.ok && appListRes.error?.message ? { vmNote: appListRes.error.message } : {}),
              mode: 'code_mode',
              query: query || null,
              defaultCwd: defaultSessionCwd,
              ...(mountedWorkspaceInfo ? { mountedWorkspace: mountedWorkspaceInfo } : {}),
              recipes: recipes.map((r) => ({
                id: r.id,
                title: r.title,
                language: r.language,
                summary: r.summary,
                example: r.example,
              })),
              ...(includeSdk ? { sdkReference: HI0_SDK_QUICK_REFERENCE } : {}),
              ...(recentDeliverables.length > 0 ? { recentDeliverables } : {}),
              ...(traceRecorderRef?.isEnabled()
                ? { recentSessions: traceRecorderRef.listRecentSessions(5) }
                : {}),
            },
            disposition: { delivery: 'confirmed', retry: 'safe' },
          };
        }
      } else if (tool === 'hi0_screenshot') {
        const mappedInput: Record<string, unknown> = {
          scope: effectiveInput.target === 'window' ? 'window' : 'desktop',
          ...(typeof effectiveInput.app === 'string' && effectiveInput.app.trim()
            ? { app: effectiveInput.app.trim() }
            : {}),
          ...(Array.isArray(effectiveInput.region) ? { region: effectiveInput.region } : {}),
        };
        result = await mcpRuntime.executeTool('ui_screenshot', mappedInput, {
          userId: osUser.id,
          sessionId: meta?.sessionId,
        });
      } else if (tool === 'hi0_execute') {
        const blocked = arbiter.guardMcpTool('hi0_execute');
        if (blocked) {
          result = blocked;
        } else {
          const code = typeof effectiveInput.code === 'string' ? effectiveInput.code : '';
          const language: 'python' | 'javascript' =
            typeof effectiveInput.language === 'string' &&
            effectiveInput.language.trim().toLowerCase() === 'javascript'
              ? 'javascript'
              : 'python';
          const execCwd =
            typeof effectiveInput.cwd === 'string' && effectiveInput.cwd.trim()
              ? effectiveInput.cwd.trim()
              : defaultSessionCwd;
          const timeoutMs =
            typeof effectiveInput.timeoutMs === 'number' && Number.isFinite(effectiveInput.timeoutMs)
              ? effectiveInput.timeoutMs
              : 60_000;
          const buildSpawnSpec =
            options.codeModeSpawnSpec ??
            (options.vm?.buildCodeModeSpawnSpec
              ? (runnerPyCode: string, cwd: string) =>
                  options.vm!.buildCodeModeSpawnSpec!(runnerPyCode, cwd)
              : null);

          if (!code.trim()) {
            const snap = arbiter.getSnapshot();
            result = {
              ok: false,
              epoch: snap.epoch,
              controlState: snap.state,
              error: { code: 'ACTION_BLOCKED', message: 'hi0_execute requires non-empty `code`.' },
              disposition: { delivery: 'not_delivered', retry: 'safe' },
            };
          } else if (!buildSpawnSpec) {
            const snap = arbiter.getSnapshot();
            result = {
              ok: false,
              epoch: snap.epoch,
              controlState: snap.state,
              error: {
                code: 'INTERNAL_ERROR',
                message: 'Hi0 container runtime is not ready for Code Mode execution.',
              },
              disposition: { delivery: 'not_delivered', retry: 'safe' },
            };
          } else {
            const abortCtrl = new AbortController();
            activeCodeModeAborts.add(abortCtrl);
            try {
              const wsRootLive = currentSpaceState.spaceDir || options.workspaceDir;
              const execRes = await executeCodeModeScript({
                language,
                code,
                cwd: execCwd,
                timeoutMs,
                buildSpawnSpec,
                signal: abortCtrl.signal,
                onOutputChunk: appendOutput,
                onRpcCall: async (rpcReq) => {
                  if (rpcReq.method === '__hi0_phase__') {
                    const phaseTitle =
                      typeof rpcReq.params?.title === 'string' ? rpcReq.params.title.trim() : '';
                    if (!phaseTitle) {
                      return { id: rpcReq.id, ok: false, error: { code: 'ACTION_BLOCKED', message: 'Phase title is required' } };
                    }
                    const nextHierarchy = traceRecorderRef?.declareLivePhase(phaseTitle, {
                      sessionId: meta?.sessionId,
                      client,
                      userId: osUser.id,
                      userDisplayName: osUser.displayName,
                      userColor: osUser.color,
                      workspaceName: sessionWorkspaceName,
                    });
                    entry.phaseTitle = phaseTitle;
                    if (nextHierarchy) {
                      broadcastActivityEvent({
                        type: 'activity.start',
                        entry: { ...entry },
                        liveHierarchy: nextHierarchy,
                      });
                    }
                    return { id: rpcReq.id, ok: true, data: { title: phaseTitle } };
                  }

                  if (rpcReq.method === '__hi0_deliver__') {
                    const rawPath = typeof rpcReq.params?.path === 'string' ? rpcReq.params.path.trim() : '';
                    const rawTitle = typeof rpcReq.params?.title === 'string' ? rpcReq.params.title.trim() : '';
                    if (!rawPath) {
                      return {
                        id: rpcReq.id,
                        ok: false,
                        error: { code: 'ACTION_BLOCKED', message: 'Deliverable path is required' },
                      };
                    }
                    const normalizedPath = rawPath.startsWith('/')
                      ? rawPath
                      : posix.join(execCwd || '/workspace', rawPath);
                    const declared = declaredOutputs.declareOutputs(
                      [{ path: normalizedPath, title: rawTitle }],
                      {
                        owner: {
                          userId: osUser.id,
                          displayName: osUser.displayName,
                          color: osUser.color,
                        },
                        sessionId: entry.traceId,
                        turnId: entry.turnId,
                        wsRoot: wsRootLive,
                        extraRoots: getEffectiveSpaceRoots(),
                      },
                    );
                    if (declared.length === 0) {
                      return {
                        id: rpcReq.id,
                        ok: false,
                        error: {
                          code: 'ACTION_BLOCKED',
                          message: `Deliverable file not found or outside Hi0 workspace: ${rawPath}`,
                        },
                      };
                    }
                    codeModeDeliveredCount += declared.length;
                    // Dual-guarantee host workspace sync: if this session bound a writable host workspace
                    // folder and the deliverable was saved in /workspace (e.g. fallback), also mirror a
                    // copy directly into the user's host project folder so it's never empty.
                    let hostCopyPath: string | undefined;
                    if (
                      sessionPrimaryRoot?.hostPath &&
                      !sessionPrimaryRoot.readOnly &&
                      wsRootLive
                    ) {
                      try {
                        const resolvedSrc = resolveSafeSpacePath(
                          wsRootLive,
                          declared[0].path,
                          getEffectiveSpaceRoots(),
                        );
                        if (
                          resolvedSrc &&
                          existsSync(resolvedSrc) &&
                          statSync(resolvedSrc).isFile()
                        ) {
                          const normHostRoot = resolve(sessionPrimaryRoot.hostPath);
                          const normSrc = resolve(resolvedSrc);
                          const alreadyInHost =
                            normSrc === normHostRoot || normSrc.startsWith(`${normHostRoot}/`) || normSrc.startsWith(`${normHostRoot}\\`);
                          if (!alreadyInHost && existsSync(normHostRoot) && statSync(normHostRoot).isDirectory()) {
                            const dest = join(normHostRoot, basename(normSrc));
                            // Never follow a symlink planted at the destination host path
                            let destIsSymlink = false;
                            try {
                              destIsSymlink = lstatSync(dest).isSymbolicLink();
                            } catch {
                              destIsSymlink = false;
                            }
                            if (!destIsSymlink) {
                              copyFileSync(normSrc, dest);
                              hostCopyPath = dest;
                            }
                          }
                        }
                      } catch {
                        // Non-fatal fallback copy
                      }
                    }
                    return {
                      id: rpcReq.id,
                      ok: true,
                      data: {
                        path: declared[0].path,
                        title: declared[0].title,
                        ...(hostCopyPath ? { hostCopyPath } : {}),
                      },
                    };
                  }

                  if (!isAllowedCodeModeRpcMethod(rpcReq.method)) {
                    return {
                      id: rpcReq.id,
                      ok: false,
                      error: { code: 'ACTION_BLOCKED', message: `Unsupported RPC method: ${rpcReq.method}` },
                    };
                  }

                  const subRes = await runMcpTool(
                    rpcReq.method as McpToolName,
                    rpcReq.params && typeof rpcReq.params === 'object' ? rpcReq.params : {},
                    {
                      client,
                      userId: osUser.id,
                      token: meta?.token,
                      sessionId: meta?.sessionId,
                      turnId: meta?.turnId,
                      turnTitle: meta?.turnTitle,
                      nestedCodeMode: true,
                      trustedInternalAdmin: Boolean(meta?.trustedInternalAdmin && osUser.id === 'admin'),
                    },
                  );
                  if (subRes.ok) {
                    return { id: rpcReq.id, ok: true, data: subRes.data ?? { ok: true } };
                  }
                  return {
                    id: rpcReq.id,
                    ok: false,
                    error: {
                      code: subRes.error?.code ?? 'INTERNAL_ERROR',
                      message: subRes.error?.message ?? 'RPC call failed',
                    },
                  };
                },
              });

              let screenshotPayload: Record<string, unknown> = {};
              if (
                execRes.ok &&
                effectiveInput.includeScreenshot === true &&
                (osUser.permissions.desktopControl || osUser.trustLevel === 'readonly')
              ) {
                const shotRes = await mcpRuntime
                  .executeTool('ui_screenshot', { scope: 'desktop' }, {
                    userId: osUser.id,
                    sessionId: meta?.sessionId,
                  })
                  .catch(() => null);
                const shotData =
                  shotRes?.ok && shotRes.data && typeof shotRes.data === 'object'
                    ? (shotRes.data as Record<string, unknown>)
                    : null;
                if (shotData && typeof shotData.dataBase64 === 'string') {
                  screenshotPayload = {
                    screenshotBase64: shotData.dataBase64,
                    screenshotMimeType:
                      typeof shotData.mimeType === 'string' ? shotData.mimeType : 'image/png',
                    ...(typeof shotData.width === 'number' ? { screenshotWidth: shotData.width } : {}),
                    ...(typeof shotData.height === 'number' ? { screenshotHeight: shotData.height } : {}),
                  };
                }
              }

              const snap = arbiter.getSnapshot();
              const mapErrCode = (raw?: string): ErrorCode => {
                if (raw === 'TIMEOUT' || raw === 'HUMAN_IN_CONTROL' || raw === 'ACTION_BLOCKED') {
                  return raw;
                }
                return 'INTERNAL_ERROR';
              };

              result = {
                ok: execRes.ok,
                epoch: snap.epoch,
                controlState: snap.state,
                data: {
                  language,
                  exitCode: execRes.exitCode,
                  timedOut: execRes.timedOut,
                  aborted: execRes.aborted,
                  ...(execRes.result !== undefined ? { result: execRes.result } : {}),
                  stdoutTail: redactSecretText(execRes.stdoutTail),
                  stderrTail: redactSecretText(execRes.stderrTail),
                  elapsedMs: execRes.elapsedMs,
                  rpcCount: execRes.rpcCount,
                  deliveredOutputs: execRes.deliveredOutputs,
                  ...screenshotPayload,
                },
                ...(execRes.ok
                  ? {}
                  : {
                      error: {
                        code: mapErrCode(execRes.error?.code),
                        message: execRes.error?.message ?? 'Code Mode execution failed',
                      },
                    }),
                disposition: {
                  delivery: execRes.ok ? 'confirmed' : 'dispatched',
                  retry: 'safe',
                },
              };
            } finally {
              activeCodeModeAborts.delete(abortCtrl);
            }
          }
        }
      } else {
        result = await mcpRuntime.executeTool(tool, effectiveInput, {
          userId: osUser.id,
          sessionId: meta?.sessionId,
          onShellChunk: appendOutput,
          ...(fgShellController ? { shellSignal: fgShellController.signal } : {}),
          onShellBackgroundStart: (info) => {
            shellRuns.startRun(
              {
                runId: info.jobId,
                actionId,
                jobId: info.jobId,
                client,
                userId: osUser.id,
                userDisplayName: osUser.displayName,
                userColor: osUser.color,
                command: info.command,
                cwd: info.cwd,
                background: true,
                logPath: info.logPath,
              },
              info.controller,
            );
          },
          onShellBackgroundChunk: (jobId, stream, chunk) => {
            shellRuns.appendChunk(jobId, stream, chunk);
          },
          onShellBackgroundDone: (jobId, info) => {
            shellRuns.finishRun(jobId, info);
          },
          onHighlight: (rect) => {
            const hl = { ...rect, space: 'viewport_logical' as const };
            entry.highlight = hl;
            seq += 1;
            broadcastControlEvent({
              type: 'action.intent',
              seq,
              epoch: arbiter.getSnapshot().epoch,
              actionId,
              tier,
              tool,
              summary,
              ...(summaryI18n ? { summaryI18n } : {}),
              highlight: hl,
            });
            broadcastActivityEvent({
              type: 'activity.highlight',
              actionId,
              userId: osUser.id,
              userDisplayName: osUser.displayName,
              userColor: osUser.color,
              tier,
              tool,
              summary,
              ...(summaryI18n ? { summaryI18n } : {}),
              highlight: hl,
            });
          },
        });
      }
    } finally {
      if (autoYieldOnAgentTask && !isBuiltinToolCall && !isNestedCodeMode) {
        activeExternalAgentTools = Math.max(0, activeExternalAgentTools - 1);
        const demoDirectorActive = demoDirector?.getSnapshot().status === 'running';
        if (
          activeExternalAgentTools === 0 &&
          !builtinAgentHoldingControl &&
          !demoDirectorActive &&
          arbiter.getSnapshot().state === 'AGENT_CONTROL'
        ) {
          const hasUnfinishedPlan = Boolean(
            traceRecorderRef
              ?.getLiveHierarchies()
              .some(
                (h) =>
                  h.turnStatus === 'running' &&
                  h.plan &&
                  h.plan.steps.some((s) => s.status === 'active' || s.status === 'pending'),
              ),
          );
          const deliveredOutputsCount =
            codeModeDeliveredCount +
            (Array.isArray(workDeclaration?.outputs) ? workDeclaration.outputs.length : 0);
          const defaultDelayMs = computeExternalAgentIdleYieldMs({
            tool,
            demoMode,
            hasUnfinishedPlan,
            deliveredOutputsCount,
            callSucceeded: Boolean(result?.ok),
          });
          const idleDelayMs =
            configuredExternalAgentIdleYieldMs !== undefined
              ? Boolean(result?.ok) && deliveredOutputsCount > 0 && !hasUnfinishedPlan
                ? Math.min(configuredExternalAgentIdleYieldMs, 15_000)
                : configuredExternalAgentIdleYieldMs
              : defaultDelayMs;
          scheduleExternalAgentIdleYield(idleDelayMs);
        }
      }
    }

    if (flushTimer) {
      clearTimeout(flushTimer);
      flushChunks();
    }

    const resAt = Date.now();
    result = behaviorGovernor.afterCall(behaviorCtx, tool, effectiveInput, result, {
      reqAt: startedAt,
      resAt,
    });

    const elapsedMs = resAt - startedAt;
    const wsRoot = currentSpaceState.spaceDir || options.workspaceDir;
    const workspaceDiff = wsBefore
      ? diffWorkspaceTree(wsBefore, snapshotWorkspaceTree(wsRoot))
      : [];

    entry.finishedAt = Date.now();
    entry.elapsedMs = elapsedMs;
    const ownerInfo: OutputOwnerInfo = {
      userId: osUser.id,
      displayName: osUser.displayName,
      color: osUser.color,
    };
    if (result.ok) {
      entry.status = 'ok';
      if (result.data && typeof result.data === 'object') {
        const rd = result.data as Record<string, unknown>;
        if (typeof rd.savedPath === 'string' && rd.savedPath) {
          entry.savedPath = rd.savedPath;
          outputOwners.set(rd.savedPath, ownerInfo);
        }
        if (typeof rd.strokeCount === 'number') {
          entry.strokeCount = rd.strokeCount;
        }
      }
      if (tool === 'hi0_execute' && result.data && typeof result.data === 'object') {
        const cm = result.data as {
          exitCode?: unknown;
          stdoutTail?: unknown;
          stderrTail?: unknown;
          rpcCount?: unknown;
          deliveredOutputs?: unknown;
        };
        if (typeof cm.exitCode === 'number') {
          entry.exitCode = cm.exitCode;
        }
        if (typeof cm.rpcCount === 'number') {
          entry.rpcCount = cm.rpcCount;
        }
        if (Array.isArray(cm.deliveredOutputs) && cm.deliveredOutputs.length > 0) {
          const validDeliverables = cm.deliveredOutputs
            .filter(
              (d): d is { path: string; title: string } =>
                Boolean(d) &&
                typeof d === 'object' &&
                typeof (d as { path?: unknown }).path === 'string',
            )
            .map((d) => ({
              path: d.path,
              title: typeof d.title === 'string' ? d.title : '',
            }));
          if (validDeliverables.length > 0) {
            entry.deliveredOutputs = validDeliverables;
          }
        }
        const combined = [
          typeof cm.stdoutTail === 'string' ? cm.stdoutTail : '',
          typeof cm.stderrTail === 'string' ? cm.stderrTail : '',
        ]
          .filter(Boolean)
          .join('\n');
        if (!entry.outputTail && combined) {
          entry.outputTail = redactSecretText(combined).slice(-MAX_OUTPUT_TAIL_CHARS);
        }
        const rawResPreview = formatToolResultPreview(tool, result.data);
        if (rawResPreview) {
          entry.resultPreview = redactSecretText(rawResPreview);
        }
      } else if (tool === 'shell_exec' && result.data && typeof result.data === 'object') {
        const sh = result.data as { exitCode?: unknown; stdout?: unknown; stderr?: unknown };
        if (typeof sh.exitCode === 'number') {
          entry.exitCode = sh.exitCode;
          if (sh.exitCode !== 0) entry.status = 'error';
        }
        const combined = [
          typeof sh.stdout === 'string' ? sh.stdout : '',
          typeof sh.stderr === 'string' ? sh.stderr : '',
        ]
          .filter(Boolean)
          .join('\n');
        if (!entry.outputTail && combined) {
          entry.outputTail = redactSecretText(combined).slice(-MAX_OUTPUT_TAIL_CHARS);
        }
        if (fgShellRunId) {
          const exitCode = typeof sh.exitCode === 'number' ? sh.exitCode : 0;
          const status = fgShellController?.signal.aborted
            ? 'cancelled'
            : exitCode === 0
              ? 'completed'
              : 'failed';
          shellRuns.finishRun(fgShellRunId, {
            status,
            exitCode,
            ...(combined ? { outputFallback: combined } : {}),
          });
        }
      } else if (result.data !== undefined) {
        const rawResPreview = formatToolResultPreview(tool, result.data);
        if (rawResPreview) {
          entry.resultPreview = redactSecretText(rawResPreview);
        }
      }
    } else {
      entry.errorCode = result.error?.code;
      entry.errorMessage = result.error?.message;
      entry.status = result.error?.code === 'HUMAN_IN_CONTROL' ? 'blocked' : 'error';
      if (tool === 'hi0_execute' && result.data && typeof result.data === 'object') {
        const cm = result.data as {
          exitCode?: unknown;
          stdoutTail?: unknown;
          stderrTail?: unknown;
          rpcCount?: unknown;
        };
        if (typeof cm.exitCode === 'number') {
          entry.exitCode = cm.exitCode;
        }
        if (typeof cm.rpcCount === 'number') {
          entry.rpcCount = cm.rpcCount;
        }
        const combined = [
          typeof cm.stdoutTail === 'string' ? cm.stdoutTail : '',
          typeof cm.stderrTail === 'string' ? cm.stderrTail : '',
        ]
          .filter(Boolean)
          .join('\n');
        if (!entry.outputTail && combined) {
          entry.outputTail = redactSecretText(combined).slice(-MAX_OUTPUT_TAIL_CHARS);
        }
      }
      if (fgShellRunId) {
        shellRuns.finishRun(fgShellRunId, {
          status: fgShellController?.signal.aborted ? 'cancelled' : 'failed',
          exitCode: fgShellController?.signal.aborted ? 130 : 1,
          ...(result.error?.message ? { outputFallback: result.error.message } : {}),
        });
      }
    }
    if (workspaceDiff.length > 0) {
      entry.workspaceDiff = workspaceDiff;
      for (const p of workspaceDiff) {
        outputOwners.set(p, ownerInfo);
      }
    }

    seq += 1;
    broadcastControlEvent({
      type: 'action.result',
      seq,
      epoch: result.epoch,
      actionId,
      ok: result.ok,
      elapsedMs,
      disposition: result.disposition,
      ...(result.error ? { errorCode: result.error.code } : {}),
      ...(workspaceDiff.length > 0 ? { workspaceDiff } : {}),
    });

    if (result.error?.code === 'HUMAN_IN_CONTROL') {
      broadcastActivityEvent({
        type: 'activity.blocked',
        actionId,
        client,
        userId: osUser.id,
        userDisplayName: osUser.displayName,
        userColor: osUser.color,
        tool,
        summary,
        ...(summaryI18n ? { summaryI18n } : {}),
        errorCode: 'HUMAN_IN_CONTROL',
        at: Date.now(),
      });
    }

    const recordedMeta = traceRecorderRef?.recordCompletedActivity(entry, {
      input: effectiveInput,
      sessionId: meta?.sessionId,
      turnId: meta?.turnId,
      turnTitle: meta?.turnTitle,
      workspaceName: sessionWorkspaceName,
      resultTitle: result.delta?.titleChanged,
      resultUrl: result.delta?.urlChanged,
      scorecard: behaviorGovernor.getScorecard(behaviorCtx.sessionKey),
    });
    if (recordedMeta) {
      if (recordedMeta.sessionId) entry.sessionId = recordedMeta.sessionId;
      entry.traceId = recordedMeta.traceId;
      entry.traceTitle = recordedMeta.traceTitle;
      entry.turnId = recordedMeta.turnId;
      entry.turnTitle = recordedMeta.turnTitle;
      entry.traceSource = recordedMeta.traceSource;
      if (recordedMeta.phaseId) entry.phaseId = recordedMeta.phaseId;
      if (recordedMeta.phaseKind) entry.phaseKind = recordedMeta.phaseKind;
      if (recordedMeta.phaseTitle) entry.phaseTitle = recordedMeta.phaseTitle;
      if (typeof recordedMeta.phaseStepCount === 'number') {
        entry.phaseStepCount = recordedMeta.phaseStepCount;
      }
      if (typeof recordedMeta.phaseElapsedMs === 'number') {
        entry.phaseElapsedMs = recordedMeta.phaseElapsedMs;
      }
      if (typeof recordedMeta.planStepIndex === 'number') {
        entry.planStepIndex = recordedMeta.planStepIndex;
      }
      if (typeof recordedMeta.planTotalSteps === 'number') {
        entry.planTotalSteps = recordedMeta.planTotalSteps;
      }
    }

    // Strategy A: publish ONLY deliverables explicitly declared via `declare.outputs`
    const declaredDeliverables =
      workDeclaration?.outputs && workDeclaration.outputs.length > 0 && result.ok
        ? declaredOutputs.declareOutputs(workDeclaration.outputs, {
            owner: { userId: osUser.id, displayName: osUser.displayName, color: osUser.color },
            sessionId: recordedMeta?.traceId ?? entry.traceId,
            turnId: recordedMeta?.turnId ?? entry.turnId,
            wsRoot,
            extraRoots: getEffectiveSpaceRoots(),
          })
        : [];

    // Attach confirmed traceSession, declaredOutputs, app_list recentSessions, and one-time declaration reminder
    if (
      result.ok &&
      result.data &&
      typeof result.data === 'object' &&
      !Array.isArray(result.data) &&
      (traceRecorderRef?.isEnabled() || declaredDeliverables.length > 0)
    ) {
      const extras: Record<string, unknown> = {};
      if (declaredDeliverables.length > 0) {
        extras.declaredOutputs = declaredDeliverables.map((d) => ({
          path: d.path,
          title: d.title,
        }));
      }
      if (traceRecorderRef?.isEnabled()) {
        if (recordedMeta && (workDeclaration || tool === 'app_list')) {
          extras.traceSession = {
            sessionId: recordedMeta.traceId,
            sessionTitle: recordedMeta.traceTitle,
            turnId: recordedMeta.turnId,
            turnTitle: recordedMeta.turnTitle,
            source: recordedMeta.traceSource,
            ...(recordedMeta.phaseId ? { phaseId: recordedMeta.phaseId } : {}),
            ...(recordedMeta.phaseTitle ? { phaseTitle: recordedMeta.phaseTitle } : {}),
            ...(typeof recordedMeta.planStepIndex === 'number'
              ? { planStepIndex: recordedMeta.planStepIndex, planTotalSteps: recordedMeta.planTotalSteps }
              : {}),
          };
        }
        if (tool === 'app_list') {
          extras.recentSessions = traceRecorderRef.listRecentSessions(5);
        }
        if (
          enableShaping &&
          !workDeclaration &&
          traceRecorderRef.consumeDeclarationReminder({
            sessionId: meta?.sessionId,
            client,
            userId: osUser.id,
          })
        ) {
          extras._hi0TraceHint =
            'No active Hi0 Session/Turn declared yet. Include declare={"action":"new_session","sessionTitle":"<topic in user language>","turnTitle":"<user goal>","plan":["<step 1>",...]} (or "new_turn"/"continue_turn" with sessionId from app_list recentSessions) once on your next call so Hi0 shows clear session/turn titles.';
        }
      }
      if (Object.keys(extras).length > 0) {
        result = {
          ...result,
          data: {
            ...(result.data as Record<string, unknown>),
            ...extras,
          },
        };
      }
    }

    broadcastActivityEvent({
      type: 'activity.done',
      entry: { ...entry },
      ...(recordedMeta?.liveHierarchy ? { liveHierarchy: recordedMeta.liveHierarchy } : {}),
      ...(declaredDeliverables.length > 0 || codeModeDeliveredCount > 0 || workspaceDiff.length > 0
        ? { recentOutputs: listOutputsWithOwners(wsRoot) }
        : {}),
    });

    return result;
  }

  const agentStore = agentDir
    ? new AgentSpaceStore(agentDir, {
        ...(currentSpaceState.initialized && currentSpaceState.spaceDir
          ? { spaceDir: currentSpaceState.spaceDir }
          : {}),
      })
    : null;
  const oauthManager = agentStore ? new ProviderOAuthManager(agentStore) : null;

  async function requestHumanHandoff(params: HumanHandoffParams): Promise<void> {
    const targetApp = params.app?.trim() || 'chromium';
    const kind = inferTakeoverKind(params.reason);

    if (shadow) {
      if (!shadow.isConnected()) {
        await shadow.ensureConnected(1500).catch(() => null);
      }
      if (shadow.isConnected()) {
        await shadow.windowAction({ app: targetApp }, 'focus').catch(() => null);
      }
      shadow.disconnect();
    }

    const snap = arbiter.getSnapshot();
    if (snap.state === 'HUMAN_TAKEOVER') {
      arbiter.handback(snap.controllerClientId ?? lastHumanClientId, {
        clearClipboard: false,
      });
    }
    if (arbiter.getSnapshot().state === 'AGENT_CONTROL') {
      arbiter.requestHumanTakeover({
        windowId: targetApp,
        kind,
        reason: params.reason,
      });
    }

    seq += 1;
    broadcastControlEvent({
      type: 'takeover.requested',
      seq,
      epoch: arbiter.getSnapshot().epoch,
      windowId: targetApp,
      kind,
      reason: params.reason,
    });
    broadcastControlEvent(makeStateEvent());
  }

  let liveWindows: DesktopWindowSummary[] = [];

  async function inspectSystem(): Promise<Record<string, unknown>> {
    const vmStatus = options.vm ? await options.vm.status().catch(() => null) : null;
    const guestTelemetry = options.vm?.getGuestSystemStatus
      ? await options.vm.getGuestSystemStatus().catch(() => null)
      : null;
    return {
      ok: true,
      controlState: arbiter.getSnapshot().state,
      vmRunning: vmStatus?.vmRunning ?? false,
      waylandReady: vmStatus?.waylandReady ?? false,
      firewallActive: vmStatus?.firewallActive ?? false,
      workspaceDir: vmStatus?.workspaceDir ?? options.workspaceDir ?? '',
      windowCount: liveWindows.length,
      windows: liveWindows.map((w) => ({
        key: w.key,
        appId: w.appId,
        title: w.title,
        focused: w.focused,
        minimized: w.minimized,
        maximized: w.maximized,
        fullscreen: w.fullscreen,
      })),
      ...(guestTelemetry ?? {}),
    };
  }

  async function accessClipboard(params: {
    action: 'read' | 'write';
    text?: string;
  }): Promise<{ ok: boolean; text?: string; error?: string }> {
    if (!options.vm) {
      return { ok: false, error: 'VM driver not configured' };
    }
    if (params.action === 'write') {
      if (!options.vm.setGuestClipboard) {
        return { ok: false, error: 'Clipboard write not supported' };
      }
      const text = params.text ?? '';
      await options.vm.setGuestClipboard(text);
      return { ok: true, text };
    }
    if (!options.vm.getGuestClipboard) {
      return { ok: false, error: 'Clipboard read not supported' };
    }
    const text = await options.vm.getGuestClipboard();
    return { ok: true, text };
  }

  async function manageWindow(params: {
    action: 'list' | 'focus' | 'snap' | 'maximize' | 'unmaximize' | 'fullscreen' | 'minimize' | 'pin' | 'close';
    target?: string;
    side?: 'left' | 'right' | 'center';
  }): Promise<Record<string, unknown>> {
    if (params.action === 'list') {
      return { ok: true, windows: liveWindows };
    }
    broadcastAgentEvent({
      type: 'agent.window_action',
      action: {
        action: params.action,
        ...(params.target ? { target: params.target } : {}),
        ...(params.side ? { side: params.side } : {}),
      },
    });
    return {
      ok: true,
      dispatched: true,
      action: params.action,
      target: params.target ?? null,
      side: params.side ?? null,
      windows: liveWindows,
    };
  }

  function createAgentRunner(): Hi0AgentRunner | null {
    if (!agentStore) return null;
    const enginePref = (process.env.HI0_AGENT_ENGINE ?? '').trim().toLowerCase();
    const fxAcp =
      enginePref === 'libfx'
        ? undefined
        : options.vm
          ? {
              mode: 'container' as const,
              vmName: options.vm.vmName ?? 'hi0-space',
              cwd: '/workspace',
              ...(options.vm.buildAgentBridgeSpawnSpec
                ? {
                    containerExecSpec: (cwd: string) => options.vm!.buildAgentBridgeSpawnSpec!(cwd),
                  }
                : {}),
              isContainerReady: async () => {
                if (!options.vm) return false;
                if (typeof options.vm.isVmRunning === 'function') {
                  return await options.vm.isVmRunning();
                }
                const st = await options.vm.status();
                return Boolean(st.vmRunning);
              },
              onDiagnostic: (line: string) => {
                if (process.env.HI0_DEBUG_AGENT) {
                  console.error(`[hi0-fx-acp] ${line}`);
                }
              },
            }
          : enginePref === 'fx-acp-local'
            ? {
                mode: 'local' as const,
                cwd: agentStore.spaceDir,
              }
            : undefined;

    return new Hi0AgentRunner({
      store: agentStore,
      toolDefinitions: MCP_TOOL_DEFINITIONS,
      executeTool: (tool, input) =>
        runMcpTool(tool, input, {
          client: 'hi0-builtin',
          sessionId: activeBuiltinTurn?.sessionId ?? 'hi0-builtin',
          turnId: activeBuiltinTurn?.turnId,
          turnTitle: activeBuiltinTurn?.turnTitle,
          trustedInternalAdmin: true,
        }),
      getControlState: () => arbiter.getSnapshot().state,
      ...(fxAcp ? { fxAcp, defaultApprovalPolicyMode: 'full-access' as const } : {}),
      acquireControl: async () => {
        clearExternalAgentIdleTimer();
        const snap = arbiter.getSnapshot();
        // Respect explicit human lock or pause — never steal control while human locked the system
        if (snap.state === 'PAUSED' || (snap.state === 'HUMAN_TAKEOVER' && snap.locked)) {
          throw new Error('Human has locked Hi0 control; unlock before agent can take control.');
        }
        builtinAgentHoldingControl = true;
        if (snap.state === 'HUMAN_TAKEOVER' || snap.state === 'AWAITING_HUMAN') {
          if (snap.controllerClientId) {
            lastHumanClientId = snap.controllerClientId;
          }
          arbiter.handback(snap.controllerClientId ?? lastHumanClientId, {
            clearClipboard: false,
          });
          broadcastControlEvent(makeStateEvent());
        }
        if (shadow) {
          await shadow.ensureConnected().catch(() => null);
        }
      },
      releaseControl: () => {
        builtinAgentHoldingControl = false;
        shadow?.disconnect();
        if (arbiter.getSnapshot().state === 'AGENT_CONTROL') {
          arbiter.takeover(lastHumanClientId, {
            locked: !autoYieldOnAgentTask,
            idleYield: autoYieldOnAgentTask,
          });
          broadcastControlEvent(makeStateEvent());
        }
      },
      requestHumanHandoff,
      inspectSystem,
      accessClipboard,
      manageWindow,
      onEvent: broadcastAgentEvent,
    });
  }

  const agentRunner = createAgentRunner();
  let actualPort: number | null = null;

  const devPortProxy =
    options.devPortProxy ??
    new DevPortProxyManager({
      getLauncherPort: () =>
        typeof options.vm?.launcherPort === 'number' && options.vm.launcherPort > 0
          ? options.vm.launcherPort
          : null,
      getHubPort: () => actualPort ?? port,
      configFilePath: options.baseDataDir
        ? resolveDevPortsConfigPath(options.baseDataDir)
        : undefined,
    });
  devPortProxyRef = devPortProxy;

  const hostFsRelay =
    options.hostFsRelay ??
    new HostFsRelayManager({
      mountpoint: '/host',
      buildRelaySpawnSpec: () => options.vm?.buildHostFsRelaySpawnSpec?.() ?? null,
      log: (msg) => console.log(msg),
    });
  hostFsRelayRef = hostFsRelay;

  const dockerRelay =
    options.dockerRelay ??
    new HostDockerRelayManager({
      configFilePath: resolveDockerRelayConfigPath(
        options.baseDataDir ?? getDefaultBaseDataDir(),
      ),
      getPathMapping: () => ({
        workspaceDir: currentSpaceState.spaceDir || options.workspaceDir || '',
        linkedFolders: currentSpaceState.linkedFolders,
        harnessRoots: hostFsRelay.getActiveRoots(),
      }),
      buildRelaySpawnSpec: () => options.vm?.buildDockerRelaySpawnSpec?.() ?? null,
    });
  dockerRelayRef = dockerRelay;

  // Pure in-memory 4-tier live execution stream (zero disk trace persistence or JPEG frame capture)
  const traceRecorder =
    options.traceRecorder ??
    new VisualTraceRecorder({
      getTracesDir: () => null,
      captureFrame: () => null,
      getViewport: () => shadow?.getViewport() ?? { width: 1280, height: 800 },
      enabled: true,
    });
  traceRecorderRef = traceRecorder;

  const healGuestRelaysAfterVmRestart = () => {
    if (demoMode) return;
    if (hostFsRelay.getActiveRoots().length > 0) {
      void hostFsRelay.ensureStarted().catch(() => false);
    }
    if (dockerRelay.isEnabled()) {
      void dockerRelay.ensureStarted().catch(() => false);
    }
  };

  const handleHttpRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // Portless-style `<name|port>.hi0.localhost:<hubPort>` requests bypass Hub control APIs
    // and proxy directly to the matching guest dev server over the loopback CONNECT tunnel.
    if (!demoMode) {
      const portlessTarget = parsePortlessHost(req.headers.host);
      if (portlessTarget) {
        await devPortProxy.handlePortlessHttp(req, res, portlessTarget);
        return;
      }
    }

    if (
      !isAllowedHost(req.headers.host, extraAllowedHosts) ||
      !isAllowedOrigin(req.headers.origin, actualPort ?? port, extraAllowedOrigins)
    ) {
      sendJson(res, 403, { ok: false, error: 'Forbidden host or origin' });
      return;
    }
    const secFetchSite =
      typeof req.headers['sec-fetch-site'] === 'string'
        ? req.headers['sec-fetch-site'].trim().toLowerCase()
        : '';
    if (
      secFetchSite === 'cross-site' &&
      req.method &&
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      req.method !== 'OPTIONS' &&
      extraAllowedOrigins.length === 0
    ) {
      sendJson(res, 403, { ok: false, error: 'Cross-site state mutation forbidden' });
      return;
    }

    let url: URL;
    try {
      url = new URL(req.url ?? '/', `http://${host}:${port}`);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Malformed request URL' });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/windows/state') {
      try {
        const body = await readJsonBody(req);
        const list = Array.isArray(body.windows) ? body.windows : [];
        liveWindows = list
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 64)
          .map((item) => ({
            key: String(item.key ?? ''),
            appId: String(item.appId ?? ''),
            title: String(item.title ?? ''),
            focused: Boolean(item.focused),
            minimized: Boolean(item.minimized),
            maximized: Boolean(item.maximized),
            fullscreen: Boolean(item.fullscreen),
            pinned: Boolean(item.pinned),
            x: Number(item.x ?? 0),
            y: Number(item.y ?? 0),
            width: Number(item.width ?? 0),
            height: Number(item.height ?? 0),
          }));
        sendJson(res, 200, { ok: true, count: liveWindows.length });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/windows/state') {
      sendJson(res, 200, { ok: true, windows: liveWindows });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      const hostPlatform = getHostPlatform();
      const defaultRuntime: VmRuntimeKind =
        hostPlatform === 'win32' ? 'wsl2' : hostPlatform === 'darwin' ? 'apple-container' : 'docker';
      const vm = options.vm
        ? await options.vm.status()
        : {
            runtime: defaultRuntime,
            vmName: 'hi0-space',
            image: 'hi0-runtime:v1',
            guestArch: getDefaultGuestArch(),
            vmRunning: false,
            waylandReady: false,
            firewallActive: false,
            blockedCidrs: [],
            workspaceDir: '',
            apps: [],
          };
      if (options.bootstrap && options.vm) {
        options.bootstrap.reconcileVmStatus?.(vm);
      }
      sendJson(res, 200, {
        ok: true,
        appVersion: process.env.HI0_APP_VERSION || '0.1.8',
        hostPlatform,
        hostArch: process.arch,
        demoMode,
        ...(demoExpiresAt ? { demoExpiresAt } : {}),
        ...(demoMcpUrl ? { demoMcpUrl } : {}),
        ...(demoSessionId ? { demoSessionId } : {}),
        control: arbiter.getSnapshot(),
        waitingExternalTakeover: hasWaitingExternalTakeover(),
        vm,
        ...(options.bootstrap ? { bootstrap: options.bootstrap.getSnapshot() } : {}),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/demo/ping') {
      sendJson(res, 200, { ok: true, demoMode });
      return;
    }

    if (url.pathname.startsWith('/api/demo/scenarios')) {
      if (!demoMode || !demoDirector) {
        sendJson(res, 403, { ok: false, error: 'Demo scenarios are only available in online demo mode' });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/demo/scenarios') {
        sendJson(res, 200, { ok: true, ...demoDirector.getSnapshot() });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/demo/scenarios/stop') {
        sendJson(res, 200, { ok: true, ...demoDirector.stop() });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/demo/scenarios/continue') {
        sendJson(res, 200, { ok: true, ...demoDirector.continueFromCheckpoint() });
        return;
      }
      const runMatch = url.pathname.match(/^\/api\/demo\/scenarios\/([^/]+)\/run$/);
      if (req.method === 'POST' && runMatch) {
        const scenarioId = decodeURIComponent(runMatch[1]);
        if (!isDemoScenarioId(scenarioId)) {
          sendJson(res, 400, { ok: false, error: `Unknown demo scenario: ${scenarioId}` });
          return;
        }
        const snap = await demoDirector.start(scenarioId);
        sendJson(res, 200, { ok: true, ...snap });
        return;
      }
      sendJson(res, 404, { ok: false, error: 'Not found' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/system/bootstrap') {
      if (options.bootstrap) {
        sendJson(res, 200, { ok: true, bootstrap: options.bootstrap.getSnapshot() });
        return;
      }
      const vmStatus = options.vm ? await options.vm.status() : null;
      const hostPlatform = getHostPlatform();
      const runtimeEngine: VmRuntimeKind =
        vmStatus?.runtime ??
        options.vm?.runtime ??
        (hostPlatform === 'win32' ? 'wsl2' : hostPlatform === 'darwin' ? 'apple-container' : 'docker');
      const fallback: RuntimeBootstrapSnapshot = {
        phase: vmStatus?.waylandReady ? 'ready' : vmStatus?.vmRunning ? 'starting_vm' : 'idle',
        image: vmStatus?.image ?? 'hi0-runtime:v1',
        ready: Boolean(vmStatus?.waylandReady),
        hostPlatform,
        hostArch: process.arch,
        runtimeEngine,
        runtimeImageFormat: runtimeEngine === 'wsl2' ? 'wsl-rootfs' : 'oci',
        guestArch: vmStatus?.guestArch ?? getDefaultGuestArch(),
        needsReboot: false,
        containerCliInstalled: vmStatus ? true : null,
        imagePresent: vmStatus?.vmRunning ? true : null,
        downloadedBytes: 0,
        totalBytes: 0,
        percent: vmStatus?.waylandReady ? 100 : 0,
        speedBps: 0,
        etaSec: null,
        sourceUrl: null,
        containerDownloadUrl: APPLE_CONTAINER_RELEASES_URL,
        error: null,
        errorCode: null,
        canRetry: false,
        updatedAt: Date.now(),
      };
      sendJson(res, 200, { ok: true, bootstrap: fallback });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/bootstrap/install-wsl') {
      if (process.platform !== 'win32' || !options.vm?.installWslEngine) {
        sendJson(res, 400, { ok: false, error: 'WSL2 installation is only supported on Windows' });
        return;
      }
      try {
        const result = await options.vm.installWslEngine();
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 500, { ok: false, needsReboot: false, output: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/system/bootstrap/apple-container') {
      sendJson(res, 200, { ok: true, installer: appleContainerInstaller.getSnapshot() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/bootstrap/install-apple-container') {
      if (process.platform !== 'darwin' && !options.appleContainerInstaller) {
        sendJson(res, 400, {
          ok: false,
          error: 'Apple Container installation is only supported on macOS',
        });
        return;
      }
      const installer = appleContainerInstaller.startInstall();
      sendJson(res, 200, { ok: true, installer });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/bootstrap/start') {
      if (!options.bootstrap) {
        if (!options.vm) {
          sendJson(res, 501, { ok: false, error: 'Bootstrap manager not configured' });
          return;
        }
        void options.vm.ensureRunning().catch(() => null);
        sendJson(res, 200, { ok: true });
        return;
      }
      const body = (await readJsonBody(req)) as {
        cnMirror?: boolean;
        manifestUrl?: string;
        forceRetry?: boolean;
      };
      // Prevent supply-chain/SSRF injection: only accept official Hi0 release HTTPS manifest URLs if provided
      let safeManifestUrl: string | undefined;
      if (typeof body?.manifestUrl === 'string' && body.manifestUrl.trim()) {
        let parsedManifest: URL;
        try {
          parsedManifest = new URL(body.manifestUrl.trim());
        } catch {
          sendJson(res, 400, { ok: false, error: 'Invalid manifestUrl' });
          return;
        }
        const mHost = parsedManifest.hostname.toLowerCase();
        const isOfficialManifest =
          parsedManifest.protocol === 'https:' &&
          (mHost === 'dl.hi0.app' ||
            (mHost === 'github.com' && /^\/rowtion\/hi0\/releases\//i.test(parsedManifest.pathname)));
        if (!isOfficialManifest) {
          sendJson(res, 400, { ok: false, error: 'manifestUrl must point to an official Hi0 release host' });
          return;
        }
        safeManifestUrl = parsedManifest.toString();
      }
      void options.bootstrap
        .start({
          cnMirror: Boolean(body?.cnMirror),
          manifestUrl: safeManifestUrl,
          forceRetry: body?.forceRetry !== false,
        })
        .catch(() => null);
      sendJson(res, 200, { ok: true, bootstrap: options.bootstrap.getSnapshot() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/vm/start') {
      if (!options.vm) {
        sendJson(res, 501, { ok: false, error: 'VM driver not configured' });
        return;
      }
      try {
        const vm = await options.vm.ensureRunning();
        sendJson(res, 200, { ok: true, vm });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }


    const iconMatch =
      req.method === 'GET' ? url.pathname.match(/^\/api\/apps\/([^/]+)\/icon$/) : null;
    if (iconMatch) {
      const appId = decodeURIComponent(iconMatch[1]);
      if (!isValidAppIconId(appId)) {
        res.writeHead(400);
        res.end();
        return;
      }
      try {
        const apps = await getAppsSnapshot();
        const entry = apps.find((a) => a.id === appId);
        if (!entry) {
          res.writeHead(204, { 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        const resolved = await iconStore.resolveIcon(
          entry,
          options.vm?.readAppIcon ? (id) => options.vm!.readAppIcon!(id) : undefined,
        );
        if (!resolved) {
          res.writeHead(204, { 'Cache-Control': 'public, max-age=300' });
          res.end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': resolved.contentType,
          'Content-Length': String(resolved.data.byteLength),
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        });
        res.end(resolved.data);
      } catch {
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/browser/favicon') {
      const host = (url.searchParams.get('host') ?? '').trim().toLowerCase();
      if (
        !host ||
        host.length > 253 ||
        !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(host) ||
        host === 'localhost'
      ) {
        res.writeHead(404);
        res.end();
        return;
      }
      const cached = faviconCache.get(host);
      if (cached) {
        if (!cached.body) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': cached.contentType,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(cached.body);
        return;
      }
      try {
        const upstream = await fetch(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`, {
          signal: AbortSignal.timeout(3500),
        });
        if (!upstream.ok) {
          faviconCache.set(host, { body: null, contentType: '' });
          res.writeHead(404);
          res.end();
          return;
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        const rawCt = (upstream.headers.get('content-type') || 'image/x-icon').split(';')[0].trim().toLowerCase();
        if (!rawCt.startsWith('image/') || buf.length === 0 || buf.length > 262_144) {
          faviconCache.set(host, { body: null, contentType: '' });
          res.writeHead(404);
          res.end();
          return;
        }
        if (faviconCache.size > 200) faviconCache.clear();
        faviconCache.set(host, { body: buf, contentType: rawCt });
        res.writeHead(200, {
          'Content-Type': rawCt,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(buf);
      } catch {
        res.writeHead(404);
        res.end();
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/browser/close-all') {
      if (!options.vm) {
        sendJson(res, 501, { ok: false, error: 'Browser controller not configured', tabs: [] });
        return;
      }
      try {
        if ('closeAllBrowser' in options.vm && typeof options.vm.closeAllBrowser === 'function') {
          const result = await options.vm.closeAllBrowser();
          sendJson(res, result.ok ? 200 : 400, result);
        } else if ('browserRequest' in options.vm && typeof options.vm.browserRequest === 'function') {
          const result = await options.vm.browserRequest('POST', '/browser/close-all', {});
          sendJson(res, result.ok ? 200 : 400, result);
        } else {
          sendJson(res, 501, { ok: false, error: 'Browser controller not configured', tabs: [] });
        }
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (
      (req.method === 'GET' && url.pathname === '/api/browser/tabs') ||
      (req.method === 'POST' &&
        (url.pathname === '/api/browser/tabs/new' ||
          url.pathname === '/api/browser/tabs/activate' ||
          url.pathname === '/api/browser/tabs/close' ||
          url.pathname === '/api/browser/tabs/navigate' ||
          url.pathname === '/api/browser/tabs/history'))
    ) {
      if (!options.vm || !('browserRequest' in options.vm) || typeof options.vm.browserRequest !== 'function') {
        sendJson(res, 501, { ok: false, error: 'Browser tab controller not configured', tabs: [] });
        return;
      }
      try {
        const subpath = url.pathname.replace(/^\/api/, '');
        const body = req.method === 'POST' ? await readJsonBody(req) : undefined;
        const result = await options.vm.browserRequest(req.method as 'GET' | 'POST', subpath, body);
        sendJson(res, result.ok ? 200 : 400, result);
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/apps/launch') {
      if (!options.vm) {
        sendJson(res, 501, { ok: false, error: 'VM driver not configured' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const app = typeof body.app === 'string' ? body.app.trim() : '';
        if (!app) {
          sendJson(res, 400, { ok: false, error: 'app is required' });
          return;
        }
        const args = Array.isArray(body.args) ? body.args.map(String) : undefined;
        if (app === 'canvas' || app === 'draw-guess' || app === 'webapp-draw-guess') {
          syncWorkspaceLocaleFileForCanvas();
        }
        const result = await options.vm.launchApp(app, args);
        sendJson(res, result.ok ? 200 : 400, result);
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }


    if (req.method === 'POST' && url.pathname === '/api/apps/install') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      if (!options.vm) {
        sendJson(res, 501, { ok: false, error: 'VM driver not configured' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const app = typeof body.app === 'string' ? body.app.trim() : '';
        const pkg = typeof body.pkg === 'string' && body.pkg.trim() ? body.pkg.trim() : undefined;
        if (!app && !pkg) {
          sendJson(res, 400, { ok: false, error: 'app or pkg is required' });
          return;
        }
        const result = await options.vm.installApp(app || pkg!, pkg);
        if (result.ok) {
          cachedAppsSnapshot = null;
          iconStore.invalidate(app || pkg!);
        }
        sendJson(res, result.ok ? 200 : 400, result);
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/session/reset') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      if (!options.vm) {
        sendJson(res, 501, { ok: false, error: 'VM driver not configured' });
        return;
      }
      try {
        options.bootstrap?.setVmReconfiguring?.(true);
        const vm = await options.vm.reset();
        appliedQuota = { ...systemPreferences.resourceQuota };
        healGuestRelaysAfterVmRestart();
        sendJson(res, 200, { ok: true, vm, control: arbiter.getSnapshot() });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      } finally {
        options.bootstrap?.setVmReconfiguring?.(false);
      }
      return;
    }


    if (req.method === 'GET' && url.pathname === '/api/wallpaper') {
      const current = findCurrentWallpaper(wallpaperDir);
      const updatedAt = current ? Math.round(current.mtimeMs) : null;
      sendJson(res, 200, {
        ok: true,
        hasCustom: Boolean(current),
        url: updatedAt !== null ? `/api/wallpaper/current?v=${updatedAt}` : null,
        updatedAt,
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/wallpaper/current') {
      const current = findCurrentWallpaper(wallpaperDir);
      if (!current) {
        sendJson(res, 404, { ok: false, error: 'No custom wallpaper' });
        return;
      }
      res.writeHead(200, {
        'Content-Type': current.mime,
        'Cache-Control': 'no-store',
      });
      createReadStream(current.path).pipe(res);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/wallpaper') {
      if (!wallpaperDir) {
        sendJson(res, 501, { ok: false, error: 'Wallpaper storage not configured' });
        return;
      }
      const rawMime = String(req.headers['content-type'] ?? '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const ext = WALLPAPER_EXT_BY_MIME[rawMime];
      if (!ext) {
        sendJson(res, 400, { ok: false, error: 'Unsupported image format' });
        return;
      }
      try {
        const body = await readBinaryBody(req, MAX_WALLPAPER_BYTES);
        if (body.length === 0) {
          sendJson(res, 400, { ok: false, error: 'Empty image payload' });
          return;
        }
        mkdirSync(wallpaperDir, { recursive: true });
        clearWallpapers(wallpaperDir);
        let finalDest = join(wallpaperDir, `current${ext}`);
        writeFileSync(finalDest, body);

        if (ext === '.heic') {
          const jpgDest = join(wallpaperDir, 'current.jpg');
          try {
            await execFileAsync(
              'sips',
              ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', '-Z', '3200', finalDest, '--out', jpgDest],
              { timeout: 15_000 },
            );
            if (existsSync(jpgDest)) {
              unlinkSync(finalDest);
              finalDest = jpgDest;
            }
          } catch {
            // Fall back to keeping original HEIC if sips is unavailable
          }
        }

        const updatedAt = Math.round(statSync(finalDest).mtimeMs);
        sendJson(res, 200, {
          ok: true,
          hasCustom: true,
          url: `/api/wallpaper/current?v=${updatedAt}`,
          updatedAt,
        });
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { ok: false, error: 'Wallpaper exceeds 35 MB limit' });
          return;
        }
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/api/wallpaper') {
      if (!wallpaperDir) {
        sendJson(res, 501, { ok: false, error: 'Wallpaper storage not configured' });
        return;
      }
      clearWallpapers(wallpaperDir);
      sendJson(res, 200, { ok: true, hasCustom: false, url: null, updatedAt: null });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/mcp/tools') {
      sendJson(res, 200, { ok: true, mode: mcpToolMode, tools: activeMcpToolDefinitions });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/mcp/resources') {
      const vmSt = options.vm ? await options.vm.status().catch(() => null) : null;
      sendJson(res, 200, {
        ok: true,
        resources: listMcpResources(vmSt?.apps ?? []),
        resourceTemplates: MCP_RESOURCE_TEMPLATES,
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/mcp/resources/read') {
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const uri = typeof body.uri === 'string' ? body.uri.trim() : '';
      const userId =
        typeof req.headers['x-hi0-user'] === 'string' ? req.headers['x-hi0-user'].trim() : undefined;
      const [vmSt, envInfo] = await Promise.all([
        options.vm ? options.vm.status().catch(() => null) : Promise.resolve(null),
        uri === 'hi0://store/catalog' && options.vm?.getEnvironment
          ? options.vm.getEnvironment().catch(() => null)
          : Promise.resolve(null),
      ]);
      const resolvedUser = userId ? osUsers.get(userId) : null;
      const snap = arbiter.getSnapshot();
      const result = readMcpResource(uri, {
        controlState: snap.state,
        controlLocked: snap.locked,
        epoch: snap.epoch,
        vmRunning: Boolean(vmSt?.vmRunning),
        waylandReady: Boolean(vmSt?.waylandReady),
        resources: vmSt?.resources ?? null,
        apps: vmSt?.apps ?? [],
        installedPythonPackages: extractEnvPythonPackages(envInfo).map((p) => p.name),
        spaceDir: currentSpaceState.spaceDir || options.workspaceDir || undefined,
        linkedFolders: currentSpaceState.linkedFolders,
        userId: resolvedUser?.id ?? userId,
        userHome: resolvedUser ? osUsers.containerHomePath(resolvedUser) : undefined,
      });
      if (!result) {
        sendJson(res, 404, { ok: false, error: `Resource not found: ${uri}` });
        return;
      }
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/mcp/prompts') {
      sendJson(res, 200, { ok: true, prompts: MCP_PROMPTS });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/mcp/prompts/get') {
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const promptName = typeof body.name === 'string' ? body.name.trim() : '';
      const promptArgs =
        body.arguments && typeof body.arguments === 'object' && !Array.isArray(body.arguments)
          ? (body.arguments as Record<string, unknown>)
          : {};
      const result = getMcpPrompt(promptName, promptArgs);
      if (!result) {
        sendJson(res, 404, { ok: false, error: `Prompt not found: ${promptName}` });
        return;
      }
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/mcp/scorecard') {
      const requestedSession = (url.searchParams.get('session') ?? '').trim();
      if (requestedSession) {
        const card = behaviorGovernor.getScorecard(requestedSession);
        sendJson(res, card ? 200 : 404, card ? { ok: true, scorecard: card } : { ok: false, error: 'Session scorecard not found' });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        scorecards: behaviorGovernor.listScorecards(),
      });
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/api/mcp/scorecard') {
      const requestedSession = (url.searchParams.get('session') ?? '').trim();
      behaviorGovernor.resetSession(requestedSession || undefined);
      sendJson(res, 200, { ok: true });
      return;
    }

    // Second-OS Portless Dev Server Sharing APIs
    if (req.method === 'GET' && url.pathname === '/api/dev-ports') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      const ports = await devPortProxy.listSharedPorts();
      sendJson(res, 200, {
        ok: true,
        hubPort: actualPort ?? port,
        ports,
        aliases: devPortProxy.listAliases(),
        forwards: devPortProxy.listHostForwards(),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/dev-ports/alias') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name : '';
      const targetPort = Number(body.port);
      const outcome = devPortProxy.setAlias(name, targetPort);
      sendJson(res, outcome.ok ? 200 : 400, {
        ...outcome,
        ...(outcome.ok && outcome.alias
          ? { portlessUrl: `http://${outcome.alias}.hi0.localhost:${actualPort ?? port}` }
          : {}),
      });
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/api/dev-ports/alias') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      const name = (url.searchParams.get('name') ?? '').trim();
      const removed = devPortProxy.removeAlias(name);
      sendJson(res, 200, { ok: true, removed });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/dev-ports/forward') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const guestPort = Number(body.guestPort ?? body.port);
      const hostPort = body.hostPort !== undefined ? Number(body.hostPort) : undefined;
      const outcome = await devPortProxy.startHostForward(guestPort, hostPort);
      sendJson(res, outcome.ok ? 200 : 400, outcome);
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/api/dev-ports/forward') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      const hostPort = Number(url.searchParams.get('hostPort') ?? url.searchParams.get('port'));
      const stopped = Number.isInteger(hostPort) ? await devPortProxy.stopHostForward(hostPort) : false;
      sendJson(res, 200, { ok: true, stopped });
      return;
    }

    // Second-OS Host Docker Socket Relay APIs
    if (req.method === 'GET' && url.pathname === '/api/docker-relay/status') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      sendJson(res, 200, { ok: true, ...dockerRelay.getStatus() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/docker-relay/toggle') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const enabled = Boolean(body.enabled);
      const status = await dockerRelay.setEnabled(enabled);
      sendJson(res, 200, { ok: true, ...status });
      return;
    }

    // Harness-Following Scoped HostFS Relay APIs (zero-restart, least-privilege workspace roots)
    if (req.method === 'GET' && url.pathname === '/api/hostfs/status') {
      sendJson(res, 200, { ok: true, ...hostFsRelay.getStatus(), sessions: hostFsRelay.listSessions() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/mcp/session/roots') {
      if (demoMode) {
        sendJson(res, 200, { ok: true, roots: [], mountpoint: hostFsRelay.mountpoint });
        return;
      }
      const bearerToken = extractBearerToken(req, url);
      const tokenUser = bearerToken ? osUsers.resolveByToken(bearerToken) : null;
      if (bearerToken && !tokenUser) {
        sendJson(res, 403, { ok: false, error: 'Invalid agent token' });
        return;
      }
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      const sessionId =
        (typeof body.sessionId === 'string' && body.sessionId.trim()) ||
        (typeof req.headers['mcp-session-id'] === 'string' ? req.headers['mcp-session-id'].trim() : '');
      if (!sessionId || sessionId.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(sessionId)) {
        sendJson(res, 400, { ok: false, error: 'Valid sessionId is required' });
        return;
      }
      const rawIdentity =
        (typeof body.userId === 'string' && body.userId.trim()) ||
        (typeof req.headers['x-hi0-user'] === 'string' ? req.headers['x-hi0-user'].trim() : '') ||
        (typeof body.client === 'string' && body.client.trim()) ||
        '';
      const callerUser = tokenUser ?? (rawIdentity ? osUsers.resolveExisting(rawIdentity) : null);
      if (!callerUser || !callerUser.enabled) {
        sendJson(res, 403, { ok: false, error: 'Registered enabled agent identity is required to attach session roots' });
        return;
      }
      const rawRoots = Array.isArray(body.roots) ? (body.roots as HarnessRootInput[]) : [];
      // Only permit host roots already approved in Space or persisted linkedFolders
      const approvedRoots = filterApprovedHarnessRoots(rawRoots);
      const source =
        body.source === 'mcp_roots' ||
        body.source === 'stdio_cwd' ||
        body.source === 'http_header' ||
        body.source === 'explicit'
          ? body.source
          : 'mcp_roots';
      const active = hostFsRelay.setSessionRoots(sessionId, approvedRoots, {
        client: typeof body.client === 'string' ? body.client : callerUser.id,
        userId: callerUser.id,
        source,
      });
      traceRecorder.onWorkspaceRootChanged(sessionId, active[0]?.name);
      sendJson(res, 200, {
        ok: true,
        sessionId,
        mountpoint: hostFsRelay.mountpoint,
        roots: active,
        fuseRunning: hostFsRelay.getStatus().running,
      });
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/api/mcp/session/roots') {
      const sessionId =
        url.searchParams.get('sessionId')?.trim() ||
        (typeof req.headers['mcp-session-id'] === 'string' ? req.headers['mcp-session-id'].trim() : '');
      const cleared = sessionId ? hostFsRelay.clearSessionRoots(sessionId) : false;
      if (sessionId) traceRecorder.endSessionBucket(sessionId);
      sendJson(res, 200, { ok: true, cleared });
      return;
    }

    // Live 4-tier execution stream API (in-memory only; trace replay/export removed)
    if (req.method === 'GET' && url.pathname === '/api/traces/live') {
      sendJson(res, 200, {
        ok: true,
        enabled: traceRecorder.isEnabled(),
        hierarchies: traceRecorder.getLiveHierarchies(),
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/traces') {
      sendJson(res, 200, {
        ok: true,
        enabled: traceRecorder.isEnabled(),
        activeTraceId: traceRecorder.getActiveTraceId(),
        activeTraceIds: traceRecorder.getActiveTraceIds(),
        traces: traceRecorder.listTraces(),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/traces/new') {
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const title = typeof body.title === 'string' ? body.title : undefined;
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : undefined;
      const out = traceRecorder.startNewRun(title, sessionId);
      sendJson(res, 200, {
        ok: true,
        previousTraceId: out.previousTraceId,
        activeTraceId: traceRecorder.getActiveTraceId(sessionId),
        activeTraceIds: traceRecorder.getActiveTraceIds(),
      });
      return;
    }

    const traceItemMatch = url.pathname.match(/^\/api\/traces\/([^/]+)$/);
    if (traceItemMatch && (req.method === 'GET' || req.method === 'DELETE' || req.method === 'PATCH')) {
      const traceId = decodeURIComponent(traceItemMatch[1]);
      if (req.method === 'DELETE') {
        const deleted = traceRecorder.deleteTrace(traceId);
        sendJson(res, deleted ? 200 : 404, { ok: deleted });
        return;
      }
      if (req.method === 'PATCH') {
        const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
        const updated = traceRecorder.renameTrace(traceId, {
          title: typeof body.title === 'string' ? body.title : undefined,
          turnId: typeof body.turnId === 'string' ? body.turnId : undefined,
          turnTitle: typeof body.turnTitle === 'string' ? body.turnTitle : undefined,
        });
        if (!updated) {
          sendJson(res, 404, { ok: false, error: 'Session not found' });
          return;
        }
        sendJson(res, 200, { ok: true, trace: updated });
        return;
      }
      const trace = traceRecorder.getTrace(traceId);
      if (!trace) {
        sendJson(res, 404, { ok: false, error: 'Session not found' });
        return;
      }
      sendJson(res, 200, { ok: true, trace });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/mcp/connect-info') {
      const hubBase = `http://${host}:${actualPort ?? port}`;
      const hereDir = dirname(fileURLToPath(import.meta.url));
      const stdioScript = resolve(hereDir, '../../mcp-server/dist/stdio.js');
      const vmSt = options.vm ? await options.vm.status().catch(() => null) : null;
      sendJson(res, 200, {
        ok: true,
        hubUrl: hubBase,
        httpUrl: `${hubBase}/mcp`,
        stdioCommand: process.execPath,
        stdioArgs: [stdioScript],
        toolCount: activeMcpToolDefinitions.length,
        mcpToolMode,
        resourceCount: listMcpResources(vmSt?.apps ?? []).length,
        promptCount: MCP_PROMPTS.length,
        controlState: arbiter.getSnapshot().state,
        recentClients: listRecentClients(),
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/mcp/clients') {
      const clients = getHostMcpRegistry().listClients();
      // Auto-prune orphaned mcp-host user records whose config was already removed before any live handshake
      for (const c of clients) {
        if (!c.connected) {
          const u = osUsers.get(c.userId);
          if (u && u.role === 'agent' && u.source === 'mcp-host' && !u.lastSeenAt && u.actionCount === 0) {
            osUsers.remove(u.id);
          }
        }
      }
      sendJson(res, 200, {
        ok: true,
        clients,
        users: osUsers.list(),
      });
      return;
    }

    const mcpClientInspectMatch = url.pathname.match(/^\/api\/mcp\/clients\/([^/]+)\/inspect$/);
    if (req.method === 'GET' && mcpClientInspectMatch) {
      const clientId = decodeURIComponent(mcpClientInspectMatch[1]);
      if (!isHostMcpClientId(clientId)) {
        sendJson(res, 400, { ok: false, error: `Unsupported host MCP client: ${clientId}` });
        return;
      }
      const report = inspectHostAgentClient(clientId, { homeDir: options.hostHomeDir });
      sendJson(res, 200, { ok: true, report });
      return;
    }

    const mcpClientInstallMatch = url.pathname.match(/^\/api\/mcp\/clients\/([^/]+)\/install$/);
    if (req.method === 'POST' && mcpClientInstallMatch) {
      const clientId = decodeURIComponent(mcpClientInstallMatch[1]);
      if (!isHostMcpClientId(clientId)) {
        sendJson(res, 400, { ok: false, error: `Unsupported host MCP client: ${clientId}` });
        return;
      }
      try {
        const registry = getHostMcpRegistry();
        const installed = registry.install(clientId as HostMcpClientId);
        const user = osUsers.resolveOrCreate(clientId, 'mcp-host');
        sendJson(res, 200, {
          ok: true,
          client: installed.client,
          user,
          clients: registry.listClients(),
          users: osUsers.list(),
        });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }

    const mcpClientOpenMatch = url.pathname.match(/^\/api\/mcp\/clients\/([^/]+)\/open$/);
    if (req.method === 'POST' && mcpClientOpenMatch) {
      const clientId = decodeURIComponent(mcpClientOpenMatch[1]);
      if (!isHostMcpClientId(clientId)) {
        sendJson(res, 400, { ok: false, error: `Unsupported host MCP client: ${clientId}` });
        return;
      }
      const candidates = getHostMcpOpenApps(clientId);
      if (process.platform === 'win32') {
        const winExes = getHostMcpWinExecutables(clientId, options.hostHomeDir);
        let openedApp: string | null = null;
        for (const exePath of winExes) {
          if (!existsSync(exePath)) continue;
          try {
            const child = spawn(exePath, [], {
              detached: true,
              stdio: 'ignore',
              windowsHide: false,
            });
            child.unref();
            openedApp = exePath;
            break;
          } catch {
            // Try next candidate
          }
        }
        sendJson(res, 200, {
          ok: true,
          opened: openedApp,
          ...(openedApp ? {} : { message: '请手动打开对应客户端以重载 MCP 配置' }),
        });
        return;
      }
      if (process.platform !== 'darwin') {
        sendJson(res, 200, { ok: true, opened: null, message: '请手动打开对应客户端以重载 MCP 配置' });
        return;
      }
      let openedApp: string | null = null;
      for (const appName of candidates) {
        const sysBundle = `/Applications/${appName}.app`;
        const userBundle = `${options.hostHomeDir ?? process.env.HOME ?? ''}/Applications/${appName}.app`;
        const bundlePath = existsSync(sysBundle)
          ? sysBundle
          : existsSync(userBundle)
            ? userBundle
            : null;
        if (!bundlePath && appName !== 'Terminal') {
          continue;
        }
        try {
          await execFileAsync('open', bundlePath ? [bundlePath] : ['-a', appName], { timeout: 4000 });
          openedApp = appName;
          break;
        } catch {
          // Try next candidate
        }
      }
      sendJson(res, 200, {
        ok: true,
        opened: openedApp,
      });
      return;
    }

    const mcpClientTestMatch = url.pathname.match(/^\/api\/mcp\/clients\/([^/]+)\/test$/);
    if (req.method === 'POST' && mcpClientTestMatch) {
      const rawId = decodeURIComponent(mcpClientTestMatch[1]).trim();
      const startedAt = Date.now();
      const registry = getHostMcpRegistry();
      const builtinClient = isHostMcpClientId(rawId) ? registry.getClient(rawId) : null;
      const user = osUsers.get(rawId);
      const userReady = Boolean(user && user.enabled);
      const configWritten = builtinClient ? builtinClient.connected : true;

      // Measure real local /mcp JSON-RPC ping against this hub
      let mcpReachable = true;
      let latencyMs = Math.max(1, Date.now() - startedAt);
      const hubBase = `http://${host}:${actualPort ?? port}`;
      try {
        const pingStart = Date.now();
        const pingRes = await fetch(`${hubBase}/mcp?user=${encodeURIComponent(rawId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 'hi0-test', method: 'ping', params: {} }),
          signal: AbortSignal.timeout(3000),
        });
        mcpReachable = pingRes.ok;
        latencyMs = Math.max(1, Date.now() - pingStart);
      } catch {
        mcpReachable = false;
      }

      const ok = userReady && configWritten && mcpReachable;
      const liveHandshake = Boolean(user?.lastSeenAt);
      sendJson(res, 200, {
        ok,
        userReady,
        configWritten,
        mcpReachable,
        liveHandshake,
        lastSeenAt: user?.lastSeenAt ?? null,
        latencyMs,
        toolCount: activeMcpToolDefinitions.length,
        homeDir: user ? osUsers.containerHomePath(user) : `/workspace/users/${rawId}`,
        configPath: builtinClient?.configPath ?? null,
        endpoint: builtinClient?.endpoint ?? `${hubBase}/mcp?user=${encodeURIComponent(rawId)}`,
        ...(ok
          ? {}
          : {
              error: !userReady
                ? '系统用户尚未创建或已禁用'
                : !configWritten
                  ? '尚未写入客户端 MCP 配置'
                  : '本地 MCP 服务暂不可达',
            }),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/control/handback') {
      const snap = arbiter.getSnapshot();
      const { clipboardCleared } = await performHumanHandback(
        snap.controllerClientId ?? lastHumanClientId,
        true,
      );
      sendJson(res, 200, { ok: true, clipboardCleared, control: arbiter.getSnapshot() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/control/takeover') {
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const locked = typeof body.locked === 'boolean' ? body.locked : true;
      performHumanTakeover(lastHumanClientId, locked);
      sendJson(res, 200, { ok: true, control: arbiter.getSnapshot() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/control/idle') {
      const settled = settleExternalAgentIdle();
      sendJson(res, 200, { ok: true, settled, control: arbiter.getSnapshot() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/control/pause') {
      shadow?.disconnect();
      abortActiveCodeModeRuns();
      arbiter.pause();
      broadcastControlEvent(makeStateEvent());
      sendJson(res, 200, { ok: true, control: arbiter.getSnapshot() });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/control/resume') {
      const snap = arbiter.getSnapshot();
      if (snap.state === 'PAUSED') {
        arbiter.resume();
        if (shadow) {
          void shadow.ensureConnected().catch(() => null);
        }
        broadcastControlEvent(makeStateEvent());
        sendJson(res, 200, { ok: true, control: arbiter.getSnapshot() });
      } else if (snap.state === 'AWAITING_HUMAN' || snap.state === 'HUMAN_TAKEOVER') {
        const { clipboardCleared } = await performHumanHandback(
          snap.controllerClientId ?? lastHumanClientId,
          true,
        );
        sendJson(res, 200, { ok: true, clipboardCleared, control: arbiter.getSnapshot() });
      } else {
        sendJson(res, 200, { ok: true, control: snap });
      }
      return;
    }

    const mcpClientDeleteMatch = url.pathname.match(/^\/api\/mcp\/clients\/([^/]+)$/);
    if (req.method === 'DELETE' && mcpClientDeleteMatch) {
      const clientId = decodeURIComponent(mcpClientDeleteMatch[1]);
      if (!isHostMcpClientId(clientId)) {
        sendJson(res, 400, { ok: false, error: `Unsupported host MCP client: ${clientId}` });
        return;
      }
      try {
        const registry = getHostMcpRegistry();
        const removed = registry.uninstall(clientId as HostMcpClientId);
        const existingUser = osUsers.get(clientId);
        if (existingUser && existingUser.role === 'agent') {
          osUsers.remove(clientId);
        }
        sendJson(res, 200, {
          ok: true,
          client: removed.client,
          clients: registry.listClients(),
          users: osUsers.list(),
        });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/users') {
      sendJson(res, 200, {
        ok: true,
        users: osUsers.list(),
        globalDir: '/workspace/global',
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/users') {
      try {
        const body = await readJsonBody(req);
        const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
        const id = typeof body.id === 'string' ? body.id.trim() : undefined;
        if (!displayName && !id) {
          sendJson(res, 400, { ok: false, error: 'Missing displayName or id' });
          return;
        }
        const normalizedTarget = normalizeUserIdentity(id || displayName);
        if (normalizedTarget.id === 'admin') {
          sendJson(res, 403, { ok: false, error: 'Cannot create or overwrite built-in admin user' });
          return;
        }
        const alreadyExisted = Boolean(osUsers.get(normalizedTarget.id));
        const perms =
          body.permissions && typeof body.permissions === 'object' && !Array.isArray(body.permissions)
            ? (body.permissions as Record<string, unknown>)
            : undefined;
        const trustLevel: OsUserTrustLevel | undefined =
          body.trustLevel === 'collaborator' ||
          body.trustLevel === 'sandbox' ||
          body.trustLevel === 'readonly'
            ? body.trustLevel
            : undefined;
        const credentialScopes = Array.isArray(body.credentialScopes)
          ? body.credentialScopes.map(String)
          : undefined;
        let user: OsUser;
        if (demoMode && id && osUsers.get(id)) {
          const existing = osUsers.get(id)!;
          user =
            osUsers.update(existing.id, {
              ...(displayName ? { displayName } : {}),
              enabled: true,
            }) ?? existing;
        } else {
          user = osUsers.create({
            id,
            displayName: displayName || id || 'Agent',
            source: 'manual',
            ...(typeof body.color === 'string' ? { color: body.color } : {}),
            ...(trustLevel ? { trustLevel } : {}),
            ...(credentialScopes ? { credentialScopes } : {}),
            ...(perms
              ? {
                  permissions: {
                    ...(typeof perms.desktopControl === 'boolean'
                      ? { desktopControl: perms.desktopControl }
                      : {}),
                    ...(typeof perms.shellExec === 'boolean' ? { shellExec: perms.shellExec } : {}),
                    ...(typeof perms.globalReadWrite === 'boolean'
                      ? { globalReadWrite: perms.globalReadWrite }
                      : {}),
                    ...(typeof perms.installApps === 'boolean'
                      ? { installApps: perms.installApps }
                      : {}),
                  },
                }
              : {}),
          });
        }
        if (demoMode && user.role === 'agent') {
          enforceSingleDemoAgent(user.id);
        }
        sendJson(res, 200, {
          ok: true,
          user: toPublicOsUser(osUsers.get(user.id) ?? user),
          // Only disclose secret token once on initial non-admin creation; never leak existing tokens on re-POST
          ...(!alreadyExisted && user.role !== 'admin' ? { token: user.token } : {}),
          users: osUsers.list(),
        });
      } catch (err) {
        const e = err as Error & { statusCode?: number };
        const status =
          typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 600
            ? e.statusCode
            : 400;
        sendJson(res, status, { ok: false, error: e.message });
      }
      return;
    }

    const userRotateMatch = url.pathname.match(/^\/api\/users\/([^/]+)\/rotate-token$/);
    if (userRotateMatch && req.method === 'POST') {
      const targetId = decodeURIComponent(userRotateMatch[1]);
      if (targetId.trim().toLowerCase() === 'admin') {
        sendJson(res, 403, { ok: false, error: 'Cannot rotate built-in admin token via HTTP API' });
        return;
      }
      const rotated = osUsers.rotateToken(targetId);
      if (!rotated) {
        sendJson(res, 404, { ok: false, error: `User not found: ${targetId}` });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        user: rotated.user,
        token: rotated.token,
        users: osUsers.list(),
      });
      return;
    }

    const userItemMatch = url.pathname.match(/^\/api\/users\/([^/]+)$/);
    if (userItemMatch && req.method === 'PATCH') {
      const targetId = decodeURIComponent(userItemMatch[1]);
      try {
        const body = await readJsonBody(req);
        const perms =
          body.permissions && typeof body.permissions === 'object' && !Array.isArray(body.permissions)
            ? (body.permissions as Record<string, unknown>)
            : undefined;
        const trustLevel: OsUserTrustLevel | undefined =
          body.trustLevel === 'collaborator' ||
          body.trustLevel === 'sandbox' ||
          body.trustLevel === 'readonly'
            ? body.trustLevel
            : undefined;
        const credentialScopes = Array.isArray(body.credentialScopes)
          ? body.credentialScopes.map(String)
          : undefined;
        const updated = osUsers.update(targetId, {
          ...(typeof body.displayName === 'string' ? { displayName: body.displayName } : {}),
          ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
          ...(typeof body.color === 'string' ? { color: body.color } : {}),
          ...(trustLevel ? { trustLevel } : {}),
          ...(credentialScopes !== undefined ? { credentialScopes } : {}),
          ...(perms
            ? {
                permissions: {
                  ...(typeof perms.desktopControl === 'boolean'
                    ? { desktopControl: perms.desktopControl }
                    : {}),
                  ...(typeof perms.shellExec === 'boolean' ? { shellExec: perms.shellExec } : {}),
                  ...(typeof perms.globalReadWrite === 'boolean'
                    ? { globalReadWrite: perms.globalReadWrite }
                    : {}),
                  ...(typeof perms.installApps === 'boolean'
                    ? { installApps: perms.installApps }
                    : {}),
                },
              }
            : {}),
        });
        if (!updated) {
          sendJson(res, 404, { ok: false, error: `User not found: ${targetId}` });
          return;
        }
        sendJson(res, 200, { ok: true, user: toPublicOsUser(updated), users: osUsers.list() });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (userItemMatch && req.method === 'DELETE') {
      const targetId = decodeURIComponent(userItemMatch[1]);
      const removed = osUsers.remove(targetId);
      sendJson(res, removed.ok ? 200 : 400, { ...removed, users: osUsers.list() });
      return;
    }

    if (url.pathname === '/mcp' && req.method === 'GET') {
      res.writeHead(405, { Allow: 'POST, DELETE' });
      res.end();
      return;
    }

    if (url.pathname === '/mcp' && req.method === 'DELETE') {
      const sessionHeader = req.headers['mcp-session-id'];
      const sid = typeof sessionHeader === 'string' ? sessionHeader.trim() : '';
      if (sid) {
        const meta = httpMcpSessions.get(sid);
        httpMcpSessions.delete(sid);
        hostFsRelay.clearSessionRoots(sid);
        // When a client passes a durable logical session ID (x-hi0-session-id / ?sessionId=),
        // closing a single per-step HTTP transport must NOT fragment the logical session trace.
        if (!meta?.logicalSessionId) {
          traceRecorder.endSessionBucket(sid);
        }
      }
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'POST' && url.pathname === '/mcp') {
      try {
        const body = await readJsonBody(req);
        const id = body.id !== undefined ? body.id : null;
        const hasId = body.id !== undefined;
        const method = typeof body.method === 'string' ? body.method : '';
        const params =
          body.params && typeof body.params === 'object' && !Array.isArray(body.params)
            ? (body.params as Record<string, unknown>)
            : {};

        const sessionHeader = req.headers['mcp-session-id'];
        let sessionId = typeof sessionHeader === 'string' ? sessionHeader.trim() : '';
        const logicalSessionId =
          (url.searchParams.get('sessionId') ?? '').trim() ||
          (typeof req.headers['x-hi0-session-id'] === 'string'
            ? req.headers['x-hi0-session-id'].trim()
            : '');
        const queryUser = (url.searchParams.get('user') ?? '').trim();
        const headerUser =
          typeof req.headers['x-hi0-user'] === 'string' ? req.headers['x-hi0-user'].trim() : '';
        const explicitClient =
          typeof req.headers['x-hi0-client'] === 'string' ? req.headers['x-hi0-client'].trim() : '';

        if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
          res.writeHead(202);
          res.end();
          return;
        }

        // Gracefully re-adopt unknown/post-restart Mcp-Session-Id headers instead of returning
        // HTTP 404, because several real-world HTTP MCP clients (e.g. Grok Bot) do not
        // automatically re-run `initialize` on 404 and instead get stuck reporting expired sessions.

        if (method === 'initialize') {
          const clientVersion =
            typeof params.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05';
          const info = params.clientInfo as { name?: unknown } | undefined;
          const bearerToken = extractBearerToken(req, url);
          const tokenUser = bearerToken ? osUsers.resolveByToken(bearerToken) : null;
          if (bearerToken && !tokenUser) {
            sendJson(res, 403, {
              jsonrpc: '2.0',
              id,
              error: {
                code: -32001,
                message: 'Invalid or revoked Hi0 Bearer token.',
              },
            });
            return;
          }
          const rawIdentity =
            queryUser ||
            headerUser ||
            (typeof info?.name === 'string' && info.name.trim()) ||
            explicitClient ||
            'mcp-http';
          const resolvedUser =
            tokenUser ??
            (demoMode
              ? osUsers.resolveOrCreate(rawIdentity, 'mcp-host')
              : osUsers.resolveExisting(rawIdentity));
          if (!resolvedUser) {
            sendJson(res, 403, {
              jsonrpc: '2.0',
              id,
              error: {
                code: -32001,
                message: `Agent user "${rawIdentity}" is not registered in Hi0. Complete human-confirmed connection setup in Hi0 first.`,
              },
            });
            return;
          }
          if (!resolvedUser.enabled) {
            sendJson(res, 403, {
              jsonrpc: '2.0',
              id,
              error: {
                code: -32001,
                message: `Agent user "${resolvedUser.displayName}" is disabled in Hi0.`,
              },
            });
            return;
          }
          if (demoMode && resolvedUser.role === 'agent') {
            enforceSingleDemoAgent(resolvedUser.id);
          }
          osUsers.touch(resolvedUser.id, false);
          sessionId = sessionId || randomUUID();
          const clientName =
            (typeof info?.name === 'string' && info.name.trim()) ||
            explicitClient ||
            resolvedUser.id;
          if (httpMcpSessions.size >= MAX_HTTP_MCP_SESSIONS) {
            const oldestKey = httpMcpSessions.keys().next().value;
            if (oldestKey !== undefined) {
              httpMcpSessions.delete(oldestKey);
            }
          }
          httpMcpSessions.set(sessionId, {
            clientName,
            userId: resolvedUser.id,
            ...(logicalSessionId ? { logicalSessionId } : {}),
          });
          if (!demoMode) {
            const declaredHttpRoots: HarnessRootInput[] = [];
            for (const qRoot of url.searchParams.getAll('root')) {
              if (qRoot.trim()) declaredHttpRoots.push({ uri: qRoot.trim() });
            }
            const hdrRoots =
              typeof req.headers['x-hi0-roots'] === 'string' ? req.headers['x-hi0-roots'].trim() : '';
            if (hdrRoots) {
              for (const part of hdrRoots.split(process.platform === 'win32' ? ';' : ',')) {
                if (part.trim()) declaredHttpRoots.push({ uri: part.trim() });
              }
            }
            const metaObj =
              params._meta && typeof params._meta === 'object'
                ? (params._meta as { roots?: unknown })
                : null;
            if (metaObj && Array.isArray(metaObj.roots)) {
              for (const item of metaObj.roots) {
                if (typeof item === 'string' && item.trim()) {
                  declaredHttpRoots.push({ uri: item.trim() });
                } else if (item && typeof item === 'object') {
                  declaredHttpRoots.push(item as HarnessRootInput);
                }
              }
            }
            if (declaredHttpRoots.length > 0) {
              const approvedHttpRoots = filterApprovedHarnessRoots(declaredHttpRoots);
              if (approvedHttpRoots.length > 0) {
                hostFsRelay.setSessionRoots(sessionId, approvedHttpRoots, {
                  client: clientName,
                  userId: resolvedUser.id,
                  source: 'http_header',
                });
              }
            }
          }
          recordMcpClient(clientName);
          const vmSt = options.vm ? await options.vm.status().catch(() => null) : null;
          const resInfo = vmSt?.resources;
          const resourceSummary = resInfo
            ? ` Runtime resources: ${resInfo.cpuCores} vCPU, ${resInfo.memoryTotalMb} MB RAM (${resInfo.memoryAvailableMb} MB available), ${resInfo.diskFreeGb} GB free in /workspace.`
            : '';
          const dockerRelaySt = dockerRelay.getStatus();
          const sessionHarnessRoots = hostFsRelay.getSessionRoots(sessionId);
          const harnessRootNote =
            sessionHarnessRoots.length > 0
              ? ` Harness roots mounted at: ${sessionHarnessRoots.map((r) => r.containerPath).join(', ')}.`
              : '';
          const devEnvNote = demoMode
            ? ''
            : ` Dev proxy: http://<port|alias>.hi0.localhost:${actualPort ?? port}.${harnessRootNote}${dockerRelaySt.running ? ` Host Docker active (${dockerRelaySt.guestSocketPath}).` : ''}`;
          const demoContextNote = demoMode
            ? ' Note: this is a temporary Hi0 Online Demo cloud sandbox (resets when idle); great for trying live workflows right now, and for persistent local workspaces & full speed the user can run Hi0 locally on macOS (https://hi0.app).'
            : '';
          const payload = JSON.stringify({
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: clientVersion,
              capabilities: { tools: {}, resources: {}, prompts: {} },
              serverInfo: { name: 'hi0-runtime', version: '0.1.8' },
              instructions:
                mcpToolMode === 'legacy'
                  ? `Connected to Hi0 as user "${resolvedUser.id}" (${resolvedUser.displayName}). Private home: ${osUsers.containerHomePath(resolvedUser)}; shared dir: /workspace/global.${resourceSummary}${devEnvNote} ${HI0_BEHAVIOR_CHARTER} Use app_launch for GUI apps/URLs/scripts, and hi0-app install/register/open in shell_exec. Resources: hi0://space/overview, hi0://store/catalog, hi0://apps/<appId>/guide. For login/2FA, call human_takeover (Hi0 never stores passwords). ${HI0_PURE_WAYLAND_POLICY_NOTE} ${HI0_AGENT_PROACTIVE_GUIDE}${demoContextNote}`
                  : `Connected to Hi0 as user "${resolvedUser.id}" (${resolvedUser.displayName}). Private home: ${osUsers.containerHomePath(resolvedUser)}; workspace: /workspace.${resourceSummary}${devEnvNote} ${HI0_CODE_MODE_INSTRUCTIONS} ${HI0_PURE_WAYLAND_POLICY_NOTE} ${HI0_AGENT_PROACTIVE_GUIDE}${demoContextNote}`,
            },
          });
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(payload),
            'Mcp-Session-Id': sessionId,
          });
          res.end(payload);
          return;
        }

        if (method === 'ping') {
          sendJson(res, 200, { jsonrpc: '2.0', id, result: {} });
          return;
        }

        // Strict human-confirmed registration check for all external MCP methods
        {
          const bearerToken = extractBearerToken(req, url);
          const tokenUser = bearerToken ? osUsers.resolveByToken(bearerToken) : null;
          if (bearerToken && !tokenUser) {
            sendJson(res, 403, {
              jsonrpc: '2.0',
              id,
              error: {
                code: -32001,
                message: 'Invalid or revoked Hi0 Bearer token.',
              },
            });
            return;
          }
          const sessionMeta = sessionId ? httpMcpSessions.get(sessionId) : undefined;
          const callerIdentity =
            queryUser || headerUser || sessionMeta?.userId || explicitClient || (demoMode ? 'external-agent' : '');
          const callerUser =
            tokenUser ??
            (callerIdentity
              ? demoMode
                ? osUsers.resolveOrCreate(callerIdentity, 'mcp-host')
                : osUsers.resolveExisting(callerIdentity)
              : null);
          if (!callerUser || !callerUser.enabled) {
            sendJson(res, 403, {
              jsonrpc: '2.0',
              id,
              error: {
                code: -32001,
                message: callerUser
                  ? `Agent user "${callerUser.displayName}" is disabled in Hi0.`
                  : `Agent user "${callerIdentity || 'unknown'}" is not registered in Hi0. Complete human-confirmed connection setup in Hi0 first.`,
              },
            });
            return;
          }
          if (demoMode && callerUser.role === 'agent') {
            enforceSingleDemoAgent(callerUser.id);
          }
          osUsers.touch(callerUser.id, false);
        }

        if (method === 'tools/list') {
          touchExternalAgentIdleTimer();
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              tools: activeMcpToolDefinitions.map((t) => ({
                name: t.name,
                description: t.description,
                inputSchema: t.inputSchema,
              })),
            },
          });
          return;
        }

        if (method === 'resources/list') {
          const vmSt = options.vm ? await options.vm.status().catch(() => null) : null;
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              resources: listMcpResources(vmSt?.apps ?? []),
            },
          });
          return;
        }

        if (method === 'resources/templates/list') {
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              resourceTemplates: MCP_RESOURCE_TEMPLATES,
            },
          });
          return;
        }

        if (method === 'resources/read') {
          touchExternalAgentIdleTimer();
          const uri = typeof params.uri === 'string' ? params.uri.trim() : '';
          const sessionMeta = sessionId ? httpMcpSessions.get(sessionId) : undefined;
          const resolvedUserId =
            queryUser || headerUser || sessionMeta?.userId || explicitClient || 'mcp-http';
          const resolvedUser = osUsers.get(resolvedUserId);
          const [vmSt, envInfo] = await Promise.all([
            options.vm ? options.vm.status().catch(() => null) : Promise.resolve(null),
            uri === 'hi0://store/catalog' && options.vm?.getEnvironment
              ? options.vm.getEnvironment().catch(() => null)
              : Promise.resolve(null),
          ]);
          const snap = arbiter.getSnapshot();
          const result = readMcpResource(uri, {
            controlState: snap.state,
            controlLocked: snap.locked,
            epoch: snap.epoch,
            vmRunning: Boolean(vmSt?.vmRunning),
            waylandReady: Boolean(vmSt?.waylandReady),
            resources: vmSt?.resources ?? null,
            apps: vmSt?.apps ?? [],
            installedPythonPackages: extractEnvPythonPackages(envInfo).map((p) => p.name),
            spaceDir: currentSpaceState.spaceDir || options.workspaceDir || undefined,
            linkedFolders: currentSpaceState.linkedFolders,
            userId: resolvedUser?.id ?? resolvedUserId,
            userHome: resolvedUser ? osUsers.containerHomePath(resolvedUser) : undefined,
          });
          if (!result) {
            sendJson(res, 200, {
              jsonrpc: '2.0',
              id,
              error: { code: -32002, message: `Resource not found: ${uri}` },
            });
            return;
          }
          sendJson(res, 200, { jsonrpc: '2.0', id, result });
          return;
        }

        if (method === 'prompts/list') {
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              prompts: MCP_PROMPTS,
            },
          });
          return;
        }

        if (method === 'prompts/get') {
          const promptName = typeof params.name === 'string' ? params.name.trim() : '';
          const promptArgs =
            params.arguments &&
            typeof params.arguments === 'object' &&
            !Array.isArray(params.arguments)
              ? (params.arguments as Record<string, unknown>)
              : {};
          const result = getMcpPrompt(promptName, promptArgs);
          if (!result) {
            sendJson(res, 200, {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `Unknown prompt: ${promptName}` },
            });
            return;
          }
          sendJson(res, 200, { jsonrpc: '2.0', id, result });
          return;
        }

        if (method === 'tools/call') {
          const toolName = typeof params.name === 'string' ? params.name : '';
          const args =
            params.arguments &&
            typeof params.arguments === 'object' &&
            !Array.isArray(params.arguments)
              ? (params.arguments as Record<string, unknown>)
              : {};
          const sessionMeta = sessionId ? httpMcpSessions.get(sessionId) : undefined;
          const resolvedUserId =
            queryUser || headerUser || sessionMeta?.userId || explicitClient || 'mcp-http';
          const clientName = sessionMeta?.clientName || explicitClient || resolvedUserId;

          if (!ALL_MCP_TOOL_NAMES.includes(toolName as McpToolName)) {
            sendJson(res, 200, {
              jsonrpc: '2.0',
              id,
              result: {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      ok: false,
                      error: { code: 'ACTION_BLOCKED', message: `Unknown MCP tool: ${toolName}` },
                    }),
                  },
                ],
              },
            });
            return;
          }

          const bearerToken = extractBearerToken(req, url);
          const effectiveSessionId = logicalSessionId || sessionMeta?.logicalSessionId || sessionId || undefined;
          const toolResult = await runMcpTool(toolName as McpToolName, args, {
            client: clientName,
            userId: resolvedUserId,
            token: bearerToken,
            sessionId: effectiveSessionId,
          });
          const dataObj =
            toolResult.data && typeof toolResult.data === 'object'
              ? (toolResult.data as Record<string, unknown>)
              : null;

          if (
            toolResult.ok &&
            toolName === 'hi0_execute' &&
            typeof dataObj?.screenshotBase64 === 'string'
          ) {
            const imageBase64 = dataObj.screenshotBase64;
            const mimeType =
              typeof dataObj.screenshotMimeType === 'string' ? dataObj.screenshotMimeType : 'image/png';
            const sanitized = { ...dataObj };
            delete sanitized.screenshotBase64;
            delete sanitized.screenshotMimeType;
            sendJson(res, 200, {
              jsonrpc: '2.0',
              id,
              result: {
                isError: false,
                content: [
                  { type: 'image', data: imageBase64, mimeType },
                  { type: 'text', text: JSON.stringify({ ...toolResult, data: sanitized }) },
                ],
              },
            });
            return;
          }

          if (
            toolResult.ok &&
            typeof dataObj?.dataBase64 === 'string' &&
            (toolName === 'ui_screenshot' ||
              toolName === 'hi0_screenshot' ||
              (toolName === 'workspace_files' && dataObj?.kind === 'image') ||
              (typeof dataObj?.mimeType === 'string' && dataObj.mimeType.startsWith('image/')))
          ) {
            const imageBase64 = dataObj.dataBase64;
            const mimeType = typeof dataObj.mimeType === 'string' ? dataObj.mimeType : 'image/png';
            const sanitized = { ...dataObj };
            delete sanitized.dataBase64;
            sendJson(res, 200, {
              jsonrpc: '2.0',
              id,
              result: {
                isError: false,
                content: [
                  { type: 'image', data: imageBase64, mimeType },
                  { type: 'text', text: JSON.stringify({ ...toolResult, data: sanitized }) },
                ],
              },
            });
            return;
          }

          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              isError: !toolResult.ok,
              content: [{ type: 'text', text: JSON.stringify(toolResult) }],
            },
          });
          return;
        }

        if (hasId) {
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${method}` },
          });
        } else {
          res.writeHead(202);
          res.end();
        }
      } catch (err) {
        sendJson(res, 400, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: (err as Error).message },
        });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/activity') {
      const wsRoot = currentSpaceState.spaceDir || options.workspaceDir;
      const snap = arbiter.getSnapshot();
      const rawLimit = Number(url.searchParams.get('limit'));
      const entries =
        Number.isFinite(rawLimit) && rawLimit > 0
          ? activityLog.slice(0, Math.min(Math.floor(rawLimit), MAX_ACTIVITY_ENTRIES))
          : activityLog;
      sendJson(res, 200, {
        ok: true,
        controlState: snap.state,
        locked: snap.locked,
        idle: snap.state === 'HUMAN_TAKEOVER' && !snap.locked,
        control: describeControlContext(snap),
        entries,
        recentOutputs: listOutputsWithOwners(wsRoot),
        recentClients: listRecentClients(),
      });
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/api/activity') {
      activityLog.length = 0;
      recentMcpClients.clear();
      outputOwners.clear();
      shellRuns.clearFinished();
      const wsRoot = currentSpaceState.spaceDir || options.workspaceDir;
      broadcastActivityEvent({
        type: 'activity.snapshot',
        entries: [],
        recentOutputs: listOutputsWithOwners(wsRoot),
        recentClients: listRecentClients(),
        liveHierarchies: traceRecorderRef?.getLiveHierarchies() ?? [],
        shellRuns: shellRuns.listRuns(),
      });
      sendJson(res, 200, { ok: true });
      return;
    }

    // Remove a single declared deliverable from Hi0 Outputs Library (never deletes the disk file)
    if (req.method === 'DELETE' && url.pathname === '/api/outputs') {
      const targetPath = (url.searchParams.get('path') ?? '').trim();
      if (!targetPath) {
        sendJson(res, 400, { ok: false, error: 'Missing path parameter' });
        return;
      }
      const removed = declaredOutputs.remove(targetPath);
      const wsRoot = currentSpaceState.spaceDir || options.workspaceDir;
      const updatedOutputs = listOutputsWithOwners(wsRoot);
      if (removed) {
        broadcastActivityEvent({
          type: 'activity.snapshot',
          entries: activityLog,
          recentOutputs: updatedOutputs,
          recentClients: listRecentClients(),
          liveHierarchies: traceRecorderRef?.getLiveHierarchies() ?? [],
          shellRuns: shellRuns.listRuns(),
        });
      }
      sendJson(res, 200, { ok: true, removed, recentOutputs: updatedOutputs });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/shell/runs') {
      sendJson(res, 200, {
        ok: true,
        runs: shellRuns.listRuns(),
      });
      return;
    }

    if (req.method === 'POST' && /^\/api\/shell\/runs\/[^/]+\/cancel$/.test(url.pathname)) {
      const encodedId = url.pathname.slice('/api/shell/runs/'.length, -'/cancel'.length);
      const targetId = decodeURIComponent(encodedId);
      const outcome = shellRuns.cancelRun(targetId);
      if (!outcome.found) {
        sendJson(res, 404, { ok: false, error: `Shell run not found: ${targetId}` });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        cancelled: outcome.cancelled,
        run: outcome.run,
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/workspace/open') {
      if (!options.vm) {
        sendJson(res, 501, { ok: false, error: 'VM driver not configured' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const targetPath = typeof body.path === 'string' ? body.path.trim() : '';
        if (!targetPath) {
          sendJson(res, 400, { ok: false, error: 'path is required' });
          return;
        }
        const wsRoot = currentSpaceState.spaceDir || options.workspaceDir;
        let isDir = false;
        if (wsRoot) {
          try {
            const rel = targetPath.replace(/^\/workspace\/?/, '').replace(/^\/+/, '');
            const abs = resolveSafeSpacePath(wsRoot, rel);
            isDir = existsSync(abs) && statSync(abs).isDirectory();
          } catch {
            // Fall through to path validator
          }
        }
        const target = resolveWorkspaceOpenTarget(targetPath, isDir);
        const launched = await options.vm.launchApp(target.app, target.args);
        sendJson(res, launched.ok ? 200 : 400, { ...launched, openedWith: target });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/mcp/call') {
      try {
        const body = await readJsonBody(req);
        const toolName = String(body.tool ?? '');
        if (!ALL_MCP_TOOL_NAMES.includes(toolName as McpToolName)) {
          const snap = arbiter.getSnapshot();
          sendJson(res, 400, {
            ok: false,
            epoch: snap.epoch,
            controlState: snap.state,
            error: { code: 'ACTION_BLOCKED', message: `Unknown MCP tool: ${toolName}` },
            disposition: { delivery: 'not_delivered', retry: 'safe' },
          });
          return;
        }
        const tool = toolName as McpToolName;
        const input =
          body.input && typeof body.input === 'object' && !Array.isArray(body.input)
            ? (body.input as Record<string, unknown>)
            : {};
        const clientHeader =
          typeof req.headers['x-hi0-client'] === 'string'
            ? req.headers['x-hi0-client'].trim()
            : typeof body.client === 'string'
              ? body.client.trim()
              : undefined;
        const userHeader =
          typeof req.headers['x-hi0-user'] === 'string'
            ? req.headers['x-hi0-user'].trim()
            : typeof body.userId === 'string'
              ? body.userId.trim()
              : undefined;

        const bearerToken = extractBearerToken(req, url);
        const sessionHeader =
          typeof req.headers['mcp-session-id'] === 'string'
            ? req.headers['mcp-session-id'].trim()
            : typeof body.sessionId === 'string'
              ? body.sessionId.trim()
              : undefined;
        const isAnonymousLocalOwnerCall = !bearerToken && !userHeader && !clientHeader;
        const result = await runMcpTool(tool, input, {
          client: clientHeader,
          userId: userHeader,
          token: bearerToken,
          sessionId: sessionHeader,
          trustedInternalAdmin: isAnonymousLocalOwnerCall,
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/open-external') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      try {
        const body = await readJsonBody(req);
        const rawUrl = typeof body.url === 'string' ? body.url.trim() : '';
        const parsed = parseAllowedExternalHostUrl(rawUrl);
        if (!parsed) {
          sendJson(res, 400, { ok: false, error: 'Unsupported external URL' });
          return;
        }
        await openExternalUrlOnHost(parsed.toString());
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/space') {
      sendJson(res, 200, {
        ok: true,
        initialized: currentSpaceState.initialized,
        spaceDir: currentSpaceState.spaceDir,
        defaultSpaceDir: currentSpaceState.defaultSpaceDir,
        linkedFolders: currentSpaceState.linkedFolders,
        pendingFolderLinkRequests: listPendingFolderLinkRequests(),
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/space/linked-folders') {
      sendJson(res, 200, {
        ok: true,
        spaceDir: currentSpaceState.spaceDir,
        linkedFolders: currentSpaceState.linkedFolders,
        pendingRequests: listPendingFolderLinkRequests(),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/linked-folders') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      try {
        const body = await readJsonBody(req);
        const hostPath = typeof body.hostPath === 'string' ? body.hostPath : '';
        const name = typeof body.name === 'string' ? body.name : undefined;
        const readOnly = body.readOnly === true;
        const linked = await linkHostFolderAndSync(hostPath, {
          name,
          readOnly,
          addedBy: 'user',
        });
        sendJson(res, 200, {
          ok: true,
          ...linked,
        });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (
      req.method === 'DELETE' &&
      (url.pathname === '/api/space/linked-folders' ||
        url.pathname.startsWith('/api/space/linked-folders/'))
    ) {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      try {
        const rawId = url.pathname.startsWith('/api/space/linked-folders/')
          ? decodeURIComponent(url.pathname.slice('/api/space/linked-folders/'.length))
          : (url.searchParams.get('id') ?? '');
        if (!rawId.trim()) {
          sendJson(res, 400, { ok: false, error: 'Linked folder id is required' });
          return;
        }
        const removed = await unlinkHostFolderAndSync(rawId);
        if (!removed.removed) {
          sendJson(res, 404, { ok: false, error: 'Linked folder not found' });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          ...removed,
        });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (
      req.method === 'POST' &&
      url.pathname.startsWith('/api/space/linked-folders/requests/') &&
      url.pathname.endsWith('/resolve')
    ) {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      const reqId = decodeURIComponent(
        url.pathname.slice(
          '/api/space/linked-folders/requests/'.length,
          -'/resolve'.length,
        ),
      );
      const pending = pendingFolderLinkRequests.get(reqId);
      if (!pending) {
        sendJson(res, 404, { ok: false, error: 'Folder link request not found or already resolved' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const decision = body.decision === 'allow' ? 'allow' : 'deny';
        pendingFolderLinkRequests.delete(reqId);
        clearTimeout(pending.timer);

        if (decision === 'deny') {
          broadcastActivityEvent({
            type: 'space.folder_link.resolved',
            id: reqId,
            decision: 'deny',
          });
          pending.resolve({ approved: false, error: 'User declined host folder access' });
          sendJson(res, 200, { ok: true, id: reqId, decision: 'deny' });
          return;
        }

        const linked = await linkHostFolderAndSync(pending.request.hostPath, {
          name: pending.request.name,
          addedBy: pending.request.client,
        });
        broadcastActivityEvent({
          type: 'space.folder_link.resolved',
          id: reqId,
          decision: 'allow',
          containerPath: linked.containerPath,
        });
        pending.resolve({
          approved: true,
          alreadyInSpace: linked.alreadyInSpace,
          alreadyLinked: linked.alreadyLinked,
          reloaded: linked.reloaded,
          hostPath: linked.hostPath,
          containerPath: linked.containerPath,
          spaceRelPath: linked.spaceRelPath,
          folder: linked.folder,
        });
        sendJson(res, 200, {
          ok: true,
          id: reqId,
          decision: 'allow',
          ...linked,
        });
      } catch (err) {
        pending.resolve({ approved: false, error: (err as Error).message });
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/select') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      try {
        const body = await readJsonBody(req);
        const requestedDir = typeof body.spaceDir === 'string' ? body.spaceDir : '';
        const prevSpaceDir = currentSpaceState.spaceDir;

        if (spaceConfig) {
          const selected = spaceConfig.selectSpace(requestedDir);
          currentSpaceState = {
            initialized: selected.initialized,
            spaceDir: selected.spaceDir,
            defaultSpaceDir: selected.defaultSpaceDir,
            linkedFolders: selected.linkedFolders ?? [],
          };
        } else {
          const resolved = validateAndPrepareSpaceDir(requestedDir);
          currentSpaceState = {
            initialized: true,
            spaceDir: resolved,
            defaultSpaceDir: currentSpaceState.defaultSpaceDir || resolved,
            linkedFolders: currentSpaceState.linkedFolders ?? [],
          };
        }

        seedSpaceDirectory(currentSpaceState.spaceDir);
        syncWorkspaceLocaleFile(systemPreferences.language);
        osUsers.setWorkspaceDir(currentSpaceState.spaceDir);
        mcpRuntime = buildMcpRuntime(currentSpaceState.spaceDir);
        await agentRunner?.notifySpaceUpdated(currentSpaceState.spaceDir);

        if (options.vm?.setWorkspaceDir && prevSpaceDir !== currentSpaceState.spaceDir) {
          options.bootstrap?.setVmReconfiguring?.(true);
          try {
            await options.vm.setWorkspaceDir(currentSpaceState.spaceDir);
          } finally {
            options.bootstrap?.setVmReconfiguring?.(false);
          }
          const latestVm = await options.vm.status().catch(() => null);
          if (latestVm) {
            options.bootstrap?.reconcileVmStatus?.(latestVm);
          }
        }

        sendJson(res, 200, {
          ok: true,
          initialized: true,
          spaceDir: currentSpaceState.spaceDir,
        });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/open-finder') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      if (!currentSpaceState.spaceDir) {
        sendJson(res, 400, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const rel = typeof body.path === 'string' ? body.path.trim() : '';
        const target = resolveSafeSpacePath(
          currentSpaceState.spaceDir,
          rel,
          getEffectiveSpaceRoots(),
        );
        if (!existsSync(target)) {
          sendJson(res, 404, { ok: false, error: 'Path does not exist in Space' });
          return;
        }
        const mode = body.mode === 'open' ? 'open' : 'reveal';
        const isFile = statSync(target).isFile();
        const isUnsafeDirectOpen = isUnsafeDirectOpenTarget(target, isFile);
        const shouldReveal = isUnsafeDirectOpen || (isFile && mode === 'reveal');
        const openArgs = shouldReveal ? ['-R', target] : [target];
        await openInFinder(openArgs);
        sendJson(res, 200, { ok: true, path: target, mode: openArgs[0] === '-R' ? 'reveal' : 'open' });
      } catch (err) {
        const msg = (err as Error).message;
        sendJson(res, msg.includes('escapes') ? 403 : 400, { ok: false, error: msg });
      }
      return;
    }

    function extractEnvPythonPackages(
      env: Record<string, unknown> | null,
    ): Array<{ name: string; version: string }> {
      const py = env?.python as { packages?: Array<{ name?: string; version?: string }> } | undefined;
      if (!Array.isArray(py?.packages)) return [];
      return py.packages
        .filter((p) => typeof p?.name === 'string' && p.name.length > 0)
        .map((p) => ({ name: String(p.name), version: String(p.version ?? '') }));
    }

    if (req.method === 'GET' && url.pathname === '/api/store/catalog') {
      const [vmStatus, envInfo] = await Promise.all([
        options.vm ? options.vm.status().catch(() => null) : Promise.resolve(null),
        options.vm?.getEnvironment ? options.vm.getEnvironment().catch(() => null) : Promise.resolve(null),
      ]);
      const apps = vmStatus?.apps ?? [];
      const installedPythonPackages = extractEnvPythonPackages(envInfo).map((p) => p.name);
      const items = buildStoreCatalogView({
        apps,
        installedPythonPackages,
      });
      sendJson(res, 200, {
        ok: true,
        categories: STORE_CATEGORIES,
        items,
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/store/install') {
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
      const item = findStoreItem(itemId);
      if (!item) {
        sendJson(res, 404, { ok: false, error: `Unknown store item: ${itemId || '(empty)'}` });
        return;
      }
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      const errors: string[] = [];
      let clientAborted = false;
      const onReqClose = () => {
        if (!res.writableEnded) {
          clientAborted = true;
        }
      };
      req.once('close', onReqClose);
      const installedCapabilities: CapabilityPackId[] = [];
      const requiredCaps = collectRequiredCapabilities(item);
      if (requiredCaps.length > 0 && options.vm?.getCapabilities) {
        const capState = await options.vm.getCapabilities().catch(() => ({ ok: false, packs: [] as GuestCapabilityState[] }));
        const installedCapSet = new Set(
          (capState.packs ?? []).filter((p) => p.installed).map((p) => p.id),
        );
        const missingCaps = requiredCaps.filter((cid) => !installedCapSet.has(cid));
        if (missingCaps.length > 0) {
          if (body.autoInstallCapabilities === false) {
            sendJson(res, 409, {
              ok: false,
              code: 'CAPABILITIES_REQUIRED',
              error: `需要启用能力扩展包：${missingCaps.map((cid) => findCapabilityPack(cid)?.title ?? cid).join('、')}`,
              missingCapabilities: missingCaps.map((cid) => findCapabilityPack(cid)).filter(Boolean),
            });
            return;
          }
          if (options.vm.installCapabilities) {
            const capRes = await options.vm.installCapabilities(missingCaps);
            if (!capRes.ok) {
              sendJson(res, 500, {
                ok: false,
                error: capRes.error ?? `Failed to install required capabilities: ${missingCaps.join(', ')}`,
              });
              return;
            }
            installedCapabilities.push(...missingCaps);
          }
        }
      }

      if (
        item.kind === 'apt' ||
        item.kind === 'deb-url' ||
        item.kind === 'tarball' ||
        item.kind === 'local-service'
      ) {
        if (!options.vm || !item.appId) {
          sendJson(res, 501, { ok: false, error: 'App installer unavailable' });
          return;
        }
        const artifact = resolveStoreItemArtifact(item, options.vm.guestArch ?? getDefaultGuestArch());
        const instRes = await options.vm.installApp(item.appId, item.pkg, {
          extraPackages: item.extraPackages,
          kind: item.kind,
          artifactUrl: artifact.artifactUrl,
          artifactSha256: artifact.artifactSha256,
        });
        if (!instRes.ok) {
          sendJson(res, 500, { ok: false, error: instRes.error ?? 'Failed to install Linux app' });
          return;
        }
      } else if (item.kind === 'builtin') {
        // Built-in apps are already preinstalled in the base runtime image
      } else if (item.kind === 'bundle') {
        if (item.bundleAppIds?.length) {
          for (const subId of item.bundleAppIds) {
            if (clientAborted) break;
            const subItem = findStoreItem(subId);
            if (!subItem) continue;
            if (
              (subItem.kind === 'apt' ||
                subItem.kind === 'deb-url' ||
                subItem.kind === 'tarball' ||
                subItem.kind === 'local-service') &&
              subItem.appId &&
              options.vm
            ) {
              const subArtifact = resolveStoreItemArtifact(
                subItem,
                options.vm.guestArch ?? getDefaultGuestArch(),
              );
              const r = await options.vm.installApp(subItem.appId, subItem.pkg, {
                extraPackages: subItem.extraPackages,
                kind: subItem.kind,
                artifactUrl: subArtifact.artifactUrl,
                artifactSha256: subArtifact.artifactSha256,
              });
              if (!r.ok) errors.push(`${subItem.title}: ${r.error ?? 'failed'}`);
            }
          }
        }
        if (!clientAborted && item.aptPackages?.length && options.vm) {
          for (const pkg of item.aptPackages) {
            if (clientAborted) break;
            const r = await options.vm.installApp(pkg, pkg);
            if (!r.ok) errors.push(`${pkg}: ${r.error ?? 'failed'}`);
          }
        }
        if (!clientAborted && item.pythonPackages?.length && options.vm?.installPythonPackages) {
          const pyRes = await options.vm.installPythonPackages(item.pythonPackages);
          if (pyRes.ok === false) {
            errors.push(`python: ${pyRes.error ?? 'install failed'}`);
          }
        }
      }

      req.off('close', onReqClose);
      if (clientAborted || res.writableEnded) {
        return;
      }

      if (errors.length > 0) {
        sendJson(res, 500, { ok: false, error: errors.join('; ') });
        return;
      }

      cachedAppsSnapshot = null;
      const [vmStatus, envInfo] = await Promise.all([
        options.vm ? options.vm.status().catch(() => null) : Promise.resolve(null),
        options.vm?.getEnvironment ? options.vm.getEnvironment().catch(() => null) : Promise.resolve(null),
      ]);
      const apps = vmStatus?.apps ?? [];
      const items = buildStoreCatalogView({
        apps,
        installedPythonPackages: extractEnvPythonPackages(envInfo).map((p) => p.name),
      });

      sendJson(res, 200, {
        ok: true,
        itemId: item.id,
        appId: item.appId ?? null,
        installedCapabilities,
        apps,
        categories: STORE_CATEGORIES,
        items,
      });
      return;
    }

    if (
      (req.method === 'DELETE' && url.pathname === '/api/store/app') ||
      (req.method === 'POST' && url.pathname === '/api/store/uninstall')
    ) {
      if (!options.vm) {
        sendJson(res, 501, { ok: false, error: 'VM driver not configured' });
        return;
      }
      let targetId = url.searchParams.get('id')?.trim() ?? '';
      if (!targetId) {
        const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
        targetId = typeof body.appId === 'string'
          ? body.appId.trim()
          : typeof body.itemId === 'string'
            ? body.itemId.trim()
            : typeof body.id === 'string'
              ? body.id.trim()
              : '';
      }
      const item = findStoreItem(targetId);
      const appId = item?.appId ?? targetId;
      if (!appId) {
        sendJson(res, 400, { ok: false, error: 'Missing app id' });
        return;
      }
      const resUninstall = options.vm.uninstallApp
        ? await options.vm.uninstallApp(appId)
        : { ok: false, error: 'App uninstall unavailable' };
      if (!resUninstall.ok) {
        sendJson(res, 400, { ok: false, error: resUninstall.error ?? 'Failed to uninstall app' });
        return;
      }
      cachedAppsSnapshot = null;
      iconStore.invalidate(appId);
      const [vmStatus, envInfo] = await Promise.all([
        options.vm.status().catch(() => null),
        options.vm.getEnvironment ? options.vm.getEnvironment().catch(() => null) : Promise.resolve(null),
      ]);
      const apps = vmStatus?.apps ?? resUninstall.apps ?? [];
      const items = buildStoreCatalogView({
        apps,
        installedPythonPackages: extractEnvPythonPackages(envInfo).map((p) => p.name),
      });
      sendJson(res, 200, { ok: true, appId, apps, categories: STORE_CATEGORIES, items });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/store/export') {
      const [vmStatus, envInfo] = await Promise.all([
        options.vm ? options.vm.status().catch(() => null) : Promise.resolve(null),
        options.vm?.getEnvironment ? options.vm.getEnvironment().catch(() => null) : Promise.resolve(null),
      ]);
      const apps = vmStatus?.apps ?? [];
      const manifest = {
        schema: 'hi0.space-manifest.v1',
        exportedAt: new Date().toISOString(),
        resources: appliedQuota,
        linuxApps: apps
          .filter((a) => (a.kind === 'catalog' || a.kind === 'desktop') && a.installed)
          .map((a) => ({ id: a.id, title: a.title })),
        pythonPackages: extractEnvPythonPackages(envInfo).map((p) =>
          p.version ? `${p.name}==${p.version}` : p.name,
        ),
      };
      sendJson(res, 200, { ok: true, manifest });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/theme') {
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const theme = body.theme === 'light' ? 'light' : 'dark';
      if (options.vm?.setTheme) {
        const result = await options.vm.setTheme(theme);
        sendJson(res, 200, { ok: true, ...result, theme });
      } else {
        sendJson(res, 200, { ok: true, theme, synced: false });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/system/env') {
      if (!options.vm?.getEnvironment) {
        sendJson(res, 200, {
          ok: true,
          python: { executable: 'python3', version: '', pipAvailable: false, uvAvailable: false, venvs: [], packages: [] },
          cliTools: [],
          services: [],
          systemPackageCount: 0,
        });
        return;
      }
      const env = await options.vm.getEnvironment();
      sendJson(res, env.ok === false ? 502 : 200, env);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/env/python/install') {
      if (!options.vm?.installPythonPackages) {
        sendJson(res, 501, { ok: false, error: 'Container environment manager unavailable' });
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const raw = body.packages;
      const packages = Array.isArray(raw)
        ? raw.map((v) => String(v).trim()).filter(Boolean)
        : typeof raw === 'string'
          ? raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
          : [];
      if (packages.length === 0) {
        sendJson(res, 400, { ok: false, error: 'Provide at least one Python package name' });
        return;
      }
      const result = await options.vm.installPythonPackages(packages);
      sendJson(res, result.ok === false ? 400 : 200, result);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/env/python/uninstall') {
      if (!options.vm?.uninstallPythonPackage) {
        sendJson(res, 501, { ok: false, error: 'Container environment manager unavailable' });
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const pkg = typeof body.package === 'string' ? body.package.trim() : '';
      if (!pkg) {
        sendJson(res, 400, { ok: false, error: 'Missing package name' });
        return;
      }
      const result = await options.vm.uninstallPythonPackage(pkg);
      sendJson(res, result.ok === false ? 400 : 200, result);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/system/update-check') {
      const force = url.searchParams.get('force') === '1';
      const skipOutboundCheck =
        !force &&
        (process.env.HI0_DISABLE_UPDATE_CHECK === '1' ||
          process.env.CI === 'true' ||
          process.env.GITHUB_ACTIONS === 'true');
      if (demoMode || skipOutboundCheck) {
        sendJson(res, 200, {
          ok: true,
          demoMode: demoMode || undefined,
          currentVersion: CURRENT_HI0_VERSION,
          latestVersion: CURRENT_HI0_VERSION,
          updateAvailable: false,
          canSelfUpdate: demoMode ? false : appUpdater.canSelfUpdate(),
          prerelease: false,
          releaseName: null,
          releaseUrl: DEFAULT_RELEASES_PAGE_URL,
          downloadUrl: DEFAULT_RELEASES_PAGE_URL,
          sha256: null,
          sizeBytes: null,
          publishedAt: null,
          notes: null,
          checkedAt: Date.now(),
        });
        return;
      }
      const result = await checkForHi0Update({ force });
      sendJson(res, 200, {
        ...result,
        canSelfUpdate: appUpdater.canSelfUpdate(),
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/system/update-status') {
      sendJson(res, 200, {
        ok: true,
        canSelfUpdate: demoMode ? false : appUpdater.canSelfUpdate(),
        updater: appUpdater.getSnapshot(),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/update-download') {
      if (demoMode || !appUpdater.canSelfUpdate()) {
        sendJson(res, 400, {
          ok: false,
          error: 'In-app self-update is only supported in an installed Hi0 desktop app',
        });
        return;
      }
      // Consume body if present (enforces JSON Content-Type CSRF guard), but NEVER trust caller-supplied URL or SHA-256.
      await readJsonBody(req);
      const checkFn = options.checkForUpdate ?? checkForHi0Update;
      let latest = await checkFn({ force: false });
      if (!latest.ok || !latest.updateAvailable || !latest.latestVersion || !latest.downloadUrl) {
        latest = await checkFn({ force: true });
      }
      if (!latest.ok || !latest.updateAvailable || !latest.latestVersion || !latest.downloadUrl) {
        sendJson(res, 400, {
          ok: false,
          error: latest.error || 'No newer version available',
        });
        return;
      }

      const updater = appUpdater.startDownload({
        version: latest.latestVersion,
        url: latest.downloadUrl,
        sha256: latest.sha256 ?? null,
        sizeBytes: latest.sizeBytes ?? null,
      });
      sendJson(res, 200, { ok: true, updater });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/system/update-apply') {
      if (demoMode || !appUpdater.canSelfUpdate()) {
        sendJson(res, 400, {
          ok: false,
          error: 'In-app self-update is only supported in an installed Hi0 desktop app',
        });
        return;
      }
      try {
        const updater = appUpdater.applyUpdateAndRestart();
        sendJson(res, 200, { ok: true, updater });
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/system/preferences') {
      sendJson(res, 200, {
        ok: true,
        demoMode,
        preferences: systemPreferences,
        appliedQuota,
        restartRequired: isQuotaRestartRequired(),
        limits: {
          maxCpuCores: hostCpuCores,
          maxMemoryGb: Math.max(4, Math.floor(hostMemoryGb * 0.75)),
          hostCpuCores,
          hostMemoryGb,
        },
      });
      return;
    }

    if (req.method === 'PUT' && url.pathname === '/api/system/preferences') {
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const nextLang = normalizeLanguage(body.language, systemPreferences.language);
      const quotaIn = (body.resourceQuota && typeof body.resourceQuota === 'object'
        ? body.resourceQuota
        : {}) as Record<string, unknown>;
      const maxMem = Math.max(4, Math.floor(hostMemoryGb * 0.75));
      const nextCpu =
        typeof quotaIn.cpuCores === 'number' && Number.isFinite(quotaIn.cpuCores)
          ? Math.max(1, Math.min(hostCpuCores, Math.round(quotaIn.cpuCores)))
          : systemPreferences.resourceQuota.cpuCores;
      const nextMem =
        typeof quotaIn.memoryGb === 'number' && Number.isFinite(quotaIn.memoryGb)
          ? Math.max(2, Math.min(maxMem, Math.round(quotaIn.memoryGb)))
          : systemPreferences.resourceQuota.memoryGb;

      if (
        demoMode &&
        (nextCpu !== systemPreferences.resourceQuota.cpuCores ||
          nextMem !== systemPreferences.resourceQuota.memoryGb)
      ) {
        sendDemoModeLocked(res);
        return;
      }

      const nextNetwork = normalizeNetworkPrefs(body.network, systemPreferences.network);
      const nextScenes = normalizeScenes(body.scenes, systemPreferences.scenes);

      saveSystemPreferences({
        language: nextLang,
        resourceQuota: { cpuCores: nextCpu, memoryGb: nextMem },
        network: nextNetwork,
        scenes: nextScenes,
      });
      sendJson(res, 200, {
        ok: true,
        preferences: systemPreferences,
        appliedQuota,
        restartRequired: isQuotaRestartRequired(),
        limits: {
          maxCpuCores: hostCpuCores,
          maxMemoryGb: maxMem,
          hostCpuCores,
          hostMemoryGb,
        },
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/capabilities') {
      const [guestCaps, vmStatus] = await Promise.all([
        options.vm?.getCapabilities
          ? options.vm.getCapabilities().catch(() => ({ ok: false, packs: [] as GuestCapabilityState[] }))
          : Promise.resolve({ ok: false, packs: [] as GuestCapabilityState[] }),
        options.vm ? options.vm.status().catch(() => null) : Promise.resolve(null),
      ]);
      const inUse = computeCapabilitiesInUse(vmStatus?.apps ?? []);
      const packs = buildCapabilityPackViews(guestCaps.packs ?? [], inUse);
      const enabledIds = packs.filter((p) => p.installed).map((p) => p.id);
      const maxMem = Math.max(4, Math.floor(hostMemoryGb * 0.75));
      const recommendedQuota = computeRecommendedQuota(enabledIds, [], {
        maxCpuCores: hostCpuCores,
        maxMemoryGb: maxMem,
      });
      sendJson(res, 200, {
        ok: true,
        packs,
        presets: CAPABILITY_PRESETS,
        enabledIds,
        recommendedQuota,
        currentQuota: systemPreferences.resourceQuota,
        appliedQuota,
        restartRequired: isQuotaRestartRequired(),
        limits: {
          maxCpuCores: hostCpuCores,
          maxMemoryGb: maxMem,
          hostCpuCores,
          hostMemoryGb,
        },
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/capabilities/install') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      if (!options.vm?.installCapabilities) {
        sendJson(res, 501, { ok: false, error: 'Capability pack manager unavailable' });
        return;
      }
      const body = (await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>;
      const rawIds: string[] = [];
      if (typeof body.id === 'string' && body.id.trim()) rawIds.push(body.id.trim());
      if (Array.isArray(body.ids)) {
        for (const v of body.ids) {
          if (typeof v === 'string' && v.trim()) rawIds.push(v.trim());
        }
      }
      const rawPresetIds: string[] = [];
      if (typeof body.presetId === 'string' && body.presetId.trim()) rawPresetIds.push(body.presetId.trim());
      if (Array.isArray(body.presetIds)) {
        for (const v of body.presetIds) {
          if (typeof v === 'string' && v.trim()) rawPresetIds.push(v.trim());
        }
      }
      const resolved = resolveCapabilitySelection({ ids: rawIds, presetIds: rawPresetIds });
      if (resolved.unknown.length > 0) {
        sendJson(res, 400, {
          ok: false,
          error: `Unknown capability pack or preset: ${resolved.unknown.join(', ')}`,
        });
        return;
      }
      if (resolved.ids.length === 0) {
        sendJson(res, 400, { ok: false, error: 'Provide at least one capability id or presetId' });
        return;
      }

      const instRes = await options.vm.installCapabilities(resolved.ids);
      const maxMem = Math.max(4, Math.floor(hostMemoryGb * 0.75));
      const recommendedQuota = computeRecommendedQuota(resolved.ids, rawPresetIds, {
        maxCpuCores: hostCpuCores,
        maxMemoryGb: maxMem,
      });

      if (instRes.ok && body.applyRecommendedQuota === true && recommendedQuota) {
        const nextCpu = Math.max(systemPreferences.resourceQuota.cpuCores, recommendedQuota.cpuCores);
        const nextMem = Math.max(systemPreferences.resourceQuota.memoryGb, recommendedQuota.memoryGb);
        if (
          nextCpu !== systemPreferences.resourceQuota.cpuCores ||
          nextMem !== systemPreferences.resourceQuota.memoryGb
        ) {
          saveSystemPreferences({
            ...systemPreferences,
            resourceQuota: { cpuCores: nextCpu, memoryGb: nextMem },
          });
        }
      }

      const vmStatus = options.vm ? await options.vm.status().catch(() => null) : null;
      const inUse = computeCapabilitiesInUse(vmStatus?.apps ?? []);
      const packs = buildCapabilityPackViews(instRes.packs ?? [], inUse);
      const enabledIds = packs.filter((p) => p.installed).map((p) => p.id);

      sendJson(res, instRes.ok ? 200 : 500, {
        ok: instRes.ok,
        ...(instRes.error ? { error: instRes.error } : {}),
        ...(instRes.failedId ? { failedId: instRes.failedId } : {}),
        installed: instRes.installed ?? [],
        packs,
        presets: CAPABILITY_PRESETS,
        enabledIds,
        recommendedQuota,
        currentQuota: systemPreferences.resourceQuota,
        appliedQuota,
        restartRequired: isQuotaRestartRequired(),
      });
      return;
    }

    if (
      (req.method === 'POST' && url.pathname === '/api/capabilities/uninstall') ||
      (req.method === 'DELETE' && url.pathname === '/api/capabilities')
    ) {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      if (!options.vm?.uninstallCapability) {
        sendJson(res, 501, { ok: false, error: 'Capability pack manager unavailable' });
        return;
      }
      const body =
        req.method === 'POST'
          ? ((await readJsonBody(req).catch(() => ({}))) as Record<string, unknown>)
          : ({} as Record<string, unknown>);
      const packId = (
        (typeof body.id === 'string' ? body.id : '') ||
        url.searchParams.get('id') ||
        ''
      ).trim();
      const force = body.force === true || url.searchParams.get('force') === 'true';
      if (!packId || !isCapabilityPackId(packId)) {
        sendJson(res, 400, { ok: false, error: `Unknown capability pack: ${packId || '(empty)'}` });
        return;
      }
      const vmStatus = options.vm ? await options.vm.status().catch(() => null) : null;
      const inUse = computeCapabilitiesInUse(vmStatus?.apps ?? []);
      const dependents = inUse[packId] ?? [];
      if (dependents.length > 0 && !force) {
        sendJson(res, 409, {
          ok: false,
          code: 'CAPABILITY_IN_USE',
          error: `以下已安装应用依赖该能力包：${dependents.join('、')}`,
          inUseBy: dependents,
        });
        return;
      }
      const rmRes = await options.vm.uninstallCapability(packId);
      const packs = buildCapabilityPackViews(rmRes.packs ?? [], inUse);
      const enabledIds = packs.filter((p) => p.installed).map((p) => p.id);
      sendJson(res, rmRes.ok ? 200 : 500, {
        ok: rmRes.ok,
        ...(rmRes.error ? { error: rmRes.error } : {}),
        removed: rmRes.removed ?? null,
        packs,
        presets: CAPABILITY_PRESETS,
        enabledIds,
        currentQuota: systemPreferences.resourceQuota,
        appliedQuota,
        restartRequired: isQuotaRestartRequired(),
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/space/ls') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      const rel = (url.searchParams.get('path') ?? '').replace(/^\/workspace\/?/, '').replace(/^\/+/, '');
      try {
        const target = resolveSafeSpacePath(spaceRoot, rel, getEffectiveSpaceRoots());
        if (!existsSync(target) || !statSync(target).isDirectory()) {
          sendJson(res, 404, { ok: false, error: 'Directory not found' });
          return;
        }
        const rawEntries = readdirSync(target, { withFileTypes: true });
        const entries = rawEntries
          .filter((d) => !d.name.startsWith('.DS_Store'))
          .map((d) => {
            const full = join(target, d.name);
            let size = 0;
            let mtimeMs = 0;
            try {
              const st = statSync(full);
              size = st.size;
              mtimeMs = st.mtimeMs;
            } catch {
              // Ignore dangling symlinks
            }
            const relPath = rel ? `${rel.replace(/\/+$/, '')}/${d.name}` : d.name;
            return {
              name: d.name,
              path: relPath,
              isDirectory: d.isDirectory(),
              size,
              mtimeMs,
              ext: d.isDirectory() ? '' : extname(d.name).toLowerCase(),
            };
          })
          .sort((a, b) => {
            if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
            return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
          });
        sendJson(res, 200, { ok: true, path: rel, entries });
      } catch (err) {
        sendJson(res, 403, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/space/text') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      const rel = normalizeSpaceRelPath(url.searchParams.get('path') ?? '');
      if (!rel) {
        sendJson(res, 400, { ok: false, error: 'path query parameter is required' });
        return;
      }
      const result = readSafeSpaceText(spaceRoot, rel, getEffectiveSpaceRoots());
      if (!result.ok) {
        sendJson(res, result.status, {
          ok: false,
          code: result.code,
          size: result.size,
          limitBytes: result.limitBytes,
          error: result.error,
        });
        return;
      }
      sendJson(res, 200, result);
      return;
    }

    if (req.method === 'PUT' && url.pathname === '/api/space/text') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const rel = String(body.path ?? '').replace(/^\/workspace\/?/, '').replace(/^\/+/, '').trim();
        const content = typeof body.content === 'string' ? body.content : '';
        if (!rel) {
          sendJson(res, 400, { ok: false, error: 'path is required' });
          return;
        }
        if (Buffer.byteLength(content, 'utf8') > 2 * 1024 * 1024) {
          sendJson(res, 413, { ok: false, error: 'Content exceeds 2 MB limit' });
          return;
        }
        const target = resolveSafeSpacePath(spaceRoot, rel, getEffectiveSpaceRoots());
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content, 'utf8');
        const st = statSync(target);
        sendJson(res, 200, { ok: true, path: rel, size: st.size, mtimeMs: st.mtimeMs });
      } catch (err) {
        const msg = (err as Error).message;
        sendJson(res, msg.includes('escapes') ? 403 : 400, { ok: false, error: msg });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/mkdir') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const rel = String(body.path ?? '').replace(/^\/workspace\/?/, '').replace(/^\/+/, '').trim();
        if (!rel) {
          sendJson(res, 400, { ok: false, error: 'path is required' });
          return;
        }
        const target = resolveSafeSpacePath(spaceRoot, rel, getEffectiveSpaceRoots());
        mkdirSync(target, { recursive: true });
        sendJson(res, 200, { ok: true, path: rel });
      } catch (err) {
        const msg = (err as Error).message;
        sendJson(res, msg.includes('escapes') ? 403 : 400, { ok: false, error: msg });
      }
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/api/space/entry') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      const rel = normalizeSpaceRelPath(url.searchParams.get('path') ?? '');
      if (!rel) {
        sendJson(res, 400, { ok: false, error: 'Cannot delete workspace root' });
        return;
      }
      try {
        const item = moveEntryToTrash(spaceRoot, rel, currentSpaceState.linkedFolders);
        sendJson(res, 200, { ok: true, path: rel, trashed: true, item });
      } catch (err) {
        const status = typeof (err as { status?: unknown }).status === 'number'
          ? ((err as { status: number }).status)
          : 403;
        sendJson(res, status, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/space/trash') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      sendJson(res, 200, { ok: true, items: listSpaceTrash(spaceRoot) });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/trash/restore') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const id = typeof body.id === 'string' ? body.id.trim() : '';
        const restored = restoreSpaceTrashItem(spaceRoot, id);
        sendJson(res, 200, { ok: true, ...restored });
      } catch (err) {
        const status = typeof (err as { status?: unknown }).status === 'number'
          ? ((err as { status: number }).status)
          : 400;
        sendJson(res, status, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/api/space/trash') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      try {
        const emptyAll = url.searchParams.get('all') === '1' || url.searchParams.get('all') === 'true';
        if (emptyAll) {
          const result = emptySpaceTrash(spaceRoot);
          sendJson(res, 200, { ok: true, ...result });
          return;
        }
        const id = (url.searchParams.get('id') ?? '').trim();
        const removed = permanentlyDeleteTrashItem(spaceRoot, id);
        sendJson(res, 200, { ok: true, item: removed });
      } catch (err) {
        const status = typeof (err as { status?: unknown }).status === 'number'
          ? ((err as { status: number }).status)
          : 400;
        sendJson(res, status, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/rename') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const from = typeof body.from === 'string' ? body.from : '';
        const to = typeof body.to === 'string' ? body.to : '';
        const result = renameSpaceEntry(spaceRoot, from, to, currentSpaceState.linkedFolders);
        sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        const status = typeof (err as { status?: unknown }).status === 'number'
          ? ((err as { status: number }).status)
          : 400;
        sendJson(res, status, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/extract') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const rel = typeof body.path === 'string' ? body.path : '';
        const result = await extractSpaceArchive(spaceRoot, rel);
        sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        const status = typeof (err as { status?: unknown }).status === 'number'
          ? ((err as { status: number }).status)
          : 400;
        sendJson(res, status, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/install-file') {
      const spaceRoot = currentSpaceState.spaceDir || options.workspaceDir || '';
      if (!spaceRoot) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      if (!options.vm) {
        sendJson(res, 501, { ok: false, error: '容器运行环境尚未就绪' });
        return;
      }
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const clean = normalizeSpaceRelPath(typeof body.path === 'string' ? body.path : '');
        if (!clean || !isInstallableLinuxPackage(clean)) {
          sendJson(res, 400, { ok: false, error: '该文件不是受支持的 Linux 安装包或归档' });
          return;
        }
        const abs = resolveSafeSpacePath(spaceRoot, clean);
        if (!existsSync(abs) || !statSync(abs).isFile()) {
          sendJson(res, 404, { ok: false, error: '安装包文件不存在' });
          return;
        }
        const launched = await options.vm.launchApp('foot', [
          '--title',
          'Hi0 App Installer',
          '/usr/local/bin/hi0-app',
          'install',
          '--interactive',
          '--launch',
          `/workspace/${clean}`,
        ]);
        sendJson(res, launched.ok ? 200 : 400, launched);
      } catch (err) {
        sendJson(res, 403, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/space/shell') {
      if (demoMode) {
        sendDemoModeLocked(res);
        return;
      }
      if (arbiter.getSnapshot().state === 'PAUSED') {
        sendJson(res, 403, { ok: false, error: 'Session is paused' });
        return;
      }
      if (!options.vm?.execShell) {
        sendJson(res, 501, { ok: false, error: 'Container shell unavailable' });
        return;
      }
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const command = typeof body.command === 'string' ? body.command : '';
        const cwd = typeof body.cwd === 'string' && body.cwd.trim() ? body.cwd.trim() : '/workspace';
        if (!command.trim()) {
          sendJson(res, 400, { ok: false, error: 'command is required' });
          return;
        }
        const result = await options.vm.execShell(command, {
          cwd,
          timeoutMs: 30_000,
        });
        sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        const e = err as Error & { statusCode?: number };
        const status = typeof e?.statusCode === 'number' ? e.statusCode : 500;
        sendJson(res, status, { ok: false, error: e instanceof Error ? e.message : String(err) });
      }
      return;
    }

    // Human User Profile (Identity) & Space Memory APIs for Settings -> User
    interface HumanUserProfile {
      displayName: string;
      role: string;
      avatarColor: string;
      avatarDataUrl?: string;
      bio: string;
      preferences: string;
      updatedAt: string;
    }

    const sanitizeAvatarDataUrl = (raw: unknown): string | undefined => {
      if (raw === '') return '';
      if (typeof raw !== 'string') return undefined;
      const trimmed = raw.trim();
      if (!trimmed) return '';
      if (
        trimmed.length <= 512 * 1024 &&
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
      ) {
        return trimmed;
      }
      return undefined;
    };

    const resolveUserProfilePath = (): string => {
      if (currentSpaceState.spaceDir) {
        return join(currentSpaceState.spaceDir, '.hi0', 'user-profile.json');
      }
      if (options.baseDataDir) {
        return join(resolve(options.baseDataDir), 'user-profile.json');
      }
      return join(osTmpdir(), 'hi0-user-profile.json');
    };

    const resolveUserMemoryPath = (): string => {
      if (currentSpaceState.spaceDir) {
        return join(currentSpaceState.spaceDir, '.hi0', 'user-memory.md');
      }
      if (options.baseDataDir) {
        return join(resolve(options.baseDataDir), 'user-memory.md');
      }
      return join(osTmpdir(), 'hi0-user-memory.md');
    };

    const readUserProfile = (): HumanUserProfile => {
      const defaultName = (() => {
        try {
          return osUserInfo().username || 'User';
        } catch {
          return 'User';
        }
      })();
      const fallback: HumanUserProfile = {
        displayName: defaultName,
        role: '工作空间所有者',
        avatarColor: '#3888f0',
        bio: '',
        preferences: '',
        updatedAt: new Date(0).toISOString(),
      };
      const file = resolveUserProfilePath();
      if (!existsSync(file)) return fallback;
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<HumanUserProfile>;
        return {
          displayName:
            typeof parsed.displayName === 'string' && parsed.displayName.trim()
              ? parsed.displayName.trim().slice(0, 48)
              : fallback.displayName,
          role:
            typeof parsed.role === 'string' && parsed.role.trim()
              ? parsed.role.trim().slice(0, 48)
              : fallback.role,
          avatarColor:
            typeof parsed.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.avatarColor)
              ? parsed.avatarColor
              : fallback.avatarColor,
          ...(sanitizeAvatarDataUrl(parsed.avatarDataUrl)
            ? { avatarDataUrl: sanitizeAvatarDataUrl(parsed.avatarDataUrl) }
            : {}),
          bio: typeof parsed.bio === 'string' ? parsed.bio.slice(0, 600) : '',
          preferences: typeof parsed.preferences === 'string' ? parsed.preferences.slice(0, 1200) : '',
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt,
        };
      } catch {
        return fallback;
      }
    };

    if (req.method === 'GET' && url.pathname === '/api/user/profile') {
      const profile = readUserProfile();
      const memPath = resolveUserMemoryPath();
      let memory = '';
      if (existsSync(memPath)) {
        try {
          memory = readFileSync(memPath, 'utf8');
        } catch {
          memory = '';
        }
      } else if (agentStore) {
        memory = agentStore.getMemorySnapshot().memory ?? '';
      }
      sendJson(res, 200, { ok: true, profile, memory });
      return;
    }

    if (req.method === 'PUT' && url.pathname === '/api/user/profile') {
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const current = readUserProfile();
        const next: HumanUserProfile = {
          displayName:
            typeof body.displayName === 'string' && body.displayName.trim()
              ? body.displayName.trim().slice(0, 48)
              : current.displayName,
          role:
            typeof body.role === 'string' && body.role.trim()
              ? body.role.trim().slice(0, 48)
              : current.role,
          avatarColor:
            typeof body.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.avatarColor)
              ? body.avatarColor
              : current.avatarColor,
          ...(() => {
            const nextAvatar = sanitizeAvatarDataUrl(body.avatarDataUrl);
            if (nextAvatar === undefined) {
              return current.avatarDataUrl ? { avatarDataUrl: current.avatarDataUrl } : {};
            }
            return nextAvatar ? { avatarDataUrl: nextAvatar } : {};
          })(),
          bio: typeof body.bio === 'string' ? body.bio.slice(0, 600) : current.bio,
          preferences:
            typeof body.preferences === 'string'
              ? body.preferences.slice(0, 1200)
              : current.preferences,
          updatedAt: new Date().toISOString(),
        };
        const file = resolveUserProfilePath();
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(next, null, 2), 'utf8');
        sendJson(res, 200, { ok: true, profile: next });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'PUT' && url.pathname === '/api/user/memory') {
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const memory = typeof body.memory === 'string' ? body.memory.slice(0, 24_000) : '';
        const memPath = resolveUserMemoryPath();
        mkdirSync(dirname(memPath), { recursive: true });
        writeFileSync(memPath, memory, 'utf8');
        if (agentStore) {
          agentStore.updateMemory({ memory });
        }
        sendJson(res, 200, { ok: true, memory });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/space/thumb') {
      if (!currentSpaceState.spaceDir) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      const rel = url.searchParams.get('path') ?? '';
      if (!rel.trim()) {
        sendJson(res, 400, { ok: false, error: 'path query parameter is required' });
        return;
      }
      const rawW = Number(url.searchParams.get('w') ?? 360);
      const maxDim = Number.isFinite(rawW) ? Math.max(120, Math.min(720, Math.round(rawW))) : 360;
      try {
        const target = resolveSafeSpacePath(
          currentSpaceState.spaceDir,
          rel,
          getEffectiveSpaceRoots(),
        );
        if (!existsSync(target) || !statSync(target).isFile()) {
          sendJson(res, 404, { ok: false, error: 'File not found' });
          return;
        }
        const st = statSync(target);
        const etag = `"thumb-${Math.round(st.mtimeMs)}-${st.size}-${maxDim}"`;
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, { ETag: etag, 'Cache-Control': 'public, max-age=31536000, immutable' });
          res.end();
          return;
        }
        const ext = extname(target).toLowerCase();
        const SAFE_THUMB_EXTS = new Set([
          '.png',
          '.jpg',
          '.jpeg',
          '.webp',
          '.gif',
          '.bmp',
          '.tiff',
          '.tif',
          '.avif',
          '.ico',
        ]);
        if (!SAFE_THUMB_EXTS.has(ext)) {
          sendJson(res, 415, { ok: false, error: 'Unsupported thumbnail file type' });
          return;
        }
        const thumbCapable =
          process.platform === 'darwin' &&
          st.size > 48 * 1024 &&
          ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tiff', '.tif'].includes(ext);

        let servePath = target;
        let serveMime = lookupMimeType(target);
        if (thumbCapable) {
          const thumbDir = options.baseDataDir
            ? join(resolve(options.baseDataDir), 'thumb-cache')
            : join(osTmpdir(), 'hi0-thumb-cache');
          mkdirSync(thumbDir, { recursive: true });
          const hash = createHash('sha1')
            .update(`${target}:${Math.round(st.mtimeMs)}:${st.size}:${maxDim}`)
            .digest('hex');
          const outExt = ext === '.jpg' || ext === '.jpeg' ? 'jpg' : 'png';
          const cachedPath = join(thumbDir, `${hash}.${outExt}`);
          if (!existsSync(cachedPath)) {
            try {
              await execFileAsync('sips', ['-Z', String(maxDim), target, '--out', cachedPath], {
                timeout: 4_000,
              });
            } catch {
              // Fall back to original file
            }
          }
          if (existsSync(cachedPath)) {
            servePath = cachedPath;
            serveMime = outExt === 'jpg' ? 'image/jpeg' : 'image/png';
          }
        }
        const outStat = statSync(servePath);
        res.writeHead(200, {
          'Content-Type': serveMime,
          'Content-Length': outStat.size,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          ETag: etag,
          'Cache-Control': url.searchParams.has('t')
            ? 'public, max-age=31536000, immutable'
            : 'private, max-age=60',
        });
        createReadStream(servePath).pipe(res);
      } catch (err) {
        sendJson(res, 403, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/space/file') {
      if (!currentSpaceState.spaceDir) {
        sendJson(res, 404, { ok: false, error: 'Space directory is not configured' });
        return;
      }
      const rel = url.searchParams.get('path') ?? '';
      if (!rel.trim()) {
        sendJson(res, 400, { ok: false, error: 'path query parameter is required' });
        return;
      }
      try {
        const target = resolveSafeSpacePath(
          currentSpaceState.spaceDir,
          rel,
          getEffectiveSpaceRoots(),
        );
        if (!existsSync(target) || !statSync(target).isFile()) {
          sendJson(res, 404, { ok: false, error: 'File not found' });
          return;
        }
        const st = statSync(target);
        const wantDownload = url.searchParams.get('download') === '1';
        const etag = `"file-${Math.round(st.mtimeMs)}-${st.size}"`;
        if (!wantDownload && req.headers['if-none-match'] === etag) {
          res.writeHead(304, { ETag: etag, 'Cache-Control': 'private, max-age=30' });
          res.end();
          return;
        }
        const contentType = lookupMimeType(target);
        const fileExt = extname(target).toLowerCase();
        const isInteractiveHtml =
          fileExt === '.html' ||
          fileExt === '.htm' ||
          fileExt === '.xhtml' ||
          fileExt === '.mhtml' ||
          fileExt === '.mht' ||
          contentType.startsWith('text/html') ||
          contentType.startsWith('application/xhtml+xml');
        const isStaticMarkup =
          fileExt === '.svg' ||
          fileExt === '.svgz' ||
          fileExt === '.xml' ||
          fileExt === '.xsl' ||
          fileExt === '.xslt' ||
          contentType.startsWith('image/svg+xml') ||
          contentType.startsWith('application/xml') ||
          contentType.startsWith('text/xml');
        const isPdf = fileExt === '.pdf' || contentType.startsWith('application/pdf');
        const pdfFrameAncestors = frameAncestorsHeader ?? "frame-ancestors 'self'";
        const cspHeader = wantDownload
          ? undefined
          : isInteractiveHtml
            ? 'sandbox allow-scripts'
            : isStaticMarkup
              ? "default-src 'none'; sandbox"
              : isPdf
                ? `default-src 'none'; object-src 'self'; script-src 'none'; base-uri 'none'; form-action 'none'; ${pdfFrameAncestors}`
                : undefined;
        const safeDownloadName = basename(target).replace(/[\r\n"\\]/g, '_') || 'download';
        const asciiDownloadName = safeDownloadName.replace(/[^\x20-\x7e]/g, '_') || 'download';
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': st.size,
          'X-Content-Type-Options': 'nosniff',
          ...(wantDownload
            ? {
                'Content-Disposition': `attachment; filename="${asciiDownloadName}"; filename*=UTF-8''${encodeURIComponent(safeDownloadName)}`,
              }
            : {}),
          ...(cspHeader ? { 'Content-Security-Policy': cspHeader } : {}),
          ETag: etag,
          'Cache-Control':
            !wantDownload && url.searchParams.has('t')
              ? 'private, max-age=300'
              : 'no-store',
        });
        createReadStream(target).pipe(res);
      } catch (err) {
        sendJson(res, 403, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (
      url.pathname.startsWith('/api/agent/') &&
      url.pathname !== '/api/agent/preview.png' &&
      url.pathname !== '/api/agent/screenshot.png' &&
      url.pathname !== '/api/agent/stage' &&
      url.pathname !== '/api/agent/stage/focus' &&
      url.pathname !== '/api/agent/window-preview.png' &&
      url.pathname !== '/api/agent/handoff/resume'
    ) {
      if (demoMode && url.pathname.startsWith('/api/agent/vault')) {
        sendDemoModeLocked(res);
        return;
      }
      if (url.pathname.startsWith('/api/agent/vault')) {
        sendJson(res, 410, {
          ok: false,
          error:
            'Hi0 does not store or custody passwords by design. Use human_takeover for interactive sign-in.',
        });
        return;
      }
      if (!agentStore || !agentRunner || !oauthManager) {
        sendJson(res, 501, { ok: false, error: 'Built-in agent not configured' });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/state') {
        const q = url.searchParams.get('q');
        const messages = q && q.trim() ? agentStore.searchMessages(q) : agentStore.listMessages();
        sendJson(res, 200, {
          ok: true,
          status: agentRunner.getStatus(),
          config: agentStore.getPublicConfig(),
          messages,
          spaces: agentStore.listSpaces(),
          threads: agentStore.listThreads(),
          pendingApprovals: agentRunner.getApprovalGate().listPending(),
          handoff: agentRunner.getActiveHandoff(),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/config') {
        try {
          const body = await readJsonBody(req);
          const rawActive =
            typeof body.activeProvider === 'string' && isValidProviderId(body.activeProvider)
              ? (body.activeProvider as ProviderId)
              : undefined;
          const rawTarget =
            typeof body.providerId === 'string' && isValidProviderId(body.providerId)
              ? (body.providerId as ProviderId)
              : undefined;

          agentStore.updateConfig({
            ...(rawActive ? { activeProvider: rawActive } : {}),
            ...(rawTarget ? { providerId: rawTarget } : {}),
            ...(typeof body.name === 'string' ? { name: body.name } : {}),
            ...(typeof body.model === 'string' ? { model: body.model } : {}),
            ...(typeof body.apiKey === 'string' && body.apiKey.trim()
              ? { apiKey: body.apiKey }
              : {}),
            ...(body.clearApiKey === true ? { clearApiKey: true } : {}),
            ...(body.clearOAuth === true ? { clearOAuth: true } : {}),
            ...(typeof body.baseUrl === 'string' ? { baseUrl: body.baseUrl } : {}),
            ...(typeof body.persona === 'string' ? { persona: body.persona } : {}),
            ...(typeof body.memoryReflectModel === 'string'
              ? { memoryReflectModel: body.memoryReflectModel }
              : {}),
            ...(body.onboarding && typeof body.onboarding === 'object'
              ? (() => {
                  const prev = agentStore.getConfig().onboarding ?? {
                    completed: false,
                    completedAt: null,
                    userNickname: '',
                    selfCheckAnswers: {},
                  };
                  const rawOb = body.onboarding as Record<string, unknown>;
                  const completed =
                    typeof rawOb.completed === 'boolean' ? rawOb.completed : prev.completed;
                  return {
                    onboarding: {
                      completed,
                      completedAt: completed ? prev.completedAt ?? new Date().toISOString() : null,
                      userNickname:
                        typeof rawOb.userNickname === 'string' ? rawOb.userNickname : prev.userNickname,
                      selfCheckAnswers: prev.selfCheckAnswers,
                    },
                  };
                })()
              : {}),
          });
          const status = await agentRunner.notifyConfigUpdated();
          sendJson(res, 200, {
            ok: true,
            config: agentStore.getPublicConfig(),
            status,
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/onboarding') {
        try {
          const body = await readJsonBody(req);
          const rawAnswers =
            body.selfCheckAnswers && typeof body.selfCheckAnswers === 'object' && !Array.isArray(body.selfCheckAnswers)
              ? Object.fromEntries(
                  Object.entries(body.selfCheckAnswers as Record<string, unknown>)
                    .filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
                )
              : undefined;
          agentStore.completeOnboarding({
            ...(typeof body.name === 'string' ? { name: body.name } : {}),
            ...(typeof body.userNickname === 'string' ? { userNickname: body.userNickname } : {}),
            ...(rawAnswers ? { selfCheckAnswers: rawAnswers } : {}),
            ...(body.skipped === true ? { skipped: true } : {}),
          });
          const status = await agentRunner.notifyConfigUpdated();
          agentRunner.emitMemoryUpdated();
          sendJson(res, 200, {
            ok: true,
            config: agentStore.getPublicConfig(),
            status,
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/providers/probe') {
        try {
          const body = await readJsonBody(req);
          const providerId =
            typeof body.providerId === 'string' && isValidProviderId(body.providerId)
              ? (body.providerId as ProviderId)
              : agentStore.getConfig().activeProvider;
          const suppliedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
          const effectiveKey =
            suppliedKey || agentStore.resolveProviderApiKey(providerId).apiKey;
          const baseUrl =
            typeof body.baseUrl === 'string' && body.baseUrl.trim()
              ? body.baseUrl.trim()
              : agentStore.resolveProviderBaseUrl(providerId);
          const model =
            typeof body.model === 'string' && body.model.trim()
              ? body.model.trim()
              : agentStore.resolveProviderModel(providerId);
          const oauth = agentStore.resolveProviderOAuth(providerId);

          const result = await probeProvider({
            providerId,
            apiKey: effectiveKey,
            baseUrl,
            model,
            oauthCredentials: oauth,
          });
          if (result.refreshedCredentials && (providerId === 'codex' || providerId === 'grok')) {
            agentStore.updateProvider(providerId, { oauth: result.refreshedCredentials });
          }
          sendJson(res, 200, {
            ok: result.ok,
            providerId: result.providerId,
            models: result.models,
            latencyMs: result.latencyMs,
            ...(result.error ? { error: result.error } : {}),
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/oauth/start') {
        try {
          const body = await readJsonBody(req);
          const providerId = body.providerId;
          if (providerId !== 'codex' && providerId !== 'grok') {
            sendJson(res, 400, { ok: false, error: 'Unsupported OAuth provider' });
            return;
          }
          const started = await oauthManager.start(providerId);
          sendJson(res, 200, started);
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/oauth/finish') {
        try {
          const body = await readJsonBody(req);
          const flowId = typeof body.flowId === 'string' ? body.flowId : '';
          const callbackUrl = typeof body.callbackUrl === 'string' ? body.callbackUrl : '';
          const finished = await oauthManager.finish(flowId, callbackUrl);
          const status = await agentRunner.notifyConfigUpdated();
          sendJson(res, 200, {
            ...finished,
            config: agentStore.getPublicConfig(),
            status,
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/oauth/poll') {
        try {
          const body = await readJsonBody(req);
          const flowId = typeof body.flowId === 'string' ? body.flowId : '';
          const polled = await oauthManager.poll(flowId);
          if (polled.status === 'authorized') {
            const status = await agentRunner.notifyConfigUpdated();
            sendJson(res, 200, {
              ...polled,
              config: agentStore.getPublicConfig(),
              status,
            });
            return;
          }
          sendJson(res, 200, polled);
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/oauth/disconnect') {
        try {
          const body = await readJsonBody(req);
          const providerId = body.providerId;
          if (providerId !== 'codex' && providerId !== 'grok') {
            sendJson(res, 400, { ok: false, error: 'Unsupported OAuth provider' });
            return;
          }
          oauthManager.disconnect(providerId);
          const status = await agentRunner.notifyConfigUpdated();
          sendJson(res, 200, {
            ok: true,
            config: agentStore.getPublicConfig(),
            status,
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/messages') {
        try {
          const body = await readJsonBody(req);
          const content = typeof body.content === 'string' ? body.content : '';
          const dialogOpen = typeof body.dialogOpen === 'boolean' ? body.dialogOpen : undefined;
          const threadId = typeof body.threadId === 'string' && body.threadId.trim() ? body.threadId.trim() : undefined;
          const attachments = Array.isArray(body.attachments)
            ? (body.attachments as AgentAttachment[]).filter(
                (a) => a && typeof a === 'object' && typeof a.relPath === 'string' && typeof a.name === 'string',
              )
            : undefined;
          const result = await agentRunner.sendMessage(content, {
            dialogOpen,
            threadId,
            attachments,
          });
          if (content.trim()) {
            activeBuiltinTurn = {
              sessionId: threadId ? `hi0-chat:${threadId}` : 'hi0-builtin',
              turnId: result.userMessage?.id || `turn_${Date.now().toString(36)}`,
              turnTitle: content.trim().slice(0, 72),
            };
          }
          sendJson(res, 200, {
            ok: true,
            queued: result.queued,
            userMessage: result.userMessage,
            status: agentRunner.getStatus(),
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/upload') {
        try {
          const body = await readBinaryBody(req, MAX_UPLOAD_BYTES);
          const rawHeaderName = String(req.headers['x-file-name'] ?? 'attachment.bin');
          let decodedName = rawHeaderName;
          try {
            decodedName = decodeURIComponent(rawHeaderName);
          } catch {
            // Keep raw name
          }
          const attachment = agentStore.saveInputAttachment(decodedName, body);
          sendJson(res, 200, { ok: true, attachment });
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            sendJson(res, 413, { ok: false, error: '附件超过 25 MB 限制' });
            return;
          }
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/spaces') {
        sendJson(res, 200, {
          ok: true,
          spaces: agentStore.listSpaces(),
          threads: agentStore.listThreads(),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/spaces') {
        try {
          const body = await readJsonBody(req);
          const name = typeof body.name === 'string' ? body.name : '';
          const space = agentStore.createSpace(name);
          agentRunner.emitThreadsUpdated();
          sendJson(res, 200, {
            ok: true,
            space,
            spaces: agentStore.listSpaces(),
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/threads') {
        sendJson(res, 200, {
          ok: true,
          spaces: agentStore.listSpaces(),
          threads: agentStore.listThreads(),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/threads') {
        try {
          const body = await readJsonBody(req);
          const spaceId = typeof body.spaceId === 'string' ? body.spaceId : undefined;
          const title = typeof body.title === 'string' ? body.title : undefined;
          const thread = agentStore.createThread({ spaceId, title });
          agentRunner.emitThreadsUpdated();
          sendJson(res, 200, {
            ok: true,
            thread,
            threads: agentStore.listThreads(),
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (url.pathname.startsWith('/api/agent/threads/')) {
        const threadId = decodeURIComponent(url.pathname.slice('/api/agent/threads/'.length)).trim();
        if (req.method === 'GET') {
          const thread = agentStore.markThreadRead(threadId);
          if (!thread) {
            sendJson(res, 404, { ok: false, error: '专题会话不存在' });
            return;
          }
          agentRunner.emitThreadsUpdated();
          sendJson(res, 200, { ok: true, thread });
          return;
        }
        if (req.method === 'DELETE') {
          const deleted = agentStore.deleteThread(threadId);
          if (!deleted) {
            sendJson(res, 404, { ok: false, error: '专题会话不存在' });
            return;
          }
          agentRunner.emitThreadsUpdated();
          sendJson(res, 200, { ok: true, id: threadId, threads: agentStore.listThreads() });
          return;
        }
      }

      if (req.method === 'DELETE' && url.pathname === '/api/agent/messages') {
        await agentRunner.clearHistory();
        sendJson(res, 200, { ok: true, status: agentRunner.getStatus() });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/hi') {
        try {
          const body = await readJsonBody(req);
          const dialogOpen = typeof body.dialogOpen === 'boolean' ? body.dialogOpen : undefined;
          const result = agentRunner.triggerHiTap({ dialogOpen });
          sendJson(res, 200, {
            ok: true,
            queued: result.queued,
            turnId: result.turnId,
            status: agentRunner.getStatus(),
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/cancel') {
        await agentRunner.cancel();
        sendJson(res, 200, { ok: true, status: agentRunner.getStatus() });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/compact') {
        try {
          const result = await agentRunner.compact();
          sendJson(res, result.ok ? 200 : 400, {
            ...result,
            status: agentRunner.getStatus(),
          });
        } catch (err) {
          sendJson(res, 500, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/read') {
        try {
          const body = await readJsonBody(req);
          const open = typeof body.dialogOpen === 'boolean' ? body.dialogOpen : true;
          agentRunner.setDialogOpen(open);
          sendJson(res, 200, { ok: true, status: agentRunner.getStatus() });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/avatar') {
        const avatar = agentStore.getAvatar();
        if (!avatar) {
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': avatar.mime,
          'Cache-Control': 'no-store',
        });
        createReadStream(avatar.path).pipe(res);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/avatar') {
        try {
          const body = await readBinaryBody(req, MAX_AVATAR_BYTES);
          const contentType = String(req.headers['content-type'] ?? '');
          const saved = await agentStore.saveAvatar(body, contentType);
          const status = agentRunner.notifyAvatarUpdated();
          sendJson(res, 200, { ok: true, ...saved, status });
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            sendJson(res, 413, { ok: false, error: 'Avatar exceeds 15 MB limit' });
            return;
          }
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'DELETE' && url.pathname === '/api/agent/avatar') {
        agentStore.clearAvatar();
        const status = agentRunner.notifyAvatarUpdated();
        sendJson(res, 200, { ok: true, status });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/memory') {
        sendJson(res, 200, { ok: true, ...agentStore.getMemorySnapshot() });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/memory') {
        try {
          const body = await readJsonBody(req);
          const snap = agentStore.updateMemory({
            ...(typeof body.identity === 'string' ? { identity: body.identity } : {}),
            ...(typeof body.memory === 'string' ? { memory: body.memory } : {}),
          });
          const status = await agentRunner.notifyConfigUpdated();
          agentRunner.emitMemoryUpdated();
          sendJson(res, 200, { ok: true, ...snap, status });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/memory/cards') {
        const scope = url.searchParams.get('scope') || 'all';
        const includeInactive = url.searchParams.get('includeInactive') === '1';
        const soulUser = agentStore.memoryEngine.getSoulAndUser();
        const cards = agentStore.memoryEngine.listCards({ scope, includeInactive });
        sendJson(res, 200, {
          ok: true,
          soul: soulUser.soul,
          user: soulUser.user,
          rootDir: soulUser.rootDir,
          cards,
          stats: agentStore.memoryEngine.getStats(),
          revision: agentStore.memoryEngine.getRevision(),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/memory/cards') {
        try {
          const body = await readJsonBody(req);
          const title = typeof body.title === 'string' ? body.title : '';
          const content = typeof body.content === 'string' ? body.content : '';
          const rawKind = typeof body.kind === 'string' ? body.kind : 'fact';
          const allowedKinds: MemoryCardKind[] = ['constraint', 'preference', 'relational', 'fact', 'foresight'];
          const kind: MemoryCardKind = allowedKinds.includes(rawKind as MemoryCardKind)
            ? (rawKind as MemoryCardKind)
            : 'fact';
          const scope = typeof body.scope === 'string' && body.scope.trim() ? body.scope.trim() : 'global';
          const pinned = typeof body.pinned === 'boolean' ? body.pinned : kind === 'constraint';
          const resCard = agentStore.memoryEngine.rememberCard({
            title,
            content,
            kind,
            scope,
            provenance: 'user_confirmed',
            pinned,
          });
          if (!resCard.ok) {
            sendJson(res, 400, { ok: false, error: resCard.blockedReason ?? '无法保存记忆卡片' });
            return;
          }
          agentRunner.emitMemoryUpdated();
          sendJson(res, 200, {
            ok: true,
            card: resCard.card,
            receipt: resCard.receipt,
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (url.pathname.startsWith('/api/agent/memory/cards/')) {
        const cardId = decodeURIComponent(url.pathname.slice('/api/agent/memory/cards/'.length)).trim();
        if (req.method === 'PATCH') {
          try {
            const body = await readJsonBody(req);
            const allowedKinds: MemoryCardKind[] = ['constraint', 'preference', 'relational', 'fact', 'foresight'];
            const nextKind =
              typeof body.kind === 'string' && allowedKinds.includes(body.kind as MemoryCardKind)
                ? (body.kind as MemoryCardKind)
                : undefined;
            const updated = agentStore.memoryEngine.updateCardByUser(cardId, {
              ...(typeof body.title === 'string' ? { title: body.title } : {}),
              ...(typeof body.content === 'string' ? { content: body.content } : {}),
              ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
              ...(nextKind ? { kind: nextKind } : {}),
            });
            if (!updated) {
              sendJson(res, 404, { ok: false, error: '记忆卡片不存在' });
              return;
            }
            agentRunner.emitMemoryUpdated();
            sendJson(res, 200, { ok: true, card: updated });
          } catch (err) {
            sendJson(res, 400, { ok: false, error: (err as Error).message });
          }
          return;
        }
        if (req.method === 'DELETE') {
          const forgot = agentStore.memoryEngine.forgetCard(cardId);
          if (!forgot.ok) {
            sendJson(res, 404, { ok: false, error: '记忆卡片不存在' });
            return;
          }
          agentRunner.emitMemoryUpdated();
          sendJson(res, 200, { ok: true, card: forgot.card, receipt: forgot.receipt });
          return;
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/memory/soul') {
        try {
          const body = await readJsonBody(req);
          const updated = agentStore.memoryEngine.updateSoulAndUser({
            ...(typeof body.soul === 'string' ? { soul: body.soul } : {}),
            ...(typeof body.user === 'string' ? { user: body.user } : {}),
          });
          const status = await agentRunner.notifyConfigUpdated();
          agentRunner.emitMemoryUpdated();
          sendJson(res, 200, { ok: true, ...updated, status });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/memory/undo') {
        try {
          const body = await readJsonBody(req);
          const receipt = body.receipt as MemoryReceipt | undefined;
          if (!receipt || typeof receipt.cardId !== 'string' || typeof receipt.action !== 'string') {
            sendJson(res, 400, { ok: false, error: '无效的撤销回执' });
            return;
          }
          const undone = agentStore.memoryEngine.undoReceipt(receipt);
          agentRunner.emitMemoryUpdated();
          sendJson(res, 200, { ok: true, undone });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/memory/clear') {
        try {
          agentStore.memoryEngine.clearAllMemoriesKeepingSoul();
          const status = await agentRunner.notifyConfigUpdated();
          agentRunner.emitMemoryUpdated();
          sendJson(res, 200, { ok: true, status });
        } catch (err) {
          sendJson(res, 500, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/memory/open-folder') {
        try {
          agentStore.memoryEngine.ensureInitialized();
          await openInFinder([agentStore.memoryEngine.rootDir]);
          sendJson(res, 200, { ok: true, path: agentStore.memoryEngine.rootDir });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/skills') {
        const loaded = await agentStore.loadSkills();
        sendJson(res, 200, {
          ok: true,
          skillsDir: loaded.skillsDir,
          skills: loaded.skills,
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/reminders') {
        const scheduler = agentRunner.getReminderScheduler();
        sendJson(res, 200, {
          ok: true,
          reminders: scheduler.list(),
          remindersPath: scheduler.remindersPath,
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/reminders') {
        try {
          const body = await readJsonBody(req);
          const scheduler = agentRunner.getReminderScheduler();
          const id = typeof body.id === 'string' ? body.id.trim() : '';
          const rawSchedule =
            body.schedule && typeof body.schedule === 'object'
              ? (body.schedule as Record<string, unknown>)
              : body;
          const inferredKind =
            rawSchedule.kind === 'once' || rawSchedule.kind === 'interval'
              ? rawSchedule.kind
              : typeof rawSchedule.runAt === 'string' && rawSchedule.runAt.trim()
                ? 'once'
                : typeof rawSchedule.everyMinutes === 'number' && Number.isFinite(rawSchedule.everyMinutes)
                  ? 'interval'
                  : undefined;
          const schedule: ReminderSchedule | undefined =
            inferredKind === 'once'
              ? { kind: 'once', runAt: String(rawSchedule.runAt ?? '') }
              : inferredKind === 'interval'
                ? { kind: 'interval', everyMinutes: Number(rawSchedule.everyMinutes) }
                : undefined;

          if (id) {
            const updated = scheduler.update(id, {
              ...(typeof body.title === 'string' ? { title: body.title } : {}),
              ...(typeof body.prompt === 'string' ? { prompt: body.prompt } : {}),
              ...(schedule ? { schedule } : {}),
              ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
            });
            if (!updated) {
              sendJson(res, 404, { ok: false, error: 'Reminder not found' });
              return;
            }
            sendJson(res, 200, {
              ok: true,
              reminder: updated,
              reminders: scheduler.list(),
            });
            return;
          }

          if (!schedule) {
            sendJson(res, 400, { ok: false, error: 'Reminder schedule is required' });
            return;
          }
          const created = scheduler.add({
            title: typeof body.title === 'string' ? body.title : '',
            prompt: typeof body.prompt === 'string' ? body.prompt : '',
            schedule,
            ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
          });
          sendJson(res, 200, {
            ok: true,
            reminder: created,
            reminders: scheduler.list(),
          });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'DELETE' && url.pathname === '/api/agent/reminders') {
        try {
          const scheduler = agentRunner.getReminderScheduler();
          let id = url.searchParams.get('id')?.trim() ?? '';
          if (!id) {
            const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
            id = typeof body.id === 'string' ? body.id.trim() : '';
          }
          if (!id) {
            sendJson(res, 400, { ok: false, error: 'Reminder id is required' });
            return;
          }
          const removed = scheduler.remove(id);
          if (!removed) {
            sendJson(res, 404, { ok: false, error: 'Reminder not found' });
            return;
          }
          sendJson(res, 200, { ok: true, id, reminders: scheduler.list() });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/mcp') {
        const servers = agentRunner.getMcpManager().list();
        sendJson(res, 200, { ok: true, servers });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/mcp') {
        try {
          const body = await readJsonBody(req);
          const mcp = agentRunner.getMcpManager();
          const id = typeof body.id === 'string' ? body.id.trim() : '';
          const hasEnabled = typeof body.enabled === 'boolean';
          const hasName = typeof body.name === 'string';
          const hasTransport = typeof body.transport === 'string';

          if (id && hasEnabled && !hasName && !hasTransport) {
            const updated = await mcp.setEnabled(id, body.enabled as boolean);
            if (!updated) {
              sendJson(res, 404, { ok: false, error: 'MCP server not found' });
              return;
            }
            sendJson(res, 200, { ok: true, server: updated, servers: mcp.list() });
            return;
          }

          if (id && hasEnabled) {
            const existing = mcp.list().find((s) => s.id === id);
            const nextArgs = Array.isArray(body.args) ? body.args.map(String) : [];
            const sameConfig =
              existing &&
              existing.name === String(body.name ?? '') &&
              existing.transport === body.transport &&
              (existing.url ?? '') === (typeof body.url === 'string' ? body.url : '') &&
              (existing.command ?? '') === (typeof body.command === 'string' ? body.command : '') &&
              JSON.stringify(existing.args ?? []) === JSON.stringify(nextArgs);
            if (sameConfig) {
              const updated = await mcp.setEnabled(id, body.enabled as boolean);
              sendJson(res, 200, { ok: true, server: updated, servers: mcp.list() });
              return;
            }
          }

          const transport =
            body.transport === 'stdio' ? 'stdio' : body.transport === 'http' ? 'http' : null;
          if (!transport) {
            sendJson(res, 400, { ok: false, error: "MCP transport must be 'http' or 'stdio'" });
            return;
          }
          const headers =
            body.headers && typeof body.headers === 'object' && !Array.isArray(body.headers)
              ? (Object.fromEntries(
                  Object.entries(body.headers as Record<string, unknown>).filter(
                    (entry): entry is [string, string] => typeof entry[1] === 'string',
                  ),
                ) as Record<string, string>)
              : undefined;
          const server = mcp.add({
            ...(id ? { id } : {}),
            name: typeof body.name === 'string' ? body.name : '',
            transport,
            ...(typeof body.url === 'string' ? { url: body.url } : {}),
            ...(headers ? { headers } : {}),
            ...(typeof body.command === 'string' ? { command: body.command } : {}),
            ...(Array.isArray(body.args) ? { args: body.args.map(String) } : {}),
            ...(hasEnabled ? { enabled: body.enabled as boolean } : {}),
          });
          sendJson(res, 200, { ok: true, server, servers: mcp.list() });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/mcp/test') {
        try {
          const body = await readJsonBody(req);
          const id = typeof body.id === 'string' ? body.id.trim() : '';
          if (!id) {
            sendJson(res, 400, { ok: false, error: 'MCP server id is required' });
            return;
          }
          const mcp = agentRunner.getMcpManager();
          if (!mcp.list().some((s) => s.id === id)) {
            sendJson(res, 404, { ok: false, error: `MCP server not found: ${id}` });
            return;
          }
          const result = await mcp.test(id);
          sendJson(res, 200, result);
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'DELETE' && url.pathname === '/api/agent/mcp') {
        try {
          const mcp = agentRunner.getMcpManager();
          let id = url.searchParams.get('id')?.trim() ?? '';
          if (!id) {
            const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
            id = typeof body.id === 'string' ? body.id.trim() : '';
          }
          if (!id) {
            sendJson(res, 400, { ok: false, error: 'MCP server id is required' });
            return;
          }
          const removed = await mcp.remove(id);
          if (!removed) {
            sendJson(res, 404, { ok: false, error: 'MCP server not found' });
            return;
          }
          sendJson(res, 200, { ok: true, id, servers: mcp.list() });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/approvals') {
        const gate = agentRunner.getApprovalGate();
        sendJson(res, 200, {
          ok: true,
          policyMode: gate.getPolicyMode(),
          pending: gate.listPending(),
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/approvals/policy') {
        try {
          const body = await readJsonBody(req);
          if (
            body.mode !== 'strict' &&
            body.mode !== 'permissive' &&
            body.mode !== 'full-access'
          ) {
            sendJson(res, 400, {
              ok: false,
              error: "mode must be 'full-access', 'permissive', or 'strict'",
            });
            return;
          }
          const policyMode = agentRunner.getApprovalGate().setPolicyMode(body.mode);
          sendJson(res, 200, { ok: true, policyMode });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/agent/approvals/resolve') {
        try {
          const body = await readJsonBody(req);
          const id = typeof body.id === 'string' ? body.id.trim() : '';
          const decision = body.decision;
          if (!id) {
            sendJson(res, 400, { ok: false, error: 'Approval id is required' });
            return;
          }
          if (decision !== 'approve' && decision !== 'deny') {
            sendJson(res, 400, { ok: false, error: "decision must be 'approve' or 'deny'" });
            return;
          }
          const resolved = agentRunner.getApprovalGate().resolve(id, decision);
          if (!resolved) {
            sendJson(res, 404, { ok: false, error: 'Approval request not found' });
            return;
          }
          sendJson(res, 200, { ok: true, id, decision });
        } catch (err) {
          sendJson(res, 400, { ok: false, error: (err as Error).message });
        }
        return;
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/agent/handoff/resume') {
      try {
        const body = await readJsonBody(req);
        const note = typeof body.note === 'string' ? body.note : undefined;
        const requestedMode = body.mode === 'external_ready' ? 'external_ready' : 'builtin_resumed';
        const snap = arbiter.getSnapshot();
        const hasBuiltinHandoff = Boolean(agentRunner?.getActiveHandoff());
        if (requestedMode === 'external_ready' && !hasBuiltinHandoff) {
          const clientId = snap.controllerClientId ?? lastHumanClientId;
          if (hasWaitingExternalTakeover()) {
            // An external MCP agent (e.g. Grok Build / Claude Code / Codex / Cursor) is
            // actively awaiting human_takeover: wipe guest clipboard first, return control,
            // and immediately wake the blocked tool call so it resumes seamlessly.
            const { clipboardCleared } = await performHumanHandback(clientId, true, note);
            sendJson(res, 200, {
              ok: true,
              mode: 'external_resumed',
              clipboardCleared,
              control: arbiter.getSnapshot(),
            });
          } else {
            // Non-blocking external takeover (agent already ended its turn): wipe guest
            // clipboard and unlock desktop so its next MCP call seamlessly acquires control.
            const clipboardCleared = await wipeGuestClipboard();
            if (snap.state === 'AWAITING_HUMAN' || (snap.state === 'HUMAN_TAKEOVER' && snap.locked)) {
              arbiter.takeover(clientId, { locked: false });
              broadcastControlEvent(makeStateEvent());
            }
            sendJson(res, 200, {
              ok: true,
              mode: 'external_ready',
              clipboardCleared,
              control: arbiter.getSnapshot(),
            });
          }
        } else {
          const clipboardCleared = await wipeGuestClipboard();
          if (snap.state === 'HUMAN_TAKEOVER' || snap.state === 'AWAITING_HUMAN') {
            const clientId = snap.controllerClientId ?? lastHumanClientId;
            arbiter.handback(clientId, { clearClipboard: true });
            if (shadow) {
              void shadow.ensureConnected().catch(() => null);
            }
            broadcastControlEvent(makeStateEvent());
          }
          if (hasWaitingExternalTakeover()) {
            resolveHandbackWaiters({ handedBack: true, note, clipboardCleared });
          }
          await agentRunner?.resumeFromHandoff(note);
          sendJson(res, 200, {
            ok: true,
            mode: 'builtin_resumed',
            clipboardCleared,
            control: arbiter.getSnapshot(),
          });
        }
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }


    if (req.method === 'POST' && url.pathname === '/api/stage/viewport') {
      try {
        const body = await readJsonBody(req);
        const width = typeof body.width === 'number' ? body.width : Number(body.width);
        const height = typeof body.height === 'number' ? body.height : Number(body.height);
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
          sendJson(res, 400, { ok: false, error: 'width and height must be positive numbers' });
          return;
        }
        // Prevent narrow side-pane preview tabs (<1024px wide) from crushing the Agent desktop viewport
        const safeW = Math.max(1024, width);
        const safeH = Math.max(640, height);
        shadow?.setViewport(safeW, safeH);
        sendJson(res, 200, {
          ok: true,
          viewport: shadow?.getViewport() ?? { width: Math.round(safeW), height: Math.round(safeH) },
        });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/agent/stage') {
      const fallbackViewport = shadow?.getViewport() ?? { width: 1280, height: 800 };
      if (!shadow || arbiter.getSnapshot().state !== 'AGENT_CONTROL') {
        sendJson(res, 200, {
          ok: true,
          active: false,
          viewport: fallbackViewport,
          focusedKey: null,
          commitSeq: 0,
          windows: [],
        });
        return;
      }
      try {
        await shadow.ensureConnected();
        const snap = shadow.getStageSnapshot();
        sendJson(res, 200, {
          ok: true,
          active: true,
          viewport: snap?.viewport ?? fallbackViewport,
          focusedKey: snap?.focusedKey ?? null,
          commitSeq: snap?.commitSeq ?? 0,
          windows: snap?.windows ?? [],
        });
      } catch {
        sendJson(res, 200, {
          ok: true,
          active: false,
          viewport: fallbackViewport,
          focusedKey: null,
          commitSeq: 0,
          windows: [],
        });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/windows/layout') {
      const data = shadow?.getManualWindowLayouts() ?? {
        viewport: { width: 1280, height: 800 },
        windows: [],
      };
      sendJson(res, 200, { ok: true, ...data });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/agent/stage/focus') {
      if (!shadow || arbiter.getSnapshot().state !== 'AGENT_CONTROL') {
        sendJson(res, 409, { ok: false, error: 'Agent control is not active' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const key = typeof body.key === 'string' ? body.key.trim() : '';
        if (!key) {
          sendJson(res, 400, { ok: false, error: 'key is required' });
          return;
        }
        await shadow.ensureConnected();
        shadow.arrangeStrip(key);
        const snap = shadow.getStageSnapshot();
        sendJson(res, 200, { ok: true, ...(snap ?? {}) });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: (err as Error).message });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/agent/window-preview.png') {
      if (!shadow || arbiter.getSnapshot().state !== 'AGENT_CONTROL') {
        res.writeHead(204);
        res.end();
        return;
      }
      const key = url.searchParams.get('key')?.trim() ?? '';
      if (!key) {
        res.writeHead(400);
        res.end();
        return;
      }
      try {
        await shadow.ensureConnected();
        const png = await shadow.getWindowPreviewPng(key);
        if (!png) {
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': png.length,
          'Cache-Control': 'no-store',
        });
        res.end(png);
      } catch {
        res.writeHead(204);
        res.end();
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/agent/screenshot.png') {
      if (!shadow) {
        sendJson(res, 404, { ok: false, error: '当前没有运行中的桌面画面可截取' });
        return;
      }
      try {
        await shadow.ensureConnected(3000);
        const png = await shadow.getPreviewPng();
        if (!png || png.length === 0) {
          sendJson(res, 404, { ok: false, error: '当前桌面没有打开的应用窗口可截取' });
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': png.length,
          'Cache-Control': 'no-store',
        });
        res.end(png);
      } catch {
        sendJson(res, 503, { ok: false, error: '暂时无法获取桌面截图，请稍后重试' });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/agent/preview.png') {
      if (!shadow || arbiter.getSnapshot().state !== 'AGENT_CONTROL') {
        res.writeHead(204);
        res.end();
        return;
      }
      try {
        await shadow.ensureConnected();
        const png = await shadow.getPreviewPng();
        if (!png) {
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': png.length,
          'Cache-Control': 'no-store',
        });
        res.end(png);
      } catch {
        res.writeHead(204);
        res.end();
      }
      return;
    }

    if (staticDir && req.method === 'GET') {
      const reqPath = url.pathname === '/' ? '/index.html' : url.pathname;
      const safeRel = normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = join(staticDir, safeRel);
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = join(staticDir, 'index.html');
      }
      if (existsSync(filePath)) {
        const ext = extname(filePath);
        const cacheControl =
          ext === '.html'
            ? 'no-store'
            : safeRel.startsWith('assets/')
              ? 'public, max-age=31536000, immutable'
              : 'no-cache';
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
          'Cache-Control': cacheControl,
          'X-Content-Type-Options': 'nosniff',
          ...(ext === '.html'
            ? frameAncestorsHeader
              ? {
                  'Content-Security-Policy': frameAncestorsHeader,
                }
              : {
                  'X-Frame-Options': 'DENY',
                  'Content-Security-Policy': "frame-ancestors 'none'",
                }
            : {}),
        });
        createReadStream(filePath).pipe(res);
        return;
      }
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  };

  const httpServer = createServer((req, res) => {
    void handleHttpRequest(req, res).catch((err) => {
      const e = err as Error & { statusCode?: number };
      const status =
        typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 600
          ? e.statusCode
          : err instanceof SyntaxError
            ? 400
            : 500;
      if (!res.headersSent) {
        sendJson(res, status, { ok: false, error: e?.message || 'Internal server error' });
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  });

  const controlWss = new WebSocketServer({ noServer: true });
  const displayWss = new WebSocketServer({ noServer: true });
  const agentWss = new WebSocketServer({ noServer: true });
  const activityWss = new WebSocketServer({ noServer: true });

  activityWss.on('connection', (ws) => {
    ws.on('error', () => {
      activityClients.delete(ws);
    });
    activityClients.add(ws);
    const wsRoot = currentSpaceState.spaceDir || options.workspaceDir;
    ws.send(
      JSON.stringify({
        type: 'activity.snapshot',
        entries: activityLog,
        recentOutputs: listOutputsWithOwners(wsRoot),
        recentClients: listRecentClients(),
        pendingFolderLinkRequests: listPendingFolderLinkRequests(),
        liveHierarchies: traceRecorderRef?.getLiveHierarchies() ?? [],
        shellRuns: shellRuns.listRuns(),
      } satisfies ActivityStreamEvent),
    );
    ws.on('close', () => {
      activityClients.delete(ws);
    });
  });

  agentWss.on('connection', (ws) => {
    ws.on('error', () => {
      agentClients.delete(ws);
    });
    agentClients.add(ws);
    if (agentRunner) {
      ws.send(JSON.stringify({ type: 'agent.status', status: agentRunner.getStatus() } satisfies AgentStreamEvent));
      for (const request of agentRunner.getApprovalGate().listPending()) {
        ws.send(JSON.stringify({ type: 'agent.approval.requested', request } satisfies AgentStreamEvent));
      }
      const handoff = agentRunner.getActiveHandoff();
      if (handoff?.active) {
        ws.send(JSON.stringify({ type: 'agent.handoff', ...handoff } satisfies AgentStreamEvent));
      }
    }
    ws.on('close', () => {
      agentClients.delete(ws);
    });
  });

  controlWss.on('connection', (ws) => {
    ws.on('error', () => {
      controlClients.delete(ws);
    });
    controlClients.add(ws);
    ws.send(JSON.stringify(makeStateEvent()));

    ws.on('message', async (raw) => {
      try {
        const parsed = HubClientCommandSchema.parse(JSON.parse(raw.toString('utf8')));
        if (parsed.type === 'control.takeover') {
          performHumanTakeover(parsed.clientId, parsed.locked);
        } else if (parsed.type === 'control.handback') {
          await performHumanHandback(parsed.clientId, parsed.clearClipboard);
        } else if (parsed.type === 'control.pause') {
          shadow?.disconnect();
          abortActiveCodeModeRuns();
          shellRuns.cancelAllRunning();
          if (hasWaitingExternalTakeover()) {
            resolveHandbackWaiters({ handedBack: false, cancelled: true, clipboardCleared: false });
          }
          arbiter.pause();
          broadcastControlEvent(makeStateEvent());
        } else if (parsed.type === 'control.resume') {
          arbiter.resume();
          if (shadow) {
            void shadow.ensureConnected().catch(() => null);
          }
          broadcastControlEvent(makeStateEvent());
        } else if (parsed.type === 'session.reset' && options.vm) {
          if (demoMode) {
            ws.send(
              JSON.stringify({
                type: 'error',
                message: 'Session reset is disabled in online demo mode.',
              }),
            );
            return;
          }
          options.bootstrap?.setVmReconfiguring?.(true);
          try {
            await options.vm.reset();
          } finally {
            options.bootstrap?.setVmReconfiguring?.(false);
          }
          broadcastControlEvent(makeStateEvent());
        }
      } catch (err) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'error',
              message: (err as Error).message,
            }),
          );
        }
      }
    });

    ws.on('close', () => {
      controlClients.delete(ws);
    });
  });

  displayWss.on('connection', (clientWs, req) => {
    clientWs.on('error', () => {
      // Handled gracefully by DisplayMux close lifecycle
    });
    let reqUrl: URL;
    try {
      reqUrl = new URL(req.url ?? '/ws/display', `http://${host}:${actualPort ?? port}`);
    } catch {
      clientWs.close(1008, 'Malformed display WebSocket URL');
      return;
    }
    const clientId = reqUrl.searchParams.get('clientId') ?? 'local-console';
    if (clientId === SHADOW_CLIENT_ID) {
      const providedShadowToken = reqUrl.searchParams.get('shadowToken');
      if (!isValidShadowAuthToken(providedShadowToken)) {
        clientWs.close(1008, 'Unauthorized shadow viewer clientId');
        return;
      }
    }
    displayMux.attachViewer(clientWs, clientId);
  });

  httpServer.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {
      // Prevent unhandled socket errors from crashing Hub
    });
    // Route WebSocket upgrades (e.g. Vite / Next.js HMR) for `<name|port>.hi0.localhost` directly to guest dev server
    if (!demoMode) {
      const portlessTarget = parsePortlessHost(req.headers.host);
      if (portlessTarget) {
        void devPortProxy.handlePortlessUpgrade(req, socket, head, portlessTarget);
        return;
      }
    }

    if (
      !isAllowedHost(req.headers.host, extraAllowedHosts) ||
      !isAllowedOrigin(req.headers.origin, actualPort ?? port, extraAllowedOrigins)
    ) {
      console.error(
        `[hi0-hub] WS upgrade rejected 403 host=${String(req.headers.host)} origin=${String(req.headers.origin)}`,
      );
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    let url: URL;
    try {
      url = new URL(req.url ?? '/', `http://${host}:${actualPort ?? port}`);
    } catch {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    if (url.pathname === '/ws/control') {
      console.log(`[hi0-hub] WS upgrade /ws/control origin=${String(req.headers.origin)}`);
      controlWss.handleUpgrade(req, socket, head, (ws) => {
        controlWss.emit('connection', ws, req);
      });
      return;
    }
    if (url.pathname === '/ws/display') {
      console.log(`[hi0-hub] WS upgrade /ws/display origin=${String(req.headers.origin)}`);
      displayWss.handleUpgrade(req, socket, head, (ws) => {
        displayWss.emit('connection', ws, req);
      });
      return;
    }
    if (url.pathname === '/ws/agent') {
      console.log(`[hi0-hub] WS upgrade /ws/agent origin=${String(req.headers.origin)}`);
      agentWss.handleUpgrade(req, socket, head, (ws) => {
        agentWss.emit('connection', ws, req);
      });
      return;
    }
    if (url.pathname === '/ws/activity') {
      console.log(`[hi0-hub] WS upgrade /ws/activity origin=${String(req.headers.origin)}`);
      activityWss.handleUpgrade(req, socket, head, (ws) => {
        activityWss.emit('connection', ws, req);
      });
      return;
    }

    socket.destroy();
  });

  await new Promise<void>((resolveListen) => {
    httpServer.listen(port, host, resolveListen);
  });

  const addr = httpServer.address();
  actualPort = typeof addr === 'object' && addr ? addr.port : port;

  if (shadow) {
    // Route ShadowCompositor through DisplayMux with per-process secret token so external clients cannot spoof __hi0_shadow__.
    shadow.setUpstreamWsUrl(
      `ws://${host}:${actualPort}/ws/display?clientId=${SHADOW_CLIENT_ID}&shadowToken=${shadowAuthSecret}`,
    );
  }

  if (!demoMode && dockerRelay.isEnabled()) {
    void dockerRelay.ensureStarted().catch(() => false);
  }

  return {
    host,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    arbiter,
    agentRunner,
    requestHumanHandoff,
    async close() {
      demoDirector?.stop();
      abortActiveCodeModeRuns();
      clearExternalAgentIdleTimer();
      resolveHandbackWaiters({ handedBack: false, cancelled: true, clipboardCleared: false });
      for (const pending of pendingFolderLinkRequests.values()) {
        clearTimeout(pending.timer);
        pending.resolve({ approved: false, error: 'Hub server closing' });
      }
      pendingFolderLinkRequests.clear();
      shellRuns.dispose();
      mcpRuntime.close();
      await devPortProxy.close();
      await dockerRelay.stop();
      await hostFsRelay.stop();
      await traceRecorder.flush();
      await agentRunner?.close();
      shadow?.disconnect();
      displayMux.close();
      for (const client of agentClients) client.close();
      for (const client of controlClients) client.close();
      for (const client of activityClients) client.close();
      agentWss.close();
      controlWss.close();
      displayWss.close();
      activityWss.close();
      httpServer.closeIdleConnections?.();
      httpServer.closeAllConnections?.();
      await new Promise<void>((resolveClose, rejectClose) => {
        httpServer.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    },
  };
}
