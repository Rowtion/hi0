import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import type { ControlState, McpToolName, ToolResponse } from '@hi0/protocol';
import {
  createFxAgent,
  type FxAgent,
  type FxAgentHostTool,
  type FxAgentOptions,
  type FxSessionPromptInput,
  type FxToolContext,
  type FxToolResult,
} from 'libfx';
import { local } from 'libfx/durable-local';
import {
  FxAcpClient,
  type AcpMcpCallResult,
  type AcpMcpToolDefinition,
  type FxAcpBridgeLaunchOptions,
} from './acp-client.js';
import { ApprovalGateManager, classifyToolRisk } from './approvals.js';
import { buildFxRuntimeConfig } from './fx-config.js';
import { ExternalMcpManager } from './mcp-clients.js';
import { composeAgentInstructions, HI_TURN_PROMPT } from './prompts.js';
import { getProviderPreset, isLoopbackUrl } from './providers.js';
import { ReminderScheduler } from './reminders.js';
import { isImageExtension, lookupMimeType, type AgentSpaceStore } from './store.js';
import type {
  AgentAttachment,
  AgentConfig,
  AgentHandoffState,
  AgentMessage,
  AgentReminder,
  AgentRunState,
  AgentRuntimeCapabilities,
  AgentRuntimeEngine,
  AgentStatusSnapshot,
  AgentStreamEvent,
  AgentToolTrace,
  ApprovalPolicyMode,
  MemoryCardKind,
  MemoryReceipt,
  ProviderOAuthCredentials,
} from './types.js';
import { CredentialVault, isVaultDomainMatch } from './vault.js';
import { webFetch } from './web-fetch.js';

export interface RunnerToolDefinition {
  name: McpToolName;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface FillCredentialInBrowserParams {
  id: string;
  label: string;
  domain: string;
  username: string;
  secret: string;
  targetUrl: string;
  usernameSelector?: string;
  passwordSelector?: string;
  submit?: boolean;
}

export interface HumanHandoffParams {
  reason: string;
  app?: string;
  url?: string;
}

export interface FxAcpRunnerConfig {
  mode: 'container' | 'local';
  vmName?: string;
  containerBin?: string;
  containerExecSpec?: (cwd: string) => { command: string; args: string[]; env?: NodeJS.ProcessEnv };
  localFxBin?: string;
  localFxHome?: string;
  cwd?: string;
  localBridgeScript?: string;
  localKernelMcpScript?: string;
  /** Optional readiness probe for container mode (e.g. vm.isVmRunning()). */
  isContainerReady?: () => Promise<boolean> | boolean;
  /** Optional factory override for tests. */
  createClient?: (options: FxAcpBridgeLaunchOptions) => FxAcpClient;
  /** Optional diagnostic log sink. */
  onDiagnostic?: (line: string) => void;
}

export interface Hi0AgentRunnerOptions {
  store: AgentSpaceStore;
  toolDefinitions: readonly RunnerToolDefinition[];
  executeTool: (tool: McpToolName, input: Record<string, unknown>) => Promise<ToolResponse<unknown>>;
  getControlState: () => ControlState;
  acquireControl: () => Promise<void> | void;
  releaseControl: () => Promise<void> | void;
  reminders?: ReminderScheduler;
  approvalGate?: ApprovalGateManager;
  defaultApprovalPolicyMode?: ApprovalPolicyMode;
  vault?: CredentialVault;
  mcpManager?: ExternalMcpManager;
  fxAcp?: FxAcpRunnerConfig;
  fillCredentialInBrowser?: (
    params: FillCredentialInBrowserParams,
  ) => Promise<{ ok: boolean; error?: string; [key: string]: unknown }>;
  requestHumanHandoff?: (params: HumanHandoffParams) => Promise<void> | void;
  inspectSystem?: () => Promise<Record<string, unknown>>;
  accessClipboard?: (params: {
    action: 'read' | 'write';
    text?: string;
  }) => Promise<{ ok: boolean; text?: string; error?: string }>;
  manageWindow?: (params: {
    action: 'list' | 'focus' | 'snap' | 'maximize' | 'unmaximize' | 'fullscreen' | 'minimize' | 'pin' | 'close';
    target?: string;
    side?: 'left' | 'right' | 'center';
  }) => Promise<Record<string, unknown>>;
  onEvent?: (event: AgentStreamEvent) => void;
  createAgent?: (options: FxAgentOptions) => FxAgent;
}

interface QueuedTurn {
  id: string;
  input: string;
  kind: 'chat' | 'hi' | 'inbox';
  threadId?: string;
  userMessage?: AgentMessage;
  turnDialogOpen?: boolean;
}

const IDEMPOTENT_TOOLS = new Set<McpToolName>([
  'app_list',
  'ui_observe',
  'ui_screenshot',
  'ui_wait',
  'workspace_files',
]);

interface InternalToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  idempotent: boolean;
}

const INTERNAL_SPACE_TOOLS: readonly InternalToolSpec[] = [
  {
    name: 'memory_recall',
    description:
      'Search persistent Zero Space memory cards (constraints, preferences, facts, experiences, project notes) using fast local FTS5 + temporal validity filtering.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        scope: { type: 'string', description: "'global', 'all', or 'space:<spaceId>'" },
        includeHistory: { type: 'boolean' },
        limit: { type: 'number' },
      },
    },
    idempotent: true,
  },
  {
    name: 'memory_pin_fact',
    description:
      'Save a durable user preference, hard constraint, personal fact, or temporary schedule (validUntil ISO) as a structured memory card. Requires verbatimQuote from the user message.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        kind: { type: 'string', enum: ['constraint', 'preference', 'relational', 'fact', 'foresight'] },
        scope: { type: 'string' },
        validUntil: { type: 'string' },
        verbatimQuote: { type: 'string' },
        pinned: { type: 'boolean' },
      },
      required: ['title', 'content', 'kind', 'verbatimQuote'],
    },
    idempotent: false,
  },
  {
    name: 'memory_forget',
    description:
      'Permanently forget a memory card by id or keyword query and record a tombstone so it is never resurrected.',
    inputSchema: {
      type: 'object',
      properties: {
        cardIdOrQuery: { type: 'string' },
      },
      required: ['cardIdOrQuery'],
    },
    idempotent: false,
  },
  {
    name: 'memory_list',
    description: 'List active structured memory cards filtered by optional scope or kind.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string' },
        kind: { type: 'string', enum: ['constraint', 'preference', 'relational', 'fact', 'foresight'] },
      },
    },
    idempotent: true,
  },
  {
    name: 'session_scroll',
    description: 'Search and scroll raw past conversation journal messages by keyword.',
    inputSchema: {
      type: 'object',
      properties: {
        keywords: { type: 'string' },
        limit: { type: 'number' },
      },
    },
    idempotent: true,
  },
  {
    name: 'memory_read',
    description: 'Read persistent Space IDENTITY.md and MEMORY.md without touching the desktop GUI.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['memory', 'identity', 'both'] },
      },
    },
    idempotent: true,
  },
  {
    name: 'memory_write',
    description: 'Append to or replace persistent Space MEMORY.md or IDENTITY.md without touching the desktop GUI.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['memory', 'identity'] },
        mode: { type: 'string', enum: ['append', 'replace'] },
        content: { type: 'string' },
      },
      required: ['content'],
    },
    idempotent: false,
  },
  {
    name: 'reminder_schedule',
    description: 'Schedule a one-time or recurring Space reminder/heartbeat that delivers results to the unread Inbox.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        prompt: { type: 'string' },
        kind: { type: 'string', enum: ['once', 'interval'] },
        runAt: { type: 'string' },
        everyMinutes: { type: 'number' },
      },
      required: ['title', 'prompt', 'kind'],
    },
    idempotent: false,
  },
  {
    name: 'reminder_list',
    description: 'List all scheduled Space reminders and heartbeats.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    idempotent: true,
  },
  {
    name: 'reminder_cancel',
    description: 'Cancel and remove a scheduled Space reminder by id.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
      },
      required: ['id'],
    },
    idempotent: false,
  },
  {
    name: 'web_fetch',
    description:
      'Fetch and read a public http/https webpage silently in the background as clean Markdown without acquiring desktop control.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        maxChars: { type: 'number' },
      },
      required: ['url'],
    },
    idempotent: true,
  },
  {
    name: 'vault_list',
    description:
      'List saved credential summaries (id, label, domain, username, kind) from the encrypted local Vault without revealing secrets.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    idempotent: true,
  },
  {
    name: 'credential_fill',
    description:
      'Fill a Vault credential into the matching domain in the browser without exposing the raw secret.',
    inputSchema: {
      type: 'object',
      properties: {
        idOrDomain: { type: 'string' },
        targetUrl: { type: 'string' },
        usernameSelector: { type: 'string' },
        passwordSelector: { type: 'string' },
        submit: { type: 'boolean' },
      },
      required: ['idOrDomain', 'targetUrl'],
    },
    idempotent: false,
  },
  {
    name: 'request_human_handoff',
    description:
      'Pause automation and hand control to the human user for login, 2FA, CAPTCHA, or manual review.',
    inputSchema: {
      type: 'object',
      properties: {
        reason: { type: 'string' },
        app: { type: 'string' },
        url: { type: 'string' },
      },
      required: ['reason'],
    },
    idempotent: false,
  },
  {
    name: 'system_inspect',
    description:
      'Inspect live Hi0 VM telemetry (uptime, CPU load, memory, workspace disk usage, top processes, firewall status) silently without GUI control.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    idempotent: true,
  },
  {
    name: 'clipboard_access',
    description:
      'Read or write text directly to the Hi0 Wayland clipboard without stealing mouse/keyboard focus.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['read', 'write'] },
        text: { type: 'string' },
      },
      required: ['action'],
    },
    idempotent: false,
  },
  {
    name: 'workspace_recent',
    description:
      'List the most recently modified files across the Space workspace (/workspace) with paths, sizes, and timestamps.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number' },
        subdir: { type: 'string' },
      },
    },
    idempotent: true,
  },
  {
    name: 'window_manage',
    description:
      'Orchestrate live desktop windows natively via the Hi0 compositor (list, focus, snap left/right/center, maximize, unmaximize, fullscreen, minimize, pin on top, or close).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'focus', 'snap', 'maximize', 'unmaximize', 'fullscreen', 'minimize', 'pin', 'close'],
        },
        target: { type: 'string' },
        side: { type: 'string', enum: ['left', 'right', 'center'] },
      },
      required: ['action'],
    },
    idempotent: false,
  },
  {
    name: 'desktop_notify',
    description:
      'Show a quiet, non-intrusive desktop toast notification on the Hi0 screen when a task or check completes.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string' },
        tone: { type: 'string', enum: ['info', 'success', 'warning'] },
      },
      required: ['title'],
    },
    idempotent: false,
  },
];

