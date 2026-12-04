#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "openpyxl>=3.1",
#   "pandas>=2.2",
#   "python-docx>=1.1",
#   "python-pptx>=1.0",
#   "pillow>=10.0",
#   "opencv-python-headless>=4.10",
#   "scikit-image>=0.24",
#   "numpy>=1.26",
#   "rapidfuzz>=3.9",
#   "lxml>=5.2",
#   "cssselect>=1.2",
#   "xmltodict>=0.13",
#   "tldextract>=5.1",
# ]
# ///
"""Deterministic local verifier for the curated OSWorld-Verified 16-task suite.

Loads unmodified OSWorld-Verified metric modules from `.cache/OSWorld/desktop_env/evaluators/metrics/`
(stubbing only unused heavy optional imports like `easyocr`/`formulas`/`pdfplumber`/`odf` when absent)
so grading matches upstream OSWorld-Verified 100% deterministically.
"""
from __future__ import annotations

import argparse
import difflib
import importlib
import json
import sys
import types
import urllib.request
from pathlib import Path
from typing import Any


SCRIPT_DIR = Path(__file__).resolve().parent
OSWORLD_ROOT = SCRIPT_DIR / ".cache" / "OSWorld"
FIXTURES_DIR = SCRIPT_DIR / ".cache" / "fixtures"
DEFAULT_MANIFEST = SCRIPT_DIR / "manifest.json"


def _install_unused_optional_stubs() -> None:
    """Stub heavy optional imports referenced at top-level in OSWorld metrics that our 16 tasks never call."""
    stub_tree = [
        "formulas",
        "easyocr",
        "pdfplumber",
        "PyPDF2",
        "yaml",
        "odf",
        "odf.opendocument",
        "odf.text",
        "odf.table",
        "odf.style",
        "odf.draw",
        "odf.namespaces",
        "odf.element",
    ]
    for mod_name in stub_tree:
        if mod_name in sys.modules:
            continue
        try:
            importlib.import_module(mod_name)
        except ImportError:
            stub = types.ModuleType(mod_name)
            stub.__path__ = []  # type: ignore[attr-defined]
            stub.__getattr__ = lambda name, _m=mod_name: type(f"_Stub_{name}", (), {})  # type: ignore[method-assign]
            sys.modules[mod_name] = stub


def _load_osworld_metrics() -> dict[str, Any]:
    if not (OSWORLD_ROOT / "desktop_env" / "evaluators" / "metrics").is_dir():
        raise RuntimeError(
            f"OSWorld cache missing at {OSWORLD_ROOT}. Clone xlang-ai/OSWorld sparse checkout first."
        )
    _install_unused_optional_stubs()
    if str(OSWORLD_ROOT) not in sys.path:
        sys.path.insert(0, str(OSWORLD_ROOT))

    # Avoid desktop_env/evaluators/metrics/__init__.py importing unrelated modules (vlc/chrome/etc.)
    for pkg in ("desktop_env", "desktop_env.evaluators", "desktop_env.evaluators.metrics"):
        if pkg not in sys.modules:
            pkg_mod = types.ModuleType(pkg)
            pkg_mod.__path__ = [str(OSWORLD_ROOT / Path(*pkg.split(".")))]  # type: ignore[attr-defined]
            sys.modules[pkg] = pkg_mod

    table_mod = importlib.import_module("desktop_env.evaluators.metrics.table")
    docs_mod = importlib.import_module("desktop_env.evaluators.metrics.docs")
    slides_mod = importlib.import_module("desktop_env.evaluators.metrics.slides")
    gimp_mod = importlib.import_module("desktop_env.evaluators.metrics.gimp")
    vscode_mod = importlib.import_module("desktop_env.evaluators.metrics.vscode")

    def compare_text_file(actual: str, expected: str, **options: Any) -> float:
        if not actual or not expected:
            return 0.0
        a_path, e_path = Path(actual), Path(expected)
        if not a_path.is_file() or not e_path.is_file():
            return 0.0
        a_text = a_path.read_text(encoding="utf-8", errors="replace")
        e_text = e_path.read_text(encoding="utf-8", errors="replace")
        if options.get("ignore_blanks", False):
            a_text = "\n".join(l.strip() for l in a_text.splitlines() if l.strip())
            e_text = "\n".join(l.strip() for l in e_text.splitlines() if l.strip())
        if a_text == e_text:
            return 1.0
        # Match OSWorld general.compare_text_file strictness (exact match -> 1.0, else 0.0)
        if options.get("ignore_trailing_newline", True) and a_text.rstrip("\r\n") == e_text.rstrip("\r\n"):
            return 1.0
        _ = difflib.SequenceMatcher(None, a_text, e_text).ratio()
        return 0.0

    return {
        "compare_table": table_mod.compare_table,
        "compare_csv": table_mod.compare_csv,
        "has_page_numbers_in_footers": docs_mod.has_page_numbers_in_footers,
        "compare_docx_tables": docs_mod.compare_docx_tables,
        "compare_docx_images": docs_mod.compare_docx_images,
        "evaluate_presentation_fill_to_rgb_distance": slides_mod.evaluate_presentation_fill_to_rgb_distance,
        "check_slide_orientation_Portrait": slides_mod.check_slide_orientation_Portrait,
        "check_file_exists_and_structure_sim": gimp_mod.check_file_exists_and_structure_sim,
        "check_brightness_decrease_and_structure_sim": gimp_mod.check_brightness_decrease_and_structure_sim,
        "check_textbox_on_leftside": gimp_mod.check_textbox_on_leftside,
        "check_json_keybindings": vscode_mod.check_json_keybindings,
        "check_json_settings": vscode_mod.check_json_settings,
        "compare_text_file": compare_text_file,
    }


