import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url), memory = new Map();
const context = vm.createContext({
  console, performance, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: k => memory.delete(k) },
});
context.window = context;
const include = async file => vm.runInContext(await readFile(new URL(file, root), 'utf8'), context, { filename: file });
for (const [, file, attrs] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"([^>]*)>/g)) {
  if (!attrs.includes('application/city-metro-geo')) await include(file);
  if (file === 'js/save.js') break;
}
const C = context.CM, M = C.Metro, U = C.U;
C.UI = function () {};
for (const name of ['settings', 'corp', 'fleet', 'netlayout', 'netmap', 'journey']) await include('js/' + name + '.js');
C.useMap('tutorial');
const g = C.Game.create({mode: 'free', tutorial: true, unlockAll: true, seed: 20000101});
const city = g.city;
const net = M.empty();
let points;
for (let y = 6; y < city.H - 6 && !points; y++) for (let x = 4; x < city.W - 12 && !points; x++) {
  const row = [0, 4, 5.5, 10].map(dx => [x + dx + 0.25, y + 0.5]);
  if (row.every(([a, b]) => M.checkSite(city, a, b, 'underground').ok) &&
      !M.geomFromControl([row[0], row[3]], 'underground', city).locked.length) points = row;
}
assert.ok(points);
const l1 = M.newLine(net), l2 = M.newLine(net);
const st = points.map(([x, y]) => M.addStation(net, x, y, { size: 'M', type: 'underground' }, city));
M.addSegment(net, l1, st[0], st[1], [], 'underground');
M.addSegment(net, l2, st[2], st[3], [], 'underground');
g.edit(n => Object.assign(n, net));
assert.ok(g.confirmDraft().ok);
g.model.solveNow(3);
assert.ok(g.model.trafficReady());
assert.ok(!g.model.net.acc.transfers.length);

const old = JSON.parse(JSON.stringify(g.serialize()));
delete old.xferV;
const migrated = C.Game.restore(old);
const gifted = Object.values(migrated.net.links);
assert.equal(migrated.xferV, 1);
assert.equal(gifted.length, 1);
assert.deepEqual(Array.from([gifted[0].a, gifted[0].b]), st.slice(1, 3));
assert.equal(gifted[0].gift, 1);
assert.equal(migrated.econ.funds, g.econ.funds);
const reopened = C.Game.restore(JSON.parse(JSON.stringify(migrated.serialize())));
assert.equal(Object.keys(reopened.net.links).length, 1);
assert.equal(reopened.net.links[gifted[0].id].gift, 1);

const id = g.edit(n => M.addLink(n, st[1], st[2], 'wide')).id;
assert.ok(g.draftEval().total > 0);
assert.ok(g.confirmDraft().ok);
g.model.solveNow(3);
assert.ok(g.model.net.eType.some(t => t === 6));
assert.equal(g.net.links[id].w, 'wide');
assert.ok(M.isXfer(g.compiled,g.compiled.sIndex.get(st[1])));
assert.ok(g.model.xferPairs(g.compiled.sIndex.get(st[1])).every(p => Number.isFinite(p.n)));
assert.ok(g.model.daily.metro > 0);
assert.ok(C.Journey.ready(g));
const journey = C.Journey.plan(g, { x: points[0][0], y: points[0][1] }, { x: points[3][0], y: points[3][1] }, { per: 0 });
assert.ok(journey.ok);
assert.ok(g.model.stDaily.link[0] > 0);

