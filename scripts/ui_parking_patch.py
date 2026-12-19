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


PARK_JS = r'''  /* ---------------- 停车拍照：最多 9 张，持久化到本机 ---------------- */
  var PARK_MAX = 9;
  function updateParkCount() {
    var n = (S.parkPhotos || []).length;
    var t = $('sv-park-up-t');
    if (t) t.textContent = n + '/' + PARK_MAX + ' 张';
    var ct = $('car-park-t');
    if (ct) ct.textContent = n ? ('已存 ' + n + '/' + PARK_MAX + ' 张') : ('0/' + PARK_MAX + ' 张');
  }
  function renderParkFloat() {
    var el = $('park-float');
    if (!el) return;
    var list = S.parkPhotos || [];
    if (!list.length) { el.classList.add('hidden'); return; }
    var th = '';
    var start = Math.max(0, list.length - 3);
    for (var i = list.length - 1; i >= start; i--) {
      th += '<img class="pf-thumb" src="' + esc(list[i].url) + '" alt="停车照片">';
    }
    $('pf-thumbs').innerHTML = th;
    $('pf-count').textContent = list.length + '/' + PARK_MAX + ' 张 · 点击查看';
    el.classList.remove('hidden');
  }
  function loadParkPhotos(silent) {
    if (S.parkLoading) return Promise.resolve(S.parkPhotos || []);
    S.parkLoading = true;
    return call('parkPhotoList').then(function (r) {
      S.parkLoading = false;
      S.parkLoaded = true;
      if (r && r.ok && Array.isArray(r.photos)) {
        S.parkPhotos = r.photos;
        if ($('pk-grid')) paintParkSheet();
      } else if (!silent) {
        toast((r && r.msg) || '读取停车照片失败');
      }
      updateParkCount();
      renderParkFloat();
      return S.parkPhotos || [];
    });
  }
  function parkCanAdd() {
    if (S.parkUploading) { toast('正在上传，请稍候'); return false; }
    if ((S.parkPhotos || []).length >= PARK_MAX) { toast('已上传 9 张，请先删除一张后再添加'); return false; }
    return true;
  }
  function openMyParkSheet() {
    var h = '<div class="pk-head"><div><h3>停车拍照</h3>' +
      '<p class="pk-sub">已保存 <b id="pk-count">' + ((S.parkPhotos || []).length) + '</b>/' + PARK_MAX + ' 张 · 最多九张，不要求传满</p></div>' +
      '<button class="pk-close" id="pk-close" type="button" aria-label="关闭"><svg class="ic"><use href="#i-x"/></svg></button></div>' +
      '<div class="pk-grid" id="pk-grid"></div>' +
      '<div class="pk-prog hidden" id="pk-prog"></div>' +
      '<div class="pk-actions">' +
      '<button class="pk-act primary" id="pk-cam" type="button"><svg class="ic"><use href="#i-camera"/></svg>拍照上传</button>' +
      '<button class="pk-act" id="pk-alb" type="button"><svg class="ic"><use href="#i-download"/></svg>从相册选</button>' +
      '</div>' +
      '<p class="pk-tip">图片保存在本机，重启 App 后仍可查看；上传后会在页面右下角悬浮展示照片。</p>';
    openSheet(h);
    $('pk-close').addEventListener('click', closeSheet);
    $('pk-cam').addEventListener('click', function () { if (parkCanAdd()) $('pk-file-cam').click(); });
    $('pk-alb').addEventListener('click', function () { if (parkCanAdd()) $('pk-file-album').click(); });
    paintParkSheet();
    loadParkPhotos(true).then(function () { if ($('pk-grid')) paintParkSheet(); });
  }
  function paintParkSheet() {
    var grid = $('pk-grid');
    if (!grid) return;
    var list = S.parkPhotos || [];
    var cnt = $('pk-count');
    if (cnt) cnt.textContent = list.length;
    var html = '';
    if (!list.length) {
      html += '<div class="pk-empty">还没有停车照片<em>最多 9 张，不强制传满；先拍一张也可以</em></div>';
    }
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      html += '<div class="pk-cell">' +
        '<button class="pk-img-btn" type="button" data-pk-view="' + i + '" aria-label="查看停车照片"><img src="' + esc(p.url) + '" alt="' + esc(p.name || '停车照片') + '" loading="lazy"></button>' +
        '<button class="pk-del" type="button" data-pk-del="' + esc(p.id) + '" aria-label="删除照片"><svg class="ic"><use href="#i-x"/></svg></button>' +
        '</div>';
    }
    if (list.length < PARK_MAX) {
      html += '<button class="pk-add" id="pk-add-tile" type="button"><svg class="ic"><use href="#i-camera"/></svg>' +
        '<span>添加照片</span><em>还可上传 ' + (PARK_MAX - list.length) + ' 张</em></button>';
    }
    grid.classList.toggle('empty', !list.length);
    grid.innerHTML = html;
    grid.onclick = function (ev) {
      var t = ev.target;
      var vb = t && t.closest ? t.closest('[data-pk-view]') : null;
      if (vb) { openParkLightbox(parseInt(vb.getAttribute('data-pk-view'), 10) || 0); return; }
      var db = t && t.closest ? t.closest('[data-pk-del]') : null;
      if (db) { handleParkDeleteTap(db); return; }
      var ab = t && t.closest ? t.closest('#pk-add-tile') : null;
      if (ab && parkCanAdd()) $('pk-file-album').click();
    };
  }
  function paintParkBusy(busy, text) {
    S.parkUploading = !!busy;
    var cam = $('pk-cam'), alb = $('pk-alb');
    if (cam) cam.disabled = !!busy;
    if (alb) alb.disabled = !!busy;
    var pr = $('pk-prog');
    if (!pr) return;
    if (busy) { pr.classList.remove('hidden'); pr.textContent = text || '正在上传…'; }
    else { pr.classList.add('hidden'); pr.textContent = ''; }
  }
  function handleParkDeleteTap(btn) {
    if (S.parkUploading) { toast('正在处理，请稍候'); return; }
    if (btn.classList.contains('arm')) {
      clearTimeout(S.parkDeleteTimer);
      deleteParkPhoto(btn.getAttribute('data-pk-del'));
      return;
    }
    var prev = document.querySelectorAll('.pk-del.arm');
    for (var i = 0; i < prev.length; i++) { prev[i].classList.remove('arm'); prev[i].innerHTML = '<svg class="ic"><use href="#i-x"/></svg>'; }
    clearTimeout(S.parkDeleteTimer);
    btn.classList.add('arm');
    btn.innerHTML = '<span>删除?</span>';
    S.parkDeleteTimer = setTimeout(function () {
      if (document.body.contains(btn)) { btn.classList.remove('arm'); btn.innerHTML = '<svg class="ic"><use href="#i-x"/></svg>'; }
    }, 2600);
  }
  async function deleteParkPhoto(id) {
    if (!id || S.parkUploading) return;
    paintParkBusy(true, '正在删除…');
    var r = await call('parkPhotoDelete', id);
    paintParkBusy(false);
    if (r && r.ok) {
      S.parkPhotos = r.photos || [];
      renderParkFloat(); updateParkCount(); paintParkSheet();
      toast('已删除照片');
    } else {
      toast((r && r.msg) || '删除失败');
    }
  }
  function readPhotoData(file) {
    return new Promise(function (resolve) {
      if (!file || !file.size) { resolve({ ok: false, msg: '图片文件为空' }); return; }
      if (file.type && !/^image\//i.test(file.type)) { resolve({ ok: false, msg: '请选择图片文件' }); return; }
      if (file.size > 30 * 1024 * 1024) { resolve({ ok: false, msg: '单张图片过大，请选择 30MB 以内的照片' }); return; }
      var fr = new FileReader();
      fr.onload = function () {
        var im = new Image();
        im.onload = function () {
          try {
            var w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
            if (!w || !h) { resolve({ ok: false, msg: '无法读取图片尺寸' }); return; }
            var maxSide = 1600;
            var scale = Math.min(1, maxSide / Math.max(w, h));
            var tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
            var cv = document.createElement('canvas');
            cv.width = tw; cv.height = th;
            var ctx = cv.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, tw, th);
            ctx.drawImage(im, 0, 0, tw, th);
            var dataUrl = cv.toDataURL('image/jpeg', 0.84);
            var guard = 0;
            while (dataUrl.length > 4.5 * 1024 * 1024 && tw > 720 && guard++ < 4) {
              tw = Math.max(1, Math.round(tw * 0.76)); th = Math.max(1, Math.round(th * 0.76));
              cv.width = tw; cv.height = th;
              ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, tw, th);
              ctx.drawImage(im, 0, 0, tw, th);
              dataUrl = cv.toDataURL('image/jpeg', 0.78);
            }
            resolve({ ok: true, dataUrl: dataUrl, w: tw, h: th });
          } catch (e) { resolve({ ok: false, msg: '图片处理失败' }); }
        };
        im.onerror = function () { resolve({ ok: false, msg: '无法读取图片，可能是 HEIC 等特殊格式，请用系统截图或转为 JPG 后重试' }); };
        im.src = fr.result;
      };
      fr.onerror = function () { resolve({ ok: false, msg: '读取图片失败' }); };
      fr.readAsDataURL(file);
    });
  }
  async function handleParkFiles(files) {
    if (!files || !files.length) return;
    if (S.parkUploading) { toast('正在上传，请稍候'); return; }
    var arr = Array.prototype.slice.call(files);
    if (!S.parkLoaded && !S.parkLoading) await loadParkPhotos(true);
    var remain = PARK_MAX - ((S.parkPhotos || []).length);
    if (remain <= 0) { toast('已上传 9 张，请先删除一张后再添加'); return; }
    if (arr.length > remain) { toast('最多 9 张，本次只上传前 ' + remain + ' 张'); arr = arr.slice(0, remain); }
    paintParkBusy(true, '准备上传…');
    var done = 0, fail = 0, lastMsg = '';
    for (var i = 0; i < arr.length; i++) {
      paintParkBusy(true, '正在处理并上传 ' + (i + 1) + '/' + arr.length + '…');
      var prep = await readPhotoData(arr[i]);
      if (!prep.ok) { fail++; lastMsg = prep.msg || '图片处理失败'; continue; }
      var r = await call('parkPhotoUpload', arr[i].name || ('停车照片 ' + (i + 1)), prep.dataUrl);
      if (r && r.ok) {
        S.parkPhotos = r.photos || S.parkPhotos;
        S.parkLoaded = true;
        done++;
        renderParkFloat(); updateParkCount(); paintParkSheet();
      } else {
        fail++; lastMsg = (r && r.msg) || '上传失败';
        if (r && r.code === 'FULL') break;
      }
    }
    paintParkBusy(false);
    paintParkSheet();
    if (done > 0) toast(fail ? ('已上传 ' + done + ' 张，' + fail + ' 张未成功' + (lastMsg ? '：' + lastMsg : '')) : ('已上传 ' + done + ' 张照片'));
    else if (fail > 0) toast(lastMsg || '上传失败');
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
    if (img) img.src = p.url;
    var idx = $('pkl-idx');
    if (idx) idx.textContent = (S.parkLightbox + 1) + ' / ' + list.length;
    var cap = $('pkl-cap');
    if (cap) {
      var ds = '';
      if (p.ts) {
        var ts = new Date(p.ts);
        ds = (ts.getMonth() + 1) + '月' + ts.getDate() + '日 ' + ('0' + ts.getHours()).slice(-2) + ':' + ('0' + ts.getMinutes()).slice(-2);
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
        '</div>\n\n'
        '<input type="file" id="pk-file-cam" accept="image/*" capture="environment" class="hidden" aria-hidden="true">\n'
        '<input type="file" id="pk-file-album" accept="image/*" multiple class="hidden" aria-hidden="true">\n',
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
        "    parkPhotos: [], parkLoaded: false, parkLoading: false, parkUploading: false, parkDeleteTimer: null, parkLightbox: -1,\n",
        "parkPhotos: []", "state fields")

    # ---- 停车 JS 函数（插在服务安全码块之前） ----
    js = _rep(js,
        "  /* ---------------- 服务安全码（官方短信验证码 + resetPinCode） ---------------- */\n",
        PARK_JS + "  /* ---------------- 服务安全码（官方短信验证码 + resetPinCode） ---------------- */\n",
        "function openMyParkSheet()", "parking functions")

    # ---- resetData 清理 ----
    js = _rep(js,
        "              list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' };\n    clearCache();\n  }\n",
        "              list: [], page: 0, hasMore: true, listLoading: false, periodLoading: false, listError: '', periodError: '' };\n"
        "    S.parkPhotos = []; S.parkLoaded = false; S.parkLoading = false; S.parkUploading = false; S.parkLightbox = -1;\n"
        "    try { window.HQ_CAP_TYPES = null; } catch (e) {}\n"
        "    try { OFF_CAR = { asked: false, img: '', keys: '', diag: '', diag2: '', applied: '' }; } catch (e) {}\n"
        "    try { if ($('park-float')) $('park-float').classList.add('hidden'); var _plb = $('park-lightbox'); if (_plb) _plb.classList.add('hidden'); } catch (e) {}\n"
        "    clearCache();\n  }\n",
        "S.parkPhotos = []; S.parkLoaded = false", "resetData parking/VIN caches")

    # ---- enterApp 加载停车照片 ----
    js = _rep(js,
        "    switchTab('car');\n    applyCachedData();\n    refreshAll();\n",
        "    switchTab('car');\n    loadParkPhotos(true);\n    applyCachedData();\n    refreshAll();\n",
        "loadParkPhotos(true);\n    applyCachedData();", "enterApp load parking")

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
      loadParkPhotos(true);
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
    var pkc = $('pk-file-cam');
    if (pkc) pkc.addEventListener('change', function () { var arr = Array.prototype.slice.call(this.files || []); this.value = ''; handleParkFiles(arr); });
    var pka = $('pk-file-album');
    if (pka) pka.addEventListener('change', function () { var arr = Array.prototype.slice.call(this.files || []); this.value = ''; handleParkFiles(arr); });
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

    with open(app, "w", encoding="utf-8") as f:
        f.write(js)

    # ---- CSS ----
    master = os.path.join(resources, "ui-modern.css")
    with open(master, encoding="utf-8") as f:
        ms = f.read()
    if "停车拍照（最多 9 张 · 本机持久化" not in ms:
        with open(master, "a", encoding="utf-8") as f:
            f.write(PARK_CSS)
    shutil.copyfile(master, os.path.join(web, "ui-modern.css"))
    print("parking/vin patch: done")
