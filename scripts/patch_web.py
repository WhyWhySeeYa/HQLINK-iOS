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
    for pair in pairs:
        old, new = pair[0], pair[1]
        marker = pair[2] if len(pair) > 2 else new
        if marker in s:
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
    ("'https://hqlink.local/glb/h5.glb'", "'hqapp://local/h5.glb'"),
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

# ---- iOS 补丁（v0.0.0.23）：油量百分比校正 + 紧急呼救按当前位置搜索附近地点 ----
patch("app.js", [
    # 油量：V176 在 HS5 等车型上不是油量百分比 —— 有升数(V054)时按油箱容积折算
    ("  function applySnapshot(r) {\n    if (!r || !r.ok) {",
     "  function tankCapacityL(series) {\n    var s = String(series || '').toUpperCase().replace(/\\s+/g, '');\n    if (!s) return 0;\n    if (s.indexOf('HS5') === 0) return 64;\n    if (s.indexOf('HS7') === 0) return 75;\n    if (s.indexOf('HS3') === 0) return 55;\n    if (s.indexOf('H9') === 0) return 80;\n    if (s.indexOf('H6') === 0) return 55;\n    if (s.indexOf('H5') === 0) return 58;\n    return 0;\n  }\n  function applySnapshot(r) {\n    if (!r || !r.ok) {", "function tankCapacityL("),
    ("      $('s-oil').textContent = oilL != null ? (Number(oilL).toFixed(1) + 'L') : (Math.round(oil) + '%');\n      var pct = oil == null ? null : Math.max(0, Math.min(100, Math.round(oil)));\n      if (oilPct) oilPct.textContent = (oilL != null && pct != null) ? (pct + '%') : '';",
     "      $('s-oil').textContent = oilL != null ? (Number(oilL).toFixed(1) + 'L') : (Math.round(oil) + '%');\n      var tankL = tankCapacityL(S.vehicle && S.vehicle.seriesName);\n      var pct = null;\n      if (oilL != null && tankL > 0) pct = Math.max(0, Math.min(100, Math.round(Number(oilL) / tankL * 100)));\n      else if (oil != null) pct = Math.max(0, Math.min(100, Math.round(oil)));\n      if (oilPct) oilPct.textContent = (oilL != null && pct != null) ? (pct + '%') : '';"),
    # 紧急呼救：附近地点动态搜索（原生 nearby 桥 → MapKit）
    ("  function sosSpotList(cat) {\n    var car = sosCar();\n    var sub = cat.subcats ? (S.sosSub || 'all') : 'all';\n    var arr = [];\n    for (var i = 0; i < cat.spots.length; i++) {\n      var sp = cat.spots[i];",
     "  var SOS_NEAR_KEY = '', SOS_NEAR = {}, SOS_NEAR_BUSY = {};\n  function sosCatSpots(cat) {\n    if (SOS_NEAR[cat.key] != null) return SOS_NEAR[cat.key];\n    if (SOS_NEAR_BUSY[cat.key]) return [];\n    return cat.spots;\n  }\n  function sosGuessInsSub(name) {\n    var m = [['人保', 'picc'], ['平安', 'pingan'], ['太保', 'cpic'], ['国寿', 'guoshou'], ['大地', 'dadi'], ['天安', 'tianan'], ['申能', 'tianan'], ['太平', 'taiping'], ['新华', 'xinhua'], ['中华', 'zhonghua'], ['阳光', 'yangguang'], ['华安', 'huaan']];\n    for (var i = 0; i < m.length; i++) if (String(name || '').indexOf(m[i][0]) >= 0) return m[i][1];\n    return 'other';\n  }\n  function sosNearbyRefresh() {\n    if (!N || !N.nearby) return;\n    var car = sosCar();\n    if (!car) return;\n    var key = car.lat.toFixed(2) + ',' + car.lng.toFixed(2);\n    if (key === SOS_NEAR_KEY) return;\n    SOS_NEAR_KEY = key; SOS_NEAR = {}; SOS_NEAR_BUSY = {};\n    for (var i = 0; i < SOS_CATS.length; i++) {\n      (function (cat) {\n        SOS_NEAR_BUSY[cat.key] = true;\n        call('nearby', cat.key, String(car.lat), String(car.lng)).then(function (r) {\n          SOS_NEAR_BUSY[cat.key] = false;\n          if (!r || !r.ok || !r.list) return;\n          var arr = [];\n          for (var j = 0; j < r.list.length; j++) {\n            var x = r.list[j];\n            var sp = { id: 'nb-' + cat.key + '-' + j, name: x.name || '', tag: x.tag || '', tel: x.tel || '', addr: x.addr || '', lat: x.lat, lng: x.lng };\n            if (cat.key === 'insurance') { sp.sub = sosGuessInsSub(sp.name); sp.kind = (sp.name.indexOf('人寿') >= 0 || sp.name.indexOf('寿险') >= 0) ? 'life' : 'auto'; }\n            arr.push(sp);\n          }\n          SOS_NEAR[cat.key] = arr;\n          if (cat.key === 'dealer' && arr.length && arr[0].tel) cat.hotline = arr[0].tel;\n          if (S.sosOpen) renderSosPage();\n        });\n      })(SOS_CATS[i]);\n    }\n  }\n  function sosSpotList(cat) {\n    var car = sosCar();\n    var sub = cat.subcats ? (S.sosSub || 'all') : 'all';\n    var arr = [];\n    var srcSpots = sosCatSpots(cat);\n    for (var i = 0; i < srcSpots.length; i++) {\n      var sp = srcSpots[i];"),
    ("      for (var j = 0; j < cat.spots.length; j++) {\n        var sp = cat.spots[j], sl = '';",
     "      var srcSpots = sosCatSpots(cat);\n      for (var j = 0; j < srcSpots.length; j++) {\n        var sp = srcSpots[j], sl = '';"),
    ("          for (var n = 0; n < cat.spots.length; n++) if (sc.key === 'all' || cat.spots[n].sub === sc.key) cnt++;",
     "          var srcSub = sosCatSpots(cat);\n          for (var n = 0; n < srcSub.length; n++) if (sc.key === 'all' || srcSub[n].sub === sc.key) cnt++;"),
    ("'</b><span>' + (subLabel ? esc(subLabel) : esc(cat.sub)) + ' · 共 ' + arr.length + ' 处可选</span></div>' +",
     "'</b><span>' + (subLabel ? esc(subLabel) : esc(cat.sub)) + ' · ' + (SOS_NEAR_BUSY[cat.key] ? '正在搜索附近…' : ('共 ' + arr.length + ' 处可选')) + '</span></div>' +"),
    ("        '</div>' +\n      '</div>';\n    }\n    list.innerHTML = h;\n    updateSosAction(cat, sel);\n    sosFetchRoutes(cat, sosCar());\n  }\n  function openSosPage() {",
     "        '</div>' +\n      '</div>';\n    }\n    if (!arr.length) h += '<div class=\"glass sos-empty\">' + (SOS_NEAR_BUSY[cat.key] ? '正在获取附近地点…' : '附近没有找到相关地点，可直接拨打上方电话或换个关键词搜索') + '</div>';\n    list.innerHTML = h;\n    updateSosAction(cat, sel);\n    sosFetchRoutes(cat, sosCar());\n    sosNearbyRefresh();\n  }\n  function openSosPage() {"),
])

