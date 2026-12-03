#!/usr/bin/env python3
"""
Hi0 OS Tier-0 System Agent Bridge (runs inside the isolated Hi0 Linux container).

Launched by host `wland-hub` over `container exec -i -u root -w /workspace <vmName>`:
  1. Receives an `init` control frame with `$FX_HOME/settings.json` and runtime env.
  2. Starts a root-only Unix domain socket for `/usr/local/bin/hi0-kernel-mcp`.
  3. Optionally starts a loopback-only HTTP proxy (`127.0.0.1:<port>`) when the user
     connects a host-local LLM server (Ollama / LM Studio), forwarding ONLY those
     requests over the `container exec -i` pipe so `firewall.sh` stays 100% locked down.
  4. Spawns `fx acp --permission-mode full-access` inside the container as Tier-0 root.
  5. Multiplexes NDJSON frames over stdin/stdout:
       {"ch": "ctrl", ...}
       {"ch": "acp",  "msg": <JSON-RPC object>}
       {"ch": "mcp",  "reqId": "...", "msg": <JSON-RPC object>}
       {"ch": "http", "reqId": "...", ...}
"""

import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import queue
import signal
import socket
import subprocess
import sys
import threading
import uuid


stdout_lock = threading.Lock()


def emit(frame: dict) -> None:
    line = json.dumps(frame, separators=(",", ":"), ensure_ascii=False) + "\n"
    with stdout_lock:
        sys.stdout.write(line)
        sys.stdout.flush()


class PendingBroker:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._waiters: dict[str, queue.Queue] = {}

    def register(self, req_id: str) -> queue.Queue:
        q: queue.Queue = queue.Queue()
        with self._lock:
            self._waiters[req_id] = q
        return q

    def deliver(self, req_id: str, payload: dict) -> None:
        with self._lock:
            q = self._waiters.get(req_id)
        if q is not None:
            q.put(payload)

    def remove(self, req_id: str) -> None:
        with self._lock:
            self._waiters.pop(req_id, None)

    def fail_all(self, error_msg: str) -> None:
        with self._lock:
            waiters = list(self._waiters.values())
            self._waiters.clear()
        for q in waiters:
            q.put({"error": error_msg, "done": True})


class LoopbackProxyServer:
    """Loopback-only HTTP proxy inside the container forwarding host-local Ollama/LM Studio calls."""

    def __init__(self, broker: PendingBroker) -> None:
        self.broker = broker
        self.server: ThreadingHTTPServer | None = None
        self.port: int = 0
        self._thread: threading.Thread | None = None

    def start(self) -> int:
        broker = self.broker

        class ProxyHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args) -> None:
                return

            def _handle_any(self) -> None:
                req_id = f"http_{uuid.uuid4().hex[:12]}"
                length = int(self.headers.get("Content-Length") or "0")
                raw_body = self.rfile.read(length) if length > 0 else b""
                headers = {
                    k: v
                    for k, v in self.headers.items()
                    if k.lower() not in ("host", "connection", "content-length", "transfer-encoding")
                }
                q = broker.register(req_id)
                try:
                    emit(
                        {
                            "ch": "http",
                            "kind": "request",
                            "reqId": req_id,
                            "method": self.command,
                            "path": self.path,
                            "headers": headers,
                            "bodyBase64": base64.b64encode(raw_body).decode("ascii") if raw_body else "",
                        }
                    )
                    head = q.get(timeout=180.0)
                    if head.get("error"):
                        msg = str(head["error"]).encode("utf-8")
                        self.send_response(502)
                        self.send_header("Content-Type", "text/plain; charset=utf-8")
                        self.send_header("Content-Length", str(len(msg)))
                        self.send_header("Connection", "close")
                        self.end_headers()
                        self.wfile.write(msg)
                        return

                    status = int(head.get("status") or 200)
                    resp_headers = head.get("headers") or {}
                    self.send_response(status)
                    has_ct = False
                    for hk, hv in resp_headers.items():
                        low = hk.lower()
                        if low in ("transfer-encoding", "content-length", "connection"):
                            continue
                        if low == "content-type":
                            has_ct = True
                        self.send_header(hk, str(hv))
                    if not has_ct:
                        self.send_header("Content-Type", "application/json")
                    self.send_header("Connection", "close")
                    self.end_headers()

                    if head.get("chunkBase64"):
                        self.wfile.write(base64.b64decode(head["chunkBase64"]))
                        self.wfile.flush()

                    if head.get("done"):
                        return

                    while True:
                        part = q.get(timeout=300.0)
                        if part.get("chunkBase64"):
                            self.wfile.write(base64.b64decode(part["chunkBase64"]))
                            self.wfile.flush()
                        if part.get("done") or part.get("error"):
                            break
                except Exception as exc:
                    try:
                        msg = f"Hi0 loopback proxy error: {exc}".encode("utf-8")
                        self.send_response(502)
                        self.send_header("Content-Type", "text/plain; charset=utf-8")
                        self.send_header("Content-Length", str(len(msg)))
                        self.send_header("Connection", "close")
                        self.end_headers()
                        self.wfile.write(msg)
                    except Exception:
                        pass
                finally:
                    broker.remove(req_id)

            def do_GET(self) -> None:
                self._handle_any()

            def do_POST(self) -> None:
                self._handle_any()

            def do_PUT(self) -> None:
                self._handle_any()

            def do_DELETE(self) -> None:
                self._handle_any()

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), ProxyHandler)
        self.server.daemon_threads = True
        self.port = int(self.server.server_address[1])
        self._thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self._thread.start()
        return self.port

    def close(self) -> None:
        if self.server is not None:
            try:
                self.server.shutdown()
                self.server.server_close()
            except Exception:
                pass
            self.server = None


