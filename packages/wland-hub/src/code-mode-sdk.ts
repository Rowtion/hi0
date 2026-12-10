/**
 * Hi0 Code Mode Guest SDKs & Supervisor Runner
 *
 * Zero-dependency Python (`hi0.py`) and Node ESM (`hi0.mjs`) SDKs injected per-run
 * into a private temp dir inside the Hi0 isolated Linux container. Every `hi0.*`
 * call travels over a per-run Unix domain socket -> supervisor stdio framing ->
 * Hi0 Hub Arbiter & execution kernel (zero open ports, works identically on
 * Apple Container, Docker, and WSL).
 */

export const CODE_MODE_RPC_PREFIX = '__HI0_RPC_REQ__';
export const CODE_MODE_STDOUT_PREFIX = '__HI0_STDOUT__';
export const CODE_MODE_STDERR_PREFIX = '__HI0_STDERR__';
export const CODE_MODE_RESULT_PREFIX = '__HI0_RESULT__';
export const CODE_MODE_EXIT_PREFIX = '__HI0_EXIT__';

export const HI0_PYTHON_SDK_SOURCE = String.raw`
import json
import os
import socket
import time

_SOCK_PATH = os.environ.get("HI0_RPC_SOCK", "")
_NEXT_ID = 0


class Hi0RpcError(RuntimeError):
    def __init__(self, message, code=None, data=None):
        super().__init__(message)
        self.code = code
        self.data = data


def _rpc(method, params=None):
    global _NEXT_ID
    if not _SOCK_PATH:
        raise Hi0RpcError("HI0_RPC_SOCK not configured")
    _NEXT_ID += 1
    req_id = f"py_{os.getpid()}_{_NEXT_ID}"
    payload = json.dumps({"id": req_id, "method": method, "params": params or {}}, ensure_ascii=False) + "\n"
    if _SOCK_PATH.startswith("tcp://"):
        _hp = _SOCK_PATH[len("tcp://"):]
        _h, _p = _hp.rsplit(":", 1)
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        _addr = (_h, int(_p))
    else:
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        _addr = _SOCK_PATH
    try:
        sock.connect(_addr)
        sock.sendall(payload.encode("utf-8"))
        chunks = []
        while True:
            buf = sock.recv(65536)
            if not buf:
                break
            chunks.append(buf)
            if b"\n" in buf:
                break
    finally:
        sock.close()
    raw = b"".join(chunks).decode("utf-8", errors="replace").strip()
    if not raw:
        raise Hi0RpcError(f"Empty RPC response for {method}")
    first_line = raw.splitlines()[0]
    resp = json.loads(first_line)
    if not resp.get("ok"):
        err = resp.get("error") or {}
        msg = err.get("message") if isinstance(err, dict) else str(err or "RPC failed")
        code = err.get("code") if isinstance(err, dict) else None
        raise Hi0RpcError(msg, code=code, data=resp.get("data"))
    return resp.get("data")


class _AppNamespace:
    def list(self):
        return _rpc("app_list", {})

    def launch(self, app, args=None, layout=None, bounds=None, include_observe=False, **extra):
        params = {"app": app, **extra}
        if args is not None:
            params["args"] = args
        if layout is not None:
            params["layout"] = layout
        if bounds is not None:
            params["bounds"] = bounds
        if include_observe:
            params["includeObserve"] = True
        return _rpc("app_launch", params)

    def window(self, action, app=None, window_id=None, layout=None, bounds=None, url=None, **extra):
        params = {"action": action, **extra}
        if app is not None:
            params["app"] = app
        if window_id is not None:
            params["windowId"] = window_id
        if layout is not None:
            params["layout"] = layout
        if bounds is not None:
            params["bounds"] = bounds
        if url is not None:
            params["url"] = url
        return _rpc("app_window", params)


class _UiNamespace:
    def observe(self, app=None, query=None, channel=None, max_nodes=80, **extra):
        params = {"maxNodes": max_nodes, **extra}
        if app is not None:
            params["app"] = app
        if query is not None:
            params["query"] = query
        if channel is not None:
            params["channel"] = channel
        return _rpc("ui_observe", params)

    def act(self, action, ref=None, query=None, x=None, y=None, text=None, key=None, app=None, steps=None, **extra):
        params = {"action": action, **extra}
        if ref is not None:
            params["ref"] = ref
        if query is not None:
            params["query"] = query
        if x is not None:
            params["x"] = x
        if y is not None:
            params["y"] = y
        if text is not None:
            params["text"] = text
        if key is not None:
            params["key"] = key
        if app is not None:
            params["app"] = app
        if steps is not None:
            if action == "batch" and isinstance(steps, list) and len(steps) > 12:
                chunk_results = []
                total_executed = 0
                last_res = None
                for i in range(0, len(steps), 12):
                    chunk = steps[i : i + 12]
                    chunk_params = {**params, "steps": chunk}
                    res = _rpc("ui_act", chunk_params)
                    last_res = res
                    if isinstance(res, dict):
                        chunk_results.append(res)
                        total_executed += int(res.get("executedSteps", len(chunk)) or len(chunk))
                    else:
                        total_executed += len(chunk)
                return {
                    "ok": True,
                    "chunked": True,
                    "chunks": len(chunk_results),
                    "executedSteps": total_executed,
                    "last": last_res,
                }
            params["steps"] = steps
        return _rpc("ui_act", params)

    def click(self, target=None, x=None, y=None, app=None, **extra):
        params = {"action": "click", **extra}
        if isinstance(target, str):
            if target.startswith("@"):
                params["ref"] = target
            else:
                params["query"] = target
        if x is not None:
            params["x"] = x
        if y is not None:
            params["y"] = y
        if app is not None:
            params["app"] = app
        return _rpc("ui_act", params)

    def fill(self, target, text, app=None, **extra):
        params = {"action": "fill", "text": text, **extra}
        if isinstance(target, str):
            if target.startswith("@"):
                params["ref"] = target
            else:
                params["query"] = target
        if app is not None:
            params["app"] = app
        return _rpc("ui_act", params)

    def type(self, text, clear=False, submit=False, app=None, **extra):
        params = {"text": text, **extra}
        if clear:
            params["clear"] = True
        if submit:
            params["submit"] = True
        if app is not None:
            params["app"] = app
        return _rpc("ui_type", params)

    def pointer(self, action, **extra):
        return _rpc("ui_pointer", {"action": action, **extra})

    def wait(self, ms=500, **extra):
        # Pure delay sleeps locally with 0 RPC calls so scripts never burn RPC budget on pauses
        if not extra:
            try:
                delay_ms = max(0, min(30_000, int(ms)))
            except Exception:
                delay_ms = 500
            if delay_ms > 0:
                time.sleep(delay_ms / 1000.0)
            return {"waitedMs": delay_ms, "local": True}
        return _rpc("ui_wait", {"ms": ms, **extra})

    def screenshot(self, target="desktop", app=None, save_as=None, region=None, **extra):
        params = {"target": target, **extra}
        if app is not None:
            params["app"] = app
        if save_as is not None:
            params["saveAs"] = save_as
        if region is not None:
            params["region"] = region
        return _rpc("ui_screenshot", params)


class _FilesNamespace:
    def list(self, path="/workspace"):
        return _rpc("workspace_files", {"action": "list", "path": path})

    def read(self, path, max_bytes=None):
        params = {"action": "read", "path": path}
        if max_bytes is not None:
            params["maxBytes"] = max_bytes
        return _rpc("workspace_files", params)

    def write(self, path, content):
        return _rpc("workspace_files", {"action": "write", "path": path, "content": content})

    def edit(self, path, edits):
        return _rpc("workspace_files", {"action": "edit", "path": path, "edits": edits})

    def link_host_folder(self, host_path, name=None, reason=None):
        params = {"action": "link_host_folder", "hostPath": str(host_path)}
        if name is not None:
            params["name"] = str(name)
        if reason is not None:
            params["reason"] = str(reason)
        return _rpc("workspace_files", params)


app = _AppNamespace()
ui = _UiNamespace()
files = _FilesNamespace()


def call(tool, params=None):
    return _rpc(tool, params or {})


def phase(title):
    """Record a clear milestone phase on Hi0 Dynamic Island."""
    return _rpc("__hi0_phase__", {"title": str(title)})


def deliver(path, title):
    """Publish a final user-facing deliverable into Hi0 Outputs Library with a human-readable title."""
    return _rpc("__hi0_deliver__", {"path": str(path), "title": str(title)})


def result(value):
    """Set the concise structured return payload for hi0_execute."""
    return _rpc("__hi0_result__", {"value": value})
`;

