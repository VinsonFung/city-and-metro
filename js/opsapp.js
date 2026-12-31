'use strict';
// 地铁芯（v2.5）：右下角满意度左边的线网管理系统，与「地铁圈」相呼应。集中管理全部线路与车站（基本信息、改名改色、运行速度与交路、列车运营、
// 站台规模、车站商业、装修），列车与过载提醒也在这里；绘线、建站仍在地图上完成。改动沿用原有规则：名称颜色立即生效，建设类进入草案。
// 过载提醒：线路或车站连续两个月明显过载时，在入口上方出现一张小卡片，可以自动处理或定位后手动处理；不打断游戏，也不连续弹出。
(function (CM) {
  const U = CM.U, CFG = CM.CFG, h = U.h, M = CM.Metro, AX = CM.Accessibility;
  const ic = function (n, s) { return CM.icon(n, s); };
  const sfx = function (n) { if (CM.Sound) CM.Sound.play(n); };
  // 大型站的下一级只在超大型解锁后才有（v2.7）
  const sizeNext = { S: 'M', M: 'L', get L() { const g = CM.game; return g && CM.Metro.xlUnlocked(g.clock.y) ? 'XL' : undefined; } };

  // ======================== 过载提醒 ========================
  const A = CM.OpsAlerts = {};
  const stationLoadName = o => {
    const en=CM.I18n?.get?.()==='en';
    if(!o)return en?'Peak':'高峰';
    if(o.kind==='facility'||o.kind==='exit')return CM.StationFlow.localName(o);
    return (en?{gate:'Entry/exit',xfer:'Transfer',plat:'Platform'}:{gate:'进出站',xfer:'换乘',plat:'站台'})[o.kind];
  };
  const LIMIT = { warn: 1.1, bad: 1.4 }, STREAK = 2, POP_GAP = 3, SNOOZE = 12, AFTER_FIX = 6;   // 满载或负荷阈值、持续月数、两次弹出的最短间隔（月）、点「×」与处理后的静默月数
  const note = function (g) { return g.opsNote || (g.opsNote = { streak: {}, snooze: {}, lastPop: 0 }); };
  // 当前过载的线路与车站（工作日早高峰已发布结果），按严重程度排序
  A.scan = function (g) {
    const m = g.model, net = m.net; if (!net || !net.R || !m.trafficReady() || !CM.Tasks) return [];
    const out = [], C = net.C;
    for (const x of CM.Tasks.crowdOf(g)) {
      const L = g.net.lines[x.lid]; if (!L || x.lf < LIMIT.warn) continue;
      const a = C.stations[x.a], b = C.stations[x.b];
      out.push({ key: 'l:' + x.lid, kind: 'line', id: x.lid, value: x.lf, level: x.lf >= LIMIT.bad ? 'bad' : 'warn', name: L.name, what: '早高峰满载 ' + U.fmtPct(x.lf, 0), title: L.name + ' 早高峰满载 ' + U.fmtPct(x.lf, 0), sub: a && b ? '最拥挤：' + a.name + '—' + b.name : '' });
    }
    const sd = m.stDailyWk || m.stDaily;
    if (sd && !m.dailyStale) C.stations.forEach(function (s, i) {
      if (!C.serviced[i] || i >= sd.peak.length) return;
      const r = CM.Model.stRatio(sd, i, C); if (r < LIMIT.warn) return;
      const wk = CM.Model.stBottleneck(sd, i, C)?.worst, label=stationLoadName(wk), en=CM.I18n?.get?.()==='en';
      const what=label+(en?' load ':'负荷 ')+U.fmtPct(r,0);
      const sub=(wk?label+' '+U.fmtInt(wk.peak)+' / '+U.fmtInt(wk.cap):U.fmtInt(sd.peak[i]))+(en?' trips/h':' 人次/时');
      out.push({ key: 's:' + s.id, kind: 'station', id: s.id, value: r, level: r >= LIMIT.bad ? 'bad' : 'warn', name: s.name, what, title: s.name + ' · ' + what, sub });
    });
    return out.sort(function (a, b) { return b.value - a.value; });
  };
  // 已持续过载、未被静默的项目（入口角标与 App 的提醒页）
  A.active = function (g) {
    const n = note(g), ym = g.ym();
    return A.scan(g).filter(function (x) { return (n.streak[x.key] || 0) >= STREAK && !(n.snooze[x.key] > ym); });
  };
  // 每月一次（当月交通结果发布后）：更新持续月数，在界面空闲时提示最严重的过载。
  A.monthly = function (g, ui) {
    if (g.tutorial) return;
    const n = note(g), ym = g.ym();
    if (n.ym === ym) { ui.updateOpsDock(); return; }   // 读档后同一个月不重复计数
    n.ym = ym;
    const now = A.scan(g), cur = {};
    for (const x of now) cur[x.key] = (n.streak[x.key] || 0) + 1;
    n.streak = cur;
    ui.updateOpsDock();
    if (ui.blocking() || ui.opsApp || ui.voApp || CM.Settings.get('opsPop') === false || ym - (n.lastPop || 0) < POP_GAP) return;
    const list = A.active(g); if (!list.length) return;
    n.lastPop = ym;
    ui.showOpsPop(list[0]);
  };
  // 自动处理方案（只读）：线路先用车辆段闲置列车、再买车补足高峰所需；手动调度改回智能调度；频率到顶时升级限制编组的车站。
  // 车站升级一级。返回 { ok, steps, cost, text }，不能自动解决时 ok 为 false 并说明原因
  A.plan = function (g, x) {
    const F = CM.Fleet, y = g.clock.y, steps = [];
    let cost = 0;
    // v3.7：站厅（进出站、换乘）与站台（长度、形式）分开处理，按最紧的一项
    const hall = function (s) { const nx = sizeNext[s.size]; return nx ? (M.stationCost(s.type, nx, y, M.platLen(s)) - M.stationCost(s.type, s.size, y, M.platLen(s))) * 1.2 : 0; };
    const PLN = { S: 'M', M: 'L' };
    const plat = function (s) { const nx = PLN[M.platLen(s)]; return nx ? (M.stationCost(s.type, s.size, y, nx) - M.stationCost(s.type, s.size, y, M.platLen(s))) * 1.2 : 0; };
    if (x.kind === 'station') {
      const s = (g.draft?.net||g.net).stations[x.id]; if (!s) return { ok: false, text: '车站已不存在' };
      const m = g.model, C = m.net && m.net.C, k = C ? C.sIndex.get(s.id) : undefined, bn = k !== undefined ? CM.Model.stBottleneck(m.stDailyWk || m.stDaily, k, C) : null, kind = bn ? bn.worst.kind : 'gate';
      // 过期提醒或设施局部排队不能靠自动扩站厅、加长首个站台处理。
      if (m.dailyStale || !bn) return {ok:false,text:CM.I18n?.get?.()==='en'?'Wait for updated traffic data.':'请等待车站客流更新。'};
      if (kind==='facility'||kind==='exit') return {ok:false,text:CM.StationFlow.localAdvice(bn.worst)};
      if (kind === 'plat') {
        if (PLN[M.platLen(s)]) return { ok: true, steps: [{ type: 'plat', ids: [s.id] }], cost: plat(s), text: '加长站台' };
        if(s.xp)return {ok:false,text:CM.I18n?.get?.()==='en'?'Keep the shared platform. Adjust the layout in Design station.':'同台换乘需保留双岛，建议在「设计车站」中调整布局'};
        if(s.design?.platforms?.some(q=>q.track==='passing'))return {ok:false,text:CM.I18n?.get?.()==='en'?'Keep the passing tracks. Run an express service or add a parallel line.':'越行站须保留双岛四线，可加开快车或增建平行线路分流'};
        if (s.design || !['island','side','spanish'].includes(M.platForm(s))) return {ok:false,text:CM.I18n?.get?.()==='en'?'Adjust the custom layout in Design station.':'请在「设计车站」中调整自定义站台，保留现有布局。'};
        if (M.platForm(s) !== 'spanish') return { ok: true, steps: [{ type: 'form', ids: [s.id] }], cost: M.stationCost(s.type, s.size, y, M.platLen(s)) * (0.1 + Math.max(0, M.pfCostK('spanish', s.type) - M.pfCostK(M.platForm(s), s.type))) * 1.2, text: '站台改为一岛两侧' };
        return { ok: false, text: '站台已最长、已是一岛两侧：需要分流，例如修平行线路' };
      }
      if (!sizeNext[s.size]) return { ok: false, text: (s.size === 'XL' ? '站厅已是超大型' : '站厅已是大型') + '：需要分流，例如修平行线路' + (kind === 'xfer' ? '或在附近另修换乘通道' : '') };
      cost = hall(s);
      return { ok: true, steps: [{ type: 'hall', ids: [s.id] }], cost: cost, text: '站厅扩为' + CFG.metro.sizeName[sizeNext[s.size]] };
    }
    const lid = x.id, L = g.net.lines[lid]; if (!L || !g.fleet) return { ok: false, text: '线路已不存在' };
    const o = g.fleet.ops[lid], info = F.lineInfo(g, lid) || [], parts = [];
    if (o && o.mode === 'manual') { steps.push({ type: 'auto', line: lid }); parts.push('改为智能调度'); }
    const idle = g.fleet.trains.filter(function (t) { return !t.line; });
    let moved = 0, bought = 0;
    for (const s of info) {
      let short = s.short ?? Math.max(0, s.peakNeed-s.avail); if (short <= 0) continue;
      const use = [], sys = s.rt.sys ?? M.sysId(L), need = s.rt.kmh > 80 ? s.rt.kmh : 0;
      for (let i = idle.length - 1; i >= 0 && short > 0; i--) {
        const t = idle[i], model = F.model(t.model);
        if (t.cars > s.rt.cars || model.kmh < need || !F.sysOk(g.mapId, model, sys)) continue;
        use.push(t.id); idle.splice(i, 1); short--;
      }
      if (use.length) { steps.push({ type: 'move', ids: use, line: lid, svc: s.id }); moved += use.length; }
      if (short > 0) {
        const m = F.purchaseFor(g, s.rt);
        if (!m) return { ok: false, text: '当前没有符合本线制式与速度要求的车型' };
        const cars = Math.min(s.rt.cars, m.max), each = F.price(g, m, cars, y);
        steps.push({ type: 'buy', line: lid, svc: s.id, model: m.id, cars: cars, n: short, name: F.shortOf(m) });
        cost += each * short; bought += short;
      }
    }
    if (moved) parts.push('调入闲置列车 ' + moved + ' 列');
    if (bought) parts.push('购买列车 ' + bought + ' 列');
    // 站台尚有余量或共线区间已过密时，先调整运营，避免无效的自动扩建。
    if (!moved && !bought) {
      if(info.some(s=>s.per?.[0]?.lf>1 && s.per[0].delay>0))
        return {ok:false,text:CM.I18n?.get?.()==='en'?'Shared tracks are congested. Adjust the timetable or run longer trains.':'共用轨道过密，建议调整交路班次或改用长编组。'};
      if(info.some(s=>s.per?.[0]?.lf>1 && s.units?.some(u=>u.cars<s.maxCars)))
        return {ok:false,text:CM.I18n?.get?.()==='en'?'Existing platforms fit longer trains. Reassign trains first.':'现有站台可停靠更长的列车，建议先调整配车。'};
      const C = g.compiled, rts = C.routes.filter(function (r) { return r.lineId === lid && !r.svc; }), SY = M.sysOf(L), CB = SY && SY.carsBySize || CFG.metro.carsBySize, top = CB.L || 8, min = rts.reduce(function (a, r) { return Math.min(a, r.cars); }, top);
      if (min < top) {
        const ids = []; for (const r of rts) if (r.cars === min) for (const sid of r.stIds) { const s = g.net.stations[sid]; if (s && CB[M.platLen(s,lid)] === min && ids.indexOf(sid) < 0) ids.push(sid); }
        for (const sid of ids) cost += plat(g.net.stations[sid]);
        steps.push({ type: 'plat', ids: ids, line:lid }); parts.push('加长 ' + ids.length + ' 座车站的站台以加长编组');
      }
    }
    if (!steps.length) return { ok: false, text: '发车频率与编组都到上限：需要分流，例如修平行线路或加开交路' };
    return { ok: true, steps: steps, cost: cost, text: parts.join('，') };
  };
  A.affordable = function (g, plan) { return g.econ.isFree() || g.econ.canAffordBuild(plan.cost); };
  // 执行方案；车站升级走建设流程：没有其他草案时直接确认，已有草案时并入草案由玩家确认
  A.run = function (g, ui, x) {
    const plan = A.plan(g, x), F = CM.Fleet; if (!plan.ok) return { error: plan.text };
    if (!A.affordable(g, plan)) return { error: '资金不足：需要约 ' + U.fmtMoney(plan.cost) };
    let drafted = false;
    for (const st of plan.steps) {
      if (st.type === 'auto') F.setMode(g, st.line, 'auto');
      else if (st.type === 'move') F.move(g, st.ids, st.line, st.svc);
      else if (st.type === 'buy') { const r = F.buy(g, st.line, st.svc, st.model, st.cars, st.n); if (r.error) return r; }
      else if (st.type === 'hall' || st.type === 'plat' || st.type === 'form' || st.type === 'upgrade') {
        const PLN = { S: 'M', M: 'L' };
        const had = !!g.draft, r = g.edit(function (n) { for (const id of st.ids) { const s = n.stations[id]; if (!s) continue; if (st.type === 'plat') { const pl=PLN[M.platLen(s,st.line)]; if(pl)M.setPlatLen(s,pl,st.line||s.design?.platforms[0]?.lid,n); } else if (st.type === 'form') { if(!s.xp&&!s.design&&['island','side'].includes(M.platForm(s)))s.pf='spanish'; } else if (sizeNext[s.size]) M.setHall(s, sizeNext[s.size]); } });
        if (r.error) return r;
        if (had) drafted = true;
        else { const c = g.canConfirm(); if (c.ok) g.confirmDraft(); else drafted = true; }
      }
    }
    const n = note(g); n.snooze[x.key] = g.ym() + AFTER_FIX; n.streak[x.key] = 0;
    g.logEvent({ tag: '运营', title: '自动处理：' + x.title, desc: plan.text + (plan.cost > 0.5 ? '，约 ' + U.fmtMoney(plan.cost) : '') + '。' });
    ui.markUnsaved(); ui.scheduleAutosave(); ui.updateOpsDock();
    return { ok: true, drafted: drafted, text: plan.text };
  };
  // 定位后手动处理：地图移到对象处，打开对应详情（线路进「列车运营」分页，车站进「概况」看拥挤诊断）
  A.locate = function (g, ui, x) {
    if (x.kind === 'station') { const s = g.net.stations[x.id]; if (!s) return; ui.flyTo(s.x, s.y); ui.openObj('station', x.id, 'info'); return; }
    const tp = M.lineTopo(g.net, x.id), ss = (tp.stations || []).map(function (sid) { return g.net.stations[sid]; }).filter(Boolean);
    if (ss.length) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const s of ss) { x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y); } ui.fitBox(x0 - 3, y0 - 3, x1 + 3, y1 + 3, 22); }
    ui.openObj('line', x.id, g.fleet ? 'ops' : 'info');
  };
  A.snooze = function (g, ui, x) { note(g).snooze[x.key] = g.ym() + SNOOZE; ui.markUnsaved(); ui.updateOpsDock(); };

  // ======================== 月度记录与改造效果 ========================
  // 只读模拟结果，不影响模拟。每月记下各线路、车站的指标（趋势图用）；线路或车站的配置变化时，把变化和改造前的指标记入改造记录，之后用当前指标对比
  const KEEP_L = 60, KEEP_S = 18, KEEP_LOG = 40;
  const trainCount = function (g) { const c = {}; if (g.fleet) for (const t of g.fleet.trains) if (t.line) c[t.line] = (c[t.line] || 0) + 1; return c; };
  const lineSig = function (g, lid, count) {
    const L = g.net.lines[lid], tp = M.lineTopo(g.net, lid); let km = 0;
    // 编译结果里已有区段几何（v2.6：以前每月为每条线重算一遍几何，线路多时一次要半秒）
    for (const sg of M.lineSegs(g.net, lid)) { const cs = g.compiled && g.compiled.segs.get(sg.id); km += (cs ? cs.g : M.segGeom(g.net, sg, g.city)).lenM / 1000; }
    return { v: M.lineKmh(L), sv: (L.svcs || []).length + tp.routes.length, tr: count[lid] || 0, st: (tp.stations || []).length, km: Math.round(km * 10) / 10 };
  };
  const stationSig = function (s) { return { z: s.size, t: s.tod || 0 }; };
  const diffSig = function (a, b) { const out = []; if (a) for (const k in b) if (a[k] !== b[k]) out.push([k, a[k], b[k]]); return out; };
  const tripOf = function (rt) { return rt && rt.legSec ? Math.round(Array.prototype.reduce.call(rt.legSec, function (a, v) { return a + v; }, 0) / 6) : 0; };   // 单程用时（0.1 分钟）
  // 线路当前指标：[日客运量, 高峰满载 %, 高峰间隔（0.1 分钟）, 单程用时（0.1 分钟）, 高峰运力（人次/时）]
  const lineNow = function (g) {
    const out = {}, stats = CM.Tasks.lineStats(g), crowd = new Map();
    for (const x of CM.Tasks.crowdOf(g)) crowd.set(x.lid, x.lf);
    for (const lid in g.net.lines) {
      const info = CM.Fleet && g.fleet ? (CM.Fleet.lineInfo(g, lid) || []) : [], main = info.find(function (x) { return !x.svc; }) || info[0], P = main && main.per && main.per[0], s = stats.get(lid);
      out[lid] = [Math.round(s ? s.riders : 0), Math.round((crowd.get(lid) || 0) * 100), P && P.f > 0 ? Math.round(600 / P.f) : 0, tripOf(main && main.rt), P ? Math.round(P.capH) : 0];
    }
    return out;
  };
  // 车站当前指标：[日客流, 高峰负荷 %]
  const stationNow = function (g) {
    const out = {}, C = g.model.net ? g.model.net.C : g.compiled, sd = g.model.dailyStale ? null : g.model.stDailyWk || g.model.stDaily; if (!sd) return out;
    for (const sid in g.net.stations) { const k = C.sIndex.get(sid); if (k !== undefined && k < sd.peak.length) out[sid] = [Math.round(sd.inn[k] + sd.out[k] + sd.xfer[k]), Math.round(CM.Model.stRatio(sd, k, C) * 100)]; }
    return out;
  };
  // 每月一次（当月交通结果可用时）
  A.record = function (g) {
    if (!CM.Tasks || !g.model.trafficReady()) return;
    const n = note(g), ym = g.ym(); if (n.recYm === ym) return; n.recYm = ym;
    const T = n.trend || (n.trend = { l: {}, s: {} }), S = n.sig || (n.sig = { l: {}, s: {} }), log = n.log || (n.log = []), count = trainCount(g), lm = lineNow(g), sm = stationNow(g);
    const put = function (k, id, sig, vals, keep) {
      const arr = T[k][id] || (T[k][id] = []), ch = diffSig(S[k][id], sig);
      if (ch.length && arr.length) log.push({ ym: ym, k: k, id: id, ch: ch, b: arr[arr.length - 1] });
      S[k][id] = sig; arr.push([ym].concat(vals));
      if (arr.length > keep) arr.shift();
    };
    M.withSegIndex([g.net], function () { for (const lid in g.net.lines) put('l', lid, lineSig(g, lid, count), lm[lid] || [0, 0, 0, 0, 0], KEEP_L); });
    for (const sid in g.net.stations) if (!g.net.stations[sid].v) put('s', sid, stationSig(g.net.stations[sid]), sm[sid] || [0, 0], KEEP_S);
    for (const k of ['l', 's']) { const live = k === 'l' ? g.net.lines : g.net.stations; for (const id in T[k]) if (!live[id]) { delete T[k][id]; delete S[k][id]; } }
    while (log.length > KEEP_LOG) log.shift();
  };
  // 线路重组（玩家反馈：贯通、拆开后地铁芯的趋势和改造效果对不上）：区段改归别的线路后，旧的月度记录不能再直接比较。
  // 贯通：被并线路的历史按月合计到保留线路（日客运量相加，满载取较大值），并记一条贯通记录；拆开、拆出支线：相关线路的历史从此重新开始。
  // 这些线路之前的改造记录都不再有可比性，一并作废。只改显示用的记录，不影响模拟
  A.restructure = function (g, off) {
    const n = note(g), T = n.trend, S = n.sig, net = g.net; if (!T || !S) return;
    const moved = new Map();
    for (const id in net.segments) { const o = off.segments[id], s = net.segments[id]; if (!o || o.line === s.line) continue; if (!moved.has(o.line)) moved.set(o.line, new Set()); moved.get(o.line).add(s.line); }
    if (!moved.size) return;
    const merges = [], resets = new Set();
    moved.forEach(function (tos, from) {
      const to = tos.size === 1 ? Array.from(tos)[0] : null;
      if (!net.lines[from] && to && off.lines[to] && net.lines[to]) merges.push([from, to]);
      else { resets.add(from); tos.forEach(function (t) { resets.add(t); }); }
    });
    const touched = new Set(resets); for (const m of merges) { touched.add(m[0]); touched.add(m[1]); }
    n.log = (n.log || []).filter(function (e) { return !(e.k === 'l' && touched.has(e.id)); });
    const count = trainCount(g), ym = g.ym();
    for (const m of merges) {
      const from = m[0], to = m[1]; if (resets.has(to)) continue;
      const by = new Map(); for (const r of T.l[to] || []) by.set(r[0], r.slice());
      for (const r of T.l[from] || []) { const a = by.get(r[0]); if (a) { a[1] += r[1]; a[2] = Math.max(a[2], r[2]); } else by.set(r[0], r.slice()); }
      const rows = Array.from(by.values()).sort(function (a, b) { return a[0] - b[0]; }).slice(-KEEP_L), last = rows[rows.length - 1];
      T.l[to] = rows; delete T.l[from]; delete S.l[from];
      if (last) n.log.push({ ym: ym, k: 'l', id: to, ch: [['mg', off.lines[from].name]], b: last, rs: 1 });
      S.l[to] = lineSig(g, to, count);
    }
    resets.forEach(function (id) { delete T.l[id]; delete S.l[id]; });
    while (n.log.length > KEEP_LOG) n.log.shift();
  };
  A.rows = function (g, k, id) { const T = note(g).trend; return (T && T[k][id]) || []; };
  A.logOf = function (g, k, id) { return (note(g).log || []).filter(function (e) { return e.k === k && e.id === id; }); };
  // 上次记录之后的改动（还没有客流结果）
  A.pending = function (g, k, id) {
    const S = note(g).sig; if (!S || !S[k][id]) return [];
    return diffSig(S[k][id], k === 'l' ? lineSig(g, id, trainCount(g)) : stationSig(g.net.stations[id]));
  };
  A.changeText = function (c) {
    const a = c[1], b = c[2], lv = function (v) { return v ? '第 ' + v + ' 级' : '未开发'; };
    if (c[0] === 'mg') return '并入 ' + a;
    if (c[0] === 'v') return '运行速度 ' + a + ' → ' + b + ' km/h';
    if (c[0] === 'sv') return '交路 ' + a + ' → ' + b + ' 个';
    if (c[0] === 'tr') return '列车 ' + a + ' → ' + b + ' 列';
    if (c[0] === 'st') return '车站 ' + a + ' → ' + b + ' 座';
    if (c[0] === 'km') return '长度 ' + a + ' → ' + b + ' km';
    if (c[0] === 'z') return '规模 ' + CFG.metro.sizeName[a] + ' → ' + CFG.metro.sizeName[b];
    return '商业开发 ' + lv(a) + ' → ' + lv(b);
  };
  const tenth = function (v) { return (v / 10).toFixed(1) + ' 分钟'; }, percent = function (v) { return v + '%'; };
  const METRICS = {
    l: [{ i: 1, label: '日客运量', up: true, fmt: U.fmtPeople }, { i: 2, label: '高峰满载', fmt: percent }, { i: 3, label: '高峰间隔', fmt: tenth }, { i: 4, label: '单程用时', fmt: tenth }, { i: 5, label: '高峰运力', up: true, fmt: function (v) { return U.fmtInt(v) + ' 人次/时'; } }],
    s: [{ i: 1, label: '日客流', up: true, fmt: U.fmtPeople }, { i: 2, label: '高峰负荷', fmt: percent }],
  };

  // 提醒的两个动作（卡片与 App 共用）
  const actions = function (ui, g, x, after) {
    const plan = A.plan(g, x), can = plan.ok && A.affordable(g, plan);
    const tip = plan.ok ? plan.text + (plan.cost > 0.5 ? '，约 ' + U.fmtMoney(plan.cost) : '') + (can ? '' : '（资金不足）') : plan.text;
    return h('div', { class: 'ops-acts' },
      h('button', { class: 'btn sm primary', disabled: can ? null : true, 'data-tip': tip, onclick: function () {
        const r = A.run(g, ui, x);
        if (r.error) { ui.toast(r.error, 'bad'); return; }
        sfx(r.drafted ? 'soft' : 'opsFix');
        ui.toast(r.drafted ? '已放入草案，确认建设后生效：' + r.text : '已处理：' + r.text, r.drafted ? 'info' : 'good');
        if (after) after('auto');
      } }, ic('sparkle', 13), '自动处理', plan.ok && plan.cost > 0.5 ? h('em', { class: 'ops-cost' }, U.fmtMoney(plan.cost)) : null),
      h('button', { class: 'btn sm', onclick: function () { if (after) after('locate'); A.locate(g, ui, x); } }, ic('locate', 13), '定位处理'));
  };
  CM.UI.prototype.showOpsPop = function (x) {
    const self = this; if (!this.g()) return;
    this.toast('地铁芯：' + x.title + (x.sub ? '（' + x.sub + '）' : ''), x.level === 'bad' ? 'bad' : 'warn', { label: '查看待办', fn: function () { self.taskTab = 'todo'; self.openPage('tasks', 'todo', { root: true }); } });
  };
  // 随界面刷新调用：换月且当月交通结果已发布时做一次月度检查，打开的 App 随之刷新
  CM.UI.prototype.tickOps = function (g) {
    // 客流结果更新（确认建设、改规模、改票价后重算完成）时刷新打开着的 App（v2.7.1 玩家反馈：改完车站后客流一直显示「—」）
    if (this.opsApp && !g.jumping && !g.pending && !g.model.dailyStale && g.model.daily && this._opsDaily !== g.model.daily) {
      this._opsDaily = g.model.daily;
      this.opsApp.refresh();
    }
    const ym = g.ym();
    if (this._opsYm === ym) return;
    if (g.jumping || g.pending || !g.model.trafficReady()) return;
    this._opsYm = ym;
    try { A.record(g); A.monthly(g, this); } catch (e) { console.error(e); }
    if (this.opsApp) this.opsApp.refresh();
  };
  // 入口角标：需要关注的项目数
  CM.UI.prototype.updateOpsDock = function () {
    const b = this.opsDock, g = this.g(); if (!b || !g) return;
    const n = g.tutorial ? 0 : A.active(g).length, dot = b.querySelector('.sd-dot');
    if (b._n !== n) { b._n = n; dot.textContent = n ? String(n) : ''; dot.style.display = n ? '' : 'none'; }
    const onV = b.querySelector('.sd-v'), nl = Object.keys(g.net.lines).length + ' 线';
    if (onV._t !== nl) { onV._t = nl; onV.textContent = nl; }
  };

  // ======================== 地铁芯 App ========================
  // 线网管理系统。窗口尺寸与开合动画同「地铁圈」；左侧四个模块：总览（指标、待处理事项、负荷排行）、线路管理与车站管理（可筛选、搜索、排序的数据表）、列车管理。
  // 点表格的一行进入详情页，详情页按分页管理，左上角返回。建设类改动汇总在底部的草案栏
  const PAGE = 50, ROOT_OF = { line: 'lines', lineTemplates: 'lines', station: 'stations' }, SIZE_ORDER = { S: 1, M: 2, L: 3, XL: 4 };
  const pctText = function (v) { return v > 9.99 ? '>999%' : U.fmtPct(v, 0); };
  const loadCls = function (v) { return v > 1 ? 'bad' : (v > 0.85 ? 'warn' : ''); };
  const loadBar = function (v) { return h('div', { class: 'mc-load ' + loadCls(v) }, h('i', null, h('em', { style: { width: (Math.min(1.5, Math.max(0, v)) / 1.5 * 100).toFixed(1) + '%' } })), h('span', null, pctText(v))); };
  const tag = function (s) { return s ? h('span', { class: 'mc-tag ' + s[0] }, s[1]) : null; };
  const lineState = function (r) { if (r.calc) return r.need > r.avail ? ['warn', '缺车'] : ['', '计算中']; return r.lf >= LIMIT.warn ? ['bad', '过载'] : (r.need > r.avail ? ['warn', '缺车'] : (r.lf > 1 ? ['warn', '满载'] : (r.lf > 0.85 ? ['warn', '接近满载'] : ['good', '正常']))); };
  const stationState = function (r) { return !r.live ? ['', '未运营'] : (r.load >= LIMIT.warn ? ['bad', '过载'] : (r.load > 1 ? ['warn', '满载'] : (r.load > 0.85 ? ['warn', '接近满载'] : ['good', '正常']))); };
  // ---------------- 图表 ----------------
  const ymText = function (ym) { return Math.floor(ym / 12) + '年' + (ym % 12 + 1) + '月'; };
  const esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const niceMax = function (v) { if (!(v > 0)) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : (n <= 2 ? 2 : (n <= 5 ? 5 : 10))) * p; };
  const local = function (s) { return CM.I18n ? CM.I18n.text(s) : s; };
  // 趋势图：一张图一个指标（不用双轴），y 轴从 0 开始；悬停显示当月数值，竖虚线标出改造的月份。pts：[[年月序号, 数值], …]
  const trendChart = function (pts, o) {
    if (pts.length < 2) return h('div', { class: 'mc-none' }, '记录满两个月后显示趋势');
    const W = 520, H = 120, x0 = pts[0][0], x1 = pts[pts.length - 1][0], mx = niceMax(Math.max.apply(null, pts.map(function (p) { return p[1]; }).concat(o.ref || 0)));
    const X = function (ym) { return (ym - x0) / Math.max(1, x1 - x0); }, Y = function (v) { return 1 - v / mx * 0.94; };
    const coords = pts.map(function (p) { return (X(p[0]) * W).toFixed(1) + ',' + (Y(p[1]) * H).toFixed(1); }).join(' ');
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">';
    for (const f of [0, 0.5, 1]) svg += '<line class="mc-grid" x1="0" x2="' + W + '" y1="' + (Y(mx * f) * H).toFixed(1) + '" y2="' + (Y(mx * f) * H).toFixed(1) + '"/>';
    if (o.ref) svg += '<line class="mc-ref" x1="0" x2="' + W + '" y1="' + (Y(o.ref) * H).toFixed(1) + '" y2="' + (Y(o.ref) * H).toFixed(1) + '"/>';
    for (const m of o.marks || []) if (m >= x0 && m <= x1) svg += '<line class="mc-mark" x1="' + (X(m) * W).toFixed(1) + '" x2="' + (X(m) * W).toFixed(1) + '" y1="0" y2="' + H + '"/>';
    svg += '<polygon class="mc-area" points="0,' + H + ' ' + coords + ' ' + W + ',' + H + '"/><polyline class="mc-line" points="' + coords + '"/></svg>';
    const last = pts[pts.length - 1], dot = h('i', { class: 'mc-dot', style: { left: '100%', top: (Y(last[1]) * 100).toFixed(1) + '%' } }), cross = h('i', { class: 'mc-cross', style: { display: 'none' } }), tip = h('div', { class: 'mc-tip', style: { display: 'none' } });
    const plot = h('div', { class: 'mc-plot', html: svg }); plot.append(cross, dot, tip);
    const track = function (e) {
      const r = plot.getBoundingClientRect(), ym = x0 + (e.clientX - r.left) / r.width * (x1 - x0);
      let p = pts[0]; for (const q of pts) if (Math.abs(q[0] - ym) < Math.abs(p[0] - ym)) p = q;
      const px = X(p[0]) * 100, py = Y(p[1]) * 100, marked = (o.marks || []).indexOf(p[0]) >= 0;
      cross.style.display = ''; cross.style.left = px + '%'; dot.style.left = px + '%'; dot.style.top = py + '%';
      tip.style.display = ''; tip.style.left = Math.min(72, px) + '%'; tip.style.top = Math.max(0, py - 26) + '%';
      tip.textContent = local(ymText(p[0])) + ' · ' + local(o.fmt(p[1])) + (marked ? ' · ' + local('改造') : '');
    };
    plot.addEventListener('pointerdown', track);
    plot.addEventListener('pointermove', track);
    const reset = function () { cross.style.display = 'none'; tip.style.display = 'none'; dot.style.left = '100%'; dot.style.top = (Y(last[1]) * 100).toFixed(1) + '%'; };
    plot.addEventListener('pointerleave', reset);
    plot.addEventListener('pointercancel', reset);
    return h('div', { class: 'mc-chart', style: null },
      h('div', { class: 'mc-yax' }, [mx, mx / 2, 0].map(function (v) { return h('span', null, v ? o.fmt(v) : '0'); })), plot,
      h('div', { class: 'mc-xax' }, h('span', null, ymText(x0)), o.ref ? h('span', { class: 'mc-reflb' }, o.refLabel || '') : null, h('span', null, ymText(x1))));
  };
  // 表格里的小趋势线
  const sparkLine = function (rows, i) {
    if (rows.length < 2) return null;
    const list = rows.slice(-24), mx = Math.max(1, Math.max.apply(null, list.map(function (r) { return r[i]; }))), pts = list.map(function (r, k) { return (k / (list.length - 1) * 60).toFixed(1) + ',' + (17 - r[i] / mx * 15).toFixed(1); }).join(' ');
    return h('span', { class: 'mc-spark', 'aria-hidden': 'true', html: '<svg viewBox="0 0 60 18" width="60" height="18"><polyline points="' + pts + '"/></svg>' });
  };
  // 较上月的变化：箭头加文字，不只靠颜色（up：上升算好）
  const deltaEl = function (now, prev, up) {
    if (!(prev > 0) || Math.abs(now - prev) / prev < 0.005) return '与上月持平';
    const rise = now > prev, good = up == null ? '' : (rise === up ? ' good' : ' bad');
    return h('em', { class: 'mc-delta' + good }, (rise ? '▲ ' : '▼ ') + U.fmtPct(Math.abs(now - prev) / prev, 1), ' 较上月');
  };
  // 车站示意图（剖面）：站台长度随规模变化，列车为可停靠的最长编组；站房按建筑风格和主题色（配色与地图上的站房一致），地面建筑随商业开发等级变化。
  // over：试看的装修选项或开发等级（鼠标移到选项上时预览，不改变存档）
  const ART_LOOK = {
    heritage: { wall: '#96705a', roof: '#4a4642', glass: '#607662', trim: '#2e5c46' },
    modern: { wall: '#9cc0dc', roof: '#e4e8ee', glass: '#b9d4ea', trim: '#8c96a2' },
    tech: { wall: '#eef2f6', roof: '#f8fafb', glass: '#bedef0', trim: '#7fd4f0' },
    garden: { wall: '#b0926c', roof: '#48604c', glass: '#84a080', trim: '#7a5c3c' },
    industrial: { wall: '#864c3a', roof: '#3e4248', glass: '#707c84', trim: '#5a6068' },
  };
  const SIGN_COL = { enamel: '#1c3a7c', neon: '#ff40a0', minimal: '#dfe4e9' };
  const stationArt = function (s, ls, over) {
    over = over || {};
    const dc = Object.assign({}, s.decor, over);
    if (!dc.style || dc.style === 'auto') {
      const year=CM.game?.clock?.y||s.built?.[0]||2000;
      const era=CM.Agents?.eraOf(Math.max(s.built?.[0]||year,year-40,dc.renov||s.renov||0));
      dc.style=({early:'heritage',future:'tech'})[era]||'modern';
    }
    const line = ls[0] ? AX.line(ls[0]) : '#2b649c', band = dc.color || line, style = ART_LOOK[dc.style] ? dc.style : 'modern', K = ART_LOOK[style], tod = over.tod != null ? over.tod : (s.tod || 0);
    const cars = ls.reduce((n,l)=>Math.max(n,(M.sysOf(l)?.carsBySize||CFG.metro.carsBySize)[M.platLen(s,l.id)]||0),0)||CFG.metro.carsBySize[M.platLen(s)], under = s.type === 'underground', elev = s.type === 'elevated', W = 420, H = 170, g = under ? 86 : 152, plat = under ? 154 : (elev ? 104 : 148), carW = Math.min(32,256/cars), full = 276, x0 = (W - full) / 2, w = cars * carW + 20;
    const R = function (x, y, rw, rh, fill, rx) { return '<rect x="' + x + '" y="' + y + '" width="' + rw + '" height="' + rh + '" fill="' + fill + '"' + (rx ? ' rx="' + rx + '"' : '') + '/>'; };
    let o = '<svg class="st-art" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(s.name) + '">';
    if (under) o += '<rect class="st-soil" x="0" y="' + g + '" width="' + W + '" height="' + (H - g) + '"/>';
    o += '<line class="st-ground" x1="0" x2="' + W + '" y1="' + g + '" y2="' + g + '"/>';
    // 地面商业：便利店与灯箱 → 商业街 → 站城一体
    if (tod >= 1) o += R(156, g - 15, 24, 15, '#f4c04e') + R(154, g - 19, 28, 4, band, 1) + R(187, g - 10, 2, 10, '#8c96a2') + R(183, g - 26, 10, 16, band, 1);
    if (tod >= 2) for (let k = 0; k < 4; k++) { const x = 198 + k * 22; o += R(x, g - 28, 20, 28, '#e8dcc8') + R(x + 3, g - 16, 14, 16, K.glass) + R(x - 1, g - 20, 22, 4, band); }
    if (tod >= 3) {
      o += R(292, g - 16, 112, 16, '#d6dce2');
      for (const t of [[304, 32, 66], [344, 26, 48], [376, 22, 30]]) { o += R(t[0], g - 16 - t[2], t[1], t[2], '#8fb4d4') + R(t[0], g - 19 - t[2], t[1], 3, band); for (let y = g - 16 - t[2] + 6; y < g - 18; y += 8) o += R(t[0] + 3, y, t[1] - 6, 2, '#ffffff66'); }
    }
    // 站房：屋顶与墙面随建筑风格
    const hx = 18;
    if (style === 'heritage') o += R(hx, g - 34, 92, 34, K.wall) + R(hx - 3, g - 38, 98, 5, K.roof) + R(hx - 3, g - 41, 98, 3, band) + '<path fill="' + K.trim + '" d="M' + (hx + 34) + ' ' + g + 'v-16a12 12 0 0 1 24 0v16z"/>' + R(hx + 10, g - 26, 12, 14, K.glass, 5) + R(hx + 70, g - 26, 12, 14, K.glass, 5);
    else if (style === 'tech') o += '<path fill="' + K.roof + '" class="st-shell" d="M' + (hx - 8) + ' ' + g + 'C' + (hx + 8) + ' ' + (g - 56) + ' ' + (hx + 84) + ' ' + (g - 56) + ' ' + (hx + 100) + ' ' + g + 'z"/><path fill="' + K.glass + '" d="M' + (hx + 8) + ' ' + g + 'C' + (hx + 20) + ' ' + (g - 34) + ' ' + (hx + 72) + ' ' + (g - 34) + ' ' + (hx + 84) + ' ' + g + 'z"/><path fill="none" stroke="' + band + '" stroke-width="2.5" d="M' + (hx - 2) + ' ' + (g - 8) + 'C' + (hx + 12) + ' ' + (g - 50) + ' ' + (hx + 80) + ' ' + (g - 50) + ' ' + (hx + 94) + ' ' + (g - 8) + '"/>';
    else if (style === 'garden') o += R(hx + 8, g - 22, 76, 22, K.wall) + R(hx + 36, g - 18, 20, 18, K.glass) + '<path fill="' + K.roof + '" d="M' + (hx - 10) + ' ' + (g - 22) + 'Q' + (hx + 46) + ' ' + (g - 32) + ' ' + (hx + 102) + ' ' + (g - 22) + 'L' + (hx + 84) + ' ' + (g - 38) + 'Q' + (hx + 46) + ' ' + (g - 46) + ' ' + (hx + 8) + ' ' + (g - 38) + 'z"/>' + R(hx + 8, g - 24, 76, 2.5, band) + '<circle cx="' + (hx - 4) + '" cy="' + (g - 20) + '" r="11" fill="#4f9d69"/>' + R(hx - 5, g - 10, 2.5, 10, K.trim);
    else if (style === 'industrial') { o += R(hx, g - 30, 92, 30, K.wall) + R(hx, g - 14, 92, 3, band); for (let k = 0; k < 3; k++) { const x = hx + k * 31; o += '<path fill="' + K.roof + '" d="M' + x + ' ' + (g - 30) + 'l30-12v12z"/>' + R(x + 6, g - 26, 18, 9, K.glass); } }
    else o += R(hx, g - 30, 92, 30, K.glass) + R(hx + 22, g - 30, 1.5, 30, '#ffffff99') + R(hx + 68, g - 30, 1.5, 30, '#ffffff99') + R(hx + 36, g - 20, 20, 20, '#ffffffb3') + R(hx - 5, g - 35, 102, 5, K.roof) + R(hx - 5, g - 38, 102, 3, band);
    // 导向柱与公共艺术
    const sign = SIGN_COL[dc.sign] || line, ax = hx + 120;
    o += R(hx + 103, g - 30, 3, 30, '#8c96a2') + R(hx + 99, g - 38, 11, 11, sign, 2);
    if (dc.art === 'sculpture') o += R(ax - 6, g - 4, 12, 4, '#c4c0b8') + '<path fill="' + band + '" d="M' + ax + ' ' + (g - 24) + 'l7 10-7 10-7-10z"/>';
    else if (dc.art === 'mural') o += R(ax - 11, g - 20, 22, 20, band, 1) + R(ax - 7, g - 15, 14, 3, '#ffffff99') + R(ax - 7, g - 9, 9, 3, '#ffffff99');
    else if (dc.art === 'light') for (const k of [-6, 0, 6]) o += R(ax + k - 1.5, g - (k ? 18 : 26), 3, k ? 18 : 26, band, 1.5);
    else if (dc.art === 'memory') o += R(ax - 13, g - 11, 26, 11, '#ac9070') + R(ax - 13, g - 13, 26, 2, band);
    // 高架的桥面与桥墩；地下的通道
    if (elev) { for (let x = 24; x < W; x += 72) o += '<rect class="st-pier" x="' + x + '" y="' + (plat + 9) + '" width="7" height="' + (g - plat - 9) + '"/>'; o += '<rect class="st-pier" x="0" y="' + (plat + 5) + '" width="' + W + '" height="5"/>'; }
    if (under) o += '<path class="st-stair" d="M' + (hx + 46) + ' ' + g + 'V' + (g + 22) + 'H' + (W / 2) + 'V' + (plat - 16) + '"/>';
    // 站台：虚线是扩建到大型站后的长度
    if (w < full) o += '<rect class="st-future" x="' + x0 + '" y="' + (plat - 16) + '" width="' + full + '" height="21" rx="3"/>';
    o += '<rect class="st-plat" x="' + x0 + '" y="' + plat + '" width="' + w + '" height="5" rx="1"/>';
    for (let k = 0; k < cars; k++) o += R(x0 + 10 + k * carW, plat - 14, carW - 2, 13, line, k === 0 || k === cars - 1 ? 4 : 1.5);
    return o + '</svg>';
  };
  CM.UI.prototype.stationArt = function (s, ls, over) { return stationArt(s, ls, over); };

  const mapCache = { key: null, url: null };
  CM.UI.prototype.openOpsApp = function (view, id) {
    const g = this.g(); if (!g) return;
    if (this.opsApp) { if (view) this.opsApp.go(view, id); else this.opsApp.close(); return; }
    const self = this, reduce = CM.Settings.reducedMotion(), F = CM.Fleet, I18 = function (el) { if (CM.I18n) CM.I18n.localize(el); return el; };
    const st = { root: 'home', view: 'home', id: null, hist: [], page: 0, f: { lines: 'all', stations: 'all' }, q: { lines: '', stations: '' }, tab: { line: 'info', station: 'info', fare: 'fare' }, lineF: 'all', sel: new Set(), batch: false, ask: 0, metric: {}, sort: { lines: ['ord', 1], stations: ['flow', -1], stops: ['n', 1], finL: ['net', 1], finS: ['net', 1] } };
    let closing = false, endGateHold = null, refreshAfterEdit = false, refreshTimer = 0, editPointer = null;
    const back = h('div', { class: 'mc-back', onclick: function () { close(); } });
    const app = h('div', { class: 'mc-app', role: 'dialog', 'aria-modal': 'true', 'aria-label': '地铁芯 · 线网管理系统', tabindex: '-1' });
    const bar = h('header', { class: 'mc-bar' }), content = h('main', { class: 'mc-content' }), draftBar = h('div', { class: 'mc-draft hidden' });
    const nets = function () { return g.draft ? g.draft.net : g.net; };
    // 关闭 App 后再执行（定位、回到地图操作），地图不被窗口挡住
    const then = function (fn) { return function () { close(fn); }; };
    const show = function (s, top) {
      if (endGateHold) endGateHold();
      refreshAfterEdit = false;
      if (st.view === 'lineTemplates') {
        content.querySelector('.mc-plan-select')?.ddClose?.(false);
        lineBatch = null;
      }
      st.view = s.view; st.id = s.id || null; st.root = s.view === 'line' && st.hist.at(-1)?.view === 'transit' ? 'transit' : ROOT_OF[s.view] || s.view;
      app.classList.remove('quiet');
      draw(); content.scrollTop = top || 0;
    };
    const setRoot = function (v) { st.hist = []; st.page = 0; show({ view: v }); };
    const open = function (s) { st.hist.push({ view: st.view, id: st.id, top: content.scrollTop }); if (st.hist.length > 20) st.hist.shift(); show(s); };
    const goBack = function () { const s = st.hist.pop(); if (s) show(s, s.top); else setRoot(st.root); };
    const openLine = function (lid) { open({ view: 'line', id: lid }); };
    const openStation = function (sid) { open({ view: 'station', id: sid }); };
    const go = function (v, target) {
      if (v === 'lineTemplates' && target) {
        st.hist = [{ view: 'lines' }, { view: 'line', id: target }];
        show({ view: v, id: target }); return;
      }
      if (v === 'lines' || v === 'stations') { setRoot(v); if (target) (v === 'lines' ? openLine : openStation)(target); return; }
      if (v === 'transit' && navs.transit) { setRoot(v); return; }
      if (v === 'fare') { setRoot('fare'); return; }
      if (v === 'finance') { setRoot('finance'); return; }
      if (v === 'takeover' && navs.takeover) { if (target) self._tk = { rid: target }; setRoot('takeover'); return; }
      if (v === 'gates' && !navs.gates.hidden) { setRoot('gates'); return; }
      setRoot(v === 'fleet' && g.fleet ? 'fleet' : 'home');
    };

    // ---------------- 导航 ----------------
    const nav = function (v, icon, label) { return h('button', { class: 'mc-nav', 'aria-label': label, 'data-v': v, 'data-silent': '1', onclick: function () { if (st.root !== v || st.view !== v) sfx('tab'); setRoot(v); } }, ic(icon, 18), h('span', { class: 'lb' }, label), h('em', { style: { display: 'none' } })); };
    const navs = { home: nav('home', 'chart', '总览'), lines: nav('lines', 'route', '线路管理'), stations: nav('stations', 'metro', '车站管理') };
    if (g.fleet) navs.fleet = nav('fleet', 'train', '列车管理');
    const transit = CM.SpecialTransit, systems = transit?.modes() || [];
    if (systems.length) navs.transit = nav('transit', transit.icon(systems[0]), transit.label());
    navs.finance = nav('finance', 'coin', '财务');   // 线路与车站收支、商业开发（v3.0 玩家建议）
    navs.fare = nav('fare', 'ticket', '票价管理');
    if (CM.Takeover && CM.Takeover.list().length) navs.takeover = nav('takeover', 'train', '铁路接管');   // 既有铁路接管（v3.0）：只在写了 railTakeover 的地图上出现
    navs.gates = nav('gates', 'bridge', CM.CityLink.info()?.frontier ? '城际联通' : '口岸管理');
    navs.gates.hidden = !CM.CityLink.info()?.frontier && !CM.CityLink.gates(g).some(function (q) { return q.open; });
    const stateEl = h('div', { class: 'mc-state' });
    const count = function (b, n, alert) { const e = b.querySelector('em'); e.textContent = n ? String(n) : ''; e.className = alert ? 'alert' : ''; e.style.display = n ? '' : 'none'; };
    const drawRail = function () {
      for (const k in navs) {
        const active = st.root === k, btn = navs[k];
        if (active && !btn.classList.contains('on')) btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        btn.classList.toggle('on', active);
        btn.setAttribute('aria-current', active ? 'page' : 'false');
      }
      const al = A.active(g).length;
      count(navs.home, al, true); count(navs.lines, Object.keys(g.net.lines).length); count(navs.stations, Object.keys(g.net.stations).filter(function (sid) { return !g.net.stations[sid].v; }).length);
      if (navs.fleet) count(navs.fleet, g.fleet.trains.length);
      const gates = CM.CityLink.gates(g);
      navs.gates.hidden = !CM.CityLink.info()?.frontier && !gates.some(function (q) { return q.open; });
      count(navs.gates, gates.filter(function (q) { return q.link; }).length);
      stateEl.className = 'mc-state' + (al ? ' warn' : '');
      stateEl.replaceChildren(h('i'), h('span', null, al ? al + ' 项待处理' : '线网运行平稳'));
      I18(stateEl);
    };
    const rail = h('nav', { class: 'mc-rail' },
      h('div', { class: 'mc-brand' }, h('span', { class: 'mc-logo' }, ic('chip', 20)), h('div', null, h('b', null, '地铁芯'), h('small', null, '线网管理系统'))),
      h('div', { class: 'mc-nav-list' }, Object.values(navs)),
      stateEl,
      h('button', { class: 'mc-exit', 'aria-label': '回到城市', onclick: function () { close(); } }, ic('back', 16), h('span', { class: 'lb' }, '回到城市')));
    // 顶栏：当前位置（详情页带返回箭头）与城市、日期
    const setBar = function (crumbs) {
      const nodes = [];
      if (crumbs.length > 1) nodes.push(h('button', { class: 'iconbtn sm mc-backbtn', 'aria-label': '返回', onclick: goBack }, ic('arrowL', 16)));
      crumbs.forEach(function (c, i) {
        if (i) nodes.push(h('span', { class: 'mc-sep' }, '/'));
        nodes.push(c[1] ? h('button', { class: 'mc-crumb link', onclick: c[1] }, c[0]) : h('b', { class: 'mc-crumb' }, c[0]));
      });
      nodes.push(h('span', { class: 'grow' }), h('span', { class: 'mc-when' }, CM.DATA.city + ' · ' + g.clock.y + '年' + g.clock.m + '月'));
      bar.replaceChildren.apply(bar, nodes); I18(bar);
    };
    const setContent = function (nodes) { content.replaceChildren.apply(content, nodes.flat().filter(Boolean)); I18(content); };

    // ---------------- 数据 ----------------
    const lineRows = function () {
      const stats = CM.Tasks ? CM.Tasks.lineStats(g) : new Map(), crowd = new Map(), running = new Set(g.compiled ? g.compiled.routes.map(function (r) { return r.lineId; }) : []);
      if (CM.Tasks && g.model.trafficReady()) for (const x of CM.Tasks.crowdOf(g)) crowd.set(x.lid, x);
      return M.sortIds(Object.keys(g.net.lines)).map(function (lid, i) {
        const L = g.net.lines[lid], tp = M.lineTopo(g.net, lid), s = stats.get(lid), info = F && g.fleet ? (F.lineInfo(g, lid) || []) : [], calc = !s && running.has(lid);   // calc：线网刚变化、客流还没算完，不显示 0
        let km = 0; for (const sg of M.lineSegs(g.net, lid)) { const cs = g.compiled && g.compiled.segs.get(sg.id); km += (cs ? cs.g : M.segGeom(g.net, sg, g.city)).lenM / 1000; }
        const cr = crowd.get(lid);
        return { ord: i, lid: lid, L: L, tp: tp, km: km, st: (tp.stations || []).length, kmh: M.lineKmh(L), calc: calc, noTrain: !!(cr && cr.noTrain), riders: s ? s.riders : 0, lf: calc || !cr ? 0 : cr.lf, avail: info.reduce(function (a, x) { return a + x.avail; }, 0), need: info.reduce(function (a, x) { return a + x.peakNeed; }, 0), svcs: (L.svcs || []).length };
      });
    };
    const stationRows = function () {
      const C = g.model.net ? g.model.net.C : g.compiled, sd = g.model.dailyStale ? null : g.model.stDailyWk || g.model.stDaily;
      return M.sortIds(Object.keys(g.net.stations).filter(function (sid) { return !g.net.stations[sid].v; })).map(function (sid) {
        const s = g.net.stations[sid], k = C.sIndex.get(sid), ok = k !== undefined && sd && k < sd.peak.length;
        const ds = g.draft && g.draft.net.stations[sid], next = ds && ds.size !== s.size ? ds.size : null;   // 草案里改了规模（v3.0 玩家反馈：批量改大型后列表看不出变化）
        return { sid: sid, s: s, next: next, lines: M.stationLines(g.net, sid), live: k !== undefined && !!C.serviced[k], flow: ok ? sd.inn[k] + sd.out[k] + sd.xfer[k] : 0, load: ok ? CM.Model.stRatio(sd, k, C) : 0 };
      });
    };
    const ends = function (r, net) {
      const route = r.tp.routes[0], list = route ? route.st : (r.tp.stations || []), a = net.stations[list[0]], b = net.stations[list[list.length - 1]];
      if (!a) return '还没有车站';
      return r.tp.topo === 'loop' || !b || a === b ? a.name + ' · ' + M.TOPO_NAME.loop : a.name + ' — ' + b.name;
    };
    const lineColor = function (L) { const c = AX.line(L); return { background: c, color: AX.ink(c) }; };
    const lb = function (L) { return h('span', { class: 'mc-lb', style: lineColor(L) }, M.lineBadge(L)); };
    const matches = function (name, q) { return !q || name.toLowerCase().indexOf(q) >= 0 || (CM.I18n && CM.I18n.search(name).indexOf(q) >= 0); };
    const empty = function (icon, title, sub) { return h('div', { class: 'mc-empty' }, ic(icon, 26), h('b', null, title), sub ? h('span', null, sub) : null); };
    const cardHead = function (title, sub, right) { return h('div', { class: 'mc-card-h' }, h('b', null, title), sub ? h('small', null, sub) : null, h('span', { class: 'grow' }), right); };
    const kpi = function (label, value, sub, cls, onclick) { return h(onclick ? 'button' : 'div', { class: 'mc-kpi' + (cls ? ' ' + cls : ''), onclick: onclick }, h('small', null, label), h('b', null, value), sub ? h('span', null, sub) : null); };
    const locateBtn = function (kind, id, tip) { return h('button', { class: 'iconbtn sm', 'aria-label': '定位', 'data-tip': tip, onclick: function (e) { e.stopPropagation(); close(function () { A.locate(g, self, { kind: kind, id: id }); }); } }, ic('locate', 14)); };
    // 数据表：点表头排序（再点一次反向），点一行执行 onRow
    const table = function (name, cols, rows, onRow, refill, attr) {
      const sort = st.sort[name], col = cols.find(function (c) { return c.key === sort[0]; }) || { value: function (r) { return r[sort[0]]; } };
      const list = rows.slice().sort(function (a, b) { const x = col.value(a), y = col.value(b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort[1]; });
      const page = name === 'stations' ? list.slice(st.page * PAGE, (st.page + 1) * PAGE) : list;
      return h('table', { class: 'mc-table' },
        h('thead', null, h('tr', null, cols.map(function (c) {
          const on = sort[0] === c.key;
          return h('th', { class: (c.cls || '') + (c.value ? ' sortable' : '') + (on ? ' on' : ''), 'aria-sort': on ? (sort[1] > 0 ? 'ascending' : 'descending') : null, onclick: c.value ? function () { sfx('tap'); if (on) sort[1] = -sort[1]; else { sort[0] = c.key; sort[1] = c.desc ? -1 : 1; } st.page = 0; refill(); } : null }, c.label, on ? h('i', { class: 'mc-sort' }, sort[1] > 0 ? '▲' : '▼') : null);
        }))),
        h('tbody', null, page.map(function (r) { return h('tr', Object.assign({ onclick: function () { sfx('soft'); onRow(r); } }, attr ? attr(r) : null), cols.map(function (c) { return h('td', { class: c.cls || '' }, c.cell(r)); })); })));
    };
    // 表格上方：分类筛选与搜索
    const toolbar = function (name, defs, placeholder, fill) {
      const q = h('input', { type: 'search', class: 'mc-q', placeholder: placeholder, value: st.q[name], 'aria-label': placeholder, autocomplete: 'off' });
      q.addEventListener('input', function () { st.q[name] = q.value.trim(); st.page = 0; fill(); });
      return h('div', { class: 'mc-tools' },
        h('div', { class: 'seg-ctl sm', role: 'tablist' }, defs.map(function (c) { return h('button', { class: st.f[name] === c[0] ? 'on' : '', role: 'tab', 'aria-selected': st.f[name] === c[0] ? 'true' : 'false', 'data-silent': '1', onclick: function () { sfx('tab'); st.f[name] = c[0]; st.page = 0; draw(); content.scrollTop = 0; } }, c[1], h('small', { class: 'mc-n' }, String(c[2]))); })),
        h('span', { class: 'grow' }), h('label', { class: 'mc-search' }, ic('search', 14), q));
    };

    // ---------------- 地图预览 ----------------
    // 和主地图同一坐标的小地图（水面来自城市格网）。o.fit：要显示的范围；o.focus：突出的线路；o.station：突出的车站；o.all：所有线路都用线路色
    const baseImage = function () {
      const css = getComputedStyle(app), land = css.getPropertyValue('--mc-land').trim(), water = css.getPropertyValue('--mc-water').trim(), city = g.city, key = city.mapId + '|' + city.geoVer + '|' + land;
      if (mapCache.key === key) return mapCache.url;
      const c = document.createElement('canvas'); c.width = city.W; c.height = city.H;
      const x = c.getContext('2d'), im = x.createImageData(city.W, city.H), rgb = function (s) { return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)]; }, L = rgb(land), Wt = rgb(water);
      for (let i = 0; i < city.N; i++) { const f = U.clamp(city.landFrac[i], 0, 1); im.data[i * 4] = Wt[0] + (L[0] - Wt[0]) * f; im.data[i * 4 + 1] = Wt[1] + (L[1] - Wt[1]) * f; im.data[i * 4 + 2] = Wt[2] + (L[2] - Wt[2]) * f; im.data[i * 4 + 3] = 255; }
      x.putImageData(im, 0, 0);
      mapCache.key = key; mapCache.url = c.toDataURL();
      return mapCache.url;
    };
    const linePath = function (net, lid) { let d = ''; for (const sg of M.lineSegs(net, lid)) { const p = M.segGeom(net, sg, g.city).pts; for (let i = 0; i < p.length; i++) d += (i ? 'L' : 'M') + p[i][0].toFixed(1) + ' ' + p[i][1].toFixed(1); } return d; };
    const boundsOf = function (list) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const s of list) { a = Math.min(a, s.x); b = Math.min(b, s.y); c = Math.max(c, s.x); d = Math.max(d, s.y); } return [a, b, c, d]; };
    const mapEl = function (o) {
      const net = nets(), asp = 1.6, minW = o.minW || 16, f = o.fit;
      let w = Math.max(minW, (f[2] - f[0]) * 1.2), ht = Math.max(minW / asp, (f[3] - f[1]) * 1.25); if (w / ht < asp) w = ht * asp; else ht = w / asp;
      const vx = (f[0] + f[2]) / 2 - w / 2, vy = (f[1] + f[3]) / 2 - ht / 2, px = w / 400;   // px：1 个屏幕像素约等于多少地图单位
      const dotAt = function (s, r, cls, extra) { return '<circle class="' + cls + '" cx="' + s.x.toFixed(1) + '" cy="' + s.y.toFixed(1) + '" r="' + (r * px).toFixed(2) + '"' + (extra || '') + '/>'; };
      const label = function (s, text, dx, dy) { const flip = s.x > vx + w * 0.62; return '<text class="mc-mapt"' + (flip ? ' text-anchor="end"' : '') + ' x="' + (s.x + (flip ? -dx : dx) * px).toFixed(1) + '" y="' + (s.y + dy * px).toFixed(1) + '" font-size="' + (11 * px).toFixed(2) + '" stroke-width="' + (3 * px).toFixed(2) + '">' + esc(text) + '</text>'; };
      let o2 = '<svg viewBox="' + vx.toFixed(1) + ' ' + vy.toFixed(1) + ' ' + w.toFixed(1) + ' ' + ht.toFixed(1) + '" preserveAspectRatio="xMidYMid slice"><image href="' + baseImage() + '" x="0" y="0" width="' + g.city.W + '" height="' + g.city.H + '" preserveAspectRatio="none"/>';
      const through = o.station ? M.stationLines(net, o.station) : [];
      let top = '';
      for (const lid of M.sortIds(Object.keys(net.lines))) {
        const L = net.lines[lid], d = linePath(net, lid); if (!d) continue;
        const col = AX.line(L), hot = o.all || lid === o.focus || through.indexOf(lid) >= 0;
        if (hot) top += '<path class="mc-halo" d="' + d + '"/><path class="mc-l" stroke="' + col + '" d="' + d + '"/>';
        else o2 += '<path class="mc-other" d="' + d + '"/>';
        if (o.all) top += '<path class="mc-hit" data-lid="' + esc(lid) + '" data-tip="' + esc(L.name) + '" d="' + d + '"/>';
      }
      o2 += top;
      if (o.station) {
        const s = net.stations[o.station], rw = (CFG.walk.maxAccessM / CFG.CELL_M).toFixed(2);
        o2 += '<circle class="mc-walk" cx="' + s.x.toFixed(1) + '" cy="' + s.y.toFixed(1) + '" r="' + rw + '"/>';
        for (const id in net.stations) { const q = net.stations[id]; if (!q.v && id !== o.station && Math.abs(q.x - s.x) < w / 2 && Math.abs(q.y - s.y) < ht / 2) o2 += dotAt(q, 2.5, 'mc-st2'); }
        o2 += dotAt(s, 6, 'mc-st1') + label(s, s.name, 9, 4);
      } else if (o.focus) {
        const tp = M.lineTopo(net, o.focus), ids = tp.stations || [], ends = tp.routes.length ? tp.routes.map(function (r) { return [r.st[0], r.st[r.st.length - 1]]; }).flat() : [];
        for (const id of ids) if (net.stations[id]) o2 += dotAt(net.stations[id], 3, 'mc-st2');
        for (const id of ends.filter(function (v, i, a) { return a.indexOf(v) === i; })) if (net.stations[id]) o2 += dotAt(net.stations[id], 4.5, 'mc-st1') + label(net.stations[id], net.stations[id].name, 7, -6);
      } else if (o.alerts) {
        for (const r of o.alerts) o2 += dotAt(r.s, 5, 'mc-st3');
      }
      if (o.tods) for (const r of o.tods) o2 += dotAt(r.s, 3 + r.s.tod, 'mc-st4');
      const box = h('div', { class: 'mc-map' + (o.onClick || o.all ? ' act' : ''), html: o2 + '</svg>', 'data-tip': o.tip || null });
      box.addEventListener('click', function (e) { const t = e.target.closest && e.target.closest('[data-lid]'); if (t) { sfx('soft'); openLine(t.getAttribute('data-lid')); } else if (o.onClick) o.onClick(); });
      return box;
    };
    // 指标切换的趋势卡片
    const metricCard = function (key, metrics) {
      const box = h('section', { class: 'mc-card' });
      const paint = function () {
        const m = metrics.find(function (x) { return x.k === st.metric[key]; }) || metrics[0];
        box.replaceChildren(cardHead(m.label, m.sub, metrics.length > 1 ? h('div', { class: 'seg-ctl sm' }, metrics.map(function (x) { return h('button', { class: x === m ? 'on' : '', 'data-silent': '1', onclick: function () { if (x !== m) sfx('tab'); st.metric[key] = x.k; paint(); } }, x.short || x.label); })) : null), h('div', { class: 'mc-pad' }, trendChart(m.pts, m)));
        I18(box);
      };
      paint();
      return box;
    };
    const lineMetricCard = function (lid) {
      const rows = A.rows(g, 'l', lid), marks = A.logOf(g, 'l', lid).map(function (e) { return e.ym; }), series = function (i) { return rows.map(function (r) { return [r[0], r[i]]; }); };
      return metricCard('line', [
        { k: 'r', label: '日客运量', sub: '竖虚线为改造', pts: series(1), fmt: U.fmtPeople, marks: marks },
        { k: 'lf', label: '高峰满载', sub: '早高峰最拥挤区段', pts: series(2), fmt: percent, ref: 100, refLabel: '虚线 = 满载 100%', marks: marks },
        { k: 'hw', label: '高峰间隔', sub: '早高峰发车间隔', pts: series(3), fmt: tenth, marks: marks },
      ]);
    };
    const stationMetricCard = function (sid) {
      const rows = A.rows(g, 's', sid), marks = A.logOf(g, 's', sid).map(function (e) { return e.ym; }), series = function (i) { return rows.map(function (r) { return [r[0], r[i]]; }); };
      return metricCard('station', [
        { k: 'f', label: '日客流', sub: '进站、出站与换乘，竖虚线为改造', pts: series(1), fmt: U.fmtPeople, marks: marks },
        { k: 'l', label: '高峰负荷', sub: '高峰客流 / 车站能力', pts: series(2), fmt: percent, ref: 100, refLabel: '虚线 = 能力 100%', marks: marks },
      ]);
    };
    // 改造效果：本月的改动（下月出结果）与之前改造前后的指标对比
    const changeEl = function (c) { return h('span', { class: 'mc-ch' }, A.changeText(c)); };
    const fxMetric = function (m, a, b) {
      if (a == null || b == null || a === b || (a > 0 && Math.abs(b - a) / a < 0.01)) return null;
      const rise = b > a;
      return h('div', { class: 'mc-fx-m' }, h('small', null, m.label), h('span', null, m.fmt(a), ' → ', h('b', null, m.fmt(b))), h('em', { class: 'mc-delta ' + (rise === !!m.up ? 'good' : 'bad') }, (rise ? '▲' : '▼') + (a > 0 ? ' ' + U.fmtPct(Math.abs(b - a) / a, 0) : '')));
    };
    const fxBody = function (kind, e, now) {
      // 贯通记录（rs）只比客流和满载：线路变长了，间隔、用时、运力前后不可比
      const wait = e.rs && (!now || now[0] <= e.ym), ms = now && !wait ? METRICS[kind].filter(function (m) { return !e.rs || m.i <= 2; }).map(function (m) { return fxMetric(m, e.b[m.i], now[m.i]); }).filter(Boolean) : [];
      return h('div', { class: 'mc-fx-b' }, h('div', { class: 'mc-fx-ch' }, e.ch.map(changeEl)), ms.length ? h('div', { class: 'mc-fx-ms' }, ms) : h('small', null, wait ? '客流变化下个月初显示' : '指标还没有明显变化'));
    };
    const fxCard = function (kind, id) {
      const pend = A.pending(g, kind, id), logs = A.logOf(g, kind, id).slice(-3).reverse(), rows = A.rows(g, kind, id), now = rows[rows.length - 1];
      if (!pend.length && !logs.length) return null;
      let extra = null;
      if (kind === 'l' && now) { const t = tripOf(g.compiled.routes.find(function (r) { return r.lineId === id && !r.svc; })); if (t && now[4] && Math.abs(t - now[4]) / now[4] >= 0.01) extra = h('span', { class: 'mc-ch' }, '单程用时 ' + tenth(now[4]) + ' → ' + tenth(t)); }
      return h('section', { class: 'mc-card' }, cardHead('改造效果', '改造前一个月与当前对比；城市增长和其他改造也会影响结果'),
        pend.length ? h('div', { class: 'mc-fx' }, h('span', { class: 'mc-fx-d' }, '本月'), h('div', { class: 'mc-fx-b' }, h('div', { class: 'mc-fx-ch' }, pend.map(changeEl), extra), h('small', null, '客流变化下个月初显示'))) : null,
        logs.map(function (e) { return h('div', { class: 'mc-fx' }, h('span', { class: 'mc-fx-d' }, ymText(e.ym)), fxBody(kind, e, now)); }));
    };
    const recentFx = function () {
      const log = (g.opsNote && g.opsNote.log || []).slice(-4).reverse().filter(function (e) { return (e.k === 'l' ? g.net.lines : g.net.stations)[e.id]; });
      if (!log.length) return null;
      return h('section', { class: 'mc-card' }, cardHead('最近的改造效果', '改造前一个月与当前对比'), log.map(function (e) {
        const L = e.k === 'l' ? g.net.lines[e.id] : null, s = e.k === 's' ? g.net.stations[e.id] : null, rows = A.rows(g, e.k, e.id);
        return h('button', { class: 'mc-fx link', onclick: function () { (L ? openLine : openStation)(e.id); } }, h('span', { class: 'mc-fx-d' }, ymText(e.ym)), h('span', { class: 'mc-fx-o' }, L ? lb(L) : ic('metro', 14), h('b', null, L ? L.name : s.name)), fxBody(e.k, e, rows[rows.length - 1]));
      }));
    };
    // 客流构成：一条堆叠条 + 图例（数值直接标出）
    const flowMix = function (inn, out, xfer) {
      const tot = Math.max(1, inn + out + xfer), parts = [['进站', inn, 'a'], ['出站', out, 'b'], ['换乘', xfer, 'c']];
      return h('section', { class: 'mc-card' }, cardHead('客流构成', '日均'), h('div', { class: 'mc-pad' },
        h('div', { class: 'mc-stack' }, parts.map(function (p) { return p[1] > 0 ? h('i', { class: p[2], style: { flexGrow: String(p[1] / tot) }, 'data-tip': p[0] + ' ' + U.fmtInt(p[1]) }) : null; })),
        h('div', { class: 'mc-legend' }, parts.map(function (p) { return h('span', null, h('i', { class: p[2] }), p[0], h('b', null, U.fmtPeople(p[1])), h('small', null, U.fmtPct(p[1] / tot, 0))); }))));
    };

    // ---------------- 总览 ----------------
    const todoRow = function (x) {
      const L = x.kind === 'line' ? g.net.lines[x.id] : null, s = x.kind === 'station' ? g.net.stations[x.id] : null; if (!L && !s) return null;
      const plan = A.plan(g, x), detail = function () { (L ? openLine : openStation)(x.id); };
      return h('div', { class: 'mc-todo' },
        tag([x.level === 'bad' ? 'bad' : 'warn', x.level === 'bad' ? '严重' : '过载']),
        h('button', { class: 'mc-todo-t', 'data-tip': '查看详情', onclick: detail },
          h('span', { class: 'mc-todo-n' }, L ? lb(L) : ic('metro', 14), h('b', null, x.name), h('span', null, x.what)),
          h('small', null, x.sub), h('small', { class: 'mc-plan' }, plan.ok ? '建议：' + plan.text : plan.text)),
        actions(self, g, x, function (how) { if (how === 'locate') close(); else draw(); }),
        h('button', { class: 'iconbtn sm', 'aria-label': '暂不提醒', 'data-tip': '一年内不再提醒这一项', onclick: function () { A.snooze(g, self, x); draw(); } }, ic('close', 13)));
    };
    const rankCard = function (title, sub, items, more) {
      return h('section', { class: 'mc-card' }, cardHead(title, sub, h('button', { class: 'mc-link', onclick: more }, '查看全部', ic('chev', 13))),
        h('div', { class: 'mc-rank' }, items.length ? items.map(function (it, i) { return h('button', { class: 'mc-rank-r', onclick: it.go }, h('small', null, String(i + 1)), it.badge, h('span', { class: 'mc-rank-n' }, it.name), loadBar(it.v)); }) : h('div', { class: 'mc-none' }, '暂无客流数据')));
    };
    const overview = function () {
      setBar([['总览']]);
      const d = g.model.daily || {}, rows = lineRows(), srows = stationRows(), al = A.active(g), fl = g.fleet ? g.fleet.trains : [], km = rows.reduce(function (a, r) { return a + r.km; }, 0);
      const need = rows.reduce(function (a, r) { return a + r.need; }, 0), avail = rows.reduce(function (a, r) { return a + r.avail; }, 0), on = CM.Settings.get('opsPop') !== false;
      const hist = g.history, hl = hist[hist.length - 1], hp = hist.length > 1 ? hist[hist.length - 2] : null;
      const kpis = h('div', { class: 'mc-kpis' },
        kpi('日客运量', d.metro != null ? U.fmtPeople(d.metro) : '—', hp ? deltaEl(hl.riders, hp.riders, true) : '人次（周平均）', '', function () { close(() => CM.Stats.open(self, 'overview')); }),
        kpi('地铁分担率', d.metroShare != null ? U.fmtPct(d.metroShare, 1) : '—', hp ? deltaEl(hl.share, hp.share, true) : '全部出行', '', function () { close(() => CM.Stats.open(self, 'traffic')); }),
        kpi('满意度', String(Math.round(g.econ.sat)), hp ? deltaEl(hl.sat, hp.sat, true) : '满分 100', '', function () { close(() => self.openVoicesApp('sat')); }),
        kpi('线路', String(rows.length), U.fmtNum(km, 1) + ' km', '', function () { setRoot('lines'); }),
        kpi('车站', String(srows.length), srows.filter(function (r) { return r.lines.length > 1; }).length + ' 座换乘', '', function () { setRoot('stations'); }),
        g.fleet ? kpi('列车', String(fl.length), '配属 ' + avail + ' / 需要 ' + need, need > avail ? 'warn' : '', function () { setRoot('fleet'); }) : null);
      const sw = h('button', { class: 'switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-label': '自动弹出提醒', 'data-silent': '1', 'data-tip': '显示可直达待办的提示，最多每 3 个月一次；关闭后仍可在待办查看', onclick: function () { sfx('toggle'); CM.Settings.set('opsPop', !on); draw(); } }, h('i'));
      const todo = h('section', { class: 'mc-card' }, cardHead('待处理事项', al.length ? al.length + ' 项' : '', h('label', { class: 'mc-swl' }, h('span', null, '自动弹出提醒'), sw)),
        al.length ? al.map(todoRow) : (rows.length ? empty('check', '线网运行平稳', '线路或车站连续两个月负荷超过 110% 时列在这里。') : empty('route', '还没有线路', '回到地图用「绘线」修第一条线，修好后在这里管理。')));
      const topL = rows.filter(function (r) { return r.lf > 0; }).sort(function (a, b) { return b.lf - a.lf; }).slice(0, 6).map(function (r) { return { name: r.L.name, v: r.lf, badge: lb(r.L), go: function () { openLine(r.lid); } }; });
      const topS = srows.filter(function (r) { return r.load > 0; }).sort(function (a, b) { return b.load - a.load; }).slice(0, 6).map(function (r) { return { name: r.s.name, v: r.load, go: function () { openStation(r.sid); } }; });
      const allSt = Object.values(g.net.stations).filter(function (s) { return !s.v; }), over = srows.filter(function (r) { return r.load > 1; });
      const dev = srows.filter(function (r) { return r.s.tod; });
      const netCard = h('section', { class: 'mc-card' }, cardHead('线网预览', rows.length + ' 条线路', h('span', { class: 'mc-maplg' }, over.length ? [h('i'), '过载 ' + over.length] : null, dev.length ? [h('i', { class: 'tod' }), '已开发 ' + dev.length] : null)),
        allSt.length ? mapEl({ fit: boundsOf(allSt), all: true, alerts: over, tods: dev, minW: 40 }) : h('div', { class: 'mc-none' }, '修好线路后在这里预览线网'));
      const hseries = function (key, f) { return hist.slice(-120).map(function (r) { return [U.ymIndex(r.y, r.m), f ? f(r[key]) : r[key]]; }); };
      const trendCard = metricCard('net', [
        { k: 'riders', label: '日客运量', sub: '周平均', short: '客运量', pts: hseries('riders'), fmt: U.fmtPeople },
        { k: 'share', label: '地铁分担率', sub: '地铁占全部出行', short: '分担率', pts: hseries('share', function (v) { return Math.round(v * 1000) / 10; }), fmt: function (v) { return U.fmtNum(v, 1) + '%'; } },
        { k: 'sat', label: '满意度', sub: '满分 100', pts: hseries('sat', function (v) { return Math.round(v); }), fmt: function (v) { return String(Math.round(v)); } },
      ]);
      setContent([self.tip1('ops'), kpis, h('div', { class: 'mc-cols' }, netCard, trendCard), todo, recentFx(), h('div', { class: 'mc-cols' }, rankCard('线路满载率', '早高峰最拥挤区段', topL, function () { setRoot('lines'); }), rankCard('车站负荷', '高峰客流 / 能力', topS, function () { setRoot('stations'); }))]);
    };

    // ---------------- 线路管理 ----------------
    const lineCols = [
      { key: 'ord', label: '线路', value: function (r) { return r.ord; }, cell: function (r) { return h('span', { class: 'mc-obj' }, lb(r.L), h('b', null, r.L.name), transit?.badge(r.L)); } },
      { key: 'ends', label: '走向', cls: 'mc-dim opt', cell: function (r) { return h('span', { class: 'mc-trunc' }, ends(r, g.net)); } },
      { key: 'km', label: '长度', cls: 'num', desc: true, value: function (r) { return r.km; }, cell: function (r) { return U.fmtNum(r.km, 1) + ' km'; } },
      { key: 'st', label: '车站', cls: 'num opt pro', desc: true, value: function (r) { return r.st; }, cell: function (r) { return String(r.st); } },
      { key: 'kmh', label: '速度', cls: 'num opt pro', desc: true, value: function (r) { return r.kmh; }, cell: function (r) { return r.kmh + ' km/h'; } },
      { key: 'riders', label: '日客运量', cls: 'num', desc: true, value: function (r) { return r.riders; }, cell: function (r) { return r.calc ? '计算中' : (r.riders ? U.fmtPeople(r.riders) : '—'); } },
      { key: 'spark', label: '趋势', cls: 'opt pro', cell: function (r) { return sparkLine(A.rows(g, 'l', r.lid), 1); } },
      { key: 'train', label: '配属 / 需要', cls: 'num', desc: true, value: function (r) { return r.need - r.avail; }, cell: function (r) { return h('span', { class: r.need > r.avail ? 'mc-warn' : '' }, r.avail + ' / ' + r.need); } },
      { key: 'lf', label: '高峰满载', desc: true, value: function (r) { return r.lf; }, cell: function (r) { return r.calc ? '—' : (r.noTrain ? '早高峰无列车' : loadBar(r.lf)); } },
      { key: 'state', label: '状态', cell: function (r) { return tag(lineState(r)); } },
      { key: 'go', label: '', cls: 'mc-act', cell: function (r) { return locateBtn('line', r.lid, '在地图上定位这条线路'); } },
    ];
    const linesView = function () {
      setBar([['线路管理']]);
      const rows = lineRows(), over = rows.filter(function (r) { return r.lf > 1; }), short = rows.filter(function (r) { return r.need > r.avail; }), host = h('section', { class: 'mc-card' });
      const base = st.f.lines === 'over' ? over : (st.f.lines === 'short' ? short : rows);
      const fill = function () {
        const q = st.q.lines.toLowerCase(), list = base.filter(function (r) { return matches(r.L.name, q); });
        host.replaceChildren(list.length ? table('lines', lineCols, list, function (r) { openLine(r.lid); }, fill, function (r) { return { 'data-lid': r.lid }; }) : (rows.length ? empty('search', '没有符合条件的线路') : empty('route', '还没有线路', '回到地图用「绘线」修第一条线，修好后在这里管理。')));
        I18(host);
      };
      fill();
      // 新线尚无运营数据，仍允许在草案确认前批量应用模板。
      const draft = g.draft?.net, fresh = draft ? M.sortIds(Object.keys(draft.lines).filter(id => !g.net.lines[id])) : [];
      const planned = fresh.length ? h('section', { class: 'mc-card' }, cardHead(trPlan('草案新线', 'Planned lines')),
        fresh.map(id => h('div', { class: 'mc-plan-drafts' }, lb(draft.lines[id]), h('b', null, draft.lines[id].name), transit?.badge(draft.lines[id]),
          h('button', { class: 'btn sm', 'data-plan-draft': id, onclick: () => go('lineTemplates', id) }, trPlan('车站模板', 'Station templates'))))) : null;
      setContent(!rows.length && planned ? [planned] : [toolbar('lines', [['all', '全部', rows.length], ['over', '过载', over.length], ['short', '缺车', short.length]], '搜索线路', fill), planned, host]);
    };
    const tabBar = function (kind, defs, official, always) {
      if (!official) st.tab[kind] = always;
      return h('div', { class: 'mc-tabs', role: 'tablist' }, defs.map(function (t) {
        return h('button', { class: st.tab[kind] === t[0] ? 'on' : '', role: 'tab', 'aria-selected': st.tab[kind] === t[0] ? 'true' : 'false', 'data-t': t[0], disabled: official || t[0] === always ? null : true, 'data-silent': '1', onclick: function () { if (st.tab[kind] !== t[0]) sfx('tab'); st.tab[kind] = t[0]; draw(); } }, t[1]);
      }));
    };
    const nameInput = function (value, max, label, commit) {
      const el = h('input', { type: 'text', class: 'mc-name', value: value, maxlength: max, 'aria-label': label, 'data-tip': '点击改名，立即生效' });
      el.addEventListener('change', function () { commit(el); });
      el.addEventListener('keydown', function (e) { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); el.blur(); } });
      return el;
    };
    const stopCols = [
      { key: 'n', label: '序号', cls: 'num', value: function (r) { return r.n; }, cell: function (r) { return String(r.n); } },
      { key: 'name', label: '车站', value: function (r) { return r.s.name; }, cell: function (r) { return h('b', null, r.s.name); } },
      { key: 'size', label: '规模', value: function (r) { return SIZE_ORDER[r.s.size]; }, cell: function (r) { return CFG.metro.sizeName[r.s.size]; } },
      { key: 'xfer', label: '线路', desc: true, value: function (r) { return r.lines.length; }, cell: function (r) { return h('span', { class: 'mc-lbs' }, r.lines.map(function (l) { return g.net.lines[l] ? lb(g.net.lines[l]) : null; })); } },
      { key: 'flow', label: '日客流', cls: 'num', desc: true, value: function (r) { return r.flow; }, cell: function (r) { return r.flow ? U.fmtPeople(r.flow) : '—'; } },
      { key: 'load', label: '高峰负荷', desc: true, value: function (r) { return r.load; }, cell: function (r) { return loadBar(r.load); } },
    ];
    const stopTables = function (row, net) {
      const by = new Map(stationRows().map(function (r) { return [r.sid, r]; })), groups = [], seen = new Set();
      for (const route of (row.tp.routes.length ? row.tp.routes : [{ st: row.tp.stations || [] }])) { const a = route.st.filter(function (sid, i) { return groups.length ? !seen.has(sid) : route.st.indexOf(sid) === i; }); a.forEach(function (sid) { seen.add(sid); }); if (a.length) groups.push(a); }
      return groups.map(function (a, i) {
        const rows = a.map(function (sid, n) { const s = net.stations[sid]; return s ? Object.assign({ sid: sid, s: s, lines: M.stationLines(net, sid), flow: 0, load: 0, live: false }, by.get(sid), { n: n + 1 }) : null; }).filter(Boolean);
        return h('section', { class: 'mc-card' }, groups.length > 1 ? cardHead(i ? '支线' : '主线', rows.length + ' 站') : null, table('stops', stopCols, rows, function (r) { if (g.net.stations[r.sid]) openStation(r.sid); }, draw));
      });
    };
    // 批量套用只改普通站。复用本机蓝图，预览只由玩家触发，不随客流更新重算。
    const trPlan = (cn, en) => CM.I18n?.get() === 'en' ? en : cn;
    const templateTitle = () => trPlan('批量应用车站模板', 'Apply station template');
    const templateEntry = lid => h('button', { class: 'mc-card mc-plan-link', 'data-plan-line': lid,
      onclick: () => open({ view: 'lineTemplates', id: lid }) }, ic('book', 17), templateTitle(), ic('arrowR', 15));
    let lineBatch = null;
    const batchCurrent = b => b && b === lineBatch && b.lid === st.id && b.draft === g.draft && b.ver === g.draft?.ver &&
      b.version === g.netVersion && b.year === g.clock.y && b.lang === CM.I18n?.get();
    const lineTemplates = function () {
      const lid = st.id, L = nets().lines[lid], T = CM.StationDesign.templates;
      setBar([['线路管理', () => setRoot('lines')], [trPlan('车站模板', 'Station templates')]]);
      if (!L) { setContent([empty('route', '线路已不存在')]); return; }
      const stops = T.stations(g, lid), plans = T.list();
      const station = stops.find(s => !s.reason);
      const panel = h('section', { class: 'mc-card mc-plan' }, h('div', { class: 'mc-plan-title' }, lb(L), h('b', null, L.name)));
      const save = station && h('button', { class: 'btn sm', 'data-plan': 'save',
        onclick: then(() => CM.StationStudio.open(self, station.sid, 'blueprint')) }, ic('book', 16), trPlan('去保存蓝图', 'Save a blueprint'));
      if (!plans.length || !stops.length) {
        panel.append(empty('book', !stops.length ? trPlan('请先在线路上建站', 'Add stations first') :
          trPlan('还没有单站台模板', 'No single-platform templates'),
          stops.length ? trPlan('在「设计车站 → 蓝图」保存单站台方案，便可沿线套用。', 'Save a single-platform plan in Design station → Plans to use it here.') : ''));
        if (save && !plans.length) panel.append(save);
        setContent([panel]); return;
      }

      const previous = lineBatch?.lid === lid ? lineBatch : null;
      const compatible = plans.filter(x => x.type === station?.type && !T.issue(x, g.clock.y, L));
      const b = lineBatch = {
        lid, draft: g.draft, ver: g.draft?.ver, version: g.netVersion, year: g.clock.y, lang: CM.I18n?.get(),
        scope: previous?.scope || 'all', picked: previous?.picked || new Set(),
        plan: plans.find(x => x.id === previous?.plan.id) || compatible.find(x => T.defaultId(x.type) === x.id) ||
          compatible[0] || plans.find(x => stops.some(s => !s.reason && s.type === x.type) && !T.issue(x, g.clock.y, L)) || plans[0]
      };
      const type = key => CFG.metro.typeName[key];
      const select = CM.UI.dropdown({ cls: 'mc-plan-select', label: trPlan('本机蓝图', 'Saved plans'), value: b.plan.id,
        items: plans.map(x => [x.id, (T.defaultId(x.type) === x.id ? '★ ' : '') + (CM.I18n?.text(type(x.type)) || type(x.type)) + ' · ' + x.name]) });
      const spec = h('div', { class: 'mc-plan-note' });
      const scopes = h('div', { class: 'mc-plan-scope', role: 'group', 'aria-label': trPlan('适用范围', 'Scope') });
      const note = h('div', { class: 'mc-plan-note' }, trPlan('自动跳过换乘站、特殊设计和不兼容的车站。', 'Transfers, custom designs and incompatible stops are skipped.'));
      const summary = h('div', { class: 'mc-plan-summary', 'aria-live': 'polite' });
      const list = h('section', { class: 'mc-card mc-plan-list' });
      const hint = (text, warn) => h('span', { class: warn ? 'mc-warn' : '' }, text);
      const action = (id, label, fn, primary = true) => h('button', { class: 'btn sm' + (primary ? ' primary' : ''), 'data-plan': id, onclick: fn }, label);
      const chosen = () => stops.filter(s => b.scope === 'all' || (b.scope === 'draft' ? s.fresh : b.picked.has(s.sid)));
      const available = s => !s.reason && s.type === b.plan.type;
      const status = () => {
        const rows = chosen(), count = rows.filter(available).length;
        const reason = T.issue(b.plan, g.clock.y, L);
        const preview = action('preview', trPlan('预览费用', 'Preview'), () => {
          if (!batchCurrent(b)) { draw(); return; }
          b.ids = rows.map(s => s.sid);
          b.preview = T.preview(g, lid, b.plan.id, b.ids);
          render();
          summary.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        });
        preview.disabled = !count || !!reason;
        const message = rows.length ? trPlan('可选 ' + count + ' 站 · 跳过 ' + (rows.length - count) + ' 站',
          count + ' eligible · ' + (rows.length - count) + ' skipped') :
          b.scope === 'draft' ? trPlan('本线草案暂无新站', 'No new stations on this line') : trPlan('请勾选下方车站', 'Select stops below');
        summary.replaceChildren(hint(reason || message, !!reason), preview);
      };
      const apply = () => {
        if (b.busy || b.applied) return;
        if (!batchCurrent(b) || !b.preview?.count) { draw(); return; }
        b.busy = true;
        let result;
        try { result = T.applyBatch(g, lid, b.plan.id, b.ids); }
        finally { b.busy = false; }
        b.draft = g.draft; b.ver = g.draft?.ver;
        b.preview = result.error ? { ...b.preview, error: result.error } : result;
        if (!result.error && result.count) {
          b.applied = true;
          const undo = action('undo', trPlan('撤销本次', 'Undo batch'), () => {
            if (batchCurrent(b) && self.undo()) return;
            draw();
          }, false);
          const inspect = action('inspect', trPlan('查看草案', 'View draft'), then(() => self.openPage('build', null, { root: true })));
          const msg = trPlan(result.count + ' 站已加入草案，尚未施工。', 'Added to draft · ' + result.count + (result.count === 1 ? ' stop' : ' stops'));
          panel.replaceChildren(h('div', { class: 'mc-plan-title' }, ic('check', 18), h('b', null, msg)),
            hint(trPlan('草案合计 ', 'Draft total ') + U.fmtMoney(g.draftEval().total)),
            h('div', { class: 'mc-plan-actions' }, undo, inspect));
        }
        render();
        if (b.applied) content.scrollTop = 0;
        else summary.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      };
      const render = () => {
        const { plan, preview } = b, platform = plan.plan.platforms[0];
        const cars = (M.sysOf(L)?.carsBySize || CFG.metro.carsBySize)[platform.pl];
        const floor = n => n ? CM.StationDesign.label(n) : trPlan('地面', 'G');
        spec.replaceChildren(hint(trPlan('站厅 ', 'Hall ') + floor(plan.plan.hall)), hint(trPlan('站台 ', 'Platform ') + floor(platform.floor)),
          hint(M.pfName[platform.pf]), hint(cars + trPlan(' 节', ' cars')));
        for (const button of scopes.children) button.setAttribute('aria-pressed', String(button.dataset.scope === b.scope));
        if (!preview) status();
        else if (!b.applied) {
          const message = trPlan('预计 ' + preview.count + ' 站 · 跳过 ' + preview.skipped + ' 站', preview.count + (preview.count === 1 ? ' stop · ' : ' stops · ') + preview.skipped + ' skipped');
          const accept = action('apply', trPlan('加入草案', 'Add to draft'), apply);
          accept.disabled = !preview.count || !!preview.error;
          summary.replaceChildren(h('div', null, hint(message), h('strong', null, trPlan('预计增量 ', 'Est. change ') + U.fmtMoney(preview.cost))),
            h('div', { class: 'mc-plan-actions' }, action('edit', trPlan('重选', 'Edit'), reset, false), accept));
          if (preview.error) summary.append(hint(preview.error, true));
          else if (preview.count) summary.append(hint(trPlan('费用以最终建设草案为准。', 'Final cost is shown in the draft.')));
        }
        const manual = b.scope === 'manual' && !preview;
        const rows = preview?.rows || (manual ? stops : chosen());
        list.hidden = !rows.length;
        list.replaceChildren(...rows.map(s => {
          const reason = s.reason || (s.type !== plan.type ? trPlan('建设方式不同', 'Different structure') : '');
          const label = h('div', { class: 'mc-plan-name' }, h('b', null, s.name),
            h('small', null, type(s.type), s.fresh ? trPlan(' · 草案新站', ' · New') : ''));
          const meta = reason ? hint(reason, true) : preview && s.changed ? hint(U.fmtMoney(s.cost)) : null;
          if (!manual || reason) return h('div', { class: 'mc-plan-row' }, label, meta);
          const check = h('input', { type: 'checkbox', 'data-stop': s.sid, checked: b.picked.has(s.sid) });
          check.addEventListener('change', () => {
            if (check.checked) b.picked.add(s.sid); else b.picked.delete(s.sid);
            status(); I18(summary);
          });
          return h('label', { class: 'mc-plan-row' }, check, label);
        }));
        if (panel.isConnected) { I18(panel); I18(list); }
      };
      function reset() {
        b.preview = null;
        for (const s of stops) if (!available(s)) b.picked.delete(s.sid);
        render();
      }
      for (const [key, label] of [['all', trPlan('全部普通站', 'All stops')], ['draft', trPlan('草案新站', 'New stops')], ['manual', trPlan('手动选择', 'Pick stops')]]) {
        scopes.append(h('button', { type: 'button', 'data-scope': key, onclick: () => { b.scope = key; reset(); } }, label));
      }
      select.addEventListener('change', () => {
        b.plan = plans.find(x => String(x.id) === select.value) || b.plan;
        reset();
      });
      panel.append(select, spec, scopes, note, summary);
      reset();
      setContent([panel, list]);
    };
    const lineDetail = function () {
      const net = nets(), lid = st.id, L = net.lines[lid], rootCrumb = st.root === 'transit' ? [transit.label(), goBack] : ['线路管理', function () { setRoot('lines'); }];
      if (!L) { const inDraft = !!g.net.lines[lid]; setBar([rootCrumb, ['线路已不存在']]); setContent([inDraft ? empty('route', '这条线路在当前草案里已并入其他线路或拆除', '确认或放弃草案后再查看。') : empty('route', '线路已不存在')]); return; }
      setBar([rootCrumb, [L.name]]);
      const official = !!g.net.lines[lid], tp = M.lineTopo(net, lid);
      let row = lineRows().find(function (r) { return r.lid === lid; }) || { lid: lid, L: L, tp: tp, km: 0, st: 0, kmh: 0, riders: 0, lf: 0, avail: 0, need: 0, svcs: 0 };
      // 有草案时走向、长度、车站数按草案（贯通、拆开确认前页面不能一半新一半旧），客流仍是运营中的数据
      if (net !== g.net) { let km = 0; for (const sg of M.lineSegs(net, lid)) km += M.segGeom(net, sg, g.city).lenM / 1000; row = Object.assign({}, row, { L: L, tp: tp, km: km, st: (tp.stations || []).length, kmh: M.lineKmh(L) }); }
      const headCard = h('section', { class: 'mc-card mc-dh' },
        h('button', { class: 'mc-swatch', style: lineColor(L), 'aria-label': '修改线路颜色', 'data-tip': '修改线路颜色', onclick: function (e) { if (CM.Quick) CM.Quick.popColor(lid, e.currentTarget); } }, M.lineBadge(L)),
        h('div', { class: 'mc-dh-t' },
          nameInput(L.name, 14, '线路名称', function (el) { const v = el.value.trim(); if (v && v !== L.name) self.setLineLook(lid, { name: v }); else el.value = L.name; }),
          h('div', { class: 'mc-meta' }, official ? tag(lineState(row)) : tag(['', '草案']), transit?.badge(L), h('span', null, M.TOPO_NAME[tp.topo]), h('span', null, ends(row, net)))),
        official ? h('button', { class: 'iconbtn sm', 'aria-label': '在地图上定位这条线路', 'data-tip': '在地图上定位这条线路', onclick: then(function () { A.locate(g, self, { kind: 'line', id: lid }); }) }, ic('locate', 16)) : null,
        h('button', { class: 'iconbtn sm', 'aria-label': '线路编辑', 'data-tip': '贯通、拆开、支线与区段调整', onclick: then(function () { self.openObj('line', lid, 'build'); }) }, ic('pencil', 16)));
      const lrows = A.rows(g, 'l', lid), prevRow = lrows.length > 1 ? lrows[lrows.length - 2] : null;
      const kpis = h('div', { class: 'mc-kpis' },
        kpi('长度', U.fmtNum(row.km, 1) + ' km'), kpi('车站', row.st + ' 座'), kpi('运行速度', row.kmh + ' km/h'),
        kpi('日客运量', row.calc ? '计算中' : (row.riders ? U.fmtPeople(row.riders) : '—'), prevRow && !row.calc ? deltaEl(row.riders, prevRow[1], true) : null), kpi('高峰满载', row.calc ? '计算中' : (row.noTrain ? '早高峰无列车' : pctText(row.lf)), prevRow && !row.calc && !row.noTrain ? deltaEl(row.lf * 100, prevRow[2], false) : null, row.calc || row.noTrain ? '' : loadCls(row.lf)), kpi('列车', row.avail + ' / ' + row.need, '配属 / 高峰需要', row.need > row.avail ? 'warn' : ''));
      const lineSt = (tp.stations || []).map(function (id) { return net.stations[id]; }).filter(Boolean);
      const preview = h('div', { class: 'mc-cols' },
        h('section', { class: 'mc-card' }, cardHead('线路预览', official ? '点击在地图上定位' : '草案'), lineSt.length ? mapEl({ fit: boundsOf(lineSt), focus: lid, onClick: official ? then(function () { A.locate(g, self, { kind: 'line', id: lid }); }) : null }) : h('div', { class: 'mc-none' }, '这条线路还没有车站')),
        lineMetricCard(lid));
      const bar2 = tabBar('line', [['info', '断面客流'], ['ops', '列车运营'], ['st', '车站列表']], official, 'st'), nodes = [headCard, templateEntry(lid), kpis, preview, official ? fxCard('l', lid) : null, bar2], tab = st.tab.line;
      if (tab === 'ops') { const body = h('section', { class: 'mc-card mc-pad' }); if (g.fleet && F) self.lineOpsTab(body, lid); nodes.push(body); }
      else if (tab === 'st') nodes.push(stopTables(row, net));
      else {
        const mnet = g.model.net, W = g.model.weights(g.clock.minute);
        const routes = mnet ? mnet.C.routes.map(function (r, i) { return [r, i]; }).filter(function (a) { return a[0].lineId === lid; }) : [];
        if (routes.length) nodes.push(h('section', { class: 'mc-card' }, cardHead('早高峰各区段满载率', '工作日早高峰 · 任务和排行用的都是这组数据'), h('div', { class: 'mc-pad' }, self.crowdTable(lid, 12))));
        for (const it of routes) {
          const [rt,r]=it, en=CM.I18n?.get?.()==='en';
          const timing = d => {
            const f=g.model.freqAt(r,W,d);
            if(!(f>0))return en?'No service':'停运';
            const headway=U.fmtNum(60/f,1), cycle=U.fmtNum(g.model.cycleAt(r,W,d)/60,1);
            return en?headway+' min · '+cycle+' min cycle':'间隔 '+headway+' 分钟 · 周转 '+cycle+' 分钟';
          };
          const detail=rt.loop?(en?'CW ':'顺行 ')+timing(0)+(en?' / CCW ':' / 逆行 ')+timing(1):timing(0);
          nodes.push(h('section', { class: 'mc-card' }, cardHead(rt.label,detail), h('div', { class: 'mc-pad' }, self.loadChart(rt,r,W))));
        }
        if (!routes.length) nodes.push(h('section', { class: 'mc-card' }, empty('train', '还没有运营数据', '线路开通后在这里看各区段的客流。')));
      }
      setContent(nodes);
    };

    // ---------------- 车站管理 ----------------
    const stationCols = [
      { key: 'name', label: '车站', value: function (r) { return r.s.name; }, cell: function (r) { return h('b', { class: 'mc-trunc' }, r.s.name); } },
      { key: 'size', label: '规模', desc: true, value: function (r) { return SIZE_ORDER[r.next || r.s.size]; }, cell: function (r) { return r.next ? h('span', { class: 'mc-next', 'data-tip': '已加入草案，确认建设后生效' }, CFG.metro.sizeName[r.s.size] + ' → ' + CFG.metro.sizeName[r.next], h('small', null, '草案')) : CFG.metro.sizeName[r.s.size]; } },
      { key: 'xfer', label: '线路', desc: true, value: function (r) { return r.lines.length; }, cell: function (r) { return h('span', { class: 'mc-lbs' }, r.lines.slice(0, 6).map(function (l) { return g.net.lines[l] ? lb(g.net.lines[l]) : null; })); } },
      { key: 'flow', label: '日客流', cls: 'num', desc: true, value: function (r) { return r.flow; }, cell: function (r) { return r.flow ? U.fmtPeople(r.flow) : '—'; } },
      { key: 'load', label: '高峰负荷', desc: true, value: function (r) { return r.load; }, cell: function (r) { return loadBar(r.load); } },
      { key: 'tod', label: '商业开发', cls: 'opt pro', desc: true, value: function (r) { return r.s.tod || 0; }, cell: function (r) { return r.s.tod ? '第 ' + r.s.tod + ' 级' : '—'; } },
      { key: 'state', label: '状态', cell: function (r) { return tag(stationState(r)); } },
      { key: 'go', label: '', cls: 'mc-act', cell: function (r) { return locateBtn('station', r.sid, '在地图上定位这座车站'); } },
    ];
    // 车站管理（v2.7）：可按线路筛选；点「批量操作」后出现勾选框，批量调整规模（进草案）、商业开发（确认后扣款）和车站装修（免费）
    const selCol = { key: 'sel', label: '', cls: 'mc-chk', cell: function (r) {
      const c = h('input', { type: 'checkbox', 'aria-label': '选择' + r.s.name, 'data-silent': '1' }); c.checked = st.sel.has(r.sid);
      c.addEventListener('click', function (e) { e.stopPropagation(); st.ask = 0; if (c.checked) st.sel.add(r.sid); else st.sel.delete(r.sid); if (st.syncBatch) st.syncBatch(); });
      return c;
    } };
    const stationsView = function () {
      setBar([['车站管理']]);
      const rows = stationRows(), over = rows.filter(function (r) { return r.load > 1; }), xfer = rows.filter(function (r) { return r.lines.length > 1; }), dev = rows.filter(function (r) { return r.s.tod; }), host = h('section', { class: 'mc-card' }), pager = h('div', { class: 'mc-pager' });
      const base = { all: rows, over: over, xfer: xfer, dev: dev }[st.f.stations];
      if (st.lineF !== 'all' && !g.net.lines[st.lineF]) st.lineF = 'all';
      for (const sid of Array.from(st.sel)) if (!g.net.stations[sid]) st.sel.delete(sid);
      let list = [];
      const lineSel = CM.UI.dropdown({ cls: 'mc-sel', label: '按线路筛选', value: st.lineF, items: [['all', '全部线路']].concat(M.sortIds(Object.keys(g.net.lines)).map(function (lid) { return [lid, g.net.lines[lid].name, g.net.lines[lid]]; })) });
      lineSel.addEventListener('change', function () { st.lineF = lineSel.value; st.page = 0; fill(); });
      // 批量操作栏：已选数量、全选当前筛选结果、设为某一规模
      const batch = h('div', { class: 'mc-batch' });
      const sizes = M.sizeList(g.clock.y), mc = CFG.metro;
      const applySize = function (sz) {
        const ids = Array.from(st.sel), was = g.draft ? g.draftEval().total : 0;
        let n = 0;
        const r = g.edit(function (net) { for (const id of ids) { const s = net.stations[id]; if (s && s.size !== sz) { M.setHall(s, sz); n++; } } });   // v3.7：只改站厅，站台长度不变
        if (r && r.error) { self.toast(r.error, 'bad'); return; }
        if (!n) { self.toast('所选车站的站厅已经都是' + mc.sizeName[sz], 'info'); return; }
        const cost = g.draftEval().total - was;
        self.toast('已把 ' + n + ' 座车站的站厅改为' + mc.sizeName[sz] + '，加入草案' + (cost > 0 ? '（约 ' + U.fmtMoney(cost) + '）' : '') + '，确认建设后生效，可以撤销', 'good', { label: '确认建设', fn: function () { const can = g.canConfirm(); if (can.ok) self.confirmDraft(); else self.toast(can.reason, 'bad'); } });
      };
      // 批量设站台长度（v3.7）
      const applyPlat = function (pl) {
        const ids = Array.from(st.sel), was = g.draft ? g.draftEval().total : 0;
        let n = 0;
        const r = g.edit(function (net) { for (const id of ids) { const s = net.stations[id]; if (s && M.platLen(s) !== pl) { M.setPlatLen(s, pl); n++; } } });
        if (r && r.error) { self.toast(r.error, 'bad'); return; }
        if (!n) { self.toast('所选车站的站台已经都是 ' + mc.carsBySize[pl] + ' 节', 'info'); return; }
        const cost = g.draftEval().total - was;
        self.toast('已把 ' + n + ' 座车站的站台改为 ' + mc.carsBySize[pl] + ' 节，加入草案' + (cost > 0 ? '（约 ' + U.fmtMoney(cost) + '）' : '') + '，确认建设后生效，可以撤销', 'good', { label: '确认建设', fn: function () { const can = g.canConfirm(); if (can.ok) self.confirmDraft(); else self.toast(can.reason, 'bad'); } });
      };
      const T = CM.TOD, levels = T.LEVELS.map(function (L, l) { return l; }).filter(Boolean);
      const applyDecor = function (patch, renov) {
        const n = self.applyBatchDecor(Array.from(st.sel), patch, renov);
        if (n) self.toast(renov ? '已把 ' + n + ' 座车站按 ' + g.clock.y + ' 年的风格翻新' : '已更新 ' + n + ' 座车站的外观', 'good');
        st.syncBatch();
      };
      const decorSel = function (key, title) {
        const d = CM.UI.dropdown({ cls: 'mc-sel', label: title, value: '', items: [['', title]].concat(CM.UI.DECOR[key]) });
        d.addEventListener('change', function () { if (d.value) applyDecor({ [key]: d.value }); });
        return d;
      };
      const group = function (name) { return h('div', { class: 'mc-batch-g' }, h('span', { class: 'mc-batch-k' }, name), Array.prototype.slice.call(arguments, 1)); };
      const opsBar = function () {
        const ids = Array.from(st.sel);
        const swatch = function (c, label) { return h('button', { class: 'dec-sw' + (c ? '' : ' line'), style: c ? { background: c } : null, 'aria-label': c || '线路色', 'data-tip': c ? null : '线路色', onclick: function () { applyDecor({ color: c }); } }, c ? null : label); };
        return h('div', { class: 'mc-batch-ops' },
          group('站厅规模', h('div', { class: 'seg-ctl sm' }, sizes.map(function (sz) { return h('button', { 'data-sz': sz, 'data-tip': mc.sizeName[sz] + '站厅：进出站 ' + U.fmtInt(mc.stationCap[sz]) + ' 人次/时（站台长度不变）', onclick: function () { applySize(sz); } }, mc.sizeName[sz]); }))),
          group('站台长度', h('div', { class: 'seg-ctl sm' }, M.PL_LIST.map(function (pl) { return h('button', { 'data-pl': pl, 'data-tip': '站台最长停 ' + mc.carsBySize[pl] + ' 节编组（轻轨、电车按本制式的节数）', onclick: function () { applyPlat(pl); } }, mc.carsBySize[pl] + ' 节'); }))),
          group('商业开发', h('div', { class: 'seg-ctl sm' }, levels.map(function (l) { const q = self.batchTodQuote(ids, l); return h('button', { class: st.ask === l ? 'on' : '', 'data-tod': String(l), disabled: q.items.length ? null : true, 'data-tip': q.items.length ? '可开发 ' + q.items.length + ' 座，约 ' + U.fmtMoney(q.cost) : '所选车站都已达到这一等级或还没有接入运营线路', onclick: function () { st.ask = st.ask === l ? 0 : l; st.syncBatch(); } }, T.LEVELS[l].name); }))),
          group('车站装修', decorSel('style', '建筑风格'), decorSel('art', '公共艺术'), decorSel('sign', '标识风格'),
            h('div', { class: 'dec-colors mc-batch-sw', 'aria-label': '主题色' }, [swatch(null, CM.I18n && CM.I18n.get() === 'en' ? 'L' : '线')].concat(CM.UI.DECOR_COLORS.map(function (c) { return swatch(c); }))),
            h('button', { class: 'btn sm', 'data-batch': 'renov', 'data-tip': '外观改为随年代，并按当前年代翻新', onclick: function () { applyDecor({ style: 'auto' }, true); } }, '翻新为当代外观'),
            h('button', { class: 'btn sm ghost', 'data-batch': 'reset', onclick: function () { applyDecor({ style: 'auto', color: null, art: 'none', sign: 'std' }); } }, '恢复默认')));
      };
      // 商业开发要花钱且不退还：先在操作栏里报总价，确认后才扣款
      const askBar = function () {
        const q = self.batchTodQuote(Array.from(st.sel), st.ask), L = T.LEVELS[st.ask];
        return h('div', { class: 'mc-batch-ask' },
          h('span', null, '为 ' + q.items.length + ' 座车站开发「' + L.name + '」，一次投入约 ' + U.fmtMoney(q.cost) + '。开发后只能升级，不退还。'),
          q.loss ? h('span', { class: 'mc-warn' }, '按目前客流，其中 ' + q.loss + ' 座每月亏损。') : null,
          q.skip ? h('span', { class: 'mc-dim' }, '另有 ' + q.skip + ' 座已达到这一等级或还没有接入运营线路，不受影响。') : null,
          h('span', { class: 'grow' }),
          h('button', { class: 'btn sm primary', 'data-batch': 'tod-ok', onclick: function () {
            const r = self.applyBatchTod(q);
            if (r.error) { self.toast(r.error, 'bad'); return; }
            st.ask = 0; self.toast(r.n + ' 座车站开始' + L.name + '，一次投入约 ' + U.fmtMoney(q.cost), q.loss ? 'warn' : 'good'); draw();
          } }, '确认开发'),
          h('button', { class: 'btn sm ghost', onclick: function () { st.ask = 0; st.syncBatch(); } }, '取消'));
      };
      st.syncBatch = function () {
        if (!st.batch) { batch.replaceChildren(); batch.hidden = true; return; }
        batch.hidden = false;
        const n = st.sel.size, inList = list.filter(function (r) { return st.sel.has(r.sid); }).length;
        // 原生 replaceChildren 会把 null 写成文字 "null"，只传实际存在的节点
        batch.replaceChildren.apply(batch, [
          h('b', null, n ? '已选 ' + n + ' 座车站' : '勾选车站后可以批量操作'),
          h('button', { class: 'btn sm ghost', disabled: list.length && inList < list.length ? null : true, onclick: function () { st.ask = 0; for (const r of list) st.sel.add(r.sid); fill(); } }, '全选当前 ' + list.length + ' 座'),
          n ? h('button', { class: 'btn sm ghost', onclick: function () { st.ask = 0; st.sel.clear(); fill(); } }, '取消选择') : null,
          n ? opsBar() : null,
          n && st.ask ? askBar() : null].filter(Boolean));
        I18(batch);
      };
      const fill = function () {
        const q = st.q.stations.toLowerCase();
        list = base.filter(function (r) { return matches(r.s.name, q) && (st.lineF === 'all' || r.lines.indexOf(st.lineF) >= 0); });
        const pages = Math.max(1, Math.ceil(list.length / PAGE));
        st.page = Math.min(st.page, pages - 1);
        host.replaceChildren(list.length ? table('stations', st.batch ? [selCol].concat(stationCols) : stationCols, list, function (r) { if (!st.batch) { openStation(r.sid); return; } st.ask = 0; if (st.sel.has(r.sid)) st.sel.delete(r.sid); else st.sel.add(r.sid); fill(); }, fill, function (r) { return { 'data-sid': r.sid }; }) : (rows.length ? empty('search', '没有符合条件的车站') : empty('metro', '还没有车站', '回到地图用「建站」或「绘线」放下第一座车站。')));
        pager.replaceChildren.apply(pager, pages > 1 ? [h('span', null, '共 ' + list.length + ' 座'), h('span', { class: 'grow' }), h('button', { class: 'btn sm', disabled: st.page > 0 ? null : true, onclick: function () { st.page--; fill(); content.scrollTop = 0; } }, '上一页'), h('span', { class: 'mc-pageno' }, (st.page + 1) + ' / ' + pages), h('button', { class: 'btn sm', disabled: st.page < pages - 1 ? null : true, onclick: function () { st.page++; fill(); content.scrollTop = 0; } }, '下一页')] : []);
        st.syncBatch();
        I18(host); I18(pager);
      };
      fill();
      const devMap = st.f.stations === 'dev' && dev.length ? h('section', { class: 'mc-card' }, cardHead('已开发车站分布', '圆点越大，开发等级越高'), mapEl({ fit: boundsOf(Object.values(g.net.stations)), tods: dev, minW: 40 })) : null;
      const tools = toolbar('stations', [['all', '全部', rows.length], ['over', '过载', over.length], ['xfer', '换乘站', xfer.length], ['dev', '已开发', dev.length]], '搜索车站', fill);
      tools.insertBefore(lineSel, tools.querySelector('.grow'));
      tools.insertBefore(h('button', { class: 'btn sm' + (st.batch ? ' primary' : ''), 'data-batch': 'toggle', 'aria-pressed': st.batch ? 'true' : 'false', 'data-tip': '勾选多座车站，一起调整规模、商业开发和装修', onclick: function () { sfx('tap'); st.batch = !st.batch; st.ask = 0; if (!st.batch) st.sel.clear(); draw(); } }, ic('check', 14), st.batch ? '退出批量' : '批量操作'), tools.querySelector('.grow'));
      setContent([tools, batch, devMap, host, pager]);
    };
    const stationDetail = function () {
      const net = nets(), sid = st.id, s = net.stations[sid], rootCrumb = ['车站管理', function () { setRoot('stations'); }];
      if (!s) { setBar([rootCrumb, ['车站已不存在']]); setContent([empty('metro', '车站已不存在')]); return; }
      setBar([rootCrumb, [s.name]]);
      const official = !!g.net.stations[sid], ls = M.stationLines(net, sid).map(function (l) { return net.lines[l]; }).filter(Boolean);
      const C = g.model.net ? g.model.net.C : null, k = C ? C.sIndex.get(sid) : undefined, sd = g.model.stDaily, sw = g.model.stDailyWk, serviced = k !== undefined && !!C.serviced[k], live = serviced && sd && !g.model.dailyStale && k < sd.inn.length;
      const wk = live && sw ? CM.Model.stBottleneck(sw, k, C)?.worst : null;
      const cap = wk ? wk.cap : CFG.metro.stationCap[s.size], peak = wk ? wk.peak : (live && sw ? sw.peak[k] : 0), load = live && sw ? CM.Model.stRatio(sw, k, C) : 0, kind = s.lv ? M.levelsText(M.stationLevels(net, sid)) : CFG.metro.typeName[s.type], I = official ? self.todInfo(sid) : null;
      const cars = M.platCars(net, sid);
      const headCard = h('section', { class: 'mc-card mc-dh' },
        h('span', { class: 'mc-swatch mc-st' }, ic('metro', 22)),
        h('div', { class: 'mc-dh-t' },
          nameInput(s.name, 16, '车站名称', function (el) { const r = self.setStationName(sid, el.value); if (r && r.error) { self.toast(r.error, 'bad'); el.value = s.name; } }),
          h('div', { class: 'mc-meta' }, official ? tag(stationState({ live: serviced, load: load })) : tag(['', '草案']), h('span', null, CFG.metro.sizeName[s.size] + '站厅 · ' + cars + ' 节站台'), h('span', null, kind),
            ls.map(function (L) { return h('button', { class: 'mc-chip', 'data-tip': '打开线路', onclick: function () { openLine(L.id); } }, lb(L), L.name); }))),
        official ? h('button', { class: 'iconbtn sm', 'aria-label': '在地图上定位这座车站', 'data-tip': '在地图上定位这座车站', onclick: then(function () { A.locate(g, self, { kind: 'station', id: sid }); }) }, ic('locate', 16)) : null);
      const kpis = live ? h('div', { class: 'mc-kpis' },
        kpi('日进站', U.fmtPeople(sd.inn[k])), kpi('日出站', U.fmtPeople(sd.out[k])), kpi('日换乘', U.fmtPeople(sd.xfer[k])),
        kpi('高峰负荷', U.fmtPct(load, 0), (wk ? stationLoadName(wk) + ' ' : '') + U.fmtInt(peak) + ' / ' + U.fmtInt(cap) + (CM.I18n?.get?.()==='en'?' trips/h':' 人次/时'), loadCls(load)),
        kpi('站厅与站台', CFG.metro.sizeName[s.size], cars + ' 节站台 · ' + M.pfName[M.platForm(s)]),
        I ? kpi('商业开发', I.lv ? '第 ' + I.lv + ' 级' : '未开发', I.lv ? '每月净 ' + U.fmtMoney(I.net(I.lv)) : '') : null) : null;
      const designable=!s.portal && !!CM.StationStudio;
      const tabs=[['info','拥挤诊断'],['build','站厅与站台'],['tod','商业开发']];
      if (!designable) tabs.push(['decor','车站装修']);
      else if (st.tab.station==='decor') st.tab.station='build';
      const bar2 = tabBar('station', tabs, official, 'build'), tab = st.tab.station, refresh = function () { draw(); };
      const artCap = CFG.metro.sizeName[s.size] + '站厅 · ' + kind + ' · ' + cars + ' 节站台' + (s.tod ? ' · 商业第 ' + s.tod + ' 级' : '');
      const preview = h('div', { class: 'mc-cols' },
        h('section', { class: 'mc-card' }, cardHead('位置预览', '圆圈为步行可达范围'), mapEl({ fit: [s.x - 10, s.y - 7, s.x + 10, s.y + 7], minW: 24, station: sid, onClick: official ? then(function () { A.locate(g, self, { kind: 'station', id: sid }); }) : null })),
        h('section', { class: 'mc-card' }, cardHead('车站示意', artCap, designable?h('button',{class:'btn sm ghost mc-open-decor','aria-haspopup':'dialog',onclick:()=>self.openStationDesign(sid,'decor')},ic('palette',14),trPlan('装修','Decor')):null), h('div', { class: 'st-artbox', html: stationArt(s, ls) })));
      const charts = live ? h('div', { class: 'mc-cols' }, flowMix(sd.inn[k], sd.out[k], sd.xfer[k]), stationMetricCard(sid)) : null;
      const nodes = [headCard, kpis, preview, charts, official ? fxCard('s', sid) : null, bar2];
      if (tab === 'build') nodes.push(h('section', { class: 'mc-card mc-pad' }, self.stationBuild(sid)));
      else if (tab === 'tod') nodes.push(h('section', { class: 'mc-card mc-pad' }, self.todBody(sid, refresh)));
      else if (tab === 'decor') nodes.push(h('section', { class: 'mc-card mc-pad' }, self.decorBody(sid, refresh)));
      else if (!live) nodes.push(h('section', { class: 'mc-card' }, empty('metro', serviced ? '客流数据计算中' : '还没有接入运营线路', '线路开通后在这里看客流与拥挤诊断。')));
      else { const diag = self.crowdBlock(sid, k); nodes.push(h('section', { class: 'mc-card' + (diag ? ' mc-pad' : '') }, diag || empty('check', '暂无诊断', '客流数据更新后显示。'))); }
      setContent(nodes);
    };

    // ---------------- 列车管理 ----------------
    // ---------------- 财务（v3.0 玩家建议）：每条线路、每座车站的月收支，车站的商业开发（TOD）也在这里 ----------------
    const money = function (v) { return h('span', { class: v < 0 ? 'mc-warn' : '' }, (v < 0 ? '−' : '') + U.fmtMoney(Math.abs(v))); };
    const finLCols = [
      { key: 'name', label: '线路', value: function (r) { return r.L.name; }, cell: function (r) { return h('span', { class: 'mc-obj' }, lb(r.L), h('b', null, r.L.name)); } },
      { key: 'riders', label: '日客运量', cls: 'num', desc: true, value: function (r) { return r.riders; }, cell: function (r) { return r.riders ? U.fmtPeople(r.riders) : '—'; } },
      { key: 'fare', label: '月票款', cls: 'num', desc: true, value: function (r) { return r.fare; }, cell: function (r) { return U.fmtMoney(r.fare); } },
      { key: 'com', label: '商业收入', cls: 'num opt', desc: true, value: function (r) { return r.com; }, cell: function (r) { return r.com ? U.fmtMoney(r.com) : '—'; } },
      { key: 'cost', label: '运营成本', cls: 'num', desc: true, value: function (r) { return r.cost; }, cell: function (r) { return h('span', { 'data-tip': '列车 ' + U.fmtMoney(r.train) + ' · 车站 ' + U.fmtMoney(r.station) + (r.todCost ? ' · 商业 ' + U.fmtMoney(r.todCost) : '') }, U.fmtMoney(r.cost)); } },
      { key: 'net', label: '月盈亏', cls: 'num', value: function (r) { return r.net; }, cell: function (r) { return money(r.net); } },
      { key: 'rec', label: '票款覆盖', cls: 'num opt', desc: true, value: function (r) { return r.rec; }, cell: function (r) { return U.fmtPct(r.rec, 0); } },
      { key: 'go', label: '', cls: 'mc-act', cell: function (r) { return locateBtn('line', r.lid, '在地图上定位这条线路'); } },
    ];
    const toggleFinanceTod = function (id) {
      st.todOpen = st.todOpen === id ? null : id;
      draw();
      if (st.todOpen) {
        content.querySelector('#mc-fin-tod').scrollIntoView({ block: 'start' });
      } else {
        const button = Array.from(content.querySelectorAll('[data-fin-tod]')).find(function (b) { return b.dataset.finTod === id; });
        if (button) {
          button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          button.focus({ preventScroll: true });
        }
      }
    };
    const finSCols = [
      { key: 'name', label: '车站', value: function (r) { return r.name; }, cell: function (r) { return h('span', { class: 'mc-obj' }, r.lines.map(function (l) { return g.net.lines[l] ? lb(g.net.lines[l]) : null; }), h('b', null, r.name)); } },
      { key: 'flow', label: '日客流', cls: 'num', desc: true, value: function (r) { return r.flow; }, cell: function (r) { return U.fmtPeople(r.flow); } },
      { key: 'fare', label: '月票款', cls: 'num', desc: true, value: function (r) { return r.fare; }, cell: function (r) { return U.fmtMoney(r.fare); } },
      { key: 'ops', label: '车站运营', cls: 'num opt', desc: true, value: function (r) { return r.ops; }, cell: function (r) { return U.fmtMoney(r.ops); } },
      { key: 'lv', label: '商业开发', desc: true, value: function (r) { return r.lv; }, cell: function (r) { return r.lv ? CM.TOD.LEVELS[r.lv].name + ' · ' + U.fmtMoney(r.com - r.todCost) + '/月' : '未开发'; } },
      { key: 'net', label: '月盈亏', cls: 'num', value: function (r) { return r.net; }, cell: function (r) { return money(r.net); } },
      { key: 'tod', label: '', cls: 'mc-act', cell: function (r) { return h('button', { class: 'btn sm', 'data-fin-tod': r.id, 'aria-expanded': st.todOpen === r.id ? 'true' : 'false', 'aria-controls': st.todOpen === r.id ? 'mc-fin-tod' : null, onclick: function (e) { e.stopPropagation(); toggleFinanceTod(r.id); } }, r.lv >= CM.TOD.LEVELS.length - 1 ? '商业详情' : (r.lv ? '升级商业' : '商业开发')); } },
    ];
    const financeView = function () {
      setBar([['财务']]);
      const tab = st.tab.finance || (st.tab.finance = 'lines'), D = CM.Finance ? CM.Finance.compute(g) : null;
      const tabs = h('div', { class: 'mc-tools' }, h('div', { class: 'seg-ctl sm', role: 'tablist' }, [['lines', '线路收支'], ['stations', '车站收支与商业开发']].map(function (x) { return h('button', { class: tab === x[0] ? 'on' : '', role: 'tab', 'data-silent': '1', onclick: function () { if (st.tab.finance !== x[0]) sfx('tab'); st.tab.finance = x[0]; draw(); } }, x[1]); })));
      if (!D || !D.ready) { setContent([tabs, h('section', { class: 'mc-card' }, empty('coin', '收支计算中', '线路运营后，这里按月显示每条线路、每座车站的票款、成本与盈亏。'))]); return; }
      const T = D.tot, cost = T.train + T.station + T.todCost, net = T.fare + T.com - cost;
      const sum = h('section', { class: 'mc-card mc-pad' }, h('div', { class: 'mc-kpis' },
        kpi('月票款', U.fmtMoney(T.fare), '按当前客流估算'), kpi('商业收入', U.fmtMoney(T.com), '车站商业开发'), kpi('运营成本', U.fmtMoney(cost), '列车 ' + U.fmtMoney(T.train) + ' · 车站 ' + U.fmtMoney(T.station)),
        kpi('月盈亏', (net < 0 ? '−' : '') + U.fmtMoney(Math.abs(net)), cost > 0 ? '票款覆盖 ' + U.fmtPct(T.fare / Math.max(1e-9, T.train + T.station), 0) : '', net < 0 ? 'warn' : '')),
        h('div', { class: 'tiny muted', style: { marginTop: '6px' } }, '按周平均日 × 30.4 天估算。线路按乘客公里分票款，车站按进站人次 × 全网平均票价计算。列车按车厢公里计费，计入车型、车龄及线路系数。换乘站的运营费和商业收支由各线平分。实际收支以每月账目为准。'));
      const prev = content.querySelector('.mc-fin-table');
      const left = prev && prev.dataset.tab === tab ? prev.scrollLeft : 0;
      const host = h('section', { class: 'mc-card mc-fin-table', 'data-tab': tab });
      let details = null;
      if (tab === 'lines') host.appendChild(D.lines.length ? table('finL', finLCols, D.lines, function (r) { openLine(r.lid); }, draw) : empty('route', '还没有运营线路'));
      else {
        host.appendChild(D.stations.length ? table('finS', finSCols, D.stations, function (r) { openStation(r.id); }, draw) : empty('metro', '还没有运营车站'));
        if (st.todOpen && g.net.stations[st.todOpen]) details = h('section', { id: 'mc-fin-tod', class: 'mc-card' },
          cardHead('商业开发 · ' + g.net.stations[st.todOpen].name, '投入后只能升级，不退还', h('button', { class: 'btn sm ghost', onclick: function () { toggleFinanceTod(st.todOpen); } }, '收起')),
          h('div', { class: 'mc-pad' }, self.todBody(st.todOpen, function () { CM.Finance._c = null; draw(); })));
      }
      setContent([tabs, sum, details, host]);
      host.scrollLeft = left;
    };
    const takeoverView = function () { setBar([['铁路接管']]); setContent(CM.Takeover.opsView(g, self, { kpi: kpi, cardHead: cardHead, empty: empty, redraw: function () { const t = content.scrollTop; draw(); content.scrollTop = t; }, toast: function (m, k) { self.toast(m, k); } })); };
    const fleetView = function () {
      setBar([['列车管理']]);
      const pg = self.page_fleet ? self.page_fleet() : null;
      setContent([h('section', { class: 'mc-card' + (pg ? ' mc-pad' : '') }, pg ? pg.el : empty('train', '还没有列车', '线路运营后在这里管理列车。'))]);
    };

    // ---------------- 票价管理（v2.7）：只管票价；收支、财政和融资在顶栏「资金」打开的右侧面板 ----------------
    let fareEditor;
    const fareView = function () {
      st.tab.fare = 'fare';
      setBar([['票价管理']]);
      fareEditor = self.fareEditor();
      const body = h('section', { class: 'mc-card mc-fare' }, fareEditor);
      setContent([self.tip1('fare'), body, h('button', { class: 'linkbtn mc-fin-link', onclick: then(function () { self.finTab = 'ov'; self.openPage('finance', 'ov', { root: true }); }) }, ic('coin', 14), '收支、财政和融资在顶栏「资金」', ic('chev', 14))]);
    };

    // ---------------- 口岸管理（v2.7，城市连接）：接驳口状态、跨境附加费、切换到对岸、对岸线网 ----------------
    const gatesView = function () {
      const CL = CM.CityLink, L = CL.info(), list = CL.gates(g).filter(function (q) { return q.open; }), E = g.econ, mn = CL.modeName(g.mode), other = CL.latest(g.mode), on = list.filter(function (q) { return q.link; }), R = CL.feeRange(g), div = CFG.money.div || 1;
      setBar([[L.frontier ? '城际联通' : '口岸管理']]);
      const total = on.reduce(function (s, q) { return s + q.total; }, 0), riders = on.reduce(function (s, q) { return s + q.riders; }, 0);
      const kpis = h('div', { class: 'mc-kpis mc-gate-kpis' }, kpi('已接通', on.length + ' / ' + list.length), kpi('过境旅客', on.length ? U.fmtPeople(total) : '—', '人次/日'), kpi('乘地铁', on.length ? U.fmtPeople(riders) : '—', '人次/日'), kpi('本月附加费', U.fmtMoney(E.cur.crossFee || 0)));
      // 对岸：只认同一模式的存档；接通后才能切换和叠加线网
      const over = CL.overlay(), link = !!L.frontier || on.length > 0;
      const swBtn = h('button', { class: 'btn sm primary', disabled: link ? null : true, 'data-tip': link ? '保存当前进度后' + (other ? '读取' : '前往') + L.name + (other ? '最新的' + mn + '存档' : '的开局页面') : '接通一个接驳口后才能切换', onclick: then(function () { if (L.frontier) CL.offer(self); else CL.switchTo(self); }) }, ic('map', 14), (other ? '切换到' : '前往') + L.name);
      const ovSw = h('button', { class: 'switch' + (CL.visible() ? ' on' : ''), role: 'switch', 'aria-checked': CL.visible() ? 'true' : 'false', 'aria-label': '显示对岸线网', disabled: link ? null : true, onclick: function () { CL.setVisible(!CL.visible()); if (CM.Sound) CM.Sound.play('toggle'); draw(); } }, h('i'));
      const overText = !link ? '接通后显示' : !other ? '对岸还没有' + mn + '的存档' : !CL.visible() ? '已隐藏' : CL.loading() ? '正在读取对岸存档…' : over ? (over.shown ? '图内可见 ' + over.shown + ' 段轨道' : '对岸的线路都不在图内') : '对岸存档读不出来，不显示线网';
      if (L.frontier) {
        const peers = CL.peers(g), path = CL.boundary(), target = path[Math.floor(path.length / 2)];
        const locate = w => h('button', { class: 'btn sm', onclick: then(function () { self.flyTo(w.x, w.y); }) }, ic('locate', 14), '定位');
        const rows = [h('section', { class: 'mc-card mc-pad mc-gate-side' },
          h('div', { class: 'mc-gate-row' }, ic('bridge', 20), h('div', { class: 'grow' }, h('b', null, '与' + L.name + '自由接驳'),
            h('small', null, CL.enabled(g) ? '选择绘线，向邻城跨过虚线或点在线上。紫色标记是邻城存档的接驳点，绿色是本城接驳点。' : L.frontier.from + ' 年起开放，市界附近须有可建站的陆地。')),
            target ? h('button', { class: 'btn sm primary', onclick: then(function () { self.flyTo(target.x,target.y); self.tools.setTool('line'); }) }, '查看市界') : null),
          h('div', { class: 'mc-gate-row' }, ic('route', 20), h('div', { class: 'grow' }, h('b', null, L.name + ' · ' + mn),
            h('small', null, other ? other.name + ' · ' + other.date[0] + ' 年 ' + other.date[1] + ' 月' : '暂无同模式存档，可前往开局。')), swBtn),
          h('div', { class: 'mc-gate-row' }, h('div', { class: 'grow' }, h('b', null, '显示邻城线网'), h('small', null, overText.replaceAll('对岸', '邻城'))), ovSw))];
        rows.push(h('div', { class: 'mc-kpis' }, kpi('运营接驳站', on.length + ' 座'), kpi('两侧已对齐', on.filter(q => q.paired).length + ' 座'), kpi('跨城出行', U.fmtPeople(total), '人次/日'), kpi('乘轨道交通', U.fmtPeople(riders), '人次/日')));
        for (const q of list) rows.push(h('section', { class: 'mc-card mc-pad mc-gate' }, h('div', { class: 'mc-gate-row' },
          h('div', { class: 'grow' }, h('b', null, q.f.name), h('small', null, (q.paired ? '两侧已对齐' : '本城已开通') + ' · ' + U.fmtPeople(q.riders) + ' 人次/日乘轨道交通')), locate(q.f))));
        for (const p of peers) if (!list.some(q => q.paired && q.f.intercity.join() === p.ll.join())) {
          rows.push(h('section', { class: 'mc-card mc-pad' }, h('div', { class: 'mc-gate-row' },
            h('div', { class: 'grow' }, h('b', null, L.name + ' · ' + p.name), h('small', null, '可从此处接续绘线')), locate(p))));
        }
        rows.push(h('div', { class: 'note' }, '本城开通即可接送跨城旅客。各接驳站共享跨城需求，两城的列车、时间和收支分别计算。'));
        setContent(rows); return;
      }
      const sideCard = h('section', { class: 'mc-card mc-pad mc-gate-side' },
        h('div', { class: 'mc-gate-row' }, ic('bridge', 20), h('div', { class: 'grow' }, h('b', null, '对岸：' + L.name), h('small', null, other ? '最新的' + mn + '存档：' + other.name + ' · ' + other.date[0] + ' 年 ' + other.date[1] + ' 月 · ' + other.stations + ' 座车站' : '还没有' + mn + '的存档，切换后从开局页面开始')), swBtn),
        h('div', { class: 'mc-gate-row' }, ic('route', 20), h('div', { class: 'grow' }, h('b', null, '显示对岸线网'), h('small', null, h('span', null, '对岸最新的' + mn + '存档的线路半透明地叠在图内，只能看，不参与计算。'), ' ', h('span', null, overText))), ovSw));
      const toShow = function (v) { return div === 1 ? v : Math.round(v / div / R.step) * R.step; }, toIn = function (v) { return div === 1 ? v : v * div; };
      const money = function (v) { return v > 0 ? CM.UI.fmtFare(v).replace('/次', '') : '不收'; };
      const rowOf = function (q) {
        const f = q.f, state = q.link ? ['good', '已接通'] : ['warn', '未接通'];
        const parts = [h('div', { class: 'mc-gate-row' },
          h('div', { class: 'grow' }, h('b', null, f.name), h('small', null, CM.Fac.extText(f) + (q.link ? ' · 经「' + q.link.st.name + '」站' : ' · 把线路修到接驳口即接通'))),
          tag(state),
          h('button', { class: 'iconbtn sm', 'aria-label': '在地图上定位接驳口', 'data-tip': '在地图上定位接驳口', onclick: then(function () { self.select({ kind: 'facility', id: f.id }); self.flyTo(f.x, f.y); }) }, ic('locate', 16)))];
        if (q.link) {
          const out = h('b', { class: 'num' }), est = h('small', { class: 'mc-gate-est' }), s = h('input', { type: 'range', min: 0, max: R.max, step: R.step, value: toShow(q.fee), 'aria-label': f.name + '跨境附加费' });
          const show = function (v) { out.textContent = money(v); est.textContent = q.riders > 0 ? '按现在的客流估算，每天约 ' + U.fmtMoney(v * q.riders / 1e4) : '客流计算中'; };
          // 页面滚动、切到后台或窗口关闭都可能取消触摸，不一定收到 pointerup。
          s.addEventListener('pointerdown', function () {
            if (endGateHold) endGateHold();
            st.hold = true; let timer = 0;
            const release = function () { clearTimeout(timer); st.hold = false; window.removeEventListener('pointerup', later, true); window.removeEventListener('pointercancel', later, true); window.removeEventListener('blur', later); endGateHold = null; };
            const later = function () { clearTimeout(timer); timer = setTimeout(function () { release(); if (!closing && st.view === 'gates') api.refresh(); }, 0); };
            endGateHold = release;
            window.addEventListener('pointerup', later, true); window.addEventListener('pointercancel', later, true); window.addEventListener('blur', later);
          });
          s.addEventListener('input', function () { show(toIn(+s.value)); });
          s.addEventListener('change', function () {
            if (endGateHold) endGateHold();
            st.hold = false;
            if (!g.setCrossFee(f.id, toIn(+s.value))) return;
            g.logEvent({ tag: '经营', title: '调整跨境附加费', desc: f.name + '：' + money(toIn(+s.value)) });
            self.markUnsaved();
            self.toast(f.name + '的跨境附加费：' + money(toIn(+s.value)) + '。居民出行选择正在重新计算', 'good');
          });
          show(q.fee);
          parts.push(h('div', { class: 'mc-gate-kv' }, kpi('过境旅客', U.fmtPeople(q.total), '人次/日'), kpi('乘地铁', U.fmtPeople(q.riders), '人次/日')),
            h('div', { class: 'fare-row mc-gate-fee' }, h('span', { class: 'fare-k' }, '跨境附加费'), s, out), est);
        }
        return h('section', { class: 'mc-card mc-pad mc-gate' }, parts);
      };
      setContent([kpis, sideCard].concat(list.map(rowOf), [h('div', { class: 'note' }, '跨境附加费加在车费上，只向进出这个接驳口的乘客收。收得越高，改走其他方式的旅客越多。顶栏「资金」的收支页会单独列出这笔收入。')]));
    };

    // 建设类改动进入草案：底部显示状态，可以确认、放弃或回地图查看
    const drawDraft = function () {
      // 批量预览只允许加入草案。避免玩家在预览时点到全线网的放弃或确认。
      if (st.view === 'lineTemplates') {
        draftBar.classList.add('hidden'); draftBar.replaceChildren(); return;
      }
      const ev = g.draft ? g.draftEval() : null;
      draftBar.classList.toggle('hidden', !ev || !ev.changed);
      if (!ev || !ev.changed) { draftBar.replaceChildren(); return; }
      const can = g.canConfirm();
      draftBar.replaceChildren(ic('pencil', 15), h('span', { class: 'grow' }, h('b', null, '建设草案'), ' · ', ev.changes.add.length + ev.changes.mod.length + ev.changes.del.length + ' 项改动 · ' + U.fmtMoney(ev.total), ev.conflicts.length ? h('span', { class: 'mc-bad' }, ' · ' + ev.conflicts.length + ' 处冲突') : ''),
        h('button', { class: 'btn sm', onclick: then(function () {}) }, '回地图查看'),
        h('button', { class: 'btn sm', onclick: function () { g.cancelDraft(); } }, '放弃'),
        h('button', { class: 'btn sm primary', disabled: can.ok ? null : true, 'data-tip': can.ok ? null : can.reason, onclick: function () { const r = g.confirmDraft(); if (!r.ok) self.toast(r.reason || '不能确认', 'bad'); } }, ic('check', 13), '确认建设'));
      I18(draftBar);
    };
    // 手机转屏或小窗缩放会改变导航方向，保留当前选中项，避免带动内容区滚动。
    const navList = rail.querySelector('.mc-nav-list');
    const navResize = typeof ResizeObserver === 'function' && new ResizeObserver(() => {
      const btn = navs[st.root];
      if (btn && !closing) btn.scrollIntoView({ block:'nearest', inline:'nearest' });
    });
    if (navResize) navResize.observe(navList);
    const guides = new Map();
    const transitView = function () {
      setBar([[transit.label()]]);
      setContent(systems.map(s => transit.view(g, s, {
        lb, money, expanded:guides.get(s.id),
        toggle(value) { guides.set(s.id, value); },
        line(lid, tab) {
          st.tab.line = tab; openLine(lid);
          if (tab !== 'info') {
            const tabs = content.querySelector('.mc-tabs');
            if (tabs) content.scrollTop = Math.max(0, tabs.offsetTop - content.firstElementChild.offsetTop);
          }
        },
        build(id) {
          if (!M.sysOpen(id,g.clock.y) || g.jumping) return;
          close(function () {
            if (CM.game !== g || self.opsApp || !M.sysOpen(id,g.clock.y)) return;
            const t = self.tools;
            self.closePanel(true);
            if (t.tool === 'line') t.endChain(true);
            t.setTool('line');
            t.pointMode = ''; t.platDir = null; t.lastSeg = null;
            t.chooseSystem(id); self.renderToolOpts(); self.queueLayout?.();
          });
        }
      })));
    };
    const VIEWS = { home: overview, lines: linesView, transit: transitView, stations: stationsView, fleet: fleetView, finance: financeView, takeover: takeoverView, line: lineDetail, lineTemplates, station: stationDetail, fare: fareView, gates: gatesView };
    const draw = function () {
      if (CM.game !== g) { close(null, true); return; }
      const keepLive = self.live;   // 详情面板的定时刷新项不受影响；App 内容按月与操作刷新
      self.live = [];
      // 界面只读线网：绘制期间共用线路与区段索引（v2.6），线路多时打开和翻页不再一次次遍历全网
      M.withSegIndex([g.net, g.draft && g.draft.net], VIEWS[st.view] || overview);
      self.live = keepLive;
      drawRail(); drawDraft();
    };
    // 打开 / 收回动画与「地铁圈」相同：窗口在入口按钮与居中位置之间缩放（入口隐藏时原地淡入淡出）
    const flyFrom = function () {
      const d = self.opsDock; if (!d || d.classList.contains('hidden')) return null;
      const f = d.getBoundingClientRect(), t = app.getBoundingClientRect(); if (!f.width || !t.width) return null;
      return 'translate(' + (f.left + f.width / 2 - t.left - t.width / 2).toFixed(1) + 'px,' + (f.top + f.height / 2 - t.top - t.height / 2).toFixed(1) + 'px) scale(' + (f.width / t.width).toFixed(3) + ',' + (f.height / t.height).toFixed(3) + ')';
    };
    const key = function (e) { self.appKey(e, app, close); };
    const close = function (after, instant) {
      if (closing) return; closing = true;
      if (navResize) navResize.disconnect();
      if (endGateHold) endGateHold();
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerup', endEditPointer, true);
      window.removeEventListener('pointercancel', endEditPointer, true);
      clearTimeout(refreshTimer);
      if (self.opsApp === api) { self.opsApp = null; self._opsDaily = null; }
      document.body.classList.remove('ops-open');
      self.feed.appendChild(self.toasts);
      if (self.opsDock) self.opsDock.classList.remove('vx-on');
      if (!instant) sfx('appClose');
      let removed = false, cleanupTimer;
      const done = function () {
        if (removed) return; removed = true; clearTimeout(cleanupTimer);
        app.querySelectorAll('.dd').forEach(function (b) { if (b.ddClose) b.ddClose(false); });
        back.remove(); app.remove(); self.queueLayout(); if (after) after();
      };
      if (instant || reduce || !app.animate) { done(); return; }
      const fr = flyFrom();
      back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
      app.animate(fr ? [{ transform: 'none', opacity: 1, borderRadius: '22px' }, { transform: fr, opacity: 0.15, borderRadius: '60px' }] : [{ transform: 'none', opacity: 1 }, { transform: 'scale(.94)', opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }).onfinish = done;
      // 页面缩放、动画取消或后台节流时也清掉遮罩，避免已关闭窗口仍拦截地图触摸。
      cleanupTimer = setTimeout(done, 450);
    };
    const activeEditor = function () {
      const el = document.activeElement;
      return content.contains(el) && el.matches('.mc-q, .mc-name') ? el : null;
    };
    // 数据刷新（买车、换月等）不重放进场动画，也不改变滚动位置
    // 票价分页有没应用的滑块、正在拖动附加费时，只刷新侧栏和草案栏，不重画内容
    const api = { close: close, go: go, refresh: function () {
      if (closing) return;
      if (st.view === 'lineTemplates' && (lineBatch?.busy || batchCurrent(lineBatch))) {
        drawRail(); drawDraft(); return;
      }
      if (st.view === 'fare' && fareEditor) fareEditor.refreshFare();
      const editing = activeEditor();
      if (editing) refreshAfterEdit = true;
      if (editing || (refreshAfterEdit && editPointer != null) || st.hold || st.view === 'fare') { drawRail(); drawDraft(); return; }
      app.classList.add('quiet'); const top = content.scrollTop; draw(); content.scrollTop = top;
    }, el: app, state: function () { return { root: st.root, view: st.view, id: st.id, tab: st.view === 'line' ? st.tab.line : (st.view === 'station' ? st.tab.station : (st.view === 'fare' ? st.tab.fare : null)) }; } };
    const scheduleEditorRefresh = function () {
      if (!refreshAfterEdit || editPointer != null) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(function () {
        if (!refreshAfterEdit || activeEditor() || editPointer != null) return;
        refreshAfterEdit = false; api.refresh();
      }, 0);
    };
    const endEditPointer = function (e) {
      if (editPointer !== e.pointerId) return;
      editPointer = null; scheduleEditorRefresh();
    };
    app.addEventListener('pointerdown', function (e) { if (activeEditor()) editPointer = e.pointerId; }, true);
    window.addEventListener('pointerup', endEditPointer, true);
    window.addEventListener('pointercancel', endEditPointer, true);
    content.addEventListener('focusout', scheduleEditorRefresh);
    this.opsApp = api;
    sfx('appOpen');
    document.body.classList.add('ops-open');
    app.append(rail, h('div', { class: 'mc-body' }, bar, self.toasts, content, draftBar));
    document.getElementById('app').append(back, app);
    if (this.opsDock) this.opsDock.classList.add('vx-on');
    if (view) go(view, id); else draw();
    document.addEventListener('keydown', key, true);
    if (!reduce && app.animate) {
      const fr = flyFrom();
      back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
      app.animate(fr ? [{ transform: fr, opacity: 0.3, borderRadius: '60px' }, { transform: 'none', opacity: 1, borderRadius: '22px' }] : [{ transform: 'scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: 'cubic-bezier(.16,1,.3,1)' });
      for (const el of [rail, bar, content]) el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: 460 });
    }
    app.focus({ preventScroll: true });
  };
})(window.CM);