# ---- iOS 补丁（v0.0.0.23）：官方车图/车模自动探测（按登录账号的车型） ----
patch("car3d.js", [
    ("      loader.load('hqapp://local/h5.glb', function (gltf) {",
     "      loader.load(window.__HQ_GLB_URL || 'hqapp://local/h5.glb', function (gltf) {"),
])
patch("app.js", [
    ("  function applyVehicle(r) {\n    if (!r || !r.ok) return;",
     "  var OFF_CAR = { asked: false, img: '', keys: '', diag: '', applied: '' };\n  function applyOfficialCar(vi) {\n    var series = String((vi && vi.seriesName) || '');\n    var isH5 = series.toUpperCase().replace(/\\s+/g, '').indexOf('H5') === 0;\n    function applyImg() {\n      var imgEl = $('car-static');\n      if (!imgEl || isH5 || !OFF_CAR.img) return;\n      if (OFF_CAR.applied === OFF_CAR.img) return;\n      OFF_CAR.applied = OFF_CAR.img;\n      imgEl.src = OFF_CAR.img;\n    }\n    applyImg();\n    if (OFF_CAR.asked || !N || !N.officialCar) return;\n    OFF_CAR.asked = true;\n    call('officialCar').then(function (r) {\n      if (!r) return;\n      OFF_CAR.keys = r.keys || ''; OFF_CAR.diag = r.diag || '';\n      if (r.img) OFF_CAR.img = r.img;\n      if (r.glb) { window.__HQ_GLB_URL = r.glb; }\n      applyImg();\n    });\n  }\n  function applyVehicle(r) {\n    if (!r || !r.ok) return;", "function applyOfficialCar(vi)"),
    ("      S.vehicle = vi;\n      var brand = vi.brandName || '红旗';",
     "      S.vehicle = vi;\n      applyOfficialCar(vi);\n      var brand = vi.brandName || '红旗';", "applyOfficialCar(vi);"),
])