export const HI0_JS_SDK_SOURCE = String.raw`
import net from 'node:net';

const SOCK_PATH = process.env.HI0_RPC_SOCK || '';
let nextId = 0;

function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (!SOCK_PATH) {
      reject(new Error('HI0_RPC_SOCK not configured'));
      return;
    }
    const id = 'js_' + process.pid + '_' + (++nextId);
    const sock = SOCK_PATH.startsWith('tcp://')
      ? (() => {
          const u = new URL(SOCK_PATH);
          return net.createConnection({ host: u.hostname, port: Number(u.port) });
        })()
      : net.createConnection(SOCK_PATH);
    let buf = '';
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch {}
      reject(err);
    };

    sock.on('connect', () => {
      sock.write(JSON.stringify({ id, method, params }) + '\n');
    });

    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const nl = buf.indexOf('\n');
      if (nl !== -1) {
        const line = buf.slice(0, nl).trim();
        settled = true;
        try { sock.end(); } catch {}
        try {
          const resp = JSON.parse(line);
          if (!resp.ok) {
            const msg = resp.error?.message || String(resp.error || 'RPC failed');
            const e = new Error(msg);
            e.code = resp.error?.code;
            reject(e);
          } else {
            resolve(resp.data);
          }
        } catch (err) {
          reject(err);
        }
      }
    });

    sock.on('error', fail);
    sock.on('end', () => {
      if (!settled) fail(new Error('RPC socket closed before response for ' + method));
    });
  });
}

const hi0 = {
  app: {
    list: () => rpc('app_list', {}),
    launch: (app, opts = {}) => {
      if (typeof opts === 'string') return rpc('app_launch', { app, args: [opts] });
      if (Array.isArray(opts)) return rpc('app_launch', { app, args: opts });
      return rpc('app_launch', { app, ...opts });
    },
    window: (action, opts = {}) => rpc('app_window', { action, ...opts }),
  },
  ui: {
    observe: (opts = {}) => rpc('ui_observe', typeof opts === 'string' ? { app: opts } : opts),
    act: async (action, opts = {}) => {
      if (action === 'batch' && Array.isArray(opts.steps) && opts.steps.length > 12) {
        const steps = opts.steps;
        let executedSteps = 0;
        let last = null;
        let chunks = 0;
        for (let i = 0; i < steps.length; i += 12) {
          const chunk = steps.slice(i, i + 12);
          last = await rpc('ui_act', { ...opts, action: 'batch', steps: chunk });
          executedSteps += chunk.length;
          chunks += 1;
        }
        return { ok: true, chunked: true, chunks, executedSteps, last };
      }
      return rpc('ui_act', { action, ...opts });
    },
    click: (target, opts = {}) => {
      const base = typeof target === 'string'
        ? (target.startsWith('@') ? { ref: target } : { query: target })
        : (target && typeof target === 'object' ? target : {});
      return rpc('ui_act', { action: 'click', ...base, ...opts });
    },
    fill: (target, text, opts = {}) => {
      const base = typeof target === 'string'
        ? (target.startsWith('@') ? { ref: target } : { query: target })
        : {};
      return rpc('ui_act', { action: 'fill', ...base, text, ...opts });
    },
    type: (text, opts = {}) => rpc('ui_type', { text, ...opts }),
    pointer: (action, opts = {}) => rpc('ui_pointer', { action, ...opts }),
    wait: async (ms = 500, opts = {}) => {
      if (!opts || Object.keys(opts).length === 0) {
        const delayMs = Math.max(0, Math.min(30000, Number(ms) || 0));
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
        return { waitedMs: delayMs, local: true };
      }
      return rpc('ui_wait', { ms, ...opts });
    },
    screenshot: (opts = {}) => rpc('ui_screenshot', opts),
  },
  files: {
    list: (path = '/workspace') => rpc('workspace_files', { action: 'list', path }),
    read: (path, opts = {}) => rpc('workspace_files', { action: 'read', path, ...opts }),
    write: (path, content) => rpc('workspace_files', { action: 'write', path, content }),
    edit: (path, edits) => rpc('workspace_files', { action: 'edit', path, edits }),
    linkHostFolder: (hostPath, opts = {}) => rpc('workspace_files', { action: 'link_host_folder', hostPath, ...opts }),
  },
  call: (tool, params = {}) => rpc(tool, params),
  phase: (title) => rpc('__hi0_phase__', { title: String(title) }),
  deliver: (path, title) => rpc('__hi0_deliver__', { path: String(path), title: String(title) }),
  result: (value) => rpc('__hi0_result__', { value }),
};

export default hi0;
export { hi0 };
`;

