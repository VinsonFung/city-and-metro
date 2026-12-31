'use strict';
// 新增地图的专属地标：按真实建筑的尺寸（米）与外形建模，朝向来自 OSM 建筑轮廓。只做轮廓级细节，不用贴图。
// 显示时高度放大 2 倍（Batch.finish 的 group.scale.y），和城市里其他建筑一致：
// 高层按真实高度建；球、穹顶、观景轮、雕像等形状敏感的部分高度按一半建，屏幕上才是圆的。
(function (CM) {
  const T = window.THREE;
  if (!T || !CM.Models3D) return;
  const { Design, facade, clock, archPortal, airliner } = CM.Models3D.parts;
  const PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos;
  const COL = {
    granite: [0xb7b3a8, 0x7c7f83, 0x3a3a38], lime: [0xdcd4c0, 0x9a9a90, 0x6a5f4a], cream: [0xe9e0c8, 0xa7a18e, 0x7a6a48],
    brown: [0x7b5f55, 0x5b4b48, 0x2e2420], tan: [0xc9a98a, 0x8d7768, 0x55402f], brick: [0xa85f4b, 0x7c5548, 0x4a2e22],
    copper: [0x83b5a2, 0x5d8478, 0x2c4a40], steel: [0xc6ced6, 0x85919d, 0x2c3a48], silver: [0xe2e7ec, 0x9aa6b2, 0x3c4a58],
    gold: [0xd9b24a, 0xc8a24a, 0x7a5a12], rust: [0x9c5a38, 0x6f4a36, 0x3a2214], red: [0xb8402e, 0x8e4438, 0x6e2418],
    water: [0x7fb4d4, 0x2e4a60, 0], lawn: [0x9cc58e, 0x36594c, 0], navy: [0x34507a, 0x2c4266, 0x12203a], lead: [0x77838c, 0x4d5862, 0x1e2830],
    pale: [0xf2efe6, 0xb0b4b4, 0x8a8066], dirt: [0xc49a6c, 0x6e5a48, 0], yellow: [0xe2b632, 0xb99a3c, 0x6f5610], green: [0x3d7f63, 0x2f5f4e, 0x153a2a],
    pink: [0xd9a0a0, 0x94707a, 0x4a2f34], apricot: [0xe4c27a, 0xa89868, 0x6a5a30], blue: [0x4f86c4, 0x3d6494, 0x1a3660], purple: [0x7a5ca8, 0x5a4a80, 0x2e2250], orange: [0xd98a3d, 0xa06a38, 0x5a3412],
  };
  // 造型工具。局部坐标：x 向东、z 向南（旋转后沿建筑长边），y 向上，单位米
  function kit(K) {
    const B = K.B, N = K.N, cache = {};
    const c = n => cache[n] || (cache[n] = B.mat(N ? COL[n][1] : COL[n][0], N, COL[n][2] || 0));
    const glass = (seed, col) => facade(B, N, seed, col);
    const done = rot => { const o = K.finish(); if (rot != null) o.group.rotation.y = -rot * PI / 180; return o; };
    const ngon = (r, n, a0 = 0, x = 0, z = 0, rz = r) => Array.from({ length: n }, (_, j) => { const a = a0 + j / n * TAU; return [x + cos(a) * r, z + sin(a) * rz]; });
    const chamfer = (w, d, e, x = 0, z = 0) => [[x - w / 2 + e, z - d / 2], [x + w / 2 - e, z - d / 2], [x + w / 2, z - d / 2 + e], [x + w / 2, z + d / 2 - e], [x + w / 2 - e, z + d / 2], [x - w / 2 + e, z + d / 2], [x - w / 2, z + d / 2 - e], [x - w / 2, z - d / 2 + e]];
    const at = (pts, y) => pts.map(p => [p[0], y, p[1]]);
    const prism = (pts, lo, hi, m) => B.prism(pts, lo, hi, m);
    const loft = (a, ya, b, yb, m, cap = true) => B.loft(at(a, ya), at(b, yb), m, cap);
    const grow = (pts, k) => { let x = 0, z = 0; for (const p of pts) { x += p[0]; z += p[1]; } x /= pts.length; z /= pts.length; return pts.map(p => [x + (p[0] - x) * k, z + (p[1] - z) * k]); };
    // 四面竖向壁柱
    const ribs = (w, d, lo, hi, n, m, x = 0, z = 0, t = .5) => { if (hi <= lo) return; const nz = Math.max(2, Math.round(n * d / w)); for (const s of [-1, 1]) { for (let j = 0; j <= n; j++) K.box(x + (j / n - .5) * w, z + s * d / 2, t, t * 1.3, lo, hi - lo, m); for (let j = 0; j <= nz; j++) K.box(x + s * w / 2, z + (j / nz - .5) * d, t * 1.3, t, lo, hi - lo, m); } };
    const rings = (w, d, lo, hi, step, m, x = 0, z = 0, t = .5) => { for (let y = lo; y < hi; y += step) K.box(x, z, w + t * 2, d + t * 2, y, t, m); };
    // 沿任意轮廓立竖杆
    const perim = (pts, lo, hi, step, r, m) => { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let j = 0; j < n; j++) { const t = j / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; K.rod([x, lo, z], [x, hi, z], r, m); } } };
    const colX = (x0, x1, z, y, h, n, r, m, cap = m) => { for (let j = 0; j < n; j++) { const x = n > 1 ? x0 + (x1 - x0) * j / (n - 1) : x0; K.cyl(x, z, r, y, h, m, r, 10); K.box(x, z, r * 2.8, r * 2.8, y + h - .7, .7, cap); K.box(x, z, r * 2.6, r * 2.6, y, .6, cap); } };
    const colZ = (x, z0, z1, y, h, n, r, m, cap = m) => { for (let j = 0; j < n; j++) { const z = n > 1 ? z0 + (z1 - z0) * j / (n - 1) : z0; K.cyl(x, z, r, y, h, m, r, 10); K.box(x, z, r * 2.8, r * 2.8, y + h - .7, .7, cap); K.box(x, z, r * 2.6, r * 2.6, y, .6, cap); } };
    // 人字形屋顶 / 山花：屋脊沿局部 z，ry 为整体转角
    const gable = (cx, cz, w, d, y, h, m, ry = 0) => { const ca = cos(ry), sa = sin(ry), P = (u, v, q) => [cx + u * ca + q * sa, v, cz - u * sa + q * ca], a = P(-w / 2, y, d / 2), b = P(w / 2, y, d / 2), t = P(0, y + h, d / 2), e = P(-w / 2, y, -d / 2), f = P(w / 2, y, -d / 2), g = P(0, y + h, -d / 2); B.tri(a, b, t, m); B.tri(f, e, g, m); B.quad(b, f, g, t, m); B.quad(e, a, t, g, m); };
    const lit = (i, j) => N && ((i * 7 + j * 13) % 11 < 7) ? K.lamp : K.dark;
    // 一面矩形窗格：中心 (cx,cz)，朝向 ry（0 朝 +z，PI/2 朝 +x）
    const grid = (cx, cz, w, y, h, cols, rows, ry = 0) => { const ca = cos(ry), sa = sin(ry), ww = w / cols, hh = h / rows; for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { const u = (q + .5) * ww - w / 2; B.box(cx + u * ca, y + (r + .25) * hh, cz - u * sa, ww * .46, hh * .52, .16, lit(q, r), ry); } };
    // 一个拱窗
    const win = (x, z, y, w, h, ry = 0, m) => { const s = new T.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, PI, false); s.closePath(); const g = new T.ShapeGeometry(s, 8); B.add(g, m || (N ? K.lamp : K.dark), x, y, z, 1, 1, 1, 0, ry); g.dispose(); };
    const arches = (cx, cz, w, y, ww, h, n, ry = 0, m) => { const ca = cos(ry), sa = sin(ry); for (let j = 0; j < n; j++) { const u = n > 1 ? (j / (n - 1) - .5) * w : 0; win(cx + u * ca, cz - u * sa, y, ww, h, ry, m); } };
    // 回转体：prof = [[y, r], ...]
    const revolve = (prof, m, n = 24, x = 0, z = 0, k = 1, rot = 0) => { for (let j = 0; j + 1 < prof.length; j++) { const a = prof[j], b = prof[j + 1]; B.loft(K.ring(x, z, Math.max(.05, a[1]), Math.max(.05, a[1] * k), a[0], n, rot), K.ring(x, z, Math.max(.05, b[1]), Math.max(.05, b[1] * k), b[0], n, rot), m, j + 2 === prof.length); } };
    // 环带（看台、外墙）
    const band = (rx0, rz0, y0, rx1, rz1, y1, m, n = 48, x = 0, z = 0) => { const a = K.ring(x, z, rx0, rz0, y0, n), b = K.ring(x, z, rx1, rz1, y1, n); for (let j = 0; j < n; j++) B.quad(a[j], a[(j + 1) % n], b[(j + 1) % n], b[j], m); };
    const spire = (x, z, w, y, h, m, d = w) => K.taper(x, z, w, d, .25, .25, y, h, m);
    // 竖直的圆轮：屏幕上是正圆（y 压一半）。ret: 取圆周上一点
    const wheel = (r, cy, n, tube, spoke, cab, cabM, m, depth = 3) => {
      const p = (a, rr, q = 0) => [cos(a) * rr, cy + sin(a) * rr * .5, q];
      for (let j = 0; j < n; j++) { const a = j / n * TAU, b = (j + 1) / n * TAU; for (const q of [-depth / 2, depth / 2]) { K.rod(p(a, r, q), p(b, r, q), tube, m); K.rod(p(a, r * .93, q), p(b, r * .93, q), tube * .6, m); } K.rod(p(a, r, -depth / 2), p(a, r * .93, depth / 2), tube * .4, m); if (j % 2 === 0) for (const q of [-depth / 2, depth / 2]) K.rod(p(a, r * .93, q), [0, cy, 0], spoke, m); if (cab) { const o = p(a, r + cab * .9, 0); K.sphere(o[0], 0, o[1], cab, cab * .55, cab * .8, cabM); } }
      return p;
    };
    // 沿 x 方向拉伸的截面：pts = [[z, y], ...]
    const extrudeX = (pts, x0, x1, m) => { const n = pts.length; for (let j = 0; j < n; j++) { const a = pts[j], b = pts[(j + 1) % n]; B.quad([x0, a[1], a[0]], [x1, a[1], a[0]], [x1, b[1], b[0]], [x0, b[1], b[0]], m); } for (const f of T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(p[0], p[1])), [])) for (const x of [x0, x1]) B.tri([x, pts[f[0]][1], pts[f[0]][0]], [x, pts[f[1]][1], pts[f[1]][0]], [x, pts[f[2]][1], pts[f[2]][0]], m); };
    return { B, N, c, glass, done, ngon, chamfer, prism, loft, grow, ribs, rings, perim, colX, colZ, gable, grid, win, arches, revolve, band, spire, wheel, extrudeX };
  }
  const cities = CM.Models3D.cities;
  const city = fn => (lm, R) => { if (lm.fac) return null; const K = new Design(lm, R); return fn(K, kit(K), lm.id, lm, R); };
  // 多跨拱形铁路站棚：沿 x 排列，轴线沿 z
  function shedOf(K, spans, w, z0, z1, h, base, m, x0 = 0) { const B = K.B; for (let s = 0; s < spans; s++) { const cx = x0 + (s - (spans - 1) / 2) * w; for (let j = 0; j < 10; j++) { const a = j / 10 * PI, b = (j + 1) / 10 * PI, P = (t, z) => [cx + cos(t) * w * .48, base + sin(t) * h, z]; B.quad(P(a, z0), P(b, z0), P(b, z1), P(a, z1), m); } for (let k = 0; k <= 8; k++) { const z = z0 + (z1 - z0) * k / 8; for (let j = 0; j < 10; j += 2) { const a = j / 10 * PI, b = (j + 2) / 10 * PI; K.rod([cx + cos(a) * w * .48, base + sin(a) * h + .12, z], [cx + cos(b) * w * .48, base + sin(b) * h + .12, z], .16, K.slate); } } } }
  // 椭圆看台：场芯可选田径跑道
  function bowlOf(K, X, rx, rz, h, seat, track) { const { c, band } = X; K.cyl(0, 0, rx * .99, 0, .6, K.paving, rz * .99, 48); if (track) K.cyl(0, 0, rx * .62, .6, .2, c('red'), rz * .62, 40); K.box(0, 0, Math.min(112, rx * 1.05), Math.min(72, rz * .85), .6, .25, c('lawn')); for (let k = 0; k < 8; k++) band(rx * (.62 + k * .045), rz * (.62 + k * .045), 3 + k * h / 11, rx * (.665 + k * .045), rz * (.665 + k * .045), 3 + (k + 1) * h / 11, k % 2 ? K.concrete : seat); band(rx, rz, h, rx, rz, 0, K.concrete); }
  // 中式殿堂：墙身、前后檐柱、歇山顶与屋脊；dbl 为重檐
  function hallOf(K, x, z, w, d, h, rh, wall, roof, dbl) { K.box(x, z, w, d, 0, h, wall); K.columns(x, z, w * .96, d + .8, 0, h - .4, Math.max(4, Math.round(w / 5)), wall); if (dbl) { K.roof(x, z, w + 5, d + 5, h, rh * .55, roof, 1); K.box(x, z, w * .72, d * .68, h + rh * .4, rh * .5, wall); K.roof(x, z, w * .78 + 4, d * .74 + 4, h + rh * .9, rh, roof, 1.2); } else K.roof(x, z, w + 5, d + 5, h, rh, roof, 1.2); }

  // ---------------- 纽约 ----------------
  // 曼哈顿街网相对正北偏转约 29°：rot=29 时局部 x 沿横街向东，局部 z 沿大道向下城
  cities.ny = city((K, X, id) => {
    const { B, N, c, glass, done, chamfer, prism, loft, grow, ribs, perim, colX, colZ, gable, grid, win, arches, revolve, spire, wheel } = X, MH = 29;
    // 棒球场：外圈看台 + 扇形草地 + 红土内场，本垒在 +z 一侧
    const ballpark = (rx, rz, h, wall, seat) => {
      K.cyl(0, 0, rx * .98, 0, .6, K.paving, rz * .98, 48);
      const fan = [[0, rz * .55]]; for (let j = 0; j <= 18; j++) { const a = -PI * .75 + j / 18 * PI * .5 - 0; fan.push([cos(a) * rx * .62, rz * .55 + sin(a) * rz * 1.0]); }
      prism(fan, .6, .9, c('lawn'));
      const s = rx * .17, hz = rz * .46; prism([[0, hz], [s, hz - s], [0, hz - s * 2], [-s, hz - s]], .9, 1.1, c('dirt'));
      prism([[0, hz - s * .4], [s * .55, hz - s], [0, hz - s * 1.6], [-s * .55, hz - s]], 1.1, 1.3, c('lawn'));
      K.box(0, rz * .7, rx * 1.5, rz * .5, 0, .2, K.paving);
      // 只有本垒后方与两翼有看台，外野敞开
      const ang0 = -.15 * PI, ang1 = 1.15 * PI, n = 34, P = (r1, r2, a, y) => [cos(a) * rx * r1, y, sin(a) * rz * r2];
      for (let k = 0; k < 6; k++) { const r0 = .6 + k * .068, r1 = r0 + .068, y0 = 4 + k * h / 8, y1 = y0 + h / 8; for (let j = 0; j < n; j++) { const a = ang0 + (ang1 - ang0) * j / n, b = ang0 + (ang1 - ang0) * (j + 1) / n; B.quad(P(r0, r0, a, y0), P(r0, r0, b, y0), P(r1, r1, b, y1), P(r1, r1, a, y1), k % 2 ? seat : K.concrete); } }
      for (let j = 0; j < n; j++) { const a = ang0 + (ang1 - ang0) * j / n, b = ang0 + (ang1 - ang0) * (j + 1) / n; B.quad(P(1, 1, a, 0), P(1, 1, b, 0), P(1, 1, b, h), P(1, 1, a, h), wall); }
    };
    switch (id) {
      case 'ny_liberty': {   // 星形堡垒基座、花岗岩台座、铜绿色雕像：右手高举火炬，左手托法典，头戴七芒冠。雕像面朝东南
        prism(Array.from({ length: 22 }, (_, j) => { const a = j / 22 * TAU, r = j % 2 ? 31 : 46; return [cos(a) * r, sin(a) * r]; }), 0, 7, c('granite'));
        K.box(0, 0, 30, 30, 7, 5, c('granite')); K.taper(0, 0, 25, 25, 17, 17, 12, 26, c('granite')); K.box(0, 0, 20, 20, 38, 2, c('lime')); colX(-7, 7, 8.6, 26, 9, 4, .6, c('lime')); colX(-7, 7, -8.6, 26, 9, 4, .6, c('lime'));
        const cu = c('copper');
        revolve([[40, 15], [44, 14.4], [50, 13], [57, 11.8], [64, 11], [70, 11.2], [73.5, 10.4], [75.5, 7], [76.5, 3.4], [78, 3]], cu, 18, 0, 0, .8);
        for (let j = 0; j < 18; j++) { const a = j / 18 * TAU + .1; K.rod([cos(a) * 14.9, 40, sin(a) * 11.9], [cos(a + .22) * 10.9, 71, sin(a + .22) * 8.8], 1.2, cu); }
        K.sphere(0, 0, 81, 5.2, 3.5, 5.2, cu); K.cyl(0, 0, 5.6, 82.4, 1, c('gold'), 5.6, 16, 5.2);
        for (let j = -3; j <= 3; j++) { const a = PI / 2 + j * .4; K.rod([cos(a) * 4.8, 83, sin(a) * 4.8], [cos(a) * 15, 87.6, sin(a) * 15], .55, c('gold')); }
        K.rod([-9.5, 73, 0], [-15, 88, 1], 2.8, cu); K.rod([9.5, 73, 0], [11.5, 65, 6], 2.4, cu); K.box(11.5, 8, 8, 2, 58, 11, cu);
        K.cyl(-15, 1, 2.2, 88, 1.4, cu, 2.2, 10, 4); K.cyl(-15, 1, 4.6, 89.4, .7, c('gold'), 4.6, 12); K.sphere(-15, 1, 92, 3.2, 2.6, 3.2, c('gold'));
        return done(-45);
      }
      case 'ny_ellis': {   // 埃利斯岛主楼：红砖配石灰岩，中央三扇高拱窗，四座铜绿穹顶角楼
        const b = c('brick'), w = c('lime');
        K.box(0, 0, 118, 28, 0, 15, b); K.windows(0, 0, 116, 28, 3, 9, 26, 2); K.box(0, 0, 40, 34, 0, 20, b); K.cornice(0, 0, 40, 34, 20, w); K.taper(0, 0, 40, 34, 18, 14, 20.6, 8, c('copper'));
        arches(0, 17.1, 22, 5, 6.2, 13, 3); K.box(0, 18, 16, 8, 0, 6, c('lime'));
        for (const a of [-1, 1]) { for (const q of [-1, 1]) { K.box(a * 19, q * 16, 7.5, 7.5, 0, 26, w); K.dome(a * 19, q * 16, 4.2, 4.2, 26, 3.2, c('copper')); K.rod([a * 19, 29, q * 16], [a * 19, 32, q * 16], .25, c('gold')); } K.box(a * 56, 0, 12, 32, 0, 18, b); K.taper(a * 56, 0, 12, 32, 6, 24, 18, 5, c('copper')); }
        K.taper(0, 0, 118, 28, 112, 22, 15, 3.5, c('lead')); return done(-45);
      }
      case 'ny_woolworth': {   // 伍尔沃斯大楼：哥特式米白陶板，U 形基座，塔楼逐级收分，铜绿尖顶与四角小尖塔
        const g = glass(241, 0xe6dfcc), w = c('cream'), cu = c('copper');
        K.box(0, 0, 58, 44, 0, 8, w); K.box(14, 0, 30, 44, 8, 112, g); ribs(30, 44, 8, 120, 7, w, 14, 0); for (const s of [-1, 1]) { K.box(-14, s * 15, 28, 14, 8, 104, g); ribs(28, 14, 8, 112, 7, w, -14, s * 15); K.box(-14, s * 15, 29, 15, 112, 1.4, w); }
        const tiers = [[120, 172, 26], [172, 196, 22], [196, 208, 18]];
        for (const [lo, hi, s] of tiers) { K.box(14, 0, s, s, lo, hi - lo, g); ribs(s, s, lo, hi, 6, w, 14, 0, .55); K.box(14, 0, s + 1.2, s + 1.2, hi - .8, .8, w); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.box(14 + a * s / 2, q * s / 2, 3, 3, lo, hi - lo + 5, w); spire(14 + a * s / 2, q * s / 2, 3, hi + 5, 8, cu); } }
        K.taper(14, 0, 18, 18, 8, 8, 208, 20, cu); K.box(14, 0, 8, 8, 228, 5, w); K.taper(14, 0, 8, 8, .4, .4, 233, 8, c('gold')); return done(31);
      }
      case 'ny_flatiron': {   // 熨斗大厦：三角形平面，北端极窄的圆角船头，东侧沿第五大道、西侧沿百老汇斜切
        const out = [[13, 28], [13, -26.5], [12.2, -28.4], [11, -28.4], [-13, 28]], w = c('cream'), g = glass(87, 0xe3dac4);
        prism(out, 0, 12, c('lime')); prism(grow(out, 1.02), 12, 13, w); prism(out, 13, 70, g); perim(out, 13, 70, 3.4, .28, w); prism(grow(out, 1.015), 44, 44.6, w); prism(grow(out, 1.02), 69, 70, w); prism(out, 70, 83, g); perim(out, 70, 83, 3.4, .3, w); prism(grow(out, 1.07), 83, 85.5, w); prism(grow(out, .9), 85.5, 87, c('lead')); return done(MH);
      }
      case 'ny_empire': {   // 帝国大厦：五层基座，逐级退台的石灰岩塔身，顶部铝翼、系泊塔与天线
        const g = glass(443, 0xd8d2c4), st = c('lime'), al = c('steel');
        K.box(0, 0, 130, 57, 0, 24, st); K.box(0, 0, 132, 59, 24, 1, st); grid(0, 28.6, 120, 5, 16, 30, 3); grid(0, -28.6, 120, 5, 16, 30, 3, PI);
        for (const [lo, hi, w, d] of [[25, 92, 98, 50], [92, 128, 84, 47], [128, 262, 66, 41], [262, 312, 54, 37], [312, 322, 42, 32]]) { K.box(0, 0, w, d, lo, hi - lo, g); K.box(0, 0, w + 1.2, d + 1.2, hi - .8, .8, st); ribs(w, d, lo, hi, Math.round(w / 4.5), st, 0, 0, .55); }
        for (const a of [-1, 1]) for (const q of [-1, 1]) K.box(a * 29, q * 17.5, 8, 6, 128, 120, g);
        K.box(0, 0, 30, 26, 322, 22, g); ribs(30, 26, 322, 344, 6, al, 0, 0, .6);
        for (const a of [-1, 1]) for (const q of [-1, 1]) K.rod([a * 15, 322, q * 13], [a * 7, 356, q * 6], 1, al);
        K.cyl(0, 0, 10, 344, 22, al, 10, 8, 7); K.cyl(0, 0, 7, 366, 10, al, 7, 8, 3); K.cyl(0, 0, 2.8, 376, 6, al, 2.8, 8, 1.5); K.cyl(0, 0, 1.5, 382, 61, al, 1.5, 6, .25); return done(MH);
      }
      case 'ny_chrysler': {   // 克莱斯勒大厦：白砖退台，七重放射形不锈钢拱顶，三角窗与细长尖塔
        const wh = c('cream'), g = glass(319, 0xd4cfc4), st = c('silver'), dk = N ? K.lamp : K.dark;
        K.box(0, 0, 64, 62, 0, 18, wh);
        for (const [lo, hi, w, d] of [[18, 62, 64, 60], [62, 128, 52, 50], [128, 205, 42, 40], [205, 240, 34, 32]]) { K.box(0, 0, w, d, lo, hi - lo, g); K.box(0, 0, w + .9, d + .9, hi - .7, .7, wh); ribs(w, d, lo, hi, Math.round(w / 4.5), wh, 0, 0, .5); }
        for (const a of [-1, 1]) for (const q of [-1, 1]) { K.box(a * 21, q * 20, 3, 3, 128, 3, st); K.rod([a * 16, 240, q * 15], [a * 23, 241, q * 22], 1, st); }
        const fan = (w, y0, h) => { for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const tx = nz, tz = -nx, r = w / 2, pt = t => [nx * r + tx * cos(t) * r, y0 + sin(t) * h, nz * r + tz * cos(t) * r], o = [nx * r, y0, nz * r]; for (let j = 0; j < 12; j++) { const a = j / 12 * PI, b = (j + 1) / 12 * PI; B.tri(o, pt(a), pt(b), st); if (j % 2 === 1) { const m = (a + b) / 2, p = t => [nx * (r + .25) + tx * cos(m) * r * t, y0 + sin(m) * h * t, nz * (r + .25) + tz * cos(m) * r * t], q = p(.62); B.tri([q[0] - tx * .7, q[1], q[2] - tz * .7], [q[0] + tx * .7, q[1], q[2] + tz * .7], p(.92), dk); } } } };
        for (let i = 0; i < 7; i++) { const w = 33 - i * 3.9, y0 = 240 + i * 7; K.box(0, 0, w, w, y0, 5, st); fan(w, y0 + 2, 10); }
        K.cyl(0, 0, 3.6, 289, 30, st, 3.6, 8, .2); return done(MH);
      }
      case 'ny_rock': {   // 洛克菲勒中心三十号：东立面笔直、西侧层层退台的细长石板楼，东面是下沉广场和普罗米修斯金像
        const g = glass(259, 0xd4cec0), st = c('lime');
        for (const [x0, x1, lo, hi, d] of [[-81, 81, 0, 30, 57], [-62, 42, 30, 66, 50], [-47, 42, 66, 122, 46], [-34, 42, 122, 182, 42], [-22, 40, 182, 236, 40], [-13, 30, 236, 259, 38]]) { const w = x1 - x0, x = (x0 + x1) / 2; K.box(x, 0, w, d, lo, hi - lo, g); ribs(w, d, lo, hi, Math.round(w / 4), st, x, 0, .5); K.box(x, 0, w + .9, d + .9, hi - .7, .7, st); }
        K.box(120, 0, 66, 66, 0, .4, K.paving); K.box(120, 0, 34, 20, .4, .2, K.dark); K.box(120, 0, 30, 16, .6, .2, c('water')); K.sphere(120, -11, 4, 2.2, 3, 1.6, c('gold')); for (let j = -3; j <= 3; j++) K.rod([98 + j * 0, 0, j * 9], [98, 12, j * 9], .15, c('steel')); for (const s of [-1, 1]) K.box(158, s * 30, 36, 30, 0, 26, st);
        return done(MH);
      }
      case 'ny_radio': {   // 无线电城音乐厅：石灰岩街角，转角处的竖向红色招牌与长长的霓虹雨棚，观众厅上方是阶梯状圆拱屋顶
        const r = c('red'), st = c('lime');
        K.box(0, 0, 71, 61, 0, 26, st); ribs(71, 61, 8, 26, 10, c('cream'), 0, 0, .45); K.box(0, 0, 73, 63, 26, 1, c('cream'));
        for (let j = 0; j < 3; j++) K.cyl(10, 0, 26 - j * 7, 27 + j * .9, .9, c('cream'), 23 - j * 7, 24);
        K.box(-37, 0, 4, 61, 6.4, 1.3, r); K.box(0, 32.5, 71, 4, 6.4, 1.3, r); K.box(-38.5, 0, 1.4, 62, 6.4, 1.4, N ? K.lamp : c('yellow')); K.box(0, 34, 72, 1.4, 6.4, 1.4, N ? K.lamp : c('yellow'));
        K.cyl(-36, 31, 2.6, 8, 28, r, 2.6, 12); for (let j = 0; j < 9; j++) K.box(-37.5, 34.1, .5, .5, 10 + j * 2.8, 1.7, N ? K.lamp : c('pale'));
        grid(-35.7, -4, 50, 12, 11, 12, 3, -PI / 2); grid(4, 30.7, 50, 12, 11, 12, 3); return done(MH);
      }
      case 'ny_wtc1': {   // 世贸一号楼：方形基座向上扭转成旋转 45° 的方形，八个高大的等腰三角形玻璃面，顶上是通信环与天线
        const g = glass(541, 0xa9c4d6), s = c('silver'), H = 417, r = 31, Y = 57, b = [[-r, -r], [r, -r], [r, r], [-r, r]], t = [[0, -r], [r, 0], [0, r], [-r, 0]];
        K.box(0, 0, 63, 63, 0, Y, s); ribs(63, 63, 0, Y, 32, K.white, 0, 0, .45);
        for (let i = 0; i < 4; i++) { const a = b[i], q = b[(i + 1) % 4], u = t[i], v = t[(i + 1) % 4]; B.tri([a[0], Y, a[1]], [q[0], Y, q[1]], [u[0], H, u[1]], g); B.tri([q[0], Y, q[1]], [v[0], H, v[1]], [u[0], H, u[1]], g); }
        loft(t, H, t, H + 1, s); K.cyl(0, 0, 15, H + 1, 5, s, 15, 18); K.cyl(0, 0, 8, H + 6, 10, s, 8, 12, 4); K.cyl(0, 0, 3.4, H + 16, 108, s, 3.4, 8, .3); return done(MH);
      }
      case 'ny_911': {   // “9·11”国家纪念馆：两座双子塔原址上的方形跌水深池，四周橡树广场，中间是斜切的玻璃入口馆
        K.box(0, 0, 196, 196, 0, .3, K.paving);
        for (const s of [-1, 1]) { const z = s * 55, br = c('brown'); for (const q of [-1, 1]) { K.box(0, z + q * 31.5, 67, 3, .3, 1, br); K.box(q * 31.5, z, 3, 64, .3, 1, br); } K.box(0, z, 60, 60, .3, .12, c('water')); K.box(0, z, 22, 22, .42, .1, K.dark); }
        for (let i = -4; i <= 4; i++) for (const q of [-1, 1]) K.tree(i * 21, q * 92, 4); for (let j = -2; j <= 2; j++) for (const q of [-1, 1]) K.tree(q * 58, j * 34, 4.5);
        B.loft(K.rect(34, 0, 44, 24, .3), [[20, 12, -6], [56, 7, -8], [54, 12, 10], [18, 16, 10]], K.glass); return done(MH);
      }
      case 'ny_nyse': {   // 纽约证券交易所：宽街立面六根科林斯巨柱，三角山花上有群雕
        const w = K.white, st = c('lime');
        K.box(0, 0, 70, 45, 0, 36, st); K.box(0, 0, 72, 47, 36, 1.4, w); K.box(0, -6, 62, 28, 37.4, 11, st); K.windows(0, -6, 60, 28, 39, 7, 14, 2);
        K.box(0, 23, 44, 4, 0, 9, st); colX(-19, 19, 25, 9, 19, 6, 1.5, w); K.box(0, 24, 44, 8, 28, 3.2, w); gable(0, 24, 45, 8, 31.2, 6.4, w);
        for (let j = -5; j <= 5; j++) K.box(j * 3.1, 28.4, 1.4, .6, 31.5, 3 - Math.abs(j) * .46, c('lime')); K.box(0, 22.7, 34, .2, 11, 15, N ? K.lamp : K.dark);
        return done(-63.5);
      }
      case 'ny_federal': {   // 联邦厅：希腊复兴式，华尔街一侧八根多立克柱与山花，台阶上立着华盛顿像
        const w = K.white; K.box(0, -6, 28, 44, 0, 17, w); K.box(0, -6, 29, 45, 17, 1.2, w); K.taper(0, -6, 27, 43, 14, 35, 18.2, 2.4, c('lead')); grid(0, 16.2, 16, 5, 10, 3, 2); win(0, 16.2, 3, 3, 7);
        K.steps(0, 24, 28, 9, 7, 3); colX(-12, 12, 21.5, 3, 14, 8, .9, K.white); K.box(0, 18.5, 28.6, 7, 17, 1.2, w); gable(0, 18.5, 29, 7.4, 18.2, 3.8, w); K.cyl(0, 30, .9, 0, 3, c('granite')); K.cyl(0, 30, .6, 3, 2, c('brown'), .6, 8); return done(36.6);
      }
      case 'ny_trinity': {   // 三一教堂：深褐砂岩哥特复兴式，面向百老汇的尖塔
        const b = c('brown'); K.box(-8, 0, 50, 24, 0, 18, b); gable(-8, 0, 21, 50, 18, 9, c('lead'), PI / 2); for (let j = -2; j <= 2; j++) for (const s of [-1, 1]) { K.box(-8 + j * 9.5, s * 12.6, 2, 1.8, 0, 19, b); spire(-8 + j * 9.5, s * 12.6, 2, 19, 4, b); } K.box(-33, 0, 2, 22, 2, 14, b);
        K.box(24, 0, 13.5, 13.5, 0, 56, b); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.box(24 + a * 6.7, q * 6.7, 2, 2, 0, 58, b); spire(24 + a * 6.7, q * 6.7, 2, 58, 6, b); } K.cyl(24, 0, 6.6, 56, 30, b, 6.6, 8, .4); win(30.9, 0, 22, 4, 14, PI / 2); clock(K, 24, 6.9, 44, 1.6); return done(31);
      }
      case 'ny_cityhall': {   // 纽约市政厅：白色石灰石的两翼与门廊，中央铜绿穹顶钟楼，顶上是正义女神
        const w = K.white; K.box(0, -2, 67, 20, 0, 15, w); K.windows(0, -2, 65, 20, 2, 11, 16, 2); for (const s of [-1, 1]) { K.box(s * 28, 3, 11, 30, 0, 17, w); K.cornice(s * 28, 3, 11, 30, 17, w); } K.cornice(0, -2, 67, 20, 15, w); K.taper(0, -2, 64, 18, 58, 13, 15.6, 2.4, c('lead'));
        K.steps(0, 12, 24, 10, 5, 1.8); colX(-10, 10, 10, 1.8, 11, 6, .7, w); K.box(0, 9.8, 23, 3, 13, 1.6, w); K.box(0, -2, 13, 13, 15, 7, w); K.cyl(0, -2, 6, 22, 5, w, 6, 12); colX(0, 0, 3.8, 22, 5, 1, .3, w); K.dome(0, -2, 5.6, 5.6, 27, 3.2, c('copper')); K.cyl(0, -2, .7, 30.2, 3, c('gold')); K.sphere(0, -2, 34, .9, 1.2, .9, c('gold')); clock(K, 0, 4.6, 24.5, 1.6); return done(33.4);
      }
      case 'ny_nypl': {   // 纽约公共图书馆：白色大理石布杂式，第五大道上三个拱门、六根科林斯柱，两端亭阁，台阶前一对石狮
        const w = K.white, st = c('pale'); K.steps(0, 50, 114, 14, 4, 3); K.box(0, 0, 114, 87, 0, 26, st); K.box(0, 0, 116, 89, 26, 1.4, w); for (const s of [-1, 1]) { K.box(s * 49, 42, 22, 10, 3, 26, st); K.box(s * 49, 42, 24, 12, 29, 1.4, w); arches(s * 49, 47.1, 12, 7, 3, 14, 2); }
        K.box(0, 44.5, 42, 3, 3, 23, st); arches(0, 46.1, 28, 4.5, 8, 16, 3); colX(-20, 20, 47.5, 3, 18, 6, .95, w); K.box(0, 46, 44, 6, 21, 2.4, w); K.box(0, 44, 38, 4, 23.4, 5, w); grid(0, 43.6, 90, 8, 13, 22, 2); K.box(0, 0, 80, 60, 27.4, 2.6, c('lead'));
        for (const s of [-1, 1]) { K.box(s * 12, 58, 4, 2.4, 3, 1.6, c('granite')); K.box(s * 12, 58, 3.4, 1.8, 4.6, 1.8, c('lime')); K.sphere(s * 12, 56.8, 6.6, 1, .8, 1, c('lime')); } for (let j = -3; j <= 3; j++) K.tree(j * 15, -62, 5); return done(-60.8);
      }
      case 'ny_gct': {   // 大中央总站：四十二街立面三扇巨大拱窗、成对柱子，顶上钟与群雕，铜绿屋顶
        const st = c('lime'), w = K.white, cu = c('copper'); K.box(0, 0, 121, 103, 0, 26, st); K.box(0, 0, 123, 105, 26, 1.2, w); K.taper(0, 0, 118, 100, 86, 70, 27.2, 7, cu); K.box(0, 0, 54, 96, 30, 8, st); gable(0, 0, 54, 96, 38, 6, cu);
        arches(0, 51.7, 74, 2, 19, 27, 3, 0, K.glass); for (const x of [-49, -24.6, 24.6, 49]) for (const q of [-1.8, 1.8]) colX(x + q, x + q, 52.6, 2, 24, 1, .85, w);
        K.box(0, 51, 92, 4, 26, 3, w); K.box(0, 51, 30, 4, 29, 6.5, st); clock(K, 0, 53.2, 32, 2.4); K.sphere(0, 51, 36.5, 2, 2.2, 1.4, cu); for (const s of [-1, 1]) K.rod([s * 2.5, 35, 51], [s * 7, 33, 51], 1.1, cu); return done(29.1);
      }
      case 'ny_msg': {   // 麦迪逊广场花园：圆形混凝土鼓形外墙，密排竖肋，顶上是悬索屋面的压力环
        const g = c('granite'); K.cyl(0, 0, 66, 0, 5, K.glass, 66, 48); K.cyl(0, 0, 65, 5, 38, K.concrete, 65, 48); for (let j = 0; j < 72; j++) { const a = j / 72 * TAU; K.box(cos(a) * 65.5, sin(a) * 65.5, 2, 1, 5, 38, g); }
        K.cyl(0, 0, 66.5, 43, 2, K.white, 66.5, 48); B.loft(K.ring(0, 0, 66, 66, 45, 48), K.ring(0, 0, 14, 14, 42.5, 48), c('lead'), false); K.cyl(0, 0, 14, 42.5, 3.5, K.white, 14, 24); return done(MH);
      }
      case 'ny_patrick': {   // 圣帕特里克大教堂：白色大理石，第五大道一侧的双尖塔，拉丁十字平面与飞扶壁
        const w = c('pale'), L = c('lead'); K.box(5, 0, 90, 30, 0, 24, w); gable(5, 0, 26, 90, 24, 10, L, PI / 2); K.box(10, 0, 22, 52, 0, 24, w); gable(10, 0, 22, 52, 24, 10, L);
        for (let j = -3; j <= 3; j++) for (const s of [-1, 1]) { const x = 5 + j * 12.5; if (Math.abs(x - 10) < 12) continue; K.box(x, s * 21, 3, 3, 0, 18, w); spire(x, s * 21, 3, 18, 7, w); K.rod([x, 24, s * 13], [x, 16, s * 21], .5, w); }
        for (const s of [-1, 1]) { K.box(-36, s * 12, 13, 13, 0, 62, w); K.cyl(-36, s * 12, 7.2, 62, 38, w, 7.2, 8, .3); for (const q of [-1, 1]) for (const r of [-1, 1]) spire(-36 + q * 6, s * 12 + r * 6, 2, 60, 9, w); win(-42.6, s * 12, 32, 5, 16, -PI / 2); }
        K.box(-37, 0, 12, 13, 0, 40, w); gable(-37, 0, 12, 13, 40, 7, w, PI / 2); const rose = new T.CircleGeometry(4.6, 24); B.add(rose, N ? K.lamp : K.dark, -43.2, 30, 0, 1, 1, 1, 0, -PI / 2); rose.dispose(); win(-43.2, 0, 3, 7, 14, -PI / 2); return done(MH);
      }
      case 'ny_un': {   // 联合国总部：秘书处玻璃板楼（宽面朝东西，窄端大理石实墙），北侧是凹曲屋面和浅穹顶的大会堂
        const g = glass(154, 0x9fc6c2), w = c('pale'); K.box(0, 0, 88, 22, 0, 150, g); for (const s of [-1, 1]) K.box(s * 44.5, 0, 1.4, 23, 0, 154, w); for (let y = 42; y < 150; y += 54) K.box(0, 0, 88, 22.6, y, 3, c('steel')); K.box(0, 0, 90, 23, 150, 4, w);
        const ga = 158, n = 16, prof = u => 22 - 8 * (1 - u * u); for (let j = 0; j < n; j++) { const a = -1 + j / n * 2, b = -1 + (j + 1) / n * 2; for (const s of [-1, 1]) { B.quad([ga + a * 58, 0, s * 38], [ga + b * 58, 0, s * 38], [ga + b * 58, prof(b), s * 32], [ga + a * 58, prof(a), s * 32], w); } B.quad([ga + a * 58, prof(a), -32], [ga + b * 58, prof(b), -32], [ga + b * 58, prof(b), 32], [ga + a * 58, prof(a), 32], c('lead')); } K.dome(ga, 0, 15, 15, 17, 6, c('copper')); for (const s of [-1, 1]) B.quad([ga + s * 58, 0, -38], [ga + s * 58, 0, 38], [ga + s * 58, 22, 32], [ga + s * 58, 22, -32], w);
        K.box(70, 18, 96, 4, 0, 3, K.paving); return done(-61);
      }
      case 'ny_cptower': {   // 中央公园大厦：玻璃与不锈钢竖鳍的超高层，东侧挑出，塔顶逐级收分
        const g = glass(472, 0xb7c9d6), s = c('silver'); K.box(0, 0, 60, 60, 0, 90, g); ribs(60, 60, 0, 90, 14, s, 0, 0, .5);
        for (const [lo, hi, w, d, x] of [[90, 288, 46, 38, 4], [288, 420, 40, 34, 2], [420, 456, 30, 30, 0], [456, 472, 22, 22, 0]]) { K.box(x, 0, w, d, lo, hi - lo, g); ribs(w, d, lo, hi, 11, s, x, 0, .55); K.box(x, 0, w + 1, d + 1, hi - 1, 1, s); } return done(MH);
      }
      case 'ny_vanderbilt': {   // 范德比尔特一号：四片互相咬合、向上收分的斜玻璃面，底部陶板，顶上斜切的尖塔
        const g = glass(427, 0xb9cbd4), cr = c('cream'); const lv = [[0, 60, 64], [96, 56, 60], [246, 46, 48], [345, 38, 40], [397, 28, 28]];
        for (let i = 0; i + 1 < lv.length; i++) { const a = lv[i], b = lv[i + 1]; loft(chamfer(a[1], a[2], 6), a[0], chamfer(b[1], b[2], 6), b[0], g, false); for (const s of [-1, 1]) { K.rod([s * a[1] / 2, a[0], 0], [s * b[1] / 2, b[0], 0], .7, cr); K.rod([0, a[0], s * a[2] / 2], [0, b[0], s * b[2] / 2], .7, cr); } }
        K.box(0, 0, 61, 65, 0, 18, cr); for (let y = 24; y < 96; y += 12) K.box(0, 0, 60.5 - y * .04, 64.5 - y * .04, y, .7, cr); B.loft(K.rect(0, 0, 28, 28, 397), K.rect(5, 5, .5, .5, 427), g); return done(MH);
      }
      case 'ny_vessel': {   // “容器”：铜色蜂窝状阶梯，底窄上宽的碗形
        const cu = c('rust'), rows = 8, n = 16, Y = .62, r = k => 8 + 15 * Math.pow(k / rows, .9), y = k => k * 46 * Y / rows, p = (k, j) => { const a = (j + (k % 2) * .5) / n * TAU; return [cos(a) * r(k), y(k) + 1, sin(a) * r(k)]; };
        K.box(0, 0, 47, 46, 0, .4, K.paving);
        for (let k = 0; k < rows; k++) for (let j = 0; j < n; j++) { const a = p(k, j), b = p(k + 1, j), q = p(k + 1, j + (k % 2 ? 1 : -1)); K.rod(a, b, .55, cu); K.rod(a, q, .55, cu); K.B.box(a[0], a[1] - .15, a[2], 3, .3, 3, cu, -(j + (k % 2) * .5) / n * TAU); }
        for (let j = 0; j < n; j++) { const a = p(rows, j), b = p(rows, j + 1); K.rod(a, b, .45, cu); } return done(MH);
      }
      case 'ny_met': {   // 大都会艺术博物馆：第五大道布杂式主立面（成对科林斯柱、三个巨拱），大台阶，身后是长长的展厅与玻璃翼
        const st = c('lime'), w = c('pale'), f = 112; K.box(0, 0, 280, 210, 0, 18, c('granite')); K.box(0, 40, 280, 130, 0, 22, st); K.box(0, 100, 280, 12, 0, 24, w);
        K.steps(0, 116, 78, 16, 8, 4); K.box(0, f - 4, 64, 22, 0, 30, w); K.box(0, f - 4, 66, 24, 30, 2, st); arches(0, f + 7.2, 42, 4, 13, 20, 3); for (const x of [-30, -11, 11, 30]) for (const q of [-1.6, 1.6]) { K.cyl(x + q, f + 8.5, .9, 2, 26, st, .9, 10); K.box(x + q, f + 8.5, 1.8, 1.8, 28, 3, st); }
        for (const s of [-1, 1]) { K.box(s * 110, 96, 60, 10, 0, 24, st); arches(s * 110, 101.2, 44, 4, 6, 15, 5); } K.box(120, -40, 70, 90, 0, 24, K.glass); B.quad([85, 24, -85], [155, 24, -85], [155, 34, 5], [85, 34, 5], K.glass); B.loft(K.rect(-40, -120, 90, 50, 18), K.rect(-40, -120, 1, 1, 34), K.glass); return done(-61);
      }
      case 'ny_amnh': {   // 美国自然历史博物馆：中央公园西的罗斯福纪念堂巨拱与四柱，南侧罗马复兴式红褐石塔楼，北侧玻璃方盒里的白色球体
        const st = c('lime'), p = c('pink'); K.box(0, 0, 230, 160, 0, 22, c('granite')); K.box(0, 60, 230, 40, 0, 26, st); K.steps(0, 92, 54, 14, 7, 4); K.box(0, 84, 46, 14, 0, 34, st); K.box(0, 84, 48, 16, 34, 2, K.white); win(0, 91.2, 3, 14, 26); colX(-15, 15, 92.5, 2, 28, 4, 1.2, st); for (const s of [-1, 1]) K.box(s * 15, 92.5, 2.2, 2.2, 30, 3.4, K.white);
        K.box(-112, -10, 28, 170, 0, 28, p); for (const q of [-90, -30, 30, 70]) { K.cyl(-127, q, 6, 0, 36, p, 6, 8); K.taper(-127, q, 11, 11, .5, .5, 36, 6, c('lead')); } K.box(118, -6, 56, 62, 0, 34, K.glass); for (let j = 0; j <= 6; j++) { K.box(118, -37 + j * 10.3, 57, .4, 34, .5, c('steel')); K.box(90 + j * 9.3, -6, .4, 62, 34, .5, c('steel')); } K.sphere(118, -6, 17, 23, 11.5, 23, K.white); return done(-61);
      }
      case 'ny_gugg': {   // 古根海姆博物馆：白色螺旋坡道，上大下小的圆形带，旁边小圆楼与方形附楼
        const w = K.white, ry = .57; for (let k = 0; k < 6; k++) { const r0 = 15 + k * 1.75, y0 = (2 + k * 4.4) * ry; K.cyl(-8, 8, r0, y0, 2.9 * ry, w, r0, 40, r0 + 1.6); K.cyl(-8, 8, r0 + 1.2, y0 + 2.9 * ry, 1.5 * ry, N ? K.lamp : K.dark, r0 + 1.2, 40); } K.dome(-8, 8, 18, 18, 28 * ry, 2, K.glass); K.cyl(18, -2, 10, 0, 10, w, 10, 24); K.box(16, -18, 40, 16, 0, 42, c('pale')); grid(16, -9.8, 36, 4, 36, 12, 8); return done(-61);
      }
      case 'ny_lincoln': {   // 林肯中心：白色石灰华的三座剧院围着喷泉广场，正面是大都会歌剧院的五个高拱
        const w = c('pale'); K.box(0, 0, 300, 300, 0, .3, K.paving); K.cyl(0, 20, 13, .3, 1, K.white, 13, 32); K.cyl(0, 20, 12, 1.3, .1, c('water'), 12, 32);
        K.box(-98, 20, 104, 92, 0, 28, w); for (const x of [-46, -47]) K.box(x, 20, 1, 80, 2, 26, K.glass); B.loft(K.rect(-98, 20, 104, 92, 28), K.rect(-98, 20, 90, 80, 32), w); arches(-46.2, 20, 62, 4, 10, 24, 5, PI / 2, c('yellow')); colZ(-44, -22, 62, 0, 30, 6, .9, w); K.box(-44, 20, 3, 92, 30, 2, w);
        for (const s of [-1, 1]) { K.box(10, s * 92, 112, 62, 0, 26, w); K.box(10, s * 92, 114, 64, 26, 1.5, K.white); colX(-40, 58, s * 92 - s * 32, 0, 24, 12, .75, w); K.box(10, s * 92 - s * 31.6, 100, .3, 2, 22, K.glass); } for (let j = -1; j <= 1; j++) K.tree(90, j * 34, 5); K.box(84, 0, 50, 30, 0, .4, c('water')); return done(MH);
      }
      case 'ny_carnegie': {   // 卡内基音乐厅：黄褐砖的意大利文艺复兴式，底层拱廊、上层大拱窗，屋顶的方形阁楼
        const t = c('tan'), s = c('lime'); K.box(0, 0, 61, 46, 0, 32, t); K.box(0, 0, 62.4, 47.4, 32, 1.4, s); K.box(0, 0, 62, 47, 7.5, .9, s); K.box(0, 0, 62, 47, 20, .7, s); arches(0, 23.2, 52, 1, 5, 6, 8); arches(0, 23.2, 52, 10, 4.2, 9.4, 8); grid(0, 23.2, 54, 22, 9, 16, 2); K.box(4, -4, 36, 28, 33.4, 8, t); K.box(4, -4, 37, 29, 41.4, .9, s); grid(4, 10.2, 32, 34.4, 6, 10, 1); return done(119);
      }
      case 'ny_apollo': {   // 阿波罗剧院：125 街窄长的砖立面，竖向红色招牌和雨棚
        const b = c('brick'), r = c('red'); K.box(0, 0, 19, 58, 0, 14, b); K.box(0, 24, 20, 12, 0, 22, c('tan')); grid(0, 30.2, 17, 11, 9, 5, 2); K.box(0, 31.8, 20, 4, 6, 1.8, N ? K.lamp : r); K.box(0, 31.5, 3.2, 1.6, 9, 12, r); for (let j = 0; j < 6; j++) K.box(0, 32.5, 1.4, .3, 10 + j * 1.8, 1.1, N ? K.lamp : c('pale')); K.box(0, 31, 14, .2, 1, 4.4, K.glass); return done(MH);
      }
      case 'ny_divine': {   // 圣约翰神明座堂：灰色花岗岩的巨型哥特教堂，西立面两座未完工的方塔与玫瑰窗，十字交叉处的瓜斯塔维诺瓦穹顶
        const g = c('granite'), L = c('lead'); K.box(10, 0, 160, 44, 0, 38, g); gable(10, 0, 40, 160, 38, 13, L, PI / 2); for (let j = -6; j <= 6; j++) if (Math.abs(j) > 1) for (const s of [-1, 1]) { const x = 10 + j * 12; K.box(x, s * 25, 3, 5, 0, 26, g); spire(x, s * 25, 3, 26, 5, g); K.rod([x, 36, s * 21], [x, 22, s * 26], .6, g); } K.box(40, 0, 30, 78, 0, 36, g); K.dome(40, 0, 25, 25, 50, 12, c('tan')); K.cyl(40, 0, 25, 36, 14, g, 25, 16);
        for (const s of [-1, 1]) { K.box(-72, s * 20, 22, 22, 0, 62, g); for (const q of [-1, 1]) for (const r of [-1, 1]) { K.box(-72 + q * 10, s * 20 + r * 10, 3, 3, 0, 66, g); } } K.box(-72, 0, 20, 19, 0, 46, g); gable(-72, 0, 20, 18, 46, 9, g, PI / 2); const rose = new T.CircleGeometry(7, 24); B.add(rose, N ? K.lamp : K.dark, -82.2, 34, 0, 1, 1, 1, 0, -PI / 2); rose.dispose(); arches(-82.2, 0, 13, 2, 3.6, 11, 3, -PI / 2); return done(MH);
      }
      case 'ny_bkmuseum': {   // 布鲁克林博物馆：布杂式主立面（八根爱奥尼柱与山花），门前弧形玻璃入口亭，两翼对称
        const s = c('lime'), w = K.white; K.box(0, -8, 150, 60, 0, 28, s); K.box(0, -8, 152, 62, 28, 1.5, w); K.taper(0, -8, 148, 58, 136, 46, 29.5, 3.5, c('lead')); K.box(0, 24, 58, 10, 3, 26, s); colX(-24, 24, 30, 3, 22, 8, 1.05, w); gable(0, 27, 58, 12, 26, 7.5, w); K.windows(0, -8, 148, 60, 4, 20, 26, 2);
        const n = 14; for (let j = 0; j < n; j++) { const a = PI * j / n, b = PI * (j + 1) / n, P = (t, y) => [cos(t) * 24, y, 36 + sin(t) * 16]; B.quad(P(a, 0), P(b, 0), P(b, 9), P(a, 9), K.glass); } B.loft(K.ring(0, 36, 24, 16, 9, 24), K.ring(0, 36, 25, 17, 9.8, 24), c('steel')); return done(167);
      }
      case 'ny_bank': {   // 威廉斯堡储蓄银行大楼：褐色砖石塔楼，四面大钟，顶部逐级收分的金色穹顶
        const g = glass(156, 0xc5b49a), s = c('lime'); K.box(0, 0, 60, 29, 0, 24, s); K.box(-6, 0, 30, 29, 24, 86, g); ribs(30, 29, 24, 110, 6, s, -6, 0, .55); K.box(-6, 0, 26, 25, 110, 14, g); K.box(-6, 0, 27, 26, 124, .8, s); K.box(-6, 0, 18, 18, 124.8, 14, s); clock(K, -6, 9.15, 132, 6); { const d = new T.CircleGeometry(6, 24); B.add(d, K.white, -6, 132, -9.15, 1, 1, 1, 0, PI); B.add(d, K.white, 3.15, 132, 0, 1, 1, 1, 0, PI / 2); B.add(d, K.white, -15.15, 132, 0, 1, 1, 1, 0, -PI / 2); d.dispose(); } K.cyl(-6, 0, 9, 138.8, 5, c('gold'), 9, 16, 7); K.dome(-6, 0, 7, 7, 143.8, 7, c('gold')); K.cyl(-6, 0, .9, 150, 6, c('gold'), .9, 8, .15); return done(-6);
      }
      case 'ny_barclays': {   // 巴克莱中心：锈蚀钢板的格构外壳包住椭圆看台，绿色屋面，北侧广场上方的椭圆天窗雨棚
        const ru = c('rust'), rx = 92, rz = 82, n = 48; K.cyl(0, 0, rx - 5, 0, 38, K.glass, rz - 5, 48); for (let lev = 0; lev < 3; lev++) { const y0 = 4 + lev * 11; for (let j = 0; j < n; j++) { const a = j / n * TAU, b = (j + 1.5) / n * TAU, P = (t, y) => [cos(t) * (rx + 2 * sin(y / 12 + t * 3)), y, sin(t) * (rz + 2 * sin(y / 12 + t * 3))]; K.rod(P(a, y0), P(b, y0 + 11), .9, ru); K.rod(P(b, y0), P(a, y0 + 11), .9, ru); if (j % 2 === 0) K.rod(P(a, y0), P(a + 2 / n * TAU, y0), 1.1, ru); } } K.cyl(0, 0, rx - 3, 38, .8, ru, rz - 3, 48); K.cyl(0, 0, rx - 6, 38.8, 1.2, c('lawn'), rz - 6, 48);
        const out = K.ring(-44, -112, 42, 22, 13, 36), inn = K.ring(-44, -112, 20, 9, 13, 36); for (let j = 0; j < 36; j++) B.quad(out[j], out[(j + 1) % 36], inn[(j + 1) % 36], inn[j], ru); for (const a of [0, 1.6, 3.2, 4.8]) K.rod([-44 + cos(a) * 34, 0, -112 + sin(a) * 17], [-44 + cos(a) * 34, 13, -112 + sin(a) * 17], .8, ru); return done(0);
      }
      case 'ny_wheel': {   // 神奇摩天轮：偏心式白色钢轮，彩色吊厢
        const col = [c('red'), c('blue'), c('yellow'), c('green')], s = K.white, Rr = 21, cy = 12, n = 24, P = wheel(Rr, cy, n, .32, .14, 0, null, s, 2.6); for (let j = 0; j < n; j++) { const a = j / n * TAU, q = P(a, j % 3 === 0 ? Rr + 1 : Rr - 6 * (j % 3 === 1 ? .6 : 0) + 1, 0); K.box(q[0], 0, 2.2, 2.4, q[1] - 1, 1.7, col[j % 4]); } for (const s1 of [-1, 1]) for (const q of [-1, 1]) K.rod([q * 13, 0, s1 * 5], [0, cy, s1 * 1.3], .6, s); K.box(0, 0, 34, 14, 0, .6, K.concrete); return done(6);
      }
      case 'ny_unisphere': {   // 大地球仪：不锈钢经纬网的巨型地球，三条轨道环，三脚基座，周围一圈喷水池
        const s = c('silver'), R0 = 19, cy = 11, tilt = .41, P = (lat, lon, r = R0) => { const x = cos(lat) * cos(lon) * r, yy = sin(lat) * r, z = cos(lat) * sin(lon) * r, X = x * cos(tilt) - yy * sin(tilt), Y = x * sin(tilt) + yy * cos(tilt); return [X, cy + Y * .5, z]; };
        K.cyl(0, 0, 34, 0, .5, K.paving, 34, 40); K.cyl(0, 0, 31, .5, .1, c('water'), 31, 40); for (let j = 0; j < 3; j++) { const a = j / 3 * TAU; K.rod([cos(a) * 9, .5, sin(a) * 9], [0, cy - R0 * .5, 0], 1.1, s); }
        for (let la = -5; la <= 5; la++) for (let j = 0; j < 28; j++) K.rod(P(la * .26, j / 28 * TAU), P(la * .26, (j + 1) / 28 * TAU), .13, s); for (let lo = 0; lo < 12; lo++) for (let j = 0; j < 16; j++) K.rod(P(-1.45 + j / 16 * 2.9, lo / 12 * TAU), P(-1.45 + (j + 1) / 16 * 2.9, lo / 12 * TAU), .13, s);
        const land = [[.6, -1.7, .55, .7], [-.15, -1, .35, .55], [.75, .3, .25, .9], [.15, .35, .45, .4], [.75, 1.6, .25, 1], [-.45, 2.3, .2, .25]]; for (const [la, lo, ha, wa] of land) for (let i = 0; i < 6; i++) for (let j = 0; j < 8; j++) { const a = la - ha + i / 6 * ha * 2, b = lo - wa + j / 8 * wa * 2, da = ha / 3, db = wa / 4; if (((a - la) / ha) ** 2 + ((b - lo) / wa) ** 2 > 1) continue; B.quad(P(a, b, R0 + .1), P(a, b + db, R0 + .1), P(a + da, b + db, R0 + .1), P(a + da, b, R0 + .1), s); }
        for (const [r, ax] of [[24, .5], [26, 1.3], [23, 2.2]]) for (let j = 0; j < 30; j++) { const a = j / 30 * TAU, b = (j + 1) / 30 * TAU, O = t => { const x = cos(t) * r, z = sin(t) * r, y = sin(t) * r * sin(ax); return [x, cy + y * .5, z * cos(ax)]; }; K.rod(O(a), O(b), .2, s); } return done(0);
      }
      case 'ny_court': {   // 法院广场一号（花旗大厦）：绿蓝色玻璃的方形塔，四坡收顶
        const g = glass(205, 0x8fb7ad); K.box(0, 0, 57, 52, 0, 8, c('granite')); loft(chamfer(50, 46, 5), 8, chamfer(50, 46, 5), 186, g, false); for (const s of [-1, 1]) { K.rod([s * 25, 8, 0], [s * 25, 186, 0], .55, c('steel')); K.rod([0, 8, s * 23], [0, 186, s * 23], .55, c('steel')); } loft(chamfer(50, 46, 5), 186, chamfer(10, 8, 1), 205, g); return done(14);
      }
      case 'ny_yankee': {   // 洋基体育场：石灰岩外墙和拱窗，看台顶部标志性的白色花边檐饰
        ballpark(125, 128, 34, c('lime'), c('navy')); const ang = [-.15 * PI, 1.15 * PI]; for (let j = 0; j <= 30; j++) { const a = ang[0] + (ang[1] - ang[0]) * j / 30, x = cos(a) * 125.6, z = sin(a) * 128.6; win(x, z, 4, 5.4, 18, Math.atan2(cos(a) * 128, sin(a) * 125)); }
        for (let j = 0; j < 44; j++) { const a = ang[0] + (ang[1] - ang[0]) * j / 44, b = ang[0] + (ang[1] - ang[0]) * (j + 1) / 44, r = .94; K.rod([cos(a) * 125 * r, 42, sin(a) * 128 * r], [cos(b) * 125 * r, 42, sin(b) * 128 * r], .55, K.white); K.rod([cos(a) * 125 * r, 42, sin(a) * 128 * r], [cos(a) * 125 * r, 37.5, sin(a) * 128 * r], .25, K.white); } for (const [x, z] of [[-90, 30], [90, 30], [-60, -80], [60, -80]]) { K.rod([x, 0, z], [x, 58, z], .6, c('steel')); K.box(x, z, 12, 1.2, 58, 5, K.lamp); } return done(45);
      }
      case 'ny_citi': {   // 花旗球场：红砖拱门（仿埃贝茨球场的杰基·罗宾逊圆厅）和深蓝色钢桁架
        const br = c('brick'); ballpark(128, 148, 30, br, c('blue')); K.cyl(0, 150, 26, 0, 26, br, 26, 24); arches(0, 176.2, 34, 3, 7, 16, 5); K.cyl(0, 150, 27, 26, 2, c('lime'), 27, 24); for (let j = 0; j < 24; j++) { const a = -.15 * PI + 1.3 * PI * j / 24; win(cos(a) * 128.6, sin(a) * 148.6, 3, 5, 15, Math.atan2(cos(a) * 148, sin(a) * 128)); } for (let j = 0; j < 12; j++) { const a = j / 12 * PI; K.rod([cos(a) * 112, 30, sin(a) * 130], [cos(a) * 118, 46, sin(a) * 136], .7, c('navy')); } return done(30);
      }
      case 'ny_botanical': {   // 纽约植物园：恩尼德·豪普特温室，白色铁架玻璃的棕榈穹顶，两翼围出水院
        const g = K.cool, w = K.white, Rd = 26, cz = 40, wing = (a0, a1) => { const n = 12; for (let j = 0; j < n; j++) { const a = a0 + (a1 - a0) * j / n, b = a0 + (a1 - a0) * (j + 1) / n, r0 = 74, r1 = 92, P = (t, r, y) => [cos(t) * r, y, cz + sin(t) * r]; B.quad(P(a, r0, 0), P(b, r0, 0), P(b, r0, 6), P(a, r0, 6), g); B.quad(P(a, r1, 0), P(b, r1, 0), P(b, r1, 6), P(a, r1, 6), g); B.quad(P(a, r0, 6), P(b, r0, 6), P(b, 83, 9), P(a, 83, 9), g); B.quad(P(a, r1, 6), P(b, r1, 6), P(b, 83, 9), P(a, 83, 9), g); K.rod(P(a, r0, 6), P(a, 83, 9), .2, w); K.rod(P(a, r1, 6), P(a, 83, 9), .2, w); } };
        wing(-PI * .95, -PI * .55); wing(-PI * .45, -PI * .05); K.cyl(0, cz - 83, Rd, 0, 8, g, Rd, 24); K.dome(0, cz - 83, Rd, Rd, 8, 11, g); for (let j = 0; j < 16; j++) { const a = j / 16 * TAU; K.rod([cos(a) * Rd, 8, cz - 83 + sin(a) * Rd], [cos(a) * Rd * .1, 19, cz - 83 + sin(a) * Rd * .1], .2, w); } K.cyl(0, cz - 83, 4, 19, 2, g, 4, 12); K.cyl(0, cz - 10, 34, .3, .1, c('water'), 22, 32); for (let j = 0; j < 14; j++) { const a = j / 14 * TAU; K.tree(cos(a) * 120, 20 + sin(a) * 105, 6); } return done(0);
      }
    }
    return null;
  });

  // ---------------- 新加坡 ----------------
  cities.sg = city((K, X, id) => {
    const { B, N, c, glass, done, ngon, chamfer, prism, loft, grow, ribs, perim, colX, gable, grid, win, arches, revolve, spire, wheel, extrudeX } = X;
    // 带三角尖刺的椭球壳（滨海艺术中心的铝制遮阳片）
    const durian = (cx, cz, rx, rz, H, m, m2) => {
      const nu = 30, nv = 8, S = (u, v, k = 1) => { const a = u / nu * TAU, t = v / nv * PI / 2; return [cx + cos(a) * cos(t) * rx * k, sin(t) * H * k, cz + sin(a) * cos(t) * rz * k]; };
      for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const p = S(u, v), q = S(u + 1, v), r = S(u + 1, v + 1), s = S(u, v + 1), tip = S(u + .5, v + .5, 1.09); B.tri(p, q, tip, m); B.tri(q, r, tip, (u + v) % 2 ? m : m2); B.tri(r, s, tip, m); B.tri(s, p, tip, m2); }
    };
    switch (id) {
      case 'sg_thk': {   // 天福宫：闽南式三进殿堂，红柱灰瓦，燕尾脊上饰金龙，面朝直落亚逸街
        const r = c('red'), g = c('gold'), hall = (z, w, d, h, rh) => { K.box(0, z, w, d, 0, h, r); K.columns(0, z, w * .95, d + 1, 0, h - .4, 6, r); K.roof(0, z, w + 6, d + 6, h, rh, K.slate, 1.6); for (const s of [-1, 1]) K.rod([s * w * .26, h + rh + .1, z], [s * w * .42, h + rh + 2.8, z], .4, g); K.rod([-w * .26, h + rh + .2, z], [w * .26, h + rh + .2, z], .5, g); K.sphere(0, z, h + rh + 1.2, 1.1, 1, 1.1, g); };
        K.box(0, 0, 66, 44, 0, .4, K.paving); hall(15, 34, 9, 6.5, 5); hall(-1, 38, 13, 8.5, 7); hall(-17, 46, 8, 6.5, 5); for (const s of [-1, 1]) { K.box(s * 20, -1, 5, 34, 0, 5, r); K.roof(s * 20, -1, 8, 36, 5, 3, K.slate, .8); } K.steps(0, 21, 24, 4, 3, 1); return done(-61.4);
      }
      case 'sg_mariamman': {   // 马里安曼兴都庙：街口层层收分、彩塑密布的瞿布罗门塔，后面是白墙殿堂
        const cols = [c('pink'), c('blue'), c('yellow'), c('pale'), c('green')], w = K.white;
        K.box(-4, 0, 42, 20, 0, 6, w); K.box(-8, 0, 24, 13, 6, 3, c('pink')); for (const x of [-16, -4]) for (let j = 0; j < 4; j++) K.box(x, 0, 7 - j * 1.5, 7 - j * 1.5, 9 + j * 2, 2, cols[j]);
        K.box(20, 0, 8, 20, 0, 7, c('pale')); win(24.1, 0, 0, 5, 7, PI / 2);
        for (let k = 0; k < 6; k++) { const dd = 17 - k * 2.1, ww = 8 - k * .85, y = 7 + k * 2.6; K.taper(20, 0, ww, dd, ww - .85, dd - 2.1, y, 2.6, k % 2 ? c('pale') : c('pink')); for (let j = -3; j <= 3; j++) if (Math.abs(j) * 2 < dd / 2 - .4) for (const q of [-1, 1]) K.box(20 + q * (ww / 2 + .15), j * 2, .5, 1.3, y + .4, 1.8, cols[(k + j + 7) % 5]); }
        K.box(20, 0, 2.6, 5, 22.6, 1, c('yellow')); const n = 10; for (let j = 0; j < n; j++) { const a = j / n * PI, b = (j + 1) / n * PI; B.quad([20 + cos(a) * 1.5, 23.6 + sin(a) * 1.5, -3], [20 + cos(b) * 1.5, 23.6 + sin(b) * 1.5, -3], [20 + cos(b) * 1.5, 23.6 + sin(b) * 1.5, 3], [20 + cos(a) * 1.5, 23.6 + sin(a) * 1.5, 3], c('yellow')); } for (let j = -2; j <= 2; j++) K.rod([20, 25, j * 1.2], [20, 27, j * 1.2], .2, c('gold')); return done(7.2);
      }
      case 'sg_standrew': {   // 圣安德烈座堂：白色哥特复兴式，长长的教堂正厅与单座尖塔
        const w = K.white; K.box(6, 0, 52, 20, 0, 13, w); gable(6, 0, 18, 52, 13, 8, c('lead'), PI / 2); K.box(6, 0, 52, 28, 0, 8, w); K.box(6, 0, 52, 28.8, 8, .4, K.stone); for (let j = -3; j <= 3; j++) for (const s of [-1, 1]) { K.box(6 + j * 7.5, s * 14.4, 1.4, 1.8, 0, 11, w); spire(6 + j * 7.5, s * 14.4, 1.4, 11, 3, w); win(6 + (j + .5) * 7.5, s * 14.2, 2.5, 2.2, 5, s > 0 ? 0 : PI); } K.box(-27, 0, 9.5, 9.5, 0, 34, w); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.box(-27 + a * 4.7, q * 4.7, 1.4, 1.4, 0, 36, w); spire(-27 + a * 4.7, q * 4.7, 1.4, 36, 4, w); } K.cyl(-27, 0, 4.7, 34, 28, w, 4.7, 8, .3); win(-31.9, 0, 18, 2.6, 7, -PI / 2); return done(-8);
      }
      case 'sg_raffles': {   // 莱佛士酒店：白色殖民地风格，三层拱廊，中央山花门廊，赤陶屋顶与棕榈树
        const w = K.white, o = c('orange'); K.box(0, 0, 90, 18, 0, 15, w); K.taper(0, 0, 91, 19, 80, 10, 15, 3.6, o); for (let f = 0; f < 3; f++) arches(0, 9.1, 86, 1 + f * 5, 3.2, 4, 18); K.box(0, 11, 22, 8, 0, 18, w); colX(-9, 9, 15.2, 0, 15, 6, .6, w); gable(0, 11, 24, 9, 18, 4, w); for (const s of [-1, 1]) { K.box(s * 50, -22, 16, 62, 0, 13, w); K.taper(s * 50, -22, 17, 63, 8, 56, 13, 3.2, o); arches(s * 42, -22, 56, 1.5, 3, 4, 12, PI / 2); arches(s * 42, -22, 56, 7, 3, 4, 12, PI / 2); } for (let j = -4; j <= 4; j++) if (j) { K.cyl(j * 10, 22, .35, 0, 10, K.wood, .35, 6); for (let q = 0; q < 6; q++) { const a = q / 6 * TAU; K.rod([j * 10, 10, 22], [j * 10 + cos(a) * 4, 8.6, 22 + sin(a) * 4], .25, c('green')); } } return done(-45);
      }
      case 'sg_sultan': {   // 苏丹回教堂：米黄墙与垛口，巨大的金色洋葱顶，穹顶下一圈黑色玻璃瓶带，四角宣礼塔
        const w = c('cream'), g = c('gold'), onion = (x, z, r, y, k = .55) => revolve([[y, r * .82], [y + r * .35 * k, r * 1.08], [y + r * .85 * k, r * .98], [y + r * 1.3 * k, r * .55], [y + r * 1.62 * k, r * .16], [y + r * 2 * k, .08]], g, 20, x, z);
        K.box(0, 0, 54, 44, 0, 12, w); for (let j = -8; j <= 8; j++) for (const s of [-1, 1]) K.box(j * 3.2, s * 22.2, 1.5, .8, 12, 1.5, K.stone); for (let j = -6; j <= 6; j++) for (const s of [-1, 1]) K.box(s * 27.2, j * 3.2, .8, 1.5, 12, 1.5, K.stone); arches(0, 22.2, 46, 2, 4, 8, 7); arches(27.2, 0, 36, 2, 4, 8, 6, PI / 2);
        K.cyl(0, 4, 11, 12, 7, w, 11, 16); K.cyl(0, 4, 11.4, 19, 2.4, K.dark, 11.4, 16); onion(0, 4, 11, 21.4); K.cyl(0, -16, 7, 12, 4, w, 7, 16); K.cyl(0, -16, 7.2, 16, 1.4, K.dark, 7.2, 16); onion(0, -16, 7, 17.4); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.cyl(a * 27, q * 22, 2.2, 0, 22, w, 2.2, 8); K.cyl(a * 27, q * 22, 3, 22, .7, K.stone, 3, 8); onion(a * 27, q * 22, 2.2, 22.7); } return done(23.7);
      }
      case 'sg_ngs': {   // 新加坡国家美术馆：旧市政厅的科林斯柱廊，旧最高法院的绿色穹顶，两楼之间的金属网屋顶
        const w = c('pale'), cu = c('copper'); K.box(26, 0, 100, 46, 0, 24, w); K.box(26, 0, 102, 48, 24, 1.4, K.white); K.steps(26, 27, 60, 8, 5, 2.4); colX(-14, 66, 25, 2.4, 19, 18, .75, K.white); grid(26, 23.2, 92, 5, 16, 22, 2); K.taper(26, 0, 98, 44, 88, 34, 25.4, 3, c('lead'));
        K.box(-58, 0, 44, 46, 0, 24, w); K.box(-58, 0, 46, 48, 24, 1.4, K.white); colX(-74, -42, 25, 2.4, 19, 8, .75, K.white); gable(-58, 23, 40, 8, 25.4, 5, K.white); K.cyl(-58, -3, 11, 25, 7, w, 11, 16); colX(-65, -51, 8.4, 25, 7, 4, .4, K.white); K.dome(-58, -3, 11, 11, 32, 6.5, cu); K.cyl(-58, -3, 1.5, 38.5, 2.5, cu, 1.5, 10); K.box(-22, 0, 34, 40, 30, .6, c('gold')); for (let j = 0; j < 6; j++) K.rod([-38 + j * 6.4, 25, 0], [-38 + j * 6.4, 30, 0], .3, c('gold')); return done(-60.3);
      }
      case 'sg_tprs': {   // 丹戎巴葛火车站：装饰艺术风格的中央大拱顶，四根方柱顶立寓意雕像，两侧矮翼
        const w = c('pale'); for (let j = 0; j < 12; j++) { const a = j / 12 * PI, b = (j + 1) / 12 * PI, P = (t, z) => [cos(t) * 17, 15 + sin(t) * 13, z]; B.quad(P(a, -30), P(b, -30), P(b, 22), P(a, 22), w); } K.box(0, -4, 34, 52, 0, 15, w); K.box(0, 20, 38, 5, 0, 28, w); arches(0, 22.6, 22, 1, 6, 17, 3, 0, K.glass); for (const x of [-15, -5, 5, 15]) { K.box(x, 23, 3.4, 3.4, 0, 31, K.white); K.sphere(x, 23, 33.5, 1.2, 1.6, 1.2, K.white); K.box(x, 23, 2.2, 1.6, 31, 1.4, K.white); } for (const s of [-1, 1]) { K.box(s * 40, 0, 46, 15, 0, 9, w); K.box(s * 40, 0, 47, 16, 9, .8, K.white); arches(s * 40, 7.6, 40, 1, 3, 5.6, 9); } K.box(0, -60, 44, 66, 6, .8, K.concrete); colX(-20, 20, -40, 0, 6, 5, .4, K.concrete); colX(-20, 20, -80, 0, 6, 5, .4, K.concrete); return done(-90);
      }
      case 'sg_merlion': {   // 鱼尾狮：狮头鱼身的白色雕像，朝海湾吐水（尺寸比实物放大，否则在地图上看不见）
        const w = K.white, g = c('granite'); K.box(0, -6, 30, 30, 0, 1, K.paving); K.cyl(0, 0, 8, 1, 2, g, 8, 16); revolve([[3, 7.2], [5, 5.8], [7.5, 4.6], [10, 4.2], [12, 4.8]], w, 18); for (let k = 0; k < 5; k++) K.cyl(0, 0, 7.5 - k * .85, 3.4 + k * 1.7, .5, c('pale'), 7.5 - k * .85, 18); const mane = new T.SphereGeometry(1, 8, 6); K.sphere(0, 0, 14, 6.2, 3.3, 6.2, w); for (let j = 0; j < 9; j++) { const a = PI * .15 - PI * 1.3 * j / 8 - PI / 2 - PI / 2 + PI; B.add(mane, w, sin(a + PI) * 5.6 * 1, 14.6 + (j % 2) * .6, -cos(a) * 5.6 * -1 - 1.4, 2.4, 1.6, 2.4); } mane.dispose(); K.sphere(0, 5.6, 13.2, 3, 1.6, 2.8, w); K.sphere(0, 8, 12.4, 1.5, .8, 1.3, c('pale')); for (const s1 of [-1, 1]) { K.box(s1 * 2.3, 5.4, 1.2, .4, 15, .7, K.dark); K.sphere(s1 * 4.6, .6, 17.2, 1.5, 1, .9, w); } const wa = c('water'), arc = t => [0, 12.2 + t * 3 * (1 - t * 2.4), 9 + t * 34]; for (let j = 0; j < 10; j++) K.rod(arc(j / 10), arc((j + 1) / 10), .7, wa); return done(-90);
      }
      case 'sg_ocbc': {   // 华侨银行中心（“计算器”）：贝聿铭设计的板楼，两端半圆筒，窗格被两道设备层分成三段
        const g = glass(198, 0xc8c2b4), s = K.concrete; K.box(0, 0, 38, 20, 0, 198, g); for (const a of [-1, 1]) K.cyl(a * 19, 0, 10, 0, 198, s, 10, 16); for (const y of [64, 130]) K.box(0, 0, 38.6, 20.6, y, 5, K.dark); K.box(0, 0, 40, 21, 198, 1, s); K.box(0, 0, 76, 40, 0, 10, c('granite')); ribs(38, 20, 10, 198, 12, K.stone, 0, 0, .35); return done(16.8);
      }
      case 'sg_oub': {   // 莱佛士坊一号：丹下健三设计，两个错开的八边形铝板棱柱，一高一低
        const m = glass(280, 0xcfd6dc), s = c('silver'), a = chamfer(44, 44, 12, -9, -6), b = chamfer(32, 36, 9, 18, 14); prism(a, 0, 280, m); prism(b, 0, 240, m); for (let y = 6; y < 280; y += 7) prism(grow(a, 1.012), y, y + .6, s); for (let y = 6; y < 240; y += 7) prism(grow(b, 1.012), y, y + .6, s); prism(grow(a, .9), 280, 282, s); prism(grow(b, .9), 240, 242, s); K.box(0, 0, 90, 66, 0, 6, K.concrete); return done(5);
      }
      case 'sg_raffles_city': {   // 莱佛士城：贝聿铭的圆柱形史丹福酒店，方形办公楼，双板式费尔蒙酒店，白色格构裙楼
        const g = glass(226, 0xbccbd0), s = K.white; K.box(0, 0, 130, 110, 0, 30, s); grid(0, 55.2, 120, 4, 24, 26, 3); grid(65.2, 0, 100, 4, 24, 22, 3, PI / 2); K.cyl(-36, -22, 22, 30, 196, g, 22, 32); perim(ngon(22.3, 24, 0, -36, -22), 30, 226, 100, .4, s); K.cyl(-36, -22, 22.6, 224, 2, s, 22.6, 32); K.box(38, 26, 40, 40, 30, 150, g); ribs(40, 40, 30, 180, 9, s, 38, 26, .5); for (const [x, z] of [[36, -36], [-40, 34]]) { K.box(x, z, 40, 16, 30, 76, g); ribs(40, 16, 30, 106, 9, s, x, z, .4); K.box(x, z, 41, 17, 106, 1, s); } return done(-54.1);
      }
      case 'sg_indoor': {   // 新加坡室内体育馆：丹下健三设计，巨大的金属坡屋面从低檐一路升到屋脊，像一座大屋顶
        const s = c('silver'); prism(chamfer(186, 150, 36), 0, 10, K.glass); loft(chamfer(205, 165, 40), 9, chamfer(120, 80, 22), 26, s); loft(chamfer(120, 80, 22), 26, chamfer(48, 14, 5), 36, s); K.box(0, 0, 44, 8, 36, 1.4, K.white); for (let j = 0; j < 8; j++) { const a = chamfer(205, 165, 40), b = chamfer(120, 80, 22); K.rod([a[j][0], 9.4, a[j][1]], [b[j][0], 26.4, b[j][1]], .6, K.white); } return done(32.3);
      }
      case 'sg_uob': {   // 大华银行大厦：方形塔身分段旋转 45°，形成叠错的八边形轮廓，顶部一圈圆盘，底部架空门厅
        const g = glass(280, 0xbcc7c4), s = K.stone; for (const a of [-1, 1]) for (const q of [-1, 1]) K.box(a * 15, q * 15, 8, 8, 0, 34, s); K.box(0, 0, 16, 16, 0, 34, K.concrete); const sq = (r, rot) => ngon(r, 4, rot); for (const [lo, hi, r, a] of [[34, 122, 32, PI / 4], [122, 200, 28, 0], [200, 262, 26, PI / 4]]) { prism(sq(r, a), lo, hi, g); prism(grow(sq(r, a), 1.03), hi, hi + 2, s); } prism(ngon(25, 8, PI / 8), 262, 272, g); prism(ngon(29, 8, PI / 8), 272, 276, s); prism(ngon(16, 8, PI / 8), 276, 280, g); K.box(50, 8, 34, 40, 0, 162, g); ribs(34, 40, 0, 162, 8, s, 50, 8, .4); return done(4.7);
      }
      case 'sg_ngeeann': {   // 义安城：红褐色抛光花岗岩的宽大裙楼，两座对称塔楼，正中玻璃中庭
        const r = M0(B, N), g = glass(150, 0x8e6b5c); K.box(0, 0, 247, 102, 0, 26, r); K.box(0, 0, 225, 86, 26, 16, r); for (const s of [-1, 1]) { prism(chamfer(62, 58, 12, s * 62, 0), 42, 138, g); ribs(50, 46, 42, 138, 8, r, s * 62, 0, .8); loft(chamfer(62, 58, 12, s * 62, 0), 138, chamfer(34, 28, 6, s * 62, 0), 150, r); } K.box(0, 44, 44, 4, 0, 40, K.glass); K.box(0, 0, 58, 40, 42, 16, K.glass); return done(28.3);
      }
      case 'sg_republic': {   // 共和大厦：丹下健三的八边形棱柱，切角由下往上加大，塔顶斜切
        const g = glass(280, 0x9fb2bd), s = c('granite'); K.box(0, 0, 97, 94, 0, 10, s); const lv = [[10, 58, 58, 10], [165, 56, 56, 16], [230, 50, 50, 20], [262, 38, 38, 15]]; for (let i = 0; i + 1 < lv.length; i++) { const a = lv[i], b = lv[i + 1]; loft(chamfer(a[1], a[2], a[3]), a[0], chamfer(b[1], b[2], b[3]), b[0], g, false); } loft(chamfer(38, 38, 15), 262, chamfer(16, 16, 6), 280, s); const o = chamfer(58, 58, 10); for (const p of o) K.rod([p[0], 10, p[1]], [p[0] * .66, 262, p[1] * .66], .7, s); return done(4);
      }
      case 'sg_suntec': {   // 新达城：五座塔楼排成手掌形（四座 45 层、一座 18 层），掌心是青铜环的财富之泉，旁边大块会展中心
        const g = glass(190, 0xb6c9c4), s = K.concrete, cx = 14, cz = 24, ang = [-2.2, -1.75, -1.3, -.85]; const tw = (x, z, h) => { prism(chamfer(38, 38, 9, x, z), 0, h - 10, g); loft(chamfer(38, 38, 9, x, z), h - 10, chamfer(20, 20, 5, x, z), h, s); for (const y of [40, 80, 120]) if (y < h - 12) prism(grow(chamfer(38, 38, 9, x, z), 1.02), y, y + 1, s); }; for (const a of ang) tw(cx + cos(a) * 92, cz + sin(a) * 92, 190); tw(cx + 78, cz + 34, 90); K.box(cx, cz, 180, 180, 0, 9, K.white); K.cyl(cx, cz, 42, 9, .3, c('water'), 42, 32); const ring = new T.TorusGeometry(22, 1.8, 6, 36); B.add(ring, c('rust'), cx, 18, cz, 1, 1, 1, PI / 2); ring.dispose(); for (let j = 0; j < 4; j++) { const a = j / 4 * TAU + .5; K.rod([cx + cos(a) * 26, 9, cz + sin(a) * 26], [cx + cos(a) * 22, 18, cz + sin(a) * 22], 1.2, c('rust')); } K.box(-110, 60, 92, 120, 0, 34, K.glass); K.box(-110, 60, 96, 124, 34, 2, K.white); return done(-59.6);
      }
      case 'sg_expo': {   // 新加坡博览中心：两排大厅，折板式银色屋面
        const s = c('silver'); for (const r of [-1, 1]) for (let j = -2; j <= 2; j++) { const x = j * 106, z = r * 72; K.plot(x, z, 100, 112, () => { K.box(x, z, 96, 104, 0, 15, K.glass); for (let q = 0; q < 5; q++) gable(x - 38.4 + q * 19.2, z, 19.2, 106, 15, 5.5, s); }); } K.plot(0, 0, 540, 26, () => { K.box(0, 0, 530, 18, 0, 10, K.glass); K.box(0, 0, 536, 22, 10, 1, K.white); }); return done(null);
      }
      case 'sg_esplanade': {   // 滨海艺术中心（“榴莲”）：两个椭球玻璃壳，外覆三角形铝遮阳片
        const s = c('silver'), s2 = c('steel'); K.box(0, 0, 234, 136, 0, 5, K.stone); for (let j = 0; j < 5; j++) K.box(0, 68 + j * 3, 234, 3, 4.4 - j * .9, .9, K.stone); durian(-58, -4, 56, 42, 22, s, s2); durian(56, -2, 46, 40, 19, s, s2); K.box(0, -2, 18, 60, 5, 7, K.glass); return done(-8.1);
      }
      case 'sg_flyer': {   // 新加坡摩天观景轮：白色钢轮，28 个透明吊舱，下方三层航站楼
        const s = K.white, Rr = 88, cy = 58; wheel(Rr, cy, 28, .9, .16, 3.6, K.cool, s, 7); for (const q of [-1, 1]) { K.rod([-44, 0, q * 28], [0, cy, q * 3.6], 2.2, s); K.rod([44, 0, q * 28], [0, cy, q * 3.6], 2.2, s); } K.cyl(0, 0, 3.4, cy, 1, s, 3.4, 16); prism(ngon(62, 24, 0, 0, 0, 42), 0, 14, K.glass); prism(ngon(64, 24, 0, 0, 0, 44), 14, 15.4, s); return done(-57.2);
      }
      case 'sg_barrage': {   // 滨海堤坝：横跨海峡的九孔坝，钢闸门，一端是草坡盘旋而上的绿色屋顶
        const s = c('steel'), w = K.concrete, L = c('lawn'); K.box(0, 0, 350, 14, 0, 9, w); for (let j = -4; j <= 4; j++) { K.box(j * 30, 0, 26, 6, 1, 7, c('blue')); K.box((j + .5) * 30, 0, 4, 18, 0, 13, w); } K.box(0, 0, 350, 5, 13, 1, s); const n = 3; for (let k = 0; k < n; k++) { const r = 56 - k * 16, y = 2 + k * 6; K.cyl(-140, -14, r, 0, y + 6, K.glass, r * .8, 32, r); K.cyl(-140, -14, r, y + 6, .8, L, r * .8, 32, r - 4); } return done(48.8);
      }
      case 'sg_ion': {   // 爱雍·乌节：曲面玻璃的流线裙楼与金属穿孔表皮，后方细长的住宅塔楼
        const g = glass(218, 0x9fb6c4), m = c('steel'), leaf = Array.from({ length: 32 }, (_, j) => { const a = j / 32 * TAU, r = 1 + .08 * cos(a * 3 + 1); return [cos(a) * 88 * r, sin(a) * 52 * r + cos(a) * 12]; }); prism(leaf, 0, 14, K.glass); for (let k = 0; k < 7; k++) { const u = 1 - k * .022; prism(grow(leaf, u), 14 + k * 4.2, 18.2 + k * 4.2, k % 2 ? K.glass : m); } prism(grow(leaf, .84), 43, 44.5, K.white); const out = Array.from({ length: 24 }, (_, j) => { const a = j / 24 * TAU; return [10 + Math.sign(cos(a)) * Math.pow(Math.abs(cos(a)), .6) * 30, -22 + Math.sign(sin(a)) * Math.pow(Math.abs(sin(a)), .6) * 20]; }); prism(out, 44, 218, g); perim(out, 44, 218, 14, .3, K.white); prism(grow(out, 1.02), 216, 218, K.white); return done(34.8);
      }
      case 'sg_mbfc': {   // 滨海湾金融中心：三座写字楼加两座住宅塔，棱角分明的玻璃塔身和斜切的塔顶，裙楼连成一片
        const g = glass(245, 0xa6c5d2), s = K.white, tw = (x, z, w, d, h) => { K.box(x, z, w, d, 0, h - 16, g); B.loft(K.rect(x, z, w, d, h - 16), [[x - w / 2, h - 16, z - d / 2], [x + w / 2 * .4, h, z - d / 2], [x + w / 2 * .4, h, z + d / 2], [x - w / 2, h - 16, z + d / 2]], g); ribs(w, d, 0, h - 16, Math.round(w / 6), s, x, z, .35); }; K.box(0, 0, 220, 160, 0, 16, K.glass); K.box(0, 0, 224, 164, 16, 1, s); tw(-62, 44, 58, 42, 182); tw(4, -10, 62, 46, 245); tw(72, -56, 58, 44, 233); tw(-66, -58, 30, 34, 215); tw(60, 54, 30, 34, 221); return done(30.8);
      }
      case 'sg_mbs': {   // 滨海湾金沙：三座 55 层塔楼，每座两片斜靠的板楼下分上合，顶上一条船形空中花园，北端悬挑 67 米
        const g = glass(200, 0xbfd2d8), w = K.white, H = 192, nx = [-108, 0, 108]; for (const x of nx) { const leg = (s) => [[s * 38, 0], [s * 15, 0], [s * 3, 70], [s * 3, H], [s * 19, H], [s * 20, 120]]; extrudeX(leg(1), x - 19, x + 19, g); extrudeX(leg(-1), x - 19, x + 19, g); K.box(x, 0, 38.6, 6, 70, 122, K.white); } K.box(0, 0, 268, 60, 0, 10, K.glass);
        const hull = []; for (let j = 0; j <= 20; j++) { const t = j / 20, x = -144 + t * 330, w0 = 20 * Math.pow(sin(PI * Math.min(1, (t * 1.08))), .45) + 2; hull.push([x, -w0]); } for (let j = 20; j >= 0; j--) { const t = j / 20, x = -144 + t * 330, w0 = 20 * Math.pow(sin(PI * Math.min(1, (t * 1.08))), .45) + 2; hull.push([x, w0]); } prism(hull, H, H + 8, w); prism(grow(hull, .9), H + 8, H + 8.5, c('lawn')); K.box(70, 0, 110, 10, H + 8.5, .2, c('water')); for (let j = -5; j <= 5; j++) K.sphere(j * 20 - 30, 13, H + 11, 3, 2, 3, c('green')); return done(-63.9);
      }
      case 'sg_rws': {   // 圣淘沙名胜世界：环球影城旋转地球仪、过山车与鲜红的鹤舞，半圆形酒店
        const g = glass(60, 0xb8ccd0); K.cyl(-80, 40, 12, 0, 5, c('steel'), 12, 16); K.sphere(-80, 40, 13, 10, 7.5, 10, c('blue')); const ring = new T.TorusGeometry(15, .5, 4, 30); B.add(ring, c('silver'), -80, 13, 40, 1, .5, 1, PI / 2.4); ring.dispose(); K.box(-20, -30, 110, 70, 0, 18, c('pale')); for (let j = 0; j < 22; j++) { const a = j / 22 * TAU, b = (j + 1) / 22 * TAU, P = t => [-90 + cos(t) * 50 * (1 + .3 * sin(t * 2)), 10 + 8 * (1 + sin(t * 3)), -40 + sin(t) * 40]; K.rod(P(a), P(b), .9, c('red')); if (j % 2 === 0) K.rod(P(a), [P(a)[0], 0, P(a)[2]], .5, c('steel')); } const n = 12; for (let j = 0; j < n; j++) { const a = PI * .15 + j / n * PI * .7, x = 70 + cos(a) * 80, z = 60 - sin(a) * 90; K.B.box(x, 0, z, 24, 44, 14, g, -a + PI / 2); } K.box(70, 40, 60, 40, 0, 12, K.glass); K.box(10, 76, 20, 8, 0, 18, c('red')); return done(-79.1);
      }
      case 'sg_gardens': {   // 滨海湾花园：花穹与云雾林两座贝壳形玻璃温室，紫色钢架的超级树丛
        const g = K.cool, w = K.white, shell = (cx, cz, rx, rz, H) => { const nu = 32, nv = 8, S = (u, v) => { const a = u / nu * TAU, t = v / nv * PI / 2; return [cx + cos(a) * rx * cos(t), sin(t) * H, cz + sin(a) * rz * cos(t)]; }; for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { B.quad(S(u, v), S(u + 1, v), S(u + 1, v + 1), S(u, v + 1), g); if (u % 2 === 0) K.rod(S(u, v), S(u, v + 1), .35, w); if (v % 2 === 0) K.rod(S(u, v), S(u + 1, v), .25, w); } };
        shell(120, 70, 92, 60, 19); shell(150, -80, 70, 54, 28); const tree = (x, z, h) => { const p = c('purple'), r = h * .32; K.cyl(x, z, 2.4, 0, h * .55, p, 2.4, 10, 1.5); for (let j = 0; j < 14; j++) { const a = j / 14 * TAU; K.rod([x + cos(a) * 1.6, h * .55, z + sin(a) * 1.6], [x + cos(a + .35) * r, h, z + sin(a + .35) * r], .28, p); } const ring = new T.TorusGeometry(r, .5, 4, 20); B.add(ring, p, x, h, z, 1, 1, 1, PI / 2); ring.dispose(); K.cyl(x, z, r * .9, h, .4, c('green'), r * .9, 14); }; for (const [x, z, h] of [[-120, 0, 50], [-90, -50, 46], [-90, 50, 42], [-150, -42, 36], [-150, 44, 34], [-180, 0, 30], [-60, 0, 32], [-120, -80, 30], [-120, 82, 28]]) tree(x, z, h); K.rod([-120, 22, 0], [-90, 22, -50], .4, K.white); return done(0);
      }
      case 'sg_sportshub': {   // 新加坡体育城：国家体育场，312 米跨度的银色穹顶，中间一条可开合屋面
        const s = c('silver'), rx = 148, rz = 128; K.cyl(0, 0, rx - 3, 0, 14, K.glass, rz - 3, 48); K.cyl(0, 0, rx, 13.5, 1.4, K.white, rz, 48); K.dome(0, 0, rx, rz, 15, 36, s); for (let j = 0; j < 24; j++) { const a = j / 24 * TAU, P = t => [cos(a) * cos(t) * rx * 1.002, 15 + sin(t) * 36.1, sin(a) * cos(t) * rz * 1.002]; for (let k = 0; k < 8; k++) K.rod(P(k / 8 * PI / 2), P((k + 1) / 8 * PI / 2), .4, K.white); } const H = (x, z) => 15 + 36.4 * Math.sqrt(Math.max(.002, 1 - x * x / (rx * rx) - z * z / (rz * rz))); for (let i = 0; i < 8; i++) for (let j = 0; j < 12; j++) { const x0 = -44 + i * 11, x1 = x0 + 11, z0 = -96 + j * 16, z1 = z0 + 16; B.quad([x0, H(x0, z0), z0], [x1, H(x1, z0), z0], [x1, H(x1, z1), z1], [x0, H(x0, z1), z1], K.cool); } return done(0);
      }
      case 'sg_guoco': {   // 丰隆大厦：丹戎巴葛的玻璃塔楼，北侧分段退台，塔冠斜切
        const g = glass(290, 0xa9c6d6), s = K.white; for (const [lo, hi, w, d, z] of [[0, 180, 62, 46, 0], [180, 245, 56, 40, 3], [245, 278, 46, 32, 6]]) { K.box(0, z, w, d, lo, hi - lo, g); ribs(w, d, lo, hi, Math.round(w / 3.4), s, 0, z, .3); K.box(0, z, w + .8, d + .8, hi - .8, .8, s); } B.loft(K.rect(0, 6, 46, 32, 278), [[-23, 284, -10], [23, 284, -10], [23, 290, 6], [-23, 290, 6]], g); return done(-5.6);
      }
      case 'sg_jewel': {   // 星耀樟宜：环面玻璃穹顶，中央开孔，雨漩涡从天窗泻下
        const g = K.cool, w = K.white, nu = 40, nv = 7, S = (u, v) => { const a = u / nu * TAU, t = v / nv, r = 100 - 70 * t, y = 2 + 22 * sin(t * PI * .62); return [cos(a) * r, y, sin(a) * r * .9]; }; for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { B.quad(S(u, v), S(u + 1, v), S(u + 1, v + 1), S(u, v + 1), g); K.rod(S(u, v), S(u + 1, v + 1), .28, w); K.rod(S(u + 1, v), S(u, v + 1), .28, w); } const inner = u => { const a = u / nu * TAU; return [cos(a) * 30, 22 - 16, sin(a) * 27]; }; for (let u = 0; u < nu; u++) B.quad(S(u, nv), S(u + 1, nv), inner(u + 1), inner(u), g); K.cyl(0, 0, 7, 0, 22, c('water'), 6.3, 16); K.cyl(0, 0, 100, 0, 2, K.concrete, 90, 40); return done(0);
      }
    }
    return null;
  });
  function M0(B, N) { return B.mat(N ? 0x7a5a50 : 0x8e5f50, N, 0x3e2820); }

  // ---------------- 深圳 ----------------
  cities.sz = city((K, X, id, lm) => {
    const { B, N, c, glass, done, ngon, chamfer, prism, loft, grow, ribs, perim, colX, colZ, gable, grid, win, band } = X;
    const pill = (w, d, x = 0, z = 0, n = 10) => { const r = d / 2, a = w / 2 - r, out = []; for (let j = 0; j <= n; j++) { const t = -PI / 2 + j / n * PI; out.push([x + a + cos(t) * r, z + sin(t) * r]); } for (let j = 0; j <= n; j++) { const t = PI / 2 + j / n * PI; out.push([x - a + cos(t) * r, z + sin(t) * r]); } return out; };
    switch (id) {
      case 'sz_nantou': {   // 南头古城：青砖城墙与南城门，门楼歇山顶，城内低矮老屋
        const g = c('granite'); for (const x of [-92, 92]) K.box(x, 120, 130, 12, 0, 10, g); K.box(0, 120, 56, 16, 0, 14, g); win(0, 128.1, 0, 12, 9); K.box(0, 120, 30, 10, 14, 7, c('red')); K.roof(0, 120, 42, 18, 21, 7, K.slate, 1); for (let j = -5; j <= 5; j++) for (const s of [-1, 1]) K.box(j * 22 + s * 2, 126.5, 2, 1, 10, 1.2, g); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 2; j++) { if (i === 0) continue; const x = i * 34, z = j * 34 + 16, h = 5 + (i * i + j) % 3; K.box(x, z, 20, 16, 0, h, c('tan')); gable(x, z, 21, 18, h, 3, K.slate, PI / 2); } K.box(0, 20, 22, 170, 0, .3, K.paving); return done(0);
      }
      case 'sz_guomao': {   // 国贸大厦：“深圳速度”的代表，白色方塔，顶层圆形旋转餐厅和直升机坪，宽大裙楼
        const g = glass(160, 0xc4c9c6), w = K.white; K.box(0, 0, 156, 75, 0, 18, w); grid(0, 37.7, 146, 3, 13, 36, 2); K.box(0, 0, 158, 77, 18, 1, K.stone); prism(chamfer(36, 36, 5), 19, 146, g); ribs(36, 36, 19, 146, 8, w, 0, 0, .7); K.cyl(0, 0, 14, 146, 2, w, 14, 24); K.cyl(0, 0, 21, 148, 6, K.glass, 21, 32); K.cyl(0, 0, 22, 154, 1.2, w, 22, 32); K.cyl(0, 0, 14, 155.2, 4.8, w, 14, 24); K.cyl(0, 0, 11, 160, .5, c('lead'), 11, 24); return done(78.3);
      }
      case 'sz_stadium': {   // 深圳体育中心：露天体育场与四柱撑起网架屋面的方形体育馆
        const rx = 90, rz = 72; K.cyl(-70, 0, rx, 0, 1, K.paving, rz, 48); K.cyl(-70, 0, rx * .62, 1, .3, c('red'), rz * .62, 40); K.box(-70, 0, 105, 68, 1.3, .2, c('lawn')); for (let k = 0; k < 8; k++) band(rx * (.66 + k * .04), rz * (.66 + k * .04), 3 + k * 2, rx * (.7 + k * .04), rz * (.7 + k * .04), 5 + k * 2, k % 2 ? K.concrete : c('blue'), 48, -70, 0); band(rx, rz, 19, rx, rz, 0, K.concrete, 48, -70, 0); for (let j = 0; j < 36; j++) { const a = j / 36 * TAU; K.rod([-70 + cos(a) * rx, 20, sin(a) * rz], [-70 + cos(a) * rx * .84, 26, sin(a) * rz * .84], .3, K.white); } K.box(95, 0, 88, 88, 0, 16, K.glass); K.box(95, 0, 110, 110, 18, 6, K.white); for (let j = -4; j <= 4; j++) { K.rod([95 + j * 12, 24, -55], [95 + j * 12, 24, 55], .3, K.concrete); K.rod([40, 24, j * 12], [150, 24, j * 12], .3, K.concrete); } for (const a of [-1, 1]) for (const q of [-1, 1]) K.box(95 + a * 44, q * 44, 5, 5, 0, 19, K.concrete); return done(0);
      }
      case 'sz_station': {   // 深圳站：罗湖口岸旁的大体量站房，中央高耸的门形主楼，长长的雨棚
        const w = c('pale'), g = glass(40, 0xb8c6c8); K.box(0, 0, 215, 137, 0, 16, g); K.box(0, 0, 219, 141, 16, 1.4, w); K.box(0, 10, 100, 60, 17, 18, g); for (const s of [-1, 1]) { K.box(s * 40, 10, 22, 64, 17, 30, w); grid(s * 40, 42.2, 16, 20, 24, 4, 6); } K.box(0, 10, 104, 64, 47, 3, w); K.box(0, 44, 58, 2, 33, 7, c('red')); colX(-90, 90, 72, 0, 11, 13, .6, w); K.box(0, 72, 200, 16, 11, 1, w); return done(82.2);
      }
      case 'sz_wow': {   // 世界之窗：入口的玻璃金字塔、三分之一比例的埃菲尔铁塔，以及各国微缩景观
        const lat = K.B.mat(N ? 0xbb9468 : 0x9c8a78, N, 0x5b3915), lv = [0, 24, 48, 80, 108], rd = [24, 14, 8.5, 3.6, 1]; for (let k = 0; k < 4; k++) for (let s = 0; s < 4; s++) { const sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]], a = sg[s], b = sg[(s + 1) % 4], X0 = 110, Z0 = -120; for (let j = 0; j < 4; j++) { const t = j / 4, u = (j + 1) / 4, y = lv[k] + (lv[k + 1] - lv[k]) * t, y1 = lv[k] + (lv[k + 1] - lv[k]) * u, r = rd[k] + (rd[k + 1] - rd[k]) * t, r1 = rd[k] + (rd[k + 1] - rd[k]) * u; K.rod([X0 + a[0] * r, y, Z0 + a[1] * r], [X0 + a[0] * r1, y1, Z0 + a[1] * r1], k ? .55 : 1, lat); K.rod([X0 + a[0] * r, y, Z0 + a[1] * r], [X0 + b[0] * r1, y1, Z0 + b[1] * r1], .22, lat); } } K.B.box(110, 24, -120, 34, 1.4, 34, lat); K.B.box(110, 48, -120, 20, 1.2, 20, lat);
        B.loft(K.rect(0, 190, 56, 56, 0), K.rect(0, 190, .3, .3, 28), K.glass); for (const a of [-1, 1]) for (const q of [-1, 1]) K.rod([a * 28, 0, 190 + q * 28], [0, 28, 190], .35, K.white); B.loft(K.rect(-130, -80, 60, 60, 0), K.rect(-130, -80, .4, .4, 26), c('dirt')); K.box(-110, 90, 60, 40, 0, 12, c('pale')); gable(-110, 90, 62, 42, 12, 7, c('red'), PI / 2); K.cyl(120, 80, 14, 0, 16, K.white, 14, 16); K.dome(120, 80, 14, 14, 16, 9, K.gold); K.box(0, 10, 18, 300, 0, .3, K.paving); K.box(0, -10, 150, 18, 0, .3, K.paving); K.cyl(0, 40, 42, .3, .2, c('water'), 30, 32); for (let j = 0; j < 22; j++) { const a = j / 22 * TAU; K.tree(cos(a) * 220, sin(a) * 215, 7); } return done(88.7);
      }
      case 'sz_diwang': {   // 地王大厦：两端半圆的细长塔身，蓝绿玻璃，顶部逐级收分，一对桅杆
        const g = glass(384, 0x8fb3b4), w = K.white; K.box(0, 0, 90, 56, 0, 14, K.stone); for (const [lo, hi, W, D] of [[14, 288, 68, 36], [288, 322, 58, 31], [322, 340, 46, 26], [340, 352, 30, 20]]) { prism(pill(W, D), lo, hi, g); prism(grow(pill(W, D), 1.01), hi - 1, hi, w); } perim(pill(68, 36), 14, 288, 7, .3, w); for (const x of [-7, 7]) K.cyl(x, 0, 2.2, 352, 32, w, 2.2, 8, .3); return done(70.3);
      }
      case 'sz_seg': {   // 赛格广场：八边形深色玻璃塔，塔顶两根白色天线
        const g = glass(292, 0x6f8591), s = K.white; K.box(0, 0, 75, 75, 0, 18, K.stone); prism(chamfer(50, 50, 14), 18, 292, g); const o = chamfer(50, 50, 14); for (const p of o) K.rod([p[0], 18, p[1]], [p[0], 292, p[1]], .5, s); for (let y = 58; y < 292; y += 40) prism(grow(o, 1.012), y, y + 1.4, s); prism(grow(o, .86), 292, 298, s); for (const x of [-7, 7]) K.cyl(x, 0, 1.6, 298, 57, s, 1.6, 8, .2); return done(0);
      }
      case 'sz_civic': {   // 市民中心：486 米长的“大鹏展翅”网架屋面，中间高、两翼下垂，下面东西两座展馆和中央主楼
        const y = (x, z) => 44 + 15 * cos(x / 243 * PI / 2) - 3 * (z / 58) * (z / 58), Y = c('yellow'), g = glass(50, 0xb6c8cc), nu = 30, nv = 6; K.box(0, 0, 128, 66, 0, 40, g); ribs(128, 66, 0, 40, 18, K.white, 0, 0, .5); for (const s of [-1, 1]) { K.box(s * 150, 0, 138, 74, 0, 28, g); K.box(s * 150, 0, 142, 78, 28, 1, K.white); K.cyl(s * 150, 40, 18, 0, 16, K.stone, 18, 16); } for (let u = 0; u < nu; u++) for (let v = 0; v < nv; v++) { const x0 = -243 + u / nu * 486, x1 = -243 + (u + 1) / nu * 486, z0 = -58 + v / nv * 116, z1 = -58 + (v + 1) / nv * 116; B.quad([x0, y(x0, z0), z0], [x1, y(x1, z0), z0], [x1, y(x1, z1), z1], [x0, y(x0, z1), z1], (u + v) % 2 ? Y : c('gold')); K.rod([x0, y(x0, z0) + .2, z0], [x1, y(x1, z0) + .2, z0], .3, K.white); K.rod([x0, y(x0, z0) + .2, z0], [x0, y(x0, z1) + .2, z1], .3, K.white); } for (let j = -3; j <= 3; j++) for (const s of [-1, 1]) { const x = j * 74; K.cyl(x, s * 42, 1.8, 0, y(x, 42), K.white, 1.8, 8); } return done(0);
      }
      case 'sz_cec': {   // 深圳会展中心：540 米长的钢结构大厅，银白色折板屋面，中间一条高起的主轴
        K.plot(0, 0, 524, 268, () => { K.box(0, 0, 520, 264, 0, 22, K.glass); K.box(0, 0, 524, 268, 22, 1, K.white); const s = c('silver'); for (let q = 0; q < 16; q++) gable(-243 + q * 32.4, 0, 32.4, 262, 23, 8, s); K.box(0, 0, 524, 36, 23, 14, K.glass); gable(0, 0, 40, 524, 37, 7, K.white, PI / 2); for (const s1 of [-1, 1]) for (let j = -7; j <= 7; j++) K.rod([j * 34, 0, s1 * 136], [j * 34, 24, s1 * 136], .6, K.white); }); return done(-.9);
      }
      case 'sz_kk100': {   // 京基 100：两侧鼓出的圆角塔身，向上收窄，顶部弧线收顶
        const g = glass(442, 0xa4c0ce), n = 32, H = 420, S = (t) => { const w = 34 * (1 - .1 * t) * (1 + .05 * sin(t * PI)), d = 27 * (1 - .22 * t * t); return Array.from({ length: n }, (_, j) => { const a = j / n * TAU; return [Math.sign(cos(a)) * Math.pow(Math.abs(cos(a)), .6) * w, Math.sign(sin(a)) * Math.pow(Math.abs(sin(a)), .6) * d]; }); }; for (let k = 0; k < 14; k++) { const a = k / 14, b = (k + 1) / 14; loft(S(a), a * H, S(b), b * H, g, false); } const top = S(1), tp = top.map(p => [p[0], H + 22 * (1 - Math.pow(p[0] / 30.6, 2)), p[1]]); B.loft(top.map(p => [p[0], H, p[1]]), tp, g, true); perim(S(0), 0, H, 9, .28, K.white); K.box(0, 0, 76, 60, 0, 12, K.stone); return done(0);
      }
      case 'sz_bay': {   // 深圳湾体育中心（“春茧”）：白色网壳把体育场和体育馆包成一个长长的茧，两头高、中间低
        const w = K.white, nu = 30, nv = 7, S = (u, v) => { const t = u / nu, x = -205 + t * 410, ang = v / nv * PI, hump = .62 + .38 * Math.pow(cos((t - .5) * PI * 2), 2), r = 118 * Math.pow(sin(t * PI), .32) * (.72 + .28 * hump); return [x, sin(ang) * r * hump * .3, cos(ang) * r]; }; for (let u = 0; u < nu; u++) for (let v = 0; v < nv; v++) { B.quad(S(u, v), S(u + 1, v), S(u + 1, v + 1), S(u, v + 1), (u + v) % 3 ? K.cool : w); K.rod(S(u, v), S(u + 1, v + 1), .55, w); K.rod(S(u + 1, v), S(u, v + 1), .55, w); } K.box(0, 0, 400, 180, 0, .4, K.paving); return done(-82.5);
      }
      case 'sz_uni': {   // 大运中心：体育场、体育馆、游泳馆三座水晶般的多面体，银白色折面
        const s = c('silver'), crystal = (cx, cz, r, h, n) => { const a = ngon(r, n, .2, cx, cz), b = ngon(r * .78, n, .2 + PI / n, cx, cz), up = (i) => [b[i][0], h, b[i][1]]; for (let j = 0; j < n; j++) { const k = (j + 1) % n, pa = [a[j][0], 0, a[j][1]], pb = [a[k][0], 0, a[k][1]]; B.tri(pa, pb, up(j), (j % 2) ? s : K.cool); B.tri(pb, up(k), up(j), (j % 2) ? K.cool : s); K.rod(pa, up(j), .6, K.white); K.rod(pb, up(j), .6, K.white); const o = [cx + (b[j][0] - cx) * .55, h * 1.12, cz + (b[j][1] - cz) * .55], o2 = [cx + (b[k][0] - cx) * .55, h * 1.12, cz + (b[k][1] - cz) * .55]; B.quad(up(j), up(k), o2, o, s); } }; crystal(-30, -30, 130, 26, 16); K.cyl(-30, -30, 42, 26, .3, c('lawn'), 42, 24); crystal(120, 110, 62, 20, 12); crystal(-140, 130, 56, 18, 12); return done(0);
      }
      case 'sz_north': {   // 深圳北站：横跨数十股道的巨大白色波形屋面，四周玻璃，站场两侧的长雨棚
        const w = K.white, nu = 24, nv = 8, y = (x, z) => 34 + 8 * cos(x / 150 * PI) * cos(z / 200 * PI * .5); K.box(0, 0, 320, 240, 0, 16, K.glass); K.box(0, 0, 330, 250, 16, 2, w); for (let u = 0; u < nu; u++) for (let v = 0; v < nv; v++) { const x0 = -170 + u / nu * 340, x1 = -170 + (u + 1) / nu * 340, z0 = -130 + v / nv * 260, z1 = -130 + (v + 1) / nv * 260; B.quad([x0, y(x0, z0), z0], [x1, y(x1, z0), z0], [x1, y(x1, z1), z1], [x0, y(x0, z1), z1], w); if (u % 2 === 0) K.rod([x0, y(x0, z0) + .3, z0], [x0, y(x0, z1) + .3, z1], .4, K.concrete); } for (const s of [-1, 1]) for (const q of [-1, 1]) { K.box(s * 130, q * 90, 24, 24, 0, 30, K.concrete); } for (let j = -5; j <= 5; j++) { K.box(j * 54, 200, 40, 160, 9, 1, K.concrete); K.box(j * 54, -200, 40, 160, 9, 1, K.concrete); colZ(j * 54, 140, 260, 0, 9, 4, .6, K.concrete); colZ(j * 54, -140, -260, 0, 9, 4, .6, K.concrete); } return done(-40);
      }
      case 'sz_qhstone': {   // 前海石公园：滨海广场上的巨大天然石，正面刻红字
        const g = c('granite'); K.cyl(0, 0, 60, 0, .4, K.paving, 60, 40); K.cyl(0, 0, 18, .4, 1.2, K.stone, 18, 24); K.sphere(0, 0, 9, 13, 8, 7, g); K.sphere(-5, 2, 7, 8, 5.5, 6, g); K.sphere(6, 1, 12, 7, 5.5, 5, g); K.B.box(0, 10, 7.6, 12, 5, .3, c('red')); for (let j = 0; j < 16; j++) { const a = j / 16 * TAU; K.tree(cos(a) * 54, sin(a) * 54, 4); } return done(0);
      }
      case 'sz_pingan': {   // 平安金融中心：八根巨柱和巨型 V 撑的方塔，不锈钢竖肋，顶部层层收分成尖
        const g = glass(599, 0xb3c5d2), s = c('silver'), lv = [[0, 60], [120, 58], [300, 54], [440, 47], [520, 36], [556, 22], [585, 8]]; K.box(0, 0, 76, 76, 0, 12, K.stone); for (let i = 0; i + 1 < lv.length; i++) { const a = lv[i], b = lv[i + 1]; loft(chamfer(a[1], a[1], a[1] * .16), a[0], chamfer(b[1], b[1], b[1] * .16), b[0], g, false); prism(grow(chamfer(b[1], b[1], b[1] * .16), 1.02), b[0], b[0] + 1.4, s); } for (let i = 0; i + 1 < lv.length; i++) { const a = lv[i], b = lv[i + 1]; for (const p of [-1, -.5, 0, .5, 1]) for (const q of [-1, 1]) { K.rod([p * a[1] / 2 * .68, a[0], q * a[1] / 2], [p * b[1] / 2 * .68, b[0], q * b[1] / 2], p === 0 || Math.abs(p) === 1 ? .8 : .35, s); K.rod([q * a[1] / 2, a[0], p * a[1] / 2 * .68], [q * b[1] / 2, b[0], p * b[1] / 2 * .68], p === 0 || Math.abs(p) === 1 ? .8 : .35, s); } } for (const [lo, hi] of [[120, 300], [300, 440]]) { const wa = lv.find(v => v[0] === lo)[1], wb = lv.find(v => v[0] === hi)[1]; for (const q of [-1, 1]) { K.rod([-wa * .34, lo, q * wa / 2 * 1.01], [0, hi, q * wb / 2 * 1.01], 1, s); K.rod([wa * .34, lo, q * wa / 2 * 1.01], [0, hi, q * wb / 2 * 1.01], 1, s); K.rod([q * wa / 2 * 1.01, lo, -wa * .34], [q * wb / 2 * 1.01, hi, 0], 1, s); K.rod([q * wa / 2 * 1.01, lo, wa * .34], [q * wb / 2 * 1.01, hi, 0], 1, s); } } K.cyl(0, 0, 8, 585, 14, s, 8, 12, .3); return done(0);
      }
      case 'sz_tencent': {   // 腾讯滨海大厦：一高一矮两座塔，三条多层空中连廊把它们连在一起
        const g = glass(248, 0x8ca3ae), s = c('steel'); K.box(-42, 0, 54, 56, 0, 248, g); ribs(54, 56, 0, 248, 13, s, -42, 0, .3); K.box(44, 0, 50, 56, 0, 194, g); ribs(50, 56, 0, 194, 12, s, 44, 0, .3); for (const [y, h] of [[28, 22], [112, 18], [168, 14]]) { K.box(1, 0, 36, 46, y, h, K.glass); K.box(1, 0, 37, 47, y + h, .8, K.white); K.box(1, 0, 37, 47, y, .8, K.white); } K.box(0, 0, 142, 68, 0, 8, K.stone); return done(-80.5);
      }
      case 'sz_crown': {   // 中国华润大厦（“春笋”）：56 根斜交钢柱形成的白色网筒，由下向上收成笋尖
        const w = K.white, g = glass(393, 0xa9bdc9), H = 393, n = 18, levels = 18, r = t => 33 * Math.max(.04, 1 - .9 * Math.pow(t, 5) - .08 * t), P = (t, a) => [cos(a) * r(t), t * H, sin(a) * r(t)]; for (let k = 0; k < levels; k++) { const a = k / levels, b = (k + 1) / levels; B.loft(K.ring(0, 0, r(a) * .95, r(a) * .95, a * H, 28), K.ring(0, 0, r(b) * .95, r(b) * .95, b * H, 28), g, k === levels - 1); for (let j = 0; j < n; j++) { const u = (j + (k % 2) * .5) / n * TAU, v = (j + (k % 2 ? 0 : .5)) / n * TAU, v1 = (j + (k % 2 ? 1 : .5)) / n * TAU; K.rod(P(a, u), P(b, v), .42, w); K.rod(P(a, u), P(b, v1), .42, w); } } K.box(0, 0, 73, 73, 0, 8, K.stone); return done(0);
      }
      case 'sz_iec': {   // 深圳国际会展中心：一条长长的中央廊道，十六座大厅像鱼骨一样伸向两侧，银色波形屋面
        const s = c('silver'), L = lm.w * .9, n = 8, ww = L / n; K.plot(0, 0, L, 44, () => { K.box(0, 0, L, 36, 0, 18, K.glass); gable(0, 0, 40, L, 18, 8, K.white, PI / 2); }); for (const r of [-1, 1]) for (let j = 0; j < n; j++) { const x = (j - (n - 1) / 2) * ww, z = r * lm.d * .26, D = lm.d * .4; K.plot(x, z, ww * .84, D, () => { K.box(x, z, ww * .74, D * .94, 0, 18, K.glass); for (let q = 0; q < 4; q++) gable(x - ww * .28 + q * ww * .185, z, ww * .185, D * .96, 18, 5, s); }); } return done(null);
      }
    }
    return null;
  });

  // ---------------- 伦敦（其余地标；前 14 个在 models3d.js） ----------------
  cities.ld = city((K, X, id) => {
    const { B, N, c, glass, done, chamfer, prism, loft, grow, ribs, rings, colX, colZ, gable, grid, win, arches, revolve, spire } = X;
    const yb = () => B.mat(N ? 0x9d9478 : 0xd8c79c, N, 0x6a5a38), port = () => B.mat(N ? 0xa8aaa6 : 0xe6e2d6, N, 0x6f6a5c);
    switch (id) {
      case 'ld_abbey': {   // 威斯敏斯特教堂：西立面双方塔，长长的中殿与飞扶壁，东端亨利七世礼拜堂，南侧八角牧师会堂
        const st = yb(), L = c('lead'); K.box(10, 0, 150, 28, 0, 28, st); gable(10, 0, 22, 150, 28, 11, L, PI / 2); K.box(0, 0, 52, 62, 0, 28, st); gable(0, 0, 22, 62, 28, 11, L); K.box(0, 0, 13, 13, 28, 12, st); for (let j = -5; j <= 5; j++) if (Math.abs(j) > 1) for (const s of [-1, 1]) { const x = 10 + j * 13; K.box(x, s * 18, 3, 3, 0, 22, st); spire(x, s * 18, 3, 22, 7, st); K.rod([x, 27, s * 12], [x, 18, s * 18], .55, st); } for (const s of [-1, 1]) { K.box(-69, s * 11, 14, 14, 0, 58, st); for (const q of [-1, 1]) for (const r of [-1, 1]) { K.box(-69 + q * 6, s * 11 + r * 6, 2.4, 2.4, 0, 62, st); spire(-69 + q * 6, s * 11 + r * 6, 2.4, 62, 7, st); } } win(-76.2, 0, 8, 10, 24, -PI / 2); K.cyl(88, 0, 18, 0, 22, st, 18, 8); K.octRoof(88, 0, 19, 22, 8, L, 8); K.cyl(36, 44, 12, 0, 20, st, 12, 8); K.taper(36, 44, 20, 20, 1, 1, 20, 10, L); for (const s of [-1, 1]) { const rose = new T.CircleGeometry(6, 24); B.add(rose, N ? K.lamp : K.dark, 0, 22, s * 31.2, 1, 1, 1, 0, s > 0 ? 0 : PI); rose.dispose(); } return done(5.2);
      }
      case 'ld_buckingham': {   // 白金汉宫：面向林荫路的波特兰石东立面，中央山花与阳台，四周围合成大庭院
        const st = port(), w = K.white; K.box(0, 44, 108, 18, 0, 24, st); K.box(0, 44, 110, 20, 24, 1.2, w); for (let f = 0; f < 3; f++) grid(0, 53.2, 100, 3 + f * 7, 6, 26, 1); for (const s of [-1, 1]) { K.box(s * 40, 45, 22, 22, 0, 26, st); gable(s * 40, 45, 24, 24, 26, 5, w); colX(s * 40 - 8, s * 40 + 8, 56.5, 8, 16, 4, .7, w); } K.box(0, 47, 30, 22, 0, 28, st); colX(-11, 11, 58.5, 8, 18, 6, .75, w); gable(0, 56, 32, 6, 27, 6, w); K.box(0, 59, 22, 3, 8, .8, c('lead')); for (const s of [-1, 1]) K.box(s * 60, -10, 20, 92, 0, 22, st); K.box(0, -56, 138, 20, 0, 24, st); K.taper(0, -56, 138, 20, 126, 10, 24, 3, c('lead')); K.box(0, 0, 100, 70, 0, .4, K.paving); K.rod([0, 34, 47], [0, 44, 47], .2, c('steel')); K.B.box(1.6, 41.5, 47, 3.2, 2, .2, c('red')); for (let j = -5; j <= 5; j++) K.box(j * 13, 74, .5, .5, 0, 3, K.dark); K.box(0, 74, 138, .4, 3, .4, c('gold')); return done(-75);
      }
      case 'ld_bm': {   // 大英博物馆：大罗素街南立面 44 根爱奥尼柱，中央山花，大中庭玻璃顶下圆形阅览室
        const st = port(), w = K.white; K.box(0, 20, 120, 14, 0, 22, st); K.box(0, 20, 122, 16, 22, 1.4, w); colX(-36, 36, 30, 3, 18, 14, .85, w); K.box(0, 22, 42, 24, 0, 26, st); colX(-18, 18, 37, 4, 18, 8, .95, w); gable(0, 32, 44, 10, 23, 7, w); K.steps(0, 42, 50, 10, 6, 4); for (const s of [-1, 1]) { K.box(s * 70, 0, 22, 90, 0, 22, st); colZ(s * 82, 18, 44, 3, 18, 6, .85, w); } K.box(0, -42, 120, 18, 0, 22, st); K.box(0, -11, 118, 62, 0, 22, c('lead')); const g = K.cool, nu = 36, nv = 6, S = (u, v) => { const a = u / nu * TAU, t = v / nv, r0 = 20 + (t * 34); return [cos(a) * r0 * 1.04, 28 - t * 4 + 3 * sin(t * PI), -11 + sin(a) * r0 * .54]; }; for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { B.quad(S(u, v), S(u + 1, v), S(u + 1, v + 1), S(u, v + 1), g); K.rod(S(u, v), S(u + 1, v + 1), .14, w); } K.cyl(0, -11, 20, 22, 6, st, 12, 32); K.dome(0, -11, 20, 12, 28, 6, c('lead')); return done(17);
      }
      case 'ld_nhm': {   // 自然历史博物馆：蓝米相间的陶板罗曼式长立面，中央双塔、两端塔楼，大拱门
        const a = c('tan'), b = c('lime'); K.box(0, 0, 275, 30, 0, 24, a); for (let y = 4; y < 24; y += 3.4) K.box(0, 0, 276, 31, y, 1.1, b); K.taper(0, 0, 275, 30, 262, 18, 24, 7, c('lead')); arches(0, 15.2, 230, 6, 4.2, 11, 36); K.box(0, -40, 150, 52, 0, 22, a); for (const s of [-1, 1]) { for (const q of [-1, 1]) { K.box(s * 18 + q * 0, 12, 13, 13, 0, 56, a); } K.box(s * 18, 12, 14, 14, 56, 2, b); K.taper(s * 18, 12, 14, 14, .5, .5, 58, 12, c('lead')); for (let y = 8; y < 56; y += 6) K.box(s * 18, 12, 13.6, 13.6, y, 1.2, b); K.box(s * 130, 8, 22, 22, 0, 38, a); K.taper(s * 130, 8, 22, 22, 1, 1, 38, 14, c('lead')); for (let y = 8; y < 38; y += 6) K.box(s * 130, 8, 22.6, 22.6, y, 1.2, b); } K.box(0, 13, 30, 8, 0, 34, a); win(0, 17.2, 2, 13, 22); gable(0, 13, 30, 9, 34, 7, c('lead')); K.steps(0, 26, 44, 10, 6, 3); return done(-6.2);
      }
      case 'ld_rah': {   // 皇家阿尔伯特音乐厅：红砖椭圆鼓形，陶瓦饰带，铁架玻璃穹顶，北侧门廊
        const br = c('brick'); K.cyl(0, 0, 36, 0, 26, br, 42, 40); K.cyl(0, 0, 36.6, 26, 1.4, c('lime'), 42.6, 40); K.cyl(0, 0, 36.4, 22, 2.6, c('tan'), 42.4, 40); for (let j = 0; j < 30; j++) { const a = j / 30 * TAU; win(cos(a) * 36.3, sin(a) * 42.3, 10, 2.6, 8, Math.atan2(cos(a) * 42, sin(a) * 36)); } K.dome(0, 0, 33, 39, 27.4, 10, K.cool); for (let j = 0; j < 24; j++) { const a = j / 24 * TAU; for (let k = 0; k < 6; k++) { const p = t => [cos(a) * cos(t) * 33, 27.5 + sin(t) * 10, sin(a) * cos(t) * 39]; K.rod(p(k / 6 * PI / 2), p((k + 1) / 6 * PI / 2), .14, K.slate); } } K.cyl(0, 0, 3, 37, 1, K.white, 3, 10); K.box(0, -44, 20, 12, 0, 18, br); colX(-8, 8, -50.6, 8, 10, 4, .6, c('lime')); gable(0, -44, 21, 13, 18, 4, c('lime')); return done(0);
      }
      case 'ld_observatory': {   // 皇家天文台：弗拉姆斯蒂德楼的红砖八角屋、洋葱形大望远镜穹顶、屋顶红色报时球
        const br = c('brick'), w = K.white, red = c('red'); K.box(-12, 0, 24, 18, 0, 14, br); for (const s of [-1, 1]) { K.box(-12 + s * 13, 0, 5, 18, 0, 12, br); K.dome(-12 + s * 13, 0, 3, 3, 12, 3, c('lead')); } K.box(-12, 0, 25, 19, 14, .7, w); K.box(-12, 0, 13, 13, 14.7, 6, br); K.cyl(-12, 0, 1.2, 20.7, 4, c('steel'), 1.2, 8); K.sphere(-12, 0, 25.4, 1.6, 1.1, 1.6, red); K.rod([-12, 26, 0], [-12, 31, 0], .15, c('steel')); K.box(26, 0, 18, 16, 0, 10, br); revolve([[10, 7.6], [11.6, 9.3], [13.6, 8.8], [15.2, 5.4], [16.6, 1.8], [17.4, .1]], c('lead'), 20, 26, 0); K.box(0, 22, 76, 12, 0, .3, K.paving); K.box(0, 22, 76, .3, .3, .3, c('gold')); for (let j = 0; j < 10; j++) K.tree(-38 + j * 8, -22, 5); return done(0);
      }
      case 'ld_onc': {   // 旧皇家海军学院：雷恩设计，泰晤士河畔四座对称院落，中轴两侧一对穹顶与长柱廊
        const st = port(), w = K.white; for (const s of [-1, 1]) for (const q of [-1, 1]) { const x = s * 74, z = q * 48; for (const a of [-1, 1]) K.box(x, z + a * 26, 60, 12, 0, 18, st); for (const a of [-1, 1]) K.box(x + a * 26, z, 12, 40, 0, 18, st); K.taper(x, z + q * 26, 60, 12, 56, 8, 18, 3, c('lead')); colX(x - 22, x + 22, z - q * 32.5, 0, 14, 10, .6, w); } for (const s of [-1, 1]) { const x = s * 44, z = -2; colZ(x, -60, 56, 0, 10, 20, .55, w); K.box(x, -2, 3, 120, 10, 1, w); K.box(x, z, 15, 15, 0, 24, st); K.cyl(x, z, 7.4, 24, 8, st, 7.4, 16); colX(x - 5, x + 5, z + 7.6, 24, 8, 4, .3, w); K.dome(x, z, 7, 7, 32, 5, c('lead')); K.cyl(x, z, 1.5, 37, 4, st, 1.5, 8); K.dome(x, z, 1.6, 1.6, 41, 1.5, c('gold')); } K.box(0, 0, 76, 140, 0, .3, c('lawn')); return done(0);
      }
      case 'ld_hampton': {   // 汉普顿宫：都铎红砖门楼、八角角楼与成排烟囱，大厅高坡屋面；东面是巴洛克翼
        const br = c('brick'), st = port(), L = c('lead'); for (const q of [-1, 1]) K.box(0, 60 * q - 40, 120, 14, 0, 12, br); for (const s of [-1, 1]) K.box(s * 60, -40, 14, 120, 0, 12, br); K.box(0, 20, 22, 18, 0, 20, br); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.cyl(a * 11, 20 + q * 9, 3.4, 0, 25, br, 3.4, 8); K.octRoof(a * 11, 20 + q * 9, 3.8, 25, 4, L, 8); } win(0, 29.2, 0, 6, 9); K.box(0, -40, 26, 56, 0, 18, br); gable(0, -40, 26, 56, 18, 10, L); for (let j = -4; j <= 4; j++) { K.cyl(j * 13, 19, .7, 12, 5, br, .7, 6); K.cyl(j * 13, -99, .7, 12, 5, br, .7, 6); } for (const a of [-1, 1]) for (const q of [-1, 1]) { K.cyl(a * 60, -40 + q * 60, 4, 0, 18, br, 4, 8); K.octRoof(a * 60, -40 + q * 60, 4.4, 18, 4, L, 8); } K.box(100, -40, 60, 96, 0, 18, st); for (let f = 0; f < 2; f++) arches(130.2, -40, 88, 3 + f * 7, 2.2, 5, 16, PI / 2); return done(9.5);
      }
      case 'ld_ally': {   // 亚历山德拉宫：长条黄砖大厅，玫瑰窗与四角塔，东南角矗立 BBC 发射铁塔
        const y = c('tan'), st = c('lime'); K.box(0, 0, 276, 90, 0, 22, y); K.box(0, 0, 278, 92, 22, 1, st); gable(0, 0, 60, 276, 23, 12, K.cool, PI / 2); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.box(a * 130, q * 40, 18, 18, 0, 34, y); K.taper(a * 130, q * 40, 18, 18, 8, 8, 34, 8, c('lead')); } K.box(0, 44, 38, 8, 0, 34, y); gable(0, 44, 38, 9, 34, 7, c('lead')); const rose = new T.CircleGeometry(11, 24); B.add(rose, N ? K.lamp : K.dark, 0, 18, 48.2); rose.dispose(); arches(0, 45.2, 250, 3, 7, 13, 18); const X0 = 128, Z0 = 44, s = c('steel'); for (const a of [-1, 1]) for (const q of [-1, 1]) K.rod([X0 + a * 4, 34, Z0 + q * 4], [X0 + a * .6, 92, Z0 + q * .6], .5, s); for (let k = 0; k < 7; k++) { const y0 = 34 + k * 8, r = 4 - k * .5; for (const a of [-1, 1]) { K.rod([X0 - r, y0, Z0 + a * r], [X0 + r, y0 + 8, Z0 + a * (r - .5)], .16, s); K.rod([X0 + a * r, y0, Z0 - r], [X0 + a * (r - .5), y0 + 8, Z0 + r], .16, s); } } return done(-42.9);
      }
      case 'ld_rfh': {   // 皇家节日大厅：现代主义白色体量，大片玻璃露台，中央铜绿弧形屋顶盖在音乐厅上
        const w = K.white; K.box(0, 0, 112, 66, 0, 8, c('granite')); colX(-50, 50, 34, 0, 8, 9, .8, K.concrete); K.box(0, 0, 118, 72, 8, 1.2, w); K.box(0, 0, 112, 66, 9.2, 14, K.glass); K.box(0, 0, 116, 70, 23.2, 1.2, w); K.box(0, 0, 76, 56, 24.4, 8, w); for (let j = 0; j < 10; j++) { const a = j / 10 * PI, b = (j + 1) / 10 * PI, P = (t, x) => [x, 32.4 + sin(t) * 6, cos(t) * 28]; B.quad(P(a, -38), P(b, -38), P(b, 38), P(a, 38), c('copper')); } for (const s of [-1, 1]) B.loft(K.rect(s * 38, 0, .1, 56, 32.4), K.rect(s * 38, 0, .1, 2, 38.4), c('copper')); return done(34.1);
      }
      case 'ld_lloyds': {   // 劳合社大楼：把电梯、管道都翻到外面的“内外倒置”不锈钢建筑，六座服务塔，筒形玻璃中庭，塔顶蓝色吊车
        const s = c('silver'), st = c('steel'), bl = c('blue'); K.box(0, 0, 58, 34, 0, 72, K.glass); rings(58, 34, 0, 72, 4.4, s, 0, 0, .4); for (let j = 0; j < 9; j++) { const a = j / 9 * PI, b = (j + 1) / 9 * PI, P = (t, x) => [x, 72 + sin(t) * 12, cos(t) * 17]; B.quad(P(a, -29), P(b, -29), P(b, 29), P(a, 29), K.cool); K.rod(P(a, -29), P(b, -29), .28, s); K.rod(P(a, 29), P(b, 29), .28, s); } for (const [x, z, h] of [[-37, -21, 88], [0, -28, 95], [37, -21, 84], [-37, 21, 92], [0, 28, 76], [37, 21, 90]]) { K.cyl(x, z, 6, 0, h, s, 6, 12); for (let y = 6; y < h; y += 9) K.cyl(x, z, 6.5, y, 1, st, 6.5, 12); for (const q of [-1, 1]) K.cyl(x + q * 5.6, z, 1.1, 0, h, st, 1.1, 8); K.box(x, z, 8, 8, h, 3, st); K.rod([x, h + 3, z], [x + 9, h + 7, z], .5, bl); K.rod([x + 9, h + 7, z], [x + 9, h + 3, z], .2, bl); } return done(-67.2);
      }
      case 'ld_tower42': {   // 42 号大厦：从上俯瞰是国民西敏寺银行的三个 V 形，深色玻璃与混凝土横带，高低错落
        const g = glass(183, 0x7d8a92), s = K.concrete, chev = (r, a0) => { const pts = []; for (let j = 0; j < 3; j++) { const a = a0 + j / 3 * TAU; pts.push([cos(a - .55) * r, sin(a - .55) * r], [cos(a + .55) * r, sin(a + .55) * r], [cos(a + PI / 3) * r * .5, sin(a + PI / 3) * r * .5]); } return pts; }; for (const [lo, hi, r] of [[0, 150, 38], [150, 168, 34], [168, 183, 26]]) { const o = chev(r, .3); prism(o, lo, hi, g); for (let y = lo + 4; y < hi; y += 7.2) prism(grow(o, 1.012), y, y + 1.6, s); prism(grow(o, 1.02), hi - 1, hi, s); } return done(0);
      }
      case 'ld_hsbc': {   // 汇丰大厦：金丝雀码头的方形深色玻璃塔，顶部收成阶梯，幕墙竖向细分
        const g = glass(200, 0x7f97a6), s = c('silver'); K.box(0, 0, 109, 79, 0, 22, K.glass); K.box(0, 0, 111, 81, 22, 1, s); for (const [lo, hi, w, d] of [[23, 170, 60, 48], [170, 188, 52, 42], [188, 200, 40, 32]]) { K.box(0, 0, w, d, lo, hi - lo, g); ribs(w, d, lo, hi, Math.round(w / 4), s, 0, 0, .4); K.box(0, 0, w + .8, d + .8, hi - .7, .7, s); } return done(10);
      }
      case 'ld_wembley': {   // 温布利球场：跨度 315 米的白色大拱斜架在球场上空，银色屋面，碗形看台
        const rx = 148, rz = 118, w = K.white, s = c('silver'); bowlOf(K, X, rx, rz, 44, c('red')); for (let j = 0; j < 48; j++) { const a = j / 48 * TAU, b = (j + 1) / 48 * TAU, P = (r, t, y) => [cos(t) * rx * r, y, sin(t) * rz * r]; B.quad(P(1.01, a, 44), P(1.01, b, 44), P(.76, b, 50), P(.76, a, 50), s); } const arc = t => { const a = PI * t, y = sin(a) * 92; return [cos(a) * 158, y, -82 + y * .4]; }; for (let j = 0; j < 30; j++) K.rod(arc(j / 30), arc((j + 1) / 30), 2.2, w); for (let j = 2; j < 30; j += 2) K.rod(arc(j / 30), [arc(j / 30)[0] * .9, 50, -40], .1, c('steel')); return done(2.6);
      }
      case 'ld_olympic': {   // 伦敦碗：白色三角钢桁架环，十四座三角形灯塔，碗形看台
        const rx = 132, rz = 108, w = K.white; bowlOf(K, X, rx, rz, 26, c('blue')); K.cyl(0, 0, rx, 26, .4, K.white, rz, 48); for (let j = 0; j < 42; j++) { const a = j / 42 * TAU, b = (j + 1) / 42 * TAU, P = (r, t, y) => [cos(t) * rx * r, y, sin(t) * rz * r]; K.rod(P(1.06, a, 32), P(1.06, b, 32), .5, w); K.rod(P(.82, a, 36), P(.82, b, 36), .5, w); K.rod(P(1.06, a, 32), P(.82, a, 36), .3, w); K.rod(P(1.06, a, 32), P(.82, b, 36), .22, w); K.rod(P(1.0, a, 0), P(1.06, a, 32), .3, w); if (j % 3 === 0) { const q = P(.9, a, 36), o = K.N ? K.lamp : w; K.rod(q, [q[0] * .97, 62, q[2] * .97], .6, w); K.B.box(q[0] * .97, 62, q[2] * .97, 13, 2, 3, o, -a + PI / 2); } } B.loft(K.ring(0, 0, rx * 1.06, rz * 1.06, 32.4, 48), K.ring(0, 0, rx * .82, rz * .82, 36.4, 48), c('pale'), false); return done(0);
      }
      case 'ld_twick': {   // 特威克纳姆球场：四面围合的长方形橄榄球场，白色屋面，四角圆弧
        const w = K.white, W = 130, D = 104, oct = chamfer(W * 2, D * 2, 34); prism(oct, 0, .5, K.paving); K.box(0, 0, 122, 72, .5, .25, c('lawn')); for (let k = 0; k < 7; k++) { const u = .62 + k * .05; loft(chamfer(W * 2 * u, D * 2 * u, 34 * u), 3 + k * 4.5, chamfer(W * 2 * (u + .05), D * 2 * (u + .05), 34 * (u + .05)), 7.5 + k * 4.5, k % 2 ? K.concrete : c('navy'), false); } loft(chamfer(W * 2, D * 2, 34), 0, chamfer(W * 2, D * 2, 34), 34, K.concrete, false); const out = chamfer(W * 2 * 1.03, D * 2 * 1.03, 35), inn = chamfer(W * 2 * .74, D * 2 * .74, 26); for (let j = 0; j < 8; j++) { const k = (j + 1) % 8; B.quad([out[j][0], 35, out[j][1]], [out[k][0], 35, out[k][1]], [inn[k][0], 38, inn[k][1]], [inn[j][0], 38, inn[j][1]], w); } return done(0);
      }
      case 'ld_wimbledon': {   // 全英俱乐部：墨绿色的中央球场与可开合屋顶，一号球场，成排草地网球场
        const g = c('green'), pu = c('purple'), L = c('lawn'), ww = K.white; prism(chamfer(72, 66, 14), 0, 26, g); prism(grow(chamfer(72, 66, 14), 1.02), 26, 27, ww); for (const s of [-1, 1]) B.quad([-36, 27, s * 33], [36, 27, s * 33], [34, 33, s * 9], [-34, 33, s * 9], K.cool); B.quad([-34, 33, -9], [34, 33, -9], [34, 33, 9], [-34, 33, 9], c('steel')); K.box(-30, 0, 4, 66, 0, 34, ww); K.box(30, 0, 4, 66, 0, 34, ww); K.cyl(-92, -40, 34, 0, 18, g, 30, 24); K.cyl(-92, -40, 24, 18, .3, L, 20, 24); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const x = 60 + i * 26, z = -60 + j * 42; K.box(x, z, 22, 38, 0, .25, L); K.box(x, z, 11, 24, .25, .05, ww); } K.box(0, 44, 60, 4, 0, 8, pu); return done(0);
      }
      case 'ld_kingscross': {   // 国王十字车站：黄砖双拱立面和正中钟楼，身后两跨站棚，西侧白色扇形钢结构大厅
        const st = c('tan'); K.box(0, 60, 74, 12, 0, 20, st); arches(0, 66.2, 50, 2, 26, 22, 2, 0, K.glass); K.box(0, 62, 11, 11, 0, 36, st); clock(K, 0, 67.6, 30, 2.6); K.taper(0, 62, 11, 11, 6, 6, 36, 5, c('lead')); K.box(0, 62, 6, 6, 41, 3, st); shedOf(K, 2, 32, -100, 54, 15, 8, K.glass); K.box(0, -22, 72, 156, 0, 8, st); const fx = -74, fz = 24, n = 16, w = K.white; for (let j = 0; j <= n; j++) { const a = PI * .5 + j / n * PI, t = [fx + cos(a) * 58, 18, fz + sin(a) * 52]; K.rod([fx, 0, fz], [fx, 18, fz], .9, w); K.rod([fx, 18, fz], t, .35, w); if (j < n) { const b = PI * .5 + (j + 1) / n * PI, u = [fx + cos(b) * 58, 18, fz + sin(b) * 52]; K.rod(t, u, .35, w); B.tri([fx, 18, fz], t, u, K.cool); K.rod(t, [t[0], 0, t[2]], .25, w); } } return done(-15);
      }
      case 'ld_paddington': {   // 帕丁顿车站：布鲁内尔的三跨铸铁玻璃大棚，前端大西部皇家酒店
        const st = port(); shedOf(K, 3, 38, -150, 120, 17, 7, K.cool); K.box(0, -30, 118, 280, 0, 7, K.concrete); K.box(0, 135, 118, 30, 0, 25, st); K.box(0, 135, 120, 32, 25, 1, K.white); K.taper(0, 135, 118, 30, 110, 22, 26, 5, c('lead')); for (const s of [-1, 1]) { K.box(s * 56, 135, 14, 32, 0, 34, st); K.taper(s * 56, 135, 14, 32, 6, 22, 34, 7, c('lead')); } grid(0, 150.2, 92, 3, 21, 22, 4); return done(-75);
      }
      case 'ld_waterloo': {   // 滑铁卢车站：胜利拱门与弧形站厅，身后是英国最大的一片平行锯齿屋面
        const st = port(), g = K.cool; K.box(0, 92, 300, 22, 0, 16, st); K.box(0, 92, 302, 24, 16, 1, K.white); K.box(0, 96, 40, 18, 0, 26, st); win(0, 105.2, 2, 16, 16); colX(-16, 16, 106, 2, 18, 4, 1, K.white); K.box(0, 102, 42, 8, 26, 3, K.white); K.sphere(0, 103, 31, 3, 2.4, 2, c('lead')); for (let j = -9; j <= 9; j++) gable(j * 22, -30, 22, 220, 9, 6, j % 2 ? g : K.concrete); colX(-190, 190, -30, 0, 9, 18, .5, K.concrete); K.box(0, -30, 420, 222, 0, 8.6, K.concrete); return done(-137);
      }
      case 'ld_victoria': {   // 维多利亚车站：红砖巴洛克西侧站房、法式屋顶的格罗夫纳酒店，后面并排两组站棚
        const st = port(), br = c('brick'); K.box(-22, 72, 68, 26, 0, 22, st); K.box(-22, 72, 70, 28, 22, 1, K.white); arches(-22, 85.2, 50, 3, 7, 12, 4); K.box(40, 70, 44, 30, 0, 34, br); K.taper(40, 70, 44, 30, 36, 22, 34, 9, c('lead')); for (const q of [-1, 1]) K.taper(40 + q * 18, 70, 8, 8, 1, 1, 38, 12, c('lead')); grid(40, 85.2, 38, 4, 28, 12, 5); shedOf(K, 2, 44, -110, 56, 14, 7, K.cool); K.box(0, -28, 92, 168, 0, 7, K.concrete); return done(-150);
      }
      case 'ld_liverpool': {   // 利物浦街车站：哥特式红砖站房和钟楼，铸铁玻璃高拱站棚
        const br = c('brick'), L = c('lead'); shedOf(K, 4, 28, -120, 70, 14, 9, K.cool); K.box(0, -25, 120, 195, 0, 9, K.concrete); K.box(0, 80, 118, 20, 0, 22, br); K.taper(0, 80, 118, 20, 110, 12, 22, 7, L); arches(0, 90.2, 100, 3, 7, 13, 8); K.box(-48, 82, 12, 12, 0, 44, br); K.taper(-48, 82, 12, 12, .5, .5, 44, 14, L); clock(K, -48, 88.2, 38, 2.6); K.box(46, 82, 10, 10, 0, 36, br); K.taper(46, 82, 10, 10, .5, .5, 36, 10, L); return done(19);
      }
      case 'ld_euston': {   // 尤斯顿车站：1968 年的现代主义扁平站房，深色玻璃和长长的黑色屋檐，前面是大广场与办公楼
        const dk = c('lead'); K.box(0, 40, 196, 66, 0, 12, K.glass); K.box(0, 40, 202, 72, 12, 2.6, dk); colX(-92, 92, 77, 0, 12, 14, .7, K.concrete); K.box(0, -90, 196, 190, 0, 6, K.concrete); for (let j = -5; j <= 5; j++) { K.box(j * 34, -90, 26, 188, 6, .8, dk); } K.box(0, 108, 196, 60, 0, .3, K.paving); for (const s of [-1, 1]) { K.box(s * 74, 118, 34, 24, 0, 40, K.glass); ribs(34, 24, 0, 40, 8, K.stone, s * 74, 118, .4); } return done(-46);
      }
    }
    return null;
  });

  // ---------------- 老地图 ----------------
  cities.pa = city((K, X, id, lm, R) => {
    const { B, N, c, glass, done, prism, grow, ribs, colX, colZ, gable, grid, win, arches, revolve, band, spire } = X, st = c('lime'), w = K.white, L = c('lead'), cu = c('copper'), g = c('gold');
    const statues = (x0, x1, z, y, n) => { for (let j = 0; j < n; j++) { const x = x0 + (x1 - x0) * j / (n - 1); K.box(x, z, 1.1, 1, y, 3, w); K.sphere(x, z, y + 3.7, .6, .5, .6, w); } };
    switch (id) {
      case 'pa_louvre': {   // 卢浮宫：南北两条长翼、东端方形庭院，石灰岩立面配青灰色孟莎屋顶和高耸的亭阁，庭院正中玻璃金字塔
        const hw = lm.w * .44, hd = lm.d * .38, wing = (x, z, W, D) => { K.box(x, z, W, D, 0, 21, st); K.windows(x, z, W, D, 3, 15, Math.round(W / 5), 3); K.taper(x, z, W + 2, D + 2, W - 4, D - 4, 21, 8, L); K.cornice(x, z, W, D, 20); }, pav = (x, z, W, D) => { K.box(x, z, W, D, 0, 27, st); K.cornice(x, z, W, D, 26); K.taper(x, z, W + 1, D + 1, W * .5, D * .5, 27, 14, L); K.box(x, z, W * .5, D * .5, 41, .8, g); };
        const ce = hw - 62; for (const s of [-1, 1]) { wing(-57, s * hd, ce + hw - 60, 24); pav(-hw + 16, s * hd, 34, 34); pav(-30, s * hd, 34, 34); pav(ce - 62, s * hd, 28, 30); wing(ce, s * 51, 124, 20); wing(ce + s * 52, 0, 20, 84); pav(ce + s * 52, s * 51, 24, 24); } pav(ce - 52, 0, 26, 40);
        const x = -hw * .32, y = 11; B.loft(K.rect(x, 0, 35, 35, 0), K.rect(x, 0, .04, .04, y), K.glass); for (const a of [-1, 1]) for (const q of [-1, 1]) K.rod([x + a * 17.5, 0, q * 17.5], [x, y, 0], .22, w); for (const q of [-30, 30]) { K.cyl(x + q, 0, 4, .1, .2, c('water'), 4, 12); } return done(lm.rot || 0);
      }
      case 'pa_arc': {   // 凯旋门：宽 45、深 22，正面一个大拱、侧面一个小拱，厚重檐部和女儿墙（形状敏感，高度按比例压低）
        const H = 22; K.steps(0, 0, 58, 34, 3, 1.2); archPortal(K, 0, 0, 45, H, 22, st, .33); K.box(0, 0, 47, 24, H + 2, 1.4, w); K.box(0, 0, 45, 22, H + 3.4, 6, st); K.box(0, 0, 47, 24, H + 9.4, 1, w); for (const s of [-1, 1]) win(s * 22.7, 0, 1, 6.4, 11, s * PI / 2); for (const s of [-1, 1]) for (const q of [-1, 1]) K.box(s * 15, q * 11.2, 8, .5, 3.5, 10, w); for (let j = -5; j <= 5; j++) for (const q of [-1, 1]) K.box(j * 3.8, q * 11.1, 2, .3, H + 4.6, 2.4, w); return done(-64.8);
      }
      case 'pa_grandearche': {   // 拉德芳斯大拱门：几乎是立方体的镂空巨门，白色大理石与玻璃，正面大台阶（高度按比例压低，才像立方体）
        const H = 68, W = 108, D = 100, T = 15, fin = T * .62, m = c('pale'); K.steps(0, 62, W + 8, 24, 8, 6); for (const s of [-1, 1]) { K.box(s * (W / 2 - T / 2), 0, T, D, 0, H, m); grid(s * (W / 2 - T / 2), D / 2 + .1, T * .8, 2, H - 8, 4, 12); } K.box(0, 0, W, D, H - T * .9, T * .9, m); K.box(0, 0, W, D, 0, fin * .5, m); grid(0, D / 2 + .1, W - T * 2.4, H - T * .8, T * .6, 22, 2); B.quad([-W / 2 + T, H - T * .9, D / 2 - 4], [W / 2 - T, H - T * .9, D / 2 - 4], [W / 2 - T, H - T * .9, -D / 2 + 4], [-W / 2 + T, H - T * .9, -D / 2 + 4], K.dark); return done(31.9);
      }
      case 'pa_sacrecoeur': {   // 圣心大教堂：白色石灰华，罗马-拜占庭式，蛋形大穹顶和四座小穹顶，前面大台阶和骑马像，后面方形钟楼
        const onion = (x, z, r, y, h) => revolve([[y, r], [y + h * .22, r * 1.02], [y + h * .5, r * .82], [y + h * .78, r * .4], [y + h, .1]], w, 18, x, z); K.steps(0, 44, 70, 22, 9, 6); K.box(0, -6, 52, 78, 6, 20, w); K.box(0, -8, 80, 34, 6, 20, w); K.cyl(0, -8, 13, 26, 16, w, 13, 18); colX(-9, 9, 5.2, 28, 13, 5, .55, w); revolve([[42, 12], [47, 13], [53, 11.6], [59, 7.4], [63, 2.6], [64.5, .3]], w, 22, 0, -8); K.cyl(0, -8, 2.2, 64, 7, w, 2.2, 10); onion(0, -8, 2.4, 71, 5); K.rod([0, -8, 76], [0, -8, 83], .25, g); for (const a of [-1, 1]) for (const q of [-1, 1]) { const x = a * 25, z = -8 + q * 25; K.cyl(x, z, 6, 26, 8, w, 6, 14); onion(x, z, 6, 34, 11); K.rod([x, z, 45], [x, z, 49], .15, g); } K.box(0, 32, 40, 10, 6, 17, w); arches(0, 37.2, 26, 7, 6, 12, 3); for (const s of [-1, 1]) { K.box(s * 18, 37, 4, 7, 6, 12, c('granite')); K.box(s * 18, 37, 2, 4, 18, 3, c('brown')); } K.box(0, -56, 14, 14, 0, 58, w); onion(0, -56, 7.4, 58, 12); return done(-4.5);
      }
      case 'pa_pantheon': {   // 先贤祠：希腊十字平面，22 根科林斯柱的大门廊朝西，高鼓座上一圈柱廊和灰色穹顶
        const lp = K.stone; K.box(0, 0, 100, 34, 0, 26, lp); K.box(8, 0, 40, 84, 0, 26, lp); K.box(0, 0, 102, 36, 26, 1.4, w); K.box(8, 0, 42, 86, 26, 1.4, w); K.steps(-61, 0, 20, 50, 7, 3); colZ(-58, -19, 19, 3, 22, 6, 1.25, w); colZ(-52, -19, 19, 3, 22, 6, 1.25, w); K.box(-55, 0, 16, 42, 25, 2.6, w); gable(-55, 0, 42, 16, 27.6, 8.5, w, PI / 2); K.cyl(8, 0, 17, 27.4, 5, lp, 17, 28); K.cyl(8, 0, 13.4, 32.4, 18, lp, 13.4, 28); for (let j = 0; j < 22; j++) { const a = j / 22 * TAU; K.cyl(8 + cos(a) * 16.4, sin(a) * 16.4, .8, 32.4, 16, w, .8, 8); } K.cyl(8, 0, 17.4, 48.4, 2, w, 17.4, 28); K.cyl(8, 0, 12.6, 50.4, 6, lp, 12.6, 24); K.dome(8, 0, 12.6, 12.6, 56.4, 10.5, L); K.cyl(8, 0, 2.5, 67, 6, lp, 2.5, 10); K.dome(8, 0, 2.6, 2.6, 73, 2, L); K.rod([8, 75, 0], [8, 83, 0], .3, g); return done(18.3);
      }
      case 'pa_invalides': {   // 荣军院穹顶教堂：两层立面朝南，高鼓座，镀金肋穹顶和灯亭，身后是长长的荣军院
        const lp = K.stone; K.box(0, -4, 58, 56, 0, 27, lp); K.box(0, -4, 60, 58, 27, 1.2, w); K.box(0, 26, 34, 8, 0, 36, lp); colX(-14, 14, 31, 2, 14, 6, 1, w); colX(-11, 11, 31, 17, 15, 4, .9, w); gable(0, 28, 30, 7, 36, 7, w); K.steps(0, 34, 40, 10, 5, 2); K.cyl(0, -4, 19, 28, 6, lp, 19, 32); K.cyl(0, -4, 15, 34, 20, lp, 15, 32); for (let j = 0; j < 24; j++) { const a = j / 24 * TAU; K.cyl(cos(a) * 18, -4 + sin(a) * 18, .75, 34, 18, w, .75, 8); } K.cyl(0, -4, 19.4, 52, 2.2, w, 19.4, 32); K.cyl(0, -4, 14, 54.2, 4, lp, 14, 24); K.dome(0, -4, 14, 14, 58.2, 15, g); for (let j = 0; j < 12; j++) { const a = j / 12 * TAU, P = t => [cos(a) * cos(t) * 14.15, 58.2 + sin(t) * 15.1, -4 + sin(a) * cos(t) * 14.15]; for (let k = 0; k < 6; k++) K.rod(P(k / 6 * PI / 2), P((k + 1) / 6 * PI / 2), .22, c('blue')); } K.cyl(0, -4, 3, 73, 8, g, 3, 10); K.cyl(0, -4, 1.6, 81, 8, g, 1.6, 8, .2); K.rod([0, 89, -4], [0, 96, -4], .3, g); K.box(0, -66, 136, 38, 0, 18, lp); K.taper(0, -66, 136, 38, 126, 28, 18, 5, L); K.windows(0, -66, 134, 38, 3, 12, 30, 2); return done(0);
      }
      case 'pa_grandpalais': {   // 大皇宫：世界最大铁与玻璃中殿之一，长筒形玻璃顶加十字交叉处的穹顶，第五大道式石柱廊立面和屋角铜马车
        const gl = K.cool, wh = c('steel'); shedOf(K, 1, 56, -112, 112, 15, 16, gl); shedOf(K, 1, 50, 8, 118, 13, 16, gl, -38); K.box(0, 0, 120, 230, 0, 16, st); K.box(0, 0, 122, 232, 16, 1, w); colZ(61.2, -100, 100, 1, 15, 32, .7, w); colX(-44, 44, 116, 1, 15, 14, .7, w); K.cyl(0, 0, 22, 17, 12, gl, 22, 32); K.dome(0, 0, 23, 23, 29, 11, gl); for (let j = 0; j < 16; j++) { const a = j / 16 * TAU, P = t => [cos(a) * cos(t) * 23.2, 29 + sin(t) * 11.2, sin(a) * cos(t) * 23.2]; for (let k = 0; k < 5; k++) K.rod(P(k / 5 * PI / 2), P((k + 1) / 5 * PI / 2), .2, wh); } K.cyl(0, 0, 2, 40, 4, cu, 2, 10); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.box(a * 56, q * 108, 6, 4, 17, 4, cu); K.sphere(a * 56, q * 108, 23, 2.6, 2.2, 1.6, cu); } return done(-.7);
      }
      case 'pa_garnier': {   // 加尼叶歌剧院：正面七个拱的凉廊和成对科林斯柱，身后低矮的铜绿穹顶，舞台塔是高耸的山墙，屋角金色雕像
        const lp = st; K.steps(0, 76, 70, 12, 5, 3); K.box(0, 44, 72, 40, 0, 26, lp); K.box(0, 46, 74, 42, 26, 1.4, w); arches(0, 66.2, 58, 3.2, 6, 13, 7); colX(-30, 30, 67.2, 18, 8, 8, .7, w); K.box(0, 65, 66, 4, 26, 5, lp); K.box(0, -30, 96, 92, 0, 24, lp); K.cornice(0, -30, 96, 92, 24, w); K.cyl(0, 6, 36, 24, 8, lp, 34, 28); K.dome(0, 6, 28, 28, 32, 8, cu); K.cyl(0, 6, 4, 40, 4, cu, 4, 12); K.sphere(0, 6, 45.2, 1.6, 1.4, 1.6, g); K.box(0, -36, 56, 30, 24, 16, lp); gable(0, -36, 58, 32, 40, 18, cu); K.sphere(0, -22, 57, 2.4, 1.8, 1.6, g); K.rod([0, 58, -22], [0, 66, -22], .4, g); for (const s of [-1, 1]) { K.sphere(s * 34, 66, 33.5, 2.2, 2.4, 1.6, g); K.cyl(s * 54, -6, 18, 0, 22, lp, 18, 18); K.dome(s * 54, -6, 18, 18, 22, 5, cu); } return done(-16);
      }
      case 'pa_luxembourg': {   // 卢森堡宫：托斯卡纳风格的双翼方院，中央带圆顶的南立面亭阁，青灰色孟莎屋顶
        const lp = K.stone; const wing = (x, z, W, D, h) => { K.box(x, z, W, D, 0, h, lp); K.windows(x, z, W, D, 3, h - 6, Math.round(W / 5), 3); K.taper(x, z, W + 1, D + 1, W - 5, D - 5, h, 8, L); K.cornice(x, z, W, D, h, w); }; wing(0, 36, 100, 22, 22); wing(0, -38, 100, 16, 18); for (const s of [-1, 1]) { wing(s * 42, 0, 18, 60, 22); wing(s * 54, 40, 22, 28, 28); } K.box(0, 40, 26, 30, 0, 30, lp); K.cyl(0, 40, 11, 30, 7, lp, 11, 20); colX(-8, 8, 51, 30, 7, 5, .35, w); K.dome(0, 40, 11, 11, 37, 5, L); K.cyl(0, 40, 1.4, 42, 3, lp, 1.4, 8); K.box(0, -44, 24, 16, 0, 24, lp); K.dome(0, -44, 7, 7, 24, 5, L); return done(lm.rot || 0);
      }
      case 'pa_sorbonne': {   // 索邦：圣于尔絮勒礼拜堂的石板灰穹顶和科林斯立面，身后方形大学院落与天文台塔
        const lp = K.stone; for (const q of [-1, 1]) K.box(0, q * 40, 106, 14, 0, 20, lp); for (const s of [-1, 1]) K.box(s * 48, 0, 14, 70, 0, 20, lp); K.windows(0, 0, 104, 94, 3, 14, 24, 3); K.box(0, -6, 20, 54, 0, 22, lp); K.box(0, 2, 44, 16, 0, 22, lp); colX(-9, 9, 22, 2, 16, 6, .7, w); K.box(0, 21, 22, 3, 18, 2.4, w); gable(0, 20, 22, 6, 22, 5, w); K.cyl(0, 2, 9, 24, 11, lp, 9, 16); K.dome(0, 2, 9, 9, 35, 7, L); K.cyl(0, 2, 1.8, 42, 4, lp, 1.8, 10); K.dome(0, 2, 2, 2, 46, 1.6, L); K.box(-48, -36, 12, 12, 0, 34, lp); K.dome(-48, -36, 6, 6, 34, 3, L); return done(19.9);
      }
      case 'pa_nord': {   // 巴黎北站：石砌大立面，中央巨拱加两侧拱，顶部立着 23 座城市雕像，身后铸铁玻璃站棚
        shedOf(K, 3, 44, -108, 42, 18, 10, K.cool); K.box(0, -33, 136, 150, 0, 10, K.concrete); K.box(0, 54, 184, 16, 0, 22, st); K.box(0, 54, 186, 18, 22, 1.2, w); K.box(0, 54, 62, 18, 0, 37, st); arches(0, 63.2, 46, 2, 12, 28, 3, 0, K.glass); K.box(0, 54, 64, 20, 37, 1.6, w); gable(0, 54, 54, 16, 38.6, 5, w); for (const s of [-1, 1]) { K.box(s * 74, 54, 36, 18, 0, 29, st); arches(s * 74, 63.2, 22, 2, 8, 20, 2, 0, K.glass); K.box(s * 74, 54, 38, 20, 29, 1.2, w); statues(s * 62, s * 86, 54, 30.2, 5); } statues(-26, 26, 62, 38.6, 11); return done(17);
      }
      case 'pa_est': {   // 巴黎东站：对称的长立面，两个巨大的半圆扇形窗，正中山花顶着斯特拉斯堡女神像
        shedOf(K, 2, 56, -112, 26, 20, 10, K.cool); shedOf(K, 2, 36, -112, 16, 14, 8, K.cool, 70); K.box(0, -48, 200, 130, 0, 8, K.concrete); K.box(0, 34, 202, 24, 0, 24, st); K.box(0, 34, 204, 26, 24, 1.2, w); for (const s of [-1, 1]) { win(s * 50, 46.2, 3, 32, 22, 0, K.glass); for (let j = 0; j < 9; j++) { const a = j / 8 * PI; K.rod([s * 50, 14, 46.3], [s * 50 + cos(a) * 16, 14 + sin(a) * 11, 46.3], .25, w); } arches(s * 82, 46.2, 20, 3, 4.6, 12, 3); } K.box(0, 34, 40, 26, 0, 30, st); gable(0, 34, 42, 28, 30, 8, w); K.box(0, 47.2, 16, .3, 16, 10, N ? K.lamp : K.dark); K.sphere(0, 46, 40, 1.3, 1.6, 1, w); return done(21.4);
      }
      case 'pa_austerlitz': {   // 奥斯特里茨站：石砌站头和单跨大铁棚，地铁 5 号线的高架从站棚里穿过
        shedOf(K, 1, 54, -130, 66, 22, 12, K.cool); K.box(0, -32, 60, 200, 0, 12, K.concrete); K.box(0, 78, 120, 22, 0, 22, st); K.box(0, 78, 122, 24, 22, 1.2, w); K.taper(0, 78, 120, 22, 110, 12, 23.2, 5, L); arches(0, 89.2, 92, 2, 9, 16, 5, 0, K.glass); K.box(0, 72, 24, 30, 0, 28, st); clock(K, 0, 87.2, 24, 2.6); K.taper(0, 72, 24, 30, 12, 14, 28, 8, L); K.box(0, 20, 80, 6, 18, 1.4, c('copper')); for (const x of [-34, 34]) K.box(x, 20, 3, 5, 0, 18, cu); return done(-28);
      }
      case 'pa_stlazare': {   // 圣拉扎尔站：莫奈画过的成排锯齿玻璃站棚，前面长长的石砌站房，站前一堆时钟雕塑
        for (let j = -6; j <= 6; j++) gable(j * 32, -48, 32, 170, 10, 8, j % 2 ? K.cool : K.concrete); K.box(0, -48, 420, 172, 0, 10, K.concrete); K.box(0, 50, 240, 20, 0, 24, st); K.box(0, 50, 242, 22, 24, 1.2, w); K.taper(0, 50, 240, 20, 232, 12, 25.2, 6, L); K.windows(0, 50, 238, 20, 3, 18, 44, 3); for (const s of [-1, 1]) { K.box(s * 112, 50, 30, 24, 0, 30, st); K.taper(s * 112, 50, 30, 24, 16, 12, 30, 8, L); } for (let j = 0; j < 12; j++) { const a = j * 1.1, r = .6 + j * .25; K.box(cos(a) * r, 74 + sin(a) * r, 1, .6, j * .9, 1.6, K.white); } K.box(0, 74, 8, 8, 0, .4, K.paving); return done(-19.3);
      }
      case 'pa_montparnasse': {   // 蒙帕纳斯站：1969 年的玻璃与混凝土板楼，中央 V 形“海洋门”玻璃大厅，股道上面盖着大西洋花园
        const gl = glass(52, 0x8ba0ad); for (const s of [-1, 1]) { K.box(s * 74, 40, 62, 24, 0, 28, gl); ribs(62, 24, 0, 28, 14, K.stone, s * 74, 40, .4); K.box(s * 74, 40, 64, 26, 28, 1, w); } B.loft(K.rect(0, 44, 60, 22, 0), [[-30, 34, 33], [30, 34, 33], [18, 34, 55], [-18, 34, 55]], K.glass); K.box(0, -56, 210, 150, 0, 16, K.concrete); K.box(0, -56, 200, 140, 16, .4, c('lawn')); for (let i = -4; i <= 4; i++) for (let j = -2; j <= 2; j++) if ((i + j) % 2 === 0) K.tree(i * 22, -56 + j * 26, 4.5); K.cyl(0, -56, 20, 16.4, .3, c('water'), 20, 24); return done(-138);
      }
      case 'pa_princes': {   // 王子公园体育场：一圈 50 根混凝土肋从地面斜升托起屋檐，是巴黎最有辨识度的球场
        const rx = 96, rz = 80, n = 50; K.cyl(0, 0, rx * .99, 0, .6, K.paving, rz * .99, 48); K.box(0, 0, 105, 68, .8, .25, c('lawn')); for (let k = 0; k < 8; k++) band(rx * (.64 + k * .045), rz * (.64 + k * .045), 3 + k * 2.6, rx * (.685 + k * .045), rz * (.685 + k * .045), 5.6 + k * 2.6, k % 2 ? c('red') : c('blue'), 48); for (let j = 0; j < n; j++) { const a = j / n * TAU, X0 = cos(a), Z0 = sin(a); K.rod([X0 * rx * 1.08, 0, Z0 * rz * 1.08], [X0 * rx * .98, 24, Z0 * rz * .98], 1.2, K.concrete); K.rod([X0 * rx * .98, 24, Z0 * rz * .98], [X0 * rx * .7, 30, Z0 * rz * .7], .9, K.concrete); } band(rx * 1.0, rz * 1.0, 24.4, rx * .72, rz * .72, 30.4, c('pale'), 48); return done(lm.rot || 5);
      }
      case 'pa_sdf': {   // 法兰西体育场：一片 6 公顷的椭圆飞碟形屋盖，18 根钢桅杆吊挂，中间开口
        const rx = 132, rz = 112, n = 48; K.cyl(0, 0, rx * .96, 0, .6, K.paving, rz * .96, 48); K.box(0, 0, 105, 68, .8, .25, c('lawn')); for (let k = 0; k < 9; k++) band(rx * (.54 + k * .046), rz * (.54 + k * .046), 3 + k * 3, rx * (.586 + k * .046), rz * (.586 + k * .046), 6 + k * 3, k % 3 === 2 ? K.concrete : c('blue'), 48); band(rx * .96, rz * .96, 30, rx * .96, rz * .96, 0, K.glass, 48); const ring = (r, y) => K.ring(0, 0, rx * r, rz * r, y, n); const o = ring(1.08, 42), i0 = ring(.64, 39); for (let j = 0; j < n; j++) { const q = (j + 1) % n; B.quad(o[j], o[q], i0[q], i0[j], K.cool); B.quad(o[j], o[q], [o[q][0], 42.5, o[q][2]], [o[j][0], 42.5, o[j][2]], w); } for (let j = 0; j < 18; j++) { const a = j / 18 * TAU; K.rod([cos(a) * rx * 1.02, 0, sin(a) * rz * 1.02], [cos(a) * rx * .98, 56, sin(a) * rz * .98], .7, w); K.rod([cos(a) * rx * .98, 56, sin(a) * rz * .98], [cos(a) * rx * .78, 41, sin(a) * rz * .78], .18, c('steel')); K.rod([cos(a) * rx * .98, 56, sin(a) * rz * .98], [cos(a) * rx * 1.06, 42.4, sin(a) * rz * 1.06], .18, c('steel')); } return done(lm.rot || 0);
      }
      case 'pa_cite': {   // 拉维莱特科学与工业城：钢灰色巨型方盒，南立面玻璃温室，门前水池上的镜面球“晶球”
        const s = c('silver'), gr = glass(34, 0x94a4ae); K.box(0, -6, 264, 96, 0, 34, gr); ribs(264, 96, 0, 34, 24, s, 0, -6, .7); K.box(0, -6, 268, 100, 34, 1.4, s); for (const q of [-1, 1]) K.box(q * 44, 46, 44, 22, 0, 24, K.cool); K.box(0, -6, 12, 104, 34.5, 5, K.cool); K.box(0, 92, 170, 60, 0, .4, c('water')); K.sphere(70, 92, 9.4, 18, 9, 18, s); K.cyl(70, 92, 3, 0, 1, K.concrete, 3, 12); for (let j = 0; j < 16; j++) { const a = j / 16 * TAU; K.rod([70 + cos(a) * 18.2, 9.4, 92 + sin(a) * 18.2], [70, 18.6, 92], .14, K.white); } return done(-37.2);
      }
      case 'pa_expo': {   // 凡尔赛门展览中心：一组体量不一的大厅和圆形穹顶厅，长长的玻璃入口连廊
        const s = c('silver'), W = lm.w * .78, D = lm.d * .72; K.plot(-W * .3, D * .22, W * .34, D * .42, () => { K.box(-W * .3, D * .22, W * .32, D * .4, 0, 22, K.glass); gable(-W * .3, D * .22, W * .34, D * .42, 22, 8, s, PI / 2); }); K.plot(W * .12, D * .24, W * .4, D * .38, () => { K.box(W * .12, D * .24, W * .38, D * .36, 0, 18, K.glass); K.box(W * .12, D * .24, W * .4, D * .38, 18, 2, w); }); K.plot(W * .36, -D * .2, W * .24, D * .46, () => { K.box(W * .36, -D * .2, W * .22, D * .44, 0, 20, K.glass); gable(W * .36, -D * .2, W * .23, D * .45, 20, 7, s); }); K.plot(-W * .04, -D * .22, W * .3, D * .42, () => { K.cyl(-W * .04, -D * .22, 56, 0, 18, K.glass, 56, 24); K.dome(-W * .04, -D * .22, 56, 56, 18, 12, s); }); K.plot(-W * .36, -D * .22, W * .24, D * .42, () => { K.box(-W * .36, -D * .22, W * .22, D * .4, 0, 14, K.glass); K.box(-W * .36, -D * .22, W * .23, D * .41, 14, 2, w); }); return done(null);
      }
      case 'pa_stdenis': {   // 圣但尼圣殿：法国国王墓地，西立面只剩南塔（北塔 1846 年拆除），长殿和飞扶壁
        const lp = K.stone; K.box(4, 0, 104, 22, 0, 29, lp); gable(4, 0, 20, 104, 29, 7, L, PI / 2); K.box(10, 0, 26, 48, 0, 29, lp); gable(10, 0, 22, 48, 29, 7, L); for (let j = -4; j <= 4; j++) if (Math.abs(j) !== 1 && j !== 0) for (const s of [-1, 1]) { const x = 4 + j * 11.5; K.box(x, s * 15, 2.4, 2.4, 0, 20, lp); spire(x, s * 15, 2.4, 20, 5, lp); K.rod([x, 27, s * 10.6], [x, 16, s * 15], .5, lp); } K.box(-52, 0, 8, 34, 0, 28, lp); K.box(-52, 11, 14, 14, 0, 58, lp); K.box(-52, 11, 15, 15, 58, 1, w); K.box(-52, -11, 14, 14, 0, 30, lp); const rose = new T.CircleGeometry(4.6, 24); B.add(rose, N ? K.lamp : K.dark, -56.2, 21, 0, 1, 1, 1, 0, -PI / 2); rose.dispose(); arches(-56.2, 0, 12, 1, 3, 9, 3, -PI / 2); return done(21.5);
      }
      case 'pa_tmp': {   // 蒙帕纳斯大楼：透镜形平面的黑色玻璃板楼，210 米，孤零零地立在巴黎城中
        const g0 = glass(210, 0x4c5a68), s = c('steel'), lens = []; for (let j = 0; j <= 14; j++) { const t = j / 14, x = -31 + t * 62; lens.push([x, -Math.sqrt(Math.max(0, 1 - Math.pow(x / 31, 2))) * 20 - .4]); } for (let j = 14; j >= 0; j--) { const t = j / 14, x = -31 + t * 62; lens.push([x, Math.sqrt(Math.max(0, 1 - Math.pow(x / 31, 2))) * 20 + .4]); } prism(lens, 0, 204, g0); prism(grow(lens, .9), 204, 210, s); X.perim(lens, 0, 204, 7, .3, s); K.box(0, 0, 80, 66, 0, 10, K.stone); return done(-51.2);
      }
      case 'pa_areva': {   // 阿海珐大厦（原菲亚特大厦）：深色花岗岩与暗窗的严整方格塔楼
        const g0 = glass(184, 0x5a5d62), dk = c('granite'); K.box(0, 0, 44, 33, 0, 178, g0); for (let j = -8; j <= 8; j++) for (const q of [-1, 1]) K.box(j * 2.75, q * 16.6, .9, .5, 0, 178, c('lead')); for (let j = -6; j <= 6; j++) for (const q of [-1, 1]) K.box(q * 22.1, j * 2.75, .5, .9, 0, 178, c('lead')); K.box(0, 0, 45, 34, 178, 6, dk); K.box(0, 0, 72, 56, 0, 14, K.stone); return done(-64.2);
      }
      case 'pa_total': {   // 道达尔大厦（穹顶大厦）：三翼 Y 形平面的银灰色玻璃塔
        const g0 = glass(187, 0xa6b6bf), s = c('silver'), H = 187; for (let i = 0; i < 3; i++) { const a = i / 3 * TAU - PI / 2, L0 = 44, W0 = 22, cx = cos(a) * L0 / 2, cz = sin(a) * L0 / 2; B.box(cx, 0, cz, L0, H, W0, g0, -a); B.box(cx, H, cz, L0 + 1, 1.2, W0 + 1, s, -a); } K.cyl(0, 0, 16, 0, H + 1, g0, 16, 20); K.box(0, 0, 90, 60, 0, 10, K.stone); return done(-32.6);
      }
      case 'pa_first': {   // 第一大厦：三翼圆角的玻璃塔，翻新后增高，塔顶斜切
        const g0 = glass(231, 0xb6cdda), s = c('silver'), H = 214, lobe = a => { const o = []; for (let j = 0; j < 10; j++) { const t = a - .65 + j / 9 * 1.3; o.push([cos(t) * 36, sin(t) * 36]); } return o; }, out = [...lobe(-PI / 2), [12 * cos(-PI / 6), 12 * sin(-PI / 6)], ...lobe(PI / 6), [12 * cos(PI / 2), 12 * sin(PI / 2)], ...lobe(5 * PI / 6), [12 * cos(7 * PI / 6), 12 * sin(7 * PI / 6)]]; prism(out, 0, H, g0); X.perim(out, 0, H, 7.5, .3, s); B.loft(out.map(p => [p[0], H, p[1]]), out.map(p => [p[0] * .76, H + 17 * (.5 + p[0] / 72), p[1] * .76]), g0); return done(25.4);
      }
    }
    return null;
  });

  cities.gz = city((K, X, id, lm, R) => {
    const { B, N, c, glass, done, gable, grid, win, arches, spire } = X, w = K.white, g = K.tile;
    switch (id) {
      case 'gxs': {   // 光孝寺：岭南最古的寺庙，重檐大雄宝殿，西侧八角瘗发塔，院里的菩提树
        K.box(0, 0, 150, 190, 0, .3, K.paving); hallOf(K, 0, 30, 42, 31, 11, 11, K.red, g, true); K.steps(0, 50, 34, 8, 4, 1.6); hallOf(K, 0, 100, 30, 12, 6, 6, K.red, g, false); hallOf(K, 0, -40, 34, 18, 7, 7, K.red, g, false); for (const s of [-1, 1]) { K.box(s * 52, 30, 8, 150, 0, 4.5, K.stone); K.roof(s * 52, 30, 11, 152, 4.5, 3, g, .6); } for (let j = 0; j < 4; j++) { const r = 6 - j * .9, y = 2 + j * 4.2; K.cyl(-34, -30, r, y, 3.2, K.brick, r, 8); K.B.loft(K.ring(-34, -30, r + 1.6, r + 1.6, y + 3.2, 8, PI / 8), K.ring(-34, -30, r * .8, r * .8, y + 4.2, 8, PI / 8), K.slate); } K.rod([-34, 19, -30], [-34, 22, -30], .3, K.gold); for (const [x, z, r] of [[36, -20, 9], [32, 60, 8], [-40, 74, 7]]) K.tree(x, z, r); return done(2.7);
      }
      case 'wxg': {   // 五仙观：明代后殿与高台上的“岭南第一楼”，厚重红砖台基中间一个拱门洞
        K.box(0, 0, 76, 56, 0, .3, K.paving); K.box(-14, 16, 20, 22, 0, 10, K.brick); win(-14, 27.2, 0, 7, 8); K.box(-14, 16, 14, 16, 10, 7, K.red); K.columns(-14, 16, 13, 17, 10, 6.6, 4, K.red); K.roof(-14, 16, 18, 20, 17, 5, g, 1); K.roof(-14, 16, 13, 15, 22, 4, g, 1); hallOf(K, 14, -8, 30, 16, 8, 8, K.red, g, false); hallOf(K, 14, 18, 20, 9, 5, 4.5, K.red, g, false); return done(-8);
      }
      case 'sssx': {   // 石室圣心大教堂：全花岗岩哥特式，一对 58.5 米的石尖塔（尖塔也是石头，不是屋瓦）
        const gr = c('granite'); K.box(0, -8, 30, 62, 0, 21, gr); gable(0, -8, 26, 62, 21, 8, K.slate); K.box(0, -10, 50, 16, 0, 21, gr); gable(0, -10, 50, 16, 21, 8, K.slate, PI / 2); for (let j = -3; j <= 3; j++) for (const s of [-1, 1]) { if (Math.abs(j) < 1) continue; K.box(s * 17, -8 + j * 9, 2.4, 2.4, 0, 18, gr); spire(s * 17, -8 + j * 9, 2.4, 18, 4, gr); K.rod([s * 12, 22, -8 + j * 9], [s * 17, 15, -8 + j * 9], .5, gr); } for (const s of [-1, 1]) { K.box(s * 10, 26, 11.5, 11.5, 0, 34, gr); K.cyl(s * 10, 26, 5.8, 34, 25, gr, 5.8, 8, .2); for (const a of [-1, 1]) for (const q of [-1, 1]) spire(s * 10 + a * 5, 26 + q * 5, 1.8, 33, 6, gr); } K.box(0, 26, 9, 11, 0, 25, gr); gable(0, 26, 9, 11, 25, 5, gr); const rose = new T.CircleGeometry(3.8, 24); B.add(rose, N ? K.lamp : K.dark, 0, 19, 31.8); rose.dispose(); arches(0, 31.8, 10, 1, 3, 9, 3); return done(-6.5);
      }
      case 'lsly': {   // 广州起义烈士陵园：正门、长长的中轴大道、圆形水面和高举步枪的拳头纪念碑
        const s = K.stone; K.box(0, 0, 18, 340, 0, .3, K.paving); K.steps(0, 40, 54, 44, 6, 4); K.taper(0, 40, 13, 13, 8, 8, 4, 40, s); K.box(0, 40, 5, 6, 44, 6, K.red); K.sphere(0, 40, 50.4, 3.8, 2.2, 3.2, K.red); K.rod([0, 42, 40], [-.6, 60, 39], .7, K.dark); K.rod([0, 58, 40], [-.8, 62, 39], .35, K.dark); K.box(0, 158, 44, 12, 0, 10, w); K.box(0, 158, 16, 12, 0, 13, K.red); K.box(0, 158, 16.8, 12.8, 13, 1, w); K.cyl(0, -70, 60, .3, .2, c('water'), 40, 32); for (let i = 0; i < 26; i++) { const z = -120 + i * 10; for (const q of [-1, 1]) K.tree(q * 22, z + 60, 4.5); } return done(0);
      }
      case 'gzdz': {   // 广州东站：天河中轴线北端的大体量站房，弧形玻璃大厅，长雨棚
        const g0 = glass(30, 0xa2bcc4); K.box(0, 40, 230, 80, 0, 26, g0); K.box(0, 40, 234, 84, 26, 1.4, w); for (let j = 0; j < 14; j++) { const a = j / 14 * PI, b = (j + 1) / 14 * PI, P = (t, z) => [cos(t) * 44, 27 + sin(t) * 16, z]; B.quad(P(a, 0), P(b, 0), P(b, 82), P(a, 82), K.cool); } for (const s of [-1, 1]) { K.box(s * 88, 54, 30, 52, 27, 18, g0); K.box(s * 88, 54, 32, 54, 45, 1.2, w); } K.box(0, 84, 120, 1.6, 8, 2.4, c('red')); sidePlat(K, X, 8, 24, -16, 320, 9); return done(21.8);
      }
      case 'tcity': {   // 天河城：方正的米白色大型商场，顶部玻璃中庭和招牌
        const m = c('pale'), g0 = glass(38, 0xaac5d0); K.box(0, 0, 150, 182, 0, 34, m); K.windows(0, 0, 148, 182, 4, 26, 28, 4); for (const s of [-1, 1]) K.box(s * 58, 80, 20, 26, 0, 42, g0); K.box(0, 90, 96, 2, 8, 22, g0); K.box(0, 90, 96, 2.4, 30, 3, c('red')); K.box(0, 0, 56, 130, 34, 8, K.cool); gable(0, 0, 58, 132, 42, 6, K.cool); K.box(0, 0, 152, 184, 34, 1, w); return done(3);
      }
      case 'gdmsg': {   // 广东美术馆：二沙岛上错落的白色方盒，大片玻璃入口和钢构雨棚
        K.box(-28, 8, 46, 66, 0, 16, w); K.box(28, -8, 46, 68, 0, 20, w); K.box(0, 34, 30, 28, 0, 12, K.glass); K.box(0, 0, 26, 56, 0, 24, w); K.box(0, 44, 54, 12, 13, 1, K.concrete); for (const s of [-1, 1]) K.rod([s * 22, 0, 48], [s * 22, 13, 48], .5, K.concrete); K.box(0, 6, 18, 44, 24, 4, K.glass); grid(-28, 41.2, 36, 3, 10, 12, 2); return done(-32.9);
      }
      case 'pzhz': {   // 琶洲会展中心：沿珠江展开的长条大厅，连绵起伏的白色波浪屋面
        const W = lm.w * .86, D = lm.d * .3, y = x => 22 + 6 * sin(x / W * PI * 13), n = 44; K.plot(0, 0, W, D * 1.2, () => { K.box(0, 0, W, D, 0, 20, K.glass); for (let j = 0; j < n; j++) { const a = -W / 2 + j / n * W, b = -W / 2 + (j + 1) / n * W; B.quad([a, y(a), -D * .55], [b, y(b), -D * .55], [b, y(b), D * .55], [a, y(a), D * .55], K.white); } for (let j = -8; j <= 8; j++) K.rod([j * W / 17, 0, D * .56], [j * W / 17, y(j * W / 17), D * .56], .5, K.concrete); }); return done(null);
      }
      case 'yxst': {   // 越秀山体育场：1950 年依越秀山山脚修建，北侧看台顺山坡而上，没有屋盖，南端敞开
      const rx = 104, rz = 70; K.cyl(0, 0, rx * .99, 0, .6, K.paving, rz * .99, 40); K.cyl(0, 0, rx * .66, .6, .2, c('red'), rz * .66, 32); K.box(0, 0, 100, 62, .8, .25, c('lawn')); const a0 = -PI * 1.15, a1 = PI * .15, n = 26; for (let k = 0; k < 7; k++) for (let j = 0; j < n; j++) { const a = a0 + (a1 - a0) * j / n, b = a0 + (a1 - a0) * (j + 1) / n, r0 = .68 + k * .045, y0 = 2 + k * 1.6, P = (r, t, y) => [cos(t) * rx * r, y, sin(t) * rz * r]; B.quad(P(r0, a, y0), P(r0, b, y0), P(r0 + .045, b, y0 + 1.6), P(r0 + .045, a, y0 + 1.6), k % 2 ? K.concrete : c('blue')); } for (let j = 0; j < 14; j++) { const a = -PI * .9 + j / 13 * PI * .8; K.tree(cos(a) * rx * 1.08, sin(a) * rz * 1.14, 8); } return done(10.7);
    }
    case 'gznz': {   // 广州南站：巨大的站房屋面由一排排芭蕉叶形的拱膜单元组成，两侧长雨棚
      const g0 = K.cool; bigStation(K, X, 11, 42, 300, 20, t => 12 + 6 * sin(t * PI), K.glass, g0); for (let i = -4; i <= 4; i++) for (const z of [-90, 0, 90]) K.rod([i * 42, 0, z], [i * 42, 20, z], 1.4, w); platforms(K, X, 9, 30, 260, 220, 9); platforms(K, X, 9, 30, -260, 220, 9); K.box(0, 151, 200, 1.6, 8, 3, c('red')); return done(-34);
    }
    case 'cjc': {   // 陈家祠：岭南三进三路的宗族书院，青砖灰瓦，屋脊上满是彩色陶塑
      const br = c('lead'), tile = K.slate, red = K.red, cols = [c('blue'), c('yellow'), c('green'), c('red')], hall = (x, z, W, D, h) => { K.box(x, z, W, D, 0, h, br); K.columns(x, z, W * .94, D + .8, 0, h - .3, Math.max(4, Math.round(W / 6)), red); K.roof(x, z, W + 4, D + 4, h, 5, tile, .5); const top = h + 5.2; K.box(x, z, W * .56, .8, top, 1.8, w); for (let j = -5; j <= 5; j++) K.box(x + j * W * .05, z + .45, W * .04, .25, top + .3, 1.2, cols[(j + 8) % 4]); for (const s of [-1, 1]) K.rod([x + s * W * .28, top + 1.6, z], [x + s * W * .33, top + 3, z], .35, K.gold); }; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) hall(i * 42, -j * 42, i ? 30 : 36, 16, i === 0 && j === 0 ? 9.5 : 7.5); for (const s of [-1, 1]) { K.box(s * 22, 0, 4, 120, 0, 4.5, c('granite')); K.roof(s * 22, 0, 6, 122, 4.5, 2, tile, .3); } K.box(0, 0, 124, 120, 0, .3, K.paving); return done(9.3);
    }
    case 'gzzhan': {   // 广州站：1974 年的长条形站房，中央高起并有大钟，“广州”红字，身后一排长雨棚
      const st = c('pale'); K.box(0, 60, 280, 34, 0, 16, st); K.windows(0, 60, 276, 34, 3, 10, 56, 2); K.box(0, 60, 284, 38, 16, 1.2, w); K.box(0, 60, 80, 40, 0, 28, st); grid(0, 80.2, 70, 3, 22, 14, 3); K.box(0, 60, 84, 44, 28, 1.6, w); K.box(0, 60, 22, 22, 29.6, 14, st); clock(K, 0, 71.2, 38, 4.2); K.box(0, 60, 24, 24, 43.6, 1.2, w); K.box(0, 81, 44, 1, 24, 3.4, c('red')); sidePlat(K, X, 9, 26, 34, 340, 9); return done(30);
    }
    case 'njs': {   // 农民运动讲习所旧址（番禺学宫）：红墙绿瓦的明代学宫，泮池与大成殿沿中轴排开
      K.box(0, 0, 150, 56, 0, .3, K.paving); hallOf(K, 54, 0, 16, 26, 7, 5, K.red, K.tile, false); hallOf(K, 14, 0, 18, 30, 9, 7, K.red, K.tile, false); hallOf(K, -30, 0, 22, 32, 10, 8, K.red, K.tile, true); K.cyl(34, 0, 12, .3, .15, c('water'), 8, 18); for (const s of [-1, 1]) { K.box(0, s * 24, 126, 6, 0, 5, K.stone); K.roof(0, s * 24, 128, 9, 5, 3, K.tile, .5); } return done(-5.6);
    }
  }
    return null;
  });

  cities.hz = city((K, X, id, lm, R) => { const { B, c, glass, done, ribs } = X, w = K.white; switch (id) {
    case 'hz_station': {   // 杭州站（城站）：跨线式站房，中央高大的蓝玻璃门形主楼，两翼低矮
    const g0 = glass(40, 0x8fb3c7), w = K.white; K.box(0, 20, 200, 60, 0, 20, g0); K.box(0, 20, 204, 64, 20, 1.2, w); for (const s of [-1, 1]) { K.box(s * 28, 24, 22, 40, 21, 34, g0); ribs(22, 40, 21, 55, 5, w, s * 28, 24, .4); } K.box(0, 24, 80, 40, 55, 7, w); K.box(0, 44.6, 34, .3, 24, 30, K.cool); sidePlat(K, X, 7, 24, -24, 300, 8); return done(-60.8);
    }
    case 'hz_lingyin': {   // 灵隐寺：杏黄围墙，三重檐大雄宝殿，山门前的两座石经幢，飞来峰的石灰岩山体
      const y = c('apricot'), rock = c('granite'), L = K.slate; K.box(0, 0, 150, 250, 0, .3, K.paving); for (const q of [-1, 1]) { K.box(q * 74, 0, 2.4, 248, 0, 7, y); K.box(0, q * 124, 148, 2.4, 0, 7, y); } hallOf(K, 0, 90, 44, 18, 9, 8, y, L, false); hallOf(K, 0, 40, 50, 26, 12, 10, y, L, true); K.box(0, 40, 26, 14, 24, 4, y); K.roof(0, 40, 30, 18, 28, 5, L, 1); hallOf(K, 0, -24, 38, 18, 9, 7, y, L, false); hallOf(K, 0, -84, 34, 18, 12, 8, y, L, false); for (const s of [-1, 1]) { K.cyl(s * 18, 66, 2, 0, 12, K.stone, 2, 8, 1); K.cyl(s * 18, 66, 2.6, 12, .6, K.stone, 2.6, 8); K.cyl(s * 18, 66, 1, 12.6, 3, K.stone, 1, 8, .2); } for (const [x, z, r] of [[-110, 80, 28], [-120, 40, 22], [-100, 118, 20], [-126, 110, 16]]) K.sphere(x, z, r * .4, r, r * .55, r, rock); for (let j = 0; j < 8; j++) K.tree(58, -100 + j * 28, 8); return done(0);
    }
    case 'hz_east': {   // 杭州东站：横跨股道的玻璃大厅，顶上一条波浪形金属长屋面，两侧长雨棚
      const s = c('silver'), L = 340, Y = x => 34 + 12 * sin((x + 170) / 340 * PI) + 3 * sin(x / 24), n = 34; K.box(0, 0, L, 150, 0, 26, K.glass); for (let j = 0; j < n; j++) { const a = -L / 2 + j / n * L, b = a + L / n; B.quad([a, Y(a), -84], [b, Y(b), -84], [b, Y(b), 84], [a, Y(a), 84], j % 2 ? s : w); for (const z of [-84, 84]) K.rod([a, Y(a), z], [b, Y(b), z], .4, w); } for (let j = -5; j <= 5; j++) for (const z of [-60, 60]) K.rod([j * 30, 0, z], [j * 30, 40, z], 1, w); platforms(K, X, 9, 34, 200, 160, 9); platforms(K, X, 9, 34, -200, 160, 9); return done(-35.7);
    }
  } return null; });

  cities.wh = city((K, X, id, lm, R) => { const { B, c, glass, done, ribs, win } = X, w = K.white; switch (id) {
    case 'wh_guiyuan': {   // 归元寺：黄墙灰瓦的禅寺，大雄宝殿、藏经阁与罗汉堂，院中放生池
      const y = c('apricot'); K.box(0, 0, 160, 160, 0, .3, K.paving); for (const q of [-1, 1]) { K.box(0, q * 78, 158, 2.4, 0, 6, y); K.box(q * 78, 0, 2.4, 158, 0, 6, y); } K.box(0, 78, 24, 5, 0, 9, y); K.roof(0, 78, 30, 8, 9, 3.5, K.slate); win(0, 80.6, 0, 6, 7); hallOf(K, 0, 12, 40, 22, 10, 10, y, K.slate, true); hallOf(K, 0, 46, 26, 12, 7, 6, y, K.slate, false); hallOf(K, 0, -44, 30, 20, 16, 8, K.red, K.slate, true); hallOf(K, -50, -6, 28, 34, 6, 6, y, K.slate, false); K.cyl(44, 28, 20, .3, .15, c('water'), 16, 24); for (const [x, z] of [[44, -30], [-44, 50], [62, 62]]) K.tree(x, z, 8); return done(-19.7);
    }
    case 'wh_wuchang': {   // 武昌站：2009 年改建，取楚文化意象，凤翼般的双峰金属屋面和玻璃大厅
      const s = c('silver'), W = 180, y = x => 26 + 16 * Math.pow(cos(x / W * PI * 1.2), 2) * (1 - Math.pow(x / W, 2)), n = 28; K.box(0, 30, 280, 70, 0, 22, K.glass); K.box(0, 30, 284, 74, 22, 1, K.white); for (let j = 0; j < n; j++) { const a = -160 + j / n * 320, b = -160 + (j + 1) / n * 320; B.quad([a, y(a), -12], [b, y(b), -12], [b, y(b), 72], [a, y(a), 72], s); K.rod([a, y(a) + .2, 72], [b, y(b) + .2, 72], .4, K.white); } K.box(0, 66, 40, 1.4, 8, 2.4, K.red); sidePlat(K, X, 8, 26, -24, 340, 9); return done(-57.8);
    }
    case 'wh_sports': {   // 武汉体育中心：白色马鞍形挑篷盖住看台，中间田径场
      const rx = 118, rz = 96; bowlOf(K, X, rx, rz, 26, c('blue'), true); const n = 48, h = (t) => 30 + 10 * Math.pow(cos(t), 2); for (let j = 0; j < n; j++) { const a = j / n * TAU, b = (j + 1) / n * TAU, P = (r, t, y) => [cos(t) * rx * r, y, sin(t) * rz * r]; B.quad(P(1.04, a, h(a)), P(1.04, b, h(b)), P(.76, b, 26), P(.76, a, 26), K.white); if (j % 2 === 0) K.rod(P(1.04, a, h(a)), P(1, a, 0), .5, K.concrete); } return done(0);
    }
    case 'wh_expo': {   // 武汉国际博览中心：汉江边的大型展馆，曲线屋面和中央高起的主入口
      const s = c('silver'), W = lm.w * .78, D = lm.d * .62, y = x => 20 + 4 * sin(x / 40); K.plot(0, 0, W, D, () => { K.box(0, 0, W, D, 0, 18, K.glass); for (let j = 0; j < 24; j++) { const a = -W / 2 + j / 24 * W, b = a + W / 24; B.quad([a, y(a), -D / 2 - 2], [b, y(b), -D / 2 - 2], [b, y(b), D / 2 + 2], [a, y(a), D / 2 + 2], j % 2 ? s : K.white); } K.box(0, D / 2, 90, 26, 0, 30, K.glass); K.box(0, D / 2, 94, 30, 30, 2, K.white); }); return done(null);
    }
    case 'wh_minsheng': {   // 民生银行大厦：四段收分的方塔，顶部四坡收成尖顶
      const g0 = glass(331, 0xb1c7d1), s = K.white; K.box(0, 0, 76, 58, 0, 14, K.stone); for (const [lo, hi, W, D] of [[14, 180, 58, 42], [180, 256, 50, 37], [256, 298, 40, 31]]) { K.box(0, 0, W, D, lo, hi - lo, g0); ribs(W, D, lo, hi, Math.round(W / 4.5), s, 0, 0, .35); K.box(0, 0, W + 1, D + 1, hi - 1, 1, s); } K.taper(0, 0, 40, 31, 4, 3, 298, 26, g0); K.rod([0, 324, 0], [0, 331, 0], .7, s); return done(70.6);
    }
    case 'wh_qingchuan': {   // 晴川阁：龟山脚下临江的重檐阁楼，朱红柱子、绿琉璃瓦，石砌高台
      const g = K.tile, r = K.red; K.box(0, 0, 40, 30, 0, 4, c('granite')); K.steps(0, 18, 18, 6, 4, 4); K.box(0, 0, 24, 18, 4, 9, r); K.columns(0, 0, 25, 19, 4, 8.6, 6, r); K.roof(0, 0, 32, 26, 13, 4, g, 1); K.box(0, 0, 18, 13, 16, 6, r); K.columns(0, 0, 19, 14, 16, 5.6, 4, r); K.roof(0, 0, 25, 20, 22, 6, g, 1.2); for (const s of [-1, 1]) K.tree(s * 26, -10, 6); return done(13.5);
    }
    case 'wh_station': {   // 武汉站：取黄鹤展翅的意象，中间高、两翼渐低的九道拱形屋面，下面是通透的玻璃大厅
      bigStation(K, X, 9, 54, 280, 22, t => 12 + 30 * Math.pow(sin(t * PI), 2), K.glass, K.cool); for (let j = -3; j <= 3; j++) K.rod([j * 54, 0, 141], [j * 54, 22, 141], 1.4, w); platforms(K, X, 9, 32, 250, 200, 9); platforms(K, X, 9, 32, -250, 200, 9); return done(-17);
    }
    case 'wh_hankou': {   // 汉口站：长条形站房，正中重檐绿瓦大屋顶与钟楼
      const st = K.stone; K.box(0, 60, 260, 34, 0, 18, st); K.windows(0, 60, 256, 34, 3, 12, 52, 2); K.box(0, 60, 264, 38, 18, 1.2, w); K.box(0, 60, 66, 40, 0, 28, st); K.roof(0, 60, 80, 54, 28, 8, K.tile, 2); K.box(0, 60, 40, 24, 35, 8, st); K.roof(0, 60, 54, 38, 43, 9, K.tile, 2); clock(K, 0, 72.2, 38.5, 3.4); sidePlat(K, X, 7, 28, 34, 320, 9); return done(-13);
    }
  } return null; });

  cities.hk = city((K, X, id, lm, R) => { const { B, c, done } = X, w = K.white; switch (id) {
    case 'hk_stad': {   // 香港大球场：东西两侧巨大的白色拱形膜结构屋盖，南北敞开
      const rx = 104, rz = 80; bowlOf(K, X, rx, rz, 22, c('red'), false); for (const s of [-1, 1]) { const n = 18, P = (u, v) => { const x = -rx * .88 + u / n * rx * 1.76, t = u / n * PI, z = s * (rz * .56 + v * rz * .56), y = 22 + sin(t) * (18 + 12 * (1 - v)); return [x, y, z]; }; for (let u = 0; u < n; u++) for (let v = 0; v < 4; v++) { B.quad(P(u, v / 4), P(u + 1, v / 4), P(u + 1, (v + 1) / 4), P(u, (v + 1) / 4), w); } for (let u = 0; u < n; u++) K.rod(P(u, 0), P(u + 1, 0), .7, w); for (let u = 0; u <= n; u += 3) K.rod(P(u, 0), P(u, 1), .3, c('steel')); } return done(0);
    }
    case 'hk_hhs': {   // 红磡站：香港岛隧道口旁的宽大混凝土站厅，上盖平台，下方是东铁线站台雨棚
      K.box(0, 34, 200, 76, 0, 18, K.concrete); K.box(0, 34, 206, 82, 18, 2, K.white); K.box(0, 74, 200, .4, 3, 13, K.glass); for (let j = -9; j <= 9; j++) K.box(j * 10.5, 72.6, 1.4, 3, 0, 18, K.white); K.box(-40, 30, 64, 40, 20, 12, K.glass); K.box(-40, 30, 66, 42, 32, 1, K.white); for (let j = -3; j <= 3; j++) { K.box(j * 32, -90, 22, 170, 8, 1, K.concrete); X.colZ(j * 32, -10, -170, 0, 8, 4, .5, K.concrete); } return done(5.2);
    }
    case 'hk_op': {   // 海洋公园：跨山缆车、72 米高的海洋天地塔、大水族馆圆顶
      K.cyl(-90, 60, 46, .3, 8, K.glass, 40, 24); K.dome(-90, 60, 46, 40, 8, 9, K.cool); K.cyl(0, -30, 4, 0, 72, K.white, 4, 12, 3); K.cyl(0, -30, 12, 44, 5, K.cool, 12, 16); K.cyl(0, -30, 13, 49, 1, K.white, 13, 16); K.rod([0, 72, -30], [0, 76, -30], .2, K.white); K.cyl(120, 90, 30, 0, 2, K.paving, 30, 20); K.cyl(120, 90, 24, 2, .3, c('water'), 24, 20); const col = [c('red'), c('yellow'), c('blue')]; const pts = [[-200, -140, 8], [-130, -80, 30], [-60, -20, 38], [20, 60, 28], [120, 150, 20]]; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1]; K.rod([a[0], a[2], a[1]], [b[0], b[2], b[1]], .25, c('steel')); K.rod([a[0], a[2] * 0 + a[1] * 0 + a[2], a[1] + 4], [b[0], b[2], b[1] + 4], .2, c('steel')); K.rod([a[0], 0, a[1]], [a[0], a[2], a[1]], .6, K.concrete); for (let t = 1; t < 4; t++) { const u = t / 4, x = a[0] + (b[0] - a[0]) * u, y = a[2] + (b[2] - a[2]) * u, z = a[1] + (b[1] - a[1]) * u; K.box(x, z, 3, 3, y - 3.2, 3, col[(i + t) % 3]); } } const co = t => [120 + cos(t * 3) * 34, 8 + 8 * sin(t * 5) + 8, -60 + sin(t * 2) * 34]; for (let j = 0; j < 40; j++) { K.rod(co(j / 40 * TAU), co((j + 1) / 40 * TAU), .6, c('orange')); if (j % 4 === 0) { const q = co(j / 40 * TAU); K.rod(q, [q[0], 0, q[2]], .3, K.concrete); } } return done(-21);
    }
  } return null; });

  cities.tp = city((K, X, id, lm, R) => { const { B, c, glass, done, chamfer, loft, ribs, colX } = X, w = K.white; const ridge = (x, z, W, y) => { const g = K.gold; K.rod([x - W * .28, y, z], [x + W * .28, y, z], .45, g); for (const s of [-1, 1]) K.rod([x + s * W * .28, y, z], [x + s * W * .44, y + 2.6, z], .38, g); K.sphere(x, z, y + 1, 1, 1, 1, g); }; switch (id) {
    case 'tp_twtc': {   // 台北世贸一馆：宽大的石材与玻璃展馆，长列竖向壁柱和多层雨檐
      const s = K.stone, W = lm.w * .72, D = lm.d * .68; K.plot(0, 0, W, D, () => { K.box(0, 0, W, D, 0, 26, s); for (let j = -9; j <= 9; j++) for (const q of [-1, 1]) K.box(j * W / 19, q * (D / 2 + .3), 2.4, 1, 0, 26, w); K.box(0, D / 2 + 1, W * .96, .3, 3, 18, K.glass); K.box(0, 0, W + 4, D + 4, 26, 2, w); K.box(0, D / 2 + 6, W * .52, 12, 9, 1.2, w); }); return done(null);
    }
    case 'tp_banqiao': {   // 板桥车站：25 层的双板塔车站大楼，正中玻璃大门，下面是宽大的裙楼
      const g0 = glass(117, 0xc0cdd2); K.box(0, 0, 199, 121, 0, 24, g0); K.box(0, 0, 203, 125, 24, 1.2, w); for (const s of [-1, 1]) { K.box(s * 36, 0, 40, 58, 25, 90, g0); ribs(40, 58, 25, 115, 9, w, s * 36, 0, .4); K.box(s * 36, 0, 41, 59, 115, 2, w); } K.box(0, 0, 32, 58, 25, 62, K.cool); K.box(0, 0, 34, 60, 87, 2, w); K.box(0, 60.6, 54, .3, 2, 20, K.cool); return done(-51.5);
    }
    case 'tp_nangang': {   // 南港展览馆：玻璃大厅配整片白色翼形雨棚
      const W = 200, D = 170; K.plot(0, 0, 220, 190, () => { K.box(0, 0, W, D, 0, 26, K.glass); K.box(0, 0, W + 2, D + 2, 26, 1, w); for (let j = 0; j < 12; j++) { const a = -W / 2 + j / 12 * W, b = a + W / 12; B.quad([a, 27, -D / 2], [b, 27, -D / 2], [b, 34 + 4 * sin(j), D / 2], [a, 34 + 4 * sin(j), D / 2], j % 2 ? w : c('silver')); } B.quad([-W / 2, 16, D / 2 + 26], [W / 2, 16, D / 2 + 26], [W / 2, 26, D / 2], [-W / 2, 26, D / 2], w); for (let j = -5; j <= 5; j++) K.rod([j * 18, 0, D / 2 + 24], [j * 18, 16, D / 2 + 24], .6, K.concrete); }); return done(3.7);
    }
    case 'tp_skm': {   // 新光人寿保险摩天大楼：金褐色玻璃塔，上部斜切的台阶形塔顶
      const g0 = glass(245, 0xb79a6c), s = c('lime'); K.box(0, 0, 80, 62, 0, 18, s); K.box(0, 0, 56, 56, 18, 190, g0); ribs(56, 56, 18, 208, 14, s, 0, 0, .35); loft(chamfer(56, 56, 4), 208, chamfer(30, 30, 3), 232, g0); K.box(0, 0, 26, 26, 232, 13, s); return done(0);
    }
    case 'tp_longshan': {   // 艋舺龙山寺：三进回字形的闽南式庙宇，三川殿的燕尾脊与龙柱，正殿八角重檐，左右钟鼓楼
      const r = K.red, L = K.slate, g = K.gold; K.box(0, 0, 76, 90, 0, .3, K.paving); K.box(0, 34, 44, 12, 0, 7, r); K.columns(0, 34, 42, 13, 0, 6.6, 8, c('granite')); K.roof(0, 34, 50, 18, 7, 6, L, 1.6); ridge(0, 34, 50, 13.2); K.cyl(0, 2, 16, 0, 9, r, 16, 8); colX(-12, 12, 18, 0, 8.6, 6, .55, c('granite')); K.octRoof(0, 2, 20, 9, 5, L, 8); K.cyl(0, 2, 11, 12, 3, r, 11, 8); K.octRoof(0, 2, 15, 15, 6, L, 8); K.sphere(0, 2, 21.4, 1.3, 1.3, 1.3, g); K.box(0, -34, 50, 12, 0, 7, r); K.roof(0, -34, 56, 18, 7, 6, L, 1.6); ridge(0, -34, 56, 13.2); for (const s of [-1, 1]) { K.box(s * 30, 0, 6, 76, 0, 5.5, r); K.roof(s * 30, 0, 9, 78, 5.5, 3, L, .6); K.cyl(s * 26, 22, 4, 0, 13, r, 4, 6); K.octRoof(s * 26, 22, 6, 13, 3.6, L, 6); K.sphere(s * 26, 22, 17, .7, .7, .7, g); } return done(-4.9);
    }
    case 'tp_stadium': {   // 台北田径场：露天田径场，西侧有顶的主看台，其余三面是混凝土看台
      const rx = 112, rz = 130; bowlOf(K, X, rx, rz, 18, c('green'), true); B.quad([-rx * 1.03, 26, -70], [-rx * 1.03, 26, 70], [-rx * .72, 22, 70], [-rx * .72, 22, -70], w); for (let j = -3; j <= 3; j++) K.rod([-rx * 1.0, 0, j * 22], [-rx * 1.03, 26, j * 22], .6, K.concrete); for (const a of [-1, 1]) for (const q of [-1, 1]) K.rod([a * rx * .8, 0, q * rz * .8], [a * rx * .8, 40, q * rz * .8], .5, c('steel')); return done(.5);
    }
    case 'tp_xingtian': {   // 行天宫：一殿两廊的庙宇，朱红柱、绿琉璃屋面，前面开阔的石埕
      const r = K.red, gr = K.tile; K.box(0, 8, 76, 96, 0, .3, K.paving); K.box(0, 40, 40, 8, 0, 8, r); K.roof(0, 40, 46, 13, 8, 5, gr, 1.4); ridge(0, 40, 46, 13.2); K.box(0, -16, 40, 26, 0, 10, r); K.columns(0, -16, 38, 27, 0, 9.6, 8, c('granite')); K.roof(0, -16, 48, 34, 10, 7, gr, 1.6); ridge(0, -16, 48, 17.2); for (const s of [-1, 1]) { K.box(s * 30, 8, 7, 70, 0, 5, r); K.roof(s * 30, 8, 10, 72, 5, 3, gr, .6); } K.box(0, 22, 3, 3, 0, 3, c('granite')); K.cyl(0, 22, 1.8, 3, 2, K.dark, 1.8, 8, 2.4); return done(1.3);
    }
  } return null; });

  cities.sh = city((K, X, id, lm, R) => { const { B, c, glass, done, chamfer, loft, ribs, colZ, gable, grid } = X, w = K.white; switch (id) {
    case 'sh_jade': {   // 玉佛寺：杏黄围墙和宋式殿堂，天王殿、大雄宝殿与玉佛楼沿中轴排开
      const y = c('apricot'); K.box(0, 0, 130, 160, 0, .3, K.paving); for (const q of [-1, 1]) { K.box(0, q * 80, 128, 2.4, 0, 7, y); K.box(q * 64, 0, 2.4, 160, 0, 7, y); } K.box(0, 80, 26, 5, 0, 10, y); K.roof(0, 80, 32, 8, 10, 4, K.slate); hallOf(K, 0, 50, 34, 14, 8, 7, y, K.slate, false); hallOf(K, 0, 6, 42, 24, 11, 11, y, K.slate, true); hallOf(K, 0, -44, 36, 22, 14, 9, K.red, K.slate, true); for (const s of [-1, 1]) { K.box(s * 46, 6, 14, 90, 0, 6, y); K.roof(s * 46, 6, 18, 92, 6, 4, K.slate); } return done(-19.1);
    }
    case 'sh_station': {   // 上海站：1987 年的跨线式站房，长长的横向体量，中央竖向高窗和大字招牌
      const g0 = glass(30, 0xb6c4c6), st = K.stone; K.box(0, 24, 240, 52, 0, 20, st); K.box(0, 24, 244, 56, 20, 1.2, w); grid(0, 50.2, 220, 3, 14, 44, 2); K.box(0, 24, 92, 58, 0, 34, g0); ribs(92, 58, 0, 34, 16, w, 0, 24, .6); K.box(0, 24, 96, 62, 34, 2, w); K.box(0, 53.6, 60, .6, 26, 5, c('red')); for (let j = -5; j <= 5; j++) { K.box(j * 26, -70, 20, 140, 8, 1, K.concrete); colZ(j * 26, -4, -130, 0, 8, 4, .5, K.concrete); } return done(-65.7);
    }
    case 'sh_stadium': {   // 上海体育场（八万人）：马鞍形的白色膜结构挑篷，57 根径向悬挑梁，南北高、东西低
      const rx = 130, rz = 112, n = 57; bowlOf(K, X, rx, rz, 28, c('red'), true); const h = t => 34 + 16 * Math.pow(sin(t), 2); for (let j = 0; j < n; j++) { const a = j / n * TAU, b = (j + 1) / n * TAU, P = (r, t, y) => [cos(t) * rx * r, y, sin(t) * rz * r]; B.quad(P(1.03, a, h(a)), P(1.03, b, h(b)), P(.68, b, h(b) - 7), P(.68, a, h(a) - 7), j % 2 ? w : K.cool); K.rod(P(1.03, a, h(a) + .3), P(.68, a, h(a) - 6.7), .6, c('steel')); K.rod(P(1.03, a, 0), P(1.03, a, h(a)), .6, K.concrete); } return done(0);
    }
    case 'sh_hongkou': {   // 虹口足球场：国内第一座专业足球场，圆角矩形看台，四角高桅杆斜拉住白色屋盖
      const W = 92, D = 74; K.box(0, 0, 105, 68, .8, .25, c('lawn')); const out = chamfer(W * 2, D * 2, 22); for (let k = 0; k < 7; k++) { const u = .62 + k * .054; loft(chamfer(W * 2 * u, D * 2 * u, 22 * u), 3 + k * 3.6, chamfer(W * 2 * (u + .054), D * 2 * (u + .054), 22 * (u + .054)), 6.6 + k * 3.6, k % 2 ? K.concrete : c('blue'), false); } loft(out, 0, out, 28, K.concrete, false); const inn = chamfer(W * 2 * .78, D * 2 * .78, 17); for (let j = 0; j < 8; j++) { const q = (j + 1) % 8; B.quad([out[j][0], 30, out[j][1]], [out[q][0], 30, out[q][1]], [inn[q][0], 36, inn[q][1]], [inn[j][0], 36, inn[j][1]], w); } for (const a of [-1, 1]) for (const q of [-1, 1]) { const x = a * (W - 10), z = q * (D - 8); K.rod([x * 1.08, 0, z * 1.08], [x * 1.04, 70, z * 1.04], 1.3, w); for (const t of [[.8, .55], [.55, .85], [.9, .3]]) K.rod([x * 1.04, 70, z * 1.04], [x * t[0], 36, z * t[1]], .2, c('steel')); } return done(0);
    }
    case 'sh_sniec': {   // 上海新国际博览中心：十几座相同的大厅排成 U 形，折板屋面，入口是大片斜屋盖
      const s = c('silver'), W = lm.w * .82, D = lm.d * .78; for (const q of [-1, 1]) for (let j = 0; j < 7; j++) { const x = -W * .42 + j * W * .14, z = q * D * .34; K.plot(x, z, W * .13, D * .3, () => { K.box(x, z, W * .12, D * .28, 0, 14, K.glass); for (let i = 0; i < 4; i++) gable(x - W * .045 + i * W * .03, z, W * .03, D * .29, 14, 4, s); }); } K.plot(W * .44, 0, W * .12, D * .36, () => { K.box(W * .44, 0, W * .1, D * .34, 0, 16, K.glass); gable(W * .44, 0, W * .1, D * .34, 16, 6, s); }); K.plot(-W * .44, 0, W * .12, D * .32, () => { B.loft(K.rect(-W * .44, 0, W * .1, D * .3, 18), [[-W * .49, 28, -D * .15], [-W * .39, 18, -D * .15], [-W * .39, 18, D * .15], [-W * .49, 28, D * .15]], w); K.box(-W * .44, 0, W * .09, D * .28, 0, 18, K.glass); }); return done(null);
    }
    case 'sh_south': {   // 上海南站：世界首座大型圆形站房，270 米直径的扁平屋盖，放射状梁和中央采光环
      const R0 = 132, n = 36; K.cyl(0, 0, 118, 0, 16, K.glass, 118, 64); for (let j = 0; j < 18; j++) { const a = j / 18 * TAU; K.rod([cos(a) * 108, 0, sin(a) * 108], [cos(a) * 116, 16, sin(a) * 116], 1.3, K.white); K.rod([cos(a) * 124, 0, sin(a) * 124], [cos(a) * 116, 16, sin(a) * 116], 1.3, K.white); } const y = r => 17 + 11 * (1 - Math.pow(r / R0, 2)); for (let k = 0; k < 6; k++) { const a0 = 28 + k * 17.4, a1 = a0 + 17.4; for (let j = 0; j < n; j++) { const t = j / n * TAU, u = (j + 1) / n * TAU, P = (r, q) => [cos(q) * r, y(r), sin(q) * r]; B.quad(P(a0, t), P(a0, u), P(a1, u), P(a1, t), j % 3 ? w : K.cool); } } for (let j = 0; j < n; j++) { const t = j / n * TAU; K.rod([cos(t) * 28, y(28) + .3, sin(t) * 28], [cos(t) * R0, y(R0) + .3, sin(t) * R0], .35, c('steel')); } K.cyl(0, 0, 28, y(28), 2, K.cool, 28, 32); K.dome(0, 0, 28, 28, y(28) + 2, 3, K.cool); return done(0);
    }
    case 'sh_jingan': {   // 静安寺：闹市中的金顶古寺，石砌殿堂和一座金色的宝塔
      const st = c('pale'), g = c('gold'); K.box(0, 0, 130, 100, 0, .3, K.paving); for (const q of [-1, 1]) { K.box(0, q * 49, 128, 2.2, 0, 8, st); K.box(q * 64, 0, 2.2, 100, 0, 8, st); } hallOf(K, 0, 30, 36, 12, 8, 7, st, g, false); hallOf(K, 0, -6, 40, 22, 11, 10, st, g, true); hallOf(K, -46, -14, 22, 16, 7, 6, st, g, false); hallOf(K, 46, 20, 22, 16, 7, 6, st, g, false); const x = 42, z = -30; K.cyl(x, z, 11, 0, 8, st, 11, 8); for (let j = 0; j < 7; j++) { const r = 8.5 - j * .9, y = 8 + j * 6.4; K.cyl(x, z, r, y, 4.6, g, r, 8); K.B.loft(K.ring(x, z, r + 2.2, r + 2.2, y + 4.6, 8, PI / 8), K.ring(x, z, r * .85, r * .85, y + 6.4, 8, PI / 8), g); } K.cyl(x, z, 1.2, 53, 10, g, 1.2, 8, .15); return done(-28.3);
    }
    case 'sh_hqstation': {   // 虹桥站：横跨股道的低矮巨型站房，平直的长屋面和成排采光带，两侧长雨棚
      const s = c('silver'); K.box(0, 0, 420, 160, 0, 24, K.glass); ribs(420, 160, 0, 24, 44, w, 0, 0, .45); K.box(0, 0, 432, 172, 24, 2.4, s); for (let j = -5; j <= 5; j++) { K.box(j * 36, 0, 12, 150, 26.4, 2.4, K.cool); K.rod([j * 36 - 6, 28.9, 0], [j * 36 + 6, 28.9, 0], .2, w); } K.box(0, 87, 90, 1, 14, 3, c('red')); platforms(K, X, 12, 30, 190, 180, 9); platforms(K, X, 12, 30, -190, 180, 9); return done(-2.6);
    }
  } return null; });

  cities.bj = city((K, X, id, lm, R) => { const { B, c, done, gable, band, colZ, arches } = X, w = K.white, gold = c('gold'), red = c('red'); switch (id) {
    case 'bj_yonghe': {   // 雍和宫：南北 400 米的中轴线，黄瓦红墙的层层殿宇，最北端三层的万福阁和两侧飞廊
      K.box(0, 0, 90, lm.d * .9, 0, .3, K.paving); const H = lm.d * .44; K.box(0, H - 6, 20, 2, 0, 10, red); K.roof(0, H - 6, 24, 4, 10, 2.6, gold, .5); for (const [z, W, D, h, rh, dbl] of [[H - 50, 30, 13, 7, 6, 0], [H - 110, 34, 16, 8, 7, 0], [H - 180, 36, 20, 10, 8, 1], [H - 250, 34, 16, 8, 6, 0], [H - 310, 36, 18, 10, 7, 0]]) { hallOf(K, 0, z, W, D, h, rh, red, gold, !!dbl); for (const s of [-1, 1]) { K.box(s * 34, z, 16, D + 8, 0, 5.5, red); K.roof(s * 34, z, 20, D + 12, 5.5, 3, K.slate); } } const z = -H + 12; K.box(0, z, 30, 22, 0, 26, red); K.roof(0, z, 36, 28, 26, 5, gold, 1); K.box(0, z, 24, 16, 31, 6, red); K.roof(0, z, 30, 22, 37, 5, gold, 1); K.box(0, z, 18, 12, 42, 5, red); K.roof(0, z, 24, 18, 47, 6, gold, 1); for (const s of [-1, 1]) { K.box(s * 34, z, 14, 14, 0, 18, red); K.roof(s * 34, z, 19, 19, 18, 5, gold, 1); K.box(s * 22, z, 12, 3, 16, 2, red); K.roof(s * 22, z, 14, 5, 18, 2, gold, .4); } for (const s of [-1, 1]) for (let j = 0; j < 5; j++) K.tree(s * 28, H - 30 - j * 64, 5.5); return done(0);
    }
    case 'bj_north': {   // 北京北站：1905 年京张铁路的西洋式站房与钟楼（西直门），身后 2009 年改建的长雨棚
      const br = c('tan'), st = K.stone; K.box(0, 44, 66, 18, 0, 14, br); K.box(0, 44, 68, 20, 14, .8, st); K.taper(0, 44, 66, 18, 58, 10, 14.8, 5, K.slate); arches(0, 53.2, 54, 2, 4.4, 9, 7); K.box(-22, 46, 14, 14, 0, 30, br); K.box(-22, 46, 15, 15, 30, .8, st); clock(K, -22, 53.2, 25, 2.6); K.taper(-22, 46, 14, 14, 3, 3, 30.8, 8, K.slate); for (let j = -5; j <= 5; j++) { K.box(j * 20, -50, 15, 170, 8, 1, K.concrete); colZ(j * 20, 26, -130, 0, 8, 5, .5, K.concrete); } return done(-13);
    }
    case 'bj_gti': {   // 北京工人体育场：1959 年十大建筑，2022 年按原貌重建，一圈清水混凝土柱廊的椭圆外墙，新增金属挑篷
      const rx = 124, rz = 100; K.cyl(0, 0, rx * .99, 0, .6, K.paving, rz * .99, 48); K.box(0, 0, 105, 68, .8, .25, c('lawn')); for (let k = 0; k < 8; k++) band(rx * (.62 + k * .045), rz * (.62 + k * .045), 3 + k * 2.8, rx * (.665 + k * .045), rz * (.665 + k * .045), 5.8 + k * 2.8, k % 2 ? K.concrete : red, 48); band(rx, rz, 26, rx, rz, 0, K.stone, 56); for (let j = 0; j < 72; j++) { const a = j / 72 * TAU; K.box(cos(a) * rx * 1.01, sin(a) * rz * 1.01, 2.4, 2.4, 0, 26, c('pale')); } band(rx * 1.03, rz * 1.03, 26, rx * 1.03, rz * 1.03, 28, c('pale'), 56); band(rx * 1.02, rz * 1.02, 30, rx * .74, rz * .74, 34, c('silver'), 56); return done(lm.rot || 0);
    }
    case 'bj_cnc': {   // 国家会议中心：南北长近 400 米的白色板楼，层层错动的波浪形立面
      const W = lm.w * .96, D = lm.d * .86; K.plot(0, 0, W, D, () => { for (let k = 0; k < 7; k++) { const y = k * 6.4, off = sin(k * 1.1) * 5; K.box(off, 0, W - 14 + off, D - k * 2, y, 6, K.glass); K.box(off, 0, W - 12 + off, D - k * 2 + 2, y + 5.6, .8, w); } K.box(0, 0, W - 10, D - 12, 44.8, 2, w); }); return done(87.7 - 90);
    }
    case 'bj_universal': {   // 北京环球度假区：入口地球仪、霍格沃茨城堡、变形金刚基地、侏罗纪与功夫熊猫园区
      const wd = lm.w * .4, dd = lm.d * .4, stone = K.stone, L = K.slate; K.cyl(0, dd * .78, 18, 0, 4, K.concrete, 18, 16); K.sphere(0, dd * .78, 13, 11, 8.5, 11, c('blue')); const ring = new T.TorusGeometry(17, .5, 4, 30); B.add(ring, c('silver'), 0, 13, dd * .78, 1, .5, 1, PI / 2.4); ring.dispose(); K.box(0, dd * .55, 30, 90, 0, .3, K.paving); const ctl = (x, z, W, h) => { K.box(x, z, W, W, 0, h, stone); K.taper(x, z, W + 1, W + 1, .4, .4, h, W * 1.4, L); }; for (const [x, z, W, h] of [[-wd * .4, -dd * .1, 15, 40], [-wd * .4 + 26, -dd * .1 + 14, 11, 30], [-wd * .4 - 22, -dd * .1 + 16, 10, 26], [-wd * .4 + 6, -dd * .1 - 24, 13, 34], [-wd * .4 - 26, -dd * .1 - 14, 9, 24]]) ctl(x, z, W, h); K.box(-wd * .4, -dd * .1, 58, 40, 0, 16, stone); gable(-wd * .4, -dd * .1, 30, 40, 16, 10, L); K.box(wd * .45, dd * .1, 86, 56, 0, 18, c('steel')); K.box(wd * .45, dd * .1, 60, 30, 18, 12, c('blue')); K.taper(-wd * .05, -dd * .7, 80, 60, 40, 30, 0, 14, c('dirt')); for (let j = 0; j < 4; j++) { const a = j * 1.57; K.tree(-wd * .05 + cos(a) * 62, -dd * .7 + sin(a) * 42, 10); } const co = t => [wd * .6 + cos(t) * 90, 18 + 14 * sin(t * 4), -dd * .55 + sin(t) * 60]; for (let j = 0; j < 40; j++) { K.rod(co(j / 40 * TAU), co((j + 1) / 40 * TAU), .9, c('orange')); if (j % 4 === 0) { const q = co(j / 40 * TAU); K.rod(q, [q[0], 0, q[2]], .5, c('steel')); } } K.cyl(-wd * .85, dd * .55, 56, .2, .2, c('water'), 40, 24); return done(lm.rot || 0);
    }
    case 'bj_happy': {   // 北京欢乐谷：亚特兰蒂斯主题城堡、峡谷过山车和水晶神翼
      const wd = lm.w * .4, dd = lm.d * .4; K.cyl(0, 0, 58, .2, .2, c('water'), 46, 24); K.box(0, 0, 44, 44, .4, 22, K.white); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.cyl(a * 20, q * 20, 6, .4, 34, K.white, 6, 10); K.dome(a * 20, q * 20, 6.4, 6.4, 34, 5, c('blue')); } K.cyl(0, 0, 10, 22, 24, K.white, 10, 12); K.dome(0, 0, 10.5, 10.5, 46, 8, c('blue')); K.box(0, 40, 14, 40, .2, 1, K.paving); for (const [cx, cz, A, col] of [[wd * .55, dd * .4, 80, c('red')], [-wd * .55, -dd * .35, 70, c('blue')], [wd * .5, -dd * .55, 56, c('yellow')]]) { const co = t => [cx + cos(t) * A, 16 + 12 * sin(t * 3 + cx) + (A > 70 ? 8 : 0), cz + sin(t * 2) * A * .7]; for (let j = 0; j < 36; j++) { K.rod(co(j / 36 * TAU), co((j + 1) / 36 * TAU), .8, col); if (j % 3 === 0) { const q = co(j / 36 * TAU); K.rod(q, [q[0], 0, q[2]], .45, c('steel')); } } } for (let j = 0; j < 12; j++) { const a = j / 12 * TAU; K.tree(cos(a) * wd * .9, sin(a) * dd * .9, 8); } return done(lm.rot || 0);
    }
  } return null; });

  cities.tk = city((K, X, id, lm, R) => { const { c, glass, done, prism, ribs, band } = X, w = K.white; switch (id) {
    case 'tk_ns': {   // 国立竞技场：2019 年隈研吾设计，层层木格栅的扁平碗形屋檐，檐上种树；1958 年的旧场是素混凝土大碗
      const rx = 128, rz = 106, wood = K.wood; if ((R.styleYear || 0) < 2015) { bowlOf(K, X, rx, rz, 30, c('blue'), true); K.cyl(rx * .96, 0, 3, 28, 6, K.concrete, 3, 12, 6); return done(0); } K.cyl(0, 0, rx * .99, 0, .6, K.paving, rz * .99, 48); K.cyl(0, 0, rx * .6, .6, .2, c('red'), rz * .6, 40); K.box(0, 0, 105, 68, .8, .25, c('lawn')); for (let k = 0; k < 8; k++) band(rx * (.62 + k * .045), rz * (.62 + k * .045), 3 + k * 2.6, rx * (.665 + k * .045), rz * (.665 + k * .045), 5.6 + k * 2.6, k % 2 ? c('green') : c('tan'), 48); for (let e = 0; e < 3; e++) { const y = 12 + e * 13, r0 = 1.05 - e * .03, r1 = .93 - e * .04; band(rx * r0, rz * r0, y, rx * r1, rz * r1, y + 6, wood, 56); band(rx * r0, rz * r0, y, rx * r0, rz * r0, y - 6, K.dark, 56); const n = 60; for (let j = 0; j < n; j++) { const a = j / n * TAU; K.rod([cos(a) * rx * r0, y + .1, sin(a) * rz * r0], [cos(a) * rx * r0, y - 5.8, sin(a) * rz * r0], .3, wood); if (e === 1 && j % 5 === 0) K.tree(cos(a) * rx * (r0 - .03), sin(a) * rz * (r0 - .03), 2.6); } } band(rx * .82, rz * .82, 49, rx * .66, rz * .66, 46, c('pale'), 56); return done(0);
    }
    case 'tk_keio': {   // 京王广场酒店：新宿摩天楼群的第一座，白色方格板楼
      const g0 = glass(178, 0xc5c9c6); K.box(0, 0, 131, 83, 0, 16, K.stone); K.box(-14, 0, 64, 36, 16, 162, g0); ribs(64, 36, 16, 178, 16, w, -14, 0, .5); for (let y = 24; y < 178; y += 8) K.box(-14, 0, 64.6, 36.6, y, .5, w); K.box(-14, 0, 65, 37, 178, 1.2, w); K.box(40, 22, 48, 26, 16, 118, g0); ribs(48, 26, 16, 134, 12, w, 40, 22, .45); K.box(40, 22, 49, 27, 134, 1, w); return done(79.1);
    }
    case 'tk_s60': {   // 阳光 60：1978 年的亚洲第一高楼，瘦长的白色板楼，三段错接的平面和方格立面
      const g0 = glass(240, 0xb4bdc6), s = c('pale'), out = [[-24, -18], [-8, -18], [-8, -24], [8, -24], [8, -18], [24, -18], [24, 18], [8, 18], [8, 24], [-8, 24], [-8, 18], [-24, 18]]; K.box(0, 0, 80, 66, 0, 12, K.stone); prism(out, 12, 240, g0); X.perim(out, 12, 240, 4, .3, s); for (let y = 20; y < 240; y += 10) prism(X.grow(out, 1.008), y, y + .6, s); prism(X.grow(out, 1.02), 240, 241.4, s); return done(33.6);
    }
  } return null; });

  // 大跨度站房：一排拱形屋面，轴线沿 z，两侧长雨棚
  const bigStation = (K, X, spans, w, D, base, hOf, wall, roof) => { const { B } = X; K.box(0, 0, spans * w, D, 0, base, wall); for (let s = 0; s < spans; s++) { const cx = (s - (spans - 1) / 2) * w, h = hOf(s / (spans - 1 || 1)); for (let j = 0; j < 10; j++) { const a = j / 10 * PI, b = (j + 1) / 10 * PI, P = (t, z) => [cx + cos(t) * w * .5, base + sin(t) * h, z]; B.quad(P(a, -D / 2), P(b, -D / 2), P(b, D / 2), P(a, D / 2), s % 2 ? roof : K.white); } for (const z of [-D / 2, D / 2]) for (let j = 0; j < 10; j += 2) K.rod([cx + cos(j / 10 * PI) * w * .5, base + sin(j / 10 * PI) * h, z], [cx + cos((j + 2) / 10 * PI) * w * .5, base + sin((j + 2) / 10 * PI) * h, z], .3, K.concrete); } };
  // 侧式车站：站房长边与铁轨平行，雨棚沿 x 排在站房身后
  const sidePlat = (K, X, n, gap, z0, len, y = 9) => { for (let j = 0; j < n; j++) { const z = z0 - j * gap; K.box(0, z, len, gap * .78, y, 1, K.concrete); X.colX(-len * .44, len * .44, z, 0, y, 5, .5, K.concrete); } };
  const platforms = (K, X, n, gap, z0, len, y = 8) => { for (let j = -n; j <= n; j++) { K.box(j * gap, z0, gap * .78, len, y, 1, K.concrete); X.colZ(j * gap, z0 - len * .44, z0 + len * .44, 0, y, 4, .5, K.concrete); } };






  // ---------------- 悉尼（v2.9） ----------------
  // 中央商务区的街网大致正南北；歌剧院与海港大桥的长轴偏北偏东。局部 x 为长边
  cities.sy = city((K, X, id, lm) => {
    const { B, N, c, glass, done, chamfer, prism, loft, ribs, rings, colX, colZ, gable, win, arches, revolve, band, spire, wheel } = X, w = K.white;
    const sand = c('cream'), tan = c('tan');
    // 地面车站的站台与雨棚：铁轨沿 x 轴，雨棚之间留出轨道
    const plats = (n, gap, len, y, roof) => { for (let j = 0; j < n; j++) { const z = (j - (n - 1) / 2) * gap; K.box(0, z, len, gap * .42, 0, .9, K.concrete); K.box(0, z, len * .82, gap * .56, y, .45, roof); colX(-len * .37, len * .37, z, .9, y - .9, 7, .22, K.concrete); } };
    switch (id) {
      case 'sy_opera': {   // 悉尼歌剧院：花岗岩基座上两组白色贝壳顶（音乐厅与歌剧厅并排），南端是贝尼朗餐厅的小贝壳。贝壳按一半高度建
        K.box(0, 0, 176, 104, 0, 6, c('pink')); K.steps(-80, 0, 30, 96, 6, 6);
        const shell = (x, z, wd, h, len, dir) => { const a = [x, 6, z - wd / 2], b = [x, 6, z + wd / 2], t = [x + dir * len * .25, 6 + h, z], e = [x + dir * len, 6 + h * .18, z]; B.tri(a, b, t, K.glass); B.tri(b, e, t, w); B.tri(a, t, e, w); B.tri(a, e, b, w); };
        for (const z of [-24, 24]) { const big = z < 0 ? 1 : .86; [[-30, 30], [-6, 27], [16, 22], [34, 15]].forEach(function (q, k) { shell(q[0], z, 40 * big, q[1] * big, 26, k % 2 ? -1 : 1); }); }
        shell(-62, 0, 22, 11, 16, -1); shell(-50, 0, 18, 9, 12, 1);
        return done(-70);
      }
      case 'sy_bridge': {   // 海港大桥：503 米跨度的钢拱，两端各一对花岗岩桥塔。桥面和引桥沿真实道路生成（Renderer.ownedBridges），模型只有桥身；整座桥按一半高度建，屏幕上比例正确
        const st = c('lead'), gr = c('granite'), span = 252, top = 67, bot = 59, deck = 24.5, rib = 28;
        for (const s of [-1, 1]) { for (const q of [-1, 1]) K.box(s * (span + 6), q * 34, 14, 12, 0, 44.5, gr); K.box(s * (span + 6), 0, 14, 80, deck + 6, 6, gr); }
        // 上下弦按抛物线分段，弦间斜杆成三角桁架；拱下段用吊杆挂住桥面。两片拱在路面外侧，桥面从中间穿过
        const yT = x => top - (top - 26) * (x / span) * (x / span), yB = x => bot - bot * (x / span) * (x / span), n = 16;
        for (const q of [-rib, rib]) for (let j = 0; j < n; j++) {
          const x0 = -span + j * 2 * span / n, x1 = x0 + 2 * span / n;
          K.rod([x0, yT(x0), q], [x1, yT(x1), q], 1.4, st); K.rod([x0, yB(x0), q], [x1, yB(x1), q], 1.8, st);
          K.rod([x0, yB(x0), q], [x1, yT(x1), q], .5, st); K.rod([x0, yT(x0), q], [x1, yB(x1), q], .5, st);
          if (yB(x0) > deck + 1) K.rod([x0, yB(x0), q], [x0, deck, q], .4, st);
        }
        for (let j = 0; j <= n; j += 4) { const x = -span + j * 2 * span / n; if (yT(x) > deck + 12) K.rod([x, yT(x), -rib], [x, yT(x), rib], .5, st); }
        return done();
      }
      case 'sy_tower': {   // 悉尼塔：商场楼顶上细高的塔身，四周斜拉钢索，顶部是金色的观景塔楼和天线
        const g = c('gold');
        K.box(0, 0, 40, 40, 0, 32, glass(41, 0xb8c4cc)); K.cyl(0, 0, 3.6, 32, 220, K.concrete, 3.6, 12);
        for (let j = 0; j < 12; j++) { const a = j / 12 * TAU; K.rod([cos(a) * 3.6, 250, sin(a) * 3.6], [cos(a) * 16, 32, sin(a) * 16], .18, c('steel')); }
        for (let k = 0; k < 9; k++) K.cyl(0, 0, k % 3 === 1 ? 17.5 : 16, 250 + k * 3.4, 3.4, k % 3 === 1 ? K.glass : g, k % 3 === 1 ? 17.5 : 16, 24);
        K.cyl(0, 0, 10, 281, 4, g, 6, 16); K.cyl(0, 0, .8, 285, 24, c('steel'), .3, 8);
        return done(0);
      }
      case 'sy_qvb': {   // 维多利亚女王大厦：沿乔治街 190 米长的罗马式砂岩商场，中央铜穹顶与两端小穹顶
        K.box(0, 0, 186, 28, 0, 20, sand); K.windows(0, 0, 184, 28, 3, 15, 40, 3); K.box(0, 0, 188, 30, 20, 1.2, tan); K.taper(0, 0, 186, 28, 180, 18, 21.2, 4, c('copper'));
        K.cyl(0, 0, 9, 21, 6, sand, 9, 16); K.dome(0, 0, 9.5, 9.5, 27, 8, c('copper')); K.cyl(0, 0, 1.4, 35, 3, c('gold'), .6, 8);
        for (const s of [-1, 1]) { K.cyl(s * 62, 0, 5, 21, 4, sand, 5, 12); K.dome(s * 62, 0, 5.4, 5.4, 25, 4.5, c('copper')); }
        return done(-87);
      }
      case 'sy_townhall': {   // 悉尼市政厅：维多利亚第二帝国式砂岩大楼，正面中央是高高的钟塔
        K.box(0, 4, 56, 62, 0, 22, sand); K.windows(0, 4, 54, 62, 3, 17, 12, 3); K.box(0, 4, 58, 64, 22, 1.4, tan); K.taper(0, 4, 56, 62, 40, 46, 23.4, 6, K.slate);
        K.box(0, -30, 11, 11, 0, 40, sand); K.box(0, -30, 12, 12, 40, 1, tan); K.taper(0, -30, 11, 11, 4, 4, 41, 12, K.slate); clock(K, 0, -35.6, 34, 2.2); K.steps(0, -38, 30, 6, 4, 2);
        return done(-85);
      }
      case 'sy_stmarys': {   // 圣玛丽大教堂：哥特复兴式砂岩大教堂，南面一对尖塔（2000 年才建成），中央方塔
        K.box(0, 0, 100, 22, 0, 22, sand); gable(0, 0, 22, 100, 22, 12, K.slate, PI / 2); K.box(10, 0, 22, 48, 0, 20, sand); gable(10, 0, 22, 48, 20, 11, K.slate);
        K.box(10, 0, 16, 16, 20, 26, sand); spire(10, 0, 4, 46, 6, sand);
        for (const s of [-1, 1]) { K.box(-46, s * 9, 9, 9, 0, 42, sand); spire(-46, s * 9, 9, 42, 33, sand); }
        win(-50.6, 0, 6, 8, 14, -PI / 2);
        return done(-90);
      }
      case 'sy_central': {   // 中央车站：砂岩站房与 85 米钟楼，站房南面是沿铁轨的长雨棚
        K.box(0, -36, 210, 34, 0, 18, sand); K.windows(0, -36, 208, 34, 3, 13, 40, 2); K.box(0, -36, 212, 36, 18, 1.2, tan);
        K.box(-96, -48, 12, 12, 0, 70, sand); K.box(-96, -48, 13, 13, 70, 1.2, tan); K.taper(-96, -48, 12, 12, 3, 3, 71, 8, c('copper')); clock(K, -96, -54.2, 62, 2.6);
        K.box(0, -16, 150, 18, 0, 22, K.glass); for (let x = -80; x <= 80; x += 22) { K.box(x, 30, 12, 92, 8, 1, K.concrete); colZ(x, -10, 70, 0, 8, 5, .4, K.concrete); }
        return done(0);
      }
      case 'sy_redfern': {   // 雷德芬站：铁路网最繁忙的换乘站之一，一排岛式站台，西端是横跨铁轨的劳森街桥和桥上的红砖站房
        plats(6, 17, 186, 4.8, K.slate);
        K.box(-74, 0, 15, 106, 0, 6.5, K.brick); K.box(-74, 0, 15.6, 107, 6.5, .5, sand);
        for (const q of [-34, 32]) { K.box(-74, q, 26, 15, 7, 6.5, K.brick); K.windows(-74, q, 26, 15, 8.2, 4, 7, 1); K.roof(-74, q, 28, 17, 13.5, 3.6, K.slate, .5); }
        return done();
      }
      case 'sy_strathfield': {   // 斯特拉斯菲尔德站：西线和北线的交汇站，北侧是带钟楼的红砖站房，站台间有通道
        plats(4, 17, 176, 4.8, K.slate);
        K.box(0, -38, 50, 15, 0, 8, K.brick); K.windows(0, -38, 50, 15, 1.4, 5.4, 12, 2); K.roof(0, -38, 52, 17, 8, 4.5, K.slate, .5);
        K.box(0, -38, 8, 8, 8, 11, sand); K.roof(0, -38, 9, 9, 19, 4.2, K.slate, .4); clock(K, 0, -42.1, 15, 1.7);
        K.box(0, 0, 8, 62, 0, 2.6, K.concrete);
        return done();
      }
      case 'sy_chatswood': {   // 查茨伍德站：高架岛式站台架在换乘大厅上，旁边是玻璃裙楼
        K.box(0, 0, 172, 34, 0, 7, K.concrete); colX(-78, 78, 17.6, 0, 7, 9, .7, K.concrete);
        for (const z of [-8, 8]) { K.box(0, z, 150, 7, 7, .9, K.white); K.box(0, z, 126, 10, 13.5, .5, K.glass); colX(-58, 58, z, 7.9, 5.6, 6, .24, K.concrete); }
        K.box(16, -26, 112, 18, 0, 13, K.glass); K.box(16, -26, 114, 20, 13, .9, K.concrete);
        return done();
      }
      case 'sy_parramatta': {   // 帕拉马塔站：换乘中心，两道弧形玻璃大棚罩住站台，北端是玻璃大厅（铁轨沿 z 轴）
        platforms(K, X, 1, 34, 0, 214, 1);
        shedOf(K, 2, 44, -108, 108, 8, 7, K.glass); for (const s of [-1, 1]) colZ(s * 44, -104, 104, 0, 7, 12, .45, K.concrete);
        K.box(0, -120, 92, 24, 0, 11, K.glass); K.box(0, -120, 96, 28, 11, .9, w);
        return done();
      }
      case 'sy_lunapark': {   // 月神公园：海边游乐园，入口是一张大笑脸和两座塔，园里有摩天轮和大厅
        K.box(0, 0, 140, 90, 0, .4, K.paving); K.box(0, 40, 24, 6, 0, 10, c('yellow')); K.sphere(0, 43, 10, 9, 7, 3, c('apricot')); for (const s of [-1, 1]) { K.box(s * 14, 40, 4, 4, 0, 16, w); spire(s * 14, 40, 4, 16, 4, c('red')); }
        K.box(-36, -10, 50, 28, 0, 12, c('pink')); K.roof(-36, -10, 54, 32, 12, 6, c('red'), 1);
        const p = wheel(14, 18, 8, .5, .2, 0, null, c('steel')); K.box(38, 0, 4, 4, 0, 6, c('steel')); K.rod([34, 0, 0], p(0, 0), .4, c('steel'));
        return done(0);
      }
      case 'sy_ausq': {   // 澳大利亚广场：圆柱形的写字楼，外立面一圈竖向混凝土肋，旁边是低层副楼
        K.cyl(0, 0, 20.5, 0, 170, glass(170, 0x8c99a3), 20.5, 32); for (let j = 0; j < 32; j++) { const a = j / 32 * TAU; K.box(cos(a) * 20.6, sin(a) * 20.6, 1, 1, 0, 170, K.concrete); } K.cyl(0, 0, 21, 170, 2, K.concrete, 21, 32);
        return done(0);
      }
      case 'sy_chifley': {   // 奇夫利大厦：后现代的玻璃与石材塔楼，退台的楼顶上有金属塔冠
        const g = glass(244, 0x9fb3c2); for (const [lo, hi, ww, dd] of [[0, 150, 52, 42], [150, 200, 46, 36], [200, 222, 38, 30]]) { prism(chamfer(ww, dd, 6), lo, hi, g); ribs(ww, dd, lo, hi, 10, c('granite'), 0, 0, .4); }
        K.taper(0, 0, 30, 24, 12, 10, 222, 18, c('steel')); K.cyl(0, 0, .5, 240, 4, c('steel'), .2, 6);
        return done(-10);
      }
      case 'sy_crown': {   // 皇冠悉尼：巴兰加鲁海边三瓣花形的白色塔楼，自下而上旋转收分
        const g = glass(271, 0xd8e4ea); for (let k = 0; k < 3; k++) { const a0 = k / 3 * TAU; const petal = (y, r, tw) => [0, 1, 2, 3, 4, 5, 6].map(function (j) { const a = a0 + tw + (j / 6 - .5) * 1.9; return [cos(a) * r, sin(a) * r * .9]; }).concat([[0, 0]]); for (let s = 0; s < 6; s++) { const y0 = s * 45, y1 = Math.min(271, y0 + 45); loft(petal(y0, 24 - s * 1.6, s * .08), y0, petal(y1, 24 - (s + 1) * 1.6, (s + 1) * .08), y1, g, s === 5); } }
        return done(-20);
      }
      case 'sy_itb': {   // 巴兰加鲁国际大厦：三座玻璃塔楼中最高的一座，竖向遮阳百叶，裙楼贴着步行街
        const g = glass(217, 0x9ab6c4); K.box(0, 6, 60, 40, 0, 14, K.glass); K.box(0, 0, 44, 34, 14, 203, g); for (let j = -10; j <= 10; j++) K.box(j * 2.1, -17.4, .4, 1.2, 14, 203, c('pale')); K.box(0, 0, 45, 35, 217, 1.4, w);
        return done(-10);
      }
      case 'sy_anzac': {   // 澳新军团纪念馆：海德公园里装饰艺术风格的方形石塔，四角立雕像，前面是长条倒影池
        const r = c('pink'); K.box(0, 0, 30, 30, 0, 4, r); K.box(0, 0, 24, 24, 4, 18, sand); for (let j = -2; j <= 2; j++) for (const s of [-1, 1]) { K.box(j * 4.4, s * 12.2, 2.2, .6, 6, 14, K.dark); K.box(s * 12.2, j * 4.4, .6, 2.2, 6, 14, K.dark); }
        K.taper(0, 0, 24, 24, 16, 16, 22, 4, sand); K.box(0, 0, 14, 14, 26, 4, sand); for (const a of [-1, 1]) for (const q of [-1, 1]) K.box(a * 11, q * 11, 2.4, 2.4, 22, 5, sand); K.box(0, 60, 10, 80, 0, .3, c('water'));
        return done(0);
      }
      case 'sy_denison': {   // 丹尼森堡：港中小岛上的砂岩炮台，圆形马特洛塔和一排营房
        prism(chamfer(56, 34, 10), 0, 3, c('granite')); K.box(0, 0, 50, 28, 3, 2, sand);
        K.cyl(-16, 0, 7.5, 5, 13, sand, 7, 16); K.cyl(-16, 0, 7.8, 18, 1, tan, 7.8, 16); K.box(10, 4, 32, 9, 5, 6, sand); K.roof(10, 4, 34, 11, 11, 3, K.slate, .6);
        return done(0);
      }
      case 'sy_stadium': {   // 澳大利亚体育场（奥运主场）：椭圆形看台，东西两侧的大跨度拱形屋盖
        bowlOf(K, X, 140, 125, 46, c('blue'), true);
        for (const s of [-1, 1]) { for (let j = 0; j < 10; j++) { const x0 = -110 + j * 22, x1 = x0 + 22, y = x => 52 + 10 * (1 - Math.pow(x / 120, 2)); B.quad([x0, y(x0), s * 70], [x1, y(x1), s * 70], [x1, y(x1) - 6, s * 118], [x0, y(x0) - 6, s * 118], K.white); } K.rod([-130, 46, s * 72], [0, 70, s * 72], 1.2, w); K.rod([0, 70, s * 72], [130, 46, s * 72], 1.2, w); }
        return done(90);
      }
      case 'sy_scg': {   // 悉尼板球场：椭圆形草地和一圈看台，西侧两座带尖顶的百年老看台
        bowlOf(K, X, 98, 104, 24, c('green'), false); K.cyl(0, 0, 60, .6, .3, c('lawn'), 64, 40);
        for (const z of [-30, 12]) { K.box(-92, z, 14, 36, 0, 14, c('cream')); K.roof(-92, z, 16, 38, 14, 5, c('green'), .8); spire(-92, z, 2, 19, 6, c('green')); }
        return done(90);
      }
      case 'sy_bondipav': {   // 邦迪海滩更衣楼：海滩边的两层地中海式长楼，红瓦屋顶，正面一排拱廊
        K.box(0, 0, 96, 26, 0, 8.5, c('cream')); arches(0, 13.1, 90, 0.5, 3.2, 4.4, 18); K.taper(0, 0, 97, 27, 90, 18, 8.5, 3, c('orange')); K.box(0, 0, 18, 28, 0, 11, c('cream')); K.taper(0, 0, 19, 29, 12, 20, 11, 3, c('orange'));
        return done(-55);
      }
      case 'sy_ogh': {   // 旧总督府：帕拉马塔公园里的乔治亚式两层砖房，四坡屋顶与门廊
        K.box(0, 0, 46, 16, 0, 8, c('cream')); K.windows(0, 0, 44, 16, 1, 6, 9, 2); K.roof(0, 0, 49, 19, 8, 4, K.slate, 1.2); K.box(0, 9.5, 10, 4, 0, 6, w); colX(-4, 4, 11, 0, 6, 4, .3, w); for (const s of [-1, 1]) { K.box(s * 30, 2, 14, 12, 0, 6, c('cream')); K.roof(s * 30, 2, 16, 14, 6, 3, K.slate, 1); }
        return done(0);
      }
      case 'sy_icc': {   // 悉尼国际会议中心：达令港边长长的玻璃大厅，彩色百叶的立面
        K.box(0, 0, 240, 96, 0, 26, K.glass); for (let j = -24; j <= 24; j++) K.box(j * 5, 48.4, 1.2, .5, 2, 22, [c('pale'), c('yellow'), c('apricot'), c('pink')][(j + 24) % 4]); K.box(0, 0, 244, 100, 26, 2, w);
        return done(90);
      }
    }
    return null;
  });

  // ---------------- 开罗（v3.0） ----------------
  // 金字塔、穹顶、雕像按一半高度建；宣礼塔、开罗塔、写字楼按真实高度。金字塔与城堡朝正南北，其余按街道走向估计
  cities.ca = city((K, X, id) => {
    const { B, c, glass, done, colX, colZ, gable, win, arches, revolve, band, spire, ngon, prism } = X, w = K.white;
    const lime = c('cream'), tan = c('tan'), pale = c('pale'), stone = c('lime');
    // 金字塔：底边 a、半高 h，可选顶部残存的外层砌石（cap 为占全高的比例）与周围的小金字塔
    const pyr = (x, z, a, h, m, cap, capM) => { if (cap) { const hh = h * (1 - cap), aa = a * cap; K.taper(x, z, a, a, aa, aa, 0, hh, m); K.taper(x, z, aa, aa, 1, 1, hh, h - hh, capM); } else K.taper(x, z, a, a, 1.5, 1.5, 0, h, m); };
    // 宣礼塔：方形基座、八角或圆形塔身分几段收小，带阳台，顶部为球形或尖顶
    const minaret = (x, z, r, h, m, top) => { K.box(x, z, r * 2.6, r * 2.6, 0, h * .3, m); K.cyl(x, z, r * 1.1, h * .3, h * .35, m, r * 1.1, 8); K.cyl(x, z, r * 1.6, h * .65, .8, K.stone, r * 1.6, 8); K.cyl(x, z, r * .85, h * .65, h * .22, m, r * .85, 8); K.cyl(x, z, r * 1.3, h * .87, .6, K.stone, r * 1.3, 8); if (top === 'pencil') K.taper(x, z, r * 1.6, r * 1.6, .2, .2, h * .87, h * .13, c('lead')); else { K.cyl(x, z, r * .6, h * .87, h * .07, m, r * .6, 8); K.sphere(x, z, h * .97, r * .7, r * .55, r * .7, m); K.rod([x, h * .97, z], [x, h * 1.02, z], .15, c('gold')); } };
    switch (id) {
      case 'ca_khufu': {   // 胡夫金字塔：底边约 230 米、高约 139 米，外层砌石已剥落，东侧有三座王后金字塔
        K.box(0, 0, 250, 250, 0, .3, K.paving); pyr(0, 0, 230, 69.5, tan);
        for (let j = 0; j < 3; j++) pyr(150, -40 + j * 52, 46, 15, tan);
        K.box(0, 140, 40, 8, 0, 1.5, stone);   // 东侧神庙的基座残迹
        return done(0);
      }
      case 'ca_khafre': {   // 哈夫拉金字塔：底边约 215 米、高约 136 米，塔尖还留着一圈光滑的外层砌石
        K.box(0, 0, 232, 232, 0, .3, K.paving); pyr(0, 0, 215, 68, tan, .2, pale);
        K.box(0, 150, 30, 50, 0, 2, stone); K.box(0, 130, 6, 30, 0, 1, stone);   // 东面的祭庙与通往狮身人面像的堤道
        return done(0);
      }
      case 'ca_menkaure': {   // 孟卡拉金字塔：底边约 105 米、高约 65 米，底部几层是红色花岗岩，南侧有三座王后金字塔
        K.box(0, 0, 120, 120, 0, .3, K.paving); K.taper(0, 0, 105, 105, 90, 90, 0, 4.5, c('rust')); K.taper(0, 0, 90, 90, 1.2, 1.2, 4.5, 28, tan);
        for (const x of [-38, 0, 34]) pyr(x, 92, x ? 30 : 44, x ? 7 : 10, tan);
        return done(0);
      }
      case 'ca_sphinx': {   // 狮身人面像：长约 73 米、高约 20 米，面朝东方趴在岩坑里，前爪伸向东面的河谷神庙（雕像按一半高度）
        K.box(0, 0, 92, 34, 0, .4, K.paving); K.box(-4, 0, 86, 30, .4, .6, c('dirt'));
        K.box(-10, 0, 52, 15, .6, 7, tan); K.taper(-36, 0, 6, 12, 2, 8, .6, 5, tan);   // 身体与后臀
        for (const s of [-1, 1]) K.box(24, s * 4.2, 18, 4.4, .6, 2.4, tan);   // 前爪
        K.box(12, 0, 9, 10, 4, 5, tan); K.taper(12, 0, 9, 13, 5, 7, 9, 2.6, c('apricot'));   // 头与头巾
        K.box(17, 0, 2.6, 6, 6, 3.2, lime); K.box(14, 0, 3, 14, 6.2, 3.6, c('apricot'));
        K.box(32, 0, 14, 30, .6, 2.4, stone);   // 河谷神庙
        return done(0);
      }
      case 'ca_obelisk': {   // 赫利奥波利斯方尖碑：塞努斯里特一世立于约公元前 1950 年，高约 21 米，是古城翁仅存的地面建筑
        K.box(0, 0, 24, 24, 0, .3, K.paving); K.box(0, 0, 4.4, 4.4, .3, 1.4, c('granite'));
        K.taper(0, 0, 2.3, 2.3, 1.5, 1.5, 1.7, 19, c('rust')); K.taper(0, 0, 1.5, 1.5, .1, .1, 20.7, 1.4, c('gold'));
        return done(0);
      }
      case 'ca_citadel': {   // 萨拉丁城堡与穆罕默德·阿里清真寺：山岗上的城墙与塔楼，雪花石膏清真寺有大穹顶和两座约 82 米的铅笔形宣礼塔
        const wall = stone, wl = ngon(1, 10).map(p => [p[0] * 250, p[1] * 175]);
        for (let i = 0; i < wl.length; i++) { const a = wl[i], b = wl[(i + 1) % wl.length], dx = b[0] - a[0], dz = b[1] - a[1]; for (let j = 0; j < 6; j++) K.box(a[0] + dx * (j + .5) / 6, a[1] + dz * (j + .5) / 6, Math.max(4, Math.abs(dx) / 6 + 3), Math.max(4, Math.abs(dz) / 6 + 3), 0, 11, wall); K.cyl(a[0], a[1], 8, 0, 15, wall, 8, 12); }
        K.box(0, 0, 470, 330, 0, 4, c('dirt'));   // 山岗台地
        const mx = -40, mz = 10, al = pale;
        K.box(mx, mz, 46, 46, 4, 18, al); K.cyl(mx, mz, 11, 22, 4, al, 11, 16); K.dome(mx, mz, 11, 11, 26, 11, c('lead'));   // 主穹顶
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) K.dome(mx + dx * 14, mz + dz * 14, 8, 8, 22, 6, c('lead'));
        for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) K.dome(mx + dx * 18, mz + dz * 18, 4, 4, 22, 3, c('lead'));
        K.box(mx - 50, mz, 52, 52, 4, 10, al); K.box(mx - 50, mz, 40, 40, 4.5, 9.6, K.paving); K.dome(mx - 50, mz, 5, 5, 14, 4, c('lead'));   // 西侧庭院与洗礼亭
        for (const s of [-1, 1]) { K.cyl(mx - 25, mz + s * 25, 2.2, 4, 74, al, 1.9, 10); K.cyl(mx - 25, mz + s * 25, 3.2, 44, .8, K.stone, 3.2, 10); K.cyl(mx - 25, mz + s * 25, 2.8, 62, .8, K.stone, 2.8, 10); K.taper(mx - 25, mz + s * 25, 3.6, 3.6, .2, .2, 78, 8, c('lead')); }
        K.box(110, -40, 60, 30, 4, 12, wall); K.dome(110, -40, 6, 6, 16, 4, c('green'));   // 纳西尔清真寺
        return done(0);
      }
      case 'ca_ibntulun': {   // 伊本·图伦清真寺：879 年建成，约 160 米见方的砖墙围着大庭院，中央是洗礼亭，西北角是外绕螺旋楼梯的宣礼塔
        const br = tan;
        K.box(0, 0, 162, 162, 0, .3, K.paving);
        for (const [x, z, ww, dd] of [[0, -78, 162, 6], [0, 78, 162, 6], [-78, 0, 6, 150], [78, 0, 6, 150]]) K.box(x, z, ww, dd, 0, 11, br);
        K.box(0, -64, 150, 24, 0, 9, br); for (const [x, z, ww, dd] of [[0, 64, 150, 12], [-64, 0, 12, 110], [64, 0, 12, 110]]) K.box(x, z, ww, dd, 0, 9, br);   // 祈祷厅与三面拱廊
        arches(0, -51.8, 140, 1, 4, 6, 17, 0, K.dark);
        K.box(0, 0, 92, 92, .3, .2, c('dirt')); K.box(0, 0, 12, 12, 0, 7, br); K.dome(0, 0, 5.5, 5.5, 7, 4, br);
        const mx = -60, mz = 105; K.box(mx, mz, 13, 13, 0, 21, br); for (let k = 0; k < 3; k++) K.cyl(mx, mz, 6 - k * 1.5, 21 + k * 6, 6, br, 6 - k * 1.5, 12, 5.5 - k * 1.5);
        for (let j = 0; j < 24; j++) { const a = j / 8 * PI, b = (j + 1) / 8 * PI, y = 21 + j * .75; K.rod([mx + cos(a) * 6.4, y, mz + sin(a) * 6.4], [mx + cos(b) * 6.4, y + .75, mz + sin(b) * 6.4], .6, stone); }
        K.cyl(mx, mz, 1.6, 39, 3, br, 1.6, 8); K.dome(mx, mz, 1.8, 1.8, 42, 1.6, br);
        return done(-34);
      }
      case 'ca_azhar': {   // 爱资哈尔清真寺：970 年起建，大理石庭院四周是拱廊，几座不同年代的宣礼塔，包括顶上分成两支的高塔
        K.box(0, 0, 118, 96, 0, .3, K.paving); K.box(0, -26, 110, 42, 0, 10, lime); K.box(0, 22, 110, 6, 0, 9, lime); for (const s of [-1, 1]) K.box(s * 52, 2, 6, 44, 0, 9, lime);
        K.box(0, 2, 98, 40, .3, .2, pale); arches(0, -4.8, 96, 1, 3.4, 6, 16, 0, K.dark);
        K.dome(0, -40, 7, 7, 10, 5, lime); K.dome(-30, 20, 5, 5, 9, 4, lime);
        minaret(-38, 26, 2.4, 52, lime); minaret(-28, 26, 2.2, 48, lime); minaret(10, 28, 2, 40, lime);
        for (const s of [-1, 1]) { K.cyl(30 + s * 2.4, 26, 1.1, 34, 14, lime, 1.1, 8); K.sphere(30 + s * 2.4, 26, 49, 1.3, 1, 1.3, lime); }
        K.box(30, 26, 6, 6, 0, 34, lime);   // 苏丹古里的双顶宣礼塔
        return done(-30);
      }
      case 'ca_hassan': {   // 苏丹哈桑清真寺与经学院：1363 年建成，外墙高约 36 米，东南端是陵墓的大穹顶，两侧各有一座宣礼塔
        K.box(0, 0, 150, 70, 0, .3, K.paving); K.box(0, 0, 140, 66, 0, 36, stone); K.box(0, 0, 142, 68, 36, 1.4, c('granite'));
        for (const s of [-1, 1]) K.box(0, s * 33.3, 120, .4, 6, 26, K.dark);   // 立面的竖向凹槽
        K.box(-66, 0, 12, 22, 0, 38, stone); arches(-72.2, 0, 1, 4, 8, 26, 1, PI / 2);   // 西北端的高门
        K.cyl(56, 0, 14, 36, 4, stone, 14, 16); K.dome(56, 0, 14, 14, 40, 11, c('lead'));
        minaret(48, -26, 2.6, 68, stone); minaret(48, 26, 2.4, 56, stone);
        return done(-58);
      }
      case 'ca_hanging': {   // 悬空教堂：建在罗马堡垒门楼之上的科普特教堂，入口是一道长台阶，立面有两座小钟楼
        K.box(0, 0, 50, 34, 0, .3, K.paving); K.box(0, 0, 40, 24, 0, 6, stone); K.box(2, 0, 32, 20, 6, 8, c('cream')); gable(2, 0, 20, 32, 14, 4, c('tan'), PI / 2);
        for (const s of [-1, 1]) { K.box(-15, s * 7, 5, 5, 6, 12, c('cream')); K.dome(-15, s * 7, 2.6, 2.6, 18, 2, c('cream')); K.rod([-15, 20, s * 7], [-15, 22.5, s * 7], .18, c('gold')); }
        K.steps(-24, 0, 12, 10, 6, 6); arches(-17.6, 0, 8, 7, 2.4, 4, 2, -PI / 2);
        return done(-12);
      }
      case 'ca_museum': {   // 埃及博物馆：1902 年落成的新古典主义建筑，浅红色外墙，中央是高大的拱形入口，门前有莲花池
        const pk = c('pink');
        K.box(0, 0, 130, 76, 0, 17, pk); K.box(0, 0, 132, 78, 17, 1, pale); K.windows(0, 0, 128, 76, 3, 12, 18, 2);
        K.box(0, 34, 34, 14, 0, 24, pk); K.box(0, 34, 36, 16, 24, 1.2, pale); arches(0, 41.1, 1, 2, 12, 18, 1); colX(-12, 12, 41.4, 0, 18, 4, .7, pale);
        K.cyl(0, 0, 12, 18, 3, pk, 12, 16); K.dome(0, 0, 12, 12, 21, 5, c('lead'));
        for (const s of [-1, 1]) K.box(s * 60, 34, 12, 10, 0, 20, pk);
        K.box(0, 60, 36, 16, 0, .5, c('water')); K.box(0, 56, 120, 40, 0, .3, c('lawn'));
        return done(-90);
      }
      case 'ca_ramses': {   // 拉美西斯火车站：伊斯兰复兴式的站房，正面是连续尖拱与中央塔楼，站房后是铁路站棚
        K.box(0, 0, 186, 34, 0, 16, lime); K.box(0, 0, 188, 36, 16, 1, pale); arches(0, 17.1, 170, 2, 4.4, 9, 20, 0, K.dark);
        K.box(0, 4, 30, 26, 0, 24, lime); arches(0, 17.1, 1, 3, 12, 16, 1); for (const s of [-1, 1]) { K.box(s * 13, 16, 4, 4, 24, 6, lime); K.dome(s * 13, 16, 2.4, 2.4, 30, 2, pale); }
        for (let j = 0; j < 4; j++) { const x = -60 + j * 40; K.box(x, -50, 34, 60, 0, .9, K.concrete); K.box(x, -50, 30, 64, 9, .5, c('lead')); colZ(x, -78, -22, .9, 8.1, 6, .3, K.concrete); }
        return done(-18);
      }
      case 'ca_tower': {   // 开罗塔：1961 年建成的 187 米混凝土塔，塔身是交错的网格，塔顶像一朵半开的莲花
        const cc = c('cream'), n = 16;
        K.box(0, 0, 30, 30, 0, 4, K.concrete); K.steps(0, 0, 34, 34, 4, 2);
        for (let j = 0; j < n; j++) { const a = j / n * TAU, b = a + TAU / n, r0 = 8, r1 = 7; K.rod([cos(a) * r0, 4, sin(a) * r0], [cos(b) * r1, 150, sin(b) * r1], .55, cc); K.rod([cos(b) * r0, 4, sin(b) * r0], [cos(a) * r1, 150, sin(a) * r1], .55, cc); }
        K.cyl(0, 0, 5.5, 4, 146, K.concrete, 5.5, 12, 5);
        for (let j = 0; j < n; j++) { const a = j / n * TAU; K.rod([cos(a) * 7, 150, sin(a) * 7], [cos(a) * 11, 168, sin(a) * 11], 1, cc); }
        K.cyl(0, 0, 9.5, 158, 9, K.glass, 9.5, 16); K.cyl(0, 0, 10.5, 167, 1.2, cc, 10.5, 16); K.cyl(0, 0, 1.2, 168, 19, c('steel'), 1.2, 8, .4);
        return done(0);
      }
      case 'ca_baron': {   // 恩潘男爵宫：1911 年按印度神庙风格建的混凝土宫殿，四周是露台，中间一座层层收分的塔楼
        K.box(0, 0, 60, 50, 0, .3, K.paving); K.box(0, 0, 44, 32, 0, 3, c('apricot')); K.box(0, 0, 38, 26, 3, 9, c('cream')); colX(-17, 17, 13.4, 3, 8, 8, .5, c('apricot')); colX(-17, 17, -13.4, 3, 8, 8, .5, c('apricot'));
        for (let k = 0; k < 6; k++) K.taper(8, 0, 12 - k * 1.6, 12 - k * 1.6, 11 - k * 1.6, 11 - k * 1.6, 12 + k * 3, 3, k % 2 ? c('apricot') : c('cream'));
        K.sphere(8, 0, 31, 1.4, 1.6, 1.4, c('gold'));
        for (const [x, z] of [[-14, -10], [-14, 10]]) { K.taper(x, z, 6, 6, 3, 3, 12, 6, c('apricot')); K.sphere(x, z, 18.6, 1, 1, 1, c('gold')); }
        return done(0);
      }
      case 'ca_stadium': {   // 开罗国际体育场：1960 年启用的椭圆形看台，有田径跑道
        bowlOf(K, X, 148, 128, 30, c('red'), true);
        K.box(-150, 0, 10, 80, 0, 36, K.concrete); K.box(-150, 0, 14, 84, 36, 1.2, w);   // 主看台的遮阳棚
        return done(0);
      }
      case 'ca_opera': {   // 开罗歌剧院：1988 年日本援建，白色的伊斯兰风格建筑，中央一座大穹顶，四周是拱廊
        K.box(0, 0, 124, 96, 0, .3, K.paving); K.box(0, 0, 100, 70, 0, 18, pale); K.box(0, 0, 102, 72, 18, 1, w); arches(0, 35.1, 92, 2, 5, 10, 11, 0, K.dark); arches(50.1, 0, 62, 2, 5, 10, 8, PI / 2, K.dark);
        K.cyl(0, 0, 17, 19, 5, pale, 17, 20); K.dome(0, 0, 17, 17, 24, 10, w); K.rod([0, 34, 0], [0, 37, 0], .3, c('gold'));
        for (const s of [-1, 1]) { K.dome(s * 34, -18, 6, 6, 19, 4, w); K.dome(s * 34, 18, 6, 6, 19, 4, w); }
        K.box(0, 42, 40, 12, 0, 12, pale); arches(0, 48.1, 34, 1, 5, 9, 5);
        return done(0);
      }
      case 'ca_citystars': {   // 城市之星：2004 年开业的大型购物中心，玻璃中庭与几座酒店、办公塔楼
        const gl = glass(120, 0xb9c6cc);
        K.box(0, 0, 290, 200, 0, 22, c('cream')); K.box(0, 0, 292, 202, 22, 1, w); K.box(0, 0, 160, 50, 22, 8, K.glass);
        K.box(-110, -70, 40, 34, 0, 120, gl); K.box(110, -70, 40, 34, 0, 96, gl); K.box(-110, 70, 34, 30, 0, 80, glass(80, 0xc4b89c)); K.box(110, 70, 34, 30, 0, 72, glass(72, 0xc4b89c));
        for (const [x, z, h] of [[-110, -70, 120], [110, -70, 96]]) K.box(x, z, 42, 36, h, 3, w);
        return done(-30);
      }
      case 'ca_nmec': {   // 埃及文明博物馆：福斯塔特湖边的现代建筑，长长的方形展厅与一座方塔，屋顶开有天窗
        K.box(0, 0, 210, 160, 0, .3, K.paving); K.box(0, 0, 180, 120, 0, 22, c('cream')); K.box(0, 0, 182, 122, 22, 1.2, c('tan'));
        for (let j = -4; j <= 4; j++) K.box(j * 18, 0, 6, 110, 23.2, 2.5, K.glass);
        K.box(70, -50, 26, 26, 0, 46, c('tan')); K.box(70, -50, 22, 22, 46, 4, K.glass);
        K.box(-70, 70, 60, 14, 0, 9, K.glass);
        return done(-20);
      }
      case 'ca_gem': {   // 大埃及博物馆：金字塔北面的巨型展馆，正面是倾斜的半透明雪花石膏墙，刻着三角形的分形纹样，屋顶朝金字塔方向坡下去
        const al = c('pale'), cr = c('cream');
        K.box(0, 0, 600, 420, 0, .3, K.paving);
        const front = [[-280, -170], [280, -170], [250, 160], [-250, 160]];
        prism(front, 0, 6, cr);
        // 屋面：东北高、西南低的一整片坡顶
        const H0 = 36, H1 = 10, yAt = z => H0 + (H1 - H0) * (z + 170) / 330;
        B.quad([-280, yAt(-170), -170], [280, yAt(-170), -170], [250, yAt(160), 160], [-250, yAt(160), 160], cr);
        for (const s of [-1, 1]) B.quad([s * 280, 6, -170], [s * 250, 6, 160], [s * 250, yAt(160), 160], [s * 280, yAt(-170), -170], cr);
        B.quad([-250, 6, 160], [250, 6, 160], [250, yAt(160), 160], [-250, yAt(160), 160], cr);
        B.quad([280, 6, -170], [-280, 6, -170], [-280, yAt(-170), -170], [280, yAt(-170), -170], al);   // 正面的雪花石膏墙
        for (let j = 0; j < 8; j++) { const x0 = -280 + j * 70, x1 = x0 + 70; K.rod([x0, 6, -171], [(x0 + x1) / 2, H0, -171], .8, c('tan')); K.rod([(x0 + x1) / 2, H0, -171], [x1, 6, -171], .8, c('tan')); K.rod([x0 + 17.5, 21, -171], [x1 - 17.5, 21, -171], .6, c('tan')); }
        K.taper(0, -200, 3, 3, 2, 2, .3, 26, c('granite')); K.taper(0, -200, 2, 2, .1, .1, 26.3, 2, c('gold'));   // 门前悬空的拉美西斯二世方尖碑
        K.box(0, -230, 160, 40, 0, .5, c('lawn'));
        return done(-35);
      }
    }
    return null;
  });

  // ---------------- 圣保罗（v3.0） ----------------
  // 塔楼与摩天楼按真实高度建，穹顶按一半高度建；朝向按街道走向估计
  cities.sp = city((K, X, id) => {
    const { B, c, glass, done, colX, gable, arches, revolve, band, spire, prism, ribs, rings, extrudeX } = X, w = K.white;
    const cream = c('cream'), stone = c('lime');
    switch (id) {
      case 'sp_se': {   // 圣保罗主教座堂：1954 年落成的新哥特式大教堂，长约 111 米，正面两座约 92 米的尖塔，十字交叉处是文艺复兴式的大穹顶
        const g = c('granite'); K.box(0, 0, 124, 64, 0, .3, K.paving);
        K.box(-6, 0, 96, 36, 0, 24, g); gable(-6, 0, 36, 96, 24, 10, c('lead'), PI / 2);
        for (const s of [-1, 1]) K.box(-6, s * 23, 80, 10, 0, 14, g);   // 侧廊
        K.box(-6, 0, 30, 52, 0, 26, g); gable(-6, 0, 30, 52, 26, 9, c('lead'));   // 耳堂
        for (const s of [-1, 1]) { K.box(46, s * 13, 14, 14, 0, 58, g); K.taper(46, s * 13, 14, 14, 10, 10, 58, 6, g); spire(46, s * 13, 10, 64, 28, c('lead')); for (const q of [-1, 1]) for (const r of [-1, 1]) spire(46 + q * 6, s * 13 + r * 6, 1.6, 58, 8, g); }
        arches(53.2, 0, 1, 2, 8, 16, 1, PI / 2, K.dark); arches(53.2, 0, 1, 20, 7, 7, 1, PI / 2, c('blue'));   // 正门与玫瑰窗
        K.cyl(-6, 0, 13, 26, 10, g, 13, 16); K.dome(-6, 0, 14, 14, 36, 10, c('copper')); K.cyl(-6, 0, 2.6, 46, 5, g, 2.6, 8); K.rod([-6, 51, 0], [-6, 55, 0], .3, c('gold'));
        return done();
      }
      case 'sp_patio': {   // 学院广场：1554 年耶稣会士建立圣保罗的地方，白墙红瓦的教堂与学院按殖民时期的样式重建
        K.box(0, 0, 70, 50, 0, .3, K.paving);
        K.box(-8, -6, 46, 22, 0, 9, w); K.roof(-8, -6, 48, 24, 9, 4, c('brick'), .4); K.windows(-8, -6, 44, 22, 2, 5, 9, 1);
        K.box(20, -6, 14, 22, 0, 12, w); gable(20, -6, 14, 22, 12, 5, c('brick')); arches(27.2, -6, 1, 2, 3, 6, 1, PI / 2, K.dark);
        K.box(20, 8, 6, 6, 0, 18, w); K.taper(20, 8, 6.4, 6.4, 1, 1, 18, 4, c('brick'));   // 钟楼
        K.box(-8, 15, 40, 14, 0, .4, c('lawn')); K.tree(-20, 15, 3); K.tree(4, 15, 3);
        return done(-30);
      }
      case 'sp_luz': {   // 卢斯火车站：1901 年由英国人建造的砖砌车站，长长的站房一端是约 50 米高的钟楼，站房后面是铸铁雨棚
        const br = c('brick'); K.box(0, 0, 70, 190, 0, .3, K.paving);
        K.box(-24, 0, 22, 150, 0, 16, br); K.box(-24, 0, 23, 151, 16, 1.2, cream); K.roof(-24, 0, 23, 150, 17.2, 4, c('lead'), .5);
        for (let j = 0; j < 7; j++) K.box(-35.2, -66 + j * 22, .5, 3, 0, 18, cream);   // 立面的米色壁柱
        arches(-35.3, 0, 130, 4, 3, 6, 18, -PI / 2);
        K.box(-24, -58, 12, 12, 0, 46, br); for (const y of [16, 30, 44]) K.box(-24, -58, 12.8, 12.8, y, 1, cream); clock(K, -24, -51.8, 36, 2.6); K.taper(-24, -58, 12, 12, 1.5, 1.5, 47, 10, c('lead'));
        shedOf(K, 1, 40, -90, 90, 12, 8, K.cool, 10);
        return done(-66);
      }
      case 'sp_jp': {   // 儒利奥普雷斯特斯站：1938 年落成的索罗卡巴纳铁路总站，路易十六式的站房与约 70 米的钟楼，1999 年候车大厅改建为圣保罗音乐厅
        K.box(0, 0, 90, 150, 0, .3, K.paving);
        K.box(-20, 0, 40, 120, 0, 22, cream); K.box(-20, 0, 41, 121, 22, 1.4, w); K.windows(-20, 0, 40, 120, 3, 16, 24, 3);
        K.box(-20, 0, 34, 70, 23.4, 9, c('lead'));   // 音乐厅的屋顶
        K.box(-38, 56, 16, 16, 0, 60, cream); for (const y of [22, 40, 58]) K.box(-38, 56, 17, 17, y, 1.2, w); clock(K, -38, 64.6, 48, 2.8); K.taper(-38, 56, 14, 14, 4, 4, 61, 9, c('lead'));
        for (let j = 0; j < 6; j++) K.cyl(-40.6, -20 + j * 8, .9, 0, 18, w, .9, 10);   // 正面柱廊
        shedOf(K, 1, 30, -70, 60, 10, 7, K.cool, 24);
        return done(-66);
      }
      case 'sp_banespa': {   // 阿尔蒂诺·阿兰特斯大厦（巴内斯帕大厦）：1947 年落成，高 161 米，仿帝国大厦的层层收分与顶部尖塔
        const b = c('apricot'), prof = [[0, 46, 46, 44], [44, 38, 38, 76], [76, 30, 30, 104], [104, 22, 22, 124], [124, 15, 15, 140], [140, 9, 9, 148]];
        for (const [lo, ww, dd, hi] of prof) { K.box(0, 0, ww, dd, lo, hi - lo, b); K.windows(0, 0, ww, dd, lo + 1, hi - lo - 2, Math.round(ww / 3), Math.round((hi - lo) / 4)); K.box(0, 0, ww + .8, dd + .8, hi - .8, .8, cream); }
        for (const s of [-1, 1]) { K.box(s * 13, 0, 4, 32, 76, 34, b); K.box(0, s * 13, 32, 4, 76, 34, b); }   // 中段四面的凸起
        spire(0, 0, 4, 148, 13, c('steel'));
        return done(-28);
      }
      case 'sp_italia': {   // 意大利大厦：1965 年落成，46 层、高 165 米，三角形的塔楼立在两条大街的转角，顶层是观景餐厅
        const cc = K.concrete, tri = [[-24, -20], [24, -20], [24, -10], [0, 22], [-8, 22], [-24, 2]];
        prism([[-28, -24], [28, -24], [28, 24], [-28, 24]], 0, 12, cc); K.box(0, 0, 58, 50, 12, .8, w);
        prism(tri, 12, 162, K.glass); for (let y = 15; y < 160; y += 3.5) prism(X.grow(tri, 1.03), y, y + .9, cc);
        prism(X.grow(tri, .8), 162, 165, w);
        return done(-20);
      }
      case 'sp_copan': {   // 科潘大厦：奥斯卡·尼迈耶设计、1966 年落成的波浪形住宅楼，38 层、高约 140 米，整面是白色的水平遮阳板
        const n = 24, A = [], Bk = []; for (let j = 0; j <= n; j++) { const x = -58 + j * 116 / n, z = 9 * Math.sin(j / n * PI * 1.6 - .3); A.push([x, z - 10]); Bk.push([x, z + 10]); }
        const pts = A.concat(Bk.reverse()); prism(pts, 0, 8, K.concrete); prism(pts, 8, 140, K.dark);
        for (let y = 9; y < 140; y += 3.3) prism(X.grow(pts, 1.015), y, y + 1.3, w);
        K.box(10, 34, 110, 30, 0, 8, cream); K.box(10, 34, 112, 32, 8, .8, w);   // 底层的商业裙楼
        return done(-30);
      }
      case 'sp_theatro': {   // 圣保罗市立剧院：1911 年落成，仿巴黎歌剧院的折中主义立面，屋顶有铜绿色的穹顶与塔亭
        const t = c('tan'); K.box(0, 0, 90, 70, 0, .3, K.paving);
        K.box(0, 4, 64, 54, 0, 24, t); K.box(0, 4, 66, 56, 24, 1.4, cream); K.box(0, -6, 40, 30, 25.4, 8, t);
        K.box(0, -28, 50, 12, 0, 20, cream); colX(-20, 20, -34.4, 4, 14, 8, .7, w); arches(0, -34.2, 36, 4, 3, 7, 5, PI, K.dark);
        K.cyl(0, 14, 13, 25.4, 6, t, 13, 16); K.dome(0, 14, 13.5, 13.5, 31, 7, c('copper'));
        for (const s of [-1, 1]) { K.box(s * 24, -26, 10, 10, 20, 8, t); K.dome(s * 24, -26, 6, 6, 28, 5, c('copper')); K.rod([s * 24, 33, -26], [s * 24, 36, -26], .2, c('gold')); }
        return done(-35);
      }
      case 'sp_mercado': {   // 市立市场：1933 年落成的大型市场，砖石外墙、四角塔楼和彩色玻璃窗，屋顶是几道连续的拱顶
        const t = c('tan'); K.box(0, 0, 140, 90, 0, .3, K.paving);
        K.box(0, 0, 124, 76, 0, 14, t); K.box(0, 0, 126, 78, 14, 1, cream);
        for (let j = 0; j < 4; j++) { const x = -45 + j * 30; shedOf(K, 1, 28, -36, 36, 8, 15, K.cool, x); }
        for (const a of [-1, 1]) for (const q of [-1, 1]) { K.box(a * 62, q * 38, 12, 12, 0, 22, t); K.dome(a * 62, q * 38, 6.5, 6.5, 22, 5, c('copper')); }
        for (const s of [-1, 1]) arches(0, s * 38.2, 100, 3, 4, 9, 9, s > 0 ? 0 : PI, c('blue'));
        return done(-35);
      }
      case 'sp_masp': {   // 圣保罗艺术博物馆：丽娜·博·巴尔迪设计、1968 年落成，展馆由两道红色混凝土大梁吊在空中，下面是 74 米跨度的空旷广场
        const r = c('red'); K.box(0, 0, 80, 40, 0, .3, K.paving);
        for (const a of [-1, 1]) for (const q of [-1, 1]) K.box(a * 36, q * 13, 3.6, 3, 0, 24, r);
        for (const q of [-1, 1]) { K.box(0, q * 13, 75.6, 3, 21, 3, r); K.box(0, q * 13, 75.6, 3, 7, 1.6, r); }
        K.box(0, 0, 70, 26, 8.6, 12, K.glass); K.box(0, 0, 71, 27, 8.6, .8, K.concrete); K.box(0, 0, 71, 27, 20.2, .8, K.concrete);
        return done(-36);
      }
      case 'sp_obelisco': {   // 圣保罗方尖碑：纪念 1932 年护宪革命，1970 年落成，高 72 米，立在伊比拉普埃拉公园门前
        K.box(0, 0, 24, 24, 0, .3, K.paving); K.box(0, 0, 14, 14, .3, 3, c('granite'));
        K.taper(0, 0, 8, 8, 3, 3, 3.3, 66, stone); K.taper(0, 0, 3, 3, .2, .2, 69.3, 3, stone);
        return done(0);
      }
      case 'sp_oca': {   // 伊比拉普埃拉公园奥卡馆：尼迈耶设计的白色扁穹顶展馆，直径约 76 米，墙上开着一圈圆窗
        K.box(0, 0, 80, 80, 0, .3, K.paving); K.dome(0, 0, 38, 38, 0, 8.5, w);
        for (let j = 0; j < 16; j++) { const a = j / 16 * TAU; K.sphere(cos(a) * 33, sin(a) * 33, 4, 1.6, 1, 1.6, K.dark); }
        for (let j = 0; j < 4; j++) K.tree(-30 + j * 20, 38, 4);
        return done(0);
      }
      case 'sp_ipiranga': {   // 伊皮兰加博物馆（保利斯塔博物馆）：1890 年建成的新古典主义宫殿，立在巴西宣布独立的山坡上，门前是法式花园
        K.box(0, 0, 130, 60, 0, .3, K.paving);
        K.box(0, -12, 120, 24, 0, 20, cream); K.windows(0, -12, 118, 24, 2, 15, 30, 2); K.cornice(0, -12, 120, 24, 20);
        K.box(0, -10, 30, 30, 0, 25, cream); K.cornice(0, -10, 30, 30, 25); colX(-10, 10, 5.4, 4, 14, 6, .7, w); gable(0, 4, 26, 4, 18, 4, w, 0);
        for (const s of [-1, 1]) { K.box(s * 54, -10, 14, 28, 0, 23, cream); K.cornice(s * 54, -10, 14, 28, 23); }
        K.box(0, 20, 90, 22, 0, .4, c('lawn')); for (const s of [-1, 1]) K.box(s * 22, 20, 18, 4, .4, .3, c('water')); K.cyl(0, 20, 5, .4, .6, c('water'), 5, 16);
        return done(-18);
      }
      case 'sp_morumbi': {   // 莫伦比体育场：1960 年启用的大型混凝土碗形球场，圣保罗足球俱乐部的主场
        const rx = 132, rz = 116; bowlOf(K, X, rx, rz, 34, c('red'), false);
        band(rx * 1.02, rz * 1.02, 34, rx * 1.02, rz * 1.02, 0, K.concrete);
        for (let j = 0; j < 40; j++) { const a = j / 40 * TAU; K.rod([cos(a) * rx * 1.03, 0, sin(a) * rz * 1.03], [cos(a) * rx * 1.03, 34, sin(a) * rz * 1.03], .8, K.concrete); }
        return done(-10);
      }
      case 'sp_pacaembu': {   // 帕卡恩布体育场：1940 年启用的装饰艺术风格球场，马蹄形看台嵌在山谷里，正门里是足球博物馆
        const rx = 110, rz = 86; bowlOf(K, X, rx, rz, 18, c('yellow'), true);
        K.box(0, -rz - 6, 120, 14, 0, 16, cream); K.box(0, -rz - 6, 122, 16, 16, 1, w);
        for (let j = 0; j < 9; j++) K.box(-48 + j * 12, -rz - 13.2, 2, .6, 0, 16, w);   // 立面的竖条
        K.box(0, -rz - 6, 24, 16, 0, 22, cream); K.box(0, -rz - 6, 25, 17, 22, 1, w);
        return done(5);
      }
      case 'sp_memorial': {   // 拉丁美洲纪念馆：尼迈耶设计、1989 年落成的白色混凝土建筑群，弧形的屋面与广场上一只张开的巨手雕塑
        K.box(0, 0, 300, 200, 0, .3, K.paving);
        const arc = (x0, x1, z, r, h) => extrudeX(Array.from({ length: 13 }, (_, j) => { const t = j / 12 * PI; return [z + cos(t) * r, sin(t) * h]; }), x0, x1, w);
        arc(-120, -40, -40, 30, 18); arc(-20, 60, -50, 24, 14); arc(80, 130, 40, 20, 12);
        K.box(-60, 50, 70, 40, 0, 10, w); K.box(-60, 50, 72, 6, 10, 4, w);
        K.box(60, 20, 8, 6, 0, 1, K.concrete); K.box(60, 20, 4, 2, 1, 7, w); for (let j = 0; j < 5; j++) K.box(56.6 + j * 1.7, 20, 1.2, 1.6, 8, 3 - Math.abs(j - 2) * .4, w);   // 巨手
        K.rod([-20, 6, 0], [40, 6, 10], 3, w);   // 连接两片广场的步行桥
        return done(-15);
      }
      case 'sp_cenu': {   // 联合国企业中心：1999 年起陆续落成的三座玻璃塔楼，北塔高约 158 米，是贝里尼一带的地标
        const g = glass(158, 0x6f8fa0); K.box(0, 0, 120, 90, 0, 12, K.concrete); K.box(0, 0, 122, 92, 12, .8, w);
        K.box(-28, -18, 36, 36, 12, 146, g); ribs(36, 36, 12, 158, 6, K.white, -28, -18, .5); K.box(-28, -18, 26, 26, 158, 4, w);
        K.box(30, 10, 32, 30, 12, 98, g); K.box(30, 10, 22, 20, 110, 4, w);
        K.box(-20, 30, 30, 24, 12, 54, g);
        return done(-30);
      }
      case 'sp_estaiada': {   // 奥克塔维奥·弗里亚斯·德奥利韦拉大桥：2008 年落成的斜拉桥，138 米高的 X 形主塔，两条弯曲的桥面从塔下交叉而过
        // 桥面是地面图上的两条匝道（OSM 只写了 loc_name，按通用桥沿真实道路生成，车辆也在上面行驶）；模型只有主塔和拉索。
        // 两条桥面的走向取自 OSM（米，相对主塔，x 向东、z 向南，不旋转）；拉索落在桥面上，高度与通用桥的桥面一致（约 9 米，显示时放大 2 倍）
        const cc = K.white, s = c('steel'), DECK = 9;
        const decks = [[[242, 34], [125, -5], [47, -5], [-78, 49], [-176, 174]], [[-90, -240], [-43, -76], [0, -21], [78, 38], [261, 77]]];
        for (const q of [-1, 1]) K.rod([q * 16, 0, q * 7], [-q * 6, 138, -q * 3], 2.6, cc);   // X 形主塔（两根斜腿在塔顶以下交叉）
        K.box(0, 0, 40, 18, 0, 3, K.concrete);
        const along = function (pl, d) { let acc = 0; for (let i = 0; i + 1 < pl.length; i++) { const a = pl[i], b = pl[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc + L >= d) { const t = (d - acc) / L; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; } acc += L; } return pl[pl.length - 1]; };
        decks.forEach(function (pl, k) {
          // 离主塔最近处，前后各 8 根拉索，越远挂得越高
          let best = 0, bd = 1e9, tot = 0; for (let d = 0; ; d += 5) { const p = along(pl, d), r = Math.hypot(p[0], p[1]); if (r < bd) { bd = r; best = d; } tot = d; if (p === pl[pl.length - 1]) break; }
          for (const sd of [-1, 1]) for (let j = 1; j <= 8; j++) { const d = best + sd * (20 + j * 16); if (d < 0 || d > tot) continue; const p = along(pl, d); K.rod([(k ? 1 : -1) * 1.5, 70 + j * 7, 0], [p[0], DECK, p[1]], .25, s); }
        });
        return done(0);
      }
      case 'sp_arena': {   // 科林蒂安竞技场：为 2014 年世界杯开幕战建造，西侧是整面玻璃幕墙的主看台，屋顶罩住全部座位
        const rx = 132, rz = 112; bowlOf(K, X, rx, rz, 30, c('lead'), false);
        band(rx * 1.03, rz * 1.03, 44, rx * .72, rz * .72, 42, c('silver'), 48);
        band(rx * 1.03, rz * 1.03, 44, rx * 1.03, rz * 1.03, 0, K.concrete, 48);
        K.box(-rx - 4, 0, 10, 150, 0, 46, glass(46, 0x8aa4b0)); K.box(-rx - 4, 0, 12, 152, 46, 1.5, w);
        return done(0);
      }
    }
    return null;
  });

  // ---------------- 校园的标志建筑（放在校园布局正中的预留轴线上） ----------------
  // ---------------- 南京（v3.1） ----------------
  // 中式建筑用灰瓦（K.slate）、黄琉璃（yellow）、蓝琉璃（blue，中山陵）；高层按实高建，显示时高度 ×2；拱、环按半高
  cities.nj = city((K, X, id, lm) => {
    const { B, c, glass, done, ngon, prism, loft, colX, colZ, win, arches, spire, band } = X, w = K.white;
    const gran = c('granite'), cream = c('cream'), yel = c('yellow'), blue = c('blue'), red = K.red, grey = K.slate, apr = c('apricot');
    // 多层八角塔：n 层，底层半径 r0，每层收 dr，层高 sh，檐色 eave
    const pagoda = (x, z, n, r0, dr, sh, body, eave, y0 = 0) => { let y = y0; for (let i = 0; i < n; i++) { const r = r0 - i * dr; K.cyl(x, z, r, y, sh * .78, body, r, 8); K.cyl(x, z, r + 1.8, y + sh * .78, sh * .22, eave, r + .4, 8); y += sh; } K.cyl(x, z, 1, y, 3, eave, 1, 8); K.rod([x, y + 3, z], [x, y + 8, z], .3, K.gold); return y + 8; };
    // 重檐殿：x,z 中心，宽 w（沿 x）、深 d，墙高 h，屋顶色 roof
    const hall2 = (x, z, ww, d, h, wall, roof, y = 0) => { K.box(x, z, ww, d, y, h, wall); K.columns(x, z, ww * .96, d + .8, y, h - .4, Math.max(4, Math.round(ww / 5)), wall); K.roof(x, z, ww + 5, d + 5, y + h, 3, roof, 1); K.box(x, z, ww * .74, d * .7, y + h + 2, 3, wall); K.roof(x, z, ww * .8 + 4, d * .76 + 4, y + h + 5, 6, roof, 1.2); };
    const hall1 = (x, z, ww, d, h, wall, roof, y = 0) => { K.box(x, z, ww, d, y, h, wall); K.roof(x, z, ww + 4, d + 4, y + h, Math.min(7, d * .35), roof, 1.1); };
    switch (id) {
      case 'nj_zsl': {   // 中山陵：沿中轴线自南向北升高——博爱坊、墓道、陵门、碑亭、石阶平台，顶端是蓝琉璃瓦、白花岗石的祭堂（局部 +x 朝南）
        K.box(300, 0, 4, 22, 0, 9, gran); K.roof(300, 0, 7, 24, 9, 2, blue, .8);
        K.box(240, 0, 110, 26, 0, .3, K.paving); for (let x = 190; x <= 290; x += 20) for (const s of [-1, 1]) K.tree(x, s * 20, 5);
        hall1(172, 0, 16, 30, 9, gran, blue); hall1(136, 0, 13, 13, 9, gran, blue);
        for (let j = 0; j < 8; j++) { const x = 110 - j * 38, y = j * 2.6; K.box(x, 0, 40, 44 - j * 1.5, y, 2.6, gran); }
        K.box(-205, 0, 70, 70, 0, 21, gran); K.steps(-205, 0, 74, 74, 3, 1.2);
        K.box(-205, 0, 28, 32, 21, 14, w); K.windows(-205, 0, 28, 32, 22, 11, 5, 2); K.roof(-205, 0, 34, 38, 35, 3, blue, 1); K.box(-205, 0, 24, 26, 38, 3, w); K.roof(-205, 0, 30, 32, 41, 6, blue, 1.2);
        K.dome(-236, 0, 10, 10, 21, 7, gran);
        for (const s of [-1, 1]) for (let x = -170; x <= 100; x += 30) K.tree(x, s * 34, 6);
        return done();
      }
      case 'nj_mxl': {   // 明孝陵：神道尽头的方城与明楼，后面是树木覆盖的圆形宝顶（局部 +x 朝南）
        K.dome(-95, 0, 72, 72, 0, 16, c('lawn')); for (let j = 0; j < 14; j++) { const a = j / 14 * TAU; K.tree(-95 + cos(a) * 46, sin(a) * 46, 7); }
        K.box(-25, 0, 64, 34, 0, 13, gran); win(-25, 17.2, 0, 7, 9, 0, K.dark);
        K.box(-25, 0, 40, 20, 13, 8, red); K.roof(-25, 0, 46, 26, 21, 6, yel, 1.1);
        K.box(45, 0, 64, 42, 0, 3, gran); for (let a = -24; a <= 24; a += 8) for (const q of [-14, 0, 14]) K.cyl(45 + a, q, 1.1, 3, .8, gran, 1.1, 8);
        hall1(112, 0, 10, 46, 7, red, yel);
        for (const s of [-1, 1]) { K.box(30, s * 60, 220, 2.4, 0, 5, red); }
        return done();
      }
      case 'nj_lgt': {   // 灵谷塔：九层八角钢筋混凝土塔，绿琉璃瓦檐，外有回廊
        K.cyl(0, 0, 14, 0, 2, gran, 14, 8); pagoda(0, 0, 9, 8, .32, 6.2, cream, K.tile, 2);
        return done();
      }
      case 'nj_bridge': {   // 南京长江大桥：十孔钢桁梁正桥，上层公路、下层铁路；两岸桥头堡顶上是三面红旗（局部 +x 朝南岸，桥面与引桥由程序沿道路生成）
        const st = c('steel'), deck = 21, bot = 13, span = 160, half = 800, tz = 9.5;
        for (let j = 0; j <= 10; j++) { const x = -half + j * span; K.box(x, 0, 14, 26, 0, bot, gran); K.box(x, 0, 16, 28, bot - 1, 1, K.concrete); }
        for (const q of [-tz, tz]) for (let j = 0; j < 20; j++) {
          const x0 = -half + j * span / 2, x1 = x0 + span / 2;
          K.rod([x0, deck, q], [x1, deck, q], .7, st); K.rod([x0, bot, q], [x1, bot, q], .8, st);
          K.rod([x0, bot, q], [x1, deck, q], .4, st); K.rod([x0, deck, q], [x0, bot, q], .35, st);
        }
        K.box(0, 0, half * 2, tz * 2 - 2, bot + .2, .8, K.dark);   // 下层铁路桥面
        for (let j = 0; j <= 20; j++) { const x = -half + j * span / 2; K.rod([x, deck, -tz], [x, deck, tz], .3, st); }
        for (const s of [-1, 1]) for (const q of [-1, 1]) {   // 桥头堡：路两侧各一座高堡
          const x = s * (half + 26), z = q * 17;
          K.box(x, z, 14, 12, 0, 28, cream); K.windows(x, z, 14, 12, 3, 22, 3, 6); K.box(x, z, 15, 13, 28, 1.2, w);
          for (let k = -1; k <= 1; k++) { K.box(x + k * 3.6, z, 1.4, 1.4, 29.2, 3, red); K.rod([x + k * 3.6, 32, z], [x + k * 3.6 + s * 4, 35, z], 1.1, red); }
        }
        return done();
      }
      case 'nj_zifeng': {   // 紫峰大厦：三角形平面的超高层，逐段收分，顶部尖塔，旁边两栋裙楼（450 米）
        const g = glass(450, 0x8ea6b8), tri = (s) => [[-s * .5, s * .38], [s * .5, s * .38], [0, -s * .58]];
        K.box(-24, 38, 92, 34, 0, 24, K.glass); K.box(36, -30, 40, 30, 0, 36, K.glass);
        loft(tri(60), 0, tri(54), 200, g); loft(tri(54), 200, tri(44), 330, g); loft(tri(44), 330, tri(30), 381, g);
        for (const y of [200, 330]) prism(tri(y === 200 ? 56 : 46), y, y + 1.5, w);
        K.rod([0, 381, 0], [0, 450, 0], 1.2, w);
        return done();
      }
      case 'nj_jinling': {   // 金陵饭店：1983 年落成的 37 层方塔，曾是全国最高楼，顶上是圆形旋转餐厅
        const g = glass(110, 0xb7c3c9); K.box(0, 22, 96, 36, 0, 14, c('lime')); K.box(0, 22, 98, 38, 14, 1, w);
        K.box(0, -8, 32, 32, 0, 100, g); X.ribs(32, 32, 14, 100, 8, w, 0, -8, .4); K.box(0, -8, 33, 33, 100, 1.2, w);
        K.cyl(0, -8, 17, 101, 7, K.glass, 17, 24); K.cyl(0, -8, 17.4, 108, 1.2, w, 17.4, 24);
        return done();
      }
      case 'nj_zongtongfu': {   // 总统府：南端西式门楼，中轴线上一进进的殿堂，北端是五层的子超楼，西侧煦园（局部 +x 朝北）
        K.box(-168, 0, 10, 46, 0, 13, cream); arches(-168, 0, 26, 0, 6, 9, 3, PI / 2, K.dark); K.box(-168, 0, 11, 47, 13, 1, w); K.box(-168, 0, 6, 12, 14, 5, cream);
        for (const x of [-110, -50, 10, 70]) hall1(x, 0, 24, 36, 7, red, grey);
        K.box(140, 0, 26, 44, 0, 21, c('tan')); K.windows(140, 0, 24, 44, 2, 18, 9, 5); K.box(140, 0, 27, 45, 21, 1, w);
        K.cyl(-40, -90, 26, 0, .3, c('water'), 16, 20); for (const [x, z] of [[-90, -100], [10, -110], [-60, -70], [60, -90]]) K.tree(x, z, 7);
        for (const s of [-1, 1]) K.box(0, s * 118, 340, 2, 0, 5, grey);
        return done();
      }
      case 'nj_fzm': {   // 夫子庙：秦淮河北岸的大成殿（重檐）与棂星门，门前泮池，河对岸是长长的照壁
        // 按 OSM：大成殿在北，棂星门、泮池（秦淮河北岸）在南，照壁在河南岸，殿到照壁约 72 m
        hall2(0, -30, 34, 20, 10, red, grey); K.box(0, -30, 40, 26, 0, 1.2, gran);
        hall1(-38, -22, 12, 40, 6, red, grey); hall1(38, -22, 12, 40, 6, red, grey);
        for (let k = -2; k <= 2; k++) { K.box(k * 7, 2, 1.2, 1.2, 0, 7, gran); } K.box(0, 2, 30, 1, 6.4, 1, gran);
        K.cyl(0, 18, 30, 0, .25, c('water'), 7, 24);
        K.box(0, 42, 64, 2.4, 0, 7, red); K.box(0, 42, 66, 3, 7, 1, grey);
        return done();
      }
      case 'nj_zhonghuamen': {   // 中华门：明城墙最大的瓮城，三道内瓮城一道道套住，城门洞深长（局部 +x 朝北）
        const t = 10, Wd = 118, Lx = 128;
        for (const q of [-1, 1]) K.box(0, q * (Wd / 2 - t / 2), Lx, t, 0, 21, gran);
        for (const x of [-Lx / 2 + t / 2, -18, 16, 44, Lx / 2 - t / 2]) { K.box(x, 0, t, Wd, 0, x === -Lx / 2 + t / 2 || x === Lx / 2 - t / 2 ? 21 : 18, gran); win(x + t / 2 + .1, 0, 0, 7, 10, PI / 2, K.dark); win(x - t / 2 - .1, 0, 0, 7, 10, -PI / 2, K.dark); }
        for (let x = -60; x <= 60; x += 6) for (const q of [-1, 1]) K.box(x, q * (Wd / 2 - 1), 3, 2, 21, 1.6, gran);
        return done();
      }
      case 'nj_jms': {   // 鸡鸣寺：鸡笼山上黄墙灰瓦的古寺，层层殿宇，最高处是七层药师佛塔
        K.box(0, 0, 200, 150, 0, 3, gran); K.box(-10, 0, 150, 110, 3, 3, gran);
        for (const q of [-1, 1]) { K.box(0, q * 74, 196, 2, 3, 5, apr); K.box(q * 98, 0, 2, 146, 3, 5, apr); }
        hall2(-40, 0, 26, 16, 7, apr, grey, 6); hall1(10, 20, 22, 14, 6, apr, grey, 6); hall1(10, -26, 22, 14, 6, apr, grey, 6); hall1(-80, 0, 14, 24, 5, apr, grey, 3);
        pagoda(55, 0, 7, 6.5, .45, 5.6, apr, grey, 6);
        return done();
      }
      case 'nj_museum': {   // 南京博物院：1948 年落成的仿辽式大殿（老大殿），高台重檐；两侧是 2013 年扩建的特展馆与艺术馆（局部 +x 朝北）
        K.box(60, 0, 100, 70, 0, 6, gran); K.steps(10, 0, 10, 50, 6, 6);
        hall2(60, 0, 64, 28, 13, red, c('brown'), 6);
        K.box(-40, 0, 120, 70, 0, .3, K.paving);
        for (const q of [-1, 1]) { K.box(10, q * 112, 150, 52, 0, 12, K.glass); K.box(10, q * 112, 152, 54, 12, 1, c('lead')); }
        return done();
      }
      case 'nj_wcm': {   // 午朝门：明故宫遗址的宫门台基，五个券门，城楼已毁，后面是成排的柱础遗址
        K.box(-40, 0, 26, 104, 0, 10, gran); for (let k = -2; k <= 2; k++) win(-26.9, k * 18, 0, 7, 7.5, PI / 2, K.dark);
        for (let x = 0; x <= 90; x += 10) for (let z = -40; z <= 40; z += 10) K.box(x, z, 2.4, 2.4, 0, .6, gran);
        for (const s of [-1, 1]) for (let x = -10; x <= 100; x += 22) K.tree(x, s * 52, 6);
        return done();
      }
      case 'nj_ctg': {   // 朝天宫：明清建筑群，南端万仞宫墙、棂星门，中轴上大成门、大成殿与崇圣殿，北端敬一亭（局部 +x 朝北）
        K.box(-160, 0, 3, 80, 0, 8, red); K.box(-160, 0, 4, 82, 8, 1, grey);
        for (let k = -2; k <= 2; k++) K.box(-128, k * 8, 1.2, 1.2, 0, 7, gran);
        hall1(-80, 0, 12, 40, 7, red, yel); hall2(-10, 0, 30, 46, 10, red, yel, 1.5); K.box(-10, 0, 36, 52, 0, 1.5, gran); hall1(60, 0, 18, 36, 7, red, yel); hall1(120, 0, 12, 14, 6, red, yel, 4); K.box(120, 0, 30, 30, 0, 4, gran);
        for (const q of [-1, 1]) { K.box(-20, q * 122, 300, 2, 0, 6, red); hall1(-10, q * 40, 40, 12, 5, red, grey); }
        for (const [x, z] of [[-110, -60], [-110, 60], [90, -70], [90, 70]]) K.tree(x, z, 8);
        return done();
      }
      case 'nj_station': {   // 南京站：玄武湖北岸的长条形玻璃站房，南面大挑檐朝向湖面，北侧站台雨棚沿铁轨（局部 x 沿铁轨）
        K.box(0, -52, 250, 40, 0, 20, K.glass); K.box(0, -56, 270, 56, 20, 2.4, w); colX(-120, 120, -82, 0, 20, 11, .9, w);
        K.box(0, -52, 60, 30, 20, 8, K.glass); K.box(0, -52, 64, 34, 28, 1.4, w);
        for (let j = 0; j < 5; j++) { const z = -14 + j * 18; K.box(0, z, 280, 7, 0, .9, K.concrete); K.box(0, z, 260, 9, 8, .5, w); colX(-120, 120, z, .9, 7.1, 9, .25, w); }
        return done();
      }
      case 'nj_south': {   // 南京南站：高架候车大厅横跨铁轨，深挑檐的大屋面仿中式殿堂，铁轨两侧是长长的站台雨棚（局部 x 沿铁轨）
        const s = c('silver');
        for (let j = 0; j < 12; j++) { const z = -180 + j * 32; K.box(0, z, 440, 9, 0, 1, K.concrete); K.box(0, z, 400, 22, 12, .5, s); colX(-180, 180, z, 1, 11, 9, .5, K.concrete); }
        K.box(0, 0, 200, 400, 13, 18, K.glass); colX(-90, 90, -206, 0, 31, 10, 1.6, w); colX(-90, 90, 206, 0, 31, 10, 1.6, w);
        K.roof(0, 0, 236, 440, 31, 12, s, .4); K.box(0, 0, 90, 300, 43, 3, s);
        return done();
      }
      case 'nj_olympic': {   // 南京奥体中心：主体育场，两道倾斜的红色大拱架起白色屋盖（拱按半高建）
        bowlOf(K, X, 118, 100, 26, c('red'), true);
        const n = 40; for (const s of [-1, 1]) for (let j = 0; j < n; j++) { const a = -160 + j / n * 320, b = a + 320 / n, y = x => 34 * (1 - Math.pow(x / 160, 2)), z = x => s * (86 + 30 * (1 - Math.pow(x / 160, 2))); K.rod([a, y(a), z(a)], [b, y(b), z(b)], 1.6, red); }
        for (let j = 0; j < 48; j++) { const t0 = j / 48 * TAU, t1 = (j + 1) / 48 * TAU, P = (r, t, y) => [cos(t) * 118 * r, y, sin(t) * 100 * r]; B.quad(P(1.02, t0, 27), P(1.02, t1, 27), P(.74, t1, 24), P(.74, t0, 24), w); }
        return done();
      }
      case 'nj_yicc': {   // 南京国际青年文化中心：两栋流线形高塔（315 米、255 米）与波浪形的会议中心
        const g = glass(315, 0xa8bccb), rr = (s) => ngon(s, 24, 0, 0, 0, s * .75);
        const tower = (x, z, s, top) => { loft(rr(s).map(p => [p[0] + x, p[1] + z]), 0, rr(s * .92).map(p => [p[0] + x, p[1] + z]), top * .7, g); loft(rr(s * .92).map(p => [p[0] + x, p[1] + z]), top * .7, rr(s * .55).map(p => [p[0] + x, p[1] + z]), top, g); };
        tower(-110, -30, 24, 315); tower(10, 40, 21, 255);
        for (let k = 0; k < 5; k++) K.cyl(80 + k * 10, -20, 70 - k * 9, 0, 22 - k * 3, w, 52 - k * 7, 32);   // 会议中心：层层收进的白色波浪形屋面
        K.cyl(-50, 10, 40, 0, 12, w, 26, 28);
        return done();
      }
      case 'nj_expo': {   // 南京国际博览中心：河西的长条展馆群，一排拱形屋面，中央入口大厅
        const s = c('silver'), W = 1000, D = 220; K.box(0, 0, W, D, 0, 16, K.glass);
        for (let k = 0; k < 10; k++) { const x0 = -W / 2 + k * W / 10; for (let j = 0; j < 8; j++) { const a = j / 8 * PI, b = (j + 1) / 8 * PI, P = (t, z) => [x0 + W / 20 + cos(t) * W / 21, 16 + sin(t) * 8, z]; B.quad(P(a, -D / 2), P(b, -D / 2), P(b, D / 2), P(a, D / 2), k % 2 ? s : w); } }
        K.box(0, D / 2 + 20, 120, 40, 0, 26, K.glass); K.box(0, D / 2 + 20, 126, 46, 26, 2, w);
        return done();
      }
      case 'nj_yjl': {   // 阅江楼：狮子山顶的明式楼阁，曲尺形平面，红柱黄琉璃瓦，四层重檐
        K.box(0, 0, 56, 40, 0, 4, gran);
        for (let j = 0; j < 4; j++) { const y = 4 + j * 10, s = 1 - j * .14; K.box(0, 0, 36 * s, 22 * s, y, 7.5, red); K.roof(0, 0, 36 * s + 6, 22 * s + 6, y + 7.5, 2.5, yel, 1); }
        K.box(18, 12, 16, 16, 4, 20, red); K.roof(18, 12, 21, 21, 24, 5, yel, 1.1);
        K.roof(0, 0, 18, 12, 44, 6, yel, 1.2);
        return done();
      }
      case 'nj_jinying': {   // 金鹰世界：三栋三角形布局的超高层（368、328、300 米），约 200 米高处由空中连廊相连
        const g = glass(368, 0x9fb4c4); K.box(0, 0, 250, 160, 0, 32, K.glass); K.box(0, 0, 252, 162, 32, 1.4, w);
        const T = [[-62, -36, 368], [62, -36, 328], [0, 50, 300]];
        for (const [x, z, h] of T) { K.taper(x, z, 44, 44, 34, 34, 33, h - 33, g); K.box(x, z, 34, 34, h, 2, w); }
        prism([[-62, -36], [62, -36], [0, 50]], 196, 212, K.glass); prism([[-62, -36], [62, -36], [0, 50]], 212, 213.5, w);
        return done();
      }
      case 'nj_eye': {   // 南京眼步行桥：跨夹江的人行斜拉桥，两座环形「眼睛」塔（环按半高建）
        K.box(0, 0, 700, 8, 6, 1.2, w); for (let x = -330; x <= 330; x += 60) if (Math.abs(x) > 140) K.box(x, 0, 4, 6, 0, 6, K.concrete);
        for (const s of [-1, 1]) { const cx = s * 70, r = 34, n = 28; for (let j = 0; j < n; j++) { const a = j / n * TAU, b = (j + 1) / n * TAU, P = t => [cx + cos(t) * r * .6, 26 + sin(t) * r * .5, 0]; K.rod(P(a), P(b), 1.4, w); }
          for (let k = 1; k <= 6; k++) { const t = PI / 2 + s * k * .22; K.rod([cx + cos(t) * r * .6, 26 + sin(t) * r * .5, 0], [cx + s * k * 24, 7.2, 0], .2, w); K.rod([cx - cos(t) * r * .6 + 0, 26 + sin(t) * r * .5, 0], [cx - s * k * 18, 7.2, 0], .2, w); } }
        return done();
      }
    }
    return null;
  });

  // 佛山（v3.2）：岭南祠庙与园林、陶瓷龙窑、莲花造型的体育场、西樵山南海观音；车站、高楼与会展中心用通用模型
  cities.fs = city((K, X, id) => {
    const { B, c, done, revolve, band } = X, w = K.white, red = K.red, grey = K.slate, gran = c('granite'), brick = c('brick'), water = c('water'), yel = c('yellow');
    const hall1 = (x, z, ww, d, h, wall, roof, y = 0) => { K.box(x, z, ww, d, y, h, wall); K.roof(x, z, ww + 4, d + 4, y + h, Math.min(6, d * .35), roof, 1.1); };
    // 岭南殿堂：硬山墙、灰瓦，屋脊上是彩色陶塑（石湾公仔）
    const lingnan = (x, z, ww, d, h, y = 0) => { hall1(x, z, ww, d, h, red, grey, y); K.box(x, z, ww * .9, 1.4, y + h + Math.min(6, d * .35) - .2, 2.2, yel); for (const s of [-1, 1]) K.box(x + s * ww * .46, z, 1.6, d + 2, y, h + 3, gran); };
    switch (id) {
      case 'fs_zumiao': {   // 佛山祖庙：沿南北中轴线，南端万福台（戏台），往北依次是灵应牌坊、锦香池、三门、前殿与正殿（局部 +z 朝南）
        K.box(0, 0, 92, 172, 0, .3, K.paving);
        hall1(0, 70, 26, 14, 6, red, grey, 1.6); K.box(0, 70, 28, 16, 0, 1.6, gran);
        for (const s of [-1, 1]) K.box(s * 6, 42, 1.4, 1.4, 0, 9, gran); K.box(0, 42, 16, 2.4, 7, 2, red); K.roof(0, 42, 20, 5, 9, 2.4, grey, 1);
        K.cyl(0, 22, 11, 0, .35, water, 7, 24);
        lingnan(0, 0, 42, 10, 7); lingnan(0, -30, 26, 18, 8); lingnan(0, -62, 28, 24, 9.5);
        for (const s of [-1, 1]) { K.box(s * 45, 0, 2, 168, 0, 5, grey); K.tree(s * 34, 50, 7); K.tree(s * 34, 20, 6); }
        return done();
      }
      case 'fs_nfgz': {   // 南风古灶：沿小山坡向上的龙窑（约 34 m，红砖拱顶），上面盖着瓦棚，窑旁是老榕树
        for (let j = 0; j < 10; j++) { const x = -22 + j * 4.6, y = j * .55; K.box(x, 0, 4.8, 4.2, y, 2.4, brick); K.box(x, 0, 4.8, 2.6, y + 2.4, .8, brick); }
        for (let j = 0; j < 5; j++) K.roof(-20 + j * 9.6, 0, 10, 9, 3.6 + j * 1.1, 1.6, grey, 1);
        for (const [x, z, h] of [[-26, 9, 9], [24, -9, 8], [6, 10, 7]]) K.tree(x, z, h);
        return done();
      }
      case 'fs_qinghui': {   // 清晖园：岭南园林，中间水池，船厅、亭榭与回廊环绕，四周高墙
        K.box(0, 0, 146, 116, 0, .3, K.paving); K.cyl(-10, 4, 30, 0, .4, water, 20, 28);
        hall1(30, -28, 22, 12, 6, c('cream'), grey); hall1(-46, -30, 16, 10, 5, red, grey); hall1(-44, 34, 18, 10, 5, c('cream'), grey);
        K.box(22, 18, 14, 6, 0, 4, red); K.roof(22, 18, 16, 8, 4, 2, grey, 1);   // 船厅
        K.cyl(-10, 4, 3, 0, 4, red, 3, 6); K.cyl(-10, 4, 4.6, 4, 2.2, grey, 4.6, 6, .6);   // 水中六角亭
        for (const [x, z] of [[50, 40], [-60, 0], [0, -46], [56, -4], [-24, 44], [-56, -48]]) K.tree(x, z, 8);
        for (const s of [-1, 1]) { K.box(s * 73, 0, 1.6, 116, 0, 4.5, c('pale')); K.box(0, s * 58, 146, 1.6, 0, 4.5, c('pale')); }
        return done();
      }
      case 'fs_lotus': {   // 世纪莲体育中心：圆形主体育场，看台外圈是两层白色膜结构「花瓣」，俯看像一朵莲花（花瓣按半高建）
        K.cyl(0, 0, 152, 0, .4, K.paving, 152, 48);
        K.cyl(0, 0, 100, .4, .25, K.paving, 92, 48); K.box(0, 0, 105, 68, .6, .25, c('lawn')); K.cyl(0, 0, 70, .7, .15, c('red'), 58, 40);
        for (let k = 0; k < 7; k++) band(70 + k * 4.5, 60 + k * 4.5, 1 + k * 2.2, 74.5 + k * 4.5, 64.5 + k * 4.5, 1 + (k + 1) * 2.2, k % 2 ? K.concrete : c('blue'));
        band(104, 94, 16, 104, 94, 0, K.concrete);
        const petal = (a, da, r0, r1, y0, y1, m) => {
          const p = (t, r, y) => [Math.cos(t) * r, y, Math.sin(t) * r * .92];
          const L0 = p(a - da, r0, y0), R0 = p(a + da, r0, y0), L1 = p(a - da * 1.15, (r0 + r1) / 2, (y0 + y1) / 2 + 2), R1 = p(a + da * 1.15, (r0 + r1) / 2, (y0 + y1) / 2 + 2), T = p(a, r1, y1);
          B.quad(L0, R0, R1, L1, m); B.tri(L1, R1, T, m); B.quad(R0, L0, L1, R1, m); B.tri(R1, L1, T, m);
        };
        for (let j = 0; j < 40; j++) { const a = j / 40 * Math.PI * 2; petal(a, .075, 92, 146, 22, 12, w); petal(a + Math.PI / 40, .06, 98, 132, 26, 19, K.concrete); }
        return done();
      }
      case 'fs_guanyin': {   // 西樵山南海观音：花岗岩立像（全高约 62 m，按半高建），莲花座下是方形台基与平台
        K.box(0, 0, 40, 40, 0, .6, gran); K.box(0, 0, 18, 18, .6, 3, gran);
        revolve([[3.6, 8], [4.6, 9.2], [5.4, 8.2]], c('pale'), 16);
        for (let j = 0; j < 16; j++) { const a = j / 16 * Math.PI * 2; K.sphere(Math.cos(a) * 8.6, Math.sin(a) * 8.6, 4.8, 1.8, 1.1, 1.8, c('pale')); }
        revolve([[5.4, 6.6], [8, 6], [12, 5.6], [17, 5], [21, 4.2], [24, 3.6], [26, 2.6], [26.6, 2]], c('pale'), 18);
        K.sphere(0, 0, 28.6, 2.2, 2.2, 2.2, c('pale')); K.sphere(0, 0, 31, 1.2, 1.2, 1.2, c('pale'));
        K.rod([-2.4, 20, 1.6], [-1.2, 24.5, 3.2], .9, c('pale')); K.rod([2.4, 20, 1.6], [1.2, 24.5, 3.2], .9, c('pale'));
        return done();
      }
    }
    return null;
  });

  // 迈阿密（v3.1）：市中心与布里克尔的高楼、南海滩的装饰艺术旅馆、地中海复兴式的老建筑、体育场馆与邮轮码头
  // 洛杉矶（v3.6）：市政厅、市中心的三座高楼、迪士尼音乐厅、联合车站、国会唱片大楼、格里菲斯天文台、好莱坞露天剧场、纪念体育场、
  // 机场主题大楼、索菲体育场与玛丽皇后号；其余地标用通用模型
  cities.la = city((K, X, id) => {
    const { c, glass, done, prism, chamfer, band, arches } = X, w = K.white;
    const cream = c('cream'), pale = c('pale'), tile = c('rust'), steel = c('steel'), silver = c('silver'), lawn = c('lawn'), copper = c('copper'), red = c('red');
    const lit = K.N ? K.lamp : K.dark;
    // 椭圆看台：外墙 rx×rz、高 h，看台由外高内低，场心草坪
    const bowl = (rx, rz, h, inner, seat, wall) => { band(rx, rz, 0, rx, rz, h, wall); band(rx - 2, rz - 2, h, rx * inner, rz * inner, 3, seat); K.cyl(0, 0, rx * inner, 0, .5, lawn, rz * inner, 32); };
    // 竖直平面里的抛物线拱：从 a 到 b（地面两点），拱顶高 h
    const parab = (ax, az, bx, bz, h, y0, r, m, n = 10) => { let p = [ax, y0, az]; for (let j = 1; j <= n; j++) { const t = j / n, q = [ax + (bx - ax) * t, y0 + 4 * h * t * (1 - t), az + (bz - az) * t]; K.rod(p, q, r, m); p = q; } };
    switch (id) {
      case 'la_cityhall': {   // 洛杉矶市政厅：1928 年落成，白色花岗岩与混凝土的塔楼高 138 米，阶梯形的塔顶仿摩索拉斯陵墓，顶上是金字塔尖
        K.box(0, 0, 56, 56, 0, 30, cream); K.windows(0, 0, 56, 56, 3, 26, 10, 6);
        for (const s of [-1, 1]) K.box(s * 22, 0, 12, 56, 30, 8, cream);
        K.box(0, 0, 26, 26, 30, 70, cream); K.windows(0, 0, 26, 26, 32, 66, 5, 16);
        K.box(0, 0, 28, 28, 100, 3, cream); K.box(0, 0, 22, 22, 103, 10, cream);
        for (let j = 0; j < 12; j++) { const a = j / 12 * Math.PI * 2; K.cyl(Math.cos(a) * 9.5, Math.sin(a) * 9.5, .7, 103, 10, cream, .7, 8); }   // 列柱
        K.box(0, 0, 18, 18, 113, 4, cream); K.taper(0, 0, 16, 16, 3, 3, 117, 17, cream); K.rod([0, 134, 0], [0, 138, 0], .4, c('gold'));
        return done();
      }
      case 'la_usbank': {   // 美国银行大厦：1990 年落成的 310 米圆柱形高楼，外墙层层退台，顶上是夜里发光的玻璃冠
        const g = glass(1990, 0xc9c2b4);
        K.cyl(0, 0, 25, 0, 200, g, 25, 28); K.cyl(0, 0, 22, 200, 50, g, 22, 28); K.cyl(0, 0, 18.5, 250, 35, g, 18.5, 24);
        for (const y of [200, 250, 285]) K.cyl(0, 0, y === 200 ? 25.5 : y === 250 ? 22.5 : 19, y - .8, .8, pale, y === 200 ? 25.5 : y === 250 ? 22.5 : 19, 28);
        K.cyl(0, 0, 16, 285, 22, lit, 16, 24); K.cyl(0, 0, 17, 307, 3, pale, 17, 24);
        return done();
      }
      case 'la_aon': {   // 怡安中心：1974 年的 262 米深色玻璃方塔，四角切角
        prism(chamfer(48, 34, 5), 0, 258, glass(1974, 0x5e6a72)); prism(chamfer(48, 34, 5), 258, 262, c('navy'));
        return done();
      }
      case 'la_wilshiregrand': {   // 威尔希尔大酒店中心：2017 年落成，主体为窄长的玻璃板楼，顶部斜切的帆形楼冠和尖顶，总高 335 米
        const g = glass(2017, 0xb8cde0);
        K.box(0, 0, 54, 26, 0, 250, g); K.taper(0, 0, 54, 26, 30, 18, 250, 40, g); K.box(0, 0, 56, 28, 250, 1.5, silver);
        K.rod([0, 290, 0], [0, 335, 0], .9, silver);
        return done();
      }
      case 'la_disney': {   // 华特·迪士尼音乐厅：弗兰克·盖里设计，2003 年落成，不锈钢外墙像一片片鼓起的帆
        K.box(0, 0, 110, 90, 0, 10, cream);
        for (const [x, z, rx, rz, h] of [[-22, -12, 26, 18, 16], [10, -20, 30, 16, 20], [26, 8, 22, 24, 15], [-8, 18, 28, 18, 18], [-34, 22, 14, 12, 10], [36, -26, 12, 10, 9]]) K.dome(x, z, rx, rz, 10, h, silver);
        K.box(0, 0, 40, 30, 10, 18, c('steel'));
        return done();
      }
      case 'la_union': {   // 联合车站：1939 年的西班牙殖民复兴式车站，白墙红瓦，候车大厅旁立着钟塔
        K.box(0, 0, 190, 30, 0, 14, cream); K.roof(0, 0, 192, 32, 14, 6, tile);
        K.box(-30, 0, 50, 40, 0, 18, cream); K.roof(-30, 0, 52, 42, 18, 7, tile);
        arches(-30, 20.1, 40, 2, 6, 10, 5, 0, K.dark);
        K.box(10, -6, 11, 11, 0, 38, cream); K.taper(10, -6, 12, 12, 2, 2, 38, 8, tile); K.box(10, -0.4, 4, .3, 30, 4, pale);
        return done();
      }
      case 'la_capitol': {   // 国会唱片大楼：1956 年的 13 层圆楼，一圈圈遮阳板像一摞唱片，楼顶的尖塔闪着红灯
        K.cyl(0, 0, 9.5, 0, 40, glass(1956, 0xd8d4cc), 9.5, 24);
        for (let y = 3; y <= 39; y += 3) K.cyl(0, 0, 11.5, y, .4, pale, 11.5, 28);
        K.cyl(0, 0, 6, 40, 3, pale, 6, 16); K.rod([0, 43, 0], [0, 58, 0], .35, steel); K.box(0, 0, .9, .9, 57, 1.2, red);
        return done();
      }
      case 'la_observatory': {   // 格里菲斯天文台：1935 年的装饰艺术风格建筑，中央铜绿色的天象厅穹顶，两侧各有一座望远镜圆顶，门前立着天文学家纪念碑
        K.box(0, 4, 70, 26, 0, 10, cream); K.box(0, 4, 30, 30, 0, 12, cream);
        K.cyl(0, 4, 11, 12, 3, cream, 11, 24); K.dome(0, 4, 11, 11, 15, 5.5, copper);
        for (const s of [-1, 1]) { K.cyl(s * 31, 4, 6, 10, 3, cream, 6, 20); K.dome(s * 31, 4, 6, 6, 13, 3, copper); }
        K.taper(0, -22, 3, 3, 1, 1, 0, 12, cream);
        return done();
      }
      case 'la_bowl': {   // 好莱坞露天剧场：山坳里的扇形看台，舞台上是一道道同心拱环组成的白色贝壳顶
        for (let k = 0; k < 6; k++) { const r = 22 - k * 2.6, z = 40 - k * 2.2, n = 14; let p = [-r, 0, z]; for (let j = 1; j <= n; j++) { const a = Math.PI * (1 - j / n), q = [Math.cos(a) * r, Math.sin(a) * r * .55, z]; K.rod(p, q, 1.1, w); p = q; } }
        K.box(0, 40, 46, 14, 0, 1.5, pale);
        prism([[0, 40]].concat(Array.from({ length: 9 }, (_, j) => { const a = Math.PI * (1.15 + j * .7 / 8); return [Math.cos(a) * 52, 40 + Math.sin(a) * 52]; })), 0, 1.2, c('tan'));   // 向北的扇形看台
        return done();
      }
      case 'la_coliseum': {   // 洛杉矶纪念体育场：1923 年的椭圆形大碗，东端是拱廊式的柱廊入口，顶上是 1932、1984 年奥运会的火炬台
        bowl(140, 100, 22, .62, c('red'), K.concrete);
        K.box(130, 0, 14, 80, 0, 24, cream); arches(137.1, 0, 70, 2, 7, 16, 7, Math.PI / 2, K.dark);
        K.box(130, 0, 12, 12, 24, 8, cream); K.cyl(130, 0, 2.5, 32, 3, c('gold'), 3.5, 12); K.box(130, 0, 2, 2, 35, 3, c('orange'));
        return done();
      }
      case 'la_theme': {   // 洛杉矶机场主题大楼：1961 年的「飞碟」，两道交叉的抛物线拱撑起一个圆盘餐厅，拱高 41 米
        K.cyl(0, 0, 4, 0, 22, w, 4, 16);
        K.cyl(0, 0, 20, 20, 2, w, 20, 32); K.cyl(0, 0, 18, 22, 3, glass(1961, 0xd8e8f0), 18, 32); K.cyl(0, 0, 20, 25, 1, w, 20, 32);
        parab(-36, -24, 36, 24, 41, 0, 1.2, w); parab(-36, 24, 36, -24, 41, 0, 1.2, w);
        return done();
      }
      case 'la_sofi': {   // 索菲体育场：2020 年落成，下沉的看台上罩着一张巨大的半透明 ETFE 屋面，屋顶中央有一圈环形大屏
        bowl(130, 105, 10, .55, c('navy'), K.concrete);
        prism(chamfer(380, 300, 70), 34, 37, c('silver'));
        for (const [x, z] of [[-170, -120], [170, -120], [-170, 120], [170, 120], [0, -145], [0, 145]]) K.rod([x, 0, z], [x * .95, 34, z * .95], 1.8, steel);
        K.cyl(0, 0, 46, 22, 10, K.N ? K.lamp : c('steel'), 46, 32);
        return done();
      }
      case 'la_queenmary': {   // 玛丽皇后号：1936 年的远洋邮轮，1967 年起停泊在长滩作为酒店；黑色船身、白色上层建筑与三座红黑烟囱（局部 x 沿船身）
        prism([[-155, -10], [130, -18], [155, 0], [130, 18], [-155, 10], [-158, 0]], 0, 14, c('navy'));
        K.box(-5, 0, 230, 30, 14, 4, w); K.box(-10, 0, 190, 26, 18, 8, w); K.box(-10, 0, 120, 22, 26, 5, w);
        for (const x of [-60, -20, 20]) { K.cyl(x, 0, 6, 31, 14, red, 4.5, 16); K.cyl(x, 0, 4.6, 45, 3, K.dark, 4.6, 16); }
        return done(-80);
      }
    }
    return null;
  });
  cities.mi = city((K, X, id) => {
    const { c, glass, done, prism, chamfer, ribs, rings, colX, arches, band } = X, w = K.white;
    const cream = c('cream'), pale = c('pale'), tile = c('rust'), steel = c('steel'), silver = c('silver'), water = c('water'), lawn = c('lawn');
    // 弧形楼：以 (cx, cz) 为圆心、半径 r0–r1、角度 a0–a1（弧度，0 朝东、顺时针为正）的扇环，高 h
    const arc = (cx, cz, r0, r1, a0, a1, y, h, m, n = 16) => { const out = [], inn = []; for (let j = 0; j <= n; j++) { const a = a0 + (a1 - a0) * j / n; out.push([cx + cos(a) * r1, cz + sin(a) * r1]); inn.push([cx + cos(a) * r0, cz + sin(a) * r0]); } prism(out.concat(inn.reverse()), y, y + h, m); };
    // 半圆加矩形的楼层平面（圆的一侧朝 +z）
    const tier = (r, d, y, h, m) => { const pts = [[r, -d]]; for (let j = 0; j <= 16; j++) { const a = j / 16 * PI; pts.push([cos(a) * r, sin(a) * r]); } pts.push([-r, -d]); prism(pts, y, y + h, m); };
    // 体育场看台：外墙椭圆 rx×rz，看台由外高内低
    const bowl = (rx, rz, h, inner, seat, wall) => { band(rx, rz, 0, rx, rz, h, wall); band(rx - 2, rz - 2, h, rx * inner, rz * inner, 3, seat); K.cyl(0, 0, rx * inner, 0, .5, lawn, rz * inner, 32); };
    switch (id) {
      case 'mi_freedom': {   // 自由塔：1925 年的报社大楼，仿塞维利亚吉拉尔达塔的西班牙文艺复兴风格塔楼，顶上是八角形采光亭
        K.box(0, 8, 46, 24, 0, 14, cream); K.roof(0, 8, 48, 26, 14, 4, tile, .8);
        K.box(0, -8, 17, 17, 0, 52, cream); K.windows(0, -8, 17, 17, 4, 46, 3, 12);
        K.box(0, -8, 19, 19, 52, 1.2, cream); K.box(0, -8, 13, 13, 53, 9, cream); arches(0, -1.4, 10, 54, 2.4, 6, 3, 0, K.dark);
        K.cyl(0, -8, 5.5, 62, 6, cream, 5.5, 8); K.dome(0, -8, 5, 5, 68, 4, tile); K.rod([0, 72, -8], [0, 78, -8], .4, K.gold);
        return done();
      }
      case 'mi_miamitower': {   // 迈阿密塔：1987 年的银行大楼，十层停车楼上是三段逐级收进的半圆形塔身，夜里整座楼打上彩色灯光
        const g = glass(731, 0xe8eef2), gar = K.concrete;
        K.box(0, 0, 60, 60, 0, 38, gar); rings(60, 60, 4, 36, 3.6, c('lead'), 0, 0, .3);
        tier(26, 22, 38, 82, g); tier(20, 18, 120, 40, g); tier(14, 12, 160, 31, g);
        for (const [r, y] of [[26, 120], [20, 160], [14, 191]]) K.box(0, -r * .5, r * 2, r, y - 1, 1, X.N ? K.lamp : w);   // 每段顶上的灯带
        return done();
      }
      case 'mi_sefc': {   // 东南金融中心：1984 年落成的 55 层深色玻璃塔，下面是带棕榈树广场的低层裙楼
        const g = glass(512, 0x55606b);
        K.box(0, 14, 80, 30, 0, 16, g); K.box(0, 14, 82, 32, 16, 1, w);
        prism(chamfer(44, 40, 7, 0, -8), 0, 222, g); ribs(44, 40, 0, 222, 8, steel, 0, -8, .4);
        X.loft(chamfer(44, 40, 7, 0, -8), 222, chamfer(30, 26, 5, 0, -8), 233, g);
        for (let x = -30; x <= 30; x += 12) K.tree(x, 22, 3);
        return done();
      }
      case 'mi_fourseasons': {   // 迈阿密四季酒店：2003 年的 70 层塔楼，白色石材与浅色玻璃，顶部逐级收进
        const g = glass(388, 0xdfe6ea);
        K.box(0, 0, 50, 40, 0, 24, pale);
        prism(chamfer(36, 28, 5), 24, 160, g); ribs(36, 28, 24, 160, 6, pale, 0, 0, .5);
        prism(chamfer(32, 24, 4), 160, 205, g); prism(chamfer(26, 18, 3), 205, 228, pale);
        K.taper(0, 0, 10, 8, 2, 2, 228, 12, silver);
        return done();
      }
      case 'mi_panorama': {   // 全景塔：2018 年落成的 85 层住宅塔楼，长条形的玻璃塔身，顶上是露空的框架
        const g = glass(905, 0x8fb4cc);
        K.box(0, 0, 60, 40, 0, 30, pale);
        K.box(0, 0, 54, 26, 30, 222, g); ribs(54, 26, 30, 252, 10, w, 0, 0, .4); rings(54, 26, 40, 250, 12, w, 0, 0, .25);
        for (const s of [-1, 1]) K.box(s * 26, 0, 2, 26, 252, 13, w); K.box(0, 0, 54, 2, 263, 2, w);
        return done();
      }
      case 'mi_atlantis': {   // 亚特兰蒂斯公寓：1982 年的蓝色网格立面板楼，中部挖出一个方洞，洞里有棕榈树、按摩池和红色螺旋楼梯，屋顶是黄色三角
        const g = glass(66, 0x5b8fcf), red = K.red, yel = c('yellow');
        K.box(-29, 0, 26, 18, 0, 55, g); K.box(29, 0, 26, 18, 0, 55, g); K.box(0, 0, 32, 18, 0, 30, g); K.box(0, 0, 32, 18, 44, 11, g);
        K.box(0, 0, 32, 18, 30, .6, w); K.cyl(9, 3, 2.2, 30.6, 13, red, 2.2, 10);
        K.cyl(-6, -2, .4, 30.6, 9, K.wood || c('tan'), .4, 6); K.sphere(-6, -2, 40, 3, 1.5, 3, c('green'));
        prism([[30, -9], [42, -9], [42, 9]], 55, 59, yel); K.box(-42, 0, 1, 18, 12, 30, red);
        return done();
      }
      case 'mi_fontainebleau': {   // 枫丹白露酒店：1954 年莫里斯·拉皮德斯设计的弧形板楼，北边是凡尔赛塔楼，面朝大海的泳池与小屋
        const g = glass(1954, 0xeef0ea);
        arc(40, 40, 62, 80, PI, PI * 1.5, 0, 46, pale); arc(40, 40, 61, 81, PI, PI * 1.5, 46, 2, w);
        K.box(-50, -50, 90, 18, 0, 60, g); ribs(90, 18, 0, 60, 18, pale, -50, -50, .4);
        K.box(10, 0, 40, 30, 0, 9, pale); K.box(60, 30, 44, 26, 0, .4, water); for (let x = 30; x <= 90; x += 12) K.box(x, 52, 8, 6, 0, 3, c('apricot'));
        for (let j = 0; j < 6; j++) K.tree(-80 + j * 10, 40, 3);
        return done();
      }
      case 'mi_artdeco': {   // 海洋大道装饰艺术旅馆群：1930 年代三四层的粉彩小旅馆，正中竖着招牌立柱，窗上一道道“眉檐”，门前是棕榈海滩（局部 +z 朝海）
        const cols = [c('pink'), c('apricot'), pale, c('copper'), c('yellow'), c('pink'), pale, c('apricot'), c('copper')];
        for (let j = 0; j < 9; j++) {
          const x = -188 + j * 47, h = 10 + (j * 5) % 7, m = cols[j];
          K.box(x, -6, 38, 28, 0, h, m);
          for (let y = 3; y < h - 1; y += 3) K.box(x, 8.4, 36, 1.4, y, .35, w);
          K.box(x, 8.2, 3, 1.2, h - 2, 7, w); K.box(x, -6, 40, 30, h, .6, w);
          if (j % 3 === 1) { K.box(x - 12, 8.2, 2, 1, 2, h - 2, c('copper')); K.box(x + 12, 8.2, 2, 1, 2, h - 2, c('copper')); }
        }
        for (let x = -200; x <= 200; x += 16) K.tree(x, 22, 3.2);
        return done();
      }
      case 'mi_vizcaya': {   // 维兹卡亚庄园：1916 年的意大利文艺复兴式别墅，四翼围着庭院，四角塔楼，南面是规整的花园，东边海湾里有石雕驳船
        const st = c('lime');
        for (const s of [-1, 1]) { K.box(-20, s * 23, 60, 14, 0, 13, st); K.roof(-20, s * 23, 62, 16, 13, 4, tile, .9); K.box(-20 + s * 23, 0, 14, 32, 0, 13, st); K.roof(-20 + s * 23, 0, 16, 34, 13, 4, tile, .9); }
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { K.box(-20 + sx * 25, sz * 25, 10, 10, 0, 17, st); K.roof(-20 + sx * 25, sz * 25, 12, 12, 17, 3, tile, 1); }
        for (let x = -60; x <= 20; x += 10) for (const q of [44, 56]) K.box(x, q, 6, 6, 0, 1.6, c('green'));
        K.box(-20, 50, 6, 30, 0, .3, water); K.box(-20, 78, 14, 10, 0, 6, st); K.roof(-20, 78, 16, 12, 6, 3, tile, 1);
        prism([[52, -12], [70, -12], [76, 0], [70, 12], [52, 12]], 0, 3, st);
        return done();
      }
      case 'mi_biltmore': {   // 比尔特莫酒店：1926 年的地中海复兴式大酒店，中间仿吉拉尔达塔的 93 米塔楼，前面是当年全美最大的泳池
        K.box(0, 4, 104, 20, 0, 40, cream); K.windows(0, 4, 104, 20, 3, 34, 16, 9); K.roof(0, 4, 106, 22, 40, 5, tile, .8);
        for (const s of [-1, 1]) { K.box(s * 46, 4, 18, 56, 0, 34, cream); K.roof(s * 46, 4, 20, 58, 34, 5, tile, .8); }
        K.box(0, -6, 16, 16, 0, 72, cream); K.windows(0, -6, 16, 16, 42, 28, 2, 5);
        K.box(0, -6, 12, 12, 72, 10, cream); arches(0, .1, 8, 73, 2.2, 6, 2, 0, K.dark); K.roof(0, -6, 13, 13, 82, 7, tile, 1.2); K.rod([0, 89, -6], [0, 94, -6], .35, K.gold);
        K.box(0, 34, 60, 16, 0, .4, water);
        return done();
      }
      case 'mi_marlins': {   // 马林鱼球场：2012 年在橙碗原址建成的棒球场，白色外墙、可开合的三块屋顶板，外野一侧是面向市中心的大玻璃墙
        bowl(128, 118, 30, .62, c('blue'), w);
        K.box(0, -112, 150, 6, 0, 40, glass(2012, 0xbcd6e6));
        for (let j = -1; j <= 1; j++) { K.box(j * 82, 0, 76, 236, 58, 4, silver); for (const s of [-1, 1]) K.rod([j * 82 - 34, 0, s * 122], [j * 82 - 34, 60, s * 118], 1.4, steel); }
        return done();
      }
      case 'mi_hardrock': {   // 硬石体育场：1987 年的乔·罗比体育场，2016 年改建时加了一圈遮阳顶棚，四角各一根立柱吊住顶棚
        bowl(150, 126, 26, .5, c('copper'), K.concrete);
        band(150, 126, 44, 112, 90, 47, w);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { K.cyl(sx * 140, sz * 116, 2.5, 0, 72, w, 2.5, 10); K.rod([sx * 140, 72, sz * 116], [sx * 100, 46, sz * 82], .6, steel); }
        return done();
      }
      case 'mi_kaseya': {   // 卡塞亚中心：1999 年落成的海湾边篮球馆，方正的场馆上是一道波浪形屋顶，朝海湾的一面是玻璃
        prism(chamfer(150, 120, 26), 0, 30, pale); K.box(0, 62, 120, 4, 0, 26, glass(1999, 0xa9c8dc));
        K.dome(0, 0, 74, 58, 30, 9, w); K.box(-72, 0, 6, 100, 0, 34, c('blue'));
        return done();
      }
      case 'mi_pamm': {   // 佩雷斯美术馆：2013 年落成，高台上的玻璃展厅顶着一片薄薄的大屋顶，屋檐下垂挂着一株株“悬空花园”
        K.box(0, 0, 100, 80, 0, 4, K.concrete); K.steps(0, 46, 60, 12, 4, 4);
        K.box(-6, 0, 60, 46, 4, 16, glass(2013, 0xd6e4e8));
        K.box(0, 0, 110, 90, 22, 1.4, c('tan'));
        for (let x = -48; x <= 48; x += 16) for (const z of [-38, 38]) K.cyl(x, z, .5, 4, 18, w, .5, 6);
        for (let x = -44; x <= 44; x += 11) for (const z of [-30, 30]) K.cyl(x, z, 1.4, 12, 10, c('green'), 1.4, 8);
        return done();
      }
      case 'mi_arsht': {   // 阿什特表演艺术中心：2006 年落成，比斯坎大道两侧的歌剧院与音乐厅，用天桥相连；旁边是 1929 年的装饰艺术风格老塔楼
        prism(chamfer(56, 62, 14, -38, 0), 0, 40, w); K.box(-38, 34, 50, 6, 0, 30, glass(2006, 0xcfdfe8));
        prism(chamfer(46, 46, 10, 40, 8), 0, 34, w); K.box(40, 34, 40, 6, 0, 26, glass(2007, 0xcfdfe8));
        K.box(1, -10, 34, 6, 10, 5, glass(2008, 0xcfdfe8));
        K.box(-58, -42, 9, 9, 0, 24, pale); K.box(-58, -42, 6, 6, 24, 4, pale); K.box(-58, -42, 3, 3, 28, 3, pale);
        return done();
      }
      case 'mi_capeflorida': {   // 佛罗里达角灯塔：1825 年建成的白色砖砌灯塔，黑色灯室，旁边是灯塔看守人的小屋
        K.cyl(0, 0, 3.2, 0, 25.5, w, 3.2, 20, 2.3); K.cyl(0, 0, 3.1, 25.5, .5, K.dark, 3.1, 20); K.cyl(0, 0, 1.9, 26, 2.4, glass(1825, 0xf4e8b0), 1.9, 12); K.dome(0, 0, 2, 2, 28.4, 1.2, K.dark);
        K.box(10, 6, 9, 6, 0, 4, pale); K.roof(10, 6, 10, 7, 4, 2, tile, 1);
        return done();
      }
      case 'mi_marinestadium': {   // 迈阿密海上体育场：1963 年的混凝土看台，折板式悬挑屋顶伸向水面，1992 年飓风后关闭（局部 +z 朝水面）
        const cc = K.concrete;
        for (let j = 0; j < 8; j++) K.box(0, -18 + j * 4, 100, 4, 0, 11 - j * 1.3, cc);
        for (let j = 0; j < 10; j++) { const x = -45 + j * 10; prism([[x - 5, -24], [x + 5, -24], [x + 5, 22], [x - 5, 22]], 16, 17.2 + (j % 2) * 1.6, cc); }
        for (let x = -45; x <= 45; x += 15) K.box(x, -24, 1.4, 1.4, 0, 16, cc);
        return done();
      }
      case 'mi_hialeahpark': {   // 海厄利亚公园赛马场：1925 年开放的地中海复兴式看台，一排拱廊，屋顶铺红瓦，旁边是会所
        K.box(0, 0, 200, 30, 0, 16, cream); arches(0, 15.2, 190, 1, 5, 9, 18, 0, K.dark); K.roof(0, 0, 206, 36, 16, 6, tile, .8);
        K.box(-112, 12, 36, 28, 0, 12, cream); K.roof(-112, 12, 38, 30, 12, 4, tile, .9);
        for (let x = -90; x <= 90; x += 20) K.tree(x, 28, 3);
        return done();
      }
      case 'mi_cruise': {   // 迈阿密港邮轮码头：道奇岛北岸一排邮轮航站楼，码头边停着一艘大型邮轮（局部 -z 朝主航道）
        const g = glass(1980, 0xd8e4ec);
        K.box(-190, 20, 120, 40, 0, 14, w); K.dome(-190, 20, 60, 20, 14, 5, pale);
        K.box(0, 20, 150, 46, 0, 16, g); K.dome(0, 20, 75, 23, 16, 6, w);
        K.box(190, 20, 120, 40, 0, 14, w); K.dome(190, 20, 60, 20, 14, 5, pale);
        prism([[-140, -52], [110, -52], [140, -38], [110, -24], [-140, -24]], 0, 12, w); K.box(-15, -38, 250, 28, 3, 1.6, c('navy'));
        K.box(-20, -38, 220, 24, 12, 10, w); K.box(-30, -38, 180, 20, 22, 10, glass(1981, 0x9fbcd2)); K.box(-40, -38, 130, 16, 32, 8, w);
        K.cyl(-90, -38, 5, 40, 10, c('navy'), 3.4, 12);
        return done();
      }
    }
    return null;
  });
  // 真实航站楼（v3.1）：按 terminals.js 的构件建模——玻璃楼身、各式白色大屋面（波浪、连续拱、单跨大拱、海鸥翼、平顶、石砌老楼）、
  // 指廊与卫星厅、圆楼与环形楼、飞碟屋顶、弧形楼、玻璃穹顶与塔台；机位上一座登机廊桥、一架机头朝航站楼的客机
  CM.Models3D.buildTerminal = function (K, lm) {
    const X = kit(K), N = X.N, B = X.B, w = K.white, glass = K.glass, cream = X.c('cream'), seed = Array.from(lm.id).reduce(function (s, ch) { return s + ch.charCodeAt(0); }, 0);
    const roofM = B.mat(N ? 0x9aa4ae : K.R.nativeSite ? 0xc2cbd0 : 0xf3f5f7, N, 0x30363e);
    const body = B.mat(N ? 0xa8b2be : 0xf6f7f9, N, 0x2a3038), tails = [B.mat(N ? 0x8a4a48 : 0xc8463c, false), B.mat(N ? 0x3a5a86 : 0x2f64b0, false), B.mat(N ? 0x2f6a5a : 0x1f8a6a, false), B.mat(N ? 0x8a6a3a : 0xd99a32, false)];
    // 屋面：(x, z) 为中心、长 L（沿 x）深 D，yb 起算，fy(u, v) 为 u∈[0,1] 沿 x、v∈[0,1] 沿 z 的高出量；四周补竖向封边
    const surf = function (x, z, L, D, yb, fy, nx, nz) {
      const P = function (i, j) { return [x - L / 2 + L * i / nx, yb + fy(i / nx, j / nz), z - D / 2 + D * j / nz]; }, Q = function (i, j) { return [x - L / 2 + L * i / nx, yb, z - D / 2 + D * j / nz]; };
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) B.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), roofM);
      for (let i = 0; i < nx; i++) { B.quad(Q(i + 1, nz), Q(i, nz), P(i, nz), P(i + 1, nz), roofM); B.quad(Q(i, 0), Q(i + 1, 0), P(i + 1, 0), P(i, 0), roofM); }
      for (let j = 0; j < nz; j++) { B.quad(Q(nx, j), Q(nx, j + 1), P(nx, j + 1), P(nx, j), roofM); B.quad(Q(0, j + 1), Q(0, j), P(0, j), P(0, j + 1), roofM); }
    };
    for (const p of lm.parts) {
      const t = p[0];
      if (t === 'hall') {
        const x = p[1], z = p[2], L = p[3], D = p[4], h = p[5], roof = p[6];
        if (roof === 'classic') {   // 老式石砌航站楼：奶油色墙面、成排窗户、檐口
          K.box(x, z, L, D, 0, h, cream); K.windows(x, z, L, D, 2, h - 3, Math.max(4, Math.round(L / 6)), Math.max(1, Math.round(h / 4.5))); K.box(x, z, L + 1.4, D + 1.4, h, .8, w);
          continue;
        }
        const yb = roof === 'flat' ? h * .86 : h * .7, nx = Math.max(4, Math.min(40, Math.round(L / 18))), nz = Math.max(2, Math.min(16, Math.round(D / 18)));
        K.box(x, z, L, D, 0, yb, glass);
        if (roof === 'flat') { K.box(x, z, L + 4, D + 4, yb, 1.4, roofM); K.box(x, z, L * .6, D * .5, yb + 1.4, h - yb - 1.4, roofM); continue; }
        const rise = h - yb;
        const fy = roof === 'wave' ? function (u) { return rise * (.55 + .45 * Math.sin(u * Math.PI * Math.max(2, Math.round(L / 160)) * 2)); }
          : roof === 'vault' ? function (u) { const bays = Math.max(3, Math.round(L / 60)), f = (u * bays) % 1; return rise * Math.sin(f * Math.PI); }
          : roof === 'arch' ? function (u, v) { return rise * Math.sin(v * Math.PI); }
          : roof === 'gull' ? function (u) { const q = (u - .5) * 2; return rise * (.25 + .75 * q * q); }
          : function () { return rise * .5; };
        surf(x, z, L + 8, D + 8, yb, fy, roof === 'vault' ? Math.max(nx, Math.round(L / 60) * 6) : nx, roof === 'arch' ? Math.max(nz, 10) : nz);
      } else if (t === 'pier') {
        const o = CM.TerminalOutline(p), h = p[6], o2 = CM.TerminalOutline([p[0], p[1], p[2], p[3], p[4], p[5] + 3]);
        X.prism(o, 0, h * .8, glass); X.prism(o2, h * .8, h * .8 + 1.4, roofM); X.prism(CM.TerminalOutline([p[0], p[1], p[2], p[3], p[4], p[5] * .5]), h * .8 + 1.4, h, roofM);
      } else if (t === 'round') {
        const x = p[1], z = p[2], r = p[3], h = p[4], ri = p[5];
        if (ri > 0) {   // 环形楼（戴高乐 1 号航站楼）：清水混凝土的“卡芒贝尔奶酪”，中间是露天的天井
          X.band(r, r, 0, r, r, h, K.concrete, 40, x, z); X.band(ri, ri, h, ri, ri, 0, K.concrete, 32, x, z); X.band(r, r, h, ri, ri, h, roofM, 40, x, z);
          for (let y = 4; y < h - 2; y += 4) X.band(r + .3, r + .3, y, r + .3, r + .3, y + 1.2, K.dark, 40, x, z);
        } else { K.cyl(x, z, r, 0, h * .8, glass, r, 28); K.cyl(x, z, r + 2, h * .8, 1.4, roofM, r + 2, 28); K.cyl(x, z, r * .5, h * .8 + 1.4, h * .2 - 1.4, roofM, r * .5, 20); }
      } else if (t === 'saucer') {   // 飞碟形大屋顶：玻璃楼身上伸出一圈很宽的椭圆悬挑屋面
        const x = p[1], z = p[2], rx = p[3], rz = p[4], h = p[5];
        K.cyl(x, z, rx * .62, 0, h * .7, glass, rz * .62, 32); K.cyl(x, z, rx, h * .7, 1.2, roofM, rz, 40, rx * .9); K.cyl(x, z, rx * .9, h * .7 + 1.2, h * .3 - 1.2, roofM, rz * .9, 40, rx * .3);
      } else if (t === 'arc') {
        const o = CM.TerminalOutline(p), h = p[7]; X.prism(o, 0, h * .82, glass); X.prism(o, h * .82, h, roofM);
      } else if (t === 'dome') {   // 星耀樟宜：钢与玻璃的环形穹顶，中央是从顶部倾泻而下的雨漩涡（穹顶高度按一半建）
        const x = p[1], z = p[2], rx = p[3], rz = p[4], h = p[5];
        K.dome(x, z, rx, rz, 0, h * .5, glass); K.cyl(x, z, 6, 0, h * .5, X.c('blue'), 6, 16, 2.5);
        for (let j = 0; j < 12; j++) { const a = j / 12 * Math.PI * 2; K.tree(x + Math.cos(a) * rx * .6, z + Math.sin(a) * rz * .6, 4); }
      } else if (t === 'tower') {   // 塔台：细高的塔身，顶上一圈玻璃管制室
        const x = p[1], z = p[2], h = p[3];
        K.cyl(x, z, 4.5, 0, h * .86, w, 4.5, 12, 3.6); K.cyl(x, z, 8, h * .86, h * .1, glass, 8, 12, 9.4); K.cyl(x, z, 9.6, h * .96, h * .04, K.slate, 9.6, 12, 6); K.rod([x, h, z], [x, h + 8, z], .3, K.slate);
      }
    }
    // 机位：登机廊桥与客机（小飞机机位没有廊桥，客机停得更近）
    let n = 0;
    const lead = K.R.nativeSite && B.mat(N ? 0xb99549 : 0xd9ad50, false);
    for (const s of lm.stands || CM.TerminalStands(lm.parts)) {
      const ex = s[0], ez = s[1], nx = s[2], nz = s[3], L = s[4], tx = -nz, tz = nx; n++;
      if (lead) {
        // 停机引导线与机鼻停止标线随廊桥旋转，空机位也保留标线。
        const p = (u,v) => [ex+nx*u+tx*v, .075, ez+nz*u+tz*v], stop = s[5] ? 30 : 14;
        B.quad(p(stop,-.6),p(stop,.6),p(stop+L,.6),p(stop+L,-.6),lead);
        B.quad(p(stop,-4),p(stop,4),p(stop+1,4),p(stop+1,-4),lead);
      }
      if (s[5]) { X.prism([[ex + tx * 1.8, ez + tz * 1.8], [ex + tx * 1.8 + nx * 24, ez + tz * 1.8 + nz * 24], [ex - tx * 1.8 + nx * 24, ez - tz * 1.8 + nz * 24], [ex - tx * 1.8, ez - tz * 1.8]], 4.2, 7.6, K.concrete); K.cyl(ex + nx * 26, ez + nz * 26, 3, 0, 7.6, K.concrete, 3, 8); }
      if ((n * 5 + seed) % 7 === 3) continue;   // 空着的机位
      const off = s[5] ? L * .5 + 30 : L * .5 + 14;
      airliner(K, ex + nx * off, ez + nz * off, Math.atan2(-nz, -nx), L, body, tails[(n + seed) % 4]);
    }
  };
  // ---------------- 首尔（v3.3） ----------------
  // 局部坐标 x 向东、z 向南；宫阙按南北中轴布置（正门朝南，+z）
  cities.se = city((K, X, id, lm, R) => {
    const { B, c, done, band, arches, revolve, prism, ribs, win, colX, gable, chamfer } = X, w = K.white;
    const pillar = c('red'), roofT = c('lead'), gran = c('granite'), sy = (R && R.styleYear) || 2020;
    // 韩式殿阁：红柱、深灰瓦歇山顶；y0 为台基顶面，dbl 为重檐
    const hall = (x, z, W, D, y0, h, rh, dbl, roof = roofT) => {
      K.box(x, z, W, D, y0, h, pillar); K.columns(x, z, W * .96, D + .8, y0, h - .4, Math.max(4, Math.round(W / 5)), pillar);
      if (dbl) { K.roof(x, z, W + 6, D + 6, y0 + h, rh * .55, roof, 1.2); K.box(x, z, W * .74, D * .7, y0 + h + rh * .4, rh * .5, pillar); K.roof(x, z, W * .8 + 4, D * .76 + 4, y0 + h + rh * .9, rh, roof, 1.4); }
      else K.roof(x, z, W + 6, D + 6, y0 + h, rh, roof, 1.4);
    };
    const terrace = (x, z, W, D, n, h) => { for (let j = 0; j < n; j++) K.box(x, z, W - j * 6, D - j * 6, j * h, h, gran); return n * h; };
    // 城门：石砌台基（中间虹霓门）上的木构门楼，two 为两层
    const gate = (x, z, W, D, bh, two) => {
      K.box(x, z, W, D, 0, bh, gran); win(x, z + D / 2 + .1, 0, 6, Math.max(3, bh * .7), 0, K.dark); win(x, z - D / 2 - .1, 0, 6, Math.max(3, bh * .7), PI, K.dark);
      K.box(x, z, W * .78, D * .62, bh, 5, pillar); K.columns(x, z, W * .76, D * .62, bh, 4.6, 7, pillar);
      if (two) { K.roof(x, z, W * .86, D * .78, bh + 5, 2.4, roofT, 1); K.box(x, z, W * .66, D * .5, bh + 6.6, 4.4, pillar); K.roof(x, z, W * .78, D * .68, bh + 11, 4.6, roofT, 1.4); }
      else K.roof(x, z, W * .86, D * .8, bh + 5, 4.2, roofT, 1.3);
    };
    // 宫墙：沿折线每 30 米一段
    const wall = (pts, h, t, m) => { m = m || c('tan'); for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 30)); for (let j = 0; j < n; j++) { const x0 = a[0] + (b[0] - a[0]) * j / n, z0 = a[1] + (b[1] - a[1]) * j / n, x1 = a[0] + (b[0] - a[0]) * (j + 1) / n, z1 = a[1] + (b[1] - a[1]) * (j + 1) / n; K.box((x0 + x1) / 2, (z0 + z1) / 2, Math.max(t, Math.abs(x1 - x0)), Math.max(t, Math.abs(z1 - z0)), 0, h, m); } } };
    const pond = (x, z, W, D) => K.box(x, z, W, D, .05, .25, c('water'));
    switch (id) {
      case 'se_gbg': {   // 景福宫：1395 年的朝鲜正宫，光化门、兴礼门、勤政殿、思政殿一线排开，西侧池中是庆会楼，北面香远亭
        const HW = 205, HD = 330;
        wall([[-HW, -HD], [HW, -HD], [HW, HD], [-HW, HD], [-HW, -HD]], 5, 3);
        gate(0, HD, 36, 16, 9, true);                                   // 光化门
        K.box(0, HD - 110, 150, 6, 0, 5, c('tan')); gate(0, HD - 110, 26, 10, 3, false);   // 兴礼门与回廊
        const ty = terrace(0, 95, 76, 58, 2, 1.6);                       // 勤政殿的两层月台
        hall(0, 92, 32, 20, ty, 9, 7, true);
        for (const s of [-1, 1]) K.box(s * 62, 95, 6, 140, 0, 5, c('tan')); K.box(0, 25, 130, 6, 0, 5, c('tan')); K.box(0, 165, 130, 6, 0, 5, c('tan'));   // 勤政殿回廊
        hall(0, 5, 22, 13, 1, 6, 5, false);                              // 思政殿
        hall(0, -60, 32, 15, 1, 6, 5, false);                            // 康宁殿
        hall(0, -110, 30, 15, 1, 6, 5, false);                           // 交泰殿
        pond(-128, 40, 118, 104); terrace(-128, 40, 36, 30, 1, 1); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) K.cyl(-128 + i * 7, 40 + j * 5.6, .7, 1, 5, gran, .7, 8);
        K.box(-128, 40, 34, 28, 6, 4.5, pillar); K.roof(-128, 40, 40, 34, 10.5, 6, roofT, 1.4);   // 庆会楼
        pond(0, -235, 64, 56); K.cyl(0, -235, 5, .3, 5, pillar, 5, 6); K.octRoof(0, -235, 7, 5.3, 4, roofT, 6);   // 香远亭
        // 东宫（世子居所）、慈庆殿、兴福殿、乾清宫与泰元殿一带的殿阁和围廊
        for (const [x, z, W2, D2] of [[120, 70, 24, 12], [120, 20, 22, 11], [155, 45, 18, 10], [95, -150, 26, 12], [130, -175, 18, 10], [-60, -160, 22, 11], [-95, -130, 18, 10], [0, -290, 26, 12], [-60, -280, 20, 10], [60, -270, 18, 10], [-120, 160, 30, 12], [-150, 110, 18, 10]]) { K.box(x, z, W2 + 18, 4, 0, 4, c('tan')); hall(x, z, W2, D2, .8, 5, 4.2, false); }
        for (const [x, z] of [[120, 45], [95, -165], [-75, -145], [0, -275]]) wall([[x - 32, z - 26], [x + 32, z - 26], [x + 32, z + 26], [x - 32, z + 26], [x - 32, z - 26]], 3.5, 2.5);
        K.box(150, -120, 46, 30, 0, 12, K.stone); for (let j = 0; j < 4; j++) K.roof(150, -120, 40 - j * 8, 26 - j * 5, 12 + j * 6, 4, roofT, .9);   // 国立民俗博物馆（1972 年落成的仿古楼阁）
        for (const [x, z] of [[-150, -150], [-120, -270], [140, -200], [150, 0], [-160, 180], [150, 220], [90, -280], [-170, 40], [-60, 220], [60, 230], [170, 120], [-175, -220], [175, -270], [-40, -200], [40, -150]]) K.tree(x, z, 7);
        return done(0);
      }
      case 'se_cdg': {   // 昌德宫：顺着山势布置的离宫，敦化门、仁政殿与蓝琉璃瓦的宣政殿，背后是后苑的林木
        gate(-120, 120, 30, 13, 2.5, true);                              // 敦化门
        const ty = terrace(-20, 40, 60, 44, 2, 1.4);
        hall(-20, 38, 30, 17, ty, 8, 6.5, true);                          // 仁政殿
        K.box(-20, 75, 100, 5, 0, 4.5, c('tan')); K.box(-20, -2, 100, 5, 0, 4.5, c('tan')); for (const s of [-1, 1]) K.box(-20 + s * 50, 36, 5, 78, 0, 4.5, c('tan'));
        hall(50, 30, 20, 11, 1, 5.5, 4.5, false, c('blue'));              // 宣政殿（青瓦）
        hall(55, -40, 30, 14, 1, 5.5, 4.5, false);                        // 熙政堂
        hall(70, -90, 26, 12, 1, 5, 4.5, false);                          // 大造殿
        for (let i = 0; i < 16; i++) K.tree(-130 + (i * 37) % 260, -80 - (i * 53) % 60, 7 + (i % 3));
        return done(0);
      }
      case 'se_jm': {   // 宗庙：供奉历代君王的祭祀建筑，正殿面阔 19 间、长约 101 米，前面是宽大的石砌月台
        K.box(0, 15, 150, 100, 0, 1.2, gran);
        K.box(0, -20, 104, 16, 1.2, 6.5, pillar); K.columns(0, -20, 102, 17, 1.2, 6, 20, pillar); K.roof(0, -20, 112, 24, 7.7, 6.5, roofT, .8);   // 正殿
        for (const s of [-1, 1]) { K.box(s * 62, -5, 12, 36, 1.2, 5.5, pillar); K.roof(s * 62, -5, 16, 40, 6.7, 4.5, roofT, .8); }   // 东西月廊
        wall([[-80, -45], [80, -45], [80, 70], [-80, 70], [-80, -45]], 3.5, 2.5);
        gate(0, 70, 14, 7, 1, false);                                     // 南神门
        K.box(-105, -30, 60, 13, .8, 5.5, pillar); K.roof(-105, -30, 66, 19, 6.3, 5, roofT, .8);   // 永宁殿
        for (const [x, z] of [[-110, 60], [110, 60], [115, -70], [-40, -100], [60, -105], [-120, -95]]) K.tree(x, z, 7);
        return done(0);
      }
      case 'se_dsg': {   // 德寿宫：朝东的大汉门、重檐的中和殿，和 1910 年落成的西洋式石造殿（爱奥尼柱廊）
        gate(105, 20, 22, 10, 1.5, false);                                // 大汉门
        const ty = terrace(10, 20, 44, 34, 2, 1.2);
        hall(10, 18, 24, 15, ty, 7, 5.5, true);                           // 中和殿
        K.box(-70, -50, 54, 32, 1.5, 16, K.stone); colX(-90, -50, -33.5, 1.5, 14, 8, .9, w); K.box(-70, -50, 56, 34, 17.5, 1.2, w); gable(-70, -34, 26, 2, 17.5, 4, K.stone);   // 石造殿
        pond(-70, -5, 26, 18); K.cyl(-70, -5, 2.5, .3, 3, w, 2.5, 12);
        for (const [x, z] of [[60, -80], [80, 80], [-100, 60], [-20, 90], [30, -90]]) K.tree(x, z, 6);
        return done(0);
      }
      case 'se_snm': {   // 崇礼门（南大门）：1398 年的都城正门，石砌台基中开虹霓门，上面两层歇山门楼；2008 年火灾后 2013 年修复
        K.box(0, 0, 70, 40, 0, .3, c('lawn'));
        gate(0, 0, 34, 15, 9, true);
        for (const s of [-1, 1]) K.box(s * 26, 0, 18, 9, 0, 6, c('tan'));   // 两侧复原的城墙
        return done(0);
      }
      case 'se_hij': {   // 兴仁之门（东大门）：城门外加一道半圆形的瓮城，是汉阳都城八门中唯一有瓮城的
        gate(-6, 0, 32, 15, 8, true);
        const r = 26; for (let j = 0; j < 14; j++) { if (j === 7) continue; const a0 = -PI / 2 + j / 14 * PI, a1 = -PI / 2 + (j + 1) / 14 * PI, x0 = 4 + cos(a0) * r, z0 = sin(a0) * r, x1 = 4 + cos(a1) * r, z1 = sin(a1) * r; K.box((x0 + x1) / 2, (z0 + z1) / 2, Math.max(2.6, Math.abs(x1 - x0)), Math.max(2.6, Math.abs(z1 - z0)), 0, 7, gran); }
        return done(0);
      }
      case 'se_tower': {   // 首尔塔（N 首尔塔）：南山顶上的电视塔，混凝土塔身上是圆盘形观景台，再往上是钢桅杆，总高约 237 米
        K.box(0, 0, 40, 40, 0, 10, K.concrete);
        revolve([[10, 7], [60, 5.8], [118, 4.8], [124, 7], [130, 15], [134, 16], [140, 15], [146, 11], [150, 6], [152, 4]], K.concrete, 24);
        K.cyl(0, 0, 16.3, 131, 8, X.glass(1975, 0x9fb7c8), 16.3, 24); if (K.N) K.cyl(0, 0, 16.6, 136, .6, K.lamp, 16.6, 24);
        K.cyl(0, 0, 3, 152, 30, c('red'), 3, 12, 2); K.cyl(0, 0, 1.8, 182, 30, w, 1.8, 10, 1.2); K.cyl(0, 0, 1, 212, 24, c('red'), 1, 8, .5);
        return done(0);
      }
      case 'se_63': {   // 63 大厦：1985 年落成，249 米高，金色反光玻璃，立面一侧逐层收窄成斜顶
        const g = X.glass(63, 0xd2ac58);
        K.box(0, 6, 72, 60, 0, 12, K.concrete);
        B.loft([[-26, 12, -15], [26, 12, -15], [26, 12, 15], [-26, 12, 15]], [[-26, 236, -9], [4, 236, -9], [4, 236, 9], [-26, 236, 9]], g);
        K.box(-11, 0, 30, 18, 236, 13, g); K.box(-11, 0, 31, 19, 249, .8, K.concrete);
        return done(lm.rot || 0);
      }
      case 'se_lwt': {   // 乐天世界大厦：2017 年落成，555 米、123 层，圆角方形平面逐渐收窄，顶部是镂空的灯笼形冠
        const g = X.glass(555, 0xd6dfe6), sq = (s, y) => { const out = []; for (let j = 0; j < 32; j++) { const a = j / 32 * TAU, cx = Math.sign(cos(a)) * Math.pow(Math.abs(cos(a)), .45), cz = Math.sign(sin(a)) * Math.pow(Math.abs(sin(a)), .45); out.push([cx * s / 2, y, cz * s / 2]); } return out; };
        K.box(0, 0, 86, 86, 0, 8, K.concrete);
        const L = [[8, 70], [120, 66], [240, 58], [360, 47], [460, 36], [505, 30]];
        for (let i = 0; i + 1 < L.length; i++) B.loft(sq(L[i][1], L[i][0]), sq(L[i + 1][1], L[i + 1][0]), g, i === L.length - 2);
        for (let j = 0; j < 16; j++) { const a = j / 16 * TAU; K.rod([cos(a) * 15, 505, sin(a) * 15], [cos(a) * 3, 555, sin(a) * 3], .6, w); }
        return done(lm.rot || 0);
      }
      case 'se_lotteworld': {   // 乐天世界：1989 年开业的室内游乐园，玻璃拱顶的「探险世界」与石村湖湖心岛上的城堡「魔幻岛」
        K.box(-40, -30, 220, 120, 0, 18, K.concrete);
        B.loft([[-150, 18, -90], [70, 18, -90], [70, 18, 30], [-150, 18, 30]], [[-150, 38, -40], [70, 38, -40], [70, 38, -20], [-150, 38, -20]], X.glass(1989, 0xa9c8d8));
        pond(110, 60, 170, 120); K.cyl(110, 60, 30, .3, 2, K.paving, 30, 24);
        K.box(110, 60, 20, 20, 2, 16, w); for (const [dx, dz] of [[-12, -12], [12, -12], [-12, 12], [12, 12]]) { K.cyl(110 + dx, 60 + dz, 3.2, 2, 22, w, 3.2, 12); K.taper(110 + dx, 60 + dz, 6, 6, .2, .2, 24, 9, c('blue')); }
        K.cyl(110, 60, 5, 18, 14, w, 5, 12); K.taper(110, 60, 10, 10, .2, .2, 32, 16, c('blue'));
        for (let j = 0; j < 30; j++) { const t0 = j / 30 * TAU, t1 = (j + 1) / 30 * TAU, P = t => [110 + cos(t) * 60, 6 + 6 * sin(t * 3), 60 + sin(t) * 45]; K.rod(P(t0), P(t1), .5, c('red')); }
        return done(lm.rot || 0);
      }
      case 'se_olympic': {   // 蚕室奥林匹克主体育场：1984 年落成，外墙曲线取自朝鲜白瓷月亮罐，看台上沿向外翻出一圈白色挑篷
        const rx = 124, rz = 104; bowlOf(K, X, rx, rz, 34, c('blue'), true);
        band(rx * 1.02, rz * 1.02, 0, rx * .98, rz * .98, 30, w, 56); band(rx * .98, rz * .98, 30, rx * 1.08, rz * 1.08, 38, w, 56); band(rx * 1.08, rz * 1.08, 38, rx * .9, rz * .9, 40, c('pale'), 56);
        return done(0);
      }
      case 'se_wcs': {   // 首尔世界杯体育场：2001 年落成，看台上是半透明的膜结构屋顶，像韩国传统的方形风筝与八角小盘
        const rx = 120, rz = 100; bowlOf(K, X, rx, rz, 30, c('red'), false);
        band(rx * 1.04, rz * 1.04, 32, rx * .72, rz * .72, 44, c('pale'), 16);
        for (let j = 0; j < 16; j++) { const a = j / 16 * TAU, x = cos(a) * rx * 1.08, z = sin(a) * rz * 1.08; K.rod([x, 0, z], [x * .98, 58, z * .98], .9, w); K.rod([x * .98, 58, z * .98], [cos(a) * rx * .75, 44, sin(a) * rz * .75], .25, w); }
        return done(lm.rot || 0);
      }
      case 'se_assembly': {   // 国会议事堂：1975 年落成，四面 24 根花岗岩方柱围着方形主楼，屋顶是直径 64 米的铜绿穹顶（穹顶按半高建）
        K.steps(0, 0, 130, 130, 4, 3); K.box(0, 0, 100, 100, 3, 26, K.stone); K.windows(0, 0, 98, 100, 6, 20, 14, 4);
        for (const s of [-1, 1]) for (let j = 0; j < 8; j++) { const t = -52 + j * 104 / 7; K.box(t, s * 56, 3.4, 3.4, 3, 30, gran); K.box(s * 56, t, 3.4, 3.4, 3, 30, gran); }
        K.box(0, 0, 118, 118, 33, 2.4, gran);
        K.cyl(0, 0, 33, 35.4, 3, K.stone, 33, 32); K.dome(0, 0, 32, 32, 38.4, 15, c('copper'));
        return done(lm.rot || 0);
      }
      case 'se_seoulst': {   // 旧首尔站：1925 年的红砖车站，中央是绿色铜皮拜占庭式穹顶；2004 年在南侧建成玻璃幕墙的新站房
        const br = c('brick');
        K.box(0, 0, 34, 24, 0, 16, br); K.box(0, 0, 36, 26, 16, 1, w); K.cyl(0, 0, 9, 17, 4, br, 9, 16); K.dome(0, 0, 9.5, 9.5, 21, 7, c('copper')); arches(0, 12.2, 20, 1, 3.2, 8, 3);
        for (const s of [-1, 1]) { K.box(s * 42, 2, 50, 18, 0, 11, br); K.box(s * 42, 2, 51, 19, 11, .8, w); K.windows(s * 42, 2, 48, 18, 2, 7, 10, 2); K.box(s * 66, 0, 10, 20, 0, 14, br); K.dome(s * 66, 0, 4, 4, 14, 3, c('copper')); }
        if (sy >= 2004) { K.box(30, -36, 120, 36, 0, 22, X.glass(2004, 0x9ab8cc)); K.box(30, -36, 122, 38, 22, 1.2, K.concrete); }
        return done(lm.rot || 0);
      }
      case 'se_cityhall': {   // 首尔市厅：1926 年的旧厅舍（今首尔图书馆）中央有钟塔；2012 年在背后建成玻璃波浪形的新厅舍
        const st = K.stone; K.box(0, 20, 70, 28, 0, 16, st); K.windows(0, 20, 68, 28, 2, 12, 14, 3); K.box(0, 20, 72, 30, 16, 1, w);
        K.box(0, 32, 14, 10, 0, 24, st); K.box(0, 32, 15, 11, 24, 1, w); K.taper(0, 32, 12, 9, 4, 3, 25, 6, K.slate);
        if (sy >= 2012) { B.loft([[-50, 0, -40], [50, 0, -40], [50, 0, -2], [-50, 0, -2]], [[-50, 50, -40], [50, 50, -40], [50, 30, -14], [-50, 30, -14]], X.glass(2012, 0xb8d0dc)); K.box(0, -21, 100, 38, 0, 6, K.concrete); }
        return done(lm.rot || 0);
      }
      case 'se_ddp': {   // 东大门设计广场：2014 年开放，扎哈·哈迪德设计的流线形银色铝板建筑，屋顶是起伏的草坡
        const sil = c('silver'), rr = (a, b, y) => { const o = []; for (let j = 0; j < 40; j++) { const t = j / 40 * TAU; o.push([cos(t) * a + sin(t * 2) * 8, y, sin(t) * b]); } return o; };
        B.loft(rr(128, 80, 0), rr(130, 82, 14), sil, false); B.loft(rr(130, 82, 14), rr(120, 72, 26), sil, false); B.loft(rr(120, 72, 26), rr(90, 50, 30), c('lawn'));
        for (let j = 0; j < 12; j++) K.box(-110 + j * 20, 84, 1.5, 6, 0, 6, K.dark);
        return done(lm.rot || 0);
      }
      case 'se_coex': {   // 韩国贸易中心：1988 年落成的贸易塔（228 米），玻璃塔身四角切边，脚下是展览馆与购物中心
        const g = X.glass(1988, 0x8fb0c4); K.box(0, 40, 140, 60, 0, 18, K.concrete); K.box(0, 40, 142, 62, 18, 1, w);
        prism(chamfer(54, 44, 8), 0, 222, g); ribs(54, 44, 0, 222, 9, w, 0, 0, .35); prism(chamfer(46, 36, 7), 222, 228, K.concrete);
        return done(lm.rot || 0);
      }
      case 'se_museum': {   // 国立中央博物馆：2005 年在龙山落成，长约 400 米的石材建筑像一道城墙，中间是通透的「广场」大开口
        const st = K.stone; for (const s of [-1, 1]) { K.box(s * 110, 0, 170, 60, 0, 30, st); K.windows(s * 110, 0, 160, 60, 4, 22, 20, 2); }
        K.box(0, 0, 50, 60, 22, 8, st); K.box(0, -10, 50, 20, 0, .4, K.paving); pond(0, 75, 180, 30);
        return done(lm.rot || 0);
      }
      case 'se_arts': {   // 艺术殿堂：1988 年起陆续开放，歌剧院的屋顶取自朝鲜士人的笠帽（宽沿圆顶），音乐厅取自扇面
        K.box(0, 0, 220, 200, 0, .3, K.paving); K.cyl(0, -20, 46, 0, 20, K.stone, 46, 32); K.cyl(0, -20, 64, 20, 1.5, K.dark, 64, 40); K.dome(0, -20, 30, 30, 21.5, 13, K.dark);   // 歌剧院
        for (let j = 0; j < 7; j++) { const a = -PI * .8 + j * PI * .1; K.box(-70 + cos(a) * 22, 60 + sin(a) * 22, 14, 10, 0, 16, K.stone); }
        K.box(70, 60, 50, 40, 0, 18, K.stone); K.box(70, 60, 52, 42, 18, 1, w);
        return done(0);
      }
      case 'se_seun': {   // 世运商街：1968 年起建成的南北长约 1 公里的商住楼群，韩国第一座大型综合商住楼
        const cc = K.concrete; for (let j = 0; j < 4; j++) { const z = -390 + j * 260, h = j === 0 ? 50 : 28 + (j % 2) * 8; K.box(0, z, 60, 200, 0, h, cc); K.windows(0, z, 58, 200, 4, h - 6, 24, 6); K.box(0, z, 62, 202, h, .8, w); }
        return done(lm.rot || 0);
      }
    } return null;
  });

  // ---------------- 澳门—珠海（v3.3） ----------------
  // 局部坐标 x 向东、z 向南
  cities.mz = city((K, X, id, lm) => {
    const { c, done, arches, revolve, prism, win, colX, gable, wheel } = X, w = K.white;
    const gran = c('granite'), gold = c('gold');
    // 一排葡式骑楼：粉彩墙身、白色线脚
    const PASTEL = ['cream', 'yellow', 'pink', 'apricot', 'pale', 'lime'];
    const row = (x0, n, z, d, h) => { for (let k = 0; k < n; k++) { const x = x0 + k * 14 + 7, m = c(PASTEL[(k * 5 + n) % PASTEL.length]); K.box(x, z, 13.6, d, 0, h, m); K.windows(x, z, 13, d, 4, h - 6, 3, 2); K.box(x, z, 14.2, d + .6, h, .7, w); } };
    switch (id) {
      case 'mz_stpaul': {   // 大三巴牌坊：1640 年落成的圣保禄教堂前壁，1835 年大火后只剩花岗岩立面；四层柱式上加三角山花，前面是石阶
        for (let j = 0; j < 8; j++) K.box(0, 40 - j * 4.5, 30 - j * .6, 4.5, 0, (j + 1) * 1.1, gran);   // 从南面拾级而上
        const y0 = 8.8, d = 2.4, z0 = 4.2;
        K.box(0, z0, 23, d, y0, 7, gran); colX(-10, 10, z0 + 1.5, y0, 7, 6, .55, gran); arches(0, z0 + 1.25, 14, y0, 3, 5.5, 3, 0, K.dark);   // 第一层：三道拱门
        K.box(0, z0, 22, d, y0 + 7, 6, gran); colX(-10, 10, z0 + 1.5, y0 + 7, 6, 6, .5, gran); arches(0, z0 + 1.25, 14, y0 + 8, 2.4, 4, 3, 0, K.dark);
        K.box(0, z0, 20, d, y0 + 13, 5, gran); colX(-9, 9, z0 + 1.5, y0 + 13, 5, 6, .45, gran);
        K.box(0, z0, 11, d, y0 + 18, 4, gran); colX(-5, 5, z0 + 1.5, y0 + 18, 4, 4, .4, gran);
        gable(0, z0, 11, d, y0 + 22, 3, gran); K.box(0, z0, .5, .5, y0 + 25, 1.6, gran); K.box(0, z0, 1.6, .5, y0 + 26, .4, gran);   // 三角山花与十字架
        for (const s of [-1, 1]) K.box(s * 13.4, z0, 4, d, y0, 5, gran);   // 两侧残墙
        K.box(0, -20, 24, 40, y0 - .5, .5, c('dirt')); for (const s of [-1, 1]) K.box(s * 12, -20, 1.2, 40, y0, 1.4, gran);   // 教堂遗址的地基
        for (const [x, z] of [[-20, 22], [20, 22], [-22, -8], [22, -28], [-18, -40]]) K.tree(x, z, 4);
        return done(lm.rot || 0);
      }
      case 'mz_senado': {   // 议事亭前地：黑白碎石铺成波浪纹的广场，中央喷水池和天球仪；两侧是粉彩的葡式骑楼，东端是黄色的玫瑰堂，西端是白色的民政总署大楼
        K.box(0, 0, 130, 56, 0, .25, c('pale'));
        for (let j = -4; j <= 4; j++) for (let i = -10; i <= 10; i++) if ((i + j * 3 + 40) % 4 < 2) K.box(i * 6 + 2.5 * sin(j * 1.3), j * 6, 5, 1.1, .25, .05, K.dark);   // 波浪纹
        K.cyl(0, 0, 6, .25, .8, gran, 6, 20); K.cyl(0, 0, 4.6, 1.05, .1, c('water'), 4.6, 20); K.cyl(0, 0, .8, 1, 3, gran, .5, 10); K.sphere(0, 0, 4.4, 1.2, .7, 1.2, c('steel'));
        row(-56, 8, -36, 14, 16); row(-56, 8, 36, 14, 16);   // 南北两侧的骑楼
        const y = c('yellow');   // 玫瑰堂：1587 年创建的黄色巴洛克教堂，正面朝西
        K.box(60, 0, 30, 24, 0, 16, y); for (const h of [6, 11]) K.box(60, 0, 30.6, 24.6, h, .5, w); gable(46, 0, 24, 2, 16, 6, y, PI / 2);
        arches(44.9, 0, 12, 1, 2.6, 5, 3, -PI / 2, K.dark); arches(44.9, 0, 14, 8, 1.8, 2.6, 3, -PI / 2, K.dark); K.box(68, 10, 7, 7, 0, 22, y); K.box(68, 10, 7.6, 7.6, 22, .6, w);
        K.box(-62, 0, 16, 34, 0, 14, w); K.windows(-62, 0, 16, 34, 2, 10, 8, 2); K.box(-62, 0, 16.8, 34.8, 14, .8, w); gable(-54, 0, 14, 2, 14.8, 3.6, w, PI / 2);   // 民政总署大楼（议事亭）
        return done(lm.rot || 0);
      }
      case 'mz_ama': {   // 妈阁庙：明代创建的天后庙，石殿、正觉禅林、弘仁殿与观音阁沿山坡层层升高，庙前是花岗岩的山门
        const red = c('red');
        K.box(0, 28, 70, 14, 0, .3, K.paving);
        K.box(0, 21, 16, 4, 0, 6, gran); win(0, 23.1, 0, 3.6, 4.6, 0, K.dark); K.roof(0, 21, 19, 6, 6, 2.6, K.slate, 1.2);   // 山门
        const hall = (x, z, y0, W, D, h) => { K.box(x, z, W + 4, D + 4, 0, y0, gran); K.box(x, z, W, D, y0, h, red); K.roof(x, z, W + 3, D + 3, y0 + h, 3, K.slate, 1.3); };
        hall(-14, 8, 1, 12, 9, 5); hall(10, 6, 1.5, 10, 8, 5); hall(-4, -10, 4, 12, 8, 5); hall(16, -20, 7, 8, 7, 4.5); hall(-18, -26, 9, 7, 6, 4);
        for (const [x, z] of [[22, 16], [-24, 20], [8, -24]]) K.dome(x, z, 4, 3, 0, 2.4, gran);   // 山石
        for (const [x, z, r] of [[26, 2, 5], [-28, -6, 6], [4, -32, 5], [30, -32, 6], [-32, 14, 4]]) K.tree(x, z, r);
        return done(lm.rot || 0);
      }
      case 'mz_guia': {   // 东望洋炮台：松山顶上的 17 世纪炮台，1865 年建成中国沿海第一座现代灯塔（白色圆塔），旁边是圣母雪地殿小教堂
        const lime = c('lime');
        K.box(0, 0, 56, 56, 0, .4, c('pale'));
        for (const s of [-1, 1]) { K.box(0, s * 27, 56, 2, 0, 4, lime); K.box(s * 27, 0, 2, 56, 0, 4, lime); }
        revolve([[0, 3.4], [11, 2.6], [11.2, 3.3], [12, 3.3]], w, 16, -9, 0);
        K.cyl(-9, 0, 2, 12, 2.2, K.glass, 2, 12); K.dome(-9, 0, 2.2, 2.2, 14.2, 1.3, c('red'));
        const cr = c('cream'); K.box(10, 4, 8, 16, 0, 7, cr); gable(10, 4, 8, 16, 7, 3, cr); K.box(10, 12.5, 5, 1, 0, 9.5, cr); gable(10, 12.5, 5, 1, 9.5, 1.6, cr);
        for (const [x, z] of [[-16, 18], [18, -16], [-18, -18]]) K.tree(x, z, 4);
        return done(lm.rot || 0);
      }
      case 'mz_tower': {   // 澳门旅游塔：2001 年落成，高 338 米；混凝土塔身，约 223 米处是多层的圆形观景台，往上是钢桅杆；塔脚是会展娱乐中心
        K.box(0, 34, 110, 44, 0, 22, w); K.windows(0, 34, 108, 44, 3, 16, 24, 3); K.box(0, 34, 112, 46, 22, .8, c('steel'));
        revolve([[0, 13], [16, 8], [60, 6.4], [205, 6], [214, 8], [217, 22], [222, 26], [234, 26], [238, 21], [243, 11], [248, 6]], K.concrete, 24);
        K.cyl(0, 0, 26.3, 223, 10, X.glass(2001, 0x8fb8d2), 26.3, 28); if (K.N) K.cyl(0, 0, 26.6, 228, .6, K.lamp, 26.6, 28);
        K.cyl(0, 0, 3, 248, 40, w, 2.4, 12); K.cyl(0, 0, 2, 288, 50, c('red'), .7, 10);
        return done(lm.rot || 0);
      }
      case 'mz_lisboa': {   // 葡京酒店：1970 年开业，圆筒形的酒店塔楼配金色与白色的阳台格栅，顶上一圈拱形的冠；脚下是圆形的娱乐场
        K.cyl(0, 0, 40, 0, 12, w, 40, 32); for (let y = 2; y < 12; y += 3) K.cyl(0, 0, 40.4, y, .6, gold, 40.4, 32);
        K.cyl(0, 0, 16, 12, 44, X.glass(1970, 0xcaa04a), 16, 24); for (let y = 14; y < 56; y += 3.4) K.cyl(0, 0, 16.6, y, .5, w, 16.6, 24);
        for (let j = 0; j < 16; j++) { const a = j / 16 * TAU; K.rod([cos(a) * 15, 56, sin(a) * 15], [cos(a) * 6, 64, sin(a) * 6], .6, gold); }
        K.dome(0, 0, 7, 7, 63, 2.5, gold);
        return done(lm.rot || 0);
      }
      case 'mz_grandlisboa': {   // 新葡京：2008 年落成，高 261 米，金色玻璃的塔楼形如盛开的莲花；脚下是一个巨大的金色球形穹顶（穹顶按半高建）
        const g = X.glass(2008, 0xd8b45a);
        K.dome(0, 0, 44, 44, 0, 22, g); K.cyl(0, 0, 44.5, 0, 3, gold, 44.5, 32);
        revolve([[20, 18], [80, 15], [150, 15], [205, 24], [235, 32], [248, 34]], g, 24, 0, 0, .72);
        for (let j = 0; j < 20; j++) { const a = j / 20 * TAU; K.rod([cos(a) * 24, 205, sin(a) * 17], [cos(a) * 40, 261, sin(a) * 29], .8, gold); }
        K.sphere(0, 0, 252, 9, 5, 9, gold);
        return done(lm.rot || 0);
      }
      case 'mz_venetian': {   // 澳门威尼斯人：2007 年开业的度假村，沙色的酒店塔楼呈「凹」字形，裙楼前仿造圣马可钟楼、总督府和运河
        const sand = c('apricot');
        K.box(0, 20, 360, 200, 0, 28, sand); K.windows(0, 20, 358, 200, 4, 20, 40, 3); K.box(0, 20, 362, 202, 28, .8, w);
        K.box(0, -95, 220, 34, 0, 160, sand); K.windows(0, -95, 218, 34, 8, 148, 40, 28);
        for (const s of [-1, 1]) { K.box(s * 100, -62, 30, 70, 0, 160, sand); K.windows(s * 100, -62, 30, 70, 8, 148, 12, 28); K.box(s * 100, -62, 32, 72, 160, 3, w); }
        K.box(0, -95, 222, 36, 160, 3, w);
        K.box(-120, 122, 12, 12, 0, 62, c('brick')); K.box(-120, 122, 13, 13, 50, 8, w); K.taper(-120, 122, 12, 12, .5, .5, 62, 14, c('copper'));   // 钟楼
        K.box(-50, 121, 80, 16, 0, 22, c('pink')); arches(-50, 129.1, 74, 0, 3.4, 6, 16, 0, K.dark); arches(-50, 129.1, 74, 8, 2, 5, 22, 0, K.dark);   // 总督府
        K.box(70, 124, 150, 10, 0, .3, c('water'));   // 运河
        return done(lm.rot || 0);
      }
      case 'mz_studio': {   // 新濠影汇：2015 年开业，两座塔楼之间夹着「8」字形的摩天轮（离地约 130 米），全世界最高的 8 字形摩天轮
        const g = X.glass(2015, 0xc9b27a);
        K.box(0, 40, 260, 120, 0, 26, c('pale')); K.windows(0, 40, 258, 120, 4, 18, 30, 3);
        for (const s of [-1, 1]) { K.box(s * 50, -20, 52, 40, 0, 160, g); K.box(s * 50, -20, 54, 42, 160, 2, w); }
        K.box(0, -20, 48, 34, 92, 6, g); K.box(0, -20, 48, 34, 154, 6, g);   // 两塔之间的连接体
        wheel(14, 116, 18, .5, .2, 1.6, gold, c('steel'), 4); wheel(14, 130, 18, .5, .2, 1.6, gold, c('steel'), 4);
        return done(lm.rot || 0);
      }
      case 'mz_wynnpalace': {   // 永利皇宫：2016 年开业，金色玻璃的新月形塔楼，正面是表演湖，缆车「观光缆车」在湖上绕行
        const g = X.glass(2016, 0xd6b064), arc = [];
        for (let j = 0; j <= 16; j++) { const a = -PI * .32 + j / 16 * PI * .64; arc.push([sin(a) * 170, cos(a) * 170 - 210]); }
        for (let j = 16; j >= 0; j--) { const a = -PI * .32 + j / 16 * PI * .64; arc.push([sin(a) * 142, cos(a) * 142 - 210]); }
        K.box(0, 20, 300, 150, 0, 20, c('cream')); K.box(0, 20, 302, 152, 20, .8, gold);
        prism(arc, 0, 120, g); prism(arc, 120, 123, gold);
        K.box(0, 110, 220, 40, 20.1, .2, c('water'));
        for (let j = 0; j < 12; j++) { const a = j / 12 * TAU, x = cos(a) * 100, z = 90 + sin(a) * 26; K.sphere(x, z, 34, 2.4, 1.6, 2.4, c('red')); }
        return done(lm.rot || 0);
      }
      case 'mz_fishergirl': {   // 珠海渔女：1982 年落成的花岗岩雕像，高 8.7 米，渔女立在香炉湾的礁石上，双手高举一颗明珠（雕像按半高建）
        K.dome(0, 0, 9, 7, 0, 3, gran);
        K.cyl(0, 0, 1.3, 3, 2, w, 1.3, 12, .8); K.cyl(0, 0, .8, 5, 1.6, w, .8, 12, .55);
        K.sphere(0, 0, 7, .55, .35, .55, w);
        for (const s of [-1, 1]) K.rod([s * .6, 6.4, 0], [s * .3, 8.2, 0], .2, w);
        K.sphere(0, 0, 8.5, .45, .3, .45, c('pale'));
        return done(lm.rot || 0);
      }
      case 'mz_opera': {   // 珠海大剧院「日月贝」：2016 年落成，野狸岛上一大一小两片白色的贝壳形建筑面向大海
        K.box(0, 0, 220, 160, 0, .3, K.paving); K.box(-60, 50, 80, 50, .3, .1, c('lawn'));
        const g = X.glass(2016, 0xe6eef3);
        const shell = (x, z, R, H, n) => { for (let j = 0; j < n; j++) { const y = j * H / n, s = Math.sqrt(Math.max(.02, 1 - (y / H) * (y / H))), pts = []; for (let k = 0; k <= 12; k++) { const a = PI / 2 + k / 12 * PI; pts.push([x + cos(a) * R * s * .55, z + sin(a) * R * s]); } prism(pts, y, y + H / n, g); } };
        shell(10, -20, 60, 70, 10); shell(20, 50, 40, 45, 8);
        return done(lm.rot || 0);
      }
      case 'mz_chimelong': {   // 长隆海洋王国：2014 年开业的海洋主题公园，中央是鲸鲨馆的蓝色穹顶，四周有过山车、海洋剧场和园中的湖
        K.box(0, 0, 880, 680, 0, .2, c('lawn')); K.box(-40, 40, 320, 200, .2, .1, c('water'));
        K.dome(-40, 40, 70, 60, 0, 22, c('blue')); K.cyl(-40, 40, 70.4, 0, 4, w, 60.4, 32);   // 鲸鲨馆
        K.box(260, -200, 160, 90, 0, 18, w); K.dome(260, -200, 50, 34, 18, 10, c('blue'));   // 海洋剧场
        for (let j = 0; j < 24; j++) { const a = j / 24 * TAU, x = 250 + cos(a) * 110, z = 180 + sin(a) * 70, y = 10 + 30 * Math.max(0, sin(a * 2)); K.rod([x, 0, z], [x, y, z], .6, c('steel')); if (j) { const b = (j - 1) / 24 * TAU; K.rod([250 + cos(b) * 110, 10 + 30 * Math.max(0, sin(b * 2)), 180 + sin(b) * 70], [x, y, z], .8, c('orange')); } }   // 过山车
        K.box(0, 320, 90, 24, 0, 16, c('apricot')); K.dome(0, 320, 14, 10, 16, 8, c('blue'));   // 入口
        for (let k = 0; k < 30; k++) K.tree(-400 + (k * 137) % 800, -300 + (k * 211) % 600, 6);
        return done(lm.rot || 0);
      }
      case 'mz_zhstation': {   // 珠海站：2012 年底启用，玻璃站房上是起伏的金属屋面，出站就是拱北口岸
        K.box(0, 0, 100, 280, 0, 24, X.glass(2012, 0x8fb4cc)); K.dome(0, 0, 54, 145, 24, 8, c('silver'));
        K.box(-62, 0, 20, 220, 8, 1, w); for (let z = -100; z <= 100; z += 25) K.cyl(-70, z, .6, 0, 8, w, .6, 8);
        return done(lm.rot || 0);
      }
      case 'mz_gongbeiport': {   // 拱北口岸：1999 年落成的联检大楼，白色的两翼夹着玻璃中庭，门前是宽阔的广场
        K.box(0, 0, 200, 120, 0, .3, K.paving);
        for (const s of [-1, 1]) { K.box(s * 60, -10, 70, 80, 0, 26, w); K.windows(s * 60, -10, 70, 80, 3, 20, 14, 4); }
        K.box(0, -10, 50, 70, 0, 34, X.glass(1999, 0x7fa9c8)); K.dome(0, -10, 26, 36, 34, 6, w);
        for (let x = -40; x <= 40; x += 20) K.cyl(x, 48, .3, 0, 14, c('steel'), .3, 6);
        return done(lm.rot || 0);
      }
      case 'mz_yuanming': {   // 圆明新园：1997 年开放，按北京圆明园原样复建的园林，福海四周是黄瓦的宫殿，东边是西洋楼与大水法的石造景观
        K.box(0, 0, 680, 480, 0, .2, c('lawn')); K.box(-40, 30, 300, 200, .2, .1, c('water'));
        const hall = (x, z, W, D, h, m) => { K.box(x, z, W + 6, D + 6, 0, 1.6, gran); K.box(x, z, W, D, 1.6, h, c('red')); K.roof(x, z, W + 6, D + 6, 1.6 + h, 5, m, 1.3); };
        hall(-40, -150, 50, 20, 8, c('yellow')); hall(-120, -120, 30, 14, 6, c('yellow')); hall(50, -120, 30, 14, 6, c('green'));
        K.box(-40, 30, 20, 14, .3, 2, gran); hall(-40, 30, 14, 10, 5, c('yellow'));   // 湖心的蓬岛瑶台
        K.box(240, 40, 70, 30, 0, 12, c('pale')); arches(240, 55.1, 60, 0, 6, 9, 5, 0, K.dark); gable(240, 40, 30, 70, 12, 6, c('pale'), PI / 2);   // 西洋楼
        for (let k = 0; k < 24; k++) K.tree(-320 + (k * 97) % 640, -220 + (k * 173) % 440, 6);
        return done(lm.rot || 0);
      }
      case 'mz_ferry': {   // 外港客运码头：1993 年启用，白色的候船楼伸出一排浮码头，往返香港的喷射飞航在这里靠泊
        K.box(0, -20, 220, 70, 0, 20, w); K.box(0, -20, 220, 70, 8, 4, X.glass(1993, 0x6f9fc8)); K.box(0, -20, 224, 74, 20, 1.2, c('steel'));
        for (let x = -90; x <= 90; x += 36) { K.box(x, 34, 8, 48, 0, 3, K.concrete); for (const s of [-1, 1]) { K.box(x + s * 9, 40, 6, 30, 0, 3, w); K.box(x + s * 9, 36, 4, 10, 3, 2, c('navy')); } }   // 浮码头与喷射飞航
        return done(lm.rot || 0);
      }
    } return null;
  });

  // ---------------- 伊斯坦布尔（v3.5） ----------------
  // 局部坐标 x 向东、z 向南；朝向由数据里的 rot 统一旋转。奥斯曼清真寺：方形礼拜殿、中央大穹顶配半穹顶与小穹顶，铅灰色穹面，铅笔尖似的细高宣礼塔
  // ---------------- 罗马（v3.6）：石灰华与砖的古迹、巴洛克大殿与战后的现代建筑（不建城墙） ----------------
  cities.rm = city((K, X, id, lm) => {
    const { B, c, done, arches, revolve, win, colX, colZ, gable, glass, band } = X, w = K.white;
    const trav = c('cream'), lead = c('lead'), brick = c('brick'), pale = c('pale'), tan = c('tan'), gold = c('gold');
    const statues = (x0, x1, z, y, n, m = pale) => { for (let j = 0; j < n; j++) { const x = n > 1 ? x0 + (x1 - x0) * j / (n - 1) : x0; K.box(x, z, 1.2, 1, y, 3.2, m); K.sphere(x, z, y + 3.9, .6, .5, .6, m); } };
    // 圆周上一圈拱窗：椭圆 (rx, rz)，n 个，高 y
    const ringArches = (rx, rz, y, ww, h, n, m) => { for (let j = 0; j < n; j++) { const a = (j + .5) / n * TAU, t = Math.atan2(sin(a) * rx, cos(a) * rz); win(cos(a) * (rx + .05), sin(a) * (rz + .05), y, ww, h, -t + PI / 2, m); } };
    switch (id) {
      case 'rm_sanpietro': {   // 圣彼得大教堂：拉丁十字平面，东立面朝圣彼得广场；米开朗基罗的穹顶（含灯亭 136.5 米）在十字交叉处，两侧小穹顶，西端半圆后殿
        K.box(10, 0, 170, 58, 0, 45, trav); K.box(-40, 0, 60, 140, 0, 45, trav); K.box(10, 0, 172, 60, 45, 1.4, w); K.box(-40, 0, 62, 142, 45, 1.4, w);
        K.cyl(-72, 0, 30, 0, 45, trav, 30, 20); for (const s of [-1, 1]) K.cyl(-40, s * 70, 24, 0, 45, trav, 24, 16);
        K.box(97, 0, 8, 116, 0, 46, trav); colZ(101.5, -36, 36, 2, 28, 8, 1.5, w); K.box(102, 0, 4, 116, 30, 6, w); statues(102, 102, 0, 47, 1); for (let j = -6; j <= 6; j++) statues(102, 102, j * 8.5, 47, 1); arches(101.4, 0, 60, 3, 5, 12, 5, PI / 2, K.dark); K.steps(115, 0, 24, 90, 5, 4);
        K.cyl(-40, 0, 24, 46.4, 20, trav, 24, 32); for (let j = 0; j < 16; j++) { const a = j / 16 * TAU; K.box(-40 + cos(a) * 25, sin(a) * 25, 2.4, 2.4, 46.4, 20, w); win(-40 + cos(a) * 24.1, sin(a) * 24.1, 52, 3, 9, -a + PI / 2); }
        K.cyl(-40, 0, 25, 66.4, 2.4, w, 25, 32); K.dome(-40, 0, 23.5, 23.5, 68.8, 23, lead); for (let j = 0; j < 16; j++) { const a = j / 16 * TAU, P = t => [-40 + cos(a) * cos(t) * 23.7, 68.8 + sin(t) * 23.1, sin(a) * cos(t) * 23.7]; for (let k = 0; k < 6; k++) K.rod(P(k / 6 * PI / 2), P((k + 1) / 6 * PI / 2), .35, w); }
        K.cyl(-40, 0, 5, 91.8, 9, w, 5, 12); K.dome(-40, 0, 5, 5, 100.8, 3.4, lead); K.rod([-40, 104, 0], [-40, 112, 0], .45, gold);
        for (const s of [-1, 1]) { K.cyl(10, s * 34, 8, 45, 8, trav, 8, 14); K.dome(10, s * 34, 8, 8, 53, 6, lead); }
        return done(lm.rot);
      }
      case 'rm_piazzasp': {   // 圣彼得广场：贝尼尼的椭圆广场，南北两翼四排多立克柱的弧形柱廊，正中方尖碑与两座喷泉
        const rx = 98, rz = 70; K.cyl(0, 0, rx, 0, .3, K.paving, rz, 48);
        for (let j = 0; j < 72; j++) { const a = (j + .5) / 72 * TAU; if (Math.abs(cos(a)) < .42) continue; for (const k of [0, 1]) { const r = 1 + k * .1; K.cyl(cos(a) * rx * r, sin(a) * rz * r, 1.2, .3, 13, trav, 1.2, 8); } }
        for (let j = 0; j < 72; j++) { const a = j / 72 * TAU, b = (j + 1) / 72 * TAU; if (Math.abs(cos(a)) < .42 || Math.abs(cos(b)) < .42) continue; const m = (a + b) / 2, x = cos(m) * rx * 1.05, z = sin(m) * rz * 1.05; B.box(x, 13.3, z, rx * TAU / 72 * 1.1, 3, 17, trav, -Math.atan2(sin(m) * rx, cos(m) * rz) + PI / 2); statues(x, x, z, 16.3, 1); }
        K.box(0, 0, 4, 4, .3, 4, c('granite')); K.taper(0, 0, 2.6, 2.6, 1.2, 1.2, 4.3, 21, c('granite')); K.rod([0, 25.3, 0], [0, 28, 0], .3, gold);
        for (const s of [-1, 1]) { K.cyl(s * 42, 0, 4, .3, 1, trav, 4, 14); K.cyl(s * 42, 0, 1.2, 1.3, 4, trav, 1.2, 10); K.cyl(s * 42, 0, 3.6, 1.2, .2, c('water'), 3.6, 14); }
        return done(lm.rot);
      }
      case 'rm_colosseo': {   // 斗兽场：长轴约 188 米的椭圆石灰华外墙，三层拱廊加一层实墙（约 48 米）；南侧外圈倒塌，只剩内圈；场心裸露着地下室
        const rx = 94, rz = 78, n = 64;
        for (let j = 0; j < n; j++) {
          const a = j / n * TAU, b = (j + 1) / n * TAU, m = (a + b) / 2, full = sin(m) < .15, H = full ? 48 : 31, R = full ? 1 : .9;
          const p = (t, y) => [cos(t) * rx * R, y, sin(t) * rz * R]; B.quad(p(a, 0), p(b, 0), p(b, H), p(a, H), trav);
          if (full) B.quad(p(a, H), p(b, H), [cos(b) * rx * .86, H, sin(b) * rz * .86], [cos(a) * rx * .86, H, sin(a) * rz * .86], trav);
        }
        for (const [y, h] of [[2, 8], [12.5, 7.5], [22.5, 7]]) ringArches(rx, rz, y, 3.6, h, 76, K.dark);
        for (let k = 0; k < 7; k++) band(rx * (.5 + k * .055), rz * (.44 + k * .066), 3 + k * 4.4, rx * (.555 + k * .055), rz * (.506 + k * .066), 7.4 + k * 4.4, k % 2 ? tan : trav, 48);
        K.cyl(0, 0, rx * .46, 0, 1.2, c('dirt'), rz * .38, 32); for (let i = -4; i <= 4; i++) K.box(i * 8, 0, 1.2, rz * .6, 0, 2.2, brick);
        return done(lm.rot);
      }
      case 'rm_pantheon': {   // 万神殿：前面 16 根花岗岩柱的门廊（朝北），后面是直径约 43 米的混凝土圆厅与穹顶，穹顶中央开着圆孔
        K.cyl(12, 0, 29, 0, 22, tan, 29, 36); K.cyl(12, 0, 29.6, 22, 1.2, trav, 29.6, 36); K.cyl(12, 0, 27, 23.2, 3, c('granite'), 25, 36); K.dome(12, 0, 25, 25, 26.2, 9, c('granite')); K.cyl(12, 0, 4.5, 35.1, .3, K.dark, 4.5, 16);
        K.box(-20, 0, 12, 34, 0, 22, tan); K.box(-32, 0, 16, 34, 0, 1, trav); colZ(-38, -15, 15, 1, 12.5, 8, .8, c('granite'), w); colZ(-31, -10, 10, 1, 12.5, 4, .8, c('granite'), w); K.box(-33, 0, 18, 36, 13.5, 2.4, trav); gable(-33, 0, 36, 18, 15.9, 6, trav, PI / 2);
        return done(lm.rot);
      }
      case 'rm_vittoriano': {   // 祖国祭坛：白色博蒂奇诺大理石的纪念堂，层层台阶上是弧形的柯林斯柱廊，两端门楼顶着青铜四马战车，正中维克托·埃马努埃莱二世骑马像
        K.box(0, 15, 140, 110, 0, 12, pale); K.box(0, 30, 124, 84, 12, 12, pale); K.steps(0, -50, 70, 24, 8, 12); K.steps(0, -22, 50, 18, 6, 12);
        K.box(0, -28, 14, 10, 24, 8, pale); K.box(0, -28, 3, 9, 32, 5, c('granite')); K.sphere(0, -28, 38.4, 1.6, 1.8, 4, c('granite'));
        colX(-52, 52, 40, 24, 16, 16, 1.2, pale); K.box(0, 46, 106, 14, 24, 16, pale); K.box(0, 40, 108, 4, 40, 3.6, pale); statues(-50, 50, 40, 43.6, 16);
        for (const s of [-1, 1]) { K.box(s * 62, 40, 20, 22, 24, 24, pale); colX(s * 62 - 6, s * 62 + 6, 29, 24, 18, 4, 1, pale); K.box(s * 62, 40, 21, 23, 48, 2, pale); K.box(s * 62, 40, 6, 3, 50, 3, c('granite')); for (let q = -1.5; q <= 1.5; q++) K.box(s * 62 + q * 1.8, 38, 1, 5, 50, 3.2, c('granite')); }
        return done(lm.rot);
      }
      case 'rm_santangelo': {   // 圣天使堡：哈德良陵墓改成的要塞，直径约 64 米的圆柱形主堡，四角五边形棱堡，顶上是青铜天使像
        K.box(0, 0, 112, 112, 0, 1, c('lawn')); for (const s of [-1, 1]) { K.box(s * 48, 0, 6, 96, 0, 9, tan); K.box(0, s * 48, 96, 6, 0, 9, tan); } for (const a of [-1, 1]) for (const q of [-1, 1]) K.cyl(a * 50, q * 50, 9, 0, 11, tan, 9, 5);
        K.cyl(0, 0, 32, 0, 21, trav, 32, 40); K.cyl(0, 0, 32.6, 21, 1.2, tan, 32.6, 40); K.cyl(0, 0, 22, 22.2, 10, tan, 22, 28); K.box(0, 4, 30, 24, 32.2, 9, c('apricot')); K.taper(0, 4, 30, 24, 26, 20, 41.2, 2, c('red'));
        K.box(0, 0, 3, 3, 41.2, 3, trav); K.box(0, 0, 1.4, 1, 44.2, 3.4, c('granite')); K.rod([-2.4, 46.5, 0], [2.4, 46.5, 0], .3, c('granite'));
        return done(lm.rot);
      }
      case 'rm_lateran': {   // 拉特朗圣若望大殿：罗马主教座堂，1735 年的巨柱式东立面，屋顶一排 15 尊大雕像
        K.box(-6, 0, 128, 56, 0, 30, trav); gable(-6, 0, 56, 128, 30, 9, c('red'), PI / 2); K.box(-40, 0, 30, 96, 0, 30, trav); gable(-40, 0, 30, 96, 30, 9, c('red'));
        K.box(60, 0, 8, 72, 0, 33, trav); colZ(64.5, -30, 30, 1, 28, 8, 1.4, w); arches(64.3, 0, 50, 2, 4.2, 10, 5, PI / 2, K.dark); arches(64.3, 0, 50, 15, 4.2, 9, 5, PI / 2, K.dark); K.box(61, 0, 10, 74, 33, 3, w); gable(61, 0, 26, 10, 36, 5, trav, PI / 2); for (let j = -7; j <= 7; j++) statues(62, 62, j * 4.8, 36, 1);
        return done(lm.rot);
      }
      case 'rm_smm': {   // 圣母大殿：巴洛克立面带凉廊，后面两座小穹顶，旁边是罗马最高的罗马式砖砌钟楼（约 75 米）
        K.box(-4, 0, 86, 34, 0, 24, trav); gable(-4, 0, 34, 86, 24, 7, c('red'), PI / 2); K.box(38, 0, 6, 46, 0, 27, trav); arches(41.2, 0, 30, 3, 4, 9, 5, PI / 2, K.dark); arches(41.2, 0, 30, 14, 4, 8, 3, PI / 2, K.dark); gable(38, 0, 20, 6, 27, 5, trav, PI / 2); statues(41, 41, -12, 27, 1); statues(41, 41, 12, 27, 1);
        for (const s of [-1, 1]) { K.cyl(-18, s * 22, 8, 0, 26, trav, 8, 16); K.dome(-18, s * 22, 8, 8, 26, 6, lead); K.cyl(-18, s * 22, 1.6, 32, 3, w, 1.6, 8); }
        K.box(28, -24, 9, 9, 0, 64, brick); for (let y = 30; y < 64; y += 7) { K.box(28, -24, 9.6, 9.6, y, .6, trav); arches(28, -19.4, 6, y + 1.2, 1.4, 4, 3, 0, K.dark); } K.taper(28, -24, 9, 9, .4, .4, 64, 11, brick);
        return done(lm.rot);
      }
      case 'rm_sanpaolo': {   // 城外圣保禄大殿：1823 年大火后重建的五廊大殿，正面金色马赛克，前有一圈柱廊庭院，后面是钟楼
        K.box(-8, 0, 120, 64, 0, 30, trav); gable(-8, 0, 30, 120, 30, 8, c('red'), PI / 2); for (const s of [-1, 1]) K.box(-8, s * 24, 120, 16, 0, 16, trav); K.box(-58, 0, 24, 90, 0, 30, trav); gable(-58, 0, 24, 90, 30, 7, c('red'));
        K.box(54, 0, 4, 64, 18, 12, trav); B.box(56.1, 22, 0, .2, 7, 52, gold, 0);
        for (const q of [-1, 1]) { colZ(90, -36, 36, 0, 10, 10, .7, w); colX(56, 90, q * 36, 0, 10, 8, .7, w); } K.box(73, 0, 34, 70, 0, .3, c('lawn')); K.box(73, 0, 2, 2, .3, 6, w);
        K.box(-74, -30, 10, 10, 0, 52, trav); K.cyl(-74, -30, 4, 52, 10, trav, 4, 12); K.cyl(-74, -30, 4.4, 62, 3, lead, 4.4, 12, .3);
        return done(lm.rot);
      }
      case 'rm_termini': {   // 罗马特米尼站：1950 年落成的现代主义站房，长长的玻璃门厅上是起伏的混凝土挑檐（「恐龙」），身后成排的站台雨棚
        K.box(0, 0, 230, 34, 0, 9, K.glass); K.box(0, 14, 230, 8, 0, 9, trav); for (let j = 0; j < 46; j++) { const x = -115 + (j + .5) * 5, y = 11 + sin(j / 46 * PI * 6) * 1.2; K.box(x, -4, 5.2, 42, y, 1.2, w); }
        K.box(0, 30, 240, 18, 0, 22, trav); K.windows(0, 30, 238, 18, 3, 18, 50, 4);
        for (let k = 0; k < 8; k++) K.box(-105 + k * 30, 120, 22, 160, 6, .8, K.concrete); for (let k = 0; k < 8; k++) for (let q = 0; q < 6; q++) K.box(-105 + k * 30, 50 + q * 30, .6, .6, 0, 6, c('steel'));
        return done(lm.rot);
      }
      case 'rm_civilta': {   // 意大利文明宫（「方形斗兽场」）：EUR 的白色石灰华立方体，每面 6 层、每层 9 个拱，底座四角立着骑马雕像
        K.box(0, 0, 76, 76, 0, 3, trav); K.steps(0, 44, 40, 12, 6, 3); K.box(0, 0, 52, 52, 3, 65, pale);
        for (let r = 0; r < 6; r++) { const y = 8 + r * 9.6; for (const [cx, cz, ry] of [[0, 26.05, 0], [0, -26.05, PI], [26.05, 0, PI / 2], [-26.05, 0, -PI / 2]]) arches(cx, cz, 44, y, 3.4, 6.6, 9, ry, K.dark); }
        for (const a of [-1, 1]) for (const q of [-1, 1]) { K.box(a * 32, q * 32, 4, 6, 3, 4, pale); K.box(a * 32, q * 32, 2, 4.2, 7, 4, pale); K.sphere(a * 32, q * 32, 12.5, .9, 1, .9, pale); }
        return done(lm.rot);
      }
      case 'rm_palasport': {   // EUR 体育宫：1960 年奥运会的圆形体育馆，玻璃环带上是奈尔维设计的肋拱穹顶
        K.cyl(0, 0, 58, 0, 2, trav, 58, 40); K.cyl(0, 0, 50, 2, 13, K.glass, 50, 40); for (let j = 0; j < 40; j++) { const a = j / 40 * TAU; K.box(cos(a) * 50.5, sin(a) * 50.5, 1.2, 1.2, 2, 13, K.concrete); }
        K.cyl(0, 0, 52, 15, 1.4, K.concrete, 52, 40); K.dome(0, 0, 51, 51, 16.4, 9, pale); for (let j = 0; j < 24; j++) { const a = j / 24 * TAU, P = t => [cos(a) * cos(t) * 51.2, 16.4 + sin(t) * 9.1, sin(a) * cos(t) * 51.2]; for (let k = 0; k < 5; k++) K.rod(P(k / 5 * PI / 2), P((k + 1) / 5 * PI / 2), .35, K.concrete); }
        return done(lm.rot);
      }
      case 'rm_olimpico': {   // 奥林匹克体育场：1953 年落成的椭圆形碗状看台与田径跑道，1960 年奥运会主场
        bowlOf(K, X, 136, 104, 24, c('blue'), true); return done(lm.rot);
      }
      case 'rm_flaminio': {   // 弗拉米尼奥体育场：1959 年奈尔维父子设计的球场，西侧看台上悬挑的薄壳雨棚
        bowlOf(K, X, 84, 62, 16, c('blue'), false); for (let j = -8; j <= 8; j++) { const x = j * 7; K.rod([x, 0, -60], [x, 18, -58], .7, K.concrete); } K.box(0, -50, 120, 22, 18, .8, K.concrete); return done(lm.rot);
      }
      case 'rm_caracalla': {   // 卡拉卡拉浴场：216 年落成的皇家浴场，如今只剩没有屋顶的巨大砖墙与拱门
        K.box(0, 0, 230, 124, 0, .3, c('lawn'));
        const wall = (x, z, W, D, H) => { K.box(x, z, W, D, 0, H, brick); };
        wall(0, -54, 214, 4, 22); wall(0, 54, 214, 4, 18); for (const s of [-1, 1]) { wall(s * 105, 0, 4, 110, 24); wall(s * 70, 0, 4, 100, 30); wall(s * 36, -10, 4, 70, 26); }
        wall(0, 0, 60, 4, 34); wall(0, 30, 50, 4, 28); K.cyl(0, 52, 18, 0, 26, brick, 18, 20); K.cyl(0, 52, 15, 0, 27, c('lawn'), 15, 20);
        for (const s of [-1, 1]) { arches(s * 70, 0, 80, 0, 6, 18, 5, s * PI / 2, K.dark); arches(0, s * 56.2, 180, 0, 7, 14, 9, s > 0 ? 0 : PI, K.dark); }
        return done(lm.rot);
      }
      case 'rm_piramide': {   // 塞斯提伍斯金字塔：公元前 12 年左右的白色大理石墓，底边约 30 米、高约 36 米，嵌在城墙边
        B.loft(K.rect(0, 0, 29.5, 29.5, 0), K.rect(0, 0, .2, .2, 36), pale); return done(lm.rot);
      }
      case 'rm_nuvola': {   // 云会议中心：钢与玻璃的长方盒子里悬着一朵白色的「云」（2016 年）
        const g0 = glass(37, 0xa9bcc8); K.box(0, 0, 176, 69, 0, 37, g0); K.box(0, 0, 178, 71, 37, 1, c('silver')); X.ribs(176, 69, 0, 37, 30, c('silver'), 0, 0, .35);
        for (const [x, r, y] of [[-30, 26, 18], [0, 30, 20], [30, 24, 17], [-55, 14, 16], [56, 14, 15]]) K.sphere(x, 0, y, r, 6, 20, w);
        return done(lm.rot);
      }
      case 'rm_auditorium': {   // 音乐公园礼堂：伦佐·皮亚诺设计的三座甲虫形音乐厅（铅灰色外壳），围着露天剧场
        K.box(0, 0, 290, 190, 0, .3, K.paving); for (const [x, z, rx, rz, h] of [[-80, -30, 50, 40, 22], [70, -40, 44, 36, 19], [0, 55, 36, 30, 16]]) { K.sphere(x, z, 0, rx, h, rz, lead); K.cyl(x, z, rx * .98, 0, 4, K.glass, rz * .98, 24); }
        for (let k = 0; k < 6; k++) band(30 - k * 3.5, 26 - k * 3, k * 1.2, 26.5 - k * 3.5, 23 - k * 3, (k + 1) * 1.2, trav, 32, 0, -10);
        return done(lm.rot);
      }
      case 'rm_maxxi': {   // 国立二十一世纪艺术博物馆（MAXXI）：扎哈·哈迪德设计的交错弯曲的混凝土长管，顶上是采光条
        const cc = K.concrete; for (const [x, z, W, D, y, ry] of [[-40, -20, 160, 26, 0, .1], [10, 10, 180, 22, 6, -.18], [60, -30, 120, 20, 12, .35], [-70, 30, 90, 22, 4, -.4]]) { B.box(x, y + 8, z, W, 12, D, cc, ry); for (let k = -3; k <= 3; k++) B.box(x + cos(ry) * k * W / 8, y + 14.1, z - sin(ry) * k * W / 8, W / 10, .3, D * .7, K.glass, ry); }
        K.box(0, 0, 280, 140, 0, .3, K.paving); return done(lm.rot);
      }
    }
    return null;
  });

  cities.ist = city((K, X, id, lm) => {
    const { c, done, arches, revolve, win, colX, gable, glass } = X, w = K.white;
    const stone = c('lime'), lead = c('lead'), pale = c('pale');
    // 一座宣礼塔：细圆身、n 层阳台、铅灰尖顶（高度按真高）
    const minaret = (x, z, h, r = 2.4, n = 2, m = stone) => {
      K.box(x, z, r * 3, r * 3, 0, h * .12, m); K.cyl(x, z, r * 1.25, h * .12, h * .06, m, r * 1.25, 12, r);
      K.cyl(x, z, r, h * .18, h * .62, m, r, 12, r * .92);
      for (let j = 0; j < n; j++) { const y = h * (.42 + j * .4 / Math.max(1, n)); K.cyl(x, z, r * 1.7, y, .8, m, r * 1.7, 12); K.cyl(x, z, r * 1.75, y + .8, .5, m, r * 1.75, 12); }
      K.cyl(x, z, r * .9, h * .8, h * .04, m, r * .9, 12); K.cyl(x, z, r * 1.05, h * .84, h * .15, lead, r * 1.05, 12, .08); K.rod([x, h * .99, z], [x, h + 1.6, z], .2, c('gold'));
    };
    // 奥斯曼清真寺：礼拜殿边长 S、高 H（墙顶），中央穹顶半径 R（穹高按一半），四面半穹顶；前院 court（深度），宣礼塔表 [[x, z, h, 层数]]
    const mosque = (S, H, R, court, mins, m = stone) => {
      K.box(0, 0, S, S, 0, H, m); K.windows(0, 0, S, S, 3, H - 5, Math.round(S / 5), 3);
      K.cyl(0, 0, R * 1.08, H, R * .35, m, R * 1.08, 24);   // 鼓座
      for (let j = 0; j < 16; j++) { const a = j / 16 * Math.PI * 2; K.box(Math.cos(a) * R * 1.1, Math.sin(a) * R * 1.1, 1.4, 1.4, H, R * .3, m); }
      K.dome(0, 0, R, R, H + R * .35, R * .5, lead); K.rod([0, H + R * .85, 0], [0, H + R * .85 + 3, 0], .25, c('gold'));
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) K.dome(dx * R * .95, dz * R * .95, R * .62, R * .62, H, R * .31, lead);   // 半穹顶
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { K.cyl(sx * S * .36, sz * S * .36, 4.5, H, 2, m, 4.5, 10); K.dome(sx * S * .36, sz * S * .36, 4.5, 4.5, H + 2, 2.3, lead); }   // 四角小穹顶
      if (court) {   // 前院：回廊上一排小穹顶，中央净水亭
        const cz = -S / 2 - court / 2; K.box(0, cz, S * .95, court, 0, .3, pale);
        for (const s of [-1, 1]) { K.box(s * S * .45, cz, 6, court, 0, 7, m); K.box(0, cz + s * court * .47, S * .95, 6, 0, 7, m); }
        for (let i = 0; i < 8; i++) { const t = (i + .5) / 8 - .5; for (const s of [-1, 1]) { K.dome(t * S * .9, cz + s * court * .47, 2.6, 2.6, 7, 1.3, lead); K.dome(s * S * .45, cz + t * court * .9, 2.6, 2.6, 7, 1.3, lead); } }
        K.cyl(0, cz, 4, 0, 4, m, 4, 12); K.dome(0, cz, 4.4, 4.4, 4, 2, lead);
      }
      for (const q of mins) minaret(q[0], q[1], q[2], q[4] || 2.4, q[3] || 2);
    };
    switch (id) {
      case 'ist_ayasofya': {   // 圣索菲亚：537 年落成的拜占庭大教堂，土黄色的墙身与巨大的扶壁，直径约 31 米的中央穹顶高约 55 米，东西两侧半穹顶；奥斯曼时期加建四座宣礼塔
        const o = c('apricot');
        K.box(0, 0, 80, 70, 0, 24, o); K.box(0, 0, 44, 44, 24, 12, o);
        for (const s of [-1, 1]) { K.box(s * 26, 0, 10, 48, 24, 10, o); K.box(0, s * 30, 30, 8, 24, 16, o); }   // 扶壁
        K.cyl(0, 0, 17, 36, 3, o, 17, 32); for (let j = 0; j < 40; j++) { const a = j / 40 * Math.PI * 2; win(Math.cos(a) * 17.05, Math.sin(a) * 17.05, 36.4, 1.2, 2, -a + Math.PI / 2); }
        K.dome(0, 0, 16, 16, 39, 8, lead);
        for (const s of [-1, 1]) { K.dome(s * 22, 0, 15, 15, 30, 7.5, lead); K.dome(s * 36, 0, 7, 7, 24, 3.5, lead); }
        for (const [x, z, m] of [[-44, -38, c('brick')], [44, -38, stone], [-44, 38, stone], [44, 38, stone]]) minaret(x, z, 60, 2.4, 1, m);
        for (const [x, z] of [[-30, -48], [30, -50], [0, -52]]) K.tree(x, z, 4);
        return done();
      }
      case 'ist_bluemosque': {   // 苏丹艾哈迈德清真寺：1616 年落成，中央穹顶直径约 23.5 米、高 43 米，四面半穹顶层层叠落；六座宣礼塔，前院与礼拜殿一样大
        mosque(64, 26, 12, 60, [[-36, 36, 64, 3], [36, 36, 64, 3], [-36, -36, 64, 3], [36, -36, 64, 3], [-34, -94, 56, 2], [34, -94, 56, 2]]);
        return done();
      }
      case 'ist_suleymaniye': {   // 苏莱曼尼耶清真寺：建筑师锡南 1557 年完成，中央穹顶直径约 26.5 米、高 53 米；四座宣礼塔立在前院四角，靠礼拜殿的两座更高
        mosque(60, 28, 13, 56, [[-30, -32, 76, 3], [30, -32, 76, 3], [-30, -88, 56, 2], [30, -88, 56, 2]]);
        K.box(0, 50, 90, 30, 0, 6, stone); for (let i = 0; i < 6; i++) K.dome(-38 + i * 15, 50, 4, 4, 6, 2, lead);   // 后面的经学院
        return done();
      }
      case 'ist_camlicamosque': {   // 恰姆勒贾清真寺：2019 年启用的大清真寺，按奥斯曼古典样式建造，中央穹顶直径约 34 米，六座宣礼塔高约 107 米
        mosque(84, 34, 17, 70, [[-48, 48, 107, 3, 3], [48, 48, 107, 3, 3], [-48, -48, 107, 3, 3], [48, -48, 107, 3, 3], [-44, -118, 90, 2, 2.8], [44, -118, 90, 2, 2.8]], pale);
        return done();
      }
      case 'ist_ortakoy': {   // 奥塔柯伊清真寺：1856 年的新巴洛克式小清真寺，白色石墙、大拱窗，单穹顶，两座细宣礼塔，立在海峡岸边、博斯普鲁斯大桥脚下
        K.box(0, 4, 40, 34, 0, .3, pale);
        K.box(0, 0, 20, 20, 0, 16, w); arches(0, 10.05, 14, 3, 4, 10, 2, 0, K.dark); arches(10.05, 0, 14, 3, 4, 10, 2, Math.PI / 2, K.dark); arches(-10.05, 0, 14, 3, 4, 10, 2, -Math.PI / 2, K.dark);
        K.cyl(0, 0, 8, 16, 3, w, 8, 20); K.dome(0, 0, 7.6, 7.6, 19, 3.8, lead);
        K.box(0, -14, 26, 8, 0, 9, w); minaret(-11, -12, 30, 1.4, 1, w); minaret(11, -12, 30, 1.4, 1, w);
        return done();
      }
      case 'ist_topkapi': {   // 托普卡珀宫：1478 年起奥斯曼苏丹的宫殿，几进庭院里散落着低矮的殿阁、铅灰色的小穹顶与烟囱，正义塔是尖顶的方塔；四周大树成荫
        const S = Math.min(lm.w, 300) / 300;
        K.box(0, 0, 300 * S, 340 * S, 0, .3, pale);
        const pav = (x, z, ww, dd, h, domes) => { K.box(x * S, z * S, ww * S, dd * S, 0, h, stone); K.roof(x * S, z * S, ww * S + 2, dd * S + 2, h, 3, lead, 1); for (let i = 0; i < domes; i++) K.dome((x - ww / 2 + (i + .5) * ww / domes) * S, z * S, 3.6, 3.6, h + 1, 1.8, lead); };
        pav(-60, -100, 120, 20, 9, 6); pav(60, -40, 20, 110, 8, 0); pav(-70, -20, 24, 80, 8, 4); pav(-20, 40, 60, 24, 10, 3); pav(40, 80, 40, 30, 9, 2); pav(-60, 110, 50, 24, 8, 3); pav(70, 130, 36, 20, 7, 2);
        K.box(-30 * S, -70 * S, 9, 9, 0, 30, stone); K.cyl(-30 * S, -70 * S, 5.2, 30, 9, lead, 5.2, 8, .1);   // 正义塔
        for (const s of [-1, 1]) K.box(0, s * 170 * S, 300 * S, 4, 0, 8, stone);
        for (let i = 0; i < 18; i++) K.tree(((i * 53) % 260 - 130) * S, ((i * 97) % 300 - 150) * S, 5);
        return done();
      }
      case 'ist_galata': {   // 加拉塔塔：1348 年热那亚人修建的圆形石塔，高约 67 米，顶层是一圈观景回廊和铅灰色的圆锥顶
        K.cyl(0, 0, 9, 0, 48, c('granite'), 9, 24, 8.2);
        for (let k = 0; k < 4; k++) for (let j = 0; j < 8; j++) { const a = j / 8 * Math.PI * 2 + k * .4; win(Math.cos(a) * 8.6, Math.sin(a) * 8.6, 10 + k * 9, 1.2, 2.2, -a + Math.PI / 2); }
        K.cyl(0, 0, 9.2, 48, 1, stone, 9.2, 24); K.cyl(0, 0, 8.2, 49, 5, c('cream'), 8.2, 24);
        for (let j = 0; j < 16; j++) { const a = j / 16 * Math.PI * 2; win(Math.cos(a) * 8.25, Math.sin(a) * 8.25, 49.5, 1.4, 3.5, -a + Math.PI / 2); }
        K.cyl(0, 0, 9.6, 54, 1, stone, 9.6, 24); K.cyl(0, 0, 9.2, 55, 12, lead, 9.2, 24, .2);
        return done();
      }
      case 'ist_maiden': {   // 少女塔：于斯屈达尔岸外礁石上的小塔，白色的石屋与方塔，顶上是铅灰色的尖顶和灯
        K.cyl(0, 0, 19, -.5, 2.5, c('granite'), 16, 16); K.box(4, 0, 26, 14, 2, 7, w); K.windows(4, 0, 26, 14, 3, 4, 6, 1);
        K.box(-8, 0, 7, 7, 2, 14, w); K.box(-8, 0, 7.8, 7.8, 16, .6, stone); K.cyl(-8, 0, 3, 16.6, 2.4, w, 3, 8); K.cyl(-8, 0, 3.4, 19, 4, lead, 3.4, 8, .1);
        if (K.N) K.box(-8, 0, 2, 2, 17.2, 1.4, K.lamp);
        return done();
      }
      case 'ist_dolmabahce': {   // 多尔玛巴赫切宫：1856 年落成的苏丹宫殿，沿海峡展开约 280 米的白色新古典立面，中央是带穹顶的大礼宾厅
        const cr = c('cream');
        K.box(0, 0, 250, 36, 0, 15, cr); K.windows(0, 0, 248, 36, 3, 10, 50, 2); K.box(0, 0, 252, 37, 15, .8, w);
        K.box(0, 0, 50, 46, 0, 22, cr); K.windows(0, 0, 50, 46, 3, 16, 10, 3); K.box(0, 0, 52, 48, 22, .8, w); K.dome(0, 0, 18, 18, 22.8, 6, lead);
        for (const s of [-1, 1]) { K.box(s * 95, 0, 30, 40, 0, 17, cr); K.box(s * 95, 0, 31, 41, 17, .7, w); }
        K.box(0, 24, 280, 4, 0, 1.2, stone);   // 海边的石砌岸墙
        for (let i = 0; i < 9; i++) K.tree(-120 + i * 30, -30, 5);
        return done();
      }
      case 'ist_rumeli': {   // 鲁梅利堡：1452 年征服者穆罕默德二世为封锁海峡修建的要塞，三座大塔沿山坡由城墙连起来
        const g = c('granite');
        const tower = (x, z, r, h) => { K.cyl(x, z, r, 0, h, g, r, 20); K.cyl(x, z, r + .6, h, 1.4, g, r + .6, 20); for (let j = 0; j < 14; j++) { const a = j / 14 * Math.PI * 2; K.box(x + Math.cos(a) * (r + .3), z + Math.sin(a) * (r + .3), 1.6, 1.6, h + 1.4, 1.6, g); } };
        tower(-80, 30, 12, 28); tower(60, -40, 11, 26); tower(80, 50, 9, 22);
        const wall = (x0, z0, x1, z1) => { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 8); for (let i = 0; i < n; i++) { const t = (i + .5) / n; K.box(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, 9, 4, 0, 10, g); } };
        wall(-80, 30, 60, -40); wall(60, -40, 80, 50); wall(80, 50, -80, 30); wall(-80, 30, -110, -10);
        for (const [x, z] of [[-20, 10], [10, 30], [30, -10], [-40, 40]]) K.tree(x, z, 5);
        return done();
      }
      case 'ist_haydarpasa': {   // 海达尔帕夏火车站：1908 年德国建筑师设计的新古典主义站房，石墙、陡坡屋顶，两端各有一座圆形角楼；门前是渡轮码头
        const t = c('tan'); K.box(0, 0, 84, 36, 0, 20, t); K.windows(0, 0, 82, 36, 3, 15, 14, 3); K.roof(0, 0, 86, 38, 20, 8, c('copper'), 1.2);
        for (const s of [-1, 1]) { K.cyl(s * 40, 16, 6, 0, 26, t, 6, 16); K.cyl(s * 40, 16, 6.5, 26, 9, c('copper'), 6.5, 16, .2); }
        K.box(0, -40, 60, 40, 0, 7, c('steel'));   // 站台雨棚
        return done();
      }
      case 'ist_sirkeci': {   // 锡尔凯吉火车站：1890 年东方快车的终点站，奶油色墙身配红砖带、马蹄形拱窗与玫瑰花窗，正门旁有钟楼
        const cr = c('cream'), b = c('brick');
        K.box(0, 0, 88, 24, 0, 13, cr); for (const y of [4, 8.5, 13]) K.box(0, 0, 88.6, 24.6, y, .6, b); arches(0, 12.05, 76, 2, 3, 6, 12, 0, K.dark);
        K.box(0, 0, 20, 26, 0, 18, cr); win(0, 13.1, 8, 7, 8, 0, K.dark); K.box(0, 0, 21, 27, 18, .8, b);
        for (const s of [-1, 1]) { K.box(s * 13, 10, 5, 5, 0, 24, cr); K.cyl(s * 13, 10, 3.2, 24, 4, b, 3.2, 8, .3); }
        K.box(0, -30, 80, 30, 0, 6, c('steel'));
        return done();
      }
      case 'ist_bridge1': case 'ist_bridge2': case 'ist_bridge3': {   // 跨海悬索桥：两座钢桥塔（门形，两柱一横梁）、主缆与吊索；桥面和引桥沿真实道路生成，整座桥按一半高度建，屏幕上比例正确
        const P = { ist_bridge1: [537, 82, 32, 17, 230], ist_bridge2: [545, 55, 32, 20, 210], ist_bridge3: [704, 161, 32, 29, 380] }[id];
        const half = P[0], top = P[1], deck = P[2], hw = P[3] + 2, side = P[4], st = id === 'ist_bridge3' ? c('silver') : c('steel'), cable = c('lead');
        for (const s of [-1, 1]) {
          for (const q of [-1, 1]) K.box(s * half, q * hw, 5, 5, 0, top, st);
          for (const y of [deck + 2, top * .62, top - 2]) K.box(s * half, 0, 5, hw * 2 + 4, y, 3, st);
          K.box(s * (half + side), 0, 30, hw * 2 + 10, 0, deck * .6, K.concrete);   // 锚碇
        }
        const n = 24, sag = deck + 4;
        for (const q of [-hw, hw]) {
          for (let j = 0; j < n; j++) {   // 主跨抛物线
            const x0 = -half + j * 2 * half / n, x1 = x0 + 2 * half / n, y = x => sag + (top - sag) * (x / half) * (x / half);
            K.rod([x0, y(x0), q], [x1, y(x1), q], 1.2, cable);
            if (j) K.rod([x0, y(x0), q], [x0, deck, q], .25, cable);
          }
          for (const s of [-1, 1]) { K.rod([s * half, top, q], [s * (half + side), deck * .6, q], 1.2, cable); for (let j = 1; j < 6; j++) { const x = s * (half + side * j / 6), y = top + (deck * .6 - top) * j / 6; if (y > deck + 2) K.rod([x, y, q], [x, deck, q], .25, cable); } }
        }
        if (id === 'ist_bridge3') for (const s of [-1, 1]) for (let j = 1; j <= 8; j++) for (const q of [-hw, hw]) K.rod([s * half, top - 6 - j * 3, q], [s * (half - j * 38), deck, q * .6], .3, c('silver'));   // 斜拉索
        return done();
      }
      case 'ist_camlicatower': {   // 恰姆勒贾塔：2021 年启用的电视塔，高约 369 米；渐收的混凝土塔身中部是一组观景与餐厅平台，顶上是天线桅杆
        revolve([[0, 26], [6, 22], [40, 13], [120, 9], [150, 8], [165, 16], [172, 18], [190, 18], [196, 12], [205, 7], [268, 5]], K.concrete, 24);
        K.cyl(0, 0, 18.2, 172, 18, X.glass(2021, 0x7fa8c8), 18.2, 28); if (K.N) K.cyl(0, 0, 18.5, 180, .6, K.lamp, 18.5, 28);
        K.cyl(0, 0, 3.4, 268, 70, w, 2.2, 12); K.cyl(0, 0, 1.6, 338, 31, c('red'), .5, 10);
        return done();
      }
      case 'ist_sapphire': {   // 伊斯坦布尔蓝宝石大厦：2011 年落成，高 261 米（含尖顶）；蓝绿色的双层玻璃幕墙，平面是收窄的长方形，顶上是尖顶
        const g = glass(2011, 0x7fb3c0);
        K.taper(0, 0, 54, 40, 40, 30, 0, 180, g); K.taper(0, 0, 40, 30, 22, 18, 180, 58, g); K.box(0, 0, 60, 46, 0, 12, K.concrete);
        K.taper(0, 0, 8, 6, .6, .6, 238, 23, c('silver'));
        return done();
      }
      case 'ist_olympic': {   // 阿塔图尔克奥林匹克体育场：2002 年落成，约七万六千座；田径跑道外一圈看台，主看台上方是一道新月形的白色钢拱顶棚
        const rx = 150, rz = 125, s = c('blue'); bowlOf(K, X, rx, rz, 34, s, true);
        for (let j = 0; j <= 20; j++) { const a = Math.PI * (1.08 + j / 20 * .84), b = Math.PI * (1.08 + (j + 1) / 20 * .84); if (j < 20) K.rod([Math.cos(a) * rx * .78, 52 - Math.abs(j - 10) * 1.2, Math.sin(a) * rz * .78], [Math.cos(b) * rx * .78, 52 - Math.abs(j + 1 - 10) * 1.2, Math.sin(b) * rz * .78], 1.6, w); K.rod([Math.cos(a) * rx * .78, 52 - Math.abs(j - 10) * 1.2, Math.sin(a) * rz * .78], [Math.cos(a) * rx * .98, 34, Math.sin(a) * rz * .98], .5, w); }
        return done();
      }
    } return null;
  });

  // ---------------- 天津（v3.7） ----------------
  cities.tj = city((K, X, id, lm) => {
    const { B, c, done, revolve, win, colZ, gable, glass, wheel, band, ngon, loft, chamfer } = X, w = K.white;
    const brick = c('brick'), copper = c('copper'), steel = c('steel'), silver = c('silver'), pale = c('pale');
    switch (id) {
      case 'tj_eye': {   // 天津之眼：永乐桥上的摩天轮，直径约 110 米、总高约 120 米，48 个透明吊舱；两侧 A 形钢支架立在桥面上（轮按半高建）
        K.box(0, 0, 130, 34, 0, 9, K.concrete); K.box(0, 0, 132, 36, 9, 1, w);
        const R0 = 55, cy = 33, n = 48; wheel(R0, cy, n, .7, .25, 1.8, K.glass, steel, 6);
        for (const s of [-1, 1]) { K.rod([-22, 10, s * 15], [0, cy, s * 3.2], 1.2, w); K.rod([22, 10, s * 15], [0, cy, s * 3.2], 1.2, w); }
        K.cyl(0, 0, 2.2, cy - 1.1, 2.2, steel, 2.2, 12);
        return done(lm.rot);
      }
      case 'tj_tower': {   // 天津广播电视塔（天塔）：1991 年落成，高约 415 米，立在天塔湖中；圆形混凝土塔身，约 250 米处是多层圆盘形的观光层，顶上是天线
        K.cyl(0, 0, 40, 0, .4, c('water'), 40, 32); K.cyl(0, 0, 26, 0, 6, K.concrete, 26, 28);
        revolve([[6, 18], [20, 11], [120, 8.5], [236, 7.5], [240, 18], [246, 23], [262, 23], [268, 18], [276, 12], [282, 7], [300, 5]], K.concrete, 28);
        K.cyl(0, 0, 23.3, 248, 12, glass(1991, 0x7f9cb8), 23.3, 32); if (K.N) K.cyl(0, 0, 23.6, 254, .6, K.lamp, 23.6, 32);
        K.cyl(0, 0, 3, 300, 70, w, 1.8, 12); K.cyl(0, 0, 1.4, 370, 45, c('red'), .4, 10);
        return done();
      }
      case 'tj_wfc': {   // 天津环球金融中心（津塔）：2010 年落成，高约 337 米；平面像展开的帆，绿色玻璃幕墙，竖向的折线分格
        const g = glass(2010, 0x86b8b0), pl = (k) => [[-26 * k, -20 * k], [18 * k, -24 * k], [30 * k, -8 * k], [24 * k, 16 * k], [-6 * k, 24 * k], [-30 * k, 8 * k]];
        K.box(0, 0, 70, 60, 0, 14, K.concrete); loft(pl(1), 14, pl(.94), 250, g, false); loft(pl(.94), 250, pl(.72), 320, g); K.taper(0, 0, 6, 6, .8, .8, 320, 17, silver);
        return done(lm.rot);
      }
      case 'tj_ctf': {   // 天津周大福金融中心：2019 年落成，高约 530 米；四角圆润、逐段收分的玻璃塔身，层层外挑的曲面幕墙，顶部渐收成冠
        const g = glass(2019, 0x9db6c8);
        K.box(0, 0, 80, 80, 0, 16, K.concrete);
        const tiers = [[16, 1], [120, .93], [230, .82], [330, .7], [420, .56], [480, .42], [520, .2]];
        for (let i = 0; i + 1 < tiers.length; i++) loft(chamfer(64 * tiers[i][1], 64 * tiers[i][1], 14 * tiers[i][1]), tiers[i][0], chamfer(64 * tiers[i + 1][1], 64 * tiers[i + 1][1], 14 * tiers[i + 1][1]), tiers[i + 1][0], g, i + 2 === tiers.length);
        for (const y of [120, 230, 330, 420]) K.box(0, 0, 64 * .95, 64 * .95, y - 1, 2, silver);
        return done(lm.rot);
      }
      case 'tj_station': {   // 天津站：1988 年改建落成的站房，中央是带巨大穹顶的候车大厅，两翼对称的长楼，站前广场，后面是站台雨棚
        K.box(0, 0, 200, 50, 0, 22, pale); K.windows(0, 0, 200, 50, 3, 16, 32, 3); K.box(0, 0, 202, 52, 22, 1.2, w);
        K.box(0, 0, 60, 60, 0, 26, pale); K.cyl(0, 0, 26, 26, 6, pale, 26, 28); K.dome(0, 0, 26, 26, 32, 14, copper); K.rod([0, 46, 0], [0, 52, 0], .4, c('gold'));
        for (const s of [-1, 1]) { K.box(s * 92, 0, 16, 54, 0, 28, pale); K.box(s * 92, 0, 18, 56, 28, 1.2, w); }
        K.box(0, 70, 230, 80, 0, 8, steel);
        return done(lm.rot);
      }
      case 'tj_west': {   // 天津西站：2011 年改建的京沪高铁大站，长约 400 米的巨型拱顶候车大厅，玻璃与钢网壳的筒形屋面，两端是玻璃山墙
        const g = glass(2011, 0x9ab6c8), R0 = 58, n = 16, L = 200;
        const prof = []; for (let j = 0; j <= n; j++) { const t = j / n * PI; prof.push([cos(t) * R0, sin(t) * 46]); }
        for (let j = 0; j < n; j++) B.quad([-L, prof[j][1], prof[j][0]], [L, prof[j][1], prof[j][0]], [L, prof[j + 1][1], prof[j + 1][0]], [-L, prof[j + 1][1], prof[j + 1][0]], j % 2 ? g : silver);
        for (let k = -8; k <= 8; k++) for (let j = 0; j < n; j++) K.rod([k * L / 8, prof[j][1] + .2, prof[j][0]], [k * L / 8, prof[j + 1][1] + .2, prof[j + 1][0]], .4, w);
        for (const s of [-1, 1]) for (let j = 0; j < n; j++) B.tri([s * L, 0, 0], [s * L, prof[j][1], prof[j][0]], [s * L, prof[j + 1][1], prof[j + 1][0]], g);
        K.box(0, 0, L * 2, R0 * 2, 0, 1, K.concrete);
        return done(lm.rot);
      }
      case 'tj_binhai': {   // 滨海站：2015 年京津城际延伸线的终点（原于家堡站），地面上是一个贝壳形的钢网格玻璃穹顶，站台在地下
        const g = glass(2015, 0xa8c6d6); K.cyl(0, 0, 80, 0, .4, K.paving, 70, 40);
        K.dome(0, 0, 70, 62, .4, 20, g);
        for (let j = 0; j < 24; j++) { const a = j / 24 * TAU; for (let k = 0; k < 6; k++) { const t0 = k / 6 * PI / 2, t1 = (k + 1) / 6 * PI / 2; K.rod([cos(a) * 70 * cos(t0), .4 + sin(t0) * 20, sin(a) * 62 * cos(t0)], [cos(a) * 70 * cos(t1), .4 + sin(t1) * 20, sin(a) * 62 * cos(t1)], .5, w); } }
        return done(lm.rot);
      }
      case 'tj_xikai': {   // 西开教堂：1916 年建成的罗曼式天主教堂，红黄相间的砖墙，正面两座钟楼和后面一座塔顶着绿色铜皮穹顶
        const y = c('apricot');
        K.box(0, 0, 26, 56, 0, 18, y); for (const yy of [5, 10, 15]) K.box(0, 0, 26.4, 56.4, yy, .8, brick); gable(0, 0, 26, 56, 18, 7, brick);
        for (const s of [-1, 1]) { K.box(s * 9, -26, 8, 8, 0, 30, y); K.box(s * 9, -26, 8.6, 8.6, 30, 1, brick); K.cyl(s * 9, -26, 4.2, 31, 4, y, 4.2, 12); K.dome(s * 9, -26, 4.4, 4.4, 35, 5, copper); K.rod([s * 9, 40, -26], [s * 9, 43, -26], .3, c('gold')); }
        K.box(0, 24, 10, 10, 0, 26, y); K.cyl(0, 24, 5, 26, 4, y, 5, 12); K.dome(0, 24, 5.2, 5.2, 30, 6, copper);
        win(0, -30.1, 4, 6, 10, 0, K.dark);
        return done(lm.rot);
      }
      case 'tj_qyc': {   // 天津劝业场：1928 年落成的百货大楼，五层的转角大楼，转角上加高到七层的塔楼，顶上是带旗杆的穹顶
        const cr = c('cream');
        K.box(0, 0, 70, 60, 0, 24, cr); K.windows(0, 0, 70, 60, 3, 20, 14, 5); K.box(0, 0, 71, 61, 24, 1.2, w);
        K.box(-28, -24, 18, 18, 0, 36, cr); K.windows(-28, -24, 18, 18, 3, 32, 4, 8); K.box(-28, -24, 19, 19, 36, 1, w);
        K.cyl(-28, -24, 6.5, 37, 5, cr, 6.5, 12); K.dome(-28, -24, 7, 7, 42, 6, copper); K.rod([-28, 48, -24], [-28, 54, -24], .3, w);
        return done(lm.rot);
      }
      case 'tj_olympic': {   // 天津奥林匹克中心体育场（水滴）：2007 年落成，银色的水滴形外壳包住椭圆看台，周围一圈水面
        const rx = 190, rz = 135;
        K.cyl(0, 0, rx * 1.12, 0, .4, c('water'), rz * 1.15, 48);
        bowlOf(K, X, rx * .78, rz * .75, 30, c('blue'), true);
        for (let k = 0; k < 10; k++) { const t0 = k / 10, t1 = (k + 1) / 10, r0 = 1 - t0 * .2, r1 = 1 - t1 * .2; band(rx * r0, rz * r0 * (1 + .12 * t0), 53 * sin(t0 * PI / 2) * (k ? 1 : 0), rx * r1, rz * r1 * (1 + .12 * t1), 53 * sin(t1 * PI / 2), silver, 48); }
        return done(lm.rot);
      }
      case 'tj_museum': {   // 天津博物馆：2004 年落成，形似展翅天鹅的弧形屋顶从湖面升起，两侧玻璃幕墙
        const g = glass(2004, 0x9cbbd0);
        K.cyl(0, 40, 70, 0, .4, c('water'), 30, 24); K.box(0, 0, 150, 70, 0, 14, g);
        for (let j = 0; j < 12; j++) { const t0 = j / 12, t1 = (j + 1) / 12, x0 = -75 + t0 * 150, x1 = -75 + t1 * 150, h0 = 14 + 20 * sin(t0 * PI), h1 = 14 + 20 * sin(t1 * PI); B.quad([x0, h0, -40], [x1, h1, -40], [x1, h1, 40], [x0, h0, 40], w); B.quad([x0, 14, 40], [x1, 14, 40], [x1, h1, 40], [x0, h0, 40], g); B.quad([x1, 14, -40], [x0, 14, -40], [x0, h0, -40], [x1, h1, -40], g); }
        return done(lm.rot);
      }
      case 'tj_theatre': {   // 天津大剧院：2012 年落成，大剧场、音乐厅和多功能厅三个厅上面盖着一片巨大的弧形屋面，屋面前端伸向湖面
        const g = glass(2012, 0x9fb8c4);
        for (const [x, ww, h] of [[-55, 60, 30], [10, 56, 26], [65, 40, 20]]) { K.box(x, 6, ww, 70, 0, h, g); K.box(x, 6, ww + 1, 71, h, 1, w); }
        const n = 20; for (let j = 0; j < n; j++) { const a = -1.1 + j / n * 2.2, b = -1.1 + (j + 1) / n * 2.2, r = 100; B.quad([sin(a) * r, 34 + cos(a) * 6, -cos(a) * 60 + 40], [sin(b) * r, 34 + cos(b) * 6, -cos(b) * 60 + 40], [sin(b) * r, 34 + cos(b) * 6, -cos(b) * 60 - 40], [sin(a) * r, 34 + cos(a) * 6, -cos(a) * 60 - 40], w); }
        for (const x of [-80, -40, 0, 40, 80]) K.rod([x, 0, -40], [x, 33, -40], 1, w);
        return done(lm.rot);
      }
      case 'tj_maritime': {   // 国家海洋博物馆：2019 年开馆，几道长长的展厅像鱼群一样从岸上伸向海面，银灰色金属屋面、端头是玻璃
        const g = glass(2019, 0x9fc0d0);
        K.box(-70, 0, 90, 180, 0, 18, silver);
        for (const [z, L, h] of [[-72, 260, 26], [-30, 300, 30], [14, 280, 28], [58, 240, 24]]) {
          for (let j = 0; j < 10; j++) { const t0 = j / 10, t1 = (j + 1) / 10, x0 = -100 + t0 * L, x1 = -100 + t1 * L, w0 = 30 * (1 - t0 * .6), w1 = 30 * (1 - t1 * .6), h0 = h * (1 - t0 * .5), h1 = h * (1 - t1 * .5);
            B.quad([x0, h0, z - w0 / 2], [x1, h1, z - w1 / 2], [x1, h1, z + w1 / 2], [x0, h0, z + w0 / 2], silver); B.quad([x0, 0, z + w0 / 2], [x1, 0, z + w1 / 2], [x1, h1, z + w1 / 2], [x0, h0, z + w0 / 2], silver); B.quad([x1, 0, z - w1 / 2], [x0, 0, z - w0 / 2], [x0, h0, z - w0 / 2], [x1, h1, z - w1 / 2], silver); }
          B.quad([-100 + L, 0, z - 6], [-100 + L, 0, z + 6], [-100 + L, h * .5, z + 6], [-100 + L, h * .5, z - 6], g);
        }
        return done(lm.rot);
      }
      case 'tj_dagu': {   // 大沽口炮台：海河入海口南岸的清代炮台遗址，夯土台基上残存的炮位，旁边是遗址博物馆
        const d = c('dirt');
        K.taper(0, 0, 60, 50, 36, 28, 0, 8, d); K.box(0, 0, 36, 28, 8, .6, c('lawn'));
        for (const [x, z] of [[-8, -6], [6, -6], [0, 6]]) { K.cyl(x, z, 1.2, 8.6, 1.2, c('granite'), 1.2, 8); K.rod([x, 9.6, z], [x + 4, 10.4, z - 2], .5, c('granite')); }
        K.box(40, 20, 40, 24, 0, 8, c('granite')); K.box(40, 20, 41, 25, 8, .6, w);
        return done(lm.rot);
      }
      case 'tj_teda': {   // 泰达足球场：2004 年落成的专业足球场，长方形看台四面封闭，屋顶是白色钢桁架挑篷
        K.box(0, 0, 105, 68, 0, .5, c('lawn'));
        for (const s of [-1, 1]) { K.box(0, s * 70, 160, 40, 0, 28, K.concrete); K.box(s * 100, 0, 40, 100, 0, 24, K.concrete); }
        for (const s of [-1, 1]) { K.box(0, s * 66, 166, 46, 36, 2, w); K.box(s * 96, 0, 46, 106, 32, 2, w); for (let k = -4; k <= 4; k++) K.rod([k * 20, 28, s * 92], [k * 20, 38, s * 60], .8, w); }
        return done(lm.rot);
      }
      case 'tj_library': {   // 滨海图书馆（滨海之眼）：2017 年开馆，白色方盒子的正面开着一个眼睛形的大洞，里面是球形报告厅和层层叠叠的书架
        K.box(0, 0, 120, 70, 0, 26, w); K.box(0, 0, 121, 71, 26, 1, pale);
        const n = 24; for (let j = 0; j < n; j++) { const a = j / n * TAU, b = (j + 1) / n * TAU; B.quad([cos(a) * 34, 13 + sin(a) * 10, -35.2], [cos(b) * 34, 13 + sin(b) * 10, -35.2], [cos(b) * 30, 13 + sin(b) * 8, -35.2], [cos(a) * 30, 13 + sin(a) * 8, -35.2], c('apricot')); }
        K.box(0, -35.3, 58, 1, 6, 14, K.dark); K.sphere(0, -28, 13, 9, 6, 9, w);
        return done(lm.rot);
      }
    } return null;
  });

  // 成都（v3.8）：熊猫塔、环球中心、IFS、来福士、武侯祠与锦里、杜甫草堂、青羊宫、文殊院、宽窄巷子、博物馆、成都东站与火车北站、两座会展中心、东安湖体育场、合江亭与宝光寺
  // 厦门。坐标与朝向随地标，双塔和两座火车站按建筑轮廓分段。
  cities.xm = city((K, X, id, lm, R) => {
    const { B, c, done, glass, prism, chamfer, revolve, ribs, arches, colX, win } = X;
    const { w, d, h } = lm, white = K.white, red = c('red'), stone = c('granite');
    switch (id) {
      case 'xm_twins': {
        // 海峡大厦。三面弧形玻璃幕墙在外沿汇成帆尖，249 米以上为斜切钢构塔冠。
        const blue = glass(300, 0x7eaaca), edge = c('silver');
        prism(chamfer(140, 64, 13, 0, 5), 0, 28, K.glass);
        for (const y of [7, 16, 27]) prism(chamfer(142, 66, 13, 0, 5), y, y+1.5, edge);
        const arc = [[46,-10],[50,1],[57,12],[65,20],[75,26],[87,29],[95,18],[101,5],[104,-9],[102,-21],[89,-25],[76,-26],[65,-23],[54,-17]];
        for (const s of [-1,1]) {
          const section = t => arc.map(([x,z]) => {
            const f = 1 - .29*t*t;
            return [s*(96+(x-96)*f), 249*t, z*f];
          });
          let base = section(0);
          for (let i=1; i<=8; i++) {
            const top = section(i/8);
            B.loft(base,top,blue,false);
            for (const k of [0,5,9]) K.rod(base[k],top[k],.94,edge);
            base = top;
          }
          const crown = base.map(([x,,z]) => [x, h-1-(102-Math.abs(x))*1.1, z]);
          B.loft(base,crown,blue);
          for (let j=0; j<arc.length; j++) {
            K.rod(base[j],crown[j],.55,edge);
            K.rod(crown[j],crown[(j+1)%arc.length],.84,edge);
          }
        }
        break;
      }
      case 'xm_stadium': {
        // 白鹭体育场。朝海的西看台留出开口，两道起伏的钢拱托起悬挑屋面。
        const a=w/2, b=d/2, silver=c('silver');
        bowlOf(K,X,a*.82,b*.79,h*.44,c('blue'),true);
        const rim = (u,r,t) => [a*r*cos(u), h*(.57+t*(.40*sin(u)**2+.04*sin(u))), b*r*sin(u)];
        for (let j=0; j<64; j++) {
          const u=j*TAU/64, v=(j+1)*TAU/64;
          const e=rim(u,.99,.87), f=rim(v,.99,.87), i=rim(u,.86,.94), k=rim(v,.86,.94);
          B.quad(e,f,k,i,white);
          B.quad(i,k,rim(v,.61,.32),rim(u,.61,.32),silver);
          K.rod(e,f,1.55,white);
          K.rod(i,k,1.25,white);
          if (sin(u)>-.96) {
            const foot = [a*.78*cos(u),1,b*.78*sin(u)];
            K.rod(foot,e,1.55,white);
            K.rod(foot,f,.8,silver);
          }
        }
        break;
      }
      case 'xm_sports': {
        // 筼筜湖东侧的老体育场，露天弯道和四角灯塔。
        const a=w/2, b=d/2;
        bowlOf(K,X,a*.94,b*.91,h*.57,c('orange'),true);
        for (const s of [-1,1]) {
          const p = (u,r) => [a*r*sin(u),h*(.79-.19*u*u+.12*r),s*b*r*cos(u)];
          for (let i=-8; i<8; i++) {
            const u=i*.095, v=(i+1)*.095;
            B.quad(p(u,.71),p(u,1),p(v,1),p(v,.71),white);
            K.rod([a*.9*sin(u),0,s*b*.9*cos(u)],p(u,.99),.65,stone);
          }
          for (const x of [-a*.74,a*.74]) {
            K.cyl(x,s*b*.68,.9,0,h-3,stone,.9,8);
            K.box(x,s*b*.68,10,1.5,h-3,3,K.lamp);
          }
        }
        break;
      }
      case 'xm_bagua': {
        // 八卦楼。红砖回廊、花岗岩列柱、层层收分的八棱红顶。
        K.box(0,0,w,d,0,2,stone);
        K.box(0,0,w-7,d-7,2,12,c('brick'));
        for (const s of [-1,1]) {
          colX(-25,25,s*16,2,12,11,.55,c('cream'));
          for (const y of [2,8]) arches(0,s*15.1,45,y+.4,2.5,4.1,10,s<0?PI:0);
          for (const z of [-13,13]) {
            K.box(22*s,z,9,10,2,13,c('cream'));
            K.roof(22*s,z,10,11,15,2,red,0);
            for (const y of [2.5,8.5]) win(26.55*s,z,y,2.8,4,PI/2);
          }
        }
        K.cornice(0,0,52,33,8);
        K.taper(0,0,54,34,44,24,14,3,red);
        revolve([[16,13],[17.5,13],[18,11],[22,11],[23,11.7]],c('cream'),8,0,0,1,PI/8);
        for (let j=0; j<8; j++) {
          const a=j*PI/4;
          arches(sin(a)*10.2,cos(a)*10.2,4.8,18.3,1.3,3,3,a);
        }
        revolve([[23,11.7],[25,10],[27,6.6],[28,1.5]],red,8,0,0,1,PI/8);
        K.cyl(0,0,.6,28,1.2,c('gold'),.6,8);
        break;
      }
      case 'xm_koxinga': {
        // 覆鼎岩上的花岗岩立像。局部 +z 朝海，披风向后扬起。
        const robe = c('pale');
        K.cyl(0,0,7.4,0,2,stone,6.4,9,5.4);
        K.cyl(0,0,4,2,3,robe,2.4,10,2);
        K.cyl(0,0,2,5,3.1,robe,1.5,10,2.7);
        B.loft(K.ring(-1,-3,4.5,2.6,2.8,9), K.ring(0,-1,2.8,.8,8,9),robe);
        K.cyl(0,0,2.25,5,.4,stone,1.72,12);
        K.rod([-2,7.5,0],[-2.6,5.8,1.6],.86,robe);
        K.rod([2,7.5,0],[2.8,6,0],.88,robe);
        K.rod([2.8,6,0],[1.2,5.5,2],.65,robe);
        K.rod([-2.6,6,2.2],[-3,2.3,.6],.26,stone);
        K.sphere(0,.3,8.6,1.28,.9,1.2,robe);
        K.rod([0,8.85,1.3],[.2,8.5,1.75],.23,robe);
        K.cyl(0,0,1.65,9.1,.28,stone,1.5,10);
        K.cyl(0,0,1.43,9.35,.65,robe,1.36,10,.92);
        break;
      }
      case 'xm_temple': {
        // 南普陀寺中轴由山门、重檐大雄宝殿与八角大悲殿组成。
        const tile = c('apricot');
        K.plaza(w,d);
        hallOf(K,0,54,28,13,6,3,red,tile,false);
        hallOf(K,0,7,30,19,9,5,red,tile,true);
        for (const s of [-1,1]) {
          hallOf(K,36*s,49,11,11,6,4,red,tile,true);
          for (let i=-1; i<=1; i++) hallOf(K,40*s,i*26-9,12,21,5,3,c('cream'),tile,false);
        }
        for (let i=0; i<3; i++) {
          const r=12-i*2, y=i*6;
          K.cyl(0,-41,r-2,y,5,red,r-2,8);
          K.octRoof(0,-41,r,y+5,i===2?4:3,tile);
        }
        break;
      }
      case 'xm_fort': {
        K.taper(0,0,w,d,w-6,d-6,0,4,stone);
        K.box(0,0,w-6,d-6,4,.3,c('lawn'));
        K.box(0,d*.42,w-8,4,4,1.7,stone);
        K.box(0,-d*.42,w-8,4,4,1.7,stone);
        for (const s of [-1,1]) {
          K.box(s*52,-19,50,19,4,4,c('brick'));
          arches(s*52,-9.45,42,4.3,4,3.6,7);
          K.roof(s*52,-19,51,20,8,2.5,red,.2);
          K.cyl(s*52,14,19,4,2,stone,18,24);
          K.cyl(s*52,14,14,6,.2,c('tan'),13,24);
        }
        K.cyl(52,14,4,6,3,c('lead'),4,12);
        K.rod([52,9,12],[55,11,25],1.15,c('navy'));
        break;
      }
      case 'xm_main': {
        // 厦门站南北站房夹着站台，改建后中央拱顶覆盖股道。
        const modern = R.styleYear>=2015;
        const z=modern ? 0 : -d*.33;
        const depth=modern ? d : d*.3;
        K.box(0,z,w*.94,depth*.94,0,h*.56,K.glass);
        ribs(w*.94,depth*.94,0,h*.56,16,white,0,z,1.25);
        if (modern) {
          const p=(u,s) => [(w-2)*u*.5,(h-1)*(1-.41*u*u),s*(depth/2-1)];
          for (let j=-10; j<10; j++) {
            const u=j/10,v=(j+1)/10;
            B.quad(p(u,-1),p(v,-1),p(v,1),p(u,1),j===-1||j===0?c('blue'):c('silver'));
            for (const s of [-1,1]) {
              B.quad(p(u,s),p(v,s),[w*v*.47,h*.56,s*depth*.47],[w*u*.47,h*.56,s*depth*.47],K.glass);
              K.rod(p(u,s),p(v,s),.9,white);
            }
          }
          for (const s of [-1,1]) B.quad(p(s,-1),p(s,1),[s*w*.47,h*.56,depth*.47],[s*w*.47,h*.56,-depth*.47],white);
        } else {
          K.box(0,z,w,depth,h*.56,1.3,white);
          K.box(0,z,35,depth,0,h*.74,c('cream'));
          for (let i=-2;i<=2;i++) {
            K.box(i*21,13,16,94,7,.7,c('steel'));
            for (let j=-1;j<=1;j++) K.box(i*21,13+36*j,1.2,1.2,0,7,stone);
          }
        }
        break;
      }
      case 'xm_north':
      case 'xm_north_new': {
        // 两座站房分别启用。老站燕尾脊，新站四道起翘的波浪屋面和通长天窗。
        const modern=id==='xm_north_new', bays=modern?4:3, pitch=d*.88/bays;
        for (let i=-3; i<=3; i++) {
          K.box(0,i*24,w,23,9,1.4,c('steel'));
          for (const s of [-1,1]) for (const x of [151,191]) K.box(s*x,i*24,1.6,1.6,0,9,stone);
        }
        K.box(0,0,280,d*.88,0,25,K.glass);
        ribs(280,d*.88,0,25,18,white,0,0,1.6);
        for (let j=0; j<bays; j++) {
          const cz=(j-(bays-1)/2)*pitch;
          const p=(i,t) => [i*14,25+(modern?cos(t*PI/2):1-Math.abs(t))*(8+7*(i/10)**4),cz+t*pitch/2];
          for (let i=-10; i<10; i++) {
            for (const s of [-1,1]) {
              const glassBand=modern && Math.abs(i+.5)<2;
              B.quad(p(i,0),p(i+1,0),p(i+1,s*.5),p(i,s*.5),glassBand?c('blue'):c('silver'));
              B.quad(p(i,s*.5),p(i+1,s*.5),p(i+1,s),p(i,s),white);
            }
            K.rod(p(i,0),p(i+1,0),.9,modern?white:c('lead'));
          }
          for (const i of [-10,10]) for (const s of [-1,1]) {
            if (modern) B.quad(p(i,0),p(i,s*.5),p(i,s),[i*14,25,cz],K.glass);
            else B.tri(p(i,0),p(i,s),[i*14,25,cz],K.glass);
          }
        }
        if (modern) K.box(0,d*.462,144,d*.074,0,19,K.glass);
        break;
      }
      case 'xm_exhibition': {
        // 会展中心主馆。中央门厅突出，连续的弧顶在两端挑起。
        const metal=c('silver');
        K.box(0,16,w*.97,d*.72,0,h*.61,K.glass);
        ribs(w*.97,d*.72,0,h*.61,35,white,0,16,1.8);
        K.box(0,-58,w*.24,52,0,29,K.glass);
        K.box(0,-58,w*.25,55,29,1.8,white);
        const p=(i,s) => [i*(w-3)/32,h*(.69+.21*(i/16)**2+.06*cos(i*PI/4)),16+s*d*.39];
        for (let i=-16;i<16;i++) {
          B.quad(p(i,-1),p(i+1,-1),p(i+1,1),p(i,1),i%8===0?c('blue'):metal);
          for (const s of [-1,1]) {
            const foot=j=>[j*w/32*.97,h*.61,16+s*d*.36];
            B.quad(p(i,s),p(i+1,s),foot(i+1),foot(i),K.glass);
            K.rod(p(i,s),p(i+1,s),1.3,white);
          }
        }
        for (const s of [-1,1]) B.quad(p(s*16,-1),p(s*16,1),[s*w*.485,h*.61,16+d*.36],[s*w*.485,h*.61,16-d*.36],K.glass);
        break;
      }
      default: return null;
    }
    return done(lm.rot);
  });
  cities.cd = city((K, X, id, lm) => {
    const { B, c, done, revolve, gable, glass, loft, win, colX, ribs, band, chamfer } = X, w = K.white, tile = K.tile, red = K.red;
    const temple = (halls, wall) => { K.box(0, 0, 70, 200, 0, .3, K.paving); for (const [z, ww, dd, h, rh, dbl] of halls) hallOf(K, 0, z, ww, dd, h, rh, wall || red, tile, dbl); for (const s of [-1, 1]) { K.box(s * 32, 0, 4, 190, 0, 4, K.stone); K.roof(s * 32, 0, 6, 192, 4, 2, tile, .5); } };
    switch (id) {
      case 'cd_tower': {   // 天府熊猫塔（四川广播电视塔）：2006 年落成，高 339 米；圆形混凝土塔身，约 200 米处是多层的观光平台，顶上是天线
        const cc = K.concrete;
        K.cyl(0, 0, 30, 0, 12, cc, 30, 24); revolve([[12, 12], [60, 9], [190, 7]], cc, 20);
        K.cyl(0, 0, 18, 190, 6, cc, 18, 24, 22); K.cyl(0, 0, 22, 196, 10, glass(2006, 0x7a96ab), 22, 24); K.cyl(0, 0, 22, 206, 4, cc, 22, 24, 14); if (K.N) K.cyl(0, 0, 22.3, 200, .6, K.lamp, 22.3, 24);
        K.cyl(0, 0, 6, 210, 60, cc, 6, 14, 4.5); K.cyl(0, 0, 2.6, 270, 69, w, 2.6, 10, .6); K.cyl(0, 0, 1.4, 300, 6, c('red'), 1.4, 10);
        return done();
      }
      case 'cd_global': {   // 新世纪环球中心：2013 年开业，长约 500 米、宽约 400 米、高约 100 米的巨型单体建筑，波浪形的玻璃屋面，中间是室内海滩
        const g = glass(2013, 0x8fb2c6);
        K.box(0, 0, 500, 400, 0, 60, c('silver')); K.windows(0, 0, 498, 398, 4, 50, 60, 8);
        for (let j = 0; j < 10; j++) { const x0 = -250 + j * 50, h0 = 60 + 30 * Math.sin(j / 10 * PI), h1 = 60 + 30 * Math.sin((j + 1) / 10 * PI); B.quad([x0, h0, -200], [x0 + 50, h1, -200], [x0 + 50, h1, 200], [x0, h0, 200], g); B.quad([x0, 60, -200], [x0 + 50, 60, -200], [x0 + 50, h1, -200], [x0, h0, -200], g); B.quad([x0 + 50, 60, 200], [x0, 60, 200], [x0, h0, 200], [x0 + 50, h1, 200], g); }
        return done(lm.rot);
      }
      case 'cd_ifs': {   // IFS 国际金融中心：2014 年开业，商场裙楼上立着三座塔楼（最高约 248 米），楼顶边缘趴着一只向上爬的大熊猫雕塑
        const g = glass(2014, 0x7f99ad);
        K.box(0, 0, 120, 100, 0, 30, c('pale')); K.box(0, 0, 122, 102, 30, 2, g);
        for (const [x, z, h] of [[-34, -26, 248], [32, -28, 200], [0, 30, 180]]) { const pl = chamfer(34, 34, 6, x, z); loft(pl, 32, pl, h, g); K.box(x, z, 35, 35, h, 2, c('silver')); }
        K.box(-40, 48, 10, 6, 16, 14, K.dark); K.sphere(-40, 52, 33, 6, 5, 5, w); K.sphere(-40, 52, 24, 7, 8, 6, w);
        return done(lm.rot);
      }
      case 'cd_raffles': {   // 来福士广场：2012 年落成（斯蒂文·霍尔设计），五座被斜面「切」开的塔楼围着中间的广场和水池，外墙是密集的方格窗
        const cc = c('pale');
        for (const [x, z, ww, dd, h] of [[-60, -50, 50, 40, 123], [10, -60, 50, 30, 110], [65, -20, 40, 50, 95], [50, 55, 50, 40, 100], [-55, 45, 45, 45, 85]]) { K.box(x, z, ww, dd, 0, h * .75, cc); K.taper(x, z, ww, dd, ww * .5, dd, h * .75, h * .25, cc); K.windows(x, z, ww, dd, 2, h * .7, Math.round(ww / 7), Math.round(h / 10)); }
        K.cyl(0, 0, 30, 0, .4, c('water'), 22, 20);
        return done(lm.rot);
      }
      case 'cd_wuhouci': return temple([[-70, 18, 10, 7, 5, false], [-30, 26, 14, 9, 7, true], [20, 30, 16, 10, 8, true], [70, 20, 12, 8, 6, false]]), done(lm.rot);   // 武侯祠：纪念诸葛亮的祠庙（清康熙年间重建），红墙中轴线上依次是大门、二门、刘备殿与诸葛亮殿
      case 'cd_dufu': {   // 杜甫草堂：纪念诗人杜甫的园林，中轴线上的正门、大廨、诗史堂与工部祠，四周竹林与溪水，旁边有茅屋
        temple([[-70, 14, 8, 6, 4, false], [-20, 18, 10, 6, 5, false], [30, 22, 12, 7, 6, false]], c('brown'));
        K.cyl(-20, 60, 14, .2, .2, c('water'), 10, 16); K.box(25, 70, 12, 9, 0, 3, c('brown')); gable(25, 70, 14, 11, 3, 4, c('tan'));
        return done(lm.rot);
      }
      case 'cd_qingyang': return temple([[-70, 16, 10, 7, 5, false], [-20, 18, 18, 10, 8, false], [30, 20, 20, 12, 9, true], [80, 16, 12, 8, 6, false]]), K.box(-45, 0, 10, 10, 0, 18, red), K.roof(-45, 0, 14, 14, 18, 6, tile, 1.2), done(lm.rot);   // 青羊宫：川西最大的道观，八卦亭、三清殿与斗姥殿（八卦亭按方亭建）
      case 'cd_wenshu': return temple([[-80, 16, 10, 7, 5, false], [-35, 22, 12, 8, 6, false], [10, 26, 14, 9, 7, true], [60, 26, 14, 9, 7, true]], c('yellow')), done(lm.rot);   // 文殊院：成都的禅宗寺院，黄墙内的天王殿、三大士殿、大雄宝殿与说法堂
      case 'cd_baoguang': {   // 宝光寺：新都的佛寺，殿前是一座 13 层的舍利塔
        temple([[-60, 16, 10, 7, 5, false], [0, 26, 14, 9, 7, true], [60, 24, 14, 9, 7, false]], c('yellow'));
        for (let k = 0; k < 13; k++) { const r = 4.5 - k * .22, y = k * 2.6; K.box(0, -30, r * 2, r * 2, y, 2, c('lime')); K.roof(0, -30, r * 2 + 2, r * 2 + 2, y + 2, .6, tile, .6); }
        return done(lm.rot);
      }
      case 'cd_jinli': {   // 锦里：武侯祠东侧的仿古商业街，两层的川西木楼沿青石板路排开
        for (let k = -4; k <= 4; k++) for (const s of [-1, 1]) { K.box(k * 22, s * 12, 20, 10, 0, 7, c('brown')); K.roof(k * 22, s * 12, 22, 12, 7, 3.5, tile, .9); }
        K.box(0, 0, 200, 12, 0, .2, K.paving);
        return done(lm.rot);
      }
      case 'cd_kuanzhai': {   // 宽窄巷子：清代少城留下的三条平行巷子与四合院，2008 年改造后开放，青砖、灰瓦与木门
        for (const z of [-50, 0, 50]) for (let k = -8; k <= 8; k++) for (const s of [-1, 1]) { const x = k * 22, zz = z + s * 11; K.box(x, zz, 18, 9, 0, 6, c('granite')); K.roof(x, zz, 20, 11, 6, 3, tile, .9); }
        return done(lm.rot);
      }
      case 'cd_museum': {   // 成都博物馆：2016 年开馆，天府广场西侧，石材的下部托着金属与玻璃折面的上部，像一块裂开的岩石
        const g = glass(2016, 0x9aa9b2);
        K.box(0, 0, 110, 90, 0, 22, c('tan')); loft([[-55, -45], [55, -45], [55, 45], [-55, 45]], 22, [[-48, -40], [52, -34], [46, 40], [-55, 36]], 47, g);
        return done(lm.rot);
      }
      case 'cd_scmuseum': {   // 四川博物院：2009 年新馆开放，浣花溪旁，灰色石墙配坡屋顶，中间是玻璃中庭
        K.box(0, 0, 150, 120, 0, 18, c('granite')); K.roof(0, 0, 154, 124, 18, 6, tile, .6); K.box(0, 0, 40, 124.5, 0, 22, glass(2009, 0x9ab0c0));
        return done(lm.rot);
      }
      case 'cd_jinsha': {   // 金沙遗址博物馆：2007 年开放，遗迹馆是一座覆盖发掘坑的弧形大棚，陈列馆是方正的石砌建筑；馆标是太阳神鸟金饰
        K.box(60, 0, 90, 90, 0, 18, c('tan'));
        for (let j = 0; j < 12; j++) { const a = j / 12 * PI, b = (j + 1) / 12 * PI; B.quad([-90, 3 + Math.sin(a) * 20, -Math.cos(a) * 45], [10, 3 + Math.sin(a) * 20, -Math.cos(a) * 45], [10, 3 + Math.sin(b) * 20, -Math.cos(b) * 45], [-90, 3 + Math.sin(b) * 20, -Math.cos(b) * 45], j % 2 ? c('steel') : glass(2007, 0x9ab0c0)); }
        return done(lm.rot);
      }
      case 'cd_east': {   // 成都东站：2011 年启用的高铁站，长约 400 米的站房，屋面中央起拱，两端是玻璃立面；后面是站台雨棚
        const g = glass(2011, 0x8fb0c4);
        K.box(0, 0, 360, 110, 0, 26, g); K.box(0, 0, 364, 114, 26, 2, c('silver'));
        for (let j = 0; j < 10; j++) { const a = j / 10 * PI, b = (j + 1) / 10 * PI; B.quad([-180, 28 + Math.sin(a) * 14, -Math.cos(a) * 55], [180, 28 + Math.sin(a) * 14, -Math.cos(a) * 55], [180, 28 + Math.sin(b) * 14, -Math.cos(b) * 55], [-180, 28 + Math.sin(b) * 14, -Math.cos(b) * 55], c('silver')); }
        K.box(0, 130, 380, 140, 0, 10, c('steel'));
        return done(lm.rot);
      }
      case 'cd_north': {   // 成都站（火车北站）：宝成、成渝铁路的老站，长条形站房中间是高起的候车大厅，站前大广场
        K.box(0, 0, 260, 40, 0, 16, c('cream')); K.windows(0, 0, 258, 40, 2, 12, 40, 2); K.box(0, 0, 70, 46, 0, 25, c('cream')); K.box(0, -23.2, 60, 1, 4, 18, glass(1990, 0x8aa0b0));
        K.box(0, -60, 240, 60, 0, .3, K.paving); K.box(0, 70, 280, 80, 0, 8, c('steel'));
        return done(lm.rot);
      }
      case 'cd_cec': {   // 世纪城新国际会展中心：天府大道旁的会展中心，一排连续的展厅上是波浪形的白色屋面
        for (let k = -3; k <= 3; k++) { K.box(k * 70, 0, 66, 260, 0, 18, c('pale')); for (let j = 0; j < 6; j++) { const a = j / 6 * PI, b = (j + 1) / 6 * PI; B.quad([k * 70 - 33 + j * 11, 18 + Math.sin(a) * 6, -130], [k * 70 - 33 + (j + 1) * 11, 18 + Math.sin(b) * 6, -130], [k * 70 - 33 + (j + 1) * 11, 18 + Math.sin(b) * 6, 130], [k * 70 - 33 + j * 11, 18 + Math.sin(a) * 6, 130], w); } }
        return done(lm.rot);
      }
      case 'cd_wcec': {   // 中国西部国际博览城：天府新区的会展中心，一组长条展厅两两相对，中间是带弧形屋面的登录厅
        for (const s of [-1, 1]) for (let k = -2; k <= 2; k++) { K.box(k * 120, s * 120, 110, 160, 0, 22, c('pale')); K.box(k * 120, s * 120, 112, 162, 22, 2, c('silver')); }
        K.box(0, 0, 500, 60, 0, 26, glass(2016, 0x9ab6c8)); band(250, 30, 26, 220, 25, 36, w, 36);
        return done(lm.rot);
      }
      case 'cd_dongan': {   // 东安湖体育公园：2021 年建成的大运会主场馆，主体育场外壳像一片银色的荷叶，旁边是东安湖（体育场按半高建）
        const rx = 140, rz = 120;
        K.cyl(0, 0, rx * 1.1, 0, .4, K.paving, rz * 1.1, 48); bowlOf(K, X, rx * .78, rz * .75, 25, c('blue'), true);
        for (let k = 0; k < 8; k++) { const t0 = k / 8, t1 = (k + 1) / 8; band(rx * (1 - t0 * .15), rz * (1 - t0 * .15), 25 * Math.sin(t0 * PI / 2), rx * (1 - t1 * .15), rz * (1 - t1 * .15), 25 * Math.sin(t1 * PI / 2), c('silver'), 48); }
        return done(lm.rot);
      }
      case 'cd_scgym': {   // 四川省体育馆：人民南路旁的老体育馆，方形看台上是低平的屋顶（屋顶按半高建）
        K.box(0, 0, 110, 90, 0, 16, c('cream')); ribs(108, 88, 0, 16, 12, w, 0, 0, .7); K.dome(0, 0, 54, 44, 16, 6, c('lead'));
        return done(lm.rot);
      }
      case 'cd_sports': {   // 成都市体育中心：天府广场北面的足球场，椭圆看台四面围合
        bowlOf(K, X, 95, 72, 22, c('blue'), true); band(100, 78, 22, 104, 82, 28, w, 48);
        return done(lm.rot);
      }
      case 'cd_jjhotel': {   // 锦江宾馆：1961 年落成，人民南路旁的长条形宾馆大楼，中间略高
        K.box(0, 0, 120, 22, 0, 45, c('cream')); K.windows(0, 0, 118, 22, 2, 40, 30, 12); K.box(0, 0, 40, 24, 0, 55, c('cream')); K.box(0, 0, 122, 24, 45, 1.2, w);
        return done(lm.rot);
      }
      case 'cd_hejiang': {   // 合江亭：府河与南河交汇处的双亭，重檐攒尖，旁边是九眼桥
        for (const s of [-1, 1]) { K.box(s * 5, 0, 7, 7, 0, 1, K.stone); K.columns(s * 5, 0, 6, 6, 1, 4, 2, red); K.roof(s * 5, 0, 9, 9, 5, 2.5, tile, 1.2); K.roof(s * 5, 0, 6, 6, 7, 3, tile, 1.3); }
        return done(lm.rot);
      }
    } return null;
  });

  // 青岛（v3.8）：栈桥与回澜阁、天主教堂、基督教堂、总督府旧址、花石楼、小青岛灯塔、电视塔、五月的风、海天中心、啤酒厂与青岛站（形体为近似）
  cities.qd = city((K, X, id, lm) => {
    const { B, c, done, revolve, gable, glass, loft, chamfer, win, arches, spire } = X, w = K.white, red = c('red');
    switch (id) {
      case 'qd_zhanqiao': {   // 栈桥与回澜阁：1892 年始建、1931 年改建的海上长堤，长约 440 米，尽头半圆形防波堤上是黄瓦红柱的八角双层回澜阁（锚点在长堤中段）
        K.box(0, -20, 10, 410, 0, 2.2, c('granite'));
        for (let k = -9; k <= 9; k++) for (const s of [-1, 1]) K.box(s * 4.6, k * 21 - 20, .5, .5, 2.2, 1.2, c('granite'));
        K.cyl(0, 195, 18, 0, 2.4, c('granite'), 18, 24);
        K.cyl(0, 195, 7, 2.4, 6, red, 7, 8); revolve([[8.4, 10], [10.5, 5]], c('yellow'), 8, 0, 195);
        K.cyl(0, 195, 5, 10.5, 4, red, 5, 8); revolve([[14.5, 7.5], [18, .6]], c('yellow'), 8, 0, 195);
        return done(lm.rot);
      }
      case 'qd_church': {   // 圣弥爱尔大教堂（浙江路天主教堂）：1934 年落成，花岗岩的罗马式教堂，正立面两座方塔高约 56 米，顶上是红色的四棱锥尖顶
        const g = c('granite');
        K.box(0, 12, 30, 58, 0, 20, g); gable(0, 12, 31, 59, 20, 9, red);
        for (const s of [-1, 1]) { K.box(s * 11, -22, 10, 10, 0, 40, g); spire(s * 11, -22, 10.5, 40, 16, red); K.box(s * 11, -22, .5, .5, 56, 2.4, c('gold')); }
        K.box(0, -21, 12, 8, 0, 24, g); gable(0, -21, 12, 8.5, 24, 5, g, PI / 2);
        win(0, -25.3, 13, 5, 7, PI); arches(0, -25.3, 20, 2, 2.4, 5, 2, PI);
        return done(lm.rot);
      }
      case 'qd_jiangsu': {   // 江苏路基督教堂：1910 年落成，黄墙红瓦的德式教堂，西侧是高约 39 米的方形钟楼
        const y = c('apricot');
        K.box(6, 0, 30, 18, 0, 11, y); gable(6, 0, 30.5, 18.5, 11, 8, red, PI / 2);
        K.box(-14, 0, 9, 9, 0, 28, y); K.taper(-14, 0, 10, 10, 1, 1, 28, 11, red);
        K.cyl(-14, -4.6, 1.6, 22, .2, w, 1.6, 16);
        return done(lm.rot);
      }
      case 'qd_governor': {   // 青岛德国总督府旧址：1906 年落成，花岗岩基座上的三层长楼，陡坡红瓦屋顶，正中略高
        const s = c('cream');
        K.box(0, 0, 80, 20, 0, 3, c('granite')); K.box(0, 0, 78, 18, 3, 13, s); K.windows(0, 0, 78, 18, 4, 11, 20, 3);
        K.roof(0, 0, 80, 20, 16, 8, red, .6); K.box(0, -1, 16, 20, 3, 17, s); K.roof(0, -1, 17, 21, 20, 8, red, .4);
        return done(lm.rot);
      }
      case 'qd_huashilou': {   // 花石楼：1932 年建的海边别墅，花岗岩与鹅卵石砌的五层城堡式小楼，一角是圆形塔楼（塔楼按真实高度建）
        const g = c('granite');
        K.box(-3, 2, 15, 13, 0, 13, g); K.roof(-3, 2, 15.5, 13.5, 13, 3, red, .5);
        K.cyl(6, -4, 4, 0, 19, g, 4, 16); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; K.box(6 + cos(a) * 3.7, -4 + sin(a) * 3.7, 1.2, 1.2, 19, 1.2, g); }
        return done(lm.rot);
      }
      case 'qd_lighthouse': {   // 小青岛灯塔：1900 年建，小青岛顶上一座白色八角形的灯塔，高约 15.5 米
        revolve([[0, 3.2], [13, 2.4]], w, 8); K.box(0, 0, 6, 6, 13, .5, w);
        K.cyl(0, 0, 1.8, 13.5, 1.8, glass(1900, 0xd9e6ee), 1.8, 8); K.cyl(0, 0, 2, 15.3, .4, red, 1, 8);
        return done(lm.rot);
      }
      case 'qd_tvtower': {   // 青岛电视塔：1994 年建成，太平山顶上的混凝土塔，高约 232 米，塔身中上部是两层的观光球舱，顶上是天线
        const cc = K.concrete;
        revolve([[0, 11], [20, 8], [80, 5.5], [150, 4.2]], cc, 20);
        K.sphere(0, 0, 118, 13, 6, 13, glass(1994, 0x8fa8bb)); K.sphere(0, 0, 133, 10, 5, 10, glass(1995, 0x8fa8bb));
        K.cyl(0, 0, 3, 150, 30, cc, 2, 12); K.cyl(0, 0, 1.2, 180, 52, w, .6, 8); K.cyl(0, 0, 1.4, 222, 4, red, 1.4, 8);
        return done(lm.rot);
      }
      case 'qd_maywind': {   // 五月的风：1997 年立在五四广场的红色螺旋雕塑，高约 30 米，像一股向上旋转的风
        for (let k = 0; k < 22; k++) { const a = k * .38, y = k * 1.3; B.box(cos(a) * 4, y + .7, sin(a) * 4, 15 - k * .25, 1.3, 3.4, red, a); }
        K.cyl(0, 0, 14, 0, .3, K.paving, 14, 24);
        return done(lm.rot);
      }
      case 'qd_haitian': {   // 海天中心：2021 年建成，浮山湾畔三座玻璃塔楼，最高一座约 369 米、顶部收成斜面（另外两座约 245 米与 190 米）
        const g = glass(2021, 0x7f9db4);
        K.box(0, 0, 150, 90, 0, 24, c('pale'));
        const main = chamfer(48, 48, 8); loft(main, 24, main, 320, g); loft(main, 320, chamfer(32, 40, 6, 0, 4), 369, g);
        for (const [x, z, h] of [[-60, 20, 245], [60, 18, 190]]) { const p = chamfer(34, 34, 5, x, z); loft(p, 24, p, h, g); K.box(x, z, 35, 35, h, 2, c('silver')); }
        return done(lm.rot);
      }
      case 'qd_beer': {   // 青岛啤酒厂与啤酒博物馆：1903 年德国人建的啤酒厂，红砖墙、红瓦坡屋顶的老厂房，2003 年老厂房改为博物馆
        const b = c('brick');
        for (const [x, z, ww, dd, h] of [[-30, -20, 50, 22, 12], [25, -18, 40, 20, 15], [0, 25, 70, 24, 10]]) { K.box(x, z, ww, dd, 0, h, b); K.roof(x, z, ww + 1, dd + 1, h, 6, red, .6); }
        K.cyl(45, 30, 2.6, 0, 34, b, 1.8, 12);
        return done(lm.rot);
      }
      case 'qd_station': {   // 青岛站：1901 年建成的胶济铁路起点站，德式站房的一端是高耸的钟楼（1991 年按原样重建，2008 年扩建），后面是站台雨棚
        const s = c('cream'), g = c('granite');
        K.box(-50, 0, 12, 12, 0, 26, g); K.taper(-50, 0, 13, 13, 1, 1, 26, 14, red); K.cyl(-50, -6.2, 2, 20, .2, w, 2, 16);
        K.box(10, 0, 100, 26, 0, 12, s); K.roof(10, 0, 102, 28, 12, 7, red, .5); arches(10, -13.2, 80, 1, 3, 6, 8, PI);
        K.box(10, 60, 220, 70, 0, 9, c('steel'));
        return done(lm.rot);
      }
    } return null;
  });

  // 多伦多（v3.7）：电视塔、天空巨蛋、皇家安大略博物馆、联合车站、新旧市政厅、省议会大楼、卡萨罗马、金融区高楼、体育馆、王子门、熨斗楼、市场、酿酒厂、科学中心、安大略广场与罗伊·汤姆森音乐厅
  cities.to = city((K, X, id, lm) => {
    const { B, c, done, revolve, gable, glass, loft, chamfer, win, arches, colX, ribs, rings, spire } = X, w = K.white;
    const sand = c('tan'), brick = c('brick'), copper = c('copper'), silver = c('silver'), stone = c('lime'), cream = c('cream');
    switch (id) {
      case 'to_cntower': {   // 加拿大国家电视塔：1976 年落成，高 553 米；Y 形三肢的混凝土塔身，约 340 米处是多层圆盘形的主观光层，447 米处是小观光舱，顶上是天线
        const cc = K.concrete;
        for (let k = 0; k < 3; k++) { const a = k / 3 * TAU + PI / 2; K.rod([cos(a) * 16, 0, sin(a) * 16], [cos(a) * 5, 330, sin(a) * 5], 3.4, cc); }
        revolve([[0, 11], [60, 8.5], [200, 7], [335, 6]], cc, 12);
        K.cyl(0, 0, 18, 335, 7, cc, 18, 28); K.cyl(0, 0, 21, 342, 9, glass(1976, 0x6f8aa3), 21, 28); K.cyl(0, 0, 20, 351, 4, cc, 20, 28, 16); K.cyl(0, 0, 14, 355, 6, cc, 14, 24, 9);
        if (K.N) K.cyl(0, 0, 21.3, 346, .6, K.lamp, 21.3, 28);
        K.cyl(0, 0, 5, 361, 84, cc, 5, 12, 4); K.cyl(0, 0, 7.5, 445, 6, cc, 7.5, 16); K.cyl(0, 0, 7.8, 447, 3, glass(1976, 0x6f8aa3), 7.8, 16);
        K.cyl(0, 0, 3, 453, 55, w, 3, 10, 2.2); K.cyl(0, 0, 2, 508, 45, silver, 2, 8, .5); if (K.N) K.sphere(0, 0, 553, 1.2, 1.2, 1.2, K.lamp);
        return done();
      }
      case 'to_rogers': {   // 罗杰斯中心（天空巨蛋）：1989 年落成，世界上第一座可开合屋顶的大型体育场；圆形外墙、四片弧形钢屋顶（穹顶按半高建）
        K.cyl(0, 0, 112, 0, 26, K.concrete, 108, 48); K.cyl(0, 0, 113, 26, 1.5, w, 109, 48);
        for (let k = 0; k < 4; k++) { const z0 = -100 + k * 50; K.box(0, z0 + 25, 214 - Math.abs(k - 1.5) * 30, 48, 27.5, 10 + (k === 1 || k === 2 ? 8 : 0), silver); }
        for (let k = -2; k <= 2; k++) K.box(k * 40, 0, 1.2, 214, 28, 18, c('steel'));
        K.box(150, -40, 60, 30, 0, 30, glass(1989, 0x7a93aa));
        return done(lm.rot);
      }
      case 'to_rom': {   // 皇家安大略博物馆：1914 年开馆、1933 年扩建的意大利罗马式石砌馆舍，H 形平面、拱窗与陶瓦屋面（2007 年的水晶宫是单独的地标）
        K.box(0, 20, 120, 40, 0, 22, sand); K.roof(0, 20, 124, 44, 22, 6, brick, .8); arches(0, -.3, 100, 6, 4, 8, 10, 0);
        for (const s of [-1, 1]) { K.box(s * 50, -30, 26, 70, 0, 24, sand); K.roof(s * 50, -30, 30, 74, 24, 6, brick, .8); }
        return done(lm.rot);
      }
      case 'to_romcrystal': {   // 皇家安大略博物馆水晶宫：2007 年在布洛尔街一侧加建，几块倾斜的铝板与玻璃晶体从老馆里伸出来
        const cr = glass(2007, 0xb8c4cc);
        for (const [x, z, h, s] of [[-22, 0, 30, 1], [6, -6, 36, -1], [30, 2, 26, 1]]) loft([[x - 14, z - 10], [x + 14, z - 14], [x + 10, z + 12], [x - 12, z + 8]], 0, [[x - 6 + s * 8, z - 22], [x + 18, z - 6], [x + 4, z + 2], [x - 10, z - 4]], h, cr);
        return done(lm.rot);
      }
      case 'to_union': {   // 联合车站：1927 年落成的布杂艺术风格站房，长约 230 米的石灰岩立面，正中是 22 根托斯卡纳式巨柱的柱廊与大厅，后面是站台雨棚
        K.box(0, 0, 230, 40, 0, 24, stone); K.box(0, 0, 232, 42, 24, 2, w); K.windows(0, 0, 228, 40, 3, 18, 40, 4);
        K.box(0, -8, 80, 30, 0, 30, stone); colX(-36, 36, -24, 0, 24, 22, 1.1, stone); K.box(0, -23, 82, 4, 24, 4, stone);
        shedOf(K, 4, 50, 30, 140, 10, 0, c('steel'));
        return done(lm.rot);
      }
      case 'to_cityhall': {   // 多伦多市政厅：1965 年落成，两座高低不同的弧形塔楼（东楼约 99 米、西楼约 79 米）环抱着中间飞碟形的议事厅，下面是两层的裙楼
        const g = glass(1965, 0x8aa0b0), cc = K.concrete;
        K.box(0, 20, 140, 90, 0, 9, cc); K.windows(0, 20, 138, 90, 1, 7, 30, 2);
        for (const [s, h, R0] of [[1, 99, 70], [-1, 79, 62]]) {
          const n = 10, a0 = s > 0 ? -.55 : PI - .55, a1 = a0 + 1.1;
          for (let j = 0; j < n; j++) { const a = a0 + (a1 - a0) * j / n, b = a0 + (a1 - a0) * (j + 1) / n, P = (t, r, y) => [cos(t) * r - s * 0, y, sin(t) * r + 30];
            B.quad(P(a, R0, 9), P(b, R0, 9), P(b, R0, h), P(a, R0, h), g); B.quad(P(b, R0 + 9, 9), P(a, R0 + 9, 9), P(a, R0 + 9, h), P(b, R0 + 9, h), cc);
            B.quad(P(a, R0 + 9, h), P(b, R0 + 9, h), P(b, R0, h), P(a, R0, h), cc); }
        }
        K.cyl(0, 30, 22, 9, 6, cc, 22, 28, 26); K.dome(0, 30, 26, 26, 15, 5, w);
        return done(lm.rot);
      }
      case 'to_oldcityhall': {   // 旧市政厅：1899 年落成的罗马复兴式砂岩建筑，正面一座约 104 米高的钟楼，四角有小塔，铜绿色的屋面
        K.box(0, 0, 90, 75, 0, 22, sand); K.roof(0, 0, 94, 79, 22, 10, copper, .8); arches(0, -37.6, 70, 4, 3, 7, 12, 0);
        for (const [x, z] of [[-42, -34], [42, -34], [-42, 34], [42, 34]]) { K.box(x, z, 10, 10, 0, 30, sand); spire(x, z, 11, 30, 10, copper); }
        K.box(0, -40, 14, 14, 0, 80, sand); K.box(0, -40, 15, 15, 66, 6, stone); if (K.N) K.box(0, -40, 15.2, 15.2, 69, 3, K.lamp); spire(0, -40, 15, 80, 24, copper);
        return done(lm.rot);
      }
      case 'to_legis': {   // 安大略省议会大楼：1893 年落成的罗马复兴式建筑，粉红色砂岩，宽阔的主楼正中是带拱门的入口塔楼，两侧对称的翼楼与塔
        const pk = c('pink');
        K.box(0, 0, 150, 50, 0, 22, pk); K.roof(0, 0, 154, 54, 22, 9, c('lead'), .8); arches(0, -25.3, 120, 4, 3, 7, 16, 0);
        K.box(0, -22, 34, 20, 0, 32, pk); arches(0, -32.2, 18, 2, 6, 12, 3, 0); K.roof(0, -22, 36, 22, 32, 10, c('lead'), 1);
        for (const s of [-1, 1]) { K.box(s * 66, -6, 20, 36, 0, 30, pk); K.roof(s * 66, -6, 22, 38, 30, 9, c('lead'), 1); K.box(s * 40, 22, 12, 12, 0, 34, pk); spire(s * 40, 22, 13, 34, 9, c('lead')); }
        return done(lm.rot);
      }
      case 'to_casaloma': {   // 卡萨罗马城堡：1914 年落成的哥特复兴式私人城堡，石墙、雉堞与几座圆塔、方塔，前面是花园
        K.box(0, 0, 60, 34, 0, 18, sand); K.roof(0, 0, 62, 36, 18, 8, c('lead'), .9); arches(0, -17.2, 50, 3, 2.6, 6, 10, 0);
        K.box(-26, -10, 14, 14, 0, 30, sand); for (let j = 0; j < 8; j++) K.box(-26 + (j % 4 - 1.5) * 3.5, -10 + (j < 4 ? -7 : 7), 2, 1.4, 30, 2, sand);
        for (const [x, z, r, h] of [[26, -12, 6, 28], [24, 14, 5, 24], [-28, 14, 4, 22]]) { K.cyl(x, z, r, 0, h, sand, r, 16); spire(x, z, r * 2, h, r * 2.2, c('lead')); }
        K.box(0, 40, 60, 30, 0, .3, c('lawn'));
        return done(lm.rot);
      }
      case 'to_fcp': {   // 第一加拿大广场：1975 年落成，高约 298 米，加拿大最高的写字楼；四角凹进的方形塔身，外墙原为白色大理石，竖向的窗带
        const g = glass(1975, 0x8796a4), pl = chamfer(58, 58, 6);
        K.box(0, 0, 80, 80, 0, 12, K.concrete); loft(pl, 12, pl, 298, w); ribs(54, 54, 14, 296, 18, g, 0, 0, .9);
        return done(lm.rot);
      }
      case 'to_commerce': {   // 商业法庭西楼：1972 年落成，高约 239 米，不锈钢与玻璃幕墙的方塔（贝聿铭事务所设计）
        K.box(0, 0, 54, 76, 0, 239, glass(1972, 0x9aa6b0)); rings(54, 76, 6, 236, 4, silver); K.box(0, 0, 55, 77, 236, 3, silver);
        return done(lm.rot);
      }
      case 'to_scotia': {   // 丰业广场：1988 年落成，高约 275 米，红色花岗岩外墙，塔身两侧折出锯齿形的边，顶部是 V 形的缺口
        const r = c('red'), pl = [[-26, -40], [16, -40], [26, -30], [26, 40], [-16, 40], [-26, 30]];
        loft(pl, 0, pl, 255, r); K.box(-8, 0, 20, 70, 255, 20, r); K.box(18, 0, 8, 70, 255, 12, r);
        for (let y = 8; y < 250; y += 8) K.box(0, 0, 52.4, 80.4, y, .5, c('granite'));
        return done(lm.rot);
      }
      case 'to_rbp': {   // 加拿大皇家银行广场：1976 年落成，两座三角形平面、锯齿形立面的金色玻璃塔楼（南塔 41 层、北塔 26 层），之间是玻璃中庭
        const gd = c('gold');
        loft([[-30, 30], [30, 30], [0, -24]], 0, [[-30, 30], [30, 30], [0, -24]], 180, gd); loft([[10, -40], [50, -40], [30, -6]], 0, [[10, -40], [50, -40], [30, -6]], 114, gd);
        K.box(10, -16, 30, 20, 0, 40, glass(1976, 0xc8b480));
        return done(lm.rot);
      }
      case 'to_arena': {   // 加拿大航空中心（丰业银行体育馆）：1999 年落成的室内体育馆，砖与玻璃的方形外墙，弧形钢屋顶（按半高建）；北侧连着旧邮政分拣楼
        K.box(0, 0, 150, 140, 0, 24, brick); K.box(0, 0, 152, 142, 24, 1.5, w); K.dome(0, 0, 76, 70, 25, 8, silver); K.box(0, -78, 140, 20, 0, 26, glass(1999, 0x7f97ac));
        return done(lm.rot);
      }
      case 'to_mlg': {   // 枫叶花园：1931 年落成的冰球馆，黄砖外墙配装饰艺术风格的竖向壁柱，低矮的拱形屋顶（按半高建）
        const y = c('yellow');
        K.box(0, 0, 105, 95, 0, 22, y); ribs(104, 94, 0, 22, 14, cream, 0, 0, .8); K.dome(0, 0, 52, 47, 22, 6, c('lead'));
        return done(lm.rot);
      }
      case 'to_bmo': {   // BMO 球场：2007 年落成的足球专用球场，长方形看台，2016 年加盖白色的钢桁架顶棚
        K.box(0, 0, 105, 68, 0, .5, c('lawn'));
        for (const s of [-1, 1]) { K.box(0, s * 58, 150, 40, 0, 20, K.concrete); K.box(s * 82, 0, 36, 90, 0, 16, K.concrete); K.box(0, s * 56, 156, 46, 26, 1.6, w); for (let k = -3; k <= 3; k++) K.rod([k * 22, 20, s * 78], [k * 22, 28, s * 36], .7, w); }
        return done(lm.rot);
      }
      case 'to_princes': {   // 王子门：1927 年为加拿大国家展览会建的凯旋门式大门，中央拱门顶上是象征「进步」的女神像，两侧弧形柱廊各九根柱子（雕像按半高建）
        K.box(0, 0, 16, 10, 0, 16, stone); win(0, -5.1, 0, 7, 11, 0, K.dark); K.box(0, 0, 18, 12, 16, 2.4, stone); K.cyl(0, 0, 1.4, 18.4, 4, w, 1.4, 10);
        for (const s of [-1, 1]) { colX(s * 12, s * 40, 0, 0, 11, 9, .7, stone); K.box(s * 26, 0, 30, 3, 11, 1.6, stone); K.box(s * 43, 0, 6, 6, 0, 13, stone); }
        return done(lm.rot);
      }
      case 'to_flatiron': {   // 古德汉大楼（熨斗楼）：1892 年落成，五层红砖的三角形楼，尖角朝西，尖角上是铜皮圆顶的角楼
        loft([[-20, -12], [20, -12], [20, 12]], 0, [[-20, -12], [20, -12], [20, 12]], 18, brick); K.windows(6, -6, 26, 12, 2, 14, 10, 4);
        K.cyl(-18, -10, 3.2, 0, 22, brick, 3.2, 12); K.dome(-18, -10, 3.4, 3.4, 22, 4, copper);
        return done(lm.rot);
      }
      case 'to_stlm': {   // 圣劳伦斯市场：1904 年改建的红砖市场大厅，正面是旧市政厅留下的山花立面，长长的坡屋顶下是摊位
        K.box(0, 0, 70, 110, 0, 12, brick); gable(0, 0, 70, 110, 12, 10, c('lead')); K.box(0, -56, 30, 4, 0, 20, stone); gable(0, -56, 30, 4, 20, 6, stone); win(0, -58.1, 0, 6, 10, 0, K.dark);
        return done(lm.rot);
      }
      case 'to_distillery': {   // 古德汉与沃茨酿酒厂：1859 年起建的维多利亚式工业建筑群，红砖与石灰岩的厂房、仓库，中间是铺石的步行街，旁边一根高烟囱
        for (const [x, z, ww, dd, h, m] of [[-90, -40, 90, 30, 16, stone], [0, -40, 60, 30, 14, brick], [80, -40, 70, 30, 12, brick], [-80, 30, 80, 34, 12, brick], [10, 30, 70, 34, 18, brick], [90, 30, 60, 34, 10, stone]]) { K.box(x, z, ww, dd, 0, h, m); gable(x, z, ww, dd, h, 5, c('lead'), PI / 2); }
        K.box(0, -5, 260, 30, 0, .2, K.paving); K.cyl(40, -5, 2.4, 0, 40, brick, 2.4, 12, 1.8);
        return done(lm.rot);
      }
      case 'to_science': {   // 安大略科学中心：1969 年开馆，混凝土的展馆沿当河谷的山坡层层跌落，由廊桥连起来
        const cc = K.concrete;
        K.box(0, -110, 120, 60, 0, 16, cc); K.box(0, -110, 122, 62, 16, 2, w); K.box(-20, -10, 80, 60, -10, 22, cc); K.box(10, 90, 140, 80, -20, 22, cc); K.box(10, 90, 142, 82, 2, 1.5, w);
        K.box(-10, -60, 8, 60, 4, 6, glass(1969, 0x8ca0ae)); K.box(0, 40, 8, 50, -6, 6, glass(1969, 0x8ca0ae));
        return done(lm.rot);
      }
      case 'to_ontplace': {   // 安大略广场：1971 年开放，湖上的人工岛，世界第一座 IMAX 影院「球幕」（白色三角网格穹顶）和五座架在水上的展馆「舱体」（穹顶按半高建）
        K.box(80, 40, 160, 100, 0, .5, c('lawn'));
        K.cyl(-60, -40, 15, 0, 3, K.concrete, 15, 20); K.dome(-60, -40, 15, 15, 3, 12, w); for (let k = 0; k < 6; k++) { const a = k / 6 * PI; K.rod([-60 + cos(a) * 15, 3, -40 + sin(a) * 15], [-60 - cos(a) * 15, 3, -40 - sin(a) * 15], .25, c('steel')); }
        for (let k = 0; k < 5; k++) { const x = -10 + k * 26; for (const s of [-1, 1]) K.rod([x + s * 6, 0, 30], [x + s * 6, 12, 30], .6, c('steel')); K.box(x, 30, 22, 22, 12, 10, w); K.box(x, 30, 22.4, 22.4, 15, 3, glass(1971, 0x9ab0c0)); }
        return done(lm.rot);
      }
      case 'to_rth': {   // 罗伊·汤姆森音乐厅：1982 年落成，圆形平面，斜面的菱格玻璃外壳从地面一直包到屋顶，像一顶帐篷
        const g = glass(1982, 0x7d95a8);
        K.cyl(0, 0, 46, 0, 8, K.concrete, 46, 32); K.cyl(0, 0, 46, 8, 22, g, 46, 32, 30); K.cyl(0, 0, 30, 30, 2, K.concrete, 30, 28, 22);
        return done(lm.rot);
      }
    } return null;
  });

  // 斯德哥尔摩（v3.8）：王宫、大教堂、骑士岛教堂、市政厅、议会大厦、国立博物馆、歌剧院、音乐厅、中央车站、市立图书馆、国王塔、文化馆与玻璃方尖碑、税务大楼、温纳-格伦中心、
  // 卡克内斯电视塔、瓦萨沉船博物馆、北欧博物馆、奥林匹克体育场、球形体育馆、三号竞技场、国家竞技场、卓宁霍尔姆宫与希斯塔科学塔
  cities.sto = city((K, X, id, lm) => {
    const { c, done, revolve, gable, glass, loft, chamfer, arches, colX, colZ, rings, spire, grow } = X, w = K.white;
    const cu = c('copper'), lead = c('lead'), brick = c('brick'), lime = c('lime');
    switch (id) {
      case 'sto_slott': {   // 斯德哥尔摩王宫：1754 年落成的巴洛克宫殿，四翼围合的方形主楼（约 120 米见方），檐口上是栏杆与低坡的铅灰屋顶，西侧两翼向外伸出围成外院
        const s = c('tan');
        for (const [x, z, ww, dd] of [[0, -50, 120, 20], [0, 50, 120, 20], [-50, 0, 20, 80], [50, 0, 20, 80]]) { K.box(x, z, ww, dd, 0, 28, s); K.windows(x, z, ww, dd, 4, 22, Math.max(2, Math.round(ww / 6)), 4); K.box(x, z, ww + 1, dd + 1, 28, 1.6, lime); K.taper(x, z, ww, dd, ww - 8, dd - 8, 29.6, 4, lead); }
        for (const s2 of [-1, 1]) { K.box(-75, s2 * 42, 30, 18, 0, 22, s); K.taper(-75, s2 * 42, 30, 18, 24, 12, 22, 3.5, lead); }
        return done(lm.rot);
      }
      case 'sto_storkyrkan': {   // 斯德哥尔摩大教堂：老城最古老的教堂，赭黄色的哥特式砖砌殿身，西端是 1743 年改建的巴洛克钟楼，顶上铜绿色的灯笼式尖顶，高约 66 米
        const y = c('apricot');
        K.box(8, 0, 56, 36, 0, 18, y); gable(8, 0, 36, 56, 18, 10, lead, PI / 2); arches(8, -18.2, 44, 4, 3, 8, 6, PI);
        K.box(-26, 0, 14, 14, 0, 44, y); arches(-26, -7.2, 0, 32, 3, 6, 1, PI); K.box(-26, 0, 15, 15, 44, 1.2, lime);
        K.cyl(-26, 0, 6, 45.2, 6, cu, 6, 8); revolve([[51, 6.4], [54, 5.4], [57, 2.2], [59, 1.6], [61, .3]], cu, 12, -26, 0); K.cyl(-26, 0, .4, 61, 5, c('gold'), .4, 6);
        return done(lm.rot);
      }
      case 'sto_riddarholm': {   // 骑士岛教堂：13 世纪的红砖哥特式教堂，历代国王的安葬地，西端钟楼上是 1846 年的铸铁镂空尖塔，高约 90 米
        K.box(6, 0, 48, 24, 0, 17, brick); gable(6, 0, 24, 48, 17, 9, cu, PI / 2);
        for (const s of [-1, 1]) K.box(6, s * 16, 34, 8, 0, 10, brick);
        K.box(-24, 0, 12, 12, 0, 38, brick); K.box(-24, 0, 13, 13, 38, 1, brick); spire(-24, 0, 7, 39, 49, lead);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.rod([-24 + sx * 5.5, 39, sz * 5.5], [-24, 88, 0], .45, lead);
        K.rod([-24, 88, 0], [-24, 91, 0], .2, c('gold'));
        return done(lm.rot);
      }
      case 'sto_stadshus': {   // 斯德哥尔摩市政厅：1923 年落成的深红砖民族浪漫主义建筑，围着两座庭院，湖边的一角是高 106 米的方塔，顶上铜绿色的灯笼与金色的三王冠
        for (const [x, z, ww, dd] of [[0, -38, 140, 12], [0, 38, 140, 12], [-64, 0, 12, 64], [64, 0, 12, 64], [-10, 0, 12, 64]]) { K.box(x, z, ww, dd, 0, 24, brick); K.box(x, z, ww + .6, dd + .6, 24, 1, cu); }
        K.windows(0, 0, 140, 88, 6, 14, 22, 3);
        K.box(56, 30, 20, 20, 0, 80, brick); K.box(56, 30, 21, 21, 72, 2, cu);
        K.cyl(56, 30, 7, 82, 10, cu, 7, 8); spire(56, 30, 10, 92, 10, cu);
        for (let k = 0; k < 3; k++) { const a = k / 3 * TAU; K.sphere(56 + cos(a) * 1.4, 30 + sin(a) * 1.4, 104, 1.2, 1, 1.2, c('gold')); }
        return done(lm.rot);
      }
      case 'sto_riksdag': {   // 议会大厦：1905 年落成的新巴洛克式建筑，在圣灵岛的东端，花岗岩的底层与柱廊，正面中央是铜绿色的穹顶；西侧是旧国家银行大楼改成的议会楼
        const g = c('granite');
        K.box(0, 0, 110, 58, 0, 24, g); K.windows(0, 0, 110, 58, 4, 18, 16, 3); K.box(0, 0, 111, 59, 24, 1.2, lime); K.taper(0, 0, 108, 56, 96, 44, 25.2, 5, cu);
        K.box(52, 0, 12, 34, 0, 28, g); colZ(58.5, -12, 12, 6, 16, 8, .9, g); K.dome(52, 0, 9, 14, 28, 9, cu);
        K.box(-48, 30, 40, 30, 0, 20, lime);
        return done(lm.rot);
      }
      case 'sto_nm': {   // 国立博物馆：1866 年落成的文艺复兴复兴式馆舍，在船岛对面的水边，正面中央与四角凸出，铅灰色的低坡屋顶
        K.box(0, 0, 84, 88, 0, 24, lime); K.windows(0, 0, 84, 88, 5, 16, 12, 2); K.taper(0, 0, 84, 88, 60, 64, 24, 8, lead);
        K.box(0, -42, 26, 8, 0, 28, lime); arches(0, -46.2, 14, 2, 3, 7, 3, PI); for (const s of [-1, 1]) K.box(s * 38, -38, 14, 14, 0, 27, lime);
        return done(lm.rot);
      }
      case 'sto_opera': {   // 皇家歌剧院：1898 年落成的新古典主义建筑，面向国王花园与古斯塔夫·阿道夫广场，正面是柱廊，铜绿色的屋顶
        const s = c('cream');
        K.box(0, 0, 60, 80, 0, 24, s); K.windows(0, 0, 60, 80, 4, 16, 8, 2); K.taper(0, 0, 60, 80, 36, 60, 24, 8, cu);
        K.box(-30, 0, 8, 40, 0, 26, s); colZ(-34.5, -16, 16, 4, 16, 8, .9, s); K.dome(0, 0, 14, 14, 30, 6, cu);
        return done(lm.rot);
      }
      case 'sto_konserthus': {   // 斯德哥尔摩音乐厅：1926 年落成，蓝色的立面朝向干草广场，正面是十根高约 12 米的科林斯式柱子，诺贝尔奖每年在这里颁发
        const b = c('blue');
        K.box(0, 4, 72, 60, 0, 22, b); K.box(0, 4, 73, 61, 22, 1.4, lime); K.taper(0, 4, 70, 58, 50, 40, 23.4, 4, lead);
        colX(-30, 30, -30, 2, 14, 10, 1, lime); K.box(0, -30, 66, 6, 16, 3, lime); K.box(0, -28, 66, 4, 0, 2, lime);
        return done(lm.rot);
      }
      case 'sto_central': {   // 斯德哥尔摩中央车站：1871 年落成的站房，沿瓦萨街一字排开，两端是带铜屋顶的塔楼式凸出部分，后面是站台雨棚
        const s = c('cream');
        K.box(0, 0, 190, 26, 0, 16, s); K.windows(0, 0, 190, 26, 3, 11, 28, 2); K.taper(0, 0, 190, 26, 180, 14, 16, 6, lead);
        for (const x of [-88, 0, 88]) { K.box(x, 0, 20, 30, 0, 22, s); K.taper(x, 0, 20, 30, 6, 10, 22, 8, cu); }
        for (let k = -4; k <= 4; k++) for (const z of [24, 46]) K.box(k * 20, z, .6, .6, 0, 7, c('steel'));
        K.box(0, 35, 180, 30, 7, 1, c('steel'));
        return done(lm.rot);
      }
      case 'sto_stadsbibl': {   // 斯德哥尔摩市立图书馆：1928 年阿斯普朗德设计，方形的矮楼中间升起一座圆筒形的大厅，橙色的抹灰外墙
        const o = c('orange');
        for (const [x, z, ww, dd] of [[0, -26, 64, 12], [-26, 6, 12, 52], [26, 6, 12, 52], [0, 26, 64, 10]]) { K.box(x, z, ww, dd, 0, 12, o); K.windows(x, z, ww, dd, 2, 9, Math.max(2, Math.round(ww / 5)), 2); }
        K.box(0, 0, 40, 40, 0, 12, o); K.cyl(0, 0, 15, 12, 17, o, 15, 32); K.cyl(0, 0, 15.4, 28.6, 1, lime, 15.4, 32);
        K.box(0, -32.4, 7, .6, 0, 9, K.dark);
        return done(lm.rot);
      }
      case 'sto_kungstornen': {   // 国王塔：1925 年在国王街两侧建成的两座高楼，各约 60 米，上部逐层收进，顶上是铜绿色的小尖顶
        for (const s of [-1, 1]) { const z = s * 22; K.box(0, z, 26, 18, 0, 36, brick); K.windows(0, z, 26, 18, 2, 32, 6, 8); K.box(0, z, 14, 12, 36, 14, brick); K.box(0, z, 9, 8, 50, 5, brick); spire(0, z, 6, 55, 8, cu); }
        return done(lm.rot);
      }
      case 'sto_kulturhuset': {   // 文化馆：1974 年落成，面向塞格尔广场的长条形玻璃立面，白色的横向楼板一层层露在外面，后面是城市剧院
        const g = glass(1974, 0x8fa3b0);
        K.box(0, -18, 150, 40, 0, 28, g); rings(150, 40, 0, 28, 5.6, c('pale'), 0, -18);
        K.box(0, 22, 150, 40, 0, 24, K.concrete);
        return done(lm.rot);
      }
      case 'sto_sergel': {   // 塞格尔广场的玻璃方尖碑：1974 年立在广场水池中央，八角形的玻璃柱高约 37.5 米，夜里从里面亮起来
        K.cyl(0, 0, 16, 0, .6, c('water'), 16, 32); K.cyl(0, 0, 16.6, 0, .9, K.concrete, 16.6, 32, 16);
        revolve([[.6, 3.6], [37.5, 1.2]], K.N ? K.lamp : glass(1974, 0xcfe0ea), 8);
        for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; K.rod([cos(a) * 3.6, .6, sin(a) * 3.6], [cos(a) * 1.2, 37.5, sin(a) * 1.2], .12, c('steel')); }
        return done(lm.rot);
      }
      case 'sto_skatteskrapan': {   // 税务大楼：1959 年落成，高约 85 米，南岛上的长方形高楼，浅褐色的墙面上是整齐的方窗
        const t = c('tan');
        K.box(0, 0, 46, 28, 0, 84, t); K.windows(0, 0, 46, 28, 2, 80, 14, 12); K.box(0, 0, 47, 29, 84, 1.5, lime);
        return done(lm.rot);
      }
      case 'sto_wennergren': {   // 温纳-格伦中心：1962 年落成，高约 74 米的深色板式高楼，旁边是一座弧形的矮楼
        K.box(0, 0, 26, 36, 0, 74, glass(1962, 0x5e6e7c)); rings(26, 36, 4, 74, 3.6, c('steel'));
        for (let k = 0; k < 9; k++) { const a = PI * .15 + k / 8 * PI * .7; K.box(cos(a) * 46, sin(a) * 46, 16, 14, 0, 18, c('steel')); }
        return done(lm.rot);
      }
      case 'sto_kaknas': {   // 卡克内斯电视塔：1967 年落成，高约 155 米，抹角方形的混凝土塔身，顶部加宽成几层玻璃的观景台与餐厅，上面是天线
        const cc = K.concrete, pl = chamfer(14, 14, 3), top = chamfer(20, 20, 4);
        K.box(0, 0, 40, 30, 0, 8, cc);
        loft(pl, 0, pl, 120, cc); loft(pl, 120, top, 124, cc); loft(top, 124, top, 140, glass(1967, 0x6f8090));
        for (let y = 127; y < 140; y += 3.4) K.box(0, 0, 20.6, 20.6, y, .5, cc);
        loft(top, 140, pl, 144, cc); K.cyl(0, 0, 1.6, 144, 11, w, 1.6, 8, .6);
        return done(lm.rot);
      }
      case 'sto_vasa': {   // 瓦萨沉船博物馆：1990 年开馆，深红褐色的铜皮外墙，屋顶上伸出几根象征桅杆的金属杆，标出瓦萨号桅杆的真实高度
        const r = c('rust');
        K.box(0, 10, 70, 140, 0, 22, r); K.taper(0, 10, 70, 140, 40, 120, 22, 10, r); K.box(-20, -70, 30, 30, 0, 18, r);
        for (const [z, h] of [[-20, 48], [15, 44], [45, 36]]) { K.rod([0, 30, z], [0, h, z], .5, c('gold')); K.rod([-6, h - 6, z], [6, h - 6, z], .25, c('gold')); }
        return done(lm.rot);
      }
      case 'sto_nordiska': {   // 北欧博物馆：1907 年落成的丹麦文艺复兴式城堡风格建筑，浅灰的石墙与铜绿色的陡坡屋顶，正面中央是高约 64 米的塔楼
        K.box(0, 0, 44, 120, 0, 24, lime); gable(0, 0, 44, 120, 24, 14, cu);
        for (const zz of [-40, 40]) { K.box(0, zz, 80, 20, 0, 22, lime); gable(0, zz, 20, 80, 22, 10, cu, PI / 2); }
        K.box(0, 58, 16, 16, 0, 44, lime); spire(0, 58, 16, 44, 20, cu);
        return done(lm.rot);
      }
      case 'sto_stadion': {   // 斯德哥尔摩奥林匹克体育场：1912 年奥运会的主场馆，红砖的马蹄形看台，入口处有两座方塔
        bowlOf(K, X, 95, 80, 14, brick, true);
        for (const s of [-1, 1]) { K.box(s * 16, -84, 9, 9, 0, 28, brick); spire(s * 16, -84, 10, 28, 8, cu); }
        return done(lm.rot);
      }
      case 'sto_globen': {   // 球形体育馆：1989 年落成，直径约 110 米的白色球体，是世界上最大的球形建筑（球体按半高建）
        K.cyl(0, 0, 52, 0, 4, K.concrete, 52, 48); K.sphere(0, 0, 15, 55, 27.5, 55, w);
        for (const [y, r] of [[12, 54.8], [26, 50.5]]) K.cyl(0, 0, r, y, .4, c('silver'), r, 48);
        return done(lm.rot);
      }
      case 'sto_tele2': {   // 三号竞技场：2013 年落成，长方形的足球场，深色玻璃与金属外墙，屋顶可以开合
        K.box(0, 0, 180, 205, 0, 36, glass(2013, 0x5f7488)); K.box(0, 0, 184, 209, 36, 4, c('silver')); K.box(0, 0, 70, 100, 40, .6, c('steel'));
        return done(lm.rot);
      }
      case 'sto_nationalarena': {   // 国家竞技场：2012 年在索尔纳落成，可开合屋顶的足球场，银灰色的金属外墙包成抹角的大方盒
        const pl = chamfer(205, 240, 40);
        loft(pl, 0, pl, 52, c('silver')); rings(170, 200, 6, 50, 11, c('steel'));
        K.box(0, 0, 100, 140, 52, 1.2, c('steel'));
        return done(lm.rot);
      }
      case 'sto_drottningholm': {   // 卓宁霍尔姆宫：1686 年落成的巴洛克宫殿，王室的住所，浅赭色的墙面与铜绿色的屋顶，中央主楼两侧伸出长翼，西面是巴洛克园林
        const y = c('apricot');
        K.box(0, 0, 50, 30, 0, 20, y); K.windows(0, 0, 50, 30, 3, 15, 9, 2); K.taper(0, 0, 50, 30, 34, 14, 20, 8, cu); K.dome(0, 0, 6, 6, 28, 5, cu);
        for (const s of [-1, 1]) { K.box(s * 48, 0, 46, 18, 0, 15, y); K.windows(s * 48, 0, 46, 18, 3, 10, 9, 2); K.taper(s * 48, 0, 46, 18, 40, 8, 15, 5, cu); K.box(s * 76, 4, 14, 30, 0, 17, y); K.taper(s * 76, 4, 14, 30, 6, 20, 17, 6, cu); }
        K.box(0, 80, 60, 90, 0, .3, c('lawn'));
        return done(lm.rot);
      }
      case 'sto_kst': {   // 希斯塔科学塔：2002 年落成，高约 117 米，三角形平面的玻璃塔楼，北欧最高的写字楼之一
        const g = glass(2002, 0x7f9fb8), tri = [[-22, 14], [22, 14], [0, -24]];
        loft(tri, 0, tri, 112, g); loft(tri, 112, grow(tri, .8), 117, c('silver'));
        return done(lm.rot);
      }
    } return null;
  });

  // 重庆（v3.8）：解放碑、人民大礼堂、洪崖洞、来福士、环球金融中心、世贸中心、陆海国际中心、大剧院、科技馆与两座体育场
  cities.cq = city((K, X, id, lm) => {
    const { c, done, revolve, glass, loft, chamfer, grow, rings, ribs, band, spire } = X, w = K.white;
    switch (id) {
      case 'cq_jfb': {   // 解放碑：1947 年建成的八角形钟楼，高约 27.5 米，灰白的塔身分几层，顶部四面是钟，上面是八角小亭与旗杆
        const s = c('lime');
        K.cyl(0, 0, 7, 0, 1.4, c('granite'), 7, 8); revolve([[1.4, 3.6], [19, 3.2]], s, 8);
        for (const y of [6, 12.5, 19]) K.cyl(0, 0, 3.9, y, .6, w, 3.9, 8);
        K.cyl(0, 0, 3.2, 19.6, 4.4, s, 3.2, 8);
        for (let k = 0; k < 4; k++) { const a = k / 4 * TAU; K.cyl(cos(a) * 3.05, sin(a) * 3.05, 1.3, 21, .25, w, 1.3, 16); }
        K.cyl(0, 0, 3.6, 24, .5, w, 3.6, 8); K.cyl(0, 0, 2, 24.5, 1.6, s, 2, 8); K.cyl(0, 0, 2.4, 26.1, .8, c('lead'), .4, 8);
        K.rod([0, 26.9, 0], [0, 29.4, 0], .08, c('steel'));
        return done(lm.rot);
      }
      case 'cq_dlt': {   // 重庆市人民大礼堂：1954 年落成，仿天坛祈年殿的圆形大会堂，三重绿琉璃瓦攒尖顶、红柱、金顶，高约 65 米；两翼是绿瓦的长廊与角楼（穹顶按真实高度建，顶部比例略压低）
        const red = c('red'), gr = c('green'), gold = c('gold');
        K.cyl(0, 0, 34, 0, 3, w, 34, 32); K.cyl(0, 0, 29, 3, 3, w, 29, 32);
        revolve([[6, 22.5], [24, 22.5]], red, 32); for (let k = 0; k < 20; k++) { const a = k / 20 * TAU; K.cyl(cos(a) * 24, sin(a) * 24, .9, 6, 18, red, .9, 8); }
        revolve([[24, 27.5], [26, 25], [31, 17.5]], gr, 32);
        revolve([[31, 17.5], [37, 17.5]], red, 32); revolve([[37, 21.5], [39, 19.5], [43, 12.5]], gr, 32);
        revolve([[43, 12.5], [47, 12.5]], red, 32); revolve([[47, 16], [49, 14], [58, .8]], gr, 32);
        K.sphere(0, 0, 58.5, 2.2, 2.2, 2.2, gold); K.cyl(0, 0, .6, 60, 5, gold, .3, 8);
        for (const s of [-1, 1]) {
          hallOf(K, s * 50, 8, 44, 22, 12, 6, red, gr);
          K.box(s * 50, 8, 46, 24, 0, 2, w);
          hallOf(K, s * 78, 8, 14, 14, 14, 7, red, gr, true);
        }
        K.box(0, -40, 40, 12, 0, 3, w);
        return done(lm.rot);
      }
      case 'cq_hyd': {   // 洪崖洞：约 2006 年建成的吊脚楼建筑群，沿嘉陵江边的崖壁层层叠叠十一层，青瓦坡屋顶，夜里灯火通明（长边沿江，+z 朝崖壁）
        const wood = c('brown'), roof = K.slate;
        for (let t = 0; t < 5; t++) {
          const y = t * 11.5, dz = 6 + t * 5, dep = 26 - t * 3;
          for (let k = 0; k < 10; k++) {
            const x = (k - 4.5) * 29 + (t % 2) * 6, h = 9 + ((k * 7 + t * 3) % 4) * 1.4, ww = 26 - ((k + t) % 3) * 3;
            if (t === 4 && (k < 2 || k > 7)) continue;
            K.box(x, dz, ww, dep, y, h, wood); K.windows(x, dz, ww, dep, y + 1, h - 2, Math.max(2, Math.round(ww / 4)), 2);
            K.roof(x, dz, ww + 2, dep + 2, y + h, 3.2, roof, 1.2);
          }
        }
        for (let k = -3; k <= 3; k += 2) K.box(k * 30, -8, .8, .8, 0, 10, wood);
        hallOf(K, -20, 30, 16, 12, 6, 5, wood, roof, true); hallOf(K, 40, 30, 12, 10, 6, 4, wood, roof);
        return done(lm.rot);
      }
      case 'cq_raffles': {   // 重庆来福士：2019 年落成，朝天门江岸的八座塔楼像扬起的风帆：尖端两侧两座约 350 米，中轴上四座约 250 米、楼顶由长约 300 米、宽约 32 米的水晶连廊相连，后面两座较矮（锚点在裙楼中部，+x 朝两江交汇处）
        const g = glass(2019, 0x9fb6c6), sil = c('silver');
        K.box(0, 0, 420, 150, 0, 30, c('pale')); K.windows(0, 0, 420, 150, 4, 24, 40, 4);
        const tower = (x, z, ww, dd, h, lean) => { const a = chamfer(ww, dd, 6, x, z), b = chamfer(ww * .84, dd * .9, 5, x + lean, z); loft(a, 30, b, h, g); loft(b, h, grow(b, .7), h + 6, sil); };
        for (const x of [-50, 15, 80, 145]) tower(x, 0, 40, 34, 250, 4);
        for (const s of [-1, 1]) { tower(175, s * 52, 44, 38, 350, 14); tower(-150, s * 44, 40, 34, 228, 0); }
        K.box(60, 0, 300, 32, 250, 26, glass(2020, 0xbcd0dc)); rings(300, 32, 250, 276, 6.5, sil, 60, 0);
        return done(lm.rot);
      }
      case 'cq_wfc': {   // 重庆环球金融中心：2014 年落成，高约 339 米的方形玻璃塔楼，转角抹斜，顶部斜切收成尖顶
        const g = glass(2014, 0x7f99b0), sil = c('silver'), p = chamfer(52, 52, 9);
        K.box(0, 0, 90, 80, 0, 20, c('pale'));
        loft(p, 0, p, 300, g); ribs(52, 52, 20, 300, 6, sil);
        loft(p, 300, chamfer(26, 40, 4, 10, 0), 330, g); K.cyl(10, 0, .8, 330, 9, sil, .3, 8);
        return done(lm.rot);
      }
      case 'cq_wtc': {   // 重庆世界贸易中心：2005 年落成，高约 262 米，深色玻璃的方形塔楼逐段收进，顶上是金属尖塔
        const g = glass(2005, 0x5f7a8c), sil = c('silver');
        K.box(0, 0, 70, 60, 0, 18, c('granite'));
        const a = chamfer(44, 44, 8), b = chamfer(38, 38, 7), d = chamfer(30, 30, 6);
        loft(a, 0, a, 170, g); loft(b, 170, b, 215, g); loft(d, 215, d, 232, g); rings(44, 44, 20, 170, 12, sil);
        K.taper(0, 0, 18, 18, 1, 1, 232, 30, sil);
        return done(lm.rot);
      }
      case 'cq_landsea': {   // 陆海国际中心：约 2024 年落成，高约 458 米，重庆最高的楼，方形塔身向上微微收窄，顶部是竖向金属肋的塔冠
        const g = glass(2024, 0x88a6bc), sil = c('silver');
        K.box(0, 0, 110, 90, 0, 24, c('pale'));
        const a = chamfer(66, 66, 12), b = chamfer(52, 52, 10), d = chamfer(40, 40, 8);
        loft(a, 0, b, 400, g); ribs(60, 60, 24, 400, 8, sil); loft(b, 400, d, 430, sil);
        loft(d, 430, grow(d, .3), 458, g);
        return done(lm.rot);
      }
      case 'cq_theatre': {   // 重庆大剧院：2009 年落成，江北嘴江边一组棱角分明的绿色玻璃体，像一艘驶向两江交汇处的船（+x 朝下游）
        const g = glass(2009, 0x86b0a2), st = c('granite');
        K.box(0, 0, 200, 100, 0, 6, st);
        const hull = [[-90, -40], [60, -44], [100, 0], [60, 44], [-90, 40]];
        loft(hull, 6, grow(hull, .82), 32, g);
        const top = [[-70, -26], [30, -28], [64, 0], [30, 28], [-70, 26]];
        loft(top, 32, grow(top, .6), 58, g); loft(grow(top, .6), 58, grow(top, .5), 60, c('silver'));
        return done(lm.rot);
      }
      case 'cq_kjg': {   // 重庆科技馆：2009 年落成，石材与玻璃拼成的方正馆舍，屋顶一侧翘起
        const st = c('tan');
        K.box(0, 0, 150, 100, 0, 22, st); K.box(-30, -48, 90, 6, 4, 18, glass(2009, 0x7f9fb0));
        loft(chamfer(150, 100, 8), 22, chamfer(120, 80, 6, 10, 0), 30, st);
        K.taper(40, 0, 40, 60, 10, 20, 30, 12, glass(2010, 0x8fb0c0));
        return done(lm.rot);
      }
      case 'cq_olympic': {   // 重庆奥林匹克体育中心：2004 年落成，约 5.8 万座的综合体育场，红色座椅的椭圆看台，上面是银色的环形挑篷
        bowlOf(K, X, 118, 98, 24, c('red'), true);
        band(126, 106, 26, 96, 78, 30, c('silver'));
        for (let k = 0; k < 24; k++) { const a = k / 24 * TAU; K.rod([cos(a) * 124, 0, sin(a) * 104], [cos(a) * 124, 27, sin(a) * 104], .7, c('steel')); }
        return done(lm.rot);
      }
      case 'cq_datianwan': {   // 大田湾体育场：1956 年落成，渝中区的老体育场，浅色的椭圆看台，正门是绿瓦的门楼
        bowlOf(K, X, 92, 76, 12, c('lime'), true);
        K.box(0, -80, 44, 10, 0, 14, c('cream')); K.roof(0, -80, 48, 14, 14, 5, c('green'), 1.2);
        return done(lm.rot);
      }
    } return null;
  });

  // ---------------- 柏林（v3.9）：勃兰登堡门、国会大厦、柏林大教堂、电视塔、红色市政厅、威廉皇帝纪念教堂、无线电塔、奥林匹克体育场、夏洛滕堡宫、
  // 胜利纪念柱、滕珀尔霍夫机场的弧形航站楼、爱乐音乐厅、中央车站、法兰克福门双塔、亚历山大广场酒店、联邦总理府、科尔霍夫大楼与国际会议中心 ----------------
  // 高楼与塔按真实高度建，穹顶与球按一半高度建；朝向按 OSM 建筑轮廓与街道走向估计
  cities.ber = city((K, X, id, lm) => {
    const { c, done, glass, prism, loft, colX, colZ, gable, arches, revolve, band, spire, extrudeX } = X, w = K.white;
    const sand = c('cream'), cu = c('copper'), gold = c('gold'), brick = c('brick'), steel = c('steel'), cc = K.concrete;
    switch (id) {
      case 'ber_tor': {   // 勃兰登堡门：1791 年落成的砂岩城门，六对多立克柱隔出五个门洞，顶上是铜绿色的四马战车；两侧是带柱廊的小门房（局部 x 沿门的长边）
        K.box(0, 0, 64, 12, 0, 1, sand);
        for (const z of [-4.2, 4.2]) colX(-27, 27, z, 1, 13.5, 6, 0.95, sand);
        K.box(0, 0, 65, 12.5, 14.5, 3.2, sand); K.box(0, 0, 66, 13, 17.7, .8, sand);
        K.box(0, 0, 40, 10, 18.5, 4, sand); K.box(0, 0, 16, 7, 22.5, 1.2, sand);
        for (let k = 0; k < 4; k++) { const x = -3 + k * 2; K.box(x, -1, 1.3, 3.6, 23.7, 1.6, cu); K.rod([x, 25.3, -2.6], [x, 26.4, -3.2], .4, cu); }
        K.box(0, 1.4, 5, 2, 23.7, 1.4, cu); K.rod([0, 25, 1.4], [0, 28.5, 1.4], .5, cu); K.rod([0, 27, 1.4], [0, 29.5, 1.2], .12, gold);
        for (const s of [-1, 1]) { K.box(s * 38, 0, 12, 16, 0, 9, sand); colZ(s * 38 + s * 6.3, -6, 6, 0, 8, 4, .5, sand); K.box(s * 38, 0, 13, 17, 9, 1, sand); }
        return done(lm.rot);
      }
      case 'ber_reichstag': {   // 国会大厦：1894 年落成的新文艺复兴式建筑，四角各有一座方塔，西面是六根柱子的门廊与山花；1999 年改建后屋顶上是可以走上去的玻璃穹顶（局部 x 沿南北长边，+z 朝西）
        const s = c('tan');
        K.box(0, 0, 137, 94, 0, 26, s); K.windows(0, 0, 137, 94, 3, 20, 18, 3); K.box(0, 0, 138, 95, 26, 1.4, s);
        for (const [x, z] of [[-60, -38], [60, -38], [-60, 38], [60, 38]]) { K.box(x, z, 20, 20, 0, 38, s); K.windows(x, z, 20, 20, 4, 30, 3, 4); K.box(x, z, 21, 21, 38, 1.2, s); }
        K.box(0, 48, 46, 8, 0, 30, s); colX(-19, 19, 51.6, 4, 22, 6, 1.4, s); gable(0, 48, 46, 8, 30, 7, s); K.box(0, 50, 38, 4, 2, 2, s);
        K.box(0, 0, 44, 44, 27.4, 1.6, c('lead')); K.dome(0, 0, 20, 20, 29, 12, glass(1999, 0xcfe0ea));
        for (let k = 0; k < 24; k++) { const a = k / 24 * TAU; K.rod([cos(a) * 20, 29, sin(a) * 20], [cos(a) * 4, 41, sin(a) * 4], .25, steel); }
        return done(lm.rot);
      }
      case 'ber_dom': {   // 柏林大教堂：1905 年落成的新巴洛克式教堂，中央是铜绿色的大穹顶与灯笼（高约 98 米），四角各有一座带小穹顶的塔（局部 x 沿南北长边，+z 朝西的卢斯特花园）
        K.box(0, 0, 100, 66, 0, 30, sand); K.windows(0, 0, 100, 66, 6, 20, 10, 2); K.box(0, 0, 101, 67, 30, 1.4, sand);
        K.box(0, 34, 44, 6, 0, 32, sand); colX(-18, 18, 37.4, 3, 22, 6, 1.2, sand); arches(0, 37.6, 30, 4, 4, 14, 3, 0);
        for (const [x, z] of [[-42, -26], [42, -26], [-42, 26], [42, 26]]) { K.box(x, z, 14, 14, 0, 44, sand); K.cyl(x, z, 5, 44, 6, sand, 5, 16); K.dome(x, z, 5.5, 5.5, 50, 4, cu); K.cyl(x, z, 1, 54, 4, cu, 1, 8, .3); }
        K.cyl(0, 0, 19, 31, 18, sand, 19, 32); arches(0, 19.2, 0, 35, 4, 9, 1, 0); K.cyl(0, 0, 19.6, 49, 1.2, sand, 19.6, 32);
        K.dome(0, 0, 19, 19, 50, 17, cu); K.cyl(0, 0, 3.2, 66, 7, cu, 3.2, 12); K.dome(0, 0, 3.4, 3.4, 73, 2, cu); K.rod([0, 75, 0], [0, 80, 0], .3, gold);
        return done(lm.rot);
      }
      case 'ber_tvtower': {   // 柏林电视塔：1969 年落成，高约 368 米，混凝土塔身向上收细，约 200 米高处是一颗不锈钢的球（观景台与旋转餐厅），上面是红白相间的天线；塔脚是折板屋顶的展厅
        for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + PI / 6; K.taper(cos(a) * 26, sin(a) * 26, 22, 18, 6, 6, 0, 9, w); }
        K.cyl(0, 0, 16, 0, 10, cc, 16, 24, 10); K.cyl(0, 0, 10, 10, 190, cc, 10, 24, 4.8);
        K.cyl(0, 0, 4.8, 200, 4, cc, 4.8, 16, 7); K.sphere(0, 0, 213, 16, 8, 16, c('silver'));
        K.cyl(0, 0, 16.1, 209.5, 2.4, K.N ? K.lamp : glass(1969, 0x6e8296), 16.1, 32);
        K.cyl(0, 0, 4.2, 220, 32, cc, 4.2, 16, 3.4);
        for (let k = 0; k < 6; k++) K.cyl(0, 0, 2.2 - k * .28, 252 + k * 19, 19, k % 2 ? w : c('red'), 2.2 - k * .28, 8, 2 - k * .28);
        return done(lm.rot);
      }
      case 'ber_rathaus': {   // 红色市政厅：1869 年落成的红砖市政厅，四翼围着三个庭院，正面中央是高约 74 米的方塔（局部 -z 朝市政厅大街）
        for (const [x, z, ww, dd] of [[0, -40, 99, 12], [0, 40, 99, 12], [-44, 0, 12, 68], [44, 0, 12, 68], [0, 0, 12, 68]]) { K.box(x, z, ww, dd, 0, 22, brick); K.windows(x, z, ww, dd, 3, 17, Math.max(2, Math.round(ww / 6)), 3); K.box(x, z, ww + .8, dd + .8, 22, 1.2, brick); }
        K.box(0, -40, 18, 16, 0, 58, brick); arches(0, -48.2, 10, 30, 2.6, 8, 3, PI); K.box(0, -40, 19, 17, 58, 1.4, sand);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.box(sx * 7.5, -40 + sz * 6.5, 3, 3, 59, 6, brick);
        K.box(0, -40, 12, 10, 59, 8, brick); K.taper(0, -40, 12, 10, 3, 3, 67, 6, cu); K.rod([0, 73, -40], [0, 75, -40], .2, gold);
        return done(lm.rot);
      }
      case 'ber_kwg': {   // 威廉皇帝纪念教堂：1895 年落成，1943 年炸毁，保留下来的西塔残高约 71 米、塔顶残缺；1961 年在旁边建起八角形的新教堂与六角形的新钟楼，墙上是深蓝色的玻璃砖
        const t = c('tan');
        K.box(0, 0, 22, 22, 0, 46, t); arches(0, -11.2, 0, 8, 6, 16, 1, PI); arches(0, 11.2, 0, 26, 3, 8, 1, 0);
        for (const [x, z, ww, h] of [[-6, -6, 8, 18], [6, -6, 8, 22], [6, 6, 8, 14], [-6, 6, 8, 25], [0, 0, 9, 21]]) K.box(x, z, ww, ww, 46, h, t);
        K.box(0, 22, 18, 14, 0, 20, t); K.box(0, 22, 19, 15, 20, 1, t);
        const blue = K.N ? K.lamp : c('navy'), oct = X.ngon(18, 8, PI / 8, 42, 0);
        prism(oct, 0, 20, blue); prism(oct, 20, 21, cc);
        const hex = X.ngon(6.5, 6, 0, -36, 0); prism(hex, 0, 53, blue); prism(hex, 53, 54, cc);
        return done(lm.rot);
      }
      case 'ber_funkturm': {   // 无线电塔：1926 年落成的钢构架塔，高约 147 米，55 米高处是餐厅，125 米高处是观景台，顶上是天线
        const hw = y => 11 - 9.2 * y / 138;
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.rod([sx * 11, 0, sz * 11], [sx * 1.8, 138, sz * 1.8], .55, steel);
        for (let y = 0; y < 132; y += 11) {
          const a = hw(y), b = hw(y + 11);
          for (const [p, q] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) { K.rod([p[0] * b, y + 11, p[1] * b], [q[0] * b, y + 11, q[1] * b], .25, steel); K.rod([p[0] * a, y, p[1] * a], [q[0] * b, y + 11, q[1] * b], .18, steel); }
        }
        K.box(0, 0, 2 * hw(52) + 6, 2 * hw(52) + 6, 51, 5, glass(1926, 0x8a9aa8)); K.box(0, 0, 2 * hw(56) + 7, 2 * hw(56) + 7, 56, .6, steel);
        K.box(0, 0, 9, 9, 124, 3, steel); K.cyl(0, 0, .4, 138, 10, c('red'), .4, 6, .2);
        K.box(0, 0, 34, 34, 0, .6, cc);
        return done(lm.rot);
      }
      case 'ber_olympia': {   // 奥林匹克体育场：1936 年落成的石砌椭圆体育场，场芯有田径跑道，西端是马拉松门；2004 年改建时加上环形挑篷
        bowlOf(K, X, 150, 112, 18, c('lime'), true);
        band(152, 114, 18, 152, 114, 20, c('granite'));
        band(156, 118, 22, 120, 86, 26, c('silver'));
        for (let k = 0; k < 20; k++) { const a = k / 20 * TAU; K.rod([cos(a) * 140, 18, sin(a) * 104], [cos(a) * 140, 24, sin(a) * 104], .7, steel); }
        for (const s of [-1, 1]) K.box(-158, s * 14, 10, 10, 0, 30, c('granite'));
        return done(lm.rot);
      }
      case 'ber_charlottenburg': {   // 夏洛滕堡宫：1699 年起建的巴洛克宫殿，正面东西长约 500 米，中央是铜绿色穹顶的塔楼，顶上是金色的命运女神像；两翼向南围出前庭
        const y = c('apricot');
        K.box(0, 0, 160, 22, 0, 17, y); K.windows(0, 0, 160, 22, 3, 12, 26, 2); K.taper(0, 0, 160, 22, 156, 12, 17, 5, c('lead'));
        for (const s of [-1, 1]) { K.box(s * 125, 0, 90, 18, 0, 14, y); K.taper(s * 125, 0, 90, 18, 86, 10, 14, 4, c('lead')); K.box(s * 75, 34, 16, 50, 0, 15, y); K.taper(s * 75, 34, 16, 50, 8, 46, 15, 4, c('lead')); }
        K.box(0, 4, 36, 30, 0, 22, y); colX(-12, 12, 19.6, 2, 16, 4, .9, y);
        K.cyl(0, 0, 8, 22, 10, y, 8, 16); K.dome(0, 0, 8.6, 8.6, 32, 7, cu); K.cyl(0, 0, 2.2, 39, 5, cu, 2.2, 8); K.cyl(0, 0, .6, 44, 3, gold, .4, 6); K.sphere(0, 0, 47.5, 1.3, 1, 1.3, gold);
        return done(lm.rot);
      }
      case 'ber_siegessaeule': {   // 胜利纪念柱：1873 年落成，高约 67 米，红色花岗岩的方形基座上是圆形柱廊，柱身上绕着三圈镀金的炮管，顶上是镀金的胜利女神像
        const g = c('granite');
        K.box(0, 0, 24, 24, 0, 5, c('red'));
        for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; K.cyl(cos(a) * 9.5, sin(a) * 9.5, .6, 5, 6, g, .6, 8); }
        K.cyl(0, 0, 10.5, 11, 1, g, 10.5, 24); K.cyl(0, 0, 7, 5, 7, c('red'), 7, 24);
        K.cyl(0, 0, 3.4, 12, 40, sand, 3.4, 16, 3);
        for (const y of [20, 30, 40]) K.cyl(0, 0, 3.9, y, 2, gold, 3.9, 16);
        K.box(0, 0, 8, 8, 52, 1.6, sand); K.cyl(0, 0, 2.4, 53.6, 2, sand, 2.4, 12);
        K.cyl(0, 0, 1.3, 55.6, 7, gold, 1.3, 8, .8); K.sphere(0, 0, 63.6, 1.1, 1, 1.1, gold);
        for (const s of [-1, 1]) K.rod([0, 61, 0], [s * 3.5, 64.5, -.8], .5, gold);
        return done(lm.rot);
      }
      case 'ber_thf': {   // 滕珀尔霍夫机场航站楼：1941 年基本建成，沿机场西北边缘的弧形长楼约 1.2 公里，朝机场一侧是悬挑的大雨棚与机库，城市一侧的中央大厅面向空运纪念广场
        const ox = 470, oz = 520, P = (deg, r) => { const a = deg * PI / 180; return [ox + cos(a) * r, oz + sin(a) * r]; };
        const arc = (a0, a1, r0, r1) => { const pts = []; for (let k = 0; k <= 24; k++) pts.push(P(a0 + (a1 - a0) * k / 24, r1)); for (let k = 24; k >= 0; k--) pts.push(P(a0 + (a1 - a0) * k / 24, r0)); return pts; };
        const s = c('tan');
        prism(arc(181, 275, 680, 722), 0, 20, s); prism(arc(181, 275, 722, 724), 3, 17, K.N ? K.lamp : K.dark);
        prism(arc(184, 272, 636, 680), 17, 19, cc);
        for (let k = 0; k <= 22; k++) { const p = P(184 + 88 * k / 22, 640); K.rod([p[0], 0, p[1]], [p[0], 17, p[1]], .5, cc); }
        prism(arc(222, 234, 722, 790), 0, 25, s); prism(arc(222, 234, 790, 792), 4, 20, K.N ? K.lamp : K.dark);
        for (const a of [181, 275]) prism(arc(a - 3, a + 3, 660, 740), 0, 24, s);
        return done(0);
      }
      case 'ber_philharmonie': {   // 柏林爱乐音乐厅：1963 年落成，夏隆设计，金黄色的帐篷状屋顶，观众席环绕舞台；旁边是 1987 年的室内乐厅
        const y = c('yellow');
        const base = [[-50, -30], [10, -48], [52, -14], [40, 36], [-18, 46], [-54, 14]], top = [[-26, -10], [6, -26], [26, -4], [18, 16], [-6, 22], [-28, 8]];
        prism(base, 0, 14, y); loft(base, 14, top, 30, y);
        K.box(-4, -2, 20, 16, 30, 3, y);
        const ch = X.ngon(22, 6, 0, -10, 78); prism(ch, 0, 12, y); loft(ch, 12, X.ngon(10, 6, 0, -10, 78), 20, y);
        return done(lm.rot);
      }
      case 'ber_hbf': {   // 中央车站：2006 年启用，东西向的玻璃拱顶站棚长约 320 米，南北向的站厅横跨其上，两座约 46 米高的弓形办公楼跨在东西站棚上
        const gl = glass(2006, 0xa9bccb), sec = []; for (let k = 0; k <= 12; k++) { const a = k / 12 * PI; sec.push([cos(a) * 33, sin(a) * 9]); }
        extrudeX(sec, -160, 160, gl);
        K.box(0, 0, 50, 160, 0, 14, gl); K.box(0, 0, 52, 162, 14, .8, steel);
        for (const x of [-30, 30]) { for (const z of [-62, 62]) K.box(x, z, 16, 24, 0, 46, glass(2006, 0x8aa0b0)); K.box(x, 0, 16, 148, 30, 16, glass(2006, 0x8aa0b0)); }
        return done(lm.rot);
      }
      case 'ber_ftor': {   // 法兰克福门：1956 年落成，卡尔·马克思大道两侧对称的两座塔楼，高约 55 米，顶上是铜绿色的穹顶（仿御林广场的两座教堂）
        for (const z of [-46, 46]) {
          K.box(0, z, 26, 22, 0, 30, sand); K.windows(0, z, 26, 22, 3, 25, 6, 7);
          K.cyl(0, z, 8, 30, 12, sand, 8, 16); colZ(0, z - 7, z + 7, 31, 10, 2, .5, sand);
          K.dome(0, z, 8.4, 8.4, 42, 6, cu); K.cyl(0, z, 1.6, 48, 4, cu, 1.6, 8, .5);
          K.box(60, z, 100, 20, 0, 26, sand); K.windows(60, z, 100, 20, 3, 21, 14, 6);
        }
        return done(lm.rot);
      }
      case 'ber_parkinn': {   // 亚历山大广场酒店：1970 年落成的板式高楼，约 125 米，37 层，白色的横向窗带，下面是宽大的裙楼
        const g = glass(1970, 0x9aa8b4);
        K.box(0, 0, 60, 90, 0, 12, cc); K.box(0, 0, 40, 22, 12, 113, g);
        X.rings(40, 22, 12, 125, 3.4, w); K.box(0, 0, 41, 23, 125, 1.5, w);
        return done(lm.rot);
      }
      case 'ber_kanzleramt': {   // 联邦总理府：2001 年落成，中央是约 36 米高的白色立方体，正面有巨大的圆形开口，南北两侧是长条形的办公楼
        const p = c('pale');
        K.box(0, 0, 56, 56, 0, 36, p); K.box(-28.3, 0, .4, 52, 2, 32, glass(2001, 0x9fb4c4));
        K.cyl(-28.6, 0, 12, 22, .6, cc, 12, 32); K.box(0, 0, 60, 60, 36, 1.2, p);
        for (const s of [-1, 1]) { K.box(10, s * 100, 34, 140, 0, 18, p); K.windows(10, s * 100, 34, 140, 2, 14, 6, 4); }
        return done(lm.rot);
      }
      case 'ber_kollhoff': {   // 科尔霍夫大楼：1999 年落成，波茨坦广场上约 103 米高的红褐色砖砌高楼，上部逐层收进，像 1920 年代的纽约摩天楼
        const b = c('brown');
        K.box(0, 0, 30, 40, 0, 72, b); K.windows(0, 0, 30, 40, 3, 68, 8, 16);
        K.box(0, 0, 24, 34, 72, 14, b); K.box(0, 0, 18, 26, 86, 10, b); K.box(0, 0, 12, 18, 96, 6, b);
        return done(lm.rot);
      }
      case 'ber_icc': {   // 国际会议中心：1979 年落成，长约 320 米的银色铝板大楼，外形像一艘战舰，外墙上斜挂着钢管
        const s = c('silver');
        extrudeX([[-36, 0], [36, 0], [30, 30], [16, 40], [-16, 40], [-30, 30]], -160, 160, s);
        for (let k = -6; k <= 6; k++) for (const z of [-1, 1]) K.rod([k * 24, 0, z * 40], [k * 24 + 10, 34, z * 32], .6, steel);
        return done(lm.rot);
      }
    } return null;
  });

  // ---------------- 苏州（v4.1） ----------------
  cities.su = city((K, X, id) => {
    const { c, glass, done, win } = X;
    // 八角楼阁式塔：n 层，底层半径 r0，每层收 dr，层高 sh；eave 为出檐（砖塔只留一圈叠涩线脚）
    const tower = (x, z, y, n, r0, dr, sh, body, eave, wide, lean) => { let r = r0; for (let i = 0; i < n; i++) { const ox = x + (lean ? lean[0] * i : 0), oz = z + (lean ? lean[1] * i : 0); K.cyl(ox, oz, r, y, sh * .76, body, r, 8, r - .2); K.cyl(ox, oz, r + wide, y + sh * .76, sh * .24, eave, r + wide, 8, r + .3); y += sh; r -= dr; } return y; };
    switch (id) {
      case 'su_huqiu': {   // 虎丘塔（云岩寺塔）：北宋七层八角砖塔，高约 48 米，塔顶向北偏东倾斜约 2 米；立在长满树木的虎丘山顶
        K.dome(0, 0, 36, 36, 0, 13, c('lawn')); for (let j = 0; j < 14; j++) { const a = j / 14 * TAU, rr = j % 2 ? 39 : 44; K.tree(cos(a) * rr, sin(a) * rr, 6); }
        const top = tower(0, 0, 12, 7, 7, .42, 5.1, c('tan'), c('brown'), .9, [.12, -.33]);
        K.cyl(.84, -2.3, 4, top, 1.4, c('brown'), 4, 8, 2.6);
        return done();
      }
      case 'su_beisi': {   // 北寺塔（报恩寺塔）：九层八角砖木塔，高约 76 米，赭红塔身、层层出檐，顶上铁刹；四周是报恩寺的黄墙
        const yel = c('apricot'); K.box(0, 0, 66, 66, 0, .3, K.paving); for (const q of [-1, 1]) { K.box(q * 32, 0, 2, 64, 0, 5, yel); K.box(0, q * 32, 64, 2, 0, 5, yel); }
        K.cyl(0, 0, 13, 0, 2.5, c('granite'), 13, 8);
        const top = tower(0, 0, 2.5, 9, 8.6, .42, 6.8, K.red, K.slate, 2.6);
        K.cyl(0, 0, 1.4, top, 3, K.slate, 1.4, 8, .5); K.rod([0, top + 3, 0], [0, top + 12, 0], .35, K.gold);
        return done();
      }
      case 'su_panmen': {   // 盘门：水陆并列的城门，砖砌城墙与瓮城，城楼为歇山顶；东北侧是七层八角的瑞光塔（约 43 米）
        const gran = c('granite'), wall = c('lime');
        K.box(0, 0, 150, 14, 0, 9, wall); K.box(0, 0, 152, 16, 9, 1, gran);
        for (let x = -72; x <= 72; x += 3) K.box(x, -7.5, 1.6, 1, 10, 1.4, wall);
        K.box(-20, 14, 34, 28, 0, 9, wall);
        win(-20, 28.1, 0, 5, 6.5, 0, K.dark); win(24, 7.1, 0, 10, 6, 0, c('water'));
        K.box(-20, 0, 22, 10, 10, 6, K.red); K.columns(-20, 0, 23, 11, 10, 5.6, 6, K.red); K.roof(-20, 0, 30, 16, 16, 5, K.slate, 1.1);
        K.cyl(40, -46, 8, 0, 1.5, gran, 8, 8);
        const top = tower(40, -46, 1.5, 7, 5.2, .32, 5.6, c('cream'), K.slate, 1.8);
        K.rod([40, top, -46], [40, top + 4, -46], .3, K.gold);
        return done();
      }
      case 'su_gate': {   // 东方之门：301.8 米的双塔连体门形超高层，两塔在顶部合拢，门洞正对古城与金鸡湖的东西轴线
        const g0 = glass(301, 0x9fb6c4), H = 302, n = 40, dy = H / n;
        K.box(0, 0, 44, 124, 0, 1.5, K.paving);
        for (let k = 0; k < n; k++) {
          const t = (k + .5) / n, O = 44 - 10 * t * t, I = t < .76 ? 19 * Math.sqrt(1 - Math.pow(t / .76, 4)) : 0, D = 34 - 8 * t, y = k * dy, rim = k % 4 === 3;
          if (I < .5) { K.box(0, 0, D, 2 * O, y, dy, g0); if (rim) K.box(0, 0, D + .6, 2 * O + .6, y + dy - .5, .5, K.white); }
          else for (const s of [-1, 1]) { K.box(0, s * (I + O) / 2, D, O - I, y, dy, g0); if (rim) K.box(0, s * (I + O) / 2, D + .6, O - I + .6, y + dy - .5, .5, K.white); }
        }
        return done();
      }
      case 'su_museum': {   // 苏州博物馆（2006 年，贝聿铭设计）：白墙配深灰色花岗石屋面与线脚，几何形的坡顶和天窗，中庭是水池、小桥与贴着白墙的片石假山
        const w = K.white, gr = c('lead'), rock = c('granite');
        const block = (x, z, ww, d, h) => { K.box(x, z, ww, d, 0, h, w); K.box(x, z, ww + .6, d + .6, h, .6, gr); K.taper(x, z, ww, d, ww * .3, d * .3, h + .6, Math.min(ww, d) * .22, gr); };
        block(0, -38, 36, 24, 10); K.taper(0, -38, 11, 11, 3, 3, 10.6 + 24 * .22, 5, K.glass);
        block(-52, 0, 34, 90, 7); block(52, 0, 34, 90, 7);
        K.box(0, 8, 64, 46, 0, .25, c('water')); K.box(0, 8, 3.5, 30, .25, .6, w);
        K.box(20, 0, 7, 7, .25, 3.5, w); K.taper(20, 0, 8.5, 8.5, 1, 1, 3.75, 2.6, gr);
        K.box(0, 34, 72, 1.2, 0, 6.5, w); for (const [x, h] of [[-24, 4], [-14, 6], [-4, 5], [8, 7], [20, 4.5]]) K.taper(x, 32.6, 9, 1.6, 2, .6, 0, h, rock);
        return done();
      }
    } return null;
  });

  CM.Models3D.campusMark = {
    mz_um(K) {   // 澳门大学横琴校区：2014 年启用，红砖墙面的岭南风格校舍，中央是白色柱廊的大学会堂，前面是大草坪
      const X = kit(K), b = X.c('brick'); K.box(0, 0, 64, 22, 0, 16, b); K.windows(0, 0, 62, 22, 2, 12, 12, 3); K.box(0, 0, 66, 24, 16, 1, K.white); X.colX(-18, 18, 12.2, 0, 15, 8, .7, K.white); K.box(0, 0, 40, 16, 17, 6, b); K.roof(0, 0, 44, 20, 23, 4, K.slate, 1); K.box(0, 30, 60, 30, 0, .3, X.c('lawn'));
    },
    mi_um(K) {   // 迈阿密大学：校园中心的白色现代主义行政楼，柱廊前是棕榈树草坪，屋檐一道橙绿色的校色带
      const X = kit(K); K.box(0, 0, 54, 18, 0, 16, K.white); K.windows(0, 0, 52, 18, 2, 12, 12, 3); K.box(0, 0, 56, 20, 16, 1, X.c('orange')); K.box(0, 0, 56, 20, 17, .6, X.c('green')); for (let x = -24; x <= 24; x += 8) K.cyl(x, 10.5, .7, 0, 15, K.white, .7, 8); K.box(0, 28, 50, 30, 0, .3, X.c('lawn')); for (let x = -20; x <= 20; x += 10) K.tree(x, 38, 3);
    },
    mi_fiu(K) {   // 佛罗里达国际大学：图书馆塔楼与学生中心，蓝色玻璃配金色横带
      const X = kit(K); K.box(0, 0, 40, 40, 0, 32, X.glass(1972, 0x6f93c4)); K.box(0, 0, 42, 42, 32, 1.5, X.c('yellow')); K.box(34, 6, 40, 26, 0, 12, X.c('pale')); K.box(34, 6, 42, 28, 12, 1, X.c('yellow'));
    },
    nj_nju(K) {   // 南京大学北大楼：1919 年的红砖楼，正中是带歇山顶的塔楼，前面大草坪
      const X = kit(K), b = X.c('brick'); K.box(0, 0, 60, 16, 0, 14, b); K.windows(0, 0, 58, 16, 2, 10, 12, 3); K.roof(0, 0, 64, 20, 14, 6, K.slate, 1); K.box(0, 0, 12, 12, 0, 26, b); K.roof(0, 0, 16, 16, 26, 6, K.slate, 1.1); K.box(0, 26, 60, 34, 0, .3, X.c('lawn'));
    },
    nj_seu(K) {   // 东南大学大礼堂：1931 年落成，正面爱奥尼柱廊，顶上是青铜色大穹顶（穹顶按半高建）
      const X = kit(K), s = X.c('cream'); K.box(0, 0, 44, 40, 0, 16, s); K.box(0, 0, 46, 42, 16, 1.2, K.white); K.box(0, 23, 26, 8, 0, 14, s); X.colX(-11, 11, 27, 0, 14, 6, .8, K.white); X.gable(0, 24, 28, 9, 14, 4, s); K.dome(0, -2, 17, 17, 17, 11, X.c('copper')); K.cyl(0, -2, 2.4, 28, 3, s, 2.4, 12); K.box(0, 48, 50, 30, 0, .3, X.c('lawn'));
    },
    ca_cu(K) {   // 开罗大学：1930 年代的主楼，正面柱廊，中央钟楼，后面是礼堂的大穹顶
      const X = kit(K), s = X.c('cream'); K.box(0, 0, 90, 22, 0, 16, s); K.box(0, 0, 92, 24, 16, 1, K.white); X.colX(-20, 20, 11.4, 0, 16, 8, .7, K.white); K.box(0, 0, 12, 12, 0, 36, s); K.box(0, 0, 13, 13, 36, 1, K.white); K.dome(0, 0, 5, 5, 37, 4, s);
      K.cyl(0, -36, 22, 0, 18, s, 22, 24); K.dome(0, -36, 22, 22, 18, 12, X.c('lead')); K.box(0, 22, 40, 20, 0, .3, X.c('lawn'));
    },
    sp_usp(K) {   // 圣保罗大学：广场上 50 米高的钟楼，四面是混凝土浮雕，旁边是大礼堂的长条形建筑
      const X = kit(K); K.box(0, 0, 60, 60, 0, .3, K.paving); K.box(0, 0, 9, 5, .3, 50, K.concrete); for (let y = 6; y < 46; y += 8) K.box(0, 0, 9.6, 5.6, y, 1, K.white); K.box(0, 0, 10, 6, 50.3, 1.2, K.white); K.box(0, -36, 80, 18, 0, 14, X.c('lime')); K.box(0, -36, 82, 20, 14, 1, K.white); K.box(0, 34, 50, 24, 0, .3, X.c('lawn'));
    },
    ca_asu(K) {   // 艾因夏姆斯大学：校本部的扎法兰宫，19 世纪的米黄色宫殿，中央门廊
      const X = kit(K), s = X.c('apricot'); K.box(0, 0, 70, 30, 0, 14, s); K.box(0, 0, 72, 32, 14, 1, K.white); K.windows(0, 0, 68, 30, 2, 10, 14, 2); K.box(0, 17, 18, 6, 0, 12, K.white); X.colX(-7, 7, 19.6, 0, 12, 4, .5, K.white); X.gable(0, 17, 20, 7, 12, 3, K.white);
      K.box(0, 32, 50, 24, 0, .3, X.c('lawn'));
    },
    sy_usyd(K) {   // 悉尼大学主楼：哥特复兴式砂岩四方院，正面中央是高高的钟楼
      const X = kit(K), s = X.c('cream'); for (const [x, z, w, d] of [[0, -30, 90, 14], [0, 30, 90, 14], [-38, 0, 14, 46], [38, 0, 14, 46]]) { K.box(x, z, w, d, 0, 14, s); X.gable(x, z, w > d ? d : w, w > d ? w : d, 14, 6, K.slate, w > d ? PI / 2 : 0); }
      K.box(0, -30, 12, 12, 0, 36, s); X.spire(0, -30, 12, 36, 10, s); for (const a of [-1, 1]) for (const q of [-1, 1]) X.spire(a * 5.6, -30 + q * 5.6, 1.4, 36, 4, s); K.box(0, 0, 60, 44, 0, .3, X.c('lawn'));
    },
    sy_unsw(K) {   // 新南威尔士大学：主图书馆高楼和前面的大草坪
      const X = kit(K); K.box(0, -10, 34, 26, 0, 46, X.c('brick')); K.windows(0, -10, 32, 26, 3, 40, 8, 12); K.box(0, -10, 35, 27, 46, 1.4, K.white); K.box(0, 30, 70, 40, 0, .3, X.c('lawn')); K.box(-40, -10, 30, 20, 0, 14, K.glass);
    },
    sy_mq(K) {   // 麦考瑞大学：新图书馆的白色长方体，悬挑的上层与玻璃底层
      const X = kit(K); K.box(0, 0, 70, 40, 0, 6, K.glass); K.box(4, 0, 80, 44, 6, 16, K.white); X.ribs(80, 44, 6, 22, 16, X.c('steel'), 4, 0, .3); K.box(0, 40, 50, 24, 0, .3, X.c('water'));
    },
    sg_ntu(K) {   // 南洋理工大学“蜂巢”学习中心：八座圆鼓形“小笼屉”塔簇拥在一起
      const X = kit(K), w = X.c('tan'); for (const [x, z, r, h] of [[0, 0, 12, 34], [20, 8, 10, 30], [-18, 10, 10, 32], [10, -20, 10, 28], [-14, -18, 10, 30], [26, -14, 8, 22], [-30, -6, 8, 24], [2, 24, 9, 26]]) for (let k = 0; k < Math.floor(h / 4.4); k++) K.cyl(x, z, r * (1 + .1 * Math.sin(k * 1.2)), k * 4.4, 3.4, w, r * (1 + .1 * Math.sin(k * 1.2)), 16);
    },
    sg_nus(K) {   // 新加坡国立大学文化中心：白色大厅与弧形檐篷
      const X = kit(K); K.box(0, 0, 64, 40, 0, 16, K.white); K.windows(0, 0, 62, 40, 3, 11, 12, 2); K.box(0, 0, 76, 52, 16, 1.4, X.c('steel')); K.box(0, 0, 40, 26, 17.4, 8, K.glass); K.steps(0, 28, 44, 12, 5, 2.4);
    },
    sg_smu(K) {   // 新加坡管理大学：中央绿地两侧的玻璃墙教学楼
      K.box(-30, 0, 36, 60, 0, 18, K.glass); K.box(30, 0, 36, 60, 0, 18, K.glass); K.box(-30, 0, 38, 62, 18, 1, K.white); K.box(30, 0, 38, 62, 18, 1, K.white); for (let j = -2; j <= 2; j++) K.tree(0, j * 16, 5);
    },
    sz_szu(K) {   // 深圳大学科技楼：中间镂空的门形大楼
      const X = kit(K); for (const s of [-1, 1]) { K.box(s * 26, 0, 22, 30, 0, 60, K.glass); X.ribs(22, 30, 0, 60, 5, K.white, s * 26, 0, .5); } K.box(0, 0, 76, 30, 60, 14, K.white); K.windows(0, 0, 74, 30, 62, 10, 16, 2); K.box(0, 0, 76, 30, 0, 8, K.stone);
    },
    sz_sustech(K) {   // 南方科技大学琳恩图书馆：起伏的波形白色屋面
      const y = x => 16 + 4 * Math.sin(x / 14); K.box(0, 0, 78, 44, 0, 12, K.glass); for (let j = 0; j < 16; j++) { const a = -42 + j * 5.25, b = a + 5.25; K.B.quad([a, y(a), -26], [b, y(b), -26], [b, y(b), 26], [a, y(a), 26], K.white); }
    },
    sz_huawei(K) {   // 华为坂田基地：低矮的白色长楼与玻璃连廊
      const X = kit(K); for (const s of [-1, 1]) { K.box(0, s * 26, 92, 20, 0, 24, K.white); K.windows(0, s * 26, 90, 20, 3, 18, 18, 4); } K.box(0, 0, 18, 34, 6, 12, K.glass); K.box(0, 0, 60, 30, 0, .4, X.c('water'));
    },
    ld_ucl(K) {   // 伦敦大学学院威尔金斯楼：十根科林斯柱的大门廊与穹顶
      const X = kit(K), st = K.stone; K.box(0, 0, 90, 26, 0, 22, st); K.box(0, 0, 92, 28, 22, 1.2, K.white); K.steps(0, 24, 34, 12, 8, 6); X.colX(-14, 14, 18, 6, 14, 10, .7, K.white); X.gable(0, 15, 32, 10, 20, 6, K.white); K.cyl(0, 0, 10, 23, 8, st, 10, 16); X.colX(-7, 7, 10.2, 23, 8, 6, .35, K.white); K.dome(0, 0, 10, 10, 31, 6, X.c('lead')); K.cyl(0, 0, 1.6, 37, 3, st, 1.6, 8);
    },
    jnu(K) {   // 暨南大学：校园中轴上的礼堂，石砌门廊和红色大字
      const X = kit(K); K.box(0, 0, 60, 40, 0, 16, K.stone); K.windows(0, 0, 58, 40, 3, 11, 12, 2); K.box(0, 23, 26, 8, 0, 18, K.stone); X.colX(-10, 10, 27, 0, 16, 6, .7, K.white); K.box(0, 23, 28, 10, 18, 1.4, K.white); K.box(0, 27.8, 18, .3, 15, 2, X.c('red')); K.steps(0, 30, 30, 8, 4, 2);
    },
    hz_zju(K) {   // 浙江大学玉泉校区：图书馆前的主楼，苏式三段立面
      const X = kit(K); K.box(0, 0, 90, 26, 0, 20, X.c('tan')); K.windows(0, 0, 88, 26, 3, 14, 20, 3); K.box(0, 0, 26, 28, 0, 28, X.c('tan')); K.box(0, 0, 28, 30, 28, 1.2, K.white); K.taper(0, 0, 26, 28, 12, 12, 29.2, 7, K.slate);
    },
    hz_zjg(K) {   // 浙江大学紫金港校区：方形主图书馆，四周环水
      const X = kit(K); K.box(0, 0, 100, 100, 0, .3, X.c('water')); K.box(0, 0, 76, 76, 0, 24, K.glass); X.ribs(76, 76, 0, 24, 14, K.white, 0, 0, .5); K.box(0, 0, 80, 80, 24, 1.6, K.white); K.box(0, 0, 30, 30, 25.6, 8, K.cool);
    },
    wh_hust(K) {   // 华中科技大学：南一楼和楼前的主席像
      const X = kit(K); K.box(0, -8, 90, 22, 0, 22, K.stone); K.windows(0, -8, 88, 22, 3, 16, 22, 4); K.box(0, -8, 24, 24, 0, 28, K.stone); K.box(0, -8, 25, 25, 28, 1, K.white); K.box(0, 20, 7, 7, 0, 6, X.c('granite')); K.cyl(0, 20, 1.3, 6, 7, K.white, 1.3, 8, 1); K.sphere(0, 20, 14.2, 1, .9, 1, K.white);
    },
    pa_nanterre(K) {   // 巴黎楠泰尔大学：1960 年代的现代主义长板楼
      const X = kit(K); K.box(0, 0, 100, 18, 0, 34, K.concrete); X.ribs(100, 18, 0, 34, 24, K.white, 0, 0, .4); for (let y = 4; y < 34; y += 3.6) K.box(0, 0, 100.8, 18.8, y, .6, K.white); K.box(-30, 24, 26, 30, 0, 12, K.glass);
    },
    sh_tongji(K) {   // 同济大学大礼堂：装配式折板拱顶，1960 年代的大跨度结构
      const n = 14; K.box(0, 0, 56, 80, 0, 8, K.glass); for (let j = 0; j < n; j++) { const x0 = -28 + j * 4, x1 = x0 + 4, p = (x, z) => [x, 8 + 10 * (1 - Math.pow(z / 40, 2)) * (j % 2 ? 1 : .92), z]; for (let k = 0; k < 10; k++) { const z0 = -40 + k * 8, z1 = z0 + 8; K.B.quad(p(x0, z0), p(x1, z0), p(x1, z1), p(x0, z1), j % 2 ? K.white : K.concrete); } }
    },
    sh_ecnu(K) {   // 华东师范大学文史楼：红砖苏式对称主楼，中央高起
      const X = kit(K), b = X.c('brick'); K.box(0, 0, 96, 22, 0, 18, b); K.windows(0, 0, 94, 22, 3, 13, 24, 3); K.box(0, 2, 28, 26, 0, 28, b); K.box(0, 2, 30, 28, 28, 1, K.white); K.roof(0, 2, 32, 30, 29, 7, K.slate, .6); X.colX(-10, 10, 15.4, 0, 13, 6, .6, K.white);
    },
    bj_pku(K) {   // 北京大学：未名湖和十三层的博雅塔
      const X = kit(K); K.cyl(0, 10, 44, .3, .2, X.c('water'), 26, 32); const x = 32, z = -12; K.cyl(x, z, 6, 0, 3, K.stone, 6, 8); for (let j = 0; j < 13; j++) { const r = 5.2 - j * .24, y = 3 + j * 2.6; K.cyl(x, z, r, y, 2, X.c('tan'), r, 8); K.cyl(x, z, r + .8, y + 2, .6, K.slate, r + .8, 8); } K.rod([x, 37, z], [x, 41, z], .3, K.gold); K.box(-34, -24, 26, 16, 0, 9, K.red); K.roof(-34, -24, 32, 22, 9, 6, K.tile, 1);
    },
    bj_thu(K) {   // 清华大学：白色二校门（清华园牌坊）与穹顶大礼堂
      const X = kit(K), w = K.white; for (const s of [-1, 1]) K.box(s * 7.6, 26, 3.2, 3.2, 0, 12, w); K.box(0, 26, 19, 3.2, 12, 3.4, w); K.box(0, 26, 8, 3.2, 15.4, 2.6, w); X.gable(0, 26, 11, 3.6, 18, 2, w); K.box(0, -6, 40, 44, 0, 14, X.c('brick')); K.box(0, 16, 22, 6, 0, 14, X.c('brick')); X.colX(-9, 9, 20, 1.5, 11, 4, .7, w); X.gable(0, 18, 24, 8, 14, 4, w); K.cyl(0, -6, 11, 14, 4, X.c('brick'), 11, 16); K.dome(0, -6, 11.5, 11.5, 18, 7, X.c('copper'));
    },
    scut(K) {   // 华南理工大学：1930 年代的红墙绿瓦大楼，中式大屋顶
      K.box(0, 0, 70, 20, 0, 16, K.red); K.windows(0, 0, 68, 20, 3, 11, 16, 2); K.roof(0, 0, 76, 26, 16, 7, K.tile, 1.4); K.box(0, 0, 18, 22, 16, 5, K.red); K.roof(0, 0, 24, 28, 21, 7, K.tile, 1.4);
    },
    sysu(K) {   // 中山大学怀士堂：红砖小礼堂，正面方形钟塔
      const X = kit(K), b = X.c('brick'); K.box(0, -8, 30, 44, 0, 13, b); X.gable(0, -8, 30, 44, 13, 7, K.slate); K.box(0, 18, 12, 12, 0, 26, b); K.box(0, 18, 13, 13, 26, 1, K.white); K.taper(0, 18, 12, 12, 2, 2, 27, 8, K.slate); clock(K, 0, 24.2, 21, 2);
    },
    hk_hku(K) {   // 香港大学本部大楼：爱德华式红砖拱廊，中央钟楼和四角小塔
      const X = kit(K), b = X.c('brick'); K.box(0, 0, 80, 26, 0, 15, b); for (let f = 0; f < 2; f++) X.arches(0, 13.2, 74, 1.5 + f * 7, 3.4, 5.4, 12); K.box(0, 0, 82, 28, 15, 1, K.white); K.box(0, 2, 14, 14, 0, 30, b); K.box(0, 2, 15, 15, 30, 1, K.white); K.taper(0, 2, 13, 13, 3, 3, 31, 7, X.c('copper')); clock(K, 0, 9.2, 25, 2.4); for (const a of [-1, 1]) for (const q of [-1, 1]) { K.cyl(a * 38, q * 12, 3, 0, 20, b, 3, 8); K.octRoof(a * 38, q * 12, 3.6, 20, 3.4, X.c('copper'), 8); }
    },
    wh_whu(K) {   // 武汉大学老图书馆：八角重檐的绿琉璃大屋顶，石基红柱
      K.box(0, 0, 54, 34, 0, 12, K.stone); K.windows(0, 0, 52, 34, 3, 8, 12, 1); K.roof(0, 0, 62, 42, 12, 4, K.tile, 1); K.cyl(0, 0, 13, 15, 6, K.red, 13, 8); K.octRoof(0, 0, 18, 21, 5, K.tile, 8); K.cyl(0, 0, 8, 26, 4, K.red, 8, 8); K.octRoof(0, 0, 12, 30, 7, K.tile, 8); K.rod([0, 37, 0], [0, 41, 0], .4, K.gold);
    },
    tp_ntu(K) {   // 台湾大学：椰林大道尽头的总图书馆与傅钟
      const X = kit(K), t = X.c('tan'); K.box(0, -14, 76, 30, 0, 18, t); K.windows(0, -14, 74, 30, 3, 13, 16, 3); K.box(0, 3, 24, 8, 0, 20, t); X.colX(-9, 9, 7.6, 0, 18, 6, .6, K.white); K.box(0, 3, 26, 10, 20, 1, K.white); for (const q of [-1, 1]) for (let j = 0; j < 6; j++) { K.cyl(q * 12, 16 + j * 7, .3, 0, 11, K.wood, .3, 6); K.sphere(q * 12, 16 + j * 7, 11.6, 2.6, 1.2, 2.6, X.c('green')); } K.cyl(26, 18, .5, 0, 7, K.stone, .5, 8); K.box(26, 18, 2, 1, 7, 3, K.gold);
    },
    pa_ciu(K) {   // 巴黎国际大学城：国际之家，法国文艺复兴式城堡立面和石板高屋顶
      const lp = K.stone; K.box(0, 0, 76, 20, 0, 16, lp); K.windows(0, 0, 74, 20, 3, 11, 16, 2); K.taper(0, 0, 76, 20, 64, 8, 16, 8, K.slate); for (const s of [-1, 1]) { K.box(s * 34, 0, 14, 24, 0, 20, lp); K.taper(s * 34, 0, 14, 24, 2, 6, 20, 12, K.slate); } K.box(0, 2, 14, 24, 0, 22, lp); K.taper(0, 2, 14, 24, 2, 6, 22, 14, K.slate);
    },
    sh_fudan(K) {   // 复旦大学光华楼：142 米的双塔，顶部连在一起的“复”字形
      const X = kit(K), g = X.glass(142, 0xbcc6c0); for (const s of [-1, 1]) { K.box(s * 18, 0, 22, 30, 0, 130, g); X.ribs(22, 30, 0, 130, 5, K.white, s * 18, 0, .45); } K.box(0, 0, 70, 32, 130, 12, K.stone); K.box(0, 0, 72, 34, 142, 1, K.white); K.box(0, 0, 80, 44, 0, 14, K.stone); K.box(0, 0, 14, 30, 14, 116, K.cool);
    },
    sh_sjtu(K) {   // 上海交通大学（徐汇）：老图书馆的红砖立面与拱形大窗
      const X = kit(K), b = X.c('brick'); K.box(0, 0, 66, 26, 0, 14, b); K.box(0, 0, 68, 28, 14, 1, K.white); X.arches(0, 13.2, 58, 2, 4, 9, 9); K.box(0, 2, 22, 24, 0, 22, b); X.gable(0, 2, 24, 26, 22, 6, K.slate); X.arches(0, 14.2, 14, 4, 3.4, 13, 3); K.steps(0, 19, 26, 8, 5, 2);
    },
    ld_imperial(K) {   // 帝国理工学院女王塔：87 米高的意大利风钟楼，铜绿穹顶
      const X = kit(K), st = K.stone; K.box(0, 0, 13, 13, 0, 62, st); for (let y = 10; y < 62; y += 10) K.box(0, 0, 13.6, 13.6, y, .8, K.white); X.arches(0, 6.6, 7, 48, 2, 8, 3); K.box(0, 0, 15, 15, 62, 1.2, K.white); K.cyl(0, 0, 6, 63, 9, st, 6, 12); X.colX(-4, 4, 6.2, 63, 9, 4, .3, K.white); K.dome(0, 0, 6, 6, 72, 6.5, X.c('copper')); K.cyl(0, 0, 1.2, 78.5, 8, X.c('copper'), 1.2, 8, .2);
    },
    se_snu(K) {   // 首尔大学：正门是韩文「서울대」首字母拼成的钢构门，背后是行政楼
      const X = kit(K), st = X.c('steel'); K.box(-8, -6, 3, 3, 0, 14, st); K.rod([-8, 14, -6], [6, 22, -6], 1.4, st); K.rod([6, 22, -6], [14, 4, -6], 1.4, st); K.box(14, -6, 10, 3, 0, 4, st); K.box(0, 22, 56, 18, 0, 22, K.concrete); K.windows(0, 22, 54, 18, 2, 18, 14, 5); K.box(0, 22, 58, 20, 22, 1, K.white); K.box(0, -26, 60, 24, 0, .3, X.c('lawn'));
    },
  };
})(window.CM);
