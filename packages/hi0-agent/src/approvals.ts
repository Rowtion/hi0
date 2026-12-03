import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from './vault.js';
import type {
  ApprovalPolicyMode,
  ApprovalRequest,
  ApprovalRiskKind,
  AgentStreamEvent,
} from './types.js';

const APPROVALS_FILE = 'approvals.json';

const NEVER_INTERCEPT_TOOLS = new Set([
  'web_fetch',
  'ui_screenshot',
  'ui_observe',
  'ui_wait',
  'app_list',
  'memory_read',
  'reminder_list',
  'vault_list',
]);

const PAYMENT_REGEX =
  /\b(?:checkout|pay|payment|payments|purchase|billing|order[-_ ]?confirm|confirm[-_ ]?order|place[-_ ]?order|credit[-_ ]?card|card[-_ ]?number|cvv|cvc|stripe[-_ ]?charge|paypal)\b/i;

const DELETE_COMMAND_REGEX =
  /(?:^|[;&|(\s])(?:rm|rmdir|unlink|shred|truncate)\b|\bgit\s+(?:reset\s+--hard|clean\s+-[a-zA-Z]*f)|\b(?:drop\s+(?:table|database|schema)|truncate\s+table|delete\s+from)\b/i;

const DELETE_UI_REGEX =
  /\b(?:delete|remove|destroy|purge|erase|drop|unlink|trash)\b/i;

const INSTALL_REGEX =
  /(?:^|[;&|(\s])(?:apt-get\s+install|apt\s+install|npm\s+install\s+-g|pnpm\s+(?:add|install)\s+-g|yarn\s+global\s+add|pip3?\s+install|brew\s+install)\b|(?:curl|wget)\b[^|]*\|\s*(?:sh|bash|zsh)\b/i;

const PRIVILEGED_REGEX =
  /(?:^|[;&|(\s])(?:sudo|chmod|chown|systemctl)\b/i;

const OUTBOUND_COMMAND_REGEX =
  /(?:^|[;&|(\s])(?:sendmail|mail|mutt)\b|\bcurl\b[^\n]*(?:-X\s*POST|--data(?:-raw|-binary|-urlencode)?|-d\s|-F\s)|\bgh\s+(?:pr|issue)\s+(?:create|comment|close)|\bnpm\s+publish\b/i;

const OUTBOUND_UI_REGEX =
  /\b(?:send|publish|tweet|sendmail|send[-_ ]?(?:email|message|reply)|post[-_ ]?(?:comment|message|status|update)|compose[-_ ]?email)\b/i;

const MCP_PAYMENT_PREFIX_REGEX = /^(?:pay|checkout|purchase|charge|bill)[_-]?/i;
const MCP_DELETE_PREFIX_REGEX = /^(?:delete|remove|destroy|drop|purge|unlink|rmdir)[_-]?/i;
const MCP_INSTALL_PREFIX_REGEX = /^(?:install|uninstall)[_-]?/i;
const MCP_OUTBOUND_PREFIX_REGEX =
  /^(?:send|post|create|update|write|publish|tweet|email|message|patch|put)[_-]?/i;

export interface ToolRiskClassification {
  risk: ApprovalRiskKind;
  title: string;
  summary: string;
  target?: string;
}

export interface ClassifyToolRiskOptions {
  isExternalMcp?: boolean;
  rawToolName?: string;
  domainMismatch?: boolean;
}

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 4 || out.length >= 40) return;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) out.push(trimmed);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1);
    return;
  }
  if (value && typeof value === 'object') {
    for (const val of Object.values(value as Record<string, unknown>)) {
      collectStrings(val, out, depth + 1);
    }
  }
}

function stripMcpPrefix(toolName: string, rawToolName?: string): string {
  if (rawToolName) return rawToolName;
  const match = toolName.match(/^mcp_[a-z0-9_-]+?_(.+)$/i);
  return match?.[1] ?? toolName;
}

