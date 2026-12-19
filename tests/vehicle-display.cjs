// Run with node tests/vehicle-display.cjs [path/to/app.js]. No real devices or network.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = process.argv[2] || `${__dirname}/../Resources/web/app.js`;
const src = fs.readFileSync(path, 'utf8');
const nodes = new Map();
const opened = [], lookups = [], notices = [];
function element(dataset = {}) {
  const flags = new Set();
  return {dataset, style:{}, parentNode:{style:{}}, classList:{
    add: k => flags.add(k), remove: k => flags.delete(k), contains:k => flags.has(k),
    toggle:(k,on)=>on?flags.add(k):flags.delete(k)
  }, addEventListener(type,fn){this[type]=fn;}, setAttribute(k,v){this[k]=v;}, getAttribute(k){return this[k];}};
}
function $ (key) {
  if (!nodes.has(key)) nodes.set(key, element());
  return nodes.get(key);
}
let endpoints = [];
const HQ = {
  openMap(...args) { opened.push(args); },
  openMapSearch(q) { opened.push([q]); },
  regeo(lat,lon,id) { lookups.push(id); },
  notify(...args) { notices.push(args); }
};
const ctx = {window:{HQ,addEventListener(){}},document:{getElementById:$,
  querySelector:()=>null,querySelectorAll:q=>q==='.ts-map'?endpoints:[]},
  setTimeout(fn){fn();},clearTimeout(){},requestAnimationFrame(fn){fn();},
  localStorage:{getItem:()=>null,setItem(){}},console};
const entry='  init();\n})();';
assert.equal(src.split(entry).length,2);
// Export only the UI functions in this isolated copy, never in the installed app.
vm.runInNewContext(src.replace(entry, `  window.test={S, MAP, applySnapshot, fuelReading, svcNavStore,
    svcOpenStoreSheet, svcOpenNearby, updateSosAction, sosOpenAddress, mapOpenExternal, openTripSheet};
})();`), ctx, {timeout:3000});
const api=ctx.window.test, {S,MAP}=api;
const snap=(litres,temp,engine)=>({ok:true,body:JSON.stringify({result:{mapData:{
  V175:{val:litres},V054:{val:temp},V176:{val:100},V299:{val:5},P001:{val:engine},V046:{val:engine}
}}})});
const reading=()=>[$('s-oil').textContent,$('s-oil-pct').textContent,$('s-oil-fill').style.width];
S.vehicle={seriesName:'红旗 HS5',seriesCode:'HS5'};
api.applySnapshot(snap('32.5','15',0));
assert.deepEqual(reading(),['33L','50%','50%']);
api.applySnapshot(snap('32.5','26',1));
assert.deepEqual(reading(),['33L','50%','50%']);
assert.equal(notices.length,0);
api.applySnapshot(snap(9,26,1));
assert.deepEqual(reading(),['9L','9%','9%']);
assert.equal(notices.length,1);
assert.match(notices[0][1],/9L/);
assert.ok($('fuel-card').classList.contains('low'));
for (const invalid of [undefined, null, '', '  ', '—', '12xyz', -1, 255]) {
  api.applySnapshot(snap(invalid, 26, 1));
  assert.deepEqual(reading(),['—','','0%']);
  assert.ok(!$('fuel-card').classList.contains('low'));
}
assert.equal(notices.length,1);
api.applySnapshot(snap(61, 15, 0));
assert.deepEqual(reading(),['61L','100%','100%']);
assert.equal($('s-oil-fill').parentNode.style.visibility,'');
assert.equal(api.fuelReading({V175:{val:0}},S.vehicle).pct,0);
assert.equal(api.fuelReading({V175:{val:15}}, {seriesCode:'HS5',tankMin:5,tankMax:55}).pct,20);
assert.equal(api.fuelReading({V175:{val:15}}, {seriesCode:'H5'}).pct,100);
assert.equal(api.fuelReading({V175:{val:15}}, {seriesCode:'HS5'}).pct,19);
assert.equal(api.fuelReading({V175:{val:25}}, {seriesCode:'UNKNOWN'}), null);
assert.equal(api.fuelReading({V175:{val:25}}, {seriesCode:'HS6'}), null);
assert.equal(api.fuelReading({V175:{val:25}}, {seriesCode:'UNKNOWN',tankMin:5,tankMax:55}).pct,40);
console.log('PASS fuel: temperature independence, valid zero, missing/invalid readings, calibration, low fuel');

const store = {name:'红旗体验中心（A & B 店）', addr:'示例路 18 号', lat:'30.123', lng:'120.456'};
S.svcDealer={list:[store]};
api.svcNavStore();
assert.deepEqual(opened.pop(),[store.lat,store.lng,store.name]);
api.svcOpenStoreSheet();
S.svcDealer.list=[{...store,name:'其他门店'}];
$('svc-sheet-nav').click();
assert.deepEqual(opened.pop(),[store.lat,store.lng,store.name]);
S.svcDealer.list=[{...store,name:'—'}];api.svcNavStore();
assert.deepEqual(opened.pop(),[store.lat,store.lng,store.addr]);
S.svcDealer.list=[{...store,lat:'',lng:'-'}];api.svcNavStore();
assert.deepEqual(opened.pop(),[store.name+' '+store.addr]);
api.svcOpenNearby();assert.deepEqual(opened.pop(),['附近充电站']);
const hospital={name:'示例医院',addr:'门诊大楼',lat:30.1,lng:120.1};
api.updateSosAction({}, {spot:hospital});api.sosOpenAddress($('sos-action'));
assert.deepEqual(opened.pop(),['30.1','120.1','示例医院']);
api.sosOpenAddress({'data-lat':'0','data-lng':'0','data-addr':'示例地址',getAttribute(k){return this[k];}});
assert.deepEqual(opened.pop(),['示例地址']);
MAP.car={lat:30.1,lng:120.1};api.mapOpenExternal();
assert.deepEqual(opened.pop(),['30.100000','120.100000','车辆位置']);
console.log('PASS destinations: dealer card and sheet, name/address fallback, charging, rescue, car');

async function tripCases() {
  const trip={startlatitude:30.2,startlongitude:120.2,endlatitude:30.3,endlongitude:120.3,
    startTime:1719182000000,endTime:1719185600000,travelTime:3600};
  function showTrip() {
    for (const key of ['ts-start-place','ts-end-place']) nodes.delete(key);
    endpoints = ['s','e'].map(map=>element({map}));
    S.drv.list=[trip];api.openTripSheet(0);
  }
  showTrip();
  endpoints[0].click();endpoints[1].click();
  assert.deepEqual(opened.splice(0),[['30.2','120.2','行程起点'],['30.3','120.3','行程终点']]);
  showTrip();
  const respond = data=>ctx.window.__native(lookups.shift(),{ok:true,body:JSON.stringify({data})});
  respond({pos:'上次行程'}); respond({pos:'其他地点'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal($('ts-start-place').dataset.destination,'行程起点');
  respond({pos:'城东公园附近'});respond({});
  await new Promise(resolve=>setImmediate(resolve));
  endpoints[0].click();endpoints[1].click();
  assert.equal(opened[0][2],$('ts-start-place').textContent);
  assert.match(opened[0][2],/城东公园/);
  assert.equal(opened[1][2],'行程终点');
  assert.equal(lookups.length,0);
  assert.equal((src.match(/N\.openMap\(/g)||[]).length,1);
  console.log('PASS trip: resolved address, pending or missing geocode, stale callbacks and title forwarding');
}
tripCases().catch(e=>{console.error(e);process.exitCode=1;});
