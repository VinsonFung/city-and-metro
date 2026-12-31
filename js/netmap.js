'use strict';
// 线路图：地理线网准确保留站线与地形关系；简洁示意突出线路、支线、环线与换乘关系。
// 地下 / 地面 / 高架用不同线型区分；站内换乘与站外（步行）换乘分别标示；站名避让线路、车站与其他站名
(function (CM) {
  const AX = CM.Accessibility;
  const U = CM.U, M = CM.Metro, h = U.h;
  let ui = null, root = null, view = null, focus = null, useDraft = false, openedGameId = null;
  function game() { return CM.game; }

  // 换乘通道（v3.7，玩家自建；取代自动的站外换乘）：两端都有线路、线路不完全相同的通道，画成换乘连接
  function differentLines(a, b) {
    return a && b && a.length && b.length && (a.length !== b.length || a.some(function (id) { return !b.includes(id); }));
  }
  function walkTransfers(net) {
    const out = [];
    for (const id in net.links || {}) {
      const L = net.links[id], a = L.a, b = L.b;
      if (!net.stations[a] || !net.stations[b]) continue;
      const la = M.stationLines(net, a), lb = M.stationLines(net, b);
      if (!differentLines(la, lb)) continue;
      out.push({ a: a, b: b, m: M.linkLenM(net, L) });
    }
    return out;
  }

  // 两种布局都从真实网络取站点、区间及换乘；简洁图另行排布八方向线路。
  function layout(net, xfers) {
    const pairs = new Map();
    for (const id in net.segments) {
      const s = net.segments[id];
      if (!net.stations[s.a] || !net.stations[s.b] || !net.lines[s.line]) continue;
      const k = s.a < s.b ? s.a + '|' + s.b : s.b + '|' + s.a;
      let e = pairs.get(k);
      if (!e) { e = { a: s.a, b: s.b, lines: [] }; pairs.set(k, e); }
      if (!e.lines.some(function (x) { return x.lid === s.line; })) e.lines.push({ lid: s.line, type: s.type });
    }
    const st = [], ix = new Map();
    const add = function (sid) { if (!ix.has(sid)) { ix.set(sid, st.length); st.push(sid); } };
    pairs.forEach(function (e) { add(e.a); add(e.b); });
    const N = st.length;
    const edges = [];
    pairs.forEach(function (e) { const A = net.stations[e.a], B = net.stations[e.b]; edges.push({ a: ix.get(e.a), b: ix.get(e.b), lines: e.lines, geo: U.dist(A.x, A.y, B.x, B.y) }); });
    const xEdges = [];
    for (const t of xfers) if (ix.has(t.a) && ix.has(t.b)) xEdges.push({ a: ix.get(t.a), b: ix.get(t.b), xfer: true, len: 0.75 });
    if (!N) return { st: st, edges: edges, xEdges: xEdges, nb: [] };
    const lens = edges.map(function (e) { return e.geo; }).sort(function (a, b) { return a - b; });
    const L = Math.max(0.5, lens[Math.floor(lens.length / 2)]);
    const nb = st.map(function () { return []; });
    for (const e of edges) { nb[e.a].push(e.b); nb[e.b].push(e.a); }
    return { st: st, edges: edges, xEdges: xEdges, nb: nb, L: L };
  }

  const cross = function (ax, ay, bx, by) { return ax * by - ay * bx; };
  function cleanPoints(points) {
    const out = [];
    for (const p of points) {
      if (out.length && Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) < 1e-9) continue;
      while (out.length > 1) { const a = out[out.length - 2], b = out[out.length - 1], ux = b[0] - a[0], uy = b[1] - a[1], vx = p[0] - b[0], vy = p[1] - b[1]; if (Math.abs(cross(ux, uy, vx, vy)) > 1e-9 || ux * vx + uy * vy < 0) break; out.pop(); }
      out.push(p.slice());
    }
    return out;
  }
  function simplifyPoints(points, tolerance, closed) {
    let src = points;
    if (closed && src.length > 1 && U.dist(src[0][0], src[0][1], src[src.length - 1][0], src[src.length - 1][1]) < 1e-6) src = src.slice(0, -1);
    const reduce = function (p) {
      if (p.length < 3) return p;
      const keep = new Set([0, p.length - 1]), stack = [[0, p.length - 1]];
      while (stack.length) {
        const range = stack.pop(), a = p[range[0]], b = p[range[1]], dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
        let furthest = -1, max = tolerance * tolerance;
        for (let i = range[0] + 1; i < range[1]; i++) { const q = p[i], t = len ? U.clamp(((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / len, 0, 1) : 0, d = Math.pow(q[0] - a[0] - dx * t, 2) + Math.pow(q[1] - a[1] - dy * t, 2); if (d > max) { max = d; furthest = i; } }
        if (furthest >= 0) { keep.add(furthest); stack.push([range[0], furthest], [furthest, range[1]]); }
      }
      return p.filter(function (v, i) { return keep.has(i); });
    };
    if (!closed) return reduce(src);
    if (src.length < 5) return src;
    const mid = Math.floor(src.length / 2), out = reduce(src.slice(0, mid + 1)).slice(0, -1).concat(reduce(src.slice(mid).concat([src[0]])).slice(0, -1));
    return out.length >= 3 ? out : src;
  }
  function roundRoute(points, radius, closed) {
    const p = cleanPoints(points), samples = [], f = function (p) { return p[0].toFixed(3) + ' ' + p[1].toFixed(3); };
    if (p.length < 2) return { d: p.length ? 'M' + f(p[0]) : '', samples: p };
    const corner = function (i) {
      const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length], da = U.dist(a[0], a[1], b[0], b[1]), dc = U.dist(c[0], c[1], b[0], b[1]), r = Math.min(typeof radius === 'function' ? radius(b, i) : radius, da * 0.4, dc * 0.4);
      return { b: b, round: r, before: [b[0] + (a[0] - b[0]) * r / (da || 1), b[1] + (a[1] - b[1]) * r / (da || 1)], after: [b[0] + (c[0] - b[0]) * r / (dc || 1), b[1] + (c[1] - b[1]) * r / (dc || 1)] };
    };
    const first = closed ? corner(0).after : p[0]; let d = 'M' + f(first); samples.push(first);
    for (let k = 1; k < p.length + (closed ? 1 : 0); k++) {
      if (!closed && k === p.length - 1) { d += 'L' + f(p[k]); samples.push(p[k]); continue; }
      const c = corner(k % p.length); d += 'L' + f(c.before); samples.push(c.before);
      if (c.round > 0) { d += 'Q' + f(c.b) + ' ' + f(c.after); for (let j = 1; j <= 8; j++) { const t = j / 8, u = 1 - t; samples.push([u * u * c.before[0] + 2 * u * t * c.b[0] + t * t * c.after[0], u * u * c.before[1] + 2 * u * t * c.b[1] + t * t * c.after[1]]); } }
    }
    return { d: d + (closed ? 'Z' : ''), samples: samples };
  }
  // 短区间即使横向只偏几像素，斜率也可能明显偏离八方向。保留亚像素误差，避免短钩。
  const axisSlope = Math.tan(3 * Math.PI / 180);
  function alignedLeg(dx, dy, tolerance) {
    const major = Math.max(Math.abs(dx), Math.abs(dy)), minor = Math.min(Math.abs(dx), Math.abs(dy));
    const diagonal = major - minor;
    return Math.min(minor, diagonal) < tolerance && (minor <= Math.max(.35, major * axisSlope) ||
      diagonal <= Math.max(.35, (major + minor) * axisSlope));
  }
  function octilinearOptions(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], sx = Math.sign(dx), sy = Math.sign(dy), m = Math.min(Math.abs(dx), Math.abs(dy)), out = [];
    if (alignedLeg(dx, dy, 8)) out.push([a, b]);
    out.push([a, [a[0] + sx * m, a[1] + sy * m], b], [a, [b[0] - sx * m, b[1] - sy * m], b]);
    if (Math.abs(dx) > Math.abs(dy)) { const l = (Math.abs(dx) - Math.abs(dy)) / 2; out.push([a, [a[0] + sx * l, a[1]], [b[0] - sx * l, b[1]], b]); }
    else { const l = (Math.abs(dy) - Math.abs(dx)) / 2; out.push([a, [a[0], a[1] + sy * l], [b[0], b[1] - sy * l], b]); }
    for (const t of [0.35, 0.5, 0.65]) { const x = a[0] + dx * t, y = a[1] + dy * t; out.push([a, [x, a[1]], [x, b[1]], b], [a, [a[0], y], [b[0], y], b]); }
    const seen = new Set();
    return out.map(cleanPoints).filter(function (p) { const key = p.map(function (v) { return v[0].toFixed(6) + ',' + v[1].toFixed(6); }).join(';'); if (seen.has(key)) return false; seen.add(key); return true; });
  }
  function diagramRoute(track, net, base) {
    const s = track.seg, a = base(net.stations[s.a].x, net.stations[s.a].y), b = base(net.stations[s.b].x, net.stations[s.b].y);
    const tangent = function (sid, other) {
      const p = base(net.stations[sid].x, net.stations[sid].y), end = base(net.stations[other].x, net.stations[other].y), len = U.dist(p[0], p[1], end[0], end[1]) || 1;
      let dx = (end[0] - p[0]) / len, dy = (end[1] - p[1]) / len, best = null, dot = 0.4;
      for (const id in net.segments) { const e = net.segments[id]; if (e.line !== s.line || e.id === s.id || (e.a !== sid && e.b !== sid)) continue; const o = net.stations[e.a === sid ? e.b : e.a], q = base(o.x, o.y), l = U.dist(p[0], p[1], q[0], q[1]) || 1, ox = (q[0] - p[0]) / l, oy = (q[1] - p[1]) / l, d = dx * ox + dy * oy; if (d < dot) { dot = d; best = [ox, oy]; } }
      if (best) { dx -= best[0]; dy -= best[1]; }
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4; return [Math.cos(angle), Math.sin(angle)];
    };
    const ta = tangent(s.a, s.b), tb = tangent(s.b, s.a), arm = Math.min(20, U.dist(a[0], a[1], b[0], b[1]) / 5);
    const aa = [a[0] + ta[0] * arm, a[1] + ta[1] * arm], bb = [b[0] + tb[0] * arm, b[1] + tb[1] * arm];
    let best = null;
    // 这一段和别的线实际相交：路线依次经过排版给出的交叉点，两条线在图上的相交位置与实际一致
    let via = base.via && base.via.get(s.a + '|' + s.b);
    if (!via && base.via) { const r = base.via.get(s.b + '|' + s.a); if (r) via = r.slice().reverse(); }
    const inspect = function (raw, radius, fallback) {
      const clean = cleanPoints(raw), rounded = roundRoute(clean, radius, false);
      let obstacles = 0;
      for (const node of base.nodes) {
        if (node.id === s.a || node.id === s.b) continue;
        for (let i = 1; i < rounded.samples.length; i++) {
          const p = rounded.samples[i - 1], q = rounded.samples[i], dx = q[0] - p[0], dy = q[1] - p[1], len = dx * dx + dy * dy;
          const t = len ? U.clamp(((node.p[0] - p[0]) * dx + (node.p[1] - p[1]) * dy) / len, 0, 1) : 0;
          if (U.dist(node.p[0], node.p[1], p[0] + t * dx, p[1] + t * dy) < 16) { obstacles++; break; }
        }
      }
      let length = 0; for (let i = 1; i < clean.length; i++) length += U.dist(clean[i - 1][0], clean[i - 1][1], clean[i][0], clean[i][1]);
      const score = obstacles * 1e6 + length + clean.length * 22 + (18 - radius) * 0.5 + (fallback ? 4 : 0);
      if (!best || score < best.score) best = { raw: clean, radius: radius, samples: rounded.samples, obstacles: obstacles, score: score };
    };
    if (via) {
      // 车站、交叉点与折点之间的每一小段都走八方向（已对齐时直接连）；没对齐时先走 45° 再走直线
      const pts = [a].concat(via.map(function (p) { return [p[0] + base.ox, p[1] + base.oy]; }), [b]), raw = [a];
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i], dx = q[0] - p[0], dy = q[1] - p[1], m = Math.min(Math.abs(dx), Math.abs(dy));
        if (!alignedLeg(dx, dy, 3)) raw.push([p[0] + Math.sign(dx) * m, p[1] + Math.sign(dy) * m]);
        raw.push(q);
      }
      inspect(raw, 14, false);
      return best;
    }
    for (const raw of octilinearOptions(a, b)) inspect(raw, 18, false);
    if (!best.obstacles) return best;
    for (const raw of octilinearOptions(aa, bb)) inspect([a].concat(raw, [b]), 14, false);
    if (best.obstacles) for (const offset of [20, -20, 36, -36, 64, -64, 96, -96, 160, -160, 256, -256]) {
      const x = (a[0] + b[0]) / 2 + offset, y = (a[1] + b[1]) / 2 + offset;
      inspect([a, [a[0], y], [b[0], y], b], 18, false);
      inspect([a, [x, a[1]], [x, b[1]], b], 18, false);
    }
    if (best.obstacles) for (const tolerance of [24, 10, 3, 0.5, 0]) {
      const skeleton = (tolerance ? simplifyPoints(track.screen, tolerance, false) : track.screen).slice(), raw = [a];
      skeleton[0] = a; skeleton[skeleton.length - 1] = b;
      for (let i = 1; i < skeleton.length; i++) { const options = octilinearOptions(skeleton[i - 1], skeleton[i]); const choice = options[Math.abs(skeleton[i][0] - skeleton[i - 1][0]) > Math.abs(skeleton[i][1] - skeleton[i - 1][1]) ? 0 : 1] || options[0]; raw.push.apply(raw, choice.slice(1)); }
      for (const radius of [14, 5, 0]) inspect(raw, radius, true);
      if (!best.obstacles) break;
    }
    // 地图拉直后不让区间穿过无关站标，避免制造不存在的换乘。
    for (let pass = 0; pass < 6 && best.obstacles; pass++) {
      const raw = best.raw;
      for (let i = 1; i < raw.length; i++) {
        const p = raw[i - 1], q = raw[i], len = U.dist(p[0], p[1], q[0], q[1]); if (len < 1) continue;
        const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
        for (const node of base.nodes) {
          if (node.id === s.a || node.id === s.b) continue;
          const along = (node.p[0] - p[0]) * ux + (node.p[1] - p[1]) * uy, normal = -(node.p[0] - p[0]) * uy + (node.p[1] - p[1]) * ux;
          if (along < 0 || along > len || Math.abs(normal) >= 16) continue;
          const t0 = Math.max(0, along - 32), t1 = Math.min(len, along + 32), a = [p[0] + ux * t0, p[1] + uy * t0], b = [p[0] + ux * t1, p[1] + uy * t1];
          for (const side of [32, -32, 64, -64]) inspect(raw.slice(0, i).concat([a, [a[0] - uy * side, a[1] + ux * side], [b[0] - uy * side, b[1] + ux * side], b], raw.slice(i)), 14, true);
        }
      }
      if (raw === best.raw) break;
    }
    return best;
  }

  function projection(net, lay, spacing) {
    const unit = UNIT * spacing;
    const identity = function (size) { return { knots: [[0, 0], [size, size]], map: function (x) { return x; } }; };
    const ax = identity(CM.CFG.W);
    const ay = identity(CM.CFG.H);
    const base = function (x, y) { const q = base.snap && base.snap.get(x + ',' + y); return q ? [q[0] + base.ox, q[1] + base.oy] : [ax.map(x) * unit / lay.L + base.ox, ay.map(y) * unit / lay.L + base.oy]; };
    base.ox = 0; base.oy = 0; base.scale = unit / lay.L; base.ax = ax; base.ay = ay;
    // 两种模式的站点使用同一比例，不能逐轴或局部拉伸站距；简洁图只把接近同一直线的车站对齐（见 straighten）。
    base.path = function (pts, closed) {
      if (!pts.length) return [];
      const out = [base(pts[0][0], pts[0][1])];
      for (let i = 1; i < pts.length + (closed ? 1 : 0); i++) {
        const a = pts[i - 1], b = pts[i % pts.length], cuts = [1];
        cuts.sort(function (a, b) { return a - b; });
        let last = -1;
        for (const t of cuts) { if (t - last < 1e-8) continue; out.push(base(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)); last = t; }
      }
      return out;
    };
    return base;
  }

  // 简洁图的站位（v2.7）：交给 NetLayout，线路走八方向、站距基本均匀（见 netlayout.js）
  function straighten(net, lay, base, spacing) {
    const pos = CM.NetLayout.solve(lay, net, UNIT * 0.9 * spacing);
    base.via = pos.via || null; base.virt = pos.virt || null;   // 两条线实际相交的点（见 netlayout.js crossings）
    base.magnify = pos.warp || null;
    base.snap = new Map();
    for (const sid of lay.st) { const s = net.stations[sid]; base.snap.set(s.x + ',' + s.y, pos.get(sid)); }
  }

  // 地理线网中，地形、实际轨道和车站共用等比例投影；不移动岸线或省略小水面。
  // 打开线网图默认先看地理线网（v2.7 玩家反馈：它和实际走向一致），切到线路图后本次游戏内记住
  let showTerrain = true, geographic = true;
  function terrainSVG(net, lay, base, boxes) {
    if (!geographic) return '';
    const Geo = CM.Geo, city = game() && game().city;
    if (!Geo || !Geo.view('water') || !lay.L) return '';
    const f = function (v) { return v.toFixed(2); };
    const points = function (p, closed) {
      const src = []; for (let k = 0; k + 1 < p.length; k += 2) src.push([p[k], p[k + 1]]);
      const out = base.path(src, closed);
      return out.length ? pathPoints(out) : '';
    };
    const polygon = function (feat) { return feat.rings.map(function (r) { const d = points(r.p, true); return d ? d + 'Z' : ''; }).join(''); };
    const inMap = function (b) { return b && b[2] >= 0 && b[0] <= CM.CFG.W && b[3] >= 0 && b[1] <= CM.CFG.H; };
    const named = [];
    const features = function (feats, cls) {
      let out = '';
      for (const feat of feats) {
        if (!inMap(feat.bbox)) continue;
        const d = polygon(feat, cls);
        if (d) out += '<path class="' + cls + '" fill-rule="evenodd" d="' + d + '"/>';
        if (cls === 'nm-water' && feat.name && feat.rings.length) {
          const p = feat.rings[0].p, k = Math.floor(p.length / 4) * 2;
          if (k + 1 < p.length) named.push({ name: feat.name, q: base(p[k], p[k + 1]), size: (feat.bbox[2] - feat.bbox[0]) * (feat.bbox[3] - feat.bbox[1]) });
        }
      }
      return out;
    };
    const greenFeats = Geo.view('reserves').concat(Geo.view('woods'), Geo.view('parks'));
    const green = features(greenFeats, 'nm-green');
    let water = features(Geo.view('water'), 'nm-water'), rivers = '';
    // 历史上尚未填出的土地仍是水面，沿用城市系统当前年份的几何。
    if (city && city.reclaimWater) water += features(city.reclaimWater(), 'nm-water');
    for (const river of Geo.waterLines) {
      if (!inMap(river.bbox)) continue;
      // 地理模式直接绘制原河道及其等比例宽度。
      const d = points(river.p); if (!d) continue;
      rivers += '<path d="' + d + '" stroke-width="' + f(Math.max(river.w, 0.05) * base.scale) + '"/>';
      const k = Math.floor(river.p.length / 4) * 2;
      if (river.name && k + 1 < river.p.length) named.push({ name: river.name, q: base(river.p[k], river.p[k + 1]), size: river.p.length });
    }
    const labels = waterLabels(named, lay, boxes);
    const a = base(0, 0), b = base(CM.CFG.W, CM.CFG.H);
    const clip = '<rect x="' + f(a[0]) + '" y="' + f(a[1]) + '" width="' + f(b[0] - a[0]) + '" height="' + f(b[1] - a[1]) + '"/>';
    return '<defs><clipPath id="nmGeoClip">' + clip + '</clipPath></defs>' +
      '<g class="nm-terrain" clip-path="url(#nmGeoClip)" stroke-linejoin="round" stroke-linecap="round">' + green + water + '<g class="nm-river" fill="none">' + rivers + '</g>' + labels + '</g>';
  }
  // 水系名称：大的优先，最多 6 个，避开车站、线路和站名
  function waterLabels(named, lay, boxes) {
    let labels = ''; const seen = new Set();
    named.sort(function (a, b) { return b.size - a.size; });
    for (const item of named) {
      const q = item.q;
      if (seen.has(item.name) || seen.size >= 6 || q[0] < 0 || q[0] > lay.vw || q[1] < 0 || q[1] > lay.vh) continue;
      const tw = item.name.length * 13 + 6, box = [q[0] - tw / 2, q[1] - 9, q[0] + tw / 2, q[1] + 9];
      if (boxes.some(function (b) { return Math.min(box[2], b[2]) > Math.max(box[0], b[0]) && Math.min(box[3], b[3]) > Math.max(box[1], b[1]); })) continue;
      seen.add(item.name); boxes.push(box);
      labels += '<text x="' + q[0].toFixed(2) + '" y="' + (q[1] + 4.5).toFixed(2) + '" text-anchor="middle" class="nm-wlabel">' + U.esc(item.name) + '</text>';
    }
    return labels;
  }

  // ---------------- 线路图的江河湖海底图（v2.7） ----------------
  // 底图不影响站位。
  // ① 水面轮廓：城市水域栅格里的湖海、江面和尚未填海的海域（不含按线画的河）按格算水面比例，描 0.5 等值线，
  //    得到互不重叠的整体轮廓（数据里的填海区是一条条细带，逐块画会变成梳齿，几块重叠的水面还会互相抠空）；
  //    太小的水塘、小岛不画，再在地理坐标里简化、切角、加密。按线画的河只取最长的十来条有名河流，画成水带。
  //    结果按城市、地形年份和站距缓存；回放各帧用同一组顶点、只是比例不同，可以逐点过渡。
  // ② 不变形（v3.1 玩家反馈陆地和水系不要被拉扯；v3.7 再次反馈后完全不变形）：与车站同一个等比缩放（netlayout.js scaleMap），
  //    水面、河流保持真实形状，不随八方向排版对车站的挪动做任何局部贴合。
  let wOutline = null, wShapes = null;
  function waterOutline(city) {
    const key = (CM.DATA.city || '') + '|' + city.W + 'x' + city.H + '|' + city.terrainYear;
    if (wOutline && wOutline.key === key) return wOutline;
    // 按水域栅格的原始精度（每格 4×4 个采样，约 62 m）描线：一两百米宽的江面（如巴黎塞纳河、东京隅田川）也是连续的一条，不会断成碎块被当成小水塘去掉
    const R = city.FS, sub = city.FS / R, W = city.W * R, H = city.H * R, FW = city.FW, wm = city.wmask, GW = W + 2, GH = H + 2, v = new Float32Array(GW * GH);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let n = 0;
      for (let sy = 0; sy < sub; sy++) { const row = (y * sub + sy) * FW + x * sub; for (let sx = 0; sx < sub; sx++) { const id = wm[row + sx]; if (id && (id <= 30000 || id > 60000)) n++; } }
      v[(y + 1) * GW + x + 1] = n / (sub * sub);
    }
    // 等值线（marching squares）：格点 (i, j) 是第 (i-1, j-1) 个采样的中心，换回地图格坐标要除以 R；四周补一圈陆地，轮廓都是闭合的
    const T = 0.5, pts = new Map(), segs = [], at = new Map();
    const hp = function (i, j) { const k = (j * GW + i) * 2; if (!pts.has(k)) { const a = v[j * GW + i], b = v[j * GW + i + 1]; pts.set(k, [(i + (T - a) / (b - a) - 0.5) / R, (j - 0.5) / R]); } return k; };
    const vp = function (i, j) { const k = (j * GW + i) * 2 + 1; if (!pts.has(k)) { const a = v[j * GW + i], b = v[(j + 1) * GW + i]; pts.set(k, [(i - 0.5) / R, (j + (T - a) / (b - a) - 0.5) / R]); } return k; };
    const seg = function (k1, k2) { const s = segs.length >> 1; segs.push(k1, k2); for (const k of [k1, k2]) { const l = at.get(k); if (l) l.push(s); else at.set(k, [s]); } };
    for (let j = 0; j + 1 < GH; j++) for (let i = 0; i + 1 < GW; i++) {
      const va = v[j * GW + i], vb = v[j * GW + i + 1], vc = v[(j + 1) * GW + i + 1], vd = v[(j + 1) * GW + i];
      const idx = (va >= T ? 8 : 0) | (vb >= T ? 4 : 0) | (vc >= T ? 2 : 0) | (vd >= T ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      if (idx === 1 || idx === 14) seg(vp(i, j), hp(i, j + 1));
      else if (idx === 2 || idx === 13) seg(hp(i, j + 1), vp(i + 1, j));
      else if (idx === 3 || idx === 12) seg(vp(i, j), vp(i + 1, j));
      else if (idx === 4 || idx === 11) seg(hp(i, j), vp(i + 1, j));
      else if (idx === 6 || idx === 9) seg(hp(i, j), hp(i, j + 1));
      else if (idx === 7 || idx === 8) seg(hp(i, j), vp(i, j));
      else {   // 鞍点：按中心值决定哪两角相连
        const mid = (va + vb + vc + vd) / 4 >= T;
        if ((idx === 5) === mid) { seg(hp(i, j), vp(i, j)); seg(hp(i, j + 1), vp(i + 1, j)); } else { seg(hp(i, j), vp(i + 1, j)); seg(vp(i, j), hp(i, j + 1)); }
      }
    }
    const used = new Uint8Array(segs.length >> 1), rings = [];
    for (let s0 = 0; s0 < used.length; s0++) {
      if (used[s0]) continue;
      used[s0] = 1; const start = segs[2 * s0]; let cur = segs[2 * s0 + 1]; const ring = [pts.get(start)];
      while (cur !== start) {
        ring.push(pts.get(cur));
        let nx = -1; for (const s of at.get(cur)) if (!used[s]) { nx = s; break; }
        if (nx < 0) break;
        used[nx] = 1; cur = segs[2 * nx] === cur ? segs[2 * nx + 1] : segs[2 * nx];
      }
      if (ring.length >= 4) rings.push(ring);
    }
    wOutline = { key: key, rings: rings };
    return wOutline;
  }
  function waterShapes(city, med) {
    const O = waterOutline(city), key = O.key + '|' + med.toFixed(3);
    if (wShapes && wShapes.key === key) return wShapes;
    const Geo = CM.Geo, W = CM.CFG.W, H = CM.CFG.H, polys = [], rivers = [], named = [];
    const flat = function (pts) { const f = new Float64Array(pts.length * 2); for (let i = 0; i < pts.length; i++) { f[2 * i] = pts[i][0]; f[2 * i + 1] = pts[i][1]; } return f; };
    // 切角两遍让轮廓圆润，再加密到约 0.2 个站距一个点，避免变形后的长直边切穿岸边。
    // 简化和切角都只在约 50 m 内改动岸线（tol）：沿岸的线路离水面常常只有几十米，改动大了水面会盖到线路和车站上
    const tol = Math.min(med * 0.15, 0.2);
    const smooth = function (pts, closed) {
      let out = pts;
      for (let it = 0; it < 2; it++) {
        const n = out.length, next = closed ? [] : [out[0]];
        for (let i = 0; i < (closed ? n : n - 1); i++) { const a = out[i], b = out[(i + 1) % n]; next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
        if (!closed) next.push(out[n - 1]);
        out = next;
      }
      const step = med * 0.2, dense = [];
      for (let i = 0; i < out.length; i++) {
        const a = out[i], b = out[i + 1] || (closed ? out[0] : null); dense.push(a); if (!b) break;
        const n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
        for (let k = 1; k <= n; k++) { const t = k / (n + 1); dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      }
      return dense;
    };
    // 水面：面积不到约两个站距见方、又不狭长的不画（小水塘、小岛）
    for (const ring of O.rings) {
      let s = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; s += a[0] * b[1] - b[0] * a[1]; x0 = Math.min(x0, a[0]); x1 = Math.max(x1, a[0]); y0 = Math.min(y0, a[1]); y1 = Math.max(y1, a[1]); }
      if (Math.abs(s) / 2 < med * med * 2 && Math.max(x1 - x0, y1 - y0) < med * 2.5) continue;
      const simp = simplifyPoints(ring, tol, true); if (simp.length < 3) continue;
      polys.push(flat(smooth(simp, true)));
    }
    const inMap = function (b) { return b && b[2] >= 0 && b[0] <= W && b[3] >= 0 && b[1] <= H; };
    // 按线画的河：有名字的河、运河（细溪、排水沟不画）。同名的河在数据里常被切成好几段（如广州「珠江」穿过市中心的几段），
    // 按名字合计长度取最长的 12 条河，每条河的各段都画——江面窄到描不出来的河道（如二沙岛北侧的珠江）靠它显示。
    // 水带宽度按长度定，最长的约 10 px（如黄浦江），短的约 5 px，比线路（11 px）细，离河几十米的线路不会被水带盖住
    const lineLen = function (p) { let len = 0; for (let k = 2; k + 1 < p.length; k += 2) len += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]); return len; };
    const byName = new Map();
    for (const r of Geo.waterLines) {
      if (!r.name || r.w < 0.08 || !inMap(r.bbox)) continue;
      let o = byName.get(r.name); if (!o) byName.set(r.name, o = { name: r.name, len: 0, parts: [] });
      const len = lineLen(r.p); o.len += len; o.parts.push({ r: r, len: len });
    }
    const main = Array.from(byName.values()).filter(function (o) { return o.len >= med * 4; }).sort(function (a, b) { return b.len - a.len; }).slice(0, 12);
    const maxLen = main.length ? main[0].len : 1;
    for (const o of main) {
      const w = 5 + 5 * Math.sqrt(o.len / maxLen);
      for (const part of o.parts) {
        const src = []; for (let k = 0; k + 1 < part.r.p.length; k += 2) src.push([part.r.p[k], part.r.p[k + 1]]);
        const simp = simplifyPoints(src, tol, false); if (simp.length < 2) continue;
        rivers.push({ p: flat(smooth(simp, false)), w: w });
      }
      const top = o.parts.reduce(function (a, b) { return b.len > a.len ? b : a; }), k = Math.floor(top.r.p.length / 4) * 2;
      named.push({ name: o.name, x: top.r.p[k], y: top.r.p[k + 1], size: o.len * 0.5 });
    }
    for (const f of Geo.view('water')) {
      if (!f.name || !inMap(f.bbox) || (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]) < med * med * 4 || !f.rings.length) continue;
      const p = f.rings[0].p, k = Math.floor(p.length / 4) * 2; if (k + 1 < p.length) named.push({ name: f.name, x: p[k], y: p[k + 1], size: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]) });
    }
    // 地图边框（变形后裁掉框外：框外没有地理数据）
    const edge = [], st = Math.max(med, 2);
    for (let x = 0; x < W; x += st) edge.push([x, 0]);
    for (let y = 0; y < H; y += st) edge.push([W, y]);
    for (let x = W; x > 0; x -= st) edge.push([x, H]);
    for (let y = H; y > 0; y -= st) edge.push([0, y]);
    wShapes = { key: key, polys: polys, rivers: rivers, named: named, edge: flat(edge) };
    return wShapes;
  }
  // 水面只做整体变换（v3.7 玩家要求：水面不要变形）：没有排版用的等比缩放时，按车站的地理、图上位置求一个最小二乘的等比缩放加平移（不旋转、不局部变形）
  function rigidFit(G, P) {
    const N = G.length; let gx0 = 0, gy0 = 0, qx0 = 0, qy0 = 0, num = 0, den = 0;
    for (let i = 0; i < N; i++) { gx0 += G[i][0]; gy0 += G[i][1]; qx0 += P[i][0]; qy0 += P[i][1]; }
    gx0 /= N; gy0 /= N; qx0 /= N; qy0 /= N;
    for (let i = 0; i < N; i++) { const ax = G[i][0] - gx0, ay = G[i][1] - gy0; num += ax * (P[i][0] - qx0) + ay * (P[i][1] - qy0); den += ax * ax + ay * ay; }
    const sc = den > 1e-9 && num > 0 ? num / den : 1, tx = qx0 - sc * gx0, ty = qy0 - sc * gy0;
    return function (x, y) { return [sc * x + tx, sc * y + ty]; };
  }
  // mag：排版用的等比缩放（地理 → 图上；见 netlayout.js scaleMap）。水面只按它整体缩放平移，不做任何局部变形
  function waterLayer(city, G, P, med, mag) {
    if (!CM.Geo || !CM.Geo.view('water') || !city || !city.wmask || G.length < 2) return null;
    const S = waterShapes(city, med);
    const warp = mag || rigidFit(G, P);
    const map = function (f) { const o = new Float32Array(f.length); for (let k = 0; k + 1 < f.length; k += 2) { const q = warp(f[k], f[k + 1]); o[k] = q[0]; o[k + 1] = q[1]; } return o; };
    return { polys: S.polys.map(map), rivers: S.rivers.map(function (r) { return { p: map(r.p), w: r.w }; }), named: S.named.map(function (n) { return { name: n.name, q: warp(n.x, n.y), size: n.size }; }), edge: map(S.edge) };
  }
  // 线网的站距中位数（地理坐标）
  const medianSpacing = function (lens) { lens = lens.slice().sort(function (a, b) { return a - b; }); return Math.max(0.5, lens[lens.length >> 1] || 1); };
  function schematicWaterSVG(net, lay, base, boxes) {
    const G = [], P = [];
    for (const sid of lay.st) { const s = net.stations[sid]; G.push([s.x, s.y]); P.push(base(s.x, s.y)); }
    if (base.virt) for (const v of base.virt) { G.push(v.g); P.push([v.p[0] + base.ox, v.p[1] + base.oy]); }   // 两条线的交叉点也跟着排版走
    const L = waterLayer(game() && game().city, G, P, medianSpacing(lay.edges.map(function (e) { return e.geo; })), base.warp);
    if (!L) return '';
    // 变形后在图上按 0.7 px 再简化一次，加密出来的点不全写进 SVG
    const d = function (f, closed) {
      const pts = []; for (let k = 0; k + 1 < f.length; k += 2) pts.push([f[k], f[k + 1]]);
      const q = pts.length > 8 ? simplifyPoints(pts, 0.7, closed) : pts;
      let s = ''; for (let k = 0; k < q.length; k++) s += (k ? 'L' : 'M') + q[k][0].toFixed(1) + ' ' + q[k][1].toFixed(1); return s + (closed ? 'Z' : '');
    };
    let water = ''; for (const p of L.polys) water += d(p, true);
    // 同一条河的各段（宽度相同、前后相连地放在一起）合成一个路径，伦敦这类有几百段运河的城市不至于生成几百个元素
    let rivers = '', run = '', rw = -1;
    for (const r of L.rivers) { if (r.w !== rw && run) { rivers += '<path d="' + run + '" stroke-width="' + rw.toFixed(1) + '"/>'; run = ''; } rw = r.w; run += d(r.p, false); }
    if (run) rivers += '<path d="' + run + '" stroke-width="' + rw.toFixed(1) + '"/>';
    return '<defs><clipPath id="nmSchClip"><path d="' + d(L.edge, true) + '"/></clipPath></defs>' +
      '<g class="nm-terrain schem" clip-path="url(#nmSchClip)" stroke-linejoin="round" stroke-linecap="round">' + (water ? '<path class="nm-water" fill-rule="evenodd" d="' + water + '"/>' : '') +
      '<g class="nm-river" fill="none">' + rivers + '</g>' + waterLabels(L.named, lay, boxes) + '</g>';
  }

  // ---------------- 绘制 ----------------
  const UNIT = 96;
  const LABEL_SIZE = 20;
  const TYPE_NAME = { underground: '地下', surface: '地面', elevated: '高架' };
  const pathPoints = function (pts) { const digits = geographic ? 2 : 3; return 'M' + pts.map(function (p) { return p[0].toFixed(digits) + ' ' + p[1].toFixed(digits); }).join('L'); };
  function routeD(entry) { return entry.route ? roundRoute(entry.route.raw, entry.route.radius, false).d : pathPoints(entry.screen); }
  const sysK = (net, lid) => M.sysLook(net.lines[lid])?.k || 1;
  function sysLayer(style, d, color, width, edge) {
    if (edge && style?.kind === 'edge') return '<path d="' + d + '" stroke="' + M.sysEdgeCol(color) + '" stroke-width="' + (width + 4) + '"/>';
    if (!edge && style?.kind === 'hollow') return '<path d="' + d + '" stroke="' + M.sysCoreCol(color) + '" stroke-width="' + (width * 0.46) + '"/>';
    return '';
  }
  function geoSeg(entry, base, net, width) {
    const s = entry.seg, L = net.lines[s.line], style = M.sysLook(L), color = AX.line(L), d = routeD(entry);
    let out = '<g data-line="' + s.line + '" data-segment="' + s.id + '"' + (style ? ' data-sys="' + style.id + '"' : '') + '><title>' +
      U.esc(L.name + ' · ' + (style ? style.name + ' · ' : '') + TYPE_NAME[s.type] + '区间') + '</title>' +
      sysLayer(style, d, color, width, true) + '<path d="' + d + '" stroke="' + color + '" stroke-width="' + width + '"/>' + sysLayer(style, d, color, width, false);
    if (s.type === 'elevated' && style?.kind !== 'hollow') out += '<path d="' + d + '" class="nm-elev"/>';
    else if (s.type === 'surface' && style?.kind !== 'hollow') out += '<path d="' + d + '" class="nm-surf"/>';
    return out + '</g>';
  }
  // 将并排行道的站台包在一个圆角外框内，避免连接底形与圆形站标叠出双重轮廓。
  const LEVEL_ROWS = ['elevated', 'surface', 'underground'], LEVEL_COL = { elevated: '#f59f45', surface: '#4fbf7f', underground: '#6f9bff' };
  function levelBadge(x, y, hh, types) {
    const f = function (v) { return v.toFixed(1); }, w = hh * 0.9, bw = w * 0.62, bh = hh * 0.17, gap = (hh - 3 * bh) / 4;
    let out = '<g class="nm-lv"><rect x="' + f(x - w / 2) + '" y="' + f(y - hh / 2) + '" width="' + f(w) + '" height="' + f(hh) + '" rx="' + f(hh * 0.24) + '" fill="#25334a" stroke="#fff" stroke-width="1.4"/>';
    for (let k = 0; k < 3; k++) out += '<rect x="' + f(x - bw / 2) + '" y="' + f(y - hh / 2 + gap + k * (bh + gap)) + '" width="' + f(bw) + '" height="' + f(bh) + '" rx="' + f(bh / 2) + '" fill="' + (types.indexOf(LEVEL_ROWS[k]) >= 0 ? LEVEL_COL[LEVEL_ROWS[k]] : 'rgba(255,255,255,0.18)') + '"/>';
    return out + '</g>';
  }
  // 线路风格的换乘站（本游戏自己的设计），都带各线路的颜色
  // 按线路分段的圆环：一条线时是整圈
  function lineRing(cx, cy, R, cols, w, gap, cap) {
    const f = function (v) { return v.toFixed(2); }, n = cols.length;
    if (n < 2) return '<circle cx="' + f(cx) + '" cy="' + f(cy) + '" r="' + f(R) + '" fill="none" stroke="' + cols[0] + '" stroke-width="' + f(w) + '"/>';
    return cols.map(function (c, k) {
      const a0 = -Math.PI / 2 + k * Math.PI * 2 / n + gap / 2, a1 = -Math.PI / 2 + (k + 1) * Math.PI * 2 / n - gap / 2;
      return '<path d="M' + f(cx + Math.cos(a0) * R) + ' ' + f(cy + Math.sin(a0) * R) + 'A' + f(R) + ' ' + f(R) + ' 0 ' + (a1 - a0 > Math.PI ? 1 : 0) + ' 1 ' + f(cx + Math.cos(a1) * R) + ' ' + f(cy + Math.sin(a1) * R) + '" fill="none" stroke="' + c + '" stroke-width="' + f(w) + '" stroke-linecap="' + cap + '"/>';
    }).join('');
  }
  function xferArrows(cx, cy, gs) {
    const f = function (v) { return v.toFixed(1); }, h0 = gs * 0.42, hd = gs * 0.52;
    return '<path class="nm-xg" d="M' + f(cx - gs) + ' ' + f(cy - h0) + 'L' + f(cx + gs) + ' ' + f(cy - h0) + 'L' + f(cx + gs - hd) + ' ' + f(cy - h0 - hd) + 'M' + f(cx + gs) + ' ' + f(cy + h0) + 'L' + f(cx - gs) + ' ' + f(cy + h0) + 'L' + f(cx - gs + hd) + ' ' + f(cy + h0 + hd) + '"/>';
  }
  // 换乘站和地图上一样：深色外环、白底、按线路分段的色环、中间换乘箭头（比例同 render.js）。并排车道时放大到盖住所有车道（v2.7）
  function plainHub(cx, cy, cols, r) {
    const f = function (v) { return v.toFixed(2); }, d = 'M' + f(cx) + ' ' + f(cy) + 'L' + f(cx) + ' ' + f(cy);
    return '<path class="nm-xo" d="' + d + '" stroke-width="' + f(2 * r * 1.15) + '"/><path class="nm-xf" d="' + d + '" stroke-width="' + f(2 * r * 0.85) + '"/>' + lineRing(cx, cy, r * 0.72, cols, r * 0.2, cols.length > 1 ? 0.22 : 0, 'butt') + xferArrows(cx, cy, r * 0.36);
  }
  // 换乘站的中心与半径：盖住本站所有车道
  function hubGeom(x, y, anchors) {
    const pts = anchors && anchors.length ? anchors : [[x, y]];
    let far = 0, ax = 0, ay = 0;
    for (const p of pts) { ax += p[0]; ay += p[1]; for (const q of pts) far = Math.max(far, U.dist(p[0], p[1], q[0], q[1])); }
    return { x: ax / pts.length, y: ay / pts.length, r: Math.max(geographic ? 11 : 12.5, far / 2 + (geographic ? 7 : 9)) };
  }
  function geoPlatform(cx, cy, dx, dy, color, mate) {
    const length = Math.max(10, Math.hypot(dx, dy)), angle = Math.atan2(dy, dx) * 180 / Math.PI;
    const colors = mate ? [color, mate] : [color];
    let out = '<g transform="translate(' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ') rotate(' + angle.toFixed(2) + ')">';
    for (let j = 0; j < colors.length; j++) {
      // 地理线路图和导出图共用同一组外、内、内、外轨道。
      const track = y => 'M' + -length + ' ' + y + 'h' + (2 * length);
      const y = j ? 2 : 6, path = mate ? track(-y) + track(y) : track(0);
      out += '<path d="' + path + '" stroke="' + colors[j] + '" stroke-width="' + (mate ? 4 : 14) + '" stroke-opacity=".36" stroke-linecap="round"/>';
      out += '<path d="' + path + '" stroke="' + colors[j] + '" stroke-width="' + (mate ? 2 : 3) + '"/>';
    }
    return out + '<circle fill="white" r="3.6" stroke="#263c51" stroke-opacity=".5" stroke-width=".9"/></g>';
  }
  function geoHub(s, net, lines, base, tip) {
    const color = lid => AX.line(net.lines[lid]);
    let out = '<g class="nm-x nm-platforms" data-st="' + s.id + '" data-lines="' + lines.join(' ') + '"><title>' + U.esc(tip) + '</title>';
    for (const p of CM.Renderer.platformsOf(net, s, lines)) {
      const ca = Math.cos(p.a), sa = Math.sin(p.a), x = s.x + ca * p.al - sa * p.off, y = s.y + sa * p.al + ca * p.off;
      const len = M.platHalfOf(s, CM.R.lineFormOf(p.lid, net), p.lid);
      const q = base(x, y), end = base(x + ca * len, y + sa * len);
      if (p.lane) {
        const origin = base(...M.platPt(s, p.lid));
        const gap = Math.max(0, 15 * Math.abs(p.lane) - Math.hypot(q[0] - origin[0], q[1] - origin[1])) * Math.sign(p.lane);
        q[0] -= sa * gap; q[1] += ca * gap; end[0] -= sa * gap; end[1] += ca * gap;
      }
      out += geoPlatform(q[0], q[1], end[0] - q[0], end[1] - q[1], color(p.lid), p.mate && color(p.mate));
    }
    return out + '</g>';
  }
  function stationMark(s, x, y, lines, net, inter, tip, anchors, levels) {
    const attrs = 'data-st="' + s.id + '" data-lines="' + lines.join(' ') + '"', f = function (v) { return v.toFixed(1); };
    // 分层站台至少有两条线路，总是换乘站标志
    const lane = anchors && anchors.length === 1 ? anchors[0] : [x, y];
    if (!inter) return '<circle ' + attrs + ' cx="' + f(lane[0]) + '" cy="' + f(lane[1]) + '" r="' + (geographic ? 6.5 : 7.2) + '" class="nm-st" stroke="' + AX.line(net.lines[lines[0]]) + '"><title>' + U.esc(tip) + '</title></circle>';
    const G = hubGeom(x, y, anchors);
    let out = '<g ' + attrs + ' class="nm-x"><title>' + U.esc(tip) + '</title>';
    const cols = lines.map(function (l) { return AX.line(net.lines[l]); });
    out += plainHub(G.x, G.y, cols, G.r);
    if (levels && levels.length > 1) out += levelBadge(G.x + G.r * 0.9, G.y - G.r * 0.9, 15, levels);
    return out + '</g>';
  }
  // 站名采用实际字体量宽；空间网格让密集线网的避让只查询邻近占位。
  function labelIndex() {
    const cells = new Map(), boxes = [], cell = 64;
    const keys = function (b, visit) {
      for (let x = Math.floor(b[0] / cell); x <= Math.floor(b[2] / cell); x++) for (let y = Math.floor(b[1] / cell); y <= Math.floor(b[3] / cell); y++) visit(x + ':' + y);
    };
    return {
      boxes: boxes,
      add: function (b, weight) {
        const o = { b: b, weight: weight || 1 }; boxes.push(b);
        keys(b, function (key) { if (!cells.has(key)) cells.set(key, []); cells.get(key).push(o); });
      },
      overlap: function (b) {
        let score = 0; const seen = new Set();
        keys(b, function (key) { for (const o of cells.get(key) || []) {
          if (seen.has(o)) continue; seen.add(o);
          const w = Math.min(b[2], o.b[2]) - Math.max(b[0], o.b[0]), hh = Math.min(b[3], o.b[3]) - Math.max(b[1], o.b[1]);
          if (w > 0 && hh > 0) score += w * hh * o.weight;
        } });
        return score;
      }
    };
  }
  function stationText(name, measure) {
    if (CM.I18n) name=CM.I18n.text(String(name));
    const chars = CM.I18n && CM.I18n.get()==='en' && !/[\u3400-\u9fff]/.test(name) ? (name.match(/[^\s-]+(?:-|\s+|$)/g)||[name]) : Array.from(String(name)), width = measure.measureText(name).width;
    if (width <= 112) return [String(name)];
    const count = Math.ceil(width / 112), target = width / count, rows = [];
    let row = '';
    for (const c of chars) {
      if (row && measure.measureText(row + c).width > target + measure.measureText(c).width * 0.4 && rows.length < count - 1) { rows.push(row.trim()); row = ''; }
      row += c;
    }
    if (row) rows.push(row.trim());
    return rows;
  }
  // 以简洁图的直线走廊分配行道，包含不同区间之间的局部重合，而非只比较整段真实几何。
  function parallelRoutes(tracks, net, base) {
    const channels = new Map(), bundles = [], ends = new Map(), stationLines = new Map(), stationAnchors = new Map();
    const EPS = 1e-6, GAP = 12.5;
    const addEnd = function (sid, track, start) {
      let lines = ends.get(sid); if (!lines) { lines = new Map(); ends.set(sid, lines); }
      let list = lines.get(track.seg.line); if (!list) { list = []; lines.set(track.seg.line, list); }
      list.push({ track: track, start: start });
    };
    for (const track of tracks) {
      const raw = track.route.raw, legs = [];
      for (let i = 1; i < raw.length; i++) {
        const a = raw[i - 1], b = raw[i], length = U.dist(a[0], a[1], b[0], b[1]);
        if (length < EPS) continue;
        const dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length;
        const reverse = dx < -EPS || Math.abs(dx) < EPS && dy < 0, ux = reverse ? -dx : dx, uy = reverse ? -dy : dy;
        const nx = -uy, ny = ux, at = nx * a[0] + ny * a[1];
        const key = Math.round(ux * 1e6) + ':' + Math.round(uy * 1e6) + ':' + Math.round(at * 1e5);
        const t0 = ux * a[0] + uy * a[1], t1 = ux * b[0] + uy * b[1];
        const leg = { a: a, b: b, dx: dx, dy: dy, nx: nx, ny: ny, lo: Math.min(t0, t1), hi: Math.max(t0, t1), line: track.seg.line, offset: 0 };
        if (!channels.has(key)) channels.set(key, []); channels.get(key).push(leg); legs.push(leg);
      }
      track.legs = legs;
      addEnd(track.seg.a, track, true); addEnd(track.seg.b, track, false);
    }
    for (const legs of channels.values()) {
      legs.sort(function (a, b) { return a.lo - b.lo || a.hi - b.hi; });
      // 找出在这条直线上有重合的线路；一条线路在同一条直线上始终走同一个车道，不在站点前后换道（否则会折出小弯钩）
      const shared = new Set(); let group = [], hi = -Infinity;
      const collect = function () { const ls = new Set(group.map(function (leg) { return leg.line; })); if (ls.size > 1) ls.forEach(function (l) { shared.add(l); }); };
      for (const leg of legs) {
        // 仅在一个点相交或接触不能视作共用走廊。
        if (leg.lo >= hi - EPS && group.length) { collect(); group = []; hi = -Infinity; }
        group.push(leg); hi = Math.max(hi, leg.hi);
      }
      if (group.length) collect();
      if (shared.size < 2) continue;
      const bundle = { lines: M.sortIds(Array.from(shared)), legs: legs.filter(function (leg) { return shared.has(leg.line); }), links: [], sign: 0 }; bundles.push(bundle);
      for (const leg of bundle.legs) leg.bundle = bundle;
    }
    // 共用走廊转弯时保持内外顺序；不能在上行 / 下行切换后把并排线路编成交叉。
    const connect = function (a, b, relation) {
      const x = a && a.bundle, y = b && b.bundle;
      if (!x || !y || x === y || x.lines.filter(function (lid) { return y.lines.indexOf(lid) >= 0; }).length < 2) return;
      x.links.push({ bundle: y, relation: relation }); y.links.push({ bundle: x, relation: relation });
    };
    const side = function (leg) { return Math.sign(cross(leg.dx, leg.dy, leg.nx, leg.ny)); };
    for (const track of tracks) for (let i = 1; i < track.legs.length; i++) connect(track.legs[i - 1], track.legs[i], side(track.legs[i - 1]) * side(track.legs[i]));
    for (const lines of ends.values()) for (const list of lines.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], al = a.track.legs[a.start ? 0 : a.track.legs.length - 1], bl = b.track.legs[b.start ? 0 : b.track.legs.length - 1];
      if (al && bl) connect(al, bl, -side(al) * (a.start ? 1 : -1) * side(bl) * (b.start ? 1 : -1));
    }
    for (const first of bundles) {
      if (first.sign) continue;
      first.sign = first.legs[0].nx < -EPS ? -1 : 1;
      const queue = [first];
      for (let i = 0; i < queue.length; i++) for (const link of queue[i].links) if (!link.bundle.sign) { link.bundle.sign = queue[i].sign * link.relation; queue.push(link.bundle); }
    }
    for (const bundle of bundles) {
      const offsets = new Map(bundle.lines.map(function (lid, i) { return [lid, (i - (bundle.lines.length - 1) / 2) * GAP * bundle.sign]; }));
      for (const leg of bundle.legs) leg.offset = offsets.get(leg.line);
    }
    const intersection = function (p, u, q, v) {
      const det = cross(u[0], u[1], v[0], v[1]); if (Math.abs(det) < EPS) return null;
      const t = cross(q[0] - p[0], q[1] - p[1], v[0], v[1]) / det;
      return [p[0] + u[0] * t, p[1] + u[1] * t];
    };
    const shifted = function (p, leg) { return [p[0] + leg.nx * leg.offset, p[1] + leg.ny * leg.offset]; };
    for (const track of tracks) {
      const legs = track.legs, raw = [];
      if (!legs.length) continue;
      raw.push(shifted(legs[0].a, legs[0]));
      for (let i = 1; i < legs.length; i++) {
        const a = legs[i - 1], b = legs[i], p = shifted(a.b, a), q = shifted(b.a, b);
        const join = intersection(p, [a.dx, a.dy], q, [b.dx, b.dy]);
        const cap = Math.max(GAP * 2, Math.max(Math.abs(a.offset), Math.abs(b.offset)) * 3);
        if (join && U.dist(join[0], join[1], a.b[0], a.b[1]) <= cap) raw.push(join);
        else { raw.push(p); if (U.dist(p[0], p[1], q[0], q[1]) > EPS) raw.push(q); }
      }
      raw.push(shifted(legs[legs.length - 1].b, legs[legs.length - 1]));
      track.route.raw = cleanPoints(raw);
    }
    for (const [sid, lines] of ends) {
      const s = net.stations[sid], center = base(s.x, s.y), anchors = [];
      const byLine = new Map(); stationLines.set(sid, byLine);
      for (const [lid, list] of lines) {
        const points = list.map(function (e) { const p = e.track.route.raw; return e.start ? p[0] : p[p.length - 1]; });
        let anchor = [points.reduce(function (v, p) { return v + p[0]; }, 0) / points.length, points.reduce(function (v, p) { return v + p[1]; }, 0) / points.length];
        if (list.length === 2) {
          const dirs = list.map(function (e) { const p = e.track.route.raw, a = e.start ? p[0] : p[p.length - 1], b = e.start ? p[1] : p[p.length - 2]; return [b[0] - a[0], b[1] - a[1]]; });
          const join = intersection(points[0], dirs[0], points[1], dirs[1]);
          if (join && U.dist(join[0], join[1], center[0], center[1]) <= GAP * (lines.size + 1)) anchor = join;
        }
        byLine.set(lid, anchor); anchors.push(anchor);
      }
      stationAnchors.set(sid, anchors);
    }
    const attach = function (points, anchor) {
      const p = points[0], q = points[1], length = U.dist(p[0], p[1], q[0], q[1]);
      if (U.dist(p[0], p[1], anchor[0], anchor[1]) < EPS) { points[0] = anchor.slice(); return points; }
      const ux = (q[0] - p[0]) / (length || 1), uy = (q[1] - p[1]) / (length || 1);
      const along = (anchor[0] - p[0]) * ux + (anchor[1] - p[1]) * uy;
      const side = Math.abs(cross(ux, uy, anchor[0] - p[0], anchor[1] - p[1]));
      const t = Math.max(0, along) + side;
      const join = t < length * 0.8 ? [p[0] + ux * t, p[1] + uy * t] : p;
      return cleanPoints([anchor.slice(), join].concat(points.slice(1)));
    };
    for (const track of tracks) {
      let raw = track.route.raw;
      if (raw.length < 2) continue;
      raw = attach(raw, stationLines.get(track.seg.a).get(track.seg.line));
      raw = attach(raw.slice().reverse(), stationLines.get(track.seg.b).get(track.seg.line)).reverse();
      track.route.raw = raw; track.route.samples = roundRoute(raw, track.route.radius, false).samples; track.screen = track.route.samples;
    }
    return stationAnchors;
  }
  // 算出站位与每个区段的路线，供窗口与图片导出共用。
  function computeRoutes(g, net, xfers, spacing) {
    const lay = layout(net, xfers), N = lay.st.length;
    if (!N) return { lay: lay, N: 0 };
    const base = projection(net, lay, spacing);
    if (!geographic) straighten(net, lay, base, spacing);
    if (!geographic) base.nodes = lay.st.map(function (sid) { const s = net.stations[sid]; return { id: sid, p: base(s.x, s.y) }; });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const bound = function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); };
    for (const sid of lay.st) { const s = net.stations[sid]; bound(base(s.x, s.y)); }
    const tracks = [], sharedRoutes = new Map();
    for (const id of M.sortIds(Object.keys(net.segments))) {
      const s = net.segments[id];
      if (!net.lines[s.line] || !net.stations[s.a] || !net.stations[s.b]) continue;
      const geom = M.segGeom(net, s, g.city), screen = base.path(geom.pts);
      const track = { seg: s, geom: geom, screen: screen };
      if (!geographic) {
        const points = geom.pts.map(function (p) { return p[0].toFixed(6) + ',' + p[1].toFixed(6); }), forward = points.join(';'), reverse = points.slice().reverse().join(';'), key = forward < reverse ? forward : reverse, previous = sharedRoutes.get(key);
        if (previous) {
          const same = previous.forward === forward, route = previous.route;
          track.route = Object.assign({}, route, { raw: route.raw.map(function (p) { return p.slice(); }), samples: route.samples.map(function (p) { return p.slice(); }) });
          if (!same) { track.route.raw.reverse(); track.route.samples.reverse(); }
        } else { track.route = diagramRoute(track, net, base); sharedRoutes.set(key, { forward: forward, route: track.route }); }
        track.screen = track.route.samples;
      }
      tracks.push(track);
    }
    const stationAnchors = !geographic ? parallelRoutes(tracks, net, base) : new Map();
    for (const track of tracks) track.screen.forEach(bound);
    for (const anchors of stationAnchors.values()) anchors.forEach(bound);
    const pad = 64, W = x1 - x0 + 2 * pad, H = y1 - y0 + 2 * pad;
    base.ox = pad - x0; base.oy = pad - y0;
    // 江海底图的变形（地理坐标 → 图上坐标），带地图边框在图上的位置
    if (base.magnify) { const mg = base.magnify; base.warp = function (x, y) { const q = mg(x, y); return [q[0] + base.ox, q[1] + base.oy]; }; base.warp.frame = [base.ox, base.oy, base.ox + mg.W, base.oy + mg.H]; base.warp.unit = mg.unit; }
    for (const track of tracks) {
      for (const p of track.screen) { p[0] += base.ox; p[1] += base.oy; }
      if (track.route) for (const p of track.route.raw) { p[0] += base.ox; p[1] += base.oy; }
    }
    for (const anchors of stationAnchors.values()) for (const p of anchors) { p[0] += base.ox; p[1] += base.oy; }
    const positions = lay.st.map(function (sid) { const s = net.stations[sid]; return base(s.x, s.y); });
    return { lay: lay, N: N, base: base, tracks: tracks, stationAnchors: stationAnchors, positions: positions, W: W, H: H };
  }
  let lastSpacing = 1;
  const hasHistory = function (g) { return !!(g && g.netGone && Object.keys(g.netGone.segments || {}).length); };
  function historyCanvas(g, spacing) {
    const H = g.netGone, net = { stations: Object.assign({}, H.stations, g.net.stations), segments: H.segments, lines: Object.assign({}, H.lines, g.net.lines) };
    const R = M.withSegIndex([net], function () { return computeRoutes(g, net, [], spacing); });
    if (!R.N) return null;
    view = { x: 0, y: 0, w: R.W, h: R.H, fullX: 0, fullY: 0, W: R.W, H: R.H };
    const canvas = h('div', { class: 'nm-canvas', html: '<svg class="nm-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + R.W + ' ' + R.H + '"></svg>' });
    canvas.appendChild(h('div', { class: 'nm-empty nm-history-empty', style: { position: 'absolute', inset: '0', pointerEvents: 'none' } }, CM.icon('network', 40), h('div', null, '当前没有运营线路，可以查看已拆除线网的成长回放。')));
    return canvas;
  }
  function build(g, spacing, attempt) {
    spacing = spacing || 1; attempt = attempt || 0; lastSpacing = spacing;
    const net = useDraft && g.draft ? g.draft.net : g.net;
    const xfers = walkTransfers(net);
    const R = computeRoutes(g, net, xfers, spacing), lay = R.lay, N = R.N;
    if (!N) { const archived = !useDraft && hasHistory(g) ? historyCanvas(g, spacing) : null; return archived || h('div', { class: 'nm-empty' }, CM.icon('network', 40), h('div', null, useDraft ? '草案中还没有轨道。' : '还没有运营线路。'), h('div', { class: 'tiny muted' }, '用「绘线」工具连接两座以上的车站，确认建设后会显示在这里。')); }
    const base = R.base, tracks = R.tracks, stationAnchors = R.stationAnchors, positions = R.positions, W = R.W, H = R.H;
    const px = function (i) { return positions[i][0]; }, py = function (i) { return positions[i][1]; };
    const linesOf = lay.st.map(function () { return []; });
    for (const e of lay.edges) for (const l of e.lines) { if (linesOf[e.a].indexOf(l.lid) < 0) linesOf[e.a].push(l.lid); if (linesOf[e.b].indexOf(l.lid) < 0) linesOf[e.b].push(l.lid); }
    if (geographic) lay.st.forEach(function (sid, i) {
      const s = net.stations[sid], ls = linesOf[i];
      if (!s.po || !ls.length) return;
      const pts = ls.map(l => base(...M.platPt(s, l)));
      positions[i] = [0, 1].map(k => pts.reduce((sum, p) => sum + p[k], 0) / pts.length);
    });
    const walkSet = new Set(); for (const e of lay.xEdges) { walkSet.add(e.a); walkSet.add(e.b); }
    // 占位：车站、线路（每 9 px 一个小方块）
    const index = labelIndex(), boxes = index.boxes;
    const overlap = index.overlap;
    const extent = [0, 0, W, H];
    const expand = function (b) { extent[0] = Math.min(extent[0], b[0] - 20); extent[1] = Math.min(extent[1], b[1] - 20); extent[2] = Math.max(extent[2], b[2] + 20); extent[3] = Math.max(extent[3], b[3] + 20); };
    for (let i = 0; i < N; i++) {
      const anchors = stationAnchors.get(lay.st[i]) || [], r = linesOf[i].length > 1 || walkSet.has(i) ? hubGeom(px(i), py(i), anchors).r * 1.15 + 2 : 10;
      const xs = [px(i)].concat(anchors.map(function (p) { return p[0]; })), ys = [py(i)].concat(anchors.map(function (p) { return p[1]; }));
      const box = [Math.min.apply(null, xs) - r, Math.min.apply(null, ys) - r, Math.max.apply(null, xs) + r, Math.max.apply(null, ys) + r];
      index.add(box, 8); expand(box);
    }
    const occupy = function (pts) {
      let length = 0, next = 9;
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        while (d > 0 && next < length + d) { const t = (next - length) / d, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; index.add([x - 6, y - 6, x + 6, y + 6]); next += 9; }
        length += d;
      }
    };
    for (const track of tracks) occupy(track.screen);
    if (!geographic) for (const e of lay.xEdges) occupy([[px(e.a), py(e.a)], [px(e.b), py(e.b)]]);
    const origin = base(0, 0);
    const axes = ' data-projection="' + (geographic ? 'geographic' : 'octilinear') + '" data-axis-x="' + JSON.stringify(base.ax.knots.map(function (k) { return [k[0], base(k[0], 0)[0]]; })) + '" data-axis-y="' + JSON.stringify(base.ay.knots.map(function (k) { return [k[0], base(0, k[0])[1]]; })) + '"';
    let svg = '<svg class="nm-svg" data-mode="' + (geographic ? 'geographic' : 'schematic') + '" data-spacing="' + spacing + '"' + axes + ' data-scale="' + base.scale + '" data-origin-x="' + origin[0] + '" data-origin-y="' + origin[1] + '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W.toFixed(0) + ' ' + H.toFixed(0) + '">';
    // 换乘通道（v3.7）：深边白芯的换乘连接，像常见地铁图上两座换乘站之间的连线
    svg += '<g class="nm-walk">';
    if (!geographic) for (const e of lay.xEdges) { const dl = Array.from(new Set(linesOf[e.a].concat(linesOf[e.b]))).join(' '), d = 'M' + px(e.a).toFixed(1) + ' ' + py(e.a).toFixed(1) + 'L' + px(e.b).toFixed(1) + ' ' + py(e.b).toFixed(1); svg += '<path class="o" data-lines="' + dl + '" d="' + d + '"/><path class="i" data-lines="' + dl + '" d="' + d + '"/>'; }
    svg += '</g>';
    // 简洁图共用走廊并排，地理图沿用真实中心线及同心色带，不平移实际位置。
    let casing = '', routes = '';
    if (!geographic) {
      for (const track of tracks) {
        const width = 11 * sysK(net, track.seg.line), d = routeD(track), edge = M.sysLook(net.lines[track.seg.line])?.kind === 'edge';
        casing += '<path data-lines="' + track.seg.line + '" d="' + d + '" stroke-width="' + (width + (edge ? 7 : 3)) + '"/>';
        routes += geoSeg(track, base, net, width);
      }
    } else {
      const groups = new Map();
      for (const track of tracks) {
        const pts = track.geom.pts.map(function (p) { return p[0].toFixed(6) + ',' + p[1].toFixed(6); });
        const forward = pts.join(';'), reverse = pts.slice().reverse().join(';'), key = forward < reverse ? forward : reverse;
        if (!groups.has(key)) groups.set(key, []); groups.get(key).push(track);
      }
      for (const group of groups.values()) {
        const widths = group.map((track, i) => (track.seg.type === 'elevated' ? 9.5 : 8) * sysK(net, track.seg.line) + (group.length - 1 - i) * 4);
        const entry = group[0], d = routeD(entry);
        const edge = group.some(track => M.sysLook(net.lines[track.seg.line])?.kind === 'edge');
        casing += '<path data-lines="' + group.map(function (track) { return track.seg.line; }).join(' ') + '" d="' + d + '" stroke-width="' + (Math.max(...widths) + (edge ? 7 : 3)) + '"/>';
        group.forEach(function (track, i) { routes += geoSeg(track, base, net, widths[i]); });
      }
    }
    svg += '<g class="nm-casing" fill="none" stroke-linecap="round" stroke-linejoin="round">' + casing + '</g><g class="nm-lines" stroke-linecap="round" stroke-linejoin="round" fill="none">' + routes + '</g>';
    const measure = document.createElement('canvas').getContext('2d'), font = getComputedStyle(document.body).fontFamily;
    // 终点编号也参与避让，不盖住相邻车站和线路；长编号按文字宽度扩展。
    const leaves = new Set(); for (const lid in net.lines) { const tp = M.lineTopo(net, lid); if (tp.leaves) for (const sid of tp.leaves) leaves.add(sid); }
    let endBadges = '';
    for (const lid in net.lines) {
      const tp = M.lineTopo(net, lid);
      if (!tp.leaves) continue;
      for (const sid of tp.leaves) {
        const i = lay.st.indexOf(sid); if (i < 0) continue;
        const jj = lay.st.indexOf(tp.adj.get(sid)[0].other); if (jj < 0) continue;
        const dx = px(i) - px(jj), dy = py(i) - py(jj), l = Math.hypot(dx, dy) || 1;
        const L = net.lines[lid], txt = M.lineBadge(L);
        measure.font = '800 15px ' + font;
        const w = Math.max(28, Math.ceil(measure.measureText(txt).width) + 12), dirs = [[dx / l, dy / l], [-dy / l, dx / l], [dy / l, -dx / l], [0, -1], [0, 1], [1, 0], [-1, 0]];
        let best = null;
        for (const dist of [30, 48, 70, 96]) {
          for (const d of dirs) {
            const bx = px(i) + d[0] * (dist + w * Math.abs(d[0]) / 2), by = py(i) + d[1] * dist;
            const b = [bx - w / 2 - 2, by - 15, bx + w / 2 + 2, by + 15], ov = overlap(b);
            if (!best || ov < best.ov) best = { x: bx, y: by, b: b, ov: ov };
            if (!ov) break;
          }
          if (!best.ov) break;
        }
        index.add(best.b, 8); expand(best.b);
        endBadges += '<g data-line="' + lid + '" data-ax="' + px(i).toFixed(1) + '" data-ay="' + py(i).toFixed(1) + '"><rect x="' + (best.x - w / 2).toFixed(1) + '" y="' + (best.y - 13).toFixed(1) + '" width="' + w + '" height="26" rx="7" fill="' + AX.line(L) + '"/><text x="' + best.x.toFixed(1) + '" y="' + (best.y + 5.5).toFixed(1) + '" text-anchor="middle" class="nm-badge-t"' + (AX.enabled() ? ' style="fill:' + AX.ink(AX.line(L)) + '"' : '') + '>' + U.esc(txt) + '</text></g>';
      }
    }
    // 辅助模式在区间补少量编号，颜色重复或无法分辨时仍能识别线路；参与站名避让。
    if (AX.enabled()) {
      const badges = [], perLine = new Map();
      svg += '<g class="nm-line-ids">';
      for (const track of tracks) {
        const line = net.lines[track.seg.line], old = perLine.get(line.id) || [];
        if (badges.length >= 48 || old.length >= 3 || track.screen.length < 2) continue;
        const a = track.screen[0], b = track.screen[track.screen.length - 1];
        if (U.dist(a[0], a[1], b[0], b[1]) < 64) continue;
        for (const f of [0.5, 0.7, 0.3]) {
          const p = AX.pointOn(track.screen, f), text = AX.number(line), w = Math.max(22, text.length * 8 + 10);
          if (positions.some(function (q) { return U.dist(p[0], p[1], q[0], q[1]) < 32; }) || old.some(function (q) { return U.dist(p[0], p[1], q[0], q[1]) < 190; })) continue;
          const box = [p[0] - w / 2 - 3, p[1] - 12, p[0] + w / 2 + 3, p[1] + 12];
          if (badges.some(function (r) { return box[0] < r[2] && box[2] > r[0] && box[1] < r[3] && box[3] > r[1]; })) continue;
          svg += AX.svgBadge(line, p[0], p[1]); badges.push(box); old.push(p); perLine.set(line.id, old); index.add(box, 8); expand(box); break;
        }
      }
      svg += '</g>';
    }
    // 站名就近交错、长名分行；位置不足时扩展整张图，不用大量引线把名字拉走。
    const order = []; for (let i = 0; i < N; i++) order.push(i);
    order.sort(function (a, b) { return (linesOf[b].length + (walkSet.has(b) ? 1 : 0)) - (linesOf[a].length + (walkSet.has(a) ? 1 : 0)); });
    let lab = '', dots = '', needsRoom = false;
    const DIRS = [[0, -1], [0, 1], [1, 0], [-1, 0], [0.707, -0.707], [-0.707, -0.707], [0.707, 0.707], [-0.707, 0.707]];
    for (const i of order) {
      if (net.stations[lay.st[i]].v) continue;   // 虚拟节点只是版面上的拐点，不画站点和站名
      const s = net.stations[lay.st[i]], xfer = linesOf[i].length > 1, walk = walkSet.has(i), x = px(i), y = py(i);
      measure.font = (xfer || walk ? '700 ' : '500 ') + LABEL_SIZE + 'px ' + font;
      const rows = stationText(s.name, measure), lineHeight = LABEL_SIZE + 5;
      const tw = Math.ceil(Math.max.apply(null, rows.map(function (t) { return measure.measureText(t).width; }))) + 12, th = rows.length * lineHeight + 4, r = xfer || walk ? hubGeom(x, y, stationAnchors.get(s.id)).r * 1.15 + 5 : 13;
      const cands = [];
      if (lay.nb[i].length) { const a = lay.nb[i][0], vx = px(a) - x, vy = py(a) - y, l = Math.hypot(vx, vy) || 1, p = [-vy / l, vx / l], up = p[1] < -0.1 || (Math.abs(p[1]) <= 0.1 && p[0] > 0); cands.push(up ? p : [-p[0], -p[1]], up ? [-p[0], -p[1]] : p); }
      for (const d of DIRS) cands.push(d);
      let best = null;
      for (const dist of [r, r + 8, r + 18, r + 30, r + 44, r + 64, r + 90]) {
        for (const c of cands) {
          const cx = x + c[0] * dist, cy = y + c[1] * dist;
          const anchor = c[0] > 0.35 ? 'start' : (c[0] < -0.35 ? 'end' : 'middle');
          const bx0 = anchor === 'start' ? cx : (anchor === 'end' ? cx - tw : cx - tw / 2);
          const by0 = c[1] > 0.35 ? cy : (c[1] < -0.35 ? cy - th : cy - th / 2);
          const b = [bx0, by0, bx0 + tw, by0 + th], ov = overlap(b);
          if (!best || ov < best.ov) best = { b: b, ov: ov, dist: dist };
          if (!ov) break;
        }
        if (!best.ov) break;
      }
      if (best.ov > 30 || best.dist > r + 30) needsRoom = true;
      const crowded = !geographic && attempt >= 1 && best.ov > 90 && !xfer && !walk && !leaves.has(s.id);   // 实在放不下的普通站名不写，不让文字叠在一起（点击车站可看名称）
      const tip = s.name + (xfer ? '（站内换乘：' + linesOf[i].map(function (l) { return net.lines[l].name; }).join('、') + '）' : '') + (walk ? '（有换乘通道）' : '') + ' · ' + (s.lv ? M.levelsText(M.stationLevels(net, s.id)) + '（天地换乘）' : TYPE_NAME[s.type] + '站') + ' · 点击在地图上定位';
      if (geographic && (xfer || (s.po && linesOf[i].length))) dots += geoHub(s, net, linesOf[i], base, tip);
      else dots += stationMark(s, x, y, linesOf[i], net, xfer || walk, tip, stationAnchors.get(s.id), s.lv ? M.stationLevels(net, s.id) : null);
      if (crowded) continue;
      index.add(best.b, 8); expand(best.b);
      const tx = (best.b[0] + 6).toFixed(1), ty = best.b[1] + LABEL_SIZE;
      lab += '<text data-st="' + s.id + '" data-b="' + best.b[0].toFixed(1) + ' ' + best.b[1].toFixed(1) + ' ' + (best.b[2] - best.b[0]).toFixed(1) + ' ' + (best.b[3] - best.b[1]).toFixed(1) + '" data-ax="' + x.toFixed(1) + '" data-ay="' + y.toFixed(1) + '"' + (leaves.has(s.id) ? ' data-end="1"' : '') + ' x="' + tx + '" y="' + ty.toFixed(1) + '" class="nm-label' + (xfer || walk ? ' x' : '') + '" data-lines="' + linesOf[i].join(' ') + '">' + rows.map(function (text, k) { return '<tspan x="' + tx + '" y="' + (ty + k * lineHeight).toFixed(1) + '">' + U.esc(text) + '</tspan>'; }).join('') + '</text>';
    }
    if (needsRoom && attempt < 1) return build(g, spacing * 1.2, attempt + 1);
    svg += '<g class="nm-dots">' + dots + '</g><g class="nm-badges">' + endBadges + '</g><g class="nm-labels">' + lab + '</g></svg>';
    // 留足全部站名与终点编号的边距；改变画幅而不移动任何地形、轨道或站标。
    const fullW = Math.ceil(extent[2] - extent[0]), fullH = Math.ceil(extent[3] - extent[1]);
    svg = svg.replace(/viewBox="[^"]*"/, 'viewBox="' + extent[0] + ' ' + extent[1] + ' ' + fullW + ' ' + fullH + '"');
    // 地形画在最下层；在车站与站名都放好之后再放水系名称（避让它们）
    if (showTerrain) {
      lay.vw = W; lay.vh = H;
      const t = geographic ? terrainSVG(net, lay, base, boxes) : schematicWaterSVG(net, lay, base, boxes);
      const at = svg.indexOf('>') + 1; svg = svg.slice(0, at) + t + svg.slice(at);
    }
    const wrap = h('div', { class: 'nm-canvas', html: svg, style: { background: palette().paper } });
    wrap.querySelectorAll('.nm-lines > g').forEach(function (node, i) { node.dataset.order = i; });
    view = { x: extent[0], y: extent[1], w: fullW, h: fullH, W: fullW, H: fullH, fullX: extent[0], fullY: extent[1] };
    return wrap;
  }

  function applyFocus() {
    if (!root) return;
    const svg = root.querySelector('.nm-svg'); if (!svg) return;
    svg.classList.toggle('focusing', !!focus);
    const lineLayer = svg.querySelector('.nm-lines');
    if (lineLayer) {
      const groups = Array.from(lineLayer.children).sort(function (a, b) { return Number(a.dataset.order) - Number(b.dataset.order); });
      for (const group of groups) lineLayer.appendChild(group);
      if (focus) for (const group of groups) if (group.dataset.line === focus) lineLayer.appendChild(group);
    }
    svg.querySelectorAll('[data-line]').forEach(function (el) { el.classList.toggle('on', el.getAttribute('data-line') === focus); });
    svg.querySelectorAll('[data-lines]').forEach(function (el) { el.classList.toggle('on', !!focus && el.getAttribute('data-lines').split(' ').indexOf(focus) >= 0); });
    root.querySelectorAll('.nm-chip').forEach(function (el) { el.classList.toggle('on', el.getAttribute('data-id') === focus); });
  }
  // 缩放（v2.7）：文字、线路和站标按同一比例缩放，和真正的地铁图一样；字小到看不清时先隐藏普通站名，再隐藏其余站名，不再单独放大文字
  function applyLOD(svg) {
    const b = box(); if (!b.width || !b.height) return;
    const px = LABEL_SIZE * Math.min(b.width / view.w, b.height / view.h);
    svg.classList.toggle('lod-a', px < 9); svg.classList.toggle('lod-b', px < 6.2);
  }
  // 平移、缩放（v2.7 性能，玩家反馈线路图拖动、缩放卡）：view 是窗口里看到的范围。SVG 比窗口四周各大半屏（见样式 .nm-canvas > .nm-svg），
  // 手势进行中只用 CSS 变换移动已经画好的图（合成层，不重画几千个线路、站标和站名），手势结束或停下 150 ms 后才按新视野
  // 重设 viewBox 重画一次、更新站名显隐。四周多画的半屏让拖动时边上不露白；放大途中略糊，停下即清晰
  let drawn = null, settle = 0;
  const box = function () {   // 画布的内框（屏幕坐标）：鼠标位置换算、站名显隐都按它算，不受 SVG 变大、变换的影响
    const c = root && root.querySelector('.nm-canvas'); if (!c) return { left: 0, top: 0, width: 0, height: 0 };
    const r = c.getBoundingClientRect(), scale = c.offsetWidth ? r.width / c.offsetWidth : 1;
    return { left: r.left + c.clientLeft * scale, top: r.top + c.clientTop * scale, width: c.clientWidth, height: c.clientHeight, scale: scale };
  };
  function commitView(svg) {
    clearTimeout(settle); settle = 0;
    const b = box(), cw = b.width, ch = b.height;
    if (!cw || !ch) { svg.setAttribute('viewBox', view.x.toFixed(1) + ' ' + view.y.toFixed(1) + ' ' + view.w.toFixed(1) + ' ' + view.h.toFixed(1)); svg.style.transform = ''; drawn = null; return; }
    const k = Math.min(cw / view.w, ch / view.h), cx = view.x + view.w / 2, cy = view.y + view.h / 2;
    const vb = [cx - cw / k, cy - ch / k, 2 * cw / k, 2 * ch / k];
    svg.setAttribute('viewBox', vb.map(function (v) { return v.toFixed(1); }).join(' '));
    svg.style.transform = '';
    drawn = { svg: svg, x: vb[0], y: vb[1], k: k, cw: cw, ch: ch };
    applyLOD(svg);
  }
  function setView(now, fromReplay) {
    if (!fromReplay && CM.NetReplay) CM.NetReplay.dirty();
    const svg = root && root.querySelector('.nm-svg'); if (!svg || !view) return;
    const b = box();
    if (now === true || !drawn || drawn.svg !== svg || b.width !== drawn.cw || b.height !== drawn.ch) { commitView(svg); return; }
    // 把按 drawn 画好的图挪到 view 的位置：屏幕坐标 = 平移 + 缩放 × 已画坐标（变换原点在 SVG 左上角，SVG 左上角在画布 (-cw/2, -ch/2)）
    const cw = b.width, ch = b.height, k = Math.min(cw / view.w, ch / view.h), A = k / drawn.k;
    const bx = (cw - view.w * k) / 2 + k * (drawn.x - view.x) + cw / 2, by = (ch - view.h * k) / 2 + k * (drawn.y - view.y) + ch / 2;
    svg.style.transform = 'translate(' + bx.toFixed(2) + 'px,' + by.toFixed(2) + 'px) scale(' + A.toFixed(5) + ')';
    clearTimeout(settle); settle = setTimeout(function () { settle = 0; if (drawn && drawn.svg === svg && svg.isConnected) commitView(svg); }, 150);
  }
  // 平滑缩放：滚轮与按钮只改变目标视野，逐帧缓动过去（与地图的缩放手感一致），光标下的位置保持不动
  let tgt = null, raf = 0, lastT = 0;
  function tween(t) {
    raf = 0; if (!tgt || !view) { tgt = null; return; }
    const dt = Math.min(0.05, Math.max(0.001, ((t || performance.now()) - (lastT || t || 0)) / 1000)); lastT = t;
    const k = 1 - Math.exp(-dt * 14);
    view.x += (tgt.x - view.x) * k; view.y += (tgt.y - view.y) * k; view.w += (tgt.w - view.w) * k; view.h += (tgt.h - view.h) * k;
    const eps = view.w * 0.0015;
    if (Math.abs(tgt.w - view.w) < eps && Math.abs(tgt.h - view.h) < eps && Math.abs(tgt.x - view.x) < eps && Math.abs(tgt.y - view.y) < eps) { Object.assign(view, tgt); tgt = null; }
    setView(!tgt);   // 缓动结束时立即按新视野重画
    if (tgt) raf = requestAnimationFrame(tween); else lastT = 0;
  }
  function animateTo(v) { tgt = v; if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(tween); } }
  function zoomAt(f, clientX, clientY) {
    if (CM.NetReplay) CM.NetReplay.userMoved();
    const svg = root && root.querySelector('.nm-svg'); if (!svg || !view) return;
    const r = box(), base = tgt || view;
    if (clientX == null) { clientX = r.left + r.width * r.scale / 2; clientY = r.top + r.height * r.scale / 2; }
    const s = Math.max(base.w / r.width, base.h / r.height);
    const ox = (r.width - base.w / s) / 2, oy = (r.height - base.h / s) / 2;
    const mx = base.x + ((clientX - r.left) / r.scale - ox) * s, my = base.y + ((clientY - r.top) / r.scale - oy) * s;
    const nw = U.clamp(base.w * f, Math.min(view.W * 0.5, 480), view.W * 2), k = nw / base.w;
    animateTo({ x: mx - (mx - base.x) * k, y: my - (my - base.y) * k, w: nw, h: base.h * k });
  }
  function fitView() { if (CM.NetReplay) CM.NetReplay.userMoved(); if (view) animateTo({ x: view.fullX, y: view.fullY, w: view.W, h: view.H }); }
  function bindPanZoom(canvas) {
    const svg = canvas.querySelector('.nm-svg'); if (!svg) return;
    // 画布里的控件（交互控件）自己处理鼠标：不能在这里捕获指针，否则按钮收不到点击、进度条拖不动
    const onControl = function (e) { return !!(e.target && e.target.closest && e.target.closest('button,input,select,.nr-bar')); };
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      if (onControl(e)) return;
      const d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomAt(Math.exp(U.clamp(d, -240, 240) * 0.0022), e.clientX, e.clientY);
    }, { passive: false });
    let drag = null, pinch = null, multiTouch = false;
    const points = new Map();
    const pair = function () {
      const [a, b] = points.entries(), p = a[1], q = b[1];
      return { a: a[0], b: b[0], d: Math.hypot(p.x - q.x, p.y - q.y) || 1, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    };
    canvas.addEventListener('pointerdown', function (e) {
      if (onControl(e) || e.button !== 0) return;
      // 线网图也可能在系统手势中丢失抬手事件。首指开启新一轮操作。
      if (e.isPrimary) {
        points.clear(); drag = pinch = null; multiTouch = false;
        canvas.classList.remove('grabbing');
      }
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* 手指已经离开。 */ }
      tgt = null;
      if (e.pointerType === 'touch') {
        points.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (points.size > 1) {
          if (points.size === 2) { pinch = pair(); drag = null; multiTouch = true; }
          return;
        }
      }
      if (!drag) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
    });
    canvas.addEventListener('pointermove', function (e) {
      if (points.has(e.pointerId)) points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && (e.pointerId === pinch.a || e.pointerId === pinch.b)) {
        const next = pair(), r = box();
        if (!r.width || !r.height) return;
        if (CM.NetReplay) CM.NetReplay.userMoved();
        const scale = Math.max(view.w / r.width, view.h / r.height) / r.scale;
        const cx = r.left + r.width * r.scale / 2, cy = r.top + r.height * r.scale / 2;
        const wx = view.x + view.w / 2 + (pinch.x - cx) * scale, wy = view.y + view.h / 2 + (pinch.y - cy) * scale;
        const width = U.clamp(view.w * pinch.d / next.d, Math.min(view.W * 0.5, 480), view.W * 2);
        const ratio = width / view.w, height = view.h * ratio;
        view.x = wx - width / 2 - (next.x - cx) * scale * ratio;
        view.y = wy - height / 2 - (next.y - cy) * scale * ratio;
        view.w = width; view.h = height;
        pinch = next; setView();
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      const r = box(), dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!r.width || !r.height) return;
      if (Math.hypot(dx, dy) > (e.pointerType === 'touch' ? 8 : 4)) drag.moved = true;
      if (drag.moved) {
        if (CM.NetReplay) CM.NetReplay.userMoved();
        const scale = Math.max(view.w / r.width, view.h / r.height) / r.scale;
        view.x = drag.vx - dx * scale; view.y = drag.vy - dy * scale; setView(); canvas.classList.add('grabbing');
      }
    });
    const lift = function (e) {
      if (points.delete(e.pointerId) && multiTouch) {
        if (pinch && (e.pointerId === pinch.a || e.pointerId === pinch.b)) {
          pinch = points.size >= 2 ? pair() : null;
          if (!pinch && !tgt) setView(true);
        }
        if (points.size === 1) {
          const [id, p] = points.entries().next().value;
          drag = { id, x: p.x, y: p.y, vx: view.x, vy: view.y, moved: false, panOnly: true };
          multiTouch = false;
        } else if (!points.size) multiTouch = false;
        canvas.classList.remove('grabbing');
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      const d = drag; drag = null; canvas.classList.remove('grabbing');
      if (d.moved && !tgt) setView(true);
      if (e.type !== 'pointerup' || d.moved || d.panOnly) return;
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const el = t && t.closest ? t.closest('[data-st]') : null;
      if (el && !(CM.NetReplay && CM.NetReplay.active())) locate(el.getAttribute('data-st'));
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, lift);
  }
  function locate(sid) {
    const g = game(); if (!g) return;
    const net = useDraft && g.draft ? g.draft.net : g.net, s = net.stations[sid];
    if (!s) return;
    NetMap.close();
    ui.select({ kind: 'station', id: sid });
    ui.flyTo(s.x, s.y, Math.max(ui.R.cam.zoom, 24));
  }
  // 图例：线型与换乘标示
  function legend() {
    const mini = function (w, hh, vb, body) { return '<svg class="nm-svg nm-mini" width="' + w + '" height="' + hh + '" viewBox="' + vb + '">' + body + '</svg>'; };
    const sw = function (type) { return mini(34, 10, '0 0 34 10', '<path d="M3 5H31" stroke="var(--accent)" stroke-width="6.5" stroke-linecap="round"/>' + (type === 'elevated' ? '<path d="M3 5H31" class="nm-elev"/>' : (type === 'surface' ? '<path d="M3 5H31" class="nm-surf"/>' : ''))); };
    const S = CM.CFG.systems, items = [];
    for (const id of S?.list || []) {
      const style = M.sysLookOf(id), w = 6.5 * (style?.k || 1), hex = '#5b8def', d = 'M3 6H31';
      const body = sysLayer(style, d, hex, w, true) + '<path d="' + d + '" stroke="' + hex + '" stroke-width="' + w + '"/>' + sysLayer(style, d, hex, w, false);
      items.push(h('span', { html: mini(34, 12, '0 0 34 12', body) }), S[id].short || S[id].name);
    }
    return h('div', { class: 'nm-legend' },
      h('span', { html: sw('underground') }), '地下', h('span', { html: sw('elevated') }), '高架', h('span', { html: sw('surface') }), '地面',
      items,
      h('span', { class: 'nm-lg-gap' }),
      h('span', { html: mini(24, 24, '-17 -17 34 34', geographic ? geoPlatform(0, 0, 10, 0, '#2387c0', '#de6456') : lgMark('换乘站')) }), '换乘站',
      geographic ? null : [
      h('span', { html: mini(50, 24, '-17 -17 70 34', '<path d="M0 0H36" class="nm-walk-p"/><path d="M0 0H36" class="nm-walk-pi"/>' + lgMark('换乘站') + '<g transform="translate(36 0)">' + lgMark('换乘站') + '</g>') }), '换乘通道']);
  }
  // 图例里的换乘站标志（两条线路）与天地换乘站（地下 + 高架）
  const LG_NET = { lines: { a: { color: '#f3d03e' }, b: { color: '#00629b' } } };
  const lgMark = function (tip, levels) { return stationMark({ id: '' }, 0, 0, ['a', 'b'], LG_NET, true, tip, null, levels || null).replace(/ data-st="[^"]*" data-lines="[^"]*"/, ''); };

  // 各线路长度与线路总长（km，按编译后的轨道几何；共线区段按各线分别计，与里程碑的线网总长口径一致）
  function lineKm(g) {
    const C = useDraft && g.draft ? g.draftCompiled() : g.compiled, m = new Map(); m.total = 0;
    if (C && C.segs) C.segs.forEach(function (cs) { if (!cs.g) return; const k = cs.g.lenM / 1000; m.set(cs.seg.line, (m.get(cs.seg.line) || 0) + k); m.total += k; });
    return m;
  }
  const kmText = function (v) { return (v || 0).toFixed(1) + ' km'; };

  // ---------------- 导出 PNG：完整网络（不受当前缩放与聚焦影响）+ 标题、日期与线路图例 ----------------
  // 配色（v2.7）：屏幕和导出用同一份，保证导出的图和看到的一样
  // waterS：线路图江海底图的水色，比地理线网的水色深一档（参照港铁路线图）——浅色太淡时窄河道几乎看不出来
  function palette() {
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (dark) return { paper: '#131b29', text: '#e8eef7', ring: '#dfe7f2', arrow: '#25334a', disc: '#fff', casing: '#131b29', walk: '#9fb2cc', water: '#1b2c43', waterS: '#23405f', green: '#19292a', greenA: 0.9, wlabel: '#7fa3c9', stW: 3.2, elev: '#fff', sub: '#a7b4c6', foot: '#7f8ea3', rule: '#2a3648' };
    return { paper: '#ffffff', text: '#1f2a3a', ring: '#25334a', arrow: '#25334a', disc: '#fff', casing: '#fff', walk: '#25334a', water: '#dcecf8', waterS: '#c6e0f5', green: '#e6f2e2', greenA: 0.65, wlabel: '#6f9cc4', stW: 3.2, elev: '#fff', sub: '#5d6b80', foot: '#9aa5b5', rule: '#e3e8ef' };
  }
  function mapFont() { return getComputedStyle(document.body).fontFamily || 'sans-serif'; }
  function mapCSS() {
    const P = palette(), S = '.nm-svg ', font = mapFont();
    return S + 'text{font-family:' + font + '}' +
      S + '.nm-elev{fill:none;stroke:' + P.elev + ';stroke-width:2.2}' + S + '.nm-surf{fill:none;stroke:' + P.elev + ';stroke-opacity:.95;stroke-width:3;stroke-dasharray:2 5;stroke-linecap:butt}' +
      S + '.nm-walk path.o,' + S + '.nm-walk-p{fill:none;stroke:' + P.ring + ';stroke-width:9;stroke-linecap:round}' + S + '.nm-walk path.i,' + S + '.nm-walk-pi{fill:none;stroke:' + P.disc + ';stroke-width:5;stroke-linecap:round}' +
      S + '.nm-platforms:hover path{stroke-opacity:1}' +
      S + '.nm-st{fill:#fff;stroke-width:' + P.stW + '}' + S + '.nm-casing{stroke:' + P.casing + '}' +
      S + '.nm-xo{fill:none;stroke:' + P.ring + ';stroke-linecap:round}' + S + '.nm-xf{fill:none;stroke:' + P.disc + ';stroke-linecap:round}' + S + '.nm-xg{fill:none;stroke:' + P.arrow + ';stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}' +
      S + '.nm-label{font-size:' + LABEL_SIZE + 'px;font-weight:500;fill:' + P.text + ';paint-order:stroke;stroke:' + P.paper + ';stroke-width:4px;stroke-linejoin:round}' + S + '.nm-label.x{font-weight:700}' +
      S + '.nm-badge-t{font-size:15px;font-weight:800;fill:#fff}' +
      S + '.nm-water{fill:' + P.water + ';stroke:none}' + S + '.nm-river path{stroke:' + P.water + '}' + S + '.nm-green{fill:' + P.green + ';opacity:' + P.greenA + '}' + S + '.nm-wlabel{font-size:12.5px;font-style:italic;letter-spacing:2px;fill:' + P.wlabel + '}' +
      // 线路图的示意水面描一圈同色边，窄水道简化后也不会断开；水面与轨道共用当前排版
      S + '.nm-terrain.schem .nm-water{fill:' + P.waterS + ';stroke:' + P.waterS + ';stroke-width:4px}' + S + '.nm-terrain.schem .nm-river path{stroke:' + P.waterS + '}' +
      '.nm-svg.replaying .nm-terrain.schem,.nm-svg.replaying .nm-lines,.nm-svg.replaying .nm-casing,.nm-svg.replaying .nm-dots,.nm-svg.replaying .nm-badges,.nm-svg.replaying .nm-labels,.nm-svg.replaying .nm-walk,.nm-svg.replaying .nm-line-ids{display:none}' +
      '.nm-svg.lod-a .nm-label:not(.x):not([data-end]){display:none}.nm-svg.lod-b .nm-label,.nm-svg.lod-b .nm-wlabel{display:none}';
  }
  let exporting = false;
  const canExport = function () { const g = game(), net = g && (useDraft && g.draft ? g.draft.net : g.net); return !!(net && Object.keys(net.segments).length); };
  // 按钮文字放在自己的元素里，只改这一处（v2.7）：不依赖子节点顺序，反复导出也不会叠字
  function setExporting(on) {
    exporting = on;
    const b = root && root.querySelector('.nm-export'); if (!b) return;
    b.disabled = on || !canExport() || !!(CM.NetReplay && CM.NetReplay.active());
    const t = b.querySelector('.nm-export-t'); if (t) t.textContent = on ? '正在导出…' : '导出 PNG';
    if (on) b.blur();
  }
  // 导出海报（v4.1 玩家反馈：标题和图例的字太小、排版不好看）：整张图是一张 SVG，再一次画成 PNG。
  // 字号按图的大小定一个单位 b（大线网的图有六七千像素宽，标题、图例随之放大，不再只有站名大小）；
  // 页眉：线路色条、标题、日期与规模；线网；线路图例按最长的名称自动分栏；线型样例与图上同一套画法（实线地下、白色中线高架、
  // 白色枕木纹地面、车站、换乘站、站台分层、站外换乘通道，有第二种制式时加制式线型）；底注说明图的画法。文字随界面语言
  function posterSVG(g, net, clone, W, H, isGeo, font, P) {
    const D = CM.DATA;
    const lang = CM.I18n ? CM.I18n.get() : 'zh-CN', en = lang === 'en', T = CM.I18n ? CM.I18n.text : function (s) { return s; };
    const sc = Math.min(2, 7000 / Math.max(W, H));                     // 线网的缩放：图上 1 个单位 = sc 像素
    const b = sc * U.clamp(Math.max(W, H) / 1500, 1, 2.4), ub = b / sc;   // 排版单位（像素）与它在线网单位里的大小
    const pad = 64 * b, f = function (v) { return (+v).toFixed(1); }, E = U.esc;
    const lines = M.sortIds(Object.keys(net.lines)).map(function (lid) { return { id: lid, L: net.lines[lid], tp: M.lineTopo(net, lid) }; }).filter(function (o) { return o.tp.topo !== 'empty'; });
    const KM = lineKm(g);
    let nSt = 0; for (const id in net.stations) if (!net.stations[id].v && M.stationLines(net, id).length) nSt++;
    const ctx = document.createElement('canvas').getContext('2d');
    const tw = function (txt, size, weight) { ctx.font = (weight || 400) + ' ' + size + 'px ' + font; return ctx.measureText(txt).width; };
    const col = L => AX.line(L);
    // ---- 文字 ----
    const title = en ? T(D.city || '') + ' ' + T(isGeo ? '地铁地理线网图' : '地铁线路示意图') : T((D.city || '') + (isGeo ? '地铁地理线网图' : '地铁线路示意图'));
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const sub = en ? [MON[g.clock.m - 1] + ' ' + g.clock.y + (useDraft ? ' (with draft)' : ''), lines.length + (lines.length === 1 ? ' line' : ' lines'), nSt + (nSt === 1 ? ' station' : ' stations'), kmText(KM.total) + ' in total']
      : [T(g.clock.y + ' 年 ' + g.clock.m + ' 月' + (useDraft ? '（含建设草案）' : '')), T(lines.length + ' 条线路'), T(nSt + ' 座车站'), T('线路总长 ' + kmText(KM.total))];
    const brand = T('城市与地铁');
    const lineMeta = function (o) { const SL = M.sysLook(o.L), n = o.tp.stations.length; return en ? (SL ? T(SL.name) + ' · ' : '') + n + (n === 1 ? ' station' : ' stations') + ' · ' + kmText(KM.get(o.id)) : T((SL ? SL.name + ' · ' : '') + n + ' 站 · ' + kmText(KM.get(o.id))); };
    // ---- 尺寸 ----
    const TS = 50 * b, SS = 21 * b, HS = 22 * b, NS = 21 * b, MS = 16 * b, FS = 15 * b;
    const mapW = W * sc, mapH = H * sc;
    const cw = Math.round(Math.max(mapW + 2 * pad, 1500 * b, tw(title, TS, 800) + tw(brand, 24 * b, 800) + 3 * pad));
    const strip = 12 * b, titleY = strip + 44 * b + TS * 0.82, subY = titleY + 22 * b + SS, headH = subY + 34 * b;
    // 线路图例：徽标 + 两行文字（名称、制式与规模），列宽取最长的一项
    const badgeW = 64 * b, badgeH = 40 * b;
    let itemW = 0; for (const o of lines) itemW = Math.max(itemW, tw(T(o.L.name), NS, 700), tw(lineMeta(o), MS, 400));
    const colW = badgeW + 18 * b + itemW + 48 * b, cols = Math.max(1, Math.floor((cw - 2 * pad + 48 * b) / colW)), rowH = 62 * b;
    const legY = headH + mapH + 40 * b, legItemsY = legY + HS + 26 * b, legH = lines.length ? HS + 26 * b + Math.ceil(lines.length / cols) * rowH : 0;
    // 线型样例：每项一段 96 单位的示意线（或车站标志）+ 说明，按宽度换行
    const sysIds = (CM.CFG.systems ? CM.CFG.systems.list : []).filter(function (id) { return M.sysLookOf(id); });
    const c0 = lines.length ? col(lines[0].L) : '#2f6fd6', c1 = lines.length > 1 ? col(lines[1].L) : '#e0582c';
    const LAB = en ? ['Underground', 'Elevated', 'At grade', 'Station', 'Interchange', 'Split-level interchange', 'Walking transfer passage'] : ['地下', '高架', '地面', '车站', '换乘站', '天地换乘（站台分层）', '站外换乘通道'].map(T);
    const samples = [['line', 'underground', LAB[0]], ['line', 'elevated', LAB[1]], ['line', 'surface', LAB[2]], ['station', null, LAB[3]], ['hub', null, LAB[4]], ['level', null, LAB[5]], ['walk', null, LAB[6]]];
    if (isGeo) samples.splice(5, 2);
    for (const id of sysIds) { const SL = M.sysLookOf(id); samples.push(['sys', id, T(SL.name)]); }
    const sampW = 96 * ub * sc, sampGap = 14 * b, sampItemW = samples.map(function (s) { return sampW + sampGap + tw(s[2], MS, 400) + 44 * b; });
    const sampRows = []; let rowW = 0, row = [];
    samples.forEach(function (s, k) { if (row.length && rowW + sampItemW[k] > cw - 2 * pad) { sampRows.push(row); row = []; rowW = 0; } row.push(k); rowW += sampItemW[k]; });
    if (row.length) sampRows.push(row);
    const sampY = legY + legH + 34 * b, sampRowH = 52 * b, sampH = HS + 26 * b + sampRows.length * sampRowH;
    const note = T(isGeo ? '按实际位置绘制线路和站台，换乘站共用一个站名。' : '线路只走水平、竖直和 45° 方向，站距统一，不代表实际距离；同向线路并排绘制，江河湖海只示意大致位置。');
    const footY = sampY + sampH + 24 * b, ch = Math.round(footY + FS + 40 * b);
    // ---- 画 ----
    let s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + cw + '" height="' + ch + '" viewBox="0 0 ' + cw + ' ' + ch + '">';
    s += '<style>.pt{font-family:' + font + '}.t1{font-size:' + f(TS) + 'px;font-weight:800;fill:' + P.text + '}.t2{font-size:' + f(SS) + 'px;fill:' + P.sub + '}.th{font-size:' + f(HS) + 'px;font-weight:800;fill:' + P.text + '}' +
      '.tn{font-size:' + f(NS) + 'px;font-weight:700;fill:' + P.text + '}.tm{font-size:' + f(MS) + 'px;fill:' + P.sub + '}.tf{font-size:' + f(FS) + 'px;fill:' + P.foot + '}.tb{font-size:' + f(24 * b) + 'px;font-weight:800;fill:' + P.sub + ';letter-spacing:' + f(2 * b) + 'px}</style>';
    s += '<rect width="' + cw + '" height="' + ch + '" fill="' + P.paper + '"/>';
    // 页眉：线路色条（各线等宽）、标题、副标题（· 分隔）、右侧游戏名
    if (lines.length) { const sw = cw / lines.length; lines.forEach(function (o, k) { s += '<rect x="' + f(k * sw) + '" y="0" width="' + f(sw + 1) + '" height="' + f(strip) + '" fill="' + col(o.L) + '"/>'; }); }
    s += '<g class="pt"><text class="t1" x="' + f(pad) + '" y="' + f(titleY) + '">' + E(title) + '</text>';
    s += '<text class="t2" x="' + f(pad) + '" y="' + f(subY) + '">' + sub.map(E).join('<tspan fill="' + P.rule + '">  │  </tspan>') + '</text>';
    s += '<text class="tb" x="' + f(cw - pad) + '" y="' + f(titleY) + '" text-anchor="end">' + E(brand) + '</text></g>';
    s += '<rect x="' + f(pad) + '" y="' + f(headH - 2 * b) + '" width="' + f(cw - 2 * pad) + '" height="' + f(2 * b) + '" fill="' + P.rule + '"/>';
    // 线网
    clone.setAttribute('x', f((cw - mapW) / 2)); clone.setAttribute('y', f(headH + 4 * b)); clone.setAttribute('width', f(mapW)); clone.setAttribute('height', f(mapH));
    s += new XMLSerializer().serializeToString(clone);
    // 线路图例
    if (lines.length) {
      s += '<rect x="' + f(pad) + '" y="' + f(legY - 18 * b) + '" width="' + f(cw - 2 * pad) + '" height="' + f(1.5 * b) + '" fill="' + P.rule + '"/>';
      s += '<g class="pt"><text class="th" x="' + f(pad) + '" y="' + f(legY + HS) + '">' + E(en ? 'Lines' : T('线路')) + '</text>';
      lines.forEach(function (o, k) {
        const x = pad + (k % cols) * colW, y = legItemsY + Math.floor(k / cols) * rowH, c = col(o.L);
        s += '<rect x="' + f(x) + '" y="' + f(y) + '" width="' + f(badgeW) + '" height="' + f(badgeH) + '" rx="' + f(9 * b) + '" fill="' + c + '"/>';
        s += '<text x="' + f(x + badgeW / 2) + '" y="' + f(y + badgeH / 2 + 7 * b) + '" text-anchor="middle" style="font-size:' + f(19 * b) + 'px;font-weight:800;fill:' + AX.ink(AX.line(o.L)) + '">' + E(M.lineBadge(o.L)) + '</text>';
        s += '<text class="tn" x="' + f(x + badgeW + 18 * b) + '" y="' + f(y + 18 * b) + '">' + E(T(o.L.name)) + '</text>';
        s += '<text class="tm" x="' + f(x + badgeW + 18 * b) + '" y="' + f(y + 42 * b) + '">' + E(lineMeta(o)) + '</text>';
      });
      s += '</g>';
    }
    // 线型样例（在线网单位里画，线宽、虚线与车站标志和图上一致）
    s += '<g class="pt"><text class="th" x="' + f(pad) + '" y="' + f(sampY + HS) + '">' + E(en ? 'Legend' : T('图例')) + '</text></g>';
    sampRows.forEach(function (rk, r) {
      let x = pad; const yMid = sampY + HS + 26 * b + r * sampRowH + sampRowH / 2 - 6 * b;
      for (const k of rk) {
        const sm = samples[k], L0 = 96 * ub, y0 = 0, w0 = 11, gx = 'translate(' + f(x) + ' ' + f(yMid) + ') scale(' + f(sc) + ')';
        let part = '';
        const seg = function (type, hex, sys) {
          const d = 'M0 ' + y0 + 'L' + f(L0) + ' ' + y0, SL = sys ? M.sysLookOf(sys) : null, wd = w0 * (SL ? SL.k : 1);
          let o = sysLayer(SL, d, hex, wd, true) + '<path d="' + d + '" stroke="' + hex + '" stroke-width="' + f(wd) + '" stroke-linecap="round" fill="none"/>' + sysLayer(SL, d, hex, wd, false);
          if (type === 'elevated') o += '<path d="' + d + '" class="nm-elev"/>'; else if (type === 'surface') o += '<path d="' + d + '" class="nm-surf"/>';
          return o;
        };
        if (sm[0] === 'line') part = seg(sm[1], c0);
        else if (sm[0] === 'sys') part = seg('underground', c0, sm[1]);
        else if (sm[0] === 'station') part = '<path d="M0 0L' + f(L0) + ' 0" stroke="' + c0 + '" stroke-width="' + f(w0) + '" stroke-linecap="round"/><circle cx="' + f(L0 / 2) + '" cy="0" r="' + (isGeo ? 6.5 : 7.2) + '" class="nm-st" stroke="' + c0 + '"/>';
        else if (isGeo && sm[0] === 'hub') part = geoPlatform(L0 / 2, 0, L0 * .38, 0, c0, c1);
        else if (sm[0] === 'hub') { const r0 = isGeo ? 11 : 12.5, cols2 = [c0, c1]; part = '<path d="M0 0L' + f(L0) + ' 0" stroke="' + c0 + '" stroke-width="' + f(w0) + '"/><path d="M' + f(L0 / 2) + ' ' + f(-L0 / 3) + 'L' + f(L0 / 2) + ' ' + f(L0 / 3) + '" stroke="' + c1 + '" stroke-width="' + f(w0) + '"/>' + (plainHub(L0 / 2, 0, cols2, r0)); }
        else if (sm[0] === 'level') {   // 地下线与高架线在同一座车站相交，站台分层
          const r0 = isGeo ? 11 : 12.5, dv = 'M' + f(L0 / 2) + ' ' + f(-L0 / 3) + 'L' + f(L0 / 2) + ' ' + f(L0 / 3);
          part = '<path d="M0 0L' + f(L0) + ' 0" stroke="' + c0 + '" stroke-width="' + f(w0) + '"/><path d="' + dv + '" stroke="' + c1 + '" stroke-width="' + f(w0) + '"/><path d="' + dv + '" class="nm-elev"/>' +
            (plainHub(L0 / 2, 0, [c0, c1], r0)) + levelBadge(L0 / 2 + r0 * 0.9, -r0 * 0.9, 15, ['elevated', 'underground']);
        }
        else if (sm[0] === 'walk') part = '<circle cx="9" cy="0" r="' + (isGeo ? 6.5 : 7.2) + '" class="nm-st" stroke="' + c0 + '"/><circle cx="' + f(L0 - 9) + '" cy="0" r="' + (isGeo ? 6.5 : 7.2) + '" class="nm-st" stroke="' + c1 + '"/><g class="nm-walk"><path class="o" d="M17 0L' + f(L0 - 17) + ' 0"/><path class="i" d="M17 0L' + f(L0 - 17) + ' 0"/></g>';
        s += '<g class="nm-svg"><g transform="' + gx + '" fill="none" stroke-linejoin="round">' + part + '</g></g>';
        s += '<text class="pt tm" x="' + f(x + sampW + sampGap) + '" y="' + f(yMid + MS * 0.36) + '">' + E(sm[2]) + '</text>';
        x += sampItemW[k];
      }
    });
    // 底注
    s += '<g class="pt"><text class="tf" x="' + f(pad) + '" y="' + f(footY + FS) + '">' + E(note) + '</text>';
    s += '<text class="tf" x="' + f(cw - pad) + '" y="' + f(footY + FS) + '" text-anchor="end">' + E(en ? 'Made with ' + brand : '《' + brand + '》') + '</text></g>';
    // 线型样例借用线路图的样式表（.nm-svg 开头的规则）
    s = s.replace('</style>', '</style><style>' + mapCSS() + '</style>');
    return { svg: s + '</svg>', w: cw, h: ch };
  }
  function exportPNG() {
    const g = game(), svg = root && root.querySelector('.nm-svg');
    if (!g || !svg || !view || exporting || !canExport() || (CM.NetReplay && CM.NetReplay.active())) return;
    setExporting(true);
    const fail = function (msg) { setExporting(false); ui.toast('导出失败：' + msg, 'bad'); };
    const net = useDraft && g.draft ? g.draft.net : g.net, D = CM.DATA, isGeo = geographic;
    const font = mapFont(), P = palette();
    const W = view.W, H = view.H;
    const clone = svg.cloneNode(true);
    clone.setAttribute('viewBox', view.fullX + ' ' + view.fullY + ' ' + W + ' ' + H);
    clone.setAttribute('width', W.toFixed(0)); clone.setAttribute('height', H.toFixed(0));
    clone.removeAttribute('style');   // 平移途中的临时变换不带进导出图
    clone.classList.remove('focusing', 'lod-a', 'lod-b', 'replaying');
    clone.querySelectorAll('.on').forEach(function (el) { el.classList.remove('on'); });
    const layer = clone.querySelector('.nm-lines');
    if (layer) Array.from(layer.children).sort(function (a, b) { return Number(a.dataset.order) - Number(b.dataset.order); }).forEach(function (node) { layer.appendChild(node); });
    const st = document.createElementNS('http://www.w3.org/2000/svg', 'style'); st.textContent = mapCSS();
    clone.insertBefore(st, clone.firstChild);
    let poster = null;
    try { poster = posterSVG(g, net, clone, W, H, isGeo, font, P); } catch (err) { console.error(err); fail('无法绘制示意图'); return; }
    const img = new Image();
    img.onload = function () { try {
      const cv = document.createElement('canvas');
      cv.width = poster.w; cv.height = poster.h;
      const c = cv.getContext('2d');
      c.drawImage(img, 0, 0);
      cv.toBlob(function (blob) {
        if (!blob) { fail('无法生成图片'); return; }
        const tr = CM.I18n ? CM.I18n.text : s => s;
        const filename = tr(isGeo ? '地铁地理线网图' : '地铁线路示意图') + '-' + tr(D.city || '城市') + '-' + U.fileDate(g.clock.y, g.clock.m) + '.png';
        try { U.downloadBlob(blob, filename); ui.toast('已导出线路示意图（' + cv.width + '×' + cv.height + ' PNG）', 'good'); setExporting(false); } catch (e) { fail('无法保存图片：' + e.message); }
      }, 'image/png');
    } catch (err) { console.error(err); fail('无法绘制示意图'); } };
    img.onerror = function () { fail('无法绘制示意图'); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(poster.svg);
  }

  let fresh = true;
  // 线路图只读线网：整个绘制期间共用区段与线路索引（v2.6），几百条线时不必每次遍历全网
  function render(keepView) {
    const g = game(); if (!g || !root) return;
    M.withSegIndex([g.net, g.draft && g.draft.net], function () { renderNow(keepView); });
  }
  function renderNow(keepView) {
    const g = game(); if (!g || !root) return;
    const savedView = keepView && view ? Object.assign({}, view) : null;
    const hasDraft = !!(g.draft && g.draftEval() && g.draftEval().changed);
    if (!hasDraft) useDraft = false;
    const net = useDraft && g.draft ? g.draft.net : g.net;
    if (CM.NetReplay) CM.NetReplay.stop(true);
    root.innerHTML = '';
    root.appendChild(h('style', { html: mapCSS() }));
    const chips = h('div', { class: 'nm-chips' }), KM = lineKm(g);
    for (const lid of M.sortIds(Object.keys(net.lines))) {
      const L = net.lines[lid], tp = M.lineTopo(net, lid);
      if (tp.topo === 'empty') continue;
      chips.appendChild(h('button', { class: 'nm-chip', 'data-id': lid, 'data-silent': '1', 'data-tip': M.TOPO_NAME[tp.topo] + ' · 点击突出显示', onclick: function () { focus = focus === lid ? null : lid; applyFocus(); } }, h('span', { class: 'swatch', style: { background: AX.line(L) } }), L.name, h('span', { class: 'nm-chip-n muted' }, tp.stations.length + ' 站 · ' + kmText(KM.get(lid)))));
    }
    // 线路多时条目放不下：滚轮横向滚动
    chips.addEventListener('wheel', function (e) { if (chips.scrollWidth > chips.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { chips.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    CM.UI.dragStrip(chips, '.nm-chip');
    const nLines = chips.childNodes.length, nStations = Object.keys(net.stations).filter(function (sid) { return !net.stations[sid].v && M.stationLines(net, sid).length; }).length;
    const head = h('div', { class: 'stats-head nm-head' }, h('span', { class: 'badge b-blue' }, CM.icon('network')),
      h('div', { class: 'nm-heading' }, h('h2', null, (CM.DATA.city || '') + '地铁线网'), h('div', { class: 'tiny muted' }, g.clock.y + ' 年 ' + g.clock.m + ' 月')),
      h('div', { class: 'seg-ctl sm nm-mode', 'aria-label': '线路图布局' }, [[true, '地理线网'], [false, '线路图']].map(function (o) { return h('button', { class: geographic === o[0] ? 'on' : '', 'data-mode': o[0] ? 'geographic' : 'schematic', 'aria-pressed': geographic === o[0] ? 'true' : 'false', 'data-silent': '1', onclick: function () { if (geographic !== o[0]) { geographic = o[0]; CM.Sound && CM.Sound.play('soft'); render(); } } }, o[1]); })),
      hasDraft ? h('div', { class: 'seg-ctl sm' }, [[false, '正式网络'], [true, '含草案']].map(function (o) { return h('button', { class: useDraft === o[0] ? 'on' : '', 'data-silent': '1', onclick: function () { if (useDraft !== o[0]) { useDraft = o[0]; focus = null; render(); } } }, o[1]); })) : null,
      h('div', { class: 'grow' }),
      h('button', { class: 'btn sm nm-replay', 'aria-label': '成长回放', 'data-tip': '从第一条线开始回放线网的成长，线路随时代平滑变化', disabled: (!nLines && !hasHistory(g)) || useDraft, onclick: function () { if (CM.NetReplay) CM.NetReplay.start(API); } }, CM.icon('play'), '成长回放'),
      h('div', { class: 'nm-tools' },
        h('button', { class: 'hbtn', 'data-tip': '放大', onclick: function () { zoomAt(0.7); } }, CM.icon('plus')),
        h('button', { class: 'hbtn', 'data-tip': '缩小', onclick: function () { zoomAt(1 / 0.7); } }, CM.icon('minus')),
        h('button', { class: 'hbtn', 'data-tip': '显示全部', onclick: fitView }, CM.icon('expand')),
        h('button', { class: 'hbtn' + (showTerrain ? ' on' : ''), 'aria-label': '查看地形', 'data-tip': geographic ? (showTerrain ? '隐藏地形（江河、湖海与山林）' : '显示地形（江河、湖海与山林）') : (showTerrain ? '隐藏江河湖海底图' : '显示江河湖海底图'), 'data-silent': '1', onclick: function () { showTerrain = !showTerrain; CM.Sound && CM.Sound.play('toggle'); render(true); } }, CM.icon('mountain'))),
      h('button', { class: 'btn sm nm-export', 'aria-label': '导出 PNG', 'data-tip': '导出完整的图（含标题与线路图例）', disabled: exporting || !nLines, onclick: exportPNG }, CM.icon('export'), h('span', { class: 'nm-export-t' }, exporting ? '正在导出…' : '导出 PNG')),
      h('button', { class: 'hbtn nm-close', 'data-tip': '关闭', 'data-key': 'Esc', onclick: function () { NetMap.close(); } }, CM.icon('close')));
    tgt = null;
    const canvas = build(g);
    if (!canvas.classList.contains('nm-canvas')) head.querySelectorAll('.nm-tools button, .btn').forEach(function (b) { b.disabled = true; });
    const bar = h('div', { class: 'nm-bar' }, nLines ? h('div', { class: 'nm-sum' }, nLines + ' 条线路 · ' + nStations + ' 座车站 · ' + kmText(KM.total)) : null, nLines ? chips : null);
    if (canvas.classList.contains('nm-canvas')) canvas.appendChild(h('div', { class: 'nm-foot' }, legend(), h('span', { class: 'nm-hint' }, '滚轮缩放 · 拖动平移 · 点击车站定位')));
    const body = h('div', { class: 'nm-body' }, bar, canvas);
    // 只有打开时播放入场动画；打开后切换正式 / 含草案或网络变化时就地重绘，不闪动
    const win = h('div', { class: 'stats-win nm-win' + (fresh ? '' : ' static'), onclick: function (e) { e.stopPropagation(); } }, head, body);
    fresh = false;
    root.appendChild(win);
    if (savedView && view && savedView.W === view.W && savedView.H === view.H) { Object.assign(view, savedView); setView(); }
    else if (canvas.classList.contains('nm-canvas')) setView();
    root.onclick = function () { NetMap.close(); };
    if (canvas.classList.contains('nm-canvas')) bindPanZoom(canvas);
    if (focus && !net.lines[focus]) focus = null;
    applyFocus();
  }

  let openJob = 0;
  // 给成长回放用（netreplay.js）
  const API = {
    root: function () { return root; }, canvas: function () { return root && root.querySelector('.nm-canvas'); }, svg: function () { return root && root.querySelector('.nm-svg'); },
    // 回放跟镜头时直接按新视野重画（回放中大部分图层隐藏，重画很轻）
    view: function () { return view; }, setView: function (lazy) { setView(!lazy, true); }, fitView: fitView, geographic: function () { return geographic; }, spacing: function () { return lastSpacing; },
    computeRoutes: computeRoutes, walkTransfers, differentLines, hubGeom: hubGeom, palette: palette, medianSpacing: medianSpacing,
    waterLayer: function (G, P, med, magnify) { return showTerrain ? waterLayer(game() && game().city, G, P, med, magnify) : null; }, mapFont: mapFont, mapCSS: mapCSS, ui: function () { return ui; },
    setBusy: function (on) { const b = root && root.querySelector('.nm-export'); if (b) b.disabled = on || exporting || !canExport(); },
  };
  const NetMap = {
    open: function (u) {
      if (CM.NetReplay) CM.NetReplay.stop(true);
      ui = u;
      const g = game();
      if (g && g.id !== openedGameId) { openedGameId = g.id; focus = null; useDraft = false; }
      if (!root) { root = h('div', { id: 'netmap', class: 'hidden' }); document.getElementById('app').appendChild(root); }
      root.classList.remove('hidden');
      fresh = true;
      // 线路很多时排版要一会儿：先显示窗口与提示，画面刷新后再开始（v2.6）
      if (g && Object.keys(g.net.segments).length > 400) {
        root.innerHTML = '';
        root.appendChild(h('div', { class: 'stats-win nm-win static' }, h('div', { class: 'nm-empty' }, CM.icon('network', 40), h('div', null, '正在绘制线路图…'))));
        const job = ++openJob;
        requestAnimationFrame(function () { setTimeout(function () { if (job === openJob && NetMap.isOpen()) render(); }, 0); });
      } else render();
    },
    close: function () { tgt = null; ++openJob; if (CM.NetReplay) CM.NetReplay.stop(true); if (root) { root.classList.add('hidden'); root.innerHTML = ''; } },
    exportPNG: function () { exportPNG(); },
    paper: function () { return palette().paper; },
    // 当前线网的线路图缩略图（城市总评的海报用）：不打开窗口，也不改变窗口里正在看的内容
    snapshot: function (maxW) {
      return new Promise(function (resolve) {
        const g = game(); if (!g) { resolve(null); return; }
        const sg = geographic, su = useDraft, v0 = view; let el = null, v = null;
        try { geographic = false; useDraft = false; M.withSegIndex([g.net], function () { el = build(g); }); v = view; } catch (e) { console.error(e); }
        geographic = sg; useDraft = su; view = v0;
        const svg = el && el.querySelector ? el.querySelector('.nm-svg') : null;
        if (!svg || !v) { resolve(null); return; }
        const P = palette(), sc = Math.min(maxW / v.W, 1500 / v.H, 2), cw = Math.round(v.W * sc), ch = Math.round(v.H * sc);
        svg.setAttribute('viewBox', v.fullX + ' ' + v.fullY + ' ' + v.W + ' ' + v.H); svg.setAttribute('width', cw); svg.setAttribute('height', ch);
        const st = document.createElementNS('http://www.w3.org/2000/svg', 'style'); st.textContent = mapCSS(); svg.insertBefore(st, svg.firstChild);
        const img = new Image();
        img.onload = function () { try { const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const c = cv.getContext('2d'); c.fillStyle = P.paper; c.fillRect(0, 0, cw, ch); c.drawImage(img, 0, 0, cw, ch); resolve(cv.toDataURL('image/webp', 0.82)); } catch (e) { console.error(e); resolve(null); } };
        img.onerror = function () { resolve(null); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
      });
    },
    isOpen: function () { return !!root && !root.classList.contains('hidden'); },
    refresh: function (keepView) { if (NetMap.isOpen()) render(!!keepView); },
  };
  CM.NetMap = NetMap;
})(window.CM);
