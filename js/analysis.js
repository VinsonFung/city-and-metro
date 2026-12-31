'use strict';
// 分析图层只读交通结算结果。缓存跟随渲染器、线网和草案，不参与存档。
(function (CM) {
  const A = CM.Analysis = {}, G = CM.CFG, U = CM.U, LU = CM.LU;
  const clamp = x => Math.max(0, Math.min(1, x)), pct = x => Math.round(100 * (x || 0)) + '%';
  const num = n => Math.round(n || 0).toLocaleString('zh-CN'), money = n => num(n) + ' 万元/月';
  const idMatch = (o, id) => !o.lineId || o.lineId === 'all' || String(o.lineId) === String(id);

  // 文案在读取时翻译；地图、线路和玩家命名继续走本地化引擎。
  const en={
    '未开发':'Undeveloped','住宅':'Housing','商业':'Commercial','工业':'Industry','混合':'Mixed use','公园':'Park','公共设施':'Public services',
    '水域':'Water','山地':'Hills','机场':'Airport','地标':'Landmark','公园山地':'Parks & hills','公共与地标':'Public sites & landmarks',
    '可设站':'Suitable','高密度':'Dense development','受限':'Restricted','未开放':'Locked',
    '步行':'Walking','骑行':'Cycling','公交':'Bus','汽车':'Car','铁路与渡轮':'Rail & ferry','地铁':'Metro',
    '低于 −25%':'Below −25%','−25% 至 −5%':'−25% to −5%','收支相近':'Break-even','5% 至 25%':'5% to 25%','高于 25%':'Above 25%',
    '较低':'Low','偏低':'Moderate-low','中等':'Medium','较高':'Moderate-high','高':'High',
    '< 1 万':'< 10k','1–3 万':'10–30k','3–6 万':'30–60k','6–10 万':'60–100k','≥ 10 万':'≥ 100k',
    '≤ 5 分':'≤ 5 min','5–10 分':'5–10 min','10–15 分':'10–15 min',
    '按当前用地着色，点选查看人口、岗位及规划。':'Tap to see population, jobs and planned land use.',
    '按网格中心初筛站址。点选按实际落点检查，建设时另验线形与间距。':'Grid cells show approximate conditions. Tap to check a site. Track geometry and spacing are checked during construction.',
    '分钟。点选起点，按步行接驳、候车、乘车和换乘时间估算。':'Minutes including walking, waiting, riding and transfers. Tap an origin.',
    '按出发小区统计所选方式占比。':'Share of trips from each zone using this mode.',
    '按出发小区显示使用最多的方式，点选查看各项占比。':'Most used mode by origin zone. Tap for all shares.',
    '区间双向取较高满载率，点选查看各方向人次及运力。':'Shows the busier direction. Tap for both passenger volumes and capacities.',
    '颜色为换乘量与通道容量之比，圆圈大小表示换乘量。点选查看主要去向。':'Color shows capacity use, size shows transfer volume. Tap for major connections.',
    '月净收益相对月成本，沿用财务的票款和成本分摊估算。':'Net earnings as a share of monthly costs, using the Finance estimates.',
    '按可开发空间、道路与车站服务估算发展潜力。':'Estimated potential based on available land, roads and station access.',
    '工作日早高峰区间满载率。':'Weekday morning peak section load.',
    '工作日早高峰通行时间与畅通时间之比。':'Weekday morning peak travel time relative to free flow.',
    '车站日均进出站和换乘人次。':'Average daily entries, exits and transfers.',
    '按实际步行路径比较现状与草案的可服务范围。':'Compare existing and planned catchments using walking paths.',
    '通道负荷':'Capacity use','换乘量':'Transfers','运力':'Capacity','停运':'No service',
    '共线交路合计':'Combined services','全站负荷，换乘时间含通道排队，不含候车。':'Station-wide load. Transfer times include queues and exclude the wait for a train.',
    '票款':'Fares','商业收入':'Retail','成本':'Costs','净收益':'Net earnings','根据当前客流与运营班次估算。':'Estimated from ridership and scheduled service.',
    '可达时间':'Travel time','该时刻地铁停运。':'No metro service at this time.','暂无可运营线路。':'No lines in service.',
    '点选地图设置起点。':'Tap the map to choose an origin.','该起点步行范围内暂无可乘车站。':'No stations in service within walking distance.',
    '选中地块':'Selected cell','居民':'Residents','岗位':'Jobs','设施':'Facilities','接驳和出站步行各最多 15 分钟，重复覆盖只统计一次。':'Up to 15 minutes on foot at each end. Overlapping catchments count once.',
    '选中区域':'Selected area','用地':'Land use','其他':'Other','规划用途':'Planned use','尚未开放建设。':'Closed to construction.',
    '最终造价与冲突以建设草案为准。':'Review final costs and conflicts in the construction draft.',
    '暂未统计到该片区出行。':'No trips recorded in this area.','根据分时出行需求与方式占比估算。':'Estimated from demand and mode shares by period.',
    '未统计到相应流向。':'No matching trips.','暂无运营线路。':'No lines in service.','暂无符合条件的运营数据。':'No matching service data.',
    '最高满载率':'Peak load','满载区间':'At capacity','换乘站':'Interchanges','最高负荷':'Highest load',
    '经营估算':'Operating estimates','等待客流更新。':'Waiting for ridership data.','线路合计':'All lines','估算月净收益':'Est. net earnings','收支为正':'Profitable lines',
    '主要出行方式':'Main mode','地铁占比':'Metro share','等待出行数据。':'Waiting for travel data.',
    '三年发展估算':'Three-year outlook','发展潜力':'Growth potential','暂无新增可运营车站。':'No new stations in service.',
    '步行覆盖变化':'Walking access','现状 → 建成后':'Now → Planned','地铁人次/日':'Metro trips/day','预测尚未完全收敛，结果仅供参考。':'Estimates are still settling.',
    '工作日早高峰':'Weekday AM peak','工作日日间平峰':'Weekday off-peak','工作日晚高峰':'Weekday PM peak','工作日夜间':'Weekday night',
    '周末早高峰':'Weekend AM peak','周末日间平峰':'Weekend off-peak','周末晚高峰':'Weekend PM peak','周末夜间':'Weekend night'
  };
  function translate(value) {
    if (typeof value!=='string' || !value) return value;
    if (en[value]) return en[value];
    if (value.includes(' · ')) return value.split(' · ').map(translate).join(' · ');
    if (value.endsWith('为主')) return 'Main mode — '+translate(value.slice(0,-2));
    const text=value.replace(/^往/,'To ').replace(/^出发约 /,'About ').replace(/ 分钟内$/,' min')
      .replace(/ 万元\/月$/,' × 10k/mo').replace(/ 人次\/时$/,' trips/h').replace(/ 人\/时$/,' pax/h')
      .replace(/ 班\/时$/,' trains/h').replace(/ 分$/,' min').replace(/ [人个处段座条]$/,'');
    return CM.I18n?.text?.(text) || text;
  }
  function localized(data) {
    if (!data || CM.I18n?.get()!=='en') return data;
    if (data.labels) return {...data,labels:data.labels.map(translate),note:translate(data.note)};
    return {...data,title:translate(data.title),rows:data.rows.map(pair=>pair.map(translate)),note:translate(data.note)};
  }

  const card = (title, rows, note = '') => localized({title,rows,note});
  const modes = ['walk','bike','bus','car','rail','metro'], modeNames = ['步行','骑行','公交','汽车','铁路与渡轮','地铁'];
  const bands = ['< 40%','40–70%','70–90%','90–100%','≥ 100%'];
  const band = v => v < .4 ? 0 : v < .7 ? 1 : v < .9 ? 2 : v < 1 ? 3 : 4;
  const uses = ['未开发','住宅','商业','工业','混合','公园','公共设施','水域','山地','机场','地标'];
  const landType = [0,1,2,3,4,5,6,-1,5,7,6];
  const colors = ['#15937d','#7cbf50','#e5b02c','#ef7131','#b52558'];
  const seq = ['#accfec','#68b2cf','#3288b4','#385eae','#482978'];
  const cache = new WeakMap(), prediction = new WeakMap();
  function memo(R, kind, key, build) {
    const g = R.game, m = g.model, net = m.net;
    let s = cache.get(R);
    if (!s || s.city !== g.city || s.model !== m || s.net !== net || s.draft !== g.draft) {
      s = {city:g.city, model:m, net, draft:g.draft, entries:new Map()};
      cache.set(R, s);
    }
    const old = s.entries.get(kind);
    if (old?.key === key) return old.value;
    const value = build();
    s.entries.set(kind, {key, value});
    return value;
  }
  function revision(R) {
    const g = R.game, m = g.model;
    return [g.city.version, g.city.lockVer, g.city.unlockAll, g.netVersion, g.opsVersion,
      g.fleet?.ver, g.clock.y, g.clock.m, m.cycles, m.version, m.dailyStale, m.settled].join('/');
  }
  function when(R) {
    const o = R.layerOpt, g = R.game, m = g.model;
    const dt = ['wd','we'].includes(o.dt) ? o.dt : m.dayType || 'wd';
    const minute = Number.isFinite(o.minute) ? o.minute : g.clock.minute;
    const fixed = ['am','day','pm','night'].indexOf(o.period), w = m.weights(minute);
    const p = fixed < 0 ? w.p0 : fixed, open = fixed >= 0 || !!w.svc;
    const P = m.resultsFor(dt)?.per?.[p];
    return {dt,p,P,open,minute, key:[dt,p,+open].join('/'), label:(dt === 'we' ? '周末' : '工作日') + G.periods[p].name};
  }
  A.when = when;
  A.opacity = function(R, id = R.layer) {
    const o = R.layerOpt, value = id === R.layer ? o.opacity : o.auxOpacity?.[id];
    const base = Number.isFinite(value) ? clamp(value) : id === R.layer ? 1 : .7;
    return base * (R.layerOpacity ?? 1);
  };
  A.legend = function(R) {
    const o = R.layerOpt, l = R.layer, cb = o.colorblind || CM.Accessibility?.enabled();
    const cats = CM.Accessibility?.palette() || colors;
    const scale = cb ? ['#1477b8','#73bbd9','#efcb46','#bb6b9a','#702f91'] : colors;
    function legend(c, labels, note, categorical = false) {
      return localized({colors:categorical && cb ? cats.slice(0,labels.length) : c.slice(0,labels.length), labels, note});
    }
    if (l === 'land') return legend(['#bfaf89','#62ad76','#e99142','#9576bb','#df687f','#168974','#418bc4','#777f95'],
      ['未开发','住宅','商业','工业','混合','公园山地','公共与地标','机场'],'按当前用地着色，点选查看人口、岗位及规划。',true);
    if (l === 'build') return legend(['#289c8d','#db9b26','#c74267','#77849e','#5295ca'],
      ['可设站','高密度','受限','未开放','水域'],'按网格中心初筛站址。点选按实际落点检查，建设时另验线形与间距。',true);
    if (l === 'reach') return legend(seq,['≤ 15','15–30','30–45','45–60','60–90'].slice(0, [15,30,45,60,90].filter(x => x <= (o.reachMin || 90)).length),
      '分钟。点选起点，按步行接驳、候车、乘车和换乘时间估算。');
    if (l === 'mode') return o.modeKind && modes.includes(o.modeKind)
      ? legend(seq,['< 20%','20–40%','40–60%','60–80%','≥ 80%'],'按出发小区统计所选方式占比。')
      : legend(['#429d79','#80ba42','#864cac','#d58031','#4789b2','#134bb1'],modeNames,'按出发小区显示使用最多的方式，点选查看各项占比。',true);
    if (l === 'section' || l === 'transfer') return legend(scale,bands,l === 'section'
      ? '区间双向取较高满载率，点选查看各方向人次及运力。'
      : '颜色为换乘量与通道容量之比，圆圈大小表示换乘量。点选查看主要去向。');
    if (l === 'profit') return legend(cb ? ['#762b82','#c181ac','#9197a0','#6ba7d1','#176bb3'] : ['#b62b5b','#ed7953','#9096a2','#49b798','#117451'],
      ['低于 −25%','−25% 至 −5%','收支相近','5% 至 25%','高于 25%'],'月净收益相对月成本，沿用财务的票款和成本分摊估算。');
    if (l === 'forecast') {
      const metric = o.forecastMetric || 'cover';
      if (metric === 'growth') return legend(seq,['较低','偏低','中等','较高','高'],'按可开发空间、道路与车站服务估算发展潜力。');
      if (metric === 'load') return legend(scale,bands,'工作日早高峰区间满载率。');
      if (metric === 'cong') return legend(scale,['< 1.1','1.1–1.3','1.3–1.6','1.6–2','≥ 2'],'工作日早高峰通行时间与畅通时间之比。');
      if (metric === 'flow') return legend(seq,['< 1 万','1–3 万','3–6 万','6–10 万','≥ 10 万'],'车站日均进出站和换乘人次。');
      return legend(seq.slice(0,3).reverse(),['≤ 5 分','5–10 分','10–15 分'],'按实际步行路径比较现状与草案的可服务范围。');
    }
    return null;
  };

  // 运营频率以最近一次结算为基准；车库售空、手动停运等立即生效，不能影响模拟用的原数组。
  function realtime(R,t) {
    if (!t.open || R.layerOpt.period && R.layerOpt.period!=='now') return null;
    const m=R.game.model, minute=Math.floor(t.minute/5)*5;
    const source=Object.assign(Object.create(m),{profile:m.profiles[t.dt],pMean:m.pMeans[t.dt],live:m.resultsFor(t.dt)});
    return {source,w:source.weights(minute),minute};
  }
  function service(R, t) {
    const model = R.game.model, net = model.net;
    if (!net || !t.P?.freq || t.P.freq.length !== net.R) return null;
    return memo(R, 'svc' + t.dt + t.p, revision(R) + t.key, () => {
      const plan = model.fleetOf?.(net), freq = new Float64Array(net.R), freqDir = new Float64Array(2 * net.R);
      if (t.open) net.C.routes.forEach((rt, r) => {
        const fp = plan?.[r];
        for (let d = 0; d < 2; ++d) {
          const u = rt.loop ? d : 0;
          if (fp && (!fp.avail[u] || (fp.manual && !fp.manual[u]?.[t.p]))) continue;
          freqDir[2*r+d] = CM.Model.dirFreq(t.P, net, r, d) || 0;
        }
        freq[r] = (freqDir[2*r] + freqDir[2*r+1]) * .5;
      });
      return {...t.P, freq, freqDir};
    });
  }
  function dayOpen(R) {
    const m = R.game.model, n = m.net;
    return memo(R, 'day', revision(R), () => {
      const open = new Uint8Array(n.N);
      for (const dt of ['wd','we']) for (let p = 0; p < 4; ++p) {
        const P = service(R,{dt,p,open:true,key:[dt,p,1].join('/'),P:m.resultsFor(dt)?.per?.[p]});
        if (!P) continue;
        n.C.routes.forEach((rt,r) => {
          if (P.freq[r] > 0) for (const s of rt.stIdx) open[s] = 1;
        });
      }
      return open;
    });
  }
  function walkMap(city, acc, open) {
    const cellWalk = new Float32Array(city.N).fill(Infinity), cellStation = new Int32Array(city.N).fill(-1);
    for (let i = 0; i < open.length; ++i) {
      if (!open[i]) continue;
      const arr = acc.urbanWalk?.[i] || [];
      for (let j = 0; j < arr.length; j += 2) {
        const c = arr[j], w = arr[j+1];
        if (w <= G.walk.maxAccessM && w < cellWalk[c]) { cellWalk[c] = w; cellStation[c] = i; }
      }
    }
    let a = 0, b = 0;
    for (let c = 0; c < city.N; c++) {
      a += city.pop[c];
      if (cellStation[c] >= 0) b += city.pop[c];
    }
    return {...acc, cellWalk, cellStation, coverage:a > 0 ? b/a : 0, open,
      trees:acc.trees?.map((v,i) => open[i] ? v : null),
      feeders:acc.feeders?.map(v => v?.filter(e => open[e.s]))};
  }
  A.access = function(R) {
    const n = R.game.model.net;
    if (!n?.acc) return null;
    return memo(R,'access',revision(R),() => walkMap(R.game.city,n.acc,dayOpen(R)));
  };
  function times(R,t) {
    const net = R.game.model.net, P = service(R,t);
    if (!net || !P) return null;
    return memo(R,'times',revision(R)+t.key,() => {
      const cost = new Float64Array(net.nE), minutes = new Float64Array(net.nE), open = new Uint8Array(net.N);
      CM.Model.fillMetroCosts(net,{...P,crowd:P.crowd || new Float32Array(net.nE).fill(1)},
        {waitW:1,walkW:1,xpen:0,opn:0,tpen:0},cost,minutes,open);
      for (let e = 0; e < net.nE; e++) if (cost[e] >= 1e20 || !Number.isFinite(cost[e])) minutes[e] = Infinity;
      return {minutes,open};
    });
  }
  function nearest(R,x,y,stations,valid = () => true,exact = false) {
    if (!Number.isFinite(x+y)) return -1;
    const px=R.P(x,y,0);
    let d=Infinity, best=-1;
    stations.forEach((s,i) => {
      if (!s || !valid(i)) return;
      const at=stationPt(R,s), dist=Math.hypot(px.x-at.x,px.y-at.y);
      if (dist<d && (dist<=22 || (!exact && Math.hypot(s.x-x,s.y-y)<=.65))) { d=dist; best=i; }
    });
    return best;
  }
  function reach(R) {
    const g = R.game, n = g.model.net, city = g.city, o = R.layerOpt, origin = o.origin, t = when(R);
    const limit = o.reachMin || 90;
    const start = origin && city.cellAt(origin.x,origin.y);
    if (!n?.N || !origin || start < 0) return null;
    const tr = times(R,t);
    if (!tr) return null;
    // 只有点中站点时才从站厅出发。普通地块用与交通模型相同的步行树接驳所有可达站。
    const k = nearest(R,origin.x,origin.y,n.C.stations,i => !!tr.open[i],true);
    return memo(R,'reach',[revision(R),t.key,limit,k,start].join('/'),() => {
      const best = new Float32Array(city.N).fill(Infinity), dist = new Float64Array(n.nNodes).fill(Infinity);
      const h = new U.Heap(), walk = n.acc.urbanWalk, exit = new Int32Array(n.nNodes).fill(-1);
      function offer(v,d) { if (d < dist[v] && d <= limit) { dist[v] = d; h.push(d,v); } }
      for (let i = 0; i < n.N; i++) {
        exit[n.exits?.[i] ?? i] = i;
        if (!tr.open[i]) continue;
        if (k >= 0) { if (i === k) offer(i,0); continue; }
        const a = walk?.[i] || [];
        for (let j = 0; j < a.length; j += 2) if (a[j] === start && a[j+1] <= G.walk.maxAccessM) offer(i,a[j+1]/G.walk.mPerMin);
      }
      const connected = !!h.n;
      if (k>=0) offer(n.exits?.[k] ?? k,0);
      while (h.n) {
        const u = h.pop(), d = h.lastKey;
        if (d > dist[u]) continue;
        const i = exit[u];
        if (i >= 0 && tr.open[i]) {
          const a = walk?.[i] || [];
          for (let j=0; j<a.length; j+=2) {
            const c = a[j], w = a[j+1], v = d+w/G.walk.mPerMin;
            if (w <= G.walk.maxAccessM && v <= limit && v < best[c]) best[c] = v;
          }
        }
        for (let j=n.outStart[u]; j<n.outStart[u+1]; ++j) {
          const e=n.outEdge[j]; offer(n.eTo[e],d+tr.minutes[e]);
        }
      }
      let jobs = 0, pop = 0, count = 0;
      for(let c=0;c<city.N;c++) if (best[c] <= limit) { jobs+=city.jobs[c]; pop+=city.pop[c]; }
      for(const f of g.model.fn?.list || []) if (best[city.cellAt(f.x,f.y)] <= limit) count++;
      return {best,pop,jobs,count,limit,connected,k};
    });
  }

  // 区间按物理线段汇总，快车、小交路共享断面按总客流除以总运力；反向引用交换两端。
  function sections(m,net,P,o,live=null) {
    const out = new Map();
    if (!net || !P?.freq || P.load?.length !== net.nE) return out;
    net.C.routes.forEach((rt,r) => {
      if (!idMatch(o,rt.lineId)) return;
      const cap = m.capOf(r,net,0), rev = rt.loop ? m.capOf(r,net,1) : cap, edges = net.rideEdge[r];
      for (let k=0; k<rt.legSegs.length; k++) for (const ref of rt.legSegs[k]) {
        const cs=net.C.segs.get(ref.id);
        if (!cs) continue;
        let a=out.get(ref.id);
        for (let d=0; d<2; d++) {
          const q=2*k+d, f=CM.Model.dirFreq(P,net,r,q);
          if (!(f>0)) continue;
          if (!a) {
            a={id:ref.id,lid:rt.lineId,cs,flow:[0,0],capacity:[0,0],freq:[0,0]};
            out.set(ref.id,a);
          }
          const side=ref.rev ? 1-d : d;
          a.flow[side]+=(live?live.source.edgeLoadAt(edges[q],live.w):P.load[edges[q]]) || 0;
          a.capacity[side]+=f*(d ? rev : cap); a.freq[side]+=f;
        }
      }
    });
    for (const s of out.values()) {
      s.lf=s.flow.map((v,d) => s.capacity[d]>0 ? v/s.capacity[d] : 0);
      s.peak=Math.max(...s.lf); s.dir=s.lf[0]>=s.lf[1] ? 0 : 1;
    }
    return out;
  }
  function loads(R) {
    const m = R.game.model, t = when(R), o = R.layerOpt;
    const live=realtime(R,t);
    return memo(R,'section',[revision(R),t.key,o.lineId,live?.minute].join('/'),() => sections(m,m.net,service(R,t),o,live));
  }
  function transfers(R) {
    const m=R.game.model, n=m.net, t=when(R), o=R.layerOpt;
    const live=realtime(R,t);
    return memo(R,'transfer',[revision(R),t.key,o.lineId,live?.minute].join('/'),() => {
      const out=new Map(), P=service(R,t), tr=times(R,t);
      if (!P || !tr || P.load?.length !== n.nE) return out;
      for (let e=0; e<n.nE; ++e) {
        const ty=n.eType[e];
        if (!(ty===4 && n.eLeg[e]<0) && ty!==6) continue;
        const a=m.routeOfPlat(n,n.eFrom[e]), b=n.eRoute[e], k=n.eSt[e];
        if (!P.freq[a] || !P.freq[b]) continue;
        const A=n.C.routes[a].lineId, B=n.C.routes[b].lineId;
        if (A===B || (!idMatch(o,A) && !idMatch(o,B))) continue;
        const link=ty===6 ? n.C.links?.[n.eAux[e]] : null;
        const from=link ? (link.a===k ? link.b : link.a) : k;
        for (const i of from===k ? [k] : [from,k]) {
          if (!out.has(i)) {
            const flow=(live ? live.source.stFlowAt(i,live.w,'stXfer') : P.stXfer?.[i]) || 0, cap=n.C.capX?.[i] || 0;
            out.set(i,{i,s:n.C.stations[i],flow,cap,ratio:cap ? flow/cap : 0,pairs:new Map()});
          }
          const row=out.get(i), key=[A,B,from,k].join('/');
          let pair=row.pairs.get(key);
          if (!pair) row.pairs.set(key,pair={A,B,from,to:k,flow:0,time:0});
          const x=(live?live.source.edgeLoadAt(e,live.w):P.load[e]) || 0;
          pair.flow+=x; pair.time+=x*tr.minutes[e];
        }
      }
      for (const s of out.values()) s.pairs=[...s.pairs.values()].sort((a,b)=>b.flow-a.flow);
      return out;
    });
  }
  function finances(R) {
    const g = R.game, n = g.model.net;
    if (!n?.R || !CM.ui?.todInfo || g.model.dailyStale) return null;
    const value=CM.Finance?.compute(g);
    return value?.ready ? value : null;
  }
  const margin = x => x.net / Math.max(1,x.cost ?? (x.ops+x.todCost));
  const finBand = r => r<-.25 ? 0 : r<-.05 ? 1 : r<=.05 ? 2 : r<=.25 ? 3 : 4;
  function modeValues(P,z,open=true) {
    const v = Array.from({length:5},(_,k) => P?.zMode?.[5*z+k] || 0);
    v.push(open ? P?.zMetro?.[z] || 0 : 0);
    const total=v.reduce((x,y)=>x+y,0), top=v.indexOf(Math.max(...v));
    return {v,total,top};
  }
  function buildCells(R) {
    const city=R.game.city, type=R.layerOpt.segType || 'underground';
    return memo(R,'build',[city.version,city.lockVer,city.unlockAll,city.roadVersion,R.game.clock.y,type].join('/'),() => {
      const out=new Int8Array(city.N);
      for (let c=0; c<city.N; c++) {
        if (city.lu[c]===LU.WATER && !city.landFrac[c]) { out[c]=4; continue; }
        if (city.cellLocked(c) && !city.regions[city.region[c]]?.scenic) { out[c]=3; continue; }
        const check=CM.Metro.checkSite(city,c%city.W+.5,Math.floor(c/city.W)+.5,type);
        out[c]=check.ok ? (city.jobs[c]+city.pop[c] >= 1500 ? 1 : 0) : 2;
      }
      return out;
    });
  }

  // 只保留预测已求得的两套着色数据，不保留模拟器、整份路网或临时分配工作区。
  A.capture = function(result,model,baseNet,draftNet,base,draft,sf0,sf1) {
    function snapshot(n,p,sf) {
      if (!n || !p) return null;
      return {C:n.C,flow:sf,load:sections(model,n,p.wd[0],{}),arcTime:p.wd[0].arcTime};
    }
    prediction.set(result,[snapshot(baseNet,base,sf0),snapshot(draftNet,draft,sf1)]);
  };
  function predResult(g) {
    const d=g.draft, p=d?.pred;
    return p?.state==='done' && (p.ver==null || p.ver===d.ver) ? p.result : null;
  }
  function forecast(R) {
    const g=R.game, d=g.draft, m=g.model, city=g.city;
    if (!d) return null;
    const metric=R.layerOpt.forecastMetric || 'cover', growth=metric==='growth';
    if (metric!=='cover' && !growth) return prediction.get(predResult(g)) || null;
    return memo(R,'forecast',[revision(R),metric,d.ver,d.pred?.state].join('/'),() => {
      const C=g.draftCompiled();
      if (!C) return null;
      const plan=m.fleetOf?.({C});
      const open=new Uint8Array(C.stations.length);
      C.routes.forEach((r,i)=>{
        const fp=plan?.[i];
        if (fp && !fp.avail.some((v,k) => v>0 && (!k || r.loop) && (!fp.manual || fp.manual[k]?.some(x => x>0)))) return;
        for (const s of r.stIdx) open[s]=1;
      });
      const road=growth && city.roadAccess();
      const sides=[A.access(R),walkMap(city,m.computeAccess(C),open)];
      return sides.map(acc => {
        const levels=new Float32Array(city.N).fill(-1), totals=[0,0];
        for (let c=0;c<city.N;c++) {
          const d=acc?.cellWalk[c];
          if (!(d<=G.walk.maxAccessM)) continue;
          if (growth) {
            const rg=city.regions[city.region[c]];
            if (!road[c] || city.cellLocked(c) || city.protectedId?.[c] || rg?.scenic || rg?.hub ||
                ![LU.RURAL,LU.RES,LU.IND,LU.COM,LU.MIX,LU.INST].includes(city.lu[c])) continue;
            const free=clamp(1-(city.pop[c]+city.jobs[c])/3600), land=clamp(city.landFrac[c]*(1-city.taken[c]));
            const score=free*land*(rg?.heritage?.2:1)*(1-.65*d/G.walk.maxAccessM);
            if (score<.03) continue;
            levels[c]=score;
          } else levels[c]=clamp((d/G.walk.mPerMin-2.5)/10);
          totals[0]+=city.pop[c]; totals[1]+=city.jobs[c];
        }
        return {levels,totals};
      });
    });
  }
  // 旧图层的早高峰对比仍用原工作日基准；时段面板中的交通数据与选点读取相同日型。
  A.congestionWeights = function(R) {
    const m=R.game.model, t=when(R), o=R.layerOpt;
    const source=t.dt===m.dayType?m:Object.assign(Object.create(m),{profile:m.profiles[t.dt],pMean:m.pMeans[t.dt]});
    const w=source.weights(t.minute);
    return {...w,dt:t.dt,fixed:o.period && o.period!=='now' ? t.P : null,key:t.key+'/'+Math.floor(t.minute/5)};
  };
  A.arcRatio = function(m,a,w) {
    if (w.fixed) return w.fixed.arcTime[a]/m.road.arcT0[a];
    if (!w.dt || w.dt===m.dayType) return m.arcRatioAt(a,w);
    const per=m.resultsFor(w.dt).per;
    const x=(per[w.p0].arcVol[a]*w.w0*w.s0+per[w.p1].arcVol[a]*w.w1*w.s1)/m.cap(a);
    return Math.min(8,1+G.road.bprA*x**4);
  };
  function focusedFlow(R) {
    const g=R.game,m=g.model,city=g.city,t=when(R),o=R.layerOpt;
    const key=o.flowPurpose && o.flowPurpose!=='all' ? o.flowPurpose : o.flow==='commute' ? 'hw' : 'all';
    const uid=R.layer==='flow' ? o.origin : null;
    if (!uid && key==='all') return null;
    const fa=R.flowAreas(), area=uid ? fa.area[city.cellAt(uid.x,uid.y)] ?? -1 : -1;
    return memo(R,'flow',[revision(R),t.key,key,area,!!uid,o.flow].join('/'),() => {
      const od=m.od, fn=m.fn, n=fa.names.length, list=[];
      if (!od || !fn || (uid && area<0)) return {list,area};
      const tab=new Float64Array(n*n), byArea=new Int32Array(fn.nx.length).fill(-1);
      for (let z=0;z<byArea.length;z++) byArea[z]=fa.area[city.cellAt(fn.nx[z],fn.ny[z])] ?? -1;
      const modeShare=o.flow==='metro' || o.flow==='car';
      const trips=new Float64Array(n*n), metro=new Float64Array(n*n);
      {
        const rows=t.P?.destRows;
        for (let i=0;rows && i<m.B;i++) for (let k=rows.start[i];k<rows.start[i+1];k++) {
          const a=fa.blk[i], b=fa.blk[rows.dest[k]];
          if (a<0 || b<0 || a===b || (uid && area!==a && area!==b)) continue;
          trips[a*n+b]+=t.P.desTot[k];
          metro[a*n+b]+=t.P.desMetro[k];
        }
      }
      const mult=t.dt==='we' && m.weekendMult(m.year);
      const weights=[];
      G.trips.keys.forEach((purpose,q)=>{
        if (key!=='all' && purpose!==key) return;
        const split=G.trips.split[t.dt][purpose], u=(mult ? mult[q] : 1)/m.pHours[t.p];
        weights.push({q,go:u*split.o[t.p],back:u*split.r[t.p]});
      });
      if (key!=='all') for (let z=0;z<m.Z;z++) {
        const a=byArea[z]; if (a<0) continue;
        for (let i=od.start[z];i<od.start[z+1];i++) {
          const b=byArea[od.dest[i]];
          if (!(b>=0) || a===b || (uid && area!==a && area!==b)) continue;
          for (const w of weights) {
            const v=od.t[w.q][i];
            tab[a*n+b]+=v*w.go; tab[b*n+a]+=v*w.back;
          }
        }
      }
      for (let a=0;a<n;a++) for (let b=0;b<n;b++) {
        const total=key==='all' ? trips[a*n+b] : tab[a*n+b]; if (!(total>0)) continue;
        const frac=t.open ? clamp(metro[a*n+b]/Math.max(.01,trips[a*n+b])) : 0;
        const flow=total*(modeShare ? (o.flow==='metro' ? frac : 1-frac) : 1);
        if (flow>=.5) list.push({a,b,flow,share:frac});
      }
      list.sort((a,b)=>b.flow-a.flow);
      return {list:list.slice(0,uid?10:20),area};
    });
  }

  function tone(R,l) {
    if (R.layer===l) return A.legend(R).colors;
    return A.legend({layer:l,layerOpt:R.layerOpt}).colors;
  }
  // 小区汇总值在小区中心之间平滑插值；只影响着色，点选仍读取原小区统计值。
  function modePaint(city,data,mode,palette) {
    const size=G.ZONE,nx=city.W/size,ny=city.H/size, tmp=[], mix=new Float64Array(6);
    const add=(z,w)=>{
      const row=data[z];if (!row || row.total<1 || !w)return 0;
      for(let i=0;i<6;i++)mix[i]+=row.v[i]*w/row.total;
      return w;
    };
    return (c,d)=>{
      const x=Math.max(0,Math.min(nx-1,(c%city.W+.5)/size-.5));
      const y=Math.max(0,Math.min(ny-1,(Math.floor(c/city.W)+.5)/size-.5));
      const x0=Math.floor(x), y0=Math.floor(y), tx=x-x0, ty=y-y0, z=y0*nx+x0;
      mix.fill(0);
      const sum=add(z,(1-tx)*(1-ty))+add(z+1,tx*(1-ty))+add(z+nx,(1-tx)*ty)+add(z+nx+1,tx*ty);
      if (sum<.05) return;
      let first=0;
      for(let i=1;i<6;i++) if(mix[i]>mix[first])first=i;
      const share=clamp(mix[mode<0?first:mode]/sum);
      const col=mode<0?palette[first]:ramp(palette,(share-.1)/.8,tmp);
      d[c*4]=col[0];d[c*4+1]=col[1];d[c*4+2]=col[2];
      d[c*4+3]=255*(.28+.36*share)*Math.min(1,sum*2)*(.3+.7*clamp((city.pop[c]+city.jobs[c])/240));
    };
  }
  A.buildHeat = function(R) {
    const g=R.game, city=g.city, l=R.layer, o=R.layerOpt;
    if (!['land','mode','reach','build'].includes(l)) return false;
    const t=when(R), colors=tone(R,l), mode=modes.indexOf(o.modeKind);
    const trip=l==='reach' && reach(R);
    const key=['analysis',l,l==='land'||l==='build' ? city.version : revision(R),city.lockVer,city.unlockAll,
      city.roadVersion,g.clock.y,colors.join(''),mode,o.segType,l==='mode'||l==='reach'?t.key:'',trip?.k,o.reachMin,o.origin?.x,o.origin?.y].join('/');
    const cv=memo(R,'heat',key,() => {
      const cv=document.createElement('canvas'); cv.width=city.W; cv.height=city.H;
      const ctx=cv.getContext('2d'), img=ctx.createImageData(city.W,city.H), d=img.data;
      const rgb=colors.map(x=>U.hex2rgb(x)), build=l==='build' && buildCells(R);
      const paint=l==='mode' && modePaint(city,Array.from({length:g.model.Z},(_,z)=>modeValues(t.P,z,t.open)),mode,rgb), tmp=[];
      for (let c=0; c<city.N; c++) {
        let v=-1, col=null, alpha=.52;
        if (l==='build') { v=build[c]; if(v===4)continue; alpha=v===0?.24:.53; }
        else if (city.lu[c]===LU.WATER) continue;
        else if (l==='land') v=landType[city.lu[c]];
        else if (l==='mode') {
          if (city.jobs[c]+city.pop[c]>0) paint(c,d); continue;
        } else if (trip) {
          const time=trip.best[c];
          if (time<=trip.limit) { col=ramp(rgb,(time-7.5)/Math.max(15,trip.limit-15),tmp); alpha=.63-.15*clamp(time/trip.limit); }
        }
        const a=col || rgb[v]; if (!a) continue;
        d[c*4]=a[0]; d[c*4+1]=a[1]; d[c*4+2]=a[2]; d[c*4+3]=255*alpha;
      }
      ctx.putImageData(img,0,0); return cv;
    });
    if (R.heat!==cv) R.heatRevision=(R.heatRevision||0)+1;
    R.heat=cv; R.heatKey=key;
    return true;
  };
  // 统计网格保持原尺寸，只为当前显示组合生成一张抗锯齿贴图。水域在插值后按底图的真实岸线扣除。
  // 贴图与岸线按地图缓存，普通缩放和旋转不需要重算，3D 与 2D 读取同一个 canvas。
  const surfaces=new WeakMap();
  A.release=function(R) { cache.delete(R); surfaces.delete(R); };
  const heatIds=new Set(['pop','jobs','cover','region','fac','gap','dev','flow','mshare','bgt','land','build','mode','reach']);
  function bitmap(w,h) {
    const cv=document.createElement('canvas');cv.width=w;cv.height=h;return cv;
  }
  function waterMask(R,w,h) {
    const city=R.game.city, cv=bitmap(w,h), ctx=cv.getContext('2d');
    ctx.scale(w/city.W,h/city.H);
    ctx.fillStyle=ctx.strokeStyle='#000';ctx.lineCap=ctx.lineJoin='round';
    if(city.nativePhase!=null && CM.NativeMap?.Layers?.water) {
      CM.NativeMap.Layers.water(R,ctx);return cv;
    }
    // 与地面保持相同的环方向和补绘顺序，保留河心岛和历史岸线。
    for(const features of [CM.Geo.view('water'),city.reclaimWater?.() || []]) {
      if (!features.length) continue;
      const p=new Path2D();
      for(const f of features) CM.Geo.tracePoly(p,f);
      ctx.fill(p,'nonzero');
    }
    for(const line of CM.Geo.waterLines || []) {
      ctx.lineWidth=Math.max(line.w,.85*city.W/w);
      ctx.stroke(R.featurePath(line,false));
    }
    return cv;
  }
  function ramp(palette,t,out) {
    const v=clamp(t)*(palette.length-1), k=Math.floor(v), b=Math.min(k+1,palette.length-1);
    for(let i=0;i<3;i++) out[i]=palette[k][i]+(palette[b][i]-palette[k][i])*(v-k);
    return out;
  }
  function swatches(R,key,data,palette,style) {
    const city=R.game.city;
    return memo(R,'texture/'+key,[revision(R),R.game.draft?.ver,R.game.draft?.pred?.state,R.layerOpt.segType,style,palette.join('')].join('/'),()=>{
      const cv=bitmap(city.W,city.H), ctx=cv.getContext('2d'), img=ctx.createImageData(city.W,city.H), d=img.data;
      const rgb=palette.map(x=>U.hex2rgb(x)), tmp=[];
      for(let c=0;c<data.length;c++) {
        const v=data[c];
        if (!(v>=0) || !Number.isFinite(v) || !city.landFrac[c]) continue;
        let col, a=1;
        if (style==='build') {
          if(v!==2 && v!==3) continue;
          col=rgb[v];
        } else if (style==='cover') {
          if (v>G.walk.maxAccessM) continue;
          col=rgb[0]; a=1-.45*clamp(v/G.walk.maxAccessM);
        } else col=ramp(rgb,v,tmp);
        d[4*c]=col[0];d[4*c+1]=col[1];d[4*c+2]=col[2];d[4*c+3]=255*a;
      }
      ctx.putImageData(img,0,0);return cv;
    });
  }
  // 将屏幕垂直分界投影回地平面。透视相机中 x/w = 分界，仍是地面上的直线。
  function cutPlane(R,fraction) {
    const m=R.p3, x=fraction*R.w;
    if (!m) return [R.z*R.M[0],R.z*R.M[1],R.ox-x];
    const q=x/R.hw3-1;
    return [m[0]-q*m[3],m[8]-q*m[11],m[12]-q*m[15]];
  }
  function half(ctx,plane,w,h) {
    const [a,b,c]=plane, pts=[[0,0],[w,0],[w,h],[0,h]];
    ctx.beginPath();
    for(let i=0;i<4;i++) {
      const p=pts[i], q=pts[(i+1)%4];
      const d=a*p[0]+b*p[1]+c, e=a*q[0]+b*q[1]+c;
      if (d<=0) ctx.lineTo(p[0],p[1]);
      if ((d<=0)!==(e<=0)) {
        const f=d/(d-e);
        ctx.lineTo(p[0]+f*(q[0]-p[0]),p[1]+f*(q[1]-p[1]));
      }
    }
    ctx.closePath();ctx.clip();
  }
  A.drawHeat=function(R,ctx,three) {
    const l=R.layer, o=R.layerOpt, city=R.game.city;
    if(l==='none')return;
    const aux=(o.aux||[]).filter(k=>k!==l && (k==='cover'||k==='build') && A.opacity(R,k)>0);
    const compare=l==='forecast' && ['cover','growth'].includes(o.forecastMetric || 'cover');
    const primary=heatIds.has(l);
    if(!primary && !aux.length && !compare)return;
    const W=city.W,H=city.H;
    const maxSide=R.w<=700 || navigator.deviceMemory<=4 ? 1280 : 2048;
    const k=Math.max(1,Math.min(24,Math.floor(maxSide/Math.max(W,H))));
    const maskKey=[city.terrainVer,city.geoVer,city.nativePhase,city.nativePhase==null?'':R.game.clock.y,k].join('/');
    let state=surfaces.get(R);
    if(!state || state.city!==city || state.maskKey!==maskKey) {
      state={city,maskKey,cv:bitmap(k*W,k*H),mask:waterMask(R,k*W,k*H),ver:0};
      surfaces.set(R,state);
    }
    const stack=[],alpha=A.opacity(R), stackAlpha=aux.length?1:alpha;
    if(primary) {
      R.buildHeat();
      stack.push([R.heat,aux.length?alpha:1]);
    }
    const split=compare && o.forecastView==='split';
    const plane=split?cutPlane(R,clamp(o.split??.5)):null;
    if(compare) {
      const sides=forecast(R),colors=tone(R,l);
      if(sides)for(const i of split?[0,1]:[o.forecastView==='before'?0:1]){
        const data=sides[i]?.levels;
        if(data)stack.push([swatches(R,'pred'+i,data,colors,'forecast-'+(o.forecastMetric||'cover')),.61*(aux.length?alpha:1),
          plane && (i===0?plane:plane.map(x=>-x))]);
      }
    }
    for(const id of aux) {
      const data=id==='build'?buildCells(R):A.access(R)?.cellWalk;
      if(data)stack.push([swatches(R,id,data,id==='build'?tone(R,id):['#159481'],id),.46*A.opacity(R,id)]);
    }
    if(!stack.length)return;
    const key=[l,primary?R.heatRevision:0,primary?R.heatKey:'',plane?.join(','),...stack.map(v=>v[1])].join(':');
    const cv=state.cv;
    if(state.key!==key || state.inputs?.length!==stack.length || stack.some((s,i)=>s[0]!==state.inputs[i])) {
      const x=cv.getContext('2d');
      x.clearRect(0,0,cv.width,cv.height);x.save();x.scale(k,k);
      x.imageSmoothingEnabled=true;x.imageSmoothingQuality='high';
      // 小半径低通去掉 250 米栅格拐角，兼容不支持 canvas.filter 的 WebView。
      if ('filter' in x && k>1) x.filter='blur('+Math.max(.6,Math.min(4,k*.28))+'px)';
      for(const [src,amount,clip] of stack) {
        x.save();
        if(clip)half(x,clip,W,H);
        x.globalAlpha=amount;x.drawImage(src,0,0,W,H);
        x.restore();
      }
      x.restore();
      x.save();x.globalCompositeOperation='destination-out';x.drawImage(state.mask,0,0);x.restore();
      state.inputs=stack.map(v=>v[0]);state.key=key;state.ver++;
    }
    if(three) R.v3.overlay('heat',cv,0,0,W,H,stackAlpha,state.ver,0);
    else {
      const M=R.M,dpr=R.dpr,z=R.z;
      ctx.save();ctx.setTransform(dpr*M[0]*z,dpr*M[2]*z,dpr*M[1]*z,dpr*M[3]*z,dpr*R.ox,dpr*R.oy);
      ctx.imageSmoothingEnabled=true;
      ctx.globalAlpha=stackAlpha;ctx.drawImage(cv,0,0,W,H);ctx.restore();
    }
  };

  function dot(ctx,p,r,col,halo) {
    if (!p || !Number.isFinite(p.x+p.y+r)) return;
    ctx.fillStyle=col; ctx.beginPath(); ctx.arc(p.x,p.y,r,0,2*Math.PI); ctx.fill();
    if (halo) { ctx.lineWidth=1.6; ctx.strokeStyle=halo; ctx.stroke(); }
  }
  function stationPt(R,s) {
    const i=R.drawnC?.sIndex.get(s.id);
    return R.stPx?.[i] || R.P(s.x,s.y,0);
  }
  function linePts(R,cs) {
    const same=R.segPx?.C?.segs.get(cs.seg.id);
    if(same && (same.seg===cs.seg || !R.game.draft)) return R.segPx.get(cs.seg.id);
    if(R.segScreen) return R.segScreen(cs,R.cam.under);
    const out=[], tmp={};
    for (const p of cs.g.pts) { R.P(p[0],p[1],0,tmp); out.push(tmp.x,tmp.y); }
    return out;
  }
  function pointAlong(arr,t) {
    let len=0;
    for(let i=2;i<arr.length;i+=2) len+=Math.hypot(arr[i]-arr[i-2],arr[i+1]-arr[i-1]);
    let d=len*t;
    for(let i=2;i<arr.length;i+=2) {
      const x=arr[i-2], y=arr[i-1], a=arr[i]-x,b=arr[i+1]-y, dl=Math.hypot(a,b);
      if(dl && d<=dl) return {x:x+a*d/dl,y:y+b*d/dl};
      d-=dl;
    }
  }
  function drawSections(R,ctx,data,palette,animate) {
    const pulse=performance.now()/2700%1, width=R.lineWidthPx();
    ctx.lineJoin=ctx.lineCap='round';
    for(const v of data.values()) {
      const a=linePts(R,v.cs);
      if(!a || a.length<4) continue;
      ctx.strokeStyle=palette[band(v.peak)]; ctx.lineWidth=width+2+3*clamp(v.peak);
      R.strokeArr(ctx,a);
      if (animate && v.flow[v.dir]>0 && R.z>=6) {
        dot(ctx,pointAlong(a,v.dir ? 1-pulse : pulse),Math.min(3,width*.46+.6),'#fff',ctx.strokeStyle);
      }
    }
  }
  function drawTransfers(R,ctx) {
    const data=transfers(R), n=R.game.model.net, o=R.layerOpt, origin=R.layer==='transfer' && o.origin;
    if (!n) return;
    const k=origin ? nearest(R,origin.x,origin.y,n.C.stations,i=>data.has(i)) : -1;
    const scale=tone(R,'transfer'), halo=R.th.halo;
    let max=1;
    for(const a of data.values()) max=Math.max(max,a.flow);
    for(const a of data.values()) {
      const p=stationPt(R,a.s), r=4+Math.min(12,Math.max(4,R.z*.4))*Math.sqrt(a.flow/max);
      dot(ctx,p,r,scale[band(a.ratio)],halo);
      if (a.i===k) {
        ctx.strokeStyle=R.th.night?'#fff':'#163862'; ctx.lineWidth=2.4;
        ctx.beginPath(); ctx.arc(p.x,p.y,r+4,0,Math.PI*2); ctx.stroke();
        for (const pair of a.pairs.slice(0,4)) if(pair.from!==pair.to && pair.flow>0)
          arrow(ctx,stationPt(R,n.C.stations[pair.from]),stationPt(R,n.C.stations[pair.to]),scale[band(a.ratio)],3,true);
      }
    }
  }
  function drawProfit(R,ctx) {
    const fin=finances(R); if (!fin) return;
    const palette=tone(R,'profit'), map=new Map(fin.lines.map(v=>[v.lid,v]));
    ctx.lineCap=ctx.lineJoin='round'; ctx.lineWidth=R.lineWidthPx()+3;
    for(const cs of fin.C.segs.values()) {
      const x=map.get(cs.seg.line); if (!x || !idMatch(R.layerOpt,x.lid)) continue;
      ctx.strokeStyle=palette[finBand(margin(x))];
      R.strokeArr(ctx,linePts(R,cs));
    }
    for(const s of fin.stations) if (s.lines.some(id=>idMatch(R.layerOpt,id))) {
      const point=stationPt(R,fin.C.net.stations[s.id]);
      dot(ctx,point,Math.min(8,Math.max(3,R.z*.24)),palette[finBand(margin(s))],R.th.halo);
    }
  }
  function arrow(ctx,p,q,col,width,animate) {
    const x=q.x-p.x,y=q.y-p.y,d=Math.hypot(x,y);
    if (!(d>9)) return;
    const h=Math.min(14,d*.09), a={x:(q.x+p.x)/2-y/d*h,y:(q.y+p.y)/2+x/d*h};
    ctx.strokeStyle=ctx.fillStyle=col; ctx.lineCap='round'; ctx.lineWidth=width;
    ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.quadraticCurveTo(a.x,a.y,q.x,q.y); ctx.stroke();
    const b=Math.atan2(q.y-a.y,q.x-a.x);
    ctx.beginPath();ctx.moveTo(q.x,q.y);
    for (const k of [-.53,.53]) ctx.lineTo(q.x-Math.cos(b+k)*(7+width),q.y-Math.sin(b+k)*(7+width));
    ctx.fill();
    if (animate) {
      const t=performance.now()/2050%1, u=1-t;
      dot(ctx,{x:u*u*p.x+2*u*t*a.x+t*t*q.x,y:u*u*p.y+2*u*t*a.y+t*t*q.y},width*.65+.9,'#fff',col);
    }
  }
  function drawFlow(R,ctx) {
    const fa=R.flowAreas(), item=focusedFlow(R), aux=R.layer!=='flow';
    if (!item && !aux) { R.drawDesire(ctx); return; }
    const list=item ? item.list : R.flowList().top.slice(0,12);
    for(const v of list) {
      const a=R.P(fa.x[v.a],fa.y[v.a],0), b=R.P(fa.x[v.b],fa.y[v.b],0);
      const w=Math.sqrt((v.flow||v.f)/(list[0].flow||list[0].f));
      const mode=R.layerOpt.flow, width=1.5+4*w;
      const col=mode==='car'?'#de702e':mode==='all'?'#80869a':'#275caf';
      arrow(ctx,a,b,col,width,true);
      if (mode==='all' && v.share>.02) arrow(ctx,a,b,'#2166cc',Math.max(1,width*v.share),false);
      if (v.both) arrow(ctx,b,a,col,width,true);
    }
    if (item?.area>=0) dot(ctx,R.P(fa.x[item.area],fa.y[item.area],0),6,'#1269b8',R.th.halo);
  }
  function drawForecast(R,ctx,pins) {
    const o=R.layerOpt, metric=o.forecastMetric || 'cover';
    if (pins!==['flow','load'].includes(metric)) return;
    const sides=forecast(R); if (!sides) return;
    const colors=tone(R,'forecast'), split=o.forecastView==='split', cut=R.w*clamp(o.split ?? .5);
    for(const i of split ? [0,1] : [o.forecastView==='before'?0:1]) {
      const side=sides[i]; if (!side) continue;
      ctx.save();
      if(split) { ctx.beginPath();ctx.rect(i?cut:0,0,i?R.w-cut:cut,R.h);ctx.clip(); }
      if (side.levels) { ctx.restore(); continue; }
      if (metric==='load') drawSections(R,ctx,side.load,colors,false);
      if (metric==='flow') side.C.stations.forEach((s,k)=>{
        if (!side.C.serviced[k]) return;
        const v=side.flow[k], b=v<1e4?0:v<3e4?1:v<6e4?2:v<1e5?3:4;
        dot(ctx,R.P(s.x,s.y,0),4+b*2,colors[b],R.th.halo);
      });
      if (metric==='cong') {
        const road=R.game.model.road, paths=colors.map(()=>new Path2D()), tmp={};
        for(const l of road.links) {
          if(l.cls<3 || !l.pts?.length) continue;
          const a=l.id*2,v=Math.max(side.arcTime[a]/road.arcT0[a]||0,side.arcTime[a+1]/road.arcT0[a+1]||0);
          const path=paths[v<1.1?0:v<1.3?1:v<1.6?2:v<2?3:4];
          for(let j=0;j<l.pts.length;j++) {
            R.P(l.pts[j][0],l.pts[j][1],0,tmp);
            if (j) path.lineTo(tmp.x,tmp.y); else path.moveTo(tmp.x,tmp.y);
          }
        }
        ctx.lineWidth=Math.min(6,2+R.z/9);ctx.lineCap=ctx.lineJoin='round';
        paths.forEach((p,j)=>{ctx.strokeStyle=colors[j];ctx.stroke(p);});
      }
      ctx.restore();
    }
    if (split) {
      ctx.fillStyle=R.th.halo; ctx.fillRect(cut-2,0,4,R.h);
      ctx.fillStyle='#327ac9'; ctx.fillRect(cut-.8,0,1.6,R.h);
    }
  }
  function drawExtra(R,ctx,l) {
    if (l==='station') {
      const n=R.game.model.net, data=n && R.stationFlowData();
      if (data) n.C.stations.forEach((s,i)=>{
        const f=data.val[i]; if (!(f>0)) return;
        dot(ctx,stationPt(R,s),3+8*Math.sqrt(f/Math.max(1,data.vmax)),'#287ec2',R.th.halo);
      });
    } else if (l==='fac') {
      const view=Object.create(R);view.layer='fac';
      const data=memo(R,'facAux',revision(R)+'/'+R.layerOpt.facDt+'/'+R.layerOpt.facType+'/'+R.layerOpt.facP,()=>view.facMarkers());
      if (!data) return;
      const placed=[];
      for(const a of data.list.slice().sort((a,b)=>b.v-a.v)) {
        const p=R.projectFacility(a.f);
        if (p.x<0 || p.x>R.w || p.y<0 || p.y>R.h || placed.some(v=>Math.abs(v.x-p.x)<15 && Math.abs(v.y-p.y)<15)) continue;
        placed.push(p); dot(ctx,p,4.2,a.share>.5?'#179274':'#cc7135',R.th.halo);
        if (placed.length>=100) break;
      }
    }
  }
  // 先画辅助层再画主层。站点和区间使用地铁绘制生成的同一套 2D/3D 屏幕坐标。
  A.draw = function(R,ctx,ui,pins) {
    const layer=R.layer, o=R.layerOpt, aux=Array.isArray(o.aux) ? o.aux : [];
    if (layer==='none' && !aux.length) return;
    function run(l) {
      if (l!=='forecast' && pins!==['section','station','transfer','profit','fac','gap','tod','reach'].includes(l)) return;
      const alpha=A.opacity(R,l); if (alpha<=0) return;
      ctx.save();ctx.globalAlpha*=alpha;
      try {
        if (l==='cong') R.drawCongestion(ctx);
        else if (l==='flow') drawFlow(R,ctx);
        else if (l==='bgt') CM.BgNet?.draw(ctx,R,o.bgK||'rail');
        else if (l==='section') drawSections(R,ctx,loads(R),tone(R,l),true);
        else if (l==='transfer') drawTransfers(R,ctx);
        else if (l!==layer) drawExtra(R,ctx,l);
        else if (l==='profit') drawProfit(R,ctx);
        else if (l==='cover') R.drawCoverExtras(ctx,ui);
        else if (l==='forecast') drawForecast(R,ctx,pins);
        else if (l==='station') R.drawStationFlows(ctx);
        else if (l==='tod') R.drawTodLayer(ctx);
        else if (l==='gap' || l==='fac') { if(l==='gap') R.drawGapOverload(ctx); R.drawFacilities(ctx); }
        else if (l==='reach' && o.origin) {
          const k=reach(R)?.k, s=k>=0 ? R.game.model.net.C.stations[k] : o.origin;
          dot(ctx,R.P(s.x,s.y,0),6,'#253e90',R.th.halo);
        }
      } finally {ctx.restore();}
    }
    for(const l of aux) if(l!==layer) run(l);
    run(layer);
  };

  // 选点和图例共享同一份聚合结果，不在每次点按 / 重绘时重跑交通模型。
  function nearSegment(R,x,y,items) {
    const p=R.P(x,y,0); let best=null, d=20;
    for (const v of items) {
      const a=linePts(R,v.cs);
      for(let j=2;j<a.length;j+=2) {
        const dist=U.distToSeg(p.x,p.y,a[j-2],a[j-1],a[j],a[j+1]);
        if(dist<d) { d=dist; best=v; }
      }
    }
    return best;
  }
  const nameOf=(g,id)=>g.net.lines[id]?.name || String(id);
  const stName=(g,id)=>g.net.stations[id]?.name || String(id);
  function loadCard(g,s,t) {
    const seg=s.cs.seg, labels=[stName(g,seg.b),stName(g,seg.a)], rows=[];
    for(const d of [s.dir,1-s.dir]) {
      if (!s.capacity[d]) { rows.push(['往'+labels[d],'停运']); continue; }
      rows.push(['往'+labels[d],pct(s.lf[d])+' · '+num(s.flow[d])+' 人次/时']);
      rows.push(['运力',num(s.capacity[d])+' 人/时 · '+s.freq[d].toFixed(1)+' 班/时']);
    }
    return card(nameOf(g,s.lid)+' · '+labels[1]+'—'+labels[0],rows,t.label+' · 共线交路合计');
  }
  function transferCard(g,s,t) {
    const rows=[['换乘量',num(s.flow)+' 人次/时'],['通道负荷',pct(s.ratio)]];
    for (const v of s.pairs.slice(0,3)) if(v.flow>0) {
      rows.push([nameOf(g,v.A)+' → '+nameOf(g,v.B),num(v.flow)+' 人次/时 · '+(v.time/v.flow).toFixed(1)+' 分']);
    }
    return card(s.s.name,rows,t.label+' · 全站负荷，换乘时间含通道排队，不含候车。');
  }
  function financeCard(x) {
    return card(x.name || x.L?.name,[['票款',money(x.fare)],['商业收入',money(x.com)],
      ['成本',money(x.cost ?? (x.ops+x.todCost))],['净收益',money(x.net)]],'根据当前客流与运营班次估算。');
  }
  function reachCard(R) {
    const t=when(R), g=R.game, a=reach(R);
    if (!a?.connected) return card('可达时间',[],!t.open?'该时刻地铁停运。':!g.model.net?.R?'暂无可运营线路。':
      !R.layerOpt.origin?'点选地图设置起点。':'该起点步行范围内暂无可乘车站。');
    const origin=a.k>=0 ? g.model.net.C.stations[a.k].name : '选中地块';
    return card(origin+' · '+a.limit+' 分钟内',[['居民',num(a.pop)+' 人'],['岗位',num(a.jobs)+' 个'],['设施',num(a.count)+' 处']],
      t.label+' · 接驳和出站步行各最多 15 分钟，重复覆盖只统计一次。');
  }
  A.inspect=function(R,x,y) {
    const g=R.game, o=R.layerOpt, city=g.city, n=g.model.net, t=when(R), l=R.layer;
    const c=city.cellAt(x,y);
    if (!(c>=0)) return null;
    const area=city.regions[city.region[c]]?.name || '选中区域';
    if (l==='land' || l==='build') {
      const rows=[['用地',uses[city.lu[c]] || '其他'],['居民',num(city.pop[c])+' 人'],['岗位',num(city.jobs[c])+' 个']];
      if(l==='land') {
        if(city.lu[c]===LU.RURAL && city.plan?.[c]) rows.push(['规划用途',uses[city.plan[c]] || '其他']);
        return card(area,rows,city.cellLocked(c)?'尚未开放建设。':'');
      }
      const v=CM.Metro.checkSite(city,x,y,o.segType||'underground');
      return card(area+' · '+(v.ok?'可设站':'受限'),rows,v.ok?'最终造价与冲突以建设草案为准。':v.msg);
    }
    if (l==='mode') {
      const d=modeValues(t.P,city.zoneOf(c),t.open);
      if (!d.total) return card(area,[],'暂未统计到该片区出行。');
      const rows=modeNames.map((s,k)=>[s,pct(d.v[k]/d.total)]);
      return card(area+' · '+modeNames[d.top]+'为主',rows,t.label+' · 出发约 '+num(d.total)+' 人次/时');
    }
    if (l==='reach') return reachCard(R);
    if (l==='section') {
      const v=nearSegment(R,x,y,loads(R).values());
      return v?loadCard(g,v,t):null;
    }
    if (l==='transfer' && n) {
      const a=transfers(R), k=nearest(R,x,y,n.C.stations,i=>a.has(i));
      return k>=0?transferCard(g,a.get(k),t):null;
    }
    if (l==='profit') {
      const f=finances(R); if (!f) return null;
      const stations=f.stations.filter(s=>s.lines.some(id=>idMatch(o,id)));
      const k=nearest(R,x,y,stations.map(s=>g.net.stations[s.id]),()=>true,true);
      if (k>=0) return financeCard(stations[k]);
      const seg=nearSegment(R,x,y,Array.from(f.C.segs.values()).filter(cs=>idMatch(o,cs.seg.line)).map(cs=>({cs})));
      const line=seg && f.lines.find(s=>s.lid===seg.cs.seg.line);
      return line?financeCard(line):null;
    }
    if (l==='flow') {
      const fa=R.flowAreas(), item=focusedFlow(R);
      if (!item || item.area<0) return null;
      return card(fa.names[item.area],item.list.slice(0,4).map(v=>[fa.names[v.a]+' → '+fa.names[v.b],num(v.flow)+' 人次/时']),
        t.label+' · '+(item.list.length?'根据分时出行需求与方式占比估算。':'未统计到相应流向。'));
    }
    return null;
  };
  A.summary=function(R) {
    const g=R.game, o=R.layerOpt, l=R.layer, t=when(R), n=g.model.net;
    const empty=()=>card(t.label,[],!t.open?'该时刻地铁停运。':!n?.R?'暂无运营线路。':'暂无符合条件的运营数据。');
    if (l==='reach') return reachCard(R);
    if (l==='section') {
      let count=0, high=null;
      for(const s of loads(R).values()) { if(!high || s.peak>high.peak) high=s; if(s.peak>=1) count++; }
      if (!high) return empty();
      const s=high.cs.seg;
      return card(t.label,[['最高满载率',pct(high.peak)],['满载区间',num(count)+' 段']],
        nameOf(g,high.lid)+' · '+stName(g,s.a)+'—'+stName(g,s.b));
    }
    if (l==='transfer') {
      let high=null;
      for(const s of transfers(R).values()) if(!high || s.ratio>high.ratio) high=s;
      return high?card(t.label,[['换乘站',transfers(R).size+' 座'],['最高负荷',high.s.name+' · '+pct(high.ratio)]]):empty();
    }
    if (l==='profit') {
      const f=finances(R);
      if (!f) return card('经营估算',[],!n?.R?'暂无运营线路。':'等待客流更新。');
      const lines=f.lines.filter(v=>idMatch(o,v.lid));
      if (lines.length===1) return financeCard(lines[0]);
      return card('线路合计',[['估算月净收益',money(lines.reduce((a,v)=>a+v.net,0))],
        ['收支为正',lines.filter(v=>v.net>0).length+' / '+lines.length+' 条']]);
    }
    if (l==='mode') {
      const all=modeValues({zMode:t.P?.mode,zMetro:[t.P?.zMetro?.reduce((a,b)=>a+b,0)]},0,t.open);
      return all.total?card(t.label,[['主要出行方式',modeNames[all.top]+' · '+pct(all.v[all.top]/all.total)],['地铁占比',pct(all.v[5]/all.total)]]):card(t.label,[],'等待出行数据。');
    }
    if (l==='forecast' && g.draft) {
      if (o.forecastMetric==='growth') {
        const v=CM.Urban?.forecast(g);
        return v ? card('三年发展估算',[['居民',v.pop.map(num).join('–')+' 人'],['岗位',v.jobs.map(num).join('–')+' 个']],v.limit)
          : card('发展潜力',[],'暂无新增可运营车站。');
      }
      if (!o.forecastMetric || o.forecastMetric==='cover') {
        const v=forecast(R);
        return v ? card('步行覆盖变化',[['居民',num(v[0].totals[0])+' → '+num(v[1].totals[0])],['岗位',num(v[0].totals[1])+' → '+num(v[1].totals[1])]]) : null;
      }
      const p=predResult(g);
      return p ? card('现状 → 建成后',[['地铁人次/日',num(p.base.metro)+' → '+num(p.draft.metro)]],p.stable===false?'预测尚未完全收敛，结果仅供参考。':'') : null;
    }
    return null;
  };
})(window.CM);