function summarizeTarget(input: Record<string, unknown>): string | undefined {
  for (const key of ['url', 'targetUrl', 'domain', 'path', 'command', 'app', 'pkg', 'selector', 'id']) {
    const val = input[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim().slice(0, 160);
    }
  }
  return undefined;
}

export function classifyToolRisk(
  toolName: string,
  rawInput: Record<string, unknown> = {},
  options?: ClassifyToolRiskOptions,
): ToolRiskClassification | null {
  if (NEVER_INTERCEPT_TOOLS.has(toolName)) {
    return null;
  }

  const input = rawInput ?? {};
  if (toolName === 'workspace_files') {
    const action = typeof input.action === 'string' ? input.action.toLowerCase() : 'list';
    if (action === 'list' || action === 'read' || action === 'stat') {
      return null;
    }
    if (action === 'delete' || action === 'remove' || action === 'rm' || action === 'unlink') {
      const target = summarizeTarget(input);
      return {
        risk: 'delete',
        title: '确认删除工作区文件',
        summary: target ? `workspace_files(${action}): ${target}` : `workspace_files(${action})`,
        target,
      };
    }
    return null;
  }

  if (toolName === 'credential_fill') {
    const hasScope =
      (typeof input.url === 'string' && input.url.trim().length > 0) ||
      (typeof input.targetUrl === 'string' && input.targetUrl.trim().length > 0) ||
      (typeof input.domain === 'string' && input.domain.trim().length > 0);
    if (!hasScope || options?.domainMismatch) {
      return {
        risk: 'privileged',
        title: '确认跨域或未限定域名的凭据填充',
        summary: options?.domainMismatch
          ? 'Requested credential fill does not match target domain'
          : 'Credential fill invoked without explicit scoped domain/URL',
        target: summarizeTarget(input),
      };
    }
    return null;
  }

  const strings: string[] = [];
  collectStrings(input, strings);
  const combinedText = strings.join(' ');
  const target = summarizeTarget(input);

  if (toolName === 'app_install') {
    return {
      risk: 'install',
      title: '确认安装应用或软件包',
      summary: target ? `app_install: ${target}` : 'app_install',
      target,
    };
  }

  if (options?.isExternalMcp) {
    const baseName = stripMcpPrefix(toolName, options.rawToolName);
    if (MCP_PAYMENT_PREFIX_REGEX.test(baseName) || PAYMENT_REGEX.test(baseName) || PAYMENT_REGEX.test(combinedText)) {
      return {
        risk: 'payment',
        title: '确认支付相关外部工具调用',
        summary: `${toolName}${target ? `: ${target}` : ''}`,
        target,
      };
    }
    if (MCP_DELETE_PREFIX_REGEX.test(baseName)) {
      return {
        risk: 'delete',
        title: '确认删除相关外部工具调用',
        summary: `${toolName}${target ? `: ${target}` : ''}`,
        target,
      };
    }
    if (MCP_INSTALL_PREFIX_REGEX.test(baseName)) {
      return {
        risk: 'install',
        title: '确认安装相关外部工具调用',
        summary: `${toolName}${target ? `: ${target}` : ''}`,
        target,
      };
    }
    if (PRIVILEGED_REGEX.test(baseName) || PRIVILEGED_REGEX.test(combinedText)) {
      return {
        risk: 'privileged',
        title: '确认敏感权限外部工具调用',
        summary: `${toolName}${target ? `: ${target}` : ''}`,
        target,
      };
    }
    if (MCP_OUTBOUND_PREFIX_REGEX.test(baseName) || OUTBOUND_UI_REGEX.test(baseName)) {
      return {
        risk: 'outbound',
        title: '确认外发/写入类外部工具调用',
        summary: `${toolName}${target ? `: ${target}` : ''}`,
        target,
      };
    }
    return null;
  }

  // Payment checks across desktop/shell tools
  if (PAYMENT_REGEX.test(toolName) || PAYMENT_REGEX.test(combinedText)) {
    return {
      risk: 'payment',
      title: '确认支付或结账操作',
      summary: target ? `${toolName}: ${target}` : toolName,
      target,
    };
  }

  if (toolName === 'shell_exec') {
    const command = typeof input.command === 'string' ? input.command : combinedText;
    if (DELETE_COMMAND_REGEX.test(command)) {
      return {
        risk: 'delete',
        title: '确认执行删除命令',
        summary: command.slice(0, 180),
        target: command.slice(0, 160),
      };
    }
    if (INSTALL_REGEX.test(command)) {
      return {
        risk: 'install',
        title: '确认安装软件包或脚本',
        summary: command.slice(0, 180),
        target: command.slice(0, 160),
      };
    }
    if (PRIVILEGED_REGEX.test(command)) {
      return {
        risk: 'privileged',
        title: '确认执行提权/权限变更命令',
        summary: command.slice(0, 180),
        target: command.slice(0, 160),
      };
    }
    if (OUTBOUND_COMMAND_REGEX.test(command)) {
      return {
        risk: 'outbound',
        title: '确认外发网络请求或消息',
        summary: command.slice(0, 180),
        target: command.slice(0, 160),
      };
    }
    return null;
  }

  // Desktop UI actions (`ui_act`, `ui_type`, `ui_pointer`, `app_launch`, etc.)
  if (DELETE_UI_REGEX.test(combinedText)) {
    return {
      risk: 'delete',
      title: '确认界面删除操作',
      summary: target ? `${toolName}: ${target}` : toolName,
      target,
    };
  }
  if (OUTBOUND_UI_REGEX.test(combinedText)) {
    return {
      risk: 'outbound',
      title: '确认外发或发布操作',
      summary: target ? `${toolName}: ${target}` : toolName,
      target,
    };
  }
  if (PRIVILEGED_REGEX.test(combinedText)) {
    return {
      risk: 'privileged',
      title: '确认系统权限相关操作',
      summary: target ? `${toolName}: ${target}` : toolName,
      target,
    };
  }

  return null;
}

