"""Source of truth for the fuel display and external map destinations in web/app.js."""
from pathlib import Path

# vehicleInfo config is preferred. Offline ranges below are display calibration,
# not nominal tank capacities. HS5LOW and HS5MID agree in the 6.1.01 data.
FUEL = r'''  function fuelNumber(value) {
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
    var knownModel = /^(?:HS5|HS5LOW|HS5MID|C255|C25510|H5|HS7|H9)$/.test(model) || (!code && /^(?:HS5|H5|HS7|H9)/.test(name));
    if (!range) {
      if (/^(?:HS5|HS5LOW|HS5MID|C255)$/.test(model) || (!code && /^HS5(?:\D|$)/.test(name))) range = [4, 61];
      else if (model === 'C25510') range = [4, 57.6];
      else if (model === 'H5') range = [0.7, 59.6];
      else if (model === 'HS7') range = [4.5, 71];
      else if (model === 'H9') range = [4, 59];
    }
    // 未收录车型且官方配置也没有油箱标定：不把未知信号当油量显示
    if (!range && !knownModel) return null;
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
'''

MAP = r'''  function mapLabel(value) {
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
'''

DEALER = '''  function navigateToDealer(d) {
    if (!d) { toast('暂未同步到附近门店'); return; }
    openDestination(d.lat, d.lng, d.name, d.addr, '附近门店');
  }
  function svcNavStore() {
    navigateToDealer(svcPrimaryDealer());
  }
'''

TRIP_PLACES = '''    function fillTripPlace(id, lat, lng, fallback) {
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
'''


def apply_vehicle_display(web):
    path = Path(web) / 'app.js'
    js = path.read_text(encoding='utf-8')

    def replace(old, new):
        nonlocal js
        if new in js:
            return
        if js.count(old) != 1:
            raise SystemExit('Vehicle display patch: expected one ' + old[:60])
        js = js.replace(old, new, 1)

    def block(old, new_start, end, new):
        nonlocal js
        start = new_start if new_start in js else old
        if js.count(start) != 1:
            raise SystemExit('Vehicle display patch: expected one ' + start)
        i = js.index(start)
        j = js.index(end, i + len(start))
        js = js[:i] + new + js[j:]

    # Accept upstream, the previous release, and already generated files.
    if '  function tankCapacityL(' in js:
        block('  function tankCapacityL(', '  function tankCapacityL(', '  function applySnapshot(', '')
    if '  function fuelNumber(' in js:
        block('  function fuelNumber(', '  function fuelNumber(', '  function applySnapshot(', FUEL)
    else:
        replace('  function applySnapshot(r) {', FUEL + '  function applySnapshot(r) {')
    block("    var oil = numVal(map, 'V176');", '    renderFuel(map);',
          '    var tireKeys = ', '    renderFuel(map);\n\n')
    if '    // 本地通知：低油量 / 胎压异常' in js:
        block('    // 本地通知：低油量 / 胎压异常', '    // 本地通知：低油量 / 胎压异常',
              '    if (tires.length === 4)', '    // 本地通知：胎压异常\n')
    replace('      S.vehicle = vi;', '''      S.vehicle = vi;
      if (!vi.seriesCode && v.seriesCode) vi.seriesCode = v.seriesCode;
      if (!vi.defaultVehicleConfigModel && v.defaultVehicleConfigModel) vi.defaultVehicleConfigModel = v.defaultVehicleConfigModel;''')

    block('  function sosOpenAddress(', '  function mapLabel(', '\n/* ---------------- 服务页', MAP)
    block('  function svcNavStore()', '  function navigateToDealer(', '  function svcOpenNearby()', DEALER)
    replace("    if (!svcPrimaryDealer()) { toast('附近门店尚未同步完成');", "    var selectedDealer = svcPrimaryDealer();\n    if (!selectedDealer) { toast('附近门店尚未同步完成');")
    replace('setTimeout(svcNavStore, 140);', 'setTimeout(function () { navigateToDealer(selectedDealer); }, 140);')
    replace('var hasStart = t.startlongitude != null && t.startlatitude != null;', 'var hasStart = hasMapPoint(t.startlatitude, t.startlongitude);')
    replace('var hasEnd = t.endlongitude != null && t.endlatitude != null;', 'var hasEnd = hasMapPoint(t.endlatitude, t.endlongitude);')
    block('    function fillTripPlace(', '    function fillTripPlace(', '\n  async function loadParking()', TRIP_PLACES)
    replace('''    try { N.openMap(MAP.car.lat.toFixed(6), MAP.car.lng.toFixed(6)); }
    catch (e) { toast('未找到可用的地图应用'); }''', "    openDestination(MAP.car.lat.toFixed(6), MAP.car.lng.toFixed(6), '车辆位置');")
    if js.count('N.openMap(') != 1:
        raise SystemExit('Unexpected navigation outside openDestination')
    path.write_text(js, encoding='utf-8')
