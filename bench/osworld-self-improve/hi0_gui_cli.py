#!/usr/bin/env python3
"""Minimal direct-GUI CLI for Antigravity to operate isolated Hi0 Hub (17791) on OSWorld tasks.

Strictly invokes Hi0 GUI MCP tools over HTTP (/api/mcp/tools/call), saves screenshots to PNG files
for direct visual inspection, and reuses run_osworld.py + verifier.py for staging & deterministic grading.
"""

from __future__ import annotations

import base64
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

BENCH_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BENCH_DIR))

import run_osworld  # noqa: E402

HUB_URL = "http://127.0.0.1:17791"
CONTAINER = "hi0-osworld-bench"
OUT_ROOT = BENCH_DIR / "results" / "antigravity_direct"
ALLOWED_GUI_TOOLS = {
    "app_list",
    "app_launch",
    "app_install",
    "app_window",
    "ui_observe",
    "ui_act",
    "ui_pointer",
    "ui_type",
    "ui_screenshot",
    "ui_wait",
}


def load_task(short_id: str) -> dict:
    manifest = json.loads((BENCH_DIR / "manifest.json").read_text())
    for t in manifest["tasks"]:
        if t["short_id"] == short_id:
            return t
    raise SystemExit(f"Unknown task: {short_id}")


def call_hub(tool: str, args: dict, shot_dir: Path | None = None) -> dict:
    if tool not in ALLOWED_GUI_TOOLS:
        raise SystemExit(f"Disallowed tool for pure-GUI run: {tool}")
    body = run_osworld.hub_call(HUB_URL, tool, args, timeout=60)
    data = body.get("data")
    if isinstance(data, dict) and isinstance(data.get("dataBase64"), str):
        raw = base64.b64decode(data.pop("dataBase64"))
        if shot_dir is not None:
            shot_dir.mkdir(parents=True, exist_ok=True)
            idx = len(list(shot_dir.glob("*.png"))) + 1
            out = shot_dir / f"{idx:03d}_{tool}.png"
            out.write_bytes(raw)
            data["savedScreenshotPath"] = str(out)
    return body


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit("Usage: hi0_gui_cli.py <stage|call|grade> <short_id> [tool] [json_args]")
    cmd = sys.argv[1]
    short_id = sys.argv[2]
    task = load_task(short_id)
    case_dir = OUT_ROOT / short_id
    case_dir.mkdir(parents=True, exist_ok=True)

    if cmd == "stage":
        run_osworld.reset_container_desktop(CONTAINER, HUB_URL)
        stage_log = run_osworld.stage_task(CONTAINER, HUB_URL, task)
        (case_dir / "stage.json").write_text(json.dumps(stage_log, indent=2))
        print(json.dumps({"short_id": short_id, "instruction": task["instruction"], "stage_log": stage_log}, ensure_ascii=False, indent=2))
    elif cmd == "call":
        tool = sys.argv[3]
        args = json.loads(sys.argv[4]) if len(sys.argv) > 4 else {}
        t0 = time.monotonic()
        res = call_hub(tool, args, shot_dir=case_dir / "shots")
        dt = round((time.monotonic() - t0) * 1000, 1)
        with (case_dir / "steps.jsonl").open("a") as f:
            f.write(json.dumps({"ts": time.time(), "tool": tool, "args": args, "ok": res.get("ok"), "ms": dt}) + "\n")
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif cmd == "grade":
        post_log = run_osworld.run_wayland_postconfig(CONTAINER, HUB_URL, task)
        snap_dir = case_dir / "home_snapshot"
        run_osworld.snapshot_home_from_container(CONTAINER, snap_dir)
        proc = subprocess.run(
            ["uv", "run", str(BENCH_DIR / "verifier.py"), "--task", short_id, "--home-root", str(snap_dir)],
            capture_output=True,
            text=True,
            check=False,
        )
        grade = json.loads(proc.stdout) if proc.stdout.strip().startswith("{") else {"raw": proc.stdout, "stderr": proc.stderr, "rc": proc.returncode}
        (case_dir / "grade.json").write_text(json.dumps({"postconfig": post_log, "grade": grade}, indent=2))
        print(json.dumps({"short_id": short_id, "postconfig": post_log, "grade": grade}, ensure_ascii=False, indent=2))
    else:
        raise SystemExit(f"Unknown command: {cmd}")


if __name__ == "__main__":
    main()
