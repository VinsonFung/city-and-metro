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

assert.equal(M.canLink(g.net, st[0], st[1]).ok, false, 'new passage exceeds 800 m');
const longer = M.clone(g.net);
longer.links.kLegacy = { id: 'kLegacy', a: st[0], b: st[1], w: 'std' };
assert.ok(!M.evaluate(longer, longer, city, g.clock.y).conflicts.some(c => c.kind === 'link'));
const shifted = M.clone(longer);
shifted.stations[st[0]].x -= 0.1;
assert.ok(M.evaluate(shifted, longer, city, g.clock.y).conflicts.some(c => c.kind === 'link' && c.msg.includes('800')));
assert.equal(M.platLayout('island').plats.length,1);
assert.equal(M.platLayout('side').plats.length,2);
assert.equal(M.platLayout('spanish').plats.length,3);
for (const [i, station] of g.compiled.stations.entries()) {
  const adjacent = g.compiled.stationSegments[i];
  assert.ok(adjacent.every(s => s.a === station.id || s.b === station.id));
  for (const line of g.compiled.stationLines[i]) {
    assert.equal(M.platformDir(g.net, station.id, line, adjacent), M.platformDir(g.net, station.id, line));
  }
}

const opening = Object.assign(Object.create(C.City.prototype), {
  W: 2, H: 1, N: 2, region: Uint8Array.of(0,1), regionOpen: Uint8Array.of(0,0),
  regionOpenDate: [null,null], dirty: new Set(), lockVer: 0, version: 0,
  landFrac: Float32Array.of(1,1), landMax: Float32Array.of(1,1),
  regions: [{open:2005,openYm:U.ymIndex(2005,8)}, {open:2006,openYm:U.ymIndex(2006,1)}],
  lockRegion: k => k, lockMaskFor: open => Uint8Array.from(open, value => 1 - value), lockOverlay: mask => mask,
});
const eventPoint = {x:0.5,y:0.5,r:0.25};
assert.equal(opening.lockState().ym[0],U.ymIndex(2005,8));
assert.equal(C.Tasks.anchorsOpenBy({city:opening},[eventPoint],U.ymIndex(2006,7)),false);
assert.equal(C.Tasks.anchorsOpenBy({city:opening},[eventPoint],U.ymIndex(2006,8)),true);

const taskRules = C.Tasks;
const eventFixture = { clock: { y: 2005, m: 7 }, city: opening, econ: { mode: 'free', grantQuota: () => 100 } };
const eventTasks = new taskRules();
eventTasks.generate = () => null;
eventTasks.offerMonthly = () => [];
eventTasks.evaluate = () => ({ ok: false });
opening.regionOpen[1] = 1;
opening.lockVer = 1;
const savedGate = taskRules.gate, savedPlace = taskRules.placeOf, savedEvents = C.DATA.events;
try {
  taskRules.gate = () => ({ check: () => ({ ok: true }) });
  taskRules.placeOf = () => ({ x: eventPoint.x, y: eventPoint.y });
  C.DATA.events = [{ y: 2005, m: 7, title: 'Opening test',
    task: { id: 'opening-test', type: 'connect', months: 12, anchors: [['Opening test', eventPoint.r]] } }];
  assert.equal(eventTasks.monthly(eventFixture).length, 0, 'an open cell outside the task radius does not release it early');
  assert.equal(eventTasks.issued['evw:opening-test'], U.ymIndex(2005, 7));
  eventFixture.clock.m = 8;
  opening.openRegion(0, 2005, 8);
  const [issued] = eventTasks.monthly(eventFixture);
  assert.equal(issued.type, 'issued');
  assert.equal(issued.task.anchors[0].r, eventPoint.r);
} finally {
  taskRules.gate = savedGate;
  taskRules.placeOf = savedPlace;
  C.DATA.events = savedEvents;
}
console.log('PASS monthly event release preserves the named anchor radius and waits for the opening month');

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

