"""Private Chromium CDP pipe client & loopback RFC 6455 WebSocket CDP port proxy."""

from __future__ import annotations

import base64
import hashlib
import http.client
import json
import os
import re
import socket
import struct
import threading
import time
import urllib.parse

from . import launcher_attr

MAX_CDP_FRAME_BYTES = 64 * 1024 * 1024  # 64 MiB hard cap per CDP pipe/WS frame
CDP_BUF_SHRINK_THRESHOLD = 4 * 1024 * 1024  # release peak bytearray capacity after >4 MiB frames
MAX_CDP_BATCH_COMMANDS = 32
MAX_CDP_PORT_CONNS = 32

_WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


class CdpPipeClient:
    """Thread-safe JSON-over-NUL-delimited pipe client for Chromium --remote-debugging-pipe (FD 3/4)."""

    def __init__(self, write_fd: int, read_fd: int) -> None:
        self._write_fd = write_fd
        self._read_fd = read_fd
        self._write_lock = threading.Lock()
        self._state_lock = threading.Lock()
        self._next_id = 0
        self._waiters: dict[int, tuple[threading.Event, dict]] = {}
        self._sessions: dict[str, str] = {}
        self._active_target_id: str | None = None
        self._closed = False
        self._reader = threading.Thread(target=self._read_loop, daemon=True)
        self._reader.start()

    def close(self) -> None:
        self._closed = True
        for fd in (self._write_fd, self._read_fd):
            try:
                os.close(fd)
            except OSError:
                pass
        with self._state_lock:
            for ev, holder in self._waiters.values():
                holder["error"] = {"message": "CDP pipe closed"}
                ev.set()
            self._waiters.clear()
            self._sessions.clear()

    def _read_loop(self) -> None:
        buf = bytearray()
        oversize_skip = False
        while not self._closed:
            try:
                chunk = os.read(self._read_fd, 65536)
            except OSError:
                break
            if not chunk:
                break
            max_frame = int(launcher_attr("MAX_CDP_FRAME_BYTES", MAX_CDP_FRAME_BYTES))
            shrink_thresh = int(launcher_attr("CDP_BUF_SHRINK_THRESHOLD", CDP_BUF_SHRINK_THRESHOLD))
            if oversize_skip:
                sep = chunk.find(b"\x00")
                if sep == -1:
                    continue
                oversize_skip = False
                chunk = chunk[sep + 1 :]
                if not chunk:
                    continue
            buf.extend(chunk)
            while True:
                sep = buf.find(b"\x00")
                if sep == -1:
                    if len(buf) > max_frame:
                        buf = bytearray()
                        oversize_skip = True
                    break
                if sep > max_frame:
                    del buf[: sep + 1]
                    if not buf:
                        buf = bytearray()
                    continue
                raw = bytes(buf[:sep])
                del buf[: sep + 1]
                if not buf and sep > shrink_thresh:
                    buf = bytearray()
                if not raw:
                    continue
                try:
                    msg = json.loads(raw.decode("utf-8"))
                except Exception:
                    continue
                msg_id = msg.get("id")
                if isinstance(msg_id, int):
                    with self._state_lock:
                        entry = self._waiters.pop(msg_id, None)
                    if entry is not None:
                        ev, holder = entry
                        holder["msg"] = msg
                        ev.set()
                else:
                    method = msg.get("method")
                    params = msg.get("params") or {}
                    if method in ("Target.targetDestroyed", "Target.detachedFromTarget"):
                        tid = params.get("targetId")
                        sid = params.get("sessionId")
                        with self._state_lock:
                            if tid and tid in self._sessions:
                                del self._sessions[tid]
                            if tid and self._active_target_id == tid:
                                self._active_target_id = None
                            if sid:
                                for k, v in list(self._sessions.items()):
                                    if v == sid:
                                        del self._sessions[k]
        self._closed = True
        with self._state_lock:
            for ev, holder in self._waiters.values():
                holder["error"] = {"message": "CDP pipe EOF"}
                ev.set()
            self._waiters.clear()

    def _send_raw(
        self,
        method: str,
        params: dict | None = None,
        session_id: str | None = None,
        timeout: float = 15.0,
    ) -> dict:
        if self._closed:
            raise RuntimeError("CDP pipe is closed")
        with self._state_lock:
            self._next_id += 1
            msg_id = self._next_id
            ev = threading.Event()
            holder: dict = {}
            self._waiters[msg_id] = (ev, holder)

        payload: dict = {"id": msg_id, "method": method}
        if params:
            payload["params"] = params
        if session_id:
            payload["sessionId"] = session_id

        frame = (json.dumps(payload, separators=(",", ":")) + "\x00").encode("utf-8")
        try:
            with self._write_lock:
                view = memoryview(frame)
                sent = 0
                while sent < len(frame):
                    sent += os.write(self._write_fd, view[sent:])
        except Exception:
            with self._state_lock:
                self._waiters.pop(msg_id, None)
            raise

        if not ev.wait(timeout):
            with self._state_lock:
                self._waiters.pop(msg_id, None)
            raise TimeoutError(f"CDP command timed out: {method}")

        if "error" in holder:
            raise RuntimeError(holder["error"].get("message", "CDP transport error"))

        msg = holder.get("msg") or {}
        if "error" in msg:
            err = msg["error"]
            raise RuntimeError(err.get("message") or str(err))
        return msg.get("result") or {}

    def _send_raw_batch(
        self,
        commands: list[tuple[str, dict | None]],
        session_id: str | None = None,
        timeout: float = 15.0,
    ) -> list[dict]:
        max_batch = int(launcher_attr("MAX_CDP_BATCH_COMMANDS", MAX_CDP_BATCH_COMMANDS))
        if self._closed:
            raise RuntimeError("CDP pipe is closed")
        if not commands:
            return []
        if len(commands) > max_batch:
            raise ValueError(f"CDP batch exceeds max {max_batch} commands")

        entries: list[tuple[int, str, threading.Event, dict]] = []
        frames: list[bytes] = []
        with self._state_lock:
            for method, params in commands:
                self._next_id += 1
                msg_id = self._next_id
                ev = threading.Event()
                holder: dict = {}
                self._waiters[msg_id] = (ev, holder)
                entries.append((msg_id, method, ev, holder))
                payload: dict = {"id": msg_id, "method": method}
                if params:
                    payload["params"] = params
                if session_id:
                    payload["sessionId"] = session_id
                frames.append((json.dumps(payload, separators=(",", ":")) + "\x00").encode("utf-8"))

        wire = b"".join(frames)
        try:
            with self._write_lock:
                view = memoryview(wire)
                sent = 0
                while sent < len(wire):
                    sent += os.write(self._write_fd, view[sent:])
        except Exception:
            with self._state_lock:
                for msg_id, _, _, _ in entries:
                    self._waiters.pop(msg_id, None)
            raise

        deadline = time.monotonic() + timeout
        results: list[dict] = []
        first_err: Exception | None = None
        for idx, (_msg_id, method, ev, holder) in enumerate(entries):
            rem = max(0.0, deadline - time.monotonic())
            if not ev.wait(rem):
                with self._state_lock:
                    for rem_id, _, _, _ in entries[idx:]:
                        self._waiters.pop(rem_id, None)
                raise TimeoutError(f"CDP batch command timed out: {method}")
            if first_err is not None:
                continue
            if "error" in holder:
                first_err = RuntimeError(holder["error"].get("message", "CDP transport error"))
                continue
            msg = holder.get("msg") or {}
            if "error" in msg:
                err = msg["error"]
                first_err = RuntimeError(err.get("message") or str(err))
                continue
            results.append(msg.get("result") or {})
        if first_err is not None:
            raise first_err
        return results

    def get_targets(self) -> list[dict]:
        res = self._send_raw("Target.getTargets")
        infos = res.get("targetInfos") or []
        infos.sort(key=lambda t: (0 if t.get("type") == "page" else 1, str(t.get("targetId") or "")))
        return infos

    def _default_page_target(self) -> str:
        targets = self.get_targets()
        with self._state_lock:
            preferred = self._active_target_id
        if preferred:
            for t in targets:
                if t.get("type") == "page" and str(t.get("targetId") or "") == preferred:
                    return preferred
        for t in targets:
            if t.get("type") == "page" and not str(t.get("url") or "").startswith("devtools://"):
                return str(t["targetId"])
        for t in targets:
            if t.get("type") == "page":
                return str(t["targetId"])
        raise RuntimeError("No Chromium page target available")

    def _ensure_session(self, target_id: str) -> str:
        with self._state_lock:
            existing = self._sessions.get(target_id)
        if existing:
            return existing
        res = self._send_raw(
            "Target.attachToTarget",
            {"targetId": target_id, "flatten": True},
        )
        sid = str(res["sessionId"])
        with self._state_lock:
            self._sessions[target_id] = sid
        try:
            cur_theme = launcher_attr("CURRENT_THEME", "dark")
            mode = cur_theme if cur_theme in ("light", "dark") else "dark"
            self._send_raw(
                "Emulation.setEmulatedMedia",
                {"features": [{"name": "prefers-color-scheme", "value": mode}]},
                sid,
                2.0,
            )
        except Exception:
            pass
        return sid

    def call(
        self,
        method: str,
        params: dict | None = None,
        target_id: str | None = None,
        timeout: float = 15.0,
    ) -> dict:
        if method.startswith("Target.") and not target_id:
            result = self._send_raw(method, params, None, timeout)
            if method == "Target.createTarget":
                created_tid = result.get("targetId")
                if isinstance(created_tid, str) and created_tid:
                    with self._state_lock:
                        self._active_target_id = created_tid
            elif method == "Target.activateTarget":
                act_tid = (params or {}).get("targetId")
                if isinstance(act_tid, str) and act_tid:
                    with self._state_lock:
                        self._active_target_id = act_tid
            return {"targetId": None, "sessionId": None, "result": result}

        tid = target_id or self._default_page_target()
        sid = self._ensure_session(tid)
        try:
            result = self._send_raw(method, params, sid, timeout)
        except Exception as err:
            text = str(err).lower()
            if "session" in text or "target" in text:
                with self._state_lock:
                    self._sessions.pop(tid, None)
                sid = self._ensure_session(tid)
                result = self._send_raw(method, params, sid, timeout)
            else:
                raise
        return {"targetId": tid, "sessionId": sid, "result": result}

    def call_batch(
        self,
        commands: list[tuple[str, dict | None]],
        target_id: str | None = None,
        timeout: float = 15.0,
    ) -> dict:
        max_batch = int(launcher_attr("MAX_CDP_BATCH_COMMANDS", MAX_CDP_BATCH_COMMANDS))
        if not commands:
            raise ValueError("CDP batch requires at least one command")
        if len(commands) > max_batch:
            raise ValueError(f"CDP batch exceeds max {max_batch} commands")
        tid = target_id or self._default_page_target()
        sid = self._ensure_session(tid)
        try:
            results = self._send_raw_batch(commands, sid, timeout)
        except Exception as err:
            text = str(err).lower()
            if "session" in text or "target" in text:
                with self._state_lock:
                    self._sessions.pop(tid, None)
                sid = self._ensure_session(tid)
                results = self._send_raw_batch(commands, sid, timeout)
            else:
                raise
        return {"targetId": tid, "sessionId": sid, "results": results}


