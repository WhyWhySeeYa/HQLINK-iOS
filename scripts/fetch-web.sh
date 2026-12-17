#!/usr/bin/env bash
# 从上游 Android Release APK 重新同步 Resources/web（assets/www），再自动打 iOS patch。
# 用法：bash scripts/fetch-web.sh [apk_url]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APK_URL="${1:-${HQLINK_APK_URL:-https://github.com/z915088581/HQLINK_APP/releases/download/v0.0.0.19/HongqiLINK-0.0.0.19.apk}}"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading upstream APK: $APK_URL"
curl -fsSL -o "$TMP/hq.apk" "$APK_URL"
unzip -o -q "$TMP/hq.apk" 'assets/www/*' -d "$TMP/out"

rm -rf "$ROOT/Resources/web"
mkdir -p "$ROOT/Resources"
cp -R "$TMP/out/assets/www" "$ROOT/Resources/web"

bash "$ROOT/scripts/patch-web.sh"
du -sh "$ROOT/Resources/web"
