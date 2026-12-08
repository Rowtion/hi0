import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, posix } from 'node:path';
import type {
  ActionTier,
  ActivityHighlightKind,
  ActivityHighlightPoint,
  ActivitySummaryI18n,
  ErrorCode,
  McpToolName,
} from '@hi0/protocol';
import type { VisualTracePhase, VisualTracePhaseKind, VisualTracePlan } from './trace-phases.js';
import type { ShellRunRecord, ShellRunStatus } from './shell-stream.js';

export type { ShellRunRecord, ShellRunStatus };

export interface ActivityLiveHierarchy {
  /** Top-level User / Agent identity perspective */
  userId?: string;
  userDisplayName?: string;
  userColor?: string;
  client: string;
  /** L1 Session layer */
  sessionId?: string;
  traceId: string;
  traceTitle: string;
  traceSource: 'explicit' | 'declared' | 'inferred';
  /** L2 Turn / Subtask layer */
  turnId: string;
  turnIndex: number;
  turnTitle: string;
  turnStartedAt: number;
  turnElapsedMs: number;
  turnStatus: 'running' | 'ok' | 'error' | 'blocked';
  plan?: VisualTracePlan;
  /** L3 Aggregated Semantic Phases (default Dynamic Island milestone rows) */
  phases: VisualTracePhase[];
  activePhaseId?: string;
  /** L4 Raw Step count (drill-down via GET /api/traces/:id or entry.phaseId) */
  stepCount: number;
}

export interface ActivityHighlight {
  x: number;
  y: number;
  width: number;
  height: number;
  space: 'viewport_logical';
  kind?: ActivityHighlightKind;
  from?: ActivityHighlightPoint;
  to?: ActivityHighlightPoint;
  points?: ActivityHighlightPoint[];
  durationMs?: number;
}

export interface ActivityEntry {
  actionId: string;
  client: string;
  userId?: string;
  userDisplayName?: string;
  userColor?: string;
  /** 4-tier execution hierarchy metadata for Dynamic Island (Session -> Turn -> Phase -> Step). */
  sessionId?: string;
  traceId?: string;
  traceTitle?: string;
  turnId?: string;
  turnTitle?: string;
  traceSource?: 'explicit' | 'declared' | 'inferred';
  phaseId?: string;
  phaseKind?: VisualTracePhaseKind;
  phaseTitle?: string;
  phaseStepCount?: number;
  phaseElapsedMs?: number;
  planStepIndex?: number;
  planTotalSteps?: number;
  tier: ActionTier;
  tool: McpToolName;
  summary: string;
  summaryI18n?: ActivitySummaryI18n;
  command?: string;
  cwd?: string;
  savedPath?: string;
  strokeCount?: number;
  status: 'running' | 'ok' | 'error' | 'blocked';
  startedAt: number;
  finishedAt?: number;
  elapsedMs?: number;
  exitCode?: number;
  errorCode?: ErrorCode;
  errorMessage?: string;
  outputTail: string;
  workspaceDiff?: string[];
  highlight?: ActivityHighlight;
}

export interface OutputOwnerInfo {
  userId: string;
  displayName: string;
  color: string;
}

export interface WorkspaceOutputItem {
  path: string;
  name: string;
  /** Human-readable deliverable title declared by the Agent (e.g. "太阳系交互网页") */
  title?: string;
  area: 'out' | 'downloads' | 'user';
  size: number;
  /** First time this deliverable was declared (ms epoch) */
  createdAtMs?: number;
  mtimeMs: number;
  isDirectory: boolean;
  ownerUserId?: string;
  ownerDisplayName?: string;
  ownerColor?: string;
}

export interface PendingHostFolderLinkRequest {
  id: string;
  hostPath: string;
  name: string;
  client: string;
  reason?: string;
  requestedAt: number;
}