def _validate_cdp_port(raw_port: object) -> int:
    """Validate loopback CDP port strictly within 1024..65535."""
    if isinstance(raw_port, bool):
        raise ValueError("Invalid CDP port: boolean not allowed")
    if isinstance(raw_port, int):
        port = raw_port
    elif isinstance(raw_port, str) and raw_port.strip().isdigit():
        port = int(raw_port.strip())
    else:
        raise ValueError(f"Invalid CDP port: {raw_port!r}")
    if port < 1024 or port > 65535:
        raise ValueError(f"CDP port out of allowed range (1024..65535): {port}")
    return port


def _validate_ws_path(path: str) -> str:
    """Ensure WebSocket request-target path starts with '/' and contains no whitespace or control chars."""
    if not isinstance(path, str) or not path.startswith("/"):
        raise ValueError(f"Invalid CDP WebSocket path: {path!r}")
    if re.search(r"[\x00-\x20\x7f]", path):
        raise ValueError("Invalid CDP WebSocket path: contains whitespace or control characters")
    return path


def _sanitize_loopback_ws_path(ws_url: str | None, fallback_path: str) -> str:
    """Extract only path+query from a loopback ws:// URL; reject any non-loopback host or control chars."""
    if not ws_url:
        return _validate_ws_path(fallback_path)
    raw = str(ws_url)
    if re.search(r"[\x00-\x20\x7f]", raw):
        raise ValueError("Invalid CDP WebSocket URL: contains whitespace or control characters")
    parsed = urllib.parse.urlsplit(raw)
    if parsed.scheme and parsed.scheme.lower() != "ws":
        raise ValueError(f"Unsupported CDP WebSocket scheme: {parsed.scheme}")
    host = (parsed.hostname or "").lower()
    if host and host not in ("127.0.0.1", "localhost"):
        raise ValueError(f"Refusing non-loopback CDP WebSocket host: {host}")
    path = parsed.path or fallback_path
    if not path.startswith("/"):
        path = "/" + path
    if parsed.query:
        path = f"{path}?{parsed.query}"
    return _validate_ws_path(path)


