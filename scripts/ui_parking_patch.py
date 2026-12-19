"""停车拍照（上传/删除/悬浮/全屏查看）+ 多账号 VIN 自动解析隔离（v0.0.0.55）。

前端：
1. 移植 HQLINK_WEB 的停车拍照 UI：首页顶栏入口、悬浮卡片、九宫格面板、拍照/相册上传、
   二次确认删除、全屏翻页查看；图片经原生 parkPhoto* 桥保存在本机（hqapp://local/_parking/）。
2. 多账号 VIN 隔离：refreshAll 先取 vehicleInfo 拿当前账号 VIN，再查车况/定位；
   applyVehicle 检测 VIN 变化（N.setVin）并重置驾驶数据、停车照片、服务数据等；登录/同步码导入写入 VIN。
"""
import os
import shutil


def _rep(s, old, new, marker, name):
    if marker in s:
        print("parking/vin patch: " + name + " already applied")
        return s
    c = s.count(old)
    if c != 1:
        raise SystemExit("parking/vin patch failed: %s count=%d" % (name, c))
    print("parking/vin patch: " + name)
    return s.replace(old, new, 1)


PARK_JS = r'''  /* ---------------- 停车拍照：车辆拍摄并上传到云端的停车照片 ---------------- */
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

'''

PARK_CSS = r'''
/* ============================================================
   停车拍照（最多 9 张 · 本机持久化 · 悬浮展示）
   ============================================================ */
.top-r{display:flex;align-items:center;gap:8px;margin:0}
.car-park-btn{display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 11px;border-radius:17px;border:1px solid #ebecef;background:#fff;color:var(--red);font-family:inherit;font-size:12px;font-weight:800;letter-spacing:.2px;cursor:pointer;transition:transform .15s ease,opacity .15s ease}
.car-park-btn:active{transform:scale(.95);opacity:.82}
.cpb-ic{display:inline-flex;align-items:center;justify-content:center;flex:none}
.cpb-ic .ic{width:15px;height:15px;display:block}
.cpb-txt{display:inline-flex;align-items:center}
.cpb-txt b{font-size:12px;font-weight:800;color:var(--red);letter-spacing:.2px}
.park-float{position:fixed;right:16px;bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:19;display:flex;align-items:center;gap:9px;max-width:calc(100vw - 32px);padding:7px 13px 7px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.9);background:rgba(255,255,255,.88);box-shadow:0 18px 38px -16px rgba(20,40,80,.42),inset 0 1px 0 rgba(255,255,255,.95);font-family:inherit;color:var(--ink);cursor:pointer;animation:pfIn .34s cubic-bezier(.2,.8,.2,1) both;transition:transform .16s}
.park-float:active{transform:scale(.95)}
.park-float .chev{width:15px;height:15px;color:var(--ink3)}
@keyframes pfIn{from{opacity:0;transform:translateY(12px) scale(.94)}to{opacity:1;transform:none}}
.pf-thumbs{display:flex;align-items:center;flex:none}
.pf-thumb{width:38px;height:38px;border-radius:12px;object-fit:cover;border:2px solid rgba(255,255,255,.96);box-shadow:0 6px 12px -6px rgba(18,34,64,.45);flex:none;background:#dfe6f2}
.pf-thumb + .pf-thumb{margin-left:-11px}
.pf-meta{display:flex;flex-direction:column;align-items:flex-start;line-height:1.25;text-align:left;min-width:0}
.pf-meta b{font-size:12.5px;font-weight:800;letter-spacing:.2px;white-space:nowrap}
.pf-meta em{font-style:normal;font-size:10.5px;font-weight:600;color:var(--ink3);white-space:nowrap;margin-top:1px}
.pk-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.pk-head h3{margin-bottom:2px}
.sheet .pk-sub{font-size:12px;color:var(--ink2);font-weight:600;line-height:1.5}
.pk-sub b{color:var(--red);font-weight:800}
.pk-close{width:34px;height:34px;border-radius:50%;border:1px solid rgba(15,30,60,.06);background:rgba(255,255,255,.78);display:flex;align-items:center;justify-content:center;color:var(--ink2);flex:none;cursor:pointer}
.pk-close .ic{width:16px;height:16px}
.pk-close:active{transform:scale(.9)}
.pk-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}
.pk-cell{position:relative;aspect-ratio:1/1}
.pk-img-btn{display:block;width:100%;height:100%;border:0;padding:0;border-radius:18px;overflow:hidden;background:#e7edf7;cursor:pointer;box-shadow:0 8px 18px -12px rgba(20,40,80,.45),inset 0 0 0 1px rgba(255,255,255,.55)}
.pk-img-btn img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .25s}
.pk-img-btn:active img{transform:scale(1.04)}
.pk-del{position:absolute;top:-6px;right:-6px;min-width:26px;height:26px;padding:0;border-radius:13px;border:1.5px solid rgba(255,255,255,.95);background:rgba(18,26,40,.78);color:#fff;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 6px 12px -6px rgba(10,20,40,.55);cursor:pointer;transition:all .18s}
.pk-del .ic{width:12px;height:12px}
.pk-del.arm{padding:0 9px;background:linear-gradient(180deg,#f2554c,#cf1f2b);font-family:inherit;font-size:11px;font-weight:800;white-space:nowrap}
.pk-add{aspect-ratio:1/1;border-radius:18px;border:1.5px dashed rgba(216,35,47,.32);background:rgba(255,255,255,.52);color:var(--red);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-family:inherit;cursor:pointer;transition:transform .15s,background .15s}
.pk-add:active{transform:scale(.97);background:rgba(255,255,255,.78)}
.pk-add .ic{width:23px;height:23px}
.pk-add span{font-size:12.5px;font-weight:800}
.pk-add em{font-style:normal;font-size:10px;font-weight:600;color:var(--ink3)}
.pk-grid.empty .pk-add{grid-column:1/-1;aspect-ratio:auto;height:104px;flex-direction:row;gap:8px}
.pk-empty{grid-column:1/-1;text-align:center;padding:8px 0 2px;font-size:13px;font-weight:700;color:var(--ink2)}
.pk-empty em{display:block;margin-top:4px;font-style:normal;font-size:11.5px;font-weight:600;color:var(--ink3)}
.pk-prog{margin-top:12px;text-align:center;font-size:12px;font-weight:700;color:var(--red)}
.pk-actions{display:flex;gap:10px;margin-top:14px}
.pk-act{flex:1;height:46px;border-radius:16px;border:1px solid rgba(15,30,60,.08);background:rgba(255,255,255,.86);font-family:inherit;font-size:13px;font-weight:800;color:var(--ink);display:flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;box-shadow:0 10px 20px -16px rgba(24,42,78,.38),inset 0 1px 0 rgba(255,255,255,.95);transition:transform .15s}
.pk-act .ic{width:17px;height:17px}
.pk-act.primary{background:linear-gradient(180deg,#f2554c,#cf1f2b);border-color:rgba(255,255,255,.28);color:#fff;box-shadow:0 12px 22px -12px rgba(206,32,44,.62),inset 0 1px 0 rgba(255,255,255,.35)}
.pk-act:active{transform:scale(.97)}
.pk-act[disabled]{opacity:.5}
.sheet .pk-tip{margin-top:12px;font-size:11.5px;line-height:1.65;color:var(--ink3)}
.pk-lightbox{position:fixed;inset:0;z-index:95;background:rgba(8,12,22,.94);display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:calc(14px + env(safe-area-inset-top)) 14px calc(18px + env(safe-area-inset-bottom));opacity:0;transition:opacity .2s;-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px)}
.pk-lightbox.show{opacity:1}
.pkl-top{width:100%;display:flex;align-items:center;justify-content:space-between;color:rgba(255,255,255,.86);font-size:12.5px;font-weight:700;letter-spacing:.6px;flex:none}
.pkl-close{width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.12);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}
.pkl-close .ic{width:18px;height:18px}
.pkl-close:active{transform:scale(.92)}
.pkl-stage{position:relative;flex:1;width:100%;min-height:0;display:flex;align-items:center;justify-content:center;padding:10px 0}
.pkl-stage img{max-width:100%;max-height:100%;border-radius:18px;object-fit:contain;display:block;background:rgba(255,255,255,.04);box-shadow:0 26px 60px -20px rgba(0,0,0,.75)}
.pkl-nav{position:absolute;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(18,26,40,.48);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
.pkl-nav .ic{width:20px;height:20px}
.pkl-prev{left:4px}.pkl-next{right:4px}
.pkl-nav:active{transform:translateY(-50%) scale(.9)}
.pkl-foot{flex:none;color:rgba(255,255,255,.78);font-size:12px;font-weight:600;line-height:1.5;text-align:center;max-width:90%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-top:6px}
.pf-ico{width:36px;height:36px;border-radius:12px;background:linear-gradient(160deg,#fff1f1,#ffe2e2);color:var(--red);display:flex;align-items:center;justify-content:center;flex:none;border:1px solid rgba(216,35,47,.12)}
.pf-ico .ic{width:18px;height:18px}
.pk-img-btn.pk-ph{display:flex;align-items:center;justify-content:center;color:var(--ink3);font-size:11px;font-weight:600;text-align:center;padding:6px}
.pk-ph-load,.pk-ph-err{display:block;line-height:1.4}
.pk-ph-err{color:var(--red)}
.pk-diag-box{margin-top:10px;padding:9px 10px;border-radius:12px;background:#f5f6f8;border:1px solid #e9ebee}
.pk-diag{margin:0;font-size:10.5px;line-height:1.5;color:#5b6470;white-space:pre-wrap;word-break:break-all;max-height:130px;overflow:auto;font-family:ui-monospace,Menlo,monospace}
.pk-diag-copy{margin-top:6px;height:28px;padding:0 10px;border-radius:9px;border:1px solid #e3e5e8;background:#fff;color:#343a40;font-family:inherit;font-size:11px;font-weight:700}
.pk-exp{margin-top:10px;border-radius:12px;background:#fff8f2;border:1px solid #f5e3d3;padding:8px 10px}
.pk-exp summary{font-size:11.5px;font-weight:800;color:#a85a00;cursor:pointer;outline:none}
.pk-exp-row{display:flex;align-items:center;gap:6px;margin-top:8px;font-size:12px}
.pk-exp-row b{flex:1;font-weight:700;color:var(--ink)}
.pk-exp-row button{height:30px;padding:0 10px;border-radius:9px;border:1px solid #f0d6c0;background:#fff;color:#a85a00;font-family:inherit;font-size:11.5px;font-weight:700}
.pk-exp-row button:active{transform:scale(.96)}
.pk-exp-tip{margin:8px 0 0 !important;font-size:10.5px !important;line-height:1.55 !important;color:#9a7a5c !important}
'''

