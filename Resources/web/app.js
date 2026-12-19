/* ============================================================
   红旗LINK 0.0.0.15 · 前端逻辑（WebView 内运行，经 HQ 桥调用原生）
   新增：车型配置驱动远控 / 3D 车模实时状态 / 车内视角 / 驾驶数据与历史行程
   ============================================================ */
(function () {
  'use strict';

  var N = window.HQ;

  window.addEventListener('error', function (e) {
    try { console.log('JSERR ' + e.message + ' @' + e.lineno + ':' + e.colno); } catch (_) {}
  });

  function $(id) { return document.getElementById(id); }

  /* ---------------- 桥接 Promise ---------------- */
  var seq = 0;
  var pending = {};
  window.__native = function (id, payload) {
    var f = pending[id];
    if (f) { delete pending[id]; f(payload); }
  };
  function call(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (resolve) {
      var id = 'cb' + (++seq);
      pending[id] = resolve;
      try { N[method].apply(N, args.concat([id])); }
      catch (e) { resolve({ ok: false, msg: '调用失败：' + e }); }
    });
  }

  /* ---------------- 控车加速：快速确认 + 后台回传最终结果 ---------------- */
  var ctrlWait = {};
  window.__controlResult = function (id, payload) {
    var w = ctrlWait[id];
    delete ctrlWait[id];
    if (!payload) return;
    var label = (w && w.label) || '指令';
    if (payload.state === 'FAILED') {
      S.opt = {};
      toast('✗ ' + label + ' 失败：' + (payload.msg || '请稍后重试'));
    } else if (payload.state === 'IN_PROGRESS') {
      S.opt = {};
      toast(label + '：' + (payload.msg || '指令已下发，车辆长时间无响应'));
    }
    refreshSnapshot();
  };
  function callControl(op, type, ext, label) {
    return new Promise(function (resolve) {
      var id = 'cb' + (++seq);
      pending[id] = resolve;
      ctrlWait[id] = { label: label || '指令', type: type, op: op };
      try { N.controlFast(op, type, ext || '{}', id); }
      catch (e) { delete pending[id]; delete ctrlWait[id]; resolve({ ok: false, msg: '调用失败：' + e }); }
    });
  }

  /* ---------------- 全局状态 ---------------- */
  var S = {
    loggedIn: false, phone: '', nickName: '', bio: '', aid: '', hqAid: '', vin: '', pin: '', version: '0.0.0.16', avatar: '', paint: 'silver', paintOpen: true, mode3d: false, modePano: false, carMode: '2d', modeOpen: false,
    snap: null, loc: null, locAddr: '', locFull: '', locTitle: '', vehicle: null, plate: '', drive: null, park: null, tires: [],
    parkPhotos: [], parkLoaded: false, parkLoading: false, parkLightbox: -1, parkDiag: null, parkExpDiag: '',
    loading: false, capInfo: null, capsKey: '', parts: null, car3d: null, mirrorFolded: false, locked: true, ctrlRecent: {},
    engineOn: false, acOn: false, hostHeat: false, viceHeat: false, driverVent: false, passengerVent: false, mirrorHeat: false, mirrorHeatUntil: 0, sunshadeOpen: false,
    profOpen: false, archiveOpen: false, sosOpen: false, mapOpen: false, apptOpen: false, rightsOpen: false, recordsOpen: false, planOpen: false, opt: {}, sheetOpen: false, updating: false, cloudSyncing: false,
    svcCity: null, svcDealer: null, svcPlan: null, svcPickup: null,
    rec: { data: {}, loading: {}, error: {}, loadedAt: {}, pending: {} },
    appt: { projects: [], pickup: false, dateIdx: -1, time: '', name: '', phone: '', dates: [], slots: [], dealers: [], dealer: null, city: null, loading: false, error: '', vehicleNumber: '', submitting: false },
    rightsTab: 'warranty', recordsTab: 'book',
    drv: { open: false, loaded: false, period: 'all', hist: null, week: null, month: null, year: null,
           list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' }
  };

  /* ============================================================
     一、车型配置 → 远控能力矩阵
     ============================================================ */
  var CTRL_CATALOG = [
    { key: 'LOCK', group: '门锁与车身', name: '车锁', icon: 'i-lock', items: [
      { label: '解锁', icon: 'i-unlock', op: 'UNLOCK', type: 'LOCK' },
      { label: '锁车', icon: 'i-lock', op: 'LOCK', type: 'LOCK' }
    ]},
    { key: 'FIND', group: '门锁与车身', name: '寻车闪灯', icon: 'i-bell', items: [
      { label: '寻车', icon: 'i-bell', op: 'OPEN', type: 'FIND_VEHICLE' },
      { label: '闪灯', icon: 'i-zap', op: 'OPEN', type: 'LIGHT_FLASH' }
    ]},
    { key: 'TRUNK', group: '门锁与车身', name: '后备箱', icon: 'i-trunk', items: [
      { label: '后备箱', icon: 'i-trunk', op: 'OPEN', type: 'TRUNK', toggle: true }
    ]},
    { key: 'WINDOW', group: '门锁与车身', name: '车窗', icon: 'i-window', items: [
      { label: '车窗', icon: 'i-window', op: 'OPEN', type: 'WINDOW', toggle: true }
    ]},
    { key: 'SUNROOF', group: '门锁与车身', name: '天窗', icon: 'i-sunroof', items: [
      { label: '天窗', icon: 'i-sunroof', op: 'OPEN', type: 'SUNROOF', toggle: true }
    ]},
    { key: 'SUNSHADE', group: '门锁与车身', name: '遮阳帘', icon: 'i-sun', items: [
      { label: '遮阳帘', icon: 'i-sun', op: 'OPEN', type: 'SUNSHADE_SWITCH', toggle: true }
    ]},
    { key: 'AC', group: '空调与空气', name: '空调', icon: 'i-ac', items: [
      { label: '空调', icon: 'i-ac', op: 'OPEN', type: 'AC_CONTROL', toggle: true },
      { label: '急速升温', icon: 'i-fire', op: 'OPEN', type: 'RAPID_HEATING' },
      { label: '急速降温', icon: 'i-wind', op: 'OPEN', type: 'RAPID_COOLING' }
    ]},
    { key: 'AIR', group: '空调与空气', name: '空气净化', icon: 'i-wind', items: [
      { label: '空气净化', icon: 'i-wind', op: 'OPEN', type: 'AIR_PURIFICATION' },
      { label: '自然通风', icon: 'i-wind', op: 'OPEN', type: 'NATURAL_VENTILATION' },
      { label: '前挡除雾', icon: 'i-wind', op: 'OPEN', type: 'AC_DEFROST' },
      { label: '车内灯', icon: 'i-bulb', op: 'OPEN', type: 'INTERIORLIGHTS' }
    ]},
    { key: 'SEAT', group: '座椅与舒适', name: '座椅舒适', icon: 'i-seat', items: [
      { label: '主驾加热', icon: 'i-seat', op: 'OPEN', type: 'HOSTSEAT_HEAT', toggle: true },
      { label: '主驾通风', icon: 'i-wind', op: 'OPEN', type: 'DRIVER_SEAT_VENTILATION', toggle: true },
      { label: '副驾加热', icon: 'i-seat', op: 'OPEN', type: 'VICESEAT_HEAT', toggle: true },
      { label: '副驾通风', icon: 'i-wind', op: 'OPEN', type: 'PASSENGER_SEAT_VENTILATION', toggle: true }
    ]},
    { key: 'MIRROR', group: '座椅与舒适', name: '后视镜加热', icon: 'i-mirror', items: [
      { label: '后视镜加热', icon: 'i-mirror', op: 'OPEN', type: 'EXTERNAL_REARVIEW_MIRROR_HEATING' }
    ]},
    { key: 'ENGINE', group: '车辆与安全', name: '远程启动', icon: 'i-power', items: [
      { label: '远程启动', icon: 'i-power', op: 'OPEN', type: 'ENGINE', toggle: true }
    ]},
    { key: 'SENTRY', group: '车辆与安全', name: '哨兵模式', icon: 'i-shield', items: [
      { label: '哨兵开启', icon: 'i-shield', op: 'OPEN', type: 'SENTRY_MODE' },
      { label: '哨兵关闭', icon: 'i-shield', op: 'CLOSE', type: 'SENTRY_MODE' }
    ]},
    { key: 'FRAGRANCE', group: '车辆与安全', name: '座舱香氛', icon: 'i-spray', items: [
      { label: '香氛开启', icon: 'i-spray', op: 'OPEN', type: 'FRAGRANCE_SWITCH' },
      { label: '香氛关闭', icon: 'i-spray', op: 'CLOSE', type: 'FRAGRANCE_SWITCH' }
    ]}
  ];

  function catByKey(k) {
    for (var i = 0; i < CTRL_CATALOG.length; i++) if (CTRL_CATALOG[i].key === k) return CTRL_CATALOG[i];
    return null;
  }

  /* 同一功能类别下的细分动作也要按车型裁剪：老款 H5 无座椅通风 / 急速温控 */
  var CAP_HIDDEN = [];
  try { CAP_HIDDEN = JSON.parse(localStorage.getItem('hqlink_cap_hidden') || '[]'); if (!Array.isArray(CAP_HIDDEN)) CAP_HIDDEN = []; } catch (e) { CAP_HIDDEN = []; }
  var CAP_SIGNALS = {
    LOCK: ['V143', 'V173', 'V172', 'V174'],
    WINDOW: ['V145', 'V146', 'V147', 'V148'],
    SUNROOF: ['V149'],
    TRUNK: ['V002'],
    AC_CONTROL: ['V046'],
    ENGINE: ['P001', 'V399', 'V400', 'V059'],
    HOSTSEAT_HEAT: ['V317'], VICESEAT_HEAT: ['V316'],
    DRIVER_SEAT_VENTILATION: ['V573'], PASSENGER_SEAT_VENTILATION: ['V574'],
    EXTERNAL_REARVIEW_MIRROR_HEATING: ['V504', 'V505']
  };
  function capSignalOk(t) {
    var ks = S.snapKeys;
    if (!ks || ks.length < 15) return true;
    if (t === 'UNLOCK') t = 'LOCK';
    if (t === 'FIND_VEHICLE' || t === 'LIGHT_FLASH') return true;
    var need = CAP_SIGNALS[t];
    if (!need) return false;
    for (var i = 0; i < need.length; i++) if (ks.indexOf(need[i]) >= 0) return true;
    return false;
  }
  function capHideType(t, label) {
    if (!t) return;
    if (CAP_HIDDEN.indexOf(t) < 0) CAP_HIDDEN.push(t);
    try { localStorage.setItem('hqlink_cap_hidden', JSON.stringify(CAP_HIDDEN)); } catch (e) {}
    S.capsKey = '';
    if (S.vehicle) S.capInfo = resolveCapabilities(S.vehicle);
    buildCtrl();
    updateCtrlState();
  }
  function itemSupported(it, info) {
    if (!info) return true;
    var t = it && it.type;
    var _cs = (window.HQ_CAP_TYPES && window.HQ_CAP_TYPES.length) ? window.HQ_CAP_TYPES : null;
    if (_cs) return _cs.indexOf(t) >= 0;
    if (CAP_HIDDEN.indexOf(t) >= 0) return false;
    if (!capSignalOk(t)) return false;
    var isH5Old = String(info.series || '').toUpperCase().indexOf('H5') === 0 && info.year && info.year <= 2019;
    if (!isH5Old) return true;
    if (t === 'DRIVER_SEAT_VENTILATION' || t === 'PASSENGER_SEAT_VENTILATION') {
      return String(info.trim || '').indexOf('御动') >= 0;
    }
    if (t === 'RAPID_HEATING' || t === 'RAPID_COOLING') return false;
    return true;
  }

  function capBase() { return ['LOCK', 'FIND', 'TRUNK', 'WINDOW', 'AC', 'ENGINE']; }

  /**
   * 按车辆档案（车系 / 年款 / 款型 / 能源类型）解析该车配备的远控能力。
   * 依据公开车型配置表整理（天窗 / 座椅加热通风 / 后视镜加热 / 空气净化 / 哨兵 / 香氛等），
   * 未收录车型回退到「基础配置」，只显示最通用且不会误触发的功能。
   */
  function resolveCapabilities(vi) {
    vi = vi || {};
    var rawSeries = String(vi.seriesName || '');
    var series = rawSeries.toUpperCase().replace(/\s+/g, '');
    var model = String(vi.modelShortName || vi.tdsModelName || '');
    var trim = shortTrim(model);
    var ym = String(vi.modelYear || '').match(/(\d{2,4})/);
    var year = ym ? parseInt(ym[1], 10) : 0;
    if (year && year < 100) year += 2000;
    var energy = String(vi.vehicleEnergyType || '').toUpperCase();
    var isNEV = !!vi.isNewEnergyVehicle || energy === 'EV' || energy === 'PHEV' || energy === 'EREV';
    var feats = {};
    function addAll(arr) { for (var i = 0; i < arr.length; i++) feats[arr[i]] = true; }
    addAll(capBase());
    var matched = true, ruleName = '';

    if (series.indexOf('H5') === 0) {
      if (year && year <= 2019) {
        if (trim.indexOf('型动') >= 0) {
          ruleName = 'H5 2019 型动版';
        } else {
          addAll(['SUNROOF', 'SEAT', 'MIRROR']);
          ruleName = 'H5 2019 ' + (trim || '智联');
        }
      } else if (year >= 2022) {
        addAll(['SUNROOF', 'SUNSHADE', 'SEAT', 'MIRROR', 'AIR']);
        ruleName = 'H5 ' + (year || '新款');
      } else {
        addAll(['SUNROOF', 'SUNSHADE', 'SEAT', 'MIRROR']);
        ruleName = 'H5 ' + (year || '');
      }
    } else if (series.indexOf('HS5') === 0) {
      addAll(['SUNROOF', 'SUNSHADE', 'SEAT', 'MIRROR', 'AIR']);
      if (year >= 2023) addAll(['SENTRY']);
      ruleName = 'HS5 ' + (year || '');
    } else if (series.indexOf('HS7') === 0 || series.indexOf('H9') === 0) {
      addAll(['SUNROOF', 'SUNSHADE', 'SEAT', 'MIRROR', 'AIR']);
      if (series.indexOf('H9') === 0) addAll(['FRAGRANCE']);
      if (year >= 2022) addAll(['SENTRY']);
      ruleName = (series.indexOf('H9') === 0 ? 'H9 ' : 'HS7 ') + (year || '');
    } else if (series.indexOf('HS3') === 0 || series.indexOf('H6') === 0) {
      addAll(['SUNROOF', 'SUNSHADE', 'SEAT', 'MIRROR', 'AIR']);
      ruleName = (series.indexOf('HS3') === 0 ? 'HS3 ' : 'H6 ') + (year || '');
    } else if (isNEV) {
      addAll(['SUNROOF', 'SUNSHADE', 'SEAT', 'MIRROR', 'AIR']);
      if (series.indexOf('E-HS9') === 0 || series.indexOf('EHS9') === 0 || series.indexOf('EH7') === 0 || series.indexOf('天工') >= 0) addAll(['FRAGRANCE']);
      ruleName = (rawSeries || '新能源车型') + ' ' + (year || '');
    } else {
      matched = false;
      ruleName = '基础配置（未收录该车型）';
    }
    if (!feats.SUNSHADE) delete feats.SUNSHADE;
    if (!feats.SUNROOF) delete feats.SUNSHADE;

    var supported = [], hidden = [];
    for (var i = 0; i < CTRL_CATALOG.length; i++) {
      var c = CTRL_CATALOG[i];
      if (feats[c.key]) supported.push(c.key); else hidden.push(c.key);
    }
    var _caps = (window.HQ_CAP_TYPES && window.HQ_CAP_TYPES.length) ? window.HQ_CAP_TYPES : null;
    if (_caps) {
      for (var _ci = 0; _ci < CTRL_CATALOG.length; _ci++) {
        var _c = CTRL_CATALOG[_ci], _ok = false;
        for (var _ii = 0; _ii < _c.items.length; _ii++) if (_caps.indexOf(_c.items[_ii].type) >= 0) { _ok = true; break; }
        if (_ok) feats[_c.key] = true; else delete feats[_c.key];
      }
      supported = []; hidden = [];
      for (var _cj = 0; _cj < CTRL_CATALOG.length; _cj++) {
        var _c2 = CTRL_CATALOG[_cj];
        if (feats[_c2.key]) supported.push(_c2.key); else hidden.push(_c2.key);
      }
      matched = true;
      ruleName = '官方数据（' + _caps.length + ' 项）';
    }
    if (CAP_HIDDEN.length) {
      for (var _hi = 0; _hi < CTRL_CATALOG.length; _hi++) {
        var _hc = CTRL_CATALOG[_hi], _any = false;
        for (var _hj = 0; _hj < _hc.items.length; _hj++) if (CAP_HIDDEN.indexOf(_hc.items[_hj].type) < 0) { _any = true; break; }
        if (!_any) delete feats[_hc.key];
      }
      supported = []; hidden = [];
      for (var _hk = 0; _hk < CTRL_CATALOG.length; _hk++) {
        var _hc2 = CTRL_CATALOG[_hk];
        if (feats[_hc2.key]) supported.push(_hc2.key); else hidden.push(_hc2.key);
      }
    }
    if (S.snapKeys && S.snapKeys.length >= 15) {
      for (var _si = 0; _si < CTRL_CATALOG.length; _si++) {
        var _sc = CTRL_CATALOG[_si], _sany = false;
        for (var _sj = 0; _sj < _sc.items.length; _sj++) if (capSignalOk(_sc.items[_sj].type)) { _sany = true; break; }
        if (!_sany) delete feats[_sc.key];
      }
      supported = []; hidden = [];
      for (var _sk = 0; _sk < CTRL_CATALOG.length; _sk++) {
        var _sc2 = CTRL_CATALOG[_sk];
        if (feats[_sc2.key]) supported.push(_sc2.key); else hidden.push(_sc2.key);
      }
    }
    var label = rawSeries || '红旗';
    if (year) label += ' · ' + year + '年型';
    if (trim) label += ' ' + trim;
    var energyTxt = isNEV ? (energy === 'PHEV' || energy === 'EREV' ? '插电混动' : '纯电') : (energy === 'FUEL' ? '燃油' : '');
    return { features: feats, supported: supported, hidden: hidden, matched: matched,
             ruleName: ruleName, label: label, energyTxt: energyTxt, year: year, trim: trim, series: rawSeries };
  }

  /* ---------------- 常用快捷控件（由能力矩阵生成） ---------------- */
  function quickFor(features) {
    var q = [];
    function push(key, idx, extra) {
      if (!features[key]) return;
      var items = catByKey(key).items;
      if (idx < 0) { for (var j = 0; j < items.length; j++) if (items[j].op === 'OPEN' || items[j].type === 'LOCK') { q.push(items[j]); break; } return; }
      if (idx === 0 && items.length > 1) q.push(items[0]);
      if (idx === 1 && items.length > 1) q.push(items[1]);
    }
    if (features.LOCK) { q.push(catByKey('LOCK').items[0]); q.push(catByKey('LOCK').items[1]); }
    if (features.FIND) { q.push(catByKey('FIND').items[0]); q.push(catByKey('FIND').items[1]); }
    if (features.TRUNK) q.push({ label: '后备箱', icon: 'i-trunk', op: 'OPEN', type: 'TRUNK', toggle: true });
    if (features.AC) q.push({ label: '空调', icon: 'i-ac', op: 'OPEN', type: 'AC_CONTROL', toggle: true });
    if (features.ENGINE) q.push({ label: '远程启动', icon: 'i-power', op: 'OPEN', type: 'ENGINE', toggle: true });
    if (q.length < 7 && features.SEAT) q.push({ label: '主驾加热', icon: 'i-seat', op: 'OPEN', type: 'HOSTSEAT_HEAT', toggle: true });
    if (q.length < 7 && features.WINDOW) q.push({ label: '车窗', icon: 'i-window', op: 'OPEN', type: 'WINDOW', toggle: true });
    if (q.length < 7 && features.SUNROOF) q.push({ label: '天窗', icon: 'i-sunroof', op: 'OPEN', type: 'SUNROOF', toggle: true });
    q = q.slice(0, 7);
    return q;
  }

  function qbtnHtml(q) {
    if (q.more) {
      return '<button class="qbtn more" id="btn-allctrl"><svg class="ic"><use href="#' + q.icon + '"/></svg><span>' + q.label + '</span></button>';
    }
    return '<button class="qbtn" data-op="' + q.op + '" data-type="' + q.type + '" data-label="' + esc(q.label) + '"' + (q.toggle ? ' data-toggle="1"' : '') + '>' +
      '<svg class="ic"><use href="#' + q.icon + '"/></svg><span>' + esc(q.label) + '</span></button>';
  }

  function renderCarState() {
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
  var DAILY_TYPES = ['FIND_VEHICLE', 'LIGHT_FLASH', 'TRUNK', 'AC_CONTROL', 'ENGINE', 'WINDOW', 'SUNROOF', 'HOSTSEAT_HEAT', 'VICESEAT_HEAT', 'DRIVER_SEAT_VENTILATION', 'PASSENGER_SEAT_VENTILATION', 'SUNSHADE_SWITCH', 'EXTERNAL_REARVIEW_MIRROR_HEATING', 'AIR_PURIFICATION', 'AC_DEFROST', 'INTERIORLIGHTS', 'NATURAL_VENTILATION', 'SENTRY_MODE', 'FRAGRANCE_SWITCH'];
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
  function openAllCtrl() {
    var info = S.capInfo;
    var feats = info ? info.features : null;
    if (!feats) { for (var i = 0; i < capBase().length; i++) feats = feats || {}, feats[capBase()[i]] = true; }
    var h = '<h3>全部控制</h3>';
    h += '<button class="cap-line" data-cap="1"><svg class="ic"><use href="#i-check"/></svg><span>' +
      (info ? ('已匹配 <b>' + esc(info.ruleName) + '</b>') : '基础配置') + ' · 仅显示本车配备功能</span><svg class="ic chev"><use href="#i-chev"/></svg></button>';
    var groups = [];
    for (var c = 0; c < CTRL_CATALOG.length; c++) {
      var cat = CTRL_CATALOG[c];
      if (!feats[cat.key]) continue;
      var _hasItem = false;
      for (var _hi2 = 0; _hi2 < cat.items.length; _hi2++) if (itemSupported(cat.items[_hi2], info)) { _hasItem = true; break; }
      if (!_hasItem) continue;
      var gi = groups.indexOf(cat.group);
      if (gi < 0) { groups.push(cat.group); }
    }
    for (var g = 0; g < groups.length; g++) {
      h += '<div class="acg-title">' + groups[g] + '</div><div class="acg">';
      for (var k = 0; k < CTRL_CATALOG.length; k++) {
        var ct = CTRL_CATALOG[k];
        if (ct.group !== groups[g] || !feats[ct.key]) continue;
        for (var it = 0; it < ct.items.length; it++) {
          var item = ct.items[it];
          if (!itemSupported(item, info)) continue;
          h += '<button class="chip-btn" data-op="' + item.op + '" data-type="' + item.type + '" data-label="' + esc(item.label) + '"' + (item.toggle ? ' data-toggle="1"' : '') + '><svg class="ic"><use href="#' + item.icon + '"/></svg>' + esc(item.label) + '</button>';
        }
      }
      h += '</div>';
    }
    openSheet(h);
    updateCtrlState();
  }

  function hiddenNames(keys) {
    var arr = [];
    for (var i = 0; i < keys.length; i++) { var c = catByKey(keys[i]); if (c) arr.push(c.name); }
    return arr.join('、');
  }

  function openCapSheet() {
    var info = S.capInfo;
    if (!info) { toast('车型配置尚未加载完成，请稍后重试'); return; }
    var h = '<h3>车型配置适配</h3>' +
      '<div class="cap-hero"><div class="cap-car"><svg class="ic"><use href="#i-car"/></svg></div>' +
      '<div><b>' + esc(info.label) + '</b><span>' + (info.energyTxt ? esc(info.energyTxt) + ' · ' : '') + (info.matched ? '已收录车型配置' : '未收录，按基础配置显示') + '</span></div></div>';
    h += '<div class="cap-sec-t">本车支持的远控功能（' + info.supported.length + ' 类）</div><div class="acg">';
    for (var i = 0; i < info.supported.length; i++) {
      var c = catByKey(info.supported[i]);
      if (c) h += '<span class="cap-tag on"><svg class="ic"><use href="#' + c.icon + '"/></svg>' + esc(c.name) + '</span>';
    }
    h += '</div>';
    h += '<p class="cap-note">匹配规则：' + esc(info.ruleName) + '。依据车型年款、款型名称与能源类型自动筛选控件；远控指令仍以车辆实际可执行状态为准。</p>';
    h += '<button class="btn primary" id="cap-close">知道了</button>';
    openSheet(h);
    $('cap-close').addEventListener('click', closeSheet);
  }

  /* ---------------- 工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function fmtInt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(ts) {
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  var WK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function fmtDateCN(ts) {
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '—';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WK[d.getDay()] + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtHM(ts) {
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '—';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDur(sec) {
    sec = Number(sec) || 0;
    if (sec < 60) return sec + ' 秒';
    var m = Math.round(sec / 60);
    if (m < 60) return m + ' 分钟';
    return Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分';
  }
  function fmtDurClock(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h > 0) return h + ' 小时 ' + m + ' 分';
    if (m > 0) return m + ' 分 ' + s + ' 秒';
    return s + ' 秒';
  }
  function round1(x) { return Math.round(x * 10) / 10; }
  function num(x, d) {
    var v = Number(x);
    if (x === null || x === undefined || x === '' || isNaN(v)) return '—';
    return v.toFixed(d == null ? 1 : d);
  }
  function fmtPhone(p) { return p.slice(0, 3) + ' ' + p.slice(3, 7) + ' ' + p.slice(7); }
  function maskPhone(p) { return p.length === 11 ? p.slice(0, 3) + ' **** ' + p.slice(7) : p; }
  function greet() {
    var h = new Date().getHours();
    if (h < 5) return '夜深了';
    if (h < 11) return '早上好';
    if (h < 13) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }
  function bodyOf(r) {
    if (!r || !r.ok) return null;
    try { return JSON.parse(r.body); } catch (e) { return null; }
  }
  function firstResult(b) {
    if (!b) return null;
    var res = b.result;
    if (Array.isArray(res)) return res.length ? res[0] : null;
    return res || null;
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  function errOf(res) {
    if (!res) return '';
    if (res.msg) return res.msg;
    try {
      var b = JSON.parse(res.body || '{}');
      return b.statusMessage || b.errorMessage || b.errMessage || b.message || '';
    } catch (e) { return ''; }
  }

  function shortTrim(s) {
    return String(s || '').replace(/^[A-Za-z0-9\s\-]+/, '').trim();
  }

  /* ---------------- 登录页 ---------------- */
  var loginState = { step: 1, phone: '', agree: false, timer: null, left: 0, busy: false };

  function lerr(msg) { $('login-err').textContent = msg || ''; }

  function updateClearBtn() {
    $('in-clear').classList.toggle('hidden', !$('in-phone').value);
  }

  function gotoStep(n) {
    loginState.step = n;
    $('step1').classList.toggle('hidden', n !== 1);
    $('step2').classList.toggle('hidden', n !== 2);
    $('login-sub').textContent = n === 1 ? '登录您的红旗智联账号' : '短信验证码登录';
  }

  function tickCountdown() {
    var a = $('lnk-resend');
    if (loginState.left > 0) {
      a.classList.add('off');
      a.textContent = '重新发送 (' + loginState.left + 's)';
    } else {
      a.classList.remove('off');
      a.textContent = '重新发送';
    }
  }

  function startCountdown(sec) {
    loginState.left = sec;
    clearInterval(loginState.timer);
    tickCountdown();
    loginState.timer = setInterval(function () {
      loginState.left--;
      tickCountdown();
      if (loginState.left <= 0) { clearInterval(loginState.timer); loginState.timer = null; }
    }, 1000);
  }

  function showLogin() {
    closeDrivePage(true);
    $('login').classList.remove('hidden');
    $('app').classList.add('hidden');
    $('in-phone').value = S.phone || '';
    updateClearBtn();
    gotoStep(1);
    lerr('');
  }

  async function doSend() {
    var btn = $('btn-send');
    var phone = $('in-phone').value.replace(/\D/g, '');
    if (!/^1[3-9]\d{9}$/.test(phone)) { lerr('请输入正确的 11 位手机号'); return; }
    if (!loginState.agree) { lerr('请先阅读并勾选同意《用户协议》和《隐私政策》'); return; }
    if (loginState.busy) return;
    loginState.busy = true;
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '发送中…';
    var res = await call('sendCode', phone);
    loginState.busy = false;
    btn.disabled = false;
    btn.textContent = old;
    if (res && res.ok) {
      loginState.phone = phone;
      lerr('');
      $('lb-phone').textContent = fmtPhone(phone);
      gotoStep(2);
      startCountdown(60);
      $('in-code').value = '';
      setTimeout(function () { $('in-code').focus(); }, 180);
    } else {
      lerr(errOf(res) || '验证码发送失败，请稍后重试');
    }
  }

  async function doResend() {
    if (loginState.left > 0 || loginState.busy) return;
    if (!loginState.phone) { gotoStep(1); return; }
    toast('正在重新发送…');
    var res = await call('sendCode', loginState.phone);
    if (res && res.ok) {
      toast('验证码已发送至 ' + fmtPhone(loginState.phone));
      startCountdown(60);
    } else {
      toast('发送失败：' + (errOf(res) || '请稍后重试'));
    }
  }

  async function doLogin() {
    var btn = $('btn-login');
    var code = $('in-code').value.replace(/\D/g, '');
    if (code.length !== 6) { lerr('请输入 6 位短信验证码'); return; }
    if (loginState.busy) return;
    loginState.busy = true;
    btn.disabled = true;
    btn.textContent = '登录中…';
    var res = await call('login', loginState.phone, code);
    loginState.busy = false;
    btn.disabled = false;
    btn.textContent = '登 录';
    if (res && res.ok) {
      S.loggedIn = true;
      S.phone = res.phone || loginState.phone;
      S.vin = res.vin || '';
      S.nickName = res.nickName || '';
      S.aid = res.aid || '';
      S.avatar = res.avatar || '';
      S.bio = res.bio || '';
      lerr('');
      clearInterval(loginState.timer);
      loginState.timer = null;
      loginState.left = 0;
      tickCountdown();
      resetData();
      enterApp();
    } else {
      lerr(errOf(res) || '登录失败，请检查验证码');
    }
  }

  function resetData() {
    S.vehicle = null; S.capInfo = null; S.capsKey = ''; S.snap = null; S.drive = null; S.parts = null;
    S.opt = {}; S.locked = true; S.engineOn = false; S.acOn = false; S.hostHeat = false; S.viceHeat = false;
    S.driverVent = false; S.passengerVent = false; S.mirrorHeat = false; S.mirrorHeatUntil = 0; S.sunshadeOpen = false; S.ctrlRecent = {};
    S.drv = { open: false, loaded: false, period: 'all', hist: null, week: null, month: null, year: null,
              list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' };
    S.parkPhotos = []; S.parkLoaded = false; S.parkLoading = false; S.parkLightbox = -1; S.parkDiag = null; S.parkExpDiag = '';
    lockPhotoSeq = (lockPhotoSeq || 0) + 1;
    try { window.HQ_CAP_TYPES = null; } catch (e) {}
    try { OFF_CAR = { asked: false, img: '', keys: '', diag: '', diag2: '', applied: '' }; } catch (e) {}
    try { if ($('park-float')) $('park-float').classList.add('hidden'); var _plb = $('park-lightbox'); if (_plb) _plb.classList.add('hidden'); } catch (e) {}
    clearCache();
  }

  /* ---------------- 登录过期 ---------------- */
  var expiring = false;
  function handleExpired() {
    if (expiring) return;
    expiring = true;
    try { N.logout(); } catch (e) {}
    S.loggedIn = false;
    S.nickName = '';
    S.aid = '';
    showLogin();
    lerr('登录已过期，请重新登录');
    toast('登录已过期，请重新登录');
    setTimeout(function () { expiring = false; }, 2000);
  }

  /* ---------------- 进入主界面 ---------------- */
  function avatarHtml() {
    var name = S.nickName || '红旗车主';
    var cz = name.slice(0, 1);
    var av = S.avatar || '';
    return { text: cz, html: av ? '<img src="' + av + '" alt="头像">' : cz };
  }

  function applyIdentity() {
    var name = S.nickName || '红旗车主';
    var av = avatarHtml();
    $('me-avatar').innerHTML = av.html;
    $('me-name').textContent = name;
    $('me-phone').textContent = S.phone ? maskPhone(S.phone) : '未绑定手机号';
    var mb = $('me-bio'); if (mb) mb.textContent = S.bio || '点击头像或此处编辑个人资料';
    var pa0 = $('prof-aid'); if (pa0) pa0.textContent = S.aid || '—';
    var arv = $('ar-vin'); if (arv) arv.textContent = S.vin || '—';
    var pv = $('me-ver'); if (pv) pv.textContent = 'v' + S.version;
    // 个人资料页预览
    var pa = $('prof-avatar'); if (pa) pa.innerHTML = av.html;
    var pn = $('prof-name-show'); if (pn) pn.textContent = name;
    var pbs = $('prof-bio-show'); if (pbs) pbs.textContent = S.bio || '还没有填写简介';
    var ppt = $('prof-phone-t'); if (ppt) ppt.textContent = S.phone ? maskPhone(S.phone) : '未绑定';
    updatePinState();
    var cur = document.querySelector('.page.active');
    if (cur && cur.id === 'p-car') $('h-name').textContent = name;
  }

  function setAvatar(d) {
    if (!d) return;
    S.avatar = d;
    applyIdentity();
  }

  function pickAvatar() {
    if (!N || !N.pickAvatar) { toast('当前设备不支持选择头像'); return; }
    call('pickAvatar').then(function (r) {
      if (r && r.ok && r.avatar) { setAvatar(r.avatar); toast('头像已同步到云端'); }
      else if (r && r.msg && r.msg !== '未选择图片') toast(r.msg);
    });
  }

  /* 实时从红旗云端抓取个人资料（昵称 / 简介 / 头像），并更新本机缓存 */
  function fillProfileInputs() {
    if (!S.profOpen) return;
    var ni = $('prof-nick'), bi = $('prof-bio');
    if (ni && document.activeElement !== ni) ni.value = S.nickName || '';
    if (bi && document.activeElement !== bi) bi.value = S.bio || '';
  }

  function refreshCloudProfile(silent) {
    if (!S.loggedIn || !N || !N.cloudProfile) return Promise.resolve(null);
    if (S.cloudSyncing) return Promise.resolve(null);
    S.cloudSyncing = true;
    return call('cloudProfile').then(function (r) {
      S.cloudSyncing = false;
      if (r && r.ok) {
        var changed = (r.nickName && r.nickName !== S.nickName) ||
                      (typeof r.bio === 'string' && r.bio !== S.bio) ||
                      (typeof r.avatar === 'string' && r.avatar !== S.avatar);
        if (r.nickName) S.nickName = r.nickName;
        if (typeof r.bio === 'string') S.bio = r.bio;
        if (typeof r.avatar === 'string' && r.avatar) S.avatar = r.avatar;
        applyIdentity();
        fillProfileInputs();
        if (!silent && changed) toast('个人资料已从云端同步');
      } else if (!silent && r && r.msg && r.msg.indexOf('缺少云端资料标识') < 0) {
        toast('资料同步失败：' + r.msg);
      }
      return r;
    }, function () { S.cloudSyncing = false; return null; });
  }

  /* ---------------- 急救呼叫页 ---------------- */
  var SOS_CATS = [
    { key: 'traffic', name: '交警', sub: '交通事故报警', icon: 'i-shield', tone: 'blue', hotline: '122',
      note: '全国交通事故报警 122 · 高速公路报警救援 12122',
      spots: [
        { id: 'tr-lq', name: '和县交警大队姥桥中队', tag: '24小时 · 最近', tel: '0555-5582666', addr: '安徽省马鞍山市和县郑蒲港新区镇淮路470号', lat: 31.623305, lng: 118.341346 },
        { id: 'tr-xb', name: '和县交警大队西埠中队', tag: '交警中队', tel: '0555-5371029', addr: '安徽省马鞍山市和县西埠镇105省道西埠收费站处', lat: 31.767460, lng: 118.250769 },
        { id: 'tr-vh', name: '和县交警大队车辆管理所', tag: '车驾管业务', tel: '0555-5314996', addr: '安徽省马鞍山市和县历阳镇西和路62号', lat: 31.736398, lng: 118.334572 },
        { id: 'tr-acc', name: '和县交警大队事故处理中队', tag: '事故处理 · 24小时', tel: '122', addr: '安徽省马鞍山市和县历阳镇文昌北路228号', lat: 31.725441, lng: 118.369588 }
      ] },
    { key: 'police', name: '派出所', sub: '报警求助 / 治安', icon: 'i-user', tone: 'indigo', hotline: '110',
      note: '全国报警求助 110 · 紧急情况可直接拨打',
      spots: [
        { id: 'po-gq', name: '功桥派出所', tag: '24小时 · 就近派出所', tel: '0555-5302602', addr: '安徽省马鞍山市和县功桥镇北大街3号', lat: 31.571198, lng: 118.195102 },
        { id: 'po-lq', name: '姥桥派出所', tag: '24小时', tel: '0555-5362110', addr: '安徽省马鞍山市和县姥桥镇枝江路42号（镇淮花园四期北门对面）', lat: 31.623659, lng: 118.350557 },
        { id: 'po-xb', name: '西埠派出所', tag: '24小时', tel: '0555-5371049', addr: '安徽省马鞍山市和县西埠镇346国道与振兴东街交叉口西320米', lat: 31.768598, lng: 118.273538 }
      ] },
    { key: 'insurance', name: '保险', sub: '车险报案 / 寿险服务', icon: 'i-shield', tone: 'green', hotline: '95518',
      hotlines: { picc: '95518', pingan: '95511', cpic: '95500', guoshou: '95519', dadi: '95590', tianan: '95505', taiping: '95589', xinhua: '95567', zhonghua: '95585', yangguang: '95510', huaan: '95556' },
      note: '车险 24h 报案：人保 95518 · 太保 95500 · 平安 95511 · 国寿 95519 · 大地 95590 · 天安 95505 · 中华 95585 · 阳光 95510 · 华安 95556 · 太平 95589',
      subcats: [{ key: 'all', label: '全部' }, { key: 'picc', label: '人保' }, { key: 'pingan', label: '平安' }, { key: 'cpic', label: '太保' }, { key: 'guoshou', label: '国寿' }, { key: 'dadi', label: '大地' }, { key: 'tianan', label: '天安' }, { key: 'taiping', label: '太平' }, { key: 'xinhua', label: '新华' }, { key: 'zhonghua', label: '中华' }, { key: 'yangguang', label: '阳光' }, { key: 'huaan', label: '华安' }],
      spots: [
        { id: 'in-cpic', sub: 'cpic', name: '太保产险和县支公司', kind: 'auto', tag: '24h报案 95500', tel: '0555-5331627', addr: '安徽省马鞍山市和县历阳镇安天国际城和州路商铺01-02号', lat: 31.710233, lng: 118.351673 },
        { id: 'in-cpic-mas', sub: 'cpic', name: '太保产险马鞍山中心支公司', kind: 'auto', tag: '市级中支', tel: '0555-2367356', addr: '安徽省马鞍山市雨山区经济技术开发区富马智赢科技园14栋7层', lat: 31.640800, lng: 118.505284 },
        { id: 'in-pingan', sub: 'pingan', name: '平安产险（滨河大道店）', kind: 'auto', tag: '24h报案 95511', tel: '95511', addr: '安徽省马鞍山市和县滨河大道印象滨河南3门西80米', lat: 31.705941, lng: 118.361195 },
        { id: 'in-pingan-mas', sub: 'pingan', name: '平安产险马鞍山中心支公司', kind: 'auto', tag: '市级中支', tel: '0555-2342379', addr: '安徽省马鞍山市花山区秀山大道999号汇金国际金融中心19层', lat: 31.691093, lng: 118.562480 },
        { id: 'in-guoshou', sub: 'guoshou', name: '国寿财险和县支公司', kind: 'auto', tag: '24h报案 95519', tel: '0555-2977168', addr: '安徽省马鞍山市和县历阳镇华辰香格里拉和州路商铺12-14号', lat: 31.705665, lng: 118.352519 },
        { id: 'in-guoshou-mas', sub: 'guoshou', name: '国寿财险马鞍山中心支公司', kind: 'auto', tag: '市级中支', tel: '0555-3707716', addr: '安徽省马鞍山市雨山区商业步行街4号楼3楼', lat: 31.677479, lng: 118.498968 },
        { id: 'in-guoshou-life', sub: 'guoshou', name: '国寿寿险和县支公司', kind: 'life', tag: '寿险 · 健康意外', tel: '0555-5314422', addr: '安徽省马鞍山市和县历阳镇历阳中路3号', lat: 31.715548, lng: 118.363785 },
        { id: 'in-dadi', sub: 'dadi', name: '大地财险和县支公司', kind: 'auto', tag: '24h报案 95590', tel: '0555-8881107', addr: '安徽省马鞍山市和县郑蒲港新区姥桥公租商业2#楼6号门面房', lat: 31.628521, lng: 118.336764 },
        { id: 'in-dadi-mas', sub: 'dadi', name: '大地财险马鞍山中心支公司', kind: 'auto', tag: '市级中支', tel: '0555-2225902', addr: '安徽省马鞍山市雨山区印山东路690号', lat: 31.663567, lng: 118.532392 },
        { id: 'in-tianan', sub: 'tianan', name: '天安财险和县营销服务部', kind: 'auto', tag: '车险 · 营业部', tel: '0555-5337166', addr: '安徽省马鞍山市和县滨河大道中段北侧印象滨河4#楼1号、2号商铺', lat: 31.706344, lng: 118.362780 },
        { id: 'in-shenneng-mas', sub: 'tianan', name: '申能财险马鞍山中心支公司', kind: 'auto', tag: '原天安 · 市中支', tel: '0555-2110092', addr: '安徽省马鞍山市雨山区印山西路666号三楼', lat: 31.663660, lng: 118.494520 },
        { id: 'in-picc', sub: 'picc', name: '人保财险和县支公司', kind: 'auto', tag: '24h报案 95518', tel: '0555-5320808', addr: '安徽省马鞍山市和县历阳镇陋室西街309号', lat: 31.719266, lng: 118.357215 },
        { id: 'in-picc-mas', sub: 'picc', name: '人保财险马鞍山市分公司', kind: 'auto', tag: '市级分公司', tel: '0555-2399280', addr: '安徽省马鞍山市花山区慈湖河路与湖南东路交叉口南50米', lat: 31.683809, lng: 118.532358 },
        { id: 'in-taiping', sub: 'taiping', name: '太平财险和县支公司', kind: 'auto', tag: '车险 · 营业部', tel: '0555-7112290', addr: '安徽省马鞍山市和县历阳镇碧桂园豪园商业一号楼102、103室', lat: 31.734975, lng: 118.344375 },
        { id: 'in-tpl-life', sub: 'taiping', name: '太平人寿和县支公司', kind: 'life', tag: '寿险 · 健康险', tel: '0555-5333520', addr: '安徽省马鞍山市和县历阳镇中央花园11栋', lat: 31.735962, lng: 118.349933 },
        { id: 'in-xh-life', sub: 'xinhua', name: '新华保险和县支公司', kind: 'life', tag: '寿险 · 重疾医疗', tel: '0555-5329519', addr: '安徽省马鞍山市和县历阳镇滨河大道印象滨河小区7号楼3号商铺', lat: 31.706211, lng: 118.363039 },
        { id: 'in-xh-mas', sub: 'xinhua', name: '新华保险马鞍山中心支公司', kind: 'life', tag: '市级中支 · 寿险', tel: '0555-2422066', addr: '安徽省马鞍山市花山区湖南东路2899号财富广场1-701', lat: 31.684005, lng: 118.528151 },
        { id: 'in-zhonghua-mas', sub: 'zhonghua', name: '中华联合财险马鞍山中心支公司', kind: 'auto', tag: '24h报案 95585', tel: '0555-2930222', addr: '安徽省马鞍山市花山区家和花园6栋104、301-306', lat: 31.667575, lng: 118.520613 },
        { id: 'in-sun-life', sub: 'yangguang', name: '阳光人寿和县支公司', kind: 'life', tag: '寿险 · 健康意外', tel: '0555-5330488', addr: '安徽省马鞍山市和县历阳镇和州路九龙华庭133号', lat: 31.712247, lng: 118.352138 },
        { id: 'in-sun-mas', sub: 'yangguang', name: '阳光人寿马鞍山中心支公司', kind: 'life', tag: '寿险 · 市中支', tel: '0555-8888605', addr: '安徽省马鞍山市雨山区万达中心写字楼3栋20层2011-2015室', lat: 31.657575, lng: 118.505275 },
        { id: 'in-huaan-mas', sub: 'huaan', name: '华安财险马鞍山中心支公司', kind: 'auto', tag: '24h报案 95556', tel: '0555-2822377', addr: '安徽省马鞍山市雨山区雨山西路205号鹏融大厦1113-1116室', lat: 31.672728, lng: 118.505142 }
      ] },
    { key: 'hospital', name: '医院', sub: '急救 / 就近就医', icon: 'i-med', tone: 'red', hotline: '120',
      note: '全国急救电话 120 · 严重伤情先拨打 120',
      spots: [
        { id: 'ho-gq', name: '功桥镇中心卫生院', tag: '最近 · 门急诊', tel: '0555-5301020', addr: '安徽省马鞍山市和县功桥镇功桥街道新大街', lat: 31.568280, lng: 118.194182 },
        { id: 'ho-lq', name: '姥桥镇中心卫生院', tag: '卫生院 · 24小时', tel: '0555-5560136', addr: '安徽省马鞍山市和县姥桥镇姥桥街道新南路024县道', lat: 31.603277, lng: 118.310606 },
        { id: 'ho-zy', name: '和县中医院', tag: '中医 / 急诊', tel: '0555-5312471', addr: '安徽省马鞍山市和县历阳镇历阳中路135号', lat: 31.714609, lng: 118.361701 },
        { id: 'ho-rm', name: '和县人民医院', tag: '二级甲等 · 综合医院', tel: '0555-5312453', addr: '安徽省马鞍山市和县海峰路与禹锡路交叉口', lat: 31.736842, lng: 118.342117 }
      ] },
    { key: 'dealer', name: '4S', sub: '红旗授权经销商', icon: 'i-car', tone: 'gold', hotline: '0555-8367555',
      note: '红旗授权 4S 店 · 售后 / 拖车救援可先联系就近门店',
      spots: [
        { id: 'de-jfl', name: '马鞍山金福联（一汽红旗4S店）', tag: '最近 · 售后 0555-8367555', tel: '0555-8367555', addr: '安徽省马鞍山市雨山区湖西南路3380号2栋', lat: 31.640330, lng: 118.498817 },
        { id: 'de-wh', name: '芜湖宏祺（红旗体验中心）', tag: '红旗授权 · 芜湖鸠江', tel: '0553-2217799', addr: '安徽省芜湖市鸠江经济开发区龙腾路63-17号', lat: 31.378088, lng: 118.459095 }
      ] },
    { key: 'repair', name: '汽修', sub: '维修 / 保养 / 拖车', icon: 'i-wrench', tone: 'amber', hotline: '',
      note: '报价与救援请以门店电话确认为准',
      spots: [
        { id: 're-thumb', name: '大拇指汽修保养服务中心', tag: '最近 · 维修/钣喷/洗车', tel: '', addr: '安徽省马鞍山市和县功桥镇为民街1号', lat: 31.568618, lng: 118.195025 },
        { id: 're-run', name: '润恒汽车维修保养服务中心', tag: '维修/保养', tel: '0555-5301689', addr: '安徽省马鞍山市和县功桥镇功桥街道121号', lat: 31.568618, lng: 118.195025 },
        { id: 're-cm', name: '巢马汽车维修有限公司', tag: '综合维修 · 姥桥', tel: '', addr: '安徽省马鞍山市和县姥桥镇206省道362号', lat: 31.597312, lng: 118.311604 },
        { id: 're-by', name: '百援汽车养护中心', tag: '养护/美容 · 姥桥', tel: '', addr: '安徽省马鞍山市和县姥桥镇南凤园路363号', lat: 31.600831, lng: 118.312167 }
      ] }
  ];
  if (!S.sosCat) S.sosCat = 'traffic';
  if (!S.sosSub) S.sosSub = 'all';
  if (!S.sosQuery) S.sosQuery = '';
  var SOS_SEL = {}, SOS_TOUCHED = {};
  var SOS_SEARCH_SEL = '';
  var SOS_ROUTE = {}, SOS_ROUTE_BUSY = {};
  function sosRouteBase(car) { return car.lat.toFixed(3) + ',' + car.lng.toFixed(3); }
  function sosRoadKm(car, sp) {
    if (!car) return null;
    var v = SOS_ROUTE[sosRouteBase(car) + ':' + sp.id];
    return (v != null && v > 0) ? (v / 1000) : null;
  }
  function sosCar() {
    if (S.loc && S.loc.latitude != null && S.loc.longitude != null) {
      var g = wgs2gcj(S.loc.latitude, S.loc.longitude);
      return { lat: g.lat, lng: g.lng };
    }
    return null;
  }
  function sosFetchRoutes(cat, car) {
    if (!car || typeof fetch !== 'function') return;
    var base = sosRouteBase(car);
    var busyKey = base + ':' + cat.key;
    if (SOS_ROUTE_BUSY[busyKey]) return;
    var needs = [];
    for (var i = 0; i < cat.spots.length; i++) {
      var sp = cat.spots[i];
      if (sp.lat != null && sp.lng != null && SOS_ROUTE[base + ':' + sp.id] == null) needs.push(sp);
    }
    if (!needs.length) return;
    SOS_ROUTE_BUSY[busyKey] = true;
    var coords = [car.lng.toFixed(6) + ',' + car.lat.toFixed(6)];
    for (var j = 0; j < needs.length; j++) coords.push(needs[j].lng + ',' + needs[j].lat);
    var url = 'https://router.project-osrm.org/table/v1/driving/' + coords.join(';') + '?sources=0&annotations=distance';
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      SOS_ROUTE_BUSY[busyKey] = false;
      if (!d || d.code !== 'Ok' || !d.distances || !d.distances[0]) return;
      var row = d.distances[0];
      for (var k = 0; k < needs.length; k++) {
        var m = row[k + 1];
        SOS_ROUTE[base + ':' + needs[k].id] = (m != null && m > 0) ? m : 0;
      }
      if (S.sosOpen) renderSosPage();
    }).catch(function () { SOS_ROUTE_BUSY[busyKey] = false; });
  }
  function sosDistKm(a, b) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }
  function sosDistText(km) {
    return km < 1 ? (Math.max(10, Math.round(km * 1000 / 10) * 10) + ' m') : (km.toFixed(1) + ' km');
  }
  function sosCatByKey(key) {
    for (var i = 0; i < SOS_CATS.length; i++) if (SOS_CATS[i].key === key) return SOS_CATS[i];
    return SOS_CATS[0];
  }
  var SOS_NEAR_KEY = '', SOS_NEAR = {}, SOS_NEAR_BUSY = {};
  function sosCatSpots(cat) {
    if (SOS_NEAR[cat.key] != null) return SOS_NEAR[cat.key];
    if (SOS_NEAR_BUSY[cat.key]) return [];
    return cat.spots;
  }
  function sosGuessInsSub(name) {
    var m = [['人保', 'picc'], ['平安', 'pingan'], ['太保', 'cpic'], ['国寿', 'guoshou'], ['大地', 'dadi'], ['天安', 'tianan'], ['申能', 'tianan'], ['太平', 'taiping'], ['新华', 'xinhua'], ['中华', 'zhonghua'], ['阳光', 'yangguang'], ['华安', 'huaan']];
    for (var i = 0; i < m.length; i++) if (String(name || '').indexOf(m[i][0]) >= 0) return m[i][1];
    return 'other';
  }
  function sosNearbyRefresh() {
    if (!N || !N.nearby) return;
    var car = sosCar();
    if (!car) return;
    var key = car.lat.toFixed(2) + ',' + car.lng.toFixed(2);
    if (key === SOS_NEAR_KEY) return;
    SOS_NEAR_KEY = key; SOS_NEAR = {}; SOS_NEAR_BUSY = {};
    for (var i = 0; i < SOS_CATS.length; i++) {
      (function (cat) {
        SOS_NEAR_BUSY[cat.key] = true;
        call('nearby', cat.key, String(car.lat), String(car.lng)).then(function (r) {
          SOS_NEAR_BUSY[cat.key] = false;
          if (!r || !r.ok || !r.list) return;
          var arr = [];
          for (var j = 0; j < r.list.length; j++) {
            var x = r.list[j];
            var sp = { id: 'nb-' + cat.key + '-' + j, name: x.name || '', tag: x.tag || '', tel: x.tel || '', addr: x.addr || '', lat: x.lat, lng: x.lng };
            if (cat.key === 'insurance') { sp.sub = sosGuessInsSub(sp.name); sp.kind = (sp.name.indexOf('人寿') >= 0 || sp.name.indexOf('寿险') >= 0) ? 'life' : 'auto'; }
            arr.push(sp);
          }
          SOS_NEAR[cat.key] = arr;
          if (cat.key === 'dealer' && arr.length && arr[0].tel) cat.hotline = arr[0].tel;
          if (S.sosOpen) renderSosPage();
        });
      })(SOS_CATS[i]);
    }
  }
  function sosSpotList(cat) {
    var car = sosCar();
    var sub = cat.subcats ? (S.sosSub || 'all') : 'all';
    var arr = [];
    var srcSpots = sosCatSpots(cat);
    for (var i = 0; i < srcSpots.length; i++) {
      var sp = srcSpots[i];
      if (cat.subcats && sub !== 'all' && sp.sub !== sub) continue;
      var roadKm = sosRoadKm(car, sp);
      var sKm = (car && sp.lat != null && sp.lng != null) ? sosDistKm(car, { lat: sp.lat, lng: sp.lng }) : null;
      var km = roadKm != null ? roadKm : sKm;
      arr.push({ spot: sp, km: km, road: roadKm != null, dist: km == null ? '' : sosDistText(km) });
    }
    arr.sort(function (a, b) { return (a.km == null ? 1e9 : a.km) - (b.km == null ? 1e9 : b.km); });
    return arr;
  }
  function sosCurKey(cat) { return cat.key + '|' + (cat.subcats ? (S.sosSub || 'all') : 'all'); }
  function sosSearchResults(q) {
    var car = sosCar(), arr = [];
    var terms = String(q || '').toLowerCase().trim().split(/\s+/);
    if (!terms.length) return arr;
    for (var i = 0; i < SOS_CATS.length; i++) {
      var cat = SOS_CATS[i];
      var srcSpots = sosCatSpots(cat);
      for (var j = 0; j < srcSpots.length; j++) {
        var sp = srcSpots[j], sl = '';
        if (cat.subcats) for (var s = 0; s < cat.subcats.length; s++) if (cat.subcats[s].key === sp.sub) sl = cat.subcats[s].label;
        var kindLabel = sp.kind === 'life' ? '寿险' : (sp.kind === 'auto' ? '车险' : '');
        var hay = [cat.name, sp.name, sp.addr || '', sp.tel || '', sp.tag || '', sl, kindLabel].join(' ').toLowerCase();
        var ok = true;
        for (var t = 0; t < terms.length; t++) if (terms[t] && hay.indexOf(terms[t]) < 0) { ok = false; break; }
        if (!ok) continue;
        var roadKm = sosRoadKm(car, sp);
        var sKm = (car && sp.lat != null && sp.lng != null) ? sosDistKm(car, { lat: sp.lat, lng: sp.lng }) : null;
        var km = roadKm != null ? roadKm : sKm;
        arr.push({ cat: cat, spot: sp, subLabel: sl, km: km, road: roadKm != null, dist: km == null ? '' : sosDistText(km) });
      }
    }
    arr.sort(function (a, b) { return (a.km == null ? 1e9 : a.km) - (b.km == null ? 1e9 : b.km); });
    return arr;
  }
  function sosMarkPick(id) {
    var list = $('sos-list'); if (!list) return;
    var opts = list.querySelectorAll('.sos-opt');
    for (var i = 0; i < opts.length; i++) {
      var on = opts[i].getAttribute('data-pick') === id;
      opts[i].classList.toggle('on', on);
      var tg = opts[i].querySelector('.sos-opt-tag'); if (tg) tg.textContent = on ? '已选地址' : '点击选择';
    }
  }
  function sosSelectSearch(id) {
    SOS_SEARCH_SEL = id;
    var res = sosSearchResults(S.sosQuery || ''), sel = null;
    for (var i = 0; i < res.length; i++) if (res[i].spot.id === id) sel = res[i];
    sosMarkPick(id);
    updateSosAction(sel ? sel.cat : null, sel);
  }
  function sosSelected(cat, arr) {
    var key = sosCurKey(cat);
    var id = SOS_SEL[key], sel = null;
    if (SOS_TOUCHED[key]) {
      for (var i = 0; i < arr.length; i++) if (arr[i].spot.id === id) sel = arr[i];
    }
    if (!sel) { sel = arr[0]; SOS_SEL[key] = sel ? sel.spot.id : ''; }
    return sel;
  }
  function updateSosAction(cat, sel) {
    var bar = $('sos-action'); if (!bar) return;
    if (!cat || !sel) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    var nm = $('sos-act-name'), ds = $('sos-act-dist');
    if (nm) nm.textContent = sel.spot.name;
    if (ds) ds.textContent = sel.dist ? ('· ' + (sel.road ? '驾车 ' : '直线 ') + sel.dist) : '';
    var selectedTel = String(sel.spot.tel || '').trim();
    bar.setAttribute('data-tel', selectedTel);
    bar.setAttribute('data-label', sel.spot.name + (selectedTel ? ' ' + selectedTel : ''));
    var callBtn = $('sos-act-call');
    if (callBtn) { callBtn.classList.toggle('hidden', !selectedTel); callBtn.disabled = !selectedTel; }
    bar.setAttribute('data-name', sel.spot.name);
    bar.setAttribute('data-addr', sel.spot.addr);
    bar.setAttribute('data-lat', sel.spot.lat);
    bar.setAttribute('data-lng', sel.spot.lng);
  }
  function sosSelect(id) {
    var cat = sosCatByKey(S.sosCat);
    var key = sosCurKey(cat);
    SOS_TOUCHED[key] = true;
    SOS_SEL[key] = id;
    var arr = sosSpotList(cat), sel = sosSelected(cat, arr);
    sosMarkPick(id);
    updateSosAction(cat, sel);
  }
  function renderSosPage() {
    var list = $('sos-list'); if (!list) return;
    var locEl = $('sos-loc');
    if (locEl) locEl.textContent = S.locFull ? ('车辆位置：' + S.locFull) : (S.locAddr || '正在获取车辆位置…');
    var cat = sosCatByKey(S.sosCat);
    var catsEl = $('sos-cats');
    if (catsEl) {
      var ch = '';
      for (var k = 0; k < SOS_CATS.length; k++) {
        var c0 = SOS_CATS[k];
        ch += '<button class="sos-cat' + (c0.key === cat.key ? ' on' : '') + '" data-cat="' + c0.key + '">' +
          '<span class="sos-cat-ic t-' + c0.tone + '"><svg class="ic"><use href="#' + c0.icon + '"/></svg></span>' +
          '<span>' + esc(c0.name) + '</span></button>';
      }
      catsEl.innerHTML = ch;
    }
    var q = String(S.sosQuery || '').trim();
    if (q) {
      var subEl0 = $('sos-subcats');
      if (subEl0) { subEl0.classList.add('hidden'); subEl0.innerHTML = ''; }
      var res = sosSearchResults(q), selR = null;
      for (var r = 0; r < res.length; r++) if (res[r].spot.id === SOS_SEARCH_SEL) selR = res[r];
      if (!selR) { selR = res[0] || null; SOS_SEARCH_SEL = selR ? selR.spot.id : ''; }
      var sh = '<div class="glass sos-hero">' +
        '<span class="sos-ic t-blue"><svg class="ic"><use href="#i-search"/></svg></span>' +
        '<div class="sos-hero-tt"><b>搜索“' + esc(q) + '”</b><span>共 ' + res.length + ' 个网点 · 全范围按驾车距离排序</span></div>' +
      '</div>';
      if (!res.length) {
        sh += '<div class="glass sos-empty">没有找到相关网点<span>可搜索：公司名、网点名、地址、电话<br>例如「平安」「大地」「医院」「0555」</span></div>';
      } else {
        for (var j2 = 0; j2 < res.length; j2++) {
          var it2 = res[j2], sp2 = it2.spot, cat2 = it2.cat;
          var on2 = selR && selR.spot.id === sp2.id;
          sh += '<div class="glass sos-opt' + (on2 ? ' on' : '') + '" data-pick="' + esc(sp2.id) + '">' +
            '<div class="sos-opt-top">' +
              '<span class="sos-radio"></span>' +
              '<div class="sos-opt-tt"><b>' + esc(sp2.name) + '</b><span><i class="sos-kind k-cat">' + esc(cat2.name) + '</i>' + (sp2.kind ? '<i class="sos-kind k-' + sp2.kind + '">' + (sp2.kind === 'life' ? '寿险' : '车险') + '</i>' : '') + esc(sp2.tag || '') + (j2 === 0 ? '<i class="sos-rec">最近推荐</i>' : '') + '</span></div>' +
              '<span class="sos-dist">' + (it2.dist ? '<i>' + (it2.road ? '驾车' : '直线') + '</i><b>' + esc(it2.dist) + '</b>' : '<i>距离未知</i>') + '</span>' +
            '</div>' +
            '<button class="sos-addr" data-name="' + esc(sp2.name) + '" data-addr="' + esc(sp2.addr) + '" data-lat="' + sp2.lat + '" data-lng="' + sp2.lng + '">' +
              '<svg class="ic"><use href="#i-pin"/></svg><span>' + esc(sp2.addr) + '</span><svg class="ic chev"><use href="#i-chev"/></svg>' +
            '</button>' +
            '<div class="sos-opt-foot">' +
              (String(sp2.tel || '').trim() ? '<button class="sos-tel-btn" data-tel="' + esc(sp2.tel) + '" data-label="' + esc(sp2.name) + ' ' + esc(sp2.tel) + '"><svg class="ic"><use href="#i-phone"/></svg><span>' + esc(sp2.tel) + '</span></button>' : '<span class="sos-no-tel">暂无电话</span>') +
              '<span class="sos-opt-tag">' + (on2 ? '已选地址' : '点击选择') + '</span>' +
            '</div>' +
          '</div>';
        }
      }
      list.innerHTML = sh;
      updateSosAction(selR ? selR.cat : null, selR);
      var carS = sosCar();
      if (carS) for (var cc = 0; cc < SOS_CATS.length; cc++) sosFetchRoutes(SOS_CATS[cc], carS);
      return;
    }
    var arr = sosSpotList(cat);
    var sel = sosSelected(cat, arr);
    var subEl = $('sos-subcats');
    if (subEl) {
      if (cat.subcats) {
        subEl.classList.remove('hidden');
        var curSub = S.sosSub || 'all', sh = '';
        for (var m = 0; m < cat.subcats.length; m++) {
          var sc = cat.subcats[m], cnt = 0;
          var srcSub = sosCatSpots(cat);
          for (var n = 0; n < srcSub.length; n++) if (sc.key === 'all' || srcSub[n].sub === sc.key) cnt++;
          sh += '<button class="sos-subcat' + (curSub === sc.key ? ' on' : '') + '" data-sub="' + sc.key + '">' + esc(sc.label) + '<em>' + cnt + '</em></button>';
        }
        subEl.innerHTML = sh;
      } else {
        subEl.classList.add('hidden');
        subEl.innerHTML = '';
      }
    }
    var hot = (cat.hotlines && S.sosSub && S.sosSub !== 'all' && cat.hotlines[S.sosSub]) || cat.hotline;
    var subLabel = '';
    if (cat.subcats && S.sosSub && S.sosSub !== 'all') {
      for (var q = 0; q < cat.subcats.length; q++) if (cat.subcats[q].key === S.sosSub) subLabel = cat.subcats[q].label;
    }
    var h = '<div class="glass sos-hero">' +
      '<span class="sos-ic t-' + cat.tone + '"><svg class="ic"><use href="#' + cat.icon + '"/></svg></span>' +
      '<div class="sos-hero-tt"><b>' + esc(cat.name) + '</b><span>' + (subLabel ? esc(subLabel) : esc(cat.sub)) + ' · ' + (SOS_NEAR_BUSY[cat.key] ? '正在搜索附近…' : ('共 ' + arr.length + ' 处可选')) + '</span></div>' +
      '<button class="sos-call" data-tel="' + esc(hot) + '" data-label="' + esc(cat.name) + (subLabel ? esc(subLabel) : '') + ' ' + esc(hot) + '"><svg class="ic"><use href="#i-phone"/></svg><b>' + esc(hot) + '</b></button>' +
    '</div>';
    if (cat.note) h += '<div class="sos-note-t">' + esc(cat.note) + '</div>';
    h += '<div class="sos-list-head"><span>就近地址</span><em>全范围按驾车距离排序</em></div>';
    for (var j = 0; j < arr.length; j++) {
      var it = arr[j], sp = it.spot;
      var on = sel && sel.spot.id === sp.id;
      h += '<div class="glass sos-opt' + (on ? ' on' : '') + '" data-pick="' + esc(sp.id) + '">' +
        '<div class="sos-opt-top">' +
          '<span class="sos-radio"></span>' +
          '<div class="sos-opt-tt"><b>' + esc(sp.name) + '</b><span>' + (sp.kind ? '<i class="sos-kind k-' + sp.kind + '">' + (sp.kind === 'life' ? '寿险' : '车险') + '</i>' : '') + esc(sp.tag || '') + (j === 0 ? '<i class="sos-rec">最近推荐</i>' : '') + '</span></div>' +
          '<span class="sos-dist">' + (it.dist ? '<i>' + (it.road ? '驾车' : '直线') + '</i><b>' + esc(it.dist) + '</b>' : '<i>距离未知</i>') + '</span>' +
        '</div>' +
        '<button class="sos-addr" data-name="' + esc(sp.name) + '" data-addr="' + esc(sp.addr) + '" data-lat="' + sp.lat + '" data-lng="' + sp.lng + '">' +
          '<svg class="ic"><use href="#i-pin"/></svg><span>' + esc(sp.addr) + '</span><svg class="ic chev"><use href="#i-chev"/></svg>' +
        '</button>' +
        '<div class="sos-opt-foot">' +
          (String(sp.tel || '').trim() ? '<button class="sos-tel-btn" data-tel="' + esc(sp.tel) + '" data-label="' + esc(sp.name) + ' ' + esc(sp.tel) + '"><svg class="ic"><use href="#i-phone"/></svg><span>' + esc(sp.tel) + '</span></button>' : '<span class="sos-no-tel">暂无电话</span>') +
          '<span class="sos-opt-tag">' + (on ? '已选地址' : '点击选择') + '</span>' +
        '</div>' +
      '</div>';
    }
    if (!arr.length) h += '<div class="glass sos-empty">' + (SOS_NEAR_BUSY[cat.key] ? '正在获取附近地点…' : '附近没有找到相关地点，可直接拨打上方电话或换个关键词搜索') + '</div>';
    list.innerHTML = h;
    updateSosAction(cat, sel);
    sosFetchRoutes(cat, sosCar());
    sosNearbyRefresh();
  }
  function openSosPage() {
    S.sosOpen = true;
    S.sosQuery = '';
    SOS_SEARCH_SEL = '';
    var si = $('sos-search-input'), sc = $('sos-search-clear');
    if (si) si.value = '';
    if (sc) sc.classList.add('hidden');
    var pg = $('sos-page');
    if (!pg) return;
    pg.classList.remove('hidden');
    renderSosPage();
    if (S.loggedIn) refreshAll(false, true);
  }
  function closeSosPage() {
    if (!S.sosOpen) return;
    S.sosOpen = false;
    $('sos-page').classList.add('hidden');
  }
  function sosDial(tel, label) {
    if (!tel) return;
    toast('正在拨打 ' + (label || tel) + '…');
    if (N && N.callPhone) { try { N.callPhone(String(tel)); return; } catch (e) {} }
    try { window.location.href = 'tel:' + String(tel).replace(/[^\d+]/g, ''); } catch (e) {}
  }
  function mapLabel(value) {
    var s = String(value == null ? '' : value).trim();
    return /^(?:[-—]+|null|undefined)$/i.test(s) ? '' : s;
  }
  function hasMapPoint(lat, lng) {
    var a = mapLabel(lat), b = mapLabel(lng);
    return !!(a && b && isFinite(a) && isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && (+a || +b));
  }
  function openDestination(lat, lng, name, addr, fallback) {
    name = mapLabel(name); addr = mapLabel(addr);
    var title = name || addr || fallback || '目的地';
    try {
      if (hasMapPoint(lat, lng) && N && N.openMap) {
        N.openMap(String(lat).trim(), String(lng).trim(), title);
        return;
      }
      var query = (name && addr && name !== addr) ? name + ' ' + addr : name || addr;
      if (query && N && N.openMapSearch) { N.openMapSearch(query); return; }
      toast(query || '暂无可用的目的地信息');
    } catch (e) { toast('打开地图失败'); }
  }
  function sosOpenAddress(el) {
    openDestination(el.getAttribute('data-lat'), el.getAttribute('data-lng'),
      el.getAttribute('data-name'), el.getAttribute('data-addr'), '急救地点');
  }

/* ---------------- 服务页（官方账号数据同步） ---------------- */
  var SVC_P = '/collect-public/v1/service/appointment';
  var SVC_FALLBACK_CITY = { provinceName: '安徽省', provinceCode: 'AH0000', cityName: '马鞍山市', cityCode: 'AH1400' };
  var SVC_FALLBACK_COORD = { lat: 31.567424, lng: 118.192123 };
  var SVC_APPT_SEQ = 0;
  var SVC_RECORD_EMPTY = {
    book: ['暂无预约记录', '预约保养、维修后，记录会同步显示在这里'],
    visit: ['暂无进店记录', '车辆完成进店服务后，记录会同步显示在这里'],
    pickup: ['暂无取送记录', '预约上门取送车后，可在这里查看取送进度'],
    maint: ['暂无维保记录', '车辆保养或维修完成后，维保记录会同步显示在这里'],
    smart: ['暂无智能服务记录', '使用智能服务后，记录会同步显示在这里']
  };

  function svcVin() { return S.vin || ''; }
  function svcEnc(v) { return encodeURIComponent(String(v == null ? '' : v)); }
  function svcPad2(n) { return (n < 10 ? '0' : '') + n; }
  function svcFmtToday() {
    var d = new Date();
    return d.getFullYear() + '-' + svcPad2(d.getMonth() + 1) + '-' + svcPad2(d.getDate());
  }
  function svcFmtDateCN(d) {
    var m = String(d || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return d ? String(d) : '—';
    return m[1] + '年' + svcPad2(Number(m[2])) + '月' + svcPad2(Number(m[3])) + '日';
  }
  function svcFmtDateDot(d) {
    var m = String(d || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return '—';
    return m[1] + '.' + svcPad2(Number(m[2])) + '.' + svcPad2(Number(m[3]));
  }

  /* 通用 hqapp（fawcshop）业务接口：原生 Api.hqRequest 代理，返回 { ok, code, data, msg } */
  function hqReq(method, path, body) {
    if (!N || !N.hqRequest) {
      return Promise.resolve({ ok: false, code: 0, data: null, msg: '当前客户端不支持账号数据同步，请更新安装包' });
    }
    return call('hqRequest', method, path, body ? JSON.stringify(body) : '').then(function (r) {
      if (!r) return { ok: false, code: 0, data: null, msg: '网络异常，请稍后重试' };
      if (r.expired) { try { handleExpired(); } catch (e) {} return { ok: false, code: -1, data: null, msg: '登录已过期，请重新登录' }; }
      var o = null;
      try { o = JSON.parse(r.body || '{}'); } catch (e) {}
      if (!o) return { ok: false, code: 0, data: null, msg: r.msg || '数据解析失败' };
      var code = String(o.code != null ? o.code : (o.statusCode != null ? o.statusCode : ''));
      var ok = code === '000000' || code === '0' || code === '10001';
      return {
        ok: ok, code: code, data: o.data,
        msg: o.msg || o.message || (ok ? '' : (r.msg || '请求失败'))
      };
    });
  }
  function hqOpenUrl(url) {
    if (!url) return;
    if (N && N.openUrl) {
      try { N.openUrl(String(url)); return; } catch (e) {}
    }
    try { window.open(url, '_blank'); } catch (e) { toast('请复制链接到浏览器打开'); }
  }

  /* ---------- 城市 / 坐标 ---------- */
  function svcCityTree() { return window.HQ_CITY_TREE || []; }
  function svcFindCity(provinceName, cityName) {
    var tree = svcCityTree();
    for (var i = 0; i < tree.length; i++) {
      if (provinceName && tree[i].label !== provinceName) continue;
      var ch = tree[i].children || [];
      for (var j = 0; j < ch.length; j++) {
        if (!cityName || ch[j].label === cityName) {
          return { provinceName: tree[i].label, provinceCode: tree[i].value, cityName: ch[j].label, cityCode: ch[j].value };
        }
      }
    }
    return null;
  }
  function svcGuessCity() {
    var text = [S.locFull || '', S.locAddr || '', S.locTitle || ''].join(' ');
    if (text) {
      var tree = svcCityTree();
      for (var i = 0; i < tree.length; i++) {
        var ch = tree[i].children || [];
        for (var j = 0; j < ch.length; j++) {
          var label = String(ch[j].label || '');
          if (!label || label.indexOf('直辖') >= 0) continue;
          var short = label.replace(/市$/, '').replace(/地区$/, '').replace(/自治州$/, '').replace(/盟$/, '');
          if (text.indexOf(label) >= 0 || (short.length >= 2 && text.indexOf(short) >= 0)) {
            return { provinceName: tree[i].label, provinceCode: tree[i].value, cityName: label, cityCode: ch[j].value };
          }
        }
      }
    }
    return svcFindCity('安徽省', '马鞍山市') || SVC_FALLBACK_CITY;
  }
  function svcGetCity() {
    if (!S.svcCity) S.svcCity = svcGuessCity();
    return S.svcCity;
  }
  function svcCoords() {
    if (S.loc && S.loc.latitude != null && S.loc.longitude != null) {
      var g = wgs2gcj(S.loc.latitude, S.loc.longitude);
      var la = Number(g.lat), lo = Number(g.lng);
      if (!isNaN(la) && !isNaN(lo)) return { lat: la.toFixed(6), lng: lo.toFixed(6) };
    }
    return { lat: String(SVC_FALLBACK_COORD.lat), lng: String(SVC_FALLBACK_COORD.lng) };
  }
  function svcCoordKey(city, coords) {
    return city.cityCode + '|' + (Math.round(Number(coords.lat) * 100) / 100) + ',' + (Math.round(Number(coords.lng) * 100) / 100);
  }

  /* ---------- 门店 ---------- */
  function svcNormalizeDealer(d) {
    var rawDist = d && d.user_distance != null ? d.user_distance : (d ? d.userDistance : null);
    var n = rawDist == null || rawDist === '' ? NaN : Number(rawDist);
    var km = isNaN(n) ? '—' : (n / 1000).toFixed(1);
    return {
      dealerCode: String((d && d.dealerCode) || ''),
      name: String((d && (d.dealerName || d.dealerShortName)) || ''),
      addr: String((d && (d.address || d.mainbusinessAddress)) || ''),
      tel: String((d && (d.serviceCall || d.salesHotline)) || ''),
      lat: String((d && d.latitude) || ''),
      lng: String((d && d.longitude) || ''),
      distKm: km,
      raw: d || {}
    };
  }
  function svcFetchDealerList(city, coords) {
    var c = coords || svcCoords();
    var path = '/hqService/api/thirdparty/dealer/getDealerListByPostionV3?cityCode=' + svcEnc(city.cityCode)
      + '&lon=' + svcEnc(c.lng) + '&lat=' + svcEnc(c.lat) + '&ifService=1';
    return hqReq('GET', path).then(function (res) {
      if (!res.ok) return { ok: false, msg: res.msg || '门店同步失败', list: [] };
      var arr = res.data && res.data.result;
      if (!Array.isArray(arr)) arr = [];
      var list = [];
      for (var i = 0; i < arr.length; i++) {
        var it = arr[i];
        if (!it || !it.dealerCode || it.dealerCode === '-' || String(it.dealerName || '').indexOf('没有') >= 0) continue;
        var nd = svcNormalizeDealer(it);
        if (nd.dealerCode && nd.name) list.push(nd);
      }
      return { ok: true, list: list };
    });
  }
  function svcPrimaryDealer() {
    if (S.svcDealer && S.svcDealer.list && S.svcDealer.list.length) return S.svcDealer.list[0];
    if (S.appt && S.appt.dealer) return S.appt.dealer;
    return null;
  }
  function svcCallStore() {
    var d = svcPrimaryDealer();
    if (!d || !d.tel || d.tel === '-') { toast('暂未同步到门店电话'); return; }
    sosDial(d.tel, d.name);
  }
  function navigateToDealer(d) {
    if (!d) { toast('暂未同步到附近门店'); return; }
    openDestination(d.lat, d.lng, d.name, d.addr, '附近门店');
  }
  function svcNavStore() {
    navigateToDealer(svcPrimaryDealer());
  }
  function svcOpenNearby() {
    toast('正在打开附近充电站…');
    try {
      if (N && N.openMapSearch) { N.openMapSearch('附近充电站'); return; }
    } catch (e) {}
    toast('请在系统地图中搜索“充电站”');
  }
  function svcScanCharge() {
    if (!N || !N.scanQr) { toast('当前设备不支持扫码'); return; }
    toast('请对准充电桩二维码…');
    call('scanQr').then(function (r) {
      if (!r) return;
      if (r.ok && r.text) {
        openSheet('<h3>充电桩二维码</h3><p>已识别二维码内容：</p><div class="svc-sheet-code">' + esc(r.text) + '</div><p>请按充电桩屏幕提示完成充电；如为运营商二维码，可在微信 / 支付宝中打开。</p>');
      } else if (r.msg && r.msg.indexOf('取消') < 0) toast(r.msg);
    });
  }
  function svcOpenFavSheet() {
    openSheet('<h3>收藏充电站</h3><p>收藏常用充电站，下次补能一键直达。</p>' +
      '<div class="svc-empty"><svg class="ic"><use href="#i-star"/></svg>暂无收藏充电站<span>在附近充电站中选择常去的站点即可收藏</span></div>' +
      '<button class="btn primary" id="svc-fav-nearby">查看附近充电站</button>');
    var b = $('svc-fav-nearby');
    if (b) b.addEventListener('click', function () { closeSheet(); setTimeout(svcOpenNearby, 140); });
  }
  function svcOpenChargeHistory() {
    openSheet('<h3>充电记录</h3><p>您的充电订单与充电电量将在此显示。</p>' +
      '<div class="svc-empty"><svg class="ic"><use href="#i-zap"/></svg>暂无充电记录<span>完成充电后，记录会自动同步到这里</span></div>');
  }
  function svcStoreCardHtml() {
    var d = svcPrimaryDealer();
    if (!d) {
      return '<div class="svc-sheet-card"><b>暂无授权门店</b><span><svg class="ic"><use href="#i-pin"/></svg>' + esc((S.svcDealer && S.svcDealer.error) || '附近门店尚未同步') + '</span></div>';
    }
    return '<div class="svc-sheet-card"><b>' + esc(d.name) + '</b>' +
      '<span><svg class="ic"><use href="#i-pin"/></svg>' + esc(d.addr || '—') + '</span>' +
      '<div class="svc-sheet-meta"><span>距您 ' + esc(d.distKm === '—' ? '—' : d.distKm + ' km') + ' · 距离近</span><span>' + esc(d.tel || '—') + '</span></div></div>';
  }
  function svcOpenStoreSheet() {
    var selectedDealer = svcPrimaryDealer();
    if (!selectedDealer) { toast('附近门店尚未同步完成'); syncServiceOverview(true); return; }
    openSheet('<h3>附近门店</h3><p>红旗授权门店 · 维保预约・道路救援</p>' + svcStoreCardHtml() +
      '<div class="svc-sheet-btns"><button class="btn primary" id="svc-sheet-call"><svg class="ic"><use href="#i-phone"/></svg>电话咨询</button><button class="btn ghost" id="svc-sheet-nav"><svg class="ic"><use href="#i-nav"/></svg>导航到店</button></div>');
    var c = $('svc-sheet-call'), n = $('svc-sheet-nav');
    if (c) c.addEventListener('click', function () { closeSheet(); setTimeout(svcCallStore, 140); });
    if (n) n.addEventListener('click', function () { closeSheet(); setTimeout(function () { navigateToDealer(selectedDealer); }, 140); });
  }

  /* ---------- 保养计划 ---------- */
  function svcPlanTexts(data) {
    var t = data || {};
    var rec = t.lastMaintenanceDate
      ? ('您于' + svcFmtDateCN(t.lastMaintenanceDate) + '在' + (t.lastMaintenanceDealerName || '授权服务中心') + '进行了保养，当时里程数为' + (t.lastMaintenanceMileage != null && t.lastMaintenanceMileage !== '' ? t.lastMaintenanceMileage : '—') + '公里。')
      : '您还处于新车阶段，暂时没有保养记录。';
    var next;
    if (t.nextMaintenanceStartDate && t.nextMaintenanceEndDate) {
      next = '建议您于' + svcFmtDateCN(t.nextMaintenanceStartDate) + '至' + svcFmtDateCN(t.nextMaintenanceEndDate)
        + '或里程数为' + (t.mileageStart != null && t.mileageStart !== '' ? t.mileageStart : '—') + '公里至'
        + (t.mileageEnd != null && t.mileageEnd !== '' ? t.mileageEnd : '—') + '公里（时间或里程二者以先到为准）及时进店保养，以保证您享有终身质保权利。';
    } else {
      next = '暂未查询到下次保养信息。';
    }
    var isNev = false;
    try { isNev = /E-QM|EHS9|EV|纯电|新能源/i.test(JSON.stringify(S.vehicle || {})); } catch (e) {}
    var check = isNev
      ? '进行全车重要部件的检查，包括高压电气系统、冷却系统、底盘和车身等。'
      : '进行全车重要部件的检查，包括发动机基本部件、点火系统、燃油及排气净化系统、底盘和车身等。';
    var names = [];
    (t.fixedMaterialList || []).forEach(function (x) { if (x && x.partName) names.push(x.partName); });
    (t.floatMaterialList || []).forEach(function (x) { if (x && x.partName) names.push(x.partName); });
    var exchange = names.length
      ? ('本次保养需为您的爱车更换' + names.join('、') + '等，因车辆使用情况不同，具体更换项目以体验中心告知为准。')
      : '本次保养只做车辆检查，不涉及备件更换。';
    return { record: rec, next: next, check: check, exchange: exchange };
  }
  function loadMaintenancePlan(force) {
    S.svcPlan = S.svcPlan || { loaded: false, loading: false, data: null, error: '', pending: null };
    if (S.svcPlan.loading && S.svcPlan.pending) return S.svcPlan.pending;
    if (!force && S.svcPlan.loaded && S.svcPlan.data) {
      renderServiceOverview();
      if (S.planOpen) renderPlanPage();
      return Promise.resolve(S.svcPlan);
    }
    S.svcPlan.loading = true; S.svcPlan.error = '';
    renderServiceOverview();
    if (S.planOpen) renderPlanPage();
    var path = '/collect-public/v1/maintenance/findAllByVin?vin=' + svcEnc(svcVin())
      + '&intoFactoryDate=' + svcFmtToday() + '&currentMileage=1';
    var p = hqReq('GET', path).then(function (res) {
      S.svcPlan.loading = false; S.svcPlan.pending = null;
      if (!res.ok) {
        S.svcPlan.error = res.msg || '保养计划同步失败';
      } else {
        var r = res.data && res.data.result;
        var d = Array.isArray(r) ? r[0] : r;
        if (d) {
          S.svcPlan.data = d; S.svcPlan.loaded = true; S.svcPlan.error = ''; S.svcPlan.ts = Date.now();
        } else {
          S.svcPlan.data = null; S.svcPlan.loaded = true; S.svcPlan.error = '暂无保养计划数据';
        }
      }
      renderServiceOverview();
      if (S.planOpen) renderPlanPage();
      if (S.rightsOpen && S.rightsTab === 'free') renderRightsPage();
      return S.svcPlan;
    });
    S.svcPlan.pending = p;
    return p;
  }
  function renderPlanPage() {
    var body = $('plan-body'); if (!body) return;
    var pl = S.svcPlan || {};
    if (pl.loading && !pl.data) {
      body.innerHTML = '<div class="plan-state">正在同步保养计划…</div>';
      return;
    }
    if (!pl.data) {
      body.innerHTML = '<div class="plan-state err">' + esc(pl.error || '保养计划同步失败')
        + '<br><button class="plan-retry" id="plan-retry">重新加载</button></div>';
      return;
    }
    var tx = svcPlanTexts(pl.data);
    body.innerHTML = '<div class="glass plan-doc">' +
      '<div class="plan-item"><div class="plan-h"><span class="plan-ic"><svg class="ic"><use href="#i-record"/></svg></span><h3>保养记录</h3></div><p>' + esc(tx.record) + '</p></div>' +
      '<div class="plan-item"><div class="plan-h"><span class="plan-ic"><svg class="ic"><use href="#i-cal"/></svg></span><h3>下次保养信息</h3></div><p>' + esc(tx.next) + '</p></div>' +
      '<div class="plan-item"><div class="plan-h"><span class="plan-ic"><svg class="ic"><use href="#i-doc"/></svg></span><h3>下次保养检查项目</h3></div><p>' + esc(tx.check) + '</p></div>' +
      '<div class="plan-item"><div class="plan-h"><span class="plan-ic"><svg class="ic"><use href="#i-refresh"/></svg></span><h3>下次保养更换项目</h3></div><p>' + esc(tx.exchange) + '</p></div>' +
      '</div>' +
      '<div class="plan-actions"><button class="btn primary" id="plan-book"><svg class="ic"><use href="#i-cal"/></svg>预约保养</button><button class="btn ghost" id="plan-call"><svg class="ic"><use href="#i-phone"/></svg>联系门店</button></div>' +
      '<div class="pad-b"></div>';
  }
  function openPlanPage() {
    closeApptPage(); closeRightsPage(); closeRecordsPage();
    S.planOpen = true;
    var pg = $('plan-page'); if (!pg) return;
    pg.classList.remove('hidden');
    var body = $('plan-body'); if (body) body.scrollTop = 0;
    renderPlanPage();
    loadMaintenancePlan(true);
  }
  function closePlanPage() {
    if (!S.planOpen) return;
    S.planOpen = false;
    var pg = $('plan-page'); if (pg) pg.classList.add('hidden');
  }

  /* ---------- 服务总览（首页三卡片账号同步） ---------- */
  function renderServiceOverview() {
    var note = $('svc-maint-note');
    if (note) {
      var pl = S.svcPlan || {};
      var p = pl.data;
      if (p) {
        if (p.nextMaintenanceStartDate && p.nextMaintenanceEndDate && p.mileageStart != null && p.mileageEnd != null) {
          note.innerHTML = '请于<span class="svc-hl">' + esc(svcFmtDateDot(p.nextMaintenanceStartDate) + '-' + svcFmtDateDot(p.nextMaintenanceEndDate))
            + '</span>时间内 或<span class="svc-hl">' + esc(String(p.mileageStart) + 'KM-' + String(p.mileageEnd) + 'KM')
            + '</span>里程内<span class="svc-nw">（时间或里程以先到者为准）</span>及时进店保养，<span class="svc-nw">确保您享有终身保修权益</span>';
        } else {
          note.textContent = '暂未获取到下次保养计划，点击查看详情';
        }
      } else if (pl.loading) {
        note.textContent = '正在同步保养计划…';
      } else if (pl.error) {
        note.textContent = '保养计划同步失败，点击重试';
      } else {
        note.textContent = '正在同步保养计划…';
      }
    }
    var sd = S.svcDealer || {};
    var d = sd.list && sd.list.length ? sd.list[0] : null;
    var loading = !!sd.loading;
    var nm = $('svc-store-name'), ad = $('svc-store-addr'), more = $('svc-store-more');
    var tel = $('svc-store-tel-txt'), distB = $('svc-store-dist-b'), img = $('svc-store-img'), photo = $('svc-store-photo');
    if (d) {
      if (nm) nm.textContent = d.name;
      if (ad) ad.textContent = d.addr || '—';
      if (more) more.textContent = d.distKm !== '—' ? ('距您 ' + d.distKm + ' km') : '附近授权门店';
      if (tel) tel.textContent = d.tel || '—';
      if (distB) distB.textContent = d.distKm !== '—' ? (d.distKm + ' km') : '—';
      if (img) img.alt = d.name;
      if (photo) photo.setAttribute('aria-label', '查看' + d.name);
    } else {
      if (nm) nm.textContent = loading ? '正在同步门店…' : (sd.error ? '门店同步失败' : '暂无授权门店');
      if (ad) ad.textContent = sd.error ? sd.error : '—';
      if (more) more.textContent = loading ? '同步中…' : '—';
      if (tel) tel.textContent = '—';
      if (distB) distB.textContent = '—';
    }
  }
  function loadPickupPolicy(force) {
    S.svcPickup = S.svcPickup || { loaded: false, loading: false, isMatchPolicy: false, remainCount: 0, error: '', pending: null };
    if (S.svcPickup.loading && S.svcPickup.pending) return S.svcPickup.pending;
    if (!force && S.svcPickup.loaded) return Promise.resolve(S.svcPickup);
    S.svcPickup.loading = true;
    var p = hqReq('POST', SVC_P + '/queryPolicyAndRemainCount', { vin: svcVin() }).then(function (res) {
      S.svcPickup.loading = false; S.svcPickup.pending = null;
      if (res.ok && res.data) {
        S.svcPickup.loaded = true; S.svcPickup.isMatchPolicy = Number(res.data.isMatchPolicy) === 1;
        S.svcPickup.remainCount = Number(res.data.remainCount || 0); S.svcPickup.error = '';
      } else {
        S.svcPickup.loaded = true; S.svcPickup.error = res.msg || '取送车权益同步失败';
      }
      S.svcPickup.ts = Date.now();
      if (S.apptOpen && S.appt) svcApplyPickupToAppt();
      if (S.rightsOpen) renderRightsPage();
      return S.svcPickup;
    });
    S.svcPickup.pending = p;
    return p;
  }
  function syncServiceOverview(force) {
    if (!S.loggedIn) return Promise.resolve();
    var city = svcGetCity();
    var tasks = [];
    tasks.push(loadMaintenancePlan(!!force));
    tasks.push(loadPickupPolicy(!!force));
    var coords = svcCoords();
    var key = svcCoordKey(city, coords);
    if (force || !S.svcDealer || !S.svcDealer.loaded || S.svcDealer.key !== key) {
      if (S.svcDealer && S.svcDealer.loading && S.svcDealer.pending) {
        tasks.push(S.svcDealer.pending);
      } else {
        S.svcDealer = S.svcDealer || {};
        S.svcDealer.loading = true; S.svcDealer.key = key; S.svcDealer.city = city; S.svcDealer.error = '';
        renderServiceOverview();
        var p = svcFetchDealerList(city, coords).then(function (r) {
          S.svcDealer.loaded = true; S.svcDealer.loading = false; S.svcDealer.pending = null;
          S.svcDealer.list = r.list || []; S.svcDealer.error = r.ok ? '' : (r.msg || '门店同步失败');
          S.svcDealer.ts = Date.now();
          renderServiceOverview();
          return r;
        });
        S.svcDealer.pending = p;
        tasks.push(p);
      }
    } else {
      renderServiceOverview();
    }
    return Promise.all(tasks);
  }

  /* ---------- 服务权益 ---------- */
  function openRightsPage(tab) {
    closeApptPage(); closeRecordsPage(); closePlanPage();
    S.rightsOpen = true;
    S.rightsTab = tab || 'warranty';
    var pg = $('rights-page'); if (!pg) return;
    pg.classList.remove('hidden');
    renderRightsPage();
    var body = $('rights-body'); if (body) body.scrollTop = 0;
    loadPickupPolicy(false).then(function () { if (S.rightsOpen) renderRightsPage(); });
    loadMaintenancePlan(false).then(function () { if (S.rightsOpen) renderRightsPage(); });
  }
  function closeRightsPage() {
    if (!S.rightsOpen) return;
    S.rightsOpen = false;
    var pg = $('rights-page'); if (pg) pg.classList.add('hidden');
  }
  function renderRightsPage() {
    var tabs = $('rights-tabs');
    if (tabs) Array.prototype.forEach.call(tabs.querySelectorAll('button'), function (b) { b.classList.toggle('on', b.getAttribute('data-rt') === S.rightsTab); });
    var body = $('rights-body'); if (!body) return;
    var sd = svcPrimaryDealer();
    var storeTel = sd && sd.tel ? sd.tel : '';
    var pu = S.svcPickup || {};
    var h = '';
    if (S.rightsTab === 'rescue') {
      h = '<div class="glass rights-doc">' +
        '<h3 class="rights-title">道路救援服务</h3>' +
        '<p class="rights-lead">车辆因故障、事故、亏电等原因无法正常行驶时，可联系红旗授权经销商，或通过急救呼叫页按所在位置查找附近的救援与维修资源。</p>' +
        '<div class="rights-feats">' +
        '<div class="rights-feat"><span class="rights-feat-ic"><svg class="ic"><use href="#i-wrench"/></svg></span><div><b>故障救援</b><span>车辆抛锚、无法启动时联系门店获取拖车或现场协助</span></div></div>' +
        '<div class="rights-feat"><span class="rights-feat-ic"><svg class="ic"><use href="#i-zap"/></svg></span><div><b>搭电与换胎</b><span>电瓶亏电、轮胎故障时可按位置查找附近汽修资源</span></div></div>' +
        '<div class="rights-feat"><span class="rights-feat-ic"><svg class="ic"><use href="#i-shield"/></svg></span><div><b>事故协助</b><span>发生事故时优先确保人员安全，必要时拨打122 / 120，并联系保险公司与门店</span></div></div>' +
        '</div>' +
        '<button class="btn primary" id="rights-rescue-sos"><svg class="ic"><use href="#i-phone"/></svg>打开急救呼叫</button>' +
        '<button class="btn ghost" id="rights-rescue-call"><svg class="ic"><use href="#i-phone"/></svg>致电 ' + esc(storeTel || '门店') + '</button>' +
        '</div><p class="rights-foot-note">具体救援范围、次数及费用标准以红旗官方权益政策与授权经销商告知为准。</p>';
    } else if (S.rightsTab === 'pickup') {
      var badge = !pu.loaded ? '正在同步…' : (pu.isMatchPolicy ? ('免费取送剩余' + (pu.remainCount || 0) + '次') : '暂不满足条件');
      h = '<div class="glass rights-doc">' +
        '<div class="svc-rights"><span class="svc-rights-ic"><svg class="ic"><use href="#i-car"/></svg></span><div class="svc-rights-txt"><b>上门取送车 <em>' + esc(badge) + '</em></b><span>预约维保时开启取车服务，门店安排上门取车与完工送回。</span></div></div>' +
        '<p>取车服务适用于保养、维修等进店场景。提交预约时开启「取车服务」，服务顾问将与您电话确认取车时间与地点。</p>' +
        '<p>收费标准参考代驾服务市场价，最终与体验中心协定。</p>' +
        '<div class="rights-steps">' +
        '<div class="rights-step">在「服务预约」中选择预约项目并开启取车服务</div>' +
        '<div class="rights-step">门店服务顾问致电确认取车时间与地点</div>' +
        '<div class="rights-step">代驾上门取车并送至授权门店</div>' +
        '<div class="rights-step">服务完成后由门店安排送回车辆</div>' +
        '</div>' +
        '<button class="btn primary" id="rights-pickup-book"><svg class="ic"><use href="#i-cal"/></svg>预约取送车</button>' +
        '</div>';
    } else if (S.rightsTab === 'free') {
      var pl = S.svcPlan || {}, pd = pl.data, timeTxt = '—', kmTxt = '—', lastDate = '—', lastKm = '—';
      if (pd) {
        if (pd.nextMaintenanceStartDate && pd.nextMaintenanceEndDate) timeTxt = svcFmtDateDot(pd.nextMaintenanceStartDate) + '-' + svcFmtDateDot(pd.nextMaintenanceEndDate);
        if (pd.mileageStart != null && pd.mileageEnd != null) kmTxt = String(pd.mileageStart) + '-' + String(pd.mileageEnd) + ' km';
        if (pd.lastMaintenanceDate) lastDate = svcFmtDateDot(pd.lastMaintenanceDate);
        if (pd.lastMaintenanceMileage != null && pd.lastMaintenanceMileage !== '') lastKm = String(pd.lastMaintenanceMileage) + ' km';
      }
      var freeHint = '';
      if (pl.loading && !pd) freeHint = '<p class="svc-sheet-hint">正在同步保养计划…</p>';
      else if (pl.error && !pd) freeHint = '<p class="svc-sheet-hint">' + esc(pl.error) + '</p>';
      h = '<div class="glass rights-doc">' +
        '<h3 class="rights-title">免费保养权益</h3>' +
        '<p class="rights-lead">按《保养手册》规定的保养周期及项目在红旗授权经销商处实施保养，是持续享有终身免费保修权益的条件之一。时间或里程以先到者为准。</p>' +
        '<div class="svc-plan-grid">' +
        '<div><span>保养时间窗</span><b>' + esc(timeTxt) + '</b></div>' +
        '<div><span>保养里程窗</span><b>' + esc(kmTxt) + '</b></div>' +
        '<div><span>上次保养日期</span><b>' + esc(lastDate) + '</b></div>' +
        '<div><span>上次保养里程</span><b>' + esc(lastKm) + '</b></div>' +
        '</div>' + freeHint +
        '<button class="btn primary" id="rights-free-plan"><svg class="ic"><use href="#i-record"/></svg>查看保养计划</button>' +
        '<button class="btn ghost" id="rights-free-book"><svg class="ic"><use href="#i-cal"/></svg>立即预约保养</button>' +
        '</div>';
    } else {
      h = '<div class="glass rights-doc">' +
        '<h3 class="rights-title">红旗终身免费保修政策整体说明</h3>' +
        '<p>1.产品包修期结束后至车辆报废前，如同时符合以下条件，适用车辆出现产品质量问题时，为适用车辆提供终身免费修理服务（红旗使用原厂备件（包括红旗再制造件）依据合理有效方法提供终身免费修理服务，包括免除工时费和材料费）：</p>' +
        '<p class="rights-ind">第一，首任车主，即车辆所有权未发生变更（以机动车登记证书中注册转移登记信息为准）；</p>' +
        '<p class="rights-ind">第二，车辆未因事故损伤更换前副车架、前地板、纵梁、后副车架、中后地板、顶盖、车身、发动机、发动机缸体、变速箱、动力电池总成、电驱动系统总成或转向机（因车辆质量问题造成上述更换的除外），或车辆上述事故损伤维修均在红旗经销商处进行并使用原厂配件；</p>' +
        '<p class="rights-ind">第三，按《保养手册》规定的保养周期及项目在红旗授权经销商处实施保养。</p>' +
        '<p>2.终身免费保修仅限非营运车辆。</p>' +
        '<p>3.自费换上件、易损耗零部件和特殊零部件的种类及保修政策参见《保养手册》。</p>' +
        '<p class="rights-ver">2024年11月版</p>' +
        '</div>';
    }
    body.innerHTML = h;
    var b;
    if ((b = $('rights-rescue-sos'))) b.addEventListener('click', function () { closeRightsPage(); openSosPage(); });
    if ((b = $('rights-rescue-call'))) b.addEventListener('click', svcCallStore);
    if ((b = $('rights-pickup-book'))) b.addEventListener('click', function () { openApptPage({ project: '保养', pickup: true }); });
    if ((b = $('rights-free-plan'))) b.addEventListener('click', openPlanPage);
    if ((b = $('rights-free-book'))) b.addEventListener('click', function () { openApptPage({ project: '保养' }); });
  }

  /* ---------- 服务记录（五个 tab 均实时同步官方接口） ---------- */
  function svcEvalUrlAppt(it) {
    var host = 'market-resource-activity.faw.cn';
    if (it.pickUpNo || it.deliverNo) {
      return 'https://' + host + '/introduction/rate?evaluateId=4&answerCode=' + svcEnc(it.id)
        + '&remarks2=' + svcEnc(it.pickUpNo || '') + '&remarks3=' + svcEnc(it.deliverNo || '');
    }
    return 'https://' + host + '/introduction/rate?evaluateId=2&answerCode=' + svcEnc(it.id);
  }
  function svcEvalUrlMaint(it) {
    var ans = [it.vin || svcVin(), it.ownerCode || '', it.roNo || ''].join('_');
    return 'https://market-resource-activity.faw.cn/introduction/rate?evaluateId=16&answerCode=' + svcEnc(ans);
  }
  function svcEvalUrlPickup(it) {
    return 'https://market-resource-activity.faw.cn/introduction/rate?evaluateId=4&answerCode=' + svcEnc(it.id)
      + '&remarks2=' + svcEnc(it.orderNo || '');
  }
  function svcFetchRecords(tab) {
    var vin = svcVin();
    if (tab === 'book') {
      return hqReq('POST', SVC_P + '/list?vin=' + svcEnc(vin), { vin: vin }).then(function (res) {
        return res.ok ? { ok: true, list: Array.isArray(res.data) ? res.data : [] } : { ok: false, msg: res.msg || '预约记录同步失败', list: [] };
      });
    }
    if (tab === 'visit') {
      return hqReq('GET', SVC_P + '/process/queryProcessList?vin=' + svcEnc(vin)).then(function (res) {
        var list = res.ok && res.data && Array.isArray(res.data.voList) ? res.data.voList : [];
        return res.ok ? { ok: true, list: list } : { ok: false, msg: res.msg || '进店记录同步失败', list: [] };
      });
    }
    if (tab === 'pickup') {
      return hqReq('GET', SVC_P + '/qryVehiclePickupOrderMergeList?pageNum=1&pageSize=10&vin=' + svcEnc(vin)).then(function (res) {
        var list = res.ok && res.data && Array.isArray(res.data.data) ? res.data.data : [];
        return res.ok ? { ok: true, list: list } : { ok: false, msg: res.msg || '取送记录同步失败', list: [] };
      });
    }
    if (tab === 'maint') {
      return hqReq('POST', SVC_P + '/queryMaintenanceList?vin=' + svcEnc(vin), { vin: vin }).then(function (res) {
        return res.ok ? { ok: true, list: Array.isArray(res.data) ? res.data : [] } : { ok: false, msg: res.msg || '维保记录同步失败', list: [] };
      });
    }
    return hqReq('POST', '/lxx/diagnosis/selectWorkOrderList', {}).then(function (res) {
      return res.ok ? { ok: true, list: Array.isArray(res.data) ? res.data : [] } : { ok: false, msg: res.msg || '智能服务记录同步失败', list: [] };
    });
  }
  function loadRecordsTab(tab, force) {
    S.rec = S.rec || { data: {}, loading: {}, error: {}, loadedAt: {}, pending: {} };
    if (!S.rec.data) S.rec.data = {};
    if (!S.rec.loading) S.rec.loading = {};
    if (!S.rec.error) S.rec.error = {};
    if (!S.rec.loadedAt) S.rec.loadedAt = {};
    if (!S.rec.pending) S.rec.pending = {};
    if (S.rec.loading[tab] && S.rec.pending[tab]) return S.rec.pending[tab];
    if (!force && S.rec.data[tab] && (Date.now() - (S.rec.loadedAt[tab] || 0) < 15000)) {
      return Promise.resolve({ ok: true, list: S.rec.data[tab] });
    }
    S.rec.loading[tab] = true; S.rec.error[tab] = '';
    if (S.recordsOpen && S.recordsTab === tab) renderRecordsPage();
    var p = svcFetchRecords(tab).then(function (r) {
      S.rec.loading[tab] = false; S.rec.pending[tab] = null;
      if (r.ok) { S.rec.data[tab] = r.list; S.rec.loadedAt[tab] = Date.now(); S.rec.error[tab] = ''; }
      else { S.rec.error[tab] = r.msg || '同步失败'; }
      if (S.recordsOpen && S.recordsTab === tab) renderRecordsPage();
      return r;
    });
    S.rec.pending[tab] = p;
    return p;
  }
  function svcStatusClass(text) {
    if (!text) return 'st-blue';
    if (text.indexOf('完成') >= 0 || text.indexOf('已评价') >= 0) return 'st-green';
    if (text.indexOf('取消') >= 0 || text.indexOf('待评价') >= 0) return 'st-orange';
    return 'st-blue';
  }
  function svcRecordApptCard(it) {
    var statusMap = { 30: '待派单', 50: '待进厂', 55: '车辆已进厂', 60: '待评价', 90: '已完成', 100: '已取消' };
    var st = statusMap[it.status] || ('状态 ' + (it.status == null ? '—' : it.status));
    var hasActual = [55, 60, 90].indexOf(it.status) >= 0;
    var timeLine = hasActual ? ('实际进厂时间：' + (it.entryTime || '—')) : ('预约进厂时间：' + (it.reserveTime || '—'));
    var typeTxt = String(it.reserveProject || '服务预约').split(',').join(' | ');
    var actions = '';
    if (it.status === 60) actions += '<button type="button" class="rec-btn dark" data-eval-url="' + esc(svcEvalUrlAppt(it)) + '">去评价</button>';
    if (it.status === 30 || it.status === 50) actions += '<button type="button" class="rec-btn danger" data-cancel-appt="' + esc(it.id) + '">取消预约</button>';
    return '<div class="glass rec-card">' +
      '<div class="rec-head"><span class="rec-kicker">服务预约</span><span class="rec-status ' + svcStatusClass(st) + '">' + esc(st) + '</span></div>' +
      '<b class="rec-type">' + esc(typeTxt) + '</b>' +
      '<div class="rec-store">' + esc(it.dealerName || '—') + '</div>' +
      '<div class="rec-time">' + esc(timeLine) + '</div>' +
      (actions ? '<div class="rec-foot">' + actions + '</div>' : '') +
      '</div>';
  }
  function svcRecordVisitCard(it) {
    var st = it.statusTypeDesc || '';
    var timeLine = '';
    if ([40, 50, 60].indexOf(it.statusType) >= 0 || (!it.reserveId && it.enterTime)) {
      timeLine = '到店时间：' + (it.enterTime || '—');
    } else if (it.reserveId && it.reverseTime) {
      timeLine = '预约进店时间：' + it.reverseTime;
    } else if (it.enterTime) {
      timeLine = '到店时间：' + it.enterTime;
    }
    var adv = '';
    if (it.serviceAdvisorName)adv = '服务顾问：' + it.serviceAdvisorName + (it.serviceAdvisorMobile ? ' · ' + it.serviceAdvisorMobile : '');
    return '<div class="glass rec-card">' +
      '<div class="rec-head"><span class="rec-kicker">车辆进店' + (it.reserve ? '<em class="rec-badge">预约</em>' : '') + '</span>' +
      (st ? '<span class="rec-status ' + svcStatusClass(st) + '">' + esc(st) + '</span>' : '') + '</div>' +
      '<b class="rec-type">' + esc(it.dealerName || '授权服务中心') + '</b>' +
      (adv ? '<div class="rec-store">' + esc(adv) + '</div>' : '') +
      (timeLine ? '<div class="rec-time">' + esc(timeLine) + '</div>' : '') +
      '</div>';
  }
  function svcRecordPickupCard(it) {
    var enums = {
      1: { 10: '待派单', 20: '准备取车', 30: '司机已出发', 40: '司机已到达', 50: '司机已交接', 60: '车辆已到店', 70: '待评价', 80: '已完成', 100: '已取消' },
      2: { 10: '待派单', 20: '准备送车', 30: '司机已出发', 40: '司机已到达', 50: '司机已交接', 60: '车辆已到店', 70: '待评价', 80: '已完成', 100: '已取消' }
    };
    var at = Number(it.actionType) === 2 ? 2 : 1;
    var st = (enums[at] && enums[at][it.status]) || it.statusDesc || ('状态 ' + (it.status == null ? '—' : it.status));
    var title = at === 1 ? '上门取车' : '上门送车';
    var timeLine = '';
    if (at === 1) {
      timeLine = [10, 20, 30, 40, 100].indexOf(it.status) >= 0
        ? ('预约取车时间：' + (it.time || '—'))
        : ('实际取车时间：' + (it.actualPickupTime || it.entryTime || it.time || '—'));
    } else {
      timeLine = [10, 20, 30, 40, 70, 80, 100].indexOf(it.status) >= 0
        ? ('预约送车时间：' + (it.time || '—'))
        : ('实际送车时间：' + (it.actualDeliverTime || it.entryTime || it.time || '—'));
    }
    var line2 = '';
    if (at === 1 && [50, 60, 70, 80].indexOf(it.status) >= 0) line2 = '进厂时间：' + (it.entryTime || '—');
    if (it.driverName) line2 = '取送司机：' + it.driverName + (it.driverPhone ? ' · ' + it.driverPhone : '');
    var actions = '';
    if (it.status === 70) actions += '<button type="button" class="rec-btn dark" data-eval-url="' + esc(svcEvalUrlPickup(it)) + '">去评价</button>';
    if (it.status === 10 || it.status === 20) actions += '<button type="button" class="rec-btn danger" data-cancel-pickup="' + esc(it.id) + '">取消预约</button>';
    return '<div class="glass rec-card">' +
      '<div class="rec-head"><span class="rec-kicker">' + title + '</span><span class="rec-status ' + svcStatusClass(st) + '">' + esc(st) + '</span></div>' +
      '<b class="rec-type">' + esc(it.dealerName || '授权服务中心') + '</b>' +
      (line2 ? '<div class="rec-store">' + esc(line2) + '</div>' : '') +
      '<div class="rec-time">' + esc(timeLine) + '</div>' +
      (it.orderNo ? '<div class="rec-time">单号：' + esc(it.orderNo) + '</div>' : '') +
      (actions ? '<div class="rec-foot">' + actions + '</div>' : '') +
      '</div>';
  }
  function svcRecordMaintCard(it) {
    var st = it.statusDesc || (it.status === 100 ? '待评价' : (it.status === 110 ? '已完成' : '维保记录'));
    var typeTxt = it.repairOrderTypeDesc || '保养';
    var dateTxt = it.enterTime ? String(it.enterTime).split(' ')[0] : (it.settlementTime ? String(it.settlementTime).split(' ')[0] : '—');
    var actions = '';
    if (it.status === 100 && it.roNo) actions += '<button type="button" class="rec-btn dark" data-eval-url="' + esc(svcEvalUrlMaint(it)) + '">去评价</button>';
    return '<div class="glass rec-card">' +
      '<div class="rec-head"><span class="rec-kicker">维保记录</span><span class="rec-status ' + svcStatusClass(st) + '">' + esc(st) + '</span></div>' +
      '<b class="rec-type">' + esc(typeTxt) + (it.roNo ? ' · ' + esc(it.roNo) : '') + '</b>' +
      '<div class="rec-store">' + esc(it.dealerName || '—') + '</div>' +
      '<div class="rec-time">进厂时间：' + esc(dateTxt) + '</div>' +
      (actions ? '<div class="rec-foot">' + actions + '</div>' : '') +
      '</div>';
  }
  function svcRecordSmartCard(it) {
    var st = it.statusDesc || it.statusName || '';
    var title = it.title || it.repairOrderTypeDesc || it.serviceName || '智能服务';
    var dealer = it.dealerName || it.storeName || it.content || '';
    var time = it.enterTime || it.createTime || it.time || '';
    return '<div class="glass rec-card">' +
      '<div class="rec-head"><span class="rec-kicker">智能服务</span>' +
      (st ? '<span class="rec-status ' + svcStatusClass(st) + '">' + esc(st) + '</span>' : '') + '</div>' +
      '<b class="rec-type">' + esc(title) + '</b>' +
      (dealer ? '<div class="rec-store">' + esc(dealer) + '</div>' : '') +
      (time ? '<div class="rec-time">' + esc(time) + '</div>' : '') +
      '</div>';
  }
  function renderRecordsPage() {
    var tabs = $('records-tabs');
    if (tabs) Array.prototype.forEach.call(tabs.querySelectorAll('button'), function (b) { b.classList.toggle('on', b.getAttribute('data-rtab') === S.recordsTab); });
    var body = $('records-body'); if (!body) return;
    var tab = S.recordsTab;
    S.rec = S.rec || { data: {}, loading: {}, error: {}, loadedAt: {}, pending: {} };
    var loading = S.rec.loading && S.rec.loading[tab];
    var err = S.rec.error && S.rec.error[tab];
    var list = S.rec.data && S.rec.data[tab];
    if (loading && !list) {
      body.innerHTML = '<div class="rec-loading">正在同步服务记录…</div>';
      return;
    }
    if (err && !list) {
      body.innerHTML = '<div class="rec-empty"><svg class="ic"><use href="#i-record"/></svg><b>同步失败</b><span>' + esc(err) + '</span><button type="button" class="rec-retry" id="rec-retry">重新加载</button></div>';
      return;
    }
    if (!list || !list.length) {
      var em = SVC_RECORD_EMPTY[tab] || ['暂无记录', '完成相关服务后可在这里查看'];
      body.innerHTML = '<div class="rec-empty"><svg class="ic"><use href="#i-record"/></svg><b>' + em[0] + '</b><span>' + em[1] + '</span></div>';
      return;
    }
    var h = '<div class="rec-list">';
    for (var i = 0; i < list.length; i++) {
      var it = list[i] || {};
      if (tab === 'book') h += svcRecordApptCard(it);
      else if (tab === 'visit') h += svcRecordVisitCard(it);
      else if (tab === 'pickup') h += svcRecordPickupCard(it);
      else if (tab === 'maint') h += svcRecordMaintCard(it);
      else h += svcRecordSmartCard(it);
    }
    h += '</div>';
    body.innerHTML = h;
  }
  function openRecordsPage(tab) {
    closeApptPage(); closeRightsPage(); closePlanPage();
    S.recordsOpen = true;
    S.recordsTab = tab || 'book';
    var pg = $('records-page'); if (!pg) return;
    pg.classList.remove('hidden');
    var body = $('records-body'); if (body) body.scrollTop = 0;
    renderRecordsPage();
    loadRecordsTab(S.recordsTab, true);
  }
  function closeRecordsPage() {
    if (!S.recordsOpen) return;
    S.recordsOpen = false;
    var pg = $('records-page'); if (pg) pg.classList.add('hidden');
  }
  function svcConfirmCancelAppt(id) {
    if (!id) return;
    openSheet('<h3>取消预约</h3><p>取消后将释放该预约名额，如需维保可稍后重新预约。</p>' +
      '<div class="svc-sheet-btns"><button type="button" class="btn ghost" id="cancel-appt-no">暂不取消</button><button type="button" class="btn primary" id="cancel-appt-yes">确认取消</button></div>');
    var no = $('cancel-appt-no'), yes = $('cancel-appt-yes');
    if (no) no.addEventListener('click', closeSheet);
    if (yes) yes.addEventListener('click', function () {
      yes.disabled = true; yes.textContent = '取消中…';
      hqReq('POST', SVC_P + '/cancel?reserveId=' + svcEnc(id) + '&vin=' + svcEnc(svcVin()), {}).then(function (res) {
        if (res.ok) {
          closeSheet(); toast('预约已取消'); loadRecordsTab('book', true);
        } else {
          yes.disabled = false; yes.textContent = '确认取消';
          toast(res.msg || '取消失败');
        }
      });
    });
  }
  function svcConfirmCancelPickup(id) {
    if (!id) return;
    openSheet('<h3>取消取送预约</h3><p>确定要取消这条上门取送车预约吗？</p>' +
      '<div class="svc-sheet-btns"><button type="button" class="btn ghost" id="cancel-pk-no">暂不取消</button><button type="button" class="btn primary" id="cancel-pk-yes">确认取消</button></div>');
    var no = $('cancel-pk-no'), yes = $('cancel-pk-yes');
    if (no) no.addEventListener('click', closeSheet);
    if (yes) yes.addEventListener('click', function () {
      yes.disabled = true; yes.textContent = '取消中…';
      hqReq('POST', SVC_P + '/cancelOrder', { vehiclePickupId: id, vin: svcVin() }).then(function (res) {
        if (res.ok) { closeSheet(); toast('操作成功'); loadRecordsTab('pickup', true); }
        else { yes.disabled = false; yes.textContent = '确认取消'; toast(res.msg || '取消失败'); }
      });
    });
  }

  /* ---------- 服务预约 ---------- */
  function svcBuildApptDates() {
    var now = new Date();
    var base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    base.setDate(base.getDate() + (now.getHours() >= 17 ? 2 : 1));
    var out = [];
    for (var i = 0; i < 7; i++) {
      var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      out.push({
        iso: d.getFullYear() + '-' + svcPad2(d.getMonth() + 1) + '-' + svcPad2(d.getDate()),
        m: svcPad2(d.getMonth() + 1), d: svcPad2(d.getDate()), full: false
      });
    }
    return out;
  }
  function svcApptSelectedDate() {
    if (!S.appt || S.appt.dateIdx < 0) return null;
    return S.appt.dates[S.appt.dateIdx] || null;
  }
  function svcSetApptTip(text, err) {
    var el = $('appt-sync-tip'); if (!el) return;
    if (!text) { el.classList.add('hidden'); el.textContent = ''; return; }
    el.textContent = text; el.classList.toggle('err', !!err); el.classList.remove('hidden');
  }
  function renderApptProjects() {
    var wrap = $('appt-projs'); if (!wrap || !S.appt) return;
    Array.prototype.forEach.call(wrap.querySelectorAll('button'), function (b) {
      b.classList.toggle('on', S.appt.projects.indexOf(b.getAttribute('data-proj')) >= 0);
    });
    var c = $('appt-proj-count'); if (c) c.textContent = '共' + S.appt.projects.length + '项';
  }
  function renderApptPickup() {
    var sw = $('appt-pickup'); if (!sw || !S.appt) return;
    var pu = S.svcPickup || {};
    var loaded = !!pu.loaded && !pu.loading;
    var ok = loaded && pu.isMatchPolicy && Number(pu.remainCount || 0) > 0;
    if (!ok) { S.appt.pickup = false; S.appt.pickupInfo = null; }
    sw.classList.toggle('on', !!S.appt.pickup);
    sw.setAttribute('aria-checked', S.appt.pickup ? 'true' : 'false');
    sw.disabled = !loaded || !ok;
    var tx = $('appt-pickup-txt');
    if (tx) {
      if (!loaded) tx.textContent = '正在同步取送权益…';
      else if (!pu.isMatchPolicy) tx.textContent = '当前账号暂不满足取送条件';
      else tx.textContent = '免费取送剩余' + (pu.remainCount || 0) + '次';
    }
  }
  function svcApplyPickupToAppt() {
    if (!S.appt) return;
    var pu = S.svcPickup || {};
    if (!(pu.loaded && pu.isMatchPolicy && Number(pu.remainCount || 0) > 0)) {
      S.appt.pickup = false; S.appt.pickupInfo = null;
    }
    renderApptPickup();
  }
  function renderApptDates() {
    var wrap = $('appt-dates'); if (!wrap || !S.appt) return;
    var h = '';
    for (var i = 0; i < S.appt.dates.length; i++) {
      var d = S.appt.dates[i];
      var cls = 'appt-date' + (i === S.appt.dateIdx ? ' on' : '') + (d.full ? ' full' : '');
      h += '<button type="button" class="' + cls + '" data-di="' + i + '"' + (d.full ? ' disabled' : '') + '><span>' + esc(d.m) + '</span><b>' + esc(d.d) + '</b></button>';
    }
    wrap.innerHTML = h;
  }
  function svcRenderApptStore() {
    if (!S.appt) return;
    var d = S.appt.dealer;
    var nm = $('appt-store-name'), ds = $('appt-store-dist'), ad = $('appt-store-addr');
    if (d) {
      if (nm) nm.textContent = d.name;
      if (ds) ds.textContent = '距离：' + (d.distKm !== '—' ? (d.distKm + 'km') : '—');
      if (ad) ad.textContent = '地址：' + (d.addr || '—');
    } else {
      if (nm) nm.textContent = S.appt.loading ? '正在同步门店…' : ((S.appt.dealers && S.appt.dealers.length) ? '请选择经销商' : '当前城市暂无可用经销商');
      if (ds) ds.textContent = '距离：—';
      if (ad) ad.textContent = '地址：—';
    }
  }
  function svcRenderApptAll() {
    if (!S.appt) return;
    renderApptProjects();
    renderApptPickup();
    renderApptDates();
    svcRenderApptStore();
    var tv = $('appt-time-val');
    if (tv) {
      if (S.appt.time) { tv.textContent = S.appt.time; tv.classList.remove('placeholder'); }
      else { tv.textContent = '请选择到店时间'; tv.classList.add('placeholder'); }
    }
    var plate = $('appt-plate'); if (plate) plate.textContent = S.appt.vehicleNumber || S.plate || '—';
    var sv = $('appt-city-val'); if (sv) sv.textContent = (S.appt.city && S.appt.city.cityName) || '—';
    var sub = $('appt-submit');
    if (sub) { sub.disabled = !!S.appt.submitting; sub.textContent = S.appt.submitting ? '提交中…' : '立即预约'; }
  }
  function openApptPage(opts) {
    opts = opts || {};
    closeRightsPage(); closeRecordsPage(); closePlanPage();
    var seq = ++SVC_APPT_SEQ;
    S.apptOpen = true;
    var city = svcGetCity();
    S.appt = {
      reqId: seq, projects: opts.project ? [opts.project] : [], pickup: false, wantPickup: !!opts.pickup,
      dateIdx: -1, time: '', name: '', phone: '', dates: svcBuildApptDates(), slots: [],
      slotsLoading: false, slotDate: '', slotDealer: '', dealers: [], dealer: null, city: city,
      loading: true, error: '', vehicleNumber: S.plate || '', submitting: false,
      slotsSeq: 0, dealerSeq: 0, pickupInfo: null, pickupDraft: null
    };
    var pg = $('appt-page'); if (!pg) return;
    pg.classList.remove('hidden');
    var nm = $('appt-name'), nw = $('appt-name-wrap'), ph = $('appt-phone');
    if (nm) nm.value = '';
    if (nw) nw.classList.remove('has-val');
    if (ph) ph.value = '';
    var st = $('appt-store'); if (st) st.classList.remove('collapsed');
    svcSetApptTip('正在同步账号信息…', false);
    if (S.svcDealer && S.svcDealer.loaded && S.svcDealer.city && S.svcDealer.city.cityCode === city.cityCode && S.svcDealer.list && S.svcDealer.list.length) {
      S.appt.dealers = S.svcDealer.list.slice();
      S.appt.dealer = S.appt.dealers[0];
    }
    svcRenderApptAll();
    var body = $('appt-body'); if (body) body.scrollTop = 0;

    hqReq('POST', SVC_P + '/isAppointment', { vin: svcVin() }).then(function (r) {
      if (seq !== SVC_APPT_SEQ || !S.apptOpen) return;
      if (r.ok && Number(r.data) === 1) {
        toast('当前存在预约记录');
        closeApptPage();
        openRecordsPage('book');
        return;
      }
      svcLoadApptBase(seq);
    });
  }
  function closeApptPage() {
    if (!S.apptOpen) return;
    S.apptOpen = false;
    SVC_APPT_SEQ++;
    if (S.appt) S.appt.reqId = 0;
    var pg = $('appt-page'); if (pg) pg.classList.add('hidden');
  }
  function svcLoadApptBase(seq) {
    if (!S.appt || S.appt.reqId !== seq) return;
    var tasks = [];
    tasks.push(hqReq('POST', '/carcenter/internalVehicleList', {
      current: '1', pageSize: '10000', aid: S.hqAid || S.aid || ''
    }).then(function (res) {
      if (seq !== SVC_APPT_SEQ || !S.appt) return;
      if (res.ok && res.data && Array.isArray(res.data.records)) {
        for (var i = 0; i < res.data.records.length; i++) {
          if (res.data.records[i].vin === svcVin()) {
            S.appt.vehicleNumber = res.data.records[i].vehicleNumber || S.appt.vehicleNumber;
            break;
          }
        }
      }
    }));
    tasks.push(hqReq('POST', '/carcenter/internalAuthorizeFindUser', { vin: svcVin() }).then(function (res) {
      if (seq !== SVC_APPT_SEQ || !S.appt) return;
      if (res.ok && res.data && Array.isArray(res.data.records)) {
        var recs = res.data.records, owner = null, fallback = null;
        for (var i = 0; i < recs.length; i++) {
          if (recs[i].vin !== svcVin()) continue;
          if (!fallback) fallback = recs[i];
          if (recs[i].userType === 'owner') { owner = recs[i]; break; }
        }
        var pick = owner || fallback, ph = $('appt-phone');
        if (pick && pick.userMobile && ph && !ph.value) {
          ph.value = pick.userMobile;
          S.appt.phone = pick.userMobile;
        }
      }
    }));
    tasks.push(loadPickupPolicy(true).then(function () {
      if (seq !== SVC_APPT_SEQ || !S.appt) return;
      svcApplyPickupToAppt();
    }));
    tasks.push(svcLoadApptDealers(seq));
    Promise.all(tasks).then(function () {
      if (seq !== SVC_APPT_SEQ || !S.appt) return;
      S.appt.loading = false;
      var errs = [];
      if (!S.appt.dealers.length) errs.push('当前城市暂无可用授权经销商');
      if (S.svcPickup && S.svcPickup.error) errs.push(S.svcPickup.error);
      svcSetApptTip(errs.join('；'), !!errs.length);
      svcRenderApptAll();
      if (S.appt.wantPickup) {
        S.appt.wantPickup = false;
        if (S.svcPickup && S.svcPickup.isMatchPolicy && Number(S.svcPickup.remainCount || 0) > 0 && S.appt.dealer) {
          svcOpenPickupSheet();
        }
      }
    });
  }
  function svcLoadApptDealers(seq) {
    if (!S.appt) return Promise.resolve();
    var appt = S.appt, dseq = (appt.dealerSeq || 0) + 1;
    appt.dealerSeq = dseq;
    var city = appt.city;
    var coords = svcCoords();
    return svcFetchDealerList(city, coords).then(function (r) {
      if (seq !== SVC_APPT_SEQ || !S.appt || S.appt.dealerSeq !== dseq) return;
      if (!r.ok) {
        S.appt.dealers = []; S.appt.dealer = null; S.appt.error = r.msg || '门店同步失败';
        svcRenderApptStore();
        return;
      }
      S.appt.dealers = r.list || [];
      if (S.appt.dealers.length) {
        S.appt.dealer = S.appt.dealers[0];
      } else {
        S.appt.dealer = null;
      }
      S.svcDealer = S.svcDealer || {};
      S.svcDealer.loaded = true; S.svcDealer.loading = false; S.svcDealer.pending = null;
      S.svcDealer.list = S.appt.dealers.slice(); S.svcDealer.city = city;
      S.svcDealer.key = svcCoordKey(city, coords); S.svcDealer.error = r.ok ? '' : S.appt.error;
      S.svcDealer.ts = Date.now();
      renderServiceOverview();
      svcRenderApptStore();
      if (S.appt.dealer) return svcRefreshDateFull(seq);
    });
  }
  function svcRefreshDateFull(seq) {
    if (!S.appt) return Promise.resolve();
    var city = S.appt.city;
    var list = S.appt.dates.map(function (d) { return d.iso; });
    return hqReq('POST', SVC_P + '/isFull', {
      provinceName: city.provinceName, provinceCode: city.provinceCode,
      cityName: city.cityName, cityCode: city.cityCode,
      appointType: 1, dateList: list
    }).then(function (res) {
      if (seq !== SVC_APPT_SEQ || !S.appt) return;
      var map = {};
      if (res.ok && Array.isArray(res.data)) {
        res.data.forEach(function (o) {
          if (o && typeof o === 'object') {
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) map[k] = String(o[k]);
          }
        });
      }
      var firstAvail = -1;
      S.appt.dates.forEach(function (d, idx) {
        d.full = (map[d.iso] === '1');
        if (!d.full && firstAvail < 0) firstAvail = idx;
      });
      if (firstAvail < 0) {
        S.appt.dateIdx = -1; S.appt.time = ''; S.appt.slots = [];
        svcSetApptTip('当前城市暂无可预约日期，请更换经销商所在地', true);
      } else if (S.appt.dateIdx < 0 || S.appt.dates[S.appt.dateIdx].full) {
        S.appt.dateIdx = firstAvail;
      }
      svcRenderApptAll();
      if (S.appt.dateIdx >= 0) return loadApptSlots(seq);
    });
  }
  function loadApptSlots(seq) {
    if (!S.appt || !S.appt.dealer || S.appt.dateIdx < 0) return Promise.resolve([]);
    var d = S.appt.dates[S.appt.dateIdx];
    if (!d) return Promise.resolve([]);
    var sseq = (S.appt.slotsSeq || 0) + 1;
    S.appt.slotsSeq = sseq;
    S.appt.slotsLoading = true; S.appt.slotDate = d.iso; S.appt.slotDealer = S.appt.dealer.dealerCode;
    return hqReq('POST', SVC_P + '/reserveAppoint', {
      dealerCode: S.appt.dealer.dealerCode, appointType: 1, dateList: [d.iso]
    }).then(function (res) {
      if (seq !== SVC_APPT_SEQ || !S.appt || S.appt.slotsSeq !== sseq) return [];
      S.appt.slotsLoading = false;
      if (!res.ok) { S.appt.slots = []; toast(res.msg || '获取可约时段失败'); return []; }
      var first = Array.isArray(res.data) ? res.data[0] : null;
      if (!first || first.isFull === true || first.isFull === null) {
        S.appt.slots = []; d.full = true;
        renderApptDates();
        toast('该日期已约满，请选择其他日期或经销商');
        return [];
      }
      var times = Array.isArray(first.times) ? first.times : [];
      S.appt.slots = times.map(function (t) {
        return { time: String(t.time || ''), isFull: !!t.isFull, number: t.number };
      }).filter(function (t) { return !!t.time; });
      if (S.appt.time) {
        var stillOk = false;
        for (var i = 0; i < S.appt.slots.length; i++) {
          if (S.appt.slots[i].time === S.appt.time && !S.appt.slots[i].isFull) { stillOk = true; break; }
        }
        if (!stillOk) { S.appt.time = ''; svcRenderApptAll(); }
      }
      return S.appt.slots;
    });
  }
  function svcOpenTimeSheet() {
    if (!S.appt) return;
    if (!S.appt.dealer) { toast('请先选择经销商'); return; }
    var d = svcApptSelectedDate();
    if (!d) { toast('请选择预约日期'); return; }
    if (S.appt.slotsLoading) { toast('正在获取可约时段…'); return; }
    var needReload = !S.appt.slots.length || S.appt.slotDate !== d.iso || S.appt.slotDealer !== S.appt.dealer.dealerCode;
    if (needReload) {
      toast('正在获取可约时段…');
      var seq = S.appt.reqId;
      loadApptSlots(seq).then(function (list) {
        if (!S.apptOpen || !S.appt || S.appt.reqId !== seq) return;
        if (list && list.length) svcShowTimeSheet();
      });
      return;
    }
    svcShowTimeSheet();
  }
  function svcShowTimeSheet() {
    if (!S.appt) return;
    var slots = S.appt.slots || [];
    if (!slots.length) {
      openSheet('<h3>选择到店时间</h3><p>请选择预计到店时间段，门店将为您保留工位。</p>' +
        '<div class="svc-empty"><svg class="ic"><use href="#i-clock"/></svg>暂无可约时段<span>请更换日期或经销商重试</span></div>');
      return;
    }
    var h = '<h3>选择到店时间</h3><p>请选择预计到店时间段，门店将为您保留工位。</p><div class="pick-list">';
    for (var i = 0; i < slots.length; i++) {
      var t = slots[i], dis = !!t.isFull;
      h += '<button type="button" class="pick-item' + (dis ? ' full' : '') + (S.appt.time === t.time ? ' on' : '') + '" data-slot="' + esc(t.time) + '"' + (dis ? ' disabled' : '') + '><span>' + esc(t.time) + (dis ? ' 约满' : '') + '</span><svg class="ic"><use href="#i-check"/></svg></button>';
    }
    h += '</div>';
    openSheet(h);
    Array.prototype.forEach.call(document.querySelectorAll('#sheet-body .pick-item'), function (b) {
      b.addEventListener('click', function () {
        if (b.classList.contains('full') || !S.appt) return;
        S.appt.time = b.getAttribute('data-slot') || '';
        svcRenderApptAll();
        closeSheet();
      });
    });
  }
  function svcShowProvinceSheet() {
    var tree = svcCityTree();
    var city = S.appt ? S.appt.city : svcGetCity();
    var h = '<h3>选择经销商所在地</h3><p>选择省份</p><div class="pick-list">';
    for (var i = 0; i < tree.length; i++) {
      var p = tree[i];
      if (!p.children || !p.children.length) continue;
      h += '<button type="button" class="pick-item' + (p.label === city.provinceName ? ' on' : '') + '" data-prov="' + esc(p.value) + '"><span>' + esc(p.label) + '</span><svg class="ic"><use href="#i-chev"/></svg></button>';
    }
    h += '</div>';
    openSheet(h);
    Array.prototype.forEach.call(document.querySelectorAll('#sheet-body .pick-item'), function (b) {
      b.addEventListener('click', function () { svcShowCitySheet(b.getAttribute('data-prov')); });
    });
  }
  function svcShowCitySheet(provCode) {
    var tree = svcCityTree(), prov = null;
    for (var i = 0; i < tree.length; i++) if (tree[i].value === provCode) { prov = tree[i]; break; }
    if (!prov) return;
    var city = S.appt ? S.appt.city : svcGetCity();
    var h = '<h3>选择城市 · ' + esc(prov.label) + '</h3><p>选择经销商所在城市</p><div class="pick-list">';
    (prov.children || []).forEach(function (c) {
      h += '<button type="button" class="pick-item' + (c.value === city.cityCode ? ' on' : '') + '" data-city="' + esc(c.value) + '"><span>' + esc(c.label) + '</span><svg class="ic"><use href="#i-check"/></svg></button>';
    });
    h += '</div>';
    openSheet(h);
    Array.prototype.forEach.call(document.querySelectorAll('#sheet-body .pick-item'), function (b) {
      b.addEventListener('click', function () {
        var code = b.getAttribute('data-city'), found = null;
        (prov.children || []).forEach(function (c) { if (c.value === code) found = c; });
        if (!found) return;
        closeSheet();
        svcSetCity({ provinceName: prov.label, provinceCode: prov.value, cityName: found.label, cityCode: found.value });
      });
    });
  }
  function svcSetCity(city) {
    S.svcCity = city;
    if (S.appt) {
      S.appt.city = city; S.appt.dealers = []; S.appt.dealer = null; S.appt.slots = [];
      S.appt.slotDate = ''; S.appt.slotDealer = ''; S.appt.time = ''; S.appt.dateIdx = -1;
      S.appt.dates = svcBuildApptDates();
      S.appt.loading = true;
      var sv = $('appt-city-val'); if (sv) sv.textContent = city.cityName;
      svcSetApptTip('正在同步该城市经销商…', false);
      svcRenderApptAll();
      var seq = S.appt.reqId;
      S.svcDealer = { loaded: false, loading: true, list: [], city: city, error: '', key: '', pending: null };
      svcLoadApptDealers(seq).then(function () {
        if (!S.appt || S.appt.reqId !== seq) return;
        S.appt.loading = false;
        svcRenderApptAll();
        if (S.appt.dealers.length) svcSetApptTip('', false);
        else svcSetApptTip('该城市暂无可用授权经销商', true);
      });
    } else {
      S.svcDealer = null;
      syncServiceOverview(true);
    }
  }
  function svcOpenDealerSheet() {
    if (!S.appt) return;
    var list = S.appt.dealers || [];
    if (!list.length) { toast('当前城市暂无可用经销商'); return; }
    var h = '<h3>选择经销商</h3><p>' + esc((S.appt.city && S.appt.city.cityName) || '') + ' · 授权服务门店</p><div class="pick-list">';
    list.forEach(function (d) {
      var on = S.appt.dealer && S.appt.dealer.dealerCode === d.dealerCode;
      h += '<button type="button" class="pick-item' + (on ? ' on' : '') + '" data-dealer="' + esc(d.dealerCode) + '"><span style="display:flex;flex-direction:column;gap:2px;text-align:left"><b style="font-size:13.5px">' + esc(d.name) + '</b><em style="font-style:normal;font-size:10.5px;font-weight:500;opacity:.72">' + esc((d.distKm !== '—' ? ('距您 ' + d.distKm + 'km · ') : '') + (d.addr || '')) + '</em></span><svg class="ic"><use href="#i-check"/></svg></button>';
    });
    h += '</div>';
    openSheet(h);
    Array.prototype.forEach.call(document.querySelectorAll('#sheet-body .pick-item'), function (b) {
      b.addEventListener('click', function () {
        var code = b.getAttribute('data-dealer'), pick = null;
        (S.appt.dealers || []).forEach(function (d) { if (d.dealerCode === code) pick = d; });
        if (!pick || !S.appt) return;
        S.appt.dealer = pick; S.appt.time = ''; S.appt.slots = []; S.appt.slotDate = ''; S.appt.slotDealer = '';
        closeSheet(); svcRenderApptAll(); loadApptSlots(S.appt.reqId);
      });
    });
  }
  function svcPickupDateList() {
    var now = new Date(), base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var out = [];
    for (var i = 0; i < 7; i++) {
      var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      out.push({
        iso: d.getFullYear() + '-' + svcPad2(d.getMonth() + 1) + '-' + svcPad2(d.getDate()),
        label: (d.getMonth() + 1) + '/' + d.getDate()
      });
    }
    return out;
  }
  function svcOpenPickupSheet() {
    var pu = S.svcPickup || {};
    if (!pu.loaded || !pu.isMatchPolicy || Number(pu.remainCount || 0) <= 0) { toast('当前账号暂不满足免费取送车条件'); return; }
    if (!S.appt || !S.appt.dealer) { toast('请先选择经销商'); return; }
    var dates = svcPickupDateList();
    hqReq('POST', SVC_P + '/reserveAppoint', {
      dealerCode: S.appt.dealer.dealerCode, appointType: 2, dateList: dates.map(function (d) { return d.iso; })
    }).then(function (res) {
      if (!S.apptOpen || !S.appt) return;
      if (!res.ok) { toast(res.msg || '获取取车时段失败'); return; }
      var arr = Array.isArray(res.data) ? res.data : [];
      var pick = { dates: dates, days: {}, dateIdx: 0, time: '', addr: S.locFull || S.locAddr || '' };
      arr.forEach(function (o) { if (o && o.date) pick.days[o.date] = o; });
      for (var i = 0; i < dates.length; i++) {
        var day = pick.days[dates[i].iso];
        if (day && !day.isFull && (day.times || []).some(function (t) { return !t.isFull; })) { pick.dateIdx = i; break; }
      }
      S.appt.pickupDraft = pick;
      svcShowPickupSheet();
    });
  }
  function svcShowPickupSheet() {
    if (!S.appt || !S.appt.pickupDraft) return;
    var pk = S.appt.pickupDraft;
    var d = pk.dates[pk.dateIdx];
    var day = pk.days[d.iso] || {};
    var times = day.times || [];
    var h = '<h3>预约上门取车</h3><p>取车时间需至少早于到店时间 2 小时，免费取送剩余 ' + esc(String((S.svcPickup && S.svcPickup.remainCount) || 0)) + ' 次。</p>';
    h += '<div class="pick-sub">取车日期</div><div class="pick-days">';
    pk.dates.forEach(function (x, i) {
      h += '<button type="button" class="pick-day' + (i === pk.dateIdx ? ' on' : '') + '" data-pdi="' + i + '">' + esc(x.label) + '</button>';
    });
    h += '</div><div class="pick-sub">取车时间</div><div class="pick-list">';
    if (!times.length || day.isFull) h += '<div class="appt-pickup-line">该日期暂无可约时段，请更换日期</div>';
    else times.forEach(function (t) {
      var dis = !!t.isFull;
      h += '<button type="button" class="pick-item' + (dis ? ' full' : '') + (pk.time === t.time ? ' on' : '') + '" data-ptime="' + esc(t.time) + '"' + (dis ? ' disabled' : '') + '><span>' + esc(t.time) + (dis ? ' 约满' : '') + '</span><svg class="ic"><use href="#i-check"/></svg></button>';
    });
    h += '</div><div class="pick-sub">取车地点</div><input id="pickup-addr" class="rate-text" style="height:46px;margin-bottom:12px" maxlength="80" placeholder="请输入取车地址" value="' + esc(pk.addr || '') + '">';
    h += '<button type="button" class="btn primary" id="pickup-confirm">确认开启取车服务</button>';
    openSheet(h);
    Array.prototype.forEach.call(document.querySelectorAll('#sheet-body [data-pdi]'), function (b) {
      b.addEventListener('click', function () {
        var addrEl = $('pickup-addr'); if (addrEl) pk.addr = addrEl.value;
        pk.dateIdx = parseInt(b.getAttribute('data-pdi'), 10) || 0; pk.time = '';
        svcShowPickupSheet();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('#sheet-body [data-ptime]'), function (b) {
      b.addEventListener('click', function () {
        if (b.classList.contains('full')) return;
        var addrEl = $('pickup-addr'); if (addrEl) pk.addr = addrEl.value;
        pk.time = b.getAttribute('data-ptime') || '';
        svcShowPickupSheet();
      });
    });
    var conf = $('pickup-confirm');
    if (conf) conf.addEventListener('click', function () {
      var addrEl = $('pickup-addr');
      var addr = (addrEl ? addrEl.value : '').trim();
      if (!pk.time) { toast('请选择取车时间'); return; }
      if (!addr) { toast('请输入取车地点'); return; }
      if (S.appt.dateIdx >= 0 && S.appt.time) {
        var apptWhen = new Date(S.appt.dates[S.appt.dateIdx].iso + 'T' + S.appt.time + ':00');
        var pickWhen = new Date(d.iso + 'T' + pk.time + ':00');
        if (!(pickWhen.getTime() + 2 * 3600 * 1000 < apptWhen.getTime())) { toast('取车时间至少早于预约时间2小时'); return; }
      }
      var coords = svcCoords();
      S.appt.pickupInfo = { time: d.iso + ' ' + pk.time, date: d.iso, hm: pk.time, placeName: addr, addr: addr, lat: coords.lat, lng: coords.lng, agree: true };
      S.appt.pickup = true;
      S.appt.pickupDraft = null;
      closeSheet(); svcRenderApptAll(); toast('已开启上门取车服务');
    });
  }
  function svcSubmitAppt() {
    var a = S.appt; if (!a || a.submitting) return;
    if (a.loading) { toast('正在同步账号信息，请稍候'); return; }
    if (!a.projects.length) { toast('请选择预约项目'); return; }
    if (!a.dealer) { toast('请选择经销商'); return; }
    var d = svcApptSelectedDate();
    if (!d) { toast('请选择预约日期'); return; }
    if (d.full) { toast('该日期已约满，请选择其他日期'); return; }
    if (!a.time) { toast('请选择到店时间'); return; }
    var nm = $('appt-name'), ph = $('appt-phone');
    var name = (nm ? nm.value : '').trim();
    var phone = (ph ? ph.value : '').replace(/\D/g, '');
    if (!name || !phone) { toast('请先完善姓名和电话'); return; }
    if (!/^([\u4e00-\u9fa5]){2,7}$/.test(name)) { toast('名字格式不正确（请输入2-7个汉字）'); if (nm) nm.focus(); return; }
    if (!/^1[3456789]\d{9}$/.test(phone)) { toast('电话格式不正确'); if (ph) ph.focus(); return; }
    if (a.pickup && !a.pickupInfo) { toast('请完善取车信息'); return; }
    if (a.pickup && a.pickupInfo) {
      var apptWhen = new Date(d.iso + 'T' + a.time + ':00');
      var pickWhen = new Date(a.pickupInfo.date + 'T' + a.pickupInfo.hm + ':00');
      if (!(pickWhen.getTime() + 2 * 3600 * 1000 < apptWhen.getTime())) {
        toast('取车时间至少早于预约到店时间2小时，请重新选择取车时间');
        return;
      }
    }
    a.submitting = true; svcRenderApptAll();
    var pickup = a.pickup ? a.pickupInfo : null;
    var vehicleNumber = a.vehicleNumber || S.plate || '';
    var body = {
      reserveProject: a.projects.join(','),
      reserveTime: d.iso + ' ' + a.time + ':00',
      dealerCode: a.dealer.dealerCode,
      contactName: name,
      contactTel: phone,
      needPickup: pickup ? 1 : 0,
      vin: svcVin(),
      vehicleNumber: vehicleNumber,
      pickupTime: pickup ? (pickup.time + ':00') : '',
      pickupAddress: pickup ? pickup.placeName : '',
      incomingVehiclePickupOrderReq: pickup ? {
        actionType: 1, vin: svcVin(), plateNumber: vehicleNumber,
        appointmentDate: pickup.date, appointmentTime: pickup.hm + ':00',
        customerName: name, customerPhone: phone, customerAddress: pickup.placeName,
        customerLongitude: pickup.lng, customerLatitude: pickup.lat,
        customerPoiName: pickup.placeName, customerPoiAddress: pickup.addr || pickup.placeName,
        dealerCode: a.dealer.dealerCode, dealerName: a.dealer.name, dealerAddress: a.dealer.addr,
        dealerLongitude: a.dealer.lng, dealerLatitude: a.dealer.lat,
        dealerPoiName: a.dealer.name, dealerPoiAddress: a.dealer.addr
      } : {}
    };
    hqReq('POST', SVC_P + '/saveOrUpdate', body).then(function (res) {
      if (!S.appt) return;
      S.appt.submitting = false; svcRenderApptAll();
      if (!res.ok) { toast(res.msg || '预约失败，请稍后重试'); return; }
      var storeName = a.dealer ? a.dealer.name : '';
      var storeTel = a.dealer ? a.dealer.tel : '';
      var dateTxt = svcFmtDateCN(d.iso);
      var projTxt = a.projects.join(' / ') + (pickup ? ' · 上门取车' : '');
      toast('预约成功');
      openSheet('<h3>预约成功</h3><p>预约信息已提交至红旗官方服务系统，请按预约时间到店。</p>' +
        '<div class="svc-sheet-card"><b>' + esc(storeName) + '</b>' +
        '<span>到店时间：' + esc(dateTxt + ' ' + a.time) + '</span>' +
        '<span>预约项目：' + esc(projTxt) + '</span>' +
        '<span>联系人：' + esc(name) + ' · ' + esc(phone) + '</span></div>' +
        '<p class="svc-sheet-hint">预约记录已同步至「服务记录 › 预约记录」。</p>' +
        '<div class="svc-sheet-btns"><button class="btn primary" id="appt-ok-records">查看服务记录</button><button class="btn ghost" id="appt-ok-call"><svg class="ic"><use href="#i-phone"/></svg>致电门店</button></div>');
      var r = $('appt-ok-records'), c = $('appt-ok-call');
      if (r) r.addEventListener('click', function () { closeSheet(); closeApptPage(); openRecordsPage('book'); });
      if (c) c.addEventListener('click', function () { closeSheet(); if (storeTel) sosDial(storeTel, storeName); });
      if (pickup) loadPickupPolicy(true);
    });
  }

  /* ---------------- 车辆档案页 ---------------- */
  function openArchivePage() {
    S.archiveOpen = true;
    var pg = $('archive-page');
    if (!pg) return;
    pg.classList.remove('hidden');
    applyIdentity();
  }
  function closeArchivePage() {
    if (!S.archiveOpen) return;
    S.archiveOpen = false;
    $('archive-page').classList.add('hidden');
  }

  /* ---------------- 个人资料页 ---------------- */
  function openProfilePage() {
    S.profOpen = true;
    var pg = $('profile-page');
    if (!pg) { switchTab('mine'); return; }
    pg.classList.remove('hidden');
    $('prof-nick').value = S.nickName || '';
    $('prof-bio').value = S.bio || '';
    applyIdentity();
    refreshCloudProfile(true);
  }
  function closeProfilePage() {
    if (!S.profOpen) return;
    S.profOpen = false;
    $('profile-page').classList.add('hidden');
  }
  function saveProfile() {
    var nick = ($('prof-nick').value || '').trim();
    var bio = ($('prof-bio').value || '').trim();
    if (!nick) { toast('请输入昵称'); return; }
    if (nick.length > 20) { toast('昵称最多 20 个字'); return; }
    if (bio.length > 80) { toast('简介最多 80 个字'); return; }
    var btn = $('prof-save');
    if (btn && btn.disabled) return;
    if (btn) { btn.disabled = true; btn.textContent = '同步中…'; }
    call('saveProfile', nick, bio).then(function (r) {
      if (btn) { btn.disabled = false; btn.textContent = '保存资料'; }
      if (!r || !r.ok) { toast((r && r.msg) || '保存失败'); return; }
      S.nickName = r.nickName || nick;
      S.bio = (typeof r.bio === 'string') ? r.bio : bio;
      if (r.avatar) S.avatar = r.avatar;
      applyIdentity();
      $('prof-nick').value = S.nickName;
      $('prof-bio').value = S.bio;
      toast('个人资料已同步到云端');
    }, function () {
      if (btn) { btn.disabled = false; btn.textContent = '保存资料'; }
      toast('保存失败，请稍后重试');
    });
  }

  function enterApp() {
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    applyIdentity();
    buildCtrl();
    updateCtrlState();
    switchTab('car');
    loadParking(true);
    applyCachedData();
    refreshAll();
    setTimeout(function () { refreshCloudProfile(true); }, 300);
  }

  /* ---------------- Tab 切换 ---------------- */
  var TAB_TITLE = { car: '', service: '服务', mine: '我的' };
  function switchTab(tab) {
    var pages = document.querySelectorAll('.page');
    for (var i = 0; i < pages.length; i++) pages[i].classList.remove('active');
    var el = $('p-' + tab);
    if (el) el.classList.add('active');
    var bs = document.querySelectorAll('#dock button');
    for (var j = 0; j < bs.length; j++) bs[j].classList.toggle('on', bs[j].dataset.tab === tab);
    if (tab === 'car') {
      $('h-hello').textContent = greet();
      $('h-name').textContent = S.nickName || '红旗车主';
    } else {
      $('h-hello').textContent = '红旗LINK';
      $('h-name').textContent = TAB_TITLE[tab] || '';
    }
    if ($('btn-map')) $('btn-map').classList.toggle('hidden', tab !== 'car');
    if ($('car-park')) $('car-park').classList.toggle('hidden', tab !== 'car');
    $('pages').scrollTop = 0;
    if (tab === 'car' && !S.drive) loadDrive();
    if (tab === 'service' && S.loggedIn) syncServiceOverview(true);
    if (tab === 'mine') refreshCloudProfile(true);
  }

  /* ---------------- 数据刷新 ---------------- */
  async function refreshAll(manual, silent) {
    if (S.loading) return;
    S.loading = true;
    var br = $('btn-refresh');
    if (!silent && br) br.classList.add('spin');
    /* 先取车型信息：拿到当前账号的真实 VIN，再用它查车况 / 位置（不同账号的车 VIN 不同） */
    var rv = await call('vehicleInfo');
    if (rv && rv.expired) { S.loading = false; if (br) br.classList.remove('spin'); return handleExpired(); }
    var vinChanged = applyVehicle(rv);
    var rs = await Promise.all([call('snapshot'), call('location')]);
    S.loading = false;
    if (br) br.classList.remove('spin');
    if ((rs[0] && rs[0].expired) || (rs[1] && rs[1].expired)) {
      return handleExpired();
    }
    applySnapshot(rs[0]);
    applyLocation(rs[1]);
    if (vinChanged) {
      S.drive = null;
      S.drv = { open: S.drv.open, loaded: false, period: S.drv.period, hist: null, week: null, month: null, year: null,
                list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' };
      loadDrive();
      loadParking(true, true);
      if (S.loggedIn) syncServiceOverview(true);
      setTimeout(function () { refreshCloudProfile(true); }, 200);
    }
    if (manual) toast('已刷新');
  }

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

  function mapVal(map, k) {
    try { return map[k] ? String(map[k].val) : ''; } catch (e) { return ''; }
  }
  function numVal(map, k) {
    var s = mapVal(map, k);
    if (s === '') return null;
    var f = parseFloat(s);
    return isNaN(f) ? null : f;
  }

  function stc(icon, title, val, cls, sub) {
    return '<div class="stc">' +
      '<div class="stc-top"><svg class="ic"><use href="#' + icon + '"/></svg>' + esc(title) + '</div>' +
      '<div class="stc-val ' + (cls || '') + '">' + val + '</div>' +
      (sub ? '<div class="stc-sub">' + esc(sub) + '</div>' : '') +
      '</div>';
  }

  /* ---------------- 车况同步 + 实时部件状态 ---------------- */
  function setOpt(key, val) { S.opt[key] = { v: val, t: Date.now() }; }
  function optOr(key, snapVal, holdMs) {
    var o = S.opt[key];
    if (o && Date.now() - o.t < (holdMs || 25000)) return o.v;
    return snapVal;
  }
  /* 读取一组 0/1 车况信号：全缺失返回 null，否则任一非 0 为 true */
  function sigAny(map, keys) {
    var found = false, on = false;
    for (var i = 0; i < keys.length; i++) {
      var v = numVal(map, keys[i]);
      if (v == null) continue;
      found = true;
      if (v !== 0) on = true;
    }
    return found ? on : null;
  }

  function hqNotifyOnce(key, title, body, gapMs) {
    if (!N || !N.notify) return;
    try {
      var last = Number(localStorage.getItem('hqlink_notify_' + key) || 0);
      if (Date.now() - last < gapMs) return;
      localStorage.setItem('hqlink_notify_' + key, String(Date.now()));
    } catch (e) {}
    try { call('notify', title, body, key); } catch (e2) {}
  }
  function fuelNumber(value) {
    if (typeof value === 'string') {
      value = value.trim();
      if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
      value = Number(value);
    }
    return typeof value === 'number' && isFinite(value) && value >= 0 ? value : null;
  }
  function fuelReading(map, vehicle) {
    var vi = vehicle || {};
    var code = String(vi.seriesCode || '').trim().toUpperCase();
    var name = String(vi.seriesName || '').toUpperCase().replace(/\s+/g, '').replace(/^(?:一汽)?红旗/, '');
    var model = code || name;
    var raw = fuelNumber(map.V175 && map.V175.val);
    var config = vi.defaultVehicleConfigModel;
    var candidates = [config && config.vehicleInfo, vi];
    var range = null;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i]; if (!c) continue;
      var lo = fuelNumber(c.tankMin), hi = fuelNumber(c.tankMax);
      if (lo !== null && hi !== null && hi > lo) { range = [lo, hi]; break; }
    }
    if (!range) {
      if (/^(?:HS5|HS5LOW|HS5MID|C255)$/.test(model) || (!code && /^HS5(?:\D|$)/.test(name))) range = [4, 61];
      else if (model === 'C25510') range = [4, 57.6];
      else if (model === 'H5') range = [0.7, 59.6];
      else if (model === 'HS7') range = [4.5, 71];
      else if (model === 'H9') range = [4, 59];
    }
    var litres = raw, fraction = null;
    if (model === 'H5') {
      // Legacy H5 reports a 15-step gauge, not a volume. HS5 never uses this path.
      var level = fuelNumber(map.V299 && map.V299.val);
      if (level === null || level === 0) level = raw;
      if (level === null || level > 15) return null;
      fraction = level / 15;
      litres = range[0] + fraction * (range[1] - range[0]);
    } else {
      if (raw === null || raw > 200) return null;
      if (range) fraction = (raw - range[0]) / (range[1] - range[0]);
    }
    // An unavailable calibration is not an empty tank. Do not guess a percentage.
    return { litres: Math.round(litres), pct: fraction === null ? null : Math.round(Math.min(1, Math.max(0, fraction)) * 100) };
  }
  function renderFuel(map) {
    var fuel = fuelReading(map, S.vehicle), pct = fuel && fuel.pct;
    var card = $('fuel-card'), label = $('s-oil-pct'), fill = $('s-oil-fill');
    $('s-oil').textContent = fuel ? fuel.litres + 'L' : '—';
    if (label) label.textContent = pct == null ? '' : pct + '%';
    if (fill) {
      fill.style.width = (pct == null ? 0 : pct) + '%';
      if (fill.parentNode) fill.parentNode.style.visibility = pct == null ? 'hidden' : '';
    }
    if (card) {
      card.classList.toggle('warn', pct != null && pct >= 15 && pct < 30);
      card.classList.toggle('low', pct != null && pct < 15);
    }
    if (pct != null && pct < 15) {
      hqNotifyOnce('lowfuel', '油量偏低', '当前油量 ' + fuel.litres + 'L（约 ' + pct + '%），请及时加油', 6 * 3600 * 1000);
    }
  }
  function applySnapshot(r, fromCache, cacheTs) {
    if (!r || !r.ok) {
      $('s-upd').textContent = '同步失败：' + ((r && r.msg) || '请稍后重试');
      var chip0 = $('c-chip');
      chip0.classList.add('off');
      $('c-chip-t').textContent = '离线';
      return;
    }
    var body;
    try { body = JSON.parse(r.body); } catch (e) { $('s-upd').textContent = '数据解析失败'; return; }
    if (!fromCache) saveCache(CACHE_SNAP_KEY, r);
    var map = (body.result && body.result.mapData) || {};
    var _hadSnap = !!S.snap;
    var _wasLocked = !!S.locked;
    S.snap = map;
    S.snapKeys = Object.keys(map);
    try { window.__HQ_SNAP_DIAG = 'body=' + Object.keys(body).join(',') + ' | result=' + Object.keys(body.result || {}).join(',') + ' | map(' + S.snapKeys.length + ')=' + S.snapKeys.join(','); } catch (e) {}
    if (S.vehicle) { var _ci2 = resolveCapabilities(S.vehicle); var _k2 = _ci2.supported.join(',') + '|' + _ci2.label; if (_k2 !== S.capsKey) { S.capInfo = _ci2; S.capsKey = _k2; buildCtrl(); updateCtrlState(); } }

    var mile = numVal(map, 'V015');
    $('s-mile').textContent = mile == null ? '—' : fmtInt(Math.round(mile));

    renderFuel(map);

    var tireKeys = ['V021', 'V022', 'V023', 'V024'];
    var tires = [null, null, null, null], tireSum = 0, tireCount = 0;
    for (var ti = 0; ti < tireKeys.length; ti++) {
      var tf = numVal(map, tireKeys[ti]);
      if (tf != null) { tires[ti] = round1(tf / 100); tireSum += tires[ti]; tireCount++; }
    }
    S.tires = tires;
    var avg = tireCount ? round1(tireSum / tireCount) : null;
    $('s-tire').textContent = avg == null ? '—' : avg.toFixed(1);

    // 本地通知：胎压异常
    if (!fromCache && tires.length === 4) {
      var _tn = ['左前', '右前', '左后', '右后'], _bad = '';
      for (var _ti = 0; _ti < 4; _ti++) if (tires[_ti] != null && (tires[_ti] < 1.8 || tires[_ti] > 3.1)) _bad += (_bad ? ' · ' : '') + _tn[_ti] + ' ' + tires[_ti].toFixed(1) + ' bar';
      if (_bad) hqNotifyOnce('tpms', '胎压异常', _bad, 6 * 3600 * 1000);
    }

    var ot = body.result && body.result.onlineTime;
    if (fromCache) $('s-upd').textContent = '离线缓存 · 上次同步 ' + fmtTime(cacheTs || Date.now());
    else $('s-upd').textContent = ot ? ('车辆数据更新于 ' + fmtTime(ot)) : '刚刚同步';

    var net = mapVal(map, 'V537');
    var chip = $('c-chip');
    chip.classList.remove('off');
    $('c-chip-t').textContent = net ? net : '在线';

    // 部件实时状态（官方信号码：V003~V006 为四门，V148~V145 为四窗，V149 天窗，V002 后备箱）
    var doorOpen = sigAny(map, ['V006', 'V005', 'V004', 'V003']);
    var winOpen = sigAny(map, ['V148', 'V147', 'V146', 'V145']);
    var sunOpen = sigAny(map, ['V149']);
    var trunkOpen = sigAny(map, ['V002']);
    if (doorOpen == null) doorOpen = (S.parts && S.parts.doorOpen) || false;
    if (winOpen == null) winOpen = (S.parts && S.parts.windowsOpen) || false;
    if (sunOpen == null) sunOpen = (S.parts && S.parts.sunroofOpen) || false;
    if (trunkOpen == null) trunkOpen = (S.parts && S.parts.trunkOpen) || false;
    doorOpen = optOr('door', doorOpen);
    winOpen = optOr('win', winOpen);
    sunOpen = optOr('sun', sunOpen);
    trunkOpen = optOr('trunk', trunkOpen);

    S.parts = {
      doorOpen: !!doorOpen, windowsOpen: !!winOpen, sunroofOpen: !!sunOpen,
      trunkOpen: !!trunkOpen, mirrorsFolded: !!S.mirrorFolded
    };
    var _openParts = [];
    if (doorOpen) _openParts.push('车门');
    if (winOpen) _openParts.push('车窗');
    if (sunOpen) _openParts.push('天窗');
    if (trunkOpen) _openParts.push('后备箱');
    if (!fromCache && _openParts.length) hqNotifyOnce('parts_open', '车辆未关好', '检测到' + _openParts.join('、') + '处于开启状态', 60 * 60 * 1000);

    // 车锁（V143/V173/V172/V174：0 为锁止，非 0 为解锁；任一车门开启也视为未锁）
    var lockSig = sigAny(map, ['V143', 'V173', 'V172', 'V174']);
    if (lockSig != null) {
      var snapLocked = !lockSig && !doorOpen;
      S.locked = !!optOr('locked', snapLocked);
    }
    if (!fromCache && _hadSnap && !_wasLocked && S.locked) {
      var _lo = S.opt && S.opt.locked;
      var _lp = _lo && (Date.now() - _lo.t < 25000);
      if (!_lp) { try { scheduleLockPhotoCheck(''); } catch (e) {} }
    }

    // 运行中状态：远程启动 P001（备用 V059/V399/V400）、空调 V046、座椅加热 V317/V316、座椅通风 V573/V574、后视镜加热 V504/V505
    var engSig = sigAny(map, ['P001', 'V399', 'V400', 'V059']);
    if (engSig != null) S.engineOn = !!optOr('engine', engSig);
    var acSig = sigAny(map, ['V046']);
    if (acSig != null) S.acOn = !!optOr('ac', acSig);
    var hhSig = sigAny(map, ['V317']);
    if (hhSig != null) S.hostHeat = !!optOr('hostHeat', hhSig);
    var vhSig = sigAny(map, ['V316']);
    if (vhSig != null) S.viceHeat = !!optOr('viceHeat', vhSig);
    var dvSig = sigAny(map, ['V573']);
    if (dvSig != null) S.driverVent = !!optOr('driverVent', dvSig);
    var pvSig = sigAny(map, ['V574']);
    if (pvSig != null) S.passengerVent = !!optOr('passengerVent', pvSig);
    var mhSig = sigAny(map, ['V504', 'V505']);
    if (mhSig != null) {
      S.mirrorHeat = !!optOr('mirror', mhSig);
      if (S.mirrorHeat) S.mirrorHeatUntil = 0;
    } else if (S.mirrorHeat && S.mirrorHeatUntil && Date.now() > S.mirrorHeatUntil) {
      S.mirrorHeat = false;
      S.mirrorHeatUntil = 0;
    }

    updateCtrlState();
  }

  /* 单键状态：每个功能只保留一个按钮，开启/运行才高亮，关闭/收起不高亮
     · warn（未锁 / 未关）：解锁、车窗、天窗、后备箱、遮阳帘
     · run（运行中）：远程启动、空调、座椅加热/通风、后视镜加热 */
  function ctrlActive(type) {
    var p = S.parts || {};
    if (type === 'TRUNK') return !!p.trunkOpen;
    if (type === 'WINDOW') return !!p.windowsOpen;
    if (type === 'SUNROOF') return !!p.sunroofOpen;
    if (type === 'SUNSHADE_SWITCH') return !!S.sunshadeOpen;
    if (type === 'ENGINE') return !!S.engineOn;
    if (type === 'AC_CONTROL') return !!S.acOn;
    if (type === 'HOSTSEAT_HEAT') return !!S.hostHeat;
    if (type === 'VICESEAT_HEAT') return !!S.viceHeat;
    if (type === 'DRIVER_SEAT_VENTILATION') return !!S.driverVent;
    if (type === 'PASSENGER_SEAT_VENTILATION') return !!S.passengerVent;
    if (type === 'EXTERNAL_REARVIEW_MIRROR_HEATING') return !!S.mirrorHeat;
    return false;
  }

  function updateCtrlState() {
    renderCarState();
    renderOneKey();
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
  function applyLocation(r, fromCache) {
    var lt = $('loc-title');
    if (!r || !r.ok) {
      if (lt) lt.textContent = '位置获取失败';
      return;
    }
    var b;
    try { b = JSON.parse(r.body); } catch (e) { return; }
    if (!fromCache) saveCache(CACHE_LOC_KEY, r);
    var l = b.location || {};
    S.loc = l;
    S.locAddr = ''; S.locFull = ''; S.locTitle = '';
    if (l.latitude == null || l.longitude == null) {
      if (lt) lt.textContent = '暂未获取到车辆位置';
      return;
    }
    if (S.loggedIn && (document.querySelector('#p-service.active') || S.apptOpen || S.rightsOpen || S.planOpen || S.recordsOpen)) {
      setTimeout(function () { syncServiceOverview(false); }, 0);
    }
    if (lt) lt.textContent = Number(l.latitude).toFixed(5) + ', ' + Number(l.longitude).toFixed(5);
    var gcj = wgs2gcj(l.latitude, l.longitude);
    resolveLocAddress(gcj.lat, gcj.lng, l, lt);
    if (S.mapOpen) { MAP.car = { lat: gcj.lat, lng: gcj.lng }; mapRender(); }
    if (S.sosOpen) renderSosPage();
  }

  /* WGS84 → GCJ-02（车机定位为 WGS84，高德/系统地图使用 GCJ-02，避免约 500m 偏移） */
  function _geoTLat(x, y) {
    var r = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    r += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
    r += (20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin(y / 3.0 * Math.PI)) * 2.0 / 3.0;
    r += (160.0 * Math.sin(y / 12.0 * Math.PI) + 320 * Math.sin(y * Math.PI / 30.0)) * 2.0 / 3.0;
    return r;
  }
  function _geoTLng(x, y) {
    var r = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    r += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
    r += (20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin(x / 3.0 * Math.PI)) * 2.0 / 3.0;
    r += (150.0 * Math.sin(x / 12.0 * Math.PI) + 300.0 * Math.sin(x / 30.0 * Math.PI)) * 2.0 / 3.0;
    return r;
  }
  function wgs2gcj(lat, lng) {
    var la = Number(lat), lo = Number(lng);
    if (isNaN(la) || isNaN(lo)) return { lat: lat, lng: lng };
    if (lo < 72.004 || lo > 137.8347 || la < 0.8293 || la > 55.8271) return { lat: la, lng: lo };
    var a = 6378245.0, ee = 0.00669342162296594323;
    var x = lo - 105.0, y = la - 35.0;
    var dLat = _geoTLat(x, y), dLng = _geoTLng(x, y);
    var radLat = la / 180.0 * Math.PI;
    var magic = Math.sin(radLat);
    magic = 1 - ee * magic * magic;
    var sqrtMagic = Math.sqrt(magic);
    dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * Math.PI);
    dLng = (dLng * 180.0) / (a / sqrtMagic * Math.cos(radLat) * Math.PI);
    return { lat: la + dLat, lng: lo + dLng };
  }

  /* 经纬度 → 中文地址（高德网页逆地理，失败则保留经纬度） */
  /* 高德网页逆地理不返回乡镇字段，用已核对的地标补全乡镇 */
  var TOWN_HINTS = { '新海佳苑': '功桥镇' };
  function regeoInfo(d) {
    if (!d) return { addr: '', full: '', title: '' };
    var prov = d.province || '', city = d.city || '', dist = d.district || '';
    var base = prov;
    if (city && city !== prov) base += city;
    if (dist && dist !== city) base += dist;
    if (!base && d.desc) base = String(d.desc).replace(/[,，\s]+/g, '');
    var road = '';
    if (d.road_list && d.road_list.length && d.road_list[0].name) {
      road = String(d.road_list[0].name).replace(/^在/, '').trim();
    }
    var near = '';
    if (d.pos) {
      var first = String(d.pos).split(/[,，]/)[0].replace(/^在/, '').replace(/附近$/, '').trim();
      if (first && first.length <= 14) near = first;
    }
    if (!near && road) near = road;
    var town = d.township || d.town || '';
    if (!town && near && TOWN_HINTS[near]) town = TOWN_HINTS[near];
    if (town && base.slice(-town.length) !== town) base += town;
    var label = near || road || '';
    return {
      addr: base + (near ? ' · ' + near : ''),
      full: base + label,
      title: near || road || dist || city || '车辆位置'
    };
  }
  function fmtRegeoAddr(d) { return regeoInfo(d).addr; }

  function resolveLocAddress(lat, lng, loc, lt) {
    if (!N || !N.regeo) return;
    call('regeo', String(lat), String(lng)).then(function (r) {
      if (!r || !r.ok || !r.body || S.loc !== loc) return;
      try {
        var obj = JSON.parse(r.body);
        var info = regeoInfo(obj && obj.data);
        if (!info.addr) return;
        S.locAddr = info.addr;
        S.locFull = info.full;
        S.locTitle = info.title;
        if (lt && S.loc === loc) lt.textContent = info.addr;
        if (S.mapOpen) mapUpdateLabels();
        if (S.sosOpen) renderSosPage();
      } catch (e) {}
    });
  }

  var OFF_CAR = { asked: false, img: '', keys: '', diag: '', applied: '' };
  function applyOfficialCar(vi) {
    var series = String((vi && vi.seriesName) || '');
    var isH5 = series.toUpperCase().replace(/\s+/g, '').indexOf('H5') === 0;
    function applyImg() {
      var imgEl = $('car-static');
      if (!imgEl || isH5 || !OFF_CAR.img) return;
      if (OFF_CAR.applied === OFF_CAR.img) return;
      OFF_CAR.applied = OFF_CAR.img;
      imgEl.src = OFF_CAR.img;
    }
    applyImg();
    if (OFF_CAR.asked || !N || !N.officialCar) return;
    OFF_CAR.asked = true;
    call('officialCar').then(function (r) {
      if (!r) return;
      OFF_CAR.keys = r.keys || ''; OFF_CAR.diag = r.diag || ''; OFF_CAR.diag2 = r.diag2 || '';
      if (r.img) OFF_CAR.img = r.img;
      if (r.capTypes) {
        window.HQ_CAP_TYPES = String(r.capTypes).split(',');
        if (S.vehicle) { S.capInfo = resolveCapabilities(S.vehicle); S.capsKey = ''; buildCtrl(); updateCtrlState(); }
      }
      applyImg();
    });
  }
  function applyVehicle(r) {
    var vinChanged = false;
    if (!r || !r.ok) return vinChanged;
    try {
      var vo = (JSON.parse(r.body).data || {}).vehicleInfoVO || [];
      if (!vo.length) return vinChanged;
      var v = vo[0], vi = v.vehicleInfo || {}, rel = v.vehAccRelVo || {};
      S.vehicle = vi;
      if (!vi.seriesCode && v.seriesCode) vi.seriesCode = v.seriesCode;
      if (!vi.defaultVehicleConfigModel && v.defaultVehicleConfigModel) vi.defaultVehicleConfigModel = v.defaultVehicleConfigModel;
      applyOfficialCar(vi);
      var brand = vi.brandName || '红旗';
      var series = vi.seriesName || '';
      var year = vi.modelYear || '';
      var trim = shortTrim(vi.modelShortName || vi.tdsModelName || '');
      var base = (brand + ' ' + series).trim();
      var title = base;
      if (year) title += ' · ' + year;
      if (trim) title += ' ' + trim;
      $('c-model').textContent = title || '—';
      var ars = $('ar-series'); if (ars) ars.textContent = base || '—';
      var art = $('ar-trim'); if (art) art.textContent = [year, trim].join(' ').trim() || '—';
      var plate = rel.vehicleNumber || '—';
      if (plate !== '—') S.plate = plate;
      $('c-plate').textContent = plate;
      var arp = $('ar-plate'); if (arp) arp.textContent = plate;
      var mas = $('me-archive-sub'); if (mas) mas.textContent = plate !== '—' ? plate : '查看';
      if (vi.vin) {
        var realVin = String(vi.vin).trim().toUpperCase();
        if (realVin !== S.vin) {
          if (S.vin) vinChanged = true;
          S.vin = realVin;
          if (N && N.setVin) { try { N.setVin(realVin); } catch (e) {} }
        }
        var arv2 = $('ar-vin'); if (arv2) arv2.textContent = realVin;
      }
      // 解析远控能力；仅在配置发生变化时重绘控件，避免刷新时闪烁
      var info = resolveCapabilities(vi);
      S.capInfo = info;
      var key = info.supported.join(',') + '|' + info.label;
      if (key !== S.capsKey) {
        S.capsKey = key;
        buildCtrl();
      }
      updateCtrlState();
    } catch (e) {}
    return vinChanged;
  }

  /* ---------------- 控车 ---------------- */
  var ctrlBusy = false;
  async function runControl(btn) {
    if (ctrlBusy) { toast('上一条指令执行中，请稍候…'); return; }
    var op = btn.dataset.op, type = btn.dataset.type, label = btn.dataset.label || '指令';
    var _origType = type;
    // 单键开关：同一功能只保留一个按钮，已开启时再点即关闭，未开启时点击开启
    if (btn.dataset.toggle === '1') {
      if (ctrlActive(type)) {
        if (type === 'HOSTSEAT_HEAT' || type === 'VICESEAT_HEAT' || type === 'DRIVER_SEAT_VENTILATION' || type === 'PASSENGER_SEAT_VENTILATION') {
          op = 'CLOSE'; type = 'SEAT_CLOSE'; label = '关闭座椅';
        } else {
          op = 'CLOSE';
          if (type === 'AC_CONTROL') label = '关闭空调';
          else if (type === 'ENGINE') label = '远程熄火';
          else if (type === 'TRUNK') label = '关闭后备箱';
          else if (type === 'WINDOW') label = '关闭车窗';
          else if (type === 'SUNROOF') label = '关闭天窗';
          else if (type === 'SUNSHADE_SWITCH') label = '关闭遮阳帘';
          else label = '关闭' + label;
        }
      } else {
        if (type === 'AC_CONTROL') label = '开启空调';
        else if (type === 'TRUNK') label = '开启后备箱';
        else if (type === 'WINDOW') label = '开启车窗';
        else if (type === 'SUNROOF') label = '开启天窗';
        else if (type === 'SUNSHADE_SWITCH') label = '开启遮阳帘';
      }
    }
    if (!S.pin) { toast('请先设置服务安全密码'); openPinSheet(); return; }
    ctrlBusy = true;
    btn.classList.add('busy');
    toast(label + ' · 指令已下发…');
    var res = await sendControlCmd(op, type, label);
    btn.classList.remove('busy');
    ctrlBusy = false;
    if (res && res.expired) return handleExpired();
    if (res && res.ok) {
      // 视觉与状态即时联动（车辆端上报后以快照为准，短时保持本地预期避免回跳）
      if (type === 'LOCK') {
        if (op === 'LOCK') { S.locked = true; S.mirrorFolded = true; setOpt('door', false); setOpt('win', false); }
        else { S.locked = false; S.mirrorFolded = false; }
        setOpt('locked', S.locked);
        if (op === 'LOCK') { try { scheduleLockPhotoCheck(res.opId || ''); } catch (e) {} }
      }
      if (type === 'ENGINE') {
        S.engineOn = op === 'OPEN';
        setOpt('engine', S.engineOn);
      }
      if (type === 'AC_CONTROL' || type === 'RAPID_HEATING' || type === 'RAPID_COOLING') {
        S.acOn = type === 'AC_CONTROL' ? op === 'OPEN' : true;
        setOpt('ac', S.acOn);
      }
      if (type === 'HOSTSEAT_HEAT') { S.hostHeat = op === 'OPEN'; setOpt('hostHeat', S.hostHeat); }
      if (type === 'VICESEAT_HEAT') { S.viceHeat = op === 'OPEN'; setOpt('viceHeat', S.viceHeat); }
      if (type === 'DRIVER_SEAT_VENTILATION') { S.driverVent = op === 'OPEN'; setOpt('driverVent', S.driverVent); }
      if (type === 'PASSENGER_SEAT_VENTILATION') { S.passengerVent = op === 'OPEN'; setOpt('passengerVent', S.passengerVent); }
      if (type === 'SEAT_CLOSE') {
        S.hostHeat = S.viceHeat = S.driverVent = S.passengerVent = false;
        setOpt('hostHeat', false); setOpt('viceHeat', false); setOpt('driverVent', false); setOpt('passengerVent', false);
      }
      if (type === 'EXTERNAL_REARVIEW_MIRROR_HEATING') {
        S.mirrorHeat = op === 'OPEN';
        S.mirrorHeatUntil = S.mirrorHeat ? Date.now() + 15 * 60 * 1000 : 0;
        setOpt('mirror', S.mirrorHeat);
        if (S.mirrorHeat) setTimeout(updateCtrlState, 15 * 60 * 1000 + 50);
      }
      if (type === 'TRUNK') setOpt('trunk', op === 'OPEN');
      if (type === 'SUNROOF') setOpt('sun', op === 'OPEN');
      if (type === 'WINDOW') setOpt('win', op === 'OPEN');
      if (type === 'SUNSHADE_SWITCH') { S.sunshadeOpen = op === 'OPEN'; setOpt('sunshade', S.sunshadeOpen); }
      recordCtrlUsage(type);
      S.ctrlRecent[type] = { op: op, t: Date.now() };
      if (type === 'LOCK' || type === 'TRUNK' || type === 'SUNROOF' || type === 'WINDOW' || type === 'ENGINE') {
        var p = S.parts || { doorOpen: false, windowsOpen: false, sunroofOpen: false, trunkOpen: false };
        p.mirrorsFolded = S.mirrorFolded;
        if (type === 'TRUNK') p.trunkOpen = op === 'OPEN';
        if (type === 'SUNROOF') p.sunroofOpen = op === 'OPEN';
        if (type === 'WINDOW') p.windowsOpen = op === 'OPEN';
        if (type === 'LOCK' && op === 'LOCK') { p.doorOpen = false; p.windowsOpen = false; }
        S.parts = p;
      }
      if (type !== 'LOCK') buildCtrl();
      updateCtrlState();
      if (res.state === 'SUCCEED') toast('✓ ' + label + ' 执行成功');
      else toast('✓ ' + label + '：' + (res.msg || '指令已下发'));
      setTimeout(refreshSnapshot, 600);
    } else {
      var _em = String((res && res.msg) || '');
      if (/不支持|未开通|无此功能|没有该功能|功能暂未|无效的(op|操作|类型|指令)|未配备|该车型/i.test(_em)) {
        capHideType(_origType, label);
        toast('本车不支持「' + label + '」，已隐藏该功能');
      } else {
        toast('✗ ' + label + ' 失败：' + (_em || '请稍后重试'));
      }
    }
  }

  /* ============================================================
     二、驾驶数据 & 历史驾驶记录
     ============================================================ */
  async function loadDrive(force) {
    if (S.drive && S.drv.loaded && !force) return;
    var rs = await Promise.all([call('driveSta'), call('driveHistory')]);
    if ((rs[0] && rs[0].expired) || (rs[1] && rs[1].expired)) return handleExpired();
    if (rs[0] && rs[0].ok) {
      try {
        var d = JSON.parse(rs[0].body).data || {};
        S.drive = d;
        $('sv-days').textContent = d.activeDays != null ? fmtInt(d.activeDays) : '—';
        $('sv-mile').textContent = d.totalMileage != null ? fmtInt(Math.round(d.totalMileage)) : '—';
      } catch (e) {}
    }
    if (rs[1] && rs[1].ok) {
      var h = firstResult(bodyOf(rs[1]));
      if (h) {
        var d0 = S.drive || {};
        if (h.travelOdograph == null || isNaN(Number(h.travelOdograph))) {
          var kmv = d0.totalMileage != null ? d0.totalMileage : (d0.travelOdograph != null ? d0.travelOdograph : d0.mileage);
          if (kmv != null && !isNaN(Number(kmv))) h.travelOdograph = Number(kmv);
        }
        function _deepDriveNum(obj, keys, depth) {
          if (!obj || typeof obj !== 'object' || depth > 4) return null;
          for (var k in obj) {
            if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
            if (keys.indexOf(k) >= 0 && obj[k] != null && obj[k] !== '' && !isNaN(Number(obj[k]))) return Number(obj[k]);
          }
          for (var k2 in obj) {
            if (!Object.prototype.hasOwnProperty.call(obj, k2)) continue;
            if (obj[k2] && typeof obj[k2] === 'object') {
              var dv = _deepDriveNum(obj[k2], keys, depth + 1);
              if (dv != null) return dv;
            }
          }
          return null;
        }
        if (h.travelNum == null || isNaN(Number(h.travelNum))) {
          var tn = ['travelNum', 'totalTravelNum', 'totalTrips', 'tripNum', 'totalNumber', 'driveNum', 'travelCount', 'totalCount'];
          var tv = _deepDriveNum(h, tn, 0);
          if (tv == null) tv = _deepDriveNum(bodyOf(rs[1]), tn, 0);
          if (tv == null) tv = _deepDriveNum(d0, tn, 0);
          if (tv != null) h.travelNum = tv;
        }
        S.drv.hist = h;
        S.drv.loaded = true;
        $('sv-score').textContent = num(h.score, 1);
      }
    }
  }

  function tripDurationMin(t) {
    var s = Number(t && t.travelTime) || 0;
    return Math.max(0, Math.round(s / 60));
  }
  function scoreCls(sc) {
    sc = Number(sc);
    if (isNaN(sc)) return '';
    if (sc >= 95) return 's-a';
    if (sc >= 85) return 's-b';
    return 's-c';
  }

  /* ------- 驾驶数据二级页 ------- */
  function openDrivePage() {
    S.drv.open = true;
    var pg = $('drive-page');
    pg.classList.remove('hidden');
    renderDrivePage();
    loadDrivePageData(false);
  }
  function closeDrivePage(silent) {
    if (!S.drv.open) return;
    S.drv.open = false;
    $('drive-page').classList.add('hidden');
    if (!silent) refreshAll(false, true);
  }

  async function loadDrivePageData(force) {
    var jobs = [];
    if (force || !S.drv.hist) jobs.push(loadDrive(true));
    if (S.drv.period !== 'all') jobs.push(loadPeriodData(S.drv.period, force));
    if (force || !S.drv.list.length) jobs.push(loadTrips(1, true));
    await Promise.all(jobs);
    if (S.drv.open) renderDrivePage();
  }

  async function loadPeriodData(period, force) {
    if (period === 'all') {
      if (!S.drv.hist || force) await loadDrive(force);
      return;
    }
    if (S.drv[period] && !force) return;
    S.drv.periodLoading = true; S.drv.periodError = '';
    var r = await call('driveSummary', period);
    S.drv.periodLoading = false;
    if (r && r.expired) return handleExpired();
    if (!r || !r.ok) { S.drv.periodError = (r && r.msg) || '获取失败'; return; }
    var it = firstResult(bodyOf(r));
    S.drv[period] = it || {};
  }

  async function loadTrips(page, reset) {
    if (S.drv.listLoading) return;
    if (!reset && !S.drv.hasMore) return;
    S.drv.listLoading = true; S.drv.listError = '';
    if (reset) renderDriveList();
    var r = await call('driveList', String(page), '10');
    S.drv.listLoading = false;
    if (r && r.expired) return handleExpired();
    if (!r || !r.ok) {
      S.drv.listError = (r && r.msg) || '行程记录获取失败';
      renderDriveList();
      return;
    }
    var b = bodyOf(r);
    var arr = (b && Array.isArray(b.result)) ? b.result : [];
    if (reset) S.drv.list = arr; else S.drv.list = S.drv.list.concat(arr);
    S.drv.page = page;
    S.drv.hasMore = arr.length >= 10;
    renderDriveList();
    setTimeout(function () {
      var b = $('drv-body');
      if (S.drv.open && b && S.drv.hasMore && !S.drv.listLoading && b.scrollHeight <= b.clientHeight + 20) loadTrips(S.drv.page + 1, false);
    }, 80);
  }

  function drvTabsHtml() {
    var tabs = [['week', '本周'], ['month', '本月'], ['year', '今年'], ['all', '累计']];
    var h = '<div class="drv-tabs">';
    for (var i = 0; i < tabs.length; i++) {
      h += '<button class="drv-tab' + (S.drv.period === tabs[i][0] ? ' on' : '') + '" data-period="' + tabs[i][0] + '">' + tabs[i][1] + '</button>';
    }
    return h + '</div>';
  }

  function drvStatsHtml(it, loading, err) {
    if (loading) return '<div class="glass drv-panel"><div class="drv-empty">正在加载…</div></div>';
    if (err) return '<div class="glass drv-panel"><div class="drv-empty">' + esc(err) + '</div></div>';
    if (!it) return '<div class="glass drv-panel"><div class="drv-empty">该时间段暂无驾驶数据</div></div>';
    var cells = [
      ['行驶里程', num(it.travelOdograph, 0), 'km'],
      ['行程次数', num(it.travelNum, 0), '次'],
      ['驾驶时长', fmtDur(it.travelTime), ''],
      ['平均时速', num(it.avgSpeed, 1), 'km/h'],
      ['平均油耗', num(it.avgFuelConsumer, 1), 'L/100km'],
      ['急加速', num(it.rapidAccelerateNum, 0), '次'],
      ['急减速', num(it.rapidDecelerationNum, 0), '次'],
      ['急转弯', num(it.sharpTurnNum, 0), '次'],
      ['超速', num(it.exceedSpeedNum, 0), '次'],
      ['疲劳驾驶', num(it.fatigueDrive, 0), '次']
    ];
    var h = '<div class="drv-stats">';
    for (var i = 0; i < cells.length; i++) {
      h += '<div class="drv-cell"><b>' + cells[i][1] + '<small>' + cells[i][2] + '</small></b><span>' + cells[i][0] + '</span></div>';
    }
    return h + '</div>';
  }

  function tripHtml(t, idx) {
    var dur = fmtDur(t.travelTime);
    var sc = t.score != null ? Math.round(Number(t.score)) : null;
    return '<button class="glass trip" data-trip="' + idx + '">' +
      '<div class="trip-top"><span class="trip-date">' + fmtDateCN(t.startTime) + '</span>' +
      (sc != null ? '<span class="trip-score ' + scoreCls(sc) + '">' + sc + '<small>分</small></span>' : '') + '</div>' +
      '<div class="trip-time"><svg class="ic"><use href="#i-clock"/></svg>' + fmtHM(t.startTime) + ' → ' + fmtHM(t.endTime) + ' · ' + dur + '</div>' +
      '<div class="trip-stats">' +
        '<span><b>' + num(t.travelOdograph, 0) + '</b> km</span>' +
        '<span>均速 <b>' + num(t.avgSpeed, 1) + '</b></span>' +
        '<span>最高 <b>' + num(t.highestSpeed, 1) + '</b></span>' +
        '<span>油耗 <b>' + num(t.avgFuelConsumer, 1) + '</b></span>' +
      '</div>' +
      '<div class="trip-foot"><span class="trip-route-ico" aria-hidden="true"><svg class="ic"><use href="#i-route"/></svg></span><span class="trip-more">详情 ›</span></div>' +
      '</button>';
  }

  function routeBrief(t) {
    if (t.startlongitude == null || t.endlongitude == null) return '暂无起终点坐标';
    return Number(t.startlongitude).toFixed(3) + ',' + Number(t.startlatitude).toFixed(3) + ' → ' +
           Number(t.endlongitude).toFixed(3) + ',' + Number(t.endlatitude).toFixed(3);
  }

  function renderDriveList() {
    var box = $('drv-list');
    if (!box) return;
    var h = '';
    if (!S.drv.list.length) {
      if (S.drv.listLoading) h = '<div class="glass drv-panel"><div class="drv-empty">正在加载历史行程…</div></div>';
      else if (S.drv.listError) h = '<div class="glass drv-panel"><div class="drv-empty">' + esc(S.drv.listError) + '<br><button class="link-btn" id="drv-retry">点击重试</button></div></div>';
      else h = '<div class="glass drv-panel"><div class="drv-empty">暂无历史驾驶记录</div></div>';
    } else {
      for (var i = 0; i < S.drv.list.length; i++) h += tripHtml(S.drv.list[i], i);
      if (S.drv.listError) h += '<div class="drv-foot-note">' + esc(S.drv.listError) + '，<span class="link-btn" id="drv-retry">点击重试</span></div>';
      else if (S.drv.listLoading) h += '<div class="drv-foot-note">正在加载更多…</div>';
      else if (S.drv.hasMore) h += '<div class="drv-foot-note drv-sentinel" id="drv-sentinel">上拉加载更多…</div>';
      else h += '<div class="drv-foot-note">已加载全部 ' + S.drv.list.length + ' 条历史行程</div>';
    }
    box.innerHTML = h;
  }

  function renderDrivePeriod() {
    var box = $('drv-period');
    if (!box) return;
    var p = S.drv.period;
    if (p === 'all') {
      box.innerHTML = S.drv.hist ? drvStatsHtml(S.drv.hist, false, '') :
        '<div class="glass drv-panel"><div class="drv-empty">' + (S.drv.periodError || '正在加载累计驾驶数据…') + '</div></div>';
    } else {
      box.innerHTML = drvStatsHtml(S.drv[p], S.drv.periodLoading, S.drv.periodError);
    }
  }

  function renderDrivePage() {
    var body = $('drv-body');
    if (!body) return;
    var h = S.drv.hist;
    // 顶部总览
    var sc = h && h.score != null ? Number(h.score) : null;
    var ringPct = sc != null ? Math.max(0, Math.min(100, sc)) : 0;
    h += '';
    function _pickDriveNum(objs, keys) {
      for (var oi = 0; oi < objs.length; oi++) {
        var oo = objs[oi]; if (!oo) continue;
        for (var ki = 0; ki < keys.length; ki++) {
          var vv = oo[keys[ki]];
          if (vv != null && vv !== '' && !isNaN(Number(vv))) return Number(vv);
        }
      }
      return null;
    }
    var _totKm = _pickDriveNum([h, S.drive], ['travelOdograph', 'totalMileage', 'totalKm', 'mileage', 'travelMileage', 'totalOdograph']);
    var _totTrips = _pickDriveNum([h, S.drive], ['travelNum', 'totalNumber', 'totalNum', 'tripNum', 'totalTrips', 'driveNum', 'travelCount', 'totalTravelNum', 'totalCount']);
    if (_totTrips == null && S.drv.hasMore === false && S.drv.list.length) _totTrips = S.drv.list.length;
    var top = '<div class="glass drv-hero">' +
      '<div class="drv-ring" style="background:conic-gradient(#e0303a 0 ' + ringPct + '%, rgba(15,30,60,.08) ' + ringPct + '% 100%)">' +
        '<div class="drv-ring-in"><b>' + (sc != null ? num(sc, 1) : '—') + '</b><span>安全评分</span></div>' +
      '</div>' +
      '<div class="drv-hero-r">' +
        '<div class="drv-hero-t">' + (sc != null ? (sc >= 95 ? '驾驶习惯优秀' : (sc >= 85 ? '驾驶习惯良好' : '驾驶习惯待改进')) : '驾驶评分') + '</div>' +
        '<div class="drv-comment">' + esc((h && h.comment) || '暂无驾驶评价') + '</div>' +
        '<div class="drv-mini">' +
          '<span>累计 <b>' + (_totKm != null ? fmtInt(Math.round(_totKm)) : '—') + '</b> km</span>' +
          '<span><b>' + (_totTrips != null ? fmtInt(Math.round(_totTrips)) : '—') + '</b> 次行程</span>' +
        '</div>' +
      '</div>' +
    '</div>';

    var tabs = drvTabsHtml();
    var period = '<div id="drv-period">' + (S.drv.period === 'all'
      ? (S.drv.hist ? drvStatsHtml(S.drv.hist, false, S.drv.periodError) : '<div class="glass drv-panel"><div class="drv-empty">正在加载累计驾驶数据…</div></div>')
      : drvStatsHtml(S.drv[S.drv.period], S.drv.periodLoading, S.drv.periodError)) + '</div>';

    var listHead = '<div class="sec"><span>历史驾驶记录</span><span class="sec-dim" id="drv-count">' + (S.drv.list.length ? ('已加载 ' + S.drv.list.length + ' 条') : '') + '</span></div>';
    var listBox = '<div id="drv-list">' + (function () {
      var tmp = document.createElement('div');
      var old = $('drv-list'); var saved = old ? old.innerHTML : '';
      renderDriveListTo(tmp);
      return tmp.innerHTML;
    })() + '</div>';

    body.innerHTML = top + tabs + period + listHead + listBox + '<div style="height:36px"></div>';
  }

  function renderDriveListTo(box) {
    var real = $('drv-list');
    var h = '';
    if (!S.drv.list.length) {
      if (S.drv.listLoading) h = '<div class="glass drv-panel"><div class="drv-empty">正在加载历史行程…</div></div>';
      else if (S.drv.listError) h = '<div class="glass drv-panel"><div class="drv-empty">' + esc(S.drv.listError) + '<br><button class="link-btn" id="drv-retry">点击重试</button></div></div>';
      else h = '<div class="glass drv-panel"><div class="drv-empty">暂无历史驾驶记录</div></div>';
    } else {
      for (var i = 0; i < S.drv.list.length; i++) h += tripHtml(S.drv.list[i], i);
      if (S.drv.listError) h += '<div class="drv-foot-note">' + esc(S.drv.listError) + '，<span class="link-btn" id="drv-retry">点击重试</span></div>';
      else if (S.drv.listLoading) h += '<div class="drv-foot-note">正在加载更多…</div>';
      else if (S.drv.hasMore) h += '<div class="drv-foot-note drv-sentinel" id="drv-sentinel">上拉加载更多…</div>';
      else h += '<div class="drv-foot-note">已加载全部 ' + S.drv.list.length + ' 条历史行程</div>';
    }
    box.innerHTML = h;
  }

  async function onPeriodTap(p) {
    if (S.drv.period === p && !S.drv.periodError) { renderDrivePage(); return; }
    S.drv.period = p;
    S.drv.periodError = '';
    if (p === 'all') { await loadDrive(false); if (S.drv.open) renderDrivePage(); return; }
    if (!S.drv[p]) {
      S.drv.periodLoading = true;
      renderDrivePage();
      await loadPeriodData(p, false);
      if (S.drv.open) renderDrivePage();
    } else {
      renderDrivePage();
    }
  }

  function openTripSheet(idx) {
    var t = S.drv.list[idx];
    if (!t) return;
    var sc = t.score != null ? Math.round(Number(t.score)) : null;
    var dur = fmtDurClock(t.travelTime);
    var h = '<div class="trip-sheet-head">' +
      '<div><div class="ts-date">' + fmtDateCN(t.startTime) + '</div>' +
      '<div class="ts-sub">' + fmtHM(t.startTime) + ' → ' + fmtHM(t.endTime) + ' · ' + dur + '</div></div>' +
      (sc != null ? '<div class="ts-score ' + scoreCls(sc) + '"><b>' + sc + '</b><span>驾驶评分</span></div>' : '') +
      '</div>';
    // 起终点
    var hasStart = hasMapPoint(t.startlatitude, t.startlongitude);
    var hasEnd = hasMapPoint(t.endlatitude, t.endlongitude);
    var startGeo = hasStart ? Number(t.startlongitude).toFixed(6) + ', ' + Number(t.startlatitude).toFixed(6) : '未记录坐标';
    var endGeo = hasEnd ? Number(t.endlongitude).toFixed(6) + ', ' + Number(t.endlatitude).toFixed(6) : '未记录坐标';
    h += '<div class="ts-card">' +
      '<div class="ts-route-row"><span class="ts-dot s"></span><div><b class="ts-place" id="ts-start-place">' + (hasStart ? '正在获取起点位置…' : '起点位置未记录') + '</b><span class="ts-geo">' + startGeo + '</span></div>' +
      (hasStart ? '<button class="ts-map" data-map="s">地图</button>' : '') + '</div>' +
      '<div class="ts-route-line"></div>' +
      '<div class="ts-route-row"><span class="ts-dot e"></span><div><b class="ts-place" id="ts-end-place">' + (hasEnd ? '正在获取终点位置…' : '终点位置未记录') + '</b><span class="ts-geo">' + endGeo + '</span></div>' +
      (hasEnd ? '<button class="ts-map" data-map="e">地图</button>' : '') + '</div>' +
      '</div>';
    // 核心指标
    var cells = [
      ['行驶里程', num(t.travelOdograph, 1) + ' km'],
      ['平均时速', num(t.avgSpeed, 1) + ' km/h'],
      ['最高时速', num(t.highestSpeed, 1) + ' km/h'],
      ['平均油耗', num(t.avgFuelConsumer, 1) + ' L/100km'],
      ['油耗表现', t.fuelConsumerRate != null ? num(t.fuelConsumerRate, 1) + '%' : '—'],
      ['驾驶时长', dur]
    ];
    h += '<div class="ts-grid">';
    for (var i = 0; i < cells.length; i++) h += '<div class="ts-cell"><b>' + cells[i][1] + '</b><span>' + cells[i][0] + '</span></div>';
    h += '</div>';
    // 驾驶行为
    var ev = [
      ['急加速', t.rapidAccelerateNum, t.rapidAccelerateTime],
      ['急减速', t.rapidDecelerationNum, t.rapidDecelerationTime],
      ['急转弯', t.sharpTurnNum, t.sharpTurnTime],
      ['超速', t.exceedSpeedNum, t.exceedSpeedTime],
      ['疲劳驾驶', t.fatigueDrive, t.fatigueDriveTime],
      ['未系安全带', t.safetyBelt, t.safetyBeltTime],
      ['分心驾驶', t.handsOutNum, t.handsOutTime],
      ['故障驾驶', t.faultDrive, t.faultDriveTime]
    ];
    h += '<div class="ts-sec-t">驾驶行为</div><div class="ts-tags">';
    for (var j = 0; j < ev.length; j++) {
      var cnt = Number(ev[j][1]) || 0;
      h += '<span class="ts-tag' + (cnt > 0 ? ' warn' : '') + '">' + ev[j][0] + ' <b>' + cnt + '</b></span>';
    }
    h += '</div>';
    // 其他
    var extra = [];
    if (t.slidingMileage != null) extra.push(['滑行里程', num(t.slidingMileage, 1) + ' km' + (t.slidingMileageRatio != null ? '（' + num(t.slidingMileageRatio, 1) + '%）' : '')]);
    if (t.idlingDuration != null) extra.push(['怠速时长', fmtDur(t.idlingDuration) + (t.idlingDurationRatio != null ? '（' + num(t.idlingDurationRatio, 1) + '%）' : '')]);
    if (t.airUserTime != null && t.airUserTime > 0) extra.push(['空调使用', fmtDur(t.airUserTime)]);
    if (t.outAvgTemp != null && t.outAvgTemp !== 0) extra.push(['车外均温', num(t.outAvgTemp, 1) + ' ℃']);
    if (extra.length) {
      h += '<div class="ts-sec-t">其他</div><div class="glass list ts-list">';
      for (var k = 0; k < extra.length; k++) h += '<div class="row"><span>' + extra[k][0] + '</span><b>' + extra[k][1] + '</b></div>';
      h += '</div>';
    }
    // 智能辅助
    if (t.adasInfo) {
      var ad = t.adasInfo;
      function on(v) { return Number(v) === 1 ? '开启' : '关闭'; }
      h += '<div class="ts-sec-t">智能辅助（ADAS）</div><div class="ts-tags">' +
        '<span class="ts-tag' + (Number(ad.fcwStatus) ? ' warn' : '') + '">前碰撞预警 <b>' + on(ad.fcwStatus) + '</b></span>' +
        '<span class="ts-tag' + (Number(ad.ldwStatus) ? ' warn' : '') + '">车道偏离 <b>' + on(ad.ldwStatus) + '</b></span>' +
        '<span class="ts-tag' + (Number(ad.lkaStatus) ? ' warn' : '') + '">车道保持 <b>' + on(ad.lkaStatus) + '</b></span>' +
        '<span class="ts-tag' + (Number(ad.bsdStatus) ? ' warn' : '') + '">盲区监测 <b>' + on(ad.bsdStatus) + '</b></span>' +
        '</div>';
    }
    if (t.scoreEvaluation) h += '<div class="ts-eval"><b>评价</b>' + esc(t.scoreEvaluation) + '</div>';
    h += '<p class="ts-note">记录 ID：' + esc(t.id || '—') + '</p>';
    h += '<button class="btn ghost" id="ts-close">关闭</button>';
    openSheet(h);
    $('ts-close').addEventListener('click', closeSheet);
    function fillTripPlace(id, lat, lng, fallback) {
      var el = $(id);
      if (!el) return;
      el.dataset.destination = fallback;
      call('regeo', String(lat), String(lng)).then(function (r) {
        // Another trip may have replaced this sheet before the lookup completed.
        if ($(id) !== el) return;
        var label = '';
        try {
          var info = regeoInfo((bodyOf(r) || {}).data);
          label = mapLabel(info.addr) || mapLabel(info.title);
        } catch (e) {}
        if (!label || label === '车辆位置' || label === '车辆定位') label = fallback;
        el.dataset.destination = label;
        el.textContent = label;
      });
    }
    if (hasStart) fillTripPlace('ts-start-place', t.startlatitude, t.startlongitude, '行程起点');
    if (hasEnd) fillTripPlace('ts-end-place', t.endlatitude, t.endlongitude, '行程终点');
    var maps = document.querySelectorAll('.ts-map');
    for (var m = 0; m < maps.length; m++) {
      maps[m].addEventListener('click', function () {
        var start = this.dataset.map === 's';
        var el = $(start ? 'ts-start-place' : 'ts-end-place');
        openDestination(start ? t.startlatitude : t.endlatitude, start ? t.startlongitude : t.endlongitude,
          el && el.dataset.destination, '', start ? '行程起点' : '行程终点');
      });
    }
  }

  /* ---------------- 停车拍照：车辆拍摄并上传到云端的停车照片 ---------------- */
  var PARK_MAX = 9;
  function normalizeParkPhotos(d) {
    var raw = (d && (d.picList || d.photos || d.list || d.parkingPhotoList)) || [];
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i];
      if (!it) continue;
      var url = '', name = '', ts = 0;
      if (typeof it === 'string') { url = it; }
      else {
        url = it.picUrl || it.url || it.photoUrl || it.picPath || it.imgUrl || it.imageUrl || it.fileUrl || it.pic || '';
        name = it.picName || it.name || it.title || it.remark || '';
        ts = Number(it.picTime || it.createTime || it.uploadTime || it.gmtCreate || it.ts || it.time || 0) || 0;
      }
      if (typeof url !== 'string' || !url) continue;
      url = url.trim();
      if (url.indexOf('//') === 0) url = 'https:' + url;
      if (ts > 0 && ts < 100000000000) ts = ts * 1000;
      out.push({ url: url, name: name, ts: ts, dataUrl: '', _loading: false, _err: '' });
    }
    return out;
  }
  function updateParkCount() {
    var n = (S.parkPhotos || []).length;
    var t = $('sv-park-up-t'); if (t) t.textContent = n + '/' + PARK_MAX + ' 张';
    var ct = $('car-park-t'); if (ct) ct.textContent = n ? ('已存 ' + n + '/' + PARK_MAX + ' 张') : ('0/' + PARK_MAX + ' 张');
    var pt = $('sv-park-t'); if (pt && S.park) pt.textContent = n ? (n + ' 张照片') : '暂无照片';
  }
  function renderParkFloat() {
    var el = $('park-float');
    if (!el) return;
    var list = S.parkPhotos || [];
    if (!list.length) { el.classList.add('hidden'); return; }
    var th = $('pf-thumbs');
    if (th) th.innerHTML = '<span class="pf-ico"><svg class="ic"><use href="#i-camera"/></svg></span>';
    var pc = $('pf-count'); if (pc) pc.textContent = list.length + ' 张照片 · 点击查看';
    el.classList.remove('hidden');
  }
  async function fetchParkImage(p) {
    if (!p || p.dataUrl || p._loading || !p.url) return;
    p._loading = true;
    try {
      var r = await call('fetchImage', p.url);
      if (r && r.ok && r.dataUrl) { p.dataUrl = r.dataUrl; p._err = ''; }
      else { p._err = (r && r.msg) || '图片加载失败'; }
    } catch (e) { p._err = '图片加载失败'; }
    p._loading = false;
  }
  async function prefetchParkImages() {
    var list = S.parkPhotos || [];
    for (var i = 0; i < list.length; i++) {
      if (!list[i].dataUrl) await fetchParkImage(list[i]);
      if ($('pk-grid')) paintParkSheet();
    }
  }
  async function loadParking(silent, force, detectNew) {
    if (S.parkLoading && !force) return S.parkPhotos || [];
    S.parkLoading = true;
    var r = await call('parking');
    S.parkLoading = false;
    if (r && r.expired) { handleExpired(); return S.parkPhotos || []; }
    if (!r || !r.ok) {
      S.parkDiag = { t: Date.now(), ok: false, code: (r && r.code) || 0, msg: (r && r.msg) || '读取停车照片失败', body: (r && r.body) || '' };
      paintParkDiag();
      if ($('pk-grid')) paintParkSheet();
      if (!silent) toast((r && r.msg) || '读取停车照片失败');
      return S.parkPhotos || [];
    }
    S.parkDiag = { t: Date.now(), ok: true, code: r.code || 200, msg: '', body: r.body || '' };
    try {
      var o = JSON.parse(r.body) || {};
      var d = o.data || (o.result && o.result.data) || o.result || {};
      S.park = d;
      S.parkPhotos = normalizeParkPhotos(d);
      S.parkLoaded = true;
      paintParkDiag();
      var prevSeen = readSeenPark();
      var newOnes = [];
      if (detectNew && prevSeen.length) newOnes = S.parkPhotos.filter(function (p) { return p && p.url && prevSeen.indexOf(p.url) < 0; });
      writeSeenPark(S.parkPhotos);
      updateParkCount();
      renderParkFloat();
      if ($('pk-grid')) { paintParkSheet(); prefetchParkImages(); }
      if (detectNew && newOnes.length) {
        toast('发现 ' + newOnes.length + ' 张新的停车照片');
        try { call('notify', '新的停车照片', '车辆上传了 ' + newOnes.length + ' 张新的停车照片', 'park_new'); } catch (e) {}
      }
      return S.parkPhotos;
    } catch (e) { if (!silent) toast('停车照片数据解析失败'); return S.parkPhotos || []; }
  }
  function readSeenPark() {
    try { var a = JSON.parse(localStorage.getItem('hqlink_park_seen') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function writeSeenPark(list) {
    try { localStorage.setItem('hqlink_park_seen', JSON.stringify((list || []).map(function (p) { return p && p.url; }).filter(Boolean))); } catch (e) {}
  }
  async function fetchParkingRaw(opId) {
    var r = await call('parking', opId || '');
    if (r && r.expired) { handleExpired(); return null; }
    if (!r || !r.ok) return null;
    try {
      var o = JSON.parse(r.body) || {};
      return o.data || (o.result && o.result.data) || o.result || {};
    } catch (e) { return null; }
  }
  var lockPhotoSeq = 0;
  var lockPhotoTimer = null;
  function onLockPhotos(fresh) {
    var n = fresh.length;
    try { call('notify', '锁车照片已上传', '车辆已上锁，已自动拍摄并保存 ' + n + ' 张锁车照片', 'lock_photo'); } catch (e) {}
    toast('锁车照片已上传，共 ' + n + ' 张');
    var p = fresh[0];
    if (!p) return;
    var active = document.querySelector('.page.active');
    var onCar = active && active.id === 'p-car';
    if (document.hidden || !S.loggedIn || !onCar) return;
    if (p.dataUrl) { openParkPhotoByUrl(p.url); return; }
    fetchParkImage(p).then(function () {
      if (S.parkLightbox >= 0) return;
      if (!document.hidden) openParkPhotoByUrl(p.url);
    });
  }
  function openParkPhotoByUrl(url) {
    var list = S.parkPhotos || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].url === url) { openParkLightbox(i); return; }
    }
    if (list.length) openParkLightbox(0);
  }
  /* 锁车后等待车辆自动拍摄并上传锁车照片：按 operationId（如有）与最新列表轮询，发现新照片即推送到 App */
  async function scheduleLockPhotoCheck(opId) {
    var seq = ++lockPhotoSeq;
    var delays = [2500, 5000, 8000, 12000, 18000];
    for (var i = 0; i < delays.length; i++) {
      await hqSleep(delays[i]);
      if (seq !== lockPhotoSeq || !S.loggedIn) return;
      var d = null;
      if (opId) d = await fetchParkingRaw(opId);
      if (!d) d = await fetchParkingRaw('');
      if (seq !== lockPhotoSeq) return;
      var list = normalizeParkPhotos(d);
      var seen = readSeenPark();
      var fresh = list.filter(function (p) { return p && p.url && seen.indexOf(p.url) < 0; });
      if (fresh.length) {
        await loadParking(true, true, false);
        if (seq !== lockPhotoSeq) return;
        var urls = {};
        for (var j = 0; j < fresh.length; j++) urls[fresh[j].url] = 1;
        var targets = (S.parkPhotos || []).filter(function (p) { return p && urls[p.url]; });
        if (!targets.length) {
          S.parkPhotos = fresh.concat(S.parkPhotos || []);
          writeSeenPark(S.parkPhotos);
          updateParkCount();
          renderParkFloat();
          if ($('pk-grid')) paintParkSheet();
          targets = fresh;
        }
        onLockPhotos(targets);
        return;
      }
    }
  }

  function parkDiagText() {
    var d = S.parkDiag;
    if (!d && !S.parkExpDiag) return '尚未查询车辆停车照片';
    var lines = [];
    if (d) {
      var ts = new Date(d.t || Date.now());
      var tm = ('0' + ts.getHours()).slice(-2) + ':' + ('0' + ts.getMinutes()).slice(-2) + ':' + ('0' + ts.getSeconds()).slice(-2);
      lines.push('时间 ' + tm);
      lines.push('结果 ' + (d.ok ? '成功' : '失败') + (d.code ? '（code=' + d.code + '）' : '') + ' · 照片 ' + ((S.parkPhotos || []).length) + ' 张');
      if (d.msg) lines.push('提示 ' + d.msg);
      if (d.body) lines.push('返回 ' + String(d.body).slice(0, 600));
    }
    if (S.parkExpDiag) lines.push('实验 ' + S.parkExpDiag);
    return lines.join('\n');
  }
  function paintParkDiag() {
    var el = $('pk-diag');
    if (el) el.textContent = parkDiagText();
  }
  function setExpDiag(text) {
    S.parkExpDiag = text || '';
    paintParkDiag();
  }
  async function runExperiment(op, type, label) {
    if (typeof ctrlBusy !== 'undefined' && ctrlBusy) { toast('上一条指令执行中，请稍候…'); return; }
    if (!S.pin) { toast('请先设置服务安全密码'); openPinSheet(); return; }
    ctrlBusy = true;
    toast(label + ' · 指令已下发…');
    var res = await callControl(op, type, '{}', label);
    ctrlBusy = false;
    if (res && res.expired) return handleExpired();
    if (res && res.ok) {
      recordCtrlUsage(type);
      S.ctrlRecent[type] = { op: op, t: Date.now() };
      setExpDiag(label + '：已下发（' + (res.msg || '等待车辆响应') + '）');
      toast('✓ ' + label + '：' + (res.msg || '指令已下发'));
    } else {
      var em = (res && res.msg) || '请稍后重试';
      setExpDiag(label + ' 失败：' + em);
      toast('✗ ' + label + ' 失败：' + em);
    }
  }
  function openMyParkSheet() {
    var h = '<div class="pk-head"><div><h3>停车拍照</h3>' +
      '<p class="pk-sub">车辆停车后自动拍摄并上传到红旗云端，共 <b id="pk-count">' + ((S.parkPhotos || []).length) + '</b> 张</p></div>' +
      '<button class="pk-close" id="pk-close" type="button" aria-label="关闭"><svg class="ic"><use href="#i-x"/></svg></button></div>' +
      '<div class="pk-grid" id="pk-grid"></div>' +
      '<div class="pk-actions"><button class="pk-act primary" id="pk-refresh" type="button"><svg class="ic"><use href="#i-refresh"/></svg>刷新照片</button></div>' +
      '<p class="pk-tip">照片由车辆自身摄像头拍摄并推送至云端，需要车辆开启「停车拍照」功能，并在停车熄火后触发上传。</p>' +
      '<div class="pk-diag-box"><div class="pk-diag" id="pk-diag"></div><button type="button" class="pk-diag-copy" id="pk-diag-copy">复制诊断信息</button></div>' +
      '<details class="pk-exp" id="pk-exp"><summary>实验功能 · 哨兵模式 / 车内影像（车端支持才有效）</summary>' +
      '<div class="pk-exp-row"><b>哨兵模式</b><button type="button" data-exp="SENTRY_MODE" data-op="OPEN">开启</button><button type="button" data-exp="SENTRY_MODE" data-op="CLOSE">关闭</button></div>' +
      '<div class="pk-exp-row"><b>车内影像</b><button type="button" data-exp="VIDEO" data-op="OPEN">开启</button><button type="button" data-exp="VIDEO" data-op="CLOSE">关闭</button></div>' +
      '<p class="pk-exp-tip">以上为官方协议中未验证的实验指令，仅记录接口返回结果，不保证车辆会执行或产生停车照片。</p>' +
      '</details>';
    openSheet(h);
    $('pk-close').addEventListener('click', closeSheet);
    $('pk-refresh').addEventListener('click', function () { loadParking(false, true); });
    $('pk-diag-copy').addEventListener('click', function () { try { N.copyText(parkDiagText()); } catch (e) {} });
    var expBox = $('pk-exp');
    if (expBox) expBox.addEventListener('click', function (ev) {
      var t = ev.target;
      var b = t && t.closest ? t.closest('[data-exp]') : null;
      if (!b) return;
      ev.preventDefault();
      var type = b.getAttribute('data-exp'), op = b.getAttribute('data-op');
      var nm = type === 'SENTRY_MODE' ? '哨兵模式' : '车内影像';
      runExperiment(op, type, nm + (op === 'OPEN' ? '开启' : '关闭'));
    });
    paintParkDiag();
    paintParkSheet();
    loadParking(true, true).then(function () { if ($('pk-grid')) { paintParkSheet(); prefetchParkImages(); } });
  }
  function paintParkSheet() {
    var grid = $('pk-grid');
    if (!grid) return;
    var list = S.parkPhotos || [];
    var cnt = $('pk-count'); if (cnt) cnt.textContent = list.length;
    var html = '';
    if (!list.length) {
      if (S.parkLoading) html += '<div class="pk-empty">正在查询车辆停车照片…<em>正在向红旗云端获取</em></div>';
      else if (S.parkDiag && !S.parkDiag.ok) html += '<div class="pk-empty">查询失败<em>' + esc(S.parkDiag.msg || '请查看下方诊断信息') + '</em></div>';
      else html += '<div class="pk-empty">暂无停车照片<em>车辆停车并开启停车拍照后，照片会自动上传到这里</em></div>';
    }
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var inner = p.dataUrl ? '<img src="' + esc(p.dataUrl) + '" alt="' + esc(p.name || '停车照片') + '">' :
        (p._err ? '<span class="pk-ph-err">' + esc(p._err) + '</span>' : '<span class="pk-ph-load">加载中…</span>');
      html += '<div class="pk-cell">' +
        '<button class="pk-img-btn pk-ph" type="button" data-pk-view="' + i + '" aria-label="查看停车照片">' + inner + '</button>' +
        '</div>';
    }
    grid.classList.toggle('empty', !list.length);
    grid.innerHTML = html;
    grid.onclick = function (ev) {
      var t = ev.target;
      var vb = t && t.closest ? t.closest('[data-pk-view]') : null;
      if (vb) { openParkLightbox(parseInt(vb.getAttribute('data-pk-view'), 10) || 0); }
    };
  }
  function openParkLightbox(idx) {
    var list = S.parkPhotos || [];
    if (idx < 0 || idx >= list.length) return;
    S.parkLightbox = idx;
    var lb = $('park-lightbox');
    if (!lb) return;
    paintParkLightbox();
    lb.classList.remove('hidden');
    requestAnimationFrame(function () { lb.classList.add('show'); });
  }
  function paintParkLightbox() {
    var list = S.parkPhotos || [];
    if (S.parkLightbox < 0 || S.parkLightbox >= list.length) { closeParkLightbox(); return; }
    var p = list[S.parkLightbox];
    var img = $('pkl-img');
    if (img) {
      if (p.dataUrl) { img.src = p.dataUrl; img.style.visibility = 'visible'; }
      else {
        img.removeAttribute('src'); img.style.visibility = 'hidden';
        fetchParkImage(p).then(function () { if (S.parkLightbox >= 0) { paintParkLightbox(); paintParkSheet(); } });
      }
    }
    var idx = $('pkl-idx'); if (idx) idx.textContent = (S.parkLightbox + 1) + ' / ' + list.length;
    var cap = $('pkl-cap');
    if (cap) {
      var ds = '';
      if (p.ts) {
        var ts = new Date(p.ts);
        if (!isNaN(ts.getTime())) ds = (ts.getMonth() + 1) + '月' + ts.getDate() + '日 ' + ('0' + ts.getHours()).slice(-2) + ':' + ('0' + ts.getMinutes()).slice(-2);
      }
      cap.textContent = (p.name || '停车照片') + (ds ? ' · ' + ds : '');
    }
    var multi = list.length > 1;
    var pv = $('pkl-prev'), nx = $('pkl-next');
    if (pv) pv.style.visibility = multi ? 'visible' : 'hidden';
    if (nx) nx.style.visibility = multi ? 'visible' : 'hidden';
  }
  function closeParkLightbox() {
    var lb = $('park-lightbox');
    if (!lb) return;
    S.parkLightbox = -1;
    lb.classList.remove('show');
    setTimeout(function () { if (S.parkLightbox < 0) lb.classList.add('hidden'); }, 180);
  }
  function stepParkLightbox(d) {
    var list = S.parkPhotos || [];
    if (list.length < 2 || S.parkLightbox < 0) return;
    S.parkLightbox = (S.parkLightbox + d + list.length) % list.length;
    paintParkLightbox();
  }

  /* ---------------- 服务安全码（官方短信验证码 + resetPinCode） ---------------- */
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
    if (!S.phone || !/^1[3-9]\d{9}$/.test(S.phone)) { toast('当前账号缺少绑定手机号，请重新登录后再试'); return; }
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

  /* ---------------- 弹层 ---------------- */
  var sheetHideTimer = null;
  function openSheet(html) {
    resetPinFlow();
    clearTimeout(sheetHideTimer);
    $('sheet-body').innerHTML = html;
    var m = $('sheet-mask');
    m.classList.remove('hidden');
    requestAnimationFrame(function () { m.classList.add('show'); });
    S.sheetOpen = true;
  }
  function closeSheet() {
    stopPinFlowTimer();
    pinFlow.left = 0;
    var m = $('sheet-mask');
    m.classList.remove('show');
    S.sheetOpen = false;
    clearTimeout(sheetHideTimer);
    sheetHideTimer = setTimeout(function () { m.classList.add('hidden'); }, 220);
  }

  function openTireSheet() {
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

  /* ---------------- 一键启动 + 空调温度/档位 ---------------- */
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
  function hqSleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  async function callAirControl(op, type, ext) {
    if (type === 'AC_CONTROL') {
      if (op === 'CLOSE') {
        return await call('control', 'CLOSE', 'AC_CONTROL', JSON.stringify({ '20': '0' }));
      }
      var wantT = ext && ext['22'] && ext['22'][1] != null ? String(ext['22'][1]) : String(CLIMATE.temp);
      var wantF = ext && ext['23'] && ext['23'][1] != null ? String(ext['23'][1]) : String(CLIMATE.fan);
      // 1) 先仅下发电源开启（实测 HS5 可用）
      var rp = await call('control', 'OPEN', 'AC_CONTROL', JSON.stringify({ '20': '1' }));
      if (rp && rp.expired) return rp;
      if (!rp || !rp.ok) return rp;
      // 2) 单独下发温度（官方编码为 T+整数，如 T26）
      await hqSleep(600);
      var tNum = parseFloat(wantT);
      var tVal = isNaN(tNum) ? ('T' + wantT) : ('T' + Math.round(tNum));
      var rt = await call('control', 'OPEN', 'AC_CONTROL', JSON.stringify({ '22': ['1', tVal] }));
      if (rt && rt.expired) return rt;
      if (rt && !rt.ok && /0021/.test(rt.msg || '')) { await hqSleep(1500); rt = await call('control', 'OPEN', 'AC_CONTROL', JSON.stringify({ '22': ['1', tVal] })); }
      // 3) 单独下发风量
      await hqSleep(600);
      var rf = await call('control', 'OPEN', 'AC_CONTROL', JSON.stringify({ '23': ['1', wantF] }));
      if (rf && rf.expired) return rf;
      if (rf && !rf.ok && /0021/.test(rf.msg || '')) { await hqSleep(1500); rf = await call('control', 'OPEN', 'AC_CONTROL', JSON.stringify({ '23': ['1', wantF] })); }
      var tempOk = !!(rt && rt.ok), fanOk = !!(rf && rf.ok);
      rp.acNote = (tempOk && fanOk) ? '' : (tempOk ? 'temp' : (fanOk ? 'fan' : 'basic'));
      return rp;
    }
    if (type === 'RAPID_HEATING' || type === 'RAPID_COOLING') {
      return await call('control', 'OPEN', type, JSON.stringify({ '20': '1', '22': ['1', 'T14'], '23': ['1', '3'], '29': ['1', '15'] }));
    }
    return await call('control', op, type, JSON.stringify(ext || {}));
  }
  async function sendControlCmd(op, type, label) {
    if (type === 'AC_CONTROL') {
      if (op === 'CLOSE') return await callAirControl('CLOSE', 'AC_CONTROL', climateExt(false));
      return await callAirControl('OPEN', 'AC_CONTROL', climateExt(true));
    }
    if (type === 'RAPID_HEATING' || type === 'RAPID_COOLING') {
      return await callAirControl('OPEN', type, { '20': '1', '22': ['1', 'T14'], '23': ['1', '3'], '29': ['1', '15'] });
    }
    return await callControl(op, type, '{}', label);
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
        if (needAc && acOk) await hqSleep(600);
        toast(acOk ? '空调已开启，正在启动车辆…' : '一键启动：正在启动车辆…');
        var r1 = await callControl('OPEN', 'ENGINE', '{}', '启动车辆');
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
      setTimeout(refreshSnapshot, 600);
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
      setTimeout(refreshSnapshot, 600);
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
        var r2 = await callControl('CLOSE', 'ENGINE', '{}', '远程熄火');
        if (r2 && r2.ok) { S.engineOn = false; setOpt('engine', false); } else ok = false;
      }
      toast(ok ? (acOnly ? '✓ 空调已关闭' : (hadEngine ? '✓ 空调与车辆已关闭' : '✓ 空调已关闭')) : '部分指令未成功，请稍后重试');
    } finally {
      oneKeyBusy = false; updateCtrlState();
      setTimeout(refreshSnapshot, 600);
    }
  }
  async function oneKeyEngineOff() {
    if (oneKeyBusy) return;
    if (!S.pin) { toast('请先设置服务安全密码'); openPinSheet(); return; }
    oneKeyBusy = true; renderOneKey();
    try {
      var r = await callControl('CLOSE', 'ENGINE', '{}', '远程熄火');
      if (r && r.ok) { S.engineOn = false; setOpt('engine', false); toast('✓ 远程熄火成功'); }
      else toast('熄火失败：' + ((r && r.msg) || '请稍后重试'));
    } finally {
      oneKeyBusy = false; updateCtrlState();
      setTimeout(refreshSnapshot, 600);
    }
  }
  function oneKeyTapMain() {
    if (oneKeyBusy) return;
    if (S.acOn) oneKeyStop(false);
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

  function openPinSheet() {
    openSheet('<h3>填写服务安全密码</h3><p>控车时需要验证的 6 位服务安全密码，请填写您本人在官方「红旗智联」中设置的那一个。</p>' +
      '<div class="field"><input id="sheet-pin" type="tel" inputmode="numeric" maxlength="6" placeholder="6 位服务安全密码"></div>' +
      '<button class="btn primary" id="sheet-pin-save">保存</button>' +
      '<button class="btn ghost" id="sheet-pin-reset">忘记安全码？通过短信重置</button>');
    $('sheet-pin').value = S.pin || '';
    $('sheet-pin-save').addEventListener('click', function () {
      var v = $('sheet-pin').value.replace(/\D/g, '').trim();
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
      var oldv = $('pw-old').value.replace(/\D/g, '').trim();
      var nv = $('pw-new').value.replace(/\D/g, '').trim();
      var nv2 = $('pw-new2').value.replace(/\D/g, '').trim();
      var code = $('pw-code').value.replace(/\D/g, '').trim();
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
      var code = $('pin-reset-code').value.replace(/\D/g, '').trim();
      var nv = $('pin-reset-new').value.replace(/\D/g, '').trim();
      var nv2 = $('pin-reset-new2').value.replace(/\D/g, '').trim();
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

  function openPhoneSheet() {
    openSheet('<h3>修改手机号</h3><p>修改本机账号显示的手机号，保存后立即生效并保留当前登录状态。</p>' +
      '<div class="field"><input id="sheet-phone" type="tel" inputmode="numeric" maxlength="11" placeholder="请输入 11 位手机号"></div>' +
      '<button class="btn primary" id="sheet-phone-save">保存</button>' +
      '<p class="sync-tip">如需更换官方账号绑定手机号，请先在官方「红旗智联」完成换绑后再登录。</p>');
    $('sheet-phone').value = S.phone || '';
    $('sheet-phone-save').addEventListener('click', async function () {
      var v = $('sheet-phone').value.replace(/\D/g, '').trim();
      if (v.length !== 11) { toast('请输入 11 位手机号'); return; }
      var r = null;
      try { r = JSON.parse(await call('setPhone', v)); } catch (e) { r = null; }
      if (!r || !r.ok) { toast((r && r.msg) || '保存失败'); return; }
      S.phone = r.phone || v;
      applyIdentity();
      closeSheet();
      toast('手机号已更新');
    });
  }

  function openAboutSheet() {
    openSheet('<h3>关于红旗LINK</h3>' +
      '<p>版本 v' + esc(S.version) + ' · 独立客户端</p>' +
      '<p>应用直连红旗官方网关，使用您本人的红旗智联账号登录，不经过任何第三方服务器。</p>' +
      '<p>已接入：短信验证码登录 · 车况同步 · 车型配置自适应远控 · 3D 车模实时状态 · 车内视角 · 驾驶数据与历史行程 · 车辆定位 · 在线更新。</p>' +
      (OFF_CAR.keys ? '<p style="font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all">车辆字段：' + esc(OFF_CAR.keys) + (OFF_CAR.diag ? '<br>图片候选：' + esc(OFF_CAR.diag) : '') + '</p>' : '') +
      (OFF_CAR.diag2 ? '<p style="font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all">接口字段：' + esc(OFF_CAR.diag2) + '</p>' : '') +
      (CAP_HIDDEN.length ? '<p style="font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all">已自动隐藏不支持功能：' + esc(CAP_HIDDEN.join(',')) + '</p>' : '') +
      (window.__HQ_SNAP_DIAG ? '<p style="font-size:10px;line-height:1.5;color:#93a1b8;word-break:break-all">车况字段：' + esc(window.__HQ_SNAP_DIAG) + '</p>' : '') +
      '<button class="btn ghost" id="about-close">关闭</button>');
    $('about-close').addEventListener('click', closeSheet);
  }

  /* ---------------- 多设备同步登录 ---------------- */
  async function openSyncSheet() {
    var code = '';
    try { code = await call('exportSession') || ''; } catch (e) {}
    if (!code) { toast('当前没有可导出的登录态，请先登录'); return; }
    openSheet('<h3>多设备同步登录</h3>' +
      '<p>同步登录态与已保存的服务安全码。红旗服务端同一账号只认最新一个登录令牌，在新设备上直接短信登录会把本机顶下线；用另一台设备扫码或粘贴下方同步码，即可与本机同时在线并直接控车。</p>' +
      '<div class="qr-wrap"><div id="sync-qr-box" class="qr-ph">正在生成二维码…</div></div>' +
      '<p class="sync-or">或复制同步码</p>' +
      '<textarea id="sync-code" class="sync-box" readonly>' + esc(code) + '</textarea>' +
      '<button class="btn primary" id="sync-copy"><svg class="ic"><use href="#i-check"/></svg>复制同步码</button>' +
      '<p class="sync-tip">同步码包含登录凭证与安全码，请勿发给他人；任一设备重新短信登录或修改安全码后需重新生成。</p>');
    try {
      var b64 = await call('makeQr', code) || '';
      if (b64) {
        $('sync-qr-box').outerHTML = '<img id="sync-qr" class="qr-img" alt="同步登录二维码" src="data:image/png;base64,' + b64 + '">';
      } else {
        $('sync-qr-box').textContent = '二维码生成失败，请复制下方同步码';
      }
    } catch (e) {
      var qb = $('sync-qr-box');
      if (qb) qb.textContent = '二维码生成失败，请复制下方同步码';
    }
    $('sync-copy').addEventListener('click', function () {
      try { N.copyText($('sync-code').value); } catch (e) {}
      toast('同步码已复制');
    });
  }

  function openImportSheet() {
    openSheet('<h3>导入登录态</h3>' +
      '<p>扫描另一台已登录红旗LINK的设备上的同步二维码，或粘贴同步码（HQ1. 开头）。导入后无需短信验证即可直接使用，并同步登录态与安全码，且不会把原设备顶下线。</p>' +
      '<button class="btn primary" id="sync-scan"><svg class="ic"><use href="#i-qr"/></svg>扫一扫二维码</button>' +
      '<button class="btn ghost" id="sync-pick"><svg class="ic"><use href="#i-camera"/></svg>从相册选择二维码图片</button>' +
      '<p class="sync-or">或粘贴同步码</p>' +
      '<textarea id="sync-in" class="sync-box" placeholder="在此粘贴同步码"></textarea>' +
      '<div class="field"><input id="sync-tail" type="tel" inputmode="numeric" maxlength="4" placeholder="同账号手机号后 4 位" autocomplete="off"></div>' +
      '<p class="sync-tip">导入前需验证同步码所属账号的手机尾号（后 4 位）。</p>' +
      '<button class="btn primary" id="sync-apply">验证并导入登录</button>');
    $('sync-apply').addEventListener('click', applySyncCode);
    function useQrResult(r) {
      if (r && r.ok && r.text) {
        if ($('sync-in')) $('sync-in').value = r.text.trim();
        toast('已识别同步码，请输入同账号手机号后 4 位');
        if ($('sync-tail')) { try { $('sync-tail').focus(); } catch (e) {} }
      } else if (r && r.msg) {
        toast(r.msg);
      }
    }
    $('sync-scan').addEventListener('click', function () {
      if (!N.scanQr) { toast('当前设备不支持扫码'); return; }
      call('scanQr').then(useQrResult);
    });
    $('sync-pick').addEventListener('click', function () {
      if (!N.pickQrImage) { toast('当前版本不支持相册识别'); return; }
      call('pickQrImage').then(useQrResult);
    });
  }

  async function applySyncCode() {
    var v = ($('sync-in') && $('sync-in').value ? $('sync-in').value : '').trim();
    if (!v) { toast('请先粘贴同步码'); return; }
    var tailEl = $('sync-tail');
    var tail = (tailEl && tailEl.value ? tailEl.value : '').replace(/\D/g, '').trim();
    if (tail.length !== 4) {
      toast('请输入同账号手机号后 4 位');
      if (tailEl) { try { tailEl.focus(); } catch (e) {} }
      return;
    }
    var r = null;
    try { r = JSON.parse(await call('importSession', v, tail)); } catch (e) { r = { ok: false, msg: '同步码无效' }; }
    if (!r || !r.ok) {
      toast((r && r.msg) || '同步码无效');
      if (tailEl) { try { tailEl.focus(); if (tailEl.select) tailEl.select(); } catch (e) {} }
      return;
    }
    S.loggedIn = true;
    S.phone = r.phone || '';
    S.nickName = r.nickName || '';
    S.aid = r.aid || '';
    S.hqAid = r.hqAid || r.kcId || S.hqAid || '';
    S.vin = r.vin || S.vin || '';
    S.avatar = r.avatar || '';
    S.bio = r.bio || '';
    S.pin = r.pin || '';
    updatePinState();
    closeSheet();
    lerr('');
    toast(S.pin ? '登录态与安全码已同步' : '登录态已同步，请填写安全码');
    resetData();
    enterApp();
  }

  function openAgreementSheet(title, body) {
    openSheet('<h3>' + esc(title) + '</h3><p>' + body + '</p>');
  }

  function openLogoutSheet() {
    openSheet('<h3>退出登录</h3><p>退出后将清除本机保存的登录令牌，下次需要重新用短信验证码登录。</p>' +
      '<button class="btn danger" id="sheet-logout-ok"><svg class="ic"><use href="#i-out"/></svg>确认退出</button>');
    $('sheet-logout-ok').addEventListener('click', function () {
      try { N.logout(); } catch (e) {}
      S.loggedIn = false; S.nickName = ''; S.aid = ''; S.avatar = ''; S.bio = '';
      clearCache();
      closeSheet();
      showLogin();
      toast('已退出登录');
    });
  }

  function openParkSheet() {
    var d = S.park || {};
    var list = d.picList || [];
    var h = '<h3>停车场照片</h3>';
    if (list.length) {
      h += '<p>车辆最近上传了 ' + list.length + ' 张停车照片：</p>';
      for (var i = 0; i < list.length; i++) {
        var u = typeof list[i] === 'string' ? list[i] : (list[i].picUrl || list[i].url || '');
        if (u) h += '<img src="' + esc(u) + '" style="width:100%;border-radius:16px;margin-top:10px;display:block">';
      }
    } else {
      h += '<p>当前没有可用的停车照片，可能是停车拍照功能未开启，或车辆尚未上传照片。</p>';
    }
    openSheet(h);
  }

  /* ---------------- 在线更新 ---------------- */
  var UP = { info: null, hasUpdate: false, busy: false, done: false, autoShown: '', timer: null };

  function fmtMB(n) { return (Number(n || 0) / 1048576).toFixed(2) + ' MB'; }
  function setUpStat(text, isErr) {
    var el = $('up-stat');
    if (!el) { if (isErr) toast(text); return; }
    el.textContent = text;
    el.classList.toggle('err', !!isErr);
  }
  function setProg(pct, text) {
    var f = $('up-fill');
    if (f) f.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (text) setUpStat(text, false);
  }

  function openUpdateSheet() {
    var i = UP.info;
    if (!i) { checkUpdate(true); return; }
    var h = '<div class="up-head"><div class="up-ico"><svg class="ic"><use href="#i-download"/></svg></div>' +
      '<div><h3>发现新版本 v' + esc(i.versionName) + '</h3>' +
      '<p class="up-sub">当前 v' + esc(S.version) + (i.size ? ' · 新包 ' + fmtMB(i.size) : '') + '</p></div></div>';
    if (i.notes) h += '<div class="up-notes">' + esc(i.notes) + '</div>';
    h += '<div class="up-prog' + (UP.done ? '' : ' hidden') + '" id="up-prog"><div class="up-bar"><i id="up-fill"></i></div><div class="up-stat" id="up-stat"></div></div>' +
      '<button class="btn primary" id="up-go"><svg class="ic"><use href="#i-download"/></svg>' + (UP.done ? '立即安装' : '立即更新') + '</button>' +
      '<a class="up-later" id="up-later">稍后再说</a>';
    openSheet(h);
    if (UP.done) setProg(100, '安装包已下载完成');
    $('up-go').addEventListener('click', function () {
      if (UP.busy) return;
      if (UP.done) { installNow(); return; }
      startDownload();
    });
    $('up-later').addEventListener('click', closeSheet);
  }

  async function startDownload() {
    var i = UP.info;
    if (!i || !i.url) { toast('缺少下载地址'); return; }
    UP.busy = true; UP.done = false;
    var btn = $('up-go');
    if (btn) { btn.disabled = true; btn.innerHTML = '下载中 0%'; }
    var p = $('up-prog'); if (p) p.classList.remove('hidden');
    setProg(0, '正在连接下载服务器…');
    var r = await call('downloadUpdate', i.url);
    UP.busy = false;
    if (r && r.ok) {
      UP.done = true;
      setProg(100, '下载完成，正在唤起安装…');
      if (btn) { btn.disabled = false; btn.innerHTML = '<svg class="ic"><use href="#i-download"/></svg>重新安装'; }
      installNow();
    } else {
      if (btn) { btn.disabled = false; btn.innerHTML = '<svg class="ic"><use href="#i-download"/></svg>立即更新'; }
      setUpStat((r && r.msg) ? ('下载失败：' + r.msg) : '下载失败，请重试', true);
    }
  }

  async function installNow() {
    setUpStat('正在唤起系统安装器…', false);
    var r = await call('installUpdate');
    if (r && r.ok) {
      setUpStat('已打开系统安装界面，请按提示点「更新」或「安装」完成', false);
    } else if (r && r.needPermission) {
      setUpStat('请在系统页面打开「允许安装未知应用」，返回后自动继续安装', false);
    } else {
      setUpStat('安装失败：' + ((r && r.msg) || '无法唤起系统安装器'), true);
      var btn = $('up-go');
      if (btn) btn.disabled = false;
    }
  }

  window.__update = function (ev) {
    if (!ev) return;
    if (ev.type === 'progress') {
      var pct = Number(ev.pct) || 0;
      var txt = '正在下载 ' + pct.toFixed(0) + '%';
      if (ev.total > 0) txt += ' · ' + fmtMB(ev.got) + ' / ' + fmtMB(ev.total);
      setProg(pct, txt);
      var btn = $('up-go');
      if (btn && UP.busy) btn.innerHTML = '下载中 ' + pct.toFixed(0) + '%';
    } else if (ev.type === 'perm') {
      if (ev.ok) setUpStat('已打开系统安装界面，请按提示点「更新」或「安装」完成', false);
      else setUpStat('安装失败：无法唤起系统安装器', true);
    }
  };

  async function checkUpdate(manual) {
    if (!N || !N.checkUpdate) return;
    var r = null;
    try { r = await call('checkUpdate'); } catch (e) { r = null; }
    if (!r || !r.ok) {
      if (manual) toast('检查更新失败：' + ((r && r.msg) || '请检查网络'));
      return;
    }
    if (!r.hasUpdate) {
      UP.info = null; UP.hasUpdate = false; UP.done = false;
      var bn0 = $('up-banner'); if (bn0) bn0.classList.add('hidden');
      if (manual) toast('当前已是最新版本 v' + S.version);
      return;
    }
    if (!UP.info || UP.info.versionName !== r.versionName) UP.done = false;
    UP.info = r; UP.hasUpdate = true;
    var bn = $('up-banner');
    if (bn) {
      $('up-banner-t').textContent = '发现新版本 v' + r.versionName;
      bn.classList.remove('hidden');
    }
    if (manual) { openUpdateSheet(); return; }
    if (UP.autoShown !== r.versionName && !S.sheetOpen) {
      UP.autoShown = r.versionName;
      openUpdateSheet();
    }
  }

  function startUpdateLoop() {
    if (UP.timer) return;
    setTimeout(function () { checkUpdate(false); }, 1800);
    UP.timer = setInterval(function () { checkUpdate(false); }, 60000);
  }

  /* ---------------- 车辆展台：仅 2D 静态图（2.5D / 3D 已移除） ---------------- */
  function setCarMode() {
    S.carMode = '2d'; S.mode3d = false; S.modePano = false;
    var img = $('car-static'), stageEl = $('car-stage');
    if (img) img.classList.remove('hidden');
    if (stageEl) stageEl.classList.remove('stage-dark');
  }

  /* ---------------- 车辆位置地图 ---------------- */
  var MAP = { z: 18, minZ: 16, maxZ: 19, center: null, car: null, drag: null, pts: {}, pinch: 0, pinchZ: 18 };

  function mapViewSize() {
    var v = $('map-view');
    return { w: (v && v.clientWidth) || window.innerWidth, h: (v && v.clientHeight) || window.innerHeight };
  }
  function mapProject(lat, lng, z) {
    var size = 256 * Math.pow(2, z);
    var x = (lng + 180) / 360 * size;
    var s = Math.sin(lat * Math.PI / 180);
    s = Math.max(-0.999999, Math.min(0.999999, s));
    var y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size;
    return { x: x, y: y };
  }
  function mapUnproject(x, y, z) {
    var size = 256 * Math.pow(2, z);
    var lng = x / size * 360 - 180;
    var n = Math.PI * (1 - 2 * y / size);
    var lat = Math.atan(Math.sinh(n)) * 180 / Math.PI;
    return { lat: Math.max(-85, Math.min(85, lat)), lng: lng };
  }
  function mapClearTransform() {
    var t = $('map-tiles'), o = $('map-overlay');
    if (t) t.style.transform = '';
    if (o) o.style.transform = '';
  }
  function mapUpdateLabels() {
    var t = $('map-title'), s = $('map-sub');
    if (t) t.textContent = S.locTitle || '车辆位置';
    if (s) s.textContent = S.locFull || S.locAddr || '—';
  }
  function mapRender() {
    var tiles = $('map-tiles'), carEl = $('map-car');
    if (!tiles || !MAP.center) return;
    var sz = mapViewSize(), w = sz.w, h = sz.h, z = MAP.z, n = Math.pow(2, z);
    var c = mapProject(MAP.center.lat, MAP.center.lng, z);
    var left = c.x - w / 2, top = c.y - h / 2;
    var x0 = Math.floor(left / 256) - 1, x1 = Math.floor((left + w - 1) / 256) + 1;
    var y0 = Math.floor(top / 256) - 1, y1 = Math.floor((top + h - 1) / 256) + 1;
    var html = '';
    for (var ty = y0; ty <= y1; ty++) {
      if (ty < 0 || ty >= n) continue;
      for (var tx = x0; tx <= x1; tx++) {
        var wx = ((tx % n) + n) % n;
        var px = tx * 256 - left, py = ty * 256 - top;
        var srv = 1 + ((Math.abs(wx) + Math.abs(ty)) % 4);
        html += '<img src="https://webrd0' + srv + '.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=' + wx + '&y=' + ty + '&z=' + z + '" style="left:' + px.toFixed(1) + 'px;top:' + py.toFixed(1) + 'px" draggable="false" referrerpolicy="no-referrer" alt="">';
      }
    }
    tiles.innerHTML = html;
    if (carEl && MAP.car) {
      var cw = mapProject(MAP.car.lat, MAP.car.lng, z);
      var mx = cw.x - left, my = cw.y - top;
      carEl.style.display = (mx < -120 || mx > w + 120 || my < -120 || my > h + 120) ? 'none' : '';
      carEl.style.transform = 'translate3d(' + mx.toFixed(1) + 'px,' + my.toFixed(1) + 'px,0)';
    }
  }
  function openMapPage() {
    if (!S.loc || S.loc.latitude == null) { toast('尚未获取到车辆位置'); return; }
    var gcj = wgs2gcj(S.loc.latitude, S.loc.longitude);
    MAP.car = { lat: gcj.lat, lng: gcj.lng };
    MAP.center = { lat: gcj.lat + 0.00016, lng: gcj.lng };
    MAP.z = 18; MAP.drag = null; MAP.pts = {}; MAP.pinch = 0;
    S.mapOpen = true;
    mapUpdateLabels();
    if (!S.locAddr) {
      $('map-title').textContent = '车辆位置';
      $('map-sub').textContent = gcj.lat.toFixed(6) + ', ' + gcj.lng.toFixed(6);
    }
    $('map-page').classList.remove('hidden');
    mapClearTransform();
    mapRender();
  }
  function closeMapPage() {
    if (!S.mapOpen) return;
    S.mapOpen = false; MAP.drag = null; MAP.pts = {};
    $('map-page').classList.add('hidden');
  }
  function mapLocate(toastTip) {
    if (!MAP.car) return;
    MAP.center = { lat: MAP.car.lat + 0.00016, lng: MAP.car.lng };
    MAP.z = 18;
    mapClearTransform();
    mapRender();
    if (toastTip) toast('已定位到车辆位置');
  }
  function mapOpenExternal() {
    if (!MAP.car) return;
    openDestination(MAP.car.lat.toFixed(6), MAP.car.lng.toFixed(6), '车辆位置');
  }
  async function mapHorn() {
    if (ctrlBusy) { toast('上一条指令执行中，请稍候…'); return; }
    if (!S.pin) { toast('请先设置服务安全密码'); openPinSheet(); return; }
    var btn = $('map-horn'); if (!btn) return;
    ctrlBusy = true; btn.classList.add('busy');
    toast('闪灯鸣笛 · 指令已下发…');
    var res = await callControl('OPEN', 'FIND_VEHICLE', '{}', '闪灯鸣笛');
    ctrlBusy = false; btn.classList.remove('busy');
    if (res && res.expired) return handleExpired();
    if (res && res.ok) {
      recordCtrlUsage('FIND_VEHICLE');
      S.ctrlRecent['FIND_VEHICLE'] = { op: 'OPEN', t: Date.now() };
      if (res.state === 'SUCCEED') toast('✓ 闪灯鸣笛 执行成功');
      else toast('✓ 闪灯鸣笛：' + (res.msg || '指令已下发'));
      setTimeout(refreshSnapshot, 600);
    } else {
      toast('✗ 闪灯鸣笛 失败：' + ((res && res.msg) || '请稍后重试'));
    }
  }
  function mapPtsDist(pts) {
    var ks = Object.keys(pts);
    if (ks.length < 2) return 0;
    var a = pts[ks[0]], b = pts[ks[1]];
    return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
  }
  function mapCommitDrag(dx, dy) {
    if (!MAP.center) return;
    var z = MAP.z;
    var cw = mapProject(MAP.center.lat, MAP.center.lng, z);
    var p = mapUnproject(cw.x - dx, cw.y - dy, z);
    MAP.center = { lat: p.lat, lng: p.lng };
    mapClearTransform();
    mapRender();
  }
  function mapBindGestures() {
    var v = $('map-view'); if (!v) return;
    v.addEventListener('pointerdown', function (e) {
      if (!S.mapOpen) return;
      try { v.setPointerCapture(e.pointerId); } catch (_) {}
      MAP.pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(MAP.pts);
      if (ids.length === 1) {
        MAP.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, dx: 0, dy: 0 };
        v.classList.add('dragging');
      } else if (ids.length >= 2) {
        MAP.drag = null; v.classList.remove('dragging');
        MAP.pinch = mapPtsDist(MAP.pts); MAP.pinchZ = MAP.z;
        mapClearTransform();
      }
    });
    v.addEventListener('pointermove', function (e) {
      var p = MAP.pts[e.pointerId]; if (!p) return;
      p.x = e.clientX; p.y = e.clientY;
      var ids = Object.keys(MAP.pts);
      if (ids.length >= 2) {
        var d = mapPtsDist(MAP.pts);
        if (MAP.pinch && d > 0) {
          var ratio = d / MAP.pinch;
          var nz = MAP.pinchZ + (ratio > 1.25 ? 1 : (ratio < 0.8 ? -1 : 0));
          if (nz !== MAP.z) {
            MAP.z = Math.max(MAP.minZ, Math.min(MAP.maxZ, nz));
            MAP.pinch = 0; MAP.pinchZ = MAP.z;
            mapClearTransform();
            mapRender();
          }
        }
        return;
      }
      if (MAP.drag && MAP.drag.id === e.pointerId) {
        MAP.drag.dx = e.clientX - MAP.drag.sx;
        MAP.drag.dy = e.clientY - MAP.drag.sy;
        var tr = 'translate3d(' + MAP.drag.dx + 'px,' + MAP.drag.dy + 'px,0)';
        var t = $('map-tiles'), o = $('map-overlay');
        if (t) t.style.transform = tr;
        if (o) o.style.transform = tr;
      }
    });
    function mapPointerEnd(e) {
      delete MAP.pts[e.pointerId];
      if (MAP.drag && MAP.drag.id === e.pointerId) {
        var dx = MAP.drag.dx, dy = MAP.drag.dy;
        MAP.drag = null; v.classList.remove('dragging');
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) mapCommitDrag(dx, dy);
        else { mapClearTransform(); mapRender(); }
      } else if (!Object.keys(MAP.pts).length) {
        MAP.pinch = 0; mapClearTransform();
      }
    }
    v.addEventListener('pointerup', mapPointerEnd);
    v.addEventListener('pointercancel', mapPointerEnd);
    v.addEventListener('wheel', function (e) {
      if (!S.mapOpen) return;
      e.preventDefault();
      var dz = e.deltaY < 0 ? 1 : -1;
      MAP.z = Math.max(MAP.minZ, Math.min(MAP.maxZ, MAP.z + dz));
      mapClearTransform();
      mapRender();
    }, { passive: false });
    window.addEventListener('resize', function () { if (S.mapOpen) mapRender(); });
  }

  /* ---------------- 下拉强制刷新 ---------------- */
  var PTR = { id: null, startY: 0, startX: 0, dist: 0, pulling: false, busy: false, threshold: 62, max: 112, pg: null };
  function ptrSet(d, loading) {
    var ptr = $('ptr'), pg = PTR.pg || document.querySelector('.page.active');
    if (!ptr) return;
    if (pg && !loading) { pg.style.transition = ''; pg.style.transform = d > 0 ? 'translateY(' + d.toFixed(1) + 'px)' : ''; }
    if (d > 2 || loading) ptr.classList.add('show'); else ptr.classList.remove('show');
    if (loading) {
      ptr.classList.add('loading'); ptr.classList.remove('ready');
      $('ptr-txt').textContent = '正在刷新…';
      return;
    }
    var ready = d >= PTR.threshold;
    ptr.classList.toggle('ready', ready);
    ptr.classList.remove('loading');
    ptr.style.transform = 'translateY(' + (Math.min(1, d / PTR.threshold) * 4).toFixed(1) + 'px)';
    $('ptr-txt').textContent = ready ? '松开立即刷新' : '下拉刷新';
  }
  function ptrReset(anim) {
    var ptr = $('ptr'), pg = PTR.pg;
    PTR.id = null; PTR.pulling = false; PTR.dist = 0; PTR.pg = null;
    if (pg) {
      pg.classList.remove('ptr-drag');
      pg.style.transition = anim ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : '';
      pg.style.transform = '';
      if (anim) setTimeout(function () { if (pg && !pg.classList.contains('ptr-drag')) { pg.style.transition = ''; pg.style.transform = ''; } }, 260);
    }
    if (ptr) {
      ptr.classList.remove('show', 'ready', 'loading');
      ptr.style.transform = '';
    }
  }
  async function doPullRefresh() {
    PTR.busy = true;
    var ptr = $('ptr'), pg = PTR.pg || document.querySelector('.page.active');
    if (pg) {
      pg.style.transition = 'transform .18s ease';
      pg.style.transform = 'translateY(54px)';
    }
    if (ptr) {
      ptr.classList.add('show', 'loading'); ptr.classList.remove('ready');
      ptr.style.transform = 'translateY(4px)';
    }
    if ($('ptr-txt')) $('ptr-txt').textContent = '正在刷新…';
    var t0 = Date.now();
    while (S.loading && Date.now() - t0 < 5000) {
      await new Promise(function (r) { setTimeout(r, 120); });
    }
    try { await refreshAll(true); } catch (e) {}
    var wait = Math.max(0, 420 - (Date.now() - t0));
    setTimeout(function () {
      PTR.busy = false;
      ptrReset(true);
    }, wait);
  }
  function bindPullRefresh() {
    var pages = $('pages'); if (!pages) return;
    pages.addEventListener('touchstart', function (e) {
      if (PTR.busy || S.loading || PTR.id != null || e.touches.length !== 1) return;
      var t = e.target;
      if (t && t.closest && t.closest('canvas,.stage,.paint-dots,.paint-bar,#ptr')) return;
      if (pages.scrollTop > 0) return;
      var p = e.touches[0];
      PTR.id = p.identifier;
      PTR.startY = p.clientY; PTR.startX = p.clientX;
      PTR.dist = 0; PTR.pulling = false; PTR.pg = document.querySelector('.page.active');
    }, { passive: true });
    pages.addEventListener('touchmove', function (e) {
      if (PTR.id == null || PTR.busy || e.touches.length !== 1) return;
      var p = null;
      for (var i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === PTR.id) { p = e.touches[i]; break; }
      }
      if (!p) return;
      var dy = p.clientY - PTR.startY, dx = p.clientX - PTR.startX;
      if (pages.scrollTop > 0) { if (PTR.pulling) ptrReset(false); return; }
      if (dy <= 0) {
        if (PTR.pulling) { try { e.preventDefault(); } catch (_) {} PTR.dist = 0; ptrSet(0, false); }
        return;
      }
      if (!PTR.pulling) {
        if (dy > 8 && dy > Math.abs(dx) * 1.15) {
          PTR.pulling = true;
          if (PTR.pg) PTR.pg.classList.add('ptr-drag');
        } else return;
      }
      try { e.preventDefault(); } catch (_) {}
      var d = Math.min(PTR.max, dy * 0.46);
      PTR.dist = d;
      ptrSet(d, false);
    }, { passive: false });
    function ptrEnd() {
      if (PTR.id == null) return;
      var d = PTR.dist, pulling = PTR.pulling;
      PTR.id = null; PTR.pulling = false;
      if (pulling && d >= PTR.threshold) {
        PTR.dist = 0;
        doPullRefresh();
      } else {
        ptrReset(true);
      }
    }
    pages.addEventListener('touchend', ptrEnd);
    pages.addEventListener('touchcancel', ptrEnd);
  }

  /* ---------------- 事件绑定 ---------------- */
  function bindEvents() {
    // Dock
    var bs = document.querySelectorAll('#dock button');
    for (var i = 0; i < bs.length; i++) {
      (function (b) {
        b.addEventListener('click', function () { switchTab(b.dataset.tab); });
      })(bs[i]);
    }

    // 委托：控车按钮 / data-goto / 车型配置
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var ab = t.closest('#btn-allctrl');
      if (ab) { openAllCtrl(); return; }
      var cp = t.closest('[data-cap]');
      if (cp) { openCapSheet(); return; }
      var cb = t.closest('.qbtn,.chip-btn');
      if (cb && cb.dataset && cb.dataset.op) { runControl(cb); return; }
      var g = t.closest('[data-goto]');
      if (g) { switchTab(g.dataset.goto); }
    });

    // 驾驶数据二级页（事件委托）
    $('drv-body').addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var tab = t.closest('.drv-tab');
      if (tab) { onPeriodTap(tab.dataset.period); return; }
      var trip = t.closest('[data-trip]');
      if (trip) { openTripSheet(Number(trip.dataset.trip)); return; }
      if (t.closest('#drv-more')) { loadTrips(S.drv.page + 1, false); return; }
      if (t.closest('#drv-retry')) {
        if (S.drv.listError) loadTrips(Math.max(1, S.drv.page), !S.drv.list.length);
        return;
      }
    });
    $('drv-back').addEventListener('click', function () { closeDrivePage(); });
    var drvBodyEl = $('drv-body');
    if (drvBodyEl) drvBodyEl.addEventListener('scroll', function () {
      if (!S.drv.open || S.drv.listLoading || !S.drv.hasMore) return;
      if (drvBodyEl.scrollTop + drvBodyEl.clientHeight >= drvBodyEl.scrollHeight - 140) loadTrips(S.drv.page + 1, false);
    });
    $('drv-refresh').addEventListener('click', function () {
      toast('正在刷新驾驶数据…');
      S.drv.hist = null; S.drv.week = null; S.drv.month = null; S.drv.year = null;
      S.drv.list = []; S.drv.page = 0; S.drv.hasMore = true;
      loadDrive(true);
      loadPeriodData(S.drv.period, true).then(function () { if (S.drv.open) renderDrivePage(); });
      loadTrips(1, true);
      $('drv-refresh').classList.add('spin');
      setTimeout(function () { $('drv-refresh').classList.remove('spin'); }, 900);
    });

    $('btn-sos').addEventListener('click', openSosPage);
    $('sos-back').addEventListener('click', closeSosPage);
    $('sos-cats').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-cat]') : null;
      if (!b) return;
      S.sosCat = b.getAttribute('data-cat');
      S.sosSub = 'all';
      S.sosQuery = ''; SOS_SEARCH_SEL = '';
      var si = $('sos-search-input'), sc = $('sos-search-clear');
      if (si) si.value = '';
      if (sc) sc.classList.add('hidden');
      renderSosPage();
      var body = $('sos-body'); if (body) body.scrollTop = 0;
    });
    $('sos-subcats').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-sub]') : null;
      if (!b) return;
      S.sosSub = b.getAttribute('data-sub');
      renderSosPage();
      var body = $('sos-body'); if (body) body.scrollTop = 0;
    });
    var sosSearchTimer = null;
    var sosSetQuery = function (v) {
      S.sosQuery = v;
      var sc = $('sos-search-clear');
      if (sc) sc.classList.toggle('hidden', !v);
      renderSosPage();
      var body = $('sos-body'); if (body) body.scrollTop = 0;
    };
    var si0 = $('sos-search-input');
    if (si0) si0.addEventListener('input', function () {
      var v = si0.value || '';
      if (sosSearchTimer) clearTimeout(sosSearchTimer);
      sosSearchTimer = setTimeout(function () { SOS_SEARCH_SEL = ''; sosSetQuery(v.trim()); }, 160);
    });
    var sc0 = $('sos-search-clear');
    if (sc0) sc0.addEventListener('click', function () {
      if (si0) { si0.value = ''; si0.focus(); }
      SOS_SEARCH_SEL = '';
      sosSetQuery('');
    });
    $('sos-list').addEventListener('click', function (e) {
      var tel = e.target.closest ? e.target.closest('[data-tel]') : null;
      if (tel) { sosDial(tel.getAttribute('data-tel'), tel.getAttribute('data-label') || ''); return; }
      var searching = !!(S.sosQuery || '').trim();
      var addr = e.target.closest ? e.target.closest('[data-addr]') : null;
      if (addr) {
        var card = addr.closest ? addr.closest('[data-pick]') : null;
        if (card) { if (searching) sosSelectSearch(card.getAttribute('data-pick')); else sosSelect(card.getAttribute('data-pick')); }
        sosOpenAddress(addr);
        return;
      }
      var pick = e.target.closest ? e.target.closest('[data-pick]') : null;
      if (pick) { if (searching) sosSelectSearch(pick.getAttribute('data-pick')); else sosSelect(pick.getAttribute('data-pick')); }
    });
    $('sos-act-call').addEventListener('click', function (e) {
      e.stopPropagation();
      var bar = $('sos-action');
      if (bar) sosDial(bar.getAttribute('data-tel'), bar.getAttribute('data-label') || '');
    });
    $('sos-act-nav').addEventListener('click', function (e) {
      e.stopPropagation();
      var bar = $('sos-action');
      if (bar) sosOpenAddress(bar);
    });
    $('btn-map').addEventListener('click', openMapPage);
    mapBindGestures();
    $('map-back').addEventListener('click', closeMapPage);
    $('map-horn').addEventListener('click', mapHorn);
    $('map-locate').addEventListener('click', function () { mapLocate(false); });
    $('map-carview').addEventListener('click', function () { mapLocate(true); });
    $('map-nav').addEventListener('click', mapOpenExternal);
    $('map-search').addEventListener('click', function () {
      toast('正在打开地图搜索…');
      setTimeout(mapOpenExternal, 260);
    });

    // 爱车页 / 服务页入口
    $('sv-drive-detail').addEventListener('click', openDrivePage);
    $('drive-entry').addEventListener('click', openDrivePage);
    $('tire-card').addEventListener('click', openTireSheet);
    $('onekey-main').addEventListener('click', oneKeyTapMain);
    $('onekey-sec').addEventListener('click', oneKeyTapSec);
    $('onekey-edit').addEventListener('click', openClimateSheet);
    $('onekey-climate').addEventListener('click', openClimateSheet);
    $('svc-charge-map').addEventListener('click', svcOpenNearby);
    $('svc-act-scan').addEventListener('click', svcScanCharge);
    $('svc-act-nearby').addEventListener('click', svcOpenNearby);
    $('svc-act-fav').addEventListener('click', svcOpenFavSheet);
    $('svc-act-history').addEventListener('click', svcOpenChargeHistory);
    $('svc-book').addEventListener('click', function () { openApptPage(); });
    $('svc-act-plan').addEventListener('click', openPlanPage);
    $('svc-act-records').addEventListener('click', function () { openRecordsPage('book'); });
    $('svc-act-rights').addEventListener('click', function () { openRightsPage('warranty'); });
    $('svc-act-road').addEventListener('click', openSosPage);
    $('svc-store-open').addEventListener('click', svcOpenStoreSheet);
    $('svc-store-photo').addEventListener('click', svcOpenStoreSheet);
    $('svc-store-call').addEventListener('click', svcCallStore);
    $('svc-store-tel').addEventListener('click', svcCallStore);
    $('svc-store-nav').addEventListener('click', svcNavStore);

    // 服务二级页
    $('svc-maint-note').addEventListener('click', openPlanPage);
    $('appt-back').addEventListener('click', closeApptPage);
    $('appt-name').addEventListener('input', function () {
      if (S.appt) S.appt.name = this.value;
      var w = $('appt-name-wrap'); if (w) w.classList.toggle('has-val', !!this.value);
    });
    $('appt-phone').addEventListener('input', function () {
      this.value = this.value.replace(/\D/g, '').slice(0, 11);
      if (S.appt) S.appt.phone = this.value;
    });
    $('appt-projs').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-proj]') : null; if (!b || !S.appt) return;
      var name = b.getAttribute('data-proj'), idx = S.appt.projects.indexOf(name);
      if (idx >= 0) S.appt.projects.splice(idx, 1); else S.appt.projects.push(name);
      renderApptProjects();
    });
    $('appt-pickup').addEventListener('click', function () {
      if (!S.appt) return;
      if (S.appt.pickup) {
        S.appt.pickup = false; S.appt.pickupInfo = null;
        renderApptPickup();
        return;
      }
      var pu = S.svcPickup || {};
      if (!pu.loaded || !pu.isMatchPolicy || Number(pu.remainCount || 0) <= 0) { toast('当前账号暂不满足免费取送车条件'); return; }
      if (!S.appt.dealer) { toast('请先选择经销商'); return; }
      svcOpenPickupSheet();
    });
    $('appt-dates').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-di]') : null; if (!b || b.disabled || !S.appt) return;
      var i = parseInt(b.getAttribute('data-di'), 10);
      if (isNaN(i) || !S.appt.dates[i] || S.appt.dates[i].full) return;
      S.appt.dateIdx = i; S.appt.time = ''; S.appt.slots = []; S.appt.slotDate = ''; S.appt.slotDealer = '';
      svcRenderApptAll();
      if (S.appt.dealer) loadApptSlots(S.appt.reqId);
    });
    $('appt-city-btn').addEventListener('click', svcShowProvinceSheet);
    $('appt-time-btn').addEventListener('click', svcOpenTimeSheet);
    $('appt-store-body').addEventListener('click', svcOpenDealerSheet);
    $('appt-collapse').addEventListener('click', function () {
      var st = $('appt-store'); if (!st) return;
      var collapsed = st.classList.toggle('collapsed');
      this.setAttribute('aria-label', collapsed ? '展开门店信息' : '收起门店信息');
    });
    $('appt-submit').addEventListener('click', svcSubmitAppt);

    $('rights-back').addEventListener('click', closeRightsPage);
    $('rights-tabs').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-rt]') : null; if (!b) return;
      S.rightsTab = b.getAttribute('data-rt') || 'warranty';
      renderRightsPage();
      var body = $('rights-body'); if (body) body.scrollTop = 0;
      if (S.rightsTab === 'free') loadMaintenancePlan(false).then(function () { if (S.rightsOpen) renderRightsPage(); });
      if (S.rightsTab === 'pickup') loadPickupPolicy(false).then(function () { if (S.rightsOpen) renderRightsPage(); });
    });

    $('records-back').addEventListener('click', closeRecordsPage);
    $('records-tabs').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-rtab]') : null; if (!b) return;
      S.recordsTab = b.getAttribute('data-rtab') || 'book';
      renderRecordsPage();
      var body = $('records-body'); if (body) body.scrollTop = 0;
      loadRecordsTab(S.recordsTab, false);
    });
    $('records-body').addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var retry = t.closest('#rec-retry');
      if (retry) { loadRecordsTab(S.recordsTab, true); return; }
      var ev = t.closest('[data-eval-url]');
      if (ev) { hqOpenUrl(ev.getAttribute('data-eval-url')); return; }
      var ca = t.closest('[data-cancel-appt]');
      if (ca) { svcConfirmCancelAppt(ca.getAttribute('data-cancel-appt')); return; }
      var cp = t.closest('[data-cancel-pickup]');
      if (cp) { svcConfirmCancelPickup(cp.getAttribute('data-cancel-pickup')); return; }
    });

    $('plan-back').addEventListener('click', closePlanPage);
    $('plan-body').addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#plan-book')) { openApptPage({ project: '保养' }); return; }
      if (t.closest('#plan-call')) { svcCallStore(); return; }
      if (t.closest('#plan-retry')) { loadMaintenancePlan(true); return; }
    });

    // 我的页
    var upb = $('up-banner');
    if (upb) upb.addEventListener('click', openUpdateSheet);
    $('me-avatar').addEventListener('click', function (e) { e.stopPropagation(); openProfilePage(); });
    $('me-profile-card').addEventListener('click', openProfilePage);
    $('me-archive').addEventListener('click', openArchivePage);
    $('archive-back').addEventListener('click', closeArchivePage);
    $('me-sync').addEventListener('click', openSyncSheet);
    $('me-update').addEventListener('click', function () {
      toast('正在检查更新…');
      checkUpdate(true);
    });
    applyAboutVisibility();
    var _brandTap = { n: 0, t: 0 };
    var _brandArea = document.querySelector('.app .top-l');
    if (_brandArea) _brandArea.addEventListener('click', function () {
      var _now = Date.now();
      if (_now - _brandTap.t > 1200) _brandTap.n = 0;
      _brandTap.n++; _brandTap.t = _now;
      if (_brandTap.n >= 3) {
        _brandTap.n = 0;
        try { localStorage.setItem('hqlink_about_unlocked', '1'); } catch (e) {}
        applyAboutVisibility();
        toast('已显示「关于红旗LINK」');
      }
    });
    $('me-about').addEventListener('click', openAboutSheet);
    $('btn-logout').addEventListener('click', openLogoutSheet);

    // 个人资料页
    $('prof-back').addEventListener('click', closeProfilePage);
    $('prof-avatar-btn').addEventListener('click', pickAvatar);
    $('prof-avatar-edit').addEventListener('click', pickAvatar);
    $('prof-save').addEventListener('click', saveProfile);
    $('prof-phone').addEventListener('click', openPhoneSheet);
    $('prof-pw').addEventListener('click', openPwSheet);
    if ($('me-pw-reset')) $('me-pw-reset').addEventListener('click', openPinResetSheet);
    if ($('prof-pw-reset')) $('prof-pw-reset').addEventListener('click', openPinResetSheet);
    if ($('car-park')) $('car-park').addEventListener('click', openMyParkSheet);
    if ($('park-float')) $('park-float').addEventListener('click', openMyParkSheet);
    if ($('pkl-close')) $('pkl-close').addEventListener('click', closeParkLightbox);
    if ($('pkl-prev')) $('pkl-prev').addEventListener('click', function () { stepParkLightbox(-1); });
    if ($('pkl-next')) $('pkl-next').addEventListener('click', function () { stepParkLightbox(1); });
    if ($('park-lightbox')) {
      $('park-lightbox').addEventListener('click', function (e) { if (e.target === $('park-lightbox')) closeParkLightbox(); });
      var pklStage = document.querySelector('.pkl-stage');
      var pklX0 = 0, pklY0 = 0;
      if (pklStage) {
        pklStage.addEventListener('touchstart', function (e) { if (e.touches && e.touches.length) { pklX0 = e.touches[0].clientX; pklY0 = e.touches[0].clientY; } }, { passive: true });
        pklStage.addEventListener('touchend', function (e) {
          if (!e.changedTouches || !e.changedTouches.length) return;
          var dx = e.changedTouches[0].clientX - pklX0, dy = e.changedTouches[0].clientY - pklY0;
          if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.4) stepParkLightbox(dx < 0 ? 1 : -1);
        }, { passive: true });
      }
      document.addEventListener('keydown', function (e) {
        if (S.parkLightbox < 0) return;
        if (e.key === 'Escape') closeParkLightbox();
        else if (e.key === 'ArrowLeft') stepParkLightbox(-1);
        else if (e.key === 'ArrowRight') stepParkLightbox(1);
      });
    }
    $('sheet-mask').addEventListener('click', function (e) {
      if (e.target === $('sheet-mask')) closeSheet();
    });

    // 登录页
    $('btn-send').addEventListener('click', doSend);
    $('btn-login').addEventListener('click', doLogin);
    $('lnk-resend').addEventListener('click', doResend);
    $('lnk-import').addEventListener('click', openImportSheet);
    $('lnk-change').addEventListener('click', function () {
      lerr('');
      gotoStep(1);
    });
    $('in-phone').addEventListener('input', updateClearBtn);
    $('in-clear').addEventListener('click', function () {
      $('in-phone').value = '';
      updateClearBtn();
      $('in-phone').focus();
    });
    $('in-code').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doLogin();
    });

    // 协议勾选（点击链接不切换）
    $('agree-row').addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('a')) return;
      loginState.agree = !loginState.agree;
      $('agree-box').classList.toggle('on', loginState.agree);
    });
    $('lnk-terms').addEventListener('click', function (e) {
      e.stopPropagation();
      openAgreementSheet('用户协议', '本应用为个人开发的独立客户端，用于登录并操作您本人的红旗智联账号。请勿将本应用用于任何违法用途，因使用产生的后果由使用者自行承担。');
    });
    $('lnk-privacy').addEventListener('click', function (e) {
      e.stopPropagation();
      openAgreementSheet('隐私政策', '本应用仅在您的手机上本地保存登录令牌、手机号与服务安全密码，用于自动登录和控车验证；不会将您的任何个人信息上传至第三方服务器。');
    });
  }

  /* ---------------- 返回键 ---------------- */
  window.__onBack = function () {
    if (S.parkLightbox >= 0) { closeParkLightbox(); return true; }
    if (S.mapOpen) { closeMapPage(); return true; }
    if (S.sosOpen) { closeSosPage(); return true; }
    if (S.archiveOpen) { closeArchivePage(); return true; }
    if (S.profOpen) { closeProfilePage(); return true; }
    if (S.drv.open) { closeDrivePage(); return true; }
    if (S.sheetOpen) { closeSheet(); return true; }
    if (S.apptOpen) { closeApptPage(); return true; }
    if (S.planOpen) { closePlanPage(); return true; }
    if (S.recordsOpen) { closeRecordsPage(); return true; }
    if (S.rightsOpen) { closeRightsPage(); return true; }
    var cur = document.querySelector('.page.active');
    if (cur && cur.id !== 'p-car') { switchTab('car'); return true; }
    return false;
  };

  /* ---------------- 回到前台：立即检查新版本 + 刷新车况 ---------------- */
  window.__onResume = function () {
    checkUpdate(false);
    if (S.loggedIn) {
      setTimeout(function () { refreshCloudProfile(true); }, 200);
      setTimeout(function () { refreshAll(false, true); }, 500);
      setTimeout(function () { loadParking(true, true, true); }, 900);
    }
  };

  /* ---------------- 启动 ---------------- */
  async function init() {
    var b = {};
    try { b = JSON.parse(await call('boot')); } catch (e) {}
    S.loggedIn = !!b.loggedIn;
    S.phone = b.phone || '';
    S.nickName = b.nickName || '';
    S.aid = b.aid || '';
    S.hqAid = b.hqAid || '';
    S.vin = b.vin || '';
    S.pin = b.pin || '';
    S.version = b.version || '0.0.0.16';
    S.avatar = b.avatar || '';
    S.bio = b.bio || '';
    S.mirrorFolded = true;
    setCarMode();

    buildCtrl();
    bindEvents();
    bindPullRefresh();
    startUpdateLoop();
    updateCtrlState();

    // 实时同步：爱车页每 20 秒拉一次车况
    setInterval(function () {
      if (!S.loggedIn || S.sheetOpen || S.drv.open || S.profOpen || document.hidden) return;
      var cur = document.querySelector('.page.active');
      if (!cur || cur.id !== 'p-car') return;
      refreshAll(false, true);
    }, 20000);

    if (S.loggedIn) enterApp();
    else showLogin();
  }

  init();
})();