import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import * as net from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import type { HarnessRootEntry } from './hostfs-relay.js';
import type { LinkedHostFolder } from './space-config.js';
import type { GuestExecSpec } from './vm-driver.js';

export interface DetectedHostDocker {
  available: boolean;
  provider: 'orbstack' | 'docker-desktop' | 'colima' | 'rancher-desktop' | 'docker' | 'custom' | null;
  socketPath: string | null;
}

export interface DockerRelayStatus {
  enabled: boolean;
  running: boolean;
  hostDocker: DetectedHostDocker;
  guestSocketPath: string;
  rewrittenCreates: number;
  activeConnections: number;
  lastError: string | null;
}

export interface DockerPathMappingContext {
  workspaceDir: string;
  linkedFolders: readonly LinkedHostFolder[];
  harnessRoots?: readonly HarnessRootEntry[];
}

function isAccessibleSocket(p: string): boolean {
  if (!p) return false;
  if (process.platform === 'win32' && p.startsWith('\\\\.\\pipe\\')) {
    return true;
  }
  try {
    return existsSync(p) && statSync(p).isSocket();
  } catch {
    return false;
  }
}

/**
 * Auto-detect the host machine's Docker daemon socket across macOS (OrbStack,
 * Docker Desktop, Colima, Rancher Desktop), Linux, and Windows.
 */
export function detectHostDockerSocket(
  opts?: { homeDir?: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; socketCheck?: (p: string) => boolean },
): DetectedHostDocker {
  const home = opts?.homeDir ?? homedir();
  const env = opts?.env ?? process.env;
  const platform = opts?.platform ?? process.platform;
  const check = opts?.socketCheck ?? isAccessibleSocket;

  const envHost = env.DOCKER_HOST?.trim();
  if (envHost && envHost.startsWith('unix://')) {
    const p = envHost.slice('unix://'.length);
    if (check(p)) {
      return { available: true, provider: 'custom', socketPath: p };
    }
  }

  if (platform === 'win32') {
    const pipe = '\\\\.\\pipe\\docker_engine';
    if (check(pipe)) {
      return { available: true, provider: 'docker-desktop', socketPath: pipe };
    }
    return { available: false, provider: null, socketPath: null };
  }

  const candidates: Array<{ provider: DetectedHostDocker['provider']; path: string }> = [
    { provider: 'orbstack', path: join(home, '.orbstack', 'run', 'docker.sock') },
    { provider: 'docker-desktop', path: join(home, '.docker', 'run', 'docker.sock') },
    { provider: 'colima', path: join(home, '.colima', 'default', 'docker.sock') },
    { provider: 'rancher-desktop', path: join(home, '.rd', 'docker.sock') },
    { provider: 'docker', path: '/var/run/docker.sock' },
  ];

  for (const cand of candidates) {
    if (check(cand.path)) {
      return { available: true, provider: cand.provider, socketPath: cand.path };
    }
  }

  return { available: false, provider: null, socketPath: null };
}

/**
 * Translate a container path (`/workspace/...` or `/projects/<mountName>/...`) into
 * the corresponding host filesystem path so `docker run -v` / `docker compose` bind mounts
 * work seamlessly against the host Docker daemon.
 */
export function translateContainerPathToHost(
  containerPath: string,
  ctx: DockerPathMappingContext,
): string | null {
  const raw = containerPath.trim();
  if (!raw.startsWith('/')) return null;
  const normalized = posix.normalize(raw);

  if (normalized === '/workspace' || normalized.startsWith('/workspace/')) {
    const rel = normalized === '/workspace' ? '' : normalized.slice('/workspace/'.length);
    return rel ? join(ctx.workspaceDir, ...rel.split('/')) : ctx.workspaceDir;
  }

  if (normalized.startsWith('/projects/')) {
    const rest = normalized.slice('/projects/'.length);
    const slashIdx = rest.indexOf('/');
    const mountName = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
    const subRel = slashIdx === -1 ? '' : rest.slice(slashIdx + 1);
    const folder = ctx.linkedFolders.find((f) => f.mountName === mountName);
    if (folder?.hostPath) {
      return subRel ? join(folder.hostPath, ...subRel.split('/')) : folder.hostPath;
    }
  }

  if (normalized.startsWith('/host/') && ctx.harnessRoots?.length) {
    const rest = normalized.slice('/host/'.length);
    const slashIdx = rest.indexOf('/');
    const mountName = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
    const subRel = slashIdx === -1 ? '' : rest.slice(slashIdx + 1);
    const root = ctx.harnessRoots.find((r) => r.mountName === mountName);
    if (root?.hostPath) {
      return subRel ? join(root.hostPath, ...subRel.split('/')) : root.hostPath;
    }
  }

  return null;
}