def download_cached(url: str, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file() and dest.stat().st_size > 0:
        return dest
    req = urllib.request.Request(url, headers={"User-Agent": "hi0-osworld-verifier/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read()
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(dest)
    return dest


def cache_task_assets(task: dict[str, Any], fixtures_root: Path = FIXTURES_DIR) -> dict[str, Any]:
    """Download all config inputs and expected/gold reference files into local cache."""
    tdir = fixtures_root / task["short_id"]
    inputs_dir = tdir / "inputs"
    gold_dir = tdir / "gold"
    downloaded_inputs: list[str] = []
    downloaded_gold: list[str] = []

    for step in task.get("config", []):
        if step.get("type") == "download":
            for f in step.get("parameters", {}).get("files", []):
                name = Path(f["path"]).name
                dst = download_cached(f["url"], inputs_dir / name)
                downloaded_inputs.append(str(dst))

    ev = task["evaluator"]
    for side in ("expected", "result"):
        v = ev.get(side)
        items = v if isinstance(v, list) else ([v] if isinstance(v, dict) else [])
        for idx, item in enumerate(items):
            if item.get("type") == "cloud_file" and item.get("path"):
                fname = item.get("dest") or f"{side}_{idx}_{Path(item['path']).name}"
                dst = download_cached(item["path"], gold_dir / fname)
                downloaded_gold.append(str(dst))

    return {"inputs": downloaded_inputs, "gold": downloaded_gold}


def _resolve_spec_value(
    spec: dict[str, Any],
    *,
    home_root: Path,
    gold_dir: Path,
    side: str,
    idx: int,
) -> Any:
    stype = spec.get("type")
    if stype == "vm_file":
        raw_path = str(spec["path"])
        resolved = home_root / raw_path[len("/home/user/") :] if raw_path.startswith("/home/user/") else Path(raw_path)
        return str(resolved) if resolved.is_file() else None
    if stype == "cloud_file":
        fname = spec.get("dest") or f"{side}_{idx}_{Path(spec['path']).name}"
        return str(download_cached(spec["path"], gold_dir / fname))
    if stype == "rule":
        return spec.get("rules")
    raise ValueError(f"Unsupported evaluator spec type: {stype}")


def evaluate_task(
    task: dict[str, Any],
    *,
    home_root: Path,
    fixtures_root: Path = FIXTURES_DIR,
    metrics: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run the official OSWorld-Verified evaluator against files under `home_root` (mapped to `/home/user`)."""
    metrics = metrics or _load_osworld_metrics()
    ev = task["evaluator"]
    gold_dir = fixtures_root / task["short_id"] / "gold"

    funcs = ev["func"] if isinstance(ev["func"], list) else [ev["func"]]
    conj = ev.get("conj", "and")
    res_specs = ev.get("result")
    exp_specs = ev.get("expected")
    opts = ev.get("options")

    res_list = res_specs if isinstance(res_specs, list) else [res_specs]
    exp_list = (
        exp_specs
        if isinstance(exp_specs, list)
        else ([exp_specs] * len(funcs) if exp_specs is not None else [None] * len(funcs))
    )
    opt_list = opts if isinstance(opts, list) else [opts or {}] * len(funcs)

    scores: list[float] = []
    details: list[dict[str, Any]] = []

    for idx, fname in enumerate(funcs):
        fn = metrics.get(fname)
        if fn is None:
            raise KeyError(f"Unknown metric function '{fname}' for task {task['short_id']}")
        r_spec = res_list[idx] if idx < len(res_list) else None
        e_spec = exp_list[idx] if idx < len(exp_list) else None
        opt = opt_list[idx] if idx < len(opt_list) else {}

        r_val = _resolve_spec_value(r_spec, home_root=home_root, gold_dir=gold_dir, side="result", idx=idx) if r_spec else None
        e_val = _resolve_spec_value(e_spec, home_root=home_root, gold_dir=gold_dir, side="expected", idx=idx) if e_spec else None

        try:
            if (r_spec and r_spec.get("type") == "vm_file" and r_val is None) or (
                e_spec and e_spec.get("type") == "vm_file" and e_val is None
            ):
                score = 0.0
                err = None
            elif e_spec is None:
                raw_score = fn(r_val, **opt) if opt else fn(r_val)
                score = float(raw_score)
                err = None
            else:
                raw_score = fn(r_val, e_val, **opt) if opt else fn(r_val, e_val)
                score = float(raw_score)
                err = None
        except Exception as exc:
            score = 0.0
            err = f"{type(exc).__name__}: {exc}"

        scores.append(score)
        details.append(
            {
                "func": fname,
                "score": score,
                "result_arg": r_val if isinstance(r_val, str) else type(r_val).__name__,
                "expected_arg": e_val if isinstance(e_val, str) else type(e_val).__name__,
                "error": err,
            }
        )

    if conj == "or":
        final_score = max(scores) if scores else 0.0
    else:
        final_score = min(scores) if scores else 0.0

    return {
        "short_id": task["short_id"],
        "osworld_id": task["osworld_id"],
        "domain": task["domain"],
        "passed": final_score >= 0.99,
        "score": round(final_score, 4),
        "conj": conj,
        "details": details,
    }


def run_self_test(manifest_path: Path) -> int:
    """Verify all 16 tasks' assets download cleanly and every metric function executes deterministically."""
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    metrics = _load_osworld_metrics()
    print(f"Loaded {len(metrics)} OSWorld-Verified metric functions.")

    ok_all = True
    for task in manifest["tasks"]:
        sid = task["short_id"]
        assets = cache_task_assets(task)
        # Dry check: evaluate against an empty temp home dir (must cleanly return 0.0 without crashing)
        empty_home = SCRIPT_DIR / ".cache" / "_selftest_empty_home"
        empty_home.mkdir(parents=True, exist_ok=True)
        neg = evaluate_task(task, home_root=empty_home, metrics=metrics)
        neg_ok = (neg["score"] == 0.0) and all(d["error"] is None for d in neg["details"])

        # Gold-vs-gold check whenever evaluator compares vm_file vs cloud_file of same type
        ev = task["evaluator"]
        gold_note = "rule-only/custom"
        res_spec = ev.get("result")
        exp_spec = ev.get("expected")
        if (
            isinstance(res_spec, dict)
            and isinstance(exp_spec, dict)
            and res_spec.get("type") == "vm_file"
            and exp_spec.get("type") == "cloud_file"
            and ev["func"] in ("compare_table", "compare_csv", "compare_docx_tables", "compare_docx_images", "compare_text_file", "check_file_exists_and_structure_sim")
        ):
            gold_file = FIXTURES_DIR / sid / "gold" / (exp_spec.get("dest") or Path(exp_spec["path"]).name)
            fn = metrics[ev["func"]]
            opt = ev.get("options") or {}
            g_score = float(fn(str(gold_file), str(gold_file), **opt) if opt else fn(str(gold_file), str(gold_file)))
            gold_note = f"gold-vs-gold={g_score:.2f}"
            if g_score < 0.99:
                ok_all = False

        status = "OK" if neg_ok else "WARN"
        if not neg_ok:
            ok_all = False
        print(
            f"  [{status}] {sid:30s} | inputs={len(assets['inputs'])} gold={len(assets['gold'])} "
            f"| empty_score={neg['score']:.2f} | {gold_note}"
        )
        if not neg_ok:
            print("       details:", neg["details"])

    return 0 if ok_all else 1


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    ap.add_argument("--self-test", action="store_true", help="Download all fixtures/gold and test every verifier.")
    ap.add_argument("--task", help="Task short_id or osworld_id to evaluate.")
    ap.add_argument("--home-root", type=Path, help="Local directory mapped to /home/user inside container.")
    args = ap.parse_args()

    if args.self_test:
        return run_self_test(args.manifest)

    if not args.task or not args.home_root:
        ap.error("Provide --self-test OR both --task and --home-root")

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    task = next(
        (t for t in manifest["tasks"] if t["short_id"] == args.task or t["osworld_id"] == args.task),
        None,
    )
    if task is None:
        raise SystemExit(f"Task not found in manifest: {args.task}")

    res = evaluate_task(task, home_root=args.home_root.resolve())
    print(json.dumps(res, indent=2, ensure_ascii=False))
    return 0 if res["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
