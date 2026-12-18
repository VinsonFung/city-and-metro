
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
const index = await readFile(new URL('index.html', root), 'utf8');
for (const [, file, attrs] of index.matchAll(/<script src="([^"]+)"([^>]*)>/g)) {
  if (attrs.includes('application/city-metro-geo')) continue;
  await include(file);
  if (file === 'js/save.js') break;
}
const C = context.CM, M = C.Metro, U = C.U;
C.UI = function () {};
for (const file of ['settings', 'corp', 'fleet', 'agents']) await include('js/' + file + '.js');
const F = C.Fleet;
const second = [
  ['hk', 'lrt', 1984, 3], ['ld', 'lrt', 1984, 3], ['pa', 'tram', 1990, 3],
  ['sg', 'lrt', 1995, 2], ['sy', 'lrt', 1997, 3], ['tj', 'rapid', 2000, 3],
];
for (const [map, id, year, count] of second) {
  C.CFG.systems = C.MAPS[map].cfg.systems;
  assert.equal(M.sysId({}), 'metro');
  assert.equal(M.sysOpen(id, year - 1), false);
  assert.equal(M.sysOpen(id, year), true);
  assert.equal(F.MODELS.filter(m => m.maps?.includes(map) && m.sys === id).length, count);
  assert.equal(F.recommend(map, year, 80, id).sys, id);
  assert.equal(F.recommend(map, year, 80, 'metro').sys, undefined);
}
assert.equal(F.model('ld-dlr').sys, undefined, 'Legacy London train remains compatible with existing metro');
assert.equal(F.speedOpen('tj', 2018, 160, 'rapid').year, 2019);
assert.equal(F.speedOpen('tj', 2019, 160, 'rapid').ok, true);
assert.equal(F.speedOpen('tj', 2019, 140, 'metro').ok, true);
assert.equal(F.speedOpen('gz', 2004, 140).year, 2005);
assert.equal(F.speedOpen('gz', 2015, 160).year, 2016);
assert.equal(F.speedOpen('gz', 2016, 160).ok, true);

C.MAPS.tutorial.cfg.systems = C.MAPS.sg.cfg.systems;
C.useMap('tutorial');
const g = C.Game.create({ mode: 'free', tutorial: true, seed: 20000101 }), city = g.city;
let points;
for (let y = 4; y < city.H - 6 && !points; y++) for (let x = 4; x < city.W - 12 && !points; x++) {
  const row = [x, x+4, x+8].map(px => [px+.5, y+.5]);
  if (row.every(([a,b]) => M.checkSite(city,a,b,'elevated').ok) &&
      row.slice(1).every((b,i) => !M.geomFromControl([row[i],b], 'elevated', city).locked.length)) points = row;
}
assert.ok(points, 'Found three buildable stations in a straight row');
function rail(sys, type) {
  const net = M.empty(), id = M.newLine(net);
  if (sys) net.lines[id].sys = sys;
  const ids = points.map(([x,y]) => M.addStation(net,x,y,{type,size:'L'},city));
  ids.slice(1).forEach((sid,i)=>M.addSegment(net,id,ids[i],sid,[],type));
  return { net, id, ids };
}
const old = rail(null, 'elevated'), light = rail('lrt','elevated');
const oldRoute = M.compile(old.net, city).routes[0], route = M.compile(light.net,city).routes[0];
assert.ok(route.cars < oldRoute.cars && route.cap < oldRoute.cap);
assert.equal(route.dwell, C.MAPS.sg.cfg.systems.lrt.dwell);
assert.ok(M.evaluate(light.net,g.net,city,g.clock.y).byKind.construction < M.evaluate(old.net,g.net,city,g.clock.y).byKind.construction);
const wrong = rail('lrt','underground'), err = M.evaluate(wrong.net,g.net,city,g.clock.y).conflicts.filter(x=>x.type==='sys');
assert.ok(err.some(e=>e.kind==='station') && err.some(e=>e.kind==='seg'));
assert.ok(err.every(e=>e.fixes.some(f=>f.value==='elevated')));
{
  const net = M.clone(light.net), station = net.stations[light.ids[1]], lid = light.id;
  const before = M.opsKey(M.compile(net, city));
  M.setPlatOffset(station, lid, 0, 2);
  assert.ok(Math.abs(M.platSepM(station, lid, 'other') - 300) < 1e-6);
  assert.notEqual(M.opsKey(M.compile(net, city)), before);
  const same = M.xferKindOf('surface',[1,0],'surface',[1,0]);
  const separated = M.xferSep(same,170);
  assert.equal(separated.sep,2);
  assert.ok(separated.min>same.min && separated.kind!=='same');
  assert.ok(M.evaluate(net,light.net,city,g.clock.y).changed);
  const next = M.newLine(net);
  for (const seg of Object.values(net.segments)) seg.line=next;
  M.moveLevels(net,lid,next);
  assert.ok(!station.po[lid] && station.po[next][1]===1.2);
  const pts = Array.from({length:81},(_,i)=>[i,0]);
  const run = r=>M.legProfile({pts,radM:r,lenM:8000},40,1,1.15);
  const slow = run(pts.map(()=>300)), local = run(pts.map((_,i)=>i===40?300:Infinity)), straight = run(pts.map(()=>Infinity));
  assert.ok(slow.stop>local.stop && local.stop>straight.stop && slow.flow>local.flow && local.flow>straight.flow);
}
const mixed = M.clone(light.net), added = M.newLine(mixed);
M.addSegment(mixed,added,light.ids[0],light.ids[1],[],'elevated');
assert.ok(M.evaluate(mixed,g.net,city,g.clock.y).conflicts.some(x=>x.msg.includes('两种制式不能共线')));
assert.ok(M.mergeLines(mixed,light.id,added).error);
const split = M.splitLineAt(light.net,light.id,light.ids[1]);
assert.equal(light.net.lines[split.lines[0]].sys,'lrt');

