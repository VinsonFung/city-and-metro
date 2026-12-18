'use strict';
// 机场航班（v3.4，只是画面）：运营中的跑道上，飞机轮流降落与起飞——远处淡入、沿 3° 下滑道进近、接地滑跑减速、转出跑道滑行到航站楼前淡出；
// 起飞的飞机在航站楼前淡入、滑行上跑道、加速抬头离地、爬升远去再淡出（玩家反馈：不要在跑道上凭空出现或消失）。
// 跑道与地面图同一规则（D.airport.runway：城内机场运营期间；D.runways：到开通年份、填海成陆以后，滑行道除外）。
// 跟随游戏时间（暂停时停住）；00:00–06:00 不再开始新的起降，进行中的一趟飞完。只在夜里亮灯（玩家反馈：白天不开灯）：
// 翼尖红绿航行灯、尾部白色频闪，进近与起飞时机头着陆灯亮
(function (CM) {
  const T = window.THREE; if (!T) return;
  const U = CM.U, CFG = CM.CFG;
  const CYCLE = 56, LAND = 23, TAKE = 25;   // 每条跑道一个循环（游戏推进时的画面秒数）：降落（含滑行到机位）、间隔、起飞（含从机位滑出）
  let glowTex = null;
  const softGlow = function () {
    if (glowTex) return glowTex;
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); glowTex = new T.CanvasTexture(c); glowTex.colorSpace = T.NoColorSpace; return glowTex;
  };
  // 飞机网格（夸大约 1.8 倍以便城市尺度下看得见）：机身、机翼、平尾、垂尾与发动机；x 向前，横向 z，竖向按楼宇的高度夸张（与城市模型同比例）
  const planeGeo = function () {
    const K = 1.8, H = 2 / CFG.CELL_M, M = 1 / CFG.CELL_M, pos = [], col = [], idx = [];
    const box = function (cx, cy, cz, lx, ly, lz, c) {
      const b = pos.length / 3, x0 = (cx - lx / 2) * K * M, x1 = (cx + lx / 2) * K * M, y0 = (cy - ly / 2) * K * H, y1 = (cy + ly / 2) * K * H, z0 = (cz - lz / 2) * K * M, z1 = (cz + lz / 2) * K * M;
      const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
      for (const p of v) { pos.push(p[0], p[1], p[2]); col.push(c[0], c[1], c[2]); }
      for (const f of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [3, 7, 6], [3, 6, 2], [1, 2, 6], [1, 6, 5], [0, 4, 7], [0, 7, 3]]) idx.push(b + f[0], b + f[1], b + f[2]);
    };
    const W = [0.95, 0.96, 0.98], G = [0.72, 0.76, 0.82], B = [0.2, 0.42, 0.75];
    box(0, 0, 0, 40, 4.2, 4.2, W);            // 机身
    box(19.5, -0.3, 0, 3, 3, 3.2, G);          // 机头
    box(-1, -0.6, 0, 7, 0.8, 35, G);           // 主翼
    box(-17, 0.3, 0, 4, 0.5, 13, G);           // 平尾
    box(-17, 4, 0, 6, 7, 0.7, B);              // 垂尾（航司蓝）
    for (const z of [-6.5, 6.5]) box(1.5, -2.3, z, 4.5, 2, 2, G);   // 发动机
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    return { geo: geo, K: K, M: M, H: H };
  };
  function Flights3D(V) {
    this.V = V; this.group = new T.Group(); this.group.name = 'flights'; V.scene.add(this.group);
    this.pg = planeGeo(); this.mat = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.lmat = new T.PointsMaterial({ size: 9, map: softGlow(), vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: false, fog: false });
    this.planes = []; this.t = 0; this.key = '';
  }
  // 运营中的跑道
  Flights3D.prototype.runways = function (g) {
    const D = CM.DATA || {}, city = g.city, yr = g.clock.y + (g.clock.m - 1) / 12, out = [];
    let rw = D.airport && D.airport.runway;
    const rx = D.airport && D.airport.runwayExt, rxr = rx && (D.reclaim || []).find(function (r) { return r.id === rx.reclaim; });
    if (rw && rxr && rxr.year > city.terrainYear) rw = [rw[0], rx.end];
    if (rw && city.lu.indexOf(CM.LU.AIRPORT) >= 0) out.push([rw[0], rw[1]]);
    for (const r of D.runways || []) {
      if (r.taxi || yr < r.from || city.waterAt((r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2)) continue;
      out.push([r.a, r.b]);
    }
    return out.filter(function (r) { return Math.hypot(r[1][0] - r[0][0], r[1][1] - r[0][1]) > 4; });
  };
  // 机位：离跑道最近的机场设施——有航站楼模型时停在航站楼与跑道之间（离航站楼约三分之一），没有时停在设施处；
  // 都没有时停在跑道中段一侧约 170 m 的陆地上
  Flights3D.prototype.standFor = function (R, g, r) {
    const city = g.city, yr = g.clock.y + (g.clock.m - 1) / 12, ax = r[0][0], ay = r[0][1], bx = r[1][0], by = r[1][1];
    let best = null, bd = 4;
    for (const f of CM.Fac ? CM.Fac.list(city) : []) { if (f.t !== 'air' || f.ext) continue; const d = U.distToSeg(f.x, f.y, ax, ay, bx, by); if (d < bd) { bd = d; best = f; } }
    const near = function (x, y) { const dx = bx - ax, dy = by - ay, t = U.clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1); return [ax + dx * t, ay + dy * t]; };
    if (best) {
      let tx = best.x, ty = best.y;
      try { const ms = (R.hubModels ? R.hubModels(city, yr) : []).filter(function (m) { return m.id === 'h' + best.id || m.id.indexOf('h' + best.id + '_') === 0; }); let md = Infinity; for (const m of ms) { const q = near(m.x, m.y), d = Math.hypot(q[0] - m.x, q[1] - m.y); if (d < md) { md = d; tx = m.x; ty = m.y; } } } catch (e) { /* 没有模型时停在设施处 */ }
      const q = near(tx, ty); return { x: tx + (q[0] - tx) * 0.35, y: ty + (q[1] - ty) * 0.35 };
    }
    const mx = (ax + bx) / 2, my = (ay + by) / 2, L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L, ny = (bx - ax) / L, o = 170 / CFG.CELL_M;
    return city.waterAt(mx + nx * o, my + ny * o) && !city.waterAt(mx - nx * o, my - ny * o) ? { x: mx - nx * o, y: my - ny * o } : { x: mx + nx * o, y: my + ny * o };
  };
  // 转角削圆（Chaikin 两遍）并按弧长取样
  const smoothPath = function (pts) {
    let p = pts;
    for (let it = 0; it < 2; it++) { const q = [p[0]]; for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } q.push(p[p.length - 1]); p = q; }
    const cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    return { pts: p, cum: cum, len: cum[cum.length - 1] || 1e-6 };
  };
  const along = function (P, d) {   // 路径上距起点 d 处的位置与朝向
    const c = P.cum, p = P.pts; d = U.clamp(d, 0, P.len);
    let i = 1; while (i < c.length - 1 && c[i] < d) i++;
    const a = p[i - 1], b = p[i], f = (d - c[i - 1]) / Math.max(1e-6, c[i] - c[i - 1]);
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]) };
  };
  const lerpAng = function (a, b, f) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * f; };
  Flights3D.prototype.sync = function (g, R) {
    const rws = this.runways(g), key = rws.map(function (r) { return r[0].join(',') + '>' + r[1].join(','); }).join(';');
    if (key === this.key) return;
    this.key = key;
    for (const p of this.planes) { this.group.remove(p.mesh); p.lights.geometry.dispose(); p.mat.dispose(); }
    this.planes = rws.map(function (r, k) {
      // 降落方向：让机位落在跑道后半段一侧（滑跑减速后正好转出），起飞反向从转出点滑上跑道
      const S = this.standFor(R, g, r);
      let a = r[0], b = r[1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let t = ((S.x - a[0]) * (b[0] - a[0]) + (S.y - a[1]) * (b[1] - a[1])) / (L * L);
      if (t < 0.5) { const tmp = a; a = b; b = tmp; t = 1 - t; }
      const te = U.clamp(t, 0.55, 0.88), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, E = [a[0] + ux * L * te, a[1] + uy * L * te];
      const side = Math.sign(ux * (S.y - E[1]) - uy * (S.x - E[0])) || 1, nx = -uy * side, ny = ux * side, dS = Math.hypot(S.x - E[0], S.y - E[1]), o = Math.min(0.5, dS * 0.45);
      const path = smoothPath([E, [E[0] + ux * o * 0.6 + nx * o, E[1] + uy * o * 0.6 + ny * o], [S.x, S.y]]);
      const mat = this.mat.clone(); mat.transparent = true;
      const mesh = new T.Mesh(this.pg.geo, mat); mesh.castShadow = false; mesh.frustumCulled = false;
      const M = this.pg.M * this.pg.K, H = this.pg.H * this.pg.K, lg = new T.BufferGeometry();
      // 灯：左翼尖红、右翼尖绿、尾部频闪白、机头着陆灯
      lg.setAttribute('position', new T.Float32BufferAttribute([-1 * M, 0, -17.5 * M, -1 * M, 0, 17.5 * M, -19 * M, 2 * H, 0, 21 * M, -0.5 * H, 0], 3));
      lg.setAttribute('color', new T.Float32BufferAttribute([1, 0.15, 0.1, 0.2, 1, 0.35, 1, 1, 1, 1, 0.95, 0.8], 3));
      const lights = new T.Points(lg, this.lmat); lights.frustumCulled = false; mesh.add(lights);
      mesh.rotation.order = 'YZX';
      this.group.add(mesh);
      return { mesh: mesh, lights: lights, mat: mat, a: a, b: b, te: te, path: path, off: (k * 0.37 % 1) * CYCLE, on: false, lastS: -1 };
    }, this);
  };
  // 航迹：s 为循环内的秒数；返回位置（格、米）、朝向、俯仰、着陆灯与不透明度，或 null（这段时间没有飞机）
  const ease = function (f) { return f * f * (3 - 2 * f); };
  const track = function (p, s) {
    const ax = p.a[0], ay = p.a[1], dx = p.b[0] - ax, dy = p.b[1] - ay, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
    const far = 9000 / CFG.CELL_M, yaw = Math.atan2(-uy, ux), yawBack = Math.atan2(uy, -ux), dE = L * p.te, P = p.path;
    if (s < LAND) {
      const tA = 11, tR = 16.5;
      if (s < tA) {   // 进近：从跑道头外 9 km、约 470 m 高沿 3° 下滑道下降，头两秒淡入
        const f = s / tA, d = -far * (1 - f) + L * 0.12 * f, alt = Math.max(0, (L * 0.12 - d) * CFG.CELL_M * Math.tan(3 * Math.PI / 180));
        return { x: ax + ux * d, y: ay + uy * d, h: alt, yaw: yaw, pitch: 0.03, lights: 1, fade: U.clamp(s / 2, 0, 1) };
      }
      if (s < tR) {   // 接地滑跑，减速到转出点
        const f = (s - tA) / (tR - tA), e = 1 - (1 - f) * (1 - f), d = L * 0.12 + (dE - L * 0.12) * e;
        return { x: ax + ux * d, y: ay + uy * d, h: 0, yaw: yaw, pitch: 0, lights: f < 0.5 ? 1 : 0, fade: 1 };
      }
      const f = (s - tR) / (LAND - tR), q = along(P, P.len * ease(f));   // 转出跑道滑行到机位，最后一秒半淡出
      return { x: q.x, y: q.y, h: 0, yaw: lerpAng(yaw, q.yaw, U.clamp(f * 4, 0, 1)), pitch: 0, lights: 0, fade: U.clamp((LAND - s) / 1.5, 0, 1) };
    }
    const s2 = s - (CYCLE - TAKE);
    if (s2 >= 0 && s2 < TAKE) {
      const tT = 7, tL = 8.2, tR = 15.5;
      if (s2 < tT) {   // 机位淡入，滑行到跑道
        const f = s2 / tT, q = along(P, P.len * (1 - ease(f)));
        return { x: q.x, y: q.y, h: 0, yaw: q.yaw + Math.PI, pitch: 0, lights: 0, fade: U.clamp(s2 / 1.5, 0, 1) };
      }
      const E0 = along(P, 0);
      if (s2 < tL) { const f = (s2 - tT) / (tL - tT); return { x: E0.x, y: E0.y, h: 0, yaw: lerpAng(E0.yaw + Math.PI, yawBack, ease(f)), pitch: 0, lights: 1, fade: 1 }; }   // 对准跑道
      const lift = dE * 0.6;   // 反向起飞：从转出点朝跑道起点方向加速，滑跑约六成离地，8° 爬升远去，最后三秒淡出
      if (s2 < tR) { const f = (s2 - tL) / (tR - tL), d = lift * f * f; return { x: E0.x - ux * d, y: E0.y - uy * d, h: 0, yaw: yawBack, pitch: f > 0.85 ? 0.12 : 0, lights: 1, fade: 1 }; }
      const f = (s2 - tR) / (TAKE - tR), d = lift + (far + dE * 0.4) * f, alt = (d - lift) * CFG.CELL_M * Math.tan(8 * Math.PI / 180);
      return { x: E0.x - ux * d, y: E0.y - uy * d, h: alt, yaw: yawBack, pitch: 0.14, lights: f < 0.4 ? 1 : 0, fade: U.clamp((TAKE - s2) / 3, 0, 1) };
    }
    return null;
  };
  Flights3D.prototype.update = function (R, info) {
    const g = R.game; if (!g || !g.city) return;
    if (this.city !== g.city) { this.city = g.city; this.key = ''; }
    if (!this._chk || R.frame - this._chk > 120) { this._chk = R.frame; this.sync(g, R); }   // 跑道约每两秒核对一次（开通、关闭机场）
    const on = (info.under || 0) < 0.5 && R.tEase > 0.5 && this.planes.length && R.agentsOn !== false;
    this.group.visible = !!on; if (!on) return;
    const dt = Math.min(0.1, Math.max(0, (R.time || 0) - (this.lastT == null ? (R.time || 0) : this.lastT))); this.lastT = R.time || 0;
    if (g.speed > 0) this.t += dt;
    const night = !!R.th.night, open = g.clock.minute >= 360, EXm = 2 / CFG.CELL_M, zk = U.clamp(30 / Math.max(1, R.cam.zoom), 0.7, 2.4);   // 拉远时放大（与列车一样），推近接近真实尺寸
    this.group.scale.y = R.h3 || 0.5;
    this.lmat.size = (night ? 10 : 7) * (this.V.pr || 1);
    for (const p of this.planes) {
      // 每趟循环开始时决定这一趟飞不飞（凌晨不开始新的一趟，进行中的飞完）；刚载入时跳过正在进行的降落或起飞，不在半路冒出来
      const s = (this.t + p.off) % CYCLE, ph = s < LAND ? 'L' : s >= CYCLE - TAKE ? 'T' : 'G';
      if (p.lastS < 0) { p.on = open; p.wait = ph === 'G' ? null : ph; } else if (s < p.lastS) { p.on = open; p.wait = null; }   // 刚载入时正在进行的那一段跳过
      if (p.wait && ph !== p.wait) p.wait = null;
      p.lastS = s;
      const st = p.on && !p.wait ? track(p, s) : null;
      p.mesh.visible = !!st && st.fade > 0.001; if (!p.mesh.visible) continue;
      p.mesh.position.set(st.x, st.h * EXm + 0.012, st.y);
      p.mesh.rotation.set(0, st.yaw, st.pitch);
      // 淡入淡出：机身不透明度，灯（叠加混合）按同样比例变暗
      const fd = st.fade == null ? 1 : st.fade; p.mat.opacity = fd; p.mat.depthWrite = fd > 0.99;
      // 灯：只在夜里亮（频闪按时间闪），白天不开
      p.lights.visible = night;
      if (night) {
        const c = p.lights.geometry.attributes.color, strobe = (this.t * 1.3 % 1) < 0.12 ? 1 : 0.05, land = st.lights ? 1 : 0;
        c.setXYZ(0, fd, 0.15 * fd, 0.1 * fd); c.setXYZ(1, 0.2 * fd, fd, 0.35 * fd); c.setXYZ(2, strobe * fd, strobe * fd, strobe * fd); c.setXYZ(3, land * fd, land * 0.95 * fd, land * 0.8 * fd);
        c.needsUpdate = true;
      }
      p.mesh.scale.setScalar(zk);
    }
  };
  Flights3D.prototype.dispose = function () {
    for (const p of this.planes) { p.lights.geometry.dispose(); p.mat.dispose(); }
    this.pg.geo.dispose(); this.mat.dispose(); this.lmat.dispose(); this.group.removeFromParent();
  };
  CM.Flights3D = Flights3D;
})(window.CM);