export type ActivityStreamEvent =
  | {
      type: 'activity.snapshot';
      entries: ActivityEntry[];
      recentOutputs: WorkspaceOutputItem[];
      recentClients: Array<{ name: string; lastSeenAt: number }>;
      pendingFolderLinkRequests?: PendingHostFolderLinkRequest[];
      liveHierarchies?: ActivityLiveHierarchy[];
      shellRuns?: ShellRunRecord[];
    }
  | {
      type: 'activity.start';
      entry: ActivityEntry;
      liveHierarchy?: ActivityLiveHierarchy;
    }
  | {
      type: 'activity.chunk';
      actionId: string;
      stream: 'stdout' | 'stderr';
      chunk: string;
    }
  | {
      type: 'activity.highlight';
      actionId: string;
      userId?: string;
      userDisplayName?: string;
      userColor?: string;
      tier: ActionTier;
      tool: McpToolName;
      summary: string;
      summaryI18n?: ActivitySummaryI18n;
      highlight: ActivityHighlight;
    }
  | {
      type: 'activity.done';
      entry: ActivityEntry;
      recentOutputs?: WorkspaceOutputItem[];
      liveHierarchy?: ActivityLiveHierarchy;
    }
  | {
      type: 'activity.blocked';
      actionId: string;
      client: string;
      userId?: string;
      userDisplayName?: string;
      userColor?: string;
      tool: McpToolName;
      summary: string;
      summaryI18n?: ActivitySummaryI18n;
      errorCode: ErrorCode;
      at: number;
    }
  | {
      type: 'space.folder_link.requested';
      request: PendingHostFolderLinkRequest;
    }
  | {
      type: 'space.folder_link.resolved';
      id: string;
      decision: 'allow' | 'deny';
      containerPath?: string;
    }
  | {
      type: 'space.linked_folders.updated';
      linkedFolders: Array<{
        id: string;
        name: string;
        hostPath: string;
        mountName: string;
        readOnly?: boolean;
        addedAt: string;
        addedBy?: string;
      }>;
    }
  | {
      type: 'shell.start';
      run: ShellRunRecord;
    }
  | {
      type: 'shell.chunk';
      runId: string;
      stream: 'stdout' | 'stderr';
      chunk: string;
    }
  | {
      type: 'shell.done';
      run: ShellRunRecord;
    };

function truncateInline(value: string, maxLen: number): string {
  const oneLine = value.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= maxLen) return oneLine;
  return `${oneLine.slice(0, maxLen - 1)}…`;
}

/**
 * Formats an `app_launch` target argument (local file URL, container path, or web URL)
 * into a concise, human-readable label for Dynamic Island L4 steps without chopping filenames
 * behind repetitive `file:///workspace/out/` prefixes.
 */
