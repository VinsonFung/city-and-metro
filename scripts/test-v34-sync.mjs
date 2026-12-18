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
for (const name of ['settings','corp','fleet','road-plan','agents','bgtransit','rail-view','render','tools']) await include('js/' + name + '.js');
C.useMap('tutorial');
const game = C.Game.create({mode:'free',tutorial:true,unlockAll:true,seed:20000101});
const {city} = game;
const data = Object.values(C.MAPS).filter(m=>m.id !== 'tutorial');
assert.ok(data.every(m => m.data.festivals?.length));
assert.deepEqual(data.filter(m=>m.data.roadTraffic?.left).map(m=>m.id).sort(), ['hk','ld','sg','sy','tk']);
C.I18n.apply('en');
for (const m of C.Fleet.MODELS) {
  assert.doesNotMatch(C.Fleet.sideSVG(m, '#555555', 84), /NaN|undefined/);
  for (const text of [m.name,m.short,m.desc]) if(text) assert.doesNotMatch(C.I18n.text(text), /\p{Script=Han}/u, m.id+' '+text);
}
C.I18n.apply('zh-CN');
for (const type of ['underground', 'surface', 'elevated']) {
  const n = M.empty(), add = (dx,dy)=>M.addStation(n, 22+dx, 20+dy, {type,size:'M'}, city);
  const id = add(0,0), st = n.stations[id];
  const line = (dx,dy,dir)=>{
    const l = M.newLine(n);
    M.addSegment(n,l,add(-dx,-dy),id,[],type);
    M.addSegment(n,l,id,add(dx,dy),[],type);
    M.setPlatformDir(n,id,l,dir);
    return l;
  };
  const a = line(7,1,0), b = line(-7,1,0), c = line(0,7,Math.PI/2);
  M.setPlatOffset(st,c,.7,0);
  const initial = M.clone(n), before = M.compile(initial,city), i = before.sIndex.get(id);
  assert.ok(!M.pairAllowed(n,st,a,c,before.tiers));
  assert.ok(!M.setShared(n,id,[a,b])?.error);
  const saved = JSON.parse(JSON.stringify(n));
  M.pruneShared(saved);
  const result = M.evaluate(saved,initial,city,game.clock.y);
  assert.ok(result.changed && result.items.some(x=>x.kind==='upgrade' && x.ref===id));
  const after = M.compile(saved,city), pair = saved.stations[id];
  assert.notEqual(M.opsKey(before),M.opsKey(after));
  assert.equal(M.xferKind(after,i,a,b).min,M.xferKind(before,i,a,b).min/2);
  assert.equal(M.xferKind(after,i,a,c).min,M.xferKind(before,i,a,c).min);
  assert.equal(after.capX[i], before.capX[i]*1.2);
  assert.equal(M.doorSide(pair,a),-1);
  assert.equal(M.doorSide(pair,b),1);
  const layout = C.Renderer.platformsOf(saved,pair,[a,b,c]), ly = M.platLayout('shared',null,2.4,type==='underground');
  assert.equal(layout.length,2);
  assert.equal(layout[0].mate,b);
  assert.equal(ly.edges.length,4);
  for (const lid of [a,b]) {
    const rt = after.routes.find(r=>r.lineId===lid), d = rt.stopDist[rt.stIdx.indexOf(i)];
    for (const dir of [-1,1]) {
      const p = C.RailView.sample(after,rt,d,dir,{id:'metro',tc:2.4},{});
      assert.ok(Math.abs((p.y-20)*C.CFG.CELL_M - (lid===a?ly.tk:-ly.inner)*dir)<.01);
    }
  }
  // Compare complete paths through the queue. The entrance and unrelated transfers retain their cost.
  const costToBoard = compiled=>{
    const net=game.model.buildMetro(compiled), costs=new Float64Array(net.nE);
    C.Model.fillMetroCosts(net,{freq:new Float64Array(net.R).fill(6),crowd:new Float64Array(net.nE).fill(1)},
      {walkW:1,waitW:1,xpen:2.4},costs,new Float64Array(net.nE),new Uint8Array(net.N));
    const plate = lid=>net.boardEdge[compiled.routes.findIndex(r=>r.lineId===lid)][1];
    const board = plate(b), result=[];
    for (const from of [i,net.eTo[plate(a)],net.eTo[plate(c)]]) {
      const edge = net.eFrom.findIndex((v,k)=>v===from&&net.eTo[k]===net.eFrom[board]);
      assert.ok(edge>=0);
      result.push(Math.round(100*(costs[edge]+costs[board])));
    }
    return result;
  };
  const fromBefore = costToBoard(before), fromAfter = costToBoard(after);
  assert.deepEqual(fromBefore.map((v,k)=>v-fromAfter[k]),[0,120,0]);
  M.setPlatOffset(pair,b,0,.4);
  M.pruneShared(saved);
  assert.ok(!pair.xp && pair.po[b][1]===.4);
  if(type === 'underground') {
    const record=game.serialize(); record.net=n; delete record.traffic;
    const restored=C.Game.restore(JSON.parse(JSON.stringify(record)));
    assert.deepEqual(Array.from(restored.net.stations[id].xp),[a,b]);
    assert.deepEqual(Array.from(C.Game.restore(JSON.parse(JSON.stringify(restored.serialize()))).net.stations[id].xp),[a,b]);
  }
}
console.log('PASS paired platform costs, transfer routing, geometry, door sides and save round-trip');

