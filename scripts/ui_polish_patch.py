"""体验优化补丁（v0.0.0.54）。

1. 修复快捷「空调」按钮：runControl 改走 sendControlCmd（空调真正套用设定的温度/风量），
   非空调指令仍走 callControl 快速确认。
2. 控车完成后只刷新车况快照（refreshSnapshot），不再每次并发拉定位 + 车型接口。
3. （原生层）只读接口瞬时失败自动重试一次。
4. 冷启动先显示上次缓存的车况/定位（带「离线缓存 · 上次同步」提示），后台再刷新。
5. 同步上游 HQLINK_WEB 的「修改 / 重置服务安全码」功能：
   短信验证码 + 官方 resetPinCode 接口，成功后同步更新本机安全码。
   同步码（HQ1.）同时携带 VIN 与安全码，导入时校验同账号手机号后 4 位。
"""
import os
import shutil


def _rep(s, old, new, marker, name, count=None):
    if marker in s:
        print("polish patch: " + name + " already applied")
        return s
    c = s.count(old)
    if count is None:
        if c != 1:
            raise SystemExit("polish patch failed: %s count=%d" % (name, c))
    elif c != count:
        raise SystemExit("polish patch failed: %s count=%d expected=%d" % (name, c, count))
    print("polish patch: " + name)
    return s.replace(old, new)


