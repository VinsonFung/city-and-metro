// Web feature regression with isolated in-memory storage.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url), memory = new Map();
const scope = vm.createContext({
  console, performance, crypto: globalThis.crypto, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 2 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)), removeItem: key => memory.delete(key) },
});
scope.window = scope;
const html = await readFile(new URL('index.html', root), 'utf8');
for (const [, file] of html.matchAll(/<script src="([^"]+)"/g)) {
  vm.runInContext(await readFile(new URL(file, root), 'utf8'), scope, { filename: file });
  if (file === 'js/agents.js') break;
}
const { CM } = scope, { Metro: M } = CM;
CM.I18n.apply('en');
assert.equal(CM.I18n.text('真实地理 · 1990 年起 · 新台币'), 'Real geography · From 1990 · TWD');
for (const text of [
  '2024 年的城市背景与你的起点', '良渚博物院', '跳转中接近达标线，结束后再复核',
  '该片区人口约 20 万，尚无地铁。让 50% 以上的居民与岗位步行 15 分钟内可达车站。',
  '名义值按当年价格；实际值按 2000 年价格（剔除价格变化）。最后一点为本年预测',
]) assert.doesNotMatch(CM.I18n.text(text), /[一-龥]/u);
CM.I18n.apply('zh-CN');
const addedFacilities = {
  gz:'clwild clhappy lianhuashan shawan baomo yuyin nstianhou hpport shiqiao',
  hz:'paradise xianghu liangzhu tangqi chaoshan', sh:'qibao nanxiang stm haichang dishui gucun',
  sz:'safari dapeng gankeng guanlan xiaomeisha', bj:'798 canalpark nanhaizi wildzoo',
  wh:'happy expopark zoo panlong', tj:'zoo polar', cd:'guose polar', qd:'jimo fantawild', nj:'niushou',
};
for (const [id, ids] of Object.entries(addedFacilities)) {
  const { cfg, data } = CM.MAPS[id];
  for (const key of ids.split(' ')) {
    const matches = data.facilities.filter(f => f.id === id + '_' + key);
    assert.equal(matches.length, 1, id + '_' + key);
    const [{at:[x,y], n}] = matches;
    assert.ok(x >= 0 && y >= 0 && x < cfg.W && y < cfg.H && CM.I18N_EN[n], n);
  }
}
console.log('PASS city facilities, briefing and dynamic English translations');
CM.useMap('tutorial');
const live = CM.Game.create({ mode: 'free', tutorial: true, seed: 20000101 });
const stops = [];
for (let y = 6; y < live.city.H - 4 && !stops.length; y++) {
  const row = [[11,y],[16,y],[21,y]];
  if (row.every(([x, y]) => M.checkSite(live.city, x, y, 'underground').ok)) stops.push(...row);
}
assert.equal(stops.length, 3);
live.edit(net => {
  const line = M.newLine(net);
  const ids = stops.map(([x,y]) => M.addStation(net, x, y, { size: 'M', type: 'underground' }, live.city));
  ids.slice(1).forEach((id,i) => assert.ok(M.addSegment(net, line, ids[i], id, [], 'underground').id));
});
assert.ok(live.confirmDraft().ok);
live.model.solveNow(4);
assert.ok(live.model.daily.metro > 0);
const save = g => JSON.parse(JSON.stringify(g.serialize()));
const data = save(live);
assert.equal(data.trafficWarm?.settled, true);
let hits = 0;
const restore = CM.Model.prototype.warmRestoreGen;
CM.Model.prototype.warmRestoreGen = function* (...args) {
  const ok = yield* restore.apply(this, args);
  if (ok) hits++;
  return ok;
};
const loaded = CM.Game.restore(data);
assert.equal(hits, 1);
assert.equal(JSON.stringify(loaded.model.daily), JSON.stringify(live.model.daily));
for (const dt of ['wd','we']) {
  for (let i = 0; i < 4; i++) {
    const old = live.model.ctxs[dt].per[i], next = loaded.model.ctxs[dt].per[i];
    for (const key of ['arcVol','arcTime','skimTime','skimT','skimK','freq','load','crowd','dG','dX','dL','zAccess','zMetro','fIn','fInM']) {
      assert.deepEqual(Buffer.from(next[key].buffer), Buffer.from(old[key].buffer), dt + i + ' ' + key);
    }
  }
}
console.log('PASS saved road and metro flows, travel times, station queues, facility totals and daily results');
live.model.wake(8);
const unfinished = save(live);
assert.equal(unfinished.trafficWarm.settled, false);
const resumed = CM.Game.restore(unfinished);
assert.equal(hits, 2);
assert.equal(resumed.model.solveLimit, 8);
for (const game of [live, resumed]) game.model.solveNow(8);
assert.equal(JSON.stringify(resumed.model.daily), JSON.stringify(live.model.daily));
for (const mutate of [
  s => { delete s.trafficWarm; },
  s => { s.trafficWarm.guard = 'different'; },
  s => { s.trafficWarm.per.wd[1].out.zTrips = { sparse: 2147483647 }; },
  s => { s.trafficWarm.zones.zPop.b = ''; },
]) {
  const bad = structuredClone(data);
  mutate(bad);
  const g = CM.Game.restore(bad);
  assert.ok(g.model.trafficReady() && g.model.daily.metro > 0);
  assert.equal(g.econ.funds, data.econ.funds);
}
assert.equal(hits, 2);
console.log('PASS unfinished traffic solve, cache-free imports, missing, mismatched and corrupt optional data');

const task = {id:'edge', type:'ridership', target:100};
const samples = live.tasks.trafficReviewState(live).values;
samples.set(task.id, [{value:100}]);
assert.equal(live.tasks.reviewAllMet(task,live), false);
samples.get(task.id).push({value:101});
assert.equal(live.tasks.reviewAllMet(task,live), true);
task.type = 'zoneCong';
assert.equal(live.tasks.reviewAllMet(task,live), false);
samples.get(task.id)[1].value = 99;
assert.equal(live.tasks.reviewAllMet(task,live), true);
console.log('PASS close calls on both sides of task thresholds');

if (process.argv.includes('--maps')) for (const id of ['cq','gz','hz']) {
  CM.useMap(id);
  const A = new CM.City(), B = new CM.City(), year = CM.CFG.START.y;
  A.generate(20000101,year,{deferGraphs:true});
  for (let y=year; y<=2026; y++) { A.applyReplan(y); A.applyReclaim(y); A.applyRoads(y); }
  A.updateStreets(); A.buildGraphs();
  B.generate(20000101,year,{deferGraphs:true,deferRoads:true});
  B.restore(JSON.parse(JSON.stringify(A.serialize())),2026);
  for (const key of ['plan','lu','eArt','eName','roadsBuilt']) {
    assert.ok(A[key].every((v,i)=>v===B[key][i]),id + ' ' + key);
  }
  console.log('PASS planning and road ownership at 2026', id);
}