/**
 * Rewrite `HostConfig.Binds` and `HostConfig.Mounts` (type=bind) in a Docker
 * `POST /containers/create` JSON payload from Hi0 container paths to host paths.
 */
export function rewriteDockerCreatePayload(
  rawJson: string,
  ctx: DockerPathMappingContext,
): { rewritten: boolean; body: string; translatedCount: number } {
  let parsed: Record<string, unknown>;
  try {
    const loaded = JSON.parse(rawJson);
    if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
      return { rewritten: false, body: rawJson, translatedCount: 0 };
    }
    parsed = loaded as Record<string, unknown>;
  } catch {
    return { rewritten: false, body: rawJson, translatedCount: 0 };
  }

  const hostConfig =
    parsed.HostConfig && typeof parsed.HostConfig === 'object' && !Array.isArray(parsed.HostConfig)
      ? (parsed.HostConfig as Record<string, unknown>)
      : null;
  if (!hostConfig) {
    return { rewritten: false, body: rawJson, translatedCount: 0 };
  }

  let translatedCount = 0;

  // 1. HostConfig.Binds: ["source:target[:mode]", ...]
  if (Array.isArray(hostConfig.Binds)) {
    hostConfig.Binds = hostConfig.Binds.map((entry) => {
      if (typeof entry !== 'string') return entry;
      const firstColon = entry.indexOf(':');
      if (firstColon <= 0) return entry;
      const src = entry.slice(0, firstColon);
      const rest = entry.slice(firstColon);
      const mapped = translateContainerPathToHost(src, ctx);
      if (!mapped) return entry;
      translatedCount += 1;
      return `${mapped}${rest}`;
    });
  }

  // 2. HostConfig.Mounts: [{ Type: "bind", Source: "/workspace/...", Target: "..." }, ...]
  if (Array.isArray(hostConfig.Mounts)) {
    hostConfig.Mounts = hostConfig.Mounts.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
      const mount = item as Record<string, unknown>;
      const type = typeof mount.Type === 'string' ? mount.Type.toLowerCase() : '';
      const src = typeof mount.Source === 'string' ? mount.Source : '';
      if (type !== 'bind' || !src) return item;
      const mapped = translateContainerPathToHost(src, ctx);
      if (!mapped) return item;
      translatedCount += 1;
      return { ...mount, Source: mapped };
    });
  }

  if (translatedCount === 0) {
    return { rewritten: false, body: rawJson, translatedCount: 0 };
  }
  return {
    rewritten: true,
    body: JSON.stringify(parsed),
    translatedCount,
  };
}

const DOCKER_CREATE_REQ_LINE_RE = /^POST\s+(?:\/v\d+(?:\.\d+)?)?\/containers\/create(?:\?[^\s]*)?\s+HTTP\/1\.[01]$/i;
const UPGRADE_OR_CHUNKED_RE = /^(?:upgrade:|transfer-encoding:[ \t]*.*chunked)/im;

/**
 * Stateful per-connection HTTP/1.1 Keep-Alive transformer:
 * - Correctly tracks request boundaries across Keep-Alive connections (e.g. Go Docker CLI
 *   sending `GET /_ping` followed by `POST /v1.45/containers/create` on the SAME Unix socket).
 * - Immediately enters zero-buffer passthrough on `Upgrade:` (exec/attach hijack) or
 *   `Transfer-Encoding: chunked` (build context streams).
 * - For `POST .../containers/create` with `Content-Length`, buffers just the JSON body,
 *   rewrites `/workspace`, `/projects/*`, and `/host/*` bind mount paths to host paths,
 *   adjusts `Content-Length`, and returns to `inspect_head` for any subsequent Keep-Alive request.
 */