const gf = C.MAPS.gz;
assert.equal(C.mapIdOf('fs'), 'gz');
assert.equal(gf.difficulty, 2);
assert.ok(gf.tags.includes('双城'));
assert.equal(gf.data.juris.list.length, 2);
assert.ok(C.MAP_LIST.includes('gz'));
assert.ok(!C.MAP_LIST.includes('fs') && !C.MAP_LIST.includes('gf'));
await include('js/geo_gz.js');
Object.assign(gf.geo, C.GEOS.gz);
C.GEOS.gz = gf.geo;
C.useMap('gz');
const e = new C.Economy('challenge', 1990, 1);
e.startMonth(1990, 1);
assert.ok(e.cur.grant > 0);
assert.equal(e.cityAccounts, undefined);
const openingFunds = e.funds;
e.spendBuild({construction:40000},'test');
assert.equal(e.funds, openingFunds - 40000);
e.closeMonth();
assert.equal(e.ledger[0].construction, 40000);
C.useMap('tutorial');

const editable = M.empty(), official = M.empty(), base = M.netBase(official);
const addLine = (n,a,b,name) => {
  const line = M.newLine(n), start = M.addStation(n,...a,{size:'M',type:'underground'},city);
  const end = M.addStation(n,...b,{size:'M',type:'underground'},city);
  n.stations[start].name = name;
  M.addSegment(n,line,start,end,[],'underground');
  return {line,start,end};
};
const draftLine = addLine(editable,points[0],points[1],'Draft');
const builtLine = addLine(official,points[2],points[3],'Built');
editable.stations[draftLine.start].name = draftLine.start;
editable.lines[draftLine.line].name = draftLine.line;
editable.stations[draftLine.start].pd = { [draftLine.line]: 0.05 };
const remap = {};
assert.ok(M.rebase(editable,official,base,remap));
assert.equal(M.validate(editable),null);
assert.equal(Object.keys(editable.lines).length,2);
assert.equal(editable.stations[builtLine.start].name,'Built');
assert.equal(editable.stations[remap[draftLine.start]].name,draftLine.start);
assert.equal(editable.lines[remap[draftLine.line]].name,draftLine.line);
assert.equal(editable.stations[remap[draftLine.start]].pd[remap[draftLine.line]],0.05);
assert.equal(M.rebase(editable,official,base),0);
console.log('PASS one-time passage migration, link replay, Guangfo combined finance and draft ID collision recovery');

const crossNet = {stations: {a: {x: 0,y: 5},b: {x: 10,y: 5},c: {x: 0.7,y: 0},d: {x: 0.7,y: 10}}};
const crossLayout = {st: ['a','b','c','d'], edges: [{a: 0,b: 1,geo: 10,lines: [{lid: 'l1'}]}, {a: 2,b: 3,geo: 10,lines: [{lid: 'l2'}]}]};
const crossing = C.NetLayout.solve(crossLayout,crossNet,80);
assert.equal(crossing.size,4,'a non-transfer crossing does not add a station');
assert.ok(crossing.via.get('a|b').some(point => crossing.via.get('c|d').some(other => point[0] === other[0] && point[1] === other[1])), 'lines share the crossing even when it is near a station');
console.log('PASS non-transfer schematic crossing near a station');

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

await include('js/opsapp.js');
const F = C.Fleet, lineInfo = F.lineInfo;
try {
  const monorail = 'l1', idle = { id: 'T1', model: 'gen-a', cars: 4, line: null };
  const operating = { mapId: 'cq', clock: { y: 2015 }, econ: { costIndex: () => 1 },
    net: { lines: { l1: { id: monorail, sys: 'mono' } } }, fleet: { trains: [idle], ops: {} } };
  F.lineInfo = () => [{ peakNeed: 1, avail: 0, id: null, rt: { sys: 'mono', kmh: 60, cars: 4 } }];
  const repair = C.OpsAlerts.plan(operating, { kind: 'line', id: monorail });
  assert.equal(repair.steps[0].type, 'buy');
  assert.equal(F.model(repair.steps[0].model).sys, 'mono');
} finally { F.lineInfo = lineInfo; }
console.log('PASS overload plan skips incompatible stock and recommends a monorail train');
