import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, posix } from 'node:path';
import type {
  ActionTier,
  ActivityHighlightKind,
  ActivityHighlightPoint,
  ErrorCode,
  McpToolName,
} from '@hi0/protocol';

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
  tier: ActionTier;
  tool: McpToolName;
  summary: string;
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
  area: 'out' | 'downloads' | 'user';
  size: number;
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
    }
  | {
      type: 'activity.start';
      entry: ActivityEntry;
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
      highlight: ActivityHighlight;
    }
  | {
      type: 'activity.done';
      entry: ActivityEntry;
      recentOutputs?: WorkspaceOutputItem[];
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
    };

function truncateInline(value: string, maxLen: number): string {
  const oneLine = value.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= maxLen) return oneLine;
  return `${oneLine.slice(0, maxLen - 1)}…`;
}

export function inferActionTier(tool: McpToolName, input: Record<string, unknown>): ActionTier {
  if (tool === 'ui_pointer' || tool === 'ui_type' || tool === 'ui_screenshot') {
    return 'T3';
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

export function summarizeMcpToolCall(
  tool: McpToolName,
  input: Record<string, unknown>,
): string {
  if (tool === 'shell_exec') {
    const jobAction = typeof input.jobAction === 'string' ? input.jobAction : '';
    if (jobAction) {
      const jobId = typeof input.jobId === 'string' ? input.jobId : '';
      return jobId ? `后台任务 ${jobAction} · ${jobId}` : `后台任务 ${jobAction}`;
    }
    const cmd = typeof input.command === 'string' ? truncateInline(input.command, 72) : '';
    return input.background === true ? `后台运行 · ${cmd || 'shell'}` : cmd || 'shell_exec';
  }
  if (tool === 'app_launch') {
    const app = typeof input.app === 'string' ? input.app.trim() : '';
    const args = Array.isArray(input.args) ? input.args.map(String).filter(Boolean) : [];
    const argPreview = args.length > 0 ? ` ${truncateInline(args[0], 42)}` : '';
    return `打开 ${app || '应用'}${argPreview}`;
  }
  if (tool === 'app_list') {
    return '查看运行状态与窗口';
  }
  if (tool === 'app_window') {
    const action = typeof input.action === 'string' ? input.action : 'list';
    if (action === 'navigate' && typeof input.url === 'string') {
      return `访问 ${truncateInline(input.url, 56)}`;
    }
    const target =
      (typeof input.app === 'string' && input.app) ||
      (typeof input.windowId === 'string' && input.windowId) ||
      '';
    return target ? `窗口 ${action} · ${target}` : `窗口 ${action}`;
  }
  if (tool === 'ui_observe') {
    const target =
      (typeof input.app === 'string' && input.app) ||
      (typeof input.channel === 'string' && input.channel !== 'auto' ? input.channel : '页面');
    return `观察语义树 · ${target}`;
  }
  if (tool === 'ui_act') {
    const action = typeof input.action === 'string' ? input.action : 'act';
    if (action === 'navigate' && typeof input.url === 'string') {
      return `导航 ${truncateInline(input.url, 56)}`;
    }
    if (typeof input.ref === 'string') {
      return `${action} ${input.ref}`;
    }
    if (typeof input.x === 'number' && typeof input.y === 'number') {
      return `${action} (${Math.round(input.x)}, ${Math.round(input.y)})`;
    }
    return `ui_act · ${action}`;
  }
  if (tool === 'ui_pointer') {
    const action = typeof input.action === 'string' ? input.action : 'click';
    if (action === 'stroke') {
      const strokes = Array.isArray(input.strokes)
        ? input.strokes.length
        : Array.isArray(input.points) && input.points.length > 0
          ? 1
          : 0;
      return strokes > 0 ? `画布绘制 · ${strokes} 笔` : '画布绘制';
    }
    if (action === 'key' && typeof input.key === 'string') {
      return `按键 ${input.key}`;
    }
    if (typeof input.x === 'number' && typeof input.y === 'number') {
      return `指针 ${action} (${Math.round(input.x)}, ${Math.round(input.y)})`;
    }
    return `指针 ${action}`;
  }
  if (tool === 'ui_type') {
    const text = typeof input.text === 'string' ? input.text : '';
    return `输入文本 (${text.length} 字符)`;
  }
  if (tool === 'ui_screenshot') {
    const scope = typeof input.scope === 'string' ? input.scope : 'desktop';
    const saveAs = typeof input.saveAs === 'string' && input.saveAs.trim() ? ` → ${input.saveAs.trim()}` : '';
    return `截屏 (${scope})${saveAs}`;
  }
  if (tool === 'ui_wait') {
    if (typeof input.text === 'string') return `等待文本「${truncateInline(input.text, 28)}」`;
    if (typeof input.urlContains === 'string') return `等待 URL 包含 ${truncateInline(input.urlContains, 32)}`;
    if (typeof input.window === 'string' || typeof input.app === 'string') {
      return `等待窗口 ${String(input.window ?? input.app)}`;
    }
    return input.settled ? '等待界面稳定' : '等待条件完成';
  }
  if (tool === 'workspace_files') {
    const action = typeof input.action === 'string' ? input.action : 'list';
    const p = typeof input.path === 'string' && input.path.trim() ? input.path.trim() : '/workspace';
    return `文件 ${action} · ${truncateInline(p, 48)}`;
  }
  if (tool === 'human_takeover') {
    const reason = typeof input.reason === 'string' ? truncateInline(input.reason, 48) : '';
    return reason ? `请求人工接管 · ${reason}` : '请求人工接管';
  }
  return String(tool);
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
