'use strict';
// 地铁网络：数据结构、编辑操作、几何、线路形态、合法性检查与费用计算、编译为运营结构
(function (CM) {
  const U = CM.U, CFG = CM.CFG, D = CM.DATA, LU = CM.LU;
  const M = {};
  const STEP = 0.12;

  M.empty = function () {
    const net = { stations: {}, segments: {}, lines: {}, nextId: 1 };
    if (D.stationNameRepair) net.stationNameRevision = D.stationNameRepair.revision;
    return net;
  };
  M.clone = function (n) { return JSON.parse(JSON.stringify(n)); };
  const networkText = new Set(['name', 'title', 'label', 'text', 'desc', 'why', 'short']);
  // 线路、车站、区段编号也可能用作表键；玩家起的同名文字保持原样。
  M.remapIds = function (value, lookup) {
    const rename = function (id) {
      const at = id.indexOf('@'), base = at < 0 ? id : id.slice(0, at), remapped = lookup(base);
      return remapped == null ? id : remapped + (at < 0 ? '' : id.slice(at));
    };
    const visit = function (v) {
      if (typeof v === 'string') return rename(v);
      if (Array.isArray(v)) return v.map(visit);
      if (!v || typeof v !== 'object') return v;
      // 支线名以站号为键，值始终是玩家文字。
      if (v.branchNames && typeof v.branchNames === 'object') {
        const {branchNames, ...rest} = v;
        return { ...visit(rest), branchNames: Object.fromEntries(Object.entries(branchNames).map(([sid, label]) => [rename(sid), label])) };
      }
      return Object.fromEntries(Object.entries(v).map(([key, value]) => [rename(key), networkText.has(key) ? value : visit(value)]));
    };
    return visit(value);
  };
  // 不在基准里的是草案开始之后才建成的，草案不知道它们，不能当作拆除——由 M.rebase 补回草案
  // 线网的粗略指纹：编号计数器与各类对象数（有对象新建或删除就会变），用来判断要不要重新对齐草案
  M.netSig = function (net) { return (net.nextId || 1) + ':' + Object.keys(net.stations).length + ':' + Object.keys(net.segments).length + ':' + Object.keys(net.lines).length + ':' + Object.keys(net.links || {}).length; };
  M.netBase = function (net) { return { st: Object.keys(net.stations), sg: Object.keys(net.segments), ln: Object.keys(net.lines), lk: Object.keys(net.links || {}) }; };
  // 把正式线网里草案不知道的对象补进草案；返回补回的个数，base 原地扩充为当前正式线网的全部对象（补回的对象之后在草案里拆掉才算拆除）。
  // 编号计数器取两者中较大的，草案新建的对象不会与正式线网里已有的编号相同
  M.rebase = function (draft, official, base, remap) {
    if (!draft || !official || !base || draft === official) return 0;   // 确认建设的过程中草案已成为正式线网：不比较
    const has = function (list) { return new Set(list || []); }, B = { st: has(base.st), sg: has(base.sg), ln: has(base.ln), lk: has(base.lk) };
    let n = 0;
    // 编号撞车：正式线网里之后建成的对象，与草案自己新建的对象用了同一个编号（两边都从同一个计数器往下编）——草案里的那个改用新编号，
    // 车站、轨道、线路与通道之间的引用一起改。
    // 内容碰巧一样也算撞车（两条线各自引用撞了编号的车站时，轨道与线路的内容可以完全相同）
    const clash = [];
    for (const [k, Bs] of [['stations', B.st], ['segments', B.sg], ['lines', B.ln], ['links', B.lk]]) for (const id in official[k] || {}) if (!Bs.has(id) && draft[k] && draft[k][id]) clash.push(id);
    if (clash.length) {
      let next = Math.max(draft.nextId || 1, official.nextId || 1);
      const ids = new Map(clash.map(id => [id, id.replace(/\d+$/, '') + (next++)]));
      if (remap) Object.assign(remap, Object.fromEntries(ids));
      Object.assign(draft, M.remapIds(draft, id => ids.get(id))); draft.nextId = next;
      n += clash.length;
    }
    for (const id in official.lines) if (!draft.lines[id] && !B.ln.has(id)) { draft.lines[id] = M.clone(official.lines[id]); n++; }
    for (const id in official.stations) if (!draft.stations[id] && !B.st.has(id)) { draft.stations[id] = M.clone(official.stations[id]); n++; }
    for (const id in official.segments) {
      if (draft.segments[id] || B.sg.has(id)) continue;
      const s = official.segments[id]; if (!draft.stations[s.a] || !draft.stations[s.b] || !draft.lines[s.line]) continue;
      draft.segments[id] = M.clone(s); n++;
    }
    for (const id in official.links || {}) {
      if ((draft.links && draft.links[id]) || B.lk.has(id)) continue;
      const L = official.links[id]; if (!draft.stations[L.a] || !draft.stations[L.b]) continue;
      (draft.links || (draft.links = {}))[id] = M.clone(L); n++;
    }
    if ((official.nextId || 1) > (draft.nextId || 1)) draft.nextId = official.nextId;
    const all = M.netBase(official);
    for (const k of ['st', 'sg', 'ln', 'lk']) { const s = B[k]; for (const id of all[k]) s.add(id); base[k] = Array.from(s); }
    return n;
  };

  M.newId = function (net, p) { return p + (net.nextId++); };
  M.idNum = function (id) { return parseInt(id.slice(1), 10); };
  M.sortIds = function (ids) { return ids.sort(function (a, b) { return M.idNum(a) - M.idNum(b); }); };
  M.typeH = function (type) { return CFG.metro.height[type] || 0; };

  // ---------------- 几何 ----------------
  const geomCache = new Map();
  // 各线路在车站里的站台位置（v4.1 玩家反馈：现实中同一座换乘站的各线站台可以相隔很远，如北京平安里的 4 号线与 19 号线；
  // 以前同一座车站的所有线路都要穿过车站这一个点，新线为了经过它绕出 S 弯）：st.po[线路] = [dx, dy]（格）是本线站台中心相对车站点的偏移，
  // 最远 metro.platOffsetMaxM；没有记录的线路经过车站点。车站点仍是站厅、出入口、站名与步行接驳的位置；
  // 轨道几何、站台平面与三维站台按各线自己的站台点，两线换乘多走两个站台之间的距离（见 xferKind）
  M.platOffMax = function () { return (CFG.metro.platOffsetMaxM || 300) / CFG.CELL_M; };
  M.platPt = function (st, lid) { const o = st && st.po && lid != null ? st.po[lid] : null; return o ? [st.x + o[0], st.y + o[1]] : [st.x, st.y]; };
  // 设置偏移：超出上限时按上限收在同一方向上；不到约 10 m 时视为经过车站点
  M.setPlatOffset = function (st, lid, dx, dy) {
    if (!st || lid == null) return;
    let d = Math.hypot(dx, dy); const mx = M.platOffMax();
    if (d > mx) { dx *= mx / d; dy *= mx / d; d = mx; }
    if (d < (st.design ? .0001 : 10) / CFG.CELL_M) { if (st.po) { delete st.po[lid]; if (!Object.keys(st.po).length) delete st.po; } return; }
    st.po = Object.assign({}, st.po || {}); const prec=st.design?1e6:1e3; st.po[lid] = [Math.round(dx * prec) / prec, Math.round(dy * prec) / prec];
  };
  // 两条线在本站的站台相距多少米
  M.platSepM = function (st, la, lb) { const a = st.po?.[la], b = st.po?.[lb]; return Math.hypot((a?.[0] || 0) - (b?.[0] || 0), (a?.[1] || 0) - (b?.[1] || 0)) * CFG.CELL_M; };
  // 玩家可编辑的控制点：起点站、转弯点、终点站（各取本线的站台点）
  M.userControl = function (net, seg) {
    const A = net.stations[seg.a], B = net.stations[seg.b];
    return [M.platPt(A, seg.line)].concat(seg.pts || [], [M.platPt(B, seg.line)]);
  };
  // 段落在车站一侧的相邻控制点
  M.adjCtrl = function (net, seg, sid) {
    const pts = seg.pts || [];
    if (seg.a === sid) return pts.length ? pts[0] : M.platPt(net.stations[seg.b], seg.line);
    return pts.length ? pts[pts.length - 1] : M.platPt(net.stations[seg.a], seg.line);
  };
  // 车站 → 相连区段、线路 → 区段与线路走向的索引（v2.3 高密度线网性能，v2.6 加线路）：整网批量计算（合法性检查、编译、线路图与管理界面）期间临时建立，
  // 查询不必遍历全网（数百座车站时检查从 O(区段²) 降为 O(区段)）。只用于不修改线网的计算，结束即丢弃
  const segIdx = new Map(), NO_SEGS = [];
  M.withSegIndex = function (nets, fn) {
    const added = [];
    for (const net of nets) if (net && !segIdx.has(net)) {
      const at = new Map(), byLine = new Map(), put = function (sid, s) { let l = at.get(sid); if (!l) at.set(sid, l = []); l.push(s); };
      for (const id in net.segments) {
        const s = net.segments[id]; put(s.a, s); if (s.b !== s.a) put(s.b, s);
        let l = byLine.get(s.line); if (!l) byLine.set(s.line, l = []); l.push(s);
      }
      segIdx.set(net, { at: at, byLine: byLine, topo: new Map() }); added.push(net);
    }
    try { return fn(); } finally { for (const n of added) segIdx.delete(n); }
  };
  M.segsAt = function (net, sid) { const m = segIdx.get(net); return m ? (m.at.get(sid) || NO_SEGS) : null; };
  // 同一线路在车站处的连续方向：取本段方向与“最顺直”的另一段方向的角平分线，使线路平顺穿过车站。
  // 玩家设定了本线站台方向（pd[线路]，弧度，v2.1）时按设定方向，朝向本段一侧
  M.stationTangent = function (net, seg, sid, near = M.segsAt(net, sid), noMirror = false) {
    const S = net.stations[sid], P0 = M.platPt(S, seg.line);
    const own = M.adjCtrl(net, seg, sid);
    let dx = own[0] - P0[0], dy = own[1] - P0[1];
    const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    const pd = S.pd && S.pd[seg.line];
    const cand = near || net.segments;
    if (pd != null && isFinite(pd)) {
      const c = Math.cos(pd), s = Math.sin(pd), md = c * dx + s * dy;
      let sg = md >= 0 ? 1 : -1;
      // 本站只有另一段同线区段时，两段要从站台两端分别出去（v2.6.1）：转向超过 90° 时按方向判断会选到同一端，新线会沿着旧线折返。与站台夹角大的一段让到另一端
      let other = null, n = 0;
      for (const id in cand) { const o = cand[id]; if (o !== seg && o.line === seg.line && (o.a === sid || o.b === sid)) { other = o; n++; } }
      if (n === 1) {
        const p = M.adjCtrl(net, other, sid), ol = Math.hypot(p[0] - P0[0], p[1] - P0[1]) || 1, od = (c * (p[0] - P0[0]) + s * (p[1] - P0[1])) / ol;
        if ((od >= 0) === (md >= 0) && (Math.abs(md) < Math.abs(od) || (Math.abs(md) === Math.abs(od) && String(seg.id) > String(other.id)))) sg = -sg;
      }
      return [c * sg, s * sg];
    }
    let best = null, bestDot = 2;
    for (const id in cand) {
      const o = cand[id];
      if (o === seg || o.line !== seg.line || (o.a !== sid && o.b !== sid)) continue;
      const p = M.adjCtrl(net, o, sid);
      let ox = p[0] - P0[0], oy = p[1] - P0[1];
      const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy /= ol;
      const dot = dx * ox + dy * oy;
      if (dot < bestDot) { bestDot = dot; best = [ox, oy]; }
    }
    if (!best) {
      // 本线在这里是端点（v4.1 玩家反馈：线路总是连成 S 型）：以前站台方向直接对着下一站，另一端却按两侧的角平分线转过一个角度，
      // 中间只能先反向弯、再弯回来。现在没有转弯点时取另一端方向关于两站连线的镜像，两站之间正好是一段圆弧（C 型）；偏角最多 60°
      if (!noMirror && !(seg.pts && seg.pts.length)) {
        const oid = seg.a === sid ? seg.b : seg.a, O = net.stations[oid];
        if (O && oid !== sid) {
          const to = M.stationTangent(net, seg, oid, undefined, true), dot = to[0] * dx + to[1] * dy;
          let mx = to[0] - 2 * dot * dx, my = to[1] - 2 * dot * dy;
          const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
          if (mx * dx + my * dy >= 0.5) return [mx, my];
          const sg = dx * my - dy * mx >= 0 ? 1 : -1, c60 = 0.5, s60 = Math.sqrt(3) / 2;
          return [dx * c60 - sg * dy * s60, dy * c60 + sg * dx * s60];
        }
      }
      return [dx, dy];
    }
    let tx = dx - best[0], ty = dy - best[1];
    const tl = Math.hypot(tx, ty);
    if (tl < 1e-6) return [dx, dy];
    return [tx / tl, ty / tl];
  };
  // 几何控制点：在两端车站加入站台直线段，并与相邻区段保持切线连续
  M.segControl = function (net, seg) {
    const user = M.userControl(net, seg);
    let len = 0; for (let i = 0; i + 1 < user.length; i++) len += U.dist(user[i][0], user[i][1], user[i + 1][0], user[i + 1][1]);
    const Lp = Math.min(CFG.metro.platformHalfM / CFG.CELL_M, len / 4);
    if (Lp < 0.02) return user;
    // 虚拟节点没有站台：只留约 15 m 的切线段，线路沿两侧区段的角平分线平顺穿过节点
    const LpA = M.isVirt(net.stations[seg.a]) ? Math.min(0.06, len / 4) : Lp, LpB = M.isVirt(net.stations[seg.b]) ? Math.min(0.06, len / 4) : Lp;
    const A = user[0], B = user[user.length - 1];
    const tA = M.stationTangent(net, seg, seg.a), tB = M.stationTangent(net, seg, seg.b);
    const ctrl = [A, [A[0] + tA[0] * LpA, A[1] + tA[1] * LpA]].concat(seg.pts || [], [[B[0] + tB[0] * LpB, B[1] + tB[1] * LpB], B]);
    ctrl.plat = true;
    if (seg.curve === 'smooth') ctrl.smooth = true;
    else if (seg.curve === 'arc') ctrl.arc = true;
    return ctrl;
  };
  // 平滑曲线（v2.1 玩家反馈）：转弯点作为控制柄（夹紧的均匀三次 B 样条），曲线不必逐点穿过转弯点，一个控制柄即可画出圆顺的大半径弯道；
  // 站台两端仍为直线段，曲线在站台末端与站台方向相切。返回的采样点带 spanStart（各控制点对应的采样序号，供插站时划分转弯点）
  function bsplineAt(Q, u) {
    const m = Q.length, p = 3, nk = m - 3;
    const knot = function (i) { return i <= 3 ? 0 : (i >= m ? nk : i - 3); };
    const k = Math.min(Math.floor(u), nk - 1) + 3;
    const d = [];
    for (let j = 0; j <= p; j++) d.push([Q[j + k - p][0], Q[j + k - p][1]]);
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
      const i = j + k - p, den = knot(i + p - r + 1) - knot(i), a = den > 0 ? (u - knot(i)) / den : 0;
      d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1]];
    }
    return d[p];
  }
  function splineCurve(ctrl, plat, step) {
    const n = ctrl.length;
    if (n < 2) return ctrl.map(function (p) { return [p[0], p[1]]; });
    const unit = function (x, y) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const i0 = plat ? 1 : 0, i1 = plat ? n - 2 : n - 1, P0 = ctrl[i0], P1 = ctrl[i1], inner = ctrl.slice(i0 + 1, i1);
    const first = inner.length ? inner[0] : P1, last = inner.length ? inner[inner.length - 1] : P0;
    const t0 = plat ? unit(P0[0] - ctrl[0][0], P0[1] - ctrl[0][1]) : unit(first[0] - P0[0], first[1] - P0[1]);
    const t1 = plat ? unit(ctrl[n - 1][0] - P1[0], ctrl[n - 1][1] - P1[1]) : unit(P1[0] - last[0], P1[1] - last[1]);
    const k0 = 0.4 * U.dist(P0[0], P0[1], first[0], first[1]), k1 = 0.4 * U.dist(P1[0], P1[1], last[0], last[1]);
    const Q = [P0, [P0[0] + t0[0] * k0, P0[1] + t0[1] * k0]].concat(inner, [[P1[0] - t1[0] * k1, P1[1] - t1[1] * k1], P1]);
    let lq = 0; for (let i = 0; i + 1 < Q.length; i++) lq += U.dist(Q[i][0], Q[i][1], Q[i + 1][0], Q[i + 1][1]);
    const N = Math.max(8, Math.ceil(lq / step * 1.3)), nk = Q.length - 3, out = [], spanStart = [];
    const straight = function (a, b, last) { const k = Math.max(1, Math.ceil(U.dist(a[0], a[1], b[0], b[1]) / step)); for (let j = 0; j < k + (last ? 1 : 0); j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); };
    if (plat) { spanStart.push(0); straight(ctrl[0], P0, false); }
    const base = out.length;
    for (let j = 0; j <= N; j++) out.push(bsplineAt(Q, nk * j / N));
    // 控制点 ↔ 采样序号：曲线端点；转弯点取 Greville 横坐标（单调，用于判断插站位置在转弯点之前还是之后）
    const greville = function (i) { const kn = function (q) { return q <= 3 ? 0 : (q >= Q.length ? nk : q - 3); }; return (kn(i + 1) + kn(i + 2) + kn(i + 3)) / 3; };
    spanStart.push(base);
    for (let j = 0; j < inner.length; j++) spanStart.push(base + Math.round(greville(j + 2) / nk * N));
    spanStart.push(base + N);
    if (plat) { out.pop(); straight(P1, ctrl[n - 1], true); spanStart.push(out.length - 1); }
    out.spanStart = spanStart;
    return out;
  }
  M.splineCurve = splineCurve;
  // 轨道曲线：分段三次 Hermite，切线取相邻弦方向的角平分线、长度按弦长缩放（间距不均也不会打结）；
  // 有站台时首末两段为直线，且站台端点切线与站台方向一致（线路平顺地进出车站）
  function trackCurve(ctrl, plat, step) {
    const n = ctrl.length;
    if (n < 2) return ctrl.map(function (p) { return [p[0], p[1]]; });
    const unit = function (x, y) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const dir = function (i) { return unit(ctrl[i + 1][0] - ctrl[i][0], ctrl[i + 1][1] - ctrl[i][1]); };
    const T = [];
    for (let i = 0; i < n; i++) {
      if (i === 0) T.push(dir(0));
      else if (i === n - 1) T.push(dir(n - 2));
      else if (plat && i === 1) T.push(dir(0));
      else if (plat && i === n - 2) T.push(dir(n - 2));
      else { const a = dir(i - 1), b = dir(i); const t = unit(a[0] + b[0], a[1] + b[1]); T.push(t); }
    }
    const out = [];
    for (let i = 0; i + 1 < n; i++) {
      const p1 = ctrl[i], p2 = ctrl[i + 1];
      const L = U.dist(p1[0], p1[1], p2[0], p2[1]);
      const k = Math.max(1, Math.ceil(L / step));
      const straight = n === 2 || (plat && (i === 0 || i === n - 2));
      const m0x = T[i][0] * L, m0y = T[i][1] * L, m1x = T[i + 1][0] * L, m1y = T[i + 1][1] * L;
      for (let j = 0; j < k; j++) {
        const t = j / k;
        if (j === 0) { out.push([p1[0], p1[1]]); continue; }
        if (straight) { out.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]); continue; }
        const t2 = t * t, t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        out.push([h00 * p1[0] + h10 * m0x + h01 * p2[0] + h11 * m1x, h00 * p1[1] + h10 * m0y + h01 * p2[1] + h11 * m1y]);
      }
    }
    out.push([ctrl[n - 1][0], ctrl[n - 1][1]]);
    return out;
  }
  M.trackCurve = trackCurve;
  // 圆弧线形（v2.6.1 玩家反馈：曲线容易冲突、很难调整）：轨道只由直线和圆弧组成，转弯点是相邻两段直线的交点，曲线切过它而不穿过它，半径自动取放得下的最大值；
  // 没有转弯点时用两段相切的圆弧连接两端站台。同样的车站和转弯点，半径约为原来的 1.2–3 倍（实测：三站转向 1.2–1.6 倍，单个转弯点 2.2–3 倍）。返回的采样点带 spanStart 与 arcs（各段圆弧的中点与半径）
  const arcUnit = function (x, y) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
  const arcLine = function (out, A, B, step) { const L = U.dist(A[0], A[1], B[0], B[1]); if (L < 1e-6) return; const k = Math.max(1, Math.ceil(L / step)); for (let j = 1; j <= k; j++) out.push([A[0] + (B[0] - A[0]) * j / k, A[1] + (B[1] - A[1]) * j / k]); };
  // 从 A 沿切线 tA 走圆弧到 B，返回终点切线
  function arcTo(out, A, tA, B, step, arcs) {
    const cx = B[0] - A[0], cy = B[1] - A[1], c2 = cx * cx + cy * cy;
    if (c2 < 1e-12) return tA;
    const cr = tA[0] * cy - tA[1] * cx, dot = tA[0] * cx + tA[1] * cy, L = Math.sqrt(c2);
    if (Math.abs(cr) < 1e-4 * L) { arcLine(out, A, B, step); return arcUnit(cx, cy); }
    const R = c2 / (2 * Math.abs(cr)), sg = cr > 0 ? 1 : -1, ox = A[0] - tA[1] * sg * R, oy = A[1] + tA[0] * sg * R;
    const sweep = 2 * Math.atan2(Math.abs(cr), dot), k = Math.max(2, Math.ceil(R * sweep / step)), a0 = Math.atan2(A[1] - oy, A[0] - ox);
    for (let j = 1; j <= k; j++) { const a = a0 + sg * sweep * j / k; out.push([ox + R * Math.cos(a), oy + R * Math.sin(a)]); }
    if (arcs) { const am = a0 + sg * sweep / 2; arcs.push({ x: ox + R * Math.cos(am), y: oy + R * Math.sin(am), r: R }); }
    const ae = a0 + sg * sweep;
    return [-Math.sin(ae) * sg, Math.cos(ae) * sg];
  }
  // 两段相切的圆弧连接两个位姿，取两段中较小半径最大的方案；放不下时返回 null
  function biarc(Ps, ts, Pe, te) {
    const vx = Pe[0] - Ps[0], vy = Pe[1] - Ps[1], v2 = vx * vx + vy * vy, L = Math.sqrt(v2);
    if (L < 1e-6) return null;
    const dts = vx * ts[0] + vy * ts[1], dte = vx * te[0] + vy * te[1], tt = ts[0] * te[0] + ts[1] * te[1];
    const ang = function (a, b) { return Math.atan2(Math.abs(a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1]); };
    let best = null;
    const tryD = function (d1) {
      const den = 2 * (dte + d1 * (1 - tt)); if (Math.abs(den) < 1e-9) return;
      const d2 = (v2 - 2 * d1 * dts) / den; if (!(d2 > 1e-4)) return;
      const ux = vx - d1 * ts[0] - d2 * te[0], uy = vy - d1 * ts[1] - d2 * te[1], ul = Math.hypot(ux, uy); if (ul < 1e-6) return;
      const a = [ux / ul, uy / ul], th1 = ang(ts, a), th2 = ang(a, te); if (th1 > 2.6 || th2 > 2.6) return;
      const r = Math.min(th1 < 1e-3 ? 1e9 : d1 / Math.tan(th1 / 2), th2 < 1e-3 ? 1e9 : d2 / Math.tan(th2 / 2));
      if (!best || r > best.r) best = { r: r, d1: d1, J: [Ps[0] + ts[0] * d1 + a[0] * d1, Ps[1] + ts[1] * d1 + a[1] * d1] };
    };
    for (const f of [0.04, 0.07, 0.1, 0.14, 0.18, 0.23, 0.28, 0.34, 0.4, 0.5, 0.62, 0.78, 1, 1.3]) tryD(f * L);
    if (best) { let w = best.d1 * 0.2; for (let i = 0; i < 6; i++) { const c = best.d1; tryD(c - w); tryD(c + w); w *= 0.55; } }
    return best;
  }
  // 连接两个位姿：同向共线时为直线，否则两段圆弧；返回终点切线，放不下时返回 null
  function connectPose(out, Ps, ts, Pe, te, step, arcs) {
    const vx = Pe[0] - Ps[0], vy = Pe[1] - Ps[1], L = Math.hypot(vx, vy);
    if (L < 1e-6) return ts;
    if (ts[0] * te[0] + ts[1] * te[1] > 0.99999 && Math.abs(vx * ts[1] - vy * ts[0]) < 1e-3 * L && vx * ts[0] + vy * ts[1] > 0) { arcLine(out, Ps, Pe, step); return te; }
    const b = biarc(Ps, ts, Pe, te); if (!b) return null;
    const tJ = arcTo(out, Ps, ts, b.J, step, arcs);
    arcTo(out, b.J, tJ, Pe, step, arcs);
    return te;
  }
  function arcCurve(ctrl, step) {
    const n = ctrl.length, P1 = ctrl[1], Pe = ctrl[n - 2], inner = ctrl.slice(2, n - 2), ts = arcUnit(P1[0] - ctrl[0][0], P1[1] - ctrl[0][1]), te = arcUnit(ctrl[n - 1][0] - Pe[0], ctrl[n - 1][1] - Pe[1]);
    const out = [[ctrl[0][0], ctrl[0][1]]], arcs = [], spanStart = [0];
    arcLine(out, ctrl[0], P1, step); spanStart.push(out.length - 1);
    if (!inner.length) { if (!connectPose(out, P1, ts, Pe, te, step, arcs)) return null; }
    else {
      // 折线（站台端 → 转弯点 → 站台端）逐点倒圆角：先按统一半径分配各段直线，再让每个转弯点取到放得下的最大半径
      const V = [P1].concat(inner, [Pe]), m = inner.length, dir = [], Ln = [], tanH = [0];
      for (let i = 0; i + 1 < V.length; i++) { const dx = V[i + 1][0] - V[i][0], dy = V[i + 1][1] - V[i][1]; Ln.push(Math.hypot(dx, dy)); dir.push(arcUnit(dx, dy)); }
      for (let k = 1; k <= m; k++) tanH.push(Math.tan(Math.atan2(Math.abs(dir[k - 1][0] * dir[k][1] - dir[k - 1][1] * dir[k][0]), dir[k - 1][0] * dir[k][0] + dir[k - 1][1] * dir[k][1]) / 2));
      tanH.push(0);
      const misS = ts[0] * dir[0][0] + ts[1] * dir[0][1] < 0.9988, misE = te[0] * dir[m][0] + te[1] * dir[m][1] < 0.9988;   // 站台方向与第一、最后一段不同向（约 2.8° 以上）：留出过渡
      const cap0 = misS ? 0.55 : 1, cap1 = misE ? 0.55 : 1;
      let R = Infinity;
      for (let i = 0; i <= m; i++) { const a = tanH[i], b = tanH[i + 1], L = Ln[i] * (i === 0 ? cap0 : i === m ? cap1 : 1); if (a + b > 1e-6) R = Math.min(R, L / (a + b)); }
      if (!isFinite(R)) R = 0;
      const T = tanH.map(function (t) { return t * R; });
      for (let k = 1; k <= m; k++) if (tanH[k] > 1e-4) T[k] = Math.max(T[k], Math.min(k === 1 ? Ln[0] * cap0 : Ln[k - 1] - T[k - 1], k === m ? Ln[m] * cap1 : Ln[k] - T[k + 1]));
      let cur = P1, curT = ts;
      for (let k = 1; k <= m; k++) {
        const H = inner[k - 1], d0 = dir[k - 1], d1 = dir[k], a = [H[0] - d0[0] * T[k], H[1] - d0[1] * T[k]], b = [H[0] + d1[0] * T[k], H[1] + d1[1] * T[k]];
        if (k === 1 && misS) { if (!connectPose(out, cur, curT, a, d0, step, arcs)) arcLine(out, cur, a, step); } else arcLine(out, cur, a, step);
        const i0 = out.length - 1;
        if (T[k] > 1e-5) arcTo(out, a, d0, b, step, arcs);
        spanStart.push(Math.round((i0 + out.length - 1) / 2));
        cur = b; curT = d1;
      }
      if (misE) { if (!connectPose(out, cur, curT, Pe, te, step, arcs)) arcLine(out, cur, Pe, step); } else arcLine(out, cur, Pe, step);
    }
    spanStart.push(out.length - 1);
    arcLine(out, Pe, ctrl[n - 1], step);
    spanStart.push(out.length - 1);
    out.spanStart = spanStart; out.arcs = arcs;
    return out;
  }
  function trackPoints(ctrl) {
    return (ctrl.arc && ctrl.plat && arcCurve(ctrl, STEP)) || (ctrl.smooth && ctrl.length > 2 ? splineCurve(ctrl, !!ctrl.plat, STEP) : trackCurve(ctrl, !!ctrl.plat, STEP));
  }
  // 同一城市可同时有旧机场、新机场及非机场港区。按地块和月份取在营机场，
  // 保留地块原有的建站限制，仅对已启用机场检查新增地面和高架轨道。
  const airportCache = new WeakMap();
  function activeAirport(city, region) {
    if (!region?.hub || !CM.Fac || !city.region) return null;
    const year = city.clockY ?? city.terrainYear ?? CFG.START.y;
    let cache = airportCache.get(city);
    if (!cache || cache.year !== year || cache.terrain !== city.terrainVer) {
      const names = new Map();
      for (const f of CM.Fac.list(city)) {
        if (f.t !== 'air' || f.ext || !CM.Fac.active(f,year,city)) continue;
        // 客运入口可能在机场用地外。跑道与机坪也可单独成区，只识别标作枢纽的地块。
        const mark=(x,y)=>{
          const k=city.cellAt(x,y), rg=k>=0&&city.regions[city.region[k]];
          if(!rg?.hub)return;
          const name=f.name.replace(/(?:（T[^）]*）|\s*[第\d一二三四五六七八九十]+\s*号?航站楼)$/, '');
          if(!names.has(rg))names.set(rg,name);
        };
        mark(f.x,f.y);
        if(f.rw){
          const [[x,y],[u,v]]=f.rw;
          for(let i=0;i<=4;i++)mark(x+(u-x)*i/4,y+(v-y)*i/4);
        }
      }
      cache = {year,terrain:city.terrainVer,names};
      airportCache.set(city,cache);
    }
    return cache.names.get(region);
  }
  M.geomFromControl = function (ctrl, type, city) {
    // 缓存键含城市实例（地图）、几何相关数据的版本、地形阶段（填海）与可建设范围（区域开放、全图解锁）；月度增长不改变线路几何，不必每月重算
    const key = type + '|' + (city.uid || 0) + ':' + (city.geoVer || 0) + ':' + (city.terrainVer || 0) + ':' + (city.lockVer || 0) + (type === 'surface' && M.streetOn() ? ':' + city.roadVersion : '') + (city.unlockAll ? 'u' : '') + '|' + (ctrl.plat ? 'p|' : '') + (ctrl.smooth ? 's|' : '') + (ctrl.arc ? 'a|' : '') + ctrl.map(function (p) { return p[0].toFixed(3) + ',' + p[1].toFixed(3); }).join(';');
    const hit = geomCache.get(key);
    if (hit && (!hit.airportRegion || hit.airportYear === city.clockY)) return hit;
    const pts = trackPoints(ctrl);
    let spanStart = pts.spanStart;
    if (!spanStart || spanStart.length !== ctrl.length) {
      spanStart = [0];
      for (let i = 0; i + 1 < ctrl.length; i++) {
        const k = Math.max(1, Math.ceil(U.dist(ctrl[i][0], ctrl[i][1], ctrl[i + 1][0], ctrl[i + 1][1]) / STEP));
        spanStart.push(spanStart[i] + k);
      }
    }
    const cum = U.cumLen(pts);
    const n = pts.length, lenC = cum[n - 1];
    const JC = CM.Juris ? CM.Juris.cells(city) : null, jl = JC ? [0, 0, 0, 0] : null;   // 一图两城（v3.3）：沿线陆地格所属城市的长度
    let waterC = 0, hillC = 0, protC = 0, airC = 0, outside = false, herC = 0, guardC = 0, herHit = null;
    const protNames = new Set(), locked = [], cellLen = new Map(), cellRoad = type === 'surface' && M.streetOn() ? new Map() : null;   // cellRoad：沿街铺设（v3.6）各格在道路上的长度
    let offStreetHeritage = 0;
    let airportRegion = false;
    let hillHit = null, protHit = null, waterHit = null, airHit = null;
    const airOk = !!(D.airport && D.airport.buildable);   // 运营中的机场可以地下穿越（台北松山）
    for (let i = 0; i + 1 < n; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2, ds = cum[i + 1] - cum[i];
      const c = city.cellAt(mx, my);
      if (c < 0) { outside = true; continue; }
      if (JC && city.landFrac[c] >= 0.5) jl[JC[c]] += ds;
      if (city.waterDistAt(mx, my) < 0) { waterC += ds; if (!waterHit) waterHit = [mx, my]; }
      // 可建设范围按格判断（v2.2，见 City.lockState）；未开放范围里的风景区按所在区域提示，open 为该处的预计开放年份
      const rg0 = city.regions[city.region[c]], lk = city.cellLocked(c);
      if (rg0.hub) airportRegion = true;
      if (rg0.scenic && !lk) { hillC += ds; if (!hillHit) hillHit = [mx, my, rg0.name]; }
      else if (lk) {
        const rg = city.regions[city.lockRegion(c)];
        // 市外区域（passOnly，v3.0 玩家建议，如深圳图里的东莞·惠州）：线路可以穿过，只是不能设站；境外区域仍不能建设
        if (!rg.passOnly && !locked.some(function (l) { return l.name === rg.name; })) locked.push({ x: mx, y: my, name: rg.name, open: city.lockState().year[c] || null, lockNote: rg.lockNote });
      } else if (city.lu[c] === LU.AIRPORT) {
        if (airOk) { airC += ds; if (!airHit) airHit = [mx, my, D.airport.name]; }
        else if (!locked.some(function (l) { return l.open === D.airport.closeYear; })) locked.push({ x: mx, y: my, name: (D.airport.name || '机场') + '（运营中）', open: D.airport.closeYear });
      } else if (rg0.hub) {
        const name = activeAirport(city,rg0);
        if (name) { airC += ds; if (!airHit) airHit = [mx,my,name]; }
      }
      const plm = M.protectedLm(city, c); if (plm) { protC += ds; protNames.add(plm.name); if (!protHit) protHit = [mx, my]; }
      // 历史城区与古建周围的地下保护范围（v2.6）：只能走地下，隧道更贵
      const hk = city.heritage ? city.heritage[c] : 0;
      if (hk) { if (hk === 2) guardC += ds; else herC += ds; if (!herHit) herHit = [mx, my, city.heritageName(c), hk]; }
      cellLen.set(c, (cellLen.get(c) || 0) + ds);
      if (cellRoad) {
        if (city.onStreet(mx, my)) cellRoad.set(c, (cellRoad.get(c) || 0) + ds);
        else if (hk) offStreetHeritage += ds;
      }
    }
    // 曲线半径：用相隔约 60 m 的三点外接圆估计，减少采样噪声
    // radM（v4.1 区间限速）：每个采样点的曲线半径（米，直线为 Infinity），行车时间按它逐点限速
    let minR = Infinity, minRi = -1;
    const kk = Math.max(1, Math.round(0.24 / STEP)), radM = new Float32Array(n).fill(Infinity);
    for (let i = kk; i + kk < n; i++) {
      const p0 = pts[i - kk], p1 = pts[i], p2 = pts[i + kk];
      const a = U.dist(p0[0], p0[1], p1[0], p1[1]), b = U.dist(p1[0], p1[1], p2[0], p2[1]), c = U.dist(p0[0], p0[1], p2[0], p2[1]);
      const area2 = Math.abs((p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]));
      if (area2 < 1e-9 || a < 1e-6 || b < 1e-6) continue;
      const R = a * b * c / (2 * area2);
      radM[i] = R * CFG.CELL_M;
      if (R < minR) { minR = R; minRi = i; }
    }
    // 与运营中铁路的交叉（v1.9）：地面铁路 surf、高架铁路 via（同一走廊的多股轨道计为一处）
    const rx = city.railCross ? city.railCross(pts) : { surf: [], via: [] };
    let jur = -1, jurMix = false;
    if (jl) { let best = 0, nJ = 0; for (let k = 0; k < jl.length; k++) { if (jl[k] > 0.3) nJ++; if (jl[k] > best) { best = jl[k]; jur = k; } } jurMix = nJ > 1; }
    const g = {
      jur, jurMix,
      pts: pts, cum: cum, lenC: lenC, lenM: lenC * CFG.CELL_M, waterM: waterC * CFG.CELL_M, hillM: hillC * CFG.CELL_M, protM: protC * CFG.CELL_M, herM: herC * CFG.CELL_M, guardM: guardC * CFG.CELL_M, herHit: herHit,
      protNames: Array.from(protNames), locked: locked, outside: outside, cellLen: cellLen, minRadiusM: minR * CFG.CELL_M,
      minRxy: minRi >= 0 ? pts[minRi] : null, minRi: minRi, radM: radM,
      spanStart: spanStart, arcs: pts.arcs || null, hillHit: hillHit, protHit: protHit, waterHit: waterHit,
      airportRegion, airportYear: city.clockY, airM: airC * CFG.CELL_M, airHit: airHit, railSurf: rx.surf, railVia: rx.via, railS: rx.surf.length, railV: rx.via.length, cellRoad: cellRoad, offStreetHeritageM: offStreetHeritage * CFG.CELL_M,
    };
    if (geomCache.size > 3000) geomCache.clear();
    geomCache.set(key, g);
    return g;
  };
  M.clearCaches = function () { geomCache.clear(); };
  M.segGeom = function (net, seg, city) { return M.geomFromControl(M.segControl(net, seg), seg.type, city); };

  // 区间只存手动层。自动层由本站实际轨面推导，旧存档和普通车站无需写入新字段。
  const defaultFloor=(type,tier=0)=>type==='underground'?-2-tier:type==='elevated'?1+tier:0;
  const floorType=f=>f<0?'underground':f>0?'elevated':'surface';
  const validFloor=(f,type)=>Number.isInteger(f)&&f>=-4&&f<=3&&floorType(f)===type;
  M.segFloor=s=>s && validFloor(s.floor,s.type)?s.floor:0;
  function assignFloor(seg,floor){
    if(floor && validFloor(floor,seg.type))seg.floor=floor;
    else delete seg.floor;
  }
  M.setSegFloor=function(net,seg,floor){
    if(typeof seg==='string')seg=net.segments[seg];
    if(!seg)return 0;
    assignFloor(seg,floor);
    for(const other of M.coTrackSegs(net,seg))assignFloor(net.segments[other.id],floor);
    return M.segFloor(seg);
  };
  M.profileGeometry=function(net,seg){
    const pts=trackPoints(M.segControl(net,seg)),cum=U.cumLen(pts);
    return {pts,cum,lenC:cum[cum.length-1]};
  };

  // 换乘站分层（v3.4，只影响画面高度，不进模拟与存档）：在同一座车站相交（站台方向不同）的地下线路上下错开，后修的线路更深；
  // 相交的高架线路后修的更高；同向并排的线路（同台换乘）保持同一层。按线路开通先后逐条取「与已分好层、在某站相交的线路都不同」的最浅一层，最多三层
  const TIER_STEP = { underground: -10, elevated: 11 };   // 每层相差的米数（地下向下、高架向上）
  M.tierOffset = function (type, tier) {
    // 默认地下站在 B2。B1 浅埋时给顶板留出净空，保留 B2 至 B4 和高架原有标高。
    if (type === 'underground' && tier === -1) return 6.25 * 2 / CFG.CELL_M;
    const st = TIER_STEP[type]; return st && tier ? st * tier * 2 / CFG.CELL_M : 0;
  };
  M.depthTiers = function (net) {
    if (!segIdx.has(net)) return M.withSegIndex([net],()=>M.depthTiers(net));
    const out = { underground: new Map(), elevated: new Map() };
    const first = new Map(); for (const id in net.segments) { const s = net.segments[id], b = s.built ? s.built[0] * 12 + (s.built[1] || 1) : 1e9; if (!first.has(s.line) || b < first.get(s.line)) first.set(s.line, b); }
    const conflict = { underground: new Map(), elevated: new Map() }, same = { underground: new Map(), elevated: new Map() };
    const link = function (m, a, b) { if (a === b) return; let l = m.get(a); if (!l) m.set(a, l = new Set()); l.add(b); l = m.get(b); if (!l) m.set(b, l = new Set()); l.add(a); };
    // 共轨只在本站对齐，另一站的真实交叉仍可各自分层。此索引随编译结果失效。
    out.coGroups=new Map();
    out.coHosts=new Map();
    for (const sid in net.stations) {
      const groups=localGroups(net,sid);
      if(groups.length){
        const hosts=new Map();
        for(const group of groups)for(const l of group)hosts.set(l,group[0]);
        out.coGroups.set(sid,groups);
        out.coHosts.set(sid,hosts);
      }
      const st = net.stations[sid]; if (st.v) continue;
      const lines = M.stationLines(net, sid); if (lines.length < 2) continue;
      for (const type of ['underground', 'elevated']) {
        const ls = lines.filter(function (l) { return M.platType(st, l) === type; }); if (ls.length < 2) continue;
        const dir = ls.map(function (l) { const a = M.platformDir(net, sid, out.coHosts.get(sid)?.get(l)||l); return a == null ? 0 : a; });
        for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
          let d = Math.abs(dir[i] - dir[j]) % Math.PI; d = Math.min(d, Math.PI - d);
          link(d < 0.21 ? same[type] : conflict[type], ls[i], ls[j]);
        }
      }
    }
    for (const type of ['underground', 'elevated']) {
      const T = out[type], lines = Array.from(new Set(Array.from(conflict[type].keys()).concat(Array.from(same[type].keys()))));
      lines.sort(function (a, b) { return ((first.get(a) || 1e9) - (first.get(b) || 1e9)) || (M.idNum(a) - M.idNum(b)); });
      for (const l of lines) {
        const bad = new Set(); for (const o of conflict[type].get(l) || []) if (T.has(o)) bad.add(T.get(o));
        let pick = -1; for (const o of same[type].get(l) || []) if (T.has(o) && !bad.has(T.get(o))) { pick = T.get(o); break; }
        if (pick < 0) { pick = 0; while (bad.has(pick) && pick < 2) pick++; }
        T.set(l, pick);
      }
    }
    return out;
  };
  // 配对只在本站共用第一线的高度，另一站仍可分层交叉。
  M.platformTier = function (tiers, st, lid) {
    lid=tiers?.coHosts?.get(st?.id)?.get(lid)||lid;
    const level=st?.design && CM.StationDesign?.platform(st,lid)?.floor;
    if (level!=null) return level<0 ? -level-2 : Math.max(0,level-1);
    const type = M.platType(st, lid);
    return tiers?.[type]?.get(st.xp && st.xp[1] === lid ? st.xp[0] : lid) || 0;
  };
  M.platformFloor=function(tiers,st,lid){
    const type=M.platType(st,lid);
    return defaultFloor(type,M.platformTier(tiers,st,lid));
  };
  // 视觉高度以地图格为单位，坡度检验使用物理米，两者共用同一个楼层与过渡比例。
  M.floorH=function(floor){
    const type=floorType(floor);
    return M.typeH(type)+M.tierOffset(type,Math.abs(floor)-Math.abs(defaultFloor(type)));
  };
  function pointAtFloor(f){
    const type=floorType(f), h=M.floorH(f);
    const m=CFG.metro.levelM[type]+(h-M.typeH(type))*CFG.CELL_M/2;
    return {f,h,m};
  }
  const midpoint=(a,b)=>({h:(a.h+b.h)/2,m:(a.m+b.m)/2,type:floorType(a.f)===floorType(b.f)?floorType(a.f):null});
  const asFloor=(f,type)=>validFloor(f,type)?f:defaultFloor(type);

  // 同类自动段只过渡一次。手动层或中间改变建设方式时，按两端所需长度分配坡道。
  function profile(type,floor,a,b,pa,pb,len,gm,base){
    const direct=!floor && (validFloor(a.f,type)||a.type===type) && (validFloor(b.f,type)||b.type===type);
    const center=direct?b:pointAtFloor(floor || (validFloor(a.f,type)?a.f:validFloor(b.f,type)?b.f:base));
    const ga=Math.abs(a.m-center.m),gb=Math.abs(b.m-center.m),req=(ga+gb)/gm;
    const available=len-pa-pb, scale=Math.min(1,len*.8/Math.max(.01,pa+pb));
    const room=Math.max(.001,len-scale*(pa+pb));
    const span=direct?room:Math.min(room,req*1.4);
    const ra=span*ga/(ga+gb||1),rb=span-ra;
    // 近站两端用抛物线缓坡。余量不够时缩短竖曲线，避免普通 smoothstep 的峰值超坡。
    const ease=span>0?U.clamp(1-req/span,0,.16):0;
    return {a,b,center,req,available,ra,rb,pa:pa*scale,pb:pb*scale,len,ease};
  }
  function rampAt(u,ease){
    if(u<=0||u>=1)return u<=0?0:1;
    if(u<ease)return u*u/(2*ease*(1-ease));
    if(u>1-ease)return 1-(1-u)*(1-u)/(2*ease*(1-ease));
    return (u-ease/2)/(1-ease);
  }
  function sampleProfile(g,p,origin=0,sign=1){
    const {a,b,center,req,ra,rb,pa,pb,len,ease}=p,out=new Float32Array(g.cum.length);
    if(req<1e-6)return out.fill(center.h);
    for(let i=0;i<out.length;i++){
      const d=origin+sign*g.cum[i]*CFG.CELL_M;
      if(ra>0 && d<pa+ra)out[i]=U.lerp(a.h,center.h,rampAt((d-pa)/ra,ease));
      else if(rb>0 && len-d<pb+rb)out[i]=U.lerp(b.h,center.h,rampAt((len-d-pb)/rb,ease));
      else out[i]=center.h;
    }
    return out;
  }
  // 悬停预览尚无完整线网，按已知楼层和拟建的建设方式推导未落点的一端。
  M.floorProfile=function(g,floorA,type,floorB,floor=0,va=false,vb=false,gm=CFG.metro.maxGrade,approach=null){
    floor=M.segFloor({type,floor});
    // 虚拟节点切换建设方式时，两段各承担一半高差，预览也从实际衔接高度起步。
    const a=va && approach && approach.type!==type
      ? midpoint(pointAtFloor(M.segFloor(approach)||defaultFloor(approach.type)),pointAtFloor(floor||defaultFloor(type)))
      : pointAtFloor(floorA??(floor||asFloor(floorB,type)));
    const b=pointAtFloor(floorB??(floor||asFloor(floorA,type)));
    const half=CFG.metro.platformHalfM;
    return sampleProfile(g,profile(type,floor,a,b,va?0:half,vb?0:half,g.lenC*CFG.CELL_M,gm,defaultFloor(type)));
  };
  // 旧版建设方式接口只估算单段两端坡长，完整楼层校验使用上面的纵断面。
  M.rampNeed=function(tA,tS,tB,va,vb,gm){
    const lv=CFG.metro.levelM,grade=gm||CFG.metro.maxGrade;
    return {a:Math.abs(lv[tA]-lv[tS])/grade*(va ? .5 : 1),b:Math.abs(lv[tB]-lv[tS])/grade*(vb ? .5 : 1)};
  };
  const halfM=(st,sys,lid)=>st.v?0:M.platHalfOf(st,sys,lid)*CFG.CELL_M;
  function singleProfile(net,s,g,tiers){
    const a=net.stations[s.a],b=net.stations[s.b],sys=M.sysOf(net.lines[s.line]);
    return profile(s.type,M.segFloor(s),pointAtFloor(M.platformFloor(tiers,a,s.line)),
      pointAtFloor(M.platformFloor(tiers,b,s.line)),halfM(a,sys,s.line),halfM(b,sys,s.line),
      g.lenC*CFG.CELL_M,sys?.maxGrade||CFG.metro.maxGrade,defaultFloor(s.type,tiers[s.type]?.get(s.line)));
  }

  // 沿同一线的连续虚拟点寻找站台或手动轨道层，到分岔、异层或闭环为止。
  function branchFloor(net,s,id,tiers){
    const initial=s;
    while(!M.segFloor(s)){
      const next=s.a===id?s.b:s.a,st=net.stations[next];
      if(!st?.v){
        const f=M.platformFloor(tiers,st,s.line);
        if(validFloor(f,s.type))return f;
        break;
      }
      const following=M.segsAt(net,next).filter(o=>o.line===s.line && o!==s);
      if(following.length!==1||following[0].type!==s.type||following[0]===initial)break;
      id=next;s=following[0];
    }
    return M.segFloor(s)||null;
  }
  // 仅给含虚拟点的区间建立连续里程。中间转弯点不强制回到默认层。
  // 同一虚拟点有分岔或改变手动楼层时作为锚点，异制式坡道在两侧分担。
  M.prepareRailProfiles=function(net,tiers,geomMap){
    if(!segIdx.has(net))return M.withSegIndex([net],()=>M.prepareRailProfiles(net,tiers,geomMap));
    const out={...(tiers||M.depthTiers(net)),profiles:new Map()};
    const auto=s=>defaultFloor(s.type,out[s.type]?.get(s.line));
    const deck=s=>pointAtFloor(M.segFloor(s)||auto(s));
    // 分岔处优先保持共用主轨的标高，不能因为虚拟道岔没有站台就回到 L1/B2。
    // 连续曲线控制点沿同一方向仅追踪至下一实体站、异层边界或下一个分岔。
    const branchDeck=(s,id)=>pointAtFloor(branchFloor(net,s,id,out)??auto(s));
    function end(s,id){
      const st=net.stations[id];
      if(!st.v)return {id,q:pointAtFloor(M.platformFloor(out,st,s.line))};
      const near=M.segsAt(net,id),row=near.filter(o=>o!==s&&o.line===s.line);
      const adjacent=row[0],host=out.coHosts?.get(id)?.get(s.line);
      if(host){
        const branch=near.filter(o=>o.line===host);
        const group=out.coGroups?.get(id)?.find(ls=>ls.includes(host));
        if(branch.length&&group&&near.filter(o=>group.includes(o.line)).some(o=>!branch.some(h=>M.trackKey(h)===M.trackKey(o)))){
          const q=branchDeck(branch[0],id);
          const other=branch.length<2?q:branchDeck(branch[1],id);
          return {id,q:q.f===other.f?q:midpoint(q,other)};
        }
      }
      if(!adjacent)return {id,q:M.segFloor(s)?deck(s):null};
      if(row.length>1)return {id,q:branchDeck(near.find(o=>o.line===s.line),id)};
      if(adjacent.type!==s.type || M.segFloor(s)!==M.segFloor(adjacent)){
        const q=adjacent.type!==s.type?midpoint(deck(s),deck(adjacent)):
          !M.segFloor(s)?deck(adjacent):!M.segFloor(adjacent)?deck(s):midpoint(deck(s),deck(adjacent));
        return {id,q};
      }
      return {id,next:adjacent};
    }
    const seen=new Set();
    for(const id in net.segments){
      const seed=net.segments[id],A=net.stations[seed.a],B=net.stations[seed.b];
      if(!A||!B||(!A.v&&!B.v)||seen.has(seed))continue;
      const left=[],right=[];
      seen.add(seed);
      function trace(s,node,list,sign){
        for(;;){
          const entry=end(s,node),next=entry.next;
          if(!next||seen.has(next))return entry;
          seen.add(next);
          list.push({s:next,sign:next.a===node?sign:-sign});
          node=next.a===node?next.b:next.a;s=next;
        }
      }
      const a=trace(seed,seed.a,left,-1),b=trace(seed,seed.b,right,1);
      const chain=left.reverse().concat({s:seed,sign:1},right);
      let len=0;
      for(const rec of chain){
        const s=rec.s,o=geomMap?.get(s.id)||geomMap?.get(s),g=o?.g||o||M.profileGeometry(net,s);
        rec.origin=len;
        len+=g.lenC*CFG.CELL_M;
        if(rec.sign<0)rec.origin=len;
      }
      const sys=M.sysOf(net.lines[seed.line]),type=seed.type;
      const qa=a.q||(validFloor(b.q?.f,type)?b.q:deck(seed)), qb=b.q||(validFloor(a.q?.f,type)?a.q:deck(seed));
      const p=profile(type,M.segFloor(seed),qa,qb,halfM(net.stations[a.id],sys,seed.line),
        halfM(net.stations[b.id],sys,seed.line),len,sys?.maxGrade||CFG.metro.maxGrade,auto(seed));
      for(const rec of chain)out.profiles.set(rec.s.id,{p,origin:rec.origin,sign:rec.sign});
    }
    return out;
  };
  M.segHeight=function(net,s,g,tiers){
    tiers=tiers||M.depthTiers(net);
    if(!tiers.profiles&&(net.stations[s.a].v||net.stations[s.b].v))
      tiers=M.prepareRailProfiles(net,tiers,new Map([[s.id,g]]));
    const rec=tiers.profiles?.get(s.id);
    return rec?sampleProfile(g,rec.p,rec.origin,rec.sign):sampleProfile(g,singleProfile(net,s,g,tiers));
  };

  // ---------------- 天地换乘（v2.1 玩家反馈） ----------------
  // 车站可按线路分设站台层：lv[线路] 为该线路站台的建设方式（地下 / 地面 / 高架），未设置时与车站形式相同。
  // 车站形式（type）是主站台；其他站台层在车站内与主站台换乘（如地下线与高架线同站换乘）
  M.platType = function (st, lid) { return (st && st.lv && st.lv[lid]) || (st ? st.type : 'underground'); };
  // ---------------- 站厅规模、站台长度与站台形式（v3.7） ----------------
  // size 为站厅规模（小 / 中 / 大 / 超大，决定进出站能力）；pl 为站台长度（S / M / L，按线路制式换算成可停的节数，地铁为 4 / 6 / 8 节）；
  // pf 沿用原站台形式枚举，新形式只在玩家选择后启用。旧档没有 pl、pf：站台长度按原规模（超大型为 L），形式按建设方式（地下岛式、地面高架侧式），表现与原来一致
  M.PL_LIST = ['S', 'M', 'L'];
  M.PF_LIST = ['island', 'side', 'spanish', 'mixed', 'twin', 'triple', 'stackSide', 'stackIsland'];
  M.pfName = { island: '岛式', side: '侧式', spanish: '一岛两侧', mixed: '一岛一侧', twin: '双岛式', triple: '双岛三线式', stackSide: '叠侧式', stackIsland: '叠岛式' };
  M.defPl = function (size) { return size === 'XL' ? 'L' : (size === 'S' || size === 'L' ? size : 'M'); };
  M.platLen = function (st, lid) { const p = st?.design && CM.StationDesign?.platform(st,lid); if (p) return p.pl; return st && (st.pl === 'S' || st.pl === 'M' || st.pl === 'L') ? st.pl : M.defPl(st && st.size); };
  M.defPf = function (type) { return type === 'underground' ? 'island' : 'side'; };
  M.platForm = function (st, lid) { const p = st?.design && CM.StationDesign?.platform(st,lid); if (p) return p.pf; return st && CFG.metro.platForm[st.pf] ? st.pf : M.defPf(st && st.type); };
  // 画面上的站台长度档（v3.7）：按站台长度；超大型站厅配最长站台时沿用原来超大型站的长度，旧档画面不变
  M.platKey = function (st, lid) { const pl = M.platLen(st,lid); return st && st.size === 'XL' && pl === 'L' ? 'XL' : pl; };
  // 双岛四线。xp[0] 走两侧外轨，xp[1] 走中间内轨。旧车站不带 xp，不推断、不挪动。
  M.sharedRatio = 0.5;
  // 建设只看本站的实际站台。线路在别处交叉时的显示深度不限制本站配对。
  const pairAngle = Math.PI / 12 + 0.0001, pairDistance = 30 + 1e-6;
  const parallel = (radians, limit) => Math.abs(Math.cos(radians)) >= Math.cos(limit);
  M.canAlignPlatforms = function (radians, distance) {
    return parallel(radians, pairAngle) && distance <= pairDistance;
  };
  M.sharedIssue = function (net, st, a, b, aligned = false) {
    if (!st || st.v || st.portal || !a || !b || a === b || !net.lines[a] || !net.lines[b]) return '两条线路都需要接入本站。';
    if(st.design&&[a,b].some(lid=>(CM.StationDesign?.track?.(st,lid)||'normal')!=='normal'))return CM.I18n?.get?.()==='en'?'Switch to double track before sharing a platform.':'越行或折返站台需要独立配线，请先调整为普通双线。';
    const type = M.platType(st, a);
    if (type !== M.platType(st, b) || (st.design && CM.StationDesign?.platform(st,a)?.floor !== CM.StationDesign?.platform(st,b)?.floor)) return '站台层不同，请先调整各线路站台层。';
    if (M.sysId(net.lines[a]) !== M.sysId(net.lines[b])) return '线路制式不同，无法共用站台。';
    if (aligned && (!Number.isFinite(st.pd?.[a]) || !Number.isFinite(st.pd?.[b]))) return '站台方向已改变。';
    const x = M.platformDir(net, st.id, a), y = M.platformDir(net, st.id, b);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return '两条线路都需要接入本站。';
    if (!parallel(x - y, aligned ? 0.0002 : pairAngle)) return '夹角超过 15°，请调整站台方向。';
    const tracks = new Map();
    for (const seg of M.segsAt(net, st.id) || Object.values(net.segments)) {
      if (seg.a !== st.id && seg.b !== st.id) continue;
      if (seg.line === a || seg.line === b) {
        const key = M.trackKey(seg);
        if (tracks.has(key) && tracks.get(key) !== seg.line) return '两线在本站共用区间，需要各自独立的轨道。';
        tracks.set(key, seg.line);
      } else if (M.platType(st, seg.line) === type && (!st.design || CM.StationDesign?.platform(st,a)?.floor === CM.StationDesign?.platform(st,seg.line)?.floor) && M.platSepM(st, a, seg.line) < 30 - 1e-6) {
        const dir = M.platformDir(net, st.id, seg.line);
        if (dir != null && Math.abs(Math.cos(x - dir)) > Math.cos(0.21)) return '另一条平行线占用站位，请先移开它的站台。';
      }
    }
    if (M.platSepM(st, a, b) > (aligned ? 0.01 : pairDistance)) return '间距超过 30 m，请用「修改」移近站台。';
    return null;
  };
  M.pairAllowed = function (net, st, a, b, tiers, aligned) {
    return !M.sharedIssue(net, st, a, b, aligned);
  };
  M.setShared = function (net, sid, pair) {
    const st = net.stations[sid];
    if (!st) return { error: '两条线路都需要接入本站。' };
    if (!pair) { delete st.xp; return; }
    const [a, b] = pair, error = M.sharedIssue(net, st, a, b);
    if (error) return { error };
    const dir = M.platformDir(net, sid, a);
    M.setPlatformDir(net, sid, a, dir);
    M.setPlatformDir(net, sid, b, dir);
    // 沿用第一线的精确位置，避免浮点误差把刚好偏移 10 m 的站台吸回原点。
    if (st.po?.[a]) st.po[b] = st.po[a].slice();
    else if (st.po) { delete st.po[b]; if (!Object.keys(st.po).length) delete st.po; }
    st.xp = [a, b];
  };
  M.pruneShared = function (net, loading = false) {
    const paired = [], custom = [];
    for (const s of Object.values(net.stations)) { if(s.xp!=null)paired.push(s); if(s.design||s.finish)custom.push(s); }
    if (!paired.length && !custom.length) return;
    return M.withSegIndex([net], function () {
      for (const s of paired) {
        if (!Array.isArray(s.xp) || s.xp.length !== 2 || M.sharedIssue(net, s, s.xp[0], s.xp[1], true)) delete s.xp;
      }
      let recovered=false;
      for(const s of custom)if(CM.StationDesign?.reconcile(net,s,loading))recovered=true;
      return recovered;
    });
  };
  M.isShared = function (s, lid) { return !!(s && s.xp && s.xp.includes(lid)); };
  M.doorSide = function (s, lid) {
    if (CM.StationDesign?.track?.(s,lid)==='passing')return -1;
    if (M.isShared(s, lid)) return s.xp[0] === lid || CM.StationDesign?.flip(s,lid) ? -1 : 1;
    const pf = M.platForm(s,lid);
    return pf === 'spanish' ? 0 : pf === 'side' || pf === 'stackSide' || pf === 'mixed' ? 1 : -1;
  };
  // 站台平面布局（v3.9，只用于画面）：按站台形式与线路车辆的型式，给出站内轨道中心到站台中线的距离 tk 与各座站台 [中心, 半宽]（米，横向）。
  // 侧式：两条轨道在中间（tk 即区间的轨道中心距），两侧各一座站台；岛式：一座站台在中间，两条轨道在站台外侧（列车进站前向外分开）；
  // 一岛两侧：两条轨道分别夹在岛式与侧式站台之间。out 为最外缘，k 为站台长度系数（轻轨类站台较短）。
  // E 为站台临轨边缘到轨道中心，sh 侧式站台半宽（shU 地下），ih 岛式站台半宽，ihS 一岛两侧中间站台半宽
  const PLAT_LAY = {
    metro: { E: 2.1, sh: 3, shU: 2.75, ih: 4.5, ihS: 3.5, k: 1 },
    lrv: { E: 1.48, sh: 2, ih: 3, ihS: 2.5, k: 0.75 },
    tram: { E: 1.43, sh: 1.6, ih: 2.4, ihS: 2, k: 0.6 },
    apm: { E: 1.55, sh: 2.2, ih: 3.3, ihS: 2.8, k: 0.45 },
    brt: { E: 1.46, sh: 1.6, ih: 2.5, ihS: 2, k: .31 },
    maglev: { E: 1.94, sh: 2.9, ih: 4, ihS: 3.4, k: .87 },
    mono: { E: 1.65, sh: 2.1, ih: 3.2, ihS: 2.6, k: 0.6 },
  };
  M.PLAT_HALF = { S: 0.28, M: 0.36, L: 0.46, XL: 0.58 };   // 站台半长（格），供地图与列车绘制共用
  function platformTrackCenter(pf, dimensions, base) {
    if (pf === 'island') return Math.max(base, dimensions.ih + dimensions.E);
    if (pf === 'spanish') return Math.max(base, dimensions.ihS + dimensions.E);
    return base;
  }
  M.maglevHalfBeam = () => (CFG.systems?.maglev?.beamWidth || 2.76) / 2;
  M.platLayout = function (pf, tf, tc, under, width, deck = 0) {
    const base = PLAT_LAY[tf] || PLAT_LAY.metro, E = base.E, t0 = tc || 2.4;
    const w = width ? Math.min(20, Math.max(6, width)) : 0;
    const P = w ? { ...base, ih: w/2, ihS: w/4 } : base;
    const sh = w ? (pf==='spanish'? w/8 : w/4) : pf==='mixed' ? P.ih/2 : under && P.shU ? P.shU : P.sh;
    // 站台和股道共用同一个横断面（米）。tracks 从负到正，首尾通行，内轨为预留。
    if (pf === 'stackSide') {
      const sign = deck ? 1 : -1, half = w ? w/2 : 2*sh;
      return { tk: 0, k:P.k, E, tracks:[0], plats:[[sign*(E+half),half]], edges:[sign*E], out:E+2*half };
    }
    if (pf === 'mixed' || pf === 'triple') {
      const center = E+P.ih, far = center+P.ih, tk = far+E;
      const other = pf === 'mixed' ? [tk+E+sh,sh] : [center,P.ih];
      return { tk, k:P.k, E, tracks:[-tk,0,tk], plats:[[-center,P.ih],other],
        edges:pf === 'mixed' ? [-far,-E,tk+E] : [-far,-E,E,far], out:Math.max(tk+E,other[0]+other[1]) };
    }
    if (pf === 'stackIsland') {
      const ly = M.platLayout('island',tf,tc,under,width);
      return { ...ly, tracks:[-ly.tk,ly.tk] };
    }
    if (pf === 'twin') {
      const ly = M.platLayout('passing',tf,tc,under,width);
      return { ...ly, tracks:[-ly.tk,-t0,t0,ly.tk] };
    }
    if (pf === 'shared'||pf === 'passing') {
      const edge = t0 + E, center = edge + P.ih, far = edge + 2 * P.ih, tk = far + E;
      return { tk, inner: t0, k: P.k, E, plats: [[-center, P.ih], [center, P.ih]],
        edges: [-far, -edge, edge, far], out: tk + E };
    }
    const tk = platformTrackCenter(pf, P, t0);
    if (pf === 'island') return { tk, k: P.k, E, plats: [[0, P.ih]], edges: [-P.ih, P.ih], out: tk + E };
    const c = tk + E + sh, plats = [[-c, sh], [c, sh]];
    const edges = [-(tk + E), tk + E];
    if (pf === 'spanish') { plats.unshift([0, P.ihS]); edges.unshift(-P.ihS, P.ihS); }
    return { tk, k: P.k, E, plats, edges, out: c + sh };
  };
  // 列车与轨道在车站处向外分开的距离（米，岛式、一岛两侧才有）；f 为线路车辆的车体型式（fleet.js FORM，缺省为地铁）
  M.platSpread = function (st, f, lid) {
    if (!st || st.v) return 0;
    const tf = f && PLAT_LAY[f.id] ? f.id : 'metro', tc = (f && f.tc) || 2.4;
    if (CM.StationDesign?.track?.(st,lid)==='passing')return M.platLayout('passing',tf,tc,false,CM.StationDesign.width(st,lid)).tk-tc;
    if (M.isShared(st, lid)) return st.xp[0] === lid ? M.platLayout('shared', tf, tc, false, CM.StationDesign?.width(st,lid)).tk - tc : 0;
    return M.platLayout(M.platForm(st,lid), tf, tc, M.platType(st,lid) === 'underground', CM.StationDesign?.width(st,lid)).tk - tc;
  };
  // 站台范围内为 1，出站后约 50 m 内平滑回到 0（x 为到车站中心的沿线距离，hl 为站台半长，都以格计）
  M.platRamp = function (x, hl) { x = Math.abs(x); if (x <= hl) return 1; const u = 1 - (x - hl) / 0.2; return u <= 0 ? 0 : u * u * (3 - 2 * u); };
  // 同台部分取实体长边，各线运行编组仍由本线站台有效长决定。
  M.platPhysicalLen = function(st,lid){
    const key=M.platKey(st,lid);
    if(!st?.design||!M.isShared(st,lid))return key;
    const mate=M.platKey(st,st.xp[0]===lid?st.xp[1]:st.xp[0]);
    return M.PLAT_HALF[mate]>M.PLAT_HALF[key]?mate:key;
  };
  M.platHalfOf = function (st, f, lid) { const P = PLAT_LAY[f && PLAT_LAY[f.id] ? f.id : 'metro']; return (M.PLAT_HALF[M.platPhysicalLen(st,lid)] || 0.36) * P.k; };
  // 改站厅规模时保留原站台长度；改站台长度时与站厅默认长度相同就不单独记
  M.setHall = function (st, sz) { if (!st) return; const keep = M.platLen(st); st.size = sz; if (keep !== M.defPl(sz)) st.pl = keep; else delete st.pl; };
  M.setPlatLen = function (st, pl, lid, net) {
    if (!st) return;
    if (st.design) {
      const group=lid!=null && net && M.coPlatformGroups(net,st.id).find(g=>g.includes(lid));
      for (const p of st.design.platforms) if (lid==null || p.lid===lid || group?.includes(p.lid)) p.pl=pl;
      if (lid!=null && st.design.platforms[0]?.lid!==lid && !group?.includes(st.design.platforms[0]?.lid)) return;
    }
    if (pl !== M.defPl(st.size)) st.pl = pl; else delete st.pl;
  };
  M.needsExtension = function(st,pl){
    const short=len=>M.PL_LIST.indexOf(len)<M.PL_LIST.indexOf(pl);
    return st.design?st.design.platforms.some(q=>short(q.pl)):short(M.platLen(st));
  };
  M.extendPlat = function(st,pl){
    if(!st.design){if(M.needsExtension(st,pl))M.setPlatLen(st,pl);return;}
    for(const q of st.design.platforms)if(M.PL_LIST.indexOf(q.pl)<M.PL_LIST.indexOf(pl))M.setPlatLen(st,pl,q.lid);
  };
  const pfCost = function (pf, type) { const F = CFG.metro.platForm[pf] || {}; return type === 'underground' && F.costUnder != null ? F.costUnder : (F.cost || 1); };
  // 站台形式相对该建设方式默认形式的造价系数（默认形式为 1，旧站造价不变）
  M.pfCostK = function (pf, type) { return pfCost(pf || M.defPf(type), type) / pfCost(M.defPf(type), type); };
  // 站台可停的最长编组：按停靠线路的制式（轻轨、电车的节数不同），没有线路时按默认制式
  M.platCars = function (net, sid, lid) {
    const st = net.stations[sid], pl = M.platLen(st,lid), lines = lid ? [lid] : M.stationLines(net, sid);
    let n = 0; for (const l of lines) { const SY = M.sysOf(net.lines[l]), CB = SY && SY.carsBySize || CFG.metro.carsBySize; n = Math.max(n, CB[M.platLen(st,l)] || 0); }
    return n || CFG.metro.carsBySize[pl];
  };
  // ---------------- 虚拟节点 ----------------
  // 虚拟节点存在车站表里（v: 1），是线路上不停车、不上下客的控制点：把一段轨道分成几段，各段可以用不同的建设方式（如穿过保护区的一段改为隧道），
  // 可以固定绕开房屋的走向，也可以让两条线路在虚拟节点之间共用轨道、在节点处分开（共线不必以车站为单位）。
  // 线路形态（lineTopo）与运营编译把虚拟节点收缩掉：路线的站序只有真实车站，经过虚拟节点的几段合成一个区间
  M.isVirt = function (st) { return !!(st && st.v); };
  // 虚拟节点和车站共用编号空间。只有正式车站已支付站房费用并可以经营。
  M.realStation = function (net, id) {
    const s = net.stations[id];
    return s?.v ? null : s;
  };
  // 原位设站，不拆轨道或重编线路。保留既有线路的站台长度，避免缩短可用编组。
  M.upgradeVirtual = function (net, sid, city) {
    const old = net.stations[sid];
    if (!M.isVirt(old)) return { error: '虚拟节点已不存在' };
    const byLine = new Map(), floors = new Map();
    let pl = 'M';
    M.withSegIndex([net], () => {
      const near = M.segsAt(net, sid);
      const groups = M.coPlatformGroups(net, sid);
      const lids = M.stationLines(net, sid);
      for (const lid of lids) {
        const group = groups.find(ls => ls.includes(lid)) || [lid];
        const host = group[0];
        if (!byLine.has(host)) {
          const segments = near.filter(s => group.includes(s.line));
          // 高架与地下过渡处优先沿用节点原建设方式；共轨线路必须共用一种站台层。
          const type = segments.find(s => s.type === old.type)?.type || segments[0].type;
          byLine.set(host, type);
          const manual = new Set(), adjacent = new Set();
          for (const seg of segments) {
            if (seg.type !== type) continue;
            const floor = M.segFloor(seg);
            if (floor) { manual.add(floor); continue; }
            const next = branchFloor(net, seg, sid, null);
            if (next != null) adjacent.add(next);
          }
          const levels = manual.size ? manual : adjacent;
          const floor = levels.size === 1 ? levels.values().next().value : null;
          if (validFloor(floor, type) && floor !== defaultFloor(type)) floors.set(host, floor);
        }
        byLine.set(lid, byLine.get(host));
        if (floors.has(host)) floors.set(lid, floors.get(host));
        if (pl !== 'L') for (const seg of M.lineSegs(net, lid)) {
          if ([seg.a, seg.b].some(id => {
            const s = M.realStation(net, id);
            return s && M.platLen(s, lid) === 'L';
          })) { pl = 'L'; break; }
        }
      }
    });
    const type = byLine.values().next().value || old.type || 'underground';
    const s = { id: sid, x: old.x, y: old.y, name: M.suggestName(net, old.x, old.y, city), type, size: 'M' };
    if (pl !== M.defPl(s.size)) s.pl = pl;
    for (const [lid, level] of byLine) if (level !== type) (s.lv ||= {})[lid] = level;
    net.stations[sid] = s;
    const index = segIdx.get(net);
    if (index) for (const lid of byLine.keys()) index.topo.delete(lid);
    if (floors.size) applyInsertionFloors(net, s, city, q => floors.get(q.lid));
    return { station: sid };
  };
  // 虚拟节点升级和普通插站都复用设计器排布非默认楼层，不继承别站的出入口和设施。
  function applyInsertionFloors(net, st, city, level) {
    const D = CM.StationDesign;
    if (!D?.plan) return;
    const layout = D.plan(net, st.id, city);
    for (const q of layout.platforms) q.floor = level(q) ?? q.floor;
    if (layout.platforms[0].floor > 1) layout.hall = 1;
    const plan = D.auto(layout, city, st, net);
    delete plan.coGroups;
    // 共轨站台只占一份空间。校验时从当前线网取分组，不将临时分组写入存档。
    D.useGroups(net, st.id, plan);
    if (!D.verifyShape(plan) && !D.siteIssue(city, st, plan) && !D.placement(net, plan)) st.design = plan;
  }
  // 区段在端点 sid 处的端点建设方式：车站为本线站台层；虚拟节点为本线在节点另一侧区段的建设方式（无另一侧时同本段），坡道在节点两侧各做一半
  M.endType = function (net, seg, sid) {
    const st = net.stations[sid];
    if (!M.isVirt(st)) return M.platType(st, seg.line);
    const near = M.segsAt(net, sid);
    if (near) { for (const o of near) if (o !== seg && o.line === seg.line && (o.a === sid || o.b === sid)) return o.type; return seg.type; }
    for (const id in net.segments) { const o = net.segments[id]; if (o !== seg && o.line === seg.line && (o.a === sid || o.b === sid)) return o.type; }
    return seg.type;
  };
  M.stationLevels = function (net, sid) {
    const st = net.stations[sid]; if (!st) return [];
    const set = new Set([st.type]);
    for (const lid of M.stationLines(net, sid)) set.add(M.platType(st, lid));
    return ['underground', 'surface', 'elevated'].filter(function (t) { return set.has(t); });
  };
  M.levelsText = function (types) { return types.map(function (t) { return CFG.metro.typeName[t]; }).join(' + '); };
  // 整理站台层：去掉已不经过本站或与车站形式相同的记录；车站形式已没有线路使用时，改用使用最多的站台层（原有站台）
  M.normalizeLevels = function (net) {
    const serve = new Map();
    for (const id in net.segments) { const s = net.segments[id]; for (const e of [s.a, s.b]) { if (!serve.has(e)) serve.set(e, new Set()); serve.get(e).add(s.line); } }
    for (const sid in net.stations) {
      const st = net.stations[sid];
      if (st.ax != null && serve.has(sid)) {
        const lid = M.sortIds(Array.from(serve.get(sid)))[0];
        if (!st.axAuto && st.pd?.[lid] == null) M.setPlatformDir(net, sid, lid, st.ax);
        delete st.ax; delete st.axAuto;
      }
      if (!st.lv && !st.pd && !st.po) continue;
      const lines = serve.get(sid) || new Set();
      if (st.po) {
        for (const lid of Object.keys(st.po)) {
          const p = st.po[lid];
          if (!lines.has(lid) || !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) delete st.po[lid];
          else if (Math.hypot(p[0], p[1]) > M.platOffMax() + 0.001) M.setPlatOffset(st, lid, p[0], p[1]);
        }
        if (!Object.keys(st.po).length) delete st.po;
      }
      // 站台方向（pd）：只保留仍经过本站的线路
      if (st.pd) { for (const lid of Object.keys(st.pd)) if (!lines.has(lid) || !isFinite(st.pd[lid])) delete st.pd[lid]; if (!Object.keys(st.pd).length) delete st.pd; }
      if (!st.lv) continue;
      for (const lid of Object.keys(st.lv)) if (!lines.has(lid) || st.lv[lid] === st.type || !CFG.metro.typeName[st.lv[lid]]) delete st.lv[lid];
      if (lines.size && Array.from(lines).every(function (lid) { return st.lv[lid]; })) {
        const cnt = {}; lines.forEach(function (lid) { cnt[st.lv[lid]] = (cnt[st.lv[lid]] || 0) + 1; });
        const main = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a] || a.localeCompare(b); })[0];
        st.type = main;
        for (const lid of Object.keys(st.lv)) if (st.lv[lid] === main) delete st.lv[lid];
      }
      if (!Object.keys(st.lv).length) delete st.lv;
    }
  };
  // 站台随实际区段改号。分岔站仍有原线时，新线沿用站位，不抢走原线的同台关系。
  M.moveLevels = function (net, from, to, segs, junctions) {
    const touched = new Set(), retained = new Set();
    if (segs) {
      for (const s of segs) { touched.add(s.a); touched.add(s.b); }
      for (const s of M.lineSegs(net, from)) { retained.add(s.a); retained.add(s.b); }
    }
    for (const sid of segs ? touched : Object.keys(net.stations)) {
      const st = net.stations[sid];
      if (!st || junctions?.has(sid)) continue;   // 贯通处已有保留线的站台，以其位置和方向为准
      for (const k of ['lv', 'pd', 'po']) {
        const value = st[k]?.[from];
        if (value != null && st[k][to] == null) st[k][to] = k === 'po' ? value.slice() : value;
      }
      if (st.design && !retained.has(sid) && !CM.StationDesign?.platform(st,to)) CM.StationDesign?.rename(st.design,id=>id===from?to:id);
      if (M.isShared(st, from) && !retained.has(sid)) st.xp = st.xp.map(lid => lid === from ? to : lid);
    }
    M.normalizeLevels(net);
  };
  // 站台方向（v2.1 玩家反馈）：angle 为弧度（null 恢复自动，按相邻区段取顺直方向）；方向只决定站台直线段的朝向，正反等价
  M.setPlatformDir = function (net, sid, lid, angle) {
    const st = net.stations[sid]; if (!st) return;
    if (angle == null) { if (st.pd) { delete st.pd[lid]; if (!Object.keys(st.pd).length) delete st.pd; } return; }
    let a = angle % Math.PI; if (a < 0) a += Math.PI;
    st.pd = Object.assign({}, st.pd || {}); st.pd[lid] = Math.round(a * 1e4) / 1e4;
  };
  // 当前站台方向（弧度，0–π）：取本线在本站任一区段的站台切线
  M.platformDir = function (net, sid, lid, near = M.segsAt(net, sid)) {
    const candidates = near || net.segments;
    for (const id in candidates) {
      const s = candidates[id];
      if (s.line !== lid || (s.a !== sid && s.b !== sid)) continue;
      const tangent = M.stationTangent(net, s, sid, near);
      const a = Math.atan2(tangent[1], tangent[0]) % Math.PI;
      return a < 0 ? a + Math.PI : a;
    }
    return null;
  };
  // 车站规模（v2.7）：超大型站在城市进入最后一个历史阶段后解锁，教程地图没有；已有的超大型站一直可选
  M.xlYear = function () { const D = CM.DATA, S = D.stages; return D.fictional || !S || !S.length ? Infinity : S[S.length - 1][0]; };
  M.xlUnlocked = function (y) { return y >= M.xlYear(); };
  M.sizeList = function (y, cur) { return M.xlUnlocked(y) || cur === 'XL' ? ['S', 'M', 'L', 'XL'] : ['S', 'M', 'L']; };
  // 站台方向相对已建是否有实质变化（v2.6.1）：接新区段时自动锁定的方向等于原来的方向，不算改动，也不算既有区段改线
  function platMoved(a, b, lid, oldLid = lid) {
    const p = a?.po?.[lid], q = b?.po?.[oldLid];
    return p?.[0] !== q?.[0] || p?.[1] !== q?.[1];
  }
  M.platDirChanged = function (off, draft, sid, lid, oldLid = lid) {
    const a0 = draft.stations[sid], b0 = off.stations[sid], a = a0 && a0.pd && a0.pd[lid], b = b0 && b0.pd && b0.pd[oldLid];
    if (a === b || (a == null && b == null)) return false;
    if (a == null || b != null || !b0) return true;
    const cur = M.platformDir(off, sid, oldLid); if (cur == null) return true;
    const d = Math.abs(a - cur) % Math.PI;
    return Math.min(d, Math.PI - d) > 0.002;
  };
  // 拆分、贯通只改线路号。用仍接在本站的原区段核对内外轨，避免按新建双岛重复计费。
  M.sameShared = function (off, draft, sid) {
    const before = off.stations[sid]?.xp, after = draft.stations[sid]?.xp;
    if (!before || !after) return !before && !after;
    return after.every((lid, i) => {
      if (lid === before[i]) return true;
      const near = M.segsAt(draft, sid) || Object.values(draft.segments);
      return near.some(s => {
        const old = off.segments[s.id];
        return s.line === lid && (s.a === sid || s.b === sid) && old?.line === before[i] && (old.a === sid || old.b === sid);
      });
    });
  };
  M.platDirsChanged = function (off, draft, sid, position = false) {
    const a = draft.stations[sid], b = off.stations[sid];
    // 未接线站点用 ax 保存走向，单独调整也应能提交建设。
    if (!position && a && b && (a.ax !== b.ax || !!a.axAuto !== !!b.axAuto) && !M.stationLines(draft,sid).length) return true;
    if (!a?.pd && !a?.po && !b?.pd && !b?.po) return false;
    const near = M.segsAt(draft, sid) || Object.values(draft.segments).filter(s => s.a === sid || s.b === sid);
    // 同一站可能只拆走一部分区段，逐段按原编号比较，照顾分岔点两侧。
    return near.some(s => {
      const old = off.segments[s.id], from = old && (old.a === sid || old.b === sid) ? old.line : s.line;
      return position ? platMoved(a, b, s.line, from) : M.platDirChanged(off, draft, sid, s.line, from);
    });
  };
  M.setPlatform = function (net, sid, lid, type) {
    const st = net.stations[sid]; if (!st) return;
    const lines = M.stationLines(net, sid);
    if (lines.length <= 1) { st.type = type; delete st.lv; return; }
    st.lv = Object.assign({}, st.lv || {}); st.lv[lid] = type;
    M.normalizeLevels(net);
  };

  // ---------------- 共线运营（v2.1 玩家反馈） ----------------
  // 同两站之间、转弯点相同（含反向）且建设方式相同的不同线路区段是同一条物理轨道：只建一次、只收一次费用，
  // 两条线路的列车共用这段轨道（如上海 3、4 号线共线段）。键按车站编号从小到大的方向记录转弯点
  M.trackKey = function (s) {
    const fwd = M.idNum(s.a) <= M.idNum(s.b), pts = (s.pts || []).slice();
    if (!fwd) pts.reverse();
    return (fwd ? s.a + '|' + s.b : s.b + '|' + s.a) + '|' + s.type + (s.curve === 'smooth' ? '|s' : s.curve === 'arc' ? '|a' : '') + '|' + pts.map(function (p) { return p[0].toFixed(3) + ',' + p[1].toFixed(3); }).join(';');
  };
  // 建设凭证随车站和物理轨道保存。编号标识同一笔费用，复制到共线区段时只计一次。
  function mergeBuildPayments(list, overlap) {
    const merged = new Map();
    for (const part of list) {
      const local = new Map();
      for (const [seq, ref, amount] of part || []) {
        const key = seq + ":" + ref, prev = local.get(key);
        local.set(key, [seq, ref, (prev?.[2] || 0) + amount]);
      }
      for (const [key, [seq, ref, amount]] of local) {
        const prev = merged.get(key)?.[2] || 0;
        merged.set(key, [seq, ref, overlap ? Math.max(prev, amount) : prev + amount]);
      }
    }
    return Array.from(merged.values());
  }
  M.recordBuildPayments = function (net, items, seq) {
    const charges = new Map();
    const add = (ref, amount) => {
      if (amount > 0 && (net.segments[ref] || net.stations[ref])) charges.set(ref, (charges.get(ref) || 0) + amount);
    };
    for (const { ref, amount, trackShares } of items) {
      if (trackShares) for (const [id, share] of trackShares) add(id, amount * share);
      else add(ref, amount);
    }
    for (const [ref, amount] of charges) {
      const asset = net.segments[ref] || net.stations[ref];
      asset.buildPayments = (asset.buildPayments || []).concat([[seq, ref, amount]]);
    }
    const shared = new Map();
    for (const seg of Object.values(net.segments)) {
      const key = M.trackKey(seg);
      let parts = shared.get(key);
      if (!parts) shared.set(key, parts = []);
      parts.push(seg);
    }
    M.withSegIndex([net],()=>eachPhysicalTrack(net,shared,parts=>{
      if (parts.length < 2 || !parts.some(seg => seg.buildPayments?.length)) return;
      const paid = mergeBuildPayments(parts.map(seg => seg.buildPayments), true);
      for (const seg of parts) seg.buildPayments = paid;
    }));
  };
  function splitBuildPayments(seg, first, second, share) {
    if (!seg.buildPayments?.length) return;
    first.buildPayments = seg.buildPayments.map(([seq, ref, amount]) => [seq, ref, amount * share]);
    second.buildPayments = seg.buildPayments.map(([seq, ref, amount]) => [seq, ref, amount - amount * share]);
  }
  // 实体共轨按当前站的邻接段推导，不往车站或区段写入宿主编号。
  // 旧档中手动错位、独立配线、同台换乘和不同楼层优先。两端都兼容才复用。
  function compatiblePlatform(net, st, a, b) {
    if (!st || !net.lines[a] || !net.lines[b] || M.sysId(net.lines[a]) !== M.sysId(net.lines[b])) return false;
    if (st.v) return true;
    if (M.platType(st,a)!==M.platType(st,b) || st.xp?.includes(a) || st.xp?.includes(b) || M.platSepM(st,a,b)>.001) return false;
    const pa=st.pd?.[a], pb=st.pd?.[b];
    if (pa!=null && pb!=null && Math.abs(Math.sin(pa-pb))>.0002) return false;
    if (!st.design) return true;
    if (st.design.transfers?.some?.(t=>t && t.kind!=='auto' &&
      ((t.a===a && t.b===b)||(t.a===b && t.b===a)))) return false;
    const x=CM.StationDesign?.platform(st,a), y=CM.StationDesign?.platform(st,b);
    if ([x,y].some(q=>q && (q.track && q.track!=='normal' || q.pf==='stackIsland'))) return false;
    if (!x || !y) return true; // 接入尚无独立设计的新线
    return x.floor===y.floor && x.pl===y.pl && x.pf===y.pf && x.width===y.width &&
      Math.hypot(x.x-y.x,x.y-y.y)<.001 && Math.abs(Math.sin(x.angle-y.angle))<.0002;
  }
  function localGroups(net,sid) {
    const near=M.segsAt(net,sid) || Object.values(net.segments).filter(s=>s.a===sid || s.b===sid);
    if (near.length<2 || near.every(s=>s.line===near[0].line)) return NO_SEGS;
    const byKey=new Map(), groups=[], st=net.stations[sid];
    for (const s of near) {
      const key=M.trackKey(s);
      if(!byKey.has(key))byKey.set(key,[]);
      byKey.get(key).push(s);
    }
    // 一条线可先与甲共轨、过站后再与乙共轨。只在本站合并相连的兼容组。
    for (const list of byKey.values()) {
      if(list.length<2)continue;
      const end=net.stations[list[0].a===sid?list[0].b:list[0].a];
      list.sort((a,b)=>M.idNum(a.id)-M.idNum(b.id));
      for(let i=1;i<list.length;i++)for(let j=0;j<i;j++) {
        const a=list[j].line,b=list[i].line;
        if(a===b || !compatiblePlatform(net,st,a,b) || !compatiblePlatform(net,end,a,b))continue;
        const left=groups.find(g=>g.includes(a)),right=groups.find(g=>g.includes(b));
        if(left && left===right)continue;
        const members=Array.from(new Set([...(left||[a]),...(right||[b])]));
        if(members.some((x,k)=>members.slice(k+1).some(y=>!compatiblePlatform(net,st,x,y))))continue;
        if(left)groups.splice(groups.indexOf(left),1);
        if(right)groups.splice(groups.indexOf(right),1);
        groups.push(members);
      }
    }
    return groups;
  }
  M.coPlatformGroups=function(net,sid,tiers){
    return tiers?.coGroups ? tiers.coGroups.get(sid)||NO_SEGS : localGroups(net,sid);
  };
  M.coPlatform=function(net,st,lid,tiers){
    if (!st || !lid) return lid;
    if (tiers?.coHosts) return tiers.coHosts.get(st.id)?.get(lid)||lid;
    return localGroups(net,st.id).find(group=>group.includes(lid))?.[0] || lid;
  };
  // 虚拟点两侧的支线可能从高架分别下地或继续高架。用宿主实轨的端点高程和切线
  // 接合整个道岔，平滑过渡仅作用于连接端半段，另一端站台保持水平。
  function joinVirtualRails(C){
    for(const [sid,groups] of C.tiers.coGroups) {
      if (!C.net.stations[sid].v) continue;
      const near=M.segsAt(C.net,sid);
      for(const lines of groups){
        const owner=lines[0], angle=M.platformDir(C.net,sid,owner);
        const segments=near.map(s=>C.segs.get(s.id)).filter(cs=>cs && lines.includes(cs.seg.line));
        const source=segments.find(cs=>cs.seg.line===owner);
        if(!source)continue;
        const height=source.h[source.seg.a===sid ? 0 : source.h.length-1];
        for(const cs of segments){
          const a=cs.seg.a===sid, {h,g}=cs;
          if(a)cs.coAngleA=angle;else cs.coAngleB=angle;
          const diff=height-h[a?0:h.length-1];
          if(!diff)continue;
          const span=Math.max(1e-6,Math.min(g.lenC/2,2.4));
          for(let i=0;i<h.length;i++){
            const k=a?i:h.length-1-i,d=a?g.cum[k]:g.lenC-g.cum[k];
            if(d>=span)break;
            h[k]+=diff*U.smooth(1-d/span);
          }
        }
      }
    }
  }
  // 视图按区间宿主的弧长定位，交路原里程、停站时分和经济统计仍使用 cs.g。
  function bindRails(C, list) {
    const parts=new Map();
    for (const cs of list) {
      const s=cs.seg;
      cs.coA=C.tiers.coHosts.get(s.a)?.get(s.line);
      cs.coB=C.tiers.coHosts.get(s.b)?.get(s.line);
      if (!cs.coA && !cs.coB) continue;
      cs.coApproach=true;
      if (!cs.coA || !cs.coB)continue;
      const k=s.a===list[0].seg.a ? cs.coA+'|'+cs.coB : cs.coB+'|'+cs.coA;
      if (!parts.has(k))parts.set(k,[]);
      parts.get(k).push(cs);
    }
    for (const group of parts.values()) {
      if(group.length<2)continue;
      group.sort((a,b)=>M.idNum(a.seg.id)-M.idNum(b.seg.id));
      // 二维线路色带和运营统计也只合并同一组实体，不能混入手动分层的邻线。
      const lines=M.sortIds(group.map(cs=>cs.seg.line));
      const host=group[0],g=host.g;
      let back,backH;
      for(const cs of group) {
        cs.coHost=host.seg.id;
        cs.coLines=lines;
        cs.shift=(lines.indexOf(cs.seg.line)-(lines.length-1)/2)*(M.idNum(cs.seg.a)<=M.idNum(cs.seg.b)?1:-1);
        cs.coApproach=false;
        const reverse=cs.seg.a!==host.seg.a;
        if(reverse && !back) {
          const pts=g.pts.slice().reverse();
          back={pts,cum:U.cumLen(pts),lenC:g.lenC,lenM:g.lenM};
          backH=host.h.slice().reverse();
        }
        const rail=cs.railG=reverse?back:g, h=cs.railH=reverse?backH:host.h;
        if(cs===host)continue;
        // 不同线路的旧采样密度可能不同。按相对里程映射高程，不修改缓存几何。
        const cum=rail.cum, scale=rail.lenC/Math.max(1e-9,cs.g.lenC);
        let j=0;
        for(let i=0;i<cs.h.length;i++){
          const d=cs.g.cum[i]*scale;
          while(j+1<cum.length-1 && cum[j+1]<d)j++;
          cs.h[i]=j+1<cum.length ? U.lerp(h[j],h[j+1],U.clamp((d-cum[j])/Math.max(1e-9,cum[j+1]-cum[j]),0,1)) : h[j];
        }
        cs.h[cs.h.length-1]=h[h.length-1];
      }
    }
  }
  // 线形相同也可能是两组独立轨道。只有区间两端均为同一组站台，才同步施工和计费。
  function eachPhysicalTrack(net, byKey, visit) {
    const stations=new Map();
    function groupAt(sid,lid){
      let groups=stations.get(sid);
      if(!groups)stations.set(sid,groups=localGroups(net,sid));
      return groups.find(g=>g.includes(lid))?.[0] || lid;
    }
    for(const list of byKey.values()){
      if(list.length<2){visit(list);continue;}
      const a=list[0].a,b=list[0].b,parts=new Map();
      for(const s of list){
        const id=groupAt(a,s.line)+'|'+groupAt(b,s.line);
        if(!parts.has(id))parts.set(id,[]);
        parts.get(id).push(s);
      }
      for(const part of parts.values())visit(part);
    }
  }
  // 与 seg 共用轨道的其他线路区段；rev 表示其方向与 seg 相反。
  M.coTrackSegs = function (net, seg) {
    if (!seg) return [];
    const near=M.segsAt(net,seg.a)||net.segments, out=[];
    let key;
    for(const id in near){
      const o=near[id];
      if(o.line===seg.line||!((o.a===seg.a&&o.b===seg.b)||(o.a===seg.b&&o.b===seg.a)))continue;
      if(M.trackKey(o)===(key ||= M.trackKey(seg)))out.push({id:o.id,rev:o.a!==seg.a});
    }
    if(!out.length)return out;
    const a=localGroups(net,seg.a).find(g=>g.includes(seg.line)),b=localGroups(net,seg.b).find(g=>g.includes(seg.line));
    return a&&b?out.filter(c=>a.includes(net.segments[c.id].line)&&b.includes(net.segments[c.id].line)):[];
  };
  // 绘线连接两座车站时可沿用的既有轨道（其他线路在这两站之间的区段）
  M.coHost = function (net, a, b, lineId, candidate = net.lines[lineId]) {
    let best = null;
    for (const id in net.segments) { const o = net.segments[id]; if (o.line !== lineId && ((o.a === a && o.b === b) || (o.a === b && o.b === a)) && M.sysId(net.lines[o.line]) === M.sysId(candidate) && (!best || M.idNum(o.id) < M.idNum(best.id))) best = o; }
    return best;
  };
  // 并线运行（v2.3 玩家反馈）：线路 lid 从车站 from 起，沿线路 other 的既有轨道一直延伸到 to，逐段共用轨道（共线运营，免建设费）。
  // 沿途车站本线也停靠，路径须完全在 other 的轨道上。
  // 端点可能位于坡道上，首次并入时沿用该线站台层和偏移，不覆盖已建站台。
  M.joinPlatform=function(st,lid,other){
    if(!st||st.v)return;
    const type=M.platType(st,other), offset=st.po?.[other];
    if(type!==st.type)(st.lv ||= {})[lid]=type;
    if(offset)st.po[lid]=offset.slice();   // 沿用已落位坐标，刚好 10 m 的偏移经取整后不可再次吸附。
    if(st.pd?.[other]!=null)st.pd[lid]=st.pd[other];
  };
  M.runAlong = function (net, lid, from, other, to) {
    if (!net.lines[lid] || !net.lines[other] || lid === other) return { error: '线路不存在' };
    if (M.sysId(net.lines[lid]) !== M.sysId(net.lines[other])) return { error: '不同制式的线路不能贯通，可以在同一座车站换乘' };
    if (from === to) return { error: '起点与终点相同' };
    const adj = new Map();
    for (const s of M.lineSegs(net, other)) { (adj.get(s.a) || adj.set(s.a, []).get(s.a)).push(s); (adj.get(s.b) || adj.set(s.b, []).get(s.b)).push(s); }
    if (!adj.has(from) || !adj.has(to)) return { error: '两站都要在「' + net.lines[other].name + '」上' };
    const prev = new Map([[from, null]]), q = [from];
    while (q.length && !prev.has(to)) { const s = q.shift(); for (const sg of adj.get(s)) { const o = sg.a === s ? sg.b : sg.a; if (!prev.has(o)) { prev.set(o, { s: s, seg: sg }); q.push(o); } } }
    if (!prev.has(to)) return { error: '沿「' + net.lines[other].name + '」到不了这座车站' };
    const path = []; for (let c = to; prev.get(c); c = prev.get(c).s) path.unshift(prev.get(c));
    const served = new Set(M.lineTopo(net, lid).stations || []);
    let added = 0;
    for (const step of path) {
      const host = step.seg, a = step.s, b = host.a === a ? host.b : host.a;
      if (M.findSeg(net, lid, a, b)) continue;
      const hp = (host.pts || []).map(function (p) { return [p[0], p[1]]; });
      const r = M.addSegment(net, lid, a, b, host.a === a ? hp : hp.reverse(), host.type);
      if (r.error) return r;
      if (host.curve) net.segments[r.id].curve = host.curve;
      assignFloor(net.segments[r.id],M.segFloor(host));
      for (const sid of [a, b]) {
        if (!served.has(sid)) M.joinPlatform(net.stations[sid],lid,host.line);
        served.add(sid);
      }
      added++;
    }
    if (!added) return { error: '这一段已经是本线的轨道' };
    M.normalizeLevels(net);
    const tp = M.lineTopo(net, lid);
    if (tp.topo === 'invalid') return { error: tp.reason };
    return { added: added, stations: path.length + 1, topo: tp.topo };
  };
  // 把 seg 的线形与建设方式同步给共线区段（拖动转弯点、改建设方式后保持同一条轨道）
  M.syncCoTrack = function (net, seg, co) {
    for (const c of co) { const o = net.segments[c.id]; if (!o) continue; const pts = (seg.pts || []).map(function (p) { return [p[0], p[1]]; }); o.pts = c.rev ? pts.reverse() : pts; o.type = seg.type; assignFloor(o,M.segFloor(seg)); if (seg.curve) o.curve = seg.curve; else delete o.curve; }
  };

  // ---------------- 线路形态 ----------------
  M.lineSegs = function (net, lineId) {
    const ix = segIdx.get(net);
    if (ix) return ix.byLine.get(lineId) || NO_SEGS;
    const out = [];
    for (const id in net.segments) if (net.segments[id].line === lineId) out.push(net.segments[id]);
    return out;
  };
  M.lineTopo = function (net, lineId) {
    const ix = segIdx.get(net);
    if (!ix) return lineTopo(net, lineId);
    let t = ix.topo.get(lineId);
    if (!t) ix.topo.set(lineId, t = lineTopo(net, lineId));
    return t;
  };
  // 跨市线路（v3.2 双城）：线路在市界接口（带 xc 的虚拟节点）结束时，从最后一座车站到接口的末端轨道不开行列车——
  // 旧存档可能仍有未拼接的边界接轨点。运营拓扑略过这种断头虚拟区段，草案和历史仍保留原轨道。
  const xcPrune = function (net, segs) {
    if (!segs.some(function (sg) { const a = net.stations[sg.a], b = net.stations[sg.b]; return (a && a.xc) || (b && b.xc); })) return segs;
    let cur = segs.slice(), dangling = new Set();
    for (;;) {
      const deg = new Map(); for (const sg of cur) { deg.set(sg.a, (deg.get(sg.a) || 0) + 1); deg.set(sg.b, (deg.get(sg.b) || 0) + 1); }
      const end = function (id) { const s = net.stations[id]; return s && M.isVirt(s) && deg.get(id) === 1 && (s.xc || dangling.has(id)); };
      const next = cur.filter(function (sg) { if (end(sg.a)) { dangling.add(sg.b); return false; } if (end(sg.b)) { dangling.add(sg.a); return false; } return true; });
      if (next.length === cur.length) return cur;
      cur = next;
    }
  };
  function lineTopo(net, lineId) {
    const segs = xcPrune(net, M.lineSegs(net, lineId));
    if (!segs.length) return { topo: 'empty', routes: [], stations: [] };
    const adj = new Map();
    const addAdj = function (s, seg, o) { if (!adj.has(s)) adj.set(s, []); adj.get(s).push({ seg: seg, other: o }); };
    for (const sg of segs) { addAdj(sg.a, sg, sg.b); addAdj(sg.b, sg, sg.a); }
    const nodes = Array.from(adj.keys());
    const seen = new Set([nodes[0]]), q = [nodes[0]];
    while (q.length) { const s = q.pop(); for (const e of adj.get(s)) if (!seen.has(e.other)) { seen.add(e.other); q.push(e.other); } }
    if (seen.size < nodes.length) return { topo: 'invalid', reason: '线路不连通', routes: [], stations: realOf(net, nodes), nodes: nodes, adj: adj };
    const out = lineTopoRaw(net, lineId, segs, adj, nodes);
    return virtualize(net, out);
  }
  const realOf = function (net, ids) { return ids.filter(function (s) { return !M.isVirt(net.stations[s]); }); };
  // 虚拟节点收缩（v3.0）：路线的站序 st 只保留真实车站，nodes 为含虚拟节点的完整节点序列（与 segs 一一对应）；
  // 线路端点不能是虚拟节点（列车要在车站折返）
  function virtualize(net, tp) {
    if (!tp.routes || !tp.routes.length) { if (tp.stations) { tp.nodes = tp.stations; tp.stations = realOf(net, tp.stations); } return tp; }
    tp.nodes = tp.stations; tp.stations = realOf(net, tp.stations);
    if (tp.nodes.length === tp.stations.length) { for (const rt of tp.routes) rt.nodes = rt.st; return tp; }
    for (const rt of tp.routes) {
      rt.nodes = rt.st;
      if (!rt.loop && (M.isVirt(net.stations[rt.st[0]]) || M.isVirt(net.stations[rt.st[rt.st.length - 1]]))) return { topo: 'invalid', reason: '线路不能在虚拟节点结束（端点要放在车站上）', virtualEnd: true, routes: [], stations: tp.stations, nodes: tp.nodes, adj: tp.adj };
      rt.st = realOf(net, rt.st);
      if (rt.st.length < 2) return { topo: 'invalid', reason: '线路上至少要有两座车站', routes: [], stations: tp.stations, nodes: tp.nodes, adj: tp.adj };
    }
    if (tp.leaves) tp.leaves = realOf(net, tp.leaves);
    return tp;
  }
  // 只识别一处分岔和汇合。两端先沿共用段走到岔口，再各走一次岔口之间的轨道。
  // 两个端点都在闭环上时，只有玩家明确选了折返站才展开为两条往返交路。
  function rejoining(net, line, adj, nodes, leaves) {
    const manual = !leaves.length;
    let root = leaves.includes(line.root) ? line.root : leaves[0];
    let end = leaves.find(s => s !== root);
    if (manual) {
      root = line.shuttleFrom; end = line.shuttleTo;
      if (!adj.has(root) || !adj.has(end) || root === end ||
          M.isVirt(net.stations[root]) || M.isVirt(net.stations[end])) return null;
    } else if (leaves.length !== 2) return null;

    const trace = (start, edge, stop) => {
      const st = [start], segs = [];
      let at = start;
      while (edge) {
        const seg = edge.seg;
        segs.push({ id: seg.id, rev: seg.a !== at });
        st.push(at = edge.other);
        if (at === stop || adj.get(at).length !== 2) break;
        if (segs.length >= nodes.length) return null;
        edge = adj.get(at).find(e => e.seg !== seg);
      }
      return { st, segs, at };
    };
    const head = trace(root, manual ? null : adj.get(root)[0]);
    const tail = trace(end, manual ? null : adj.get(end)[0]);
    if (!head || !tail || head.at === tail.at) return null;
    const approach = head.segs[head.segs.length-1]?.id;
    const exits = adj.get(head.at).filter(e => e.seg.id !== approach);
    if (exits.length !== 2) return null;
    const arms = exits.map(edge => trace(head.at, edge, tail.at));
    if (arms.some(a => !a || a.at !== tail.at) ||
        head.segs.length + tail.segs.length + arms[0].segs.length + arms[1].segs.length !== nodes.length) return null;

    // 按岔段最早铺设的轨道排序。插站、反向绘制以及对象枚举次序不改变配车编号。
    const rank = a => a.segs.reduce((n,ref) => Math.min(n,trackOrder(net.segments[ref.id])),Infinity);
    const first = a => a.segs.reduce((n,ref) => Math.min(n,M.idNum(ref.id)),Infinity);
    if ((rank(arms[0]) - rank(arms[1]) || first(arms[0]) - first(arms[1])) > 0) arms.reverse();
    const last = tail.st.slice(0,-1).reverse();
    const back = tail.segs.reverse().map(ref => ({ id:ref.id, rev:!ref.rev }));
    const routes = arms.map((a, i) => ({
      st:head.st.concat(a.st.slice(1),last), segs:head.segs.concat(a.segs,back),
      loop:false, arm:i+1, viaStation:realOf(net,a.st.slice(1,-1))[0] || null
    }));
    return { topo:'branch', joined:true, manual, routes, stations:nodes, adj, root, leaves:[root,end] };
  }
  function trackOrder(seg) { return Number.isFinite(seg.trackOrder) ? seg.trackOrder : M.idNum(seg.id); }

  M.armLabel = function (net, rt) {
    const via = net.stations[rt.viaStation], english = CM.I18n?.get?.() === 'en';
    const name = english ? 'Route ' + rt.arm : '交路 ' + rt.arm;
    return via ? name + (english ? ' via ' : ' 经 ') + via.name : name;
  };
  M.setShuttle = function (net, lid, from, to) {
    const line = net.lines[lid], tp = M.lineTopo(net,lid);
    if (!line || !(tp.topo === 'loop' || tp.manual)) return { error:'请选择一条完整的环线' };
    if (from == null && to == null) {
      if (line.svcs?.some(sv => sv.from || sv.to)) return { error:'请先取消区间车，再恢复环线' };
      delete line.shuttleFrom; delete line.shuttleTo;
    } else {
      if (from === to || !tp.stations.includes(from) || !tp.stations.includes(to))
        return { error:'请选择两座不同的折返站' };
      // 换折返站可能把原有区间车的起终点隔到两条路上，不能在确认时悄悄删车。
      if (line.svcs?.length) {
        const test = {...net,lines:{...net.lines,[lid]:{...line,shuttleFrom:from,shuttleTo:to}}};
        const next = M.lineTopo(test,lid);
        if (line.svcs.some(sv=>M.svcStops(tp,sv) && !M.svcStops(next,sv)))
          return { error:'请先调整区间车的起终点，使它们在同一条交路上' };
      }
      line.shuttleFrom = from; line.shuttleTo = to;
    }
    return { ok:true };
  };
  function lineTopoRaw(net, lineId, segs, adj, nodes) {
    const E = segs.length, Vn = nodes.length;
    let maxDeg = 0; const leaves = [];
    for (const s of nodes) { const d = adj.get(s).length; if (d > maxDeg) maxDeg = d; if (d === 1) leaves.push(s); }
    M.sortIds(leaves);
    const line = net.lines[lineId];
    const orient = function (seg, from) { return { id: seg.id, rev: seg.a !== from }; };
    if (E === Vn - 1) {
      // 树：普通线路或支线。起点端（各方向共用的主干一端）：
      // 带支线时只采用玩家明确指定的（rootSet）；否则取离最近分岔站最远的端点，即主干那头（v2.5 玩家反馈：
      // 以前沿用画第一段时的起点站，从支线末端画起的线路会生成「支线末端 ↔ 另一支线末端」的路线，列车到了一支线末端就折返去另一支线）
      const fork = maxDeg > 2;
      let root = (line && line.root && leaves.indexOf(line.root) >= 0 && (!fork || line.rootSet)) ? line.root : null;
      if (!root && fork) {
        const arm = function (lf) {   // 端点到最近分岔站的直线距离之和（格）
          let len = 0, prev = null, cur = lf;
          for (;;) {
            const nx = adj.get(cur).find(function (e) { return e.other !== prev; }); if (!nx) break;
            const A = net.stations[cur], B = net.stations[nx.other]; len += A && B ? Math.hypot(A.x - B.x, A.y - B.y) : 1;
            prev = cur; cur = nx.other; if (adj.get(cur).length > 2) break;
          }
          return len;
        };
        let best = -1;
        for (const lf of leaves) { const a = arm(lf) + (line && lf === line.root ? 1e-6 : 0); if (a > best + 1e-9) { best = a; root = lf; } }
      }
      const bfs = function (src) {
        const par = new Map([[src, null]]), dist = new Map([[src, 0]]), qq = [src];
        let far = src;
        while (qq.length) {
          const s = qq.shift();
          for (const e of adj.get(s)) if (!par.has(e.other)) { par.set(e.other, { s: s, seg: e.seg }); dist.set(e.other, dist.get(s) + 1); qq.push(e.other); if (dist.get(e.other) > dist.get(far)) far = e.other; }
        }
        return { par: par, far: far };
      };
      if (!root) root = maxDeg <= 2 ? leaves[0] : bfs(leaves[0]).far;
      const tr = bfs(root);
      const routes = [];
      for (const lf of leaves) {
        if (lf === root) continue;
        const st = [], sg = [];
        let cur = lf;
        while (cur !== root) { const p = tr.par.get(cur); st.push(cur); sg.push(orient(p.seg, p.s)); cur = p.s; }
        st.push(root);
        st.reverse(); sg.reverse();
        routes.push({ st: st, segs: sg, loop: false });
      }
      // 主线方向（v2.3，支线）：玩家指定的端点站对应的路线排在最前，显示为线路本名；未指定时保持原有顺序与命名
      let main = null;
      if (maxDeg > 2 && line && line.main && line.main !== root && leaves.indexOf(line.main) >= 0) {
        main = line.main;
        const k = routes.findIndex(function (r) { return r.st[r.st.length - 1] === main; });
        if (k > 0) routes.unshift(routes.splice(k, 1)[0]);
      }
      return { topo: maxDeg <= 2 ? 'path' : 'branch', routes: routes, stations: nodes, adj: adj, root: root, leaves: leaves, main: main };
    }
    if (E === Vn && line && ((leaves.length === 2 && maxDeg === 3) ||
        (maxDeg === 2 && line.shuttleFrom && line.shuttleTo))) {
      const tp = rejoining(net,line,adj,nodes,leaves);
      if (tp) return tp;
    }
    if (E === Vn && maxDeg === 2) {
      const realN = realOf(net, M.sortIds(nodes.slice()));   // 环线的起点站不能是虚拟节点
      let start = (line && line.root && adj.has(line.root) && !M.isVirt(net.stations[line.root])) ? line.root : (realN[0] || M.sortIds(nodes.slice())[0]);
      const st = [start], sg = [];
      let cur = start, prevSeg = null;
      for (let k = 0; k < E; k++) {
        const opts = adj.get(cur);
        let e = opts[0];
        if (prevSeg && e.seg === prevSeg) e = opts[1];
        else if (!prevSeg && opts.length > 1 && M.idNum(opts[1].other) < M.idNum(opts[0].other)) e = opts[1];
        sg.push(orient(e.seg, cur));
        cur = e.other; prevSeg = e.seg;
        if (cur !== start) st.push(cur);
      }
      return { topo: 'loop', routes: [{ st: st, segs: sg, loop: true }], stations: nodes, adj: adj, root: start };
    }
    return { topo: 'invalid', reason: E === Vn ? '环线上不能再接支线（可另建新线路）' : '线路含多个闭环', routes: [], stations: nodes, adj: adj };
  };
  M.TOPO_NAME = { path: '普通线路', loop: '环线', branch: '支线', empty: '无轨道', invalid: '形态无效' };

  // 拆除后线路不连通时自动拆分
  M.normalizeLines = function (net) {
    const notes = [];
    for (const lid of Object.keys(net.lines)) {
      const segs = M.lineSegs(net, lid);
      if (!segs.length) { if (!net.lines[lid].keep) delete net.lines[lid]; continue; }
      const adj = new Map();
      for (const s of segs) { (adj.get(s.a) || adj.set(s.a, []).get(s.a)).push(s); (adj.get(s.b) || adj.set(s.b, []).get(s.b)).push(s); }
      const comp = new Map(); let nc = 0;
      for (const st of adj.keys()) {
        if (comp.has(st)) continue;
        const q = [st]; comp.set(st, nc);
        while (q.length) { const s = q.pop(); for (const sg of adj.get(s)) { const o = sg.a === s ? sg.b : sg.a; if (!comp.has(o)) { comp.set(o, nc); q.push(o); } } }
        nc++;
      }
      if (nc <= 1) continue;
      const sizes = new Array(nc).fill(0);
      for (const s of segs) sizes[comp.get(s.a)]++;
      let keep = 0; for (let k = 1; k < nc; k++) if (sizes[k] > sizes[keep]) keep = k;
      for (let k = 0; k < nc; k++) {
        if (k === keep) continue;
        const nl = M.newLine(net, net.lines[lid].name + '（拆分）');
        keepSpeed(net, lid, nl);
        const moved = segs.filter(function (s) { return comp.get(s.a) === k; });
        for (const s of moved) s.line = nl;
        M.moveLevels(net, lid, nl, moved);
        notes.push(net.lines[lid].name + ' 被拆分，部分区段成为 ' + net.lines[nl].name);
      }
    }
    M.normalizeLevels(net);
    M.pruneServices(net);
    M.pruneLinks(net);
    return notes;
  };
  // ---------------- 换乘通道（v3.7） ----------------
  // net.links[id] = { id, a, b, w: 'std' | 'wide', built, pay }：两座真实车站之间付费区内的步行通道，玩家自建；两端车站拆除时一并拆除
  M.links = function (net) { return net.links || {}; };
  M.linkBetween = function (net, a, b) { const Ls = net.links || {}; for (const id in Ls) { const L = Ls[id]; if ((L.a === a && L.b === b) || (L.a === b && L.b === a)) return L; } return null; };
  M.linksAt = function (net, sid) { const out = [], Ls = net.links || {}; for (const id in Ls) { const L = Ls[id]; if (L.a === sid || L.b === sid) out.push(L); } return out; };
  M.canLink = function (net, a, b) {
    const A = net.stations[a], B = net.stations[b];
    if (!A || !B || a === b) return { ok: false, msg: '请选两座不同的车站' };
    if (M.isVirt(A) || M.isVirt(B)) return { ok: false, msg: '虚拟节点不能修换乘通道' };
    if (M.linkBetween(net, a, b)) return { ok: false, msg: '这两座车站之间已有换乘通道' };
    const lenM = M.linkLenM(net, { a, b });
    if (lenM > CFG.link.maxM + 0.5) return { ok: false, msg: '两站相距约 ' + Math.round(lenM) + ' m，换乘通道最长 ' + CFG.link.maxM + ' m' };
    return { ok: true, lenM };
  };
  M.addLink = function (net, a, b, w) {
    const chk = M.canLink(net, a, b); if (!chk.ok) return { error: chk.msg };
    if (!net.links) net.links = {};
    const id = M.newId(net, 'k');
    net.links[id] = { id: id, a: a, b: b, w: w === 'wide' ? 'wide' : 'std' };
    return { ok: true, id: id };
  };
  M.removeLink = function (net, id) { if (net.links) { delete net.links[id]; if (!Object.keys(net.links).length) delete net.links; } };
  M.pruneLinks = function (net) {
    if (!net.links) return;
    const seen = new Set();
    for (const id of Object.keys(net.links)) {
      const L = net.links[id];
      if (!L || typeof L !== 'object') { delete net.links[id]; continue; }
      const A = net.stations[L.a], B = net.stations[L.b], k = L.a < L.b ? L.a + '|' + L.b : L.b + '|' + L.a;
      if (!A || !B || L.a === L.b || M.isVirt(A) || M.isVirt(B) || seen.has(k)) { delete net.links[id]; continue; }
      seen.add(k);
    }
    if (!Object.keys(net.links).length) delete net.links;
  };

  // ---------------- 编辑操作 ----------------
  // 站台半长（格）：按本线可停的节数，每节约 20 m（拖动建站与站台长度手柄用，v3.9）
  M.carLength = line => M.sysOf(line)?.carLength || 20;
  M.platHalf = function (net, sid, lid) { return M.platCars(net, sid, lid) * M.carLength(net.lines[lid]) / (2 * CFG.CELL_M); };
  M.platformLength = function (cars, want) {
    if (cars.S === cars.L) return 'S';
    if (cars.S === cars.M) return want < (cars.S + cars.L) / 2 ? 'S' : 'L';
    if (want < (cars.S + cars.M) / 2) return 'S';
    return cars.M === cars.L || want < (cars.M + cars.L) / 2 ? 'M' : 'L';
  };

  M.newLine = function (net, name) {
    const used = new Set(Object.values(net.lines).map(function (l) { return l.num; }));
    let num = 1; while (used.has(num)) num++;
    const id = M.newId(net, 'l');
    const cols = D.lineColorsNice;
    net.lines[id] = { id: id, num: num, name: name || (num + ' 号线'), color: cols[(num - 1) % cols.length], root: null };
    return id;
  };
  // 线路徽标（线路图端点、图例、跟随卡）：取当前名称，改名后随之变化（玩家反馈：以前一直显示开局时的编号）
  // 「3 号线」→ 3，「S1 线」→ S1，「机场 2 号线」→ 机场2，「机场快线」→ 机场，「Airport Express」→ AE
  M.lineBadge = function (L) {
    const raw = String((L && L.name) || '').trim();
    const core = raw.replace(/\s+/g, ' ').replace(/号线?|线路?/g, '').trim() || raw, tight = core.replace(/\s+/g, '');
    if (!tight) return String((L && L.num) || '•');
    if (/^[\x00-\x7f]+$/.test(core)) {
      const num = /\d+[A-Za-z]?/.exec(core);
      if (num) return (/^[A-Za-z]\d/.test(tight) ? tight.slice(0, 3) : num[0]);
      return core.indexOf(' ') > 0 ? core.split(' ').map(function (w) { return w.charAt(0).toUpperCase(); }).join('').slice(0, 3) : tight.slice(0, 3);
    }
    return Array.from(tight).slice(0, /\d/.test(tight) ? 3 : 2).join('');
  };
  // ---------------- 线路运行速度（v2.5 玩家反馈） ----------------
  M.lineKmh = function (L) { const SY = M.sysOf(L), v = L?.speed || SY?.defaultKmh || 80; if (SY?.speedGrades && v !== SY.defaultKmh && !SY.speedGrades.some(x => x.kmh === v)) return SY.defaultKmh; return SY && SY.maxKmh && v > SY.maxKmh ? SY.maxKmh : v; };
  // ---------------- 双制式（v3.6，地图配置 CFG.systems，如轻轨与重型地铁） ----------------
  // 每条线路选一种制式（line.sys，没写为 def）。制式改变编组上限 carsBySize、每节定员 carCap、行车速度 vmaxK、停站秒数 dwell、
  // 最高运行速度 maxKmh、轨道造价倍数 track[建设方式]、车站造价倍数 station、车站运营费倍数 stationOps；车队按车型的 sys 选车。
  // 两种制式的线路可以在同一座车站换乘，但不能共用同一条轨道。没有配置的地图只有一种制式，一切照旧
  M.sysId = function (L) { const S = CFG.systems; return S ? (L && S.list.includes(L.sys) ? L.sys : S.def) : null; };
  // 制式数据只读。按配置对象复用描述，切换地图时旧表可随配置回收。
  const sysCache = new WeakMap();
  M.sysOf = function (L) {
    const id = M.sysId(L); if (!id) return null;
    const spec = CFG.systems[id];
    let cached = sysCache.get(spec);
    if (!cached || cached.id !== id) { cached = Object.assign({ id }, spec); sysCache.set(spec, cached); }
    return cached;
  };
  M.sysList = function () { const S = CFG.systems; return S ? S.list.map(function (id) { return Object.assign({ id: id }, S[id]); }) : []; };
  // 线路图上的制式线型（v3.9）：默认制式（地铁）为标准实线；轻轨较细（thin）、有轨电车更细（thin）、跨座式单轨为空心双线（hollow）、
  // 市域快轨加粗并带深色边（edge）。k 为线宽倍数；没有制式配置的地图、默认制式的线路返回 null（照旧）
  const SYS_LOOK = { brt: { k: 0.56, kind: 'thin' }, maglev: { k: 1.16, kind: 'edge' }, lrt: { k: 0.62, kind: 'thin' }, tram: { k: 0.46, kind: 'thin' }, mono: { k: 0.92, kind: 'hollow' }, rapid: { k: 1.22, kind: 'edge' } };
  M.sysLook = function (L) {
    const S = CFG.systems, id = M.sysId(L); if (!id || id === S.def) return null;
    return Object.assign({ id: id, name: (S[id] && (S[id].short || S[id].name)) || id }, SYS_LOOK[id] || SYS_LOOK.lrt);
  };
  M.sysLookOf = function (id) { const S = CFG.systems; return S && S[id] && id !== S.def ? M.sysLook({ sys: id }) : null; };
  // 线型配色：快轨的深色边（线路色压暗）、单轨空心双线的内芯（线路色调淡）。c 可为 #hex、rgb() 字符串或 [r, g, b]
  const colArr = function (c) { if (Array.isArray(c)) return c; if (typeof c === 'string' && c.charAt(0) === '#') return U.hex2rgb(c); const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(String(c)); return m ? [+m[1], +m[2], +m[3]] : [128, 128, 128]; };
  const colMix = function (c, to, t) { const a = colArr(c); return 'rgb(' + a.map(function (v, k) { return Math.round(v + (to[k] - v) * t); }).join(',') + ')'; };
  M.sysEdgeCol = function (c) { return colMix(c, [20, 24, 32], 0.45); };
  M.sysCoreCol = function (c) { return colMix(c, [255, 255, 255], 0.72); };
  M.sysTrackK = function (L, type) { const SY = M.sysOf(L); return SY && SY.track && SY.track[type] != null ? SY.track[type] : 1; };
  // 车站的造价倍数：停靠的线路里有一条按原价（地铁），整座车站就按原价；只停轻轨的车站按轻轨的倍数；还没有线路的按默认制式
  // 车站运营费倍数（stationOps）：同样按停靠线路里最高的一种计
  M.sysStationOpsK = function (net, sid) {
    const S = CFG.systems; if (!S || !net) return 1;
    let k = 0; for (const lid of M.stationLines(net, sid)) { const SY = M.sysOf(net.lines[lid]); k = Math.max(k, SY && SY.stationOps != null ? SY.stationOps : 1); }
    return k || 1;
  };
  // station 可以按建设方式分别写（v3.6：{ surface, elevated, underground }，没写的方式按原价）；换乘站各线按本线的站台层
  const stK = M.sysStationTypeK = function (SY, type) { const v = SY && SY.station; if (v == null) return 1; return typeof v === 'object' ? (v[type] != null ? v[type] : 1) : v; };
  M.sysStationK = function (net, sid) {
    const S = CFG.systems; if (!S) return 1;
    const st = net && net.stations[sid], t0 = st ? st.type : 'underground';
    const ls = M.stationLines(net, sid); if (!ls.length) return stK(M.sysOf(null), t0) || 1;
    let k = 0; for (const lid of ls) k = Math.max(k, stK(M.sysOf(net.lines[lid]), st && st.lv && st.lv[lid] || t0));
    return k || 1;
  };
  // 有轨电车类制式（v3.6）：types 限定建设方式（如新加坡的胶轮轻轨只能高架；有轨电车不再限定）；street 为沿街铺设——地面轨道在既有道路上的部分拆迁费按 street 倍数计、
  // 可以从历史城区与古建保护范围的地面穿过、车站占地按 stopFoot 倍数计；level 为同制式的地面轨道可以平面交叉（道岔与路口）；
  // minRK 为最小转弯半径倍数；from 为开放年份（工具栏到年份才出现）
  M.streetOn = function () { const S = CFG.systems; return !!(S && S.list.some(function (id) { return S[id] && S[id].street; })); };
  M.sysTypes = function (L) { const SY = M.sysOf(L); return SY && SY.types ? SY.types : null; };
  M.sysStreet = function (L) { const SY = M.sysOf(L); return SY && SY.street != null ? SY.street : null; };
  M.sysOpen = function (id, y) { const S = CFG.systems, SY = S && S.list.includes(id) && S[id]; return !!SY && !(SY.from && y < SY.from); };
  // 车站只停沿街铺设的制式（有轨电车站）：返回该制式（取第一条线），否则 null
  M.stStreetSys = function (net, sid) {
    if (!CFG.systems) return null;
    const ls = M.stationLines(net, sid); if (!ls.length) return null;
    let SY = null; for (const lid of ls) { const s1 = M.sysOf(net.lines[lid]); if (!s1 || s1.street == null) return null; SY = SY || s1; }
    return SY;
  };
  M.speedGrades = L => M.sysOf(L)?.speedGrades || CFG.metro.speedGrades;
  M.speedGrade = function (L) { const v = M.lineKmh(L), G = M.speedGrades(L); for (const x of G) if (x.kmh === v) return x; return G[2] || G[0]; };
  // 最大坡度（v3.8）：制式写了 maxGrade 就按它（如胶轮跨座式单轨可爬 6% 的坡），否则按 CFG.metro.maxGrade；地下、地面、高架之间的转换坡道随之变短
  M.sysGrade = function (L) { const SY = M.sysOf(L); return SY && SY.maxGrade ? SY.maxGrade : CFG.metro.maxGrade; };
  // 区间限速（v4.1 玩家建议）：最小转弯半径只按物理下限（各速度档里最小的一档，地铁 100 m，乘制式系数），不再按线路速度档；
  // 比「不限速半径」急的弯道只在弯道处限速通过（legProfile）。不限速半径 = 线路最高速度² ÷ 侧向加速度
  M.minRadius = function (L) { const SY = M.sysOf(L); return Math.round(CFG.metro.speedGrades[0].minR * (SY && SY.minRK ? SY.minRK : 1)); };
  M.fullSpeedRadius = function (L) { const SY = M.sysOf(L), v = M.lineKmh(L) / 3.6 * (SY && SY.vmaxK || 1); return Math.round(v * v / CFG.metro.latAccel); };
  M.warnRadius = M.fullSpeedRadius;
  M.curveKmh = function (Rm) { return Math.round(Math.max(8, Math.sqrt(CFG.metro.latAccel * Rm)) * 3.6); };
  // 拆开线路时新线路沿用原线路的运行速度
  const keepSpeed = function (net, from, to) { const A = net.lines[from], B = net.lines[to]; if (A && B && A.speed) B.speed = A.speed; if (A && B && A.sys) B.sys = A.sys; };   // 制式（v3.6）同样沿用
  // ---------------- 运行交路（v2.5 玩家反馈：快慢车、区间车） ----------------
  // 每条线路默认有按顺序停靠所有站的全程交路（不存入 svcs，也不能删除）；line.svcs 记录玩家加开的交路：
  // { id, name, from, to, via, skip }：from / to 为区间端点（缺省为线路端点），via 为支线方向上的一站，skip 为不停靠的车站。
  // 环线的交路只能跳站（首站固定停靠），不能折返。返回所在路线序号与停靠站在路线上的序号；车站已不在线路上时返回 null
  M.svcStops = function (tp, sv) {
    const skip = new Set(sv.skip || []);
    for (let ri = 0; ri < tp.routes.length; ri++) {
      const rt = tp.routes[ri], st = rt.st;
      if (tp.joined && sv.arm && sv.arm !== rt.arm) continue;
      // 既有快车在支路专属站跳停时，沿用原走向。
      if (tp.joined && !sv.arm && !ri && !sv.from && !sv.to && !sv.via && skip.size) {
        const other = tp.routes[1].st;
        const unique = (a,b) => a.some(s => skip.has(s) && !b.includes(s));
        if (unique(other,st) && !unique(st,other)) continue;
      }
      if (sv.via && st.indexOf(sv.via) < 0) continue;
      if (rt.loop) {
        if (sv.from || sv.to) continue;
        const stops = []; st.forEach(function (s, i) { if (i === 0 || !skip.has(s)) stops.push(i); });
        return stops.length >= 2 ? { ri: ri, stops: stops, loop: true } : null;
      }
      let ia = sv.from ? st.indexOf(sv.from) : 0, ib = sv.to ? st.indexOf(sv.to) : st.length - 1;
      if (ia < 0 || ib < 0 || ia === ib) continue;
      if (ia > ib) { const t = ia; ia = ib; ib = t; }
      const stops = []; for (let i = ia; i <= ib; i++) if (i === ia || i === ib || !skip.has(st[i])) stops.push(i);
      return { ri: ri, stops: stops, ia: ia, ib: ib, loop: false };
    }
    return null;
  };
  M.svcLabel = function (line, sv) { return line.name + ' · ' + sv.name; };
  // 线路调整后清理已失效的交路（区间端点或方向站不再在本线上）；线路形态暂时无效时不动，等草案改好
  M.pruneServices = function (net) {
    for (const lid in net.lines) {
      const L = net.lines[lid];
      if (!L.shuttleFrom && !L.shuttleTo && !L.svcs?.length) continue;
      const tp = M.lineTopo(net, lid);
      if (tp.topo === 'invalid') continue;
      if (!tp.manual) { delete L.shuttleFrom; delete L.shuttleTo; }
      if (!L.svcs?.length || tp.topo === 'empty') continue;
      L.svcs = L.svcs.filter(function (sv) { return !!M.svcStops(tp, sv); });
      if (!L.svcs.length) delete L.svcs;
      else if (!tp.joined) for (const sv of L.svcs) delete sv.arm;
    }
  };
  M.addStation = function (net, x, y, opts, city) {
    const id = M.newId(net, 's');
    if (opts && opts.virtual) { net.stations[id] = { id: id, name: '虚拟节点', x: x, y: y, size: 'S', type: opts.type || 'underground', v: 1 }; return id; }   // 虚拟节点（v3.0）
    net.stations[id] = { id: id, name: M.suggestName(net, x, y, city), x: x, y: y, size: opts.size || 'M', type: opts.type || 'underground' };
    if (opts.intercity) net.stations[id].intercity = opts.intercity.slice();
    if (opts.pl && opts.pl !== M.defPl(net.stations[id].size) && M.PL_LIST.indexOf(opts.pl) >= 0) net.stations[id].pl = opts.pl;   // 站台长度（v3.7）：与站厅规模的默认长度相同时不记
    if (opts.pf && CFG.metro.platForm[opts.pf] && opts.pf !== M.defPf(net.stations[id].type)) net.stations[id].pf = opts.pf;
    // 站台走向（v3.9）：拖动建站定下的（第一条线接入时成为本线的站台方向），或点击建站时沿最近道路的默认走向（axAuto，只用于接线前画出站台，接线后由线路决定）
    if (opts.ax != null && isFinite(opts.ax)) { let a = opts.ax % Math.PI; if (a < 0) a += Math.PI; a = Math.round(a * 1e4) / 1e4; net.stations[id].ax = a >= 3.1415 ? 0 : a; if (opts.axAuto) net.stations[id].axAuto = 1; }
    // 地图外设施的接驳口车站（v2.1）：记下所接通的设施，站名取设施名
    if (opts.portal && CM.Fac) {
      const f = CM.Fac.byId(opts.portal);
      if (f) {
        net.stations[id].portal = f.id;
        const used = new Set(Object.values(net.stations).map(function (s) { return s.name; }));
        let nm = CM.Fac.shortName(f); if (used.has(nm)) nm += '接驳';
        net.stations[id].name = nm;
      }
    }
    return id;
  };
  M.findSeg = function (net, lineId, a, b) {
    for (const id in net.segments) {
      const s = net.segments[id];
      if (s.line === lineId && ((s.a === a && s.b === b) || (s.a === b && s.b === a))) return s;
    }
    return null;
  };
  M.addSegment = function (net, lineId, a, b, bends, type, floor) {
    if (!net.stations[a] || !net.stations[b]) return { error: '绘线起点或终点车站已不存在，请重新选择起点' };
    if (a === b) return { error: '起点与终点为同一车站' };
    let parallel=false;
    for(const id in net.segments){
      const other=net.segments[id];
      if((other.a===a&&other.b===b)||(other.a===b&&other.b===a)){
        if(other.line===lineId)return { error: '该线路已连接这两座车站' };
        parallel=true;
      }
    }
    const id = M.newId(net, 'g');
    net.segments[id] = { id: id, line: lineId, a: a, b: b, pts: (bends || []).map(function (p) { return [p[0], p[1]]; }), type: type || 'underground', base: null };
    const line = net.lines[lineId];
    const added=net.segments[id];
    if(floor)assignFloor(added,floor);
    // 接入已有实体轨道时，沿用早先的轨道设置，不用当前绘线偏好改动原线路。
    if(parallel){
      const shared=M.coTrackSegs(net,added);
      if(shared.length)assignFloor(added,M.segFloor(net.segments[shared[0].id]));
    }
    if (line && !line.root) line.root = a;
    return { id: id };
  };
  // 对比接管线位时记录端点位置、转弯点与手动站台方向。
  const railAlignment = function (net, s) {
    const a = net.stations[s.a], b = net.stations[s.b];
    if (!a || !b) return null;
    const pa = M.platPt(a, s.line), pb = M.platPt(b, s.line);
    return JSON.stringify([s.a, s.b, pa[0], pa[1], pb[0], pb[1], s.pts || [], s.curve || '', a.pd?.[s.line] ?? null, b.pd?.[s.line] ?? null]);
  };
  // 在既有轨道上插入车站（拆分段落）
  M.splitSegment = function (net, segId, x, y, opts, city) {
    // 点击共线中任一线色都投影到相同的实体弧线。方向相反的线路随后按既有逻辑分段。
    const selected=net.segments[segId];
    const same=M.coTrackSegs(net,selected);
    for(const {id} of same)if(M.idNum(id)<M.idNum(segId))segId=id;
    const seg = net.segments[segId];
    const ctrl = M.segControl(net, seg);
    const g = M.geomFromControl(ctrl, seg.type, city);
    const d = U.distToPoly(x, y, g.pts);
    const si = U._i, st = U._t;
    const px = g.pts[si][0] + (g.pts[si + 1][0] - g.pts[si][0]) * st, py = g.pts[si][1] + (g.pts[si + 1][1] - g.pts[si][1]) * st;
    let span = 0;
    for (let k = 0; k + 1 < g.spanStart.length; k++) if (si >= g.spanStart[k]) span = k;
    const bends = seg.pts || [];
    // 几何控制点含两端站台点时，跨度编号需减去起点站台段
    const offset = ctrl.length === bends.length + 4 ? 1 : 0;
    const nb = U.clamp(span - offset, 0, bends.length);
    let before = bends.slice(0, nb), after = bends.slice(nb), curve = seg.curve;
    if (seg.curve === 'smooth') {
      // 平滑曲线上插站：转弯点是控制柄，直接分给两段会改变线形。改为沿原曲线约每 400 m 取一个经过点（离车站至少 200 m），
      // 两段按「穿过转弯点」重建，保持原来的走向
      const cum = g.cum, pts = g.pts;
      const pick = function (i0, i1) { const out = []; let last = cum[i0]; for (let i = i0 + 1; i < i1; i++) { if (cum[i] - cum[i0] < 0.8 || cum[i1] - cum[i] < 0.8) continue; if (cum[i] - last >= 1.6) { out.push([pts[i][0], pts[i][1]]); last = cum[i]; } } return out; };
      before = pick(0, si); after = pick(si + 1, pts.length - 1); curve = undefined;
    }
    const co = seg===selected ? same : M.coTrackSegs(net, seg);   // 共线轨道上插站：共用这段轨道的线路一起停靠新站
    const railSource = function (s) {
      if (!s.tk) return null;
      const alignment = railAlignment(net, s);
      return s.tkSplit ? (s.tkSplit.alignment === alignment ? s.tkSplit.source : null) : alignment;
    };
    const origin = railSource(seg);
    const preserveRail = function (from, source, ids) {
      if (!from.tk) return;
      for (const id of ids) {
        const child = net.segments[id];
        child.tk = from.tk; child.tkE = (from.tkE || []).slice();
        if (from.built) child.built = from.built.slice();
        child.tkSplit = { source: source, alignment: railAlignment(net, child), type: child.type };
      }
    };
    let insertionLevel=M.segFloor(seg);
    if (!insertionLevel && !opts?.virtual && seg.type !== 'surface') {
      // 两侧的虚拟点可能只是同一层区间上的转弯点。沿本线追到实体站或手动层，分岔处停止。
      const A = net.stations[seg.a], B = net.stations[seg.b];
      if (A.v || B.v) {
        insertionLevel = M.withSegIndex([net], () => {
          const a = branchFloor(net, seg, seg.b, null), b = branchFloor(net, seg, seg.a, null);
          return a === b ? a : null;
        });
      } else if (A.design || B.design) {
        const a = M.platformFloor(null, A, seg.line), b = M.platformFloor(null, B, seg.line);
        if (a === b && validFloor(a, seg.type)) insertionLevel = a;
      }
    }
    const sid = M.addStation(net, px, py, opts && opts.virtual ? Object.assign({}, opts, { type: seg.type }) : opts, city);   // 在轨道上插入的虚拟节点沿用这段轨道的建设方式
    const base = seg.base ? seg.base.slice() : [seg.id];
    delete net.segments[segId];
    const g1 = M.newId(net, 'g'), g2 = M.newId(net, 'g');
    net.segments[g1] = { id: g1, line: seg.line, a: seg.a, b: sid, pts: before, type: seg.type, base: base };
    net.segments[g2] = { id: g2, line: seg.line, a: sid, b: seg.b, pts: after, type: seg.type, base: base };
    net.segments[g1].trackOrder = net.segments[g2].trackOrder = trackOrder(seg);
    if (M.segFloor(seg)) net.segments[g1].floor = net.segments[g2].floor = seg.floor;
    if (curve) net.segments[g1].curve = net.segments[g2].curve = curve;
    preserveRail(seg, origin, [g1, g2]);
    const total = g.cum.at(-1), cut = g.cum[si] + st * (g.cum[si + 1] - g.cum[si]);
    const share = total > 0 ? U.clamp(cut / total, 0, 1) : 0.5;
    splitBuildPayments(seg, net.segments[g1], net.segments[g2], share);
    const cp = function (list, rev) { const out = list.map(function (p) { return [p[0], p[1]]; }); return rev ? out.reverse() : out; };
    for (const c of co) {
      const m = net.segments[c.id]; if (!m) continue;
      const mb = m.base ? m.base.slice() : [m.id], source = railSource(m);
      delete net.segments[m.id];
      const x1 = M.newId(net, 'g'), x2 = M.newId(net, 'g');
      net.segments[x1] = { id: x1, line: m.line, a: m.a, b: sid, pts: cp(c.rev ? after : before, c.rev), type: m.type, base: mb };
      net.segments[x2] = { id: x2, line: m.line, a: sid, b: m.b, pts: cp(c.rev ? before : after, c.rev), type: m.type, base: mb };
      net.segments[x1].trackOrder = net.segments[x2].trackOrder = trackOrder(m);
      if (M.segFloor(m)) net.segments[x1].floor = net.segments[x2].floor = m.floor;
      if (curve) net.segments[x1].curve = net.segments[x2].curve = curve;
      preserveRail(m, source, [x1, x2]);
      splitBuildPayments(m, net.segments[x1], net.segments[x2], c.rev ? 1 - share : share);
    }
    // 插入的车站按所在轨道设站台（地下轨道上为地下站台）；绘线接入的新线路另设自己的站台层（天地换乘）
    if (seg.type !== net.stations[sid].type) {
      const st = net.stations[sid]; st.lv = {};
      for (const k in net.segments) { const m = net.segments[k]; if (m.a === sid || m.b === sid) st.lv[m.line] = seg.type; }
      M.normalizeLevels(net);
    }
    // 普通插站沿用非默认平层。出口和竖向设施按本站重排；工具明确选择的建站模板随后仍可覆盖。
    const inserted = net.stations[sid];
    if (insertionLevel && insertionLevel !== defaultFloor(seg.type) && !inserted.v && !inserted.portal &&
        !inserted.intercity && inserted.type === seg.type) applyInsertionFloors(net, inserted, city, () => insertionLevel);
    return { station: sid, dist: d, co: co.length };
  };
  M.removeSegment = function (net, segId) { delete net.segments[segId]; return M.normalizeLines(net); };
  const dropStation = function (net, sid, notes) {
    const st = net.stations[sid];
    const byLine = new Map();
    let keepAlignment = false;
    const ctrlLen = function (pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += U.dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); return L; };
    for (const id in net.segments) {
      const s = net.segments[id];
      if (s.a === sid || s.b === sid) { if (!byLine.has(s.line)) byLine.set(s.line, []); byLine.get(s.line).push(s); }
    }
    for (const entry of byLine) {
      const lid = entry[0], segs = entry[1];
      if (segs.length === 2) {
        const s1 = segs[0], s2 = segs[1];
        if (!st.tk && !M.isVirt(st) && s1.tk && s1.tk === s2.tk) {
          keepAlignment = true;
          continue;
        }
        const o1 = s1.a === sid ? s1.b : s1.a, o2 = s2.a === sid ? s2.b : s2.a;
        // s1: o1 → sid ；s2: sid → o2
        const p1 = s1.a === sid ? (s1.pts || []).slice().reverse() : (s1.pts || []).slice();
        const p2 = s2.a === sid ? (s2.pts || []).slice() : (s2.pts || []).slice().reverse();
        const base = [];
        for (const s of [s1, s2]) { if (s.base) base.push.apply(base, s.base); else base.push(s.id); }
        delete net.segments[s1.id]; delete net.segments[s2.id];
        if (o1 !== o2 && !M.findSeg(net, lid, o1, o2)) {
          const id = M.newId(net, 'g');
          // 两侧建设方式不同时（如一侧地下、一侧高架），合并后的轨道沿用较长一侧的方式；另一侧在草案中按改建计费
          let type = s1.type;
          if (s1.type !== s2.type) {
            const A = net.stations[o1], B = net.stations[o2];
            const l1 = ctrlLen([[A.x, A.y]].concat(p1, [[st.x, st.y]])), l2 = ctrlLen([[st.x, st.y]].concat(p2, [[B.x, B.y]]));
            type = l1 >= l2 ? s1.type : s2.type;
            const other = type === s1.type ? s2.type : s1.type;
            const ln = net.lines[lid];
            notes.push((ln ? ln.name + ' ' : '') + A.name + '—' + B.name + ' 两侧建设方式不同，合并后统一为' + CFG.metro.typeName[type] + '，原' + CFG.metro.typeName[other] + '部分按改建计费');
          }
          net.segments[id] = { id: id, line: lid, a: o1, b: o2, pts: p1.concat([[st.x, st.y]], p2), type: type, base: Array.from(new Set(base)), trackOrder: Math.min(trackOrder(s1),trackOrder(s2)) };
          if (M.segFloor(s1)===M.segFloor(s2) || s1.type!==s2.type)
            assignFloor(net.segments[id],M.segFloor(type===s1.type?s1:s2));
          if (s1.curve && s1.curve === s2.curve) net.segments[id].curve = s1.curve;
          if (s1.buildPayments || s2.buildPayments) net.segments[id].buildPayments = mergeBuildPayments([s1.buildPayments, s2.buildPayments]);
        }
      } else {
        for (const s of segs) delete net.segments[s.id];
      }
      const line = net.lines[lid];
      if (line && line.root === sid) line.root = null;
    }
    if (keepAlignment) net.stations[sid] = { id: sid, x: st.x, y: st.y, type: st.type, size: st.size, name: '虚拟节点', v: 1 };
    else delete net.stations[sid];
  };
  // 合并车站（v3.1 玩家建议：移动车站碰到另一座车站时可以直接合并为换乘站）：from 的区段全部接到 into，from 删除；
  // 两站之间原有的区段去掉，同一线路接到同一对车站的重复区段只留一条；from 各线路的站台层与站台方向带到 into（into 已有该线路时保留 into 的），
  // 规模取两站中较大的。虚拟节点和接管来的车站不合并。之后统一整理线路
  const SIZE_RANK = { S: 0, M: 1, L: 2, XL: 3 };
  M.canMerge = function (net, from, into) {
    const A = net.stations[from], B = net.stations[into];
    return !!(A && B && from !== into && !M.isVirt(A) && !M.isVirt(B) && !A.tk && !B.tk);
  };
  M.mergeStations = function (net, from, into) {
    if (!M.canMerge(net, from, into)) return { error: '这两座车站不能合并（虚拟节点或接管来的车站）' };
    const A = net.stations[from], B = net.stations[into], linesA = M.stationLines(net, from), linesB = new Set(M.stationLines(net, into));
    const merged=(A.design||B.design)&&CM.StationDesign?.merge(net,A,B);
    if(A.finish||B.finish)CM.StationDesign?.mergeFinish(A,B,merged);
    const keepStation = function (sid) { return sid === from ? into : sid; };
    for (const lid of linesA) {
      const L = net.lines[lid], alreadyStops = linesB.has(lid);
      // 站点仍在原线路上，只是编号变了。先更新交路引用，再移除真正失效的交路。
      L.root = keepStation(L.root);
      if (L.shuttleFrom === from) L.shuttleFrom = into;
      if (L.shuttleTo === from) L.shuttleTo = into;
      if (L.main === from) L.main = into;
      if (L.branchNames?.[from] != null) {
        L.branchNames[into] ??= L.branchNames[from];
        delete L.branchNames[from];
      }
      for (const sv of L.svcs || []) {
        if (sv.from === from) sv.from = into;
        if (sv.to === from) sv.to = into;
        if (sv.via === from) sv.via = into;
        if (sv.skip && sv.skip.includes(from)) sv.skip = alreadyStops ? sv.skip.filter(sid => sid !== from) : sv.skip.map(keepStation);
      }
      if (alreadyStops) continue;
      const lv = M.platType(A, lid); if (lv !== M.platType(B, lid)) { B.lv = Object.assign({}, B.lv || {}); B.lv[lid] = lv; }
      if (A.pd && A.pd[lid] != null) { B.pd = Object.assign({}, B.pd || {}); B.pd[lid] = A.pd[lid]; }
      // 站台位置（v4.1）：本线的站台留在原处，成为这座换乘站里离车站点有一段距离的站台（超过上限时收到上限）
      const pa = M.platPt(A, lid); M.setPlatOffset(B, lid, pa[0] - B.x, pa[1] - B.y);
    }
    // 被并入的两条线在目标站都没有既有站台时，保留这对内外轨。层位或线形冲突由 pruneShared 解除。
    if (!B.xp && A.xp && A.xp.every(lid => !linesB.has(lid))) B.xp = A.xp.slice();
    if (A.buildPayments?.length) B.buildPayments = mergeBuildPayments([A.buildPayments, B.buildPayments]);
    const plA = M.platLen(A), plB = M.platLen(B);
    if ((SIZE_RANK[A.size] || 0) > (SIZE_RANK[B.size] || 0)) B.size = A.size;
    if(merged){B.design=merged;B.pl=merged.platforms[0].pl;B.pf=merged.platforms[0].pf;}
    else { const pl = (SIZE_RANK[plA] || 0) > (SIZE_RANK[plB] || 0) ? plA : plB; if (pl !== M.defPl(B.size)) B.pl = pl; else delete B.pl; }   // 站台长度取较长的（v3.7）
    const seen = new Set();
    for (const id in net.segments) {
      const s = net.segments[id];
      if (s.a === from) s.a = into;
      if (s.b === from) s.b = into;
      if (s.a !== into && s.b !== into) continue;
      if (s.a === s.b) { delete net.segments[id]; continue; }
      const key = s.line + '|' + (s.a === into ? s.b : s.a);
      if (seen.has(key)) delete net.segments[id]; else seen.add(key);
    }
    // 合并留在草案里，撤销和重做随线网恢复。连续合并直接指向最终保留站。
    const merges = net.stationMerges || (net.stationMerges = {});
    for (const sid in merges) if (merges[sid] === from) merges[sid] = into;
    merges[from] = into;
    if (net.links) for (const id in net.links) { const L = net.links[id]; if (L.a === from) L.a = into; if (L.b === from) L.b = into; }   // 换乘通道（v3.7）接到合并后的车站，两站之间的通道在整理时去掉
    delete net.stations[from];
    return { ok: true, notes: M.normalizeLines(net) || [] };
  };
  M.removeStation = function (net, sid) {
    const notes = [];
    dropStation(net, sid, notes);
    return notes.concat(M.normalizeLines(net) || []);
  };
  // 批量拆除：先拆所选轨道（两端都选中的区段不再被「轨道直连」接回），再拆所选车站，最后统一整理线路，
  // 中途不产生临时拆分的线路，线路名称与编号留给剩余的主要部分
  M.removeMany = function (net, stations, segs) {
    const notes = [];
    for (const id of segs || []) delete net.segments[id];
    for (const id of stations || []) if (net.stations[id]) dropStation(net, id, notes);
    return Array.from(new Set(notes.concat(M.normalizeLines(net) || [])));
  };
  // 拆除预览：按实际拆除规则在副本上执行，比较前后网络（直连保留、断开环线、取消支线、失去换乘或服务）
  M.demolishImpact = function (net, target) {
    const after = M.clone(net);
    const notes = target.kind === 'many' ? M.removeMany(after, target.stations, target.segs) : target.kind === 'station' ? M.removeStation(after, target.id) : M.removeSegment(after, target.id);
    const removed = [], added = [], lines = [], lost = [], lostXfer = [];
    for (const id in net.segments) if (!after.segments[id]) removed.push(id);
    for (const id in after.segments) if (!net.segments[id]) added.push(id);
    const nm = function (n, sid) { return n.stations[sid] ? n.stations[sid].name : ''; };
    for (const sid of target.kind === 'many' ? target.stations : target.kind === 'station' ? [target.id] : []) if (!M.isVirt(net.stations[sid]) && M.stationLines(net, sid).length >= 2) lines.push('换乘站「' + nm(net, sid) + '」将消失');
    for (const id of added) { const s = after.segments[id], L = after.lines[s.line]; lines.push((L ? L.name : '') + ' 轨道直连 ' + nm(after, s.a) + '—' + nm(after, s.b) + '（保留运营）'); }
    for (const lid in net.lines) {
      const t0 = M.lineTopo(net, lid), L = net.lines[lid];
      if (t0.topo === 'empty') continue;
      if (!after.lines[lid] || !M.lineSegs(after, lid).length) { lines.push(L.name + ' 将被整条拆除'); continue; }
      const t1 = M.lineTopo(after, lid);
      if (t0.topo === 'loop' && t1.topo !== 'loop') lines.push(L.name + ' 环线断开，变为普通线路');
      else if (t0.topo === 'branch' && t1.topo === 'path') lines.push(L.name + ' 的支线将取消');
    }
    for (const t of notes || []) lines.push(t);
    for (const sid in after.stations) {
      if (M.isVirt(after.stations[sid])) continue;
      const a = M.stationLines(net, sid).length, b = M.stationLines(after, sid).length;
      if (a >= 1 && b === 0) { lost.push(sid); lines.push('「' + nm(after, sid) + '」将失去线路服务（车站保留）'); }
      else if (a >= 2 && b < 2) { lostXfer.push(sid); lines.push('「' + nm(after, sid) + '」不再是换乘站'); }
    }
    return { after: after, removed: removed, added: added, lost: lost, lostXfer: lostXfer, lines: lines };
  };
  // 网络完整性：区段两端车站与所属线路必须存在（异常编辑据此回滚）
  M.validate = function (net) {
    for (const id in net.segments) {
      const s = net.segments[id];
      if (!net.stations[s.a] || !net.stations[s.b]) return '轨道 ' + id + ' 的端点车站不存在';
      if (!net.lines[s.line]) return '轨道 ' + id + ' 所属线路不存在';
    }
    return null;
  };
  M.stationLines = function (net, sid) {
    const set = new Set(), near = M.segsAt(net, sid);
    if (near) for (const s of near) set.add(s.line);
    else for (const id in net.segments) { const s = net.segments[id]; if (s.a === sid || s.b === sid) set.add(s.line); }
    return Array.from(set);
  };

  // 车站命名
  M.suggestName = function (net, x, y, city) {
    const used = new Set(Object.values(net.stations).map(function (s) { return s.name; }));
    const cands = D.places.map(function (p) { return { n: U.stationLabel(p[0]), d: U.dist(x, y, p[1], p[2]), x: p[1], y: p[2], kind: p[3] }; }).sort(function (a, b) { return a.d - b.d || a.kind - b.kind; });
    // 按距离比较尚未使用的地名与生活设施，别让附近校园抢走站址本身的名字。
    const place = cands.find(c => c.d <= 3.2 && !used.has(c.n));
    const facility = CM.Life?.nameNear(city, x, y, used, U.stationLabel, place?.d);
    if (facility || place) return facility || place.n;
    const c0 = cands[0];
    if (c0 && c0.d < 7) {
      const dx = x - c0.x, dy = y - c0.y;
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '东' : '西') : (dy > 0 ? '南' : '北');
      const nm = c0.n + dir;
      if (!used.has(nm)) return nm;
    }
    const rg = city.regionAt(x, y);
    const base = rg ? rg.name.replace(/（.*）/, '') : '新区';
    for (let k = 1; k < 99; k++) { const nm = base + k + '站'; if (!used.has(nm)) return nm; }
    return '新站';
  };

  // ---------------- 选址检查 ----------------
  // 风景区内可设景区站的景点：位于风景区、当前年份已运营的非枢纽重要设施，设施中心约 600 m（2.4 格）内
  M.scenicGate = function (city, x, y) {
    const Fac = CM.Fac; if (!Fac) return null;
    const yr = city.terrainYear || CFG.START.y;
    let best = null, bd = 2.4;
    for (const f of Fac.list()) {
      if (f.T.hub || f.ext) continue;
      const d = U.dist(x, y, f.x, f.y); if (d > bd) continue;
      const c = city.cellAt(f.x, f.y); if (c < 0 || !city.regions[city.region[c]].scenic) continue;
      if (!Fac.active(f, yr, city)) continue;
      best = f; bd = d;
    }
    return best ? { id: best.id, name: Fac.shortName(best) } : null;
  };
  // 受保护的地标（v3.1 玩家建议）：校园与火车站、客运码头等交通枢纽不算受保护建筑，可以在场地里设站、修线（地面站仍不能压在铁路上）
  const OPEN_LM = { campus: 1, rail: 1, ferry: 1 };
  M.protectedLm = function (city, c) { const k = city.protectedId[c] - 1; if (k < 0) return null; const lm = D.landmarks[k]; return lm && !OPEN_LM[lm.kind] ? lm : null; };
  // 修复与旧地名条目完全相同、仍在原命名范围内的错误标签。修订记在线网，之后手动填写的站名不再触发旧规则。
  M.repairStationNames = function (net, city) {
    const repair = D.stationNameRepair;
    if (!repair || !net || !net.stations || net.stationNameRevision >= repair.revision) return;
    for (const s of Object.values(net.stations)) {
      if (s.v || s.portal || s.tk || s.customName) continue;
      const candidates = repair.labels.get(s.name);
      const match = candidates && candidates.find(function (p) { return U.dist(s.x, s.y, p[1], p[2]) <= 3.2; });
      if (!match) continue;
      const replacement = match[4];
      s.name = replacement && !Object.values(net.stations).some(function (other) { return other.name === replacement; }) ? replacement : M.suggestName(net, s.x, s.y, city);
    }
    net.stationNameRevision = repair.revision;
  };
  M.airportGuidewayHint = name => (name || '机场') + '范围内仅能地下建设，请在机场外将磁悬浮切换为地下。';
  M.checkSite = function (city, x, y, type, opt) {
    const onRail = opt === true || !!opt?.onRail;
    const c = city.cellAt(x, y);
    if (c < 0) return { ok: false, msg: '超出地图范围', how: '把车站移回地图内。' };
    if (city.waterDistAt(x, y) < 0.05) {
      // 窄河道（溪流、水渠、小河）上可以建地下或高架车站；湖面、宽河和海面上都不行
      if (!city.narrowWaterAt(x, y)) return { ok: false, msg: '车站不能建在水面上（' + city.riverNameAt(x, y) + '）', how: '把车站移到岸边；跨江请用两岸的车站之间的轨道（地下为隧道、高架为桥梁）。' };
      if (type === 'surface') { const nm = city.riverNameAt(x, y); return { ok: false, msg: '地面车站不能建在河道上' + (nm === '河道' ? '' : '（' + nm + '）'), how: '改成地下或高架车站，或把车站移到岸边。' }; }
    }
    let rg = city.regions[city.region[c]];
    const lockedHere = city.cellLocked(c);   // 可建设范围按格判断（v2.2，见 City.lockState）
    if (rg.scenic && lockedHere) rg = city.regions[city.lockRegion(c)];   // 未开放区域中的风景区按所在区域算（v2.2）
    // 风景区（v2.1）：一般不能设站；运营中的景点（灵隐寺、动物园等）约 600 m 内可建地下「景区站」，让景点的到访需求能由地铁满足
    let gate = null;
    if (rg.scenic) {
      gate = M.scenicGate(city, x, y);
      if (!gate) return { ok: false, msg: rg.name + '：风景保护区不能设站', how: '把车站移出保护区，轨道可以地下穿越（需支付风景区环境保护费）；景点约 600 m 内可建地下「景区站」。' };
      if (type !== 'underground') return { ok: false, msg: rg.name + '：风景区内只能建地下车站（「' + gate.name + '」景区站）', how: '把建设方式改为「地下」即可在景点附近设站。' };
    }
    if (!gate && lockedHere) {
      const yr = city.lockState().year[c], lr = city.regions[city.lockRegion(c)];
      if (lr.passOnly) return { ok: false, msg: lr.name + '：市外区域，线路可以穿过，不能设站', how: '把车站移回本市范围；轨道可以从这里穿过（地下、地面、高架都可以）。' };
      // 已开放、但与连片城区隔开的区域：连通后即可建设
      if (city.regionOpen[city.lockRegion(c)]) return { ok: false, msg: rg.name + ' 尚未与已开放城区连通' + (yr ? '（参考 ' + yr + ' 年连通）' : ''), how: '与已开放城区连成一片后即可建设。可推进时间等待相邻区域开放，或把车站移到可以建设的范围。' };
      return { ok: false, msg: rg.name + ' 尚未开放（' + city.lockText(c) + '）', how: !yr ? '该区域不开放建设，请把车站移到其他区域。' : '区域开放前不能建设。可推进时间等待开放，或把车站移到已开放区域。' };
    }
    if (city.heritage && city.heritage[c] && type !== 'underground' && !(type === 'surface' && opt?.street && city.onStreet(x, y))) return city.heritage[c] === 2 ? { ok: false, msg: '「' + city.heritageName(c) + '」只能建地下车站', how: '把车站改为地下站（建设方式选「地下」），或移到保护范围以外。' } : { ok: false, msg: '历史城区「' + city.heritageName(c) + '」只能建地下车站', how: '把车站改为地下站（建设方式选「地下」），或移到历史城区以外。' };
    if (rg.hub && type !== 'underground') {
      const name=activeAirport(city,rg);
      return { ok:false, airport:name, msg:(name ? name+'照常运营' : rg.name)+'：范围内只能建地下车站',
        how:name ? '把车站改为地下站（建设方式选「地下」），或移到机场范围以外。' : '把车站改为地下站（建设方式选「地下」），或移到枢纽范围以外。' };
    }
    if (city.lu[c] === LU.AIRPORT) {
      if (!D.airport.buildable) return { ok: false, msg: (D.airport.name || '机场') + '仍在运营（' + D.airport.closeYear + ' 年关闭）', how: '机场关闭前不能建设，请把车站移到机场范围以外。' };
      if (type !== 'underground') return { ok: false, airport:D.airport.name || '机场', msg: (D.airport.name || '机场') + '照常运营：范围内只能建地下车站', how: '把车站改为地下站（建设方式选「地下」），或移到机场范围以外。' };
    }
    // 地面铁路（v1.9）：地面车站不能压在运营中的铁路上；地下与高架车站可以
    if (type === 'surface' && !onRail && city.railDist && city.railDist(x, y) < 0.3) return { ok: false, msg: '地面车站不能建在铁路上', how: '把车站移离铁路约 80 m 以上，或改为地下 / 高架车站。' };
    const plm = M.protectedLm(city, c);
    if (plm && city.inLandmarkSite(city.protectedId[c] - 1, x, y)) return { ok: false, msg: '受保护建筑「' + plm.name + '」，不能设站或拆除', how: '把车站移到相邻街区，保护建筑周边仍可通过车站出入口服务。' };
    return { ok: true };
  };

  // ---------------- 编译（供模拟与渲染） ----------------
  function legTime(Lm, vmax, a) {
    const dAcc = vmax * vmax / a;
    if (Lm >= dAcc) return Lm / vmax + vmax / a;
    return 2 * Math.sqrt(Math.max(1, Lm) / a);
  }
  M.legTime = legTime;
  // 区间限速（v4.1 玩家建议：只在急弯处限速，大半径弯道不限速，不按整段或整条线限速）：沿区段逐点取「线路最高速度」与
  // 弯道限速 √(侧向加速度 × 半径) 的较小者，按加速度 a 前后各推一遍得到速度曲线，再积分行车时间。stop：两端停车；
  // flow：两端不停（虚拟节点与快车通过时用），返回值都是秒
  function legProfile(g, vmax, a, lat) {
    const pts = g.pts, n = pts.length, R = g.radM;
    if (!R || n < 3) { const t0 = legTime(g.lenM, vmax, a); return { stop: t0, flow: g.lenM / vmax, vmin: vmax }; }
    const ds = new Float64Array(n), cap = new Float64Array(n); let sum = 0, vmin = vmax;
    for (let i = 0; i < n; i++) {
      cap[i] = isFinite(R[i]) ? Math.min(vmax, Math.max(8, Math.sqrt(lat * R[i]))) : vmax; if (cap[i] < vmin) vmin = cap[i];
      if (i) { ds[i] = U.dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); sum += ds[i]; }
    }
    const k = sum > 0 ? g.lenM / sum : 0; for (let i = 1; i < n; i++) ds[i] *= k;
    const v = new Float64Array(n);
    const run = function (v0, v1) {
      for (let i = 0; i < n; i++) v[i] = cap[i];
      v[0] = Math.min(v[0], v0); v[n - 1] = Math.min(v[n - 1], v1);
      for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] * v[i - 1] + 2 * a * ds[i]));
      for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * a * ds[i + 1]));
      let tt = 0; for (let i = 1; i < n; i++) { const d = ds[i]; if (d <= 0) continue; const s = v[i - 1] + v[i]; tt += s > 0.6 ? 2 * d / s : Math.sqrt(2 * d / a); }
      return tt;
    };
    return { stop: Math.max(run(0, 0), legTime(g.lenM, vmax, a) * 0.999), flow: run(cap[0], cap[n - 1]), vmin: vmin };
  }
  M.legProfile = legProfile;
  // 配线仅在有对应行车计划时参与运营。环线可以跳停，不折返。
  M.hasPassingService = function(net,sid,lid) {
    const line=net.lines[lid];
    if(!line?.svcs?.length)return false;
    const tp=M.lineTopo(net,lid);
    return line.svcs.some(sv=>{
      if(!sv.skip?.includes(sid))return false;
      const a=M.svcStops(tp,sv);
      if(!a)return false;
      const k=tp.routes[a.ri].st.indexOf(sid);
      return k>(a.ia??0) && (a.loop || k<a.ib) && !a.stops.includes(k);
    });
  };
  M.hasTurningService = function(net,sid,lid) {
    if(!net.lines[lid])return false;
    const tp=M.lineTopo(net,lid);
    if(tp.routes.some(r=>!r.loop&&(r.st[0]===sid||r.st[r.st.length-1]===sid)))return true;
    return (net.lines[lid].svcs||[]).some(sv=>{
      const a=M.svcStops(tp,sv);
      if(!a||a.loop)return false;
      const st=tp.routes[a.ri].st;
      return st[a.ia]===sid||st[a.ib]===sid;
    });
  };
  function withTurnback(C,rt){
    if(rt.loop)return rt;
    const ends=[rt.stIds[0],rt.stIds[rt.stIds.length-1]], D=CM.StationDesign;
    const kind=ends.map(sid=>D?.track?.(C.net.stations[sid],rt.lineId)).map(k=>k==='tail'||k==='pocket'?k:'normal');
    if(kind[0]==='normal'&&kind[1]==='normal')return rt;
    rt.turnKind=kind;
    rt.turnSec=kind.map(k=>D.turnSeconds(k));
    rt.cycleSec+=rt.turnSec[0]+rt.turnSec[1]-2*CFG.metro.turnaround;
    return rt;
  }
  // 同一线路上有交路通过越行站，停靠的中途列车可少留 20% 的发车余量。
  // 按实际编译的跳停记录配对，避免分段运营、其他支线、首尾折返被重复加速。
  function linkPassages(C){
    const byLine=new Map();
    for(const r of C.routes)if(r.svc&&r.passages){
      let line=byLine.get(r.lineId);
      if(!line)byLine.set(r.lineId,line=new Map());
      for(const p of r.passages){
        let group=line.get(p.sid);
        if(!group)line.set(p.sid,group=[]);
        group.push(r.id);
      }
    }
    if(!byLine.size)return;
    for(const r of C.routes){
      const line=byLine.get(r.lineId);
      if(!line)continue;
      const n=r.stIds.length;
      for(let k=r.loop?0:1;k<(r.loop?n:n-1);k++){
        const routes=line.get(r.stIds[k]);if(!routes)continue;
        const sec=r.dw[k]*.2;
        (r.passingStops||=[]).push({k,sec,routes});
        r.dw[k]-=sec;
        r.cycleSec-=sec*(r.loop?1:2);
      }
    }
  }
  // 运行图记录有车时的最短周转。没有配车或时段停运时把停站余量补回。
  M.serviceCycle = function(rt,plan,p,dir){
    let total=rt.cycleSec;
    if(plan&&rt.passingStops)for(const stop of rt.passingStops){
      const active=stop.routes.some(index=>{
        const fp=plan[index];
        return fp&&fp.avail[dir]>0&&(!fp.manual||fp.manual[dir][p]>0);
      });
      if(!active)total+=stop.sec*(rt.loop?1:2);
    }
    return total;
  };
  // 纯装修不会改变路径、客流缓存或建设影响预测。
  M.opsDesign = function(design){
    if(!design || (!design.style&&!design.decor))return design;
    const {style,decor,...structure}=design;
    return structure;
  };
  // 由全程路线 B 生成一个交路的运营路线：停靠站之外的车站不停车通过（中途不减速，只计首尾一次加减速，越行站走正线），
  // 编组只受实际停靠车站的站台限制（通过的小站不限制）。设置面板用它预览用时，确认后由 compile 生成
  M.patternRoute = function (C, line, B, sv, plan) {
    const mc = CFG.metro, stops = plan.stops, n = stops.length, loop = !!B.loop, last = B.legSec.length;
    const SY = M.sysOf(line), CB = SY && SY.carsBySize || mc.carsBySize, CC = SY && SY.carCap || mc.carCap, DW = SY && SY.dwell != null ? SY.dwell : mc.dwell;   // 双制式（v3.6）
    const seq = loop ? stops.concat([last]) : stops, i0 = seq[0], i1 = seq[seq.length - 1];
    const legLenM = [], legSec = [], legSeg = [], legSegs = [], stopDist = [], stopPt = [];
    for (const i of seq) { stopDist.push(B.stopDist[i] - B.stopDist[i0]); stopPt.push(B.stopPt[i] - B.stopPt[i0]); }
    for (let k = 0; k + 1 < seq.length; k++) {
      const p = seq[k], q = seq[k + 1], refs = [];
      let L = 0, T = 0, vm = 0;
      for (let i = p; i < q; i++) { L += B.legLenM[i]; T += B.legLenM[i] / B.legV[i]; vm = Math.max(vm, B.legV[i]); for (const r of (B.legSegs ? B.legSegs[i] : [B.segRefs[i]])) refs.push(r); }
      legLenM.push(L); legSeg.push(refs[0]); legSegs.push(refs);
      legSec.push(q === p + 1 ? B.legSec[p] : Math.max(T + (B.legV[p] + B.legV[q - 1]) / (2 * mc.accel), legTime(L, vm, mc.accel)));
    }
    const pts = B.pts.slice(B.stopPt[i0], B.stopPt[i1] + 1), hs = B.hs.slice(B.stopPt[i0], B.stopPt[i1] + 1), cum = U.cumLen(pts);
    const stIds = stops.map(function (i) { return B.stIds[i]; }), stIdx = stops.map(function (i) { return B.stIdx[i]; });
    let minCars = 8; for (const s of stIds) minCars = Math.min(minCars, CB[M.platLen(C.net.stations[s], B.lineId)]);
    let runSec = 0; for (const t of legSec) runSec += t;
    const dw = stops.map(function (i) { return B.dw ? B.dw[i] : DW; });
    let dwIn = 0; for (let k = 1; k < n - 1; k++) dwIn += dw[k];
    let dwAll = 0; for (const v of dw) dwAll += v;
    const passages=[];
    if(sv.skip?.length){
      for(let k=1;k<seq.length;k++)for(let j=seq[k-1]+1;j<seq[k];j++){
        const sid=B.stIds[j];
        if(CM.StationDesign?.track?.(C.net.stations[sid],B.lineId)==='passing')passages.push({sid,d:B.stopDist[j]-B.stopDist[i0]});
      }
    }
    return withTurnback(C,{
      ...(passages.length?{passages}:{}),
      id: 0, lineId: B.lineId, line: line, color: line.color, label: M.svcLabel(line, sv), loop: loop, branch: false, main: false, svc: sv.id, baseId: B.id, skipped: (loop ? B.stIds.length : plan.ib - plan.ia + 1) - n,
      lvPen: stops.map(function (i) { return B.lvPen[i]; }), stIds: stIds, stIdx: stIdx, segRefs: legSeg, legSegs: legSegs, pts: pts, hs: hs, cum: cum, stopDist: stopDist, stopPt: stopPt, legLenM: legLenM, legSec: legSec, legV: B.legV, dw: dw,
      cars: minCars, cap: minCars * CC, runSec: runSec, cycleSec: loop ? runSec + dwAll : 2 * runSec + 2 * dwIn + 2 * mc.turnaround, lenM: cum[cum.length - 1] * CFG.CELL_M, kmh: B.kmh, opsK: B.opsK, dwell: DW, sys: B.sys || null,
    });
  };
  M.compile = function (net, city) { return M.withSegIndex([net], function () { return compile(net, city); }); };
  function compile(net, city) {
    // 外部存档和实时拖动都可能带来不完整结构。只在编译副本上回退，保留原草案供修正。
    let repaired=null;
    for(const sid in net.stations){
      const s=net.stations[sid];
      if(s.design&&CM.StationDesign?.verifyShape(s.design)){
        if(!repaired)repaired={...net.stations};
        const clean=repaired[sid]={...s};delete clean.design;
      }
    }
    if(repaired)return M.compile({...net,stations:repaired},city);
    const C = { net: net, stations: [], stationSegments: [], sIndex: new Map(), segs: new Map(), lines: [], routes: [], topo: new Map() };
    // 运营结构只含真实车站：虚拟节点只是区段几何的控制点，不进入客流、步行接入与车站经营（v3.0）
    const ids = M.sortIds(Object.keys(net.stations)).filter(function (id) { return !net.stations[id].v; });
    ids.forEach(function (id, k) {
      C.sIndex.set(id, k);
      C.stations.push(net.stations[id]);
      C.stationSegments.push(M.segsAt(net, id));
    });
    C.tiers = M.depthTiers(net);
    for (const id in net.segments) {
      const s = net.segments[id];
      const A = net.stations[s.a], B = net.stations[s.b];
      if (!A || !B) continue;   // 防御：不完整的区段不参与运营
      const g = M.segGeom(net, s, city);
      C.segs.set(id, { seg: s, g: g });
    }
    // 共线区段并排显示：同一条轨道上的各线路按线路编号左右错开 shift 个线宽（与区段方向无关）
    const coGroups = new Map();
    C.segs.forEach(function (cs) { const k = M.trackKey(cs.seg); if (!coGroups.has(k)) coGroups.set(k, []); coGroups.get(k).push(cs); });
    const railProfiles=M.prepareRailProfiles(net,C.tiers,C.segs);
    for(const cs of C.segs.values())cs.h=M.segHeight(net,cs.seg,cs.g,railProfiles);
    joinVirtualRails(C);
    coGroups.forEach(list=>bindRails(C,list));
    const mc = CFG.metro;
    for (const lid of M.sortIds(Object.keys(net.lines))) {
      const line = net.lines[lid];
      const tp = M.lineTopo(net, lid);
      C.topo.set(lid, tp);
      C.lines.push(line);
      if (tp.topo === 'invalid' || tp.topo === 'empty') continue;
      if (tp.routes.some(function (rt) { return rt.segs.some(function (ref) { return !C.segs.has(ref.id); }); })) continue;
      const SY = M.sysOf(line), CB = SY && SY.carsBySize || mc.carsBySize, CC = SY && SY.carCap || mc.carCap, DW = SY && SY.dwell != null ? SY.dwell : mc.dwell;   // 双制式（v3.6）
      const vk = M.lineKmh(line) / 80 * (SY && SY.vmaxK || 1), grade = M.speedGrade(line), bases = [];   // 运行速度按建设方式的基准速度等比调整（未设定为 80 km/h，即基准速度）
      tp.routes.forEach(function (rt, ri) {
        const pts = [], hs = [];
        let stopDist = [0], stopPt = [0], legLenM = [], legSec = [], legSeg = [], legV = [];
        let minCars = 8, length = 0;
        for (let k = 0; k < rt.segs.length; k++) {
          const ref = rt.segs[k], cs = C.segs.get(ref.id);
          let p = cs.g.pts, h = cs.h;
          if (ref.rev) { p = p.slice().reverse(); h = Array.from(h).reverse(); }
          for (let i = (pts.length ? 1 : 0); i < p.length; i++) {
            if (pts.length) { const prev = pts[pts.length - 1]; length += U.dist(prev[0], prev[1], p[i][0], p[i][1]); }
            pts.push(p[i]); hs.push(h[i]);
          }
          stopDist.push(length); stopPt.push(pts.length - 1);
          const Lm = cs.g.lenM;
          // 区间限速（v4.1）：急弯处局部减速，其余按线路最高速度；legV 为不停车通过这一段的平均速度（虚拟节点合并与快车通过用）
          const vmax = mc.vmax[cs.seg.type] * vk, pr = legProfile(cs.g, vmax, mc.accel, mc.latAccel);
          legLenM.push(Lm); legSec.push(pr.stop); legSeg.push(ref); legV.push(Lm / Math.max(1e-3, pr.flow));
        }
        // 虚拟节点收缩（v3.0）：经过虚拟节点的几段合成一个区间，中途不停车、不减速，只计首尾一次加减速（与快车交路相同）
        let legSegs = legSeg.map(function (ref) { return [ref]; });
        if (rt.nodes && rt.nodes.length !== rt.st.length) {
          const raw = rt.loop ? rt.nodes.concat([rt.nodes[0]]) : rt.nodes, keep = [];
          raw.forEach(function (sid, i) { if (!M.isVirt(net.stations[sid])) keep.push(i); });
          const sd = [], sp = [], L2 = [], S2 = [], G1 = [], GS = [], V2 = [];
          for (const i of keep) { sd.push(stopDist[i]); sp.push(stopPt[i]); }
          for (let k = 0; k + 1 < keep.length; k++) {
            const p = keep[k], q = keep[k + 1], refs = []; let L = 0, T = 0, vm = 0;
            for (let i = p; i < q; i++) { L += legLenM[i]; T += legLenM[i] / legV[i]; vm = Math.max(vm, legV[i]); refs.push(legSeg[i]); }
            L2.push(L); G1.push(refs[0]); GS.push(refs); V2.push(T > 0 ? L / T : vm);
            S2.push(q === p + 1 ? legSec[p] : Math.max(T + (legV[p] + legV[q - 1]) / (2 * mc.accel), legTime(L, vm, mc.accel)));
          }
          stopDist = sd; stopPt = sp; legLenM = L2; legSec = S2; legSeg = G1; legSegs = GS; legV = V2;
        }
        const stIdx = rt.st.map(function (s) { return C.sIndex.get(s); });
        for (const s of rt.st) minCars = Math.min(minCars, CB[M.platLen(net.stations[s],lid)]);   // 站台长度（v3.7，旧档按原规模）
        const cum = U.cumLen(pts);
        const nStops = rt.st.length;
        let runSec = 0; for (const t of legSec) runSec += t;
        // 各站停站时间（v3.7）：一岛两侧站台上下车分开，停站更短
        const dw = rt.st.map(function (s) { const F = mc.platForm[M.isShared(net.stations[s], lid) ? 'island' : M.platForm(net.stations[s],lid)]; return DW * (F && F.dwell || 1); });
        let dwIn = 0; for (let k = 1; k < nStops - 1; k++) dwIn += dw[k];
        let dwAll = 0; for (const v of dw) dwAll += v;
        const cycleSec = rt.loop ? runSec + dwAll : 2 * runSec + 2 * dwIn + 2 * mc.turnaround;
        let label = line.name;
        if (tp.joined) label += ' · ' + M.armLabel(net,rt);
        else if (tp.topo === 'branch') {
          // 支线可单独命名（如「机场支线」）；未命名时按终点站显示方向。指定了主线方向时，主线显示线路本名（v2.3）
          const leaf = rt.st[rt.st.length - 1], bn = line.branchNames && line.branchNames[leaf];
          label = bn ? line.name + ' ' + bn : (leaf === tp.main ? line.name : line.name + '（往' + net.stations[leaf].name + '）');
        }
        // 不在主站台层停靠的车站（天地换乘的另一层站台）：进出站与换乘多走一段垂直通道
        const lvPen = rt.st.map(function (sid) { const st = net.stations[sid]; return M.platType(st, lid) !== st.type ? 1 : 0; });
        const route = {
          id: C.routes.length, lineId: lid, line: line, color: line.color, label: label, ...(rt.arm ? { arm:rt.arm, viaStation:rt.viaStation } : {}), loop: rt.loop, branch: tp.topo === 'branch', main: tp.main != null && rt.st[rt.st.length - 1] === tp.main, lvPen: lvPen,
          stIds: rt.st, stIdx: stIdx, segRefs: legSeg, legSegs: legSegs, pts: pts, hs: hs, cum: cum, stopDist: stopDist, stopPt: stopPt, legLenM: legLenM, legSec: legSec, legV: legV, dw: dw,
          cars: minCars, cap: minCars * CC, runSec: runSec, cycleSec: cycleSec, lenM: cum[cum.length - 1] * CFG.CELL_M, kmh: grade.kmh, opsK: grade.ops, dwell: DW, sys: SY ? SY.id : null,
        };
        C.routes.push(withTurnback(C,route)); bases.push(route);
      });
      // 玩家加开的交路（快慢车、区间车）：编译为独立的运营路线，排在全程路线之后，各自配车、发车与计客流
      for (const sv of line.svcs || []) {
        const plan = M.svcStops(tp, sv);
        if (plan && bases[plan.ri]) { const r = M.patternRoute(C, line, bases[plan.ri], sv, plan); r.id = C.routes.length; C.routes.push(r); }
      }
    }
    linkPassages(C);
    // 只在编译时按实体区段累计，跳过重复交路、共轨和未成线的草案。
    const replacement = CM.DATA?.bg?.replacement;
    if (replacement && replacement.meters > 0) {
      const served = new Map(), sections = [];
      for (const r of C.routes) if (r.sys === replacement.sys) {
        const add = ref => {
          let routes = served.get(ref.id);
          if (!routes) served.set(ref.id, routes = []);
          if (routes.at(-1) !== r.id) routes.push(r.id);
        };
        if (r.legSegs) for (const leg of r.legSegs) leg.forEach(add);
        else r.segRefs.forEach(add);
      }
      if (served.size) for (const group of coGroups.values()) {
        let routes = null, weight = 0;
        for (const cs of group) {
          const ids = served.get(cs.seg.id); if (!ids) continue;
          if (!routes) { routes = ids; weight = cs.g.lenM / replacement.meters; }
          else routes.push(...ids);
        }
        if (routes) sections.push({ weight, routes });
      }
      if (sections.length) {
        C.bgSections = sections;
        C.bgReplacement = Math.min(1, sections.reduce((total, part) => total + part.weight, 0));
      }
    }
    // 车站服务线路
    C.stationRoutes = C.stations.map(function () { return []; });
    C.stationLines = C.stations.map(function () { return new Set(); });
    for (const r of C.routes) for (const si of r.stIdx) { C.stationRoutes[si].push(r.id); C.stationLines[si].add(r.lineId); }
    C.stJ = CM.Juris?.stations(C, city) || null;
    C.serviced = C.stations.map(function (s, i) { return C.stationRoutes[i].length > 0; });
    C.stLevels = C.stations.map(function (s) { return s.lv ? M.stationLevels(net, s.id) : null; });
    // 换乘站的线位关系（v2.9 玩家反馈：换乘要分辨两条线的线位关系）：各线在车站的走向取自线路几何。
    C.lineDir = C.stations.map(function () { return null; });
    for (const r of C.routes) r.stIdx.forEach(function (si, k) {
      if (C.stationLines[si].size < 2) return;
      const m = C.lineDir[si] || (C.lineDir[si] = new Map()); if (m.has(r.lineId)) return;
      m.set(r.lineId, M.routeDirAt(r, k));
    });
    // 车站能力（v3.7）：进出站（站厅规模）、站内换乘（随站厅规模，同台 ×1.5、天地 ×0.8）、站台（各线按站台长度可停的节数 × 站台形式系数）分开计
    const mcap = CFG.metro, NS = C.stations.length;
    C.capG = new Float32Array(NS); C.capX = new Float32Array(NS); C.capP = new Float32Array(NS);
    C.stations.forEach(function (st, i) {
      C.capG[i] = mcap.stationCap[st.size] || mcap.stationCap.M;
      const ls = Array.from(C.stationLines[i]);
      let xk = 1;
      if (ls.length > 1) {
        let allSame = true, anyLevel = false;
        for (let a = 0; a < ls.length; a++) for (let b = a + 1; b < ls.length; b++) { const k = M.xferKind(C, i, ls[a], ls[b]).kind; if (k !== 'same') allSame = false; if (k === 'level') anyLevel = true; }
        xk = allSame ? 1.5 : anyLevel ? 0.8 : 1;
        if (st.xp && st.xp.every(lid => C.stationLines[i].has(lid))) xk *= 1.2;
      }
      C.capX[i] = (mcap.xferCap[st.size] || mcap.xferCap.M) * xk;
      const F = mcap.platForm[M.platForm(st)], pk = F && F.cap || 1;
      let pc = 0; for (const l of ls) pc += M.platCars(net, st.id, l) * mcap.platCapPerCar * (M.isShared(st, l) ? 1 : mcap.platForm[M.platForm(st,l)]?.cap || 1);
      C.capP[i] = pc || M.platCars(net, st.id) * mcap.platCapPerCar * pk;
      if (st.design) CM.StationFlow?.compile(C,i,city);
    });
    // 换乘通道（v3.7）：两端都在编译结果里的才参与；只有两端都通车时求解器才使用
    C.links = [];
    for (const id of M.sortIds(Object.keys(net.links || {}))) {
      const L = net.links[id], a = C.sIndex.get(L.a), b = C.sIndex.get(L.b);
      if (a === undefined || b === undefined) continue;
      const K = CFG.link, w = L.w === 'wide' ? 'wide' : 'std', len = M.linkLenM(net, L), lv = M.linkLevels(net, L), walkM = M.linkWalkM(len);
      C.links.push({ id: id, a: a, b: b, sa: L.a, sb: L.b, lenM: len, m: walkM, t: M.linkMinutes(len, w, lv), cap: K.cap[w], w: w, lv: lv });
    }
    return C;
  }
  // 换乘线路（v3.7）：本站停靠的线路，加上经换乘通道连着的运营车站的线路；两条以上即为换乘站（任务、成就、统计共用）
  M.xferLines = function (C, i) {
    if (!C.xferLn) {
      C.xferLn = C.stations.map(function (s, k) { return new Set(C.stationLines[k]); });
      for (const L of C.links || []) {
        if (!C.serviced[L.a] || !C.serviced[L.b]) continue;
        C.stationLines[L.b].forEach(function (l) { C.xferLn[L.a].add(l); });
        C.stationLines[L.a].forEach(function (l) { C.xferLn[L.b].add(l); });
      }
    }
    return C.xferLn[i] || new Set();
  };
  M.isXfer = function (C, i) { return !!C.serviced[i] && M.xferLines(C, i).size >= 2; };
  // 运营指纹（v3.7）：可走的线网（运营车站的位置与能力、站台层与方向、路线与运行时间、通道）。只改名改色、只动未接线的车站时不变，客流不必重算
  M.opsKey = function (C) {
    const out = [], r1 = function (v) { return Math.round(v * 10); };
    for (const r of C.routes) out.push(['r', r.lineId, r.svc || (r.arm ? 'arm' + r.arm : ''), r.stIds.join(','), r.legSec.map(r1).join(','), r.legLenM.map(r1).join(','), (r.dw || []).map(r1).join(','), r.cap, r.cars, r1(r.cycleSec), r.sys || '', (r.lvPen || []).join(''), r.kmh, r.opsK, r.loop ? 1 : 0].join(':'));
    C.stations.forEach(function (s, i) {
      if (!C.serviced[i]) return;
      const dir = C.lineDir && C.lineDir[i] ? Array.from(C.lineDir[i].entries()).map(function (e) { return e[0] + '=' + Math.round(Math.atan2(e[1][1], e[1][0]) * 100); }).join(',') : '';
      if (s.design) out.push('station-design:'+s.id+':'+JSON.stringify(M.opsDesign(s.design)));
      if (s.xp) out.push('xp:' + s.id + ':' + s.xp.join(','));
      out.push(['s', s.id, s.x.toFixed(4), s.y.toFixed(4), s.type, r1(C.capG[i]), r1(C.capX[i]), r1(C.capP[i]), s.lv ? JSON.stringify(s.lv) : '', s.portal || (s.intercity ? s.intercity.join(',') : ''), dir, s.po ? JSON.stringify(s.po) : ''].join(':'));
    });
    for (const L of C.links || []) if (C.serviced[L.a] && C.serviced[L.b]) out.push(['k', L.id, L.sa, L.sb, r1(L.t), L.cap].join(':'));
    return out.join('|');
  };
  const XFER_OFF = 0.5;
  // 线路在第 k 站的走向（单位向量）：取站前、站后各约 100 m 处的线路点
  M.routeDirAt = function (r, k) {
    const P = r.pts, i = r.stopPt ? r.stopPt[k] : -1;
    if (!P || i < 0 || i >= P.length) return [1, 0];
    const far = function (step) { let j = i; while (j + step >= 0 && j + step < P.length) { j += step; if (U.dist(P[j][0], P[j][1], P[i][0], P[i][1]) >= 0.4) break; } return P[j]; };
    const a = far(-1), b = far(1); let dx = b[0] - a[0], dy = b[1] - a[1]; const d = Math.hypot(dx, dy) || 1;
    return [dx / d, dy / d];
  };
  // 两条线在同一车站的线位关系：kind same 同台（走向夹角 < 25° 且站台同层）/ cross 节点（交叉）/ level 天地（站台不同层）；
  // off 为各自站台多走的换乘通道（分钟），min 为估计的换乘步行时间（不含候车，界面显示用）
  M.xferWalk = function (kind) {
    if (kind?.walk!=null) return kind.walk;
    return kind ? (kind.kind === 'level' ? 2 * CFG.metro.levelXferMin : 2 * kind.off) + (kind.sep || 0) : 0;
  };
  M.xferKind = function (C, si, la, lb, da, db) {
    const designed=C.stations[si]?.design && CM.StationFlow?.transfer(C,si,la,lb,da,db);
    if(designed) return designed;
    const st = C.stations[si], m = C.lineDir && C.lineDir[si];
    const k = M.xferKindOf(M.platType(st, la), m && m.get(la), M.platType(st, lb), m && m.get(lb), M.sysId(C.net.lines[la]) === M.sysId(C.net.lines[lb]));
    if (la !== lb && M.isShared(st, la) && M.isShared(st, lb)) {
      k.shared = true; k.label = '双岛同台换乘'; k.min *= M.sharedRatio;
    }
    return st.po ? M.xferSep(k, M.platSepM(st, la, lb)) : k;
  };
  M.xferSep = function (k, sepM) {
    if (!(sepM > pairDistance)) return k;
    const ch = CFG.choice, sep = sepM / 85, o = Object.assign({}, k, { sep: sep, sepM: sepM });
    if (o.kind === 'same') { o.kind = 'cross'; o.off = XFER_OFF; o.min = (ch.xferBase != null ? ch.xferBase : ch.transferPen) + ch.walkW * 2 * XFER_OFF; }
    o.label = '通道换乘（站台相距约 ' + Math.round(sepM / 10) * 10 + ' m）';
    o.min += ch.walkW * sep;
    return o;
  };
  // 同上，按两条线的站台层（ta、tb）与站台走向（单位向量 da、db，没有时按交叉算）判定；拖动建站的预览也用它（v3.9）
  M.xferKindOf = function (ta, da, tb, db, sameSystem = true) {
    const mc = CFG.metro, ch = CFG.choice;
    const base = ch.xferBase != null ? ch.xferBase : ch.transferPen, ww = ch.walkW;
    if (ta !== tb) return { kind: 'level', label: '天地换乘', off: 0, min: base + ww * 2 * mc.levelXferMin, angle: null };
    const ang = da && db ? Math.acos(Math.min(1, Math.abs(da[0] * db[0] + da[1] * db[1]))) * 180 / Math.PI : 90;
    if (ang < 25 && !sameSystem) return { kind: 'cross', label: '同层换乘', off: XFER_OFF, min: base + ww * 2 * XFER_OFF, angle: ang };
    if (ang < 25) return { kind: 'same', label: '平行换乘', off: 0, min: base, angle: ang };
    return { kind: 'cross', label: ang > 65 ? '十字节点换乘' : '斜交节点换乘', off: XFER_OFF, min: base + ww * 2 * XFER_OFF, angle: ang };
  };

  // ---------------- 草案差异、费用与冲突 ----------------
  function costIndex(year) { return U.priceIndex(year, CFG.cost.inflation, CFG.econBase || 1990) * (CM.Eras ? CM.Eras.finance(year).cost : 1); }
  M.costIndex = costIndex;
  // 车站造价（v3.7 站厅与站台分开）：原规模单价里站台部分占 platShare，换成所选站台长度的同比例部分；pl、pf 不传时与原来相同
  M.stationCost = function (type, size, year, pl, pf) {
    const CS = CFG.cost.station[type], ps = CFG.metro.platShare || 0, d = M.defPl(size);
    const base = pl && pl !== d ? CS[size] + (CS[pl] - CS[d]) * ps : CS[size];
    return base * (pf ? M.pfCostK(pf, type) : 1) * costIndex(year);
  };
  M.stationCostOf = function (st, type, year) { return M.stationCost(type || st.type, st.size, year, M.platLen(st), M.platForm(st)); };
  // 车站日运营费的基数（未乘物价、两城与制式倍数）：站台部分占 platOpsShare
  M.stationOpsBase = function (st, net) {
    const SD = CFG.ops.stationDaily, size = st && st.size || 'M', d = M.defPl(size), pl = M.platLen(st);
    return ((st?.design||st?.finish) && CM.StationDesign ? CM.StationDesign.upkeep(st,net) : 0) + (SD[size] || 0) + (pl !== d ? ((SD[pl] || 0) - (SD[d] || 0)) * (CFG.metro.platOpsShare || 0) : 0);
  };
  // 换乘通道（v3.7）：造价与运营费按本城单价折算
  M.linkLenM = function (net, L) { const A = net.stations[L.a], B = net.stations[L.b]; return A && B ? U.dist(A.x, A.y, B.x, B.y) * CFG.CELL_M : Infinity; };
  M.linkWalkM = function (lenM) { return lenM + 20; };   // 加上通道两端的进出距离
  M.linkLevels = function (net, L) { const A = net.stations[L.a], B = net.stations[L.b]; return !!(A && B && A.type !== B.type); };
  M.linkMinutes = function (lenM, w, levels) {
    const K = CFG.link;
    return K.base + M.linkWalkM(lenM) / K.speed[w === 'wide' ? 'wide' : 'std'] + (levels ? K.levelMin : 0);
  };
  M.linkCost = function (net, L, year, w) {
    const K = CFG.link, len = M.linkLenM(net, L), wk = (w || L.w) === 'wide' ? K.wideK : 1;
    const track = len / 1000 * CFG.cost.trackPerKm.underground * K.trackK, ends = 2 * CFG.cost.station.underground.S * K.endK * (M.linkLevels(net, L) ? K.levelK : 1);
    return (track + ends) * wk * costIndex(year);
  };
  M.linkQuote = function (net, link, city, year, width) {
    const A = net.stations[link.a], B = net.stations[link.b];
    const factorAt = s => (CFG.systems ? M.sysStationK(net, s.id) : 1) * (CM.Juris?.costAt(city, s.x, s.y, year) ?? 1);
    const factor = (factorAt(A) + factorAt(B)) / 2;
    const base = M.linkCost(net, link, year, width) * factor;
    const heritage = city.heritage?.[city.cellAt((A.x + B.x) / 2, (A.y + B.y) / 2)], H = CFG.cost.heritage;
    const protection = heritage && H ? base * ((heritage === 2 ? H.guard : H.tunnel) - 1) : 0;
    return { base, protection, total: base + protection };
  };
  M.linkOpsBase = function (L) { return (CFG.ops.stationDaily.S || 0) * CFG.link.opsK * (L.w === 'wide' ? CFG.link.wideK : 1); };
  M.devFactor = function (city, c) {
    if (c < 0) return 0;
    const L = city.lu[c];
    if (L === LU.WATER || L === LU.PARK || L === LU.HILL) return 0;
    if (!city.street[c]) return 0.06;
    const hk = city.heritage ? city.heritage[c] : 0;   // 历史城区的拆迁（v2.6）：老建筑密集，补偿与保护费用更高
    return U.clamp((city.pop[c] + city.jobs[c]) / 2500, 0.15, 1.6) * (1 - city.taken[c]) * (hk && CFG.cost.heritage ? CFG.cost.heritage.demolish : 1);
  };
  M.trackCost = function (g, type, year, sysK) {
    const ci = costIndex(year), C = CFG.cost;
    let v = g.lenM / 1000 * C.trackPerKm[type] + g.waterM / 1000 * C.riverPerKm[type];
    if (type === 'underground') v += g.hillM / 1000 * C.hillPerKm + g.protM / 1000 * C.protectedPerKm + M.heritageTrack(g);
    v += M.railCrossCost(g, type);
    return v * ci * (sysK ?? 1) * (g.jur >= 0 ? CM.Juris.costK(g.jur, year) : 1);
  };
  // 历史城区（v2.6）：隧道要避开古建基础与地下遗址，按地下线单价加收；车站加收保护费（基年价格，车站费已按年份折算）
  M.heritageTrack = function (g) {
    const H = CFG.cost.heritage; if (!H) return 0;
    return ((g.herM || 0) * (H.tunnel - 1) + (g.guardM || 0) * (H.guard - 1)) / 1000 * CFG.cost.trackPerKm.underground;
  };
  M.heritageStationFee = function (city, x, y, type, size, year) {
    const H = CFG.cost.heritage, c = city.cellAt(x, y), hk = H && city.heritage && c >= 0 ? city.heritage[c] : 0;
    return hk ? M.stationCost(type, size, year) * ((hk === 2 ? H.stationGuard : H.station) - 1) : 0;
  };
  // 风景区环境保护费（v2.2）：景区内轨道按该建设方式单价的 envTrack 比例、景区站按车站造价的 envStation 比例，与建设费一起结算；
  // 绘线、建站预览与施工方案用同一算法
  M.envTrackFee = function (g, type, year) { return g.hillM > 1 ? g.hillM / 1000 * CFG.cost.trackPerKm[type] * (CFG.cost.envTrack || 0) * costIndex(year) : 0; };
  M.envStationFee = function (type, size, year) { return M.stationCost(type, size, year) * (CFG.cost.envStation || 0); };
  // 跨越铁路的附加费用（基年价格）：地下线下穿地面铁路、高架线上跨地面或高架铁路，每处按等效长度计
  M.railCrossN = function (g, type) { return type === 'underground' ? (g.railS || 0) : (type === 'elevated' ? (g.railS || 0) + (g.railV || 0) : 0); };
  M.railCrossCost = function (g, type) {
    const k = CFG.cost.railCrossKm || { underground: 0.25, elevated: 0.35 };
    return M.railCrossN(g, type) * (k[type] || 0) * CFG.cost.trackPerKm[type];
  };
  M.trackDemolition = function (city, g, type, year, scale, streetK) {
    const f = CFG.cost.demolishFactor.track[type];
    if (!f) return { cost: 0, cells: [] };
    let cost = 0; const cells = [];
    const sk = streetK != null && type === 'surface' && g.cellRoad ? streetK : null;   // 沿街铺设（v3.6）：在道路上的长度按 streetK 计
    g.cellLen.forEach(function (len0, c) {
      const len = sk != null ? Math.max(0, len0 - (g.cellRoad.get(c) || 0) * (1 - sk)) : len0;
      const fr = Math.min(0.6, len * 0.16) * f * (scale === undefined ? 1 : scale);
      const df = M.devFactor(city, c);
      if (df <= 0 || fr <= 0) return;
      cost += CFG.cost.demolishPerCell * df * fr;
      cells.push({ c: c, frac: fr * 0.6 });
    });
    return { cost: cost * costIndex(year) * (g.jur >= 0 ? CM.Juris.costK(g.jur, year) : 1), cells: cells };
  };

  // 地面、高架车站的占地拆迁（v3.0 玩家建议）：车站比轨道宽，站台、站房、站前广场和出入口要整片征地。沿站台方向取车站全长
  // （与画面上的站台一致：小型 150 m、中型 200 m、大型 250 m、超大型 310 m），按建设方式取占地宽度，覆盖到的每一格按开发强度计费，
  // 与沿线拆迁分开结算；地下车站只拆出入口，仍按车站所在格计算
  const ST_FOOT = { S: 0.6, M: 0.8, L: 1.0, XL: 1.24 };
  M.stationDemolition = function (city, net, sid, year) {
    const s = net.stations[sid], F = (CFG.cost.stationFoot || {})[s && s.type];
    if (!s || !F) return null;
    let a = null; for (const lid of M.stationLines(net, sid)) { a = M.platformDir(net, sid, lid); if (a != null) break; }
    if (a == null) a = 0;
    const L = ST_FOOT[M.platKey(s)] || 0.8, ca = Math.cos(a), sa = Math.sin(a), step = 0.05, area = new Map();   // v3.7：占地长度按站台长度
    for (let u = -L / 2 + step / 2; u < L / 2; u += step) for (let v = -F.w / 2 + step / 2; v < F.w / 2; v += step) {
      const c = city.cellAt(s.x + u * ca - v * sa, s.y + u * sa + v * ca); if (c >= 0) area.set(c, (area.get(c) || 0) + step * step);
    }
    let cost = 0; const cells = [];
    const SS = s.type === 'surface' ? M.stStreetSys(net, sid) : null, fk = SS && SS.stopFoot != null ? SS.stopFoot : 1;   // 有轨电车站（v3.6）：路边的小站台
    area.forEach(function (ar, c) { const df = M.devFactor(city, c); if (df <= 0) return; cost += CFG.cost.demolishPerCell * df * ar * F.k * fk; cells.push({ c: c, frac: Math.min(0.9, ar * 1.5 * fk) }); });
    return { cost: cost * costIndex(year) * (CM.Juris?.costAt(city, s.x, s.y, year) ?? 1), cells: cells };
  };

  M.evaluate = function (draft, off, city, year) { return M.withSegIndex([draft, off], function () { return evaluate(draft, off, city, year); }); };
  // 已建虚拟节点升级遇到选址或站距冲突时，只撤销站房，不能把旧轨道一并拆掉。
  function undoStationSite(off, s, o, named) {
    if (o) return { label: '撤回移动', op: 'restoreStation', station: s.id };
    if (M.isVirt(off.stations[s.id])) return { label: '撤销升级', op: 'restoreNode', station: s.id };
    return { label: named ? '删除「' + s.name + '」' : '删除车站', op: 'removeStation', station: s.id };
  }
  function evaluate(draft, off, city, year) {
    const res = { items: [], total: 0, byKind: { construction: 0, demolition: 0, upgrade: 0, relocation: 0 }, conflicts: [], warnings: [], demolitions: [], changes: { add: [], mod: [], del: [] }, affectedLines: new Set(), notes: [] };
    const C = CFG.cost, ci = costIndex(year);
    const cityK = s => CM.Juris?.costAt(city, s.x, s.y, year) ?? 1;
    const stationK = s => M.sysStationK(draft, s.id) * cityK(s);
    const platformK = function (s, type) {
      const lines = M.stationLines(draft, s.id).filter(lid => (s.lv?.[lid] || s.type) === type);
      return cityK(s) * (lines.length ? Math.max(...lines.map(lid => M.sysStationTypeK(M.sysOf(draft.lines[lid]), type))) : 1);
    };
    const trK = function (s, type) { return M.sysTrackK(draft.lines[s.line] || off.lines[s.line], type); };
    const item = function (kind, label, amount, ref, trackShares) {
      if (amount <= 0.5) return;
      res.items.push({ kind: kind, label: label, amount: amount, ref: ref, trackShares });
      res.total += amount; res.byKind[kind] += amount;
    };
    // 冲突：类型、位置、涉及对象、原因说明、解决办法与一键修复
    const conflict = function (o) { res.conflicts.push(o); };
    const warn = function (msg, x, y, ref, kind) { res.warnings.push({ msg: msg, x: x, y: y, ref: ref, kind: kind || 'seg' }); };
    const touched = new Set();      // 本次新建或改动的轨道
    const touchedSt = new Set();    // 本次新建或移动的车站
    const siteWork = new Set();     // 本次实际铺设、改线或改建的物理轨道
    // 原线位可插站；改线或改建按本次增加的影响校验。
    const retainedRail = new Set();
    const restoreTrack = s => ({ label: '恢复接管原状', op: 'restoreTk', seg: s.id });
    for (const s of Object.values(draft.segments)) {
      if (!s.tk) continue;
      const original = off.segments[s.id], alignment = railAlignment(draft, s);
      const old = original ? [original] : (s.base || []).map(id => off.segments[id]).filter(Boolean);
      const same = old.find(segment => segment.tk === s.tk &&
        (original ? alignment === railAlignment(off, segment) :
          s.tkSplit && s.tkSplit.alignment === alignment && s.tkSplit.source === railAlignment(off, segment)));
      if (same && same.type === s.type) retainedRail.add(s.id);
    }
    for (const id in off.stations) {
      const o = off.stations[id]; if (!o.tk) continue;
      const s = draft.stations[id];
      if (!s || M.isVirt(s) || U.dist(s.x, s.y, o.x, o.y) > 1e-6) conflict({ type: 'takeover', kind: 'station', ref: s ? id : null, x: o.x, y: o.y, msg: '车站「' + o.name + '」是接管的既有铁路车站，不能' + (s ? '挪动位置' : '拆除'), how: '接管的车站可以改名、升级规模、改建、接入新线路，也可以在它两侧的轨道上加站。', fixes: s ? [{ label: '撤回移动', op: 'restoreStation', station: id }] : [] });
    }
    for (const id in off.segments) {
      const o = off.segments[id];
      if (!o.tk || draft.segments[id]?.tk === o.tk) continue;
      // 插站后的轨道须保持原来两端连通，且保留同一铁路的接管编号。
      const adj = new Map();
      for (const s of Object.values(draft.segments)) {
        if (s.tk !== o.tk || !s.base?.includes(id)) continue;
        if (!adj.has(s.a)) adj.set(s.a, []);
        if (!adj.has(s.b)) adj.set(s.b, []);
        adj.get(s.a).push(s.b); adj.get(s.b).push(s.a);
      }
      const seen = new Set([o.a]), queue = [o.a];
      for (const from of queue) for (const next of adj.get(from) || []) {
        if (!seen.has(next)) { seen.add(next); queue.push(next); }
      }
      if (seen.has(o.b)) continue;
      const a = off.stations[o.a], b = off.stations[o.b];
      conflict({ type: 'takeover', kind: 'seg', ref: null, x: a.x, y: a.y, msg: '接管的既有铁路轨道（' + a.name + '—' + b.name + '）不能拆除', how: '接管的轨道可以插站、改建、改线，也可以加开交路、和其他线路共线。', fixes: [] });
    }

    const segsBySt = segIdx.get(draft).at;   // 复用本次 evaluate 已建立的车站邻接表
    // 车站
    res.siteReset = [];   // 确认后需记录新“付费选址”的车站（新建、改建、搬迁）
    res.paidLen = {};     // 确认后各轨道的“已付费长度”（米）：免费的小幅调整按它累计，累计超出免费额度即按延长收费
    for (const id in draft.stations) {
      const s = draft.stations[id], o = s.v ? off.stations[id] : M.realStation(off, id);
      // 虚拟节点（v3.0）：只是线路的控制点，不收车站费、不检查选址与站距；移动后两侧区段重新检查
      if (M.isVirt(s)) { if (!o || U.dist(s.x, s.y, o.x, o.y) > 1e-6) touchedSt.add(id); if (!o) res.changes.add.push('新增虚拟节点'); continue; }
      const c = city.cellAt(s.x, s.y);
      let newSite = false;       // 需要按新站计费（拆迁等）
      let relocated = false;     // 位置或建设方式有变化：始终检查选址与站距（与是否收费无关）
      // 天地换乘：各线路站台层；新增的站台层按该建设方式车站造价的 levelFactor 计费（共用站厅与出入口）
      const dl = s.lv ? M.stationLevels(draft, id) : [s.type], ol = o ? (o.lv ? M.stationLevels(off, id) : [o.type]) : [];
      const designChanged=CM.StationDesign && (s.design||o?.design||s.finish||o?.finish||s.decor||o?.decor||s.renov||o?.renov) && CM.StationDesign.changed(s,o);
      const movedDesign=(s.design||s.finish) && (s.x!==o?.x || s.y!==o?.y);
      if (designChanged || (movedDesign && CM.StationDesign)) {
        // 旧站只改外观，沿用原有通行和选址；摆件改变仍校验落点。
        const structure=movedDesign||!o||JSON.stringify(M.opsDesign(s.design))!==JSON.stringify(M.opsDesign(o.design));
        const objects=(s.design||s.finish)?.decor;
        const problem = structure ? CM.StationDesign.issueAt(city,s) :
          objects && JSON.stringify(objects)!==JSON.stringify((o.design||o.finish)?.decor) &&
          CM.StationDesign.siteIssue(city,s,{exits:[],platforms:[],decor:objects});
        if(problem) conflict({type:'site',kind:'station',ref:id,x:s.x,y:s.y,msg:'车站「'+s.name+'」'+problem,how:'打开设计车站，调整楼层、设施或出入口。'});
        if(designChanged){
          res.changes.mod.push(CM.StationDesign.summary(s));
          if(structure){
            item(o?'upgrade':'construction','车站结构与设施 '+s.name,CM.StationDesign.cost(s,o,year,draft,off)*stationK(s),id);
            for(const lid of M.stationLines(draft,id))res.affectedLines.add(lid);
          }
        }
      }
      const lvf = CFG.metro.levelFactor || 0.6, levelsTxt = dl.length > 1 ? '·' + M.levelsText(dl) + '（天地换乘）' : '·' + CFG.metro.typeName[s.type];
      if (!o) {
        res.changes.add.push('新建车站「' + s.name + '」（' + CFG.metro.sizeName[s.size] + '站厅·' + M.platCars(draft, id) + ' 节站台·' + M.pfName[M.platForm(s)] + levelsTxt + '）');
        item('construction', '新建车站 ' + s.name, M.stationCostOf(s, s.type, year) * stationK(s), id);
        if (c >= 0 && city.regions[city.region[c]].scenic) item('construction', '风景区环境保护费 · 车站 ' + s.name, M.envStationFee(s.type, s.size, year), id);
        { const hf = M.heritageStationFee(city, s.x, s.y, s.type, s.size, year); if (hf > 0) item('construction', (city.heritage[c] === 2 ? '古建保护费 · 车站 ' : '历史城区保护费 · 车站 ') + s.name, hf, id); }
        newSite = true;
      } else {
        const moved = U.dist(s.x, s.y, o.x, o.y) * CFG.CELL_M;
        // 免费微调按“上次付费选址”累计计算，避免多次小幅移动绕过搬迁费用
        const site = o.site ? { x: o.site[0], y: o.site[1] } : o;
        const fromSite = U.dist(s.x, s.y, site.x, site.y) * CFG.CELL_M;
        relocated = moved > 0.5 || s.type !== o.type;
        if (s.type !== o.type && ol.indexOf(s.type) >= 0) {
          // 原有的另一层站台成为主站台（例如原主站台的线路已拆除），不按改建计费
          res.changes.mod.push('车站「' + s.name + '」以原有' + CFG.metro.typeName[s.type] + '站台为主站台');
        } else if (s.type !== o.type) {
          res.changes.mod.push('车站「' + s.name + '」改建为' + CFG.metro.typeName[s.type]);
          item('construction', '改建车站 ' + s.name + '（' + CFG.metro.typeName[s.type] + '）', M.stationCostOf(s, s.type, year) * stationK(s), id);
          newSite = true;
        } else if (moved > 0.5 && fromSite > C.freeMoveM) {
          res.changes.mod.push('车站「' + s.name + '」搬迁 ' + Math.round(fromSite) + ' m' + (Math.abs(fromSite - moved) > 5 ? '（自原选址累计）' : ''));
          item('relocation', '搬迁车站 ' + s.name + '（' + Math.round(fromSite) + ' m）', M.stationCostOf(s, s.type, year) * C.relocationFactor * stationK(s), id);
          newSite = true;
        } else if (moved > 1) {
          res.changes.mod.push('车站「' + s.name + '」微调位置 ' + Math.round(moved) + ' m（免费' + (Math.abs(fromSite - moved) > 5 ? '，距原选址 ' + Math.round(fromSite) + ' m' : '') + '）');
        }
        // 拆除主站台后，接替的既有站台只按自身规格变化计费。
        const previous=CM.StationDesign?.retainedMain?.(s,o);
        const ord = SIZE_RANK, plO = previous?.pl || M.platLen(o), plN = M.platLen(s), pfO = previous?.pf || M.platForm(o), pfN = M.platForm(s);
        // 站厅规模（v3.7 起与站台长度分开计价）：扩站厅按原站台长度算差价
        if (ord[s.size] > ord[o.size] && s.type === o.type) {
          res.changes.mod.push('车站「' + s.name + '」站厅扩为' + CFG.metro.sizeName[s.size]);
          item('upgrade', '扩建站厅 ' + s.name + '（' + CFG.metro.sizeName[o.size] + '→' + CFG.metro.sizeName[s.size] + '）', (M.stationCost(s.type, s.size, year, plO) - M.stationCost(s.type, o.size, year, plO)) * C.upgradeFactor * stationK(s), id);
          // 已有的其他站台层一并扩容
          for (const t of dl) if (t !== s.type && ol.indexOf(t) >= 0) item('upgrade', '扩建' + CFG.metro.typeName[t] + '站台层 ' + s.name, (M.stationCost(t, s.size, year, plO) - M.stationCost(t, o.size, year, plO)) * C.upgradeFactor * lvf * platformK(s, t), id);
        } else if (ord[s.size] < ord[o.size]) {
          res.changes.mod.push('车站「' + s.name + '」站厅缩为' + CFG.metro.sizeName[s.size] + '（不退款）');
        }
        // 站台长度（v3.7）：加长按站台部分的差价，缩短不退款
        if (s.type === o.type && plN !== plO) {
          if (ord[plN] > ord[plO]) {
            res.changes.mod.push('车站「' + s.name + '」站台加长到 ' + M.platCars(draft, id) + ' 节');
            item('upgrade', '加长站台 ' + s.name, (M.stationCost(s.type, s.size, year, plN) - M.stationCost(s.type, s.size, year, plO)) * C.upgradeFactor * stationK(s), id);
            for (const t of dl) if (t !== s.type && ol.indexOf(t) >= 0) item('upgrade', '加长' + CFG.metro.typeName[t] + '站台 ' + s.name, (M.stationCost(t, s.size, year, plN) - M.stationCost(t, s.size, year, plO)) * C.upgradeFactor * lvf * platformK(s, t), id);
          } else res.changes.mod.push('车站「' + s.name + '」站台缩短到 ' + M.platCars(draft, id) + ' 节（不退款）');
          M.stationLines(draft, id).forEach(function (l) { res.affectedLines.add(l); });
        }
        // 站台形式（v3.7）：改造费为车站造价的一成，换成更贵的形式另补差价
        if (s.type === o.type && pfN !== pfO) {
          res.changes.mod.push('车站「' + s.name + '」站台改为' + M.pfName[pfN]);
          const base = M.stationCost(s.type, s.size, year, plN), dk = Math.max(0, M.pfCostK(pfN, s.type) - M.pfCostK(pfO, s.type));
          item('upgrade', '站台改造 ' + s.name + '（' + M.pfName[pfO] + '→' + M.pfName[pfN] + '）', base * (0.1 + dk) * C.upgradeFactor * stationK(s), id);
        }
        if (!M.sameShared(off, draft, id)) {
          res.changes.mod.push(s.xp ? '车站「' + s.name + '」改为双岛同台换乘' : '车站「' + s.name + '」恢复独立站台');
          for (const lid of (s.xp || []).concat(o.xp || [])) if (draft.lines[lid]) res.affectedLines.add(lid);
          if (s.xp && s.type === o.type && pfN === pfO) {
            item('upgrade', '站台改造 ' + s.name, M.stationCost(s.type, s.size, year, plN) * 0.1 * C.upgradeFactor * stationK(s), id);
          }
        }
        if (s.name !== o.name) res.changes.mod.push('车站更名：' + o.name + ' → ' + s.name);
        if (M.platDirsChanged(off, draft, id, true)) {
          res.changes.mod.push('车站「' + s.name + '」调整站台位置'); touchedSt.add(id);
        }
        if (M.platDirsChanged(off, draft, id)) { res.changes.mod.push('车站「' + s.name + '」调整站台方向'); touchedSt.add(id); }
        // 已有站台之间调换线路也属于草案变化，即使车站仍保留相同的站台层集合。
        const oldLines = M.stationLines(off, id);
        for (const lid of M.stationLines(draft, id)) if (oldLines.indexOf(lid) >= 0 && M.platType(s, lid) !== M.platType(o, lid)) {
          res.changes.mod.push('车站「' + s.name + '」的' + draft.lines[lid].name + '改用' + CFG.metro.typeName[M.platType(s, lid)] + '站台');
          touchedSt.add(id); res.affectedLines.add(lid);
        }
      }
      // 新增的站台层（天地换乘）：计费并按该建设方式检查选址
      for (const t of dl) {
        if (t === s.type || ol.indexOf(t) >= 0) continue;
        res.changes.mod.push('车站「' + s.name + '」增设' + CFG.metro.typeName[t] + '站台（天地换乘）');
        item('construction', '增设' + CFG.metro.typeName[t] + '站台 ' + s.name + '（天地换乘）', M.stationCost(t, s.size, year) * lvf * platformK(s, t), id);
        touchedSt.add(id);
        const chk = CM.Fac && CM.Fac.isPortalStation(s) ? { ok: true } : M.checkSite(city, s.x, s.y, t);
        if (!chk.ok) {
          const lid0 = Object.keys(s.lv || {}).find(function (l) { return s.lv[l] === t; });
          conflict({ type: 'site', kind: 'station', ref: id, x: s.x, y: s.y, msg: '车站「' + s.name + '」的' + CFG.metro.typeName[t] + '站台：' + chk.msg, how: chk.how || '把这条线路在本站的站台改为允许的建设方式，或移动车站。',
            fixes: [lid0 ? { label: '改为' + CFG.metro.typeName[s.type] + '站台', op: 'platType', station: id, line: lid0, value: s.type } : null, s.tk ? null : { label: '移动车站', op: 'editStation', station: id }].filter(Boolean) });
        }
      }
      if (!o || U.dist(s.x, s.y, o.x, o.y) > 1e-6 || s.type !== o.type || dl.join() !== ol.join()) touchedSt.add(id);
      // 制式限定的建设方式（v3.6，如新加坡的胶轮轻轨只能高架）：这条线在本站的站台（天地换乘时各线各自的站台层）须是允许的方式
      if (CFG.systems) {
        const lsNow = M.stationLines(draft, id), lsOld = o ? M.stationLines(off, id) : [];
        const chg = !o || relocated || dl.join() !== ol.join() || lsNow.some(function (l) { return lsOld.indexOf(l) < 0; });
        if (chg) for (const lid of lsNow) {
          const AT = M.sysTypes(draft.lines[lid]); if (!AT) continue;
          const pt = (s.lv && s.lv[lid]) || s.type; if (AT.indexOf(pt) >= 0) continue;
          const nm = M.sysOf(draft.lines[lid]).name, solo = lsNow.length === 1;
          conflict({ type: 'sys', kind: 'station', ref: id, x: s.x, y: s.y, msg: '车站「' + s.name + '」：' + nm + '只能建' + AT.map(function (t) { return CFG.metro.typeName[t]; }).join('或') + '站台', how: solo ? '把车站改为' + CFG.metro.typeName[AT[0]] + '站。' : '把' + draft.lines[lid].name + '在本站的站台改为' + CFG.metro.typeName[AT[0]] + '（天地换乘）。',
            fixes: [solo ? { label: '改为' + CFG.metro.typeName[AT[0]] + '站', op: 'stationType', station: id, value: AT[0] } : { label: '改为' + CFG.metro.typeName[AT[0]] + '站台', op: 'platType', station: id, line: lid, value: AT[0] }] });
          break;
        }
      }
      if (newSite) {
        res.siteReset.push(id);
        const df = M.devFactor(city, c);
        const SSt = s.type === 'surface' ? M.stStreetSys(draft, id) : null;   // 有轨电车站（v3.6）
        const fr = CFG.cost.demolishFactor.station[s.type] * 0.35 * (SSt && SSt.stopFoot != null ? SSt.stopFoot : 1);
        if (df > 0 && fr > 0) {
          item('demolition', '车站拆迁 ' + s.name, C.demolishPerCell * df * fr * ci, id);
          res.demolitions.push({ c: c, frac: fr * 0.7 });
        }
        const sd = M.stationDemolition(city, draft, id, year);   // 地面、高架车站另付站台与站房的占地拆迁
        if (sd && sd.cost > 0) { item('demolition', '车站占地拆迁 ' + s.name + '（' + CFG.metro.typeName[s.type] + '站台与站房）', sd.cost, id); for (const d of sd.cells) res.demolitions.push(d); }
      }
      // 原位改建接管站照常计费，位置和间距沿用原有车站。
      if ((newSite || relocated) && !o?.tk) {
        const adjacent = segsBySt.get(id) || [];
        const split = !o && adjacent.find(q => q.tkSplit && !retainedRail.has(q.id));
        const tkFix = split ? [restoreTrack(split)] : [];
        const rail = adjacent.filter(q => retainedRail.has(q.id) && q.type === s.type);
        const onRail = !o && rail.some(q => rail.some(p => p !== q && p.line === q.line && p.tk === q.tk));
        const chk = CM.Fac && CM.Fac.isPortalStation(s) ? { ok: true } : M.checkSite(city, s.x, s.y, s.type, { onRail: onRail, street: !!M.stStreetSys(draft, id) });   // 地图外设施的接驳口不受选址限制
        if (!chk.ok) {
          const fixes = tkFix.concat({ label: '移动车站', op: 'editStation', station: id }, undoStationSite(off, s, o, false));
          conflict({ type: 'site', kind: 'station', ref: id, x: s.x, y: s.y, msg: '车站「' + s.name + '」：' + chk.msg, how: chk.how || '用「修改」工具把车站拖到允许建设的位置，或删除该车站。', fixes: fixes });
        }
        for (const id2 in draft.stations) {
          if (id2 === id) continue;
          const s2 = draft.stations[id2]; if (M.isVirt(s2)) continue;
          const dm = U.dist(s.x, s.y, s2.x, s2.y) * CFG.CELL_M;
          if (dm + 1e-6 < CFG.metro.minSpacingM) {
            conflict({ type: 'spacing', kind: 'station', ref: id, ref2: id2, x: (s.x + s2.x) / 2, y: (s.y + s2.y) / 2, msg: '车站「' + s.name + '」与「' + s2.name + '」相距仅 ' + Math.round(dm) + ' m（最小 ' + CFG.metro.minSpacingM + ' m）', how: '两座独立车站至少相距 ' + CFG.metro.minSpacingM + ' m。移开车站后可自建换乘通道，也可以直接连接已有车站实现同站换乘。', fixes: tkFix.concat([undoStationSite(off, s, o, true), { label: '移动车站', op: 'editStation', station: id }]) });
            break;
          }
        }
      }
      // 与车站设计共用真实出口、附近步行路口和场内接驳。只复核本次改动的车站。
      if (c >= 0 && touchedSt.has(id) && !CM.Fac?.isPortalStation?.(s)) {
        const access = CM.StationFlow?.stationAccess?.(city,s);
        if (access && !access.street && !access.direct && !access.indoor) warn('车站「' + s.name + '」周边暂无步行道路，覆盖与客流受限（城市发展后会改善）', s.x, s.y, id, 'station');
      }
    }
    for (const id in off.stations) if ((!draft.stations[id] || M.isVirt(draft.stations[id])) && !M.isVirt(off.stations[id])) res.changes.del.push('拆除车站「' + off.stations[id].name + '」');

    // 轨道
    const rampChecks = [],rampNeighbors = new Set();
    function floorMoved(s,sid){
      const a=draft.stations[sid],b=off.stations[sid];
      if(!b||a.v||(!a.design&&!b.design))return false;
      const level=st=>CM.StationDesign?.platform(st,s.line)?.floor??defaultFloor(M.platType(st,s.line));
      return level(a)!==level(b);
    }
    const draftGeom = new Map();   // 线形不在本次评估内变化，半径复核和平交复用首次结果
    const offGeom = {};
    for (const id in off.segments) offGeom[id] = M.segGeom(off, off.segments[id], city);
    // 共线运营：同一条物理轨道只建一次。已建轨道上新增的线路区段不另收建设与拆迁费；
    // 同一草案里新建的共线区段只按编号最小的一段计费
    const coFree = new Map();   // 区段 → 共用其轨道的线路
    const trackKeys = new Map(), railUse = new Map();   // 接管轨道及其共线区段 → 接管铁路
    {
      const byKey = new Map();
      for (const id in draft.segments) { const s = draft.segments[id], k = M.trackKey(s); trackKeys.set(id, k); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(s); }
      eachPhysicalTrack(draft,byKey,function (list) {
        const adopted = list.find(s => s.tk);
        if (adopted) for (const s of list) railUse.set(s.id, s.tk || adopted.tk);
        if (list.length < 2) return;
        const built = list.find(function (s) { const o = off.segments[s.id]; return o && M.trackKey(o) === trackKeys.get(s.id); });
        const payer = built || adopted || list.slice().sort(function (x, y) { return M.idNum(x.id) - M.idNum(y.id); })[0];
        for (const s of list) if (s !== payer && s.line !== payer.line) coFree.set(s.id, draft.lines[payer.line]);
      });
    }
    const groups = new Map();
    const usedBase = new Set();
    // 改了运行速度的线路（v2.5）：全线按新速度的最小半径复核
    const respeed = new Set();
    for (const lid in draft.lines) if (off.lines[lid] && M.lineKmh(off.lines[lid]) !== M.lineKmh(draft.lines[lid])) respeed.add(lid);
    for (const id in draft.segments) {
      const s = draft.segments[id];
      const g = M.segGeom(draft, s, city);
      draftGeom.set(s, g);
      const line = draft.lines[s.line];
      const lname = line ? line.name : '';
      const A = draft.stations[s.a], B = draft.stations[s.b];
      const lbl = lname + ' ' + A.name + '—' + B.name;
      const o = off.segments[id];
      let base = null;
      if (o) base = [id]; else if (s.base) base = s.base.filter(function (b) { return off.segments[b]; });
      if (base && base.length) for (const b of base) usedBase.add(b);
      let full = false;
      const shared = coFree.get(id), shareTxt = shared ? '与 ' + shared.name + ' 共线运营，沿用同一条轨道，不另收建设费' : '';
      const floorEdit=o && o.type===s.type && M.segFloor(s)!==M.segFloor(o);
      if(floorEdit){
        const f=M.segFloor(s);
        if(!shared)res.changes.mod.push('轨道 '+lbl+' 高度改为'+(f?(f<0?'B':'L')+Math.abs(f):'自动'));
        res.affectedLines.add(s.line);
      }
      if (!base || !base.length) { full = true; res.changes.add.push(shared ? '共线运营 ' + lbl + '（' + shareTxt + '）' : '新建轨道 ' + lbl + '（' + U.fmtKm(g.lenM) + '，' + CFG.metro.typeName[s.type] + '）'); res.affectedLines.add(s.line); }
      else {
        // 原轨道可能不止一段（拆除中间站后合并），逐段比较建设方式：全部不同按新建计费；部分不同则对不同的那部分按改建计费
        const diffT = base.filter(function (b) { return off.segments[b].type !== s.type; });
        if (diffT.length === base.length) { full = true; res.changes.mod.push('轨道 ' + lbl + ' 改为' + CFG.metro.typeName[s.type] + (shared ? '（' + shareTxt + '）' : '（按新建计费）')); res.affectedLines.add(s.line); }
        else {
          const key = base.slice().sort().join('+');
          if (!groups.has(key)) groups.set(key, { base: base, segs: [], lbl: lbl, type: s.type, changed: false });
          const gr = groups.get(key);
          gr.segs.push({ s: s, g: g });
          // 车站移动或本线站台方向改变、线形模式（平滑 / 穿点）改变，都会改变区段线形
          const stMoved = function (sid) { const a = draft.stations[sid], b = off.stations[sid]; return !b || (b.v && !a.v) || a.x !== b.x || a.y !== b.y || platMoved(a, b, s.line, o.line) || M.platDirChanged(off, draft, sid, s.line, o.line); };
          const changed = !o || o.a !== s.a || o.b !== s.b || JSON.stringify(o.pts) !== JSON.stringify(s.pts) || (o.curve || '') !== (s.curve || '') || stMoved(s.a) || stMoved(s.b);
          if (changed) { res.affectedLines.add(s.line); touched.add(id); gr.changed = true; }
          // 只改变所属线路（贯通、拆出支线）：不算线形调整，但仍检查相接处的转角与半径
          else if (o && o.line !== s.line) { res.affectedLines.add(s.line); res.affectedLines.add(o.line); touched.add(id); }
          if (diffT.length && shared) { res.changes.mod.push('轨道 ' + lbl + ' 改为' + CFG.metro.typeName[s.type] + '（' + shareTxt + '）'); res.affectedLines.add(s.line); touched.add(id); gr.changed = true; gr.retyped = true; }
          else if (diffT.length) {
            const pg = { jur: g.jur, lenM: 0, waterM: 0, hillM: 0, protM: 0, railS: 0, railV: 0, herM: 0, guardM: 0 }, from = new Set();
            for (const b of diffT) { const og = offGeom[b]; pg.lenM += og.lenM; pg.waterM += og.waterM; pg.hillM += og.hillM; pg.protM += og.protM; pg.herM += og.herM || 0; pg.guardM += og.guardM || 0; pg.railS += og.railS || 0; pg.railV += og.railV || 0; from.add(CFG.metro.typeName[off.segments[b].type]); }
            res.changes.mod.push('轨道 ' + lbl + ' 中原为' + Array.from(from).join('、') + '的 ' + U.fmtKm(pg.lenM) + ' 改为' + CFG.metro.typeName[s.type] + '（按新建计费）');
            item('construction', '改建轨道 ' + lbl + '（' + U.fmtKm(pg.lenM) + ' 改为' + CFG.metro.typeName[s.type] + '）', M.trackCost(pg, s.type, year, trK(s, s.type)), id);
            const dm = M.trackDemolition(city, g, s.type, year, U.clamp(pg.lenM / Math.max(1, g.lenM), 0, 1), M.sysStreet(line));
            item('demolition', '沿线拆迁 ' + lbl, dm.cost, id);
            res.demolitions.push.apply(res.demolitions, dm.cells);
            res.affectedLines.add(s.line); touched.add(id); gr.changed = true; gr.retyped = true;
          }
        }
      }
      if (full) { touched.add(id); res.paidLen[id] = g.lenM; }
      if (full && !shared) {
        const rn = M.railCrossN(g, s.type);
        item('construction', (base && base.length ? '改建轨道 ' : '新建轨道 ') + lbl + '（' + U.fmtKm(g.lenM) + (g.waterM > 1 ? '，' + (s.type === 'underground' ? '越江隧道 ' : '跨江桥梁 ') + U.fmtKm(g.waterM) : '') + (rn ? '，' + (s.type === 'underground' ? '下穿' : '上跨') + '铁路 ' + rn + ' 处' : '') + '）', M.trackCost(g, s.type, year, trK(s, s.type)), id);
        const dm = M.trackDemolition(city, g, s.type, year, undefined, M.sysStreet(line));
        item('demolition', '沿线拆迁 ' + lbl, dm.cost, id);
        res.demolitions.push.apply(res.demolitions, dm.cells);
        if (g.hillM > 1) item('construction', '风景区环境保护费 · ' + lbl + '（景区内 ' + U.fmtKm(g.hillM) + '）', M.envTrackFee(g, s.type, year), id);
        const gd = M.speedGrade(line);
        if (gd.track > 0) item('construction', '高速线路附加（' + gd.kmh + ' km/h）· ' + lbl, g.lenM / 1000 * C.trackPerKm[s.type] * gd.track * ci, id);
      }
      // 只复查线位或建设方式实际改变的轨道；共线使用和纯线路归属调整保留原选址。
      const oldPath = offGeom[id]?.pts;
      const reversed = o && o.a === s.b && o.b === s.a;
      const changedPath = oldPath && g.pts !== oldPath && (g.pts.length !== oldPath.length || g.pts.some(function (p, i) {
        const q = oldPath[reversed ? oldPath.length - 1 - i : i];
        return U.dist(p[0], p[1], q[0], q[1]) > 1e-6;
      }));
      // 共线区段共用同一条物理轨道，已计费的一段负责校验施工影响。
      const site = !shared && !retainedRail.has(id) && (!o || o.type !== s.type || changedPath);
      if (site) siteWork.add(id);
      const toUnder = { label: '改为地下（隧道）', op: 'segType', seg: id, value: 'underground' };
      const editSeg = { label: '调整线形', op: 'editSeg', seg: id };
      // 原来地面或高架穿过的保护范围可沿用。原为隧道的范围仍按地面工程检查。
      const tkFix = s.tk && !retainedRail.has(id) ? [restoreTrack(s)] : [];
      let oldHill = 0, oldHeritage = 0, oldLandmark = 0, oldAirport = 0;
      const oldLocked = new Set();
      if (site && s.tk) for (const b of base || []) {
        const old = off.segments[b], og = offGeom[b];
        if (old.tk !== s.tk) continue;
        for (const region of og.locked) oldLocked.add(region.name);
        if (old.type === 'underground') continue;
        oldHill += og.hillM; oldHeritage += og.herM + og.guardM;
        oldLandmark += og.protM; oldAirport += og.airM;
      }
      // 60 m 容差只用于已占用的保护范围，首次进入仍按普通施工阈值判断。
      const addsImpact = (length, old) => length > (old > 1 ? old + 60 : 1);
      if (site && g.outside) conflict({ type: 'outside', kind: 'seg', ref: id, x: A.x, y: A.y, msg: lbl + '：超出地图范围', how: '把转弯点或车站移回地图内。', fixes: tkFix.concat(editSeg) });
      if (site && addsImpact(g.hillM, oldHill) && s.type !== 'underground') conflict({ type: 'hill', kind: 'seg', ref: id, x: g.hillHit[0], y: g.hillHit[1], msg: lbl + '：穿过' + g.hillHit[2] + '，风景区禁止地面/高架轨道', how: oldHill > 1 ? '接管铁路原线位经过的风景区照旧可以通过，只是改线后多出了风景区里的一段。恢复接管原状、调整线形回到原线位附近，或把这段改为地下。' : '风景区内只能以隧道穿越。把这段轨道改为地下即可（会增加山体隧道费用），或调整线形绕开。', fixes: tkFix.concat(toUnder, editSeg) });
      const allowT = M.sysTypes(line);
      if (site && allowT && !allowT.includes(s.type)) {
        const name = CFG.metro.typeName[allowT[0]];
        conflict({ type: 'sys', kind: 'seg', ref: id, x: (A.x + B.x) / 2, y: (A.y + B.y) / 2,
          msg: lbl + '：' + M.sysOf(line).name + '只能建' + name + '轨道', how: '把这段轨道改为' + name + '。',
          fixes: [{ label: '改为' + name, op: 'segType', seg: id, value: allowT[0] }] });
      }
      const streetRun = s.type === 'surface' && M.sysStreet(line) != null && g.offStreetHeritageM <= 1;
      if (site && !streetRun && (oldHeritage > 1 ? addsImpact(g.herM + g.guardM, oldHeritage) : g.herM > 1 || g.guardM > 1) && s.type !== 'underground' && g.herHit) conflict({ type: 'protected', kind: 'seg', ref: id, x: g.herHit[0], y: g.herHit[1], msg: g.herHit[3] === 2 ? lbl + '：地面/高架轨道将穿过「' + g.herHit[2] + '」，这里只能走地下' : lbl + '：地面/高架轨道将穿过历史城区「' + g.herHit[2] + '」，这里只能走地下', how: g.herHit[3] === 2 ? '改为地下线，或绕开保护范围。' : '改为地下线，或绕开历史城区。', fixes: s.tk ? tkFix.concat(toUnder, editSeg) : undefined });
      if (site && addsImpact(g.protM, oldLandmark) && s.type !== 'underground') conflict({ type: 'protected', kind: 'seg', ref: id, x: g.protHit[0], y: g.protHit[1], msg: lbl + '：地面/高架轨道将穿过受保护建筑「' + g.protNames.join('、') + '」', how: '历史建筑和重要地标不能拆除。改为地下从下方穿越（需加固费用），或调整线形绕开。', fixes: tkFix.concat(toUnder, editSeg) });
      // 通往地图外设施接驳口的区段（机场线等）可以穿过尚未开放的区域（区段上不能设站，车站仍须建在已开放区域）；永久不开放的区域除外
      const pEnd = CM.Fac && (CM.Fac.isPortalStation(A) || CM.Fac.isPortalStation(B));
      if (site) for (const lk of g.locked) if ((!pEnd || lk.open == null) && !oldLocked.has(lk.name)) conflict({ type: 'locked', kind: 'seg', ref: id, x: lk.x, y: lk.y, msg: lbl + '：经过尚未开放的区域「' + lk.name + '」', how: lk.open == null ? '该区域' + U.regionLock(lk) + '，线路不能穿过。用「修改」工具拖动控制点绕开。' : '该区域' + U.regionLock(lk) + '，开放前不能建设。用「修改」工具拖动控制点绕开，或等区域开放后再建。', fixes: s.tk ? tkFix.concat(editSeg) : [editSeg, { label: '删除该区段', op: 'removeSeg', seg: id }] });
      // 运营机场的跑道与航站区只能地下穿越
      if (site && addsImpact(g.airM, oldAirport) && s.type !== 'underground') conflict({ type: 'airport', kind: 'seg', ref: id, x: g.airHit[0], y: g.airHit[1], msg: lbl + '：' + (g.airHit[2] || D.airport?.name || '机场') + '照常运营，范围内不能建地面或高架轨道', how: M.sysId(line) === 'maglev' ? M.airportGuidewayHint(g.airHit[2] || D.airport?.name) : '机场范围内只能以隧道穿越。把这段轨道改为地下，或调整线形绕开机场。', fixes: tkFix.concat(toUnder, editSeg) });
      // 地面铁路（v1.9）：新建或改动的地面轨道不能与运营中的地面铁路平交；既有的交叉保留
      const crossings = site && !s.tk && s.type === 'surface' && g.railS > 0 ? g.railSurf.filter(p => {

        return ![s.a, s.b].some(sid => {
          const station = draft.stations[sid];
          if (!station || U.dist(p[0], p[1], station.x, station.y) * CFG.CELL_M > CFG.metro.platformHalfM + 30) return false;
          // 从接管站接出地面线时，站台范围内的交点属于原铁路走廊。
          return !!station.tk || segsBySt.get(sid)?.some(track => retainedRail.has(track.id));
        });
      }) : [];
      if (crossings.length) {
        const p = crossings[0];
        conflict({ type: 'rail', kind: 'seg', ref: id, x: p[0], y: p[1], msg: lbl + '：地面轨道与铁路平面交叉（' + crossings.length + ' 处）', how: '地铁不能与铁路平交。把这段轨道改为高架（上跨铁路）或地下（下穿铁路），每处交叉会增加相应的跨越费用；也可以调整线形，在铁路的高架段下方通过。', fixes: tkFix.concat({ label: '改为高架', op: 'segType', seg: id, value: 'elevated' }, toUnder, editSeg) });
      }
      if ((touched.has(id) || respeed.has(s.line)) && isFinite(g.minRadiusM)) {
        const R = Math.round(g.minRadiusM), p = g.minRxy || [A.x, A.y], minR = M.minRadius(line), warnR = M.fullSpeedRadius(line) * 0.6, kmhTxt = M.lineKmh(line) !== 80 ? '（' + M.lineKmh(line) + ' km/h 线路）' : '';
        if (R < minR && railUse.has(id)) warn(lbl + '：接管的既有铁路弯道半径约 ' + R + ' m，小于 ' + minR + ' m' + kmhTxt + '，列车在这里限速通过', p[0], p[1], id);
        else if (R < minR) {
          const fixes = [{ label: '自动调顺', op: 'autoFit', seg: id }, editSeg];
          const pts = s.pts || [];
          let nearK = -1, nd = 0.8;
          for (let k = 0; k < pts.length; k++) { const d = U.dist(pts[k][0], pts[k][1], p[0], p[1]); if (d < nd) { nd = d; nearK = k; } }
          if (nearK >= 0) fixes.splice(1, 0, { label: '删除此处转弯点', op: 'removeBend', seg: id, k: nearK });
          conflict({ type: 'radius', kind: 'seg', ref: id, x: p[0], y: p[1], msg: lbl + '：转弯半径约 ' + R + ' m，小于最小半径 ' + minR + ' m' + kmhTxt, how: '点「自动调顺」让系统重新找线形；也可以用「修改」工具拖动区段加转弯点、或在中途放虚拟节点（绘线时 Ctrl+点击）放缓弯道，或拉开车站距离。车站两侧约 ' + CFG.metro.platformHalfM + ' m 必须是直线站台。', fixes: fixes });
        } else if (R < warnR) warn(lbl + '：转弯半径约 ' + R + ' m，列车在弯道处限速约 ' + M.curveKmh(R) + ' km/h 通过（全线最高 ' + M.lineKmh(line) + ' km/h）', p[0], p[1], id);
      }
      // 高度只影响纵断面，不重复计算征地、拆迁或历史建筑冲突。
      if(!shared && (floorEdit||!o||o.type!==s.type)){
        for(const sid of [s.a,s.b])if(draft.stations[sid].v)
          for(const adj of M.segsAt(draft,sid))if(adj.line===s.line&&adj!==s)rampNeighbors.add(adj);
      }
      if(!shared&&(floorEdit||floorMoved(s,s.a)||floorMoved(s,s.b)||
          (!(retainedRail.has(id))&&(touched.has(id)||touchedSt.has(s.a)||touchedSt.has(s.b)))))
        rampChecks.push({s,g,lbl,line,tkFix,editSeg});
    }
    // 改动虚拟点一侧的手动层或建设方式，另一侧的起始高度也会随之变化。
    if(rampNeighbors.size){
      const checked=new Set(rampChecks.map(r=>r.s));
      for(const s of rampNeighbors)if(!checked.has(s)&&!coFree.has(s.id)){
        const line=draft.lines[s.line],lbl=line.name+' '+draft.stations[s.a].name+'—'+draft.stations[s.b].name;
        rampChecks.push({s,g:draftGeom.get(s),lbl,line,tkFix:[],editSeg:{label:'调整线形',op:'editSeg',seg:s.id}});
      }
    }
    if(rampChecks.length){
      const tiers=M.prepareRailProfiles(draft,M.depthTiers(draft),draftGeom);
      const checked=new Set();
      for(const {s,g,lbl,line,tkFix,editSeg} of rampChecks){
        const chain=tiers.profiles.get(s.id), p=chain?.p||singleProfile(draft,s,g,tiers);
        if(p.req<=1||p.req<=p.available+.01||checked.has(p))continue;
        if(chain)checked.add(p);
        const id=s.id, gm=M.sysGrade(line), mid=U.posAt(g.pts,g.cum,g.lenC/2,{});
        const tA=M.endType(draft,s,s.a),tB=M.endType(draft,s,s.b),fixes=tkFix.slice();
        if(M.segFloor(s))fixes.push({label:'恢复自动高度',op:'segFloorAuto',seg:id});
        if(tA===tB && s.type!==tA)fixes.push({label:'改为'+CFG.metro.typeName[tA],op:'segType',seg:id,value:tA});
        const sid=tB!==s.type?s.b:s.a, st=draft.stations[sid];
        if(!st.v && M.platType(st,s.line)!==s.type)
          fixes.push({label:'把「'+st.name+'」本线站台改为'+CFG.metro.typeName[s.type],op:'platType',station:sid,line:s.line,value:s.type});
        if(!st.tk)fixes.push({label:st.v?'移动虚拟节点':'移动车站',op:'editStation',station:sid});
        fixes.push(editSeg);
        const label=q=>q.f==null?'过渡点':q.f?(q.f<0?'B':'L')+Math.abs(q.f):'地面';
        const levels=[label(p.a),label(p.center),label(p.b)].filter((v,i,a)=>!i||v!==a[i-1]).join(' → ');
        conflict({type:'ramp',kind:'seg',ref:id,x:mid.x,y:mid.y,
          msg:lbl+'：'+levels+' 坡道不足（需约 '+Math.round(p.req)+' m，可用 '+Math.max(0,Math.round(p.available))+' m）',
          how:M.sysId(line)==='maglev' && (p.a.f==null || p.b.f==null || tA!==tB) ? '移动虚拟节点或拉长站距，提前切换建设方式，留足坡道长度。' :
            '轨道最大坡度为 '+Math.round(gm*100)+'%。让区间与两端站台同层，或拉长站距。',fixes});
      }
    }
    // 车站前后转角（站台为直线，线路不能在车站处急转）
    segsBySt.forEach(function (list, sid) {
      const byLine = new Map();
      for (const s of list) { if (!byLine.has(s.line)) byLine.set(s.line, []); byLine.get(s.line).push(s); }
      byLine.forEach(function (ls, lid) {
        if (ls.length < 2 || M.isVirt(draft.stations[sid])) return;   // 虚拟节点处的弯道由区段线形与半径检查
        if (!touchedSt.has(sid) && !ls.some(function (s) { return touched.has(s.id); })) return;
        if (ls.every(s => retainedRail.has(s.id))) return;
        const S = draft.stations[sid], P0 = M.platPt(S, lid);   // 按本线的站台点量转向（v4.1）
        const dirs = ls.map(function (s) { const p = M.adjCtrl(draft, s, sid); const dx = p[0] - P0[0], dy = p[1] - P0[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; });
        let worst = 0;
        for (let i = 0; i < ls.length; i++) {
          let best = 180;
          for (let j = 0; j < ls.length; j++) {
            if (i === j) continue;
            const dot = U.clamp(dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1], -1, 1);
            best = Math.min(best, 180 - Math.acos(dot) * 180 / Math.PI);
          }
          worst = Math.max(worst, best);
        }
        const turnMax = ls.every(function (s) { return s.curve === 'arc'; }) ? CFG.metro.maxTurnArcDeg : CFG.metro.maxTurnAtStationDeg;
        if (worst > turnMax) {
          const ln = draft.lines[lid], heading = (ln ? ln.name : '') + ' 在车站「' + S.name + '」前后转向约 ' + Math.round(worst) + '°';
          const railway = railUse.get(ls[0].id);
          if (railway && ls.every(s => railUse.get(s.id) === railway)) {
            warn(heading + '：接管的既有铁路沿用原来的进站线形，列车在这里限速通过', S.x, S.y, sid, 'station');
            return;
          }
          const edited = ls.find(s => s.tk && !retainedRail.has(s.id));
          const fixes = S.tk ? (edited ? [restoreTrack(edited)] : []) : [{ label: '移动车站', op: 'editStation', station: sid }];
          const bend = ls.find(s => !s.tk && touched.has(s.id)) || ls.find(s => s.pts?.length);
          if (bend) fixes.push({ label: '调整线形', op: 'editSeg', seg: bend.id });
          conflict({ type: 'turn', kind: 'station', ref: sid, x: S.x, y: S.y, msg: heading + '（最大 ' + turnMax + '°）', how: S.tk ? '接管的车站不能挪位置：在两侧加转弯点，让线路直行进出车站。' : '站台是一段直线，列车不能在车站处急转。把车站移到转弯之前或之后，或在车站两侧增加转弯点，让线路先直行进出车站再转弯。', fixes: fixes });
        }
      });
    });
    // 地面线路平交
    // 只检查至少一侧施工的地面区段对，按原 a、b 顺序输出冲突。单段修改不再枚举全图区段对。
    const surf = [];
    for (const id in draft.segments) if (draft.segments[id].type === 'surface') surf.push(draft.segments[id]);
    const surfaceWork = surf.map(s => siteWork.has(s.id)), nextWork = new Int32Array(surf.length + 1);
    nextWork[surf.length] = surf.length;
    for (let i = surf.length - 1; i >= 0; --i) nextWork[i] = surfaceWork[i] ? i : nextWork[i + 1];
    for (let a = 0; a < surf.length; a++) for (let b = surfaceWork[a] ? a + 1 : nextWork[a + 1]; b < surf.length; b = surfaceWork[a] ? b + 1 : nextWork[b + 1]) {
      const s1 = surf[a], s2 = surf[b];
      const works = siteWork.has(s1.id) ? s1.id : (siteWork.has(s2.id) ? s2.id : null);
      if (!works || trackKeys.get(s1.id) === trackKeys.get(s2.id)) continue;
      const railway = railUse.get(s1.id);
      if (railway && railUse.get(s2.id) === railway) continue;
      if (CFG.systems) { const y1 = M.sysOf(draft.lines[s1.line]), y2 = M.sysOf(draft.lines[s2.line]); if (y1 && y2 && y1.id === y2.id && y1.level) continue; }   // 有轨电车（v3.6）：同制式的地面轨道可以平面交叉
      const g1 = draftGeom.get(s1), g2 = draftGeom.get(s2);
      const hit = polyCross(g1.pts, g2.pts, 0.3);
      if (!hit) continue;
      const tkFix = draft.segments[works].tk ? [restoreTrack(draft.segments[works])] : [];
      conflict({ type: 'level', kind: 'seg', ref: works, x: hit[0], y: hit[1], msg: '两条地面轨道平面交叉（' + (draft.lines[s1.line] ? draft.lines[s1.line].name : '') + ' 与 ' + (draft.lines[s2.line] ? draft.lines[s2.line].name : '') + '）', how: '地铁不能平面交叉。把其中一段改为高架或地下形成立体交叉，或在交叉处设换乘站。', fixes: tkFix.concat({ label: '改为高架', op: 'segType', seg: works, value: 'elevated' }, { label: '改为地下', op: 'segType', seg: works, value: 'underground' }) });
    }
    // 线形调整：与“已付费长度”比较（旧存档没有记录时按已建长度），免费的小幅调整会累计，
    // 多次小改累计超过免费额度时按累计增加的长度收费（与车站“自上次付费选址累计”的规则一致）
    groups.forEach(function (gr) {
      let baseLen = 0, basePaid = 0, baseWater = 0, baseHill = 0, baseProt = 0, dLen = 0, dWater = 0, dHill = 0, dProt = 0, baseRS = 0, baseRV = 0, dRS = 0, dRV = 0;
      for (const b of gr.base) { const g = offGeom[b], pl = off.segments[b].paidLen; baseLen += g.lenM; basePaid += pl != null ? pl : g.lenM; baseWater += g.waterM; baseHill += g.hillM; baseProt += g.protM; baseRS += g.railS || 0; baseRV += g.railV || 0; }
      for (const x of gr.segs) { dLen += x.g.lenM; dWater += x.g.waterM; dHill += x.g.hillM; dProt += x.g.protM; dRS += x.g.railS || 0; dRV += x.g.railV || 0; }
      if (!gr.retyped && gr.segs.every(x => retainedRail.has(x.s.id))) {
        if (gr.segs.length !== gr.base.length) res.changes.mod.push('接管铁路 ' + gr.lbl + ' 中间插站（沿用原线位，不另收轨道费）');
        for (const x of gr.segs) res.paidLen[x.s.id] = basePaid * x.g.lenM / Math.max(1, dLen);
        return;
      }
      const step = dLen - baseLen, extra = dLen - basePaid;   // 本次变化；自上次付费以来的累计变化
      const shaped = gr.changed || gr.segs.length !== gr.base.length;
      const allShared = gr.segs.every(function (x) { return coFree.has(x.s.id); });   // 共线区段随所用轨道一起调整，费用记在该轨道上
      let charged = false;
      if (shaped || Math.abs(step) > 1) {
        if (allShared) {
          if (gr.changed && !gr.retyped) res.changes.mod.push('调整线形 ' + gr.lbl + '（与 ' + coFree.get(gr.segs[0].s.id).name + ' 共线，随同一条轨道调整）');
        } else if (extra > C.freeLengthM && step > 1) {
          charged = true;
          // 合并计价的轨道可能跨城，按各段长度折算当地造价。
          const localK = CM.Juris?.on() && dLen > 0 ? gr.segs.reduce((v, x) => v + x.g.lenM * CM.Juris.costK(x.g.jur, year), 0) / dLen : 1;
          const pseudo = { lenM: extra, waterM: Math.max(0, dWater - baseWater), hillM: Math.max(0, dHill - baseHill), protM: Math.max(0, dProt - baseProt), railS: Math.max(0, dRS - baseRS), railV: Math.max(0, dRV - baseRV) };
          const acc = Math.abs(extra - step) > 1 ? '（含此前免费调整累计 ' + U.fmtKm(extra - step) + '）' : '';
          res.changes.mod.push('调整线形 ' + gr.lbl + '：增加 ' + U.fmtKm(extra) + acc);
          // 一笔调线费用可能覆盖多段轨道，预算按各段长度分摊，建设账单仍保留一项。
          const trackShares = gr.segs.length > 1 && dLen > 0 ? gr.segs.map(x => [x.s.id, x.g.lenM / dLen]) : null;
          item('construction', '延长/调整轨道 ' + gr.lbl + '（+' + U.fmtKm(extra) + acc + '）', M.trackCost(pseudo, gr.type, year, trK(gr.segs[0].s, gr.type)) * localK, gr.segs[0].s.id, trackShares);
          if (pseudo.hillM > 1) item('construction', '风景区环境保护费 · ' + gr.lbl + '（景区内 +' + U.fmtKm(pseudo.hillM) + '）', M.envTrackFee(pseudo, gr.type, year), gr.segs[0].s.id, trackShares);
          for (const x of gr.segs) {
            const dm = M.trackDemolition(city, x.g, gr.type, year, U.clamp(extra / Math.max(1, dLen), 0, 1), M.sysStreet(draft.lines[x.s.line]));
            item('demolition', '沿线拆迁 ' + gr.lbl, dm.cost, x.s.id);
            res.demolitions.push.apply(res.demolitions, dm.cells);
          }
        } else if (Math.abs(step) > 1) {
          res.changes.mod.push('调整线形 ' + gr.lbl + '（' + (step >= 0 ? '+' : '') + Math.round(step) + ' m' + (Math.abs(extra - step) > 1 ? '，自上次付费累计 ' + (extra >= 0 ? '+' : '') + Math.round(extra) + ' m' : '') + '，累计不超过 ' + C.freeLengthM + ' m 免费）');
        } else if (gr.changed && !gr.retyped) {
          res.changes.mod.push('调整线形 ' + gr.lbl + '（长度基本不变，免费）');
        }
      }
      // 免费的线形调整若新增了跨越铁路的位置，跨越费用照常收取
      if (!charged && !allShared && (dRS > baseRS || dRV > baseRV)) {
        const pc = { railS: Math.max(0, dRS - baseRS), railV: Math.max(0, dRV - baseRV) }, n = M.railCrossN(pc, gr.type);
        if (n > 0) item('construction', '新增跨越铁路 ' + gr.lbl + '（' + n + ' 处）', M.railCrossCost(pc, gr.type) * ci, gr.segs[0].s.id);
      }
      for (const x of gr.segs) res.paidLen[x.s.id] = charged ? x.g.lenM : basePaid * x.g.lenM / Math.max(1, dLen);
    });
    for (const id in off.segments) {
      if (draft.segments[id] || usedBase.has(id)) continue;
      const s = off.segments[id];
      res.changes.del.push('拆除轨道 ' + (off.lines[s.line] ? off.lines[s.line].name : '') + ' ' + off.stations[s.a].name + '—' + off.stations[s.b].name);
      res.affectedLines.add(s.line);
    }
    // 与改动区段相接的既有区段：切线连续会改变其线形，同样检查半径
    for (const id in draft.segments) {
      if (touched.has(id)) continue;
      const s = draft.segments[id];
      const modified = o => o.line === s.line && touched.has(o.id);
      const near = touchedSt.has(s.a) || touchedSt.has(s.b) || segsBySt.get(s.a)?.some(modified) || segsBySt.get(s.b)?.some(modified);
      if (!near) continue;
      const g = draftGeom.get(s);
      if (isFinite(g.minRadiusM) && g.minRadiusM < M.minRadius(draft.lines[s.line])) {
        const p = g.minRxy || [draft.stations[s.a].x, draft.stations[s.a].y];
        const lbl = (draft.lines[s.line] ? draft.lines[s.line].name : '') + ' ' + draft.stations[s.a].name + '—' + draft.stations[s.b].name;
        // 起因（v2.4 玩家反馈）：同线在端点站新建或改动的区段，常见于新加的支线比原线路更顺直，本站的站台直线方向随之转向支线、
        // 既有区段被迫改线。「调整线形」先指向起因区段（以前直接选中受影响的既有区段，看起来像打开了主线），并可一键保持原站台方向
        const ends = [s.a, s.b].sort(function (x, y) { const X = draft.stations[x], Y = draft.stations[y]; return U.dist(X.x, X.y, p[0], p[1]) - U.dist(Y.x, Y.y, p[0], p[1]); });
        let jSt = null, cause = null;
        for (const sid of ends) { const o = (segsBySt.get(sid) || []).find(function (o) { return o.id !== id && o.line === s.line && touched.has(o.id); }); if (o) { jSt = sid; cause = o; break; } }
        const fixes = [];
        let how = '给新区段加转弯点，让它与既有线路走向一致。', msg = '受相邻改动影响';
        if (cause) {
          const J = draft.stations[jSt], os = off.segments[id], fork = (segsBySt.get(jSt) || []).filter(function (o) { return o.line === s.line; }).length >= 3;
          msg = '受相邻区段「' + draft.stations[cause.a].name + '—' + draft.stations[cause.b].name + '」影响';
          if (fork && os && (os.a === jSt || os.b === jSt) && off.stations[jSt] && !(J.pd && J.pd[s.line] != null)) {
            const t = M.stationTangent(off, os, jSt);
            fixes.push({ label: '保持原站台方向', op: 'platDir', station: jSt, line: s.line, value: Math.atan2(t[1], t[0]) });
            how = '新支线比原线路更顺直时，「' + J.name + '」的站台直线方向会转向支线，既有线路因此改线。点「保持原站台方向」锁定原来的方向（支线从站台末端再转出），或调整新区段的走向。';
          }
          fixes.push({ label: '调整新区段线形', op: 'editSeg', seg: cause.id });
        }
        if (railUse.has(id)) {
          warn(lbl + '：' + msg + '，接管的既有铁路弯道半径约 ' + Math.round(g.minRadiusM) + ' m（' + M.minRadius(draft.lines[s.line]) + ' m 以下），列车在这里限速通过', p[0], p[1], id);
          continue;
        }
        fixes.push({ label: '自动调顺', op: 'autoFit', seg: id });
        fixes.push({ label: cause ? '调整本区段线形' : '调整线形', op: 'editSeg', seg: id });
        conflict({ type: 'radius', kind: 'seg', ref: id, x: p[0], y: p[1], msg: lbl + '：' + msg + '，转弯半径降至约 ' + Math.round(g.minRadiusM) + ' m（最小 ' + M.minRadius(draft.lines[s.line]) + ' m）', how: how, fixes: fixes });
      }
    }
    // 线路形态
    for (const lid in draft.lines) {
      const tp = M.lineTopo(draft, lid);
      const line = draft.lines[lid];
      if (CFG.systems && (off.lines[lid] ? M.sysId(off.lines[lid]) !== M.sysId(line) : line.sys && !M.sysOpen(line.sys, year))) {
        const st = draft.stations[tp.stations?.[0]];
        conflict({ type: 'sys', kind: 'line', ref: lid, x: st?.x || 0, y: st?.y || 0, msg: '线路制式尚未开放或与既有线路不符', how: '请按当前年份可用的制式新建线路。', fixes: [] });
      }
      if (tp.topo === 'invalid') {
        const adj = tp.adj;
        let pick = tp.stations[0];
        if (adj) adj.forEach(function (list, sid) { if (list.length >= 3) pick = sid; });
        const s0 = draft.stations[pick];
        const isLoopBranch = tp.reason.indexOf('环线') >= 0;
        const disc = tp.reason.indexOf('不连通') >= 0;
        conflict({
          type: 'topology', kind: 'line', ref: lid, x: s0 ? s0.x : 0, y: s0 ? s0.y : 0, msg: line.name + '：' + tp.reason,
          how: disc ? '这条线路的轨道分成了互不相连的几部分。把它们连接起来，或拆分为不同的线路。' : (isLoopBranch ? '环线上的列车绕圈运行，无法再分出支线。把支线部分拆为一条新线路（可在车站换乘）。' : '同一条线路只支持一处分岔后再汇合。请拆除多余的闭环，或将部分区段设为独立线路。'),
          fixes: disc ? [{ label: '拆分为不同线路', op: 'normalize' }] : (isLoopBranch ? [{ label: '把支线拆为新线路', op: 'splitBranch', line: lid }] : []),
        });
      }
      const ol = off.lines[lid];
      if (!ol) {
        // 由既有轨道组成的新线路：从原线路拆出（支线转为独立线路）
        let from = null;
        for (const id in draft.segments) { const s = draft.segments[id], o = off.segments[id]; if (s.line === lid && o && o.line !== lid && off.lines[o.line]) { from = off.lines[o.line]; break; } }
        if (from) res.changes.mod.push('从 ' + from.name + ' 拆出 ' + line.name + '（拆分线路，不另收建设费）');
        else res.changes.add.push('新线路 ' + line.name);
      }
      else {
        if (ol.name !== line.name || ol.color !== line.color) res.changes.mod.push('线路信息修改：' + line.name);
        // 运行速度：提速按全线长度计改造费（线路、信号与车站通过条件），降速不退款
        if (respeed.has(lid)) {
          const ga = M.speedGrade(ol), gb = M.speedGrade(line);
          res.changes.mod.push(line.name + ' 运行速度 ' + ga.kmh + ' → ' + gb.kmh + ' km/h');
          res.affectedLines.add(lid);
          if (gb.track > ga.track) {
            let km = 0, cost = 0;
            for (const s of M.lineSegs(draft, lid)) { const gm = draftGeom.get(s); km += gm.lenM / 1000; cost += gm.lenM / 1000 * C.trackPerKm[s.type] * (gb.track - ga.track) * ci; }
            item('upgrade', '提速改造 ' + line.name + '（' + U.fmtNum(km, 1) + ' km，' + ga.kmh + ' → ' + gb.kmh + ' km/h）', cost, lid);
          }
        }
        // 仅切换运营方式也要生成可确认、可撤销的草案。
        if (line.shuttleFrom !== ol.shuttleFrom || line.shuttleTo !== ol.shuttleTo) {
          const op = tp.manual ? draft.stations[tp.root].name + ' ↔ ' + draft.stations[tp.leaves[1]].name : M.TOPO_NAME[tp.topo];
          res.changes.mod.push(line.name + ' · ' + op);
          res.affectedLines.add(lid);
        }
        // 支线的运营方向（v2.3）：起点端（主干）与主线方向由玩家指定，只改运营组织，不收费
        if (tp.topo === 'branch') {
          const t0 = M.lineTopo(off, lid);
          if (!tp.joined && t0.topo === 'branch' && (t0.root !== tp.root || (t0.main || null) !== (tp.main || null))) {
            res.changes.mod.push('调整 ' + line.name + ' 的运营方向：起点端「' + draft.stations[tp.root].name + '」' + (tp.main ? '，主线往「' + draft.stations[tp.main].name + '」' : '') + '（不另收建设费）');
            res.affectedLines.add(lid);
          }
        }
      }
    }
    for (const lid in off.lines) {
      if (draft.lines[lid]) continue;
      // 轨道仍在、归入另一条线路：贯通运营（合并线路）
      let into = null;
      for (const id in off.segments) { const o = off.segments[id], s = draft.segments[id]; if (o.line === lid && s && s.line !== lid && draft.lines[s.line]) { into = draft.lines[s.line]; break; } }
      if (into) res.changes.mod.push(off.lines[lid].name + ' 并入 ' + into.name + '（贯通运营，不另收建设费）');
      else res.changes.del.push('线路 ' + off.lines[lid].name + ' 已无轨道，将移除');
    }
    // 孤立车站
    const deg = {};
    for (const id in draft.segments) { const s = draft.segments[id]; deg[s.a] = 1; deg[s.b] = 1; }
    for (const id in draft.stations) if (!deg[id]) warn('车站「' + draft.stations[id].name + '」尚未接入线路，不提供服务', draft.stations[id].x, draft.stations[id].y, id);
    // 双制式（v3.6）：轻轨与重型地铁的车辆、站台和供电不同，不能共用同一条轨道（同一座车站换乘可以）
    if (CFG.systems) {
      const tk = new Map();
      for (const id in draft.segments) { const k = trackKeys.get(id); let a = tk.get(k); if (!a) tk.set(k, a = []); a.push(id); }
      tk.forEach(function (ids) {
        if (ids.length < 2) return;
        const by = new Map(); for (const id of ids) { const L = draft.lines[draft.segments[id].line]; by.set(M.sysId(L), L); }
        if (by.size < 2) return;
        const q = draft.segments[ids[0]], A = draft.stations[q.a], B = draft.stations[q.b]; if (!A || !B) return;
        const parts = Array.from(by.entries()).map(function (e) { return e[1].name + '（' + (CFG.systems[e[0]].name || e[0]) + '）'; });
        conflict({ type: 'sys', kind: 'seg', ref: ids[0], x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, msg: parts.join('与') + '共用「' + A.name + '—' + B.name + '」这段轨道：两种制式不能共线',
          how: '把其中一条线改走另一条轨道，两条线在车站换乘；或者在新建时选同一种制式', fixes: [] });
      });
    }
    // 新建、改建的换乘通道要检查长度和水面；已有通道可照常使用。
    const dL = draft.links || {}, oL = off.links || {};
    for (const id in dL) {
      const L = dL[id], o = oL[id], A = draft.stations[L.a], B = draft.stations[L.b]; if (!A || !B) continue;
      const nm = A.name + '—' + B.name, len = M.linkLenM(draft, L), mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
      const moved = !o || o.a !== L.a || o.b !== L.b || !off.stations[L.a] || !off.stations[L.b] || U.dist(A.x, A.y, off.stations[L.a].x, off.stations[L.a].y) > 1e-6 || U.dist(B.x, B.y, off.stations[L.b].x, off.stations[L.b].y) > 1e-6;
      if (!o) {
        res.changes.add.push('新建换乘通道「' + nm + '」（约 ' + Math.round(len) + ' m' + (L.w === 'wide' ? '，加宽带自动步道' : '') + '）');
        const quote = M.linkQuote(draft, L, city, year);
        item('construction', '换乘通道 ' + nm, quote.base, 'k:' + id);
        if (quote.protection) item('construction', '历史城区保护费 · 换乘通道 ' + nm, quote.protection, 'k:' + id);
      } else if (L.w === 'wide' && o.w !== 'wide') {
        res.changes.mod.push('换乘通道「' + nm + '」加宽并加装自动步道');
        item('upgrade', '加宽换乘通道 ' + nm, (M.linkQuote(draft, L, city, year, 'wide').base - M.linkQuote(draft, L, city, year, 'std').base) * C.upgradeFactor, 'k:' + id);
      } else if (L.w !== 'wide' && o.w === 'wide') res.changes.mod.push('换乘通道「' + nm + '」改回标准宽度（不退款）');
      if (!moved) continue;
      if (o) res.changes.mod.push('换乘通道「' + nm + '」随车站移动改建');
      if (len > CFG.link.maxM + 0.5) conflict({ type: 'link', kind: 'link', ref: 'k:' + id, x: mx, y: my,
        msg: '换乘通道「' + nm + '」约 ' + Math.round(len) + ' m，超过最长 ' + CFG.link.maxM + ' m',
        how: '把两座车站移近，或用线路连接。', fixes: [{ label: '拆除通道', op: 'removeLink', link: id }] });
      const samples = Math.max(2, Math.ceil(len / (CFG.CELL_M * 0.25)));
      let wet = false;
      for (let n = 1; n < samples && !wet; n++) {
        const t = n / samples;
        wet = city.waterDistAt(U.lerp(A.x, B.x, t), U.lerp(A.y, B.y, t)) < -0.12;
      }
      if (wet) conflict({ type: 'link', kind: 'link', ref: 'k:' + id, x: mx, y: my, msg: '换乘通道「' + nm + '」要穿过江河湖海', how: '换乘通道不能穿过宽阔水面；把车站修到同一岸，或用线路连接。', fixes: [{ label: '拆除通道', op: 'removeLink', link: id }] });

      if (!M.stationLines(draft, L.a).length || !M.stationLines(draft, L.b).length) warn('换乘通道「' + nm + '」有一端车站还没接入线路，接通后才能换乘', mx, my, 'k:' + id, 'link');
    }
    for (const id in oL) if (!dL[id]) { const o = oL[id], A = off.stations[o.a], B = off.stations[o.b]; res.changes.del.push('拆除换乘通道「' + (A ? A.name : '') + '—' + (B ? B.name : '') + '」'); }
    res.changed = res.changes.add.length + res.changes.mod.length + res.changes.del.length > 0;
    res.conflicts.forEach(function (c, i) { c.n = i + 1; });
    return res;
  };

  // 两条折线的交点（排除两端 ex 范围内的接触）
  function polyCross(p, q, ex) {
    const bb = function (a) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const t of a) { if (t[0] < x0) x0 = t[0]; if (t[0] > x1) x1 = t[0]; if (t[1] < y0) y0 = t[1]; if (t[1] > y1) y1 = t[1]; } return [x0, y0, x1, y1]; };
    const A = bb(p), B = bb(q);
    if (A[2] < B[0] || B[2] < A[0] || A[3] < B[1] || B[3] < A[1]) return null;
    const ends = [p[0], p[p.length - 1], q[0], q[q.length - 1]];
    for (let i = 0; i + 1 < p.length; i++) {
      for (let j = 0; j + 1 < q.length; j++) {
        const a = p[i], b = p[i + 1], c = q[j], d = q[j + 1];
        if (!U.segIntersect(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) continue;
        const d1x = b[0] - a[0], d1y = b[1] - a[1], d2x = d[0] - c[0], d2y = d[1] - c[1];
        const den = d1x * d2y - d1y * d2x;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((c[0] - a[0]) * d2y - (c[1] - a[1]) * d2x) / den;
        const x = a[0] + d1x * t, y = a[1] + d1y * t;
        if (ends.some(function (e) { return U.dist(e[0], e[1], x, y) < ex; })) continue;
        return [x, y];
      }
    }
    return null;
  }

  // 环线带支线：保留环，把其余区段拆为新线路
  M.splitBranch = function (net, lid) {
    if (M.lineTopo(net,lid).joined) return { error:'请先拆除一侧支路，再拆分线路' };
    const segs = M.lineSegs(net, lid);
    const deg = new Map();
    for (const s of segs) { deg.set(s.a, (deg.get(s.a) || 0) + 1); deg.set(s.b, (deg.get(s.b) || 0) + 1); }
    const alive = new Set(segs.map(function (s) { return s.id; }));
    let changed = true;
    while (changed) {
      changed = false;
      for (const s of segs) {
        if (!alive.has(s.id)) continue;
        if (deg.get(s.a) === 1 || deg.get(s.b) === 1) { alive.delete(s.id); deg.set(s.a, deg.get(s.a) - 1); deg.set(s.b, deg.get(s.b) - 1); changed = true; }
      }
    }
    const rest = segs.filter(function (s) { return !alive.has(s.id); });
    if (!rest.length) return { error: '没有可拆出的支线' };
    const nl = M.newLine(net, net.lines[lid].name + '支线'); keepSpeed(net, lid, nl);
    for (const s of rest) s.line = nl;
    M.moveLevels(net, lid, nl, rest);
    const notes = M.normalizeLines(net);
    return { line: nl, notes: notes };
  };
  // ---------------- 贯通运营与支线（v2.1 玩家反馈） ----------------
  // 两条线路的共同车站
  M.sharedStations = function (net, a, b) {
    const sa = new Set(); for (const s of M.lineSegs(net, a)) { sa.add(s.a); sa.add(s.b); }
    const out = new Set(); for (const s of M.lineSegs(net, b)) { if (sa.has(s.a)) out.add(s.a); if (sa.has(s.b)) out.add(s.b); }
    return M.sortIds(Array.from(out));
  };
  // 贯通运营：把 other 的全部区段并入 keep，保留 keep 的名称与颜色，不改动轨道几何、不另收建设费。
  // 两线在同两站之间各有一段轨道时，合并后的线路只能保留一段（keep 的），另一段按拆除处理
  M.mergeLines = function (net, keep, other) {
    const A = net.lines[keep], B = net.lines[other];
    if (!A || !B || keep === other) return { error: '请选择两条不同的线路' };
    if (M.sysId(A) !== M.sysId(B)) return { error: '不同制式的线路不能贯通，可以在同一座车站换乘' };
    const shared = M.sharedStations(net, keep, other);
    if (!shared.length) return { error: A.name + ' 与 ' + B.name + ' 没有共同车站：先把其中一条线延长到另一条线的车站（通常是终点站），再贯通' };
    const notes = [];
    for (const s of M.lineSegs(net, other)) {
      if (M.findSeg(net, keep, s.a, s.b)) { notes.push(net.stations[s.a].name + '—' + net.stations[s.b].name + ' 两线各有一段轨道，合并后保留 ' + A.name + ' 的轨道，' + B.name + ' 的这段轨道拆除'); delete net.segments[s.id]; }
      else s.line = keep;
    }
    M.moveLevels(net, other, keep, null, new Set(shared));
    if (B.branchNames) A.branchNames = Object.assign({}, B.branchNames, A.branchNames || {});
    delete net.lines[other];
    const tp = M.lineTopo(net, keep);
    if (tp.topo === 'invalid') return { error: '合并后' + A.name + '「' + tp.reason + '」，不能这样贯通' };
    return { topo: tp.topo, shared: shared, notes: notes, name: A.name, other: B.name };
  };
  // 在车站拆开线路（v2.1 第二轮）：去掉该站后线路分成几段，含起点的一段保留原线路，其余各段成为新线路，都在该站换乘。
  // 只改变运营组织，不改动轨道；拆开后可再贯通合并回去
  M.splitLineAt = function (net, lid, sid) {
    const tp = M.lineTopo(net, lid), L = net.lines[lid];
    if (!L || tp.topo === 'empty') return { error: '线路不存在' };
    if (tp.joined) return { error:'请先拆除一侧支路，再拆分线路' };
    if (tp.topo === 'loop') return { error: '环线不能在车站拆开' };
    if (tp.topo === 'invalid') return { error: L.name + '形态无效，不能拆开' };
    const adj = tp.adj.get(sid);
    if (!adj || adj.length < 2) return { error: '请选择本线的中间车站，端点站不用拆开' };
    const groups = adj.map(function (e0) {
      const segs = [e0.seg], seen = new Set([sid, e0.other]), q = [e0.other];
      while (q.length) { const s = q.pop(); for (const e of tp.adj.get(s)) if (!seen.has(e.other)) { seen.add(e.other); segs.push(e.seg); q.push(e.other); } else if (segs.indexOf(e.seg) < 0 && e.other !== sid) segs.push(e.seg); }
      return { segs: segs, stations: seen };
    });
    let keep = groups.findIndex(function (gr) { return L.root && L.root !== sid && gr.stations.has(L.root); });
    if (keep < 0) keep = groups.reduce(function (a, gr, i) { return gr.segs.length > groups[a].segs.length ? i : a; }, 0);
    const made = [];
    groups.forEach(function (gr, i) {
      if (i === keep) return;
      const nl = M.newLine(net); keepSpeed(net, lid, nl);
      for (const s of gr.segs) s.line = nl;
      net.lines[nl].root = sid;
      M.moveLevels(net, lid, nl, gr.segs);
      made.push(nl);
    });
    if (L.root === sid) L.root = null;
    if (L.branchNames) for (const k of Object.keys(L.branchNames)) if (!groups[keep].stations.has(k)) delete L.branchNames[k];
    M.normalizeLevels(net);
    return { lines: made, station: sid };
  };
  // 支线转为独立线路（支线转正线）：从所选端点站沿线走到分岔站，这一段改属新线路，新线路在分岔站与原线换乘
  M.detachBranch = function (net, lid, leaf, name) {
    const tp = M.lineTopo(net, lid), L = net.lines[lid];
    if (!L || tp.topo !== 'branch') return { error: '只有带支线的线路可以拆出支线' };
    if (tp.joined) return { error:'请先拆除一侧支路，再拆分线路' };
    if (tp.leaves.indexOf(leaf) < 0) return { error: '请选择支线的端点站' };
    const moved = []; let cur = leaf, prev = null;
    while (tp.adj.get(cur).length < 3) {
      const e = tp.adj.get(cur).find(function (x) { return x.seg !== prev; });
      if (!e) return { error: '没有找到分岔站' };
      moved.push(e.seg); prev = e.seg; cur = e.other;
    }
    const nl = M.newLine(net, name || (L.name + '支线')); keepSpeed(net, lid, nl);
    for (const s of moved) s.line = nl;
    net.lines[nl].root = cur;
    if (L.root && L.root !== cur && moved.some(function (s) { return s.a === L.root || s.b === L.root; })) L.root = null;
    if (L.branchNames && L.branchNames[leaf]) { if (!name) net.lines[nl].name = L.name + L.branchNames[leaf]; delete L.branchNames[leaf]; }
    M.moveLevels(net, lid, nl, moved);
    return { line: nl, junction: cur, n: moved.length };
  };
  // 已建车站锁定站台方向（v2.6.1）：在既有车站接新区段时，本线站台保持原来的方向，新线从站台末端再转出，既有线路不会被带歪
  M.lockPlatform = function (net, off, sid, lid) {
    const s = net.stations[sid]; if (!s || !off.stations[sid] || (s.pd && s.pd[lid] != null)) return;
    let os = null; for (const id in off.segments) { const o = off.segments[id]; if (o.line === lid && (o.a === sid || o.b === sid)) { os = o; break; } }
    if (!os) return;
    const t = M.stationTangent(off, os, sid);
    M.setPlatformDir(net, sid, lid, Math.atan2(t[1], t[0]));
  };
  // 一键调顺（v2.6.1）：依次尝试 ①改用圆弧线形 ②去掉转弯点 ③加一个转弯点 ④转动还没建成的车站的站台方向；都放不下时恢复原样并说明原因
  M.autoFit = function (net, segId, city, off) {
    const s = net.segments[segId]; if (!s || !city) return { error: '区段已不存在' };
    const L0 = net.lines[s.line], minR = M.minRadius(L0), need = minR * 1.02, co = M.coTrackSegs(net, s), oldCurve = s.curve, oldPts = s.pts;
    const rad = function (x) { const r = M.segGeom(net, x, city).minRadiusM; return isFinite(r) ? r : 1e9; };
    const done = function (text) { M.syncCoTrack(net, s, co); return { notes: [text] }; };
    s.curve = 'arc';
    if (rad(s) >= need) return done('已改用圆弧线形，最小半径约 ' + Math.round(rad(s)) + ' m');
    const A = net.stations[s.a], B = net.stations[s.b], Lc = U.dist(A.x, A.y, B.x, B.y) || 1, nx = -(B.y - A.y) / Lc, ny = (B.x - A.x) / Lc;
    if ((oldPts || []).length) { s.pts = []; if (rad(s) >= need) return done('已去掉转弯点并改用圆弧线形，最小半径约 ' + Math.round(rad(s)) + ' m'); }
    let best = null;
    for (const f of [0.04, 0.08, 0.12, 0.18, 0.25, 0.33, 0.42]) { for (const sg of [1, -1]) for (const t of [0.5, 0.35, 0.65, 0.22, 0.78]) {
      const p = [A.x + (B.x - A.x) * t + nx * Lc * f * sg, A.y + (B.y - A.y) * t + ny * Lc * f * sg];
      if (city.cellAt(p[0], p[1]) < 0) continue;
      s.pts = [p]; const r = rad(s);
      if (r >= need && (!best || r > best.r)) best = { p: p, r: r };
    } if (best) break; }
    if (best) { s.pts = [best.p]; return done('已加一个转弯点并改用圆弧线形，最小半径约 ' + Math.round(best.r) + ' m'); }
    // 转动还没建成的车站的站台方向（已建车站不动）；相邻区段也要满足半径
    s.pts = [];
    for (const sid of [s.a, s.b]) {
      const st = net.stations[sid]; if ((off && off.stations[sid]) || (st.pd && st.pd[s.line] != null)) continue;
      const t = M.stationTangent(net, s, sid), a0 = Math.atan2(t[1], t[0]), near = []; for (const id in net.segments) { const o = net.segments[id]; if (o !== s && o.line === s.line && (o.a === sid || o.b === sid)) near.push(o); }
      for (const da of [10, -10, 20, -20, 30, -30, 45, -45]) {
        M.setPlatformDir(net, sid, s.line, a0 + da * Math.PI / 180);
        if (rad(s) >= need && near.every(function (o) { return rad(o) >= M.minRadius(L0); })) return done('已调整「' + st.name + '」的站台方向并改用圆弧线形，最小半径约 ' + Math.round(rad(s)) + ' m');
      }
      M.setPlatformDir(net, sid, s.line, null);
    }
    if (oldCurve) s.curve = oldCurve; else delete s.curve;
    s.pts = oldPts;
    return { error: '这段轨道太短或转角太大，放不下半径 ' + minR + ' m 的弯道。请拉开站距或把车站移出弯道。' };
  };
  // 执行一键修复（在草案中）
  M.applyFix = function (net, fix, off = CM.game?.net) {
    switch (fix.op) {
      case 'segFloorAuto': M.setSegFloor(net,fix.seg,0); return {};
      case 'segType': { const s = net.segments[fix.seg]; if (s) { const co = M.coTrackSegs(net, s); s.type = fix.value; delete s.floor; M.syncCoTrack(net, s, co); } return {}; }
      // 恢复已确认的线位，或恢复本次插站时记录的分段线位。共线轨道一起恢复。
      case 'restoreTk': {
        const s = net.segments[fix.seg];
        if (!s?.tk || !off) return { error: '无法自动处理' };
        const o = off.segments[s.id];
        const same = o?.tk === s.tk && o.a === s.a && o.b === s.b;
        const split = !same && s.tkSplit;
        const parent = split && (s.base || []).map(id => off.segments[id]).find(q => q?.tk === s.tk);
        const saved = same ? railAlignment(off, o) : parent && split.alignment;
        if (!saved) return { error: '找不到这段轨道接管时的线位：请用「撤销」退回改动' };
        const [a, b, ax, ay, bx, by, pts, curve, dirA, dirB] = JSON.parse(saved);
        if (s.a !== a || s.b !== b) return { error: '找不到这段轨道接管时的线位：请用「撤销」退回改动' };
        const co = M.coTrackSegs(net, s);
        s.pts = pts;
        s.type = same ? o.type : (split.type || parent.type);
        assignFloor(s,M.segFloor(same?o:parent));
        if (curve) s.curve = curve; else delete s.curve;
        for (const [sid, x, y, dir] of [[a, ax, ay, dirA], [b, bx, by, dirB]]) {
          const st = net.stations[sid];
          if (!st.tk && (same || !off.stations[sid])) { st.x = x; st.y = y; }
          M.setPlatformDir(net, sid, s.line, dir);
        }
        M.syncCoTrack(net, s, co);
        return {};
      }
      case 'stationType': if (net.stations[fix.station]) net.stations[fix.station].type = fix.value; return {};
      case 'platType': M.setPlatform(net, fix.station, fix.line, fix.value); return {};
      case 'restoreNode': {
        const sid = fix.station, old = off?.stations[sid], s = M.realStation(net, sid);
        if (!M.isVirt(old) || !s) return { error: '节点已变化，请重新检查建设草案' };
        net.stations[sid] = { ...M.clone(old), x: s.x, y: s.y };
        M.pruneLinks(net);
        M.pruneServices(net);
        return {};
      }
      case 'removeStation': return { notes: M.removeStation(net, fix.station) };
      case 'removeSeg': return { notes: M.removeSegment(net, fix.seg) };
      case 'removeLink': M.removeLink(net, fix.link); return {};   // 换乘通道（v3.7）
      case 'removeBend': { const s = net.segments[fix.seg]; if (s && s.pts && s.pts[fix.k]) { const co = M.coTrackSegs(net, s); s.pts.splice(fix.k, 1); M.syncCoTrack(net, s, co); } return {}; }
      // 按冲突建议（M.conflictGuide）移动转弯点或车站
      case 'moveBend': { const s = net.segments[fix.seg]; if (s && s.pts && s.pts[fix.k]) { const co = M.coTrackSegs(net, s); s.pts[fix.k] = [fix.to[0], fix.to[1]]; M.syncCoTrack(net, s, co); } return {}; }
      case 'moveStation': { const s = net.stations[fix.station]; if (s) { s.x = fix.to[0]; s.y = fix.to[1]; } return {}; }
      case 'platDir': M.setPlatformDir(net, fix.station, fix.line, fix.value); return {};
      case 'autoFit': return M.autoFit(net, fix.seg, CM.game && CM.game.city, CM.game && CM.game.net);
      case 'splitBranch': return M.splitBranch(net, fix.line);
      case 'normalize': return { notes: M.normalizeLines(net) };
      default: return { error: '无法自动处理' };
    }
  };

  // ---------------- 冲突的定位与调整建议（v2.3） ----------------
  // 不只说「低于 250 米」：找出出问题的那一小段轨道（stretch，世界坐标折线，可多段），弯道另给当前与所需的转弯圆（circle），
  // 并实际试算控制点或车站该往哪边、移多远才能满足规则（arrow + 一键 fix）。结果按草案版本由调用方缓存
  const KK = Math.max(1, Math.round(0.24 / STEP));
  function circum(p0, p1, p2) {
    const ax = p0[0], ay = p0[1], bx = p1[0], by = p1[1], cx = p2[0], cy = p2[1], d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-12) return null;
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    return { c: [ux, uy], r: Math.hypot(ax - ux, ay - uy) };
  }
  // 连续满足 test(中点, 序号) 的采样段 → 折线列表
  function runs(pts, test) {
    const out = []; let cur = null;
    for (let i = 0; i + 1 < pts.length; i++) {
      const m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
      if (test(m, i)) { if (!cur) { cur = [pts[i]]; out.push(cur); } cur.push(pts[i + 1]); } else cur = null;
    }
    return out;
  }
  // 弯道过急的轨道段（半径小于最小值的连续采样）与最急处的转弯圆；拖动控制点时实时显示也用它
  M.tightStretch = function (g, minRm) {
    const R0 = (minRm || CFG.metro.minRadiusM) / CFG.CELL_M, pts = g.pts, tight = new Uint8Array(pts.length);
    for (let i = KK; i + KK < pts.length; i++) { const c = circum(pts[i - KK], pts[i], pts[i + KK]); if (c && c.r < R0) for (let j = i - KK; j <= i + KK; j++) tight[j] = 1; }
    const i0 = g.minRi, c = i0 >= KK && i0 + KK < pts.length ? circum(pts[i0 - KK], pts[i0], pts[i0 + KK]) : null;
    return { stretch: runs(pts, function (m, i) { return tight[i] && tight[i + 1]; }), circle: c ? { c: c.c, r: c.r, need: R0, at: pts[i0] } : null };
  };
  function radiusGuide(net, s, g, city, quick) {
    const minR = M.minRadius(net.lines[s.line]), t0 = M.tightStretch(g, minR), out = { stretch: t0.stretch, circle: t0.circle, arrow: null, text: '' };
    if (quick) return out;
    const pts = g.pts, tp = g.minRxy || pts[g.minRi] || pts[0], up = s.pts || [];
    const ctrl = M.userControl(net, s);
    let k = -1, kd = 1.2;
    for (let q = 0; q < up.length; q++) { const d = U.dist(up[q][0], up[q][1], tp[0], tp[1]); if (d < kd) { kd = d; k = q; } }
    const A = net.stations[s.a], B = net.stations[s.b];
    if (k < 0) {
      const nearSt = U.dist(tp[0], tp[1], A.x, A.y) < U.dist(tp[0], tp[1], B.x, B.y) ? A : B;
      out.text = '弯道紧挨「' + nearSt.name + '」的站台端：车站两侧约 ' + CFG.metro.platformHalfM + ' m 必须是直线，可以在区间中部 Shift+点击加一个转弯点，让线路先直行出站再转弯，或拉开两站距离。';
      return out;
    }
    // 试算：把第 k 个转弯点分别朝弯道内侧（相邻控制点连线的中点）与外侧移动，找最小的满足距离
    const prev = ctrl[k], next = ctrl[k + 2], P = up[k], mid = [(prev[0] + next[0]) / 2, (prev[1] + next[1]) / 2];
    let dx = mid[0] - P[0], dy = mid[1] - P[1], L = Math.hypot(dx, dy);
    if (L < 1e-6) { dx = -(next[1] - prev[1]); dy = next[0] - prev[0]; L = Math.hypot(dx, dy) || 1; }
    dx /= L; dy /= L;
    const tmp = Object.assign({}, s, { pts: up.map(function (p) { return [p[0], p[1]]; }) });
    const proxy = { stations: net.stations, segments: Object.assign({}, net.segments), lines: net.lines }; proxy.segments[s.id] = tmp;
    const trial = function (sgn, dm) {
      const d = dm / CFG.CELL_M; tmp.pts[k] = [P[0] + dx * d * sgn, P[1] + dy * d * sgn];
      const gg = M.geomFromControl(M.segControl(proxy, tmp), s.type, city);
      return { ok: !(gg.minRadiusM < minR) && !gg.outside, r: gg.minRadiusM };
    };
    let best = null;
    M.withSegIndex([proxy], function () {
      for (const sgn of [1, -1]) {
        let lo = 0, hi = null, rr = null;
        for (let dm = 25; dm <= 1000; dm += 25) { const t = trial(sgn, dm); if (t.ok) { hi = dm; rr = t.r; break; } lo = dm; }
        if (hi == null) continue;
        for (let it = 0; it < 5; it++) { const m = (lo + hi) / 2, t = trial(sgn, m); if (t.ok) { hi = m; rr = t.r; } else lo = m; }
        const dm = Math.ceil(hi / 10) * 10 + 10;   // 留一点余量
        if (!best || dm < best.dm) best = { sgn: sgn, dm: dm, r: Math.max(rr, trial(sgn, dm).r) };
      }
    });
    const nth = '第 ' + (k + 1) + ' 个转弯点';
    if (!best) { out.text = nth + '处转角太大，单靠移动它无法放缓到 ' + minR + ' m：在弯道两侧各加一个转弯点，把一个急弯分成两个缓弯。'; return out; }
    const to = [P[0] + dx * best.dm / CFG.CELL_M * best.sgn, P[1] + dy * best.dm / CFG.CELL_M * best.sgn];
    out.arrow = { from: [P[0], P[1]], to: to, m: best.dm };
    out.text = '把' + nth + '向弯道' + (best.sgn > 0 ? '内侧' : '外侧') + '移动约 ' + best.dm + ' m（箭头方向），最小半径可达约 ' + Math.round(best.r) + ' m。';
    out.fix = { label: '按建议移动转弯点', op: 'moveBend', seg: s.id, k: k, to: to };
    return out;
  }
  // 车站选址：在附近由近到远找一处可以建站的位置
  function siteGuide(net, st, city) {
    for (let r = 0.16; r <= 2.4; r += 0.16) for (let q = 0; q < 16; q++) {
      const a = q / 16 * Math.PI * 2, x = st.x + Math.cos(a) * r, y = st.y + Math.sin(a) * r;
      if (!M.checkSite(city, x, y, st.type).ok) continue;
      let clash = false; for (const id in net.stations) { const o = net.stations[id]; if (o !== st && U.dist(o.x, o.y, x, y) * CFG.CELL_M < CFG.metro.minSpacingM) { clash = true; break; } }
      if (clash) continue;
      const m = Math.round(r * CFG.CELL_M / 10) * 10;
      return { arrow: { from: [st.x, st.y], to: [x, y], m: m }, text: '最近约 ' + m + ' m 外（箭头方向）可以建站。', fix: { label: '移到可建位置', op: 'moveStation', station: st.id, to: [x, y] } };
    }
    return { text: '附近 600 m 内没有可建站的位置，请换一处选址。' };
  }
  // quick：拖动中只给出问题段与转弯圆，不做试算
  M.conflictGuide = function (net, c, city, quick) {
    if (c.kind === 'seg') {
      const s = net.segments[c.ref]; if (!s || !net.stations[s.a] || !net.stations[s.b]) return null;
      const g = M.segGeom(net, s, city), pts = g.pts;
      if (c.type === 'radius') return radiusGuide(net, s, g, city, quick);
      const cell = function (m) { return city.cellAt(m[0], m[1]); };
      const T = {
        outside: function (m) { return cell(m) < 0; },
        hill: function (m) { const k = cell(m); return k >= 0 && city.regions[city.region[k]].scenic && !city.cellLocked(k); },
        protected: function (m) { const k = cell(m); return k >= 0 && !!M.protectedLm(city, k); },
        locked: function (m) { const k = cell(m); return k >= 0 && city.cellLocked(k); },
        airport: function (m) { const k = cell(m); return k >= 0 && (city.lu[k] === LU.AIRPORT || !!activeAirport(city,city.regions[city.region[k]])); },
        rail: function (m) { return (g.railSurf || []).some(function (p) { return U.dist(p[0], p[1], m[0], m[1]) < 0.18; }); },
        level: function (m) { return U.dist(c.x, c.y, m[0], m[1]) < 0.3; },
        ramp: function () { return true; },
      }[c.type];
      const out = { stretch: T ? runs(pts, T) : [pts] };
      if (out.stretch.length) { let n = 0; for (const r of out.stretch) for (let i = 1; i < r.length; i++) n += U.dist(r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]); if (c.type !== 'ramp' && c.type !== 'level') out.text = '问题段长约 ' + Math.max(10, Math.round(n * CFG.CELL_M / 10) * 10) + ' m（地图上红色加粗部分）。'; }
      return out;
    }
    const st = net.stations[c.ref]; if (!st) return null;
    if (c.type === 'site') return quick || st.tk ? null : siteGuide(net, st, city);
    if (c.type === 'spacing') {
      const o = net.stations[c.ref2]; if (!o) return null;
      const dm = U.dist(st.x, st.y, o.x, o.y) * CFG.CELL_M, need = Math.ceil((CFG.metro.minSpacingM - dm) / 10) * 10 + 10;
      let dx = st.x - o.x, dy = st.y - o.y; const L = Math.hypot(dx, dy);
      if (L > 1e-8) { dx /= L; dy /= L; } else { dx = 1; dy = 0; }
      const to = [st.x + dx * need / CFG.CELL_M, st.y + dy * need / CFG.CELL_M];
      return { arrow: { from: [st.x, st.y], to: to, m: need }, text: '把「' + st.name + '」沿箭头再移开约 ' + need + ' m；也可以把线路直接连到「' + o.name + '」，形成同站换乘。', fix: { label: '移开 ' + need + ' m', op: 'moveStation', station: st.id, to: to } };
    }
    if (c.type === 'turn') {
      // 车站处两侧线路方向：画出夹角，提示把车站沿线路方向挪到转弯之外
      const segs = []; for (const id in net.segments) { const sg = net.segments[id]; if ((sg.a === st.id || sg.b === st.id)) segs.push(sg); }
      const dirs = segs.map(function (sg) { const p = M.adjCtrl(net, sg, st.id); return [p[0], p[1]]; });
      return { rays: dirs.map(function (p) { return [[st.x, st.y], p]; }), text: st.tk ? null : '站台必须是直线：两侧线路在站内的夹角太小。把车站沿其中一侧的线路方向挪到转弯之外，或在车站两侧各加一个转弯点，让线路先直行进出车站。' };
    }
    return null;
  };

  CM.Metro = M;
})(window.CM);