interface FileSnapshotEntry {
  size: number;
  mtimeMs: number;
}

function snapshotSpaceOutputFiles(spaceDir: string): Map<string, FileSnapshotEntry> {
  const result = new Map<string, FileSnapshotEntry>();
  const root = resolve(spaceDir);
  const subdirs = ['out', 'downloads'];

  const walk = (dirPath: string, depth: number) => {
    if (depth > 4 || result.size >= 500 || !existsSync(dirPath)) return;
    let entries;
    try {
      entries = readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (result.size >= 500) break;
      if (entry.name.startsWith('.')) continue;
      const full = join(dirPath, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        try {
          const st = statSync(full);
          const rel = relative(root, full).replace(/\\/g, '/');
          result.set(rel, { size: st.size, mtimeMs: st.mtimeMs });
        } catch {
          // Ignore unreadable entries
        }
      }
    }
  };

  for (const sub of subdirs) {
    walk(join(root, sub), 0);
  }
  return result;
}

function extractWorkspaceRelativePaths(text: string): string[] {
  if (!text) return [];
  const found: string[] = [];
  const patterns = [
    /\/workspace\/((?:out|downloads)\/[^\s"'`<>()\]）,，。！？;；]+)/g,
    /(?:^|[\s(`"'])((?:out|downloads)\/[^\s"'`<>()\]）,，。！？;；]+)/g,
  ];
  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const candidate = match[1]?.replace(/[.,:;!?]+$/, '').trim();
      if (candidate) {
        found.push(candidate);
      }
    }
  }
  return found;
}

const NATIVE_FX_REPLACED_TOOLS = new Set<string>([
  'shell_exec',
  'workspace_files',
  'web_fetch',
  'vault_list',
  'credential_fill',
]);

function isFxToolResultObject(value: unknown): value is FxToolResult {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as Record<string, unknown>).type === 'libfx.tool-result',
  );
}

function toMcpCallResult(value: unknown): AcpMcpCallResult {
  if (isFxToolResultObject(value)) {
    const content: AcpMcpCallResult['content'] = [];
    if (value.text) {
      content.push({ type: 'text', text: value.text });
    }
    for (const img of value.images ?? []) {
      if (img && typeof img === 'object' && 'data' in img && typeof img.data === 'string') {
        content.push({
          type: 'image',
          data: img.data,
          mimeType: typeof img.mimeType === 'string' ? img.mimeType : 'image/png',
        });
      }
    }
    if (content.length === 0) {
      content.push({ type: 'text', text: '{}' });
    }
    return { content, ...(value.isError ? { isError: true } : {}) };
  }
  if (typeof value === 'string') {
    return { content: [{ type: 'text', text: value }] };
  }
  const isError =
    Boolean(value && typeof value === 'object' && (value as Record<string, unknown>).ok === false);
  return {
    content: [{ type: 'text', text: JSON.stringify(value ?? { ok: true }) }],
    ...(isError ? { isError: true } : {}),
  };
}

export class Hi0AgentRunner {
  private readonly store: AgentSpaceStore;
  private readonly toolDefinitions: readonly RunnerToolDefinition[];
  private readonly executeTool: Hi0AgentRunnerOptions['executeTool'];
  private readonly getControlState: Hi0AgentRunnerOptions['getControlState'];
  private readonly acquireControl: Hi0AgentRunnerOptions['acquireControl'];
  private readonly releaseControl: Hi0AgentRunnerOptions['releaseControl'];
  private readonly reminders: ReminderScheduler;
  private readonly ownsReminders: boolean;
  private readonly approvalGate: ApprovalGateManager;
  private readonly vault: CredentialVault;
  private readonly mcpManager: ExternalMcpManager;
  private readonly fxAcpConfig?: FxAcpRunnerConfig;
  private readonly fillCredentialInBrowser?: Hi0AgentRunnerOptions['fillCredentialInBrowser'];
  private readonly requestHumanHandoffFn?: Hi0AgentRunnerOptions['requestHumanHandoff'];
  private readonly inspectSystemFn?: Hi0AgentRunnerOptions['inspectSystem'];
  private readonly accessClipboardFn?: Hi0AgentRunnerOptions['accessClipboard'];
  private readonly manageWindowFn?: Hi0AgentRunnerOptions['manageWindow'];
  private readonly onEvent?: (event: AgentStreamEvent) => void;
  private readonly createAgentFn: (options: FxAgentOptions) => FxAgent;

  private agent: FxAgent | null = null;
  private agentSignature: string | null = null;
  private acpClient: FxAcpClient | null = null;
  private acpSignature: string | null = null;
  private activeAcpSessionId: string | null = null;
  private activeRuntimeEngine: AgentRuntimeEngine = 'libfx';
  private activeRuntimeVersion: string | null = null;
  private activeCapabilities: AgentRuntimeCapabilities = {
    subagents: false,
    compaction: false,
    steering: false,
    containerRoot: false,
    nativeShell: false,
  };
  private compacting = false;
  private currentKernelMcpTools: AcpMcpToolDefinition[] = [];
  private runState: AgentRunState = 'idle';
  private activeTurnId: string | null = null;
  private activeAbort: AbortController | null = null;
  private activeFxTurnCancel: (() => Promise<void>) | null = null;
  private previewText = '';
  private activeTool: string | null = null;
  private lastError: string | null = null;
  private dialogOpen = false;
  private humanIntervened = false;
  private activeHandoff: AgentHandoffState | null = null;
  private readonly queue: QueuedTurn[] = [];
  private processing = false;
  private drainPromise: Promise<void> | null = null;
  private closed = false;
  private currentToolExecutor:
    | ((name: string, input: unknown, ctx?: FxToolContext) => Promise<unknown>)
    | null = null;

  constructor(options: Hi0AgentRunnerOptions) {
    this.store = options.store;
    this.toolDefinitions = options.toolDefinitions;
    this.executeTool = options.executeTool;
    this.getControlState = options.getControlState;
    this.acquireControl = options.acquireControl;
    this.releaseControl = options.releaseControl;
    this.fxAcpConfig = options.fxAcp;
    if (options.fxAcp) {
      this.activeRuntimeEngine =
        options.fxAcp.mode === 'container' ? 'fx-acp-container' : 'fx-acp-local';
      this.activeCapabilities = {
        subagents: true,
        compaction: true,
        steering: true,
        containerRoot: options.fxAcp.mode === 'container',
        nativeShell: true,
      };
    }
    this.fillCredentialInBrowser = options.fillCredentialInBrowser;
    this.requestHumanHandoffFn = options.requestHumanHandoff;
    this.inspectSystemFn = options.inspectSystem;
    this.accessClipboardFn = options.accessClipboard;
    this.manageWindowFn = options.manageWindow;
    this.onEvent = options.onEvent;
    this.createAgentFn = options.createAgent ?? ((opts) => createFxAgent(opts));
    this.approvalGate =
      options.approvalGate ??
      new ApprovalGateManager({
        agentDir: this.store.agentDir,
        defaultPolicyMode:
          options.defaultApprovalPolicyMode ?? (options.fxAcp ? 'full-access' : 'strict'),
        onEvent: (ev) => this.emit(ev),
      });
    this.vault = options.vault ?? new CredentialVault(this.store.agentDir);
    this.mcpManager = options.mcpManager ?? new ExternalMcpManager(this.store.agentDir);
    if (options.reminders) {
      this.reminders = options.reminders;
      this.ownsReminders = false;
    } else {
      this.reminders = new ReminderScheduler({
        spaceDir: this.store.spaceDir,
        onTrigger: (reminder) => this.handleReminderTrigger(reminder),
      });
      this.ownsReminders = true;
      this.reminders.start();
    }
  }

  getReminderScheduler(): ReminderScheduler {
    return this.reminders;
  }

  getApprovalGate(): ApprovalGateManager {
    return this.approvalGate;
  }

  getVault(): CredentialVault {
    return this.vault;
  }

  getMcpManager(): ExternalMcpManager {
    return this.mcpManager;
  }

  getActiveHandoff(): AgentHandoffState | null {
    return this.activeHandoff?.active ? { ...this.activeHandoff } : null;
  }

  async resumeFromHandoff(note?: string): Promise<void> {
    const prev = this.activeHandoff;
    const wasActive = Boolean(prev?.active);
    this.activeHandoff = null;
    this.humanIntervened = false;
    const cleanNote = typeof note === 'string' ? note.trim() : '';
    const reason = cleanNote || prev?.reason || 'Human handoff completed';

    this.emit({
      type: 'agent.handoff',
      active: false,
      reason,
      ...(prev?.app ? { app: prev.app } : {}),
      ...(prev?.url ? { url: prev.url } : {}),
    });

    if (cleanNote || wasActive) {
      const prompt = cleanNote
        ? `[Human Handoff Completed]\n${cleanNote}`
        : '[Human Handoff Completed]\nHuman completed the requested step and handed control back. Inspect the current state and continue.';
      await this.sendSystemPrompt(prompt, { dialogOpen: this.dialogOpen });
    }
  }

  private async handleReminderTrigger(reminder: AgentReminder): Promise<void> {
    if (this.closed) return;
    await this.sendSystemPrompt(
      `[Scheduled Reminder: ${reminder.title}]\n${reminder.prompt}`,
      { dialogOpen: false },
    );
  }

  setDialogOpen(open: boolean): void {
    this.dialogOpen = open;
    if (open) {
      this.markAllRead();
    }
  }

  markAllRead(): AgentStatusSnapshot {
    this.store.markAllRead();
    this.emitStatus();
    this.onEvent?.({ type: 'agent.inbox', unreadCount: 0 });
    return this.getStatus();
  }

  notifyHumanTakeover(): void {
    if (this.processing) {
      this.humanIntervened = true;
    }
  }

