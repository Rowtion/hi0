#!/usr/bin/env python3
"""Lightweight OSWorld-Verified runner for Hi0 desktop runtime self-improvement.

Stages each task inside an isolated Hi0 container (`hi0-osworld-bench` on port `17791` by default),
drives an isolated `cursor agent` strictly through `osworld_mcp_proxy.py` (GUI-native MCP tools),
applies Pure Wayland postconfig save/export when required by OSWorld, snapshots `/home/guiuser`,
and grades deterministically using `verifier.py`.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_MANIFEST = SCRIPT_DIR / "manifest.json"
FIXTURES_DIR = SCRIPT_DIR / ".cache" / "fixtures"
DEFAULT_RESULTS_ROOT = SCRIPT_DIR / "results"


def hub_call(
    hub_url: str,
    tool: str,
    tool_input: dict[str, Any],
    *,
    timeout: float = 120.0,
    user: str = "admin",
) -> dict[str, Any]:
    url = f"{hub_url.rstrip('/')}/api/mcp/call"
    req = urllib.request.Request(
        url,
        data=json.dumps({"tool": tool, "input": tool_input}).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-Hi0-Client": "hi0-osworld-runner",
            "X-Hi0-User": user,
        },
        method="POST",
    )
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


def container_exec(
    container_id: str,
    cmd: list[str],
    *,
    stdin_bytes: bytes | None = None,
    timeout: int = 90,
) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["container", "exec", *(["-i"] if stdin_bytes is not None else []), container_id, *cmd],
        input=stdin_bytes,
        capture_output=True,
        timeout=timeout,
        check=False,
    )


def map_user_path(path_str: str) -> str:
    if path_str == "/home/user":
        return "/home/guiuser"
    if path_str.startswith("/home/user/"):
        return "/home/guiuser/" + path_str[len("/home/user/") :]
    return path_str


def infer_app_for_open(file_path: str) -> str:
    ext = Path(file_path).suffix.lower()
    if ext in (".xlsx", ".xls", ".ods", ".csv"):
        return "libreoffice-calc"
    if ext in (".docx", ".doc", ".odt", ".rtf"):
        return "libreoffice-writer"
    if ext in (".pptx", ".ppt", ".odp"):
        return "libreoffice-impress"
    if ext in (".xcf", ".png", ".jpg", ".jpeg"):
        return "gimp"
    return "gnome-text-editor"


def reset_container_desktop(container_id: str, hub_url: str) -> None:
    """Terminate lingering GUI apps and reset `/home/guiuser` task directories cleanly."""
    cleanup_script = r"""
set +e
for proc in soffice.bin oosplash gimp-3.0 gimp code foot nautilus gnome-text-editor; do
  pkill -9 -x "$proc" 2>/dev/null || true