export function formatLaunchArgForSummary(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (/^file:\/\//i.test(clean)) {
    let pathPart = clean.replace(/^file:\/\//i, '');
    try {
      pathPart = decodeURIComponent(pathPart);
    } catch {
      // Keep original if malformed escape sequence
    }
    const stripped = pathPart
      .replace(/^\/workspace\/out\//, '')
      .replace(/^\/workspace\/global\//, '')
      .replace(/^\/workspace\//, '')
      .replace(/^\/host\/[^/]+\//, '');
    return truncateInline(stripped || pathPart, 84);
  }
  if (/^\/(?:workspace|host)\//.test(clean)) {
    const stripped = clean
      .replace(/^\/workspace\/out\//, '')
      .replace(/^\/workspace\/global\//, '')
      .replace(/^\/workspace\//, '')
      .replace(/^\/host\/[^/]+\//, '');
    return truncateInline(stripped || clean, 84);
  }
  return truncateInline(clean, 84);
}

export function inferActionTier(tool: McpToolName, input: Record<string, unknown>): ActionTier {
  if (tool === 'ui_pointer' || tool === 'ui_type' || tool === 'ui_screenshot' || tool === 'hi0_screenshot') {
    return 'T3';
  }
  if (tool === 'hi0_search' || tool === 'hi0_execute') {
    return 'T0';
  }
  if (tool === 'ui_act') {
    return typeof input.ref === 'string' ? 'T1' : 'T2.5';
  }
  if (tool === 'ui_observe') {
    if (input.channel === 'atspi') return 'T2';
    if (input.channel === 'cdp') return 'T1';
    return typeof input.app === 'string' && !/chrom|browser/i.test(input.app) ? 'T2' : 'T1';
  }
  return 'T0';
}

export interface DescribedMcpToolCall {
  summary: string;
  summaryI18n?: ActivitySummaryI18n;
}

export function describeMcpToolCall(
  tool: McpToolName,
  input: Record<string, unknown>,
): DescribedMcpToolCall {
  if (tool === 'hi0_search') {
    const q = typeof input.query === 'string' && input.query.trim() ? truncateInline(input.query, 72) : '';
    return {
      summary: q ? `Search Hi0 · ${q}` : 'Inspect Hi0 runtime & recipes',
    };
  }
  if (tool === 'hi0_execute') {
    const explicitTitle =
      typeof input.title === 'string' && input.title.trim() ? truncateInline(input.title, 140) : '';
    if (explicitTitle) {
      return { summary: explicitTitle };
    }
    const lang = typeof input.language === 'string' && input.language.toLowerCase() === 'javascript' ? 'JS' : 'Python';
    return { summary: `Run Hi0 ${lang} script` };
  }
  if (tool === 'hi0_screenshot') {
    const scope = typeof input.target === 'string' ? input.target : 'desktop';
    return {
      summary: `Screenshot (${scope})`,
      summaryI18n: { key: 'activity.tool.screenshot', params: { scope } },
    };
  }
  if (tool === 'shell_exec') {
    const jobAction = typeof input.jobAction === 'string' ? input.jobAction : '';
    if (jobAction) {
      const jobId = typeof input.jobId === 'string' ? input.jobId : '';
      return jobId
        ? {
            summary: `Background job ${jobAction} · ${jobId}`,
            summaryI18n: { key: 'activity.tool.bgJobWithId', params: { action: jobAction, jobId } },
          }
        : {
            summary: `Background job ${jobAction}`,
            summaryI18n: { key: 'activity.tool.bgJob', params: { action: jobAction } },
          };
    }
    const cmd = typeof input.command === 'string' ? truncateInline(input.command, 110) : '';
    if (input.background === true) {
      const targetCmd = cmd || 'shell';
      return {
        summary: `Run in background · ${targetCmd}`,
        summaryI18n: { key: 'activity.tool.bgRun', params: { command: targetCmd } },
      };
    }
    return { summary: cmd || 'shell_exec' };
  }
  if (tool === 'app_launch') {
    const app = typeof input.app === 'string' ? input.app.trim() : '';
    const args = Array.isArray(input.args) ? input.args.map(String).filter(Boolean) : [];
    const arg = args.length > 0 ? formatLaunchArgForSummary(args[0]) : '';
    if (!app) {
      return {
        summary: arg ? `Open app ${arg}` : 'Open app',
        summaryI18n: arg
          ? { key: 'activity.tool.appLaunchDefaultWithArg', params: { arg } }
          : { key: 'activity.tool.appLaunchDefault' },
      };
    }
    return arg
      ? {
          summary: `Open ${app} ${arg}`,
          summaryI18n: { key: 'activity.tool.appLaunchWithArg', params: { app, arg } },
        }
      : {
          summary: `Open ${app}`,
          summaryI18n: { key: 'activity.tool.appLaunch', params: { app } },
        };
  }
  if (tool === 'app_list') {
    return {
      summary: 'Check status & windows',
      summaryI18n: { key: 'activity.tool.appList' },
    };
  }
  if (tool === 'app_window') {
    const action = typeof input.action === 'string' ? input.action : 'list';
    if (action === 'navigate' && typeof input.url === 'string') {
      const url = truncateInline(input.url, 88);
      return {
        summary: `Visit ${url}`,
        summaryI18n: { key: 'activity.tool.windowNavigate', params: { url } },
      };
    }
    const target =
      (typeof input.app === 'string' && input.app) ||
      (typeof input.windowId === 'string' && input.windowId) ||
      '';
    return target
      ? {
          summary: `Window ${action} · ${target}`,
          summaryI18n: { key: 'activity.tool.windowActionTarget', params: { action, target } },
        }
      : {
          summary: `Window ${action}`,
          summaryI18n: { key: 'activity.tool.windowAction', params: { action } },
        };
  }
  if (tool === 'ui_observe') {
    const target =
      (typeof input.app === 'string' && input.app) ||
      (typeof input.channel === 'string' && input.channel !== 'auto' ? input.channel : '');
    return target
      ? {
          summary: `Inspect UI tree · ${target}`,
          summaryI18n: { key: 'activity.tool.observeTarget', params: { target } },
        }
      : {
          summary: 'Inspect UI tree · page',
          summaryI18n: { key: 'activity.tool.observePage' },
        };
  }
  if (tool === 'ui_act') {
    const action = typeof input.action === 'string' ? input.action : 'act';
    if (action === 'navigate' && typeof input.url === 'string') {
      const url = truncateInline(input.url, 88);
      return {
        summary: `Navigate ${url}`,
        summaryI18n: { key: 'activity.tool.actNavigate', params: { url } },
      };
    }
    if (typeof input.ref === 'string') {
      return { summary: `${action} ${input.ref}` };
    }
    if (typeof input.x === 'number' && typeof input.y === 'number') {
      return { summary: `${action} (${Math.round(input.x)}, ${Math.round(input.y)})` };
    }
    return { summary: `ui_act · ${action}` };
  }
  if (tool === 'ui_pointer') {
    const action = typeof input.action === 'string' ? input.action : 'click';
    if (action === 'stroke') {
      const strokes = Array.isArray(input.strokes)
        ? input.strokes.length
        : Array.isArray(input.points) && input.points.length > 0
          ? 1
          : 0;
      return strokes > 0
        ? {
            summary: `Canvas draw · ${strokes} strokes`,
            summaryI18n: { key: 'activity.tool.pointerStrokeCount', params: { count: strokes } },
          }
        : {
            summary: 'Canvas draw',
            summaryI18n: { key: 'activity.tool.pointerStroke' },
          };
    }
    if (action === 'key' && typeof input.key === 'string') {
      return {
        summary: `Press ${input.key}`,
        summaryI18n: { key: 'activity.tool.pointerKey', params: { key: input.key } },
      };
    }
    if (typeof input.x === 'number' && typeof input.y === 'number') {
      const x = Math.round(input.x);
      const y = Math.round(input.y);
      return {
        summary: `Pointer ${action} (${x}, ${y})`,
        summaryI18n: { key: 'activity.tool.pointerCoords', params: { action, x, y } },
      };
    }
    return {
      summary: `Pointer ${action}`,
      summaryI18n: { key: 'activity.tool.pointerAction', params: { action } },
    };
  }
  if (tool === 'ui_type') {
    const text = typeof input.text === 'string' ? input.text : '';
    return {
      summary: `Type text (${text.length} chars)`,
      summaryI18n: { key: 'activity.tool.typeText', params: { count: text.length } },
    };
  }
  if (tool === 'ui_screenshot') {
    const scope = typeof input.scope === 'string' ? input.scope : 'desktop';
    const saveAs = typeof input.saveAs === 'string' && input.saveAs.trim() ? input.saveAs.trim() : '';
    return saveAs
      ? {
          summary: `Screenshot (${scope}) → ${saveAs}`,
          summaryI18n: { key: 'activity.tool.screenshotSave', params: { scope, path: saveAs } },
        }
      : {
          summary: `Screenshot (${scope})`,
          summaryI18n: { key: 'activity.tool.screenshot', params: { scope } },
        };
  }
  if (tool === 'ui_wait') {
    if (typeof input.text === 'string') {
      const text = truncateInline(input.text, 28);
      return {
        summary: `Wait for text "${text}"`,
        summaryI18n: { key: 'activity.tool.waitText', params: { text } },
      };
    }
    if (typeof input.urlContains === 'string') {
      const url = truncateInline(input.urlContains, 32);
      return {
        summary: `Wait for URL containing ${url}`,
        summaryI18n: { key: 'activity.tool.waitUrl', params: { url } },
      };
    }
    if (typeof input.window === 'string' || typeof input.app === 'string') {
      const target = String(input.window ?? input.app);
      return {
        summary: `Wait for window ${target}`,
        summaryI18n: { key: 'activity.tool.waitWindow', params: { target } },
      };
    }
    return input.settled
      ? {
          summary: 'Wait for UI to settle',
          summaryI18n: { key: 'activity.tool.waitSettled' },
        }
      : {
          summary: 'Wait for condition',
          summaryI18n: { key: 'activity.tool.waitCondition' },
        };
  }
  if (tool === 'workspace_files') {
    const action = typeof input.action === 'string' ? input.action : 'list';
    const p = typeof input.path === 'string' && input.path.trim() ? input.path.trim() : '/workspace';
    const path = truncateInline(p, 48);
    return {
      summary: `File ${action} · ${path}`,
      summaryI18n: { key: 'activity.tool.workspaceFiles', params: { action, path } },
    };
  }
  if (tool === 'human_takeover') {
    const reason = typeof input.reason === 'string' ? truncateInline(input.reason, 48) : '';
    return reason
      ? {
          summary: `Request takeover · ${reason}`,
          summaryI18n: { key: 'activity.tool.takeoverReason', params: { reason } },
        }
      : {
          summary: 'Request takeover',
          summaryI18n: { key: 'activity.tool.takeover' },
        };
  }
  return { summary: String(tool) };
}

export function summarizeMcpToolCall(
  tool: McpToolName,
  input: Record<string, unknown>,
): string {
  return describeMcpToolCall(tool, input).summary;
}

const MAX_SCAN_ENTRIES = 600;
const MAX_SCAN_DEPTH = 3;
const IGNORED_OUTPUT_DIRS = new Set([
  'node_modules',
  '__pycache__',
  'venv',
  'env',
  'site-packages',
  'dist',
  'build',
]);

export function snapshotWorkspaceTree(workspaceDir: string | undefined): Map<string, { mtimeMs: number; size: number }> {
  const map = new Map<string, { mtimeMs: number; size: number }>();
  if (!workspaceDir) return map;
  let scanned = 0;

  const walk = (absDir: string, relPrefix: string, depth: number) => {
    if (depth > MAX_SCAN_DEPTH || scanned >= MAX_SCAN_ENTRIES || !existsSync(absDir)) return;
    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (scanned >= MAX_SCAN_ENTRIES) break;
      if (ent.name.startsWith('.')) continue;
      if (ent.isDirectory() && IGNORED_OUTPUT_DIRS.has(ent.name)) continue;
      const absPath = join(absDir, ent.name);
      const relPath = posix.join('/workspace', relPrefix, ent.name);
      scanned += 1;
      try {
        const st = statSync(absPath);
        if (ent.isDirectory()) {
          walk(absPath, posix.join(relPrefix, ent.name), depth + 1);
        } else if (ent.isFile()) {
          map.set(relPath, { mtimeMs: Math.round(st.mtimeMs), size: st.size });
        }
      } catch {
        // Ignore transient files
      }
    }
  };

  walk(join(workspaceDir, 'out'), 'out', 0);
  walk(join(workspaceDir, 'downloads'), 'downloads', 0);
  walk(join(workspaceDir, 'users'), 'users', 0);
  return map;
}

export function diffWorkspaceTree(
  before: Map<string, { mtimeMs: number; size: number }>,
  after: Map<string, { mtimeMs: number; size: number }>,
): string[] {
  const changed: Array<{ path: string; mtimeMs: number }> = [];
  for (const [path, info] of after.entries()) {
    const prev = before.get(path);
    if (!prev || prev.mtimeMs !== info.mtimeMs || prev.size !== info.size) {
      changed.push({ path, mtimeMs: info.mtimeMs });
    }
  }
  changed.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return changed.slice(0, 24).map((item) => item.path);
}

export function listRecentWorkspaceOutputs(
  workspaceDir: string | undefined,
  limit = 20,
  options?: {
    ownerByPath?: ReadonlyMap<string, OutputOwnerInfo>;
    resolveUserById?: (userId: string) => OutputOwnerInfo | null;
  },
): WorkspaceOutputItem[] {
  if (!workspaceDir) return [];
  const items: WorkspaceOutputItem[] = [];
  let scanned = 0;

  const walk = (
    absDir: string,
    area: 'out' | 'downloads' | 'user',
    rootSeg: string,
    relSub: string,
    depth: number,
    implicitOwner?: OutputOwnerInfo | null,
  ) => {
    if (depth > MAX_SCAN_DEPTH || scanned >= MAX_SCAN_ENTRIES || !existsSync(absDir)) return;
    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (scanned >= MAX_SCAN_ENTRIES) break;
      if (ent.name.startsWith('.')) continue;
      if (ent.isDirectory() && IGNORED_OUTPUT_DIRS.has(ent.name)) continue;
      const absPath = join(absDir, ent.name);
      const relPath = posix.join('/workspace', rootSeg, relSub, ent.name);
      scanned += 1;
      try {
        const st = statSync(absPath);
        if (ent.isDirectory()) {
          walk(absPath, area, rootSeg, posix.join(relSub, ent.name), depth + 1, implicitOwner);
        } else if (ent.isFile()) {
          const owner = options?.ownerByPath?.get(relPath) ?? implicitOwner ?? null;
          items.push({
            path: relPath,
            name: ent.name,
            area,
            size: st.size,
            mtimeMs: Math.round(st.mtimeMs),
            isDirectory: false,
            ...(owner
              ? {
                  ownerUserId: owner.userId,
                  ownerDisplayName: owner.displayName,
                  ownerColor: owner.color,
                }
              : {}),
          });
        }
      } catch {
        // Ignore transient files
      }
    }
  };

  walk(join(workspaceDir, 'out'), 'out', 'out', '', 0);
  walk(join(workspaceDir, 'downloads'), 'downloads', 'downloads', '', 0);

  // Also scan per-user home directories under /workspace/users/<userId>/
  const usersDir = join(workspaceDir, 'users');
  if (existsSync(usersDir)) {
    try {
      for (const userEnt of readdirSync(usersDir, { withFileTypes: true })) {
        if (!userEnt.isDirectory() || userEnt.name.startsWith('.')) continue;
        const uid = userEnt.name;
        const owner =
          options?.resolveUserById?.(uid) ?? {
            userId: uid,
            displayName: uid,
            color: '#64748b',
          };
        walk(join(usersDir, uid), 'user', posix.join('users', uid), '', 0, owner);
      }
    } catch {
      // Ignore scan errors
    }
  }

  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return items.slice(0, limit);
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tiff', '.tif']);
const WEB_EXTS = new Set(['.html', '.htm', '.svg']);
const TEXT_EXTS = new Set([
  '.md',
  '.markdown',
  '.mdx',
  '.txt',
  '.json',
  '.jsonc',
  '.jsonl',
  '.csv',
  '.tsv',
  '.py',
  '.r',
  '.sh',
  '.bash',
  '.zsh',
  '.log',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.conf',
  '.cfg',
  '.env',
  '.xml',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.css',
  '.scss',
  '.less',
  '.sql',
  '.rs',
  '.go',
  '.c',
  '.h',
  '.cpp',
  '.hpp',
  '.java',
  '.kt',
  '.swift',
  '.rb',
  '.php',
  '.lua',
  '.vue',
  '.svelte',
]);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.avi', '.mp3', '.wav', '.flac']);

export function resolveWorkspaceOpenTarget(
  workspacePath: string,
  isDirectory = false,
): { app: string; args: string[] } {
  const normalized = posix.normalize(workspacePath.startsWith('/workspace') ? workspacePath : posix.join('/workspace', workspacePath));
  if (normalized !== '/workspace' && !normalized.startsWith('/workspace/')) {
    throw new Error(`Path escapes /workspace: ${workspacePath}`);
  }
  if (isDirectory) {
    return { app: 'nautilus', args: [normalized] };
  }
  const ext = extname(normalized).toLowerCase();
  if (WEB_EXTS.has(ext)) {
    const encoded = normalized.split('/').map((seg) => encodeURIComponent(seg)).join('/');
    return { app: 'chromium', args: [`file://${encoded}`] };
  }
  if (IMAGE_EXTS.has(ext)) {
    return { app: 'eog', args: [normalized] };
  }
  if (ext === '.pdf') {
    return { app: 'papers', args: [normalized] };
  }
  if (VIDEO_EXTS.has(ext)) {
    return { app: 'celluloid', args: [normalized] };
  }
  if (TEXT_EXTS.has(ext)) {
    return { app: 'gnome-text-editor', args: [normalized] };
  }
  return { app: 'nautilus', args: [posix.dirname(normalized)] };
}
