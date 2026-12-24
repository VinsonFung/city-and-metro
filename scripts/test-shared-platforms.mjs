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
for (const name of ['settings','keys','corp','fleet','road-plan','agents','bgtransit','rail-view','render','tools']) if(fs.existsSync(p.join(dir,'js/'+name+'.js')))load('js/'+name+'.js');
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

{
  const {n,id,s,b}=hub();
  s.lv={[b]:'elevated'};
  M.setPlatOffset(s,b,0,-.4);
  const cc=M.compile(n,city),i=cc.sIndex.get(id);
  const renderer=Object.assign(Object.create(C.Renderer.prototype),{
    game:{net:n},metroOrder:{hubs:[{i,s}]},z:180,p3:true,underDepth:1,tEase:1,layerFade:0,
    view:{x0:0,x1:20,y0:0,y1:20},w:2000,h:2000,stPx:[],lineFormOf:()=>null,lineWidthPx:()=>5,
    P:(x,y,h,o={})=>Object.assign(o,{x:1000+(x-s.x)*180,y:1000+(y-s.y-h)*180})
  });
  const ctx=new Proxy({},{get:(o,k)=>o[k]??(()=>{})});
  const draw=(under,edit=false)=>{
    renderer.stPx[i]={x:1000,y:1000,id,r:10};
    renderer.drawInterchanges(ctx,cc,{tools:{tool:edit?'edit':'select'},selection:edit?{kind:'station',id}:null},{xLinks:[]},under,1);
    return renderer._platHits.slice();
  };
  const above=draw(0);
  assert.equal(above.length,1);
  assert.equal(renderer.stPx[i].labelY,above[0].y);
  assert.equal(renderer.pickStation(1000,1000),null);
  assert.equal(renderer.pickStation(above[0].x,above[0].y),id);
  const below=draw(1);
  assert.equal(below.length,2);
  assert.equal(renderer.pickStation(above[0].x,above[0].y),null);
  assert.equal(renderer.pickStation(below[0].x,below[0].y),id);
  assert.equal(draw(0,true).length,3);
  renderer.p3=false;
  assert.equal(draw(0).length,0);
  assert.equal(renderer.pickStation(1000,1000),id);
  assert.ok(renderer.stPx[i].r<=11);
  console.log('PASS interchange icon, separate layer labels, picking and editable platforms');
}

for(const [angle,dist,allowed] of [[0,10,true],[14,10,true],[15,30,true],[165,30,true],[16,10,false],[0,31,false]]){
  const {n,s,a,b,c,id}=hub('underground',angle,dist);
  assert.equal(M.pairAllowed(n,s,a,b),allowed,angle+'° at '+dist+' m');
  assert.ok(!M.pairAllowed(n,s,a,c));
  assert.equal(!M.setShared(n,id,[a,b])?.error,allowed);
  M.pruneShared(n);
  assert.equal(!!s.xp,allowed);
}
for(const type of ['underground','elevated','surface']){
  const {n,s,id,a,b,c,r}=hub(type,0,0,type!=='surface');
  const before=M.compile(M.clone(n),city);
  assert.ok(!M.setShared(n,id,[a,b])?.error);
  M.pruneShared(n);
  assert.deepEqual([...s.xp],[a,b]);
  const after=M.compile(n,city),i=after.sIndex.get(id);
  assert.equal(M.xferKind(after,i,a,b).min,M.xferKind(before,i,a,b).min/2);
  assert.equal(M.xferKind(after,i,a,c).min,M.xferKind(before,i,a,c).min);
  if(type==='surface')continue;
  const tier=(station,line)=>M.platformTier(after.tiers,n.stations[station],line);
  assert.notEqual(tier(r,a),tier(r,b));
  assert.equal(tier(id,a),tier(id,b));
  assert.notEqual(tier(id,a),tier(id,c));
  const height=(sid,line)=>{
    const points=[...after.segs.values()].filter(({seg})=>seg.line===line&&(seg.a===sid||seg.b===sid))
      .map(({seg,h})=>seg.a===sid?h[0]:h[h.length-1]);
    assert.ok(points.length && points.every(h=>Math.abs(h-points[0])<1e-6));
    return points[0];
  };
  assert.ok(Math.abs(height(id,a)-height(id,b))<1e-6);
  assert.ok(Math.abs(height(r,a)-height(r,b))>1e-6);
  s.lv={[b]:'surface'};
  M.pruneShared(n);
  assert.ok(!s.xp && M.sharedIssue(n,s,a,b));
}
{
  const {n,s,a,b,c,id,r}=hub();
  M.setPlatformDir(n,id,c,0);
  assert.ok(!M.pairAllowed(n,s,a,b));
  M.setPlatformDir(n,id,c,Math.PI/2);
  M.setPlatOffset(s,a,0,10/C.CFG.CELL_M);
  assert.ok(!M.setShared(n,id,[a,b])?.error);
  assert.deepEqual(s.po[a],s.po[b]);
  assert.notEqual(s.po[a],s.po[b]);
  M.addSegment(n,b,id,r,[],'underground');
  M.pruneShared(n);
  assert.ok(!s.xp && M.sharedIssue(n,s,a,b));
}
{
  const {n,id,a,b}=hub();
  g.edit(net=>{Object.assign(net,n)});
  assert.ok(g.confirmDraft().ok);
  assert.ok(!g.edit(net=>M.setShared(net,id,[a,b]))?.error);
  assert.equal(g.draftEval().items.filter(v=>v.kind==='upgrade' && v.ref===id).length,1);
  assert.ok(g.undo() && !g.draft.net.stations[id].xp);
  assert.ok(g.redo() && g.confirmDraft().ok);
  const restored=C.Game.restore(JSON.parse(JSON.stringify(g.serialize())));
  assert.deepEqual([...restored.net.stations[id].xp],[a,b]);
  restored.edit(net=>M.setShared(net,id,null));
  assert.ok(restored.confirmDraft().ok && !restored.net.stations[id].xp);
}
console.log('PASS three-line interchange, limits, local heights, transfer costs, undo, restore and separation');
process.exit(0);