# ---- iOS 补丁（v0.0.0.24）：按官方返回数据自动筛选远控功能 + 诊断信息 ----
patch("app.js", [
    ("  function itemSupported(it, info) {\n    if (!info) return true;\n    var t = it && it.type;",
     "  function itemSupported(it, info) {\n    if (!info) return true;\n    var t = it && it.type;\n    var _cs = (window.HQ_CAP_TYPES && window.HQ_CAP_TYPES.length) ? window.HQ_CAP_TYPES : null;\n    if (_cs) return _cs.indexOf(t) >= 0;"),
    ("    var supported = [], hidden = [];\n    for (var i = 0; i < CTRL_CATALOG.length; i++) {\n      var c = CTRL_CATALOG[i];\n      if (feats[c.key]) supported.push(c.key); else hidden.push(c.key);\n    }\n    var label = rawSeries || '红旗';",
     "    var supported = [], hidden = [];\n    for (var i = 0; i < CTRL_CATALOG.length; i++) {\n      var c = CTRL_CATALOG[i];\n      if (feats[c.key]) supported.push(c.key); else hidden.push(c.key);\n    }\n    var _caps = (window.HQ_CAP_TYPES && window.HQ_CAP_TYPES.length) ? window.HQ_CAP_TYPES : null;\n    if (_caps) {\n      for (var _ci = 0; _ci < CTRL_CATALOG.length; _ci++) {\n        var _c = CTRL_CATALOG[_ci], _ok = false;\n        for (var _ii = 0; _ii < _c.items.length; _ii++) if (_caps.indexOf(_c.items[_ii].type) >= 0) { _ok = true; break; }\n        if (_ok) feats[_c.key] = true; else delete feats[_c.key];\n      }\n      supported = []; hidden = [];\n      for (var _cj = 0; _cj < CTRL_CATALOG.length; _cj++) {\n        var _c2 = CTRL_CATALOG[_cj];\n        if (feats[_c2.key]) supported.push(_c2.key); else hidden.push(_c2.key);\n      }\n      matched = true;\n      ruleName = '官方数据（' + _caps.length + ' 项）';\n    }\n    var label = rawSeries || '红旗';", "var _caps = (window.HQ_CAP_TYPES"),
    ("      OFF_CAR.keys = r.keys || ''; OFF_CAR.diag = r.diag || '';\n      if (r.img) OFF_CAR.img = r.img;\n      if (r.glb) { window.__HQ_GLB_URL = r.glb; }\n      applyImg();",
     "      OFF_CAR.keys = r.keys || ''; OFF_CAR.diag = r.diag || ''; OFF_CAR.diag2 = r.diag2 || '';\n      if (r.img) OFF_CAR.img = r.img;\n      if (r.glb) { window.__HQ_GLB_URL = r.glb; }\n      if (r.capTypes) {\n        window.HQ_CAP_TYPES = String(r.capTypes).split(',');\n        if (S.vehicle) { S.capInfo = resolveCapabilities(S.vehicle); S.capsKey = ''; buildCtrl(); updateCtrlState(); }\n      }\n      applyImg();"),
    ('      \'<p>已接入：短信验证码登录 · 车况同步 · 车型配置自适应远控 · 3D 车模实时状态 · 车内视角 · 驾驶数据与历史行程 · 车辆定位 · 在线更新。</p>\' +\n      \'<button class="btn ghost" id="about-close">关闭</button>\');',
     '      \'<p>已接入：短信验证码登录 · 车况同步 · 车型配置自适应远控 · 3D 车模实时状态 · 车内视角 · 驾驶数据与历史行程 · 车辆定位 · 在线更新。</p>\' +\n      (OFF_CAR.keys ? \'<p style="font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all">车辆字段：\' + esc(OFF_CAR.keys) + (OFF_CAR.diag ? \'<br>图片候选：\' + esc(OFF_CAR.diag) : \'\') + \'</p>\' : \'\') +\n      (OFF_CAR.diag2 ? \'<p style="font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all">接口字段：\' + esc(OFF_CAR.diag2) + \'</p>\' : \'\') +\n      \'<button class="btn ghost" id="about-close">关闭</button>\');', '车辆字段：'),
])

