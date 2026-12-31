// node scripts/test-hub-links.mjs . [map ...]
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
for(const f of ['settings','corp','fleet','takeover','render'])load('js/'+f+'.js');

const H = C.HubLinks;load('js/hub-view.js');
const copy = o => JSON.parse(JSON.stringify(o));
const requested = process.argv.slice(3).filter(a => !a.startsWith('--'));
function open(id) {
  if (!C.geoReady(id)) {
    load('js/geo_' + id + '.js');
    Object.assign(C.MAPS[id].geo, C.GEOS[id]);
    C.GEOS[id] = C.MAPS[id].geo;
  }
  C.useMap(id);
}


const cities=Object.keys(C.HubSites);
assert.equal(cities.length,24);
for(const id of ['tutorial'])assert.equal(H.near({mapId:id},{},2030).length,0);
let airports=0,rail=0,total=0,indoor=0,drawn=0,maxInstances=0;
for(const id of requested.length?requested:cities){
  open(id);
  const city=new C.City(),year=2025.92,table=C.HubSites[id];
  city.generate(20241006,year);
  const model=new C.Model(city,{deferDemand:true});
  model.setYear(year);
  const buildings=H.buildings(city,year),scene=new Map(buildings.map(q=>[H.key(q),q]));
  assert.equal(scene.size,buildings.length,'one building per terminal');
  if(id==='ld')assert(scene.has('ld_lhr:t2b')&&!scene.has('ld_lhr:t5c'));
  if(id==='ber')assert.deepEqual([...scene.get('ber_hbf_f:').tracks],[2,-2]);
  if(id==='bj')assert.equal(scene.get('bj_pkx:pkx').room.floor,-1);
  const fn=model.buildFacNodes(),stations=[];
  const known=new Set(),aa=new Set(),rr=new Set();
  const byId=new Map(C.Fac.list(city).map(f=>[f.id,f]));
  for(const [key,row] of Object.entries(table)){
    const f=byId.get(key);
    assert(f&&!f.ext&&f.t===(row.airport?'air':'rail'),key);
    if(row.airport)aa.add(row.airport);else rr.add(key.replace(/_old$/,''));
    // 在同一地形上只切换设施时钟，覆盖停用旧址和未来航站楼的编号及停用时的降级。
    if(f.close!=null||f.open>year){
      const when=f.close!=null?f.close-.12:f.open+.12;
      const terminal=C.Fac.terminals(f,when)[0]||f;
      const q=H.near(city,terminal,when).find(q=>q.id===key);
      if(q){
        const design={hall:-1},link=H.propose(q,design);
        design.hubs=[link];
        const stopped=f.close??(f.open-.12);
        const net={stations:[{design}]};
        assert.notEqual(H.phase(city,net,when),H.phase(city,net,stopped),key);
        H.access(city,{x:terminal.x,y:terminal.y,design},stopped,{ids:[key],list:[f]},null,
          ()=>assert.fail('inactive link '+key));
      }
    }
    if(!C.Fac.active(f,year,city))continue;
    const terms=C.Fac.terminals(f,year);
    for(const a of terms.length?terms:[f]){
      let site;
      for(let r=.7;r<=4&&!site;r+=.2)for(let d=0;d<12;d++){
        const x=a.x+Math.cos(d*Math.PI/6)*r,y=a.y+Math.sin(d*Math.PI/6)*r;
        if(!M.checkSite(city,x,y,'underground').ok)continue;
        const q=H.near(city,{x,y},year).find(q=>q.id===key&&q.term===(a.t?.id||''));
        if(q){site={x,y,q};break;}
      }
      if(!site)continue;
      known.add(key);
      const {x,y,q}=site,p={hall:-1},l=H.propose(q,p);
      for(const lang of ['zh-CN','zh-TW','en']){
        C.I18n.apply(lang);const title=H.name(q);
        assert(title&&!/null|undefined/.test(title)&&!(lang==='en'&&/\p{Script=Han}/u.test(title)),title);
      }
      C.I18n.apply('zh-CN');
      const other=scene.get(H.key(q));
      assert(other,key+' missing underground');
      for(const port of q.ports){
        const world=other.ports[port.i];
        assert(Math.hypot(port.x+x*C.CFG.CELL_M-world.x,port.y+y*C.CFG.CELL_M-world.y)<1e-6,key);
        if(q.curved)assert(q.wings.some(a=>{
          const u=port.x-a.x,v=port.y-a.y;
          return Math.abs(a.c*u+a.s*v)<=a.w/2&&Math.abs(a.c*v-a.s*u)<=a.d/2;
        }),key+' atrium');
      }
      const route=H.route(q,p,l);
      assert(!H.route(q,p,{...l,level:1}).legal);
      if(row.airport)assert(!H.route(q,{hall:1},{...l,level:1}).legal);
      else if(q.room.floor>=0)assert(H.route(q,{hall:1},{...l,level:1}).legal);
      const elevated=H.route(q,p,{...l,kit:'lift'});
      if(route.rise)assert(elevated.cap<route.cap&&elevated.minutes>route.minutes);
      const mixed=copy({hubs:[l]});mixed.hubs[0].port=5;
      assert(!H.valid(mixed.hubs));
      assert(route.legal&&route.minutes>0,key);
      const belt=H.route(q,p,{...l,belt:true});
      assert(belt.minutes<=route.minutes+.0001,key);
      p.hubs=[l];
      const st={x,y,type:'underground',design:p};
      assert(H.valid(p.hubs)&&!H.valid([l,l]));
      assert(!H.check({city,model},st,p),key);
      assert(H.rate(l,-1)>0);
      let count=0;
      const point=xs=>assert(xs.every(Number.isFinite),key);
      const box=(a,...args)=>{point([a.x,a.y,a.c,a.s,...args.slice(0,6)]);count++;};
      const beam=(a,b)=>{point(a);point(b);count++;};
      C.HubView.solid({q,l,built:true,r:route,roof:true},p,{box,beam,low:false,visible:()=>true,level:null,gap:10});
      assert(count>10&&count<1600,key+' '+count);
      maxInstances=Math.max(maxInstances,count);drawn++;
      const opts={box,beam,low:true,visible:()=>true,level:null,gap:10};
      count=0;C.HubView.solid({q:other},{hall:-1},opts);const body=count;
      count=0;C.HubView.solid({q,l,r:route,linkOnly:true},p,opts);const link=count;
      count=0;C.HubView.solid({q,l,r:route},p,opts);
      assert(body&&link&&count===body+link,key+' duplicate mesh');
      const draft=copy(p);delete draft.hubs[0].climb;
      assert(!H.check({city,model},{x,y},draft));
      assert.equal(draft.hubs[0].climb,Math.abs(route.end.floor-route.level));
      assert.equal(new Set(q.ports.map(t=>[Math.round(t.x),Math.round(t.y)].join())).size,3);
      const old=copy(draft);delete old.hubs[0].climb;
      const rate=H.rate(old.hubs[0],old.hall);
      assert.equal(rate,H.rate({...old.hubs[0],climb:1},old.hall));
      const moved={x:x+12,y,type:'underground',design:old};
      assert.equal(H.active(city,moved,old,year).length,0,'inactive beyond 900m');
      assert.equal(H.check({city,model},moved,copy(old)),'','retain old route');
      assert(H.check({city,model},{x:moved.x,y},copy(old)),'disallow new route');
      const previous=copy(draft);
      const unchanged=copy(draft);
      assert(!H.check({city,model},{x,y,design:previous},unchanged));
      assert.deepEqual(unchanged,previous,'stable cost after reload');
      const invalid=copy(st);invalid.design.hubs[0].term='unavailable';
      H.access(city,invalid,year,fn,null,()=>assert.fail('stale link'));
      if(fn.ids.includes(key)){
        let w=0;H.access(city,st,year,fn,null,(k,min)=>{assert.equal(fn.ids[k],key);w=min;});
        assert(w>0,key);stations.push({...st,key});
      }
    }
    assert(known.has(key),key+' has no accessible public entrance');
  }
  assert(aa.size>=1&&aa.size<=2&&rr.size>=1&&rr.size<=3);
  airports+=aa.size;rail+=rr.size;
  const net={stations,serviced:stations.map(()=>true),links:[],routes:[],
    stJ:C.Juris?.on()?Int8Array.from(stations,s=>C.Juris.at(city,s.x,s.y)):null,stationLines:stations.map(()=>new Set([0]))};
  model.buildZones(net);
  const acc=model.computeAccess(net);
  for(const [s,st] of stations.entries()){
    const k=fn.ids.indexOf(st.key),a=acc.zl[model.Z+k]||[];
    assert.equal(new Set(a.map(o=>o.s)).size,a.length,st.key);
    if(!a.some(o=>o.s===s)){
      // A large airport can exceed the solver's shortlist. Verify each omitted station alone.
      const solo=model.computeAccess({...net,stations:[st],serviced:[true],stationLines:[new Set([0])],stJ:net.stJ?.slice(s,s+1)});
      assert.equal(solo.zl[model.Z+k]?.length,1,st.key);
    }
    assert(a.every(o=>Number.isFinite(o.w)&&o.w>=0));
    if(a.find(o=>o.s===s)?.indoor)indoor++;
    total++;
  }
  console.log(id,known.size,'sites',stations.length,'links');
}
if(!requested.length){assert.equal(airports,37);assert.equal(rail,67);assert(indoor>0);}
console.log({airports,rail,total,indoor,drawn,maxInstances});
process.exit();
