import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from './vault.js';
import type { FxAgentHostTool } from 'libfx';
import { createMcpAdapter, type McpAdapter, type McpClient } from 'libfx/mcp';
import type { ExternalMcpServerConfig } from './types.js';

const DEFAULT_MCP_TIMEOUT_MS = 15_000;
const MCP_PROTOCOL_VERSION = '2024-11-05';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: number;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

function parseSseJsonRpc(bodyText: string, expectedId: number): JsonRpcResponse | null {
  const blocks = bodyText.split(/\r?\n\r?\n/);
  let fallback: JsonRpcResponse | null = null;
  for (const block of blocks) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart());
    if (dataLines.length === 0) continue;
    const payload = dataLines.join('\n').trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const parsed = JSON.parse(payload) as JsonRpcResponse | JsonRpcResponse[];
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        if (item.id === expectedId) return item;
        if (item.result !== undefined || item.error !== undefined) {
          fallback = item;
        }
      }
    } catch {
      // Skip non-JSON SSE chunks
    }
  }
  return fallback;
}

export interface AddMcpServerInput {
  id?: string;
  name: string;
  transport: 'http' | 'stdio';
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  enabled?: boolean;
}

class StdioMcpClient implements McpClient {
  private readonly command: string;
  private readonly args: string[];
  private readonly timeoutMs: number;
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private buffer = '';
  private stderrTail = '';
  private readonly pending = new Map<number, PendingRpc>();
  private serverVersion: { name?: string } | undefined;
  private closed = false;

  constructor(command: string, args: string[] = [], timeoutMs = DEFAULT_MCP_TIMEOUT_MS) {
    this.command = command;
    this.args = args;
    this.timeoutMs = timeoutMs;
  }