class _SimpleCdpWebSocket:
    """Minimal pure-stdlib RFC 6455 WebSocket client restricted strictly to 127.0.0.1:<port>."""

    def __init__(self, port: int, path: str, timeout: float = 10.0) -> None:
        self.port = _validate_cdp_port(port)
        self.path = _validate_ws_path(path if path.startswith("/") else "/" + path)
        self._buf = bytearray()
        self._closed = False
        self._sock = socket.create_connection(("127.0.0.1", self.port), timeout=timeout)
        try:
            self._handshake(timeout)
        except Exception:
            self.close()
            raise

    def close(self) -> None:
        self._closed = True
        try:
            self._sock.close()
        except OSError:
            pass

    def _handshake(self, timeout: float) -> None:
        deadline = time.monotonic() + timeout
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        expected_accept = base64.b64encode(
            hashlib.sha1((key + _WS_GUID).encode("ascii")).digest()
        ).decode("ascii")
        req = (
            f"GET {self.path} HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{self.port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "\r\n"
        ).encode("ascii")
        self._sock.settimeout(timeout)
        self._sock.sendall(req)

        raw = bytearray()
        while b"\r\n\r\n" not in raw:
            rem = deadline - time.monotonic()
            if rem <= 0:
                raise TimeoutError(f"CDP WebSocket handshake timed out on 127.0.0.1:{self.port}")
            self._sock.settimeout(rem)
            chunk = self._sock.recv(4096)
            if not chunk:
                raise EOFError("CDP WebSocket closed during handshake")
            raw.extend(chunk)
            if len(raw) > 65536:
                raise RuntimeError("CDP WebSocket handshake header too large")

        header_end = raw.index(b"\r\n\r\n")
        header_bytes = bytes(raw[:header_end])
        leftover = bytes(raw[header_end + 4 :])
        if leftover:
            self._buf.extend(leftover)

        lines = header_bytes.decode("iso-8859-1", errors="replace").split("\r\n")
        if not lines or " 101 " not in f"{lines[0]} ":
            raise RuntimeError(f"CDP WebSocket upgrade failed: {lines[0] if lines else 'empty'}")
        headers: dict[str, str] = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()
        accept = headers.get("sec-websocket-accept", "")
        if accept != expected_accept:
            raise RuntimeError("CDP WebSocket Sec-WebSocket-Accept mismatch")

    def _recv_exact(self, n: int, deadline: float) -> bytes:
        while len(self._buf) < n:
            rem = deadline - time.monotonic()
            if rem <= 0:
                raise TimeoutError(f"CDP WebSocket read timed out on 127.0.0.1:{self.port}")
            self._sock.settimeout(rem)
            chunk = self._sock.recv(max(4096, n - len(self._buf)))
            if not chunk:
                self._closed = True
                raise EOFError("CDP WebSocket EOF")
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def _encode_frame(self, opcode: int, payload: bytes) -> bytes:
        mask_key = os.urandom(4)
        length = len(payload)
        header = bytearray([0x80 | (opcode & 0x0F)])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask_key)
        masked = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))
        return bytes(header) + masked

    def _send_frame(self, opcode: int, payload: bytes, timeout: float = 10.0) -> None:
        if self._closed:
            raise EOFError("CDP WebSocket is closed")
        frame = self._encode_frame(opcode, payload)
        self._sock.settimeout(timeout)
        self._sock.sendall(frame)

    def send_text(self, text: str, timeout: float = 10.0) -> None:
        self._send_frame(0x1, text.encode("utf-8"), timeout=timeout)

    def send_texts_pipelined(self, texts: list[str], timeout: float = 10.0) -> None:
        if self._closed:
            raise EOFError("CDP WebSocket is closed")
        if not texts:
            return
        wire = b"".join(self._encode_frame(0x1, t.encode("utf-8")) for t in texts)
        self._sock.settimeout(timeout)
        self._sock.sendall(wire)

    def recv_text(self, timeout: float = 15.0) -> str:
        max_frame = int(launcher_attr("MAX_CDP_FRAME_BYTES", MAX_CDP_FRAME_BYTES))
        shrink_thresh = int(launcher_attr("CDP_BUF_SHRINK_THRESHOLD", CDP_BUF_SHRINK_THRESHOLD))
        deadline = time.monotonic() + timeout
        fragments: list[bytes] = []
        total_bytes = 0
        msg_opcode: int | None = None
        while True:
            b0, b1 = self._recv_exact(2, deadline)
            fin = bool(b0 & 0x80)
            opcode = b0 & 0x0F
            masked = bool(b1 & 0x80)
            length = b1 & 0x7F
            if length == 126:
                (length,) = struct.unpack("!H", self._recv_exact(2, deadline))
            elif length == 127:
                (length,) = struct.unpack("!Q", self._recv_exact(8, deadline))
            if length > max_frame:
                self.close()
                raise ValueError(f"CDP WebSocket frame exceeds {max_frame} byte limit ({length})")
            mask_key = self._recv_exact(4, deadline) if masked else b""
            payload = self._recv_exact(length, deadline) if length else b""
            if masked and payload:
                payload = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))

            if opcode == 0x8:  # CLOSE
                try:
                    self._send_frame(0x8, b"", timeout=1.0)
                except Exception:
                    pass
                self.close()
                raise EOFError("CDP WebSocket closed by peer")
            if opcode == 0x9:  # PING
                try:
                    self._send_frame(0xA, payload, timeout=2.0)
                except Exception:
                    pass
                continue
            if opcode == 0xA:  # PONG
                continue

            if opcode != 0x0:
                msg_opcode = opcode
                fragments = [payload]
                total_bytes = len(payload)
            else:
                total_bytes += len(payload)
                if total_bytes > max_frame:
                    self.close()
                    raise ValueError(f"CDP WebSocket message exceeds {max_frame} byte limit")
                fragments.append(payload)

            if fin:
                data = b"".join(fragments)
                if not self._buf and len(data) > shrink_thresh:
                    self._buf = bytearray()
                if msg_opcode in (0x1, 0x2, None):
                    return data.decode("utf-8", errors="replace")
                fragments = []
                total_bytes = 0
                msg_opcode = None


