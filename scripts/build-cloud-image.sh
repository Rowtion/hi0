#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

IMAGE_TAG="${1:-hi0-cloud:latest}"
STAGE_DIR="$ROOT_DIR/.cloud-stage"

echo "[build-cloud-image] Building workspace packages..."
pnpm build

echo "[build-cloud-image] Staging @hi0/wland-hub and @hi0/space-console into $STAGE_DIR..."
rm -rf "$STAGE_DIR"
mkdir -p "$STAGE_DIR/hub" "$STAGE_DIR/console"

pnpm --filter @hi0/wland-hub deploy --prod --legacy "$STAGE_DIR/hub"
cp -R apps/space-console/dist/. "$STAGE_DIR/console/"

echo "[build-cloud-image] Building linux/amd64 container image $IMAGE_TAG..."
docker buildx build \
  --platform linux/amd64 \
  -f container/Containerfile.cloud \
  -t "$IMAGE_TAG" \
  --load \
  "$ROOT_DIR"

echo "[build-cloud-image] Built $IMAGE_TAG successfully."