{
  const n=M.empty(), a=M.newLine(n), b=M.newLine(n), type='surface';
  const station=(x,y)=>M.addStation(n,x,y,{type,size:'M'},city);
  const start=station(10,20), cut=station(15,20), hub=station(20,20), end=station(25,20), side=station(25,22);
  for (const [l,x,y] of [[a,start,cut],[a,cut,hub],[a,hub,end],[b,hub,side]]) M.addSegment(n,l,x,y,[],type);
  n.lines[a].root=start;
  for(const l of [a,b]) { M.setPlatformDir(n,hub,l,0); M.setPlatOffset(n.stations[hub],l,0,.3); }
  assert.ok(!M.setShared(n,hub,[a,b])?.error);
  const g=Object.assign(Object.create(C.Game.prototype),{net:n,emit() {}});
  const split=g.edit(d=>M.splitLineAt(d,a,cut)), l=split.lines[0], current=()=>g.draft.net.stations[hub];
  assert.ok(current().po[l][1]===.3&&!current().po[a]&&current().xp[0]===l);
  assert.ok(g.undo()&&current().xp[0]===a&&g.redo()&&current().xp[0]===l);
  assert.ok(M.sameShared(n,g.draft.net,hub)&&!M.platDirsChanged(n,g.draft.net,hub));
  assert.ok(!M.evaluate(g.draft.net,n,city,game.clock.y).items.some(i=>i.kind==='upgrade'&&i.ref===hub));
  assert.ok(!g.edit(d=>M.mergeLines(d,a,l)).error&&current().xp[0]===a&&!current().po[l]);
  const into=station(20,19);
  n.lines[b].branchNames={[hub]:a};
  M.mergeStations(n,hub,into);
  M.pruneShared(n);
  const names=M.clone(n), ids={};
  names.stations[into].name=a;
  names.lines[b].name=into;
  M.rebase(names,n,M.netBase(M.empty()),ids);
  const moved=names.stations[ids[into]], line=names.lines[ids[b]];
  assert.ok(moved.name===a&&line.name===into&&line.branchNames[ids[into]]===a);
  assert.ok(moved.xp[1]===ids[b]&&moved.po[ids[b]]&&!M.validate(names));
}
{
  // 即使区段编号和控制点不变，移动站台也会改变相邻轨道占用的地块。
  const net=M.empty(), lid=M.newLine(net), type='surface';
  const add=x=>M.addStation(net,x,20,{type,size:'M'},city);
  const from=add(12), to=add(20);
  M.addSegment(net,lid,from,to,[],type);
  const g={net,city}, r=Object.assign(Object.create(C.Renderer.prototype),{game:g});
  const old=r.metroMaskOf(net);
  r._mt={mask:old,key:'baseline'};
  r.cellBuildings=c=>Array.from({length:16},(_,i)=>{
    const x=(i%4)/4,y=(i>>2)/4;
    return old.get(c)&(1<<i)?null:[x+.02,y+.02,x+.23,y+.23,15];
  }).filter(Boolean);
  g.draft={net:M.clone(net),ver:2};
  M.setPlatOffset(g.draft.net.stations[to],lid,0,.75);
  assert.ok(M.platDirsChanged(M.empty(),g.draft.net,to,true));
  // The click after a live edit can arrive before the next frame updates the screen hit list.
  const v=M.addStation(g.draft.net,30,24,{type,virtual:true},city);
  r.z=24; r.cam={under:0}; r.P=(x,y,h,p)=>Object.assign(p,{x:x*24,y:y*24});
  assert.equal(r.pickBuildStation(30*24,24*24),v);
  assert.equal(r.pickBuildStation(30*24+11,24*24),null);
  delete g.draft.net.stations[v];
  assert.equal(r.pickBuildStation(30*24,24*24),null);
  const preview=r.demolitionBoxes();
  const newPlots=new Map([...r.metroMaskOf(g.draft.net)].map(([c,m])=>[c,m&~(old.get(c)||0)]));
  const count=[...newPlots.values()].reduce((s,m)=>s+m.toString(2).replaceAll('0','').length,0);
  assert.ok(count>0);
  assert.equal(preview.boxes.length,count,'moved platform and adjacent track');
  assert.equal(r.demolitionBoxes(),preview);
  g.draft={net:M.clone(net),ver:2};
  assert.equal(r.demolitionBoxes().boxes.length,0,'a new draft may reuse the previous revision');
}
console.log('PASS demolition preview after moving a platform and starting another draft');

