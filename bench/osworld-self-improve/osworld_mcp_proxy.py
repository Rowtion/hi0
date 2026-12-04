#!/usr/bin/env python3
"""Hi0 MCP Proxy (stdio JSON-RPC 2.0) for OSWorld-Verified self-improvement benchmark.

Exposes Hi0's GUI-native MCP tools (defaulting to no shell_exec and no human_takeover) so the
agent exercises Hi0's native Linux desktop stack (wland + AT-SPI2 + CDP + Pure Wayland), while
recording full per-call telemetry and screenshots for root-cause clustering.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any


PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "hi0-osworld-proxy", "version": "0.1.0"}

GUI_NATIVE_TOOLS = {
    "app_list",
    "app_launch",
    "app_window",
    "ui_observe",
    "ui_act",
    "ui_pointer",
    "ui_type",
    "ui_screenshot",
    "ui_wait",
    "workspace_files",
}

FULL_TOOLS = GUI_NATIVE_TOOLS | {"shell_exec"}

TOOL_TIER_MAP = {
    "shell_exec": "T0_CLI",
    "workspace_files": "T0_FILE",
    "app_list": "T2_WM",
    "app_launch": "T2_WM",
    "app_window": "T2_WM",
    "ui_observe": "T1_T2_SEMANTIC",
    "ui_act": "T1_T2_SEMANTIC",
    "ui_wait": "T1_T2_WAIT",
    "ui_pointer": "T3_VISION_ACT",
    "ui_type": "T3_VISION_ACT",
    "ui_screenshot": "T3_VISION_OBS",
}


class Hi0OsworldProxy:
    def __init__(
        self,
        *,
        hub_url: str,
        user_id: str,
        client_name: str,
        allow_shell: bool,
        log_dir: Path | None,
    ) -> None:
        self.hub_url = hub_url.rstrip("/")
        self.user_id = user_id
        self.client_name = client_name
        self.allow_shell = allow_shell
        self.log_dir = log_dir
        self._screenshot_seq = 0
        self._call_seq = 0
        self._cached_tools: list[dict[str, Any]] | None = None

        if self.log_dir:
            self.log_dir.mkdir(parents=True, exist_ok=True)
            (self.log_dir / "screenshots").mkdir(parents=True, exist_ok=True)

    def _http_json(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
        timeout: float = 120.0,
    ) -> dict[str, Any]:
        url = f"{self.hub_url}{path}"
        headers = {
            "Accept": "application/json",
            "X-Hi0-Client": self.client_name,
            "X-Hi0-User": self.user_id,
        }
        data = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"

        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="ignore")
            try:
                return json.loads(raw)
            except Exception:
                return {"ok": False, "error": {"code": f"HTTP_{exc.code}", "message": raw or str(exc)}}
        except Exception as exc:
            return {"ok": False, "error": {"code": "INTERNAL_ERROR", "message": str(exc)}}

    def _allowed_tool_names(self) -> set[str]:
        return FULL_TOOLS if self.allow_shell else GUI_NATIVE_TOOLS

    def list_tools(self) -> list[dict[str, Any]]:
        if self._cached_tools is None:
            resp = self._http_json("GET", "/api/mcp/tools", timeout=15.0)
            tools = resp.get("tools", []) if isinstance(resp, dict) else []
            self._cached_tools = tools if isinstance(tools, list) else []
        allowed = self._allowed_tool_names()
        return [dict(t) for t in self._cached_tools if t.get("name") in allowed]

    def _save_screenshot(self, b64_data: str, label: str) -> str | None:
        if not self.log_dir:
            return None
        self._screenshot_seq += 1
        safe_label = "".join(ch if ch.isalnum() or ch in ("_", "-") else "_" for ch in label)[:32]
        out_path = self.log_dir / "screenshots" / f"screenshot_{self._screenshot_seq:04d}_{safe_label}.png"
        try:
            out_path.write_bytes(base64.b64decode(b64_data))
            return str(out_path)
        except Exception:
            return None

    def _record_metric(self, entry: dict[str, Any]) -> None:
        if not self.log_dir:
            return
        try:
            with (self.log_dir / "mcp_metrics.jsonl").open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except OSError:
            pass

    def _call_hub_tool(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        req_timeout = args.get("timeoutMs")
        timeout_s = 120.0
        if isinstance(req_timeout, (int, float)) and req_timeout > 0:
            timeout_s = max(90.0, min(req_timeout / 1000.0 + 30.0, 360.0))
        elif name == "app_launch" and args.get("installIfMissing"):
            timeout_s = 300.0
        return self._http_json("POST", "/api/mcp/call", {"tool": name, "input": args}, timeout=timeout_s)

    def call_tool(self, name: str, raw_args: dict[str, Any]) -> dict[str, Any]:
        if name not in self._allowed_tool_names():
            return {
                "isError": True,
                "content": [
                    {
                        "type": "text",
                        "text": json.dumps(
                            {
                                "ok": False,
                                "error": {
                                    "code": "TOOL_DISABLED_IN_BENCH",
                                    "message": f"Tool '{name}' is disabled in OSWorld GUI-native benchmark mode.",
                                },
                            }
                        ),
                    }
                ],
            }

        self._call_seq += 1
        args = dict(raw_args)
        t0 = time.monotonic()
        body = self._call_hub_tool(name, args)
        latency_ms = round((time.monotonic() - t0) * 1000.0, 1)

        ok = bool(body.get("ok"))
        content: list[dict[str, Any]] = []
        image_bytes = 0
        saved_screenshot: str | None = None

        data = body.get("data")
        if (
            ok
            and isinstance(data, dict)
            and isinstance(data.get("dataBase64"), str)
            and (
                name == "ui_screenshot"
                or (name == "workspace_files" and data.get("kind") == "image")
                or (isinstance(data.get("mimeType"), str) and data["mimeType"].startswith("image/"))
            )
        ):
            img_b64 = data["dataBase64"]
            mime = data.get("mimeType") if isinstance(data.get("mimeType"), str) else "image/png"
            image_bytes = len(img_b64) * 3 // 4
            saved_screenshot = self._save_screenshot(img_b64, name)
            sanitized = {k: v for k, v in data.items() if k != "dataBase64"}
            summary = {**body, "data": sanitized}
            content.append({"type": "image", "data": img_b64, "mimeType": mime})
            content.append({"type": "text", "text": json.dumps(summary, ensure_ascii=False, indent=2)})
        else:
            content.append({"type": "text", "text": json.dumps(body, ensure_ascii=False, indent=2)})

        tier = TOOL_TIER_MAP.get(name, "OTHER")
        channel_used = None
        node_count = None
        if name in ("ui_observe", "ui_act") and isinstance(data, dict):
            route = str(data.get("channel") or data.get("route") or data.get("backend") or data.get("tier") or "").lower()
            channel_used = route or None
            if "cdp" in route:
                tier = "T1_CDP"
            elif "atspi" in route or "a11y" in route:
                tier = "T2_ATSPI"
            elif "compositor" in route:
                tier = "T2_5_COMPOSITOR"
            nodes = data.get("nodes")
            if isinstance(nodes, list):
                node_count = len(nodes)

        err = body.get("error") if not ok and isinstance(body.get("error"), dict) else None
        text_bytes = sum(len(c.get("text", "").encode("utf-8")) for c in content if c.get("type") == "text")

        self._record_metric(
            {
                "seq": self._call_seq,
                "ts": time.time(),
                "tool": name,
                "args": args,
                "tier": tier,
                "channel": channel_used,
                "node_count": node_count,
                "ok": ok,
                "latency_ms": latency_ms,
                "image_bytes": image_bytes,
                "text_bytes": text_bytes,
                "screenshot_path": saved_screenshot,
                "error_code": err.get("code") if err else None,
                "error_message": str(err.get("message") or "")[:300] if err else None,
            }
        )

        return {"isError": not ok, "content": content}

    def handle_request(self, req: dict[str, Any]) -> dict[str, Any] | None:
        method = req.get("method", "")
        req_id = req.get("id")
        params = req.get("params") if isinstance(req.get("params"), dict) else {}

        if req_id is None and method.startswith("notifications/"):
            return None
        if method == "initialize":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": params.get("protocolVersion") or PROTOCOL_VERSION,
                    "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": SERVER_INFO,
                },
            }
        if method == "ping":
            return {"jsonrpc": "2.0", "id": req_id, "result": {}}
        if method == "tools/list":
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": self.list_tools()}}
        if method == "tools/call":
            tool_name = str(params.get("name") or "")
            raw_args = params.get("arguments")
            args = raw_args if isinstance(raw_args, dict) else {}
            return {"jsonrpc": "2.0", "id": req_id, "result": self.call_tool(tool_name, args)}

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": f"Method not found: {method}"},
        }

    def serve_stdio(self) -> int:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                req = json.loads(line)
            except json.JSONDecodeError as exc:
                sys.stdout.write(
                    json.dumps({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": f"Parse error: {exc}"}})
                    + "\n"
                )
                sys.stdout.flush()
                continue
            resp = self.handle_request(req)
            if resp is not None:
                sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
                sys.stdout.flush()
        return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--hub-url", default=os.environ.get("HI0_HUB_URL", "http://127.0.0.1:17791"))
    ap.add_argument("--user", default=os.environ.get("HI0_BENCH_USER", "admin"))
    ap.add_argument("--client-name", default="hi0-osworld-self-improve")
    ap.add_argument("--allow-shell", action="store_true")
    ap.add_argument("--log-dir", default=os.environ.get("HI0_BENCH_LOG_DIR", ""))
    args = ap.parse_args()

    proxy = Hi0OsworldProxy(
        hub_url=args.hub_url,
        user_id=args.user,
        client_name=args.client_name,
        allow_shell=args.allow_shell,
        log_dir=Path(args.log_dir) if args.log_dir else None,
    )
    return proxy.serve_stdio()


if __name__ == "__main__":
    raise SystemExit(main())
