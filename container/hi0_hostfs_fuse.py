#!/usr/bin/env python3
"""Hi0 Scoped HostFS FUSE daemon (`hi0_hostfs_fuse.py`).

Runs inside the Hi0 Linux guest container (spawned by Hub over `container exec -i`).
Mounts a dynamic, zero-restart FUSE filesystem at `/host` (configurable via
`HI0_HOSTFS_MOUNT`) and forwards every POSIX filesystem request to the host-side
`HostFsRelayManager` over stdin/stdout NDJSON.

Security model:
- The guest daemon has ZERO direct visibility into the host filesystem.
- The host Hub strictly enforces that only the connecting external Agent Harness's
  declared workspace roots (intersected with `!isSensitiveHostRoot`) are exposed.
- Roots appear and disappear instantaneously in 0ms without restarting the VM.
"""

from __future__ import annotations

import array
import base64
from concurrent.futures import ThreadPoolExecutor
import errno
import json
import os
import signal
import socket
import stat as statmod
import struct
import subprocess
import sys
import threading
from typing import Any

# Linux <linux/fuse.h> protocol v7 constants
FUSE_KERNEL_VERSION = 7
FUSE_KERNEL_MINOR_VERSION = 23

FUSE_LOOKUP = 1
FUSE_FORGET = 2
FUSE_GETATTR = 3
FUSE_SETATTR = 4
FUSE_READLINK = 5
FUSE_SYMLINK = 6
FUSE_MKDIR = 9
FUSE_UNLINK = 10
FUSE_RMDIR = 11
FUSE_RENAME = 12
FUSE_OPEN = 14
FUSE_READ = 15
FUSE_WRITE = 16
FUSE_STATFS = 17
FUSE_RELEASE = 18
FUSE_FSYNC = 20
FUSE_SETXATTR = 21
FUSE_GETXATTR = 22
FUSE_LISTXATTR = 23
FUSE_REMOVEXATTR = 24
FUSE_FLUSH = 25
FUSE_INIT = 26
FUSE_OPENDIR = 27
FUSE_READDIR = 28
FUSE_RELEASEDIR = 29
FUSE_FSYNCDIR = 30
FUSE_ACCESS = 34
FUSE_CREATE = 35
FUSE_DESTROY = 38
FUSE_BATCH_FORGET = 42
FUSE_RENAME2 = 45

FUSE_ASYNC_READ = 1 << 0
FUSE_ATOMIC_O_TRUNC = 1 << 3
FUSE_BIG_WRITES = 1 << 5

FATTR_MODE = 1 << 0
FATTR_UID = 1 << 1
FATTR_GID = 1 << 2
FATTR_SIZE = 1 << 3
FATTR_ATIME = 1 << 4
FATTR_MTIME = 1 << 5
FATTR_FH = 1 << 6
FATTR_ATIME_NOW = 1 << 7
FATTR_MTIME_NOW = 1 << 8

DT_UNKNOWN = 0
DT_DIR = 4
DT_REG = 8
DT_LNK = 10

IN_HEADER_FMT = "<IIQQIIII"
IN_HEADER_SIZE = struct.calcsize(IN_HEADER_FMT)  # 40
OUT_HEADER_FMT = "<IiQ"
ATTR_FMT = "<QQQQQQIIIIIIIIII"  # 88 bytes
ATTR_OUT_FMT = "<QII"  # + 88 = 104 bytes
ENTRY_OUT_FMT = "<QQQQII"  # + 88 = 128 bytes
INIT_OUT_FMT = "<IIIIHHIIHHIIIIIIII"  # 64 bytes
OPEN_OUT_FMT = "<QII"  # 16 bytes
WRITE_OUT_FMT = "<II"  # 8 bytes
STATFS_OUT_FMT = "<QQQQQIIIIIIIIII"  # 80 bytes
DIRENT_FMT = "<QQII"  # 24 bytes

