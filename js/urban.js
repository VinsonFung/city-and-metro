// 地铁与城市发展。只读当期正式班表；更新在月结完成，界面不会推进城市。
(function(CM){
  'use strict';
  const U=CM.U, G=CM.CFG, A=CM.Urban={}, info=new WeakMap(), history=new WeakMap(), forecasts=new WeakMap();
  const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)), ym=g=>g.ym();
  const labels={
    '居住型':'Residential','商务型':'Business','工业型':'Industrial','科教型':'Research and education',
    '交通枢纽':'Transport hub','旅游型':'Tourism','新城型':'New town','综合换乘':'Interchange',
    '待接线':'Awaiting connection','待发车':'Awaiting service','暂停运营':'Service suspended',
    '初期发展':'Early development','快速发展':'Rapid growth','集中发展':'Consolidation','成熟发展':'Mature',
    '周边可开发土地有限':'Limited developable land','道路通达性不足':'Limited road access',
    '发车间隔较长':'Infrequent service','可达岗位较少':'Few accessible jobs','高峰拥挤':'Peak crowding',
    '尚未接通运营线路':'No operating service','配套设施不足':'Few local amenities','暂无明显限制':'No major constraints',
    '参考当前用地与班次':'Based on current land use and service','首班车尚未开行':'Awaiting first service',
    '尚无通车记录':'No service history','受地形或保护范围限制':'Terrain or protected area'
  };
  if(CM.I18N_EN)Object.assign(CM.I18N_EN,labels);
  A.text=t=>CM.I18n?.get()==='en'?(labels[t]||t):t;

  const stage=age=>age<3?'初期发展':age<12?'快速发展':age<36?'集中发展':'成熟发展';
  function maturity(age){
    const t=[0,3,6,12,24,36],v=[.25,.45,.65,.80,.95,1];
    for(let i=1;i<t.length;i++)if(age<t[i])return v[i-1]+(v[i]-v[i-1])*(age-t[i-1])/(t[i]-t[i-1]);
    return 1;
  }
  const group=(g,c)=>g.city.regions[g.city.region[c]];
  function land(city,c){
    const r=city.regions[city.region[c]],T=CM.LU,L=city.lu[c]===T.RURAL?city.plan[c]:city.lu[c];
    return !!(r && !r.passOnly&&!r.lockNote&&!r.scenic&&!r.park&&!r.hub&&city.regionOpen[city.region[c]]
      && !(r.empty&&r.open==null)&&!(r.growK?.[0]===0 && (r.growK[1]??0)===0)&&!city.cellLocked(c)&&!city.protectedId?.[c]
      && L!==T.WATER&&L!==T.PARK&&L!==T.HILL&&L!==T.AIRPORT&&L!==T.LANDMARK
      && city.landFrac[c]>=.5 && city.landFrac[c]*(1-city.taken[c])>.2);
  }
  function around(city,x,y,meters,visit){
    const r=meters/G.CELL_M,W=city.W;
    for(let j=Math.max(0,Math.floor(y-r));j<=Math.min(city.H-1,y+r);j++)
      for(let i=Math.max(0,Math.floor(x-r));i<=Math.min(W-1,x+r);i++){
        const d=(i+.5-x)**2+(j+.5-y)**2;
        if(d<=r*r)visit(j*W+i,Math.sqrt(d)*G.CELL_M);
      }
  }
  function totals(g,s,led){
    const city=g.city,m=g.model,per=m.resultsFor('wd')?.per?.[0];
    let pop=0,jobs=0,streets=0,lp=0,lj=0,n=0,minutes=0;
    around(city,s.x,s.y,800,c=>{
      pop+=city.pop[c];jobs+=city.jobs[c];streets+=+!!city.street[c];
      if(led){lp+=led.lp[c];lj+=led.lj[c];}
      if(per?.zCW){
        const z=city.zoneOf(c), w=city.pop[c]/Math.max(1,m.zPop[z]);
        if(w>0&&per.zCW[z]>0){n+=w*per.zCW[z];minutes+=w*per.zCT[z];}
      }
    });
    return {pop,jobs,streets,lp,lj,time:n>0?minutes/n:null};
  }
  // 车站共用实际客流求解的有向图。上车候车、进出闸排队、换乘通道和拒载延时都计入。
  function trainTimes(g,net){
    const model=g.model, per=model.resultsFor('wd')?.per||[], real=per[0], N=net.N;
    const active=new Uint8Array(N), amOpen=new Uint8Array(N), rate=new Float32Array(N), delay=new Float32Array(N);
    const lines=Array.from({length:N},()=>new Set()), dt=new Float64Array(net.nE),cost=new Float64Array(net.nE);
    const plan=model.fleetOf?.(net);
    const freq=new Float64Array(net.R), dirs=new Float64Array(2*net.R);
    for(let r=0;r<net.R;r++){
      const route=net.C.routes[r], fp=plan?.[r];
      const fr=p=>{
        const q=per[p];if(!q?.freq||q.freq.length!==net.R)return 0;
        if(fp&&!fp.avail.some((v,d)=>v>0&&(route.loop||!d)&&(!fp.manual||fp.manual[d]?.[p]>0)))return 0;
        return Math.max(0,CM.Model.boardFreq(q,net,r)||0);
      };
      const am=fr(0), off=fr(1), pm=fr(2), night=fr(3);
      if(!am&&!off&&!pm&&!night)continue;
      freq[r]=am;
      for(let d=0;d<2;d++)dirs[r*2+d]=am?(real.freqDir?.[r*2+d]??am):0;
      const f=.43*am+.24*off+.26*pm+.07*night;
      for(const i of route.stIdx){
        active[i]=1;lines[i].add(route.lineId);
        rate[i]=Math.max(rate[i],f);
      }
    }
    if(real&&real.freq?.length===net.R){
      const period={...real,freq,freqDir:dirs,crowd:real.crowd||new Float32Array(net.nE).fill(1)};
      CM.Model.fillMetroCosts(net,period,{waitW:1,walkW:1,xpen:0,opn:0,tpen:0},cost,dt,amOpen);
      for(let e=0;e<net.nE;e++)if(cost[e]>=1e20||!Number.isFinite(cost[e]))dt[e]=1e30;
      for(let i=0;i<N;i++)delay[i]=(real.dG?.[i]||0)+(real.dP?.[i]||0)+(real.dX?.[i]||0)*.4;
      for(let r=0;r<net.R;r++)if(freq[r]>0){
        const path=net.C.routes[r].stIdx,edges=net.rideEdge[r];
        for(let k=0;k<edges.length;k++){
          const i=path[((k>>1)+(k&1))%path.length];
          delay[i]=Math.max(delay[i],real.deny?.[edges[k]]||0);
        }
      }
    }
    return {active,amOpen,dt,rate,lines,delay};
  }
  // 同一目的网格即使有多条线路经过也只计一次。沿用公布的早高峰服务，45 分钟内截断。
  function reach(g,net,times){
    const city=g.city, acc=net.acc, n=net.N, result=new Float64Array(n), people=result.slice();
    const distance=new Float64Array(net.nNodes),heap=new U.Heap(),mark=new Int32Array(city.N);
    const exit=new Int32Array(net.nNodes).fill(-1);
    for(let i=0;i<n;i++)exit[net.exits?.[i]??i]=i;
    for(let i=0;i<n;i++){
      if(!times.amOpen[i])continue;
      distance.fill(1e30);distance[i]=0;heap.clear();heap.push(0,i);
      while(heap.n){
        const u=heap.pop(),d=heap.lastKey;
        if(d>distance[u])continue;
        const s=exit[u];
        if(s>=0&&times.amOpen[s]){
          const walk=acc.urbanWalk?.[s]||[];
          for(let k=0;k<walk.length;k+=2){
            const c=walk[k],w=walk[k+1];
            if(mark[c]===i+1||w>G.walk.maxAccessM||d+w/G.walk.mPerMin>45)continue;
            mark[c]=i+1; result[i]+=city.jobs[c];people[i]+=city.pop[c];
          }
        }
        for(let a=net.outStart[u];a<net.outStart[u+1];a++){
          const e=net.outEdge[a],v=net.eTo[e],t=d+times.dt[e];
          if(t<=45 && t<distance[v]){distance[v]=t;heap.push(t,v);}
        }
      }
    }
    return {jobs:result,pop:people};
  }
  function surroundings(g,s,road,fac){
    const city=g.city,L=CM.LU;
    let p=0,j=0,ind=0,market=0,buildable=0,vacant=0,linked=0,total=0;
    around(city,s.x,s.y,800,c=>{
      total++;p+=city.pop[c];j+=city.jobs[c];
      const use=city.lu[c]===L.RURAL?city.plan[c]:city.lu[c];
      if(use===L.IND)ind++;
      if(use===L.COM||use===L.MIX)market++;
      if(!land(city,c))return;
      buildable++;
      if(road[c]){linked++;if(!city.street[c]||city.pop[c]+city.jobs[c]<400)vacant++;}
    });
    const count={},types=new Set();
    for(const f of fac){
      if(f.ext||f.t==='event'||Math.abs(f.x-s.x)>5||Math.hypot(f.x-s.x,f.y-s.y)*G.CELL_M>1050)continue;
      count[f.t]=(count[f.t]||0)+1;types.add(f.t);
    }
    const c=city.cellAt(s.x,s.y),r=c<0?null:group(g,c);
    const hub=count.air||count.rail||count.coach||count.port;
    const type=hub?'交通枢纽':count.industry||ind>total*.35?'工业型':count.uni||count.tech?'科教型':
      count.theme||count.scenic||r?.scenic?'旅游型':count.cbd||r?.plan==='cbd'||market>total*.5||j>Math.max(1500,p*1.35)?'商务型':
      r?.plan==='newtown'||vacant>total*.36?'新城型':'居住型';
    return {p,j,type,r,buildable,linked,vacant,total,amenities:types.size,
      housing:Math.min(1,((count.school||0)+(count.hosp||0)+(count.market||0)+(count.park||0)+(count.shop||0))*.28),
      business:Math.min(1,((count.tech||0)+(count.industry||0)+(count.venue||0)+(count.culture||0)+(count.cbd||0)+(hub?1:0))*.42)};
  }
  function stationProfile(g,i,st,local,times,access,base,tot){
    const m=g.model, id=st.id, s=g.net.stations[id]||st, lineCount=times.lines[i].size;
    const opened=times.active[i]===1;
    const age=base?Math.max(0,base.activeMonths+(opened?Math.max(0,ym(g)-base.last):0)):
      g.urbanState&&!s.tk&&!s.inherited?0:Math.max(0,Math.round(CM.Mobility.age(g,g.compiled,i)*12));
    const type=lineCount>=3||lineCount>=2&&local.type==='居住型'?'综合换乘':local.type;
    const sd=!m.dailyStale&&m.stDailyWk?.inn?.length===g.compiled.stations.length?m.stDailyWk:null;
    const activity=sd?clamp(((sd.inn[i]||0)+(sd.out[i]||0)) / 30000):0;
    const service=clamp(times.rate[i]/12)**.65/(1+times.delay[i]*.08);
    const outside=Math.max(0,access.jobs[i]-local.j);
    const market=.7*clamp(Math.sqrt(outside/Math.max(35000,tot.jobs*.12)))+.3*clamp(Math.sqrt(Math.max(0,access.pop[i]-local.p)/Math.max(65000,tot.pop*.12)));
    const routes=clamp((lineCount-1)*.55);
    const supply=clamp((local.linked+.65*local.vacant)/Math.max(1,local.total));
    const demand=clamp(.36+.35*clamp((local.p+local.j)/28000)+.14*activity+.15*clamp(local.amenities/3));
    const potential=clamp(.30*market+.20*supply+.15*service+.15*demand+.10*routes+.05*clamp(local.amenities/4)+.05*clamp((s.tod||0)/3));
    const k=opened?clamp((.28+1.30*potential)*maturity(age)*(.42+.58*service)*(.62+.38*clamp(market*2.4)),0,1.5):0;
    const limit=!opened?'尚未接通运营线路':local.buildable<3?'周边可开发土地有限':
      local.linked<.42*local.buildable?'道路通达性不足':times.delay[i]>4?'高峰拥挤':
      times.rate[i]<4?'发车间隔较长':market<.22?'可达岗位较少':!local.amenities?'配套设施不足':'暂无明显限制';
    return {id,name:s.name,x:st.x,y:st.y,k,type,stage:opened?stage(age):base?.activeMonths>0?'暂停运营':g.compiled.serviced[i]?'待发车':'待接线',
      potential,age,reachable:Math.round(access.jobs[i]),limit,service,active:opened,lines:lineCount,market,local};
  }
  // 同一区块内主站贡献为主，第二座车站只在覆盖互补时加强，两站之间沿街填充。
  function compute(g){
    const m=g.model, city=g.city, net=m.net, acc=net.acc, N=city.N, C=net.C;
    const walk=new Float32Array(N).fill(Infinity), owner=new Int32Array(N).fill(-1);
    const main=new Float32Array(N),second=new Float32Array(N),field=new Float32Array(N), potential=new Float32Array(N), res=new Float32Array(N).fill(1),job=res.slice();
    const road=city.roadAccess(), times=trainTimes(g,net), access=reach(g,net,times), tot=city.totals();
    const byId=new Map(),all=[],centers=[], candidates=[], zone=m.fn?.list||[], history=g.urbanState?.stations;
    let strength=0,covered=0;
    const add=(c,d,a,feed)=>{
      if(!road[c]||!land(city,c))return;
      const h=a.local, near=d<=300?1:d<=600?1-.42*(d-300)/300:d<=1000?.58-.33*(d-600)/400:
        d<=1500?.25-.15*(d-1000)/500:.10*clamp((2500-d)/1000);
      const use=city.lu[c]===CM.LU.RURAL?city.plan[c]:city.lu[c];
      const housing=use===CM.LU.RES||use===CM.LU.MIX, work=use===CM.LU.COM||use===CM.LU.IND;
      const home=a.type==='居住型'||a.type==='新城型',center=a.type==='综合换乘'||a.type==='交通枢纽';
      const gain=a.k*near*(feed?.65:1)*(a.level?1+.04*a.level:1);
      if(gain>main[c]){second[c]=main[c];main[c]=gain;owner[c]=a.i;}
      else if(gain>second[c])second[c]=gain;
      field[c]=Math.min(1.5,main[c]+second[c]*.14);
      potential[c]=Math.max(potential[c],a.potential*Math.sqrt(near));
      const p=gain*(home?1.07:work?.62:.89)*(housing?1:.88)*(1+.08*h.housing);
      const j=gain*(home?.78:center?1.16:1.02)*(work||use===CM.LU.MIX?1:.85)*(1+.09*h.business);
      const k=city.regions[city.region[c]].heritage?.32:1;
      res[c]=Math.min(4.5,Math.max(res[c],1+2.65*k*p));
      job[c]=Math.min(4.5,Math.max(job[c],1+2.85*k*j));
    };
    for(let i=0;i<C.stations.length;i++){
      const s=C.stations[i],local=surroundings(g,s,road,zone);
      const a=stationProfile(g,i,s,local,times,access,history?.get(s.id),tot);
      byId.set(a.id,a);a.i=i;
      if(!a.active)continue;
      strength+=a.service*(.3+.7*a.market);
      all.push(a);
      // 保留原有成熟中心。新中心需实际人口、岗位、运营及配套共同支撑。
      const critical=Math.max(7000,Math.min(42000,tot.pop*.008)), scale=(local.p+local.j*1.6)/critical;
      const base=local.j>critical*.62&&scale>1.4;
      if(a.lines>=2 && a.market>.22 && a.service>.34 && (a.age>=6||base) && local.linked>1 && scale>.22){
        const balance=Math.min(local.j,local.p)/Math.max(1,local.j+local.p);
        const rank=scale*(.55+a.service*.45)*(.8+Math.min(3,a.lines)*.1);
        const level=base&&rank>2.4&&a.lines>=3?3:
          rank>1&&balance>.10&&local.amenities>=2&&(base||a.age>=24)?2:1;
        candidates.push({a,rank,level});
      }
    }
    const primary=Array.from(CM.DATA.centers||[]).filter(c=>Number.isFinite(c.x+c.y)&&(c.pop||c.jobs))
      .sort((a,b)=>b.jobs+b.pop-(a.jobs+a.pop))[0];
    if(primary){
      const c=city.cellAt(primary.x,primary.y);
      if(c>=0&&city.regionOpen[city.region[c]]&&(city.pop[c]+city.jobs[c]>0||city.street[c]))
        centers.push({x:primary.x,y:primary.y,name:primary.name||group(g,c).name,level:3,k:1});
    }
    for(const {a,level} of candidates.sort((a,b)=>b.level-a.level||b.rank-a.rank)){
      if(centers.some(c=>Math.hypot(a.x-c.x,a.y-c.y)*G.CELL_M<2400))continue;
      a.level=level;
      centers.push({x:a.x,y:a.y,name:a.name,level,k:a.k,id:a.id});
      if(centers.length>=24)break;
    }
    for(const a of all){
      const path=acc.urbanWalk?.[a.i]||[];
      for(let k=0;k<path.length;k+=2){
        const c=path[k],d=path[k+1];
        if(d<=G.walk.maxAccessM&&d<walk[c]){
          if(!Number.isFinite(walk[c]))covered+=city.pop[c];
          walk[c]=d;
        }
        add(c,d,a,false);
      }
    }
    // 同一地块只结算一次双站互补，避免堆站叠乘或换建站顺序改变结果。
    for(let c=0;c<N;c++)if(second[c]>0&&walk[c]>300){
      const infill=1+Math.min(.12,second[c]*.23);
      res[c]=Math.min(4.5,res[c]*infill);job[c]=Math.min(4.5,job[c]*infill);
    }
    // 外围接驳采用沿路到站距离，限定同侧可开发地块，直线相邻不会跨水吸引。
    for(let z=0;z<m.Z;z++){
      const feed=acc.feeders?.[z]?.find(f=>f.km<=2.5&&times.active[f.s]);
      if(!feed)continue;
      const a=byId.get(C.stations[feed.s].id);
      for(const c of m.zoneCells[z]||[]){
        if(field[c]||!road[c])continue;
        const x=c%city.W+.5,y=Math.floor(c/city.W)+.5;
        const d=Math.max(1500,feed.km*1000,Math.hypot(x-a.x,y-a.y)*G.CELL_M);
        if(d<2500)add(c,d,a,true);
      }
    }
    all.sort((a,b)=>b.k-a.k);
    const coverage=clamp(covered/Math.max(1,tot.pop)), quality=strength/Math.max(1,all.length);
    const M=clamp(Math.sqrt(coverage/.5)*(.40+.60*quality));
    const bonus=Math.min(.10,.10*clamp(coverage/.60)*(.25+.75*quality));
    return {byId,walk,owner,coverage,field,potential,res,job,centers,all,top:all.slice(0,24),M,w:1,bonus};
  }
  function current(g){
    if(!g?.model?.net?.acc||!g.city?.region||!g.compiled||g.mapId!==CM.mapId)return null;
    const m=g.model, prev=info.get(g), key=[ym(g),g.netVersion,g.opsVersion,g.fleet?.ver,g.city.version,g.city.terrainVer,g.city.lockVer,
      g.city.roadVersion,m.version,m.dailyStale,!!g.city.unlockAll].join('/');
    if(prev?.key===key&&prev.net===m.net&&prev.daily===m.stDailyWk&&prev.state===g.urbanState)return prev.value;
    const value=compute(g);
    info.set(g,{key,net:m.net,daily:m.stDailyWk,state:g.urbanState,value});return value;
  }
  A.centers=g=>current(g)?.centers||[];
  A.pull=g=>{
    const v=current(g);
    return v?.all.length?v:null;
  };

  // 年度快照按格压缩非零连续段，居民、岗位、城市化标志与累计净分配分开存。
  // 历史展示取整。当前累计值按 Float32 的原始位保存，反复存读不产生舍入偏差。
  function pack(cols,n,scale=1){
    const bytes=[];
    const put=v=>{while(v>=128){bytes.push((v&127)|128);v=Math.floor(v/128);}bytes.push(v);};
    let last=-1;
    for(let i=0;i<n;i++){
      let mask=0;
      for(let k=0;k<cols.length;k++)if(Math.round(cols[k][i]*scale))mask|=1<<k;
      if(!mask)continue;
      put(i-last);last=i;put(mask);
      for(let k=0;k<cols.length;k++)if(mask&(1<<k)){
        const v=Math.round(cols[k][i]*scale);put(v<0?-v*2-1:v*2);
      }
    }
    return U.bytesToB64(Uint8Array.from(bytes));
  }
  function unpack(str,n,width,scale=1,exact=false){
    if(typeof str!=='string'||str.length>48*n+16)throw Error('urban snapshot size');
    const cols=Array.from({length:width},()=>exact?new Uint32Array(n):new Float32Array(n)),bytes=U.b64ToBytes(str);
    let i=-1,j=0;
    const get=()=>{let v=0,mul=1;while(j<bytes.length&&mul<2**42){
      const b=bytes[j++];v+=(b&127)*mul;if(b<128)return v;mul*=128;
    }throw Error('urban snapshot format');};
    while(j<bytes.length){
      const d=get(), mask=get();i+=d;
      if(!d||i>=n||mask>=1<<width||!mask)throw Error('urban snapshot index');
      for(let k=0;k<width;k++)if(mask&(1<<k)){
        const v=get();if(v>1e11)throw Error('urban snapshot value');
        cols[k][i]=(v%2?-(v+1)/2:v/2)/scale;
      }
    }
    return cols;
  }
  const snap=(city,state,date)=>({date,data:pack([city.pop,city.jobs,city.street,state.lp,state.lj],city.N)});
  function baseline(g,s,date,age,state){
    const t=totals(g,s,state);
    return {...t,x:s.x,y:s.y,start:date,last:date,activeMonths:age};
  }
  A.init=function(g,raw){
    const city=g.city,n=city.N,date=ym(g);
    const fresh={lp:new Float32Array(n),lj:new Float32Array(n),stations:new Map(),log:[],last:date,updates:[]};
    let s=fresh;
    if(raw?.v===1&&raw.w===city.W&&raw.h===city.H&&raw.id===g.mapId&&raw.last===date){
      try{
        const [lp,lj]=raw.exact?unpack(raw.balance,n,2,1,true).map(q=>new Float32Array(q.buffer)):unpack(raw.balance,n,2,100);
        if(!lp.every(Number.isFinite)||!lj.every(Number.isFinite))throw Error('urban balance');
        if(!Array.isArray(raw.log)||raw.log.length>11)throw Error('urban log');
        const log=raw.log.filter((p,i)=>Number.isInteger(p.date)&&p.date<=date&&date-p.date<132&&
          (!i||p.date>raw.log[i-1].date)&&typeof p.data==='string'&&p.data.length<=48*n+16);
        const stations=new Map();
        for(const [id,t] of raw.stations||[]){
          const st=g.net.stations[id];
          if(!st||!t||t.start>date||t.last>date||t.activeMonths<0||t.activeMonths>120000)continue;
          if([t.x,t.y,t.pop,t.jobs,t.lp,t.lj,t.streets,t.start,t.last,t.activeMonths,t.time??0].every(Number.isFinite))stations.set(id,t);
        }
        const sites=new Map();
        for(const [c,start] of raw.sites||[])if(Number.isInteger(c)&&c>=0&&c<n&&Number.isInteger(start)&&date-start>=0&&date-start<=24)sites.set(c,start);
        city.sites=sites;
        s={lp,lj,log,stations,last:date,updates:Array.isArray(raw.updates)?raw.updates.filter(t=>typeof t?.text==='string'&&t.ym===date).slice(0,2):[]};
      }catch(e){console.warn('城市发展记录已从本月重新统计',e);}
    }
    if(!s.log.length)s.log.push(snap(city,s,date));
    g.urbanState=s;info.delete(g);
    const C=g.compiled;
    for(let i=0;i<C.stations.length;i++){
      const st=C.stations[i];
      if(!s.stations.has(st.id)&&C.serviced[i]){
        const age=s===fresh||g.net.stations[st.id]?.tk?Math.round(CM.Mobility.age(g,C,i)*12):0;
        s.stations.set(st.id,baseline(g,st,date,age,s));
      }
    }
  };
  A.beforeBuild=function(g,proposed){
    const old=g.urbanState;if(!old)return;
    const stations=new Map();
    for(const s of Object.values(proposed.stations)){
      if(s.v)continue;
      const t=old.stations.get(s.id);
      if(t&&Math.hypot(t.x-s.x,t.y-s.y)<.01)stations.set(s.id,t);
      else if(g.draft?.compiled?.serviced[g.draft.compiled.sIndex.get(s.id)]){
        const age=t&&Math.hypot(t.x-s.x,t.y-s.y)*G.CELL_M<200?t.activeMonths:0;
        stations.set(s.id,baseline(g,s,ym(g),age,old));
      }
    }
    g.urbanState={...old,stations};
  };
  A.save=function(g){
    const s=g.urbanState;if(!s)return;
    return {v:1,id:g.mapId,w:g.city.W,h:g.city.H,last:s.last,log:s.log,exact:true,balance:pack([new Uint32Array(s.lp.buffer),new Uint32Array(s.lj.buffer)],g.city.N),
      stations:Array.from(s.stations),sites:Array.from(g.city.sites||[]),updates:s.updates};
  };
  A.begin=function(g){
    if(!g.urbanState)A.init(g);
    const state=g.urbanState, v=current(g),stations=new Map(),date=ym(g);
    if(!v)return null;
    for(const a of v.byId.values()){
      const old=state.stations.get(a.id);
      if(!a.active&&!old?.activeMonths){
        if(g.compiled.serviced[a.i])stations.set(a.id,baseline(g,a,date,0,state));
        continue;
      }
      const t=old||baseline(g,a,date-1,Math.max(0,a.age-1),state);
      stations.set(a.id,{...t,last:date,activeMonths:t.activeMonths+(a.active?Math.max(0,date-t.last):0)});
    }
    return {stations,date,pull:v.all.length?v:null,walk:v.walk,coverage:v.coverage};
  };
  A.finish=function(g,b,gr){
    const old=g.urbanState, {date,pull,stations}=b, city=g.city;
    const s={stations,last:date,log:old.log,updates:[],lp:old.lp,lj:old.lj};
    if(gr.ledPop&&gr.ledJobs){
      s.lp=old.lp.slice();s.lj=old.lj.slice();
      for(let i=0;i<city.N;i++){
        s.lp[i]+=gr.ledPop[i];s.lj[i]+=gr.ledJobs[i];
      }
    }
    if(!s.log.length||date-s.log[s.log.length-1].date>=12){
      s.log=s.log.slice(-10);s.log.push(snap(city,s,date));
    }
    if(pull)for(const a of pull.all){
      const t=stations.get(a.id),months=t.activeMonths;
      if(months<6||months%6||months>36)continue;
      const q=totals(g,a,s),p=q.lp-t.lp,j=q.lj-t.lj;
      if(p+j<80)continue;
      const en=CM.I18n?.get()==='en',kind=j>p?'jobs':'pop';
      const num=Math.round(Math.max(p,j)),newSt=Math.max(0,q.streets-t.streets);
      const text=en?('Near '+CM.I18n.text(a.name)+', the metro has helped attract about '+num+(kind==='jobs'?' jobs.':' residents.')):
        a.name+'站附近'+(newSt>0?'多了'+newSt+'个新街区，':'，')+'估计地铁带来了约'+num+(kind==='jobs'?'个岗位。':'位居民。');
      s.updates.push({text,id:a.id,ym:date,vol:num,kind});
      if(s.updates.length>=2)break;
    }
    g.urbanState=s;
  };
  A.station=function(g,id){
    if(typeof id==='object')id=id.id;
    const v=current(g), a=v?.byId.get(id);
    if(!a)return null;
    const s=g.urbanState, t=s?.stations.get(id), now=totals(g,a,s), before=t||now;
    return {...a,type:A.text(a.type),stage:A.text(a.stage),limit:A.text(a.limit),population:now.pop,jobs:now.jobs,
      dPop:now.pop-before.pop,dJobs:now.jobs-before.jobs,ledPop:now.lp-before.lp,ledJobs:now.lj-before.lj,
      months:t?Math.max(0,ym(g)-t.start):0,land:Math.max(0,now.streets-before.streets),
      saved:Number.isFinite(before.time)&&Number.isFinite(now.time)&&t?before.time-now.time:null};
  };
  A.changes=function(g,years){
    const s=g.urbanState, city=g.city,n=city.N;
    const end=s?.last??ym(g),want=end-12*clamp(+years||1,1,10);
    const key=[want,city.version].join('/');
    const prev=history.get(g);if(prev?.s===s&&prev.key===key)return prev.data;
    const result={pop:new Float32Array(n),jobs:new Float32Array(n),land:new Uint8Array(n),ledPop:new Float32Array(n),ledJobs:new Float32Array(n),months:0};
    if(!s?.log?.length)return result;
    const start=Math.max(want,s.log[0].date),lo=s.log.filter(p=>p.date<=start).pop(),hi=s.log.find(p=>p.date>=start);
    if(!lo)return result;
    result.months=end-start;
    const now=[city.pop,city.jobs,city.street,s.lp,s.lj];
    if(end>start)try{
      const a=unpack(lo.data,n,5),b=hi&&hi!==lo?unpack(hi.data,n,5):now;
      const k=(start-lo.date)/Math.max(1,(hi?.date??end)-lo.date);
      for(const [q,out] of [[0,result.pop],[1,result.jobs],[3,result.ledPop],[4,result.ledJobs]]){
        for(let c=0;c<n;c++)out[c]=Math.round(now[q][c]-a[q][c]-(b[q][c]-a[q][c])*k);
      }
      for(let c=0;c<n;c++)if(city.street[c]&&!(k<.5?a:b)[2][c])result.land[c]=1;
    }catch(e){result.months=0;}
    history.set(g,{s,key,data:result});return result;
  };
  A.sites=function(g){
    const v=current(g), city=g.city,out=new Map();
    if(!v)return out;
    if(v.sites)return v.sites;
    const date=ym(g),road=city.roadAccess();
    for(const [c,began]of city.sites||[]){
      const age=date-began;
      if(age<0||age>24||!city.street[c]||!land(city,c))continue;
      const a=v.owner[c]>=0?v.byId.get(g.model.net.C.stations[v.owner[c]].id):null;
      const months=clamp(5+Math.round((city.bh[c]||0)/8),5,22);
      if(age>=months)continue;
      out.set(c,{age,months,progress:age/months,type:a?.type||'',stage:a?.stage||'',newLand:city.urbanYear[c]===Math.floor(began/12),planned:false});
    }
    for(const a of v.byId.values()){
      const st=g.net.stations[a.id],since=st?.serviceSince||st?.built;
      if(!since||st.inherited||st.tk||a.age>=3||(!a.active&&date-U.ymIndex(since[0],since[1])>=3))continue;
      let best=-1,score=0;
      const cells=g.model.net.acc.urbanWalk?.[a.i]||[];
      for(let k=0;k<cells.length;k+=2){
        const c=cells[k],d=cells[k+1];
        if(out.has(c)||!road[c]||!land(city,c)||city.street[c]||(a.active?v.owner[c]!==a.i:v.owner[c]>=0))continue;
        const value=(a.active?v.potential[c]:a.potential)/(1+d/600);
        if(value>score){score=value;best=c;}
      }
      if(best>=0)out.set(best,{age:a.age,months:3,progress:0,type:a.type,stage:a.stage,planned:true,newLand:true});
    }
    return v.sites=out;
  };
  A.site=(g,c)=>A.sites(g).get(c)||null;
  // 草案只读已编译的试算网络。按拟开通服务、实际可用地、既有线网竞争与城市迁入预算估计区间。
  A.forecast=function(g){
    const d=g.draft;if(!d)return null;
    const cache=forecasts.get(g), key=[d.ver,g.netVersion,ym(g),g.city.version,g.fleet?.ver,d.pred?.state,CM.I18n?.get()].join('/');
    if(cache?.d===d&&cache.key===key)return cache.data;
    const C=g.draftCompiled(),old=g.compiled,m=g.model,city=g.city,added=[],currentNet=current(g);
    if(!C||!currentNet)return null;
    C.stations.forEach((s,i)=>{
      const p=old.sIndex.get(s.id),st=old.stations[p];
      if(!C.serviced[i])return;
      if(!old.serviced[p]||!st||Math.hypot(st.x-s.x,st.y-s.y)*G.CELL_M>=200)added.push(i);
    });
    if(!added.length)return null;
    const road=city.roadAccess(),cells=new Set(),areas=new Map(), tot=city.totals();
    let center='',best=0,p=0,j=0,blocked=0,empty=0;
    const draftPlan=m.fleetOf?.({C});
    const service=C.routes.map((r,k)=>{
      const fp=draftPlan?.[k];
      if(!fp)return CM.Model.serviceFloor(r,0);
      let f=0;
      for(let dir=0;dir<(r.loop?2:1);dir++){
        const cap=fp.avail[dir],units=fp.manual?Math.max(0,...fp.manual[dir]):cap;
        f=Math.max(f,Math.min(units,cap)*3600/Math.max(60,r.cycleSec));
      }
      return Math.min(G.metro.fMax,f);
    });
    const acc=m.computeAccess(C);
    for(const i of added){
      const st=C.stations[i],h=surroundings(g,st,road,m.fn.list);
      const routes=C.stationRoutes[i].filter(k=>service[k]>0);
      if(!routes.length)continue;
      const hub=new Set(routes.map(k=>C.routes[k].lineId)).size,served=routes.reduce((n,r)=>n+C.routes[r].stIdx.length,0);
      const rate=clamp(Math.max(...routes.map(k=>service[k]))/12);
      const quality=clamp(.20+.28*clamp(served/12)+.17*clamp(hub-1)+.18*clamp(h.amenities/3)+.17*clamp(h.linked/18))*(.42+.58*rate);
      if(hub>=2&&quality>best&&h.linked>=5){center=st.name;best=quality;}
      for(const c of acc.stationCells[i]||[]){
        if(cells.has(c))continue;
        cells.add(c);
        if(!land(city,c)){blocked++;continue;}
        if(!road[c]){empty++;continue;}
        const r=group(g,c);areas.set(r.name,(areas.get(r.name)||0)+1);
        const use=city.lu[c]===CM.LU.RURAL?city.plan[c]:city.lu[c],L=CM.LU;
        const free=clamp(1-(city.pop[c]+city.jobs[c])/3600);
        const w=quality*free*(1-clamp(currentNet.field[c]*.65,0,.85))*(r.heritage?.2:1);
        p+=w*(use===L.RES||use===L.MIX?480:130);
        j+=w*(use===L.COM||use===L.IND?500:use===L.MIX?270:90);
      }
    }
    const growth=Math.max(0,U.interp(G.growth.popCurve,g.year()+3)-U.interp(G.growth.popCurve,g.year()));
    const band=(val,cap)=>[Math.round(Math.min(cap*.6,val*.34)),Math.round(Math.min(cap,val*1.15))];
    const data={pop:band(p,tot.pop*.028+growth*.70),jobs:band(j,tot.jobs*.042+growth*.4),
      center,areas:[...areas].sort((a,b)=>b[1]-a[1]).slice(0,3).map(a=>a[0]),
      limit:A.text(!added.some(i=>C.stationRoutes[i].some(k=>service[k]>0))?'首班车尚未开行':!cells.size||empty>cells.size*.32?'道路通达性不足':blocked>cells.size*.4?'受地形或保护范围限制':
        p+j<500*added.length?'周边可开发土地有限':'参考当前用地与班次')};
    forecasts.set(g,{d,key,data});return data;
  };
})(window.CM);
