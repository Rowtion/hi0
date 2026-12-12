"""AT-SPI2 semantic tree observer & pre-action actionability gate for native Wayland apps."""

from __future__ import annotations

from collections import deque
import math
import re
import threading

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
    s = re.sub(r"(?:[-_\s]+v?\d+(?:\.\d+)+|[-_\s]+v?\d{1,2})$", "", s)
    for flavor in ("-esr", "-ce", "-gtk", "-qt", "-wayland"):
        if s.endswith(flavor) and len(s) > len(flavor) + 1:
            s = s[: -len(flavor)]
    return s


def _normalize_atspi_token(raw: str) -> str:
    clean = (raw or "").strip().lower()
    if clean.endswith(".desktop"):
        clean = clean[:-8]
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

            def _has_mapped_bounds(rect: dict | None) -> bool:
                return bool(
                    rect
                    and rect.get("width", 0) > 0
                    and rect.get("height", 0) > 0
                    and rect.get("x", -1_000_000_000) > -1_000_000
                    and rect.get("y", -1_000_000_000) > -1_000_000
                )

            def _is_closed_menu_container(role_str: str, st_set: set[str], acc_obj) -> bool:
                if role_str not in ("menu", "popup menu"):
                    return False
                if "expanded" in st_set or "selected" in st_set:
                    return False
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
                return (score, wi_idx if (is_showing and has_area) else -wi_idx)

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
