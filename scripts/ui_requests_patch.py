"""User requests: usage-ranked quick controls (8), centered service tiles, clearer busy flash, hidden About via 3 taps."""
import os


def _replace_function(path, name, next_name, replacement, marker):
    with open(path, encoding="utf-8") as f:
        src = f.read()
    needle = "  function " + name + "("
    next_needle = "  function " + next_name + "("
    if needle not in src:
        raise SystemExit("requests patch: missing function " + name)
    begin = src.index(needle)
    end = src.index(next_needle, begin)
    if marker in src[begin:end]:
        print("requests patch: " + name + " already updated")
        return
    src = src[:begin] + replacement + src[end:]
    with open(path, "w", encoding="utf-8") as f:
        f.write(src)
    print("requests patch: updated " + name)


def _replace_once(s, old, new, marker, name):
    if marker in s:
        return s
    if s.count(old) != 1:
        raise SystemExit("requests patch failed: " + name + " count=" + str(s.count(old)))
    print("requests patch: " + name)
    return s.replace(old, new, 1)


def apply_ui_requests(web):
    idx = os.path.join(web, "index.html")
    with open(idx, encoding="utf-8") as f:
        html = f.read()
    old_about = '<button class="row tap" id="me-about">'
    new_about = '<button class="row tap hidden" id="me-about">'
    if old_about in html:
        html = html.replace(old_about, new_about, 1)
        print("requests patch: about row hidden in HTML")
    with open(idx, "w", encoding="utf-8") as f:
        f.write(html)

    app = os.path.join(web, "app.js")
    helpers_build = '''  var DAILY_TYPES = ['FIND_VEHICLE', 'LIGHT_FLASH', 'TRUNK', 'AC_CONTROL', 'ENGINE', 'WINDOW', 'SUNROOF', 'HOSTSEAT_HEAT', 'VICESEAT_HEAT', 'DRIVER_SEAT_VENTILATION', 'PASSENGER_SEAT_VENTILATION', 'SUNSHADE_SWITCH', 'EXTERNAL_REARVIEW_MIRROR_HEATING', 'AIR_PURIFICATION', 'AC_DEFROST', 'INTERIORLIGHTS', 'NATURAL_VENTILATION', 'SENTRY_MODE', 'FRAGRANCE_SWITCH'];
  function loadCtrlUsage() {
    try {
      var u = JSON.parse(localStorage.getItem('hqlink_ctrl_usage') || '{}');
      if (u && typeof u === 'object' && !Array.isArray(u)) return u;
    } catch (e) {}
    return {};
  }
  function recordCtrlUsage(type) {
    if (!type) return;
    var u = loadCtrlUsage();
    u[type] = (Number(u[type]) || 0) + 1;
    try { localStorage.setItem('hqlink_ctrl_usage', JSON.stringify(u)); } catch (e) {}
  }
  function dailyCommands(info) {
    var feats = info ? info.features : {};
    if (!info) { feats = {}; for (var i = 0; i < capBase().length; i++) feats[capBase()[i]] = true; }
    var usage = loadCtrlUsage(), list = [], ord = 0;
    for (var c = 0; c < CTRL_CATALOG.length; c++) {
      var cat = CTRL_CATALOG[c];
      if (cat.key === 'LOCK' || !feats[cat.key]) continue;
      for (var k = 0; k < cat.items.length; k++) {
        var it = cat.items[k];
        if (!it.type || DAILY_TYPES.indexOf(it.type) < 0 || !itemSupported(it, info)) continue;
        var key = it.type + '|' + it.op, dup = false;
        for (var d = 0; d < list.length; d++) if (list[d]._key === key) { dup = true; break; }
        if (dup) continue;
        list.push({ label: it.label, icon: it.icon, op: it.op, type: it.type, toggle: it.toggle, _ord: ord++, _key: key });
      }
    }
    list.sort(function (a, b) {
      var ua = Number(usage[a.type]) || 0, ub = Number(usage[b.type]) || 0;
      if (ua !== ub) return ub - ua;
      var pa = DAILY_TYPES.indexOf(a.type), pb = DAILY_TYPES.indexOf(b.type);
      if (pa < 0) pa = 500; if (pb < 0) pb = 500;
      if (pa !== pb) return pa - pb;
      return a._ord - b._ord;
    });
    return list.slice(0, 8);
  }
  function applyAboutVisibility() {
    var row = $('me-about'); if (!row) return;
    var unlocked = false;
    try { unlocked = localStorage.getItem('hqlink_about_unlocked') === '1'; } catch (e) {}
    row.classList.toggle('hidden', !unlocked);
    var upd = $('me-update');
    if (upd) upd.classList.toggle('row-last', !unlocked);
  }
  function buildCtrl() {
    var info = S.capInfo;
    var feats = info ? info.features : {};
    if (!info) { for (var i = 0; i < capBase().length; i++) feats[capBase()[i]] = true; }
    var locks = [];
    if (feats.LOCK) {
      var lockItems = catByKey('LOCK').items;
      for (var li = 0; li < lockItems.length; li++) if (itemSupported(lockItems[li], info)) locks.push(lockItems[li]);
    }
    var commands = dailyCommands(info);
    var lockAction = null, wanted = S.locked ? 'UNLOCK' : 'LOCK';
    for (var j = 0; j < locks.length; j++) if (locks[j].op === wanted) { lockAction = locks[j]; break; }
    if (!lockAction && locks.length) lockAction = locks[0];
    var badge = info ? (info.matched ? ('车型适配 ' + info.supported.length + ' 项') : '基础功能') : '读取车型配置…';
    var h = '<section class="control-card" aria-label="车辆控制"><div class="module-head"><div class="module-heading"><span class="module-kicker">控制中心</span><div class="control-title">快捷操作</div></div>' +
      '<button class="cap-hint" data-cap="1" aria-label="查看车型适配">' + esc(badge) + '</button>' +
      '<button class="allctrl-link" id="btn-allctrl" aria-label="打开全部控制">全部功能<svg class="ic"><use href="#i-chev"/></svg></button></div>';
    if (lockAction) {
      h += '<div class="lock-main"><span class="lock-icon"><svg class="ic"><use href="#' + (S.locked ? 'i-lock' : 'i-unlock') + '"/></svg></span>' +
        '<span class="lock-copy"><b id="lock-state-copy">' + (S.locked ? '车辆已锁定' : '车辆未锁定') + '</b><span>轻触按钮切换状态</span></span>' +
        '<button class="qbtn lock-btn lock-toggle" data-op="' + lockAction.op + '" data-type="LOCK" data-label="' + esc(lockAction.label) + '"><svg class="ic"><use href="#' + lockAction.icon + '"/></svg><span>' + esc(lockAction.label) + '</span></button></div>';
    }
    if (commands.length) {
      h += '<div class="command-label"><b>常用功能</b><span>按使用频率排序</span></div><div class="control-grid">';
      for (var k = 0; k < commands.length; k++) {
        var c = commands[k];
        h += '<button class="qbtn action-tile" data-op="' + c.op + '" data-type="' + c.type + '" data-label="' + esc(c.label) + '"' + (c.toggle ? ' data-toggle="1"' : '') + '><svg class="ic"><use href="#' + c.icon + '"/></svg><span>' + esc(c.label) + '</span></button>';
      }
      h += '</div>';
    }
    if (!locks.length && !commands.length) h += '<div class="control-empty">暂未识别到本车可用的快捷控制</div>';
    h += '</section>';
    $('ctrl-wrap').innerHTML = h;
  }
'''
    _replace_function(app, "buildCtrl", "openAllCtrl", helpers_build, "按使用频率排序")

    with open(app, encoding="utf-8") as f:
        js = f.read()
    js = _replace_once(js,
        "    row.classList.toggle('hidden', !unlocked);\n  }",
        "    row.classList.toggle('hidden', !unlocked);\n    var upd = $('me-update');\n    if (upd) upd.classList.toggle('row-last', !unlocked);\n  }",
        "upd.classList.toggle('row-last'", "about visibility divider")
    js = _replace_once(js,
        "      S.ctrlRecent[type] = { op: op, t: Date.now() };",
        "      recordCtrlUsage(type);\n      S.ctrlRecent[type] = { op: op, t: Date.now() };",
        "recordCtrlUsage(type);", "usage counting")
    js = _replace_once(js,
        "        if (S.car3d) S.car3d.setState(p);\n      }\n      updateCtrlState();",
        "        if (S.car3d) S.car3d.setState(p);\n      }\n      if (type !== 'LOCK') buildCtrl();\n      updateCtrlState();",
        "if (type !== 'LOCK') buildCtrl();", "reorder controls after use")
    js = _replace_once(js,
        "      S.ctrlRecent['FIND_VEHICLE'] = { op: 'OPEN', t: Date.now() };",
        "      recordCtrlUsage('FIND_VEHICLE');\n      S.ctrlRecent['FIND_VEHICLE'] = { op: 'OPEN', t: Date.now() };",
        "recordCtrlUsage('FIND_VEHICLE');", "map horn usage counting")
    js = _replace_once(js,
        "    $('me-about').addEventListener('click', openAboutSheet);",
        "    applyAboutVisibility();\n    var _brandTap = { n: 0, t: 0 };\n    var _brandArea = document.querySelector('.app .top-l');\n    if (_brandArea) _brandArea.addEventListener('click', function () {\n      var _now = Date.now();\n      if (_now - _brandTap.t > 1200) _brandTap.n = 0;\n      _brandTap.n++; _brandTap.t = _now;\n      if (_brandTap.n >= 3) {\n        _brandTap.n = 0;\n        try { localStorage.setItem('hqlink_about_unlocked', '1'); } catch (e) {}\n        applyAboutVisibility();\n        toast('已显示「关于红旗LINK」');\n      }\n    });\n    $('me-about').addEventListener('click', openAboutSheet);",
        "applyAboutVisibility();", "brand triple-tap and about visibility")
    js = _replace_once(js,
        "      if (lat != null && lng != null && N && N.openMap) { N.openMap(String(lat), String(lng), '车辆定位'); return; }",
        "      var name = el.getAttribute('data-name') || '';\n      if (lat != null && lng != null && N && N.openMap) { N.openMap(String(lat), String(lng), name || addr || '目的地'); return; }",
        "name || addr || '目的地'", "SOS map destination name")
    js = _replace_once(js,
        "'<button class=\"sos-addr\" data-addr=\"' + esc(sp2.addr) + '\" data-lat=\"' + sp2.lat + '\" data-lng=\"' + sp2.lng + '\">'",
        "'<button class=\"sos-addr\" data-name=\"' + esc(sp2.name) + '\" data-addr=\"' + esc(sp2.addr) + '\" data-lat=\"' + sp2.lat + '\" data-lng=\"' + sp2.lng + '\">'",
        "data-name=\"' + esc(sp2.name)", "SOS search spot name")
    js = _replace_once(js,
        "'<button class=\"sos-addr\" data-addr=\"' + esc(sp.addr) + '\" data-lat=\"' + sp.lat + '\" data-lng=\"' + sp.lng + '\">'",
        "'<button class=\"sos-addr\" data-name=\"' + esc(sp.name) + '\" data-addr=\"' + esc(sp.addr) + '\" data-lat=\"' + sp.lat + '\" data-lng=\"' + sp.lng + '\">'",
        "data-name=\"' + esc(sp.name)", "SOS spot name")
    js = _replace_once(js,
        "    bar.setAttribute('data-addr', sel.spot.addr);",
        "    bar.setAttribute('data-name', sel.spot.name);\n    bar.setAttribute('data-addr', sel.spot.addr);",
        "bar.setAttribute('data-name'", "SOS action name")
    with open(app, "w", encoding="utf-8") as f:
        f.write(js)
    print("requests patch: done")