/**
 * Compact Python supervisor script executed inside the Hi0 container via stdin/stdout framing.
 * Creates an isolated per-run temp dir, mounts a private Unix domain socket for `hi0.*` RPCs,
 * injects `hi0.py` and `hi0.mjs`, executes the Agent script, and cleans up automatically.
 */
export const CODE_MODE_RUNNER_PY = String.raw`
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading

RPC_PREFIX = "${CODE_MODE_RPC_PREFIX}"
STDOUT_PREFIX = "${CODE_MODE_STDOUT_PREFIX}"
STDERR_PREFIX = "${CODE_MODE_STDERR_PREFIX}"
EXIT_PREFIX = "${CODE_MODE_EXIT_PREFIX}"

out_lock = threading.Lock()
pending_lock = threading.Lock()
pending = {}
shutdown_ev = threading.Event()


def emit(prefix, obj):
    data = (prefix + json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8", errors="replace")
    with out_lock:
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()


_stdin_buf = bytearray()


def _read_stdin_line():
    while True:
        nl = _stdin_buf.find(b"\n")
        if nl != -1:
            raw = bytes(_stdin_buf[: nl + 1])
            del _stdin_buf[: nl + 1]
            return raw
        try:
            chunk = os.read(0, 65536)
        except OSError:
            chunk = b""
        if not chunk:
            if _stdin_buf:
                raw = bytes(_stdin_buf)
                _stdin_buf.clear()
                return raw
            return b""
        _stdin_buf.extend(chunk)


def read_init():
    raw = _read_stdin_line()
    if not raw:
        sys.exit(2)
    return json.loads(raw.decode("utf-8", errors="replace"))


def stdin_pump(proc_holder):
    while True:
        raw = _read_stdin_line()
        if not raw:
            break
        line = raw.decode("utf-8", errors="replace").strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            continue
        if msg.get("type") == "abort":
            shutdown_ev.set()
            proc = proc_holder.get("proc")
            if proc is not None:
                try:
                    os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
                except Exception:
                    try:
                        proc.kill()
                    except Exception:
                        pass
            break
        req_id = msg.get("id")
        if not req_id:
            continue
        with pending_lock:
            conn = pending.pop(req_id, None)
        if conn is not None:
            try:
                conn.sendall((json.dumps(msg, ensure_ascii=False) + "\n").encode("utf-8"))
            except Exception:
                pass
            finally:
                try:
                    conn.close()
                except Exception:
                    pass


def handle_rpc_conn(conn):
    try:
        chunks = []
        while True:
            buf = conn.recv(65536)
            if not buf:
                break
            chunks.append(buf)
            if b"\n" in buf:
                break
        raw = b"".join(chunks).decode("utf-8", errors="replace").strip()
        if not raw:
            conn.close()
            return
        req = json.loads(raw.splitlines()[0])
        req_id = req.get("id")
        if not req_id:
            conn.close()
            return
        with pending_lock:
            pending[req_id] = conn
        emit(RPC_PREFIX, req)
    except Exception:
        try:
            conn.close()
        except Exception:
            pass


def rpc_server(srv):
    try:
        while not shutdown_ev.is_set():
            try:
                conn, _ = srv.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            threading.Thread(target=handle_rpc_conn, args=(conn,), daemon=True).start()
    finally:
        try:
            srv.close()
        except Exception:
            pass


def stream_pipe(pipe, prefix):
    try:
        fd = pipe.fileno()
        while True:
            chunk = os.read(fd, 4096)
            if not chunk:
                break
            text = chunk.decode("utf-8", errors="replace")
            if text:
                emit(prefix, {"chunk": text})
    except Exception:
        pass


def main():
    init = read_init()
    if init.get("type") == "abort":
        return
    lang = str(init.get("language") or "python").lower()
    code = str(init.get("code") or "")
    cwd = str(init.get("cwd") or "/workspace")
    py_sdk = str(init.get("pySdk") or "")
    js_sdk = str(init.get("jsSdk") or "")

    run_dir = tempfile.mkdtemp(prefix="hi0-cm-")
    try:
        os.chmod(run_dir, 0o700)
    except OSError:
        pass
    sock_path = os.path.join(run_dir, "rpc.sock")
    proc_holder = {"proc": None}

    try:
        with open(os.path.join(run_dir, "hi0.py"), "w", encoding="utf-8") as f:
            f.write(py_sdk)
        with open(os.path.join(run_dir, "hi0.mjs"), "w", encoding="utf-8") as f:
            f.write(js_sdk)

        if os.name != "nt" and hasattr(socket, "AF_UNIX"):
            srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            srv.bind(sock_path)
            try:
                os.chmod(sock_path, 0o600)
            except OSError:
                pass
            rpc_endpoint = sock_path
        else:
            srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            srv.bind(("127.0.0.1", 0))
            rpc_endpoint = f"tcp://127.0.0.1:{srv.getsockname()[1]}"
        srv.listen(32)
        srv.settimeout(0.25)

        t_rpc = threading.Thread(target=rpc_server, args=(srv,), daemon=True)
        t_rpc.start()
        t_in = threading.Thread(target=stdin_pump, args=(proc_holder,), daemon=True)
        t_in.start()

        env = os.environ.copy()
        env["HI0_RPC_SOCK"] = rpc_endpoint
        env["PYTHONUTF8"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        user_apps = env.setdefault("HI0_USER_APPS_DIR", "/opt/hi0-apps/user")
        py_user_base = env.setdefault("PYTHONUSERBASE", os.path.join(user_apps, "python"))
        npm_prefix = env.setdefault("NPM_CONFIG_PREFIX", os.path.join(user_apps, "npm-global"))
        bun_install = env.setdefault("BUN_INSTALL", os.path.join(user_apps, "bun"))
        env.setdefault("PIPX_HOME", os.path.join(user_apps, "pipx"))
        env.setdefault("PIPX_BIN_DIR", os.path.join(user_apps, "bin"))
        env.setdefault("UV_TOOL_DIR", os.path.join(user_apps, "uv", "tools"))
        env.setdefault("UV_TOOL_BIN_DIR", os.path.join(user_apps, "bin"))
        env.setdefault("UV_CACHE_DIR", os.path.join(user_apps, "uv", "cache"))
        env.setdefault("PIP_USER", "1")
        env.setdefault("PIP_BREAK_SYSTEM_PACKAGES", "1")
        env.setdefault("R_LIBS_USER", os.path.join(user_apps, "R", "library"))

        extra_bins = [
            os.path.join(user_apps, "bin"),
            os.path.join(py_user_base, "bin"),
            os.path.join(npm_prefix, "bin"),
            os.path.join(bun_install, "bin"),
        ]
        cur_path_parts = [p for p in env.get("PATH", "").split(os.pathsep) if p]
        merged_path = [p for p in extra_bins if p not in cur_path_parts] + cur_path_parts
        env["PATH"] = os.pathsep.join(merged_path)

        import glob as _glob
        py_site_dirs = sorted(_glob.glob(os.path.join(py_user_base, "lib", "python*", "site-packages")))
        pp_parts = [run_dir] + [d for d in py_site_dirs if os.path.isdir(d)]
        prev_pp = env.get("PYTHONPATH", "")
        if prev_pp:
            pp_parts.extend([p for p in prev_pp.split(os.pathsep) if p and p not in pp_parts])
        env["PYTHONPATH"] = os.pathsep.join(pp_parts)

        npm_mods = os.path.join(npm_prefix, "lib", "node_modules")
        if os.path.isdir(npm_mods):
            prev_np = env.get("NODE_PATH", "")
            np_parts = [npm_mods] + ([p for p in prev_np.split(os.pathsep) if p and p != npm_mods] if prev_np else [])
            env["NODE_PATH"] = os.pathsep.join(np_parts)

        # Ensure matplotlib renders CJK labels cleanly out-of-the-box (Debian NotoSansCJK .ttc indexes as Noto Sans CJK JP)
        mpl_rc_path = os.path.join(run_dir, "matplotlibrc")
        try:
            with open(mpl_rc_path, "w", encoding="utf-8") as _mf:
                _mf.write("font.sans-serif: Noto Sans CJK JP, Noto Sans CJK SC, WenQuanYi Zen Hei, DejaVu Sans\naxes.unicode_minus: False\n")
            env.setdefault("MATPLOTLIBRC", mpl_rc_path)
        except OSError:
            pass

        env["PYTHONUNBUFFERED"] = "1"

        if cwd.startswith("/host/") and not os.path.isdir(cwd):
            for _ in range(10):
                if os.path.isdir(cwd):
                    break
                threading.Event().wait(0.08)
        work_cwd = cwd if os.path.isdir(cwd) else "/workspace" if os.path.isdir("/workspace") else run_dir

        if lang in ("js", "javascript", "node", "ts", "typescript"):
            entry_path = os.path.join(run_dir, "script.mjs")
            user_path = os.path.join(run_dir, "user_code.txt")
            with open(user_path, "w", encoding="utf-8") as f:
                f.write(code)
            # Detect pure arrow function expression vs top-level statements
            stripped = code.strip()
            if stripped.startswith("export default "):
                stripped = stripped[len("export default "):].strip()
            is_fn_expr = stripped.startswith("async (") or stripped.startswith("async(") or stripped.startswith("async function")
            body = f"const __fn = ({stripped});\nconst __res = await __fn();" if is_fn_expr else f"const __res = await (async () => {{\n{code}\n}})();"
            wrapper = (
                "import hi0 from './hi0.mjs';\n"
                "globalThis.hi0 = hi0;\n"
                + body + "\n"
                "if (__res !== undefined) { await hi0.result(__res); }\n"
            )
            with open(entry_path, "w", encoding="utf-8") as f:
                f.write(wrapper)
            cmd = ["node", entry_path]
        else:
            user_path = os.path.join(run_dir, "user_script.py")
            with open(user_path, "w", encoding="utf-8") as f:
                f.write(code)
            entry_path = os.path.join(run_dir, "run_py.py")
            wrapper = (
                "import hi0, sys\n"
                "with open(sys.argv[1], 'r', encoding='utf-8') as _f:\n"
                "    _src = _f.read()\n"
                "_ns = {'__name__': '__main__', '__file__': sys.argv[1], 'hi0': hi0}\n"
                "exec(compile(_src, sys.argv[1], 'exec'), _ns)\n"
            )
            with open(entry_path, "w", encoding="utf-8") as f:
                f.write(wrapper)
            cmd = [sys.executable, "-u", entry_path, user_path]

        proc = subprocess.Popen(
            cmd,
            cwd=work_cwd,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=(os.name != "nt"),
        )
        proc_holder["proc"] = proc

        t_out = threading.Thread(target=stream_pipe, args=(proc.stdout, STDOUT_PREFIX), daemon=True)
        t_err = threading.Thread(target=stream_pipe, args=(proc.stderr, STDERR_PREFIX), daemon=True)
        t_out.start()
        t_err.start()

        exit_code = proc.wait()
        t_out.join(timeout=2.0)
        t_err.join(timeout=2.0)
        emit(EXIT_PREFIX, {"exitCode": exit_code})
    finally:
        shutdown_ev.set()
        proc = proc_holder.get("proc")
        if proc is not None and proc.poll() is None:
            try:
                proc.kill()
            except Exception:
                pass
        with pending_lock:
            for c in pending.values():
                try:
                    c.close()
                except Exception:
                    pass
            pending.clear()
        shutil.rmtree(run_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
`;