def apply_ui_polish(web, resources):
    idx = os.path.join(web, "index.html")
    with open(idx, encoding="utf-8") as f:
        html = f.read()

    html = _rep(html,
        '        <button class="row tap" id="me-sync"><span>多设备同步登录</span><svg class="ic chev"><use href="#i-sliders"/></svg></button>\n',
        '        <button class="row tap" id="me-sync"><span>多设备同步登录</span><svg class="ic chev"><use href="#i-sliders"/></svg></button>\n'
        '        <button class="row tap" id="me-pw-reset"><span>重置安全码</span><b class="dim" id="me-pin-state">未设置</b></button>\n',
        'id="me-pw-reset"', "mine reset-pin row")
    html = _rep(html,
        '        <button class="row tap" id="prof-pw"><span>修改密码</span><svg class="ic chev"><use href="#i-key"/></svg></button>\n',
        '        <button class="row tap" id="prof-pw"><span>修改密码</span><svg class="ic chev"><use href="#i-key"/></svg></button>\n'
        '        <button class="row tap" id="prof-pw-reset"><span>重置安全码</span><b class="dim" id="prof-pin-state">未设置</b></button>\n',
        'id="prof-pw-reset"', "profile reset-pin row")
    with open(idx, "w", encoding="utf-8") as f:
        f.write(html)

    app = os.path.join(web, "app.js")
    with open(app, encoding="utf-8") as f:
        js = f.read()

    # ---- 1. 快捷空调按钮走 sendControlCmd；非空调走 callControl ----
    js = _rep(js,
        "    var res = await callControl(op, type, '{}', label);\n",
        "    var res = await sendControlCmd(op, type, label);\n",
        "var res = await sendControlCmd(op, type, label);", "runControl dispatch to sendControlCmd")
    js = _rep(js,
        "    return await call('control', op, type, '{}');\n",
        "    return await callControl(op, type, '{}', label);\n",
        "return await callControl(op, type, '{}', label);", "sendControlCmd fallback fast ack")

    # ---- 2. refreshSnapshot 轻量刷新 + 4. 冷启动缓存 ----
    refresh_all_end = """    applyVehicle(rs[2]);
    applySnapshot(rs[0]);
    applyLocation(rs[1]);
    if (manual) toast('已刷新');
  }
"""
    refresh_helpers = refresh_all_end + """
  /* 轻量刷新：控车完成后仅拉车况快照（定位/车型由 20 秒周期同步） */
  async function refreshSnapshot() {
    if (S.loading) return;
    S.loading = true;
    var r = await call('snapshot');
    S.loading = false;
    if (r && r.expired) return handleExpired();
    applySnapshot(r);
  }

  /* ---------------- 冷启动缓存：先显示上次车况 / 定位 ---------------- */
  var CACHE_SNAP_KEY = 'hqlink_cache_snap_v1';
  var CACHE_LOC_KEY = 'hqlink_cache_loc_v1';
  function saveCache(key, r) {
    if (!r || !r.ok || !r.body) return;
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), body: r.body })); } catch (e) {}
  }
  function readCache(key) {
    try {
      var c = JSON.parse(localStorage.getItem(key) || 'null');
      if (c && c.body && c.t) return c;
    } catch (e) {}
    return null;
  }
  function clearCache() {
    try { localStorage.removeItem(CACHE_SNAP_KEY); localStorage.removeItem(CACHE_LOC_KEY); } catch (e) {}
  }
  function applyCachedData() {
    var cs = readCache(CACHE_SNAP_KEY);
    if (!cs) return;
    applySnapshot({ ok: true, body: cs.body }, true, cs.t);
    var cl = readCache(CACHE_LOC_KEY);
    if (cl) applyLocation({ ok: true, body: cl.body }, true);
  }
"""
    js = _rep(js, refresh_all_end, refresh_helpers, "function refreshSnapshot()", "refreshSnapshot + cache helpers")

    js = _rep(js, "  function applySnapshot(r) {\n", "  function applySnapshot(r, fromCache, cacheTs) {\n",
              "function applySnapshot(r, fromCache, cacheTs)", "applySnapshot signature")
    js = _rep(js,
        "    var body;\n    try { body = JSON.parse(r.body); } catch (e) { $('s-upd').textContent = '数据解析失败'; return; }\n    var map = (body.result && body.result.mapData) || {};\n",
        "    var body;\n    try { body = JSON.parse(r.body); } catch (e) { $('s-upd').textContent = '数据解析失败'; return; }\n    if (!fromCache) saveCache(CACHE_SNAP_KEY, r);\n    var map = (body.result && body.result.mapData) || {};\n",
        "if (!fromCache) saveCache(CACHE_SNAP_KEY, r);", "applySnapshot cache write")
    js = _rep(js, "    if (tires.length === 4) {\n", "    if (!fromCache && tires.length === 4) {\n",
              "if (!fromCache && tires.length === 4)", "applySnapshot tpms guard")
    js = _rep(js, "    if (_openParts.length) hqNotifyOnce('parts_open',", "    if (!fromCache && _openParts.length) hqNotifyOnce('parts_open',",
              "if (!fromCache && _openParts.length) hqNotifyOnce", "applySnapshot parts guard")
    js = _rep(js,
        "    var ot = body.result && body.result.onlineTime;\n    $('s-upd').textContent = ot ? ('车辆数据更新于 ' + fmtTime(ot)) : '刚刚同步';\n",
        "    var ot = body.result && body.result.onlineTime;\n    if (fromCache) $('s-upd').textContent = '离线缓存 · 上次同步 ' + fmtTime(cacheTs || Date.now());\n    else $('s-upd').textContent = ot ? ('车辆数据更新于 ' + fmtTime(ot)) : '刚刚同步';\n",
        "离线缓存 · 上次同步", "applySnapshot cached time text")

    js = _rep(js, "  function applyLocation(r) {\n", "  function applyLocation(r, fromCache) {\n",
              "function applyLocation(r, fromCache)", "applyLocation signature")
    js = _rep(js,
        "    var b;\n    try { b = JSON.parse(r.body); } catch (e) { return; }\n    var l = b.location || {};\n",
        "    var b;\n    try { b = JSON.parse(r.body); } catch (e) { return; }\n    if (!fromCache) saveCache(CACHE_LOC_KEY, r);\n    var l = b.location || {};\n",
        "if (!fromCache) saveCache(CACHE_LOC_KEY, r);", "applyLocation cache write")

    js = _rep(js,
        "    switchTab('car');\n    refreshAll();\n",
        "    switchTab('car');\n    applyCachedData();\n    refreshAll();\n",
        "applyCachedData();", "enterApp cached prefill")
    js = _rep(js,
        "              list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' };\n  }\n",
        "              list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' };\n    clearCache();\n  }\n",
        "    clearCache();\n  }", "resetData clears cache")

    # ---- 2. 控车完成只刷新快照 ----
    js = _rep(js,
        "    }\n    refreshAll(false, true);\n  };\n  function callControl",
        "    }\n    refreshSnapshot();\n  };\n  function callControl",
        "refreshSnapshot();\n  };\n  function callControl", "controlResult snapshot refresh")
    old_timer = "      setTimeout(function () { refreshAll(false, true); }, 1200);\n"
    if "setTimeout(refreshSnapshot, 600);" not in js:
        if js.count(old_timer) != 6:
            raise SystemExit("polish patch failed: control refresh timers count=%d" % js.count(old_timer))
        js = js.replace(old_timer, "      setTimeout(refreshSnapshot, 600);\n")
        print("polish patch: control refresh timers -> refreshSnapshot")
    else:
        print("polish patch: control refresh timers already applied")

    # ---- 5. 同步码携带安全码与 VIN，导入校验手机尾号 ----
    js = _rep(js,
        "      '<p>红旗服务端同一账号只认最新一个登录令牌，在新设备上直接短信登录会把本机顶下线。用另一台设备扫码或粘贴下方同步码，即可与本机同时在线。</p>' +\n",
        "      '<p>同步登录态与已保存的服务安全码。红旗服务端同一账号只认最新一个登录令牌，在新设备上直接短信登录会把本机顶下线；用另一台设备扫码或粘贴下方同步码，即可与本机同时在线并直接控车。</p>' +\n",
        "同步登录态与已保存的服务安全码", "sync export copy")
    js = _rep(js,
        "      '<p class=\"sync-tip\">同步码等同于登录凭证，请勿发给他人；任一设备重新短信登录后需重新生成。</p>');\n",
        "      '<p class=\"sync-tip\">同步码包含登录凭证与安全码，请勿发给他人；任一设备重新短信登录或修改安全码后需重新生成。</p>');\n",
        "同步码包含登录凭证与安全码", "sync export tip")
    js = _rep(js,
        "      '<p>扫描另一台已登录红旗LINK的设备上的同步二维码，或粘贴同步码（HQ1. 开头）。导入后无需短信验证即可直接使用，且不会把原设备顶下线。</p>' +\n",
        "      '<p>扫描另一台已登录红旗LINK的设备上的同步二维码，或粘贴同步码（HQ1. 开头）。导入后无需短信验证即可直接使用，并同步登录态与安全码，且不会把原设备顶下线。</p>' +\n",
        "并同步登录态与安全码", "sync import copy")
    js = _rep(js,
        "      '<textarea id=\"sync-in\" class=\"sync-box\" placeholder=\"在此粘贴同步码\"></textarea>' +\n      '<button class=\"btn primary\" id=\"sync-apply\">导入并登录</button>');\n",
        "      '<textarea id=\"sync-in\" class=\"sync-box\" placeholder=\"在此粘贴同步码\"></textarea>' +\n"
        "      '<div class=\"field\"><input id=\"sync-tail\" type=\"tel\" inputmode=\"numeric\" maxlength=\"4\" placeholder=\"同账号手机号后 4 位\" autocomplete=\"off\"></div>' +\n"
        "      '<p class=\"sync-tip\">导入前需验证同步码所属账号的手机尾号（后 4 位）。</p>' +\n"
        "      '<button class=\"btn primary\" id=\"sync-apply\">验证并导入登录</button>');\n",
        'id="sync-tail"', "sync import tail field")
    js = _rep(js,
        "      if (r && r.ok && r.text) {\n        if ($('sync-in')) $('sync-in').value = r.text.trim();\n        applySyncCode();\n      } else if (r && r.msg) {\n",
        "      if (r && r.ok && r.text) {\n        if ($('sync-in')) $('sync-in').value = r.text.trim();\n        toast('已识别同步码，请输入同账号手机号后 4 位');\n        if ($('sync-tail')) { try { $('sync-tail').focus(); } catch (e) {} }\n      } else if (r && r.msg) {\n",
        "已识别同步码，请输入同账号手机号后 4 位", "sync qr tail prompt")
    js = _rep(js,
        "    if (!v) { toast('请先粘贴同步码'); return; }\n"
        "    var r = null;\n"
        "    try { r = JSON.parse(await call('importSession', v)); } catch (e) { r = { ok: false, msg: '同步码无效' }; }\n"
        "    if (!r || !r.ok) { toast((r && r.msg) || '同步码无效'); return; }\n",
        "    if (!v) { toast('请先粘贴同步码'); return; }\n"
        "    var tailEl = $('sync-tail');\n"
        "    var tail = (tailEl && tailEl.value ? tailEl.value : '').replace(/\\D/g, '').trim();\n"
        "    if (tail.length !== 4) {\n"
        "      toast('请输入同账号手机号后 4 位');\n"
        "      if (tailEl) { try { tailEl.focus(); } catch (e) {} }\n"
        "      return;\n"
        "    }\n"
        "    var r = null;\n"
        "    try { r = JSON.parse(await call('importSession', v, tail)); } catch (e) { r = { ok: false, msg: '同步码无效' }; }\n"
        "    if (!r || !r.ok) {\n"
        "      toast((r && r.msg) || '同步码无效');\n"
        "      if (tailEl) { try { tailEl.focus(); if (tailEl.select) tailEl.select(); } catch (e) {} }\n"
        "      return;\n"
        "    }\n",
        "var tailEl = $('sync-tail');", "sync apply tail check")
    js = _rep(js,
        "    S.avatar = r.avatar || '';\n"
        "    S.bio = r.bio || '';\n"
        "    closeSheet();\n"
        "    lerr('');\n"
        "    toast('登录态已同步');\n",
        "    S.avatar = r.avatar || '';\n"
        "    S.bio = r.bio || '';\n"
        "    S.pin = r.pin || '';\n"
        "    updatePinState();\n"
        "    closeSheet();\n"
        "    lerr('');\n"
        "    toast(S.pin ? '登录态与安全码已同步' : '登录态已同步，请填写安全码');\n",
        "登录态与安全码已同步", "sync apply pin adoption")

    # ---- 5. 安全码修改 / 重置（官方短信验证码 + resetPinCode） ----
    pin_helpers = """  /* ---------------- 服务安全码（官方短信验证码 + resetPinCode） ---------------- */
  var pinFlow = { timer: null, left: 0, busy: false };
  function stopPinFlowTimer() { if (pinFlow.timer) { clearInterval(pinFlow.timer); pinFlow.timer = null; } }
  function resetPinFlow() { stopPinFlowTimer(); pinFlow.left = 0; pinFlow.busy = false; }
  function tickPinCodeBtn() {
    var btn = $('pin-code-btn');
    if (!btn) return;
    if (pinFlow.busy) { btn.disabled = true; btn.textContent = '发送中…'; return; }
    if (pinFlow.left > 0) { btn.disabled = true; btn.textContent = pinFlow.left + 's 后重发'; return; }
    btn.disabled = false;
    btn.textContent = '获取验证码';
  }
  function startPinCountdown(sec) {
    pinFlow.left = sec;
    stopPinFlowTimer();
    tickPinCodeBtn();
    pinFlow.timer = setInterval(function () {
      pinFlow.left--;
      tickPinCodeBtn();
      if (pinFlow.left <= 0) { stopPinFlowTimer(); tickPinCodeBtn(); }
    }, 1000);
  }
  async function sendPinCodeBySms() {
    if (pinFlow.busy) return;
    if (!S.phone || !/^1[3-9]\\d{9}$/.test(S.phone)) { toast('当前账号缺少绑定手机号，请重新登录后再试'); return; }
    pinFlow.busy = true;
    tickPinCodeBtn();
    var r = await call('sendPinCode');
    pinFlow.busy = false;
    if (r && r.ok) {
      startPinCountdown(60);
      toast('验证码已发送至 ' + maskPhone(S.phone));
      var ci = $('pw-code') || $('pin-reset-code');
      if (ci) setTimeout(function () { try { ci.focus(); } catch (e) {} }, 120);
    } else {
      tickPinCodeBtn();
      if (r && r.expired) { handleExpired(); return; }
      toast((r && r.msg) || '验证码发送失败，请稍后重试');
    }
  }
  function updatePinState() {
    var a = $('me-pin-state'); if (a) a.textContent = S.pin ? '已保存' : '未设置';
    var b = $('prof-pin-state'); if (b) b.textContent = S.pin ? '已保存' : '未设置';
  }
  function finishOfficialPinChange(newPin, okMsg) {
    S.pin = newPin;
    try { N.setPin(newPin); } catch (e) {}
    updatePinState();
    closeSheet();
    toast(okMsg);
  }

"""
    js = _rep(js,
        "  /* ---------------- 弹层 ---------------- */\n",
        pin_helpers + "  /* ---------------- 弹层 ---------------- */\n",
        "function sendPinCodeBySms()", "pin reset helpers")

    js = _rep(js,
        "  function openSheet(html) {\n    clearTimeout(sheetHideTimer);\n",
        "  function openSheet(html) {\n    resetPinFlow();\n    clearTimeout(sheetHideTimer);\n",
        "resetPinFlow();\n    clearTimeout(sheetHideTimer);", "openSheet resets pin timer")
    js = _rep(js,
        "  function closeSheet() {\n    var m = $('sheet-mask');\n",
        "  function closeSheet() {\n    stopPinFlowTimer();\n    pinFlow.left = 0;\n    var m = $('sheet-mask');\n",
        "stopPinFlowTimer();\n    pinFlow.left = 0;", "closeSheet stops pin timer")
    js = _rep(js,
        "    var ppt = $('prof-phone-t'); if (ppt) ppt.textContent = S.phone ? maskPhone(S.phone) : '未绑定';\n    var cur = document.querySelector('.page.active');\n",
        "    var ppt = $('prof-phone-t'); if (ppt) ppt.textContent = S.phone ? maskPhone(S.phone) : '未绑定';\n    updatePinState();\n    var cur = document.querySelector('.page.active');\n",
        "updatePinState();\n    var cur = document.querySelector", "applyIdentity pin state")

    old_pin_sheet = """  function openPinSheet() {
    openSheet('<h3>修改服务安全密码</h3><p>控车时需要验证的 6 位服务安全密码，与您在官方「红旗智联」中设置的一致。</p>' +
      '<div class="field"><input id="sheet-pin" type="tel" inputmode="numeric" maxlength="6" placeholder="6 位服务安全密码"></div>' +
      '<button class="btn primary" id="sheet-pin-save">保存</button>');
    $('sheet-pin').value = S.pin || '';
    $('sheet-pin-save').addEventListener('click', function () {
      var v = $('sheet-pin').value.replace(/\\D/g, '').trim();
      if (v.length !== 6) { toast('请输入 6 位服务安全密码'); return; }
      S.pin = v;
      try { N.setPin(v); } catch (e) {}
      closeSheet();
      toast('服务安全密码已更新');
    });
  }

  function openPwSheet() {
    openSheet('<h3>修改密码</h3><p>修改控车服务安全密码（6 位数字），每次远程控制时校验。</p>' +
      '<div class="field"><input id="pw-old" type="tel" inputmode="numeric" maxlength="6" placeholder="当前密码（未设置可留空）"></div>' +
      '<div class="field"><input id="pw-new" type="tel" inputmode="numeric" maxlength="6" placeholder="新密码（6 位数字）"></div>' +
      '<div class="field"><input id="pw-new2" type="tel" inputmode="numeric" maxlength="6" placeholder="再次输入新密码"></div>' +
      '<button class="btn primary" id="pw-save">确认修改</button>');
    $('pw-save').addEventListener('click', function () {
      var oldv = $('pw-old').value.replace(/\\D/g, '').trim();
      var nv = $('pw-new').value.replace(/\\D/g, '').trim();
      var nv2 = $('pw-new2').value.replace(/\\D/g, '').trim();
      if (S.pin && oldv !== S.pin) { toast('当前密码不正确'); return; }
      if (nv.length !== 6) { toast('请输入 6 位新密码'); return; }
      if (nv !== nv2) { toast('两次输入的新密码不一致'); return; }
      S.pin = nv;
      try { N.setPin(nv); } catch (e) {}
      closeSheet();
      toast('密码已修改');
    });
  }
"""
    new_pin_sheet = """  function openPinSheet() {
    openSheet('<h3>填写服务安全密码</h3><p>控车时需要验证的 6 位服务安全密码，请填写您本人在官方「红旗智联」中设置的那一个。</p>' +
      '<div class="field"><input id="sheet-pin" type="tel" inputmode="numeric" maxlength="6" placeholder="6 位服务安全密码"></div>' +
      '<button class="btn primary" id="sheet-pin-save">保存</button>' +
      '<button class="btn ghost" id="sheet-pin-reset">忘记安全码？通过短信重置</button>');
    $('sheet-pin').value = S.pin || '';
    $('sheet-pin-save').addEventListener('click', function () {
      var v = $('sheet-pin').value.replace(/\\D/g, '').trim();
      if (v.length !== 6) { toast('请输入 6 位服务安全密码'); return; }
      S.pin = v;
      try { N.setPin(v); } catch (e) {}
      updatePinState();
      closeSheet();
      toast('服务安全密码已保存');
    });
    $('sheet-pin-reset').addEventListener('click', function () {
      closeSheet();
      setTimeout(openPinResetSheet, 240);
    });
  }

  function openPwSheet() {
    openSheet('<h3>修改安全码</h3><p>将同步修改官方「红旗智联」的 6 位控车服务安全密码。短信验证码会发送至绑定手机号 ' + esc(S.phone ? maskPhone(S.phone) : '（未绑定）') + '。</p>' +
      '<div class="field"><input id="pw-old" type="tel" inputmode="numeric" maxlength="6" placeholder="当前安全码（本机未保存可留空）"></div>' +
      '<div class="field"><input id="pw-new" type="tel" inputmode="numeric" maxlength="6" placeholder="新安全码（6 位数字）"></div>' +
      '<div class="field"><input id="pw-new2" type="tel" inputmode="numeric" maxlength="6" placeholder="再次输入新安全码"></div>' +
      '<div class="field"><input id="pw-code" type="tel" inputmode="numeric" maxlength="6" placeholder="短信验证码"><button type="button" class="field-code" id="pin-code-btn">获取验证码</button></div>' +
      '<button class="btn primary" id="pw-save">同步修改官方安全码</button>' +
      '<button class="btn ghost" id="pw-reset-link">忘记当前安全码？通过短信重置</button>');
    $('pin-code-btn').addEventListener('click', sendPinCodeBySms);
    $('pw-reset-link').addEventListener('click', function () {
      closeSheet();
      setTimeout(openPinResetSheet, 240);
    });
    var saveBtn = $('pw-save');
    saveBtn.addEventListener('click', function () {
      if (saveBtn.disabled) return;
      var oldv = $('pw-old').value.replace(/\\D/g, '').trim();
      var nv = $('pw-new').value.replace(/\\D/g, '').trim();
      var nv2 = $('pw-new2').value.replace(/\\D/g, '').trim();
      var code = $('pw-code').value.replace(/\\D/g, '').trim();
      if (S.pin && oldv !== S.pin) { toast('当前安全码不正确，如已忘记请点「忘记当前安全码」'); return; }
      if (nv.length !== 6) { toast('请输入 6 位新安全码'); return; }
      if (nv !== nv2) { toast('两次输入的新安全码不一致'); return; }
      if (code.length < 4) { toast('请输入短信验证码'); return; }
      saveBtn.disabled = true;
      saveBtn.textContent = '同步官方中…';
      call('resetOfficialPin', code, nv).then(function (r) {
        if (r && r.ok) { finishOfficialPinChange(nv, '安全码已修改并同步官方'); return; }
        saveBtn.disabled = false;
        saveBtn.textContent = '同步修改官方安全码';
        if (r && r.expired) { handleExpired(); return; }
        toast((r && r.msg) || '修改失败，请稍后重试');
      });
    });
  }

  function openPinResetSheet() {
    openSheet('<h3>重置安全码</h3><p>通过绑定手机号 ' + esc(S.phone ? maskPhone(S.phone) : '（未绑定）') + ' 接收短信验证码，直接在官方「红旗智联」重置 6 位服务安全密码；成功后本机保存的安全码会同步更新。</p>' +
      '<div class="field"><input id="pin-reset-code" type="tel" inputmode="numeric" maxlength="6" placeholder="短信验证码"><button type="button" class="field-code" id="pin-code-btn">获取验证码</button></div>' +
      '<div class="field"><input id="pin-reset-new" type="tel" inputmode="numeric" maxlength="6" placeholder="新的 6 位安全码"></div>' +
      '<div class="field"><input id="pin-reset-new2" type="tel" inputmode="numeric" maxlength="6" placeholder="再次输入新安全码"></div>' +
      '<p class="sync-tip">请确保该手机号能接收官方短信；重置后官方 App 与本机均使用新的安全码控车。</p>' +
      '<button class="btn primary" id="pin-reset-confirm">确认重置官方安全码</button>' +
      '<button class="btn ghost" id="pin-reset-cancel">取消</button>');
    $('pin-code-btn').addEventListener('click', sendPinCodeBySms);
    $('pin-reset-cancel').addEventListener('click', closeSheet);
    var resetBtn = $('pin-reset-confirm');
    resetBtn.addEventListener('click', function () {
      if (resetBtn.disabled) return;
      var code = $('pin-reset-code').value.replace(/\\D/g, '').trim();
      var nv = $('pin-reset-new').value.replace(/\\D/g, '').trim();
      var nv2 = $('pin-reset-new2').value.replace(/\\D/g, '').trim();
      if (code.length < 4) { toast('请输入短信验证码'); return; }
      if (nv.length !== 6) { toast('请输入 6 位新安全码'); return; }
      if (nv !== nv2) { toast('两次输入的新安全码不一致'); return; }
      resetBtn.disabled = true;
      resetBtn.textContent = '正在同步官方…';
      call('resetOfficialPin', code, nv).then(function (r) {
        if (r && r.ok) { finishOfficialPinChange(nv, '官方安全码已重置，本机已同步'); return; }
        resetBtn.disabled = false;
        resetBtn.textContent = '确认重置官方安全码';
        if (r && r.expired) { handleExpired(); return; }
        toast((r && r.msg) || '重置失败，请稍后重试');
      });
    });
  }
"""
    js = _rep(js, old_pin_sheet, new_pin_sheet, "function openPinResetSheet()", "pin modify/reset sheets")

    js = _rep(js,
        "      S.loggedIn = false; S.nickName = ''; S.aid = ''; S.avatar = ''; S.bio = '';\n      closeSheet();\n      showLogin();\n",
        "      S.loggedIn = false; S.nickName = ''; S.aid = ''; S.avatar = ''; S.bio = '';\n      clearCache();\n      closeSheet();\n      showLogin();\n",
        "clearCache();\n      closeSheet();", "logout clears cache")
    js = _rep(js,
        "    $('prof-pw').addEventListener('click', openPwSheet);\n",
        "    $('prof-pw').addEventListener('click', openPwSheet);\n"
        "    if ($('me-pw-reset')) $('me-pw-reset').addEventListener('click', openPinResetSheet);\n"
        "    if ($('prof-pw-reset')) $('prof-pw-reset').addEventListener('click', openPinResetSheet);\n",
        "$('me-pw-reset').addEventListener('click', openPinResetSheet);", "reset-pin row bindings")

    with open(app, "w", encoding="utf-8") as f:
        f.write(js)

    # ---- CSS: 验证码按钮样式 ----
    css_extra = ".field .field-code{flex:none;height:36px;padding:0 12px;border-radius:12px;border:1px solid rgba(216,35,47,.18);background:rgba(216,35,47,.08);color:var(--red);font-family:inherit;font-size:12.5px;font-weight:700;letter-spacing:0;white-space:nowrap}\n.field .field-code:active{transform:scale(.96)}\n.field .field-code:disabled{opacity:.6;color:var(--ink3);background:rgba(15,30,60,.06);border-color:rgba(15,30,60,.08)}\n"
    master = os.path.join(resources, "ui-modern.css")
    with open(master, encoding="utf-8") as f:
        ms = f.read()
    if ".field .field-code" not in ms:
        with open(master, "a", encoding="utf-8") as f:
            f.write(css_extra)
    shutil.copyfile(master, os.path.join(web, "ui-modern.css"))
    print("polish patch: done")
