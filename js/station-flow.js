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
        const d=doors[j],a=dx-d.pos.x,b=dy-d.pos.y,m=Math.hypot(a,b);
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
  function makeDoor(city,st,p,i,hall,gates){
    const x=st.x+p.x/CFG.CELL_M,y=st.y+p.y/CFG.CELL_M;
    const near=connectors(city,x,y);
    const choices=gates.length?distribute(gates.map(g=>({gate:g,cap:g.cap,min:dist(p,g)/85}))):null;
    return {x,y,name:String.fromCharCode(65+i),pos:at(p,0),choices,near,connected:!!near.length,index:i,
      cos:Math.cos(p.angle||0),sin:Math.sin(p.angle||0),
      walk:(choices?.min||0)+vertical(Math.abs(hall),'escalator')};
  }
  S.seedDoors=function(city,st,design){
    return design.exits.map((p,i)=>makeDoor(city,st,p,i,design.hall,[]));
  };
  function describe(net,sid,plan,C,i,city) {
    const st=net.stations[sid],hall=plan.hall,center={x:0,y:0,floor:hall};
    const fac=plan.facilities.map((f,id)=>({...f,id,cap:(cap[f.kind]||0)*f.count,flow:0,ratio:0}));
    // 旧方案中的完全重叠设施和出入口只计一次，保留其下标供编辑器提示。
    for(const a of fac)if(fac.some(b=>b.id<a.id&&a.kind===b.kind&&a.floor===b.floor&&dist(a,b)<.1))a.cap=0;
    const gates=fac.filter(f=>f.cap&&f.kind==='gate'&&f.floor===hall),hubs=fac.filter(f=>f.cap&&f.kind==='hall');
    const exits=plan.exits.map((p,j)=>makeDoor(city,st,p,j,hall,gates));
    const doors=exits.filter(d=>(d.connected||!city?.walk)&&!exits.some(e=>e.index<d.index&&dist(d.pos,e.pos)<.1));
    const platforms=new Map(),pairs=new Map();
    const mc=CFG.metro,H=mc.stationCap[plan.size]||mc.stationCap.M,X=mc.xferCap[plan.size]||mc.xferCap.M;
    const shaft=new Set();
    let pc=0,needVertical=true;
    const dirs=new Map(),heads=new Map();
    for(const p of plan.platforms){
      const lid=p.lid,floor=p.floor,n=Math.abs(floor-hall);
      const cars=carsOf(net,p);
      const ref=p.pf==='spanish'?14:p.pf==='side'?11:9;
      const screen=S.hasScreen(net,plan,p);
      const width=Math.min(1.5,Math.sqrt(p.width/ref));
      if(!C||!C.stationLines[i]?.size||C.stationLines[i].has(lid))
        pc+=cars*mc.platCapPerCar*(mc.platForm[p.pf]?.cap||1)*width*(screen?1.05:1);
      const all=fac.filter(f=>f.cap&&f.floor===floor&&['stairs','lift','escalator'].includes(f.kind));
      const matched=all.filter(f=>CM.StationDesign.verticalFits?.(net,plan,p,f)??true);
      // 旧档可能只有邻台楼梯。保留原通路，避免旧线网因孤立站台突然中断。
      const stairs=matched.length?matched:all;
      if(n)for(const f of stairs)shaft.add(f);
      else needVertical=false;
      // 由站台走到站厅，反向时扶梯的可用方向相反。
      const build=(entry)=>{
        const options=[];
        for(const f of n?stairs:[null]){
          if(f&&!canUse(f,entry?2*floor-hall:hall))continue;
          // 两侧站台、越行站和双岛站不能从两股轨道之间横穿到楼梯。
          const ca=Math.cos(p.angle),sa=Math.sin(p.angle);
          const side=f?(f.y-p.y)*ca-(f.x-p.x)*sa:0;
          const start={x:p.x-side*sa,y:p.y+side*ca,floor};
          const top=f?at(f,hall):at(p,hall),base=f?dist(start,f)/85+vertical(n,f.kind):0;
          const points=f?[start,at(f),top]:[at(p)];
          options.push({base,top,f,points});
        }
        if(!options.length)options.push({base:30,top:center,points:[at(p),center]});
        return options;
      };
      const up=build(false),down=build(true);
      const via=(opts,gate)=>{
        const cost=o=>o.base+dist(o.top,gate)/85;
        return distribute(opts.map(o=>({min:cost(o)+.1,points:o.points.concat([at(gate)]),cap:o.f?.cap||1,ids:[o.f?.id,gate.id].filter(v=>v!=null)})));
      };
      const legs=(opts)=>doors.map(d=>{
        if(!d.choices)return via(opts,center);
        const options=[];
        let min=0;
        for(const choice of d.choices.options){
          const link=via(opts,choice.gate);
          min+=link.min*choice.weight;
          for(const o of link.options){
            o.weight*=choice.weight;
            options.push({...o,min:o.min+choice.min+vertical(Math.abs(hall),'escalator')});
          }
        }
        return {min,options};
      });
      const incoming=legs(down),outgoing=legs(up);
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
      platforms.set(lid,{p,up,down,incoming,outgoing,cars,
        entry:avg(incoming.map(a=>a.min)),exit:avg(outgoing.map(a=>a.min))});
    }
    const hallBoost=Math.min(.6,sum(hubs)/X*.5);
    const stairs=sum([...shaft]),gatesCap=sum(gates),doorCap=doors.length*doorCapacity;
    const gateCap=Math.max(1,Math.round(Math.min(H,gatesCap,doorCap,needVertical?stairs:H)));
    const platCap=Math.max(1,Math.round(pc));
    const direct=plan.transfers.filter(p=>p.kind==='direct').length,shared=plan.transfers.some(p=>p.kind==='shared');
    const xferCap=Math.max(1,Math.round(Math.min(X*(1+hallBoost+(shared?.35:0)+Math.min(.35,.15*direct)),
      (needVertical?stairs:X)+sum(hubs)+direct*15000+(shared?X*.5:0))));
    return {st,approach:avg(doors.map(d=>d.walk)),plan,platforms,pairs,dirs,heads,fac,exits,doors,hubs,gateCap,xferCap,platCap};
  }

  // 只查本站的进出边及站台换乘边。eType 4 的站外入口与站内换乘依 eLeg 区分，
  // 同线多交路合并，不能用上车总量把换乘旅客再次算作进站。
  function edgeDemand(net,i,read,transfers){
    const enter=new Map(),leave=new Map(),pairs=new Map();
    if(net?.outStart&&i!=null){
      const line=e=>net.C.routes[net.eRoute[e]]?.lineId;
      const add=(map,key,v)=>{if(v>0)map.set(key,(map.get(key)||0)+v);};
      for(let k=net.outStart[i];k<net.outStart[i+1];k++){
        const e=net.outEdge[k];
        if(net.eType[e]===0||net.eType[e]===4&&net.eLeg[e]>=0)add(enter,line(e),read(e));
      }
      const exit=net.exits[i];
      for(let k=net.inStart[exit];k<net.inStart[exit+1];k++){
        const e=net.inEdge[k];
        if(net.eType[e]!==1)continue;
        const from=line(e);
        add(leave,from,read(e));
        if(!transfers)continue;
        const plat=net.eFrom[e];
        for(let j=net.outStart[plat];j<net.outStart[plat+1];j++){
          const t=net.outEdge[j],to=line(t);
          if(net.eType[t]!==4||net.eLeg[t]>=0||from===to)continue;
          const v=read(t);if(!(v>0))continue;
          const key=from+'>'+to;
          if(!pairs.has(key))pairs.set(key,[0,0,0,0]);
          pairs.get(key)[2*net.eDir[e]+net.eDir[t]]+=v;
        }
      }
    }
    return {enter,leave,pairs};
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
    let ratio=(enter+leave)/f.gateCap;
    for(let j=0;j<f.doors.length;j++){
      const incoming=enter*byDoor[0][j],outgoing=leave*byDoor[1][j];
      ratio=Math.max(ratio,(incoming+outgoing)/doorCapacity);
      for(let k=0;k<platforms.length;k++){
        const a=platforms[k],door=f.doors[j],lid=a.p.lid;
        const vin=incoming*byLine[0][k],vout=outgoing*byLine[1][k];
        if(vin>0)groups.push({kind:'in',vol:vin,opts:a.incoming[j].options,lid,door});
        if(vout>0)groups.push({kind:'out',vol:vout,opts:a.outgoing[j].options,lid,door});
      }
    }
    return {groups,ratio};
  }
  S.accessRatio=function(f,enter,leave,P,p,model,net){
    // 小站流量未达到任何设施的排队阈值时也须报告准确的局部利用率。
    if(!(enter+leave>0))return 0;
    const i=net?.C?.sIndex?.get(f.st.id);
    const edges=edgeDemand(net,i,e=>P?.load?.[e],false);
    const bins=around(f,model?.city,model);
    const {groups,ratio}=access(f,[...f.platforms.values()],bins,slot(P?.dt,p),edges,enter,leave);
    const loads=balance(f,groups);
    let peak=ratio;
    for(let id=0;id<loads.length;id++)if(f.fac[id].cap)peak=Math.max(peak,loads[id]/f.fac[id].cap);
    return peak;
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
    let best=distribute(choices);
    for(const h of f.hubs){
      const aa=at(h,a.p.floor),bb=at(h,b.p.floor);
      const min=.22+(dist(a.p,h)+dist(h,b.p))/85+.37*(Math.abs(h.floor-aa.floor)+Math.abs(h.floor-bb.floor));
      if(min<best.min)best={min,label:tr('换乘大厅','Transfer hall'),points:[at(a.p),aa,at(h),bb,at(b.p)],ids:[h.id]};
    }
    return best;
  }
  function transferPair(f,la,lb) {
    const key=la+'>'+lb;
    if(f.pairs.has(key))return f.pairs.get(key);
    const a=f.platforms.get(la),b=f.platforms.get(lb);
    if(!a||!b||la===lb)return null;
    const rule=f.plan.transfers.find(t=>t.a===la&&t.b===lb||t.a===lb&&t.b===la);
    const p=a.p,q=b.p,level=Math.abs(p.floor-q.floor),separation=dist(p,q);
    const parallel=Math.abs(Math.cos(p.angle-q.angle))>.91;
    const kind=level?'level':parallel?'same':'cross',via=hallRoute(f,a,b);
    const same=rule?.kind==='shared',direct=rule?.kind==='direct';
    const mid={x:(p.x+q.x)/2,y:(p.y+q.y)/2};
    const shortcut={points:[at(p),at(mid,p.floor),at(mid,q.floor),at(q)],ids:[],
      min:(direct?.32:.55)+separation/85+level*(direct?.38:.55),
      label:direct?tr('直连通道','Direct passage'):tr(level?'节点换乘':'平行换乘',level?'Interchange':'Parallel')};
    const regular=!same&&rule?.kind!=='hall'&&(direct||(level<=1&&separation<=55&&shortcut.min<via.min))?shortcut:via;
    const directions=[];
    const opposite=Math.cos(f.dirs.get(la)-f.dirs.get(lb))<0;
    for(let da=0;da<2;da++)for(let db=0;db<2;db++){
      const shared=same&&((da!==db)===(opposite!==!!rule.flip));
      const side=(da?-1:1)*(Math.cos(f.dirs.get(la)-p.angle)<0?-1:1)*(rule?.flip&&la===rule.b?-1:1);
      const across=d=>({x:p.x-Math.sin(p.angle)*d*side,y:p.y+Math.cos(p.angle)*d*side,floor:p.floor});
      const inner=la===rule?.b;
      const path=shared?{label:tr('同台换乘','Cross-platform'),min:.18+p.width/85,
        points:[across(inner?4.8:4+p.width),across(inner?4+p.width:4.8)],ids:[]} : regular;
      directions.push({...path,kind,da,db,dirA:f.heads.get(la)[da],dirB:f.heads.get(lb)[db],shared,walk:path.min});
    }
    const times=directions.map(d=>d.min),min=avg(times);
    const result={a:la,b:lb,directions,kind,min,walk:min,shared:same,range:[Math.min(...times),Math.max(...times)],
      label:same?tr('双岛同台换乘','Paired island'):regular.label};
    f.pairs.set(key,result);
    return result;
  }
  S.transfer=(C,i,la,lb,da,db)=>{
    const flow=C.stationFlow?.[i];
    if(!flow)return null;
    const pair=transferPair(flow,la,lb);
    return pair&&da!=null&&db!=null?pair.directions[2*(da&1)+(db&1)]:pair;
  };
  S.compile=(C,i,city)=>{
    const st=C.stations[i],p=st.design;
    if(!p?.platforms?.length||CM.StationDesign?.verifyShape?.(p))return;
    const f=describe(C.net,st.id,p,C,i,city);
    (C.stationFlow??=[])[i]=f;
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
    const split=shares(weights,shares(links.map(l=>f.platforms.get(l.a).cars*f.platforms.get(l.b).cars/Math.max(.5,l.walk))));
    links.forEach((link,k)=>{
      const volume=xfer*split[k];
      if(!(volume>0))return;
      // 既有双岛有分方向记录时保留其比例。新建或正在试改的双岛，方向未知时均分。
      const byDir=C?.stationFlow?.[i]?.plan.transfers.some(t=>t.kind==='shared'&&
        (t.a===link.a&&t.b===link.b||t.a===link.b&&t.b===link.a))&&edges.pairs.get(link.a+'>'+link.b);
      const directions=link.shared?shares(byDir||[1,1,1,1]):[1];
      directions.forEach((weight,j)=>{
        if(!weight)return;
        const d=link.directions[j];
        groups.push({kind:'xfer',lid:link.a,to:link.b,vol:volume*weight,opts:d.options||[d]});
      });
    });
    return {links,groups};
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

  S.preview=function(g,sid,plan,period='am'){
    const live=period==='live',net=(live?g.net:g.draft?.net)||g.net;
    if(!net?.stations?.[sid]||!plan?.platforms?.length)return null;
    const m=g.model,C=m?.net?.C,i=C?.sIndex?.get(sid),active=i!=null&&C.serviced[i];
    const saved=live&&active&&C.stationFlow?.[i];
    const f=saved&&saved.plan===plan?saved:describe(net,sid,plan,live&&active?C:null,i,g.city);
    const k=period==='am'?0:period==='pm'?2:1,dt=period==='weekend'?'we':'wd';
    const P=m?.results?.[dt]?.per?.[k]||m?.ctxs?.[dt]?.per?.[k];
    const W=live&&active&&m.live&&m.weights(g.clock.minute);
    const simulated=!(active&&(W||P?.stIn&&(P.stats||m.results)));
    const sample=simulated&&!live?example(g.city,f.st,period):[0,0,0];
    const demand=(key,j)=>simulated?sample[j]:Math.max(0,(W?m.stFlowAt(i,W,key):P[key]?.[i])||0);
    const incoming=demand('stIn',0),out=demand('stOut',1),paths=[];
    const {gateCap,xferCap,platCap}=f;
    const platforms=[...f.platforms.values()],xfer=platforms.length>1?demand('stXfer',2):0;
    const edges=edgeDemand(simulated?null:m.net,i,e=>W?m.edgeLoadAt(e,W):P.load?.[e],true);
    const slotName=W?slot(m.dayType,W.w0>=W.w1?W.p0:W.p1):period;
    const accessPlan=access(f,platforms,around(f,g.city,m),slotName,edges,incoming,out);
    const {links:transfers,groups:xgroups}=transferGroups(f,platforms,edges,xfer,C,i);
    const xferRatio=xfer/xferCap,platRatio=(incoming+out+2*xfer)/platCap;
    const loads=balance(f,accessPlan.groups);
    let gateRatio=accessPlan.ratio;
    for(let id=0;id<loads.length;id++)if(f.fac[id].cap)gateRatio=Math.max(gateRatio,loads[id]/f.fac[id].cap);
    // 所有可变统计都位于本次预览，不能写回编译后的站点、路径或设施。
    const exits=f.exits.map(d=>({...d,in:0,out:0,flow:0,ratio:0,queue:0}));
    const transferLoads=balance(f,xgroups);
    const facilities=f.fac.map((a,id)=>{
      const flow=loads[id]+transferLoads[id],ratio=a.cap?flow/a.cap:0;
      return {...a,flow,ratio,queue:CM.Model.queueMin(ratio)};
    });
    let walkIn=0,walkOut=0;
    for(const group of [...accessPlan.groups,...xgroups]){
      const {kind,vol,opts,door,lid,to}=group;
      const shortest=Math.min(...opts.map(o=>o.min));
      const tail=door?[at(door.pos,plan.hall),door.pos]:null;
      if(door){
        const d=exits[door.index];
        d[kind]+=vol;d.flow+=vol;d.ratio=d.flow/doorCapacity;d.queue=CM.Model.queueMin(d.ratio);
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
      let ratio=Math.max(platRatio,door?(incoming+out)/gateCap:xferRatio);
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
    const bottleneck=peak<.8?'':peak>Math.max(gateRatio,xferRatio,platRatio)+1e-6?
      tr('局部通道繁忙，可在红色路径旁增设同类设施。','Busy connections. Add capacity beside the red paths.'):
      gateRatio>=Math.max(xferRatio,platRatio)?tr('进出站繁忙，可增设闸机、扶梯或出入口。','Busy access. Add gates, escalators or entrances.'):
      xferRatio>=platRatio?tr('换乘繁忙，可增设换乘大厅或直连通道。','Busy transfer. Add a transfer hall or direct passage.'):
      tr('站台繁忙，可加宽或加长站台。','Busy platforms. Widen or extend platforms.');
    paths.sort((a,b)=>b.flow-a.flow);
    const animation=paths.slice(0,64);
    return {simulated,in:incoming,out,xfer,gateCap,xferCap,platCap,gateRatio,xferRatio,platRatio,
      ingress:incoming>0&&f.doors.length?walkIn/incoming:f.approach+avg(platforms.map(p=>p.entry)),
      egress:out>0&&f.doors.length?walkOut/out:f.approach+avg(platforms.map(p=>p.exit)),
      queue:CM.Model.queueMin(peak),bottleneck,facilities,exits,transfers,animation,paths};
  };
})(window.CM);
