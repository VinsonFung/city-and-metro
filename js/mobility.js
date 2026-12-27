'use strict';
// 出行时段与车站统计。按 OD 版本缓存时段权重和通勤方向，界面只使用完成求解的日汇总。
(function (CM) {
  const A = CM.Mobility = {};
  const clamp = x => Math.max(0, Math.min(1,x));
  A.opened = function(g, prev) {
    const C = g.compiled;
    for (let i=0;i<C.stations.length;i++) {
      if (!C.serviced[i]) continue;
      const id=C.stations[i].id, st=g.net.stations[id];
      if (!st || st.inherited || st.tk || st.serviceSince || prev?.serviced[prev.sIndex.get(id)]) continue;
      st.serviceSince=[g.clock.y,g.clock.m];
    }
  };
  A.age = function(g,C,i) {
    const id=C.stations[i].id, st=g.net.stations[id];
    if (!st || !C.serviced[i]) return 0;
    if (st.inherited || st.tk) return 3;
    if (!st.serviceSince && C!==g.compiled && !g.compiled?.serviced[g.compiled.sIndex.get(id)]) return 0;
    const d=st.serviceSince || st.built;
    return d ? Math.max(0,g.clock.y-d[0]+(g.clock.m-d[1])/12) : 3;
  };
  A.adopt = function(m,net,ageOf=m.habitAge) {
    const a=new Float32Array(net?.N || 0);
    // 旧规则补建通道只评估一次。旧档没有新站培育期，避免意外切断原有的跨站换乘。
    if(m.legacyXfer && net?.acc?.transfers?.some(t=>t.legacy))return a.fill(1);
    for(let i=0;i<a.length;i++) {
      const y=ageOf ? Math.max(0,ageOf(net.C,i)||0) : 3;
      a[i]=y<.5 ? .68+.28*y : y<1 ? .82+.20*(y-.5) : .92+.08*clamp((y-1)/1.5);
    }
    return a;
  };
  // 每种目的的去程和返程分别保留全天总量，枢纽班次和口岸仍使用自己的时刻分布。
  const profiles=new WeakMap();
  A.hours = function(m,od,dt,p,co,cr) {
    let cache=profiles.get(od);
    const key=dt+p;
    if(!cache || cache.year!==m.year || cache.fn!==m.fn) {
      // 使用生成这份需求时的用地快照，避免月中读档引入新岗位而改变未完成的求解。
      cache={year:m.year,fn:m.fn,ind:m.zIndShare,com:m.zComShare};
      profiles.set(od,cache);
    }
    if(cache[key]) return cache[key];
    const n=m.Z+m.fn.list.length, o=new Float64Array(n*5),r=new Float64Array(n*5);
    const weekend=dt==='we', wm=weekend ? m.weekendMult(m.year) : null;
    const shift=(j,q,w,out,back)=>{
      const k=j*5+q, a=w*(wm?wm[q]:1)/m.pHours[p];
      o[k]=(1-w)*o[k]+a*out[p];r[k]=(1-w)*r[k]+a*back[p];
    };
    for(let j=0;j<n;j++) {
      for(let q=0;q<5;q++){o[j*5+q]=co[q];r[j*5+q]=cr[q];}
      const f=m.fn.list[j-m.Z], ind=cache.ind[j]||0, com=cache.com[j]||0;
      if(ind>0) shift(j,0,.64*ind,[.45,.27,.14,.14],[.12,.24,.42,.22]);
      if(com>0) shift(j,0,.42*com,[.45,.39,.09,.07],[.02,.11,.50,.37]);
      if(!weekend) shift(j,1,f?.t==='uni' ? .24 : .56,[.92,.07,.01,0],[0,.48,.47,.05]);
      shift(j,2,.25+.25*com,weekend?[.12,.58,.22,.08]:[.07,.42,.39,.12],[.02,.35,.30,.33]);
      shift(j,3,.45,[.58,.35,.05,.02],[.08,.66,.20,.06]);
      if(weekend || f) shift(j,4,weekend ? .52 : .30,[.20,.61,.14,.05],[.02,.32,.44,.22]);
      if(f) CM.Life?.hours(f,j,shift,weekend);
    }
    const coach=new Uint8Array(n);
    for(let k=0;k<m.fn.list.length;k++)if(m.fn.list[k].t==='coach')coach[m.Z+k]=1;
    const hub=(wm?wm[5]:1)/m.pHours[p];
    return cache[key]={o,r,coach,coachO:hub*[.32,.39,.21,.08][p],coachR:hub*[.11,.34,.32,.23][p]};
  };
  const detail=['stExtra','stMode','stPurpose','stFrom','stTo'], fields=['walkTrips','bikeTrips','busTrips','driveTrips','backgroundTrips'];
  A.snapshot = function(P) {
    const prev={};
    for(const k of detail) prev[k]=P[k]?.slice();
    return prev;
  };
  A.blend = function(P,prev,lam,total) {
    if(!prev) return;
    for(const k of detail) {
      const x=P[k], y=prev[k];
      if(!x || y?.length!==x.length) continue;
      for(let i=0;i<x.length;i++) x[i]=(x[i]*lam+y[i]*(1-lam))*total;
    }
  };
  A.writeModes=(P,stats)=>fields.forEach((k,i)=>{stats[k]=P.mode[i];});
  A.checkWarm=function(stats,outs,metro,Z,current){
    const close=(a,b)=>Math.abs(a-b)<=Math.max(.1,b*1e-4);
    if(!outs.stExtra || outs.stExtra.length!==metro.stIn.length || outs.stExtra.some(v=>!Number.isFinite(v)||v<0))return false;
    if(!stats || fields.some(k=>!(stats[k]>=0) || !Number.isFinite(stats[k])) || !close(fields.reduce((n,k)=>n+stats[k],0),stats.car)) return false;
    for (const key of ['homeTrips','homeMetro','homeWorkMetro','zCarPotential']) {
      const a = outs[key];
      if (!a || a.length !== Z || a.some(v => !Number.isFinite(v) || v < 0)) return false;
    }
    if (current) {
      const total = a => a.reduce((x,y) => x+y,0);
      if (!close(total(outs.homeTrips),stats.trips-stats.tHB) || !close(total(outs.homeMetro),stats.metro-stats.mHB)
          || !close(total(outs.homeWorkMetro),stats.mHW)) return false;
      for (let z=0;z<Z;z++) if (outs.homeMetro[z]>outs.homeTrips[z]+.1 || outs.homeWorkMetro[z]>outs.homeMetro[z]+.1 ||
        outs.zCarPotential[z]>(outs.zMode?.[5*z+3]||0)+.1) return false;
    }
    for(const [key,w] of [['zMode',5],['zGap',1],['stMode',4],['stPurpose',6],['stFrom',64],['stTo',64]]) {
      const a=outs[key],station=key.startsWith('st'),n=station?metro.stIn.length:Z;
      if(!a || a.length!==n*w || a.some(x=>!Number.isFinite(x)||x<0)) return false;
      if(!current || key==='zGap') continue;
      for(let i=0;i<n;i++) {
        let total=0;
        for(let k=i*w;k<(i+1)*w;k++)total+=a[k];
        if(!close(total,station?metro.stIn[i]:outs.zTrips?.[i]-outs.zMetro?.[i])) return false;
      }
    }
    return true;
  };
  A.restoreModes=P=>fields.forEach((k,i)=>{P.mode[i]=P.stats[k]||0;});
  A.daily=D=>{D.mode=fields.map(k=>D[k]||0);};
  function sum(per,key,n,hours) {
    const a=new Float32Array(n);
    for(let p=0;p<per.length;p++) {
      const v=per[p]?.[key];
      if(!v || v.length!==n || !per[p].stats) continue;
      const h=hours[p];
      for(let k=0;k<n;k++) a[k]+=h*v[k];
    }
    return a;
  }
  A.sumStation=(per,N,h)=>({extra:sum(per,'stExtra',N,h),mode:sum(per,'stMode',4*N,h),purpose:sum(per,'stPurpose',6*N,h),from:sum(per,'stFrom',64*N,h),to:sum(per,'stTo',64*N,h)});
  const bucket=(m,x,y,n)=>Math.min(n-1,Math.max(0,x*n/m.city.W|0))+n*Math.min(n-1,Math.max(0,y*n/m.city.H|0));
  const name=(m,z)=>m.city.regions[m.zReg[z]]?.name || '';
  const areas=new WeakMap();
  function centers(m) {
    if(areas.has(m.od)) return areas.get(m.od);
    const a=Array.from({length:64},()=>({x:0,y:0,w:0,d:Infinity}));
    for(let z=0;z<m.Z;z++) {
      const x=m.zCx[z],y=m.zCy[z],w=m.zPop[z]+m.zJobs[z],b=a[bucket(m,x,y,8)];
      b.x+=x*w;b.y+=y*w;b.w+=w;
    }
    for(let z=0;z<m.fn.nx.length;z++) {
      const x=m.fn.nx[z],y=m.fn.ny[z],b=a[bucket(m,x,y,8)];
      if(z<m.Z && !(m.zPop[z]+m.zJobs[z]>0) && b.w)continue;
      const d=b.w ? (x-b.x/b.w)**2+(y-b.y/b.w)**2 : z<m.Z?1:0;
      if(d<b.d){b.d=d;b.pt={x,y,name:z<m.Z?name(m,z):m.fn.list[z-m.Z]?.name||name(m,m.fn.hostZ[z])};}
    }
    areas.set(m.od,a);return a;
  }
  const routes=new WeakMap();
  A.commute=function(g) {
    const m=g.model, od=m.od;
    if(!od) return [];
    if(routes.has(od)) return routes.get(od);
    const flows=new Map();
    for(let i=0;i<m.Z;i++) {
      const x=m.zCx[i],y=m.zCy[i],a=bucket(m,x,y,16);
      for(let k=od.start[i];k<od.start[i+1];k++){
        const j=od.dest[k],w=od.t[0][k],tx=m.fn.nx[j],ty=m.fn.ny[j],b=bucket(m,tx,ty,16);
        if(!(w>0) || a===b || !Number.isFinite(tx+ty+w)) continue;
        const key=a*256+b;
        let v=flows.get(key);
        if(!v) {v={count:0,best:0};flows.set(key,v);}
        v.count+=w;
        if(w>v.best) Object.assign(v,{x,y,tx,ty,best:w,name:name(m,i),targetName:name(m,m.fn.hostZ[j])});
      }
    }
    const top=Array.from(flows.values()).sort((a,b)=>b.count-a.count).slice(0,80);
    routes.set(od,top);return top;
  };
  const zCache=new WeakMap();
  function dailyZones(m,dt) {
    const per=m.results?.[dt]?.per;
    if(!per) return null;
    let c=zCache.get(per);
    if(c) return c;
    const h=m.pHours,Z=m.Z;
    c={trips:sum(per,'zTrips',Z,h),metro:sum(per,'zMetro',Z,h),gap:sum(per,'zGap',Z,h),mode:sum(per,'zMode',Z*5,h)};
    zCache.set(per,c);return c;
  }
  A.zone=function(g,z,dt='wd') {
    const m=g.model,d=dailyZones(m,dt==='we'?'we':'wd');
    const trips=d?.trips[z]||0,metro=d?.metro[z]||0,mode=d ? Array.from(d.mode.subarray(5*z,5*z+5)) : [0,0,0,0,0];
    const gap=Math.min(Math.max(0,trips-metro-mode[0]-mode[1]-mode[4]),d?.gap[z]||0);
    return {trips,metro,mode,gap};
  };
  const index=(m,id)=>m.net?.C.sIndex.get(id) ?? (Number.isInteger(id)?id:-1);
  A.access=function(g,id) {
    const m=g.model,s=index(m,id),out=[];
    for(let z=0;z<m.Z;z++) for(const e of m.net?.acc.feeders?.[z]||[]) if(e.s===s)
      out.push({z,x:m.zCx[z],y:m.zCy[z],km:e.km,mode:e.bike>=e.bus && e.bike>=e.car?'bike':e.bus>=e.car?'bus':'drive'});
    return out;
  };
  A.station=function(g,id,dt='avg') {
    const m=g.model,i=index(m,id),d=dt==='wd'?m.stDailyWk:dt==='we'?m.stDailyWe:m.stDaily;
    const inn=d?.inn[i]||0, out=d?.out[i]||0,xfer=d?.xfer[i]||0;
    const row=(k,n)=>d?.[k] && i>=0 ? Array.from(d[k].subarray(i*n,(i+1)*n)) : Array(n).fill(0);
    const places=k=>{
      if(!(inn>0))return [];
      const pts=centers(m);
      return row(k,64).map((count,b)=>({count,...pts[b].pt})).filter(a=>a.count>0 && Number.isFinite(a.x+a.y)).sort((a,b)=>b.count-a.count);
    };
    const service=!!m.net?.C.serviced[i],adoption=service?(m.adoption?.[i]??1):0;
    const potential=inn+(service?d?.extra?.[i]||0:0);
    let freq=0;
    if(service) m.net.C.routes.forEach((r,k)=>{if(r.stIdx.includes(i))freq+=m.results?.wd?.per[0].freq?.[k]||0;});
    const reason=!service?'closed':potential+out<5?'empty':adoption<.9?'growing':freq<4?'frequency':
      potential>inn*2+20?'network':potential>inn*1.35+20?'access':'ok';
    return {inn,out,xfer,mode:row('mode',4),purpose:row('purpose',6),from:places('from'),to:places('to'),adoption,potential,reason};
  };
})(window.CM);