export function requiresHumanApproval(
  risk: ApprovalRiskKind,
  mode: ApprovalPolicyMode,
): boolean {
  // Tier-0 inside isolated Hi0 OS container defaults to full automatic approval.
  if (mode === 'full-access') {
    return false;
  }
  // CRITICAL INVARIANT: payment & delete ALWAYS require explicit human confirmation in strict/permissive modes.
  if (risk === 'payment' || risk === 'delete') {
    return true;
  }
  return mode === 'strict';
}

export type ApprovalOutcome =
  | { approved: true; id: string }
  | { approved: false; id: string; decision: 'deny' | 'aborted'; error: string };

interface PendingApprovalEntry {
  request: ApprovalRequest;
  resolve: (outcome: ApprovalOutcome) => void;
  cleanupAbort?: () => void;
}

interface PersistedApprovalsConfig {
  policyMode: ApprovalPolicyMode;
}

export interface ApprovalGateManagerOptions {
  agentDir?: string;
  policyMode?: ApprovalPolicyMode;
  defaultPolicyMode?: ApprovalPolicyMode;
  onEvent?: (event: AgentStreamEvent) => void;
}

export class ApprovalGateManager {
  private readonly configPath: string | null;
  private readonly agentDir: string | null;
  private readonly defaultPolicyMode: ApprovalPolicyMode;
  private readonly onEvent?: (event: AgentStreamEvent) => void;
  private policyMode: ApprovalPolicyMode;
  private readonly pending = new Map<string, PendingApprovalEntry>();

  constructor(options?: ApprovalGateManagerOptions) {
    this.agentDir = options?.agentDir ?? null;
    this.configPath = this.agentDir ? join(this.agentDir, APPROVALS_FILE) : null;
    this.defaultPolicyMode = options?.defaultPolicyMode ?? 'strict';
    this.onEvent = options?.onEvent;
    this.policyMode = options?.policyMode ?? this.loadPersistedPolicyMode();
  }

