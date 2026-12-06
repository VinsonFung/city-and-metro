'use strict';
// 事件与冲击的画面表现（v3.7，只是画面，不影响模拟）：灾害、战争、工程事故的特色（D.traits）里写 viz，按游戏日期在地图上显示——
//   flood 水浸（内涝、风暴潮）：范围内的陆地罩一层半透明的水色，几周后退去
//   quake 地震、storm 风灾、fire 山火：地面一层尘土或焦黑色，范围内的楼宇（山火连同树木和山坡）变灰，之后几年随重建淡去，重建期间立起塔吊
//   ruin 战争破坏：同上，用 from、hold、fade 写年限
//   blackout 停电、灯火管制：夜里范围内（不写 area 为全城）的窗户不亮灯
//   site 工程事故：事故地点立一圈施工围挡和警示牌
// 写了 damage（受损维修）的灾害，维修期内受损的高架、地面轨道和车站旁另立施工围挡。
// viz 是一项或数组：{ kind, area, from: [年, 月], d: 起始日, to: [年, 月], hold, fade（月）, days（停电天数）, at（site 地点）, r（site 半径，格）}；
// area 为多边形（格坐标点列）、{ x, y, r（格）} 或 { x, y, km }，也可以是它们的数组；灾害不写 area 时用 damage.area。
// 不写 from 时从特色的 on（事件年月）起算；战争等没有 on 的特色必须写 from。表现克制：不画爆炸、火焰与倒塌特写。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const MD = 30.44;
  // 各类的缺省：flood／scorch 为地面水色、焦土色强度，grey 为楼宇变灰程度；hold 满强度的月数，fade 之后淡去的月数；crane 重建塔吊的月份区间
  const KIND = {
    flood: { flood: 0.8, hold: 0.5, fade: 1 },
    // urban：地面色只落在有楼的街区（按楼高加权），农田、林地不变；山火不加，林地、山坡一起烧
    quake: { scorch: 0.5, gHold: 1, gFade: 2, grey: 0.55, hold: 3, fade: 24, crane: [2, 30], repair: 6, urban: true },
    storm: { scorch: 0.5, gHold: 1, gFade: 4, grey: 0.5, hold: 2, fade: 18, crane: [2, 26], repair: 6, urban: true },
    fire: { scorch: 0.75, grey: 0.7, hold: 8, fade: 28, crane: [8, 44], repair: 6 },
    ruin: { scorch: 0.25, grey: 0.6, hold: 0, fade: 120, crane: null, urban: true },
    blackout: { days: 2 },
    site: { hold: 12, r: 0.32 },
  };
  const USES = { disaster: 1, war: 1, accident: 1 };
  const mo = function (y, m, d) { return y * 12 + (m - 1) + ((d || 1) - 1) / MD; };
  const nowOf = function (g) { const c = g.clock; return mo(c.y, c.m, c.d) + (c.minute || 0) / 1440 / MD; };
  // 区域：多边形或圆，统一成 [{ poly } | { x, y, r }]
  const shapes = function (A) {
    if (!A) return null;
    const one = function (a) {
      if (Array.isArray(a) && a.length >= 3 && Array.isArray(a[0])) return { poly: a };
      if (a && isFinite(a.x) && isFinite(a.y)) return { x: a.x, y: a.y, r: a.r > 0 ? a.r : (a.km > 0 ? a.km * 1000 / CFG.CELL_M : 4) };
      return null;
    };
    const list = Array.isArray(A) && A.length && !(Array.isArray(A[0]) && isFinite(A[0][0])) ? A.map(one) : [one(A)];
    const ok = list.filter(Boolean);
    return ok.length ? ok : null;
  };
  const inPoly = function (P, x, y) {
    let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
    return c;
  };
  const inShapes = function (S, x, y) {
    for (const s of S) if (s.poly ? inPoly(s.poly, x, y) : Math.hypot(x - s.x, y - s.y) <= s.r) return true;
    return false;
  };
  // 本图的事件表现列表：CM.DATA 换图时原对象改写内容，按特色数组本身缓存
  let listCache = null;
  const list = function (D) {
    if (!D) return [];
    if (listCache && listCache.D === D && listCache.tr === D.traits) return listCache.out;
    const out = [];
    for (const t of D.traits || []) {
      if (!USES[t.use]) continue;
      let vs = t.viz ? [].concat(t.viz) : [];
      if (!vs.length && t.use === 'disaster' && t.damage) vs = [{ kind: 'storm' }];   // 写了受损范围、没写 viz 的灾害按风灾表现
      vs.forEach(function (v, k) {
        const K = KIND[v.kind]; if (!K) return;
        const on = t.on || null;
        const start = v.from ? mo(v.from[0], v.from[1], v.d || 1) : (on ? mo(on.y, on.m, v.d || on.d || 1) : null);
        if (start == null) return;
        const area = shapes(v.area || (t.damage && t.damage.area) || null);
        // 档位：轻、中、重的灾害按 0.6／0.8／1 缩放楼宇变灰与地面尘土（水浸、停电不缩放）
        const lk = { light: 0.6, mid: 0.8, heavy: 1 }[t.level] || 0.85;
        const e = { id: (t.label || t.use) + '#' + k, t: t, kind: v.kind, K: K, start: start, area: area, lk: lk,
          hold: v.hold != null ? v.hold : K.hold, fade: v.fade != null ? v.fade : K.fade,
          gHold: v.hold != null ? v.hold : (K.gHold != null ? K.gHold : K.hold), gFade: v.fade != null ? v.fade : (K.gFade != null ? K.gFade : K.fade) };
        if (v.kind === 'blackout') e.end = v.to ? mo(v.to[0], v.to[1], 1) : start + (v.days || K.days) / MD;
        if (v.kind === 'site') { const p = v.at || (area && area[0]); if (!p) return; e.at = { x: p.x != null ? p.x : p[0], y: p.y != null ? p.y : p[1], r: v.r || K.r }; }
        else if (v.kind !== 'blackout' && !area) return;
        if (v.kind === 'ruin') e.crane = [e.hold, e.hold + e.fade * 0.6];
        else if (K.crane) e.crane = v.crane || K.crane;
        // 受损维修的施工围挡：灾害写了 damage 时，维修期内（月）在受损的轨道与车站旁
        if (t.use === 'disaster' && t.damage && K.repair) e.repair = { area: shapes(t.damage.area), types: t.damage.types || ['elevated', 'surface'], months: v.repair || K.repair };
        out.push(e);
      });
    }
    listCache = { D: D, tr: D.traits, out: out };
    return out;
  };
  // 强度：开始后 2 天内渐强，满强度 hold 个月，之后 fade 个月线性淡去
  const level = function (dt, hold, fade) {
    if (dt < 0) return 0;
    const rise = Math.min(1, dt / (2 / MD));
    if (dt <= hold) return rise;
    if (!(fade > 0) || dt > hold + fade) return 0;
    return rise * (1 - (dt - hold) / fade);
  };
  const intensity = function (e, now) {
    const dt = now - e.start, K = e.K;
    if (e.kind === 'blackout') return { dark: now >= e.start && now < e.end ? 1 : 0 };
    if (e.kind === 'site') return { site: dt >= 0 && dt <= e.hold ? 1 : 0 };
    return {
      flood: (K.flood || 0) * level(dt, e.hold, e.fade),
      scorch: (K.scorch || 0) * e.lk * level(dt, e.gHold, e.gFade),
      grey: (K.grey || 0) * e.lk * level(dt, e.hold, e.fade),
      repair: e.repair && dt >= 0 && dt <= e.repair.months ? 1 : 0,
    };
  };
  // 平滑值噪声（格坐标，约 4 格一个起伏）：让范围边缘自然起伏，不出现直边和正圆
  const lat = function (i, j) { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = function (x, y) {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = lat(i, j), b = lat(i + 1, j), c = lat(i, j + 1), d = lat(i + 1, j + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  // 按格的覆盖度（0..1，边缘起伏约 1.2 格、柔化两格）：只随城市与区域变化
  const coverOf = function (city, e) {
    const key = '_cov';
    if (e[key] && e[key].city === city) return e[key];
    const W = city.W, H = city.H, N = W * H, cov = new Float32Array(N);
    if (!e.area) cov.fill(1);
    else {
      for (const s of e.area) {
        let x0, x1, y0, y1;
        if (s.poly) { x0 = 1e9; x1 = -1e9; y0 = 1e9; y1 = -1e9; for (const p of s.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } }
        else { x0 = s.x - s.r; x1 = s.x + s.r; y0 = s.y - s.r; y1 = s.y + s.r; }
        // 边缘起伏随范围大小：小范围约 1.2 格，几十公里的大范围最多 4 格（1 km），不出现长直边
        const J = Math.min(4, 1.2 + 0.04 * Math.max(x1 - x0, y1 - y0)), fq = J > 2 ? 8 : 4;
        for (let j = Math.max(0, Math.floor(y0 - J)); j <= Math.min(H - 1, Math.ceil(y1 + J)); j++) for (let i = Math.max(0, Math.floor(x0 - J)); i <= Math.min(W - 1, Math.ceil(x1 + J)); i++) {
          const x = i + 0.5 + (vnoise(i / fq, j / fq) - 0.5) * 2 * J, y = j + 0.5 + (vnoise(i / fq + 31.7, j / fq + 17.3) - 0.5) * 2 * J, c = j * W + i;
          // 圆：中心最重、外圈渐弱；多边形：整片
          const v = s.poly ? (inPoly(s.poly, x, y) ? 1 : 0) : 1 - Math.max(0, Math.min(1, (Math.hypot(x - s.x, y - s.y) / s.r - 0.55) / 0.45));
          if (v > cov[c]) cov[c] = v;
        }
      }
      // 两遍 3×3 平均：边缘渐变，不出现格子边
      const tmp = new Float32Array(N);
      for (let pass = 0; pass < 2; pass++) {
        const a = pass ? tmp : cov, b = pass ? cov : tmp;
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
          let s = 0, n = 0;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue; s += a[jj * W + ii]; n++; }
          b[j * W + i] = s / n;
        }
      }
    }
    const idx = []; for (let c = 0; c < N; c++) if (cov[c] > 0.01) idx.push(c);
    e[key] = { city: city, cov: cov, idx: idx };
    return e[key];
  };
  const FX = CM.EventFx = { KIND: KIND, list: list, shapes: shapes };
  // 当前在显示的表现：[{ e, v（强度）}]
  FX.active = function (g) {
    if (!g || !g.clock || g.tutorial || !g.city) return [];
    const now = nowOf(g), out = [];
    for (const e of list(CM.DATA)) {
      if (now < e.start - 0.001) continue;
      const v = intensity(e, now);
      if (v.dark || v.site || v.flood > 0.003 || v.scorch > 0.003 || v.grey > 0.003 || v.repair) out.push({ e: e, v: v });
    }
    return out;
  };
  // 灾后、战后重建的塔吊：范围里有楼的街区，随城市数据版本更新选点。
  FX.craneSites = function (g) {
    if (!g || !g.city || !g.clock || g.tutorial) return [];
    const now = nowOf(g), city = g.city, out = [];
    for (const e of list(CM.DATA)) {
      if (!e.crane || !e.area) continue;
      const age = now - e.start, a = e.crane[0], b = e.crane[1];
      if (age < a || age > b) continue;
      const C = coverOf(city, e), fade = Math.max(0, Math.min(1, (age - a) / 1.5, (b - age) / 4));
      if (!C.cranes || C.cranes.version !== city.version) {
        const cells = [];
        for (const c of C.idx) {
          if (C.cov[c] > 0.6 && city.bh[c] > 0.02 && U.hash2(c, 5, 71) < 0.05) cells.push(c);
          if (cells.length === 12) break;
        }
        C.cranes = { version: city.version, cells };
      }
      for (const c of C.cranes.cells) out.push({ c, fade });
    }
    return out;
  };


  let blackout = null;
  FX.blackoutMask = function (g) {
    const active = FX.active(g).filter(x => x.v.dark);
    if (!active.length) return null;
    const key = active.map(x => x.e.id).join('|'), city = g.city;
    if (blackout?.city === city && blackout.key === key) return blackout.mask;
    const mask = new Uint8Array(city.N);
    for (const { e } of active) {
      const { cov, idx } = coverOf(city, e);
      for (const c of idx) if (cov[c] >= 0.35) mask[c] = 1;
    }
    blackout = { city, key, mask };
    return mask;
  };

  // 沿用事件区域与强度，在网页版地面投影内绘制。只画陆地，避免海湾和锁区遮罩相互覆盖。
  function paths(city, event, urban) {
    const coverage = coverOf(city, event), key = urban ? 'urbanPath' : 'landPath';
    const revision = urban ? city.version : city.terrainVer;
    const prior = coverage[key];
    if (prior?.revision === revision) return prior.paths;
    const paths = Array.from({ length: 5 }, () => new Path2D()), W = city.W;
    for (let y = 0; y < city.H; y++) {
      let start = 0, last = 0;
      for (let x = 0; x <= W; x++) {
        const c = y * W + x;
        const k = x < W && city.landFrac[c] >= 0.5 && (!urban || city.bh[c] > 0.02) ? Math.round(coverage.cov[c] * 4) : 0;
        if (k !== last) { if (last) paths[last].rect(start, y, x - start, 1); start = x; last = k; }
      }
    }
    coverage[key] = { revision, paths };
    return paths;
  }
  FX.draw = function (R, ctx, alpha) {
    const g = R.game;
    if (!g?.city || g.preview || alpha <= 0.02) return;
    const active = FX.active(g);
    if (!active.length) return;
    const city = g.city, z = R.z, m = R.M, night = R.th.night;
    ctx.save();
    ctx.transform(m[0] * z, m[2] * z, m[1] * z, m[3] * z, R.ox, R.oy);
    const shade = (event, urban, color, opacity) => {
      if (!opacity) return;
      const p = paths(city, event, urban);
      ctx.fillStyle = color;
      for (let i = 1; i < p.length; i++) { ctx.globalAlpha = alpha * opacity * i / 4; ctx.fill(p[i]); }
    };
    const fence = (x, y, r) => {
      ctx.globalAlpha = alpha * 0.85; ctx.lineWidth = Math.max(0.012, 1 / z);
      ctx.strokeStyle = night ? '#f6bc80' : '#bb6f27';
      ctx.setLineDash([0.10, 0.055]); ctx.beginPath(); ctx.rect(x - r, y - r, 2 * r, 2 * r); ctx.stroke();
    };
    for (const { e, v } of active) {
      shade(e, false, night ? '#416988' : '#80b6d9', v.flood * 0.48);
      shade(e, !!e.K.urban, night ? '#23282d' : '#786860', v.scorch * 0.32);
      shade(e, true, night ? '#15202e' : '#767c81', Math.max(v.grey || 0, night && v.dark ? 0.65 : 0) * 0.46);
      if (v.site) fence(e.at.x, e.at.y, e.at.r);
      if (v.repair && e.repair.area && z >= 8) {
        const area = e.repair.area;
        const pts = repairSites(g, e, area);
        for (const [x, y] of pts) fence(x, y, 0.11);
      }
    }
    ctx.restore();
  };
  // 维修围挡只针对事件发生时已建成且位于受损范围的地面、高架轨道和车站。
  function repairSites(g, event, area) {
    if (event._fences?.net === g.net && event._fences.version === g.netVersion) return event._fences.points;
    const points = [], M = CM.Metro;
    const affected = o => event.repair.types.includes(o.type) && (!o.built || mo(o.built[0], o.built[1], 1) <= event.start);
    for (const station of Object.values(g.net.stations)) {
      if (!station.v && affected(station) && inShapes(area, station.x, station.y)) points.push([station.x, station.y]);
      if (points.length >= 120) break;
    }
    for (const seg of Object.values(g.net.segments)) {
      if (points.length >= 120) break;
      if (!affected(seg)) continue;
      const line = M.segGeom(g.net, seg, g.city)?.pts || [];
      for (let i = 1; i < line.length && points.length < 120; i++) {
        const a = line[i-1], b = line[i], x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
        if (inShapes(area, x, y)) points.push([x, y]);
      }
    }
    event._fences = { net: g.net, version: g.netVersion, points };
    return points;
  }
})(window.CM);
