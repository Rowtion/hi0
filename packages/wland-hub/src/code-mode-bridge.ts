import { spawn, type ChildProcess } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import type { McpToolName } from '@hi0/protocol';
import type { GuestExecSpec } from './vm-driver.js';
import {
  CODE_MODE_EXIT_PREFIX,
  CODE_MODE_RPC_PREFIX,
  CODE_MODE_RUNNER_PY,
  CODE_MODE_STDERR_PREFIX,
  CODE_MODE_STDOUT_PREFIX,
  HI0_JS_SDK_SOURCE,
  HI0_PYTHON_SDK_SOURCE,
} from './code-mode-sdk.js';

export interface CodeModeRpcRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

export interface CodeModeRpcResponse {
  id: string;
  ok: boolean;
  data?: unknown;
  error?: { code?: string; message: string };
}

export interface CodeModeExecutionOptions {
  language: 'python' | 'javascript';
  code: string;
  cwd: string;
  timeoutMs: number;
  maxRpcCalls?: number;
  /** Builds the process spawn spec running `python3 -u -c <CODE_MODE_RUNNER_PY>` inside the container (or local host in tests). */
  buildSpawnSpec: (runnerPyCode: string, cwd: string) => GuestExecSpec;
  /** Dispatches a single `hi0.*` RPC call back into Hub (Arbiter + 12 primitives + phase + deliver). */
  onRpcCall: (req: CodeModeRpcRequest) => Promise<CodeModeRpcResponse>;
  /** Optional live stream listener for stdout/stderr chunks */
  onOutputChunk?: (stream: 'stdout' | 'stderr', chunk: string) => void;
  /** Optional abort signal (e.g. human pressed Lock / Takeover while script is running!) */
  signal?: AbortSignal;
}

export interface CodeModeExecutionResult {
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  aborted: boolean;
  abortedReason?: string;
  result?: unknown;
  stdoutTail: string;
  stderrTail: string;
  elapsedMs: number;
  rpcCount: number;
  deliveredOutputs: Array<{ path: string; title: string }>;
  error?: { code: string; message: string };
}

const MAX_TAIL_CHARS = 6_000;
const DEFAULT_MAX_RPC_CALLS = 500;

function appendTail(current: string, chunk: string): string {
  const combined = current + chunk;
  if (combined.length <= MAX_TAIL_CHARS) return combined;
  return `...[truncated]...\n${combined.slice(combined.length - MAX_TAIL_CHARS)}`;
}

function killChildHard(child: ChildProcess): void {
  try {
    child.stdin?.write(`${JSON.stringify({ type: 'abort' })}\n`);
  } catch {
    // Ignore broken pipe
  }
  setTimeout(() => {
    try {
      if (child.exitCode === null && child.signalCode === null) {
        if (process.platform === 'win32' && child.pid) {
          spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          }).unref();
        } else {
          child.kill('SIGTERM');
        }
      }
    } catch {
      // Ignore
    }
  }, 150).unref();
  setTimeout(() => {
    try {
      // Note: `child.kill('SIGTERM')` immediately sets `child.killed = true`, so check exitCode/signalCode instead!
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
    } catch {
      // Ignore
    }
  }, 650).unref();
}

/**
 * Allowed internal tool names callable via `hi0.*` RPC from inside a Code Mode script.
 */
export const CODE_MODE_ALLOWED_RPC_TOOLS = new Set<string>([
  'app_list',
  'app_launch',
  'app_window',
  'ui_observe',
  'ui_act',
  'ui_pointer',
  'ui_type',
  'ui_screenshot',
  'ui_wait',
  'shell_exec',
  'workspace_files',
  '__hi0_phase__',
  '__hi0_deliver__',
  '__hi0_result__',
]);

export function isAllowedCodeModeRpcMethod(method: string): method is McpToolName | '__hi0_phase__' | '__hi0_deliver__' | '__hi0_result__' {
  return CODE_MODE_ALLOWED_RPC_TOOLS.has(method);
}

/**
 * Execute an Agent-authored Python or JavaScript Code Mode script inside the Hi0 container
 * with live bidirectional `hi0.*` RPC over stdio/Unix-socket framing.
 */