# ---- iOS 补丁（v0.0.0.25）：油量顺序/容错、本地通知、驾驶数据卡片样式 ----
patch("app.js", [
    ("    applySnapshot(rs[0]);\n    applyLocation(rs[1]);\n    applyVehicle(rs[2]);",
     "    applyVehicle(rs[2]);\n    applySnapshot(rs[0]);\n    applyLocation(rs[1]);"),
    ("  function tankCapacityL(series) {\n    var s = String(series || '').toUpperCase().replace(/\\s+/g, '');\n    if (!s) return 0;\n    if (s.indexOf('HS5') === 0) return 64;\n    if (s.indexOf('HS7') === 0) return 75;\n    if (s.indexOf('HS3') === 0) return 55;\n    if (s.indexOf('H9') === 0) return 80;\n    if (s.indexOf('H6') === 0) return 55;\n    if (s.indexOf('H5') === 0) return 58;\n    return 0;\n  }",
     "  function hqNotifyOnce(key, title, body, gapMs) {\n    if (!N || !N.notify) return;\n    try {\n      var last = Number(localStorage.getItem('hqlink_notify_' + key) || 0);\n      if (Date.now() - last < gapMs) return;\n      localStorage.setItem('hqlink_notify_' + key, String(Date.now()));\n    } catch (e) {}\n    try { call('notify', title, body, key); } catch (e2) {}\n  }\n  function tankCapacityL(series) {\n    var s = String(series || '').toUpperCase().replace(/\\s+/g, '');\n    if (!s) return 0;\n    if (s.indexOf('EHS9') >= 0) return 0;\n    if (s.indexOf('HS5') >= 0) return 64;\n    if (s.indexOf('HS7') >= 0) return 75;\n    if (s.indexOf('HS3') >= 0) return 55;\n    if (s.indexOf('H9') >= 0) return 80;\n    if (s.indexOf('H6') >= 0) return 55;\n    if (s.indexOf('H5') >= 0) return 58;\n    return 0;\n  }"),
    ("    $('s-tire').textContent = avg == null ? '—' : avg.toFixed(1);\n\n    var ot = body.result && body.result.onlineTime;",
     "    $('s-tire').textContent = avg == null ? '—' : avg.toFixed(1);\n\n    // 本地通知：低油量 / 胎压异常\n    if (pct != null && pct > 0 && pct < 15) {\n      hqNotifyOnce('lowfuel', '油量偏低', '当前油量 ' + (oilL != null ? Number(oilL).toFixed(1) + 'L' : Math.round(oil) + '%') + '（约 ' + pct + '%），请及时加油', 6 * 3600 * 1000);\n    }\n    if (tires.length === 4) {\n      var _tn = ['左前', '右前', '左后', '右后'], _bad = '';\n      for (var _ti = 0; _ti < 4; _ti++) if (tires[_ti] < 1.8 || tires[_ti] > 3.1) _bad += (_bad ? ' · ' : '') + _tn[_ti] + ' ' + tires[_ti].toFixed(1) + ' bar';\n      if (_bad) hqNotifyOnce('tpms', '胎压异常', _bad, 6 * 3600 * 1000);\n    }\n\n    var ot = body.result && body.result.onlineTime;"),
    ("    S.parts = {\n      doorOpen: !!doorOpen, windowsOpen: !!winOpen, sunroofOpen: !!sunOpen,\n      trunkOpen: !!trunkOpen, mirrorsFolded: !!S.mirrorFolded\n    };",
     "    S.parts = {\n      doorOpen: !!doorOpen, windowsOpen: !!winOpen, sunroofOpen: !!sunOpen,\n      trunkOpen: !!trunkOpen, mirrorsFolded: !!S.mirrorFolded\n    };\n    var _openParts = [];\n    if (doorOpen) _openParts.push('车门');\n    if (winOpen) _openParts.push('车窗');\n    if (sunOpen) _openParts.push('天窗');\n    if (trunkOpen) _openParts.push('后备箱');\n    if (_openParts.length) hqNotifyOnce('parts_open', '车辆未关好', '检测到' + _openParts.join('、') + '处于开启状态', 60 * 60 * 1000);"),
])