  notifyAvatarUpdated(): AgentStatusSnapshot {
    this.emitStatus();
    return this.getStatus();
  }

  async notifyConfigUpdated(): Promise<AgentStatusSnapshot> {
    await this.disposeAgent();
    this.lastError = null;
    if (this.runState === 'error') {
      this.runState = 'idle';
    }
    this.emitStatus();
    return this.getStatus();
  }

  async notifySpaceUpdated(nextSpaceDir?: string): Promise<AgentStatusSnapshot> {
    if (nextSpaceDir) {
      this.store.setSpaceDir(nextSpaceDir);
      if (this.ownsReminders) {
        this.reminders.setSpaceDir(this.store.spaceDir);
      }
    }
    return this.notifyConfigUpdated();
  }

  async clearHistory(): Promise<void> {
    await this.cancel();
    await this.disposeAgent();
    this.store.clearHistory();
    this.previewText = '';
    this.activeTool = null;
    this.lastError = null;
    this.runState = 'idle';
    this.emitStatus();
    this.onEvent?.({ type: 'agent.inbox', unreadCount: 0 });
  }

  private hasCredentials(cfg: AgentConfig): boolean {
    const activeProvider = cfg.activeProvider;
    const preset = getProviderPreset(activeProvider);
    if (preset.authMode === 'oauth_pkce' || preset.authMode === 'oauth_device') {
      return Boolean(this.store.resolveProviderOAuth(activeProvider));
    }
    if (this.store.resolveProviderApiKey(activeProvider).apiKey) {
      return true;
    }
    const baseUrl = this.store.resolveProviderBaseUrl(activeProvider);
    if (preset.authMode === 'optional_key' && baseUrl) {
      return true;
    }
    return Boolean(baseUrl && isLoopbackUrl(baseUrl));
  }

  getStatus(): AgentStatusSnapshot {
    const cfg = this.store.getConfig();
    const preset = getProviderPreset(cfg.activeProvider);
    const avatar = this.store.getAvatar();
    return {
      state: this.runState,
      configured: this.hasCredentials(cfg),
      activeProvider: cfg.activeProvider,
      providerLabel: preset.label,
      name: cfg.name,
      model: this.store.resolveProviderModel(cfg.activeProvider),
      hasAvatar: Boolean(avatar),
      avatarUrl: avatar ? `/api/agent/avatar?v=${Math.round(avatar.mtimeMs)}` : null,
      activeTurnId: this.activeTurnId,
      previewText: this.previewText,
      activeTool: this.activeTool,
      inboxCount: this.store.getUnreadCount(),
      queuedCount: this.queue.length,
      lastError: this.lastError,
      runtimeEngine: this.activeRuntimeEngine,
      runtimeVersion: this.activeRuntimeVersion,
      capabilities: { ...this.activeCapabilities },
      compacting: this.compacting,
    };
  }

  async compact(): Promise<{ ok: boolean; message: string }> {
    if (!this.fxAcpConfig) {
      return { ok: false, message: 'Context compaction requires the fx ACP engine' };
    }
    if (this.processing) {
      return { ok: false, message: 'Cannot compact while a turn is in progress' };
    }
    const { turnId } = await this.sendSystemPrompt('/compact', { dialogOpen: this.dialogOpen });
    if (this.drainPromise) {
      await this.drainPromise;
    }
    return { ok: true, message: `Compaction completed (${turnId})` };
  }

  private emit(event: AgentStreamEvent): void {
    this.onEvent?.(event);
  }

  private emitStatus(): void {
    this.emit({ type: 'agent.status', status: this.getStatus() });
  }

  emitThreadsUpdated(): void {
    this.emit({
      type: 'agent.threads.updated',
      spaces: this.store.listSpaces(),
      threads: this.store.listThreads(),
    });
  }

  emitMemoryUpdated(): void {
    this.emit({
      type: 'agent.memory.updated',
      revision: this.store.memoryEngine.getRevision(),
    });
  }

  async sendMessage(
    rawContent: string,
    opts?: { dialogOpen?: boolean; threadId?: string; attachments?: AgentAttachment[] },
  ): Promise<{ queued: boolean; userMessage: AgentMessage }> {
    const attachments = Array.isArray(opts?.attachments) ? opts.attachments : [];
    const content = rawContent.trim() || (attachments.length > 0 ? '请查看我发来的附件。' : '');
    if (!content) {
      throw new Error('消息内容不能为空');
    }
    if (typeof opts?.dialogOpen === 'boolean') {
      this.dialogOpen = opts.dialogOpen;
    }

    const threadId = opts?.threadId?.trim() || undefined;
    const messagePayload: AgentMessage = {
      id: `msg_${randomUUID()}`,
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
      kind: 'chat',
      read: true,
      ...(threadId ? { threadId } : {}),
      ...(attachments.length > 0 ? { attachments } : {}),
    };

    let userMessage: AgentMessage;
    if (threadId) {
      const updated = this.store.appendThreadMessage(threadId, messagePayload);
      if (!updated) {
        throw new Error(`专题会话不存在: ${threadId}`);
      }
      userMessage = messagePayload;
      this.store.memoryEngine.appendJournalEntry({
        msgId: userMessage.id,
        sessionId: threadId,
        role: 'user',
        surface: 'app',
        content,
        createdAt: userMessage.createdAt,
      });
      this.emit({ type: 'agent.message', message: userMessage, threadId });
      this.emitThreadsUpdated();
    } else {
      userMessage = this.store.appendMessage(messagePayload);
      this.store.memoryEngine.appendJournalEntry({
        msgId: userMessage.id,
        sessionId: 'daily',
        role: 'user',
        surface: 'float',
        content,
        createdAt: userMessage.createdAt,
      });
      this.emit({ type: 'agent.message', message: userMessage });
    }

    const attachmentContext =
      attachments.length > 0
        ? `\n\n[Attached workspace files]\n${attachments
            .map((a) => `- /workspace/${a.relPath} (${a.name})`)
            .join('\n')}`
        : '';

    const queued = this.processing;
    this.queue.push({
      id: `turn_${randomUUID()}`,
      input: `${content}${attachmentContext}`,
      kind: 'chat',
      ...(threadId ? { threadId } : {}),
      userMessage,
    });
    this.emitStatus();

    if (!this.processing) {
      this.drainPromise = this.drainQueue();
    }
    return { queued, userMessage };
  }

  async sendSystemPrompt(
    rawPrompt: string,
    opts?: { dialogOpen?: boolean },
  ): Promise<{ queued: boolean; turnId: string }> {
    const content = rawPrompt.trim();
    if (!content) {
      throw new Error('System prompt cannot be empty');
    }
    const queued = this.processing;
    const turnId = `turn_${randomUUID()}`;
    this.queue.push({
      id: turnId,
      input: content,
      kind: 'inbox',
      turnDialogOpen: opts?.dialogOpen ?? false,
    });
    this.emitStatus();
    if (!this.processing) {
      this.drainPromise = this.drainQueue();
    }
    return { queued, turnId };
  }

  triggerHiTap(opts?: { dialogOpen?: boolean }): { queued: boolean; turnId: string } {
    if (typeof opts?.dialogOpen === 'boolean') {
      this.dialogOpen = opts.dialogOpen;
    }
    const queued = this.processing;
    const turnId = `turn_${randomUUID()}`;
    this.queue.push({
      id: turnId,
      input: HI_TURN_PROMPT,
      kind: 'hi',
    });
    this.emitStatus();
    if (!this.processing) {
      this.drainPromise = this.drainQueue();
    }
    return { queued, turnId };
  }

  async cancel(): Promise<void> {
    this.queue.length = 0;
    this.approvalGate.denyAllPending('Turn cancelled');
    this.activeAbort?.abort();
    if (this.activeFxTurnCancel) {
      try {
        await this.activeFxTurnCancel();
      } catch {
        // Ignore cancel errors
      }
    }
    if (this.drainPromise) {
      try {
        await this.drainPromise;
      } catch {
        // Ignore unwind errors
      }
    }
  }