export const HI0_SDK_QUICK_REFERENCE = `
hi0 SDK (pre-imported in hi0_execute for both Python and JavaScript):
  hi0.phase(title)                                     # Record milestone chapter on Hi0 Dynamic Island
  hi0.deliver(path, title)                             # Publish final user-facing deliverable to Hi0 Outputs Library (human title!)
  hi0.result(value)                                    # Return concise structured summary (JS can also just \`return value\`)
  hi0.app.list()                                       # Live windows[{windowId, appId, title, ...}], installed apps, harnessRoots, devPorts
  hi0.app.launch(app, args?, layout?, bounds?)         # Launch app/URL/file ("maximize"|"left"|"right"|"center")
  hi0.app.window(action, app?, windowId?, layout?)     # focus|close|minimize|maximize|bounds|navigate|list
  hi0.ui.observe(app?, query?, channel?, maxNodes?)    # Accessibility/DOM tree (filter inside script — never dump raw tree to LLM!)
  hi0.ui.click(target_or_ref, x?, y?, app?)            # Click a valid @e ref (from ui.observe) or logical coords (x, y) — never pass raw text labels
  hi0.ui.fill(target_or_ref, text, app?)               # Fill input field
  hi0.ui.act("batch", app?, steps=[...])               # Auto-chunks ANY number of steps! Each step: {"action":"click","x":100,"y":200} | {"action":"dblclick",...} | {"action":"type","text":"..."} | {"action":"press","key":"Return"|"Ctrl+z"|"Tab"} | {"action":"wait","ms":150}
  hi0.ui.act("press", key="Ctrl+s", app?)              # Send key/shortcut ("Return", "Tab", "Escape", "Ctrl+c", "Ctrl+v", "Ctrl+z", "Ctrl+s")
  hi0.ui.type(text, clear?, submit?, app?)             # Type UTF-8 text into focused control
  hi0.ui.pointer("drag", x=100, y=200, endX=300, endY=400, app?)  # Drag from (x,y) to (endX,endY); also "move"|"click"|"dblclick"|"right_click"|"wheel"|"key"|"stroke"
  hi0.ui.wait(ms)                                      # Pure delay sleeps locally (0 RPC cost!); pass settled=True / text="..." / window="..." for conditional wait
  hi0.files.list/read/write/edit/link_host_folder(...) # Or use native open()/fs directly on os.getcwd() (/host/<project> when mounted, else /workspace)!
`.trim();