export class DockerRequestPathRewriter {
  private readonly getMapping: () => DockerPathMappingContext;
  private readonly onRewrite?: (count: number) => void;
  private mode: 'inspect_head' | 'buffer_create_body' | 'skip_body' | 'passthrough' = 'inspect_head';
  private buf: Buffer = Buffer.alloc(0);
  private headText = '';
  private expectedBodyBytes = 0;
  private remainingSkipBytes = 0;

  constructor(
    getMapping: () => DockerPathMappingContext,
    onRewrite?: (count: number) => void,
  ) {
    this.getMapping = getMapping;
    this.onRewrite = onRewrite;
  }

  push(chunk: Buffer): Buffer | null {
    if (this.mode === 'passthrough') {
      return chunk;
    }

    this.buf = this.buf.length > 0 ? Buffer.concat([this.buf, chunk]) : chunk;
    const emitted: Buffer[] = [];

    while (this.buf.length > 0) {
      if (this.mode === 'skip_body') {
        if (this.buf.length <= this.remainingSkipBytes) {
          emitted.push(this.buf);
          this.remainingSkipBytes -= this.buf.length;
          this.buf = Buffer.alloc(0);
          if (this.remainingSkipBytes === 0) {
            this.mode = 'inspect_head';
          }
          break;
        }
        emitted.push(this.buf.subarray(0, this.remainingSkipBytes));
        this.buf = this.buf.subarray(this.remainingSkipBytes);
        this.remainingSkipBytes = 0;
        this.mode = 'inspect_head';
        continue;
      }

      if (this.mode === 'inspect_head') {
        const sepIdx = this.buf.indexOf('\r\n\r\n');
        if (sepIdx === -1) {
          if (this.buf.length > 32 * 1024) {
            this.mode = 'passthrough';
            emitted.push(this.buf);
            this.buf = Buffer.alloc(0);
          }
          break;
        }

        const headRaw = this.buf.subarray(0, sepIdx + 4);
        const head = this.buf.subarray(0, sepIdx).toString('latin1');
        const reqLine = head.split('\r\n', 1)[0] ?? '';

        if (UPGRADE_OR_CHUNKED_RE.test(head)) {
          this.mode = 'passthrough';
          emitted.push(this.buf);
          this.buf = Buffer.alloc(0);
          break;
        }

        const clMatch = head.match(/^content-length:[ \t]*(\d+)[ \t]*\r?$/im);
        const cl = clMatch ? Number(clMatch[1]) : 0;

        if (
          DOCKER_CREATE_REQ_LINE_RE.test(reqLine) &&
          Number.isFinite(cl) &&
          cl > 0 &&
          cl <= 2 * 1024 * 1024
        ) {
          this.headText = head;
          this.expectedBodyBytes = cl;
          this.buf = this.buf.subarray(sepIdx + 4);
          this.mode = 'buffer_create_body';
          continue;
        }

        // Non-create HTTP/1.1 request: forward head immediately and skip exact body length
        emitted.push(headRaw);
        this.buf = this.buf.subarray(sepIdx + 4);
        if (Number.isFinite(cl) && cl > 0) {
          this.remainingSkipBytes = cl;
          this.mode = 'skip_body';
        }
        continue;
      }

      if (this.mode === 'buffer_create_body') {
        if (this.buf.length < this.expectedBodyBytes) {
          break;
        }
        const bodyRaw = this.buf.subarray(0, this.expectedBodyBytes).toString('utf8');
        this.buf = this.buf.subarray(this.expectedBodyBytes);
        const res = rewriteDockerCreatePayload(bodyRaw, this.getMapping());
        if (res.rewritten) {
          this.onRewrite?.(res.translatedCount);
        }
        const outBodyBuf = Buffer.from(res.body, 'utf8');
        const updatedHead = this.headText.replace(
          /^content-length:[ \t]*\d+/im,
          `Content-Length: ${outBodyBuf.length}`,
        );
        this.headText = '';
        this.expectedBodyBytes = 0;
        this.mode = 'inspect_head';
        emitted.push(Buffer.from(`${updatedHead}\r\n\r\n`, 'latin1'), outBodyBuf);
        continue;
      }
    }

    if (emitted.length === 0) return null;
    return emitted.length === 1 ? emitted[0] : Buffer.concat(emitted);
  }
}

