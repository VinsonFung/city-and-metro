import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Isolated solver fixtures. Use the actual worker entry and bundled WASM without touching player saves.
const root = new URL('../', import.meta.url);
let time = 0, tick = 0, workerResult;
const storage = new Map();
const scope = vm.createContext({
  console, atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  performance: { now: () => (time += tick) },
  navigator: { hardwareConcurrency: 12 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
  onmessage: null, postMessage: data => { workerResult = data; },
});
scope.window = scope;
for (const [, file] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  let source = await readFile(new URL(file, root), 'utf8');
  if (file === 'js/sim.js') source = source.replace('  CM.CarPool = CarPool;',
    '  CM.CarPool = CarPool; CM.testRoad = { carGraph, carGroupRows, carOriginRow, carTimes, carWork, carWorkerMain };');
  vm.runInContext(source, scope, { filename: file });
  if (file === 'js/save.js') break;
}
const C = scope.CM, I = C.testRoad;
const int = values => Int32Array.from(values);
const edges = [[0,1], [0,2], [1,3], [2,3], [4,5], [5,4], [5,6]];
const zones = [[0], [3], [2,4], [4], [0,4], [7], [], [6]];
const Z = zones.length;
const rowStarts = rows => {
  const result = new Int32Array(rows.length + 1);
  rows.forEach((row, i) => { result[i + 1] = result[i] + row.length; });
  return result;
};
const road = { nN: 8, nA: edges.length, arcFrom: int(edges.map(e => e[0])), arcTo: int(edges.map(e => e[1])),
  outStart: rowStarts(Array.from({ length: 8 }, (_, node) => edges.filter(e => e[0] === node))),
  outArc: int(edges.map((_, i) => i)) };
const nodes = int(zones.flat());
const rd = { start: rowStarts(zones), nodes, times: Float64Array.of(0, 0, 0.15, 0, 0, 0, 0.25, 0, 0),
  km: new Float64Array(nodes.length), zones: int(zones.flatMap((ends, i) => ends.length ? [i] : [])),
  arcKm: Float64Array.of(0.1, 0.2, 0.3, 0.8, 1.1, 1.1, 0.7) };
const G = I.carGraph({ roadData: rd, road, Z, zCx: int([0,1,2,3,4,5,6,7]), zCy: int([0,0,0,0,0,0,0,0]) });
assert.equal(G.comp[0], G.comp[3]);
assert.equal(G.comp[4], G.comp[6]);
assert.notEqual(G.comp[0], G.comp[4]);
assert.notEqual(G.comp[6], G.comp[7]);
assert.equal(I.carGraph({ roadData: rd, road, Z }), G, 'The component index follows graph reuse');

const timeByArc = new Float32Array(road.nA).fill(1);
const choices = int(zones.keys());
const blank = n => new Float32Array(n).fill(NaN);
const runRow = (graph, source, ends, W = I.carWork(graph), demand = Float32Array.from(ends, () => 3.25)) => {
  const t = blank(ends.length), k = blank(ends.length), flow = new Float32Array(graph.nA);
  I.carOriginRow(graph, I.carTimes(graph, timeByArc, W.tP), source, ends, 0, ends.length, demand, W, t, k, 0, flow);
  return { t, k, flow };
};
const scratch = I.carWork(G);
runRow(G, 4, choices, scratch);
assert.ok(scratch.dist[4] < 1, 'The previous row reached the other component');
const nothing = runRow(G, 0, int([3,5,6,7]), scratch);
assert.ok(nothing.t.every(Number.isNaN) && nothing.k.every(Number.isNaN) && nothing.flow.every(x => x === 0));
assert.ok(scratch.accN.every(x => x === 0), 'An entirely unreachable row must leave no stale flow');
assert.ok(runRow(G, 7, int([3])).t.every(Number.isNaN), 'Weak connectivity does not imply a reverse route');
assert.equal(runRow(G, 4, int([3])).t[0], 0.25, 'A multi-component origin must keep all its entrances');
const unpruned = { ...G, comp: new Int32Array(road.nN) };
const fast = I.carWork(G), slow = I.carWork(G); fast.order.fill(-1); slow.order.fill(-1);
assert.deepEqual(runRow(G, 0, int([2,3]), fast), runRow(unpruned, 0, int([2,3]), slow));
assert.ok(fast.order.filter(n => n >= 0).length < slow.order.filter(n => n >= 0).length, 'Pruning must let the search stop early');

const origins = int([0, 4, 3, 7, 6]);
const tStart = int(Array.from({ length: origins.length + 1 }, (_, i) => i * Z));
const ends = int(Array.from({ length: origins.length }, () => [...choices]).flat());
const dem = Float32Array.from(ends, d => d + 0.125);
const reference = { rowsT: blank(ends.length), rowsK: blank(ends.length), aux: new Float32Array(road.nA) };
const work = I.carWork(G), times = I.carTimes(G, timeByArc, work.tP);
for (let i = 0; i < origins.length; i++) I.carOriginRow(G, times, origins[i], ends, tStart[i], tStart[i + 1], dem, work, reference.rowsT, reference.rowsK, 0, reference.aux);
assert.ok(C.RoadKernel.module, 'The bundled WASM kernel must be available');
vm.runInContext(C.RoadKernel.worker.toString(), scope);
I.carWorkerMain();
for (const module of [null, C.RoadKernel.module]) {
  const compact = C.CarPool.payload(G);
  assert.equal(compact.nodes.BYTES_PER_ELEMENT, 2);
  assert.equal(compact.outArc.BYTES_PER_ELEMENT, 2);
  scope.onmessage({ data: { type: 'graph', G: structuredClone(compact), kernel: module } });
  const recycled = new Float32Array(G.nA).fill(99);
  const block = { type: 'block', req: 1, gid: G.id, origins, tStart, tDest: ends, dem };
  for (const data of [{ ...block, time: timeByArc }, { ...block, scratch: recycled }]) {
    scope.onmessage({ data });
    assert.equal(!!workerResult.kernel, !!module);
    if (!module && data.scratch) assert.equal(workerResult.aux, recycled);
    for (const key of Object.keys(reference)) assert.deepEqual([...workerResult[key]], [...reference[key]], key);
  }
  scope.onmessage({ data: { ...block, req: 2 } });
  assert.equal(workerResult.stale, true, 'A new request must supply its own road times');
  const slower = Float32Array.from(timeByArc, t => t * 2);
  scope.onmessage({ data: { ...block, req: 2, time: slower } });
  assert.equal(workerResult.rowsT[1], 4, 'The cached time must be replaced between requests');
}
console.log('PASS disconnected and mixed road access with exact JS, Worker and WASM times, distances and flows');

// Far suburbs sharing an origin tree must return the same distances and flows
// in the browser worker and main-thread paths, including a member-to-centre-only block.
for (const short of [false, true]) {
  const dests = short ? int([0]) : int([1,3,0,2,3]), starts = short ? int([0,0,1]) : int([0,2,5]);
  const os = int([0,1]), demand = new Float32Array(dests.length).fill(1);
  const expected = { rowsT: blank(dests.length), rowsK: blank(dests.length), aux: new Float32Array(road.nA) };
  I.carGroupRows(G,times,os,0,2,i=>[starts[i],starts[i+1],0],dests,demand,I.carWork(G),expected.rowsT,expected.rowsK,expected.aux);
  assert.ok(expected.rowsT[starts[1]] > 0 && expected.rowsK[starts[1]] > 0);
  scope.onmessage({data:{type:'graph',G:structuredClone(G),kernel:C.RoadKernel.module}});
  scope.onmessage({data:{type:'block',req:3,gid:G.id,time:timeByArc,origins:os,tDest:dests,tStart:starts,dem:demand,share:Uint8Array.of(0,1)}});
  for (const key of Object.keys(expected)) assert.deepEqual([...workerResult[key]],[...expected[key]],key);
}
console.log('PASS grouped suburban routes and distances to the representative zone');
const pool = C.CarPool;
const posts = [];
const slots = extra => Array.from({ length: 8 }, (_, i) => ({ n: 0, fastOnly: extra && i === 7, w: { postMessage: msg => { if (msg.type === 'block') posts.push({ i, time: msg.time, block: msg.b }); } } }));
const blocks = Array.from({ length: 16 }, () => ({ origins: int([0]), tStart: int([0, 1]), tDest: int([1]), dem: Float32Array.of(1) }));
const checkSlots = (game, loading, interacting, expected, extra = false) => {
  C.game = game; C.isLoading = () => loading; C.R = { interacting };
  pool.list = slots(extra); pool.queue.length = 0; pool.reqs.clear(); posts.length = 0;
  pool.submit(G, timeByArc, blocks, () => true);
  assert.equal(new Set(posts.map(post => post.i)).size, expected);
  const depth = C.frameBudget && interacting && !loading && game && !game.jumping ? 1 : 2;
  assert.equal(posts.length, expected * depth);
  for (let i = 0; i < expected; i++) assert.equal(posts.filter(post => post.i === i && post.time).length, 1);
};
checkSlots({}, false, false, 6);
C.frameBudget = { workerSpare: 32 };
checkSlots({}, false, false, 8);
checkSlots({}, false, true, 2);
C.frameBudget = { workerPressure: 2 };
checkSlots({}, false, false, 4);
checkSlots({ speed: 0 }, false, false, 8);
checkSlots({ speed: 0 }, false, true, 2);
checkSlots({}, false, true, 2);
checkSlots({ jumping: true }, false, true, 8);
C.frameBudget = null;
checkSlots({}, false, true, 4);
checkSlots({ jumping: true }, false, true, 8, true);
checkSlots({}, true, true, 8, true);
checkSlots({}, true, true, 8);
checkSlots(null, false, false, 8);
// An actual search shared by three origins counts once. On a large network,
// avoid issuing a second block to a busy slot when the queue is nearly empty.
pool.list = slots(false).slice(0,2); posts.length = 0; pool.reqs.clear();
const tail = [ { ...blocks[0], origins:int([0,1,2]), share:Uint8Array.of(0,1,1), tDest:int([1,2,3,4]) },
  { ...blocks[1], origins:int([0,1]), tDest:int([1,2]) }, blocks[2] ];
const more = { ...G, nN:5000, id:'tail' };
const endReq = pool.submit(more, timeByArc, tail, () => true);
assert.deepEqual(posts.map(x=>x.block),[1,0]);
assert.equal(pool.queue.length,1);
pool.list[0].n=0; pool.pump();
assert.equal(posts.at(-1).block,2);
assert.equal(endReq.res.length,3);
pool.recycle(new Float32Array(more.nA));
assert.equal(pool.spare.length,1);
for (const count of [32768,32769,65536,65537]) {
  const high = int([count-1]);
  const input = {...G,id:count,nN:count,nA:count,nodes:high,arcTo:high,arcFrom:high,outArc:high,csrTo:high};
  const packed = pool.payload(input), work=I.carWork(packed);
  assert.equal(pool.spare.length,0);
  for (const name of ['nodes','arcTo','arcFrom','outArc','csrTo']) {
    assert.equal(packed[name][0],count-1);
    assert.equal(packed[name].BYTES_PER_ELEMENT,count<=65536?2:4);
  }
  work.order[0]=-1; work.order[1]=work.heapV[1]=count-1;
  assert.equal(work.order[0],-1);
  assert.equal(work.order[1],count-1);
  assert.equal(work.heapV[1],count-1);
}
console.log('PASS shared-origin scheduling, queue tail, graph changes and 16-bit capacity limits');
C.game = null; C.R = null; pool.list = null; pool.queue.length = 0; pool.reqs.clear();
scope.Blob = class {};
scope.URL = { createObjectURL: () => 'blob:road-worker-test', revokeObjectURL: () => {} };
scope.Worker = class { terminate() {} };
scope.navigator.hardwareConcurrency = 20;
scope.navigator.deviceMemory = 8;
C.game = { jumping: true, model: { net: { N: 80 } } };
assert.equal(pool.ready(), true);
assert.equal(pool.list.length, 11, 'A large desktop may borrow idle cores during a jump');
delete C.game.jumping;
assert.equal(pool.ready(), true);
assert.equal(pool.list.length, 8, 'Return the extra threads when live simulation resumes');
assert.equal(pool.release(), true);
scope.matchMedia = () => ({ matches: true });
C.game.jumping = true;
assert.equal(pool.ready(), true);
assert.equal(pool.list.length, 7, 'High memory touch devices may expand during a jump');
pool.list[6].n = 1;
C.game.jumping = false;
assert(pool.ready());
assert.equal(pool.list.length, 7, 'Do not drop a busy worker');
pool.list[6].n = 0;
assert(pool.ready());
assert.equal(pool.list.length, 4, 'Release extras after returning to live play');
C.game.pending = {};
assert(pool.ready());
assert.equal(pool.list.length, 7, 'An idle month end can borrow the same workers as a jump');
C.R = { interacting: true };
assert(pool.ready());
assert.equal(pool.list.length, 4, 'Do not expand the monthly solver during a drag');
C.R = null;
delete C.game.pending;
assert(pool.release());
C.game.jumping = true;
scope.navigator.hardwareConcurrency = 8;
assert(pool.ready());
assert.equal(pool.list.length, 4);
assert(pool.release());
delete scope.navigator.deviceMemory;
assert(pool.ready());
assert.equal(pool.list.length, 2, 'Missing memory hints keep touch WebViews conservative');
assert.equal(pool.release(), true);
scope.navigator.deviceMemory = 2;
assert.equal(pool.ready(), true);
assert.equal(pool.list.length, 1, 'Low-memory devices do not spawn extra workers');
assert.equal(pool.release(), true);
C.game = null;
delete scope.Worker;

console.log('PASS session, drag, loading and fast-forward worker budgets');

C.useMap('tutorial');
const makeCity = () => { const c = new C.City(); c.generate(20000101, 2000, { deferGraphs: true }); return c; };
const whole = makeCity(), sliced = makeCity();
whole.buildGraphs();
tick = 9;
let yields = 0;
for (const _ of sliced.buildGraphsGen()) {
  yields++;
  assert.equal(sliced.walk, undefined, 'Do not publish a partial walking graph');
  assert.equal(sliced.car, undefined, 'Do not publish a partial car graph');
}
assert.ok(yields > 4, 'Graph building should yield inside phases when over budget');
assert.deepEqual(sliced.walk, whole.walk);
assert.deepEqual(sliced.car, whole.car);
const model = new C.Model(sliced, { deferDemand: true });
const group = model.zoneCells[0], zoned = sliced.regions.length;
sliced.regions.push({ empty: true });
const opened = new Uint8Array(zoned + 1); opened.set(sliced.regionOpen); sliced.regionOpen = opened;
for (const c of group) { sliced.region[c] = zoned; sliced.lu[c] = C.LU.HILL; sliced.pop[c] = 0; sliced.jobs[c] = 0; sliced.landFrac[c] = 1; }
model.buildZones();
assert.equal(model.zA[3 * model.Z], 0, 'Closed vacant land must produce no synthetic leisure demand');
opened[zoned] = 1;
sliced.pop[group[0]] = 100;
model.buildZones();
assert.equal(model.zPop[0], 100, 'Previously vacant districts contribute again once open');
assert.ok(model.zA[3 * model.Z] > 0);
tick = 0; model.buildDemand();
const baseline = JSON.stringify(model.od);
tick = 9; yields = 0;
for (const _ of model.buildDemandGen()) yields++;
assert.ok(yields > model.Z / 16, 'Slow demand generation should yield more frequently');
assert.equal(JSON.stringify(model.od), baseline, 'Slicing must preserve demand and the skim fingerprint');
console.log('PASS closed/open vacant land demand and time-sliced graph and OD equivalence');

// Exercise the production Worker source and transfer semantics in an isolated VM.
let demandSource, demandFault = '', demandBlocks = 0;
scope.structuredClone = structuredClone;
scope.Blob = class { constructor(parts) { demandSource = parts.join(''); } };
scope.Worker = class {
  constructor() {
    this.workerScope = vm.createContext({ onmessage: null, postMessage: (data, transfer) => {
      const message = structuredClone(data, { transfer });
      queueMicrotask(() => { if (!this.closed) this.onmessage({ data: message }); });
    } });
    vm.runInContext(demandSource, this.workerScope);
  }
  postMessage(data) {
    const message = structuredClone(data);
    queueMicrotask(() => {
      if (this.closed) return;
      if (message.type === 'block') {
        demandBlocks++;
        if (demandFault === 'message') { this.onmessageerror(); return; }
        if (demandFault === 'hang') return;
      }
      this.workerScope.onmessage({ data: message });
    });
  }
  terminate() { this.closed = true; }
};
scope.matchMedia = () => ({ matches: false });
scope.navigator.deviceMemory = 8;
tick = 0;
model.zJobs.fill(200);
for (let z = 0; z < model.Z; z++) model.zPop[z] = z % 4 ? 400 + z * 3.01 : 0;
model.buildDemand();
const syncDemand = JSON.stringify(model.od);
const drainDemand = async (gen) => {
  for (const result of gen) if (result === C.SIM_WAIT) await new Promise(setImmediate);
};
const demandPool = C.DemandPool, cancelled = model.buildDemandGen();
let enteredWorker = false;
for (const value of cancelled) {
  if (value === C.SIM_WAIT) { enteredWorker = true; break; } // Iteration cancellation closes the generator.
}
assert.ok(enteredWorker);
assert.equal(demandPool.requests.size, 0);
assert.equal(demandPool.list, null);
await drainDemand(model.buildDemandGen());
assert.ok(demandBlocks > 1);
assert.equal(JSON.stringify(model.od), syncDemand, 'Worker OD fingerprint and Float64 totals must match exactly');

demandFault = 'hang';
const timeout = model.buildDemandGen();
let step;
do { step = timeout.next(); } while (!step.done && step.value !== C.SIM_WAIT);
assert.equal(step.value, C.SIM_WAIT);
await new Promise(setImmediate);
time += 30001;
await drainDemand(timeout);
assert.equal(demandPool.off, true);
assert.equal(JSON.stringify(model.od), syncDemand, 'Timeout must rebuild the same demand on the main thread');

demandFault = 'message';
demandPool.off = false;
await drainDemand(model.buildDemandGen());
assert.equal(demandPool.off, true);
assert.equal(JSON.stringify(model.od), syncDemand, 'Worker message failure must also fall back deterministically');
delete scope.Worker;
console.log('PASS demand Worker equality, cancellation, silent timeout and message-error fallback');

tick = 0;
const game = C.Game.create({ mode: 'challenge', tutorial: true, seed: 20000101 });
const saved = JSON.parse(JSON.stringify(game.serialize()));
saved.rulesRevision = 20;
const body = JSON.stringify(saved);
const raw = JSON.stringify({ format: C.CFG.SAVE_FORMAT, version: C.CFG.SAVE_VERSION,
  gameVersion: C.CFG.GAME_VERSION, savedAt: Date.now(), body, checksum: C.U.fnv(body) });
const imported = await C.Save.importText(raw);
assert.ok(imported.slotId, 'Could not import the revision 20 fixture');
const loaded = await C.Save.load(imported.slotId);
assert.ok(loaded.__backupSlot, 'Previous rule revision should get an original backup');
assert.equal(JSON.parse(storage.get(C.Save.slotInfo(loaded.__backupSlot).key)).body, body);
const restored = C.Game.restore(loaded);
assert.equal(restored.ym(), game.ym());
assert.equal(restored.econ.funds, game.econ.funds);
assert.equal(JSON.stringify(restored.econ.ledger), JSON.stringify(game.econ.ledger));
assert.equal(JSON.stringify(restored.net), JSON.stringify(game.net));
assert.ok(restored.model.trafficReady());
const missingMinute = JSON.parse(body);
delete missingMinute.clock.minute;
const dateOnly = C.Game.restore(missingMinute);
assert.equal(dateOnly.clock.minute, C.CFG.START.minute);
assert.equal(dateOnly.clock.d, saved.clock.d);
assert.equal(dateOnly.econ.funds, saved.econ.funds);
console.log('PASS revision 20 save backup, traffic recomputation, date-only recovery and unchanged accounts on restore');

C.UI = function () {};
for (const file of ['js/folks.js', 'js/voices.js']) {
  vm.runInContext(await readFile(new URL(file, root), 'utf8'), scope, { filename: file });
}
const legacy = JSON.parse(JSON.stringify(game.serialize()));
legacy.meta.gameId += '-stories';
legacy.meta.gameVersion = '3.0.2';
legacy.rulesRevision = 24;
delete legacy.tutorial;
const legacyYm = C.U.ymIndex(legacy.clock.y, legacy.clock.m);
const home = { x: 12, y: 12, name: '旧城' }, dest = { x: 15, y: 14, name: '市中心' };
legacy.folks = {
  v: 1, ym0: legacyYm, seen: legacyYm, seq: 2, netVersion: 0,
  list: [
    { id: 'f5', rid: 'office', role: '上班族', nick: '旧城上班族', kind: 'work', since: legacyYm, home, dest,
      car: true, handle: '@life_1001', hist: [], cur: { ym: legacyYm, mode: 'car', min: 15 }, netV: 0 },
    { id: 'f6', rid: 'rider', role: '外卖小哥', nick: '旧城外卖小哥', kind: 'courier', since: legacyYm,
      home, dest, handle: '@life_1002', hist: [], cur: null, netV: 0 },
  ],
  log: [{ id: 2, fid: 'f6', ym: legacyYm, text: '我住在旧城，每天走路去市中心一带接单，单程 15 分钟。' }],
};
const deferredStories = { netVersion: 0 };
// 模拟新版市民模块被旧版读档流程调用：存档日期随后才恢复。
C.Folks.restore(deferredStories, legacy.folks);
assert.equal(deferredStories.folks.era, undefined);
assert.equal(C.Folks.byId(deferredStories, 'f6').role, '外卖小哥');
deferredStories.clock = legacy.clock;
assert.equal(C.Folks.ensure(deferredStories).era, 1);
assert.equal(C.Folks.byId(deferredStories, 'f6').role, '快递员');
assert.equal(C.Folks.byId(deferredStories, 'f5').netV, 0);

const legacyBody = JSON.stringify(legacy);
const legacyFile = JSON.stringify({ format: C.CFG.SAVE_FORMAT, version: C.CFG.SAVE_VERSION,
  gameVersion: '3.0.2', savedAt: Date.now(), body: legacyBody, checksum: C.U.fnv(legacyBody) });
const legacySlot = await C.Save.importText(legacyFile);
assert.ok(legacySlot.slotId);
const legacyStored = storage.get(C.Save.slotInfo(legacySlot.slotId).key);
assert.ok(JSON.parse(legacyStored).body === legacyBody, 'Import must preserve the legacy payload');
const legacyData = await C.Save.load(legacySlot.slotId);
const legacyGame = C.Game.restore(legacyData);
assert.equal(JSON.stringify(legacyGame.clock), JSON.stringify(legacy.clock));
assert.equal(legacyGame.econ.funds, legacy.econ.funds);
assert.equal(JSON.stringify(legacyGame.net), JSON.stringify(legacy.net));
assert.equal(legacyGame.folks.era, 1);
assert.equal(C.Folks.byId(legacyGame, 'f6').role, '快递员');
assert.equal(C.Folks.byId(legacyGame, 'f5').cur.mode, 'car');
assert.equal(legacyGame.folks.log[0].text, legacy.folks.log[0].text);
assert.deepEqual(JSON.parse(JSON.stringify(legacyData.folks)), legacy.folks);
assert.ok(legacyData.__backupSlot);
assert.ok(storage.get(C.Save.slotInfo(legacyData.__backupSlot).key) === legacyStored, 'The backup must retain the saved bytes');
assert.ok(legacyGame.startJump(1));
for (let i = 0; legacyGame.jumping && i < 5000; i++) legacyGame.stepJump();
assert.equal(legacyGame.settlementError, undefined);
assert.equal(legacyGame.ym(), legacyYm + 1);
const savedAgain = await C.Save.save(legacyGame, 'manual');
assert.ok(savedAgain.ok);
const loadedAgain = C.Game.restore(await C.Save.load(savedAgain.slotId));
assert.equal(loadedAgain.ym(), legacyGame.ym());
assert.equal(loadedAgain.econ.funds, legacyGame.econ.funds);
assert.equal(loadedAgain.folks.era, 1);
console.log('PASS v3.0.2 save with a driving citizen and archived posts opens, advances and saves again');

// Repair the month header or a missing working month from an otherwise readable save.
const damaged = JSON.parse(JSON.stringify(game.serialize()));
const originalGrant = damaged.econ.cur.grant;
const originalFunds = damaged.econ.funds;
const originalHistory = JSON.stringify(damaged.econ.ledger);
delete damaged.econ.cur.y;
const stampedMonth = C.Game.restore(JSON.parse(JSON.stringify(damaged)));
assert.equal(stampedMonth.econ.cur.y, stampedMonth.clock.y);
assert.equal(stampedMonth.econ.cur.grant, originalGrant);
assert.equal(stampedMonth.econ.funds, originalFunds);
assert.equal(JSON.stringify(stampedMonth.econ.ledger), originalHistory);

damaged.clock.d = 2;
delete damaged.econ.cur;
const damagedBody = JSON.stringify(damaged);
const damagedSlot = await C.Save.importText(JSON.stringify({ format: C.CFG.SAVE_FORMAT, version: C.CFG.SAVE_VERSION,
  savedAt: Date.now(), body: damagedBody, checksum: C.U.fnv(damagedBody) }));
const damagedLoaded = await C.Save.load(damagedSlot.slotId);
assert.ok(damagedLoaded.__backupSlot && damagedLoaded.__saveRepair.ledger);
const repaired = C.Game.restore(damagedLoaded);
assert.equal(repaired.clock.d, 2);
assert.equal(repaired.econ.cur.days, 1);
assert.equal(repaired.econ.cur.grant, originalGrant);
assert.equal(repaired.econ.funds, originalFunds);
assert.equal(JSON.stringify(repaired.econ.ledger), originalHistory);
assert.match(repaired.upgradeNote, /当月账本/);
const repairedSaved = await C.Save.save(repaired, 'manual');
assert.ok(repairedSaved.ok);
const repairedAgain = C.Game.restore(await C.Save.load(repairedSaved.slotId));
assert.equal(repairedAgain.econ.funds, repaired.econ.funds);
assert.equal(repairedAgain.econ.cur.grant, repaired.econ.cur.grant);
console.log('PASS recover an incomplete ledger without changing the balance, double-paying grants or discarding original bytes');
