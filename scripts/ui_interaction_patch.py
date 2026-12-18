"""Feature-level UI fixes: single lock toggle, equal metrics, SOS map title/phones, tire sheet."""
import os


def _replace_function(path, name, next_name, replacement, marker):
    with open(path, encoding="utf-8") as f:
        s = f.read()
    start = s.index("  function " + name + "(")
    end = s.index("  function " + next_name + "(", start)
    if marker not in s[start:end]:
        s = s[:start] + replacement + s[end:]
        with open(path, "w", encoding="utf-8") as f:
            f.write(s)
        print("app.js: updated " + name)


def _replace_once(s, old, new, marker, name):
    if marker in s:
        return s
    if s.count(old) != 1:
        raise SystemExit("UI patch failed: " + name + " count=" + str(s.count(old)))
    print("app.js: updated " + name)
    return s.replace(old, new, 1)


def apply_ui_interaction(web):
    app = os.path.join(web, "app.js")
    build_ctrl = '''  function buildCtrl() {
    var info = S.capInfo;
    var feats = info ? info.features : {};
    if (!info) { for (var i = 0; i < capBase().length; i++) feats[capBase()[i]] = true; }
    var quick = quickFor(feats).filter(function (q) { return q.type && itemSupported(q, info); });
    var locks = [], commands = [];
    for (var i = 0; i < quick.length; i++) (quick[i].type === 'LOCK' ? locks : commands).push(quick[i]);
    var wanted = S.locked ? 'UNLOCK' : 'LOCK', lockAction = null;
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
      h += '<div class="command-label"><b>常用功能</b><span>仅显示车辆支持项目</span></div><div class="control-grid">';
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
    update_ctrl = '''  function updateCtrlState() {
    renderCarState();
    // lock-toggle-sync: keep one contextual lock action on the home card.
    var lockToggle = document.querySelector('.lock-toggle');
    if (lockToggle) {
      var lockOp = S.locked ? 'UNLOCK' : 'LOCK';
      var lockLabel = S.locked ? '解锁' : '锁车';
      lockToggle.dataset.op = lockOp; lockToggle.dataset.type = 'LOCK'; lockToggle.dataset.label = lockLabel;
      var actionText = lockToggle.querySelector('span'); if (actionText) actionText.textContent = lockLabel;
      var actionIcon = lockToggle.querySelector('use'); if (actionIcon) actionIcon.setAttribute('href', S.locked ? '#i-unlock' : '#i-lock');
      var stateText = $('lock-state-copy'); if (stateText) stateText.textContent = S.locked ? '车辆已锁定' : '车辆未锁定';
      var stateIcon = document.querySelector('.lock-icon use'); if (stateIcon) stateIcon.setAttribute('href', S.locked ? '#i-lock' : '#i-unlock');
    }
    var btns = document.querySelectorAll('.qbtn[data-op],.chip-btn[data-op]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i], type = b.dataset.type, op = b.dataset.op, mode = '';
      if (type === 'LOCK') {
        if (!b.classList.contains('lock-toggle')) {
          if (S.locked && op === 'LOCK') mode = 'on';
          else if (!S.locked && op === 'UNLOCK') mode = 'warn';
        }
      } else if (type === 'WINDOW' || type === 'SUNROOF' || type === 'TRUNK' || type === 'SUNSHADE_SWITCH') {
        if (ctrlActive(type)) mode = 'warn';
      } else if (type === 'ENGINE' || type === 'AC_CONTROL' || type === 'HOSTSEAT_HEAT' || type === 'VICESEAT_HEAT' ||
                 type === 'DRIVER_SEAT_VENTILATION' || type === 'PASSENGER_SEAT_VENTILATION' ||
                 type === 'EXTERNAL_REARVIEW_MIRROR_HEATING') {
        if (ctrlActive(type)) mode = 'run';
      }
      b.classList.toggle('on', !!mode); b.classList.toggle('warn', mode === 'warn'); b.classList.toggle('run', mode === 'run');
    }
  }
