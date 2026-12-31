// node scripts/test-hub-save.mjs <game root> [fixture]
// Run the shipped code with isolated storage. No writes to the player's profile.
import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import assert from 'node:assert/strict';
const root = path.resolve(process.argv[2]||'.');
const mem=new Map(), env=vm.createContext({console, MessageChannel, performance, crypto:globalThis.crypto, atob,btoa,TextEncoder,TextDecoder, setTimeout,clearTimeout, setInterval:()=>0, navigator:{hardwareConcurrency:3,deviceMemory:4},matchMedia:()=>({matches:false}),localStorage:{getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,String(v)),removeItem:k=>mem.delete(k)}});
env.window=env;
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const load=f=>vm.runInContext(read(f),env,{filename:f});
for (const [,file,attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
 if(file.startsWith('js/toy')||file==='js/sound.js'||file==='js/settings.js')continue;
 if(attrs.includes('application/city-metro-geo'))continue;
 load(file);if(file==='js/save.js')break;
}
const C=env.CM, M=C.Metro;
C.UI=function(){};
for(const f of ['journey','opsapp','settings','keys','corp','fleet','road-plan','agents','bgtransit','rail-view','takeover','render','tools'])if(fs.existsSync(path.join(root,'js/'+f+'.js')))load('js/'+f+'.js');

const H = C.HubLinks;
const copy = o => JSON.parse(JSON.stringify(o));
function open(id) {
  if (!C.geoReady(id)) {
    load('js/geo_' + id + '.js');
    Object.assign(C.MAPS[id].geo, C.GEOS[id]);
    C.GEOS[id] = C.MAPS[id].geo;
  }
  C.useMap(id);
}


// Run in isolation. Optionally pass an older fixture {sid,s} for a Beijing game.
open('bj');
const build=()=>{
  const g=C.Game.create({mode:'free',unlockAll:true,seed:19900101});
  const f=C.Fac.byId('bj_bjz'),type='underground';
  let sid;
  g.edit(n=>{
   const add=(dx)=>M.addStation(n,f.x+1+dx,f.y,{type,size:'M'},g.city);
   sid=add(0); n.stations[sid].name='保留自定义站名';const l=M.newLine(n);
   M.addSegment(n,l,sid,add(5),[],type);
  });
  const out=g.confirmDraft();if(!out.ok)throw Error(out.reason+' '+JSON.stringify(g.draft?.eval?.conflicts).slice(0,300));
  const s=copy(g.serialize());
  return {sid,s};
};
const {sid,s}=process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3])):build();
const check=g=>{
 assert.equal(g.net.stations[sid].name,'保留自定义站名');
 assert.equal(g.econ.funds,s.econ.funds);
 assert.deepEqual(copy(g.clock),s.clock);
 assert.deepEqual(Object.keys(g.net.lines),Object.keys(s.net.lines));
 assert.equal(g.city.clockY,s.clock.y+(s.clock.m-1)/12);
};
const g=C.Game.restore(copy(s));
check(g);
const fixture={x:9,y:17}, fac='bj_bjz', ref={...fixture,facilityId:fac}, target=C.Fac.accessPoint(C.Fac.byId(fac),g.city);
const old={goalRule:1,anchors:[ref,{x:0,y:13}],fac,spot:fixture,parts:[{anchors:[ref]}],progress:{count:2}};
const card={source:old, points:[fixture,{x:0,y:13}]};
const sameSpot={source:{fac,spot:fixture,anchors:[fixture]},points:[fixture]};
const jobs=C.Tasks.restore(copy({active:[old],offers:[old],done:[old],failed:[old],development:{plan:{hub:fac,points:[fixture]},needs:[card,sameSpot],stories:[card],history:[card]}}));
jobs.upgradeGoals(g);
jobs.upgradeGoals(g);
const point=p=>assert.deepEqual([p.x,p.y],[target.x,target.y]);
for(const task of [...jobs.active,...jobs.offers,jobs.development.needs[0].source]){
 point(task.spot);point(task.anchors[0]);point(task.parts[0].anchors[0]);
 assert.equal(task.progress.count,2);assert.equal(task.anchors[1].y,13);
}
for(const t of [...jobs.development.stories,...jobs.development.needs,jobs.development.plan])point(t.points[0]);
assert.equal(jobs.done[0].spot.x,9);assert.equal(jobs.failed[0].spot.x,9);
assert.equal(jobs.development.history[0].points[0].x,9);
console.log('PASS task migration and legacy save',root);
const plan=C.StationDesign.plan(g.net,sid,g.city),st=g.net.stations[sid];
const q=H.near(g.city,st,g.year()).find(x=>x.id===fac);
assert(q);
plan.hubs=[H.propose(q,plan)];
const result=C.StationDesign.apply(g,sid,plan);
assert(!result.error,result.error);
const out=g.confirmDraft();assert(out.ok,out.reason);
const saved=copy(g.serialize()),h=C.Game.restore(copy(saved));
check(h);
const station=h.net.stations[sid];
assert.deepEqual(copy(station.design.hubs),saved.net.stations[sid].design.hubs);
assert.equal(H.active(h.city,station,station.design).length,1);
assert(!C.StationDesign.check(h,sid,C.StationDesign.plan(h.net,sid,h.city)).error);
const idx=h.compiled.sIndex.get(sid);
assert(h.compiled.stationFlow[idx].doors.some(d=>d.indoor===fac+':'));
assert.equal(H.phase(h.city,h.compiled,h.year()),H.phase(h.city,h.compiled,h.year()+1/12));
const clear=C.StationDesign.plan(h.net,sid,h.city);
delete clear.hubs;
const removal=C.StationDesign.apply(h,sid,clear);assert(!removal.error,removal.error);
const confirm=h.confirmDraft();assert(confirm.ok,confirm.reason);
assert(!h.net.stations[sid].design?.hubs?.length);
console.log('PASS build, serialize, restore, remove',station.design?.hubs?.[0]?.meters);

process.exit();
