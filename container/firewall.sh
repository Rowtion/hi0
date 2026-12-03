#!/bin/sh
set -eu

STATUS_FILE="${HI0_FIREWALL_STATUS_FILE:-/run/hi0-firewall.json}"
CHAIN_NAME="HI0_EGRESS"
IPV4_BLOCKED="10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 100.64.0.0/10"
IPV6_BLOCKED="fc00::/7 fe80::/10"

write_status() {
  active="$1"
  cidrs_csv="$2"
  err_msg="${3:-}"
  mkdir -p "$(dirname "$STATUS_FILE")"
  python3 - "$STATUS_FILE" "$active" "$cidrs_csv" "$err_msg" <<'PY'
import json
import os
import sys

path, active_raw, cidrs_raw, err_msg = sys.argv[1:5]
payload = {
    "firewallActive": active_raw == "true",
    "blockedCidrs": [c for c in cidrs_raw.split(",") if c],
}
if err_msg:
    payload["error"] = err_msg
tmp = f"{path}.tmp.{os.getpid()}"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(payload, f)
os.chmod(tmp, 0o644)
os.replace(tmp, path)
PY
}

block_rule() {
  tool="$1"
  chain="$2"
  cidr="$3"
  if "$tool" -A "$chain" -d "$cidr" -j REJECT 2>/dev/null; then
    return 0
  fi
  "$tool" -A "$chain" -d "$cidr" -j DROP
}

apply_chain_rules() {
  tool="$1"
  cidrs="$2"
  is_v6="$3"

  "$tool" -N "$CHAIN_NAME" 2>/dev/null || "$tool" -F "$CHAIN_NAME"

  # Allow loopback & established replies (including host -> container port-forwards)
  "$tool" -A "$CHAIN_NAME" -o lo -j ACCEPT
  if ! "$tool" -A "$CHAIN_NAME" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT 2>/dev/null; then
    "$tool" -A "$CHAIN_NAME" -m state --state ESTABLISHED,RELATED -j ACCEPT 2>/dev/null || true
  fi

  # Explicit return traffic for Wayland relay (48080) & guest launcher (48081)
  "$tool" -A "$CHAIN_NAME" -p tcp --sport 48080 -j ACCEPT
  "$tool" -A "$CHAIN_NAME" -p tcp --sport 48081 -j ACCEPT

  # Allow DNS (UDP/TCP 53) to configured nameservers only (e.g., 192.168.64.1:53)
  if [ -r /etc/resolv.conf ]; then
    awk '/^[[:space:]]*nameserver[[:space:]]+/ { print $2 }' /etc/resolv.conf | while IFS= read -r ns; do
      [ -n "$ns" ] || continue
      if [ "$is_v6" = "1" ]; then
        case "$ns" in
          *:*)
            "$tool" -A "$CHAIN_NAME" -p udp -d "$ns" --dport 53 -j ACCEPT 2>/dev/null || true
            "$tool" -A "$CHAIN_NAME" -p tcp -d "$ns" --dport 53 -j ACCEPT 2>/dev/null || true
            ;;
        esac
      else
        case "$ns" in
          *.*.*.*)
            "$tool" -A "$CHAIN_NAME" -p udp -d "$ns" --dport 53 -j ACCEPT 2>/dev/null || true
            "$tool" -A "$CHAIN_NAME" -p tcp -d "$ns" --dport 53 -j ACCEPT 2>/dev/null || true
            ;;
        esac
      fi
    done
  fi

  for cidr in $cidrs; do
    block_rule "$tool" "$CHAIN_NAME" "$cidr"
  done

  if ! "$tool" -C OUTPUT -j "$CHAIN_NAME" 2>/dev/null; then
    "$tool" -I OUTPUT 1 -j "$CHAIN_NAME"
  fi
  if "$tool" -L DOCKER-USER -n >/dev/null 2>&1; then
    if ! "$tool" -C DOCKER-USER -j "$CHAIN_NAME" 2>/dev/null; then
      "$tool" -I DOCKER-USER 1 -j "$CHAIN_NAME" || true
    fi
  fi
  if "$tool" -L FORWARD -n >/dev/null 2>&1; then
    if ! "$tool" -C FORWARD -j "$CHAIN_NAME" 2>/dev/null; then
      "$tool" -I FORWARD 1 -j "$CHAIN_NAME" || true
    fi
  fi
}

if ! command -v iptables >/dev/null 2>&1; then
  write_status "false" "" "iptables binary not installed"
  exit 0
fi

err_out=""
if ! err_out="$(apply_chain_rules iptables "$IPV4_BLOCKED" 0 2>&1)"; then
  write_status "false" "" "iptables failed: ${err_out}"
  exit 0
fi

active_cidrs="10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16,100.64.0.0/10"

if command -v ip6tables >/dev/null 2>&1; then
  if apply_chain_rules ip6tables "$IPV6_BLOCKED" 1 >/dev/null 2>&1; then
    active_cidrs="${active_cidrs},fc00::/7,fe80::/10"
  fi
fi

write_status "true" "$active_cidrs" ""
