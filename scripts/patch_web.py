#!/usr/bin/env python3
"""对 Resources/web（Android assets/www 的拷贝）应用 iOS 专属 patch（幂等）。

用法：python3 scripts/patch_web.py <web_dir> <resources_dir>
  - 6 处「同步返回 → 异步」/ 资源 URL 的 JS 改动
  - 把 Resources/ios-glass.css 同步到 web/ 并在 index.html 引入（iOS Liquid Glass 增强层）
"""
import os
import sys

web = sys.argv[1]
resources = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(web), "..")


def patch(fn, pairs):
    p = os.path.join(web, fn)
    with open(p, encoding="utf-8") as f:
        s = f.read()
    changed = 0
    for old, new in pairs:
        if new in s:
            continue  # already patched
        if s.count(old) != 1:
            raise SystemExit(f"patch failed: {fn}: count={s.count(old)} for {old[:70]!r}")
        s = s.replace(old, new)
        changed += 1
    if changed:
        with open(p, "w", encoding="utf-8") as f:
            f.write(s)
    print(f"{fn}: patched {changed}/{len(pairs)}")


patch("car3d.js", [
    ("loader.load('https://hqlink.local/glb/h5.glb'", "loader.load('hqapp://local/h5.glb'"),
])

patch("app.js", [
    ("  function init() {\n    var b = {};\n    try { b = JSON.parse(N.boot()); } catch (e) {}",
     "  async function init() {\n    var b = {};\n    try { b = JSON.parse(await call('boot')); } catch (e) {}"),
    ("    $('sheet-phone-save').addEventListener('click', function () {\n      var v = $('sheet-phone').value.replace(/\\D/g, '').trim();\n      if (v.length !== 11) { toast('请输入 11 位手机号'); return; }\n      var r = null;\n      try { r = JSON.parse(N.setPhone(v)); } catch (e) { r = null; }",
     "    $('sheet-phone-save').addEventListener('click', async function () {\n      var v = $('sheet-phone').value.replace(/\\D/g, '').trim();\n      if (v.length !== 11) { toast('请输入 11 位手机号'); return; }\n      var r = null;\n      try { r = JSON.parse(await call('setPhone', v)); } catch (e) { r = null; }"),
    ("  function openSyncSheet() {\n    var code = '';\n    try { code = N.exportSession() || ''; } catch (e) {}",
     "  async function openSyncSheet() {\n    var code = '';\n    try { code = await call('exportSession') || ''; } catch (e) {}"),
    ("      var b64 = N.makeQr ? N.makeQr(code) : '';",
     "      var b64 = await call('makeQr', code) || '';"),
    ("      if (vi.vin) {\n        var arv2 = $('ar-vin'); if (arv2) arv2.textContent = vi.vin;\n      }",
     "      if (vi.vin) {\n        var arv2 = $('ar-vin'); if (arv2) arv2.textContent = vi.vin;\n        if (!S.vin) { S.vin = vi.vin; setTimeout(function () { refreshAll(false, true); }, 80); }\n      }"),
    ("  function applySyncCode() {\n    var v = ($('sync-in') && $('sync-in').value ? $('sync-in').value : '').trim();\n    if (!v) { toast('请先粘贴同步码'); return; }\n    var r = null;\n    try { r = JSON.parse(N.importSession(v)); } catch (e) { r = { ok: false, msg: '同步码无效' }; }",
     "  async function applySyncCode() {\n    var v = ($('sync-in') && $('sync-in').value ? $('sync-in').value : '').trim();\n    if (!v) { toast('请先粘贴同步码'); return; }\n    var r = null;\n    try { r = JSON.parse(await call('importSession', v)); } catch (e) { r = { ok: false, msg: '同步码无效' }; }"),
])

# ---- iOS Liquid Glass 增强层 ----
glass_src = os.path.join(resources, "ios-glass.css")
glass_dst = os.path.join(web, "ios-glass.css")
if os.path.exists(glass_src):
    with open(glass_src, "rb") as f:
        data = f.read()
    if not os.path.exists(glass_dst) or open(glass_dst, "rb").read() != data:
        with open(glass_dst, "wb") as f:
            f.write(data)
    print("ios-glass.css: synced")
else:
    print("ios-glass.css: master not found, skip")

idx = os.path.join(web, "index.html")
with open(idx, encoding="utf-8") as f:
    s = f.read()
old = '<link rel="stylesheet" href="style.css">'
new = '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="ios-glass.css">'
if new not in s:
    if s.count(old) != 1:
        raise SystemExit("patch failed: index.html style.css link not found")
    s = s.replace(old, new)
    with open(idx, "w", encoding="utf-8") as f:
        f.write(s)
    print("index.html: ios-glass.css linked")
else:
    print("index.html: ios-glass.css already linked")