  async connect(): Promise<void> {
    if (this.closed) {
      throw new Error('MCP stdio client is closed');
    }
    if (!this.child) {
      const child = spawn(this.command, this.args, {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.child = child;

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        this.buffer += chunk;
        let idx = this.buffer.indexOf('\n');
        while (idx !== -1) {
          const line = this.buffer.slice(0, idx).replace(/\r$/, '').trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (line) {
            this.handleLine(line);
          }
          idx = this.buffer.indexOf('\n');
        }
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        this.stderrTail = `${this.stderrTail}${chunk}`.slice(-2048);
      });

      child.on('error', (err) => {
        this.rejectAllPending(new Error(`MCP stdio process error: ${err.message}`));
      });

      child.on('close', (code, signal) => {
        const suffix = this.stderrTail.trim() ? `: ${this.stderrTail.trim()}` : '';
        this.rejectAllPending(
          new Error(`MCP stdio process exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})${suffix}`),
        );
        this.child = null;
      });
    }

    const initResult = (await this.request('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'hi0-agent', version: '2.0.0' },
    })) as { serverInfo?: { name?: string } } | undefined;
    if (initResult?.serverInfo && typeof initResult.serverInfo.name === 'string') {
      this.serverVersion = { name: initResult.serverInfo.name };
    }
    this.notify('notifications/initialized', {});
  }

  private handleLine(line: string): void {
    if (!line.startsWith('{') && !line.startsWith('[')) return;
    let parsed: JsonRpcResponse | JsonRpcResponse[];
    try {
      parsed = JSON.parse(line) as JsonRpcResponse | JsonRpcResponse[];
    } catch {
      return;
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const msg of items) {
      if (!msg || typeof msg !== 'object') continue;
      if (typeof msg.id !== 'number') continue;
      const waiter = this.pending.get(msg.id);
      if (!waiter) continue;
      this.pending.delete(msg.id);
      clearTimeout(waiter.timer);
      if (msg.error) {
        waiter.reject(new Error(msg.error.message || `MCP error (${msg.error.code ?? -1})`));
      } else {
        waiter.resolve(msg.result);
      }
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [id, waiter] of this.pending.entries()) {
      clearTimeout(waiter.timer);
      waiter.reject(err);
      this.pending.delete(id);
    }
  }

  private writeMessage(msg: JsonRpcRequest): void {
    if (!this.child || this.child.killed || !this.child.stdin.writable) {
      throw new Error('MCP stdio process is not running');
    }
    this.child.stdin.write(`${JSON.stringify(msg)}\n`);
  }

  private notify(method: string, params?: Record<string, unknown>): void {
    this.writeMessage({ jsonrpc: '2.0', method, ...(params ? { params } : {}) });
  }

  private request(
    method: string,
    params?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (signal?.aborted) {
      return Promise.reject(new Error('MCP request aborted'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const cleanupAbort = () => {
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        clearTimeout(entry.timer);
        cleanupAbort();
        reject(new Error('MCP request aborted'));
      };
      const timer = setTimeout(() => {
        this.pending.delete(id);
        cleanupAbort();
        reject(new Error(`MCP request ${method} timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);

      this.pending.set(id, {
        resolve: (value) => {
          cleanupAbort();
          resolve(value);
        },
        reject: (err) => {
          cleanupAbort();
          reject(err);
        },
        timer,
      });

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      try {
        this.writeMessage({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        cleanupAbort();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  getServerVersion(): { name?: string } | undefined {
    return this.serverVersion;
  }

  async listTools(params?: { cursor: string }): Promise<unknown> {
    return this.request('tools/list', params ? { cursor: params.cursor } : {});
  }

  async callTool(
    params: { name: string; arguments?: unknown; _meta?: { 'libfx/correlationId': string } },
    _resultSchema?: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<unknown> {
    return this.request(
      'tools/call',
      {
        name: params.name,
        arguments: params.arguments ?? {},
        ...(params._meta ? { _meta: params._meta } : {}),
      },
      options?.signal,
    );
  }

  async listResources(params?: { cursor: string }): Promise<unknown> {
    return this.request('resources/list', params ? { cursor: params.cursor } : {});
  }

  async readResource(params: { uri: string }): Promise<unknown> {
    return this.request('resources/read', { uri: params.uri });
  }

  async getPrompt(params: { name: string; arguments?: Record<string, string> }): Promise<unknown> {
    return this.request('prompts/get', {
      name: params.name,
      ...(params.arguments ? { arguments: params.arguments } : {}),
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.rejectAllPending(new Error('MCP stdio client closed'));
    const child = this.child;
    this.child = null;
    if (!child) return;
    try {
      child.stdin.end();
    } catch {
      // Ignore stdin close error
    }
    if (!child.killed) {
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const killTimer = setTimeout(() => {
          try {
            if (!child.killed) child.kill('SIGKILL');
          } catch {
            // Ignore kill error
          }
          resolve();
        }, 250);
        child.once('close', () => {
          clearTimeout(killTimer);
          resolve();
        });
      });
    }
  }
}

class HttpMcpClient implements McpClient {
  private readonly url: string;
  private readonly headers: Record<string, string>;
  private readonly timeoutMs: number;
  private nextId = 1;
  private sessionId: string | null = null;
  private serverVersion: { name?: string } | undefined;
  private closed = false;

  constructor(
    url: string,
    headers: Record<string, string> = {},
    timeoutMs = DEFAULT_MCP_TIMEOUT_MS,
  ) {
    this.url = url;
    this.headers = headers;
    this.timeoutMs = timeoutMs;
  }

  async connect(): Promise<void> {
    if (this.closed) {
      throw new Error('MCP HTTP client is closed');
    }
    const initResult = (await this.request('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'hi0-agent', version: '2.0.0' },
    })) as { serverInfo?: { name?: string } } | undefined;
    if (initResult?.serverInfo && typeof initResult.serverInfo.name === 'string') {
      this.serverVersion = { name: initResult.serverInfo.name };
    }
    await this.notify('notifications/initialized', {});
  }

  private buildHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...this.headers,
      ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
    };
  }

  private async notify(method: string, params?: Record<string, unknown>): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('MCP notify timeout')), this.timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }),
        signal: controller.signal,
      });
      await res.body?.cancel().catch(() => undefined);
    } catch {
      // Notifications are best-effort if server doesn't handle notification POST
    } finally {
      clearTimeout(timer);
    }
  }

  private async request(
    method: string,
    params?: Record<string, unknown>,
    externalSignal?: AbortSignal,
  ): Promise<unknown> {
    if (this.closed) {
      throw new Error('MCP HTTP client is closed');
    }
    if (externalSignal?.aborted) {
      throw new Error('MCP request aborted');
    }

    const id = this.nextId++;
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort(externalSignal?.reason ?? new Error('Aborted'));
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(
      () => controller.abort(new Error(`MCP request ${method} timed out after ${this.timeoutMs}ms`)),
      this.timeoutMs,
    );

    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method,
          ...(params ? { params } : {}),
        } satisfies JsonRpcRequest),
        signal: controller.signal,
      });

      const returnedSessionId = response.headers.get('mcp-session-id');
      if (returnedSessionId) {
        this.sessionId = returnedSessionId;
      }

      const contentType = response.headers.get('content-type') ?? '';
      const rawText = await response.text();

      if (!response.ok) {
        throw new Error(`MCP HTTP ${response.status}: ${rawText.slice(0, 300) || response.statusText}`);
      }

      let rpc: JsonRpcResponse | null = null;
      if (contentType.includes('text/event-stream')) {
        rpc = parseSseJsonRpc(rawText, id);
      } else if (rawText.trim()) {
        const parsed = JSON.parse(rawText) as JsonRpcResponse | JsonRpcResponse[];
        if (Array.isArray(parsed)) {
          rpc = parsed.find((m) => m?.id === id) ?? parsed[0] ?? null;
        } else {
          rpc = parsed;
        }
      }

      if (!rpc) {
        throw new Error(`MCP server returned empty or unparseable JSON-RPC response for ${method}`);
      }
      if (rpc.error) {
        throw new Error(rpc.error.message || `MCP error (${rpc.error.code ?? -1})`);
      }
      return rpc.result;
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  getServerVersion(): { name?: string } | undefined {
    return this.serverVersion;
  }

  async listTools(params?: { cursor: string }): Promise<unknown> {
    return this.request('tools/list', params ? { cursor: params.cursor } : {});
  }

  async callTool(
    params: { name: string; arguments?: unknown; _meta?: { 'libfx/correlationId': string } },
    _resultSchema?: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<unknown> {
    return this.request(
      'tools/call',
      {
        name: params.name,
        arguments: params.arguments ?? {},
        ...(params._meta ? { _meta: params._meta } : {}),
      },
      options?.signal,
    );
  }

  async listResources(params?: { cursor: string }): Promise<unknown> {
    return this.request('resources/list', params ? { cursor: params.cursor } : {});
  }

  async readResource(params: { uri: string }): Promise<unknown> {
    return this.request('resources/read', { uri: params.uri });
  }

  async getPrompt(params: { name: string; arguments?: Record<string, string> }): Promise<unknown> {
    return this.request('prompts/get', {
      name: params.name,
      ...(params.arguments ? { arguments: params.arguments } : {}),
    });
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

interface ActiveServerHandle {
  signature: string;
  adapter: McpAdapter;
  toolNames: string[];
}

function sanitizePrefixSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'server';
}

function validateServerConfigInput(input: AddMcpServerInput): void {
  if (!input.name || !input.name.trim()) {
    throw new Error('MCP server name is required');
  }
  if (input.transport === 'http') {
    if (!input.url || !input.url.trim()) {
      throw new Error('MCP HTTP url is required');
    }
    let parsed: URL;
    try {
      parsed = new URL(input.url.trim());
    } catch {
      throw new Error(`Invalid MCP server URL: ${input.url}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported MCP HTTP protocol: ${parsed.protocol}`);
    }
  } else if (input.transport === 'stdio') {
    if (!input.command || !input.command.trim()) {
      throw new Error('MCP stdio command is required');
    }
  } else {
    throw new Error(`Unsupported MCP transport: ${String(input.transport)}`);
  }
}

function serverSignature(cfg: ExternalMcpServerConfig): string {
  return JSON.stringify({
    id: cfg.id,
    name: cfg.name,
    transport: cfg.transport,
    url: cfg.url ?? '',
    headers: cfg.headers ?? {},
    command: cfg.command ?? '',
    args: cfg.args ?? [],
  });
}

export class ExternalMcpManager {
  readonly agentDir: string;
  private readonly configPath: string;
  private readonly timeoutMs: number;
  private readonly activeAdapters = new Map<string, ActiveServerHandle>();
  private readonly externalToolToServer = new Map<string, ExternalMcpServerConfig>();

  constructor(agentDir: string, options?: { timeoutMs?: number }) {
    this.agentDir = agentDir;
    this.configPath = join(agentDir, 'mcp-servers.json');
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS;
  }

  private ensureDir(): void {
    mkdirSync(this.agentDir, { recursive: true });
  }

  private readConfigs(): ExternalMcpServerConfig[] {
    if (!existsSync(this.configPath)) return [];
    try {
      const raw = JSON.parse(readFileSync(this.configPath, 'utf8'));
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((item): item is ExternalMcpServerConfig => Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string'))
        .map((item) => ({
          id: item.id,
          name: item.name,
          transport: item.transport === 'stdio' ? 'stdio' : 'http',
          ...(typeof item.url === 'string' ? { url: item.url } : {}),
          ...(item.headers && typeof item.headers === 'object' ? { headers: { ...item.headers } } : {}),
          ...(typeof item.command === 'string' ? { command: item.command } : {}),
          ...(Array.isArray(item.args) ? { args: item.args.map(String) } : {}),
          enabled: item.enabled !== false,
          ...(item.lastError !== undefined ? { lastError: item.lastError } : {}),
          ...(typeof item.toolCount === 'number' ? { toolCount: item.toolCount } : {}),
        }));
    } catch {
      return [];
    }
  }

  private writeConfigs(configs: ExternalMcpServerConfig[]): void {
    this.ensureDir();
    writeFileAtomic(this.configPath, `${JSON.stringify(configs, null, 2)}\n`, 0o600);
  }

  list(): ExternalMcpServerConfig[] {
    return this.readConfigs();
  }

  add(input: AddMcpServerInput): ExternalMcpServerConfig {
    validateServerConfigInput(input);
    const configs = this.readConfigs();
    const id = input.id?.trim() || `mcp_${randomUUID().slice(0, 8)}`;

    const cleanHeaders: Record<string, string> | undefined =
      input.headers && typeof input.headers === 'object'
        ? Object.fromEntries(
            Object.entries(input.headers)
              .filter(([k, v]) => typeof k === 'string' && k.trim() && typeof v === 'string')
              .map(([k, v]) => [k.trim(), v]),
          )
        : undefined;

    const nextConfig: ExternalMcpServerConfig = {
      id,
      name: input.name.trim(),
      transport: input.transport,
      ...(input.transport === 'http'
        ? {
            url: input.url!.trim(),
            ...(cleanHeaders && Object.keys(cleanHeaders).length > 0 ? { headers: cleanHeaders } : {}),
          }
        : {
            command: input.command!.trim(),
            ...(Array.isArray(input.args) ? { args: input.args.map(String) } : {}),
          }),
      enabled: input.enabled ?? true,
      lastError: null,
    };

    const existingIdx = configs.findIndex((c) => c.id === id);
    if (existingIdx >= 0) {
      configs[existingIdx] = nextConfig;
    } else {
      configs.push(nextConfig);
    }
    this.writeConfigs(configs);
    void this.closeServer(id);
    return nextConfig;
  }

  async setEnabled(id: string, enabled: boolean): Promise<ExternalMcpServerConfig | null> {
    const configs = this.readConfigs();
    const target = configs.find((c) => c.id === id);
    if (!target) return null;
    target.enabled = enabled;
    if (!enabled) {
      await this.closeServer(id);
    }
    this.writeConfigs(configs);
    return target;
  }

  async remove(id: string): Promise<boolean> {
    const configs = this.readConfigs();
    const filtered = configs.filter((c) => c.id !== id);
    if (filtered.length === configs.length) return false;
    await this.closeServer(id);
    this.writeConfigs(filtered);
    return true;
  }

  private async connectAdapter(cfg: ExternalMcpServerConfig, prefix: string): Promise<McpAdapter> {
    if (cfg.transport === 'stdio') {
      if (!cfg.command) throw new Error('Missing stdio command');
      const client = new StdioMcpClient(cfg.command, cfg.args ?? [], this.timeoutMs);
      try {
        await client.connect();
        return await createMcpAdapter(client, {
          serverName: cfg.name,
          prefix,
        });
      } catch (err) {
        await client.close().catch(() => undefined);
        throw err;
      }
    }

    if (!cfg.url) throw new Error('Missing HTTP url');
    const client = new HttpMcpClient(cfg.url, cfg.headers ?? {}, this.timeoutMs);
    try {
      await client.connect();
      return await createMcpAdapter(client, {
        serverName: cfg.name,
        prefix,
      });
    } catch (err) {
      await client.close().catch(() => undefined);
      throw err;
    }
  }

  async test(
    id: string,
  ): Promise<{ ok: boolean; toolCount?: number; error?: string; tools?: string[] }> {
    const configs = this.readConfigs();
    const target = configs.find((c) => c.id === id);
    if (!target) {
      return { ok: false, error: `MCP server not found: ${id}` };
    }

    let adapter: McpAdapter | null = null;
    try {
      adapter = await this.connectAdapter(target, '');
      const toolNames = adapter.tools.map((t) => t.name);
      target.lastError = null;
      target.toolCount = toolNames.length;
      this.writeConfigs(configs);
      return { ok: true, toolCount: toolNames.length, tools: toolNames };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      target.lastError = errorMsg;
      target.toolCount = 0;
      this.writeConfigs(configs);
      return { ok: false, error: errorMsg };
    } finally {
      if (adapter) {
        await adapter.close().catch(() => undefined);
      }
    }
  }

  private async closeServer(id: string): Promise<void> {
    const handle = this.activeAdapters.get(id);
    if (!handle) return;
    this.activeAdapters.delete(id);
    for (const toolName of handle.toolNames) {
      this.externalToolToServer.delete(toolName);
    }
    await handle.adapter.close().catch(() => undefined);
  }

  isExternalTool(toolName: string): boolean {
    return this.externalToolToServer.has(toolName);
  }

  getToolServer(toolName: string): ExternalMcpServerConfig | undefined {
    return this.externalToolToServer.get(toolName);
  }

  async getActiveToolsAndInstructions(): Promise<{
    tools: FxAgentHostTool[];
    instructions: string;
    servers: ExternalMcpServerConfig[];
  }> {
    const configs = this.readConfigs();
    const enabledIds = new Set(configs.filter((c) => c.enabled).map((c) => c.id));

    for (const activeId of Array.from(this.activeAdapters.keys())) {
      if (!enabledIds.has(activeId)) {
        await this.closeServer(activeId);
      }
    }

    const usedPrefixes = new Set<string>();
    const allTools: FxAgentHostTool[] = [];
    const instructionParts: string[] = [];
    let configDirty = false;
    this.externalToolToServer.clear();

    for (const cfg of configs) {
      if (!cfg.enabled) continue;

      const baseSlug = sanitizePrefixSegment(cfg.name || cfg.id);
      let prefix = `mcp_${baseSlug}_`;
      let suffix = 2;
      while (usedPrefixes.has(prefix)) {
        prefix = `mcp_${baseSlug}_${suffix}_`;
        suffix += 1;
      }
      usedPrefixes.add(prefix);

      const sig = `${serverSignature(cfg)}:${prefix}`;
      let handle = this.activeAdapters.get(cfg.id);
      if (handle && handle.signature !== sig) {
        await this.closeServer(cfg.id);
        handle = undefined;
      }

      if (!handle) {
        try {
          const adapter = await this.connectAdapter(cfg, prefix);
          handle = {
            signature: sig,
            adapter,
            toolNames: adapter.tools.map((t) => t.name),
          };
          this.activeAdapters.set(cfg.id, handle);
          if (cfg.lastError !== null || cfg.toolCount !== adapter.tools.length) {
            cfg.lastError = null;
            cfg.toolCount = adapter.tools.length;
            configDirty = true;
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (cfg.lastError !== message || cfg.toolCount !== 0) {
            cfg.lastError = message;
            cfg.toolCount = 0;
            configDirty = true;
          }
          continue;
        }
      }

      for (const tool of handle.adapter.tools) {
        this.externalToolToServer.set(tool.name, { ...cfg });
        allTools.push(tool);
      }
      if (handle.adapter.instructions.trim()) {
        instructionParts.push(handle.adapter.instructions.trim());
      }
    }

    if (configDirty) {
      this.writeConfigs(configs);
    }

    return {
      tools: allTools,
      instructions: instructionParts.join('\n\n'),
      servers: configs,
    };
  }

  async closeAll(): Promise<void> {
    const ids = Array.from(this.activeAdapters.keys());
    await Promise.all(ids.map((id) => this.closeServer(id)));
    this.externalToolToServer.clear();
  }
}
