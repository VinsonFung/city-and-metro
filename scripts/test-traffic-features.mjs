import fs from 'node:fs';
import p from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const dir = fileURLToPath(new URL('../', import.meta.url));
const read = file => fs.readFileSync(file, 'utf8');
const env=vm.createContext({console, performance, atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout,MessageChannel,crypto:globalThis.crypto,navigator:{hardwareConcurrency:4},matchMedia:()=>({matches:false}),localStorage:{getItem:()=>null,setItem(){},removeItem(){}}});
env.window=env;
const load=f=>vm.runInContext(read(p.join(dir,f)),env,{filename:f});
for(const [,f,attrs] of read(p.join(dir,'index.html')).matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)){
 if(attrs.includes('application/city-metro-geo'))continue;
 load(f);if(f==='js/save.js')break;
}
const C=env.CM,M=C.Metro;
C.UI=function(){};
for (const name of ['journey','opsapp','settings','keys','corp','fleet','road-plan','agents','bgtransit','rail-view','render','tools']) if(fs.existsSync(p.join(dir,'js/'+name+'.js')))load('js/'+name+'.js');
C.useMap('tutorial');
const g=C.Game.create({mode:'free',tutorial:true,unlockAll:true,seed:20000101}),city=g.city;

// Two near-parallel platforms, a perpendicular line, and an optional second crossing.
const lineNames=['1 号线 广州地铁','2 号线 广州地铁','5 号线'];
function hub(type='underground', angle=0, dist=10, remote=false, x=9,y=9){
 const ox=x-22,oy=y-20,n=M.empty(),add=(x,y)=>M.addStation(n,x+ox,y+oy,{type,size:'M'},city);
 const id=add(22,20),s=n.stations[id];s.name='体育西路';
 const [a,c,b]=lineNames.map(name=>M.newLine(n,name));
 const leg=(l,x,y)=>M.addSegment(n,l,x,y,[],type);
 const r=add(29,21);
 leg(a,add(15,19),id);leg(a,id,r);
 leg(c,add(22,13),id);leg(c,id,add(22,27));
 leg(b,add(15,21),id);
 const bend=add(29,17);leg(b,id,bend);
 if(remote){leg(b,bend,r);M.setPlatformDir(n,r,b,Math.PI/2);M.setPlatformDir(n,r,a,0);}
 for(const [l,d] of [[a,0],[b,angle*Math.PI/180],[c,Math.PI/2]])M.setPlatformDir(n,id,l,d);
 M.setPlatOffset(s,b,0,-dist/C.CFG.CELL_M);
 return {n,id,s,a,b,c,r};
}


const F = C.Fleet, model = g.model;
F.ensure(g);
const P = model.ctxs.wd.per[0];
function finish(gen) {
  let r; do { r = gen.next(); } while (!r.done); return r.value;
}
const main = model.road.links.filter(l=>l.cls>=3).sort((a,b)=>P.arcVol[b.id*2]-P.arcVol[a.id*2])[0];
const before = P.arcVol.slice();
const flows = finish(model.roadFlows(main));
assert.ok(flows.every(rows=>rows.length>0 && rows.length<=3 && rows.every(r=>r.o!==r.d && r.weight>0)));
assert.deepEqual(P.arcVol,before);