# ---- iOS 补丁（v0.0.0.26）：控车失败自学习隐藏不支持功能 ----
patch("app.js", [
    ("  function itemSupported(it, info) {\n    if (!info) return true;\n    var t = it && it.type;\n    var _cs = (window.HQ_CAP_TYPES && window.HQ_CAP_TYPES.length) ? window.HQ_CAP_TYPES : null;\n    if (_cs) return _cs.indexOf(t) >= 0;",
     "  var CAP_HIDDEN = [];\n  try { CAP_HIDDEN = JSON.parse(localStorage.getItem('hqlink_cap_hidden') || '[]'); if (!Array.isArray(CAP_HIDDEN)) CAP_HIDDEN = []; } catch (e) { CAP_HIDDEN = []; }\n  function capHideType(t, label) {\n    if (!t) return;\n    if (CAP_HIDDEN.indexOf(t) < 0) CAP_HIDDEN.push(t);\n    try { localStorage.setItem('hqlink_cap_hidden', JSON.stringify(CAP_HIDDEN)); } catch (e) {}\n    S.capsKey = '';\n    if (S.vehicle) S.capInfo = resolveCapabilities(S.vehicle);\n    buildCtrl();\n    updateCtrlState();\n  }\n  function itemSupported(it, info) {\n    if (!info) return true;\n    var t = it && it.type;\n    var _cs = (window.HQ_CAP_TYPES && window.HQ_CAP_TYPES.length) ? window.HQ_CAP_TYPES : null;\n    if (_cs) return _cs.indexOf(t) >= 0;\n    if (CAP_HIDDEN.indexOf(t) >= 0) return false;", "var CAP_HIDDEN = [];"),
    ("      matched = true;\n      ruleName = '官方数据（' + _caps.length + ' 项）';\n    }",
     "      matched = true;\n      ruleName = '官方数据（' + _caps.length + ' 项）';\n    }\n    if (CAP_HIDDEN.length) {\n      for (var _hi = 0; _hi < CTRL_CATALOG.length; _hi++) {\n        var _hc = CTRL_CATALOG[_hi], _any = false;\n        for (var _hj = 0; _hj < _hc.items.length; _hj++) if (CAP_HIDDEN.indexOf(_hc.items[_hj].type) < 0) { _any = true; break; }\n        if (!_any) delete feats[_hc.key];\n      }\n      supported = []; hidden = [];\n      for (var _hk = 0; _hk < CTRL_CATALOG.length; _hk++) {\n        var _hc2 = CTRL_CATALOG[_hk];\n        if (feats[_hc2.key]) supported.push(_hc2.key); else hidden.push(_hc2.key);\n      }\n    }"),
    ("    var op = btn.dataset.op, type = btn.dataset.type, label = btn.dataset.label || '指令';",
     "    var op = btn.dataset.op, type = btn.dataset.type, label = btn.dataset.label || '指令';\n    var _origType = type;"),
    ("    } else {\n      toast('✗ ' + label + ' 失败：' + ((res && res.msg) || '请稍后重试'));\n    }\n  }",
     "    } else {\n      var _em = String((res && res.msg) || '');\n      if (/不支持|未开通|无此功能|没有该功能|功能暂未|无效的(op|操作|类型|指令)|未配备|该车型/i.test(_em)) {\n        capHideType(_origType, label);\n        toast('本车不支持「' + label + '」，已隐藏该功能');\n      } else {\n        toast('✗ ' + label + ' 失败：' + (_em || '请稍后重试'));\n      }\n    }\n  }"),
    ("      (OFF_CAR.diag2 ? '<p style=\"font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all\">接口字段：' + esc(OFF_CAR.diag2) + '</p>' : '') +\n      '<button class=\"btn ghost\" id=\"about-close\">关闭</button>');",
     "      (OFF_CAR.diag2 ? '<p style=\"font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all\">接口字段：' + esc(OFF_CAR.diag2) + '</p>' : '') +\n      (CAP_HIDDEN.length ? '<p style=\"font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all\">已自动隐藏不支持功能：' + esc(CAP_HIDDEN.join(',')) + '</p>' : '') +\n      '<button class=\"btn ghost\" id=\"about-close\">关闭</button>');", "已自动隐藏不支持功能"),
])

