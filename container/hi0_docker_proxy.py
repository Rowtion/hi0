#!/usr/bin/env python3
"""
Hi0 Second-OS Host Docker Socket Proxy (runs inside the isolated Hi0 Linux container).

Spawned on demand by host `wland-hub` over `container exec -i -u root <vmName>` when
the user enables "Share Host Docker":
  1. Creates `/run/hi0-docker/docker.sock` (mode 0660, group `hi0ws` so both `guiuser`
     and `shelluser` can run `docker` / `docker compose` / Testcontainers seamlessly).
  2. Symlinks `/var/run/docker.sock -> /run/hi0-docker/docker.sock` when absent.
  3. Multiplexes raw bidirectional byte streams per client connection over NDJSON
     stdin/stdout frames to host `HostDockerRelayManager`:
       -> {"op": "ready", "socketPath": "/run/hi0-docker/docker.sock"}
       -> {"op": "open",  "id": "c1"}
       <> {"op": "data",  "id": "c1", "b64": "..."}
       <> {"op": "eof",   "id": "c1"}
       <> {"op": "close", "id": "c1"}
"""

from __future__ import annotations

import base64
import grp
import json
import os
import signal
import socket
import sys
import threading

SOCKET_PATH = os.environ.get("HI0_DOCKER_PROXY_SOCKET", "/run/hi0-docker/docker.sock")
SYMLINK_DEFAULT = os.environ.get("HI0_DOCKER_SYMLINK", "1") != "0"

stdout_lock = threading.Lock()
conns_lock = threading.Lock()
conns: dict[str, socket.socket] = {}
conn_seq = 0
stop_event = threading.Event()


def emit(frame: dict) -> None:
    line = json.dumps(frame, separators=(",", ":")) + "\n"
    with stdout_lock:
        try:
            sys.stdout.write(line)
            sys.stdout.flush()
        except BrokenPipeError:
            stop_event.set()


def close_conn(conn_id: str, notify_host: bool = False) -> None:
    with conns_lock:
        sock = conns.pop(conn_id, None)
    if sock is not None:
        try:
            sock.close()
        except OSError:
            pass
    if notify_host:
        emit({"op": "close", "id": conn_id})


def reader_thread(conn_id: str, sock: socket.socket) -> None:
    try:
        while not stop_event.is_set():
            chunk = sock.recv(65536)
            if not chunk:
                emit({"op": "eof", "id": conn_id})
                break
            emit({"op": "data", "id": conn_id, "b64": base64.b64encode(chunk).decode("ascii")})
    except OSError:
        close_conn(conn_id, notify_host=True)


def accept_loop(server_sock: socket.socket) -> None:
    global conn_seq
    while not stop_event.is_set():
        try:
            client_sock, _ = server_sock.accept()
        except socket.timeout:
            continue
        except OSError:
            break
        with conns_lock:
            conn_seq += 1
            cid = f"d{conn_seq}"
            conns[cid] = client_sock
        emit({"op": "open", "id": cid})
        t = threading.Thread(target=reader_thread, args=(cid, client_sock), daemon=True)
        t.start()


def setup_socket(sock_path: str) -> socket.socket:
    parent = os.path.dirname(sock_path)
    os.makedirs(parent, exist_ok=True)
    try:
        hi0ws_gid = grp.getgrnam("hi0ws").gr_gid
    except KeyError:
        hi0ws_gid = -1

    if hi0ws_gid >= 0:
        try:
            os.chown(parent, 0, hi0ws_gid)
            os.chmod(parent, 0o750)
        except OSError:
            pass

    try:
        os.unlink(sock_path)
    except FileNotFoundError:
        pass

    srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    srv.bind(sock_path)
    if hi0ws_gid >= 0:
        try:
            os.chown(sock_path, 0, hi0ws_gid)
        except OSError:
            pass
    try:
        os.chmod(sock_path, 0o660)
    except OSError:
        pass
    srv.listen(64)
    srv.settimeout(0.5)

    if SYMLINK_DEFAULT and sock_path != "/var/run/docker.sock":
        try:
            if not os.path.exists("/var/run/docker.sock") or os.path.islink("/var/run/docker.sock"):
                os.makedirs("/var/run", exist_ok=True)
                try:
                    os.unlink("/var/run/docker.sock")
                except FileNotFoundError:
                    pass
                os.symlink(sock_path, "/var/run/docker.sock")
        except OSError:
            pass

    return srv


def main() -> int:
    def _handle_sig(_signum, _frame) -> None:
        stop_event.set()

    signal.signal(signal.SIGTERM, _handle_sig)
    signal.signal(signal.SIGINT, _handle_sig)

    try:
        srv = setup_socket(SOCKET_PATH)
    except OSError as err:
        emit({"op": "error", "message": f"Failed to bind {SOCKET_PATH}: {err}"})
        return 1

    t_accept = threading.Thread(target=accept_loop, args=(srv,), daemon=True)
    t_accept.start()
    emit({"op": "ready", "socketPath": SOCKET_PATH})

    try:
        for raw_line in sys.stdin:
            if stop_event.is_set():
                break
            line = raw_line.strip()
            if not line:
                continue
            try:
                frame = json.loads(line)
            except json.JSONDecodeError:
                continue
            op = frame.get("op")
            cid = str(frame.get("id") or "")
            if op == "shutdown":
                break
            if op == "data" and cid:
                b64 = frame.get("b64")
                if not isinstance(b64, str) or not b64:
                    continue
                with conns_lock:
                    sock = conns.get(cid)
                if sock is not None:
                    try:
                        sock.sendall(base64.b64decode(b64))
                    except OSError:
                        close_conn(cid, notify_host=True)
            elif op == "eof" and cid:
                with conns_lock:
                    sock = conns.get(cid)
                if sock is not None:
                    try:
                        sock.shutdown(socket.SHUT_WR)
                    except OSError:
                        pass
            elif op == "close" and cid:
                close_conn(cid, notify_host=False)
    finally:
        stop_event.set()
        try:
            srv.close()
        except OSError:
            pass
        with conns_lock:
            all_ids = list(conns.keys())
        for cid in all_ids:
            close_conn(cid, notify_host=False)
        try:
            os.unlink(SOCKET_PATH)
        except OSError:
            pass
        if SYMLINK_DEFAULT and os.path.islink("/var/run/docker.sock"):
            try:
                if os.readlink("/var/run/docker.sock") == SOCKET_PATH:
                    os.unlink("/var/run/docker.sock")
            except OSError:
                pass

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
