"""Chromium multi-tab lifecycle, URL sanitization, and Cloud & Abyss v2.2 bilingual New Tab page."""

from __future__ import annotations

import html
import json
import os
import posixpath
import re
import shutil
import subprocess
import threading
import time
import urllib.parse

from . import launcher_attr, set_launcher_attr
from .theme_sync import _apply_chromium_color_scheme_to_target

_FALLBACK_TABS_LOCK = threading.Lock()
_FALLBACK_TABS: list[dict] = []
_FALLBACK_TAB_SEQ = 0
_FALLBACK_ACTIVE_ID: str | None = None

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


def _normalize_bilingual_locale(raw: object) -> str:
    if isinstance(raw, str):
        clean = raw.strip().lower().replace("_", "-")
        if clean.startswith("zh"):
            return "zh-Hans"
    return "en"


def read_guest_locale() -> str:
    """Read `.hi0/locale.json` safely without following symlinks, converging strictly to `zh-Hans` or `en`."""
    workspace_dir = str(launcher_attr("WORKSPACE_DIR", "/workspace"))
    hi0_dir = os.path.join(workspace_dir, ".hi0")
    locale_path = os.path.join(hi0_dir, "locale.json")
    try:
        if not os.path.islink(workspace_dir) and not os.path.islink(hi0_dir) and not os.path.islink(locale_path):
            if os.path.isfile(locale_path):
                with open(locale_path, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    candidate = loaded.get("language") or loaded.get("locale")
                    if isinstance(candidate, str) and candidate.strip():
                        return _normalize_bilingual_locale(candidate)
    except Exception:
        pass
    env_loc = (os.environ.get("HI0_LOCALE") or "").strip()
    if env_loc:
        return _normalize_bilingual_locale(env_loc)
    return "en"


def _tabs_lock():
    return launcher_attr("BROWSER_TABS_LOCK", _FALLBACK_TABS_LOCK)


def _tabs_list() -> list[dict]:
    return launcher_attr("BROWSER_TABS", _FALLBACK_TABS)


def _next_browser_tab_id() -> str:
    global _FALLBACK_TAB_SEQ
    with _tabs_lock():
        seq = int(launcher_attr("BROWSER_TAB_SEQ", _FALLBACK_TAB_SEQ)) + 1
        _FALLBACK_TAB_SEQ = seq
        set_launcher_attr("BROWSER_TAB_SEQ", seq)
        return f"t{seq}"


def browser_tab_app_id(tab_id: str) -> str:
    return f"chrome-127.0.0.1__browser_t_{tab_id}-Default"


def _browser_tab_launch_url(tab_id: str, target_url: str | None = None) -> str:
    prefix = str(launcher_attr("BROWSER_TAB_PREFIX_URL", "http://127.0.0.1:48081/browser/t/"))
    base = f"{prefix}{tab_id}"
    if target_url:
        return f"{base}?to={urllib.parse.quote(target_url, safe='')}"
    return base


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
    prefix = str(launcher_attr("BROWSER_TAB_PREFIX_URL", "http://127.0.0.1:48081/browser/t/"))
    if not url or url.startswith(prefix):
        return "新标签页" if read_guest_locale() == "zh-Hans" else "New Tab"
    try:
        parsed = urllib.parse.urlsplit(url)
        host = (parsed.hostname or "").removeprefix("www.")
        return host or url
    except Exception:
        return url


def _render_browser_newtab_html(tab_id: str) -> str:
    safe_tab_id = html.escape(re.sub(r"[\r\n\x00-\x1f]", "", str(tab_id or "t0"))[:64], quote=True)
    locale = read_guest_locale()
    is_zh = locale == "zh-Hans"
    title = "新标签页" if is_zh else "New Tab"
    placeholder = "输入网址或搜索…" if is_zh else "Search or enter address…"
    aria_label = "输入网址或搜索" if is_zh else "Search or enter address"
    return f"""<!doctype html>
<html lang="{locale}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{title}</title>
<style id="hi0-fallback-tokens">
  :root, :root[data-theme="light"] {{
    color-scheme: light;
    --hi0-canvas: #F9F9FA;
    --hi0-card: #FFFFFF;
    --hi0-control: #FFFFFF;
    --hi0-control-hover: #EAEAEF;
    --hi0-ink: #1C1F26;
    --hi0-ink-strong: #111318;
    --hi0-ink-secondary: #525866;
    --hi0-ink-tertiary: #616775;
    --hi0-border: rgba(17, 19, 24, 0.085);
    --hi0-accent: #1868C4;
    --hi0-radius-sm: 8px;
    --hi0-radius-pill: 9999px;
    --hi0-control-h-lg: 36px;
  }}
  @media (prefers-color-scheme: dark) {{
    :root:not([data-theme="light"]) {{
      color-scheme: dark;
      --hi0-canvas: #05070A;
      --hi0-card: #0B0E13;
      --hi0-control: #121720;
      --hi0-control-hover: #181F2B;
      --hi0-ink: #EAF0F7;
      --hi0-ink-strong: #FFFFFF;
      --hi0-ink-secondary: #92A2B4;
      --hi0-ink-tertiary: #77879A;
      --hi0-border: rgba(196, 226, 248, 0.08);
      --hi0-accent: #3888F0;
    }}
  }}
  :root[data-theme="dark"] {{
    color-scheme: dark;
    --hi0-canvas: #05070A;
    --hi0-card: #0B0E13;
    --hi0-control: #121720;
    --hi0-control-hover: #181F2B;
    --hi0-ink: #EAF0F7;
    --hi0-ink-strong: #FFFFFF;
    --hi0-ink-secondary: #92A2B4;
    --hi0-ink-tertiary: #77879A;
    --hi0-border: rgba(196, 226, 248, 0.08);
    --hi0-accent: #3888F0;
  }}
</style>
<link rel="stylesheet" href="/sdk/hi0-app.css" />
<style>
  * {{ box-sizing: border-box; }}
  html, body {{
    margin: 0; height: 100%; background: var(--hi0-canvas); color: var(--hi0-ink);
    font-family: var(--hi0-font-ui, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif);
    display: flex; align-items: center; justify-content: center;
    -webkit-font-smoothing: antialiased;
  }}
  .wrap {{ width: min(520px, 86vw); display: flex; flex-direction: column; gap: 16px; transform: translateY(-24px); }}
  form {{
    display: flex; align-items: center; gap: 10px;
    height: 36px; padding: 0 12px; border-radius: var(--hi0-radius-sm, 8px);
    background: var(--hi0-card); border: 1px solid var(--hi0-border);
  }}
  form:focus-within {{ border-color: var(--hi0-accent); outline: 1px solid var(--hi0-accent); }}
  input {{
    flex: 1; border: 0; outline: 0; background: transparent; color: var(--hi0-ink-strong);
    font-size: 13px; font-family: inherit; height: 100%;
  }}
  input::placeholder {{ color: var(--hi0-ink-tertiary); }}
  .links {{ display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }}
  a {{
    text-decoration: none; color: var(--hi0-ink-secondary); font-size: 12px; font-weight: 500;
    height: 28px; display: inline-flex; align-items: center;
    padding: 0 12px; border-radius: var(--hi0-radius-pill, 9999px); border: 1px solid var(--hi0-border);
    background: var(--hi0-control); transition: background 120ms, color 120ms, border-color 120ms;
  }}
  a:hover, a:focus-visible {{ background: var(--hi0-control-hover); color: var(--hi0-ink-strong); outline: none; border-color: var(--hi0-accent); }}
</style>
</head>
<body data-tab-id="{safe_tab_id}">
  <div class="wrap">
    <form id="f">
      <input id="q" type="text" aria-label="{aria_label}" placeholder="{placeholder}" autocomplete="off" autofocus />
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
    global _FALLBACK_ACTIVE_ID
    tabs = _tabs_list()
    active_id = launcher_attr("BROWSER_ACTIVE_TAB_ID", _FALLBACK_ACTIVE_ID)
    prefix = str(launcher_attr("BROWSER_TAB_PREFIX_URL", "http://127.0.0.1:48081/browser/t/"))
    launcher_port = int(launcher_attr("LAUNCHER_PORT", 48081))

    page_by_id = {str(p.get("targetId") or ""): p for p in live_pages if p.get("targetId")}
    assigned_tids = {str(t.get("targetId") or "") for t in tabs if t.get("targetId")}

    for tab in tabs:
        if tab.get("targetId") and tab["targetId"] in page_by_id:
            continue
        if tab.get("targetId") and tab["targetId"] not in page_by_id:
            tab["targetId"] = None
        if tab.get("targetId") is None:
            tab_prefix = f"{prefix}{tab['id']}"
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
                local_app_prefix = f"http://127.0.0.1:{launcher_port}/apps/"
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

    now = time.time()
    kept: list[dict] = []
    new_tab_label = _friendly_tab_title("")
    for tab in tabs:
        tid = tab.get("targetId")
        if tid and tid in page_by_id:
            page = page_by_id[tid]
            purl = str(page.get("url") or tab.get("url") or "")
            ptitle = str(page.get("title") or "").strip()
            tab["url"] = purl
            tab["title"] = (
                new_tab_label
                if purl.startswith(prefix)
                else (ptitle or _friendly_tab_title(purl))
            )
            kept.append(tab)
        elif now - float(tab.get("createdAt") or 0) < 4.0:
            kept.append(tab)

    tabs[:] = kept
    if tabs:
        if not any(t["id"] == active_id for t in tabs):
            active_id = tabs[-1]["id"]
    else:
        active_id = None
    _FALLBACK_ACTIVE_ID = active_id
    set_launcher_attr("BROWSER_ACTIVE_TAB_ID", active_id)


def list_browser_tabs() -> dict:
    cdp_client = launcher_attr("CDP_CLIENT", None)
    active_id = launcher_attr("BROWSER_ACTIVE_TAB_ID", _FALLBACK_ACTIVE_ID)
    if cdp_client is None or cdp_client._closed:
        with _tabs_lock():
            return {"ok": True, "activeTabId": active_id, "tabs": []}
    try:
        targets = cdp_client.get_targets()
    except Exception as err:
        return {"ok": False, "error": str(err), "activeTabId": active_id, "tabs": []}
    live_pages = [t for t in targets if t.get("type") == "page"]
    with _tabs_lock():
        _reconcile_browser_tabs_locked(live_pages)
        tabs = _tabs_list()
        snapshot = [dict(t) for t in tabs]
        active_id = launcher_attr("BROWSER_ACTIVE_TAB_ID", _FALLBACK_ACTIVE_ID)

    for tab in snapshot:
        tab.setdefault("canGoBack", False)
        tab.setdefault("canGoForward", False)
        if tab["id"] == active_id and tab.get("targetId"):
            try:
                hist = cdp_client.call("Page.getNavigationHistory", {}, tab["targetId"])
                res = hist.get("result") or {}
                idx = int(res.get("currentIndex", 0))
                entries = res.get("entries") or []
                tab["canGoBack"] = idx > 0
                tab["canGoForward"] = idx >= 0 and idx < len(entries) - 1
            except Exception:
                pass
    return {"ok": True, "activeTabId": active_id, "tabs": snapshot}


def create_browser_tab(raw_url: str | None = None) -> dict:
    global _FALLBACK_ACTIVE_ID
    target_url = _normalize_browser_input_url(raw_url or "")
    reject_fn = launcher_attr("_reject_self_console_loopback", None)
    if target_url and reject_fn is not None:
        try:
            reject_fn(target_url)
        except ValueError as err:
            return {"ok": False, "error": str(err)}

    is_running_fn = launcher_attr("is_running", lambda _a: (False, None))
    chromium_running, _ = is_running_fn("chromium")
    profile_dir = str(launcher_attr("PROFILE_DIR", "/var/lib/hi0-browser-profile"))
    singleton_sock = os.path.join(profile_dir, "SingletonSocket")
    cdp_client = launcher_attr("CDP_CLIENT", None)

    if not chromium_running or cdp_client is None or cdp_client._closed or not os.path.exists(singleton_sock):
        cold_arg = None if target_url.startswith("file://") else (target_url or None)
        launch_fn = launcher_attr("launch_chromium", None)
        if launch_fn is None:
            return {"ok": False, "error": "Chromium launcher unavailable"}
        launch_res = launch_fn([cold_arg] if cold_arg else None)
        if not launch_res.get("ok"):
            return launch_res
        cdp_client = launcher_attr("CDP_CLIENT", None)
        if target_url.startswith("file://") and cdp_client is not None and not cdp_client._closed:
            deadline = time.time() + 3.0
            first_tid: str | None = None
            while time.time() < deadline:
                try:
                    for t in cdp_client.get_targets():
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
                    cdp_client.call("Page.navigate", {"url": target_url}, first_tid)
                except Exception:
                    pass
        state = list_browser_tabs()
        tab = state["tabs"][-1] if state.get("tabs") else None
        return {"ok": True, "tab": tab, "activeTabId": state.get("activeTabId"), "tabs": state.get("tabs", [])}

    before_ids: set[str] = set()
    try:
        before_ids = {
            str(t.get("targetId") or "")
            for t in cdp_client.get_targets()
            if t.get("type") == "page" and t.get("targetId")
        }
    except Exception:
        pass

    tab_id = _next_browser_tab_id()
    launch_url = _browser_tab_launch_url(tab_id, None if target_url.startswith("file://") else (target_url or None))
    direct_bin = str(launcher_attr("CHROMIUM_DIRECT_BIN", "/usr/lib/chromium/chromium"))
    chromium_bin = (
        direct_bin
        if os.path.isfile(direct_bin) and os.access(direct_bin, os.X_OK)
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
    with _tabs_lock():
        _tabs_list().append(tab_record)
        _FALLBACK_ACTIVE_ID = tab_id
        set_launcher_attr("BROWSER_ACTIVE_TAB_ID", tab_id)

    gui_env_fn = launcher_attr("_gui_env", lambda wd="wayland-0": os.environ.copy())
    wl_disp_fn = launcher_attr("_chromium_wayland_display", lambda: "wayland-0")
    subproc_mod = launcher_attr("subprocess", subprocess)
    try:
        subproc_mod.run(
            [chromium_bin, "--no-sandbox", f"--user-data-dir={profile_dir}", f"--app={launch_url}"],
            env=gui_env_fn(wl_disp_fn()),
            capture_output=True,
            text=True,
            timeout=6.0,
        )
    except Exception as err:
        return {"ok": False, "error": f"Failed to open browser tab: {err}"}

    deadline = time.time() + 2.5
    new_tid: str | None = None
    while time.time() < deadline:
        try:
            for t in cdp_client.get_targets():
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
        with _tabs_lock():
            for item in _tabs_list():
                if item["id"] == tab_id:
                    item["targetId"] = new_tid
                    break
        if target_url.startswith("file://"):
            try:
                cdp_client.call("Page.navigate", {"url": target_url}, new_tid)
            except Exception:
                pass
        _apply_chromium_color_scheme_to_target(new_tid)

    state = list_browser_tabs()
    tab = next((t for t in state.get("tabs", []) if t["id"] == tab_id), tab_record)
    return {"ok": True, "tab": tab, "activeTabId": state.get("activeTabId"), "tabs": state.get("tabs", [])}


def activate_browser_tab(tab_id: str) -> dict:
    global _FALLBACK_ACTIVE_ID
    target_id: str | None = None
    with _tabs_lock():
        for t in _tabs_list():
            if t["id"] == tab_id:
                _FALLBACK_ACTIVE_ID = tab_id
                set_launcher_attr("BROWSER_ACTIVE_TAB_ID", tab_id)
                target_id = t.get("targetId")
                break
    cdp_client = launcher_attr("CDP_CLIENT", None)
    if target_id and cdp_client is not None and not cdp_client._closed:
        try:
            cdp_client.call("Target.activateTarget", {"targetId": target_id})
        except Exception:
            pass
    return list_browser_tabs()


def close_all_browser_tabs() -> dict:
    global _FALLBACK_ACTIVE_ID
    with _tabs_lock():
        _tabs_list()[:] = []
        _FALLBACK_ACTIVE_ID = None
        set_launcher_attr("BROWSER_ACTIVE_TAB_ID", None)
    cdp_client = launcher_attr("CDP_CLIENT", None)
    if cdp_client is not None and not cdp_client._closed:
        try:
            cdp_client.call("Browser.close", {})
        except Exception:
            pass
    is_running_fn = launcher_attr("is_running", lambda _a: (False, None))
    deadline = time.time() + 0.35
    while time.time() < deadline:
        running, _ = is_running_fn("chromium")
        if not running:
            break
        time.sleep(0.05)
    running, _ = is_running_fn("chromium")
    if running:
        term_fn = launcher_attr("_terminate_stale_chromium", None)
        if term_fn is not None:
            term_fn()
    if cdp_client is not None:
        try:
            cdp_client.close()
        except Exception:
            pass
        set_launcher_attr("CDP_CLIENT", None)
    return {"ok": True, "activeTabId": None, "tabs": []}


def close_browser_tab(tab_id: str) -> dict:
    global _FALLBACK_ACTIVE_ID
    target_id: str | None = None
    remaining = 0
    cdp_client = launcher_attr("CDP_CLIENT", None)
    if cdp_client is not None and not cdp_client._closed:
        try:
            targets = cdp_client.get_targets()
            live_pages = [t for t in targets if t.get("type") == "page"]
            with _tabs_lock():
                _reconcile_browser_tabs_locked(live_pages)
        except Exception:
            pass
    with _tabs_lock():
        tabs = _tabs_list()
        active_id = launcher_attr("BROWSER_ACTIVE_TAB_ID", _FALLBACK_ACTIVE_ID)
        idx = next((i for i, t in enumerate(tabs) if t["id"] == tab_id), -1)
        if idx >= 0:
            target_id = tabs[idx].get("targetId")
            tabs.pop(idx)
            if active_id == tab_id:
                if tabs:
                    active_id = tabs[min(idx, len(tabs) - 1)]["id"]
                else:
                    active_id = None
                _FALLBACK_ACTIVE_ID = active_id
                set_launcher_attr("BROWSER_ACTIVE_TAB_ID", active_id)
        remaining = len(tabs)
    if remaining == 0:
        return close_all_browser_tabs()
    if target_id and cdp_client is not None and not cdp_client._closed:
        try:
            cdp_client.call("Target.closeTarget", {"targetId": target_id})
        except Exception:
            pass
    return list_browser_tabs()


def navigate_browser_tab(tab_id: str, raw_url: str) -> dict:
    url = _normalize_browser_input_url(raw_url)
    if not url:
        return {"ok": False, "error": "URL is empty"}
    reject_fn = launcher_attr("_reject_self_console_loopback", None)
    if reject_fn is not None:
        try:
            reject_fn(url)
        except ValueError as err:
            return {"ok": False, "error": str(err)}
    state = list_browser_tabs()
    tab = next((t for t in state.get("tabs", []) if t["id"] == tab_id), None)
    if not tab or not tab.get("targetId"):
        return {"ok": False, "error": f"Browser tab {tab_id} not found"}
    cdp_client = launcher_attr("CDP_CLIENT", None)
    if cdp_client is None or cdp_client._closed:
        return {"ok": False, "error": "Chromium CDP pipe unavailable"}
    try:
        cdp_client.call("Page.navigate", {"url": url}, tab["targetId"])
        with _tabs_lock():
            for item in _tabs_list():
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
    cdp_client = launcher_attr("CDP_CLIENT", None)
    if cdp_client is None or cdp_client._closed:
        return {"ok": False, "error": "Chromium CDP pipe unavailable"}
    tid = tab["targetId"]
    try:
        if action == "reload":
            cdp_client.call("Page.reload", {}, tid)
            return {"ok": True, "action": "reload"}
        hist = cdp_client.call("Page.getNavigationHistory", {}, tid)
        res = hist.get("result") or {}
        idx = int(res.get("currentIndex", 0))
        entries = res.get("entries") or []
        next_idx = idx - 1 if action == "back" else idx + 1
        if 0 <= next_idx < len(entries):
            entry_id = entries[next_idx]["id"]
            cdp_client.call("Page.navigateToHistoryEntry", {"entryId": entry_id}, tid)
            return {"ok": True, "action": action}
        return {"ok": True, "action": action, "noop": True}
    except Exception as err:
        return {"ok": False, "error": str(err)}
