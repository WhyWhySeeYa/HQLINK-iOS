"""Apply the modern mobility UI patch to copied upstream assets."""
import os


def _sync(src, dst):
    if not os.path.exists(src):
        raise SystemExit("UI rebuild source missing: " + src)
    with open(src, "rb") as f:
        data = f.read()
    if not os.path.exists(dst) or open(dst, "rb").read() != data:
        with open(dst, "wb") as f:
            f.write(data)


def _replace_function(path, name, next_name, replacement, marker):
    with open(path, encoding="utf-8") as f:
        src = f.read()
    needle = "  function " + name + "("
    next_needle = "  function " + next_name + "("
    if needle not in src:
        if marker in src:
            print("app.js: " + name + " already rebuilt")
            return
        pos = src.index(next_needle)
        src = src[:pos] + replacement + src[pos:]
        with open(path, "w", encoding="utf-8") as f:
            f.write(src)
        print("app.js: inserted " + name)
        return
    begin = src.index(needle)
    end = src.index(next_needle, begin)
    if marker not in src[begin:end]:
        src = src[:begin] + replacement + src[end:]
        with open(path, "w", encoding="utf-8") as f:
            f.write(src)
        print("app.js: rebuilt " + name)
    else:
        print("app.js: " + name + " already rebuilt")


