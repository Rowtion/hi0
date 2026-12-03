#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE_REF="${HI0_VM_IMAGE:-hi0-runtime:v1}"
ARCH="${HI0_RUNTIME_ARCH:-arm64}"
VERSION="${HI0_RUNTIME_VERSION:-1.0.0}"
BASE_URL="${HI0_RELEASE_BASE_URL:-https://dl.hi0.app/runtime/v1}"
OUT_DIR="${HI0_RELEASE_OUT_DIR:-$ROOT_DIR/dist/release/runtime/v1}"

SAFE_STEM="$(printf '%s' "$IMAGE_REF" | tr ':/' '--')"
TAR_NAME="${SAFE_STEM}-${ARCH}.tar"
TAR_PATH="$OUT_DIR/$TAR_NAME"
SHA_PATH="$OUT_DIR/${TAR_NAME}.sha256"
MANIFEST_PATH="$OUT_DIR/manifest.json"

for req_cmd in container shasum python3; do
  if ! command -v "$req_cmd" >/dev/null 2>&1; then
    echo "Error: required command '$req_cmd' not found in PATH." >&2
    exit 1
  fi
done

if ! container image inspect "$IMAGE_REF" >/dev/null 2>&1; then
  echo "Error: local Apple container image '$IMAGE_REF' does not exist." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

TMP_TAR="$OUT_DIR/.${TAR_NAME}.tmp.$$"
TMP_SHA="$OUT_DIR/.${TAR_NAME}.sha256.tmp.$$"
TMP_MANIFEST="$OUT_DIR/.manifest.json.tmp.$$"
cleanup_tmp() {
  rm -f "$TMP_TAR" "$TMP_SHA" "$TMP_MANIFEST"
}
trap cleanup_tmp EXIT

echo "==> Exporting OCI archive from local Apple container image: $IMAGE_REF (linux/$ARCH)"
container image save --platform "linux/$ARCH" -o "$TMP_TAR" "$IMAGE_REF"

SIZE_BYTES="$(stat -f%z "$TMP_TAR" 2>/dev/null || stat -c%s "$TMP_TAR")"
if ! printf '%s' "$SIZE_BYTES" | grep -Eq '^[1-9][0-9]*$'; then
  echo "Error: exported archive has invalid size: '$SIZE_BYTES'" >&2
  exit 1
fi
SHA256="$(shasum -a 256 "$TMP_TAR" | awk '{print $1}')"
CREATED_AT="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

printf '%s  %s\n' "$SHA256" "$TAR_NAME" > "$TMP_SHA"

python3 - "$TMP_MANIFEST" "$IMAGE_REF" "$ARCH" "$VERSION" "${BASE_URL%/}/${TAR_NAME}" "$SIZE_BYTES" "$SHA256" "$CREATED_AT" <<'PY'
import json, sys

out_path, image_ref, arch, version, url, size_raw, sha256, created_at = sys.argv[1:9]
payload = {
    "image": image_ref,
    "arch": arch,
    "version": version,
    "url": url,
    "mirrors": [],
    "sizeBytes": int(size_raw),
    "sha256": sha256,
    "compression": "none",
    "createdAt": created_at,
}
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(payload, f, indent=2)
    f.write("\n")
PY

mv -f "$TMP_TAR" "$TAR_PATH"
mv -f "$TMP_SHA" "$SHA_PATH"
mv -f "$TMP_MANIFEST" "$MANIFEST_PATH"
trap - EXIT

echo ""
echo "Exported release artifacts to: $OUT_DIR"
echo "  Archive : $TAR_PATH ($(awk "BEGIN { printf \"%.1f MB\", $SIZE_BYTES / 1048576 }"))"
echo "  SHA-256 : $SHA256"
echo "  Manifest: $MANIFEST_PATH"
echo ""
echo "Upload to Cloudflare R2 bucket (example bucket: hi0-downloads):"
echo "  npx wrangler r2 object put hi0-downloads/runtime/v1/${TAR_NAME} --file \"$TAR_PATH\" --content-type application/x-tar --remote"
echo "  npx wrangler r2 object put hi0-downloads/runtime/v1/${TAR_NAME}.sha256 --file \"$SHA_PATH\" --content-type text/plain --remote"
echo "  npx wrangler r2 object put hi0-downloads/runtime/v1/manifest.json --file \"$MANIFEST_PATH\" --content-type application/json --remote"
