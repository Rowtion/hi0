#!/usr/bin/env python3
"""
Hi0 OS Kernel MCP stdio server (runs inside the isolated Hi0 Linux container).

Spawned by `fx acp` via `session/new` `mcpServers`.
Forwards MCP JSON-RPC 2.0 requests (newline-delimited stdio) over a local
root-only Unix domain socket to `hi0_agent_bridge.py`, which multiplexes them
back to `wland-hub` over the `container exec -i` pipe without opening any
firewall or LAN egress holes.
"""

import json
import os
import socket
import sys


def write_stdout(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj, separators=(",", ":"), ensure_ascii=False) + "\n")
    sys.stdout.flush()


def send_socket_request(sock_path: str, payload: dict) -> dict:
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
        s.settimeout(300.0)
        s.connect(sock_path)
        data = (json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
        s.sendall(data)
        buf = bytearray()
        while True:
            chunk = s.recv(65536)
            if not chunk:
                break
            buf.extend(chunk)
            nl = buf.find(b"\n")
            if nl != -1:
                line = buf[:nl].decode("utf-8", errors="replace").strip()
                if line:
                    return json.loads(line)
                break
    return {
        "jsonrpc": "2.0",
        "id": payload.get("id"),
        "error": {"code": -32000, "message": "Empty response from Hi0 Kernel MCP bridge"},
    }


def main() -> int:
    sock_path = os.environ.get("HI0_KERNEL_MCP_SOCKET", "").strip()
    if not sock_path:
        sys.stderr.write("HI0_KERNEL_MCP_SOCKET is not set\n")
        return 1

    while True:
        raw_line = sys.stdin.readline()
        if not raw_line:
            break
        line = raw_line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError as exc:
            write_stdout(
                {
                    "jsonrpc": "2.0",
                    "id": None,
                    "error": {"code": -32700, "message": f"Invalid JSON: {exc}"},
                }
            )
            continue

        method = msg.get("method")
        msg_id = msg.get("id")

        # Notifications have no id and require no JSON-RPC response
        if msg_id is None:
            if method == "notifications/initialized":
                continue
            continue

        if method == "initialize":
            params = msg.get("params") if isinstance(msg.get("params"), dict) else {}
            proto = params.get("protocolVersion") or "2024-11-05"
            write_stdout(
                {
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "result": {
                        "protocolVersion": proto,
                        "capabilities": {
                            "tools": {"listChanged": False},
                        },
                        "serverInfo": {
                            "name": "hi0-kernel",
                            "version": "2.0.0",
                        },
                        "instructions": (
                            "Hi0 OS runs 100% pure Wayland on Linux ARM64 with XWayland intentionally disabled. "
                            "Before installing or launching GUI apps, prefer Hi0 Store apps, Chromium browser (app_launch with https:// URL), local web services, "
                            "Wayland-native apps (GTK/Qt Wayland/Electron Ozone/Gecko), or headless CLI tools. "
                            "If an app fails with WAYLAND_INCOMPATIBLE, explain why and recommend opening its web version in Chromium, a Store app, or a CLI alternative."
                        ),
                    },
                }
            )
            continue

        if method == "ping":
            write_stdout({"jsonrpc": "2.0", "id": msg_id, "result": {}})
            continue

        try:
            resp = send_socket_request(sock_path, msg)
            if "jsonrpc" not in resp:
                resp["jsonrpc"] = "2.0"
            if "id" not in resp:
                resp["id"] = msg_id
            write_stdout(resp)
        except Exception as exc:
            write_stdout(
                {
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "error": {"code": -32603, "message": f"Hi0 Kernel MCP error: {exc}"},
                }
            )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