export interface HostDockerRelayManagerOptions {
  configFilePath: string;
  getPathMapping: () => DockerPathMappingContext;
  buildRelaySpawnSpec?: () => GuestExecSpec | null;
  detectSocket?: () => DetectedHostDocker;
  onDiagnostic?: (line: string) => void;
}

export class HostDockerRelayManager {
  private readonly configFilePath: string;
  private readonly getPathMapping: () => DockerPathMappingContext;
  private readonly buildRelaySpawnSpec?: () => GuestExecSpec | null;
  private readonly detectSocket: () => DetectedHostDocker;
  private readonly onDiagnostic?: (line: string) => void;

  private enabled = false;
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private guestSocketPath = '/run/hi0-docker/docker.sock';
  private stdoutBuf = '';
  private lastError: string | null = null;
  private rewrittenCreates = 0;
  private readonly upstreamConns = new Map<
    string,
    { socket: net.Socket; rewriter: DockerRequestPathRewriter }
  >();

  constructor(options: HostDockerRelayManagerOptions) {
    this.configFilePath = options.configFilePath;
    this.getPathMapping = options.getPathMapping;
    this.buildRelaySpawnSpec = options.buildRelaySpawnSpec;
    this.detectSocket = options.detectSocket ?? (() => detectHostDockerSocket());
    this.onDiagnostic = options.onDiagnostic;
    this.loadConfig();
  }

