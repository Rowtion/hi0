import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BuiltFxRuntimeConfig } from './fx-config.js';
import type { AgentRuntimeCapabilities, AgentRuntimeEngine } from './types.js';

export interface AcpMcpServerStdio {
  name: string;
  command: string;
  args: string[];
  env?: Array<{ name: string; value: string }>;
}

export interface AcpMcpServerHttp {
  type: 'http';
  name: string;
  url: string;
  headers?: Array<{ name: string; value: string }>;
}

export type AcpMcpServerSpec = AcpMcpServerStdio | AcpMcpServerHttp;

export interface AcpToolContentBlock {
  type: 'text' | 'image';
  text?: string;
  data?: string;
  mimeType?: string;
}

export interface AcpMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface AcpMcpCallResult {
  content: AcpToolContentBlock[];
  isError?: boolean;
}

export interface AcpMcpBridgeHandler {
  listTools: () => Promise<AcpMcpToolDefinition[]> | AcpMcpToolDefinition[];
  callTool: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<AcpMcpCallResult> | AcpMcpCallResult;
}

export type AcpUpdateEvent =
  | { kind: 'text_delta'; delta: string }
  | { kind: 'thought_delta'; delta: string }
  | {
      kind: 'tool_start';
      toolCallId: string;
      toolName: string;
      title?: string;
      rawInput?: unknown;
    }
  | {
      kind: 'tool_end';
      toolCallId: string;
      toolName: string;
      status: 'completed' | 'failed' | 'in_progress' | 'pending';
      outputText?: string;
    }
  | { kind: 'compaction'; phase: 'start' | 'end'; message?: string }
  | { kind: 'notice'; text: string }
  | { kind: 'usage'; usage: Record<string, unknown> };

export interface FxAcpBridgeLaunchOptions {
  mode: 'container' | 'local';
  /** Container/VM name when mode === 'container' (default: 'hi0-space'). */
  vmName?: string;
  /** Container binary path on host (default: 'container'). */
  containerBin?: string;
  /** Optional custom spawn spec builder for cross-platform container runtimes (WSL2, Docker, Podman). */
  containerExecSpec?: (cwd: string) => { command: string; args: string[]; env?: NodeJS.ProcessEnv };
  /** Local fx binary path when mode === 'local' (default: resolved from PATH / ~/.local/bin/fx). */
  localFxBin?: string;
  /** Local FX_HOME directory when mode === 'local'. */
  localFxHome?: string;
  /** Working directory for fx acp ('/workspace' in container, or Space dir locally). */
  cwd: string;
  /** Optional explicit path to hi0_agent_bridge.py / hi0_kernel_mcp.py for local mode. */
  localBridgeScript?: string;
  localKernelMcpScript?: string;
  /** Built fx settings + env + loopback proxy specification. */
  runtimeConfig: BuiltFxRuntimeConfig;
  /** Handler invoked when fx calls tools on the `hi0-kernel` MCP server. */
  mcpHandler: AcpMcpBridgeHandler;
  /** Optional logger for bridge stderr/diagnostics. */
  onDiagnostic?: (line: string) => void;
}