class KernelMcpSocketServer:
    """Root-only Unix socket server accepting requests from `/usr/local/bin/hi0-kernel-mcp`."""

    def __init__(self, sock_path: str, broker: PendingBroker) -> None:
        self.sock_path = sock_path
        self.broker = broker
        self._sock: socket.socket | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        os.makedirs(os.path.dirname(self.sock_path), mode=0o700, exist_ok=True)
        try:
            os.unlink(self.sock_path)
        except FileNotFoundError:
            pass
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        s.bind(self.sock_path)
        os.chmod(self.sock_path, 0o600)
        s.listen(32)
        s.settimeout(0.5)
        self._sock = s
        self._thread = threading.Thread(target=self._accept_loop, daemon=True)
        self._thread.start()

    def _accept_loop(self) -> None:
        assert self._sock is not None
        while not self._stop.is_set():
            try:
                conn, _ = self._sock.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            t = threading.Thread(target=self._handle_client, args=(conn,), daemon=True)
            t.start()

    def _handle_client(self, conn: socket.socket) -> None:
        try:
            with conn:
                conn.settimeout(300.0)
                buf = bytearray()
                while True:
                    chunk = conn.recv(65536)
                    if not chunk:
                        return
                    buf.extend(chunk)
                    nl = buf.find(b"\n")
                    if nl != -1:
                        line = buf[:nl].decode("utf-8", errors="replace").strip()
                        break
                if not line:
                    return
                msg = json.loads(line)
                req_id = f"mcp_{uuid.uuid4().hex[:12]}"
                q = self.broker.register(req_id)
                try:
                    emit({"ch": "mcp", "reqId": req_id, "msg": msg})
                    resp = q.get(timeout=300.0)
                    out = resp.get("msg")
                    if not isinstance(out, dict):
                        out = {
                            "jsonrpc": "2.0",
                            "id": msg.get("id"),
                            "error": {
                                "code": -32603,
                                "message": str(resp.get("error") or "Invalid MCP bridge reply"),
                            },
                        }
                    conn.sendall(
                        (json.dumps(out, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
                    )
                finally:
                    self.broker.remove(req_id)
        except Exception as exc:
            try:
                err_obj = {
                    "jsonrpc": "2.0",
                    "id": None,
                    "error": {"code": -32603, "message": str(exc)},
                }
                conn.sendall((json.dumps(err_obj) + "\n").encode("utf-8"))
            except Exception:
                pass

    def close(self) -> None:
        self._stop.set()
        if self._sock is not None:
            try:
                self._sock.close()
            except Exception:
                pass
            self._sock = None
        try:
            os.unlink(self.sock_path)
        except OSError:
            pass


def write_private_json(path: str, data: dict) -> None:
    parent = os.path.dirname(path)
    os.makedirs(parent, mode=0o700, exist_ok=True)
    os.chmod(parent, 0o700)
    tmp = f"{path}.tmp.{os.getpid()}"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def main() -> int:
    # Read initial config frame from host
    init_line = sys.stdin.readline()
    if not init_line:
        return 0
    try:
        init_frame = json.loads(init_line)
    except json.JSONDecodeError as exc:
        emit({"ch": "ctrl", "event": "error", "message": f"Invalid init JSON: {exc}"})
        return 1

    if init_frame.get("ch") != "ctrl" or init_frame.get("action") != "init":
        emit({"ch": "ctrl", "event": "error", "message": "Expected ctrl/init frame first"})
        return 1

    fx_bin = str(init_frame.get("fxBin") or "/usr/local/bin/fx")
    fx_home = str(init_frame.get("fxHome") or "/opt/hi0-apps/system-agent/fx-home")
    cwd = str(init_frame.get("cwd") or "/workspace")
    fx_args = init_frame.get("fxArgs")
    if not isinstance(fx_args, list) or not fx_args:
        fx_args = ["acp", "--permission-mode", "full-access"]
    fx_settings = init_frame.get("fxSettings")
    extra_env = init_frame.get("env") if isinstance(init_frame.get("env"), dict) else {}
    enable_loopback_proxy = bool(init_frame.get("enableLoopbackProxy"))
    loopback_provider_key = str(init_frame.get("loopbackProviderKey") or "")
    loopback_path_prefix = str(init_frame.get("loopbackPathPrefix") or "/v1")

    mcp_broker = PendingBroker()
    http_broker = PendingBroker()

    sock_dir = "/run/hi0-agent"
    if not os.access("/run", os.W_OK):
        sock_dir = "/tmp/hi0-agent"
    sock_path = os.path.join(sock_dir, f"kernel-{os.getpid()}.sock")
    mcp_server = KernelMcpSocketServer(sock_path, mcp_broker)
    mcp_server.start()

    proxy_server: LoopbackProxyServer | None = None
    proxy_port: int | None = None
    if enable_loopback_proxy:
        proxy_server = LoopbackProxyServer(http_broker)
        proxy_port = proxy_server.start()
        if (
            isinstance(fx_settings, dict)
            and loopback_provider_key
            and isinstance(fx_settings.get("providers"), dict)
            and isinstance(fx_settings["providers"].get(loopback_provider_key), dict)
        ):
            prefix = loopback_path_prefix if loopback_path_prefix.startswith("/") else f"/{loopback_path_prefix}"
            fx_settings["providers"][loopback_provider_key]["base_url"] = (
                f"http://127.0.0.1:{proxy_port}{prefix}"
            )

    if isinstance(fx_settings, dict):
        write_private_json(os.path.join(fx_home, "settings.json"), fx_settings)
    else:
        os.makedirs(fx_home, mode=0o700, exist_ok=True)
        os.chmod(fx_home, 0o700)

    # Ensure skills directory inside fx_home exists so fx doesn't log unreadable warnings
    os.makedirs(os.path.join(fx_home, "skills"), mode=0o700, exist_ok=True)
    isolated_home = os.path.join(os.path.dirname(os.path.abspath(fx_home)), "home")
    os.makedirs(isolated_home, mode=0o700, exist_ok=True)

    child_env = os.environ.copy()
    child_env.update(
        {
            "HOME": isolated_home,
            "FX_HOME": fx_home,
            "FX_DISABLE_KEYCHAIN": "1",
            "FX_AUTO_UPGRADE": "0",
            "FX_NO_OPEN_BROWSER": "1",
            "FX_PERMISSION_MODE": "full-access",
            "HI0_KERNEL_MCP_SOCKET": sock_path,
            "XDG_RUNTIME_DIR": child_env.get("XDG_RUNTIME_DIR", "/run/hi0-gui"),
            "WAYLAND_DISPLAY": child_env.get("WAYLAND_DISPLAY", "wayland-0"),
            "LANG": "C.UTF-8",
            "LC_ALL": "C.UTF-8",
            "PATH": (
                "/opt/hi0-apps/user/bin:/opt/hi0-apps/user/npm-global/bin:"
                "/opt/hi0-apps/user/bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
            ),
        }
    )
    for k, v in extra_env.items():
        if isinstance(k, str) and isinstance(v, str):
            child_env[k] = v

    try:
        proc = subprocess.Popen(
            [fx_bin, *[str(a) for a in fx_args]],
            cwd=cwd if os.path.isdir(cwd) else "/",
            env=child_env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            bufsize=0,
            start_new_session=True,
        )
    except Exception as exc:
        mcp_server.close()
        if proxy_server:
            proxy_server.close()
        emit({"ch": "ctrl", "event": "error", "message": f"Failed to spawn fx: {exc}"})
        return 1

    assert proc.stdin is not None
    assert proc.stdout is not None
    assert proc.stderr is not None

    emit(
        {
            "ch": "ctrl",
            "event": "ready",
            "pid": proc.pid,
            "kernelMcpCommand": str(init_frame.get("kernelMcpCommand") or "/usr/local/bin/hi0-kernel-mcp"),
            "kernelMcpSocket": sock_path,
            "proxyPort": proxy_port,
        }
    )

    def pump_fx_stdout() -> None:
        assert proc.stdout is not None
        try:
            while True:
                raw = proc.stdout.readline()
                if not raw:
                    break
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                    emit({"ch": "acp", "msg": msg})
                except json.JSONDecodeError:
                    emit({"ch": "ctrl", "event": "stdout", "text": line})
        finally:
            code = proc.poll()
            emit({"ch": "ctrl", "event": "exit", "code": code})

    def pump_fx_stderr() -> None:
        assert proc.stderr is not None
        while True:
            raw = proc.stderr.readline()
            if not raw:
                break
            text = raw.decode("utf-8", errors="replace").rstrip("\r\n")
            if text:
                emit({"ch": "ctrl", "event": "stderr", "text": text})

    t_out = threading.Thread(target=pump_fx_stdout, daemon=True)
    t_err = threading.Thread(target=pump_fx_stderr, daemon=True)
    t_out.start()
    t_err.start()

    try:
        while True:
            raw_line = sys.stdin.readline()
            if not raw_line:
                break
            line = raw_line.strip()
            if not line:
                continue
            try:
                frame = json.loads(line)
            except json.JSONDecodeError:
                continue
            ch = frame.get("ch")
            if ch == "acp":
                msg = frame.get("msg")
                if isinstance(msg, dict) and proc.poll() is None:
                    data = (json.dumps(msg, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
                    try:
                        proc.stdin.write(data)
                        proc.stdin.flush()
                    except BrokenPipeError:
                        break
            elif ch == "mcp":
                req_id = frame.get("reqId")
                if isinstance(req_id, str):
                    mcp_broker.deliver(req_id, frame)
            elif ch == "http":
                req_id = frame.get("reqId")
                if isinstance(req_id, str):
                    http_broker.deliver(req_id, frame)
            elif ch == "ctrl":
                action = frame.get("action")
                if action == "shutdown":
                    break
                if action == "update_settings" and isinstance(frame.get("fxSettings"), dict):
                    write_private_json(os.path.join(fx_home, "settings.json"), frame["fxSettings"])
    finally:
        mcp_broker.fail_all("Bridge closed")
        http_broker.fail_all("Bridge closed")
        if proc.poll() is None:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            except Exception:
                try:
                    proc.terminate()
                except Exception:
                    pass
            try:
                proc.wait(timeout=3.0)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
                except Exception:
                    proc.kill()
        mcp_server.close()
        if proxy_server:
            proxy_server.close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
