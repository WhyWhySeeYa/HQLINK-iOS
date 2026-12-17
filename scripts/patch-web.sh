#!/usr/bin/env bash
# 对 Resources/web（Android assets/www 的拷贝）应用 iOS 专属 patch（幂等）。
# 具体逻辑在 scripts/patch_web.py：6 处 JS patch + iOS Liquid Glass 增强层接入。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
python3 "$ROOT/scripts/patch_web.py" "$ROOT/Resources/web" "$ROOT/Resources"
echo "web patches applied"