# ---- iOS 补丁（v0.0.0.27）：用官方车况快照信号自动推断配备功能（不再靠试错） ----
patch("app.js", [
    ("  function capHideType(t, label) {",
     "  var CAP_SIGNALS = {\n    LOCK: ['V143', 'V173', 'V172', 'V174'],\n    WINDOW: ['V145', 'V146', 'V147', 'V148'],\n    SUNROOF: ['V149'],\n    TRUNK: ['V002'],\n    AC_CONTROL: ['V046'],\n    ENGINE: ['P001', 'V399', 'V400', 'V059'],\n    HOSTSEAT_HEAT: ['V317'], VICESEAT_HEAT: ['V316'],\n    DRIVER_SEAT_VENTILATION: ['V573'], PASSENGER_SEAT_VENTILATION: ['V574'],\n    EXTERNAL_REARVIEW_MIRROR_HEATING: ['V504', 'V505']\n  };\n  function capSignalOk(t) {\n    var ks = S.snapKeys;\n    if (!ks || ks.length < 15) return true;\n    var need = CAP_SIGNALS[t];\n    if (!need) return true;\n    for (var i = 0; i < need.length; i++) if (ks.indexOf(need[i]) >= 0) return true;\n    return false;\n  }\n  function capHideType(t, label) {", "var CAP_SIGNALS = {"),
    ("    if (_cs) return _cs.indexOf(t) >= 0;\n    if (CAP_HIDDEN.indexOf(t) >= 0) return false;",
     "    if (_cs) return _cs.indexOf(t) >= 0;\n    if (CAP_HIDDEN.indexOf(t) >= 0) return false;\n    if (!capSignalOk(t)) return false;"),
    ("    var map = (body.result && body.result.mapData) || {};\n    S.snap = map;",
     "    var map = (body.result && body.result.mapData) || {};\n    S.snap = map;\n    S.snapKeys = Object.keys(map);\n    try { window.__HQ_SNAP_DIAG = 'body=' + Object.keys(body).join(',') + ' | result=' + Object.keys(body.result || {}).join(',') + ' | map(' + S.snapKeys.length + ')=' + S.snapKeys.join(','); } catch (e) {}\n    if (S.vehicle) { var _ci2 = resolveCapabilities(S.vehicle); var _k2 = _ci2.supported.join(',') + '|' + _ci2.label; if (_k2 !== S.capsKey) { S.capInfo = _ci2; S.capsKey = _k2; buildCtrl(); updateCtrlState(); } }"),
    ("    for (var c = 0; c < CTRL_CATALOG.length; c++) {\n      var cat = CTRL_CATALOG[c];\n      if (!feats[cat.key]) continue;\n      var gi = groups.indexOf(cat.group);",
     "    for (var c = 0; c < CTRL_CATALOG.length; c++) {\n      var cat = CTRL_CATALOG[c];\n      if (!feats[cat.key]) continue;\n      var _hasItem = false;\n      for (var _hi2 = 0; _hi2 < cat.items.length; _hi2++) if (itemSupported(cat.items[_hi2], info)) { _hasItem = true; break; }\n      if (!_hasItem) continue;\n      var gi = groups.indexOf(cat.group);"),
    ("      (CAP_HIDDEN.length ? '<p style=\"font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all\">已自动隐藏不支持功能：' + esc(CAP_HIDDEN.join(',')) + '</p>' : '') +\n      '<button class=\"btn ghost\" id=\"about-close\">关闭</button>');",
     "      (CAP_HIDDEN.length ? '<p style=\"font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all\">已自动隐藏不支持功能：' + esc(CAP_HIDDEN.join(',')) + '</p>' : '') +\n      (window.__HQ_SNAP_DIAG ? '<p style=\"font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all\">车况字段：' + esc(window.__HQ_SNAP_DIAG) + '</p>' : '') +\n      '<button class=\"btn ghost\" id=\"about-close\">关闭</button>');", "车况字段："),
])

# ---- iOS 补丁（v0.0.0.27b）：首页快捷控车按钮同样按能力过滤 ----
patch("app.js", [
    ("    var quick = quickFor(feats);\n    quick.push({ more: true, label: '全部控制', icon: 'i-sliders' });",
     "    var quick = quickFor(feats);\n    quick = quick.filter(function (q) { return q.more || !q.type || itemSupported(q, info); });\n    quick.push({ more: true, label: '全部控制', icon: 'i-sliders' });",
     "quick = quick.filter(function (q) { return q.more"),
])

