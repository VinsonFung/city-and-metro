import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
let clockOffset = 0;
const deliveries = [];
class TestChannel {
  port1 = {};
  port2 = { postMessage: data => deliveries.push(() => this.port1.onmessage({ data })) };
}
const sandbox = vm.createContext({
  MessageChannel: TestChannel,
  console, performance: { now: () => performance.now() + clockOffset },
  atob, btoa, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  navigator: { hardwareConcurrency: 4 }, matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null },
});
sandbox.window = sandbox;
for (const [, file] of (await readFile(new URL('index.html', root), 'utf8')).matchAll(/<script src="([^"]+)"/g)) {
  await vm.runInContext(await readFile(new URL(file, root), 'utf8'), sandbox, { filename: file });
  if (file === 'js/save.js') break;
}
const C = sandbox.CM;
C.useMap('tutorial');
const makeGame = () => C.Game.create({ mode: 'challenge', tutorial: true, seed: 20000101 });
// One slice lost during a WebView freeze must resume once. Its late message must not
// run the next slice, even if that slice has already been queued.
const resumed = makeGame();
assert.ok(resumed.startJump(1));
const jump = resumed.jumping;
let slices = 0;
jump.gen = (function* () {
  for (let n = 0; n < 2; n++) {
    slices++;
    clockOffset += 1000;
    yield;
  }
  [resumed.clock.y, resumed.clock.m, resumed.clock.d] = jump.target;
})();
resumed.stepJump();
assert.equal(slices,1);
const delayed = deliveries.shift();
assert.equal(typeof delayed, 'function');
await new Promise(resolve => setTimeout(resolve, 550));
assert.equal(slices,2);
assert.equal(deliveries.length,1);
delayed();
assert.equal(resumed.jumping,jump);
deliveries.shift()();
assert.equal(resumed.jumping,null);
assert.equal(resumed.settlementError,undefined);
console.log('PASS lost time slice resumes once, late callback cannot steal the next one');
const clockEnd = 1440 - 0.001;
const warming = makeGame(), trafficReady = warming.model.trafficReady.bind(warming.model);
let ready = false, liveSteps = 0;
warming.model.trafficReady = () => ready && trafficReady();
warming.model.step = () => liveSteps++;
warming.setSpeed(1);
const opening = warming.clock.minute;
warming.update(0.05);
assert.ok(warming.clock.minute > opening, 'Play advances before the traffic solve finishes');
warming.clock.minute = clockEnd;
warming.update(0.05);
const midnight = warming.clock.minute;
warming.update(0.05);
assert.ok(warming.clockWaitingForTraffic() && warming.clock.minute === midnight && midnight < 1440);
assert.equal(warming.clock.d, 1);
assert.equal(warming.econ.cur.days, 0);
assert.equal(liveSteps, 3, 'Live traffic must keep solving while the clock waits at midnight');
ready = true;
warming.update(0.05);
assert.equal(warming.clock.d, 2);
assert.equal(warming.econ.cur.days, 1);
assert.ok(!warming.pending && !warming.clockWaitingForTraffic());
console.log('PASS live playback starts while traffic warms and bills the day once when data is ready');

const g = makeGame();
const endDay = g.endDay;
let attempts = 0, days = 0;
g.on('day', () => days++);
g.endDay = function () {
  const crossed = endDay.call(this);
  if (++attempts === 1) throw Error('Fault after ordinary daily billing');
  return crossed;
};
g.clock.minute = clockEnd;
g.setSpeed(1);
g.update(0.01);
assert.equal(attempts, 2);
assert.equal(days, 1);
assert.equal(g.clock.d, 2);
assert.equal(g.econ.cur.days, 1);
assert.equal(g.settlementError, undefined);

const month = g.monthGen;
let months = 0, monthAttempts = 0;
g.on('month', () => months++);
g.monthGen = function* () {
  const complete = yield* month.call(this);
  if (++monthAttempts === 1) throw Error('Fault after ordinary monthly billing');
  return complete;
};
const y = g.clock.y, m = g.clock.m;
g.clock.d = C.U.daysInMonth(y, m);
g.econ.cur.days = g.clock.d - 1;
g.clock.minute = clockEnd;
g.update(0.01);
assert.throws(() => g.serialize(), /正在进行月度结算/);
for (let i = 0; g.pending && i < 5000; i++) g.update(0);
assert.ok(!g.pending && !g.settlementError, g.settlementError?.stack);
assert.equal(monthAttempts, 2);
assert.equal(months, 1);
assert.equal(g.econ.ledger.length, 1);
assert.equal(g.econ.ledger[0].days, C.U.daysInMonth(y, m));
assert.equal(g.clock.d, 1);
assert.equal(g.econ.cur.days, 0);
assert.ok(g.econ.cur.grant > 0 && g.speed === 1);
assert.ok(C.Economy.isConsistent(g.econ));
console.log('PASS normal clock retries both daily and monthly charges while preserving speed and save safety');

