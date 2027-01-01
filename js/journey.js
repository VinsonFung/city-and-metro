'use strict';
// 出行查询（v3.4）：地铁圈的「导航」与「市民故事」共用。给定两个地点，按交通模型已发布的结果（工作日各时段的发车频率、
// 车厢拥挤、车站延误、道路拥堵）列出居民会怎么走：沿步行路网走到车站（与覆盖、接驳同一棵步行树）、候车（半个发车间隔加车站延误）、
// 乘车、换乘（站内、付费区通道或口岸）、出站步行；并与开车（拥堵后的道路行程加停车取车）、路面公交（两端步行、分时段候车、在途、换乘步行）、
// 步行对比。地铁一侧的路径按方式选择模型同一套广义费用（步行与候车权重、换乘惩罚、拥挤）在地铁网络上找最短路，坐地铁的比例也用同一个 Logit 公式。
// 只读取模拟结果，不改变规则，也不参与求解。另附一个可平移缩放的小地图（总览底图 + 线网 + 路线），导航与市民主页共用。
(function (CM) {
  const U = CM.U, CFG = CM.CFG, INF = 1e30, h = U.h;
  const J = CM.Journey = {};
  // 可查询的时段（工作日）：与交通模型的四个时段一一对应
  J.PER = [['早高峰', 0], ['日间平峰', 1], ['晚高峰', 2], ['夜间', 3]];
  const vmaps = new WeakMap();
  const vmap = function (tree) { let m = vmaps.get(tree); if (!m) { m = new Map(); for (let q = 0; q < tree.verts.length; q++) m.set(tree.verts[q], q); vmaps.set(tree, m); } return m; };
  const kmOf = function (x0, y0, x1, y1) { return U.dist(x0, y0, x1, y1) * CFG.CELL_M / 1000; };

  // 交通结果是否可用：模型工作日该时段的状态（发车频率、车厢拥挤、车站延误、汽车行程表与道路拥堵；发布给界面的副本不含后几项），
  // 且与当前线网对得上（改网后重新求解的头几步暂不可用）
  J.period = function (g, k) {
    if (!g?.model?.trafficReady() || g._settlementTrafficNeedsRebuild) return null;
    const m = g && g.model; if (!m || !m.net || !m.results || !m.od || !m.ctxs?.wd?.per) return null;
    const P = m.ctxs.wd.per[k || 0], net = m.net;
    if (!P || !P.freq || P.freq.length !== net.R || !P.crowd || P.crowd.length !== net.nE || P.dG?.length !== net.N || P.dX?.length !== net.N || P.dP?.length !== net.N || P.dL?.length !== net.nL || !P.skimLay) return null;
    return P;
  };
  J.ready = function (g) { return !!J.period(g, 0); };

  // 从地点步行到附近运营车站（步行路网距离，15 分钟以内）：[{ s, m, min, v, tree }]，近的在前
  J.walkLinks = function (g, x, y, limitM) {
    const m = g.model, net = m.net, C = net.C, acc = net.acc, city = g.city, out = [];
    const c = city.cellAt(x, y); if (c < 0 || !acc || !acc.trees) return out;
    const VW = city.VW, i = c % city.W, j = (c / city.W) | 0, maxM = limitM || CFG.walk.maxAccessM, mpm = CFG.walk.mPerMin;
    const corners = [j * VW + i, j * VW + i + 1, (j + 1) * VW + i, (j + 1) * VW + i + 1];
    const JC = C.stJ && CM.Juris && CM.Juris.rules && CM.Juris.rules() ? CM.Juris.cells(city) : null, reach = (maxM + 300) / CFG.CELL_M;
    for (let k = 0; k < C.stations.length; k++) {
      const s = C.stations[k];
      if (!C.serviced[k] || Math.abs(s.x - x) > reach || Math.abs(s.y - y) > reach) continue;
      if (JC && C.stJ && JC[c] !== C.stJ[k]) continue;   // 一图两城：只能步行到本城的车站
      const tr = acc.trees[k]; if (!tr) continue;
      const M = vmap(tr); let best = INF, bv = -1;
      for (const v of corners) { const q = M.get(v); if (q === undefined) continue; const d = tr.dist[q] + U.dist(x, y, city.vx[v], city.vy[v]) * CFG.CELL_M; if (d < best) { best = d; bv = v; } }
      if (best <= maxM) out.push({ s: k, m: best, min: best / mpm, v: bv, tree: tr });
    }
    out.sort(function (a, b) { return a.m - b.m; });
    return out.slice(0, 8);
  };
  // 步行路线：地点 → 路口 → … → 车站旁的路口（沿步行树回溯）
  const walkPts = function (city, L, x, y) {
    const pts = [[x, y]], tr = L.tree, M = vmap(tr);
    let v = L.v, guard = 0;
    while (v >= 0 && guard++ < 5000) { pts.push([city.vx[v], city.vy[v]]); const q = M.get(v); if (q === undefined) break;
      const door = tr.doors?.get(v);
      if (door) { L.door = door; pts.push([door.x, door.y]); break; }
      v = tr.pred[q];
    }
    return pts;
  };


  // 接驳优先走同一座车站的实际出入口。只在步行圈外找接驳，避免挤掉步行直达。
  function access(g, point, z, exit, km, open) {
    const walk = J.walkLinks(g, point.x, point.y).filter(a => open[a.s]);
    if (walk.length || !(km > 1)) return walk;
    const { acc, C } = g.model.net, links = (exit ? acc.egress : acc.feeders)?.[z] || [];
    const sides = C.stJ && CM.Juris?.sideRules?.(g.model.year) ? CM.Juris.cells(g.city) : null;
    const side = sides?.[g.city.cellAt(point.x, point.y)];
    const list = [];
    for (const a of links) {
      if (!open[a.s] || (sides && side !== C.stJ[a.s])) continue;
      if (a.km > km * 1.15 || !(a.share > 0)) continue;
      const mode = a.car > a.bus && a.car > a.bike ? 'drive' : a.bike > a.bus ? 'bike' : 'bus';
      const min = mode === 'drive' ? a.carMin : mode === 'bike' ? a.bikeMin : a.busMin;
      list.push({ s: a.s, m: a.km * 1000, mode, min, z, feed: a });
    }
    return list;
  }
  function approach(m, res, link, point, exit) {
    const s = m.net.C.stations[link.s], xy = [s.x, s.y], leg = { k: link.feed ? 'feed' : 'walk', min: link.min, m: link.m };
    if (exit) leg.from = s.name; else leg.to = s.name;
    if (link.feed) {
      const station = m.net.acc.stationRoads?.[link.s], zone = m.road.zoneConn[link.z];
      const pts = exit ? [xy] : [[point.x, point.y]];
      if (res.geom && station?.length && zone?.length) {
        const route = roadPath(m, link.z, link.z, res.P, exit ? station : zone, exit ? zone : station);
        if (route) addPts(pts, route);
      }
      pts.push(exit ? [point.x, point.y] : xy);
      leg.mode = link.mode; leg.pts = pts;
    } else {
      leg.pts = walkPts(m.city, link, point.x, point.y);
      if (link.door) leg.door = link.door.name; else leg.pts.push(xy);
      if (exit) leg.pts.reverse();
    }
    return leg;
  }

  // 地铁网络各边的广义费用与实际分钟（与 Model.metroSkim 同一规则）；按线网与时段结果缓存
  const costCache = new WeakMap();
  const edgeCosts = function (m, net, P) {
    let c = costCache.get(net);
    if (c && c.P === P && c.it === (P.iters || 0) && c.version === m.version) return c;
    const Model = CM.Model, prm = m.params(), nE = net.nE, N = net.N, cost = new Float64Array(nE), tAct = new Float32Array(nE), open = new Uint8Array(N);
    Model.fillMetroCosts(net, P, prm, cost, tAct, open);
    c = { P: P, open, version: m.version, it: P.iters || 0, cost: cost, tAct: tAct, prm: prm };
    costCache.set(net, c);
    return c;
  };
  // 多起点最短路：起点为步行可达的各车站（初值为步行的广义费用），终点取「到站费用 + 出站步行」最小且至少乘过一段车的车站
  const metroSearch = function (m, net, P, origins, dests) {
    const ec = edgeCosts(m, net, P), cost = ec.cost, prm = ec.prm;
    const nn = net.nNodes, dist = new Float64Array(nn).fill(INF), dkm = new Float32Array(nn), pred = new Int32Array(nn).fill(-1), heap = new U.Heap(256);
    for (const o of origins) { const c0 = o.feed ? o.feed.g : prm.walkW * o.min; if (c0 < dist[o.s]) { dist[o.s] = c0; heap.push(c0, o.s); } }
    while (heap.n) {
      const u = heap.pop(), du = heap.lastKey;
      if (du > dist[u]) continue;
      for (let k = net.outStart[u]; k < net.outStart[u + 1]; k++) {
        const e = net.outEdge[k], ce = cost[e]; if (ce >= INF) continue;
        const v = net.eTo[e], nd = du + ce;
        if (nd < dist[v]) { dist[v] = nd; dkm[v] = dkm[u] + net.eKm[e]; pred[v] = e; heap.push(nd, v); }
      }
    }
    let best = INF, bt = null;
    for (const d of dests) { const ex = net.exits[d.s]; if (dist[ex] >= INF || !(dkm[ex] > 0)) continue; const c = dist[ex] + (d.feed ? d.feed.g : prm.walkW * d.min); if (c < best) { best = c; bt = d; } }
    if (!bt) return null;
    const edges = []; let v = net.exits[bt.s], guard = 0;
    while (pred[v] >= 0 && guard++ < 20000) { const e = pred[v]; edges.push(e); v = net.eFrom[e]; }
    edges.reverse();
    const o = origins.find(function (x) { return x.s === v; });
    if (!o) return null;
    return { o: o, d: bt, edges: edges, gt: best, km: dkm[net.exits[bt.s]], tAct: ec.tAct, prm: prm, P: P };
  };
  const addPts = function (arr, seg) { for (let i = 0; i < seg.length; i++) { const p = seg[i]; if (arr.length) { const q = arr[arr.length - 1]; if (Math.abs(q[0] - p[0]) < 1e-6 && Math.abs(q[1] - p[1]) < 1e-6) continue; } arr.push([p[0], p[1]]); } };
  // 路径拆成各段：feed 接驳 / walk 步行 / wait 候车 / delay 换乘额外耗时 / ride 乘车 / xfer 换乘（inSt 站内通道，否则站外步行）
  const metroLegs = function (g, net, res, from, to) {
    const C = net.C, legs = [], tAct = res.tAct, name = function (k) { return C.stations[k].name; }, xy = function (k) { return [C.stations[k].x, C.stations[k].y]; };
    const o = res.o;
    legs.push(approach(g.model, res, o, from, false));
    let ride = null, pre = 0, lastSt = o.s;
    // 站内换乘用建设页的估计值。过关、通道排队等额外时间单列，下一班车的候车时间另算。
    const delay = (minutes, st) => {
      if (minutes >= 0.001) legs.push({ k: 'delay', st: name(st), min: minutes, label: '换乘额外耗时' });
    };
    for (const e of res.edges) {
      const ty = net.eType[e], t = tAct[e];
      if (ty === 0 || ty === 7) {
        const r = net.eRoute[e], rt = C.routes[r], st = net.eSt[e];
        const link=ty===7?net.relays[net.eAux[e]]:null;
        let wait=t+pre;
        if(link){
          const queue=(res.P.dP?.[st]||0)+(link.split?res.P.dX?.[st]||0:0);
          lastSt=st;
          legs.push(ride,{k:'xfer',inSt:true,relay:true,fast:rt.skipped>0,passing:link.passing,
            split:link.split,st:name(st),min:link.walk,queue,total:link.walk+queue});
          delay(queue,st);
          wait=Math.max(0,t-link.walk-queue);
        }
        legs.push({ k: 'wait', min: wait, st: name(st), route: r, color: rt.color, label: rt.label, relay:!!link });
        pre = 0;
        ride = { k: 'ride', min: 0, route: r, line: rt.lineId, color: rt.color, label: rt.label, from: name(st), to: name(st), stops: 0, km: 0, pts: [], crowd: 1 };
      } else if (ty === 2 && ride) {
        const rt = C.routes[net.eRoute[e]], k = net.eLeg[e], d = net.eDir[e], n = rt.stIdx.length;
        ride.min += t; ride.stops++; ride.km += net.eKm[e]; if (res.P.crowd[e] > ride.crowd) ride.crowd = res.P.crowd[e];
        let seg = rt.pts.slice(rt.stopPt[k], rt.stopPt[k + 1] + 1); if (d === 1) seg = seg.reverse();
        addPts(ride.pts, seg);
        ride.to = name(d === 0 ? rt.stIdx[(k + 1) % n] : rt.stIdx[k]);
      } else if (ty === 1) {
        if (ride) {
          lastSt = net.eSt[e];
          if (C.stationFlow?.[lastSt]) {
            legs.push(ride,{ k:'walk', inside:true, st:name(lastSt), exit:true, min:net.eT0[e] });
            delay(t-net.eT0[e],lastSt);
          } else { ride.min += t; legs.push(ride); }
          ride = null;
        }
      } else if (ty === 4) {
        if (ride) {
          lastSt = net.eSt[e];
          const next = C.routes[net.eRoute[e]].lineId;
          const kind = ride.line === next ? null : net.designTransfers?.get(e) || CM.Metro.xferKind(C, lastSt, ride.line, next);
          const walk = CM.Metro.xferWalk(kind);
          const min = kind ? kind.min : res.prm.xpen;
          // 换乘步行与排队分列，统计合计时不重复计入。口岸通关仍属于额外耗时。
          const queue = Math.max(0,t-net.eT0[e]);
          legs.push(ride, { k: 'xfer', min, queue, total:min+queue, inSt: true, st: name(lastSt), label: kind?.label });
          ride = null;
          delay(t - walk, lastSt);
        }
        else if (C.stationFlow?.[lastSt]) {
          legs.push({ k:'walk', inside:true, st:name(lastSt), min:net.eT0[e] });
          delay(t-net.eT0[e],lastSt);
        } else pre += t;   // 进站时去另一层站台的竖向通道
      } else if (ty === 3 || ty === 6) {
        if (ride) { legs.push(ride); ride = null; }
        const L = ty === 6 ? C.links[net.eAux[e]] : null;
        const b = net.eSt[e];
        if (L) lastSt = L.a === b ? L.b : L.a;
        legs.push({ k: 'xfer', min: ty === 6 ? net.eT0[e] : t, inSt: false, passage: ty === 6, st: name(lastSt), to: name(b), m: net.eWm[e], pts: [xy(lastSt), xy(b)] });
        if (ty === 6) delay(t - net.eT0[e], b);
        lastSt = b;
      }
    }
    if (ride) legs.push(ride);
    legs.push(approach(g.model, res, res.d, to, true));
    return legs;
  };
  // 只对同线同方向、可全程站站停的行程作比较。沿原有区间累加，不再跑全网搜索。
  function localSaving(net,res) {
    const {edges,tAct}=res;
    let base=-1,dir=-1,actual=0;
    for(const e of edges){
      const type=net.eType[e];
      if(type===3 || type===6 || type===4 && net.eLeg[e]<0)return 0;
      if(type===2){
        const r=net.C.routes[net.eRoute[e]], id=r.svc?r.baseId:r.id;
        if(dir>=0 && (dir!==net.eDir[e]||base!==id))return 0;
        dir=net.eDir[e];base=id;
      }
      actual+=tAct[e];
    }
    if(dir<0 || !(CM.Model.dirFreq(res.P,net,base,dir)>0))return 0;
    const rt=net.C.routes[base],st=rt.stIdx,n=st.length;
    let k=st.indexOf(res.o.s),end=st.indexOf(res.d.s);
    if(k<0||end<0||k===end)return 0;
    const link=(node,type,to)=>{
      for(let j=net.outStart[node];j<net.outStart[node+1];j++){
        const e=net.outEdge[j];
        if(net.eType[e]===type && net.eRoute[e]===base && net.eTo[e]===to)return e;
      }
      return -1;
    };
    const first=net.rideEdge[base][(2*k-dir+2*n)%(2*n)],plat=net.eFrom[first];
    const board=net.boardEdge[base].find(e=>net.eTo[e]===plat);
    if(board==null)return 0;
    const q=net.eFrom[board],entry=q===res.o.s?-1:link(res.o.s,4,q);
    if(q!==res.o.s && entry<0)return 0;
    let sum=tAct[board]+(entry>=0?tAct[entry]:0),arrival=-1;
    for(let count=0;count<n && k!==end;count++){
      const e=net.rideEdge[base][(2*k-dir+2*n)%(2*n)];
      if(e==null)return 0;
      sum+=tAct[e];arrival=net.eTo[e];k=(k+(dir?-1:1)+n)%n;
    }
    if(arrival<0 || k!==end)return 0;
    const exit=link(arrival,1,net.exits[res.d.s]);
    return exit<0 ? 0 : Math.max(0,sum+tAct[exit]-actual);
  }
  // 汽车行程表（与 Model.carSkim 同一张表，另取里程）
  const skimOf = function (P, a, b) {
    const L = P.skimLay, T = P.skimT, K = P.skimK;
    if (!L || !T || !K || T.length !== L.n || a < 0 || a >= L.Z) return null;
    let lo = L.start[a], hi = L.start[a + 1] - 1;
    while (lo <= hi) { const mi = (lo + hi) >> 1, v = L.dest[mi]; if (v < b) lo = mi + 1; else if (v > b) hi = mi - 1; else return Math.abs(T[mi]) > 0 ? { t: Math.abs(T[mi]), k: Math.abs(K[mi]) } : null; }
    return null;
  };
  // 开车路线（只在要画出来时计算）：道路网上按本时段拥堵后的行程时间找最短路，起终点经小区的接入点上下道路
  const roadPath = function (m, zo, zd, P, start, end) {
    const road = m.road, so = start || road.zoneConn[zo] || [], sd = end || road.zoneConn[zd] || [];
    if (!so.length || !sd.length) return null;
    const nN = road.nN, dist = new Float64Array(nN).fill(INF), pred = new Int32Array(nN).fill(-1), heap = new U.Heap(512);
    const tm = start ? road.arcLen : P.arcTime && P.arcTime.length === road.nA ? P.arcTime : road.arcT0, goal = new Map();
    const weight = c => start ? c.km * 1000 : c.t;
    for (const c of sd) goal.set(c.node, Math.min(goal.get(c.node) ?? INF, weight(c)));
    for (const c of so) if (weight(c) < dist[c.node]) { dist[c.node] = weight(c); heap.push(weight(c), c.node); }
    let best = INF, bn = -1;
    while (heap.n) {
      const u = heap.pop(), du = heap.lastKey;
      if (du > dist[u]) continue;
      if (du >= best) break;
      const gl = goal.get(u); if (gl != null && du + gl < best) { best = du + gl; bn = u; }
      for (let k = road.outStart[u]; k < road.outStart[u + 1]; k++) {
        const a = road.outArc[k], v = road.arcTo[a], nd = du + tm[a];
        if (nd < dist[v]) { dist[v] = nd; pred[v] = a; heap.push(nd, v); }
      }
    }
    if (bn < 0) return null;
    const arcs = []; let v = bn, guard = 0;
    while (pred[v] >= 0 && guard++ < 50000) { arcs.push(pred[v]); v = road.arcFrom[pred[v]]; }
    arcs.reverse();
    const pts = [];
    for (const a of arcs) { const L = road.links[a >> 1]; if (!L || !L.pts) continue; addPts(pts, (a & 1) ? L.pts.slice().reverse() : L.pts); }
    return pts.length > 1 ? pts : null;
  };


  // 实际起终点使用点位步行树；小区间方式分担仍按工作日该时段的通勤、上学及返程构成估算。
  function party(m, zo, zd, p, purpose) {
    const od = m.od, G = od.groups, seniors = G?.senior?.[zo] || 0;
    if (purpose) return { student: +(purpose === 'sc'), commute: +(purpose === 'hw'), bags: +(purpose === 'hb'), seniors };
    const split = CFG.trips.split.wd, keys = ['hw', 'sc', 'sh', 'md', 'lz', 'hb'];
    const co = keys.map(k => split[k].o[p] / m.pHours[p]), cr = keys.map(k => split[k].r[p] / m.pHours[p]);
    const hour = CM.Mobility?.hours(m, od, 'wd', p, co, cr);
    const by = new Float64Array(6);
    let total = 0, old = 0;
    for (let d = 0; d < 2; d++) {
      const i = d ? zd : zo, j = d ? zo : zd;
      for (let k = od.start[i]; k < od.start[i + 1]; k++) if (od.dest[k] === j) {
        const v = d ? hour?.r : hour?.o;
        for (let q = 0; q < 6; q++) {
          const n = od.t[q][k] * (v && q < 5 ? v[5 * j + q] : (d ? cr[q] : co[q]));
          by[q] += n; total += n; old += n * (G?.senior?.[i] || 0);
        }
        break;
      }
    }
    return total > 0 ? { student: by[1] / total, commute: by[0] / total, bags: by[5] / total, seniors: old / total }
      : { student: G?.student?.[zo] || 0, commute: G?.worker?.[zo] || 0, bags: 0, seniors };
  }
  function compareRoad(m, prm, P, zo, zd, ct, ck, type, per) {
    const year = m.year, bg = CM.Eras?.bg(year, m.net?.C, P.freq), b = P.bgDS && CM.BgNet?.forModel(m, prm);
    const base = { ...prm, year, walkRate: 1000 / CFG.walk.mPerMin,
      outer: m.od?.outer, regions: m.od?.regions, busPeriod: CM.Model.busPeriod(per, 'wd', year),
      bgShare: bg ? bg.share * (1 - (m.net?.C && CM.Takeover?.bgCut(m.net.C.net, year) || 0)) : 0,
      bgSpeed: bg?.speed || 1, bgWait: bg?.wait || 0, bgFare: bg?.fare || 0, bgRoad: bg?.road ?? -1, bgSlow: bg?.slow || 1,
      bgNB: b?.NB, bgG: b?.G, bgA: b?.A, bgF: b?.F, bgKM: b?.KM, bgZs: b?.zs, bgZg: b?.zg, bgZt: b?.zt, bgMax: b?.max };
    const r = CM.Model.roadChoice(base, ct, ck, zo, zd, zo === zd, type.student, type.commute, type.bags, type.seniors, {});
    r.bus = base.bgRoad >= 0 && base.bgShare ? bg : null;
    return r;
  }
  function metroShare(m, res, gtCar, ck, per, fare, type, trip) {
    const {o, d, prm} = res;
    const cost=CM.Model.fareMinAt(fare,res.km,m.year,prm.vot), gtM=res.gt-prm.xpen+cost;
    const quality=CM.Mobility.service(m.net,res.P), outer=m.od.outer;
    const friction=res.gt-prm.xpen-trip.min-(prm.walkW-1)*trip.walk-
      (o.feed?o.feed.g-o.feed.min:0)-(d.feed?d.feed.g-d.feed.min:0);
    const bonus=CM.Model.railPreference(ck,trip.min,trip.walk,cost,friction,
      Math.min(quality[o.s],quality[d.s]),type.student,type.commute,type.seniors,
      Math.max(outer?.[res.zo]||0,.5*(outer?.[res.zd]||0)),0,m.od.rebalance??1);
    const adopt = m.adoption ? .5 * (m.adoption[o.s] + m.adoption[d.s]) : 1;
    const hb = m.habit ? .5 * (m.habit[res.zo] + m.habit[res.zd]) : 0;
    const factor = CM.Model.serviceShare(per) * adopt;
    const diff = gtM - gtCar - (CFG.habit?.asc || 0) * hb - (CFG.choice.metroAsc || 0) - bonus;
    const feeder = !!(o.feed || d.feed), share = (o.feed?.share ?? 1) * (d.feed?.share ?? 1);
    const trial = factor * (feeder ? Math.min(1, Math.max(0, (ck - 1) / 2)) : Math.min(1, ck / 2.4));
    const q = trial * share / (1 + Math.exp(prm.theta * diff));
    if (!type.bags) return q;
    const h = feeder ? Math.min(.92, share * (1 + (CFG.choice.hubFeed?.k || 0))) : 1;
    return q * (1 - type.bags) + type.bags * trial * h / (1 + Math.exp(prm.theta * (diff - (CFG.choice.hubAsc || 0))));
  }

  // 查询：from / to 为 { x, y }（格坐标）；opts.per 时段（0–3），opts.geom 是否计算开车路线
  // 返回 { metro: { min, legs, walk, feed, wait, delay, ride, xfer, fare, km, xfers } | null, why, car: { min, park, cost, km, pts }, bus: { min, name, walk, wait, ride, xfer, xfers }, walk: { min }, bike: { min } | null, share, modeShares, km }
  J.plan = function (g, from, to, opts) {
    opts = opts || {};
    const m = g.model, city = g.city, per = opts.per || 0, P = J.period(g, per);
    const out = { from: from, to: to, per: per, km: kmOf(from.x, from.y, to.x, to.y), metro: null, why: '', car: null, bus: null, walk: null, share: null, ok: !!P };
    const co = city.cellAt(from.x, from.y), cd = city.cellAt(to.x, to.y);
    if (!Number.isFinite(out.km) || co < 0 || cd < 0) { out.ok = false; out.why = '地点在地图范围以外'; return out; }
    if (out.km === 0) { out.ok = false; out.why = '起点与终点相同'; return out; }
    if (!P) { out.why = '交通数据正在更新'; return out; }
    const zo = city.zoneOf(co), zd = city.zoneOf(cd), prm = m.params(), y = m.year || g.clock.y;
    out.zo = zo; out.zd = zd;
    // 开车
    let sk = skimOf(P, zo, zd), ct, ck;
    if (sk) { ct = sk.t; ck = sk.k; } else { const st = out.km * 1.3; ct = st / 16 * 60 + 3; ck = st; }
    if (zo === zd) { ck = out.km * 1.3; ct = ck * 3.75 + 1; }
    const carMoney = ck * prm.cpk + prm.park;
    // 停车取车按方式选择同一口径（CFG.choice.carAccess 全额，v4.1：以前只算一半，导航里开车显得比实际快）；行车时间含路口等灯与拥堵
    // 道路几何止于小区连接点，补齐两端，让路线与动画从真实选点出发并到达终点。
    let pts = null;
    if (opts.geom) {
      pts = [[from.x, from.y]];
      if (zo !== zd) addPts(pts, roadPath(m, zo, zd, P) || []);
      addPts(pts, [[to.x, to.y]]);
    }
    out.car = { min: ct + prm.carAccess, drive: ct, park: prm.carAccess, km: ck, cost: carMoney, pts };

    const net = m.net, people = party(m, zo, zd, per, opts.purpose);
    const road = compareRoad(m, prm, P, zo, zd, ct, ck, people, per);
    let fareRule = m.fare;
    // 有分城计费的地图，跨城票价和道路通关时间也使用本期模型口径。
    if (CM.Juris?.on?.()) {
      const side = CM.Juris.nodes(m), a = CM.Juris.fareK(side[zo], y), b = CM.Juris.fareK(side[zd], y);
      const mult = side[zo] === side[zd] ? a : CM.Juris.open() ? Math.max(a, b) : a + b;
      if (side[zo] !== side[zd]) road.gtCar += CM.Juris.customs(y);
      fareRule = { ...m.fare, flat: m.fare.flat * mult, inc: (m.fare.inc || 0) * mult, cap: (m.fare.cap || 0) * mult };
    }
    out.walk = { min: road.walkT, km: ck };
    out.bike = road.wBike > 0 ? { min: road.bikeT, km: ck, pts: out.car.pts } : null;
    // 公交换乘是期望次数，候车含二次候车，换乘项只计换乘步行。路线复用街道走向作为示意。
    out.bus = { min: road.busT, walk: road.busWalk, wait: road.busWait, ride: road.busRide, xfer: road.busXfer,
      xfers: road.busTransfers, name: road.bus?.name || '', fare: road.bus?.fare || 0, pts: out.car.pts, est: true };
    const open = edgeCosts(m, net, P).open;
    const oL = access(g, from, zo, false, ck, open), dL = access(g, to, zd, true, ck, open);
    if (!open.some(Boolean)) out.why = '城市还没有运营中的地铁';
    else if (!oL.length) out.why = '起点附近没有可步行或接驳到达的运营车站';
    else if (!dL.length) out.why = '终点附近没有可步行或接驳到达的运营车站';
    else {
      let res = null, best = INF;
      // 分开搜索接驳起点，避免一条便宜却过度绕行的组合挡住另一条合规路径。
      for (const starts of oL[0].feed ? oL.map(a => [a]) : [oL]) {
        const a = starts[0].feed?.km || 0, ends = dL.filter(d => (d.feed?.km || 0) + a <= ck * 1.15);
        if (!ends.length) continue;
        const path = metroSearch(m, net, P, starts, ends); if (!path) continue;
        const score = path.gt + CM.Model.fareMinAt(fareRule, path.km, y, prm.vot) + 1.2 * (a + (path.d.feed?.km || 0));
        if (score < best) { best = score; res = path; res.geom = !!opts.geom; res.zo = zo; res.zd = zd; }
      }
      if (!res) out.why = !oL[0]?.feed && !dL[0]?.feed && oL.some(function (a) { return dL.some(function (b) { return b.s === a.s; }); }) ? '两地离同一座车站都很近，步行更快' : '附近的车站之间没有连通的线路';
      else {
        const legs = metroLegs(g, net, res, from, to), sum = function (k) { return legs.reduce(function (a, l) { return a + (l.k === k ? l.min : 0); }, 0); };
        const fare = CM.Model.fareAt(fareRule, res.km), walkMin = sum('walk'), xferMin = sum('xfer');
        out.metro = { legs: legs, walk: walkMin, feed: sum('feed'), wait: sum('wait'), delay: sum('delay'), ride: sum('ride'), xfer: xferMin, fare: fare, km: res.km,
          xfers: legs.filter(function (l) { return l.k === 'ride'; }).length - 1, min: legs.reduce(function (a, l) { return a + l.min; }, 0), from: net.C.stations[res.o.s].name, to: net.C.stations[res.d.s].name };
        if(net.relays && legs.some(l=>l.relay))out.metro.localSaving=localSaving(net,res);
        out.share = zo === zd ? 0 : metroShare(m, res, road.gtCar, ck, per, fareRule, people, out.metro);
      }
    }
    const metro = out.share ?? 0, a = (1 - metro) * (1 - road.sB) * (1 - road.alt) * road.norm;
    out.modeShares = { metro, walk: road.wWalk * a, bike: road.wBike * a, bus: road.wBus * a, car: road.wDrive * a,
      background: (1 - metro) * (road.sB + (1 - road.sB) * road.alt) };
    out.best = J.fastest(out);
    return out;
  };
  // 导航和市民主页共用同一套可选方式与排序。家里没有车的市民排除驾车。
  J.fastest = function (plan, noCar) {
    let best = null, time = Infinity;
    for (const mode of ['metro', 'bus', 'car', 'bike', 'walk']) {
      const min = plan[mode]?.min;
      if (!(min > 0 && min < time) || (mode === 'walk' && min > 90) || (mode === 'car' && noCar)) continue;
      best = mode; time = min;
    }
    return best;
  };
  J.compare = J.plan;
  J.modeName = { bike: '骑行', metro: '地铁', bus: '公交', car: '开车', walk: '步行' };
  J.fmtMin = function (v) { v = Math.max(0, v); return v < 1 ? '不到 1' : String(Math.round(v)); };

  // 小地图独立于主地图的显卡与位图任务。先绘制全城底色，之后只补可见区域。
  const tileCache = new WeakMap();
  function tilesFor(R, city) {
    const key = [city.version, city.roadVersion, city.terrainVer, city.lockVer, !!city.unlockAll, R.themeName, R.realisticCity].join('|');
    let cache = tileCache.get(city);
    if (cache?.key === key) return cache;
    const base = document.createElement('canvas'), G = R.surfaceTheme().ground, LU = CM.LU;
    base.width = 2 * city.W; base.height = 2 * city.H;
    const ctx = base.getContext('2d');
    ctx.scale(2, 2);
    ctx.fillStyle = G.land; ctx.fillRect(0, 0, city.W, city.H);
    const colors = { [LU.WATER]: G.water, [LU.HILL]: G.hill[0], [LU.PARK]: G.park, [LU.AIRPORT]: G.airport };
    for (let i = 0; i < city.N; i++) {
      const color = colors[city.lu[i]] || (city.street[i] ? G.urban[0] : G.farm[0]);
      ctx.fillStyle = color; ctx.fillRect(i % city.W, Math.floor(i / city.W), 1, 1);
    }
    // 首帧直接给出已通车的主干道，避免低帧率设备等待细节时只有几块水面。
    ctx.beginPath();
    for (const {g, p} of city.roadWays || []) {
      if (!city.roadsBuilt[g] || city.roadGroups[g].cls < 3) continue;
      ctx.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i+1]);
    }
    ctx.strokeStyle = R.surfaceTheme().road.artCase; ctx.lineWidth = .56; ctx.stroke();
    // 详情瓦片到达前，首帧也显示当前锁区，水面仍按岸线留白。
    if (city.buildArea) {
      const mask = city.lockState().mask;
      ctx.fillStyle = R.surfaceTheme().lockFill;
      for (let c = 0; c < city.N; c++) {
        if (!mask[c]) continue;
        const start = c;
        while ((c + 1) % city.W && mask[c + 1]) c++;
        ctx.fillRect(start % city.W, Math.floor(start / city.W), c - start + 1, 1);
      }
    }
    cache = { key, base, tiles: new Map() };
    tileCache.set(city, cache);
    return cache;
  }
  function renderTile(R, q) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(q.w * q.lvl); cv.height = Math.ceil(q.h * q.lvl);
    const c = cv.getContext('2d');
    c.setTransform(q.lvl, 0, 0, q.lvl, -q.x * q.lvl, -q.y * q.lvl);
    try {
      R.drawGround(c, q.x, q.y, q.x + q.w, q.y + q.h, q.lvl);
      return cv;
    } catch (e) {
      // 保留底图。失败的分块在本版城市数据内不反复排队。
      return null;
    }
  }

  // ======================== 小地图 ========================
  // 总览底图（与城市地图同一套地面）+ 线网 + 路线与标记；拖动平移、滚轮缩放、单击选点（onPick），可选一个沿路线循环移动的小点
  J.mapView = function (g, opts) {
    opts = opts || {};
    const R = CM.R, city = g.city, W = city.W, H = city.H;
    const wrap = h('div', { class: 'jm' + (opts.cls ? ' ' + opts.cls : '') }), cv = h('canvas', { class: 'jm-cv' });
    const zin = h('button', { class: 'jm-z', 'aria-label': '放大', onclick: function () { zoom(1.4); } }, CM.icon('plus', 14));
    const zout = h('button', { class: 'jm-z', 'aria-label': '缩小', onclick: function () { zoom(1 / 1.4); } }, CM.icon('minus', 14));
    const zfit = h('button', { class: 'jm-z', 'aria-label': '看全路线', onclick: function () { fit(true, true); } }, CM.icon('expand', 14));
    wrap.append(cv, h('div', { class: 'jm-zs' }, zin, zout, zfit));
    const hint = h('div', { class: 'jm-hint' });
    const setHint = text => { hint.textContent = text || ''; if (text) wrap.appendChild(hint); else hint.remove(); };
    setHint(opts.hint);
    const st = { cx: W / 2, cy: H / 2, s: 2, route: null, pins: [], anim: null, raf: 0, alive: true };
    const keep = opts.state || null;   // 导航页重绘时沿用原来的平移缩放
    if (keep && keep.s) { st.cx = keep.cx; st.cy = keep.cy; st.s = keep.s; st.restored = true; }
    let cw = 0, chh = 0, dpr = 1;
    let fitted = !st.restored;
    const night = function () { return document.documentElement.dataset.theme === 'dark'; };
    const toS = function (x, y) { return [(x - st.cx) * st.s + cw / 2, (y - st.cy) * st.s + chh / 2]; };
    const toW = function (sx, sy) { return [(sx - cw / 2) / st.s + st.cx, (sy - chh / 2) / st.s + st.cy]; };
    const sMin = function () { return Math.max(0.5, Math.min(cw / W, chh / H) * 0.9); };
    const clampView = function () {
      st.s = U.clamp(st.s, sMin(), 40);
      const dx = Math.min(W / 2, cw / (2 * st.s)), dy = Math.min(H / 2, chh / (2 * st.s));
      st.cx = U.clamp(st.cx, dx, W - dx); st.cy = U.clamp(st.cy, dy, H - dy);
    };
    const line = function (ctx, pts, close) { ctx.beginPath(); for (let i = 0; i < pts.length; i++) { const p = toS(pts[i][0], pts[i][1]); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); } if (close) ctx.closePath(); };
    const routePts = function () {
      const r = st.route; if (!r) return null;
      const all = []; for (const L of r.legs || []) if (L.pts && L.pts.length > 1) addPts(all, L.pts);
      return all.length > 1 ? all : null;
    };
    const draw = function () {
      if (!st.alive) return;
      const ctx = cv.getContext('2d'), dk = night(), fam = st.fam || (st.fam = getComputedStyle(document.body).fontFamily || 'sans-serif');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = dk ? '#16202e' : '#dfe8f0'; ctx.fillRect(0, 0, cw, chh);
      // 只在视口内请求细节。按屏幕像素分块，保证整屏瓦片能同时留在缓存里。
      st.need = null;
      if (R && R.game === g) {
        const cache = tilesFor(R, city), tiles = cache.tiles;
        const p = toS(0, 0);
        ctx.drawImage(cache.base, p[0], p[1], W * st.s, H * st.s);
        const want = st.s * dpr, lvl = want <= 4.5 ? 4 : want <= 9 ? 8 : want <= 18 ? 16 : 32;
        let span = 256 / lvl;
        const a = toW(0, 0), z = toW(cw, chh), need = [];
        const nx = Math.min(W, z[0]) - Math.max(0, a[0]), ny = Math.min(H, z[1]) - Math.max(0, a[1]);
        while ((Math.ceil(nx / span) + 1) * (Math.ceil(ny / span) + 1) > 80) span *= 2;
        const ready = [];
        for (let y = Math.max(0, Math.floor(a[1] / span) * span); y < Math.min(H, z[1]); y += span) {
          for (let x = Math.max(0, Math.floor(a[0] / span) * span); x < Math.min(W, z[0]); x += span) {
            const key = [lvl, span, x, y].join(':');
            if (tiles.has(key)) {
              const t = tiles.get(key);
              tiles.delete(key); tiles.set(key, t);
              if (t) ready.push(t);
            } else need.push({ key, lvl, x, y, w: Math.min(span, W - x), h: Math.min(span, H - y),
              d: Math.hypot(x + span / 2 - st.cx, y + span / 2 - st.cy) });
          }
        }
        const paint = t => {
          const p = toS(t.x, t.y), end = toS(t.x + t.w, t.y + t.h);
          const x = Math.round(p[0] * dpr), y = Math.round(p[1] * dpr);
          ctx.drawImage(t.cv, x / dpr, y / dpr, (Math.round(end[0] * dpr) - x) / dpr, (Math.round(end[1] * dpr) - y) / dpr);
        };
        // 缩放过程中沿用已有图块，等镜头稳定再生成下一档细节。
        if (need.length) {
          for (const t of tiles.values()) if (t && t.lvl !== lvl && t.x < z[0] && t.y < z[1] && t.x + t.w > a[0] && t.y + t.h > a[1]) paint(t);
          if (!st.tw) st.need = { tiles, list: need.sort((p, q) => p.d - q.d) };
        }
        // 全城总览一次换上完整细节，避免初次显示时闪烁棋盘状色块。
        if (lvl > 4 || !need.length) for (const t of ready) paint(t);
      }
      // 地名（推近后，避开彼此重叠）：帮助认出是哪一片
      if (st.s >= 4) {
        const boxes = [], P = CM.DATA.places || [], cap = st.s >= 12 ? 70 : 40;
        ctx.font = '500 11px ' + fam; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; let n = 0;
        for (const pl of P) {
          if (n >= cap) break;
          const p = toS(pl[1], pl[2]); if (p[0] < 10 || p[1] < 10 || p[0] > cw - 10 || p[1] > chh - 10) continue;
          const w = ctx.measureText(pl[0]).width + 6, bx = [p[0] - w / 2, p[1] - 8, p[0] + w / 2, p[1] + 8];
          if (boxes.some(function (q) { return bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1]; })) continue;
          boxes.push(bx); n++;
          ctx.lineWidth = 3; ctx.strokeStyle = dk ? 'rgba(10,16,26,.8)' : 'rgba(255,255,255,.85)'; ctx.strokeText(pl[0], p[0], p[1]);
          ctx.fillStyle = dk ? 'rgba(203,213,225,.9)' : 'rgba(71,85,105,.95)'; ctx.fillText(pl[0], p[0], p[1]);
        }
      }
      // 线网
      const C = g.model && g.model.net ? g.model.net.C : null;
      if (C) {
        const lw = U.clamp(st.s * 0.22, 1.6, 5), fade = st.route ? 0.45 : 0.95;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        C.segs.forEach(function (cs) {
          const L = g.net.lines[cs.seg.line]; if (!L || !cs.g || !cs.g.pts) return;
          line(ctx, cs.g.pts); ctx.globalAlpha = fade; ctx.strokeStyle = L.color; ctx.lineWidth = lw; ctx.stroke();
        });
        ctx.globalAlpha = 1;
        if (st.s >= 3) {
          const rr = U.clamp(st.s * 0.18, 2, 4.5);
          C.stations.forEach(function (s, k) { if (!C.serviced[k]) return; const p = toS(s.x, s.y); if (p[0] < -10 || p[1] < -10 || p[0] > cw + 10 || p[1] > chh + 10) return; ctx.beginPath(); ctx.arc(p[0], p[1], rr, 0, Math.PI * 2); ctx.fillStyle = dk ? '#1c2636' : '#fff'; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = dk ? '#cfd8e3' : '#4a5568'; ctx.stroke(); });
        }
        if (st.s >= 9) {
          ctx.font = '600 11px ' + fam; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          C.stations.forEach(function (s, k) { if (!C.serviced[k]) return; const p = toS(s.x, s.y); if (p[0] < 0 || p[1] < 0 || p[0] > cw || p[1] > chh) return; ctx.lineWidth = 3; ctx.strokeStyle = dk ? 'rgba(10,16,26,.85)' : 'rgba(255,255,255,.9)'; ctx.strokeText(s.name, p[0] + 6, p[1]); ctx.fillStyle = dk ? '#e5ebf2' : '#2d3748'; ctx.fillText(s.name, p[0] + 6, p[1]); });
        }
      }
      // 路线
      const rt = st.route;
      if (rt) {
        if (rt.car && rt.car.pts && rt.showCar) { line(ctx, rt.car.pts); ctx.setLineDash([]); ctx.strokeStyle = dk ? 'rgba(160,180,210,.75)' : 'rgba(90,110,140,.7)'; ctx.lineWidth = 3; ctx.stroke(); }
        for (const L of rt.legs || []) {
          if (!L.pts || L.pts.length < 2) continue;
          line(ctx, L.pts);
          if (L.k === 'ride') { ctx.setLineDash([]); ctx.strokeStyle = dk ? '#0b1220' : '#fff'; ctx.lineWidth = U.clamp(st.s * 0.5, 5, 10); ctx.stroke(); ctx.strokeStyle = L.color; ctx.lineWidth = U.clamp(st.s * 0.34, 3, 7); ctx.stroke(); }
          else if (L.k === 'feed') { ctx.setLineDash([7, 3]); ctx.strokeStyle = '#e68a22'; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]); }
          else if (L.k === 'car') { ctx.setLineDash([]); ctx.strokeStyle = dk ? '#0b1220' : '#fff'; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = dk ? '#9fb3cf' : '#5b6f8c'; ctx.lineWidth = 3.4; ctx.stroke(); }
          else { ctx.setLineDash([4, 4]); ctx.strokeStyle = dk ? '#e2e8f0' : '#334155'; ctx.lineWidth = 2.4; ctx.stroke(); ctx.setLineDash([]); }
        }
        // 换乘与上下车的车站
        for (const L of rt.legs || []) if (L.k === 'ride' && L.pts && L.pts.length) for (const q of [L.pts[0], L.pts[L.pts.length - 1]]) { const p = toS(q[0], q[1]); ctx.beginPath(); ctx.arc(p[0], p[1], 4.5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2.2; ctx.strokeStyle = L.color; ctx.stroke(); }
      }
      // 标记
      for (const pn of st.pins) {
        const p = toS(pn.x, pn.y), col = pn.color || '#1e6fd9';
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.bezierCurveTo(p[0] - 9, p[1] - 12, p[0] - 9, p[1] - 24, p[0], p[1] - 24); ctx.bezierCurveTo(p[0] + 9, p[1] - 24, p[0] + 9, p[1] - 12, p[0], p[1]);
        ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(pn.ch || '', p[0], p[1] - 16.5);
        if (pn.label) { ctx.font = '600 11.5px ' + fam; ctx.textAlign = 'left'; ctx.lineWidth = 3.2; ctx.strokeStyle = dk ? 'rgba(10,16,26,.9)' : 'rgba(255,255,255,.95)'; ctx.strokeText(pn.label, p[0] + 11, p[1] - 16); ctx.fillStyle = dk ? '#f1f5f9' : '#1a202c'; ctx.fillText(pn.label, p[0] + 11, p[1] - 16); }
      }
      // 沿路线移动的小点（市民主页：他每天就这样走）
      if (keep) { keep.cx = st.cx; keep.cy = st.cy; keep.s = st.s; }
      if (st.anim && st.anim.pts) {
        const A = st.anim, tot = A.cum[A.cum.length - 1], d = ((performance.now() - A.t0) / 1000 * A.speed) % (tot * 1.15);
        const dd = Math.min(d, tot); let i = 1; while (i < A.cum.length - 1 && A.cum[i] < dd) i++;
        const a = A.pts[i - 1], bq = A.pts[i], f = (dd - A.cum[i - 1]) / Math.max(1e-9, A.cum[i] - A.cum[i - 1]), p = toS(a[0] + (bq[0] - a[0]) * f, a[1] + (bq[1] - a[1]) * f);
        ctx.beginPath(); ctx.arc(p[0], p[1], 8, 0, Math.PI * 2); ctx.fillStyle = 'rgba(30,111,217,.22)'; ctx.fill();
        ctx.beginPath(); ctx.arc(p[0], p[1], 4.5, 0, Math.PI * 2); ctx.fillStyle = A.color || '#1e6fd9'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
      }
    };
    const loop = function () {
      st.raf = 0; if (!st.alive || !wrap.isConnected) { if (!wrap.isConnected && st.started) st.alive = false; return; } st.started = true;
      if (!cv.offsetWidth || !cv.offsetHeight) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (cw !== cv.offsetWidth || chh !== cv.offsetHeight || dpr !== ratio) {
        cw = cv.offsetWidth; chh = cv.offsetHeight; dpr = ratio;
        cv.width = Math.round(cw * dpr); cv.height = Math.round(chh * dpr);
        st.need = null;
        if (fitted && !st.tw) fit(true); else clampView();
      }
      // 只在静止时分帧补图，不阻塞缩放或拖动。
      const N = st.need;
      if (N && R.game === g && !st.tw && !wrap.classList.contains('grabbing')) {
        const t0 = performance.now();
        while (N.list.length && performance.now() - t0 < 6) {
          const q = N.list.shift();
          if (N.tiles.has(q.key)) continue;
          q.cv = renderTile(R, q);
          N.tiles.set(q.key, q.cv ? q : null);
          if (N.tiles.size > 80) N.tiles.delete(N.tiles.keys().next().value);
        }
      }
      // 平滑缩放（v3.4 玩家反馈）：每帧向目标比例靠拢（对数插值，约 0.25 秒），有锚点时锚点下的地点保持不动，没有锚点时中心一起移过去
      if (st.tw) {
        const T = st.tw, now = performance.now(), dt = st.twLast ? Math.min(50, now - st.twLast) : 16.7; st.twLast = now;
        T.s = U.clamp(T.s, sMin(), 40);
        const k = 1 - Math.pow(0.8, dt / 16.7), ls = Math.log(st.s), lt = Math.log(T.s), ns = Math.abs(lt - ls) < 0.003 ? T.s : Math.exp(ls + (lt - ls) * k);
        st.s = ns;
        if (T.ax != null) { st.cx = T.wx - (T.ax - cw / 2) / ns; st.cy = T.wy - (T.ay - chh / 2) / ns; }
        else { st.cx += (T.cx - st.cx) * k; st.cy += (T.cy - st.cy) * k; }
        clampView();
        if (ns === T.s && (T.ax != null || Math.hypot(T.cx - st.cx, T.cy - st.cy) * ns < 0.5 || now - T.start > 550)) { if (T.ax == null) { st.cx = T.cx; st.cy = T.cy; clampView(); } st.tw = null; st.twLast = 0; }
      }
      draw();
      if (st.anim || st.tw || (st.need && !wrap.classList.contains('grabbing'))) redraw();
    };
    const redraw = function () { if (st.alive && !st.raf) st.raf = requestAnimationFrame(loop); };
    // 缩放只改目标（连续滚动时在目标上累加），由 loop 逐帧靠拢
    const zoom = function (f, sx, sy) {
      fitted = false;
      if (sx == null) { sx = cw / 2; sy = chh / 2; }
      const w0 = toW(sx, sy), base = st.tw ? st.tw.s : st.s;
      st.tw = { s: U.clamp(base * f, sMin(), 40), wx: w0[0], wy: w0[1], ax: sx, ay: sy }; st.twLast = 0; redraw();
    };
    const glide = function (s, cx, cy) { st.tw = { start: performance.now(), s: U.clamp(s, sMin(), 40), cx: U.clamp(cx, 0, W), cy: U.clamp(cy, 0, H) }; st.twLast = 0; redraw(); };
    const fit = function (force, smooth) {
      fitted = true;
      if (!cw || !chh) return;
      if (!smooth) st.tw = null;
      const pts = [];
      for (const p of st.pins) pts.push([p.x, p.y]);
      const rp = routePts(); if (rp) for (const p of rp) pts.push(p);
      if (!pts.length) { if (force) { if (smooth) { glide(0, W / 2, H / 2); return; } st.cx = W / 2; st.cy = H / 2; st.s = 0; clampView(); } redraw(); return; }
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      const s1 = Math.min((cw - 70) / Math.max(4, x1 - x0), (chh - 80) / Math.max(4, y1 - y0)), cx1 = (x0 + x1) / 2, cy1 = (y0 + y1) / 2 - 1.5 / Math.max(1, s1);
      if (smooth) { glide(s1, cx1, cy1); return; }
      st.cx = cx1; st.cy = cy1; st.s = s1; clampView(); redraw();
    };
    // 单指拖动或选点，两指缩放。
    const pointers = new Map();
    let drag = null, pinch = null;
    const distance = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const mid = function (a, b) {
      const r = cv.getBoundingClientRect();
      return [(a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top];
    };
    cv.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || pointers.size >= 2) return;
      st.tw = null; fitted = false;
      pointers.set(e.pointerId, e);
      try { cv.setPointerCapture(e.pointerId); } catch (er) { /* 不支持 */ }
      if (pointers.size === 1) { drag = { x: e.clientX, y: e.clientY, cx: st.cx, cy: st.cy, moved: false }; return; }
      const [a, b] = pointers.values();
      pinch = { at: toW(...mid(a, b)), distance: Math.max(1, distance(a, b)), scale: st.s };
      drag = null;
    });
    cv.addEventListener('pointermove', function (e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, e);
      if (pinch) {
        const [a, b] = pointers.values(), [x, y] = mid(a, b);
        st.s = U.clamp(pinch.scale * distance(a, b) / pinch.distance, sMin(), 40);
        st.cx = pinch.at[0] - (x - cw / 2) / st.s;
        st.cy = pinch.at[1] - (y - chh / 2) / st.s;
      } else {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true; st.cx = drag.cx - dx / st.s; st.cy = drag.cy - dy / st.s;
      }
      wrap.classList.add('grabbing'); clampView(); redraw();
    });
    const finishPointer = function (e) {
      if (!pointers.delete(e.pointerId)) return;
      if (pinch) {
        const a = pointers.values().next().value;
        pinch = null; drag = a ? { x: a.clientX, y: a.clientY, cx: st.cx, cy: st.cy, moved: true } : null;
        return;
      }
      const d = drag; drag = null; wrap.classList.remove('grabbing'); redraw();
      if (d && !d.moved && e.type === 'pointerup' && opts.onPick) {
        const r = cv.getBoundingClientRect(), [x, y] = toW(e.clientX - r.left, e.clientY - r.top);
        if (x >= 0 && y >= 0 && x < W && y < H) opts.onPick({ x: x, y: y });
      }
    };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(event, finishPointer);
    cv.addEventListener('wheel', function (e) { e.preventDefault(); const r = cv.getBoundingClientRect(); zoom(Math.pow(1.0015, -e.deltaY), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(redraw);
    if (ro) ro.observe(wrap);
    const api = {
      el: wrap, setHint,
      setPins: function (pins) { st.pins = pins || []; redraw(); },
      setRoute: function (route, animate) {
        st.route = route || null;
        const pts = animate && routePts(), cum = pts && U.cumLen(pts), length = cum && cum[cum.length - 1];
        st.anim = length > 0 ? { pts, cum, t0: performance.now(), speed: Math.max(6, length / 6), color: animate.color } : null;
        redraw();
      },
      fit: fit, redraw: redraw,
      center: function (x, y, s, smooth) { fitted = false; if (smooth) { glide(s || st.s, x, y); return; } st.cx = x; st.cy = y; if (s) st.s = s; clampView(); redraw(); },
      destroy: function () { st.alive = false; if (ro) ro.disconnect(); if (st.raf) cancelAnimationFrame(st.raf); },
    };
    redraw();
    return api;
  };

  // 在城市地图上高亮一条行程（关闭地铁圈后）：路线各段、起终点标记，镜头飞到能看全路线
  J.showOnMap = function (ui, route, pins, title) {
    const R = ui && ui.R; if (!R || !route) return;
    const legs = (route.legs || []).filter(function (L) { return L.pts && L.pts.length > 1; }).map(function (L) { return { k: L.k, mode: L.mode, color: L.color, pts: L.pts }; });
    if (!legs.length && route.car && route.car.pts) legs.push({ k: 'car', pts: route.car.pts });
    const all = []; for (const L of legs) for (const p of L.pts) all.push(p); for (const p of pins || []) all.push([p.x, p.y]);
    if (!all.length) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of all) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    R.setHighlight({ kind: 'trip', legs: legs, pins: pins || [], dur: 25, label: title || '', lx: (x0 + x1) / 2, ly: y0 });
    const span = Math.max(4, x1 - x0, (y1 - y0) * (R.w / Math.max(1, R.h)));
    if (ui.flyTo) ui.flyTo((x0 + x1) / 2, (y0 + y1) / 2, U.clamp(R.w / span * 0.7, 4, 40));
  };
})(window.CM);
