#!/usr/bin/env bash
# 从上游 Android Release APK 中提取 mTLS 客户端证书与固定叶证书（不提交进仓库）。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APK_URL="${HQLINK_APK_URL:-https://github.com/z915088581/HQLINK_APP/releases/download/v0.0.0.19/HongqiLINK-0.0.0.19.apk}"

if [ -f "$ROOT/Resources/certs/client.p12" ] && [ -f "$ROOT/Resources/certs/pinned_leaf.der" ] && [ "${HQLINK_KEEP_CERTS:-0}" = "1" ]; then
  echo "certs already present, skip"
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading upstream APK: $APK_URL"
curl -fsSL -o "$TMP/hq.apk" "$APK_URL"
unzip -o -q "$TMP/hq.apk" 'assets/client.p12' 'assets/pinned_leaf.der' -d "$TMP/out"

mkdir -p "$ROOT/Resources/certs"
cp "$TMP/out/assets/client.p12" "$ROOT/Resources/certs/client.p12"
cp "$TMP/out/assets/pinned_leaf.der" "$ROOT/Resources/certs/pinned_leaf.der"
ls -la "$ROOT/Resources/certs/"