// A rotated street crosses a grid boundary. Depth foreshortening puts the
// main street closer on screen than the nearby perpendicular expressway.
{
  const links = [
    { id: 1, cls: 4, pts: [[4.35,3],[4.35,5]], bbox:[4.35,3,4.35,5] },
    { id: 2, cls: 3, pts: [[3,3.9],[6,3.9]], bbox:[3,3.9,6,3.9] }
  ];
  const R = Object.assign(Object.create(C.Renderer.prototype), {
    game: {city:{roadVersion:1, car:{links}}},
    p3: true, tEase: 1,
    P(x,y,h,out={}) { out.x=200+y*20; out.y=600-x*50; return out; },
    unproject(x,y) { return {x:(600-y)/50,y:(x-200)/20}; },
    pickTaskPin:()=>null, pickStation:()=>null, pickSegment:()=>null
  });
  const pick = (x,y,touch)=>R.pickRoad(x,y,R.unproject(x,y),touch)?.id;
  assert.equal(pick(282,388),2);
  assert.equal(pick(282,383),1);
  assert.equal(pick(286,350),undefined);
  assert.equal(pick(286,350,true),2);
  assert.equal(R.pickRoad(50,20,{x:4,y:3.9}),null);
  let selected, tooltip=true;
  const T = Object.assign(Object.create(C.Tools.prototype), {
    R, tool:'select', ui:{select:s=>{selected=s;}, setTooltip:t=>{tooltip=t;}}, game:()=>g,
    net:()=>({segments:{8:{}}}), updateHover(){}
  });
  T.onClick(286,350,false,false,false,true);
  assert.equal(selected.kind,'road'); assert.equal(selected.id,2);
  assert.equal(tooltip,null);
  R.pickSegment=()=>8;
  T.onClick(282,388); assert.equal(selected.kind,'seg');
  R.pickStation=()=>5;
  T.onClick(282,388); assert.equal(selected.kind,'station');
  R.p3=null;
  assert.equal(pick(278,350),2);
  assert.equal(pick(286,350,true),undefined);
}

for (const rows of flows) assert.ok(rows.every((row,i)=>!i || rows[i-1].weight >= row.weight));
assert.equal(finish(model.roadFlows({...main})),null);
assert.ok(model.ctxs.we.per.every(q=>!q.peakCars));
assert.equal(P.peakCars.length, P.skimLay.n);
assert.ok(model.roadFlowKey());
model.wake();
assert.equal(model.roadFlowKey(),null);
model.solveNow(2);

const {n,id,a,b,c} = hub();
const list = F.buyList(g,80), preferred = list.at(-1);
assert.ok(list.length>1);
g.edit(net=>{Object.assign(net,n)});
const pre = g.draftEval();
assert.ok(pre.fleetAdd.length>0 && pre.fleetAdd.every(x=>x.model===list[0].id));
F.setBuyOrder(g,null,null,[preferred.id,preferred.id,'unknown']);
assert.ok(g.draftEval().fleetAdd.every(x=>x.model===preferred.id));
assert.ok(g.confirmDraft().ok);
assert.ok(g.fleet.trains.length && g.fleet.trains.every(t=>t.model===preferred.id));
assert.equal(F.buyList(g,80)[0],preferred);
model.solveNow(2);
function testTransfer(other,expected) {
  const station = g.compiled.sIndex.get(id), kind = M.xferKind(g.compiled,station,a,other);
  const endpoint = (l,i)=>g.net.stations[g.compiled.routes.find(rt=>rt.lineId===l).stIds.at(i)];
  const plan = C.Journey.plan(g, endpoint(a,-1), endpoint(other,0), {per:0}).metro;
  assert.ok(plan?.xfers===1);
  const leg = plan.legs.find(v=>v.k==='xfer');
  assert.equal(leg.label,kind.label);
  assert.equal(plan.xfer,kind.min);
  assert.ok(Math.abs(plan.xfer-expected)<1e-5);
  assert.ok(Math.abs(plan.min-plan.walk-plan.ride-plan.xfer-plan.wait-(plan.delay||0))<1e-5);
  return plan;
}
testTransfer(c,4);
testTransfer(b,2.4);
g.edit(net=>M.setShared(net,id,[a,b]));
assert.ok(g.confirmDraft().ok);
model.solveNow(2);
testTransfer(b,1.2);
testTransfer(c,4);
P.dX[g.compiled.sIndex.get(id)] = 1.75;
P.iters++;
const queued = testTransfer(b,1.2);
assert.ok(queued.legs.some(step=>step.k==='delay' && Math.abs(step.min-1.75)<1e-5));
P.dX[g.compiled.sIndex.get(id)] = 0;
P.iters++;
const restored = C.Game.restore(JSON.parse(JSON.stringify(g.serialize())));
assert.equal(F.buyList(restored,80)[0].id,preferred.id);
assert.ok(restored.model.roadFlowKey());
assert.ok(finish(restored.model.roadFlows(restored.model.road.links[main.id])).some(rows => rows.length));
F.setBuyOrder(g,null,null,[]);
assert.equal(F.buyList(g,80)[0],list[0]);

