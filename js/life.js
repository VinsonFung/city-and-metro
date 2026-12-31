// 城市生活圈。名录按地图提供经纬度、稳定编号和启用年代。所有规模与出行时段均为游戏估算。
(function(CM){
  'use strict';
  const Life=CM.Life={}, Fac=CM.Fac, T=Fac.TYPES, U=CM.U;
  Object.assign(T,{
    industry:{name:'产业园区',icon:'factory',p:{sh:1},we:.44,L:1.25,r:1.2,group:'就业'},
    tech:{name:'科技园区',icon:'chip',p:{sh:1},we:.52,L:1.45,r:1.1,group:'就业'},
    school:{name:'中小学校',icon:'school',p:{sc:1},we:.45,L:.72,r:.55,group:'教育'},
    culture:{name:'文化场馆',icon:'camera',p:{lz:1},we:1.24,L:1.68,r:.6,group:'旅游休闲'},
    theme:{name:'主题乐园',icon:'star',p:{lz:1},we:1.34,L:2.75,r:1.15,group:'旅游休闲'},
    civic:{name:'公共服务',icon:'building',p:{sh:1},we:.40,L:1.2,r:.57,group:'公共服务'},
    market:{name:'集市',icon:'bag',p:{sh:1},we:1.08,L:.93,r:.65,group:'商业'},
    coach:{name:'客运站',icon:'bus',p:{hb:1},hub:true,we:1.06,L:0,r:.55,group:'交通枢纽'}
  });
  const en={'上课与教职工通勤':'Classes and staff commutes','上午就诊与轮班':'Morning visits and shift changes','午后购物与晚间返程':'Afternoon shopping and evening returns','到访规律':'Visit pattern','岗位来源':'Employment','新启用':'Now open','新设施':'New facility','设施出行':'Facility trips','分班工人':'Shift worker','园区上班族':'Office worker','接孩子的家长':'Parent','看展的市民':'Gallery visitor','来游玩的游客':'Visitor','办事的市民':'Resident','赶早市的':'Market shopper','坐巴士的乘客':'Bus passenger','接送孩子':'School run','市民办事':'Public services','上下班':'Commuting','早市采购':'Morning shopping','产业园区':'Industrial park','科技园区':'Technology park','中小学校':'School','文化场馆':'Cultural venue','主题乐园':'Theme park','公共服务':'Public services','集市':'Market','客运站':'Bus terminal','全部设施':'All facilities','设施类型':'Facility type','就业':'Employment','位置：公开地图参考':'Location: public map data','年份：启用年代估算':'Opening era: estimated','通勤来自本区已有岗位':'Commuters use existing jobs in this zone','通勤与办事':'Commuting and errands','早班与交班':'Early and changing shifts','上学与放学':'School start and dismissal','早市':'Morning market','日间参观':'Daytime visits','周末游玩':'Weekend visits','晚间散场':'Evening departures','办公通勤':'Office hours','到发接驳':'Passenger transfers','日间办事':'Daytime errands','开放年代与规模为游戏估算。':'Opening era and volumes are game estimates.'};
  if(CM.I18N_EN)Object.assign(CM.I18N_EN,en);
  for(const [id,rows] of Object.entries(CM.LIFE_MAPS||{})){
    if(!CM.I18N_EN_MAP)break;
    const names=CM.I18N_EN_MAP[id]||={};
    for(const [,name,,,,,english] of rows)if(english)names[name]=english;
  }
  const weights={industry:.00042,tech:.00056,civic:.00083,school:.00096,market:.0014,culture:.00165,theme:.0035,
    hosp:.0027,uni:.0028,venue:.0017,stadium:.0019,cbd:.0017,park:.00165,scenic:.0019,shop:.0021};
  const jobs={industry:.39,tech:.35,cbd:.28,civic:.12,uni:.075,hosp:.09};
  const peaks={uni:'上课与教职工通勤',hosp:'上午就诊与轮班',shop:'午后购物与晚间返程',industry:'早班与交班',tech:'办公通勤',cbd:'办公通勤',school:'上学与放学',civic:'日间办事',market:'早市',culture:'日间参观',theme:'周末游玩',stadium:'晚间散场',coach:'到发接驳'};
  Life.enabled=()=>!!CM.LIFE_MAPS?.[CM.mapId];
  Life.records=function(){
    if(!Life.enabled())return [];
    const p=CM.GEO.proj;
    return CM.LIFE_MAPS[CM.mapId].map(([id,n,t,lat,lon,y0,english,y1])=>{
      const at=[(lon-p.lon0)*p.kx,(p.lat0-lat)*p.ky];
      const rec={id:'life-'+CM.mapId+'-'+id,n,t,at,y0,y1,life:true,tour:t==='theme'||t==='scenic',
        src:{pos:'位置：公开地图参考',year:'年份：启用年代估算'}};
      const w=weights[t], curve=a=>[[y0,.6*a],[y0+3,a]];
      if(T[t].hub)rec.pax=curve(t==='coach' ? .08 : t==='port' ? .06 : .15);
      else rec.w=curve(w);
      return rec;
    });
  };
  Life.prepare=function(f,s){
    if(!Life.enabled())return;
    if(s.life)f.life=true;
    // 已在历史地图上出现的同一地点沿用原编号、年代与规模。
    if(f.t==='scenic'&&!f.plan){
      if(/迪士尼|环球影城|欢乐谷|主题乐园|长隆欢乐世界/.test(f.name))f.t='theme';
      else if(/博物|美术馆|科技馆|艺术馆|图书馆|大剧院|音乐厅/.test(f.name))f.t='culture';
      f.T=T[f.t];
    }
    if(jobs[f.t]){f.work=jobs[f.t];f.p={hw:1,...f.p};}
    f.peak=peaks[f.t]||'';
  };
  // 同类设施争夺同一批访问者。避免相邻场馆抢走过多全市出行。
  // 服务范围和客源吸引分别控制。规模仍取地图曲线，区域自动设施不套用地标级权重。
  // 吸引权重、跨区距离系数、地铁便利度（等效分钟）。
  const profiles={
    uni:[1.10,1.08,2.8], hosp:[1.12,1.08,2.3], shop:[1.08,1.06,2.9],
    industry:[1.04,1.04,2.1], tech:[1.06,1.06,2.2], cbd:[1,1,1.2], civic:[1,1,1.1],
    scenic:[1.06,1.05,2.6], theme:[1.10,1.08,3], culture:[1.06,1.03,2.1],
    stadium:[1.03,1.04,2.2], venue:[1.04,1.04,2.3], event:[1,1,2.5],
    school:[1,.96,0], market:[1,.96,0], park:[1,1,.7],
    air:[1,1.10,1.7], rail:[1,1.06,1.4], port:[1,1.04,1], coach:[1,1,1]
  };
  const standard=[1,1,0];
  Life.level=function(f,y){
    if(f.intercity||f.ext?.gate)return 0;
    if(f.T.hub)return 2;
    if(f.t==='market'||f.t==='school')return 0;
    if(f.gen)return 1;
    if(f.t==='park')return f.tour || f.r>=2 ? 2 : 1;
    if(f.t==='cbd'||f.t==='theme'||f.t==='uni'||f.t==='scenic'||f.t==='venue'||f.t==='stadium')return 2;
    return f.r>=1.1 || f.tour || (f.w && U.interp(f.w,y)>=.003) ? 2 : 1;
  };
  Life.profile=function(f,y){
    const p=profiles[f.t]||standard,level=Life.level(f,y);
    if(!level)return f.t==='school'||f.t==='market'?p:standard;
    const scale=level===2?1:f.gen ? .32:.64;
    return [1+(p[0]-1)*scale,1+(p[1]-1)*scale,p[2]*scale];
  };
  Life.shares=function(list,y,profilesBySite,blend=1){
    const km=CM.CFG.CELL_M/1000;
    return list.map((f,i)=>{
      let n=0;
      if(f.life&&!f.T.hub)for(const g of list)if(g!==f&&f.t===g.t)n+=Math.max(0,1-U.dist(g.x,g.y,f.x,f.y)*km/2);
      const factor=(profilesBySite?.[i]||Life.profile(f,y))[0];
      return Fac.share(f,y)*(1+blend*(factor-1))/(1+.65*n);
    });
  };
  Life.districtSite=function(city,k,base,road,out){
    const W=city.W, H=city.H, [x,y]=base, S=city.FS, mask=city.wmask;
    let site=null, best=-1;
    const near=out.filter(f=>!f.plan&&!f.ext&&Math.abs(f.x-x)<10&&Math.abs(f.y-y)<10);
    for(let j=Math.max(0,Math.floor(y)-6);j<=Math.min(H-1,Math.floor(y)+6);j++)
      for(let i=Math.max(0,Math.floor(x)-6);i<=Math.min(W-1,Math.floor(x)+6);i++){
        const c=j*W+i,a=i+.5,b=j+.5;
        if(city.region[c]!==k||city.landMax[c]<.55||!road[c])continue;
        const water=mask&&mask[Math.floor(b*S)*city.FW+Math.floor(a*S)];
        if(water>0&&water<=60000)continue;
        const score=road[c]/(1+U.dist(x,y,a,b)*.36);
        if(score>best&&!near.some(f=>U.dist(f.x,f.y,a,b)<1.55)){best=score;site=[a,b];}
      }
    return site;
  };
  Life.nameNear=function(city,x,y,used,label,limit=Infinity){
    if(!city||!Life.enabled())return;
    let best=Math.min(limit,300/CM.CFG.CELL_M), name;
    for(const f of Fac.list(city)){
      if(!f.life)continue;
      const d=U.dist(x,y,f.x,f.y);
      if(d>best||!Fac.active(f,city.terrainYear,city))continue;
      const n=label(f.name);
      if(n&&!used.has(n)){best=d;name=n;}
    }
    return name;
  };
  // 各方向四时段之和分别为 1，shift 负责按小时数、周末制度折算。
  Life.hours=function(f,j,shift,we){
    switch(f.t){
      case 'hosp':
        shift(j,0,.46,[.56,.17,.15,.12],[.13,.21,.45,.21]);
        shift(j,3,.48,[.45,.45,.08,.02],[.09,.60,.24,.07]);break;
      case 'uni':
        shift(j,0,.46,[.63,.26,.09,.02],[.03,.20,.52,.25]);
        shift(j,1,.40,we?[.16,.47,.23,.14]:[.63,.27,.08,.02],[.04,.21,.45,.30]);break;
      case 'shop':shift(j,2,.36,we?[.09,.58,.23,.10]:[.06,.36,.42,.16],[.02,.27,.32,.39]);break;
      case 'industry':shift(j,0,.78,[.52,.20,.12,.16],[.14,.23,.43,.20]);break;
      case 'tech':case 'cbd':shift(j,0,.70,[.54,.35,.08,.03],[.015,.095,.50,.39]);break;
      case 'civic':shift(j,0,.68,[.75,.21,.03,.01],[.01,.18,.72,.09]);shift(j,2,.74,[.35,.58,.06,.01],[.08,.56,.33,.03]);break;
      case 'school':if(!we)shift(j,1,.75,[.97,.03,0,0],[0,.46,.52,.02]);break;
      case 'market':shift(j,2,.76,[.51,.39,.08,.02],[.20,.58,.17,.05]);break;
      case 'theme':shift(j,4,.76,[.33,.59,.07,.01],[.01,.15,.46,.38]);break;
      case 'culture':shift(j,4,.68,[.18,.64,.12,.06],[.01,.35,.46,.18]);break;
      case 'stadium':shift(j,4,.66,[.06,.36,.48,.10],[.02,.16,.24,.58]);break;
      case 'venue':shift(j,2,.60,[.37,.54,.08,.01],[.02,.22,.52,.24]);break;
    }
  };
  // 职住平衡后，在目的地小区内部拆分到具体工作地点。保留总量、原有岗位和双向时段。
  Life.assignJobs=function*(model,D,start,grow){
    const {Z,fn,zJobs}=model, groups=new Map();
    fn.list.forEach((f,k)=>{
      const z=fn.hostZ[Z+k];
      if(!f.work||!(zJobs[z]>0))return;
      if(!groups.has(z))groups.set(z,[]);
      const prior=f.t==='industry' ? .36:f.t==='tech' ? .32:f.t==='uni'||f.t==='hosp'?0:f.work;
      groups.get(z).push({k,w:prior+(f.work-prior)*(D.rebalance??1)});
    });
    if(!groups.size)return;
    for(const sites of groups.values()){
      const total=sites.reduce((v,s)=>v+s.w,0);
      if(total>.55)for(const s of sites)s.w*=.55/total;
    }
    const {dest,t}=D.out, flow=t[0], found=new Int32Array(fn.list.length).fill(-1);
    // 每行只查询有就业设施的目的地，小区编号可直接索引，省去内层 Map 查询。
    const byZone=Array(Z);
    for(const [z,sites] of groups)byZone[z]=sites;
    const offsets=new Int32Array(Z+1), extra=[], amount=[];
    let stamp=performance.now();
    for(let i=0;i<Z;i++){
      const first=start[i],end=start[i+1];
      for(let k=first;k<end;k++)if(dest[k]>=Z)found[dest[k]-Z]=k;
      for(let k=first;k<end;k++){
        const v=flow[k];
        if(!(v>0))continue;
        const sites=byZone[dest[k]];
        if(!sites)continue;
        for(const s of sites){
          const w=v*s.w;
          // 稀疏就业需求仍留给所在小区，避免为不足每日一次的通勤新增整行路径。
          if(!(w>0) || (w<1 && found[s.k]<first))continue;
          flow[k]-=w;
          if(found[s.k]>=first)flow[found[s.k]]+=w;
          else {extra.push(Z+s.k);amount.push(w);}
        }
      }
      offsets[i+1]=extra.length;
      if(!(i%64)&&performance.now()-stamp>7){yield;stamp=performance.now();}
    }
    if(!extra.length)return;
    const n=D.n+extra.length;
    if(n>D.out.cap)D.out=grow(D.out,D.n,Math.max(n,Math.ceil(D.out.cap*1.2)));
    const out=D.out;
    // 从尾到头腾位，复用已有缓冲。原有的上学、医疗等出行不得丢失或重复。
    for(let i=Z-1;i>=0;i--){
      const a=start[i],b=start[i+1],offset=offsets[i];
      if(offset){
        out.dest.copyWithin(a+offset,a,b);
        for(const col of out.t)col.copyWithin(a+offset,a,b);
      }
      for(let u=offset;u<offsets[i+1];u++){
        out.dest[b+u]=extra[u];out.t[0][b+u]=amount[u];
        for(let q=1;q<6;q++)out.t[q][b+u]=0;
      }
      start[i+1]=b+offsets[i+1];
      if(!(i%128)&&performance.now()-stamp>7){yield;stamp=performance.now();}
    }
    D.n=n;
  };
})(window.CM);