const path={pts:[[0,0],[5,0]],cum:[0,5],hs:[0,.08]}, q={};
assert.deepEqual([2.5,5,0].map(d=>C.Agents.prototype.heightAt(path,U.posAt(path.pts,path.cum,d,q))),[.04,.08,0]);
const cable={dir:-1,u:1,wait:.1,total:10};
const inside = (s,dir)=>C.Agents.prototype.carInTunnel.call({tunnelSpans:()=>[[1,2]]},{s,dir},{cum:[0,4]},40);
assert.ok(inside(15,0)&&!inside(15,1)&&inside(25,1)&&!inside(25,0));
const boat={ri:0,s:10,dir:-1,v:.02,wait:.05,alpha:1};
Object.assign(C.BgTransit,{city,sync(){},cables:[cable],boats:[boat],trains:[],ferries:[{r:{pts:[[0,0],[10,0]],cum:[0,10],total:10}}]});
for(const rate of [1,0]) C.BgTransit.update(.22/C.CFG.time.visualPerSec,{city,visualRate:()=>rate});
assert.equal(cable.wait,0);
assert.equal(cable.dir,-1);
assert.ok(boat.wait===0&&boat.dir===-1&&!boat.moving);
C.BgTransit.update(.1/C.CFG.time.visualPerSec,{city,visualRate:()=>1});
assert.ok(boat.moving&&boat.s<10&&cable.u<1);
console.log('PASS platform migration, undo, merge, draft collision, height, tunnel, ferry and cable terminal pause');

// Exercise each city's own active calendar and directed lane geometry, with cache reuse across cities.
await include('js/festivals.js');
let count=0;
const link={cls:3,pts:[[0,0],[1,0]]}, agents=Object.create(C.Agents.prototype);
for (const m of data) {
  C.DATA=m.data;
  const side=['hk','ld','sg','sy','tk'].includes(m.id)?-1:1;
  for(const d of [0,1]) for (const lane of [0,1]) {
    assert.equal(Math.sign(agents.carLane(link,d,lane).pts[0][1]),d?-side:side,m.id);
  }
  for (const id of new Set(m.data.festivals)) {
    const cat=C.Festivals.CAT[id], day=new Date(cat.date(2026));
    const g={clock:{y:day.getUTCFullYear(),m:day.getUTCMonth()+1,d:day.getUTCDate()}};
    const events=C.Festivals.active(g);
    assert.equal(C.Festivals.active(g),events);
    assert.equal(events.find(x=>x.id===id)?.off,0,m.id+' '+id);
    assert.equal(C.Festivals.active({...g,tutorial:true}).length,0);
    count++;
  }
}
console.log('PASS',count,'local festival dates and two-way traffic on',data.length,'city maps');

{
  const cam={fly:{},zoom:24,tz:35,anchor:{}}, cv={};
  const ui={blocking:()=>false}, g={beginLive(){},endLive(ch){assert.ok(ch)}};
  let released, merged;
  const tools=Object.assign(Object.create(C.Tools.prototype),{
    R:{cam,cv},ui,tool:'edit',game:()=>g,capturePointer(){},pickExtend:()=>null,
    pickHandle:()=>({kind:'station',id:'s1'}),
    dragTo(x,y){this.drag.changed=true; released=[x,y];},offerMerge(id){merged=id;}
  });
  const event={button:0,pointerType:'touch',pointerId:7,clientX:60,clientY:110};
  tools.onDown(event);
  assert.ok(!cam.fly&&!cam.anchor&&cam.tz===cam.zoom);
  context.document={elementFromPoint:()=>cv};
  // A browser may deliver pointerup after the last coalesced move at a different position.
  tools.onUp({...event,clientX:96,clientY:120});
  assert.deepEqual(released,[96,120]);
  assert.equal(merged,'s1');
  delete context.document;
}
console.log('PASS station drag interrupts camera flight and applies the final touch position');