MAX_WRITE_BYTES = 131072
DEFAULT_UID = int(os.environ.get("HI0_HOSTFS_UID", "1000"))
DEFAULT_GID = int(os.environ.get("HI0_HOSTFS_GID", "2000"))

ERRNO_MAP: dict[str, int] = {
    "ENOENT": errno.ENOENT,
    "EACCES": errno.EACCES,
    "EPERM": errno.EPERM,
    "EEXIST": errno.EEXIST,
    "ENOTDIR": errno.ENOTDIR,
    "EISDIR": errno.EISDIR,
    "ENOTEMPTY": errno.ENOTEMPTY,
    "EINVAL": errno.EINVAL,
    "EBADF": errno.EBADF,
    "EROFS": errno.EROFS,
    "EXDEV": errno.EXDEV,
    "ENOSPC": errno.ENOSPC,
    "ENAMETOOLONG": errno.ENAMETOOLONG,
    "ELOOP": errno.ELOOP,
    "EIO": errno.EIO,
    "ENOSYS": errno.ENOSYS,
    "ENODATA": getattr(errno, "ENODATA", errno.ENOENT),
}


def _errno_from_code(code: Any) -> int:
    if isinstance(code, int) and code > 0:
        return code
    if isinstance(code, str):
        return ERRNO_MAP.get(code.upper(), errno.EIO)
    return errno.EIO


