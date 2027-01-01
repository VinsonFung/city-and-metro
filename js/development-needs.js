'use strict';
// 市民需求只读取正式线网和已发布的交通快照。每个目标记录提出时的基准，地图流向只作诊断参考。
(function (CM) {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const round = x => Math.round(x * 10) / 10;
  const people = n => CM.U.fmtPeople(n);
  const nameOf = (g, z, site) => g.zoneName(z, site).replace(/^片区（(.+)）$/, '$1片区');
  const point = (p, name) => ({ x: p.x, y: p.y, name: name || p.name });
  const active = g => !!(g && !g.noTasks && !g.tutorial && !CM.DATA.tutorial);
  // 换个景点或换乘站的部位，玩家实际要做的事仍然相似。
  const family = metric => metric === 'tourism' || metric === 'border' ? 'facility'
    : metric === 'transfer' || metric === 'walk' ? 'station' : metric;
  const hash = s => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  function open(g, p) { return CM.Tasks.goalPointOpen(g.city, p); }
  // 有连片开放规则时沿用地图脚本选点。其余地图只推荐有可建陆地、可以步行进站的交通小区。
  function site(g, z) {
    const { city, model: m } = g;
    if (city.buildArea) return CM.Tasks.zoneSite(g, z);
    let best = null, dist = Infinity, land = 0, allowed = 0;
    for (const c of m.zoneCells[z]) {
      if (city.landFrac[c] < .5) continue;
      land++;
      const rg = city.regions[city.region[c]];
      if (rg.scenic || !CM.Tasks.goalRegionOpen(city, city.region[c]) || city.cellLocked(c)) continue;
      const x = c % city.W + .5, y = Math.floor(c / city.W) + .5;
      if (city.waterAt(x, y) > 60000) continue;
      allowed++;
      const d = (x - m.zCx[z]) ** 2 + (y - m.zCy[z]) ** 2;
      if (d >= dist || !CM.Metro.checkSite(city, x, y, 'underground').ok) continue;
      if (city.walk?.access && !city.walk.access(x, y).length) continue;
      dist = d; best = { x, y };
    }
    return allowed * 2 >= land ? best : null;
  }
  // 从出行与通勤图层同一份工作日早高峰分布取主方向。按需求来源只读取一行，
  // 不逐月重复扫描整个起讫矩阵。箭头代表片区间的主要出行方向，不是指定线位。
  function direction(g, z, p) {
    const m = g.model, am = m.resultsFor('wd').per[0], a = m.zoneBlock?.[z];
    if (a == null || !am.desTot || !am.destRows) return null;
    let dst = -1, best = 0;
    const rows = am.destRows;
    for (let k = rows.start[a]; k < rows.start[a+1]; k++) {
      const b = rows.dest[k], v = am.desTot[k];
      if (b !== a && v > best) { best = v; dst = b; }
    }
    if (dst < 0) return null;
    let end = null, weight = 0;
    // 与模拟器的 zoneBlock 一致，每个出行区块由最多四个相邻小区组成。
    const start = 2 * ((dst % m.BW) + Math.floor(dst / m.BW) * m.ZW);
    for (let k = 0; k < 4; k++) {
      const i = start + (k & 1) + (k >> 1) * m.ZW;
      if (m.zoneBlock[i] !== dst || m.zJobs[i] <= weight) continue;
      const q = site(g, i);
      if (q && open(g, q) && Math.hypot(q.x - p.x, q.y - p.y) > 2) {
        end = point(q, nameOf(g, i, q)); weight = m.zJobs[i];
      }
    }
    return end;
  }

  // 潜力是现有服务下可由汽车转乘的比例。目标取约三分之一，单位为百分点。
  const roadGoal = target => '提高本片区工作日早高峰地铁占比，让汽车出行占比降至 ' + target + '% 以内。降价期间暂不核算。';
  const commuteGoal = target => '让地铁服务本片区的通勤居民，将早高峰平均通勤时间降至 ' + target + ' 分钟以内。';
  const roadDrop = room => room >= .005 ? round(Math.min(1.5,room*35)) : 0;
  function peakLines(m) {
    const am=m.resultsFor('wd').per[0], C=m.net.C;
    return CM.Development.lineSets(C,C.routes.map((_,r)=>CM.Model.boardFreq(am,m.net,r)>0));
  }
  // 单张需求复核只查本站和直接相连的通道，避免每次重建全网车站的两个集合。
  function peakAt(m,i) {
    const am=m.resultsFor('wd').per[0], C=m.net.C, running=new Set();
    const append = s => {
      for (const r of C.stationRoutes[s]) if (CM.Model.boardFreq(am,m.net,r)>0) running.add(C.routes[r].lineId);
    };
    append(i);
    if (running.size) for (const {a,b} of C.links || []) {
      if (a===i) append(b);
      if (b===i) append(a);
    }
    return running;
  }
  // 单向环线的另一个方向本来就没有列车；双向运营的任务不能通过停开一向达成。
  function oneWay(C, am, net, section) {
    return !!C.routes[section.r]?.loop && CM.Model.dirFreq(am,net,section.r,section.q ^ 1) <= 0;
  }
  function list(g, state = {}, limit = 6) {
    const m = g.model;
    if (limit <= 0 || !active(g) || !m?.trafficReady() || m.dailyStale || !m.net?.acc || m.lagWe) return [];
    const { C } = m.net, T = CM.Tasks, am = m.resultsFor('wd').per[0];
    const used = new Set(), occupied = new Set(), recent = new Set(), candidates = [];
    const counts = new Map(), nearby = [], activeNeeds = state.needs || [];
    const roomFor = key => (counts.get(key) || 0) < 2;
    const count = key => counts.set(key, (counts.get(key) || 0) + 1);
    const now = g.ym();
    for (const t of state.history || []) {
      if (t.kind === 'need') used.add(t.id);
      if (!Number.isFinite(t.ym) || now - t.ym >= 24) continue;
      if (t.fac && t.status === 'done') occupied.add('fac/' + t.fac);
      if (t.kind !== 'need') continue;
      if (t.areaKey) occupied.add(t.areaKey);
      if (t.points?.[0]) nearby.push(t);
      if (t.metric && now - t.ym < 12) recent.add(family(t.metric));
    }
    for (const t of [...activeNeeds, ...(state.stories || []), state.plan]) {
      if (!t) continue;
      const fac = t.fac || t.hub || t.source?.fac;
      if (fac) occupied.add('fac/' + fac);
      if (t.pair?.sid) occupied.add('station/' + t.pair.sid);
      if (t.kind !== 'need') continue;
      used.add(t.id); occupied.add(t.areaKey); count(family(t.metric));
    }
    const add = (metric, areaKey, score, t) => {
      if (t.points?.some(p => !open(g, p))) return false;
      const key = family(metric);
      if (!roomFor(key) || occupied.has(areaKey)) return false;
      const id = 'need-' + metric + '-' + hash(g.mapId + '/' + areaKey);
      if (used.has(id) || state.ignored?.[id] > now || !Number.isFinite(score) || !Number.isFinite(t.target)) return false;
      candidates.push({ key, score: recent.has(key) || counts.has(key) ? score * .35 : score, card: {
        id, kind: 'need', metric, areaKey, ym: now, unit: '%', basis: 'wdAM', rewardMonths: .5, ...t
      } });
      return true;
    };
    const service = CM.Development.snapshot(g), sd = m.stDailyWk;
    const stops = C.stations.filter((s, i) => service.comp.serviced[i]);
    const peak = sd && stops.length && roomFor('station') ? peakLines(m) : null;
    let km = 0;
    C.segs.forEach(s => { km += (s.g?.lenM || 0) / 1000; });
    const reach = Math.min(20, 3 + .1 * km) * 1000 / CM.CFG.CELL_M;
    // 先按人口和客流筛选，再做站址与步行网检查。开局无线路时允许自选起点。
    const near = p => !stops.length || stops.some(s => (p.x - s.x) ** 2 + (p.y - s.y) ** 2 <= reach * reach);
    const zones = [];
    const cover = roomFor('coverage'), commute = stops.length >= 3 && roomFor('commute'), divert = stops.length && roomFor('road');
    // 先看可转乘量；仅在分流幅度足够时，才统计该小区道路上的拥堵情况。
    if (cover || commute || divert) for (let z = 0; z < m.Z; z++) {
      const pop = m.zPop[z], jobs = m.zJobs[z], w = pop + jobs;
      if (w < 3000) continue;
      const cov = service.zCov[z], riders = am.zCW?.[z], minutes = riders > 80 ? am.zCT[z] / riders : 0;
      const gap = cover && cov < .25 ? w * (1 - cov) : 0;
      const trip = commute && minutes >= 35 ? riders * (minutes - 25) : 0;
      const potential = divert && cov > .12 && am.zTrips[z] > 200 ? m.zoneOpportunity(z) : 0;
      const drop = potential && roadDrop(potential / am.zTrips[z]);
      const congestion = drop ? g.zoneCong(z, 'wd') : 1;
      const road = congestion >= 1.35 ? am.zTrips[z] * drop * 8 : 0;
      if (!(gap || trip || road)) continue;
      zones.push({ z, pop, jobs, cov, riders, minutes, gap, trip, road, drop, congestion, score: Math.max(gap, trip, road) });
    }
    zones.sort((a,b) => b.score - a.score);
    let gaps = 0, trips = 0, roads = 0;
    for (const row of zones) {
      const { z, pop, jobs, cov, riders, minutes, gap, trip, road, drop, congestion } = row;
      if (!(gap && gaps < 5 || trip && trips < 4 || road && roads < 4)) {
        if ((!cover || gaps >= 5) && (!commute || trips >= 4) && (!divert || roads >= 4)) break;
        continue;
      }
      if (!near({ x: m.zCx[z], y: m.zCy[z] })) continue;
      const p = site(g, z);
      if (!p || !open(g,p) || !near(p)) continue;
      const name = nameOf(g, z, p), area = 'zone/' + name, points = [point(p, name)];
      if (occupied.has(area)) continue;
      if (gap && gaps < 5) {
        const baseline = round(cov * 100), target = Math.min(40, Math.ceil(baseline) + 15);
        const work = jobs > pop * 1.25;
        const rg = g.city.regionAt(p.x, p.y), fresh = rg?.open > CM.CFG.START.y && g.year() - rg.open < 5;
        // 片区开放一半土地未必开放一半人口。用实际居民和岗位核对本次目标能否在已开放部分完成。
        let available = 0;
        for (const c of m.zoneCells[z]) {
          if (g.city.landFrac[c] >= .5 && !g.city.cellLocked(c) && T.goalRegionOpen(g.city, g.city.region[c]) &&
              !(g.city.waterAt(c % g.city.W + .5, Math.floor(c / g.city.W) + .5) > 60000)) available += g.city.pop[c] + g.city.jobs[c];
        }
        if (available >= (pop + jobs) * target / 100 && add('coverage', area, Math.min(gap,available), {
          zone: z, points, baseline, target, basis: null,
          title: name + (fresh ? '的新区出行' : work ? '的上班路' : '的步行接驳'),
          desc: work ? '这里有约 ' + people(jobs) + ' 个岗位。下了地铁，离上班的地方还有好长一段路。'
            : '这一带住着约 ' + people(pop) + ' 人，大家盼着能从家门口步行去坐地铁。',
          goal: '让片区内至少 ' + target + '% 的居民和岗位步行 15 分钟可达运营车站。'
        })) gaps++;
      }
      if (trip && trips < 4) {
        const baseline = round(minutes), target = round(baseline - clamp(minutes * .06, 2, 5));
        if (add('commute', area, trip, {
          zone: z, points, baseline, target, unit: '分钟', rewardMonths: .8,
          title: name + '的漫长通勤',
          desc: '工作日早高峰，片区居民每小时通勤约 ' + people(riders) + ' 人次，平均单程要 ' + baseline + ' 分钟。',
          goal: commuteGoal(target)
        })) trips++;
      }
      if (road && roads < 4) {
        const traffic = m.zoneTraffic(z);
        const baseline = round(traffic.carShare * 100), target = round(baseline - drop);
        if (target <= 0) continue;
        if (add('road', area, road, {
          zone: z, points, baseline, target, metro0: traffic.metro / traffic.trips, fare0: T.fareLevel(g.econ.fare), rewardMonths: .65,
          title: name + '的早高峰',
          desc: '早高峰出门就堵。片区道路拥堵指数 ' + congestion.toFixed(2) + '，沿线居民希望地铁能多分担一些出行。',
          goal: roadGoal(target)
        })) roads++;
      }
    }

    if (peak) C.stations.forEach((s,i) => {
      if (!C.serviced[i] || !peak.lines[i].size || occupied.has('station/' + s.id)) return;
      const bn = CM.Model.stBottleneck(sd, i, C)?.worst;
      if (!bn || bn.r < .93 || bn.peak < 100 || !open(g, s)) return;
      const transfer = bn.kind === 'xfer', baseline = round(bn.r * 100);
      if (transfer && peak.transfers[i].size < 2) return;
      const target = round(baseline - clamp(baseline * .1, 6, 18));
      const local=bn.kind==='facility'||bn.kind==='exit';
      const label = local ? CM.StationFlow.localName(bn) : transfer ? '换乘' : bn.kind === 'plat' ? '站台上下车' : '进出站';
      add(transfer ? 'transfer' : 'station', 'station/' + s.id, bn.peak * 4 * Math.min(2,bn.r), {
        station: s.id, points: [point(s)], baseline, target, basis: 'wd',
        peakServices: [...(transfer ? peak.transfers[i] : peak.lines[i])], rewardMonths:.65,
        title: s.name + '站的' + label + '压力',
        desc: '工作日最忙的一个小时，约有 ' + people(bn.peak) + (local ? ' 人次经过这里的' : ' 人次在这里') + label + '。能不能少排一会儿队？',
        goal: '把车站' + (transfer ? '换乘' : '最高') + '负荷降到 ' + target + '% 以内。' + (local ? CM.StationFlow.localAdvice(bn) : '可以扩建车站或分流乘客。')
      });
    });
    // 只在换乘客流最多的少数车站查询真实换乘对，避免逐站遍历全网各时段的边。
    // 用车站面板与导航的同一口径，不把候车、排队时间算进换乘步行。
    if (peak && sd.xfer) {
      const busy = C.stations.map((s,i) => i).filter(i => sd.xfer[i] > 1200 && service.lines[i].size >= 2 &&
        !occupied.has('station/' + C.stations[i].id) && open(g,C.stations[i]));
      for (const i of busy.sort((a,b) => sd.xfer[b] - sd.xfer[a]).slice(0, 3)) {
        const s = C.stations[i];
        const pair = m.xferPairs(i).find(v => !v.via && v.from !== v.to && v.n >= 600 &&
          service.lines[i].has(v.from) && service.lines[i].has(v.to));
        if (!pair) continue;
        const { from, to } = pair;
        const kind = CM.Metro.xferKind(C, i, from, to), baseline = round(kind.min);
        if (baseline < 5 || kind.kind !== 'level' && !kind.sep) continue;
        const target = round(baseline - .6);
        add('walk', 'station/' + s.id, pair.n * 4, {
          station: s.id, from, to, points: [point(s)], baseline, target, basis: null, unit: '分钟',
          title: s.name + '站的换乘路',
          desc: '每天约 ' + people(pair.n) + ' 人次在这里从' + g.net.lines[from].name + '转乘' + g.net.lines[to].name + '，换车要走好一阵。',
          goal: '调整站台位置或层次，让两线站内换乘步行时间缩短至 ' + target + ' 分钟以内，不含候车与排队。'
        });
      }
    }
    if (roomFor('line')) for (const sec of T.crowdOf(g)) {
      if (sec.noTrain || sec.lf < .98 || sec.load < 100) continue;
      const from = C.stations[sec.rev ? sec.b : sec.a], to = C.stations[sec.rev ? sec.a : sec.b];
      const line = g.net.lines[sec.lid];
      if (!line || !from || !to || !open(g, from) || !open(g, to)) continue;
      const baseline = round(sec.lf * 100), target = round(baseline - clamp(baseline * .12, 8, 20));
      add('line', 'line/' + sec.lid, sec.load * 3 * Math.min(2,sec.lf), {
        line: sec.lid, endpoints: [from.id, to.id], oneWay: oneWay(C,am,m.net,sec),
        points: [point(from), point(to)], baseline, target, rewardMonths:.65,
        title: line.name + '车厢太挤了',
        desc: '从' + from.name + '到' + to.name + '最挤，高峰小时约有 ' + people(sec.load) + ' 人次经过。',
        goal: '把本线工作日早高峰最高满载率降至 ' + target + '% 以内。加车、扩编或建设分流线路都可以。'
      });
    }
    if (roomFor('facility')) for (const f of m.fn?.list || []) {
      if (!f.T || f.t === 'event' || (f.ext && !f.ext.gate) || (f.close != null && f.close <= g.year() + 1)
        || occupied.has('fac/' + f.id)) continue;
      const basis = T.facBasis(f), stats = T.facShareOf(m, f, basis);
      if (!stats || stats.vol < 2000 || stats.share >= .12) continue;
      const gate = T.goalAccess(g, f);
      if (!gate || !near(gate)) continue;
      const border = !!f.ext?.gate, tourist = f.tour || f.t === 'scenic';
      const baseline = round(stats.share * 100), target = round(baseline + (baseline < 2 ? 2 : 3));
      const period = basis === 'we' ? '周末' : basis === 'wd' ? '工作日' : '全周';
      const flow = f.T.hub ? '进出' : '到访';
      add(border ? 'border' : tourist ? 'tourism' : 'facility', 'fac/' + f.id, stats.vol * (1 - stats.share) * (border ? 1.5 : .85), {
        fac: f.id, points: [point({...gate,name:f.name})], baseline, target, basis, fare0: T.fareLevel(g.econ.fare),
        title: f.name + (border ? '的跨城接驳' : f.peak ? ' · '+f.peak : tourist ? '的游览高峰' : '的地铁接驳'),
        desc: period + '平均每天约有 ' + people(stats.vol) + ' 人次' + flow + '，其中只有 ' + baseline + '% 选择地铁。',
        goal: '将' + period + '乘地铁' + flow + '的比例提高至 ' + target + '%。降价期间暂不核算。'
      });
    }
    // 只在还有改善空间的在营站提出可选建议，达到目标后按实际早高峰复核。
    const urban=stops.length && roomFor('urbanReach') && CM.Urban?.pull(g), total=urban && g.city.totals().jobs;
    if(urban)for(const a of urban.all){
      if(!a.active||!open(g,a)||a.reachable<1000||a.reachable>total*.78||a.local.p<800||a.local.linked<2||a.service<.1)continue;
      const baseline=a.reachable, extra=Math.round(Math.min(total*.035,Math.max(300,baseline*.1)));
      if(extra<100)continue;
      const target=baseline+extra;
      add('urbanReach','station/'+a.id,Math.min(24000,a.local.p)*(.45+Math.max(0,.65-a.market)),{
        station:a.id,points:[point(a)],baseline,target,unit:'个',
        title:a.name+'站的就业机会',
        desc:'从本站出发，早高峰 45 分钟内可到达约 '+baseline+' 个岗位。',
        goal:'将可达岗位提高到 '+target+' 个。可缩短候车时间、改善换乘，或接入更多就业区。'
      });
    }
    // 不用换名重复发放同一片区的任务。先各选一种，再按影响人数补足候选。
    candidates.sort((a,b) => b.score - a.score);
    const cards = [], locations = [...activeNeeds, ...nearby];
    for (let pass = 0; pass < 2; pass++) for (const {card,key} of candidates) {
      if (occupied.has(card.areaKey) || !roomFor(key) || (!pass && counts.has(key))) continue;
      const a = card.points[0];
      if (locations.some(t => {
        const p = t.points?.[0];
        const radius = family(t.metric) === key ? 1200 : t.status === 'done' ? 0 : 750;
        return p && (a.x - p.x) ** 2 + (a.y - p.y) ** 2 < (radius / CM.CFG.CELL_M) ** 2;
      })) continue;
      if (card.metric === 'road' || card.metric === 'commute') {
        const b = direction(g, card.zone, a);
        if (b) {
          card.points = [a, b];
          card.desc += ' 地图箭头示意片区间主要出行方向，考核包括所有目的地。';
        }
      }
      cards.push(card); locations.push(card); count(key); occupied.add(card.areaKey);
      if (cards.length >= limit) return cards;
    }
    return cards;
  }

  function evaluate(g, t) {
    const m = g.model, T = CM.Tasks, { baseline, target, unit, metric } = t;
    const blank = { value: null, target, unit, done: false, progress: 0 };
    const invalid = { ...blank, invalid: true, detail: '原有需求已经变化，可移除此建议。' };
    const wait = { ...blank, pending: true, detail: '正在更新交通数据' };
    if (!active(g) || !Number.isFinite(baseline) || !Number.isFinite(target) || baseline === target) return invalid;
    if (!m?.net?.acc || (t.basis && (!m.trafficReady() || m.dailyStale || m.lagWe && ['avg','we'].includes(t.basis)))) return wait;
    const {C} = m.net, z = t.zone;
    if (!t.points?.[0] || z != null && (!Number.isInteger(z) || z < 0 || z >= m.Z || !open(g, t.points[0]))) return invalid;
    let raw, message, missing;
    switch (metric) {
      case 'urbanReach': {
        const a=CM.Urban?.pull(g)?.byId.get(t.station) || CM.Urban?.station(g,t.station),p=t.points[0];
        if(!a||Math.hypot(a.x-p.x,a.y-p.y)*CM.CFG.CELL_M>300)return invalid;
        if(!a.active||!a.reachable)missing='请先恢复本站早高峰服务';
        raw=a.reachable;
        message='能在 45 分钟内赶到的工作地点多了。';
        break;
      }
      case 'coverage':
        raw = CM.Development.snapshot(g).zCov[z] * 100;
        message = '街坊们终于能走到地铁站了。';
        break;
      case 'commute': {
        const am = m.resultsFor('wd').per[0];
        if (!(am.zCW[z] > 5)) return invalid;
        if (!t.trafficRebase && (!(am.homeWorkMetro?.[z] > 0) || !CM.Development.snapshot(g).active.includes(true)))
          missing = '请先让地铁服务本片区的早高峰通勤乘客';
        raw = am.zCT[z] / am.zCW[z];
        message = '早高峰上班，大家平均每趟少花了 ' + round(baseline - raw) + ' 分钟。';
        break;
      }
      case 'road': {
        const traffic = m.zoneTraffic(z);
        if (!(traffic.trips > 5)) return invalid;
        if (!t.trafficRebase && (!(traffic.metro / traffic.trips > (t.metro0 ?? 0)) || !CM.Development.snapshot(g).active.includes(true)))
          missing = '还需增加本片区的早高峰地铁出行占比';
        raw = traffic.carShare * 100;
        message = '早高峰，更多邻居愿意选地铁了。';
        break;
      }
      case 'walk': {
        const i = C.sIndex.get(t.station), lines = C.stationLines[i];
        if (!lines?.has(t.from) || !lines.has(t.to)) return invalid;
        const on = CM.Development.snapshot(g).lines[i];
        if (!on.has(t.from) || !on.has(t.to)) return { ...wait, detail: '请恢复两条线路运营后再核算' };
        raw = CM.Metro.xferKind(C, i, t.from, t.to).min;
        message = '现在换车只用走 ' + round(raw) + ' 分钟了，带孩子出门也轻松多了。';
        break;
      }
      case 'station':
      case 'transfer': {
        const i = C.sIndex.get(t.station);
        if (i == null || !C.serviced[i]) return invalid;
        if (metric === 'transfer' && !CM.Metro.isXfer(C, i)) return invalid;
        if (t.peakServices?.some(id => !CM.Metro.xferLines(C,i).has(id))) return invalid;
        const running = peakAt(m,i);
        if (!running.size || (metric === 'transfer' && running.size < 2)
            || t.peakServices?.some(id => !running.has(id)))
          return { ...wait, detail: '请恢复相关线路的早高峰运营后再核算' };
        const bn = CM.Model.stBottleneck(m.stDailyWk, i, C);
        if (!bn) return wait;
        raw = (metric === 'transfer' ? bn.all.find(x => x.kind === 'xfer') : bn.worst).r * 100;
        message = metric === 'transfer' ? '换车时终于不用挤在一起了。' : '高峰时段站里宽松多了。';
        break;
      }
      case 'line': {
        if (!g.net.lines[t.line]) return invalid;
        if (t.endpoints?.some(id => !C.stationLines[C.sIndex.get(id)]?.has(t.line))) return invalid;
        const sections = T.crowdSections(g, t.line);
        if (!sections.length) return invalid;
        if (sections.some(s => s.noTrain && (t.oneWay === false || !C.routes[s.r]?.loop ||
          !(CM.Model.dirFreq(m.resultsFor('wd').per[0], m.net, s.r, s.q ^ 1) > 0))))
          return { ...wait, detail: '请恢复各区间早高峰运营后再核算' };
        raw = sections.reduce((max, s) => Math.max(max, s.lf), 0) * 100;
        message = '早班车没以前那么挤了。';
        break;
      }
      case 'tourism':
      case 'border':
      case 'facility': {
        const f = m.fn?.list.find(o => o.id === t.fac) || CM.DATA._campuses?.get(t.fac);
        if (!f || f.close != null && f.close <= g.year() || !T.goalAccess(g,f)) return invalid;
        const v = T.facShareOf(m, f, t.basis);
        if (!v) return wait;
        if (!(v.vol > 0)) return invalid;
        raw = v.share * 100;
        message = metric === 'border' ? '坐地铁出城方便多了。' : '现在去这里，身边选地铁的人多起来了。';
        break;
      }
      default: return invalid;
    }
    if (!Number.isFinite(raw)) return wait;
    const value = round(raw), progress = clamp((value - baseline) / (target - baseline), 0, 1);
    const detail = baseline + unit + ' → ' + value + unit + ' · 目标 ' + target + unit;
    if (missing) return { ...blank, value, progress: Math.min(progress,.99), detail: detail + ' · ' + missing };
    if (t.fare0 != null && T.fareLevel(g.econ.fare) < t.fare0 * .95 - 1e-9)
      return { ...blank, value, progress: Math.min(progress, .99), detail: detail + ' · 票价低于原水平，本期暂不计' };
    if (progress >= 1 && t.basis && !m.reviewComplete(t.basis))
      return { ...wait, value, progress, review: t.basis, detail: detail + ' · 正在复核' };
    const name = metric === 'line' ? g.net.lines[t.line].name : t.points[0].name;
    return { value, target, unit, progress, done: progress >= 1, detail,
      feedback: progress >= 1 ? '说起' + (name || '这里') + '，' + message : '' };
  }

  // 跟随渲染器自带高亮的生命周期，Esc、切换地图、下一次定位均会结束本次动画。
  function focus(g, t) {
    const ui = CM.ui, R = ui?.R;
    if (!active(g) || !R || ui.g() !== g || !Array.isArray(t?.points)) return false;
    const target=t.fac&&CM.Fac.byId(t.fac);
    const entry=target&&CM.Fac.accessPoint?.(target,g.city);
    const pts = t.points.filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)).slice(0, 8);
    if(entry&&pts.length===1)pts[0]={x:entry.x,y:entry.y,name:target.name};
    if (!pts.length) return false;
    // 竖屏的详情面板占据地图底部。定位时收起，避免高亮落在卡片下方。
    if (ui.topIs?.(['tasks']) && ui.right?.getBoundingClientRect().width > R.w * .65) ui.closePanel(true);
    const directional = ['road', 'commute', 'line'].includes(t.metric) && pts.length === 2;
    const items = pts.map(p => ({ kind: 'circle', x: p.x, y: p.y, r: t.metric === 'line' ? .6 : 1.45,
      lx: p.x, ly: p.y - 1.5, label: p.name || '' }));
    R.setHighlight({ kind: 'multi', items, dur: 16, developmentFlow: directional ? pts : null });
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (R.p3 && R.unproject) {
      const vp = ui.mapViewport(), at = R.unproject((vp.x0 + vp.x1) / 2, (vp.y0 + vp.y1) / 2);
      const z = clamp(.72 * Math.min(vp.x1 - vp.x0, vp.y1 - vp.y0) / (Math.hypot(x1 - x0, y1 - y0) + 5), 5, 28);
      R.flyTo((x0 + x1) / 2 + (R.cam.cx - at.x) * R.cam.zoom / z,
        (y0 + y1) / 2 + (R.cam.cy - at.y) * R.cam.zoom / z, z, CM.Settings?.reducedMotion() ? .001 : .48);
    } else ui.fitBox(x0 - 2, y0 - 2, x1 + 2, y1 + 2, 28);
    return true;
  }
  function draw(ctx, R) {
    const flow = R.hl?.developmentFlow;
    if (!flow) return;
    const [a,b] = flow.map(p => R.P(p.x, p.y, 0));
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx,dy);
    if (!(length > 18 && Number.isFinite(length))) return;
    const age = R.time - R.hl.t0, phase = CM.Settings?.reducedMotion() ? 0 : age * .55;
    ctx.save();
    ctx.globalAlpha = clamp(Math.min(age * 4, R.hl.dur - age), 0, 1);
    ctx.translate(a.x, a.y); ctx.rotate(Math.atan2(dy, dx)); ctx.lineCap = ctx.lineJoin = 'round';
    const stroke = (w, color) => {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = w + 2.5; ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
    };
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(length,0); stroke(2, '#1589ab');
    const count = clamp(Math.floor(length / 58), 1, 12);
    for (let i = 0; i < count; i++) {
      const x = 6 + (length - 12) * (((i + .6) / count + phase) % 1);
      ctx.beginPath(); ctx.moveTo(x - 5,-5); ctx.lineTo(x,0); ctx.lineTo(x - 5,5); stroke(3, '#006f96');
    }
    ctx.restore();
  }

  function onComplete(g, t, result) {
    const state = g.tasks?.development;
    if (!active(g) || !state || !result.done || !result.feedback) return;
    const log = state.voices ||= [];
    if (log.some(x => x.id === t.id)) return;
    log.unshift({ id: t.id, ym: g.ym(), text: result.feedback, points: t.points, metric: t.metric });
    log.length = Math.min(log.length, 3);
    if (CM.Voices?.cache?.g === g) CM.Voices.cache = null;
  }
  function posts(g, feed) {
    const state = g.tasks?.development;
    if (!active(g) || !state) return;
    const ym = g.ym(), rows = (state.voices || []).filter(t => ym - t.ym <= 5).slice(0, 2);
    const ideas = (state.needs || []).filter(t => t.kind === 'need' && t.points?.length && !rows.some(r => r.id === t.id));
    if (ideas.length) rows.push(ideas[ym % ideas.length]);
    const extra = [];
    for (const t of rows) {
      const good = !!t.text, n = hash(t.id), name = t.points[0].name || '本地';
      const id = hash(t.id + (good ? '/result' : '/idea')), likes = 8 + n % 120;
      extra.push({ id, ym: good ? t.ym : ym, kind: good ? 'good' : 'idea', topic: 'city',
        text: good ? t.text : t.title + '。' + t.desc, tags: ['市民需求', good ? '出行改善' : '城市规划'],
        at: { development: { points: t.points, metric: t.metric } }, place: name, meta: { sat: g.econ.sat, share: g.model.daily?.metroShare || 0 },
        who: { nick: name + '街坊', color: '#137f83', ch: name.charAt(0), handle: '@neighbor_' + n },
        likes, replies: 2 + n % 8, reposts: 1 + n % 13, views: likes * 15, ago: 1 + n % 8 });
    }
    feed.unshift(...extra);
    if (feed.length > 14) feed.length = 14;
  }
  CM.DevelopmentNeeds = { roadGoal, commuteGoal, roadDrop, list, evaluate, focus, draw, onComplete, posts };
})(window.CM);