g.fleet.trains=[];
F.changed(g);
const plan=F.allocPlan(g);
assert.ok(plan.unmet>0 && F.fillCost(g,plan).rows.every(r=>r.m===list[0]));
F.setBuyOrder(g,null,null,[preferred.id]);
assert.ok(F.confirmAlloc(g,plan,null).stale);
const steps=C.OpsAlerts.plan(g,{kind:'line',id:a});
assert.ok(steps.ok && steps.steps.some(s=>s.type==='buy' && s.model===preferred.id));
const plan2 = F.allocPlan(g);
const calls = model.applyFleet;
let refreshes=0;
model.applyFleet=function(){refreshes++;return calls.call(model)};
const result=F.autoBuy(g,plan2);
assert.equal(result.n,plan2.unmet);
assert.equal(refreshes,1);
assert.ok(g.fleet.trains.every(t=>t.model===preferred.id));
model.applyFleet=calls;

// 手动调度的线路不参加分配。其余交路先用车辆段已有列车。
const spare = g.fleet.trains.find(t=>t.line!==a);
assert.ok(spare);
spare.line = spare.svc = null;
g.fleet.trains = [spare];
g.fleet.ops[a] = {mode:'manual'};
F.changed(g);
const idlePlan=F.allocPlan(g);
assert.ok(idlePlan.needs.every(row=>row.lid!==a));
assert.equal(idlePlan.moved,1);
assert.ok(idlePlan.needs.some(row=>row.ids.includes(spare.id)));
assert.equal(F.applyAlloc(g,idlePlan),1);
assert.ok(spare.line && spare.line!==a);

// 香港普通地铁和轻铁同年并存。无法匹配速度的交路不能阻止其余交路补齐。
C.CFG.systems=C.MAPS.hk.cfg.systems;
g.mapId='hk'; g.clock.y=1995;
g.net.lines[a].sys='lrt';
const lrt=F.buyList(g,70,'lrt');
assert.ok(lrt.length>=2);
const metro=F.buyList(g,80)[0];
assert.ok(metro && metro.sys!=='lrt');
const rt={lineId:a,kmh:70,sys:'lrt',cars:2};
const need={lid:a,svc:'test',name:'轻铁',rt,avail:0,need:2,short:2,maxCars:2,ids:[]};
assert.equal(F.purchaseFor(g,rt),lrt[0]);
assert.ok(!F.purchaseFor(g,{...rt,kmh:160}));
F.setBuyOrder(g,'lrt',null,['hk-lrv1']);
assert.equal(F.buyList(g,80)[0],metro);
assert.equal(F.purchaseFor(g,rt).id,'hk-lrv1');
model.applyFleet=()=>{};
g.fleet.trains=[];
const hkPlan={needs:[{...need,rt:{...rt,kmh:160}},need]};
const hkResult=F.autoBuy(g,hkPlan);
assert.equal(hkResult.n,2);
assert.ok(g.fleet.trains.every(t=>t.model==='hk-lrv1' && t.line===a));
g.clock.y=1998;
assert.equal(F.purchaseFor(g,rt).id,'hk-lrv2');
const unit=F.price(g,F.model('hk-lrv2'),2);
g.econ.isFree=()=>false;
g.econ.income('reward',unit-g.econ.funds);
assert.equal(g.econ.capex,0);
const limited=F.autoBuy(g,hkPlan);
assert.equal(limited.n,1);
assert.equal(limited.limited,true);
assert.equal(g.fleet.trains.at(-1).model,'hk-lrv2');
console.log('PASS road OD, draft, alerts, automatic purchase, saved order, transfers, queue times, LRT and limited funds');
process.exit(0);
