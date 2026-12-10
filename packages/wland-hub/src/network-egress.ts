/**
 * Container Network Egress Policy (`all` | `allowlist` | `none`).
 *
 * Inspired by Cloudflare Computer's egress controls, adapted for Hi0 Computer's
 * local isolated Linux desktop (Apple Container on macOS, WSL 2 on Windows, Docker).
 *
 * Security invariants:
 * - Private/RFC1918/link-local CIDRs are ALWAYS blocked before allowlist rules,
 *   preventing DNS rebinding attacks against the host LAN or cloud metadata services.
 * - Loopback (`lo`) and established/display/launcher return traffic remain allowed
 *   so the 120 FPS Wayland stream, HostFS relay, and Code Mode RPC keep working in
 *   `none` (fully offline) mode.
 * - On WSL 2, rules stay scoped to Hi0's dedicated non-root UIDs (`guiuser`/`shelluser`)
 *   so the user's other WSL developer distros remain unaffected.
 */

export type NetworkEgressMode = 'all' | 'allowlist' | 'none';

export interface NetworkEgressPolicy {
  mode: NetworkEgressMode;
  allowedDomains: string[];
}

export interface NetworkEgressApplyStatus {
  ok: boolean;
  firewallActive: boolean;
  mode: NetworkEgressMode;
  allowedDomains: string[];
  resolvedIpCount?: number;
  blockedCidrs?: string[];
  error?: string;
  appliedAt?: number;
}

export const DEFAULT_NETWORK_EGRESS_POLICY: NetworkEgressPolicy = {
  mode: 'all',
  allowedDomains: [],
};

const MAX_ALLOWED_DOMAINS = 64;
const VALID_DOMAIN_RE =
  /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Normalize legacy (`standard` | `offline`) and v2 (`all` | `allowlist` | `none`) egress modes.
 */
export function normalizeNetworkEgressMode(
  raw: unknown,
  fallback: NetworkEgressMode = 'all',
): NetworkEgressMode {
  if (typeof raw !== 'string') return fallback;
  const v = raw.trim().toLowerCase();
  if (v === 'all' || v === 'standard') return 'all';
  if (v === 'allowlist') return 'allowlist';
  if (v === 'none' || v === 'offline') return 'none';
  return fallback;
}

/**
 * Parse and strictly sanitize a single domain entry (accepts bare domains, `*.domain.com`,
 * or URLs such as `https://api.github.com/repos`). Rejects invalid hostnames, IPs,
 * localhost, and shell metacharacters.
 */
export function sanitizeAllowedDomain(raw: string): string | null {
  let candidate = raw.trim().toLowerCase();
  if (!candidate) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    try {
      candidate = new URL(candidate).hostname.toLowerCase();
    } catch {
      return null;
    }
  } else {
    candidate = candidate.split(/[/?#]/, 1)[0] ?? '';
    // Strip optional :port suffix (IPv4/hostname only)
    if (candidate.includes(':') && !candidate.includes('[')) {
      candidate = candidate.split(':', 1)[0] ?? '';
    }
  }
  candidate = candidate.replace(/\.+$/, '');
  if (!candidate || candidate.length > 253) return null;
  if (candidate === 'localhost' || candidate.endsWith('.localhost') || candidate.endsWith('.local')) {
    return null;
  }
  // Reject bare numeric IPv4 literals so allowlist stays domain-based and cannot sneak private IPs
  if (/^\d+(?:\.\d+){1,3}$/.test(candidate)) return null;
  if (!VALID_DOMAIN_RE.test(candidate)) return null;
  return candidate;
}

/**
 * Normalize a list or delimited string of allowlisted domains into a deduplicated, sorted-safe array.
 */
export function normalizeAllowedDomains(raw: unknown): string[] {
  const tokens: string[] = [];
  if (typeof raw === 'string') {
    tokens.push(...raw.split(/[\s,;]+/));
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        tokens.push(...item.split(/[\s,;]+/));
      }
    }
  } else {
    return [];
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of tokens) {
    const clean = sanitizeAllowedDomain(tok);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= MAX_ALLOWED_DOMAINS) break;
  }
  return out;
}

