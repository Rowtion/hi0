#!/bin/sh
set -eu

STATUS_FILE="${HI0_FIREWALL_STATUS_FILE:-/run/hi0-firewall.json}"
POLICY_FILE="${HI0_EGRESS_POLICY_FILE:-/workspace/.hi0/egress-policy.json}"
RUN_POLICY_FILE="/run/hi0-egress-policy.json"

exec python3 - "$STATUS_FILE" "$POLICY_FILE" "$RUN_POLICY_FILE" <<'PY'
import ipaddress
import json
import os
import pwd
import re
import shutil
import socket
import subprocess
import sys

status_file, policy_file, run_policy_file = sys.argv[1:4]
CHAIN_NAME = "HI0_EGRESS"
IPV4_BLOCKED = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "100.64.0.0/10"]
IPV6_BLOCKED = ["fc00::/7", "fe80::/10"]
DOMAIN_RE = re.compile(r"^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")


def atomic_write_json(path, payload):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def load_policy():
    env_mode = (os.environ.get("HI0_EGRESS_MODE") or "").strip().lower()
    env_domains = [d.strip().lower() for d in (os.environ.get("HI0_EGRESS_ALLOWED_DOMAINS") or "").split(",") if d.strip()]
    if env_mode in ("all", "allowlist", "none"):
        return env_mode, [d for d in env_domains if DOMAIN_RE.match(d)][:64]
    for candidate in (run_policy_file, policy_file):
        if not candidate or not os.path.isfile(candidate):
            continue
        try:
            with open(candidate, "r", encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                mode = str(raw.get("mode") or "all").strip().lower()
                if mode == "standard":
                    mode = "all"
                elif mode == "offline":
                    mode = "none"
                if mode not in ("all", "allowlist", "none"):
                    mode = "all"
                domains = [d for d in (raw.get("allowedDomains") or []) if isinstance(d, str) and DOMAIN_RE.match(d)][:64]
                return mode, domains
        except Exception:
            continue
    return "all", []


def read_nameservers(is_v6):
    out = []
    try:
        with open("/etc/resolv.conf", "r", encoding="utf-8") as f:
            for line in f:
                parts = line.strip().split()
                if len(parts) >= 2 and parts[0] == "nameserver":
                    ns = parts[1]
                    if is_v6 and ":" in ns:
                        out.append(ns)
                    elif not is_v6 and "." in ns and ":" not in ns:
                        out.append(ns)
    except OSError:
        pass
    return out


def resolve_global_ips(domains):
    v4 = set()
    v6 = set()
    for dom in domains:
        targets = [dom[2:], "www." + dom[2:]] if dom.startswith("*.") else [dom]
        for host in targets:
            try:
                infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
            except OSError:
                continue
            for family, _t, _p, _c, sockaddr in infos:
                try:
                    ip_obj = ipaddress.ip_address(sockaddr[0])
                except ValueError:
                    continue
                if not ip_obj.is_global:
                    continue
                if family == socket.AF_INET:
                    v4.add(str(ip_obj))
                elif family == socket.AF_INET6:
                    v6.add(str(ip_obj))
    return sorted(v4), sorted(v6)


def run_ipt(tool, args):
    return subprocess.run([tool, *args], capture_output=True, text=True, timeout=8)


def reject_or_drop(tool, chain, extra_args=None):
    base = ["-A", chain, *(extra_args or [])]
    if run_ipt(tool, [*base, "-j", "REJECT"]).returncode == 0:
        return True
    return run_ipt(tool, [*base, "-j", "DROP"]).returncode == 0


def apply_chain(tool, cidrs, is_v6, mode, allow_ips, wsl_mode):
    run_ipt(tool, ["-N", CHAIN_NAME])
    fl = run_ipt(tool, ["-F", CHAIN_NAME])
    if fl.returncode != 0:
        return False, fl.stderr.strip() or f"{tool} -F failed"

    run_ipt(tool, ["-A", CHAIN_NAME, "-o", "lo", "-j", "ACCEPT"])
    if run_ipt(tool, ["-A", CHAIN_NAME, "-m", "conntrack", "--ctstate", "ESTABLISHED,RELATED", "-j", "ACCEPT"]).returncode != 0:
        run_ipt(tool, ["-A", CHAIN_NAME, "-m", "state", "--state", "ESTABLISHED,RELATED", "-j", "ACCEPT"])

    display_port = os.environ.get("HI0_DISPLAY_PORT", "48080")
    launcher_port = os.environ.get("HI0_LAUNCHER_PORT", "48081")
    run_ipt(tool, ["-A", CHAIN_NAME, "-p", "tcp", "--sport", display_port, "-j", "ACCEPT"])
    run_ipt(tool, ["-A", CHAIN_NAME, "-p", "tcp", "--sport", launcher_port, "-j", "ACCEPT"])

    if mode != "none":
        for ns in read_nameservers(is_v6):
            run_ipt(tool, ["-A", CHAIN_NAME, "-p", "udp", "-d", ns, "--dport", "53", "-j", "ACCEPT"])
            run_ipt(tool, ["-A", CHAIN_NAME, "-p", "tcp", "-d", ns, "--dport", "53", "-j", "ACCEPT"])

    for cidr in cidrs:
        reject_or_drop(tool, CHAIN_NAME, ["-d", cidr])

    if mode == "allowlist":
        for ip_str in allow_ips:
            run_ipt(tool, ["-A", CHAIN_NAME, "-d", ip_str, "-j", "ACCEPT"])
        reject_or_drop(tool, CHAIN_NAME)
    elif mode == "none":
        reject_or_drop(tool, CHAIN_NAME)

    if wsl_mode:
        uids = []
        for uname, fallback in (("guiuser", 1000), ("shelluser", 1001)):
            try:
                uids.append(str(pwd.getpwnam(uname).pw_uid))
            except KeyError:
                uids.append(str(fallback))
        for uid in uids:
            if run_ipt(tool, ["-C", "OUTPUT", "-m", "owner", "--uid-owner", uid, "-j", CHAIN_NAME]).returncode != 0:
                ins = run_ipt(tool, ["-I", "OUTPUT", "1", "-m", "owner", "--uid-owner", uid, "-j", CHAIN_NAME])
                if ins.returncode != 0:
                    return False, ins.stderr.strip() or f"{tool} OUTPUT uid hook failed"
    else:
        if run_ipt(tool, ["-C", "OUTPUT", "-j", CHAIN_NAME]).returncode != 0:
            ins = run_ipt(tool, ["-I", "OUTPUT", "1", "-j", CHAIN_NAME])
            if ins.returncode != 0:
                return False, ins.stderr.strip() or f"{tool} OUTPUT hook failed"

    for extra_chain in ("DOCKER-USER", "FORWARD"):
        if run_ipt(tool, ["-L", extra_chain, "-n"]).returncode == 0:
            if run_ipt(tool, ["-C", extra_chain, "-j", CHAIN_NAME]).returncode != 0:
                run_ipt(tool, ["-I", extra_chain, "1", "-j", CHAIN_NAME])
    return True, ""


mode, allowed = load_policy()
if not shutil.which("iptables"):
    atomic_write_json(status_file, {
        "firewallActive": False,
        "egressMode": mode,
        "allowedDomains": allowed,
        "blockedCidrs": [],
        "error": "iptables binary not installed",
    })
    sys.exit(0)

v4_ips, v6_ips = resolve_global_ips(allowed) if mode == "allowlist" else ([], [])
wsl_mode = os.environ.get("HI0_WSL_MODE") == "1"

ok4, err4 = apply_chain("iptables", IPV4_BLOCKED, False, mode, v4_ips, wsl_mode)
if not ok4:
    atomic_write_json(status_file, {
        "firewallActive": False,
        "egressMode": mode,
        "allowedDomains": allowed,
        "resolvedIpCount": len(v4_ips) + len(v6_ips),
        "blockedCidrs": [],
        "error": f"iptables failed: {err4}",
    })
    sys.exit(0)

active_cidrs = list(IPV4_BLOCKED)
if shutil.which("ip6tables"):
    ok6, _ = apply_chain("ip6tables", IPV6_BLOCKED, True, mode, v6_ips, wsl_mode)
    if ok6:
        active_cidrs.extend(IPV6_BLOCKED)

atomic_write_json(status_file, {
    "firewallActive": True,
    "egressMode": mode,
    "allowedDomains": allowed,
    "resolvedIpCount": len(v4_ips) + len(v6_ips),
    "blockedCidrs": active_cidrs,
})
PY