def _pack_attr(attr: dict[str, Any]) -> bytes:
    ino = int(attr.get("ino", 1))
    size = int(attr.get("size", 0))
    blocks = int(attr.get("blocks", (size + 511) // 512))
    atime_ms = int(attr.get("atimeMs", 0))
    mtime_ms = int(attr.get("mtimeMs", 0))
    ctime_ms = int(attr.get("ctimeMs", mtime_ms))
    atime_s, atime_ns = divmod(max(0, atime_ms), 1000)
    mtime_s, mtime_ns = divmod(max(0, mtime_ms), 1000)
    ctime_s, ctime_ns = divmod(max(0, ctime_ms), 1000)
    mode = int(attr.get("mode", statmod.S_IFREG | 0o664))
    nlink = int(attr.get("nlink", 1))
    uid = int(attr.get("uid", DEFAULT_UID))
    gid = int(attr.get("gid", DEFAULT_GID))
    rdev = int(attr.get("rdev", 0))
    blksize = int(attr.get("blksize", 4096))
    return struct.pack(
        ATTR_FMT,
        ino,
        size,
        blocks,
        atime_s,
        mtime_s,
        ctime_s,
        atime_ns * 1_000_000,
        mtime_ns * 1_000_000,
        ctime_ns * 1_000_000,
        mode,
        nlink,
        uid,
        gid,
        rdev,
        blksize,
        0,
    )


def _pack_attr_out(attr: dict[str, Any]) -> bytes:
    # attr_valid = 0 ensures immediate visibility of host-side changes & revoked roots
    return struct.pack(ATTR_OUT_FMT, 0, 0, 0) + _pack_attr(attr)


def _pack_entry_out(attr: dict[str, Any], generation: int = 1) -> bytes:
    ino = int(attr.get("ino", 1))
    # entry_valid = 0, attr_valid = 0 prevents stale negative/positive dentry caching
    return struct.pack(ENTRY_OUT_FMT, ino, generation, 0, 0, 0, 0) + _pack_attr(attr)


def _pack_dirent(ino: int, off: int, dtype: int, name: str) -> bytes:
    name_b = name.encode("utf-8", errors="surrogateescape")
    raw = struct.pack(DIRENT_FMT, ino, off, len(name_b), dtype) + name_b
    pad = (8 - (len(raw) % 8)) % 8
    return raw + (b"\x00" * pad)


def _dtype_from_mode(mode: int) -> int:
    if statmod.S_ISDIR(mode):
        return DT_DIR
    if statmod.S_ISLNK(mode):
        return DT_LNK
    if statmod.S_ISREG(mode):
        return DT_REG
    return DT_UNKNOWN


class HostRpcClient:
    """Thread-safe NDJSON RPC bridge over stdin/stdout to Hub HostFsRelayManager."""

    def __init__(self) -> None:
        self._write_lock = threading.Lock()
        self._pending_lock = threading.Lock()
        self._pending: dict[int, tuple[threading.Event, list[dict[str, Any]]]] = {}
        self._next_id = 1
        self._closed = False
        self._reader_thread = threading.Thread(target=self._read_loop, daemon=True)

    def start(self) -> None:
        self._reader_thread.start()

    def send_event(self, payload: dict[str, Any]) -> None:
        line = (json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8")
        with self._write_lock:
            sys.stdout.buffer.write(line)
            sys.stdout.buffer.flush()

    def call(self, op: str, params: dict[str, Any], timeout: float = 30.0) -> dict[str, Any]:
        if self._closed:
            return {"ok": False, "errno": "EIO"}
        ev = threading.Event()
        box: list[dict[str, Any]] = []
        with self._pending_lock:
            req_id = self._next_id
            self._next_id += 1
            self._pending[req_id] = (ev, box)
        try:
            self.send_event({"id": req_id, "op": op, "params": params})
        except OSError:
            with self._pending_lock:
                self._pending.pop(req_id, None)
            self._closed = True
            return {"ok": False, "errno": "EIO"}
        if not ev.wait(timeout):
            with self._pending_lock:
                self._pending.pop(req_id, None)
            return {"ok": False, "errno": "EIO"}
        return box[0] if box else {"ok": False, "errno": "EIO"}

    def _read_loop(self) -> None:
        stdin_buf = sys.stdin.buffer
        try:
            while True:
                raw = stdin_buf.readline()
                if not raw:
                    break
                text = raw.decode("utf-8", errors="replace").strip()
                if not text:
                    continue
                try:
                    msg = json.loads(text)
                except json.JSONDecodeError:
                    continue
                req_id = msg.get("id")
                if isinstance(req_id, int):
                    with self._pending_lock:
                        waiter = self._pending.pop(req_id, None)
                    if waiter is not None:
                        ev, box = waiter
                        box.append(msg)
                        ev.set()
        finally:
            self._closed = True
            with self._pending_lock:
                for ev, box in self._pending.values():
                    box.append({"ok": False, "errno": "EIO"})
                    ev.set()
                self._pending.clear()
            # Signal main loop to unmount and exit cleanly
            os.kill(os.getpid(), signal.SIGTERM)


def mount_fuse(mountpoint: str) -> int:
    os.makedirs(mountpoint, exist_ok=True)
    # Clean any stale mount left by a previous crash
    subprocess.run(
        ["fusermount3", "-u", "-z", mountpoint],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    s1, s2 = socket.socketpair(socket.AF_UNIX, socket.SOCK_SEQPACKET)
    try:
        env = dict(os.environ, _FUSE_COMMFD=str(s2.fileno()))
        proc = subprocess.Popen(
            [
                "fusermount3",
                "-o",
                "fsname=hi0hostfs,subtype=hi0hostfs,allow_other",
                "--",
                mountpoint,
            ],
            env=env,
            pass_fds=(s2.fileno(),),
            stderr=subprocess.PIPE,
        )
        s2.close()
        fds = array.array("i")
        _, ancdata, _, _ = s1.recvmsg(1, socket.CMSG_SPACE(fds.itemsize))
        for cmsg_level, cmsg_type, cmsg_data in ancdata:
            if cmsg_level == socket.SOL_SOCKET and cmsg_type == socket.SCM_RIGHTS:
                fds.frombytes(cmsg_data[: len(cmsg_data) - (len(cmsg_data) % fds.itemsize)])
        rc = proc.wait(timeout=5)
        err = proc.stderr.read().decode("utf-8", errors="ignore").strip() if proc.stderr else ""
        if rc != 0 or not fds:
            raise RuntimeError(f"fusermount3 failed (rc={rc}): {err or 'no fd received'}")
        return int(fds[0])
    finally:
        try:
            s1.close()
        except OSError:
            pass


def unmount_fuse(mountpoint: str) -> None:
    subprocess.run(
        ["fusermount3", "-u", "-z", mountpoint],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


class Hi0HostFsServer:
    def __init__(self, fuse_fd: int, rpc: HostRpcClient) -> None:
        self.fuse_fd = fuse_fd
        self.rpc = rpc
        self._reply_lock = threading.Lock()
        self._stop = threading.Event()
        self._dir_cache: dict[int, list[dict[str, Any]]] = {}
        self._dir_fh_next = 1
        self._dir_lock = threading.Lock()
        self._pool = ThreadPoolExecutor(max_workers=16, thread_name_prefix="hi0-fuse")

    def _reply(self, unique: int, err: int = 0, payload: bytes = b"") -> None:
        hdr = struct.pack(OUT_HEADER_FMT, 16 + len(payload), -abs(err) if err else 0, unique)
        pkt = hdr + payload
        with self._reply_lock:
            try:
                os.write(self.fuse_fd, pkt)
            except OSError:
                pass

    def _handle_request(self, opcode: int, unique: int, nodeid: int, body: bytes) -> None:
        try:
            if opcode == FUSE_INIT:
                if len(body) >= 16:
                    major, minor, max_ra, _flags = struct.unpack_from("<IIII", body, 0)
                else:
                    major, minor, max_ra = FUSE_KERNEL_VERSION, FUSE_KERNEL_MINOR_VERSION, 131072
                out_minor = min(minor, FUSE_KERNEL_MINOR_VERSION) if major == FUSE_KERNEL_VERSION else FUSE_KERNEL_MINOR_VERSION
                out_flags = FUSE_ASYNC_READ | FUSE_ATOMIC_O_TRUNC | FUSE_BIG_WRITES
                payload = struct.pack(
                    INIT_OUT_FMT,
                    FUSE_KERNEL_VERSION,
                    out_minor,
                    min(max_ra, 131072),
                    out_flags,
                    16,  # max_background
                    12,  # congestion_threshold
                    MAX_WRITE_BYTES,
                    1,  # time_gran
                    32,  # max_pages
                    0,  # map_alignment
                    0,  # flags2
                    0, 0, 0, 0, 0, 0, 0,
                )
                self._reply(unique, 0, payload)
                return

            if opcode in (FUSE_FORGET, FUSE_BATCH_FORGET):
                # No reply expected for FORGET / BATCH_FORGET
                return

            if opcode == FUSE_DESTROY:
                self._reply(unique, 0)
                self._stop.set()
                return

            if opcode in (FUSE_GETXATTR, FUSE_LISTXATTR, FUSE_SETXATTR, FUSE_REMOVEXATTR):
                self._reply(unique, errno.ENOSYS)
                return

            if opcode == FUSE_LOOKUP:
                name = body.split(b"\x00", 1)[0].decode("utf-8", errors="surrogateescape")
                res = self.rpc.call("lookup", {"parent": nodeid, "name": name})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "ENOENT")))
                    return
                self._reply(unique, 0, _pack_entry_out(res["attr"], int(res.get("generation", 1))))
                return

            if opcode == FUSE_GETATTR:
                res = self.rpc.call("getattr", {"ino": nodeid})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "ENOENT")))
                    return
                self._reply(unique, 0, _pack_attr_out(res["attr"]))
                return

            if opcode == FUSE_SETATTR:
                if len(body) < 88:
                    self._reply(unique, errno.EINVAL)
                    return
                (
                    valid,
                    _pad,
                    fh,
                    size,
                    _lock_owner,
                    atime,
                    mtime,
                    _ctime,
                    atimensec,
                    mtimensec,
                    _ctimensec,
                    mode,
                    _u4,
                    uid,
                    gid,
                    _u5,
                ) = struct.unpack_from("<IIQQQQQQIIIIIIII", body, 0)
                params: dict[str, Any] = {"ino": nodeid}
                if valid & FATTR_FH:
                    params["fh"] = fh
                if valid & FATTR_SIZE:
                    params["size"] = size
                if valid & FATTR_MODE:
                    params["mode"] = mode
                if valid & FATTR_ATIME:
                    params["atimeMs"] = atime * 1000 + atimensec // 1_000_000
                elif valid & FATTR_ATIME_NOW:
                    params["atimeNow"] = True
                if valid & FATTR_MTIME:
                    params["mtimeMs"] = mtime * 1000 + mtimensec // 1_000_000
                elif valid & FATTR_MTIME_NOW:
                    params["mtimeNow"] = True
                if valid & FATTR_UID:
                    params["uid"] = uid
                if valid & FATTR_GID:
                    params["gid"] = gid
                res = self.rpc.call("setattr", params)
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "EACCES")))
                    return
                self._reply(unique, 0, _pack_attr_out(res["attr"]))
                return

            if opcode == FUSE_OPENDIR:
                res = self.rpc.call("readdir", {"ino": nodeid})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "ENOENT")))
                    return
                entries = res.get("entries", [])
                with self._dir_lock:
                    fh = self._dir_fh_next
                    self._dir_fh_next += 1
                    self._dir_cache[fh] = entries
                self._reply(unique, 0, struct.pack(OPEN_OUT_FMT, fh, 0, 0))
                return

            if opcode == FUSE_READDIR:
                if len(body) < 20:
                    self._reply(unique, errno.EINVAL)
                    return
                fh, offset, size = struct.unpack_from("<QQI", body, 0)
                with self._dir_lock:
                    entries = self._dir_cache.get(fh)
                if entries is None:
                    res = self.rpc.call("readdir", {"ino": nodeid})
                    if not res.get("ok"):
                        self._reply(unique, _errno_from_code(res.get("errno", "ENOENT")))
                        return
                    entries = res.get("entries", [])
                out = bytearray()
                for idx in range(int(offset), len(entries)):
                    ent = entries[idx]
                    e_ino = int(ent.get("ino", 1))
                    e_mode = int(ent.get("mode", statmod.S_IFREG))
                    e_name = str(ent.get("name", ""))
                    packed = _pack_dirent(e_ino, idx + 1, _dtype_from_mode(e_mode), e_name)
                    if len(out) + len(packed) > size:
                        break
                    out.extend(packed)
                self._reply(unique, 0, bytes(out))
                return

            if opcode == FUSE_RELEASEDIR:
                if len(body) >= 8:
                    (fh,) = struct.unpack_from("<Q", body, 0)
                    with self._dir_lock:
                        self._dir_cache.pop(fh, None)
                self._reply(unique, 0)
                return

            if opcode == FUSE_OPEN:
                flags = struct.unpack_from("<I", body, 0)[0] if len(body) >= 4 else 0
                res = self.rpc.call("open", {"ino": nodeid, "flags": flags})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "EACCES")))
                    return
                self._reply(unique, 0, struct.pack(OPEN_OUT_FMT, int(res["fh"]), 0, 0))
                return

            if opcode == FUSE_CREATE:
                if len(body) < 16:
                    self._reply(unique, errno.EINVAL)
                    return
                flags, mode, _umask, _open_flags = struct.unpack_from("<IIII", body, 0)
                name = body[16:].split(b"\x00", 1)[0].decode("utf-8", errors="surrogateescape")
                res = self.rpc.call("create", {"parent": nodeid, "name": name, "flags": flags, "mode": mode})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "EACCES")))
                    return
                payload = _pack_entry_out(res["attr"], int(res.get("generation", 1))) + struct.pack(
                    OPEN_OUT_FMT, int(res["fh"]), 0, 0
                )
                self._reply(unique, 0, payload)
                return

            if opcode == FUSE_READ:
                if len(body) < 20:
                    self._reply(unique, errno.EINVAL)
                    return
                fh, offset, size = struct.unpack_from("<QQI", body, 0)
                res = self.rpc.call("read", {"ino": nodeid, "fh": fh, "offset": offset, "size": size})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "EIO")))
                    return
                raw = base64.b64decode(res.get("dataB64", ""))
                self._reply(unique, 0, raw)
                return

            if opcode == FUSE_WRITE:
                if len(body) < 40:
                    self._reply(unique, errno.EINVAL)
                    return
                fh, offset, size = struct.unpack_from("<QQI", body, 0)
                data = body[40 : 40 + size]
                res = self.rpc.call(
                    "write",
                    {
                        "ino": nodeid,
                        "fh": fh,
                        "offset": offset,
                        "dataB64": base64.b64encode(data).decode("ascii"),
                    },
                )
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "EIO")))
                    return
                written = int(res.get("written", len(data)))
                self._reply(unique, 0, struct.pack(WRITE_OUT_FMT, written, 0))
                return

            if opcode == FUSE_FLUSH:
                self._reply(unique, 0)
                return

            if opcode in (FUSE_FSYNC, FUSE_FSYNCDIR):
                self._reply(unique, 0)
                return

            if opcode == FUSE_RELEASE:
                if len(body) >= 8:
                    (fh,) = struct.unpack_from("<Q", body, 0)
                    self.rpc.call("release", {"fh": fh})
                self._reply(unique, 0)
                return

            if opcode == FUSE_MKDIR:
                if len(body) < 8:
                    self._reply(unique, errno.EINVAL)
                    return
                mode, _umask = struct.unpack_from("<II", body, 0)
                name = body[8:].split(b"\x00", 1)[0].decode("utf-8", errors="surrogateescape")
                res = self.rpc.call("mkdir", {"parent": nodeid, "name": name, "mode": mode})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "EACCES")))
                    return
                self._reply(unique, 0, _pack_entry_out(res["attr"], int(res.get("generation", 1))))
                return

            if opcode == FUSE_UNLINK:
                name = body.split(b"\x00", 1)[0].decode("utf-8", errors="surrogateescape")
                res = self.rpc.call("unlink", {"parent": nodeid, "name": name})
                self._reply(unique, 0 if res.get("ok") else _errno_from_code(res.get("errno", "EACCES")))
                return

            if opcode == FUSE_RMDIR:
                name = body.split(b"\x00", 1)[0].decode("utf-8", errors="surrogateescape")
                res = self.rpc.call("rmdir", {"parent": nodeid, "name": name})
                self._reply(unique, 0 if res.get("ok") else _errno_from_code(res.get("errno", "EACCES")))
                return

            if opcode in (FUSE_RENAME, FUSE_RENAME2):
                hdr_len = 16 if opcode == FUSE_RENAME2 else 8
                if len(body) < hdr_len:
                    self._reply(unique, errno.EINVAL)
                    return
                (newdir,) = struct.unpack_from("<Q", body, 0)
                flags = struct.unpack_from("<I", body, 8)[0] if opcode == FUSE_RENAME2 else 0
                if flags != 0:
                    # RENAME_NOREPLACE / RENAME_EXCHANGE not supported -> EINVAL/ENOSYS
                    self._reply(unique, errno.ENOSYS)
                    return
                parts = body[hdr_len:].split(b"\x00", 2)
                if len(parts) < 2:
                    self._reply(unique, errno.EINVAL)
                    return
                old_name = parts[0].decode("utf-8", errors="surrogateescape")
                new_name = parts[1].decode("utf-8", errors="surrogateescape")
                res = self.rpc.call(
                    "rename",
                    {"parent": nodeid, "name": old_name, "newParent": newdir, "newName": new_name},
                )
                self._reply(unique, 0 if res.get("ok") else _errno_from_code(res.get("errno", "EACCES")))
                return

            if opcode == FUSE_READLINK:
                res = self.rpc.call("readlink", {"ino": nodeid})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "EINVAL")))
                    return
                target = str(res.get("target", "")).encode("utf-8", errors="surrogateescape")
                self._reply(unique, 0, target)
                return

            if opcode == FUSE_SYMLINK:
                parts = body.split(b"\x00", 2)
                if len(parts) < 2:
                    self._reply(unique, errno.EINVAL)
                    return
                name = parts[0].decode("utf-8", errors="surrogateescape")
                target = parts[1].decode("utf-8", errors="surrogateescape")
                res = self.rpc.call("symlink", {"parent": nodeid, "name": name, "target": target})
                if not res.get("ok"):
                    self._reply(unique, _errno_from_code(res.get("errno", "EACCES")))
                    return
                self._reply(unique, 0, _pack_entry_out(res["attr"], int(res.get("generation", 1))))
                return

            if opcode == FUSE_ACCESS:
                self._reply(unique, 0)
                return

            if opcode == FUSE_STATFS:
                payload = struct.pack(
                    STATFS_OUT_FMT,
                    10_000_000,  # blocks
                    5_000_000,   # bfree
                    5_000_000,   # bavail
                    1_000_000,   # files
                    500_000,     # ffree
                    4096,        # bsize
                    255,         # namelen
                    4096,        # frsize
                    0,           # padding
                    0, 0, 0, 0, 0, 0,
                )
                self._reply(unique, 0, payload)
                return

            self._reply(unique, errno.ENOSYS)
        except Exception:
            self._reply(unique, errno.EIO)

    def serve_forever(self) -> None:
        buf_size = MAX_WRITE_BYTES + 4096
        while not self._stop.is_set():
            try:
                raw = os.read(self.fuse_fd, buf_size)
            except InterruptedError:
                continue
            except OSError as exc:
                if exc.errno in (errno.EINTR, errno.ENOENT, errno.EAGAIN):
                    continue
                if exc.errno == errno.ENODEV:
                    break
                break
            if len(raw) < IN_HEADER_SIZE:
                continue
            length, opcode, unique, nodeid, _uid, _gid, _pid, _ext = struct.unpack_from(
                IN_HEADER_FMT, raw, 0
            )
            body = raw[IN_HEADER_SIZE:length]
            # Handle INIT synchronously so subsequent kernel requests see negotiated limits
            if opcode == FUSE_INIT:
                self._handle_request(opcode, unique, nodeid, body)
            else:
                self._pool.submit(self._handle_request, opcode, unique, nodeid, body)

    def shutdown(self) -> None:
        self._stop.set()
        self._pool.shutdown(wait=False, cancel_futures=True)


def main() -> int:
    mountpoint = os.environ.get("HI0_HOSTFS_MOUNT", "/host").strip() or "/host"
    rpc = HostRpcClient()
    rpc.start()

    try:
        fuse_fd = mount_fuse(mountpoint)
    except Exception as exc:
        rpc.send_event({"event": "error", "error": str(exc)})
        return 1

    server = Hi0HostFsServer(fuse_fd, rpc)

    def _on_signal(_signum: int, _frame: Any) -> None:
        server._stop.set()
        unmount_fuse(mountpoint)
        try:
            os.close(fuse_fd)
        except OSError:
            pass

    signal.signal(signal.SIGTERM, _on_signal)
    signal.signal(signal.SIGINT, _on_signal)

    rpc.send_event({"event": "ready", "mountpoint": mountpoint})
    try:
        server.serve_forever()
    finally:
        server.shutdown()
        unmount_fuse(mountpoint)
        try:
            os.close(fuse_fd)
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