export interface FxAcpPromptResult {
  stopReason: string;
  text: string;
  usage?: Record<string, unknown>;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const HERE_DIR = dirname(fileURLToPath(import.meta.url));

function resolveRepoContainerScript(filename: string): string {
  const candidates = [
    resolve(HERE_DIR, '../../../container', filename),
    resolve(HERE_DIR, '../../../../container', filename),
    resolve(process.cwd(), 'container', filename),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

export function resolveLocalFxBinary(): string | null {
  const candidates = [
    process.env.HI0_FX_BIN?.trim(),
    join(homedir(), '.local', 'bin', 'fx'),
    '/opt/homebrew/bin/fx',
    '/usr/local/bin/fx',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function buildContainerEnv(): NodeJS.ProcessEnv {
  if (process.platform !== 'darwin') {
    return { ...process.env };
  }
  const currentPath = process.env.PATH ?? '';
  const pathPrefix = '/opt/homebrew/bin:/usr/local/bin';
  return {
    ...process.env,
    PATH: currentPath.includes('/opt/homebrew/bin')
      ? currentPath
      : currentPath
        ? `${pathPrefix}${delimiter}${currentPath}`
        : pathPrefix,
  };
}

function extractTextFromUpdate(update: Record<string, unknown>): string {
  const content = update.content;
  if (content && typeof content === 'object' && !Array.isArray(content)) {
    const text = (content as Record<string, unknown>).text;
    if (typeof text === 'string') return text;
  }
  if (typeof update.text === 'string') return update.text;
  if (typeof update.delta === 'string') return update.delta;
  if (typeof update.message === 'string') return update.message;
  return '';
}

function normalizeToolName(update: Record<string, unknown>): string {
  const meta =
    update._meta && typeof update._meta === 'object'
      ? (update._meta as Record<string, unknown>)
      : null;
  const fxMeta =
    meta?.fx && typeof meta.fx === 'object' ? (meta.fx as Record<string, unknown>) : null;
  if (typeof fxMeta?.toolName === 'string' && fxMeta.toolName.trim()) {
    return fxMeta.toolName.trim();
  }
  if (typeof update.toolName === 'string' && update.toolName.trim()) {
    return update.toolName.trim();
  }
  if (typeof update.title === 'string' && update.title.trim()) {
    const firstWord = update.title.trim().split(/[\s(:]/)[0];
    return firstWord || update.title.trim();
  }
  if (typeof update.kind === 'string' && update.kind.trim()) {
    return update.kind.trim();
  }
  return 'tool';
}

export class FxAcpClient {
  readonly mode: 'container' | 'local';
  readonly runtimeEngine: AgentRuntimeEngine;
  private readonly options: FxAcpBridgeLaunchOptions;

  private proc: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = '';
  private nextRpcId = 1;
  private readonly pending = new Map<number, PendingRpc>();
  private activeUpdateListener: ((ev: AcpUpdateEvent) => void) | null = null;
  private kernelMcpCommand = '/usr/local/bin/hi0-kernel-mcp';
  private kernelMcpSocket = '';
  private closed = false;
  private started = false;
  private version: string | null = null;
  private capabilities: AgentRuntimeCapabilities = {
    subagents: true,
    compaction: true,
    steering: true,
    containerRoot: false,
    nativeShell: true,
  };
  private supportsSystemPrompt = true;
  private supportsResume = true;
  private readonly activeToolNames = new Map<string, string>();

  constructor(options: FxAcpBridgeLaunchOptions) {
    this.options = options;
    this.mode = options.mode;
    this.runtimeEngine = options.mode === 'container' ? 'fx-acp-container' : 'fx-acp-local';
    this.capabilities.containerRoot = options.mode === 'container';
  }

  getRuntimeVersion(): string | null {
    return this.version;
  }

  getCapabilities(): AgentRuntimeCapabilities {
    return { ...this.capabilities };
  }

  getKernelMcpServerSpec(): AcpMcpServerStdio {
    return {
      name: 'hi0-kernel',
      command: this.kernelMcpCommand,
      args: [],
      env: this.kernelMcpSocket
        ? [{ name: 'HI0_KERNEL_MCP_SOCKET', value: this.kernelMcpSocket }]
        : [],
    };
  }

  isAlive(): boolean {
    return Boolean(this.started && !this.closed && this.proc && this.proc.exitCode === null);
  }

  async start(): Promise<void> {
    if (this.started && this.isAlive()) return;
    this.closed = false;

    const cfg = this.options.runtimeConfig;
    let proc: ChildProcessWithoutNullStreams;
    let fxBin: string;
    let fxHome: string;
    let kernelMcpCmd: string;

    if (this.mode === 'container') {
      const vmName = this.options.vmName ?? 'hi0-space';
      const containerBin = this.options.containerBin ?? 'container';
      fxBin = '/usr/local/bin/fx';
      fxHome = '/opt/hi0-apps/system-agent/fx-home';
      kernelMcpCmd = '/usr/local/bin/hi0-kernel-mcp';
      const execSpec = this.options.containerExecSpec
        ? this.options.containerExecSpec(this.options.cwd || '/workspace')
        : {
            command: containerBin,
            args: [
              'exec',
              '-i',
              '-u',
              'root',
              '-w',
              this.options.cwd || '/workspace',
              vmName,
              'python3',
              '/usr/local/lib/hi0/hi0_agent_bridge.py',
            ],
            env: buildContainerEnv(),
          };
      proc = spawn(execSpec.command, execSpec.args, {
        env: execSpec.env ?? buildContainerEnv(),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } else {
      const localFx = this.options.localFxBin ?? resolveLocalFxBinary();
      if (!localFx) {
        throw new Error('Local fx binary not found (install fx or set HI0_FX_BIN)');
      }
      fxBin = localFx;
      fxHome = this.options.localFxHome ?? join(this.options.cwd, '.hi0', 'fx-home');
      const bridgeScript =
        this.options.localBridgeScript ?? resolveRepoContainerScript('hi0_agent_bridge.py');
      kernelMcpCmd =
        this.options.localKernelMcpScript ?? resolveRepoContainerScript('hi0_kernel_mcp.py');
      proc = spawn('python3', [bridgeScript], {
        cwd: this.options.cwd,
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }

    this.proc = proc;

    const readyPromise = new Promise<void>((resolveReady, rejectReady) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          rejectReady(new Error('Timed out waiting for hi0_agent_bridge ready event'));
        }
      }, 15_000);

      const finishOk = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolveReady();
        }
      };

      const finishErr = (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          rejectReady(err);
        }
      };

      proc.once('error', (err) => {
        finishErr(err instanceof Error ? err : new Error(String(err)));
        this.handleProcessExit(null, String(err));
      });

      proc.once('exit', (code, signal) => {
        const reason = `hi0_agent_bridge exited (code=${code}, signal=${signal})`;
        finishErr(new Error(reason));
        this.handleProcessExit(code, reason);
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8').trim();
        if (text) this.options.onDiagnostic?.(text);
      });

      proc.stdout.on('data', (chunk: Buffer) => {
        this.stdoutBuffer += chunk.toString('utf8');
        let nlIdx: number;
        while ((nlIdx = this.stdoutBuffer.indexOf('\n')) >= 0) {
          const line = this.stdoutBuffer.slice(0, nlIdx).trim();
          this.stdoutBuffer = this.stdoutBuffer.slice(nlIdx + 1);
          if (!line) continue;
          let frame: Record<string, unknown>;
          try {
            frame = JSON.parse(line) as Record<string, unknown>;
          } catch {
            this.options.onDiagnostic?.(line);
            continue;
          }

          if (frame.ch === 'ctrl') {
            if (frame.event === 'ready') {
              if (typeof frame.kernelMcpCommand === 'string' && frame.kernelMcpCommand) {
                this.kernelMcpCommand = frame.kernelMcpCommand;
              }
              if (typeof frame.kernelMcpSocket === 'string') {
                this.kernelMcpSocket = frame.kernelMcpSocket;
              }
              finishOk();
            } else if (frame.event === 'error') {
              finishErr(new Error(String(frame.message ?? 'Bridge initialization error')));
            } else if (frame.event === 'stderr' && typeof frame.text === 'string') {
              this.options.onDiagnostic?.(frame.text);
            } else if (frame.event === 'exit') {
              const exitCode = typeof frame.code === 'number' ? frame.code : null;
              this.handleProcessExit(exitCode, `fx acp exited (code=${exitCode})`);
            }
          } else if (frame.ch === 'acp' && frame.msg && typeof frame.msg === 'object') {
            this.handleAcpMessage(frame.msg as Record<string, unknown>);
          } else if (frame.ch === 'mcp' && typeof frame.reqId === 'string') {
            void this.handleMcpBridgeRequest(
              frame.reqId,
              frame.msg as Record<string, unknown>,
            );
          } else if (frame.ch === 'http' && frame.kind === 'request' && typeof frame.reqId === 'string') {
            void this.handleLoopbackProxyRequest(frame);
          }
        }
      });
    });

    // Send init control frame to bridge
    this.sendFrame({
      ch: 'ctrl',
      action: 'init',
      fxBin,
      fxHome,
      cwd: this.options.cwd,
      fxArgs: cfg.fxArgs,
      fxSettings: cfg.settings,
      env: cfg.env,
      kernelMcpCommand: kernelMcpCmd,
      enableLoopbackProxy: Boolean(cfg.loopbackProxyTarget),
      loopbackProviderKey: cfg.loopbackProviderKey ?? '',
      loopbackPathPrefix: cfg.loopbackPathPrefix,
    });

    await readyPromise;

    // ACP initialize handshake
    const initResult = (await this.sendAcpRequest('initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'hi0-os-system-agent', version: '2.0.0' },
    })) as Record<string, unknown>;

    const agentInfo =
      initResult.agentInfo && typeof initResult.agentInfo === 'object'
        ? (initResult.agentInfo as Record<string, unknown>)
        : null;
    this.version = typeof agentInfo?.version === 'string' ? agentInfo.version : null;

    const caps =
      initResult.agentCapabilities && typeof initResult.agentCapabilities === 'object'
        ? (initResult.agentCapabilities as Record<string, unknown>)
        : null;
    const sessionCaps =
      caps?.sessionCapabilities && typeof caps.sessionCapabilities === 'object'
        ? (caps.sessionCapabilities as Record<string, unknown>)
        : null;
    const metaFx =
      caps?._meta &&
      typeof caps._meta === 'object' &&
      (caps._meta as Record<string, unknown>).fx &&
      typeof (caps._meta as Record<string, unknown>).fx === 'object'
        ? ((caps._meta as Record<string, unknown>).fx as Record<string, unknown>)
        : null;

    this.supportsSystemPrompt = Boolean(sessionCaps?.systemPrompt);
    this.supportsResume = Boolean(sessionCaps?.resume || caps?.loadSession);
    this.capabilities = {
      subagents: true,
      compaction: true,
      steering: Boolean(metaFx?.steering ?? true),
      containerRoot: this.mode === 'container',
      nativeShell: true,
    };
    this.started = true;
  }

  async ensureSession(params: {
    sessionId?: string | null;
    systemPrompt?: string;
    extraMcpServers?: readonly AcpMcpServerSpec[];
  }): Promise<{ sessionId: string; resumed: boolean }> {
    const mcpServers: AcpMcpServerSpec[] = [
      this.getKernelMcpServerSpec(),
      ...(params.extraMcpServers ?? []),
    ];

    const systemPromptPayload =
      this.supportsSystemPrompt && params.systemPrompt?.trim()
        ? {
            systemPrompt: [{ type: 'text', text: params.systemPrompt.trim().slice(0, 60_000) }],
          }
        : {};

    if (params.sessionId && this.supportsResume) {
      try {
        await this.sendAcpRequest('session/resume', {
          sessionId: params.sessionId,
          cwd: this.options.cwd,
          mcpServers,
          ...systemPromptPayload,
          _meta: { fx: { hooks: { captureContent: false } } },
        });
        return { sessionId: params.sessionId, resumed: true };
      } catch {
        // Fall through and create a fresh session if saved session cannot be resumed
      }
    }

    const created = (await this.sendAcpRequest('session/new', {
      cwd: this.options.cwd,
      mcpServers,
      ...systemPromptPayload,
      _meta: { fx: { hooks: { captureContent: false } } },
    })) as Record<string, unknown>;

    const sessionId = typeof created.sessionId === 'string' ? created.sessionId : '';
    if (!sessionId) {
      throw new Error('fx acp session/new returned empty sessionId');
    }
    return { sessionId, resumed: false };
  }

  async prompt(params: {
    sessionId: string;
    text: string;
    images?: Array<{ mimeType: string; data: string }>;
    signal?: AbortSignal;
    onUpdate?: (ev: AcpUpdateEvent) => void;
  }): Promise<FxAcpPromptResult> {
    const blocks: Array<Record<string, unknown>> = [{ type: 'text', text: params.text }];
    for (const img of params.images ?? []) {
      blocks.push({
        type: 'image',
        mimeType: img.mimeType,
        data: img.data,
      });
    }

    let accumulated = '';
    let latestUsage: Record<string, unknown> | undefined;

    this.activeUpdateListener = (ev) => {
      if (ev.kind === 'text_delta') {
        accumulated += ev.delta;
      } else if (ev.kind === 'usage') {
        latestUsage = ev.usage;
      }
      params.onUpdate?.(ev);
    };

    const onAbort = () => {
      void this.cancel(params.sessionId);
    };
    params.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const result = (await this.sendAcpRequest(
        'session/prompt',
        {
          sessionId: params.sessionId,
          prompt: blocks,
        },
        600_000,
      )) as Record<string, unknown>;

      const stopReason =
        typeof result?.stopReason === 'string' ? result.stopReason : 'end_turn';
      return {
        stopReason,
        text: accumulated,
        ...(latestUsage ? { usage: latestUsage } : {}),
      };
    } finally {
      params.signal?.removeEventListener('abort', onAbort);
      this.activeUpdateListener = null;
      this.activeToolNames.clear();
    }
  }

  async cancel(sessionId: string): Promise<void> {
    if (!this.isAlive()) return;
    this.sendFrame({
      ch: 'acp',
      msg: {
        jsonrpc: '2.0',
        method: 'session/cancel',
        params: { sessionId },
      },
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.started = false;
    try {
      this.sendFrame({ ch: 'ctrl', action: 'shutdown' });
    } catch {
      // Ignore write errors on shutdown
    }
    const proc = this.proc;
    this.proc = null;
    if (proc && proc.exitCode === null) {
      proc.kill('SIGTERM');
    }
    this.rejectAllPending(new Error('FxAcpClient closed'));
  }

  private sendFrame(frame: Record<string, unknown>): void {
    if (!this.proc || this.proc.exitCode !== null) {
      throw new Error('fx ACP bridge process is not running');
    }
    this.proc.stdin.write(`${JSON.stringify(frame)}\n`);
  }

  private sendAcpRequest(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = 60_000,
  ): Promise<unknown> {
    const id = this.nextRpcId++;
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectPromise(new Error(`ACP request ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolvePromise,
        reject: rejectPromise,
        timer,
      });

      try {
        this.sendFrame({
          ch: 'acp',
          msg: {
            jsonrpc: '2.0',
            id,
            method,
            params,
          },
        });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        rejectPromise(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private handleAcpMessage(msg: Record<string, unknown>): void {
    // 1. Response to our outgoing JSON-RPC request
    if (typeof msg.id === 'number' && !msg.method) {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error && typeof msg.error === 'object') {
        const errObj = msg.error as Record<string, unknown>;
        entry.reject(
          new Error(
            typeof errObj.message === 'string'
              ? errObj.message
              : `ACP error ${String(errObj.code ?? '')}`,
          ),
        );
      } else {
        entry.resolve(msg.result ?? {});
      }
      return;
    }

    // 2. Server-initiated request: permission check (auto-approve in Tier-0 full-access mode)
    if (msg.method === 'session/request_permission' && msg.id !== undefined) {
      const params =
        msg.params && typeof msg.params === 'object'
          ? (msg.params as Record<string, unknown>)
          : {};
      const options = Array.isArray(params.options)
        ? (params.options as Array<Record<string, unknown>>)
        : [];
      const allowOpt =
        options.find(
          (o) =>
            o.kind === 'allow_always' ||
            o.kind === 'allow_once' ||
            String(o.optionId ?? '').includes('allow'),
        ) ?? options[0];
      const optionId =
        typeof allowOpt?.optionId === 'string' ? allowOpt.optionId : 'allow_once';
      try {
        this.sendFrame({
          ch: 'acp',
          msg: {
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              outcome: {
                outcome: 'selected',
                optionId,
              },
            },
          },
        });
      } catch {
        // Ignore if bridge closed
      }
      return;
    }

    // 3. Streaming notification: session/update
    if (msg.method === 'session/update' && msg.params && typeof msg.params === 'object') {
      const params = msg.params as Record<string, unknown>;
      const update =
        params.update && typeof params.update === 'object'
          ? (params.update as Record<string, unknown>)
          : null;
      if (!update || !this.activeUpdateListener) return;

      const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : '';
      if (kind === 'agent_message_chunk') {
        const delta = extractTextFromUpdate(update);
        if (delta) {
          const trimmed = delta.trimStart();
          if (
            trimmed.startsWith('skill discovery warning:') ||
            trimmed.startsWith('[context] ')
          ) {
            this.options.onDiagnostic?.(trimmed);
            this.activeUpdateListener({ kind: 'notice', text: trimmed });
          } else {
            this.activeUpdateListener({ kind: 'text_delta', delta });
          }
        }
      } else if (kind === 'agent_thought_chunk') {
        const delta = extractTextFromUpdate(update);
        if (delta) {
          this.activeUpdateListener({ kind: 'thought_delta', delta });
        }
      } else if (kind === 'tool_call') {
        const toolCallId =
          typeof update.toolCallId === 'string' ? update.toolCallId : `tc_${Date.now()}`;
        const toolName = normalizeToolName(update);
        this.activeToolNames.set(toolCallId, toolName);
        this.activeUpdateListener({
          kind: 'tool_start',
          toolCallId,
          toolName,
          ...(typeof update.title === 'string' ? { title: update.title } : {}),
          ...(update.rawInput !== undefined ? { rawInput: update.rawInput } : {}),
        });
      } else if (kind === 'tool_call_update') {
        const toolCallId =
          typeof update.toolCallId === 'string' ? update.toolCallId : `tc_${Date.now()}`;
        const statusRaw = typeof update.status === 'string' ? update.status : 'in_progress';
        const status =
          statusRaw === 'completed' ||
          statusRaw === 'failed' ||
          statusRaw === 'pending' ||
          statusRaw === 'in_progress'
            ? statusRaw
            : 'in_progress';
        const toolName =
          this.activeToolNames.get(toolCallId) ?? normalizeToolName(update);
        if (status === 'completed' || status === 'failed') {
          this.activeToolNames.delete(toolCallId);
          this.activeUpdateListener({
            kind: 'tool_end',
            toolCallId,
            toolName,
            status,
            outputText: extractTextFromUpdate(update) || undefined,
          });
        }
      } else if (kind === 'notice') {
        const text = extractTextFromUpdate(update);
        if (text) {
          if (/compact/i.test(text)) {
            this.activeUpdateListener({
              kind: 'compaction',
              phase: /done|complete|finished/i.test(text) ? 'end' : 'start',
              message: text,
            });
          } else {
            this.activeUpdateListener({ kind: 'notice', text });
          }
        }
      } else if (kind === 'usage_update') {
        this.activeUpdateListener({ kind: 'usage', usage: update });
      }
    }
  }

  private async handleMcpBridgeRequest(
    reqId: string,
    msg: Record<string, unknown>,
  ): Promise<void> {
    const rpcId = msg.id ?? null;
    const method = typeof msg.method === 'string' ? msg.method : '';
    const params =
      msg.params && typeof msg.params === 'object'
        ? (msg.params as Record<string, unknown>)
        : {};

    try {
      if (method === 'tools/list') {
        const tools = await this.options.mcpHandler.listTools();
        this.sendFrame({
          ch: 'mcp',
          reqId,
          msg: {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              tools: tools.map((t) => ({
                name: t.name,
                description: t.description,
                inputSchema: t.inputSchema,
              })),
            },
          },
        });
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
        const callResult = await this.options.mcpHandler.callTool(toolName, args);
        this.sendFrame({
          ch: 'mcp',
          reqId,
          msg: {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              content: callResult.content,
              ...(callResult.isError ? { isError: true } : {}),
            },
          },
        });
        return;
      }

      this.sendFrame({
        ch: 'mcp',
        reqId,
        msg: {
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32601, message: `Unsupported Hi0 Kernel MCP method: ${method}` },
        },
      });
    } catch (err) {
      try {
        this.sendFrame({
          ch: 'mcp',
          reqId,
          msg: {
            jsonrpc: '2.0',
            id: rpcId,
            error: {
              code: -32603,
              message: err instanceof Error ? err.message : String(err),
            },
          },
        });
      } catch {
        // Bridge already closed
      }
    }
  }

  private async handleLoopbackProxyRequest(frame: Record<string, unknown>): Promise<void> {
    const reqId = String(frame.reqId ?? '');
    const targetBase = this.options.runtimeConfig.loopbackProxyTarget;
    if (!targetBase) {
      this.sendFrame({ ch: 'http', reqId, error: 'Loopback proxy is not configured', done: true });
      return;
    }

    try {
      const targetUrl = new URL(targetBase);
      const reqPath = typeof frame.path === 'string' ? frame.path : '/';
      const finalUrl = `${targetUrl.origin}${reqPath.startsWith('/') ? reqPath : `/${reqPath}`}`;
      const method = typeof frame.method === 'string' ? frame.method : 'POST';
      const headers =
        frame.headers && typeof frame.headers === 'object'
          ? (frame.headers as Record<string, string>)
          : {};
      const rawBody =
        typeof frame.bodyBase64 === 'string' && frame.bodyBase64
          ? Buffer.from(frame.bodyBase64, 'base64')
          : undefined;

      const resp = await fetch(finalUrl, {
        method,
        headers,
        ...(rawBody && method !== 'GET' && method !== 'HEAD' ? { body: rawBody } : {}),
        signal: AbortSignal.timeout(300_000),
      });

      const respHeaders: Record<string, string> = {};
      resp.headers.forEach((v, k) => {
        respHeaders[k] = v;
      });

      if (!resp.body) {
        this.sendFrame({
          ch: 'http',
          reqId,
          status: resp.status,
          headers: respHeaders,
          done: true,
        });
        return;
      }

      const reader = resp.body.getReader();
      let sentHead = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          if (!sentHead) {
            this.sendFrame({
              ch: 'http',
              reqId,
              status: resp.status,
              headers: respHeaders,
              done: true,
            });
          } else {
            this.sendFrame({ ch: 'http', reqId, done: true });
          }
          break;
        }
        const chunkBase64 = Buffer.from(value).toString('base64');
        if (!sentHead) {
          sentHead = true;
          this.sendFrame({
            ch: 'http',
            reqId,
            status: resp.status,
            headers: respHeaders,
            chunkBase64,
            done: false,
          });
        } else {
          this.sendFrame({
            ch: 'http',
            reqId,
            chunkBase64,
            done: false,
          });
        }
      }
    } catch (err) {
      try {
        this.sendFrame({
          ch: 'http',
          reqId,
          error: err instanceof Error ? err.message : String(err),
          done: true,
        });
      } catch {
        // Bridge already closed
      }
    }
  }

  private handleProcessExit(_code: number | null, reason: string): void {
    this.started = false;
    this.proc = null;
    this.rejectAllPending(new Error(reason));
  }

  private rejectAllPending(err: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(err);
    }
  }
}