const first = g.compiled.routes[0];
g.edit(n => { M.setHall(n.stations[st[0]], 'L'); n.stations[st[0]].pf = 'spanish'; });
assert.equal(M.platLen(g.draft.net.stations[st[0]]), 'M');
assert.equal(g.draftCompiled().routes[0].cars, first.cars);
assert.ok(g.draftCompiled().routes[0].dw[0] < first.dw[0]);
assert.ok(g.confirmDraft().ok);
g.model.solveNow(3);
const basis = g.model.daily.metro, operations = g.opsVersion, cycles = g.model.cycles;
const before = g.model.ctxs.wd.per[0].stIn.slice();
g.edit(n => { n.stations[st[0]].name = 'Renamed'; });
g.requestPrediction();
assert.equal(g.draft.pred.state, 'same');
assert.ok(g.confirmDraft().ok && g.model.trafficReady());
assert.equal(g.opsVersion, operations);
assert.equal(g.model.cycles, cycles);
assert.equal(g.model.daily.metro, basis);
assert.deepEqual(Array.from(g.model.ctxs.wd.per[0].stIn), Array.from(before));

const detached = g.edit(n => ({
  id: M.addStation(n, points[3][0] + 4, points[3][1], { size: 'M', type: 'underground' }, city),
})).id;
assert.ok(detached && g.confirmDraft().ok);
assert.equal(g.opsVersion, operations);
assert.equal(g.model.cycles, cycles);
assert.equal(g.model.daily.metro, basis);
assert.equal(g.model.stDaily.inn[g.compiled.sIndex.get(detached)], 0);
assert.ok(!g.compiled.serviced[g.compiled.sIndex.get(detached)]);

const perStation = [];
const stationDaily = g.econ.stationDailyOps(g.compiled, g.clock.y, perStation);
assert.ok(stationDaily > 0 && Math.abs(perStation.reduce((sum, cost) => sum + cost, 0) - stationDaily) < 1e-8);
assert.equal(g.econ.dailyOps({ carKm: 0 }, g.compiled, g.clock.y), stationDaily);
await include('js/impact.js');
assert.equal(C.Impact.opsInputs(g, null, g.compiled).st1, stationDaily);

const saved = g.serialize(), body = JSON.stringify(saved);
const imported = await C.Save.importText(JSON.stringify({format:C.CFG.SAVE_FORMAT,version:C.CFG.SAVE_VERSION,body,checksum:U.fnv(body)}));
const restored = C.Game.restore(await C.Save.load(imported.slotId));
assert.equal(restored.xferV, 1);
assert.equal(restored.net.links[id].w, 'wide');
assert.equal(M.platForm(restored.net.stations[st[0]]), 'spanish');
assert.ok(restored.model.trafficReady());
restored.edit(n => M.removeLink(n, id));
assert.ok(restored.confirmDraft().ok);
assert.ok(Object.values(restored.netGone.links).some(link => link.id === id));

const undated = JSON.parse(body);
delete undated.net.links[id].built;
undated.clock.m = 5;
const legacyLinkGame = C.Game.restore(undated);
assert.deepEqual(Array.from(legacyLinkGame.net.links[id].replayFrom), [g.clock.y, 5]);
assert.equal(legacyLinkGame.net.links[id].built, undefined);

const group = C.mapGroup('gz'), paired = C.mapGroup('fs');
assert.equal(group.primary, 'gz');
assert.deepEqual(Array.from(group.box), [-16, 0, 244, 304]);
assert.equal(paired.key, group.key);
assert.ok(C.MAP_LIST.includes('gz'));
assert.ok(!C.MAP_LIST.includes('fs') && !C.MAP_LIST.includes('gf'));

const A = C.Guangfo;
C.MAPS.gf.geo = C.MAPS.tutorial.geo;
C.useMap('gf');
const e = new C.Economy('challenge', 1990, 1);
A.seed(e);
e.startMonth(1990, 1);
assert.ok(e.cityAccounts.cur.gz.grant > e.cityAccounts.cur.fs.grant && e.cityAccounts.cur.fs.grant > 0);
const cash = {...e.cityAccounts.cash};
e.income('reward', 500, 'fs');
assert.equal(e.cityAccounts.cash.fs, cash.fs + 500);
assert.equal(e.cityAccounts.cash.gz, cash.gz);
const beforeBoth = e.funds;
const by = {gz:{construction:27000},fs:{construction:13000}};
assert.equal(e.canAffordBuild(40000,by),true);
e.spendBuild({construction:40000},'test',null,false,by);
assert.equal(e.funds, beforeBoth - 40000);
assert.equal(e.cityAccounts.cash.gz, cash.gz - 27000);
assert.equal(e.cityAccounts.cash.fs, cash.fs + 500 - 13000);
assert.equal(e.canAffordBuild(e.cityAccounts.cash.fs + 100,{gz:{},fs:{construction:e.cityAccounts.cash.fs + 100}}),false);
e.closeMonth();
assert.equal(e.cityAccounts.ledger.length,1);
assert.equal(e.cityAccounts.ledger[0].fs.build,13000);