'''
    _replace_function(app, "buildCtrl", "openAllCtrl", build_ctrl, "lock-toggle")
    _replace_function(app, "updateCtrlState", "applyLocation", update_ctrl, "lock-toggle-sync")

    # Normalize the existing HTML so the repeated build keeps the preview and app identical.
    idx = os.path.join(web, "index.html")
    with open(idx, encoding="utf-8") as f:
        html = f.read()
    html = html.replace('<div class="hstat"><b id="s-tire">—</b><span>胎压 bar</span></div>', '<button type="button" class="hstat tire-hstat" id="tire-card" aria-label="查看四轮胎压"><b id="s-tire">—</b><span>四轮胎压 · 点击查看</span></button>')
    old_drive = '''      <div class="sec"><span>驾驶数据</span><a class="sec-more" id="sv-drive-detail">历史记录 ›</a></div>
      <button class="drive-entry" id="drive-entry">
        <div class="de-scorebox"><b id="sv-score">—</b><span>综合评分</span></div>
        <div class="de-mid"><div class="de-item"><b id="sv-mile">—</b><span>累计里程 km</span></div><div class="de-item"><b id="sv-days">—</b><span>陪伴天数</span></div></div>
        <span class="de-go"><svg class="ic"><use href="#i-chev"/></svg></span>
      </button>'''
    new_drive = '''      <div class="sec"><span>驾驶数据</span><a class="sec-more" id="sv-drive-detail">更多</a></div>
      <button class="drive-entry" id="drive-entry" aria-label="打开驾驶数据">
        <div class="drive-stat drive-score"><b id="sv-score">—</b><span>综合评分</span></div>
        <div class="drive-stat"><b id="sv-mile">—</b><span>累计里程 km</span></div>
        <div class="drive-stat"><b id="sv-days">—</b><span>陪伴天数</span></div>
      </button>'''
    if old_drive in html:
        html = html.replace(old_drive, new_drive, 1)
    html = html.replace('<a class="sec-more" id="sv-drive-detail">历史记录 ›</a>', '<a class="sec-more" id="sv-drive-detail">更多</a>')
    with open(idx, "w", encoding="utf-8") as f:
        f.write(html)

    with open(app, encoding="utf-8") as f:
        js = f.read()
    old_tires = '''    var tires = [];
    ['V021', 'V022', 'V023', 'V024'].forEach(function (k) {
      var f = numVal(map, k);
      if (f != null) tires.push(round1(f / 100));
    });
    S.tires = tires;
    var avg = null;
    if (tires.length) {
      var sum = 0;
      for (var i = 0; i < tires.length; i++) sum += tires[i];
      avg = round1(sum / tires.length);
    }
    $('s-tire').textContent = avg == null ? '—' : avg.toFixed(1);'''
    new_tires = '''    var tireKeys = ['V021', 'V022', 'V023', 'V024'];
    var tires = [null, null, null, null], tireSum = 0, tireCount = 0;
    for (var ti = 0; ti < tireKeys.length; ti++) {
      var tf = numVal(map, tireKeys[ti]);
      if (tf != null) { tires[ti] = round1(tf / 100); tireSum += tires[ti]; tireCount++; }
    }
    S.tires = tires;
    var avg = tireCount ? round1(tireSum / tireCount) : null;
    $('s-tire').textContent = avg == null ? '—' : avg.toFixed(1);'''
    js = _replace_once(js, old_tires, new_tires, "var tireKeys = ['V021'", "four tire values")
    js = _replace_once(js, "for (var _ti = 0; _ti < 4; _ti++) if (tires[_ti] < 1.8 || tires[_ti] > 3.1)", "for (var _ti = 0; _ti < 4; _ti++) if (tires[_ti] != null && (tires[_ti] < 1.8 || tires[_ti] > 3.1))", "tires[_ti] != null", "tire alert guard")

    tire_sheet = '''  function openTireSheet() {
    var names = ['左前轮', '右前轮', '左后轮', '右后轮'];
    var values = Array.isArray(S.tires) ? S.tires : [];
    var sum = 0, count = 0, h = '<h3>四轮胎压</h3><p>单位：bar · 数据来自最近一次车辆同步</p><div class="tire-sheet-grid">';
    for (var i = 0; i < 4; i++) {
      var v = values[i], has = v != null && !isNaN(Number(v));
      var state = !has ? '暂无数据' : (Number(v) < 1.8 ? '偏低' : (Number(v) > 3.1 ? '偏高' : '正常'));
      var cls = has && state !== '正常' ? ' warn' : '';
      if (has) { sum += Number(v); count++; }
      h += '<div class="tire-sheet-item' + cls + '"><span class="tire-wheel"><svg class="ic"><use href="#i-tire"/></svg></span><span class="tire-sheet-copy"><b>' + names[i] + '</b><span>' + (has ? Number(v).toFixed(1) + ' bar' : '—') + '</span></span><em>' + state + '</em></div>';
    }
    h += '</div>';
    if (count) h += '<p class="tire-sheet-average">平均胎压　' + (sum / count).toFixed(1) + ' bar</p>';
    else h += '<p class="tire-sheet-average">暂未获取到四轮胎压数据</p>';
    h += '<button class="btn ghost" id="tire-close">关闭</button>';
    openSheet(h);
    $('tire-close').addEventListener('click', closeSheet);
  }