const paused = makeGame();
const realMonthly = paused.monthGen;
let pauseAttempts = 0;
paused.monthGen = function* () {
  if (++pauseAttempts === 1) {
    yield;
    throw Error('Fault after pause during monthly billing');
  }
  return yield* realMonthly.call(this);
};
paused.clock.d = C.U.daysInMonth(paused.clock.y, paused.clock.m);
paused.econ.cur.days = paused.clock.d - 1;
paused.clock.minute = clockEnd;
paused.setSpeed(1);
paused.update(0.05);
assert.ok(paused.pending);
paused.setSpeed(0);
for (let i = 0; paused.pending && i < 5000; i++) paused.update(0);
assert.ok(!paused.pending && !paused.settlementError);
assert.equal(pauseAttempts, 2);
assert.equal(paused.econ.ledger.length, 1);
assert.equal(paused.speed, 0, 'A rollback must preserve the player pause');
const pausedMinute = paused.clock.minute;
paused.update(0.05);
assert.equal(paused.clock.minute, pausedMinute);
assert.doesNotThrow(() => paused.serialize());
console.log('PASS pausing during a monthly settlement survives the automatic retry and preserves a complete save');

const loss = makeGame();
loss.econ.spend('ops', loss.econ.funds + 1e9);
let failed, report;
loss.on('failed', result => { failed = result; });
loss.on('jumpDone', result => { report = result; });
const start = loss.ym();
assert.ok(loss.startJump(12));
for (let i = 0; loss.jumping && i < 5000; i++) loss.stepJump();
assert.ok(failed?.reasons.length && report?.failed === failed);
assert.equal(loss.ym(), start + 1);
assert.equal(loss.econ.ledger.length, 1);
assert.ok(!loss.settlementError);
console.log('PASS true challenge loss finishes its month and ends the jump under the game rules');

const pool = C.CarPool;
const savedPool = { ready: pool.ready, submit: pool.submit, off: pool.off, list: pool.list, why: pool.why };
try {
  const stalled = makeGame();
  stalled.model.setNetwork(stalled.compiled);
  assert.ok(!stalled.model.trafficReady());
  pool.off = false;
  pool.list = [];
  pool.ready = () => !pool.off;
  pool.submit = (_graph, _times, blocks) => {
    const req = { id: ++pool.rseq, remaining: 1, failed: false, res: new Array(blocks.length) };
    pool.reqs.set(req.id, req);
    return req;
  };
  const solve = stalled.ensureSettlementTraffic();
  let next;
  for (let i = 0; i < 20000; i++) {
    next = solve.next();
    if (next.done) break;
    if (next.value === C.SIM_WAIT) clockOffset += 31000;
  }
  assert.ok(next?.done && stalled.model.trafficReady());
  assert.ok(pool.off && /长时间未返回结果/.test(pool.why));
  assert.equal(pool.reqs.size, 0);
  assert.equal(stalled.econ.cur.days, 0);
  console.log('PASS silent worker timeout falls back to main-thread traffic without billing prematurely');
} finally {
  Object.assign(pool, savedPool);
}

const damaged = makeGame(), previousModel = damaged.model;
previousModel.setNetwork(damaged.compiled);
let partialCalls = 0;
previousModel.solveGen = function* () {
  partialCalls++;
  this.fn = null;
  throw Error('Fault leaves the traffic model partially refreshed');
};
const oldYear = damaged.clock.y, oldMonth = damaged.clock.m;
const co = damaged.ensureSettlementTraffic();
for (let r = co.next(); !r.done; r = co.next()) {}
assert.equal(partialCalls, 1, 'Recovery should discard the partial model');
assert.notEqual(damaged.model, previousModel);
assert.ok(previousModel.retired && damaged.model.trafficReady());
assert.equal(damaged.econ.cur.days, 0);
assert.equal(damaged.clock.y, oldYear);
assert.equal(damaged.clock.m, oldMonth);
console.log('PASS a partial traffic failure is rebuilt before any day is billed');


