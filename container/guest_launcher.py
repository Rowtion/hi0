#!/usr/bin/env python3
"""Minimal guest app launcher, private CDP pipe bridge & on-demand installer for Hi0 App Runtime."""

import base64
try:
    import fcntl
except ImportError:  # Windows host running cross-platform unit tests
    fcntl = None  # type: ignore[assignment]
import hashlib
import html
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.metadata
import json
import math
import os
import posixpath
import re
import shlex
import shutil
import socket
import struct
import subprocess
import sys
import tarfile
import threading
import time
import urllib.parse
import urllib.request

RUNTIME_DIR = "/run/hi0-gui"
WAYLAND_SOCKET = os.path.join(RUNTIME_DIR, "wayland-0")
WAYLAND_LODPI_DISPLAY = "wayland-0-lodpi"
WAYLAND_LODPI_SOCKET = os.path.join(RUNTIME_DIR, WAYLAND_LODPI_DISPLAY)
GPU_STATUS_PATH = os.path.join(RUNTIME_DIR, "gpu.json")
CHROMIUM_GPU_FALLBACK = False
CHROMIUM_GPU_FALLBACK_REASON: str | None = None
PROFILE_DIR = "/var/lib/hi0-browser-profile"
CHROMIUM_CACHE_DIR = "/dev/shm/hi0-chromium-cache"
CHROMIUM_DIRECT_BIN = "/usr/lib/chromium/chromium"
WORKSPACE_DIR = "/workspace"
INPUT_DIR = os.path.join(WORKSPACE_DIR, "input")
DOWNLOADS_DIR = os.path.join(WORKSPACE_DIR, "downloads")
OUT_DIR = os.path.join(WORKSPACE_DIR, "out")
LOG_DIR = "/tmp"

DEFAULT_CATALOG_PATH = "/usr/local/lib/hi0/app-catalog.json"
LOCAL_CATALOG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app-catalog.json")
DEFAULT_CANVAS_PATH = "/usr/local/lib/hi0/canvas.html"
LOCAL_CANVAS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "canvas.html")
LEGACY_DRAW_GUESS_PATH = "/usr/local/lib/hi0/draw_guess.html"
DEFAULT_THEMES_DIR = "/usr/local/lib/hi0/themes"
LOCAL_THEMES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "configs")
CANVAS_ICON_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="canvasWave" x1="8" y1="50" x2="56" y2="38" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#14B8A6"/>
      <stop offset="52%" stop-color="#3B82F6"/>
      <stop offset="100%" stop-color="#8B5CF6"/>
    </linearGradient>
    <linearGradient id="canvasBrush" x1="20" y1="45" x2="54" y2="11" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#F97316"/>
      <stop offset="100%" stop-color="#FB923C"/>
    </linearGradient>
  </defs>
  <path d="M 8,50.5 C 15.5,43 24.5,43 32,49.5 C 39.5,56 48.5,54.5 56,47" stroke="url(#canvasWave)" stroke-width="6.2" stroke-linecap="round"/>
  <circle cx="15.5" cy="18.5" r="6" fill="#FBBF24"/>
  <circle cx="29" cy="13" r="4.2" fill="#F43F5E"/>
  <path d="M 23.5,38 L 44.5,17 C 46.8,14.7 50.5,14.7 52.8,17 C 55.1,19.3 55.1,23 52.8,25.3 L 31.8,46.3 L 20,49.8 L 23.5,38 Z" fill="url(#canvasBrush)"/>
  <path d="M 38.5,23 L 46.8,31.3" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2.8" stroke-linecap="round"/>
  <path d="M 23.5,38 L 31.8,46.3 L 20,49.8 Z" fill="#1F2430"/>
</svg>"""


def _resolve_canvas_html_path() -> str | None:
    for candidate in (DEFAULT_CANVAS_PATH, LOCAL_CANVAS_PATH, LEGACY_DRAW_GUESS_PATH):
        if os.path.isfile(candidate):
            return candidate
    return None
FIREWALL_STATUS_PATH = "/run/hi0-firewall.json"
DESKTOP_APP_DIRS = [
    "/usr/share/applications",
    "/home/guiuser/.local/share/applications",
    "/opt/hi0-apps/user/applications",
]
USER_APPS_DIR = "/opt/hi0-apps/user"
ALLOWED_DIRECT_LAUNCH_ROOTS = (WORKSPACE_DIR, USER_APPS_DIR)
ALLOWED_LOCAL_DEB_ROOTS = (WORKSPACE_DIR, "/opt/hi0-apps", "/home/guiuser", "/tmp")
ELECTRON_MARKERS = ("resources.pak", "chrome-sandbox", "libffmpeg.so", "snapshot_blob.bin")

PKG_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9+.-]{1,63}$")
DESKTOP_FIELD_CODE_RE = re.compile(r"^%[fFuUdDnNickvm]$")
GENERIC_DESKTOP_CATEGORIES = {
    "application",
    "gtk",
    "qt",
    "gnome",
    "kde",
    "xfce",
    "lxde",
    "lxqt",
    "x-xfce",
    "x-gnome",
    "core",
}


def apps_manifest_path() -> str:
    return os.path.join(WORKSPACE_DIR, ".hi0", "apps.json")


def ensure_workspace_subdirs() -> None:
    """Create standard workspace subdirectories without altering existing host file permissions."""
    for path in (
        os.path.join(WORKSPACE_DIR, "input"),
        os.path.join(WORKSPACE_DIR, "downloads"),
        os.path.join(WORKSPACE_DIR, "out"),
    ):
        try:
            os.makedirs(path, exist_ok=True)
        except OSError:
            pass


def read_gpu_status() -> dict:
    """Read WSL2 /dev/dxg DirectX 12 vGPU probe status with runtime env & fallback awareness."""
    mode = (os.environ.get("HI0_GPU", "") or "").strip().lower()
    raw: dict = {}
    gpu_path = GPU_STATUS_PATH
    if os.path.isfile(gpu_path):
        try:
            with open(gpu_path, "r", encoding="utf-8") as f:
                loaded = json.load(f)
            if isinstance(loaded, dict):
                raw = loaded
        except Exception:
            raw = {}

    effective_mode = mode or str(raw.get("mode") or "auto").strip().lower()
    available = bool(raw.get("available", False))
    backend = str(raw.get("backend") or "software")
    active = bool(raw.get("active", False))
    reason = raw.get("reason")

    if effective_mode in ("software", "off", "0", "false"):
        active = False
        backend = "software"
        reason = f"disabled by HI0_GPU={effective_mode}"
    elif not available:
        active = False
        backend = "software"

    chromium_env = (os.environ.get("HI0_CHROMIUM_GPU", "1") or "1").strip().lower()
    chromium_gpu = bool(
        active
        and backend == "d3d12"
        and not CHROMIUM_GPU_FALLBACK
        and chromium_env not in ("0", "false", "off")
    )

    out: dict = {
        "mode": effective_mode,
        "available": available,
        "active": active,
        "backend": backend,
        "device": raw.get("device"),
        "wslLibDir": raw.get("wslLibDir"),
        "cudaAvailable": bool(raw.get("cudaAvailable", False)),
        "adapter": raw.get("adapter"),
        "chromiumGpu": chromium_gpu,
        "fallbackActive": bool(CHROMIUM_GPU_FALLBACK),
    }
    if CHROMIUM_GPU_FALLBACK_REASON:
        out["fallbackReason"] = CHROMIUM_GPU_FALLBACK_REASON
    if reason:
        out["reason"] = str(reason)
    return out


def _apply_gpu_env(env: dict[str, str], gpu: dict | None = None) -> dict[str, str]:
    """Upgrade OpenGL/EGL apps to Mesa D3D12 when WSL2 /dev/dxg is active; preserve software fallback otherwise."""
    info = gpu if gpu is not None else read_gpu_status()
    if info.get("active") and info.get("backend") == "d3d12":
        env.pop("LIBGL_ALWAYS_SOFTWARE", None)
        env["GALLIUM_DRIVER"] = "d3d12"
        wsl_lib = str(info.get("wslLibDir") or "/usr/lib/wsl/lib").strip()
        if wsl_lib:
            cur_ld = env.get("LD_LIBRARY_PATH", "")
            ld_parts = [p for p in cur_ld.split(":") if p]
            if wsl_lib not in ld_parts:
                env["LD_LIBRARY_PATH"] = f"{wsl_lib}:{cur_ld}" if cur_ld else wsl_lib
            cur_path = env.get("PATH", "")
            path_parts = [p for p in cur_path.split(":") if p]
            if wsl_lib not in path_parts:
                env["PATH"] = f"{cur_path}:{wsl_lib}" if cur_path else wsl_lib
    return env


def _gui_env(wayland_display: str = "wayland-0") -> dict[str, str]:
    """Build consistent Wayland, XDG theme, locale, and AT-SPI2 environment for GUI apps."""
    env = os.environ.copy()
    user_paths = "/opt/hi0-apps/user/bin:/opt/hi0-apps/user/py-tools/bin:/opt/hi0-apps/user/npm-global/bin:/opt/hi0-apps/user/bun/bin:/home/guiuser/.local/bin:/usr/games"
    base_path = env.get("PATH", "/usr/local/bin:/usr/bin:/bin")
    env.update(
        {
            "HOME": "/home/guiuser",
            "PATH": f"{user_paths}:{base_path}" if "/opt/hi0-apps/user/bin" not in base_path else base_path,
            "PYTHONUSERBASE": "/opt/hi0-apps/user/py-tools",
            "NPM_CONFIG_PREFIX": "/opt/hi0-apps/user/npm-global",
            "UV_TOOL_DIR": "/opt/hi0-apps/user/uv/tools",
            "UV_TOOL_BIN_DIR": "/opt/hi0-apps/user/bin",
            "XDG_CONFIG_HOME": "/home/guiuser/.config",
            "XDG_RUNTIME_DIR": RUNTIME_DIR,
            "XDG_SESSION_TYPE": "wayland",
            "XDG_CURRENT_DESKTOP": "GNOME",
            "XDG_SESSION_DESKTOP": "gnome",
            "DESKTOP_SESSION": "gnome",
            "WAYLAND_DISPLAY": wayland_display,
            "LANG": "C.UTF-8",
            "LC_ALL": "C.UTF-8",
            "GTK_A11Y": "atspi",
            "GTK_MODULES": "gail:atk-bridge",
            "NO_AT_BRIDGE": "0",
            "QT_ACCESSIBILITY": "1",
            "QT_LINUX_ACCESSIBILITY_ALWAYS_ON": "1",
            "ACCESSIBILITY_ENABLED": "1",
            "MOZ_ENABLE_WAYLAND": "1",
            "GDK_BACKEND": "wayland",
            "GSK_RENDERER": "cairo",
            "GTK_THEME": "Adwaita:light" if CURRENT_THEME == "light" else "Adwaita:dark",
            "ADW_DISABLE_PORTAL": "1",
            "ELECTRON_OZONE_PLATFORM_HINT": "auto",
            "APPIMAGE_EXTRACT_AND_RUN": "1",
            "QT_QPA_PLATFORM": "wayland",
            "SDL_VIDEODRIVER": "wayland",
        }
    )
    cap_env = _active_capability_gui_env()
    if cap_env:
        env.update(cap_env)
    return _apply_gpu_env(env)


DEFAULT_CAPABILITY_REGISTRY_PATH = "/usr/local/lib/hi0/capability-packs.json"
LOCAL_CAPABILITY_REGISTRY_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "capability-packs.json"
)
CAPABILITY_STATE_PATH = "/opt/hi0-apps/capabilities.json"
CAPABILITY_PACK_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,47}$")


def _resolve_capability_registry_path() -> str | None:
    for candidate in (
        os.environ.get("HI0_CAPABILITY_REGISTRY", "").strip(),
        DEFAULT_CAPABILITY_REGISTRY_PATH,
        LOCAL_CAPABILITY_REGISTRY_PATH,
    ):
        if candidate and os.path.isfile(candidate):
            return candidate
    return None


def load_capability_registry() -> list[dict]:
    path = _resolve_capability_registry_path()
    if not path:
        return []
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return [p for p in (data.get("packs") or []) if isinstance(p, dict) and p.get("id")]
    except Exception:
        return []


def load_capability_state() -> list[str]:
    state_path = os.environ.get("HI0_CAPABILITY_STATE", CAPABILITY_STATE_PATH)
    if not os.path.isfile(state_path):
        return []
    try:
        with open(state_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return [
            str(x).strip()
            for x in (data.get("enabled") or [])
            if isinstance(x, str) and CAPABILITY_PACK_ID_RE.match(x.strip())
        ]
    except Exception:
        return []


def _is_capability_pack_installed(pack: dict) -> bool:
    detect_files = [str(p) for p in (pack.get("detectFiles") or []) if str(p).strip()]
    if detect_files:
        return any(os.path.exists(p) for p in detect_files)
    detect_pkgs = [str(p).strip() for p in (pack.get("detectPackages") or pack.get("aptPackages") or []) if str(p).strip()]
    if not detect_pkgs:
        return False
    return all(_is_dpkg_installed(p) for p in detect_pkgs)


def _active_capability_gui_env() -> dict[str, str]:
    enabled = set(load_capability_state())
    if not enabled:
        return {}
    merged: dict[str, str] = {}
    for pack in load_capability_registry():
        pid = str(pack.get("id") or "")
        if pid not in enabled:
            continue
        gui_env = pack.get("guiEnv")
        if isinstance(gui_env, dict):
            for k, v in gui_env.items():
                if isinstance(k, str) and isinstance(v, str) and k:
                    merged[k] = v
    return merged


def inspect_capabilities() -> dict:
    enabled_set = set(load_capability_state())
    packs_out: list[dict] = []
    for pack in load_capability_registry():
        pid = str(pack.get("id") or "")
        files_present = _is_capability_pack_installed(pack)
        # Packs that toggle system dpkg excludes (e.g. graphics-3d) stay safely on disk
        # on uninstall to avoid disturbing running apps; treat them as active only while enabled.
        has_excludes = bool(pack.get("removeDpkgExcludes"))
        installed = (pid in enabled_set and files_present) if has_excludes else files_present
        enabled = pid in enabled_set or installed
        packs_out.append(
            {
                "id": pid,
                "installed": installed,
                "enabled": enabled,
                "verified": installed,
            }
        )
    return {
        "ok": True,
        "packs": packs_out,
        "enabledIds": [p["id"] for p in packs_out if p["installed"]],
    }


def run_capability_action(action: str, pack_id: str) -> dict:
    if action not in ("install", "uninstall"):
        return {"ok": False, "error": f"Unsupported capability action: {action}"}
    clean_id = (pack_id or "").strip()
    if not CAPABILITY_PACK_ID_RE.match(clean_id):
        return {"ok": False, "error": f"Invalid capability pack id: {clean_id}"}
    known = {str(p.get("id") or "") for p in load_capability_registry()}
    if clean_id not in known:
        return {"ok": False, "error": f"Unknown capability pack: {clean_id}"}
    helper = "/usr/local/sbin/hi0-capability"
    if not os.path.isfile(helper):
        return {"ok": False, "error": "Capability helper /usr/local/sbin/hi0-capability is unavailable"}
    cmd = ["sudo", "-n", helper, action, clean_id] if os.geteuid() != 0 else [helper, action, clean_id]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=360)
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": f"Capability {action} timed out for {clean_id}"}
    except Exception as err:
        return {"ok": False, "error": str(err)}
    if res.returncode != 0:
        detail = (res.stderr or res.stdout or "").strip()[-800:]
        return {"ok": False, "error": detail or f"hi0-capability {action} exited with code {res.returncode}"}
    try:
        parsed = json.loads((res.stdout or "").strip().splitlines()[-1])
        if isinstance(parsed, dict) and parsed.get("ok") is False:
            return parsed
    except Exception:
        pass
    return {"ok": True, "id": clean_id}


def install_capabilities(ids: list[str]) -> dict:
    clean_ids: list[str] = []
    seen: set[str] = set()
    for raw in ids:
        cid = str(raw or "").strip()
        if cid and cid not in seen:
            seen.add(cid)
            clean_ids.append(cid)
    if not clean_ids:
        return {"ok": False, "error": "Missing capability pack id(s)"}
    installed_now: list[str] = []
    for cid in clean_ids:
        r = run_capability_action("install", cid)
        if not r.get("ok"):
            return {
                **inspect_capabilities(),
                "ok": False,
                "error": r.get("error") or f"Failed to install {cid}",
                "failedId": cid,
                "installed": installed_now,
            }
        installed_now.append(cid)
    return {
        **inspect_capabilities(),
        "ok": True,
        "installed": installed_now,
    }


def uninstall_capability(pack_id: str) -> dict:
    r = run_capability_action("uninstall", pack_id)
    if not r.get("ok"):
        return {
            **inspect_capabilities(),
            "ok": False,
            "error": r.get("error") or f"Failed to uninstall {pack_id}",
        }
    return {
        **inspect_capabilities(),
        "ok": True,
        "removed": pack_id,
    }


def _resolve_catalog_path() -> str | None:
    candidates = [
        os.environ.get("HI0_APP_CATALOG_PATH", "").strip(),
        DEFAULT_CATALOG_PATH,
        LOCAL_CATALOG_PATH,
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    return None


def load_app_catalog() -> dict[str, list[dict]]:
    """Load curated app catalog with local fallback for unit tests."""
    empty: dict[str, list[dict]] = {
        "builtins": [],
        "catalog": [],
        "cli": [],
    }
    path = _resolve_catalog_path()
    if not path:
        return empty
    try:
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
    except Exception:
        return empty
    if not isinstance(raw, dict):
        return empty
    out = dict(empty)
    for key in empty:
        val = raw.get(key)
        if isinstance(val, list):
            out[key] = [dict(item) for item in val if isinstance(item, dict) and item.get("id")]
    return out


def _build_legacy_catalog_map(catalog: dict[str, list[dict]]) -> dict[str, dict]:
    mapping: dict[str, dict] = {}
    for entry in catalog.get("builtins", []):
        mapping[str(entry["id"])] = {**entry, "preinstalled": True}
    for entry in catalog.get("catalog", []):
        mapping[str(entry["id"])] = {**entry, "preinstalled": False}
    for entry in catalog.get("cli", []):
        mapping[str(entry["id"])] = {**entry, "preinstalled": False}
    return mapping


APP_CATALOG = _build_legacy_catalog_map(load_app_catalog())

INSTALL_LOCK = threading.Lock()
MANIFEST_LOCK = threading.Lock()
PROC_LOCK = threading.Lock()
BROWSER_TABS_LOCK = threading.Lock()
CHROMIUM_LAUNCH_LOCK = threading.Lock()
PROCESSES: dict[str, subprocess.Popen] = {}
RETIRED_PROCS: list[subprocess.Popen] = []
BROWSER_TABS: list[dict] = []
BROWSER_TAB_SEQ = 0
BROWSER_ACTIVE_TAB_ID: str | None = None
LAUNCHER_PORT = int(os.environ.get("HI0_GUEST_LAUNCHER_PORT", "48081"))
BROWSER_TAB_PREFIX_URL = f"http://127.0.0.1:{LAUNCHER_PORT}/browser/t/"


def _parse_proc_stat_state(stat_text: str) -> str | None:
    rparen = stat_text.rfind(")")
    if rparen == -1:
        return None
    rest = stat_text[rparen + 2 :].split()
    return rest[0] if rest else None


def _is_pid_alive_non_zombie(pid: int) -> bool:
    """Return True only if pid exists and is NOT a Linux zombie (Z) or dead (X) process."""
    if pid <= 0:
        return False
    if os.path.exists("/proc"):
        stat_path = f"/proc/{pid}/stat"
        try:
            with open(stat_path, "r", encoding="utf-8", errors="ignore") as f:
                state_char = _parse_proc_stat_state(f.read())
            if not state_char:
                return False
            return state_char not in ("Z", "X", "x")
        except OSError:
            return False
    # Non-Linux host unit test fallback
    return True


def load_apps_manifest() -> dict:
    """Load /workspace/.hi0/apps.json safely, returning normalized structure."""
    path = apps_manifest_path()
    default = {"installedPackages": [], "installedDebs": []}
    if not os.path.isfile(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
    except Exception:
        return default
    if not isinstance(raw, dict):
        return default
    installed_pkgs: list[str] = []
    seen_pkgs: set[str] = set()
    for pkg in raw.get("installedPackages") or []:
        if isinstance(pkg, str):
            clean = pkg.strip()
            if PKG_NAME_RE.match(clean) and clean not in seen_pkgs:
                seen_pkgs.add(clean)
                installed_pkgs.append(clean)
    installed_debs: list[str] = []
    seen_debs: set[str] = set()
    for deb in raw.get("installedDebs") or []:
        if isinstance(deb, str):
            clean = deb.strip()
            if clean.endswith(".deb") and "/" not in clean and clean not in seen_debs:
                seen_debs.add(clean)
                installed_debs.append(clean)
    return {
        "installedPackages": installed_pkgs,
        "installedDebs": installed_debs,
    }


def save_apps_manifest(manifest: dict) -> None:
    """Persist /workspace/.hi0/apps.json atomically without altering host permissions destructively."""
    path = apps_manifest_path()
    hi0_dir = os.path.dirname(path)
    with MANIFEST_LOCK:
        os.makedirs(hi0_dir, exist_ok=True)
        payload = {
            "installedPackages": list(manifest.get("installedPackages") or []),
            "installedDebs": list(manifest.get("installedDebs") or []),
        }
        tmp = f"{path}.tmp.{os.getpid()}.{threading.get_ident()}"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)
            f.write("\n")
        os.replace(tmp, path)


def read_firewall_status() -> dict:
    """Read /run/hi0-firewall.json written by hi0-firewall.sh or live egress policy applier."""
    if not os.path.isfile(FIREWALL_STATUS_PATH):
        return {"firewallActive": False, "egressMode": "all", "allowedDomains": [], "blockedCidrs": []}
    try:
        with open(FIREWALL_STATUS_PATH, "r", encoding="utf-8") as f:
            raw = json.load(f)
        if not isinstance(raw, dict):
            return {"firewallActive": False, "egressMode": "all", "allowedDomains": [], "blockedCidrs": []}
        cidrs = [str(c) for c in (raw.get("blockedCidrs") or []) if isinstance(c, str) and c]
        mode = str(raw.get("egressMode") or "all").strip().lower()
        if mode not in ("all", "allowlist", "none"):
            mode = "all"
        allowed = [str(d) for d in (raw.get("allowedDomains") or []) if isinstance(d, str) and d]
        out: dict = {
            "firewallActive": bool(raw.get("firewallActive")),
            "egressMode": mode,
            "allowedDomains": allowed,
            "blockedCidrs": cidrs,
        }
        if isinstance(raw.get("resolvedIpCount"), int):
            out["resolvedIpCount"] = raw["resolvedIpCount"]
        if isinstance(raw.get("error"), str) and raw["error"]:
            out["firewallError"] = raw["error"]
        return out
    except Exception as err:
        return {"firewallActive": False, "egressMode": "all", "allowedDomains": [], "blockedCidrs": [], "firewallError": str(err)}


def _is_truthy(val: str | None) -> bool:
    return (val or "").strip().lower() in ("true", "1", "yes")


def _clean_exec_command(exec_raw: str) -> list[str]:
    text = exec_raw.replace("%%", "\x00PCT\x00")
    try:
        tokens = shlex.split(text)
    except ValueError:
        tokens = text.split()
    cleaned: list[str] = []
    for tok in tokens:
        if DESKTOP_FIELD_CODE_RE.match(tok):
            continue
        cleaned.append(tok.replace("\x00PCT\x00", "%"))
    return cleaned


def _is_binary_available(bin_name: str) -> bool:
    if not bin_name:
        return False
    if os.path.isabs(bin_name):
        return os.path.isfile(bin_name) and os.access(bin_name, os.X_OK)
    search_path = (
        f"{USER_APPS_DIR}/bin:{USER_APPS_DIR}/npm-global/bin:{USER_APPS_DIR}/bun/bin:"
        f"/home/guiuser/.local/bin:{os.environ.get('PATH', '/usr/local/bin:/usr/bin:/bin')}"
    )
    return shutil.which(bin_name, path=search_path) is not None


DESKTOP_CATEGORY_TO_UNIFIED: dict[str, str] = {
    # 创作 (create): design, graphics, photography, audio & video
    "create": "create",
    "creative": "create",
    "design": "create",
    "graphics": "create",
    "2dgraphics": "create",
    "3dgraphics": "create",
    "rastergraphics": "create",
    "vectorgraphics": "create",
    "photography": "create",
    "art": "create",
    "audiovideo": "create",
    "audio": "create",
    "video": "create",
    "media": "create",
    "music": "create",
    "player": "create",
    "recorder": "create",
    "audiovideoediting": "create",
    # 工作 (work): office, docs, notes, communication, education
    "work": "work",
    "productivity": "work",
    "office": "work",
    "wordprocessor": "work",
    "spreadsheet": "work",
    "presentation": "work",
    "docs": "work",
    "editor": "work",
    "texteditor": "work",
    "calendar": "work",
    "projectmanagement": "work",
    "email": "work",
    "chat": "work",
    "instantmessaging": "work",
    "education": "work",
    "finance": "work",
    # 游戏 (game)
    "game": "game",
    "games": "game",
    "arcadegame": "game",
    "boardgame": "game",
    "cardgame": "game",
    "logicgame": "game",
    "simulation": "game",
    "strategygame": "game",
    "roleplaying": "game",
    "actiongame": "game",
    "adventuregame": "game",
    # 开发 (dev): code, IDE, science, math, terminal
    "dev": "dev",
    "developer": "dev",
    "development": "dev",
    "ide": "dev",
    "science": "dev",
    "math": "dev",
    "engineering": "dev",
    "debugger": "dev",
    "revisioncontrol": "dev",
    "webdevelopment": "dev",
    "terminal": "dev",
    "terminalemulator": "dev",
    # 工具 (utility): browser, files, system, utilities, network
    "utility": "utility",
    "utilities": "utility",
    "system": "utility",
    "settings": "utility",
    "filemanager": "utility",
    "files": "utility",
    "network": "utility",
    "webbrowser": "utility",
    "browser": "utility",
    "calculator": "utility",
    "archiving": "utility",
    "security": "utility",
    "monitor": "utility",
}


def _pick_desktop_category(raw: str | None) -> str:
    if not raw:
        return "other"
    for part in raw.split(";"):
        clean = part.strip().lower()
        if not clean or clean in GENERIC_DESKTOP_CATEGORIES:
            continue
        mapped = DESKTOP_CATEGORY_TO_UNIFIED.get(clean)
        if mapped:
            return mapped
    return "other"


def parse_desktop_file(path: str) -> dict | None:
    """Parse a FreeDesktop .desktop file's [Desktop Entry] section, filtering hidden/terminal entries."""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            lines = f.readlines()
    except OSError:
        return None

    in_entry = False
    fields: dict[str, str] = {}
    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            section = line[1:-1].strip()
            if section == "Desktop Entry":
                in_entry = True
                continue
            if in_entry:
                break
            continue
        if not in_entry or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        if "[" in key:
            # Keep base key unless base key isn't set yet
            continue
        fields[key] = val.strip()

    if not fields:
        return None
    entry_type = fields.get("Type", "Application")
    if entry_type != "Application":
        return None
    if _is_truthy(fields.get("NoDisplay")) or _is_truthy(fields.get("Hidden")) or _is_truthy(fields.get("Terminal")):
        return None

    try_exec = fields.get("TryExec")
    if try_exec and not _is_binary_available(try_exec):
        return None

    cmd = _clean_exec_command(fields.get("Exec", ""))
    if not cmd:
        return None

    bin_name = cmd[0]
    if bin_name == "env":
        for tok in cmd[1:]:
            if "=" not in tok and not tok.startswith("-"):
                bin_name = tok
                break
    if not _is_binary_available(bin_name):
        return None

    stem = os.path.splitext(os.path.basename(path))[0]
    slug = re.sub(r"[^a-z0-9-]+", "-", stem.lower()).strip("-")
    if not slug:
        slug = f"desktop-{hashlib.sha1(path.encode('utf-8')).hexdigest()[:8]}"

    title = fields.get("Name") or fields.get("GenericName") or stem
    description = fields.get("Comment") or fields.get("GenericName") or ""
    cwd = fields.get("Path") or None
    return {
        "id": slug,
        "title": title,
        "kind": "desktop",
        "bin": os.path.basename(bin_name),
        "execCmd": cmd,
        "category": _pick_desktop_category(fields.get("Categories")),
        "description": description,
        "installed": True,
        "preinstalled": False,
        "pinnedInDock": False,
        "desktopPath": path,
        "cwd": cwd if (cwd and os.path.isdir(cwd)) else None,
    }


