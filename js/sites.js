'use strict';
// 正式地图的场地与楼群，单位为地图原点起算的米。仅引用地理要素与当期设施，不写入城市模拟和存档。
(function(CM) {
  const api=CM.NativeMap,{box,contains,near,area,intersects,space,random,overlap}=api.Land;
  const E=api.Estate,cell=CM.CFG.CELL_M,rad=Math.PI/180;
  const styles={campus:'college',hospital:'clinic',garden:'garden',park:'garden',stadium:'sports',
    expo:'halls',conference:'halls',mall:'retail',rail:'station',station2:'station',station:'station',
    cluster:'office',themepark:'themepark',memorial:'memorial'};
  const hypot=Math.hypot,clamp=(x,l,r)=>Math.max(l,Math.min(r,x));
  const dist=(a,b)=>hypot(a[0]-b[0],a[1]-b[1]);
  const anchors=new WeakMap();
  function frame(x,y,angle) {
    const c=Math.cos(angle),s=Math.sin(angle);
    return (u,v)=>[x+u*c-v*s,y+u*s+v*c];
  }
  function indexes(city) {
    const geo=CM.Geo;
    let old=anchors.get(city);
    if (old && old.raw===city.roadWays && old.water===geo.water) return old;
    const index=list=>geo.buckets(list,4,city.W,city.H);
    old={raw:city.roadWays,water:geo.water,roads:CM.RoadPlan.geometry(city),rail:index(geo.rail),
      banks:index(geo.view("water")),streams:index(geo.waterLines),parks:index(geo.parks),prepared:new Map()};
    anchors.set(city,old);
    return old;
  }
  // 将邻近线段的投影与方向留给院门、建筑朝向和站房。道路与轨道在场地之外不延伸。
  function nearest(p,a,b) {
    const dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy;
    const t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(l||1),0,1);
    return [a[0]+dx*t,a[1]+dy*t];
  }
  function polyline(p) {
    const out=[];
    for (let j=0;j<p.length;j+=2) out.push([p[j]*cell,p[j+1]*cell]);
    if (out.length>2 && dist(out[0],out.at(-1))<.01) out.pop();
    return out;
  }
  function surroundings(city,index,center,radius,year,station) {
    const geo=CM.Geo,[x,y]=center,bounds=[x-radius,y-radius,x+radius,y+radius];
    const nearby=bk=>geo.query(bk,...bounds.map(v=>v/cell));
    const obstacles=space(),roads=[],tracks=[];
    let hasWater=false;
    function lines(p,pad,kind,weight=0,closed=false,access=true) {
      for (let j=closed?0:2;j<p.length;j+=2) {
        const k=j?j-2:p.length-2, ax=p[k]*cell,ay=p[k+1]*cell,bx=p[j]*cell,by=p[j+1]*cell;
        if (Math.min(ax,bx)>bounds[2] || Math.max(ax,bx)<bounds[0] ||
            Math.min(ay,by)>bounds[3] || Math.max(ay,by)<bounds[1] || (ax===bx && ay===by)) continue;
        const a=[ax,ay],b=[bx,by];
        const source=obstacles.reserve(null,kind,[a,b],pad);
        if (!weight) continue;
        const q=nearest(center,a,b),d=dist(q,center),angle=Math.atan2(by-ay,bx-ax);
        const edge={source,access,a,b,pad,q,d,angle,weight,len:dist(a,b)};
        if (kind==='track') tracks.push(edge);
        else {roads.push(edge);source.road=edge;}
      }
    }
    for (const i of nearby(city.roadWayBk)) {
      const w=index.roads.ways[i],g=city.roadGroups[w.g];
      if (index.roads.duplicate.has(i) || g.flags&2 || g.sim) continue;
      const road=CM.RoadPlan,half=cell*road.width(g.cls,g.flags)*road.scale(w.one,g.flags)/2;
      lines(w.p,half+3,'road',g.flags&4?1.4:g.cls,false,!(g.flags&5));
    }
    for (const i of nearby(geo.streetBk)) lines(geo.streets[i].p,5.8,'street',1);
    for (const i of nearby(index.rail)) {
      const rail=geo.rail[i];
      if (rail.flags&2) continue;
      lines(rail.p,station?6:10,'track',station && CM.City.railActiveAt(rail,year)?1:0);
    }
    for (const i of nearby(index.banks)) {
      const water=geo.view("water")[i];
      if (!intersects(water.bbox,bounds.map(v=>v/cell))) continue;
      hasWater=true;
      for (const r of water.rings) lines(r.p,4,'bank',0,true);
    }
    for (const i of nearby(index.streams)) {
      const r=geo.waterLines[i];
      lines(r.p,Math.max(4,r.w*cell/2+2),'bank');
    }
    // 除岸线碰撞外还检查整栋落在水中的情况，保留河心岛的内环。
    function submerged(p) {
      const x=p[0]/cell,y=p[1]/cell;
      return city.cellAt(x,y)<0 || city.waterAt(x,y)>0 || (hasWater && CM.Buildings.inWater(x,y));
    }
    const score=r=>r.d+Math.max(0,52-r.len)*.55+(r.weight===1?25:0);
    roads.sort((a,b)=>score(a)-score(b));
    tracks.sort((a,b)=>score(a)-score(b));
    return {obstacles,roads,tracks,submerged};
  }

  function parkRing(index,p,lm) {
    const x=p[0]/cell,y=p[1]/cell;
    let best=null,rank=-Infinity;
    for (const i of CM.Geo.query(index.parks,x-.75,y-.75,x+.75,y+.75)) {
      const park=CM.Geo.parks[i];
      for (const r of park.rings) if (r.outer) {
        const poly=polyline(r.p),m2=Math.abs(area(poly));
        if (m2<4000 || m2>3300000) continue;
        const named=park.name && (park.name===lm.name || lm.name?.includes(park.name));
        const inside=contains(poly,p);
        if (!inside && !(named && near(poly,p,180))) continue;
        const v=(inside?2:0)+(named?3:0)-Math.abs(Math.log(m2/(lm.w*lm.d)))*.24;
        if (v>rank) {best=poly;rank=v;}
      }
    }
    return best;
  }
  // 仅在已有街区内划出院落。沿近邻路缘退界，避免把道路延长成一条横穿城市的假街道。
  function clip(poly,p,n,min) {
    const side=a=>(a[0]-p[0])*n[0]+(a[1]-p[1])*n[1]-min;
    const out=[];
    for (let i=0,j=poly.length-1;i<poly.length;j=i++) {
      const a=poly[j],b=poly[i],u=side(a),v=side(b);
      if ((u>=0)!==(v>=0)) {
        const t=u/(u-v);
        out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
      }
      if (v>=0) out.push(b);
    }
    return out;
  }
  function boundary(env,center,angle,w,d,rng) {
    const xy=frame(...center,angle);
    let poly=[[-.5,-.29],[-.36,-.48],[.16,-.5],[.49,-.41],[.5,.34],[.35,.49],[-.26,.5],[-.48,.38]]
      .map(([u,v])=>xy(w*(u+.1*(rng()-.5)),d*(v+.1*(rng()-.5))));
    const min=Math.min(w,d)*.19,span=hypot(w,d)*.6;
    for (const {q,d:gap,pad,weight,len} of env.roads) {
      if (gap>span || gap-pad<min || len<12 || (weight<2 && span>330)) continue;
      const n=[(center[0]-q[0])/gap,(center[1]-q[1])/gap];
      const cut=clip(poly,q,n,pad);
      if (cut.length>=3 && Math.abs(area(cut))>w*d*.27) poly=cut;
    }
    return poly;
  }
  function platforms(source,env,site) {
    const {width,p,gap,angle}=source,xy=frame(...p,angle);
    const rows=[],links=[],step=8,limit=Math.floor(width*.52/step);
    const matches=q=>env.tracks.some(tr=>Math.abs(Math.cos(tr.angle-angle))>.95 && dist(q,nearest(q,tr.a,tr.b))<7.5);
    const safe=r=>{
      const poly=E.footprint(r);
      return poly.every(p=>contains(site.poly,p)) && !env.obstacles.hit(poly,.15,null,null,
        it=>it.kind==='track'?3.8:it.pad) && !env.submerged(r);
    };
    // 并行股道间距不等。先找靠站房这一侧的连续空隙，必要时用窄站台，弯道处提前收尾。
    let best=0,chosen=[];
    for(const depth of [7.8,4.6]) {
      for(let v=4.5+depth/2;v<gap-depth/2;v+=1.5) {
        const runs=[];let first=null,merit=0;
        for(let k=-limit;k<=limit+1;k++) {
          const u=k*step;
          const ok=k<=limit && matches(xy(u,v-depth/2-5)) && safe([...xy(u,v),step,depth,angle/rad]);
          if (ok && first==null) first=k;
          if (!ok && first!=null) {
            const w=(k-first)*step,offset=(k-1+first)*step/2;
            if (w>=24) {
              runs.push({w,depth,offset,v});
              merit+=w*(depth>=7?1:.85)*(1-(gap-v)*.003);
            }
            first=null;
          }
        }
        if(merit>best){chosen=runs;best=merit;}
      }
    }
    for(const {w,depth,offset,v} of chosen) {
      rows.push([...xy(offset,v),w,depth,angle/rad]);
      for(const dx of w>100?[-w*.25,w*.25]:[0]) {
        const d=gap-v-depth/2;
        if(d<.8)continue;
        const link=[...xy(offset+dx,gap-d/2),9,d,angle/rad];
        if (!env.obstacles.hit(E.footprint(link),.1,it=>it.kind==='building') && !env.submerged(link)) links.push(link);
      }
    }
    for(const r of rows.concat(links)) env.obstacles.reserve(r,'platform',E.footprint(r),1);
    return {rows,links};
  }

  function build(city,index,lm,year,reserved,hub) {
    const data=CM.DATA.groundSites?.[lm.id],style=data?.style || styles[lm.kind];
    if (!style) return;
    const campus=E.campus.has(style),garden=style==='garden',clinic=style==='clinic',station=style==='station';
    const center=hub?[hub.room.x,hub.room.y]:[lm.x*cell,lm.y*cell],rng=random('site:'+lm.id);
    const ring=data?.ring || (garden && parkRing(index,center,lm));
    const w=clamp(lm.w*(clinic?1.65:campus?1.12:1.28),100,1800);
    const d=clamp(lm.d*(clinic?1.7:campus?1.1:1.3),85,1450);
    const span=ring ? Math.max(...ring.map(q=>dist(q,center))) : hypot(w,d)*.7;
    const env=surroundings(city,index,center,Math.max(span+85,station?850:220),year,station);
    const {roads,tracks,obstacles,submerged}=env;
    const primary=roads.find(r=>r.weight>=2 && r.len>18 && r.d<span+50) || roads[0];
    const heading=primary ? primary.angle-Math.round(primary.angle/(Math.PI/2))*(Math.PI/2) : 0;
    let angle=data?.main ? data.main[4]*rad : lm.rot ? lm.rot*rad : heading;
    let poly=ring,main=null,platform=null;
    const wings=[],yards=[],placed=[];
    const fixed=r=>r.slice(0,5);
    function clear(r,inside=true,margin=2) {
      const q=E.footprint(r);
      if (inside && (!q.every(p=>contains(poly,p)) || near(poly,r,2))) return false;
      if (obstacles.hit(q,margin) || submerged(r)) return false;
      return true;
    }
    function occupy(r,kind) {
      const p=E.footprint(r);
      obstacles.reserve(r,kind,p,2.8); placed.push(r);
      return r;
    }
    function fit(r,factors,step,inside=true) {
      for (const scale of factors) {
        const count=step?13:1;
        for(let j=0;j<count;j++) {
          const a=j*2.399963,move=j?step*Math.sqrt(j/12):0;
          const p=[r[0]+Math.cos(a)*move,r[1]+Math.sin(a)*move,r[2]*scale,r[3]*scale,...r.slice(4)];
          if (clear(p,inside)) return p;
        }
      }
    }
    // 已有铁路是站房的基准。站房后墙平行站台，轨道始终从站房外通过。
    if (station) {
      for (const item of reserved.nearby([center[0]-950,center[1]-950,center[0]+950,center[1]+950]))
        obstacles.reserve(item.id,'earlier',item.poly,item.pad);
      let score=Infinity;
      for (const tr of tracks.slice(0,40)) {
        if (tr.d>800) continue;
        // 优先采用与设计器站场同向的背景股道，仍须通过水域、道路和既有建筑避让。
        const headingCost=hub?240*Math.abs(Math.sin(tr.angle-hub.angle)):0;
        for (const side of [1,-1]) for (const scale of [1,.76,.54,.36]) {
          const a=tr.angle+(side<0?Math.PI:0),xy=frame(...tr.q,a);
          const width=clamp(lm.w*.61,98,330)*scale,depth=clamp(lm.d*.38,45,106)*scale;
          for (const shift of [0,-.28,.28]) for (const gap of [18,33,51,74]) {
            const u=width*shift,p=xy(u,gap+depth/2),s=dist(p,center)+headingCost+tr.d*.3+Math.abs(u)*.42+gap*.84+(1-scale)*230;
            if (s>=score) continue;
            const r=[...p,width,depth,a/rad];
            if (!clear(r,false,3)) continue;
            score=s;main=r;angle=a;
            platform={p:xy(u,0),angle:a,gap,width};
          }
        }
      }
      if (main) {
        const xy=frame(main[0],main[1],angle),half=main[2]*.62,back=-main[3]/2-platform.gap+4,front=main[3]/2+clamp(main[2]*.27,24,80);
        poly=[[-half,back],[half,back],[half,front-14],[half-12,front],[-half+18,front],[-half,front-8]].map(q=>xy(...q));
      }
    }
    if (station && !main) return; // 没有启用中的地面铁路，保留原有地下或远期站点的表达。
    if (!poly) {
      // 先在邻近可建位置选中心，防止把十字路口直接当作场地中心。
      let anchor=center;
      for(let i=0;i<64;i++) {
        const a=i*2.4,r=Math.sqrt(i)*Math.min(w,d)*.061,p=[center[0]+Math.cos(a)*r,center[1]+Math.sin(a)*r];
        if (!submerged(p) && !obstacles.hit(api.Mesh.rect(...p,w*.21,d*.18,angle),3)) {anchor=p;break;}
      }
      poly=boundary(env,anchor,angle,w,d,rng);
    }
    const bounds=box(poly);
    if (!station) for (const item of reserved.nearby(bounds)) obstacles.reserve(item.id,'earlier',item.poly,item.pad);
    const square=Math.abs(area(poly)),extent=box(poly);
    const site={poly,gates:[],barriers:[],feature:{id:lm.id,kind:garden?'park':'landmark',name:lm.name,bounds,
      z:[0,Math.max(8,lm.h||20)],site:{style,paths:[],trunks:0,wings,yards,main:null}}};
    if (data?.architecture) site.architecture=data.architecture;
    if (station) {
      site.station={hall:lm.year<1990?'clock':'glass',platform};
      site.feature.z[1]=Math.max(lm.h||18,30);
      site.station.platform=platforms(platform,env,site);
    }
    const dims=campus?[Math.min(95,w*.21),Math.min(42,d*.15)] : clinic?[Math.min(102,w*.44),Math.min(43,d*.26)] :
        style==='halls'?[w*.41,d*.52]:style==='sports'?[Math.min(lm.w,w*.73,310),Math.min(lm.d,d*.7,245)] :
        style==='office'?[Math.min(lm.w*.5,84),Math.min(lm.d*.52,64)] :
        [Math.min(330,lm.w*.82),Math.min(250,lm.d*.79)];
    if (!main && !garden) {
      const ref=data?.main || [...center,...dims,angle/rad];
      main=fit(ref,[1,.84,.68,.52,.4],Math.min(160,Math.min(w,d)*.33));
      if (!main) {
        // 密集街区按真实街廓再找空处，不以重叠的大体量填满整个地块。
        for (let i=0;i<80 && !main;i++) {
          const u=rng(),v=rng(),p=[extent[0]+(extent[2]-extent[0])*u,extent[1]+(extent[3]-extent[1])*v];
          main=fit([...p,dims[0],dims[1],heading/rad],[.65,.45,.32],0);
        }
      }
    }
    if (main) {
      site.feature.site.main=occupy(fixed(main),'building');
      if (station) {
        const xy=frame(main[0],main[1],angle);
        const plaza=[...xy(0,main[3]/2+17),Math.min(110,main[2]*.62),20,angle/rad,0];
        if (clear(plaza)) yards.push(occupy(plaza,'yard'));
      }
    }
    function add(r,kind,factors=[1,.84],step=0) {
      const p=fit(r,factors,step);
      if (p) (kind==='yard'?yards:wings).push(occupy(p,kind));
      return !!p;
    }
    for (const r of data?.yards||[]) add(r,'yard',[1,.87,.72],22);
    for (const r of data?.wings||[]) add(r,'building',[1,.87,.72],18);
    const sample=()=>[extent[0]+(extent[2]-extent[0])*rng(),extent[1]+(extent[3]-extent[1])*rng()];
    // 有足够的临街空地才放入口广场，沿用园路求解的同一避让表。
    const commercial=style==='office'||style==='retail';
    if(main && !data && (commercial || clinic || style==='sports')){
      const xy=frame(main[0],main[1],main[4]*rad);
      const sides=[-1,1].map(s=>xy(0,s*(main[3]*.5+13)));
      if(primary)sides.sort((a,b)=>dist(a,primary.q)-dist(b,primary.q));
      for(const q of sides)if(add([...q,clamp(main[2]*.62,22,72),16,main[4],0],'yard',[1,.74]))break;
    }
    if (campus && !yards.some(q=>q[5]===1) && square>56000) {
      for (let i=0;i<90;i++) {
        const p=sample(),a=angle/rad+(i%2?90:0);
        if (add([...p,173,96,a,1],'yard',[1,.82])) break;
      }
    }
    if (campus && square>36000 && !yards.some(q=>q[5]===2)) {
      for(let i=0;i<40;i++) if(add([...sample(),42,24,angle/rad,2],'yard')) break;
    }
    // 楼群跟随最接近的街道并成组变化，同一场地跨缩放、日期、读档不重新掷点。
    let count=campus?clamp(Math.round(square/10500),4,112):clinic?clamp(Math.round(square/8200),3,15):
      style==='halls'?clamp(Math.round(square/26000),2,15):garden?clamp(Math.floor(square/97000),0,7):
      style==='sports'?4:commercial?clamp(Math.round(square/(style==='office'?7200:6800)),3,10):0;
    if (data?.wings?.length) count=Math.min(count,Math.ceil(data.wings.length*1.07));
    for (let attempt=0;attempt<count*10 && wings.length<count;attempt++) {
      const p=sample();
      if (!contains(poly,p)) continue;
      let a=angle,ds=Infinity;
      for (const road of roads) {
        const d=dist(p,nearest(p,road.a,road.b));
        if (d<ds && road.len>20) {ds=d;a=road.angle;}
      }
      a=(ds<105?a:angle)/rad+(rng()-.5)*(garden?28:8)+(rng()<.18?90:0);
      const long=style==='halls',office=style==='office';
      const width=garden?14+rng()*14:long?65+rng()*65:office?33+rng()*22:35+rng()*42;
      const depth=garden?10+rng()*6:long?36+rng()*17:office?25+rng()*14:15+rng()*10;
      const h=garden?6+rng()*4:long?17+rng()*7:office?(lm.h||86)*(.35+rng()*.52):clinic?18+rng()*29:11+rng()*15;
      const kind=campus?(rng()<.42?1:rng()<.52?2:3):clinic?8:long?6:garden?1:4;
      add([...p,width,depth,a,h,kind],'building',[1,.81]);
    }
    if (!garden && !main && !wings.length) return;
    api.siteWalks(site,env,placed,rng);
    return site;
  }

  function catalog(R,facilities,hubs,previous) {
    const g=R.game,city=g.city,yr=g.clock.y;
    if (!city.roadWays || !city.roadWayBk) return null;
    const index=indexes(city),items=[];
    CM.DATA.landmarks.forEach((lm,i)=>{if(city.landmarkOn[i]) items.push(lm);});
    for(const o of facilities) items.push(o.lm);
    for(const h of hubs) if(h.lm.kind==='station2') items.push(h.lm);
    const ids=items.filter(l=>styles[l.kind] || CM.DATA.groundSites?.[l.id]);
    const stamp=ids.map(l=>l.id+':'+l.x+','+l.y).join('|');
    const net=g.netVersion,terrain=city.terrainVer;
    if (previous && previous.stamp===stamp && previous.net===net && previous.terrain===terrain && previous.yr===yr) return previous;
    // 医院等小院区可能在大学或公园内。先保留站场与内院，外围楼栋再绕开它们。
    const railSites=CM.HubLinks?.buildings(city,g.year?.()??yr,true)||[];
    const priority=lm=>styles[lm.kind]==='station'?0:lm.kind==='hospital'?1:CM.DATA.groundSites?.[lm.id]?2:lm.fac?4:3;
    ids.sort((a,b)=>priority(a)-priority(b));
    const metro=space();
    for(const o of api.reserveMetro(R,g.compiled,cell)) metro.reserve(o.id,o.kind,o.poly,o.pad);
    const reserved=space(),byId=new Map(),cells=new Map(),trees=new Map(),list=[];
    for (const lm of ids) {
      const a=lm.x*cell,b=lm.y*cell,h=styles[lm.kind]==='station'?910:hypot(lm.w,lm.d)+(lm.generated?cell:0);
      const hub=styles[lm.kind]==='station'&&railSites.find(q=>lm.id==='st_'+q.id||
        (lm.name===q.f.name&&hypot(q.f.x-lm.x,q.f.y-lm.y)<3.2));
      const key=[lm.x,lm.y,lm.w,lm.d,terrain,styles[lm.kind]==='station'?yr:0,hub?.form||'',
        ...reserved.nearby([a-h,b-h,a+h,b+h]).map(o=>o.id)].join('/');
      let rec=index.prepared.get(lm.id);
      if (!rec || rec.key!==key) {
        let base=build(city,index,lm,yr,reserved,hub);
        if (!base && lm.generated && !CM.DATA.groundSites?.[lm.id]) {
          // 片区生成的商场和医院可能挤在同一格。只为这类虚拟设施搜索同片区的邻近空地。
          const c=city.cellAt(lm.x,lm.y);
          for (let j=1;j<=24 && !base;j++) {
            const r=Math.sqrt(j)*.19, a=j*2.399963;
            const x=lm.x+r*Math.cos(a),y=lm.y+r*Math.sin(a),k=city.cellAt(x,y);
            if (k<0 || city.region[k]!==city.region[c] || city.protectedId[k] ||
                city.landFrac[k]<.7 || city.waterAt(x,y) || city.lu[k]===CM.LU.AIRPORT || city.lu[k]===CM.LU.HILL) continue;
            base=build(city,index,{...lm,x,y},yr,reserved);
          }
        }
        index.prepared.set(lm.id,rec={key,base});
      }
      const base=rec.base;
      if (!base) continue;
      const bounds=base.feature.bounds,blocks=metro.nearby(bounds);
      const signature=blocks.map(v=>v.id+'/'+v.pad+'/'+v.poly.join(',')).join('|');
      if (rec.barriers!==signature) {
        rec.barriers=signature;
        const barriers=blocks.map(({poly,pad})=>({poly,pad}));
        rec.site=barriers.length ? {...base,barriers} : base;
      }
      const site=rec.site;
      byId.set(lm.id,site);list.push(site);
      reserved.reserve(lm.id,'plot',site.poly,3);
      const [l,t,r,d]=box(site.poly,site.gates.length?28:3).map(v=>Math.floor(v/cell));
      for(let y=Math.max(t,0);y<=Math.min(d,city.H-1);y++) for(let x=Math.max(l,0);x<=Math.min(r,city.W-1);x++) {
        const c=y*city.W+x;
        if(!cells.has(c))cells.set(c,[]);
        cells.get(c).push(site);
      }
      for (const p of site.trees||[]) {
        if (site.barriers.some(o=>overlap([p],o.poly,o.pad+5)))continue;
        const x=p[0]/cell,y=p[1]/cell,c=city.cellAt(x,y);
        if (c<0) continue;
        if (!trees.has(c)) trees.set(c,[]);
        trees.get(c).push([x,y]);
      }
    }
    // 底色从外到内铺，防止大院覆盖内部独立医院的平面。
    list.sort((a,b)=>Math.abs(area(b.poly))-Math.abs(area(a.poly)));
    if (previous && previous.list.length===list.length && previous.list.every((v,i)=>v===list[i])) {
      previous.net=net;previous.yr=yr;previous.stamp=stamp;previous.terrain=terrain;
      return previous;
    }
    for(const c of previous?.cells.keys()||[]) city.dirty.add(c);
    for(const c of cells.keys()) city.dirty.add(c);
    return {yr,net,stamp,terrain,byId,list,cells,trees,version:(previous?.version||0)+1};
  }
  function conflict(sites,rect) {
    if (!sites) return false;
    const p=api.Mesh.rect(rect.cx*cell,rect.cy*cell,2*rect.hl*cell,2*rect.hw*cell,rect.a);
    return sites.some(s=>overlap(p,s.poly,3) || s.gates.some(g=>overlap(p,[g.p,g.stop],3)));
  }
  function inside(sites,x,y) {
    return sites?.some(s=>contains(s.poly,[x*cell,y*cell])) || false;
  }
  function model(R,it,V) {
    const site=it.plot;
    if (!site) return;
    const lm=it.k!=null?CM.DATA.landmarks[it.k]:it.it.lm;
    const T=V.T,night=!!R.th.night;
    const rec=api.estate(site,lm,CM.Models3D,T,night,R.styleYear||R.game.clock.y,true);
    const group=rec.group,materials=new Set();
    group.scale.set(1/cell,1.55/cell,1/cell);
    group.traverse(o=>{
      if (!o.isMesh || !o.material) return;
      for (const m of Array.isArray(o.material)?o.material:[o.material]) materials.add(m);
    });
    return {group,custom:true,packed:!!rec.model?.packed,plot:site,night,ownedMaterials:[...materials],animate:rec.model?.animate};
  }
  function stationLandmark(city,f) {
    if (f.t!=='rail' || !f.name) return;
    return CM.DATA.landmarks.find((lm,i)=>city.landmarkOn[i] && styles[lm.kind]==='station' &&
      lm.name===f.name && hypot(lm.x-f.x,lm.y-f.y)<3.2);
  }
  // 机坪跟随已开放的登机位。只在机场用地内向已通航的跑道或既有滑行道接出联络道。
  function airside(city,year,airs,area,rwy) {
    const paths=[],strips=(CM.DATA.runways||[]).filter(r=>year>=r.from);
    if(rwy)strips.push({a:rwy[0],b:rwy[1]});
    const valid=([x,y])=>{
      const c=city.cellAt(x/cell,y/cell);
      return c>=0 && (city.lu[c]===CM.LU.AIRPORT || city.regions[city.region[c]]?.hub) &&
        !city.waterAt(x/cell,y/cell);
    };
    const pavement=(a,b,width,id)=>{
      const len=dist(a,b),angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
      if(len<1)return;
      const xy=frame(...a,angle),n=Math.ceil(len/35);
      for(let k=0;k<=n;k++)for(const s of [-.5,0,.5])if(!valid(xy(len*k/n,s*width)))return;
      paths.push([a[0]/cell,a[1]/cell,b[0]/cell,b[1]/cell,width/cell]);
      const mid=xy(len*.5,0);
      area(id).polys.push(api.Mesh.rect(...mid,len,width,angle));
      return true;
    };
    for(const h of airs){
      const lm=h.lm,xy=frame(h.x*cell,h.y*cell,(lm.rot||0)*rad),ends=[];
      if(lm.parts){
        for(const [x,y,nx,ny,length,bridge] of CM.TerminalStands(lm.parts)){
          const end=length+(bridge?38:22),p=xy(x+nx*end,y+ny*end);
          if(pavement(xy(x,y),p,length+12,h.fac))ends.push({p,dir:[p[0]-xy(x,y)[0],p[1]-xy(x,y)[1]]});
        }
      }else for(const s of [-1,1]){
        const p=xy(s*lm.w*.35,lm.d*.5),o=xy(s*lm.w*.35,0);
        ends.push({p,dir:[p[0]-o[0],p[1]-o[1]]});
      }
      const links=[];
      for(const r of strips){
        const a=r.a.map(v=>v*cell),b=r.b.map(v=>v*cell);
        for(const {p,dir} of ends){
          const q=nearest(p,a,b),d=dist(p,q);
          if(d<48 || d>690 || (q[0]-p[0])*dir[0]+(q[1]-p[1])*dir[1]<d*hypot(...dir)*.65)continue;
          links.push({p,q,d:d+(r.taxi?0:130)});
        }
      }
      const used=[];
      for(const {p,q} of links.sort((a,b)=>a.d-b.d)){
        if(used.some(u=>dist(u,p)<180))continue;
        if(pavement(p,q,27,h.fac))used.push(p);
        if(used.length>=2)break;
      }
    }
    return paths;
  }
  // 商圈借用已有街坊，楼基、门前步道和道路避让不另做一套。重叠范围按相对距离归属。
  function districts(city,year,plots,airs,rwy) {
    if(!CM.Fac || city.mapId==='tutorial')return null;
    const byCell=new Map(),byId=new Map(),LU=CM.LU;
    const area=id=>{
      if(!byId.has(id))byId.set(id,{polys:[],cells:[]});
      return byId.get(id);
    };
    for(const f of CM.Fac.list(city)){
      if(f.ext || f.gen || !CM.Fac.active(f,year,city))continue;
      const site=plots?.byId.get(f.lmK>=0?CM.DATA.landmarks[f.lmK]?.id:'fac_'+f.id);
      if(site && ['uni','stadium','hosp','venue','cbd','shop'].includes(f.t))area(f.id).polys.push(site.poly);
      if(f.t!=='cbd' && f.t!=='shop' || f.life && f.r<.8)continue;
      const age=year-f.open,phase=age<4?1:age<12?2:3;
      const radius=clamp(f.r*1.25+.42,1.2,3.6)*(.7+.1*phase);
      for(let j=Math.max(0,Math.floor(f.y-radius));j<Math.min(city.H,f.y+radius);j++)
        for(let i=Math.max(0,Math.floor(f.x-radius));i<Math.min(city.W,f.x+radius);i++){
          const c=j*city.W+i,d=hypot(i+.5-f.x,j+.5-f.y)/radius;
          if(d>1 || city.landFrac[c]<.55 || city.protectedId[c] || !city.street[c] ||
             ![LU.RES,LU.COM,LU.MIX].includes(city.lu[c]) || (byCell.get(c)?.d??2)<=d ||
             city.crossesRiver(f.x,f.y,i+.5,j+.5))continue;
          byCell.set(c,{id:f.id,d,phase,office:f.t==='cbd'});
        }
    }
    for(const [c,o] of byCell)area(o.id).cells.push(c);
    for(const h of airs){
      const lm=h.lm,xy=frame(h.x*cell,h.y*cell,(lm.rot||0)*rad);
      const a=area(h.fac);
      if(lm.parts){
        for(const p of lm.parts){
          const outline=CM.TerminalOutline(p);
          if(outline?.length>2)a.polys.push(outline.map(([x,y])=>xy(x,y)));
        }
      }else{
        const end=Math.max(lm.d*.5,(lm.rwOff||0)-95);
        a.polys.push([xy(-lm.w/2,-lm.d/2),xy(lm.w/2,-lm.d/2),xy(lm.w/2,end),xy(-lm.w/2,end)]);
      }
    }
    return {byCell,byId,airside:airside(city,year,airs,area,rwy)};
  }
  function districtPolys(R,id,view) {
    const a=R._facm?.districts?.byId.get(id);
    if(!a)return [];
    const polys=a.polys.slice(),W=R.game.city.W;
    for(const c of a.cells){
      const i=c%W,j=Math.floor(c/W);
      if(view && (i+1<view.x0 || i>view.x1 || j+1<view.y0 || j>view.y1))continue;
      for(const b of R.cellBuildings(c)||[]){
        if(!b[13])continue;
        polys.push(api.Mesh.rect((i+(b[0]+b[2])/2)*cell,(j+(b[1]+b[3])/2)*cell,
          (b[2]-b[0])*cell,(b[3]-b[1])*cell,b[6]||0));
      }
    }
    return polys;
  }
  CM.GroundSites={districts,districtPolys,stationLandmark,usesPlot:kind=>!!styles[kind],catalog,conflict,inside,model};
})(window.CM);
