'use strict';
// 背景交通的画面（v2.2）：普通铁路上的列车与水面上的渡轮，只用于画面，不参与客流、道路或运营计算。
// 列车数量随本图背景交通的比重（DATA.bg，经 CM.Eras.bg 按年份取值）变化：东京的国铁与私铁、巴黎的郊区铁路、香港的九广铁路最多，
// 其他地图只有少量列车；渡轮按 DATA.bgViz.ferries 的航线与年份出现，数量同样随比重变化。有轨电车由道路车辆的一部分换成（agents.js）。
// 每帧只推进几十个对象，铁路与航线在年份变化时才重建。
(function (CM) {
  const U = CM.U;
  const BG = { trains: [], boats: [], key: '', routes: [], ferries: [] };
  CM.BgTransit = BG;
  const REGION_KEY = { '中国内地': 'cn', '中国香港': 'hk', '中国澳门': 'hk', '中国台湾': 'tw', '日本': 'jp', '法国': 'eu', '英国': 'eu', '新加坡': 'hk', '美国': 'eu', '澳大利亚': 'eu' };
  const TRAIN_COL = { jp: ['#3a9a4a', '#f08a24', '#2a8fd0', '#c9c3b6'], eu: ['#2f4f3f', '#6b2f2a', '#3a4a6a'], hk: ['#7a2e2a', '#2f5a8a'], cn: ['#2f6b3a', '#3a5a8a'], tw: ['#e9eef2', '#2f5a8a'] };
  const CAR_L = 0.09, CAR_GAP = 0.012;   // 车厢长度与间隙（格）
  const pick = function (a) { return a[Math.floor(Math.random() * a.length)]; };
  const rkey = function () { const m = CM.curMap ? CM.curMap() : null; return (m && REGION_KEY[m.region]) || 'cn'; };

  // 铁路：地面上较长的路段（隧道不画；高速铁路与新线按开通年份）；玩家接管的区段（v3.1）从路段里剔除，背景列车不再在上面跑
  function railRoutes(year, taken) {
    const out = [];
    for (const r of (CM.Geo && CM.Geo.rail) || []) {
      if ((r.flags & 2) || !CM.City.railActiveAt(r, year)) continue;
      const p = r.p; let pts = [];
      const flush = function () {
        if (pts.length >= 2) { const cum = U.cumLen(pts), total = cum[cum.length - 1]; if (total >= 2) out.push({ pts: pts, cum: cum, total: total, hsr: !!(r.flags & 16), key: pts[0][0].toFixed(2) + ',' + pts[0][1].toFixed(2) + ':' + total.toFixed(1) }); }
        pts = [];
      };
      // 被接管的部分：有接管时折线按约 1/4 格加密，逐点看是否落在已接管线位旁且走向平行
      const n = p.length / 2;
      for (let i = 0; i < n; i++) {
        const x = p[2 * i], y = p[2 * i + 1];
        if (!taken) { pts.push([x, y]); continue; }
        if (i + 1 >= n) { const dx = x - p[2 * i - 2], dy = y - p[2 * i - 1]; if (taken.has(x, y, dx, dy)) flush(); else pts.push([x, y]); continue; }
        const dx = p[2 * i + 2] - x, dy = p[2 * i + 3] - y, m = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 4));
        for (let k = 0; k < m; k++) { const px = x + dx * k / m, py = y + dy * k / m; if (taken.has(px, py, dx, dy)) flush(); else pts.push([px, py]); }
      }
      flush();
    }
    out.sort(function (a, b) { return b.total - a.total; });
    return out.slice(0, 40);
  }
  // 渡轮航线：按格加密后贴到最近的水面（填海前后自动适应），再略作平滑
  function ferryRoute(f, city) {
    const LU = CM.LU, W = city.W, H = city.H, raw = f.pts, pts = [];
    const water = function (x, y) { const cx = Math.floor(x), cy = Math.floor(y); return cx >= 0 && cy >= 0 && cx < W && cy < H && city.lu[cy * W + cx] === LU.WATER; };
    for (let i = 0; i + 1 < raw.length; i++) {
      const a = raw[i], b = raw[i + 1], n = Math.max(1, Math.ceil(U.dist(a[0], a[1], b[0], b[1]) / 0.5));
      for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    pts.push(raw[raw.length - 1].slice());
    // 河道航线（f.river，如塞纳河）：河面常窄于一格，直接贴到河道中心线上
    const segs = [];
    if (f.river) for (const wl of (CM.Geo && CM.Geo.waterLines) || []) if (wl.name === f.river) for (let i = 0; i + 3 < wl.p.length; i += 2) segs.push([wl.p[i], wl.p[i + 1], wl.p[i + 2], wl.p[i + 3]]);
    if (segs.length) {
      for (const p of pts) {
        let bd = 9, bx = 0, by = 0;
        for (const s of segs) {
          const dx = s[2] - s[0], dy = s[3] - s[1], L = dx * dx + dy * dy || 1e-9, t = U.clamp(((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / L, 0, 1);
          const x = s[0] + t * dx, y = s[1] + t * dy, d = (x - p[0]) * (x - p[0]) + (y - p[1]) * (y - p[1]);
          if (d < bd) { bd = d; bx = x; by = y; }
        }
        if (bd < 9) { p[0] = bx; p[1] = by; }
      }
      const cum = U.cumLen(pts);
      return { pts: pts, cum: cum, total: cum[cum.length - 1] };
    }
    for (const p of pts) {
      if (water(p[0], p[1])) continue;
      let best = null, bd = 12;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const x = Math.floor(p[0]) + dx + 0.5, y = Math.floor(p[1]) + dy + 0.5;
        if (!water(x, y)) continue;
        const d = (x - p[0]) * (x - p[0]) + (y - p[1]) * (y - p[1]);
        if (d < bd) { bd = d; best = [x, y]; }
      }
      if (best) { p[0] = best[0]; p[1] = best[1]; }
    }
    for (let it = 0; it < 3; it++) for (let i = 1; i + 1 < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1], nx = (a[0] + 2 * b[0] + c[0]) / 4, ny = (a[1] + 2 * b[1] + c[1]) / 4;
      if (water(nx, ny)) { b[0] = nx; b[1] = ny; }
    }
    for (const atEnd of [false, true]) {
      const source = atEnd ? raw.at(-1) : raw[0], dock = CM.BgNet.shore(city, source[0], source[1]).dock;
      const p = atEnd ? pts.at(-1) : pts[0];
      if (!city.waterAt(...dock)) continue;
      if (U.dist(p[0], p[1], dock[0], dock[1]) < 0.02) pts[atEnd ? pts.length - 1 : 0] = dock;
      else if (atEnd) pts.push(dock); else pts.unshift(dock);
    }
    const cum = U.cumLen(pts);
    return { pts: pts, cum: cum, total: cum[cum.length - 1] };
  }
  const newTrain = function (routes, rk) {
    const ri = Math.floor(Math.random() * routes.length), r = routes[ri], dir = Math.random() < 0.5 ? 1 : -1;
    const hsr = r.hsr && CM.game && CM.game.clock.y >= (CM.DATA.hsrYear || 2009);
    return { r: ri, s: dir > 0 ? Math.random() * r.total * 0.6 : r.total * (0.4 + Math.random() * 0.6), dir: dir, v: (hsr ? 150 : 55 + Math.random() * 25) / 3.6 / CM.CFG.CELL_M,
      cars: hsr ? 8 : 4 + Math.floor(Math.random() * 6), color: hsr ? '#eef2f5' : pick(TRAIN_COL[rk] || TRAIN_COL.cn), alpha: 0, out: false };
  };
  // 年份或地图变化时调整列车与渡轮的数量
  BG.sync = function (g) {
    const D = CM.DATA, y = g.clock.y, taken = CM.Takeover && CM.Takeover.takenRail ? CM.Takeover.takenRail(g.net) : null;
    const key = (CM.mapId || '') + ':' + y + ':' + g.city.geoVer + ':' + (taken ? taken.sig : '');
    const tNow = g.year(), ferryKey = Math.floor(tNow * 12 + 1e-6) + ':' + g.city.terrainVer;
    if (BG.city !== g.city) { BG.trains = []; BG.boats = []; BG.cables = []; BG.ferryKey = null; BG.key = ''; BG.city = g.city; }
    if (key === BG.key && ferryKey === BG.ferryKey) return;
    const rk = rkey(), bg = CM.Eras && CM.Eras.bg ? CM.Eras.bg(tNow) : null;
    const share = bg ? (bg.road != null ? 0.15 : bg.share) : 0, BN = CM.BgNet && CM.BgNet.lines();
    if (key !== BG.key) {
      BG.key = key;
      // 线路重排后（跨年、接管区段变化），列车留在原来的路段上；路段被接管剔除的列车消失，由新的列车补上
      const oldRoutes = BG.routes;
      BG.routes = railRoutes(tNow, taken);
      const idx = new Map(BG.routes.map(function (r, i) { return [r.key, i]; }));
      BG.trains = BG.trains.filter(function (t) { const o = oldRoutes[t.r], i = o ? idx.get(o.key) : undefined; if (i == null) return false; t.r = i; return true; });
      // 有背景交通线路的地图（v2.9）：列车数随运营中的铁路线路数，渡轮按线路走向
      const hasRail = CM.BgNet?.hasLines(BN, 'rail');
      const nRail = hasRail ? BN.filter(function (L) { return L.kind === 'rail' && CM.BgNet.active(L, tNow); }).length : 0;
      const nT = BG.routes.length ? Math.min(BG.routes.length * 2, hasRail ? Math.min(40, 4 + nRail * 3) : Math.round(3 + 30 * share)) : 0;
      while (BG.trains.length < nT) BG.trains.push(newTrain(BG.routes, rk));
      for (let i = nT; i < BG.trains.length; i++) BG.trains[i].out = true;   // 多出的列车驶到线路尽头后不再出现
    }
    if (ferryKey === BG.ferryKey) return;
    BG.ferryKey = ferryKey;
    // 渡轮：航线按年份出现；船数随背景交通比重相对开局时的变化增减（至少一艘）
    let fv = ((D.bgViz && D.bgViz.ferries) || []).filter(function (f) { return f.piers && (f.from == null || y >= f.from) && (f.to == null || y <= f.to); });   // 只有标注了码头的航线（v2.9）
    if (BN && !(D.bgViz && D.bgViz.ferries)) fv = BN.filter(function (L) { return L.kind === 'ferry' && CM.BgNet.active(L, tNow); }).map(function (L) {
      const H = CM.BgNet.hubs(), G = H.lineGeo[BN.indexOf(L)];
      return { name: L.name, n: Math.max(1, Math.round(60 / (L.head || 30))), color: L.color || '#f4f1e8', speed: L.speed, pts: G.pts.map(function (p) { return [p[0], p[1]]; }) };
    });
    const s0 = D.bg ? U.interp(D.bg.share, CM.CFG.START.y) : 0, ratio = BN ? 1 : (s0 > 0 ? U.clamp(share / s0, 0.2, 1.2) : 1);
    const previous = BG.ferries;
    BG.ferries = fv.map(f => ({ f, r: ferryRoute(f, g.city) })).filter(fr => fr.r.total > 0.05);
    const boats = [];
    BG.ferries.forEach(function (fr, i) {
      const n = Math.max(1, Math.round((fr.f.n || 2) * ratio));
      for (let k = 0; k < n; k++) {
        const old = BG.boats.find(b => b.k === k && b.name === fr.f.name);
        const oldLength = old ? previous[old.ri].r.total : 0;
        boats.push(old ? { ...old, ri: i, s: U.clamp(old.s / oldLength, 0, 1) * fr.r.total } : { ri: i, k: k, name: fr.f.name, s: fr.r.total * (k + 0.5) / n, dir: k % 2 ? -1 : 1, wait: 0, v: 18 / 3.6 / CM.CFG.CELL_M, color: fr.f.color || '#f4f1e8', alpha: 0 });
      }
    });
    BG.boats = boats;
    // 客运索道（v3.8，背景交通线路 kind 'cable'）：每一跨两端各一座索道站，两个轿厢往返对开（一个上行时另一个下行），到站停约一分钟
    const cabs = [];
    if (CM.BgNet && CM.BgNet.cables) for (const c of CM.BgNet.cables(tNow)) for (let j = 0; j + 1 < c.stops.length; j++) {
      const a = c.stops[j], b = c.stops[j + 1], key = c.name + ':' + j, old = (BG.cables || []).find(function (o) { return o.key === key; });
      cabs.push(old || { key: key, name: c.name, a: [a[1], a[2]], b: [b[1], b[2]], total: U.dist(a[1], a[2], b[1], b[2]), u: 0, dir: 1, wait: 30, color: c.color || '#c8372d' });
    }
    BG.cables = cabs;
  };
  BG.cables = [];
  const CABLE_V = 6 / CM.CFG.CELL_M;   // 轿厢运行速度约 6 m/s（格/秒）
  BG.update = function (dt, g) {
    if (!g || !g.city || !CM.Geo) return;
    BG.sync(g);
    const dtv = dt * g.visualRate() * CM.CFG.time.visualPerSec, rk = rkey();
    if (!(dtv > 0)) return;
    for (let i = BG.trains.length - 1; i >= 0; i--) {
      const t = BG.trains[i], r = BG.routes[t.r];
      if (!r) { BG.trains.splice(i, 1); continue; }
      t.s += t.dir * t.v * dtv;
      const len = t.cars * (CAR_L + CAR_GAP), atEnd = t.dir > 0 ? t.s - len > r.total : t.s + len < 0;
      t.alpha = U.clamp(t.alpha + (atEnd ? -1 : 1) * (dtv > 0 ? dt : 0) * 1.5, 0, 1);
      if (atEnd && t.alpha <= 0) { if (t.out) BG.trains.splice(i, 1); else BG.trains[i] = newTrain(BG.routes, rk); }
    }
    advanceBoats(dt, dtv, CM.R?.z || CM.R?.cam?.zoom || 30);
    for (const c of BG.cables) {
      if (!c.total) continue;
      if (c.wait > 0) { c.wait = Math.max(0, c.wait - dtv); continue; }
      c.u = U.clamp(c.u + c.dir * CABLE_V * dtv / c.total, 0, 1);
      if (c.u === 0 || c.u === 1) { c.dir *= -1; c.wait = 60; }
    }
  };
  const BOAT_MAX = 3, BOAT_WIDTH = 9;
  function boatScale(zoom) {
    return U.clamp(7 / (BOAT_WIDTH / CM.CFG.CELL_M * zoom), 1, BOAT_MAX);
  }
  function boatAt(fr, boat, scale, out) {
    const r = fr.r, a = {}, b = {};
    U.posAt(r.pts, r.cum, boat.s, out);
    U.posAt(r.pts, r.cum, Math.max(0, boat.s - 0.06), a);
    U.posAt(r.pts, r.cum, Math.min(r.total, boat.s + 0.06), b);
    const x = b.x - a.x, y = b.y - a.y, length = Math.hypot(x, y) || 1;
    out.dx = boat.dir * x / length; out.dy = boat.dir * y / length;
    const lane = BOAT_WIDTH * scale * 0.7 / CM.CFG.CELL_M;
    const offset = lane * U.clamp(Math.min(boat.s, r.total - boat.s) / 0.25, 0, 1);
    const px = out.x - out.dy * offset, py = out.y + out.dx * offset;
    if (BG.city.waterAt(px, py) || !BG.city.waterAt(out.x, out.y)) { out.x = px; out.y = py; }
    return out;
  }

  function advanceBoats(dt, dtv, zoom) {
    if (dtv <= 0 || !BG.boats.length) return;
    const boats = BG.boats, scale = boatScale(zoom), safe = 34 * scale / CM.CFG.CELL_M;
    const states = boats.map(function (b) {
      const fr = BG.ferries[b.ri], p = boatAt(fr, b, scale, {});
      const left = b.dir > 0 ? fr.r.total - b.s : b.s;
      const berth = b.wait > 0 ? (b.s <= fr.r.total / 2 ? fr.r.pts[0] : fr.r.pts.at(-1))
        : left < 0.9 ? (b.dir > 0 ? fr.r.pts.at(-1) : fr.r.pts[0]) : null;
      return { p, left, berth };
    });
    const hold = new Uint8Array(boats.length);
    for (let i = 0; i < boats.length; i++) for (let j = i + 1; j < boats.length; j++) {
      const a = states[i], b = states[j], A = boats[i], B = boats[j];
      const aw = A.wait > 0, bw = B.wait > 0;
      if (a.berth && b.berth && U.dist(a.berth[0], a.berth[1], b.berth[0], b.berth[1]) < 0.45) {
        if (!aw && (bw || a.left > b.left)) hold[i] = 1;
        else if (!bw) hold[j] = 1;
        continue;
      }
      if (A.ri === B.ri && A.dir !== B.dir && !aw && !bw) continue;
      const dx = b.p.x - a.p.x, dy = b.p.y - a.p.y;
      if (Math.hypot(dx, dy) > safe + dtv * Math.max(A.v, B.v)) continue;
      const aToward = a.p.dx * dx + a.p.dy * dy > 0;
      const bToward = b.p.dx * dx + b.p.dy * dy < 0;
      if (aw || bw) {
        if (aw && !bw && bToward) hold[j] = 1;
        if (bw && !aw && aToward) hold[i] = 1;
      } else if (aToward && !bToward) hold[i] = 1;
      else if (bToward) hold[j] = 1;
    }
    // 相交航线全部互相让行时，给其中一艘优先权，避免永久等待。
    if (hold.every(Boolean) && boats.every(b => b.wait <= 0)) hold[0] = 0;
    boats.forEach(function (b, i) {
      const total = BG.ferries[b.ri].r.total;
      b.alpha = Math.min(1, b.alpha + dt);
      b.moving = !hold[i] && b.wait <= 0;
      if (b.wait > 0) { b.wait = Math.max(0, b.wait - dtv); return; }
      if (hold[i]) return;
      b.s += b.dir * b.v * dtv;
      if (b.s >= total || b.s <= 0) {
        b.s = U.clamp(b.s, 0, total); b.dir = -b.dir; b.wait = 90; b.moving = false;
      }
    });
  }
  // 列车第 k 节车厢的中心与前后端
  const carAt = function (r, t, k, q, a, b) {
    const sc = t.s - t.dir * (k * (CAR_L + CAR_GAP) + CAR_L / 2);
    if (sc < 0 || sc > r.total) return false;
    U.posAt(r.pts, r.cum, sc, q);
    U.posAt(r.pts, r.cum, U.clamp(sc - CAR_L / 2, 0, r.total), a); U.posAt(r.pts, r.cum, U.clamp(sc + CAR_L / 2, 0, r.total), b);
    q.ang = Math.atan2(b.y - a.y, b.x - a.x);
    return true;
  };
  const cableSag = function (c) { return c.total * CM.CFG.CELL_M * 0.03; };
  const cableTop = function (c) { return Math.max(18, cableSag(c) + 25); };
  const cableH = function (c, ha, hb, u) { return ha + (hb - ha) * u + cableTop(c) - cableSag(c) * 4 * u * (1 - u); };
  // 2D：车厢为圆头粗线，渡轮为白色船身与淡淡的尾迹
  BG.draw2D = function (ctx, R, alpha) {
    if (R.p3) return;
    if (!BG.trains.length && !BG.boats.length && !BG.cables.length) return;
    const q = {}, a = {}, b = {}, pa = {}, pb = {}, w = U.clamp(R.z * 0.05, 2, 6.5);
    ctx.save(); ctx.lineCap = 'butt';   // 车厢方头，渡轮圆头
    // 索道（v3.8）：细的钢索与两个红色轿厢
    for (const c of BG.cables) {
      R.P(c.a[0], c.a[1], 0, pa); R.P(c.b[0], c.b[1], 0, pb);
      if (Math.max(pa.x, pb.x) < -20 || Math.min(pa.x, pb.x) > R.w + 20 || Math.max(pa.y, pb.y) < -20 || Math.min(pa.y, pb.y) > R.h + 20) continue;
      ctx.globalAlpha = alpha; ctx.strokeStyle = 'rgba(128,136,146,0.65)'; ctx.lineWidth = Math.max(1.2, w * 0.3); ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      ctx.fillStyle = c.color;
      for (const u of [c.u, 1 - c.u]) { const x = pa.x + (pb.x - pa.x) * u, y = pa.y + (pb.y - pa.y) * u, r = Math.max(2, w * 0.7); ctx.fillRect(x - r, y - r, r * 2, r * 2); }
    }
    for (const t of BG.trains) {
      const r = BG.routes[t.r]; if (!r || t.alpha <= 0.01) continue;
      ctx.globalAlpha = t.alpha * alpha;
      for (let k = 0; k < t.cars; k++) {
        if (!carAt(r, t, k, q, a, b)) continue;
        R.P(a.x, a.y, 0, pa); R.P(b.x, b.y, 0, pb);
        if (Math.max(pa.x, pb.x) < -10 || Math.min(pa.x, pb.x) > R.w + 10 || Math.max(pa.y, pb.y) < -10 || Math.min(pa.y, pb.y) > R.h + 10) continue;
        ctx.strokeStyle = 'rgba(30,36,44,0.55)'; ctx.lineWidth = w + 1.6; ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
        ctx.strokeStyle = t.color; ctx.lineWidth = w; ctx.stroke();
      }
    }
    ctx.lineCap = 'round';
    for (const bt of BG.boats) {
      const fr = BG.ferries[bt.ri]; if (!fr || bt.alpha <= 0.01) continue;
      boatAt(fr, bt, boatScale(R.z), q); const hx = q.dx, hy = q.dy;   // 靠右行驶（v3.2）
      a.x = q.x - hx * 0.06; a.y = q.y - hy * 0.06; b.x = q.x + hx * 0.06; b.y = q.y + hy * 0.06;
      R.P(a.x, a.y, 0, pa); R.P(b.x, b.y, 0, pb);
      if (Math.max(pa.x, pb.x) < -20 || Math.min(pa.x, pb.x) > R.w + 20 || Math.max(pa.y, pb.y) < -20 || Math.min(pa.y, pb.y) > R.h + 20) continue;
      ctx.globalAlpha = bt.alpha * alpha;
      const scale = Math.max(.4, Math.hypot(pb.x - pa.x, pb.y - pa.y) / 30);
      const fast = fr.f.speed >= 20 && R.game.year() >= 1980;
      const tint = bt.color === '#f4f1e8' ? (fast ? '#1475ae' : '#16735c') : bt.color;
      ctx.save(); ctx.translate((pa.x + pb.x) / 2, (pa.y + pb.y) / 2);
      ctx.rotate(Math.atan2(pb.y - pa.y, pb.x - pa.x)); ctx.scale(scale, scale);
      if (bt.moving && bt.wait <= 0) {
        ctx.strokeStyle = 'rgba(255,255,255,.68)'; ctx.lineWidth = 1;
        for (const s of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(-7, s * 4); ctx.quadraticCurveTo(-24, s * 5, -40, s * 12); ctx.stroke();
        }
      }
      ctx.fillStyle = tint; ctx.lineWidth = 1; ctx.strokeStyle = '#1e3443';
      ctx.beginPath(); ctx.moveTo(15, 0); ctx.quadraticCurveTo(13, 5, 6, 5); ctx.lineTo(-10, 5);
      ctx.quadraticCurveTo(fast ? -14 : -19, 0, -10, -5); ctx.lineTo(6, -5); ctx.quadraticCurveTo(13, -5, 15, 0);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff8df'; ctx.beginPath(); ctx.roundRect(-10, -3.55, 20, 7.1, 2); ctx.fill();
      ctx.fillStyle = tint; ctx.fillRect(-3, -1.7, 3.2, 3.4);
      ctx.fillStyle = '#25475b'; ctx.fillRect(5, -2.5, 2.5, 5);
      ctx.restore();
    }
    ctx.restore();
  };
  // 3D：用 Actors3D 的实例化部件画车厢（车身、车顶、车窗）与渡轮（船身、上层客舱、烟囱）
  BG.draw3D = function (A, R, N) {
    if (!BG.trains.length && !BG.boats.length && !BG.cables.length) return;
    const C = CM.CFG.CELL_M, q = {}, a = {}, b = {}, e = {};
    // 索道（v3.8）：两端站房、两根下垂的钢索（各 16 段）与挂在索下的两个轿厢；高度单位为米，按 A.t 换算成画面高度
    const kt = (A.t || 1) / C, ter = function (x, z) { return R.terrainAt ? R.terrainAt(x, z) * R.h3 * A.V.uTerr.value : 0; };
    for (const c of BG.cables) {
      if (!A.visible(R, c.a[0], c.a[1], 200) && !A.visible(R, c.b[0], c.b[1], 200) && !A.visible(R, (c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, 200)) continue;
      const ya = ter(c.a[0], c.a[1]), hb = (ter(c.b[0], c.b[1]) - ya) / kt, ang = Math.atan2(c.b[1] - c.a[1], c.b[0] - c.a[0]), ca = Math.cos(ang), sa = Math.sin(ang), Lm = c.total * C, top = cableTop(c);
      // 站房高到挂索点：底部是候车厅（玻璃带），上面是机房，屋顶在钢索上方
      for (const end of [0, 1]) {
        const p = end ? c.b : c.a, dx = end ? 5 : -5;
        Object.assign(e, { x: p[0], z: p[1], y: ya + (end ? hb : 0) * kt, a: ang, s: 1 / C, long: 1, wide: 1, tall: 1, underground: false, fade: 1 });
        A.part('cable-station', e, dx, (top + 1) / 2, 0, 20, top + 1, 16, 0xd8d0c0);
        A.part('cable-station-roof', e, dx, top + 1.6, 0, 21, 1.2, 17, 0xc48a6e);
        A.part('cable-station-glass', e, dx, top - 4, 0, 20.2, 3.2, 16.2, N ? 0xffe2a6 : 0x4f6b80, A.box, N ? A.light : A.dark);
        if (top > 24) A.part('cable-station-glass', e, dx, 3, 0, 20.2, 3.2, 16.2, N ? 0xffe2a6 : 0x4f6b80, A.box, N ? A.light : A.dark);
      }
      Object.assign(e, { x: c.a[0], z: c.a[1], y: ya, a: ang, s: 1 / C, long: 1, wide: 1, tall: 1, underground: false, fade: 1 });
      // 钢索粗细按屏幕像素放大（至少约 1.2 像素），远看也是连续的一根线
      const NS = 16, rw = 0.35 * A.displayScale(R, (c.a[0] + c.b[0]) / 2, ya + (top - cableSag(c)) * kt, (c.a[1] + c.b[1]) / 2, 0.35, 1.2, 1, 12);
      for (let i = 0; i < NS; i++) {
        const u0 = i / NS, u1 = (i + 1) / NS, h0 = cableH(c, 0, hb, u0), h1 = cableH(c, 0, hb, u1), dl = Lm / NS, tilt = Math.atan2((h1 - h0) * (A.t || 1), dl), len = Math.hypot(dl, (h1 - h0) * (A.t || 1)) + rw;
        for (const z of [-3, 3]) A.part('cable-rope', e, (u0 + u1) / 2 * Lm, (h0 + h1) / 2, z, len, rw, rw, 0xa9b1b9, A.box, A.body, tilt);   // 浅灰的钢索
      }
      // 两个轿厢：一个在 u，一个在 1 − u（对开），挂在钢索下约 7 m
      for (const k of [0, 1]) {
        const u = k ? 1 - c.u : c.u, h = cableH(c, 0, hb, u), z = k ? -3 : 3, along = u * c.total, px = c.a[0] + ca * along - sa * z / C, pz = c.a[1] + sa * along + ca * z / C;
        if (!A.visible(R, px, pz, 60)) continue;
        const y = ya + h * kt, w = A.displayScale(R, px, y, pz, 7, 11, 1, 3);   // 最多放大 3 倍：远看时轿厢连吊杆也不会垂到江面以下
        Object.assign(e, { x: px, z: pz, y: y, a: ang, s: 1 / C, long: w, wide: w, tall: w, underground: false, fade: 1 });
        A.part('cable-hanger', e, 0, -2.6, 0, 0.35, 5.2, 0.35, 0x3a3f45);
        A.part('cable-cabin', e, 0, -7, 0, 7, 3.6, 3, parseInt(String(c.color).slice(1), 16));
        A.part('cable-cabin-roof', e, 0, -5.05, 0, 6.4, 0.3, 2.7, 0xe8e6e0);
        for (const side of [-1, 1]) A.part('cable-cabin-windows', e, 0, -6.5, side * 1.52, 5.6, 1.3, 0.04, N ? 0xffe9b0 : 0x4a6578, A.box, N ? A.light : A.dark);
      }
    }
    for (const t of BG.trains) {
      const r = BG.routes[t.r]; if (!r || t.alpha <= 0.01) continue;
      const col = parseInt(t.color.slice(1), 16);
      for (let k = 0; k < t.cars; k++) {
        if (!carAt(r, t, k, q, a, b) || !A.visible(R, q.x, q.y, 60)) continue;
        const y = A.surface(R, q.x, q.y) + 0.0006, wide = A.displayScale(R, q.x, y, q.y, 3, Math.max(4.5, R.lineWidthPx() * 0.75), 1.6, 24);
        Object.assign(e, { x: q.x, z: q.y, y: y, a: q.ang, s: 1 / C, long: 1, wide: wide, tall: U.clamp(wide, 1, 2.2), underground: false, fade: t.alpha });
        const L = CAR_L * C;
        A.part('bgrail-body', e, 0, 1.75, 0, L, 3.1, 3, col);
        A.part('bgrail-roof', e, 0, 3.4, 0, L * 0.97, 0.25, 2.8, 0xb9bec4);
        for (const side of [-1, 1]) A.part('bgrail-windows', e, 0, 2.3, side * 1.505, L * 0.8, 0.9, 0.03, N ? 0x9fb2bc : 0x50687a, A.box, N ? A.light : A.dark);
      }
    }
    for (const bt of BG.boats) {
      const fr = BG.ferries[bt.ri]; if (!fr || bt.alpha <= 0.01) continue;
      boatAt(fr, bt, boatScale(R.z), q); q.ang = Math.atan2(q.dy,q.dx);   // 靠航向右侧行驶（v3.2）
      if (!A.visible(R, q.x, q.y, 60)) continue;
      const ang = q.ang, y = 0.0004, wide = A.displayScale(R, q.x, y, q.y, 9, 7, 1, BOAT_MAX);
      Object.assign(e, { x: q.x, z: q.y, y: y, a: ang, s: 1 / C, long: wide, wide: wide, tall: wide, underground: false, fade: bt.alpha });
      const fast = fr.f.speed >= 20 && R.game.year() >= 1980;
      CM.drawFerry(A, R, bt, e, fast, N);
    }
  };
})(window.CM);
