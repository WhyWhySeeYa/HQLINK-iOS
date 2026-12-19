"""移除 2.5D / 3D 车模相关资源与前端入口，压缩安装包体积。

由 patch_web.py 在所有前端补丁之后调用（apply_strip_3d）。
幂等：资源已删除、HTML/JS 已裁剪时自动跳过。
"""
import os
import shutil

# 2.5D / 3D 资源（约 8.4 MB，占 web 资源绝大部分）
ASSETS = [
    "h5.glb",          # 3D 车模模型（6.4 MB）
    "three.min.js",    # Three.js（608 KB）
    "GLTFLoader.js",   # GLTF 加载器（103 KB）
    "car3d.js",        # 3D / 2.5D 展台渲染（94 KB）
    "car360.js",       # 2.5D 白底棚拍包装（1 KB）
    "paint_mask.png",  # 车漆蒙版
    "car360",          # 2.5D 360° 序列图目录（24 张，1.3 MB）
]

# index.html：移除 3D 画布、色卡、2.5D/3D 模式切换按钮与对应脚本
HTML_REMOVE_LINES = [
    '          <canvas id="car3d" class="car-canvas hidden" aria-label="3D车模"></canvas>\n',
    '          <div class="paint-dots stage-paint" id="paint-bar"></div>\n',
    '          <div class="stage-modes" id="stage-modes"><div class="mode-opts" id="mode-opts"><button class="stage-3d" id="btn-25d" data-mode="25d" aria-label="切换2.5D车模">2.5D</button><button class="stage-3d" id="btn-3d" data-mode="3d" aria-label="切换3D车模">3D</button></div><button class="mode-toggle" id="btn-modes" aria-label="展开视角模式" aria-expanded="false"><span class="mode-cur" id="mode-cur">2D</span><svg class="mode-chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>\n',
]
HTML_REMOVE_SCRIPTS = [
    '<script src="three.min.js"></script>\n',
    '<script src="GLTFLoader.js"></script>\n',
    '<script src="car3d.js"></script>\n',
    '<script src="car360.js"></script>\n',
]

# app.js：整段替换（起止标记之间）
APP_SECTIONS = [
    (
        "  /* ---------------- 车漆颜色 ---------------- */",
        "  function enterApp() {",
        "",
    ),
    (
        "  /* ---------------- 静态图 / 2.5D / 3D 车模切换 ---------------- */",
        "  /* ---------------- 车辆位置地图 ---------------- */",
        "  /* ---------------- 车辆展台：仅 2D 静态图（2.5D / 3D 已移除） ---------------- */\n"
        "  function setCarMode() {\n"
        "    S.carMode = '2d'; S.mode3d = false; S.modePano = false;\n"
        "    var img = $('car-static'), stageEl = $('car-stage');\n"
        "    if (img) img.classList.remove('hidden');\n"
        "    if (stageEl) stageEl.classList.remove('stage-dark');\n"
        "  }\n"
        "\n",
    ),
]

# app.js：精确替换
APP_REMOVE = [
    # 车漆色卡点击委托
    "      var pt = t.closest('[data-paint-toggle]');\n"
    "      if (pt) {\n"
    "        S.paintOpen = !(S.paintOpen !== false);\n"
    "        try { localStorage.setItem('hqlink_paint_open', S.paintOpen ? '1' : '0'); } catch (e) {}\n"
    "        renderPaintBar();\n"
    "        return;\n"
    "      }\n"
    "      var pd = t.closest('.paint-dot');\n"
    "      if (pd && pd.dataset.paint) { setPaint(pd.dataset.paint); return; }\n",
    # 2.5D / 3D 模式菜单事件
    "    var modesBox = $('stage-modes'), modesBtn = $('btn-modes');\n"
    "    if (modesBtn) modesBtn.addEventListener('click', function (e) { e.stopPropagation(); setModeMenu(!S.modeOpen); });\n"
    "    if (modesBox) {\n"
    "      modesBox.addEventListener('click', function (e) { e.stopPropagation(); });\n"
    "      var modeOpts = modesBox.querySelectorAll('[data-mode]');\n"
    "      for (var mo = 0; mo < modeOpts.length; mo++) {\n"
    "        modeOpts[mo].addEventListener('click', function () {\n"
    "          var picked = this.getAttribute('data-mode');\n"
    "          setCarMode(picked === S.carMode ? '2d' : picked);\n"
    "          setModeMenu(false);\n"
    "        });\n"
    "      }\n"
    "    }\n"
    "    document.addEventListener('click', function () { if (S.modeOpen) setModeMenu(false); });\n",
    # 3D 模型 URL 透传
    "      if (r.glb) { window.__HQ_GLB_URL = r.glb; }\n",
    # 3D 车模状态同步（其余位置保留的 S.car3d 判空不生效）
    "    if (S.car3d) S.car3d.setState(S.parts);\n",
    "    if (plate !== '—' && S.car3d && S.car3d.setPlate) S.car3d.setPlate(plate);\n",
    "        if (S.car3d) S.car3d.setState(p);\n",
    "    // 3D 车模改为点击右上角视角模式按钮时按需初始化，首屏保持静态车图\n",
]

APP_REPLACE = [
    (
        "    try { S.paint = localStorage.getItem('hqlink_paint_static') || 'silver'; } catch (e) { S.paint = 'silver'; }\n"
        "    try { S.paintOpen = localStorage.getItem('hqlink_paint_open') !== '0'; } catch (e) { S.paintOpen = true; }\n"
        "    S.mirrorFolded = true;\n"
        "    renderPaintBar();\n"
        "    setCarMode(S.carMode || '2d');\n",
        "    S.mirrorFolded = true;\n"
        "    setCarMode();\n",
    ),
]


def _remove_section(s, start, end, replacement):
    """删除 start..end（不含 end）之间的整段，并插入 replacement；找不到 start 视为已完成。"""
    i = s.find(start)
    if i < 0:
        return s, False
    j = s.find(end, i)
    if j < 0:
        raise SystemExit("strip-3d: end marker not found for " + start[:40])
    return s[:i] + replacement + s[j:], True


def apply_strip_3d(web):
    removed = []
    for name in ASSETS:
        p = os.path.join(web, name)
        if os.path.isdir(p):
            shutil.rmtree(p)
            removed.append(name + "/")
        elif os.path.exists(p):
            os.remove(p)
            removed.append(name)

    idx = os.path.join(web, "index.html")
    with open(idx, encoding="utf-8") as f:
        html = f.read()
    changed = 0
    for line in HTML_REMOVE_LINES + HTML_REMOVE_SCRIPTS:
        if line in html:
            html = html.replace(line, "")
            changed += 1
    if changed:
        with open(idx, "w", encoding="utf-8") as f:
            f.write(html)

    app = os.path.join(web, "app.js")
    with open(app, encoding="utf-8") as f:
        js = f.read()
    changed_js = 0
    for start, end, repl in APP_SECTIONS:
        js, done = _remove_section(js, start, end, repl)
        if done:
            changed_js += 1
    for block in APP_REMOVE:
        if block in js:
            js = js.replace(block, "", 1)
            changed_js += 1
    for old, new in APP_REPLACE:
        if old in js:
            js = js.replace(old, new, 1)
            changed_js += 1
    if changed_js:
        with open(app, "w", encoding="utf-8") as f:
            f.write(js)

    print("strip-3d: files=%d html=%d js=%d" % (len(removed), changed, changed_js))