def discover_desktop_apps(
    exclude_ids: set[str] | None = None,
    exclude_bins: set[str] | None = None,
) -> list[dict]:
    """Scan DESKTOP_APP_DIRS for GUI .desktop apps, deduplicating against catalog/builtins."""
    seen_ids = set(exclude_ids or ()) | {
        "footclient",
        "foot-server",
        "org-gnome-fileroller",
        "file-roller",
        "hi0-app-installer",
        "qt5ct",
        "qt6ct",
        "libreoffice-startcenter",
        "libreoffice-draw",
        "libreoffice-math",
        "libreoffice-base",
        "libreoffice-xsltfilter",
        "texdoctk",
        "xdvi",
        "xdvik",
        "xfig",
        "python3-13",
        "python3.13",
        "org-gnome-papers-previewer",
    }
    seen_bins = set(exclude_bins or ()) | {
        "footclient",
        "file-roller",
        "qt5ct",
        "qt6ct",
        "texdoctk",
        "xdvi",
        "xdvik",
        "xfig",
        "papers-previewer",
    }
    discovered: dict[str, dict] = {}
    for directory in DESKTOP_APP_DIRS:
        if not os.path.isdir(directory):
            continue
        try:
            names = sorted(os.listdir(directory))
        except OSError:
            continue
        for fname in names:
            if not fname.endswith(".desktop"):
                continue
            fpath = os.path.join(directory, fname)
            if not os.path.isfile(fpath):
                continue
            entry = parse_desktop_file(fpath)
            if not entry:
                continue
            app_id = entry["id"]
            app_bin = entry["bin"]
            if app_id in seen_ids or app_bin in seen_bins:
                continue
            discovered[app_id] = entry
    return list(discovered.values())


def _is_under_roots(path: str, roots: tuple[str, ...]) -> bool:
    real = os.path.realpath(path)
    for root in roots:
        real_root = os.path.realpath(root)
        if real == real_root or real.startswith(real_root + os.sep):
            return True
    return False


def _reject_self_console_loopback(url: str) -> None:
    """Block navigating Chromium inside Hi0 to Hi0's own web console (prevents infinite mirror)."""
    hub_port_raw = (os.environ.get("HI0_HUB_PORT") or "").strip()
    if not hub_port_raw:
        return
    try:
        hub_port = int(hub_port_raw)
    except ValueError:
        return
    parsed = urllib.parse.urlparse((url or "").strip())
    if parsed.scheme.lower() not in ("http", "https"):
        return
    host = (parsed.hostname or "").lower()
    if host not in ("127.0.0.1", "localhost", "0.0.0.0", "::1"):
        return
    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    path = parsed.path or "/"
    if port == hub_port and not path.startswith(("/api/", "/sdk/")):
        raise ValueError(
            f"Port {hub_port} is reserved by Hi0's own desktop console (opening it in Chromium causes an infinite mirror). "
            "Open file:///workspace/... directly or bind your preview server to a free port such as 4173 or 5173."
        )


def validate_browser_url(url: str) -> str:
    """Validate that a URL opened in Chromium uses http://, https://, or a safe file:///workspace/... path."""
    clean = (url or "").strip()
    if not clean or any(ch in clean for ch in ("\r", "\n", "\x00")):
        raise ValueError("Invalid URL")
    parsed = urllib.parse.urlparse(clean)
    scheme = parsed.scheme.lower()
    if scheme in ("http", "https") and parsed.netloc:
        _reject_self_console_loopback(clean)
        return clean
    if scheme == "file":
        decoded = urllib.parse.unquote(parsed.path)
        norm = os.path.normpath(decoded)
        if norm == WORKSPACE_DIR or norm.startswith(WORKSPACE_DIR + "/"):
            return f"file://{urllib.parse.quote(norm, safe='/')}"
        raise ValueError("file:// URL must reside inside /workspace")
    raise ValueError("URL must start with http://, https://, or file:///workspace/...")


def _resolve_all_apps() -> tuple[list[dict], dict[str, dict]]:
    """Combine catalog, .desktop apps, and custom installed packages."""
    catalog = load_app_catalog()
    manifest = load_apps_manifest()
    items: list[dict] = []
    by_id: dict[str, dict] = {}
    exclude_ids: set[str] = set()
    exclude_bins: set[str] = set()

    for entry in catalog["builtins"]:
        app_id = str(entry["id"])
        rec = {
            **entry,
            "kind": "builtin",
            "preinstalled": True,
            "pinnedInDock": bool(entry.get("pinnedInDock", True)),
        }
        items.append(rec)
        by_id[app_id] = rec
        exclude_ids.add(app_id)
        if rec.get("bin"):
            exclude_bins.add(str(rec["bin"]))

    def _register_excludes(rec: dict) -> None:
        rid = str(rec.get("id") or "").strip()
        if rid:
            exclude_ids.add(rid)
            exclude_ids.add(re.sub(r"[^a-z0-9-]+", "-", rid.lower()).strip("-"))
        pkg_name = str(rec.get("pkg") or "").strip()
        if pkg_name:
            exclude_ids.add(re.sub(r"[^a-z0-9-]+", "-", pkg_name.lower()).strip("-"))
        for wm in rec.get("wmAppIds") or []:
            wm_slug = re.sub(r"[^a-z0-9-]+", "-", str(wm).lower()).strip("-")
            if wm_slug:
                exclude_ids.add(wm_slug)
        if rec.get("bin"):
            exclude_bins.add(os.path.basename(str(rec["bin"])))
        if rec.get("exec"):
            exclude_bins.add(os.path.basename(str(rec["exec"])))

    for entry in catalog["catalog"]:
        app_id = str(entry["id"])
        rec = {
            **entry,
            "installKind": str(entry.get("kind") or "apt"),
            "kind": "catalog",
            "preinstalled": False,
            "pinnedInDock": bool(entry.get("pinnedInDock", False)),
        }
        items.append(rec)
        by_id[app_id] = rec
        _register_excludes(rec)

    for entry in catalog["cli"]:
        app_id = str(entry["id"])
        rec = {
            **entry,
            "kind": "cli",
            "preinstalled": False,
            "pinnedInDock": False,
        }
        items.append(rec)
        by_id[app_id] = rec
        exclude_ids.add(app_id)
        if rec.get("bin"):
            exclude_bins.add(str(rec["bin"]))

    for desktop_app in discover_desktop_apps(exclude_ids=exclude_ids, exclude_bins=exclude_bins):
        app_id = desktop_app["id"]
        if app_id in by_id:
            continue
        items.append(desktop_app)
        by_id[app_id] = desktop_app
        exclude_ids.add(app_id)
        exclude_bins.add(desktop_app["bin"])

    known_pkgs = {str(item.get("pkg")) for item in items if item.get("pkg")}
    for pkg in manifest["installedPackages"]:
        if pkg in known_pkgs or pkg in by_id:
            continue
        rec = {
            "id": pkg,
            "title": pkg,
            "kind": "cli",
            "pkg": pkg,
            "bin": pkg,
            "category": "cli",
            "description": "Installed package",
            "preinstalled": False,
            "pinnedInDock": False,
        }
        items.append(rec)
        by_id[pkg] = rec

    return items, by_id


_ORPHAN_ZOMBIE_CANDIDATES: set[int] = set()


def _enable_child_subreaper() -> bool:
    """Ask the Linux kernel to reparent orphaned grandchildren (e.g. chrome_crashpad) to guest_launcher so we can reap them."""
    try:
        import ctypes

        libc = ctypes.CDLL("libc.so.6")
        PR_SET_CHILD_SUBREAPER = 36
        return libc.prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) == 0
    except Exception:
        return False


def _reap_confirmed_orphan_zombies() -> int:
    """Reap orphaned grandchild zombies (State=Z, PPid=self) seen across two sweeps so subprocess.run() is never raced."""
    my_pid = os.getpid()
    tracked_pids: set[int] = set()
    with PROC_LOCK:
        for p in PROCESSES.values():
            tracked_pids.add(p.pid)
        for p in RETIRED_PROCS:
            tracked_pids.add(p.pid)

    current_zombies: set[int] = set()
    try:
        for entry in os.listdir("/proc"):
            if not entry.isdigit():
                continue
            pid = int(entry)
            if pid == my_pid or pid in tracked_pids:
                continue
            try:
                with open(f"/proc/{pid}/stat", "r", encoding="utf-8", errors="replace") as f:
                    stat_text = f.read()
                rparen = stat_text.rfind(")")
                if rparen == -1:
                    continue
                fields = stat_text[rparen + 2 :].split()
                if len(fields) >= 2 and fields[0] == "Z" and int(fields[1]) == my_pid:
                    current_zombies.add(pid)
            except (OSError, ValueError):
                continue
    except OSError:
        return 0

    reaped = 0
    to_reap = current_zombies & _ORPHAN_ZOMBIE_CANDIDATES
    for pid in to_reap:
        try:
            got_pid, _ = os.waitpid(pid, os.WNOHANG)
            if got_pid == pid:
                reaped += 1
        except ChildProcessError:
            pass
        except OSError:
            pass
    _ORPHAN_ZOMBIE_CANDIDATES.clear()
    _ORPHAN_ZOMBIE_CANDIDATES.update(current_zombies - to_reap)
    return reaped


def reap_retired_procs() -> None:
    """Poll retired child processes so exited Popen objects are reaped without affecting subprocess.run."""
    with PROC_LOCK:
        for app_id in list(PROCESSES.keys()):
            proc = PROCESSES[app_id]
            if proc.poll() is not None:
                PROCESSES.pop(app_id, None)
        still_running: list[subprocess.Popen] = []
        for proc in RETIRED_PROCS:
            try:
                if proc.poll() is None:
                    still_running.append(proc)
            except Exception:
                pass
        RETIRED_PROCS[:] = still_running
    _reap_confirmed_orphan_zombies()


# Zero-custody password policy: browser password capture and /vault/* endpoints have been permanently removed.


MAX_CDP_FRAME_BYTES = 64 * 1024 * 1024  # 64 MiB hard cap per CDP pipe/WS frame
CDP_BUF_SHRINK_THRESHOLD = 4 * 1024 * 1024  # release peak bytearray capacity after >4 MiB frames
MAX_CDP_BATCH_COMMANDS = 32
MAX_CDP_PORT_CONNS = 32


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
                    if len(buf) > MAX_CDP_FRAME_BYTES:
                        buf = bytearray()
                        oversize_skip = True
                    break
                if sep > MAX_CDP_FRAME_BYTES:
                    del buf[: sep + 1]
                    if not buf:
                        buf = bytearray()
                    continue
                raw = bytes(buf[:sep])
                del buf[: sep + 1]
                if not buf and sep > CDP_BUF_SHRINK_THRESHOLD:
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
        if self._closed:
            raise RuntimeError("CDP pipe is closed")
        if not commands:
            return []
        if len(commands) > MAX_CDP_BATCH_COMMANDS:
            raise ValueError(f"CDP batch exceeds max {MAX_CDP_BATCH_COMMANDS} commands")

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
        for idx, (msg_id, method, ev, holder) in enumerate(entries):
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
        # Automatically inherit active Hi0 Light/Dark theme on every newly attached target
        try:
            mode = CURRENT_THEME if CURRENT_THEME in ("light", "dark") else "dark"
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
        if not commands:
            raise ValueError("CDP batch requires at least one command")
        if len(commands) > MAX_CDP_BATCH_COMMANDS:
            raise ValueError(f"CDP batch exceeds max {MAX_CDP_BATCH_COMMANDS} commands")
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


CDP_CLIENT: CdpPipeClient | None = None

_WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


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
            if length > MAX_CDP_FRAME_BYTES:
                self.close()
                raise ValueError(f"CDP WebSocket frame exceeds {MAX_CDP_FRAME_BYTES} byte limit ({length})")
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
                if total_bytes > MAX_CDP_FRAME_BYTES:
                    self.close()
                    raise ValueError(f"CDP WebSocket message exceeds {MAX_CDP_FRAME_BYTES} byte limit")
                fragments.append(payload)

            if fin:
                data = b"".join(fragments)
                if not self._buf and len(data) > CDP_BUF_SHRINK_THRESHOLD:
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
        with self._pool_lock:
            entry = self._conns.get(key)
            if entry is not None:
                return entry
            if len(self._conns) >= MAX_CDP_PORT_CONNS:
                # First prune closed sockets
                for k, (lk, ws) in list(self._conns.items()):
                    if ws is None or ws._closed:
                        if lk.acquire(blocking=False):
                            try:
                                self._conns.pop(k, None)
                            finally:
                                lk.release()
                # If still at cap, evict oldest idle unlocked socket
                while len(self._conns) >= MAX_CDP_PORT_CONNS:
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
                return {"targetId": None, "sessionId": None, "result": {"targetInfos": self.get_targets(valid_port, timeout=min(timeout, 5.0))}}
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
        if not commands:
            raise ValueError("CDP batch requires at least one command")
        if len(commands) > MAX_CDP_BATCH_COMMANDS:
            raise ValueError(f"CDP batch exceeds max {MAX_CDP_BATCH_COMMANDS} commands")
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


CDP_PORT_PROXY = CdpPortProxy()


def _is_dpkg_installed(pkg: str) -> bool:
    if not pkg or not PKG_NAME_RE.match(pkg):
        return False
    if os.path.isfile(f"/opt/hi0-apps/.installed-{pkg}"):
        return True
    if not shutil.which("dpkg-query"):
        return False
    try:
        res = subprocess.run(
            ["dpkg-query", "-W", "-f=${Status}", pkg],
            capture_output=True,
            text=True,
            timeout=5,
        )
        return res.returncode == 0 and "install ok installed" in res.stdout
    except Exception:
        return False


def is_entry_installed(meta: dict) -> bool:
    if meta.get("id") == "canvas":
        return _resolve_canvas_html_path() is not None
    if meta.get("kind") == "desktop":
        if "execCmd" in meta and meta["execCmd"]:
            return _is_binary_available(str(meta["execCmd"][0]))
        return True
    exec_bin = str(meta.get("exec") or "")
    if exec_bin and os.path.isabs(exec_bin) and _is_binary_available(exec_bin):
        # For shared executables like /usr/bin/libreoffice with a distinct apt pkg, verify the package too
        pkg_name = str(meta.get("pkg") or "")
        if pkg_name and meta.get("kind") not in ("tarball", "deb-url"):
            return _is_dpkg_installed(pkg_name)
        return True
    bin_name = str(meta.get("bin") or "")
    if bin_name and _is_binary_available(bin_name):
        # If exec is a shared wrapper like "foot" (e.g. btop), ensure pkg or bin is actually present
        pkg_name = str(meta.get("pkg") or "")
        if bin_name == "foot" and pkg_name and pkg_name != "foot":
            return _is_dpkg_installed(pkg_name)
        return True
    pkg_name = str(meta.get("pkg") or "")
    if pkg_name and _is_dpkg_installed(pkg_name):
        return True
    return False


def is_installed(app: str) -> bool:
    _, by_id = _resolve_all_apps()
    meta = by_id.get(app)
    if not meta:
        return False
    return is_entry_installed(meta)


def _sanitize_chromium_preferences() -> None:
    """Ensure Default/Preferences clears crash-restore state, disables custom frame, and defaults to vertical tabs."""
    default_dir = os.path.join(PROFILE_DIR, "Default")
    os.makedirs(default_dir, exist_ok=True)
    prefs_path = os.path.join(default_dir, "Preferences")
    default_prefs = {
        "download": {
            "default_directory": os.path.join(WORKSPACE_DIR, "downloads"),
            "prompt_for_download": False,
        },
        "profile": {
            "exit_type": "Normal",
            "exited_cleanly": True,
        },
        "browser": {
            "custom_chrome_frame": False,
        },
        "vertical_tabs": {
            "enabled": True,
            "collapsed_state": False,
            "uncollapsed_width": 220,
        },
    }
    if not os.path.exists(prefs_path):
        with open(prefs_path, "w", encoding="utf-8") as f:
            json.dump(default_prefs, f)
        return

    try:
        with open(prefs_path, "r", encoding="utf-8") as f:
            prefs = json.load(f)
    except (OSError, ValueError):
        return
    if not isinstance(prefs, dict):
        return

    profile = prefs.get("profile")
    if not isinstance(profile, dict):
        profile = {}
        prefs["profile"] = profile
    browser = prefs.get("browser")
    if not isinstance(browser, dict):
        browser = {}
        prefs["browser"] = browser
    vertical_tabs = prefs.get("vertical_tabs")
    if not isinstance(vertical_tabs, dict):
        vertical_tabs = {}
        prefs["vertical_tabs"] = vertical_tabs

    needs_write = (
        profile.get("exit_type") != "Normal"
        or profile.get("exited_cleanly") is not True
        or browser.get("custom_chrome_frame") is not False
        or "enabled" not in vertical_tabs
    )
    if not needs_write:
        return

    profile["exit_type"] = "Normal"
    profile["exited_cleanly"] = True
    browser["custom_chrome_frame"] = False
    if "enabled" not in vertical_tabs:
        vertical_tabs["enabled"] = True
    vertical_tabs.setdefault("collapsed_state", False)
    vertical_tabs.setdefault("uncollapsed_width", 220)
    tmp = f"{prefs_path}.tmp.{os.getpid()}.{threading.get_ident()}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(prefs, f)
    os.replace(tmp, prefs_path)


def _chromium_base_cmd(
    extra: list[str] | None = None,
    *,
    with_cdp_pipe: bool = True,
    app_url: str | None = None,
) -> list[str]:
    # Configure default download directory silently to /workspace/downloads
    if with_cdp_pipe or not os.path.exists(os.path.join(PROFILE_DIR, "Default", "Preferences")):
        _sanitize_chromium_preferences()
    os.makedirs(CHROMIUM_CACHE_DIR, exist_ok=True)
    chromium_bin = (
        CHROMIUM_DIRECT_BIN
        if os.path.isfile(CHROMIUM_DIRECT_BIN) and os.access(CHROMIUM_DIRECT_BIN, os.X_OK)
        else "chromium"
    )
    cmd = [chromium_bin]
    if with_cdp_pipe:
        cmd.append("--remote-debugging-pipe")
    gpu = read_gpu_status()
    gpu_flags = (
        [
            "--use-gl=angle",
            "--use-angle=gl",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
            "--disable-gpu-sandbox",
        ]
        if gpu.get("chromiumGpu")
        else [
            "--disable-gpu",
            "--disable-gpu-compositing",
        ]
    )
    cmd.extend(
        [
            "--ozone-platform=wayland",
            "--enable-features=VerticalTabs,VerticalTabsLaunch",
            "--disable-features=CalculateNativeWinOcclusion,Translate,OptimizationHints",
            *gpu_flags,
            "--num-raster-threads=4",
            "--disable-smooth-scrolling",
            f"--disk-cache-dir={CHROMIUM_CACHE_DIR}",
            "--disk-cache-size=134217728",
            "--media-cache-size=33554432",
            "--disable-background-networking",
            "--disable-component-update",
            "--disable-domain-reliability",
            "--disable-breakpad",
            "--disable-pings",
            "--media-router=0",
            f"--user-data-dir={PROFILE_DIR}",
            "--no-first-run",
            "--no-default-browser-check",
            "--hide-crash-restore-bubble",
            "--disable-session-crashed-bubble",
            "--window-size=1100,720",
        ]
    )
    if (os.environ.get("HI0_CHROMIUM_A11Y") or "").strip().lower() in ("1", "true", "on"):
        cmd.append("--force-renderer-accessibility")
    extra_list = [str(a) for a in (extra or []) if isinstance(a, str)]
    if app_url:
        cmd.append(f"--app={app_url}")
    elif extra_list and any(a.startswith("--app=") for a in extra_list):
        cmd.extend(extra_list)
    else:
        url = extra_list[0] if extra_list else "https://example.org"
        cmd.append(url)
    return cmd


ALLOCATED_CDP_PORTS: dict[str, int] = {}


def _find_free_cdp_port(start: int = 9230, end: int = 9299) -> int:
    used = set(ALLOCATED_CDP_PORTS.values())
    for port in range(start, end + 1):
        if port in used:
            continue
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return start


def merge_launch_args(
    args: list[str],
    cdp_port: int | str | None = None,
    app_id: str | None = None,
) -> list[str]:
    """Merge duplicate --enable-features flags into a single comma-separated flag and enforce loopback CDP."""
    features: list[str] = []
    seen_features: set[str] = set()
    merged: list[str] = []
    has_debug_port = False
    has_debug_addr = False

    for raw in args:
        tok = str(raw)
        if tok.startswith("--enable-features="):
            for feat in tok.split("=", 1)[1].split(","):
                clean = feat.strip()
                if clean and clean not in seen_features:
                    seen_features.add(clean)
                    features.append(clean)
            continue
        if tok.startswith("--remote-debugging-port="):
            has_debug_port = True
        if tok.startswith("--remote-debugging-address="):
            has_debug_addr = True
            # Force loopback isolation
            merged.append("--remote-debugging-address=127.0.0.1")
            continue
        merged.append(tok)

    if features:
        merged.append(f"--enable-features={','.join(features)}")

    resolved_port: int | None = None
    if isinstance(cdp_port, int) and 1024 <= cdp_port <= 65535:
        resolved_port = cdp_port
    elif cdp_port == "auto":
        if app_id and app_id in ALLOCATED_CDP_PORTS:
            resolved_port = ALLOCATED_CDP_PORTS[app_id]
        else:
            resolved_port = _find_free_cdp_port()
            if app_id:
                ALLOCATED_CDP_PORTS[app_id] = resolved_port

    if resolved_port is not None and not has_debug_port:
        merged.append(f"--remote-debugging-port={resolved_port}")
        has_debug_port = True
    if has_debug_port and not has_debug_addr:
        merged.append("--remote-debugging-address=127.0.0.1")

    return merged


def build_app_cmd(app: str, args: list[str] | None = None, entry: dict | None = None) -> list[str]:
    extra = [str(a) for a in (args or []) if isinstance(a, str)]
    if app == "chromium":
        return _chromium_base_cmd(extra, with_cdp_pipe=True)
    if app == "foot":
        return ["foot", "--working-directory=/workspace", *extra]
    if app == "pcmanfm":
        target = extra[0] if extra else "/workspace"
        return ["pcmanfm", target]
    if app == "l3afpad":
        return ["l3afpad", *extra]

    if entry is None:
        _, by_id = _resolve_all_apps()
        entry = by_id.get(app)
    if not entry:
        raise ValueError(f"Unsupported app: {app}")

    kind = entry.get("kind")
    if kind == "webapp":
        url = str(entry.get("url") or "")
        if not url:
            raise ValueError(f"Web App {app} has no URL")
        return _chromium_base_cmd(with_cdp_pipe=False, app_url=url)
    if kind == "desktop":
        exec_cmd = [str(tok) for tok in (entry.get("execCmd") or []) if isinstance(tok, str)]
        if not exec_cmd:
            raise ValueError(f"Desktop app {app} has empty Exec command")
        return [*exec_cmd, *extra]
    if kind in ("builtin", "catalog", "apt", "deb-url", "tarball"):
        bin_name = str(entry.get("exec") or entry.get("bin") or app)
        launch_args = [str(a) for a in (entry.get("launchArgs") or []) if isinstance(a, str)]
        default_args = [str(a) for a in (entry.get("args") or []) if isinstance(a, str)]
        if launch_args:
            has_positional_extra = any(not tok.startswith("-") for tok in extra)
            fallback_args = [] if has_positional_extra else default_args
            combined = [*launch_args, *fallback_args, *extra]
        elif extra:
            combined = extra
        else:
            combined = default_args
        merged = merge_launch_args(combined, cdp_port=entry.get("cdpPort"), app_id=app)
        return [bin_name, *merged]
    raise ValueError(f"Unsupported app: {app}")


def _chromium_wayland_display() -> str:
    if not os.path.exists(WAYLAND_LODPI_SOCKET):
        return "wayland-0"
    mode = (os.environ.get("HI0_CHROMIUM_LODPI") or "auto").strip().lower()
    if mode in ("1", "true", "on", "lodpi"):
        return WAYLAND_LODPI_DISPLAY
    if mode in ("0", "false", "off", "hidpi"):
        return "wayland-0"
    # Auto mode: use 1x lodpi when Chromium runs without GPU (4x less CPU rasterization & VM bandwidth),
    # and keep crisp 2x HiDPI when hardware GPU acceleration (e.g. WSL 2 /dev/dxg) is active.
    gpu = read_gpu_status()
    return "wayland-0" if gpu.get("chromiumGpu") else WAYLAND_LODPI_DISPLAY


def _terminate_stale_chromium() -> None:
    """Cleanly stop any lingering Chromium holding PROFILE_DIR before a fresh launch to avoid Profile lock conflicts."""
    with PROC_LOCK:
        old = PROCESSES.pop("chromium", None)
    if old is not None:
        try:
            if old.poll() is None:
                try:
                    os.killpg(os.getpgid(old.pid), 15)
                except OSError:
                    old.terminate()
                try:
                    old.wait(timeout=2.0)
                except subprocess.TimeoutExpired:
                    try:
                        os.killpg(os.getpgid(old.pid), 9)
                    except OSError:
                        old.kill()
                    old.wait(timeout=1.0)
        except Exception:
            pass
    # Also ensure no orphan chromium browser process still locks PROFILE_DIR
    try:
        res = subprocess.run(
            ["pgrep", "-u", "guiuser", "-f", f"--user-data-dir={PROFILE_DIR}"],
            capture_output=True,
            text=True,
        )
        if res.returncode == 0 and res.stdout.strip():
            pids = [
                int(tok)
                for tok in res.stdout.strip().splitlines()
                if tok.strip().isdigit() and _is_pid_alive_non_zombie(int(tok.strip()))
            ]
            for pid in pids:
                try:
                    os.kill(pid, 15)
                except OSError:
                    pass
            if pids:
                time.sleep(0.35)
                for pid in pids:
                    if _is_pid_alive_non_zombie(pid):
                        try:
                            os.kill(pid, 9)
                        except OSError:
                            pass
    except Exception:
        pass


def _next_browser_tab_id() -> str:
    global BROWSER_TAB_SEQ
    with BROWSER_TABS_LOCK:
        BROWSER_TAB_SEQ += 1
        return f"t{BROWSER_TAB_SEQ}"


def browser_tab_app_id(tab_id: str) -> str:
    return f"chrome-127.0.0.1__browser_t_{tab_id}-Default"


def _browser_tab_launch_url(tab_id: str, target_url: str | None = None) -> str:
    base = f"{BROWSER_TAB_PREFIX_URL}{tab_id}"
    if target_url:
        return f"{base}?to={urllib.parse.quote(target_url, safe='')}"
    return base


_DANGEROUS_BROWSER_SCHEMES = (
    "javascript:",
    "data:",
    "vbscript:",
    "blob:",
    "chrome:",
    "chrome-extension:",
    "devtools:",
    "view-source:",
)


def _normalize_browser_input_url(raw: str) -> str:
    trimmed = (raw or "").strip()
    if not trimmed:
        return ""
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in trimmed):
        return ""
    lower = trimmed.lower()
    if lower.startswith(_DANGEROUS_BROWSER_SCHEMES):
        return ""
    if lower.startswith("about:"):
        return "about:blank" if lower == "about:blank" else ""
    if lower.startswith(("http://", "https://")):
        try:
            parsed = urllib.parse.urlsplit(trimmed)
        except Exception:
            return ""
        if not parsed.hostname or parsed.username is not None or parsed.password is not None:
            return ""
        return trimmed
    if lower.startswith("file://"):
        try:
            parsed = urllib.parse.urlsplit(trimmed)
        except Exception:
            return ""
        host = (parsed.hostname or "").lower()
        if host not in ("", "localhost"):
            return ""
        decoded = urllib.parse.unquote(parsed.path or "")
        if "\x00" in decoded:
            return ""
        norm = posixpath.normpath(decoded)
        if norm == "/workspace" or norm.startswith("/workspace/"):
            return trimmed
        return ""
    if trimmed.startswith("/workspace/"):
        norm = posixpath.normpath(trimmed)
        if norm == "/workspace" or norm.startswith("/workspace/"):
            return f"file://{urllib.parse.quote(norm, safe='/')}"
        return ""
    if " " not in trimmed and ("." in trimmed or trimmed.startswith("localhost")):
        candidate = f"https://{trimmed}"
        try:
            parsed = urllib.parse.urlsplit(candidate)
            if not parsed.hostname or parsed.username is not None or parsed.password is not None:
                return ""
        except Exception:
            return ""
        return candidate
    return f"https://duckduckgo.com/?q={urllib.parse.quote_plus(trimmed)}"


def _friendly_tab_title(url: str) -> str:
    if not url or url.startswith(BROWSER_TAB_PREFIX_URL):
        return "新标签页"
    try:
        parsed = urllib.parse.urlsplit(url)
        host = (parsed.hostname or "").removeprefix("www.")
        return host or url
    except Exception:
        return url