def apply_ui_rebuild(web, resources):
    _sync(os.path.join(resources, "ui-modern.css"), os.path.join(web, "ui-modern.css"))
    _sync(os.path.join(resources, "ios-glass.css"), os.path.join(web, "ios-glass.css"))

    idx = os.path.join(web, "index.html")
    with open(idx, encoding="utf-8") as f:
        html = f.read()

    # Normalize links left by prior UI iterations.
    for stale in ('<link rel="stylesheet" href="ui-2026.css">',
                  '<link rel="stylesheet" href="ui-rebuild.css">',
                  '<link rel="stylesheet" href="ui-modern.css">'):
        html = html.replace(stale + '\n', '').replace(stale, '')
    glass_link = '<link rel="stylesheet" href="ios-glass.css">'
    if glass_link not in html:
        html = html.replace('</head>', glass_link + '\n<link rel="stylesheet" href="ui-modern.css">\n</head>')
    else:
        html = html.replace(glass_link, glass_link + '\n<link rel="stylesheet" href="ui-modern.css">', 1)

    if 'class="top dashboard-top modern-top"' not in html:
        start = html.index('  <header class="top dashboard-top"') if '  <header class="top dashboard-top"' in html else html.index('  <header class="top">')
        end = html.index('  <button id="up-banner"', start)
        header = '''  <header class="top dashboard-top modern-top">
    <div class="top-row">
      <div class="top-l">
        <div class="identity-copy">
          <div class="welcome-row"><span class="hello" id="h-hello">下午好</span><strong class="name" id="h-name">—</strong></div>
        </div>
      </div>
      <div class="top-r">
        <button class="sos-top" id="btn-sos" aria-label="急救呼叫"><svg class="ic"><use href="#i-phone"/></svg><span>急救呼叫</span></button>
      </div>
    </div>
    <button class="top-loc" id="btn-map" aria-label="查看车辆位置">
      <svg class="ic"><use href="#i-pin"/></svg><span id="loc-title">定位中…</span><svg class="ic chev"><use href="#i-chev"/></svg>
    </button>
  </header>

'''
        html = html[:start] + header + html[end:]

    if 'class="page active dashboard" id="p-car"' not in html:
        start = html.index('    <section class="page active" id="p-car">')
        end = html.index('\n    <!-- 服务 -->', start)
        home = '''    <section class="page active dashboard" id="p-car">
      <section class="hero vehicle-card" aria-label="车辆概览">
        <div class="vehicle-topline">
          <span class="vehicle-kicker">我的爱车</span>
          <div class="chip" id="c-chip"><i></i><span id="c-chip-t">在线</span></div>
        </div>
        <div class="vehicle-id">
          <div class="plate" id="c-plate">— —</div>
          <div class="model" id="c-model">—</div>
        </div>
        <div class="stage" id="car-stage">
          <img id="car-static" class="car-static" src="img/car_h5.webp" alt="红旗车辆展示图">
          <canvas id="car3d" class="car-canvas hidden" aria-label="3D车模"></canvas>
          <div class="paint-dots stage-paint" id="paint-bar"></div>
          <div class="stage-foot"><span id="s-upd">等待同步…</span></div>
          <div class="stage-modes" id="stage-modes"><div class="mode-opts" id="mode-opts"><button class="stage-3d" id="btn-25d" data-mode="25d" aria-label="切换2.5D车模">2.5D</button><button class="stage-3d" id="btn-3d" data-mode="3d" aria-label="切换3D车模">3D</button></div><button class="mode-toggle" id="btn-modes" aria-label="展开视角模式" aria-expanded="false"><span class="mode-cur" id="mode-cur">2D</span><svg class="mode-chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
        </div>
        <div class="hero-stats">
          <div class="hstat"><b id="s-mile">—</b><span>总里程 km</span></div>
          <div class="hstat hstat-fuel" id="fuel-card"><div class="fuel-top"><b id="s-oil">—</b><em id="s-oil-pct"></em></div><div class="fuel-track"><i id="s-oil-fill"></i></div><span>油量</span></div>
          <button type="button" class="hstat tire-hstat" id="tire-card" aria-label="查看四轮胎压"><b id="s-tire">—</b><span>四轮胎压 · 点击查看</span></button>
        </div>
      </section>

      <div id="ctrl-wrap"></div>

      <section class="vehicle-health hidden" id="vehicle-health" aria-label="实时车况">
        <div class="health-head"><div><h2>车辆状态</h2><span class="health-note">车门与设备状态</span></div><span class="health-summary" id="health-summary"><i></i><b>车况正常</b></span></div>
        <div class="carstate health-grid" id="carstate-row"></div>
      </section>

      <div class="sec"><span>驾驶数据</span><a class="sec-more" id="sv-drive-detail">更多</a></div>
      <button class="drive-entry" id="drive-entry" aria-label="打开驾驶数据">
        <div class="drive-stat drive-score"><b id="sv-score">—</b><span>综合评分</span></div>
        <div class="drive-stat"><b id="sv-mile">—</b><span>累计里程 km</span></div>
        <div class="drive-stat"><b id="sv-days">—</b><span>陪伴天数</span></div>
      </button>
      <div class="pad-b"></div>
    </section>
'''
        html = html[:start] + home + html[end:]

    html = html.replace('<span class="vehicle-kicker">MY HONGQI / VEHICLE</span>', '<span class="vehicle-kicker">我的爱车</span>')
    html = html.replace('LIVE VEHICLE STATUS', '车辆状态')
    html = html.replace('<div class="section-head"><div><span class="section-kicker">车辆状态</span><h2>车辆状态</h2></div><span class="live-tag"><i></i>实时同步</span></div>', '<div class="health-head"><div><h2>车辆状态</h2><span class="health-note">车门与设备状态</span></div><span class="health-summary" id="health-summary"><i></i><b>车况正常</b></span></div>')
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
    if old_drive in html: html = html.replace(old_drive, new_drive, 1)
    with open(idx, "w", encoding="utf-8") as f:
        f.write(html)
    print("index.html: full dashboard structure ready")

    app = os.path.join(web, "app.js")
    car_state = '''  function renderCarState() {
    var el = $('carstate-row'), card = $('vehicle-health');
    if (!el) return;
    var visible = !!(S.loggedIn && S.snap);
    if (card) card.classList.toggle('hidden', !visible);
    if (!visible) { el.innerHTML = ''; return; }
    var p = S.parts || {};
    var items = [
      { label: '车锁', value: S.locked ? '已锁定' : '未锁定', icon: S.locked ? 'i-lock' : 'i-unlock', state: S.locked ? 'ok' : 'warn' },
      { label: '车门', value: p.doorOpen ? '未关闭' : '已关闭', icon: 'i-door', state: p.doorOpen ? 'warn' : 'ok' },
      { label: '车窗', value: p.windowsOpen ? '有开启' : '已关闭', icon: 'i-window', state: p.windowsOpen ? 'warn' : 'ok' },
      { label: '天窗', value: p.sunroofOpen ? '已开启' : '已关闭', icon: 'i-sunroof', state: p.sunroofOpen ? 'warn' : 'ok' },
      { label: '后备箱', value: p.trunkOpen ? '已开启' : '已关闭', icon: 'i-trunk', state: p.trunkOpen ? 'warn' : 'ok' },
      { label: '空调', value: S.acOn ? '运行中' : '已关闭', icon: 'i-ac', state: S.acOn ? 'run' : 'ok' }
    ];
    if (S.engineOn) items.push({ label: '引擎', value: '运行中', icon: 'i-power', state: 'run' });
    var attention = false, h = '';
    for (var i = 0; i < items.length; i++) {
      var x = items[i];
      if (x.state === 'warn') attention = true;
      h += '<div class="state-item ' + x.state + '"><span class="state-icon"><svg class="ic"><use href="#' + x.icon + '"/></svg></span><span class="state-copy"><span class="state-label">' + esc(x.label) + '</span><b class="state-value">' + esc(x.value) + '</b></span><i class="state-dot"></i></div>';
    }
    el.innerHTML = h;
    var summary = $('health-summary');
    if (summary) {
      summary.classList.toggle('alert', attention);
      var label = summary.querySelector('b');
      if (label) label.textContent = attention ? '有未关闭项' : '车况正常';
    }
  }
'''

    build_ctrl = '''  function buildCtrl() {
    var info = S.capInfo;
    var feats = info ? info.features : {};
    if (!info) { for (var i = 0; i < capBase().length; i++) feats[capBase()[i]] = true; }
    var quick = quickFor(feats).filter(function (q) { return q.type && itemSupported(q, info); });
    var locks = [], commands = [];
    for (var i = 0; i < quick.length; i++) (quick[i].type === 'LOCK' ? locks : commands).push(quick[i]);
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
    _replace_function(app, "renderCarState", "buildCtrl", car_state, "health-summary")
    _replace_function(app, "buildCtrl", "openAllCtrl", build_ctrl, "lock-toggle")

    update_ctrl_state = '''  function updateCtrlState() {
    renderCarState();
    // lock-toggle-sync: keep one contextual car-lock action in the quick panel.
    var lockToggle = document.querySelector('.lock-toggle');
    if (lockToggle) {
      var lockOp = S.locked ? 'UNLOCK' : 'LOCK';
      var lockLabel = S.locked ? '解锁' : '锁车';
      lockToggle.dataset.op = lockOp;
      lockToggle.dataset.type = 'LOCK';
      lockToggle.dataset.label = lockLabel;
      var actionText = lockToggle.querySelector('span');
      if (actionText) actionText.textContent = lockLabel;
      var actionIcon = lockToggle.querySelector('use');
      if (actionIcon) actionIcon.setAttribute('href', S.locked ? '#i-unlock' : '#i-lock');
      var stateText = $('lock-state-copy');
      if (stateText) stateText.textContent = S.locked ? '车辆已锁定' : '车辆未锁定';
      var stateIcon = document.querySelector('.lock-icon use');
      if (stateIcon) stateIcon.setAttribute('href', S.locked ? '#i-lock' : '#i-unlock');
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
      b.classList.toggle('on', !!mode);
      b.classList.toggle('warn', mode === 'warn');
      b.classList.toggle('run', mode === 'run');
    }
  }
'''
    _replace_function(app, "updateCtrlState", "applyLocation", update_ctrl_state, "lock-toggle-sync")

    from ui_interaction_patch import apply_ui_interaction
    apply_ui_interaction(web)
