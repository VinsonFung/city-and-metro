// node scripts/test-hub-airports.mjs <game root> [map ...]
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
const requested = process.argv.slice(3).filter(a => !a.startsWith('--'));
function open(id) {
  if (!C.geoReady(id)) {
    load('js/geo_' + id + '.js');
    Object.assign(C.MAPS[id].geo, C.GEOS[id]);
    C.GEOS[id] = C.MAPS[id].geo;
  }
  C.useMap(id);
}


// Use actual airport polygons. A terminal can be outside its own runway area.
const cases={mz:['mz_mfm','mz_zuh'],xm:['xm_xiang'],bj:['bj_pkx','bj_pek'],gz:['gz_newair'],hz:['hz_xsair'],tp:['tp_tsa','tp_tpe'],mi:['mi_mia']};
for (const id of requested.length?requested:Object.keys(cases)){
  open(id);
  const city=new C.City(),year=2029.5;
  city.generate(20241006,year);city.unlockAll=true;city.clockY=year;
  const list=C.Fac.list(city);
  for(const key of cases[id]){
    const f=list.find(a=>a.id===key);
    const rw=f.rw;
    const x=rw?(rw[0][0]+rw[1][0])/2:f.x,y=rw?(rw[0][1]+rw[1][1])/2:f.y;
    const c=city.cellAt(x,y),rg=city.regions[city.region[c]];
    const net=(type)=>{
      const n=M.empty(),l=M.newLine(n);
      const add=xx=>M.addStation(n,xx,y,{type:'underground',size:'M'},city);
      M.addSegment(n,l,add(x-3),add(x+3),[],type);
      return n;
    };
    const check=(draft,off=M.empty())=>M.evaluate(draft,off,city,city.clockY).conflicts.filter(c=>c.type==='airport');
    const nn=net('surface'),conflict=check(nn)[0];
    assert(conflict?.msg?.includes('机场'),key+' '+rg.name+' '+conflict?.msg);
    assert(conflict.fixes.some(a=>a.value==='underground'));
    assert(check(net('elevated')).length);
    assert(!check(net('underground')).length);
    assert(!check(copy(nn),nn).length,'existing line '+key);
    assert(!conflict.msg.includes('undefined'));
    if(rg.hub){
      const site=M.checkSite(city,x,y,'elevated');assert(!site.ok,key+' '+site.msg);
      if (f.open>1900 && key!=='tp_tpe'){
        city.clockY=f.open-1/12;assert(!check(nn).length,'not yet open '+key);
        city.clockY=year;assert(check(nn).length,'stale cache '+key);
      }
    }
    console.log('PASS',key,conflict.msg);
  }
  if(id==='mi'){
    const k=city.regions.findIndex(r=>r.id==='port'),c=city.region.indexOf(k);
    assert(k>=0&&c>=0);const x=c%city.W,y=Math.floor(c/city.W)+.5;
    assert.equal(M.geomFromControl([[x,y],[x+1,y]],'surface',city).airM,0);
  }
}
process.exit();