export async function executeCodeModeScript(
  options: CodeModeExecutionOptions,
): Promise<CodeModeExecutionResult> {
  const startedAt = Date.now();
  const timeoutMs = Math.max(1_000, Math.min(300_000, Math.round(options.timeoutMs || 60_000)));
  const maxRpcCalls = Math.max(1, Math.min(1000, options.maxRpcCalls ?? DEFAULT_MAX_RPC_CALLS));

  const spec = options.buildSpawnSpec(CODE_MODE_RUNNER_PY, options.cwd);

  return await new Promise<CodeModeExecutionResult>((resolvePromise) => {
    let settled = false;
    let stdoutTail = '';
    let stderrTail = '';
    let lineBuf = '';
    let rpcCount = 0;
    let scriptResult: unknown = undefined;
    let hasResult = false;
    let reportedExitCode: number | null = null;
    let timedOut = false;
    let aborted = false;
    let abortedReason: string | undefined;
    const deliveredOutputs: Array<{ path: string; title: string }> = [];

    let child: ChildProcess;
    try {
      child = spawn(spec.command, spec.args, {
        env: spec.env ?? process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      resolvePromise({
        ok: false,
        exitCode: null,
        timedOut: false,
        aborted: false,
        stdoutTail: '',
        stderrTail: '',
        elapsedMs: Date.now() - startedAt,
        rpcCount: 0,
        deliveredOutputs: [],
        error: {
          code: 'EXEC_FAILED',
          message: err instanceof Error ? err.message : String(err),
        },
      });
      return;
    }

    const finish = (exitCode: number | null, errObj?: { code: string; message: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
      const finalExit = reportedExitCode !== null ? reportedExitCode : exitCode;
      const ok = !timedOut && !aborted && !errObj && finalExit === 0;
      resolvePromise({
        ok,
        exitCode: finalExit,
        timedOut,
        aborted,
        ...(abortedReason ? { abortedReason } : {}),
        ...(hasResult ? { result: scriptResult } : {}),
        stdoutTail: stdoutTail.trimEnd(),
        stderrTail: stderrTail.trimEnd(),
        elapsedMs: Date.now() - startedAt,
        rpcCount,
        deliveredOutputs,
        ...(errObj
          ? { error: errObj }
          : !ok
            ? {
                error: {
                  code: timedOut
                    ? 'TIMEOUT'
                    : aborted
                      ? 'HUMAN_IN_CONTROL'
                      : 'SCRIPT_ERROR',
                  message: timedOut
                    ? `hi0_execute timed out after ${Math.round(timeoutMs / 1000)}s`
                    : aborted
                      ? abortedReason || 'Execution aborted because human took control'
                      : stderrTail.trim().slice(-400) || `Script exited with code ${finalExit}`,
                },
              }
            : {}),
      });
    };

    const onAbort = () => {
      aborted = true;
      abortedReason = 'Human takeover / lock interrupted running Code Mode script';
      killChildHard(child);
    };

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
        finish(null);
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      killChildHard(child);
    }, timeoutMs);
    timer.unref();

    const sendRpcReply = (resp: CodeModeRpcResponse) => {
      if (settled || !child.stdin || child.stdin.destroyed) return;
      try {
        child.stdin.write(`${JSON.stringify(resp)}\n`);
      } catch {
        // Ignore broken pipe
      }
    };

    const handleFramedLine = (line: string) => {
      if (line.startsWith(CODE_MODE_STDOUT_PREFIX)) {
        try {
          const obj = JSON.parse(line.slice(CODE_MODE_STDOUT_PREFIX.length)) as { chunk?: string };
          if (obj.chunk) {
            stdoutTail = appendTail(stdoutTail, obj.chunk);
            options.onOutputChunk?.('stdout', obj.chunk);
          }
        } catch {
          // Ignore malformed frame
        }
        return;
      }

      if (line.startsWith(CODE_MODE_STDERR_PREFIX)) {
        try {
          const obj = JSON.parse(line.slice(CODE_MODE_STDERR_PREFIX.length)) as { chunk?: string };
          if (obj.chunk) {
            stderrTail = appendTail(stderrTail, obj.chunk);
            options.onOutputChunk?.('stderr', obj.chunk);
          }
        } catch {
          // Ignore malformed frame
        }
        return;
      }

      if (line.startsWith(CODE_MODE_EXIT_PREFIX)) {
        try {
          const obj = JSON.parse(line.slice(CODE_MODE_EXIT_PREFIX.length)) as { exitCode?: number };
          if (typeof obj.exitCode === 'number') reportedExitCode = obj.exitCode;
        } catch {
          // Ignore
        }
        return;
      }

      if (line.startsWith(CODE_MODE_RPC_PREFIX)) {
        let req: CodeModeRpcRequest;
        try {
          req = JSON.parse(line.slice(CODE_MODE_RPC_PREFIX.length)) as CodeModeRpcRequest;
        } catch {
          return;
        }
        if (!req || typeof req.id !== 'string' || typeof req.method !== 'string') return;

        // Special lightweight local result capture (does not consume RPC budget)
        if (req.method === '__hi0_result__') {
          const val = req.params?.value;
          const serialized = JSON.stringify(val ?? null);
          if (serialized && serialized.length > 512 * 1024) {
            scriptResult = `${serialized.slice(0, 512 * 1024)}... [truncated]`;
          } else {
            scriptResult = val;
          }
          hasResult = true;
          sendRpcReply({ id: req.id, ok: true, data: { recorded: true } });
          return;
        }

        if (!isAllowedCodeModeRpcMethod(req.method)) {
          sendRpcReply({
            id: req.id,
            ok: false,
            error: { code: 'ACTION_BLOCKED', message: `RPC method not permitted: ${req.method}` },
          });
          return;
        }

        rpcCount += 1;
        if (rpcCount > maxRpcCalls) {
          sendRpcReply({
            id: req.id,
            ok: false,
            error: {
              code: 'RATE_LIMITED',
              message: `Exceeded maximum ${maxRpcCalls} hi0.* RPC calls in a single hi0_execute run`,
            },
          });
          return;
        }

        if (inFlightRpcs >= MAX_CONCURRENT_RPCS) {
          sendRpcReply({
            id: req.id,
            ok: false,
            error: {
              code: 'RATE_LIMITED',
              message: `Exceeded maximum ${MAX_CONCURRENT_RPCS} concurrent hi0.* RPC calls`,
            },
          });
          return;
        }
        inFlightRpcs += 1;

        void options
          .onRpcCall(req)
          .then((resp) => {
            if (req.method === '__hi0_deliver__' && resp.ok && resp.data && typeof resp.data === 'object') {
              const d = resp.data as { path?: string; title?: string };
              if (d.path && d.title) {
                deliveredOutputs.push({ path: d.path, title: d.title });
              }
            }
            // If Arbiter blocked due to human control, stop the script cleanly right away
            if (!resp.ok && resp.error?.code === 'HUMAN_IN_CONTROL') {
              aborted = true;
              abortedReason = resp.error.message || 'Human is in control';
              sendRpcReply(resp);
              killChildHard(child);
              return;
            }
            sendRpcReply(resp);
          })
          .catch((err) => {
            sendRpcReply({
              id: req.id,
              ok: false,
              error: {
                code: 'EXEC_FAILED',
                message: err instanceof Error ? err.message : String(err),
              },
            });
          })
          .finally(() => {
            inFlightRpcs = Math.max(0, inFlightRpcs - 1);
          });
        return;
      }

      // Any non-framed output (e.g. container startup message) goes to stdoutTail cleanly
      if (line.trim()) {
        stdoutTail = appendTail(stdoutTail, `${line}\n`);
      }
    };

    const MAX_LINE_BUF_CHARS = 4 * 1024 * 1024;
    const MAX_CONCURRENT_RPCS = 8;
    let inFlightRpcs = 0;
    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');

    child.stdout?.on('data', (chunk: Buffer) => {
      lineBuf += stdoutDecoder.write(chunk);
      if (lineBuf.length > MAX_LINE_BUF_CHARS) {
        const dropped = lineBuf.slice(0, lineBuf.length - 64 * 1024);
        stdoutTail = appendTail(stdoutTail, `${dropped.slice(-4096)}\n[stdout line buffer truncated]\n`);
        lineBuf = lineBuf.slice(-64 * 1024);
      }
      let nl = lineBuf.indexOf('\n');
      while (nl !== -1) {
        const line = lineBuf.slice(0, nl).replace(/\r$/, '');
        lineBuf = lineBuf.slice(nl + 1);
        handleFramedLine(line);
        nl = lineBuf.indexOf('\n');
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = stderrDecoder.write(chunk);
      stderrTail = appendTail(stderrTail, text);
      options.onOutputChunk?.('stderr', text);
    });

    child.on('error', (err) => {
      finish(null, { code: 'EXEC_FAILED', message: err.message });
    });

    child.on('close', (code) => {
      const stdoutRem = stdoutDecoder.end();
      if (stdoutRem) lineBuf += stdoutRem;
      const stderrRem = stderrDecoder.end();
      if (stderrRem) {
        stderrTail = appendTail(stderrTail, stderrRem);
        options.onOutputChunk?.('stderr', stderrRem);
      }
      if (lineBuf.trim()) {
        handleFramedLine(lineBuf.trim());
        lineBuf = '';
      }
      finish(code);
    });

    // Send init payload over stdin (contains script code + injected Python & JS SDKs)
    const initPayload = {
      language: options.language,
      code: options.code,
      cwd: options.cwd,
      pySdk: HI0_PYTHON_SDK_SOURCE,
      jsSdk: HI0_JS_SDK_SOURCE,
    };
    try {
      child.stdin?.write(`${JSON.stringify(initPayload)}\n`);
    } catch (err) {
      finish(null, {
        code: 'EXEC_FAILED',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });
}
