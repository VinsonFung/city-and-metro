'use strict';
// 地铁实体模型（v3.2）：把线网画成真实的结构——高架桥梁（按年代：砖石拱墩、混凝土 T 梁、箱梁、白色流线梁）与桥墩，
// 梁侧边梁为线路色；地面线的道床、护栏；接触网；地下线的 U 形敞口段与隧道洞口；车站模型（与 render.js 的站台模型同一套，
// 在这里画成参与遮挡的网格）；地下视图中为半透明的隧道与站体。草案改动的部分显示为半透明蓝图，新建的区段通车时沿线升起。
// 远看仍以 view3d.js 的彩色线路符号为主；推近时（缩放约 70 → 150，sF）彩带收窄到桥面上、列车回到接近真实的尺寸。
// 几何按区段、车站缓存（签名），按 8×8 格分块合并；线网变化时只重建变了的块，新块建好前沿用旧块（不闪烁）。
// 坐标：x 向东、z 向南（格），高度与轨道相同（CFG.metro.height 的单位，1 米 = MH），组的竖向缩放为 R.h3。
// 只改画面：不参与拾取、模拟与存档。设置「地铁实体模型」（stationModels）可关闭。
(function (CM) {
  const T = window.THREE; if (!T) return;
  const U = CM.U, CFG = CM.CFG;
  const MW = 1 / CFG.CELL_M, MH = 2 / CFG.CELL_M;   // 米 → 水平（格）、竖向（轨道高度单位，与 render.js 的 EX 相同）
  const TILE = 8, FLAT = 0.004, TROUGH = -0.06, BUDGET_MS = 5, GROW_S = 1.7;
  // 站台半长和制式由 Metro.platHalfOf 统一换算。
  // 高架结构的年代样式（米）：top 桥面宽、bot 梁底宽、depth 梁高、fascia 边梁（线路色）高、span 跨度、pier [顺桥向, 横桥向]、cap [盖梁宽, 高]
  const STY = {
    early: { top: 10, bot: 10, depth: 3.4, fascia: 0.7, span: 15, pier: [4.5, 10], cap: null, mat: 'brick', mast: false },
    classic: { top: 10, bot: 7.4, depth: 1.8, fascia: 0.7, span: 24, pier: [1.8, 2.4], cap: [8.6, 1.4], mat: 'conc', mast: false },
    modern: { top: 10.4, bot: 5.4, depth: 2.2, fascia: 0.8, span: 30, pier: [2.2, 1.8], cap: [7.8, 1.9], mat: 'conc', mast: true },
    current: { top: 10.4, bot: 5, depth: 2.2, fascia: 0.9, span: 30, pier: [2, 2], cap: [7.2, 2], mat: 'conc', mast: true },
    future: { top: 10.8, bot: 3.6, depth: 2, fascia: 1, span: 36, pier: [2.4, 2.4], cap: null, mat: 'white', mast: true },
  };
  function palette(N) {
    // pad 胶轮走行面、guide 导向轨与地面供电轨、rail 钢轨、grass 草坪轨道、pave 铺面轨道、curb 路缘、wire 接触线（v3.6 按制式的轨道）
    return N ? { conc: [118, 124, 134], brick: [124, 88, 74], white: [176, 184, 196], ballast: [84, 80, 76], track: [50, 50, 56], fence: [100, 108, 114], mast: [116, 122, 130], floor: [70, 74, 82], mouth: [20, 22, 28], pad: [126, 130, 136], guide: [92, 96, 104], rail: [66, 68, 74], grass: [58, 82, 56], pave: [90, 92, 98], curb: [110, 112, 118], wire: [52, 54, 58] }
      : { conc: [208, 210, 212], brick: [168, 112, 86], white: [242, 244, 247], ballast: [166, 156, 142], track: [100, 96, 94], fence: [150, 162, 158], mast: [168, 174, 182], floor: [146, 148, 154], mouth: [44, 48, 56], pad: [198, 200, 202], guide: [140, 144, 150], rail: [92, 94, 100], grass: [126, 166, 102], pave: [178, 178, 174], curb: [200, 200, 196], wire: [70, 72, 76] };
  }
  const shade = function (c, k) { return [c[0] * k, c[1] * k, c[2] * k]; };
  const mixc = function (a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length.toString(36); }
  const tileKey = function (x, z) { return Math.floor(x / TILE) + ',' + Math.floor(z / TILE); };

  // 三角形缓冲：位置、颜色与沿线进度（gr，通车升起动画用）
  function Buf() { this.p = []; this.c = []; this.g = []; this.al = 0; }
  Buf.prototype.v = function (x, y, z, col) { this.p.push(x, y, z); this.c.push(col[0] / 255, col[1] / 255, col[2] / 255); this.g.push(this.al); if (this.uv) this.uv.push(0, 0); };
  Buf.prototype.tri = function (a, b, c, col) { this.v(a[0], a[1], a[2], col); this.v(b[0], b[1], b[2], col); this.v(c[0], c[1], c[2], col); };
  Buf.prototype.quad = function (a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); };
  // 竖直棱柱：底面多边形 q（[x, z]，格）、高度 y0..y1；top 缺省时顶面与侧面同色
  Buf.prototype.prism = function (q, y0, y1, wall, top) {
    const n = q.length;
    for (let i = 0; i < n; i++) { const a = q[i], b = q[(i + 1) % n]; this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], wall); }
    const tc = top || wall;
    for (let i = 1; i + 1 < n; i++) this.tri([q[0][0], y1, q[0][1]], [q[i][0], y1, q[i][1]], [q[i + 1][0], y1, q[i + 1][1]], tc);
  };
  // 有朝向的盒子：中心 (x, z)，顺向 (ca, sa)，横向为 (−sa, ca)；顺向半长 hl、横向半宽 hw（格）
  Buf.prototype.box = function (x, z, ca, sa, hl, hw, y0, y1, wall, top) {
    this.prism([[x - ca * hl + sa * hw, z - sa * hl - ca * hw], [x + ca * hl + sa * hw, z + sa * hl - ca * hw], [x + ca * hl - sa * hw, z + sa * hl + ca * hw], [x - ca * hl - sa * hw, z - sa * hl + ca * hw]], y0, y1, wall, top);
  };
  Buf.prototype.out = function () {
    return this.p.length ? { p: new Float32Array(this.p), c: new Float32Array(this.c), g: new Float32Array(this.g), uv: this.uv && new Float32Array(this.uv) } : null;
  };
  // 每条道床一条连续带。横向坐标与里程都以米计，枕木密度不依赖折线的顶点数。
  function railBed(B, F, i0, i1, yOf, offset, col) {
    if (!B.uv) B.uv = new Array(B.g.length * 2).fill(0);
    const v = (i, side) => {
      const f = F[i], lat = (offset(i) + side) * MW;
      B.al = f.al;
      B.v(f.x + f.nx * lat, yOf(i), f.z + f.nz * lat, col);
      B.uv[B.uv.length - 2] = side;
      B.uv[B.uv.length - 1] = f.d / MW + 2;
    };
    for (let i = i0; i < i1; i++) {
      v(i, -1.22); v(i, 1.22); v(i + 1, 1.22);
      v(i, -1.22); v(i + 1, 1.22); v(i + 1, -1.22);
    }
  }
  function railMaterial(mat, detail) {
    mat.defaultAttributeValues = { uv: [0, 0] };
    mat.customProgramCacheKey = () => 'cm-track-bed-1';
    mat.onBeforeCompile = sh => {
      sh.uniforms.uRail = detail;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRail;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRail = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRail;uniform float uRail;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (vRail.y > 1.0 && uRail > 0.0) {
            vec2 w = max(vec2(.005), fwidth(vRail));
            float tie = abs(fract(vRail.y / .64) - .5) * .64;
            float sleepers = (1.0 - smoothstep(.05, .16 + w.y * .45, tie)) * (1.0 - smoothstep(.14,.43,w.y));
            float x = abs(abs(vRail.x) - .72);
            float steel = 1.0 - smoothstep(.04, .105 + .45 * w.x, x);
            vec3 bed = diffuseColor.rgb * (.65 + sleepers * .58);
            vec3 highlight = vec3(.81,.84,.87) * (.76 + .24 * step(0.0,abs(vRail.x)-.72));
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(bed,highlight,steel), uRail * (1.0-smoothstep(.55,1.45,w.x)));
          }`);
    };
  }
  // 沿折线扫掠截面：prof(i) 返回截面点 [横向（格）, 高度]，edges 为 [起点, 终点, 颜色]；skip(i) 为真时不画 i−1 → i 这一段
  function sweep(B, F, i0, i1, prof, edges, skip) {
    let prev = null;
    for (let i = i0; i <= i1; i++) {
      const f = F[i], pr = prof(i), cur = new Array(pr.length);
      for (let k = 0; k < pr.length; k++) cur[k] = [f.x + f.nx * pr[k][0], pr[k][1], f.z + f.nz * pr[k][0]];
      B.al = f.al;
      if (prev && !(skip && skip(i))) for (const e of edges) B.quad(prev[e[0]], prev[e[1]], cur[e[1]], cur[e[0]], e[2]);
      prev = cur;
    }
  }
  // 车站站台范围（沿线距离，格）：其中不放桥墩、接触网与护栏，由车站模型接替
  function stZone(net, id, fo, lid) {
    const s = net.stations[id];
    return !s || s.v || CM.Metro.platType(s, lid) === 'underground' ? 0 : CM.Metro.platHalfOf(s, fo, lid) * 1.02;
  }
  function mergeOf(list, key) {
    let n = 0, m = 0; for (const r of list) { const d = r && r[key]; if (d) { n += d.p.length; m += d.g.length; } }
    if (!n) return null;
    const p = new Float32Array(n), c = new Float32Array(n), g = new Float32Array(m);
    const uv = list.some(r => r && r[key] && r[key].uv) ? new Float32Array(m * 2) : null;
    let o = 0, og = 0;
    for (const r of list) {
      const d = r && r[key]; if (!d) continue;
      p.set(d.p, o); c.set(d.c, o); g.set(d.g, og);
      if (d.uv) uv.set(d.uv, og * 2);
      o += d.p.length; og += d.g.length;
    }
    return { p, c, g, uv };
  }
  // 主体与近景细节合成一份（蓝图、升起动画用）
  function flat(list) { const out = []; for (const r of list) if (r) { if (r.m) out.push({ m: r.m }); if (r.d) out.push({ m: r.d }); } return out; }
  function meshOf(d, mat, grow) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(d.p, 3)); geo.setAttribute('color', new T.BufferAttribute(d.c, 3));
    if (d.uv) geo.setAttribute('uv', new T.BufferAttribute(d.uv, 2));
    if (grow) geo.setAttribute('gr', new T.BufferAttribute(d.g, 1));
    geo.computeVertexNormals(); geo.computeBoundingSphere();
    return new T.Mesh(geo, mat);
  }

  function Metro3D(V) {
    this.V = V; this.group = new T.Group(); this.group.name = 'metro-3d'; V.scene.add(this.group);
    this.ugroup = null; this.tiles = new Map(); this.recs = new Map(); this.sF = 0; this.on = false;
    this.C = null; this.env = ''; this.base = null; this.baseIds = null; this.draftMesh = null; this.growMesh = null; this.growItems = null;
  }
  Metro3D.prototype.mats = function () {
    if (this.matS) return;
    this.matS = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide });
    this.matBlue = new T.MeshLambertMaterial({ color: 0x8cc4ff, transparent: true, opacity: 0.5, depthWrite: false, flatShading: true, side: T.DoubleSide });
    this.matUnder = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.38, depthWrite: false, flatShading: true, side: T.DoubleSide });
    // 地下车站的楼板、站台、楼梯与屏蔽门（v3.4）：近乎不透明，参与前后遮挡，透过半透明的站体外壳看得见
    this.matUnderSolid = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.92, flatShading: true, side: T.DoubleSide });
    this.matRail = this.matS.clone();
    this.railDetail = { value: 0 };
    railMaterial(this.matRail, this.railDetail);
    railMaterial(this.matUnderSolid, this.railDetail);
    this.uProg = { value: 1 };
    // 通车升起：顶点高度按「沿线进度 gr」与动画进度逐段抬起，尚未升起的部分不画
    this.matGrow = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide });
    this.matGrow.onBeforeCompile = (sh) => {
      sh.uniforms.uProg = this.uProg;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float gr;\nuniform float uProg;\nvarying float vGrow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrow = smoothstep(gr - 0.1, gr + 0.02, uProg);\ntransformed.y *= vGrow;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGrow;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vGrow < 0.02) discard;');
    };
    this.matGrow.customProgramCacheKey = function () { return 'cm-metro-grow-1'; };
    for (const m of [this.matS, this.matRail, this.matUnderSolid]) this.V.sight.patch(m);
  };
  // 近景程度：0 为地图符号（彩带为主），1 为实体结构（彩带收窄到桥面上、列车接近真实尺寸）
  Metro3D.prototype.factor = function (R) { return this.on ? U.smooth(U.clamp((R.cam.zoom - 70) / 80, 0, 1)) : 0; };

  // 远景站台直接放入线路所在的三维场景。复用长方体与球体，保留透视、厚度和深度遮挡；
  // 进入实体视距时仅给选中的站台加两侧灯带，避免盖住车厢与上下客。
  Metro3D.prototype.platformMarkers = function (R, info) {
    const items = R._hub3D, V = this.V;
    if (!items || !items.length) { if (this.markers) this.markers.visible = false; return; }
    if (!this.markers) {
      this.markers = new T.Group();
      this.markers.name = 'interchange-volumes';
      this.markerObj = new T.Object3D(); this.markerColor = new T.Color();
    }
    const group = this.markers, parent = info.under > .01 && V.actors ? V.actors.underScene() : V.scene;
    if (group.parent !== parent) parent.add(group);
    group.visible = true;
    if (!this.strips || this.dots.instanceMatrix.count < items.length) {
      const cap = Math.max(16, T.MathUtils.ceilPowerOfTwo(items.length));
      const pool = (prev, shape, count, opacity, order) => {
        if (prev) { prev.removeFromParent(); prev.dispose(); }
        const geo = prev ? prev.geometry : shape();
        const mat = prev ? prev.material : new T.MeshLambertMaterial({ transparent: true, opacity });
        const mesh = new T.InstancedMesh(geo, mat, count);
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        mesh.frustumCulled = false; mesh.renderOrder = order; group.add(mesh);
        return mesh;
      };
      this.strips = pool(this.strips, () => new T.BoxGeometry(), cap * 8, .78, 5);
      this.dots = pool(this.dots, () => new T.SphereGeometry(.5, 10, 7), cap, .97, 6);
    }
    const obj = this.markerObj, color = this.markerColor, strips = this.strips, dots = this.dots;
    strips.count = dots.count = 0;
    for (const p of items) {
      const base = p.h * R.h3, thick = Math.max(2.2 * MW, 2 / p.scale);
      obj.rotation.y = -p.a;
      const put = (mesh, off, h, len, height, width, col) => {
        obj.position.set(p.x - p.sa * off, h, p.y + p.ca * off);
        obj.scale.set(len, height, width); obj.updateMatrix();
        mesh.setMatrixAt(mesh.count, obj.matrix);
        color.setRGB(col[0] / 255, col[1] / 255, col[2] / 255);
        mesh.setColorAt(mesh.count++, color.multiplyScalar(.45 + .55 * p.fade));
      };
      const white = [255, 255, 255], top = base + thick + .003;
      if (!p.detailed) {
        const w = p.width / p.colors.length;
        // 地面视角下的地下站只保留两条窄边梁，中央留空，避免压住街道和出入口。
        if (p.pairLayout) {
          // 双岛的线路色条按轨位排列。地面看地下站时仅描四条轨迹。
          const ly = p.pairLayout, k = p.width / (2 * ly.out);
          for (const sign of [-1, 1]) {
            if (!p.outline) {
              const [x, hw] = ly.plats[sign < 0 ? 0 : 1];
              put(strips, x * k, top - thick / 2, p.len, thick, 2 * hw * k, white);
            }
            const band = p.outline ? Math.min(ly.E * k, 1.6 / p.scale) : 1.65 * ly.E * k;
            put(strips, sign * ly.tk * k, top - thick / 2, p.len, thick, band, p.colors[0]);
            put(strips, sign * ly.inner * k, top - thick / 2, p.len, thick, band, p.colors[1]||p.colors[0]);
          }
        } else if (p.outline) {
          const beam = Math.max(.7 * MW, 1.6 / p.scale);
          for (const sign of [-1, 1]) {
            put(strips, sign * (p.width - beam) * .5, top - thick / 2, p.len, thick, beam, p.colors[sign < 0 ? 0 : p.colors.length - 1]);
          }
        } else for (let j = 0; j < p.colors.length; j++) {
          put(strips, (j - (p.colors.length - 1) * .5) * w, top - thick / 2, p.len, thick, w, p.colors[j]);
        }
        const d = Math.max(1.6 * MW, (p.hot ? 6 : 4.8) / p.scale);
        put(dots, 0, top, d, d, d, white);
      }
      if (p.hot) for (const sign of [-1, 1]) {
        const w = Math.max(.5 * MW, 1.6 / p.scale);
        put(strips, sign * (p.width + w) * .5, top, p.len, w, w, white);
      }
    }
    for (const mesh of [strips, dots]) {
      mesh.visible = !!mesh.count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };

  Metro3D.prototype.update = function (R, info) {
    this.platformMarkers(R, info);
    this.pendingTiles = 0;
    this.prefetchTiles = 0;
    const g = R.game, C = R.drawnC, cam = R.cam, V = this.V;
    this.on = !!g && !!C && CM.Settings.get('stationModels') !== false;
    if (!this.on) { this.group.visible = false; if (this.ugroup) this.ugroup.visible = false; this.sF = 0; return; }
    this.mats();
    this.sF = this.factor(R);
    this.railDetail.value = U.smooth(U.clamp((cam.zoom - 110) / 180, 0, 1)) * 0.72;
    const y = g.clock ? g.clock.y : 2000;
    const env = [g.city.uid || 0, g.city.terrainVer || 0, R.themeName, CM.Accessibility.flag(), 'standard'].join('|');
    if (env !== this.env || g.city !== this.city) { this.reset(); this.env = env; this.city = g.city; }   // 换图、读档、换主题时整体重建（读档不播放通车动画）
    this.N = !!R.th.night; this.P = palette(this.N);
    const fleetVersion = g.fleet ? g.fleet.ver + ':' + g.fleet.trains.length : '';
    if (C !== this.C || y !== this.y || fleetVersion !== this.fleetVersion) {
      this.index(R, C, y, C !== this.C);
      this.fleetVersion = fleetVersion;
    }
    const vis = info.under < 0.97 && R.tEase > 0.5 && (info.bAlpha > 0.4 || (info.under > .02 && !R.layerFade)) && cam.zoom >= 34;
    const surface = 1 - U.smooth(U.clamp((info.under - .06) / .91, 0, 1));
    V.setFade(this.matS, surface); V.setFade(this.matRail, surface);
    const underground = U.smooth(U.clamp(info.under * 2.2, 0, 1));
    this.matUnder.opacity = (.38 - .23 * this.railDetail.value) * underground;
    this.matUnderSolid.opacity = .92 * underground;
    const uvis = info.under > 0.02 && cam.zoom >= 12;
    this.group.visible = vis; this.group.scale.y = R.h3;
    if (V.actors) {
      if (!this.ugroup) { this.ugroup = new T.Group(); this.ugroup.name = 'metro-3d-under'; V.actors.underScene().add(this.ugroup); }
      this.ugroup.visible = uvis; this.ugroup.scale.y = R.h3 * U.smooth(cam.under) * R.underDepth;
    }
    if (vis || uvis) this.build(R);
    this.entGlow(R, C, vis && this.N);
    // 分块按与镜头的距离显示：近景细节（接触网、轨道、护栏）只在推近时画
    const far = V.dist * 3.2 + TILE, near = V.dist * 1.8 + TILE, det = cam.zoom >= 55;
    let changed = false;
    const set = function (o, on) { if (o && o.visible !== on) { o.visible = on; changed = true; } };
    this.tiles.forEach(function (t) {
      const d = tileDistance(t, cam);
      set(t.mesh, vis && d < far); set(t.dmesh, vis && det && d < near); set(t.umesh, uvis && d < far); set(t.usmesh, uvis && d < near * 1.4);
    });
    if (changed) V.geoVer++;
    if (this.growMesh) {
      const k = (performance.now() - this.growT0) / 1000 / GROW_S;
      this.uProg.value = k * 1.12;
      if (k >= 1) this.endGrow();
    }
  };

  // 线网（或年份）变化：重新登记区段与车站、计算各分块的签名；签名没变的块不重建
  Metro3D.prototype.index = function (R, C, y, cChanged) {
    const g = R.game, draft = C !== g.compiled, ix = R.metroOrder, changed = draft && ix && ix.C === C ? ix.changed : null, AXL = CM.Accessibility;
    const oldTiles = this.tiles, tiles = new Map(), all = new Set(), adj = new Map(), dItems = [], grow = [];
    this.segmentTiles = new Map();
    // 轨道样式（v3.6）：按线路配属车辆的车体型式（fleet.js），没配车的按制式
    const LF = CM.Fleet && CM.Fleet.lineForms ? CM.Fleet.lineForms(g) : null;
    const prev = !draft && cChanged && this.base && !CM.Settings.reducedMotion() ? this.baseIds : null;
    const base = draft ? this.base : new Set(), ids = draft ? this.baseIds : new Set();
    const add = (key, it) => {
      let t = tiles.get(key);
      if (!t) {
        const o = oldTiles.get(key), p = key.split(',');
        t = { key: key, items: [], cx: (+p[0] + 0.5) * TILE, cz: (+p[1] + 0.5) * TILE, mesh: o ? o.mesh : null, dmesh: o ? o.dmesh : null, umesh: o ? o.umesh : null, usmesh: o ? o.usmesh : null, built: o ? o.built : null, sig: '' };
        t.x0 = t.x1 = t.cx; t.z0 = t.z1 = t.cz;
        tiles.set(key, t);
      }
      t.items.push(it);
      if (it.cs) {
        this.segmentTiles.set(it.id, t);
        // 长区段的中点可能完全落在视野外，剔除与排序用整段范围。
        for (const p of it.cs.g.pts) {
          t.x0 = Math.min(t.x0, p[0]); t.x1 = Math.max(t.x1, p[0]);
          t.z0 = Math.min(t.z0, p[1]); t.z1 = Math.max(t.z1, p[1]);
        }
      }
    };
    C.segs.forEach(function (cs) {
      const s = cs.seg, L = C.net.lines[s.line]; if (!L || !cs.g || !cs.g.pts || cs.g.pts.length < 2) return;
      const p = cs.g.pts, h = cs.h, n = p.length, era = CM.Agents.eraOf((s.built && s.built[0]) || y), hex = AXL.line(L);
      const A = C.net.stations[s.a], B = C.net.stations[s.b];
      const fm = CM.Fleet && CM.Fleet.formForLine ? CM.Fleet.formForLine(g, s.line, L, LF) : null, tf =fm && (fm.id === 'lrv' || fm.id === 'tram' || fm.id === 'apm' || fm.id === 'mono') ? fm.id : 'metro', pan = !!(fm && fm.panto);
      let k = s.id + '|' + s.type + '|' + hex + '|' + era + '|' + tf + (pan ? 'p' : '') + '|' + (cs.shift || 0) + '|' + n + '|' + cs.g.cum[n - 1].toFixed(4) + '|' + (A ? A.size + A.type + (A.v ? 'v' : '') + CM.Metro.platPhysicalLen(A,s.line) + CM.Metro.platForm(A,s.line) + '|' + (CM.StationDesign?.width(A,s.line)||0) + (CM.StationDesign?.flip(A,s.line)?'f':'') : '') + '|' + (B ? B.size + B.type + (B.v ? 'v' : '') + CM.Metro.platPhysicalLen(B,s.line) + CM.Metro.platForm(B,s.line) + '|' + (CM.StationDesign?.width(B,s.line)||0) + (CM.StationDesign?.flip(B,s.line)?'f':'') : '');   // 站台长度与形式（v3.9：岛式站处轨道分开）
      for(const st of [A,B]){const q=CM.StationDesign?.platform(st,s.line);if(q?.track)k+='|'+st.id+q.track+(q.end||1);}
      k += '|' + (A.xp || '') + '|' + (B.xp || '') + '|' + (fm ? fm.tc : 2.4) + '|' + JSON.stringify(CM.RailView.ends(C, cs));
      for (let i = 0; i < n; i += Math.max(1, n >> 3)) k += '|' + p[i][0].toFixed(4) + ',' + p[i][1].toFixed(4) + ',' + h[i].toFixed(3);
      k += '|' + p[n - 1][0].toFixed(4) + ',' + p[n - 1][1].toFixed(4) + ',' + h[n - 1].toFixed(3);
      const sig = hash(k), it = { kind: 'seg', sig: sig, cs: cs, era: era, rgb: U.hex2rgb(hex), id: s.id, tf: tf, pan: pan, tc: (fm && fm.tc) || 2.4 };
      for (const id of [s.a, s.b]) adj.set(id, (adj.get(id) || '') + sig);
      all.add(sig);
      if (changed && changed.has(s.id)) { dItems.push(it); return; }
      if (!draft) { base.add(sig); ids.add(s.id); }
      if (prev && !prev.has(s.id)) { it.grow = true; grow.push(it); }
      const m = p[n >> 1]; add(tileKey(m[0], m[1]), it);
    });
    for (let i = 0; i < C.stations.length; i++) {
      const s = C.stations[i]; if (s.v) continue;
      const src = (g.draft && g.draft.net.stations[s.id]) || g.net.stations[s.id] || s;
      const era = CM.Agents.eraOf(Math.max((s.built && s.built[0]) || y, y - 40, src.renov || 0));
      let lk = ''; C.stationLines[i].forEach(function (id) { const L = C.net.lines[id], fmL = CM.Fleet && CM.Fleet.formForLine ? CM.Fleet.formForLine(g, id, L, LF) : null; lk += id + (L ? AXL.line(L) : '') + (C.tiers ? ':' + CM.Metro.platformTier(C.tiers, s, id) : '') + (fmL ? fmL.id : ''); });   // 换乘分层（v3.4）、线路车辆的型式（v3.6 站台样式）变了也重建
      const MT = CM.Metro, pk = MT.platKey(s) + MT.platForm(s) + (s.xp || '') + (s.design||s.finish?hash(JSON.stringify(s.design||s.finish)):'');   // 站台长度与形式、站台方向（v3.9）变了也重建
      const sig = hash('st|' + s.id + '|' + s.x.toFixed(4) + ',' + s.y.toFixed(4) + '|' + s.type + '|' + s.size + '|' + pk + '|' + JSON.stringify(s.pd || 0) + '|' + JSON.stringify(s.po || 0) + (s.ax != null ? s.ax : '') + '|' + (C.serviced[i] ? 1 : 0) + '|' + lk + '|' + JSON.stringify(src.decor || 0) + '|' + (src.tod || 0) + '|' + JSON.stringify(src.lv || 0) + '|' + era + '|' + hash(adj.get(s.id) || ''));
      const it = { kind: 'st', sig: sig, i: i, id: s.id };
      all.add(sig);
      const o = draft ? g.net.stations[s.id] : null;
      if (draft && (!o || o.x !== s.x || o.y !== s.y || o.type !== s.type || o.size !== s.size || MT.platKey(o) + MT.platForm(o) + (o.xp || '') + (o.design||o.finish?hash(JSON.stringify(o.design||o.finish)):'') !== pk)) { dItems.push(it); continue; }
      if (!draft) { base.add(sig); ids.add(s.id); }
      if (prev && !prev.has(s.id)) { it.grow = true; grow.push(it); }
      add(tileKey(s.x, s.y), it);
    }
    for (const k of Array.from(this.recs.keys())) if (!all.has(k)) this.recs.delete(k);
    for (const [k, t] of oldTiles) if (!tiles.has(k)) this.dropTile(t);
    this.tiles = tiles; this.C = C; this.y = y;
    if (!draft) { this.base = base; this.baseIds = ids; }
    if (this.growMesh && cChanged) this.endGrow();
    if (grow.length) this.startGrow(R, grow);
    this.retile();
    this.setDraft(R, dItems);
  };
  // 分块签名：正在升起的区段与车站先不并入（动画结束后再并入）
  Metro3D.prototype.retile = function () {
    this.tiles.forEach(function (t) { let s = ''; for (const it of t.items) if (!it.grow) s += it.sig; t.sig = hash(s); });
  };
  Metro3D.prototype.record = function (R, it) {
    let r = this.recs.get(it.sig);
    if (r === undefined) { r = it.kind === 'seg' ? this.buildSeg(R, it) : this.buildStation(R, it); this.recs.set(it.sig, r); }
    return r;
  };
  function tileDistance(t, cam) {
    return Math.hypot(Math.max(0, t.x0 - cam.cx, cam.cx - t.x1), Math.max(0, t.z0 - cam.cy, cam.cy - t.z1));
  }
  // 车下、可见、即将进入的区段依次处理。只预建一块，不让预取挡住读档或切图。
  Metro3D.prototype.build = function (R) {
    const v = R.view, cam = R.cam, pend = [], next = new Set();
    if (R.railFocus && this.C === R.game.compiled) for (const p of R.railFocus.ahead) {
      next.add(this.segmentTiles.get(p.id));
      next.add(this.tiles.get(tileKey(p.x, p.y)));
    }
    const current = next.values().next().value;
    const pad = TILE * 0.75;
    for (const t of this.tiles.values()) {
      if (t.built === t.sig) continue;
      if (t !== current && v && (t.x1 < v.x0 - pad || t.x0 > v.x1 + pad || t.z1 < v.y0 - pad || t.z0 > v.y1 + pad)) continue;
      t.priority = t === current ? -1 : tileDistance(t, cam);
      pend.push(t);
    }
    const warm = pend.length === 0;
    this.pendingTiles = pend.length;
    if (warm) {
      for (const t of next) if (t && t.built !== t.sig) { pend.push(t); break; }
      if (!pend.length) return;
    } else pend.sort((a, b) => a.priority - b.priority);
    const budget = R.core.allowance(warm ? 0.6 : R.interacting ? 2 : BUDGET_MS, warm ? 0.2 : 0.5);
    const t0 = performance.now();
    CM.Metro.withSegIndex([this.C.net], () => {
      // 大线网建索引本身可能耗尽预算，至少缓存一项或合并一个块，避免每帧原地重试。
      let progressed = false;
      for (const t of pend) {
        if (progressed && performance.now() - t0 > budget) break;
        const list = []; let done = true;
        for (const it of t.items) {
          if (it.grow) continue;
          if (!this.recs.has(it.sig)) {
            if (progressed && performance.now() - t0 > budget) { done = false; break; }
            progressed = true;
          }
          list.push(this.record(R, it));
        }
        if (!done) break;
        this.assemble(t, list);
        if (warm) this.prefetchTiles++; else this.pendingTiles--;
        progressed = true;
      }
    });
    R.core.charge(t0);
  };
  Metro3D.prototype.assemble = function (t, list) {
    this.dropTile(t);
    const m = mergeOf(list, 'm'), d = mergeOf(list, 'd'), u = mergeOf(list, 'u'), us = mergeOf(list, 'us');
    if (m) { t.mesh = meshOf(m, this.matS); t.mesh.castShadow = true; t.mesh.visible = false; this.group.add(t.mesh); }
    if (d) { t.dmesh = meshOf(d, this.matRail); t.dmesh.castShadow = true; t.dmesh.visible = false; this.group.add(t.dmesh); }
    if (u && this.ugroup) { t.umesh = meshOf(u, this.matUnder); t.umesh.renderOrder = 1; t.umesh.visible = false; this.ugroup.add(t.umesh); }
    if (us && this.ugroup) { t.usmesh = meshOf(us, this.matUnderSolid); t.usmesh.visible = false; this.ugroup.add(t.usmesh); }
    t.built = t.sig; this.V.geoVer++;
  };
  Metro3D.prototype.dropTile = function (t) {
    for (const k of ['mesh', 'dmesh', 'umesh', 'usmesh']) { const o = t[k]; if (o) { o.removeFromParent(); o.geometry.dispose(); t[k] = null; } }
    t.built = null;
  };
  // 草案：改动的区段与新建、移动的车站画成半透明蓝图
  Metro3D.prototype.setDraft = function (R, items) {
    if (this.draftMesh) { this.draftMesh.removeFromParent(); this.draftMesh.geometry.dispose(); this.draftMesh = null; }
    if (!items.length) return;
    const list = []; CM.Metro.withSegIndex([this.C.net], () => { for (const it of items.slice(0, 400)) list.push(this.record(R, it)); });
    const m = mergeOf(flat(list), 'm');
    if (!m) return;
    this.draftMesh = meshOf(m, this.matBlue); this.draftMesh.renderOrder = 4; this.group.add(this.draftMesh);
  };
  // 通车：新建的区段与车站沿线升起（约 1.7 秒），结束后并入各分块
  Metro3D.prototype.startGrow = function (R, items) {
    const list = []; CM.Metro.withSegIndex([this.C.net], () => { for (const it of items) list.push(this.record(R, it)); });
    const m = mergeOf(flat(list), 'm');
    this.growItems = items;
    if (!m) { this.endGrow(); return; }
    this.growMesh = meshOf(m, this.matGrow, true); this.growMesh.renderOrder = 1; this.group.add(this.growMesh);
    this.growT0 = performance.now(); this.uProg.value = 0;
  };
  Metro3D.prototype.endGrow = function () {
    if (this.growMesh) { this.growMesh.removeFromParent(); this.growMesh.geometry.dispose(); this.growMesh = null; }
    if (this.growItems) { for (const it of this.growItems) it.grow = false; this.growItems = null; this.retile(); }
    this.V.geoVer++;
  };

  // ---------------- 区段：高架桥、地面道床、敞口段与洞口、地下视图的隧道 ----------------
  Metro3D.prototype.buildSeg = function (R, it) {
    const cs = it.cs, seg = cs.seg, city = R.game.city, net = this.C.net;
    // 按制式的轨道（v3.6，it.tf 为线路车辆的车体型式）：metro 地铁 · lrv 高地板轻轨（窄道床；架空供电的有接触网与接触线、不设护栏，第三轨供电的有护栏与第三轨）·
    // tram 有轨电车（嵌入路面的轨道，现代线路为草坪轨道，路缘；架空供电的中间立柱与悬臂，地面供电的两轨间一条供电轨）· apm 胶轮导轨（混凝土走行面与中央导向轨、窄梁）·
    // mono 跨座式单轨（v3.8：每个方向一根约 0.85 m 宽、1.5 m 高的混凝土轨道梁，架在 T 形墩的盖梁上，没有桥面板；地面与敞口段的梁顶与地面齐平）
    const tf = it.tf || 'metro', pan = !!it.pan, TO = it.tc || 2.4;   // TO：两条轨道中心到线路中线的距离（米，与列车、站台一致）
    const S0 = STY[it.era] || STY.current, S = tf === 'metro' ? S0 : Object.assign({}, S0, tf === 'apm' ? { top: 7.4, bot: 3, depth: 1.8, fascia: 0.6, pier: [1.6, 1.6], cap: null } : { top: 9, bot: 4.4, depth: 1.9, fascia: 0.7 }, { mat: S0.mat === 'brick' ? 'conc' : S0.mat, mast: tf !== 'apm' && pan });
    const P = this.P, N = this.N, col = N ? shade(it.rgb, 0.78) : it.rgb;
    const MT = CM.Metro, fo = { id: tf, tc: TO };
    const F = CM.RailView.frames(this.C, cs, fo), n = F.length, hs = F.map(f => f.h), cum = F.map(f => f.d), Lsum = cum[n - 1];
    const za = stZone(net, seg.a, fo, seg.line), zb = stZone(net, seg.b, fo, seg.line);
    const inSt = d => d < za || d > Lsum - zb;
    const skipSt = i => inSt((F[i - 1].d + F[i].d) / 2);
    const stA = net.stations[seg.a], stB = net.stations[seg.b];
    const spA = MT.platSpread(stA, fo, seg.line), spB = MT.platSpread(stB, fo, seg.line), hlA = spA ? MT.platHalfOf(stA, fo, seg.line) : 0, hlB = spB ? MT.platHalfOf(stB, fo, seg.line) : 0;
    const spD = d => Math.max(spA * MT.platRamp(d, hlA), spB * MT.platRamp(Lsum - d, hlB));
    const sp = i => F[i].spread;
    const mB = new Buf(), dB = new Buf(), uB = new Buf(), sB = new Buf();
    // 按相邻截面间的中点分段，两个方向共用同一洞口，避免敞口端与隧道间缺一整段轨面。
    const runs = [];
    for (let i = 1; i < n; i++) {
      const h = (hs[i-1] + hs[i]) * 0.5, a = F[i-1], b = F[i];
      const kind = h > FLAT ? 'R' : h >= -FLAT ? (city.waterDistAt((a.x+b.x)/2, (a.z+b.z)/2) < 0 ? 'W' : 'G') : h > TROUGH ? 'T' : 'B';
      const last = runs[runs.length-1];
      if (last && last[0] === kind) last[2] = i;
      else runs.push([kind, i-1, i]);
    }
    const top = S.top * MW / 2, bot = S.bot * MW / 2, dep = S.depth * MH, fas = S.fascia * MH;
    const body = S.mat === 'brick' ? P.brick : S.mat === 'white' ? P.white : P.conc, deck = shade(body, 0.9), soffit = shade(body, 0.78);
    const band = S.mat === 'brick' ? shade(P.brick, 0.82) : col, par = S.mat === 'brick' ? shade(P.brick, 0.92) : shade(body, 0.96);
    const tracks = function (B, i0, i1, yOf, skip) {
      for (const sd of [-1, 1]) {
        const oo = function (i) { return sd * (TO + sp(i)) * F[i].side; };   // 这条轨道中心的横向位置（米）
        // 越行站内侧正线按相同的区段切片铺设，坡道与通过列车共用截面。
        if(stA.design||stB.design)for(let j=i0;j<i1;j++){
          if(F[j].pass==null&&F[j+1].pass==null)continue;
          const first=j;
          while(j+1<i1&&(F[j+1].pass!=null||F[j+2].pass!=null))j++;
          railBed(B,F,first,j+1,yOf,()=>sd*TO,P.track);
        }
        if (tf === 'mono') {   // 跨座式单轨：轨道梁顶面与梁身上部（下部埋在槽底或地面以下）
          sweep(B, F, i0, i1, function (i) { const y = yOf(i), o = oo(i); return [[(o - 0.425) * MW, y], [(o + 0.425) * MW, y], [(o + 0.425) * MW, y - 1.2 * MH], [(o - 0.425) * MW, y - 1.2 * MH]]; }, [[0, 1, P.pad], [1, 2, P.guide], [3, 0, P.guide]], skip);
        } else if (tf === 'apm') {   // 胶轮导轨：两条混凝土走行面，中间一条导向轨
          for (const r of [-0.95, 0.95]) sweep(B, F, i0, i1, function (i) { const y = yOf(i) + 0.1 * MH, o = oo(i); return [[(o + r - 0.32) * MW, y], [(o + r + 0.32) * MW, y]]; }, [[0, 1, P.pad]], skip);
          sweep(B, F, i0, i1, function (i) { const y = yOf(i), o = oo(i); return [[(o - 0.14) * MW, y], [(o - 0.14) * MW, y + 0.4 * MH], [(o + 0.14) * MW, y + 0.4 * MH], [(o + 0.14) * MW, y]]; }, [[0, 1, P.guide], [1, 2, P.guide], [2, 3, P.guide]], skip);
        } else if (tf === 'tram') {   // 嵌入式轨道：轨面与路面齐平，只露出两条钢轨；地面供电的两轨之间另有一条分段供电轨
          for (const r of [-0.72, 0.72]) sweep(B, F, i0, i1, function (i) { const y = yOf(i), o = oo(i); return [[(o + r - 0.08) * MW, y], [(o + r + 0.08) * MW, y]]; }, [[0, 1, P.rail]], skip);
          if (!pan) sweep(B, F, i0, i1, function (i) { const y = yOf(i), o = oo(i); return [[(o - 0.2) * MW, y], [(o + 0.2) * MW, y]]; }, [[0, 1, P.guide]], skip);
        } else {
          railBed(B, F, i0, i1, yOf, oo, P.track);
          if (tf === 'lrv' && !pan) sweep(B, F, i0, i1, function (i) { const y = yOf(i) + 0.15 * MH, o = oo(i); return [[(o + sd * 1.1) * MW, y], [(o + sd * 1.35) * MW, y]]; }, [[0, 1, P.guide]], skip);   // 第三轨
        }
      }
    };
    // 接触线：每条轨道上方一根（轻轨与有轨电车的架空供电）
    const wires = function (i0, i1, yOf) {
      for (const sd of [-1, 1]) sweep(dB, F, i0, i1, i => {
        const y = yOf(i) + 5.6 * MH, o = sd * (TO + sp(i)) * F[i].side * MW;
        return [[o - 0.055 * MW, y], [o + 0.055 * MW, y], [o, y + 0.10 * MH]];
      }, [[0, 1, P.wire], [0, 2, P.mast], [2, 1, P.wire]]);
    };
    // 沿线等距的附属物（桥墩、接触网）：fn(x, z, ca, sa, h, d)
    const along = function (i0, i1, step, first, fn) {
      let k = i0 + 1;
      for (let d = cum[i0] + first; d < cum[i1] - 1e-6; d += step) {
        if (inSt(d)) continue;
        while (k < i1 && cum[k] < d) k++;
        const u = (d - cum[k - 1]) / Math.max(1e-9, cum[k] - cum[k - 1]), a = F[k - 1], b = F[k];
        let ca = b.x - a.x, sa = b.z - a.z; const l = Math.hypot(ca, sa) || 1; ca /= l; sa /= l;
        fn(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u, ca, sa, hs[k - 1] + (hs[k] - hs[k - 1]) * u, d);
      }
    };
    const masts = function (i0, i1, ground) {
      if (!S.mast) return;
      along(i0, i1, (tf === 'metro' ? 50 : 40) * MW, 20 * MW, function (x, z, ca, sa, h, d) {
        const base = ground ? 0.45 * MH : Math.max(0, h), off = (ground ? TO + 1.9 : 0) * MW + (ground ? 0 : top - 0.55 * MW) + spD(d) * MW;
        for (const sd of [-1, 1]) dB.box(x - sa * off * sd, z + ca * off * sd, ca, sa, 0.15 * MW, 0.15 * MW, base, base + 6.6 * MH, P.mast);
        dB.box(x, z, ca, sa, 0.12 * MW, off, base + 6.1 * MH, base + 6.4 * MH, P.mast);
        for (const sd of [-1, 1]) {
          const dx = sd * (TO + spD(d)) * MW;
          dB.box(x - sa * dx, z + ca * dx, ca, sa, .11 * MW, .10 * MW, base + 5.6 * MH, base + 6.15 * MH, P.wire);
        }
      });
      wires(i0, i1, function (i) { return ground ? 0.45 * MH : Math.max(0, hs[i]); });
    };
    // 有轨电车的架空供电：两线中间一根立柱，横臂伸到两条轨道上方，挂接触线
    const poles = function (i0, i1) {
      along(i0, i1, 35 * MW, 15 * MW, function (x, z, ca, sa, h, d) {
        dB.box(x, z, ca, sa, 0.13 * MW, 0.13 * MW, 0, 6.5 * MH, P.mast);
        dB.box(x, z, ca, sa, 0.07 * MW, (TO + 0.35 + spD(d)) * MW, 5.9 * MH, 6.1 * MH, P.mast);
        for (const side of [-1, 1]) {
          const dx = side * (TO + spD(d)) * MW;
          dB.box(x - sa * dx, z + ca * dx, ca, sa, .09 * MW, .09 * MW, 5.6 * MH, 5.95 * MH, P.wire);
        }
      });
      wires(i0, i1, function () { return 0; });
    };
    for (const r of runs) {
      const k = r[0], i0 = r[1], i1 = r[2];
      if (i1 <= i0) continue;
      if ((k === 'R' || k === 'W') && tf === 'mono') {
        // 跨座式单轨的高架：两根轨道梁（顶面即走行面，列车骑在梁上），每隔约 22 m 一座 T 形墩，盖梁托住两根梁；水上的低桥同样只露出两根梁
        const bh = 1.5 * MH, beam = shade(body, 0.97), bsoft = shade(body, 0.8);
        mB.al = 0;
        for (const sd of [-1, 1]) sweep(mB, F, i0, i1, function (i) { const h = Math.max(0, hs[i]) + (k === 'W' ? 0.04 * MH : 0), yb = k === 'W' ? h - bh : Math.max(0, h - bh), o = sd * (TO + sp(i)) * F[i].side; return [[(o - 0.425) * MW, h], [(o + 0.425) * MW, h], [(o + 0.425) * MW, yb], [(o - 0.425) * MW, yb]]; }, [[0, 1, deck], [1, 2, beam], [2, 3, bsoft], [3, 0, beam]]);
        if (k === 'R') along(i0, i1, 22 * MW, 11 * MW, function (x, z, ca, sa, h, d) {
          const yb = h - bh; if (yb < 1.6 * MH) return;
          const ch = 1.1 * MH; mB.al = 0;
          mB.box(x, z, ca, sa, 0.75 * MW, (TO + 0.75 + spD(d)) * MW, yb - ch, yb, body);   // 盖梁
          mB.box(x, z, ca, sa, 0.7 * MW, 0.8 * MW, 0, yb - ch, body, soffit);   // 墩柱
          dB.box(x, z, ca, sa, 1.05 * MW, 1.2 * MW, 0, 0.5 * MH, soffit, deck);
        });
      } else if (k === 'G' && tf === 'mono') {
        // 地面段：浅槽里的两根轨道梁，梁顶略高出地面，两侧矮墙
        const ew = (TO + 1.4) * MW, wl = shade(P.conc, 0.88);
        sweep(mB, F, i0, i1, function (i) { const w = ew + sp(i) * MW; return [[-w, 0.02 * MH], [w, 0.02 * MH]]; }, [[0, 1, P.floor]]);
        tracks(dB, i0, i1, function () { return 0.3 * MH; });
        sweep(dB, F, i0, i1, function (i) { const w = ew + sp(i) * MW; return [[-w, 0], [-w, 1.2 * MH], [w, 0], [w, 1.2 * MH]]; }, [[0, 1, wl], [2, 3, wl]], skipSt);
      } else if (k === 'R') {
        // 桥面：上为桥面、两侧为线路色边梁、下为梁身；离地太低处（引桥起坡段）改为实心挡墙；岛式车站处桥面随轨道加宽
        const prof = function (i) { const h = Math.max(0, hs[i]), tp = top + sp(i) * MW, solid = h - dep < 2.6 * MH, yb = solid ? 0 : h - dep, wb = solid ? tp : bot, yf = Math.max(yb, h - fas); return [[-tp, h], [tp, h], [tp, yf], [wb, yb], [-wb, yb], [-tp, yf]]; };
        mB.al = 0; sweep(mB, F, i0, i1, prof, [[0, 1, deck], [1, 2, band], [2, 3, body], [3, 4, soffit], [4, 5, body], [5, 0, band]]);
        const pw = top - 0.25 * MW;
        sweep(mB, F, i0, i1, function (i) { const h = Math.max(0, hs[i]), w = pw + sp(i) * MW; return [[-w, h], [-w, h + 1 * MH], [w, h], [w, h + 1 * MH]]; }, [[0, 1, par], [2, 3, par]], skipSt);
        tracks(dB, i0, i1, function (i) { return Math.max(0, hs[i]) + 0.04 * MH; });
        // 桥墩（水中跨度放大）：早期为满宽砖墩（连成拱廊），未来为上部外扩的独柱，其余为柱身加盖梁
        along(i0, i1, S.span * MW, S.span * MW * 0.5, function (x, z, ca, sa, h, d) {
          const yb = h - dep; if (yb < 2.6 * MH) return;
          if (city.waterDistAt(x, z) < 0 && Math.floor(d / (S.span * MW)) % 2) return;   // 水中隔一座取一座
          mB.al = 0;
          if (S.mat === 'brick') mB.box(x, z, ca, sa, S.pier[0] * MW / 2, top * 0.98, 0, yb, body, soffit);
          else {
            const ch = (S.cap ? S.cap[1] : 2.2) * MH, cap = S.cap ? S.cap[0] * 0.5 : S.pier[1] * 0.9;
            const l = S.pier[0] / 2 * MW, w = S.pier[1] / 2 * MW;
            mB.box(x, z, ca, sa, l, w, 0, yb - ch, body);
            mB.box(x, z, ca, sa, l * 1.24, cap * MW, yb - ch, yb - .24 * MH, body, deck);
            dB.box(x, z, ca, sa, l * 1.38, w * 1.4, 0, Math.min(.62 * MH, yb - ch), soffit, deck);
            for (const sd of [-1, 1]) {
              const r = sd * Math.min(cap * MW, bot) * .58;
              mB.box(x - sa * r, z + ca * r, ca, sa, l * .82, .56 * MW, yb - .24 * MH, yb, P.guide);
            }
          }
        });
        masts(i0, i1, false);
      } else if (k === 'W') {
        // 低桥与坡道交界的截面可能略低于水面。桥面、栏杆与轨道共用抬升量。
        const lowDeck = i => Math.max(0, hs[i]) + 0.04 * MH;
        sweep(mB, F, i0, i1, function (i) { const h = lowDeck(i), tp = top + sp(i) * MW; return [[-tp, h], [tp, h], [tp, h - 1.6 * MH], [-tp, h - 1.6 * MH]]; }, [[0, 1, deck], [1, 2, band], [3, 0, band]]);
        const pw = top - 0.25 * MW;
        sweep(mB, F, i0, i1, function (i) { const h = lowDeck(i), w = pw + sp(i) * MW; return [[-w, h], [-w, h + 1 * MH], [w, h], [w, h + 1 * MH]]; }, [[0, 1, par], [2, 3, par]], skipSt);
        tracks(dB, i0, i1, function (i) { return lowDeck(i) + 0.04 * MH; });
        masts(i0, i1, false);
      } else if (k === 'G' && tf === 'tram') {
        // 有轨电车：轨道嵌在铺面里、与路面齐平（现代线路为草坪轨道），两侧路缘，不设护栏
        const bed = it.era === 'current' || it.era === 'future' ? P.grass : P.pave, ew = (TO + 1.6) * MW, cw = 0.25 * MW;
        sweep(mB, F, i0, i1, function (i) { const w = ew + sp(i) * MW; return [[-w, 0.04 * MH], [w, 0.04 * MH]]; }, [[0, 1, bed]]);
        for (const sd of [-1, 1]) sweep(mB, F, i0, i1, function (i) { const w = ew + sp(i) * MW; return [[sd * w, 0], [sd * w, 0.18 * MH], [sd * (w + cw), 0.18 * MH], [sd * (w + cw), 0]]; }, [[0, 1, P.curb], [1, 2, P.curb], [2, 3, P.curb]], skipSt);
        tracks(dB, i0, i1, function () { return 0.07 * MH; });
        if (pan) poles(i0, i1);
      } else if (k === 'G' && tf === 'apm') {
        // 胶轮导轨：地面上的混凝土导轨板与两侧矮墙
        const ew = (TO + 1.7) * MW, wl = shade(P.conc, 0.88);
        sweep(mB, F, i0, i1, function (i) { const w = ew + sp(i) * MW; return [[-w, 0], [-w, 0.4 * MH], [w, 0.4 * MH], [w, 0]]; }, [[0, 1, wl], [1, 2, P.conc], [2, 3, wl]]);
        tracks(dB, i0, i1, function () { return 0.4 * MH; });
        sweep(dB, F, i0, i1, function (i) { const w = ew + sp(i) * MW; return [[-w, 0.4 * MH], [-w, 1.3 * MH], [w, 0.4 * MH], [w, 1.3 * MH]]; }, [[0, 1, wl], [2, 3, wl]], skipSt);
      } else if (k === 'G') {
        // 地面线：碎石道床、两条轨道、两侧护栏（车站范围内由站台接替）；轻轨道床较窄，架空供电的轻轨与道路平交、不设护栏
        const bal = P.ballast, balD = shade(bal, 0.86), bw = tf === 'lrv' ? 3.9 : 4.4, tw = tf === 'lrv' ? 2.9 : 3.2, fw = tf === 'lrv' ? 5.2 : 6.2;
        sweep(mB, F, i0, i1, function (i) { const e = sp(i); return [[-(bw + e) * MW, 0], [-(tw + e) * MW, 0.45 * MH], [(tw + e) * MW, 0.45 * MH], [(bw + e) * MW, 0]]; }, [[0, 1, balD], [1, 2, bal], [2, 3, balD]]);
        tracks(dB, i0, i1, function () { return 0.5 * MH; });
        if (!(tf === 'lrv' && pan)) sweep(dB, F, i0, i1, function (i) { const w = (fw + sp(i)) * MW; return [[-w, 0], [-w, 1.6 * MH], [w, 0], [w, 1.6 * MH]]; }, [[0, 1, P.fence], [2, 3, P.fence]], skipSt);
        masts(i0, i1, true);
      } else if (k === 'T') {
        // U 形敞口段：两侧挡墙略高出地面，槽底（画在地面上）带轨道
        const wall = shade(P.conc, 0.95);
        sweep(mB, F, i0, i1, function (i) { const w = (4.7 + sp(i)) * MW; return [[-w, 0.15 * MH], [w, 0.15 * MH]]; }, [[0, 1, P.floor]]);
        for (const sd of [-1, 1]) sweep(mB, F, i0, i1, function (i) { const e = sp(i) * MW; return [[(5.3 * MW + e) * sd, 0], [(5.3 * MW + e) * sd, 1.1 * MH], [(4.7 * MW + e) * sd, 1.1 * MH], [(4.7 * MW + e) * sd, 0.15 * MH]]; }, [[0, 1, wall], [1, 2, wall], [2, 3, shade(wall, 0.85)]]);
        tracks(dB, i0, i1, function () { return 0.22 * MH; });
      }
    }
    const tun = mixc(col, [255, 255, 255], 0.4);
    for (let i = 0; i < runs.length; i++) {
      const [kind, first, last] = runs[i];
      if (kind !== 'B' && kind !== 'T') continue;
      // 隧道内的轨面按相同里程生成，接入两端站台。外壳保留半透明以便观察列车。
      tracks(sB, first, last, j => hs[j] + 0.04 * MH);
      sweep(uB, F, first, last, j => {
        const h = hs[j], w = (4.6 + sp(j)) * MW, roof = Math.min(h + 5.4 * MH, -0.001);
        return [[-w, h - 1.2 * MH], [w, h - 1.2 * MH], [w, roof], [-w, roof]];
      }, [[0, 1, shade(tun, 0.8)], [1, 2, tun], [2, 3, tun], [3, 0, tun]]);
      if (kind !== 'B') continue;
      for (const dir of [-1, 1]) {
        const adj = runs[i + dir];
        if (!adj || adj[0] !== 'T') continue;
        const q = F[dir < 0 ? first : last], ca = q.tx, sa = q.tz, w = 4.7 + q.spread;
        const piece = (along, side, len, width, bottom, top, color) => {
          mB.al = q.al;
          mB.box(q.x + (ca * along * dir - sa * side) * MW, q.z + (sa * along * dir + ca * side) * MW,
            ca, sa, len * MW, width * MW, bottom * MH, top * MH, color);
        };
        // 洞口内衬、侧墙、门楣、两侧示廓灯。槽底从洞口向外由暗到亮。
        piece(-2.5, 0, 2.55, w, 0, 4.85, P.mouth);
        for (const sd of [-1, 1]) {
          piece(-1.4, sd * (w + .5), 3, .53, 0, 5.6, P.conc);
          piece(1.64, sd * (w + .47), .06, .22, 3.5, 4.15, N ? [255, 203, 90] : [245, 163, 42]);
        }
        piece(-1.4, 0, 3.05, w + 1.08, 4.85, 5.65, P.conc);
        piece(1.68, 0, .09, w, 5.04, 5.41, col);
        for (let j = 0; j < 4; j++) piece(1 + j * 2, 0, 1, w - .04, .15, .18, mixc(P.mouth, P.floor, j / 4));
      }
    }
    return { m: mB.out(), d: dB.out(), u: uB.out(), us: sB.out() };
  };

  // ---------------- 车站：render.js 的站台模型记录成网格；地下视图另有站台层与站厅层 ----------------
  Metro3D.prototype.buildStation = function (R, it) {
    const C = this.C, y = this.y, N = this.N, list = R.stationModelsOf(C, it.i, y);
    if (!list.length) return null;
    const mB = new Buf(), dB = new Buf(), uB = new Buf(), sB = new Buf();
    const rec = { rec: function (q, h0, h1, wall, top) { mB.prism(q, h0, h1, wall, top); }, shadowBlur: 0, shadowColor: '' };
    R.paintStationModels(rec, list, N);
    platformDetails(dB, list, N);
    if (list[0].s.design) designStation(mB, sB, list, N);
    undergroundStation(uB, sB, list, this.N, R);
    stationExtras(dB,sB,list,C.net,N);
    return { m: mB.out(), d: dB.out(), u: uB.out(), us: sB.out() };
  };

  // 地面与高架站台的警示带、候车凳、雨棚纵向采光带及横向分缝。
  function edgeInward(ly, x) {
    const inside = ly.inner ? Math.abs(x) > ly.plats[1][0] : Math.abs(x) < ly.tk;
    return (inside ? -1 : 1) * Math.sign(x);
  }
  function platformDetails(B, list, N) {
    const pale = N ? [148, 161, 172] : [227, 235, 241], warn = N ? [210, 166, 60] : [244, 191, 65];
    for (const m of list) {
      if (m.t === 'underground') continue;
      const ly = CM.Metro.platLayout(m.pf, m.tf, m.tcM, false, m.width), len = CM.Metro.platHalfOf(m.s, { id: m.tf },m.lid);
      const h = m.t === 'elevated' ? CFG.metro.height.elevated + CM.Metro.tierOffset(m.t, m.tier) : 0;
      const level = h + (m.tf === 'tram' ? .3 : m.tf ? .9 : 1.1) * MH;
      const ca = Math.cos(m.a), sa = Math.sin(m.a);
      const box = (d, x, l, w, y0, y1, c) => {
        const u = d + (m.al || 0), v = x * MW + (m.off || 0);
        B.box(m.s.x + u * ca - v * sa, m.s.y + u * sa + v * ca, ca, sa, l, w * MW, y0, y1, c);
      };
      const screen=m.screen;
      if (screen && !ly.inner) for(const x of ly.edges) {
        box(0,x,len*.95,.12,level,level+1.12*MH,[116,162,182]);
        box(0,x,len*.95,.15,level+1.12*MH,level+1.28*MH,m.col);
      }
      if (!m.tf) {
        for (const x of ly.edges) {
          const side = edgeInward(ly, x);
          box(0, x + side * .45, len * .99, .22, level, level + .04 * MH, warn);
        }
        const high = m.t === 'elevated', roof = h + (high ? 9 : 7.8) * MH, half = len * (high ? 1.02 : .82);
        if (ly.inner) {
          // 双岛分棚。内、外轨分别用自己的线路色标出门楣和檐口。
          for (const [x, hw] of ly.plats) {
            box(0, x, len * .7, .65, roof, roof + .18 * MH, pale);
            for (const side of [-1, 1]) {
              const e = x + side * hw, col = Math.abs(e) < Math.abs(x) ? m.innerCol : m.col;
              box(0, x + side * hw * .72, len * .72, .2, roof - .55 * MH, roof + .14 * MH, col);
              if (m.s.design && !screen) continue;
              box(0, e, len * .96, .11, level, level + 1.18 * MH, mixc(col, pale, .68));
              box(0, e, len * .96, .18, level + 1.18 * MH, level + 1.38 * MH, col);
              for (let k = -6; k <= 6; k++) box(len * k / 7, e, .12 * MW, .17, level, level + 1.18 * MH, col);
            }
          }
        } else {
          const width = Math.max(high ? 13 : m.era === 'future' ? 12.5 : 11.5, ly.out + (high ? 2.5 : 1));
          for (const side of [-1, 1]) {
            box(0, side * width * .54, half * .94, 1.1, roof, roof + .21 * MH, N ? [244, 208, 146] : [121, 158, 182]);
            box(0, side * (width - .35), half, .32, roof, roof + .14 * MH, m.tc || m.col);
          }
          for (let j = -4; j <= 4; j++) box(half * j / 5, 0, .10 * MW, width, roof, roof + .25 * MH, pale);
        }
      }
      for (const [x, hw] of ly.plats) for (const d of [-.4, .4]) {
        const c = x + (x ? Math.sign(x) * hw * .26 : 0);
        box(len * d, c, 1.7 * MW, .33, level + .22 * MH, level + .55 * MH, m.tc || m.col);
      }
    }
  }

  // 地下车站（v3.4，地下视图）：半透明的站台层与站厅层外壳（uB），里面是不透明的楼板、两侧站台、屏蔽门、上下楼的扶梯、
  // 换乘站以站台自身为主体，不额外生成跨线的通道和换乘井。出入口的位置与地面上的出入口亭一致。
  function ramp(B, x0, z0, y0, x1, z1, y1, hw, col) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1, nx = -dz / L * hw, nz = dx / L * hw, th = 0.25 * MH, side = shade(col, 0.82);
    const a = [x0 + nx, y0, z0 + nz], b = [x1 + nx, y1, z1 + nz], c = [x1 - nx, y1, z1 - nz], d = [x0 - nx, y0, z0 - nz];
    B.quad(a, b, c, d, col);
    B.quad([a[0], y0 - th, a[2]], [b[0], y1 - th, b[2]], b, a, side); B.quad(d, c, [c[0], y1 - th, c[2]], [d[0], y0 - th, d[2]], side);
    // 扶梯两侧的扶手（线路色细条）
    for (const q of [[a, b], [d, c]]) B.quad(q[0], q[1], [q[1][0], q[1][1] + 1.1 * MH, q[1][2]], [q[0][0], q[0][1] + 1.1 * MH, q[0][2]], shade(col, 0.7));
  }
  // 各层高度与区间及列车共用一种换算，B1 是站厅层。模型只按线网版本生成。
  function deckHeight(floor) {
    if (floor === -1) return CFG.metro.height.underground + 5.4 * MH;
    if (floor < -1) return CFG.metro.height.underground + CM.Metro.tierOffset('underground', -floor-2) + 1.1 * MH;
    return floor>0 ? CFG.metro.height.elevated + CM.Metro.tierOffset('elevated', floor-1) + 1.1 * MH : .12 * MH;
  }
  // 实体模型只在车站签名变化时构建。附属线路与区间使用相同的带状道床和钢轨材质。
  function stationExtras(D,U,list,net,N) {
    const station=list[0].s, plan=station.design||station.finish, MT=CM.Metro;
    if(!plan)return;
    for(const m of list){
      const q=CM.StationDesign.platform(station,m.lid),und=m.t==='underground';
      if(!m.skin&&!q?.track)continue;
      const ly=MT.platLayout(m.pf,m.tf,m.tcM,und,m.width);
      const half=MT.platHalfOf(station,{id:m.tf},m.lid)/MW;
      const ca=Math.cos(m.a),sa=Math.sin(m.a),buf=und?U:D;
      const h=CFG.metro.height[m.t]+MT.tierOffset(m.t,m.tier||0);
      const x0=station.x+ca*m.al-sa*m.off,z0=station.y+sa*m.al+ca*m.off;
      const at=(d,k)=>[x0+(ca*d-sa*k)*MW,z0+(sa*d+ca*k)*MW];
      const prism=(x,y,l,w,a,b,c,top)=>buf.box(...at(x,y),ca,sa,l*MW,w*MW,h+a*MH,h+b*MH,c,top);
      if(m.skin){
        const ph=und?1.1:m.tf==='tram'? .3:m.tf ? .9 : 1.1;
        const top=ph+(und?3.45:m.tf?2.4:5.4);
        for(const [k,w] of ly.plats){
          for(const sign of [-1,1]){
            const edge=k+sign*w*.68;
            prism(0,edge,half*.71,.17,top,top+.11,m.skin.trim,m.skin.light);
            prism(0,edge,half*.71,.1,ph+.035,ph+.075,m.skin.accent);
          }
          for(const d of [-.6,.6])prism(half*d,k,.14,.14,ph,top,m.skin.trim);
        }
      }
      if(!q?.track||q.track==='normal')continue;
      const P=palette(N),len=CM.StationDesign.trackLength(q),end=q.end===-1?-1:1;
      const have=new Set();
      const center=MT.platPt(station,m.lid);
      const around=MT.segsAt(net,station.id)||Object.values(net.segments);
      for(const seg of around){
        if(seg.line!==m.lid||(seg.a!==station.id&&seg.b!==station.id))continue;
        const pt=MT.adjCtrl(net,seg,station.id);
        if(pt)have.add((pt[0]-center[0])*ca+(pt[1]-center[1])*sa<0?-1:1);
      }
      const rail=(a,k,b,y,stop)=>{
        const [x,z]=at(a,k),[u,v]=at(b,y),n=Math.hypot(b-a,y-k);
        const nx=(z-v)/(n*MW),nz=(u-x)/(n*MW);
        const height=h+(m.t==='surface'? .24:.08)*MH;
        railBed(buf,[{x,z,nx,nz,al:0,d:0},{x:u,z:v,nx,nz,al:0,d:n*MW}],0,1,()=>height,()=>0,P.track);
        if(stop){
          prism(b,y,.55,1.9,.2,1.55,[177,56,47],[255,224,125]);
          for(const sd of [-1,1])prism(b,y+sd*1.28,.55,.18,.2,1.57,[255,224,125]);
        }
      };
      // 端站区间只到中心。补足背面的半座站及预留站的道床，不重复铺设已有区间。
      for(const sign of [-1,1])if(!have.has(sign)){
        const pass=q.track==='passing',extent=half+(pass?len:0);
        prism(sign*half*.5,0,half*.5,ly.tk+2,-1.15,.01,P.floor);
        for(const side of [-1,1]){
          rail(0,side*ly.tk,sign*half,side*ly.tk);
          if(pass)rail(0,side*ly.inner,sign*extent,side*ly.inner);
        }
      }
      if(q.track==='passing'){
        for(const sign of [-1,1])if(!have.has(sign)){
          prism(sign*(half+len*.5),0,len*.5,ly.tk+2,-1.15,.01,P.floor);
        }
        CM.RailView.siding(q,ly,half,(a,k,b,y)=>{if(a*b>0&&!have.has(Math.sign(a)))rail(a,k,b,y);});
      }else{
        const w=q.track==='tail'?ly.tk+2:Math.max(ly.tk,4.8)+2;
        prism(end*(half+len*.5),0,len*.5,w,-1.24,.02,P.floor);
        if(m.t==='elevated')for(let d=16;d<len;d+=30)prism(end*(half+d),0,1,1,-h/MH,-1.15,P.conc);
        CM.RailView.siding(q,ly,half,(a,k,b,y,stop,outer)=>{if(!outer||!have.has(end))rail(a,k,b,y,stop);});
      }
    }
    if(!plan.decor?.length)return;
    // 地面站台的顶面高于街道。摆在站台上的长椅、花箱等从站台面起算。
    function baseHeight(e){
      for(const m of list){
        const q=CM.StationDesign.platform(station,m.lid);
        if((q?.floor??(m.t==='surface'?0:m.t==='elevated'?1+m.tier:-2-m.tier))!==e.floor)continue;
        const c=Math.cos(m.a),s=Math.sin(m.a);
        if(Math.abs((e.x*c+e.y*s)*MW-m.al)>MT.platHalfOf(station,{id:m.tf},m.lid))continue;
        const lateral=e.y*c-e.x*s-m.off/MW,und=m.t==='underground';
        const ly=MT.platLayout(m.pf,m.tf,m.tcM,und,m.width);
        if(ly.plats.some(([x,r])=>Math.abs(x-lateral)<=r)){
          const ph=und?1.1:m.tf==='tram'? .3:m.tf? .9:1.1;
          return CFG.metro.height[m.t]+MT.tierOffset(m.t,m.tier||0)+ph*MH;
        }
      }
      return deckHeight(e.floor);
    }
    const pal=CM.StationDesign.palette(plan,net.lines[list[0].lid]?.color);
    for(const e of plan.decor){
      const a=e.angle||0,c=Math.cos(a),s=Math.sin(a),h=baseHeight(e),buf=e.floor<0?U:D;
      CM.RailView.ornament(e,pal,(x,y,z,l,w,d,col,turn=0)=>{
        const X=station.x+(e.x+c*x-s*y)*MW,Z=station.y+(e.y+s*x+c*y)*MW;
        const tint=CM.U.hex2rgb(col),light=col===pal.light;
        buf.box(X,Z,Math.cos(a+turn),Math.sin(a+turn),l*MW,w*MW,h+z*MH,h+(z+d)*MH,shade(tint,N&&!light ? .68 : 1));
      });
    }
  }
  function designStation(B,U,list,N) {
    const first=list[0], s=first.s, plan=s.design;
    if (!plan) return;
    const hall=deckHeight(plan.hall), angle=first.a, ca=Math.cos(angle), sa=Math.sin(angle);
    const light=first.skin?shade(first.skin.base,N ? .68 : 1):N?[171,187,206]:[224,232,239], slab=first.skin?.trim||(N?[95,110,124]:[174,191,204]);
    const blue=first.skin?.accent||(N?[93,190,193]:[43,146,148]), glass=N?[69,121,157]:[114,177,202];
    const at=p=>[s.x+p.x*MW,s.y+p.y*MW];
    const buffer=h=>h<0?U:B;
    const prism=(buf,x,z,a,l,w,y0,y1,c,top)=>buf.box(x,z,Math.cos(a),Math.sin(a),l*MW,w*MW,y0,y1,c,top);
    const pad=({S:22,M:32,L:44,XL:56})[plan.size]||32;
    const passage=(ax,az,bx,bz,y,width)=>{
      const dx=bx-ax,dz=bz-az,L=Math.hypot(dx,dz);
      if (L<.002) return;
      const buf=buffer(y);
      buf.box((ax+bx)*.5,(az+bz)*.5,dx/L,dz/L,L*.5,width*MW,y-.42*MH,y,slab,light);
      for (const sd of [-1,1]) {
        const offset=sd*width*MW;
        buf.box((ax+bx)*.5-dz/L*offset,(az+bz)*.5+dx/L*offset,dx/L,dz/L,L*.5,.14*MW,y,y+.9*MH,slab);
      }
    };
    const link=(x,z,w)=>{
      const along=Math.max(-pad*MW,Math.min(pad*MW,(x-s.x)*ca+(z-s.y)*sa));
      passage(s.x+ca*along,s.y+sa*along,x,z,hall,w);
    };
    // 同层厅沿站台侧边布置，避免整块楼板遮挡列车。
    if (!plan.platforms.some(p=>p.floor===plan.hall)){
      const b=buffer(hall);
      prism(b,s.x,s.y,angle,pad,12.8,hall-.65*MH,hall,slab,light);
      for (const sd of [-1,1]) {
        const x=s.x-sa*sd*12.5*MW,z=s.y+ca*sd*12.5*MW;
        prism(b,x,z,angle,pad,.22,hall,hall+1.1*MH,blue);
        for(const k of [-.8,.8])prism(b,x+ca*k*pad*MW,z+sa*k*pad*MW,angle,.45,.45,hall,hall+3*MH,slab);
      }
    }
    for(const e of plan.exits){
      const [x,z]=at(e),a=e.angle||0,dx=Math.cos(a)*.026,dz=Math.sin(a)*.026;
      link(x-dx,z-dz,2.65);
      if(plan.hall!==0)ramp(buffer(hall),x-dx,z-dz,hall,x+dx,z+dz,0,.01,light);
      prism(B,x+dx,z+dz,a,.54,6.1,4.35*MH,5.25*MH,first.col,blue);
    }
    for(const e of plan.facilities){
      if(e.kind==='screen')continue;
      let [x,z]=at(e);
      const n=e.count||1,h=deckHeight(e.floor),lo=Math.min(h,hall),hi=Math.max(h,hall),buf=buffer(h);
      const onDeck=e.kind==='stairs'||e.kind==='escalator'||e.kind==='lift';
      const half=Math.min(5.6,.64*n+.45);
      let a=angle;
      if(onDeck){
        // 近轨的井道移到最近站台面上，避让列车。远离站台的独立井道保留设计位置。
        let best=Infinity,hit=null;
        for(const m of list){
          const def=CM.StationDesign.platform(s,m.lid);
          if(!def||def.floor!==e.floor)continue;
          const u=Math.cos(m.a),v=Math.sin(m.a),al=(x-s.x)*u+(z-s.y)*v-(m.al||0),sd=(z-s.y)*u-(x-s.x)*v-m.off;
          const ly=CM.Metro.platLayout(m.pf,m.tf,m.tcM,m.t==='underground',m.width);
          if(Math.abs(al)>CM.Metro.platHalfOf(s,{id:m.tf},m.lid)||Math.abs(sd)>(ly.out+2)*MW)continue;
          for(const [c,hw] of ly.plats) {
            const d=c*MW-sd;
            if(Math.abs(d)>=best)continue;
            best=Math.abs(d); hit={x:x-v*d,z:z+u*d,a:m.a,w:Math.min(half,hw*.82)};
          }
        }
        if(hit){x=hit.x;z=hit.z;a=hit.a;}
        const wid=hit?.w||half;
        const u=Math.cos(a),v=Math.sin(a);
        if(e.kind==='lift'){
          prism(buffer(lo),x,z,a,1.95,wid,lo,hi+3.15*MH,glass,slab);
          for(const d of [-1,1])prism(buffer(lo),x-v*d*wid*MW,z+u*d*wid*MW,a,2,.12,lo,hi+3.15*MH,slab);
          link(x,z,wid+.7);
        }else{
          const dx=u*.022,dz=v*.022;
          ramp(buffer(lo),x-dx,z-dz,h,x+dx,z+dz,hall,wid*MW,e.kind==='stairs'?light:blue);
          link(x+dx,z+dz,wid+.7);
          for(const k of [-.6,-.2,.2,.6]){
            const y=h+(hall-h)*(k+1)*.5;
            prism(buffer(y),x+k*dx,z+k*dz,a,.13,wid,y,y+.14*MH,slab);
          }
        }
      } else if(e.kind==='gate') {
        for(let j=0;j<=n;j++){
          const d=(j-n/2)*1.52*MW;
          prism(buf,x-sa*d,z+ca*d,a,1.1,.26,h,h+1.14*MH,slab,blue);
        }
        link(x,z,Math.min(5,n*.85));
      } else {
        const shop=e.kind==='shop',l=shop?4.5:10,w=shop?3:7;
        if(!shop&&e.floor!==plan.hall){
          prism(buffer(lo),x,z,a,1.75,1.65,lo,hi,glass);
        }
        link(x,z,2.6);
        prism(buf,x,z,a,l,w,h-.35*MH,h,slab,light);
        if(shop){
          prism(buf,x,z,a,l,w,h,h+3.1*MH,[205,136,72],light);
          prism(buf,x-sa*w*MW,z+ca*w*MW,a,l,.1,h+.4*MH,h+2.4*MH,glass);
        }else for(const d of [-1,1])prism(buf,x-sa*d*w*MW,z+ca*d*w*MW,a,l,.22,h,h+1.1*MH,blue);
      }
    }
    for(const t of plan.transfers)if(t.kind==='direct'){
      const a=plan.platforms.find(p=>p.lid===t.a), b=plan.platforms.find(p=>p.lid===t.b);
      if(!a||!b)continue;
      const [x,z]=at(a),[u,v]=at(b),ha=deckHeight(a.floor),hb=deckHeight(b.floor);
      if(ha===hb)passage(x,z,u,v,ha,2.1);
      else if(Math.hypot(u-x,v-z)<.008)prism(buffer(Math.min(ha,hb)),x,z,a.angle,2,1.6,Math.min(ha,hb),Math.max(ha,hb),glass);
      else ramp(buffer(Math.min(ha,hb)),x,z,ha,u,v,hb,2*MW,blue);
    }
  }
  // 站内行人沿相同的标高行走。
  Metro3D.deckHeight=deckHeight;
  function undergroundStation(uB, sB, list, N, R) {
    // 换乘站分层（v3.4）：相交的线路上下错开（metro.js M.depthTiers，后修的更深），只有最浅一层的站台上方有站厅；
    // 深层站台保留本线扶梯。同向站台默认各自独立，显式配对才共享双岛。
    const skin=list[0].skin;
    const hh0 = CFG.metro.height.underground, floor = skin?skin.trim:N ? [92, 98, 110] : [214, 212, 204], plat = skin?shade(skin.base,N ? .62 : 1):N ? [118, 122, 132] : [226, 222, 212], hall = skin?shade(skin.base,N ? .72 : 1):N ? [104, 110, 122] : [232, 230, 224];
    const PL = 1.1 * MH, ul = list.filter(function (m) { return m.t === 'underground'; });
    if (!ul.length) return;
    const interchange = list.length > 1 || !!ul[0].s.xp;
    const topTier = ul.reduce(function (t, m) { return Math.min(t, m.tier || 0); }, 9);
    const depthOf = function (m) { return hh0 + CM.Metro.tierOffset('underground', m.tier || 0); };
    const hT = hh0 + CM.Metro.tierOffset('underground', topTier), CON = hT + 5.4 * MH, TOP = hT + 10.4 * MH, s0 = ul[0].s;
    const net = R && R.game ? R.game.net : null, lines = net && net.stations[s0.id] ? CM.Metro.stationLines(net, s0.id) : [];
    const ents = R && R.stationEntrances && net && net.stations[s0.id] ? R.stationEntrances(net, net.stations[s0.id], lines) : [];
    for (const m of ul) {
      const len = CM.Metro.platHalfOf(m.s, { id: m.tf },m.lid), ca = Math.cos(m.a), sa = Math.sin(m.a), off = m.off || 0, al = m.al || 0, cx = m.s.x + ca * al - sa * off, cz = m.s.y + sa * al + ca * off;
      const at = function (al, sd) { return [cx + ca * al - sa * sd, cz + sa * al + ca * sd]; }, col = m.col, glass = mixc(col, [255, 255, 255], 0.45), hh = depthOf(m), top = (m.tier || 0) === topTier;
      // 站台按站台形式（v3.9，Metro.platLayout）：岛式为中间一座站台、轨道在两侧（列车在站内向外分开），侧式为两侧站台，一岛两侧为三座站台；屏蔽门立在每处临轨边缘
      const LY = CM.Metro.platLayout(m.pf, m.tf, m.tcM, true, m.width), hwS = Math.max(0.046, (LY.out + 1.5) * MW);
      // 站台层：外壳、楼板、站台与屏蔽门（门楣为线路色）
      uB.box(cx, cz, ca, sa, len, hwS, hh - 1.2 * MH, hh + 4.8 * MH, mixc(col, [255, 255, 255], 0.55));
      sB.box(cx, cz, ca, sa, len, hwS, hh - 1.3 * MH, hh - 1.1 * MH, floor);
      for (const q of LY.plats) { const p = at(0, q[0] * MW); sB.box(p[0], p[1], ca, sa, len * 0.97, q[1] * MW, hh - 1.1 * MH, hh + PL, plat, shade(plat, 1.04)); }
      const screen=!m.s.design || m.screen;
      for (const x of LY.edges) {
        if (!screen) {
          const p=at(0,(x+edgeInward(LY,x)*.55)*MW);
          sB.box(p[0],p[1],ca,sa,len*.95,.22*MW,hh+PL,hh+PL+.04*MH,[246,190,75]);
          continue;
        }
        const d = edgeInward(LY, x), g = at(0, (x - d * .05) * MW);
        const lineCol = LY.inner && Math.abs(x) < LY.plats[1][0] ? m.innerCol : col;   // 门在站台边缘略向轨道一侧
        sB.box(g[0], g[1], ca, sa, len * 0.95, 0.0007, hh + PL, hh + PL + 2.1 * MH, LY.inner ? mixc(lineCol, plat, .68) : glass);
        sB.box(g[0], g[1], ca, sa, len * 0.95, 0.0012, hh + PL + 2.1 * MH, hh + PL + 2.5 * MH, lineCol);
        for (let k = -5; k <= 5; k++) {
          const p = at(k * len / 6, x * MW);
          sB.box(p[0], p[1], ca, sa, .12 * MW, .24 * MW, hh + PL, hh + PL + 2.1 * MH, shade(lineCol, .72));
        }
        const p = at(0, (x + d * .55) * MW);
        sB.box(p[0], p[1], ca, sa, len * .95, .22 * MW, hh + PL, hh + PL + .04 * MH, [246, 190, 75]);
      }
      // 扶梯：侧式、一岛两侧在两侧站台上，岛式在岛上并排两部。最浅一层：两端各一组扶梯上站厅；深层：在两线相交处的扶梯上到上层站台
      if (m.s.design) continue;
      const rx = m.pf === 'island' ? [-LY.plats[0][1] * 0.45, LY.plats[0][1] * 0.45] : LY.plats.filter(function (q) { return q[0]; }).map(function (q) { return q[0]; });
      for (const x of rx) {
        const sd = x < 0 ? -1 : 1, lat = x * MW;
        if (top) for (const e of [-1, 1]) { const p0 = at(e * len * 0.22, lat), p1 = at(e * len * 0.56, lat); ramp(sB, p0[0], p0[1], hh + PL, p1[0], p1[1], CON, 0.0045, mixc(col, [200, 204, 210], 0.6)); }
        else { const e = sd, p0 = at(e * 0.05, lat), p1 = at(e * 0.05 + e * Math.min(len * 0.5, 0.24), lat); ramp(sB, p0[0], p0[1], hh + PL, p1[0], p1[1], hT + PL, 0.0045, mixc(col, [200, 204, 210], 0.6)); }
      }
      if (top && LY.inner) {
        // 把站厅留在扶梯上端，中央开敞，俯视也能看见两座实体岛台与四股轨道。
        for (const e of [-1, 1]) {
          const p = at(e * len * .67, 0), hw = (LY.plats[1][0] + 2.5) * MW;
          sB.box(p[0], p[1], ca, sa, len * .122, hw, CON - .36 * MH, CON, hall);
          for (const [x] of LY.plats) {
            const b = at(e * len * .74, x * MW);
            sB.box(b[0], b[1], ca, sa, .42 * MW, .42 * MW, hh + PL, CON, shade(plat, .78));
            const c = at(e * len * .13, x * MW);
            sB.box(c[0], c[1], ca, sa, 1.7 * MW, .38 * MW, hh + PL, hh + PL + .55 * MH, shade(plat, .72));
          }
        }
      }
      if (!m.lead) continue;
      if (top && !LY.inner) {
        // 站厅层：外壳与楼板
        uB.box(cx, cz, ca, sa, len * 0.78, 0.075, CON, TOP, mixc(col, [255, 255, 255], 0.7));
        sB.box(cx, cz, ca, sa, len * 0.78, 0.075, CON - 0.2 * MH, CON, hall);
      }
      // 这条线的两处出入口：站厅端头（深层线接到站厅中央的换乘厅）→ 通道 → 出入口下的楼梯井，直通地面的出入口亭
      const mine = ents.filter(function (q) { return Math.abs(q.a - m.a) < 1e-6; });
      const pts = mine.length ? mine.map(function (q) { return [q.x, q.y, q.al]; }) : [[-0.72, 1], [0.72, -1]].map(function (e) { const c = at(len * e[0], 0.085 * e[1]); return [c[0], c[1], len * e[0]]; });
      for (const q of pts) {
        const a = at(U.clamp(q[2], -len * 0.76, len * 0.76), 0), dx = q[0] - a[0], dz = q[1] - a[1], L = Math.hypot(dx, dz) || 1e-6, ux = dx / L, uz = dz / L;
        if (!interchange) uB.box((a[0] + q[0]) / 2, (a[1] + q[1]) / 2, ux, uz, L / 2, 0.012, CON, CON + 3.2 * MH, mixc(col, [255, 255, 255], 0.65));
        if (!interchange) sB.box((a[0] + q[0]) / 2, (a[1] + q[1]) / 2, ux, uz, L / 2, 0.012, CON - 0.2 * MH, CON, hall);
        uB.box(q[0], q[1], ca, sa, 0.03, 0.02, CON, -0.003, mixc(col, [255, 255, 255], 0.5));
        ramp(sB, q[0] - ca * 0.024, q[1] - sa * 0.024, CON, q[0] + ca * 0.024, q[1] + sa * 0.024, -0.004, 0.009, N ? [130, 136, 146] : [206, 210, 214]);
      }
    }
  }
  let glowTex = null;
  const softGlow = function () {   // 柔和的径向光斑（中心亮、边缘渐隐）
    if (glowTex) return glowTex;
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); glowTex = new T.CanvasTexture(c); glowTex.colorSpace = T.NoColorSpace; return glowTex;
  };
  // 车站入口光晕（v3.4，夜里）：每处地下站出入口亭一团暖色的光（与地面出入口亭同一位置），地面 / 高架站的站厅处一团；
  // 只在推近、显示车站模型时出现。线网或年份变化时重建
  Metro3D.prototype.entGlow = function (R, C, on) {
    if (!on) { if (this.eg) this.eg.visible = false; return; }
    const key = C || null;
    if (!this.eg || this.egKey !== key || this.egY !== this.y) {
      const pos = [], col = [], net = R.game.net;
      if (C) C.stations.forEach(function (s, i) {
        if (!C.serviced[i]) return;
        const st = net.stations[s.id]; if (!st) return;
        const plan=st.design||st.finish, lit=plan?.style&&CM.StationDesign.palette(plan).light;
        const glow=lit?U.hex2rgb(lit).map(x=>x/255):null;
        if(plan?.decor)for(const e of plan.decor)if(e.kind==='lamp'&&e.floor>=0){
          pos.push(s.x+e.x*MW,deckHeight(e.floor)+4.26*MH,s.y+e.y*MW);
          col.push(...(glow||[1,.89,.64]));
        }
        if ((st.design || st.type === 'underground') && R.stationEntrances) { for (const q of R.stationEntrances(net, st, CM.Metro.stationLines(net, s.id))) { pos.push(q.x, 0.02, q.y); col.push(...(glow||[1, 0.78, 0.46])); } }
        else { pos.push(s.x, 0.03, s.y); col.push(...(glow||[0.95, 0.85, 0.62])); }
      });
      if (this.eg) { this.eg.removeFromParent(); this.eg.geometry.dispose(); }
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      if (!this.egMat) this.egMat = new T.PointsMaterial({ size: 0.16, map: softGlow(), vertexColors: true, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: false, fog: false });
      this.eg = new T.Points(geo, this.egMat); this.eg.renderOrder = 6; this.eg.frustumCulled = false; this.eg.name = 'station-entrance-glow';
      this.V.scene.add(this.eg); this.egKey = key; this.egY = this.y;
    }
    this.eg.visible = true;
    this.egMat.size = U.clamp(R.cam.zoom * 0.24, 9, 34) * (this.V.pr || 1);   // 屏幕像素：推近时变大
  };
  Metro3D.prototype.reset = function () {
    this.tiles.forEach((t) => this.dropTile(t)); this.tiles.clear(); this.recs.clear();
    this.segmentTiles = null;
    if (this.draftMesh) { this.draftMesh.removeFromParent(); this.draftMesh.geometry.dispose(); this.draftMesh = null; }
    if (this.growMesh) { this.growMesh.removeFromParent(); this.growMesh.geometry.dispose(); this.growMesh = null; }
    this.growItems = null; this.C = null; this.y = null; this.base = null; this.baseIds = null;
    this.V.geoVer++;
  };
  Metro3D.prototype.dispose = function () {
    this.reset();
    for (const m of [this.matS, this.matRail, this.matBlue, this.matUnder, this.matUnderSolid, this.matGrow, this.egMat]) if (m) m.dispose();
    if (this.eg) { this.eg.removeFromParent(); this.eg.geometry.dispose(); this.eg = null; }
    if (this.markers) {
      this.markers.removeFromParent();
      for (const mesh of [this.strips, this.dots]) { mesh.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); }
    }
    this.group.removeFromParent(); if (this.ugroup) this.ugroup.removeFromParent();
  };
  CM.Metro3D = Metro3D;
})(window.CM);
