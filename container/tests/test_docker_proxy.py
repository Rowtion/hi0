import base64
import json
import os
import queue
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest

CONTAINER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DOCKER_PROXY_PATH = os.path.join(CONTAINER_DIR, "hi0_docker_proxy.py")


class TestDockerProxyNonBlocking(unittest.TestCase):
    def test_stalled_connection_does_not_block_concurrent_connections_and_enforces_buffer_cap(self) -> None:
        # Use /tmp so AF_UNIX path stays well under macOS 104-byte sockaddr_un limit
        with tempfile.TemporaryDirectory(dir="/tmp", prefix="hi0-dp-") as tmp:
            sock_path = os.path.join(tmp, "docker.sock")
            env = {
                **os.environ,
                "PYTHONDONTWRITEBYTECODE": "1",
                "HI0_DOCKER_PROXY_SOCKET": sock_path,
                "HI0_DOCKER_SYMLINK": "0",
                "HI0_DOCKER_PROXY_MAX_WRITE_BUF": str(512 * 1024),  # 512 KiB cap for deterministic test
            }
            proc = subprocess.Popen(
                [sys.executable, "-B", DOCKER_PROXY_PATH],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                bufsize=1,
                env=env,
            )
            assert proc.stdin is not None and proc.stdout is not None
            frames_q: "queue.Queue[dict]" = queue.Queue()

            def read_stdout() -> None:
                assert proc.stdout is not None
                for raw in proc.stdout:
                    line = raw.strip()
                    if line:
                        frames_q.put(json.loads(line))

            t_out = threading.Thread(target=read_stdout, daemon=True)
            t_out.start()

            def wait_frame(predicate, timeout: float = 3.0) -> dict:
                deadline = time.monotonic() + timeout
                buffered: list[dict] = []
                while time.monotonic() < deadline:
                    rem = max(0.01, deadline - time.monotonic())
                    try:
                        item = frames_q.get(timeout=min(0.1, rem))
                    except queue.Empty:
                        continue
                    if predicate(item):
                        for b in buffered:
                            frames_q.put(b)
                        return item
                    buffered.append(item)
                for b in buffered:
                    frames_q.put(b)
                raise AssertionError(f"Timed out waiting for frame; buffered={buffered!r}")

            def send_host_frame(frame: dict) -> None:
                assert proc.stdin is not None
                proc.stdin.write(json.dumps(frame) + "\n")
                proc.stdin.flush()

            c1 = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            c2 = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            c3 = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            try:
                ready = wait_frame(lambda f: f.get("op") == "ready")
                self.assertEqual(ready["socketPath"], sock_path)

                # Connect c1 with tiny SO_RCVBUF and NEVER read yet (simulating paused `docker logs -f`)
                try:
                    c1.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
                except OSError:
                    pass
                c1.connect(sock_path)
                open1 = wait_frame(lambda f: f.get("op") == "open")
                cid1 = open1["id"]

                # Connect c2 (fast `docker _ping` client)
                c2.connect(sock_path)
                open2 = wait_frame(lambda f: f.get("op") == "open" and f.get("id") != cid1)
                cid2 = open2["id"]

                # Flood c1 with 320 KiB (exceeds kernel AF_UNIX socket buffer so blocking sendall would freeze!)
                chunk = b"A" * 32768
                chunk_b64 = base64.b64encode(chunk).decode("ascii")
                expected_c1 = chunk * 10  # 320 KiB (< 512 KiB cap)

                # Run host writes + c2 round-trip under a strict wall-clock deadline so a blocked proxy fails fast
                done_c2 = threading.Event()
                c2_reply_holder: list[bytes] = []

                def drive_host_and_c2() -> None:
                    for _ in range(10):
                        send_host_frame({"op": "data", "id": cid1, "b64": chunk_b64})
                    send_host_frame({"op": "eof", "id": cid1})

                    c2.sendall(b"GET /_ping HTTP/1.1\r\nHost: docker\r\n\r\n")
                    _ = wait_frame(lambda f: f.get("op") == "data" and f.get("id") == cid2, timeout=1.5)
                    resp_bytes = b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nOK"
                    send_host_frame({"op": "data", "id": cid2, "b64": base64.b64encode(resp_bytes).decode("ascii")})
                    send_host_frame({"op": "eof", "id": cid2})

                    c2.settimeout(1.5)
                    parts: list[bytes] = []
                    while True:
                        part = c2.recv(4096)
                        if not part:
                            break
                        parts.append(part)
                    c2_reply_holder.append(b"".join(parts))
                    done_c2.set()

                worker = threading.Thread(target=drive_host_and_c2, daemon=True)
                worker.start()
                self.assertTrue(
                    done_c2.wait(timeout=2.5),
                    "Head-of-line blocking detected: stalled c1 froze concurrent connection c2!",
                )
                self.assertEqual(c2_reply_holder[0], b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nOK")

                # Now drain c1 and verify all 320 KiB + delayed EOF arrive intact in exact order
                c1.settimeout(2.5)
                c1_received = bytearray()
                while True:
                    part = c1.recv(65536)
                    if not part:
                        break
                    c1_received.extend(part)
                self.assertEqual(bytes(c1_received), expected_c1)

                # Connect c3, stall it, and exceed the 512 KiB per-connection buffer cap -> proxy evicts c3 cleanly
                try:
                    c3.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
                except OSError:
                    pass
                c3.connect(sock_path)
                open3 = wait_frame(lambda f: f.get("op") == "open" and f.get("id") not in (cid1, cid2))
                cid3 = open3["id"]
                for _ in range(48):  # 1.5 MiB > socket buffer + 512 KiB user-space buffer
                    send_host_frame({"op": "data", "id": cid3, "b64": chunk_b64})
                closed3 = wait_frame(lambda f: f.get("op") == "close" and f.get("id") == cid3, timeout=2.5)
                self.assertEqual(closed3["id"], cid3)

                send_host_frame({"op": "shutdown"})
                proc.wait(timeout=3.0)
            finally:
                for s in (c1, c2, c3):
                    try:
                        s.close()
                    except OSError:
                        pass
                if proc.poll() is None:
                    proc.kill()
                    proc.wait(timeout=2.0)
                if proc.stdin:
                    proc.stdin.close()
                if proc.stdout:
                    proc.stdout.close()
                if proc.stderr:
                    proc.stderr.close()


if __name__ == "__main__":
    unittest.main()