const stranded = makeGame(), openModel = stranded.model;
const from = stranded.ym(), before = stranded.econ.funds, refreshCity = C.Model.prototype.refreshCityGen;
openModel.setNetwork(stranded.compiled);
openModel.solveGen = function* () { throw Error('Fault in live traffic'); };
let rebuilds = 0;
C.Model.prototype.refreshCityGen = function* (...args) {
  if (++rebuilds === 1) throw Error('Fault while rebuilding traffic');
  return yield* refreshCity.apply(this, args);
};
try {
  assert.ok(stranded.startJump(1));
  for (let i = 0; stranded.jumping && i < 5000; i++) stranded.stepJump();
  assert.match(stranded.settlementError?.message, /while rebuilding traffic/);
  assert.equal(stranded.model, openModel);
  assert.ok(!openModel.retired && stranded._settlementTrafficNeedsRebuild);
  assert.equal(stranded.ym(), from);
  assert.equal(stranded.serialize().econ.funds, before);
  stranded.retrySettlement();
  for (let i = 0; stranded.jumping && i < 5000; i++) stranded.stepJump();
  assert.ok(!stranded.settlementError && stranded.model.trafficReady());
  assert.equal(stranded.ym(), from + 1);
  assert.equal(stranded.econ.ledger.length, 1);
  assert.ok(stranded.econ.cur.grant > 0);
  console.log('PASS failed traffic rebuild leaves a saveable date and retries the original jump once');
} finally {
  C.Model.prototype.refreshCityGen = refreshCity;
}

const boundary = makeGame();
boundary.clock.d = C.U.daysInMonth(boundary.clock.y, boundary.clock.m);
boundary.econ.cur.days = boundary.clock.d - 1;
assert.equal(boundary.endDay(), true);
const input = JSON.parse(JSON.stringify(boundary.serialize()));
const archived = JSON.stringify(input), balance = input.econ.funds;
const restored = C.Game.restore(input);
assert.equal(restored.clock.d, 1);
assert.equal(restored.econ.cur.m, restored.clock.m, 'Legacy closed opening must not keep billing into the old month');
assert.equal(restored.econ.cur.y, restored.clock.y);
assert.equal(restored.econ.cur.days, 0);
assert.equal(restored.econ.cur.closed, undefined);
assert.equal(restored.econ.ledger.length, 1);
assert.ok(restored.econ.cur.grant > 0 && Math.abs(restored.econ.funds - balance - restored.econ.cur.grant) < 1e-6);
assert.equal(JSON.stringify(restored.econ.ledger[0]), JSON.stringify(JSON.parse(archived).econ.ledger[0]));
const second = C.Game.restore(JSON.parse(JSON.stringify(restored.serialize())));
assert.equal(second.econ.funds, restored.econ.funds);
assert.equal(second.econ.flow.filter(r => r.kind === 'grant' && r.y === second.clock.y && r.m === second.clock.m).length,
  restored.econ.flow.filter(r => r.kind === 'grant' && r.y === restored.clock.y && r.m === restored.clock.m).length);
assert.ok(second.startJump(1));
for (let i = 0; second.jumping && i < 5000; i++) second.stepJump();
assert.equal(second.settlementError, undefined);
assert.equal(second.ym(), restored.ym() + 1);
assert.equal(second.econ.ledger.length, 2);
assert.ok(C.Economy.isConsistent(restored.econ));
console.log('PASS a closed legacy opening restores the missing month and grant once and advances normally');

// A year jump may group minor refreshes, but it must still post every monthly grant.
C.UI = { fareText: () => '' };
const annual = makeGame();
const solves = [];
annual.tasks.active = [];
annual.tasks.monthly = () => [];
annual.trafficDue = () => true;
const solveAnnual = annual.model.solveGen;
annual.model.solveGen = function* (rounds, dayTypes) {
  solves.push(dayTypes?.[0] || 'full');
  yield* solveAnnual.call(this, rounds, dayTypes);
};
assert.ok(annual.startJump(12));
for (const _ of annual.jumping.gen) { /* Drain the standard settlement generator. */ }
assert.deepEqual([annual.clock.y, annual.clock.m, annual.clock.d], [2001, 1, 1]);
assert.equal(annual.econ.ledger.filter(m => m.closed && m.grant > 0).length, 12);
assert.ok(annual.econ.ledger.every(m => Number.isFinite(m.fare) && Number.isFinite(m.ops)));
assert.ok(annual.model.trafficReady());
assert.ok(solves.includes('wd') && solves.length < 12);
assert.equal(solves.at(-1), 'full');
assert.ok(C.Economy.isConsistent(annual.econ));
console.log('PASS 12-month jump groups traffic refreshes, finishes all periods and posts every grant');
