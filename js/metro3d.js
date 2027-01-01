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
  function Buf(grow = true) { this.p = []; this.c = []; this.g = grow ? [] : null; this.al = 0; }
  Buf.prototype.v = function (x, y, z, col) {
    this.p.push(x, y, z);
    // 地下构件不播放地表升起动画，保留 RGB 字节交由显卡归一化。
    if (this.g) {
      this.c.push(col[0] / 255, col[1] / 255, col[2] / 255);
      this.g.push(this.al);
    } else this.c.push(col[0],col[1],col[2]);
    if (this.uv) this.uv.push(0, 0);
  };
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
    if (!this.p.length) return null;
    const c = this.g ? new Float32Array(this.c) : new Uint8ClampedArray(this.c);
    return { p:new Float32Array(this.p), c:this.g ? c : new Uint8Array(c.buffer), g:this.g && new Float32Array(this.g), uv:this.uv && new Float32Array(this.uv) };
  };
  // 每条道床一条连续带。横向坐标与里程都以米计，枕木密度不依赖折线的顶点数。
  function railBed(B, F, i0, i1, yOf, offset, col) {
    if (!B.uv) B.uv = new Array(B.p.length / 3 * 2).fill(0);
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
  function sweep(B, F, i0, i1, prof, edges, skip, shellStart, shellEnd) {
    let prev = null;
    for (let i = i0; i <= i1; i++) {
      const f = F[i], pr = prof(i), cur = new Array(pr.length);
      for (let k = 0; k < pr.length; k++) cur[k] = [f.x + f.nx * pr[k][0], pr[k][1], f.z + f.nz * pr[k][0]];
      B.al = f.al;
      if (prev && !(skip && skip(i))) {
        let a = prev, b = cur;
        // 只裁掉站内的隧道壳体。长直线可能仅有两个截面，在站端插值，不能整段跳过。
        if (shellStart !== undefined) {
          const d = F[i-1].d, span = f.d - d;
          if (d >= shellEnd || f.d <= shellStart || span <= 0) { prev = cur; continue; }
          if (d < shellStart || f.d > shellEnd) {
            const section = k => prev.map((p,j) => p.map((x,h) => U.lerp(x, cur[j][h], k)));
            if (d < shellStart) a = section((shellStart-d)/span);
            if (f.d > shellEnd) b = section((shellEnd-d)/span);
          }
        }
        for (const e of edges) B.quad(a[e[0]], a[e[1]], b[e[1]], b[e[0]], e[2]);
      }
      prev = cur;
    }
  }
  // 车站站台范围（沿线距离，格）：其中不放桥墩、接触网与护栏，由车站模型接替
  function stZone(net, id, fo, lid) {
    const s = net.stations[id];
    return !s || s.v || CM.Metro.platType(s, lid) === 'underground' ? 0 : CM.Metro.platHalfOf(s, fo, lid) * 1.02;
  }
  function mergeOf(list, key, grow = false) {
    let n = 0, first;
    for (const r of list) {
      const d = r && r[key];
      if (d) { n += d.p.length; first = d; }
    }
    if (!n) return null;
    if (n === first.p.length) return first;
    const m = n / 3, p = new Float32Array(n), c = new first.c.constructor(n), g = grow ? new Float32Array(m) : null;
    const uv = list.some(r => r && r[key] && r[key].uv) ? new Float32Array(m * 2) : null;
    let o = 0, og = 0;
    for (const r of list) {
      const d = r && r[key]; if (!d) continue;
      p.set(d.p, o); c.set(d.c, o); if (grow) g.set(d.g, og);
      if (d.uv) uv.set(d.uv, og * 2);
      o += d.p.length; og += d.p.length / 3;
    }
    return { p, c, g, uv };
  }
  // 合并主体与近景细节，用于通车升起动画。
  function flat(list) { const out = []; for (const r of list) if (r) { if (r.m) out.push({ m: r.m }); if (r.d) out.push({ m: r.d }); } return out; }
  function meshOf(d, mat, grow) {
    const geo = new T.BufferGeometry();
    const packed = d.c instanceof Uint8Array;
    geo.setAttribute('position', new T.BufferAttribute(d.p, 3)); geo.setAttribute('color', new T.BufferAttribute(d.c, 3, packed));
    if (d.uv) geo.setAttribute('uv', new T.BufferAttribute(d.uv, 2));
    if (grow) geo.setAttribute('gr', new T.BufferAttribute(d.g, 1));
    // 地下场景没有投影阴影，平面着色由片元导数提供法线。
    if (!packed || !mat.flatShading) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return new T.Mesh(geo, mat);
  }

  function Metro3D(V) {
    this.V = V; this.group = new T.Group(); this.group.name = 'metro-3d'; V.scene.add(this.group);
    this.ugroup = null; this.tiles = new Map(); this.recs = new Map(); this.sF = 0; this.on = false;
    this.stationTiles = [];
    this.stationItems = [];
    this.underPlans = new Map();
    this.details = new Map();
    this.detailBytes = 0;
    this.detailQueue = [];
    this.detailBuild = [];
    this.visibleHubs = [];
    this.detailSphere = new T.Sphere();
    this.detailTick = 0;
    this.fineBlend = 1;
    this.C = null; this.env = ''; this.baseIds = null; this.growMesh = null; this.growItems = null;
  }
  Metro3D.prototype.mats = function () {
    if (this.matS) return;
    this.matS = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide });
    this.matBlue = new T.MeshLambertMaterial({ color: 0x8cc4ff, transparent: true, opacity: 0.5, depthWrite: false, flatShading: true, side: T.DoubleSide });
    this.matDraftTunnel = this.matBlue.clone();
    this.matDraftRail = this.matBlue.clone();
    this.matUnder = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.38, depthWrite: false, flatShading: true, side: T.DoubleSide });
    // 地下车站的楼板、站台、楼梯与屏蔽门（v3.4）：近乎不透明，参与前后遮挡，透过半透明的站体外壳看得见
    this.matUnderSolid = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.92, flatShading: true, side: T.DoubleSide });
    // 地下构件均为平面或闭合实体，双面一次提交。站厅板和隧道保留透视，不重复渲染背面。
    this.matUnder.forceSinglePass = this.matUnderSolid.forceSinglePass = true;
    this.matNear = this.matUnderSolid.clone();
    this.matFine = this.matUnderSolid.clone();
    this.V.sight.patch(this.matNear);
    this.V.sight.patch(this.matFine);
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
    this.pendingDetails = 0;
    this.undergroundVisible = false;
    this.pendingTiles = 0;
    this.prefetchTiles = 0;
    const g = R.game, C = R.drawnC, cam = R.cam, V = this.V;
    this.on = !!g && !!C && CM.Settings.get('stationModels') !== false;
    if (!this.on) {
      this.group.visible = false;
      if (this.ugroup) this.ugroup.visible = false;
      if (this.eg) this.eg.visible = false;
      this.sF = 0; return;
    }
    this.mats();
    this.sF = this.factor(R);
    this.railDetail.value = U.smooth(U.clamp((cam.zoom - 110) / 180, 0, 1)) * 0.72;
    const y = g.clock ? g.clock.y : 2000;
    const env = [g.city.uid || 0, g.city.terrainVer || 0, R.themeName, CM.Accessibility.flag(), 'standard'].join('|');
    if (env !== this.env || g.city !== this.city) { this.reset(); this.env = env; this.city = g.city; }   // 换图、读档、换主题时整体重建（读档不播放通车动画）
    this.N = !!R.th.night; this.P = palette(this.N);
    const fleetVersion = g.fleet ? g.fleet.ver + ':' + g.fleet.trains.length : '';
    if (C !== this.C || y !== this.y || fleetVersion !== this.fleetVersion) {
      CM.Metro.withSegIndex([C.net], () => this.index(R, C, y, C !== this.C));
      this.fleetVersion = fleetVersion;
    }
    const vis = info.under < 0.97 && R.tEase > 0.5 && (info.bAlpha > 0.4 || (info.under > .02 && !R.layerFade)) && cam.zoom >= 34;
    const surface = 1 - U.smooth(U.clamp((info.under - .06) / .91, 0, 1));
    V.setFade(this.matS, surface); V.setFade(this.matRail, surface);
    const underground = U.smooth(U.clamp(info.under * 2.2, 0, 1));
    this.matUnder.opacity = (.38 - .16 * U.smooth(U.clamp((cam.zoom - 90) / 180, 0, 1))) * underground;
    this.matUnderSolid.opacity = .92 * underground;
    this.matDraftTunnel.opacity = .15 * underground;
    this.matDraftRail.opacity = .70 * underground;
    this.matBlue.opacity = .5 * surface;
    // 远景已有线路符号与站点，不再为全城小于几像素的隧道建立网格。
    const uvis = info.under > 0.02 && cam.zoom >= 44;
    this.group.visible = vis; this.group.scale.y = R.h3;
    if (V.actors) {
      if (!this.ugroup) { this.ugroup = new T.Group(); this.ugroup.name = 'metro-3d-under'; V.actors.underScene().add(this.ugroup); }
      this.ugroup.visible = uvis; this.ugroup.scale.y = R.h3 * U.smooth(cam.under) * R.underDepth;
    }
    if (vis || uvis) this.build(R);
    this.entGlow(R, C, vis && this.N);
    // 分块按与镜头的距离显示：近景细节（接触网、轨道、护栏）只在推近时画
    const far = V.dist * 3.2 + TILE, near = V.dist * 1.8 + TILE, det = cam.zoom >= 55;
    this.visibleHubs.length = 0;
    let changed = false;
    const set = function (o, on) { if (o && o.visible !== on) { o.visible = on; changed = true; } };
    this.tiles.forEach(t => {
      const d = tileDistance(t, cam);
      set(t.mesh, vis && d < far); set(t.dmesh, vis && det && d < near); set(t.umesh, uvis && d < far); set(t.usmesh, uvis && d < near * 1.4);
      if (t.usmesh?.visible || t.umesh?.visible) this.undergroundVisible = true;
      if (t.stations && t.usmesh?.visible && t.built === t.sig) this.visibleHubs.push(t);
    });
    this.updateDetails(R, underground);
    this.updateHubs(R);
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
    const oldTiles = this.tiles, tiles = new Map(), all = new Set(), adj = new Map(), grow = [];
    this.segmentTiles = new Map();
    this.stationTiles = new Array(C.stations.length);
    this.stationItems = new Array(C.stations.length);
    this.underPlans.clear();
    // 轨道样式（v3.6）：按线路配属车辆的车体型式（fleet.js），没配车的按制式
    const LF = CM.Fleet && CM.Fleet.lineForms ? CM.Fleet.lineForms(g) : null;
    const splits = CM.RailView.junctions(C);
    const prev = !draft && cChanged && this.baseIds && !CM.Settings.reducedMotion() ? this.baseIds : null;
    const ids = draft ? null : new Set();
    // 草案沿用分块与每帧构建预算。地表和地下分别加入对应场景，大批量调层也不截断。
    const add = (key, it) => {
      if(it.draft)key+=',draft';
      let t = tiles.get(key);
      if (!t) {
        const o = oldTiles.get(key), p = key.split(',');
        t = { key: key, draft: !!it.draft, items: [], cx: (+p[0] + 0.5) * TILE, cz: (+p[1] + 0.5) * TILE, mesh: o ? o.mesh : null, dmesh: o ? o.dmesh : null, umesh: o ? o.umesh : null, usmesh: o ? o.usmesh : null, built: o ? o.built : null, sig: '' };
        t.x0 = t.x1 = t.cx; t.z0 = t.z1 = t.cz;
        tiles.set(key, t);
      }
      t.items.push(it);
      if (it.kind === 'st') {
        this.stationTiles[it.i] = t;
        this.stationItems[it.i] = it;
        (t.stations || (t.stations = [])).push(it);
      }
      if (it.cs) {
        this.segmentTiles.set(it.id, t);
        // 长区段的中点可能完全落在视野外，剔除与排序用整段范围。
        for (const p of (it.cs.railG || it.cs.g).pts) {
          t.x0 = Math.min(t.x0, p[0]); t.x1 = Math.max(t.x1, p[0]);
          t.z0 = Math.min(t.z0, p[1]); t.z1 = Math.max(t.z1, p[1]);
        }
      }
    };
    C.segs.forEach(function (cs) {
      const s = cs.seg, L = C.net.lines[s.line]; if (!L || !cs.g || !cs.g.pts || cs.g.pts.length < 2) return;
      // 色带可按线路分别绘制，桥面、隧道、站间轨与桥墩只登记一次。
      if (cs.coHost && cs.coHost !== s.id) return;
      const p = (cs.railG || cs.g).pts, h = cs.railH || cs.h, n = p.length, era = CM.Agents.eraOf((s.built && s.built[0]) || y), hex = AXL.line(L);
      const A = C.net.stations[s.a], B = C.net.stations[s.b];
      const fm = CM.Fleet && CM.Fleet.formForLine ? CM.Fleet.formForLine(g, s.line, L, LF) : null, tf =fm && (fm.id === 'lrv' || fm.id === 'tram' || fm.id === 'apm' || fm.id === 'mono' || fm.id === 'brt' || fm.id === 'maglev') ? fm.id : 'metro', pan = !!(fm && fm.panto);
      let k = s.id + '|' + s.type + '|' + hex + '|' + era + '|' + tf + (pan ? 'p' : '') + '|' + (cs.shift || 0) + '|' + n + '|' + (cs.railG || cs.g).cum[n - 1].toFixed(4) + '|' + (A ? A.size + A.type + (A.v ? 'v' : '') + CM.Metro.platPhysicalLen(A,s.line) + CM.Metro.platForm(A,s.line) + '|' + (CM.StationDesign?.width(A,s.line)||0) + (CM.StationDesign?.flip(A,s.line)?'f':'') : '') + '|' + (B ? B.size + B.type + (B.v ? 'v' : '') + CM.Metro.platPhysicalLen(B,s.line) + CM.Metro.platForm(B,s.line) + '|' + (CM.StationDesign?.width(B,s.line)||0) + (CM.StationDesign?.flip(B,s.line)?'f':'') : '');   // 站台长度与形式（v3.9：岛式站处轨道分开）
      const split=splits.get(s.id);
      // 车站改为不停靠后，原来让给站体的隧道也需补回。
      k += '|' + Number(!!C.serviced[C.sIndex.get(s.a)]) + Number(!!C.serviced[C.sIndex.get(s.b)]);
      if (cs.coHost || cs.coApproach) k+='|'+[cs.coHost,cs.coAngleA,cs.coAngleB,split].join(',');
      for(const [st,host] of [[A,cs.coA],[B,cs.coB]]){
        const q=CM.StationDesign?.platform(st,host||s.line);
        if(q?.track)k+='|'+st.id+q.track+(q.end||1);
        if (host || q?.pf==='stackSide') k+='|'+[host,q?.floor,q?.angle,q?.pf,q?.width,q?.pl,st.pd?.[host]].join(',');
      }
      k += '|' + (A.xp || '') + '|' + (B.xp || '') + '|' + (fm ? fm.tc : 2.4) + '|' + JSON.stringify(CM.RailView.ends(C, cs));
      // 虚拟点和共线宿主可只改变局部坡段。按全段高度生成签名，避免复用旧桥面或隧道。
      let profile=2166136261;
      for(let i=0;i<n;i++)profile=Math.imul(profile^Math.round(h[i]*1e6),16777619);
      k+='|'+profile;
      for (let i = 0; i < n; i += Math.max(1, n >> 3)) k += '|' + p[i][0].toFixed(4) + ',' + p[i][1].toFixed(4) + ',' + h[i].toFixed(3);
      k += '|' + p[n - 1][0].toFixed(4) + ',' + p[n - 1][1].toFixed(4) + ',' + h[n - 1].toFixed(3);
      const sig = hash(k), it = { kind: 'seg', sig: sig, cs: cs, era: era, rgb: U.hex2rgb(hex), id: s.id, tf: tf, pan: pan, split, tc: (fm && fm.tc) || 2.4 };
      for (const id of [s.a, s.b]) adj.set(id, (adj.get(id) || '') + sig);
      all.add(sig);
      if (changed?.has(s.id)) it.draft=true;
      if (!draft) ids.add(s.id);
      if (prev && !prev.has(s.id)) { it.grow = true; grow.push(it); }
      const m = p[n >> 1]; add(tileKey(m[0], m[1]), it);
    });
    // 跟车预取仍允许用任意运营线的区段号查到同一块实体。
    for(const cs of C.segs.values())if(cs.coHost && cs.coHost!==cs.seg.id){
      const tile=this.segmentTiles.get(cs.coHost);
      if(tile)this.segmentTiles.set(cs.seg.id,tile);
    }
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
      if (draft && (!o || o.x !== s.x || o.y !== s.y || o.type !== s.type || o.size !== s.size || MT.platKey(o) + MT.platForm(o) + (o.xp || '') + (o.design||o.finish?hash(JSON.stringify(o.design||o.finish)):'') !== pk)) it.draft=true;
      if (!draft) ids.add(s.id);
      if (prev && !prev.has(s.id)) { it.grow = true; grow.push(it); }
      add(tileKey(s.x, s.y), it);
    }
    for (const k of Array.from(this.recs.keys())) if (!all.has(k)) this.recs.delete(k);
    for (const [k, entry] of this.details) if (!all.has(k)) this.dropDetail(k, entry);
    for (const [k, t] of oldTiles) if (!tiles.has(k)) this.dropTile(t);
    this.tiles = tiles; this.C = C; this.y = y;
    if (!draft) this.baseIds = ids;
    if (this.growMesh && cChanged) this.endGrow();
    if (grow.length) this.startGrow(R, grow);
    this.retile();
  };
  // 分块签名：正在升起的区段与车站先不并入（动画结束后再并入）
  Metro3D.prototype.retile = function () {
    this.tiles.forEach(function (t) { let s = ''; for (const it of t.items) if (!it.grow) s += it.sig; t.sig = hash(s); });
  };
  Metro3D.prototype.record = function (R, it) {
    let r = this.recs.get(it.sig);
    if (r === undefined) {
      if (it.kind === 'seg') r = this.buildSeg(R, it);
      else {
        const list = R.stationModelsOf(this.C, it.i, this.y);
        r = this.buildStation(R, it, list);
        if (r?.us) this.keepPlan(it.sig, list);
      }
      this.recs.set(it.sig, r);
    }
    return r;
  };
  // 详图与主体共享最近展开过的站台列表。换线网时丢弃引用，不把旧的车站留在缓存中。
  Metro3D.prototype.keepPlan = function (key, list) {
    this.underPlans.set(key, list);
    const cap = CM.frameBudget?.touch ? 24 : 64;
    if (this.underPlans.size > cap) this.underPlans.delete(this.underPlans.keys().next().value);
  };
  Metro3D.prototype.hasStation = function (C, i) {
    const t = this.stationTiles[i], it = this.stationItems[i];
    return !!(this.on && this.C === C && this.ugroup?.visible && t?.usmesh?.visible && t.built === t.sig &&
      !it.grow && this.recs.get(it.sig)?.us);
  };
  Metro3D.prototype.dropDetail = function (key, entry) {
    for (const mesh of [entry.near, entry.fine]) if (mesh) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.detailBytes -= entry.bytes;
    this.details.delete(key);
  };
  // 静态主体仍按街区合批。近景只在当前可见的站点追加网格，缩放、选站不改分块签名。
  Metro3D.prototype.updateDetails = function (R, underground) {
    const queue = this.detailQueue, cache = this.details, zoom = R.cam.zoom;
    const tick = ++this.detailTick, sel = CM.ui?.selection, selected = sel?.kind === 'station' ? sel.id : null;
    const mobile = CM.frameBudget?.touch, small = CM.frameBudget?.small;
    const busy = CM.frameBudget?.pressure === 2 || R.detail?.tier === 2;
    const moving = !!(R.interacting && !R.railFocus);
    const nearLimit = small ? 8 : mobile ? 14 : 32;
    const fineLimit = busy || small ? 2 : mobile ? 4 : 10;
    queue.length = this.detailBuild.length = 0;
    if (this.undergroundVisible && zoom > 90 && !R.layerFade) {
      const frustum = this.V.frustum, sphere = this.detailSphere, c = R.cam;
      for (const t of this.visibleHubs) {
        for (const it of t.stations) {
          if (it.grow || !this.recs.get(it.sig)?.us) continue;
          const s = this.C.stations[it.i];
          sphere.center.set(s.x, -.1 * R.underDepth, s.y);
          sphere.radius = s.design || s.po ? 2 : .8;
          if (frustum && !frustum.intersectsSphere(sphere)) continue;
          it.priority = selected === it.id ? -1 : (s.x-c.cx)**2 + (s.y-c.cy)**2;
          queue.push(it);
        }
      }
    }
    if (!queue.length && !cache.size) return;
    queue.sort((a, b) => a.priority - b.priority);
    // 拖图只淡出细碎摆件。停稳后恢复同一份几何，不用重新生成车站。
    this.fineBlend = moving ? 0 : CM.Settings.reducedMotion() ? 1 : Math.min(1, this.fineBlend + (R.dt || .016)*7);
    this.matNear.opacity = .96 * underground * U.smooth(U.clamp((zoom-90)/60,0,1));
    this.matFine.opacity = this.matNear.opacity * this.fineBlend;
    this.matNear.depthWrite = this.matNear.opacity > .5;
    this.matFine.depthWrite = this.matFine.opacity > .5;
    const build = this.detailBuild;
    for (let i=0; i<Math.min(nearLimit, queue.length); i++) {
      const it = queue[i], key = it.sig;
      let entry = cache.get(key);
      if (!entry) {
        entry = { bytes:0 };
        cache.set(key, entry);
      }
      entry.tick = tick;
      if (entry.near) entry.near.material = it.draft ? this.matDraftRail : this.matNear;
      if (entry.fine) entry.fine.material = it.draft ? this.matDraftRail : this.matFine;
      entry.showFine = !moving && i < fineLimit && (it.id === selected || zoom >= (small ? 360 : 290));
      if (entry.near === undefined || (entry.showFine && entry.fine === undefined)) build.push(it);
    }
    // 基础分块与焦点附近优先。时间不足时仍推进一项，避免低端手机长期看不到已选站的模型。
    if (build.length && !this.pendingTiles && !moving) {
      const start = performance.now(), cap = busy || mobile ? 1 : 2;
      const deadline = start + R.core.allowance(cap, .2);
      let done = 0;
      const fill = () => {
        for (const it of build) {
          const entry = cache.get(it.sig);
          for (const level of ['near','fine']) {
            if (entry[level] !== undefined || (level === 'fine' && !entry.showFine)) continue;
            if (done && (performance.now() >= deadline || done >= (mobile ? 2 : 6))) return;
            let list = this.underPlans.get(it.sig);
            if (!list) {
              list = R.stationModelsOf(this.C, it.i, this.y);
              this.keepPlan(it.sig, list);
            }
            const buf = this.buildUnderDetail(R, it, level, list);
            if (buf) {
              const mesh = meshOf(buf, it.draft ? this.matDraftRail : level === 'fine' ? this.matFine : this.matNear);
              this.ugroup.add(mesh);
              entry[level] = mesh;
              for (const a of Object.values(mesh.geometry.attributes)) {
                entry.bytes += a.array.byteLength;
                this.detailBytes += a.array.byteLength;
              }
            } else entry[level] = null;
            done++;
          }
        }
      };
      // 通常在主体阶段已经展开图纸，不为复用的网格再扫描一次全网区段。
      if (build.every(it => this.underPlans.has(it.sig))) fill();
      else CM.Metro.withSegIndex([this.C.net], fill);
      R.core.charge(start);
    }
    // 此帧正在看的模型固定，离屏仅保留近期浏览的少量车站。单独释放几何，共用材质不重复销毁。
    const bytes = (small ? 4 : mobile ? 8 : 20) * 1048576;
    for (const [key, entry] of cache) {
      const on = entry.tick === tick;
      if (entry.near) entry.near.visible = on;
      if (entry.fine) entry.fine.visible = on && entry.showFine;
      if (on && (entry.near === undefined || (entry.showFine && entry.fine === undefined))) this.pendingDetails++;
      if (!on && (cache.size > nearLimit * 2 || this.detailBytes > bytes || tick-entry.tick > 300)) this.dropDetail(key, entry);
    }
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
    if (m) { t.mesh = meshOf(m, t.draft ? this.matBlue : this.matS); t.mesh.castShadow = !t.draft; t.mesh.visible = false; this.group.add(t.mesh); }
    if (d) { t.dmesh = meshOf(d, t.draft ? this.matBlue : this.matRail); t.dmesh.castShadow = !t.draft; t.dmesh.visible = false; this.group.add(t.dmesh); }
    if (u && this.ugroup) { t.umesh = meshOf(u, t.draft ? this.matDraftTunnel : this.matUnder); t.umesh.renderOrder = 1; t.umesh.visible = false; this.ugroup.add(t.umesh); }
    if (us && this.ugroup) { t.usmesh = meshOf(us, t.draft ? this.matDraftRail : this.matUnderSolid); t.usmesh.visible = false; this.ugroup.add(t.usmesh); }
    t.built = t.sig; this.V.geoVer++;
  };
  Metro3D.prototype.dropTile = function (t) {
    for (const k of ['mesh', 'dmesh', 'umesh', 'usmesh']) { const o = t[k]; if (o) { o.removeFromParent(); o.geometry.dispose(); t[k] = null; } }
    t.built = null;
  };
  // 通车：新建的区段与车站沿线升起（约 1.7 秒），结束后并入各分块
  Metro3D.prototype.startGrow = function (R, items) {
    const list = []; CM.Metro.withSegIndex([this.C.net], () => { for (const it of items) list.push(this.record(R, it)); });
    const m = mergeOf(flat(list), 'm', true);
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
    const za = stZone(net, seg.a, fo, cs.coA || seg.line), zb = stZone(net, seg.b, fo, cs.coB || seg.line);
    const stA = net.stations[seg.a], stB = net.stations[seg.b];
    const [forkA,forkB]=it.split||[0,0];
    const throat = (st,lid) => st.v ? 0 : MT.platHalfOf(st,fo,lid)+CM.StationDesign.reserveLength({pf:MT.platForm(st,lid)})*MW;
    const xa = forkA ? throat(stA,cs.coA) : 0, xb = forkB ? throat(stB,cs.coB) : 0;
    // 分岔口的轨面连续贯通，两股道分离后再装护栏和立柱。站内重合部分只铺主股道。
    const noPierA = forkA ? xa+.32 : za, noPierB = forkB ? xb+.32 : zb;
    const inSt = d => d < noPierA || d > Lsum - noPierB;
    const skipSt = i => inSt((F[i - 1].d + F[i].d) / 2);
    const clipA = forkA===2 ? Math.min(xa,Lsum*.48) : 0, clipB = forkB===2 ? Math.min(xb,Lsum*.48) : 0;
    // 两层叠侧在平面轴线上重合，轨顶高程按行车方向分别取样。
    const stacked = F.some(f=>f.deckRise);
    const railY = (i,side) => CM.RailView.trackHeight(F[i],side)-F[i].h;
    const sp = i => F[i].spread;
    const mB = new Buf(), dB = new Buf(), uB = new Buf(false), sB = new Buf(false);
    // 按相邻截面间的中点分段，两个方向共用同一洞口，避免敞口端与隧道间缺一整段轨面。
    const runs = [];
    for (let i = 1; i < n; i++) {
      const h = (hs[i-1] + hs[i]) * 0.5, a = F[i-1], b = F[i];
      if(b.d<=clipA || a.d>=Lsum-clipB)continue;
      // B1 轨面约为 -0.06，Float32 量化后仍为地下隧道，不能误作敞口段在地面重画。
      const kind = h > FLAT ? 'R' : h >= -FLAT ? (city.waterDistAt((a.x+b.x)/2, (a.z+b.z)/2) < 0 ? 'W' : 'G') : h > TROUGH+1e-6 ? 'T' : 'B';
      const last = runs[runs.length-1];
      if (last && last[0] === kind) last[2] = i;
      else runs.push([kind, i-1, i]);
    }
    const top = S.top * MW / 2, bot = S.bot * MW / 2, dep = S.depth * MH, fas = S.fascia * MH;
    const halfBeam = tf === 'maglev' ? MT.maglevHalfBeam() : 0.425;
    const body = S.mat === 'brick' ? P.brick : S.mat === 'white' ? P.white : P.conc, deck = shade(body, 0.9), soffit = shade(body, 0.78);
    const band = S.mat === 'brick' ? shade(P.brick, 0.82) : col, par = S.mat === 'brick' ? shade(P.brick, 0.92) : shade(body, 0.96);
    const tracks = function (B, i0, i1, baseY, skip) {
      for (const sd of [-1, 1]) {
        const oo = i => CM.RailView.trackOffset(F[i],sd,TO);
        const yOf = stacked ? i=>baseY(i)+railY(i,sd) : baseY;
        // 越行站内侧正线按相同的区段切片铺设，坡道与通过列车共用截面。
        if(stA.design||stB.design)for(let j=i0;j<i1;j++){
          if(F[j].pass==null&&F[j+1].pass==null)continue;
          const first=j;
          while(j+1<i1&&(F[j+1].pass!=null||F[j+2].pass!=null))j++;
          railBed(B,F,first,j+1,yOf,()=>sd*TO,P.track);
        }
        if (tf === 'brt') {   // 专用道与两侧白色边线共用路面网格
          sweep(B, F, i0, i1, i => { const y = yOf(i), o = oo(i); return [[(o - 1.75) * MW, y], [(o - 1.63) * MW, y], [(o + 1.63) * MW, y], [(o + 1.75) * MW, y]]; }, [[0, 1, P.white], [1, 2, P.mast], [2, 3, P.white]], skip);
        } else if (tf === 'mono' || tf === 'maglev') {   // 跨座式单轨：轨道梁顶面与梁身上部（下部埋在槽底或地面以下）
          sweep(B, F, i0, i1, function (i) { const y = yOf(i), o = oo(i); return [[(o - halfBeam) * MW, y], [(o + halfBeam) * MW, y], [(o + halfBeam) * MW, y - 1.2 * MH], [(o - halfBeam) * MW, y - 1.2 * MH]]; }, [[0, 1, P.pad], [1, 2, P.guide], [3, 0, P.guide]], skip);
        } else if (tf === 'apm') {   // 胶轮导轨：两条混凝土走行面，中间一条导向轨
          for (const r of [-0.95, 0.95]) sweep(B, F, i0, i1, function (i) { const y = yOf(i) + 0.1 * MH, o = oo(i); return [[(o + r - 0.32) * MW, y], [(o + r + 0.32) * MW, y]]; }, [[0, 1, P.pad]], skip);
          sweep(B, F, i0, i1, function (i) { const y = yOf(i), o = oo(i); return [[(o - 0.14) * MW, y], [(o - 0.14) * MW, y + 0.4 * MH], [(o + 0.14) * MW, y + 0.4 * MH], [(o + 0.14) * MW, y]]; }, [[0, 1, P.guide], [1, 2, P.guide], [2, 3, P.guide]], skip);
        } else if (tf === 'tram') {   // 嵌入式轨道：轨面与路面齐平，只露出两条钢轨；地面供电的两轨之间另有一条分段供电轨
          for (const r of [-0.72, 0.72]) sweep(B, F, i0, i1, function (i) { const y = yOf(i), o = oo(i); return [[(o + r - 0.08) * MW, y], [(o + r + 0.08) * MW, y]]; }, [[0, 1, P.rail]], skip);
          if (!pan) sweep(B, F, i0, i1, function (i) { const y = yOf(i), o = oo(i); return [[(o - 0.2) * MW, y], [(o + 0.2) * MW, y]]; }, [[0, 1, P.guide]], skip);
        } else {
          railBed(B, F, i0, i1, yOf, oo, P.track);
          // 在支线道岔口补尖轨和护轨，沿分岔轨实测截面渐开，保持地面与地下表现一致。
          if (forkA===2 || forkB===2) {
            const switchPiece=(i,reverse)=>{
              const u=U.clamp(((reverse?Lsum-cum[i]-xb:cum[i]-xa)/MW-6)/28,0,1);
              const offset=oo(i)+sd*(.72-.33*u),y=yOf(i)+.065*MH;
              return [[(offset-.07)*MW,y],[(offset+.07)*MW,y]];
            };
            for(const reverse of [false,true]){
              if((reverse?forkB:forkA)!==2)continue;
              const origin=reverse?Lsum-xb:xa;
              sweep(B,F,i0,i1,i=>switchPiece(i,reverse),[[0,1,P.white]],i=>{
                const x=((F[i-1].d+F[i].d)*.5-origin)*(reverse?-1:1);
                return x<6*MW||x>34*MW;
              });
            }
          }
          if (tf === 'lrv' && !pan) sweep(B, F, i0, i1, function (i) { const y = yOf(i) + 0.15 * MH, o = oo(i); return [[(o + sd * 1.1) * MW, y], [(o + sd * 1.35) * MW, y]]; }, [[0, 1, P.guide]], skip);   // 第三轨
        }
      }
    };
    // 接触线：每条轨道上方一根（轻轨与有轨电车的架空供电）
    const wires = function (i0, i1, yOf) {
      for (const sd of [-1, 1]) sweep(dB, F, i0, i1, i => {
        const y = yOf(i) + 5.6 * MH + railY(i,sd), o = sd * (TO + sp(i)) * F[i].side * MW;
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
        fn(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u, ca, sa, hs[k - 1] + (hs[k] - hs[k - 1]) * u,
           U.lerp(a.spread,b.spread,u), U.lerp(a.deckRise,b.deckRise,u), d);
      }
    };
    const masts = function (i0, i1, ground) {
      if (!S.mast) return;
      along(i0, i1, (tf === 'metro' ? 50 : 40) * MW, 20 * MW, function (x, z, ca, sa, h, spread, rise) {
        if (Math.abs(rise) > .25*MH) return;
        const base = ground ? 0.45 * MH : Math.max(0, h), off = (ground ? TO + 1.9 : 0) * MW + (ground ? 0 : top - 0.55 * MW) + spread * MW;
        for (const sd of [-1, 1]) dB.box(x - sa * off * sd, z + ca * off * sd, ca, sa, 0.15 * MW, 0.15 * MW, base, base + 6.6 * MH, P.mast);
        dB.box(x, z, ca, sa, 0.12 * MW, off, base + 6.1 * MH, base + 6.4 * MH, P.mast);
        for (const sd of [-1, 1]) {
          const dx = sd * (TO + spread) * MW;
          dB.box(x - sa * dx, z + ca * dx, ca, sa, .11 * MW, .10 * MW, base + 5.6 * MH, base + 6.15 * MH, P.wire);
        }
      });
      wires(i0, i1, function (i) { return ground ? 0.45 * MH : Math.max(0, hs[i]); });
    };
    // 有轨电车的架空供电：两线中间一根立柱，横臂伸到两条轨道上方，挂接触线
    const poles = function (i0, i1) {
      along(i0, i1, 35 * MW, 15 * MW, function (x, z, ca, sa, h, spread) {
        dB.box(x, z, ca, sa, 0.13 * MW, 0.13 * MW, 0, 6.5 * MH, P.mast);
        dB.box(x, z, ca, sa, 0.07 * MW, (TO + 0.35 + spread) * MW, 5.9 * MH, 6.1 * MH, P.mast);
        for (const side of [-1, 1]) {
          const dx = side * (TO + spread) * MW;
          dB.box(x - sa * dx, z + ca * dx, ca, sa, .09 * MW, .09 * MW, 5.6 * MH, 5.95 * MH, P.wire);
        }
      });
      wires(i0, i1, function () { return 0; });
    };
    for (const r of runs) {
      const k = r[0], i0 = r[1], i1 = r[2];
      if (i1 <= i0) continue;
      if ((k === 'R' || k === 'W') && (tf === 'mono' || tf === 'maglev')) {
        // 跨座式单轨的高架：两根轨道梁（顶面即走行面，列车骑在梁上），每隔约 22 m 一座 T 形墩，盖梁托住两根梁；水上的低桥同样只露出两根梁
        const bh = (tf === 'maglev' ? 1.9 : 1.5) * MH, beam = shade(body, 0.97), bsoft = shade(body, 0.8);
        mB.al = 0;
        for (const sd of [-1, 1]) sweep(mB, F, i0, i1, function (i) { const h = Math.max(0, hs[i]) + (k === 'W' ? 0.04 * MH : 0), yb = k === 'W' ? h - bh : Math.max(0, h - bh), o = sd * (TO + sp(i)) * F[i].side; return [[(o - halfBeam) * MW, h], [(o + halfBeam) * MW, h], [(o + halfBeam) * MW, yb], [(o - halfBeam) * MW, yb]]; }, [[0, 1, tf === 'maglev' ? P.white : deck], [1, 2, beam], [2, 3, bsoft], [3, 0, beam]]);
        if (k === 'R') along(i0, i1, 22 * MW, 11 * MW, function (x, z, ca, sa, h, spread) {
          const yb = h - bh; if (yb < 1.6 * MH) return;
          const ch = 1.1 * MH; mB.al = 0;
          mB.box(x, z, ca, sa, 0.75 * MW, (TO + 0.75 + spread) * MW, yb - ch, yb, body);   // 盖梁
          mB.box(x, z, ca, sa, 0.7 * MW, 0.8 * MW, 0, yb - ch, body, soffit);   // 墩柱
          dB.box(x, z, ca, sa, 1.05 * MW, 1.2 * MW, 0, 0.5 * MH, soffit, deck);
        });
      } else if (k === 'G' && (tf === 'mono' || tf === 'maglev')) {
        // 地面段：浅槽里的两根轨道梁，梁顶略高出地面，两侧矮墙
        const ew = (TO + 1.4) * MW, wl = shade(P.conc, 0.88);
        sweep(mB, F, i0, i1, function (i) { const w = ew + sp(i) * MW; return [[-w, 0.02 * MH], [w, 0.02 * MH]]; }, [[0, 1, P.floor]]);
        tracks(dB, i0, i1, function () { return 0.3 * MH; });
        sweep(dB, F, i0, i1, function (i) { const w = ew + sp(i) * MW; return [[-w, 0], [-w, 1.2 * MH], [w, 0], [w, 1.2 * MH]]; }, [[0, 1, wl], [2, 3, wl]], skipSt);
      } else if (k === 'R') {
        // 桥面：上为桥面、两侧为线路色边梁、下为梁身；离地太低处（引桥起坡段）改为实心挡墙；岛式车站处桥面随轨道加宽
        const prof = function (i) { const h = Math.max(0, hs[i]), tp = top + sp(i) * MW, solid = h - dep < 2.6 * MH, yb = solid ? 0 : h - dep, wb = solid ? tp : bot, yf = Math.max(yb, h - fas); return [[-tp, h], [tp, h], [tp, yf], [wb, yb], [-wb, yb], [-tp, yf]]; };
        mB.al = 0;
        if (stacked) {
          // 叠侧站的两股道各有桥面；站外错层坡道渐变回同一断面。
          for (const sd of [-1,1]) {
            sweep(mB,F,i0,i1,i=>{
              const h=CM.RailView.trackHeight(F[i],sd), bottom=Math.max(0,h-dep);
              const outer=sd*(top+sp(i)*MW), inside=sd*Math.min(0,TO+sp(i)-2.25)*MW;
              return [[inside,h],[outer,h],[outer,bottom],[inside,bottom]];
            },[[0,1,deck],[1,2,band],[2,3,soffit],[3,0,body]]);
            sweep(mB,F,i0,i1,i=>{
              const h=CM.RailView.trackHeight(F[i],sd),w=sd*(top+(sp(i)-.25)*MW);
              return [[w,h],[w,h+MH]];
            },[[0,1,par]],skipSt);
          }
        } else {
          sweep(mB, F, i0, i1, prof, [[0, 1, deck], [1, 2, band], [2, 3, body], [3, 4, soffit], [4, 5, body], [5, 0, band]]);
          const pw = top - 0.25 * MW;
          sweep(mB, F, i0, i1, function (i) { const h = Math.max(0, hs[i]), w = pw + sp(i) * MW; return [[-w, h], [-w, h + 1 * MH], [w, h], [w, h + 1 * MH]]; }, [[0, 1, par], [2, 3, par]], skipSt);
        }
        tracks(dB, i0, i1, function (i) { return Math.max(0, hs[i]) + 0.04 * MH; });
        // 桥墩（水中跨度放大）：早期为满宽砖墩（连成拱廊），未来为上部外扩的独柱，其余为柱身加盖梁
        along(i0, i1, S.span * MW, S.span * MW * 0.5, function (x, z, ca, sa, h, spread, rise, d) {
          const yb = h + Math.min(rise,0) - dep; if (yb < 2.6 * MH) return;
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
      } else if (k === 'G' && (tf === 'tram' || tf === 'brt')) {
        // 有轨电车：轨道嵌在铺面里、与路面齐平（现代线路为草坪轨道），两侧路缘，不设护栏
        const bed = tf === 'brt' ? P.mast : it.era === 'current' || it.era === 'future' ? P.grass : P.pave, ew = (TO + 1.6) * MW, cw = 0.25 * MW;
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
    const cut = (s,lid) => !s.v && MT.platType(s,lid) === 'underground' &&
      this.C.serviced[this.C.sIndex.get(s.id)] ? Math.min(Lsum*.48, MT.platHalfOf(s,fo,lid)) : 0;
    const shellStart = cut(stA, cs.coA || seg.line), shellEnd = Lsum - cut(stB, cs.coB || seg.line);
    for (let i = 0; i < runs.length; i++) {
      const [kind, first, last] = runs[i];
      if (kind !== 'B' && kind !== 'T') continue;
      // 隧道内的轨面按相同里程生成，接入两端站台。外壳保留半透明以便观察列车。
      tracks(sB, first, last, j => hs[j] + 0.04 * MH);
      sweep(uB, F, first, last, j => {
        const h = hs[j]+Math.min(F[j].deckRise,0), w = (4.6 + sp(j)) * MW;
        const roof = Math.min(hs[j]+Math.max(F[j].deckRise,0)+5.4*MH, -0.001);
        return [[-w, h - 1.2 * MH], [w, h - 1.2 * MH], [w, roof], [-w, roof]];
      }, [[0, 1, shade(tun, 0.8)], [1, 2, tun], [2, 3, tun], [3, 0, tun]], null, shellStart, shellEnd);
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
  Metro3D.prototype.buildStation = function (R, it, list=R.stationModelsOf(this.C,it.i,this.y)) {
    const C = this.C, N = this.N;
    if (!list.length) return null;
    const mB = new Buf(), dB = new Buf(), uB = new Buf(false), sB = new Buf(false);
    const rec = { rec: function (q, h0, h1, wall, top) { mB.prism(q, h0, h1, wall, top); }, shadowBlur: 0, shadowColor: '' };
    R.paintStationModels(rec, list, N);
    platformDetails(dB, list, N);
    if (list[0].s.design) designStation(mB, sB, uB, list, N);
    undergroundStation(uB, sB, list, N, R, C.net);
    stationExtras(dB,sB,list,C.net,N);
    return { m: mB.out(), d: dB.out(), u: uB.out(), us: sB.out() };
  };

  // 追加几何沿用主网格的轨位与米制图纸，不创建预览场景、模拟或额外光源。
  Metro3D.prototype.buildUnderDetail = function(R,it,level,list=R.stationModelsOf(this.C,it.i,this.y)) {
    const C=this.C;
    if(!list.length)return null;
    const B=new Buf(false),fine=level==='fine';
    if(list[0].s.design)designStation(null,B,null,list,this.N,level);
    for(const m of list)if(m.t==='underground')underPlatform(B,m,C.net,this.N,fine);
    if(fine)stationOrnaments(B,list,C.net,this.N,true);
    return B.out();
  };

  // 地面与高架站台的警示带、候车凳、雨棚纵向采光带及横向分缝。
  function edgeInward(ly, x) {
    // 一岛一侧并不对称。以临轨边所属的实体站台判断警示带朝向。
    for (const [c,half] of ly.plats) if (Math.abs(Math.abs(c-x)-half)<.001) return c>x?1:-1;
    return Math.sign(x);
  }
  function platformDetails(B, list, N) {
    const pale = N ? [148, 161, 172] : [227, 235, 241], warn = N ? [210, 166, 60] : [244, 191, 65];
    for (const m of list) {
      if (m.t === 'underground') continue;
      const ly = m.ly || CM.Metro.platLayout(m.pf, m.tf, m.tcM, false, m.width,m.deck), len = CM.Metro.platHalfOf(m.s, { id: m.tf },m.lid);
      const h = m.t === 'elevated' ? CFG.metro.height.elevated + CM.Metro.tierOffset(m.t, m.tier) : 0;
      const level = h + (m.tf === 'tram' ? .3 : m.tf === 'brt' ? .72 : m.tf ? .9 : 1.1) * MH;
      const ca = Math.cos(m.a), sa = Math.sin(m.a);
      const box = (d, x, l, w, y0, y1, c) => {
        const u = d + (m.al || 0), v = x * MW + (m.off || 0);
        B.box(m.s.x + u * ca - v * sa, m.s.y + u * sa + v * ca, ca, sa, l, w * MW, y0, y1, c);
      };
      const screen=m.screen;
      if (screen && !(ly.inner || ly.tracks)) for(const x of ly.edges) {
        box(0,x,len*.95,.12,level,level+1.12*MH,[116,162,182]);
        box(0,x,len*.95,.15,level+1.12*MH,level+1.28*MH,m.col);
      }
      if (!m.tf) {
        for (const x of ly.edges) {
          const side = edgeInward(ly, x);
          box(0, x + side * .45, len * .99, .22, level, level + .04 * MH, warn);
        }
        const high = m.t === 'elevated', roof = h + (high ? 9 : 7.8) * MH, half = len * (high ? 1.02 : .82);
        if (ly.inner || ly.tracks) {
          // 双岛分棚。内、外轨分别用自己的线路色标出门楣和檐口。
          for (const [x, hw] of ly.plats) {
            box(0, x, len * .7, .65, roof, roof + .18 * MH, pale);
            for (const side of [-1, 1]) {
              const e = x + side * hw, col = Math.abs(e) < Math.abs(x) ? m.innerCol : m.col;
              box(0, x + side * hw * .72, len * .72, .2, roof - .55 * MH, roof + .14 * MH, col);
              if ((m.s.design && !screen) || !ly.edges.some(edge=>Math.abs(edge-e)<.001)) continue;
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

  // 出入口、上下层扶梯和直连通道共用斜板，两侧栏杆沿坡度连接。
  function ramp(B, x0, z0, y0, x1, z1, y1, hw, col) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1, nx = -dz / L * hw, nz = dx / L * hw, th = 0.25 * MH, side = shade(col, 0.82);
    const a = [x0 + nx, y0, z0 + nz], b = [x1 + nx, y1, z1 + nz], c = [x1 - nx, y1, z1 - nz], d = [x0 - nx, y0, z0 - nz];
    B.quad(a, b, c, d, col);
    B.quad([a[0], y0 - th, a[2]], [b[0], y1 - th, b[2]], b, a, side); B.quad(d, c, [c[0], y1 - th, c[2]], [d[0], y0 - th, d[2]], side);
    // 扶梯两侧的扶手（线路色细条）
    for (const q of [[a, b], [d, c]]) B.quad(q[0], q[1], [q[1][0], q[1][1] + 1.1 * MH, q[1][2]], [q[0][0], q[0][1] + 1.1 * MH, q[0][2]], shade(col, 0.7));
  }
  // 与设计器共用米制构件。楼板按车站实际层高插值，连廊近端服从本站 B1 的特殊标高。
  function hubMesh(item,solid,glass) {
    const {q,st,p,r}=item, gap=10, body=new Buf(false),shell=new Buf(false), H=CM.HubLinks;
    const ox=st?.x||0,oz=st?.y||0;
    function height(z,x,y){
      const f=Math.floor(z/gap),t=z/gap-f;
      const at=n=>{
        if(!r||n!==-1)return deckHeight(n);
        const a=Math.hypot(x,y),b=Math.hypot(x-r.end.x,y-r.end.y);
        return U.lerp(deckHeight(n,p),deckHeight(n),a/(a+b||1));
      };
      return at(f)*(1-t)+at(f+1)*t;
    }
    const meshes=[];
    CM.HubView.solid({...item,linkOnly:!!r,built:true,roof:false},p||{hall:-1},{
      gap,level:null,low:true,visible:()=>true,
      box(a,u,v,z,w,d,h,color,_,order,alpha,important,shape){
        if(w<=0||d<=0||h<=0)return;
        const {x,y}=H.local(a,u,v),x0=ox+x*MW,z0=oz+y*MW;
        const base=height(z,x,y),top=height(z+h,x,y);
        const buf=alpha<.7||!r&&w*d>120&&z>=-1?shell:body;
        const rgb=U.hex2rgb(color),wall=shade(rgb,.79);
        if(shape==='round'&&w>1.5){
          const poly=[];
          for(let i=0;i<20;i++){
            const t=i*Math.PI/10,b=H.local(a,u+w*Math.cos(t),v+d*Math.sin(t));
            poly.push([ox+b.x*MW,oz+b.y*MW]);
          }
          buf.prism(poly,base,top,wall,rgb);
        }else buf.box(x0,z0,a.c,a.s,w*MW,d*MW,base,top,wall,rgb);
      },
      beam([x,y,z],[u,v,h],width,color){
        ramp(body,ox+x*MW,oz+y*MW,height(z,x,y),ox+u*MW,oz+v*MW,height(h,u,v),width*.5*MW,U.hex2rgb(color));
      }
    });
    for(const [buf,mat] of [[body,solid],[shell,glass]]){
      const data=buf.out();if(!data)continue;
      const mesh=meshOf(data,mat);
      mesh.name=item.key;mesh.renderOrder=buf===shell?1:0;meshes.push(mesh);
    }
    return meshes;
  }
  function releaseHub(item){
    for(const mesh of item.meshes||[]){mesh.removeFromParent();mesh.geometry.dispose();}
    item.meshes=null;
  }
  Metro3D.prototype.updateHubs = function(R) {
    const H=CM.HubLinks,g=R.game,city=g.city,cam=R.cam;
    if(!H||!CM.HubView||!CM.HubSites[city.mapId]||city.nativePhase!=null||!this.ugroup)return;
    const on=this.ugroup.visible&&cam.zoom>=98&&!R.layerFade;
    if(!on&&!this.hubParts)return;
    const year=H.year(g),month=Math.round(year*12),C=this.C;
    let changed=false;
    if(on&&(this.hubNetwork!==C||this.hubMonth!==month||this.hubVer!==g.netVersion)){
      const prev=this.hubParts,next=new Map();
      const add=(key,item,x,y,radius,signature)=>{
        const old=prev?.get(key);
        if(old&&old.signature===signature){next.set(key,old);return;}
        next.set(key,{key,...item,x,y,radius,signature});
      };
      for(const q of H.buildings(city,year)){
        const k=H.key(q);
        add('hub:'+k,{q},q.x*MW,q.y*MW,Math.hypot(q.w,q.d)*MW*.72+(q.wings?.length?1.5:.25),
          [q.form,q.x,q.y,q.angle,q.room.floor,q.upper].join('|'));
      }
      for(const st of C.stations){
        const p=st.design;if(!p?.hubs?.length)continue;
        for(const link of H.active(city,st,p,year)){
          const {q,l,r}=link;
          const draft=C!==g.compiled;
          add('link:'+st.id+':'+H.key(q),{...link,st,p,draft},st.x+r.end.x*MW*.5,st.y+r.end.y*MW*.5,
            .45+r.meters*MW*.5,[st.x,st.y,r.end.x,r.end.y,r.end.floor,l.belt,l.bend,l.level,l.kit,deckHeight(p.hall,p),deckHeight(-1,p),draft].join('|'));
        }
      }
      for(const [key,old] of prev||[])if(next.get(key)!==old){releaseHub(old);changed=true;}
      this.hubParts=next;this.hubNetwork=C;this.hubMonth=month;this.hubVer=g.netVersion;
    }
    const sphere=this.detailSphere,frustum=this.V.frustum;
    for(const it of this.hubParts.values()){
      sphere.center.set(it.x,0,it.y);sphere.radius=it.radius+.32*this.ugroup.scale.y;
      const show=on&&(!frustum||frustum.intersectsSphere(sphere));
      if(show){
        this.undergroundVisible=true;
        if(!it.meshes){
          it.meshes=hubMesh(it,it.draft?this.matDraftRail:this.matUnderSolid,this.matUnder);
          for(const m of it.meshes)this.ugroup.add(m);
          changed=true;
        }
        it.last=this.detailTick;
      }else if(it.meshes&&this.detailTick-it.last>90){releaseHub(it);changed=true;}
      for(const m of it.meshes||[])if(m.visible!==show){m.visible=show;changed=true;}
    }
    if(changed)this.V.geoVer++;
  };
  // B1 也可设置站台。同层站厅、乘客与站台面采用相同标高，未改建的旧站保留原站厅高度。
  function deckHeight(floor,plan) {
    if(floor===-1 && plan && !plan.platforms.some(p=>p.floor===-1))return CFG.metro.height.underground+5.4*MH;
    if (floor < 0) return CFG.metro.height.underground + CM.Metro.tierOffset('underground', -floor-2) + 1.1 * MH;
    return floor>0 ? CFG.metro.height.elevated + CM.Metro.tierOffset('elevated', floor-1) + 1.1 * MH : .12 * MH;
  }
  // 实体模型只在车站签名变化时构建。附属线路与区间使用相同的带状道床和钢轨材质。
  function stationExtras(D,U,list,net,N) {
    const station=list[0].s, MT=CM.Metro;
    let P;
    for(const m of list){
      const q=CM.StationDesign.platform(station,m.lid),und=m.t==='underground';
      if(!und&&!m.skin&&!q?.track&&!m.ly?.tracks)continue;
      const ly=m.ly||MT.platLayout(m.pf,m.tf,m.tcM,und,m.width,m.deck);
      const half=MT.platHalfOf(station,{id:m.tf},m.lid)/MW;
      const ca=Math.cos(m.a),sa=Math.sin(m.a),buf=und?U:D;
      const h=CFG.metro.height[m.t]+MT.tierOffset(m.t,m.tier||0);
      const x0=station.x+ca*m.al-sa*m.off,z0=station.y+sa*m.al+ca*m.off;
      const at=(d,k)=>[x0+(ca*d-sa*k)*MW,z0+(sa*d+ca*k)*MW];
      const prism=(x,y,l,w,a,b,c,top)=>buf.box(...at(x,y),ca,sa,l*MW,w*MW,h+a*MH,h+b*MH,c,top);
      if(!und&&m.skin){
        const ph=m.tf==='tram'? .3:m.tf ? .9 : 1.1;
        const top=ph+(m.tf?2.4:5.4);
        for(const [k,w] of ly.plats){
          for(const sign of [-1,1]){
            const edge=k+sign*w*.68;
            prism(0,edge,half*.71,.17,top,top+.11,m.skin.trim,m.skin.light);
            prism(0,edge,half*.71,.1,ph+.035,ph+.075,m.skin.accent);
          }
          for(const d of [-.6,.6])prism(half*d,k,.14,.14,ph,top,m.skin.trim);
        }
      }
      if(!und&&(!q?.track||q.track==='normal')&&!ly.tracks)continue;
      const reserve=CM.StationDesign.reserveLength(q||m);
      const len=reserve||CM.StationDesign.trackLength(q),end=q?.end===-1?-1:1;
      const have=new Set();
      const center=MT.platPt(station,m.lid);
      const around=MT.segsAt(net,station.id)||Object.values(net.segments);
      for(const seg of around){
        if((seg.line!==m.lid&&!m.coLines?.includes(seg.line))||(seg.a!==station.id&&seg.b!==station.id))continue;
        const pt=MT.adjCtrl(net,seg,station.id);
        if(pt)have.add((pt[0]-center[0])*ca+(pt[1]-center[1])*sa<0?-1:1);
      }
      if(have.size===2&&!len)continue;
      P??=palette(N);
      const rail=(a,k,b,y,stop)=>{
        const [x,z]=at(a,k),[u,v]=at(b,y),n=Math.hypot(b-a,y-k);
        const nx=(z-v)/(n*MW),nz=(u-x)/(n*MW);
        const height=h+(m.t==='surface'? .51:.08)*MH;
        railBed(buf,[{x,z,nx,nz,al:0,d:0},{x:u,z:v,nx,nz,al:0,d:n*MW}],0,1,()=>height,()=>0,P.track);
        if(stop){
          prism(b,y,.55,1.9,.2,1.55,[177,56,47],[255,224,125]);
          for(const sd of [-1,1])prism(b,y+sd*1.28,.55,.18,.2,1.57,[255,224,125]);
        }
      };
      // 额外股道仅铺在站台与两端道岔之间；主线通过时由区间的连续采样负责。
      if (ly.tracks) {
        const width=ly.tk+2.25;
        for (const sign of [-1,1]) if(!have.has(sign)){
          const tip=sign*(half+reserve);
          prism(tip*.5,0,Math.abs(tip)*.5,width,-1.15,.01,P.floor);
          for(const offset of ly.tracks.length===1 ? [0] : [-ly.tk,ly.tk])
            rail(0,offset,tip,offset,true);
        }
        CM.RailView.reserve(ly,half,rail);
        continue;
      }
      // 端站区间只到中心。补足背面的半座站及预留站的道床，不重复铺设已有区间。
      for(const sign of [-1,1])if(!have.has(sign)){
        const pass=q?.track==='passing',extent=half+(pass?len:0);
        prism(sign*half*.5,0,half*.5,ly.tk+2,-1.15,.01,P.floor);
        for(const side of [-1,1]){
          rail(0,side*ly.tk,sign*half,side*ly.tk);
          if(pass)rail(0,side*ly.inner,sign*extent,side*ly.inner);
        }
      }
      if(!len)continue;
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
    stationOrnaments(D,list,net,N,false);
  }
  function stationOrnaments(B,list,net,N,underground) {
    const station=list[0].s,plan=station.design||station.finish,MT=CM.Metro;
    if(!plan?.decor?.some(e=>(e.floor<0)===underground))return;
    // 地面站台的顶面高于街道。摆在站台上的长椅、花箱等从站台面起算。
    function baseHeight(e){
      for(const m of list){
        const q=CM.StationDesign.platform(station,m.lid);
        const floor=m.deck ? CM.StationDesign.platformFloors(q)[m.deck] : q?.floor??(m.t==='surface'?0:m.t==='elevated'?1+m.tier:-2-m.tier);
        if(floor!==e.floor)continue;
        const c=Math.cos(m.a),s=Math.sin(m.a);
        if(Math.abs((e.x*c+e.y*s)*MW-m.al)>MT.platHalfOf(station,{id:m.tf},m.lid))continue;
        const lateral=e.y*c-e.x*s-m.off/MW,und=m.t==='underground';
        const ly=m.ly||MT.platLayout(m.pf,m.tf,m.tcM,und,m.width,m.deck);
        if(ly.plats.some(([x,r])=>Math.abs(x-lateral)<=r)){
          const ph=und?1.1:m.tf==='tram'? .3:m.tf? .9:1.1;
          return CFG.metro.height[m.t]+MT.tierOffset(m.t,m.tier||0)+ph*MH;
        }
      }
      // 未改结构的旧站仍按其实际站厅标高，避免只加装饰时摆件悬空。
      if(e.floor===-1&&!station.design){
        let tier=Infinity;
        for(const m of list)if(m.t==='underground')tier=Math.min(tier,m.tier||0);
        if(Number.isFinite(tier))return CFG.metro.height.underground+MT.tierOffset('underground',tier)+5.4*MH;
      }
      return deckHeight(e.floor,station.design);
    }
    const pal=CM.StationDesign.palette(plan,net.lines[list[0].lid]?.color);
    for(const e of plan.decor){
      if((e.floor<0)!==underground)continue;
      const a=e.angle||0,c=Math.cos(a),s=Math.sin(a),h=baseHeight(e);
      CM.RailView.ornament(e,pal,(x,y,z,l,w,d,col,turn=0)=>{
        const X=station.x+(e.x+c*x-s*y)*MW,Z=station.y+(e.y+s*x+c*y)*MW;
        const tint=CM.U.hex2rgb(col),light=col===pal.light;
        B.box(X,Z,Math.cos(a+turn),Math.sin(a+turn),l*MW,w*MW,h+z*MH,h+(z+d)*MH,shade(tint,N&&!light ? .68 : 1));
      });
    }
  }
  // 站台配件按实际站轴布置。与设计器共用柱、候车区、指示牌避让和装饰坐标。
  function underPlatform(B,m,net,N,fine) {
    const s=m.s, ly=m.ly, c=Math.cos(m.a), v=Math.sin(m.a), level=-2-(m.tier||0);
    const len=CM.Metro.platHalfOf(s,{id:m.tf},m.lid)/MW;
    const h=CFG.metro.height.underground+CM.Metro.tierOffset('underground',m.tier||0)+1.1*MH;
    const axis={c,s:v,x:(c*m.al-v*m.off)/MW,y:(v*m.al+c*m.off)/MW};
    const x0=s.x+axis.x*MW,z0=s.y+axis.y*MW;
    const box=(u,x,y,l,w,d,col,top)=>B.box(x0+(u*c-x*v)*MW,z0+(u*v+x*c)*MW,c,v,l*MW,w*MW,h+y*MH,h+(y+d)*MH,col,top);
    const trim=m.skin?.trim||(N?[70,90,111]:[122,155,180]), light=m.skin?.light||[255,245,213];
    const accent=m.skin?.accent||m.tc||m.col;
    const width=ly.out+2.3;
    for(const side of [-1,1]){
      const edge=side*(width+.18);
      if(!fine){
        box(0,edge,-2.35,len,.32,2.35,trim);
        box(0,edge,2.35,len,.3,.35,m.col);
        box(0,side*(width-.6),4.02,len,.96,.55,m.skin?.roof||trim);
      }else{
        box(0,side*(width-1.4),3.67,len,.11,.14,light);
        for(let j=-len+2;j<len;j+=18)box(j,edge,0,.29,.44,4.02,trim);
      }
    }
    const screen=!s.design||m.screen;
    if(!fine){
      // 共轨每条线一段色带，双岛内外轨按实际运营线着色。
      const aliases=m.coLines, bands=aliases?.length||1;
      for(const x of ly.edges){
        const side=edgeInward(ly,x),k=x+side*.1;
        const col=ly.inner && Math.abs(x)<ly.plats[1][0] && m.pf==='shared'?m.innerCol:m.col;
        box(0,x+side*.49,0,len*.94,.235,.08,[255,193,84]);
        if(screen)box(0,k,0,len*.94,.1,1.8,[131,198,207]);
        for(let i=0;i<bands;i++){
          const L=len*.94/bands,line=aliases&&net.lines[aliases[i]];
          const rgb=line?U.hex2rgb(CM.Accessibility.line(line)):col;
          box((2*i+1-bands)*L,k,screen?1.8:0,L,.13,screen?.22:.09,rgb);
        }
      }
      return;
    }
    if(screen)for(const x of ly.edges){
      const side=edgeInward(ly,x);
      // 门框以双扇门为一组，使用较宽的间距控制显存。
      for(let j=-len*.94;j<len*.94;j+=6.2)box(j,x+side*.11,0,.11,.13,1.85,trim);
    }
    for(const [center,half] of ly.plats){
      CM.RailView.platformFittings(axis,level,center,half,len,s.design||s.finish,(kind,u)=>{
        if(!s.design&&Math.abs(u)>len*.17&&Math.abs(u)<len*.65)return; // 旧站的固定扶梯
        if(kind==='column'){
          box(u,center,0,.37,.37,3.8,trim);
          box(u,center,1.9,.39,.39,.4,accent);
          box(u,center,3.72,2.26,.44,.37,trim,light);
        }else if(kind==='bench'){
          box(u,center,.01,3.5,.74,.25,trim);
          box(u,center,.26,3.12,.67,.44,accent);
          box(u,center,.7,3.12,.13,.55,trim);
        }else{
          for(const j of [-2.6,2.6])box(u+j,center,0,.1,.12,3.66,trim);
          box(u,center,2.1,3.06,.15,1.56,[23,60,84]);
          box(u,center,3.66,3.1,.2,.24,m.col);
          box(u,center,3,1.65,.17,.15,light);
        }
      });
    }
  }
  const hallHalf=size=>({S:22,M:32,L:44,XL:56})[size]||32;
  // 连廊从站厅边缘接入。模型和进出站行人沿同一轴线走，避免在闸机与出口之间抄近路。
  function hallEdge(x,y,c,s,pad) {
    return Math.min(1,pad/Math.abs(x*c+y*s),12.8/Math.abs(y*c-x*s));
  }
  function hallBeams(buf,x,z,c,s,pad,h,col) {
    for(const k of [-1,-.45,.45,1]){
      const u=k*pad*MW;
      buf.box(x+c*u,z+s*u,c,s,.23*MW,12.42*MW,h-.68*MH,h-.08*MH,col);
    }
  }
  function designStation(B,U,shell,list,N,level) {
    const first=list[0], s=first.s, plan=s.design;
    const hall=deckHeight(plan.hall,plan), angle=plan.platforms[0]?.angle??first.a;
    const ca=Math.cos(angle),sa=Math.sin(angle),pad=hallHalf(plan.size);
    const light=first.skin?shade(first.skin.base,N ? .68 : 1):N?[171,187,206]:[224,232,239], slab=first.skin?.trim||(N?[95,110,124]:[174,191,204]);
    const blue=first.skin?.accent||first.tc||(N?[93,190,193]:[43,146,148]), glass=N?[69,121,157]:[114,177,202];
    const at=p=>[s.x+p.x*MW,s.y+p.y*MW];
    const buffer=h=>h<0?U:B, fine=level==='fine';
    const prism=(buf,x,z,a,l,w,y0,y1,c,top)=>buf.box(x,z,Math.cos(a),Math.sin(a),l*MW,w*MW,y0,y1,c,top);
    // 只有 B1 共层时才计算进站净空。使用实体站台列表，避免叠侧、同台或共线多算。
    const decks=[];
    if(plan.hall===-1)for(const m of list){
      if(m.t!=='underground'||m.tier!==-1)continue;
      const q=CM.StationDesign.platform(s,m.lid);
      if(q)decks.push({q:{...q,floor:-1},ly:{...m.ly,half:CM.Metro.platHalfOf(s,{id:m.tf},m.lid)/MW}});
    }
    const inTracks=(x,y,rx,ry)=>decks.length&&CM.RailView.inTracks(decks,plan.hall,{x,y,c:ca,s:sa},rx,ry);
    const flat=inTracks(0,0,pad,12.8);
    const passage=(ax,az,bx,bz,y,width,transparent=false)=>{
      const dx=bx-ax,dz=bz-az,L=Math.hypot(dx,dz);
      if(L<.002)return;
      const buf=transparent?shell:buffer(y);
      buf.box((ax+bx)*.5,(az+bz)*.5,dx/L,dz/L,L*.5,width*MW,y-.42*MH,y,slab,light);
      if(!transparent)for(const sd of [-1,1]){
        const offset=sd*width*MW;
        buf.box((ax+bx)*.5-dz/L*offset,(az+bz)*.5+dx/L*offset,dx/L,dz/L,L*.5,.14*MW,y,y+.9*MH,slab);
      }
    };
    const link=(x,z,w)=>{
      const dx=x-s.x,dz=z-s.y;
      const k=hallEdge(dx/MW,dz/MW,ca,sa,pad);
      if(k===1)return;
      passage(s.x+dx*k,s.y+dz*k,x,z,hall,w,!!decks.length);
    };
    if(!level){
      if(flat){
        // 同层地板在轨底以下衔接，站台中心不放梁柱。
        prism(shell,s.x,s.y,angle,pad,12.8,hall-2.24*MH,hall-1.24*MH,slab,light);
      }else{
        prism(hall<0?shell:B,s.x,s.y,angle,pad,12.8,hall-.65*MH,hall,slab,light);
        for(const sd of [-1,1]){
          const x=s.x-sa*sd*12.2*MW,z=s.y+ca*sd*12.2*MW;
          prism(buffer(hall),x,z,angle,pad,.38,hall,hall+.85*MH,blue,first.skin?.light);
          if(hall>=0)for(const k of [-.8,.8])prism(B,x+ca*k*pad*MW,z+sa*k*pad*MW,angle,.45,.45,hall,hall+3*MH,slab);
        }
      }
      for(const e of plan.exits){
        const [x,z]=at(e),a=e.angle??Math.atan2(e.y,e.x),dx=Math.cos(a)*3*MW,dz=Math.sin(a)*3*MW;
        link(x-dx,z-dz,2.2);
        if(plan.hall!==0)ramp(buffer(hall),x-dx,z-dz,hall,x+dx,z+dz,0,1.95*MW,light);
        // 入口亭本身已由 paintStationModels 绘制。
      }
      for(const t of plan.transfers)if(t.kind==='direct'){
        const a=plan.platforms.find(p=>p.lid===t.a),b=plan.platforms.find(p=>p.lid===t.b);
        if(!a||!b)continue;
        const [x,z]=at(a),[u,v]=at(b),ha=deckHeight(a.floor,plan),hb=deckHeight(b.floor,plan);
        if(ha===hb)passage(x,z,u,v,ha,2.75,ha<0);
        else if(Math.hypot(u-x,v-z)<.008)prism(buffer(Math.min(ha,hb)),x,z,a.angle,2,1.6,Math.min(ha,hb),Math.max(ha,hb),glass);
        else ramp(buffer(Math.min(ha,hb)),x,z,ha,u,v,hb,2.75*MW,blue);
      }
    }else if(hall<0&&!flat){
      if(!fine)hallBeams(U,s.x,s.y,ca,sa,pad,hall,slab);
      for(const sd of [-1,1]){
        const x=s.x-sa*sd*10.9*MW,z=s.y+ca*sd*10.9*MW;
        if(fine){
          prism(U,x,z,angle,pad,.54,hall+4*MH,hall+4.5*MH,slab,first.skin?.light||[255,245,213]);
        }else for(const k of [-.85,-.45,0,.45,.85]){
          prism(U,x+ca*k*pad*MW,z+sa*k*pad*MW,angle,.48,.48,hall,hall+4*MH,slab,blue);
        }
      }
    }
    for(const e of plan.facilities){
      if(e.kind==='screen')continue;
      const [x,z]=at(e),n=e.count||1,h=deckHeight(e.floor,plan);
      const access=e.kind==='stairs'||e.kind==='escalator'||e.kind==='lift';
      const lo=Math.min(h,hall),hi=Math.max(h,hall),below=(access?lo:h)<0;
      const obstruction=e.floor===-1&&e.floor===plan.hall&&
        (e.kind==='gate'?inTracks(e.x,e.y,1.36,n*.825+.31):e.kind==='shop'&&inTracks(e.x,e.y,4.5,3));
      // 地表配件与透明件进静态批次。只有可见地下站才追加内部设施。
      if(!level){
        if(!access)link(x,z,2.5);
        if(e.kind==='hall'&&e.floor!==plan.hall)prism(buffer(lo),x,z,angle,1.75,1.65,lo,hi,glass);
        if(below&&!obstruction&&!access)continue;
      }else if(!below||obstruction)continue;
      const buf=obstruction?shell:below?U:B;
      if(access){
        // 保留玩家设置的井道坐标。仅根据所在岛台边界收窄扶梯，不再强制吸附到岛台轴线。
        let a=angle,clearance=Infinity;
        for(const m of list){
          const q=CM.StationDesign.platform(s,m.lid);
          if(!q||CM.StationDesign.platformFloors(q)[m.deck||0]!==e.floor)continue;
          const u=Math.cos(m.a),v=Math.sin(m.a),al=e.x*u+e.y*v-m.al/MW,sd=e.y*u-e.x*v-m.off/MW;
          if(Math.abs(al)>CM.Metro.platHalfOf(s,{id:m.tf},m.lid)/MW)continue;
          const found=m.ly.plats.find(([c,w])=>Math.abs(sd-c)<=w);
          if(found){a=m.a;clearance=Math.max(.55,found[1]-Math.abs(sd-found[0])-.22);break;}
        }
        const rise=(plan.hall-e.floor)*10-(e.floor===0?.97:.48);
        const {half,run,steps}=CM.RailView.accessSize(e.kind,n,clearance,rise);
        const u=Math.cos(a),v=Math.sin(a),dx=u*(run||0)*MW,dz=v*(run||0)*MW;
        if(!level){
          link(x+dx,z+dz,half+.7);
          if(below)continue;
        }
        if(e.kind==='lift'){
          if(!fine){
            prism(buf,x,z,a,2,half,lo,hi+3.4*MH,glass,light);
            prism(buf,x+1.99*u*MW,z+1.99*v*MW,a,.06,half*.78,h,h+2.4*MH,slab);
          }else for(const j of [-1,1])for(const k of [-1,1]){
            prism(buf,x+(j*2*u-k*half*v)*MW,z+(j*2*v+k*half*u)*MW,a,.13,.13,lo,hi+3.4*MH,slab);
          }
        }else if(!fine){
          ramp(buf,x-dx,z-dz,h,x+dx,z+dz,hall,half*MW,e.kind==='stairs'?light:blue);
          prism(buf,x+dx,z+dz,a,1.15,half+.38,hall-.64*MH,hall+.01*MH,slab,light);
        }else{
          for(let k=0;k<steps;k++){
            const t=(k+.5)/steps,y=h+(hall-h)*t;
            prism(buf,x+(2*t-1)*dx,z+(2*t-1)*dz,a,run/steps,half*.94,y-.35*MH,y+.065*MH,slab,light);
          }
        }
      }else if(e.kind==='gate'){
        for(let j=0;j<=n;j++){
          const d=(j-n/2)*1.65*MW,gx=x-sa*d,gz=z+ca*d;
          if(!fine)prism(buf,gx,gz,angle,1.35,.29,h,h+1.54*MH,slab,[73,182,154]);
          else{
            prism(buf,gx+ca*.87*MW,gz+sa*.87*MW,angle,.28,.24,h+1.54*MH,h+1.62*MH,[33,53,72]);
            if(j)prism(buf,gx+sa*.8*MW,gz-ca*.8*MW,angle,.09,.5,h+.52*MH,h+1.23*MH,[103,217,206]);
          }
        }
      }else{
        const shop=e.kind==='shop',l=shop?4.5:12,w=shop?3:8;
        if(!fine)prism(buf,x,z,angle,l,w,h-.03*MH,h+3*MH,shop?[217,138,82]:glass,light);
        else if(shop)for(const d of [-1,1]){
          prism(buf,x-sa*d*w*MW,z+ca*d*w*MW,angle,l-.22,.12,h+.82*MH,h+2.56*MH,[49,81,106],[255,197,117]);
        }
      }
    }
  }
  // 站内行人沿相同的标高行走。
  Metro3D.deckHeight=deckHeight;
  // 只转换本小时可见乘客的动画折线，不改动客流求解的路径、用时和分流。
  Metro3D.stationWalk=function(s,path){
    const plan=s.design,points=path.points,pts=[];
    const angle=plan.platforms[0]?.angle||0,c=Math.cos(angle),v=Math.sin(angle);
    const exit=plan.exits[path.exit],inbound=path.kind==='in';
    const door=exit?(inbound?0:points.length-1):-1;
    const foot=exit?(inbound?1:points.length-2):-1;
    const add=(x,y,h)=>pts.push([s.x+x*MW,s.y+y*MW,h]);
    for(let i=0;i<points.length;i++){
      let {x,y,floor}=points[i],h=deckHeight(floor,plan),towards=0;
      if((i===door||i===foot)&&plan.hall!==0){
        const a=exit.angle??Math.atan2(exit.y,exit.x),d=i===door?3:-3;
        x+=Math.cos(a)*d;y+=Math.sin(a)*d;
        if(i===door)h=0;
        else towards=inbound?1:-1;
      }else if(path.ids?.length){
        for(const id of path.ids){
          const f=plan.facilities[id];
          if(!f||f.x!==x||f.y!==y||!['lift','stairs','escalator'].includes(f.kind))continue;
          const top=floor===plan.hall;
          const side=points[i-1]?.floor===(top?f.floor:plan.hall)?1:-1;
          const adjacent=points[i-side];
          if(!adjacent||adjacent.x!==x||adjacent.y!==y||floor===adjacent.floor)continue;
          const rise=(plan.hall-f.floor)*10-(f.floor===0?.97:.48);
          const lid=top===(side>0)?path.lid:path.to??path.lid;
          const a=plan.platforms.find(p=>p.lid===lid)?.angle??angle;
          const d=(CM.RailView.accessSize(f.kind,f.count||1,Infinity,rise).run||0)*(top?1:-1);
          x+=Math.cos(a)*d;y+=Math.sin(a)*d;
          if(top)towards=side;
          break;
        }
      }
      const k=towards?hallEdge(x,y,c,v,hallHalf(plan.size)):1;
      if(k<1&&towards<0)add(x*k,y*k,h);
      add(x,y,h);
      if(k<1&&towards>0)add(x*k,y*k,h);
    }
    return pts;
  };
  function undergroundStation(uB, sB, list, N, R, net) {
    // 换乘站分层（v3.4）：相交的线路上下错开（metro.js M.depthTiers，后修的更深），只有最浅一层的站台上方有站厅；
    // 深层站台保留本线扶梯。同向站台默认各自独立，显式配对才共享双岛。
    const skin=list[0].skin;
    const hh0 = CFG.metro.height.underground, floor = skin?skin.trim:N ? [92, 98, 110] : [214, 212, 204], plat = skin?shade(skin.base,N ? .62 : 1):N ? [118, 122, 132] : [226, 222, 212], hall = skin?shade(skin.base,N ? .72 : 1):N ? [104, 110, 122] : [232, 230, 224];
    const PL = 1.1 * MH, ul = list.filter(function (m) { return m.t === 'underground'; });
    if (!ul.length) return;
    const interchange = list.length > 1 || !!ul[0].s.xp;
    const topTier = ul.reduce(function (t, m) { return Math.min(t, m.tier || 0); }, 9);
    const depthOf = function (m) { return hh0 + CM.Metro.tierOffset('underground', m.tier || 0); };
    const hT = hh0 + CM.Metro.tierOffset('underground', topTier), CON = hT + 5.4 * MH, s0 = ul[0].s;
    const lines = !s0.design && net.stations[s0.id] ? CM.Metro.stationLines(net,s0.id) : [];
    const ents = !s0.design && R?.stationEntrances && net.stations[s0.id] ? R.stationEntrances(net,net.stations[s0.id],lines) : [];
    for (const m of ul) {
      const len = CM.Metro.platHalfOf(m.s, { id: m.tf },m.lid), ca = Math.cos(m.a), sa = Math.sin(m.a), off = m.off || 0, al = m.al || 0, cx = m.s.x + ca * al - sa * off, cz = m.s.y + sa * al + ca * off;
      const at = function (al, sd) { return [cx + ca * al - sa * sd, cz + sa * al + ca * sd]; }, col = m.col, hh = depthOf(m), top = (m.tier || 0) === topTier;
      // 站台按站台形式（v3.9，Metro.platLayout）：岛式为中间一座站台、轨道在两侧（列车在站内向外分开），侧式为两侧站台，一岛两侧为三座站台；屏蔽门立在每处临轨边缘
      const LY = m.ly||CM.Metro.platLayout(m.pf, m.tf, m.tcM, true, m.width,m.deck), hwS = (LY.out + 2.3) * MW;
      // 静态批次只保留主体。上方留开口，屏蔽门与灯带由近景批次按需追加。
      const topColor=m.skin?shade(m.skin.base,N?.62:1):plat;
      // 多层站的上层底板改为透光，保留不透明的站台面、警示带和钢轨。
      const above=ul.some(p=>(p.tier||0)>(m.tier||0));
      (above?uB:sB).box(cx,cz,ca,sa,len,hwS,hh-1.4*MH,hh-.09*MH,floor,m.skin?.roof||(N?[84,106,131]:[171,189,205]));
      for(const [k,half] of LY.plats){
        const p=at(0,k*MW);
        sB.box(p[0],p[1],ca,sa,len*.97,half*MW,hh-.09*MH,hh+PL,shade(topColor,.82),topColor);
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
        // 旧档通用站厅采用透光楼板，保持原有扶梯和乘客标高。
        const pad=Math.max(hallHalf(m.s.size),len*.78/MW);
        hallBeams(sB,cx,cz,ca,sa,pad,CON,m.skin?.trim||shade(hall,.76));
        uB.box(cx,cz,ca,sa,pad*MW,12.8*MW,CON-.6*MH,CON,hall);
        for(const side of [-1,1]){
          const [x,z]=at(0,side*12.3*MW);
          sB.box(x,z,ca,sa,pad*MW,.35*MW,CON-.4*MH,CON+.45*MH,m.tc||m.col);
        }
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
  const softGlow = function () {   // 柔和的径向光斑（中心亮、边缘渐隐）
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const glowTex = new T.CanvasTexture(c); glowTex.colorSpace = T.NoColorSpace; return glowTex;
  };
  // 车站入口光晕（v3.4，夜里）：每处地下站出入口亭一团暖色的光（与地面出入口亭同一位置），地面 / 高架站的站厅处一团；
  // 只在推近、显示车站模型时出现。线网或年份变化时重建
  Metro3D.prototype.entGlow = function (R, C, on) {
    if (!on) { if (this.eg) this.eg.visible = false; return; }
    const key = C || null;
    if (!this.eg || this.egKey !== key || this.egY !== this.y) {
      const pos = [], col = [], net = R.game.net;
      if (C) CM.Metro.withSegIndex([net], () => C.stations.forEach(function (s, i) {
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
      }));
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
    for (const [k, entry] of this.details) this.dropDetail(k, entry);
    this.stationTiles.length = this.stationItems.length = this.visibleHubs.length = 0;
    this.detailQueue.length = this.detailBuild.length = 0;
    this.underPlans.clear();
    for(const it of this.hubParts?.values()||[])releaseHub(it);
    this.hubParts=this.hubNetwork=null;
    this.pendingDetails = 0; this.undergroundVisible = false; this.fineBlend = 1;
    this.segmentTiles = null;
    if (this.growMesh) { this.growMesh.removeFromParent(); this.growMesh.geometry.dispose(); this.growMesh = null; }
    if (this.eg) { this.eg.removeFromParent(); this.eg.geometry.dispose(); this.eg = null; }
    this.egKey = this.city = this.growItems = this.C = this.y = this.baseIds = null;
    this.V.geoVer++;
  };
  Metro3D.prototype.dispose = function () {
    this.reset();
    this.matNear?.dispose();
    this.matFine?.dispose();
    this.egMat?.map?.dispose();
    for (const m of [this.matS, this.matRail, this.matBlue, this.matDraftTunnel, this.matDraftRail, this.matUnder, this.matUnderSolid, this.matGrow, this.egMat]) if (m) m.dispose();
    if (this.markers) {
      this.markers.removeFromParent();
      for (const mesh of [this.strips, this.dots]) { mesh.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); }
    }
    this.group.removeFromParent(); if (this.ugroup) this.ugroup.removeFromParent();
  };
  CM.Metro3D = Metro3D;
})(window.CM);