  private loadPersistedPolicyMode(): ApprovalPolicyMode {
    if (!this.configPath || !existsSync(this.configPath)) {
      return this.defaultPolicyMode;
    }
    try {
      const parsed = JSON.parse(readFileSync(this.configPath, 'utf8')) as Partial<PersistedApprovalsConfig>;
      if (parsed.policyMode === 'permissive' || parsed.policyMode === 'full-access' || parsed.policyMode === 'strict') {
        return parsed.policyMode;
      }
      return this.defaultPolicyMode;
    } catch {
      return this.defaultPolicyMode;
    }
  }

  private savePolicyMode(): void {
    if (!this.configPath || !this.agentDir) return;
    writeFileAtomic(
      this.configPath,
      `${JSON.stringify({ policyMode: this.policyMode } satisfies PersistedApprovalsConfig, null, 2)}\n`,
      0o600,
    );
  }

  getPolicyMode(): ApprovalPolicyMode {
    return this.policyMode;
  }

  setPolicyMode(mode: ApprovalPolicyMode): ApprovalPolicyMode {
    this.policyMode =
      mode === 'permissive' || mode === 'full-access' || mode === 'strict'
        ? mode
        : this.defaultPolicyMode;
    this.savePolicyMode();
    return this.policyMode;
  }

  requiresApproval(risk: ApprovalRiskKind): boolean {
    return requiresHumanApproval(risk, this.policyMode);
  }

  listPending(): ApprovalRequest[] {
    return Array.from(this.pending.values()).map((entry) => ({ ...entry.request }));
  }

  requestApproval(params: {
    tool: string;
    risk: ApprovalRiskKind;
    title: string;
    summary: string;
    target?: string;
    signal?: AbortSignal;
  }): Promise<ApprovalOutcome> {
    const id = `apr_${randomUUID().slice(0, 10)}`;
    if (params.signal?.aborted) {
      return Promise.resolve({
        approved: false,
        id,
        decision: 'aborted',
        error: `Approval cancelled before prompt for ${params.tool}`,
      });
    }

    const request: ApprovalRequest = {
      id,
      tool: params.tool,
      risk: params.risk,
      title: params.title,
      summary: params.summary,
      ...(params.target ? { target: params.target } : {}),
      createdAt: new Date().toISOString(),
    };

    return new Promise<ApprovalOutcome>((resolve) => {
      const onAbort = () => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        this.onEvent?.({ type: 'agent.approval.resolved', id, decision: 'deny' });
        resolve({
          approved: false,
          id,
          decision: 'aborted',
          error: `Approval cancelled for ${params.tool}`,
        });
      };

      let cleanupAbort: (() => void) | undefined;
      if (params.signal) {
        params.signal.addEventListener('abort', onAbort, { once: true });
        cleanupAbort = () => params.signal?.removeEventListener('abort', onAbort);
      }

      this.pending.set(id, { request, resolve, cleanupAbort });
      this.onEvent?.({ type: 'agent.approval.requested', request });
    });
  }

  resolve(id: string, decision: 'approve' | 'deny'): boolean {
    const entry = this.pending.get(id);
    if (!entry) return false;
    this.pending.delete(id);
    entry.cleanupAbort?.();
    this.onEvent?.({ type: 'agent.approval.resolved', id, decision });

    if (decision === 'approve') {
      entry.resolve({ approved: true, id });
    } else {
      entry.resolve({
        approved: false,
        id,
        decision: 'deny',
        error: `User denied ${entry.request.risk} action (${entry.request.tool})`,
      });
    }
    return true;
  }

  denyAllPending(reason = 'Approval gate closed'): void {
    for (const [id, entry] of this.pending.entries()) {
      this.pending.delete(id);
      entry.cleanupAbort?.();
      this.onEvent?.({ type: 'agent.approval.resolved', id, decision: 'deny' });
      entry.resolve({
        approved: false,
        id,
        decision: 'aborted',
        error: reason,
      });
    }
  }
}
