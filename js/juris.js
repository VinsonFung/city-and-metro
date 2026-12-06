'use strict';
// 一图两城：城市归属、各自的人口岗位曲线和地面市界。
(function (CM) {
  const U = CM.U, J = CM.Juris = {};
  const D = () => CM.DATA.juris;
  J.list = () => D()?.list || [];
  J.index = id => J.list().findIndex(side => side.id === id);
  J.regionOf = region => Math.max(0, J.index(region?.juris || D()?.def));
  J.cells = function (city) {
    if (!D() || !city.region) return null;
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
