/**
 * Minimal, unopinionated `hi0.studio` runtime helpers injected into the Hi0 Code Mode
 * Python SDK (`hi0.py`).
 *
 * Gives ANY external Agent clean process lifecycle & port health verification to serve
 * its OWN custom Deliverable Studio web UI + real container software backend (Blender,
 * FFmpeg, GIMP, Inkscape, LibreOffice, Python, DuckDB, Node, etc.), mounted beside the
 * chat via `hi0_present(title=..., app={"port": port, "path": "/"}, imagePath=..., files=[...])`.
 */

export const HI0_PYTHON_STUDIO_SDK_SOURCE = String.raw`
import re as _hi0_re
import subprocess as _hi0_subprocess
import urllib.error as _hi0_urllib_err
import urllib.request as _hi0_urllib_req


class _StudioNamespace:
    def serve_http(
        self,
        name,
        port,
        script_code,
        executable=None,
        args=None,
        env=None,
        health_path="/health",
        health_timeout=45.0,
    ):
        """Write, detach, and health-verify ANY custom Deliverable Studio HTTP server inside the container."""
        safe = _hi0_re.sub(r"[^a-zA-Z0-9_-]", "-", str(name or "studio")).strip("-")[:40] or "studio"
        port_i = int(port)
        studio_dir = os.path.join("/workspace/.hi0-studios", safe)
        os.makedirs(studio_dir, exist_ok=True)
        script_path = os.path.join(studio_dir, "server.py")
        log_path = f"/tmp/hi0-studio-{safe}.log"
        with open(script_path, "w", encoding="utf-8") as f:
            f.write(script_code)

        _hi0_subprocess.run(["pkill", "-f", script_path], check=False)
        time.sleep(0.2)

        # Enforce container-side LRU cap (max 3 concurrent studio backends)
        reg_path = "/tmp/hi0-studios-registry.json"
        reg = {}
        try:
            if os.path.exists(reg_path):
                with open(reg_path, "r", encoding="utf-8") as rf:
                    reg = json.load(rf) or {}
        except Exception:
            reg = {}
        reg = {k: v for k, v in reg.items() if isinstance(v, dict) and v.get("scriptPath") != script_path}
        while len(reg) >= 3:
            oldest_k = min(reg.keys(), key=lambda k: float(reg[k].get("ts") or 0))
            victim = reg.pop(oldest_k, None) or {}
            v_sp = victim.get("scriptPath")
            if v_sp:
                _hi0_subprocess.run(["pkill", "-f", str(v_sp)], check=False)

        cmd = [executable or "python3"] + list(args or []) + [script_path]
        run_env = os.environ.copy()
        kit_dir = "/workspace/.hi0/studio-kit"
        if os.path.isdir(kit_dir):
            prev_pp = run_env.get("PYTHONPATH", "")
            run_env["PYTHONPATH"] = f"{kit_dir}:{prev_pp}" if prev_pp else kit_dir
        if env:
            run_env.update({str(k): str(v) for k, v in env.items()})
        with open(log_path, "wb") as logf:
            proc = _hi0_subprocess.Popen(
                cmd,
                stdin=_hi0_subprocess.DEVNULL,
                stdout=logf,
                stderr=logf,
                env=run_env,
                start_new_session=True,
            )

        reg[safe] = {"port": port_i, "scriptPath": script_path, "pid": proc.pid, "ts": time.time()}
        try:
            with open(reg_path, "w", encoding="utf-8") as wf:
                json.dump(reg, wf)
        except Exception:
            pass

        probe_paths = [health_path or "/health"]
        if probe_paths[0] != "/":
            probe_paths.append("/")

        deadline = time.time() + float(health_timeout)
        health = None
        ready = False
        while time.time() < deadline:
            if proc.poll() is not None:
                break
            for pp in probe_paths:
                try:
                    with _hi0_urllib_req.urlopen(f"http://127.0.0.1:{port_i}{pp}", timeout=1.0) as r:
                        raw = r.read(65536).decode("utf-8", errors="replace")
                        if 200 <= r.status < 400:
                            ready = True
                            try:
                                health = json.loads(raw)
                            except Exception:
                                health = {"ok": True, "status": r.status, "path": pp}
                            break
                except _hi0_urllib_err.HTTPError as e:
                    if e.code == 404 and pp != "/":
                        continue
                except Exception:
                    break
            if ready:
                break
            time.sleep(0.2)

        if not ready:
            tail = ""
            try:
                with open(log_path, "r", encoding="utf-8", errors="replace") as lf:
                    tail = lf.read()[-2400:]
            except Exception:
                pass
            raise RuntimeError(f"Studio '{safe}' failed to become healthy on port {port_i}:\n{tail}")

        return {
            "ok": True,
            "name": safe,
            "port": port_i,
            "health": health,
            "scriptPath": script_path,
            "logPath": log_path,
        }

    def serve_dir(self, name, port, root_dir, health_timeout=15.0):
        """Serve any static directory (HTML/CSS/JS/WebGL/SVG/media) as a live Deliverable Studio."""
        abs_root = os.path.abspath(root_dir)
        if not os.path.isdir(abs_root):
            raise RuntimeError(f"Studio directory not found: {abs_root}")
        code = (
            "import functools, http.server, os\n"
            f"ROOT = {json.dumps(abs_root)}\n"
            f"PORT = {int(port)}\n"
            "handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)\n"
            "http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler).serve_forever()\n"
        )
        return self.serve_http(name, port, code, health_path="/", health_timeout=health_timeout)


studio = _StudioNamespace()
`;