# ---- iOS 补丁（v0.0.0.28）：严格模式 —— 没有官方快照信号佐证的功能一律隐藏 ----
patch("app.js", [
    ("    var need = CAP_SIGNALS[t];\n    if (!need) return true;",
     "    if (t === 'UNLOCK') t = 'LOCK';\n    if (t === 'FIND_VEHICLE' || t === 'LIGHT_FLASH') return true;\n    var need = CAP_SIGNALS[t];\n    if (!need) return false;",
     "if (!need) return false;"),
    ("      supported = []; hidden = [];\n      for (var _hk = 0; _hk < CTRL_CATALOG.length; _hk++) {\n        var _hc2 = CTRL_CATALOG[_hk];\n        if (feats[_hc2.key]) supported.push(_hc2.key); else hidden.push(_hc2.key);\n      }\n    }\n    var label = rawSeries || '红旗';",
     "      supported = []; hidden = [];\n      for (var _hk = 0; _hk < CTRL_CATALOG.length; _hk++) {\n        var _hc2 = CTRL_CATALOG[_hk];\n        if (feats[_hc2.key]) supported.push(_hc2.key); else hidden.push(_hc2.key);\n      }\n    }\n    if (S.snapKeys && S.snapKeys.length >= 15) {\n      for (var _si = 0; _si < CTRL_CATALOG.length; _si++) {\n        var _sc = CTRL_CATALOG[_si], _sany = false;\n        for (var _sj = 0; _sj < _sc.items.length; _sj++) if (capSignalOk(_sc.items[_sj].type)) { _sany = true; break; }\n        if (!_sany) delete feats[_sc.key];\n      }\n      supported = []; hidden = [];\n      for (var _sk = 0; _sk < CTRL_CATALOG.length; _sk++) {\n        var _sc2 = CTRL_CATALOG[_sk];\n        if (feats[_sc2.key]) supported.push(_sc2.key); else hidden.push(_sc2.key);\n      }\n    }\n    var label = rawSeries || '红旗';",
     "if (S.snapKeys && S.snapKeys.length >= 15) {"),
])

# ---- UI 2026 重新设计层（master 副本在 Resources/ui-2026.css，同步进 web/ 并在 index.html 引入） ----
ui_src = os.path.join(resources, "ui-2026.css")
ui_dst = os.path.join(web, "ui-2026.css")
if os.path.exists(ui_src):
    with open(ui_src, "rb") as f:
        ui_data = f.read()
    if not os.path.exists(ui_dst) or open(ui_dst, "rb").read() != ui_data:
        with open(ui_dst, "wb") as f:
            f.write(ui_data)
    print("ui-2026.css: synced")
else:
    print("ui-2026.css: master not found, skip")
_idx = os.path.join(web, "index.html")
with open(_idx, encoding="utf-8") as f:
    _s = f.read()
_old = '<link rel="stylesheet" href="ios-glass.css">'
_new = '<link rel="stylesheet" href="ios-glass.css">\n<link rel="stylesheet" href="ui-2026.css">'
if _new not in _s:
    if _s.count(_old) != 1:
        raise SystemExit("patch failed: index.html ios-glass link not found")
    _s = _s.replace(_old, _new)
    with open(_idx, "w", encoding="utf-8") as f:
        f.write(_s)
    print("index.html: ui-2026.css linked")
else:
    print("index.html: ui-2026.css already linked")