// Both directions use the full route. The city boundary splits it at 1 km.
const compiled = {
  stations: [],
  links: [],
  routes: [{ legLenM: [2000], pts: [[0, 0], [4, 0], [8, 0]], stopPt: [0, 2], cars: 4 }],
};
const periods = Array.from({ length: 4 }, () => ({ freq: [3], load: [50, 20] }));
const weights = A.trafficWeights({
  city: { regionAt: x => ({ account: x < 4 ? 'gz' : 'fs' }) },
  compiled,
  model: {
    net: { C: compiled, R: 1, nE: 2, eType: [2, 2], eRoute: [0, 0], eLeg: [0, 0], eDir: [0, 1], eKm: [2, 2] },
    resultsFor: () => ({ per: periods }),
    fleetOf: () => [{ cars: 4, opsF: 1.25 }],
    pHours: [1, 2, 3, 4],
  },
}, 'wd');
const expectedFareWeight = (1 + 2 + 3 + 4 * 0.9) * 70;
const expectedOpsWeight = (1 + 2 + 3 + 5) * 6 * 4 * 1.25 * C.CFG.ops.carKmCost;
for (const account of A.ids) {
  assert.ok(Math.abs(weights.fare[account] - expectedFareWeight) < 1e-6);
  assert.ok(Math.abs(weights.ops[account] - expectedOpsWeight) < 1e-6);
}
console.log('PASS one-time legacy passage migration, passage traffic, station configuration, unchanged ridership, journey, save round-trip, link replay and Guangfo accounts');

await include('js/geo_cq.js');
Object.assign(C.MAPS.cq.geo, C.GEOS.cq);
C.useMap('cq');
assert.ok(C.MAP_LIST.includes('cq'));
assert.deepEqual([C.CFG.W, C.CFG.H, C.CFG.START.y], [200, 224, 2000]);
const cq = C.Game.create({ mode: 'challenge', seed: 20000101 });
assert.ok(C.DATA.histTasks.every(task => !task.anchors || task.anchors.every(Boolean)));
assert.ok(cq.city.regions.filter(region => region.woodPoly).every(region => cq.city.region.some(k => cq.city.regions[k] === region)));
assert.deepEqual(Array.from(M.sysTypes({ sys: 'mono' })), ['elevated', 'underground']);
assert.equal(M.sysGrade({ sys: 'mono' }), 0.06);
assert.ok(M.rampNeed('elevated', 'underground', 'underground', false, false, 0.06).a < M.rampNeed('elevated', 'underground', 'underground', false, false).a);
assert.equal(C.Fleet.MODELS.filter(model => model.maps?.includes('cq')).length, 4);
assert.equal(C.Fleet.formOf(C.Fleet.model('cq-mono2')).id, 'mono');
assert.equal(C.BgNet.cables(2000).length, 2);
assert.equal(C.BgNet.cables(2011 + 1 / 12).length, 2);
assert.equal(C.BgNet.cables(2011 + 2 / 12).length, 1);
const restoredCq = C.Game.restore(JSON.parse(JSON.stringify(cq.serialize())));
assert.equal(restoredCq.mapId, 'cq');
assert.equal(restoredCq.clock.y, 2000);
assert.ok(restoredCq.model.trafficReady());
console.log('PASS Chongqing geography, mountain regions, monorail, rolling stock, cableway dates and save round-trip');