  private loadConfig(): void {
    if (process.env.HI0_DOCKER_RELAY === '1') {
      this.enabled = true;
      return;
    }
    if (!existsSync(this.configFilePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.configFilePath, 'utf8')) as {
        enabled?: unknown;
      };
      this.enabled = Boolean(parsed.enabled);
    } catch {
      this.enabled = false;
    }
  }

  private saveConfig(): void {
    try {
      mkdirSync(dirname(this.configFilePath), { recursive: true });
      writeFileSync(
        this.configFilePath,
        `${JSON.stringify({ enabled: this.enabled }, null, 2)}\n`,
        'utf8',
      );
    } catch {
      // Non-fatal
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getStatus(): DockerRelayStatus {
    return {
      enabled: this.enabled,
      running: Boolean(this.proc && this.proc.exitCode === null && this.ready),
      hostDocker: this.detectSocket(),
      guestSocketPath: this.guestSocketPath,
      rewrittenCreates: this.rewrittenCreates,
      activeConnections: this.upstreamConns.size,
      lastError: this.lastError,
    };
  }

  async setEnabled(next: boolean): Promise<DockerRelayStatus> {
    this.enabled = next;
    this.saveConfig();
    if (!next) {
      await this.stop();
      this.lastError = null;
      return this.getStatus();
    }
    await this.ensureStarted();
    return this.getStatus();
  }

  async ensureStarted(): Promise<boolean> {
    if (!this.enabled) return false;
    if (this.proc && this.proc.exitCode === null && this.ready) {
      return true;
    }

    const hostDocker = this.detectSocket();
    if (!hostDocker.available || !hostDocker.socketPath) {
      this.lastError = 'No host Docker daemon socket detected (Docker Desktop / OrbStack / Colima).';
      return false;
    }

    const spec = this.buildRelaySpawnSpec?.();
    if (!spec) {
      this.lastError = 'Guest container exec spec is not available.';
      return false;
    }

    await this.stop();
    this.lastError = null;

    const proc = spawn(spec.command, spec.args, {
      env: spec.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.proc = proc;
    this.stdoutBuf = '';

    const started = await new Promise<boolean>((resolveStart) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.lastError = 'Timed out waiting for hi0_docker_proxy ready signal';
          resolveStart(false);
        }
      }, 10_000);

      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolveStart(ok);
      };

      proc.once('error', (err) => {
        this.lastError = err.message;
        this.ready = false;
        this.cleanupConnections();
        finish(false);
      });

      proc.once('exit', (code) => {
        if (!this.ready) {
          this.lastError = `hi0_docker_proxy exited early (code=${String(code)})`;
        }
        this.ready = false;
        if (this.proc === proc) this.proc = null;
        this.cleanupConnections();
        finish(false);
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8').trim();
        if (text) this.onDiagnostic?.(`[docker-relay] ${text}`);
      });

      proc.stdout.on('data', (chunk: Buffer) => {
        this.stdoutBuf += chunk.toString('utf8');
        let nl: number;
        while ((nl = this.stdoutBuf.indexOf('\n')) !== -1) {
          const line = this.stdoutBuf.slice(0, nl).trim();
          this.stdoutBuf = this.stdoutBuf.slice(nl + 1);
          if (!line) continue;
          let frame: Record<string, unknown>;
          try {
            frame = JSON.parse(line) as Record<string, unknown>;
          } catch {
            continue;
          }
          const op = frame.op;
          if (op === 'ready') {
            this.ready = true;
            if (typeof frame.socketPath === 'string' && frame.socketPath) {
              this.guestSocketPath = frame.socketPath;
            }
            finish(true);
          } else if (op === 'error') {
            this.lastError = String(frame.message ?? 'Docker proxy error');
            finish(false);
          } else if (op === 'open' && typeof frame.id === 'string') {
            this.handleGuestOpen(frame.id, hostDocker.socketPath!);
          } else if (op === 'data' && typeof frame.id === 'string' && typeof frame.b64 === 'string') {
            const entry = this.upstreamConns.get(frame.id);
            if (entry) {
              const raw = Buffer.from(frame.b64, 'base64');
              const out = entry.rewriter.push(raw);
              if (out && out.length > 0 && !entry.socket.destroyed) {
                entry.socket.write(out);
              }
            }
          } else if (op === 'eof' && typeof frame.id === 'string') {
            const entry = this.upstreamConns.get(frame.id);
            if (entry && !entry.socket.destroyed) {
              entry.socket.end();
            }
          } else if (op === 'close' && typeof frame.id === 'string') {
            this.closeUpstreamConn(frame.id, false);
          }
        }
      });
    });

    if (!started) {
      await this.stop();
    }
    return started;
  }

  private sendFrame(frame: Record<string, unknown>): void {
    if (!this.proc || this.proc.exitCode !== null) return;
    try {
      this.proc.stdin.write(`${JSON.stringify(frame)}\n`);
    } catch {
      // Ignore write error if closing
    }
  }

  private handleGuestOpen(connId: string, hostSocketPath: string): void {
    const sock = net.createConnection({ path: hostSocketPath });
    const rewriter = new DockerRequestPathRewriter(
      () => this.getPathMapping(),
      () => {
        this.rewrittenCreates += 1;
      },
    );
    this.upstreamConns.set(connId, { socket: sock, rewriter });

    sock.on('data', (chunk: Buffer) => {
      this.sendFrame({ op: 'data', id: connId, b64: chunk.toString('base64') });
    });
    sock.on('end', () => {
      this.sendFrame({ op: 'eof', id: connId });
    });
    sock.on('error', () => {
      this.closeUpstreamConn(connId, true);
    });
    sock.on('close', () => {
      this.closeUpstreamConn(connId, true);
    });
  }

  private closeUpstreamConn(connId: string, notifyGuest: boolean): void {
    const entry = this.upstreamConns.get(connId);
    if (!entry) return;
    this.upstreamConns.delete(connId);
    try {
      entry.socket.destroy();
    } catch {
      // Ignore
    }
    if (notifyGuest) {
      this.sendFrame({ op: 'close', id: connId });
    }
  }

  private cleanupConnections(): void {
    for (const [id, entry] of this.upstreamConns.entries()) {
      this.upstreamConns.delete(id);
      try {
        entry.socket.destroy();
      } catch {
        // Ignore
      }
    }
  }

  async stop(): Promise<void> {
    this.ready = false;
    this.cleanupConnections();
    const proc = this.proc;
    this.proc = null;
    if (proc && proc.exitCode === null) {
      try {
        proc.stdin.write('{"op":"shutdown"}\n');
      } catch {
        // Ignore
      }
      try {
        proc.kill('SIGTERM');
      } catch {
        // Ignore
      }
    }
  }
}

export function resolveDockerRelayConfigPath(baseDataDir: string): string {
  return join(baseDataDir, 'docker-relay.json');
}
