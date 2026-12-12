import http.server
import importlib.machinery
import importlib.util
import json
import os
import subprocess
import sys
import threading
import unittest

CONTAINER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CRED_HELPER_PATH = os.path.join(CONTAINER_DIR, "git-credential-hi0")


def _load_git_credential_module():
    loader = importlib.machinery.SourceFileLoader("git_credential_hi0", CRED_HELPER_PATH)
    spec = importlib.util.spec_from_loader("git_credential_hi0", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


class TestGitCredentialHi0(unittest.TestCase):
    def _run_helper(self, args: list[str], stdin_text: str, launcher_url: str, extra_env: dict[str, str] | None = None):
        env = {
            **os.environ,
            "PYTHONDONTWRITEBYTECODE": "1",
            "HI0_LAUNCHER_URL": launcher_url,
        }
        if extra_env:
            env.update(extra_env)
        return subprocess.run(
            [sys.executable, "-B", CRED_HELPER_PATH, *args],
            input=stdin_text,
            capture_output=True,
            text=True,
            env=env,
            timeout=10,
        )

    def test_ignores_non_get_and_non_https_without_network_calls(self) -> None:
        calls: list[dict] = []

        class StubHandler(http.server.BaseHTTPRequestHandler):
            def log_message(self, format: str, *args) -> None:
                return

            def do_POST(self) -> None:
                length = int(self.headers.get("Content-Length", "0") or "0")
                calls.append(json.loads(self.rfile.read(length).decode("utf-8")))
                raw = json.dumps({"ok": True, "found": True, "username": "u", "password": "p"}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), StubHandler)
        url = f"http://127.0.0.1:{srv.server_address[1]}"
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            for action in ("store", "erase", ""):
                res = self._run_helper([action] if action else [], "protocol=https\nhost=github.com\n\n", url)
                self.assertEqual(res.returncode, 0)
                self.assertEqual(res.stdout, "")

            for bad_stdin in (
                "protocol=http\nhost=github.com\n\n",
                "protocol=ssh\nhost=github.com\n\n",
                "protocol=https\n\n",
            ):
                res = self._run_helper(["get"], bad_stdin, url)
                self.assertEqual(res.returncode, 0)
                self.assertEqual(res.stdout, "")

            self.assertEqual(calls, [])
        finally:
            srv.shutdown()
            srv.server_close()

    def test_valid_https_credential_and_crlf_injection_rejection(self) -> None:
        next_reply: dict = {"ok": True, "found": True, "username": "x-access-token", "password": "ghs_valid_token_123"}
        seen_headers: list[str] = []

        class StubHandler(http.server.BaseHTTPRequestHandler):
            def log_message(self, format: str, *args) -> None:
                return

            def do_POST(self) -> None:
                _ = self.rfile.read(int(self.headers.get("Content-Length", "0") or "0"))
                seen_headers.append(self.headers.get("X-Hi0-Launcher-Token", ""))
                raw = json.dumps(next_reply).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), StubHandler)
        url = f"http://127.0.0.1:{srv.server_address[1]}"
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            ok_res = self._run_helper(
                ["get"],
                "protocol=https\nhost=github.com\n\n",
                url,
                extra_env={"HI0_LAUNCHER_TOKEN": "tok-abc"},
            )
            self.assertEqual(ok_res.returncode, 0)
            self.assertEqual(ok_res.stdout, "username=x-access-token\npassword=ghs_valid_token_123\n")
            self.assertEqual(seen_headers[-1], "tok-abc")

            # CRLF / newline / NUL injection in username or password MUST be rejected completely
            for malicious in (
                {"ok": True, "found": True, "username": "alice\npassword=injected", "password": "secret"},
                {"ok": True, "found": True, "username": "alice\rquit=1", "password": "secret"},
                {"ok": True, "found": True, "username": "alice", "password": "secret\nprotocol=http\nhost=evil.example"},
                {"ok": True, "found": True, "username": "alice", "password": "secret\r\nquit=1"},
                {"ok": True, "found": True, "username": "alice\x00bob", "password": "secret"},
            ):
                next_reply = malicious
                bad_res = self._run_helper(["get"], "protocol=https\nhost=github.com\n\n", url)
                self.assertEqual(bad_res.returncode, 0)
                self.assertEqual(bad_res.stdout, "", f"Failed to reject injected payload: {malicious!r}")
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