'''
    if "function openTireSheet()" not in js:
        anchor = "  function openPinSheet() {"
        if js.count(anchor) != 1: raise SystemExit("UI patch failed: openPinSheet anchor")
        js = js.replace(anchor, tire_sheet + "\n" + anchor, 1)
    js = _replace_once(js, "    $('drive-entry').addEventListener('click', openDrivePage);", "    $('drive-entry').addEventListener('click', openDrivePage);\n    $('tire-card').addEventListener('click', openTireSheet);", "$('tire-card').addEventListener", "tire popup binding")

    # Emergency results without a contact number are explicitly labeled; never show a lone phone glyph.
    old_search_tel = ''''<button class="sos-tel-btn" data-tel="' + esc(sp2.tel) + '" data-label="' + esc(sp2.name) + ' ' + esc(sp2.tel) + '"><svg class="ic"><use href="#i-phone"/></svg><span>' + esc(sp2.tel) + '</span></button>' +'''
    new_search_tel = '''(String(sp2.tel || '').trim() ? '<button class="sos-tel-btn" data-tel="' + esc(sp2.tel) + '" data-label="' + esc(sp2.name) + ' ' + esc(sp2.tel) + '"><svg class="ic"><use href="#i-phone"/></svg><span>' + esc(sp2.tel) + '</span></button>' : '<span class="sos-no-tel">暂无电话</span>') +'''
    js = _replace_once(js, old_search_tel, new_search_tel, "sos-no-tel", "SOS search contact")
    old_main_tel = '''          '<button class="sos-tel-btn" data-tel="' + esc(sp.tel) + '" data-label="' + esc(sp.name) + ' ' + esc(sp.tel) + '">' +
            '<svg class="ic"><use href="#i-phone"/></svg><span>' + esc(sp.tel) + '</span></button>' +'''
    new_main_tel = '''          (String(sp.tel || '').trim() ? '<button class="sos-tel-btn" data-tel="' + esc(sp.tel) + '" data-label="' + esc(sp.name) + ' ' + esc(sp.tel) + '"><svg class="ic"><use href="#i-phone"/></svg><span>' + esc(sp.tel) + '</span></button>' : '<span class="sos-no-tel">暂无电话</span>') +'''
    js = _replace_once(js, old_main_tel, new_main_tel, "String(sp.tel || '').trim() ?", "SOS contact")

    old_sos_map = "if (lat != null && lng != null && N && N.openMap) { N.openMap(String(lat), String(lng)); return; }"
    new_sos_map = "if (lat != null && lng != null && N && N.openMap) { N.openMap(String(lat), String(lng), '车辆定位'); return; }"
    js = _replace_once(js, old_sos_map, new_sos_map, "N.openMap(String(lat), String(lng), '车辆定位')", "SOS map destination label")

    old_action_tel = "    bar.setAttribute('data-tel', sel.spot.tel);\n    bar.setAttribute('data-label', sel.spot.name + ' ' + sel.spot.tel);"
    new_action_tel = "    var selectedTel = String(sel.spot.tel || '').trim();\n    bar.setAttribute('data-tel', selectedTel);\n    bar.setAttribute('data-label', sel.spot.name + (selectedTel ? ' ' + selectedTel : ''));\n    var callBtn = $('sos-act-call');\n    if (callBtn) { callBtn.classList.toggle('hidden', !selectedTel); callBtn.disabled = !selectedTel; }"
    js = _replace_once(js, old_action_tel, new_action_tel, "var selectedTel = String(sel.spot.tel", "SOS action phone visibility")

    with open(app, "w", encoding="utf-8") as f:
        f.write(js)