# ---- iOS 补丁（v0.0.0.30）：UI 结构重构 —— Bento 控车 + 车辆状态胶囊行 ----
patch("app.js", [
    ('  function buildCtrl() {\n    var info = S.capInfo;\n    var feats = info ? info.features : {};\n    if (!info) { for (var i = 0; i < capBase().length; i++) feats[capBase()[i]] = true; }\n    var quick = quickFor(feats);\n    quick = quick.filter(function (q) { return q.more || !q.type || itemSupported(q, info); });\n    quick.push({ more: true, label: \'全部控制\', icon: \'i-sliders\' });\n    var badge = info\n      ? (info.matched ? (\'已适配 \' + info.supported.length + \' 项\') : \'按基础配置适配\')\n      : \'读取车型配置…\';\n    var h = \'<div class="glass ctrl-card">\' +\n      \'<div class="ctrl-head"><div class="ctrl-title">远程控制</div>\' +\n      \'<button class="ctrl-hint cap-badge" data-cap="1"><svg class="ic"><use href="#i-check"/></svg><span>\' + esc(badge) + \'</span></button></div>\' +\n      \'<div class="qgrid">\';\n    for (var q = 0; q < quick.length; q++) h += qbtnHtml(quick[q]);\n    h += \'</div></div>\';\n    $(\'ctrl-wrap\').innerHTML = h;\n  }',
     '  function renderCarState() {\n    var el = $(\'carstate-row\'); if (!el) return;\n    if (!S.loggedIn || !S.snap) { el.innerHTML = \'\'; return; }\n    var parts = S.parts || {};\n    var items = [];\n    items.push({ warn: !S.locked, icon: \'i-lock\', text: S.locked ? \'已锁车\' : \'未锁车\' });\n    items.push({ warn: !!parts.windowsOpen, icon: \'i-window\', text: parts.windowsOpen ? \'车窗开启\' : \'车窗关闭\' });\n    items.push({ warn: !!parts.sunroofOpen, icon: \'i-sunroof\', text: parts.sunroofOpen ? \'天窗开启\' : \'天窗关闭\' });\n    items.push({ warn: !!parts.trunkOpen, icon: \'i-trunk\', text: parts.trunkOpen ? \'后备箱开启\' : \'后备箱关闭\' });\n    items.push({ run: !!S.acOn, icon: \'i-ac\', text: S.acOn ? \'空调开启\' : \'空调关闭\' });\n    if (S.engineOn) items.push({ run: true, icon: \'i-power\', text: \'引擎运行\' });\n    var h = \'\';\n    for (var i = 0; i < items.length; i++) {\n      var it = items[i];\n      h += \'<span class="cs-chip\' + (it.warn ? \' warn\' : (it.run ? \' run\' : \' ok\')) + \'"><svg class="ic"><use href="#\' + it.icon + \'"/></svg>\' + it.text + \'</span>\';\n    }\n    el.innerHTML = h;\n  }\n  function buildCtrl() {\n    var info = S.capInfo;\n    var feats = info ? info.features : {};\n    if (!info) { for (var i = 0; i < capBase().length; i++) feats[capBase()[i]] = true; }\n    var quick = quickFor(feats);\n    quick = quick.filter(function (q) { return q.more || !q.type || itemSupported(q, info); });\n    var badge = info\n      ? (info.matched ? (\'已适配 \' + info.supported.length + \' 项\') : \'按基础配置适配\')\n      : \'读取车型配置…\';\n    var duo = quick.slice(0, 2), rest = quick.slice(2);\n    var h = \'<div class="glass ctrl-card ctrl-v2">\' +\n      \'<div class="ctrl-head"><div class="ctrl-title">快捷控车</div>\' +\n      \'<button class="ctrl-hint cap-badge" data-cap="1"><svg class="ic"><use href="#i-check"/></svg><span>\' + esc(badge) + \'</span></button></div>\';\n    if (duo.length) {\n      h += \'<div class="ctrl-duo\' + (duo.length === 1 ? \' one\' : \'\') + \'">\';\n      for (var d = 0; d < duo.length; d++) {\n        var qd = duo[d];\n        h += \'<button class="qbtn big-tile" data-op="\' + qd.op + \'" data-type="\' + qd.type + \'" data-label="\' + esc(qd.label) + \'"\' + (qd.toggle ? \' data-toggle="1"\' : \'\') + \'>\' +\n          \'<svg class="ic"><use href="#\' + qd.icon + \'"/></svg><span>\' + esc(qd.label) + \'</span></button>\';\n      }\n      h += \'</div>\';\n    }\n    if (rest.length) {\n      h += \'<div class="qgrid">\';\n      for (var r = 0; r < rest.length; r++) h += qbtnHtml(rest[r]);\n      h += \'</div>\';\n    }\n    h += \'<button class="qbtn more ctrl-all" id="btn-allctrl"><svg class="ic"><use href="#i-sliders"/></svg><span>全部控制</span></button>\';\n    h += \'</div>\';\n    $(\'ctrl-wrap\').innerHTML = h;\n  }', "big-tile"),
    ("  function updateCtrlState() {\n    var btns = document.querySelectorAll('.qbtn[data-op],.chip-btn[data-op]');",
     "  function updateCtrlState() {\n    renderCarState();\n    var btns = document.querySelectorAll('.qbtn[data-op],.chip-btn[data-op]');", "renderCarState();\n    var btns"),
])
patch("index.html", [
    ("\n      <div id=\"ctrl-wrap\"></div>", "\n      <div class=\"carstate\" id=\"carstate-row\"></div>\n\n      <div id=\"ctrl-wrap\"></div>", 'id="carstate-row"'),
])