def _render_browser_newtab_html(tab_id: str) -> str:
    safe_tab_id = html.escape(re.sub(r"[\r\n\x00-\x1f]", "", str(tab_id or "t0"))[:64], quote=True)
    is_light = CURRENT_THEME == "light"
    bg = "#f9f9f8" if is_light else "#12151a"
    fg = "#15181e" if is_light else "#eceff4"
    muted = "#667080" if is_light else "#8a94a6"
    card = "#ffffff" if is_light else "#1c2028"
    border = "rgba(15, 23, 42, 0.10)" if is_light else "rgba(255, 255, 255, 0.10)"
    hover = "rgba(15, 23, 42, 0.04)" if is_light else "rgba(255, 255, 255, 0.06)"
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>新标签页</title>
<style>
  * {{ box-sizing: border-box; }}
  html, body {{
    margin: 0; height: 100%; background: {bg}; color: {fg};
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
    display: flex; align-items: center; justify-content: center;
    -webkit-font-smoothing: antialiased;
  }}
  .wrap {{ width: min(520px, 86vw); display: flex; flex-direction: column; gap: 18px; transform: translateY(-28px); }}
  form {{
    display: flex; align-items: center; gap: 10px;
    height: 44px; padding: 0 14px; border-radius: 12px;
    background: {card}; border: 1px solid {border};
    box-shadow: 0 2px 10px rgba(0,0,0,{0.04 if is_light else 0.24});
  }}
  form:focus-within {{ border-color: #2885f0; }}
  input {{
    flex: 1; border: 0; outline: 0; background: transparent; color: {fg};
    font-size: 14px; font-family: inherit;
  }}
  input::placeholder {{ color: {muted}; }}
  .links {{ display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }}
  a {{
    text-decoration: none; color: {muted}; font-size: 12.5px; font-weight: 500;
    padding: 6px 12px; border-radius: 999px; border: 1px solid {border};
    background: {card}; transition: background .12s, color .12s;
  }}
  a:hover {{ background: {hover}; color: {fg}; }}
</style>
</head>
<body data-tab-id="{safe_tab_id}">
  <div class="wrap">
    <form id="f">
      <input id="q" type="text" placeholder="输入网址或搜索…" autocomplete="off" autofocus />
    </form>
    <div class="links">
      <a href="https://duckduckgo.com">DuckDuckGo</a>
      <a href="https://github.com">GitHub</a>
      <a href="https://example.org">Example</a>
      <a href="https://news.ycombinator.com">Hacker News</a>
    </div>
  </div>
  <script>
    document.getElementById('f').addEventListener('submit', function(e) {{
      e.preventDefault();
      var raw = (document.getElementById('q').value || '').trim();
      if (!raw) return;
      if (/^https?:\\/\\//i.test(raw)) {{ window.location.href = raw; return; }}
      if (raw.indexOf(' ') === -1 && (raw.indexOf('.') !== -1 || raw.indexOf('localhost') === 0)) {{
        window.location.href = 'https://' + raw; return;
      }}
      window.location.href = 'https://duckduckgo.com/?q=' + encodeURIComponent(raw);
    }});
  </script>
</body>
</html>"""


def _reconcile_browser_tabs_locked(live_pages: list[dict]) -> None:
    """Reconcile BROWSER_TABS with live Chromium CDP page targets (caller holds BROWSER_TABS_LOCK)."""
    global BROWSER_ACTIVE_TAB_ID
    page_by_id = {str(p.get("targetId") or ""): p for p in live_pages if p.get("targetId")}
    assigned_tids = {str(t.get("targetId") or "") for t in BROWSER_TABS if t.get("targetId")}

    # Bind pending tabs without a targetId yet
    for tab in BROWSER_TABS:
        if tab.get("targetId") and tab["targetId"] in page_by_id:
            continue
        if tab.get("targetId") and tab["targetId"] not in page_by_id:
            tab["targetId"] = None
        if tab.get("targetId") is None:
            # Prefer exact match on tab prefix URL or initial URL
            tab_prefix = f"{BROWSER_TAB_PREFIX_URL}{tab['id']}"
            want_url = str(tab.get("initialUrl") or "")
            candidate = None
            for tid, page in page_by_id.items():
                if tid in assigned_tids:
                    continue
                purl = str(page.get("url") or "")
                if purl.startswith(tab_prefix) or (want_url and purl.rstrip("/") == want_url.rstrip("/")):
                    candidate = tid
                    break
            if candidate is None:
                local_app_prefix = f"http://127.0.0.1:{LAUNCHER_PORT}/apps/"
                for tid, page in page_by_id.items():
                    if tid in assigned_tids:
                        continue
                    purl = str(page.get("url") or "")
                    if purl.startswith(local_app_prefix):
                        continue
                    candidate = tid
                    break
            if candidate is not None:
                tab["targetId"] = candidate
                assigned_tids.add(candidate)

    # Drop tabs whose target has disappeared (keep freshly created tabs < 4s old while Chromium spawns)
    now = time.time()
    kept: list[dict] = []
    for tab in BROWSER_TABS:
        tid = tab.get("targetId")
        if tid and tid in page_by_id:
            page = page_by_id[tid]
            purl = str(page.get("url") or tab.get("url") or "")
            ptitle = str(page.get("title") or "").strip()
            tab["url"] = purl
            tab["title"] = (
                "新标签页"
                if purl.startswith(BROWSER_TAB_PREFIX_URL)
                else (ptitle or _friendly_tab_title(purl))
            )
            kept.append(tab)
        elif now - float(tab.get("createdAt") or 0) < 4.0:
            kept.append(tab)

    BROWSER_TABS[:] = kept
    if BROWSER_TABS:
        if not any(t["id"] == BROWSER_ACTIVE_TAB_ID for t in BROWSER_TABS):
            BROWSER_ACTIVE_TAB_ID = BROWSER_TABS[-1]["id"]
    else:
        BROWSER_ACTIVE_TAB_ID = None


def list_browser_tabs() -> dict:
    if CDP_CLIENT is None or CDP_CLIENT._closed:
        with BROWSER_TABS_LOCK:
            return {"ok": True, "activeTabId": BROWSER_ACTIVE_TAB_ID, "tabs": []}
    try:
        targets = CDP_CLIENT.get_targets()
    except Exception as err:
        return {"ok": False, "error": str(err), "activeTabId": BROWSER_ACTIVE_TAB_ID, "tabs": []}
    live_pages = [t for t in targets if t.get("type") == "page"]
    with BROWSER_TABS_LOCK:
        _reconcile_browser_tabs_locked(live_pages)
        snapshot = [dict(t) for t in BROWSER_TABS]
        active_id = BROWSER_ACTIVE_TAB_ID

    # Enrich navigation history for the active tab (fast single CDP call)
    for tab in snapshot:
        tab.setdefault("canGoBack", False)
        tab.setdefault("canGoForward", False)
        if tab["id"] == active_id and tab.get("targetId"):
            try:
                hist = CDP_CLIENT.call("Page.getNavigationHistory", {}, tab["targetId"])
                res = hist.get("result") or {}
                idx = int(res.get("currentIndex", 0))
                entries = res.get("entries") or []
                tab["canGoBack"] = idx > 0
                tab["canGoForward"] = idx >= 0 and idx < len(entries) - 1
            except Exception:
                pass
    return {"ok": True, "activeTabId": active_id, "tabs": snapshot}


def create_browser_tab(raw_url: str | None = None) -> dict:
    global BROWSER_ACTIVE_TAB_ID
    target_url = _normalize_browser_input_url(raw_url or "")
    if target_url:
        try:
            _reject_self_console_loopback(target_url)
        except ValueError as err:
            return {"ok": False, "error": str(err)}
    chromium_running, _ = is_running("chromium")
    singleton_sock = os.path.join(PROFILE_DIR, "SingletonSocket")

    if not chromium_running or CDP_CLIENT is None or CDP_CLIENT._closed or not os.path.exists(singleton_sock):
        cold_arg = None if target_url.startswith("file://") else (target_url or None)
        launch_res = launch_chromium([cold_arg] if cold_arg else None)
        if not launch_res.get("ok"):
            return launch_res
        if target_url.startswith("file://") and CDP_CLIENT is not None and not CDP_CLIENT._closed:
            deadline = time.time() + 3.0
            first_tid: str | None = None
            while time.time() < deadline:
                try:
                    for t in CDP_CLIENT.get_targets():
                        if t.get("type") == "page" and t.get("targetId"):
                            first_tid = str(t["targetId"])
                            break
                except Exception:
                    break
                if first_tid:
                    break
                time.sleep(0.08)
            if first_tid:
                try:
                    CDP_CLIENT.call("Page.navigate", {"url": target_url}, first_tid)
                except Exception:
                    pass
        state = list_browser_tabs()
        tab = state["tabs"][-1] if state.get("tabs") else None
        return {"ok": True, "tab": tab, "activeTabId": state.get("activeTabId"), "tabs": state.get("tabs", [])}

    before_ids: set[str] = set()
    try:
        before_ids = {
            str(t.get("targetId") or "")
            for t in CDP_CLIENT.get_targets()
            if t.get("type") == "page" and t.get("targetId")
        }
    except Exception:
        pass

    tab_id = _next_browser_tab_id()
    launch_url = _browser_tab_launch_url(tab_id, None if target_url.startswith("file://") else (target_url or None))
    chromium_bin = (
        CHROMIUM_DIRECT_BIN
        if os.path.isfile(CHROMIUM_DIRECT_BIN) and os.access(CHROMIUM_DIRECT_BIN, os.X_OK)
        else (shutil.which("chromium") or "chromium")
    )
    tab_record = {
        "id": tab_id,
        "appId": browser_tab_app_id(tab_id),
        "targetId": None,
        "url": target_url or launch_url,
        "initialUrl": target_url or launch_url,
        "title": _friendly_tab_title(target_url),
        "createdAt": time.time(),
    }
    with BROWSER_TABS_LOCK:
        BROWSER_TABS.append(tab_record)
        BROWSER_ACTIVE_TAB_ID = tab_id

    try:
        subprocess.run(
            [chromium_bin, "--no-sandbox", f"--user-data-dir={PROFILE_DIR}", f"--app={launch_url}"],
            env=_gui_env(_chromium_wayland_display()),
            capture_output=True,
            text=True,
            timeout=6.0,
        )
    except Exception as err:
        return {"ok": False, "error": f"Failed to open browser tab: {err}"}

    # Wait briefly for the new page target to register via CDP
    deadline = time.time() + 2.5
    new_tid: str | None = None
    while time.time() < deadline:
        try:
            for t in CDP_CLIENT.get_targets():
                tid = str(t.get("targetId") or "")
                if t.get("type") == "page" and tid and tid not in before_ids:
                    new_tid = tid
                    break
        except Exception:
            break
        if new_tid:
            break
        time.sleep(0.08)

    if new_tid:
        with BROWSER_TABS_LOCK:
            for item in BROWSER_TABS:
                if item["id"] == tab_id:
                    item["targetId"] = new_tid
                    break
        if target_url.startswith("file://"):
            try:
                CDP_CLIENT.call("Page.navigate", {"url": target_url}, new_tid)
            except Exception:
                pass
        _apply_chromium_color_scheme_to_target(new_tid)

    state = list_browser_tabs()
    tab = next((t for t in state.get("tabs", []) if t["id"] == tab_id), tab_record)
    return {"ok": True, "tab": tab, "activeTabId": state.get("activeTabId"), "tabs": state.get("tabs", [])}


def activate_browser_tab(tab_id: str) -> dict:
    global BROWSER_ACTIVE_TAB_ID
    target_id: str | None = None
    with BROWSER_TABS_LOCK:
        for t in BROWSER_TABS:
            if t["id"] == tab_id:
                BROWSER_ACTIVE_TAB_ID = tab_id
                target_id = t.get("targetId")
                break
    if target_id and CDP_CLIENT is not None and not CDP_CLIENT._closed:
        try:
            CDP_CLIENT.call("Target.activateTarget", {"targetId": target_id})
        except Exception:
            pass
    return list_browser_tabs()


def close_all_browser_tabs() -> dict:
    global BROWSER_ACTIVE_TAB_ID, CDP_CLIENT
    with BROWSER_TABS_LOCK:
        BROWSER_TABS[:] = []
        BROWSER_ACTIVE_TAB_ID = None
    if CDP_CLIENT is not None and not CDP_CLIENT._closed:
        try:
            CDP_CLIENT.call("Browser.close", {})
        except Exception:
            pass
    deadline = time.time() + 0.35
    while time.time() < deadline:
        running, _ = is_running("chromium")
        if not running:
            break
        time.sleep(0.05)
    running, _ = is_running("chromium")
    if running:
        _terminate_stale_chromium()
    if CDP_CLIENT is not None:
        try:
            CDP_CLIENT.close()
        except Exception:
            pass
        CDP_CLIENT = None
    return {"ok": True, "activeTabId": None, "tabs": []}


def close_browser_tab(tab_id: str) -> dict:
    global BROWSER_ACTIVE_TAB_ID
    target_id: str | None = None
    remaining = 0
    # Reconcile first if tab has no bound targetId yet
    if CDP_CLIENT is not None and not CDP_CLIENT._closed:
        try:
            targets = CDP_CLIENT.get_targets()
            live_pages = [t for t in targets if t.get("type") == "page"]
            with BROWSER_TABS_LOCK:
                _reconcile_browser_tabs_locked(live_pages)
        except Exception:
            pass
    with BROWSER_TABS_LOCK:
        idx = next((i for i, t in enumerate(BROWSER_TABS) if t["id"] == tab_id), -1)
        if idx >= 0:
            target_id = BROWSER_TABS[idx].get("targetId")
            BROWSER_TABS.pop(idx)
            if BROWSER_ACTIVE_TAB_ID == tab_id:
                if BROWSER_TABS:
                    BROWSER_ACTIVE_TAB_ID = BROWSER_TABS[min(idx, len(BROWSER_TABS) - 1)]["id"]
                else:
                    BROWSER_ACTIVE_TAB_ID = None
        remaining = len(BROWSER_TABS)
    if remaining == 0:
        return close_all_browser_tabs()
    if target_id and CDP_CLIENT is not None and not CDP_CLIENT._closed:
        try:
            CDP_CLIENT.call("Target.closeTarget", {"targetId": target_id})
        except Exception:
            pass
    return list_browser_tabs()


def navigate_browser_tab(tab_id: str, raw_url: str) -> dict:
    url = _normalize_browser_input_url(raw_url)
    if not url:
        return {"ok": False, "error": "URL is empty"}
    try:
        _reject_self_console_loopback(url)
    except ValueError as err:
        return {"ok": False, "error": str(err)}
    state = list_browser_tabs()
    tab = next((t for t in state.get("tabs", []) if t["id"] == tab_id), None)
    if not tab or not tab.get("targetId"):
        return {"ok": False, "error": f"Browser tab {tab_id} not found"}
    if CDP_CLIENT is None or CDP_CLIENT._closed:
        return {"ok": False, "error": "Chromium CDP pipe unavailable"}
    try:
        CDP_CLIENT.call("Page.navigate", {"url": url}, tab["targetId"])
        with BROWSER_TABS_LOCK:
            for item in BROWSER_TABS:
                if item["id"] == tab_id:
                    item["url"] = url
                    item["title"] = _friendly_tab_title(url)
                    break
        return {"ok": True, "url": url, "tabId": tab_id}
    except Exception as err:
        return {"ok": False, "error": str(err)}


def history_browser_tab(tab_id: str, action: str) -> dict:
    state = list_browser_tabs()
    tab = next((t for t in state.get("tabs", []) if t["id"] == tab_id), None)
    if not tab or not tab.get("targetId"):
        return {"ok": False, "error": f"Browser tab {tab_id} not found"}
    if CDP_CLIENT is None or CDP_CLIENT._closed:
        return {"ok": False, "error": "Chromium CDP pipe unavailable"}
    tid = tab["targetId"]
    try:
        if action == "reload":
            CDP_CLIENT.call("Page.reload", {}, tid)
            return {"ok": True, "action": "reload"}
        hist = CDP_CLIENT.call("Page.getNavigationHistory", {}, tid)
        res = hist.get("result") or {}
        idx = int(res.get("currentIndex", 0))
        entries = res.get("entries") or []
        next_idx = idx - 1 if action == "back" else idx + 1
        if 0 <= next_idx < len(entries):
            entry_id = entries[next_idx]["id"]
            CDP_CLIENT.call("Page.navigateToHistoryEntry", {"entryId": entry_id}, tid)
            return {"ok": True, "action": action}
        return {"ok": True, "action": action, "noop": True}
    except Exception as err:
        return {"ok": False, "error": str(err)}


def launch_chromium(args: list[str] | None = None) -> dict:
    with CHROMIUM_LAUNCH_LOCK:
        return _launch_chromium_locked(args)


def _watch_chromium_gpu_health(
    proc: subprocess.Popen,
    log_path: str,
    log_offset: int,
    relaunch_args: list[str] | None,
) -> None:
    """If Chromium exits early under WSL2 D3D12 GPU mode, auto-fallback once to software rendering."""
    global CHROMIUM_GPU_FALLBACK, CHROMIUM_GPU_FALLBACK_REASON
    deadline = time.monotonic() + 3.0
    while time.monotonic() < deadline:
        rc = proc.poll()
        if rc is not None:
            if rc == 0:
                return
            snippet = ""
            try:
                with open(log_path, "rb") as f:
                    f.seek(max(0, log_offset))
                    snippet = f.read(16384).decode("utf-8", errors="replace")
            except OSError:
                pass
            lower = snippet.lower()
            if any(
                marker in lower
                for marker in ("egl", "angle", "d3d12", "gpu process", "glcontext", "libgl", "dri", "mesa")
            ):
                CHROMIUM_GPU_FALLBACK = True
                CHROMIUM_GPU_FALLBACK_REASON = f"Chromium GPU exited early (code {rc}); switched to software fallback"
                with PROC_LOCK:
                    is_current = PROCESSES.get("chromium") is proc
                if is_current:
                    try:
                        launch_chromium(relaunch_args)
                    except Exception:
                        pass
            return
        time.sleep(0.25)


def _launch_chromium_locked(args: list[str] | None = None) -> dict:
    global CDP_CLIENT, BROWSER_ACTIVE_TAB_ID
    reap_retired_procs()

    if CDP_CLIENT is not None:
        CDP_CLIENT.close()
        CDP_CLIENT = None

    _terminate_stale_chromium()
    for lock_name in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        try:
            os.unlink(os.path.join(PROFILE_DIR, lock_name))
        except FileNotFoundError:
            pass

    p2c_r, p2c_w = os.pipe()
    c2p_r, c2p_w = os.pipe()
    child_r_hi = fcntl.fcntl(p2c_r, fcntl.F_DUPFD, 10)
    child_w_hi = fcntl.fcntl(c2p_w, fcntl.F_DUPFD, 10)
    os.close(p2c_r)
    os.close(c2p_w)
    os.set_inheritable(child_r_hi, True)
    os.set_inheritable(child_w_hi, True)

    clean_args = [str(a).strip() for a in (args or []) if isinstance(a, str) and str(a).strip()]
    is_standalone_pwa = any(a.startswith("--app=") for a in clean_args)
    tab_id: str | None = None
    if is_standalone_pwa:
        with BROWSER_TABS_LOCK:
            BROWSER_TABS[:] = []
            BROWSER_ACTIVE_TAB_ID = None
        cmd = build_app_cmd("chromium", clean_args)
    else:
        initial_url = _normalize_chromium_arg_url(clean_args[0]) if clean_args else "https://example.org"
        tab_id = _next_browser_tab_id()
        launch_url = _browser_tab_launch_url(tab_id, initial_url)
        with BROWSER_TABS_LOCK:
            BROWSER_TABS[:] = [
                {
                    "id": tab_id,
                    "appId": browser_tab_app_id(tab_id),
                    "targetId": None,
                    "url": initial_url,
                    "initialUrl": initial_url,
                    "title": _friendly_tab_title(initial_url),
                    "createdAt": time.time(),
                }
            ]
            BROWSER_ACTIVE_TAB_ID = tab_id
        cmd = _chromium_base_cmd(with_cdp_pipe=True, app_url=launch_url)
    quoted_cmd = " ".join(shlex.quote(part) for part in cmd)
    bash_cmd = (
        f"exec 3<&{child_r_hi} 4>&{child_w_hi} {child_r_hi}<&- {child_w_hi}>&- && exec {quoted_cmd}"
    )
    used_chromium_gpu = bool(read_gpu_status().get("chromiumGpu"))
    env = _gui_env(_chromium_wayland_display())
    env["CHROME_DESKTOP"] = "chromium.desktop"
    log_path = os.path.join(LOG_DIR, "hi0-chromium.log")
    log_offset = os.path.getsize(log_path) if os.path.exists(log_path) else 0
    log_file = open(log_path, "ab")
    try:
        proc = subprocess.Popen(
            ["/bin/bash", "-c", bash_cmd],
            env=env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            pass_fds=(child_r_hi, child_w_hi),
            start_new_session=True,
        )
    except Exception:
        try:
            os.close(p2c_w)
        except OSError:
            pass
        try:
            os.close(c2p_r)
        except OSError:
            pass
        raise
    finally:
        log_file.close()
        os.close(child_r_hi)
        os.close(child_w_hi)

    with PROC_LOCK:
        old = PROCESSES.get("chromium")
        if old is not None and old is not proc:
            RETIRED_PROCS.append(old)
        PROCESSES["chromium"] = proc
    try:
        CDP_CLIENT = CdpPipeClient(p2c_w, c2p_r)
    except Exception:
        try:
            os.close(p2c_w)
        except OSError:
            pass
        try:
            os.close(c2p_r)
        except OSError:
            pass
        raise
    _sync_chromium_color_scheme_async()
    if used_chromium_gpu and isinstance(subprocess.Popen, type) and isinstance(proc, subprocess.Popen):
        threading.Thread(
            target=_watch_chromium_gpu_health,
            args=(proc, log_path, log_offset, clean_args or None),
            daemon=True,
        ).start()
    return {
        "ok": True,
        "app": "chromium",
        "pid": proc.pid,
        "alreadyRunning": False,
        "cdp": True,
        "gpu": used_chromium_gpu,
        "tabId": tab_id,
    }


def open_url_in_chromium(url: str) -> dict:
    """Open an http(s):// or file:///workspace/... URL as a regular tab inside Chromium."""
    if not _is_binary_available("chromium") and not (
        os.path.isfile(CHROMIUM_DIRECT_BIN) and os.access(CHROMIUM_DIRECT_BIN, os.X_OK)
    ):
        return {"ok": False, "error": "Chromium is not installed"}

    was_running, ch_pid = is_running("chromium")
    tab_res = create_browser_tab(url)
    if not tab_res.get("ok"):
        return tab_res
    tab = tab_res.get("tab") or {}
    _, live_pid = is_running("chromium")
    return {
        "ok": True,
        "app": "chromium",
        "pid": live_pid or ch_pid,
        "openedUrl": url,
        "alreadyRunning": was_running,
        "cdp": True,
        **({"tabId": tab["id"]} if tab.get("id") else {}),
        **({"targetId": tab["targetId"]} if tab.get("targetId") else {}),
    }


def _launch_local_service_window(app_id: str, url: str) -> dict:
    """Open a dedicated Chromium window for a local-service desktop app (e.g. marimo, JupyterLab)."""
    if not _is_binary_available("chromium") and not (
        os.path.isfile(CHROMIUM_DIRECT_BIN) and os.access(CHROMIUM_DIRECT_BIN, os.X_OK)
    ):
        return {"ok": False, "error": "Chromium is not installed"}

    chromium_running, ch_pid = is_running("chromium")
    singleton_sock = os.path.join(PROFILE_DIR, "SingletonSocket")

    if (
        chromium_running
        and CDP_CLIENT is not None
        and not CDP_CLIENT._closed
        and os.path.exists(singleton_sock)
    ):
        before_ids: set[str] = set()
        want_clean = url.rstrip("/").lower()
        try:
            for t in CDP_CLIENT.get_targets():
                tid = str(t.get("targetId") or "")
                if t.get("type") == "page" and tid:
                    before_ids.add(tid)
                    turl = str(t.get("url") or "").rstrip("/").lower()
                    if turl == want_clean or turl.startswith(f"{want_clean}?"):
                        try:
                            CDP_CLIENT.call("Target.activateTarget", {"targetId": tid})
                        except Exception:
                            pass
                        _apply_chromium_color_scheme_to_target(tid)
                        return {
                            "ok": True,
                            "app": app_id,
                            "pid": ch_pid,
                            "targetId": tid,
                            "openedUrl": url,
                            "alreadyRunning": True,
                            "cdp": True,
                        }
        except Exception:
            pass

        chromium_bin = (
            CHROMIUM_DIRECT_BIN
            if os.path.isfile(CHROMIUM_DIRECT_BIN) and os.access(CHROMIUM_DIRECT_BIN, os.X_OK)
            else (shutil.which("chromium") or "chromium")
        )
        try:
            fwd = subprocess.run(
                [chromium_bin, "--no-sandbox", f"--user-data-dir={PROFILE_DIR}", f"--app={url}"],
                env=_gui_env(_chromium_wayland_display()),
                capture_output=True,
                text=True,
                timeout=6.0,
            )
            if fwd.returncode == 0:
                new_tid: str | None = None
                deadline = time.time() + 1.8
                while time.time() < deadline:
                    try:
                        for t in CDP_CLIENT.get_targets():
                            tid = str(t.get("targetId") or "")
                            if t.get("type") == "page" and tid and tid not in before_ids:
                                new_tid = tid
                                break
                    except Exception:
                        break
                    if new_tid:
                        break
                    time.sleep(0.08)
                if new_tid:
                    _apply_chromium_color_scheme_to_target(new_tid)
                else:
                    _sync_chromium_color_scheme_async()
                return {
                    "ok": True,
                    "app": app_id,
                    "pid": ch_pid,
                    "openedUrl": url,
                    "alreadyRunning": False,
                    "cdp": True,
                    **({"targetId": new_tid} if new_tid else {}),
                }
        except Exception:
            pass

    if chromium_running and CDP_CLIENT is not None and not CDP_CLIENT._closed:
        try:
            created = CDP_CLIENT.call("Target.createTarget", {"url": url, "newWindow": True})
            new_tid = (created.get("result") or {}).get("targetId")
            if new_tid:
                try:
                    CDP_CLIENT.call("Target.activateTarget", {"targetId": new_tid})
                except Exception:
                    pass
                _apply_chromium_color_scheme_to_target(new_tid)
                return {
                    "ok": True,
                    "app": app_id,
                    "pid": ch_pid,
                    "targetId": new_tid,
                    "openedUrl": url,
                    "alreadyRunning": False,
                    "cdp": True,
                }
        except Exception:
            pass

    res = launch_chromium([f"--app={url}"])
    if res.get("ok"):
        return {
            "ok": True,
            "app": app_id,
            "pid": res.get("pid"),
            "openedUrl": url,
            "alreadyRunning": False,
            "cdp": True,
        }
    return res


def _normalize_chromium_arg_url(raw: str) -> str:
    clean = raw.strip()
    if clean.startswith("/workspace"):
        encoded = urllib.parse.quote(clean, safe="/")
        return f"file://{encoded}"
    return clean


def _build_direct_launch_cmd(abs_path: str, clean_args: list[str]) -> list[str]:
    lower = abs_path.lower()
    if lower.endswith(".py"):
        return ["python3", abs_path, *clean_args]
    if lower.endswith(".sh"):
        return ["bash", abs_path, *clean_args]
    if lower.endswith(".appimage"):
        return [abs_path, "--no-sandbox", *clean_args]
    parent = os.path.dirname(abs_path)
    if any(os.path.exists(os.path.join(parent, m)) for m in ELECTRON_MARKERS):
        return [
            abs_path,
            "--no-sandbox",
            "--ozone-platform=wayland",
            "--enable-features=UseOzonePlatform",
            "--disable-gpu-sandbox",
            "--disable-dev-shm-usage",
            *clean_args,
        ]
    return [abs_path, *clean_args]


def _launch_direct_target(target: str, clean_args: list[str]) -> dict | None:
    """Allow users and Agents to directly open a Web URL, local HTML app, or custom GUI script/binary."""
    raw = (target or "").strip()
    if not raw:
        return None

    # 1. Direct http(s):// or file:///workspace/... URL -> open tab inside Chromium
    if raw.startswith(("http://", "https://", "file://")):
        try:
            valid_url = validate_browser_url(raw)
        except ValueError as err:
            return {"ok": False, "error": str(err)}
        ensure_workspace_subdirs()
        return open_url_in_chromium(valid_url)

    # 2. Direct path under /workspace or /opt/hi0-apps/user
    if raw.startswith("/"):
        if not os.path.isfile(raw):
            return {"ok": False, "error": f"App target not found: {raw}"}
        if not _is_under_roots(raw, ALLOWED_DIRECT_LAUNCH_ROOTS):
            return {
                "ok": False,
                "error": f"Direct launch path must live under {WORKSPACE_DIR} or {USER_APPS_DIR}",
            }
        real_path = os.path.realpath(raw)
        if real_path.lower().endswith((".html", ".htm")):
            file_url = f"file://{urllib.parse.quote(real_path, safe='/')}"
            ensure_workspace_subdirs()
            return open_url_in_chromium(file_url)

        ensure_workspace_subdirs()
        cmd = _build_direct_launch_cmd(real_path, clean_args)
        env = _gui_env()
        proc_key = f"direct-{hashlib.sha1(real_path.encode('utf-8')).hexdigest()[:8]}"
        log_path = os.path.join(LOG_DIR, f"hi0-{proc_key}.log")
        log_offset = os.path.getsize(log_path) if os.path.exists(log_path) else 0
        _clear_launch_issue(proc_key)
        log_file = open(log_path, "ab")
        try:
            proc = subprocess.Popen(
                cmd,
                cwd=os.path.dirname(real_path),
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
        finally:
            log_file.close()
        with PROC_LOCK:
            RETIRED_PROCS.append(proc)
        early_err = _probe_or_watch_launch(
            proc_key,
            proc,
            log_path,
            log_offset,
            title=os.path.basename(real_path),
            quick_probe_sec=0.85,
        )
        if early_err is not None:
            early_err["directTarget"] = real_path
            return early_err
        return {
            "ok": True,
            "app": proc_key,
            "directTarget": real_path,
            "pid": proc.pid,
            "alreadyRunning": False,
        }

    return None


def _is_loopback_port_open(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.35):
            return True
    except OSError:
        return False


KNOWN_X11_INCOMPATIBLE_APPS: dict[str, str] = {
    "onlyoffice": "ONLYOFFICE 原生桌面端硬依赖 X11；推荐使用内置 LibreOffice，或在商店使用 Google Workspace / Microsoft 365 / 腾讯文档网页版。",
    "onlyoffice-desktopeditors": "ONLYOFFICE 原生桌面端硬依赖 X11；推荐使用内置 LibreOffice，或在商店使用 Google Workspace / Microsoft 365 / 腾讯文档网页版。",
    "vlc": "VLC 3 的 Qt 界面硬依赖 X11；推荐使用内置「视频（Celluloid）」或命令行 ffmpeg。",
    "krita": "Debian ARM64 下 Krita 5 硬依赖 X11；推荐使用商店中的 GIMP、Inkscape 或 Canva / Figma。",
    "wechat": "微信 Linux 原生客户端硬依赖 X11，无法在纯 Wayland 下运行。",
    "weixin": "微信 Linux 原生客户端硬依赖 X11，无法在纯 Wayland 下运行。",
    "com.tencent.wechat": "微信 Linux 原生客户端硬依赖 X11，无法在纯 Wayland 下运行。",
    "dingtalk": "钉钉 Linux 原生客户端依赖 X11；建议使用钉钉网页版，或商店中的飞书 / Slack。",
    "com.alibabainc.dingtalk": "钉钉 Linux 原生客户端依赖 X11；建议使用钉钉网页版，或商店中的飞书 / Slack。",
    "idea": "IntelliJ IDEA 默认基于 Java Swing X11；推荐使用商店中的 VS Code。",
    "intellij-idea": "IntelliJ IDEA 默认基于 Java Swing X11；推荐使用商店中的 VS Code。",
    "pycharm": "PyCharm 默认基于 Java Swing X11；推荐使用商店中的 VS Code、marimo 或 JupyterLab。",
    "webstorm": "WebStorm 默认基于 Java Swing X11；推荐使用商店中的 VS Code。",
    "goland": "GoLand 默认基于 Java Swing X11；推荐使用商店中的 VS Code。",
    "clion": "CLion 默认基于 Java Swing X11；推荐使用商店中的 VS Code。",
    "android-studio": "Android Studio 默认基于 Java Swing X11；推荐使用商店中的 VS Code。",
    "bruno": "Bruno 桌面窗口在纯 Wayland 下无法正常映射；推荐使用商店中的 Hoppscotch。",
    "rstudio": "RStudio 默认 Qt/X11 配置不兼容纯 Wayland；推荐使用商店中的 marimo 或 JupyterLab。",
    "wps-office": "WPS Linux 仅提供 X11/x86_64 构建；推荐使用内置 LibreOffice 或腾讯文档 / Google Workspace / Microsoft 365 网页版。",
    "xmind": "Xmind 原生桌面端依赖 X11；推荐使用商店中的 Miro、Excalidraw 或 Notion。",
}

X11_FAILURE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"GHOST:.*failed to initialize display.*X11", re.IGNORECASE),
    re.compile(r"QXcbConnection:\s*Could not connect to display", re.IGNORECASE),
    re.compile(r"qt\.qpa\.xcb:\s*could not connect to display", re.IGNORECASE),
    re.compile(r'Could not load the Qt platform plugin ["\']wayland["\']', re.IGNORECASE),
    re.compile(r"Available platform plugins are:\s*(?!.*wayland).*xcb", re.IGNORECASE),
    re.compile(r"no suitable interface module", re.IGNORECASE),
    re.compile(
        r"cannot open display|Unable to open X display|Failed to connect to X server|Missing X server or \$DISPLAY",
        re.IGNORECASE,
    ),
    re.compile(r"Error:\s*no DISPLAY environment variable", re.IGNORECASE),
    re.compile(r"java\.awt\.HeadlessException.*No X11 DISPLAY", re.IGNORECASE),
    re.compile(r"Gtk-WARNING\s*\*\*:\s*.*cannot open display", re.IGNORECASE),
    re.compile(r"Unable to initialize gtk:\s*Could not open display", re.IGNORECASE),
    re.compile(
        r"XOpenDisplay\(\) failed|Can't open display|The X11 connection broke|Failed to open X11 display",
        re.IGNORECASE,
    ),
    re.compile(r"ozone_platform_x11|Missing X server", re.IGNORECASE),
)

LAUNCH_ISSUES_LOCK = threading.Lock()
RECENT_LAUNCH_ISSUES: dict[str, dict] = {}
LAUNCH_ISSUE_TTL_SEC = 120.0


def _normalize_compat_key(raw: str) -> str:
    text = os.path.basename((raw or "").strip()).lower()
    for suf in (".deb", ".appimage", ".tar.gz", ".tgz", ".tar.xz", ".tar.bz2", ".zip", ".desktop"):
        if text.endswith(suf):
            text = text[: -len(suf)]
            break
    text = re.sub(r"[_-](?:linux|arm64|aarch64|amd64|x86_64|v?\d+(?:\.\d+)*).*$", "", text)
    return text.strip("._- ")


def check_known_x11_warning(pkg_or_id: str, title: str | None = None) -> dict | None:
    """Return a structured Pure-Wayland incompatibility warning if pkg_or_id is a known X11-only app."""
    raw = (pkg_or_id or "").strip().lower()
    norm = _normalize_compat_key(raw)
    suggestion = KNOWN_X11_INCOMPATIBLE_APPS.get(raw) or KNOWN_X11_INCOMPATIBLE_APPS.get(norm)
    if not suggestion:
        for key, hint in KNOWN_X11_INCOMPATIBLE_APPS.items():
            if norm == key or norm.startswith(f"{key}-") or norm.startswith(f"{key}_"):
                suggestion = hint
                break
    if not suggestion:
        return None
    display_title = (title or norm or pkg_or_id or "该应用").strip()
    reason = "Hi0 采用纯 Wayland 桌面环境，未启用 XWayland 兼容层，仅支持传统 X11 图形界面的应用无法打开窗口。"
    return {
        "code": "WAYLAND_INCOMPATIBLE",
        "app": norm or raw,
        "title": display_title,
        "reason": reason,
        "suggestion": suggestion,
        "message": f"「{display_title}」可能不兼容 Hi0 纯 Wayland 环境：{suggestion}",
    }


def diagnose_wayland_incompatibility(
    app_id: str,
    log_text: str,
    *,
    exit_code: int | None = None,
    title: str | None = None,
) -> dict | None:
    """Inspect startup stderr/stdout for X11-only / Wayland-incompatible signatures."""
    text = (log_text or "").strip()
    matched_lines: list[str] = []
    if text:
        for line in text.splitlines():
            for pat in X11_FAILURE_PATTERNS:
                if pat.search(line):
                    matched_lines.append(line.strip())
                    break

    known = check_known_x11_warning(app_id, title=title)
    if not matched_lines and not (known and exit_code is not None and exit_code != 0):
        return None

    display_title = (title or (known["title"] if known else app_id) or app_id).strip()
    reason = "Hi0 采用纯 Wayland 桌面环境，未启用 XWayland 兼容层；该应用仅支持传统 X11 图形界面，因此无法打开窗口。"
    suggestion = (
        known["suggestion"]
        if known
        else "建议优先使用该服务的网页版（在商店或浏览器直接打开）、Hi0 应用商店中已验证的原生替代品，或通过终端以无头命令行方式运行。"
    )
    snippet = "\n".join(matched_lines[-6:]) if matched_lines else text[-320:]
    return {
        "incompatible": True,
        "code": "WAYLAND_INCOMPATIBLE",
        "app": app_id,
        "title": display_title,
        "reason": reason,
        "suggestion": suggestion,
        "error": f"「{display_title}」不兼容 Hi0 纯 Wayland 环境：该应用仅支持传统 X11 图形界面，而 Hi0 未启用 XWayland 兼容层。{suggestion}",
        "logSnippet": snippet[-360:],
        "exitCode": exit_code,
        "detectedAt": round(time.time(), 3),
    }


def _read_log_tail_since(log_path: str, offset: int, max_bytes: int = 16384) -> str:
    try:
        with open(log_path, "rb") as f:
            f.seek(max(0, offset))
            raw = f.read(max_bytes)
        return raw.decode("utf-8", errors="replace")
    except OSError:
        return ""


def _record_launch_issue(issue: dict) -> None:
    app_key = str(issue.get("app") or "").strip()
    if not app_key:
        return
    now = time.time()
    with LAUNCH_ISSUES_LOCK:
        for k in list(RECENT_LAUNCH_ISSUES.keys()):
            if now - float(RECENT_LAUNCH_ISSUES[k].get("detectedAt") or 0) > LAUNCH_ISSUE_TTL_SEC:
                RECENT_LAUNCH_ISSUES.pop(k, None)
        RECENT_LAUNCH_ISSUES[app_key] = issue


def _clear_launch_issue(app_id: str) -> None:
    with LAUNCH_ISSUES_LOCK:
        RECENT_LAUNCH_ISSUES.pop(app_id, None)


def get_recent_launch_issues(app_id: str | None = None) -> list[dict]:
    now = time.time()
    with LAUNCH_ISSUES_LOCK:
        stale = [
            k
            for k, v in RECENT_LAUNCH_ISSUES.items()
            if now - float(v.get("detectedAt") or 0) > LAUNCH_ISSUE_TTL_SEC
        ]
        for k in stale:
            RECENT_LAUNCH_ISSUES.pop(k, None)
        if app_id:
            rec = RECENT_LAUNCH_ISSUES.get(app_id)
            return [dict(rec)] if rec else []
        return [dict(v) for v in sorted(RECENT_LAUNCH_ISSUES.values(), key=lambda x: float(x.get("detectedAt") or 0), reverse=True)[:10]]


def _watch_startup_crash(
    app_id: str,
    proc: subprocess.Popen,
    log_path: str,
    log_offset: int,
    title: str | None,
    watch_sec: float = 6.0,
) -> None:
    try:
        exit_code = proc.wait(timeout=watch_sec)
    except subprocess.TimeoutExpired:
        return
    except Exception:
        return
    if exit_code == 0:
        return
    new_log = _read_log_tail_since(log_path, log_offset)
    diag = diagnose_wayland_incompatibility(app_id, new_log, exit_code=exit_code, title=title)
    if diag:
        _record_launch_issue(diag)
        with PROC_LOCK:
            if PROCESSES.get(app_id) is proc:
                PROCESSES.pop(app_id, None)


def _probe_or_watch_launch(
    app_id: str,
    proc: subprocess.Popen,
    log_path: str,
    log_offset: int,
    *,
    title: str | None = None,
    quick_probe_sec: float = 0.85,
) -> dict | None:
    """Detect fast X11/Wayland startup crashes synchronously and watch slower crashes asynchronously."""
    deadline = time.monotonic() + max(0.0, quick_probe_sec)
    while time.monotonic() < deadline:
        rc = proc.poll()
        if rc is not None:
            if rc != 0:
                new_log = _read_log_tail_since(log_path, log_offset)
                diag = diagnose_wayland_incompatibility(app_id, new_log, exit_code=rc, title=title)
                if diag:
                    _record_launch_issue(diag)
                    with PROC_LOCK:
                        if PROCESSES.get(app_id) is proc:
                            PROCESSES.pop(app_id, None)
                    return {"ok": False, **diag}
            return None
        time.sleep(0.05)

    # Still running after quick probe: watch asynchronously up to 6s for slower X11 startup failures.
    t = threading.Thread(
        target=_watch_startup_crash,
        args=(app_id, proc, log_path, log_offset, title, 6.0),
        daemon=True,
    )
    t.start()
    return None


def launch_local_service_app(entry: dict, extra_args: list[str] | None = None) -> dict:
    """Start an on-demand 127.0.0.1 local web service (e.g. marimo / JupyterLab) and open its Chromium --app window."""
    app_id = str(entry.get("id") or "local-app")
    svc = entry.get("localService") or {}
    port = int(svc.get("port") or 0)
    url = str(svc.get("url") or f"http://127.0.0.1:{port}")
    cmd = [str(x) for x in (svc.get("cmd") or []) if str(x).strip()]
    cwd = str(svc.get("cwd") or WORKSPACE_DIR)
    if port < 1024 or port > 65535 or not cmd:
        return {"ok": False, "error": f"Invalid localService configuration for {app_id}"}

    svc_key = f"svc:{app_id}"
    if not _is_loopback_port_open(port):
        env = _gui_env()
        extra_env = entry.get("waylandEnv")
        if isinstance(extra_env, dict):
            for k, v in extra_env.items():
                if isinstance(k, str) and isinstance(v, str):
                    env[k] = v
        _apply_gpu_env(env)
        os.makedirs(cwd, exist_ok=True)
        log_path = os.path.join(LOG_DIR, f"hi0-svc-{app_id}.log")
        log_file = open(log_path, "ab")
        try:
            svc_proc = subprocess.Popen(
                cmd,
                cwd=cwd,
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
        finally:
            log_file.close()
        with PROC_LOCK:
            PROCESSES[svc_key] = svc_proc

        deadline = time.time() + 18.0
        ready = False
        while time.time() < deadline:
            if svc_proc.poll() is not None:
                return {"ok": False, "error": f"Local service {app_id} exited prematurely (code {svc_proc.returncode})"}
            if _is_loopback_port_open(port):
                ready = True
                break
            time.sleep(0.25)
        if not ready:
            return {"ok": False, "error": f"Local service {app_id} did not bind 127.0.0.1:{port} in time"}

    target_url = url
    if extra_args and extra_args[0].startswith(("http://127.0.0.1:", "/")):
        target_url = extra_args[0] if extra_args[0].startswith("http://") else f"{url.rstrip('/')}{extra_args[0]}"
    return _launch_local_service_window(app_id, target_url)


def launch_app(app: str, args: list[str] | None = None) -> dict:
    _, by_id = _resolve_all_apps()
    clean_args = [str(a).strip() for a in (args or []) if isinstance(a, str) and str(a).strip()]
    if app in ("canvas", "draw-guess", "webapp-draw-guess"):
        ensure_workspace_subdirs()
        return _launch_local_service_window("canvas", f"http://127.0.0.1:{LAUNCHER_PORT}/apps/canvas")
    entry = by_id.get(app)
    if not entry:
        direct = _launch_direct_target(app, clean_args)
        if direct is not None:
            return direct
        return {"ok": False, "error": f"Unknown app: {app}"}
    if entry.get("kind") == "cli":
        bin_name = str(entry.get("bin") or app)
        return {"ok": False, "error": f"{app} is a CLI tool; run '{bin_name}' inside Terminal"}

    reap_retired_procs()

    if not is_entry_installed(entry):
        return {"ok": False, "error": f"App {app} is not installed yet"}

    if isinstance(entry.get("localService"), dict):
        ensure_workspace_subdirs()
        return launch_local_service_app(entry, clean_args)

    existing_proc: subprocess.Popen | None = None
    with PROC_LOCK:
        proc = PROCESSES.get(app)
        if proc is not None and proc.poll() is None:
            existing_proc = proc

    if existing_proc is not None:
        if not clean_args:
            if app == "chromium":
                with BROWSER_TABS_LOCK:
                    has_tabs = len(BROWSER_TABS) > 0
                if not has_tabs and CDP_CLIENT is not None and not CDP_CLIENT._closed:
                    tab_res = create_browser_tab("https://example.org")
                    if tab_res.get("ok"):
                        return {
                            "ok": True,
                            "app": app,
                            "pid": existing_proc.pid,
                            "alreadyRunning": True,
                            "tabId": (tab_res.get("tab") or {}).get("id"),
                        }
            return {"ok": True, "app": app, "pid": existing_proc.pid, "alreadyRunning": True}
        if app == "chromium":
            target_url = _normalize_chromium_arg_url(clean_args[0])
            try:
                _reject_self_console_loopback(target_url)
            except ValueError as err:
                return {"ok": False, "error": str(err)}
            return open_url_in_chromium(target_url)

        ensure_workspace_subdirs()
        cmd = build_app_cmd(app, clean_args, entry=entry)
        env = _gui_env()
        for hint_key in ("waylandHints", "waylandEnv"):
            hints = entry.get(hint_key)
            if isinstance(hints, dict):
                for k, v in hints.items():
                    if isinstance(k, str) and isinstance(v, str) and k != "GTK_THEME":
                        env[k] = v
        _apply_gpu_env(env)
        log_file = open(os.path.join(LOG_DIR, f"hi0-{app}.log"), "ab")
        try:
            helper_proc = subprocess.Popen(
                cmd,
                env=env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
        finally:
            log_file.close()
        with PROC_LOCK:
            RETIRED_PROCS.append(helper_proc)
        return {
            "ok": True,
            "app": app,
            "pid": helper_proc.pid,
            "alreadyRunning": True,
            "forwardedArgs": clean_args,
        }

    ensure_workspace_subdirs()
    if app == "chromium":
        normalized_args = [_normalize_chromium_arg_url(a) for a in clean_args] if clean_args else None
        if normalized_args:
            for arg in normalized_args:
                candidate = arg[len("--app="):] if arg.startswith("--app=") else arg
                try:
                    _reject_self_console_loopback(candidate)
                except ValueError as err:
                    return {"ok": False, "error": str(err)}
        return launch_chromium(normalized_args)

    if app == "obsidian":
        _sync_obsidian_config(CURRENT_THEME == "dark")
    elif app == "siyuan":
        _sync_siyuan_config(CURRENT_THEME == "dark")
        _patch_siyuan_native_frame()

    cmd = build_app_cmd(app, clean_args or None, entry=entry)
    env = _gui_env()
    for hint_key in ("waylandHints", "waylandEnv"):
        hints = entry.get(hint_key)
        if isinstance(hints, dict):
            for k, v in hints.items():
                if isinstance(k, str) and isinstance(v, str) and k != "GTK_THEME":
                    env[k] = v
    _apply_gpu_env(env)
    launch_cwd = entry.get("cwd") if isinstance(entry.get("cwd"), str) and os.path.isdir(entry["cwd"]) else None
    log_path = os.path.join(LOG_DIR, f"hi0-{app}.log")
    log_offset = os.path.getsize(log_path) if os.path.exists(log_path) else 0
    _clear_launch_issue(app)
    log_file = open(log_path, "ab")
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=launch_cwd,
            env=env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    finally:
        log_file.close()
    with PROC_LOCK:
        old = PROCESSES.get(app)
        if old is not None and old is not proc:
            RETIRED_PROCS.append(old)
        PROCESSES[app] = proc
    is_verified_builtin = bool(entry.get("preinstalled")) or entry.get("kind") in ("builtin", "catalog")
    early_err = _probe_or_watch_launch(
        app,
        proc,
        log_path,
        log_offset,
        title=str(entry.get("title") or app),
        quick_probe_sec=0.15 if is_verified_builtin else 0.85,
    )
    if early_err is not None:
        return early_err
    return {"ok": True, "app": app, "pid": proc.pid, "alreadyRunning": False}


def _record_installed_pkg(pkg: str) -> None:
    manifest = load_apps_manifest()
    pkgs = list(manifest.get("installedPackages") or [])
    if pkg not in pkgs:
        pkgs.append(pkg)
        manifest["installedPackages"] = pkgs
        save_apps_manifest(manifest)


def _download_artifact(url: str, dst_path: str, expected_sha256: str | None = None) -> str:
    """Download an official https artifact and optionally verify its SHA-256 digest."""
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError(f"Artifact URL must use HTTPS: {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "hi0-computer-installer/2.2"})
    h = hashlib.sha256()
    tmp_path = f"{dst_path}.part.{os.getpid()}"
    try:
        with urllib.request.urlopen(req, timeout=240) as resp, open(tmp_path, "wb") as out:
            while True:
                chunk = resp.read(256 * 1024)
                if not chunk:
                    break
                out.write(chunk)
                h.update(chunk)
        digest = h.hexdigest()
        if expected_sha256 and digest.lower() != expected_sha256.strip().lower():
            raise ValueError(f"SHA-256 mismatch: expected {expected_sha256}, got {digest}")
        os.replace(tmp_path, dst_path)
        return digest
    except Exception:
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except OSError:
            pass
        raise


def _extract_tarball_static(archive_path: str, app_id: str) -> str:
    """Statically extract a .tar.gz/.tar.xz/.tar.bz2 into /opt/hi0-apps/opt/<app_id> and link /opt/<app_id>."""
    if not re.match(r"^[a-z0-9][a-z0-9._-]{0,63}$", app_id):
        raise ValueError(f"Invalid tarball appId: {app_id}")
    opt_store = "/opt/hi0-apps/opt"
    os.makedirs(opt_store, exist_ok=True)
    target_dir = os.path.join(opt_store, app_id)
    staging_dir = f"{target_dir}.staging.{os.getpid()}"
    shutil.rmtree(staging_dir, ignore_errors=True)
    os.makedirs(staging_dir, exist_ok=True)
    try:
        real_staging = os.path.realpath(staging_dir)
        with tarfile.open(archive_path, "r:*") as tf:
            for member in tf.getmembers():
                dest = os.path.realpath(os.path.join(real_staging, member.name))
                if not dest.startswith(real_staging + os.sep) and dest != real_staging:
                    raise ValueError(f"Unsafe tarball member path: {member.name}")
                if member.issym() or member.islnk():
                    link_base = os.path.dirname(dest) if member.issym() else real_staging
                    link_target = os.path.realpath(os.path.join(link_base, member.linkname))
                    if not link_target.startswith(real_staging + os.sep) and link_target != real_staging:
                        raise ValueError(f"Unsafe tarball link target: {member.name} -> {member.linkname}")
                elif member.isdev() or member.isfifo():
                    raise ValueError(f"Unsupported special tarball member: {member.name}")
            try:
                tf.extractall(staging_dir, filter="data")
            except TypeError:
                tf.extractall(staging_dir)
        entries = [e for e in os.listdir(staging_dir) if not e.startswith(".")]
        src_root = staging_dir
        if len(entries) == 1 and os.path.isdir(os.path.join(staging_dir, entries[0])):
            src_root = os.path.join(staging_dir, entries[0])
        shutil.rmtree(target_dir, ignore_errors=True)
        shutil.move(src_root, target_dir)
        shutil.rmtree(staging_dir, ignore_errors=True)
    except Exception:
        shutil.rmtree(staging_dir, ignore_errors=True)
        raise

    opt_link = f"/opt/{app_id}"
    try:
        if os.path.islink(opt_link) or not os.path.exists(opt_link):
            subprocess.run(
                ["sudo", "/usr/local/sbin/hi0-install-app", "--link-opt", app_id],
                capture_output=True,
                timeout=10,
            )
    except Exception:
        pass
    if not os.path.exists(opt_link):
        try:
            os.symlink(target_dir, opt_link)
        except OSError:
            pass
    return target_dir


def install_apt_packages(packages: list[str]) -> dict:
    """Install one or more validated APT packages in a single apt-get transaction."""
    clean_pkgs: list[str] = []
    seen: set[str] = set()
    for raw in packages:
        pkg = str(raw or "").strip()
        if not pkg:
            continue
        if not PKG_NAME_RE.match(pkg):
            return {"ok": False, "error": f"Invalid Debian package name: {pkg}", "status": 400}
        if pkg not in seen:
            seen.add(pkg)
            clean_pkgs.append(pkg)
    if not clean_pkgs:
        return {"ok": False, "error": "At least one package name is required", "status": 400}

    with INSTALL_LOCK:
        missing = [p for p in clean_pkgs if not _is_dpkg_installed(p)]
        if not missing:
            for p in clean_pkgs:
                _record_installed_pkg(p)
            return {
                "ok": True,
                "packages": clean_pkgs,
                "installed": [],
                "alreadyInstalled": True,
            }
        res = subprocess.run(
            ["sudo", "/usr/local/sbin/hi0-install-app", *missing],
            capture_output=True,
            text=True,
            timeout=max(240, min(600, 60 * len(missing))),
        )
        if res.returncode != 0:
            return {
                "ok": False,
                "error": f"Install failed ({res.returncode}): {res.stderr[-500:]}",
                "status": 500,
            }
        for p in clean_pkgs:
            _record_installed_pkg(p)
        warnings = [w for p in clean_pkgs if (w := check_known_x11_warning(p)) is not None]
        out: dict = {
            "ok": True,
            "packages": clean_pkgs,
            "installed": missing,
            "alreadyInstalled": False,
        }
        if warnings:
            out["compatibilityWarning"] = warnings[0]
            out["compatibilityWarnings"] = warnings
        return out


def install_app(
    app: str,
    pkg: str | None = None,
    extra_packages: list[str] | None = None,
    kind: str | None = None,
    artifact_url: str | None = None,
    artifact_sha256: str | None = None,
) -> dict:
    _, by_id = _resolve_all_apps()
    meta = by_id.get(app)
    if meta and meta.get("preinstalled"):
        return {"ok": False, "error": f"App {app} is already preinstalled", "status": 400}

    resolved_kind = (
        kind
        or (str(meta.get("installKind") or meta.get("kind") or "") if meta else "")
    ).strip().lower()
    if resolved_kind == "webapp" or (meta and meta.get("kind") == "webapp"):
        manifest = load_apps_manifest()
        existing = {str(w["id"]) for w in manifest["webApps"]}
        if app not in existing and meta:
            manifest["webApps"].append(
                {
                    "id": str(meta["id"]),
                    "title": str(meta.get("title") or app),
                    "url": str(meta.get("url") or ""),
                    "category": str(meta.get("category") or "web"),
                    "description": str(meta.get("description") or meta.get("url") or ""),
                }
            )
            save_apps_manifest(manifest)
            return {"ok": True, "app": app, "alreadyInstalled": False}
        return {"ok": True, "app": app, "alreadyInstalled": True}

    import platform as _platform

    def _current_guest_arch() -> str:
        m = _platform.machine().lower()
        if m in ("aarch64", "arm64"):
            return "arm64"
        if m in ("x86_64", "amd64"):
            return "amd64"
        return "arm64"

    guest_arch = _current_guest_arch()
    meta_urls = meta.get("artifactUrls") if isinstance(meta, dict) else None
    meta_shas = meta.get("artifactSha256ByArch") if isinstance(meta, dict) else None
    meta_url = (
        str(meta_urls.get(guest_arch))
        if isinstance(meta_urls, dict) and meta_urls.get(guest_arch)
        else (str(meta.get("artifactUrl")) if meta and meta.get("artifactUrl") else "")
    )
    meta_sha = (
        str(meta_shas.get(guest_arch))
        if isinstance(meta_shas, dict) and meta_shas.get(guest_arch)
        else (
            str(meta.get("artifactSha256"))
            if guest_arch == "arm64" and meta and meta.get("artifactSha256")
            else ""
        )
    )
    url_to_dl = (artifact_url or meta_url).strip()
    sha_expected = (artifact_sha256 or meta_sha).strip() or None

    if resolved_kind == "deb-url" or (url_to_dl and url_to_dl.lower().endswith(".deb")):
        if not url_to_dl:
            return {"ok": False, "error": f"Missing artifactUrl for deb-url app {app}", "status": 400}
        with INSTALL_LOCK:
            if meta is not None and is_entry_installed(meta):
                return {"ok": True, "app": app, "alreadyInstalled": True}
            dl_path = f"/tmp/hi0-store-{re.sub(r'[^a-zA-Z0-9._-]+', '_', app)}.deb"
            try:
                digest = _download_artifact(url_to_dl, dl_path, sha_expected)
            except Exception as err:
                return {"ok": False, "error": f"Download failed: {err}", "status": 502}
            try:
                res = subprocess.run(
                    ["sudo", "/usr/local/sbin/hi0-install-app", dl_path],
                    capture_output=True,
                    text=True,
                    timeout=360,
                )
            finally:
                try:
                    os.remove(dl_path)
                except OSError:
                    pass
            if res.returncode != 0:
                return {
                    "ok": False,
                    "error": f"Install failed ({res.returncode}): {res.stderr[-500:]}",
                    "status": 500,
                }
            if app == "siyuan":
                _patch_siyuan_native_frame()
                _sync_siyuan_config(CURRENT_THEME == "dark")
            return {"ok": True, "app": app, "sha256": digest, "alreadyInstalled": False}

    if meta and meta.get("pipPackage"):
        pip_pkg = str(meta.get("pipPackage")).strip()
        with INSTALL_LOCK:
            if is_entry_installed(meta):
                return {"ok": True, "app": app, "alreadyInstalled": True}
            env = _gui_env()
            env["PYTHONUSERBASE"] = "/opt/hi0-apps/user/py-tools"
            os.makedirs("/opt/hi0-apps/user/py-tools", exist_ok=True)
            os.makedirs("/opt/hi0-apps/user/bin", exist_ok=True)
            res = subprocess.run(
                ["pip3", "install", "-q", "--break-system-packages", "--user", pip_pkg],
                env=env,
                capture_output=True,
                text=True,
                timeout=300,
            )
            if res.returncode != 0:
                return {
                    "ok": False,
                    "error": f"pip install failed ({res.returncode}): {(res.stderr or res.stdout)[-500:]}",
                    "status": 500,
                }
            bin_name = str(meta.get("bin") or app)
            src_bin = f"/opt/hi0-apps/user/py-tools/bin/{bin_name}"
            dst_bin = f"/opt/hi0-apps/user/bin/{bin_name}"
            if os.path.isfile(src_bin):
                try:
                    if os.path.lexists(dst_bin):
                        os.unlink(dst_bin)
                    os.symlink(src_bin, dst_bin)
                except OSError:
                    pass
            return {"ok": True, "app": app, "alreadyInstalled": False}

    if resolved_kind == "tarball":
        if not url_to_dl:
            return {"ok": False, "error": f"Missing artifactUrl for tarball app {app}", "status": 400}
        with INSTALL_LOCK:
            if meta is not None and is_entry_installed(meta):
                return {"ok": True, "app": app, "alreadyInstalled": True}
            ext = ".tar.xz" if ".tar.xz" in url_to_dl.lower() else (".tar.bz2" if ".tar.bz2" in url_to_dl.lower() else ".tar.gz")
            dl_path = f"/tmp/hi0-store-{re.sub(r'[^a-zA-Z0-9._-]+', '_', app)}{ext}"
            try:
                digest = _download_artifact(url_to_dl, dl_path, sha_expected)
                extracted_dir = _extract_tarball_static(dl_path, app)
            except Exception as err:
                return {"ok": False, "error": f"Tarball install failed: {err}", "status": 500}
            finally:
                try:
                    os.remove(dl_path)
                except OSError:
                    pass
            return {"ok": True, "app": app, "dir": extracted_dir, "sha256": digest, "alreadyInstalled": False}

    target_pkg = (pkg or (str(meta.get("pkg")) if meta and meta.get("pkg") else app)).strip()
    is_local_deb = target_pkg.lower().endswith(".deb")
    if is_local_deb:
        if not os.path.isfile(target_pkg) or not _is_under_roots(target_pkg, ALLOWED_LOCAL_DEB_ROOTS):
            return {
                "ok": False,
                "error": f"Invalid or disallowed local .deb path: {target_pkg}",
                "status": 400,
            }
        abs_deb = os.path.realpath(target_pkg)
        with INSTALL_LOCK:
            res = subprocess.run(
                ["sudo", "/usr/local/sbin/hi0-install-app", abs_deb],
                capture_output=True,
                text=True,
                timeout=240,
            )
            if res.returncode != 0:
                return {
                    "ok": False,
                    "error": f"Install failed ({res.returncode}): {res.stderr[-500:]}",
                    "status": 500,
                }
            out: dict = {"ok": True, "app": app, "deb": os.path.basename(abs_deb), "alreadyInstalled": False}
            warn = check_known_x11_warning(app) or check_known_x11_warning(os.path.basename(abs_deb))
            if warn:
                out["compatibilityWarning"] = warn
            return out

    if not PKG_NAME_RE.match(target_pkg):
        return {"ok": False, "error": f"Invalid Debian package name: {target_pkg}", "status": 400}

    extras: list[str] = []
    raw_extras = extra_packages if extra_packages is not None else (meta.get("extraPackages") if meta else [])
    for ep in raw_extras or []:
        clean_ep = str(ep).strip()
        if clean_ep and PKG_NAME_RE.match(clean_ep) and clean_ep != target_pkg and clean_ep not in extras:
            extras.append(clean_ep)

    with INSTALL_LOCK:
        already = (meta is not None and is_entry_installed(meta)) or _is_dpkg_installed(target_pkg)
        missing_pkgs = [p for p in [target_pkg, *extras] if not _is_dpkg_installed(p)]
        if already and not missing_pkgs:
            _record_installed_pkg(target_pkg)
            return {"ok": True, "app": app, "pkg": target_pkg, "alreadyInstalled": True}
        for install_target in (missing_pkgs or [target_pkg]):
            res = subprocess.run(
                ["sudo", "/usr/local/sbin/hi0-install-app", install_target],
                capture_output=True,
                text=True,
                timeout=360,
            )
            if res.returncode != 0:
                return {
                    "ok": False,
                    "error": f"Install failed for {install_target} ({res.returncode}): {res.stderr[-500:]}",
                    "status": 500,
                }
            _record_installed_pkg(install_target)
        out: dict = {"ok": True, "app": app, "pkg": target_pkg, "extraPackages": extras, "alreadyInstalled": False}
        warn = check_known_x11_warning(target_pkg) or check_known_x11_warning(app)
        if warn:
            out["compatibilityWarning"] = warn
        return out


def uninstall_app(app_id: str) -> dict:
    """Safely uninstall a Store app: removes program & cache ONLY, never /workspace or user data, with shared-pkg protection."""
    clean_id = (app_id or "").strip()
    if not clean_id:
        return {"ok": False, "error": "Missing app id", "status": 400}
    entries, by_id = _resolve_all_apps()
    meta = by_id.get(clean_id)
    if not meta:
        return {"ok": False, "error": f"Unknown app: {clean_id}", "status": 404}
    if meta.get("preinstalled"):
        return {"ok": False, "error": f"Built-in app {clean_id} cannot be uninstalled", "status": 400}

    with INSTALL_LOCK:
        # Stop running process if tracked
        with PROC_LOCK:
            proc = PROCESSES.pop(clean_id, None)
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=3.0)
            except Exception:
                pass

        # Remove tarball directory if present under /opt/hi0-apps/opt/<id>
        if meta.get("kind") == "tarball" or os.path.isdir(f"/opt/hi0-apps/opt/{clean_id}"):
            if os.path.exists("/usr/local/sbin/hi0-uninstall-app"):
                subprocess.run(["sudo", "/usr/local/sbin/hi0-uninstall-app", "tarball", clean_id], capture_output=True, timeout=60)
            else:
                shutil.rmtree(f"/opt/hi0-apps/opt/{clean_id}", ignore_errors=True)
        else:
            target_pkg = str(meta.get("pkg") or "").strip()
            if target_pkg and PKG_NAME_RE.match(target_pkg):
                # Shared package reference check across other installed entries
                referenced_elsewhere = any(
                    other.get("id") != clean_id
                    and is_entry_installed(other)
                    and (
                        other.get("pkg") == target_pkg
                        or target_pkg in (other.get("extraPackages") or [])
                    )
                    for other in entries
                )
                if not referenced_elsewhere:
                    if os.path.exists("/usr/local/sbin/hi0-uninstall-app"):
                        subprocess.run(["sudo", "/usr/local/sbin/hi0-uninstall-app", "apt", target_pkg], capture_output=True, timeout=120)
                    manifest = load_apps_manifest()
                    manifest["installedPackages"] = [p for p in manifest["installedPackages"] if p != target_pkg]
                    save_apps_manifest(manifest)

        # Clear ONLY app-specific cache under ~/.cache/<clean_id>, NEVER /workspace or user data
        cache_dir = os.path.join("/home/guiuser/.cache", clean_id)
        if os.path.isdir(cache_dir):
            shutil.rmtree(cache_dir, ignore_errors=True)

    payload = status_payload()
    return {"ok": True, "uninstalled": clean_id, "apps": payload["apps"]}


def is_running(app: str, meta: dict | None = None) -> tuple[bool, int | None]:
    with PROC_LOCK:
        proc = PROCESSES.get(app)
        if proc is not None:
            if proc.poll() is None and _is_pid_alive_non_zombie(proc.pid):
                return True, proc.pid
            PROCESSES.pop(app, None)
    if meta is None:
        _, by_id = _resolve_all_apps()
        meta = by_id.get(app)
    if not meta:
        return False, None
    if meta.get("kind") == "cli":
        return False, None
    bin_name = str(meta.get("bin") or meta.get("exec") or "")
    # For shared launchers (e.g. libreoffice --writer/--calc/--impress), rely on PROCESSES tracking or Wayland window matching
    if os.path.basename(bin_name) in ("libreoffice", "soffice") and meta.get("launchArgs"):
        return False, None
    comm = os.path.basename(bin_name)[:15]
    if not comm:
        return False, None
    res = subprocess.run(
        ["pgrep", "-u", "guiuser", "-x", comm],
        capture_output=True,
        text=True,
    )
    if res.returncode == 0 and res.stdout.strip():
        for line in res.stdout.strip().splitlines():
            tok = line.strip()
            if tok.isdigit():
                pid = int(tok)
                if _is_pid_alive_non_zombie(pid):
                    return True, pid
    return False, None


def read_resource_profile() -> dict:
    """Read live container CPU, RAM, and /workspace disk capacity so Agents can plan memory-safe workloads."""
    cpu_cores = os.cpu_count() or 1
    mem_total_mb = 0
    mem_avail_mb = 0
    if os.path.isfile("/proc/meminfo"):
        try:
            with open("/proc/meminfo", "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    if line.startswith("MemTotal:"):
                        parts = line.split()
                        if len(parts) >= 2 and parts[1].isdigit():
                            mem_total_mb = round(int(parts[1]) / 1024)
                    elif line.startswith("MemAvailable:"):
                        parts = line.split()
                        if len(parts) >= 2 and parts[1].isdigit():
                            mem_avail_mb = round(int(parts[1]) / 1024)
        except OSError:
            pass
    disk_total_gb = 0.0
    disk_free_gb = 0.0
    try:
        target = WORKSPACE_DIR if os.path.exists(WORKSPACE_DIR) else "/"
        usage = shutil.disk_usage(target)
        disk_total_gb = round(usage.total / (1024 ** 3), 1)
        disk_free_gb = round(usage.free / (1024 ** 3), 1)
    except OSError:
        pass
    return {
        "cpuCores": cpu_cores,
        "memoryTotalMb": mem_total_mb,
        "memoryAvailableMb": mem_avail_mb,
        "diskTotalGb": disk_total_gb,
        "diskFreeGb": disk_free_gb,
    }


CURRENT_THEME = "dark"
PY_PKG_SPEC_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._\-\[\],>=<!~]{0,120}$")
CURATED_CLI_TOOLS = [
    ("python3", ["--version"]),
    ("pip3", ["--version"]),
    ("uv", ["--version"]),
    ("node", ["--version"]),
    ("npm", ["--version"]),
    ("git", ["--version"]),
    ("R", ["--version"]),
    ("ffmpeg", ["-version"]),
    ("rg", ["--version"]),
    ("jq", ["--version"]),
    ("curl", ["--version"]),
    ("sqlite3", ["--version"]),
    ("pandoc", ["--version"]),
    ("gcc", ["--version"]),
    ("gh", ["--version"]),
]


def _update_gtk_ini_dark(path: str, prefer_dark: bool) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    lines: list[str] = []
    if os.path.isfile(path):
        try:
            with open(path, "r", encoding="utf-8", errors="ignore") as f:
                lines = f.read().splitlines()
        except OSError:
            lines = []
    has_section = any(line.strip().lower() == "[settings]" for line in lines)
    if not has_section:
        lines.insert(0, "[Settings]")
    val = "1" if prefer_dark else "0"
    replaced = False
    out_lines: list[str] = []
    for line in lines:
        if line.strip().startswith("gtk-application-prefer-dark-theme"):
            out_lines.append(f"gtk-application-prefer-dark-theme={val}")
            replaced = True
        else:
            out_lines.append(line)
    if not replaced:
        out_lines.append(f"gtk-application-prefer-dark-theme={val}")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(out_lines) + "\n")


def _apply_chromium_color_scheme_to_target(target_id: str, mode: str | None = None) -> bool:
    """Apply prefers-color-scheme to a specific Chromium page/app target via CDP."""
    if not target_id or CDP_CLIENT is None or CDP_CLIENT._closed:
        return False
    resolved = mode if mode in ("light", "dark") else (CURRENT_THEME if CURRENT_THEME in ("light", "dark") else "dark")
    try:
        CDP_CLIENT.call(
            "Emulation.setEmulatedMedia",
            {"features": [{"name": "prefers-color-scheme", "value": resolved}]},
            target_id=target_id,
            timeout=2.5,
        )
        return True
    except Exception:
        return False


def _sync_chromium_color_scheme_async(mode: str | None = None) -> None:
    """Sync newly created Chromium/PWA targets shortly after launch without blocking callers."""
    if not isinstance(CDP_CLIENT, CdpPipeClient) or CDP_CLIENT._closed:
        return
    with PROC_LOCK:
        proc = PROCESSES.get("chromium")
    if not isinstance(subprocess.Popen, type) or not isinstance(proc, subprocess.Popen) or proc.poll() is not None:
        return
    resolved = mode if mode in ("light", "dark") else CURRENT_THEME

    def _worker() -> None:
        for delay in (0.45, 1.2):
            time.sleep(delay)
            if CDP_CLIENT is None or CDP_CLIENT._closed:
                return
            _sync_chromium_color_scheme(resolved if resolved in ("light", "dark") else CURRENT_THEME)

    threading.Thread(target=_worker, daemon=True, name="hi0-cdp-theme-sync").start()


def _sync_chromium_color_scheme(mode: str) -> int:
    """Apply prefers-color-scheme live to all open Chromium page targets via CDP."""
    if CDP_CLIENT is None or CDP_CLIENT._closed:
        return 0
    applied = 0
    try:
        targets = CDP_CLIENT.get_targets()
        for t in targets:
            tid = t.get("targetId")
            if not isinstance(tid, str) or not tid:
                continue
            if t.get("type") not in ("page", "app"):
                continue
            if _apply_chromium_color_scheme_to_target(tid, mode):
                applied += 1
    except Exception:
        pass
    return applied


def _parse_foot_osc_palette(mode: str, home_dir: str) -> bytes:
    """Build XTerm OSC 4/10/11/12/17/19 escape sequences from SSOT foot-{mode}.ini for live PTY switching."""
    src = _resolve_theme_asset(f"foot-{mode}.ini")
    if not src:
        fallback = os.path.join(home_dir, ".config", "foot", "foot.ini")
        src = fallback if os.path.isfile(fallback) else None
    if not src:
        return b""
    try:
        with open(src, "r", encoding="utf-8", errors="ignore") as f:
            raw_lines = f.read().splitlines()
    except OSError:
        return b""

    section = ""
    colors: dict[str, str] = {}
    cursor_bg = ""
    hex6 = re.compile(r"^[0-9a-fA-F]{6}$")
    for line in raw_lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("[") and stripped.endswith("]"):
            section = stripped[1:-1].strip().lower()
            continue
        if "=" not in stripped:
            continue
        key, val = stripped.split("=", 1)
        key = key.strip().lower()
        val = val.strip()
        if section == "colors" and hex6.match(val):
            colors[key] = val.lower()
        elif section == "cursor" and key == "color":
            parts = val.split()
            if len(parts) >= 2 and hex6.match(parts[1]):
                cursor_bg = parts[1].lower()

    seqs: list[str] = []
    if "foreground" in colors:
        seqs.append(f"\x1b]10;#{colors['foreground']}\x1b\\")
    if "background" in colors:
        seqs.append(f"\x1b]11;#{colors['background']}\x1b\\")
    if cursor_bg:
        seqs.append(f"\x1b]12;#{cursor_bg}\x1b\\")
    if "selection-background" in colors:
        seqs.append(f"\x1b]17;#{colors['selection-background']}\x1b\\")
    if "selection-foreground" in colors:
        seqs.append(f"\x1b]19;#{colors['selection-foreground']}\x1b\\")
    for i in range(8):
        rk = f"regular{i}"
        if rk in colors:
            seqs.append(f"\x1b]4;{i};#{colors[rk]}\x1b\\")
        bk = f"bright{i}"
        if bk in colors:
            seqs.append(f"\x1b]4;{i + 8};#{colors[bk]}\x1b\\")
    return "".join(seqs).encode("ascii", errors="ignore")


def _discover_foot_ptys() -> list[str]:
    """Return unique /dev/pts/* slave paths attached to child processes of running foot terminals."""
    if not os.path.isdir("/proc"):
        return []
    foot_pids: set[int] = set()
    try:
        entries = os.listdir("/proc")
    except OSError:
        return []
    for name in entries:
        if not name.isdigit():
            continue
        try:
            with open(f"/proc/{name}/comm", "r", encoding="utf-8", errors="ignore") as f:
                if f.read().strip() == "foot":
                    foot_pids.add(int(name))
        except OSError:
            continue
    if not foot_pids:
        return []

    ptys: set[str] = set()
    for name in entries:
        if not name.isdigit():
            continue
        pid = int(name)
        if pid in foot_pids:
            continue
        try:
            with open(f"/proc/{name}/stat", "r", encoding="utf-8", errors="ignore") as f:
                stat_text = f.read()
            rparen = stat_text.rfind(")")
            if rparen == -1:
                continue
            fields = stat_text[rparen + 2 :].split()
            if len(fields) < 2:
                continue
            ppid = int(fields[1])
            if ppid not in foot_pids:
                continue
            for fd in ("0", "1", "2"):
                try:
                    target = os.readlink(f"/proc/{name}/fd/{fd}")
                    if target.startswith("/dev/pts/"):
                        ptys.add(target)
                        break
                except OSError:
                    continue
        except (OSError, ValueError):
            continue
    return sorted(ptys)


def _sync_foot_ptys_osc(mode: str, home_dir: str) -> int:
    """Live-switch running Foot PTY instances via standard XTerm OSC 4/10/11/12/17/19 (Foot 1.21+ safe)."""
    payload = _parse_foot_osc_palette(mode, home_dir)
    if not payload:
        return 0
    synced = 0
    for pty_path in _discover_foot_ptys():
        fd: int | None = None
        try:
            fd = os.open(pty_path, os.O_WRONLY | os.O_NOCTTY | os.O_NONBLOCK)
            os.write(fd, payload)
            synced += 1
        except OSError:
            pass
        finally:
            if fd is not None:
                try:
                    os.close(fd)
                except OSError:
                    pass
    return synced


def _foot_supports_sigusr_theme_switch(foot_ini_path: str) -> bool:
    """Return True only when installed foot >= 1.23.1 AND config declares a secondary palette section."""
    if not shutil.which("foot"):
        return False
    try:
        proc = subprocess.run(["foot", "--version"], capture_output=True, text=True, timeout=1.5)
        if proc.returncode != 0:
            return False
        m = re.search(r"(\d+)\.(\d+)\.(\d+)", proc.stdout or proc.stderr or "")
        if not m:
            return False
        ver = (int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if ver < (1, 23, 1):
            return False
    except Exception:
        return False
    try:
        with open(foot_ini_path, "r", encoding="utf-8", errors="ignore") as f:
            ini = f.read()
        return bool(re.search(r"^\[(colors2|colors-light)\]\s*$", ini, re.MULTILINE))
    except OSError:
        return False


def _resolve_theme_asset(filename: str) -> str | None:
    for base in (DEFAULT_THEMES_DIR, LOCAL_THEMES_DIR):
        candidate = os.path.join(base, filename)
        if os.path.isfile(candidate):
            return candidate
    return None


def _copy_theme_asset(src_name: str, targets: list[str], updated: list[str]) -> None:
    src = _resolve_theme_asset(src_name)
    if not src:
        return
    try:
        with open(src, "rb") as f:
            raw = f.read()
    except OSError:
        return
    for target in targets:
        try:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "wb") as f:
                f.write(raw)
            updated.append(target)
        except OSError:
            pass


def _sync_obsidian_config(
    is_dark: bool,
    *,
    home_dir: str = "/home/guiuser",
    updated_files: list[str] | None = None,
) -> None:
    """Seed Obsidian native frame (no Electron CSD shadow / duplicate close buttons), default vault, and Light/Dark theme."""
    obs_dir = os.path.join(home_dir, ".config", "obsidian")
    obs_cfg = os.path.join(obs_dir, "obsidian.json")
    default_vault = os.path.join(WORKSPACE_DIR, "notes")
    try:
        os.makedirs(obs_dir, exist_ok=True)
        cfg: dict = {}
        if os.path.isfile(obs_cfg):
            try:
                with open(obs_cfg, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    cfg = loaded
            except Exception:
                cfg = {}
        cfg["frame"] = "native"
        vaults = cfg.get("vaults")
        if not isinstance(vaults, dict) or len(vaults) == 0:
            os.makedirs(default_vault, exist_ok=True)
            cfg["vaults"] = {
                "hi0notes": {
                    "path": default_vault,
                    "ts": int(time.time() * 1000),
                    "open": True,
                }
            }
            vaults = cfg["vaults"]
        with open(obs_cfg, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
            f.write("\n")
        if updated_files is not None:
            updated_files.append(obs_cfg)

        vault_paths: set[str] = {default_vault}
        for v in vaults.values():
            if isinstance(v, dict) and isinstance(v.get("path"), str) and v["path"].strip():
                vault_paths.add(v["path"].strip())
        for vp in vault_paths:
            if not os.path.isdir(vp):
                continue
            app_json_dir = os.path.join(vp, ".obsidian")
            app_json = os.path.join(app_json_dir, "appearance.json")
            try:
                os.makedirs(app_json_dir, exist_ok=True)
                app_cfg: dict = {}
                if os.path.isfile(app_json):
                    try:
                        with open(app_json, "r", encoding="utf-8") as f:
                            loaded = json.load(f)
                        if isinstance(loaded, dict):
                            app_cfg = loaded
                    except Exception:
                        app_cfg = {}
                app_cfg["theme"] = "obsidian" if is_dark else "moonstone"
                app_cfg["nativeMenus"] = True
                with open(app_json, "w", encoding="utf-8") as f:
                    json.dump(app_cfg, f, indent=2, ensure_ascii=False)
                    f.write("\n")
                if updated_files is not None:
                    updated_files.append(app_json)
            except OSError:
                pass
    except OSError:
        pass


def _patch_siyuan_native_frame() -> None:
    """Switch SiYuan Linux Electron BrowserWindow from frameless CSD to native full-bleed Wayland (no double close buttons or outer shadow)."""
    main_js = "/opt/SiYuan/resources/app/electron-dist/main.js"
    if os.path.isfile(main_js):
        try:
            with open(main_js, "r", encoding="utf-8", errors="replace") as f:
                content = f.read()
            updated = content
            updated = updated.replace('frame: "darwin" === process.platform,', "frame: true, autoHideMenuBar: true,")
            updated = updated.replace('frame: process.platform === "darwin",', "frame: true, autoHideMenuBar: true,")
            updated = re.sub(r"frame: true,\n(?!\s*autoHideMenuBar)", "frame: true, autoHideMenuBar: true,\n", updated)
            updated = updated.replace('titleBarStyle: "hidden",', 'titleBarStyle: "default",')
            if updated != content:
                try:
                    with open(main_js, "w", encoding="utf-8") as f:
                        f.write(updated)
                except PermissionError:
                    subprocess.run(
                        ["sudo", "tee", main_js],
                        input=updated,
                        text=True,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=10,
                    )
        except Exception:
            pass

    marker = "/* hi0-hide-window-controls */"
    preload_js = "/opt/SiYuan/resources/app/electron-dist/preload.js"
    preload_hook = (
        f"\n{marker}\n"
        "try{window.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');"
        "s.textContent='#windowControls,.toolbar__window,#minWindow,#maxWindow,#restoreWindow,#closeWindow,#min,#close,.toolbar__window-drag{display:none!important;}';"
        "(document.head||document.documentElement).appendChild(s);});}catch(e){}\n"
    )
    if os.path.isfile(preload_js):
        try:
            with open(preload_js, "r", encoding="utf-8", errors="replace") as f:
                pjs = f.read()
            if marker not in pjs:
                new_pjs = pjs + preload_hook
                try:
                    with open(preload_js, "w", encoding="utf-8") as f:
                        f.write(new_pjs)
                except PermissionError:
                    subprocess.run(
                        ["sudo", "tee", preload_js],
                        input=new_pjs,
                        text=True,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=10,
                    )
        except Exception:
            pass

    static_window_css = "/opt/SiYuan/resources/app/electron-dist/static/window.css"
    static_rule = f"\n{marker}\n#min,#close{{display:none!important;}}\n"
    if os.path.isfile(static_window_css):
        try:
            with open(static_window_css, "r", encoding="utf-8", errors="replace") as f:
                css = f.read()
            if marker not in css:
                new_css = css + static_rule
                try:
                    with open(static_window_css, "w", encoding="utf-8") as f:
                        f.write(new_css)
                except PermissionError:
                    subprocess.run(
                        ["sudo", "tee", static_window_css],
                        input=new_css,
                        text=True,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=10,
                    )
        except Exception:
            pass

    rule = (
        f"\n{marker}\n"
        "#windowControls,#toolbar #windowControls,.toolbar__window,#minWindow,#maxWindow,#restoreWindow,#closeWindow,.toolbar__window-drag{display:none!important;}\n"
    )
    style_tag = (
        '<style id="hi0-hide-window-controls">'
        "#windowControls,#toolbar #windowControls,.toolbar__window,#minWindow,#maxWindow,#restoreWindow,#closeWindow,.toolbar__window-drag{display:none!important;}"
        "</style></head>"
    )
    for stage_dir in (
        "/opt/SiYuan/resources/stage/build/app",
        "/opt/SiYuan/resources/stage/build/desktop",
    ):
        if not os.path.isdir(stage_dir):
            continue
        try:
            for html_name in ("index.html", "window.html", "settings.html"):
                html_path = os.path.join(stage_dir, html_name)
                if not os.path.isfile(html_path):
                    continue
                with open(html_path, "r", encoding="utf-8", errors="replace") as f:
                    html = f.read()
                if "hi0-hide-window-controls" not in html and "</head>" in html:
                    new_html = html.replace("</head>", style_tag, 1)
                    try:
                        with open(html_path, "w", encoding="utf-8") as f:
                            f.write(new_html)
                    except PermissionError:
                        subprocess.run(
                            ["sudo", "tee", html_path],
                            input=new_html,
                            text=True,
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,
                            timeout=10,
                        )
            for fname in os.listdir(stage_dir):
                if fname.startswith("base.") and fname.endswith(".css"):
                    css_path = os.path.join(stage_dir, fname)
                    with open(css_path, "r", encoding="utf-8", errors="replace") as f:
                        css = f.read()
                    if "#windowControls" not in css or marker not in css:
                        new_css = css + rule
                        try:
                            with open(css_path, "w", encoding="utf-8") as f:
                                f.write(new_css)
                        except PermissionError:
                            subprocess.run(
                                ["sudo", "tee", css_path],
                                input=new_css,
                                text=True,
                                stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL,
                                timeout=10,
                            )
        except Exception:
            pass


def _sync_siyuan_config(
    is_dark: bool,
    *,
    home_dir: str = "/home/guiuser",
    updated_files: list[str] | None = None,
) -> None:
    """Seed SiYuan workspace under /workspace/siyuan with synced theme and hidden duplicate window controls."""
    ws_dir = os.path.join(WORKSPACE_DIR, "siyuan")
    try:
        os.makedirs(os.path.join(ws_dir, "conf"), exist_ok=True)
        os.makedirs(os.path.join(ws_dir, "data", "snippets"), exist_ok=True)
        # Seed ~/.config/siyuan/workspace.json so SiYuan skips the first-run Workspace Picker
        sy_cfg_dir = os.path.join(home_dir, ".config", "siyuan")
        os.makedirs(sy_cfg_dir, exist_ok=True)
        ws_json = os.path.join(sy_cfg_dir, "workspace.json")
        existing_ws: list[str] = []
        if os.path.isfile(ws_json):
            try:
                with open(ws_json, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, list):
                    existing_ws = [str(x) for x in loaded if isinstance(x, str) and x.strip()]
            except Exception:
                existing_ws = []
        if not existing_ws:
            with open(ws_json, "w", encoding="utf-8") as f:
                json.dump([ws_dir], f, indent=2, ensure_ascii=False)
                f.write("\n")
            if updated_files is not None:
                updated_files.append(ws_json)
        conf_path = os.path.join(ws_dir, "conf", "conf.json")
        if os.path.isfile(conf_path):
            try:
                with open(conf_path, "r", encoding="utf-8") as f:
                    conf = json.load(f)
                if isinstance(conf, dict):
                    appearance = conf.get("appearance")
                    if not isinstance(appearance, dict):
                        appearance = {}
                        conf["appearance"] = appearance
                    appearance["mode"] = 1 if is_dark else 0
                    with open(conf_path, "w", encoding="utf-8") as f:
                        json.dump(conf, f, indent=2, ensure_ascii=False)
                        f.write("\n")
                    if updated_files is not None:
                        updated_files.append(conf_path)
            except Exception:
                pass
        snippets_path = os.path.join(ws_dir, "data", "snippets", "snippets.json")
        snippets: list[dict] = []
        if os.path.isfile(snippets_path):
            try:
                with open(snippets_path, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, list):
                    snippets = [s for s in loaded if isinstance(s, dict)]
            except Exception:
                snippets = []
        hi0_snippet = {
            "id": "hi0-native-chrome",
            "name": "Hi0 Native Window Chrome",
            "type": "css",
            "enabled": True,
            "content": ".toolbar__window, #minWindow, #maxWindow, #restoreWindow, #closeWindow, .toolbar__window-drag { display: none !important; }",
        }
        snippets = [s for s in snippets if s.get("id") != "hi0-native-chrome"]
        snippets.append(hi0_snippet)
        with open(snippets_path, "w", encoding="utf-8") as f:
            json.dump(snippets, f, indent=2, ensure_ascii=False)
            f.write("\n")
        if updated_files is not None:
            updated_files.append(snippets_path)
    except OSError:
        pass


def _sync_app_themes_and_profiles(mode: str, home_dir: str, updated_files: list[str]) -> None:
    """Adapt Qt5/Qt6, GIMP, VS Code, Obsidian, Audacity, LibreOffice, and Inkscape to Hi0 Light/Dark chrome."""
    is_dark = mode == "dark"

    # 1. Qt5 & Qt6 (qt5ct / qt6ct + Hi0 Matte Precision QSS stylesheet)
    qt_qss_target = os.path.join(home_dir, ".config", "hi0", "qt.qss")
    _copy_theme_asset(f"qt-{mode}.qss", [qt_qss_target], updated_files)
    qt_style = "adwaita-dark" if is_dark else "adwaita"
    qt_icon_theme = "breeze" if os.path.isdir("/usr/share/icons/breeze") else "Adwaita"
    qtct_body = (
        "[Appearance]\n"
        f"style={qt_style}\n"
        f"icon_theme={qt_icon_theme}\n"
        "standard_dialogs=gtk3\n"
        "\n"
        "[Fonts]\n"
        'fixed="JetBrains Mono,10,-1,5,50,0,0,0,0,0"\n'
        'general="Inter,10,-1,5,50,0,0,0,0,0"\n'
        "\n"
        "[Interface]\n"
        f"stylesheets={qt_qss_target}\n"
    )
    for qtct_name in ("qt5ct", "qt6ct"):
        conf_path = os.path.join(home_dir, ".config", qtct_name, f"{qtct_name}.conf")
        try:
            os.makedirs(os.path.dirname(conf_path), exist_ok=True)
            with open(conf_path, "w", encoding="utf-8") as f:
                f.write(qtct_body)
            updated_files.append(conf_path)
        except OSError:
            pass

    # 2. GIMP 3.0 (sync Light/Dark scheme cleanly + suppress welcome modal, never clobber user settings)
    gimp_rc = os.path.join(home_dir, ".config", "GIMP", "3.0", "gimprc")
    try:
        os.makedirs(os.path.dirname(gimp_rc), exist_ok=True)
        existing_rc = ""
        if os.path.isfile(gimp_rc):
            with open(gimp_rc, "r", encoding="utf-8", errors="ignore") as f:
                existing_rc = f.read()
        managed_keys = {
            "theme": '(theme "Default")',
            "theme-color-scheme": f"(theme-color-scheme {'dark' if is_dark else 'light'})",
            "show-welcome-dialog": "(show-welcome-dialog no)",
        }
        lines = [
            ln for ln in existing_rc.splitlines()
            if not any(ln.strip().startswith(f"({k} ") for k in managed_keys)
        ]
        # Remove trailing "# end of gimprc" so we re-append cleanly
        lines = [ln for ln in lines if ln.strip() != "# end of gimprc"]
        lines.extend(managed_keys.values())
        lines.append("# end of gimprc")
        with open(gimp_rc, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        updated_files.append(gimp_rc)
    except OSError:
        pass

    # 3. VS Code (native titlebar so no duplicate Electron chrome, compact menu, synced Dark/Light Modern theme)
    vscode_settings = os.path.join(home_dir, ".config", "Code", "User", "settings.json")
    try:
        os.makedirs(os.path.dirname(vscode_settings), exist_ok=True)
        data: dict = {}
        if os.path.isfile(vscode_settings):
            try:
                with open(vscode_settings, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    data = loaded
            except Exception:
                data = {}
        data.setdefault("window.titleBarStyle", "native")
        # On Linux with native titleBarStyle, VS Code silently coerces "compact" back to "classic",
        # rendering a redundant GTK menu bar row stacked above the Command Center bar. "toggle" hides
        # the extra GTK menu bar by default (Alt still reveals it on demand).
        if data.get("window.titleBarStyle") == "native" and data.get("window.menuBarVisibility") in (None, "compact"):
            data["window.menuBarVisibility"] = "toggle"
        else:
            data.setdefault("window.menuBarVisibility", "toggle")
        data.setdefault("workbench.startupEditor", "none")
        data.setdefault("workbench.secondarySideBar.defaultVisibility", "hidden")
        data.setdefault("security.workspace.trust.enabled", False)
        data["workbench.colorTheme"] = "Default Dark Modern" if is_dark else "Default Light Modern"
        with open(vscode_settings, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
            f.write("\n")
        updated_files.append(vscode_settings)
    except OSError:
        pass

    # 3b. Obsidian (only when Obsidian is installed or its vault already exists — never pollute fresh Space)
    if (
        _is_binary_available("obsidian")
        or os.path.isdir("/opt/Obsidian")
        or os.path.isdir(os.path.join(WORKSPACE_DIR, "notes", ".obsidian"))
    ):
        _sync_obsidian_config(is_dark, home_dir=home_dir, updated_files=updated_files)

    # 3c. SiYuan (only when SiYuan is installed or its workspace already exists — never pollute fresh Space)
    if os.path.isfile("/opt/SiYuan/siyuan") or os.path.isdir(os.path.join(WORKSPACE_DIR, "siyuan")):
        _sync_siyuan_config(is_dark, updated_files=updated_files)

    # 4. Audacity (suppress What's New splash + sync dark/light theme)
    audacity_cfg = os.path.join(home_dir, ".config", "audacity", "audacity.cfg")
    try:
        os.makedirs(os.path.dirname(audacity_cfg), exist_ok=True)
        if not os.path.isfile(audacity_cfg):
            with open(audacity_cfg, "w", encoding="utf-8") as f:
                f.write(
                    "NewPrefsInitialized=1\n"
                    "[GUI]\n"
                    "ShowSplashScreen=0\n"
                    f"Theme={'dark' if is_dark else 'light'}\n"
                )
        else:
            with open(audacity_cfg, "r", encoding="utf-8", errors="ignore") as f:
                raw = f.read()
            raw = re.sub(r"(?m)^Theme=.*$", f"Theme={'dark' if is_dark else 'light'}", raw)
            if "ShowSplashScreen=" not in raw:
                raw += "\n[GUI]\nShowSplashScreen=0\n"
            with open(audacity_cfg, "w", encoding="utf-8") as f:
                f.write(raw)
        updated_files.append(audacity_cfg)
    except OSError:
        pass

    # 5. LibreOffice (seed first-run defaults only when absent: skip Tip-of-the-Day, Impress Template modal, & Non-standard format warning)
    lo_xcu = os.path.join(home_dir, ".config", "libreoffice", "4", "user", "registrymodifications.xcu")
    try:
        if not os.path.isfile(lo_xcu):
            os.makedirs(os.path.dirname(lo_xcu), exist_ok=True)
            with open(lo_xcu, "w", encoding="utf-8") as f:
                f.write(
                    '<?xml version="1.0" encoding="UTF-8"?>\n'
                    '<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema">\n'
                    '<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="ShowTipOfTheDay" oor:op="fuse"><value>false</value></prop></item>\n'
                    '<item oor:path="/org.openoffice.Office.Common/Save/Document"><prop oor:name="WarnAlienFormat" oor:op="fuse"><value>false</value></prop></item>\n'
                    '<item oor:path="/org.openoffice.Office.Impress/Misc/Start"><prop oor:name="ShowTemplateDialog" oor:op="fuse"><value>false</value></prop></item>\n'
                    '</oor:items>\n'
                )
            updated_files.append(lo_xcu)
    except OSError:
        pass


    # 6. Inkscape 1.4 (skip Quick Setup boot dialog + sync dark/light theme cleanly)
    inkscape_prefs = os.path.join(home_dir, ".config", "inkscape", "preferences.xml")
    try:
        os.makedirs(os.path.dirname(inkscape_prefs), exist_ok=True)
        dark_val = "1" if is_dark else "0"
        if not os.path.isfile(inkscape_prefs):
            with open(inkscape_prefs, "w", encoding="utf-8") as f:
                f.write(
                    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n'
                    '<inkscape version="1">\n'
                    '  <group id="options">\n'
                    '    <group id="boot" enabled="0" shownVer="1.4" />\n'
                    '  </group>\n'
                    '  <group id="theme"\n'
                    '    defaultGtkTheme="Adwaita"\n'
                    '    defaultIconTheme="Adwaita"\n'
                    f'    preferDarkTheme="{dark_val}"\n'
                    f'    darkTheme="{dark_val}"\n'
                    f'    defaultPreferDarkTheme="{dark_val}" />\n'
                    '</inkscape>\n'
                )
            updated_files.append(inkscape_prefs)
        else:
            with open(inkscape_prefs, "r", encoding="utf-8", errors="ignore") as f:
                raw_xml = f.read()
            raw_xml = re.sub(r'preferDarkTheme="[01]"', f'preferDarkTheme="{dark_val}"', raw_xml)
            raw_xml = re.sub(r'darkTheme="[01]"', f'darkTheme="{dark_val}"', raw_xml)
            raw_xml = re.sub(r'defaultPreferDarkTheme="[01]"', f'defaultPreferDarkTheme="{dark_val}"', raw_xml)
            if 'id="boot"' not in raw_xml and '<group id="options"' in raw_xml:
                raw_xml = raw_xml.replace('<group id="options">', '<group id="options">\n    <group id="boot" enabled="0" shownVer="1.4" />', 1)
            elif 'id="boot"' in raw_xml:
                raw_xml = re.sub(r'<group[^>]*id="boot"[^>]*/>', '<group id="boot" enabled="0" shownVer="1.4" />', raw_xml)
            with open(inkscape_prefs, "w", encoding="utf-8") as f:
                f.write(raw_xml)
            updated_files.append(inkscape_prefs)
    except OSError:
        pass


def apply_theme(mode: str) -> dict:
    """Sync host Light/Dark mode into GTK3, GTK4, Qt5/Qt6, Foot PTY terminal, gsettings, live Chromium CDP pages, and adapted apps."""
    global CURRENT_THEME
    normalized = "light" if str(mode).strip().lower() == "light" else "dark"
    prefer_dark = normalized == "dark"
    CURRENT_THEME = normalized
    home_dir = "/home/guiuser" if os.path.isdir("/home/guiuser") else os.path.expanduser("~")
    updated_files: list[str] = []
    ini_targets = [
        os.path.join(home_dir, ".config", "gtk-3.0", "settings.ini"),
        os.path.join(home_dir, ".config", "gtk-4.0", "settings.ini"),
    ]
    gtk4_css_targets = [os.path.join(home_dir, ".config", "gtk-4.0", "gtk.css")]
    gtk3_css_targets = [os.path.join(home_dir, ".config", "gtk-3.0", "gtk.css")]
    foot_ini_targets = [os.path.join(home_dir, ".config", "foot", "foot.ini")]
    if os.path.isdir("/home/guiuser"):
        ini_targets.extend([
            "/etc/gtk-3.0/settings.ini",
            "/etc/gtk-4.0/settings.ini",
            "/root/.config/gtk-3.0/settings.ini",
            "/root/.config/gtk-4.0/settings.ini",
        ])
        gtk4_css_targets.extend(["/etc/gtk-4.0/gtk.css", "/root/.config/gtk-4.0/gtk.css"])
        gtk3_css_targets.extend(["/etc/gtk-3.0/gtk.css", "/root/.config/gtk-3.0/gtk.css"])
        foot_ini_targets.append("/etc/xdg/foot/foot.ini")
    for target in ini_targets:
        try:
            _update_gtk_ini_dark(target, prefer_dark)
            updated_files.append(target)
        except OSError:
            pass
    _copy_theme_asset(f"gtk-4.0-{normalized}.css", gtk4_css_targets, updated_files)
    _copy_theme_asset(f"gtk-{normalized}.css", gtk3_css_targets, updated_files)
    _copy_theme_asset(f"foot-{normalized}.ini", foot_ini_targets, updated_files)
    _sync_app_themes_and_profiles(normalized, home_dir, updated_files)
    # Live-switch running Foot PTY terminal instances safely:
    # 1. Always broadcast XTerm OSC 4/10/11/12/17/19 to running Foot child PTYs (works on Debian Trixie Foot 1.21.0+).
    # 2. Only send SIGUSR1/SIGUSR2 when foot >= 1.23.1 AND config declares [colors2]/[colors-light] (sending USR1/USR2 to Foot 1.21 kills it).
    foot_ptys_synced = _sync_foot_ptys_osc(normalized, home_dir)
    foot_sigusr_ok = False
    if shutil.which("pkill") and _foot_supports_sigusr_theme_switch(foot_ini_targets[0]):
        try:
            sig = "-USR1" if prefer_dark else "-USR2"
            proc = subprocess.run(["pkill", sig, "-x", "foot"], capture_output=True, timeout=2.0)
            foot_sigusr_ok = proc.returncode == 0
        except Exception:
            foot_sigusr_ok = False
    foot_signaled = foot_ptys_synced > 0 or foot_sigusr_ok
    marker_path = os.path.join(home_dir, ".config", "hi0", "theme")
    try:
        os.makedirs(os.path.dirname(marker_path), exist_ok=True)
        with open(marker_path, "w", encoding="utf-8") as f:
            f.write(normalized + "\n")
        updated_files.append(marker_path)
    except OSError:
        pass
    gsettings_ok = False
    if shutil.which("gsettings"):
        scheme = "prefer-dark" if prefer_dark else "default"
        gtk_theme = "Adwaita-dark" if prefer_dark else "Adwaita"
        try:
            proc = subprocess.run(
                ["gsettings", "set", "org.gnome.desktop.interface", "color-scheme", scheme],
                env=_gui_env(),
                capture_output=True,
                text=True,
                timeout=3.0,
            )
            subprocess.run(
                ["gsettings", "set", "org.gnome.desktop.interface", "gtk-theme", gtk_theme],
                env=_gui_env(),
                capture_output=True,
                text=True,
                timeout=3.0,
            )
            gsettings_ok = proc.returncode == 0
        except Exception:
            gsettings_ok = False
    cdp_pages_synced = _sync_chromium_color_scheme(normalized)
    return {
        "ok": True,
        "theme": normalized,
        "gsettingsSynced": gsettings_ok,
        "footSignaled": foot_signaled,
        "footPtysSynced": foot_ptys_synced,
        "cdpPagesSynced": cdp_pages_synced,
        "updatedFiles": updated_files,
    }


def _discover_python_venvs() -> list[dict]:
    candidates = [
        ("workspace (.venv)", os.path.join(WORKSPACE_DIR, ".venv")),
        ("workspace (venv)", os.path.join(WORKSPACE_DIR, "venv")),
        ("hi0-venv", "/home/guiuser/.local/share/hi0-venv"),
        ("opt-hi0-venv", "/opt/hi0-venv"),
    ]
    found: list[dict] = []
    for name, path in candidates:
        py_bin = os.path.join(path, "bin", "python3")
        if not os.path.isfile(py_bin):
            py_bin = os.path.join(path, "bin", "python")
        if os.path.isfile(py_bin):
            found.append({"name": name, "path": path, "python": py_bin})
    return found


def _collect_venv_packages(py_bin: str, source_label: str) -> list[dict]:
    script = (
        "import importlib.metadata, json\n"
        "items=[]\n"
        "for d in importlib.metadata.distributions():\n"
        "    name=d.metadata.get('Name') or getattr(d,'name',None)\n"
        "    if name:\n"
        "        items.append({'name':name,'version':d.version,'summary':(d.metadata.get('Summary') or '')[:120]})\n"
        "print(json.dumps(items))\n"
    )
    try:
        proc = subprocess.run([py_bin, "-c", script], capture_output=True, text=True, timeout=4.0)
        if proc.returncode == 0 and proc.stdout.strip():
            raw = json.loads(proc.stdout)
            if isinstance(raw, list):
                return [{**item, "source": source_label} for item in raw if isinstance(item, dict)]
    except Exception:
        pass
    return []


def inspect_environment() -> dict:
    """Return a rich live inventory of Python libraries, CLI tools, listening services, and system packages."""
    by_pkg: dict[str, dict] = {}
    try:
        for dist in importlib.metadata.distributions():
            name = dist.metadata.get("Name") or getattr(dist, "name", None)
            if not name:
                continue
            key = name.lower()
            by_pkg[key] = {
                "name": name,
                "version": dist.version or "",
                "summary": (dist.metadata.get("Summary") or "").strip()[:120],
                "source": "system",
            }
    except Exception:
        pass

    venvs = _discover_python_venvs()
    for v in venvs:
        for item in _collect_venv_packages(v["python"], v["name"]):
            key = str(item.get("name", "")).lower()
            if key:
                by_pkg[key] = item

    python_packages = sorted(by_pkg.values(), key=lambda x: str(x.get("name", "")).lower())

    cli_tools: list[dict] = []
    for tool_name, version_args in CURATED_CLI_TOOLS:
        resolved = shutil.which(tool_name)
        ver = ""
        if resolved:
            try:
                proc = subprocess.run(
                    [resolved, *version_args],
                    capture_output=True,
                    text=True,
                    timeout=1.5,
                )
                first_line = (proc.stdout or proc.stderr or "").strip().splitlines()
                if first_line:
                    ver = first_line[0].strip()[:80]
            except Exception:
                ver = ""
        cli_tools.append(
            {
                "name": tool_name,
                "installed": bool(resolved),
                "path": resolved or "",
                "version": ver,
            }
        )

    services: list[dict] = []
    if shutil.which("ss"):
        try:
            proc = subprocess.run(["ss", "-tlnp"], capture_output=True, text=True, timeout=2.0)
            if proc.returncode == 0:
                for line in proc.stdout.splitlines()[1:25]:
                    parts = line.split(None, 5)
                    if len(parts) >= 4:
                        local_addr = parts[3]
                        port = local_addr.rsplit(":", 1)[-1] if ":" in local_addr else ""
                        proc_info = parts[5] if len(parts) >= 6 else ""
                        m = re.search(r'"([^"]+)"', proc_info)
                        services.append(
                            {
                                "address": local_addr,
                                "port": port,
                                "process": m.group(1) if m else proc_info[:40],
                            }
                        )
        except Exception:
            pass

    apt_count = 0
    if shutil.which("dpkg-query"):
        try:
            proc = subprocess.run(
                ["dpkg-query", "-f", ".\n", "-W"],
                capture_output=True,
                text=True,
                timeout=3.0,
            )
            if proc.returncode == 0:
                apt_count = proc.stdout.count("\n")
        except Exception:
            pass

    return {
        "ok": True,
        "theme": CURRENT_THEME,
        "resources": read_resource_profile(),
        "python": {
            "executable": sys.executable,
            "version": sys.version.split()[0],
            "pipAvailable": bool(shutil.which("pip3") or shutil.which("pip") or shutil.which("uv")),
            "uvAvailable": bool(shutil.which("uv")),
            "venvs": venvs,
            "packages": python_packages,
        },
        "cliTools": cli_tools,
        "services": services,
        "systemPackageCount": apt_count,
    }


def manage_python_packages(action: str, packages: list[str]) -> dict:
    """Install or uninstall Python packages cleanly inside the isolated container."""
    clean_specs: list[str] = []
    for raw in packages:
        spec = str(raw).strip()
        if not spec:
            continue
        if not PY_PKG_SPEC_RE.match(spec):
            return {"ok": False, "error": f"Invalid Python package specifier: {spec}"}
        clean_specs.append(spec)
    if not clean_specs:
        return {"ok": False, "error": "Provide at least one Python package name"}

    uv_bin = shutil.which("uv")
    pip_bin = shutil.which("pip3") or shutil.which("pip")
    venv_dir = "/home/guiuser/.local/share/hi0-venv"
    venv_pip = os.path.join(venv_dir, "bin", "pip")

    cmd: list[str]
    if action == "install":
        if uv_bin:
            cmd = [uv_bin, "pip", "install", "--system", "--break-system-packages", *clean_specs]
        elif pip_bin:
            cmd = [pip_bin, "install", "--break-system-packages", *clean_specs]
        else:
            if not os.path.isfile(venv_pip):
                os.makedirs(os.path.dirname(venv_dir), exist_ok=True)
                subprocess.run([sys.executable, "-m", "venv", venv_dir], capture_output=True, text=True, timeout=30.0)
            if not os.path.isfile(venv_pip):
                return {"ok": False, "error": "Neither uv nor pip is installed in this container"}
            cmd = [venv_pip, "install", *clean_specs]
    elif action == "uninstall":
        if uv_bin:
            cmd = [uv_bin, "pip", "uninstall", "--system", "--break-system-packages", *clean_specs]
        elif pip_bin:
            cmd = [pip_bin, "uninstall", "-y", "--break-system-packages", *clean_specs]
        elif os.path.isfile(venv_pip):
            cmd = [venv_pip, "uninstall", "-y", *clean_specs]
        else:
            return {"ok": False, "error": "Neither uv nor pip is installed in this container"}
    else:
        return {"ok": False, "error": f"Unsupported action: {action}"}

    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180.0)
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "Python package operation timed out (180s)"}
    except Exception as err:
        return {"ok": False, "error": str(err)}

    output = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()[-4000:]
    if proc.returncode != 0:
        return {"ok": False, "error": output or f"Command failed with exit code {proc.returncode}"}
    return {
        "ok": True,
        "action": action,
        "packages": clean_specs,
        "output": output,
        "env": inspect_environment(),
    }


def status_payload() -> dict:
    reap_retired_procs()
    entries, by_id = _resolve_all_apps()
    chromium_running, _ = is_running("chromium", meta=by_id.get("chromium"))
    apps = []
    for meta in entries:
        app_id = str(meta["id"])
        running, pid = is_running(app_id, meta=meta)
        item: dict = {
            "id": app_id,
            "title": str(meta.get("title") or app_id),
            "kind": str(meta.get("kind") or "catalog"),
            "category": str(meta.get("category") or "other"),
            "description": str(meta.get("description") or ""),
            "installed": is_entry_installed(meta),
            "preinstalled": bool(meta.get("preinstalled", False)),
            "running": running,
            "pid": pid,
            "pinnedInDock": bool(meta.get("pinnedInDock", False)),
        }
        if meta.get("url"):
            item["url"] = str(meta["url"])
        if isinstance(meta.get("wmAppIds"), list) and meta["wmAppIds"]:
            item["wmAppIds"] = [str(w) for w in meta["wmAppIds"] if isinstance(w, str) and w]
        if isinstance(meta.get("installedSizeMB"), (int, float)):
            item["installedSizeMB"] = int(meta["installedSizeMB"])
        apps.append(item)

    fw = read_firewall_status()
    recent_issues = get_recent_launch_issues()
    out: dict = {
        "ok": True,
        "waylandReady": os.path.exists(WAYLAND_SOCKET),
        "cdpReady": chromium_running and CDP_CLIENT is not None and not CDP_CLIENT._closed,
        "firewallActive": fw["firewallActive"],
        "blockedCidrs": fw["blockedCidrs"],
        "theme": CURRENT_THEME,
        "resources": read_resource_profile(),
        "gpu": read_gpu_status(),
        "apps": apps,
    }
    if recent_issues:
        out["recentLaunchIssues"] = recent_issues
    if fw.get("firewallError"):
        out["firewallError"] = fw["firewallError"]
    return out


def set_clipboard(text: str) -> dict:
    env = _gui_env()
    reap_retired_procs()
    try:
        proc = subprocess.Popen(
            ["wl-copy"],
            stdin=subprocess.PIPE,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=env,
            start_new_session=True,
        )
        assert proc.stdin is not None
        proc.stdin.write(text.encode("utf-8"))
        proc.stdin.close()
        with PROC_LOCK:
            RETIRED_PROCS.append(proc)
        return {"ok": True, "bytes": len(text.encode("utf-8"))}
    except Exception as err:
        return {"ok": False, "error": str(err)}


_ATSPI_REVERSE_DNS_TLDS = frozenset(
    {"org", "com", "net", "io", "app", "de", "uk", "md", "eu", "fr", "ch", "edu", "gov"}
)

_ATSPI_ALIAS_GROUPS: tuple[frozenset[str], ...] = (
    frozenset(
        {
            "libreoffice",
            "libreofficewriter",
            "libreofficecalc",
            "libreofficeimpress",
            "libreofficedraw",
            "libreofficestartcenter",
            "soffice",
            "sofficebin",
            "swriter",
            "scalc",
            "simpress",
            "sdraw",
        }
    ),
    frozenset({"gnome2048", "twentyfortyeight", "gnometwentyfortyeight", "2048"}),
    frozenset({"dbeaver", "dbeaverce", "java", "swt"}),
    frozenset({"aisleriot", "sol", "solitaire"}),
    frozenset({"gimp", "gnugimp"}),
    frozenset({"gnometexteditor", "texteditor"}),
    frozenset({"gnomesystemmonitor", "systemmonitor"}),
    frozenset({"gnomecalculator", "calculator", "galculator"}),
    frozenset({"gnomemines", "mines"}),
    frozenset({"fileroller", "archivemanager"}),
    frozenset({"papers", "evince", "documentviewer"}),
    frozenset({"eog", "eyeofgnome", "imageviewer"}),
    frozenset({"nautilus", "files"}),
    frozenset({"xournalpp", "xournal"}),
    frozenset({"thunderbird", "thunderbirdesr"}),
    frozenset({"zotero", "zoterobin"}),
    frozenset({"keepassxc", "keepass"}),
    frozenset({"sqlitebrowser", "dbbrowserforsqlite"}),
)


def _strip_atspi_suffixes(clean: str) -> str:
    s = clean.strip().lower()
    for ext in (".desktop", ".bin", ".real", ".exe"):
        if s.endswith(ext):
            s = s[: -len(ext)]
    # Strip trailing dotted version suffixes (e.g. gimp-3.0, gimp-2.10) or short major versions (-3, -4),
    # while preserving 4-digit app names like gnome-2048.
    s = re.sub(r"(?:[-_\s]+v?\d+(?:\.\d+)+|[-_\s]+v?\d{1,2})$", "", s)
    for flavor in ("-esr", "-ce", "-gtk", "-qt", "-wayland"):
        if s.endswith(flavor) and len(s) > len(flavor) + 1:
            s = s[: -len(flavor)]
    return s


def _normalize_atspi_token(raw: str) -> str:
    clean = (raw or "").strip().lower()
    if clean.endswith(".desktop"):
        clean = clean[:-8]
    # For reverse-DNS app IDs (e.g. org.gimp.GIMP, org.gnome.TwentyFortyEight), prefer the last segment.
    parts = [p for p in clean.split(".") if p]
    if len(parts) >= 2 and parts[0] in _ATSPI_REVERSE_DNS_TLDS:
        clean = parts[-1]
    clean = _strip_atspi_suffixes(clean)
    return re.sub(r"[^a-z0-9]+", "", clean)


def _atspi_candidate_tokens(raw: str) -> set[str]:
    clean = (raw or "").strip().lower()
    if not clean:
        return set()
    if clean.endswith(".desktop"):
        clean = clean[:-8]
    tokens: set[str] = set()
    primary = _normalize_atspi_token(clean)
    if primary:
        tokens.add(primary)
    stripped_full = _strip_atspi_suffixes(clean)
    stripped_alnum = re.sub(r"[^a-z0-9]+", "", stripped_full)
    if stripped_alnum:
        tokens.add(stripped_alnum)
    raw_alnum = re.sub(r"[^a-z0-9]+", "", clean)
    if raw_alnum:
        tokens.add(raw_alnum)
    parts = [p for p in clean.split(".") if p]
    if len(parts) >= 2 and parts[0] in _ATSPI_REVERSE_DNS_TLDS:
        post_tld = re.sub(r"[^a-z0-9]+", "", "".join(parts[1:]))
        if post_tld:
            tokens.add(post_tld)
        last_seg = re.sub(r"[^a-z0-9]+", "", _strip_atspi_suffixes(parts[-1]))
        if last_seg:
            tokens.add(last_seg)
    if "-" in stripped_full:
        head = re.sub(r"[^a-z0-9]+", "", stripped_full.split("-", 1)[0])
        if head == "libreoffice":
            tokens.add(head)
    return tokens


def _atspi_app_matches(filter_raw: str, app_name_raw: str) -> bool:
    needle = (filter_raw or "").strip().lower()
    app_lower = (app_name_raw or "").strip().lower()
    if not needle:
        return True
    if not app_lower:
        return False
    if needle == app_lower:
        return True
    f_tokens = _atspi_candidate_tokens(filter_raw)
    a_tokens = _atspi_candidate_tokens(app_name_raw)
    if not f_tokens or not a_tokens:
        return False
    if f_tokens & a_tokens:
        return True
    for group in _ATSPI_ALIAS_GROUPS:
        if (f_tokens & group) and (a_tokens & group):
            return True
    for ft in f_tokens:
        for at in a_tokens:
            if min(len(ft), len(at)) >= 4 and (ft in at or at in ft):
                return True
    return False


def _normalize_atspi_title(raw: str) -> str:
    clean = (raw or "").strip().lower()
    if not clean:
        return ""
    clean = re.sub(r"[\u2010-\u2015\u2212\-—–•·|]+", " ", clean)
    return re.sub(r"\s+", " ", clean).strip()


def _atspi_title_matches(title_filter: str, win_title: str) -> bool:
    tf = _normalize_atspi_title(title_filter)
    if not tf:
        return True
    wt = _normalize_atspi_title(win_title)
    if not wt:
        return False
    return tf in wt or wt in tf


class AtspiBridge:
    """Thread-safe lazy AT-SPI2 semantic tree observer & action executor."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._atspi = None

    def _lib(self):
        if self._atspi is not None:
            return self._atspi
        import gi
        gi.require_version("Atspi", "2.0")
        from gi.repository import Atspi
        self._atspi = Atspi
        return Atspi

    def _safe_rect(self, acc, coord_type) -> dict | None:
        try:
            Atspi = self._lib()
            comp = acc.get_component_iface()
            if comp is None:
                return None
            ext = Atspi.Component.get_extents(comp, coord_type)
            x, y, w, h = int(ext.x), int(ext.y), int(ext.width), int(ext.height)
            # GTK4/Wayland AT-SPI2 emits INT32_MIN (-2147483648) when a widget has no mapped extents
            if x <= -1_000_000_000 or y <= -1_000_000_000 or w < 0 or h < 0:
                return None
            return {"x": x, "y": y, "width": w, "height": h}
        except Exception:
            return None

    def _safe_text(self, acc) -> str:
        try:
            Atspi = self._lib()
            ti = acc.get_text_iface()
            if ti is None:
                return ""
            count = Atspi.Text.get_character_count(ti)
            if count <= 0:
                return ""
            return str(Atspi.Text.get_text(ti, 0, min(count, 2000)))
        except Exception:
            return ""

    def _safe_actions(self, acc) -> list[str]:
        out: list[str] = []
        try:
            Atspi = self._lib()
            ai = acc.get_action_iface()
            if ai is None:
                return out
            n = Atspi.Action.get_n_actions(ai)
            for i in range(n):
                nm = Atspi.Action.get_action_name(ai, i)
                out.append(str(nm or f"action_{i}"))
        except Exception:
            pass
        return out

    def _safe_states(self, acc) -> list[str]:
        out: list[str] = []
        try:
            ss = acc.get_state_set()
            if ss is None:
                return out
            for s in ss.get_states():
                out.append(str(s.value_nick))
        except Exception:
            pass
        return out

    def _safe_labelled_by_name(self, acc) -> str:
        """Resolve GTK3/ATK ATK_RELATION_LABELLED_BY text when a control's own accessible name is empty."""
        try:
            Atspi = self._lib()
            rels = acc.get_relation_set()
            if not rels:
                return ""
            parts: list[str] = []
            for rel in rels:
                if rel is None:
                    continue
                try:
                    if rel.get_relation_type() != Atspi.RelationType.LABELLED_BY:
                        continue
                    n_targets = rel.get_n_targets()
                except Exception:
                    continue
                for ti in range(min(int(n_targets or 0), 4)):
                    try:
                        target = rel.get_target(ti)
                        if target is None:
                            continue
                        tname = str(target.get_name() or "").strip()
                        if not tname:
                            tname = self._safe_text(target).strip()
                        tname = tname.rstrip(":").strip()
                        if tname and tname not in parts:
                            parts.append(tname)
                    except Exception:
                        continue
            return " ".join(parts).strip()
        except Exception:
            return ""

    def _safe_child_label_name(self, acc, depth: int = 0) -> str:
        """Extract visible label text nested inside GTK3 buttons/toggles/menu items when own name is empty."""
        if depth > 2:
            return ""
        try:
            cnt = int(acc.get_child_count() or 0)
        except Exception:
            return ""
        parts: list[str] = []
        for ci in range(min(cnt, 6)):
            try:
                ch = acc.get_child_at_index(ci)
                if ch is None:
                    continue
                crole = str(ch.get_role_name() or "").lower()
                if crole in ("label", "text", "accel label", "static"):
                    cname = str(ch.get_name() or "").strip() or self._safe_text(ch).strip()
                    if cname and cname not in parts:
                        parts.append(cname)
                elif depth < 2 and crole in ("panel", "filler", "box", "frame", "grouping"):
                    nested = self._safe_child_label_name(ch, depth + 1)
                    if nested and nested not in parts:
                        parts.append(nested)
            except Exception:
                continue
        return " ".join(parts).strip()

    def _safe_value(self, acc, role: str = "") -> dict | None:
        if role not in ("spin button", "slider", "dial", "progress bar", "scroll bar"):
            return None
        try:
            Atspi = self._lib()
            vi = acc.get_value_iface()
            if vi is None:
                return None
            cur = float(Atspi.Value.get_current_value(vi))
            if not math.isfinite(cur):
                return None
            info: dict[str, float] = {"value": round(cur, 4)}
            try:
                lo = float(Atspi.Value.get_minimum_value(vi))
                hi = float(Atspi.Value.get_maximum_value(vi))
                if math.isfinite(lo) and math.isfinite(hi) and hi >= lo:
                    info["minValue"] = round(lo, 4)
                    info["maxValue"] = round(hi, 4)
            except Exception:
                pass
            return info
        except Exception:
            return None

    def list_apps(self) -> list[dict]:
        with self._lock:
            Atspi = self._lib()
            desktop = Atspi.get_desktop(0)
            apps: list[dict] = []
            for i in range(desktop.get_child_count()):
                app = desktop.get_child_at_index(i)
                if app is None:
                    continue
                wins: list[dict] = []
                for j in range(app.get_child_count()):
                    win = app.get_child_at_index(j)
                    if win is None:
                        continue
                    wins.append(
                        {
                            "index": j,
                            "name": str(win.get_name() or ""),
                            "role": str(win.get_role_name() or ""),
                            "bounds": self._safe_rect(win, Atspi.CoordType.WINDOW),
                        }
                    )
                pid = None
                try:
                    pid = int(app.get_process_id())
                except Exception:
                    pass
                apps.append(
                    {
                        "index": i,
                        "name": str(app.get_name() or ""),
                        "pid": pid,
                        "windows": wins,
                    }
                )
            return apps

    def observe(
        self,
        app_filter: str | None = None,
        window_title: str | None = None,
        max_nodes: int = 80,
        pid: int | None = None,
        query: str | None = None,
    ) -> dict:
        with self._lock:
            Atspi = self._lib()
            desktop = Atspi.get_desktop(0)
            needle = (app_filter or "").strip()
            title_needle = (window_title or "").strip()
            query_needle = (query or "").strip().lower()
            limit = max(1, min(int(max_nodes), 240))
            max_visited = 3200
            visited = 0
            target_pid = pid if isinstance(pid, int) and not isinstance(pid, bool) and pid > 0 else None

            target_apps = []
            if target_pid is not None:
                for i in range(desktop.get_child_count()):
                    app = desktop.get_child_at_index(i)
                    if app is None:
                        continue
                    try:
                        app_pid = int(app.get_process_id())
                    except Exception:
                        app_pid = None
                    if app_pid == target_pid:
                        target_apps.append((i, app, str(app.get_name() or "")))

            if not target_apps:
                for i in range(desktop.get_child_count()):
                    app = desktop.get_child_at_index(i)
                    if app is None:
                        continue
                    app_name = str(app.get_name() or "")
                    if needle and not _atspi_app_matches(needle, app_name):
                        continue
                    target_apps.append((i, app, app_name))

            # Fallback: if app_filter missed due to Wayland appId vs AT-SPI app name mismatch, match by window_title
            if not target_apps and title_needle:
                for i in range(desktop.get_child_count()):
                    app = desktop.get_child_at_index(i)
                    if app is None:
                        continue
                    app_name = str(app.get_name() or "")
                    for wi in range(app.get_child_count()):
                        win = app.get_child_at_index(wi)
                        if win is None:
                            continue
                        if _atspi_title_matches(title_needle, str(win.get_name() or "")):
                            target_apps.append((i, app, app_name))
                            break

            if not target_apps:
                return {"appName": app_filter or "", "windowTitle": window_title or "", "windowBounds": None, "nodes": []}

            interactive_roles = {
                "push button",
                "toggle button",
                "menu button",
                "menu item",
                "check menu item",
                "radio menu item",
                "menu",
                "menu bar",
                "check box",
                "radio button",
                "text",
                "entry",
                "search box",
                "password text",
                "document text",
                "document web",
                "paragraph",
                "combo box",
                "spin button",
                "slider",
                "page tab",
                "page tab list",
                "link",
                "list",
                "list box",
                "list item",
                "table",
                "tree table",
                "table cell",
                "tree item",
                "row",
                "column header",
                "terminal",
                "icon",
                "label",
                "heading",
                "tool bar",
                "scroll bar",
                "status bar",
            }

            nodes: list[dict] = []
            low_priority_nodes: list[dict] = []
            hidden_query_matches: list[dict] = []
            truncated_reasons: set[str] = set()
            picked_app = ""
            picked_win = ""
            picked_bounds = None

            from collections import deque

            def _has_mapped_bounds(rect: dict | None) -> bool:
                return bool(
                    rect
                    and rect.get("width", 0) > 0
                    and rect.get("height", 0) > 0
                    and rect.get("x", -1_000_000_000) > -1_000_000
                    and rect.get("y", -1_000_000_000) > -1_000_000
                )

            def _is_closed_menu_container(role_str: str, st_set: set[str], acc_obj) -> bool:
                """Detect collapsed GTK3/LibreOffice/GIMP menu subtrees so they don't flood observe()."""
                if role_str not in ("menu", "popup menu"):
                    return False
                if "expanded" in st_set or "selected" in st_set:
                    return False
                # A menubar item like "File" itself has role="menu" and state="showing",
                # while its submenu children ("New", "Open", ...) are NOT "showing" until opened.
                try:
                    c_count = acc_obj.get_child_count()
                    if c_count <= 0:
                        return False
                    for probe_idx in range(min(c_count, 5)):
                        probe_child = acc_obj.get_child_at_index(probe_idx)
                        if probe_child is None:
                            continue
                        pst = set(self._safe_states(probe_child))
                        if "showing" in pst:
                            return False
                        prect = self._safe_rect(probe_child, Atspi.CoordType.WINDOW)
                        if _has_mapped_bounds(prect):
                            return False
                    return True
                except Exception:
                    return False

            def walk_bfs(root_win, root_path: list[int]) -> None:
                nonlocal visited
                # Use breadth-first traversal so menubar headers, toolbars, sidebars, dialog inputs,
                # and action buttons are discovered evenly instead of one deep menu/list starving maxNodes.
                queue = deque([(root_win, root_path, 1)])
                while queue and visited < max_visited:
                    if len(nodes) >= limit:
                        truncated_reasons.add("node_limit")
                        break
                    acc, path, depth = queue.popleft()
                    if depth > 32:
                        truncated_reasons.add("depth_cap")
                        continue
                    visited += 1
                    try:
                        states = self._safe_states(acc)
                        state_set = set(states)
                        if "defunct" in state_set:
                            continue
                        role = str(acc.get_role_name() or "")
                    except Exception:
                        continue

                    is_visible_state = "showing" in state_set or "visible" in state_set
                    # Fast-prune unshown non-interactive containers during unfiltered observe
                    if not query_needle and not is_visible_state:
                        try:
                            cnt = acc.get_child_count()
                        except Exception:
                            cnt = 0
                        for ci in range(min(cnt, 120)):
                            ch = acc.get_child_at_index(ci)
                            if ch is not None:
                                queue.append((ch, [*path, ci], depth + 1))
                        continue

                    try:
                        name = str(acc.get_name() or "")
                        if not name.strip() and role in (
                            "spin button",
                            "slider",
                            "text",
                            "entry",
                            "combo box",
                            "check box",
                            "radio button",
                            "toggle button",
                            "push button",
                            "menu button",
                            "menu item",
                            "search box",
                            "password text",
                        ):
                            name = self._safe_labelled_by_name(acc)
                        if not name.strip() and role in (
                            "push button",
                            "toggle button",
                            "menu button",
                            "check box",
                            "radio button",
                            "menu item",
                            "check menu item",
                            "radio menu item",
                            "page tab",
                        ):
                            name = self._safe_child_label_name(acc)
                        actions = self._safe_actions(acc)
                        text = self._safe_text(acc)
                        bounds = self._safe_rect(acc, Atspi.CoordType.WINDOW)
                        # Under pure Wayland, SCREEN extents are unused (Hi0 fuses WINDOW bounds
                        # with ShadowCompositor origin), saving one synchronous D-Bus IPC per node.
                        screen_bounds = None
                    except Exception:
                        continue

                    mapped = _has_mapped_bounds(bounds)
                    is_showing = "showing" in state_set or (mapped and "visible" in state_set)
                    is_meaningful = (
                        role in interactive_roles
                        or len(actions) > 0
                        or "editable" in state_set
                        or "focusable" in state_set
                        or (depth <= 2 and (name or text))
                    )
                    # Drop empty container wrappers that carry no name, text, action, or editable/focusable capability
                    has_content = bool(
                        name.strip()
                        or text.strip()
                        or actions
                        or "editable" in state_set
                        or "focusable" in state_set
                        or role in ("text", "entry", "terminal", "document text", "push button", "toggle button")
                    )

                    if is_meaningful and has_content:
                        desc = str(acc.get_description() or "")
                        if not name.strip() and desc.strip() and role in (
                            "push button",
                            "toggle button",
                            "menu button",
                            "check box",
                            "radio button",
                            "spin button",
                            "slider",
                            "combo box",
                        ):
                            first_line = desc.strip().splitlines()[0].strip()
                            if 0 < len(first_line) <= 64:
                                name = first_line
                        val_info = self._safe_value(acc, role)
                        enriched_actions = list(actions)
                        if "editable" in state_set and "set_text" not in enriched_actions:
                            enriched_actions.append("set_text")
                        if val_info and "set_value" not in enriched_actions:
                            enriched_actions.append("set_value")
                        if query_needle:
                            if query_needle in f"{role} {name} {text} {desc}".lower():
                                rec = {
                                    "path": path,
                                    "role": role,
                                    "name": name,
                                    "description": desc,
                                    "text": text,
                                    "actions": enriched_actions,
                                    "states": states[:12],
                                    "bounds": bounds,
                                    "screenBounds": screen_bounds,
                                }
                                if val_info:
                                    rec.update(val_info)
                                if is_showing:
                                    nodes.append(rec)
                                elif len(hidden_query_matches) < limit:
                                    hidden_query_matches.append(rec)
                        elif is_showing:
                            rec = {
                                "path": path,
                                "role": role,
                                "name": name,
                                "description": desc,
                                "text": text,
                                "actions": enriched_actions,
                                "states": states[:12],
                                "bounds": bounds,
                                "screenBounds": screen_bounds,
                            }
                            if val_info:
                                rec.update(val_info)
                            # Defer completely unnamed toolbar/icon buttons so they never starve
                            # real labeled dialog controls, buttons (OK/Cancel), or menu items.
                            is_nameless_button = (
                                role in ("push button", "toggle button", "menu button", "icon")
                                and not name.strip()
                                and not text.strip()
                                and not desc.strip()
                            )
                            if is_nameless_button:
                                if len(low_priority_nodes) < limit:
                                    low_priority_nodes.append(rec)
                            else:
                                nodes.append(rec)

                    # Skip descending into collapsed menus during unfiltered observe so closed submenus
                    # (e.g. LibreOffice File->New->... with 300+ unmapped enabled items) never drown out the UI.
                    if not query_needle and _is_closed_menu_container(role, state_set, acc):
                        truncated_reasons.add("collapsed_menu_skipped")
                        continue

                    try:
                        cnt = acc.get_child_count()
                    except Exception:
                        cnt = 0
                    if cnt > 120:
                        truncated_reasons.add("child_cap")
                    for ci in range(min(cnt, 120)):
                        ch = acc.get_child_at_index(ci)
                        if ch is not None:
                            queue.append((ch, [*path, ci], depth + 1))
                if queue and visited >= max_visited:
                    truncated_reasons.add("visit_budget")

            all_windows: list[tuple[int, int, str, object, str]] = []
            matched_windows: list[tuple[int, int, str, object, str]] = []
            for app_idx, app, app_name in target_apps:
                for wi in range(app.get_child_count()):
                    win = app.get_child_at_index(wi)
                    if win is None:
                        continue
                    wtitle = str(win.get_name() or "")
                    entry = (app_idx, wi, app_name, win, wtitle)
                    all_windows.append(entry)
                    if not title_needle or _atspi_title_matches(title_needle, wtitle):
                        matched_windows.append(entry)

            def _win_priority(item: tuple[int, int, str, object, str]) -> tuple[int, int]:
                _, wi_idx, _, w_obj, _ = item
                st = set(self._safe_states(w_obj))
                rect = self._safe_rect(w_obj, Atspi.CoordType.WINDOW)
                try:
                    wrole = str(w_obj.get_role_name() or "").lower()
                except Exception:
                    wrole = ""
                is_showing = "showing" in st or "visible" in st
                has_area = bool(rect and rect.get("width", 0) > 0 and rect.get("height", 0) > 0)
                score = 0
                # Prefer an active/showing modal dialog or alert over the background parent frame
                if is_showing and ("modal" in st or wrole in ("dialog", "alert", "file chooser", "color chooser", "font chooser")):
                    score += 12
                if "active" in st:
                    score += 10
                if "showing" in st:
                    score += 4
                if "visible" in st:
                    score += 2
                if has_area:
                    score += 2
                try:
                    if w_obj.get_child_count() > 0:
                        score += 1
                except Exception:
                    pass
                # Tie-break toward newer windows (higher wi_idx) so newly opened non-modal
                # floating tool dialogs (e.g. GIMP GEGL frames) are observed before the main frame.
                return (score, wi_idx if (is_showing and has_area) else -wi_idx)

            # Fallback: if an app matched but title filter yielded 0 windows, pick the app's primary visible window
            if not matched_windows and all_windows:
                best_win = max(all_windows, key=_win_priority)
                matched_windows = [best_win]
            elif len(matched_windows) > 1:
                matched_windows.sort(key=_win_priority, reverse=True)

            for app_idx, wi, app_name, win, wtitle in matched_windows:
                if not picked_app:
                    picked_app = app_name
                    picked_win = wtitle
                    picked_bounds = self._safe_rect(win, Atspi.CoordType.WINDOW)
                walk_bfs(win, [app_idx, wi])
                if len(nodes) >= limit:
                    break

            if query_needle and len(nodes) < limit and hidden_query_matches:
                nodes.extend(hidden_query_matches[: limit - len(nodes)])
            elif not query_needle and len(nodes) < limit and low_priority_nodes:
                nodes.extend(low_priority_nodes[: limit - len(nodes)])

            # Fallback label enrichment: for GTK3/GIMP/LibreOffice numeric/input controls whose
            # accessible name and LABELLED_BY relation are both empty, pair with same-row label text.
            label_candidates: list[tuple[str, float, float, float]] = []
            for rec in nodes:
                if rec.get("role") != "label":
                    continue
                ltext = str(rec.get("name") or rec.get("text") or "").strip().rstrip(":").strip()
                lb = rec.get("bounds")
                if not ltext or not _has_mapped_bounds(lb):
                    continue
                lcy = float(lb["y"]) + float(lb["height"]) * 0.5
                label_candidates.append((ltext, float(lb["x"]), float(lb["x"]) + float(lb["width"]), lcy))

            if label_candidates:
                unnamed_input_roles = {
                    "spin button",
                    "slider",
                    "text",
                    "entry",
                    "combo box",
                    "search box",
                    "password text",
                }
                for rec in nodes:
                    if rec.get("role") not in unnamed_input_roles or str(rec.get("name") or "").strip():
                        continue
                    cb = rec.get("bounds")
                    if not _has_mapped_bounds(cb):
                        continue
                    cx = float(cb["x"])
                    cy = float(cb["y"]) + float(cb["height"]) * 0.5
                    row_tol = max(14.0, float(cb["height"]) * 0.65)
                    best_text = ""
                    best_score = 1e9
                    for ltext, lx, lright, lcy in label_candidates:
                        dy = abs(lcy - cy)
                        if dy > row_tol:
                            continue
                        # Prefer labels positioned to the left of (or overlapping) the control on the same row
                        dx = cx - lright if lright <= cx + 8 else (lx - cx) + 200.0
                        if dx < -80.0:
                            continue
                        score = dy * 4.0 + abs(dx)
                        if score < best_score:
                            best_score = score
                            best_text = ltext
                    if best_text:
                        rec["name"] = best_text

            sorted_reasons = sorted(truncated_reasons)
            is_truncated = len(sorted_reasons) > 0
            return {
                "appName": picked_app or (target_apps[0][2] if target_apps else ""),
                "windowTitle": picked_win,
                "windowBounds": picked_bounds,
                "nodes": nodes,
                "complete": not is_truncated,
                "truncated": is_truncated,
                "nodesObserved": visited,
                "truncatedReasons": sorted_reasons,
            }

    @staticmethod
    def _check_actionability(states: list[str], action: str) -> dict | None:
        """Pre-action gate adapted from vercel-labs/agent-desktop: refuse defunct/disabled/hidden targets instead of returning false ok."""
        if not states:
            return None
        st = set(states)
        if "defunct" in st:
            return {
                "ok": False,
                "stale": True,
                "errorCode": "NODE_DEFUNCT",
                "error": "AT-SPI node is defunct (re-observe required)",
            }
        if action in ("click", "activate", "set_text"):
            if ("enabled" not in st and "sensitive" not in st) or ("disabled" in st):
                return {
                    "ok": False,
                    "errorCode": "NODE_DISABLED",
                    "error": "Target control is disabled or insensitive",
                    "states": states[:12],
                }
        if action in ("click", "focus"):
            if "showing" not in st and "visible" not in st:
                return {
                    "ok": False,
                    "errorCode": "NODE_HIDDEN",
                    "error": "Target control is hidden or not showing",
                    "states": states[:12],
                }
        return None

    def act(self, path: list[int], action: str, text: str | None = None) -> dict:
        with self._lock:
            Atspi = self._lib()
            node = Atspi.get_desktop(0)
            for idx in path:
                if idx < 0 or idx >= node.get_child_count():
                    return {"ok": False, "error": "AT-SPI node path expired", "stale": True}
                node = node.get_child_at_index(idx)
                if node is None:
                    return {"ok": False, "error": "AT-SPI child vanished", "stale": True}

            bounds = self._safe_rect(node, Atspi.CoordType.WINDOW)
            screen_bounds = self._safe_rect(node, Atspi.CoordType.SCREEN)
            live_states = self._safe_states(node)
            gate_err = self._check_actionability(live_states, action)
            if gate_err is not None:
                return {**gate_err, "bounds": bounds, "screenBounds": screen_bounds}

            if action == "focus":
                comp = node.get_component_iface()
                if comp is not None and Atspi.Component.grab_focus(comp):
                    return {"ok": True, "method": "atspi_grab_focus", "bounds": bounds, "screenBounds": screen_bounds}
                return {"ok": False, "fallbackNeeded": True, "bounds": bounds, "screenBounds": screen_bounds}

            if action == "set_text":
                val = "" if text is None else str(text)

                def _try_set_node(target_node) -> dict | None:
                    try:
                        num = float(val.strip())
                    except ValueError:
                        num = None
                    # On GTK3 GtkSpinButton / GimpSpinScale / LibreOffice spin buttons,
                    # EditableText.set_text_contents only changes displayed text without updating
                    # GtkAdjustment (so clicking OK via AT-SPI applies the old value!).
                    # Calling Atspi.Value.set_current_value first commits the real numeric adjustment.
                    if num is not None and math.isfinite(num):
                        vi = target_node.get_value_iface()
                        if vi is not None:
                            try:
                                if Atspi.Value.set_current_value(vi, num):
                                    return {
                                        "ok": True,
                                        "method": "atspi_value",
                                        "actionName": "set_current_value",
                                        "value": num,
                                        "bounds": bounds,
                                        "screenBounds": screen_bounds,
                                    }
                            except Exception:
                                pass
                    et = target_node.get_editable_text_iface()
                    if et is not None:
                        try:
                            if Atspi.EditableText.set_text_contents(et, val):
                                return {
                                    "ok": True,
                                    "method": "atspi_editable_text",
                                    "actionName": "set_text_contents",
                                    "bounds": bounds,
                                    "screenBounds": screen_bounds,
                                }
                        except Exception:
                            pass
                    return None

                direct_res = _try_set_node(node)
                if direct_res is not None:
                    return direct_res

                # Composite widgets (e.g. LibreOffice spin button / combo box) may host EditableText/Value on a direct child.
                try:
                    c_cnt = min(int(node.get_child_count() or 0), 6)
                except Exception:
                    c_cnt = 0
                for ci in range(c_cnt):
                    try:
                        child = node.get_child_at_index(ci)
                    except Exception:
                        child = None
                    if child is None:
                        continue
                    child_res = _try_set_node(child)
                    if child_res is not None:
                        return child_res

                return {"ok": False, "fallbackNeeded": True, "bounds": bounds, "screenBounds": screen_bounds}

            # click / activate: 1) Atspi.Action.do_action — ONLY pick true activation actions (never scroll-to/copy!)
            available_actions: list[str] = []
            ai = node.get_action_iface()
            if ai is not None:
                try:
                    n_act = Atspi.Action.get_n_actions(ai)
                except Exception:
                    n_act = 0
                if n_act > 0:
                    chosen: int | None = None
                    chosen_name = ""
                    # Priority 1: explicit click / activate / press / toggle / open
                    for idx in range(n_act):
                        nm = str(Atspi.Action.get_action_name(ai, idx) or "")
                        available_actions.append(nm)
                        low = nm.lower()
                        if any(k in low for k in ("scroll", "copy", "cut", "paste", "delete", "zoom", "popup", "menu")):
                            continue
                        if any(k in low for k in ("click", "activate", "press", "toggle", "open", "push")):
                            chosen = idx
                            chosen_name = nm
                            break
                    if chosen is not None and Atspi.Action.do_action(ai, chosen):
                        return {
                            "ok": True,
                            "method": "atspi_do_action",
                            "actionName": chosen_name,
                            "bounds": bounds,
                            "screenBounds": screen_bounds,
                        }

            # 2) For selectable items (e.g. Nautilus table cell / sidebar list item), use Atspi.Selection on parent
            try:
                parent = node.get_parent()
                if parent is not None and len(path) >= 1:
                    sel = parent.get_selection_iface()
                    if sel is not None and Atspi.Selection.select_child(sel, int(path[-1])):
                        return {
                            "ok": True,
                            "method": "atspi_selection",
                            "actionName": "select_child",
                            "bounds": bounds,
                            "screenBounds": screen_bounds,
                        }
            except Exception:
                pass

            # 3) For focusable text/editor/control nodes without Action, try grab_focus on activate/focus
            try:
                role = str(node.get_role_name() or "").lower()
                if role in ("text", "entry", "search box", "document text", "terminal", "spin button", "combo box"):
                    comp = node.get_component_iface()
                    if comp is not None and Atspi.Component.grab_focus(comp):
                        return {
                            "ok": True,
                            "method": "atspi_grab_focus",
                            "actionName": "focus",
                            "bounds": bounds,
                            "screenBounds": screen_bounds,
                        }
            except Exception:
                pass

            return {
                "ok": False,
                "fallbackNeeded": True,
                "availableActions": available_actions,
                "error": (
                    f"Node has no click/activate AT-SPI action (available: {', '.join(available_actions)})"
                    if available_actions
                    else "Node exposes no click/activate AT-SPI action"
                ),
                "bounds": bounds,
                "screenBounds": screen_bounds,
            }


ATSPI_BRIDGE = AtspiBridge()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        return

    def _send_json(self, status: int, body: dict) -> None:
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self, allow_empty: bool = False) -> tuple[dict | None, str | None]:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return ({} if allow_empty else {}), None
        raw = self.rfile.read(length)
        try:
            body = json.loads(raw.decode("utf-8"))
        except Exception:
            return None, "Invalid JSON"
        if not isinstance(body, dict):
            return None, "JSON body must be an object"
        return body, None

    def do_GET(self) -> None:
        path = urllib.parse.urlsplit(self.path).path
        if path == "/dev/ports":
            try:
                self._send_json(200, {"ok": True, "ports": discover_dev_ports()})
            except Exception as err:
                self._send_json(500, {"ok": False, "error": str(err), "ports": []})
            return
        if path in ("/apps/canvas", "/apps/canvas/", "/apps/draw-guess", "/apps/draw-guess/"):
            html_path = _resolve_canvas_html_path()
            if not html_path:
                self._send_json(404, {"ok": False, "error": "canvas.html not found"})
                return
            try:
                with open(html_path, "rb") as f:
                    raw = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
            except OSError as err:
                self._send_json(500, {"ok": False, "error": str(err)})
            return
        if path in ("/apps/canvas/icon.svg", "/apps/draw-guess/icon.svg"):
            raw = CANVAS_ICON_SVG.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "image/svg+xml; charset=utf-8")
            self.send_header("Cache-Control", "public, max-age=3600")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        if path in ("/apps/canvas/config", "/apps/draw-guess/agents"):
            locale_path = os.path.join(WORKSPACE_DIR, ".hi0", "locale.json")
            language = None
            try:
                if os.path.isfile(locale_path):
                    with open(locale_path, "r", encoding="utf-8") as f:
                        loc_loaded = json.load(f)
                    if isinstance(loc_loaded, dict) and isinstance(loc_loaded.get("language"), str) and loc_loaded["language"].strip():
                        language = loc_loaded["language"].strip()
            except Exception:
                pass
            self._send_json(
                200,
                {
                    "ok": True,
                    "language": language,
                    "agents": [],
                    "session": {"active": True, "startedBy": None},
                },
            )
            return
        if path == "/sdk/hi0-app.css":
            css_path = _resolve_theme_asset("hi0-app.css")
            if not css_path:
                self._send_json(404, {"ok": False, "error": "hi0-app.css not found"})
                return
            try:
                with open(css_path, "rb") as f:
                    raw = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "text/css; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
            except OSError as err:
                self._send_json(500, {"ok": False, "error": str(err)})
            return
        if path.startswith("/browser/t/"):
            tab_id = path[len("/browser/t/") :].strip("/")
            qs = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            to_url = (qs.get("to") or [""])[0].strip()
            # Prevent HTTP response splitting (CRLF injection) and unsafe schemes
            if (
                to_url
                and not any(ch in to_url for ch in ("\r", "\n", "\x00"))
                and not any(ord(ch) < 32 or ord(ch) == 127 for ch in to_url)
                and to_url.startswith(("http://", "https://"))
            ):
                parsed_to = urllib.parse.urlsplit(to_url)
                if parsed_to.scheme in ("http", "https") and parsed_to.netloc:
                    self.send_response(302)
                    self.send_header("Location", to_url)
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    return
            raw = _render_browser_newtab_html(tab_id or "t0").encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        if path == "/browser/tabs":
            try:
                self._send_json(200, list_browser_tabs())
            except Exception as err:
                self._send_json(500, {"ok": False, "error": str(err), "tabs": []})
            return
        if path == "/health":
            self._send_json(200, status_payload())
            return
        if path == "/launch/issues":
            qs = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            req_app = (qs.get("app") or [""])[0].strip() or None
            self._send_json(200, {"ok": True, "issues": get_recent_launch_issues(req_app)})
            return
        if path == "/vault/events":
            self._send_json(410, {"ok": False, "error": "Password vault capture has been removed (zero-custody policy)."})
            return
        if path == "/env":
            try:
                self._send_json(200, inspect_environment())
            except Exception as err:
                self._send_json(500, {"ok": False, "error": str(err)})
            return
        if path == "/capabilities":
            try:
                self._send_json(200, inspect_capabilities())
            except Exception as err:
                self._send_json(500, {"ok": False, "error": str(err)})
            return
        if path == "/cdp/targets":
            qs = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            raw_port = (qs.get("port") or [""])[0].strip()
            if raw_port:
                try:
                    cdp_port = _validate_cdp_port(raw_port)
                except ValueError as err:
                    self._send_json(400, {"ok": False, "error": str(err), "targets": []})
                    return
                try:
                    targets = CDP_PORT_PROXY.get_targets(cdp_port)
                    self._send_json(200, {"ok": True, "targets": targets})
                except Exception as err:
                    self._send_json(502, {"ok": False, "error": str(err), "targets": []})
                return
            if CDP_CLIENT is None or CDP_CLIENT._closed:
                self._send_json(503, {"ok": False, "error": "Chromium CDP pipe unavailable", "targets": []})
                return
            try:
                targets = CDP_CLIENT.get_targets()
                live_pages = [t for t in targets if t.get("type") == "page"]
                tab_by_tid: dict[str, dict] = {}
                with BROWSER_TABS_LOCK:
                    _reconcile_browser_tabs_locked(live_pages)
                    for tab in BROWSER_TABS:
                        tid = str(tab.get("targetId") or "")
                        if tid:
                            tab_by_tid[tid] = tab
                enriched: list[dict] = []
                canvas_url_prefix = f"http://127.0.0.1:{LAUNCHER_PORT}/apps/canvas"
                for t in targets:
                    item = dict(t)
                    tid = str(item.get("targetId") or "")
                    tab = tab_by_tid.get(tid)
                    if tab:
                        if tab.get("id"):
                            item["tabId"] = tab["id"]
                        if tab.get("appId"):
                            item["appId"] = tab["appId"]
                    elif str(item.get("url") or "").startswith(canvas_url_prefix):
                        item["appId"] = "chrome-127.0.0.1__apps_canvas-Default"
                    enriched.append(item)
                self._send_json(200, {"ok": True, "targets": enriched})
            except Exception as err:
                self._send_json(502, {"ok": False, "error": str(err), "targets": []})
            return
        if path == "/atspi/apps":
            try:
                apps = ATSPI_BRIDGE.list_apps()
                self._send_json(200, {"ok": True, "apps": apps})
            except Exception as err:
                self._send_json(502, {"ok": False, "error": str(err), "apps": []})
            return
        if path == "/clipboard":
            try:
                env = _gui_env()
                proc = subprocess.run(
                    ["wl-paste", "--no-newline"],
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=2.5,
                )
                text = proc.stdout if proc.returncode == 0 else ""
                self._send_json(200, {"ok": True, "text": text})
            except Exception as err:
                self._send_json(200, {"ok": True, "text": "", "note": str(err)})
            return
        if path == "/system/status":
            try:
                uptime_sec = 0.0
                try:
                    with open("/proc/uptime", "r", encoding="utf-8") as f:
                        uptime_sec = float(f.read().split()[0])
                except Exception:
                    pass
                mem_total_mb = 0
                mem_avail_mb = 0
                try:
                    with open("/proc/meminfo", "r", encoding="utf-8") as f:
                        for line in f:
                            if line.startswith("MemTotal:"):
                                mem_total_mb = int(line.split()[1]) // 1024
                            elif line.startswith("MemAvailable:"):
                                mem_avail_mb = int(line.split()[1]) // 1024
                except Exception:
                    pass
                load_avg = list(os.getloadavg()) if hasattr(os, "getloadavg") else []
                ws_usage = shutil.disk_usage(WORKSPACE_DIR) if os.path.isdir(WORKSPACE_DIR) else None
                ps_proc = subprocess.run(
                    ["ps", "-eo", "pid,user,pcpu,pmem,comm", "--sort=-pcpu"],
                    capture_output=True,
                    text=True,
                    timeout=2.5,
                )
                processes = []
                if ps_proc.returncode == 0:
                    for raw_line in ps_proc.stdout.splitlines()[1:21]:
                        parts = raw_line.split(None, 4)
                        if len(parts) == 5:
                            processes.append(
                                {
                                    "pid": int(parts[0]),
                                    "user": parts[1],
                                    "cpu": parts[2],
                                    "mem": parts[3],
                                    "command": parts[4],
                                }
                            )
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "uptimeSec": round(uptime_sec, 1),
                        "loadAvg": [round(v, 2) for v in load_avg],
                        "memory": {
                            "totalMb": mem_total_mb,
                            "availableMb": mem_avail_mb,
                            "usedMb": max(0, mem_total_mb - mem_avail_mb),
                        },
                        "workspaceDisk": (
                            {
                                "totalGb": round(ws_usage.total / (1024**3), 2),
                                "freeGb": round(ws_usage.free / (1024**3), 2),
                            }
                            if ws_usage
                            else None
                        ),
                        "processes": processes,
                    },
                )
            except Exception as err:
                self._send_json(500, {"ok": False, "error": str(err)})
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        path = urllib.parse.urlsplit(self.path).path
        body, err = self._read_json_body()
        if err is not None or body is None:
            self._send_json(400, {"ok": False, "error": err or "Invalid JSON"})
            return

        if path == "/launch":
            app = str(body.get("app", ""))
            try:
                res = launch_app(app, body.get("args"))
                self._send_json(200 if res.get("ok") else 400, res)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return
        if path in ("/vault/git-credential", "/vault/git-credential/reply"):
            self._send_json(
                410,
                {"ok": False, "found": False, "error": "Vault credential helper is disabled (zero-custody policy)."},
            )
            return
        if path == "/install":
            raw_pkgs = body.get("packages")
            if isinstance(raw_pkgs, list) and len(raw_pkgs) > 0:
                res = install_apt_packages([str(p) for p in raw_pkgs])
                err_status = int(res.pop("status", 500)) if not res.get("ok") else 200
                self._send_json(200 if res.get("ok") else err_status, res)
                return
            app = str(body.get("app", ""))
            pkg = body.get("pkg")
            raw_extras = body.get("extraPackages")
            extra_pkgs = [str(p) for p in raw_extras if isinstance(p, str)] if isinstance(raw_extras, list) else None
            kind = str(body.get("kind")) if isinstance(body.get("kind"), str) else None
            artifact_url = str(body.get("artifactUrl")) if isinstance(body.get("artifactUrl"), str) else None
            artifact_sha256 = str(body.get("artifactSha256")) if isinstance(body.get("artifactSha256"), str) else None
            res = install_app(
                app,
                str(pkg) if isinstance(pkg, str) else None,
                extra_packages=extra_pkgs,
                kind=kind,
                artifact_url=artifact_url,
                artifact_sha256=artifact_sha256,
            )
            err_status = int(res.pop("status", 500)) if not res.get("ok") else 200
            self._send_json(200 if res.get("ok") else err_status, res)
            return
        if path == "/uninstall":
            app = str(body.get("app") or body.get("id") or "")
            res = uninstall_app(app)
            err_status = int(res.pop("status", 400)) if not res.get("ok") else 200
            self._send_json(200 if res.get("ok") else err_status, res)
            return
        if path == "/browser/tabs/new":
            raw_url = body.get("url")
            res = create_browser_tab(str(raw_url) if isinstance(raw_url, str) else None)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/browser/tabs/activate":
            tab_id = str(body.get("id", "")).strip()
            if not tab_id:
                self._send_json(400, {"ok": False, "error": "Missing tab id"})
                return
            res = activate_browser_tab(tab_id)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/browser/close-all":
            res = close_all_browser_tabs()
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/browser/tabs/close":
            tab_id = str(body.get("id", "")).strip()
            if not tab_id:
                self._send_json(400, {"ok": False, "error": "Missing tab id"})
                return
            res = close_browser_tab(tab_id)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/browser/tabs/navigate":
            tab_id = str(body.get("id", "")).strip()
            raw_url = str(body.get("url", "")).strip()
            if not tab_id or not raw_url:
                self._send_json(400, {"ok": False, "error": "Missing id or url"})
                return
            res = navigate_browser_tab(tab_id, raw_url)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/browser/tabs/history":
            tab_id = str(body.get("id", "")).strip()
            action = str(body.get("action", "")).strip()
            if not tab_id or action not in ("back", "forward", "reload"):
                self._send_json(400, {"ok": False, "error": "Missing id or invalid action"})
                return
            res = history_browser_tab(tab_id, action)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/cdp/command":
            method = str(body.get("method", ""))
            if not method:
                self._send_json(400, {"ok": False, "error": "Missing CDP method"})
                return
            params = body.get("params")
            if params is not None and not isinstance(params, dict):
                self._send_json(400, {"ok": False, "error": "CDP params must be an object"})
                return
            target_id = body.get("targetId")
            tid_str = str(target_id) if isinstance(target_id, str) and target_id else None
            raw_cdp_port = body.get("cdpPort")
            if raw_cdp_port is not None:
                try:
                    cdp_port = _validate_cdp_port(raw_cdp_port)
                except ValueError as err:
                    self._send_json(400, {"ok": False, "error": str(err)})
                    return
                try:
                    out = CDP_PORT_PROXY.call(cdp_port, method, params, tid_str)
                    self._send_json(200, {"ok": True, **out})
                except TimeoutError as err:
                    self._send_json(504, {"ok": False, "error": str(err)})
                except Exception as err:
                    self._send_json(502, {"ok": False, "error": str(err)})
                return
            if CDP_CLIENT is None or CDP_CLIENT._closed:
                self._send_json(503, {"ok": False, "error": "Chromium CDP pipe unavailable"})
                return
            try:
                out = CDP_CLIENT.call(method, params, tid_str)
                self._send_json(200, {"ok": True, **out})
            except TimeoutError as err:
                self._send_json(504, {"ok": False, "error": str(err)})
            except Exception as err:
                self._send_json(502, {"ok": False, "error": str(err)})
            return
        if path == "/cdp/batch":
            raw_commands = body.get("commands")
            if not isinstance(raw_commands, list) or not raw_commands:
                self._send_json(400, {"ok": False, "error": "commands must be a non-empty list"})
                return
            if len(raw_commands) > MAX_CDP_BATCH_COMMANDS:
                self._send_json(
                    400,
                    {"ok": False, "error": f"commands exceeds max {MAX_CDP_BATCH_COMMANDS} items"},
                )
                return
            commands: list[tuple[str, dict | None]] = []
            for item in raw_commands:
                if not isinstance(item, dict):
                    self._send_json(400, {"ok": False, "error": "each batch item must be an object"})
                    return
                m = str(item.get("method", "")).strip()
                if not m:
                    self._send_json(400, {"ok": False, "error": "each batch item requires method"})
                    return
                p = item.get("params")
                if p is not None and not isinstance(p, dict):
                    self._send_json(400, {"ok": False, "error": "batch item params must be an object"})
                    return
                commands.append((m, p))
            target_id = body.get("targetId")
            tid_str = str(target_id) if isinstance(target_id, str) and target_id else None
            raw_cdp_port = body.get("cdpPort")
            if raw_cdp_port is not None:
                try:
                    cdp_port = _validate_cdp_port(raw_cdp_port)
                except ValueError as err:
                    self._send_json(400, {"ok": False, "error": str(err)})
                    return
                try:
                    out = CDP_PORT_PROXY.call_batch(cdp_port, commands, tid_str)
                    self._send_json(200, {"ok": True, **out})
                except TimeoutError as err:
                    self._send_json(504, {"ok": False, "error": str(err)})
                except Exception as err:
                    self._send_json(502, {"ok": False, "error": str(err)})
                return
            if CDP_CLIENT is None or CDP_CLIENT._closed:
                self._send_json(503, {"ok": False, "error": "Chromium CDP pipe unavailable"})
                return
            try:
                out = CDP_CLIENT.call_batch(commands, tid_str)
                self._send_json(200, {"ok": True, **out})
            except TimeoutError as err:
                self._send_json(504, {"ok": False, "error": str(err)})
            except Exception as err:
                self._send_json(502, {"ok": False, "error": str(err)})
            return
        if path == "/atspi/observe":
            try:
                app_name = body.get("app")
                win_title = body.get("windowTitle")
                max_nodes = int(body.get("maxNodes") or 80)
                raw_pid = body.get("pid")
                pid_val = (
                    raw_pid
                    if isinstance(raw_pid, int) and not isinstance(raw_pid, bool) and raw_pid > 0
                    else None
                )
                raw_query = body.get("query")
                query_val = str(raw_query) if isinstance(raw_query, str) and raw_query.strip() else None
                out = ATSPI_BRIDGE.observe(
                    str(app_name) if isinstance(app_name, str) and app_name else None,
                    str(win_title) if isinstance(win_title, str) and win_title else None,
                    max_nodes,
                    pid=pid_val,
                    query=query_val,
                )
                self._send_json(200, {"ok": True, **out})
            except Exception as err:
                self._send_json(502, {"ok": False, "error": str(err)})
            return
        if path == "/atspi/act":
            node_path = body.get("path")
            action = str(body.get("action") or "click")
            text = body.get("text")
            if not isinstance(node_path, list) or not all(isinstance(x, int) for x in node_path):
                self._send_json(400, {"ok": False, "error": "Missing integer path array"})
                return
            try:
                out = ATSPI_BRIDGE.act(node_path, action, str(text) if text is not None else None)
                self._send_json(200, out)
            except Exception as err:
                self._send_json(502, {"ok": False, "error": str(err)})
            return
        if path == "/clipboard":
            text = body.get("text")
            if not isinstance(text, str):
                self._send_json(400, {"ok": False, "error": "Missing text string"})
                return
            res = set_clipboard(text)
            self._send_json(200 if res.get("ok") else 500, res)
            return
        if path == "/theme":
            mode = str(body.get("theme") or "dark")
            res = apply_theme(mode)
            self._send_json(200 if res.get("ok") else 500, res)
            return
        if path == "/env/python/install":
            raw_pkgs = body.get("packages")
            if isinstance(raw_pkgs, str):
                pkgs = [p for p in re.split(r"[\s,]+", raw_pkgs) if p]
            elif isinstance(raw_pkgs, list):
                pkgs = [str(p) for p in raw_pkgs]
            else:
                self._send_json(400, {"ok": False, "error": "Missing packages array or string"})
                return
            res = manage_python_packages("install", pkgs)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/env/python/uninstall":
            raw_pkg = body.get("package") or body.get("packages")
            if isinstance(raw_pkg, str):
                pkgs = [raw_pkg]
            elif isinstance(raw_pkg, list):
                pkgs = [str(p) for p in raw_pkg]
            else:
                self._send_json(400, {"ok": False, "error": "Missing package name"})
                return
            res = manage_python_packages("uninstall", pkgs)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/capabilities/install":
            raw_ids = body.get("ids")
            raw_id = body.get("id")
            ids: list[str] = []
            if isinstance(raw_id, str) and raw_id.strip():
                ids.append(raw_id.strip())
            if isinstance(raw_ids, list):
                ids.extend(str(x).strip() for x in raw_ids if str(x).strip())
            if not ids:
                self._send_json(400, {"ok": False, "error": "Missing capability id or ids"})
                return
            res = install_capabilities(ids)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        if path == "/capabilities/uninstall":
            pack_id = str(body.get("id") or "").strip()
            if not pack_id:
                self._send_json(400, {"ok": False, "error": "Missing capability id"})
                return
            res = uninstall_capability(pack_id)
            self._send_json(200 if res.get("ok") else 400, res)
            return
        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_CONNECT(self) -> None:
        """Loopback-only TCP tunnel (`CONNECT /dev/tunnel/<port>` or `CONNECT 127.0.0.1:<port>`)
        allowing host wland-hub to proxy any guest dev server (HTTP, WebSocket HMR, DB)
        over the existing launcherPort without container restarts."""
        raw_target = (self.path or "").strip()
        port_num: int | None = None
        if raw_target.startswith("/dev/tunnel/"):
            raw_port = raw_target[len("/dev/tunnel/") :].split("/", 1)[0].split("?", 1)[0].strip()
            if raw_port.isdigit():
                port_num = int(raw_port)
        elif ":" in raw_target:
            host_part, _, port_part = raw_target.rpartition(":")
            if host_part in ("127.0.0.1", "localhost", "[::1]") and port_part.isdigit():
                port_num = int(port_part)

        if port_num is None or not _is_allowed_dev_port(port_num):
            self.send_error(403, "Forbidden tunnel target")
            return

        upstream: socket.socket | None = None
        try:
            upstream = socket.create_connection(("127.0.0.1", port_num), timeout=5.0)
            upstream.settimeout(None)
        except OSError as err:
            self.send_error(502, f"Cannot reach guest port {port_num}: {err}")
            return

        client_sock = self.connection
        try:
            client_sock.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
            client_sock.settimeout(None)
            _relay_bidirectional_sockets(client_sock, upstream)
        except Exception:
            pass
        finally:
            try:
                upstream.close()
            except Exception:
                pass
            self.close_connection = True

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path != "/apps/uninstall":
            self._send_json(404, {"ok": False, "error": "Not found"})
            return
        query = urllib.parse.parse_qs(parsed.query)
        app_id = (query.get("id") or [""])[0]
        if not app_id:
            body, err = self._read_json_body(allow_empty=True)
            if err is not None or body is None:
                self._send_json(400, {"ok": False, "error": err or "Invalid JSON"})
                return
            app_id = str(body.get("id") or "")
        try:
            res = uninstall_app(app_id)
            err_status = int(res.pop("status", 400)) if not res.get("ok") else 200
            self._send_json(200 if res.get("ok") else err_status, res)
        except Exception as exc:
            self._send_json(500, {"ok": False, "error": str(exc)})


_DEV_PORT_RESERVED = {
    48080,
    48081,
    int(os.environ.get("HI0_DISPLAY_PORT", "48080")),
    LAUNCHER_PORT,
}


def _is_allowed_dev_port(port: int) -> bool:
    if port in _DEV_PORT_RESERVED:
        return False
    if 9222 <= port <= 9299:
        return False
    return port in (80, 443) or (1024 <= port <= 65535)


def _slugify_dev_alias(raw: str) -> str:
    cleaned = re.sub(r"[^a-z0-9-]+", "-", (raw or "").strip().lower()).strip("-")
    if not cleaned:
        return ""
    return cleaned[:32].rstrip("-")


def _parse_proc_net_listen_inodes() -> list[dict]:
    """Parse /proc/net/tcp and /proc/net/tcp6 for listening TCP sockets."""
    found: dict[int, dict] = {}
    for proto_path, is_v6 in (("/proc/net/tcp", False), ("/proc/net/tcp6", True)):
        if not os.path.isfile(proto_path):
            continue
        try:
            with open(proto_path, "r", encoding="utf-8", errors="ignore") as f:
                lines = f.readlines()[1:]
        except OSError:
            continue
        for line in lines:
            parts = line.split()
            if len(parts) < 10:
                continue
            state = parts[3]
            if state != "0A":  # TCP_LISTEN
                continue
            local_addr = parts[1]
            if ":" not in local_addr:
                continue
            hex_ip, hex_port = local_addr.split(":", 1)
            try:
                port = int(hex_port, 16)
                inode = int(parts[9])
            except ValueError:
                continue
            if not _is_allowed_dev_port(port):
                continue
            if is_v6:
                bind = "::" if hex_ip == "00000000000000000000000000000000" else "::1"
            else:
                bind = "0.0.0.0" if hex_ip == "00000000" else "127.0.0.1"
            prev = found.get(port)
            if prev is None:
                found[port] = {"port": port, "bind": bind, "inodes": {inode}}
            else:
                prev["inodes"].add(inode)
                if bind in ("0.0.0.0", "::"):
                    prev["bind"] = bind
    return [found[p] for p in sorted(found.keys())]


def _map_inodes_to_processes(target_inodes: set[int]) -> dict[int, dict]:
    if not target_inodes:
        return {}
    mapping: dict[int, dict] = {}
    try:
        pids = [name for name in os.listdir("/proc") if name.isdigit()]
    except OSError:
        return mapping
    for pid_str in pids:
        fd_dir = f"/proc/{pid_str}/fd"
        try:
            fds = os.listdir(fd_dir)
        except OSError:
            continue
        matched: list[int] = []
        for fd in fds:
            try:
                link = os.readlink(os.path.join(fd_dir, fd))
            except OSError:
                continue
            if link.startswith("socket:[") and link.endswith("]"):
                try:
                    ino = int(link[8:-1])
                except ValueError:
                    continue
                if ino in target_inodes:
                    matched.append(ino)
        if not matched:
            continue
        pid = int(pid_str)
        comm = ""
        cmdline = ""
        cwd_name = ""
        try:
            with open(f"/proc/{pid_str}/comm", "r", encoding="utf-8", errors="ignore") as f:
                comm = f.read().strip()
        except OSError:
            pass
        try:
            with open(f"/proc/{pid_str}/cmdline", "rb") as f:
                raw = f.read().replace(b"\x00", b" ").decode("utf-8", errors="ignore").strip()
                cmdline = raw[:200]
        except OSError:
            pass
        try:
            cwd_real = os.readlink(f"/proc/{pid_str}/cwd")
            base = os.path.basename(cwd_real.rstrip("/"))
            if base and base not in ("workspace", "projects", "guiuser", "shelluser", "root", ""):
                cwd_name = base
        except OSError:
            pass
        info = {"pid": pid, "process": comm, "cmdline": cmdline, "cwdName": cwd_name}
        for ino in matched:
            mapping[ino] = info
    return mapping


def discover_dev_ports() -> list[dict]:
    entries = _parse_proc_net_listen_inodes()
    if not entries:
        return []
    all_inodes: set[int] = set()
    for e in entries:
        all_inodes.update(e["inodes"])
    proc_map = _map_inodes_to_processes(all_inodes)
    used_names: set[str] = set()
    result: list[dict] = []
    for e in entries:
        proc_info = None
        for ino in e["inodes"]:
            if ino in proc_map:
                proc_info = proc_map[ino]
                break
        process = (proc_info or {}).get("process") or ""
        cmdline = (proc_info or {}).get("cmdline") or ""
        cwd_name = (proc_info or {}).get("cwdName") or ""
        # Pick a clean portless-style suggested alias (project folder > framework > process > app-<port>)
        lower_cmd = cmdline.lower()
        framework = ""
        for fw in ("vite", "next", "astro", "nuxt", "storybook", "uvicorn", "fastapi", "flask", "django", "jupyter", "marimo", "rails", "postgres", "redis"):
            if fw in lower_cmd:
                framework = fw
                break
        raw_alias = _slugify_dev_alias(cwd_name) or _slugify_dev_alias(framework) or _slugify_dev_alias(process)
        if not raw_alias or raw_alias.isdigit() or raw_alias in used_names:
            raw_alias = f"app-{e['port']}"
        used_names.add(raw_alias)
        result.append(
            {
                "port": e["port"],
                "bind": e["bind"],
                "protocol": "tcp",
                "pid": (proc_info or {}).get("pid"),
                "process": process,
                "cmdline": cmdline,
                "suggestedName": raw_alias,
            }
        )
    return result


def _relay_bidirectional_sockets(sock_a: socket.socket, sock_b: socket.socket) -> None:
    import select as _select

    sockets = [sock_a, sock_b]
    try:
        while True:
            readable, _, exceptional = _select.select(sockets, [], sockets, 60.0)
            if exceptional:
                break
            if not readable:
                continue
            for src in readable:
                dst = sock_b if src is sock_a else sock_a
                data = src.recv(65536)
                if not data:
                    return
                dst.sendall(data)
    except OSError:
        pass


def _start_orphan_reaper_thread() -> None:
    def _loop() -> None:
        while True:
            time.sleep(10.0)
            try:
                reap_retired_procs()
            except Exception:
                pass

    t = threading.Thread(target=_loop, name="hi0-orphan-reaper", daemon=True)
    t.start()


def main() -> None:
    _enable_child_subreaper()
    _start_orphan_reaper_thread()
    ensure_workspace_subdirs()
    server = ThreadingHTTPServer(("0.0.0.0", LAUNCHER_PORT), Handler)
    server.daemon_threads = True
    server.serve_forever()


if __name__ == "__main__":
    main()