export function normalizeNetworkEgressPolicy(
  raw: unknown,
  fallback: NetworkEgressPolicy = DEFAULT_NETWORK_EGRESS_POLICY,
): NetworkEgressPolicy {
  if (!raw || typeof raw !== 'object') return { ...fallback, allowedDomains: [...fallback.allowedDomains] };
  const obj = raw as Record<string, unknown>;
  const mode = normalizeNetworkEgressMode(obj.mode, fallback.mode);
  const allowedDomains =
    obj.allowedDomains !== undefined ? normalizeAllowedDomains(obj.allowedDomains) : [...fallback.allowedDomains];
  return { mode, allowedDomains };
}

/**
 * Self-contained root Python script executed inside any running Hi0 Linux guest
 * (Apple Container, Docker, or WSL 2) to apply `HI0_EGRESS` iptables/ip6tables rules
 * live with zero container image rebuild or VM restart required.
 */
export const HI0_EGRESS_FIREWALL_APPLY_PY = String.raw`
import ipaddress
import json
import os
import pwd
import re
import shutil
import socket
import subprocess
import sys

STATUS_FILE = os.environ.get("HI0_FIREWALL_STATUS_FILE", "/run/hi0-firewall.json")
POLICY_RUN_FILE = "/run/hi0-egress-policy.json"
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


def is_wsl():
    if os.environ.get("HI0_WSL_MODE") == "1":
        return True
    if os.path.exists("/proc/sys/fs/binfmt_misc/WSLInterop"):
        return True
    try:
        with open("/proc/version", "r", encoding="utf-8") as f:
            return "microsoft" in f.read().lower()
    except OSError:
        return False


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
        if not isinstance(dom, str) or not DOMAIN_RE.match(dom):
            continue
        targets = [dom[2:], "www." + dom[2:]] if dom.startswith("*.") else [dom]
        for host in targets:
            try:
                infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
            except OSError:
                continue
            for family, _t, _p, _c, sockaddr in infos:
                addr_str = sockaddr[0]
                try:
                    ip_obj = ipaddress.ip_address(addr_str)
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
    res = run_ipt(tool, [*base, "-j", "REJECT"])
    if res.returncode == 0:
        return True
    res2 = run_ipt(tool, [*base, "-j", "DROP"])
    return res2.returncode == 0


def apply_chain(tool, cidrs, is_v6, mode, allow_ips, wsl_mode):
    run_ipt(tool, ["-N", CHAIN_NAME])
    fl = run_ipt(tool, ["-F", CHAIN_NAME])
    if fl.returncode != 0:
        return False, fl.stderr.strip() or f"{tool} -F failed"

    run_ipt(tool, ["-A", CHAIN_NAME, "-o", "lo", "-j", "ACCEPT"])
    ct = run_ipt(tool, ["-A", CHAIN_NAME, "-m", "conntrack", "--ctstate", "ESTABLISHED,RELATED", "-j", "ACCEPT"])
    if ct.returncode != 0:
        run_ipt(tool, ["-A", CHAIN_NAME, "-m", "state", "--state", "ESTABLISHED,RELATED", "-j", "ACCEPT"])

    display_port = os.environ.get("HI0_DISPLAY_PORT", "48080")
    launcher_port = os.environ.get("HI0_LAUNCHER_PORT", "48081")
    run_ipt(tool, ["-A", CHAIN_NAME, "-p", "tcp", "--sport", display_port, "-j", "ACCEPT"])
    run_ipt(tool, ["-A", CHAIN_NAME, "-p", "tcp", "--sport", launcher_port, "-j", "ACCEPT"])

    # Allow DNS to configured nameservers when not fully offline
    if mode != "none":
        for ns in read_nameservers(is_v6):
            run_ipt(tool, ["-A", CHAIN_NAME, "-p", "udp", "-d", ns, "--dport", "53", "-j", "ACCEPT"])
            run_ipt(tool, ["-A", CHAIN_NAME, "-p", "tcp", "-d", ns, "--dport", "53", "-j", "ACCEPT"])

    # Always block private/RFC1918/link-local CIDRs BEFORE allowlist ACCEPT rules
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
            chk = run_ipt(tool, ["-C", "OUTPUT", "-m", "owner", "--uid-owner", uid, "-j", CHAIN_NAME])
            if chk.returncode != 0:
                ins = run_ipt(tool, ["-I", "OUTPUT", "1", "-m", "owner", "--uid-owner", uid, "-j", CHAIN_NAME])
                if ins.returncode != 0:
                    return False, ins.stderr.strip() or f"{tool} OUTPUT uid hook failed"
    else:
        chk = run_ipt(tool, ["-C", "OUTPUT", "-j", CHAIN_NAME])
        if chk.returncode != 0:
            ins = run_ipt(tool, ["-I", "OUTPUT", "1", "-j", CHAIN_NAME])
            if ins.returncode != 0:
                return False, ins.stderr.strip() or f"{tool} OUTPUT hook failed"

    for extra_chain in ("DOCKER-USER", "FORWARD"):
        if run_ipt(tool, ["-L", extra_chain, "-n"]).returncode == 0:
            if run_ipt(tool, ["-C", extra_chain, "-j", CHAIN_NAME]).returncode != 0:
                run_ipt(tool, ["-I", extra_chain, "1", "-j", CHAIN_NAME])

    return True, ""


def main():
    raw_arg = sys.argv[1] if len(sys.argv) > 1 else "{}"
    try:
        req = json.loads(raw_arg)
    except Exception:
        req = {}
    mode = str(req.get("mode") or "all").strip().lower()
    if mode not in ("all", "allowlist", "none"):
        mode = "all"
    allowed = [d for d in (req.get("allowedDomains") or []) if isinstance(d, str) and DOMAIN_RE.match(d)][:64]

    try:
        atomic_write_json(POLICY_RUN_FILE, {"mode": mode, "allowedDomains": allowed})
    except OSError:
        pass

    if not shutil.which("iptables"):
        payload = {
            "ok": False,
            "firewallActive": False,
            "egressMode": mode,
            "allowedDomains": allowed,
            "blockedCidrs": [],
            "error": "iptables binary not installed",
        }
        try:
            atomic_write_json(STATUS_FILE, payload)
        except OSError:
            pass
        print(json.dumps(payload))
        return

    v4_ips, v6_ips = resolve_global_ips(allowed) if mode == "allowlist" else ([], [])
    wsl_mode = is_wsl()

    ok4, err4 = apply_chain("iptables", IPV4_BLOCKED, False, mode, v4_ips, wsl_mode)
    if not ok4:
        payload = {
            "ok": False,
            "firewallActive": False,
            "egressMode": mode,
            "allowedDomains": allowed,
            "resolvedIpCount": len(v4_ips) + len(v6_ips),
            "blockedCidrs": [],
            "error": f"iptables failed: {err4}",
        }
        try:
            atomic_write_json(STATUS_FILE, payload)
        except OSError:
            pass
        print(json.dumps(payload))
        return

    active_cidrs = list(IPV4_BLOCKED)
    if shutil.which("ip6tables"):
        ok6, _ = apply_chain("ip6tables", IPV6_BLOCKED, True, mode, v6_ips, wsl_mode)
        if ok6:
            active_cidrs.extend(IPV6_BLOCKED)

    payload = {
        "ok": True,
        "firewallActive": True,
        "egressMode": mode,
        "allowedDomains": allowed,
        "resolvedIpCount": len(v4_ips) + len(v6_ips),
        "blockedCidrs": active_cidrs,
    }
    try:
        atomic_write_json(STATUS_FILE, payload)
    except OSError:
        pass
    print(json.dumps(payload))


if __name__ == "__main__":
    main()
`;
