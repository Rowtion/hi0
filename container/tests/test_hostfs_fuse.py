import base64
import errno
import io
import json
import os
import signal
import socket
import stat
import struct
import sys
import threading
import unittest
from unittest import mock

CONTAINER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if CONTAINER_DIR not in sys.path:
    sys.path.insert(0, CONTAINER_DIR)

import hi0_hostfs_fuse as hostfs  # noqa: E402


class FakeRpc:
    def __init__(self, handler):
        self.handler = handler
        self.calls: list[tuple[str, dict]] = []

    def call(self, op: str, params: dict, timeout: float = 30.0) -> dict:
        self.calls.append((op, params))
        return self.handler(op, params)


class TestHostFsFuse(unittest.TestCase):
    def _send_and_read_reply(self, server: hostfs.Hi0HostFsServer, read_fd: int, opcode: int, unique: int, nodeid: int, body: bytes = b""):
        server._handle_request(opcode, unique, nodeid, body)
        raw = os.read(read_fd, 65536)
        self.assertGreaterEqual(len(raw), 16)
        length, err, out_unique = struct.unpack_from(hostfs.OUT_HEADER_FMT, raw, 0)
        self.assertEqual(length, len(raw))
        self.assertEqual(out_unique, unique)
        return err, raw[16:]

    def test_errno_and_packing_helpers(self) -> None:
        self.assertEqual(hostfs._errno_from_code("ENOENT"), errno.ENOENT)
        self.assertEqual(hostfs._errno_from_code("eacces"), errno.EACCES)
        self.assertEqual(hostfs._errno_from_code("EROFS"), errno.EROFS)
        self.assertEqual(hostfs._errno_from_code(errno.EINVAL), errno.EINVAL)
        self.assertEqual(hostfs._errno_from_code("UNKNOWN_CODE"), errno.EIO)
        self.assertEqual(hostfs._errno_from_code(None), errno.EIO)

        self.assertEqual(hostfs._dtype_from_mode(stat.S_IFDIR | 0o755), hostfs.DT_DIR)
        self.assertEqual(hostfs._dtype_from_mode(stat.S_IFLNK | 0o777), hostfs.DT_LNK)
        self.assertEqual(hostfs._dtype_from_mode(stat.S_IFREG | 0o644), hostfs.DT_REG)
        self.assertEqual(hostfs._dtype_from_mode(stat.S_IFIFO | 0o600), hostfs.DT_UNKNOWN)

        dirent = hostfs._pack_dirent(42, 1, hostfs.DT_REG, "hello.txt")
        self.assertEqual(len(dirent) % 8, 0)
        ino, off, namelen, dtype = struct.unpack_from(hostfs.DIRENT_FMT, dirent, 0)
        self.assertEqual((ino, off, namelen, dtype), (42, 1, 9, hostfs.DT_REG))
        self.assertEqual(dirent[24 : 24 + namelen], b"hello.txt")

    def test_host_rpc_client_correlation_timeout_and_eof_cleanup(self) -> None:
        in_r, in_w = os.pipe()
        out_r, out_w = os.pipe()
        stdin_file = os.fdopen(in_r, "rb", buffering=0)
        stdout_file = os.fdopen(out_w, "wb", buffering=0)

        class BufWrapper:
            def __init__(self, raw_f):
                self.buffer = raw_f

        def responder() -> None:
            buf = b""
            while True:
                chunk = os.read(out_r, 4096)
                if not chunk:
                    break
                buf += chunk
                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    if not line:
                        continue
                    req = json.loads(line.decode("utf-8"))
                    if req.get("op") == "slow":
                        continue
                    reply = {"id": req["id"], "ok": True, "echo": req["params"]}
                    os.write(in_w, (json.dumps(reply) + "\n").encode("utf-8"))

        t_resp = threading.Thread(target=responder, daemon=True)
        t_resp.start()
        try:
            with mock.patch.object(hostfs.sys, "stdin", BufWrapper(stdin_file)), \
                 mock.patch.object(hostfs.sys, "stdout", BufWrapper(stdout_file)), \
                 mock.patch.object(hostfs.os, "kill") as kill_mock:
                rpc = hostfs.HostRpcClient()
                rpc.start()

                res = rpc.call("getattr", {"ino": 7}, timeout=2.0)
                self.assertTrue(res["ok"])
                self.assertEqual(res["echo"], {"ino": 7})

                # Unanswered request times out cleanly with EIO instead of hanging
                timed_out = rpc.call("slow", {"ino": 99}, timeout=0.08)
                self.assertEqual(timed_out, {"ok": False, "errno": "EIO"})

                # Closing host stdin triggers clean EIO wakeup and SIGTERM to daemon pid
                os.close(in_w)
                in_w = -1
                rpc._reader_thread.join(timeout=2.0)
                after_close = rpc.call("getattr", {"ino": 1}, timeout=0.2)
                self.assertEqual(after_close, {"ok": False, "errno": "EIO"})
                kill_mock.assert_called_once_with(os.getpid(), signal.SIGTERM)
        finally:
            for fd in (in_w, out_r):
                if fd >= 0:
                    try:
                        os.close(fd)
                    except OSError:
                        pass
            for fobj in (stdin_file, stdout_file):
                try:
                    fobj.close()
                except OSError:
                    pass

    def test_fuse_server_opcodes_end_to_end(self) -> None:
        r_fd, w_fd = os.pipe()
        sample_attr = {
            "ino": 11,
            "size": 12,
            "mode": stat.S_IFREG | 0o644,
            "nlink": 1,
            "mtimeMs": 1700000000123,
        }

        def handle_rpc(op: str, params: dict) -> dict:
            if op == "lookup":
                if params["name"] == "missing.txt":
                    return {"ok": False, "errno": "ENOENT"}
                return {"ok": True, "attr": sample_attr, "generation": 2}
            if op == "getattr":
                return {"ok": True, "attr": sample_attr}
            if op == "setattr":
                updated = {**sample_attr, "size": params.get("size", sample_attr["size"])}
                return {"ok": True, "attr": updated}
            if op == "readdir":
                return {
                    "ok": True,
                    "entries": [
                        {"ino": 1, "mode": stat.S_IFDIR | 0o755, "name": "."},
                        {"ino": 1, "mode": stat.S_IFDIR | 0o755, "name": ".."},
                        {"ino": 11, "mode": stat.S_IFREG | 0o644, "name": "notes.md"},
                    ],
                }
            if op == "open":
                return {"ok": True, "fh": 77}
            if op == "create":
                return {"ok": True, "fh": 88, "attr": sample_attr, "generation": 1}
            if op == "read":
                return {"ok": True, "dataB64": base64.b64encode(b"hello hostfs").decode("ascii")}
            if op == "write":
                raw = base64.b64decode(params["dataB64"])
                return {"ok": True, "written": len(raw)}
            if op == "release":
                return {"ok": True}
            if op == "mkdir":
                return {"ok": True, "attr": {**sample_attr, "ino": 15, "mode": stat.S_IFDIR | 0o755}}
            if op in ("unlink", "rmdir", "rename"):
                return {"ok": True}
            if op == "readlink":
                return {"ok": True, "target": "sub/file.txt"}
            if op == "symlink":
                return {"ok": False, "errno": "EACCES"}
            return {"ok": False, "errno": "ENOSYS"}

        rpc = FakeRpc(handle_rpc)
        server = hostfs.Hi0HostFsServer(w_fd, rpc)  # type: ignore[arg-type]
        try:
            # 1. FUSE_INIT negotiates kernel v7 protocol
            init_in = struct.pack("<IIII", 7, 38, 262144, 0)
            err, init_out = self._send_and_read_reply(server, r_fd, hostfs.FUSE_INIT, 1, 1, init_in)
            self.assertEqual(err, 0)
            self.assertEqual(len(init_out), struct.calcsize(hostfs.INIT_OUT_FMT))
            major, minor, max_ra = struct.unpack_from("<III", init_out, 0)
            self.assertEqual((major, minor, max_ra), (7, hostfs.FUSE_KERNEL_MINOR_VERSION, 131072))

            # 2. FUSE_LOOKUP hit & miss
            err, entry_out = self._send_and_read_reply(server, r_fd, hostfs.FUSE_LOOKUP, 2, 1, b"notes.md\x00")
            self.assertEqual(err, 0)
            self.assertEqual(struct.unpack_from("<QQ", entry_out, 0), (11, 2))

            err, _ = self._send_and_read_reply(server, r_fd, hostfs.FUSE_LOOKUP, 3, 1, b"missing.txt\x00")
            self.assertEqual(err, -errno.ENOENT)

            # 3. FUSE_GETATTR & FUSE_SETATTR
            err, attr_out = self._send_and_read_reply(server, r_fd, hostfs.FUSE_GETATTR, 4, 11)
            self.assertEqual(err, 0)
            self.assertEqual(len(attr_out), 104)

            setattr_body = struct.pack(
                "<IIQQQQQQIIIIIIII",
                hostfs.FATTR_SIZE | hostfs.FATTR_MODE,
                0,
                0,
                64,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                stat.S_IFREG | 0o600,
                0,
                1000,
                2000,
                0,
            )
            err, setattr_out = self._send_and_read_reply(server, r_fd, hostfs.FUSE_SETATTR, 5, 11, setattr_body)
            self.assertEqual(err, 0)
            # Updated size=64 at offset 16 (after ATTR_OUT_FMT 16 bytes + ino 8 bytes = offset 24)
            self.assertEqual(struct.unpack_from("<Q", setattr_out, 24)[0], 64)

            # 4. FUSE_OPENDIR -> FUSE_READDIR (paginated) -> FUSE_RELEASEDIR
            err, opendir_out = self._send_and_read_reply(server, r_fd, hostfs.FUSE_OPENDIR, 6, 1)
            self.assertEqual(err, 0)
            dir_fh = struct.unpack_from("<Q", opendir_out, 0)[0]

            # Small buffer forces pagination after first 1-2 entries
            err, page1 = self._send_and_read_reply(
                server, r_fd, hostfs.FUSE_READDIR, 7, 1, struct.pack("<QQI", dir_fh, 0, 64)
            )
            self.assertEqual(err, 0)
            self.assertGreater(len(page1), 0)
            self.assertLessEqual(len(page1), 64)

            err, page_all = self._send_and_read_reply(
                server, r_fd, hostfs.FUSE_READDIR, 8, 1, struct.pack("<QQI", dir_fh, 0, 4096)
            )
            self.assertEqual(err, 0)
            self.assertIn(b"notes.md", page_all)

            err, _ = self._send_and_read_reply(
                server, r_fd, hostfs.FUSE_RELEASEDIR, 9, 1, struct.pack("<Q", dir_fh)
            )
            self.assertEqual(err, 0)

            # 5. FUSE_CREATE, FUSE_OPEN, FUSE_READ, FUSE_WRITE, FUSE_RELEASE
            create_body = struct.pack("<IIII", os.O_CREAT | os.O_WRONLY, 0o644, 0o022, 0) + b"new.txt\x00"
            err, create_out = self._send_and_read_reply(server, r_fd, hostfs.FUSE_CREATE, 10, 1, create_body)
            self.assertEqual(err, 0)
            self.assertEqual(len(create_out), 128 + 16)

            err, open_out = self._send_and_read_reply(server, r_fd, hostfs.FUSE_OPEN, 11, 11, struct.pack("<II", 0, 0))
            self.assertEqual(err, 0)
            self.assertEqual(struct.unpack_from("<Q", open_out, 0)[0], 77)

            err, read_data = self._send_and_read_reply(
                server, r_fd, hostfs.FUSE_READ, 12, 11, struct.pack("<QQI", 77, 0, 4096)
            )
            self.assertEqual(err, 0)
            self.assertEqual(read_data, b"hello hostfs")

            write_payload = b"updated bytes"
            write_hdr = struct.pack("<QQIIQII", 77, 0, len(write_payload), 0, 0, 0, 0)
            self.assertEqual(len(write_hdr), 40)
            err, write_out = self._send_and_read_reply(
                server, r_fd, hostfs.FUSE_WRITE, 13, 11, write_hdr + write_payload
            )
            self.assertEqual(err, 0)
            self.assertEqual(struct.unpack_from("<II", write_out, 0)[0], len(write_payload))

            err, _ = self._send_and_read_reply(server, r_fd, hostfs.FUSE_RELEASE, 14, 11, struct.pack("<Q", 77))
            self.assertEqual(err, 0)

            # 6. FUSE_RENAME2 flags!=0 rejected with ENOSYS; flags==0 succeeds
            rename2_bad = struct.pack("<QII", 1, 1, 0) + b"a.txt\x00b.txt\x00"
            err, _ = self._send_and_read_reply(server, r_fd, hostfs.FUSE_RENAME2, 15, 1, rename2_bad)
            self.assertEqual(err, -errno.ENOSYS)

            rename2_ok = struct.pack("<QII", 1, 0, 0) + b"a.txt\x00b.txt\x00"
            err, _ = self._send_and_read_reply(server, r_fd, hostfs.FUSE_RENAME2, 16, 1, rename2_ok)
            self.assertEqual(err, 0)

            # 7. FUSE_READLINK, FUSE_SYMLINK EACCES, XATTR ENOSYS, STATFS, DESTROY
            err, link_target = self._send_and_read_reply(server, r_fd, hostfs.FUSE_READLINK, 17, 11)
            self.assertEqual(err, 0)
            self.assertEqual(link_target, b"sub/file.txt")

            err, _ = self._send_and_read_reply(
                server, r_fd, hostfs.FUSE_SYMLINK, 18, 1, b"escape\x00../../etc/passwd\x00"
            )
            self.assertEqual(err, -errno.EACCES)

            err, _ = self._send_and_read_reply(server, r_fd, hostfs.FUSE_GETXATTR, 19, 11, b"\x00" * 8)
            self.assertEqual(err, -errno.ENOSYS)

            err, statfs_out = self._send_and_read_reply(server, r_fd, hostfs.FUSE_STATFS, 20, 1)
            self.assertEqual(err, 0)
            self.assertEqual(len(statfs_out), struct.calcsize(hostfs.STATFS_OUT_FMT))

            err, _ = self._send_and_read_reply(server, r_fd, hostfs.FUSE_DESTROY, 21, 1)
            self.assertEqual(err, 0)
            self.assertTrue(server._stop.is_set())
        finally:
            server.shutdown()
            os.close(r_fd)
            os.close(w_fd)


if __name__ == "__main__":
    unittest.main()
