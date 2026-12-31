// node scripts/test-economy-integrity.mjs — 不读取本机存储或联网。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const ctx = vm.createContext({ console, performance });
ctx.window = ctx;
const load = k => vm.runInContext(readFileSync(new URL('../js/' + k + '.js', import.meta.url), 'utf8'), ctx);
load('util');
load('config');
const CM = ctx.CM;
CM.DATA = { city: '测试' };
load('economy');
const E = CM.Economy;
const create = (mode = 'challenge') => new E(mode, 2000, 1);
const copy = o => JSON.parse(JSON.stringify(o));
const reload = e => E.restore(copy(e.serialize()), { y: 2000, m: 1, d: 1 });
const day = { ready: true, commute: 40, coverage: 0, cong: 1.25, metro: 0, avgFare: 0, crowdShare: 0, metroShare: 0.1 };
const sample = e => [e.funds, e.capex, e.sat, e.canAffordBuild(e.funds + 100), e.grantFor(2000, 2)];
const normal = create(), changed = create();
const g = CM.game = { econ: changed };
E.bindGame(g);
g.econ.funds += 1000;
g.econ.sat = 100;
g.econ.capex = 5000;
g.econ = normal;
assert.equal(g.econ, changed);
assert.deepEqual(sample(changed), sample(normal));
for (const e of [normal, changed]) e.updateSatisfaction(day, null, 2000, 2);
assert.deepEqual(sample(changed), sample(normal));
assert.deepEqual(sample(reload(changed)), sample(reload(normal)));
assert.equal(E.isConsistent(reload(changed)), false);
assert.equal(E.isConsistent(normal), true);
assert.equal(normal.serialize().rankBlocked, undefined);
console.log('PASS protected balances, satisfaction, next grant and save round trip');

const old = copy(create().serialize());
delete old.capex;
delete old.cur.fleetSale;
old.funds = -234.56;
old.sat = 100;
const legacy = E.restore(old);
assert.equal(legacy.funds, -234.56);
assert.equal(legacy.sat, 100);
legacy.updateSatisfaction(day, null, 2000, 1, { protect: true });
assert.equal(legacy.sat, 100);
legacy.income('reward', 1e9);
legacy.spend('ops', 47.5);
legacy.income('fleetSale', 100);
assert.ok(E.isConsistent(legacy) && E.isConsistent(reload(legacy)));
const free = create('free');
free.spendBuild({ construction: 120 });
free.income('fare', 500);
assert.ok(free.funds === 0 && E.isConsistent(free));
console.log('PASS legacy offsets, missing keys, protected month, high income and free mode');

const e = create();
e.startMonth(2000, 1);
const bond = e.issueBond('local', 3, 500, { y: 2000, m: 1, d: 1 });
assert.ok(bond.ok, bond.error);
assert.equal(e.capex, 500);
const before = e.funds;
e.spendBuild({ construction: 450, upgrade: 51, demolition: 1, relocation: 2 });
assert.equal(e.capex, 0);
assert.equal(e.funds, before - 4);
for (let i = 0; i < 48; i++) {
  const year = 2000 + Math.floor(i / 12), month = i % 12 + 1;
  if (i) e.startMonth(year, month);
  e.serviceDebt(year, month);
  for (const k of ['fare', 'commerce', 'ppp', 'fleetSale']) e.income(k, i + 0.3);
  for (const k of ['ops', 'todCost', 'pppOut']) e.spend(k, 100.207 + i);
  e.updateSatisfaction(day, null, year, month);
  e.closeMonth();
  assert.ok(E.isConsistent(e) && E.isConsistent(reload(e)));
}
assert.equal(e.debtTotal(), 0);
const bad = create();
bad.cur.fare += 100;
assert.equal(E.isConsistent(bad), false);
assert.equal(E.isConsistent(reload(bad)), false);
console.log('PASS 48 settlements, grants, special funds, construction, principal and interest, discrepancy');

const point = {}, account = create();
const saved = sample(account);
account.captureBalances(point);
account.spend('ops', 33);
const cur = account.cur;
account.openMonth(2000, 2);
account.updateSatisfaction(day, null, 2000, 2);
account.recoverBalances(point);
account.cur = { ...cur, ops: 0 };
assert.deepEqual(sample(account), saved);
assert.ok(E.isConsistent(account));
assert.throws(() => account.recoverBalances(point));
load('guangfo');
CM.mapId = 'gf';
CM.DATA.guangfo = { funds: { fs: 45000 } };
const merged = create(), original = merged.funds;
merged.restoreCityAccounts(null, 'gz');
merged.restoreCityAccounts(null, 'gz');
assert.equal(merged.funds, original + 45000);
assert.equal(merged.cityAccounts.cash.gz, original);
assert.equal(merged.cityAccounts.cash.fs, 45000);
assert.ok(E.isConsistent(merged));
console.log('PASS settlement rollback and one-time Guangzhou to Guangfo conversion');
merged.overdue = merged.odParts().penalty = merged.cityAccounts.penalties.fs = 50;
merged.serviceDebt(2000, 1);
assert.equal(merged.funds, original + 44950);
assert.equal(merged.cityAccounts.cash.gz, original);
assert.equal(merged.cityAccounts.cash.fs, 44950);
assert.equal(merged.overdue, 0);
assert.ok(E.isConsistent(merged));
console.log('PASS Guangfo separate arrears repayment');
// 同城与跨城建设补助。归属地独立，一般余额和债务都不能跟着增长。
{
  const e=create();
  e.restoreCityAccounts(null,'gz');
  const cash=copy(e.cityAccounts.cash), start=e.funds;
  e.income('reward',100,'fs',true);
  e.income('reward',400,{gz:3,fs:1},true);
  assert.deepEqual(copy(e.cityAccounts.capital),{gz:300,fs:200});
  assert.deepEqual(copy(e.cityAccounts.cash),cash);
  assert.equal(e.funds,start);
  assert.equal(e.cur.bond,0);
  assert.equal(e.capex,500);
  assert.equal(e.cur.reward,500);
  assert.equal(e.cur.capexReward,500);
  assert.ok(E.isConsistent(e));
  const data=copy(e.serialize()), next=E.restore(data,{y:2000,m:1,d:1});
  next.restoreCityAccounts(data.cityAccounts);
  next.spendBuild({construction:120},'专项',{y:2000,m:1,d:1},false,{fs:{construction:120}});
  assert.deepEqual(copy(next.cityAccounts.capital),{gz:300,fs:80});
  assert.equal(next.capex,380);
  assert.equal(next.funds,start);
  assert.ok(E.isConsistent(next));
  console.log('PASS Guangfo construction grant split, save and localized construction');
}


