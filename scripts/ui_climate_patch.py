"""One-tap start + climate (target temperature / fan level) UI + JS patch."""
import os


def _replace_once(s, old, new, marker, name):
    if marker in s:
        return s
    if s.count(old) != 1:
        raise SystemExit("climate patch failed: " + name + " count=" + str(s.count(old)))
    print("climate patch: " + name)
    return s.replace(old, new, 1)


def apply_ui_climate(web):
    idx = os.path.join(web, "index.html")
    with open(idx, encoding="utf-8") as f:
        html = f.read()
    if 'id="onekey-card"' not in html:
        anchor = '      <div id="ctrl-wrap"></div>'
        if html.count(anchor) != 1:
            raise SystemExit("climate patch failed: ctrl-wrap anchor")
        block = '''      <section class="onekey-card" id="onekey-card" aria-label="一键启动与空调">
        <div class="onekey-head">
          <span class="onekey-ico"><svg class="ic"><use href="#i-power"/></svg></span>
          <div class="onekey-copy"><b>一键启动</b><span id="onekey-sub">一键启动车辆并开启空调 · 24°C · 3档</span></div>
          <button type="button" class="onekey-edit" id="onekey-edit">设置</button>
        </div>
        <button type="button" class="onekey-meta" id="onekey-climate" aria-label="调整空调温度和风量">
          <div class="onekey-metric"><span>目标温度</span><b><span id="onekey-temp">24</span><small>°C</small></b></div>
          <div class="onekey-metric"><span>风量档位</span><b><span id="onekey-fan">3 档</span></b></div>
        </button>
        <div class="onekey-btns">
          <button type="button" class="onekey-main" id="onekey-main"><svg class="ic"><use href="#i-power"/></svg><span id="onekey-main-tx">一键启动</span></button>
          <button type="button" class="onekey-sec" id="onekey-sec"><span id="onekey-sec-tx">仅开空调</span></button>
        </div>
      </section>

'''
        html = html.replace(anchor, block + anchor, 1)
        with open(idx, "w", encoding="utf-8") as f:
            f.write(html)
        print("climate patch: one-key card inserted")
    old_meta = '''        <div class="onekey-meta">
          <div class="onekey-metric"><span>目标温度</span><b><span id="onekey-temp">24</span><small>°C</small></b></div>
          <div class="onekey-metric"><span>风量档位</span><b><span id="onekey-fan">3 档</span></b></div>
        </div>'''
    new_meta = '''        <button type="button" class="onekey-meta" id="onekey-climate" aria-label="调整空调温度和风量">
          <div class="onekey-metric"><span>目标温度</span><b><span id="onekey-temp">24</span><small>°C</small></b></div>
          <div class="onekey-metric"><span>风量档位</span><b><span id="onekey-fan">3 档</span></b></div>
        </button>'''
    if old_meta in html:
        html = html.replace(old_meta, new_meta, 1)
        with open(idx, "w", encoding="utf-8") as f:
            f.write(html)
        print("climate patch: climate panel made clickable")

    app = os.path.join(web, "app.js")
    with open(app, encoding="utf-8") as f:
        js = f.read()

    block = '''  /* ---------------- 一键启动 + 空调温度/档位 ---------------- */
  var CLIMATE = { temp: 24, fan: 3 };
  try {
    var _ct = parseInt(localStorage.getItem('hqlink_climate_temp') || '24', 10);
    if (!isNaN(_ct) && _ct >= 16 && _ct <= 32) CLIMATE.temp = _ct;
    var _cf = parseInt(localStorage.getItem('hqlink_climate_fan') || '3', 10);
    if (!isNaN(_cf) && _cf >= 1 && _cf <= 7) CLIMATE.fan = _cf;
  } catch (e) {}
  var oneKeyBusy = false;

  function climateExt(power, temp, fan) {
    if (!power) return { '20': '0' };
    return { '20': '1', '22': ['1', String(temp == null ? CLIMATE.temp : temp)], '23': ['1', String(fan == null ? CLIMATE.fan : fan)] };
  }
  function saveClimateSettings() {
    try {
      localStorage.setItem('hqlink_climate_temp', String(CLIMATE.temp));
      localStorage.setItem('hqlink_climate_fan', String(CLIMATE.fan));
    } catch (e) {}
  }
  function errTag(msg) {
    var m = /(?:VEH|REMOTE|USER)\.[A-Za-z0-9.]+|user\.\d+/.exec(String(msg || ''));
    if (m) return m[0];
    var t = String(msg || '').trim();
    return t ? t.slice(0, 8) : 'ERR';
  }
  async function callAirControl(op, type, ext) {
    var json = JSON.stringify(ext || {});
    var fails = [];
    async function attempt(label, method, o, t, j) {
      var r = await call(method, o, t, j);
      if (r && r.expired) return { final: r };
      if (r && r.ok) { r._via = label; return { ok: r }; }
      fails.push(label + '(' + errTag(r && r.msg) + ')');
      return null;
    }
    var a;
    a = await attempt('模板', 'controlWidget', op, type, json);
    if (a && a.final) return a.final; if (a) return a.ok;
    a = await attempt('空调', 'controlAir', op, type, json);
    if (a && a.final) return a.final; if (a) return a.ok;
    a = await attempt('常规', 'control', op, type, json);
    if (a && a.final) return a.final; if (a) return a.ok;
    a = await attempt('官方', 'controlOfficial', op, type, json);
    if (a && a.final) return a.final; if (a) return a.ok;
    if (type === 'AC_CONTROL' && op === 'OPEN') {
      var wantT = ext && ext['22'] && ext['22'][1] != null ? String(ext['22'][1]) : String(CLIMATE.temp);
      var wantF = ext && ext['23'] && ext['23'][1] != null ? String(ext['23'][1]) : String(CLIMATE.fan);
      a = await attempt('仅电源', 'control', 'OPEN', 'AC_CONTROL', JSON.stringify({ '20': '1' }));
      if (a && a.final) return a.final;
      if (a) {
        var tempOk = false, fanOk = false, b;
        b = await attempt('温度', 'control', 'OPEN', 'AC_CONTROL', JSON.stringify({ '22': ['1', wantT] }));
        if (b && b.final) return b.final; if (b) tempOk = true;
        else {
          b = await attempt('温度2', 'controlWidget', 'OPEN', 'AC_CONTROL', JSON.stringify({ '22': ['1', wantT] }));
          if (b && b.final) return b.final; if (b) tempOk = true;
        }
        b = await attempt('风量', 'control', 'OPEN', 'AC_CONTROL', JSON.stringify({ '23': ['1', wantF] }));
        if (b && b.final) return b.final; if (b) fanOk = true;
        else {
          b = await attempt('风量2', 'controlWidget', 'OPEN', 'AC_CONTROL', JSON.stringify({ '23': ['1', wantF] }));
          if (b && b.final) return b.final; if (b) fanOk = true;
        }
        a.ok.acNote = (tempOk && fanOk) ? '' : (tempOk ? 'temp' : (fanOk ? 'fan' : 'basic'));
        return a.ok;
      }
      a = await attempt('空参', 'control', 'OPEN', 'AC_CONTROL', '{}');
      if (a && a.final) return a.final; if (a) { a.ok.acNote = 'basic'; return a.ok; }
      var rapid = JSON.stringify({ '20': '1', '22': ['1', 'T14'], '23': ['1', '3'], '29': ['1', '15'] });
      a = await attempt('速热', 'control', 'OPEN', 'RAPID_HEATING', rapid);
      if (a && a.final) return a.final; if (a) { a.ok.acNote = 'rapid'; return a.ok; }
      a = await attempt('速热2', 'controlAir', 'OPEN', 'RAPID_HEATING', rapid);
      if (a && a.final) return a.final; if (a) { a.ok.acNote = 'rapid'; return a.ok; }
    }
    return { ok: false, expired: false, code: 0, body: '', msg: fails.join(' ') };
  }
  async function sendControlCmd(op, type, label) {
    if (type === 'AC_CONTROL') {
      if (op === 'CLOSE') return await callAirControl('CLOSE', 'AC_CONTROL', climateExt(false));
      return await callAirControl('OPEN', 'AC_CONTROL', climateExt(true));
    }
    if (type === 'RAPID_HEATING' || type === 'RAPID_COOLING') {
      return await callAirControl('OPEN', type, { '20': '1', '22': ['1', 'T14'], '23': ['1', '3'], '29': ['1', '15'] });
    }
    return await call('control', op, type, '{}');
  }
  function oneKeyFeat(kind) {
    var info = S.capInfo;
    if (!info) return true;
    var feats = info.features || {};
    return kind === 'AC' ? !!feats.AC : (kind === 'ENGINE' ? !!feats.ENGINE : false);
  }
  function renderOneKey() {
    var card = $('onekey-card'); if (!card) return;
    var acSup = oneKeyFeat('AC'), engSup = oneKeyFeat('ENGINE');
    if (!acSup && !engSup) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    var ac = !!S.acOn, en = !!S.engineOn;
    var sub = $('onekey-sub'), tempEl = $('onekey-temp'), fanEl = $('onekey-fan');
    var mainTx = $('onekey-main-tx'), sec = $('onekey-sec'), secTx = $('onekey-sec-tx');
    if (tempEl) tempEl.textContent = String(CLIMATE.temp);
    if (fanEl) fanEl.textContent = CLIMATE.fan + ' 档';
    if (sub) {
      var txt;
      if (ac && en) txt = '车辆已启动 · 空调 ' + CLIMATE.temp + '°C · ' + CLIMATE.fan + '档';
      else if (ac) txt = '空调运行中 · ' + CLIMATE.temp + '°C · ' + CLIMATE.fan + '档';
      else if (en) txt = '车辆已启动 · 可一键开启空调';
      else txt = (engSup ? '一键启动车辆并开启空调' : '一键开启空调') + ' · ' + CLIMATE.temp + '°C · ' + CLIMATE.fan + '档';
      sub.textContent = txt;
    }
    var mainLabel = oneKeyBusy ? '执行中…' : (ac ? '一键关闭' : (en ? '开启空调' : (engSup ? '一键启动' : '开启空调')));
    if (mainTx) mainTx.textContent = mainLabel;
    card.classList.toggle('active', ac || en);
    card.classList.toggle('busy', oneKeyBusy);
    if (sec && secTx) {
      var show = true, label = '', act = '';
      if (ac) {
        if (en) { label = '仅关空调'; act = 'ac-off'; } else show = false;
      } else if (en) {
        if (engSup) { label = '仅熄火'; act = 'engine-off'; } else show = false;
      } else if (engSup && acSup) {
        label = '仅开空调'; act = 'ac';
      } else show = false;
      sec.classList.toggle('hidden', !show || oneKeyBusy);
      secTx.textContent = label;
      sec.dataset.act = act;
    }
  }
  async function oneKeyStart() {
    if (oneKeyBusy) return;
    if (!S.pin) { toast('请先设置服务安全密码'); openPinSheet(); return; }
    oneKeyBusy = true; renderOneKey();
    var acSup = oneKeyFeat('AC'), engSup = oneKeyFeat('ENGINE');
    var needAc = acSup, needEng = !S.engineOn && engSup;
    var acOk = false, acMsg = '', engOk = false, engMsg = '', acNote = '';
    try {
      // 车辆启动后车端会拒绝远程空调指令（网络不佳/车辆已启动，不能远控），
      // 因此先在车辆熄火状态下设置空调温度与风量，再启动发动机。
      if (needAc) {
        toast('正在设置空调 ' + CLIMATE.temp + '°C · ' + CLIMATE.fan + '档…');
        var r2 = await callAirControl('OPEN', 'AC_CONTROL', climateExt(true));
        if (r2 && r2.expired) return handleExpired();
        if (r2 && r2.ok) { S.acOn = true; setOpt('ac', true); acOk = true; acNote = r2.acNote || ''; }
        else acMsg = (r2 && r2.msg) || '请稍后重试';
      }
      if (needEng) {
        toast(acOk ? '空调已开启，正在启动车辆…' : '一键启动：正在启动车辆…');
        var r1 = await call('control', 'OPEN', 'ENGINE', '{}');
        if (r1 && r1.expired) return handleExpired();
        if (r1 && r1.ok) { S.engineOn = true; setOpt('engine', true); engOk = true; }
        else engMsg = (r1 && r1.msg) || '车辆未响应';
      }
      var acDone = acNote === 'basic' ? '空调已开启（温度/风量暂未生效）' : (acNote === 'rapid' ? '快速升温已开启（预设模式）' : (acNote === 'temp' ? ('空调已开启 · 温度 ' + CLIMATE.temp + '°C（风量未生效）') : (acNote === 'fan' ? ('空调已开启 · 风量 ' + CLIMATE.fan + '档（温度未生效）') : ('空调已设为 ' + CLIMATE.temp + '°C · ' + CLIMATE.fan + '档'))));
      if (acOk && (!needEng || engOk)) {
        toast('✓ ' + acDone + (engOk || S.engineOn ? ' · 车辆已启动' : ''));
      } else if (!needAc && engOk) {
        toast('✓ 车辆已启动');
      } else if (acOk && needEng && !engOk) {
        if (/已启动|不能远控|已经启动/.test(engMsg)) toast('✓ ' + acDone);
        else toast('空调已开启，但车辆启动失败：' + engMsg);
      } else if (!acOk && engOk) {
        toast('车辆已启动，但空调设置失败：' + acMsg);
      } else if (!acOk && !engOk) {
        toast('一键启动失败：' + (engMsg || acMsg || '请稍后重试'));
      }
    } finally {
      oneKeyBusy = false; updateCtrlState();
      setTimeout(function () { refreshAll(false, true); }, 1200);
    }
  }
  async function oneKeyAcOn() {
    if (oneKeyBusy) return;
    if (!S.pin) { toast('请先设置服务安全密码'); openPinSheet(); return; }
    oneKeyBusy = true; renderOneKey();
    try {
      toast('正在开启空调…');
      var r = await callAirControl('OPEN', 'AC_CONTROL', climateExt(true));
      if (r && r.expired) return handleExpired();
      if (r && r.ok) { S.acOn = true; setOpt('ac', true); toast('✓ 空调已设为 ' + CLIMATE.temp + '°C · ' + CLIMATE.fan + ' 档'); }
      else toast('开启空调失败：' + ((r && r.msg) || '请稍后重试'));
    } finally {
      oneKeyBusy = false; updateCtrlState();
      setTimeout(function () { refreshAll(false, true); }, 1200);
    }
  }
  async function oneKeyStop(acOnly) {
    if (oneKeyBusy) return;
    if (!S.pin) { toast('请先设置服务安全密码'); openPinSheet(); return; }
    if (acOnly && !S.acOn) return;
    if (!acOnly && !S.acOn && !S.engineOn) return;
    oneKeyBusy = true; renderOneKey();
    var hadEngine = !!S.engineOn;
    try {
      var ok = true;
      if (S.acOn) {
        var r1 = await callAirControl('CLOSE', 'AC_CONTROL', climateExt(false));
        if (r1 && r1.ok) { S.acOn = false; setOpt('ac', false); } else ok = false;
      }
      if (!acOnly && S.engineOn) {
        var r2 = await call('control', 'CLOSE', 'ENGINE', '{}');
        if (r2 && r2.ok) { S.engineOn = false; setOpt('engine', false); } else ok = false;
      }
      toast(ok ? (acOnly ? '✓ 空调已关闭' : (hadEngine ? '✓ 空调与车辆已关闭' : '✓ 空调已关闭')) : '部分指令未成功，请稍后重试');
    } finally {
      oneKeyBusy = false; updateCtrlState();
      setTimeout(function () { refreshAll(false, true); }, 1200);
    }
  }
  async function oneKeyEngineOff() {
    if (oneKeyBusy) return;
    if (!S.pin) { toast('请先设置服务安全密码'); openPinSheet(); return; }
    oneKeyBusy = true; renderOneKey();
    try {
      var r = await call('control', 'CLOSE', 'ENGINE', '{}');
      if (r && r.ok) { S.engineOn = false; setOpt('engine', false); toast('✓ 远程熄火成功'); }
      else toast('熄火失败：' + ((r && r.msg) || '请稍后重试'));
    } finally {
      oneKeyBusy = false; updateCtrlState();
      setTimeout(function () { refreshAll(false, true); }, 1200);
    }
  }
  function oneKeyTapMain() {
    if (oneKeyBusy) return;
    if (S.acOn || S.engineOn) oneKeyStop(false);
    else oneKeyStart();
  }
  function oneKeyTapSec() {
    var sec = $('onekey-sec'); if (!sec || oneKeyBusy) return;
    var act = sec.dataset.act || '';
    if (act === 'ac') oneKeyAcOn();
    else if (act === 'ac-off') oneKeyStop(true);
    else if (act === 'engine-off') oneKeyEngineOff();
  }
  function openClimateSheet() {
    var cur = { temp: CLIMATE.temp, fan: CLIMATE.fan };
    var fanBtns = '';
    for (var i = 1; i <= 7; i++) fanBtns += '<button type="button" data-cl-fan="' + i + '"' + (i === cur.fan ? ' class="on"' : '') + '>' + i + '</button>';
    var h = '<h3>一键启动 · 空调设置</h3><p>启动车辆时同步将空调设为以下温度和风量，冬季上车更舒适。</p>' +
      '<div class="climate-setter"><div class="climate-setter-head"><span>目标温度</span><b><span id="cl-temp">' + cur.temp + '</span>°C</b></div>' +
      '<div class="climate-adjust"><button type="button" id="cl-minus" aria-label="降低温度">−</button><div class="climate-track"><i id="cl-bar" style="width:' + ((cur.temp - 16) / 16 * 100) + '%"></i></div><button type="button" id="cl-plus" aria-label="升高温度">＋</button></div>' +
      '<div class="climate-range"><span>16°C</span><span>32°C</span></div></div>' +
      '<div class="climate-setter"><div class="climate-setter-head"><span>风量档位</span><b><span id="cl-fan">' + cur.fan + '</span> 档</b></div><div class="climate-fans" id="cl-fans">' + fanBtns + '</div></div>' +
      '<div class="climate-presets"><button type="button" data-cl-preset="warm">冬季暖风 26°C · 5档</button><button type="button" data-cl-preset="cool">夏季清爽 22°C · 3档</button></div>' +
      '<button class="btn primary" id="cl-save-start">保存并立即启动</button>' +
      '<button class="btn ghost" id="cl-save">仅保存设置</button>';
    openSheet(h);
    function paint() {
      var t = $('cl-temp'), f = $('cl-fan'), bar = $('cl-bar');
      if (t) t.textContent = String(cur.temp);
      if (f) f.textContent = String(cur.fan);
      if (bar) bar.style.width = ((cur.temp - 16) / 16 * 100) + '%';
      var btns = document.querySelectorAll('#cl-fans [data-cl-fan]');
      for (var j = 0; j < btns.length; j++) btns[j].classList.toggle('on', Number(btns[j].getAttribute('data-cl-fan')) === cur.fan);
    }
    function commit() {
      CLIMATE.temp = cur.temp; CLIMATE.fan = cur.fan;
      saveClimateSettings(); renderOneKey();
    }
    $('cl-minus').addEventListener('click', function () { cur.temp = Math.max(16, cur.temp - 1); paint(); });
    $('cl-plus').addEventListener('click', function () { cur.temp = Math.min(32, cur.temp + 1); paint(); });
    $('cl-fans').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-cl-fan]') : null;
      if (!b) return;
      cur.fan = Number(b.getAttribute('data-cl-fan')); paint();
    });
    var presets = document.querySelectorAll('.climate-presets [data-cl-preset]');
    for (var p = 0; p < presets.length; p++) {
      (function (b) {
        b.addEventListener('click', function () {
          if (b.getAttribute('data-cl-preset') === 'warm') { cur.temp = 26; cur.fan = 5; }
          else { cur.temp = 22; cur.fan = 3; }
          paint();
        });
      })(presets[p]);
    }
    $('cl-save').addEventListener('click', function () {
      commit(); closeSheet(); toast('已保存：' + CLIMATE.temp + '°C · ' + CLIMATE.fan + ' 档');
    });
    $('cl-save-start').addEventListener('click', function () {
      commit(); closeSheet();
      setTimeout(function () { oneKeyStart(); }, 240);
    });
  }

'''
    if "function renderOneKey()" not in js:
        anchor = "  function openPinSheet() {"
        if js.count(anchor) != 1:
            raise SystemExit("climate patch failed: openPinSheet anchor")
        js = js.replace(anchor, block + anchor, 1)
        print("climate patch: one-key JS inserted")

    js = _replace_once(js,
        "  function updateCtrlState() {\n    renderCarState();",
        "  function updateCtrlState() {\n    renderCarState();\n    renderOneKey();",
        "renderCarState();\n    renderOneKey();", "state render hook")
    js = _replace_once(js,
        "    var res = await call('control', op, type, '{}');",
        "    var res = await sendControlCmd(op, type, label);",
        "sendControlCmd(op, type, label)", "runControl climate dispatch")
    js = _replace_once(js,
        "    $('tire-card').addEventListener('click', openTireSheet);",
        "    $('tire-card').addEventListener('click', openTireSheet);\n    $('onekey-main').addEventListener('click', oneKeyTapMain);\n    $('onekey-sec').addEventListener('click', oneKeyTapSec);\n    $('onekey-edit').addEventListener('click', openClimateSheet);\n    $('onekey-climate').addEventListener('click', openClimateSheet);",
        "$('onekey-main').addEventListener", "one-key bindings")
    js = _replace_once(js,
        "    $('onekey-edit').addEventListener('click', openClimateSheet);",
        "    $('onekey-edit').addEventListener('click', openClimateSheet);\n    $('onekey-climate').addEventListener('click', openClimateSheet);",
        "$('onekey-climate').addEventListener", "climate panel binding")

    with open(app, "w", encoding="utf-8") as f:
        f.write(js)
    print("climate patch: done")
