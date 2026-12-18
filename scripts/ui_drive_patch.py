"""Driving data page refinements: icon-only trip footer, reverse-geocoded trip endpoints,
scrollable detail sheet, cumulative totals fallback, infinite scroll, larger readable text."""
import os


def _replace_once(s, old, new, marker, name):
    if marker in s:
        print("drive patch: " + name + " already applied")
        return s
    if s.count(old) != 1:
        raise SystemExit("drive patch failed: " + name + " count=" + str(s.count(old)))
    print("drive patch: " + name)
    return s.replace(old, new, 1)


def apply_ui_drive(web):
    app = os.path.join(web, "app.js")
    with open(app, encoding="utf-8") as f:
        js = f.read()

    # 1) Trip card footer: route icon only (no coordinates/numbers)
    js = _replace_once(js,
        "'<div class=\"trip-foot\"><span class=\"trip-route-ico\"><svg class=\"ic\"><use href=\"#i-route\"/></svg>' + routeBrief(t) + '</span><span class=\"trip-more\">详情 ›</span></div>' +",
        "'<div class=\"trip-foot\"><span class=\"trip-route-ico\" aria-hidden=\"true\"><svg class=\"ic\"><use href=\"#i-route\"/></svg></span><span class=\"trip-more\">详情 ›</span></div>' +",
        "trip-route-ico\" aria-hidden", "trip footer icon only")

    # 2) Trip detail sheet: place name + coordinates, reverse geocoded
    old_route = """    var hasGeo = t.startlongitude != null && t.endlongitude != null;
    h += '<div class="ts-card">' +
      '<div class="ts-route-row"><span class="ts-dot s"></span><div><b>起点</b><span>' + (hasGeo ? Number(t.startlongitude).toFixed(6) + ', ' + Number(t.startlatitude).toFixed(6) : '未记录坐标') + '</span></div>' +
      (hasGeo ? '<button class="ts-map" data-map="s">地图</button>' : '') + '</div>' +
      '<div class="ts-route-line"></div>' +
      '<div class="ts-route-row"><span class="ts-dot e"></span><div><b>终点</b><span>' + (hasGeo ? Number(t.endlongitude).toFixed(6) + ', ' + Number(t.endlatitude).toFixed(6) : '未记录坐标') + '</span></div>' +
      (hasGeo ? '<button class="ts-map" data-map="e">地图</button>' : '') + '</div>' +
      '</div>';"""
    new_route = """    var hasStart = t.startlongitude != null && t.startlatitude != null;
    var hasEnd = t.endlongitude != null && t.endlatitude != null;
    var startGeo = hasStart ? Number(t.startlongitude).toFixed(6) + ', ' + Number(t.startlatitude).toFixed(6) : '未记录坐标';
    var endGeo = hasEnd ? Number(t.endlongitude).toFixed(6) + ', ' + Number(t.endlatitude).toFixed(6) : '未记录坐标';
    h += '<div class="ts-card">' +
      '<div class="ts-route-row"><span class="ts-dot s"></span><div><b class="ts-place" id="ts-start-place">' + (hasStart ? '正在获取起点位置…' : '起点位置未记录') + '</b><span class="ts-geo">' + startGeo + '</span></div>' +
      (hasStart ? '<button class="ts-map" data-map="s">地图</button>' : '') + '</div>' +
      '<div class="ts-route-line"></div>' +
      '<div class="ts-route-row"><span class="ts-dot e"></span><div><b class="ts-place" id="ts-end-place">' + (hasEnd ? '正在获取终点位置…' : '终点位置未记录') + '</b><span class="ts-geo">' + endGeo + '</span></div>' +
      (hasEnd ? '<button class="ts-map" data-map="e">地图</button>' : '') + '</div>' +
      '</div>';"""
    js = _replace_once(js, old_route, new_route, "id=\"ts-start-place\"", "trip endpoints markup")

    old_sheet_bind = """    openSheet(h);
    $('ts-close').addEventListener('click', closeSheet);"""
    new_sheet_bind = """    openSheet(h);
    $('ts-close').addEventListener('click', closeSheet);
    function fillTripPlace(id, lat, lng, fallback) {
      call('regeo', String(lat), String(lng)).then(function (r) {
        var el = $(id);
        if (!el) return;
        var label = '';
        try {
          var rj = r && r.ok ? JSON.parse(r.body) : null;
          var info = regeoInfo(rj && rj.data);
          label = (info && (info.addr || info.title)) || '';
        } catch (e) {}
        el.textContent = label || fallback;
      });
    }
    if (hasStart) fillTripPlace('ts-start-place', t.startlatitude, t.startlongitude, '起点位置');
    if (hasEnd) fillTripPlace('ts-end-place', t.endlatitude, t.endlongitude, '终点位置');"""
    js = _replace_once(js, old_sheet_bind, new_sheet_bind, "function fillTripPlace(", "trip endpoint reverse geocode")

    # 3) Scrollable sheet is handled by CSS; also keep touch scroll enabled.
    # 4) Cumulative totals fallback from driveSta
    old_load = """    if (rs[1] && rs[1].ok) {
      var h = firstResult(bodyOf(rs[1]));
      if (h) {
        S.drv.hist = h;
        S.drv.loaded = true;
        $('sv-score').textContent = num(h.score, 1);
      }
    }"""
    new_load = """    if (rs[1] && rs[1].ok) {
      var h = firstResult(bodyOf(rs[1]));
      if (h) {
        var d0 = S.drive || {};
        if (h.travelOdograph == null || isNaN(Number(h.travelOdograph))) {
          var kmv = d0.totalMileage != null ? d0.totalMileage : (d0.travelOdograph != null ? d0.travelOdograph : d0.mileage);
          if (kmv != null && !isNaN(Number(kmv))) h.travelOdograph = Number(kmv);
        }
        if (h.travelNum == null || isNaN(Number(h.travelNum))) {
          var tn = ['totalNumber', 'travelNum', 'totalNum', 'tripNum', 'totalTrips', 'driveNum', 'travelCount', 'totalTravelNum', 'totalCount'];
          for (var ti = 0; ti < tn.length; ti++) {
            var tv = d0[tn[ti]];
            if (tv != null && tv !== '' && !isNaN(Number(tv))) { h.travelNum = Number(tv); break; }
          }
        }
        S.drv.hist = h;
        S.drv.loaded = true;
        $('sv-score').textContent = num(h.score, 1);
      }
    }"""
    js = _replace_once(js, old_load, new_load, "var d0 = S.drive || {};", "drive history totals fallback")
    old_trip_fallback = """        if (h.travelNum == null || isNaN(Number(h.travelNum))) {
          var tn = ['totalNumber', 'travelNum', 'totalNum', 'tripNum', 'totalTrips', 'driveNum', 'travelCount', 'totalTravelNum', 'totalCount'];
          for (var ti = 0; ti < tn.length; ti++) {
            var tv = d0[tn[ti]];
            if (tv != null && tv !== '' && !isNaN(Number(tv))) { h.travelNum = Number(tv); break; }
          }
        }"""
    new_trip_fallback = """        function _deepDriveNum(obj, keys, depth) {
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
        }"""
    js = _replace_once(js, old_trip_fallback, new_trip_fallback, "function _deepDriveNum(", "deep trip totals fallback")

    old_top = """    var top = '<div class="glass drv-hero">' +
      '<div class="drv-ring" style="background:conic-gradient(#e0303a 0 ' + ringPct + '%, rgba(15,30,60,.08) ' + ringPct + '% 100%)">' +
        '<div class="drv-ring-in"><b>' + (sc != null ? num(sc, 1) : '—') + '</b><span>安全评分</span></div>' +
      '</div>' +
      '<div class="drv-hero-r">' +
        '<div class="drv-hero-t">' + (sc != null ? (sc >= 95 ? '驾驶习惯优秀' : (sc >= 85 ? '驾驶习惯良好' : '驾驶习惯待改进')) : '驾驶评分') + '</div>' +
        '<div class="drv-comment">' + esc((h && h.comment) || '暂无驾驶评价') + '</div>' +
        '<div class="drv-mini">' +
          '<span>累计 <b>' + (h ? num(h.travelOdograph, 0) : '—') + '</b> km</span>' +
          '<span><b>' + (h ? num(h.travelNum, 0) : '—') + '</b> 次行程</span>' +
        '</div>' +
      '</div>' +
    '</div>';"""
    new_top = """    function _pickDriveNum(objs, keys) {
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
    '</div>';"""
    js = _replace_once(js, old_top, new_top, "var _totKm = _pickDriveNum", "top totals fallback")

    # 5) Infinite scroll: replace "load more" buttons with sentinel in both renderers
    old_more = """      else if (S.drv.hasMore) h += '<button class="glass btn-more" id="drv-more">加载更早的行程</button>';"""
    new_more = """      else if (S.drv.hasMore) h += '<div class="drv-foot-note drv-sentinel" id="drv-sentinel">上拉加载更多…</div>';"""
    if 'id="drv-sentinel"' in js:
        print("drive patch: more buttons already replaced")
    else:
        print("drive patch: more buttons", js.count(old_more))
        if js.count(old_more) != 2:
            raise SystemExit("drive patch failed: more button count=" + str(js.count(old_more)))
        js = js.replace(old_more, new_more)

    old_scroll_bind = """    $('drv-back').addEventListener('click', function () { closeDrivePage(); });"""
    new_scroll_bind = """    $('drv-back').addEventListener('click', function () { closeDrivePage(); });
    var drvBodyEl = $('drv-body');
    if (drvBodyEl) drvBodyEl.addEventListener('scroll', function () {
      if (!S.drv.open || S.drv.listLoading || !S.drv.hasMore) return;
      if (drvBodyEl.scrollTop + drvBodyEl.clientHeight >= drvBodyEl.scrollHeight - 140) loadTrips(S.drv.page + 1, false);
    });"""
    js = _replace_once(js, old_scroll_bind, new_scroll_bind, "drvBodyEl.addEventListener('scroll'", "infinite scroll listener")

    old_after_render = """    S.drv.page = page;
    S.drv.hasMore = arr.length >= 10;
    renderDriveList();
  }"""
    new_after_render = """    S.drv.page = page;
    S.drv.hasMore = arr.length >= 10;
    renderDriveList();
    setTimeout(function () {
      var b = $('drv-body');
      if (S.drv.open && b && S.drv.hasMore && !S.drv.listLoading && b.scrollHeight <= b.clientHeight + 20) loadTrips(S.drv.page + 1, false);
    }, 80);
  }"""
    js = _replace_once(js, old_after_render, new_after_render, "b.scrollHeight <= b.clientHeight + 20", "auto fill next page")

    with open(app, "w", encoding="utf-8") as f:
        f.write(js)
    print("drive patch: done")
