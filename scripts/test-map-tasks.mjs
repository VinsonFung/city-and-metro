import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const mem=new Map(), env=vm.createContext({console, MessageChannel, performance, crypto:globalThis.crypto, atob,btoa,TextEncoder,TextDecoder, setTimeout,clearTimeout, setInterval:()=>0, navigator:{hardwareConcurrency:3,deviceMemory:4},matchMedia:()=>({matches:false}),localStorage:{getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k)}});
env.window=env;
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const load=f=>vm.runInContext(read(f),env,{filename:f});
for (const [,file,attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
 if(attrs.includes('application/city-metro-geo'))continue;
 load(file);if(file==='js/save.js')break;
}
const C=env.CM, M=C.Metro;
C.UI=function(){};
for(const f of ['settings','corp','fleet','takeover'])load('js/'+f+'.js');

const T = C.Tasks, U = C.U;
const copy = o => JSON.parse(JSON.stringify(o));
const where = a => Array.isArray(a) ? { ...T.placeOf(a[0]), name: a[0], r: a[1] || 3 } : a;
const requested = process.argv.slice(2).filter(a => !a.startsWith('--'));
let checked = 0, routes = 0, cities = 0, projects = 0, facilities = 0;
function open(id) {
  if (!C.geoReady(id)) {
    load('js/geo_' + id + '.js');
    Object.assign(C.MAPS[id].geo, C.GEOS[id]);
    C.GEOS[id] = C.MAPS[id].geo;
  }
  C.useMap(id);
}
function site(city, a, avoid) {
  const valid = (x, y) => (!avoid || Math.hypot(x - avoid.x, y - avoid.y) > avoid.r)
    && Math.hypot(x - a.x, y - a.y) <= a.r && M.checkSite(city, x, y, 'underground').ok;
  if (valid(a.x, a.y)) return a;
  for (let j = Math.floor(a.y - a.r); j <= a.y + a.r; j++) {
    for (let i = Math.floor(a.x - a.r); i <= a.x + a.r; i++) {
      if (valid(i + .5, j + .5)) return { x: i + .5, y: j + .5 };
    }
  }
}
// A separate route per leg verifies that riders can change trains.
function checkLink(g, anchors, avoid, label) {
  const stations = anchors.map(a => site(g.city, a, avoid));
  assert.ok(stations.every(Boolean), label + ' has an unreachable stop: ' + anchors.filter((_, i) => !stations[i]).map(a => a.name));
  const compiled = { stations, serviced: stations.map(() => 1), routes: [] };
  const target = { type: 'connect', anchors, avoid };
  const sim = { ...g, compiled };
  assert.ok(!g.tasks.evaluate(target, { ...sim, compiled: { ...compiled, serviced: stations.map(() => 0) } }).ok, label);
  for (let i = 1; i < stations.length; i++) compiled.routes.push({ stIdx: [i-1, i] });
  assert.ok(g.tasks.evaluate(target, sim).ok, label);
  routes++;
}

function checkRestore() {
  open('hz');
  const game = C.Game.create({ mode: 'challenge', seed: 20000101 });
  const y = game.clock.y, saved = copy(game.serialize());
  for (const [type, start, expected] of [['facShare',.02,.07],['facShare',.02001,.08],['recovery',.25,.28],['recovery',.25001,.29]]) {
    const goal = {type, start, target:.9, kind:'dyn', issuedAt:[y,1], deadline:[y+1,1]};
    T.adjustGoal(goal, game, true);
    assert.equal(goal.target, expected, type + ' target from ' + start);
  }
  const source = C.DATA.histTasks.find(t => t.id === 'hz1');
  const original = copy(source);
  const historic = { ...original, type: 'combo', kind: 'hist', status: 'active', issuedAt: [y, 1], deadline: [y, 2],
    reward: 12345, progress: { ok: false, value: 0 }, parts: [
      { type: 'direct', core: true }, { type: 'lineRiders', target: 9000 }] };
  const old = { ...historic, id: 'already-paid', status: 'done', closedAt: [y, 1] };
  const oldFailures = { ...historic, id: 'ended', status: 'failed', closedAt: [y, 1] };
  const coverage = { ...copy(C.DATA.histTasks.find(t => t.type === 'coverage')), kind: 'hist', status: 'active',
    type: 'combo', parts: [{ type: 'coverage', core: true, target: .25 }, { type: 'facShare', fac: 'gone' }], issuedAt: [y, 1] };
  delete saved.tasks.development; // 上一版本还没有城市发展状态
  saved.tasks.active = [historic, coverage];
  saved.tasks.done = [old];
  saved.tasks.failed = [oldFailures];
  const restored = C.Game.restore(copy(saved));
  assert.equal(restored.tasks.active.length,0);
  const suggestions=restored.tasks.development.needs.filter(t=>t.kind==='legacy');
  assert.equal(suggestions.length,2);
  assert.ok(suggestions.every(t=>!t.deadline));
  const [a,b]=suggestions.map(t=>t.source);
  assert.equal(a.type, 'connect');
  assert.equal(a.reward, 12345);
  assert.ok(!a.parts && a.deadline[0] > y);
  assert.equal(b.type, 'coverage');
  assert.equal(b.target, .03);
  assert.ok(b.desc.includes('3%') && !b.desc.includes('25%'));
  assert.equal(restored.econ.funds, game.econ.funds);
  assert.deepEqual(copy(restored.tasks.done), [old]);
  assert.deepEqual(copy(restored.tasks.failed), [oldFailures]);
  const next = C.Game.restore(copy(restored.serialize()));
  assert.deepEqual(copy(next.tasks.active), copy(restored.tasks.active));
  assert.equal(C.Development.tick({ ...next, noTasks: true }, true).length, 0);
  assert.equal(next.tasks.monthly(Object.assign(next, { noTasks: true })).length, 0);
  next.noTasks = false;
  const migrated=next.tasks.development.needs.filter(t=>t.kind==='legacy');
  assert.deepEqual(copy(migrated),copy(suggestions));
  const set=next.tasks, target=migrated[0].source, stations=target.anchors;
  set.development.needs=[migrated[0]]; set.development.stories=[]; set.development.nextNeed=next.ym()+3;
  const sim = { tasks:set, compiled: { stations, serviced: [1,1,1], routes: [{stIdx:[0,1]}] },
    model: { net:null }, clock: next.clock, econ: next.econ, ym: () => next.ym() };
  const reward = sim.econ.cur.reward || 0;
  assert.equal(set.quickCheck(sim).length, 0);
  const partial=set.evaluate(target,sim);
  assert.ok(partial.hits.every(Boolean) && !partial.ok);
  sim.compiled.routes.push({stIdx:[1,2]});
  assert.equal(set.quickCheck(sim).length, 1);
  assert.equal(set.quickCheck(sim).length, 0);
  assert.equal(sim.econ.cur.reward - reward, target.reward);
  const retired = { type: 'stationCrowd', id: 'lost', kind: 'dyn', title: 'Removed', station: 'gone', issuedAt:[y,1], deadline:[y,1] };
  set.active = [retired]; set.offerMonthly = () => []; set.nextDyn = next.ym() + 99;
  const prior = JSON.stringify(next.econ.mods);
  assert.ok(set.monthly(next).some(o => o.type === 'withdrawn' && o.task === retired));
  assert.equal(JSON.stringify(next.econ.mods), prior);
  console.log('PASS legacy suggestions, no forced deadlines, disconnected and transfer networks, one-time rewards and cancelled targets');
}
function checkMonths() {
  open('tutorial');
  const game = C.Game.create({ mode: 'free', tutorial: true, seed: 20000101 });
  const y = game.clock.y, tasks = game.tasks = new T();
  const common = {kind:'dyn', deadline:[y+2,1], issuedAt:[y,1], reward:12};
  const t = { ...common, id:'3-month', type:'zoneCong', metric:'carShare', title:'Traffic', zone:0,
    start:.8, target:.6, sustain:3, samples:[.8], streak:1, fare0:10 };
  tasks.active=[t]; tasks.nextDyn=game.ym()+99; tasks.offerMonthly=()=>[];
  const model = game.model;
  model.trafficReady = model.trafficVerified = () => true;
  model.zoneTraffic = () => ({ trips: 100, metro: 0, carShare: .55 });
  assert.equal(tasks.evaluate(t, game).met,false,'无地铁服务时汽车占比自然下降不能达标');
  model.zoneTraffic = () => ({ trips: 100, metro: 20, carShare: .55 });
  game.clock.m = 1;
  game.econ.fare = {mode:'flat',flat:1};
  tasks.monthly(game);
  assert.equal(t.samples,undefined);
  assert.equal(t.sustain,undefined);
  assert.equal(tasks.done.length,0);
  assert.ok(!/NaN|Infinity/.test(t.progress.text));
  game.tutorial = false;
  model.settled = true; model.dailyStale = false;
  assert.equal(tasks.quickCheck(game).length,0);
  game.econ.fare.flat = 10;
  model.dailyStale = true;
  assert.equal(tasks.quickCheck(game).length,0);
  model.dailyStale = false;
  let reviews = 0;
  model.trafficVerified = model.reviewComplete = () => false;
  model.requestReview = () => { reviews++; };
  game.checkTaskResults();
  assert.equal(reviews,1);
  assert.equal(tasks.done.length,0);
  model.trafficVerified = () => true;
  model.daily = {...model.daily};
  game.checkTaskResults(); game.checkTaskResults();
  assert.equal(tasks.done.length,1);
  assert.equal(tasks.done[0].id,t.id);
  const hold = {...common,id:'hold',title:'Operations',type:'recovery',target:.5,sustain:3};
  const event = {...common,id:'event',title:'Venue',type:'eventShare',fac:'absent',win:[[y,1],[y,5]],
    deadline:[y,5],best:.4,observed:true,target:.1};
  tasks.active=[hold,event];
  for (let m = 2; m <= 6; m++) {
    game.clock.m = m;
    game.econ.ledger.push({ops:100,fare:m===3?20:70});
    assert.equal(tasks.quickCheck(game).length,0);
    game.tutorial = true;
    tasks.monthly(game); tasks.monthly(game);
    game.tutorial = false;
    assert.equal(hold.streak,m===2?1:m-3);
    assert.equal(tasks.done.some(o=>o.id===hold.id),m===6);
    assert.equal(tasks.done.some(o=>o.id===event.id),m>=5);
  }
  assert.equal(tasks.done.length,3);
  console.log('PASS verified mid-month completion, discounted fares, stale data, consecutive months and event closing');
}

if (process.argv.includes('--regression')) {
  checkRestore();
  checkMonths();
  process.exit(0);
}
for (const id of requested.length ? requested : Object.keys(C.MAPS)) {
  open(id);
  const D = C.DATA, year = C.CFG.START.y, city = new C.City(), tasks = new T();
  city.generate(year * 10000 + 101, year);
  const g = { city, tasks, mapId: id, clock: { y: year, m: 1, d: 1 }, ym() { return U.ymIndex(this.clock.y, this.clock.m); },
    econ: new C.Economy('challenge', year, 1), model: { net: null, trafficReady: () => true },
    compiled: { stations: [], serviced: [], routes: [] } };
  if(id==='tutorial')continue;
  cities++;
  g.year=()=>g.clock.y+(g.clock.m-1)/12;
  g.model.facIndex=id=>C.Fac.list(g.city).findIndex(f=>f.id===id && C.Fac.active(f,g.year(),g.city));
  const local=C.DevelopmentStories.list(g);
  const checkStories=cards=>{
    assert.equal(new Set(cards.map(t=>t.id)).size,cards.length,id+' duplicate city story');
    for(const card of cards){
      assert.ok(card.title && card.desc && card.goal && card.from<=g.clock.y,id+' / '+card.id);
      if(card.deadline)assert.ok(g.ym()<=U.ymIndex(...card.deadline));
      for(const p of card.points)assert.ok(T.goalPointOpen(g.city,p),id+' / '+card.id+' / '+p.name);
      if(card.fac)assert.ok(T.goalAccess(g,C.Fac.taskTarget(card.fac)),id+' / '+card.id);
      projects++;
    }
  };
  checkStories(local);
  // The game postpones locked destinations. Check each radius individually on the developed map.
  const mature = new C.City(); mature.generate(year * 10000 + 101, 2045);
  g.city = mature;
  const opening=g.clock.y;
  g.clock.y=2045;
  checkStories(C.DevelopmentStories.list(g));
  g.clock.y=opening;
  if (id === 'xm') {
    // 在站址和生活设施同时可用的年份验证命名，防止附近学校覆盖站点本身。
    const empty = M.empty(), BN = C.BgNet;
    for (const [name,x,y,kind] of D.places) {
      assert.ok(!mature.waterAt(x,y), name + ' 在水面上');
      if (kind <= 1) assert.equal(M.suggestName(empty,x,y,mature), name);
    }
    for (const [key,name] of [['xm_h1','第一医院'],['xm_n','厦门北站'],['xm_gaoqi_rail','厦门高崎站'],['xm_wanda','湖里万达广场']]) {
      const f = C.Fac.list(mature).find(f => f.id === key);
      assert.equal(M.suggestName(empty,f.x,f.y,mature), name);
    }
    assert.ok(BN.hasLines(BN.lines(),'ferry') && !BN.hasLines(BN.lines(),'rail'));
    const stations = t => Array.from(BN.auto(t).stations,s=>s.name).sort();
    assert.ok(BN.auto(2000).named.some(l=>l.name==='鹰厦线'));
    assert.deepEqual(stations(2010+2/12),['厦门站']);
    assert.deepEqual(stations(2010+3/12),['厦门北站','厦门站']);
    assert.deepEqual(stations(2014+2/12),['厦门北站','厦门高崎站']);
    assert.deepEqual(stations(2015+1/12),['厦门北站','厦门站','厦门高崎站']);
    assert.deepEqual(stations(2015+2/12),['厦门北站','厦门站']);
    assert.deepEqual(stations(2025),['厦门北站','厦门站']);
    assert.ok(!BN.auto(2023+7/12).named.some(l=>l.name==='甬广高速线'));
    assert.ok(BN.auto(2023+8/12).named.some(l=>l.name==='甬广高速线'));
    assert.equal(BN.ferries(2014+8/12).length,1);
    assert.equal(BN.ferries(2014+9/12).length,3);
    const airports = t => Array.from(C.Fac.list(mature)).filter(f => f.t === 'air' && C.Fac.active(f,t,mature)).map(f => f.id).sort();
    assert.deepEqual(airports(2014+10/12), ['xm_gaoqi']);
    assert.deepEqual(airports(2014+11/12), ['xm_gaoqi','xm_gaoqi4']);
    assert.deepEqual(airports(2026+11/12), ['xm_gaoqi','xm_gaoqi4']);
    assert.deepEqual(airports(2027), ['xm_xiang']);
    assert.deepEqual(Array.from(city.applyReclaim(2017), r => r.id).sort(), ['xm-bay','xm-wy']);
    assert.deepEqual(Array.from(city.applyReclaim(2018), r => r.id), ['xm_dadong']);
    assert.deepEqual(Array.from(city.applyReclaim(2022), r => r.id), ['xm_danan']);
    const rail = C.Geo.rail.findIndex(r => r.name === '甬广高速线');
    assert.ok(rail >= 0);
    city.clockY = 2023+7/12; city.applyRoads(2023);
    assert.equal(city.railOn[rail], 0);
    city.clockY = 2023+8/12; city.applyRoads(2023);
    assert.equal(city.railOn[rail], 1);
  }
  const scenarios = D.scenarios || [], events = (D.events || []).map(e => e.task).filter(Boolean);
  for (const spec of [...D.histTasks, ...(D.dynTasks || []), ...C.Eras.goals(), ...events, ...scenarios]) {
    checked++;
    const before = JSON.stringify(spec), label = id + '/' + spec.id;
    const t = copy(T.withPlan(g, spec));
    assert.equal(JSON.stringify(spec), before, label);
    assert.ok(t.desc && t.title, label);
    const anchors = (t.anchors || []).map(where);
    if (spec.type === 'connect' || spec.type === 'budgetConnect') {
      assert.ok(anchors.length && anchors.every(a => Number.isFinite(a.x) && a.r > 0), label);
      assert.ok(T.anchorsOpenBy(g, anchors, g.ym()), label);
      assert.ok(Number.isFinite(T.buildMonths(anchors)), label);
      checkLink(g, anchors, t.avoid || t.parts?.[0]?.avoid, label);
      if (spec.type === 'connect') assert.equal(t.type, 'connect', label);
      else assert.ok(t.budgetX >= 1.55 && T.estimateLink(g, anchors) > 0, label);
    }
    for (const p of [t, ...(t.parts || [])]) {
      if (p.regions) for (const region of p.regions) assert.ok(mature.regions.some(r => r.id === region), label + ': ' + region);
      if (p.at) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), label);
      if (p.fac) {
        const f = C.Fac.taskTarget ? C.Fac.taskTarget(p.fac) : C.Fac.byId(p.fac);
        assert.ok(f, label + ': ' + p.fac);
        if (p.type === 'eventShare') assert.ok(f.close > f.open, label);
        if (p.type === 'facShare' && !f.ext) assert.ok(T.facServable(mature, f), label + ' facility access');
        facilities++;
      }
    }
    if (t.type === 'coverage' || t.type === 'regionCov' || t.type === 'facShare' || t.type === 'eventShare') {
      const original = t.target;
      const hist = !!spec.appear;
      Object.assign(t, { kind: hist ? 'hist' : 'dyn', cityId: hist ? undefined : spec.id, issuedAt: [year, 1], deadline: t.deadline || [year+3, 1] });
      T.prepare(t, g, true);
      assert.ok(t.target > 0 && t.target <= original, label);
      assert.ok(t.desc.includes(U.fmtPct(t.target, 0)), label + ' ' + t.desc);
      const fixed = JSON.stringify(t); T.prepare(t, g);
      assert.equal(JSON.stringify(t), fixed, label);
    }
  }
  console.log('PASS', id, local.map(t => t.title).join(' / '));
}
console.log({ cities, projects, checked, routes, facilities });
process.exit(0);
