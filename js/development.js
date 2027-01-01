'use strict';
// 城市发展。游戏数据与界面完全分开，面板预览、地图定位和读档不触发结算。
(function (CM) {
  const T = CM.Tasks, U = CM.U;
  const date = g => [g.clock.y, g.clock.m];
  const enabled = g => !!g?.tasks && !g.noTasks && !g.tutorial && !CM.DATA.tutorial;
  const fresh = () => ({ v: 1, residentStats: 1, plan: null, paused: false, needs: [], stories: [], history: [],
    tracked: [], collapsed: false, autoRecommend: true, ignored: {}, nextNeed: 0, stages: {}, best: {} });
  const cards = s => [s.plan, ...s.needs, ...s.stories].filter(Boolean);
  const point = a => ({ x:a.x, y:a.y, name:a.name });
  const validPoint = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const round = v => Math.round(v * 10) / 10;
  const ready = g => g.model.trafficReady() && !g.model.dailyStale && !g.model.lagWe;
  const wait = { pending:true, done:false, progress:0, detail:'正在更新交通数据' };
  const invalid = { invalid:true, done:false, progress:0, detail:'服务对象已变化，可重新选择目标' };

  // 城区列表从实际可建设地块得到，中心点选有人口或岗位的陆地，避免把镜头定位到水面。
  const areaCache = new WeakMap();
  function regions(g) {
    const c = g.city, mask = c.lockState().mask;
    const stamp = [g.ym(),c.version,c.terrainVer,c.lockVer,+!!c.unlockAll].join('/');
    const cached = areaCache.get(c);
    if (cached && cached.stamp === stamp && cached.mask === mask) return cached;
    const rows = c.regions.map((r,i) => !r.empty && !r.scenic && !r.passOnly && r.id != null && T.goalRegionOpen(c,i) &&
      {i,id:String(r.id),name:r.name || String(r.id),pop:0,jobs:0,cells:[],x:0,y:0});
    for (let k=0; k<c.N; k++) {
      const r=rows[c.region[k]];
      if (!r || mask[k] || c.landFrac[k]<.5) continue;
      const n=c.pop[k]+c.jobs[k];
      if (!(n>0) || c.waterAt(k%c.W+.5, Math.floor(k/c.W)+.5)>60000) continue;
      r.cells.push(k); r.pop+=c.pop[k]; r.jobs+=c.jobs[k];
      r.x+=(k%c.W+.5)*n; r.y+=(Math.floor(k/c.W)+.5)*n;
    }
    const areas = [];
    for (const r of rows) {
      if (!r || !r.cells.length) continue;
      let dist=Infinity;
      const x=r.x/(r.pop+r.jobs), y=r.y/(r.pop+r.jobs);
      for (const k of r.cells) {
        const a=k%c.W+.5,b=Math.floor(k/c.W)+.5,d=(x-a)**2+(y-b)**2;
        if(d<dist && !c.waterAt(a,b)){r.x=a;r.y=b;dist=d;}
      }
      if(!Number.isFinite(dist)){rows[r.i]=false;continue;}
      areas.push({id:r.id,name:r.name,x:r.x,y:r.y});
    }
    const data = {stamp,mask,rows,areas};
    areaCache.set(c,data);
    return data;
  }
  // 建设任务即时查看已配属的车队，支持手动班表和环线单向运营。草案不算开通。
  function service(g) {
    const m=g.model,C=g.compiled,net=m.net;
    const plan=m.fleetOf?.(net), periods=m.ctxs?.wd?.per;
    return C.routes.map((rt,r)=>{
      const fp=plan?.[r];
      if (fp) return fp.avail.some((n,d)=>n>0 && (rt.loop || !d) && (!fp.manual || fp.manual[d].some(v=>v>0)));
      return !periods?.length || periods.some(P=>P?.freq?.length===C.routes.length && CM.Model.boardFreq(P,net,r)>0);
    });
  }
  // 直达线路与站外通道的可换乘线路分开，避免把通道另一端的线路算作本站站台。
  function lineSets(C, active) {
    const lines=C.stations.map(()=>new Set());
    C.routes.forEach((rt,r)=>{ if(active[r]) for(const i of rt.stIdx)lines[i].add(rt.lineId); });
    const transfers=lines.map(s=>new Set(s));
    for(const {a,b} of C.links || []) if(lines[a].size && lines[b].size) {
      for(const id of lines[a])transfers[b].add(id);
      for(const id of lines[b])transfers[a].add(id);
    }
    return {lines,transfers};
  }
  // 同一次评估内复用覆盖和站点统计。停运与复运时即使线路未变，也要刷新。
  const measurements = new WeakMap();
  // 仅在同一轮同步读取期间复用车队与覆盖统计。返回事件循环后重新检查班表。
  let batch;
  function together(g, read) {
    if (batch?.g===g) return read();
    const prev=batch;
    batch={g};
    try { return read(); } finally { batch=prev; }
  }
  function snapshot(g) {
    if (batch?.g===g) return batch.data ||= measure(g);
    return measure(g);
  }
  function measure(g) {
    const c=g.city,C=g.compiled,m=g.model,acc=m.net?.acc,group=regions(g);
    const cache=measurements.get(g),active=service(g);
    if (cache && cache.group===group && cache.acc===acc && cache.C===C && active.every((on,r)=>on===cache.active[r])) return cache;
    const rows=group.rows.map(r=>r && ({...r,homes:0,work:0,sites:[]}));
    const limit=CM.CFG.walk.maxAccessM;
    const comp=T.stationComponents(C,acc,r=>active[r]);
    const partial=acc && active.includes(false) ? m.serviceCoverage(acc,comp.serviced) : null;
    if (acc?.cellWalk) for (const r of rows) if (r) for (const k of r.cells) {
      if (partial ? partial.covered[k] : acc.cellWalk[k]<=limit) { r.homes+=c.pop[k]; r.work+=c.jobs[k]; }
    }
    C.stations.forEach((s,i)=>{
      if (!comp.serviced[i] || !T.goalPointOpen(c,s)) return;
      const a=rows[c.region[c.cellAt(s.x,s.y)]];
      if(a) a.sites.push(i);
    });
    const data={group,acc,C,rows,byId:new Map(rows.filter(Boolean).map(r=>[r.id,r])),comp,active,covered:partial?.covered,zCov:partial?.zCov||acc?.zCov,...lineSets(C,active)};
    measurements.set(g,data);
    return data;
  }
  function stats(g,ids) {
    // 规划预览会同时请求人口、岗位、骨干网，片区相同时只遍历一遍换乘站。
    if(batch?.g===g) {
      const key=ids.join('|');
      const cache=batch.stats ||= new Map();
      if(!cache.has(key))cache.set(key,collectStats(g,ids));
      return cache.get(key);
    }
    return collectStats(g,ids);
  }
  function collectStats(g,ids) {
    const {rows,comp,C,lines:operating}=snapshot(g), areas=ids.length ? new Set(ids) : null;
    const counts=new Map(), transfers=[];
    let pop=0,jobs=0,homes=0,work=0,largest=0,cells=0;
    for (const r of rows) {
      if (!r || areas && !areas.has(r.id)) continue;
      pop+=r.pop; jobs+=r.jobs; homes+=r.homes; work+=r.work; cells+=r.cells.length;
      for(const i of r.sites) {
        const root=comp.find(i), size=1+(counts.get(root)||0);
        counts.set(root,size); largest=Math.max(largest,size);
        const lines=Array.from(operating[i]);
        for(let a=0;a<lines.length;a++)for(let b=a+1;b<lines.length;b++) {
          const pair={sid:C.stations[i].id,a:lines[a],b:lines[b]};
          const kind=CM.Metro.xferKind(C,i,pair.a,pair.b);
          if (kind.kind==='level' || kind.sep) transfers.push({...pair,minutes:kind.min});
        }
      }
    }
    return {population:pop>0?100*homes/pop:null,jobs:jobs>0?100*work/jobs:null,
      backbone:largest,cells,transfers:transfers.sort((a,b)=>b.minutes-a.minutes)};
  }
  function walk(g,pair) {
    const C=g.compiled, i=C.sIndex.get(pair.sid);
    if(i==null || !C.serviced[i] || !C.stationLines[i].has(pair.a) || !C.stationLines[i].has(pair.b))return null;
    return CM.Metro.xferKind(C,i,pair.a,pair.b).min;
  }
  function facilities(g,ids,s) {
    const m=g.model;
    const occupied=new Set([...s.needs,...s.stories].map(t=>t.fac||t.source?.fac).filter(Boolean));
    const hubs=(m.fn?.list || []).filter(f=> f.T?.hub && !f.ext && f.t!=='event' &&
      !occupied.has(f.id) &&
      (f.close==null || f.close>g.year()+2) &&
      (!ids.length || ids.includes(String(g.city.regionAt(f.x,f.y)?.id))) &&
      !g.city.cellLocked(g.city.cellAt(f.x,f.y)));
    const ranked=hubs.map(f=>({f,stat:T.facShareOf(m,f,'avg')}))
      .filter(a=>a.stat?.vol>0 && a.stat.share<.8)
      .sort((a,b)=>b.stat.vol*(1-b.stat.share)-a.stat.vol*(1-a.stat.share));
    for(const a of ranked){
      const gate=T.goalAccess(g,a.f);
      if(gate)return {...a,gate};
    }
  }
  function reward(g,t) {
    if (g.econ.mode!=='challenge') return 0;
    const base=g.econ.grantQuota(...date(g));
    if(g.econ.cityAccounts && CM.Guangfo && t.points?.length) {
      const weights=CM.Guangfo.grantWeights(g.year());
      const owners=new Set(t.points.map(spot=>CM.Guangfo.taskCity(g,{spot})));
      if (owners.size===1) {
        t.account=owners.values().next().value;
        return Math.round(base*(t.rewardMonths??.65)*weights[t.account]/(weights.gz+weights.fs));
      }
    }
    return Math.round(base*(t.rewardMonths??.65));
  }
  function offer(g,t) {
    return {...t,issuedAt:date(g),reward:t.reward??reward(g,t),account:t.account};
  }
  // 每个方向和范围只有三阶段。完成后按历史最好值确定下一阶段，拆除再建不能降低门槛。
  function choices(g,s,areaIds=[]) {
    const {areas}=regions(g), ids=Array.from(new Set(areaIds.map(String))).sort();
    const chosen=areas.filter(a=>ids.includes(a.id));
    if (chosen.length!==ids.length) return [];
    const scope=chosen.length?chosen.map(a=>a.name).join('、'):'全市', S=stats(g,ids), out=[];
    const add=(metric,name,desc,base,step,unit,limit,extra={})=>{
      if (!Number.isFinite(base)) return;
      const scopeKey=metric+'-'+(extra.hub || (extra.pair && [extra.pair.sid,extra.pair.a,extra.pair.b].join('|')) || ids.join('|') || '*');
      const stage=(s.stages[scopeKey] || 0)+1;
      if(stage>3 || s.plan?.key===scopeKey) return;
      const floor=step<0?Math.min:Math.max, cap=step<0?Math.max:Math.min;
      const target=round(cap(limit,floor(base,s.best[scopeKey]??base)+step));
      if ((target-base)*step<=0 || Math.abs(target-base)<(unit==='座'?1:.1))return;
      const goal=metric==='finance'?'连续 3 个完整月，运营收入覆盖率达到 '+target+'%':
        desc+' · '+(step>0?'达到 ':'降至 ')+target+unit+(step<0?' 以内':'');
      const t={kind:'plan',id:'plan-'+scopeKey+'-'+stage,key:scopeKey,stage,metric,areaIds:ids,
        points:chosen.map(point),title:name,desc:scope+' · 第 '+stage+' 阶段',goal,
        baseline:round(base),unit,target,rewardMonths:[0,.8,1,1.2][stage],...extra};
      if(t.basis) {
        t.fare0=T.fareLevel(g.econ.fare);
        t.goal+=' · 票价降幅超过 5% 的月份暂不计入';
      }
      if(t.baseline!==t.target) out.push(offer(g,t));
    };
    add('population','民生交通','步行 15 分钟能到达运营车站的居民比例',S.population,
      ids.length?4:2,'%',95);
    add('jobs','新城发展','步行 15 分钟可达地铁的岗位比例',S.jobs,ids.length?5:2,'%',95);
    if(S.cells>=16) add('backbone','骨干网络','同一连通线网内的运营车站',S.backbone,
      S.backbone<3?3-S.backbone:Math.min(6,Math.ceil(S.backbone*.12)+1),'座',Math.max(3,Math.floor(S.cells/6)));
    const pair=S.transfers.find(p=>!s.needs.some(t=>t.metric==='walk' && t.station===p.sid));
    if (pair) {
      const st=g.net.stations[pair.sid];
      add('transfer','换乘优化',st.name+'站 '+g.net.lines[pair.a].name+'与'+g.net.lines[pair.b].name+'之间的换乘步行时间',
        pair.minutes,-.5,'分钟',CM.CFG.choice.xferBase,{points:[point(st)],pair});
    }
    if (ready(g)) {
      const hub=facilities(g,ids,s);
      if(hub) add('hub','综合枢纽',hub.f.name+'到发客流的地铁占比',hub.stat.share*100,3,'%',85,
        {points:[point({...hub.gate,name:hub.f.name})],type:'facShare',hub:hub.f.id,basis:'avg',fare0:T.fareLevel(g.econ.fare)});
      if(!ids.length) {
        const d=g.model.daily, wd=g.model.dailyWk;
        if (d?.trips>0) add('green','绿色出行','全市地铁出行分担率',d.metroShare*100,d.metroShare < .05 ? .5 : 1,'%',75,{basis:'avg'});
        if (wd?.commTrips>0 && wd.commute>10 && snapshot(g).active.includes(true))
          add('commute','高效通勤','工作日全市居民平均通勤时间',wd.commute,-Math.min(1,wd.commute*.02),'分钟',8,{basis:'wd'});
      }
    }
    if (!ids.length && g.econ.mode==='challenge') {
      const L=g.econ.ledger.slice(-3);
      if (L.length && L.every(r=>r.ops>0))
        add('finance','稳健经营','运营收入覆盖率',100*L.reduce((v,r)=>v+T.recoveryOf(r),0)/L.length,3,'%',110);
    }
    return out;
  }
  function evaluatePlan(g,t) {
    let v, streak=0;
    if(t.basis && !ready(g))return wait;
    if(t.metric==='green') v=g.model.daily?.metroShare*100;
    else if(t.metric==='commute') {
      v=g.model.dailyWk?.commTrips>0?g.model.dailyWk.commute:null;
      if(!t.trafficRebase && (!(g.model.dailyWk?.mHW>0) || !snapshot(g).active.includes(true)))
        return {...wait,value:v==null?null:round(v),detail:'请先让地铁服务工作日通勤乘客'};
    } else if(t.metric==='transfer') {
      v=walk(g,t.pair);
      const lines=snapshot(g).lines[g.compiled.sIndex.get(t.pair.sid)];
      if(v!=null && (!lines.has(t.pair.a)||!lines.has(t.pair.b)))return {...wait,detail:'请恢复两条线路运营后再核算'};
    }
    else if(t.metric==='hub') {
      const f=g.model.fn.list.find(f=>f.id===t.hub);
      if(!f){
        const hub=CM.Fac.taskTarget(t.hub);
        if(!hub || hub.close!=null && g.year()>=hub.close)return invalid;
      }
      if(!T.goalAccess(g,f))return {...wait,detail:'等待枢纽和周边用地开放'};
      const stat=T.facShareOf(g.model,f,t.basis);
      if(!stat?.vol)return wait;
      v=stat.share*100;
    } else if(t.metric==='finance') {
      const L=g.econ.ledger;
      v=100*T.recoveryOf(L.at(-1));
      let expected=g.ym()-1;
      for(let i=L.length-1;i>=0 && streak<3;i--) {
        const r=L[i], ym=U.ymIndex(r.y,r.m);
        if(ym!==expected-- || ym<(t.startMonth??g.ym()) || r.ops<=0 || round(T.recoveryOf(r)*100)<t.target)break;
        streak++;
      }
    } else {
      const data=stats(g,t.areaIds);
      v=data[t.metric];
    }
    if(!Number.isFinite(v))return invalid;
    v=round(v);
    if(t.trafficRebase)return {value:v};
    const progress=t.metric==='finance'?streak/3:U.clamp((v-t.baseline)/(t.target-t.baseline),0,1);
    const detail=t.baseline+t.unit+' → '+round(v)+t.unit+' · 目标 '+t.target+t.unit+
      (t.metric==='finance'?' · 已连续 '+streak+' / 3 个月':'');
    if(t.fare0!=null && T.fareLevel(g.econ.fare)<t.fare0*.95-1e-9)return {progress:Math.min(.99,progress),detail:detail+' · 降价期间暂不计'};
    if(progress>=1 && t.basis && !g.model.reviewComplete(t.basis))return {...wait,detail:detail+' · 正在复核',review:t.basis};
    return {value:round(v),progress,detail,done:progress>=1};
  }

  function legacyCard(g,t,project) {
    const points=(t.anchors?.length?t.anchors:[t.spot || g.net.stations[t.station]]).filter(validPoint).map(point);
    const timed=project||t.type==='eventShare';
    return {id:project?t.id:'legacy-'+t.id,kind:project?'story':'legacy',title:t.title,desc:timed?t.desc:'原有建设计划 · 可随时移除，不设期限',
      goal:timed?'按项目日程核算，未达到目标不扣款':(t.progress?.text||t.title),
      deadline:timed?t.deadline:undefined,points,source:t,reward:g.econ.mode==='challenge'?(t.reward||0):0,account:t.account};
  }
  function legacyResult(g,card,monthly) {
    const t=card.source, timing=T.timing(t), ym=g.ym();
    if(t.zone!=null && (!Number.isInteger(t.zone)||t.zone<0||t.zone>=g.model.Z))return invalid;
    if(t.station && !g.net.stations[t.station] || t.line && !g.net.lines[t.line])return invalid;
    if(timing==='traffic' && !ready(g))return wait;
    if(t.fac && timing!=='event' && ['gone','closed'].includes(T.facState(CM.Fac.taskTarget?CM.Fac.taskTarget(t.fac):CM.Fac.byId(t.fac),g)))return invalid;
    const ev=g.tasks.evaluate(t,g);
    if(!ev || ev.dead)return invalid;
    const r={done:!!(ev.ok&&!ev.na&&!ev.cheap&&!ev.wait),detail:ev.text,progress:U.clamp(ev.value||0,0,1)};
    if(timing==='event') {
      const end=U.ymIndex(...t.win[1]);
      if(ym>end)return {...r,done:false,expired:true};
      if (monthly && ym>=U.ymIndex(...t.win[0])) {
        if (!ready(g)) return wait;
        if((ev.sample>=t.target || ym===end) && !g.model.reviewComplete('avg'))return {...wait,review:'avg'};
        if (Number.isFinite(ev.sample) && !ev.cheap)t.best=Math.max(t.best||0,ev.sample);
      }
      r.done=monthly && ym===end && t.best>=t.target;
      r.expired=monthly && ym===end && !r.done;
    } else if (timing==='monthly') {
      if(monthly && t.evaluatedYM!==ym){t.streak=r.done?(t.streak||0)+1:0;t.evaluatedYM=ym;}
      r.done=monthly && r.done && t.streak>=(t.sustain||1);
    } else if(r.done && timing==='traffic') {
      const basis=T.basisOf(t)||'avg';
      if(!g.model.reviewComplete(basis))return {...wait,review:basis};
    }
    if(t.plan && t.type==='connect') {
      // 已登记项目只在启用当月确认一次。未登记项目的出资仍由 SimPlan 处理。
      const item=g.plan?.items?.find(it=>it.id===t.plan);
      if(!item)return invalid;
      const end=U.ymIndex(...card.deadline);
      r.done=monthly && ym===end && !!item.hit;
      r.expired=monthly && ym>=end && !r.done;
      if(ym<end)r.detail=ev.text+' · 启用时确认出资';
    }
    return r;
  }
  function evaluate(g,t,monthly=false) {
    if(t.trafficRebase)return wait;
    if(t.source)return legacyResult(g,t,monthly);
    if(t.kind==='plan')return evaluatePlan(g,t);
    if(t.kind==='story')return CM.DevelopmentStories.evaluate(g,t);
    return CM.DevelopmentNeeds.evaluate(g,t);
  }
  function init(g) {
    const tasks=g.tasks;
    if(!enabled(g))return null;
    if(tasks.development?.v===1){
      const s=tasks.development;
      s.storyStartYear??=g.clock.y;
      s.autoRecommend??=true;
      // 旧档缺少起算月时只补一次。月中读档从下个完整月开始，不追认此前的账目。
      if(s.plan?.metric==='finance' && !Number.isSafeInteger(s.plan.startMonth))
        s.plan.startMonth=g.ym()+(g.clock.d>1?1:0);
      return s;
    }
    const s=tasks.development=fresh();
    s.storyStartYear=g.clock.y;
    // 已签合同保留在原有合同账上。旧建议脱离到期队列，避免结算两次。
    for (const t of tasks.active) if (t.kind!=='opt') {
      if (!t.id)t.id='old-'+tasks.seq++;
      const card=legacyCard(g,t,!!t.plan);
      if(!tasks.done.some(d=>d.id===t.id) && !cards(s).some(a=>a.id===card.id)) (t.plan?s.stories:s.needs).push(card);
    }
    tasks.active=tasks.active.filter(t=>t.kind==='opt');
    g.econ.mods=g.econ.mods.filter(m=>!/^(任务|可选挑战)未完成[：:]/.test(m.reason||''));
    return s;
  }
  // 只在读档、地形或开放状态变化时检查已发目标。候补目标按月复查，不进入结算队列。
  const availability = new WeakMap();
  function reconcile(g,s) {
    if(!s.stories.length && !s.needs.length && !s.deferred?.length)return;
    const c=g.city, stamp=[c.lockVer,c.terrainVer,+!!c.unlockAll].join('/');
    const changed=availability.get(s)!==stamp;
    if(!changed && !s.deferred?.length)return;
    const now=g.ym(), pending=[];
    const available=card=>{
      if(card.source) return T.anchorsOpenBy(g,card.source.anchors,now) && T.areaReady(g,card.source,now) &&
        !card.points?.some(p=>!T.goalPointOpen(c,p));
      if(card.kind==='story')return CM.DevelopmentStories.refresh(g,card);
      if(card.fac){
        const gate=T.goalAccess(g,CM.Fac.taskTarget(card.fac));
        if(!gate)return false;
        card.points=[{x:gate.x,y:gate.y,name:card.points?.[0]?.name}];
        return true;
      }
      return !card.points?.some(p=>!T.goalPointOpen(c,p));
    };
    if(changed){
      availability.set(s,stamp);
      const keep=card=>{
        if((card.deadline && now>U.ymIndex(...card.deadline)) || available(card))return true;
        if(card.kind==='story'||card.source)pending.push(card);
        else s.nextNeed=0;
        s.tracked=s.tracked.filter(id=>id!==card.id);
        return false;
      };
      s.stories=s.stories.filter(keep);
      s.needs=s.needs.filter(keep);
    }
    for(const card of s.deferred||[]){
      if(card.deadline && now>U.ymIndex(...card.deadline))continue;
      if(!available(card)){pending.push(card);continue;}
      (card.kind==='story'?s.stories:s.needs).push(card);
    }
    if(pending.length)s.deferred=pending;
    else delete s.deferred;
    hudCache.delete(g);
  }
  function populate(g,s) {
    reconcile(g,s);
    const now=g.ym();
    for(const t of CM.DevelopmentStories?.list(g,s)||[]) {
      if(s.stories.some(x=>x.id===t.id))continue;
      if(t.fac && (s.needs.some(n=>n.source?.fac===t.fac || (!t.deadline && n.fac===t.fac)) || (!t.deadline && s.plan?.hub===t.fac) || g.tasks.done.some(x=>x.fac===t.fac) ||
          s.history.some(x=>x.kind==='legacy' && x.fac===t.fac && x.status==='done'))) continue;
      s.stories.push(offer(g,t));
    }
    // 历史结束后的模拟建设项目和活动也有城市故事，遵循现有启用和闭幕日期。
    for(const it of CM.SimPlan?.pendingTasks(g)||[]) {
      const sp=it.taskSpec;
      const end=U.ymIndex(...sp.deadline);
      if(now>end || (now===end && sp.type==='connect')){CM.SimPlan.taskSkipped(g,it);continue;}
      if(!T.anchorsOpenBy(g,sp.anchors,now) || !T.areaReady(g,sp,now))continue;
      const t={...sp,id:'project-'+it.id,kind:'dyn',status:'active',issuedAt:date(g),fare0:T.fareLevel(g.econ.fare)};
      t.points=t.anchors;
      t.reward=reward(g,t);
      s.stories.push(legacyCard(g,t,true));
      CM.SimPlan.taskIssued(g,it,t.id);
    }
    if(now<s.nextNeed || s.needs.length>=5 || !ready(g))return;
    const needs=CM.DevelopmentNeeds.list(g,s,Math.min(s.nextNeed?1:3,5-s.needs.length));
    for(const t of needs)s.needs.push(offer(g,t));
    s.nextNeed=now+(needs.length?3:1);
    if(needs.length && CM.Voices?.cache?.g===g) CM.Voices.cache=null;
  }
  function detach(s,t) {
    if(t===s.plan){s.plan=null;s.paused=false;}
    else {
      const a=t.kind==='story'?s.stories:s.needs;
      const i=a.indexOf(t); if(i!==-1)a.splice(i,1);
    }
    s.tracked=s.tracked.filter(id=>id!==t.id);
  }
  function settle(g,s,t,r) {
    detach(s,t);
    const ym=g.ym(),status=r.invalid?'withdrawn':r.expired?'expired':'done';
    const record={id:t.id,kind:t.kind,status,title:t.title,desc:t.goal||t.desc,date:date(g),ym,points:t.points,
      result:{detail:r.detail,value:r.value,unit:r.unit||t.unit,progress:r.progress},feedback:r.feedback,
      metric:t.metric,fac:t.fac||t.hub||t.source?.fac,areaKey:t.areaKey,baseline:t.baseline,target:t.target,unit:t.unit,reward:0,best:t.source?.best};
    if(status!=='done'){
      if(t.kind==='story' || t.kind==='legacy')s.history.push(record);
      return null;
    }
    if(s.history.some(x=>x.id===t.id && x.status==='done'))return null;
    if(t.kind==='plan'){
      s.stages[t.key]=t.stage;
      s.best[t.key]=r.value;
    }
    if(g.econ.mode==='challenge'){
      record.reward=t.reward || 0;
      if(record.reward>0) {
        const account=g.econ.cityAccounts ? (t.account || CM.Guangfo.grantWeights(g.year())) : null;
        const special=t.kind==='story' && t.specialFund===true && !t.source && !t.deadline;
        if(special)record.specialFund=true;
        g.econ.income('reward',record.reward,account,special);
        g.econ.log('reward',record.reward,special?'capex':'gen',(special?'建设专项资金':'城市发展补助')+' · '+t.title,g.clock);
      }
      if(t.kind==='need')g.econ.mods.push({kind:'sat',delta:2,until:ym+5,reason:'改善出行 · '+t.title});
    }
    s.history.push(record);
    if(t.kind==='need')CM.DevelopmentNeeds.onComplete(g,t,r);
    return {type:'development',task:record};
  }
  // 只重置口径发生变化的比较基准，保留原要求的改进幅度、追踪状态和规划历史。
  function migrateTraffic(g,s,upgrade=false) {
    const changed=new Set(['road','commute','green','hub','facility','station','line','tourism','border']);
    if(!s.residentStats) {
      // 旧卡片按实际出发地统计通勤；切换到居民口径时只校准受影响的片区任务。
      for(const t of s.needs) if(t.kind==='need' && (t.metric==='commute'||t.metric==='road'))t.trafficRebase=true;
      s.residentStats=1;
    }
    if(upgrade) {
      for(const key in s.best) if(changed.has(key.split('-')[0])) delete s.best[key];
      for(const t of cards(s)) if((t.kind==='need'||t.kind==='plan') && (changed.has(t.metric) || (t.kind==='need' && t.metric==='transfer')) && t.basis)
        t.trafficRebase=true;
    }
    if(!cards(s).some(t=>t.trafficRebase) || !ready(g)) return;
    for(const t of cards(s)) {
      if(!t.trafficRebase) continue;
      const r=t.kind==='plan' ? evaluatePlan(g,{...t,fare0:null,trafficRebase:true})
        : CM.DevelopmentNeeds.evaluate(g,{...t,fare0:null,trafficRebase:true});
      if(!Number.isFinite(r.value)) {
        if(r.invalid) delete t.trafficRebase;
        continue;
      }
      const base=round(r.value),step=round(t.target-t.baseline);
      let delta=step;
      if(t.metric==='road') {
        const traffic=g.model.zoneTraffic(t.zone);
        const room=g.model.zoneOpportunity(t.zone)/Math.max(1,traffic.trips);
        const drop=CM.DevelopmentNeeds.roadDrop(room);
        if(!drop) { detach(s,t); continue; }
        t.metro0=traffic.metro/traffic.trips;
        delta=-Math.min(Math.abs(step),drop);
      }
      const limit=step>0 && t.unit==='%'?100:Infinity;
      const target=round(Math.max(0,Math.min(limit,base+delta)));
      if(base===target) {detach(s,t);continue;}
      t.previousTrafficGoal={baseline:t.baseline,target:t.target,goal:t.goal};
      t.goal=String(t.goal||'').replace(String(t.target)+t.unit,String(target)+t.unit).replace(String(t.target)+' '+t.unit,String(target)+' '+t.unit);
      if(t.metric==='road')t.goal=CM.DevelopmentNeeds.roadGoal(target);
      if(t.metric==='commute' && t.kind==='need')t.goal=CM.DevelopmentNeeds.commuteGoal(target);
      t.baseline=base; t.target=target;
      if(t.kind==='need')t.desc='交通模型已更新，按新口径从 '+base+t.unit+' 开始评估。';
      delete t.trafficRebase;
    }
  }
  function tick(g,monthly) {
    return together(g,()=>evaluateAll(g,monthly));
  }
  function evaluateAll(g,monthly) {
    const s=init(g), out=[];
    if(!s || g.econ.failed)return out;
    migrateTraffic(g,s);
    if(monthly || !s.nextNeed)populate(g,s);
    hudCache.delete(g);
    const reviews=new Map();
    for(const t of cards(s)) {
      if(t===s.plan && s.paused)continue;
      const r=evaluate(g,t,monthly);
      if(r.review)reviews.set(t,r.review);
      if(r.pending)continue;
      if(r.invalid || r.expired || r.done) {
        const o=settle(g,s,t,r);
        if(o)out.push(o);
      }
    }
    for(const basis of new Set(reviews.values())) {
      if(!g.model.reviewComplete(basis)){
        // 旧挑战的提前停止条件只适用于旧指标，不能截断本轮城市发展复核。
        g.model.reviewEnough=null;
        g.model.requestReview(basis);
      }
    }
    // 快进时部分时段已算满复核轮数。此时没有追加求解，须在本月结算前读回最终结果。
    for(const [t,basis] of reviews) {
      if(!g.model.reviewComplete(basis))continue;
      const r=evaluate(g,t,monthly);
      if(!r.pending && (r.invalid || r.expired || r.done)){
        const o=settle(g,s,t,r);
        if(o)out.push(o);
      }
    }
    return out;
  }
  function due(g,ym) {
    if(!enabled(g))return false;
    return !!CM.DevelopmentStories?.due(g,ym) || !!g.tasks.development?.stories.some(t=>t.deadline && U.ymIndex(...t.deadline)===ym);
  }
  function history(g,s) {
    const rows=s.history.slice();
    for (const a of [g.tasks.done,g.tasks.failed,g.tasks.adjusted||[]]) for (const t of a) {
      rows.push({id:t.id,kind:t.kind==='opt'?'opt':'legacy',date:t.closedAt||t.issuedAt||date(g),
        status:t.status==='lapsed'?'expired':t.status||'withdrawn',
        title:t.title,desc:t.why||t.desc,reward:t.status==='done'?t.reward:0,result:{detail:t.progress?.text}});
    }
    for (const m of g.milestones?.list||[]) rows.push({id:'mile-'+m.id,kind:'milestone',date:[m.y,m.m],
      status:'done',title:m.title,desc:m.desc});
    if(CM.Achievements) {
      const unlocked=CM.Achievements.state().unlocked;
      for(const a of CM.Achievements.list()){
        const m=unlocked[a.id];
        if(m?.game===g.id && m.y && m.m) rows.push({id:a.id,kind:'milestone',date:[m.y,m.m],
          status:'done',title:'成就 · '+a.title,desc:a.desc});
      }
    }
    return rows.reverse().sort((a,b)=>U.ymIndex(...b.date)-U.ymIndex(...a.date));
  }
  function detailed(g,s,t) {
    return {...t,tracked:s.tracked.includes(t.id),result:evaluate(g,t)};
  }
  function view(g,areaIds,tab) {
    return together(g,()=>page(g,areaIds,tab));
  }
  function page(g,areaIds,tab) {
    const s=g.tasks.development||fresh();
    const planning=enabled(g) && (!tab || tab==='plan');
    const display=tracking(g,s);
    const item=t=>display.tracked.find(x=>x.id===t.id) || (display.recommended?.id===t.id?display.recommended:detailed(g,s,t));
    return {...display,areas:planning?regions(g).areas:[],plans:planning?choices(g,s,areaIds).map(item):[],
      plan:s.plan&&(!tab||tab==='plan')?item(s.plan):null,paused:s.paused,
      needs:!tab||tab==='need'?s.needs.map(item):[],stories:!tab||tab==='story'?s.stories.map(item):[],
      history:!tab||tab==='history'?history(g,s):[]};
  }
  // 自动推荐不占用追踪名额。优先当前时代，空档推荐市民需求，最后才回顾往期故事。
  function recommend(g,s) {
    const era=CM.Eras?.current(g.year()), from=era?.from ?? -Infinity;
    let latest=null, year=-Infinity;
    for(const t of s.stories) {
      if(t.source || t.deadline)continue;
      const y=t.from ?? CM.DevelopmentStories.yearOf?.(g,t) ?? t.issuedAt?.[0] ?? 0;
      if(y>year){latest=t;year=y;}
    }
    if(latest && year>=from)return latest;
    return s.needs.find(t=>t.kind==='need' && !t.trafficRebase) || latest;
  }
  function tracking(g,s) {
    const autoRecommend=s.autoRecommend!==false && enabled(g);
    const list=s.tracked.length?cards(s):[];
    const tracked=s.tracked.map(id=>list.find(t=>t.id===id)).filter(Boolean).map(t=>detailed(g,s,t));
    const t=autoRecommend && !tracked.length && recommend(g,s);
    return {tracked,autoRecommend,collapsed:s.collapsed,recommended:t?detailed(g,s,t):null};
  }
  const hudCache=new WeakMap();
  function hud(g) {
    const s=g.tasks.development;
    if(!s || !enabled(g))return {tracked:[],collapsed:!!s?.collapsed,recommended:null,autoRecommend:false};
    const hit=hudCache.get(g);
    if(hit && hit.s===s && hit.day===g.model.daily && hit.tracked===s.tracked && hit.ym===g.ym() &&
      hit.net===g.compiled && hit.fleet===g.fleet?.ver && hit.stale===g.model.dailyStale && hit.lag===g.model.lagWe)return hit.value;
    const value=together(g,()=>tracking(g,s));
    hudCache.set(g,{s,tracked:s.tracked,day:g.model.daily,ym:g.ym(),net:g.compiled,fleet:g.fleet?.ver,stale:g.model.dailyStale,lag:g.model.lagWe,value});
    return value;
  }
  function action(g,op,id,ids) {
    const err=message=>({ok:false,message});
    if(!enabled(g))return err('本局已关闭发展目标');
    const s=init(g), t=cards(s).find(x=>x.id===id);
    if(op==='focus')return {ok:CM.DevelopmentNeeds.focus(g,t||s.history.find(x=>x.id===id))};
    if(g.pending || g.jumping || g.settlementError)return err('请在本轮结算结束后再调整规划');
    if(op==='select'){
      const plan=choices(g,s,ids).find(x=>x.id===id);
      if(!plan)return err('当前目标已变化，请重新选择');
      if(s.plan)detach(s,s.plan);
      s.plan=plan;
      plan.startMonth=g.ym()+(g.clock.d>1?1:0);
      if(s.tracked.length<3)s.tracked=s.tracked.concat(plan.id);
    } else if(op==='collapse')s.collapsed=!s.collapsed;
    else if(op==='autoRecommend'){
      s.autoRecommend=s.autoRecommend===false;
      if(s.autoRecommend && !s.tracked.length)s.collapsed=false;
    } else if(!t)return err('此项目已结束');
    else if(op==='track'){
      if(!s.tracked.includes(id)){
        if(s.tracked.length>=3)return err('最多追踪 3 项，请先取消一项');
        s.tracked=s.tracked.concat(id);
      }
      s.collapsed=false;
    } else if(op==='untrack')s.tracked=s.tracked.filter(x=>x!==id);
    else if(op==='dismiss' && ['need','legacy'].includes(t.kind)){
      detach(s,t);s.ignored[id]=g.ym()+36;
      if(CM.Voices?.cache?.g===g)CM.Voices.cache=null;
    } else if(t===s.plan && op==='abandon')detach(s,t);
    else if(t===s.plan && (op==='pause'||op==='resume')){
      s.paused=op==='pause';
      if(!s.paused && t.metric==='finance')t.startMonth=g.ym()+(g.clock.d>1?1:0);
    } else return err('此操作暂不可用');
    hudCache.delete(g);
    if(!['autoRecommend','track','untrack','collapse'].includes(op))g._taskResult=null;
    g.touch();g.emit('tasksUpdated');
    return {ok:true};
  }
  function restore(g,upgrade=false){
    const s=init(g);
    if(!s)return;
    // 旧档可能只保存了部分规划。只在读档时补齐缺项，保留已结算记录、奖励和玩家偏好。
    for(const k of ['needs','stories','history','tracked'])if(!Array.isArray(s[k]))s[k]=[];
    for(const k of ['stages','best','ignored'])if(!s[k]||typeof s[k]!=='object'||Array.isArray(s[k]))s[k]={};
    migrateTraffic(g,s,upgrade);
    availability.delete(s);
    if(Array.isArray(s.deferred)){
      const seen=new Set([...cards(s),...s.history].map(t=>t.id));
      s.deferred=s.deferred.filter(t=>{
        if(!t?.id || seen.has(t.id))return false;
        seen.add(t.id);
        return true;
      });
    }else delete s.deferred;
    if(g.tasks.offers?.length)g.tasks.offers=g.tasks.offers.filter(o=>{
      if(!o.scenario || (T.anchorsOpenBy(g,o.anchors,g.ym()) && T.areaReady(g,o,g.ym())))return true;
      if(g.tasks.issued)delete g.tasks.issued['sc:'+o.scenario];
      return false;
    });
    // 迁移只建立建议，加载流程不入账。失效的追踪项不占用名额。
    together(g,()=>populate(g,s));
    const ids=new Set(cards(s).map(t=>t.id));
    s.tracked=Array.from(new Set(s.tracked.filter(id=>ids.has(id)))).slice(0,3);
  }
  function completed(g,t) {
    g.logEvent({tag:'任务',title:'城市发展 · '+t.title,desc:[t.result.detail,t.feedback,t.reward?(t.specialFund?'建设专项资金 +':'获得补助 ')+U.fmtMoney(t.reward):''].filter(Boolean).join('。')});
    CM.DevelopmentUI?.completed(g,t);
  }
  function count(g) {
    return g.tasks.done.length+(g.tasks.development?.history.filter(t=>t.status==='done').length||0);
  }
  CM.Development={view,hud,action,restore,tick,due,completed,count,snapshot,regions,lineSets,service};
})(window.CM);