  private async disposeAgent(): Promise<void> {
    if (this.acpClient) {
      const oldAcp = this.acpClient;
      this.acpClient = null;
      this.acpSignature = null;
      this.activeAcpSessionId = null;
      try {
        await oldAcp.close();
      } catch {
        // Ignore close errors
      }
    }
    if (this.agent) {
      const old = this.agent;
      this.agent = null;
      this.agentSignature = null;
      try {
        await old.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  private collectSpaceAttachment(
    relPathRaw: string,
    attachments: Map<string, AgentAttachment>,
  ): void {
    const cleanRel = relPathRaw.replace(/^\/workspace\/?/, '').replace(/^\/+/, '').replace(/\\/g, '/');
    if (!cleanRel || cleanRel.startsWith('.hi0/')) return;
    const root = resolve(this.store.spaceDir);
    const full = resolve(root, cleanRel);
    if (full !== root && !full.startsWith(root + sep)) return;
    if (!existsSync(full)) return;
    let st;
    try {
      st = statSync(full);
    } catch {
      return;
    }
    if (!st.isFile()) return;
    const normalizedRel = relative(root, full).replace(/\\/g, '/');
    if (!normalizedRel || normalizedRel.startsWith('.hi0/') || attachments.has(normalizedRel)) {
      return;
    }
    attachments.set(normalizedRel, {
      id: `att_${randomUUID().slice(0, 8)}`,
      kind: isImageExtension(full) ? 'image' : 'file',
      name: basename(full),
      relPath: normalizedRel,
      url: `/api/space/file?path=${encodeURIComponent(normalizedRel)}`,
      mime: lookupMimeType(full),
      sizeBytes: st.size,
    });
  }

  private async executeInternalSpaceTool(
    name: string,
    input: Record<string, unknown>,
    turnControl: { acquired: boolean },
    signal?: AbortSignal,
    turnMemory?: {
      userTurnText: string;
      spaceId?: string;
      sourceAnchor: string;
      taintedByExternal: boolean;
      receipts: MemoryReceipt[];
    },
  ): Promise<Record<string, unknown>> {
    if (name === 'memory_recall') {
      const query = typeof input.query === 'string' ? input.query : '';
      const rawScope = typeof input.scope === 'string' ? input.scope.trim() : '';
      const scope =
        rawScope || (turnMemory?.spaceId ? `space:${turnMemory.spaceId}` : 'global');
      const includeHistory = Boolean(input.includeHistory);
      const limit = typeof input.limit === 'number' ? input.limit : 6;
      const hits = this.store.memoryEngine.recall({
        query,
        scope,
        includeHistory,
        limit,
      });
      return {
        ok: true,
        count: hits.length,
        cards: hits.map((h) => ({
          id: h.card.id,
          title: h.card.title,
          content: h.card.content,
          kind: h.card.kind,
          scope: h.card.scope,
          status: h.card.status,
          pinned: h.card.pinned,
          provenance: h.card.provenance,
          validFrom: h.card.validFrom,
          validUntil: h.card.validUntil,
          supersededBy: h.card.supersededBy,
        })),
      };
    }

    if (name === 'memory_pin_fact') {
      const title = typeof input.title === 'string' ? input.title : '';
      const content = typeof input.content === 'string' ? input.content : '';
      const kind = (
        ['constraint', 'preference', 'relational', 'fact', 'foresight'].includes(String(input.kind))
          ? String(input.kind)
          : 'fact'
      ) as MemoryCardKind;
      const scope =
        typeof input.scope === 'string' && input.scope.trim()
          ? input.scope.trim()
          : turnMemory?.spaceId
            ? `space:${turnMemory.spaceId}`
            : 'global';
      const validUntil = typeof input.validUntil === 'string' && input.validUntil.trim() ? input.validUntil.trim() : null;
      const verbatimQuote = typeof input.verbatimQuote === 'string' ? input.verbatimQuote : '';
      const pinned = typeof input.pinned === 'boolean' ? input.pinned : undefined;

      const res = this.store.memoryEngine.rememberCard(
        {
          title,
          content,
          kind,
          scope,
          provenance: 'user_explicit',
          pinned,
          validUntil,
          verbatimQuote,
          sourceAnchor: turnMemory?.sourceAnchor ?? null,
        },
        {
          userTurnText: turnMemory?.userTurnText,
          turnTaintedByExternal: turnMemory?.taintedByExternal,
          sourceAnchor: turnMemory?.sourceAnchor,
        },
      );
      if (!res.ok) {
        return { ok: false, error: res.blockedReason ?? '无法写入记忆' };
      }
      if (res.receipt && turnMemory) {
        turnMemory.receipts.push(res.receipt);
      }
      this.emitMemoryUpdated();
      return { ok: true, card: res.card, receipt: res.receipt };
    }

    if (name === 'memory_forget') {
      const q = typeof input.cardIdOrQuery === 'string' ? input.cardIdOrQuery : '';
      const res = this.store.memoryEngine.forgetCard(q);
      if (!res.ok) {
        return { ok: false, error: '未找到匹配的记忆卡片' };
      }
      if (res.receipt && turnMemory) {
        turnMemory.receipts.push(res.receipt);
      }
      this.emitMemoryUpdated();
      return { ok: true, cardId: res.card?.id, receipt: res.receipt };
    }

    if (name === 'memory_list') {
      const scope = typeof input.scope === 'string' && input.scope.trim() ? input.scope.trim() : 'all';
      const kind = ['constraint', 'preference', 'relational', 'fact', 'foresight'].includes(
        String(input.kind),
      )
        ? (String(input.kind) as MemoryCardKind)
        : undefined;
      const cards = this.store.memoryEngine.listCards({ scope, kind });
      return { ok: true, count: cards.length, cards };
    }

    if (name === 'session_scroll') {
      const keywords = typeof input.keywords === 'string' ? input.keywords : '';
      const limit = typeof input.limit === 'number' ? input.limit : 8;
      const items = this.store.memoryEngine.sessionScroll({ keywords, limit });
      return { ok: true, count: items.length, items };
    }

    if (name === 'memory_read') {
      const target = typeof input.target === 'string' ? input.target : 'both';
      const snap = this.store.getMemorySnapshot();
      return {
        ok: true,
        identityPath: snap.identityPath,
        memoryPath: snap.memoryPath,
        ...(target === 'both' || target === 'identity' ? { identity: snap.identity } : {}),
        ...(target === 'both' || target === 'memory' ? { memory: snap.memory } : {}),
      };
    }

    if (name === 'memory_write') {
      const content = typeof input.content === 'string' ? input.content : '';
      if (!content.trim()) {
        return { ok: false, error: 'content is required' };
      }
      const target = input.target === 'identity' ? 'identity' : 'memory';
      const mode = input.mode === 'replace' ? 'replace' : 'append';
      const res = this.store.writeMemoryEntry({ target, mode, content });
      return { ok: true, target, mode, ...res };
    }

    if (name === 'reminder_schedule') {
      const title = typeof input.title === 'string' ? input.title : '';
      const prompt = typeof input.prompt === 'string' ? input.prompt : '';
      const rawSchedule =
        input.schedule && typeof input.schedule === 'object'
          ? (input.schedule as Record<string, unknown>)
          : input;
      const kind = rawSchedule.kind;
      const schedule =
        kind === 'once'
          ? { kind: 'once' as const, runAt: String(rawSchedule.runAt ?? '') }
          : kind === 'interval'
            ? { kind: 'interval' as const, everyMinutes: Number(rawSchedule.everyMinutes) }
            : null;
      if (!schedule) {
        return { ok: false, error: 'schedule kind must be once or interval' };
      }
      const created = this.reminders.add({ title, prompt, schedule });
      return { ok: true, reminder: created };
    }

    if (name === 'reminder_list') {
      return { ok: true, reminders: this.reminders.list() };
    }

    if (name === 'reminder_cancel') {
      const id = typeof input.id === 'string' ? input.id : '';
      if (!id) {
        return { ok: false, error: 'id is required' };
      }
      const removed = this.reminders.remove(id);
      return { ok: removed, id, removed };
    }

    if (name === 'web_fetch') {
      if (turnMemory) turnMemory.taintedByExternal = true;
      const url = typeof input.url === 'string' ? input.url : '';
      const maxChars = typeof input.maxChars === 'number' ? input.maxChars : undefined;
      const fetched = await webFetch({ url, maxChars });
      return fetched as unknown as Record<string, unknown>;
    }

    if (name === 'vault_list') {
      if (this.vault.isLocked()) {
        return { ok: false, code: 'VAULT_LOCKED', error: '密码库已锁定，请先在「密码」应用中解锁' };
      }
      return { ok: true, items: this.vault.list() };
    }

    if (name === 'credential_fill') {
      if (this.vault.isLocked()) {
        return { ok: false, code: 'VAULT_LOCKED', error: '密码库已锁定，请先在「密码」应用中解锁' };
      }
      const idOrDomain =
        typeof input.idOrDomain === 'string'
          ? input.idOrDomain.trim()
          : typeof input.id === 'string'
            ? input.id.trim()
            : typeof input.domain === 'string'
              ? input.domain.trim()
              : '';
      const targetUrl =
        typeof input.targetUrl === 'string'
          ? input.targetUrl.trim()
          : typeof input.url === 'string'
            ? input.url.trim()
            : typeof input.domain === 'string'
              ? input.domain.trim()
              : '';

      if (!idOrDomain) {
        return { ok: false, error: 'idOrDomain is required' };
      }

      const entry = this.vault.resolveSecretForDomain(idOrDomain);
      const domainMismatch = Boolean(entry && targetUrl && !isVaultDomainMatch(entry.domain, targetUrl));
      const risk = classifyToolRisk('credential_fill', { ...input, targetUrl }, { domainMismatch });
      if (risk && this.approvalGate.requiresApproval(risk.risk)) {
        const outcome = await this.approvalGate.requestApproval({
          tool: 'credential_fill',
          risk: risk.risk,
          title: risk.title,
          summary: risk.summary,
          target: risk.target,
          signal,
        });
        if (!outcome.approved) {
          return { ok: false, code: 'APPROVAL_DENIED', error: outcome.error };
        }
      }

      if (!entry) {
        return { ok: false, error: `No matching credential found in vault for "${idOrDomain}"` };
      }
      if (!targetUrl || !isVaultDomainMatch(entry.domain, targetUrl)) {
        return {
          ok: false,
          code: 'DOMAIN_MISMATCH',
          error: `Credential domain "${entry.domain}" does not match target "${targetUrl || '(unscoped)'}"`,
        };
      }
      if (!this.fillCredentialInBrowser) {
        return { ok: false, error: 'Browser credential filling callback is not configured' };
      }

      const fillRes = await this.fillCredentialInBrowser({
        id: entry.id,
        label: entry.label,
        domain: entry.domain,
        username: entry.username,
        secret: entry.secret,
        targetUrl,
        ...(typeof input.usernameSelector === 'string' ? { usernameSelector: input.usernameSelector } : {}),
        ...(typeof input.passwordSelector === 'string' ? { passwordSelector: input.passwordSelector } : {}),
        ...(typeof input.submit === 'boolean' ? { submit: input.submit } : {}),
      });
      return {
        ok: fillRes.ok !== false,
        id: entry.id,
        label: entry.label,
        domain: entry.domain,
        username: entry.username,
        ...(fillRes.error ? { error: fillRes.error } : {}),
      };
    }

    if (name === 'request_human_handoff') {
      const reason =
        typeof input.reason === 'string' && input.reason.trim()
          ? input.reason.trim()
          : 'Human verification required';
      const app = typeof input.app === 'string' && input.app.trim() ? input.app.trim() : undefined;
      const url = typeof input.url === 'string' && input.url.trim() ? input.url.trim() : undefined;

      this.activeHandoff = {
        active: true,
        reason,
        ...(app ? { app } : {}),
        ...(url ? { url } : {}),
      };
      this.humanIntervened = true;
      if (turnControl.acquired && this.getControlState() === 'AGENT_CONTROL') {
        try {
          await this.releaseControl();
          turnControl.acquired = false;
        } catch {
          // Best-effort release before handoff
        }
      }
      await this.requestHumanHandoffFn?.({
        reason,
        ...(app ? { app } : {}),
        ...(url ? { url } : {}),
      });
      this.emit({
        type: 'agent.handoff',
        ...this.activeHandoff,
      });
      return { ok: true, handoff: { ...this.activeHandoff } };
    }

    if (name === 'system_inspect') {
      if (!this.inspectSystemFn) {
        return { ok: false, error: 'System telemetry bridge is not configured' };
      }
      return await this.inspectSystemFn();
    }

    if (name === 'clipboard_access') {
      if (!this.accessClipboardFn) {
        return { ok: false, error: 'Clipboard bridge is not configured' };
      }
      const action = input.action === 'write' ? 'write' : 'read';
      const text = typeof input.text === 'string' ? input.text : undefined;
      return await this.accessClipboardFn({ action, ...(text !== undefined ? { text } : {}) });
    }

    if (name === 'workspace_recent') {
      const limit =
        typeof input.limit === 'number' && Number.isFinite(input.limit)
          ? Math.max(1, Math.min(50, Math.floor(input.limit)))
          : 15;
      const subdir = typeof input.subdir === 'string' ? input.subdir.trim().replace(/^\/+/, '') : '';
      const root = resolve(this.store.spaceDir);
      const targetRoot = subdir ? resolve(root, subdir) : root;
      if (targetRoot !== root && !targetRoot.startsWith(`${root}${sep}`)) {
        return { ok: false, error: 'subdir escapes Space workspace' };
      }
      const collected: Array<{ path: string; sizeBytes: number; modifiedAt: string; mtimeMs: number }> = [];
      const walkRecent = (dirPath: string, depth: number) => {
        if (depth > 4 || collected.length >= 600 || !existsSync(dirPath)) return;
        let entries;
        try {
          entries = readdirSync(dirPath, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
          const full = join(dirPath, entry.name);
          if (entry.isDirectory()) {
            walkRecent(full, depth + 1);
          } else if (entry.isFile()) {
            try {
              const st = statSync(full);
              collected.push({
                path: relative(root, full).replace(/\\/g, '/'),
                sizeBytes: st.size,
                modifiedAt: new Date(st.mtimeMs).toISOString(),
                mtimeMs: st.mtimeMs,
              });
            } catch {
              // Ignore unreadable file
            }
          }
        }
      };
      walkRecent(targetRoot, 0);
      collected.sort((a, b) => b.mtimeMs - a.mtimeMs);
      return {
        ok: true,
        spaceDir: root,
        files: collected.slice(0, limit).map(({ path: p, sizeBytes, modifiedAt }) => ({
          path: p,
          sizeBytes,
          modifiedAt,
        })),
      };
    }

    if (name === 'window_manage') {
      const action =
        typeof input.action === 'string'
          ? (input.action as
              | 'list'
              | 'focus'
              | 'snap'
              | 'maximize'
              | 'unmaximize'
              | 'fullscreen'
              | 'minimize'
              | 'pin'
              | 'close')
          : 'list';
      const target = typeof input.target === 'string' && input.target.trim() ? input.target.trim() : undefined;
      const side =
        input.side === 'left' || input.side === 'right' || input.side === 'center'
          ? input.side
          : undefined;
      if (this.manageWindowFn) {
        return await this.manageWindowFn({ action, ...(target ? { target } : {}), ...(side ? { side } : {}) });
      }
      if (action !== 'list') {
        this.emit({
          type: 'agent.window_action',
          action: { action, ...(target ? { target } : {}), ...(side ? { side } : {}) },
        });
        return { ok: true, dispatched: true, action, target: target ?? null };
      }
      return { ok: true, windows: [] };
    }

    if (name === 'desktop_notify') {
      const title = typeof input.title === 'string' ? input.title.trim() : '';
      if (!title) return { ok: false, error: 'title is required' };
      const body = typeof input.body === 'string' && input.body.trim() ? input.body.trim() : undefined;
      const tone =
        input.tone === 'success' || input.tone === 'warning' || input.tone === 'info'
          ? input.tone
          : 'info';
      const notification = {
        id: `ntf_${randomUUID().slice(0, 8)}`,
        title,
        ...(body ? { body } : {}),
        tone,
        createdAt: new Date().toISOString(),
      } as const;
      this.emit({ type: 'agent.notify', notification });
      return { ok: true, notification };
    }

    return { ok: false, error: `Unknown Space tool: ${name}` };
  }

  private buildTurnToolExecutors(
    turnId: string,
    toolTraces: AgentToolTrace[],
    turnControl: { acquired: boolean },
    attachments: Map<string, AgentAttachment>,
    skillTools: readonly FxAgentHostTool[],
    mcpTools: readonly FxAgentHostTool[],
    turnMemory?: {
      userTurnText: string;
      spaceId?: string;
      sourceAnchor: string;
      taintedByExternal: boolean;
      receipts: MemoryReceipt[];
    },
  ): Map<string, FxAgentHostTool['execute']> {
    const executors = new Map<string, FxAgentHostTool['execute']>();

    for (const def of this.toolDefinitions) {
      executors.set(def.name, async (rawInput: unknown, ctx) => {
        const input =
          rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
            ? (rawInput as Record<string, unknown>)
            : {};

        this.runState = 'acting';
        this.activeTool = def.name;
        this.emitStatus();
        this.emit({
          type: 'agent.tool',
          turnId,
          phase: 'start',
          tool: def.name,
          summary: `${def.name}(${Object.keys(input).join(',')})`,
        });

        const startedAt = Date.now();
        let response: ToolResponse<unknown>;
        try {
          const risk = classifyToolRisk(def.name, input);
          let approvalDeniedError: string | null = null;
          if (risk && this.approvalGate.requiresApproval(risk.risk)) {
            const outcome = await this.approvalGate.requestApproval({
              tool: def.name,
              risk: risk.risk,
              title: risk.title,
              summary: risk.summary,
              target: risk.target,
              signal: ctx?.signal,
            });
            if (!outcome.approved) {
              approvalDeniedError = outcome.error;
            }
          }

          if (approvalDeniedError) {
            response = {
              ok: false,
              epoch: 0,
              controlState: this.getControlState(),
              error: {
                code: 'ACTION_BLOCKED',
                message: `APPROVAL_DENIED: ${approvalDeniedError}`,
              },
              disposition: { delivery: 'not_delivered', retry: 'reobserve_first' },
            };
          } else {
            const currentState = this.getControlState();
            if (currentState === 'PAUSED') {
              response = {
                ok: false,
                epoch: 0,
                controlState: currentState,
                error: {
                  code: 'HUMAN_IN_CONTROL',
                  message: 'Hi0 is currently paused by the human user.',
                },
                disposition: { delivery: 'not_delivered', retry: 'reobserve_first' },
              };
            } else if (this.humanIntervened && currentState === 'HUMAN_TAKEOVER') {
              response = {
                ok: false,
                epoch: 0,
                controlState: currentState,
                error: {
                  code: 'HUMAN_IN_CONTROL',
                  message: 'Human took control during this turn.',
                },
                disposition: { delivery: 'not_delivered', retry: 'reobserve_first' },
              };
            } else {
              if (currentState === 'HUMAN_TAKEOVER' && !this.humanIntervened) {
                await this.acquireControl();
                turnControl.acquired = true;
              }
              response = await this.executeTool(def.name, input);
            }
          }
        } catch (err) {
          response = {
            ok: false,
            epoch: 0,
            controlState: this.getControlState(),
            error: {
              code: 'INTERNAL_ERROR',
              message: err instanceof Error ? err.message : String(err),
            },
            disposition: { delivery: 'not_delivered', retry: 'reobserve_first' },
          };
        }

        const elapsedMs = Date.now() - startedAt;
        toolTraces.push({
          id: `tc_${randomUUID().slice(0, 8)}`,
          tool: def.name,
          summary: `${def.name}(${Object.keys(input).join(',')})`,
          ok: response.ok,
          elapsedMs,
        });

        this.activeTool = null;
        this.runState = 'thinking';
        this.emitStatus();
        this.emit({
          type: 'agent.tool',
          turnId,
          phase: 'end',
          tool: def.name,
          ok: response.ok,
          elapsedMs,
        });

        if (response.ok && response.data && typeof response.data === 'object') {
          const dataObj = response.data as Record<string, unknown>;
          const mimeType = typeof dataObj.mimeType === 'string' ? dataObj.mimeType : '';
          const isImageResponse =
            def.name === 'ui_screenshot' ||
            (def.name === 'workspace_files' && dataObj.kind === 'image') ||
            mimeType.startsWith('image/');
          const base64 = isImageResponse
            ? typeof dataObj.dataBase64 === 'string'
              ? dataObj.dataBase64
              : typeof dataObj.base64 === 'string'
                ? dataObj.base64
                : ''
            : '';
          if (base64) {
            if (def.name === 'ui_screenshot') {
              try {
                const outDir = join(this.store.spaceDir, 'out');
                mkdirSync(outDir, { recursive: true });
                const ts = Date.now();
                const ext = mimeType === 'image/jpeg' ? 'jpg' : 'png';
                let fileName = `shot-${ts}.${ext}`;
                let suffix = 1;
                while (existsSync(join(outDir, fileName))) {
                  suffix += 1;
                  fileName = `shot-${ts}-${suffix}.${ext}`;
                }
                writeFileSync(join(outDir, fileName), Buffer.from(base64, 'base64'));
                this.collectSpaceAttachment(`out/${fileName}`, attachments);
              } catch {
                // Best-effort screenshot persistence
              }
            }

            if (typeof dataObj.savedPath === 'string') {
              this.collectSpaceAttachment(dataObj.savedPath, attachments);
            }

            const sanitizedData: Record<string, unknown> = { ...dataObj };
            if ('base64' in sanitizedData) sanitizedData.base64 = '[attached_image]';
            if ('dataBase64' in sanitizedData) sanitizedData.dataBase64 = '[attached_image]';
            const rich: FxToolResult = {
              type: 'libfx.tool-result',
              text: JSON.stringify({ ...response, data: sanitizedData }),
              images: [
                {
                  type: 'image',
                  mimeType: mimeType || 'image/png',
                  data: base64,
                },
              ],
            };
            return rich;
          }
        }

        if ((def.name === 'shell_exec' || def.name === 'workspace_files') && response.ok) {
          for (const rel of extractWorkspaceRelativePaths(JSON.stringify(input))) {
            this.collectSpaceAttachment(rel, attachments);
          }
          if (def.name === 'workspace_files' && typeof input.path === 'string' && input.action !== 'list') {
            this.collectSpaceAttachment(input.path, attachments);
          }
          if (response.data !== undefined) {
            for (const rel of extractWorkspaceRelativePaths(JSON.stringify(response.data))) {
              this.collectSpaceAttachment(rel, attachments);
            }
          }
        }

        return response;
      });
    }

    for (const spec of INTERNAL_SPACE_TOOLS) {
      executors.set(spec.name, async (rawInput: unknown, ctx) => {
        const input =
          rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
            ? (rawInput as Record<string, unknown>)
            : {};
        this.runState = 'acting';
        this.activeTool = spec.name;
        this.emitStatus();
        this.emit({
          type: 'agent.tool',
          turnId,
          phase: 'start',
          tool: spec.name,
          summary: `${spec.name}(${Object.keys(input).join(',')})`,
        });

        const startedAt = Date.now();
        let result: Record<string, unknown>;
        try {
          result = await this.executeInternalSpaceTool(
            spec.name,
            input,
            turnControl,
            ctx?.signal,
            turnMemory,
          );
        } catch (err) {
          result = { ok: false, error: err instanceof Error ? err.message : String(err) };
        }
        const elapsedMs = Date.now() - startedAt;
        const ok = result.ok !== false;

        toolTraces.push({
          id: `tc_${randomUUID().slice(0, 8)}`,
          tool: spec.name,
          summary: `${spec.name}(${Object.keys(input).join(',')})`,
          ok,
          elapsedMs,
        });

        this.activeTool = null;
        this.runState = 'thinking';
        this.emitStatus();
        this.emit({
          type: 'agent.tool',
          turnId,
          phase: 'end',
          tool: spec.name,
          ok,
          elapsedMs,
        });

        return result;
      });
    }

    for (const skillTool of skillTools) {
      if (executors.has(skillTool.name)) continue;
      executors.set(skillTool.name, async (rawInput: unknown, ctx) => {
        this.runState = 'acting';
        this.activeTool = skillTool.name;
        this.emitStatus();
        this.emit({
          type: 'agent.tool',
          turnId,
          phase: 'start',
          tool: skillTool.name,
          summary: skillTool.name,
        });

        const startedAt = Date.now();
        let ok = true;
        try {
          return await skillTool.execute(rawInput, ctx);
        } catch (err) {
          ok = false;
          throw err;
        } finally {
          const elapsedMs = Date.now() - startedAt;
          toolTraces.push({
            id: `tc_${randomUUID().slice(0, 8)}`,
            tool: skillTool.name,
            summary: skillTool.name,
            ok,
            elapsedMs,
          });
          this.activeTool = null;
          this.runState = 'thinking';
          this.emitStatus();
          this.emit({
            type: 'agent.tool',
            turnId,
            phase: 'end',
            tool: skillTool.name,
            ok,
            elapsedMs,
          });
        }
      });
    }

    for (const mcpTool of mcpTools) {
      if (executors.has(mcpTool.name)) continue;
      executors.set(mcpTool.name, async (rawInput: unknown, ctx) => {
        const input =
          rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
            ? (rawInput as Record<string, unknown>)
            : {};
        this.runState = 'acting';
        this.activeTool = mcpTool.name;
        this.emitStatus();
        this.emit({
          type: 'agent.tool',
          turnId,
          phase: 'start',
          tool: mcpTool.name,
          summary: `${mcpTool.name}(${Object.keys(input).join(',')})`,
        });

        const startedAt = Date.now();
        let ok = true;
        try {
          const serverMeta = this.mcpManager.getToolServer(mcpTool.name);
          const risk = classifyToolRisk(mcpTool.name, input, { isExternalMcp: true });
          if (risk && this.approvalGate.requiresApproval(risk.risk)) {
            const outcome = await this.approvalGate.requestApproval({
              tool: mcpTool.name,
              risk: risk.risk,
              title: risk.title,
              summary: risk.summary,
              target: risk.target ?? serverMeta?.name,
              signal: ctx?.signal,
            });
            if (!outcome.approved) {
              ok = false;
              return { ok: false, code: 'APPROVAL_DENIED', error: outcome.error };
            }
          }
          if (turnMemory) turnMemory.taintedByExternal = true;
          return await mcpTool.execute(rawInput, ctx);
        } catch (err) {
          ok = false;
          throw err;
        } finally {
          const elapsedMs = Date.now() - startedAt;
          toolTraces.push({
            id: `tc_${randomUUID().slice(0, 8)}`,
            tool: mcpTool.name,
            summary: `${mcpTool.name}(${Object.keys(input).join(',')})`,
            ok,
            elapsedMs,
          });
          this.activeTool = null;
          this.runState = 'thinking';
          this.emitStatus();
          this.emit({
            type: 'agent.tool',
            turnId,
            phase: 'end',
            tool: mcpTool.name,
            ok,
            elapsedMs,
          });
        }
      });
    }

    return executors;
  }

  private async shouldUseFxAcp(cfg: AgentConfig): Promise<boolean> {
    if (!this.fxAcpConfig) return false;
    // Codex & Grok subscription OAuth tokens live in host AgentSpaceStore via libfx/chatgpt & libfx/grok.
    if (cfg.activeProvider === 'codex' || cfg.activeProvider === 'grok') {
      return false;
    }
    if (this.fxAcpConfig.mode === 'container' && this.fxAcpConfig.isContainerReady) {
      try {
        const ready = await this.fxAcpConfig.isContainerReady();
        if (!ready) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  private buildKernelMcpToolsList(
    mode: 'container' | 'local',
    skillTools: readonly FxAgentHostTool[],
    mcpTools: readonly FxAgentHostTool[],
  ): AcpMcpToolDefinition[] {
    const tools: AcpMcpToolDefinition[] = [];
    const seen = new Set<string>();
    const skipReplaced = mode === 'container';

    for (const def of this.toolDefinitions) {
      if (skipReplaced && NATIVE_FX_REPLACED_TOOLS.has(def.name)) continue;
      if (seen.has(def.name)) continue;
      seen.add(def.name);
      tools.push({
        name: def.name,
        description: def.description,
        inputSchema: def.inputSchema,
      });
    }

    for (const spec of INTERNAL_SPACE_TOOLS) {
      if (skipReplaced && NATIVE_FX_REPLACED_TOOLS.has(spec.name)) continue;
      if (seen.has(spec.name)) continue;
      seen.add(spec.name);
      tools.push({
        name: spec.name,
        description: spec.description,
        inputSchema: spec.inputSchema,
      });
    }

    for (const extra of [...skillTools, ...mcpTools]) {
      if (seen.has(extra.name)) continue;
      seen.add(extra.name);
      tools.push({
        name: extra.name,
        description: extra.description,
        inputSchema: extra.inputSchema,
      });
    }

    return tools;
  }

  private async ensureFxAcpClient(
    cfg: AgentConfig,
    apiKey: string,
  ): Promise<FxAcpClient> {
    const acpCfg = this.fxAcpConfig;
    if (!acpCfg) {
      throw new Error('fxAcp is not configured');
    }
    const activeProvider = cfg.activeProvider;
    const model = this.store.resolveProviderModel(activeProvider);
    const baseUrl = this.store.resolveProviderBaseUrl(activeProvider);
    const signature = JSON.stringify({
      mode: acpCfg.mode,
      vmName: acpCfg.vmName ?? 'hi0-space',
      cwd: acpCfg.cwd ?? (acpCfg.mode === 'container' ? '/workspace' : this.store.spaceDir),
      activeProvider,
      model,
      baseUrl,
      apiKey,
    });

    if (this.acpClient && this.acpClient.isAlive() && this.acpSignature === signature) {
      return this.acpClient;
    }

    if (this.acpClient) {
      try {
        await this.acpClient.close();
      } catch {
        // Ignore
      }
      this.acpClient = null;
      this.acpSignature = null;
      this.activeAcpSessionId = null;
    }

    const runtimeConfig = buildFxRuntimeConfig({
      activeProvider,
      model,
      baseUrl,
      apiKey,
      runningInContainer: acpCfg.mode === 'container',
    });

    const launchOptions: FxAcpBridgeLaunchOptions = {
      mode: acpCfg.mode,
      vmName: acpCfg.vmName,
      containerBin: acpCfg.containerBin,
      containerExecSpec: acpCfg.containerExecSpec,
      localFxBin: acpCfg.localFxBin,
      localFxHome: acpCfg.localFxHome ?? join(this.store.agentDir, 'fx-home'),
      cwd: acpCfg.cwd ?? (acpCfg.mode === 'container' ? '/workspace' : this.store.spaceDir),
      localBridgeScript: acpCfg.localBridgeScript,
      localKernelMcpScript: acpCfg.localKernelMcpScript,
      runtimeConfig,
      mcpHandler: {
        listTools: () => this.currentKernelMcpTools,
        callTool: async (name, args) => {
          if (!this.currentToolExecutor) {
            return {
              content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'No active turn' }) }],
              isError: true,
            };
          }
          try {
            const raw = await this.currentToolExecutor(name, args);
            return toMcpCallResult(raw);
          } catch (err) {
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    ok: false,
                    error: err instanceof Error ? err.message : String(err),
                  }),
                },
              ],
              isError: true,
            };
          }
        },
      },
      onDiagnostic: acpCfg.onDiagnostic,
    };

    const client = acpCfg.createClient
      ? acpCfg.createClient(launchOptions)
      : new FxAcpClient(launchOptions);
    await client.start();

    this.acpClient = client;
    this.acpSignature = signature;
    this.activeRuntimeEngine = client.runtimeEngine;
    this.activeRuntimeVersion = client.getRuntimeVersion();
    this.activeCapabilities = client.getCapabilities();
    return client;
  }

  private async ensureFxAgent(
    cfg: AgentConfig,
    apiKey: string,
    instructions: string,
    skillTools: readonly FxAgentHostTool[],
    mcpTools: readonly FxAgentHostTool[],
  ): Promise<FxAgent> {
    const activeProvider = cfg.activeProvider;
    const model = this.store.resolveProviderModel(activeProvider);
    const baseUrl = this.store.resolveProviderBaseUrl(activeProvider);
    const oauth = this.store.resolveProviderOAuth(activeProvider);
    const signature = JSON.stringify({
      name: cfg.name,
      activeProvider,
      model,
      baseUrl,
      apiKey,
      hasOAuth: Boolean(oauth?.accessToken),
      instructions,
      skillToolNames: skillTools.map((t) => t.name),
      mcpToolNames: mcpTools.map((t) => t.name),
    });

    if (this.agent && this.agentSignature === signature) {
      return this.agent;
    }

    await this.disposeAgent();

    const sharedTools = this.buildDynamicToolsProxy(skillTools, mcpTools);
    const durability = local({ dir: this.store.checkpointsDir });
    let options: FxAgentOptions;

    if (activeProvider === 'codex') {
      options = {
        name: 'hi0-space',
        provider: 'codex',
        model,
        instructions,
        tools: sharedTools,
        durability,
        credentials: () => {
          const current = this.store.resolveProviderOAuth('codex');
          if (!current) {
            throw new Error('Provider codex is not signed in');
          }
          return current;
        },
        onCredentials: (nextCreds: ProviderOAuthCredentials) => {
          this.store.updateProvider('codex', { oauth: nextCreds });
        },
      };
    } else if (activeProvider === 'grok') {
      options = {
        name: 'hi0-space',
        provider: 'grok',
        model,
        instructions,
        tools: sharedTools,
        durability,
        credentials: () => {
          const current = this.store.resolveProviderOAuth('grok');
          if (!current) {
            throw new Error('Provider grok is not signed in');
          }
          return current;
        },
        onCredentials: (nextCreds: ProviderOAuthCredentials) => {
          this.store.updateProvider('grok', { oauth: nextCreds });
        },
      };
    } else if (activeProvider === 'gateway') {
      options = {
        name: 'hi0-space',
        model,
        apiKey,
        instructions,
        tools: sharedTools,
        durability,
      };
    } else {
      options = {
        name: 'hi0-space',
        model,
        instructions,
        tools: sharedTools,
        durability,
        provider: {
          name: `hi0-${activeProvider}`,
          baseUrl,
          modelDefaults: {
            contextWindow: 128_000,
            supportsToolUse: true,
            supportsVision: true,
          },
        },
        ...(apiKey ? { credentials: async () => ({ apiKey }) } : {}),
      };
    }

    const created = this.createAgentFn(options);
    this.agent = created;
    this.agentSignature = signature;
    return created;
  }

  private buildDynamicToolsProxy(
    skillTools: readonly FxAgentHostTool[],
    mcpTools: readonly FxAgentHostTool[],
  ): FxAgentHostTool[] {
    const tools: FxAgentHostTool[] = this.toolDefinitions.map((def) => ({
      name: def.name,
      description: def.description,
      inputSchema: def.inputSchema,
      idempotent: IDEMPOTENT_TOOLS.has(def.name),
      execute: async (input: unknown, ctx: FxToolContext) => {
        if (!this.currentToolExecutor) {
          throw new Error('No active agent turn');
        }
        return this.currentToolExecutor(def.name, input, ctx);
      },
    }));

    const seenNames = new Set<string>(tools.map((t) => t.name));

    for (const spec of INTERNAL_SPACE_TOOLS) {
      if (seenNames.has(spec.name)) continue;
      seenNames.add(spec.name);
      tools.push({
        name: spec.name,
        description: spec.description,
        inputSchema: spec.inputSchema,
        idempotent: spec.idempotent,
        execute: async (input: unknown, ctx: FxToolContext) => {
          if (!this.currentToolExecutor) {
            throw new Error('No active agent turn');
          }
          return this.currentToolExecutor(spec.name, input, ctx);
        },
      });
    }

    for (const extraTool of [...skillTools, ...mcpTools]) {
      if (seenNames.has(extraTool.name)) continue;
      seenNames.add(extraTool.name);
      tools.push({
        name: extraTool.name,
        description: extraTool.description,
        inputSchema: extraTool.inputSchema,
        idempotent: Boolean(extraTool.idempotent),
        execute: async (input: unknown, ctx: FxToolContext) => {
          if (!this.currentToolExecutor) {
            throw new Error('No active agent turn');
          }
          return this.currentToolExecutor(extraTool.name, input, ctx);
        },
      });
    }

    return tools;
  }

  private async drainQueue(): Promise<void> {
    if (this.processing || this.closed) return;
    this.processing = true;

    try {
      while (this.queue.length > 0 && !this.closed) {
        const nextTurn = this.queue.shift()!;
        await this.runSingleTurn(nextTurn);
      }
    } finally {
      this.processing = false;
      this.drainPromise = null;
      this.activeTurnId = null;
      this.activeTool = null;
      this.previewText = '';
      this.activeAbort = null;
      this.activeFxTurnCancel = null;
      this.currentToolExecutor = null;
      this.emitStatus();
    }
  }

  private buildContextPreambleIfFresh(): string {
    const history = this.store.listMessages(12);
    if (history.length <= 1) return '';
    const lines = history
      .slice(0, -1)
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`);
    return lines.length > 0
      ? `[Recent Space conversation]\n${lines.join('\n')}\n\n[Current input]\n`
      : '';
  }

  private async runSingleTurn(turnItem: QueuedTurn): Promise<void> {
    const cfg = this.store.getConfig();
    const activeProvider = cfg.activeProvider;
    const preset = getProviderPreset(activeProvider);
    const apiKey = this.store.resolveProviderApiKey(activeProvider).apiKey;
    const activeModel = this.store.resolveProviderModel(activeProvider);

    const turnDialogOpen =
      turnItem.kind === 'inbox' ? Boolean(turnItem.turnDialogOpen) : this.dialogOpen;

    const turnThreadId = turnItem.threadId;

    if (!this.hasCredentials(cfg)) {
      this.runState = 'error';
      this.lastError =
        preset.authMode === 'oauth_pkce' || preset.authMode === 'oauth_device'
          ? `请先在设置中登录 ${preset.label}`
          : '请先在设置中配置模型 API Key';
      const errPayload: AgentMessage = {
        id: `msg_${randomUUID()}`,
        role: 'assistant',
        content: this.lastError,
        createdAt: new Date().toISOString(),
        kind: turnItem.kind === 'hi' ? 'hi' : turnDialogOpen ? 'chat' : 'inbox',
        read: turnDialogOpen,
        ...(turnThreadId ? { threadId: turnThreadId } : {}),
        error: 'API_KEY_MISSING',
      };
      const errMsg = turnThreadId
        ? (this.store.appendThreadMessage(turnThreadId, errPayload), errPayload)
        : this.store.appendMessage(errPayload);
      this.emit({
        type: 'agent.message',
        message: errMsg,
        ...(turnThreadId ? { threadId: turnThreadId } : {}),
      });
      if (turnThreadId) {
        this.emitThreadsUpdated();
      } else if (!errMsg.read) {
        this.emit({
          type: 'agent.inbox',
          unreadCount: this.store.getUnreadCount(),
          messageId: errMsg.id,
        });
      }
      this.emitStatus();
      return;
    }

    const turnId = turnItem.id;
    const toolTraces: AgentToolTrace[] = [];
    const turnControl = { acquired: false };
    const abortController = new AbortController();
    const collectedAttachments = new Map<string, AgentAttachment>();
    const beforeOutputFiles = snapshotSpaceOutputFiles(this.store.spaceDir);

    this.activeTurnId = turnId;
    this.activeAbort = abortController;
    this.runState = 'thinking';
    this.previewText = '';
    this.activeTool = null;
    this.lastError = null;
    this.humanIntervened = false;
    this.emitStatus();

    const useFxAcp = await this.shouldUseFxAcp(cfg);
    const runtimeMode: AgentRuntimeEngine = useFxAcp
      ? this.fxAcpConfig?.mode === 'container'
        ? 'fx-acp-container'
        : 'fx-acp-local'
      : 'libfx';

    const memorySnap = this.store.getMemorySnapshot();
    const activeThreadRecord = turnThreadId ? this.store.getThread(turnThreadId) : null;
    const frozenSnapshot = this.store.memoryEngine.buildFrozenPromptSnapshot({
      spaceId: activeThreadRecord?.spaceId,
    });
    const turnMemory = {
      userTurnText: turnItem.userMessage?.content ?? turnItem.input,
      spaceId: activeThreadRecord?.spaceId,
      sourceAnchor: `${turnThreadId ?? 'daily'}#${turnItem.userMessage?.id ?? turnId}`,
      taintedByExternal: false,
      receipts: [] as MemoryReceipt[],
    };
    const loadedSkills = await this.store.loadSkills();
    const loadedMcp = await this.mcpManager.getActiveToolsAndInstructions();
    const instructions = composeAgentInstructions(cfg, {
      identity: memorySnap.identity,
      memory: memorySnap.memory,
      soul: frozenSnapshot.soul,
      userProfile: frozenSnapshot.user,
      coreMemorySummary: frozenSnapshot.coreMemorySummary,
      skillsInstructions: loadedSkills.instructions,
      mcpInstructions: loadedMcp.instructions,
      runtimeMode,
    });

    const perToolExecutors = this.buildTurnToolExecutors(
      turnId,
      toolTraces,
      turnControl,
      collectedAttachments,
      loadedSkills.tools,
      loadedMcp.tools,
      turnMemory,
    );

    this.currentKernelMcpTools = useFxAcp
      ? this.buildKernelMcpToolsList(
          this.fxAcpConfig?.mode ?? 'local',
          loadedSkills.tools,
          loadedMcp.tools,
        )
      : [];
    const kernelToolNames = new Set(this.currentKernelMcpTools.map((t) => t.name));

    this.currentToolExecutor = async (name, input, ctx) => {
      const fn = perToolExecutors.get(name);
      if (!fn) throw new Error(`Unknown tool: ${name}`);
      return fn(input, {
        signal: ctx?.signal ?? abortController.signal,
        executionId: ctx?.executionId ?? `exec_${randomUUID()}`,
        sessionId:
          ctx?.sessionId ??
          (useFxAcp ? this.store.getAcpSessionId() : this.store.getFxSessionId()) ??
          'pending',
        ...(ctx?.observation ? { observation: ctx.observation } : {}),
      });
    };

    let accumulatedText = '';
    let turnError: string | null = null;

    try {
      if (useFxAcp) {
        const client = await this.ensureFxAcpClient(cfg, apiKey);
        const savedSessionId = turnThreadId
          ? (this.store.getThread(turnThreadId)?.acpSessionId ?? null)
          : (this.activeAcpSessionId ?? this.store.getAcpSessionId());
        const ensured = await client.ensureSession({
          sessionId: savedSessionId,
          systemPrompt: instructions,
        });
        if (turnThreadId) {
          if (ensured.sessionId !== savedSessionId) {
            this.store.setThreadAcpSessionId(turnThreadId, ensured.sessionId);
          }
        } else {
          this.activeAcpSessionId = ensured.sessionId;
          if (ensured.sessionId !== savedSessionId) {
            this.store.setAcpSessionId(ensured.sessionId);
          }
        }
        this.activeFxTurnCancel = () => client.cancel(ensured.sessionId);

        const promptText =
          !ensured.resumed && turnItem.kind === 'chat' && !turnThreadId
            ? `${this.buildContextPreambleIfFresh()}${turnItem.input}`
            : turnItem.input;

        const nativeToolStarts = new Map<string, { name: string; startedAt: number; summary: string }>();

        const acpResult = await client.prompt({
          sessionId: ensured.sessionId,
          text: promptText,
          signal: abortController.signal,
          onUpdate: (ev) => {
            if (ev.kind === 'text_delta') {
              accumulatedText += ev.delta;
              this.previewText = accumulatedText;
              this.emit({
                type: 'agent.delta',
                turnId,
                text: accumulatedText,
                ...(turnThreadId ? { threadId: turnThreadId } : {}),
              });
            } else if (ev.kind === 'thought_delta') {
              this.emit({
                type: 'agent.thought',
                turnId,
                text: ev.delta,
                ...(turnThreadId ? { threadId: turnThreadId } : {}),
              });
            } else if (ev.kind === 'compaction') {
              this.compacting = ev.phase === 'start';
              this.emit({
                type: 'agent.compaction',
                turnId,
                phase: ev.phase,
                ...(ev.message ? { message: ev.message } : {}),
                ...(turnThreadId ? { threadId: turnThreadId } : {}),
              });
              this.emitStatus();
            } else if (ev.kind === 'tool_start') {
              const strippedName = ev.toolName.replace(/^(?:mcp_)?hi0-kernel[_:./]/, '');
              if (kernelToolNames.has(strippedName) || kernelToolNames.has(ev.toolName)) {
                return;
              }
              const summary = ev.title || ev.toolName;
              nativeToolStarts.set(ev.toolCallId, {
                name: ev.toolName,
                startedAt: Date.now(),
                summary,
              });
              this.runState = 'acting';
              this.activeTool = ev.toolName;
              this.emitStatus();
              this.emit({
                type: 'agent.tool',
                turnId,
                phase: 'start',
                tool: ev.toolName,
                summary,
                ...(turnThreadId ? { threadId: turnThreadId } : {}),
              });
            } else if (ev.kind === 'tool_end') {
              const started = nativeToolStarts.get(ev.toolCallId);
              if (!started) return;
              nativeToolStarts.delete(ev.toolCallId);
              const elapsedMs = Date.now() - started.startedAt;
              const ok = ev.status !== 'failed';
              toolTraces.push({
                id: `tc_${randomUUID().slice(0, 8)}`,
                tool: started.name,
                summary: started.summary,
                ok,
                elapsedMs,
              });
              this.activeTool = null;
              this.runState = 'thinking';
              this.emitStatus();
              this.emit({
                type: 'agent.tool',
                turnId,
                phase: 'end',
                tool: started.name,
                ok,
                elapsedMs,
                ...(turnThreadId ? { threadId: turnThreadId } : {}),
              });
            }
          },
        });

        this.compacting = false;
        if (!accumulatedText && acpResult.text) {
          accumulatedText = acpResult.text;
        }
        if (acpResult.stopReason === 'cancelled' && !accumulatedText.trim()) {
          turnError = '已停止当前回复';
        }
      } else {
        this.activeRuntimeEngine = 'libfx';
        this.activeRuntimeVersion = '0.0.18';
        this.activeCapabilities = {
          subagents: false,
          compaction: false,
          steering: false,
          containerRoot: false,
          nativeShell: false,
        };

        const fxAgent = await this.ensureFxAgent(
          cfg,
          apiKey,
          instructions,
          loadedSkills.tools,
          loadedMcp.tools,
        );
        let existingSessionId = this.store.getFxSessionId();
        const isFreshSession = !existingSessionId;
        if (!existingSessionId) {
          existingSessionId = await fxAgent.newSessionId();
          this.store.setFxSessionId(existingSessionId);
        }

        const session = fxAgent.session(existingSessionId, {
          model: activeModel,
          instructions,
        });
        this.activeFxTurnCancel = () => session.cancel();

        const promptText: FxSessionPromptInput =
          isFreshSession && turnItem.kind === 'chat'
            ? `${this.buildContextPreambleIfFresh()}${turnItem.input}`
            : turnItem.input;

        const fxTurn = session.prompt(promptText, {
          signal: abortController.signal,
          messageId: turnItem.id,
        });

        for await (const event of fxTurn) {
          if (event.type === 'text_delta' && typeof event.delta === 'string') {
            accumulatedText += event.delta;
            this.previewText = accumulatedText;
            this.emit({ type: 'agent.delta', turnId, text: accumulatedText });
          }
        }

        const result = await fxTurn.result;
        if (result.stopReason === 'error' && result.error) {
          turnError = result.error.message || String(result.error.code ?? 'Agent execution error');
        } else if (result.stopReason === 'cancelled' && !accumulatedText.trim()) {
          turnError = '已停止当前回复';
        }
      }
    } catch (err) {
      if (abortController.signal.aborted && !accumulatedText.trim()) {
        turnError = '已停止当前回复';
      } else {
        turnError = err instanceof Error ? err.message : String(err);
      }
      if (turnError && /FX_|session|checkpoint/i.test(turnError)) {
        if (useFxAcp) {
          if (turnThreadId) {
            this.store.setThreadAcpSessionId(turnThreadId, null);
          } else {
            this.activeAcpSessionId = null;
            this.store.setAcpSessionId(null);
          }
        } else {
          this.store.setFxSessionId(null);
        }
      }
    } finally {
      this.compacting = false;
      this.activeFxTurnCancel = null;
      this.currentToolExecutor = null;
      this.currentKernelMcpTools = [];

      if (turnControl.acquired && this.getControlState() === 'AGENT_CONTROL') {
        try {
          await this.releaseControl();
        } catch {
          // Best-effort control return
        }
      }
    }

    // Collect any newly created or modified files in out/ or downloads/ during this turn
    const afterOutputFiles = snapshotSpaceOutputFiles(this.store.spaceDir);
    for (const [relPath, info] of afterOutputFiles.entries()) {
      const prev = beforeOutputFiles.get(relPath);
      if (!prev || info.mtimeMs > prev.mtimeMs || info.size !== prev.size) {
        this.collectSpaceAttachment(relPath, collectedAttachments);
      }
    }

    const finalText = accumulatedText.trim();
    if (finalText) {
      for (const rel of extractWorkspaceRelativePaths(finalText)) {
        this.collectSpaceAttachment(rel, collectedAttachments);
      }
    }

    const attachments = Array.from(collectedAttachments.values());

    if (finalText || turnError || attachments.length > 0) {
      const replyKind: AgentMessage['kind'] =
        turnItem.kind === 'hi' ? 'hi' : turnDialogOpen ? 'chat' : 'inbox';
      const replyPayload: AgentMessage = {
        id: `msg_${randomUUID()}`,
        role: 'assistant',
        content: finalText || turnError || '',
        createdAt: new Date().toISOString(),
        kind: replyKind,
        read: turnDialogOpen,
        ...(turnThreadId ? { threadId: turnThreadId } : {}),
        ...(toolTraces.length > 0 ? { toolCalls: toolTraces } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(turnMemory.receipts.length > 0 ? { memoryReceipts: turnMemory.receipts } : {}),
        ...(turnError ? { error: turnError } : {}),
      };

      if (finalText) {
        this.store.memoryEngine.appendJournalEntry({
          msgId: replyPayload.id,
          sessionId: turnThreadId ?? 'daily',
          role: 'assistant',
          surface: turnThreadId ? 'app' : 'float',
          content: finalText,
          createdAt: replyPayload.createdAt,
        });
      }

      this.runState = turnError && !finalText ? 'error' : 'idle';
      this.lastError = turnError;
      this.previewText = '';

      if (turnThreadId) {
        const updatedThread = this.store.appendThreadMessage(turnThreadId, replyPayload, {
          markUnread: !turnDialogOpen,
        });
        this.emit({ type: 'agent.message', message: replyPayload, threadId: turnThreadId });
        this.emitThreadsUpdated();

        // Push a concise Echo card into Daily Mainline when a project thread finishes cleanly
        if (updatedThread && !turnError && (attachments.length > 0 || updatedThread.messages.length <= 2)) {
          const space = this.store.listSpaces().find((s) => s.id === updatedThread.spaceId);
          const echoSummary =
            attachments.length > 0
              ? `已产出 ${attachments.map((a) => a.name).slice(0, 2).join('、')}`
              : (finalText.replace(/\s+/g, ' ').slice(0, 48) || '已完成最新一轮推进');
          const echoMsg = this.store.appendMessage({
            id: `msg_${randomUUID()}`,
            role: 'assistant',
            content: `专题「${updatedThread.title}」已更新，点下面卡片可以直接查看。`,
            createdAt: new Date().toISOString(),
            kind: 'inbox',
            read: this.dialogOpen,
            echoThread: {
              threadId: updatedThread.id,
              spaceId: updatedThread.spaceId,
              spaceName: space?.name ?? '专题空间',
              title: updatedThread.title,
              summary: echoSummary,
            },
          });
          this.emit({ type: 'agent.message', message: echoMsg });
        }
      } else {
        const assistantMessage = this.store.appendMessage(replyPayload);
        this.emit({ type: 'agent.message', message: assistantMessage });
        if (!assistantMessage.read) {
          this.emit({
            type: 'agent.inbox',
            unreadCount: this.store.getUnreadCount(),
            messageId: assistantMessage.id,
          });
        }
      }
      this.emitStatus();
    } else {
      this.runState = 'idle';
      this.previewText = '';
      this.emitStatus();
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.approvalGate.denyAllPending('Runner closed');
    if (this.ownsReminders) {
      this.reminders.close();
    }
    await this.cancel();
    await this.disposeAgent();
    await this.mcpManager.closeAll();
    this.store.memoryEngine.close();
  }
}
