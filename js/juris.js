'use strict';
// 一图两城：城市归属、各自的人口岗位曲线和地面市界。
(function (CM) {
  const U = CM.U, J = CM.Juris = {};
  const D = () => CM.DATA?.juris;
  J.list = () => D()?.list || [];
  J.index = id => J.list().findIndex(side => side.id === id);
  J.regionOf = region => Math.max(0, J.index(region?.juris || D()?.def));
  J.cells = function (city) {
    if (!D() || !city?.region) return null;
    if (city._juris?.regions === city.region) return city._juris.cells;
    const owners = city.regions.map(J.regionOf);
    const cells = Int8Array.from(city.region, region => owners[region] || 0);
    city._juris = { regions: city.region, cells };
    return cells;
  };
  J.at = function (city, x, y) {
    const c = city.cellAt(x, y);
    return c < 0 ? -1 : (J.cells(city)?.[c] ?? -1);
  };
  const curve = (v, y, fallback) => v == null ? fallback : typeof v === 'number' ? v : U.interp(v, y);
  J.cross = y => curve(D()?.cross, y, 1);
  J.hubCross = y => curve(D()?.hubCross, y, 1);
  const ym = function (v) { return v == null ? null : (Array.isArray(v) ? v[0] + ((v[1] || 1) - 1) / 12 : v); };
  J.on = () => J.list().length === 2;
  J.open = () => !!D()?.open;
  J.name = function (k) { const x = J.list()[k]; return x ? x.name : ''; };
  J.sys = function (k) { const x = J.list()[k]; return x ? (x.sys || x.name) : ''; };
  J.customs = y => curve(D()?.customs, y, 0);
  J.stations = (C, city) => J.on() && city ? Int8Array.from(C.stations, s => J.at(city, s.x, s.y)) : null;
  J.nodes = function (model) {
    if (!J.on() || !model || !model.zReg) return null;
    const city = model.city, Z = model.Z, fn = model.fn, NZ = fn ? fn.NZ : Z, out = new Int8Array(NZ);
    for (let z = 0; z < Z; z++) out[z] = J.regionOf(city.regions[model.zReg[z]]);
    for (let n = Z; n < NZ; n++) out[n] = out[fn.hostZ[n]];
    return out;
  };
  J.costK = function (k, y) { const x = J.list()[k]; return x ? curve(x.cost, y, 1) : 1; };
  J.opsK = function (k, y) { const x = J.list()[k]; return x ? curve(x.ops, y, 1) : 1; };
  J.fareK = function (k, y) { const x = J.list()[k]; return x ? curve(x.fare, y, 1) : 1; };
  J.costAt = function (city, x, y, yr) { if (!J.on() || !city) return 1; const k = J.at(city, x, y); return k >= 0 ? J.costK(k, yr) : 1; };
  J.ports = function (y) {
    if (!J.on()) return [];
    return (D().ports || []).filter(function (p) { const a = ym(p.y0), b = ym(p.y1); return (a == null || y >= a) && (b == null || y < b); });
  };
  // 离某处 r 格内现在开放的口岸（口岸站的通关时间）
  J.openPortAt = function (x, y, yr) {
    for (const p of J.ports(yr)) { const r = p.r || 3; if (U.dist(x, y, p.a[0], p.a[1]) <= r || U.dist(x, y, p.b[0], p.b[1]) <= r) return p; }
    return null;
  };
  J.portLinks = function (C, stJ, y, serviced) {
    // 不设边界（open）时口岸两侧的车站仍可步行过境换乘，只是不计通关时间：旧存档里在口岸拆开的两条线照样连得上
    const out = []; if (!stJ || !J.on()) return out;
    const mpm = CM.CFG.walk.mPerMin, cm = CM.CFG.CELL_M;
    for (const p of J.ports(y)) {
      const A = [], B = [], r = p.r || 3;
      C.stations.forEach(function (s, k) {
        if (serviced && !serviced[k]) return;
        if (U.dist(s.x, s.y, p.a[0], p.a[1]) > r && U.dist(s.x, s.y, p.b[0], p.b[1]) > r) return;
        if (stJ[k] === 0) A.push(k); else if (stJ[k] === 1) B.push(k);
      });
      const gap = U.dist(p.a[0], p.a[1], p.b[0], p.b[1]), mn = J.open() ? 0 : curve(p.min, y, 0);
      for (const a of A) for (const b of B) {
        const sa = C.stations[a], sb = C.stations[b];
        const m = (U.dist(sa.x, sa.y, p.a[0], p.a[1]) + gap + U.dist(sb.x, sb.y, p.b[0], p.b[1])) * cm * 1.3;
        const t = m / mpm + mn;
        out.push({ a: a, b: b, m: m, t: t, port: p.id }, { a: b, b: a, m: m, t: t, port: p.id });
      }
    }
    return out;
  };
  // 现在能过境换乘的口岸（成就等）：口岸两侧各有通车的车站，或口岸站有两城的线路停靠、有线路停在对方地界上的口岸站
  J.portsInUse = function (C, y) {
    const out = new Set(); if (!J.on() || !C || !C.stJ) return out;
    for (const t of J.portLinks(C, C.stJ, y, C.serviced)) out.add(t.port);
    if (J.open()) {   // 不设边界：口岸旁的运营车站在一条跨城线路上（线路从这里通到对岸）也算用上
      const both = C.routes.map(function (r) { let a = 0; for (const k of r.stIdx) if (C.stJ[k] >= 0) a |= 1 << C.stJ[k]; return a === 3; });
      C.stations.forEach(function (s, k) {
        if ((C.serviced && !C.serviced[k]) || !C.routes.some(function (r, i) { return both[i] && r.stIdx.indexOf(k) >= 0; })) return;
        const p = J.openPortAt(s.x, s.y, y); if (p) out.add(p.id);
      });
      return out;
    }
    return out;
  };
  J.sidePop = function (city) {
    if (!D() || !J.list().every(function (x) { return x.pop; })) return null;
    const a = J.cells(city); if (!a) return null;
    const out = new Float64Array(J.list().length);
    for (let c = 0; c < city.N; c++) out[a[c]] += city.pop[c];
    return out;
  };
  // 无名跨江桥梁的默认通车年份（list[k].bridgeYear，v3.9）：按折线中点所在的城市；没写的返回 null（用地图的 bridgeDefaultYear）
  J.bridgeYear = function (city, p) {
    if (!D() || !p || p.length < 2) return null;
    const m = (p.length / 4 | 0) * 2, k = J.at(city, p[m], p[m + 1]), x = J.list()[k];
    return x && x.bridgeYear != null ? x.bridgeYear : null;
  };

  J.sideCurves = function (y) {
    if (!D()) return null; const L = J.list();
    if (!L.every(function (x) { return x.pop; })) return null;
    return L.map(function (x) { const p = curve(x.pop, y, 0); return { pop: p, jobs: p * curve(x.jobs, y, U.interp(CM.CFG.growth.jobsRatio, y)) }; });
  };
  J.bounds = function (city) {
    const a = J.cells(city); if (!a) return null;
    if (city._jB && city._jBv === city.terrainVer && city._jBc === a) return city._jB;
    const W = city.W, H = city.H, L = city.landFrac, out = [];
    // 写了 foreign 的片区（两城以外的第三方城市，如广州—佛山图里的江门、中山、东莞）两边都不画界（v3.9）
    const fg = city.regions.map(function (r) { return !!r.foreign; }), R = city.region;
    const land = function (c) { return L[c] >= 0.5 && !fg[R[c]]; };
    const run = function (edges) { let s = null; for (const e of edges) { if (s && e[0] === s[2] && e[1] === s[3]) { s[2] = e[2]; s[3] = e[3]; } else { if (s) out.push(s); s = e.slice(); } } if (s) out.push(s); };
    for (let j = 1; j < H; j++) { const e = []; for (let i = 0; i < W; i++) { const p = (j - 1) * W + i, q = j * W + i; if (a[p] !== a[q] && land(p) && land(q)) e.push([i, j, i + 1, j]); } run(e); }
    for (let i = 1; i < W; i++) { const e = []; for (let j = 0; j < H; j++) { const p = j * W + i - 1, q = j * W + i; if (a[p] !== a[q] && land(p) && land(q)) e.push([i, j, i, j + 1]); } run(e); }
    city._jB = out; city._jBv = city.terrainVer; city._jBc = a;
    return out;
  };
  const point = {};
  J.draw = function (R, ctx, alpha) {
    if (!D() || !(alpha > 0.02) || !R.game?.city) return;
    const edges = J.bounds(R.game.city);
    if (!edges?.length) return;
    ctx.save();
    ctx.globalAlpha *= alpha * 0.75;
    ctx.strokeStyle = R.th.night ? 'rgba(200,210,226,.8)' : 'rgba(70,82,104,.8)';
    ctx.lineWidth = 1.6; ctx.setLineDash([7, 5]); ctx.beginPath();
    for (const [x1, y1, x2, y2] of edges) {
      const a = R.P(x1, y1, 0, point); ctx.moveTo(a.x, a.y);
      const b = R.P(x2, y2, 0, point); ctx.lineTo(b.x, b.y);
    }
    ctx.stroke(); ctx.restore();
  };
})(window.CM);
