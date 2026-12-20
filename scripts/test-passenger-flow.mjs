// 在内存中建双线十字网，检查时段、日均、改网和读档的客流守恒。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const mem = new Map();
const env = vm.createContext({
  MessageChannel: class { port1 = {}; port2 = {postMessage: () => queueMicrotask(() => this.port1.onmessage())}; },
  console, performance, crypto: globalThis.crypto, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  setInterval: () => 0, navigator: {hardwareConcurrency: 3, deviceMemory: 4}, matchMedia: () => ({matches: false}),
  localStorage: {getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k)}
});
env.window = env;
const load = file => vm.runInContext(read(file), env, {filename: file});
for (const [, file, attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
  if (attrs.includes('application/city-metro-geo')) continue;
  load(file);
  if (file === 'js/save.js') break;
}
const C = env.CM, M = C.Metro;
C.UI = function () {};
for (const name of ['settings', 'corp', 'fleet', 'takeover']) load('js/' + name + '.js');
C.useMap('tutorial');
assert.equal(C.CFG.choice.metroAsc, 3);
const game = C.Game.create({mode: 'free', seed: 20000101, tutorial: true});
const sum = a => a.reduce((x, y) => x + y, 0);
function close(a, b, label) {
  assert.ok(Math.abs(a - b) <= Math.max(0.01, 1e-5 * Math.abs(b)), label + ' ' + a + ' ≠ ' + b);
}
function check(m) {
  const {daily, dailyWk, dailyWe, stDaily, stDailyWk, stDailyWe, net} = m;
  for (const [d, station] of [[daily, stDaily], [dailyWk, stDailyWk], [dailyWe, stDailyWe]]) {
    close(d.metro + d.car, d.trips, '总出行量');
    close(d.metroTime + d.carTime, d.timeSum, '出行时间');
    close(sum(station.inn), d.metro, '进站');
    close(sum(station.out), d.metro, '出站');
    close(sum(station.routeBoard), d.metro + sum(station.xfer), '线路上车');
    close(sum(['HW', 'SC', 'SH', 'MD', 'LZ', 'HB'].map(k => d['m' + k])), d.metro, '出行目的');
    assert.ok(d.crowdShare >= 0 && d.crowdShare <= 1);
  }
  for (const key of ['metro', 'fare', 'metroPkm', 'trips', 'metroTime']) {
    for (const [dt, d] of [['wd', dailyWk], ['we', dailyWe]]) {
      close(sum(m.ctxs[dt].per.map((p, i) => p.stats[key] * m.pHours[i])), d[key], '分时汇总 ' + key);
    }
    close((5 * dailyWk[key] + 2 * dailyWe[key]) / 7, daily[key], '日均 ' + key);
  }
  for (const dt of ['wd', 'we']) for (const p of m.ctxs[dt].per) {
    const s = p.stats;
    close(s.metro + s.car, s.trips, '分时总量');
    for (const key of ['stIn', 'stOut', 'zMetro', 'desMetro']) close(sum(p[key]), s.metro, key);
    close(sum(p.desTot), s.trips, '客流图总量');
    const origins = new Float64Array(m.B);
    p.zMetro.forEach((v, z) => { origins[m.zoneBlock[z]] += v; });
    origins.forEach((v, i) => close(sum(p.desMetro.subarray(i * m.B, (i + 1) * m.B)), v, '出发地客流'));
    p.desMetro.forEach((v, i) => assert.ok(v >= 0 && v <= p.desTot[i] + 1e-4));
    close(sum(p.stBoard), s.metro + sum(p.stXfer), '分时上车');
    close(sum(p.stPlat), 2 * sum(p.stBoard), '站台上下车');
    close(s.fare, 2 * s.metro, '教程票款');
    let pkm = 0;
    for (const edges of net.rideEdge) for (const e of edges) pkm += p.load[e] * net.eKm[e];
    close(s.metroPkm, pkm, '客公里');
    for (const k of ['stIn', 'stOut', 'stXfer', 'load']) assert.ok(p[k].every(v => Number.isFinite(v) && v >= 0));
    p.fInM.forEach((v, i) => close(v, sum(p.fPM.subarray(i * 6, i * 6 + 6)), '设施目的明细'));
  }
  close(m.stFlowAt(0, m.weights(120), 'stIn'), 0, '停运时段');
}
const stops = [];
for (let y = 6; y < game.city.H - 4 && !stops.length; y++) {
  const row = [[11, y], [16, y], [21, y], [16, y + 5], [16, y - 5]];
  if (row.every(([x, y]) => M.checkSite(game.city, x, y, 'underground').ok)) stops.push(...row);
}
assert.equal(stops.length, 5);
game.edit(n => {
  const line = M.newLine(n), line2 = M.newLine(n);
  const ids = stops.map(([x, y]) => M.addStation(n, x, y, {size: 'M', type: 'underground'}, game.city));
  for (const [l, a, b] of [[line, 0, 1], [line, 1, 2], [line2, 3, 1], [line2, 1, 4]]) {
    assert.ok(M.addSegment(n, l, ids[a], ids[b], [], 'underground').id);
  }
});
assert.ok(game.confirmDraft().ok);
const m = game.model;
m.solveNow(5);
check(m);
assert.ok(sum(m.stDaily.xfer) > 0);
const snapshot = JSON.stringify(game.serialize());
const saved = JSON.parse(snapshot);
assert.ok(saved.trafficWarm?.stamp && saved.trafficWarm.stamp === C.SIM_STAMP);
const restored = C.Game.restore(saved);
assert.equal(restored.model.daily.metro, m.daily.metro);
check(restored.model);

const F = C.Fleet;
F.ensure(game);
const r = game.compiled.routes[1];
F.setMode(game, r.lineId, 'manual');
F.setManual(game, r.lineId, F.svcId(r, 1), 0, 0);
m.solveNow(1);
check(m);
for (const dt of ['wd', 'we']) {
  const am = m.ctxs[dt].per[0];
  assert.ok(am.stats.metro > 0 && am.freq[1] === 0);
  assert.equal(sum(am.stXfer), 0);
  for (const e of m.net.rideEdge[1]) assert.equal(am.load[e], 0);
}
for (const [i, route] of game.compiled.routes.entries()) {
  F.setMode(game, route.lineId, 'manual');
  for (let p = 0; p < 4; p++) F.setManual(game, route.lineId, F.svcId(route, i), p, 0);
}
m.solveNow(1);
check(m);
assert.equal(m.daily.metro, 0);
assert.equal(m.daily.fare, 0);
assert.equal(m.daily.metroPkm, 0);

const first = restored.compiled.stations[0].id;
restored.edit(n => { M.removeStation(n, first); });
assert.ok(restored.confirmDraft().ok);
restored.model.solveNow(1);
check(restored.model);

for (const stale of [true, false]) {
  const raw = JSON.parse(snapshot), state = raw.trafficWarm;
  const stats = state.per.wd[0].stats;
  if (stale) {
    state.stamp = 'previous';
    stats.fare += 100;
  } else {
    stats.metro += 100;
    stats.car -= 100;
  }
  const next = C.Game.restore(raw);
  assert.equal(next.econ.funds, raw.econ.funds);
  assert.deepEqual(JSON.parse(JSON.stringify(next.history)), raw.history);
  check(next.model);
}
const quarter = C.Game.restore(JSON.parse(snapshot));
const month = quarter.ym();
assert.ok(quarter.startJump(3));
for (const step of quarter.jumping.gen) {
  if (step === C.SIM_WAIT) await new Promise(resolve => setTimeout(resolve, 1));
}
quarter.jumping = null;
assert.equal(quarter.ym() - month, 3);
check(quarter.model);
const loaded = C.Game.restore(JSON.parse(JSON.stringify(quarter.serialize())));
check(loaded.model);
assert.equal(loaded.model.daily.metro, quarter.model.daily.metro);
assert.deepEqual(JSON.parse(JSON.stringify(loaded.history)), JSON.parse(JSON.stringify(quarter.history)));
console.log('PASS 进出站、换乘、夜间客流、票款、客公里、停运、拆站、季度推进和读档客流图');
