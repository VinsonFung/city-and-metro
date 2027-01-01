'use strict';
// 设计站内换乘、站外步行接驳和客流预览共用一套以米和分钟为单位的路径。
// 编译只为定制站保存汇总与少量路径，既有站继续使用原线网与计时。
(function (CM) {
  const S=CM.StationFlow={}, M=CM.Metro, CFG=CM.CFG;
  const cap={stairs:10500,escalator:13500,lift:1800,gate:9000,hall:15000};
  const tr=(zh,en)=>CM.I18n?.get?.()==='en'?en:zh;
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const at=(p,floor=p.floor)=>({x:p.x,y:p.y,floor});
  const avg=a=>a.reduce((s,v)=>s+v,0)/Math.max(1,a.length);
  const sum=a=>a.reduce((s,f)=>s+f.cap,0);
  const vertical=(n,kind)=>n===0?0:kind==='lift'?.43+.12*n:kind==='escalator'?.12+.34*n:.11+.46*n;
  const canUse=(f,to)=>f.kind!=='escalator'||!f.dir||f.dir==='both'||(f.dir==='up')===(to>f.floor);

  function carsOf(net,p) {
    const line=net.lines[p.lid];
    return (line&&M.sysOf(line)?.carsBySize?.[p.pl])||CFG.metro.carsBySize[p.pl];
  }
  S.hasScreen=(net,plan,p)=>plan.facilities.some(f=>f.kind==='screen'&&CM.StationDesign.screenFits(net,p,f,plan));
  const doorCapacity=27000;
  function shares(values,fallback){
    const n=values.length,total=values.reduce((a,b)=>a+b,0);
    return total>0?values.map(x=>x/total):fallback||values.map(()=>1/n);
  }
  // 估计地块在本站各出入口的分配比例，不增加全站客流。出入口朝向仅影响转弯成本。
  // 限制在步行圈局部，复用仿真里已启用的设施索引，不遍历全图。
  function catchment(city,st,doors,model){
    const bins=doors.map(()=>[0,0,0,0]),u=CFG.CELL_M,range=Math.min(950,CFG.walk.maxAccessM);
    const weights=[],seen=new Set(),fn=model?.fn;
    const add=(x,y,home,work,school,shop)=>{
      const dx=(x-st.x)*u,dy=(y-st.y)*u;
      if(dx*dx+dy*dy>range*range)return;
      let total=0;
      for(let j=0;j<doors.length;j++){
        const d=doors[j];
        if(d.indoor||d.directOnly){weights[j]=0;continue;}
        const a=dx-d.pos.x,b=dy-d.pos.y,m=Math.hypot(a,b);
        const forward=(a*d.cos+b*d.sin)/Math.max(1,m);
        const value=m>CFG.walk.maxAccessM?0:Math.exp(-m/104)*(1+.25*forward);
        weights[j]=value;total+=value;
      }
      if(!total)return;
      const weight=Math.exp(-Math.hypot(dx,dy)/430)/total;
      for(let j=0;j<doors.length;j++){
        const k=weights[j]*weight,r=bins[j];
        r[0]+=k*home;r[1]+=k*work;r[2]+=k*school;r[3]+=k*shop;
      }
    };
    if(city?.pop&&doors.length){
      const w=city.W,r=range/u,lu=CM.LU;
      for(let j=Math.max(0,Math.floor(st.y-r));j<Math.min(city.H,st.y+r);j++)
        for(let i=Math.max(0,Math.floor(st.x-r));i<Math.min(w,st.x+r);i++){
          const c=j*w+i,t=city.lu?.[c];
          if(t===lu.WATER||city.cellLocked?.(c))continue;
          const jobs=city.jobs?.[c]||0;
          const school=t===lu.INST?jobs*.65:0,shop=t===lu.COM?jobs*.36:t===lu.MIX?jobs*.18:0;
          add(i+.5,j+.5,city.pop[c]||0,jobs-school-shop,school,shop);
          for(const k of fn?.cellFac?.get(c)||[]){
            if(seen.has(k))continue;
            seen.add(k);
            const item=fn.list[k];
            if(item.ext||fn.link?.[k]===0)continue;
            const size=Math.min(5500,1200*Math.max(.6,item.r||1));
            if(item.t==='school'||item.t==='uni')add(item.x,item.y,0,0,size,0);
            else if(item.t==='cbd'||item.t==='industry'||item.t==='tech')add(item.x,item.y,0,size,0,0);
            else if(item.t==='shop'||item.t==='venue'||item.t==='market')add(item.x,item.y,0,0,0,size);
          }
        }
    }
    // 仅服务场地的站口不分配居民。按目的地分摊该站已有客流，不增加全站需求。
    if(doors.some(d=>d.directOnly)){
      const total=new Map();
      for(const d of doors)if(d.directOnly)total.set(d.direct.id,(total.get(d.direct.id)||0)+1/(1+d.direct.walk/300));
      for(const [j,d] of doors.entries())if(d.directOnly){
        const weight=1200/(1+d.direct.walk/300)/Math.max(1,total.get(d.direct.id));
        bins[j]=[0,weight,0,weight];
      }
    }
    // 先分配街道吸引量，再按交通模型胜出的场地路径估算室内口的份额。
    // 只拆分已有进出站人次。同一场地多个航站楼不会重复增加客流。
    if(fn&&doors.some(d=>d.indoor)){
      const k=model.net?.C?.sIndex?.get(st.id);
      const seenHubs=new Set();
      for(const [j,d] of doors.entries())if(d.indoor){
        const i=fn.ids.indexOf(d.facility);
        if(i<0)continue;
        const match=model.net?.acc?.zl?.[model.Z+i]?.find(o=>o.s===k);
        if(match?match.indoor!==d.indoor:seenHubs.has(i))continue;
        seenHubs.add(i);
        const demand=Math.min(45000,Math.max(800,CM.Fac.pax(fn.list[i],model.year)*.13));
        bins[j]=[demand*.4,demand*.4,0,demand*.2];
      }
    }
    return bins;
  }
  // 早晚高峰、平峰、周末的相对吸引强度。办公与学校以工作日通勤为主，商业在周末更突出。
  const mix={
    am:[[1,.12,.1,.18],[.14,1,1.3,.4]],
    pm:[[.2,1,.72,.65],[1,.14,.08,.58]],
    day:[[.64,.49,.5,.77],[.45,.58,.58,1]],
    weekend:[[.84,.17,.15,.96],[.64,.22,.17,1.25]]
  };
  const slot=(dt,k)=>dt==='we'?'weekend':k===0?'am':k===2?'pm':'day';
  function demandShares(bins,period){
    return (mix[period]||mix.day).map(([h,w,s,c])=>shares(bins.map(b=>h*b[0]+w*b[1]+s*b[2]+c*b[3])));
  }
  // 可达设施按组数、通行能力与绕行时间分流，避免所有人涌入最短路径上的一部电梯。
  function distribute(options) {
    const shortest=Math.min(...options.map(o=>o.min));
    let total=0,min=0,best;
    for(const o of options){
      o.weight=o.cap*Math.exp(-2.1*(o.min-shortest));
      total+=o.weight;
      if(!best||o.weight>best.weight)best=o;
    }
    for(const o of options){o.weight/=total;min+=o.min*o.weight;}
    return {...best,min,options};
  }

  // 与城市步行图的真实端点相接。出入口在同一地块时也按各自坐标取距离。
  function connectors(city,x,y) {
    const walk=city?.walk, list=[];
    if(!walk||!city.cellAt)return list;
    const c=city.cellAt(x,y);
    if(c<0||city.waterDistAt?.(x,y)<0)return list;
    const ci=c%city.W,cj=Math.floor(c/city.W),v0=cj*city.VW+ci;
    const add=(v,fallback)=>{
      if(!walk.deg[v])return;
      const dx=city.vx[v]-x,dy=city.vy[v]-y,d=Math.hypot(dx,dy)*CFG.CELL_M*(fallback?1.3:1);
      if(!Number.isFinite(d)||d>(fallback?CFG.walk.maxAccessM*.5:CFG.walk.maxAccessM))return;
      for(let t=.2;t<1;t+=.2)if(city.waterDistAt?.(x+dx*t,y+dy*t)<0)return;
      list.push({v,d});
    };
    for(const v of walk.access?walk.access(x,y):[v0,v0+1,v0+city.VW,v0+city.VW+1])add(v,false);
    if(!list.length&&!walk.access)for(let j=Math.max(0,cj-2);j<=Math.min(city.H,cj+3);j++)
      for(let i=Math.max(0,ci-2);i<=Math.min(city.W,ci+3);i++)add(j*city.VW+i,true);
    return list;
  }
  // 仅用于当前选中的车站或有变更的草案。自定义站只认实际出口，不拿站心代替。
  S.stationAccess=function(city,st){
    const plan=st.design;
    if(plan?.platforms?.length && plan.exits?.length){
      let direct=null;
      for(const d of S.seedDoors(city,st,plan)){
        if(d.near.length)return {street:true};
        if(d.direct&&(!direct||d.direct.walk<direct.walk))direct=d.direct;
      }
      const indoor=plan.hubs?.length && CM.HubLinks?.active(city,st,plan)?.[0];
      return {direct,indoor:indoor?.q};
    }
    if(connectors(city,st.x,st.y).length)return {street:true};
    return {direct:CM.Fac?.doorAccess?.(city,st,st.x,st.y,true)};
  };
  function makeDoor(city,st,p,i,hall,gates){
    const x=st.x+p.x/CFG.CELL_M,y=st.y+p.y/CFG.CELL_M;
    const near=connectors(city,x,y);
    const direct=CM.Fac?.doorAccess?.(city,st,x,y,!near.length);
    const choices=gates.length?distribute(gates.map(g=>({gate:g,cap:g.cap,min:dist(p,g)/85}))):null;
    return {x,y,name:String.fromCharCode(65+i),pos:at(p,0),choices,near,direct,directOnly:!!direct&&!near.length,connected:!!near.length||!!direct,index:i,
      cos:Math.cos(p.angle||0),sin:Math.sin(p.angle||0),
      walk:(choices?.min||0)+vertical(Math.abs(hall),'escalator')};
  }
  S.seedDoors=function(city,st,design){
    return design.exits.map((p,i)=>makeDoor(city,st,p,i,design.hall,[]));
  };
  // 新站型按两股实际停靠的外轨分流。叠侧车站的两侧位于不同层，
  // 多股道站不能为了走近路横穿中间的预留轨。车次与总客流仍沿用原线路。
  function platformLanes(net,plan,p){
    const D=CM.StationDesign;
    const flatSide=p.floor===-1&&plan.hall===-1&&(p.pf==='side'||p.pf==='spanish'||p.track==='passing')&&
      !plan.transfers.some(t=>t.kind==='shared'&&(t.a===p.lid||t.b===p.lid));
    const islands=plan.transfers.some(t=>t.kind==='shared'&&(t.a===p.lid||t.b===p.lid));
    if(p.pf!=='stackSide'&&!D.reserveLength(p)&&!flatSide&&!islands)return [p];
    // 一岛两侧在 B1 平进时按闸机所在侧进出，避免乘客从外侧闸机穿过正线直达中间岛台。
    return D.decks(net,plan,D.coHost(plan,p)).flatMap(({q,ly})=>ly.plats.filter(([side])=>side!==0).map(([side])=>({
      ...p,floor:q.floor,x:p.x-Math.sin(p.angle)*side,y:p.y+Math.cos(p.angle)*side
    })));
  }
  // 商铺只挤占附近站厅动线。竖向设备按其在站厅的出入口计算，不给整站固定惩罚。
  function applyFixtures(fac,hall){
    const shops=fac.filter(a=>a.kind==='shop'&&a.floor===hall);
    for(const shop of shops)shop.obstruction=0;
    for(const a of fac){
      a.accessible=false;
      if(a.kind!=='shop')a.obstruction=0;
      if(!a.cap||a.kind==='hall'&&a.floor!==hall)continue;
      let loss=0;
      for(const shop of shops){
        const influence=Math.max(0,1-dist(a,shop)/16);
        if(!influence)continue;
        const impact=Math.min(.18,influence*.16*Math.sqrt(shop.count));
        shop.obstruction=Math.max(shop.obstruction||0,impact);
        loss+=impact;
      }
      a.obstruction=Math.min(.18,loss);
      a.cap=Math.round(a.cap*(1-a.obstruction));
    }
  }
  function describe(net,sid,plan,C,i,city) {
    const st=net.stations[sid],hall=plan.hall,center={x:0,y:0,floor:hall};
    CM.StationDesign.useGroups(net,sid,plan);
    const fac=plan.facilities.map((f,id)=>({...f,id,cap:(cap[f.kind]||0)*f.count,flow:0,ratio:0}));
    // 旧方案中的完全重叠设施和出入口只计一次，保留其下标供编辑器提示。
    for(const a of fac)if(fac.some(b=>b.id<a.id&&a.kind===b.kind&&a.floor===b.floor&&dist(a,b)<.1))a.cap=0;
    applyFixtures(fac,hall);
    const gates=fac.filter(f=>f.cap&&f.kind==='gate'&&f.floor===hall),hubs=fac.filter(f=>f.cap&&f.kind==='hall');
    const exits=plan.exits.map((p,j)=>makeDoor(city,st,p,j,hall,gates));
    const doors=exits.filter(d=>(d.connected||!city?.walk)&&!exits.some(e=>e.index<d.index&&dist(d.pos,e.pos)<.1));
    // 室内口只参与站内分流。步行树、接驳车辆和普通设施仍只读真实街道站口。
    const active=plan.hubs?.length?CM.HubLinks.active(city,st,plan):[];
    const streetDoors=active.length?doors.slice():null;
    for(const {q,r,l} of active){
      const origin={x:0,y:0,floor:hall};
      const choices=gates.length?distribute(gates.map(g=>({gate:g,cap:g.cap,min:dist(origin,g)/85}))):null;
      doors.push({indoor:CM.HubLinks.key(l),facility:q.id,cap:r.cap,walk:choices?.min||0,minutes:r.minutes,
        pos:origin,choices,index:exits.length+doors.length-streetDoors.length,connected:true});
    }
    const platforms=new Map(),pairs=new Map();
    const mc=CFG.metro,H=mc.stationCap[plan.size]||mc.stationCap.M,X=mc.xferCap[plan.size]||mc.xferCap.M;
    const shaft=new Set(),physical=new Set();
    let pc=0,needVertical=true;
    const dirs=new Map(),heads=new Map();
    for(const p of plan.platforms){
      const lid=p.lid;
      const cars=carsOf(net,p);
      const ref=p.pf==='spanish'?14:p.pf==='side'?11:9;
      const screen=S.hasScreen(net,plan,p);
      const width=Math.min(1.5,Math.sqrt(p.width/ref));
      const host=CM.StationDesign.coHost(plan,p);
      if(!physical.has(host)&&(!C||!C.stationLines[i]?.size||C.stationLines[i].has(lid))){
        physical.add(host);
        pc+=cars*mc.platCapPerCar*(mc.platForm[p.pf]?.cap||1)*width*(screen?1.05:1);
      }
      const lanes=platformLanes(net,plan,p);
      const ca=Math.cos(p.angle),sa=Math.sin(p.angle);
      const sideOf=x=>(x.y-p.y)*ca-(x.x-p.x)*sa;
      function lanePaths(lane){
        const floor=lane.floor,n=Math.abs(floor-hall);
        const all=fac.filter(f=>f.cap&&f.floor===floor&&['stairs','lift','escalator'].includes(f.kind));
        const matched=all.filter(f=>(lanes.length===1||sideOf(f)*sideOf(lane)>0)&&CM.StationDesign.verticalFits(net,plan,p,f));
        // 旧档可能只有邻台楼梯。保留原通路，避免旧线网因孤立站台突然中断。
        const stairs=matched.length||lanes.length>1?matched:all;
        if(n)for(const f of stairs){
          shaft.add(f);
          if(f.kind==='lift'&&matched.includes(f))f.accessible=true;
        }
        else needVertical=false;
        // 由站台走到站厅，反向时扶梯的可用方向相反。
        function build(entry){
          const options=[];
          for(const f of n?stairs:[null]){
            if(f&&!canUse(f,entry?2*floor-hall:hall))continue;
            const side=f?sideOf(f):sideOf(lane);
            const start={x:p.x-side*sa,y:p.y+side*ca,floor};
            const top=f?at(f,hall):at(lane,hall),base=f?dist(start,f)/85+vertical(n,f.kind):0;
            const points=f?[start,at(f),top]:[start];
            options.push({base,top,f,points});
          }
          if(!options.length)options.push({base:30,top:center,points:[at(lane),center]});
          return options;
        }
        return {p:lane,up:build(false),down:build(true)};
      }
      const paths=lanes.map(lanePaths),{up,down}=paths[0];
      const via=(opts,gate)=>{
        const cost=o=>o.base+dist(o.top,gate)/85;
        return distribute(opts.map(o=>({min:cost(o)+.1,points:o.points.concat([at(gate)]),cap:o.f?.cap||1,ids:[o.f?.id,gate.id].filter(v=>v!=null)})));
      };
      const legs=(opts)=>doors.map(d=>{
        if(!d.choices)return via(opts,center);
        const options=[];
        let min=0;
        // B1 站台与站厅同层时，优先走同一侧的闸机，避免模拟旅客直接穿过轨道。
        let choices=d.choices.options;
        if(hall===-1&&lanes.length===2&&!opts[0].f&&opts[0].points[0].floor===hall){
          const near=choices.filter(o=>sideOf(o.gate)*sideOf(opts[0].top)>0);
          if(near.length&&near.length<choices.length)choices=distribute(near.map(o=>({...o}))).options;
        }
        for(const choice of choices){
          const link=via(opts,choice.gate);
          min+=link.min*choice.weight;
          for(const o of link.options){
            o.weight*=choice.weight;
            options.push({...o,min:o.min+choice.min+(d.indoor?d.minutes:vertical(Math.abs(hall),'escalator'))});
          }
        }
        return {min,options};
      });
      for(const path of paths){
        path.incoming=legs(path.down);path.outgoing=legs(path.up);
        path.entry=avg(path.incoming.map(a=>a.min));path.exit=avg(path.outgoing.map(a=>a.min));
      }
      const {incoming,outgoing}=paths[0];
      const route=C?.stationRoutes?.[i]?.map(r=>C.routes[r]).find(r=>r.lineId===lid);
      const stations=route?.stIds||(!C&&lid&&net.lines[lid]&&M.lineTopo(net,lid).routes.find(r=>r.st.includes(sid))?.st)||null;
      const forward=C?.lineDir?.[i]?.get(lid);
      const idx=stations?.indexOf(sid)??-1;
      const next=idx>=0&&net.stations[stations[idx+1]],prev=idx>0&&net.stations[stations[idx-1]];
      let vec=forward||(next?[next.x-st.x,next.y-st.y]:prev?[st.x-prev.x,st.y-prev.y]:[Math.cos(p.angle),Math.sin(p.angle)]);
      if(!C&&lid&&(next||prev)&&plan.transfers.some(t=>t.kind==='shared'&&(t.a===lid||t.b===lid))){
        // 拖动站台时也按相邻区段控制点判断正反方向，不拿城市的东、西替代线形。
        const trial={...net,stations:{...net.stations,[sid]:{...st,pd:{...st.pd,[lid]:p.angle},
          po:{...st.po,[lid]:[p.x/CFG.CELL_M,p.y/CFG.CELL_M]}}}};
        const seg=M.lineSegs(net,lid).find(s=>(s.a===sid&&s.b===(next||prev).id)||(s.b===sid&&s.a===(next||prev).id));
        if(seg){
          const t=M.stationTangent(trial,seg,sid);
          vec=next?t:[-t[0],-t[1]];
        }
      }
      dirs.set(lid,Math.atan2(vec[1],vec[0]));
      heads.set(lid,[0,1].map(d=>{
        const target=route?.loop?(d?prev:next):stations&&net.stations[stations[d?0:stations.length-1]];
        return target&&target.id!==sid?tr('往','To ')+target.name:tr(d?'反向':'正向',d?'Reverse':'Forward');
      }));
      const flipped=plan.transfers.some(t=>t.kind==='shared'&&t.b===lid&&t.flip);
      const byDirection=lanes.length===2?((vec[0]*ca+vec[1]*sa>=0)!==flipped?[paths[1],paths[0]]:paths):null;
      platforms.set(lid,{p,up,down,incoming,outgoing,cars,byDirection,
        entry:avg(paths.map(t=>t.entry)),exit:avg(paths.map(t=>t.exit))});
    }
    // 远离两条线路的大厅不会凭空提升换乘能力。采用最近两个不同实体站台的距离。
    let hallCap=0;
    for(const h of hubs){
      let a=Infinity,b=Infinity;
      for(const p of physical){
        const d=dist(p,h);
        if(d<a){b=a;a=d;}else if(d<b)b=d;
      }
      h.coverage=Math.max(0,1-Math.max(0,b-50)/100);
      hallCap+=h.cap*h.coverage;
    }
    const hallBoost=Math.min(.6,hallCap/X*.5);
    const stairs=sum([...shaft]),gatesCap=sum(gates),doorCap=doors.reduce((n,d)=>n+(d.cap||doorCapacity),0);
    const gateCap=Math.max(1,Math.round(Math.min(H,gatesCap,doorCap,needVertical?stairs:H)));
    const platCap=Math.max(1,Math.round(pc));
    const direct=plan.transfers.filter(p=>p.kind==='direct').length,shared=plan.transfers.some(p=>p.kind==='shared');
    const xferCap=Math.max(1,Math.round(Math.min(X*(1+hallBoost+(shared?.35:0)+Math.min(.35,.15*direct)),
      (needVertical?stairs:X)+hallCap+direct*15000+(shared?X*.5:0))));
    // 低于最小设施容量时不可能排队，换乘客流按每人最多经过同一设施两次给出保守上界。
    let free=Math.min(xferCap,gateCap,doorCapacity);
    if(streetDoors)for(const d of doors)if(d.indoor)free=Math.min(free,d.cap);
    for(const a of fac)if(a.cap)free=Math.min(free,a.cap);
    return {st,free:free*mc.queue.free,approach:avg((streetDoors?.length?streetDoors:doors).map(d=>d.walk)),streetDoors,plan,platforms,pairs,dirs,heads,fac,exits,doors,hubs,gateCap,xferCap,platCap};
  }

  // 只查本站的进出边及站台换乘边。eType 4 的站外入口与站内换乘依 eLeg 区分，
  // 同线多交路合并，不能用上车总量把换乘旅客再次算作进站。
  function edgeDemand(net,i,read,transfers){
    const enter=new Map(),leave=new Map(),pairs=new Map(),inDir=new Map(),outDir=new Map(),routes=[];
    let internal=0;
    const directional=(m,k,dir,v)=>{
      if(!(v>0))return;
      if(!m.has(k))m.set(k,[0,0]);
      m.get(k)[dir]+=v;
    };
    if(net?.outStart&&i!=null){
      const line=e=>net.C.routes[net.eRoute[e]]?.lineId;
      const add=(map,key,v)=>{if(v>0)map.set(key,(map.get(key)||0)+v);};
      for(let k=net.outStart[i];k<net.outStart[i+1];k++){
        const e=net.outEdge[k];
        if(net.eType[e]===0||net.eType[e]===4&&net.eLeg[e]>=0){
          const lid=line(e),v=read(e);add(enter,lid,v);
          if(net.C.stationFlow?.[i]?.platforms.get(lid)?.byDirection)directional(inDir,lid,net.eDir[e],v);
        }
      }
      const exit=net.exits[i];
      for(let k=net.inStart[exit];k<net.inStart[exit+1];k++){
        const e=net.inEdge[k];
        if(net.eType[e]!==1)continue;
        const from=line(e);
        add(leave,from,read(e));
        if(net.C.stationFlow?.[i]?.platforms.get(from)?.byDirection)directional(outDir,from,net.eDir[e],read(e));
        if(!transfers)continue;
        const plat=net.eFrom[e];
        for(let j=net.outStart[plat];j<net.outStart[plat+1];j++){
          const t=net.outEdge[j],to=line(t);
          if(net.eType[t]!==4||net.eLeg[t]>=0||from===to)continue;
          if(net.designTransfers?.has(t))routes.push(t);
          const v=read(t);if(!(v>0))continue;
          internal+=v;
          const key=from+'>'+to;
          if(!pairs.has(key))pairs.set(key,[0,0,0,0]);
          pairs.get(key)[2*net.eDir[e]+net.eDir[t]]+=v;
        }
      }
    }
    return {enter,leave,pairs,internal,inDir,outDir,routes};
  }
  function lineShares(platforms,edges){
    const available=shares(platforms.map(a=>a.cars));
    return [edges.enter,edges.leave].map(m=>shares(platforms.map(a=>m.get(a.p.lid)||0),available));
  }
  // 每次城市更新只为定制站重算一次局部权重。缓存跟随编译结果回收，不进存档。
  const circles=new WeakMap();
  function around(f,city,model){
    const prior=circles.get(f);
    if(prior&&prior.version===city?.version&&prior.fn===model?.fn)return prior.bins;
    const bins=catchment(city,f.st,f.doors,model);
    circles.set(f,{version:city?.version,fn:model?.fn,bins});
    return bins;
  }
  // 同一进站口与目的站台之间可改走另一组闸机或扶梯，保留原始客流总量。
  // 仅在超过自由通行阈值时，按排队时间进行两轮有界分流，避免左右来回振荡。
  function balance(f,groups){
    const loads=new Float64Array(f.fac.length),delay=new Float64Array(loads.length);
    for(let pass=0;pass<3;pass++){
      loads.fill(0);
      for(const g of groups)for(let j=0;j<g.opts.length;j++){
        const o=g.opts[j],v=g.vol*(g.weights?.[j]??o.weight??1);
        for(const id of o.ids)loads[id]+=v;
      }
      if(pass===2)break;
      let blocked=false;
      for(let id=0;id<loads.length;id++)if(f.fac[id].cap){
        delay[id]=CM.Model.queueMin(loads[id]/f.fac[id].cap);
        if(delay[id]>0)blocked=true;
      }
      if(!blocked)break;
      for(const g of groups){
        if(g.opts.length<2)continue;
        const next=g.opts.map(o=>{
          let extra=0;
          for(const id of o.ids)extra+=delay[id];
          return o.weight*Math.exp(-Math.min(8,extra*.92));
        });
        const norm=shares(next);
        g.weights=norm.map((v,j)=>.5*v+.5*(g.weights?.[j]??g.opts[j].weight));
      }
    }
    return loads;
  }
  function access(f,platforms,bins,period,edges,enter,leave){
    const byDoor=demandShares(bins,period),byLine=lineShares(platforms,edges),groups=[];
    let ratio=(enter+leave)/f.gateCap,exit=-1;
    for(let j=0;j<f.doors.length;j++){
      const incoming=enter*byDoor[0][j],outgoing=leave*byDoor[1][j];
      const r=(incoming+outgoing)/(f.doors[j].cap||doorCapacity);
      if(r>0&&r>=ratio){ratio=r;exit=f.doors[j].indoor?-1:f.doors[j].index;}
      for(let k=0;k<platforms.length;k++){
        const a=platforms[k],door=f.doors[j],lid=a.p.lid;
        const vin=incoming*byLine[0][k],vout=outgoing*byLine[1][k];
        const directions=a.byDirection||[a],input=edges.inDir.get(lid),output=edges.outDir.get(lid);
        for(let k=0;k<directions.length;k++){
          const d=directions[k];
          const vIn=vin*(directions.length===2&&input?input[k]/edges.enter.get(lid):1/directions.length);
          const vOut=vout*(directions.length===2&&output?output[k]/edges.leave.get(lid):1/directions.length);
          if(vIn>0)groups.push({kind:'in',vol:vIn,opts:d.incoming[j].options,lid,door});
          if(vOut>0)groups.push({kind:'out',vol:vOut,opts:d.outgoing[j].options,lid,door});
        }
      }
    }
    return {groups,ratio,exit};
  }
  S.accessRatio=function(f,enter,leave,P,p,model,net){
    return S.loads(f,enter,leave,P,p,model,net).gateRatio;
  };

  // 经由换乘大厅或站厅，从可用的上下行设施中选择总耗时最短的链路。
  function hallRoute(f,a,b) {
    // 两段换层各自按距离与可用设施分流，限制每端候选数以免大型枢纽形成笛卡尔积。
    const choices=[], short=opts=>opts.length<=6?opts:opts.slice().sort((a,b)=>a.base-b.base).slice(0,6);
    for(const start of short(a.up))for(const end of short(b.down)){
      const min=start.base+end.base+dist(start.top,end.top)/85+.35;
      choices.push({min,label:tr('站厅换乘','Via concourse'),points:start.points.concat(end.points.slice().reverse()),
        cap:(start.f?.cap||1)*(end.f?.cap||1),ids:[start.f?.id,end.f?.id].filter(i=>i!=null)});
    }
    // 同一设施在两段上各用一次时，容量只可支持一半的换乘量。
    // 将站厅路径和专用大厅按相同的「人次/小时」单位比较，防止长距离大厅吸走全部客流。
    const pathWeight=choices.reduce((s,o)=>s+o.cap,0);
    const throughput=Math.min(sum(a.up.map(x=>x.f).filter(Boolean))||f.xferCap,sum(b.down.map(x=>x.f).filter(Boolean))||f.xferCap);
    for(const o of choices)o.cap*=throughput/pathWeight;
    for(const h of f.hubs){
      const aa=at(h,a.p.floor),bb=at(h,b.p.floor);
      const min=.22+(dist(a.p,h)+dist(h,b.p))/85+.37*(Math.abs(h.floor-aa.floor)+Math.abs(h.floor-bb.floor));
      const coverage=Math.max(0,1-Math.max(0,dist(a.p,h)-50,dist(b.p,h)-50)/100);
      if(coverage>0)choices.push({min,cap:h.cap*coverage,label:tr('换乘大厅','Transfer hall'),points:[at(a.p),aa,at(h),bb,at(b.p)],ids:[h.id]});
    }
    return distribute(choices);
  }
  function passage(f,a,b,rule){
    const p=a.p,q=b.p,level=Math.abs(p.floor-q.floor),separation=dist(p,q);
    const parallel=Math.abs(Math.cos(p.angle-q.angle))>.91;
    const kind=level?'level':parallel?'same':'cross';
    const same=rule?.kind==='shared',direct=rule?.kind==='direct';
    const mid={x:(p.x+q.x)/2,y:(p.y+q.y)/2};
    const shortcut={points:[at(p),at(mid,p.floor),at(mid,q.floor),at(q)],ids:[],
      min:(direct?.32:.55)+separation/85+level*(direct?.38:.55),
      label:direct?tr('直连通道','Direct passage'):tr(level?'节点换乘':'平行换乘',level?'Interchange':'Parallel')};
    const split=!!(CM.StationDesign.reserveLength(p)||CM.StationDesign.reserveLength(q)||p.pf==='stackSide'||q.pf==='stackSide');
    if(direct)return {...shortcut,kind};
    const via=hallRoute(f,a,b);
    const regular=!same&&rule?.kind!=='hall'&&!split&&level<=1&&separation<=55&&shortcut.min<via.min?shortcut:via;
    return {...regular,kind};
  }
  function transferPair(f,la,lb) {
    const key=la+'>'+lb;
    if(f.pairs.has(key))return f.pairs.get(key);
    const a=f.platforms.get(la),b=f.platforms.get(lb);
    if(!a||!b||la===lb)return null;
    const rule=f.plan.transfers.find(t=>t.a===la&&t.b===lb||t.a===lb&&t.b===la);
    const p=a.p,same=rule?.kind==='shared',split=!!(a.byDirection||b.byDirection);
    const regular=split?null:passage(f,a,b,rule);
    const directions=[];
    const opposite=Math.cos(f.dirs.get(la)-f.dirs.get(lb))<0;
    for(let da=0;da<2;da++)for(let db=0;db<2;db++){
      const shared=same&&((da!==db)===(opposite!==!!rule.flip));
      const side=(da?-1:1)*(Math.cos(f.dirs.get(la)-p.angle)<0?-1:1)*(rule?.flip&&la===rule.b?-1:1);
      const across=d=>({x:p.x-Math.sin(p.angle)*d*side,y:p.y+Math.cos(p.angle)*d*side,floor:p.floor});
      const inner=la===rule?.b;
      const path=shared?{label:tr('同台换乘','Cross-platform'),min:.18+p.width/85,
        points:[across(inner?4.8:4+p.width),across(inner?4+p.width:4.8)],ids:[],kind:regular?.kind||'same'} :
        regular||passage(f,a.byDirection?.[da]||a,b.byDirection?.[db]||b,rule);
      // 候选路径的容量按实际共用的设施计算，不把同一组扶梯的多个组合重复相加。
      let capacity=f.xferCap;
      if(!shared&&path.options){
        const uses=new Map();
        for(const o of path.options)for(const id of o.ids)uses.set(id,(uses.get(id)||0)+o.weight);
        for(const [id,w] of uses)if(w>0)capacity=Math.min(capacity,f.fac[id].cap/w);
      }
      directions.push({...path,capacity:Math.max(1,Math.round(capacity)),da,db,dirA:f.heads.get(la)[da],dirB:f.heads.get(lb)[db],shared,walk:path.min});
    }
    const times=directions.map(d=>d.min),min=avg(times);
    const result={a:la,b:lb,directions,kind:directions[0].kind,min,walk:min,shared:same,split,range:[Math.min(...times),Math.max(...times)],
      label:same?tr('双岛同台换乘','Paired island'):directions[0].label};
    f.pairs.set(key,result);
    return result;
  }
  S.transfer=(C,i,la,lb,da,db)=>{
    const flow=C.stationFlow?.[i];
    if(!flow)return null;
    const pair=transferPair(flow,la,lb);
    // 上下行分处不同站台时，建设、运营和导航均用对应方向的实际步行路径。
    return pair&&da!=null&&db!=null?pair.directions[2*(da&1)+(db&1)]:pair;
  };
  const compiledAccess=new WeakMap();
  S.refreshDoors=(C,i,city)=>{
    const prior=C.stationFlow[i],saved=compiledAccess.get(prior);
    if(!saved||saved.walk===city.walk&&saved.table===CM.Fac?.doorTable?.(city))return;
    // 入口表会按月更新，站口未变时复用整份站内路径。
    const next=S.seedDoors(city,prior.st,prior.plan);
    if((prior.plan.hubs?.length&&saved.walk!==city.walk)||next.some((d,j)=>{
      const old=prior.exits[j];
      return d.direct?.id!==old.direct?.id||d.direct?.walk!==old.direct?.walk||d.directOnly!==old.directOnly||
        d.near.length!==old.near.length||d.near.some((p,k)=>p.v!==old.near[k].v||p.d!==old.near[k].d);
    }))S.compile(C,i,city);
    else {saved.walk=city.walk;saved.table=CM.Fac?.doorTable?.(city);}
  };
  S.compile=(C,i,city)=>{
    const st=C.stations[i],p=st.design;
    if(!p?.platforms?.length||CM.StationDesign?.verifyShape?.(p))return;
    const f=describe(C.net,st.id,p,C,i,city);
    (C.stationFlow??=[])[i]=f;
    if(city)compiledAccess.set(f,{walk:city.walk,table:CM.Fac?.doorTable?.(city)});
    C.capG[i]=f.gateCap;C.capX[i]=f.xferCap;C.capP[i]=f.platCap;
  };

  function transferGroups(f,platforms,edges,xfer,C,i){
    const links=[],weights=[],groups=[];
    for(const a of platforms)for(const b of platforms){
      if(a===b)continue;
      const link=transferPair(f,a.p.lid,b.p.lid);
      links.push(link);
      const byDir=edges.pairs.get(link.a+'>'+link.b);
      weights.push(byDir?.reduce((a,b)=>a+b,0)||0);
    }
    const split=weights.some(w=>w>0)?shares(weights):
      shares(links.map(l=>f.platforms.get(l.a).cars*f.platforms.get(l.b).cars/Math.max(.5,l.walk)));
    links.forEach((link,k)=>{
      const volume=xfer*split[k];
      const byDir=edges.pairs.get(link.a+'>'+link.b);
      // 只有分层、双岛和独立侧台的图节点区分方向。未细分的端点保持均分。
      const recorded=lid=>C?.stationFlow?.[i]?.platforms.get(lid)?.byDirection||M.isShared(C?.stations?.[i],lid);
      const directional=link.shared||link.split;
      let directions=[1];
      if(directional){
        if(!byDir)directions=[.25,.25,.25,.25];
        else{
          const A=!!recorded(link.a),B=!!recorded(link.b);
          directions=shares(byDir.map((_,j)=>byDir.reduce((s,v,k)=>s+((!A||!((j^k)&2))&&(!B||!((j^k)&1))?v:0),0)));
        }
      }
      directions.forEach((weight,j)=>{
        const d=link.directions[j];
        groups.push({kind:'xfer',lid:link.a,to:link.b,link,d,vol:volume*weight,opts:d.options||[d]});
      });
    });
    return {links,groups};
  }

  // 进出站和换乘同时使用扶梯时只分配一次容量。路径在编译时确定，流量和排队独立于编译对象。
  function assign(f,accessPlan,xgroups,xfer){
    const all=accessPlan.groups.concat(xgroups);
    const loads=balance(f,all),xferRatio=xfer/f.xferCap;
    let gateRatio=accessPlan.ratio,peak=xferRatio,queue=0,walk=0,volume=0;
    for(const g of all){
      const transfer=g.kind==='xfer';
      let cost=0;
      g.ratio=transfer?xferRatio:accessPlan.ratio;
      g.bottleneckId=-1;
      for(let j=0;j<g.opts.length;j++){
        const o=g.opts[j],weight=g.weights?.[j]??o.weight??1;
        let ratio=transfer?xferRatio:accessPlan.ratio;
        for(const id of o.ids){
          const r=loads[id]/f.fac[id].cap;
          if(r>ratio)ratio=r;
          if(r>g.ratio){g.ratio=r;g.bottleneckId=id;}
        }
        if(transfer)cost+=weight*(o.min+CM.Model.queueMin(ratio));
      }
      if(transfer){
        // 候车与站台拥挤仍在上车边计算。这里只计需要实际绕行和换乘排队的时间。
        g.queue=Math.max(0,cost-g.d.min);
        volume+=g.vol;
        queue+=g.vol*g.queue;
        walk+=g.vol*g.d.min;
        if(g.vol>0)peak=Math.max(peak,g.ratio);
      }else gateRatio=Math.max(gateRatio,g.ratio);
    }
    return {loads,gateRatio,peak,xferRatio,xferQueue:volume?queue/volume:CM.Model.queueMin(xferRatio),
      xferTime:volume?(walk+queue)/volume:avg(xgroups.map(g=>g.d.min+g.queue))};
  }
  // 复用已分配的流量，只保留最紧的一处，不持有路径、线路或编译结果的引用。
  // 不在逐轮求解中收集诊断，进出站和换乘共用的设施只比较一次。
  function localPeak(f,accessPlan,loads,p){
    let id=-1,r=accessPlan.exit<0?0:accessPlan.ratio;
    for(let j=0;j<loads.length;j++){
      if(!(loads[j]>0&&f.fac[j].cap>0))continue;
      const v=loads[j]/f.fac[j].cap;
      if(v>r){r=v;id=j;}
    }
    if(id>=0){
      const a=f.fac[id];
      return {kind:'facility',fixture:a.kind,index:id,peak:loads[id],cap:a.cap,r,p};
    }
    return r?{kind:'exit',index:accessPlan.exit,peak:r*doorCapacity,cap:doorCapacity,r,p}:null;
  }
  const localNames={gate:['闸机','Gates'],stairs:['楼梯','Stairs'],escalator:['扶梯','Escalator'],lift:['电梯','Lift'],hall:['换乘厅','Concourse']};
  S.localName=(o,number=true)=>o.kind==='exit'?tr('出入口','Exit')+' '+String.fromCharCode(65+o.index)
    :tr(...localNames[o.fixture])+(number?' '+(o.index+1):'');
  S.localAdvice=o=>o.kind==='exit'?tr('可在客流集中一侧增设出入口，连接附近道路。','Add an exit near the busiest access road.')
    :o.fixture==='escalator'?tr('可调整扶梯方向，或在拥挤路径旁增设扶梯。','Adjust escalator direction or add capacity beside the busy route.')
    :tr('可在拥挤路径旁增设同类设施，或调整位置分流。','Add similar facilities or reposition them along the busy route.');
  // 同一换乘方向的多交路共用结果。复用 deny 的换乘边槽，与行车边的满载留乘延误分开。
  // 这样读写旧交通快照无需额外的按边数组，重建后按新路径重新分配。
  S.loads=function(f,enter,leave,P,p,model,net,blend=0,W=null){
    const i=net?.C?.sIndex?.get(f.st.id),xfer=W?model.stFlowAt(i,W,'stXfer'):P?.stXfer?.[i]||0;
    // 仅求解器可用该上界直接跳过分配。日统计和设计预览仍保留完整负荷。
    if(blend&&enter+leave+2*xfer<=f.free){
      for(const e of net.designByStation?.[i]||[])P.deny[e]*=1-blend;
      return {gateRatio:0,xferQueue:0};
    }
    const platforms=[...f.platforms.values()],hub=platforms.length>1;
    const edges=edgeDemand(net,i,W?e=>model.edgeLoadAt(e,W):e=>P?.load?.[e],hub);
    const accessPlan=access(f,platforms,around(f,model?.city,model),slot(W?model.dayType:P?.dt,p),edges,enter,leave);
    const groups=hub?transferGroups(f,platforms,edges,edges.internal,net?.C,i).groups:[];
    const state=assign(f,accessPlan,groups,xfer);
    if(!blend)state.local=localPeak(f,accessPlan,state.loads,p);
    if(blend&&edges.routes.length){
      const delays=new Map();
      for(const g of groups)delays.set(g.d,g.queue);
      for(const e of edges.routes){
        const d=net.designTransfers.get(e);
        P.deny[e]=P.deny[e]*(1-blend)+(delays.get(d)??state.xferQueue)*blend;
      }
    }
    return state;
  };
  function summarize(links,groups){
    // 同一编译站可以同时被多个时段预览，所有可变的数据仅写在本次结果上。
    const lookup=new Map(groups.map(g=>[g.d,g]));
    return links.map(link=>{
      let flow=0,queue=0,walk=0,capacity=0,ratio=-1,bottleneckId=-1;
      const directions=link.directions.map(d=>{
        const single=!link.shared&&!link.split,g=lookup.get(single?link.directions[0]:d);
        const vol=g.vol/(single?4:1);
        flow+=vol;queue+=g.queue*vol;walk+=d.min*vol;capacity+=d.capacity*vol;
        if(g.ratio>ratio){ratio=g.ratio;bottleneckId=g.bottleneckId;}
        return {...d,flow:vol,queue:g.queue,total:d.min+g.queue,ratio:g.ratio,bottleneckId:g.bottleneckId};
      });
      queue=flow?queue/flow:avg(directions.map(d=>d.queue));
      const walkAvg=flow?walk/flow:link.min;
      return {...link,directions,flow,ratio,bottleneckId,walkAvg,queue,total:walkAvg+queue,
        capacity:Math.round(flow?capacity/flow:avg(directions.map(d=>d.capacity)))};
    });
  }

  // 仅给无已发布数据的站用样本。规模取自站心周边而非设计本身，改造前后比较时固定需求。
  function example(city,st,period){
    const sample={am:[8100,4600,5200],pm:[4600,8100,5200],day:[3000,3100,1800],weekend:[3900,3600,1900]};
    if(!city?.pop)return sample[period]||sample.am;
    const [h,w,s,c]=catchment(city,st,[{pos:{x:0,y:0},cos:0,sin:0}])[0];
    const [arrival,departure]=(mix[period]||mix.am).map(([a,b,d,e])=>h*a+w*b+s*d+c*e);
    const scale=Math.max(.4,Math.min(1.6,Math.sqrt((h+w+s+c)/12000)));
    const share=(arrival+800)/(arrival+departure+1600);
    const [enter,leave,change]=sample[period]||sample.am;
    const incoming=(enter*.5+share*(enter+leave)*.5);
    return [incoming,enter+leave-incoming,change].map(v=>Math.round(v*scale));
  }

  // 客流是人次/小时。显示人数随流量平滑增长，单站上限约束密集枢纽，不影响运能和票款。
  S.sampleCount=function(hourly,limit){
    if(!(hourly>0)||!Number.isFinite(hourly)||limit<=0)return 0;
    return Math.min(limit,Math.round(Math.sqrt(hourly*.28)));
  };
  // 按各路径的真实权重分摊同一个预算。累计舍入避免同一股客流拆成许多支路后凭空变多。
  S.distribute=function(paths,total,count,out){
    let volume=0,used=0;
    for(let i=0;i<paths.length;i++){
      const v=paths[i].flow;
      if(v>0&&Number.isFinite(v))volume+=v;
      const to=total>0?Math.min(count,Math.round(count*volume/total)):0;
      out[i]=to-used;used=to;
    }
    return out;
  };
  const animationCache=new WeakMap();
  S.animationCounts=function(report,cap){
    const paths=report.animation||report.paths||[];
    const entry=animationCache.get(report);
    if(entry?.paths===paths&&entry.cap===cap)return entry.counts;
    let total=0;
    for(const p of paths)if(p.flow>0&&Number.isFinite(p.flow))total+=p.flow;
    const counts=S.distribute(paths,total,S.sampleCount(total,cap),new Uint8Array(paths.length));
    animationCache.set(report,{paths,cap,counts});
    return counts;
  };

  S.preview=function(g,sid,plan,period='am'){
    const live=period==='live',net=(live?g.net:g.draft?.net)||g.net;
    if(!net?.stations?.[sid]||!plan?.platforms?.length)return null;
    const m=g.model,C=m?.net?.C,i=C?.sIndex?.get(sid),active=i!=null&&C.serviced[i];
    const saved=live&&active&&C.stationFlow?.[i];
    const f=saved&&saved.plan===plan?saved:describe(net,sid,plan,live&&active?C:null,i,g.city);
    const k=period==='am'?0:period==='pm'?2:period==='night'?3:1,dt=period==='weekend'?'we':'wd';
    const P=m?.results?.[dt]?.per?.[k]||m?.ctxs?.[dt]?.per?.[k];
    const W=live&&active&&m.live&&m.weights(g.clock.minute);
    const simulated=!(active&&(W||P?.stIn&&(P.stats||m.results)));
    const sample=simulated&&!live?example(g.city,f.st,period==='night'?'day':period):[0,0,0];
    const demand=(key,j)=>simulated?sample[j]:Math.max(0,(W?m.stFlowAt(i,W,key):P[key]?.[i])||0);
    const incoming=demand('stIn',0),out=demand('stOut',1),paths=[];
    const {gateCap,xferCap,platCap}=f;
    const platforms=[...f.platforms.values()],xfer=platforms.length>1?demand('stXfer',2):0;
    const edges=edgeDemand(simulated?null:m.net,i,e=>W?m.edgeLoadAt(e,W):P.load?.[e],true);
    const slotName=W?slot(m.dayType,W.w0>=W.w1?W.p0:W.p1):period;
    const accessPlan=access(f,platforms,around(f,g.city,m),slotName,edges,incoming,out);
    // 站间通道、同线交路已有各自计时，不能把这些人再分给本站的跨线方向。
    const internal=simulated||!m?.net?.outStart||!P?.load&&!W?xfer:Math.min(xfer,edges.internal);
    const {links,groups:xgroups}=transferGroups(f,platforms,edges,internal,C,i);
    const {loads,gateRatio,xferRatio,xferQueue,xferTime}=assign(f,accessPlan,xgroups,xfer);
    const transfers=live?links:summarize(links,xgroups);
    // 站间通道只在本端上车或下车，已有运营统计时直接复用站台客流。
    const platRatio=(!simulated&&(W?m.live.per[W.p0]:P)?.stPlat?demand('stPlat',0):incoming+out+2*xfer)/platCap;
    // 所有可变统计都位于本次预览，不能写回编译后的站点、路径或设施。
    const exits=f.exits.map(d=>({...d,in:0,out:0,flow:0,ratio:0,queue:0}));
    const streetCount=exits.length;
    if(f.streetDoors)for(const d of f.doors)if(d.indoor)exits.push({...d,in:0,out:0,flow:0,ratio:0,queue:0});
    const facilities=f.fac.map((a,id)=>{
      const flow=loads[id],ratio=a.cap?flow/a.cap:0;
      return {...a,flow,ratio,queue:CM.Model.queueMin(ratio)};
    });
    let walkIn=0,walkOut=0;
    for(const group of [...accessPlan.groups,...xgroups]){
      const {kind,vol,opts,door,lid,to}=group;
      if(!vol)continue;
      const shortest=Math.min(...opts.map(o=>o.min));
      const tail=door?[at(door.pos,plan.hall),door.pos]:null;
      if(door){
        const d=exits[door.index];
        d[kind]+=vol;d.flow+=vol;d.ratio=d.flow/(door.cap||doorCapacity);d.queue=CM.Model.queueMin(d.ratio);
      }
      for(let j=0;j<opts.length;j++){
        const o=opts[j],flow=vol*(group.weights?.[j]??o.weight??1);
        if(!(flow>0))continue;
        const points=door?o.points.concat(tail):o.points;
        if(kind==='in'){points.reverse();walkIn+=o.min*flow;}
        if(kind==='out')walkOut+=o.min*flow;
        paths.push({kind,flow,points,ids:o.ids,lid,to,exit:door?.index,detour:Math.max(0,o.min-shortest)});
      }
    }
    for(const path of paths){
      const door=exits[path.exit],points=path.points;
      let ratio=door?Math.max(platRatio,(incoming+out)/gateCap):xferRatio;
      let target=door&&door.ratio>=ratio?door.pos:null;
      if(door)ratio=Math.max(ratio,door.ratio);
      for(const id of path.ids)if(facilities[id].ratio>=ratio){target=facilities[id];ratio=target.ratio;}
      path.ratio=ratio;
      path.queue=CM.Model.queueMin(ratio);
      let index=target?points.findIndex(p=>p.floor===target.floor&&dist(p,target)<.01):-1;
      if(index>1&&points[index-1].floor!==points[index].floor&&dist(points[index-1],points[index])<.01)index--;
      if(index<1)index=path.kind==='in'&&platRatio===ratio?points.length-1:1;
      path.queueIndex=path.queue>0?index:-1;
    }
    const peak=Math.max(gateRatio,xferRatio,platRatio,...facilities.map(a=>a.ratio));
    const bottleneckId=peak<.8?-1:facilities.findIndex(a=>a.ratio===peak);
    const bottleneck=peak<.8?'':bottleneckId!==-1?
      tr('局部通道繁忙，可在红色路径旁增设同类设施。','Busy connections. Add capacity beside the red paths.'):
      gateRatio>=Math.max(xferRatio,platRatio)?tr('进出站繁忙，可增设闸机、扶梯或出入口。','Busy access. Add gates, escalators or entrances.'):
      xferRatio>=platRatio?tr('换乘繁忙，可增设换乘大厅或直连通道。','Busy transfer. Add a transfer hall or direct passage.'):
      tr('站台繁忙，可加宽或加长站台。','Busy platforms. Widen or extend platforms.');
    paths.sort((a,b)=>b.flow-a.flow);
    const animation=paths.slice(0,64);
    return {simulated,in:incoming,out,xfer:internal,gateCap,xferCap,platCap,gateRatio,xferRatio,platRatio,
      xferQueue,xferTime,bottleneckId,
      ingress:incoming>0&&f.doors.length?walkIn/incoming:f.approach+avg(platforms.map(p=>p.entry)),
      egress:out>0&&f.doors.length?walkOut/out:f.approach+avg(platforms.map(p=>p.exit)),
      queue:CM.Model.queueMin(peak),bottleneck,facilities,exits:exits.slice(0,streetCount),indoor:exits.slice(streetCount),transfers,animation,paths};
  };
})(window.CM);