const former = g.serialize();
former.meta.gameVersion = '3.0.5';
former.rulesRevision = 25;
former.net = old.net;
const body = JSON.stringify(former);
const imported = await C.Save.importText(JSON.stringify({ format:C.CFG.SAVE_FORMAT, version:C.CFG.SAVE_VERSION, body, checksum:U.fnv(body) }));
const payload = await C.Save.load(imported.slotId);
assert.ok(payload.__backupSlot);
assert.equal(JSON.parse(memory.get(C.Save.slotInfo(payload.__backupSlot).key)).body,body);
const restored = C.Game.restore(payload);
assert.equal(restored.econ.funds,former.econ.funds);
assert.deepEqual(JSON.parse(JSON.stringify(restored.clock)),JSON.parse(JSON.stringify(former.clock)));
assert.equal(restored.compiled.routes[0].sys,'metro');
assert.ok(restored.model.trafficReady());
const modern = g.serialize();
modern.net = rail('lrt', 'elevated').net;
const roundTrip = C.Game.restore(JSON.parse(JSON.stringify(modern)));
assert.equal(roundTrip.compiled.routes[0].sys,'lrt');
assert.equal(roundTrip.compiled.routes[0].cap,route.cap);

const gf=C.MAPS.gz, tj=C.MAPS.tj;
assert.equal(gf.cfg.W,330);assert.equal(gf.cfg.H,318);assert.equal(gf.cfg.ZONE,6);
assert.equal(new Set(gf.data.regions.map(r=>r.id)).size,gf.data.regions.length);
assert.equal(new Set(gf.data.facilities.map(r=>r.id)).size,gf.data.facilities.length);
assert.ok(['oldcity','guicheng','daliang','huadu_w','sanshui_e'].filter(id=>gf.data.regions.some(r=>r.id===id)).length>=4);
assert.equal(tj.data.initialNetwork.lines[0].stations.length,8);
for (const [map, region, year] of [[gf, 'ronggui', 1992], [tj, 'teda', 1992]]) {
  assert.deepEqual(Array.from(C.Traits.validate(map)), []);
  assert.equal(C.Traits.cards(map).length, 3);
  assert.ok(map.data.events.some(e => e.y === year && e.fx?.grow?.region === region));
  Object.assign(C.DATA, map.data);
  assert.ok(!C.Eras.demand(year - 1).corr.some(x => x.a === region && x.b === region));
  assert.ok(C.Eras.demand(year + 4).corr.some(x => x.a === region && x.b === region && x.f > 1));
}
assert.equal(tj.cfg.W,276); assert.equal(tj.cfg.H,160);
console.log('PASS secondary systems, costs, speed gates, platform restrictions, cross-system conflicts, v3.0.5 and modern saves, Guangfo and Tianjin registration');
