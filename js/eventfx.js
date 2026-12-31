'use strict';
// 事件与冲击的画面表现（v3.7，只是画面，不影响模拟）：灾害、战争、工程事故的特色（D.traits）里写 viz，按游戏日期在三维地图上显示——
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
  // 事件列表比一次游戏长寿，不能让它通过覆盖度缓存一直持有已经退出的城市。
  const coverage = new WeakMap();
  const coverOf = function (city, e) {
    let cache = coverage.get(city);
    if (!cache) coverage.set(city, cache = new WeakMap());
    const old = cache.get(e);
    if (old) return old;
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
    const result = { cov, idx };
    cache.set(e, result);
    return result;
  };
  const hash = function (c, k) { return U.hash2 ? U.hash2(c, k, 71) : ((Math.sin(c * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1; };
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
  // 灾后、战后重建的塔吊（render.js 的 craneList 汇总）：范围里有楼的街区，按哈希挑几处
  FX.craneSites = function (g) {
    if (!g || !g.city || !g.clock) return [];
    const now = nowOf(g), city = g.city, out = [];
    for (const e of list(CM.DATA)) {
      if (!e.crane || !e.area) continue;
      const age = now - e.start, a = e.crane[0], b = e.crane[1];
      if (age < a || age > b) continue;
      const C = coverOf(city, e); let n = 0;
      const picks = C.idx.filter(function (c) { return C.cov[c] > 0.6 && city.bh && city.bh[c] > 0.02 && hash(c, 5) < 0.05; });
      for (const c of picks) { if (n >= 12) break; out.push({ c: c, fade: Math.max(0, Math.min(1, (age - a) / 1.5, (b - age) / 4)) }); n++; }
    }
    return out;
  };

  // ---------------- 三维 ----------------
  const GROUND_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  const GROUND_FS = [
    'uniform sampler2D uTex; uniform float uA, uNight; varying vec2 vUv;',
    'void main(){',
    '  vec4 e = texture2D(uTex, vUv);',
    // 颜色偏浅、透明度低（v3.7 用户反馈：深色太重影响观感）：水色淡蓝，尘土与焦土为浅灰褐
    '  float aF = e.r * 0.5, aS = e.g * 0.34;',
    '  if (aF + aS < 0.004) discard;',
    '  vec3 cF = mix(vec3(0.45, 0.66, 0.84), vec3(0.2, 0.34, 0.5), uNight), cS = mix(vec3(0.6, 0.56, 0.51), vec3(0.24, 0.22, 0.2), uNight);',
    '  vec3 c = mix(cS, cF, aF / (aF + aS));',
    '  gl_FragColor = vec4(c, (1.0 - (1.0 - aF) * (1.0 - aS)) * uA);',
    '}'].join('\n');
  const FENCE_MAX = 1600;
  function Fx3D(V) {
    const T = V.T; this.V = V; this.T = T;
    this.group = new T.Group(); this.group.name = 'eventfx'; V.scene.add(this.group);
    this.mask = null; this.maskKey = ''; this.city = null; this.fKey = '';
    this.uG = { uTex: { value: V.uEv.tex.value }, uA: { value: 1 }, uNight: { value: 0 } };
    this.groundMat = new T.ShaderMaterial({ uniforms: this.uG, vertexShader: GROUND_VS, fragmentShader: GROUND_FS, transparent: true, depthWrite: false, fog: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.ground = new T.Mesh(V.groundGeo, this.groundMat); this.ground.frustumCulled = false; this.ground.renderOrder = 1; this.ground.visible = false; this.ground.position.y = 0.002;
    V.scene.add(this.ground);
    // 施工围挡与警示牌：单位方块（底面在 y = 0）按实例缩放、着色
    const box = new T.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
    this.fenceMat = new T.MeshLambertMaterial({ color: 0xffffff });
    this.fence = new T.InstancedMesh(box, this.fenceMat, FENCE_MAX); this.fence.count = 0; this.fence.frustumCulled = false; this.fence.castShadow = false;
    this.group.add(this.fence);
  }
  Fx3D.prototype.releaseMask = function () {
    if (!this.mask) return;
    const V = this.V;
    V.uEv.on.value = 0;
    V.uEv.tex.value = this.uG.uTex.value = V.uEvBlank;
    V.uEv.size.value.set(1, 1);
    this.mask.dispose();
    this.mask = null;
    this.maskKey = '';
    this.hasGround = false;
    V.geoVer++;
  };
  // 事件遮罩：每格 RGBA = 水色、焦土色、楼宇变灰、窗灯熄灭（立面着色器与地面层共用）
  Fx3D.prototype.updateMask = function (city, act) {
    const T = this.T, V = this.V, W = city.W, H = city.H, N = W * H;
    // 没有灾害、停电等可见遮罩时，施工围挡单独绘制，不分配或上传整张城市贴图。
    let key = '';
    for (const a of act) {
      const v = a.v;
      if (v.flood || v.scorch || v.grey || v.dark) {
        key += a.e.id + ':' + Math.round((v.flood || 0) * 48) + ',' + Math.round((v.scorch || 0) * 48) + ',' + Math.round((v.grey || 0) * 48) + ',' + (v.dark || 0) + ';';
      }
    }
    if (!key) { this.releaseMask(); return false; }
    key = W + 'x' + H + '|' + key;
    if (key === this.maskKey) return this.hasGround;
    this.maskKey = key;
    if (!this.mask || this.mask.image.width !== W || this.mask.image.height !== H) {
      if (this.mask) this.mask.dispose();
      V.geoVer++;
      this.mask = new T.DataTexture(new Uint8Array(N * 4), W, H, T.RGBAFormat);
      this.mask.magFilter = T.LinearFilter; this.mask.minFilter = T.LinearFilter; this.mask.wrapS = this.mask.wrapT = T.ClampToEdgeWrapping; this.mask.generateMipmaps = false;
    }
    const px = this.mask.image.data, LF = city.landFrac, BH = city.bh; px.fill(0);
    let ground = false;
    for (const a of act) {
      const v = a.v, f = v.flood || 0, s = v.scorch || 0, gr = v.grey || 0, dk = v.dark || 0;
      if (!(f || s || gr || dk)) continue;
      if (f || s) ground = true;
      const C = coverOf(city, a.e), urban = !!a.e.K.urban;
      for (const c of C.idx) {
        const w = C.cov[c], land = LF ? Math.min(1, LF[c] * 1.4) : 1, o = c * 4, built = urban ? (BH ? Math.min(1, BH[c] / 6) : 1) : 1;
        if (f) px[o] = Math.max(px[o], Math.round(255 * f * w * land));
        if (s) px[o + 1] = Math.max(px[o + 1], Math.round(255 * s * w * land * built));
        if (gr) px[o + 2] = Math.max(px[o + 2], Math.round(255 * gr * w));
        if (dk) px[o + 3] = Math.max(px[o + 3], Math.round(255 * dk * w));
      }
    }
    this.mask.needsUpdate = true;
    V.uEv.tex.value = this.mask; V.uEv.size.value.set(W, H); V.uEv.on.value = 1;
    this.uG.uTex.value = this.mask;
    this.ground.scale.set(W, 1, H);
    this.hasGround = ground;
    return ground;
  };
  // 围挡：受损轨道两侧每约 40 m 一段（高架只在桥下一侧），受损车站与事故地点围一圈
  Fx3D.prototype.layoutFences = function (g, act) {
    const M = CM.Metro, net = g.net, city = g.city, T = this.T, mesh = this.fence, o = new T.Object3D(), col = new T.Color();
    const OR = 0xe9792c, WH = 0xf1efe8, YE = 0xf2c230, EXm = 2 / CFG.CELL_M;
    let n = 0;
    const put = function (x, y, ang, len, h, w, c) {
      if (n >= FENCE_MAX) return;
      o.position.set(x, 0, y); o.rotation.set(0, -ang, 0); o.scale.set(len, h * EXm, w); o.updateMatrix();
      mesh.setMatrixAt(n, o.matrix); col.setHex(c); mesh.setColorAt(n, col); n++;
    };
    const ring = function (x, y, r, k) {
      for (let i = 0; i < k; i++) { const a = i / k * Math.PI * 2, b = a + Math.PI / 2; put(x + Math.cos(a) * r, y + Math.sin(a) * r, b, 2 * Math.PI * r / k * 0.92, 2.4, 0.012, i & 1 ? WH : OR); }
    };
    for (const a of act) {
      const e = a.e;
      if (a.v.site && e.at) {
        ring(e.at.x, e.at.y, e.at.r, 16);
        put(e.at.x + e.at.r * 1.15, e.at.y, 0, 0.03, 4.5, 0.03, YE); put(e.at.x - e.at.r * 1.15, e.at.y + 0.04, 0, 0.03, 4.5, 0.03, YE);   // 警示牌
      }
      if (!a.v.repair || !e.repair || !net || !M) continue;
      const R = e.repair, startY = Math.floor(e.start / 12), startM = Math.floor(e.start % 12) + 1, built = function (s) { return !s.built || s.built[0] * 12 + s.built[1] - 1 <= startY * 12 + startM - 1; };
      const seen = new Set(), step = 40 / CFG.CELL_M, side = 14 / CFG.CELL_M, flen = 26 / CFG.CELL_M;
      for (const id in net.segments) {
        const s = net.segments[id]; if (R.types.indexOf(s.type) < 0 || !built(s)) continue;
        const cs = g.compiled?.segs?.get(id), k = cs?.coHost || id; if (seen.has(k)) continue; seen.add(k);
        const pts = cs?.railG?.pts || cs?.g?.pts || M.segGeom(net, s, city)?.pts || [];
        let acc = step / 2, kk = 0;
        for (let i = 1; i < pts.length; i++) {
          const ax = pts[i - 1][0], ay = pts[i - 1][1], dx = pts[i][0] - ax, dy = pts[i][1] - ay, l = Math.hypot(dx, dy); if (l < 1e-6) continue;
          const ang = Math.atan2(dy, dx), nx = -dy / l, ny = dx / l;
          while (acc <= l) {
            const x = ax + dx * acc / l, y = ay + dy * acc / l;
            if (inShapes(R.area, x, y)) {
              const sd = s.type === 'elevated' ? [kk & 1 ? 1 : -1] : [1, -1];
              for (const q of sd) put(x + nx * side * q, y + ny * side * q, ang, flen, 2.4, 0.012, kk & 1 ? WH : OR);
            }
            acc += step; kk++;
          }
          acc -= l;
        }
      }
      for (const id in net.stations) {
        const s = net.stations[id]; if (s.v || !built(s) || !inShapes(R.area, s.x, s.y)) continue;
        const lv = s.lv && M.stationLevels ? M.stationLevels(net, id) : [s.type];
        if (lv.some(function (t) { return R.types.indexOf(t) >= 0; })) ring(s.x, s.y, 0.42, 14);
      }
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return n;
  };
  Fx3D.prototype.update = function (R, info) {
    const g = R.game; if (!g || !g.city) return;
    if (this.city !== g.city) { this.city = g.city; this.maskKey = ''; this.fKey = ''; this.fence.count = 0; }
    const act = FX.active(g), under = info.under || 0, show = under < 0.5 && R.tEase > 0.5;
    const ground = this.updateMask(g.city, act);
    this.ground.visible = show && ground;
    this.uG.uNight.value = R.th && R.th.night ? 1 : 0;
    this.uG.uA.value = 1 - Math.min(1, under * 2);
    // 围挡：表现集合、线网规模或月份变化时重排
    const fa = act.filter(function (a) { return a.v.site || a.v.repair; });
    let fk = '';
    if (fa.length) { fk = fa.map(function (a) { return a.e.id; }).join(',') + '|' + g.netVersion + '|' + g.clock.y + '-' + g.clock.m; }
    if (fk !== this.fKey) { this.fKey = fk; if (fa.length) this.layoutFences(g, fa); else this.fence.count = 0; }
    this.group.visible = show && this.fence.count > 0 && (R.cam ? R.cam.zoom : 0) >= 10;
    this.group.scale.y = R.h3 || 0.5;
  };
  // 停电范围里（夜间）的地标模型：亮窗、灯带、发光点隐藏，泛光材质的自发光关掉；状态变化时才遍历
  Fx3D.prototype.darkAt = function (x, y) {
    const M = this.mask; if (!M || !this.V.uEv.on.value) return false;
    const W = M.image.width, H = M.image.height, i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i >= W || j >= H) return false;
    return M.image.data[(j * W + i) * 4 + 3] > 128;
  };
  Fx3D.prototype.applyDark = function (m, it, V) {
    const dark = this.darkAt(it.x, it.y);
    if (!!m.evDark === dark) return;
    m.evDark = dark;
    const lit = [V.matWin, V.matGlowLine, V.matGlowMesh], own = [m.ownMat].concat(m.ownedMaterials || []).filter(Boolean);
    m.group.traverse(function (o) {
      const mat = o.material; if (!mat || Array.isArray(mat)) return;
      // 共用材质（亮窗、灯带、发光点、地标脚下的加色光晕）：只切换显示
      if (lit.indexOf(mat) >= 0 || (mat.isPointsMaterial && mat.map === V.dotTex) || mat.blending === V.T.AdditiveBlending) o.visible = !dark;
    });
    for (const mat of own) {   // 本模型自己的材质：地标立面的夜窗（uDark）与泛光（自发光）关掉
      if (mat.userData.uDark) mat.userData.uDark.value = dark ? 1 : 0;
      if (!mat.emissive) continue;
      if (mat.userData.evEm == null) mat.userData.evEm = mat.emissiveIntensity;
      mat.emissiveIntensity = dark ? 0 : mat.userData.evEm;
    }
    V.geoVer++;
  };
  Fx3D.prototype.dispose = function () {
    this.group.removeFromParent(); this.ground.removeFromParent();
    this.fence.dispose(); this.fence.geometry.dispose(); this.fenceMat.dispose(); this.groundMat.dispose();
    this.releaseMask();
  };
  FX.Fx3D = Fx3D;
})(window.CM);