// 由换乘通道相接的两座运营站计入同一套换乘、商业和财务口径。
load('metro');
CM.UI = function () {};
CM.ICON = {};
load('station-design');
load('pages');
const retail = (kind, hub, level = 1) => {
  const a = { id: 'A', x: 2, y: 2, size: 'M', tod: level, design: { facilities: [{kind:'shop', count:2}] } };
  const b = { id: 'B', x: 3, y: 2, size: 'M' };
  const C = { stations: [a, b], sIndex: new Map([['A',0],['B',1]]), serviced: [1, kind === 'closed' ? 0 : 1],
    stationLines: [new Set(kind === 'direct' ? ['red','blue'] : ['red']), new Set([kind === 'same' ? 'red' : 'blue'])],
    links: kind === 'none' || kind === 'direct' ? [] : [{a:0,b:1}] };
  const data = {inn:[2300,0],out:[1700,0],xfer:[500,0]};
  const model = {net:{C,R:0}, stDaily:data, stDailyWk:data, stDailyWe:data, daily:{}, resultsFor:()=>null};
  const econ = create();
  econ.stationDailyOps = (c,y,arr) => { arr[0]=arr[1]=0; return 0; };
  const game = {clock:{y:2000}, ym:()=>24000, model, econ, compiled:C, net:{stations:{A:a,B:b}}};
  const ui = CM.ui = Object.assign(new CM.UI(), {g:()=>game});
  assert.equal(ui.todInfo('unbuilt'), null);
  const info = ui.todInfo('A');
  assert.equal(info.hub, hub, kind);
  const tasks = new CM.Tasks();
  assert.equal(tasks.evaluate({type:'hub',place:'测试',x:2,y:2,r:.5,lines:2}, game).ok, hub);
  assert.equal(tasks.evaluate({type:'xferHub',target:1}, game).ok, hub);
  const today = CM.TOD.daily(game,'wd');
  assert.ok(today.rev > 0);
  assert.equal(today.rev * 30.4, info.month(level));
  assert.equal(today.cost * 30.4, info.cost(level));
  assert.equal(CM.Finance.compute(game).tot.com, info.month(level));
  if (level) assert.ok(Math.abs(CM.Tasks.todStats(game).net - info.net(level)) < 1e-8);
  else assert.equal(CM.Tasks.todStats(game).n, 0);
  model.net = null;
  assert.equal(ui.todInfo('A'), null);
  assert.equal(CM.TOD.daily(game,'wd').rev, 0);
};
for (const kind of ['none','direct','link','same','closed']) retail(kind,kind === 'direct' || kind === 'link');
retail('link', true, 0);
console.log('PASS ordinary, linked, same-line and closed stations, hub tasks and station shop income');

// 旧报价不能重复扣款。广佛按车站所在城市支付，任一城市余额不足都不提交。
{
  const econ = create(), a = {id:'A', x:0, y:0, size:'M'}, b = {id:'B', x:1, y:0, size:'M'};
  const city = {regionAt:x=>({account:x?'fs':'gz'})};
  const C = {stations:[a,b], sIndex:new Map([['A',0],['B',1]]), routes:[], serviced:[1,1], stationLines:[new Set(['red']),new Set(['blue'])]};
  const game = {clock:{y:2000,m:1,d:1}, city, model:{net:{C}}, net:{stations:{A:a,B:b}}, econ, touch(){}, logEvent(){}};
  const ui = Object.assign(new CM.UI(), {g:()=>game, R:{}, markUnsaved(){}, scheduleAutosave(){}});
  const quote = ui.batchTodQuote(['A','A','B'],1);
  assert.equal(quote.items.length,2);
  const before = econ.funds;
  if (CM.Guangfo) {
    econ.restoreCityAccounts({cash:{fs:0}});
    assert.match(ui.applyBatchTod(quote).error,/佛山/);
    assert.equal(econ.funds,before);
    assert.equal(a.tod,undefined);
    econ.income('reward',quote.cost,'fs');
  }
  assert.equal(ui.applyBatchTod(quote).n,2);
  const after = econ.funds;
  if (CM.Guangfo) {
    assert.equal(econ.cityAccounts.cur.gz.build,quote.items[0].cost);
    assert.equal(econ.cityAccounts.cur.fs.build,quote.items[1].cost);
  } else assert.equal(after,before-quote.cost);
  assert.ok(ui.applyBatchTod(quote).error);
  assert.equal(econ.funds,after);
  assert.ok(E.isConsistent(econ));
  console.log('PASS station retail quote deduplication, account settlement and stale quotes');
}