def apply_ui_parking(web, resources):
    idx = os.path.join(web, "index.html")
    with open(idx, encoding="utf-8") as f:
        html = f.read()

    html = _rep(html,
        '        <button class="sos-top" id="btn-sos" aria-label="急救呼叫"><svg class="ic"><use href="#i-phone"/></svg><span>急救呼叫</span></button>\n',
        '        <button class="sos-top" id="btn-sos" aria-label="急救呼叫"><svg class="ic"><use href="#i-phone"/></svg><span>急救呼叫</span></button>\n'
        '        <button class="car-park-btn" id="car-park" aria-label="停车拍照"><span class="cpb-ic"><svg class="ic"><use href="#i-camera"/></svg></span><span class="cpb-txt"><b>停车拍照</b></span></button>\n',
        'id="car-park"', "header park entry")
    html = _rep(html,
        '  <nav class="dock" id="dock">\n',
        '  <button id="park-float" class="park-float hidden" type="button" aria-label="查看停车照片">\n'
        '    <span class="pf-thumbs" id="pf-thumbs"></span>\n'
        '    <span class="pf-meta"><b>停车拍照</b><em id="pf-count">0/9 张</em></span>\n'
        '    <svg class="ic chev"><use href="#i-chev"/></svg>\n'
        '  </button>\n\n'
        '  <nav class="dock" id="dock">\n',
        'id="park-float"', "park float button")
    html = _rep(html,
        '<div id="sheet-mask" class="mask hidden">\n  <div class="glass sheet" id="sheet">\n    <div class="sheet-bar"></div>\n    <div id="sheet-body"></div>\n  </div>\n</div>\n',
        '<div id="sheet-mask" class="mask hidden">\n  <div class="glass sheet" id="sheet">\n    <div class="sheet-bar"></div>\n    <div id="sheet-body"></div>\n  </div>\n</div>\n\n'
        '<div id="park-lightbox" class="pk-lightbox hidden">\n'
        '  <div class="pkl-top">\n'
        '    <span id="pkl-idx">1 / 1</span>\n'
        '    <button class="pkl-close" id="pkl-close" type="button" aria-label="关闭"><svg class="ic"><use href="#i-x"/></svg></button>\n'
        '  </div>\n'
        '  <div class="pkl-stage">\n'
        '    <button class="pkl-nav pkl-prev" id="pkl-prev" type="button" aria-label="上一张"><svg class="ic"><use href="#i-back"/></svg></button>\n'
        '    <img id="pkl-img" alt="停车照片">\n'
        '    <button class="pkl-nav pkl-next" id="pkl-next" type="button" aria-label="下一张"><svg class="ic"><use href="#i-chev"/></svg></button>\n'
        '  </div>\n'
        '  <div class="pkl-foot" id="pkl-cap"></div>\n'
        '</div>\n',
        'id="park-lightbox"', "park lightbox + file inputs")
    with open(idx, "w", encoding="utf-8") as f:
        f.write(html)

    app = os.path.join(web, "app.js")
    with open(app, encoding="utf-8") as f:
        js = f.read()

    # ---- 状态字段 ----
    js = _rep(js,
        "    snap: null, loc: null, locAddr: '', locFull: '', locTitle: '', vehicle: null, plate: '', drive: null, park: null, tires: [],\n",
        "    snap: null, loc: null, locAddr: '', locFull: '', locTitle: '', vehicle: null, plate: '', drive: null, park: null, tires: [],\n"
        "    parkPhotos: [], parkLoaded: false, parkLoading: false, parkLightbox: -1, parkDiag: null, parkExpDiag: '',\n",
        "parkPhotos: []", "state fields")

    # ---- 移除旧版云端停车照片加载函数（由新版 loadParking 取代） ----
    if "function loadParking(silent, force" not in js:
        old_load = """  async function loadParking() {
    var r = await call('parking');
    if (r && r.expired) return handleExpired();
    var pt = $('sv-park-t');
    if (!r || !r.ok) { if (pt) pt.textContent = '查询失败'; return; }
    try {
      var d = JSON.parse(r.body).data || {};
      S.park = d;
      var n = (d.picList || []).length;
      if (pt) pt.textContent = n ? (n + ' 张照片') : '暂无照片';
    } catch (e) {}
  }

"""
        if js.count(old_load) != 1:
            raise SystemExit("parking/vin patch failed: old loadParking count=%d" % js.count(old_load))
        js = js.replace(old_load, "", 1)
        print("parking/vin patch: removed old loadParking")
    else:
        print("parking/vin patch: new loadParking already present")

    # ---- 停车 JS 函数（插在服务安全码块之前） ----
    js = _rep(js,
        "  /* ---------------- 服务安全码（官方短信验证码 + resetPinCode） ---------------- */\n",
        PARK_JS + "  /* ---------------- 服务安全码（官方短信验证码 + resetPinCode） ---------------- */\n",
        "function openMyParkSheet()", "parking functions")

    # ---- resetData 清理 ----
    js = _rep(js,
        "              list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' };\n    clearCache();\n  }\n",
        "              list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' };\n"
        "    S.parkPhotos = []; S.parkLoaded = false; S.parkLoading = false; S.parkLightbox = -1; S.parkDiag = null; S.parkExpDiag = '';\n"
        "    lockPhotoSeq = (lockPhotoSeq || 0) + 1;\n"
        "    try { window.HQ_CAP_TYPES = null; } catch (e) {}\n"
        "    try { OFF_CAR = { asked: false, img: '', keys: '', diag: '', diag2: '', applied: '' }; } catch (e) {}\n"
        "    try { if ($('park-float')) $('park-float').classList.add('hidden'); var _plb = $('park-lightbox'); if (_plb) _plb.classList.add('hidden'); } catch (e) {}\n"
        "    clearCache();\n  }\n",
        "S.parkPhotos = []; S.parkLoaded = false", "resetData parking/VIN caches")

    # ---- enterApp 加载停车照片 ----
    js = _rep(js,
        "    switchTab('car');\n    applyCachedData();\n    refreshAll();\n",
        "    switchTab('car');\n    loadParking(true);\n    applyCachedData();\n    refreshAll();\n",
        "loadParking(true);\n    applyCachedData();", "enterApp load parking")

    # ---- switchTab 顶栏按钮显隐 ----
    js = _rep(js,
        "    if ($('btn-map')) $('btn-map').classList.toggle('hidden', tab !== 'car');\n",
        "    if ($('btn-map')) $('btn-map').classList.toggle('hidden', tab !== 'car');\n"
        "    if ($('car-park')) $('car-park').classList.toggle('hidden', tab !== 'car');\n",
        "if ($('car-park')) $('car-park').classList.toggle('hidden', tab !== 'car');", "switchTab park toggle")

    # ---- refreshAll：先 vehicleInfo 解析 VIN，再查车况/位置，VIN 变化时重置 ----
    old_refresh = """  async function refreshAll(manual, silent) {
    if (S.loading) return;
    S.loading = true;
    var br = $('btn-refresh');
    if (!silent && br) br.classList.add('spin');
    var rs = await Promise.all([call('snapshot'), call('location'), call('vehicleInfo')]);
    S.loading = false;
    if (br) br.classList.remove('spin');
    if ((rs[0] && rs[0].expired) || (rs[1] && rs[1].expired) || (rs[2] && rs[2].expired)) {
      return handleExpired();
    }
    applyVehicle(rs[2]);
    applySnapshot(rs[0]);
    applyLocation(rs[1]);
    if (manual) toast('已刷新');
  }
"""
    new_refresh = """  async function refreshAll(manual, silent) {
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
"""
    js = _rep(js, old_refresh, new_refresh, "var vinChanged = applyVehicle(rv);", "refreshAll vehicleInfo first + vinChanged")

    # ---- applyVehicle：返回 vinChanged，真实 VIN 写回状态与原生 ----
    js = _rep(js,
        "  function applyVehicle(r) {\n    if (!r || !r.ok) return;\n    try {\n      var vo = (JSON.parse(r.body).data || {}).vehicleInfoVO || [];\n      if (!vo.length) return;\n",
        "  function applyVehicle(r) {\n    var vinChanged = false;\n    if (!r || !r.ok) return vinChanged;\n    try {\n      var vo = (JSON.parse(r.body).data || {}).vehicleInfoVO || [];\n      if (!vo.length) return vinChanged;\n",
        "var vinChanged = false;", "applyVehicle returns vinChanged")
    old_vin = """      if (vi.vin) {
        var arv2 = $('ar-vin'); if (arv2) arv2.textContent = vi.vin;
        if (!S.vin) { S.vin = vi.vin; setTimeout(function () { refreshAll(false, true); }, 80); }
      }
"""
    new_vin = """      if (vi.vin) {
        var realVin = String(vi.vin).trim().toUpperCase();
        if (realVin !== S.vin) {
          if (S.vin) vinChanged = true;
          S.vin = realVin;
          if (N && N.setVin) { try { N.setVin(realVin); } catch (e) {} }
        }
        var arv2 = $('ar-vin'); if (arv2) arv2.textContent = realVin;
      }
"""
    js = _rep(js, old_vin, new_vin, "if (realVin !== S.vin) {", "applyVehicle VIN change detection")
    js = _rep(js,
        "      updateCtrlState();\n    } catch (e) {}\n  }\n\n  /* ---------------- 控车 ---------------- */\n",
        "      updateCtrlState();\n    } catch (e) {}\n    return vinChanged;\n  }\n\n  /* ---------------- 控车 ---------------- */\n",
        "    return vinChanged;\n  }\n\n  /* ---------------- 控车 ---------------- */", "applyVehicle returns value")

    # ---- doLogin 写入该账号缓存 VIN ----
    js = _rep(js,
        "      S.loggedIn = true;\n      S.phone = res.phone || loginState.phone;\n      S.nickName = res.nickName || '';\n",
        "      S.loggedIn = true;\n      S.phone = res.phone || loginState.phone;\n      S.vin = res.vin || '';\n      S.nickName = res.nickName || '';\n",
        "S.vin = res.vin || '';", "doLogin VIN")

    # ---- 返回键关闭全屏查看 ----
    js = _rep(js,
        "  window.__onBack = function () {\n    if (S.mapOpen) { closeMapPage(); return true; }\n",
        "  window.__onBack = function () {\n    if (S.parkLightbox >= 0) { closeParkLightbox(); return true; }\n    if (S.mapOpen) { closeMapPage(); return true; }\n",
        "if (S.parkLightbox >= 0) { closeParkLightbox(); return true; }", "onBack park lightbox")

    # ---- 事件绑定 ----
    bind_block = """    if ($('car-park')) $('car-park').addEventListener('click', openMyParkSheet);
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
"""
    js = _rep(js,
        "    $('sheet-mask').addEventListener('click', function (e) {\n",
        bind_block + "    $('sheet-mask').addEventListener('click', function (e) {\n",
        "if ($('car-park')) $('car-park').addEventListener('click', openMyParkSheet);", "parking event bindings")

    # ---- 锁车时自动拉取车辆拍摄的锁车照片并推送到 App ----
    js = _rep(js,
        "      if (type === 'LOCK') {\n        if (op === 'LOCK') { S.locked = true; S.mirrorFolded = true; setOpt('door', false); setOpt('win', false); }\n        else { S.locked = false; S.mirrorFolded = false; }\n        setOpt('locked', S.locked);\n      }\n",
        "      if (type === 'LOCK') {\n        if (op === 'LOCK') { S.locked = true; S.mirrorFolded = true; setOpt('door', false); setOpt('win', false); }\n        else { S.locked = false; S.mirrorFolded = false; }\n        setOpt('locked', S.locked);\n        if (op === 'LOCK') { try { scheduleLockPhotoCheck(res.opId || ''); } catch (e) {} }\n      }\n",
        "scheduleLockPhotoCheck(res.opId", "runControl lock photo watch")
    js = _rep(js,
        "    var map = (body.result && body.result.mapData) || {};\n    S.snap = map;\n",
        "    var map = (body.result && body.result.mapData) || {};\n    var _hadSnap = !!S.snap;\n    var _wasLocked = !!S.locked;\n    S.snap = map;\n",
        "var _hadSnap = !!S.snap;", "applySnapshot lock pre-state")
    js = _rep(js,
        "    var lockSig = sigAny(map, ['V143', 'V173', 'V172', 'V174']);\n    if (lockSig != null) {\n      var snapLocked = !lockSig && !doorOpen;\n      S.locked = !!optOr('locked', snapLocked);\n    }\n",
        "    var lockSig = sigAny(map, ['V143', 'V173', 'V172', 'V174']);\n    if (lockSig != null) {\n      var snapLocked = !lockSig && !doorOpen;\n      S.locked = !!optOr('locked', snapLocked);\n    }\n    if (!fromCache && _hadSnap && !_wasLocked && S.locked) {\n      var _lo = S.opt && S.opt.locked;\n      var _lp = _lo && (Date.now() - _lo.t < 25000);\n      if (!_lp) { try { scheduleLockPhotoCheck(''); } catch (e) {} }\n    }\n",
        "if (!fromCache && _hadSnap && !_wasLocked && S.locked)", "applySnapshot auto-lock photo watch")
    js = _rep(js,
        "      setTimeout(function () { refreshCloudProfile(true); }, 200);\n      setTimeout(function () { refreshAll(false, true); }, 500);\n",
        "      setTimeout(function () { refreshCloudProfile(true); }, 200);\n      setTimeout(function () { refreshAll(false, true); }, 500);\n      setTimeout(function () { loadParking(true, true, true); }, 900);\n",
        "loadParking(true, true, true);", "onResume refresh parking")

    with open(app, "w", encoding="utf-8") as f:
        f.write(js)

    # ---- CSS ----
    master = os.path.join(resources, "ui-modern.css")
    with open(master, encoding="utf-8") as f:
        ms = f.read()
    if ".pf-ico{" not in ms:
        with open(master, "a", encoding="utf-8") as f:
            f.write(PARK_CSS)
    shutil.copyfile(master, os.path.join(web, "ui-modern.css"))
    print("parking/vin patch: done")