done
sleep 0.5
ln -sfn /home/guiuser /home/user
mkdir -p /home/guiuser/Desktop /home/guiuser/Documents /home/guiuser/Downloads /home/guiuser/.config/Code/User
find /home/guiuser/Desktop -mindepth 1 -delete 2>/dev/null || true
find /home/guiuser/Documents -mindepth 1 -delete 2>/dev/null || true
find /home/guiuser/Downloads -mindepth 1 -delete 2>/dev/null || true
rm -rf /home/guiuser/project /home/guiuser/project.code-workspace /home/guiuser/data1 /home/guiuser/data2 /home/guiuser/work 2>/dev/null || true
rm -f /home/guiuser/*.xlsx /home/guiuser/*.csv /home/guiuser/*.docx /home/guiuser/*.pptx /home/guiuser/*.png /home/guiuser/*.jpg /home/guiuser/*.xcf /home/guiuser/.~lock.* 2>/dev/null || true
rm -f /home/guiuser/.config/Code/User/settings.json /home/guiuser/.config/Code/User/keybindings.json 2>/dev/null || true
rm -rf /home/guiuser/.config/libreoffice/4/user/backup/* 2>/dev/null || true
chown -R guiuser:hi0ws /home/guiuser/Desktop /home/guiuser/Documents /home/guiuser/Downloads /home/guiuser/.config/Code
chmod 755 /home/guiuser/Desktop /home/guiuser/Documents /home/guiuser/Downloads
"""
    container_exec(container_id, ["sh", "-c", cleanup_script], timeout=30)
    # Close any lingering Wayland windows tracked by compositor
    win_resp = hub_call(hub_url, "app_window", {"action": "list"}, timeout=15.0)
    windows = (win_resp.get("data") or {}).get("windows") or []
    for w in windows:
        wid = w.get("id") or w.get("windowId")
        if wid:
            hub_call(hub_url, "app_window", {"action": "close", "windowId": str(wid)}, timeout=10.0)
    time.sleep(0.5)


def copy_file_into_container(container_id: str, host_src: Path, container_dst: str) -> None:
    parent = str(Path(container_dst).parent)
    data = host_src.read_bytes()
    proc = container_exec(
        container_id,
        ["sh", "-c", f"mkdir -p '{parent}' && chown guiuser:hi0ws '{parent}' && cat > '{container_dst}' && chown guiuser:hi0ws '{container_dst}'"],
        stdin_bytes=data,
        timeout=60,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Failed copying {host_src} -> {container_dst}: {proc.stderr.decode(errors='ignore')}")


def stage_task(container_id: str, hub_url: str, task: dict[str, Any]) -> list[dict[str, Any]]:
    """Execute task `config` steps cleanly using cached fixtures & Hi0 `app_launch`."""
    reset_container_desktop(container_id, hub_url)
    tdir = FIXTURES_DIR / task["short_id"] / "inputs"
    stage_log: list[dict[str, Any]] = []

    for step in task.get("config", []):
        stype = step.get("type")
        params = step.get("parameters") or {}

        if stype == "download":
            for f in params.get("files", []):
                dst = map_user_path(f["path"])
                src = tdir / Path(f["path"]).name
                if not src.is_file():
                    raise FileNotFoundError(f"Cached fixture missing: {src}. Run verifier.py --self-test first.")
                copy_file_into_container(container_id, src, dst)
                stage_log.append({"type": "download", "dst": dst, "bytes": src.stat().st_size})

        elif stype in ("command", "execute"):
            cmd = params.get("command")
            if isinstance(cmd, list):
                mapped = [map_user_path(str(x)) for x in cmd]
                res = container_exec(container_id, ["su", "-s", "/bin/sh", "guiuser", "-c", " ".join(f"'{a}'" for a in mapped)])
            else:
                res = container_exec(container_id, ["su", "-s", "/bin/sh", "guiuser", "-c", map_user_path(str(cmd))])
            stage_log.append({"type": stype, "rc": res.returncode})

        elif stype == "open":
            target = map_user_path(str(params["path"]))
            app_id = infer_app_for_open(target)
            resp = hub_call(hub_url, "app_launch", {"app": app_id, "args": [target]}, timeout=60.0)
            stage_log.append({"type": "open", "app": app_id, "path": target, "ok": resp.get("ok"), "err": resp.get("error")})
            time.sleep(2.5)

        elif stype == "launch":
            raw_cmd = params.get("command") or []
            if isinstance(raw_cmd, list) and raw_cmd:
                bin_name = str(raw_cmd[0])
                rest = [map_user_path(str(x)) for x in raw_cmd[1:]]
                app_map = {
                    "gimp": "gimp",
                    "code": "vscode",
                    "libreoffice": "libreoffice-impress" if "--impress" in rest else "libreoffice-writer",
                }
                app_id = app_map.get(bin_name, bin_name)
                launch_args = [a for a in rest if a not in ("--impress", "--writer", "--calc")]
                resp = hub_call(hub_url, "app_launch", {"app": app_id, "args": launch_args}, timeout=60.0)
                stage_log.append({"type": "launch", "app": app_id, "args": launch_args, "ok": resp.get("ok"), "err": resp.get("error")})
                time.sleep(3.5 if app_id in ("gimp", "vscode") else 2.5)

        elif stype == "activate_window":
            # Best-effort focus via Hi0 app_window
            wname = str(params.get("window_name") or "").lower()
            win_resp = hub_call(hub_url, "app_window", {"action": "list"}, timeout=15.0)
            for w in (win_resp.get("data") or {}).get("windows") or []:
                title = str(w.get("title") or "").lower()
                app_id = str(w.get("appId") or w.get("app") or "").lower()
                if wname and (wname in title or ("visual studio code" in wname and "code" in app_id)):
                    hub_call(hub_url, "app_window", {"action": "focus", "windowId": str(w.get("id") or w.get("windowId"))})
                    break
            stage_log.append({"type": "activate_window", "window_name": wname})

        elif stype == "sleep":
            time.sleep(float(params.get("seconds", 1.0)))

    # Ensure primary staged window is maximized/visible and settled
    time.sleep(1.5)
    return stage_log


def run_wayland_postconfig(container_id: str, hub_url: str, task: dict[str, Any]) -> dict[str, Any]:
    """Pure Wayland replacement for OSWorld's X11 pyautogui postconfig (Ctrl+S or GIMP export)."""
    mode = task.get("postconfig_mode", "none")
    if mode == "none":
        return {"mode": "none", "skipped": True}

    if mode == "wayland_ctrl_s":
        # Focus the matching window and send Ctrl+s so unsaved editor changes flush to disk
        ev = task["evaluator"]
        target_hint = ""
        for pc in ev.get("postconfig", []):
            if pc.get("type") == "activate_window":
                target_hint = str((pc.get("parameters") or {}).get("window_name") or "").lower()
                break
        win_resp = hub_call(hub_url, "app_window", {"action": "list"}, timeout=15.0)
        windows = (win_resp.get("data") or {}).get("windows") or []
        focused_id = None
        for w in windows:
            title = str(w.get("title") or "").lower()
            app_id = str(w.get("appId") or w.get("app") or "").lower()
            if (target_hint and target_hint.split(" - ")[0] in title) or (
                "libreoffice" in target_hint and "soffice" in app_id or "libreoffice" in app_id
            ) or ("visual studio code" in target_hint and "code" in app_id):
                focused_id = str(w.get("id") or w.get("windowId"))
                break
        if focused_id:
            hub_call(hub_url, "app_window", {"action": "focus", "windowId": focused_id}, timeout=10.0)
            time.sleep(0.4)
            hub_call(hub_url, "ui_pointer", {"action": "key", "windowId": focused_id, "key": "Ctrl+s"}, timeout=10.0)
            time.sleep(1.5)
        return {"mode": mode, "focused_id": focused_id}

    if mode == "wayland_gimp_export":
        # Check if target file already exists (agent exported it itself); otherwise trigger Ctrl+Shift+E -> filename -> Enter -> Enter
        ev = task["evaluator"]
        res_path = map_user_path(str((ev.get("result") or {}).get("path") or ""))
        if res_path:
            chk = container_exec(container_id, ["test", "-s", res_path], timeout=10)
            if chk.returncode == 0:
                return {"mode": mode, "already_exported": True, "path": res_path}
        # GIMP's Export dialog highlights ONLY the base stem (keeping `.png` selected outside the highlight),
        # matching upstream OSWorld's `pyautogui.write("edited_darker")` without extension.
        export_stem = Path(res_path).stem if res_path else "exported"
        win_resp = hub_call(hub_url, "app_window", {"action": "list"}, timeout=15.0)
        gimp_win = None
        for w in (win_resp.get("data") or {}).get("windows") or []:
            if "gimp" in str(w.get("appId") or w.get("title") or "").lower():
                gimp_win = str(w.get("id") or w.get("windowId"))
                break
        if gimp_win:
            hub_call(hub_url, "app_window", {"action": "focus", "windowId": gimp_win}, timeout=10.0)
            time.sleep(0.5)
            hub_call(hub_url, "ui_pointer", {"action": "key", "windowId": gimp_win, "key": "Ctrl+Shift+e"}, timeout=10.0)
            time.sleep(1.5)
            hub_call(hub_url, "ui_type", {"text": export_stem, "pressEnter": True}, timeout=15.0)
            time.sleep(2.0)
            hub_call(hub_url, "ui_pointer", {"action": "key", "key": "Return"}, timeout=10.0)
            time.sleep(2.5)
        return {"mode": mode, "gimp_win": gimp_win, "export_name": export_stem}

    return {"mode": mode}


def snapshot_home_from_container(container_id: str, dest_home: Path) -> None:
    """Tar relevant `/home/guiuser` files out of container for deterministic local grading."""
    if dest_home.exists():
        shutil.rmtree(dest_home)
    dest_home.mkdir(parents=True, exist_ok=True)
    tar_script = (
        "cd /home/guiuser && tar -cf - "
        "--ignore-failed-read "
        "Desktop Documents Downloads .config/Code/User "
        "project project.code-workspace data1 data2 "
        "*.xlsx *.csv *.docx *.pptx *.png *.jpg *.xcf 2>/dev/null || true"
    )
    proc = container_exec(container_id, ["sh", "-c", tar_script], timeout=60)
    if proc.stdout:
        tar_path = dest_home / "_snapshot.tar"
        tar_path.write_bytes(proc.stdout)
        subprocess.run(["tar", "-xf", str(tar_path), "-C", str(dest_home)], check=False, capture_output=True)
        tar_path.unlink(missing_ok=True)


def capture_final_screenshot(hub_url: str, dest_png: Path) -> bool:
    resp = hub_call(hub_url, "ui_screenshot", {}, timeout=20.0)
    b64 = (resp.get("data") or {}).get("dataBase64")
    if resp.get("ok") and isinstance(b64, str):
        dest_png.write_bytes(base64.b64decode(b64))
        return True
    return False


def prepare_claude_mcp_config(*, case_dir: Path, hub_url: str, allow_shell: bool, user: str = "admin") -> tuple[Path, str]:
    mcp_cfg_path = (case_dir / "mcp_config.json").resolve()
    proxy_script = str((SCRIPT_DIR / "osworld_mcp_proxy.py").resolve())
    args = [proxy_script, "--hub-url", hub_url, "--user", user, "--log-dir", str(case_dir.resolve())]
    if allow_shell:
        args.append("--allow-shell")

    mcp_cfg_path.write_text(
        json.dumps({"mcpServers": {"hi0": {"command": sys.executable, "args": args}}}, indent=2) + "\n",
        encoding="utf-8",
    )
    system_prompt = (
        "You are operating an isolated Pure Wayland Linux desktop container (Hi0) strictly via the `hi0` MCP server.\n"
        "The user's home directory is `/home/user` (symlinked to `/home/guiuser`, Desktop is `/home/user/Desktop`).\n"
        "Required applications and files are already staged on the desktop or opened in GUI windows.\n"
        "Complete the user's request strictly using the `hi0` desktop GUI tools (`app_list`, `app_launch`, `app_window`, "
        "`ui_observe`, `ui_act`, `ui_pointer`, `ui_type`, `ui_screenshot`, `ui_wait`, `workspace_files`).\n"
        "Prefer semantic `ui_observe` + `ui_act` first, and use `ui_screenshot` + `ui_pointer` / `ui_type` whenever "
        "needed for visual verification, canvas drags, menus, or dialogs.\n"
        "Always save or export your work before finishing and verify the final result visually.\n"
    )
    return mcp_cfg_path, system_prompt


def run_single_task(
    *,
    task: dict[str, Any],
    run_dir: Path,
    container_id: str,
    hub_url: str,
    model: str,
    timeout_sec: int,
    allow_shell: bool,
    max_turns: int = 40,
) -> dict[str, Any]:
    sid = task["short_id"]
    case_dir = run_dir / sid
    case_dir.mkdir(parents=True, exist_ok=True)

    print(f"\n>>> [{sid}] ({task['domain']}) staging...", flush=True)
    t_start = time.monotonic()
    stage_log = stage_task(container_id, hub_url, task)
    capture_final_screenshot(hub_url, case_dir / "initial_screen.png")

    mcp_cfg_path, system_prompt = prepare_claude_mcp_config(
        case_dir=case_dir,
        hub_url=hub_url,
        allow_shell=allow_shell,
    )

    prompt = (
        f"Desktop Task:\n{task['instruction']}\n\n"
        "Start by inspecting open windows (`app_window` list) and observing/screenshotting the active app. "
        "Make sure to save or export the requested file cleanly before concluding."
    )

    cmd = [
        "claude",
        "-p",
        "--strict-mcp-config",
        "--mcp-config",
        str(mcp_cfg_path),
        "--tools",
        "",
        "--dangerously-skip-permissions",
        "--output-format",
        "stream-json",
        "--verbose",
        "--max-turns",
        str(max_turns),
        "--append-system-prompt",
        system_prompt,
    ]
    if model and model != "default":
        cmd.extend(["--model", model])
    cmd.append(prompt)

    agent_stdout_path = case_dir / "agent_stream.jsonl"
    agent_stderr_path = case_dir / "agent_stderr.log"
    t_agent = time.monotonic()
    timed_out = False
    agent_rc = -1
    try:
        with agent_stdout_path.open("w", encoding="utf-8") as out_fh, agent_stderr_path.open("w", encoding="utf-8") as err_fh:
            proc = subprocess.run(cmd, cwd=str(case_dir), stdout=out_fh, stderr=err_fh, timeout=timeout_sec, check=False)
            agent_rc = proc.returncode
    except subprocess.TimeoutExpired:
        timed_out = True
    agent_dur = round(time.monotonic() - t_agent, 1)

    post_info = run_wayland_postconfig(container_id, hub_url, task)
    capture_final_screenshot(hub_url, case_dir / "final_screen.png")

    home_snap = case_dir / "home_snapshot"
    snapshot_home_from_container(container_id, home_snap)

    # Grade deterministically via verifier.py
    grade_proc = subprocess.run(
        ["uv", "run", str(SCRIPT_DIR / "verifier.py"), "--task", sid, "--home-root", str(home_snap)],
        capture_output=True,
        text=True,
        timeout=90,
        check=False,
    )
    try:
        grade = json.loads(grade_proc.stdout)
    except Exception:
        grade = {"passed": False, "score": 0.0, "error": grade_proc.stderr[-500:] or grade_proc.stdout[-500:]}

    # Aggregate MCP metrics
    metrics_path = case_dir / "mcp_metrics.jsonl"
    calls: list[dict[str, Any]] = []
    if metrics_path.is_file():
        for line in metrics_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                try:
                    calls.append(json.loads(line))
                except Exception:
                    pass

    tool_counts: dict[str, int] = {}
    tier_counts: dict[str, int] = {}
    err_counts: dict[str, int] = {}
    for c in calls:
        tool_counts[c["tool"]] = tool_counts.get(c["tool"], 0) + 1
        tier_counts[c["tier"]] = tier_counts.get(c["tier"], 0) + 1
        if not c.get("ok"):
            ec = f"{c['tool']}:{c.get('error_code') or 'ERR'}"
            err_counts[ec] = err_counts.get(ec, 0) + 1

    result = {
        "short_id": sid,
        "domain": task["domain"],
        "osworld_id": task["osworld_id"],
        "passed": bool(grade.get("passed")),
        "score": float(grade.get("score", 0.0)),
        "steps": len(calls),
        "duration_sec": round(time.monotonic() - t_start, 1),
        "agent_duration_sec": agent_dur,
        "agent_rc": agent_rc,
        "timed_out": timed_out,
        "tool_counts": tool_counts,
        "tier_counts": tier_counts,
        "error_counts": err_counts,
        "stage_log": stage_log,
        "postconfig": post_info,
        "grade": grade,
    }
    (case_dir / "case_result.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    badge = "PASS" if result["passed"] else ("TIMEOUT" if timed_out else "FAIL")
    print(
        f"<<< [{sid}] {badge} (score={result['score']:.2f}, steps={result['steps']}, "
        f"dur={result['agent_duration_sec']}s, errs={err_counts})",
        flush=True,
    )
    return result


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    ap.add_argument("--container", default="hi0-osworld-bench")
    ap.add_argument("--hub-url", default="http://127.0.0.1:17791")
    ap.add_argument("--model", default="default")
    ap.add_argument("--timeout", type=int, default=240, help="Per-task agent timeout in seconds")
    ap.add_argument("--max-turns", type=int, default=40)
    ap.add_argument("--allow-shell", action="store_true")
    ap.add_argument("--tasks", nargs="*", help="Subset of short_ids to run (default: all 16)")
    ap.add_argument("--run-name", default="", help="Name for results subdirectory")
    args = ap.parse_args()

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    tasks = manifest["tasks"]
    if args.tasks:
        wanted = set(args.tasks)
        tasks = [t for t in tasks if t["short_id"] in wanted or t["osworld_id"] in wanted]
        if not tasks:
            raise SystemExit(f"No matching tasks for {args.tasks}")

    stamp = args.run_name or datetime.now(timezone.utc).strftime("run_%Y%m%d_%H%M%S")
    run_dir = DEFAULT_RESULTS_ROOT / stamp
    run_dir.mkdir(parents=True, exist_ok=True)

    results: list[dict[str, Any]] = []
    for task in tasks:
        res = run_single_task(
            task=task,
            run_dir=run_dir,
            container_id=args.container,
            hub_url=args.hub_url,
            model=args.model,
            timeout_sec=args.timeout,
            allow_shell=args.allow_shell,
            max_turns=args.max_turns,
        )
        results.append(res)
        # Write running summary after every task
        passed = sum(1 for r in results if r["passed"])
        avg_steps = round(sum(r["steps"] for r in results) / len(results), 1)
        summary = {
            "run_name": stamp,
            "model": args.model,
            "completed": len(results),
            "total": len(tasks),
            "passed": passed,
            "pass_rate": round(passed / len(results), 4),
            "avg_steps": avg_steps,
            "cases": results,
        }
        (run_dir / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    passed = sum(1 for r in results if r["passed"])
    print(f"\n=== RUN COMPLETE: {passed}/{len(results)} passed ({100.0*passed/len(results):.1f}%) -> {run_dir} ===")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
