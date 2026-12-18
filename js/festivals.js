'use strict';
// 节日装饰（v3.4）：按地图数据（D.festivals，节日编号列表）配置当地节日，节日期间城市里有对应的装饰与特效——只是画面，不影响模拟。
//   lantern 红灯笼：挂在市中心几条主干道两侧（白天是小红灯笼，夜里亮起一串暖红的光点）
//   fanous 彩色灯笼（斋月、燃灯会）：同上，颜色各异
//   lights 彩灯：主干道两侧一闪一闪的红、绿、金、白色小灯；tree 市中心一棵挂满灯的大圣诞树
//   fireworks 烟花：节日当晚（深色主题，或游戏时钟在傍晚以后）在离市中心最近的水边连续燃放
// 农历节日按平均朔望月推算（春节为雨水前最近的朔日，中秋为含秋分的月份的十五），斋月按伊斯兰历的平均年长推算，误差在一天以内，只用于装饰。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const DAY = 86400000, SYN = 29.530588861 * DAY, NM0 = Date.UTC(2000, 0, 6, 18, 14), CN = 8 * 3600000;
  const utc = function (y, m, d) { return Date.UTC(y, m - 1, d); };
  const ymdCN = function (ms) { const t = new Date(ms + CN); return utc(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
  const nmBefore = function (ms) { const k = Math.floor((ms - NM0) / SYN); let t = NM0 + k * SYN; if (ymdCN(t) > ymdCN(ms)) t -= SYN; return t; };
  // 节日日期规则：返回当年节日那一天（UTC 零点的毫秒）
  const RULE = {
    lunarNY: function (y) { return ymdCN(nmBefore(utc(y, 2, 19) + 12 * 3600000)); },               // 雨水（约 2 月 19 日）所在的月份的朔日
    lantern: function (y) { return RULE.lunarNY(y) + 14 * DAY; },
    midAutumn: function (y) { return ymdCN(nmBefore(utc(y, 9, 23) + 12 * 3600000)) + 14 * DAY; },   // 含秋分的月份的十五
    ramadan: function (y) { const L = 354.36707 * DAY, t0 = utc(2024, 3, 11); const n = Math.round((utc(y, 7, 1) - t0) / L); return t0 + n * L - (t0 + n * L) % DAY; },
    buddha: function (y) { return ymdCN(nmBefore(utc(y, 5, 21) + 12 * 3600000)) + 7 * DAY; },     // 佛诞：含小满的月份（四月）初八
    lastSatJuly: function (y) { let t = utc(y, 7, 31); while (new Date(t).getUTCDay() !== 6) t -= DAY; return t; },
    fixed: function (m, d) { return function (y) { return utc(y, m, d); }; },
  };
  // 节日目录：win 装饰持续的天数范围（相对节日当天），fw 放烟花的日子，deco 装饰
  const CAT = {
    spring: { name: '春节', date: RULE.lunarNY, win: [-2, 6], fw: [-1, 0], deco: ['lantern'], tip: '街上挂起了红灯笼，除夕和初一晚上放烟花' },
    lantern: { name: '元宵节', date: RULE.lantern, win: [-1, 1], fw: [0], deco: ['lantern'], tip: '灯笼亮到元宵，晚上有烟花' },
    midautumn: { name: '中秋节', date: RULE.midAutumn, win: [-2, 1], fw: [], deco: ['lantern'], tip: '月亮最圆的一晚，街边挂上了灯笼' },
    yeondeung: { name: '燃灯会', date: RULE.buddha, win: [-6, 1], fw: [], deco: ['fanous'], tip: '街上挂满了彩色的莲花灯' },
    guoqing: { name: '国庆节', date: RULE.fixed(10, 1), win: [0, 6], fw: [], deco: ['lantern'], tip: '主干道两侧挂起了红灯笼' },
    christmas: { name: '圣诞节', date: RULE.fixed(12, 25), win: [-7, 1], fw: [], deco: ['lights', 'tree'], tip: '市中心立起了圣诞树，街上挂满彩灯' },
    nye: { name: '跨年夜', date: RULE.fixed(12, 31), win: [0, 1], fw: [0, 1], deco: ['lights'], tip: '今晚跨年，水边会放烟花' },
    hanabi: { name: '花火大会', date: RULE.lastSatJuly, win: [0, 0], fw: [0], deco: [], tip: '今晚河边有花火大会' },
    bastille: { name: '法国国庆日', date: RULE.fixed(7, 14), win: [0, 0], fw: [0], deco: [], tip: '今晚有国庆烟花' },
    guyfawkes: { name: '篝火之夜', date: RULE.fixed(11, 5), win: [0, 0], fw: [0], deco: [], tip: '今晚到处放烟花' },
    july4: { name: '独立日', date: RULE.fixed(7, 4), win: [0, 0], fw: [0], deco: [], tip: '今晚水边有独立日烟花' },
    natday: { name: '国庆日', date: RULE.fixed(8, 9), win: [0, 0], fw: [0], deco: [], tip: '今晚海湾有国庆烟花' },
    cumhuriyet: { name: '共和国日', date: RULE.fixed(10, 29), win: [0, 0], fw: [0], deco: [], tip: '今晚海峡上空有共和国日烟花' },
    ramadan: { name: '斋月', date: RULE.ramadan, win: [0, 29], fw: [], deco: ['fanous'], tip: '街上挂起了彩色的斋月灯笼' },
    sanpietro: { name: '圣彼得与圣保禄节', date: RULE.fixed(6, 29), win: [0, 0], fw: [0], deco: [], tip: '城市主保圣人的节日，今晚河边放烟花' },   // 罗马（v3.6）：6 月 29 日，圣天使堡一带的「吉兰多拉」烟花
    canadaday: { name: '加拿大日', date: RULE.fixed(7, 1), win: [0, 0], fw: [0], deco: [], tip: '今晚湖边有加拿大日烟花' },   // 多伦多（v3.7）：7 月 1 日国庆，湖滨放烟花
  };
  const F = CM.Festivals = { CAT: CAT };
  // 当天在过的节日：[{ id, c, off（距节日当天的天数）, fw（今天放烟花） }]
  let actCache = null;
  F.active = function (g) {
    const D = CM.DATA, list = (D && D.festivals) || [], out = [];
    if (!g || !g.clock || g.tutorial || !list.length) return out;
    const today = utc(g.clock.y, g.clock.m, g.clock.d);
    if (actCache && actCache.g === g && actCache.day === today && actCache.list === list) return actCache.out;   // 每帧都会问：同一天直接用上次的结果
    actCache = { g: g, day: today, list: list, out: out };
    for (const id of list) {
      const c = CAT[id]; if (!c) continue;
      for (const y of [g.clock.y - 1, g.clock.y]) {
        const off = Math.round((today - c.date(y)) / DAY);
        if (off >= c.win[0] && off <= c.win[1]) { out.push({ id: id, c: c, off: off, y: y, fw: c.fw.indexOf(off) >= 0 }); break; }
      }
    }
    return out;
  };

  // ---------------- 三维装饰 ----------------
  const LANTERN = 0xe0352b, LIGHTS = [[1, 0.25, 0.2], [0.3, 1, 0.45], [1, 0.82, 0.3], [0.95, 0.95, 1], [0.4, 0.7, 1]], FANOUS = [[1, 0.75, 0.25], [0.9, 0.3, 0.6], [0.3, 0.8, 1], [0.5, 1, 0.4], [1, 0.45, 0.2]];
  const PT_VS = 'attribute vec3 color; attribute float alpha; attribute float psize; uniform float uPx, uTime; varying vec3 vC; varying float vA; void main(){ vC = color; float tw = 1.0; if (psize < 0.0) { float ph = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453); tw = 0.45 + 0.55 * step(0.5, fract(uTime * 0.7 + ph)); } vA = alpha * tw; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = abs(psize) * uPx; }';
  const PT_FS = 'varying vec3 vC; varying float vA; void main(){ float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.05, r); gl_FragColor = vec4(vC, a * a * vA); }';
  function Fest3D(V) {
    const T = V.T; this.V = V; this.T = T;
    this.group = new T.Group(); this.group.name = 'festivals'; V.scene.add(this.group);
    this.u = { uPx: { value: 1 }, uTime: { value: 0 } };
    this.mat = new T.ShaderMaterial({ uniforms: this.u, vertexShader: PT_VS, fragmentShader: PT_FS, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false });
    this.matN = this.mat.clone(); this.matN.blending = T.NormalBlending; this.matN.uniforms = this.u;
    this.lanMat = new T.MeshBasicMaterial({ color: LANTERN });
    this.key = ''; this.items = []; this.fw = null; this.bursts = []; this.spawnT = 0;
  }
  // 市中心：岗位最多的小区；主干道：中心 4 km 内的主要道路，每约 110 m 一盏，两侧交替
  Fest3D.prototype.layout = function (g) {
    const m = g.model, city = g.city; let cz = 0, bv = -1;
    for (let z = 0; z < m.Z; z++) if (m.zJobs[z] > bv) { bv = m.zJobs[z]; cz = z; }
    const cx = m.zCx[cz], cy = m.zCy[cz], R = 4000 / CFG.CELL_M, links = [];
    for (const L of (city.car && city.car.links) || []) {
      if (!L.pts || L.cls < 3 || L.bridge) continue;
      const b = L.bbox, mx = (b[0] + b[2]) / 2, my = (b[1] + b[3]) / 2, d = Math.hypot(mx - cx, my - cy);
      if (d < R) links.push([d, L]);
    }
    links.sort(function (a, b) { return a[0] - b[0]; });
    const pts = [], step = 110 / CFG.CELL_M, side = 14 / CFG.CELL_M;
    for (const e of links) {
      const p = e[1].pts; let acc = step * 0.5, k = 0;
      for (let i = 1; i < p.length && pts.length < 2400; i++) {
        const ax = p[i - 1][0], ay = p[i - 1][1], dx = p[i][0] - ax, dy = p[i][1] - ay, l = Math.hypot(dx, dy); if (l < 1e-6) continue;
        while (acc <= l) { const t = acc / l, s = (k++ & 1 ? 1 : -1) * side; const x = ax + dx * t - dy / l * s, y = ay + dy * t + dx / l * s; if (!city.waterAt(x, y)) pts.push(x, y); acc += step; }
        acc -= l;
      }
      if (pts.length >= 2400) break;
    }
    // 烟花：离市中心最近的几处水面（彼此相距 1.5 km 以上），没有水就在市中心
    const sites = [], W = city.W, H = city.H, rr = Math.round(9000 / CFG.CELL_M);
    const cand = [];
    for (let j = Math.max(1, Math.round(cy) - rr); j < Math.min(H - 1, Math.round(cy) + rr); j++) for (let i = Math.max(1, Math.round(cx) - rr); i < Math.min(W - 1, Math.round(cx) + rr); i++) {
      if (!city.waterAt(i + 0.5, j + 0.5) || city.waterDistAt(i + 0.5, j + 0.5) > -0.6) continue;
      cand.push([Math.hypot(i + 0.5 - cx, j + 0.5 - cy), i + 0.5, j + 0.5]);
    }
    cand.sort(function (a, b) { return a[0] - b[0]; });
    for (const c of cand) { if (sites.length >= 3) break; if (sites.every(function (s) { return Math.hypot(s[0] - c[1], s[1] - c[2]) > 1500 / CFG.CELL_M; })) sites.push([c[1], c[2]]); }
    if (!sites.length) sites.push([cx, cy]);
    return { cx: cx, cy: cy, pts: pts, sites: sites };
  };
  Fest3D.prototype.clearDeco = function () {
    for (const o of this.items) { this.group.remove(o); if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== this.mat && o.material !== this.matN && o.material !== this.lanMat) o.material.dispose(); }
    this.items = [];
  };
  Fest3D.prototype.points = function (pos, col, alpha, size, normal) {
    const T = this.T, geo = new T.BufferGeometry(), n = pos.length / 3;
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    geo.setAttribute('alpha', new T.Float32BufferAttribute(new Float32Array(n).fill(alpha), 1)); geo.setAttribute('psize', new T.Float32BufferAttribute(new Float32Array(n).fill(size), 1));
    const o = new T.Points(geo, normal ? this.matN : this.mat); o.frustumCulled = false; o.renderOrder = 8; o.userData.glow = true; this.group.add(o); this.items.push(o); return o;
  };
  Fest3D.prototype.build = function (g, act, night) {
    const T = this.T, Ly = this.lay || (this.lay = this.layout(g)), EXm = 2 / CFG.CELL_M, deco = new Set();
    for (const a of act) for (const d of a.c.deco) deco.add(d);
    this.clearDeco();
    const P = Ly.pts, n = P.length / 2;
    if (deco.has('lantern') || deco.has('fanous')) {
      const fan = !deco.has('lantern'), hgt = 7 * EXm;
      if (!fan) {   // 灯笼实体：红色小球（推近时看得见）
        const geo = new T.SphereGeometry(1, 8, 6), mesh = new T.InstancedMesh(geo, this.lanMat, n), o = new T.Object3D();
        for (let i = 0; i < n; i++) { o.position.set(P[2 * i], hgt, P[2 * i + 1]); o.scale.set(2.4 / CFG.CELL_M, 3.0 * EXm, 2.4 / CFG.CELL_M); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }
        mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; this.group.add(mesh); this.items.push(mesh);
      }
      if (night || fan) {   // 夜里的光点（斋月灯笼白天也亮着彩色）
        const pos = [], col = [];
        for (let i = 0; i < n; i++) { pos.push(P[2 * i], hgt, P[2 * i + 1]); const c = fan ? FANOUS[i % FANOUS.length] : [1, 0.32, 0.18]; col.push(c[0], c[1], c[2]); }
        this.points(pos, col, night ? 0.95 : 0.8, 7, !night);
      }
    }
    if (deco.has('lights')) {
      const pos = [], col = [];
      for (let i = 0; i < n; i++) { pos.push(P[2 * i], 5 * EXm, P[2 * i + 1]); const c = LIGHTS[i % LIGHTS.length]; col.push(c[0], c[1], c[2]); }
      this.points(pos, col, night ? 0.95 : 0.7, -5.5, !night);   // 负的大小：闪烁
    }
    if (deco.has('tree')) {   // 市中心的大圣诞树：深绿圆锥、金色星星与一圈圈彩灯
      const tH = 38 * EXm, tR = 13 / CFG.CELL_M, cone = new T.Mesh(new T.ConeGeometry(1, 1, 12), new T.MeshLambertMaterial({ color: 0x1f6b3a }));
      cone.position.set(Ly.cx, tH / 2, Ly.cy); cone.scale.set(tR, tH, tR); this.group.add(cone); this.items.push(cone);
      const pos = [], col = [];
      for (let k = 0; k < 90; k++) { const f = k / 90, a = k * 2.4, r = tR * (1 - f) * 1.02; pos.push(Ly.cx + Math.cos(a) * r, tH * f, Ly.cy + Math.sin(a) * r); const c = LIGHTS[k % LIGHTS.length]; col.push(c[0], c[1], c[2]); }
      pos.push(Ly.cx, tH * 1.04, Ly.cy); col.push(1, 0.85, 0.3);
      this.points(pos, col, 1, -6, !night);
    }
  };
  // 烟花：每处燃放点轮流升起，炸开成一圈火花，带重力与空气阻力下落、渐隐
  const FW_MAX = 1800;
  Fest3D.prototype.fireworks = function (R, on, night, dt, sites) {
    const T = this.T;
    if (!this.fw) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(new Float32Array(FW_MAX * 3), 3).setUsage(T.DynamicDrawUsage));
      geo.setAttribute('color', new T.BufferAttribute(new Float32Array(FW_MAX * 3), 3).setUsage(T.DynamicDrawUsage));
      geo.setAttribute('alpha', new T.BufferAttribute(new Float32Array(FW_MAX), 1).setUsage(T.DynamicDrawUsage));
      geo.setAttribute('psize', new T.BufferAttribute(new Float32Array(FW_MAX), 1).setUsage(T.DynamicDrawUsage));
      this.fw = new T.Points(geo, this.mat); this.fw.frustumCulled = false; this.fw.renderOrder = 9; this.group.add(this.fw);
    }
    this.fw.material = night ? this.mat : this.matN;
    const Ly = this.lay || (R.game && R.game.model && R.game.model.zJobs ? (this.lay = this.layout(R.game)) : null), EXm = 2 / CFG.CELL_M, M = CFG.CELL_M;
    const S = sites && sites.length ? sites : (Ly ? Ly.sites : null);   // 大型活动（v3.5）：在场馆上空燃放
    if (on && S) {
      this.spawnT -= dt;
      if (this.spawnT <= 0 && this.bursts.length < 9) {
        this.spawnT = 0.3 + Math.random() * 0.6;
        const s = S[Math.floor(Math.random() * S.length)], hue = Math.random(), c = new T.Color().setHSL(hue, 0.9, 0.62), c2 = new T.Color().setHSL((hue + 0.12) % 1, 0.85, 0.7);
        const n = 110 + Math.floor(Math.random() * 50), dirs = [];
        for (let k = 0; k < n; k++) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u); dirs.push([r * Math.cos(a), u, r * Math.sin(a), 0.75 + Math.random() * 0.4]); }
        this.bursts.push({ x: s[0] + (Math.random() - 0.5) * 300 / M, z: s[1] + (Math.random() - 0.5) * 300 / M, h: 300 + Math.random() * 160, t: 0, rise: 1.2 + Math.random() * 0.4, v: 380 + Math.random() * 160, c: c, c2: c2, dirs: dirs });
      }
    }
    const pos = this.fw.geometry.attributes.position.array, col = this.fw.geometry.attributes.color.array, al = this.fw.geometry.attributes.alpha.array, ps = this.fw.geometry.attributes.psize.array;
    let k = 0; const keep = [];
    for (const b of this.bursts) {
      b.t += dt; const life = 2.6;
      if (b.t < b.rise) {   // 上升的火光
        if (k < FW_MAX) { const f = b.t / b.rise, hh = b.h * (1 - (1 - f) * (1 - f)); pos[3 * k] = b.x; pos[3 * k + 1] = hh * EXm; pos[3 * k + 2] = b.z; col[3 * k] = 1; col[3 * k + 1] = 0.85; col[3 * k + 2] = 0.55; al[k] = 0.9; ps[k] = 4.5; k++; }
        keep.push(b); continue;
      }
      const t = b.t - b.rise; if (t > life) continue;
      keep.push(b);
      const drag = (1 - Math.exp(-1.6 * t)) / 1.6, fade = Math.max(0, 1 - t / life), fall = 9.8 * t * t * 2.2;
      for (const d of b.dirs) {
        if (k >= FW_MAX) break;
        const r = b.v * d[3] * drag;
        pos[3 * k] = b.x + d[0] * r / M; pos[3 * k + 1] = (b.h + d[1] * r - fall) * EXm; pos[3 * k + 2] = b.z + d[2] * r / M;
        const cc = t < 0.5 ? b.c2 : b.c; col[3 * k] = cc.r; col[3 * k + 1] = cc.g; col[3 * k + 2] = cc.b; al[k] = fade * fade * (night ? 1 : 0.85); ps[k] = (t < 0.25 ? 8.5 : 6.5) * (0.55 + 0.45 * fade); k++;
      }
    }
    this.bursts = keep;
    for (let i = k; i < FW_MAX; i++) al[i] = 0;
    const ga = this.fw.geometry.attributes; ga.position.needsUpdate = ga.color.needsUpdate = ga.alpha.needsUpdate = ga.psize.needsUpdate = true;
    this.fw.geometry.setDrawRange(0, Math.max(1, k));
    this.fw.visible = k > 0;
  };
  Fest3D.prototype.update = function (R, info) {
    const g = R.game; if (!g || !g.model || !g.model.zJobs) return;
    if (this.city !== g.city) { this.city = g.city; this.lay = null; this.key = ''; this.clearDeco(); this.bursts = []; }
    const act = F.active(g), night = !!R.th.night, key = act.map(function (a) { return a.id + a.y; }).join(',') + '|' + night;
    if (key !== this.key) {
      // 节日开始：提示一次（推进时间时不提示）
      const prev = this.key ? this.key.split('|')[0].split(',') : [];
      for (const a of act) if (prev.indexOf(a.id + a.y) < 0 && this.key && !g.jumping && CM.ui && CM.ui.toast) CM.ui.toast(a.c.name + '：' + a.c.tip, 'info');
      this.key = key;
      if (act.length) this.build(g, act, night); else this.clearDeco();
    }
    this.u.uPx.value = R.v3 && R.v3.pr ? R.v3.pr : 1; this.u.uTime.value = (R.time || 0) % 1000;
    const under = info.under || 0, show = under < 0.5 && R.tEase > 0.5;
    this.group.visible = show; this.group.scale.y = R.h3 || 0.5;
    // 灯串、灯笼与圣诞树的光点（v3.6 玩家反馈：白天和拉远看时满屏闪烁的彩色点像花屏）：只在傍晚到清晨（或深色主题）、
    // 推近到街区（每格约 36 像素以上）时显示；白天的红灯笼与圣诞树本身照常显示。烟花另算
    const tm = g.clock.minute, glow = (night || tm >= 17.5 * 60 || tm < 6.5 * 60) && (R.cam ? R.cam.zoom : 0) >= 36;
    for (const o of this.items) if (o.userData && o.userData.glow) o.visible = glow;
    const evFw = CM.SimPlan ? CM.SimPlan.fireworks(g) : null;   // 大型活动（v3.5，simplan.js）：开幕头三天与闭幕前两天的晚上
    const min = g.clock.minute, fwOn = show && (evFw && (night || min >= 18.5 * 60) || act.some(function (a) {
      if (!a.fw) return false;
      if (a.id === 'nye' && a.off === 1) return min < 60;   // 跨年：元旦凌晨一点前
      return night || min >= 18.5 * 60;                       // 深色主题（夜景）或傍晚以后
    }));
    const dt = Math.min(0.1, Math.max(0, (R.time || 0) - (this.lastT == null ? (R.time || 0) : this.lastT))); this.lastT = R.time || 0;
    if (fwOn || this.bursts.length) this.fireworks(R, fwOn, night, dt, evFw);
    else if (this.fw) this.fw.visible = false;
  };
  Fest3D.prototype.dispose = function () {
    this.clearDeco(); if (this.fw) { this.fw.geometry.dispose(); this.group.remove(this.fw); }
    this.mat.dispose(); this.matN.dispose(); this.lanMat.dispose(); this.group.removeFromParent();
  };
  F.Fest3D = Fest3D;
})(window.CM);