class CdpPortProxy:
    """Thread-safe pure-stdlib CDP HTTP + RFC 6455 WebSocket proxy for loopback ports (127.0.0.1:1024..65535)."""

    def __init__(self) -> None:
        self._pool_lock = threading.Lock()
        self._conns: dict[tuple[int, str], tuple[threading.Lock, _SimpleCdpWebSocket | None]] = {}
        self._msg_id = 0

    def _next_id(self) -> int:
        with self._pool_lock:
            self._msg_id += 1
            return self._msg_id

    def _http_get_json(self, port: int, path: str, timeout: float = 5.0):
        valid_port = _validate_cdp_port(port)
        conn = http.client.HTTPConnection("127.0.0.1", valid_port, timeout=timeout)
        try:
            conn.request("GET", path, headers={"Host": f"127.0.0.1:{valid_port}"})
            resp = conn.getresponse()
            raw = resp.read()
            if resp.status != 200:
                raise RuntimeError(f"CDP HTTP {path} on 127.0.0.1:{valid_port} returned {resp.status}")
            return json.loads(raw.decode("utf-8"))
        finally:
            try:
                conn.close()
            except Exception:
                pass

    def get_targets(self, port: int, timeout: float = 5.0) -> list[dict]:
        valid_port = _validate_cdp_port(port)
        try:
            raw_list = self._http_get_json(valid_port, "/json/list", timeout=timeout)
        except Exception:
            raw_list = self._http_get_json(valid_port, "/json", timeout=timeout)
        if not isinstance(raw_list, list):
            return []
        targets: list[dict] = []
        for item in raw_list:
            if not isinstance(item, dict):
                continue
            tid = str(item.get("targetId") or item.get("id") or "").strip()
            if not tid:
                continue
            targets.append(
                {
                    "targetId": tid,
                    "type": str(item.get("type") or ""),
                    "title": str(item.get("title") or ""),
                    "url": str(item.get("url") or ""),
                    "webSocketDebuggerUrl": str(item.get("webSocketDebuggerUrl") or ""),
                }
            )
        targets.sort(key=lambda t: (0 if t.get("type") == "page" else 1, str(t.get("targetId") or "")))
        return targets

    def _pick_default_target(self, targets: list[dict], port: int) -> dict:
        pages = [t for t in targets if t.get("type") == "page"]
        for t in pages:
            url = str(t.get("url") or "")
            if not url.startswith("devtools://") and url not in ("", "about:blank"):
                return t
        for t in pages:
            if not str(t.get("url") or "").startswith("devtools://"):
                return t
        if pages:
            return pages[0]
        raise RuntimeError(f"No CDP page target available on 127.0.0.1:{port}")

    def _get_or_create_conn_entry(
        self, key: tuple[int, str]
    ) -> tuple[threading.Lock, _SimpleCdpWebSocket | None]:
        max_conns = int(launcher_attr("MAX_CDP_PORT_CONNS", MAX_CDP_PORT_CONNS))
        with self._pool_lock:
            entry = self._conns.get(key)
            if entry is not None:
                return entry
            if len(self._conns) >= max_conns:
                for k, (lk, ws) in list(self._conns.items()):
                    if ws is None or ws._closed:
                        if lk.acquire(blocking=False):
                            try:
                                self._conns.pop(k, None)
                            finally:
                                lk.release()
                while len(self._conns) >= max_conns:
                    evicted = False
                    for k, (lk, ws) in list(self._conns.items()):
                        if lk.acquire(blocking=False):
                            try:
                                self._conns.pop(k, None)
                                if ws is not None:
                                    ws.close()
                                evicted = True
                            finally:
                                lk.release()
                            break
                    if not evicted:
                        break
            entry = (threading.Lock(), None)
            self._conns[key] = entry
            return entry

    def _rpc_on_ws(
        self,
        port: int,
        ws_path: str,
        method: str,
        params: dict | None,
        timeout: float,
    ) -> dict:
        key = (port, ws_path)
        lock, _ = self._get_or_create_conn_entry(key)

        with lock:
            last_err: Exception | None = None
            for attempt in range(2):
                ws = self._conns[key][1]
                reused = ws is not None and not ws._closed
                if not reused:
                    ws = _SimpleCdpWebSocket(port, ws_path, timeout=min(timeout, 8.0))
                    self._conns[key] = (lock, ws)
                assert ws is not None
                msg_id = self._next_id()
                payload: dict = {"id": msg_id, "method": method}
                if params:
                    payload["params"] = params
                try:
                    ws.send_text(json.dumps(payload, separators=(",", ":")), timeout=min(timeout, 8.0))
                    deadline = time.monotonic() + timeout
                    while True:
                        rem = deadline - time.monotonic()
                        if rem <= 0:
                            raise TimeoutError(f"CDP command timed out on 127.0.0.1:{port}: {method}")
                        raw_msg = ws.recv_text(timeout=rem)
                        try:
                            msg = json.loads(raw_msg)
                        except Exception:
                            continue
                        if not isinstance(msg, dict):
                            continue
                        if msg.get("id") != msg_id:
                            continue
                        if "error" in msg:
                            err = msg["error"]
                            if isinstance(err, dict):
                                raise RuntimeError(err.get("message") or str(err))
                            raise RuntimeError(str(err))
                        return msg.get("result") or {}
                except (EOFError, BrokenPipeError, ConnectionResetError, OSError) as err:
                    ws.close()
                    self._conns[key] = (lock, None)
                    last_err = err
                    if reused and attempt == 0:
                        continue
                    raise
                except TimeoutError:
                    ws.close()
                    self._conns[key] = (lock, None)
                    raise
            raise last_err or RuntimeError(f"CDP WebSocket call failed on 127.0.0.1:{port}")

    def call(
        self,
        port: int,
        method: str,
        params: dict | None = None,
        target_id: str | None = None,
        timeout: float = 15.0,
    ) -> dict:
        valid_port = _validate_cdp_port(port)
        if method.startswith("Target.") and not target_id:
            if method == "Target.getTargets":
                return {
                    "targetId": None,
                    "sessionId": None,
                    "result": {"targetInfos": self.get_targets(valid_port, timeout=min(timeout, 5.0))},
                }
            version_info = self._http_get_json(valid_port, "/json/version", timeout=min(timeout, 5.0))
            ws_url = version_info.get("webSocketDebuggerUrl") if isinstance(version_info, dict) else None
            if not ws_url:
                raise RuntimeError(f"Browser WebSocket debugger URL unavailable on 127.0.0.1:{valid_port}")
            ws_path = _sanitize_loopback_ws_path(str(ws_url), "/devtools/browser")
            result = self._rpc_on_ws(valid_port, ws_path, method, params, timeout)
            return {"targetId": None, "sessionId": None, "result": result}

        targets = self.get_targets(valid_port, timeout=min(timeout, 5.0))
        chosen: dict | None = None
        if target_id:
            for t in targets:
                if t.get("targetId") == target_id:
                    chosen = t
                    break
            tid = target_id
            ws_path = _sanitize_loopback_ws_path(
                chosen.get("webSocketDebuggerUrl") if chosen else None,
                f"/devtools/page/{tid}",
            )
        else:
            chosen = self._pick_default_target(targets, valid_port)
            tid = str(chosen["targetId"])
            ws_path = _sanitize_loopback_ws_path(
                chosen.get("webSocketDebuggerUrl"),
                f"/devtools/page/{tid}",
            )

        result = self._rpc_on_ws(valid_port, ws_path, method, params, timeout)
        return {"targetId": tid, "sessionId": None, "result": result}

    def _rpc_batch_on_ws(
        self,
        port: int,
        ws_path: str,
        commands: list[tuple[str, dict | None]],
        timeout: float,
    ) -> list[dict]:
        key = (port, ws_path)
        lock, _ = self._get_or_create_conn_entry(key)
        with lock:
            last_err: Exception | None = None
            for attempt in range(2):
                ws = self._conns.get(key, (lock, None))[1]
                reused = ws is not None and not ws._closed
                if not reused:
                    ws = _SimpleCdpWebSocket(port, ws_path, timeout=min(timeout, 8.0))
                    self._conns[key] = (lock, ws)
                assert ws is not None
                ordered_ids: list[int] = []
                texts: list[str] = []
                for method, params in commands:
                    msg_id = self._next_id()
                    ordered_ids.append(msg_id)
                    payload: dict = {"id": msg_id, "method": method}
                    if params:
                        payload["params"] = params
                    texts.append(json.dumps(payload, separators=(",", ":")))
                pending = set(ordered_ids)
                replies: dict[int, dict] = {}
                try:
                    ws.send_texts_pipelined(texts, timeout=min(timeout, 8.0))
                    deadline = time.monotonic() + timeout
                    while pending:
                        rem = deadline - time.monotonic()
                        if rem <= 0:
                            raise TimeoutError(f"CDP batch timed out on 127.0.0.1:{port}")
                        raw_msg = ws.recv_text(timeout=rem)
                        try:
                            msg = json.loads(raw_msg)
                        except Exception:
                            continue
                        if not isinstance(msg, dict):
                            continue
                        mid = msg.get("id")
                        if isinstance(mid, int) and mid in pending:
                            pending.discard(mid)
                            replies[mid] = msg
                    results: list[dict] = []
                    for mid in ordered_ids:
                        msg = replies[mid]
                        if "error" in msg:
                            err = msg["error"]
                            if isinstance(err, dict):
                                raise RuntimeError(err.get("message") or str(err))
                            raise RuntimeError(str(err))
                        results.append(msg.get("result") or {})
                    return results
                except (EOFError, BrokenPipeError, ConnectionResetError, OSError) as err:
                    ws.close()
                    self._conns[key] = (lock, None)
                    last_err = err
                    if reused and attempt == 0:
                        continue
                    raise
                except TimeoutError:
                    ws.close()
                    self._conns[key] = (lock, None)
                    raise
            raise last_err or RuntimeError(f"CDP WebSocket batch failed on 127.0.0.1:{port}")

    def call_batch(
        self,
        port: int,
        commands: list[tuple[str, dict | None]],
        target_id: str | None = None,
        timeout: float = 15.0,
    ) -> dict:
        max_batch = int(launcher_attr("MAX_CDP_BATCH_COMMANDS", MAX_CDP_BATCH_COMMANDS))
        if not commands:
            raise ValueError("CDP batch requires at least one command")
        if len(commands) > max_batch:
            raise ValueError(f"CDP batch exceeds max {max_batch} commands")
        valid_port = _validate_cdp_port(port)
        targets = self.get_targets(valid_port, timeout=min(timeout, 5.0))
        chosen: dict | None = None
        if target_id:
            for t in targets:
                if t.get("targetId") == target_id:
                    chosen = t
                    break
            tid = target_id
            ws_path = _sanitize_loopback_ws_path(
                chosen.get("webSocketDebuggerUrl") if chosen else None,
                f"/devtools/page/{tid}",
            )
        else:
            chosen = self._pick_default_target(targets, valid_port)
            tid = str(chosen["targetId"])
            ws_path = _sanitize_loopback_ws_path(
                chosen.get("webSocketDebuggerUrl"),
                f"/devtools/page/{tid}",
            )
        results = self._rpc_batch_on_ws(valid_port, ws_path, commands, timeout)
        return {"targetId": tid, "sessionId": None, "results": results}
