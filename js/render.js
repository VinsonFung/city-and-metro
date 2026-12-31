'use strict';
// 渲染：WebGL 3D 相机、地面分块缓存、分析图层、地铁网络、动态对象与标注
(function (CM) {
  const AX = CM.Accessibility;
  const U = CM.U, CFG = CM.CFG, D = CM.DATA, LU = CM.LU;
  const EX = 2.0 / CFG.CELL_M;               // 米 → 世界单位（夸张）
  const LEVELS = [8, 16, 32, 64, 128, 256];
  const ZOOM_MAX = 960;                       // 三维近景可检查站台、钢轨、车辆与行人。
  const PITCH_DEF = 52, PITCH_MIN = 24, PITCH_MAX = 89;   // 三维视图的默认 / 最小 / 最大俯仰角（度）
  const CHUNK_PX = 512;
  const MAX_H = 5.0;                          // 世界单位（建筑最大高度，含广州塔天线）
  // 地图文字的字体随线路风格（v3.1）：水墨风格用楷体，与线路图一致；其余用无衬线黑体
  const BASE_FONT = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
  const FONT = BASE_FONT;
  // 地图文字层级（v2.4 统一）：区名 > 地名（车站、地标、设施与图层标注同一字号字重）> 说明与数值 > 道路名。地名与普通站名用常规字重、
  // 低调不抢画面，只有换乘站加粗。同一种地点在普通地图、分析图层与说明卡上用同一种字
  const TYPE = CM.MAP_TYPE = {
    get font() { return FONT; },
    district: function (z) { return '500 ' + (z < 9 ? 15 : 17) + 'px ' + FONT; },
    get place() { return '400 12px ' + FONT; }, get placeMajor() { return '700 12px ' + FONT; },
    get meta() { return '500 11px ' + FONT; }, get road() { return '500 10.5px ' + FONT; }, get title() { return '700 12.5px ' + FONT; },
  };
  const UNDER_DEPTH = 4;                     // 地下视图中地下线路的视觉下沉倍数

  // 地图主题：浅色为「云雾淡彩」风格（浅蓝白底、柔和水面、水墨山峦、玻璃色楼宇）；深色为同风格夜景
  const THEMES = {
    light: {
      night: false, bg: [234, 241, 247], bgUnder: [214, 225, 238],
      fog: [238, 244, 250], cloud: [255, 255, 255],
      ground: {
        land: '#edf2f6', farm: ['#e6efe5', '#e9f1e8', '#e3ece3'], hill: ['#b4ccd0', '#adc7cc', '#bcd2d5'], sand: ['#e6d9bb', '#e0d2b2', '#ebe0c6'], park: '#c9ebe1', campus: '#d8e6fa', retail: '#f8dfce', civic: '#e6e6f6',
        urban: { 1: '#f0f4f8', 2: '#f0f4f8', 3: '#f0f3f7', 4: '#f0f4f8', 6: '#f0f4f7', 10: '#eef3f2', 0: '#f0f4f8' },
        airport: '#e7ecf1', runway: '#c8d2dd', apron: '#dbe2ea', water: '#94c0e3', bank: '#bcd8ee', glint: 'rgba(255,255,255,0.4)', wood: 'rgba(170,205,180,0.42)', parkEdge: 'rgba(81,164,153,0.32)',
      },
      pal: {
        1: [[216, 226, 239], [208, 220, 236], [224, 231, 242], [202, 215, 233]],
        2: [[178, 199, 228], [190, 208, 233], [168, 191, 224]],
        3: [[214, 221, 230], [206, 213, 224]],
        4: [[206, 219, 237], [215, 225, 239]],
        6: [[219, 228, 239], [226, 233, 242]],
        0: [[226, 231, 237], [218, 225, 233]],
      },
      shadow2d: 'rgba(70,100,140,0.10)', bldStroke: 'rgba(100,130,170,0.16)', parkTree: 'rgba(78,164,145,0.5)',
      road: { local: '#ffffff', localCase: '#dee5ee', coll: '#ffffff', collCase: '#d0dbe7', art: '#ffffff', artCase: '#bfccdc', exp: '#f8fafd', expCase: '#a9b9cd', expLine: 'rgba(170,186,208,0.55)', bridgeCase: '#93a3b9', tunnel: 'rgba(140,156,178,0.45)', rail: '#ffffff', railCase: '#a5b1c2' },
      lockFill: 'rgba(226,233,241,0.62)', lockHatch: 'rgba(150,166,188,0.2)',
      ink: '#1c2c45', halo: 'rgba(255,255,255,0.92)', district: '#58708f', landmarkInk: '#36557d', roadInk: '#7a8ca6', lockInk: '#7a889e',
      stFill: '#ffffff', stInter: '#25334a', modelShadow: 'rgba(80,110,150,0.10)', roofOld: [[226, 232, 240], [214, 222, 232]], roofInd: [222, 228, 236],
      tree: [[134, 188, 128], [112, 170, 112]], trunk: '#8f9c85', elevCase: 'rgba(90,112,145,0.45)', lineCase: 'rgba(255,255,255,0.96)', pier: '#a9b5c6',
      lm2d: { fill: '#e5ebf2', stroke: '#9fb1c8' }, edgeLine: 'rgba(90,120,160,0.12)',
      peak: { top: [78, 128, 140], base: [210, 228, 232], ridge: 'rgba(50,92,104,0.3)' },
      // 轨道建设方式（v2.0）：越江隧道、道床与枕木、桥面与栏杆、引桥挡墙
      trk: { tunnelWater: 'rgba(36,92,160,0.55)', ballast: '#cfc8ba', sleeper: '#8d8473', deck: '#b3bfcd', parapet: 'rgba(255,255,255,0.95)',
        wall: '#a7afba', pierFoot: 'rgba(255,255,255,0.7)', shadow: '#2a3a52' },
    },
    dark: {
      night: true, bg: [17, 25, 37], bgUnder: [9, 14, 22],
      fog: [17, 26, 39], cloud: [58, 78, 106],
      ground: {
        land: '#192333', farm: ['#1a2633', '#192431', '#1c2836'], hill: ['#21393d', '#1f3639', '#253f42'], sand: ['#2f2c25', '#2c2a23', '#34312a'], park: '#1c3e41', campus: '#263c59', retail: '#493646', civic: '#30354e',
        urban: { 1: '#1f2a3a', 2: '#1f2a3a', 3: '#1f2939', 4: '#1f2a3a', 6: '#1f2a39', 10: '#202c33', 0: '#1f2a3a' },
        airport: '#212b38', runway: '#364254', apron: '#29333f', water: '#1c3f61', bank: '#284f73', glint: 'rgba(140,190,240,0.18)', wood: 'rgba(36,72,62,0.55)', parkEdge: 'rgba(71,151,154,0.36)',
      },
      pal: {
        1: [[60, 76, 100], [56, 72, 96], [66, 80, 104], [58, 74, 100]],
        2: [[52, 74, 110], [60, 82, 118], [48, 70, 106]],
        3: [[62, 70, 84], [58, 66, 80]],
        4: [[64, 78, 100], [58, 74, 98]],
        6: [[66, 76, 94], [62, 72, 90]],
        0: [[62, 68, 80], [58, 64, 76]],
      },
      shadow2d: 'rgba(0,0,0,0.32)', bldStroke: 'rgba(140,170,210,0.14)', parkTree: 'rgba(68,150,142,0.55)',
      road: { local: '#2b384b', localCase: '#162030', coll: '#324157', collCase: '#131c2a', art: '#3d4f68', artCase: '#0f1723', exp: '#4b6080', expCase: '#0e1520', expLine: 'rgba(150,180,220,0.3)', bridgeCase: '#080d15', tunnel: 'rgba(110,130,160,0.4)', rail: '#5a6678', railCase: '#0c121b' },
      lockFill: 'rgba(8,12,20,0.5)', lockHatch: 'rgba(110,128,156,0.16)',
      ink: '#e6edf7', halo: 'rgba(12,18,28,0.88)', district: '#8ea2bd', landmarkInk: '#a9c4e8', roadInk: '#8d9db3', lockInk: '#95a3b7',
      stFill: '#ffffff', stInter: '#0e1622', modelShadow: 'rgba(0,0,0,0.28)', roofOld: [[78, 90, 108], [70, 80, 98]], roofInd: [72, 82, 98],
      tree: [[52, 108, 82], [42, 92, 70]], trunk: '#3e4a44', elevCase: 'rgba(0,0,0,0.6)', lineCase: 'rgba(10,16,26,0.92)', pier: '#4a566a',
      lm2d: { fill: '#2c3646', stroke: '#7d93b4' }, edgeLine: 'rgba(160,185,220,0.10)',
      peak: { top: [44, 78, 84], base: [24, 36, 48], ridge: 'rgba(150,200,210,0.18)' },
      trk: { tunnelWater: 'rgba(80,150,225,0.5)', ballast: '#4a4740', sleeper: '#24221e', deck: '#3b4658', parapet: 'rgba(190,210,235,0.7)',
        wall: '#5a6474', pierFoot: 'rgba(150,195,240,0.4)', shadow: '#000000' },
    },
  };

  let TH = THEMES.light, GROUND = TH.ground, PAL = TH.pal;

  function Renderer(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    // 浏览器恢复画布后所有位图和文字图集都可能已失效，保留玩家镜头、选中项和当前工具。
    canvas.addEventListener?.('contextlost', () => {
      this.contextLost = true; this.restorePending = false;
      if (this === CM.R) { CM.tools?.cancelGesture(); CM.Toy?.time?.tick(); }
    });
    this.recoverContext = (restored = false) => {
      if (!this.contextLost) return;
      // 旧 WebView 可能只发送恢复事件，没有 isContextLost()。后台收到的事件留到前台处理。
      if (restored) this.restorePending = true;
      if (document.hidden) return;
      const ctx = canvas.getContext('2d');
      if (!ctx || (ctx.isContextLost?.() ?? !this.restorePending)) return;
      this.restorePending = false; this.ctx = ctx;
      this.contextLost = false;
      const follow = this.follow, hl = this.hl;
      this.setGame(this.game);
      this.follow = follow; this.hl = hl;
      this.restore3D?.(); this.warm(600);
      if (this === CM.R) CM.Toy?.time?.tick();
    };
    canvas.addEventListener?.('contextrestored', () => this.recoverContext(true));
    this.dpr = 1; this.w = 0; this.h = 0;
    // yaw / pitch：三维视图的旋转（弧度，0 为正北朝上）与俯仰（度，90 为正俯视）；tyaw / tpitch 为目标值，平滑跟随
    this.cam = { cx: 30, cy: 40, zoom: 13, tz: 13, anchor: null, view: 1, t: 1, under: 0, tu: 0, fly: null, yaw: 0, tyaw: 0, pitch: PITCH_DEF, tpitch: PITCH_DEF };
    this.v3 = null; this.p3 = null; this.projKey = '';
    this.ground = new Map(); this.cachePx = 0;
    this.overview = null; this.overviewStale = true; this.overviewAt = 0;
    this.frame = 0; this.time = 0;
    this.layer = 'none'; this.layerOpt = { jobsView:'mix', flow: 'all', station: 'all', stView: 'flow', stDt: 'avg', cover: 'time', facP: 'all', facDt: 'wd', gapDt: 'wd', shareDt: 'wd', devK: 'pop', devB: 'rolling', devYears: 1, devLed: 'pop', bgK: 'rail', bgDt: 'avg' };
    this.heat = null; this.heatKey = '';
    this.roadVer = -1;
    this.labelsOn = true;
    this.M = [1, 0, 0, 1]; this.z = 13; this.ox = 0; this.oy = 0; this.hs = 0; this.det = 1;
    this.core = new CM.RenderCore();
    this.stats = { fps: 0, chunksDrawn: 0 };
    this.linkGrid = null; this.linkGridVer = -1;
    this.th = TH; this.themeName = 'light';
    this.mapLabelsOn = true; this.agentsOn = true;
    this.fx = [];
    this.detail = { tier: 0, ema: 8, busy: 0, calm: 0 };
    this.textWidths = new Map();
    this.roadLabelGeom = new WeakMap();
    this.segScreens = new WeakMap();
    this.segDecos = new WeakMap();
    this.heatLayers = new Map();
    this.geoPaths = new WeakMap();
  }
  CM.Renderer = Renderer;

  // ---------------- 地面块后台线程（v2.6 性能，见 tile-worker.js） ----------------
  // 地面块与总览图在独立线程绘制，主线程只贴图。线程按城市版本同步数据（只在真正要画新块时才同步，跳月期间没有开销）；
  // 线程不可用或出错时退回主线程的分帧绘制（groundChunkGen），画面结果相同

  function TilePool(R) { this.R = R; this.list = null; this.off = false; this.pending = new Map(); this.ep = 0; this.sent = {}; this.geo = null; this.ovBusy = false; this.ovAt = -1e9; }
  TilePool.prototype.ready = function () {
    if (this.off) return false;
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof Path2D === 'undefined' || typeof createImageBitmap === 'undefined') { this.off = true; return false; }
    if (this.list && this.geo === CM.GEO) return true;
    this.stop();
    try {
      const cores = navigator.hardwareConcurrency || 2, n = (navigator.deviceMemory <= 4 || matchMedia('(pointer:coarse)').matches) ? 1 : cores >= 8 ? 2 : 1, id = CM.mapId, mp = CM.curMap ? CM.curMap() : null;
      const data = { maxHeight: D.maxHeight, landmarks: D.landmarks, runways: D.runways, airport: D.airport, reclaim: (D.reclaim || []).map(function (r) { return { id: r.id, year: r.year, name: r.name }; }), hsrYear: D.hsrYear, walls: D.walls || null, borders: D.borders || null };   // walls：城墙线位（v3.1）、borders：国界（v3.6），地面块要画
      // 年份规则已由主线程按线路名和片区展开。只发地理原始数据之外的年份，保持地面块和总览图一致。
      const railDates = [];
      CM.Geo.rail.forEach(function (r, k) {
        if (r.dated || r.close || r.year !== (CM.GEO.rail[k][3] || 0)) railDates.push([k, r.year, r.close, r.dated]);
      });
      const geoFile = mp?.geo.file ? CM.geoWorkerPath(mp.geo) : null;
      const msg = { type: 'map', data: data, mapTiles: CM.Geo.index, railDates: railDates, cfg: { W: CFG.W, H: CFG.H, START: CFG.START }, region: mp ? mp.region : null, geoId: id, geoFile: geoFile, geo: geoFile ? null : CM.GEO };
      this.list = [];
      for (let i = 0; i < n; i++) {
        const w = new Worker('js/tile-worker.js'), slot = { w: w, n: 0 };
        // 发送地图前登记线程，初始化失败时也能全部终止。换图后只释放旧回包的位图。
        this.list.push(slot);
        const active = () => this.list?.includes(slot);
        w.onmessage = e => {
          if (!active()) { e.data?.bitmap?.close?.(); return; }
          this.done(slot, e.data);
        };
        w.onerror = e => { e?.preventDefault?.(); if (active()) this.fail(e?.message || '工作线程出错'); };
        w.onmessageerror = () => { if (active()) this.fail('地面块数据无法读取'); };
        w.postMessage(msg);
      }
      this.geo = CM.GEO; this.sent = {};
      return true;
    } catch (e) { this.fail(String(e && e.message || e)); return false; }
  };
  TilePool.prototype.stop = function () {
    if (this.list) for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
    this.list = null; this.pending.clear(); this.ovBusy = false; this.ep++;
    this.geo = null; this.sent = {}; this.ovAt = -1e9; this.ovAirKey = null;
  };
  TilePool.prototype.fail = function (why) {
    if (this.off) return;
    this.off = true; this.stop();
    console.warn('地面块改为主线程绘制：' + why);
  };
  // 丢弃所有在途结果（换城市、换主题、切语言）
  TilePool.prototype.reset = function () { this.ep++; this.pending.clear(); this.ovBusy = false; };
  // 把变化的城市数据发给线程（一次发送，所有线程共用同一份内容）
  TilePool.prototype.sync = function () {
    const R = this.R, g = R.game, c = g.city, s = this.sent, msg = { type: 'state' };
    let any = false;
    if (s.city !== c) {
      msg.base = { W: c.W, H: c.H, N: c.N, FS: c.FS, FW: c.FW, FH: c.FH, BS: c.BS, BW: c.BW, BH: c.BH, uid: c.uid, region: c.region, scenicHost: c.scenicHost, airportBox: c.airportBox, regions: c.regions.map(function (r) { return { scenic: !!r.scenic, relief: r.relief, sand: !!r.sand, form: r.form, plan: r.plan, maxHeight: r.maxHeight }; }) };
      s.city = c; s.roads = null; s.geoVer = null; s.terrainVer = null; s.version = null; s.roadVersion = null; s.lk = null; s.facm = undefined; s.mt = undefined; s.tod = undefined; s.viewKey = null; any = true;
    }
    if (s.roads !== c.roadGroups) {
      // 线程已解码同一份地理数据：道路只发序号与分组（复制全部折线要几百毫秒），新开局第一帧不再卡一下
      const byP = new Map(); CM.Geo.roads.forEach(function (rd, i) { byP.set(rd.p, i); });
      const display=CM.RoadPlan.geometry(c), nG = c.roadGroups.length, nW = c.roadWays.length, cls = new Uint8Array(nG), flags = new Uint8Array(nG), wayRoad = new Int32Array(nW), wayGroup = new Int32Array(nW), one = new Uint8Array(nW), extra = [];
      for (let i = 0; i < nG; i++) { cls[i] = c.roadGroups[i].cls; flags[i] = c.roadGroups[i].flags; }
      for (let i = 0; i < nW; i++) { const w = display.ways[i], k = byP.get(w.p); one[i] = w.one ? 1 : 0; wayGroup[i] = w.g; if (k !== undefined) wayRoad[i] = k; else { wayRoad[i] = -1 - extra.length; extra.push(w.p); } }
      msg.roads = { cls: cls, flags: flags, wayRoad: wayRoad, wayGroup: wayGroup, one, cuts:CM.RoadPlan.partitions(c), extra: extra };
      s.roads = c.roadGroups; any = true;
    }
    if (s.geoVer !== c.geoVer || s.terrainVer !== c.terrainVer) {
      msg.terrain = { wmask: c.wmask, bmask: c.bmask, landFrac: c.landFrac, wood: c.wood, terrainVer: c.terrainVer, terrainYear: c.terrainYear, reclaim: c.reclaimWater ? c.reclaimWater() : [] };
      s.geoVer = c.geoVer; s.terrainVer = c.terrainVer; any = true;
    }
    if (s.version !== c.version) {
      msg.cells = { version: c.version, seed:c.seed, lu: c.lu, street: c.street, taken: c.taken, bh: c.bh, pop: c.pop, jobs: c.jobs, urbanYear: c.urbanYear, protectedId: c.protectedId, landmarkOn: c.landmarkOn };
      s.version = c.version; any = true;
    }
    if (s.roadVersion !== c.roadVersion || msg.roads || s.displayEpoch!==Math.floor(c.version/12)) { s.displayEpoch=Math.floor(c.version/12); msg.displayOn=CM.RoadPlan.visible(c); msg.built = c.roadsBuilt; s.roadVersion = c.roadVersion; any = true; }
    const LK = c.lockState();
    if (s.lk !== LK) { msg.lock = { mask: LK.mask, over: LK.over, info: LK.info.map(function (f) { return { n: f.n, b: f.b }; }) }; s.lk = LK; any = true; }
    const fm = R._facm && R._facm.city === c ? R._facm : null;
    if (s.facm !== fm) {
      const pick = function (it) { return { lm: it.lm, x: it.x, y: it.y, fac: it.fac }; };
      msg.facm = fm ? { list: fm.list.map(pick), airs: fm.airs.map(pick), cells: fm.cells,fronts:fm.fronts,airside:fm.airside } : null;
      if (s.facm?.plots!==fm?.plots) msg.plots=fm?.plots || null;
      s.facm = fm; any = true;
    }
    if (s.mt !== R._mt) { msg.mt = R._mt ? { mask: R._mt.mask } : null; s.mt = R._mt; any = true; }
    if (s.tod !== R._tod) { msg.tod = R._tod ? { works: R._tod.works, cx: R._tod.cx, ent: R._tod.ent } : null; s.tod = R._tod; any = true; }   // 地块施工进度与站城一体
    const lightOn = CM.Settings.get('lighting') !== false;
    const viewKey = R.themeName + '|' + lightOn + '|' + R.styleYear + '|' + R.styleEpoch + '|' + g.clock.y + '|' + (g.clock.m || 1);
    if (s.viewKey !== viewKey) { msg.view = { theme: R.themeName, lightOn, styleYear: R.styleYear, styleEpoch: R.styleEpoch, clock: { y: g.clock.y, m: g.clock.m, d: g.clock.d } }; s.viewKey = viewKey; any = true; }
    if (any) for (const sl of this.list) sl.w.postMessage(msg);
  };
  // 申请一块：线程都忙时返回 false（下一帧再试）
  TilePool.prototype.request = function (q) {
    if (this.pending.has(q.key)) return true;
    let best = null;
    for (const sl of this.list) if (sl.n < 2 && (!best || sl.n < best.n)) best = sl;
    if (!best) return false;
    try {
      this.sync();
      best.w.postMessage({ type: 'tile', key: q.key, lvl: q.lvl, ci: q.ci, cj: q.cj, ep: this.ep });
    } catch (e) { this.fail(String(e && e.message || e)); return false; }   // 数据发不过去（不能复制）：退回主线程绘制
    best.n++;
    this.pending.set(q.key, { stale: false });
    return true;
  };
  TilePool.prototype.requestOverview = function () {
    if (this.ovBusy) return;
    const sl = this.list[0];
    try {
      this.sync();
      this.ovAirKey = this.R._facm && this.R._facm.airKey;
      sl.w.postMessage({ type: 'overview', ep: this.ep, version: this.R.game.city.version });
    } catch (e) { this.fail(String(e && e.message || e)); return; }
    this.ovBusy = true; sl.n++;
  };
  TilePool.prototype.done = function (slot, m) {
    if (m?.type === 'fail') { this.fail(m.why); return; }
    if (!Number.isInteger(m?.ep) || (m.type !== 'tile' && m.type !== 'overview') ||
        !(m.bitmap?.width > 0 && m.bitmap.height > 0 && typeof m.bitmap.close === 'function')) {
      m?.bitmap?.close?.();
      this.fail('地面块绘制结果不完整');
      return;
    }
    slot.n = Math.max(0, slot.n - 1);
    const R = this.R;
    if (m.type === 'tile') {
      const p = this.pending.get(m.key);
      if (m.ep !== this.ep || !p) { m.bitmap.close(); return; }
      this.pending.delete(m.key);
      const old = R.ground.get(m.key);
      if (old) { R.cachePx -= old.px; freeTile(old); }
      const px = m.bitmap.width * m.bitmap.height;
      R.ground.set(m.key, { cv: m.bitmap, lvl: m.lvl, key: m.key, used: R.frame, px: px, stale: p.stale });
      R.cachePx += px;
    } else if (m.type === 'overview') {
      if (m.ep !== this.ep) { m.bitmap.close(); return; }
      this.ovBusy = false;
      const old = R.overview; R.overview = m.bitmap; R.overviewAt = performance.now(); this.ovAt = R.overviewAt;
      if (old && old.close) old.close();
      if (R.game && R.game.city.version === m.version && this.ovAirKey === (R._facm && R._facm.airKey)) R.overviewStale = false;
    }
  };
  function freeTile(e) { if (e.cv.close) e.cv.close(); else e.cv.width = e.cv.height = 1; }


  Renderer.prototype.noteFrameTime = function (ms) { this.lastFrameMs = ms; };
  Renderer.prototype.cacheLimit = function () {
    const memory = Number(navigator.deviceMemory);
    const touch = window.matchMedia && (this._coarse ||= window.matchMedia('(pointer: coarse)')).matches;
    const base = CFG.perf.cacheMaxPx;
    if (memory > 0 && memory <= 2) return Math.min(base, 8e6);
    if (touch || CM.frameBudget?.touch || (memory > 0 && memory <= 4))
      return Math.min(base, CM.frameBudget?.small ? 10e6 : 12e6);
    return memory >= 8 ? Math.min(base * 2, 48e6) : base;
  };
  Renderer.prototype.adaptDetail = function (dt) {
    const d = this.detail, elapsed = Math.min(0.1, dt || 1 / 60);
    // 地图块绘制时间不计入：它有自己的预算，补块时降低细节只会换来更多重绘
    const q = this.lastQueueMs || 0;
    const work = Math.max(0, (this.lastFrameMs == null ? (this.lastRenderMs || 0) : this.lastFrameMs) - q);
    const missedFrame = !this.pacedFrame && dt > 1 / 45 ? Math.max(0, dt * 1000 - q) : 0;
    const cost = Math.min(100, Math.max(work, missedFrame, this.cachePx > this.cacheLimit() ? 20 : 0));
    d.ema += (cost - d.ema) * 0.12;
    d.busy = d.ema > 18 ? d.busy + elapsed : Math.max(0, d.busy - elapsed * 2);
    d.calm = d.ema < 12 ? d.calm + elapsed : 0;
    const mode = CM.Settings?.get('gfx');
    // 保留自动降档的保护，高画质优先保留精细远景。仅动细节档，文字和输入坐标保持原分辨率。
    const minTier = mode === 'eco' || mode === 'standard' ? 1 : 0;
    if (d.busy > (mode === 'high' ? .8 : .35) && d.tier < 2) { d.tier++; d.busy = 0; d.calm = 0; }
    if (d.calm > 1.1 && d.tier > minTier) { d.tier--; d.calm = 0; }
    d.tier = Math.max(minTier, mode === 'high' ? Math.min(1,d.tier) : d.tier);
    // 写实画面优先保留远景细节，繁忙时仍允许降一档。经典画面按负载自适应。
    this.stats.detailTier = d.tier;
  };
  Renderer.prototype.textWidth = function (ctx, text) {
    const key = ctx.font + '|' + text;
    let width = this.textWidths.get(key);
    if (width === undefined) {
      width = ctx.measureText(text).width;
      if (this.textWidths.size >= 4096) this.textWidths.delete(this.textWidths.keys().next().value);
      this.textWidths.set(key, width);
    } else { this.textWidths.delete(key); this.textWidths.set(key, width); }
    return width;
  };
  // 排版用的字宽：按字体分表，不拼键、不读写绘制画布的字体
  Renderer.prototype.textW = function (font, text) {
    let m = this.textWidths.get(font);
    if (!(m instanceof Map)) { m = new Map(); this.textWidths.set(font, m); }
    let w = m.get(text);
    if (w === undefined) {
      const x = this._mx || (this._mx = makeCanvas(1, 1).getContext('2d'));
      if (this._mxFont !== font) { x.font = font; this._mxFont = font; }
      w = x.measureText(text).width;
      if (m.size >= 8192) m.clear();
      m.set(text, w);
    }
    return w;
  };
  // 小图集（v2.6）：站名字形与车站符号画在几张 2048 px 的大图上，用行式分配；满了就清掉最早的一页。
  // 同一张大图上的贴图可以合批，也不用为每条标注建一个画布（以前站名超过约 750 条时每帧要重建上千个小画布）
  const ATLAS_SIZE = 2048;
  function Atlas(maxPages) { this.maxPages = maxPages; this.pages = []; this.cur = -1; }
  Atlas.prototype.alloc = function (w, h, e, owner, key) {
    w = Math.min(w, ATLAS_SIZE); h = Math.min(h, ATLAS_SIZE);
    let p = this.pages[this.cur];
    if (p) {
      if (p.x + w + 1 > ATLAS_SIZE) { p.x = 0; p.y += p.row + 1; p.row = 0; }
      if (p.y + h + 1 > ATLAS_SIZE) p = null;
    }
    if (!p) {
      if (this.pages.length < this.maxPages) {
        const cv = makeCanvas(ATLAS_SIZE, ATLAS_SIZE);
        p = { cv: cv, ctx: cv.getContext('2d'), x: 0, y: 0, row: 0, items: [] };
        this.pages.push(p); this.cur = this.pages.length - 1;
      } else {
        this.cur = (this.cur + 1) % this.maxPages; p = this.pages[this.cur];
        for (const it of p.items) { it[0].dead = true; it[1].delete(it[2]); }
        p.items.length = 0; p.x = p.y = p.row = 0;
        p.ctx.setTransform(1, 0, 0, 1, 0, 0); p.ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      }
    }
    e.cv = p.cv; e.sx = p.x; e.sy = p.y; e.sw = w; e.sh = h;
    p.items.push([e, owner, key]);
    p.x += w + 1; if (h > p.row) p.row = h;
    return p.ctx;
  };
  Atlas.prototype.dispose = function () { for (const p of this.pages) { for (const it of p.items) it[0].dead = true; p.cv.width = p.cv.height = 1; } this.pages = []; this.cur = -1; };
  // 排版开始：字形环境变化（密度、主题描边、字体加载、语言）时清空图集；budget 为本次最多新画的字形数，用完的下次排版再补
  Renderer.prototype.labelsBegin = function (budget) {
    const sig = this.dpr + '|' + TH.halo + '|' + (document.fonts ? document.fonts.status : '') + '|' + (CM.I18n ? CM.I18n.get() : '');
    let S = this._lbl;
    if (!S || S.sig !== sig) { if (S) S.atlas.dispose(); S = this._lbl = { sig: sig, atlas: new Atlas(4), fonts: new Map(), budget: 0 }; }
    S.budget = budget;
  };
  // 相机移动时只重排标注，字形与描边按原生像素密度复用；返回图集中的位置（本次排版的预算用完时返回 null）
  Renderer.prototype.labelSprite = function (text, font, fill) {
    const S = this._lbl;
    let F = S.fonts.get(font); if (!F) { F = new Map(); S.fonts.set(font, F); }
    let m = F.get(fill); if (!m) { m = new Map(); F.set(fill, m); }
    let e = m.get(text);
    if (e) return e;
    if (S.budget <= 0) return null;
    S.budget--;
    const dpr = this.dpr, mx = this._mx || (this._mx = makeCanvas(1, 1).getContext('2d'));
    mx.font = font; this._mxFont = font; mx.textAlign = 'left'; mx.textBaseline = 'middle';
    const q = mx.measureText(text), left = Math.floor(Math.min(0, -q.actualBoundingBoxLeft) - 3), right = Math.ceil(Math.max(q.width, q.actualBoundingBoxRight) + 3),
      top = Math.floor(-q.actualBoundingBoxAscent - 3), bottom = Math.ceil(q.actualBoundingBoxDescent + 3);
    e = { cv: null, sx: 0, sy: 0, sw: 0, sh: 0, left: left, top: top, width: q.width, dead: false };
    const x = S.atlas.alloc(Math.max(1, Math.ceil((right - left) * dpr)), Math.max(1, Math.ceil((bottom - top) * dpr)), e, m, text);
    x.setTransform(dpr, 0, 0, dpr, e.sx - left * dpr, e.sy - top * dpr);
    x.font = font; x.textAlign = 'left'; x.textBaseline = 'middle'; x.lineWidth = 3.2; x.lineJoin = 'round';
    x.strokeStyle = TH.halo; x.strokeText(text, 0, 0); x.fillStyle = fill; x.fillText(text, 0, 0);
    m.set(text, e);
    return e;
  };
  Renderer.prototype.featurePath = function (feature, polygon) {
    let p = this.geoPaths.get(feature);
    if (!p) { p = new Path2D(); if (polygon) CM.Geo.tracePoly(p, feature); else CM.Geo.traceLine(p, feature.p); this.geoPaths.set(feature, p); }
    return p;
  };
  // 水岸描边用的路径（v2.2）：跳过数据按范围裁剪留下的直边（较长且正好水平或竖直的线段），
  // 地图扩展接缝两侧的水面与陆地上不再出现一条笔直的岸线
  Renderer.prototype.bankPath = function (feature) {
    const cache = this._bankPaths || (this._bankPaths = new WeakMap());
    let p = cache.get(feature); if (p) return p;
    p = new Path2D();
    for (const r of feature.rings) {
      const q = r.p, n = q.length / 2; let pen = false;
      for (let k = 0; k <= n; k++) {
        const i = k % n, x = q[2 * i], y = q[2 * i + 1];
        if (k > 0) { const px = q[2 * ((k - 1) % n)], py = q[2 * ((k - 1) % n) + 1]; if ((x === px && (Math.abs(y - py) > 0.3 || x === Math.round(x))) || (y === py && (Math.abs(x - px) > 0.3 || y === Math.round(y)))) { p.moveTo(x, y); pen = true; continue; } }   // 裁切边：较长的轴向线段，或落在整格线上的轴向线段（地图扩展的拼接处）
        if (pen) p.lineTo(x, y); else { p.moveTo(x, y); pen = true; }
      }
    }
    cache.set(feature, p); return p;
  };
  Renderer.prototype.clearImages = function () {
    this.displayedLevel = this.requestedLevel = null;
    this.groundJob = null;
    for (const e of this.ground.values()) freeTile(e);
    this.ground.clear(); this.cachePx = 0;
    if (this.tiles) this.tiles.reset();
  };
  // 主题切换等需要「一次画清」时：在 ms 毫秒内放宽每帧的绘制预算，画面内的块补齐即结束
  Renderer.prototype.warm = function (ms) { this.warmUntil = performance.now() + (ms || 1500); };
  Renderer.prototype.sharpReady = function () {
    // 切换主题的快照也要等当前可见的三维地标，旧帧或平面视图不等待。
    const building = this.p3 && this.v3?.modelsPending && this.frame - this.v3.modelsAt <= 1;
    return this.frame > 0 && this.stats.pendingVisible === 0 && !building;
  };

  // ---------------- 反馈特效（建站涟漪、建成绽放、轨道描绘、拆除烟尘、区域开放） ----------------
  const FX_DUR = { ripple: 0.9, burst: 1.5, dust: 1.1, trace: 1.3, region: 2.6 };
  Renderer.prototype.addFx = function (kind, x, y, o) {
    o = o || {};
    this.fx.push({ kind: kind, x: x, y: y, o: o, t: -(o.delay || 0), dur: o.dur || FX_DUR[kind] || 1, seed: Math.random() * 1000 });
    if (this.fx.length > 160) this.fx.shift();
  };
  Renderer.prototype.fxRing = function (ctx, x, y, rw, h) {
    const tmp = {};
    ctx.beginPath();
    for (let a = 0; a <= 24; a++) { const t = a / 24 * Math.PI * 2; this.P(x + Math.cos(t) * rw, y + Math.sin(t) * rw, h || 0, tmp); if (a) ctx.lineTo(tmp.x, tmp.y); else ctx.moveTo(tmp.x, tmp.y); }
  };
  Renderer.prototype.drawFx = function (ctx, dt) {
    if (!this.fx.length) return;
    const z = this.z, tmp = {};
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.t += dt;
      if (f.t >= f.dur) { this.fx.splice(i, 1); continue; }
      if (f.t < 0) continue;
      const k = f.t / f.dur, e = 1 - Math.pow(1 - k, 3);
      const col = f.o.color || '#2f6fb6', fh = f.o.type ? this.trackH(f.o.type) : 0;   // 建设特效画在线路 / 车站本身的高度上（v2.3，与 2D 一致地贴着对象）
      switch (f.kind) {
        case 'ripple': {
          for (let r = 0; r < 2; r++) {
            const kk = U.clamp(k * 1.3 - r * 0.3, 0, 1); if (kk <= 0 || kk >= 1) continue;
            ctx.globalAlpha = (1 - kk) * 0.85; ctx.strokeStyle = col; ctx.lineWidth = 3.2 * (1 - kk) + 0.8;
            this.fxRing(ctx, f.x, f.y, (6 + (1 - Math.pow(1 - kk, 3)) * 34) / z, fh); ctx.stroke();
          }
          break;
        }
        case 'burst': {
          const p = this.P(f.x, f.y, fh, tmp), px = p.x, py = p.y;
          ctx.globalAlpha = (1 - k) * 0.9; ctx.strokeStyle = col; ctx.lineWidth = 3 * (1 - k) + 1;
          this.fxRing(ctx, f.x, f.y, (8 + e * 46) / z, fh); ctx.stroke();
          ctx.globalAlpha = (1 - k) * 0.35; ctx.fillStyle = col; this.fxRing(ctx, f.x, f.y, (6 + e * 18) / z, fh); ctx.fill();
          // 光柱与粒子
          if (k < 0.6) { const a = 1 - k / 0.6; const g = ctx.createLinearGradient(px, py, px, py - 70); g.addColorStop(0, 'rgba(255,255,255,' + (0.75 * a) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(px - 3, py - 70 * e, 6, 70 * e); }
          for (let q = 0; q < 12; q++) {
            const ang = (q / 12) * Math.PI * 2 + f.seed, d = 10 + e * (28 + 14 * Math.sin(f.seed + q * 3));
            const x = px + Math.cos(ang) * d, y = py + Math.sin(ang) * d * 0.7 - e * 22 + k * k * 30;
            ctx.globalAlpha = (1 - k); ctx.fillStyle = q % 3 === 0 ? '#ffffff' : col;
            ctx.beginPath(); ctx.arc(x, y, 2.6 * (1 - k) + 0.8, 0, Math.PI * 2); ctx.fill();
          }
          break;
        }
        case 'dust': {
          const p = this.P(f.x, f.y, 0, tmp), sc = f.o.small ? 0.6 : 1;
          for (let q = 0; q < 7; q++) {
            const ang = (q / 7) * Math.PI * 2 + f.seed, d = e * 22 * sc;
            ctx.globalAlpha = (1 - k) * 0.5; ctx.fillStyle = this.th.night ? '#8b93a1' : '#a89f92';
            ctx.beginPath(); ctx.arc(p.x + Math.cos(ang) * d, p.y + Math.sin(ang) * d * 0.6 - e * 14 * sc, (5 + e * 9) * sc, 0, Math.PI * 2); ctx.fill();
          }
          break;
        }
        case 'trace': {
          const pts = f.o.pts; if (!pts || pts.length < 2) break;
          const n = Math.max(2, Math.ceil(pts.length * Math.min(1, e * 1.4)));
          ctx.beginPath();
          for (let q = 0; q < n; q++) { this.P(pts[q][0], pts[q][1], fh, tmp); if (q) ctx.lineTo(tmp.x, tmp.y); else ctx.moveTo(tmp.x, tmp.y); }
          const fade = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
          ctx.globalAlpha = 0.55 * fade; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = this.lineWidthPx() + 9; ctx.stroke();
          ctx.globalAlpha = 0.9 * fade; ctx.strokeStyle = col; ctx.lineWidth = this.lineWidthPx() + 3; ctx.stroke();
          const hd = pts[n - 1]; this.P(hd[0], hd[1], fh, tmp);
          ctx.globalAlpha = fade; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(tmp.x, tmp.y, 5, 0, Math.PI * 2); ctx.fill();
          break;
        }
        case 'region': {
          const p = this.P(f.x, f.y, 0, tmp);
          ctx.globalAlpha = (1 - k) * 0.5; ctx.strokeStyle = '#2fd1bf'; ctx.lineWidth = 6 * (1 - k) + 2;
          this.fxRing(ctx, f.x, f.y, (30 + e * 160) / z); ctx.stroke();
          const a = k < 0.15 ? k / 0.15 : (k > 0.75 ? (1 - k) / 0.25 : 1);
          ctx.globalAlpha = a; ctx.font = '700 15px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.lineWidth = 4; ctx.strokeStyle = this.th.halo; ctx.fillStyle = this.th.night ? '#7ff0e2' : '#0d8a7e';
          const txt = '新区域开放 · ' + String(f.o.name || '').replace(/（.*）/, '');
          ctx.strokeText(txt, p.x, p.y - 8 * e); ctx.fillText(txt, p.x, p.y - 8 * e);
          break;
        }
      }
    }
    ctx.restore();
  };

  Renderer.prototype.setGame = function (g) {
    CM.Analysis?.release?.(this); CM.frameBudget?.reset();
    this.resetLayerFade();
    this.overview?.close?.();
    if (this.tiles && (!g || this.tiles.geo !== CM.GEO)) this.tiles.stop();
    this.game = g;
    this.core.resetMeter();
    this.stats.width = this.stats.height = 0;
    if (!g && this.lostCanvas) {
      this.lostCanvas.remove(); this.lostCanvas = this.restore3D = null;
    }
    if (!g && this.v3) {
      this.v3.show(false);
      this.v3.resetAll();
      this.v3.city = null;
    }
    this._rev = this._todL = null;
    this._facS = null;   // 设施图层的显示缓存属于上一座城市：不清掉时上一城的设施会画在新城市的地图上
    this._facm = this._hubCells = this._tf = this._lockOl = this._brl = this._obr = this._xm = null;
    this._sitePlans=new WeakMap();this._siteStamp=null;

    this.clearImages(); this.dropThemeStash(); this.overview = null; this.overviewJob = null; this.overviewStale = true; this.heat = null; this.heatKey = '';
    if (g && typeof document !== 'undefined' && !this.tiles) this.tiles = new TilePool(this);
    this.heatLayers.clear(); this.segScreens = new WeakMap(); this.segDecos = new WeakMap(); this.metroOrder = null;
    // 退出或换图后，拾取、站体和车辆缓存不能继续持有旧线网或已关闭的游戏。
    this.segPx = this.drawnC = this.stPx = this._stObjs = this.railFocus = null;
    this._underSingles = this._underBoxes = null;
    // 释放持有旧城市、路网及场地的缓存，切城首帧前不沿用上次的屏幕拾取结果和建设特效。
    this._facFoot = this._flShowArea = this._walls = this._scz = this._mt = this._dmb = this._cg2 = null;
    this._gateTable = this._gateId = this._facPx = this._facAreas = this._portals = null;
    this._hub3D = this._platHits = this._vnPx = this._pinPx = null;
    this._layerNamed = this._layerRects = this._layerRectsFor = this._devSig = null;
    this._herA = this._sczA = 0;
    this.fx = [];
    this.underFocus = 0;
    this._pfC = this._smC = this._lfm = this._segMemo = this._bc = this._entC = this._tod = null;
    this.roadLabelGeom = new WeakMap(); this.textWidths.clear(); this._cgBmp = null;
    this.geoPaths = new WeakMap();
    this.labelImage = null;
    if (this._lbl) { this._lbl.atlas.dispose(); this._lbl = null; }
    if (this._stAtlas) { this._stAtlas.atlas.dispose(); this._stAtlas = null; }
    if (this._mLayer) { this._mLayer.cv.width = this._mLayer.cv.height = 1; this._mLayer = null; }
    this._lmc = null; this._lmcCity = null;
    this.lastFrameMs = null; this.detail = { tier: 0, ema: 8, busy: 0, calm: 0 };
    this.roadVer = g ? g.city.roadVersion : -1;
    // 换城市（含换地图）时清掉按城市版本号缓存的数据，避免不同城市的版本号恰好相同
    this.linkGrid = null; this.linkGridVer = -1; this._cgIdx = null; this._cgRuns = null; this._fa = null; this._fl = null; this._flKey = null;
    this._flLay = null; this._flLayKey = null; this._flShow = null; this._sf = null; this._sfKey = null; this._rm = {}; this.hl = null; this.follow = null;
    this._rk = null; this.styleEpoch = g ? Math.floor(g.clock.y / 5) : null; this.styleYear = g ? this.styleEpoch * 5 : null;
    this._walkHintCache=null;this.walkTransferHints=[];
    this.warm(2500);
  };
  // 切换主题：重建地面与建筑缓存（总览图立即重绘，避免空白）
  // v2.1：画面内正在使用的块按主题暂存（城市没有变化时切回原主题立即清晰；不计入缓存上限，只留一套）
  Renderer.prototype.themeSig = function () {
    const g = this.game;
    return g ? [g, g.city.version, g.city.roadVersion, this.styleEpoch, this.w, this.h, this.dpr] : null;
  };
  Renderer.prototype.dropThemeStash = function () {
    const st = this.themeStash; this.themeStash = null;
    if (st) for (const e of st.ground.values()) freeTile(e);
  };
  // name 为界面主题（light / dark）；浅色时按线路风格取对应配色，themeName 记实际配色（light-sky、light-ink），各处缓存随之刷新
  Renderer.prototype.applyTheme = function (name) {
    TH = THEMES[name] || THEMES.light; GROUND = TH.ground; PAL = TH.pal;
    this.th = TH; this.baseTheme = this.themeName = name; this.labelImage = null;
  };
  Renderer.prototype.setTheme = function (name) {
    const prev = this.themeName, sig = this.themeSig();
    const same = function (a, b) { return a && b && a.length === b.length && a.every(function (v, i) { return v === b[i]; }); };
    this.groundJob = null;
    const stash = { name: prev, sig: sig, ground: new Map(), px: 0 }, keep = this.frame;   // 只留上一帧画到的块（不含预绘）
    for (const pair of [[this.ground, stash.ground]]) {
      for (const [k, e] of pair[0]) {
        if (sig && e.used >= keep && !e.stale) { pair[1].set(k, e); stash.px += e.px; } else freeTile(e);
      }
      pair[0].clear();
    }
    this.cachePx = 0;
    const back = this.themeStash; this.themeStash = null;
    if (back && back.name === name && same(back.sig, sig)) { this.ground = back.ground; this.cachePx = back.px; }
    else if (back) { this.themeStash = back; this.dropThemeStash(); }
    this.themeStash = stash.px ? stash : null;
    if (CM.frameBudget?.touch && stash.px > this.cacheLimit() * .3) this.dropThemeStash();
    this.applyTheme(name);
    if (this.tiles) this.tiles.reset();
    this.displayedLevel = this.requestedLevel = null;
    this.heatKey = ''; this._cgBmp = null;
    if (this.game) this.renderOverview(); else this.overviewStale = true;
  };
  // 未开放区域的轮廓（v2.2，悬停提示用）：该区域（风景区按所在区域计）与其他陆地相邻的格边连成折线，再平滑两次；
  // 沿海岸的一侧不画（遮罩本来就按真实岸线裁掉水面）。按城市与地形版本缓存
  Renderer.prototype.lockOutline = function (k) {
    const city = this.game.city, LK = city.lockState(), key = city.terrainVer + ':' + k;
    const cache = this._lockOl && this._lockOl.city === city && this._lockOl.lk === LK ? this._lockOl : (this._lockOl = { city: city, lk: LK, map: new Map() });
    if (cache.map.has(key)) return cache.map.get(key);
    const W = city.W, H = city.H, land = function (c) { return city.landFrac[c] >= 0.5; };
    // 只取该区域里不能建设的部分（v2.2 按格判断）
    const eff = function (c) { return LK.mask[c] ? city.lockRegion(c) : -1; };
    const adj = new Map(), add = function (a, b) { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }, vid = function (i, j) { return j * (W + 1) + i; };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i; if (eff(c) !== k || !land(c)) continue;
      if (i + 1 < W && land(c + 1) && eff(c + 1) !== k) add(vid(i + 1, j), vid(i + 1, j + 1));
      if (i > 0 && land(c - 1) && eff(c - 1) !== k) add(vid(i, j), vid(i, j + 1));
      if (j + 1 < H && land(c + W) && eff(c + W) !== k) add(vid(i, j + 1), vid(i + 1, j + 1));
      if (j > 0 && land(c - W) && eff(c - W) !== k) add(vid(i, j), vid(i + 1, j));
    }
    const used = new Set(), ek = function (a, b) { return a < b ? a + ':' + b : b + ':' + a; }, out = [];
    const walk = function (s) {   // 从端点（度 ≠ 2）或任意点沿未走过的边走到底
      const pts = [s]; let cur = s;
      for (;;) { const nx = (adj.get(cur) || []).find(function (n) { return !used.has(ek(cur, n)); }); if (nx == null) break; used.add(ek(cur, nx)); pts.push(nx); cur = nx; }
      return pts;
    };
    const verts = [...adj.keys()].sort(function (a, b) { return (adj.get(a).length === 2) - (adj.get(b).length === 2); });
    for (const v of verts) while ((adj.get(v) || []).some(function (n) { return !used.has(ek(v, n)); })) {
      let p = walk(v).map(function (q) { return [q % (W + 1), Math.floor(q / (W + 1))]; });
      if (p.length < 3) continue;
      const closed = p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1];
      for (let it = 0; it < 2; it++) {   // Chaikin 平滑：去掉格子的阶梯感
        const q = closed ? [] : [p[0]];
        for (let i = 0; i + 1 < p.length; i++) { const a = p[i], b = p[i + 1]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
        if (closed) q.push(q[0]); else q.push(p[p.length - 1]);
        p = q;
      }
      out.push(p);
    }
    cache.map.set(key, out.length ? out : null);
    return cache.map.get(key);
  };
  // 使用网页版原有的日间、夜间色表，建筑和地面共享同一套颜色。
  Renderer.prototype.surfaceTheme = function () { return this.th; };
  // 只改变画布像素，镜头、拾取和界面继续使用 CSS 坐标。竖屏按长短边适配。
  const renderSizes = { '1080p': 1080, '1440p': 1440, '4k': 2160 };
  const coarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)');
  Renderer.prototype.renderRatio = function (w, h, tier, flat = true) {
    const mode = CM.Settings && CM.Settings.get('resolution');
    const target = renderSizes[mode], longer = Math.max(w, h), shorter = Math.min(w, h);
    // 外接鼠标和触屏笔记本可在游玩时切换输入设备，固定分辨率按当前视口判断。
    const mobile = coarsePointer?.matches || (navigator.maxTouchPoints > 0 &&
      (navigator.userAgentData?.mobile || CM.frameBudget?.small || shorter <= 600));
    const native = window.devicePixelRatio || 1;
    let ratio = native;
    if (target) ratio = Math.min(target / shorter, target * 16 / 9 / longer);
    else if (mode !== 'native') {
      // 仅给自动分辨率的三维缓冲区设移动端预算，沿用上层文字、工具和二维视图的像素密度。
      const limited = mobile && navigator.deviceMemory > 0 && navigator.deviceMemory <= 4;
      const pixels = flat ? 5.5e6 :
        !mobile ? 3.7e6 : limited || CM.frameBudget?.small ? 1.5e6 : 2.6e6;
      const cap = Math.max(1, Math.sqrt(pixels / (w * h)));
      ratio = Math.min(2, native, cap) * (tier === 2 ? 0.7 : tier === 1 ? 0.85 : 1);
    }
    // 控制手机显存占用，防止小屏选高档后同时分配超大画布和多份地图缓存。
    return Math.min(ratio, 4096 / longer, Math.sqrt((mobile ? 3.7e6 : 3840 * 2160) / (w * h)));
  };
  Renderer.prototype.resize = function () {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    // 地图细节降档时保持文字与工具清晰。
    const dpr = this.renderRatio(w, h, 0);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.dropThemeStash();
    this.dpr = dpr; this.w = w; this.h = h;
    this.cv.width = Math.max(1, Math.round(w * dpr)); this.cv.height = Math.max(1, Math.round(h * dpr));
    this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
  };

  // ---------------- 相机 ----------------
  // 平面地图使用正交投影，三维地图使用 WebGL 2 透视相机。
  Renderer.prototype.use3D = function () {
    if (this.lostCanvas) return false;
    if (!this.v3 && window.THREE && CM.View3D) this.v3 = CM.View3D.create(this);
    return !!(this.v3 && this.v3.usable());
  };
  Renderer.prototype.computeTransform = function () {
    const c = this.cam;
    // 规划视距夸大埋深，特写时渐变回实际比例，站台、屏蔽门和车体共用同一高度。
    this.underDepth = U.lerp(UNDER_DEPTH, 1, U.smooth(U.clamp((c.zoom - 160) / 280, 0, 1)));
    if (!c.t) {
      this.p3 = this.p3i = null; this.projKey = '';
      this.hs = this.h3 = this.tEase = 0;
      this.z = c.zoom;
      this.ox = this.w / 2 - c.cx * c.zoom;
      this.oy = this.h / 2 - c.cy * c.zoom;
      return;
    }
    if (!this.use3D()) { this.fallback2D(true); return; }
    this.tEase = U.easeInOut(c.t);
    this.v3.setupCamera(this, this.tEase);
  };
  Renderer.prototype.P = function (x, y, h, out) {
    out = out || {};
    const e = this.p3;
    if (e) {   // 三维透视：世界 (x, 高度, y) → 屏幕；高度随 2D→3D 过渡逐渐抬起（h3）。相机背后的点推到远处（被画面裁掉）
      const Y = (h || 0) * this.h3;
      let w = e[3] * x + e[7] * Y + e[11] * y + e[15];
      if (w < 1e-4) w = 1e-4;
      out.x = (e[0] * x + e[4] * Y + e[8] * y + e[12]) / w * this.hw3 + this.hw3;
      out.y = this.hh3 - (e[1] * x + e[5] * Y + e[9] * y + e[13]) / w * this.hh3;
      return out;
    }
    const M = this.M, z = this.z;
    out.x = this.ox + (M[0] * x + M[1] * y) * z;
    out.y = this.oy + (M[2] * x + M[3] * y) * z - (h || 0) * this.hs;
    return out;
  };
  // h：在该高度（与 P 相同的高度单位）的水平面上求交（v2.3：拖动高架线路的控制点时，手柄跟着光标而不是跟着地面）
  Renderer.prototype.unproject = function (sx, sy, h) {
    const q = this.p3i;
    if (this.p3 && q) {
      // 三维：屏幕点的视线与地面（高度 0）求交；视线指向天空或近乎平行时，取视线方向上限定距离处的地面点
      const nx = (sx - this.hw3) / this.hw3, ny = (this.hh3 - sy) / this.hh3;
      const hom = function (z) { const w = q[3] * nx + q[7] * ny + q[11] * z + q[15]; return [(q[0] * nx + q[4] * ny + q[8] * z + q[12]) / w, (q[1] * nx + q[5] * ny + q[9] * z + q[13]) / w, (q[2] * nx + q[6] * ny + q[10] * z + q[14]) / w]; };
      const a = hom(-1), b = hom(1), dy = b[1] - a[1], Y0 = (h || 0) * (this.h3 || 0);
      const c = this.cam, lim = (this.v3 ? this.v3.dist : 50) * 3.2;
      let x, y;
      if (dy < -1e-9 && a[1] > Y0) { const t = (Y0 - a[1]) / dy; x = a[0] + (b[0] - a[0]) * t; y = a[2] + (b[2] - a[2]) * t; }
      else { const L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1; x = c.cx + (b[0] - a[0]) / L * lim; y = c.cy + (b[2] - a[2]) / L * lim; }
      const ddx = x - c.cx, ddy = y - c.cy, dd = Math.hypot(ddx, ddy);
      if (dd > lim) { x = c.cx + ddx / dd * lim; y = c.cy + ddy / dd * lim; }
      return { x: x, y: y };
    }
    const M = this.M, a = (sx - this.ox) / this.z, b = (sy - this.oy) / this.z;
    return { x: (M[3] * a - M[1] * b) / this.det, y: (-M[2] * a + M[0] * b) / this.det };
  };
  Renderer.prototype.screenToWorldDelta = function (dx, dy, sx, sy) {
    if (this.p3) {   // 三维：按光标处地面点的位移计算（拖动时光标下的地面跟着走）
      if (sx == null) { sx = this.w / 2; sy = this.h / 2; }
      const a = this.unproject(sx - dx, sy - dy), b = this.unproject(sx, sy);
      return { x: b.x - a.x, y: b.y - a.y };
    }
    const M = this.M, a = dx / this.z, b = dy / this.z;
    return { x: (M[3] * a - M[1] * b) / this.det, y: (-M[2] * a + M[0] * b) / this.det };
  };
  Renderer.prototype.panBy = function (dx, dy, sx, sy) {
    const d = this.screenToWorldDelta(dx, dy, sx, sy);
    const c = this.cam;
    c.cx -= d.x; c.cy -= d.y; c.fly = c.tween = null;
    this.clampCam(); this.computeTransform();
    // 捏合后接单指拖动时，后续缩放应以当前手指为中心，不能拉回旧中点。
    if (c.anchor && c.zoom !== c.tz) {
      if (sx == null) c.anchor = null;
      else {
        const w = this.unproject(sx, sy);
        c.anchor = { sx, sy, wx:w.x, wy:w.y };
      }
    }
  };
  Renderer.prototype.pinchAt = function (from, to, factor, turn) {
    const c = this.cam;
    if (from.x === to.x && from.y === to.y && factor === 1 && !turn) return;
    this.zoomAt(from.x, from.y, factor);
    // 先记住旧中点下的地面坐标，绕视图中心旋转后再一次性修正平移。
    const anchor = c.anchor;
    if (turn && this.p3) this.orbitBy(turn, 0);
    const w = this.unproject(to.x, to.y);
    c.cx += anchor.wx - w.x; c.cy += anchor.wy - w.y;
    this.clampCam();
    anchor.sx = to.x; anchor.sy = to.y;
    c.anchor = c.zoom === c.tz ? null : anchor;
    this.computeTransform();
  };
  // 三维视图的旋转、俯仰与复位（目标值，updateCamera 中平滑跟随）
  Renderer.prototype.rotateBy = function (dyaw) { const c = this.cam; c.tyaw += dyaw; c.fly = null; c.tween = null; };
  // 拖动旋转：直接跟手（不经平滑）
  Renderer.prototype.orbitBy = function (dyaw, dpitch) {
    const c = this.cam;
    c.yaw += dyaw; c.tyaw = c.yaw;
    c.pitch = c.tpitch = U.clamp(c.pitch + dpitch, PITCH_MIN, PITCH_MAX);
    c.anchor = c.fly = c.tween = null; this.computeTransform();
  };
  Renderer.prototype.tiltBy = function (dp) { const c = this.cam; c.tpitch = U.clamp(c.tpitch + dp, PITCH_MIN, PITCH_MAX); c.tween = null; };
  Renderer.prototype.resetView3D = function () {
    const c = this.cam, full = Math.PI * 2;
    c.tween = null;
    c.tyaw = Math.round(c.tyaw / full) * full;   // 转回最近的正北，不绕整圈
    c.tpitch = PITCH_DEF;
  };
  // 切换投影，保留焦点、缩放、朝向、地下状态和绘线链。取消旧投影下的缩放锚点。
  Renderer.prototype.setMapView = function (mode) {
    const c = this.cam;
    if (mode === '3d' && !this.use3D()) { this.fallback2D(true); return; }
    c.view = mode === '2d' ? 0 : 1;
    if (CM.Settings.reducedMotion() || !this.v3?.usable()) c.t = c.view;
    c.anchor = c.fly = c.tween = null;
    c.tz = c.zoom; c.tyaw = c.yaw; c.tpitch = c.pitch;
    this._ssFrame = -1;
    this.computeTransform();
    this.warm(600);
  };
  Renderer.prototype.is3D = function () { return !!this.p3; };
  Renderer.prototype.zoomAt = function (sx, sy, factor) {
    const c = this.cam;
    c.tz = U.clamp(c.tz * factor, 5, ZOOM_MAX);
    const w = this.unproject(sx, sy);
    c.anchor = { sx: sx, sy: sy, wx: w.x, wy: w.y };
    c.fly = null; c.tween = null;
  };
  // 转场镜头（v2.4，transitions.js）：在 dur 秒内从 from 平滑过渡到 to（位置、缩放、朝向、俯仰，缺省项保持不变），
  // 转场的镜头与界面动画共用实时时间轴，掉帧时也能同时到达终点。
  Renderer.prototype.camTween = function (from, to, dur, ease) {
    const c = this.cam;
    for (const k in from) c[k] = from[k];
    c.tz = c.zoom; c.tyaw = c.yaw; c.tpitch = c.pitch; c.fly = null; c.anchor = null;
    c.tween = { from: Object.assign({ cx: c.cx, cy: c.cy, zoom: c.zoom, yaw: c.yaw, pitch: c.pitch }, from), to: to, t: 0, dur: dur || 1.5, ease: ease || U.easeInOut };
  };
  Renderer.prototype.flyTo = function (x, y, zoom, dur) {   // dur：飞行时长（秒，默认 0.65）
    const c = this.cam;
    c.tween = null;
    c.fly = { fx: c.cx, fy: c.cy, fz: c.zoom, tx: x, ty: y, tzm: zoom || Math.max(c.zoom, 20), t: 0, dur: dur || 0.65 };
    c.anchor = null;
  };
  Renderer.prototype.setUnder = function (on) { this.cam.tween = null; this.cam.tu = on ? 1 : 0; };
  Renderer.prototype.clampCam = function () {
    const c = this.cam;
    c.cx = U.clamp(c.cx, -2, CFG.W + 2); c.cy = U.clamp(c.cy, -2, CFG.H + 2);
  };
  Renderer.prototype.updateCamera = function (dt) {
    const c = this.cam;
    if (c.tween) {
      const w = c.tween, F = w.from, T = w.to; w.t = Math.min(1, w.start == null ? w.t + dt / w.dur : (performance.now() - w.start) / (1000 * w.dur));
      const e = w.ease(w.t);
      for (const k of ['cx', 'cy', 'yaw', 'pitch']) if (T[k] != null) c[k] = U.lerp(F[k], T[k], e);
      if (T.zoom != null) c.zoom = Math.exp(U.lerp(Math.log(F.zoom), Math.log(T.zoom), e));
      c.tz = c.zoom; c.tyaw = c.yaw; c.tpitch = c.pitch;
      if (w.t >= 1) { Object.assign(c, T); c.tz = c.zoom; c.tween = null; }
    }
    const focus=c.fly?.screen;
    if (c.fly) {
      const f = c.fly; f.t = Math.min(1, f.t + dt / (f.dur || 0.65));
      const e = U.easeInOut(f.t);
      c.cx = U.lerp(f.fx, f.tx, e); c.cy = U.lerp(f.fy, f.ty, e);
      c.zoom = Math.exp(U.lerp(Math.log(f.fz), Math.log(f.tzm), e)); c.tz = c.zoom;
      if (f.t >= 1) c.fly = null;
    } else if (c.zoom !== c.tz) {
      const k = 1 - Math.exp(-dt * 14);
      c.zoom = Math.exp(U.lerp(Math.log(c.zoom), Math.log(c.tz), k));
      if (Math.abs(c.zoom - c.tz) / c.tz < 0.002) c.zoom = c.tz;
      if (c.anchor) {
        this.computeTransform();
        if (this.p3) {   // 三维：让光标下的地面点保持不动
          const w = this.unproject(c.anchor.sx, c.anchor.sy);
          c.cx += c.anchor.wx - w.x; c.cy += c.anchor.wy - w.y;
        } else {
          const M = this.M, a = (c.anchor.sx - this.w / 2) / c.zoom, b = (c.anchor.sy - this.h / 2) / c.zoom;
          const dx = (M[3] * a - M[1] * b) / this.det, dy = (-M[2] * a + M[0] * b) / this.det;
          c.cx = c.anchor.wx - dx; c.cy = c.anchor.wy - dy;
        }
        if (c.zoom === c.tz) c.anchor = null;
      }
    }
    // 三维旋转与俯仰：平滑跟随目标值；停稳后把角度归一到一圈以内（长时间运行不累积）
    const kr = 1 - Math.exp(-dt * 9);
    if (Math.abs(c.tyaw - c.yaw) > 1e-4) c.yaw += (c.tyaw - c.yaw) * kr;
    else { c.yaw = c.tyaw; if (Math.abs(c.yaw) > Math.PI * 2) { const f = Math.PI * 2 * Math.trunc(c.yaw / (Math.PI * 2)); c.yaw -= f; c.tyaw -= f; } }
    if (Math.abs(c.tpitch - c.pitch) > 1e-3) c.pitch += (c.tpitch - c.pitch) * kr; else c.pitch = c.tpitch;
    // 镜头目标与进度分开，反向操作可沿当前轨迹立即折返。
    if (c.t !== c.view) {
      const step = CM.Settings.reducedMotion() ? 1 : dt / 0.5;
      c.t = c.view ? Math.min(1, c.t + step) : Math.max(0, c.t - step);
    }
    if (c.under !== c.tu) {
      // 高速跟车时按行驶距离缩短过渡，避免列车出洞后才切完地下视图。
      const sp = dt / (this.railFocus ? U.clamp(2.5 / Math.max(1, this.railFocus.speed), 0.09, 0.35) : 0.35);
      c.under = c.tu > c.under ? Math.min(c.tu, c.under + sp) : Math.max(c.tu, c.under - sp);
    }
    this.clampCam();
    this.computeTransform();
    // 定位动画和触屏建站共用逆投影，仅在定位期间执行。保留玩家当前的旋转和俯仰角。
    if(focus){
      const p=this.unproject(focus.x,focus.y,focus.h);
      const k=c.fly?U.easeInOut(c.fly.t):1;
      c.cx+=(c.cx-p.x)*k;c.cy+=(c.cy-p.y)*k;
      this.clampCam();this.computeTransform();
    }
  };

  Renderer.prototype.markDirty = function () {
    const city = this.game.city;
    // 城市风貌按 5 年一档：跨档时把地面与建筑分块标为过期（旧图块继续显示，后台逐块重绘，不出现空白）
    const ep = Math.floor(this.game.clock.y / 5);
    const pend = this.tiles ? this.tiles.pending : null;
    if (this.styleEpoch !== ep) {
      this.styleEpoch = ep; this.styleYear = ep * 5;
      this.ground.forEach(function (e) { e.stale = true; });
      if (pend) pend.forEach(function (p) { p.stale = true; });
    }
    if (city.roadVersion !== this.roadVer) {
      this.roadVer = city.roadVersion;
      this.ground.forEach(function (e) { e.stale = true; });
      if (pend) pend.forEach(function (p) { p.stale = true; });
      this.overviewStale = true;
    }
    this.syncMetroMask();
    this.syncTod();
    this.syncFacModels();
    if (!city.dirty.size) return;
    if (this.v3) this.v3.markCells(city.dirty, city.W);
    // WebGL 地面通常没有位图缓存。只有仍在使用或等待中的瓦片才需要逐级标记。
    const g = this.ground, saved = this.themeStash && this.themeStash.ground;
    if (g.size || saved?.size || pend?.size) {
      const keys = new Set();
      city.dirty.forEach(function (c) {
        const i = c % city.W, j = (c / city.W) | 0;
        for (const lvl of LEVELS) {
          const span = CHUNK_PX / lvl;
          const x1 = Math.floor((i + .6) / span), y1 = Math.floor((j + .6) / span);
          for (let y = Math.floor((j - .6) / span); y <= y1; y++)
            for (let x = Math.floor((i - .6) / span); x <= x1; x++) keys.add(lvl + ':' + x + ':' + y);
        }
      });
      for (const k of keys) {
        const a = g.get(k), alternate = saved?.get(k), p = pend?.get(k);
        if (a) a.stale = true;
        if (alternate) alternate.stale = true;
        if (p) p.stale = true;
      }
    }
    city.dirty.clear();
    this.overviewStale = true;
    this.heatKey = '';
  };
  // to：淘汰到的像素数；keep：used 不小于它的块保留（默认只保留本帧用到的）
  Renderer.prototype.evict = function (to, keep) {
    if (to == null) { if (this.cachePx <= this.cacheLimit()) return; to = this.cacheLimit() * 0.8; }
    if (keep == null) keep = this.frame;
    const all = [];
    this.ground.forEach(function (e, k) { if (e.used < keep) all.push([e, k]); });
    all.sort(function (a, b) { return a[0].used - b[0].used; });
    for (const it of all) {
      if (this.cachePx <= to) break;
      this.ground.delete(it[1]);
      this.cachePx -= it[0].px;
      freeTile(it[0]);
    }
  };
  function makeCanvas(w, h) {
    w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
    if (typeof document === 'undefined') return new OffscreenCanvas(w, h);   // 地面块线程
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }

  // ---------------- 地面绘制（世界坐标） ----------------
  // 单格建筑（单位坐标 u,v ∈ [0,1]，高度为米）：沿真实街道排楼、街坊内按形态补楼，避开道路、支路、铁路与水面（见下方 cellBuildings）；
  // coarse=true（远景）从同一份楼群中筛选，不另行布置。
  // 街道走向场（v3.2，只用于建筑朝向）：每格附近道路的主导方向（按 90° 取模，弧度 −π/4..π/4）与一致程度 coh（0..1）。
  // 全部道路（含尚未通车的）按长度加权、四倍角求平均，再模糊两次补上没有道路的格；按城市缓存，不随年份变化、不进存档
  const STREET_FIELD = new WeakMap();
  Renderer.prototype.streetField = function () {
    const city = this.game.city;
    let F = STREET_FIELD.get(city); if (F) return F;
    const W = city.W, H = city.H, N = W * H;
    let sx = new Float32Array(N), sy = new Float32Array(N), sw = new Float32Array(N);
    for (const way of city.roadWays || []) {
      const p = way.p;
      for (let k = 0; k + 3 < p.length; k += 2) {
        const dx = p[k + 2] - p[k], dy = p[k + 3] - p[k + 1], len = Math.hypot(dx, dy); if (len < 1e-6) continue;
        const a = Math.atan2(dy, dx) * 4, ax = Math.cos(a), ay = Math.sin(a), n = Math.max(1, Math.ceil(len / 0.25)), wl = len / n;
        for (let q = 0; q < n; q++) {
          const i = Math.floor(p[k] + dx * (q + 0.5) / n), j = Math.floor(p[k + 1] + dy * (q + 0.5) / n); if (i < 0 || j < 0 || i >= W || j >= H) continue;
          const c = j * W + i; sx[c] += ax * wl; sy[c] += ay * wl; sw[c] += wl;
        }
      }
    }
    const blur = function (a) {
      const o = new Float32Array(N);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let s = 0; for (let v = Math.max(0, j - 1); v <= Math.min(H - 1, j + 1); v++) for (let u = Math.max(0, i - 1); u <= Math.min(W - 1, i + 1); u++) s += a[v * W + u] * (u === i && v === j ? 2 : 1); o[j * W + i] = s; }
      return o;
    };
    for (let r = 0; r < 2; r++) { sx = blur(sx); sy = blur(sy); sw = blur(sw); }
    const ang = new Float32Array(N), coh = new Float32Array(N);
    for (let c = 0; c < N; c++) { const m = Math.hypot(sx[c], sy[c]); ang[c] = m > 1e-6 ? Math.atan2(sy[c], sx[c]) / 4 : 0; coh[c] = sw[c] > 1e-6 ? Math.min(1, m / sw[c]) : 0; }
    F = { ang: ang, coh: coh }; STREET_FIELD.set(city, F);
    return F;
  };
  // 一栋楼的四个角（世界坐标，格）：按朝向 b[6] 绕楼中心转动；(ox, oy) 为所在格的左上角
  function bldCorners(b, ox, oy) {
    const a = b[6] || 0;
    if (!a) return [[ox + b[0], oy + b[1]], [ox + b[2], oy + b[1]], [ox + b[2], oy + b[3]], [ox + b[0], oy + b[3]]];
    const ca = Math.cos(a), sa = Math.sin(a), X = ox + (b[0] + b[2]) / 2, Y = oy + (b[1] + b[3]) / 2, hl = (b[2] - b[0]) / 2, hw = (b[3] - b[1]) / 2;
    return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(function (q) { return [X + q[0] * ca - q[1] * sa, Y + q[0] * sa + q[1] * ca]; });
  }
  Renderer.bldCorners = bldCorners;
  // 点集的凸包（单调链）：转动过的楼与它的投影合成一块平面阴影
  function convexHull(P) {
    const p = P.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), lo = [], up = [];
    const cr = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    lo.pop(); up.pop(); return lo.concat(up);
  }
  Renderer.convexHull = convexHull;
  // ---------------- 楼宇布置（v3.3 重写，只影响画面） ----------------
  // 以前按 4×4 子地块（约 62 m）摆楼：子地块里只要有支路经过就整块不放，密集老城（东京、巴黎、广州老城）反而几乎空着；
  // 放下的楼以子地块中心为准，约一到三成压在支路上，香港等地还有楼互相重叠。现在按真实道路几何摆放：
  // 1. 沿街：沿道路、支路两侧退界排楼，朝向与街道一致（欧洲围合街坊连续成排，密集低层小而密，普通住宅与商业隔开间距），
  //    街口自然留空，相邻两格沿同一条街的楼前后衔接；
  // 2. 街坊内部：按形态补楼（行列式板楼、点式塔楼、裙楼加塔楼、厂房、密集低层）；
  // 3. 每栋楼完整落在本格内，与道路、支路、铁路保持退界，不压水面，楼与楼不重叠。
  // 普通楼宇按模拟高度和工期生长（_tod.works，见 syncTod），站城一体开发在车站旁建专属的裙楼与塔楼（_tod.cx）。
  // 每栋楼记为 [x0, y0, x1, y1, 高, 用地, 朝向, 标记]：前四项是转动前、以楼中心对称的体块（格内坐标），朝向为绕中心转的弧度；
  // 另存 [8] 地块编号、[9] 高度上限、[10] 低层老城标志，随缓存重建，不写入存档。
  // 标记 'todp' 站城一体裙楼、'todt' 站城一体塔楼、'tods' 站内商业街的沿街商铺。同一格输入不变时结果不变（按格缓存）
  const BLD_EDGE = 0.004;   // 楼与格边的最小距离（格）
  const SEG_HW = { 4: 0.08, 3: 0.06, 2: 0.0425 };   // 道路半宽（格），与地面图的道路宽度一致
  const RAIL_BK = new WeakMap();
  function bRect(cx, cy, hl, hw, a) { const ca = Math.cos(a), sa = Math.sin(a); return { cx: cx, cy: cy, hl: hl, hw: hw, a: a, ca: ca, sa: sa, r: Math.hypot(hl, hw) }; }
  function bCorners(R) {
    const ux = R.ca * R.hl, uy = R.sa * R.hl, vx = -R.sa * R.hw, vy = R.ca * R.hw;
    return [[R.cx - ux - vx, R.cy - uy - vy], [R.cx + ux - vx, R.cy + uy - vy], [R.cx + ux + vx, R.cy + uy + vy], [R.cx - ux + vx, R.cy - uy + vy]];
  }
  // 矩形与线段的最短距离（相交为 0）
  function bRectSeg(R, s) {
    const ax = (s.ax - R.cx) * R.ca + (s.ay - R.cy) * R.sa, ay = -(s.ax - R.cx) * R.sa + (s.ay - R.cy) * R.ca;
    const bx = (s.bx - R.cx) * R.ca + (s.by - R.cy) * R.sa, by = -(s.bx - R.cx) * R.sa + (s.by - R.cy) * R.ca;
    const dx = bx - ax, dy = by - ay, hl = R.hl, hw = R.hw;
    // 线段与轴对齐矩形求交（Liang–Barsky）
    let t0 = 0, t1 = 1, hit = true;
    const P = [-dx, dx, -dy, dy], Q = [ax + hl, hl - ax, ay + hw, hw - ay];
    for (let k = 0; k < 4 && hit; k++) {
      const p = P[k], q = Q[k];
      if (p === 0) { if (q < 0) hit = false; }
      else { const r = q / p; if (p < 0) { if (r > t1) hit = false; else if (r > t0) t0 = r; } else { if (r < t0) hit = false; else if (r < t1) t1 = r; } }
    }
    if (hit) return 0;
    const pd = function (x, y) { return Math.hypot(Math.max(Math.abs(x) - hl, 0), Math.max(Math.abs(y) - hw, 0)); };
    let d = Math.min(pd(ax, ay), pd(bx, by));
    const L2 = dx * dx + dy * dy;
    if (L2 > 1e-12) for (let k = 0; k < 4; k++) {
      const cx = k & 1 ? hl : -hl, cy = k & 2 ? hw : -hw, t = U.clamp(((cx - ax) * dx + (cy - ay) * dy) / L2, 0, 1);
      d = Math.min(d, Math.hypot(cx - ax - dx * t, cy - ay - dy * t));
    }
    return d;
  }
  // 沿长边方向把矩形截到 (i, j) 格内（留 BLD_EDGE），截不进去返回 null
  function clipToCell(R, i, j) {
    let s0 = -R.hl, s1 = R.hl;
    const lim = [[R.ca, Math.abs(R.sa) * R.hw, R.cx, i], [R.sa, Math.abs(R.ca) * R.hw, R.cy, j]];
    for (const q of lim) {
      const u = q[0], ext = q[1], c0 = q[2], lo = q[3] + BLD_EDGE + ext, hi = q[3] + 1 - BLD_EDGE - ext;
      if (Math.abs(u) < 1e-6) { if (c0 < lo || c0 > hi) return null; continue; }
      let a = (lo - c0) / u, b = (hi - c0) / u; if (a > b) { const t = a; a = b; b = t; }
      s0 = Math.max(s0, a); s1 = Math.min(s1, b);
    }
    if (s1 - s0 < 0.01) return null;
    if (s0 === -R.hl && s1 === R.hl) return R;
    const m = (s0 + s1) / 2;
    return bRect(R.cx + R.ca * m, R.cy + R.sa * m, (s1 - s0) / 2, R.hw, R.a);
  }
  // 两个矩形（外扩 gap 后）是否重叠（分离轴）
  function bRectsHit(A, B, gap) {
    const dx = B.cx - A.cx, dy = B.cy - A.cy;
    if (dx * dx + dy * dy >= (A.r + B.r + gap) * (A.r + B.r + gap)) return false;
    const ax = [A.ca, -A.sa, B.ca, -B.sa], ay = [A.sa, A.ca, B.sa, B.ca];
    for (let k = 0; k < 4; k++) {
      const ux = ax[k], uy = ay[k];
      const ra = A.hl * Math.abs(A.ca * ux + A.sa * uy) + A.hw * Math.abs(-A.sa * ux + A.ca * uy);
      const rb = B.hl * Math.abs(B.ca * ux + B.sa * uy) + B.hw * Math.abs(-B.sa * ux + B.ca * uy);
      if (Math.abs(dx * ux + dy * uy) >= ra + rb + gap) return false;
    }
    return true;
  }
  // 格 (i, j) 附近的线状障碍：已通车的道路（隧道除外）、全部支路、地面与高架铁路（st：可以沿街排楼）。
  // 道路几何取自城市自己的地理数据（city.bgeo，双城的邻城用对方的），没有时退回当前地图
  Renderer.prototype.bldSegs = function (city, i, j) {
    // 按格缓存（最多约 4000 格；道路通车、换城市时作废）：出入口选址会在同一格里试好几个位置
    let SM = this._segMemo;
    if (!SM || SM.city !== city || SM.built !== city.roadsBuilt || SM.ver !== (city.roadVersion || 0) || SM.tv !== city.terrainVer || SM.geo !== city.bgeo || SM.n > 4000) SM = this._segMemo = { city: city, tv: city.terrainVer, geo: city.bgeo, built: city.roadsBuilt, ver: city.roadVersion || 0, n: 0, m: new Map() };
    const mk = j * city.W + i, hit = SM.m.get(mk); if (hit) return hit;
    const out = [], x0 = i - 0.2, y0 = j - 0.2, x1 = i + 1.2, y1 = j + 1.2, Geo = CM.Geo, G = city.bgeo || Geo;
    SM.m.set(mk, out); SM.n++;
    const take = function (p, hw, st, wi=-1) {
      for (let s = 0; s + 3 < p.length; s += 2) {
        const ax = p[s], ay = p[s + 1], bx = p[s + 2], by = p[s + 3];
        if ((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (ay < y0 && by < y0) || (ay > y1 && by > y1)) continue;
        const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); if (L < 1e-5) continue;
        out.push({ ax: ax, ay: ay, bx: bx, by: by, ux: dx / L, uy: dy / L, L: L, hw: hw, st: st, wi });
      }
    };
    const active=city.roadWayBk && city.roadsBuilt && CM.RoadPlan.visible(city);
    const roads=active && CM.RoadPlan.geometry(city).ways;
    if (active) for (const k of Geo.query(city.roadWayBk, x0, y0, x1, y1)) {
      const w = roads[k]; if (!active[k]) continue;
      const gr = city.roadGroups[w.g]; if (!gr || (gr.flags & 2)) continue;
      take(w.p, ((gr.flags & 4) ? 0.032 : (SEG_HW[gr.cls] || 0.04))*CM.RoadPlan.scale(w.one,gr.flags), 1, k);
    }
    if (G.streetBk && G.streets) for (const k of Geo.query(G.streetBk, x0, y0, x1, y1)) take(G.streets[k].p, 0.026, 1);
    if (G.rail && G.rail.length) {
      let rb = G.rail === Geo.rail && Geo.index && Geo.index.counts.rail === G.rail.length ? Geo.index.grids.rail : RAIL_BK.get(G.rail); if (!rb) { rb = Geo.buckets(G.rail, 4, city.W, city.H); RAIL_BK.set(G.rail, rb); }
      for (const k of Geo.query(rb, x0, y0, x1, y1)) { const r = G.rail[k]; if (!(r.flags & 2)) take(r.p, 0.034, 0); }
    }
    CM.Buildings.shore(city, i, j, out);
    return out;
  };
  // b[11] = 工程进度（1–8），b[12] = 改建保留的楼高。先布置最终楼址再施工，避免每月移动楼栋。
  function stageBuildings(c, detail, work) {
    const retrofit = work > 10, step = work % 10;
    let target = null;
    if (retrofit) for (const b of detail) {
      if (!b[7] && !b[10] && (!target || b[4] > target[4])) target = b;
    }
    for (const b of detail) {
      if (b[7] || b[10] || (retrofit && b !== target)) continue;
      const complete = b[4];
      // 新建街坊的同批楼栋错开一个施工阶段，更新街坊只改造主楼上部。
      const advance = retrofit ? 0 : Math.floor(U.hash2(c, b[8], 57) * 3) - 1;
      const phase = U.clamp(step + (step === 1 || step === 8 ? 0 : advance), 1, 8);
      const base = retrofit ? complete * .82 : 0;
      b[11] = phase;
      b[12] = base;
      b[4] = Math.min(complete, base + Math.max(.65, (complete - base) * (phase - 1) / 7));
    }
  }
  Renderer.prototype.cellBuildings = function (c, coarse, capture) {
    const city = this.game.city, L = city.lu[c];
    const landmark = city.protectedId[c] - 1;
    const lmD = landmark >= 0 ? D.landmarks[landmark] : null;   // 切换地图的瞬间城市与地图数据可能尚未对应
    if (lmD && city.landmarkOn[landmark] && lmD.kind === 'campus' && !this._facm?.plots?.byId.has(lmD.id)) return null;
    if (this._facm && this._facm.city === city && this._facm.cells.has(c)) return null;   // 任务设施模型所在格
    if (!city.street[c] && L !== LU.RURAL) return null;
    if (city.bh[c] <= 0) return null;
    if (city.landFrac[c] * (1 - city.taken[c]) < 0.15) return null;
    if (L === LU.RURAL && city.pop[c] < 12) return null;
    if (L !== LU.RURAL && L !== LU.RES && L !== LU.MIX && L !== LU.COM && L !== LU.IND && L !== LU.INST) return null;
    const T = this._tod, work = T?.works?.get(c) || 0, tx = (T && T.cx.get(c)) || null, te = (T && T.ent && T.ent.get(c)) || null, h0 = city.bh[c];
    if (coarse && h0 * 1.3 < 22 && !tx) return null;
    // 按格缓存：道路通车（roadVersion / roadsBuilt）、填海成陆（terrainVer）或换城市时整体作废，格内输入变化时重算这一格
    let BC = this._bc;
    if (!BC || BC.city !== city || BC.built !== city.roadsBuilt || BC.ver !== (city.roadVersion || 0) || BC.geo !== city.bgeo || BC.tv !== city.terrainVer) BC = this._bc = { city: city, built: city.roadsBuilt, ver: city.roadVersion || 0, geo: city.bgeo, tv: city.terrainVer, m: new Map() };
    const rg = city.regions[city.region[c]], limits = (rg && rg.maxHeight) || D.maxHeight;
    const year = this.game.clock.y, cap = limits ? U.interp(limits, year) : Infinity;
    const front=this._facm?.fronts?.get(c);
    const sig = [this._facm?.plots?.version || 0, front?.id,front?.phase,front?city.jobs[c]:0,L, h0, work, city.street[c], city.landFrac[c], city.taken[c], city.pop[c] + city.jobs[c],
      city.urbanYear[c], rg && rg.form, rg && rg.plan, cap, tx && tx.key, te && te.join()].join('|');
    let e = BC.m.get(c);
    if (!e || e.sig !== sig) {
      if (capture && capture(c, h0, tx, te, cap, work, this._mt?.mask.get(c))) return null;
      const detail = this.placeBuildings(c, h0, tx, te, cap);
      if (detail && work) stageBuildings(c, detail, work);
      e = { sig, detail, far: null };
      if (detail) {
        const far = detail.filter(b => b[4] >= 22 || b[7]);
        if (far.length) e.far = far;
      }
      // 大图环游时只留最近一批地块，重新进入同一格可从城市状态和坐标还原。
      if (BC.m.size >= 8192) {
        const keys = BC.m.keys();
        for (let k = 0; k < 1024; k++) BC.m.delete(keys.next().value);
      }
      BC.m.set(c, e);
    }
    let out = coarse ? e.far : e.detail;
    if (!out) return null;
    // 地面 / 高架地铁占用的子地块上的房屋已拆除（syncMetroMask）
    const mm = this._mt && this._mt.mask.get(c);
    if (mm) { out = out.filter(function (b) { return !(boxBits(b) & mm); }); if (!out.length) return null; }
    return out;
  };
  Renderer.prototype.placeBuildings = function (c, h0, tx, te, cap) {
    const city = this.game.city, L = city.lu[c], W = city.W, i = c % W, j = (c / W) | 0;
    const hs = function (k) { return U.hash2(c, k, 91); };
    const lf = city.landFrac[c] * (1 - city.taken[c]), fill0 = Math.sqrt(U.clamp(lf, 0, 1));
    const dens = U.clamp((city.pop[c] + city.jobs[c]) / 3000, 0.2, 1);
    const sf = this.streetField(), th = sf.ang[c] + (hs(93) - 0.5) * 0.35 * (1 - sf.coh[c]);
    const rk = this._rk || (this._rk = this.regionKey()), rg = city.regions && city.regions[city.region[c]], uy = city.urbanYear[c];
    const hb = city.bh[c];   // 形态按完工楼高判断，避免施工时街区布局跳变
    const historic = rg && rg.plan === 'oldmix' && cap <= 30 && (L === LU.RES || L === LU.MIX || L === LU.COM);
    const segs = this.bldSegs(city, i, j), placed = [], out = [], sites=this._facm?.plots?.cells.get(c);
    // 能否放下：整栋在本格内、离道路与铁路至少退界 sb、不压水面（bFits），与已放的楼至少隔 gap
    const ok = function (R, sb, gap) {
      for (const P of placed) if (bRectsHit(R, P, gap)) return false;
      return bFits(city, segs, R, i, j, sb) && !CM.GroundSites.conflict(sites,R);
    };
    if (te) for (const q of te) placed.push(bRect(q[0], q[1], q[2], q[3], q[4]));   // 地下车站的出入口亭（只占位，不出楼）
    const district=this._facm?.fronts?.get(c);
    const officeShare=city.jobs[c]/Math.max(1,city.pop[c]+city.jobs[c]);
    const put = function (R, h, tag) { placed.push(R); out.push([R.cx - i - R.hl, R.cy - j - R.hw, R.cx - i + R.hl, R.cy - j + R.hw, h, L, R.a, tag || 0]); };
    const lerp = function (r, t) { return r[0] + (r[1] - r[0]) * t; };
    const hv = function (k, lo, hi) { return h0 * (lo + (hi - lo) * hs(600 + k)); };
    // 沿街排楼：沿每条道路 / 支路的两侧，按街道自己的长度位置排（相邻两格得到同一排楼的前后两段）
    // o：d 进深、fl 面宽、gap 楼间距（格，区间）；sb 退界；prob 每个位置放楼的概率；n 本次最多几栋；main 只沿主干道；h(k) 楼高
    const front = function (o) {
      const n0 = out.length;
      for (const s of segs) {
        if ((!s.st && !(o.bank && s.water)) || (o.main && s.hw < 0.05)) continue;
        const verge = s.hw + o.sb + (s.water ? 0.012 : 0);
        const sk = (Math.round(s.ax * 97) * 73856093) ^ (Math.round(s.ay * 97) * 19349663) ^ (Math.round(s.bx * 89) * 83492791);
        for (let side = 0; side < 2; side++) {
          const sg = side ? -1 : 1, sd = sk + side * 7919;
          let t = 0.006 + U.hash2(sd, 1, 53) * 0.02, n = 0;
          while (t < s.L && out.length - n0 < o.n) {
            const fl = lerp(o.fl, U.hash2(sd, n * 4 + 1, 57)), d = lerp(o.d, U.hash2(sd, n * 4 + 2, 57)), gp = lerp(o.gap, U.hash2(sd, n * 4 + 3, 57)), pr = U.hash2(sd, n * 4 + 4, 57);
            const tc = Math.min(t + fl / 2, s.L - fl / 2), off = sg * (verge + d / 2);
            const cx = s.ax + s.ux * tc - s.uy * off, cy = s.ay + s.uy * tc + s.ux * off;
            t += fl + gp; n++;
            if (cx < i || cx >= i + 1 || cy < j || cy >= j + 1 || pr > o.prob) continue;
            const a = Math.atan2(s.uy, s.ux);
            let R = bRect(cx, cy, fl / 2, d / 2, a);
            // 跨出本格的楼沿街截短到格边（相邻格接着排，沿街立面基本连续）
            const fit = clipToCell(R, i, j); if (!fit || fit.hl * 2 < o.fl[0] * 0.45) continue;
            R = fit;
            if (!ok(R, o.sb * 0.8, o.g || 0.002)) {
              // 放不下时缩小一号再试（临街一面仍贴着退界线）
              const off2 = sg * (verge + d * 0.42), tcc = (R.cx - s.ax) * s.ux + (R.cy - s.ay) * s.uy;
              R = bRect(s.ax + s.ux * tcc - s.uy * off2, s.ay + s.uy * tcc + s.ux * off2, R.hl * 0.64, d * 0.42, a);
              if (!ok(R, o.sb * 0.8, o.g || 0.002)) continue;
            }
            put(R, o.h(out.length, R), o.tag);
            // 商圈沿现有街面生长。店铺只取真正临街的楼，保留楼基、限高、住宅及站城综合体。
            if(district && s.st && !o.tag && !historic && hs(970+out.length)<.34+.12*district.phase+.18*officeShare)
              out[out.length-1][13]=1;
          }
        }
      }
    };
    // 街坊内部按排切地块。以地块中心而非遍历次序取样，一侧增建不会打乱另一侧的随机数。
    const fill = function (o) {
      const a = o.a != null ? o.a : th, ca = Math.cos(a), sa = Math.sin(a), cx = i + 0.5, cy = j + 0.5;
      const cut = CM.Buildings.rows(segs, cx, cy, ca, sa);
      const half = Math.min(0.08, o.sv * 0.22), jitter = o.jit || 0;
      const rows = Math.ceil((Math.abs(ca) + Math.abs(sa)) / o.sv);
      // 先按格内固定次序打散行号。栋数达到上限时，空地不会总落在街坊南侧。
      const order = Array.from({ length: rows }, (_, n) => n);
      for (let n = rows - 1; n > 0; n--) {
        const p = Math.floor(hs(918 + n) * (n + 1));
        const tmp = order[n]; order[n] = order[p]; order[p] = tmp;
      }
      for (const row of order) {
        if (out.length >= o.n) return;
        const v = (row - (rows - 1) / 2) * o.sv;
        for (const [lo, hi] of cut(v, half, o.sb)) {
          const span = hi - lo;
          if (span < o.su * 0.42) continue;
          const count = Math.max(1, Math.round(span / o.su)), step = span / count;
          for (let lot = 0; lot < count; lot++) {
            if (out.length >= o.n) return;
            const u = lo + (lot + 0.5) * step, k = 1 + row * 4096 + Math.round((u + 0.72) * 2048);
            if (hs(500 + k) > o.prob) continue;
            const ju = (hs(300 + k) - 0.5) * Math.min(jitter, step * 0.25);
            const jv = (hs(400 + k) - 0.5) * jitter;
            const x = cx + (u + ju) * ca - (v + jv) * sa, y = cy + (u + ju) * sa + (v + jv) * ca;
            const sz = o.size(k), hl = Math.min(sz[0], (step - o.g) * 0.5 - Math.abs(ju));
            if (hl < sz[0] * 0.52) continue;
            let R = bRect(x, y, hl, sz[1], a);
            if (!ok(R, o.sb, o.g)) {
              R = bRect(x, y, hl * 0.74, sz[1] * 0.82, a);
              if (!ok(R, o.sb, o.g)) continue;
            }
            put(R, o.h(k), o.tag);
          }
        }
      }
    };
    // 站城一体开发与站内商业街（主线程按道路与水面算好的位置，见 todSpot）
    if (tx) {
      const S = tx.spot, R = bRect(S[0], S[1], S[2], S[3], S[4]);
      if (tx.lv >= 3) {
        placed.push(R);
        out.push([R.cx - i - R.hl, R.cy - j - R.hw, R.cx - i + R.hl, R.cy - j + R.hw, tx.pod, L === LU.RES ? LU.MIX : L, R.a, 'todp']);
        // 塔楼立在裙楼上：沿裙楼长边排开，最高的一座在中间偏车站一侧
        const n = tx.towers.length, step = R.hl * 2 / (n + 0.6);
        for (let k = 0; k < n; k++) {
          const u = -R.hl + step * (k + 0.8), side = (k % 2 ? 0.18 : -0.12) * R.hw, tw = Math.min(step * 0.42, R.hw * 0.62, 0.05), td = Math.min(R.hw * 0.55, 0.046);
          out.push([R.cx + u * R.ca - side * R.sa - i - tw, R.cy + u * R.sa + side * R.ca - j - td, R.cx + u * R.ca - side * R.sa - i + tw, R.cy + u * R.sa + side * R.ca - j + td, tx.towers[k], LU.COM, R.a, 'todt']);
        }
      } else { put(R, tx.pod, 'tods'); }
    }
    // 城市形态（v3.2）：片区可在地图数据里用 form 指定（perimeter 围合街坊、rows 行列式、village 密集低层、podium 裙楼塔楼）；
    // 没写时按地区风格、用地、楼高、密度与城市化年份推断
    const resForm = (rg && rg.form) || (rk === 'eu' ? (hb <= 40 ? 'perimeter' : null)
      : rk === 'cn' ? (hb <= 30 && dens > 0.55 && uy < 2000 && hs(97) < 0.3 ? 'village' : hb >= 15 && uy >= 1975 ? 'rows' : null)
      : (rk === 'jp' && hb <= 24 && dens > 0.45) || (rk === 'tw' && hb <= 30 && dens > 0.5 && hs(97) < 0.5) ? 'village' : null);
    const perimeter = function (n) { front({ d: [0.05, 0.062], fl: [0.07, 0.13], gap: [0.002, 0.006], sb: 0.006, prob: (0.72 + 0.26 * dens) * fill0, n: n, h: function (k) { return hv(k, 0.88, 1.12); } }); };
    // 裙楼加塔楼：裙楼沿主路，塔楼退到裙楼靠里的一侧
    const podium = function (n) {
      const n0 = out.length;
      front({ d: [0.12, 0.16], fl: [0.18, 0.28], gap: [0.05, 0.1], sb: 0.01, prob: 1, n: n, h: function () { return Math.min(24, h0 * 0.28); }, g: 0.01 });
      if (out.length === n0) fill({ su: 0.3, sv: 0.3, prob: 1, n: n0 + 1, sb: 0.012, g: 0.01, size: function () { return [0.13, 0.11]; }, h: function () { return Math.min(24, h0 * 0.28); } });
      for (let k = n0, m = out.length; k < m; k++) {
        // 出入口亭仅占位，不在 out 中。按本批实际生成的裙楼定位对应的塔楼。
        const R = placed[placed.length - m + k], tw = Math.min(0.05, R.hl * 0.6), td = Math.min(0.045, R.hw * 0.62), sh = R.hw * 0.25 * (hs(120 + k) < 0.5 ? 1 : -1), su = (hs(121 + k) - 0.5) * (R.hl - tw);
        const x = R.cx + su * R.ca - sh * R.sa, y = R.cy + su * R.sa + sh * R.ca;
        out.push([x - i - tw, y - j - td, x - i + tw, y - j + td, hv(k, 0.85, 1.15), L, R.a, 0]);
      }
    };
    const towers = function (n, sz) { fill({ su: 0.22, sv: 0.22, jit: 0.05, prob: 0.85, n: out.length + n, sb: 0.02, g: 0.03, size: function (k) { const s = sz * (0.9 + 0.25 * hs(24 + k)); return [s, s * 0.9]; }, h: function (k) { return hv(k, 0.8, 1.2); } }); };
    if (historic) {
      // 有明确低层限高的老城街坊。先保留沿街、沿河的窄面宽宅地，再向里分排留巷。
      const house = k => Math.min(17, Math.max(5, h0 * 0.68)) * (0.68 + hs(k + 511) * 0.4);
      front({ bank: true, d: [0.05, 0.082], fl: [0.048, 0.094], gap: [0.006, 0.015], sb: 0.006,
        prob: (0.68 + 0.3 * dens) * fill0, n: 16, g: 0.004, h: house });
      fill({ su: 0.124, sv: 0.109, jit: 0.012, prob: (0.6 + dens * 0.38) * fill0, n: 22 + Math.round(16 * dens),
        sb: 0.006, g: 0.008, size: k => [0.041 + 0.014 * hs(734 + k), 0.035 + 0.009 * hs(739 + k)], h: house });
    } else switch (L) {
      case LU.RURAL: {
        if (hs(2) < 0.45) {
          front({ d: [0.028, 0.036], fl: [0.035, 0.05], gap: [0.25, 0.45], sb: 0.01, prob: 0.6, n: 1, h: function () { return 4 + hs(11) * 4; } });
          if (!out.length) fill({ su: 0.34, sv: 0.34, jit: 0.1, prob: 0.4, n: 1, sb: 0.01, g: 0.01, size: function () { return [0.018, 0.016]; }, h: function () { return 4 + hs(11) * 4; } });
        }
        break;
      }
      case LU.RES: case LU.MIX: {
        if (resForm === 'perimeter') { perimeter(16); }
        else if (resForm === 'rows' && hb <= 60) {
          // 行列式板楼：南北朝向，楼间距随楼高（日照间距），主干道沿街可有底商
          // v4.1（玩家反馈：城市不够真实）：住宅区沿街也有两三层的底商；2000 年前建成的小区多是六七层的多层板楼，新小区高低错落
          front({ d: [0.03, 0.036], fl: [0.05, 0.08], gap: [0.01, 0.02], sb: 0.006, prob: L === LU.MIX ? 0.75 : 0.4, n: L === LU.MIX ? 6 : 3, main: L === LU.MIX, h: function (k) { return 7 + hs(140 + k) * 5; } });
          const old = uy < 2000 && hs(132) < 0.7, hRow = function (k) { return old ? Math.min(h0, 21) * (0.85 + 0.2 * hs(600 + k)) : hv(k, 0.72, 1.22); };
          const a = U.clamp(th, -0.26, 0.26), len = 0.11 + 0.05 * hs(131), sv = Math.max(0.12, (14 + 0.85 * (old ? Math.min(h0, 21) : h0)) / CFG.CELL_M + 0.05);
          fill({ a: a, su: len * 2 + 0.035, sv: sv, jit: 0.02, prob: 0.94, n: out.length + 12, sb: 0.012, g: 0.018, size: function (k) { return [len * (0.85 + 0.3 * hs(150 + k)), 0.026]; }, h: hRow });
          fill({ a: a, su: 0.16, sv: 0.16, jit: 0.05, prob: 0.35, n: out.length + 2, sb: 0.012, g: 0.016, size: function (k) { return [0.028 + 0.012 * hs(180 + k), 0.022 + 0.008 * hs(181 + k)]; }, h: function (k) { return 6 + hs(182 + k) * 6; } });   // 幼儿园、会所等低层配套
        }
        else if (resForm === 'village') {
          const hh = function (k) { return Math.min(h0, 30) * (0.65 + 0.5 * hs(160 + k)); };
          front({ d: [0.03, 0.045], fl: [0.03, 0.055], gap: [0.004, 0.012], sb: 0.004, prob: (0.7 + 0.25 * dens) * fill0, n: 16, h: hh, g: 0.004 });
          fill({ su: 0.066, sv: 0.066, jit: 0.02, prob: (0.5 + 0.4 * dens) * fill0, n: out.length + 18, sb: 0.004, g: 0.006, size: function (k) { const s = 0.021 + 0.008 * hs(170 + k); return [s, s * (0.85 + 0.2 * hs(171 + k))]; }, h: hh });
        }
        else if (resForm === 'podium') podium(1);
        else if (hb > 40) {
          // 高层住宅：点式塔楼，沿街配一两栋低层
          towers(dens > 0.6 ? 5 : 4, 0.05);   // v4.1：一个 250 m 街坊里四五栋塔楼（以前两三栋，高层住区显得空）
          front({ d: [0.034, 0.045], fl: [0.05, 0.08], gap: [0.03, 0.06], sb: 0.008, prob: 0.55, n: 4, h: function (k) { return Math.min(h0, 20) * (0.6 + 0.4 * hs(34 + k)); } });
        } else {
          // 普通低层、多层住宅：沿街为主，街坊里零星几栋
          front({ d: [0.04, 0.056], fl: [0.045, 0.085], gap: [0.012, 0.03], sb: 0.008, prob: (0.3 + 0.55 * dens) * fill0, n: 12, h: function (k) { return hv(k, 0.7, 1.3); } });
          fill({ su: 0.1, sv: 0.1, jit: 0.035, prob: (0.32 + 0.4 * dens) * fill0, n: out.length + 7, sb: 0.01, g: 0.012, size: function (k) { const s = 0.026 + 0.014 * hs(40 + k); return [s, s * (0.7 + 0.3 * hs(41 + k))]; }, h: function (k) { return hv(k, 0.55, 1.1); } });
        }
        break;
      }
      case LU.COM: {
        if (hb > 50 && (!rg || !rg.form || rg.form === 'podium')) {   // 商务区：裙楼加塔楼，旁边一两栋配楼
          podium(2);
          front({ d: [0.04, 0.06], fl: [0.06, 0.1], gap: [0.01, 0.025], sb: 0.008, prob: 0.6, n: 4, h: function (k) { return hv(k, 0.3, 0.6); } });
          break;
        }
        if (rk === 'eu' || (rg && rg.form === 'perimeter')) { perimeter(14); break; }   // 欧洲老城的商业街坊
        // 普通商业：沿街成排，其中一栋较高
        front({ d: [0.05, 0.07], fl: [0.06, 0.11], gap: [0.008, 0.02], sb: 0.008, prob: 0.8 * fill0, n: 9, h: function (k) { return k === 0 ? hv(k, 0.85, 1.15) : hv(k, 0.35, 0.7); } });
        if (!out.length) fill({ su: 0.3, sv: 0.3, prob: 1, n: 1, sb: 0.012, g: 0.01, size: function () { return [0.09, 0.08]; }, h: function (k) { return hv(k, 0.85, 1.15); } });
        if (out.length < 7) fill({ su: 0.14, sv: 0.14, jit: 0.04, prob: 0.4 * fill0, n: out.length + 4, sb: 0.01, g: 0.012, size: function (k) { const s = 0.034 + 0.014 * hs(70 + k); return [s, s * 0.8]; }, h: function (k) { return hv(k, 0.4, 0.8); } });
        break;
      }
      case LU.IND: {
        front({ d: [0.12, 0.17], fl: [0.16, 0.3], gap: [0.03, 0.06], sb: 0.015, prob: 0.65, n: 3, g: 0.02, h: function (k) { return hv(k, 0.8, 1.1); } });
        if (!out.length) fill({ su: 0.3, sv: 0.26, prob: 0.6, n: 2, sb: 0.015, g: 0.02, size: function () { return [0.12, 0.07]; }, h: function (k) { return hv(k, 0.8, 1.1); } });
        break;
      }
      case LU.INST: {
        front({ d: [0.08, 0.11], fl: [0.12, 0.2], gap: [0.04, 0.08], sb: 0.015, prob: 0.55, n: 3, g: 0.02, h: function (k) { return hv(k, 0.8, 1.1); } });
        break;
      }
    }
    // 密集的办公区先保留主体塔楼，在剩余的独立地块补沿街配楼。
    if (!historic && L === LU.COM && hb > 60 && dens > 0.6 && out.length < 11) {
      fill({ su: 0.145, sv: 0.142, jit: 0.016, prob: 0.8 * fill0, n: 11, sb: 0.008, g: 0.012,
        size: k => [0.043 + 0.015 * hs(317 + k), 0.037 + 0.01 * hs(318 + k)],
        h: k => Math.min(98, h0 * (0.18 + 0.33 * hs(321 + k))) });
    }
    // 兜底补楼（v4.1 玩家反馈：街坊里大片空地）：小区内部小路很密时，长板楼、大楼放不进路网格子，整片空着；
    // 格内楼太少就按街道方向补一批小尺寸的点式楼与低层楼（高层片区补中层，低层片区补低层）
    if (out.length < 5 && (L === LU.RES || L === LU.MIX || L === LU.COM || L === LU.INST) && dens > 0.3) {
      fill({ su: 0.085, sv: 0.085, jit: 0.025, prob: (0.55 + 0.35 * dens) * fill0, n: out.length + 8, sb: 0.006, g: 0.01,
        size: function (k) { return [0.022 + 0.012 * hs(700 + k), 0.018 + 0.01 * hs(701 + k)]; }, h: function (k) { return hb > 40 ? hv(k, 0.3, 0.6) : hv(k, 0.55, 1.05); } });
    }
    // [8] 为格内地块和层别确定的稳定编号。地块随道路或实际开发变化重算，镜头和风格不参与。
    const keep = city.taken[c] > 0.05 ? Math.round(out.length * (1 - city.taken[c])) : out.length;
    const res = [];
    for (let k = 0; k < out.length; k++) {
      const b = out[k];
      if (k >= keep && !b[7]) continue;
      b[4] = Math.min(cap, b[4]);
      if (b[4] <= 0) continue;
      b[8] = CM.Buildings.id(c, b, b[7] === 'todt' ? 1 : 0);
      b[9] = cap;
      if (historic && !b[7]) b[10] = true;
      if(district && !b[7] && !historic){
        const business=district.office && b[4]>=24 && (L===LU.COM || officeShare>.43) &&
          hs(910+k)<.19*district.phase+.29*officeShare+(tx?.lv>0?.12:0);
        if(business)b[13]=2;
        else if(L===LU.COM && !b[13])b[13]=1;
      }
      res.push(b);
    }
    return res.length ? res : null;
  };

  function airportPlanRadius(lm) {
    return lm.kind === 'terminal' ? Math.hypot(lm.w, lm.d) / 2 : lm.w;
  }
  Renderer.prototype.drawGround = function (ctx, X0, Y0, X1, Y1, lvl) {
    const TH = this.surfaceTheme(), GROUND = TH.ground;
    const g = this.game, city = g.city, W = city.W, H = city.H, Geo = CM.Geo;
    const i0 = Math.max(0, Math.floor(X0)), j0 = Math.max(0, Math.floor(Y0)), i1 = Math.min(W, Math.ceil(X1)), j1 = Math.min(H, Math.ceil(Y1));
    const px = 1 / lvl;
    const inBox = function (b, m) { return b[2] >= X0 - m && b[0] <= X1 + m && b[3] >= Y0 - m && b[1] <= Y1 + m; };
    const nearby = (key, items) => Geo.visible(key, items, X0 - 0.5, Y0 - 0.5, X1 + 0.5, Y1 + 0.5);
    ctx.fillStyle = GROUND.land; ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
    // 总览、地面块线程和三维使用相同的镇区边界，不改模拟的街道标记。
    // 地块底色（按颜色批量）
    const paths = new Map();
    const P = function (col) { let p = paths.get(col); if (!p) { p = new Path2D(); paths.set(col, p); } return p; };
    let anyHill = false;
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const c = j * W + i, L = city.lu[c];
        let col;
        if (L === LU.WATER) col = GROUND.farm[0];
        else if (L === LU.HILL) { col = GROUND.farm[0]; anyHill = true; }   // 山体另行平滑绘制（见下）
        else if (L === LU.AIRPORT) col = GROUND.airport;
      else if (city.street[c] && L !== LU.PARK) col = GROUND.urban[L] || GROUND.urban[0];
        else col = GROUND.farm[Math.floor(U.hash2(i >> 1, j >> 1, 3) * 3)];
        P(col).rect(i - px, j - px, 1 + 2 * px, 1 + 2 * px);
      }
    }
    // 按颜色固定顺序填充：各格向外多画 1 像素，相邻不同颜色的重叠处取决于先后，顺序固定后相邻地图块、分条绘制的结果一致
    Array.from(paths.keys()).sort().forEach(function (col) { ctx.fillStyle = col; ctx.fill(paths.get(col)); });
    // 山体：按格的掩膜先做 3×3 平均（零散的单格淡出、成片的连成整体），再双线性放大，边缘柔和、不再是一格一格的方块；
    // 四周多取一格，跨块连续；颜色随平滑噪声略有深浅
    if (anyHill) {
      const mw = i1 - i0 + 2, mh = j1 - j0 + 2, mc = makeCanvas(mw, mh), mx = mc.getContext('2d'), img = mx.createImageData(mw, mh), d = img.data;
      // 沙漠保护区（v3.0，片区 sand: true，如金字塔高原）用沙色，其余风景区为雾蓝绿色
      const shades = GROUND.hill.map(function (h) { return U.hex2rgb(h); }), sandS = (GROUND.sand || GROUND.hill).map(function (h) { return U.hex2rgb(h); }), sandR = city.regions.map(function (r) { return !!r.sand; });
      const isHill = function (i, j) { return city.lu[U.clamp(j, 0, H - 1) * W + U.clamp(i, 0, W - 1)] === LU.HILL ? 1 : 0; };
      for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
        const i = i0 - 1 + x, j = j0 - 1 + y;
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += isHill(i + dx, j + dy) * (dx && dy ? 0.5 : 1);
        const cover = (s + isHill(i, j) * 2) / 9;   // 中心 3、四邻各 1、四角各 0.5，权重合计 9
        if (cover < 0.3) continue;
        const sh = sandR[city.region[U.clamp(j, 0, H - 1) * W + U.clamp(i, 0, W - 1)]] ? sandS : shades;
        const t = U.noise2(i * 0.18, j * 0.18, 5) * 2, k = Math.min(1, Math.floor(t)), f = t - k, a = sh[k], b = sh[k + 1], o = (y * mw + x) * 4;
        d[o] = a[0] + (b[0] - a[0]) * f; d[o + 1] = a[1] + (b[1] - a[1]) * f; d[o + 2] = a[2] + (b[2] - a[2]) * f;
        d[o + 3] = Math.round(255 * U.clamp((cover - 0.3) / 0.45, 0, 1));
      }
      mx.putImageData(img, 0, 0);
      ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(mc, 0, 0, mw, mh, i0 - 1, j0 - 1, mw, mh);   // 第 x 个像素对应格 i0 − 1 + x，像素中心即格中心
      ctx.restore();
    }
    // 林地（真实范围）
    ctx.fillStyle = GROUND.wood;
    const wp = new Path2D();
    for (const f of nearby('woods', Geo.view('woods'))) if (inBox(f.bbox, 0.5)) wp.addPath(this.featurePath(f, true));   // 画面用去台阶的副本（Geo.view，v3.4）
    ctx.fill(wp, 'nonzero');   // 环方向已统一（geo.js orient），重叠的林地叠加而不抵消
    // 风景区山体：雾蓝绿色
    // 逐个填充：风景区内常有嵌套的子景区，合在一条路径里用奇偶规则会互相抵消成空洞
    ctx.fillStyle = GROUND.hill[0]; ctx.globalAlpha = 0.85;
    // 范围中心落在沙漠片区（sand）里的保护区用沙色（同一范围在 OSM 里常有两个名称）
    const sandAt = function (f) { const i = Math.floor((f.bbox[0] + f.bbox[2]) / 2), j = Math.floor((f.bbox[1] + f.bbox[3]) / 2); return i >= 0 && j >= 0 && i < city.W && j < city.H && !!city.regions[city.region[j * city.W + i]].sand; };
    for (const f of nearby('reserves', Geo.view('reserves'))) if (inBox(f.bbox, 0.5)) { ctx.fillStyle = sandAt(f) ? (GROUND.sand || GROUND.hill)[0] : GROUND.hill[0]; ctx.fill(this.featurePath(f, true), 'evenodd'); }
    ctx.globalAlpha = 1;
    // 公园（真实范围）
    const pp = new Path2D();
    for (const f of nearby('parks', Geo.view('parks'))) if (inBox(f.bbox, 0.5)) pp.addPath(this.featurePath(f, true));
    ctx.fillStyle = GROUND.park; ctx.fill(pp, 'nonzero');
    if (lvl >= 16) { ctx.strokeStyle = GROUND.parkEdge; ctx.lineWidth = px * 1.2; ctx.stroke(pp); }
    // 旧机场跑道
    const ab = city.airportBox;
    if(this._facm?.city===city)for(const [x,y,x1,y1,w] of this._facm.airside||[]){
      if(!inBox([Math.min(x,x1),Math.min(y,y1),Math.max(x,x1),Math.max(y,y1)],1))continue;
      ctx.lineCap='butt';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x1,y1);
      ctx.lineWidth=w;ctx.strokeStyle=GROUND.apron;ctx.stroke();
    }
    let rw = D.airport && D.airport.runway;
    // 跑道延长段的填海尚未成陆时，跑道止于原来的端点
    const rx = D.airport && D.airport.runwayExt, rxr = rx && (D.reclaim || []).find(function (r) { return r.id === rx.reclaim; });
    if (rw && rxr && rxr.year > city.terrainYear) rw = [rw[0], rx.end];
    if (rw && city.lu.indexOf(LU.AIRPORT) >= 0 && inBox([Math.min(rw[0][0], rw[1][0]), Math.min(rw[0][1], rw[1][1]), Math.max(rw[0][0], rw[1][0]), Math.max(rw[0][1], rw[1][1])], 1)) {
      // 指定方向的跑道（如伸入海港的启德跑道）
      ctx.lineCap = 'butt';
      ctx.strokeStyle = GROUND.apron; ctx.lineWidth = 0.55; ctx.beginPath(); ctx.moveTo(rw[0][0], rw[0][1]); ctx.lineTo(rw[1][0], rw[1][1]); ctx.stroke();
      ctx.strokeStyle = GROUND.runway; ctx.lineWidth = 0.26; ctx.stroke();
      ctx.strokeStyle = '#f4f4f0'; ctx.lineWidth = Math.max(px, 0.02); ctx.setLineDash([0.3, 0.3]); ctx.stroke(); ctx.setLineDash([]);
    } else if (ab && city.lu.indexOf(LU.AIRPORT) >= 0 && inBox(ab, 1)) {
      const cx = (ab[0] + ab[2]) / 2, len = (ab[3] - ab[1]) * 0.78, y0 = (ab[1] + ab[3]) / 2 - len / 2;
      ctx.fillStyle = GROUND.runway; ctx.fillRect(cx - 0.12, y0, 0.24, len);
      ctx.strokeStyle = '#f4f4f0'; ctx.lineWidth = Math.max(px, 0.02); ctx.setLineDash([0.3, 0.3]);
      ctx.beginPath(); ctx.moveTo(cx, y0 + 0.2); ctx.lineTo(cx, y0 + len - 0.2); ctx.stroke(); ctx.setLineDash([]);
    }
    // 其他机场的跑道（v2.2，如香港国际机场的三条跑道）：按启用年份画，跑道所在须已成陆
    const ryear = g.clock.y + ((g.clock.m || 1) - 1) / 12;
    for (const r of D.runways || []) {
      if (r.taxi) {   // 滑行道（v3.3）：停机坪色、无中线，可跨水
        if (ryear < r.from) continue;
        ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(r.a[0], r.a[1]); ctx.lineTo(r.b[0], r.b[1]); ctx.strokeStyle = GROUND.apron; ctx.lineWidth = r.w || 0.22; ctx.stroke(); continue;
      }
      if (ryear < r.from || !inBox([Math.min(r.a[0], r.b[0]), Math.min(r.a[1], r.b[1]), Math.max(r.a[0], r.b[0]), Math.max(r.a[1], r.b[1])], 1)) continue;
      if (city.waterAt((r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2)) continue;
      ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(r.a[0], r.a[1]); ctx.lineTo(r.b[0], r.b[1]);
      ctx.strokeStyle = GROUND.apron; ctx.lineWidth = 0.55; ctx.stroke();
      ctx.strokeStyle = GROUND.runway; ctx.lineWidth = 0.24; ctx.stroke();
      ctx.strokeStyle = '#f4f4f0'; ctx.lineWidth = Math.max(px, 0.02); ctx.setLineDash([0.3, 0.3]); ctx.stroke(); ctx.setLineDash([]);
    }
    // 场地按实际用地投影，在岸线、路面和桥面之下绘制。
    const plots=this._facm?.city===city && this._facm.plots;
    if (plots) CM.NativeMap.flatSites(this,ctx,TH,lvl,[X0,Y0,X1,Y1]);
    for(let k=0;k<D.landmarks.length;k++){
      const lm=D.landmarks[k];if(!city.landmarkOn[k] || plots && plots.byId.has(lm.id) || !['campus','expo','conference'].includes(lm.kind))continue;
      const radius=Math.hypot(lm.w,lm.d)/CFG.CELL_M/2;if(!inBox([lm.x-radius,lm.y-radius,lm.x+radius,lm.y+radius],.1))continue;
      ctx.save();ctx.translate(lm.x,lm.y);ctx.rotate((lm.rot||0)*Math.PI/180);
      ctx.fillStyle=lm.kind === 'campus' ? TH.ground.campus : TH.ground.civic;
      ctx.fillRect(-lm.w*.47/CFG.CELL_M,-lm.d*.47/CFG.CELL_M,lm.w*.94/CFG.CELL_M,lm.d*.94/CFG.CELL_M);ctx.restore();
    }
    const facm = this._facm && this._facm.city === city ? this._facm.list : [];
    for (const it of facm) {
      const lm = it.lm; if (plots && plots.byId.has(lm.id) || !['campus', 'expo'].includes(lm.kind)) continue;
      const radius = Math.hypot(lm.w, lm.d) / CFG.CELL_M / 2; if (!inBox([lm.x - radius, lm.y - radius, lm.x + radius, lm.y + radius], .1)) continue;
      ctx.fillStyle = lm.kind === 'campus' ? TH.ground.campus : TH.ground.civic;
      ctx.fillRect(lm.x - lm.w * .47 / CFG.CELL_M, lm.y - lm.d * .47 / CFG.CELL_M, lm.w * .94 / CFG.CELL_M, lm.d * .94 / CFG.CELL_M);
    }
    // 水系（真实岸线）
    const wpth = new Path2D();
    const water = nearby('water', Geo.view('water'));
    for (const f of water) if (inBox(f.bbox, 0.5)) wpth.addPath(this.featurePath(f, true));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // 历史海岸线：尚未填海成陆的区域仍画成水面（单独以 nonzero 填充，避免与海域多边形的奇偶规则抵消）
    // v2.1：填海范围按平滑后的实际水面（city.reclaimWater），岸线只描旧海岸一侧
    const rpth = new Path2D(), redge = new Path2D(); let anyRc = false;
    for (const f of city.reclaimWater ? city.reclaimWater() : []) if (inBox(f.bbox, 0.5)) {
      rpth.addPath(this.featurePath(f, true)); anyRc = true;
      let ep = this.geoPaths.get(f.edge);
      if (!ep) { ep = new Path2D(); const e = f.edge; for (let q = 0; q + 3 < e.length; q += 4) { ep.moveTo(e[q], e[q + 1]); ep.lineTo(e[q + 2], e[q + 3]); } this.geoPaths.set(f.edge, ep); }
      redge.addPath(ep);
    }
    const wbank = new Path2D(); for (const f of water) if (inBox(f.bbox, 0.5)) wbank.addPath(this.bankPath(f));
    ctx.strokeStyle = GROUND.bank; ctx.lineWidth = Math.max(0.05, px * 2.4); ctx.stroke(wbank);
    if (anyRc) ctx.stroke(redge);
    // nonzero：互相重叠的水面要素（如“什刹海”整体与其中的“后海”“前海”）叠加，以前按奇偶规则重叠处互相抵消，湖面空白只剩岸线
    ctx.fillStyle = GROUND.water; ctx.fill(wpth, 'nonzero');
    if (anyRc) ctx.fill(rpth, 'nonzero');
    // 水面波纹（近景）
    if (lvl >= 16) {
      ctx.save(); ctx.clip(wpth, 'nonzero');
      ctx.strokeStyle = GROUND.glint; ctx.lineWidth = px * 1.2;
      ctx.beginPath();
      // 波纹格点按世界坐标对齐（相邻地图块、分条绘制时图案连续）
      for (let j = Math.floor(Y0 / 0.7) * 0.7; j < Y1; j += 0.7) for (let i = Math.floor(X0 / 1.3) * 1.3; i < X1; i += 1.3) {
        const hx = U.hash2(Math.round(i * 10), Math.round(j * 10), 17); if (hx > 0.35) continue;
        const x = i + hx * 1.5, y = j + U.hash2(Math.round(i * 10), Math.round(j * 10), 18) * 0.5;
        ctx.moveTo(x, y); ctx.lineTo(x + 0.35, y - 0.06);
      }
      ctx.stroke(); ctx.restore();
    }
    for (const l of nearby('waterLines', Geo.waterLines)) {
      if (!inBox(l.bbox, 0.5)) continue;
      ctx.strokeStyle = GROUND.water; ctx.lineWidth = Math.max(l.w, px * 1.5);
      ctx.stroke(this.featurePath(l, false));
    }
    // 2D 建筑占地（近景才显示，保持平面图简洁）
    if (lvl >= 32) {
      const shadow = new Path2D();
      const fills = new Map();
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const c = j * W + i;
        if (this.isLmCenter(c)) continue;
        const bl = this.cellBuildings(c);
        if (!bl) continue;
        for (let k = 0; k < bl.length; k++) {
          const b = bl[k], q = bldCorners(b, i, j);
          // 投影：统一光照时光从西北上方来（与三维阳光同向），沿东南方向、长度随楼高；否则为略偏移的同形块。转动过的楼取楼与投影的凸包
          const L = Math.min(0.32, 0.004 + b[4] * 0.0026);
          const hull = convexHull(q.concat(q.map(p => [p[0] + L * 0.8, p[1] + L * 0.6])));
          hull.forEach(function (p, n) { if (n) shadow.lineTo(p[0], p[1]); else shadow.moveTo(p[0], p[1]); }); shadow.closePath();
          const col = U.rgb(this.bldTopColor(c, b[8], b));
          let fp = fills.get(col); if (!fp) { fp = new Path2D(); fills.set(col, fp); }
          q.forEach(function (p, n) { if (n) fp.lineTo(p[0], p[1]); else fp.moveTo(p[0], p[1]); }); fp.closePath();
        }
      }
      if (CM.Settings.get('lighting') !== false) { ctx.fillStyle = TH.shadow2d; ctx.fill(shadow); }
      ctx.strokeStyle = TH.bldStroke; ctx.lineWidth = px;
      fills.forEach(function (p, col) { ctx.fillStyle = col; ctx.fill(p); if (lvl >= 32) ctx.stroke(p); });
    }
    // 公园树木（2D）。原生地图由园路与专属用地分区显示绿化。
    if (lvl >= 32) {
      ctx.fillStyle = TH.parkTree;
      ctx.beginPath();
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const c = j * W + i, L = city.lu[c];
        if (L !== LU.PARK && L !== LU.HILL && city.wood[c] < 0.5) continue;
        for (let k = 0; k < 4; k++) {
          const x = i + 0.12 + U.hash2(c, k, 61) * 0.76, y = j + 0.12 + U.hash2(c, k, 62) * 0.76;
          if (city.waterAt(x, y) || city.bmask[Math.floor(y * city.BS) * city.BW + Math.floor(x * city.BS)] >= 2) continue;
          ctx.moveTo(x + 0.06, y); ctx.arc(x, y, 0.06, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }
    // 铁路
    const RD = TH.road;
    for (const r of nearby('rail', Geo.rail)) {
      if (!inBox(r.bbox, 0.5) || (r.flags & 2)) continue;
      if (!CM.City.railActiveAt(r, ryear)) continue;   // 按通车、停运年份和本地图的高铁年份出现
      const railPath = this.featurePath(r, false);
      ctx.strokeStyle = RD.railCase; ctx.lineWidth = Math.max(0.05, px * 2.6); ctx.stroke(railPath);
      ctx.strokeStyle = RD.rail; ctx.lineWidth = Math.max(0.025, px * 1.2);
      if (lvl >= 32) ctx.setLineDash([0.06, 0.06]);
      ctx.stroke(railPath); ctx.setLineDash([]);
    }
    // 隧道、有盖路段和很短的数据缺口处的连接段：线路不断开，长隧道画虚线（v2.9）
    for (const r of Geo.railJoins()) {
      if (!inBox(r.bbox, 0.5) || !CM.City.railActiveAt(r, ryear)) continue;
      const railPath = this.featurePath(r, false);
      if (r.dash) {   // 长隧道：淡色虚线，只示意线路在地下继续
        ctx.globalAlpha = 0.55; ctx.setLineDash([0.16, 0.12]);
        ctx.strokeStyle = RD.railCase; ctx.lineWidth = Math.max(0.04, px * 2); ctx.stroke(railPath);
        ctx.globalAlpha = 1; ctx.setLineDash([]);
        continue;
      }
      ctx.strokeStyle = RD.railCase; ctx.lineWidth = Math.max(0.05, px * 2.6); ctx.stroke(railPath);
      if (lvl >= 32) ctx.setLineDash([0.06, 0.06]);
      ctx.strokeStyle = RD.rail; ctx.lineWidth = Math.max(0.025, px * 1.2); ctx.stroke(railPath);
      ctx.setLineDash([]);
    }
    // 城墙（v3.1，D.walls）：砖石色的粗线，外侧一圈深色描边。y1 为拆除年份；kind 'concrete'（v3.9）为混凝土隔离墙：灰白墙身、细一些
    const wy = g.clock.y + ((g.clock.m || 1) - 1) / 12;
    for (const w of D.walls || []) {
      if ((w.year && wy < w.year) || (w.y1 && wy >= w.y1)) continue;
      const wp = this._wallPath || (this._wallPath = new WeakMap()); let path = wp.get(w);
      if (!path) { path = new Path2D(); for (const L of w.lines) { path.moveTo(L[0][0], L[0][1]); for (let k = 1; k < L.length; k++) path.lineTo(L[k][0], L[k][1]); } wp.set(w, path); }
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const cc = w.kind === 'concrete';
      ctx.strokeStyle = TH.night ? (cc ? '#3a3d42' : '#3f3a33') : (cc ? '#7d8188' : '#8f8573'); ctx.lineWidth = Math.max(cc ? 0.05 : 0.09, px * (cc ? 3.2 : 4.2)); ctx.stroke(path);
      ctx.strokeStyle = TH.night ? (cc ? '#7a7e84' : '#6a6252') : (cc ? '#e6e6e2' : '#cfc4ad'); ctx.lineWidth = Math.max(cc ? 0.03 : 0.055, px * (cc ? 1.9 : 2.6)); ctx.stroke(path);
    }
    // 国界（v3.6，D.borders）：真实国界线，淡色衬底上的紫色点划线（只是一条线，不是墙）
    for (const b of D.borders || []) {
      const bp = this._borderPath || (this._borderPath = new WeakMap()); let path = bp.get(b);
      if (!path) { path = new Path2D(); b.ring.forEach(function (p, k) { if (k) path.lineTo(p[0], p[1]); else path.moveTo(p[0], p[1]); }); path.closePath(); bp.set(b, path); }
      ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
      ctx.strokeStyle = TH.night ? 'rgba(24,20,34,0.6)' : 'rgba(255,255,255,0.8)'; ctx.lineWidth = Math.max(0.05, px * 3.6); ctx.stroke(path);
      ctx.setLineDash([0.14, 0.05, 0.03, 0.05]); ctx.strokeStyle = TH.night ? '#b89ce0' : '#6d3fa2'; ctx.lineWidth = Math.max(0.022, px * 1.5); ctx.stroke(path); ctx.setLineDash([]);
    }
    // 原生图幅已经投影了主楼与附属楼，不能再次绘制整片地标模型。
    for (let k = 0; k < D.landmarks.length; k++) {
      if (!city.landmarkOn[k] || plots && plots.byId.has(D.landmarks[k].id)) continue;
      const lm = D.landmarks[k], R = Math.max(lm.w, lm.d) / CFG.CELL_M;
      if (lm.x < X0 - R || lm.x > X1 + R || lm.y < Y0 - R || lm.y > Y1 + R) continue;
      this.drawLandmark2D(ctx, lm, lvl);
    }
    if (this._facm && this._facm.city === city) for (const it of this._facm.airs) {
      const R = airportPlanRadius(it.lm) / CFG.CELL_M;
      if (inBox([it.x - R, it.y - R, it.x + R, it.y + R], px)) this.drawLandmark2D(ctx, it.lm, lvl);
    }
    for (const it of facm) {
      if (plots && plots.byId.has(it.lm.id)) continue;
      const R = Math.max(it.lm.w, it.lm.d) / CFG.CELL_M;
      if (it.x < X0 - R || it.x > X1 + R || it.y < Y0 - R || it.y > Y1 + R) continue;
      this.drawLandmark2D(ctx, it.lm, lvl);
    }
    // 支路：只在已开发的街区显示
    const streets = Geo.streetBk && lvl >= 16 ? Geo.query(Geo.streetBk, X0 - 0.5, Y0 - 0.5, X1 + 0.5, Y1 + 0.5) : [];
    const st = new Path2D();
    for (const k of streets) {
      const p = Geo.streets[k].p;
      let begun=false;
      for (let q = 0; q + 3 < p.length; q += 2) {
        const c = city.cellAt((p[q] + p[q + 2]) / 2, (p[q + 1] + p[q + 3]) / 2);
        if (c < 0 || !city.street[c] || city.lu[c] === LU.PARK) { begun=false;continue; }
        if(!begun)st.moveTo(p[q],p[q+1]);
        st.lineTo(p[q+2],p[q+3]);begun=true;
      }
    }
    // 主要道路（已通车）
    const ways = city.roadWayBk ? Geo.query(city.roadWayBk, X0 - 0.5, Y0 - 0.5, X1 + 0.5, Y1 + 0.5) : [];
    let dry=null;
    if(streets.length && water.length){
      dry=new Path2D(wpth);dry.rect(X0-.5,Y0-.5,X1-X0+1,Y1-Y0+1);
    }
    const grounds=[];
    if(streets.length && plots)for(const site of plots.list){
      const [l,t,r,d]=site.feature.bounds;
      if(l>250*(X1+.5) || t>250*(Y1+.5) || r<250*(X0-.5) || d<250*(Y0-.5))continue;
      const mask=new Path2D();
      mask.rect(X0-.5,Y0-.5,X1-X0+1,Y1-Y0+1);
      mask.moveTo(site.poly[0][0]/250,site.poly[0][1]/250);
      for(const [x,y] of site.poly)mask.lineTo(x/250,y/250);
      mask.closePath();grounds.push(mask);
    }
    CM.RoadPlan.canvas(this,city,ctx,ways,st,RD,px,lvl,dry,grounds);
    // 尚未填海成陆的区域盖回水面：伸向新土地的道路、桥梁与铁路在成陆前不显示
    if (anyRc) { ctx.fillStyle = GROUND.water; ctx.fill(rpth, 'nonzero'); }
    // 未开放区域：底色与斜线先画在临时图层上，再用按格掩膜（3×3 平均后双线性放大）裁出范围，
    // 与山体、风景区相邻处是柔和的边缘，不再是一格一格的方块。水面格按所在区域计入（随后按真实岸线裁掉水面）
    // v2.2：陆地格按可建设范围（City.lockState）；v3.6：水面格按最近的岸边（LK.over，见 City.shoreOf），旧数据没有 over 时随所在区域
    const LK = city.lockState();
    const locked = function (i, j) {
      const c = U.clamp(j, 0, H - 1) * W + U.clamp(i, 0, W - 1);
      if (LK.over) return LK.over[c];
      if (city.landFrac[c] >= 0.5) return LK.mask[c];
      const f = LK.info[city.lockRegion(c)]; return f.n && !f.b ? 1 : 0;
    };
    let anyLock = false;
    for (let j = j0; j < j1 && !anyLock; j++) for (let i = i0; i < i1; i++) if (locked(i, j) && city.lu[j * W + i] !== LU.WATER) { anyLock = true; break; }
    if (anyLock) {
      const mw = i1 - i0 + 2, mh = j1 - j0 + 2, mc = makeCanvas(mw, mh), mx = mc.getContext('2d'), img = mx.createImageData(mw, mh), d = img.data;
      for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
        const i = i0 - 1 + x, j = j0 - 1 + y;
        let s = locked(i, j) * 2;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += locked(i + dx, j + dy) * (dx && dy ? 0.5 : 1);
        const cover = s / 9;
        if (cover >= 0.3) { const o = (y * mw + x) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(255 * U.clamp((cover - 0.3) / 0.45, 0, 1)); }
      }
      mx.putImageData(img, 0, 0);
      const cv = ctx.canvas, layer = makeCanvas(cv.width, cv.height), lx = layer.getContext('2d'), tf = ctx.getTransform();
      lx.setTransform(tf);
      // 只覆盖陆地：沿岸按真实岸线裁掉水面，避免锯齿状的斜线压在江面上
      // 先画满本块，再擦掉水面（擦除不受水面要素互相重叠的影响；以前“矩形 + 水面”按奇偶规则裁切，重叠的湖面会被当成陆地盖上斜线）
      lx.save(); lx.beginPath(); lx.rect(X0 - 1, Y0 - 1, X1 - X0 + 2, Y1 - Y0 + 2); lx.clip();
      lx.fillStyle = TH.lockFill; lx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
      lx.strokeStyle = TH.lockHatch; lx.lineWidth = Math.max(px, 0.04);
      lx.beginPath();
      for (let k = Math.floor((X0 + Y0) / 0.6) * 0.6; k < X1 + Y1; k += 0.6) { lx.moveTo(k - Y0, Y0); lx.lineTo(k - Y1, Y1); }
      lx.stroke(); lx.restore();
      // 现代水面与尚未填海的水面都不盖
      lx.globalCompositeOperation = 'destination-out'; lx.fillStyle = '#000'; lx.fill(wpth, 'nonzero');
      if (anyRc) lx.fill(rpth, 'nonzero');
      lx.globalCompositeOperation = 'destination-in'; lx.imageSmoothingEnabled = true; lx.imageSmoothingQuality = 'high';
      lx.drawImage(mc, 0, 0, mw, mh, i0 - 1, j0 - 1, mw, mh);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layer, 0, 0); ctx.restore();
    }
  };
  // 地标占地（2D 平面）：真实场地范围 + 主体建筑轮廓
  Renderer.prototype.drawLandmark2D = function (ctx, lm, lvl) {
    if(['campus','expo','conference'].includes(lm.kind)||lm.bridge||lm.kind==='bridge2')return; // 整片场地底色已在水系和道路之前绘制；桥在平面上就是道路本身。
    const F = TH.lm2d, N = TH.night, CMM = CFG.CELL_M;
    const ang = (lm.rot || 0) * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang);
    const T = function (u, v) { return [lm.x + (u * ca - v * sa) / CMM, lm.y + (u * sa + v * ca) / CMM]; };
    const hw = lm.w / 2, hd = lm.d / 2;
    ctx.save();
    ctx.lineWidth = Math.max(1 / lvl, 0.012); ctx.strokeStyle = F.stroke;
    const poly = function (pts, fill, stroke) { ctx.beginPath(); pts.forEach(function (p, k) { if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke !== false) ctx.stroke(); };
    const rect = function (u0, v0, u1, v1, fill, stroke) { poly([T(u0, v0), T(u1, v0), T(u1, v1), T(u0, v1)], fill, stroke); };
    const ngon = function (cu, cv, r, n, rot, rv) { const o = []; for (let k = 0; k < n; k++) { const t = k / n * Math.PI * 2 + (rot || 0); o.push(T(cu + Math.cos(t) * r, cv + Math.sin(t) * (rv == null ? r : rv))); } return o; };
    const lawn = TH.ground.park, plaza = lm.kind === 'mall' ? TH.ground.retail : (N ? '#2c3340' : '#ece6da'), bld = F.fill;
    switch (lm.kind) {
      case 'campus': ctx.globalAlpha = 0.35; rect(-hw, -hd, hw, hd, lawn, false); ctx.globalAlpha = 1; break; // 校园内建筑由街区生成，此处只铺草地底色
      case 'memorial': case 'hall':
        rect(-hw, -hd, hw, hd, lawn, false);
        rect(-12, -hd, 12, hd, plaza, false);
        if (lm.kind === 'hall') { poly(ngon(0, 0, 31, 8, Math.PI / 8), '#4a83c4'); poly(ngon(0, 0, 14, 8, Math.PI / 8), '#7fb0e0', false); }
        else rect(-18, -18, 18, 18, '#f2f2ee');
        break;
      case 'themepark': {   // 主题乐园（v2.2 重做）：与三维布局一致的平面——大街与中央广场、湖面、穹顶、城堡与外圈小火车；海洋公园为海滨乐园
        rect(-hw, -hd, hw, hd, lawn, false);
        const wat = N ? '#2f4a5e' : '#a9d3e8', wht = N ? '#5a6272' : '#f4f2ee', blu = N ? '#3f5ea8' : '#6f93cf', cas = N ? '#6a6f9a' : '#ece6f2';
        if (lm.style === 'castle' && lm.id === 'sh_disney') {   // 上海迪士尼：中央城堡与奇想花园、南面米奇大街、西侧宝藏湾湖面与咆哮山、东侧创极速光轮顶棚
          rect(-15, hd * 0.38, 15, hd * 0.88, plaza, false); poly(ngon(0, hd * 0.2, 66, 20), plaza, false); poly(ngon(0, hd * 0.2, 52, 20), N ? '#2f4a3c' : '#b6d6a8', false);
          poly(ngon(-hw * 0.6, hd * 0.2, hw * 0.28, 20, 0, hd * 0.34), wat, false);
          poly(ngon(-hw * 0.52, -hd * 0.44, 40, 7), N ? '#7a5a50' : '#d29a82');
          poly(ngon(hw * 0.56, hd * 0.08, 64, 16, 0, 36), wht);
          poly(ngon(0, -hd * 0.08, 44, 8, Math.PI / 8), cas); poly(ngon(0, -hd * 0.08, 14, 8, Math.PI / 8), blu, false);
        } else if (lm.style === 'castle') {
          const tk = /^fac_tk/.test(lm.id || ''), cz = tk ? -hd * 0.16 : -hd * 0.2;
          rect(-15, tk ? hd * 0.32 : hd * 0.2, 15, tk ? hd * 0.88 : hd * 0.76, plaza, false); poly(ngon(0, tk ? hd * 0.12 : hd * 0.06, tk ? 48 : 42, 20), plaza, false);
          poly(ngon(tk ? -hw * 0.56 : -hw * 0.54, tk ? -hd * 0.04 : hd * 0.04, hw * (tk ? 0.28 : 0.26), 20, 0, hd * (tk ? 0.4 : 0.34)), wat, false);
          poly(ngon(hw * 0.6, tk ? -hd * 0.04 : hd * 0.04, tk ? 42 : 34, 20), wht);
          poly(ngon(0, cz, tk ? 34 : 30, 8, Math.PI / 8), cas); poly(ngon(0, cz, 11, 8, Math.PI / 8), blu, false);
          if (!tk) rect(-30, hd * 0.84 - 13, 30, hd * 0.84 + 13, N ? '#6a5048' : '#d8b4a6');
          ctx.save(); ctx.strokeStyle = N ? '#8a94a8' : '#9aa6b4'; ctx.lineWidth = Math.max(1.5 / lvl, 0.008); poly(ngon(0, 0, hw * (tk ? 0.84 : 0.88), 48, 0, hd * (tk ? 0.8 : 0.84)), null); ctx.restore();
        } else {
          poly(ngon(-hw * 0.44, -hd * 0.1, 32, 20), N ? '#4a6080' : '#c6d6e2');
          poly(ngon(hw * 0.16, hd * 0.1, hw * 0.32, 20, 0, hd * 0.3), wat, false);
          rect(hw * 0.6 - 23, -hd * 0.36 - 15, hw * 0.6 + 23, -hd * 0.36 + 15, N ? '#2f4a3c' : '#a8c8a0');
          rect(hw * 0.64 - 30, hd * 0.72 - 5, hw * 0.64 + 30, hd * 0.72 + 5, plaza);
          for (let k = 0; k < 5; k++) rect(-hw * 0.72 + k * 32 - 6, hd * 0.56 - 7, -hw * 0.72 + k * 32 + 6, hd * 0.56 + 7, bld);
        }
        break;
      }
      case 'stadium':
        rect(-hw, -hd, hw, hd, lm.w > 500 ? lawn : plaza, false);
        if (lm.style === 'race') { poly(ngon(0, 0, hw * 0.92, 40, 0, hd * 0.85), N ? '#5a4a3a' : '#cdb48e'); poly(ngon(0, 0, hw * 0.8, 40, 0, hd * 0.68), N ? '#2a4a30' : '#9cc98a', false); rect(-hw * 0.6, hd * 0.86, hw * 0.6, hd, N ? '#4a5262' : '#e6e8ea'); }
        else if (lm.w > 500) {
          poly(ngon(0, -70, 150, 36, 0, 125), N ? '#3b4250' : '#eceee9'); poly(ngon(0, -70, 108, 36, 0, 90), '#c8644a', false); poly(ngon(0, -70, 90, 36, 0, 75), '#7dbb62', false);
          poly(ngon(-270, 170, 70, 20, 0, 52), N ? '#3b4250' : '#e2e5e9'); rect(200, 125, 340, 210, N ? '#33475c' : '#cfe2ef');
        } else { poly(ngon(0, 0, hw * 0.95, 30, 0, hd * 0.95), N ? '#3b4250' : '#eceee9'); poly(ngon(0, 0, hw * 0.7, 30, 0, hd * 0.7), '#7dbb62', false); }
        break;
      case 'tvtower': poly(ngon(0, 0, 40, 24, 0, 30), N ? '#4a3f66' : '#b9bec6'); poly(ngon(0, 0, 26, 24, 0, 19), N ? '#2b2840' : '#d5d9df', false); poly(ngon(0, 0, 10, 12), N ? '#d07ae0' : '#646a74', false); break;
      case 'lattice':
        if (lm.style === 'eiffel') { rect(-hw, -hd, hw, hd, plaza, false); for (const a of [-1, 1]) for (const b of [-1, 1]) poly([T(a * 38, b * 38), T(a * 62, b * 38), T(a * 62, b * 62), T(a * 38, b * 62)], N ? '#8a6a44' : '#8a7058'); rect(-38, -38, 38, 38, null); rect(-6, -6, 6, 6, N ? '#c8a064' : '#6e5a46', false); }
        else if (lm.style === 'skytree') { rect(-hw, -hd, hw, hd, plaza, false); poly(ngon(0, 0, 39, 3, -Math.PI / 2), N ? '#3e4a5e' : '#dfe5ec'); poly(ngon(0, 0, 17, 18), N ? '#6fa8e0' : '#a9b3bf', false); }
        else { rect(-hw, -hd, hw, hd, plaza, false); rect(-45, -30, 45, 30, N ? '#4a4f5a' : '#e4e1da'); for (const a of [-1, 1]) for (const b of [-1, 1]) rect(a * 40 - 6, b * 40 - 6, a * 40 + 6, b * 40 + 6, '#d2452f'); rect(-8, -8, 8, 8, '#d2452f', false); }
        break;
      case 'pagoda': rect(-hw, -hd, hw, hd, plaza, false); rect(-77, -32, -23, -12, '#6f6d6a'); rect(-77, 2, -23, 22, '#6f6d6a'); poly(ngon(30, 0, 11, 8, Math.PI / 8), '#cfa96b'); break;
      case 'minaret': rect(-hw, -hd, hw, hd, plaza, false); rect(-40, -20, 2, 18, '#9aa7ad'); poly(ngon(22, 0, 5, 12), '#e2dccd'); break;
      case 'tower': rect(-18, -13, 18, 13, '#b5402f'); break;
      case 'church':
        rect(-hw, -hd, hw, hd, plaza, false);
        if (lm.style === 'notredame') { rect(-64, -20, -50, 20, '#8a8478'); rect(-50, -12, 40, 12, '#9aa3ae'); rect(-6, -24, 6, 24, '#9aa3ae'); poly(ngon(48, 0, 12, 12), '#9aa3ae'); }
        else { rect(-50, -16, 20, 16, '#9a9890'); rect(20, -17, 32, -5, '#7a786f'); rect(20, 5, 32, 17, '#7a786f'); }
        break;
      case 'palace': {
        const ce = hw - 80, wc = N ? '#4c5260' : '#9aa6b4';
        rect(-hw, -hd, hw, hd, plaza, false);
        if (lm.style === 'keep') { rect(-hw, -hd, hw, hd, N ? '#4e5058' : '#cfc6b4'); rect(-hw + 8, -hd + 8, hw - 8, hd - 8, plaza, false); rect(-hw + 34, -16, -hw + 66, 16, N ? '#5e6068' : '#b8ae9a'); break; }
        if (lm.style !== 'louvre') { const iw = Math.min(26, hw * 0.3), id2 = Math.min(26, hd * 0.3); rect(-hw, -hd, hw, hd, wc); rect(-hw + iw, -hd + id2, hw - iw, hd - id2, plaza, false); break; }
        rect(-hw, -hd, ce - 80, -hd + 22, wc); rect(-hw, hd - 22, ce - 80, hd, wc);
        rect(ce - 80, -80, ce + 80, 80, wc); rect(ce - 58, -58, ce + 58, 58, plaza);
        rect(ce - 102, -hd + 22, ce - 80, -80, wc); rect(ce - 102, 80, ce - 80, hd - 22, wc);
        if ((this.styleYear || 0) >= 1989) poly([T(ce - 192, -17), T(ce - 158, -17), T(ce - 158, 17), T(ce - 192, 17)], N ? '#5a7898' : '#bcd4e6');
        break;
      }
      case 'dome': {
        rect(-hw, -hd, hw, hd, plaza, false);
        const bw = Math.min(hw, 70), bd = Math.min(hd, 60), R = Math.min(bw, bd) * 0.42;
        if (lm.style === 'glass') { rect(-bw, -bd * 0.45, bw, bd * 0.45, N ? '#4c6078' : '#c4d6e4'); poly(ngon(0, 0, bd * 0.38, 16), N ? '#6a86a6' : '#d8e6f0'); }
        else { rect(-bw, -bd, bw, bd, N ? '#4e5058' : '#d8d0c0'); poly(ngon(0, 0, R * 1.04, 16), lm.style === 'gold' ? '#c9a54e' : lm.style === 'white' ? (N ? '#7a7a76' : '#f2f0e8') : lm.style === 'copper' ? '#7aaa96' : (N ? '#5a626e' : '#9aa4ae')); }
        break;
      }
      case 'arch':
        if (lm.style === 'defense') { rect(-62, -62, 62, 62, plaza, false); rect(-56, -54, 56, -36, N ? '#7a8294' : '#e4e6ea'); rect(-56, 36, 56, 54, N ? '#7a8294' : '#e4e6ea'); rect(-56, -36, 56, 36, N ? '#5e6676' : '#f0f1f3'); }
        else { poly(ngon(0, 0, 120, 32), plaza, false); rect(-11, -22.5, 11, 22.5, N ? '#6a665e' : '#cfc6b2'); }   // 星形广场（直径约 240 m，只作底图）
        break;
      case 'colonial':
        rect(-hw, -hd, hw, hd, lm.w > 500 ? (N ? '#22382a' : '#d8e8c8') : plaza, false);
        if (lm.w > 500) { for (let r = 0; r < 2; r++) for (let k = 0; k < 9; k++) { if (r === 1 && k === 0) continue; const u0 = -hw + 40 + k * (lm.w - 140) / 9, v0 = [-80, 50][r]; rect(u0, v0, u0 + 52, v0 + 46, '#e6c98a'); } rect(-hw + 10, 95, -hw + 150, 140, N ? '#5a6070' : '#f4f4f0'); }
        else { rect(-60, -60, 60, -44, '#d9cfbb'); rect(-60, 44, 60, 60, '#d9cfbb'); rect(-60, -44, -44, 44, '#d9cfbb'); rect(44, -44, 60, 44, '#d9cfbb'); }
        break;
      case 'traditional': case 'temple': rect(-hw, -hd, hw, hd, plaza, false); rect(-hw + 4, -hd + 4, hw - 4, hd - 4, null); break;
      case 'rail':
        rect(-hw, -hd, hw, hd, plaza, false);
        if (lm.w > 500) { for (let k = 0; k < 5; k++) rect(-hw + 40, -120 + k * 34, hw - 40, -102 + k * 34, N ? '#30363f' : '#c9cbd0', false); rect(-170, 60, 170, 110, N ? '#4a5263' : '#dcdde3'); }
        else rect(-hw + 20, -hd + 30, hw - 20, hd - 50, N ? '#4a5263' : '#dcdde3');
        break;
      case 'expo': rect(-hw, -hd, hw, hd, plaza, false); for (let r = 0; r < 3; r++) { const v0 = -hd + 70 + r * (lm.d - 140) / 3; rect(-hw + 60, v0, hw - 60, v0 + (lm.d - 140) / 3 - 50, N ? '#3a4a5c' : '#d4e1ec'); } break;
      case 'skyscraper':
        rect(-hw, -hd, hw, hd, plaza, false);
        if (lm.style === 'citic') { rect(-100, -100, 100, 100, N ? '#3a4152' : '#e2e0db'); rect(-24, -60, 24, -12, N ? '#4a6080' : '#c6d6e2'); }
        else rect(-hw * 0.9, -hd * 0.9, hw * 0.9, hd * 0.9, N ? '#4a6080' : '#c6d6e2');
        break;
      case 'opera': rect(-hw, -hd, hw, hd, plaza, false); poly(ngon(-30, 0, 62, 7, 0.2, 48), N ? '#4c525e' : '#dcdcd8'); poly(ngon(62, 38, 32, 6, 0.6, 25), N ? '#4c525e' : '#dcdcd8'); break;
      case 'box': rect(-hw, -hd, hw, hd, plaza, false); if (lm.style === 'pompidou') rect(-83, -30, 83, 30, N ? '#4a5262' : '#e6e8ea'); else rect(-58, -58, 58, 58, N ? '#40424a' : '#8e8e94'); break;
      case 'concert': poly([T(-58, -26), T(56, -38), T(48, 36), T(-52, 30)], N ? '#5a6474' : '#eef0f2'); break;
      case 'gallery': poly(ngon(0, 0, 46, 5, -Math.PI / 2), N ? '#4a5262' : '#f4f4f2'); break;
      // 任务设施的示意建筑（v2.2）
      case 'hospital':
        rect(-hw, -hd, hw, hd, plaza, false); rect(-hw * 0.8, -hd * 0.62, hw * 0.8, -hd * 0.18, bld); rect(-hw * 0.18, -hd * 0.18, hw * 0.18, hd * 0.7, bld); rect(-hw * 0.8, hd * 0.2, -hw * 0.3, hd * 0.7, bld);
        poly(ngon(hw * 0.4, -hd * 0.4, 9, 16), N ? '#3e4a5a' : '#e9edf0');   // 屋顶直升机坪
        rect(hw * 0.4 - 4, -hd * 0.4 - 4.5, hw * 0.4 - 2.6, -hd * 0.4 + 4.5, N ? '#c8d2dc' : '#5a8a9a', false); rect(hw * 0.4 + 2.6, -hd * 0.4 - 4.5, hw * 0.4 + 4, -hd * 0.4 + 4.5, N ? '#c8d2dc' : '#5a8a9a', false); rect(hw * 0.4 - 3, -hd * 0.4 - 0.7, hw * 0.4 + 3, -hd * 0.4 + 0.7, N ? '#c8d2dc' : '#5a8a9a', false);
        break;
      case 'mall': rect(-hw, -hd, hw, hd, plaza, false); rect(-hw * 0.88, -hd * 0.8, hw * 0.88, hd * 0.8, bld); rect(-hw * 0.5, -hd * 0.18, hw * 0.5, hd * 0.18, N ? '#4a6080' : '#c6d6e2', false); break;
      case 'cluster': rect(-hw, -hd, hw, hd, plaza, false); rect(-hw * 0.8, -hd * 0.7, -hw * 0.2, -hd * 0.05, N ? '#4a6080' : '#c6d6e2'); rect(hw * 0.05, -hd * 0.75, hw * 0.75, -hd * 0.15, N ? '#4a6080' : '#c6d6e2'); rect(-hw * 0.3, hd * 0.15, hw * 0.35, hd * 0.75, N ? '#4a6080' : '#c6d6e2'); break;
      case 'garden':
        rect(-hw, -hd, hw, hd, lawn, false);
        poly(ngon(hw * 0.3, hd * 0.15, hw * 0.32, 18, 0, hd * 0.3), N ? '#2f4a5e' : '#a9d3e8', false);
        if (lm.style === 'zoo') for (const [a, b] of [[-0.55, -0.45], [-0.55, 0.35], [-0.05, -0.55]]) poly(ngon(hw * a, hd * b, hw * 0.2, 7, 0.3, hd * 0.2), N ? '#3c4a38' : '#dfe6c9');
        else poly(ngon(-hw * 0.35, -hd * 0.25, 12, 6), bld);
        break;
      case 'terminal': {   // 真实航站楼平面（v3.1）：按 terminals.js 的构件画主楼、指廊、圆楼与弧形楼，登机廊桥与机位上的客机
        const fillB = bld, tp = function (pts) { poly(pts.map(function (p) { return T(p[0], p[1]); }), fillB); };
        for (const p of lm.parts || []) { const o = CM.TerminalOutline(p); if (o) tp(o); }
        const pl = N ? '#9aa6b4' : '#ffffff';
        ctx.save(); ctx.fillStyle = pl;
        const plane = function (u, v, a, L) { const c = Math.cos(a), s = Math.sin(a), P = function (p, q) { return T(u + p * c - q * s, v + p * s + q * c); };
          poly([P(L * 0.5, 0), P(L * 0.1, L * 0.05), P(-L * 0.18, L * 0.48), P(-L * 0.26, L * 0.48), P(-L * 0.12, L * 0.05), P(-L * 0.42, L * 0.05), P(-L * 0.5, L * 0.18), P(-L * 0.52, 0), P(-L * 0.5, -L * 0.18), P(-L * 0.42, -L * 0.05), P(-L * 0.12, -L * 0.05), P(-L * 0.26, -L * 0.48), P(-L * 0.18, -L * 0.48), P(L * 0.1, -L * 0.05)], pl, false); };
        for (const s of CM.TerminalStands(lm.parts || [])) { const ex = s[0], ez = s[1], nx = s[2], nz = s[3]; if (s[5]) poly([T(ex - nz * 1.8, ez + nx * 1.8), T(ex - nz * 1.8 + nx * 26, ez + nx * 1.8 + nz * 26), T(ex + nz * 1.8 + nx * 26, ez - nx * 1.8 + nz * 26), T(ex + nz * 1.8, ez - nx * 1.8)], N ? '#55606e' : '#c4cad2', false); const off = s[5] ? s[4] / 2 + 30 : s[4] / 2 + 14; plane(ex + nx * off, ez + nz * off, Math.atan2(-nz, -nx), s[4]); }
        ctx.restore();
        break;
      }
      case 'airport': {   // 机场平面（v2.2）：停机坪、航站楼、廊桥与停机位上的客机；+v 朝跑道
        const TT = (lm.T || 400) / 2, zf = -hd + 64, ap = N ? '#2c3540' : '#d9dfe5', pl = N ? '#9aa6b4' : '#ffffff';
        rect(-hw, -hd + 8, hw, hd, ap, false); rect(-hw * 1.05, hd, hw * 1.05, hd + 42, ap, false);
        rect(-TT, zf - 50, TT, zf, bld); rect(-TT * 0.9, zf - 60, TT * 0.9, zf - 52, N ? '#3a4452' : '#e8ebee', false);
        const n = Math.max(3, Math.floor((lm.T || 400) / 75));
        ctx.save(); ctx.fillStyle = pl;
        const plane = function (u, v, a, L) { const c = Math.cos(a), s = Math.sin(a), P = function (p, q) { return T(u + p * c - q * s, v + p * s + q * c); };
          poly([P(L * 0.5, 0), P(L * 0.1, L * 0.05), P(-L * 0.18, L * 0.48), P(-L * 0.26, L * 0.48), P(-L * 0.12, L * 0.05), P(-L * 0.42, L * 0.05), P(-L * 0.5, L * 0.18), P(-L * 0.52, 0), P(-L * 0.5, -L * 0.18), P(-L * 0.42, -L * 0.05), P(-L * 0.12, -L * 0.05), P(-L * 0.26, -L * 0.48), P(-L * 0.18, -L * 0.48), P(L * 0.1, -L * 0.05)], pl, false); };
        for (let j = 0; j < n; j++) { const u = -TT + (lm.T || 400) * (j + 0.5) / n; rect(u - 1.8, zf, u + 1.8, zf + 26, N ? '#55606e' : '#c4cad2', false); plane(u, zf + 62, -Math.PI / 2, 62); }
        if (lm.d >= 250) for (let j = 0; j < 3; j++) plane(-hw * 0.8 + j * hw * 0.26, zf + 175, -Math.PI / 2, 52);
        plane(hw * 0.64, hd + 20, 0, 60);
        ctx.restore();
        poly(ngon(-TT - 48, zf - 30, 9, 12), N ? '#55606e' : '#c4cad2');
        break;
      }
      case 'museum': rect(-hw, -hd, hw, hd, plaza, false); rect(-hw * 0.8, -hd * 0.7, hw * 0.8, hd * 0.7, bld); rect(-hw * 0.3, -hd * 0.3, hw * 0.3, hd * 0.3, N ? '#4a6080' : '#c6d6e2', false); break;
      default: rect(-hw * 0.8, -hd * 0.8, hw * 0.8, hd * 0.8, bld);
    }
    ctx.restore();
  };
  // 分条绘制（v2.1）：较粗级别的地面块一次可达 30–40 ms，按水平条带分几帧画完，避免单帧卡顿。
  // 条带边界落在整像素上，每个像素只属于一个条带，结果与一次画完相同
  // 分帧绘制的画布（地面块、概览）每画完一段就提交一次：读一个像素迫使浏览器把已记录的绘制命令画进位图。
  // v2.4 修复：Chromium 会把画布的绘制命令先记录下来、等使用时再统一绘制；跨帧分条带绘制时，部分条带的命令被整段丢弃，
  // 地面块出现整条透明的空带（2D 露出模糊的概览，3D 中显示为大片黑块）。画布按「经常读取」创建（CPU 位图），读取不必等 GPU
  const flushCanvas = function (ctx) { ctx.getImageData(0, 0, 1, 1); };
  Renderer.prototype.groundChunkGen = function* (lvl, ci, cj, whole) {
    const C = CHUNK_PX / lvl, x0 = ci * C, y0 = cj * C;
    const cv = makeCanvas(CHUNK_PX + 2, CHUNK_PX + 2), ctx = cv.getContext('2d', { willReadFrequently: true });
    // 条带数（v2.4 加倍）：每条约 4 格高；稠密城区一条以前可达 15–18 ms，返回主菜单、平移时偶有一顿
    const N = whole ? 1 : lvl <= 8 ? 16 : (lvl <= 16 ? 8 : 4), edge = x0 + C > CFG.W || y0 + C > CFG.H;
    for (let s = 0; s < N; s++) {
      const ya = s ? y0 + C * s / N : y0 - 1 / lvl, yb = s < N - 1 ? y0 + C * (s + 1) / N : y0 + C + 1 / lvl;
      ctx.save();
      ctx.setTransform(lvl, 0, 0, lvl, -x0 * lvl + 1, -y0 * lvl + 1);
      ctx.beginPath(); ctx.rect(x0 - 1 / lvl, ya, C + 2 / lvl, yb - ya); ctx.clip();
      if (edge) { ctx.beginPath(); ctx.rect(0, 0, CFG.W, CFG.H); ctx.clip(); }
      this.drawGround(ctx, x0 - 1 / lvl, ya - 1 / lvl, x0 + C + 1 / lvl, yb + 1 / lvl, lvl);
      ctx.restore();
      flushCanvas(ctx);
      if (s < N - 1) yield;
    }
    return cv;
  };
  // 总览图的底：陆地与水面，随后补上细节（有地面块线程时由线程画好后替换）
  Renderer.prototype.renderOverviewBase = function () {
    const GROUND = this.surfaceTheme().ground;
    const lvl = 4, cv = makeCanvas(CFG.W * lvl, CFG.H * lvl), ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = GROUND.land; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = GROUND.water;
    const city = this.game.city;
    for (let c = 0; c < city.N; c++) if (city.lu[c] === LU.WATER) ctx.fillRect((c % city.W) * lvl, ((c / city.W) | 0) * lvl, lvl, lvl);
    this.overview?.close?.();
    this.overview = cv; this.overviewAt = performance.now();
    return cv;
  };
  Renderer.prototype.renderOverview = function () {
    const cv = this.renderOverviewBase();
    this.overviewStale = false;
    this.overviewJob = { cv: cv, row: 0, version: this.game.city.version, airKey: this._facm && this._facm.airKey };
  };
  Renderer.prototype.stepOverview = function () {
    const job = this.overviewJob;
    if (!job) return;
    const y0 = job.row, y1 = Math.min(CFG.H, y0 + 4), ctx = job.cv.getContext('2d');
    ctx.save(); ctx.setTransform(4, 0, 0, 4, 0, 0); ctx.beginPath(); ctx.rect(0, y0, CFG.W, y1 - y0); ctx.clip();
    this.drawGround(ctx, 0, y0, CFG.W, y1, 4); ctx.restore(); flushCanvas(ctx);
    job.row = y1;
    if (y1 >= CFG.H) {
      this.overviewJob = null; this.overviewAt = performance.now();
      this.overviewStale = job.version !== this.game.city.version || job.airKey !== (this._facm && this._facm.airKey);
    }
  };

  // ---------------- 三维建筑分块（v2.2，由 view3d.js 调用）：C×C 格内的建筑、树木与山体合成一份网格 ----------------
  // 共用的街区数据与风格规则（cellBuildings / bldStyle / 配色 / 屋顶）；lod 0 为近景完整模型（女儿墙、坡屋顶挑檐、芒萨尔屋顶、
  // 高楼收顶与塔尖、屋面设备、街屋加盖、檐口、霓虹），lod 1 为远景简化（平顶体块、菱形树冠），lod 2 只有山体地形（很远处）。
  // 立面窗格不另建三角形：每个顶点记下立面坐标 fac（沿墙米数、离地米数、风格），由 view3d.js 的立面着色器画出窗格与夜间灯光。
  // 坐标：x 向东、y 为高度、z 向南（格）
  // 立面风格编号与窗格尺寸（米，须与 view3d.js 立面着色器中的一致）：1 砖石 / 传统低层、2 板楼、3 面砖塔楼、4 玻璃幕墙、5 奥斯曼式；
  // 商业楼另加 8（底层为通透的店面）。窗格按约两层一格的风格化尺寸（与楼宇的高度夸张相称，放大后看得清）
  const FAC_ID = { old: 1, masonry: 1, slab: 2, tile: 3, glass: 4 };
  const FAC_CELL = [null, [11, 6.4], [12, 5.6], [11, 6.4], [8, 6.4], [10, 6.4]];
  // 站城一体（v3.3）的墙面底色：裙楼浅灰玻璃、塔楼蓝灰玻璃、商业街暖色店面；平面图里的屋顶颜色
  const TOD_TINT = { todp: [212, 222, 230], todt: [146, 180, 208], tods: [230, 214, 186] };
  const TOD_TOP = { todp: [146, 188, 126], todt: [214, 184, 116], tods: [228, 196, 136] };
  const PARAPET = 0.75 * EX;   // 低矮女儿墙，避免屋顶出现数米高的白色空框。
  // 三维树木（建筑分块与地标场地共用）：tri(a, b, c, ca, cb, cc) 写入一个三角形。阔叶树为六棱双锥的圆润树冠（上下两圈错开），
  // 针叶树为两层尖塔形；都带一根细树干。r：树冠半径（格），T：树冠颜色
  function tree3(tri, x, z, y0, r, T, conifer, rot, trunk) {
    const n = 6, tw = r * 0.12, th = r * (conifer ? 0.45 : 0.7), tt = y0 + th + r * 0.3;
    const sq = [[x - tw, z - tw], [x + tw, z - tw], [x + tw, z + tw], [x - tw, z + tw]];
    for (let q = 0; q < 4; q++) { const a = sq[q], b = sq[(q + 1) % 4]; tri([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], tt, b[1]], trunk); tri([a[0], y0, a[1]], [b[0], tt, b[1]], [a[0], tt, a[1]], trunk); }
    const ringAt = function (y, rr, a0) { const out = []; for (let q = 0; q < n; q++) { const a = a0 + q / n * Math.PI * 2; out.push([x + Math.cos(a) * rr, y, z + Math.sin(a) * rr]); } return out; };
    if (conifer) {
      const cc = U.mixc(T, [64, 118, 104], 0.3), dk = U.shade(cc, 0.8), lt = U.shade(cc, 1.08);
      for (const t of [[y0 + th, r, y0 + th + r * 1.7], [y0 + th + r * 0.85, r * 0.7, y0 + th + r * 2.5]]) {
        const ring = ringAt(t[0], t[1], rot), tip = [x, t[2], z];
        for (let q = 0; q < n; q++) tri(ring[q], ring[(q + 1) % n], tip, dk, dk, lt);
      }
      return;
    }
    const cy = y0 + th + r * 0.8, mid = ringAt(cy, r, rot), upr = ringAt(cy + r * 0.55, r * 0.72, rot + Math.PI / n), top = [x, cy + r * 1.02, z], bot = [x, cy - r * 0.72, z];
    const cu = U.shade(T, 1.08), cd = U.shade(T, 0.8);
    for (let q = 0; q < n; q++) {
      const q2 = (q + 1) % n;
      tri(upr[q], upr[q2], top, cu);
      tri(mid[q], mid[q2], upr[q], T, T, cu); tri(mid[q2], upr[q2], upr[q], T, cu, cu);
      tri(mid[q2], mid[q], bot, T, T, cd);
    }
  }
  // ---------- 山体地形（三维视图） ----------
  // 格角上「到山区边缘的距离」（八邻域倒角距离、再模糊一次；挨着非山区格的角为 0），高度 = 随距离渐高的包络 × 两层值噪声
  // （起伏与山脊），山区边缘处高度为 0，与平地自然衔接。四周多为山区的地标格（山上的塔、楼阁）也铺地形，模型随之抬到山上
  const TERR_K = EX * 0.85;   // 山体的竖向比例（米 → 世界单位，略低于楼宇的高度夸张；v3.1 由 0.55 提高，山脊山谷读得出来）
  const vnoise = U.noise2;
  Renderer.prototype.terrainField = function () {
    const city = this.game.city, W = city.W, H = city.H, lu = city.lu;
    // 所有用地修改由 City.version 标记；只比较版本，不为每辆车再次扫描全图。
    // 不能只数山地格：同样数量的山地移动、地标占地变化也会影响地形。
    if (this._tf && this._tf.city === city && this._tf.lu === lu && this._tf.version === city.version && this._tf.terrainVer === city.terrainVer) return this._tf;
    // 各风景区的山体高度（地图数据 relief，米；未写明的按约 380 m）：皇居、布洛涅森林等平地林苑为 0，不起山
    const T = new Uint8Array(W * H), S = new Float32Array(W * H);
    const reliefOf = function (c) { const rg = city.regions[city.region[c]], r = rg && rg.relief; return r == null ? 380 : r; };
    for (let c = 0; c < W * H; c++) {
      if (lu[c] === LU.HILL) { const r = reliefOf(c); if (r > 0) { T[c] = 1; S[c] = r / 380; } continue; }
      if (lu[c] !== LU.LANDMARK) continue;
      const i = c % W, j = (c / W) | 0; let k = 0, s = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj, n2 = jj * W + ii;
        if ((di || dj) && ii >= 0 && jj >= 0 && ii < W && jj < H && lu[n2] === LU.HILL && reliefOf(n2) > 0) { k++; s += reliefOf(n2) / 380; }
      }
      if (k >= 4) { T[c] = 2; S[c] = s / k; }
    }
    // 普通用地更新未必改变山体。逐格核对实际参与计算的浮点高度与类别，保留山脊和山体分块缓存。
    const prev = this._tf;
    if (city.nativePhase == null && prev?.city === city && prev.terrainVer === city.terrainVer &&
        prev.W1 === W + 1 && prev.S?.length === S.length) {
      let i = 0;
      while (i < T.length && prev.T[i] === T[i] && prev.S[i] === S[i]) i++;
      if (i === T.length) { prev.version = city.version; prev.lu = lu; return prev; }
    }
    const neighbors = [[-1, -1], [0, -1], [-1, 0], [0, 0]];
    const W1 = W + 1, H1 = H + 1, D = new Float32Array(W1 * H1), K = new Float32Array(W1 * H1), S2 = Math.SQRT2;
    for (let j = 0; j < H1; j++) for (let i = 0; i < W1; i++) {   // 格角的高度比例：相邻地形格的平均
      let s = 0, n = 0;
      for (const o of neighbors) { const ii = i + o[0], jj = j + o[1]; if (ii >= 0 && jj >= 0 && ii < W && jj < H && T[jj * W + ii]) { s += S[jj * W + ii]; n++; } }
      K[j * W1 + i] = n ? s / n : 0;
    }
    const t = function (i, j) { return i >= 0 && j >= 0 && i < W && j < H && T[j * W + i] > 0; };
    for (let j = 0; j < H1; j++) for (let i = 0; i < W1; i++) D[j * W1 + i] = t(i - 1, j - 1) && t(i, j - 1) && t(i - 1, j) && t(i, j) ? 1e9 : 0;
    for (let j = 0; j < H1; j++) for (let i = 0; i < W1; i++) {
      const k = j * W1 + i; let v = D[k]; if (!v) continue;
      if (i > 0) v = Math.min(v, D[k - 1] + 1);
      if (j > 0) { v = Math.min(v, D[k - W1] + 1); if (i > 0) v = Math.min(v, D[k - W1 - 1] + S2); if (i < W1 - 1) v = Math.min(v, D[k - W1 + 1] + S2); }
      D[k] = v;
    }
    for (let j = H1 - 1; j >= 0; j--) for (let i = W1 - 1; i >= 0; i--) {
      const k = j * W1 + i; let v = D[k]; if (!v) continue;
      if (i < W1 - 1) v = Math.min(v, D[k + 1] + 1);
      if (j < H1 - 1) { v = Math.min(v, D[k + W1] + 1); if (i < W1 - 1) v = Math.min(v, D[k + W1 + 1] + S2); if (i > 0) v = Math.min(v, D[k + W1 - 1] + S2); }
      D[k] = v;
    }
    const B = new Float32Array(D.length);
    for (let j = 0; j < H1; j++) for (let i = 0; i < W1; i++) {
      const k = j * W1 + i; if (!D[k]) continue;
      let s = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < W1 && jj < H1) { s += D[jj * W1 + ii]; n++; } }
      B[k] = s / n;
    }
    // 每座山（相连的山区格角）的最大内距（v3.1）：高度按「到山边的距离 ÷ 这座山的最大内距」做成中间有主峰的形状，小山丘按大小矮一些
    const M = new Float32Array(B.length), st = [];
    for (let s0 = 0; s0 < B.length; s0++) {
      if (!B[s0] || M[s0]) continue;
      const comp = []; let mx = 0; st.push(s0); M[s0] = -1;
      while (st.length) {
        const k = st.pop(), i = k % W1, j = (k / W1) | 0; comp.push(k); if (B[k] > mx) mx = B[k];
        if (i + 1 < W1 && B[k + 1] && !M[k + 1]) { M[k + 1] = -1; st.push(k + 1); }
        if (i > 0 && B[k - 1] && !M[k - 1]) { M[k - 1] = -1; st.push(k - 1); }
        if (j + 1 < H1 && B[k + W1] && !M[k + W1]) { M[k + W1] = -1; st.push(k + W1); }
        if (j > 0 && B[k - W1] && !M[k - W1]) { M[k - W1] = -1; st.push(k - W1); }
      }
      for (const k of comp) M[k] = mx;
    }
    this._tf = { city: city, lu: lu, version: city.version, terrainVer: city.terrainVer, T: T, S: city.nativePhase == null ? S : null, D: B, K: K, M: M, W1: W1, chunks: new Map() };
    return this._tf;
  };
  // 地形高度（世界单位）；不在山区时为 0
  Renderer.prototype.terrainAt = function (x, z) {
    const tf = this.terrainField(), W1 = tf.W1, D = tf.D, K = tf.K, H1 = D.length / W1;
    const x0 = tf.x0 || 0, z0 = tf.z0 || 0;
    const xi = Math.min(x0 + W1 - 2, Math.max(x0, Math.floor(x))), zi = Math.min(z0 + H1 - 2, Math.max(z0, Math.floor(z)));
    const fx = U.clamp(x - xi, 0, 1), fz = U.clamp(z - zi, 0, 1), k = (zi - z0) * W1 + xi - x0;
    const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
    const d = D[k] * w00 + D[k + 1] * w10 + D[k + W1] * w01 + D[k + W1 + 1] * w11;
    if (d <= 0) return 0;
    const sc = K[k] * w00 + K[k + 1] * w10 + K[k + W1] * w01 + K[k + W1 + 1] * w11;
    // v3.1 重做：山体高度 = 本山的规模 × 由山边升到主峰的平滑剖面，叠加大尺度起伏与山脊（脊线噪声只在山腰以上明显），山边处为 0
    const M = tf.M, dm = Math.max(M[k], M[k + 1], M[k + W1], M[k + W1 + 1]);
    const u = Math.min(1, d / Math.max(1.6, dm * 0.9)), prof = u * u * (3 - 2 * u), size = Math.min(1, Math.pow(dm / 7, 0.75));
    const n1 = vnoise(x / 3.4, z / 3.4, 501), rid = 1 - Math.abs(2 * vnoise(x / 1.8 + 7.3, z / 1.8 + 3.1, 502) - 1), n2 = vnoise(x / 0.9 + 5.1, z / 0.9 + 2.7, 504);
    const shape = prof * (0.74 + 0.26 * n1) + 0.2 * rid * prof * (1 - 0.35 * prof) + 0.02 * (n2 - 0.5) * prof;
    const m = 380 * sc * (0.25 + 0.75 * size) * Math.max(0, shape) * Math.min(1, d / 0.9);
    return m * TERR_K;
  };
  // 该分块（C×C 格）内是否有山体地形
  Renderer.prototype.hillChunk = function (ci, cj, C) {
    const tf = this.terrainField(), key = C + ':' + ci + ':' + cj;
    let v = tf.chunks.get(key);
    if (v === undefined) {
      const city = this.game.city, W = city.W; v = false;
      for (let j = cj * C; j < Math.min(city.H, cj * C + C) && !v; j++) for (let i = ci * C; i < Math.min(W, ci * C + C); i++) if (tf.T[j * W + i]) { v = true; break; }
      tf.chunks.set(key, v);
    }
    return v;
  };
  // 街区后台建模只读本块。地理查询复用主线程索引，特殊岸线和院落继续由原函数精确选址。
  // 其余位置仅打包街道线段和地块参数，楼址、立面、树冠、山体及索引都在线程内生成。
  function chunkTreeCount(city, c, L, coarse, noTree) {
    if (noTree?.has(c)) return 0;
    if (L === LU.PARK || (city.wood[c] > .5 && !city.street[c])) return coarse ? 1 : 3;
    return L === LU.RURAL && !city.street[c] && city.pop[c] < 12 && U.hash2(c, 1, 77) < .2 ? 1 : 0;
  }
  function chunkTreePoint(i, j, c, k) {
    const off = k >= 5 ? .12 : .15, span = k >= 5 ? .76 : .7;
    return [i + off + U.hash2(c, k, 61) * span, j + off + U.hash2(c, k, 62) * span];
  }
  function chunkTreeRadius(c, k, garden) { return (.07 + U.hash2(c, k, 63) * .05) * (garden ? .28 : .85); }
  Renderer.prototype.chunkTreeAllowed = function (c, k, x, z, r, plots) {
    if (plots && CM.GroundSites.inside(plots.cells.get(c), x, z)) return false;
    const city = this.game.city;
    return CM.Buildings.treeClear(city, this.bldSegs(city, Math.floor(x), Math.floor(z)), x, z, r);
  };
  Renderer.prototype.chunkSnapshotGen = function* (ci, cj, C, lod) {
    const {city, mapId} = this.game, {W, H} = city, tf = this.terrainField(), coarse = lod > 0;
    const x0 = ci * C, z0 = cj * C, x1 = Math.min(W, x0 + C), z1 = Math.min(H, z0 + C);
    const fm = this._facm?.city === city ? this._facm : null, plots = fm?.plots, noTree = fm?.noTree;
    const trees = new Map(), layouts = new Map(), plans = new Map(), regions = [], masks = new Set();
    const segs = [], fields = new Float64Array((x1 - x0) * (z1 - z0) * 11);
    const S = city.FS, stride = (x1-x0)*S, water = new Uint8Array(stride*(z1-z0)*S);
    for (let row=0; row<(z1-z0)*S; row++) {
      const offset = (z0*S+row)*city.FW+x0*S, src = city.wmask.subarray(offset,offset+stride);
      for (let n=0; n<stride; n++) water[row*stride+n] = src[n] > 0 ? 1 : 0;
    }
    let cursor = 0, terrain = null;
    const capture = (c, h0, tx, te, cap, work, mm) => {
      if (plots?.cells.has(c)) return false;
      const edges = this.bldSegs(city, c % W, (c / W) | 0);
      if (edges.some(s => s.water) || segs.length + edges.length * 9 > 98304) return false;
      const sf = this.streetField(), start = segs.length, front = fm?.fronts?.get(c);
      for (const s of edges) segs.push(s.ax, s.ay, s.bx, s.by, s.ux, s.uy, s.L, s.hw, s.st);
      plans.set(c, { h0, tx, te, cap, work, mm, start, end:segs.length, ang:sf.ang[c], coh:sf.coh[c],
        front:front ? {office:front.office, phase:front.phase} : null });
      return true;
    };
    for (let j = z0; j < z1; j++) for (let i = x0; i < x1; i++) {
      if ((i - x0) % 8 === 0 && cursor) yield;
      const c = j * W + i, L = city.lu[c], area = city.region[c], rg = city.regions[area], hill = tf.T[c];
      if (rg && !regions[area]) regions[area] = {sand:!!rg.sand, form:rg.form, plan:rg.plan};
      if (lod <= 1 && !noTree?.has(c) && plots?.trees.has(c)) trees.set(c, plots.trees.get(c));
      let allowed = 0, count = 0;
      if (hill) {
        if (!terrain) {
          // 右、下边界插值还要读相邻格的另一个角。坐标、噪声和随机种子仍用全图坐标。
          const W1 = Math.min(W, x1 + 1) - x0 + 1, H1 = Math.min(H, z1 + 1) - z0 + 1;
          terrain = { x0, z0, W1 };
          for (const key of ['D','K','M']) {
            const src = tf[key], dst = terrain[key] = new src.constructor(W1 * H1);
            for (let z = 0; z < H1; z++) {
              const k = (z + z0) * tf.W1 + x0;
              dst.set(src.subarray(k, k + W1), z * W1);
            }
          }
        }
        if (!lod && hill === 1 && !rg?.sand) count = 3;
      } else if (lod <= 1 && L !== LU.WATER && L !== LU.LANDMARK) {
        count = chunkTreeCount(city, c, L, coarse, noTree);
        if (noTree?.has(c)) masks.add(c);
        if (!(count && L === LU.PARK) && !this.isLmCenter(c)) {
          const list = this.cellBuildings(c, coarse, capture);
          if (list) layouts.set(c, list);
        }
      }
      for (let n = 0; n < count; n++) {
        const k = hill ? n + 5 : n, [x, z] = chunkTreePoint(i, j, c, k);
        if (this.chunkTreeAllowed(c, k, x, z, chunkTreeRadius(c, k, false), plots)) allowed |= 1 << k;
      }
      fields[cursor++] = L; fields[cursor++] = area; fields[cursor++] = hill;
      fields[cursor++] = allowed; fields[cursor++] = city.wood[c]; fields[cursor++] = city.street[c];
      fields[cursor++] = city.pop[c]; fields[cursor++] = city.urbanYear[c]; fields[cursor++] = city.jobs[c];
      fields[cursor++] = city.landFrac[c]; fields[cursor++] = city.taken[c];
    }
    const edges = new Float64Array(segs);
    const msg = { ci, cj, C, lod, W, H, mapId, panoramaOf:CM.MAPS[mapId]?.panoramaOf, regions,
      fields, edges, plans, layouts, terrain, trees, masks, water, S, stride, rk:this._rk || (this._rk = this.regionKey()),
      styleYear:this.styleYear, start:CFG.START.y, cell:CFG.CELL_M,
      theme:{night:TH.night, tree:TH.tree, trunk:TH.trunk, peak:TH.peak, pal:PAL, hill:GROUND.hill, sand:GROUND.sand} };
    const transfer = [fields.buffer, edges.buffer, water.buffer];
    if (terrain) transfer.push(terrain.D.buffer, terrain.K.buffer, terrain.M.buffer);
    return { msg, transfer };
  };
  // Worker 仅持有当前任务的普通街区参数。函数直接取自本版渲染器，回退和后台共用一套造型规则。
  function chunkWorkerMain() {
    onmessage = function ({data:m}) {
      const {W,H,ci,cj,C,lod,mapId,fields,plans,layouts,edges} = m;
      const city = {W,H,regions:m.regions}, tf = m.terrain || {}, allowed = {}, sf = {ang:{},coh:{}};
      city.waterAt = (x,y) => m.water[(Math.floor(y*m.S)-cj*C*m.S)*m.stride+Math.floor(x*m.S)-ci*C*m.S];
      const names = ['lu','region','wood','street','pop','urbanYear','jobs','landFrac','taken','bh'];
      for (const key of names) city[key] = {};
      tf.T = {};
      const fronts = new Map();
      let cursor = 0;
      for (let j = cj*C; j < Math.min(H, (cj+1)*C); j++) for (let i = ci*C; i < Math.min(W, (ci+1)*C); i++) {
        const c = j*W+i;
        city.lu[c] = fields[cursor++]; city.region[c] = fields[cursor++]; tf.T[c] = fields[cursor++];
        allowed[c] = fields[cursor++]; city.wood[c] = fields[cursor++]; city.street[c] = fields[cursor++];
        city.pop[c] = fields[cursor++]; city.urbanYear[c] = fields[cursor++]; city.jobs[c] = fields[cursor++];
        city.landFrac[c] = fields[cursor++]; city.taken[c] = fields[cursor++];
      }
      TH = GROUND = m.theme; PAL = TH.pal;
      CFG.START.y = m.start; CFG.CELL_M = m.cell;
      CM.MAPS = {[mapId]:{panoramaOf:m.panoramaOf}};
      const R = Object.create(methods);
      R.game = {city,mapId}; R._rk = m.rk; R.styleYear = m.styleYear;
      R._facm = {city, noTree:m.masks, fronts, plots:{trees:m.trees, cells:new Map()}};
      R.isLmCenter = () => false; // 快照已排除地标、保护建筑及机场地块
      R.terrainField = () => tf;
      R.streetField = () => sf;
      R.surfaceTheme = () => TH;
      R.chunkTreeAllowed = (c, k) => allowed[c] & (1 << k);
      R.bldSegs = (_,i,j) => {
        const {start,end} = plans.get(j * W + i), out = [];
        for (let n = start; n < end; n += 9) out.push({ax:edges[n],ay:edges[n+1],bx:edges[n+2],by:edges[n+3],
          ux:edges[n+4],uy:edges[n+5],L:edges[n+6],hw:edges[n+7],st:edges[n+8]});
        return out;
      };
      R.cellBuildings = (c, coarse) => {
        const p = plans.get(c);
        if (!p) return layouts.get(c);
        city.bh[c] = p.h0; sf.ang[c] = p.ang; sf.coh[c] = p.coh;
        if (p.front) fronts.set(c, p.front);
        let out = R.placeBuildings(c, p.h0, p.tx, p.te, p.cap);
        if (!out) return null;
        if (p.work) stageBuildings(c, out, p.work);
        if (coarse) out = out.filter(b => b[4] >= 22 || b[7]);
        if (p.mm) out = out.filter(b => !(boxBits(b) & p.mm));
        return out;
      };
      const gen = R.bld3dChunkGen(ci,cj,C,lod);
      let step;
      do step = gen.next(); while (!step.done);
      const data = step.value;
      // 对最终的 Float32 顶点使用 Three.js 相同的包围盒中心和最远顶点距离。
      // 大街区无需在主线程安装网格时再扫描两遍顶点。不能从双精度中间坐标估算。
      if (data.idx.length) {
        const p = data.pos;
        let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
        for (let i=0; i<p.length; i+=3) {
          x0=Math.min(x0,p[i]); y0=Math.min(y0,p[i+1]); z0=Math.min(z0,p[i+2]);
          x1=Math.max(x1,p[i]); y1=Math.max(y1,p[i+1]); z1=Math.max(z1,p[i+2]);
        }
        const x=(x0+x1)*.5, y=(y0+y1)*.5, z=(z0+z1)*.5;
        let d=0;
        for (let i=0; i<p.length; i+=3) {
          const dx=x-p[i], dy=y-p[i+1], dz=z-p[i+2];
          d=Math.max(d,dx*dx+dy*dy+dz*dz);
        }
        data.sphere=[x,y,z,Math.sqrt(d)];
      }
      postMessage({id:m.id, data}, Object.values(data).filter(ArrayBuffer.isView).map(a => a.buffer));
    };
  }
  Renderer.prototype.chunkWorkerSource = function () {
    const proto = Renderer.prototype, B = CM.Buildings;
    const constants = {BLD_EDGE, EX, TERR_K, PARAPET, LU, FAC_ID, FAC_CELL, TOD_TINT, TOD_TOP, STYLE_PAL, ROOF_MAX,
      ...B.finishes};
    const code = ['"use strict";', 'let TH, GROUND, PAL; const CFG={START:{}}, CM={GroundSites:{conflict:()=>false}}, U={}, methods={};'];
    for (const [key, value] of Object.entries(constants)) code.push('const '+key+'='+JSON.stringify(value)+';');
    for (const key of ['hash2','shade','mixc','clamp','noise2']) code.push('U.'+key+'='+U[key]+';');
    for (const key of ['terrainAt','bld3dChunkGen','bldVintage','bldStyle','bldTopColor','placeBuildings'])
      code.push('methods.'+key+'='+proto[key]+';');
    code.push('const vnoise=U.noise2, roofFor='+roofFor+';', 'CM.Buildings={rows:'+B.rows+',id:'+B.id+',finish:'+B.finish+'};',
      ...[bRect,bCorners,bRectSeg,bRectsHit,clipToCell,bldCorners,boxBits,bFits,stageBuildings,
        col3,nightCol,softBuildingColor,tree3,chunkTreeCount,chunkTreePoint,chunkTreeRadius].map(String),
      '('+chunkWorkerMain+')();');
    return code.join('\n');
  };
  // 分帧生成：每处理几行格让出一次（与地面块共用每帧的时间预算，密集城区也不会一次卡住一帧）
  Renderer.prototype.bld3dChunkGen = function* (ci, cj, C, lod) {
    const city = this.game.city, W = city.W, H = city.H, N = !!TH.night, rk = this._rk || (this._rk = this.regionKey()), CMM = CFG.CELL_M;
    const pos = [], col = [], fac = [], body = [], accents = [], coarse = lod > 0;
    // 楼体、地形与小件共用一套顶点。附件索引排在末尾，远景忙帧只需缩短绘制范围。
    let idx = body;
    let FZ = 0, FX = 0;   // 当前写入的非立面顶点的 fac（山体与山上树木：z = -1 / -2，x = 所在地形高度，供分析图层时压平山体）
    const vtx = function (p, c, u, v, s) { pos.push(p[0], p[1], p[2]); col.push(c[0], c[1], c[2]); fac.push(u, v, s); };
    // 四边形（a b c d 依次相连）；ca / cb 为下沿、上沿两个顶点的颜色；fs = [u0, u1, v0, v1, 风格]：立面窗格坐标（无则不画窗）
    const quad = function (a, b, c, d, ca, cb, fs) {
      const base = pos.length / 3; cb = cb || ca;
      if (fs) {
        vtx(a, ca, fs[0], fs[2], fs[4]); vtx(b, ca, fs[1], fs[2], fs[4]);
        vtx(c, cb, fs[1], fs[3], fs[4]); vtx(d, cb, fs[0], fs[3], fs[4]);
      } else {
        vtx(a, ca, FX, 0, FZ); vtx(b, ca, FX, 0, FZ);
        vtx(c, cb, FX, 0, FZ); vtx(d, cb, FX, 0, FZ);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const tri = function (a, b, c, ca, cb, cc) {
      const base = pos.length / 3;
      vtx(a, ca, FX, 0, FZ); vtx(b, cb || ca, FX, 0, FZ); vtx(c, cc || ca, FX, 0, FZ);
      idx.push(base, base + 1, base + 2);
    };
    // 体块的四面墙：z0 北、x1 东、z1 南、x0 西。F：立面（风格、窗格宽、竖向比例）；ao：墙脚略暗（近似环境光遮蔽）
    const walls = function (x0, z0, x1, z1, h0, h1, wc, F, ao) {
      const lo = ao ? U.shade(wc, 0.9) : wc, E4 = [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]];
      for (const e of E4) {
        let fs = null;
        if (F) { const n = Math.max(1, Math.round(Math.hypot(e[2] - e[0], e[3] - e[1]) * CMM / F.cw)); fs = [0, n * F.cw, h0 / EX * F.k, h1 / EX * F.k, F.s]; }
        quad([e[0], h0, e[1]], [e[2], h0, e[3]], [e[2], h1, e[3]], [e[0], h1, e[1]], lo, wc, fs);
      }
    };
    const flatTop = function (x0, z0, x1, z1, h, c) { quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], c); };
    const box = function (x0, z0, x1, z1, h0, h1, wc, tc) { walls(x0, z0, x1, z1, h0, h1, wc, null, false); flatTop(x0, z0, x1, z1, h1, tc || U.shade(wc, 1.05)); };
    // 顺街朝向（v3.2）：一栋楼生成完后，把它新写入的顶点绕楼的中心转 a 弧度（立面窗格坐标沿墙计，不受影响）
    const spin = function (p0, cx, cz, a) {
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let q = p0; q < pos.length; q += 3) {
        const x = pos[q] - cx, z = pos[q + 2] - cz;
        pos[q] = cx + x * ca - z * sa;
        pos[q + 2] = cz + x * sa + z * ca;
      }
    };
    const i0 = ci * C, j0 = cj * C, T0 = TH.tree[0], trunk = col3(TH.trunk), tf = this.terrainField();
    // 地图特色建筑（v2.2）：保持原有配色与体量，只把少量符合条件的普通楼宇换成本地图的典型形制——
    // 广州 / 台北骑楼、香港十字形公屋、东京斜线退台、巴黎转角圆塔、上海装饰艺术退台与石库门、武汉红砖里分、杭州白墙黛瓦马头墙
    const mapId = this.game.mapId, SIG = { gz: 'qilou', tp: 'qilou', hk: 'cross', tk: 'setback', pa: 'rotunda', sh: 'deco', wh: 'lifen', hz: 'jiangnan' }[CM.MAPS[mapId]?.panoramaOf || mapId];
    const sigOf = function (st, mh, c, k) {
      if (!SIG) return null;
      const r = U.hash2(c, k, 97);
      switch (SIG) {
        case 'qilou': return st !== 'glass' && mh >= 9 && mh <= 30 && r < (st === 'old' || st === 'masonry' ? (mapId === 'gz' ? 0.3 : 0.12) : 0.05) ? 'qilou' : null;
        case 'cross': return (st === 'slab' || st === 'tile') && mh >= 50 && r < 0.25 ? 'cross' : null;
        case 'setback': return (st === 'slab' || st === 'tile' || st === 'masonry') && mh >= 18 && mh <= 70 && r < 0.25 ? 'setback' : null;
        case 'rotunda': return st === 'old' && mh >= 15 && r < 0.1 ? 'rotunda' : null;
        case 'deco': return (st === 'masonry' && mh >= 20 && r < 0.3) || (st === 'slab' && mh >= 30 && r < 0.06) ? 'deco' : st !== 'glass' && mh <= 14 && r < (st === 'old' ? 0.12 : 0.025) ? 'rows' : null;
        case 'lifen': return st !== 'glass' && mh <= 16 && r < (st === 'old' ? 0.2 : 0.035) ? 'rows' : null;
        case 'jiangnan': return st !== 'glass' && mh <= 18 && r < (st === 'old' ? 0.2 : 0.035) ? 'jiangnan' : null;
      }
      return null;
    };
    this._sigOf = sigOf;   // 供检查特色建筑占比
    // 双坡屋顶：屋脊沿 alongX（true 为 x 向），山墙三角用墙色
    const gable = function (x0, z0, x1, z1, h, rh, rc, wc, alongX) {
      const rl = U.shade(rc, 0.92);
      if (alongX) { const zm = (z0 + z1) / 2, R0 = [x0, h + rh, zm], R1 = [x1, h + rh, zm]; quad([x0, h, z0], [x1, h, z0], R1, R0, rl, rc); quad([x1, h, z1], [x0, h, z1], R0, R1, rl, rc); tri([x0, h, z1], [x0, h, z0], R0, wc); tri([x1, h, z0], [x1, h, z1], R1, wc); }
      else { const xm = (x0 + x1) / 2, R0 = [xm, h + rh, z0], R1 = [xm, h + rh, z1]; quad([x1, h, z0], [x1, h, z1], R1, R0, rl, rc); quad([x0, h, z1], [x0, h, z0], R0, R1, rl, rc); tri([x0, h, z0], [x1, h, z0], R0, wc); tri([x1, h, z1], [x0, h, z1], R1, wc); }
    };
    const drawSig = function (kind, x0, z0, x1, z1, h, mh, base, F) {
      const w = x1 - x0, d = z1 - z0, m = Math.min(w, d), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, top = U.shade(base, N ? 1.06 : 0.99), lip = U.shade(base, N ? 1.12 : 1.06);
      if (kind === 'qilou') {   // 骑楼：底层退进成柱廊，上部楼层压在柱上；临街立面女儿墙中部升起山花
        const ha = Math.min(h * 0.32, 4.5 * EX), e = m * 0.16, cs = Math.min(0.012, m * 0.07);
        walls(x0 + e, z0 + e, x1 - e, z1 - e, 0, ha, U.shade(base, N ? 0.78 : 0.8), null, true);
        for (const p of [[x0, z0], [x1 - cs, z0], [x0, z1 - cs], [x1 - cs, z1 - cs], [cx - cs / 2, z0], [cx - cs / 2, z1 - cs], [x0, cz - cs / 2], [x1 - cs, cz - cs / 2]]) box(p[0], p[1], p[0] + cs, p[1] + cs, 0, ha, base);
        quad([x0, ha, z1], [x1, ha, z1], [x1, ha, z0], [x0, ha, z0], U.shade(base, 0.82));
        walls(x0, z0, x1, z1, ha, h, base, F, false); flatTop(x0, z0, x1, z1, h, top); walls(x0, z0, x1, z1, h, h + PARAPET, lip, null, false);
        const gh = Math.min(h * 0.16, 2.4 * EX);
        if (w >= d) box(cx - w * 0.17, z1 - 0.004, cx + w * 0.17, z1, h, h + gh, lip); else box(x1 - 0.004, cz - d * 0.17, x1, cz + d * 0.17, h, h + gh, lip);
      } else if (kind === 'cross') {   // 十字形公屋：两条互相垂直的板楼交叉，屋顶水箱
        const a = w * 0.21, b = d * 0.21;
        walls(x0, cz - b, x1, cz + b, 0, h, base, F, true); flatTop(x0, cz - b, x1, cz + b, h, top);
        walls(cx - a, z0, cx + a, z1, 0, h, base, F, true); flatTop(cx - a, z0, cx + a, z1, h, top);
        box(cx - a * 0.6, cz - b * 0.6, cx + a * 0.6, cz + b * 0.6, h, h + Math.min(0.4, 3.2 * EX), U.shade(base, 0.95));
      } else if (kind === 'setback') {   // 斜线限制：北侧上部几层沿斜面退进
        const h1 = h * 0.7, ins = d * 0.34;
        walls(x0, z0, x1, z1, 0, h1, base, F, true); flatTop(x0, z0, x1, z0 + ins, h1, top);
        quad([x1, h1, z0], [x0, h1, z0], [x0, h, z0 + ins], [x1, h, z0 + ins], U.shade(base, N ? 1.04 : 0.97));
        tri([x0, h1, z0], [x0, h1, z0 + ins], [x0, h, z0 + ins], base); tri([x1, h1, z0 + ins], [x1, h1, z0], [x1, h, z0 + ins], base);
        walls(x0, z0 + ins, x1, z1, h1, h, base, F, false); flatTop(x0, z0 + ins, x1, z1, h, top);
      } else if (kind === 'rotunda') {   // 奥斯曼式街角：芒萨尔屋顶 + 转角的圆塔与穹顶
        const rf = N ? nightCol(STYLE_PAL.roof.eu) : STYLE_PAL.roof.eu, rl = U.shade(rf, 0.94), ins = m * 0.16, rh = Math.min(h * 0.24, m * 0.42);
        walls(x0, z0, x1, z1, 0, h, base, F, true);
        const t0 = [x0 + ins, h + rh, z0 + ins], t1 = [x1 - ins, h + rh, z0 + ins], t2 = [x1 - ins, h + rh, z1 - ins], t3 = [x0 + ins, h + rh, z1 - ins];
        quad([x0, h, z0], [x1, h, z0], t1, t0, rl, rf); quad([x1, h, z0], [x1, h, z1], t2, t1, rl, rf); quad([x1, h, z1], [x0, h, z1], t3, t2, rl, rf); quad([x0, h, z1], [x0, h, z0], t0, t3, rl, rf);
        flatTop(t0[0], t0[2], t2[0], t2[2], h + rh, U.shade(rf, 1.08));
        const r = m * 0.22, ox = x1 - r * 0.7, oz = z1 - r * 0.7, th = h + rh * 0.6, ap = [ox, h + rh * 1.9, oz], n = 10, dome = U.shade(rf, 0.9);
        for (let j = 0; j < n; j++) {
          const a0 = j / n * Math.PI * 2, a1 = (j + 1) / n * Math.PI * 2, p0 = [ox + Math.cos(a0) * r, oz + Math.sin(a0) * r], p1 = [ox + Math.cos(a1) * r, oz + Math.sin(a1) * r];
          quad([p0[0], 0, p0[1]], [p1[0], 0, p1[1]], [p1[0], th, p1[1]], [p0[0], th, p0[1]], U.shade(base, 0.9), base);
          tri([p0[0], th, p0[1]], [p1[0], th, p1[1]], ap, dome);
        }
      } else if (kind === 'deco') {   // 装饰艺术：两级退台与中央竖向线脚，石材略暖
        const sb = U.mixc(base, N ? base : [238, 228, 210], 0.45), h1 = h * 0.7, h2 = h * 0.86, i1 = m * 0.12, i2 = m * 0.26;
        walls(x0, z0, x1, z1, 0, h1, sb, F, true); flatTop(x0, z0, x1, z1, h1, top);
        walls(x0 + i1, z0 + i1, x1 - i1, z1 - i1, h1, h2, sb, F, false); flatTop(x0 + i1, z0 + i1, x1 - i1, z1 - i1, h2, top);
        walls(x0 + i2, z0 + i2, x1 - i2, z1 - i2, h2, h, sb, F, false); flatTop(x0 + i2, z0 + i2, x1 - i2, z1 - i2, h, top);
        box(cx - m * 0.035, cz - m * 0.035, cx + m * 0.035, cz + m * 0.035, h, h + Math.min(h * 0.12, 8 * EX), U.shade(sb, 1.04));
      } else if (kind === 'rows') {   // 石库门 / 里分：三排并列的坡顶联排，排间为弄堂；武汉为红砖
        const wc = U.mixc(base, N ? base : (mapId === 'wh' ? [214, 176, 160] : [214, 210, 204]), 0.45), rc = N ? nightCol([150, 158, 170]) : [150, 158, 172], ax = w >= d, n = 3, gap = (ax ? d : w) * 0.08;
        for (let s = 0; s < n; s++) {
          const a = (ax ? z0 : x0) + s * (ax ? d : w) / n + gap / 2, b = (ax ? z0 : x0) + (s + 1) * (ax ? d : w) / n - gap / 2;
          if (ax) { walls(x0, a, x1, b, 0, h, wc, F, true); gable(x0, a, x1, b, h, Math.min(h * 0.5, (b - a) * 0.5), rc, wc, true); }
          else { walls(a, z0, b, z1, 0, h, wc, F, true); gable(a, z0, b, z1, h, Math.min(h * 0.5, (b - a) * 0.5), rc, wc, false); }
        }
      } else if (kind === 'jiangnan') {   // 白墙黛瓦：两端山墙做成三级跌落的马头墙
        const wc = N ? nightCol([246, 246, 242]) : [246, 246, 242], rc = N ? nightCol([104, 112, 124]) : [112, 120, 132], ax = w >= d, rh = Math.min(h * 0.5, (ax ? d : w) * 0.45), t = 0.006;
        walls(x0, z0, x1, z1, 0, h, wc, F, true); gable(x0, z0, x1, z1, h, rh, rc, wc, ax);
        const span = ax ? d : w, lo = ax ? z0 : x0;
        for (const e of ax ? [x0, x1 - t] : [z0, z1 - t]) for (let s = 0; s < 3; s++) {
          const f0 = lo + span * s / 6, f1 = lo + span * (1 - s / 6), hh = h + rh * (0.45 + s * 0.38);
          if (ax) box(e, f0, e + t, f1, h, hh, wc, rc); else box(f0, e, f1, e + t, h, hh, wc, rc);
        }
      }
    };
    // 树：六棱双锥的圆润树冠（上下两圈错开）与细树干；针叶树为两层尖塔形。远景为简化的菱形树冠
    const plots=this._facm?.city===city ? this._facm.plots : null;
    const tree = (c, k, x, z, y0, conP, garden=false) => {
      const r = chunkTreeRadius(c, k, garden), T = U.shade(T0, 0.92 + U.hash2(c, k, 65) * 0.16);
      if (!garden && !this.chunkTreeAllowed(c, k, x, z, r, plots)) return;
      if (coarse) {
        const cy = y0 + 0.05 + r * 0.9, up = [x, cy + r * 1.1, z], dn = [x, cy - r * 0.8, z], cu = U.shade(T, 1.08), cd = U.shade(T, 0.84);
        const ring = [[x + r, cy, z], [x, cy, z + r], [x - r, cy, z], [x, cy, z - r]];
        for (let q = 0; q < 4; q++) { const q2 = (q + 1) % 4; tri(ring[q], ring[q2], up, T, T, cu); tri(ring[q2], ring[q], dn, T, T, cd); }
        return;
      }
      // 保留每格的主树与所有园林树，只分离同格其余远处小树。
      if (!garden && k % 5 !== 0) idx = accents;
      tree3(tri, x, z, y0, r, T, U.hash2(c, k, 66) < conP, U.hash2(c, k, 67) * Math.PI, trunk);
      idx = body;
    };
    // 山体配色：山脚与平面图的山地同色，经林带渐到山顶（随高度、带一点斑驳）
    // 山体配色：山脚与平面图的山地同色，经林带渐到山顶（随高度、带一点斑驳）；坡向明暗在每个三角面上另行烘入（v3.1）
    const tLow = col3(GROUND.hill[0]), tMid = U.mixc(tLow, TH.tree[1], 0.38), tTop = U.mixc(TH.peak.top, tLow, 0.35);
    const tCol = function (hh, x, z) {
      const t = U.clamp(hh / TERR_K / 420, 0, 1), a = U.clamp(t / 0.3, 0, 1), b = U.clamp((t - 0.45) / 0.55, 0, 1);
      const c = U.mixc(U.mixc(tLow, tMid, a * a * (3 - 2 * a)), tTop, b * b * (3 - 2 * b));
      return U.shade(c, 0.97 + 0.06 * vnoise(x * 1.7, z * 1.7, 503));
    };
    // 沙漠保护区（v3.0，片区 sand）：沙色的低缓台地，不种树
    const sandR3 = city.regions.map(function (r) { return !!r.sand; }), sLow = col3((GROUND.sand || GROUND.hill)[0]);
    const sCol = function (hh, x, z) { return U.shade(sLow, 0.95 + 0.08 * vnoise(x * 2.3, z * 2.3, 509) + U.clamp(hh / TERR_K / 420, 0, 1) * 0.1); };
    const terrainCell = (i, j, c) => {
      const n = lod === 0 ? 4 : lod === 1 ? 2 : 1, sandy = sandR3[city.region[c]], colOf = sandy ? sCol : tCol;
      // 每格内共享同位置的顶点，保留原来的对角线、坡面着色和压平高度。
      const start = pos.length / 3;
      for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) {
        const x = i + a / n, z = j + b / n, hh = this.terrainAt(x, z);
        vtx([x, hh - .004, z], colOf(hh, x, z), hh, 0, -1);
      }
      for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
        const p = start + b * (n + 1) + a, q = p + n + 1;
        if ((a + b) % 2) idx.push(p, p + 1, q + 1, p, q + 1, q);
        else idx.push(p, p + 1, q, p + 1, q + 1, q);
      }
      // 山上的树林：山脚与山腰较密，山顶稀疏；约四成为针叶树
      if (lod === 0 && tf.T[c] === 1 && !sandy) for (let k = 0; k < 3; k++) {
        const [x, z] = chunkTreePoint(i, j, c, k + 5), hh = this.terrainAt(x, z);
        if (U.hash2(c, k, 71) > 0.72 - 0.45 * U.clamp(hh / TERR_K / 420, 0, 1)) continue;
        FZ = -2; FX = hh; tree(c, k + 5, x, z, hh - 0.008, 0.4); FZ = 0; FX = 0;
      }
    };
    const noTree = this._facm && this._facm.city === city ? this._facm.noTree : null;
    for (let j = j0; j < Math.min(H, j0 + C); j++) {
      for (let i = i0; i < Math.min(W, i0 + C); i++) {
      // 密集城区每半行检查一次时限，避免生成一整片楼群才让出主线程。
      if ((i - i0) % (coarse ? 16 : 8) === 0 && (i !== i0 || j !== j0)) yield null;
      const c = j * W + i, L = city.lu[c];
      const grove=lod<=1 && plots?.trees.get(c);
      if (grove && !noTree?.has(c)) for(let k=0;k<grove.length;k+=coarse?3:1) tree(c,k,grove[k][0],grove[k][1],0,.12,true);
      if (tf.T[c]) { terrainCell(i, j, c); continue; }
      if (lod > 1 || L === LU.WATER || L === LU.LANDMARK) continue;
      const trees = chunkTreeCount(city, c, L, coarse, noTree);
      for (let k = 0; k < trees; k++) {
        const [x,z] = chunkTreePoint(i,j,c,k);
        tree(c,k,x,z,0,city.wood[c] > .5 ? .3 : .06);
      }
      if (trees && L === LU.PARK) continue;
      if (this.isLmCenter(c)) continue;
      const bl = this.cellBuildings(c, coarse);
      if (!bl) continue;
      for (const b of bl) {
        const k = b[8], mh = b[4], h = mh * EX, x0 = i + b[0], z0 = j + b[1], x1 = i + b[2], z1 = j + b[3], w = x1 - x0, d = z1 - z0, m = Math.min(w, d), p0 = pos.length;
        bld: {   // 一栋楼的几何（v3.2：生成后整体转到街道方向，见块末 spin）
        if (b[11]) {
          // 基坑、混凝土框架、楼板和顶部防护带。沿用楼栋的旋转、地形贴合和限高。
          const base = b[12] * EX, finished = b[11] === 8;
          const wall = N ? [54, 62, 72] : [157, 171, 176], slab = N ? [89, 97, 102] : [219, 219, 206];
          const safety = N ? [199, 143, 64] : [226, 158, 53], roof = this.bldTopColor(c, k, b);
          if (base > 0) walls(x0, z0, x1, z1, 0, base, wall, null, true);
          if (coarse || mh < 3 || m < .035 || h - base < .018) {
            box(x0, z0, x1, z1, base, h, finished ? wall : safety, roof);
          } else {
            const trim = Math.min(.006, (h - base) * .15), top = h - trim;
            if (finished) walls(x0, z0, x1, z1, base, top, wall, null, true);
            else {
              const offset = m * .13, p = Math.min(.005, m * .09);
              box(x0 + offset, z0 + offset, x1 - offset, z1 - offset, base, top, wall, slab);
              for (const x of [x0, x1 - p]) for (const z of [z0, z1 - p])
                walls(x, z, x + p, z + p, base, top, slab, null, false);
              const n = Math.min(4, Math.ceil((top - base) / (EX * 6)));
              for (let f = 1; f < n; f++) {
                const level = base + (top - base) * f / n;
                box(x0, z0, x1, z1, level - trim * .6, level, slab);
              }
            }
            box(x0, z0, x1, z1, top, h, safety, roof);
          }
          break bld;
        }
        if (b[7]) {   // 站城一体（v3.3）：玻璃幕墙与通透的底层商铺，金色收边呼应站点的金环；裙楼屋顶是花园，塔楼顶部有金色冠顶
          const tg = b[7], gold = N ? [255, 198, 96] : [222, 168, 50], e = 0.004, cell = FAC_CELL[4];
          let tb = TOD_TINT[tg] || TOD_TINT.todt; if (N) tb = nightCol(tb);
          const Ft = { s: 4 + (tg === 'todt' ? 0 : 8) + Math.floor(U.hash2(c, k, 91) * 230) / 256, cw: cell[0], k: Math.max(1, Math.round(mh / cell[1])) * cell[1] / mh };
          walls(x0, z0, x1, z1, 0, h, tb, Ft, true);
          if (tg === 'todp') {
            walls(x0, z0, x1, z1, h, h + PARAPET * 1.5, gold, null, false);
            flatTop(x0, z0, x1, z1, h, N ? [44, 74, 58] : [142, 186, 122]);
            if (!coarse) for (let q = 0; q < 5; q++) {   // 屋顶花园的树丛
              const px = x0 + w * (0.12 + 0.76 * U.hash2(c, q, 33)), pz = z0 + d * (0.18 + 0.64 * U.hash2(c, q, 34)), r = Math.min(w, d) * 0.07;
              box(px - r, pz - r, px + r, pz + r, h, h + r * 1.6, N ? [36, 66, 50] : [96, 150, 92], N ? [44, 80, 60] : [112, 168, 104]);
            }
          } else if (tg === 'todt') {
            const ch = Math.min(h * 0.07, 0.45), ins = m * 0.2;
            walls(x0 - e, z0 - e, x1 + e, z1 + e, h - ch * 0.6, h, gold, null, false);
            flatTop(x0, z0, x1, z1, h, U.shade(tb, 1.05));
            box(x0 + ins, z0 + ins, x1 - ins, z1 - ins, h, h + ch, gold);
          } else {
            walls(x0 - e, z0 - e, x1 + e, z1 + e, 3.2 * EX, 4.2 * EX, gold, null, false);
            flatTop(x0, z0, x1, z1, h, U.shade(tb, 1.03));
          }
          break bld;
        }
        const st = b[10] ? 'old' : b[13]===2 && this.styleYear>=1960 ? 'glass' : this.bldStyle(c, k, mh);
        let base;
        if (st === 'glass') { const pal = PAL[b[5]] || PAL[0]; base = pal[Math.floor(U.hash2(c, k, 4) * pal.length)]; }
        else { const Pl = st === 'old' ? (STYLE_PAL.old[rk] || STYLE_PAL.old.cn) : STYLE_PAL[st]; base = Pl[Math.floor(U.hash2(c, k, 4) * Pl.length)]; if (N) base = nightCol(base); }
        base = softBuildingColor(base, N);
        // 立面：窗格按整数个排满每面墙、按整数层排满楼高（窗不会被墙角或屋檐截断）
        const sid = st === 'old' && rk === 'eu' ? 5 : FAC_ID[st], cell = FAC_CELL[sid], rows = Math.max(1, Math.round(mh / cell[1]));
        const F = { s: sid + (b[5] === LU.COM || b[13] ? 8 : 0) + Math.floor(U.hash2(c, k, 91) * 230) / 256, cw: cell[0], k: rows * cell[1] / mh };
        if (!coarse && b[10] && rk === 'cn' && m >= 0.058 && U.hash2(c, k, 117) < 0.48) {
          // 一前一后两进坡顶，中间留天井。两进都在已校验的地块内。
          const roof = N ? nightCol(STYLE_PAL.roof.cn) : STYLE_PAL.roof.cn;
          for (let side = 0; side < 2; side++) {
            const back = side === 1, q0 = back ? 0.59 : 0, q1 = back ? 1 : 0.36;
            const x = w < d ? x0 : x0 + w * q0, z = w < d ? z0 + d * q0 : z0;
            const X = w < d ? x1 : x0 + w * q1, Z = w < d ? z0 + d * q1 : z1;
            const top = h * (back ? 1 : 0.76);
            walls(x, z, X, Z, 0, top, base, F, true);
            gable(x, z, X, Z, top, Math.min(top * 0.28, m * 0.17), roof, base, w < d);
          }
          break bld;
        }
        const sk = coarse || m < 0.05 ? null : sigOf(st, mh, c, k);
        if (sk) { drawSig(sk, x0, z0, x1, z1, h, mh, base, F); break bld; }
        const roof = coarse ? null : roofFor(rk, st, mh);
        if (roof && rk === 'eu') {   // 芒萨尔屋顶：四面陡坡的截顶棱台
          walls(x0, z0, x1, z1, 0, h, base, F, true);
          const rc = N ? nightCol(roof) : roof, ins = m * 0.16, rh = Math.min(h * 0.24, m * 0.42), rl = U.shade(rc, 0.94);
          const t0 = [x0 + ins, h + rh, z0 + ins], t1 = [x1 - ins, h + rh, z0 + ins], t2 = [x1 - ins, h + rh, z1 - ins], t3 = [x0 + ins, h + rh, z1 - ins];
          quad([x0, h, z0], [x1, h, z0], t1, t0, rl, rc); quad([x1, h, z0], [x1, h, z1], t2, t1, rl, rc); quad([x1, h, z1], [x0, h, z1], t3, t2, rl, rc); quad([x0, h, z1], [x0, h, z0], t0, t3, rl, rc);
          flatTop(t0[0], t0[2], t2[0], t2[2], h + rh, U.shade(rc, 1.08));
        } else if (roof) {   // 坡屋顶：屋脊沿较长的一边，两端为山墙；屋檐与山墙两头略微挑出（檐口正好压在墙顶上）
          walls(x0, z0, x1, z1, 0, h, base, F, true);
          const rc = N ? nightCol(roof) : roof, rl = U.shade(rc, 0.92), rh = Math.min(h * 0.55, m * 0.5), ov = Math.min(0.02, m * 0.08);
          if (w >= d) {
            const zm = (z0 + z1) / 2, dz = ov * rh / (d / 2), R0 = [x0 - ov, h + rh, zm], R1 = [x1 + ov, h + rh, zm];
            quad([x0 - ov, h - dz, z0 - ov], [x1 + ov, h - dz, z0 - ov], R1, R0, rl, rc); quad([x1 + ov, h - dz, z1 + ov], [x0 - ov, h - dz, z1 + ov], R0, R1, rl, rc);
            tri([x0, h, z1], [x0, h, z0], [x0, h + rh, zm], base); tri([x1, h, z0], [x1, h, z1], [x1, h + rh, zm], base);
          } else {
            const xm = (x0 + x1) / 2, dx = ov * rh / (w / 2), R0 = [xm, h + rh, z0 - ov], R1 = [xm, h + rh, z1 + ov];
            quad([x1 + ov, h - dx, z0 - ov], [x1 + ov, h - dx, z1 + ov], R1, R0, rl, rc); quad([x0 - ov, h - dx, z1 + ov], [x0 - ov, h - dx, z0 - ov], R0, R1, rl, rc);
            tri([x0, h, z0], [x1, h, z0], [xm, h + rh, z0], base); tri([x1, h, z1], [x0, h, z1], [xm, h + rh, z1], base);
          }
        } else if (coarse) {
          walls(x0, z0, x1, z1, 0, h, base, F, true);
          flatTop(x0, z0, x1, z1, h, U.shade(base, N ? 1.1 : 1.04));
        } else {
          // 高楼收顶：玻璃幕墙与面砖塔楼（约 90 m 以上）顶部一段内收
          let tx0 = x0, tz0 = z0, tx1 = x1, tz1 = z1;
          if (mh >= 90 && (st === 'glass' || st === 'tile') && m >= 0.05) {
            const hs = h * (mh >= 160 ? 0.84 : 0.9), ins = m * 0.12;
            walls(x0, z0, x1, z1, 0, hs, base, F, true); flatTop(x0, z0, x1, z1, hs, U.shade(base, N ? 1.06 : 1.02));
            tx0 += ins; tz0 += ins; tx1 -= ins; tz1 -= ins;
            walls(tx0, tz0, tx1, tz1, hs, h, base, F, false);
          } else walls(x0, z0, x1, z1, 0, h, base, F, true);
          const tw = tx1 - tx0, td = tz1 - tz0;
          // 低矮女儿墙与檐口可在远处略去，屋面始终封闭。
          idx = accents;
          if (mh >= 9) walls(tx0, tz0, tx1, tz1, h, h + PARAPET, U.shade(base, N ? 1.12 : 1.06), null, false);
          idx = body;
          flatTop(tx0, tz0, tx1, tz1, h, U.shade(base, N ? 1.06 : 0.99));
          idx = accents;
          // 砖石楼的檐口线脚
          if (st === 'masonry' && mh >= 9) { const e = 0.006, cc = U.shade(base, N ? 1.1 : 1.05); walls(x0 - e, z0 - e, x1 + e, z1 + e, h * 0.9, h * 0.93, cc, null, false); flatTop(x0 - e, z0 - e, x1 + e, z1 + e, h * 0.93, cc); }
          idx = body;
          if (mh >= 100 && st === 'tile' && U.hash2(c, k, 44) < 0.4) {   // 面砖塔楼的尖顶
            const tc = U.shade(base, N ? 1.08 : 0.94), ap = [(tx0 + tx1) / 2, h + Math.min(tw, td) * 0.55, (tz0 + tz1) / 2];
            tri([tx0, h, tz0], [tx1, h, tz0], ap, tc); tri([tx1, h, tz0], [tx1, h, tz1], ap, tc); tri([tx1, h, tz1], [tx0, h, tz1], ap, tc); tri([tx0, h, tz1], [tx0, h, tz0], ap, tc);
          } else if (mh >= 150 && st === 'glass' && U.hash2(c, k, 45) < 0.5) {   // 超高层的塔尖
            const sx = (tx0 + tx1) / 2, sz = (tz0 + tz1) / 2, sw = Math.min(0.008, tw * 0.06);
            box(sx - sw, sz - sw, sx + sw, sz + sw, h, h + Math.min(6 * EX, h * 0.04), N ? [105, 119, 140] : [207, 216, 226]);
          } else if (mh>=30 && st==='glass' && Math.min(tw,td)>.05 && !coarse) {
            idx = accents;
            // 玻璃塔楼的内退机房和百叶，采用同一栋楼的明暗色。
            const top=h+Math.min(2.9*EX,m*.13), unit=U.shade(base,.91);
            box(tx0+tw*.28,tz0+td*.24,tx1-tw*.28,tz1-td*.24,h,top,unit,U.shade(base,1.04));
            for(let j=0;j<3;j++){
              const x=tx0+tw*(.32+.132*j);
              flatTop(x,tz0+td*.32,x+tw*.096,tz1-td*.32,top+.00035,U.shade(unit,.82));
            }
          } else if (mh >= 12 && st !== 'glass' && U.hash2(c, k, 41) < 0.65) {   // 屋面设备（水箱、空调机组）
            idx = accents;
            const u = 0.25 + U.hash2(c, k, 42) * 0.4, vv = 0.25 + U.hash2(c, k, 43) * 0.4, ex = Math.min(0.16, tw * 0.24), ez = Math.min(0.16, td * 0.24), eh = Math.min(0.5, 2.6 * EX);
            const ax = U.clamp(tx0 + tw * u, tx0 + tw * 0.08, tx1 - ex - tw * 0.08), az = U.clamp(tz0 + td * vv, tz0 + td * 0.08, tz1 - ez - td * 0.08), eq = N ? [70, 80, 96] : U.shade(base, 0.94);
            box(ax, az, ax + ex, az + ez, h + 0.0002, h + eh, eq, U.shade(eq, 1.02));
          }
          idx = body;
          if (st === 'old' && rk === 'tw' && mh >= 9 && U.hash2(c, k, 31) < 0.6) {   // 台北街屋顶楼的铁皮加盖
            box(x0 + w * 0.2, z0 + d * 0.2, x0 + w * 0.8, z0 + d * 0.8, h, h + h * 0.18, N ? [36, 52, 74] : [201, 213, 227], N ? [44, 62, 86] : [214, 223, 234]);
          }
        }
        }
        // 限高同时约束屋脊、女儿墙和屋顶设备。只收缩超限的模型，保留各部分的相对高度。
        if (Number.isFinite(b[9])) {
          let peak = 0;
          for (let q = p0 + 1; q < pos.length; q += 3) peak = Math.max(peak, pos[q]);
          if (peak > b[9] * EX) {
            const ratio = b[9] * EX / peak;
            for (let q = p0 + 1; q < pos.length; q += 3) pos[q] *= ratio;
          }
        }
        if (b[6]) spin(p0, (x0 + x1) / 2, (z0 + z1) / 2, b[6]);
      }
      }
    }
    // 大块的类型转换和索引合并也分步计入队列预算。
    const dense = pos.length >= 3 * 8192;
    if (dense) yield null;
    const data = { pos: new Float32Array(pos), col: new Uint8Array(col), bodyCount: body.length };
    if (dense) yield null;
    data.fac = new Float32Array(fac);
    const Index = pos.length / 3 > 65535 ? Uint32Array : Uint16Array;
    data.idx = new Index(body.length + accents.length);
    data.idx.set(body);
    data.idx.set(accents, body.length);
    if (dense) yield null;
    return data;
  };
  // 已建成地标中心所在的格不再放普通建筑（由地标模型占用）
  Renderer.prototype.isLmCenter = function (c) {
    const city = this.game.city;
    if (!this._lmc || this._lmcCity !== city) { this._lmcCity = city; this._lmc = new Map(); D.landmarks.forEach((lm, k) => this._lmc.set(city.cellAt(lm.x, lm.y), k)); }
    const k = this._lmc.get(c);
    return k !== undefined && city.landmarkOn[k] === 1 && !this._facm?.plots?.byId.has(D.landmarks[k]?.id);
  };
  // ---------------- 夜景灯光（v2.1） ----------------
  // 深色主题下：景点与地标打泛光（取模型轮廓着色、模糊后以「变亮」方式叠加），电视塔、电波塔用彩色并缓慢呼吸；
  // 桥梁、车站与机场的灯具另画在灯光层上，同样模糊成光晕。白天不生成灯光层
  // 只有现实中夜里确实亮灯的主要景点、地标才打泛光（按名称；颜色取其夜景主色），其余地标夜里不加灯光
  const GOLD = '#ffc86a', WARM = '#ffd890', COOL = '#bfe2ff';
  const NIGHT_LANDMARKS = {
    // 广州
    '广州塔': ['#ff6ad0', 0.95], '中山纪念堂': [GOLD, 0.75], '镇海楼': [GOLD, 0.7], '石室圣心大教堂': [WARM, 0.7], '沙面建筑群': [WARM, 0.55], '六榕寺花塔': [GOLD, 0.7],
    '广州国际金融中心': [COOL, 0.55], '周大福金融中心': [COOL, 0.55], '中信广场': [COOL, 0.45], '广州大剧院': ['#a8e4ff', 0.6], '广东省博物馆': [WARM, 0.5], '广州火车站': [WARM, 0.45],
    // 香港
    '中银大厦': [COOL, 0.65], '国际金融中心二期': [COOL, 0.6], '环球贸易广场': ['#9fd8ff', 0.6], '中环广场': ['#ffd27a', 0.55], '香港会议展览中心': [COOL, 0.5], '香港文化中心': [WARM, 0.45], '半岛酒店': [GOLD, 0.6],
    // 杭州
    '雷峰塔': ['#ffb84a', 0.85], '六和塔': [GOLD, 0.65], '杭州国际会议中心': ['#ffd36a', 0.7], '杭州大剧院': ['#a8e4ff', 0.55], '杭州奥体中心体育场': ['#d8f0ff', 0.5],
    // 武汉
    '黄鹤楼': [GOLD, 0.85], '龟山电视塔': ['#7fd6ff', 0.75], '晴川阁': [GOLD, 0.6], '江汉关大楼': [WARM, 0.7], '武汉中心': [COOL, 0.55], '民生银行大厦': [COOL, 0.45], '琴台大剧院': ['#a8e4ff', 0.55],
    // 台北
    '台北101': ['#9fe6ff', 0.75], '中正纪念堂': [WARM, 0.7], '总统府': [WARM, 0.7], '圆山大饭店': ['#ff9a5a', 0.7], '国父纪念馆': [WARM, 0.6], '龙山寺': [GOLD, 0.65], '行天宫': [GOLD, 0.5],
    // 巴黎
    '埃菲尔铁塔': ['#ffc35a', 0.9], '巴黎圣母院': [WARM, 0.7], '卢浮宫': [WARM, 0.7], '凯旋门': [WARM, 0.8], '圣心大教堂': ['#fff0d0', 0.75], '先贤祠': [WARM, 0.6], '荣军院': [GOLD, 0.75],
    '大皇宫': [WARM, 0.65], '加尼叶歌剧院': [GOLD, 0.7], '巴黎市政厅': [WARM, 0.7], '新凯旋门（拉德芳斯大拱门）': [COOL, 0.5], '奥赛站（奥赛博物馆）': [WARM, 0.55],
    // 上海
    '外滩建筑群': [GOLD, 0.8], '东方明珠广播电视塔': ['#ff7ad8', 0.95], '金茂大厦': [COOL, 0.6], '上海环球金融中心': [COOL, 0.6], '上海中心大厦': ['#b8e6ff', 0.6], '国际饭店': [WARM, 0.55],
    '上海展览中心': [GOLD, 0.65], '豫园·城隍庙': [GOLD, 0.7], '静安寺': ['#ffcc55', 0.75], '中国馆': ['#ff6a50', 0.7], '上海大剧院': ['#a8e4ff', 0.55],
    // 东京
    '东京塔': ['#ffa24a', 0.95], '东京晴空塔': ['#8ec5ff', 0.9], '国会议事堂': [WARM, 0.65], '东京站': [WARM, 0.7], '东京国际论坛': [COOL, 0.5], '六本木新城森大厦': [COOL, 0.5], '东京都厅': [COOL, 0.5], '浅草寺': [GOLD, 0.7],
  };
  function floodColor(lm) { return NIGHT_LANDMARKS[lm.name] || null; }
  // ---------------- 附加模型（v2.1）：地标桥，以及没有地标数据的主要火车站与机场 ----------------
  // 只用于绘制，不改动城市数据（地图指纹与存档不受影响）。其余桥梁、高架与立交不做立体模型，与普通道路一样贴着地面画（v4.1）；
  // 车站沿铁路走向、机场沿跑道摆放；与地标一样按所在分块参与前后遮挡，随道路通车、设施启用出现
  const BR_EX = 1.3;   // 桥梁高度夸张（略低于楼宇的 1.6，桥塔不压过周边建筑）
  // 有专属模型的桥（地标写 bridge: { road: 道路名, deck: 模型里桥面的高度, flat: 桥面水平段的半长（米） }，v2.9）：
  // 桥面、引桥、桥墩和桥下水面沿地面图上的真实道路生成，两端落回地面接上道路；模型只负责桥塔、钢拱等桥身
  Renderer.prototype.ownedBridges = function (city) {
    if (this._obr && this._obr.city === city && this._obr.terrain === city.terrainVer) return this._obr.list;
    const CMM = CFG.CELL_M, list = [], STEP = 20;
    (D.landmarks || []).forEach(function (lm, k) {
      const B = lm.bridge; if (!B) return;
      const a = (lm.rot || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), half = lm.w / 2, R = (half + 30) / CMM, rows = new Map();
      let gi = -1, cls = 3; const gis = [];
      for (const w of CM.Geo.query(city.roadWayBk, lm.x - R, lm.y - R, lm.x + R, lm.y + R)) {
        const way = city.roadWays[w], g = city.roadGroups[way.g], p = way.p;
        if (g.name !== B.road || !(g.flags & 1)) continue;
        gi = way.g; cls = g.cls; if (gis.indexOf(gi) < 0) gis.push(gi);   // 同名道路的几个组（分幅、分段）都在桥面上：三维车辆按 gis 抬上桥面
        for (let j = 0; j + 3 < p.length; j += 2) {
          const n = Math.max(1, Math.ceil(Math.hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]) * CMM / 10));
          for (let q = 0; q <= n; q++) {
            const dx = (p[j] + (p[j + 2] - p[j]) * q / n - lm.x) * CMM, dy = (p[j + 1] + (p[j + 3] - p[j + 1]) * q / n - lm.y) * CMM, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
            if (Math.abs(u) > half || Math.abs(v) > lm.d * 2.5) continue;
            const b = Math.round(u / STEP); let r = rows.get(b); if (!r) rows.set(b, r = { n: 0, v: 0, lo: Infinity, hi: -Infinity });
            r.n++; r.v += v; r.lo = Math.min(r.lo, v); r.hi = Math.max(r.hi, v);
          }
        }
      }
      const keys = Array.from(rows.keys()).sort(function (p, q) { return p - q; });
      if (keys.length < 4) return;
      // 双向分幅取中线，再轻微平滑，转弯处的引桥也贴着路走
      const vs = keys.map(function (b) { const r = rows.get(b); return r.v / r.n; }), pts = [];
      let sep = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0, L = 0, f0 = 0, f1 = 0;
      keys.forEach(function (b, i) {
        let sv = 0, n = 0; for (let j = Math.max(0, i - 1); j <= Math.min(vs.length - 1, i + 1); j++) { sv += vs[j]; n++; }
        const u = b * STEP, v = sv / n, x = lm.x + (u * ca - v * sa) / CMM, y = lm.y + (u * sa + v * ca) / CMM;
        if (i) L += U.dist(pts[i - 1][0], pts[i - 1][1], x, y);
        if (u <= -B.flat) f0 = L;
        if (u <= B.flat) f1 = L;
        pts.push([x, y]); sep += rows.get(b).hi - rows.get(b).lo;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); cx += x; cy += y;
      });
      list.push({ id: 'o' + lm.id, k: k, gi: gi, gis: gis, owner: lm, name: lm.name, pts: pts, w: lm.d, H: B.deck / BR_EX, cls: cls, sepC: Math.min(0.2, sep / keys.length / CMM),
        flat: [f0, f1], halfC: B.halfW ? B.halfW / CMM : 0, coverC: (lm.d / 2 + 20) / CMM, bbox: [x0, y0, x1, y1], x: cx / pts.length, y: cy / pts.length });
    });
    this._obr = { city: city, terrain: city.terrainVer, list: list };
    return list;
  };
  // 车站与机场（只补没有地标数据的设施；按年份启用 / 停用），与地面图对齐：
  // 车站的站台雨棚盖在地面图的铁路上、站房在设施一侧；图内运营中的机场都建模（优先放在地面图的机场用地上），航站楼放在停机坪上、与跑道平行
  // 跑道中线（格坐标）：数据给出的跑道（含尚未成陆的延长段截短），或地面图在机场范围中央画的南北向跑道
  Renderer.prototype.runwaySeg = function (city) {
    let rw = D.airport && D.airport.runway;
    const rx = D.airport && D.airport.runwayExt, rxr = rx && (D.reclaim || []).find(function (r) { return r.id === rx.reclaim; });
    if (rw && rxr && rxr.year > city.terrainYear) rw = [rw[0], rx.end];
    const ab = city.airportBox;
    if (!rw && ab) { const cx = (ab[0] + ab[2]) / 2, len = (ab[3] - ab[1]) * 0.78, y0 = (ab[1] + ab[3]) / 2 - len / 2; rw = [[cx, y0], [cx, y0 + len]]; }
    return rw || null;
  };
  Renderer.prototype.hubModels = function (city, yr) {
    const Fac = CM.Fac, out = [];
    if (!Fac || !D.facilities) return out;
    const nearRail = function (x, y) {
      let best = 3.2, res = null;   // 设施点距铁路 800 m 内时站房贴着铁路建
      for (const r of CM.Geo.rail || []) {
        if ((r.flags & 2) || !CM.City.railActiveAt(r, yr)) continue;   // 与地面图一致：地下段、未开通的线不算
        const b = r.bbox; if (x < b[0] - best || x > b[2] + best || y < b[1] - best || y > b[3] + best) continue;
        for (let q = 0; q + 3 < r.p.length; q += 2) {
          const ax = r.p[q], ay = r.p[q + 1], dx = r.p[q + 2] - ax, dy = r.p[q + 3] - ay, L2 = dx * dx + dy * dy || 1;
          const t = U.clamp(((x - ax) * dx + (y - ay) * dy) / L2, 0, 1), px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
          if (d < best) { best = d; res = { x: px, y: py, ang: Math.atan2(dy, dx), d: d }; }
        }
      }
      return res;
    };
    // 机场用地：运营中的机场格，或交通枢纽区域（如香港国际机场）内的陆地
    const isAirC = function (c) { return c >= 0 && (city.lu[c] === LU.AIRPORT || (city.regions[city.region[c]].hub && city.landFrac[c] >= 0.5)); };
    for (const f of Fac.list(city)) {
      if ((f.t !== 'rail' && f.t !== 'air') || f.lmK >= 0 || f.ext || !Fac.active(f, yr, city)) continue;
      if (f.t === 'rail') {
        // 同名同址的改建站启用前画旧站，启用后只画地标站房，客流仍由设施承担。
        if (CM.GroundSites.stationLandmark(city,f)) continue;
        const r = nearRail(f.x, f.y);
        if (r) {
          const tx = Math.cos(r.ang), ty = Math.sin(r.ang), cross = tx * (f.y - r.y) - ty * (f.x - r.x);
          out.push({ id: 'h' + f.id, x: r.x, y: r.y, lm: { id: 'st_' + f.id, kind: 'station2', x: r.x, y: r.y, w: 260, d: 150, rot: r.ang * 180 / Math.PI, h: 16, side: cross < 0 ? -1 : 1, tracks: true, name: f.name } });
        } else out.push({ id: 'h' + f.id, x: f.x, y: f.y, lm: { id: 'st_' + f.id, kind: 'station2', x: f.x, y: f.y, w: 140, d: 60, rot: 0, h: 16, side: 1, tracks: false, name: f.name } });
        continue;
      }
      // 真实航站楼（v3.1，terminals.js）：已启用的航站楼按真实布局手工建模（位置为经纬度，按本图投影换算），取代程序生成的航站楼；
      // 一座都还没启用（早年的机场）或没有数据时，仍按下面的规则生成
      const terminals=CM.Fac.terminals(f,yr);
      if(terminals.length) {
        for(const {t,x,y} of terminals){
          const bx=CM.TerminalBox(t);
          out.push({id:'h'+f.id+'_'+t.id,fac:f.id,x,y,lm:{id:'trm_'+f.id+'_'+t.id,kind:'terminal',x,y,
            w:bx.w,d:bx.d,rot:t.rot||0,parts:t.parts,name:f.name}});
        }
        continue;
      }
      // 机场（v2.2 按实际体量）：航站楼长约跑道的 1/6（320–560 m），前方约 280 m 深的停机坪与滑行道，停机坪外缘距跑道中线约 110 m
      // 跑道：设施自带的（香港国际机场）→ 本图跑道表里离设施最近、已启用的（v2.6.1 玩家反馈：首都机场、希思罗没写 rw，跑道画了却没有航站楼）→ 旧机场的主跑道；
      // 都没有时（早年的草地机场）以设施为中心取一条约 1.5 km 的东西向跑道
      let rwT = null, rwD = 4;
      for (const r of D.runways || []) { if (yr < r.from || r.taxi) continue; const d = U.distToSeg(f.x, f.y, r.a[0], r.a[1], r.b[0], r.b[1]); if (d <= rwD) { rwD = d; rwT = [r.a, r.b]; } }
      let rw = f.rw || rwT || this.runwaySeg(city), x, y, rot, rwLen, rwOff;
      if (!rw || U.distToSeg(f.x, f.y, rw[0][0], rw[0][1], rw[1][0], rw[1][1]) > 4) rw = [[f.x - 3, f.y], [f.x + 3, f.y]];
      const CMM = CFG.CELL_M, apD = 280;
      const ux = rw[1][0] - rw[0][0], uy = rw[1][1] - rw[0][1], ul = Math.hypot(ux, uy) || 1, tx = ux / ul, ty = uy / ul, nx = -ty, ny = tx;
      rwLen = ul * CMM;
      // 选址：在跑道两侧、沿跑道的不同位置试放，取占地内机场陆地最多、离设施最近的一处（不压到水面与城区）
      // 机场用地不足（如早年的启德只有跑道北端一小片）时依次缩小航站楼与停机坪；图内运营中的机场都要有模型，机场用地放不下时放在普通陆地上
      let sg = 1, fit = false;
      for (const strict of [true, false]) {
        for (const k of [1, 0.78, 0.6, 0.45]) {
          const Tm = U.clamp(rwLen / 6, 320, 640) * k, dd = apD * Math.max(0.7, k), hw = Tm * 1.7 / 2 / CMM, hd = dd / 2 / CMM;
          let best = -Infinity, cov = 0;
          for (const s of [-1, 1]) for (let a = -0.12; a <= 0.881; a += 0.03) for (const off of [dd / 2 + 110, dd / 2 + 70]) {
            const cxp = rw[0][0] + tx * ul * a + nx * s * off / CMM, cyp = rw[0][1] + ty * ul * a + ny * s * off / CMM;
            let good = 0, tot = 0;
            for (let p = -1; p <= 1.001; p += 0.25) for (let q = -1; q <= 1.001; q += 0.5) {
              const px = cxp + tx * p * hw + nx * s * q * hd, py = cyp + ty * p * hw + ny * s * q * hd, c = city.cellAt(px, py); tot++;
              if ((strict ? isAirC(c) : c >= 0 && city.landFrac[c] >= 0.5) && city.waterDistAt(px, py) > 0.05) good++;
            }
            const sc = good / tot - U.dist(cxp, cyp, f.x, f.y) * 0.01;
            if (sc > best) { best = sc; cov = good / tot; x = cxp; y = cyp; rwOff = off; sg = s; this._apK = k; this._apD = dd; }
          }
          if (cov >= 0.6) { fit = true; break; }
        }
        if (fit) break;
      }
      if (!fit) continue;
      // u 沿跑道，+v（停机坪一侧）指向跑道
      rot = Math.atan2(ty, tx) * 180 / Math.PI; if (sg > 0) rot += 180;
      const T = U.clamp(rwLen / 6, 320, 640) * this._apK;
      out.push({ id: 'h' + f.id, fac:f.id, x: x, y: y, lm: { id: 'air_' + f.id, kind: 'airport', x: x, y: y, w: T * 1.7, d: this._apD, T: T, rwOff: rwOff, rot: rot, h: 46, name: f.name } });
    }
    return out;
  };
  // 任务设施模型（v2.2）：没有地标数据的设施（真实设施与片区生成设施）在场地上补一座示意建筑，只用于画面，
  // 体量按类型、外观按地图风格；附近已有地标代表它时不重复建模。模型覆盖的格不再生成普通楼宇。
  // [kind, 宽, 深, 高（米）]
  const FAC_KIND = { hosp: ['hospital', 150, 110, 34], uni: ['campus', 460, 340, 20], shop: ['mall', 190, 140, 28], cbd: ['cluster', 190, 150, 140],
    park: ['garden', 230, 190, 8], stadium: ['stadium', 230, 190, 28], venue: ['expo', 380, 260, 22], scenic: ['temple', 140, 160, 14] };
  Object.assign(FAC_KIND, {
    industry: ['expo', 240, 155, 16], tech: ['cluster', 175, 145, 65], school: ['campus', 135, 105, 16],
    culture: ['museum', 125, 92, 21], civic: ['hall', 112, 85, 24], market: ['mall', 105, 78, 10],
    theme: ['themepark', 370, 310, 47], coach: ['expo', 130, 90, 12]
  });
  Renderer.prototype.facModelSpec = function (f) {
    const pa = this.game.mapId === 'pa' && !f.gen, n = f.name;   // 巴黎老城的医院、百货为石砌庭院建筑；郊区片区生成的设施为现代建筑
    let s = FAC_KIND[f.t].slice(), style = null;
    if (f.t === 'scenic') {
      if (/迪士尼|乐园/.test(n)) { s = ['themepark', 820, 660, 60]; style = 'castle'; }   // 东京迪士尼乐园约 51 公顷
      else if (/动物园|飞禽/.test(n)) { s = ['garden', 240, 200, 8]; style = 'zoo'; }
      else if (/湿地|公园|风景区|山|森林|江滩|海滩|沙滩|公墓/.test(n)) s = ['garden', 220, 180, 8];
      else if (/博物馆|美术馆|文化|创意|坊|宋城/.test(n)) s = ['museum', 160, 120, 16];
      else if (pa) s = ['palace', 160, 120, 20];
    } else if (f.t === 'stadium' && /马场/.test(n)) { s = ['stadium', 620, 380, 18]; style = 'race'; }
    else if (pa && f.t === 'hosp') s = ['palace', 200, 150, 22];
    else if (pa && (f.t === 'shop' || f.t === 'cbd') && !/拉德芳斯|左岸|普莱耶尔|四季/.test(n)) s = ['colonial', 160, 110, 26];
    return { kind: s[0], w: s[1], d: s[2], h: s[3], style: style };
  };
  Renderer.prototype.facModels = function (city, yr) {
    const Fac = CM.Fac, out = [];
    if (!Fac || !D.facilities || !city.region) return out;
    const lms = D.landmarks || [], W = city.W, BS = city.BS, BW = city.BW, bm = city.bmask, CMM = CFG.CELL_M, old = this._facm ? this._facm.byId : null, used = new Set();
    const foot = function (x, y, w, d) {   // 模型覆盖的格（格中心落在占地范围内）
      const hw = w / 2 / CMM, hd = d / 2 / CMM, out = [], c0 = city.cellAt(x, y);
      for (let j = Math.floor(y - hd); j <= Math.floor(y + hd); j++) for (let i = Math.floor(x - hw); i <= Math.floor(x + hw); i++) {
        if (i < 0 || j < 0 || i >= W || j >= city.H) continue;
        if (Math.abs(i + 0.5 - x) <= hw + 0.15 && Math.abs(j + 0.5 - y) <= hd + 0.15) out.push(j * W + i);
      }
      if (c0 >= 0 && out.indexOf(c0) < 0) out.push(c0);
      return out;
    };
    this._facFoot = foot;
    for (const f of Fac.list(city)) {
      if (f.lmK >= 0 || f.ext || f.noModel || !FAC_KIND[f.t] || facilityMarker(f) || !Fac.active(f, yr, city)) continue;
      const c0 = city.cellAt(f.x, f.y), inScenic = c0 >= 0 && !!city.regions[city.region[c0]].scenic;
      // 附近已有地标代表这个设施（片区类按片区半径，点状设施只看是否重叠）
      const area = f.t === 'shop' || f.t === 'cbd' || f.t === 'venue' || f.r >= 1.5, near = area ? Math.max(1, Math.min(f.r, 2)) : 0.7;
      let taken = false;
      for (let k = 0; k < lms.length && !taken; k++) if (city.landmarkOn[k] && U.dist(lms[k].x, lms[k].y, f.x, f.y) < near) taken = true;
      // 风景区里已有同名地标（天坛与祈年殿）时，地标就代表这处设施
      if (inScenic) for (let k = 0; k < lms.length && !taken; k++) if (city.landmarkOn[k] && (lms[k].name.indexOf(f.name) >= 0 || f.name.indexOf(lms[k].name) >= 0) && city.region[city.cellAt(lms[k].x, lms[k].y)] === city.region[c0]) taken = true;
      if (taken) continue;
      const sp = this.facModelSpec(f), big = Math.max(sp.w, sp.d) > 260;
      // 中心落在风景区（公园、山体、保护区，整片按山体用地）的设施不能为了找空地挪到片区外（规则见《地图设计与城市特色机制.md》2.5）：
      // 公园类不另造示意小公园，片区本身就是它，标注留在真实位置；博物馆、动物园等有建筑的就地建模
      if (inScenic && sp.kind === 'garden' && !sp.style) continue;
      // 选址：场地半径内道路最少、离设施最近的陆地格（避开地标、机场、水面与山体）；大场地与风景区内的设施以设施位置为中心
      let x = f.x, y = f.y;
      if (!big && !inScenic && (f.gen || !CM.GroundSites.usesPlot(sp.kind))) {
        // 已被其他模型占用的格跳过，场地内没有空位时向外放宽
        let best = Infinity;
        for (const R of [Math.max(0.7, Math.min(f.r, 1.5)), 2.2]) {
          for (let j = Math.floor(f.y - R); j <= Math.floor(f.y + R); j++) for (let i = Math.floor(f.x - R); i <= Math.floor(f.x + R); i++) {
            if (i < 0 || j < 0 || i >= W || j >= city.H) continue;
            const c = j * W + i, L = city.lu[c], d = U.dist(i + 0.5, j + 0.5, f.x, f.y);
            if (d > R + 0.3 || used.has(c) || city.landFrac[c] < 0.7 || city.protectedId[c] || L === LU.WATER || L === LU.AIRPORT || L === LU.HILL) continue;
            let roads = 0; for (let v = 0; v < BS; v++) { const row = (j * BS + v) * BW + i * BS; for (let u = 0; u < BS; u++) if (bm[row + u] >= 2) roads++; }
            const sc = roads / (BS * BS) * 3 + d;
            if (sc < best) { best = sc; x = i + 0.5; y = j + 0.5; }
          }
          if (best < Infinity) break;
        }
        if (best === Infinity && used.has(city.cellAt(x, y))) continue;
      }
      for (const c of foot(x, y, sp.w, sp.d)) used.add(c);
      const prev = old && old.get(f.id);
      if (prev && prev.x === x && prev.y === y && prev.lm.kind === sp.kind) { out.push(prev); continue; }
      out.push({ id: 'f' + f.id, fac: f.id, x: x, y: y, lm: { id: 'fac_' + f.id, kind: sp.kind, style: sp.style, generated:!!f.gen, x: x, y: y, w: sp.w, d: sp.d, h: sp.h, rot: 0, name: f.name, fac: true } });
    }
    return out;
  };
  // 设施模型按月、道路版本与开放片区更新；真实航站楼的启用或停用也可能发生在月中。
  function terminalPhase(mapId, yr) {
    const terminals = CM.TERMINALS && CM.TERMINALS[mapId];
    let changes = 0;
    for (const list of Object.values(terminals || {})) for (const t of list) {
      if (Math.round(yr*12) >= Math.round(t.y0*12)) changes++;
      if (t.y1 && Math.round(yr*12) >= Math.round(t.y1*12)) changes++;
    }
    return changes;
  }
  Renderer.prototype.syncFacModels = function () {
    const g = this.game, city = g.city;
    if (!city || !city.region) return null;
    const yr = g.year ? g.year() : g.clock.y + ((g.clock.m || 1) - 1) / 12;
    let open = 0; for (let k = 0; k < city.regions.length; k++) if (city.regionOpen[k]) open++;
    const key = Math.floor(yr * 12) + ':' + city.roadVersion + ':' + city.terrainVer + ':' + open + ':' + g.mapId + ':' + terminalPhase(CM.mapId, yr) + ':' + (g.netVersion||0);
    const st = this._facm;
    if (st && st.key === key && st.city === city) return st;
    const list = this.facModels(city, yr), byId = new Map(), cells = new Set();
    const hubs=this.hubModels(city,yr), previous=st?.city===city ? st.plots : null;
    const plots=CM.GroundSites.catalog(this,list,hubs,previous);
    const airs = hubs.filter(function (h) { return h.lm.kind === 'airport' || h.lm.kind === 'terminal'; }), airKey = airs.map(function (h) { return h.id + '@' + h.x.toFixed(2) + ',' + h.y.toFixed(2); }).join('|');
    if (st && st.city === city && st.airKey !== airKey) for (const h of airs.concat(st.airs)) {
      // 半格余量让与轮廓边缘相交的地面格也能重绘。
      const side = airportPlanRadius(h.lm) * 2 + CFG.CELL_M;
      for (const c of this._facFoot(h.x, h.y, side, side)) city.dirty.add(c);
    }
    for (const it of list) {
      byId.set(it.fac, it);
      if (plots?.byId.has(it.lm.id)) continue;
      for (const c of this._facFoot(it.x, it.y, it.lm.w, it.lm.d)) cells.add(c);
    }
    const same = st && st.city === city && st.list.length === list.length && list.every(function (it, k) { return st.list[k] === it; });
    if (!same) {
      const was = st && st.city === city ? st.cells : new Set();
      was.forEach(function (c) { if (!cells.has(c)) city.dirty.add(c); });
      cells.forEach(function (c) { if (!was.has(c)) city.dirty.add(c); });
      // 设施平面画在地面块里：位置变化处的地面块随覆盖格一起过期
      for (const it of list) if (!(st && st.byId.get(it.fac) === it)) { const c = city.cellAt(it.x, it.y); if (c >= 0) city.dirty.add(c); }
      if (st && st.city === city) for (const it of st.list) if (byId.get(it.fac) !== it) { const c = city.cellAt(it.x, it.y); if (c >= 0) city.dirty.add(c); }
    }
    // 不种树的格：运营中的跑道两侧约 220 m 与机场模型的停机坪范围
    const noTree = new Set(), CMM = CFG.CELL_M, rwy = this.runwaySeg(city);
    // 其他机场（D.runways）：启用后的跑道两侧，以及交通枢纽区域（机场岛）全部不种树；跑道启用时所在地面块重画
    const runs = (D.runways || []).filter(function (r) { return yr >= r.from; }), runKey = runs.length;
    const segCells = function (r, rad, fn) { const x0 = Math.floor(Math.min(r.a[0], r.b[0]) - rad), x1 = Math.ceil(Math.max(r.a[0], r.b[0]) + rad), y0 = Math.floor(Math.min(r.a[1], r.b[1]) - rad), y1 = Math.ceil(Math.max(r.a[1], r.b[1]) + rad); for (let j = Math.max(0, y0); j < Math.min(city.H, y1); j++) for (let i = Math.max(0, x0); i < Math.min(city.W, x1); i++) if (U.distToSeg(i + 0.5, j + 0.5, r.a[0], r.a[1], r.b[0], r.b[1]) < rad) fn(j * city.W + i); };
    for (const r of runs) segCells(r, 0.9, function (c) { noTree.add(c); });
    if (st && st.city === city && st.runKey !== runKey) for (const r of D.runways || []) segCells(r, 0.7, function (c) { city.dirty.add(c); });
    if (!this._hubCells || this._hubCells.city !== city) { const hc = []; for (let c = 0; c < city.N; c++) if (city.regions[city.region[c]].hub) hc.push(c); this._hubCells = { city: city, cells: hc }; }
    for (const c of this._hubCells.cells) noTree.add(c);
    if (airs.length && rwy) {
      const x0 = Math.floor(Math.min(rwy[0][0], rwy[1][0]) - 1), x1 = Math.ceil(Math.max(rwy[0][0], rwy[1][0]) + 1), y0 = Math.floor(Math.min(rwy[0][1], rwy[1][1]) - 1), y1 = Math.ceil(Math.max(rwy[0][1], rwy[1][1]) + 1);
      for (let j = Math.max(0, y0); j < Math.min(city.H, y1); j++) for (let i = Math.max(0, x0); i < Math.min(city.W, x1); i++) if (U.distToSeg(i + 0.5, j + 0.5, rwy[0][0], rwy[0][1], rwy[1][0], rwy[1][1]) < 0.9) noTree.add(j * city.W + i);
    }
    for (const h of airs) {
      const a = (h.lm.rot || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), hw = h.lm.w / 2 / CMM + 0.3, hd = (h.lm.d / 2 + (h.lm.rwOff || 0)) / CMM + 0.3, R = Math.hypot(hw, hd);
      for (let j = Math.floor(h.y - R); j <= Math.floor(h.y + R); j++) for (let i = Math.floor(h.x - R); i <= Math.floor(h.x + R); i++) {
        if (i < 0 || j < 0 || i >= city.W || j >= city.H) continue;
        const dx = i + 0.5 - h.x, dy = j + 0.5 - h.y, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        if (Math.abs(u) <= hw && v >= -h.lm.d / 2 / CMM - 0.3 && v <= hd) noTree.add(j * city.W + i);
      }
    }
    const districts=CM.GroundSites.districts(city,yr,plots,airs,rwy);
    const oldFronts=st?.city===city?st.fronts:null;
    if(oldFronts || districts){
      for(const c of new Set([...(oldFronts?.keys()||[]),...(districts?.byCell.keys()||[])])){
        const a=oldFronts?.get(c),b=districts?.byCell.get(c);
        if(a?.id!==b?.id || a?.phase!==b?.phase)city.dirty.add(c);
      }
    }
    this._facm = { key: key, city: city, list: list, byId: byId, plots, cells: cells, airs: airs, airKey: airKey, districts,airside:districts?.airside,fronts:districts?.byCell,noTree: noTree, runKey: runKey, ver: same && st && plots===previous ? st.ver : ((st && st.ver) || 0) + 1 };
    return this._facm;
  };
  // 当前应显示的附加模型（包括月中变动的航站楼）
  Renderer.prototype.extraModels = function () {
    const g = this.game, city = g.city;
    if (!city || !city.roadGroups) return [];
    const yr = g.year ? g.year() : g.clock.y + ((g.clock.m || 1) - 1) / 12, fm = this.syncFacModels();
    const key = city.roadVersion + ':' + city.terrainVer + ':' + Math.floor(yr * 12) + ':' + g.mapId + ':' + (fm ? fm.ver + ':' + fm.airKey : 0);
    if (this._xm && this._xm.key === key && this._xm.city === city) return this._xm.list;
    const list = [];
    for (const o of this.ownedBridges(city)) if (city.landmarkOn[o.k]) list.push(o);
    for (const w of this.wallModels()) if ((!w.year || yr >= w.year) && !(w.wall.y1 && yr >= w.wall.y1)) list.push(w);
    for (const h of this.hubModels(city, yr)) list.push(h);
    if (fm) for (const it of fm.list) list.push(it);
    this._xm = { key: key, city: city, list: list };
    return list;
  };
  // 城墙（v3.1）：D.walls 的线位按约 40 段一组切开（视锥剔除更细），每组一个模型
  Renderer.prototype.wallModels = function () {
    if (this._walls && this._walls.src === D.walls) return this._walls.list;
    const list = [];
    (D.walls || []).forEach(function (w, wi) {
      w.lines.forEach(function (L, li) {
        for (let s = 0; s + 1 < L.length; s += 40) {
          const pts = L.slice(s, Math.min(L.length, s + 41)); if (pts.length < 2) continue;
          let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
          list.push({ id: 'w' + wi + '_' + li + '_' + s, wall: w, pts: pts, year: w.year || 0, bbox: [x0, y0, x1, y1], x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
        }
      });
    });
    this._walls = { src: D.walls, list: list };
    return list;
  };
  // 城墙模型：砖石墙身（上窄下宽一点），顶上一排垛口
  Renderer.prototype.wallGeometry = function (ctx, pj, it) {
    const N = TH.night, E = EX, CMM = CFG.CELL_M, w = it.wall, h = w.h || 14, half = (w.w || 12) / 2 / CMM, top = half * 0.8, pts = it.pts;
    const cc = w.kind === 'concrete';   // 混凝土隔离墙（v3.9）：灰白墙身、顶上一道圆管压顶，没有垛口
    const body = cc ? (N ? [96, 98, 102] : [206, 206, 200]) : (N ? [92, 86, 76] : [184, 174, 152]), cap = cc ? (N ? [112, 114, 118] : [228, 228, 222]) : (N ? [110, 104, 92] : [204, 196, 176]);
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
      prism(ctx, pj, [[a[0] + nx * half, a[1] + ny * half], [b[0] + nx * half, b[1] + ny * half], [b[0] - nx * half, b[1] - ny * half], [a[0] - nx * half, a[1] - ny * half]], 0, h * E, body, cap);
      if (cc) { const r = half * 1.6; prism(ctx, pj, [[a[0] + nx * r, a[1] + ny * r], [b[0] + nx * r, b[1] + ny * r], [b[0] - nx * r, b[1] - ny * r], [a[0] - nx * r, a[1] - ny * r]], h * E, (h + 0.5) * E, cap, cap); continue; }
      // 垛口：约每 12 m 一个
      const n = Math.max(1, Math.floor(L * CMM / 12));
      for (let q = 0; q < n; q++) {
        const t0 = (q + 0.15) / n, t1 = (q + 0.6) / n, ox = nx * top, oy = ny * top;
        prism(ctx, pj, [[a[0] + dx * t0 + ox, a[1] + dy * t0 + oy], [a[0] + dx * t1 + ox, a[1] + dy * t1 + oy], [a[0] + dx * t1 + ox * 0.7, a[1] + dy * t1 + oy * 0.7], [a[0] + dx * t0 + ox * 0.7, a[1] + dy * t0 + oy * 0.7]], h * E, (h + 1.6) * E, cap, cap);
      }
    }
  };
  // 地标桥的桥面（ownedBridges）：沿真实道路生成桥面、主梁侧面、桥墩、栏杆、路灯杆与桥下水面，两端落回地面接上道路；
  // 桥塔、钢拱等桥身由地标的专属模型负责。中间 flat 一段水平（与模型的桥塔对齐），两端各一段坡道
  Renderer.prototype.bridgeGeometry = function (ctx, pj, b, s) {
    const N = TH.night, E = EX * BR_EX, CMM = CFG.CELL_M, pts = b.pts, n = pts.length;
    const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + U.dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
    const Lc = cum[n - 1] || 1;
    // 路面半宽：与该显示等级下地面道路（含路缘）的宽度一致；双向分幅时包含两幅之间的间距
    const roadW = b.cls >= 4 ? Math.max(0.17, 4.4 / s) : Math.max(0.12, 3.6 / s), hw = (b.sepC || 0) / 2 + roadW / 2;
    const at = function (u) {
      const sv = U.clamp(u, 0, 1) * Lc; let k = 0; while (k < n - 2 && cum[k + 1] < sv) k++;
      const a = pts[k], c = pts[k + 1], d = (cum[k + 1] - cum[k]) || 1, t = (sv - cum[k]) / d, tx = (c[0] - a[0]) / d, ty = (c[1] - a[1]) / d;
      return { x: a[0] + (c[0] - a[0]) * t, y: a[1] + (c[1] - a[1]) * t, nx: -ty, ny: tx };
    };
    const ramp = function (u) { const sv = u * Lc, r = U.clamp(Math.min(sv / Math.max(0.05, b.flat[0]), (Lc - sv) / Math.max(0.05, Lc - b.flat[1])), 0, 1); return r * r * (3 - 2 * r); };
    const clr = function (u) { return b.H * ramp(u); };   // 桥下净空（米）
    // 桥面可以比地面道路窄（halfC，要从桥塔中间穿过），到引桥末端渐变回路宽
    const kw = b.halfC ? function (u) { return 1 + (b.halfC / hw - 1) * ramp(u); } : null;
    const P = function (u, off, hm) { const a = at(u), o = kw ? off * kw(u) : off; return pj(a.x + a.nx * o, a.y + a.ny * o, (hm + clr(u)) * E); };
    const line = function (c, A, B, col, w) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke(); };
    const path = function (c, arr, col, w) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); arr.forEach(function (p, i) { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.stroke(); };
    const mid = at(0.5), nearS = mid.nx + mid.ny >= 0 ? 1 : -1, sides = [-nearS, nearS];   // 观察方向在世界 (1,1)
    const girder = N ? [70, 78, 92] : [176, 184, 196], thick = 2.4;
    const steps = Math.max(8, Math.ceil(Lc * 10)), us = []; for (let i = 0; i <= steps; i++) us.push(i / steps);
    // 桥墩：引桥下约每 60 m 一座（水平段由模型的桥塔承托），从地面 / 水面立到主梁底
    const piers = [], gap = 60 / CMM;
    for (let sv = gap / 2; sv < Lc - gap / 4; sv += gap) if (sv < b.flat[0] || sv > b.flat[1]) piers.push(sv / Lc);
    const byDepth = function (p, q) { const A = at(p), B = at(q); return (A.x + A.y) - (B.x + B.y); };
    for (const u of piers.slice().sort(byDepth)) {
      const a = at(u), h = clr(u); if (h <= thick + 1) continue;
      const tx = a.ny, ty = -a.nx, pw = hw * 0.55, pt = 2.2 / CMM;
      prism(ctx, pj, [[a.x - tx * pt + a.nx * pw, a.y - ty * pt + a.ny * pw], [a.x + tx * pt + a.nx * pw, a.y + ty * pt + a.ny * pw], [a.x + tx * pt - a.nx * pw, a.y + ty * pt - a.ny * pw], [a.x - tx * pt - a.nx * pw, a.y - ty * pt - a.ny * pw]], 0, (h - thick) * E, girder, null);
    }
    // 两侧主梁：逐段生成，保留引桥下方空隙
    for (const sd2 of sides) {
      const sideOff = hw * sd2;
      for (let i = 0; i + 1 < us.length; i++) {
        const a = us[i], c = us[i + 1];
        fillPts(ctx, [P(a, sideOff, 0), P(c, sideOff, 0), P(c, sideOff, -Math.min(thick, clr(c))), P(a, sideOff, -Math.min(thick, clr(a)))], U.rgb(U.shade(girder, 0.8)));
      }
    }
    // 桥面路面（道路颜色）与桥下水面（盖住地面图上的同一条路）
    {
      const RD = TH.road, deckCol = b.cls >= 4 ? RD.exp : RD.art, city = this.game.city;
      // 记住桥面顶点的颜色范围，切换地表时仅改颜色，桥梁结构继续复用。
      const deckStart = ctx.col.length;
      for (let i = 0; i < us.length - 1; i++) fillPts(ctx, [P(us[i], hw, 0), P(us[i + 1], hw, 0), P(us[i + 1], -hw, 0), P(us[i], -hw, 0)], deckCol);
      ctx.deck = { start: deckStart, end: ctx.col.length, road: b.cls >= 4 ? 'exp' : 'art' };
      ctx.unlit = true;
      for (let i = 0; i < us.length - 1; i++) {
        const um = (us[i] + us[i + 1]) / 2, a = at(um), w = city.waterAt(a.x, a.y);
        if (!(w > 0 && w <= 60000) || clr(um) < 1.5) continue;
        const cw = b.coverC || hw * 1.2;   // 桥下可能有多幅道路，按整座桥的宽度盖住
        fillPts(ctx, [P(us[i], cw, -clr(us[i])), P(us[i + 1], cw, -clr(us[i + 1])), P(us[i + 1], -cw, -clr(us[i + 1])), P(us[i], -cw, -clr(us[i]))], GROUND.water);
      }
      ctx.unlit = false;
    }
    // 栏杆（贴着路缘，很细）与两侧细细的路灯杆（约每 40 m 一根）
    if (s >= 16) for (const sd of sides) path(ctx, us.map(function (u) { return P(u, hw * sd, 0.9); }), N ? 'rgba(150,164,186,0.7)' : 'rgba(150,160,174,0.75)', Math.max(0.5, s / 80));
    const every = Math.max(1, Math.round(40 / (Lc * CMM / steps))), lampH = 9;
    for (let k = 0; k <= steps; k += every) for (const sd of sides) line(ctx, P(us[k], hw * sd, 0), P(us[k], hw * sd, lampH), N ? 'rgba(150,164,186,0.9)' : 'rgba(128,138,154,0.9)', 0.3);
  };
  // ---------- 等距几何辅助：任意凸多边形棱柱、棱锥、椭圆 ----------
  function fillPts(ctx, pts, col) {
    ctx.poly3(pts, col);
  }
  // 棱柱：底面多边形（世界坐标，任意方向），高度 h0→h1（世界单位）；可见侧面按远近排序并按朝向着色
  function prism(ctx, pj, pts, h0, h1, wall, top, opt) {
    opt = opt || {};
    const n = pts.length;
    let area = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const sgn = area > 0 ? 1 : -1;
    const faces = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const nx = sgn * ey, ny = -sgn * ex, nl = Math.hypot(nx, ny) || 1;
      const vx = nx / nl, vy = ny / nl;
      faces.push({ a: a, b: b, d: a[0] + a[1] + b[0] + b[1], f: 0.72 + 0.17 * Math.max(0, vx) - 0.04 * Math.max(0, vy) });
    }
    faces.sort(function (p, q) { return p.d - q.d; });
    for (const fc of faces) {
      const q = [pj(fc.a[0], fc.a[1], h0), pj(fc.b[0], fc.b[1], h0), pj(fc.b[0], fc.b[1], h1), pj(fc.a[0], fc.a[1], h1)];
      fillPts(ctx, q, U.rgb(wall));   // 三维由光照着色
      if (opt.lines) { opt.lines(fc, q); }
    }
    if (top) fillPts(ctx, pts.map(function (p) { return pj(p[0], p[1], h1); }), U.rgb(top));
    return faces;
  }
  // 棱锥 / 坡顶：多边形底边 h0 收向顶点 (cx,cy,h1)
  function pyramidN(ctx, pj, pts, cx, cy, h0, h1, col) {
    const n = pts.length, tip = pj(cx, cy, h1);
    const faces = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const mx = (a[0] + b[0]) / 2 - cx, my = (a[1] + b[1]) / 2 - cy;
      faces.push({ a: a, b: b, d: mx + my, f: 0.78 + 0.16 * (mx > 0 ? 1 : 0) + 0.08 * (my > 0 ? -1 : 0) });
    }
    faces.sort(function (p, q) { return p.d - q.d; });
    for (const fc of faces) fillPts(ctx, [pj(fc.a[0], fc.a[1], h0), pj(fc.b[0], fc.b[1], h0), tip], U.rgb(col));
  }

  // ---------------- 城市风貌（v2.0）：建筑年代与地区风格 ----------------
  // 普通建筑程序生成：按「建成年代」（只用于外观，见 bldVintage）分为传统低层、战前砖石、混凝土板楼、面砖塔楼与玻璃幕墙；
  // 传统低层按地区区分（内地灰砖坡顶、香港唐楼、台北街屋、东京木造坡顶）。商业区按年代出现招牌与霓虹。外观按 5 年一档更新。
  // 配色保持原有浅色、克制的「云雾淡彩」风格：年代与地区只体现在形体（坡顶、窗带、竖条）和极轻的色调差异上
  const STYLE_PAL = {
    old: { cn: [[226, 229, 233], [219, 223, 229], [231, 232, 234]], hk: [[236, 234, 228], [228, 235, 233], [236, 231, 230], [229, 231, 238]], jp: [[234, 231, 225], [227, 226, 222], [237, 234, 228]], tw: [[229, 232, 236], [222, 227, 233], [232, 232, 231]],
      eu: [[238, 232, 218], [233, 227, 212], [240, 236, 224]] },   // 巴黎：奥斯曼式奶油色石材立面
    roof: { cn: [184, 194, 208], hk: null, jp: [176, 187, 202], tw: null, eu: [170, 178, 190] },   // 巴黎为锌板芒萨尔屋顶
    masonry: [[233, 229, 220], [227, 224, 216], [236, 233, 226]],
    slab: [[232, 235, 239], [226, 231, 237], [236, 238, 240], [222, 228, 236]],
    tile: [[236, 240, 245], [228, 235, 243], [240, 242, 245]],
  };
  const ROOF_MAX = { eu: 30 };          // 坡屋顶 / 芒萨尔屋顶的最高楼高（米，未列出的地区为 20）
  const REGION_KEY = { '中国内地': 'cn', '中国香港': 'hk', '中国澳门': 'hk', '中国台湾': 'tw', '日本': 'jp', '韩国': 'cn', '法国': 'eu', '英国': 'eu', '新加坡': 'hk', '美国': 'eu', '澳大利亚': 'eu', '埃及': 'hk', '巴西': 'hk', '土耳其': 'eu', '意大利': 'eu', '加拿大': 'eu', '瑞典': 'eu', '德国': 'eu' };   // 开罗与圣保罗（v3.0）：平屋顶的砖混楼房与高层公寓，按香港的平屋顶配色
  const roofFor = function (rk, st, mh) { return st === 'old' && mh <= (ROOF_MAX[rk] || 20) ? STYLE_PAL.roof[rk] : null; };
  function nightCol(c) { return [c[0] * 0.24 + 8, c[1] * 0.26 + 12, c[2] * 0.28 + 24]; }   // 与原夜景楼宇同一深度
  function softBuildingColor(c, night) {
    const grey = c[0] * 0.25 + c[1] * 0.55 + c[2] * 0.2;
    const target = night ? [grey * 0.88, grey * 0.94, grey] : [232, 237, 241];
    return U.mixc(c, target, night ? 0.38 : 0.48);
  }
  Renderer.prototype.regionKey = function () { const m = CM.curMap ? CM.curMap() : null; return (m && REGION_KEY[m.region]) || 'cn'; };
  // 建筑年代（只用于外观，不影响模拟）：开局前已是城区的街区分散在开局前约 6–50 年；之后城市化的街区按城市化年份；
  // 较高的建筑只会出现在允许该高度的年代之后；建成 30 年以上的建筑逐步翻新（外观换新、高度不变）。
  Renderer.prototype.bldVintage = function (c, k, h) {
    const city = this.game.city, y0 = CFG.START.y, Y = this.styleYear || y0, uy = city.urbanYear[c];
    let v = uy > y0 ? uy + 3 * U.hash2(c, k, 17) : y0 - 6 - 44 * U.hash2(c, k, 17);
    const minY = h > 100 ? 2003 : h > 60 ? 1992 : h > 32 ? 1972 : -1e9;
    if (v < minY) v = minY + 8 * U.hash2(c, k, 18);
    const age = Y - v;
    // 巴黎：1940 年以前的低层石材建筑整体保护，只翻新不改变风格
    const keep = (this._rk || (this._rk = this.regionKey())) === 'eu' && v < 1940 && h <= 30;
    if (!keep && age > 30 && U.hash2(c, k, 19) < (age - 30) / 50) v = Y - 25 * U.hash2(c, k, 20);
    return Math.min(v, Y);
  };
  Renderer.prototype.bldStyle = function (c, k, h) {
    const v = this.bldVintage(c, k, h);
    if (v < 1960) return h <= ((this._rk || (this._rk = this.regionKey())) === 'eu' ? 30 : 24) ? 'old' : 'masonry';
    if (v < 1990) return 'slab';
    if (v < 2005) return 'tile';
    return 'glass';
  };
  // 平面图（2D）中的建筑颜色：与三维建筑共用风格，坡屋顶建筑显示屋面颜色
  Renderer.prototype.bldTopColor = function (c, k, b) {
    if (b.roof) return TH.night ? nightCol(b.roof) : b.roof;
    if (b[11]) {
      const top = b[11] <= 2 ? [216, 174, 114] : b[11] < 8 ? [181, 186, 188] : [212, 195, 151];
      return TH.night ? nightCol(top) : top;
    }
    if (b[7]) { const t = TOD_TOP[b[7]] || TOD_TOP.todt; return TH.night ? nightCol(t) : t; }   // 站城一体（v3.3）
    const st = b[10] ? 'old' : this.bldStyle(c, k, b[4]), rk = this._rk || (this._rk = this.regionKey());
    if (st === 'glass') { const pal = PAL[b[5]] || PAL[0]; return pal[Math.floor(U.hash2(c, k, 4) * pal.length)]; }
    let col; const rf = roofFor(rk, st, b[4]);
    if (rf) col = U.mixc(rf, [226, 231, 237], 0.35);
    else { const P = st === 'old' ? (STYLE_PAL.old[rk] || STYLE_PAL.old.cn) : STYLE_PAL[st]; col = P[Math.floor(U.hash2(c, k, 4) * P.length)]; }
    return softBuildingColor(TH.night ? nightCol(col) : col, TH.night);
  };
  // 截锥（两环之间的侧面 + 顶面），用于层檐、穹顶与塔身收分
  function frustumRings(ctx, pj, b, t, h0, h1, col, cx, cy, noTop) {
    const n = b.length, faces = [];
    let rmax = 0; for (const p of b) rmax = Math.max(rmax, Math.hypot(p[0] - cx, p[1] - cy));
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; const mx = (b[i][0] + b[j][0]) / 2 - cx, my = (b[i][1] + b[j][1]) / 2 - cy; faces.push({ i: i, j: j, d: mx + my, f: 0.74 + 0.2 * U.clamp((mx - my * 0.3) / (rmax || 1), 0, 1) }); }
    faces.sort(function (p, q) { return p.d - q.d; });
    for (const fc of faces) fillPts(ctx, [pj(b[fc.i][0], b[fc.i][1], h0), pj(b[fc.j][0], b[fc.j][1], h0), pj(t[fc.j][0], t[fc.j][1], h1), pj(t[fc.i][0], t[fc.i][1], h1)], U.rgb(col));
    if (!noTop) fillPts(ctx, t.map(function (p) { return pj(p[0], p[1], h1); }), U.rgb(U.shade(col, 1.06)));
  }

  // ---------------- 三维录制（v2.2）：把程序造型录制为三维网格 ----------------
  // pj3 返回 [id, id]（点表编号），录制上下文据此找回三维坐标；面（fill）三角化，线（stroke）变成线段或细长方柱，
  // 圆点（arc）变成小八面体（灯光层里是发光点）。对编号做过加减的坐标（屏幕空间的小修饰）找不到对应点，直接略过
  function Rec3(pts3, s) {
    this.P = pts3; this.s = s; this.unlit = false;
    this.pos = []; this.col = []; this.idx = []; this.lpos = []; this.lcol = [];
    this.upos = []; this.ucol = []; this.uidx = []; this.ppos = []; this.pcol = []; this.psum = 0;
    this.wpos = []; this.wcol = []; this.widx = []; this.flatN = 0;
    this.fillStyle = '#000'; this.strokeStyle = '#000'; this.lineWidth = 1; this.globalAlpha = 1;
    this.path = []; this.cur = null; this.dots = [];
  }
  const NOOP = function () {};
  Rec3.prototype.save = Rec3.prototype.restore = Rec3.prototype.setLineDash = Rec3.prototype.clip = Rec3.prototype.fillText = Rec3.prototype.strokeText = NOOP;
  Rec3.prototype.fillRect = Rec3.prototype.strokeRect = Rec3.prototype.drawImage = Rec3.prototype.translate = Rec3.prototype.rotate = Rec3.prototype.scale = Rec3.prototype.setTransform = NOOP;
  Rec3.prototype.measureText = function () { return { width: 0 }; };
  Rec3.prototype.createLinearGradient = Rec3.prototype.createRadialGradient = function () { const g = { c: null, addColorStop: function (o, c) { if (g.c == null) g.c = c; } }; return g; };
  Rec3.prototype.pt = function (v) { return Number.isInteger(v) && v > 0 && v * 3 <= this.P.length ? v - 1 : -1; };
  Rec3.prototype.beginPath = function () { this.path = []; this.cur = null; this.dots = []; };
  Rec3.prototype.moveTo = function (x) { this.cur = [this.pt(x)]; this.path.push(this.cur); };
  Rec3.prototype.lineTo = function (x) { if (!this.cur) { this.moveTo(x); return; } this.cur.push(this.pt(x)); };
  Rec3.prototype.quadraticCurveTo = function (cx, cy, x) { this.lineTo(x); };
  Rec3.prototype.closePath = function () { if (this.cur && this.cur.length) this.cur.closed = true; };
  Rec3.prototype.rect = NOOP;
  Rec3.prototype.arc = Rec3.prototype.ellipse = function (x, y, r) { const i = this.pt(x); if (i >= 0) this.dots.push([i, Math.abs(r) / this.s]); };
  // 颜色：#rrggbb / rgb() / rgba() / 渐变（取第一个色标）→ [r, g, b, a]
  function col3(c) {
    if (c && typeof c === 'object') c = c.c || '#888';
    if (typeof c !== 'string') return [136, 136, 136, 1];
    if (c[0] === '#') { const h = c.length === 4 ? c.replace(/#(.)(.)(.)/, '#$1$1$2$2$3$3') : c; return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16), 1]; }
    const m = c.match(/[\d.]+/g); if (!m) return [136, 136, 136, 1];
    return [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1];
  }
  Rec3.prototype.addPoly = function (ids, c, unlit) {
    const P = this.P, pos = unlit ? this.upos : this.pos, col = unlit ? this.ucol : this.col, idx = unlit ? this.uidx : this.idx, base = pos.length / 3;
    // 贴地的面（全部顶点高度为 0：球场草坪与跑道、广场、桥下水面等）按绘制顺序逐层略微抬高，盖在地面图之上、彼此也不闪烁
    let flat = true; for (const i of ids) if (Math.abs(P[i * 3 + 1]) > 1e-7) { flat = false; break; }
    // 场地基座高于贴地的地下线路符号；桥下补水面则贴地，不能挡住河面上的线路。
    const dy = flat ? (unlit ? 0.0002 : 0.0065 + 0.0001 * Math.min(20, this.flatN++)) : 0;
    for (const i of ids) { pos.push(P[i * 3], P[i * 3 + 1] + dy, P[i * 3 + 2]); col.push(c[0], c[1], c[2]); }
    for (let k = 1; k + 1 < ids.length; k++) idx.push(base, base + k, base + k + 1);
  };
  // 树（地标场地内的林木）：直接写入三维坐标
  Rec3.prototype.tree3 = function (x, z, r, T, conifer, rot, trunk) {
    const pos = this.pos, col = this.col, idx = this.idx;
    tree3(function (a, b, d, ca, cb, cd) {
      const base = pos.length / 3; cb = cb || ca; cd = cd || ca;
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]); col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cd[0], cd[1], cd[2]); idx.push(base, base + 1, base + 2);
    }, x, z, 0, r, T, conifer, rot, trunk);
  };
  // 夜间亮窗：不受光照的暖色小方块（贴在立面上，夜里显示）
  Rec3.prototype.winQuad = function (ids, c) {
    if (ids.some(function (i) { return i < 0; })) return;
    const P = this.P, base = this.wpos.length / 3;
    for (const i of ids) { this.wpos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); this.wcol.push(c[0], c[1], c[2]); }
    this.widx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  Rec3.prototype.poly3 = function (pts, style) {
    const ids = []; for (const p of pts) { const i = this.pt(p[0]); if (i < 0) return; ids.push(i); }
    const c = col3(style), a = c[3] * this.globalAlpha;
    if (ids.length < 3 || a < 0.2) return;
    this.addPoly(ids, c, this.unlit);
  };
  Rec3.prototype.fill = function (rule) {
    const c = col3(this.fillStyle), a = c[3] * this.globalAlpha;
    if (a < 0.2) return;
    const ok = function (sp) { return sp.length >= 3 && sp.every(function (i) { return i >= 0; }); };
    // 奇偶规则的环（如体育场看台：外圈与内圈）：两圈对应顶点之间连成环带，中间留空
    if (rule === 'evenodd' && this.path.length === 2 && ok(this.path[0]) && ok(this.path[1]) && this.path[0].length === this.path[1].length) {
      const A = this.path[0], B = this.path[1], n = A.length, P = this.P;
      const d2 = function (i, j) { const dx = P[i * 3] - P[j * 3], dy = P[i * 3 + 1] - P[j * 3 + 1], dz = P[i * 3 + 2] - P[j * 3 + 2]; return dx * dx + dy * dy + dz * dz; };
      let best = Infinity, bo = 0, bd = 1;
      for (const dir of [1, -1]) for (let o = 0; o < n; o++) { let sum = 0; for (let k = 0; k < n && sum < best; k++) sum += d2(A[k], B[((o + dir * k) % n + n) % n]); if (sum < best) { best = sum; bo = o; bd = dir; } }
      const m = function (k) { return B[((bo + bd * k) % n + n) % n]; };
      for (let k = 0; k < n; k++) { const k2 = (k + 1) % n; this.addPoly([A[k], A[k2], m(k2), m(k)], c, this.unlit); }
    } else for (const sp of this.path) { if (ok(sp)) this.addPoly(sp, c, this.unlit); }
    if (a < 0.5) this.dots = [];   // 半透明投影装饰不生成实心几何点
    for (const d of this.dots) this.dot3(d[0], d[1], c);
    this.dots = [];
  };
  // 圆点：小八面体
  Rec3.prototype.dot3 = function (i, r, c) {
    const P = this.P, x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], pos = this.pos, col = this.col, idx = this.idx, b = pos.length / 3;
    r = Math.max(0.004, Math.min(r, 0.2));
    pos.push(x, y + r, z, x + r, y, z, x, y, z + r, x - r, y, z, x, y, z - r, x, y - r, z);
    for (let k = 0; k < 6; k++) col.push(c[0], c[1], c[2]);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 3, b + 4, b, b + 4, b + 1, b + 5, b + 2, b + 1, b + 5, b + 3, b + 2, b + 5, b + 4, b + 3, b + 5, b + 1, b + 4);
  };
  // 线：细线为线段；粗线（约 3 m 以上）为方柱，任何角度看都有厚度
  Rec3.prototype.stroke = function () {
    const c = col3(this.strokeStyle), a = c[3] * this.globalAlpha, P = this.P, w = this.lineWidth / this.s;
    if (a < 0.15) return;
    for (const sp of this.path) {
      const seq = sp.closed ? sp.concat([sp[0]]) : sp;
      for (let k = 0; k + 1 < seq.length; k++) {
        const i = seq[k], j = seq[k + 1]; if (i < 0 || j < 0) continue;
        if (this.meshLines || w >= 0.012) this.bar(i, j, w, c);
        else { this.lpos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], P[j * 3], P[j * 3 + 1], P[j * 3 + 2]); this.lcol.push(c[0], c[1], c[2], c[0], c[1], c[2]); }
      }
    }
  };
  Rec3.prototype.bar = function (i, j, w, c) {
    const P = this.P, ax = P[i * 3], ay = P[i * 3 + 1], az = P[i * 3 + 2], bx = P[j * 3], by = P[j * 3 + 1], bz = P[j * 3 + 2];
    let dx = bx - ax, dy = by - ay, dz = bz - az; const L = Math.hypot(dx, dy, dz); if (L < 1e-6) return;
    dx /= L; dy /= L; dz /= L;
    // 两个与线段垂直的方向
    let ux = -dz, uy = 0, uz = dx; let ul = Math.hypot(ux, uz); if (ul < 1e-4) { ux = 1; uz = 0; ul = 1; }
    ux /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux, h = Math.min(w, 0.08) / 2;
    const pos = this.pos, col = this.col, idx = this.idx, b = pos.length / 3;
    for (const e of [[ax, ay, az], [bx, by, bz]]) for (const s of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) pos.push(e[0] + (ux * s[0] + vx * s[1]) * h, e[1] + (uy * s[0] + vy * s[1]) * h, e[2] + (uz * s[0] + vz * s[1]) * h);
    for (let k = 0; k < 8; k++) col.push(c[0], c[1], c[2]);
    for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4; idx.push(b + k, b + k2, b + 4 + k2, b + k, b + 4 + k2, b + 4 + k); }
  };
  // 灯光层的录制：面 → 亮面，线 → 发光线，圆点 → 发光点
  function RecGlow(pts3, s) { Rec3.call(this, pts3, s); }
  RecGlow.prototype = Object.create(Rec3.prototype);
  RecGlow.prototype.fill = function () {
    const c = col3(this.fillStyle), a = c[3] * this.globalAlpha;
    const k = Math.min(1, a);
    for (const sp of this.path) { if (sp.length >= 3 && sp.every(function (i) { return i >= 0; })) this.addPoly(sp, [c[0] * k, c[1] * k, c[2] * k], false); }
    const P = this.P;
    for (const d of this.dots) { this.ppos.push(P[d[0] * 3], P[d[0] * 3 + 1], P[d[0] * 3 + 2]); this.pcol.push(c[0] * k, c[1] * k, c[2] * k); this.psum += d[1]; }
    this.dots = [];
  };
  RecGlow.prototype.stroke = function () {
    const c = col3(this.strokeStyle), k = Math.min(1, c[3] * this.globalAlpha), P = this.P;
    for (const sp of this.path) {
      const seq = sp.closed ? sp.concat([sp[0]]) : sp;
      for (let q = 0; q + 1 < seq.length; q++) { const i = seq[q], j = seq[q + 1]; if (i < 0 || j < 0) continue; this.lpos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], P[j * 3], P[j * 3 + 1], P[j * 3 + 2]); this.lcol.push(c[0] * k, c[1] * k, c[2] * k, c[0] * k, c[1] * k, c[2] * k); }
    }
  };
  RecGlow.prototype.poly3 = function (pts, style) {
    const ids = []; for (const p of pts) { const i = this.pt(p[0]); if (i < 0) return; ids.push(i); }
    const c = col3(style), k = Math.min(1, c[3] * this.globalAlpha);
    if (ids.length >= 3) this.addPoly(ids, [c[0] * k, c[1] * k, c[2] * k], false);
  };
  // 录制结果 → 类型化数组（交给 view3d.js 建网格）
  function pack3(r) {
    const n = r.pos.length / 3;
    return { pos: new Float32Array(r.pos), col: new Uint8Array(r.col), idx: n > 65535 ? new Uint32Array(r.idx) : new Uint16Array(r.idx),
      lpos: new Float32Array(r.lpos), lcol: new Uint8Array(r.lcol), upos: new Float32Array(r.upos), ucol: new Uint8Array(r.ucol), uidx: new Uint32Array(r.uidx),
      ppos: new Float32Array(r.ppos), pcol: new Uint8Array(r.pcol), psize: r.ppos.length ? Math.max(0.02, r.psum / (r.ppos.length / 3) * 2.6) : 0,
      wpos: new Float32Array(r.wpos || []), wcol: new Uint8Array(r.wcol || []), widx: new Uint32Array(r.widx || []) };
  }
  const S3 = 32;   // 录制时的「像素 / 格」，用于换算原代码里以像素计的线宽与圆点半径
  Renderer.prototype.model3dRun = function (draw, night) {
    const pts = [], pj = function (x, y, h) { pts.push(x, h, y); const id = pts.length / 3; return [id, id]; };
    const R1 = new Rec3(pts, S3), Lg = night ? new RecGlow(pts, S3) : null;
    try { draw(R1, pj, Lg); } catch (err) { console.error(err); }
    const out = pack3(R1);
    if (R1.deck) out.deck = R1.deck;
    if (Lg) out.glow = pack3(Lg);
    let top = 0; for (let i = 1; i < pts.length; i += 3) if (pts[i] > top) top = pts[i];
    out.top = top;
    return out;
  };
  Renderer.prototype.model3dLandmark = function (k, night) {
    const lm = D.landmarks[k], self = this;
    const out = this.model3dRun(function (ctx, pj) { self.landmarkGeometry(ctx, pj, lm, S3, null); }, night);
    out.cx = lm.x; out.cy = lm.y; out.halfW = lm.w / 2 / CFG.CELL_M * 0.45;
    const fc = night ? floodColor(lm) : null;
    if (fc) { out.flood = fc[0]; out.floodA = fc[1]; out.breath = lm.kind === 'tvtower' || lm.kind === 'lattice'; out.sparkle = lm.name === '埃菲尔铁塔'; }
    return out;
  };
  Renderer.prototype.model3dExtra = function (it, night) {
    const self = this;
    const out = this.model3dRun(function (ctx, pj, Lg) { if (it.lm) self.landmarkGeometry(ctx, pj, it.lm, S3, Lg); else if (it.wall) self.wallGeometry(ctx, pj, it); else self.bridgeGeometry(ctx, pj, it, S3); }, night);
    out.cx = it.x; out.cy = it.y;
    return out;
  };

  // 地标精细模型：局部坐标为米（u 向东、v 向南，绕场地中心旋转 rot 度），高度为米
  Renderer.prototype.landmarkGeometry = function (ctx, pj, lm, s, L) {
    const N = TH.night, CMM = CFG.CELL_M, kind = lm.kind, detail = true;
    const ang = (lm.rot || 0) * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang);
    const T = function (u, v) { return [lm.x + (u * ca - v * sa) / CMM, lm.y + (u * sa + v * ca) / CMM]; };
    // 巴黎的纪念建筑（拱门、穹顶、宫殿、圣母院）按真实高度比例绘制，与统一限高的街区相称
    const tall = kind === 'tvtower' || kind === 'skyscraper' || kind === 'lattice' || kind === 'arch' || kind === 'dome' || kind === 'palace' || lm.style === 'notredame' || lm.real;
    const E =EX * (tall ? 1 : 1.6);
    const hw = lm.w / 2, hd = lm.d / 2;
    const Rc = function (u0, v0, u1, v1) { return [T(u0, v0), T(u1, v0), T(u1, v1), T(u0, v1)]; };
    const NG = function (cu, cv, r, n, rot, rv) { const o = []; for (let k = 0; k < n; k++) { const t = k / n * Math.PI * 2 + (rot || 0); o.push(T(cu + Math.cos(t) * r, cv + Math.sin(t) * (rv == null ? r : rv))); } return o; };
    const box = function (u0, v0, u1, v1, h0, h1, wall, top, opt) { return prism(ctx, pj, Rc(u0, v0, u1, v1), h0 * E, h1 * E, wall, top === undefined ? U.shade(wall, 1.08) : top, opt); };
    const poly = function (pts, h0, h1, wall, top, opt) { return prism(ctx, pj, pts, h0 * E, h1 * E, wall, top === undefined ? U.shade(wall, 1.06) : top, opt); };
    const cyl = function (cu, cv, r, n, h0, h1, wall, top, rot, rv) { return poly(NG(cu, cv, r, n, rot, rv), h0, h1, wall, top); };
    const hip = function (u0, v0, u1, v1, h0, h1, col) { const c = T((u0 + u1) / 2, (v0 + v1) / 2); pyramidN(ctx, pj, Rc(u0, v0, u1, v1), c[0], c[1], h0 * E, h1 * E, col); };
    const cone = function (cu, cv, r, n, h0, h1, col, rot) { const c = T(cu, cv); pyramidN(ctx, pj, NG(cu, cv, r, n, rot), c[0], c[1], h0 * E, h1 * E, col); };
    const eaveN = function (cu, cv, r0, r1, n, h0, h1, col, rot) { const c = T(cu, cv); frustumRings(ctx, pj, NG(cu, cv, r0, n, rot), NG(cu, cv, r1, n, rot), h0 * E, h1 * E, col, c[0], c[1]); };
    const mansardRoofL = function (u0, v0, u1, v1, h0, h1, col) { const m = Math.min(u1 - u0, v1 - v0) * 0.18, c = T((u0 + u1) / 2, (v0 + v1) / 2); frustumRings(ctx, pj, Rc(u0, v0, u1, v1), Rc(u0 + m, v0 + m, u1 - m, v1 - m), h0 * E, h1 * E, col, c[0], c[1]); };
    const eaveR = function (u0, v0, u1, v1, over, h0, h1, col) { const c = T((u0 + u1) / 2, (v0 + v1) / 2); frustumRings(ctx, pj, Rc(u0 - over, v0 - over, u1 + over, v1 + over), Rc(u0 + over * 0.3, v0 + over * 0.3, u1 - over * 0.3, v1 - over * 0.3), h0 * E, h1 * E, col, c[0], c[1]); };
    // 两坡顶：沿 u 方向的屋脊
    const gable = function (u0, v0, u1, v1, h0, h1, col, ridge) {
      const vm = (v0 + v1) / 2, A = T(u0, vm), B = T(u1, vm);
      const RA = pj(A[0], A[1], h1 * E), RB = pj(B[0], B[1], h1 * E);
      const p = function (u, v) { const w = T(u, v); return pj(w[0], w[1], h0 * E); };
      fillPts(ctx, [p(u0, v0), p(u1, v0), RB, RA], U.rgb(U.shade(col, 0.78)));
      fillPts(ctx, [p(u0, v1), p(u1, v1), RB, RA], U.rgb(col));
      if (ridge && s >= 16) { ctx.strokeStyle = ridge; ctx.lineWidth = Math.max(1, s / 30); ctx.beginPath(); ctx.moveTo(RA[0], RA[1]); ctx.lineTo(RB[0], RB[1]); ctx.stroke(); }
    };
    const line = function (u0, v0, h0, u1, v1, h1, col, w) { const a = T(u0, v0), b = T(u1, v1), A = pj(a[0], a[1], h0 * E), B = pj(b[0], b[1], h1 * E); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke(); };
    const dot = function (u, v, h, r, col) { const a = T(u, v), A = pj(a[0], a[1], h * E); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(A[0], A[1], r, 0, Math.PI * 2); ctx.fill(); };
    // 夜间灯光层（附加模型的车站、机场）：灯具画在 L 上，单独录制灯具几何；白天 L 为空
    const glowLine = function (u0, v0, h0, u1, v1, h1, col, w) { if (!L) return; const a = T(u0, v0), b = T(u1, v1), A = pj(a[0], a[1], h0 * E), B = pj(b[0], b[1], h1 * E); L.strokeStyle = col; L.lineWidth = w; L.beginPath(); L.moveTo(A[0], A[1]); L.lineTo(B[0], B[1]); L.stroke(); };
    const glowDot = function (u, v, h, r, col) { if (!L) return; const a = T(u, v), A = pj(a[0], a[1], h * E); L.fillStyle = col; L.beginPath(); L.arc(A[0], A[1], r, 0, Math.PI * 2); L.fill(); };
    const glowFace = function (u0, v0, u1, v1, h0, h1, col) { if (!L) return; const a = T(u0, v0), b = T(u1, v1); fillPts(L, [pj(a[0], a[1], h0 * E), pj(b[0], b[1], h0 * E), pj(b[0], b[1], h1 * E), pj(a[0], a[1], h1 * E)], col); };
    // 夜间亮窗：立面 (u0,v0)-(u1,v1)，高度 h0-h1（米）
    const lit = function (u0, v0, u1, v1, h0, h1, rows, cols) {
      if (!N || s < 16) return;
      const len = Math.hypot(u1 - u0, v1 - v0) || 1, du = (u1 - u0) / len, dv = (v1 - v0) / len, ww = Math.min(6, len / cols * 0.42) / 2, wh = (h1 - h0) / rows * 0.24;
      for (let rr = 0; rr < rows; rr++) for (let q = 0; q < cols; q++) {
        if (U.hash2(rr * 31 + q, Math.round(u0 + v0 * 7), 29) > 0.72) continue;
        const t = (q + 0.5) / cols, uc = u0 + (u1 - u0) * t, vc = v0 + (v1 - v0) * t, hh = h0 + (h1 - h0) * (rr + 0.5) / rows;
        const a = T(uc - du * ww, vc - dv * ww), b = T(uc + du * ww, vc + dv * ww);
        ctx.winQuad([pj(a[0], a[1], (hh - wh) * E)[0] - 1, pj(b[0], b[1], (hh - wh) * E)[0] - 1, pj(b[0], b[1], (hh + wh) * E)[0] - 1, pj(a[0], a[1], (hh + wh) * E)[0] - 1], [255, 214, 140]);
      }
    };
    // 场地内的树
    const trees = function (n, seed, avoid) {
      const T0 = TH.tree[0], list = [];
      for (let k = 0; k < n; k++) {
        const u = (U.hash2(k, seed, 3) - 0.5) * lm.w * 0.92, v = (U.hash2(k, seed, 4) - 0.5) * lm.d * 0.92;
        if (!avoid || !avoid(u, v)) list.push([u, v]);
      }
      list.sort(function (a, b) { const A = T(a[0], a[1]), B = T(b[0], b[1]); return (A[0] + A[1]) - (B[0] + B[1]); });
      const trunk = col3(TH.trunk);
      for (const t of list) { const w = T(t[0], t[1]), h = U.hash2(Math.round(t[0]), Math.round(t[1]), 7); ctx.tree3(w[0], w[1], 0.045 + 0.02 * h, U.shade(T0, 0.88 + h * 0.24), h < 0.15, h * 9, trunk); }
    };
    const glass = N ? [70, 96, 130] : [176, 205, 228], white = N ? [120, 126, 140] : [242, 242, 238], stone = N ? [112, 108, 104] : [214, 206, 192];
    // 由远及近绘制若干部件：parts 为 [u, v, fn]，按观察方向（世界 (1,1)）上的深度排序
    const depth = function (u, v) { return (u * ca - v * sa) + (u * sa + v * ca); };
    const ordered = function (parts) { parts.sort(function (a, b) { return depth(a[0], a[1]) - depth(b[0], b[1]); }); for (const p of parts) p[2](); };
    let campusFront = null;
    switch (kind) {
      case 'themepark': { // 主题乐园（v2.2，简化示意）：迪士尼为城堡与园内街道，海洋公园为观光塔、海洋馆穹顶与登山缆车
        const water = N ? [46, 74, 96] : [150, 200, 226], pink = N ? [150, 120, 140] : [246, 222, 232], blue = N ? [58, 82, 150] : [86, 128, 206], gold = N ? '#ffe08a' : '#d2a33a';
        if (lm.style === 'castle') {
          const sh = lm.id === 'sh_disney';   // 上海迪士尼：城堡居中，湖面在西侧（宝藏湾），东侧为创极速光轮的玻璃顶棚
          if (detail) trees(70, 31, function (u, v) { return Math.hypot(u, v + hd * (sh ? 0.04 : 0.2)) < 110 || Math.abs(u) < 18; });
          if (sh) { box(-hw * 0.74, -hd * 0.02, -hw * 0.38, hd * 0.42, 0, 0.6, water, water); box(hw * 0.4, -hd * 0.06, hw * 0.72, hd * 0.2, 0, 15, N ? [70, 90, 110] : [176, 206, 224], null); }
          else box(hw * 0.12, hd * 0.0, hw * 0.72, hd * 0.5, 0, 0.6, water, water);                       // 园内湖
          // 大街两侧的彩色小楼
          for (let k = 0; k < 6; k++) for (const sd of [-1, 1]) {
            const v0 = hd * 0.15 + k * 30, cols = [[236, 196, 150], [214, 120, 110], [150, 190, 220], [240, 220, 140]], c = cols[(k + (sd > 0 ? 1 : 0)) % 4];
            box(sd * 18, v0, sd * 38, v0 + 24, 0, 9, N ? U.shade(c, 0.5) : c, null); gable(sd > 0 ? 18 : -38, v0 - 1, sd > 0 ? 38 : -18, v0 + 25, 9, 13, N ? [90, 70, 70] : [170, 92, 80]);
          }
          // 城堡：主体、四角圆塔与蓝色尖顶，中央高塔与金色尖端
          const cv = sh ? -hd * 0.04 : -hd * 0.2;
          box(-30, cv - 22, 30, cv + 22, 0, 16, pink, null);
          for (const a of [-1, 1]) for (const b of [-1, 1]) { cyl(a * 30, cv + b * 22, 7, 10, 0, 26, pink, null); cone(a * 30, cv + b * 22, 8.5, 10, 26, 40, blue); }
          cyl(0, cv, 12, 12, 16, 38, pink, null); cone(0, cv, 14, 12, 38, 60, blue);
          for (const a of [-1, 1]) { cyl(a * 13, cv - 8, 5, 8, 16, 46, pink, null); cone(a * 13, cv - 8, 6, 8, 46, 58, blue); }
          line(0, cv, 60, 0, cv, 68, gold, Math.max(1.5, s / 22));
          glowDot(0, cv, 50, 3, 'rgba(255,214,140,0.9)');
          // 园内游乐设施：几座彩色帐篷顶
          for (const p of [[-hw * 0.55, -hd * 0.45, [226, 90, 80]], [-hw * 0.6, hd * 0.35, [90, 170, 120]], [hw * 0.55, -hd * 0.5, [240, 190, 70]]]) { cyl(p[0], p[1], 16, 12, 0, 8, N ? [100, 100, 110] : [236, 236, 236], null); cone(p[0], p[1], 19, 12, 8, 22, N ? U.shade(p[2], 0.55) : p[2]); }
        } else {
          if (detail) trees(40, 37, function (u, v) { return u > -hw * 0.1 && Math.abs(v) < hd * 0.5; });
          box(-hw * 0.65, -hd * 0.25, -hw * 0.05, hd * 0.45, 0, 0.6, water, water);                  // 园内湖与海洋池
          // 海洋馆：圆形场馆与玻璃穹顶
          cyl(hw * 0.4, 0, 34, 16, 0, 12, N ? [80, 96, 116] : [220, 228, 236], null); cone(hw * 0.4, 0, 30, 16, 12, 26, N ? [60, 100, 140] : [150, 200, 230]);
          // 观光塔（约 72 m）：塔柱与环形观景舱
          const tu = -hw * 0.6, tv = -hd * 0.55;
          cyl(tu, tv, 3.2, 10, 0, 72, N ? [150, 150, 160] : [236, 236, 240], null);
          cyl(tu, tv, 9, 14, 58, 64, N ? [160, 90, 90] : [226, 92, 72], N ? [180, 110, 110] : [240, 120, 100]);
          glowDot(tu, tv, 72, 3, 'rgba(255,120,90,0.9)');
          // 登山缆车：塔架与缆索，通往南朗山上的园区
          for (let k = 0; k < 4; k++) { const u = hw * 0.15 + k * 45, v = hd * 0.2 + k * 35, h = 18 + k * 20; box(u - 2, v - 2, u + 2, v + 2, 0, h, N ? [120, 120, 130] : [190, 190, 196], null); if (k) line(u - 45, v - 35, h - 20, u, v, h, N ? '#9aa' : '#666a72', Math.max(1, s / 40)); }
          // 园内的几座游乐设施
          for (const p of [[hw * 0.05, -hd * 0.3, [240, 190, 70]], [-hw * 0.2, hd * 0.6, [90, 170, 220]]]) { cyl(p[0], p[1], 14, 12, 0, 7, N ? [100, 100, 110] : [236, 236, 236], null); cone(p[0], p[1], 16, 12, 7, 18, N ? U.shade(p[2], 0.55) : p[2]); }
        }
        break;
      }
      case 'hall': { // 中山纪念堂：八角形宝蓝琉璃瓦大屋顶、四面抱厦
        const wall = [238, 228, 206], blue = [40, 96, 170], gold = [222, 176, 64];
        if (detail) trees(26, 11, function (u, v) { return Math.abs(u) < 70 && Math.abs(v) < 70 || (Math.abs(u) < 16 && v > 0); });
        box(-46, -46, 46, 46, 0, 3, [210, 204, 190]);
        for (const d of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
          const pu = d[0] * 36, pv = d[1] * 36, w = 12;
          box(pu - w, pv - w, pu + w, pv + w, 3, 15, wall, null);
          hip(pu - w - 3, pv - w - 3, pu + w + 3, pv + w + 3, 15, 22, blue);
        }
        poly(NG(0, 0, 31, 8, Math.PI / 8), 3, 24, wall, null, { lines: function (fc, q) { if (s < 16) return; ctx.strokeStyle = 'rgba(176,48,40,0.85)'; ctx.lineWidth = Math.max(1, s / 40); ctx.beginPath(); for (let t = 0.2; t < 1; t += 0.3) { ctx.moveTo(q[0][0] + (q[1][0] - q[0][0]) * t, q[0][1] + (q[1][1] - q[0][1]) * t); ctx.lineTo(q[3][0] + (q[2][0] - q[3][0]) * t, q[3][1] + (q[2][1] - q[3][1]) * t); } ctx.stroke(); } });
        eaveN(0, 0, 42, 28, 8, 24, 29, blue, Math.PI / 8);
        cyl(0, 0, 23, 8, 29, 33, wall, null, Math.PI / 8);
        cone(0, 0, 31, 8, 33, 46, blue, Math.PI / 8);
        line(0, 0, 46, 0, 0, 52, U.rgb(gold), Math.max(1.5, s / 22));
        break;
      }
      case 'tower': { // 镇海楼：红砂岩台基、五层红墙绿瓦
        if (lm.style === 'yellowcrane') { // 黄鹤楼（1985 年重建，51 m）：台基上五层，朱红柱廊、层层黄色琉璃瓦飞檐，四面出抱厦，金色宝顶
          const red = [184, 66, 50], yel = N ? [214, 174, 72] : [236, 190, 62];
          box(-26, -26, 26, 26, 0, 4, N ? [104, 100, 96] : [206, 198, 182]);
          for (let k = 0; k < 5; k++) {
            const w = 15.5 - k * 1.7, h0 = 4 + k * 8.4;
            if (k < 3) { box(-w - 4, -w * 0.4, w + 4, w * 0.4, h0, h0 + 5.6, red, null); box(-w * 0.4, -w - 4, w * 0.4, w + 4, h0, h0 + 5.6, red, null); }
            box(-w, -w, w, w, h0, h0 + 5.6, red, null);
            lit(-w, w, w, w, h0 + 1, h0 + 5, 1, 4);
            eaveR(-w - (k < 3 ? 4 : 0), -w - (k < 3 ? 4 : 0), w + (k < 3 ? 4 : 0), w + (k < 3 ? 4 : 0), 3, h0 + 5.6, h0 + 8.4, yel);
          }
          hip(-7, -7, 7, 7, 46, 50, yel);
          line(0, 0, 50, 0, 0, 54, N ? '#ffe08a' : '#c9a03e', Math.max(1.5, s / 20));
          break;
        }
        const red = [176, 58, 46], green = [64, 112, 92];
        box(-18, -13, 18, 13, 0, 5, [160, 112, 96]);
        for (let k = 0; k < 5; k++) {
          const w = 15 - k * 1.1, d = 10.5 - k * 0.9, h0 = 5 + k * 4.6;
          box(-w, -d, w, d, h0, h0 + 3.6, red, null);
          lit(-w, d, w, d, h0, h0 + 3.6, 1, 4);
          eaveR(-w, -d, w, d, 2.6, h0 + 3.6, h0 + 4.6, green);
        }
        hip(-11, -7, 11, 7, 28, 32, green);
        break;
      }
      case 'pagoda': { // 六榕寺：岭南灰瓦殿宇 + 八角九层花塔（57 m）
        const body = [236, 210, 160], eaveC = [168, 64, 46], tile = [98, 100, 104], wallT = [196, 186, 170];
        if (detail) trees(10, 21, function (u, v) { return u > -20; });
        for (let k = 0; k < 2; k++) { const v0 = -30 + k * 34; box(-75, v0, -25, v0 + 18, 0, 7, wallT, null); gable(-77, v0 - 2, -23, v0 + 20, 7, 11, tile, '#3aa37a'); }
        const pu = 30, pv = 0;
        cyl(pu, pv, 11, 8, 0, 2, stone, null, Math.PI / 8);
        for (let k = 0; k < 9; k++) {
          const r = 8.5 - k * 0.45, h0 = 2 + k * 6;
          cyl(pu, pv, r, 8, h0, h0 + 5, body, null, Math.PI / 8);
          lit(pu - r, pv + r * 0.7, pu + r, pv + r * 0.7, h0 + 1, h0 + 4, 1, 3);
          eaveN(pu, pv, r + 2.6, r + 0.5, 8, h0 + 5, h0 + 6, eaveC, Math.PI / 8);
        }
        line(pu, pv, 56, pu, pv, 63, '#c9a03e', Math.max(1.5, s / 20));
        break;
      }
      case 'minaret': { // 怀圣寺光塔：圆柱形光塔（36 m）与礼拜殿
        box(-38, -18, 0, 16, 0, 9, white, null); gable(-40, -20, 2, 18, 9, 13, N ? [70, 80, 90] : [120, 140, 150]);
        cyl(22, 0, 4.5, 14, 0, 33, N ? [150, 146, 138] : [226, 222, 210]);
        cone(22, 0, 4.8, 14, 33, 38, N ? [140, 130, 110] : [200, 190, 160]);
        break;
      }
      case 'temple': case 'traditional': { // 光孝寺 / 五仙观：沿中轴的殿宇；陈家祠 / 农讲所：三路三进岭南祠堂
        const wall = kind === 'temple' ? [214, 172, 96] : [196, 186, 170];
        const tile = kind === 'temple' ? [150, 92, 50] : [96, 98, 102];
        const ridgeC = kind === 'temple' ? '#d9a33a' : '#3aa37a';
        if (kind === 'temple' && lm.w > 150) {
          if (detail) trees(30, 31, function (u, v) { return Math.abs(u) < 60; });
          for (let k = 0; k < 4; k++) { const v0 = -hd + 30 + k * (lm.d - 60) / 4, w = k === 2 ? 34 : 26; box(-w, v0, w, v0 + 22, 0, 9 + (k === 2 ? 4 : 0), wall, null); gable(-w - 3, v0 - 3, w + 3, v0 + 25, 9 + (k === 2 ? 4 : 0), 15 + (k === 2 ? 6 : 0), tile, ridgeC); }
        } else {
          const rows = lm.d > 100 ? 3 : 2, cols = lm.w > 120 ? 3 : 1;
          for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
            const v0 = -hd + 6 + r * (lm.d - 12) / rows, v1 = v0 + (lm.d - 12) / rows * 0.55;
            const u0 = -hw + 6 + q * (lm.w - 12) / cols, u1 = u0 + (lm.w - 12) / cols - 6;
            box(u0, v0, u1, v1, 0, 8, wall, null);
            gable(u0 - 2, v0 - 2, u1 + 2, v1 + 2, 8, 12, tile, ridgeC);
          }
        }
        break;
      }
      case 'church': { // 石室圣心大教堂：哥特式双尖塔（58 m）
        if (lm.style === 'notredame') { // 巴黎圣母院：西立面双塔（69 m，平顶）、中殿与耳堂、半圆形后殿、交叉部尖塔（96 m）
          const st = N ? [110, 104, 96] : [218, 208, 188], rf = N ? [70, 78, 90] : [126, 136, 148];
          ordered([
            [-57, 0, function () { box(-64, -20, -50, 20, 0, 45, st, null); lit(-64, 20, -50, 20, 6, 40, 3, 4); for (const dv of [-12.5, 12.5]) box(-64, dv - 7.5, -50, dv + 7.5, 45, 69, st, U.shade(st, 1.06)); }],
            [0, -18, function () { box(-6, -24, 6, -12, 0, 33, st, null); hip(-7, -25, 7, -11, 33, 40, rf); }],
            [-5, 0, function () { box(-50, -12, 40, 12, 0, 33, st, null); gable(-50, -13, 40, 13, 33, 43, rf); lit(-50, 12, 40, 12, 8, 28, 2, 10); line(0, 0, 43, 0, 0, 96, N ? '#c8c0b0' : '#5a6070', Math.max(1.4, s / 22)); cone(0, 0, 3.5, 8, 43, 70, rf); }],
            [0, 18, function () { box(-6, 12, 6, 24, 0, 33, st, null); hip(-7, 11, 7, 25, 33, 40, rf); }],
            [48, 0, function () { cyl(48, 0, 12, 12, 0, 30, st, null); cone(48, 0, 13, 12, 30, 40, rf); }],
          ]);
          break;
        }
        const st = N ? [96, 96, 98] : [158, 156, 150], dark = N ? [70, 70, 74] : [112, 110, 106];
        box(-48, -15, 20, 15, 0, 22, st, null);
        gable(-50, -16, 20, 16, 22, 31, dark);
        lit(-48, 15, 20, 15, 4, 18, 2, 8);
        for (const dv of [-11, 11]) { box(20, dv - 6, 32, dv + 6, 0, 34, st, null); cone(26, dv, 7.5, 4, 34, 58, dark, Math.PI / 4); }
        box(20, -5, 30, 5, 0, 24, st, U.shade(st, 1.1));
        dot(31, 0, 15, Math.max(1.5, s / 18), N ? 'rgba(255,200,120,0.9)' : 'rgba(90,110,150,0.85)');
        break;
      }
      case 'colonial': {
        if (lm.w > 500) { // 沙面：欧式别墅街区、林荫大道与白天鹅宾馆
          const wallC = [[236, 212, 156], [232, 220, 196], [214, 190, 160], [226, 200, 170]], roofC = [170, 86, 64];
          const rowsV = [-80, 50];
          for (let r = 0; r < 2; r++) {
            for (let k = 0; k < 9; k++) {
              const u0 = -hw + 40 + k * (lm.w - 140) / 9, v0 = rowsV[r], w = 52, d = 46;
              if (r === 1 && k === 0) continue;
              const col = wallC[(k + r) % 4], h = 10 + U.hash2(k, r, 5) * 9;
              box(u0, v0, u0 + w, v0 + d, 0, h, col, null);
              lit(u0, v0 + d, u0 + w, v0 + d, 2, h - 2, 2, 5);
              hip(u0 - 2, v0 - 2, u0 + w + 2, v0 + d + 2, h, h + 4, roofC);
            }
          }
          if (detail) trees(40, 41, function (u, v) { return !((v > -30 && v < 40) || v < -90 - 10 || v > 110); });
          // 白天鹅宾馆（1983）：岛西南角的白色板楼
          box(-hw + 10, 95, -hw + 150, 140, 0, 14, white, null);
          box(-hw + 30, 100, -hw + 140, 128, 14, 100, white, U.shade(white, 1.05));
          lit(-hw + 30, 128, -hw + 140, 128, 18, 96, 12, 10);
        } else { // 黄埔军校：灰瓦合院
          const wallC = [214, 206, 188], tile = [92, 96, 100];
          if (detail) trees(18, 51, function (u, v) { return Math.abs(u) < 70 && Math.abs(v) < 70; });
          box(-60, -60, 60, -44, 0, 9, wallC, null); gable(-62, -62, 62, -42, 9, 13, tile);
          box(-60, 44, 60, 60, 0, 9, wallC, null); gable(-62, 42, 62, 62, 9, 13, tile);
          box(-60, -44, -44, 44, 0, 9, wallC, null); box(44, -44, 60, 44, 0, 9, wallC, null);
          lit(-60, 60, 60, 60, 2, 8, 2, 10);
          box(-14, 60, 14, 74, 0, 11, [236, 232, 220], null); hip(-16, 58, 16, 76, 11, 15, tile);
        }
        break;
      }
      case 'bund': { // 外滩建筑群：沿江一字排开的石砌大楼（u 沿江岸），海关大楼钟楼、汇丰银行穹顶、和平饭店绿色金字塔顶
        const sc = N ? [120, 114, 104] : [224, 216, 198], green = N ? [70, 110, 96] : [86, 140, 118], n = 13, gap = 6, bw = (lm.w - gap * (n - 1)) / n;
        const parts = [];
        for (let k = 0; k < n; k++) {
          const u0 = -hw + k * (bw + gap), u1 = u0 + bw, uc = (u0 + u1) / 2, h = 24 + 14 * U.hash2(k, 3, 77);
          parts.push([uc, 0, function () {
            box(u0, -hd, u1, hd, 0, h, sc, null); lit(u0, hd, u1, hd, 3, h - 3, Math.max(2, Math.round(h / 6)), 3);
            if (k === 5) { cyl(uc, 0, Math.min(14, bw * 0.3), 12, h, h + 6, sc, null); eaveN(uc, 0, Math.min(14, bw * 0.3), 2, 12, h + 6, h + 16, N ? [96, 104, 116] : [160, 168, 176]); }   // 汇丰银行大楼穹顶
            if (k === 6) { box(uc - 9, -9, uc + 9, 9, h, 66, sc, null); hip(uc - 10, -10, uc + 10, 10, 66, 79, sc); dot(uc, 9, 58, Math.max(1.4, s / 22), N ? '#ffe08a' : '#f4f1e8'); }   // 海关大楼钟楼
            if (k === 9) { box(uc - 10, -10, uc + 10, 10, h, 58, sc, null); hip(uc - 11, -11, uc + 11, 11, 58, 77, green); }   // 和平饭店
          }]);
        }
        ordered(parts);
        break;
      }
      case 'palace': { // 宫殿式合院：石材四翼围合庭院、芒萨尔屋顶（市政厅、卢森堡宫）；style 'keep' 为城堡（围墙与 52 m 主塔），'louvre' 为卢浮宫
        const wall = N ? [116, 110, 100] : [228, 220, 202], rf = N ? [72, 80, 92] : [150, 160, 172], hh = 24;
        const wing = function (u0, v0, u1, v1) { return [(u0 + u1) / 2, (v0 + v1) / 2, function () { box(u0, v0, u1, v1, 0, hh, wall, null); mansardRoofL(u0, v0, u1, v1, hh, hh + 7, rf); lit(u0, v1, u1, v1, 3, hh - 3, 2, Math.max(3, Math.round((u1 - u0) / 30))); }]; };
        if (lm.style === 'keep') { // 万塞讷城堡：长方形城墙、角楼与主塔
          const sw = N ? [104, 100, 92] : [206, 198, 182], t = 8;
          const wallSeg = function (u0, v0, u1, v1) { return [(u0 + u1) / 2, (v0 + v1) / 2, function () { box(u0, v0, u1, v1, 0, 14, sw, null); }]; };
          const parts = [wallSeg(-hw, -hd, hw, -hd + t), wallSeg(-hw, hd - t, hw, hd), wallSeg(-hw, -hd + t, -hw + t, hd - t), wallSeg(hw - t, -hd + t, hw, hd - t)];
          for (const q of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push([q[0] * (hw - 6), q[1] * (hd - 6), function () { box(q[0] * (hw - 6) - 7, q[1] * (hd - 6) - 7, q[0] * (hw - 6) + 7, q[1] * (hd - 6) + 7, 0, 22, sw, null); }]);
          parts.push([-hw + 50, 0, function () { box(-hw + 34, -16, -hw + 66, 16, 0, 52, sw, U.shade(sw, 1.05)); lit(-hw + 34, 16, -hw + 66, 16, 8, 46, 4, 3); }]);
          ordered(parts);
          break;
        }
        if (lm.style === 'clock' || lm.style === 'spire') { // 江汉关：石砌大楼与正面钟楼；上海展览中心：俄式主楼与镀金尖塔（lm.h 为塔尖高度）
          const sw = N ? [116, 110, 100] : [222, 214, 196], H = lm.h || 46, tw = lm.style === 'spire' ? 14 : 9;
          ordered([
            [0, -hd * 0.3, function () { box(-hw, -hd, hw, hd * 0.4, 0, 20, sw, null); lit(-hw, hd * 0.4, hw, hd * 0.4, 3, 18, 3, 10); }],
            [0, hd * 0.5, function () {
              const v0 = hd * 0.4 - tw * 2;
              box(-tw, v0, tw, v0 + tw * 2, 0, H * (lm.style === 'spire' ? 0.42 : 0.82), sw, null);
              if (lm.style === 'spire') { eaveN(0, v0 + tw, tw * 0.9, tw * 0.5, 8, H * 0.42, H * 0.55, sw, Math.PI / 8); line(0, v0 + tw, H * 0.55, 0, v0 + tw, H, N ? '#ffe08a' : '#c9a03e', Math.max(1.4, s / 22)); }
              else { hip(-tw - 1, v0 - 1, tw + 1, v0 + tw * 2 + 1, H * 0.82, H, N ? [70, 96, 90] : [92, 132, 118]); dot(0, v0 + tw * 2, H * 0.7, Math.max(1.4, s / 22), N ? '#ffe08a' : '#f4f1e8'); }
            }],
          ]);
          break;
        }
        if (lm.style !== 'louvre') {
          const iw = Math.min(26, hw * 0.3), id2 = Math.min(26, hd * 0.3);
          ordered([wing(-hw, -hd, hw, -hd + id2), wing(-hw, -hd + id2, -hw + iw, hd - id2), wing(hw - iw, -hd + id2, hw, hd - id2), wing(-hw, hd - id2, hw, hd)]);
          break;
        }
        // 卢浮宫：东端方形的卡雷庭院，沿里沃利街与塞纳河的两翼长廊（南翼为大画廊）；1989 年起拿破仑庭院中的玻璃金字塔
        const ce = hw - 80;   // 卡雷庭院中心
        const parts = [
          wing(-hw, -hd, ce - 80, -hd + 22), wing(-hw, hd - 22, ce - 80, hd),
          wing(ce - 80, -80, ce + 80, -58), wing(ce - 80, 58, ce + 80, 80), wing(ce - 80, -58, ce - 58, 58), wing(ce + 58, -58, ce + 80, 58),
          wing(ce - 102, -hd + 22, ce - 80, -80), wing(ce - 102, 80, ce - 80, hd - 22),
        ];
        if ((this.styleYear || 0) >= 1989) parts.push([ce - 175, 0, function () { const c = T(ce - 175, 0); pyramidN(ctx, pj, Rc(ce - 192, -17, ce - 158, 17), c[0], c[1], 0, 21.6 * E, N ? [130, 176, 220] : [190, 214, 230]); }]);
        ordered(parts);
        break;
      }
      case 'dome': { // 穹顶建筑：先贤祠、荣军院（金顶）、圣心大教堂（白色石灰华与小穹顶）、大皇宫（玻璃筒拱与玻璃穹顶）
        const H = lm.h || 60, sty = lm.style || '';
        const wall = sty === 'white' ? (N ? [136, 134, 128] : [246, 244, 236]) : stone;
        const domeC = sty === 'gold' ? (N ? [196, 160, 80] : [206, 174, 96]) : sty === 'white' ? wall : sty === 'glass' ? (N ? [96, 136, 176] : [198, 214, 226]) : sty === 'copper' ? (N ? [74, 116, 104] : [122, 170, 150]) : (N ? [84, 92, 104] : [146, 156, 166]);
        const bw = Math.min(hw, 70), bd = Math.min(hd, 60);
        const domeAt = function (cu, cv, R, h0) { // 半球近似：逐级收小的截锥环
          let r0 = R; const n = 16;
          for (let k = 1; k <= 5; k++) { const a = k / 10 * Math.PI, r1 = Math.max(R * Math.cos(a), R * 0.08); eaveN(cu, cv, r0, r1, n, h0 + R * 0.92 * Math.sin((k - 1) / 10 * Math.PI), h0 + R * 0.92 * Math.sin(a), domeC); r0 = r1; }
          return h0 + R * 0.92;
        };
        if (sty === 'glass') {
          box(-bw, -bd * 0.45, bw, bd * 0.45, 0, 20, wall, null);
          gable(-bw, -bd * 0.45, bw, bd * 0.45, 20, 32, domeC);
          lit(-bw, bd * 0.45, bw, bd * 0.45, 3, 17, 2, 14);
          const top = domeAt(0, 0, bd * 0.38, 26);
          line(0, 0, top, 0, 0, H, N ? '#ffe2a0' : '#8a8f96', Math.max(1, s / 30));
          break;
        }
        box(-bw, -bd, bw, bd, 0, H * 0.3, wall, null);
        lit(-bw, bd, bw, bd, 3, H * 0.3 - 3, 2, 10);
        const R = Math.min(bw, bd) * 0.42, h0 = H * 0.3, dh = H * 0.25;
        if (sty === 'white') for (const q of [[-1, -1], [1, -1]]) { const cu = q[0] * bw * 0.62, cv = q[1] * bd * 0.55; cyl(cu, cv, R * 0.36, 12, h0, h0 + dh * 0.5, wall, null); domeAt(cu, cv, R * 0.38, h0 + dh * 0.5); }
        cyl(0, 0, R, 16, h0, h0 + dh, wall, null);
        if (N && s >= 16) lit(-R, R, R, R, h0 + 3, h0 + dh - 3, 1, 6);
        const top = domeAt(0, 0, R * 1.04, h0 + dh);
        cyl(0, 0, R * 0.16, 8, top - 1, top + (H - top) * 0.55, wall, null);
        line(0, 0, top + (H - top) * 0.55, 0, 0, H, sty === 'gold' ? (N ? '#ffe08a' : '#c9a03e') : (N ? '#c8c0b0' : '#7a7f86'), Math.max(1.2, s / 26));
        if (sty === 'white') for (const q of [[-1, 1], [1, 1]]) { const cu = q[0] * bw * 0.62, cv = q[1] * bd * 0.55; cyl(cu, cv, R * 0.36, 12, h0, h0 + dh * 0.5, wall, null); domeAt(cu, cv, R * 0.38, h0 + dh * 0.5); }
        break;
      }
      case 'arch': {
        if (lm.style === 'defense') { // 新凯旋门：近 110 m 的空心立方体（白色大理石与玻璃），开口沿历史轴线
          const c = N ? [150, 158, 174] : [240, 242, 245], gl = { lines: function (fc, q) { if (s < 16) return; ctx.strokeStyle = N ? 'rgba(255,214,140,0.35)' : 'rgba(150,164,182,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); for (let t = 0.125; t < 1; t += 0.125) { ctx.moveTo(q[0][0] + (q[1][0] - q[0][0]) * t, q[0][1] + (q[1][1] - q[0][1]) * t); ctx.lineTo(q[3][0] + (q[2][0] - q[3][0]) * t, q[3][1] + (q[2][1] - q[3][1]) * t); } ctx.stroke(); } };
          box(-62, -62, 62, 62, 0, 4, N ? [96, 100, 110] : [222, 222, 218]);
          ordered([
            [0, -45, function () { box(-56, -54, 56, -36, 4, 92, c, null, gl); }],
            [0, 0, function () { box(-56, -54, 56, 54, 92, 110, c, U.shade(c, 1.04)); }],
            [0, 45, function () { box(-56, 36, 56, 54, 4, 92, c, null, gl); }],
          ]);
          break;
        }
        // 凯旋门：高 50 m、宽 45 m、深 22 m，主拱沿香榭丽舍大街轴线贯通
        const c = N ? [124, 118, 108] : [224, 216, 198];
        ordered([
          [0, -15, function () { box(-11, -22.5, 11, -7.3, 0, 29, c, null); }],
          [0, 0, function () { box(-11, -22.5, 11, 22.5, 29, 50, c, U.shade(c, 1.05)); if (s >= 16) { line(-11, -22.5, 44, -11, 22.5, 44, N ? 'rgba(255,214,140,0.4)' : 'rgba(120,110,96,0.45)', 1); line(-11, 22.5, 44, 11, 22.5, 44, N ? 'rgba(255,214,140,0.4)' : 'rgba(120,110,96,0.45)', 1); } }],
          [0, 15, function () { box(-11, 7.3, 11, 22.5, 0, 29, c, null); }],
        ]);
        if (N && s >= 16) dot(0, 0, 50, Math.max(1.2, s / 30), 'rgba(255,214,140,0.9)');
        break;
      }
      case 'museum': { // 南越王墓博物馆：红砂岩阶梯体量与覆斗形墓室
        if (lm.style === 'ding') { // 上海博物馆：方形基座、圆形顶部（「天圆地方」，形如青铜鼎）
          const sc = N ? [116, 110, 100] : [214, 202, 178];
          box(-58, -58, 58, 58, 0, 6, sc, null); box(-50, -50, 50, 50, 6, 18, sc, null); lit(-50, 50, 50, 50, 8, 16, 1, 8);
          cyl(0, 0, 44, 24, 18, 25, sc, null); eaveN(0, 0, 44, 52, 24, 25, 29.5, U.shade(sc, 1.05));
          break;
        }
        if (lm.style === 'crown') { // 中国馆（2010 年世博会）：四根核心筒托起倒置的斗拱形红色展厅（63 m）
          const red = N ? [170, 50, 44] : [196, 44, 36], core = N ? [140, 46, 40] : [176, 40, 32];
          box(-70, -70, 70, 70, 0, 4, N ? [96, 92, 90] : [206, 196, 186]);
          for (const q of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(q[0] * 26 - 9, q[1] * 26 - 9, q[0] * 26 + 9, q[1] * 26 + 9, 4, 33, core, null);
          const c0 = T(0, 0);
          for (let k = 0; k < 4; k++) { const a = 36 + k * 8.5, b = a + 8.5, h0 = 33 + k * 7.5; frustumRings(ctx, pj, Rc(-a, -a, a, a), Rc(-b, -b, b, b), h0 * E, (h0 + 7.5) * E, red, c0[0], c0[1], k < 3); }
          break;
        }
        const st = [178, 98, 76];
        if (detail) trees(10, 61, function (u, v) { return Math.abs(u) < 60 && Math.abs(v) < 50; });
        box(-55, -40, 55, 40, 0, 10, st, U.shade(st, 1.1));
        box(-35, -26, 35, 26, 10, 18, st, U.shade(st, 1.15));
        hip(-24, -18, 24, 18, 18, 24, N ? [110, 140, 160] : [150, 196, 214]);
        break;
      }
      case 'memorial': { // 陵园：中轴大道、纪念碑与林木
        if (detail) trees(70, 71, function (u, v) { return Math.abs(u) < 34 || Math.hypot(u, v) < 60; });
        const plat = [212, 210, 204];
        box(-30, -30, 30, 30, 0, 2, plat, U.shade(plat, 1.06));
        box(-18, -18, 18, 18, 2, 4, plat, U.shade(plat, 1.06));
        box(-4, -4, 4, 4, 4, 40, [244, 244, 240], null);
        hip(-4.5, -4.5, 4.5, 4.5, 40, 45, [230, 230, 226]);
        break;
      }
      case 'stadium': { // 天河体育中心（主场 + 体育馆 + 游泳馆）/ 越秀山体育场
        const big = lm.w > 500;
        const bowl = function (cu, cv, rx, ry, H, roofOn) {
          const n = 36;
          const ringAt = function (sc) { const o = []; for (let k = 0; k < n; k++) { const t = k / n * Math.PI * 2; o.push(T(cu + Math.cos(t) * rx * sc, cv + Math.sin(t) * ry * sc)); } return o; };
          fillPts(ctx, ringAt(0.72).map(function (p) { return pj(p[0], p[1], 0); }), '#c8644a');
          fillPts(ctx, ringAt(0.6).map(function (p) { return pj(p[0], p[1], 0); }), '#79b85e');
          prism(ctx, pj, ringAt(1), 0, H * E, N ? [92, 100, 116] : [206, 210, 216], null, { lines: function (fc, q) { if (!N || s < 16) return; ctx.fillStyle = 'rgba(255,214,140,0.7)'; ctx.fillRect((q[0][0] + q[1][0]) / 2 - 1, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4 - 1, 2, 2); } });
          prism(ctx, pj, ringAt(0.76), 0, H * 0.3 * E, N ? [84, 92, 106] : [196, 200, 208], null);   // 三维：看台前沿的矮墙（从场内看不到看台底下）
          const top = ringAt(1).map(function (p) { return pj(p[0], p[1], H * E); }), inner = ringAt(0.76).map(function (p) { return pj(p[0], p[1], H * 0.3 * E); });
          ctx.fillStyle = N ? '#5a6474' : '#b9c0c8'; ctx.beginPath(); top.forEach(function (p, k) { if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath(); inner.slice().reverse().forEach(function (p, k) { if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath(); ctx.fill('evenodd');
          if (roofOn) {
            const rin = ringAt(0.86).map(function (p) { return pj(p[0], p[1], H * 1.12 * E); });
            ctx.fillStyle = N ? 'rgba(220,230,245,0.85)' : 'rgba(250,250,252,0.96)'; ctx.beginPath(); top.forEach(function (p, k) { if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath(); rin.slice().reverse().forEach(function (p, k) { if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath(); ctx.fill('evenodd');
          }
          if (N && s >= 16) for (const q of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { line(cu + q[0] * rx * 0.95, cv + q[1] * ry * 0.95, H, cu + q[0] * rx * 0.95, cv + q[1] * ry * 0.95, H + 18, '#9aa4b2', 1); dot(cu + q[0] * rx * 0.95, cv + q[1] * ry * 0.95, H + 18, 2.2, 'rgba(255,250,220,0.95)'); }
        };
        if (big) {
          if (detail) trees(60, 81, function (u, v) { return Math.hypot(u / 180, (v + 70) / 150) < 1.1 || (Math.abs(u + 270) < 90 && Math.abs(v - 170) < 70) || (Math.abs(u - 270) < 90 && Math.abs(v - 170) < 60); });
          bowl(0, -70, 150, 125, 30, true);
          cyl(-270, 170, 70, 20, 0, 18, N ? [96, 104, 120] : [220, 222, 226], null, 0, 52);
          eaveN(-270, 170, 74, 30, 20, 18, 30, N ? [130, 140, 160] : [196, 206, 220]);
          box(200, 125, 340, 210, 0, 16, N ? [86, 108, 128] : [196, 220, 236]);
        } else bowl(0, 0, lm.w / 2 * 0.95, lm.d / 2 * 0.95, 14, false);
        break;
      }
      case 'campus': { // 校园标志建筑 + 周围一圈教学楼、图书馆与林荫（其余校舍由街区建筑生成）
        const brick = [180, 92, 70], tile = [80, 124, 98];
        const R0 = Math.min(150, Math.min(hw, hd) * 0.55);
        if (R0 > 70) {
          const pal = lm.style === 'palace' || lm.id === 'scut' ? [[214, 204, 180], [70, 120, 96]] : lm.id === 'sysu' ? [brick, [96, 100, 106]] : [N ? [104, 110, 124] : [232, 230, 224], null];
          const parts = [];
          // [u, v, 半长, 半宽, 高]：长条形低层教学楼（两侧）、图书馆（前方）与实验楼（后方）
          const blocks = [[-R0, -R0 * 0.5, 14, 42, 9], [R0, -R0 * 0.5, 14, 42, 9], [-R0, R0 * 0.5, 14, 42, 9], [R0, R0 * 0.5, 14, 42, 9], [0, R0, 46, 20, 12], [0, -R0, 40, 14, 8]];
          blocks.forEach(function (bk, q) {
            parts.push([bk[0], bk[1], function () {
              const wall = N ? U.shade(pal[0], 0.55) : pal[0], uw = bk[2], vw = bk[3], hh = bk[4];
              box(bk[0] - uw, bk[1] - vw, bk[0] + uw, bk[1] + vw, 0, hh, wall, pal[1] ? null : undefined);
              if (pal[1]) hip(bk[0] - uw - 2, bk[1] - vw - 2, bk[0] + uw + 2, bk[1] + vw + 2, hh, hh + 6, N ? U.shade(pal[1], 0.6) : pal[1]);
              lit(bk[0] - uw, bk[1] + vw, bk[0] + uw, bk[1] + vw, 2, hh - 2, 2, 6);
            }]);
          });
          if (detail) trees(Math.round(R0 / 4), 57, function (u, v) { return Math.abs(u) < 40 && Math.abs(v) < 30 || blocks.some(function (bk) { return Math.abs(u - bk[0]) < bk[2] + 6 && Math.abs(v - bk[1]) < bk[3] + 6; }); });
          // 视线后方的楼先画，前方的楼在标志建筑之后画（见本分支末尾）
          ordered(parts.filter(function (p) { return depth(p[0], p[1]) < 0; }));
          campusFront = parts.filter(function (p) { return depth(p[0], p[1]) >= 0; });
        }
        if (lm.id === 'sysu') { // 怀士堂：红砖钟楼礼堂
          box(-24, -12, 24, 12, 0, 12, brick, null); hip(-26, -14, 26, 14, 12, 18, tile);
          box(-6, -20, 6, -8, 0, 26, brick, null); hip(-7, -21, 7, -7, 26, 32, tile);
          lit(-24, 12, 24, 12, 2, 10, 2, 6);
        } else if (lm.id === 'scut' || lm.style === 'palace') { // 华工一号楼、武汉大学等：宫殿式教学楼
          box(-40, -10, 40, 10, 0, 16, [214, 204, 180], null); hip(-43, -13, 43, 13, 16, 24, [70, 120, 96]);
          box(-12, -14, 12, 14, 0, 20, [214, 204, 180], null); hip(-14, -16, 14, 16, 20, 28, [70, 120, 96]);
          lit(-40, 10, 40, 10, 2, 14, 3, 10);
        } else { // 暨南大学：现代礼堂与校门
          box(-30, -22, 30, 22, 0, 14, white, U.shade(white, 1.04)); cyl(0, 0, 16, 16, 14, 20, N ? [110, 130, 160] : [170, 196, 222]);
          lit(-30, 22, 30, 22, 2, 12, 2, 8);
        }
        if (campusFront) ordered(campusFront);
        break;
      }
      case 'rail': { // 广州站：长条站房 + 中央钟楼 + 站台雨棚；广州东站：大跨度方形站房
        const body = N ? [86, 92, 104] : [226, 226, 230];
        if (lm.style === 'round') { // 上海南站：圆形站房与圆盘形屋顶
          const R = Math.min(hw, hd) * 0.8;
          cyl(0, 0, R * 0.9, 32, 0, 14, body, null);
          lit(-R * 0.9, R * 0.6, R * 0.9, R * 0.6, 3, 12, 2, 12);
          eaveN(0, 0, R * 1.02, R * 0.4, 32, 14, 24, N ? [120, 150, 186] : [196, 214, 230]);
          break;
        }
        if (lm.w > 500) {
          for (let k = 0; k < 5; k++) { const v0 = -120 + k * 34; box(-hw + 40, v0, hw - 40, v0 + 18, 6, 9, N ? [70, 76, 88] : [196, 200, 206], N ? [96, 104, 118] : [212, 216, 222]); }
          box(-170, 60, 170, 110, 0, 22, body, U.shade(body, 1.04));
          lit(-170, 110, 170, 110, 3, 20, 3, 16);
          box(-12, 64, 12, 96, 22, 52, [214, 208, 196], null);
          hip(-13, 63, 13, 97, 52, 58, [140, 60, 50]);
          dot(0, 97, 45, Math.max(1.5, s / 22), N ? '#ffe08a' : '#ffffff');
        } else {
          box(-hw + 20, -hd + 30, hw - 20, hd - 50, 0, 36, body, null);
          lit(-hw + 20, hd - 50, hw - 20, hd - 50, 4, 32, 4, 12);
          const n = 12; ctx.fillStyle = N ? 'rgba(140,170,210,0.95)' : 'rgba(176,204,232,0.98)'; ctx.beginPath();
          for (let k = 0; k <= n; k++) { const t = k / n, w = T(-hw + 20 + (lm.w - 40) * t, -hd + 30), p = pj(w[0], w[1], (36 + 10 * Math.sin(Math.PI * t)) * E); if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
          for (let k = n; k >= 0; k--) { const t = k / n, w = T(-hw + 20 + (lm.w - 40) * t, hd - 50), p = pj(w[0], w[1], (36 + 10 * Math.sin(Math.PI * t)) * E); ctx.lineTo(p[0], p[1]); }
          ctx.fill();
        }
        break;
      }
      case 'station2': { // 车站（附加模型）：盖在铁路上的两跨低矮站台雨棚 + 一侧的站房（玻璃门厅朝外）
        const sd = lm.side || 1, cw = 20, roofC = N ? [88, 100, 120] : [214, 222, 232], hallC = N ? [96, 102, 116] : [234, 232, 228];
        const parts = [];
        if (lm.tracks) parts.push([0, 0, function () {
          for (const v0 of [-cw, 0]) box(-hw * 0.95, v0 + 1, hw * 0.95, v0 + cw - 1, 5.5, 6.6, roofC, U.shade(roofC, 1.06));
          for (const vv of [-cw / 2, cw / 2]) glowLine(-hw * 0.9, vv, 5.4, hw * 0.9, vv, 5.4, 'rgba(255,240,210,0.95)', Math.max(1, s / 28));   // 雨棚下的灯带
        }]);
        const hv = lm.tracks ? sd * (cw + 20) : 0, hu = lm.tracks ? 64 : hw;
        parts.push([0, hv, function () {
          box(-hu, hv - 14, hu, hv + 14, 0, 12, hallC, null);
          box(-hu + 8, hv + sd * 14 - (sd > 0 ? 0.6 : 0), hu - 8, hv + sd * 14 + (sd > 0 ? 0 : 0.6), 1.5, 10.5, glass, null);   // 门厅玻璃
          eaveR(-hu, hv - 14, hu, hv + 14, 3, 12, 15, roofC);
          lit(-hu + 8, hv + sd * 14, hu - 8, hv + sd * 14, 2, 10, 2, 10);
          glowFace(-hu + 8, hv + sd * 14, hu - 8, hv + sd * 14, 1.5, 10.5, 'rgba(255,214,150,0.6)');
        }]);
        ordered(parts);
        break;
      }
      case 'airport': { // 机场（附加模型）：放在地面图的停机坪上——与跑道平行的航站楼、登机廊桥与停机位上的客机、塔台；+v 一侧朝向跑道
        const body = N ? [96, 104, 118] : [236, 238, 242], roof = N ? [120, 134, 156] : [206, 216, 228], td = 18;
        const plane = function (u, v, tail) {
          return function () {
            const wc = N ? [150, 156, 168] : [250, 250, 252], k = 1.1;
            poly([T(u - 18 * k, v + 3 * k), T(u + 18 * k, v + 3 * k), T(u + 3 * k, v - 3 * k), T(u - 3 * k, v - 3 * k)], 2.6, 3.1, wc, U.shade(wc, 0.92));   // 主翼
            box(u - 2.2 * k, v - 21 * k, u + 2.2 * k, v + 21 * k, 1.2, 5.2, wc, U.shade(wc, 1.02));   // 机身（机头朝航站楼）
            poly([T(u - 7 * k, v + 18 * k), T(u + 7 * k, v + 18 * k), T(u + 2 * k, v + 14 * k), T(u - 2 * k, v + 14 * k)], 4.6, 5.0, wc, null);   // 平尾
            box(u - 0.5 * k, v + 14 * k, u + 0.5 * k, v + 21 * k, 5, 11, tail, U.shade(tail, 1.05));   // 垂尾（航空公司色）
            glowDot(u, v - 21 * k, 3, Math.max(0.8, s / 50), 'rgba(255,255,255,0.9)');
          };
        };
        const tails = [[200, 54, 48], [36, 92, 170], [24, 140, 110], [226, 150, 40]];
        const parts = [[0, 0, function () {
          box(-hw, -td, hw, td, 0, 11, body, null);
          box(-hw + 6, td - 0.6, hw - 6, td, 1.5, 9.5, glass, null);   // 朝停机坪的玻璃幕墙
          lit(-hw + 6, td, hw - 6, td, 2, 9, 2, 16);
          eaveR(-hw, -td, hw, td, 5, 11, 14, roof);
          glowFace(-hw + 6, td, hw - 6, td, 1.5, 9.5, 'rgba(255,214,160,0.6)');
        }]];
        for (let k = 0; k < 3; k++) {
          const u = -hw * 0.6 + k * hw * 0.6;
          parts.push([u, td + 14, function () { box(u - 1.8, td, u + 1.8, td + 26, 4, 7, N ? [110, 116, 128] : [212, 214, 218]); }]);   // 登机廊桥
          parts.push([u, td + 52, plane(u, td + 52, tails[(k + Math.round(lm.x * 7)) % 4])]);
        }
        for (const u of [-hw * 0.9, 0, hw * 0.9]) parts.push([u, td + 92, function () {   // 机坪高杆灯
          line(u, td + 92, 0, u, td + 92, 20, N ? '#8c96a6' : '#9aa2ae', Math.max(0.6, s / 70));
          glowDot(u, td + 92, 20, Math.max(2, s / 14), 'rgba(255,236,200,0.95)');
        }]);
        parts.push([-hw - 26, -td + 6, function () {   // 塔台
          cyl(-hw - 26, -td + 6, 4.5, 12, 0, 30, body, null);
          cyl(-hw - 26, -td + 6, 7.5, 12, 30, 35, glass, null);
          cyl(-hw - 26, -td + 6, 8.2, 12, 35, 36.5, roof, null);
          line(-hw - 26, -td + 6, 36.5, -hw - 26, -td + 6, 44, N ? '#c8d0dc' : '#6a7280', Math.max(0.8, s / 50));
          glowDot(-hw - 26, -td + 6, 32.5, Math.max(1.6, s / 18), 'rgba(170,255,220,0.9)');
          if (N) dot(-hw - 26, -td + 6, 44, Math.max(1, s / 36), '#ff5a4a');
        }]);
        ordered(parts);
        break;
      }
      case 'expo': { // 琶洲会展中心：三排展馆的波浪形屋面
        const n = 30;
        for (let r = 0; r < 3; r++) {
          const v0 = -hd + 70 + r * (lm.d - 140) / 3, v1 = v0 + (lm.d - 140) / 3 - 50;
          box(-hw + 60, v0, hw - 60, v1, 0, 22, N ? [70, 84, 102] : [210, 222, 232], null);
          lit(-hw + 60, v1, hw - 60, v1, 3, 18, 2, 24);
          for (let side = 0; side < 2; side++) {
            ctx.fillStyle = side ? (N ? '#8fa6c0' : '#eef3f7') : (N ? '#6e86a2' : '#cfdbe6');
            ctx.beginPath();
            const va = side ? (v0 + v1) / 2 : v0, vb = side ? v1 : (v0 + v1) / 2;
            for (let k = 0; k <= n; k++) { const t = k / n, w = T(-hw + 60 + (lm.w - 120) * t, va), p = pj(w[0], w[1], (22 + 9 * Math.abs(Math.sin(t * Math.PI * 5))) * E); if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
            for (let k = n; k >= 0; k--) { const t = k / n, w = T(-hw + 60 + (lm.w - 120) * t, vb), p = pj(w[0], w[1], (22 + 9 * Math.abs(Math.sin(t * Math.PI * 5))) * E); ctx.lineTo(p[0], p[1]); }
            ctx.fill();
          }
        }
        break;
      }
      case 'tvtower': { // 广州塔：扭转收腰的钢结构网格外筒（454 m）+ 天线桅杆（600 m）
        if (lm.style === 'pearl' || lm.style === 'needle') {
          const b0 = pj(lm.x, lm.y, 0);
          ctx.fillStyle = TH.modelShadow; ctx.beginPath(); ctx.ellipse(b0[0], b0[1], 40 / CMM * s, 18 / CMM * s, 0, 0, Math.PI * 2); ctx.fill();
          const conc = N ? [150, 154, 170] : [222, 224, 228];
          // 球体：沿高度分成若干截锥环（下半逐渐放大、上半逐渐收小）
          const sphere = function (cu, cv, hc, R, col) {
            const n = 16, steps = 10; let r0 = R * 0.12, h0 = hc - R;
            for (let k = 1; k <= steps; k++) { const a = -Math.PI / 2 + k / steps * Math.PI, r1 = Math.max(R * 0.12, R * Math.cos(a)), h1 = hc + R * Math.sin(a); eaveN(cu, cv, r0, r1, n, h0, h1, col); r0 = r1; h0 = h1; }
          };
          if (lm.style === 'pearl') { // 东方明珠（1994，468 m）：三根立柱与三根斜撑，下球体（68–118 m）、上球体（250–295 m）、太空舱（335–349 m）
            const H = lm.h || 468, pink = N ? [236, 100, 176] : [204, 86, 136], lw = Math.max(1, s / 30);
            for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + k * Math.PI * 2 / 3; line(Math.cos(a) * 46, Math.sin(a) * 46, 0, Math.cos(a) * 18, Math.sin(a) * 18, 80, N ? '#9aa4c0' : '#c8ccd4', lw * 2.2); }
            for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + k * Math.PI * 2 / 3; cyl(Math.cos(a) * 10, Math.sin(a) * 10, 4.5, 8, 0, 335, conc, null); }
            sphere(0, 0, 93, 25, pink);
            for (const hc of [140, 175, 210]) sphere(0, 0, hc, 5.5, pink);   // 中间的小球
            sphere(0, 0, 272, 22.5, pink);
            sphere(0, 0, 342, 7, pink);
            cyl(0, 0, 3, 8, 349, 370, conc, null);
            line(0, 0, 370, 0, 0, H, N ? '#e8ecff' : '#a0a6b0', Math.max(1, s / 30));
            if (N) dot(0, 0, H, Math.max(1.2, s / 24), '#ff4d6d');
          } else { // 混凝土电视塔（龟山电视塔，221 m）：收分塔身、塔楼与天线
            const H = lm.h || 221, glassC = N ? [110, 160, 220] : [176, 200, 222];
            eaveN(0, 0, 9, 5, 12, 0, H * 0.62, conc);
            eaveN(0, 0, 5.5, 15, 16, H * 0.62, H * 0.66, conc);
            cyl(0, 0, 15, 16, H * 0.66, H * 0.71, glassC, null);
            eaveN(0, 0, 15, 6, 16, H * 0.71, H * 0.74, conc);
            cyl(0, 0, 3.5, 8, H * 0.74, H * 0.84, conc, null);
            line(0, 0, H * 0.84, 0, 0, H, N ? '#e8ecff' : '#a0a6b0', Math.max(1, s / 30));
            if (N) dot(0, 0, H, Math.max(1.2, s / 24), '#ff4d6d');
          }
          break;
        }
        // 白天：中灰立柱与斜撑、深灰圆环、深灰混凝土核心筒、灰色桅杆（顶部红色航空障碍灯）；夜间：结构内嵌的彩色 LED 灯光
        const H = 454, rings = 26, nv = 24, tw = 280 / H;
        // 双曲面外筒：底部椭圆约 80 × 60 m，280 m 处收腰约 27 × 21 m，顶部约 54 × 41 m
        const radius = function (t) { const d = t - tw; return { rx: Math.sqrt(13.5 * 13.5 + 3692 * d * d), ry: Math.sqrt(10.5 * 10.5 + 2057 * d * d) }; };
        const b = pj(lm.x, lm.y, 0), top = pj(lm.x, lm.y, H * E);
        ctx.fillStyle = TH.modelShadow; ctx.beginPath(); ctx.ellipse(b[0], b[1], 70 / CMM * s, 30 / CMM * s, 0, 0, Math.PI * 2); ctx.fill();
        cyl(0, 0, 7, 12, 0, H * 0.98, N ? [40, 38, 54] : [92, 98, 108], null, 0, 8.5);   // 椭圆核心筒约 14 × 17 m
        let col, brace, ringCol;
        if (N) {
          const gr = ctx.createLinearGradient(b[0], b[1], top[0], top[1]);
          gr.addColorStop(0, 'rgba(186,148,174,0.95)'); gr.addColorStop(0.45, 'rgba(169,154,193,0.95)'); gr.addColorStop(1, 'rgba(145,176,204,0.95)');
          col = gr; brace = gr; ringCol = 'rgba(255,214,246,0.55)';
        } else { col = 'rgba(228,233,238,0.98)'; brace = 'rgba(200,209,218,0.9)'; ringCol = 'rgba(190,201,212,0.95)'; }
        const strand = function (a0, twist, style, lw) {
          ctx.strokeStyle = style; ctx.lineWidth = lw; ctx.beginPath();
          for (let q = 0; q <= rings; q++) {
            const t = q / rings, a = a0 + t * twist, r = radius(t);
            const w = T(Math.cos(a) * r.rx, Math.sin(a) * r.ry), p = pj(w[0], w[1], H * t * E);
            if (q) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
          }
          ctx.stroke();
        };
        const lw = 1.8 / CMM * s;
        ctx.meshLines = true;
        for (let v = 0; v < nv; v++) strand(v / nv * Math.PI * 2, Math.PI * 0.9, col, lw);          // 24 根倾斜立柱
        if (s >= 16) for (let v = 0; v < nv; v += 2) strand(v / nv * Math.PI * 2, -Math.PI * 0.55, brace, lw * 0.7); // 反向斜撑
        ctx.strokeStyle = ringCol; ctx.lineWidth = lw;
        for (let q = 1; q <= rings; q += 2) { const t = q / rings, r = radius(t), start = 0, end = Math.PI * 2; ctx.beginPath(); for (let a = start; a <= end + 0.001; a += (end - start) / 40) { const w = T(Math.cos(a) * r.rx, Math.sin(a) * r.ry), p = pj(w[0], w[1], H * t * E); if (a > start) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); } ctx.stroke(); }
        // 顶部观光层圆环
        { const r = radius(1); ctx.strokeStyle = N ? 'rgba(255,236,250,0.9)' : 'rgba(176,182,192,0.95)'; ctx.lineWidth = lw * 1.6; ctx.beginPath(); for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.25) { const w = T(Math.cos(a) * r.rx, Math.sin(a) * r.ry), p = pj(w[0], w[1], H * E); if (a > 0) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); } ctx.stroke(); }
        line(0, 0, H, 0, 0, 600, N ? '#c6becd' : '#a5adb7', 1.4 / CMM * s);
        line(0, 0, 540, 0, 0, 600, N ? '#d5d8df' : '#b2b8c0', 0.8 / CMM * s);
        dot(0, 0, 600, Math.max(1.2, s / (N ? 24 : 34)), N ? '#ff4d6d' : '#e0403a');
        ctx.meshLines = false;
        break;
      }
      case 'lattice': { // 钢结构电波塔：东京塔（国际橙/白相间桁架）与东京晴空塔（三角底座渐变为圆形的白色桁架）
        const b = pj(lm.x, lm.y, 0);
        ctx.fillStyle = TH.modelShadow; ctx.beginPath(); ctx.ellipse(b[0], b[1], 60 / CMM * s, 26 / CMM * s, 0, 0, Math.PI * 2); ctx.fill();
        const lw = Math.max(0.8, s / 40);
        // 正对观察者的立面：世界方向 (1,1)
        const front = function (u, v) { return (u * ca - v * sa) + (u * sa + v * ca) > -0.1; };
        if (lm.style === 'eiffel') { // 埃菲尔铁塔：底边约 125 m 的四足熟铁塔，57 m 一层、115 m 二层、276 m 顶层平台；塔顶天线（lm.h，1889 年 312 m）
          const H = lm.h || 324, PR = [[0, 62], [57, 35], [115, 19], [180, 9], [276, 4.6], [300, 3]];
          const hwAt = function (h) { return U.interp(PR, h); };
          const BR = N ? [214, 160, 86] : [132, 108, 84], PL = N ? [255, 206, 128] : [156, 130, 100];
          const sq = function (w) { return Rc(-w, -w, w, w); };
          const brace = function (h0, h1) { // 立面上的 X 形斜撑
            if (s < 16) return;
            const w0 = hwAt(h0), w1 = hwAt(h1);
            ctx.strokeStyle = N ? 'rgba(255,236,190,0.5)' : 'rgba(70,52,36,0.45)'; ctx.lineWidth = lw; ctx.beginPath();
            for (const sd of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
              if (!front(sd[0], sd[1])) continue;
              const P = function (t, w, h) { const u = sd[0] ? sd[0] * w : (t * 2 - 1) * w, v = sd[1] ? sd[1] * w : (t * 2 - 1) * w, q = T(u, v); return pj(q[0], q[1], h * E); };
              const a0 = P(0, w0, h0), a1 = P(1, w1, h1), b0 = P(1, w0, h0), b1 = P(0, w1, h1);
              ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a1[0], a1[1]); ctx.moveTo(b0[0], b0[1]); ctx.lineTo(b1[0], b1[1]);
            }
            ctx.stroke();
          };
          // 四足：底部各约 24 m 见方，向上收拢到一层平台
          const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].sort(function (a, b) { return depth(a[0], a[1]) - depth(b[0], b[1]); });
          for (const L of legs) {
            const u0 = L[0] * 50, v0 = L[1] * 50, u1 = L[0] * 29, v1 = L[1] * 29;
            const c0 = T((u0 + u1) / 2, (v0 + v1) / 2);
            frustumRings(ctx, pj, Rc(u0 - 12, v0 - 12, u0 + 12, v0 + 12), Rc(u1 - 6, v1 - 6, u1 + 6, v1 + 6), 0, 57 * E, BR, c0[0], c0[1]);
          }
          // 一层下方的装饰拱
          if (s >= 16) {
            ctx.strokeStyle = N ? 'rgba(255,226,160,0.8)' : 'rgba(96,74,54,0.75)'; ctx.lineWidth = lw * 1.3;
            for (const sd of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
              if (!front(sd[0], sd[1])) continue;
              ctx.beginPath();
              for (let k = 0; k <= 12; k++) { const t = k / 12, x = (t * 2 - 1) * 34, hh = 12 + 27 * Math.sin(Math.PI * t), q = T(sd[0] ? sd[0] * 42 : x, sd[1] ? sd[1] * 42 : x), p = pj(q[0], q[1], hh * E); if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
              ctx.stroke();
            }
          }
          box(-38, -38, 38, 38, 57, 64, PL); lit(-38, 38, 38, 38, 58, 63, 1, 10);
          const bands = [64, 90, 115];
          for (let q = 1; q < bands.length; q++) { frustumRings(ctx, pj, sq(hwAt(bands[q - 1])), sq(hwAt(bands[q])), bands[q - 1] * E, bands[q] * E, BR, lm.x, lm.y, true); brace(bands[q - 1], bands[q]); }
          box(-21, -21, 21, 21, 115, 121, PL); lit(-21, 21, 21, 21, 116, 120, 1, 6);
          const up = [121, 150, 180, 215, 245, 276];
          for (let q = 1; q < up.length; q++) { frustumRings(ctx, pj, sq(hwAt(up[q - 1])), sq(hwAt(up[q])), up[q - 1] * E, up[q] * E, BR, lm.x, lm.y, q < up.length - 1); brace(up[q - 1], up[q]); }
          box(-6, -6, 6, 6, 276, 284, PL);
          cyl(0, 0, 3, 8, 284, 300, BR, null);
          line(0, 0, 300, 0, 0, H, N ? '#ffe0a0' : '#7a6650', Math.max(1, s / 30));
          if (N) dot(0, 0, H, Math.max(1.2, s / 24), '#ff4d6d');
          break;
        }
        if (lm.style === 'skytree') {
          const H = 634, f0 = -Math.PI / 2, n = 18;
          const R = function (h) { return 17 + 22 * Math.pow(Math.max(0, 1 - h / 350), 1.6); };
          const ring = function (h) {
            const f = U.clamp(h / 300, 0, 1), sm = f * f * (3 - 2 * f), r = R(h), o = [];
            for (let k = 0; k < n; k++) {
              const t = f0 + k / n * Math.PI * 2;
              let d = ((t - f0) % (Math.PI * 2 / 3) + Math.PI * 2 / 3) % (Math.PI * 2 / 3) - Math.PI / 3;
              const tri = 0.5 / Math.cos(d);
              const rr = r * ((1 - sm) * tri + sm);
              o.push([Math.cos(t) * rr, Math.sin(t) * rr]);
            }
            return o;
          };
          const W = function (pts) { return pts.map(function (p) { return T(p[0], p[1]); }); };
          const white = N ? [92, 150, 214] : [226, 233, 240], deck = N ? [150, 200, 255] : [176, 196, 214];
          const hs = [0, 40, 80, 125, 170, 215, 260, 305, 340];
          let prev = ring(0);
          for (let q = 1; q < hs.length; q++) {
            const cur = ring(hs[q]);
            frustumRings(ctx, pj, W(prev), W(cur), hs[q - 1] * E, hs[q] * E, white, lm.x, lm.y, q < hs.length - 1);
            if (s >= 16) { // 桁架斜撑
              ctx.strokeStyle = N ? 'rgba(200,232,255,0.55)' : 'rgba(120,134,150,0.45)'; ctx.lineWidth = lw * 0.8; ctx.beginPath();
              for (let k = 0; k < n; k++) {
                const a = prev[k], c = cur[(k + 1) % n], c2 = cur[(k + n - 1) % n];
                if (!front(a[0], a[1])) continue;
                const A = T(a[0], a[1]), C1 = T(c[0], c[1]), C2 = T(c2[0], c2[1]);
                const pA = pj(A[0], A[1], hs[q - 1] * E), p1 = pj(C1[0], C1[1], hs[q] * E), p2 = pj(C2[0], C2[1], hs[q] * E);
                ctx.moveTo(pA[0], pA[1]); ctx.lineTo(p1[0], p1[1]); ctx.moveTo(pA[0], pA[1]); ctx.lineTo(p2[0], p2[1]);
              }
              ctx.stroke();
            }
            prev = cur;
          }
          cyl(0, 0, 24, 18, 340, 352, white);
          cyl(0, 0, 26, 18, 352, 368, deck);      // 天望甲板
          cyl(0, 0, 22, 18, 368, 375, white);
          cyl(0, 0, 15, 14, 375, 440, white);
          cyl(0, 0, 19, 16, 440, 452, deck);      // 天望回廊
          cyl(0, 0, 12, 12, 452, 497, white);
          line(0, 0, 497, 0, 0, H, N ? '#d8ecff' : '#b8c2cc', Math.max(1.4, s / 22));
          line(0, 0, 560, 0, 0, H, N ? '#ffffff' : '#d0d6dc', Math.max(0.8, s / 40));
          if (N) dot(0, 0, H, Math.max(1.2, s / 28), '#ff4d6d');
          break;
        }
        // 东京塔：333 m，底边约 80 m 的四足桁架，150 m 大展望台、250 m 特别展望台
        const H = lm.h || 333;
        const hwAt = function (h) { return 3 + 37 * Math.pow(Math.max(0, 1 - h / 260), 1.8); };
        const ORG = N ? [255, 132, 52] : [214, 74, 42], WHT = N ? [255, 204, 140] : [238, 236, 230];
        box(-45, -30, 45, 30, 0, 22, N ? [96, 100, 116] : [226, 223, 216]); // 塔下大楼
        lit(-45, 30, 45, 30, 3, 20, 4, 10);
        const sq = function (w) { return Rc(-w, -w, w, w); };
        // 四足：0–50 m
        for (const a of [-1, 1]) for (const c of [-1, 1]) {
          const u0 = a * 38, v0 = c * 38, u1 = a * (hwAt(50) - 3), v1 = c * (hwAt(50) - 3);
          const B = Rc(u0 - 5, v0 - 5, u0 + 5, v0 + 5), Tp = Rc(u1 - 3, v1 - 3, u1 + 3, v1 + 3), cc = T((u0 + u1) / 2, (v0 + v1) / 2);
          frustumRings(ctx, pj, B, Tp, 0, 50 * E, ORG, cc[0], cc[1]);
        }
        const bands = [50, 78, 102, 124, 145, 168, 190, 212, 232, 250];
        const xb = function (h0, h1) { // 立面上的 X 形斜撑
          if (s < 16) return;
          const w0 = hwAt(h0), w1 = hwAt(h1);
          ctx.strokeStyle = N ? 'rgba(255,240,210,0.5)' : 'rgba(110,40,24,0.45)'; ctx.lineWidth = lw; ctx.beginPath();
          const sides = [[1, 0], [0, 1], [-1, 0], [0, -1]];
          for (const sd of sides) {
            if (!front(sd[0], sd[1])) continue;
            const P = function (t, w, h) { const u = sd[0] ? sd[0] * w : (t * 2 - 1) * w, v = sd[1] ? sd[1] * w : (t * 2 - 1) * w, q = T(u, v); return pj(q[0], q[1], h * E); };
            const a0 = P(0, w0, h0), a1 = P(1, w1, h1), b0 = P(1, w0, h0), b1 = P(0, w1, h1);
            ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a1[0], a1[1]); ctx.moveTo(b0[0], b0[1]); ctx.lineTo(b1[0], b1[1]);
          }
          ctx.stroke();
        };
        for (let q = 1; q < bands.length; q++) {
          const h0 = bands[q - 1], h1 = bands[q];
          frustumRings(ctx, pj, sq(hwAt(h0)), sq(hwAt(h1)), h0 * E, h1 * E, q % 2 ? ORG : WHT, lm.x, lm.y, true);
          xb(h0, h1);
          if (h1 === 145) { box(-19, -19, 19, 19, 145, 160, N ? [255, 226, 170] : [196, 204, 212]); lit(-19, 19, 19, 19, 148, 158, 2, 8); } // 大展望台
        }
        box(-7, -7, 7, 7, 248, 256, N ? [255, 226, 170] : [196, 204, 212]); // 特别展望台
        // 天线段：250–333 m，橙白相间
        const ah = [256, 270, 284, 298, 312];
        for (let q = 1; q < ah.length; q++) { const w0 = 3 - (ah[q - 1] - 256) / 40, w1 = 3 - (ah[q] - 256) / 40; frustumRings(ctx, pj, sq(w0), sq(w1), ah[q - 1] * E, ah[q] * E, q % 2 ? WHT : ORG, lm.x, lm.y, q < ah.length - 1); }
        line(0, 0, 312, 0, 0, H, N ? '#ffd9a0' : '#c45a3c', Math.max(1, s / 30));
        dot(0, 0, H, Math.max(1.2, s / (N ? 24 : 34)), N ? '#ff4d6d' : '#e0403a');
        break;
      }
      case 'skyscraper': {
        const H = lm.h;
        if (lm.style === 'citic') { // 中信广场：裙楼 + 两座公寓塔 + 主塔（双桅杆）
          box(-100, -100, 100, 100, 0, 18, N ? [80, 88, 104] : [216, 214, 210], null);
          for (const du of [-62, 62]) { box(du - 17, 30, du + 17, 64, 18, 120, N ? [96, 104, 122] : [224, 220, 210], null); lit(du - 17, 64, du + 17, 64, 22, 116, 14, 4); }
          box(-24, -60, 24, -12, 18, 322, N ? [70, 92, 120] : [196, 210, 220], null, { lines: function (fc, q) { if (s < 16) return; ctx.strokeStyle = N ? 'rgba(255,214,140,0.45)' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); for (let t = 0.1; t < 1; t += 0.1) { ctx.moveTo(q[0][0] + (q[1][0] - q[0][0]) * t, q[0][1] + (q[1][1] - q[0][1]) * t); ctx.lineTo(q[3][0] + (q[2][0] - q[3][0]) * t, q[3][1] + (q[2][1] - q[3][1]) * t); } ctx.stroke(); } });
          hip(-24, -60, 24, -12, 322, 340, N ? [120, 130, 150] : [176, 186, 196]);
          for (const du of [-10, 10]) { line(du, -36, 330, du, -36, H, N ? '#c8d0dc' : '#8a929c', Math.max(1, s / 30)); if (N) dot(du, -36, H, 1.8, '#ff4d4d'); }
        } else if (lm.style === 'west') { // 西塔：圆角三角形玻璃筒 + 斜交网格
          const tri = function (sc) { const o = []; for (let k = 0; k < 18; k++) { const t = k / 18 * Math.PI * 2; const r = 33 * sc * (1 + 0.13 * Math.cos(3 * t)); o.push(T(Math.cos(t) * r, Math.sin(t) * r)); } return o; };
          const segs = 6;
          for (let k = 0; k < segs; k++) { const h0 = H * k / segs, h1 = H * (k + 1) / segs, sc0 = 1 - 0.12 * k / segs, sc1 = 1 - 0.12 * (k + 1) / segs; const c = T(0, 0); frustumRings(ctx, pj, tri(sc0), tri(sc1), h0 * E, h1 * E, N ? [60, 90, 130] : [168, 200, 226], c[0], c[1], k < segs - 1); }
          if (s >= 16) { ctx.strokeStyle = N ? 'rgba(160,210,255,0.55)' : 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1; for (let k = 0; k < 10; k++) { const a0 = k / 10 * Math.PI * 2; ctx.beginPath(); for (let q = 0; q <= 20; q++) { const t = q / 20, a = a0 + t * 1.2 * (k % 2 ? 1 : -1); if (Math.cos(a) + Math.sin(a) < -0.2) continue; const r = 33 * (1 - 0.12 * t); const w = T(Math.cos(a) * r, Math.sin(a) * r), p = pj(w[0], w[1], H * t * E); if (q) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); } ctx.stroke(); } }
          if (N) dot(0, 0, H, 2, '#ff4d4d');
        } else if (lm.style === 'taipei101') { // 台北101：裙楼 + 截头方锥基座 + 8 节外倾「竹节」 + 顶部与塔尖
          const kh = H / 508, col = N ? [62, 96, 100] : [146, 188, 184], q2 = function (w) { return Rc(-w, -w, w, w); };
          box(-62, -48, 62, 48, 0, 58 * kh, N ? [80, 88, 104] : [214, 214, 208]);
          frustumRings(ctx, pj, q2(32), q2(25), 0, 92 * kh * E, col, lm.x, lm.y, false);
          for (let k = 0; k < 8; k++) { const h0 = 92 + k * 32.5; frustumRings(ctx, pj, q2(22), q2(28), h0 * kh * E, (h0 + 32.5) * kh * E, k % 2 ? col : U.shade(col, 1.07), lm.x, lm.y, false); }
          frustumRings(ctx, pj, q2(18), q2(12), 352 * kh * E, 392 * kh * E, col, lm.x, lm.y, false);
          line(0, 0, 392 * kh, 0, 0, H, N ? '#c8d0dc' : '#8a929c', Math.max(1, s / 26));
          if (N) dot(0, 0, H, 2, '#ff4d4d');
        } else if (lm.style === 'jinmao') { // 金茂大厦（1999，420.5 m）：宝塔式逐段收分的银灰色塔身，顶部尖塔
          const kh = H / 420.5, col = N ? [92, 106, 128] : [184, 192, 202];
          box(-42, -42, 42, 42, 0, 24 * kh, N ? [80, 88, 104] : [212, 210, 204]);
          let h0 = 24, w = 27;
          for (let k = 0; k < 10; k++) {
            const th = 52 * Math.pow(0.86, k), w1 = w - 1.6;
            frustumRings(ctx, pj, Rc(-w, -w, w, w), Rc(-w1, -w1, w1, w1), h0 * kh * E, (h0 + th) * kh * E, k % 2 ? col : U.shade(col, 1.05), lm.x, lm.y, false);
            eaveR(-w1, -w1, w1, w1, 2.2, (h0 + th - 3) * kh, (h0 + th) * kh, U.shade(col, 1.12));
            h0 += th; w = w1 - 0.8;
          }
          hip(-w, -w, w, w, h0 * kh, (h0 + 40) * kh, U.shade(col, 1.08));
          line(0, 0, (h0 + 40) * kh, 0, 0, H, N ? '#d8e2f0' : '#8a929c', Math.max(1, s / 28));
          if (N) dot(0, 0, H, 2, '#ff4d4d');
        } else if (lm.style === 'swfc') { // 上海环球金融中心（2008，492 m）：方形底座两侧以弧面收成一条斜线，顶部梯形开口
          const kh = H / 492, col = N ? [74, 98, 132] : [176, 198, 218], segs = 8;
          for (let k = 0; k < segs; k++) {
            const t0 = k / segs, t1 = (k + 1) / segs, f = function (t) { return 29 * (1 - 0.88 * Math.pow(t, 1.3)); };
            frustumRings(ctx, pj, Rc(-29, -f(t0), 29, f(t0)), Rc(-29, -f(t1), 29, f(t1)), t0 * 492 * kh * E, t1 * 492 * kh * E, col, lm.x, lm.y, k < segs - 1);
          }
          if (s >= 12) { // 顶部开口：两个可见立面上画出透空的梯形
            const sky = N ? 'rgba(20,28,44,0.9)' : 'rgba(226,236,246,0.95)';
            for (const sv of [-1, 1]) {
              if (!(depth(0, sv) > 0)) continue;
              const vv = sv * 29 * (1 - 0.88 * Math.pow(0.93, 1.3)), P = function (u, h) { const q = T(u, vv); return pj(q[0], q[1], h * kh * E); };
              fillPts(ctx, [P(-20, 440), P(20, 440), P(14, 475), P(-14, 475)], sky);
            }
          }
          if (N) dot(0, 0, H, 2, '#ff4d4d');
        } else if (lm.style === 'shtower') { // 上海中心大厦（2015，632 m）：圆角三角形平面，逐段收分并扭转约 120°
          const kh = H / 632, segs = 9, col = N ? [70, 100, 136] : [176, 202, 222];
          const ring = function (sc, rot) { const o = []; for (let k = 0; k < 18; k++) { const t = k / 18 * Math.PI * 2 + rot; const r = 36 * sc * (1 + 0.12 * Math.cos(3 * (t - rot))); o.push(T(Math.cos(t) * r, Math.sin(t) * r)); } return o; };
          box(-48, -48, 48, 48, 0, 30 * kh, N ? [80, 88, 104] : [214, 214, 210]);
          for (let k = 0; k < segs; k++) {
            const t0 = k / segs, t1 = (k + 1) / segs, h0 = 30 + t0 * 550, h1 = 30 + t1 * 550;
            frustumRings(ctx, pj, ring(1 - 0.45 * t0, t0 * Math.PI * 2 / 3), ring(1 - 0.45 * t1, t1 * Math.PI * 2 / 3), h0 * kh * E, h1 * kh * E, k % 2 ? col : U.shade(col, 1.04), lm.x, lm.y, k < segs - 1);
          }
          const top = ring(0.55, Math.PI * 2 / 3), c0 = T(0, 0);
          frustumRings(ctx, pj, top, ring(0.45, Math.PI * 2 / 3 + 0.2), 580 * kh * E, H * E, U.shade(col, 1.1), c0[0], c0[1], false);
          if (N) dot(0, 0, H, 2, '#ff4d4d');
        } else { // 东塔：方形分段收分，白色竖向陶板（其他城市的超高层按高度与占地等比缩放）
          const kh = H / 530, kw = Math.min(1.2, (lm.w || 78) / 78);
          const tiers = [[38, 0, 160], [36, 160, 330], [33, 330, 470], [29, 470, 515]];
          // 裙楼（占地足够时）与塔冠亮带
          if ((lm.w || 78) >= 90) box(-hw * 0.48, -hd * 0.48, hw * 0.48, hd * 0.48, 0, Math.min(36, 30 * kh * 1.6), N ? [80, 88, 104] : [216, 216, 212], null);
          for (const t of tiers) box(-t[0] * kw, -t[0] * 0.9 * kw, t[0] * kw, t[0] * 0.9 * kw, t[1] * kh, t[2] * kh, N ? [80, 92, 112] : [214, 222, 230], null, { lines: function (fc, q) { if (s < 16) return; ctx.strokeStyle = N ? 'rgba(255,214,140,0.4)' : 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1; ctx.beginPath(); for (let k = 0.08; k < 1; k += 0.14) { ctx.moveTo(q[0][0] + (q[1][0] - q[0][0]) * k, q[0][1] + (q[1][1] - q[0][1]) * k); ctx.lineTo(q[3][0] + (q[2][0] - q[3][0]) * k, q[3][1] + (q[2][1] - q[3][1]) * k); } ctx.stroke(); } });
          box(-22 * kw, -20 * kw, 22 * kw, 20 * kw, 515 * kh, H, N ? [110, 120, 140] : [196, 204, 214]);
          box(-29 * kw, -26.1 * kw, 29 * kw, 26.1 * kw, 505 * kh, 515 * kh, N ? [150, 170, 200] : [238, 242, 246]);   // 塔冠亮带
          if (N) dot(0, 0, H, 2, '#ff4d4d');
        }
        break;
      }
      case 'opera': { // 广州大剧院：两块“圆润双砾”
        const facet = N ? [92, 98, 110] : [214, 214, 210];
        const pebble = function (cu, cv, r0, h, n, rot) { const c = T(cu, cv); frustumRings(ctx, pj, NG(cu, cv, r0, n, rot, r0 * 0.78), NG(cu + 6, cv - 4, r0 * 0.62, n, rot + 0.3, r0 * 0.48), 0, h * 0.75 * E, facet, c[0], c[1], true); const top = NG(cu + 6, cv - 4, r0 * 0.62, n, rot + 0.3, r0 * 0.48); const t2 = T(cu + 10, cv - 6); pyramidN(ctx, pj, top, t2[0], t2[1], h * 0.75 * E, h * E, U.shade(facet, 1.05)); };
        pebble(-30, 0, 62, 42, 7, 0.2);
        pebble(62, 38, 32, 26, 6, 0.6);
        lit(-80, 30, 20, 40, 3, 12, 1, 8);
        break;
      }
      case 'box': { // 广东省博物馆：“宝盒”
        if (lm.style === 'pompidou') { // 蓬皮杜中心：外露的彩色设备管道（蓝：空调，绿：给水，黄：电气，红：交通）与外挂自动扶梯
          box(-83, -30, 83, 30, 0, 42, N ? [96, 104, 118] : [228, 230, 232], null, { lines: function (fc, q) { if (s < 16) return; const cols = ['#2f6fb6', '#2e9b55', '#e8c22c', '#d9412f']; ctx.lineWidth = Math.max(0.8, s / 60); ctx.globalAlpha = 0.7; for (let k = 0; k < 8; k++) { const t = (k + 0.5) / 8; ctx.strokeStyle = cols[k % 4]; ctx.beginPath(); ctx.moveTo(q[0][0] + (q[1][0] - q[0][0]) * t, q[0][1] + (q[1][1] - q[0][1]) * t); ctx.lineTo(q[3][0] + (q[2][0] - q[3][0]) * t, q[3][1] + (q[2][1] - q[3][1]) * t); ctx.stroke(); } ctx.globalAlpha = 1; } });
          lit(-83, 30, 83, 30, 3, 40, 5, 12);
          line(-78, 31, 3, 70, 31, 41, '#d9412f', Math.max(1.4, s / 24));
          break;
        }
        box(-40, -40, 40, 40, 0, 7, N ? [60, 64, 72] : [120, 124, 130], null);
        box(-58, -58, 58, 58, 7, 42, N ? [70, 72, 80] : [96, 96, 100], N ? [90, 92, 100] : [150, 150, 156], { lines: function (fc, q) { if (s < 16) return; ctx.strokeStyle = N ? 'rgba(220,180,90,0.35)' : 'rgba(220,200,160,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); for (let t = 0.12; t < 1; t += 0.18) { ctx.moveTo(q[0][0] + (q[3][0] - q[0][0]) * t, q[0][1] + (q[3][1] - q[0][1]) * t); ctx.lineTo(q[1][0] + (q[2][0] - q[1][0]) * t, q[1][1] + (q[2][1] - q[1][1]) * t); } ctx.stroke(); } });
        break;
      }
      case 'library': { // 广州图书馆：“之”字形层叠
        if (lm.style === 'bnf') { // 法国国家图书馆：木质平台四角的四座 L 形玻璃塔楼（79 m，形如打开的书），中央为下沉花园
          const a = hw - 6, b = hd - 6, L = Math.min(60, hw * 0.4), t = 18, gC = N ? [74, 104, 140] : [186, 208, 226];
          box(-hw, -hd, hw, hd, 0, 5, N ? [104, 92, 80] : [196, 170, 140]);
          if (detail) trees(26, 91, function (u, v) { return Math.abs(u) > hw - 60 || Math.abs(v) > hd - 50; });
          const parts = [];
          for (const q of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const cu = q[0] * a, cv = q[1] * b;
            parts.push([cu - q[0] * L * 0.3, cv - q[1] * L * 0.3, function () {
              box(Math.min(cu, cu - q[0] * L), Math.min(cv, cv - q[1] * t), Math.max(cu, cu - q[0] * L), Math.max(cv, cv - q[1] * t), 5, 79, gC, null);
              box(Math.min(cu, cu - q[0] * t), Math.min(cv - q[1] * t, cv - q[1] * L), Math.max(cu, cu - q[0] * t), Math.max(cv - q[1] * t, cv - q[1] * L), 5, 79, gC, null);
            }]);
          }
          ordered(parts);
          break;
        }
        const c1 = N ? [96, 100, 112] : [206, 200, 188];
        box(-62, -36, 10, 36, 0, 26, c1, null); box(-10, -36, 62, 36, 26, 50, c1);
        box(-62, -36, 10, 36, 26, 28, U.shade(c1, 0.9)); lit(-62, 36, 10, 36, 3, 24, 4, 8); lit(-10, 36, 62, 36, 28, 48, 4, 8);
        break;
      }
      case 'mall': { // 天河城：商业裙楼——底层玻璃橱窗带、立面招牌带、退台屋顶与屋面设备
        const wall = N ? [86, 92, 110] : [224, 218, 206], gl = N ? [70, 96, 130] : [180, 204, 226];
        const u0 = -hw + 10, v0 = -hd + 10, u1 = hw - 10, v1 = hd - 10;
        box(u0, v0, u1, v1, 0, 32, wall, null, { lines: function (fc, q) { if (s < 16) return; const L = function (t) { ctx.beginPath(); ctx.moveTo(q[0][0] + (q[3][0] - q[0][0]) * t, q[0][1] + (q[3][1] - q[0][1]) * t); ctx.lineTo(q[1][0] + (q[2][0] - q[1][0]) * t, q[1][1] + (q[2][1] - q[1][1]) * t); ctx.stroke(); }; ctx.strokeStyle = N ? 'rgba(150,180,220,0.45)' : 'rgba(150,175,205,0.55)'; ctx.lineWidth = Math.max(2, s / 14); L(0.9); ctx.strokeStyle = N ? 'rgba(255,200,120,0.55)' : 'rgba(200,90,70,0.55)'; ctx.lineWidth = Math.max(1.5, s / 22); L(0.42); } });
        box(u0, v0, u1, v1, 0, 6, gl, null);
        lit(u0, v1, u1, v1, 8, 30, 5, 14);
        box(u0 + 24, v0 + 24, u1 - 24, v1 - 24, 32, 38, U.shade(wall, 0.96));
        box(-30, -30, 30, 30, 38, 46, N ? [110, 120, 140] : [196, 210, 224]);
        for (const d of [[-1, -1], [1, 1]]) box(d[0] * 45 - 8, d[1] * 40 - 6, d[0] * 45 + 8, d[1] * 40 + 6, 38, 41, N ? [70, 76, 88] : [190, 192, 196]);
        break;
      }
      case 'conference': { // 白云国际会议中心：依山而建的两组白色长楼，立面为彩色竖向遮阳板（细密、柔和），底层玻璃
        const wall = N ? [86, 92, 106] : [232, 232, 228], gl = N ? [70, 96, 130] : [186, 208, 228];
        const louvres = { lines: function (fc, q) { if (s < 16) return; const cols = ['#d94f3d', '#f0a72b', '#2f6fb6', '#16a085', '#8e44ad']; const n = Math.max(16, Math.round(s * 0.8)); ctx.globalAlpha = N ? 0.55 : 0.7; ctx.lineWidth = Math.max(0.8, s / 70); for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; ctx.strokeStyle = cols[(k * 3 + (k >> 2)) % 5]; ctx.beginPath(); ctx.moveTo(q[0][0] + (q[1][0] - q[0][0]) * t, q[0][1] + (q[1][1] - q[0][1]) * t); ctx.lineTo(q[3][0] + (q[2][0] - q[3][0]) * t, q[3][1] + (q[2][1] - q[3][1]) * t); ctx.stroke(); } ctx.globalAlpha = 1; } };
        const u0 = -hw + 20, u1 = hw - 20, v0 = -hd + 30, v1 = hd - 30, um = (u0 + u1) / 2;
        ordered([
          [(u0 + um) / 2 - 4, 0, function () { box(u0, v0, um - 8, v1, 0, 6, gl, null); box(u0, v0, um - 8, v1, 6, 34, wall, null, louvres); }],
          [(um + u1) / 2 + 4, 0, function () { box(um + 8, v0 + 6, u1, v1 - 6, 0, 6, gl, null); box(um + 8, v0 + 6, u1, v1 - 6, 6, 30, wall, null, louvres); }],
        ]);
        break;
      }
      case 'concert': { // 星海音乐厅：双曲抛物面屋顶
        poly([T(-58, -26), T(56, -38), T(48, 36), T(-52, 30)], 0, 8, N ? [88, 96, 110] : [236, 238, 240], null);
        lit(-52, 30, 48, 36, 1, 7, 1, 8);
        const P = [T(-58, -26), T(56, -38), T(48, 36), T(-52, 30)].map(function (p, k) { return pj(p[0], p[1], [8, 32, 8, 24][k] * E); });
        fillPts(ctx, [P[0], P[1], P[2]], N ? '#9fb2c8' : '#f7f8fa');
        fillPts(ctx, [P[0], P[2], P[3]], N ? '#7d90a8' : '#dfe4ea');
        break;
      }
      case 'gallery': { // 广东美术馆：白色多面体
        poly(NG(0, 0, 46, 5, -Math.PI / 2), 0, 14, white, U.shade(white, 0.96));
        poly(NG(6, -4, 22, 4, Math.PI / 4), 14, 22, white, U.shade(white, 1.02));
        break;
      }
      default: box(-hw * 0.6, -hd * 0.6, hw * 0.6, hd * 0.6, 0, 12, [214, 196, 172]); break;
    }
  };
  // ---------------- 分析图层（热力格） ----------------
  // 片区吸引的出行分到各格（按与 sim.js 相同的用地权重），用于「设施出行需求」与「地铁服务缺口」图层
  Renderer.prototype.cellWeights = function (q) {
    const city = this.game.city, LU = CM.LU, N = city.N, w = new Float32Array(N);
    const fn = this.game.model.fn, excl = fn ? fn.excl : null;
    for (let c = 0; c < N; c++) {
      const pc = city.pop[c], jc = city.jobs[c], L = city.lu[c], com = L === LU.COM || L === LU.MIX;
      if (q === 'hw') w[c] = jc;
      else if (q === 'all') w[c] = pc + jc;
      else if (excl && excl[c]) w[c] = 0;
      else if (q === 'sc') w[c] = pc * 0.25 + (L === LU.INST ? jc * 1.2 : 0);
      else if (q === 'sh') w[c] = jc * (com ? 1 : (L === LU.RES ? 0.5 : (L === LU.IND ? 0.1 : 0.3))) + pc * 0.05;
      else if (q === 'md') w[c] = (L === LU.INST ? jc * 0.5 : 0) + (com ? jc * 0.05 : 0) + pc * 0.03;
      else if (q === 'lz') w[c] = (city.isPark[c] || L === LU.PARK ? 400 * city.landFrac[c] : 0) + (L === LU.HILL ? 60 * city.landFrac[c] : 0) + (com ? jc * 0.25 : 0) + pc * 0.12 + (L === LU.LANDMARK ? 200 : 0);
    }
    return w;
  };
  Renderer.prototype.zoneToCells = function (zv, w) {
    const model = this.game.model, out = new Float32Array(this.game.city.N);
    for (let z = 0; z < model.Z; z++) {
      const cs = model.zoneCells[z]; let s = 0;
      for (const c of cs) s += w[c];
      if (!(s > 0) || !(zv[z] > 0)) continue;
      for (const c of cs) out[c] = zv[z] * w[c] / s;
    }
    return out;
  };
  // 城市发展。滚动变化保留地块级正负值，不能把当期发展意愿画成已经迁入的人口。
  const DEV = Renderer.DEV_LEGEND = {
    pop: { colors: ['#c84450','#f2d7cf','#eff1ed','#85ccb0','#10785d'], labels: ['减少','增加'] },
    jobs: { colors: ['#c84450','#f2d7cf','#eff1ed','#88bdf0','#205cbf'], labels: ['减少','增加'] },
    pull: { colors: ['#c84450','#f2d7cf','#eff1ed','#b799e2','#6e32bb'], labels: ['减少','增加'] },
    land: { colors: ['#c57818'], bins: ['新开发街区'] },
    potential: { colors: ['#a7dccc','#3b9fb2','#3346a8'], labels: ['低','高'] },
    sites: { colors: ['#d3a03c','#c2672b','#467acb','#138477'], bins: ['准备施工','基础施工','主体施工','封顶装修'] },
    centers: { colors: ['#138477','#3765c1','#8132aa'], bins: ['新兴中心','城市副中心','主中心'] }
  };
  function devBuildable(city,c) {
    const lu=city.lu[c];
    return lu!==LU.WATER && lu!==LU.HILL && lu!==LU.PARK && lu!==LU.AIRPORT && lu!==LU.LANDMARK &&
      (!city.landFrac || city.landFrac[c]*(1-(city.taken?.[c]||0))>.2) && !city.cellLocked?.(c);
  }
  function buildStage(s) {
    return s.planned ? 0 : s.progress<.22 ? 1 : s.progress>=.84 || s.age+1>=s.months ? 3 : 2;
  }
  // 一次遍历计算色阶及片区净变化。历史基准的 4×4 方块只有合计，按每格均值着色。
  Renderer.prototype.developmentHeat = function(g) {
    const city=g.city, W=city.W, H=city.H, N=W*H, opt=this.layerOpt, key=opt.devK;
    const oldBasis=opt.devB==='era'||opt.devB==='start';
    const years=Number(opt.devYears)||1;
    const values=new Float32Array(N), labels=[];
    const scale=this.devScale={key,any:false,full:1,min:.01,months:0,preview:false,plan:false};
    const legend=DEV[key]||DEV.pop;
    const en=CM.I18n?.get()==='en';
    const add=(x,y,text,kind,weight=1)=>{
      if(Number.isFinite(x+y))labels.push({x,y,text,kind,weight});
    };
    let colors=legend.colors, plan=null;
    if (key==='centers') {
      const centers=CM.Urban?.centers?.(g) || g.metroPull?.()?.centers || [];
      const meters=CFG.CELL_M;
      for(const p of centers){
        const rank=U.clamp(p.level|0,1,3), radius=(680+rank*420)/meters;
        const rankName=en?['Emerging center','Secondary center','Main center'][rank-1]:legend.bins[rank-1];
        add(p.x,p.y,String(p.name||'').replace(/（.*）/,'')+' · '+rankName,'center'+rank,rank*10+(p.k||0));
        for(let y=Math.max(0,Math.floor(p.y-radius));y<Math.min(H,p.y+radius);y++)
          for(let x=Math.max(0,Math.floor(p.x-radius));x<Math.min(W,p.x+radius);x++){
            const c=y*W+x, d=Math.hypot(x+.5-p.x,y+.5-p.y)/radius;
            if(d<1 && city.lu[c]!==LU.WATER && !city.cellLocked?.(c)){
              // 整数存层级，小数存到中心的归一化距离。
              values[c]=Math.max(values[c],rank+.99*(1-d));scale.any=true;
            }
          }
      }
    } else if(key==='sites'){
      const tiles=new Map();
      for(const [c,site] of CM.Urban?.sites?.(g)||[]){
        if(!devBuildable(city,c))continue;
        const stage=buildStage(site);
        values[c]=stage+1;scale.any=true;
        const k=Math.floor(c%W/6)+Math.ceil(W/6)*Math.floor(c/W/6), rank=(site.newLand?1:0)+(site.planned ? .1 : .3)+U.hash2(c,3,63)*.3;
        if(!tiles.has(k)||tiles.get(k).rank<rank)tiles.set(k,{c,stage,site,rank});
      }
      for(const {c,site,stage,rank} of tiles.values()){
        const phase=en?['Site preparation','Foundations','Structure','Fitting out'][stage]:legend.bins[stage];
        const text=phase+(site.planned?'':' · '+U.fmtPct(U.clamp(site.progress,0,1),0));
        add(c%W+.5,Math.floor(c/W)+.5,text,'site'+stage,rank);
      }
    } else {
      const basis=oldBasis && key!=='pull' && key!=='potential';
      const land=key==='land', jobs=key==='jobs' || key==='pull'&&opt.devLed==='jobs';
      const area=CFG.CELL_M*CFG.CELL_M/1e6;
      const byRegion=new Float64Array(city.regions.length);
      if(basis){
        const dv=CM.Eras?.change(g,opt.devB,key);
        if(dv){
          scale.months=Math.max(0,g.ym()-U.ymIndex(dv.base.y,dv.base.m));
          const {bs,bw,bh,v}=dv;
          for(let y=0;y<H;y++){
            const fy=U.clamp((y+.5)/bs-.5,0,bh-1),j=Math.floor(fy),b=Math.min(j+1,bh-1),dy=fy-j;
            for(let x=0;x<W;x++){
              const fx=U.clamp((x+.5)/bs-.5,0,bw-1),i=Math.floor(fx),a=Math.min(i+1,bw-1),dx=fx-i;
              values[y*W+x]=land ? Math.max(0,v[Math.floor(y/bs)*bw+Math.floor(x/bs)]) :
                ((v[j*bw+i]*(1-dx)+v[j*bw+a]*dx)*(1-dy)+(v[b*bw+i]*(1-dx)+v[b*bw+a]*dx)*dy)/(bs*bs);
            }
          }
        }
      } else if(key!=='potential'){
        const history=CM.Urban?.changes?.(g,years);
        scale.months=history?.months||0;
        const field=key==='pull'?(jobs?'ledJobs':'ledPop'):key;
        const raw=history?.[field];
        if(raw)for(let c=0;c<N;c++){
          const v=raw[c];
          if(!Number.isFinite(v)||!v)continue;
          values[c]=land ? Math.max(0,v) : v;
          byRegion[city.region[c]]+=v*(land?area:1);
        }
      }
      const preview=scale.preview=key==='pull' && !scale.months;
      if(preview||key==='potential'){
        const pull=g.metroPull?.(), field=preview?pull?.field:pull?.potential;
        if(preview)colors=['#eadffd','#985fcf','#6e32bb'];
        for(let c=0;c<N;c++){
          const v=field?.[c];
          if(!(v>.01)||!devBuildable(city,c))continue;
          values[c]=U.clamp(v,0,1);scale.any=true;
        }
        for(const p of pull?.top||[]){
          const raw=preview?p.stage:p.type, note=CM.Urban?.text?.(raw)||raw;
          add(p.x,p.y,p.name+(note?' · '+note:''),preview?'pull':'plan',p.k);
        }
      } else {
        if(land)scale.any=values.some(v=>v>0);
        else{
          const nonzero=[];
          for(const value of values)if(Math.abs(value)>=.001)nonzero.push(Math.abs(value));
          nonzero.sort((a,b)=>a-b);
          scale.full=Math.max(key==='pull'?8:20,nonzero[Math.floor(nonzero.length*.95)]||0);
          scale.min=Math.max(.5,.025*scale.full);
          scale.any=nonzero.length>0&&nonzero[nonzero.length-1]>=scale.min;
        }
        if(!scale.any && basis)plan=CM.Eras?.devPlan(g);
        if(plan){
          scale.plan=true;
          for(const p of plan.list)add(p.x,p.y,p.name+' ×'+p.f.toFixed(1),'plan',p.f);
        }else if(scale.any){
          if(basis)for(const r of CM.Eras?.regionChange(g,opt.devB)?.list||[])byRegion[r.k]=land?r.dl:jobs?r.dj:r.dp;
          for(let k=0;k<byRegion.length;k++){
            const rg=city.regions[k], v=byRegion[k];
            if(!rg || (land ? v<area*.5 : Math.abs(v)<Math.max(5,scale.min)))continue;
            const fmt=land?U.fmtNum(v,2)+' km²':U.fmtPeople(Math.abs(v))+(en?(jobs?' jobs':' residents'):(jobs?' 岗位':' 人'));
            const name=String(rg.name).replace(/（.*）/,'');
            add(rg.cx,rg.cy,name+(v<0?' −':' +')+fmt,v<0?'down':key==='pull'?'pull':jobs?'jobs':land?'land':'up',Math.abs(v));
          }
        }
      }
    }
    labels.sort((a,b)=>b.weight-a.weight);
    this.devLabels=labels;
    const rgb=colors.map(color=>U.hex2rgb(color));
    const ramp=rgb.map((v,i)=>[i/Math.max(1,rgb.length-1),v]);
    return {key,scale,values,plan,rgb,ramp};
  };

  Renderer.prototype.buildHeat = function () {
    if (CM.Analysis?.buildHeat(this)) return;
    const g = this.game, city = g.city, model = g.model, W = city.W, H = city.H, LO = this.layerOpt, lay = this.layer;
    // 缓存绑定所选日型已发布的结果，读档或重新结算后即使月份未变也能刷新。
    const access = lay === 'gap' ? model.results?.[LO.gapDt]?.per || model.facDaily?.[LO.gapDt] :
      lay === 'cover' ? (CM.Analysis ? CM.Analysis.access(this) : model.net) : null;
    const flowTime = lay==='flow' && CM.Analysis ? CM.Analysis.when(this) : null;
    const dyn = lay === 'fac' || lay === 'gap' || lay === 'flow' || lay === 'mshare';
    const key = (flowTime ? flowTime.key : '') + (lay==='jobs'?LO.jobsView:lay==='gap'?model.version:'') + ':' + this.themeName + ':' + AX.flag() + ':' + lay + ':' + city.version + ':' + g.clock.y + ':' + g.clock.m + ':' + (lay === 'cover' ? g.netVersion + ':' + LO.cover : '') + (lay === 'bgt' ? LO.bgK + ':' + LO.bgDt + ':' + model.version : '') + (lay === 'fac' ? LO.facP + ':' + LO.facDt : '') + (lay === 'gap' ? LO.gapDt + ':' + g.netVersion : '') + (lay === 'mshare' ? LO.shareDt : '') + (lay === 'dev' ? [city.uid,LO.devK,LO.devB,LO.devYears,LO.devLed,g.eraBase?.id,g.urbanState?.last,g.netVersion,g.opsVersion,g.fleet?.ver,model.dailyStale?0:model.version,city.lockVer,city.unlockAll,CM.I18n?.get()].join(':') : '') + (dyn ? ':' + model.cycles + ':' + (model.settled ? 's' : '') : '');
    const old = this.heatLayers.get(lay);
    if (old && old.key === key && old.access === access && (lay !== 'dev' || this.devScale)) { this.heat = old.cv; this.heatKey = key; return; }
    this.heatKey = key;
    this.heat = old && old.cv.width === W && old.cv.height === H ? old.cv : makeCanvas(W, H);
    const ctx = this.heat.getContext('2d');
    const img = ctx.createImageData(W, H), d = img.data;
    const acc = lay==='cover' ? (CM.Analysis ? access : model.net?.acc) : model.net?.acc;
    // 设施出行需求：片区吸引（按目的）分到各格；全部目的时按主要目的着色
    let facCell = null, facDom = null, gapCell = null;
    const TR = CFG.trips, PK = TR.keys;
    const fd = dyn ? model.facData(lay === 'gap' ? LO.gapDt : lay === 'mshare' ? LO.shareDt : LO.facDt) : null;
    if (lay === 'fac' && fd) {
      const Z = model.Z;
      const list = LO.facP === 'all' ? ['sc', 'sh', 'md', 'lz'] : [LO.facP];   // 全部 = 设施类出行（上学、购物、医疗、休闲）；通勤按岗位，单独查看
      facCell = new Float32Array(city.N); facDom = new Int8Array(city.N).fill(-1);
      const best = new Float32Array(city.N);
      for (const q of list) {
        const qi = PK.indexOf(q);
        let zv;
        if (q === 'hb') {   // 枢纽接驳：城市一端（出发与到达的片区），按需求表中的接驳出行
          zv = new Float32Array(Z); const od = model.od, t5 = od.t[5];
          const mult = LO.facDt === 'we' ? model.weekendMult(model.year)[5] : 1;
          for (let i = 0; i < Z; i++) for (let k = od.start[i]; k < od.start[i + 1]; k++) zv[i] += 2 * t5[k] * mult;
        } else zv = fd.dest.subarray(qi * Z, qi * Z + Z);
        const cv = this.zoneToCells(zv, this.cellWeights(q));
        for (let c = 0; c < city.N; c++) { facCell[c] += cv[c]; if (cv[c] > best[c]) { best[c] = cv[c]; facDom[c] = qi; } }
      }
    }
    const feeders = lay === 'cover' && LO.cover==='access' && CM.MobilityUI ? CM.MobilityUI.feederModes(model,acc) : null;
    if (lay === 'gap') {
      // 全部出发与片区详情共用四时段出发量。旧档设施汇总缺失时仍可从已发布的交通结果读取。
      let trips = fd?.trips;
      if (trips?.length !== model.Z && CM.Mobility && model.results?.[LO.gapDt]) {
        trips = Float32Array.from({length:model.Z}, (_,z)=>CM.Mobility.zone(g,z,LO.gapDt).trips);
      }
      if (trips?.length === model.Z) gapCell = this.zoneToCells(trips, this.cellWeights('all'));
    }
    // 通勤时间（出行与通勤图层的底色）、乘地铁比例：按片区算比率，再在片区中心之间双线性插值；出行很少的片区不参与（比率没有意义）
    let rateAt = null, rateScale = null;
    // 背景交通（v2.9）：各片区居民的出行里乘铁路（或渡轮）的比例，颜色越深，地铁在这里面对的竞争越强
    const bgd = lay === 'bgt' && model.bgDaily ? model.bgDaily[LO.bgDt || 'avg'] : null;
    if (lay === 'flow' || lay === 'mshare' || (bgd && bgd.ready)) {
      const Z = model.Z, ZS = CFG.ZONE, zw = W / ZS, zh = H / ZS, zv = new Float32Array(Z).fill(-1), P0 = flowTime?.P || model.resultsFor('wd').per[0];
      if (lay === 'flow') { if (P0.zCW) for (let z = 0; z < Z; z++) if (P0.zCW[z] > 5) zv[z] = P0.zCT[z] / P0.zCW[z]; }
      else if (lay === 'bgt') { const zk = LO.bgK === 'ferry' ? bgd.zF : bgd.zR; for (let z = 0; z < Z; z++) if (bgd.trips[z] > 300) zv[z] = zk[z] / bgd.trips[z]; }
      else if (fd) for (let z = 0; z < Z; z++) if (fd.homeTrips[z] > 300) zv[z] = fd.homeMetro[z] / fd.homeTrips[z];
      const vals = []; let wSum = 0;
      for (let z = 0; z < Z; z++) if (zv[z] >= 0) { const w = lay === 'flow' ? P0.zCW[z] : lay === 'bgt' ? bgd.trips[z] : fd.homeTrips[z]; vals.push([zv[z], w]); wSum += w; }
      vals.sort(function (a, b) { return a[0] - b[0]; });
      const at = function (q) { let c = 0; for (const e of vals) { c += e[1]; if (c >= wSum * q) return e[0]; } return vals.length ? vals[vals.length - 1][0] : 0; };
      if (lay === 'flow') { const lo = Math.floor(at(0.1)), hi = Math.max(lo + 8, Math.ceil(at(0.9))); rateScale = { lo: lo, hi: hi }; }
      else rateScale = { lo: 0, hi: Math.max(0.05, Math.ceil(at(0.95) * 20) / 20) };
      rateAt = function (x, y) {
        const fx = U.clamp((x + 0.5) / ZS - 0.5, 0, zw - 1), fy = U.clamp((y + 0.5) / ZS - 0.5, 0, zh - 1), x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(zw - 1, x0 + 1), y1 = Math.min(zh - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
        let sum = 0, wt = 0;
        const add = function (i, j, w) { const v = zv[j * zw + i]; if (v >= 0) { sum += v * w; wt += w; } };
        add(x0, y0, (1 - tx) * (1 - ty)); add(x1, y0, tx * (1 - ty)); add(x0, y1, (1 - tx) * ty); add(x1, y1, tx * ty);
        return wt > 0.001 ? sum / wt : -1;
      };
    }
    const refreshLegend=lay==='dev'&&!this.devScale;
    const dev=lay==='dev'?this.developmentHeat(g):null;
    const stCol = function (k) { if (AX.enabled()) return U.hex2rgb(AX.category(k)); const hsh = (k * 2654435761) >>> 0; return [40 + (hsh & 127), 110 + ((hsh >> 7) & 100), 60 + ((hsh >> 14) & 140)]; };
    for (let c = 0; c < W * H; c++) {
      let col = null, a = 0;
      const p = city.pop[c] / 0.0625, jb = city.jobs[c] / 0.0625;
      if (lay === 'fac') {
        if (facCell) { const v = facCell[c] / 0.0625; if (v > 150) { const t = U.clamp(Math.sqrt(v / 40000), 0, 1); col = U.hex2rgb(AX.category(facDom[c], TR.color[PK[facDom[c]]] || '#888888')); a = 0.1 + 0.42 * t; } }
      } else if (lay === 'gap') {
        if (gapCell) { const v = gapCell[c] / 0.0625; if (v > 400) { const t = U.clamp(Math.sqrt(v / 60000), 0, 1); col = AX.ramp([[0, [255, 214, 170]], [0.5, [236, 112, 72]], [1, [180, 24, 34]]], t); a = 0.12 + 0.45 * t; } }
      } else if (feeders) {
        const mode = acc?.cellWalk[c]<=CFG.walk.maxAccessM ? 0 : feeders[city.zoneOf(c)] || -1;
        if (mode>=0 && city.lu[c]!==CM.LU.WATER && (p+jb>100 || !mode)) {
          col = U.hex2rgb(AX.category(mode,['#20936e','#287fc8','#9962c7','#ce7429'][mode])); a=mode ? 0.41 : 0.54;
        }
      } else if (lay === 'cover' && LO.cover === 'station') {
        const w = acc ? acc.cellWalk[c] : Infinity, k = acc ? acc.cellStation[c] : -1;
        if (k >= 0 && w <= CFG.walk.maxAccessM) { col = stCol(k); a = 0.42 - 0.18 * U.clamp(w / CFG.walk.maxAccessM, 0, 1); }
        else if (p > 4000) { col = [215, 48, 39]; a = U.clamp(0.1 + p / 120000, 0, 0.38); }
      } else if (lay === 'dev') {
        if(city.lu[c]===LU.WATER)continue;
        const {key,scale,plan,values,rgb,ramp}=dev;
        const v=values[c];
        if(plan){
          const w=plan.w[city.region[c]]||0;
          if(w>0){
            col=rgb[rgb.length-1];
            a=((c%W+Math.floor(c/W))%4<2 ? .35 : .16)*U.clamp(.5+w,0,1);
          }
        }else if(key==='centers'){
          if(v){col=rgb[Math.floor(v)-1];a=.18+.5*(v-Math.floor(v));}
        }else if(key==='sites'||key==='land'){
          if(v){col=rgb[key==='land'?0:v-1];a=.74;}
        }else if(Math.abs(v)>=scale.min){
          const t=Math.sqrt(Math.min(1,Math.abs(v)/scale.full));
          col=U.ramp(ramp,key==='potential'||scale.preview?t:.5+.5*Math.sign(v)*t);
          a=.2+.53*t;
        }
      } else if (rateAt) {
        if (p + jb > 300 && city.lu[c] !== CM.LU.WATER) {
          const x = c % W, v = rateAt(x, (c - x) / W);
          if (v >= 0 && lay === 'flow') { col = AX.ramp([[0, [64, 170, 120]], [0.5, [245, 200, 80]], [1, [205, 50, 50]]], U.clamp((v - rateScale.lo) / (rateScale.hi - rateScale.lo), 0, 1)); a = U.clamp(0.28 + Math.sqrt((p + jb) / 90000) * 0.3, 0, 0.55); }
          else if (v > 0.003 && lay === 'bgt') { const t = U.clamp(v / rateScale.hi, 0, 1); col = LO.bgK === 'ferry' ? AX.ramp([[0, [208, 238, 236]], [0.5, [80, 182, 176]], [1, [16, 110, 120]]], t) : AX.ramp([[0, [236, 228, 210]], [0.5, [214, 150, 80]], [1, [150, 70, 30]]], t); a = 0.12 + 0.42 * t; }
          else if (v >= 0 && lay !== 'bgt') { const t = U.clamp(v / rateScale.hi, 0, 1); col = AX.ramp([[0, [214, 232, 245]], [0.5, [90, 160, 220]], [1, [20, 70, 159]]], t); a = 0.16 + 0.42 * t; }
        }
      } else if (lay === 'pop') {
        // 浅色单色渐变、半透明（最高约 0.5），道路与地名仍清楚可见
        if (p > 200) { const t = U.clamp(Math.sqrt(p / 60000), 0, 1); col = AX.ramp([[0, [255, 226, 150]], [0.5, [249, 158, 76]], [1, [222, 84, 52]]], t); a = 0.12 + 0.4 * t; }
      } else if (this.layer === 'jobs') {
        const t = LO.jobsView === 'work' ? jb : LO.jobsView === 'homes' ? p : p + jb;
        if (t > 300) { const sh = LO.jobsView === 'work' ? 0 : LO.jobsView === 'homes' ? 1 : p / t; col = AX.mix([52, 104, 214], [240, 150, 60], sh); a = U.clamp(0.12 + 0.4 * Math.sqrt(t / 90000), 0, 0.5); }
      } else if (this.layer === 'cover') {
        const w = acc ? acc.cellWalk[c] : Infinity;
        const m = w / CFG.walk.mPerMin;
        if (m <= 5) { col = [27, 140, 70]; a = 0.5; }
        else if (m <= 10) { col = [90, 180, 100]; a = 0.42; }
        else if (m <= 15) { col = [160, 214, 130]; a = 0.36; }
        else if (p > 4000) { col = [215, 48, 39]; a = U.clamp(0.1 + p / 120000, 0, 0.38); }
      } else if (this.layer === 'region') {
        const rg = city.regions[city.region[c]];
        if (rg.scenic) { col = [120, 170, 110]; a = 0.25; }
        else if (city.cellLocked(c)) { col = [150, 150, 150]; a = 0.25; }
      }
      if (col) { col = AX.rgb(col); const o = c * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = a * 255; }
    }
    ctx.putImageData(img, 0, 0);
    this.heatRevision=(this.heatRevision||0)+1;
    this.heatLayers.set(this.layer, { key: key, access: access, cv: this.heat });
    // 图例写出色标的实际范围
    if (rateScale) { const S = this.rateScales || (this.rateScales = {}), was = S[lay]; S[lay] = rateScale; if ((!was || was.lo !== rateScale.lo || was.hi !== rateScale.hi) && CM.ui && CM.ui.layer === lay && CM.ui.renderDock) CM.ui.renderDock(); }
    if (lay === 'dev') {
      // 保留当前筛选控件的键盘焦点。图例只在月份或色阶有变化时重排。
      const sc=this.devScale, sig=[sc.key,LO.devB,LO.devYears,LO.devLed,sc.months,sc.preview,sc.plan,sc.any,Math.round(sc.full*100)].join(':');
      if(refreshLegend||sig!==this._devSig){
        this._devSig=sig;
        const ui=CM.ui;
        if(ui?.layer==='dev' && ui.renderDock){
          const root=ui.legendCard, active=document.activeElement, selector='select,button,input';
          const idx=root?.contains?.(active) ? Array.from(root.querySelectorAll(selector)).indexOf(active) : -1;
          const body=root?.querySelector?.('.lc-body'), y=body?.scrollTop||0;
          ui.renderDock();
          if(idx>=0 && !active.isConnected)root.querySelectorAll(selector)[idx]?.focus({preventScroll:true});
          if(y){const next=root.querySelector('.lc-body');if(next)next.scrollTop=y;}
        }
      }
    }
  };
  // 按当前视口避让，平面和透视使用同一投影。把文字矩形交给后面的车站名排版。
  Renderer.prototype.drawDevLabels = function (ctx, alpha = 1) {
    const rects=this._layerRects=[];
    this._layerRectsFor='dev';
    const list=this.devLabels;
    if(!list?.length)return;
    const col={up:'#147655',jobs:'#275dae',down:'#ae3843',land:'#945711',pull:'#703cb0',plan:'#3466a3',
      center1:'#136c62',center2:'#2853a4',center3:'#77329f',site0:'#855618',site1:'#a24b1e',site2:'#315eaa',site3:'#157461'};
    const tmp={}, limit=this.w<600?5:10;
    ctx.save();
    ctx.font='700 12px '+FONT;
    ctx.textAlign='center';ctx.textBaseline='middle';
    for(const label of list){
      const p=this.P(label.x,label.y,0,tmp);
      if(p.x<4||p.y<4||p.x>this.w-4||p.y>this.h-4)continue;
      const w=ctx.measureText(label.text).width+16;
      if(w>this.w-12)continue;
      const x=U.clamp(p.x,w/2+6,this.w-w/2-6), y=p.y>=42?p.y-21:p.y+21;
      const left=x-w/2,top=y-11;
      if(rects.some(b=>left<b[2]+6 && left+w>b[0]-6 && top<b[3]+5 && top+22>b[1]-5))continue;
      rects.push([left,top,left+w,top+22]);
      ctx.globalAlpha=.94*alpha;ctx.fillStyle=AX.color(col[label.kind]||col.plan);
      ctx.beginPath();ctx.arc(p.x,p.y,3.5,0,2*Math.PI);ctx.fill();
      ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(x,y);ctx.lineWidth=1.5;ctx.strokeStyle=ctx.fillStyle;ctx.stroke();
      ctx.beginPath();if(ctx.roundRect)ctx.roundRect(left,top,w,22,9);else ctx.rect(left,top,w,22);
      ctx.fill();ctx.lineWidth=1;ctx.strokeStyle='rgba(255,255,255,.6)';ctx.stroke();
      ctx.globalAlpha=alpha;ctx.fillStyle='#fff';ctx.fillText(label.text,x,y+.5);
      if(rects.length>=limit)break;
    }
    ctx.restore();
  };

  // 位图后备只需要平面正投影视口。圈外预绘与当前帧使用相同的分块边界。
  function flatRange(v, lvl, margin = 0) {
    const span = CHUNK_PX / lvl, dx = (v.x1 - v.x0) * margin, dy = (v.y1 - v.y0) * margin;
    const left = Math.max(0, Math.floor((v.x0 - dx) / span)), top = Math.max(0, Math.floor((v.y0 - dy) / span));
    const right = Math.ceil(Math.min(CFG.W, v.x1 + dx) / span), bottom = Math.ceil(Math.min(CFG.H, v.y1 + dy) / span);
    return { left, top, right, bottom, span, count: Math.max(0, right - left) * Math.max(0, bottom - top) };
  }
  const TILE_PX = (CHUNK_PX + 2) ** 2;
  Renderer.prototype.drawFlatTiles = function (ctx, queue, eff) {
    if (this.overviewJob) queue.push({ kind: 'o', d: 1 });
    if (this.overview) ctx.drawImage(this.overview, 0, 0, CFG.W, CFG.H);
    const v = { x0: -this.ox / this.z, y0: -this.oy / this.z, x1: (this.w - this.ox) / this.z, y1: (this.h - this.oy) / this.z };
    const need = eff * 0.85, prev = this.requestedLevel;
    let target = LEVELS.find(lvl => lvl >= need) || LEVELS[LEVELS.length - 1];
    // 缩放临界值附近留出回差，避免滚轮或双指轻微抖动时反复换档。
    if (prev && (target > prev ? need <= prev * 1.12 : need >= prev * 0.44)) target = prev;
    const cap = Math.floor(this.cacheLimit() / TILE_PX);
    while (target > LEVELS[0] && flatRange(v, target).count > cap) target /= 2;
    this.requestedLevel = target;
    const old = this.displayedLevel;
    const stage = old && old !== target && flatRange(v, old).count <= cap;
    const visit = (lvl, draw, request, margin = 0, priority = 0) => {
      const {left, right, top, bottom, span} = flatRange(v, lvl, margin), pad = 1 / lvl;
      let ready = true;
      for (let j = top; j < bottom; j++) for (let i = left; i < right; i++) {
        const key = lvl + ':' + i + ':' + j, tile = this.ground.get(key);
        if (tile) {
          tile.used = Math.max(tile.used, this.frame - (priority ? 1 : 0));
          if (draw) ctx.drawImage(tile.cv, i * span - pad, j * span - pad, span + 2 * pad, span + 2 * pad);
        }
        if (tile && !tile.stale) continue;
        ready = false;
        if (!request) continue;
        queue.push({kind:'g', key, lvl, ci:i, cj:j, ahead:!!priority,
          d:priority + Math.hypot((i + .5) * span - this.cam.cx, (j + .5) * span - this.cam.cy)});
      }
      return ready;
    };
    // 保护正在准备的块。新一档就绪前画上一档，不继续请求已过时的清晰度。
    const ready = visit(target, !stage, true);
    this.displayedLevel = stage && !ready ? old : target;
    if (stage) visit(this.displayedLevel, true, false);
    this.stats.rasterLevel = this.displayedLevel;
    this.stats.lodPreparing = !ready;
    if (!ready || this.interacting || this.cam.fly || this.cam.tween || this.game.pending || this.game.jumping || this.overviewJob) return;
    // 放大一档的中心、平移的一圈、缩小一档的周边。只占用设备剩余缓存。
    const at = LEVELS.indexOf(target), start = queue.length;
    if (at + 1 < LEVELS.length) visit(LEVELS[at + 1], false, true, -.2, 100);
    visit(target, false, true, .3, 200);
    if (at > 0) visit(LEVELS[at - 1], false, true, .8, 300);
    if (queue.length > start && this.cachePx > cap * TILE_PX * .75) {
      this.evict(cap * TILE_PX * .6, this.frame - 1);
      if (this.cachePx > cap * TILE_PX * .75) queue.length = start;
    }
  };

  // ---------------- 每帧绘制 ----------------
  // 图层在原有画布上先淡出、再淡入。每帧只绘制一个图层，照常跟随拖动、缩放与三维投影。
  Renderer.prototype.resetLayerFade = function () {
    this.layerTransition = null;
    this.layerOpacity = 1;
    this.layerFade = this.layer === 'none' ? 0 : 1;
  };
  Renderer.prototype.changeLayer = function (id, day) {
    const old = this.layer, o = this.layerOpt;
    const date = id === 'gap' && (day === 'we' || day === 'wd') ? day : o.gapDt;
    if (old === id && date === o.gapDt) return;
    // 连续操作从当前可见内容与透明度接续，保留最新选择，不排队播放。
    const prev = this.layerTransition;
    const out = prev && prev.elapsed < prev.outMs;
    const from = out ? prev.from : old;
    const opts = out ? prev.opts : {...o};
    const alpha = from === 'none' ? 0 : this.layerOpacity ?? 1;
    this.layer = id;
    if (id !== old) o.origin = null;
    o.gapDt = date;
    this.heatKey = '';
    this._facPx = this._facAreas = null;
    if (!this.game || CM.Settings?.reducedMotion?.()) { this.resetLayerFade(); return; }
    const reverse = from === id && (id !== 'gap' || opts.gapDt === date);
    const outMs = reverse ? 0 : alpha * (id === 'none' ? 175 : 105);
    const inMs = id === 'none' ? 0 : (reverse ? 1-alpha : 1) * (from === 'none' ? 200 : 155);
    if (outMs + inMs < 1) { this.resetLayerFade(); return; }
    // 同一帧内连续切换时，尚未画过的图层从透明起步，不能在下一次切换中被当作全亮的旧层。
    if (!outMs && !reverse) this.layerOpacity = 0;
    this.layerTransition = {from,opts,alpha,outMs,inMs,elapsed:0,base:this.layerFade||0,reverse};
  };
  Renderer.prototype.render = function (dt, ui) {
    const tr = this.layerTransition;
    if (!tr) return this.renderMapFrame(dt, ui);
    const id = this.layer, opts = this.layerOpt, duration = tr.outMs + tr.inMs;
    tr.elapsed += Math.min(50, Math.max(0,dt*1000));
    if (tr.elapsed >= duration || CM.Settings?.reducedMotion?.()) {
      this.resetLayerFade();
      return this.renderMapFrame(dt, ui);
    }
    const out = tr.elapsed < tr.outMs;
    this.layerFade = U.lerp(tr.base, id === 'none' ? 0 : 1, U.smooth(tr.elapsed/duration));
    this.layerOpacity = out ? tr.alpha * (1-U.smooth(tr.elapsed/tr.outMs)) :
      U.lerp(tr.reverse ? tr.alpha : 0, 1, U.smooth((tr.elapsed-tr.outMs)/tr.inMs));
    if (!out) return this.renderMapFrame(dt, ui);
    // 旧图只参与本帧绘制，选择、图例和命中测试立即使用目标状态。
    this.layer = tr.from; this.layerOpt = tr.opts;
    try { return this.renderMapFrame(dt, ui); }
    finally {
      this.layer = id; this.layerOpt = opts;
      this._facPx = this._facAreas = null;
    }
  };
  Renderer.prototype.renderMapFrame = function (dt, ui) {
    if (this.contextLost || this.scenePaused) return;
    const frameStart = performance.now();
    this.frame++; this.time += dt; this.dt = dt;
    this.adaptDetail(dt);
    this.resize();
    const ctx = this.ctx, dpr = this.dpr, g = this.game;
    if (!g) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = U.rgb(TH.bg); ctx.fillRect(0, 0, this.cv.width, this.cv.height); return; }
    this.updateCamera(dt);
    this.markDirty();
    const cam = this.cam, under = U.smooth(cam.under), t = this.tEase;
    // 镜头移动中（拖动、滚轮缩放、键盘平移）：每帧补块的预算收紧，保证移动流畅；停下后再用完整预算补齐
    const camKey = cam.cx.toFixed(3) + ':' + cam.cy.toFixed(3) + ':' + cam.zoom.toFixed(3) + ':' + cam.t.toFixed(2) + ':' + cam.under.toFixed(2) + ':' + cam.yaw.toFixed(3) + ':' + cam.pitch.toFixed(2);
    const moving = camKey !== this._camKey; this._camKey = camKey;
    // 镜头正在移动（含刚停下的 0.2 秒）：调度据此把主线程让给画面（game.update、阴影、计算线程）
    if (moving) this.movedAt = performance.now();
    this.interacting = performance.now() - (this.movedAt || -1e9) < 200;
    const warming = this.warmUntil && performance.now() < this.warmUntil;
    if (!warming) this.warmUntil = 0;
    this.core.beginFrame(this.frameWorkStart || frameStart, moving, warming);
    // 三维视图：地面、建筑与模型由 WebGL 画在下层画布，本画布透明，只画地铁、标注、工具等上层内容
    const v3on = !!this.p3, z = this.z;
    // 可见范围
    const corners = [this.unproject(0, 0), this.unproject(this.w, 0), this.unproject(0, this.h + (t > 0 ? MAX_H * this.hs : 0)), this.unproject(this.w, this.h + (t > 0 ? MAX_H * this.hs : 0))];
    let wx0 = 1e9, wy0 = 1e9, wx1 = -1e9, wy1 = -1e9;
    for (const p of corners) { wx0 = Math.min(wx0, p.x); wx1 = Math.max(wx1, p.x); wy0 = Math.min(wy0, p.y); wy1 = Math.max(wy1, p.y); }
    this.viewAll = { x0: wx0 - 1, y0: wy0 - 1, x1: wx1 + 1, y1: wy1 + 1 };   // 不限定在本图范围（双城邻城的线网按它剔除）
    // 三维远景时视线可伸到地图之外很远：可见范围限定在地图附近（各图层按范围遍历时不做无用功）
    wx0 = Math.max(wx0, -3); wy0 = Math.max(wy0, -3); wx1 = Math.min(wx1, CFG.W + 3); wy1 = Math.min(wy1, CFG.H + 3);
    this.view = { x0: wx0 - 1, y0: wy0 - 1, x1: wx1 + 1, y1: wy1 + 1 };
    const tStart = performance.now();
    // ---- 地面 ----
    const glow = this.layer === 'none' && !(this.layerFade > 0.01) && cam.under <= 0.05;
    if (this._glow !== glow) {
      this._glow = glow;
      const lamp = document.getElementById('maplight');
      if (lamp) lamp.style.visibility = glow ? '' : 'hidden';
    }
    const groundAlpha = 1 - 0.68 * under, eff = z * Math.min(dpr, 1.5);
    let gl2d = !v3on && this.v3?.usable() && this.v3.useGL !== false && !!CM.GroundGL;
    let fpLeft = 0;
    if (gl2d) {
      try { fpLeft = this.v3.frameGround(this, groundAlpha, under, eff * 0.85 > 16, this.view); }
      catch (err) { this.v3.disableGroundGL(err); gl2d = false; }
    }
    if (!v3on && this.v3?.chunkSlots) this.v3.stopChunkWorkers(false);
    if (this.v3) this.v3.show(v3on || gl2d);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (v3on || gl2d) ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    else { ctx.fillStyle = U.rgb(U.mixc(TH.fog || TH.bg, TH.bgUnder, under)); ctx.fillRect(0, 0, this.cv.width, this.cv.height); }
    // 仅在矢量地面不可用、需要位图纹理时启动分块线程，避免重复载入城市数据。
    const glGround = gl2d || (v3on && this.v3.useGL !== false && !!CM.GroundGL);
    const pool = !glGround && this.tiles && this.tiles.ready() ? this.tiles : null;
    if (glGround && this.overviewJob) { this.overviewJob = null; this.overviewStale = true; }
    if (!glGround) {
      if (pool && !this.overview) this.renderOverviewBase();
      if (this.overviewStale && pool) {
        if (!g.jumping && !g.pending && !pool.ovBusy && performance.now() - pool.ovAt > 2500) pool.requestOverview();
      } else if (this.overviewStale && !this.overviewJob && (!this.overview || performance.now() - this.overviewAt > 600)) this.renderOverview();
    }
    ctx.imageSmoothingEnabled = true;
    const queue = [];
    if (!v3on) {
      ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * this.ox, dpr * this.oy);
      if (!gl2d) {
        ctx.globalAlpha = groundAlpha;
        this.drawFlatTiles(ctx, queue, eff);
      }
    }
    ctx.globalAlpha = 1;
    // ---- 图层（地面） ----
    const layerOn = this.layer !== 'none', layerAlpha = CM.Analysis?.opacity(this) ?? 1;
    if (CM.Analysis?.drawHeat) CM.Analysis.drawHeat(this,ctx,v3on);
    else if (layerOn && ['pop', 'jobs', 'cover', 'region', 'fac', 'gap', 'dev', 'flow', 'mshare', 'bgt', 'land', 'build', 'mode', 'reach'].indexOf(this.layer) >= 0) {
      this.buildHeat();
      if (v3on) this.v3.overlay('heat', this.heat, 0, 0, CFG.W, CFG.H, layerAlpha, this.heatRevision+':'+this.heatKey, 0);
      else {ctx.globalAlpha = layerAlpha; ctx.drawImage(this.heat, 0, 0, CFG.W, CFG.H); ctx.globalAlpha = 1;}
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 分析图层开启时：地面加一层浅色蒙版，隐藏建筑与车辆，让图层本身清楚可读（渐变过渡）
    if (!this.layerTransition) this.layerFade = layerOn ? 1 : 0;
    if (this.layerFade > 0.01) {
      // 道路拥堵图层（v3.2 玩家反馈「不够通透」）：蒙版由 50% 降到 20%，城市底图与楼宇仍看得见
      ctx.fillStyle = U.rgb(TH.fog || TH.bg, (this.layer === 'cong' ? .2 : ['station','tod','transfer','section','profit','forecast'].includes(this.layer) ? .42 : .12) * this.layerFade * layerAlpha); ctx.fillRect(0, 0, this.w, this.h);
    }
    // 经纬网格（视图工具）：画在地面上、建筑之下，保持低调
    if (CM.Grid) CM.Grid.draw(ctx, this);
    // 列车的载客量和标注由上层绘制，车辆与行人模型由 Actors3D 绘制。
    const agents = this.agentsOn && this.layerFade < 0.5 ? CM.agents : null;
    if (!v3on && agents) {
      const alpha = (1 - under) * (1 - this.layerFade);
      if (alpha > 0) agents.drawAll(ctx, this, alpha);
      if (z >= 16 && alpha > 0.3) this.drawCranes(ctx, alpha);
    }
    // ---- 图层（线状） ----
    if (CM.Analysis) CM.Analysis.draw(this,ctx,ui,false);
    else if (this.layer === 'cong') this.drawCongestion(ctx);
    else if (this.layer === 'flow') { if (this.layerOpt.flow === 'commute' && CM.MobilityUI && CM.Mobility) CM.MobilityUI.commute(ctx,this); else this.drawDesire(ctx); }
    else if (this.layer === 'bgt' && CM.BgNet) CM.BgNet.draw(ctx, this, this.layerOpt.bgK || 'rail');   // 背景交通：铁路或渡轮的线路与车站（v2.9）
    else if (this.layer === 'cover') this.drawCoverExtras(ctx, ui);
    // ---- 地铁 ----
    this.drawScenicZones(ctx, under);
    this.drawHeritage(ctx, under);
    this.drawDemolitions(ctx, under);
    this.drawMetro(ctx, ui);
    if (CM.CityLink) CM.CityLink.draw(this, ctx, (CM.DATA.cityLink?.frontier && CM.tools?.tool === 'line' ? 1 : 1 - under) * (1 - this.layerFade));
    if (CM.Juris) CM.Juris.draw(this, ctx, (1 - under) * (1 - this.layerFade));   // 一图两城（v3.3）：两城的陆地边界
    this.drawPortals(ctx, (1 - under) * (1 - this.layerFade));
    if (agents) agents.drawTrains(ctx, this, ui);
    if (CM.Analysis) CM.Analysis.draw(this,ctx,ui,true);
    else if (this.layer === 'station') this.drawStationFlows(ctx);
    else if (this.layer === 'tod') this.drawTodLayer(ctx);
    if (CM.Settings.get('taskPins')) this.drawTaskPins(ctx);
    if (!CM.Analysis && this.layer === 'gap') this.drawGapOverload(ctx);
    if (!CM.Analysis && (this.layer === 'fac' || this.layer === 'gap')) this.drawFacilities(ctx);
    if (this.fx.length) this.drawFx(ctx, dt);
    // ---- 标注 ----
    if (this.layer === 'dev' && layerAlpha > .01) this.drawDevLabels(ctx, layerAlpha);
    this.drawLabels(ctx, ui);
    if (CM.Grid) CM.Grid.drawLabels(ctx, this);
    if (this.hl) this.drawHighlight(ctx);
    const panel=ui?.stack?.[ui.stack.length-1];
    const facilityId=panel?.kind==='facility'?panel.id:this.hl?.facilityId;
    if(facilityId)this.drawFacilityEntries(ctx,facilityId);
    if (ui && ui.drawOverlay) ui.drawOverlay(ctx, this);
    if (this.follow && agents) CM.Follow.drawPointer(ctx);
    // ---- 三维：本帧的地面、建筑、模型与地面位图交给 WebGL 绘制（补块任务进入下面的统一队列） ----
    if (v3on) {
      try { this.v3.frame(this, queue, { under: under, bAlpha: (1 - under) * (1 - this.layerFade * (this.layer === 'cong' ? 1 - .3 * layerAlpha : 1)) }); }   // 拥堵图层下楼宇保留约三成（半透明）
      catch (err) { this.fail3D(err); return; }
    }
    // ---- 缓存渲染队列 ----
    // 优先补齐可见块；时间预算同时计入本帧模拟、动画和已完成的绘制，空闲时再预绘。
    let pending = 0;
    for (const q of queue) if (q.kind !== 'o' && !q.ahead) pending++;
    this.stats.pendingVisible = pending + fpLeft + (v3on && this.v3.metro ? this.v3.metro.pendingTiles + (this.v3.metro.pendingDetails || 0) : 0);
    let budget;
    if (warming) budget = CFG.perf.warmBudgetMs;
    else if (pending) budget = Math.max(2, Math.min(CFG.perf.sharpBudgetMs, 16 - (performance.now() - tStart)));
    else budget = 0;
    const ahead = !pending && queue.some(q => q.ahead);
    // 位图预绘只使用本帧剩余时间，跟车时仍保留三维沿线预绘预算。
    if (ahead && !v3on) budget = this.core.allowance(CFG.perf.prefetchMs, 0);
    else budget = this.core.allowance(ahead ? Math.max(budget, 0.35) : budget, pending ? 1 : ahead ? 0.35 : 0);
    const gver = g.city.version + ':' + this.roadVer + ':' + this.styleEpoch + ':' + this.themeName + ':' + (this._facm && this._facm.airKey);
    if (this.groundJob) {
      const active = queue.find((q) => q.kind === 'g' && q.key === this.groundJob.key);
      if (!active || (active.ahead && pending) || this.groundJob.ver !== gver) this.groundJob = null;
      else active.d = Math.min(active.d, -0.7);
    }
    queue.sort(function (a, b) { return a.d - b.d; });
    const queueStart = performance.now();
    let n = 0;
    if (pool && this.groundJob) this.groundJob = null;
    for (const q of queue) {
      if (pool && q.kind === 'g' && pool.list) {
        if (q.ahead && (pending || pool.pending.size >= pool.list.length)) continue;
        if (!g.jumping) pool.request(q);
        continue;
      }
      if (n > 0 && performance.now() - queueStart >= budget) break;
      if (q.ahead && (n || pending || budget <= 0)) continue;
      const t1 = performance.now();
      if (q.kind === 'g') {
        // 地面块按条带分帧绘制（groundChunkGen），同一时间只进行一块
        if (this.groundJob && this.groundJob.key !== q.key) continue;
        if (!this.groundJob) this.groundJob = { key: q.key, ver: gver, gen: this.groundChunkGen(q.lvl, q.ci, q.cj) };
        const deadline = performance.now() + Math.max(0.25, budget - (performance.now() - queueStart));
        let cv = null;
        do { const step = this.groundJob.gen.next(); if (step.done) { cv = step.value; break; } } while (performance.now() < deadline);
        if (!cv) { n++; break; }
        this.groundJob = null;
        const old = this.ground.get(q.key); if (old) { this.cachePx -= old.px; freeTile(old); }
        this.ground.set(q.key, { cv: cv, lvl: q.lvl, key: q.key, used: this.frame, px: cv.width * cv.height, stale: false });
        this.cachePx += cv.width * cv.height;
      } else if (q.kind === 'o') {
        this.stepOverview();
      } else if (q.kind === 'b3') {
        // 已派发的三维街区不阻塞地面图块。只有分帧取样、回退或显存上传触及预算时才暂停队列。
        if (!this.v3 || !this.v3.usable() || (this.v3.job && this.v3.job.key !== q.key)) continue;
        const deadline = performance.now() + Math.max(0.25, budget - (performance.now() - queueStart));
        const done = this.v3.runJob(this, q, deadline);
        if (done === false) { n++; break; }
        if (done === null) { if (performance.now() >= deadline) break; continue; }
      }
      n++;
      if (performance.now() - t1 > budget) break;
    }
    this.stats.chunksDrawn = n;
    this.lastQueueMs = performance.now() - queueStart;
    this.core.spentMs += this.lastQueueMs;
    this.evict();
    this.lastRenderMs = performance.now() - frameStart;
  };

  // 塔吊只跟随真实在建楼栋。2D 与 3D 共用位置和施工期，每个视口最多 40 座，另留 20 座给灾后重建。
  Renderer.prototype.craneList = function (view) {
    const g = this.game, out = [], W = g.city.W, vt = CM.agents ? CM.agents.vt : 0;
    const T = this._tod?.city === g.city ? this._tod : null;
    for (const q of T?.cranes || []) {
      if (out.length >= 40) break;
      const c = q.c, i = c % W, j = Math.floor(c / W);
      if (view && (i + 1 < view.x0 || i > view.x1 || j + 1 < view.y0 || j > view.y1)) continue;
      if (q.anchor === undefined || q.mask !== this._mt || q.fac !== this._facm) {
        let anchor = null;
        for (const b of this.cellBuildings(c, false) || []) if (b[11] && (!anchor || b[4] > anchor[4])) anchor = b;
        q.anchor = anchor;
        q.mask = this._mt;
        q.fac = this._facm;
      }
      const b = q.anchor;
      if (!b) continue;
      const x = i + (b[0] + b[2]) / 2, y = j + (b[1] + b[3]) / 2;
      if (view && (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1)) continue;
      if (out.some(o => Math.abs(x - o.x) < 1.35 && Math.abs(y - o.y) < 1.35)) continue;
      out.push({ c, x, y, h: Math.max(.12, b[4] * EX + .06),
        a: vt * .0035 + U.hash2(c, 3, 43) * 6.28, hook: .65 + .2 * Math.sin(vt * .002 + c),
        fade: Math.min(1, (.95 - q.progress) * 9) });
    }
    // 灾后、战后重建（v3.7，eventfx.js）：受损范围里的街区立起塔吊
    if (CM.EventFx) for (const q of CM.EventFx.craneSites(g)) {
      if (out.length >= 60) break;
      const c = q.c; if (q.fade <= 0 || out.some(function (o) { return o.c === c; })) continue;
      const i = c % W, j = (c / W) | 0, x = i + 0.3 + 0.4 * U.hash2(c, 1, 47), y = j + 0.3 + 0.4 * U.hash2(c, 2, 47);
      if (view && (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1)) continue;
      out.push({ c: c, x: x, y: y, h: Math.max(0.14, g.city.bh[c] * EX * 1.15 + 0.05), a: vt * 0.0035 + U.hash2(c, 3, 47) * 6.28, hook: 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(vt * 0.002 + c)), fade: q.fade });
    }
    return out;
  };
  Renderer.prototype.drawCranes = function (ctx, alpha) {
    const a0 = {}, a1 = {}, a2 = {}, a3 = {};
    ctx.lineCap = 'round';
    for (const k of this.craneList(this.view)) {
      const x = k.x, y = k.y, hTop = k.h, a = k.a, hookAt = k.hook, jl = 0.2, cl = 0.07;
      const base = this.P(x, y, 0, a0), tp = this.P(x, y, hTop, a1);
      const j1 = this.P(x + Math.cos(a) * jl, y + Math.sin(a) * jl, hTop, a2), j2 = this.P(x - Math.cos(a) * cl, y - Math.sin(a) * cl, hTop, a3);
      ctx.globalAlpha = k.fade * alpha;
      ctx.strokeStyle = TH.night ? '#a07a2a' : '#e2a72e'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(tp.x, tp.y); ctx.moveTo(j2.x, j2.y); ctx.lineTo(j1.x, j1.y); ctx.stroke();
      const hx = tp.x + (j1.x - tp.x) * hookAt, hy = tp.y + (j1.y - tp.y) * hookAt, drop = Math.max(2, (base.y - tp.y) * 0.5);
      ctx.strokeStyle = TH.night ? 'rgba(200,200,200,0.5)' : 'rgba(60,60,60,0.55)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx, hy + drop); ctx.stroke();
      if (TH.night) { ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(tp.x, tp.y, 1.3, 0, Math.PI * 2); ctx.arc(j1.x, j1.y, 1.1, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  };
  // ---------------- 地铁绘制 ----------------
  Renderer.prototype.lineWidthPx = function () { return U.clamp(this.z * 0.1, 2.8, 9); };
  // 某种建设方式的线路在画面上的高度（与线路本身的绘制一致：高架抬高，地下线只在地下视图中下沉）。
  // 绘线预览、控制点、冲突与拖动提示都画在这个高度上，2D 与 3D 指向同一条线（v2.3）
  function projectedH(R,h) {
    return h < 0 ? h * U.smooth(R.cam.under) * R.underDepth : h;
  }
  Renderer.prototype.trackH = function (type, floor) {
    return projectedH(this, floor ? CM.Metro.floorH(floor) : CFG.metro.height[type] || 0);
  };
  // 命中检测可每帧查询数百次，只读当前已有的编译结果。编辑后首帧优先用新站台配置。
  function drawnNetwork(R) {
    const g=R.game,d=g?.draft;
    return d?.compiled && d.compVer===d.ver ? d.compiled : g?.compiled;
  }
  Renderer.prototype.stationH = function (st,lid) {
    if (!st) return 0;
    const C=drawnNetwork(this),M=CM.Metro;
    if (st.v && C && this.metroOrder?.C===C) {
      const node=this.metroOrder.virtual?.get(st.id);
      if(node)return projectedH(this,node.height);
    }
    if(lid==null){
      lid=st.design?.platforms?.find?.(q=>CM.StationDesign.type(q.floor)===st.type)?.lid;
      if(lid==null && C){
        const ix=C.sIndex?.get(st.id);
        if(ix!=null && this.metroOrder?.C===C && this.metroOrder.rs?.heights && st===C.stations[ix])
          return projectedH(this,this.metroOrder.rs.heights[ix]);
        lid=C.stationLines?.[ix]?.values().next().value;
      }
      if(lid==null || M.platType(st,lid)!==st.type)return this.trackH(st.type);
    }
    return projectedH(this,M.floorH(M.platformFloor(C?.tiers,st,lid)));
  };
  Renderer.prototype.segmentH = function (s,t=.5) {
    if(!s)return 0;
    const M=CM.Metro,cs=drawnNetwork(this)?.segs?.get(s.id);
    if (!cs || cs.seg.type!==s.type || M.segFloor(cs.seg)!==M.segFloor(s))
      return this.trackH(s.type,M.segFloor(s));
    const cum=cs.g.cum,h=cs.h,end=h.length-1;
    if (t<=0 || !end)return projectedH(this,h[0]);
    if (t>=1)return projectedH(this,h[end]);
    const d=t*cum[end];
    let lo=0,hi=end;
    while(hi-lo>1){const mid=(lo+hi)>>1;if(cum[mid]<=d)lo=mid;else hi=mid;}
    return projectedH(this,U.lerp(h[lo],h[hi],(d-cum[lo])/Math.max(1e-9,cum[hi]-cum[lo])));
  };
  Renderer.prototype.changedTracks = function (C) {
    const before=this.game.compiled?.segs, changed=new Set();
    C.segs.forEach(cs=>{
      const s=cs.seg,prev=before?.get(s.id),o=prev?.seg;
      // 既要标记单独调层，也要覆盖站台或相邻虚拟点变化后被动改变的坡道。
      const same=o && o.type===s.type && o.a===s.a && o.b===s.b && CM.Metro.segFloor(o)===CM.Metro.segFloor(s)
        && (prev.g===cs.g || (prev.g.pts.length===cs.g.pts.length && cs.g.pts.every((p,i)=>p[0]===prev.g.pts[i][0] && p[1]===prev.g.pts[i][1])))
        && prev.h.length===cs.h.length && cs.h.every((v,i)=>v===prev.h[i]);
      if(!same){
        changed.add(s.id);
        if(cs.coHost)changed.add(cs.coHost);
      }
    });
    return changed;
  };
  Renderer.prototype.segScreen = function (cs, under, out) {
    const pts = cs.g.pts, hs = cs.h, n = pts.length;
    // 缓存键每帧（及地下视图进度变化时）只拼一次
    if (this._ssFrame !== this.frame || this._ssUnder !== under) { this._ssFrame = this.frame; this._ssUnder = under; this._ssKey = this.M.join(',') + ':' + this.z + ':' + this.ox + ':' + this.oy + ':' + under + ':' + this.hs + ':' + this.projKey; }
    const key = this._ssKey;
    let cached = !out && this.segScreens.get(cs);
    if (cached && cached.key === key) return cached.arr;
    const arr = out || (cached ? cached.arr : new Float32Array(n * 2));
    const uw = U.smooth(under);
    const tmp = this._ssTmp || (this._ssTmp = {});
    for (let i = 0; i < n; i++) {
      let h = hs[i];
      if (h < 0) h = h * uw * this.underDepth;
      if (this.p3) { this.P(pts[i][0], pts[i][1], h, tmp); arr[i * 2] = tmp.x; arr[i * 2 + 1] = tmp.y; continue; }   // 三维：透视投影
      const M = this.M, z = this.z;
      arr[i * 2] = this.ox + (M[0] * pts[i][0] + M[1] * pts[i][1]) * z;
      arr[i * 2 + 1] = this.oy + (M[2] * pts[i][0] + M[3] * pts[i][1]) * z - h * this.hs;
    }
    if (!out) this.segScreens.set(cs, { key: key, arr: arr });
    return arr;
  };
  // 地铁线网（v2.6 性能）：几千座车站时逐段描边、逐站画圆是最重的一步，这里分三层省下来——
  // ① 轨道按「方式、颜色、透明度、线宽」合并成一条路径描一次（描边次数只随线路颜色数增长）；
  // ② 车站符号预先画进图集，每帧只贴图（stationSprite）；③ 平面视图把线网整张画进带边距的缓存图，
  // 静止、平移时直接贴图，缩放时先缩放旧图、约每 120 ms 重画一次（blitMetroLayer）。拾取用的屏幕坐标按需计算（SegPx）
  // 与列车保持相同的物理轨道采样范围。中远景和专题图仍然保留各线的识别色。
  const nearStation = st => st.design || extraLayout(st.pf);
  const nearRail = (C, cs) => cs.coHost || cs.coApproach || nearStation(C.net.stations[cs.seg.a]) || nearStation(C.net.stations[cs.seg.b]);
  const metroForm = {id:'metro',tc:2.4};
  function SegPx(R) { this.R = R; this.C = null; this.ix = null; this.under = 0; this.lw = 0; this.sh = new Map(); this.rails = new Map(); this.vis = null; }
  SegPx.prototype.begin = function (C, ix, under, lw, focus) {
    this.C = C; this.ix = ix; this.under = under; this.lw = lw; this.focus = focus;
    this.sh.clear(); this.rails.clear(); this.vis = null;
    const R = this.R;
    this.close = R.layerFade || !CM.RailView || (R.p3 && CM.Settings.get('stationModels') === false) ? 0 : U.smooth(U.clamp((R.z - 110) / 70, 0, 1));
  };
  SegPx.prototype.schematic = function (cs) {
    if (this.R.p3 && cs.coHost) {
      const host = this.C.segs.get(cs.coHost), src = this.R.segScreen(host,this.under);
      if (host.seg.a === cs.seg.a) return src;
      // 反向使用宿主轨道的客线仍按原方向绘制客流标记。
      let a = this.sh.get(cs.seg.id);
      if (!a) {
        a = new Float32Array(src.length);
        for (let i=0,j=src.length-2; i<src.length; i+=2,j-=2) { a[i]=src[j]; a[i+1]=src[j+1]; }
        this.sh.set(cs.seg.id,a);
      }
      return a;
    }
    if (!cs.shift) return this.R.segScreen(cs, this.under);
    let a = this.sh.get(cs.seg.id);
    if (!a) { a = shiftArr(this.R.segScreen(cs, this.under), cs.shift * (this.lw + 1.2) * (cs.coHost ? 1-this.close : 1)); this.sh.set(cs.seg.id, a); }
    return a;
  };
  // 投影轨道中心和两股正线。只对当前视距内需要绘制、点选的区间分配缓冲。
  SegPx.prototype.physical = function (cs) {
    const cached = this.rails.get(cs);
    if (cached) return cached;
    const R = this.R, V = CM.RailView, fm = R.lineFormOf(cs.seg.line, this.C.net) || metroForm;
    const F = V.frames(this.C, cs, fm), n = 2 * F.length;
    const left = new Float32Array(n), right = new Float32Array(n), mid = new Float32Array(n), tmp = {};
    for (let i=0; i<n; i+=2) {
      const f = F[i/2];
      for (let side=-1; side<=1; side+=2) {
        const a = side<0 ? left : right, d = V.trackOffset(f,side,fm.tc) / CFG.CELL_M;
        const h = V.trackHeight(f,side);
        R.P(f.x+f.nx*d,f.z+f.nz*d,h<0 ? h*this.under*R.underDepth : h,tmp);
        a[i] = tmp.x; a[i+1] = tmp.y;
      }
      mid[i] = (left[i]+right[i])*.5; mid[i+1] = (left[i+1]+right[i+1])*.5;
    }
    const result = {mid, tracks:[left,right]};
    this.rails.set(cs,result);
    return result;
  };
  SegPx.prototype.arr = function (cs) {
    return this.close > .5 && nearRail(this.C,cs) ? this.physical(cs).mid : this.schematic(cs);
  };
  SegPx.prototype.get = function (id) { const cs = this.C && this.C.segs.get(id); return cs ? this.arr(cs) : undefined; };
  SegPx.prototype.visible = function () {
    if (this.vis) return this.vis;
    const v = this.R.view, ix = this.ix, out = [];
    if (ix && v) for (const q of CM.Geo.query(ix.grid, v.x0 - 6, v.y0 - 6, v.x1 + 6, v.y1 + 6)) {
      const bb = ix.order[q].bbox;
      if (bb[2] < v.x0 - 6 || bb[0] > v.x1 + 6 || bb[3] < v.y0 - 6 || bb[1] > v.y1 + 6 || !this.C.net.lines[ix.order[q].cs.seg.line]) continue;
      out.push(ix.order[q].cs);
    }
    return (this.vis = out);
  };
  SegPx.prototype.forEach = function (fn) { for (const cs of this.visible()) fn(this.arr(cs), cs.seg.id); };
  SegPx.prototype[Symbol.iterator] = function* () { for (const cs of this.visible()) yield [cs.seg.id, this.arr(cs)]; };
  // 每个编译结果的车站显示信息：是否换乘、线路颜色、站外换乘；颜色、主题或线路风格变化时重建
  Renderer.prototype.stationInfo = function (C, ix) {
    const g = this.game, mnet = g.model && g.model.net, sig = this.themeName + '|' + 'standard' + '|' + AX.flag() + '|' + this.dpr;
    let rs = ix.rs;
    if (rs && rs.mnet === mnet && rs.sig === sig) return rs;
    // 换乘通道（v3.7，玩家自建；取代自动的站外换乘）：按编译结果（草案里新修的也画）连线，两端都通车且线路不同时两站都按换乘站标示。
    // xLinks 每项 [a, b, 加宽, 两端都通车]
    const xfer = new Set(), xLinks = [];
    for (const L of C.links || []) {
      const ia = L.a, ib = L.b, la = C.stationLines[ia], lb = C.stationLines[ib], on = !!(C.serviced[ia] && C.serviced[ib]);
      xLinks.push([ia, ib, L.w === 'wide', on]);
      if (!on) continue;
      let diff = false; lb.forEach(function (l) { if (!la.has(l)) diff = true; }); la.forEach(function (l) { if (!lb.has(l)) diff = true; });
      if (diff) { xfer.add(ia); xfer.add(ib); }
    }
    const n = C.stations.length, inter = new Uint8Array(n), keys = new Array(n), heights = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const lines = C.stationLines[i], f = lines.size > 1 || xfer.has(i);
      const st = C.stations[i], type = st.type;
      const lid = st.design?.platforms?.find(q => CM.StationDesign.type(q.floor) === type)?.lid ?? lines.values().next().value;
      heights[i] = CFG.metro.height[type] + (lid != null ? CM.Metro.tierOffset(type,CM.Metro.platformTier(C.tiers,st,lid)) : 0);
      inter[i] = f ? 1 : 0;
      let k = (C.serviced[i] ? 's' : 'u') + (f ? 'x' : 'o') + (C.stations[i].size || '');
      lines.forEach(function (id) { const L = C.net.lines[id]; k += ',' + (L ? AX.line(L) : '#888888'); });
      keys[i] = k;
    }
    return (ix.rs = { mnet: mnet, sig: sig, xfer: xfer, xLinks: xLinks, inter: inter, keys: keys, heights, spr: new Array(n).fill(null) });
  };
  // 车站符号本体（不含选中、商业开发等叠加标记）：图集与直接绘制共用
  Renderer.prototype.paintStationCore = function (ctx, C, i, s, p, h, r, lw, inter, lines, serviced) {
    const ow = inter ? Math.max(2.2, r * 0.3) : Math.max(1.8, r * 0.36);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = TH.stFill; ctx.fill();
    if (!serviced) { ctx.setLineDash([3, 2]); ctx.strokeStyle = '#8a8f98'; }
    else if (inter) ctx.strokeStyle = TH.stInter;
    else { const lid = lines.values().next().value; ctx.strokeStyle = C.net.lines[lid] ? AX.line(C.net.lines[lid]) : '#444'; }
    ctx.lineWidth = ow;
    ctx.stroke(); ctx.setLineDash([]);
    // 换乘标志：深色外环 + 各线路颜色分段内环 + 换乘箭头
    if (inter && serviced) {
      const ls = Array.from(lines), n = ls.length;
      if (n >= 1) {
        const rr = r - ow * 0.5 - Math.max(1.1, r * 0.13), gap = n > 1 ? 0.22 : 0;
        ctx.lineWidth = Math.max(1.5, r * 0.2); ctx.lineCap = 'butt';
        for (let k = 0; k < n; k++) {
          const L = C.net.lines[ls[k]]; if (!L) continue;
          const a0 = -Math.PI / 2 + k * Math.PI * 2 / n + gap / 2, a1 = -Math.PI / 2 + (k + 1) * Math.PI * 2 / n - gap / 2;
          ctx.strokeStyle = AX.line(L); ctx.beginPath(); ctx.arc(p.x, p.y, rr, a0, a1); ctx.stroke();
        }
        ctx.lineCap = 'round';
      }
      if (r >= 6.5) xferGlyph(ctx, p.x, p.y, r * 0.36, TH.stInter);
    }
  };
  // 车站符号图集：半径按档取整（贴图时再缩放到实际大小），同样颜色组合的车站共用一张
  const R_BUCKET = [3, 3.6, 4.4, 5.4, 6.6, 8, 10, 12.5, 16, 20, 26];
  Renderer.prototype.stationSprite = function (C, i, s, h, r, lw, inter, lines, serviced, rs) {
    let b = R_BUCKET[R_BUCKET.length - 1];
    for (let k = 0; k < R_BUCKET.length; k++) if (R_BUCKET[k] >= r) { b = R_BUCKET[k]; break; }
    const old = rs.spr[i];
    if (old && old.b === b && !old.dead) return old;
    let S = this._stAtlas;
    if (!S || S.sig !== rs.sig) { if (S) S.atlas.dispose(); S = this._stAtlas = { sig: rs.sig, atlas: new Atlas(3), map: new Map(), budget: 0, frame: -1 }; }
    if (S.frame !== this.frame) { S.frame = this.frame; S.budget = 60; }
    const key = rs.keys[i] + '|' + b;
    let e = S.map.get(key);
    if (!e) {
      // 缩放跨档时一帧只画几十张新符号，其余车站先用上一档的图（按实际大小缩放），几帧内换完
      if (S.budget <= 0) return old && !old.dead ? old : null;
      S.budget--;
      const dpr = this.dpr, half = Math.ceil(b * 1.32 + 5), px = Math.ceil(half * 2 * dpr);
      e = { b: b, half: half, cv: null, sx: 0, sy: 0, sw: 0, sh: 0, dead: false };
      const x = S.atlas.alloc(px, px, e, S.map, key);
      x.save(); x.setTransform(dpr, 0, 0, dpr, e.sx + px / 2, e.sy + px / 2); x.globalAlpha = 1; x.lineJoin = 'round'; x.lineCap = 'round';
      this.paintStationCore(x, C, i, s, { x: 0, y: 0 }, h, b, lw, !!inter, lines, serviced);
      x.restore();
      S.map.set(key, e);
    }
    rs.spr[i] = e;
    return e;
  };
  function stationScale(s) { return s.size === 'S' ? 0.8 : s.size === 'L' ? 1.3 : s.size === 'XL' ? 1.55 : 1; }
  // 本帧的车站屏幕位置（拾取、站名与图层用；对象复用，不产生垃圾）
  Renderer.prototype.updateStationPx = function (C, rs, under, ui) {
    // 保留编辑、草案与分析图层原有标记。分块未就绪时先用站点符号。
    const metro = this.v3?.metro, page = ui?.stack?.at(-1);
    const inspect = this.p3 && this.tEase > .5 && under > .5 && this.z > 90 && metro?.on && !this.layerFade &&
      CM.Settings.get('stationModels') !== false && !this.game.draft && (!ui?.tools || ui.tools.tool === 'select') &&
      !(page?.kind === 'station' && ui._tab?.station === 'build' && !ui.right?.classList.contains('closed'));
    this.underFocus = inspect ? U.smooth(U.clamp((this.z - 90) / 135, 0, 1)) * U.smooth(under * 2 - 1) * U.smooth(this.tEase * 2 - 1) : 0;
    const singles = this._underSingles || (this._underSingles = []), boxes = this._underBoxes || (this._underBoxes = []);
    singles.length = boxes.length = 0;
    const v = this.view, n = C.stations.length, R0 = U.clamp(this.z * 0.11, 3.2, 9), p3 = !!this.p3, W = this.w, H = this.h;
    let objs = this._stObjs; if (!objs || objs.length < n) objs = this._stObjs = Array.from({ length: Math.max(n, 64) }, function () { return { x: 0, y: 0, r: 0, id: '' }; });
    const out = this.stPx || (this.stPx = []); out.length = n;
    for (let i = 0; i < n; i++) {
      const s = C.stations[i];
      if (s.x < v.x0 - 1 || s.x > v.x1 + 1 || s.y < v.y0 - 1 || s.y > v.y1 + 1) { out[i] = null; continue; }
      let hh = rs.heights[i]; if (hh < 0) hh = hh * under * this.underDepth;
      const o = objs[i]; o.labelX = o.labelY = null; o.platforms = false; this.P(s.x, s.y, hh, o);
      if (p3 && (o.x < -40 || o.y < -40 || o.x > W + 40 || o.y > H + 40)) { out[i] = null; continue; }
      o.r = R0 * stationScale(s) * (rs.inter[i] ? 1.4 : 1); o.id = s.id;
      o.underBox = null;
      if (this.underFocus > .01 && !s.portal && (s.type === 'underground' || C.stLevels?.[i]?.includes('underground')) &&
          metro.hasStation(C, i)) {
        const box = o.underBox = o.bounds || (o.bounds = {});
        box.x0 = box.x1 = o.x; box.y0 = box.y1 = o.y;
        boxes.push(box);
        if (C.stationLines[i].size <= 1 && !(s.po && C.stationLines[i].size)) singles.push(i);
      }
      out[i] = o;
    }
  };
  // 轨道与车站（不含选中与草案标记）。v：参与绘制的世界范围（缓存图比屏幕大一圈）
  Renderer.prototype.paintMetro = function (ctx, C, ix, rs, v, under, t, lw, hlLine, lyrDim, draft) {
    const g = this.game, z = this.z, p3 = !!this.p3, list = p3 ? [] : CM.Geo.query(ix.grid, v.x0 - 6, v.y0 - 6, v.x1 + 6, v.y1 + 6).sort(function (a, b) { return a - b; }), order = ix.order;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // 越江隧道：所有可见区段合成一条路径、每帧只描一次（大型线网不随区段数增加描边次数）；
    // 被高亮线路淡化的区段仍在各自绘制时单独描边
    this._tunBatch = false;
    if (!p3 && z >= 12 && under < 0.5) {
      const wp = new Path2D(), add = function (p, arr, r) { p.moveTo(arr[r[0] * 2], arr[r[0] * 2 + 1]); for (let i = r[0] + 1; i <= r[1]; i++) p.lineTo(arr[i * 2], arr[i * 2 + 1]); };
      let anyW = false;
      for (const q of list) {
        const cs = order[q].cs, s = cs.seg, bb = order[q].bbox;
        if (!C.net.lines[s.line] || (hlLine && hlLine !== s.line) || (this.segPx.close === 1 && nearRail(C,cs))) continue;
        if (bb[2] < v.x0 - 6 || bb[0] > v.x1 + 6 || bb[3] < v.y0 - 6 || bb[1] > v.y1 + 6) continue;
        const d = this.segDeco(cs);
        if (!d.water.length) continue;
        const arr = this.segScreen(cs, under);
        for (const r of d.water) if (cs.h[(r[0] + r[1]) >> 1] < -DECO_FLAT) { add(wp, arr, r); anyW = true; }
      }
      if (anyW) { ctx.lineCap = 'butt'; ctx.globalAlpha = (1 - 2 * under) * lyrDim; ctx.strokeStyle = TH.trk.tunnelWater; ctx.lineWidth = lw + 4.5; ctx.stroke(wp); ctx.lineCap = 'round'; ctx.globalAlpha = 1; }
      this._tunBatch = true;
    }
    // 轨道：同一层（地下 / 地面 / 高架）的区段按颜色合并；有桥面、道床等细节的区段逐段画在合并描边之后
    const P = this.segPx, far = z < 12 || under >= 0.5, marks = [];
    let batch = new Map(), direct = [], physical = [], rank = '';
    const flush = () => {
      if (batch.size) {
        const es = Array.from(batch.values());
        if (far) for (const e of es) if (e.type !== 'underground' || under > 0.5) { ctx.globalAlpha = e.alpha; ctx.strokeStyle = e.type === 'elevated' ? TH.elevCase : TH.lineCase; ctx.lineWidth = e.width + 2.5; strokeArrs(ctx, e.arrs); }
        for (const e of es) if (e.look) sysLine(ctx, e.look, 0, e.arrs, e.col, e.alpha, e.width);   // 制式线型（v3.9）：快轨的深色边
        for (const e of es) { ctx.globalAlpha = far ? e.alpha : e.alpha * U.lerp(0.82, 1, under); ctx.strokeStyle = e.col; ctx.lineWidth = e.width; strokeArrs(ctx, e.arrs); }
        for (const e of es) if (e.look) sysLine(ctx, e.look, 1, e.arrs, e.col, e.alpha, e.width);   // 单轨的空心内芯
        for (const e of es) {
          ctx.globalAlpha = e.alpha;
          if (e.type === 'surface') { ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1, e.width * 0.22); ctx.setLineDash([e.width, e.width]); strokeArrs(ctx, e.arrs); ctx.setLineDash([]); }
          if (e.type === 'underground' && under < 0.5) { ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = Math.max(1, e.width * 0.18); ctx.setLineDash([2, e.width * 1.6]); strokeArrs(ctx, e.arrs); ctx.setLineDash([]); }
        }
        ctx.globalAlpha = 1; batch = new Map();
      }
      for (const a of direct) this.drawTrack(ctx, a[0], a[1], a[2], a[3], a[4], under, t, this._tunBatch && !(hlLine && hlLine !== a[0].seg.line), a[5]);
      direct = [];
      // 分岔处先铺完道床，再一起描正线，避免后画的桥面盖住汇入的钢轨。
      if (physical.length) {
        const k = z/CFG.CELL_M;
        for (const [tracks,alpha,colors] of physical) {
          ctx.globalAlpha = alpha; ctx.strokeStyle = rank === 'elevated' ? TH.elevCase : TH.lineCase;
          ctx.lineWidth = Math.max(3.5,5.7*k); strokeArrs(ctx,tracks);
          ctx.globalAlpha = .9*alpha; ctx.strokeStyle = TH.night ? '#303c4e' : '#ced7df';
          ctx.lineWidth = Math.max(2.5,4.9*k); strokeArrs(ctx,tracks);
          // 各线共用一条线路色带，沿区间交替显示，不再平移道床。
          ctx.globalAlpha = .82*alpha; ctx.lineWidth = Math.max(1.4,2.3*k);
          const span = Math.max(12,9*k);
          if (colors.length>1) ctx.setLineDash([span,(colors.length-1)*span]);
          for (let i=0;i<colors.length;i++) {
            ctx.strokeStyle = colors[i]; ctx.lineDashOffset = -i*span; this.strokeArr(ctx,tracks[0]);
          }
          if (colors.length>1) {ctx.setLineDash([]);ctx.lineDashOffset=0;}
        }
        for (const [tracks,alpha] of physical) {
          ctx.globalAlpha = alpha; ctx.strokeStyle = TH.night ? '#abc0d3' : '#445564';
          ctx.lineWidth = Math.max(1.1,1.65*k); strokeArrs(ctx,tracks);
        }
        ctx.globalAlpha = 1; physical = [];
      }
    };
    for (const q of list) {
      const cs = order[q].cs, s = cs.seg, line = C.net.lines[s.line];
      if (!line) continue;
      const bb = order[q].bbox;   // 粗略裁剪
      if (bb[2] < v.x0 - 6 || bb[0] > v.x1 + 6 || bb[3] < v.y0 - 6 || bb[1] > v.y1 + 6) continue;
      const col = AX.line(line), look = CM.Metro.sysLook(line);   // 制式线型（v3.9，与线路图一致）：轻轨、电车细线，单轨空心双线，市域快轨加粗深边
      let alpha = 1, width = lw * (look ? look.k : 1);
      if (s.type === 'underground') { alpha = U.lerp(0.92, 1, under); width *= U.lerp(0.95, 1.05, under); }
      else if (under > 0) alpha = U.lerp(1, 0.35, under);
      alpha *= lyrDim;
      if (s.type !== rank) { flush(); rank = s.type; }
      if (P.close && nearRail(C,cs)) {
        if (!cs.coHost || cs.coHost === s.id) {
          const members = ix.railLines.get(s.id) || [s.line];
          const colors = hlLine && members.includes(hlLine) ? [AX.line(C.net.lines[hlLine])] : members.map(l => AX.line(C.net.lines[l]));
          const a = hlLine && !members.includes(hlLine) ? .3 : 1;
          physical.push([P.physical(cs).tracks, alpha*P.close*a, colors]);
        }
        if (P.close === 1) {
          if (draft && ix.changed?.has(s.id)) marks.push([P.arr(cs),width]);
          continue;
        }
        alpha *= 1-P.close;
      }
      if (hlLine && hlLine !== s.line) alpha *= 0.3;
      const arr = P.schematic(cs);
      let plain = far;
      if (!plain && s.type === 'underground') { const d = this.segDeco(cs); plain = !d.water.length && !d.ground.length && !d.high.length && !d.raised && (z < 16 || !d.rails.length) && d.buried.length === 1 && d.buried[0][0] === 0 && d.buried[0][1] === arr.length / 2 - 1; }
      if (plain) {
        const key = col + '|' + alpha + '|' + width + (s.type === rank ? '' : s.type) + (look ? look.kind : '');
        let e = batch.get(key);
        if (!e) { e = { type: s.type, col: col, alpha: alpha, width: width, arrs: [], look: look }; batch.set(key, e); }
        e.arrs.push(arr);
      } else direct.push([cs, arr, col, alpha, width, look]);
      if (draft && ix.changed && ix.changed.has(s.id)) marks.push([arr, width]);
    }
    flush();
    if (marks.length) {
      ctx.globalAlpha = 0.9; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.setLineDash([5, 5]); ctx.lineDashOffset = -this.time * 12;
      for (const m of marks) { ctx.lineWidth = Math.max(1.2, m[1] * 0.3); this.strokeArr(ctx, m[0]); }
      ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.globalAlpha = 1;
    }
    const stH = i => rs.heights[i] < 0 ? rs.heights[i]*under*this.underDepth : rs.heights[i];
    // 车站
    const R0 = U.clamp(z * 0.11, 3.2, 9), portalA = (1 - under) * (1 - (this.layerFade || 0)), tmp = this._stTmp || (this._stTmp = { x: 0, y: 0 });
    // 站台平面（v3.9 玩家建议）：放大到能看清时画出各站台的走向与长度，建站后就看得到建设成果；接线前为灰色，接线后为线路颜色。
    // 地面、高架站在三维视图放大到站台模型后淡出，由模型接替；地下站的模型在地面只有出入口，站台轮廓一直画（pfU）
    const pfU = U.clamp((z - 10) / 4, 0, 1) * (1 - under), pfA = pfU * (CM.Settings.get('stationModels') !== false ? 1 - U.clamp((z - 18) / 6, 0, 1) * this.tEase : 1);
    for (let i = 0; i < C.stations.length; i++) {
      const s = C.stations[i];
      if (s.x < v.x0 - 1 || s.x > v.x1 + 1 || s.y < v.y0 - 1 || s.y > v.y1 + 1) continue;
      if (p3 && !this.stPx[i]) continue;
      const h = stH(i), lines = C.stationLines[i], inter = rs.inter[i] === 1;
      const r = R0 * stationScale(s) * (inter ? 1.4 : 1), serviced = C.serviced[i];
      let alpha = 1;
      if (hlLine && !lines.has(hlLine)) alpha = 0.35;
      alpha *= lyrDim;
      // 已接通的接驳口车站：在地图边缘画成线路颜色的双向箭头（drawPortals），这里不画站点圆
      if (s.portal && serviced && portalA > 0.5 && CM.Fac && CM.Fac.isPortalStation(s)) continue;
      if (!s.portal && (lines.size > 1 || (s.po && lines.size))) continue;
      if (p3 && this.stPx[i].underBox) {
        alpha *= 1 - this.underFocus;
        if (alpha < .01) continue;
      }
      if (pfU > 0.01 && !s.portal) this.drawPlatFoot(ctx, C, i, s, alpha * pfU, alpha * pfA, under);
      if(!p3&&z>=210)planDecor(this,ctx,s,alpha);
      ctx.globalAlpha = alpha;
      const p = this.P(s.x, s.y, h, tmp);
      if (s.type === 'underground' && under > 0.05) {
        const gp = this.P(s.x, s.y, 0);
        ctx.strokeStyle = 'rgba(90,100,120,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(gp.x, gp.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      }
      if (s.type === 'elevated' && this.tEase > 0.05) {
        const gp = this.P(s.x, s.y, 0);
        ctx.strokeStyle = 'rgba(120,124,130,0.7)'; ctx.lineWidth = Math.max(2, r * 0.6); ctx.beginPath(); ctx.moveTo(gp.x, gp.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      }
      const lvs = C.stLevels && C.stLevels[i];
      const e = this.stationSprite(C, i, s, h, r, lw, rs.inter[i], lines, serviced, rs);
      if (e) { const k = r / e.b, hw = e.half * k; ctx.drawImage(e.cv, e.sx, e.sy, e.sw, e.sh, p.x - hw, p.y - hw, hw * 2, hw * 2); }
      else this.paintStationCore(ctx, C, i, s, p, h, r, lw, inter, lines, serviced);
      const todLv = g.net.stations[s.id] ? g.net.stations[s.id].tod || 0 : 0;
      if (todLv && serviced) this.drawTodMark(ctx, p.x, p.y, r, inter ? Math.max(2.2, r * 0.3) : Math.max(1.8, r * 0.36), todLv);
      if (lvs && lvs.length > 1 && serviced) levelBadge(ctx, p.x + (todLv ? -r : r) * 0.85, p.y - r * 0.85, Math.max(12, r * 1.4), lvs, TH.stInter);
    }
    ctx.globalAlpha = 1;
  };
  // 平面视图的线网缓存图：比屏幕大一圈。平移在边距内直接贴图（对齐到物理像素），缩放时先缩放旧图，停下或约 120 ms 后重画
  Renderer.prototype.blitMetroLayer = function (ctx, C, ix, rs, lw, hlLine, lyrDim) {
    const w = this.w, h = this.h, dpr = this.dpr, mx = Math.round(w * 0.18), my = Math.round(h * 0.18), z = this.z, ox = this.ox, oy = this.oy, cam = this.cam, now = performance.now();
    const key = ix.seq + '|' + rs.sig + '|' + (hlLine || '') + '|' + Math.round(lyrDim * 40) + '|' + this.detail.tier + '|' + this.game.netVersion + '|' + (this.game.city.terrainVer || 0) + '|' + w + '|' + h + '|' + (rs.mnet ? rs.xLinks.length : -1) + '|' + !!this.layerFade + '|' + (this.game.fleet?.ver || 0);
    let L = this._mLayer, redo = !L || L.key !== key;
    if (!redo) {
      const k = z / L.z;
      if (Math.abs(k - 1) < 1e-6) redo = Math.abs(ox - L.ox) > mx || Math.abs(oy - L.oy) > my;
      else {
        const x0 = ox - k * (L.ox + mx), y0 = oy - k * (L.oy + my), zooming = Math.abs(cam.tz - cam.zoom) > cam.zoom * 0.002 || !!cam.fly || !!cam.tween;
        redo = !zooming || now - L.at > 120 || x0 > 0 || y0 > 0 || x0 + k * (w + 2 * mx) < w || y0 + k * (h + 2 * my) < h;
      }
    }
    if (redo) {
      const cw = Math.round((w + 2 * mx) * dpr), ch = Math.round((h + 2 * my) * dpr);
      if (!L) L = this._mLayer = { cv: makeCanvas(cw, ch) };
      if (L.cv.width !== cw || L.cv.height !== ch) { L.cv.width = cw; L.cv.height = ch; }
      const x = L.ctx || (L.ctx = L.cv.getContext('2d')), v = this.view;
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch); x.setTransform(dpr, 0, 0, dpr, mx * dpr, my * dpr);
      this._paintMg = Math.max(mx, my);
      this.paintMetro(x, C, ix, rs, { x0: v.x0 - mx / z, y0: v.y0 - my / z, x1: v.x1 + mx / z, y1: v.y1 + my / z }, 0, 0, lw, hlLine, lyrDim, null);
      this._paintMg = 0;
      L.key = key; L.z = z; L.ox = ox; L.oy = oy; L.at = now;
    }
    const k = z / L.z;
    if (Math.abs(k - 1) < 1e-6) ctx.drawImage(L.cv, Math.round((ox - L.ox - mx) * dpr) / dpr, Math.round((oy - L.oy - my) * dpr) / dpr, w + 2 * mx, h + 2 * my);
    else ctx.drawImage(L.cv, ox - k * (L.ox + mx), oy - k * (L.oy + my), k * (w + 2 * mx), k * (h + 2 * my));
  };
  // 普通地图按屏幕像素画换乘标识。只有正在调整的站点和三维实体近景需要真实站台位置。
  Renderer.prototype.drawInterchanges = function (ctx, C, ui, rs, under, dim) {
    const MT = CM.Metro, ix = this.metroOrder, sel = ui && ui.selection, tools = ui && ui.tools;
    const chosen = sel && sel.kind === 'station' ? sel.id : null;
    const hover = tools && tools.hover && tools.hover.kind === 'station' ? tools.hover.id : null;
    const editLinks = tools && (tools.tool === 'edit' || tools.tool === 'demolish' || (tools.tool === 'station' && tools.stationMode === 'link'));
    const z = this.z, v = this.view, mc = 1 / CFG.CELL_M;
    const models = !!this.p3 && CM.Settings.get('stationModels') !== false;
    const page = ui?.stack?.at(-1);
    const building = page?.kind === 'station' && !ui.right?.classList.contains('closed') &&
      (ui._tab?.station === 'build' || !this.game.net.stations[page.id]) ? page.id : null;
    const volumes = this._hub3D || (this._hub3D = []);
    volumes.length = 0;
    const hits = this._platHits || (this._platHits = []);
    hits.length = 0;
    ctx.save(); ctx.lineCap = 'round';
    // 异站步行通道仍是可修建、加宽和拆除的设施。仅在查看端站或编辑时揭示。
    for (const [a, b, wide, active] of rs.xLinks) {
      const A = C.stations[a], B = C.stations[b];
      if (!A || !B || (!editLinks && chosen !== A.id && chosen !== B.id)) continue;
      const h = (i,s) => rs.heights ? (rs.heights[i] < 0 ? rs.heights[i]*under*this.underDepth : rs.heights[i]) : this.trackH(s.type);
      const p = this.P(A.x, A.y, h(a,A)), q = this.P(B.x, B.y, h(b,B));
      ctx.setLineDash(active ? [] : [4, 4]);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
      ctx.strokeStyle = TH.stInter; ctx.globalAlpha = .85; ctx.lineWidth = wide ? 7 : 5; ctx.stroke();
      ctx.strokeStyle = TH.stFill; ctx.lineWidth -= 3; ctx.stroke();
    }
    ctx.setLineDash([]);
    if (!ix.hubs) {
      ix.hubs = [];
      for (let i = 0; i < C.stations.length; i++) {
        const s = C.stations[i];
        if (s.portal || !(C.stationLines[i].size > 1 || (s.po && C.stationLines[i].size))) continue;
        ix.hubs.push({ i });
      }
    }
    // 单线地下站近看时也按实体站台拾取，仅追加当前视口内已有模型的车站。
    const singles = this._underSingles, n = ix.hubs.length;
    for (let j = 0; j < n + (singles?.length || 0); j++) {
      const i = j < n ? ix.hubs[j].i : singles[j - n], s = C.stations[i];
      if (s.x < v.x0 - 2 || s.x > v.x1 + 2 || s.y < v.y0 - 2 || s.y > v.y1 + 2) continue;
      const hot = s.id === chosen || s.id === hover, center = this.stPx[i];
      const lines = C.stationLines[i], levels = C.stLevels?.[i];
      const editing = s.id === building || (s.id === chosen && tools?.tool === 'edit');
      const waiting = this.underFocus > .01 && center && !center.underBox && (levels ? levels.includes('underground') : s.type === 'underground');
      const physical = !waiting && models && C.serviced[i] && z > 80 && this.tEase > .5 && !this.layerFade && under !== .5 &&
        (under > .5 ? (levels ? levels.includes('underground') : s.type === 'underground')
          : (levels ? levels.some(t => t !== 'underground') : s.type !== 'underground'));
      // 保留普通换乘标识；只有真正放大至共轨或新站型时才需要看清实际股道。
      const planView = !this.p3 && z >= 200 && !this.layerFade &&
        (C.tiers?.coGroups?.has(s.id) || extraLayout(s.pf) || s.design?.platforms?.some(q => extraLayout(q.pf)));
      if (lines.size > 1 && !editing && !physical && !planView) {
        if (!center) continue;
        const r = center.r = U.clamp(5 + z * .09, 6.5, 11);
        const fade = ui?.highlightLine && !lines.has(ui.highlightLine) ? .35 : 1;
        ctx.globalAlpha = fade * dim;
        this.paintStationCore(ctx, C, i, s, center, 0, r, this.lineWidthPx(), true, lines, C.serviced[i]);
        const tod = this.game.net.stations[s.id]?.tod;
        if (tod && C.serviced[i]) this.drawTodMark(ctx, center.x, center.y, r, Math.max(2.2, r * .3), tod);
        if (levels?.length > 1) levelBadge(ctx, center.x + (tod ? -r : r), center.y - r, 12, levels, TH.stInter);
        continue;
      }
      if (center && j < n) center.platforms = true;
      let bars = stationBars(this, C, i, s);
      // 同台标记仍最后画，绘制顺序不改实体模型的首站台。
      if (s.xp && j < n) {
        const hub = ix.hubs[j];
        if (hub.source !== bars) {
          hub.source = bars;
          hub.sorted = bars.slice().sort((a, b) => Number(!!a.mate) - Number(!!b.mate));
        }
        bars = hub.sorted;
      }
      const box = center?.underBox;
      // 近景只用当前层的实体站台计算点击范围与站名位置，编辑时仍展示各层。
      const activeLayerOnly = physical && !editing && lines.size > 1;
      let cx = 0, cy = 0, count = 0;
      for (const bar of bars) {
        if (activeLayerOnly && (bar.t === 'underground') !== (under > .5)) continue;
        if (bar.deck && !this.p3 && z <= 135) continue;
        const line = C.net.lines[bar.lid]; if (!line && !box) continue;
        const ca = Math.cos(bar.a), sa = Math.sin(bar.a);
        const x = s.x + ca * bar.al - sa * bar.off, y = s.y + sa * bar.al + ca * bar.off;
        const tier = bar.tier ?? MT.platformTier(C.tiers, s, bar.lid);
        let h = CFG.metro.height[bar.t] + MT.tierOffset(bar.t, tier);
        if (h < 0) h *= under * this.underDepth;
        const { half, ly } = bar;
        const p = this.P(x, y, h), a = this.P(x - ca * half, y - sa * half, h), b = this.P(x + ca * half, y + sa * half, h);
        if (!Number.isFinite(p.x + p.y + a.x + a.y + b.x + b.y)) continue;
        if (Math.max(a.x, b.x) < -24 || Math.min(a.x, b.x) > this.w + 24 || Math.max(a.y, b.y) < -24 || Math.min(a.y, b.y) > this.h + 24) continue;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const halfPx = Math.max(8, len * .5), ux = dx / len, uy = dy / len;
        const width = U.clamp(6 + z * .032, 7, 18);
        let shift = 0;
        if (bar.lane && !box) {
          // 远景中同向站台至少相隔一个色条，近景仍对准实际站台。
          const gap = PLAT_GAP[bar.t] || .15;
          const near = this.P(x - sa * gap, y + ca * gap, h);
          const extra = bar.lane * Math.max(0, width + 1.5 - Math.hypot(near.x - p.x, near.y - p.y));
          if (this.p3) {
            shift = extra * gap / Math.max(gap * z * .4, Math.hypot(near.x - p.x, near.y - p.y));
            this.P(x - sa * shift, y + ca * shift, h, p);
          } else { p.x -= uy * extra; p.y += ux * extra; }
        }
        cx += p.x; cy += p.y; count++;
        const detailed = !waiting && models && C.serviced[i] && (bar.t === 'underground' ? under > .5 : under < .5 && this.tEase > .5 && !this.layerFade) && z > 80;
        const edge = this.P(x - sa * (shift + ly.out * mc), y + ca * (shift + ly.out * mc), h);
        const radius = Math.abs((edge.y - p.y) * ux - (edge.x - p.x) * uy);
        const w = bar.mate ? Math.max(width * 1.6, 2 * radius) : (s.design || bar.coLines || ly.tracks) && !this.p3 ? Math.max(width, 2 * radius) : width;
        hits.push({ id: s.id, x: p.x, y: p.y, ux, uy, half: halfPx, r: Math.max(6, w / 2, detailed ? radius : 0) });
        if (box) {
          // 端点加上站体半宽，包含站厅投影，避让文字与快捷条。半宽在屏幕上的横纵分量随视角变化。
          const ex = Math.max(8, Math.abs(edge.x - p.x) + 4), ey = Math.max(8, Math.abs(edge.y - p.y) + 4);
          box.x0 = Math.min(box.x0, a.x - ex, b.x - ex); box.x1 = Math.max(box.x1, a.x + ex, b.x + ex);
          box.y0 = Math.min(box.y0, a.y - ey, b.y - ey); box.y1 = Math.max(box.y1, a.y + ey, b.y + ey);
          if (!line) continue;
        }
        const fade = (ui?.highlightLine && ui.highlightLine !== bar.lid && ui.highlightLine !== bar.mate && !bar.coLines?.includes(ui.highlightLine) ? .35 : 1) * dim;
        if (detailed && !hot) continue;
        const colors = bar.mate ? [AX.line(line), AX.line(C.net.lines[bar.mate])] : bar.coLines ? bar.coLines.map(lid => AX.line(C.net.lines[lid])) : [AX.line(line)];
        if (this.p3) {
          const scale = Math.max(z * .5, Math.min(z * 2, len / (2 * half)));
          const outline = bar.t === 'underground' && under < .5 && z > 85;
          volumes.push({ x: x - sa * shift, y: y + ca * shift, h, a: bar.a, ca, sa, scale, fade, hot, detailed, pairLayout: ly.inner ? ly : null,
            len: Math.max(half * 2, 16 / scale), outline, width: detailed ? 2 * ly.out * mc : Math.max(2 * ly.out * mc, w / scale), colors: colors.slice(0,6).map(hexRgb) });
          continue;
        }
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(dy, dx));
        if (hot) {
          ctx.globalAlpha = .94; ctx.strokeStyle = TH.night ? '#dcefff' : '#ffffff'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.roundRect(-halfPx - 2, -w / 2 - 2, halfPx * 2 + 4, w + 4, 4); ctx.stroke();
        }
        if ((s.design || bar.coLines || ly.tracks) && !bar.mate && z > 135) {
          const k = w / (2 * ly.out);
          ctx.globalAlpha = fade * (bar.deck ? .52 : .88);
          if (!bar.deck) {
            ctx.fillStyle = TH.night ? '#202b3c' : '#e9edf2';
            ctx.beginPath();ctx.roundRect(-halfPx,-w/2,halfPx*2,w,3);ctx.fill();
            ctx.fillStyle = TH.night ? '#9aaabd' : '#465663';
            for (const d of layoutTracks(ly)) ctx.fillRect(-halfPx,(d-.72)*k,halfPx*2,Math.max(1.2,1.44*k));
            planTracks(ctx,s,bar.lid,ly,half*CFG.CELL_M,z/CFG.CELL_M);
          }
          const bands = s.design?.style ? [CM.StationDesign.palette(s.design,colors[0]).accent] : colors;
          if (MT.platForm(s,bar.lid) === 'stackIsland') {
            const mate = bars.find(o => o !== bar && MT.platForm(s,o.lid) === 'stackIsland');
            if (mate) bands.unshift(AX.line(C.net.lines[mate.lid]));
          }
          for (const [at,hw] of ly.plats) for (let j=0;j<bands.length;j++) {
            ctx.fillStyle = bands[j];
            ctx.fillRect(-halfPx + j*2*halfPx/bands.length,(at-hw)*k,2*halfPx/bands.length,2*hw*k);
          }
        } else if (bar.mate) {
          // 按实际横断面绘制外、内、内、外四股轨道。远景等比放大，近景对准列车。
          const k = w / (2 * ly.out);
          const stripe = (y, size, fill, radius) => {
            ctx.fillStyle = fill;
            ctx.beginPath(); ctx.roundRect(-halfPx, y - size / 2, halfPx * 2, size, radius); ctx.fill();
          };
          ctx.globalAlpha = fade * .93;
          stripe(0, w, TH.night ? '#202b3c' : '#35455a', 3);
          for (const side of [-1, 1]) {
            const [at, hw] = ly.plats[side < 0 ? 0 : 1];
            stripe(at * k, 2 * hw * k, TH.night ? '#cad4df' : '#f1f4fa', 1.5);
            stripe(side * ly.tk * k, ly.E * k * 1.55, colors[0], 1);
            stripe(side * ly.inner * k, ly.E * k * 1.55, colors[1], 1);
          }
        } else colors.forEach(function (col, j) {
          const band = w / colors.length, yy = -w / 2 + j * band;
          ctx.fillStyle = col; ctx.globalAlpha = hot ? .58 : fade * .31;
          ctx.beginPath(); ctx.roundRect(-halfPx, yy, halfPx * 2, band, Math.min(2.5, band / 2)); ctx.fill();
          ctx.globalAlpha = hot ? 1 : fade * .92;
          ctx.fillRect(-halfPx, yy + band / 2 - 1, halfPx * 2, 2);
        });
        ctx.globalAlpha = fade; ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(19,39,64,.5)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, hot ? 3.5 : 2.55, 0, Math.PI * 2); ctx.stroke(); ctx.fill();
        ctx.restore();
      }
      if(!this.p3&&z>=210)planDecor(this,ctx,s,dim);
      if (center && count) {
        center.labelX = cx / count; center.labelY = cy / count;
        if (box) {
          const top = this.P(s.x, s.y, 0, this._stTmp || (this._stTmp = {}));
          box.y0 = Math.min(box.y0, top.y - 8);
          continue;
        }
        const tod = this.game.net.stations[s.id]?.tod;
        ctx.globalAlpha = dim;
        if (tod) this.drawTodMark(ctx, center.labelX, center.labelY, center.r, 2.2, tod);
        const levels = C.stLevels && C.stLevels[i];
        if (levels && levels.length > 1) levelBadge(ctx, center.labelX + (tod ? -10 : 10), center.labelY - 10, 12, levels, TH.stInter);
      }
    }
    ctx.restore();
  };
  Renderer.prototype.drawMetro = function (ctx, ui) {
    const g = this.game;
    const draft = g.draft ? g.draftCompiled() : null;
    const C = draft || g.compiled;
    const under = U.smooth(this.cam.under), t = this.tEase;
    const lw = this.lineWidthPx();
    const v = this.view;
    const sel = ui ? ui.selection : null;
    const hlLine = ui && ui.highlightLine;
    const lyrDim = this.layer === 'cong' || this.layer === 'flow' ? 1 - 0.65 * (this.layerFade || 0) * (this.layerOpacity ?? 1) : 1;   // 拥堵、出行方向图层下淡化地铁
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (!this.segPx) this.segPx = new SegPx(this);
    // 草案中被删除的正式轨道（虚影）
    if (draft) {
      g.compiled.segs.forEach((cs, id) => {
        if (draft.segs.has(id)) return;
        let inBase = false;
        draft.segs.forEach(function (d) { if (d.seg.base && d.seg.base.indexOf(id) >= 0) inBase = true; });
        if (inBase) return;
        const arr = this.segScreen(cs, under);
        ctx.strokeStyle = 'rgba(214,48,49,0.55)'; ctx.lineWidth = lw; ctx.setLineDash([lw * 1.2, lw * 1.2]);
        this.strokeArr(ctx, arr); ctx.setLineDash([]);
      });
    }
    if (!this.metroOrder || this.metroOrder.C !== C) {
      const order = [], rank = { underground: 0, surface: 1, elevated: 2 }, railLines = new Map(), virtual = new Map();
      C.segs.forEach(function (cs) {
        const s = cs.seg;
        if (C.net.stations[s.a].v && !virtual.has(s.a)) virtual.set(s.a,{lid:s.line,height:cs.h[0]});
        if (C.net.stations[s.b].v && !virtual.has(s.b)) virtual.set(s.b,{lid:s.line,height:cs.h[cs.h.length-1]});
        if (cs.coHost) {
          if (!railLines.has(cs.coHost)) railLines.set(cs.coHost, []);
          railLines.get(cs.coHost).push(cs.seg.line);
        }
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of cs.g.pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
        order.push({ cs: cs, bbox: [x0, y0, x1, y1] });
      });
      order.sort(function (a, b) { return rank[a.cs.seg.type] - rank[b.cs.seg.type]; });
      this.metroOrder = { C: C, seq: (this._metroSeq = (this._metroSeq || 0) + 1), order: order, railLines, virtual, grid: CM.Geo.buckets(order, 8, g.city.W, g.city.H), rs: null, changed: null };
    }
    const ix = this.metroOrder, rs = this.stationInfo(C, ix);
    // 三维轨道：WebGL 网格一次包含全部区段（GPU 自己裁剪），只在线网或外观变化时重建；以前随视野变化每帧重建，线路多时平移缩放明显卡顿
    if (this.p3 && this.v3.beginTracks(this, C, ix.seq + '|' + (hlLine || '') + '|' + lyrDim.toFixed(2) + '|' + under.toFixed(2) + '|' + rs.sig)) {
      for (const it of ix.order) {
        const cs = it.cs, s = cs.seg, line = C.net.lines[s.line];
        if (!line) continue;
        const look = CM.Metro.sysLook(line), col = AX.line(line);   // 制式线型（v3.9，与 2D、线路图一致）
        let alpha = 1, width = lw * (look ? look.k : 1);
        if (s.type === 'underground') { alpha = U.lerp(0.92, 1, under); width *= U.lerp(0.95, 1.05, under); }
        else if (under > 0) alpha = U.lerp(1, 0.35, under);
        if (hlLine && hlLine !== s.line) alpha *= 0.3;
        if (look && look.kind === 'edge') this.v3.queueTrack(this, cs, CM.Metro.sysEdgeCol(col), alpha * lyrDim, width, (width + 3.5) / width);
        this.v3.queueTrack(this, cs, col, alpha * lyrDim, width);
        if (look && look.kind === 'hollow') this.v3.queueTrack(this, cs, CM.Metro.sysCoreCol(col), alpha * lyrDim, width, 0.46);
      }
    }
    // 草案标记：与正式线网相比有变化的区段（每份草案只比较一次）
    if (draft && !ix.changed) ix.changed = this.changedTracks(C);
    this.segPx.begin(C, ix, under, lw, hlLine);
    this.updateStationPx(C, rs, under, ui);
    if (this.p3 && this._mLayer) { this._mLayer.cv.width = this._mLayer.cv.height = 1; this._mLayer = null; }
    if (!this.p3 && !draft && under === 0 && t === 0 && C.segs.size >= 150) this.blitMetroLayer(ctx, C, ix, rs, lw, hlLine, lyrDim);
    else this.paintMetro(ctx, C, ix, rs, v, under, t, lw, hlLine, lyrDim, draft);
    // 选中的区段
    if (sel && sel.kind === 'seg' && !this.p3) {
      const cs = C.segs.get(sel.id), L = cs && C.net.lines[cs.seg.line];
      if (L) { ctx.globalAlpha = 0.35; ctx.strokeStyle = AX.line(L); ctx.lineWidth = lw + 8; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; this.strokeArr(ctx, this.segPx.arr(cs)); ctx.globalAlpha = 1; }
    }
    this.drawWalkTransferHints(ctx, C, ui, rs.xLinks);
    this.drawStationModels(ctx, C, under);
    this.drawInterchanges(ctx, C, ui, rs, under, lyrDim);
    // 仅在近景选中车站时标出设计图上的出口。标注不参与地图命中，避免盖住选线和建站操作。
    if (!this.p3 && sel?.kind === 'station' && this.z > 90 && !this.layerFade) {
      const st = C.net.stations[sel.id], exits = st?.design?.exits;
      if (exits?.length) {
        const used = [], r = U.clamp(this.z * .04, 6.5, 10);
        ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='600 '+Math.round(r*1.25)+'px '+BASE_FONT;
        for(let j=0;j<exits.length;j++){
          const e=exits[j], p=this.P(st.x+e.x/CFG.CELL_M,st.y+e.y/CFG.CELL_M,0);
          if(used.some(q=>Math.hypot(p.x-q[0],p.y-q[1])<2*r+3))continue;
          used.push([p.x,p.y]);
          ctx.fillStyle='#157b76';ctx.strokeStyle='#ffffff';ctx.lineWidth=1.4;ctx.globalAlpha=.96;
          ctx.beginPath();ctx.roundRect(p.x-r,p.y-r,r*2,r*2,3);ctx.fill();ctx.stroke();
          ctx.fillStyle='#ffffff';ctx.fillText(String.fromCharCode(65+j),p.x,p.y+.5);
        }
        ctx.restore();
      }
    }
    this.drawVirtualNodes(ctx, C, ui, under);
    // 草案新站与选中车站的动态标记
    if (draft || (sel && sel.kind === 'station')) {
      const stPx = this.stPx;
      for (let i = 0; i < C.stations.length; i++) {
        const s = C.stations[i], p = stPx[i]; if (!p) continue;
        if (p.platforms || p.underBox) continue;
        if (draft && !g.net.stations[s.id]) {
          ctx.strokeStyle = 'rgba(30,136,229,0.9)'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.lineDashOffset = -this.time * 10;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 4, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
        }
        if (sel && sel.kind === 'station' && sel.id === s.id) {
          const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
          ctx.strokeStyle = 'rgba(30,136,229,' + (0.5 + 0.4 * pulse) + ')'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 5 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
    this.drawnC = C;
  };
  // 虚拟节点（v3.0）：不停车的线路控制点，平时不显示；绘线、修改、选择、拆除工具下和选中时画成线路颜色的小菱形，可以点选、拖动和拆除
  Renderer.prototype.drawVirtualNodes = function (ctx, C, ui, under) {
    const net = C.net, tool = ui && ui.tools ? ui.tools.tool : null, sel = ui ? ui.selection : null, v = this.view;
    const show = tool === 'line' || tool === 'edit' || tool === 'select' || tool === 'demolish';
    this._vnPx = null;
    if (!net || (!show && !(sel && sel.kind === 'station' && net.stations[sel.id] && net.stations[sel.id].v))) return;
    const px = this._vnPx = [];   // 本帧虚拟节点的屏幕位置（拾取用，见 pickStation）
    const r = U.clamp(this.z * 0.07, 2.6, 6), tmp = this._vnTmp || (this._vnTmp = { x: 0, y: 0 });
    for (const id in net.stations) {
      const s = net.stations[id]; if (!s.v) continue;
      if (s.x < v.x0 - 1 || s.x > v.x1 + 1 || s.y < v.y0 - 1 || s.y > v.y1 + 1) continue;
      if (!show && sel.id !== id) continue;
      const node = this.metroOrder.virtual.get(id), lid = node?.lid, L = lid ? net.lines[lid] : null;
      let hh = node?.height ?? CFG.metro.height[s.type]; if (hh < 0) hh = hh * under * this.underDepth;
      const p = this.P(s.x, s.y, hh, tmp), on = sel && sel.kind === 'station' && sel.id === id;
      px.push({ id: id, x: p.x, y: p.y });
      ctx.globalAlpha = 1; ctx.fillStyle = TH.stFill || '#fff'; ctx.strokeStyle = L ? AX.line(L) : '#607080'; ctx.lineWidth = on ? 2.4 : 1.6;
      ctx.beginPath(); ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x + r, p.y); ctx.lineTo(p.x, p.y + r); ctx.lineTo(p.x - r, p.y); ctx.closePath(); ctx.fill(); ctx.stroke();
      if (on) { ctx.strokeStyle = 'rgba(30,136,229,0.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2); ctx.stroke(); }
    }
  };
  // ---------------- 轨道建设方式（v2.0） ----------------
  // 每个编译后的区段只计算一次装饰数据（采样下标）：越水区间、地下 / 地面 / 高出地面各段、桥墩与铁路交叉。
  // 远景（缩放 < 12）与地下视图沿用原有画法；中近景按轨面高度分段绘制，每帧只做描边，不重算几何。
  const DECO_BURIED = -0.035, DECO_FLAT = 0.004;   // 轨面低于约 1/3 埋深视为地下段
  function decoRuns(n, test) {
    const out = []; let s = -1;
    for (let i = 0; i < n; i++) {
      if (test(i)) { if (s < 0) s = i; } else if (s >= 0) { out.push([Math.max(0, s - 1), i]); s = -1; }
    }
    if (s >= 0) out.push([Math.max(0, s - 1), n - 1]);
    return out;
  }
  Renderer.prototype.segDeco = function (cs) {
    const city = this.game.city, tv = (city.uid || 0) * 4096 + (city.terrainVer || 0);
    let d = this.segDecos.get(cs);
    if (d && d.tv === tv) return d;
    const pts = cs.g.pts, cum = cs.g.cum, hs = cs.h, n = pts.length;
    const wet = new Uint8Array(n);
    for (let i = 0; i < n; i++) wet[i] = city.waterDistAt(pts[i][0], pts[i][1]) < 0 ? 1 : 0;
    const elevH = CFG.metro.height.elevated;
    // 桥墩：高出地面的部分约每 50 m 一座，水中约每 100 m
    const piers = []; let next = -1, raised = false;
    for (let i = 0; i < n; i++) if (hs[i] > DECO_FLAT * 3) { raised = true; if (cum[i] >= next) { piers.push(i); next = cum[i] + (wet[i] ? 0.4 : 0.2); } }
    // 与运营中铁路的交叉：取铁路在交叉点的走向
    const rails = [];
    for (const kind of ['railSurf', 'railVia']) for (const p of cs.g[kind] || []) {
      const f = CM.Geo.rail[p[2]]; let ang = 0, best = Infinity;
      if (f && f.p) for (let q = 0; q + 3 < f.p.length; q += 2) { const dd = U.distToSeg(p[0], p[1], f.p[q], f.p[q + 1], f.p[q + 2], f.p[q + 3]); if (dd < best) { best = dd; ang = Math.atan2(f.p[q + 3] - f.p[q + 1], f.p[q + 2] - f.p[q]); } }
      let bi = 0, bd = Infinity;
      for (let i = 0; i < n; i++) { const dx = pts[i][0] - p[0], dy = pts[i][1] - p[1], dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; bi = i; } }
      rails.push({ i: bi, x: p[0], y: p[1], ang: ang, via: kind === 'railVia' });
    }
    d = {
      tv: tv, wet: wet, piers: piers, raised: raised, rails: rails,
      water: decoRuns(n, function (i) { return wet[i] === 1; }),
      buried: decoRuns(n, function (i) { return hs[i] < DECO_BURIED; }),
      ground: decoRuns(n, function (i) { return Math.abs(hs[i]) <= DECO_FLAT; }),
      high: decoRuns(n, function (i) { return hs[i] > DECO_FLAT; }),
      ramp: decoRuns(n, function (i) { return hs[i] > DECO_FLAT && hs[i] < elevH - DECO_FLAT; }),
    };
    this.segDecos.set(cs, d);
    return d;
  };
  function strokeArrs(ctx, arrs) {
    ctx.beginPath();
    for (const arr of arrs) { ctx.moveTo(arr[0], arr[1]); for (let i = 2; i < arr.length; i += 2) ctx.lineTo(arr[i], arr[i + 1]); }
    ctx.stroke();
  }
  // 制式线型（v3.9，Metro.sysLook，与线路图一致）：pass 0 在线路本色之前画市域快轨的深色边，pass 1 在本色之后、中线标记之前画单轨空心双线的淡色内芯
  function sysLine(ctx, look, pass, arrs, col, alpha, width) {
    if (pass === 0 && look.kind === 'edge') { ctx.globalAlpha = alpha; ctx.strokeStyle = CM.Metro.sysEdgeCol(col); ctx.lineWidth = width + 3.5; strokeArrs(ctx, arrs); }
    else if (pass === 1 && look.kind === 'hollow') { ctx.globalAlpha = alpha; ctx.strokeStyle = CM.Metro.sysCoreCol(col); ctx.lineWidth = width * 0.46; strokeArrs(ctx, arrs); }
  }
  function strokeRange(ctx, arr, r) {
    ctx.beginPath(); ctx.moveTo(arr[r[0] * 2], arr[r[0] * 2 + 1]);
    for (let i = r[0] + 1; i <= r[1]; i++) ctx.lineTo(arr[i * 2], arr[i * 2 + 1]);
    ctx.stroke();
  }
  // 屏幕折线的平行线（像素偏移，正值在前进方向左侧）：栏杆、挡墙
  function strokeOffset(ctx, arr, r, off) {
    const n = arr.length / 2;
    ctx.beginPath();
    for (let i = r[0]; i <= r[1]; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const dx = arr[b * 2] - arr[a * 2], dy = arr[b * 2 + 1] - arr[a * 2 + 1], l = Math.hypot(dx, dy) || 1;
      const x = arr[i * 2] + dy / l * off, y = arr[i * 2 + 1] - dx / l * off;
      if (i === r[0]) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // 屏幕折线整体平移 off 像素（前进方向左侧为正），返回新数组，不改动缓存的原数组
  function shiftArr(arr, off) {
    const n = arr.length / 2, out = new Float32Array(arr.length);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const dx = arr[b * 2] - arr[a * 2], dy = arr[b * 2 + 1] - arr[a * 2 + 1], l = Math.hypot(dx, dy) || 1;
      out[i * 2] = arr[i * 2] + dy / l * off; out[i * 2 + 1] = arr[i * 2 + 1] - dx / l * off;
    }
    return out;
  }
  function arrAngle(arr, i) {
    const n = arr.length / 2, a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    return Math.atan2(arr[b * 2 + 1] - arr[a * 2 + 1], arr[b * 2] - arr[a * 2]);
  }
  Renderer.prototype.drawWalkTransferHints = function (ctx,C,ui,existing) {
    this.walkTransferHints=[];const g=this.game,T=CM.tools,model=g.model;
    if(CFG.walk.autoTransfer!==true)return;   // v3.7 起车站之间不再自动步行换乘（换乘通道由玩家自建），不再画「可步行换乘」提示
    if(g.pending||g.jumping||!model||!model.walkTransferPreview||!T||T.tool!=='line'||(ui&&ui.blocking()))return;
    const walk=g.city.walk,rules=CFG.walk.transferMaxM+':'+CFG.metro.minSpacingM;
    let cache=this._walkHintCache;
    if(!cache||cache.C!==C||cache.walk!==walk||cache.rules!==rules){cache=this._walkHintCache={C,walk,rules,links:[]};
      const seen=new Set((existing||[]).map(p=>[C.stations[p[0]].id,C.stations[p[1]].id].sort().join('|')));
      if(g.draft)for(let i=0;i<C.stations.length;i++){
        const s=C.stations[i],old=g.net.stations[s.id];
        if(old&&U.dist(old.x,old.y,s.x,s.y)<1e-7&&g.compiled.serviced[g.compiled.sIndex.get(s.id)])continue;
        const lines=C.stationLines[i];if(!C.serviced[i]&&T.chain!==s.id)continue;
        const targets=C.stations.filter((b,k)=>b.id!==s.id&&C.serviced[k]&&!Array.from(lines).some(l=>C.stationLines[k].has(l))&&U.dist(s.x,s.y,b.x,b.y)*CFG.CELL_M+1e-6>=CFG.metro.minSpacingM);
        for(const link of model.walkTransferPreview(s,targets)){const key=[s.id,link.station].sort().join('|');if(seen.has(key))continue;seen.add(key);cache.links.push({from:s.id,to:link.station,metres:link.metres,path:link.path});}
      }
    }
    const hints=cache.links.slice(),cursor=T.snapPt||T.cursor;
    if(cursor&&Number.isFinite(cursor.x+cursor.y)&&T.hover?.kind!=='station'){
      const key=[cursor.x,cursor.y,T.lineChoice,T.buildType,T.chain].join(':');
      if(cache.hoverKey!==key){cache.hoverKey=key;cache.hover=[];
        const valid=CM.Metro.checkSite(g.city,cursor.x,cursor.y,T.buildType).ok&&!C.stations.some(s=>U.dist(s.x,s.y,cursor.x,cursor.y)*CFG.CELL_M+1e-6<CFG.metro.minSpacingM);
        if(valid){const targets=C.stations.filter((s,i)=>C.serviced[i]&&!C.stationLines[i].has(T.lineChoice));for(const link of model.walkTransferPreview(cursor,targets))cache.hover.push({from:'@cursor',to:link.station,metres:link.metres,path:link.path,hover:true});}
      }hints.push(...cache.hover);
    }
    this.walkTransferHints=hints;if(!hints.length)return;
    ctx.save();ctx.strokeStyle=TH.stInter;ctx.globalAlpha=.3;ctx.lineWidth=1.4;ctx.setLineDash([3,5]);ctx.lineCap='round';ctx.beginPath();
    for(const h of hints){for(let i=0;i<h.path.length;i++){const p=this.P(h.path[i][0],h.path[i][1],0);if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);}}ctx.stroke();ctx.restore();
  };
  // batched：隧道外廓与越江隧道已在 drawMetro 中合并描边
  Renderer.prototype.drawTrack = function (ctx, cs, arr, col, alpha, width, under, t, batched, look) {
    if (this.p3) { this.v3.queueTrack(this, cs, col, alpha, width); return; }
    const s = cs.seg, z = this.z;
    if (z < 12 || under >= 0.5) {
      // 远景与地下视图：原有画法（衬边 + 线路色 + 地面虚线 / 地下点线）
      ctx.globalAlpha = alpha;
      if (s.type !== 'underground' || under > 0.5) { ctx.strokeStyle = s.type === 'elevated' ? TH.elevCase : TH.lineCase; ctx.lineWidth = width + 2.5; this.strokeArr(ctx, arr); }
      if (look) sysLine(ctx, look, 0, [arr], col, alpha, width);
      ctx.strokeStyle = col; ctx.lineWidth = width; this.strokeArr(ctx, arr);
      if (look) sysLine(ctx, look, 1, [arr], col, alpha, width);
      if (s.type === 'surface') { ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1, width * 0.22); ctx.setLineDash([width, width]); this.strokeArr(ctx, arr); ctx.setLineDash([]); }
      if (s.type === 'underground' && under < 0.5) { ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = Math.max(1, width * 0.18); ctx.setLineDash([2, width * 1.6]); this.strokeArr(ctx, arr); ctx.setLineDash([]); }
      ctx.globalAlpha = 1;
      return;
    }
    // 近景细节（枕木、栏杆、挡墙）只在缩放 ≥ 24 且自动细节未降档时绘制；负载升高时与其他中远景细节一起省略
    const d = this.segDeco(cs), K = TH.trk, hs = cs.h, near = z >= 24 && this.detail.tier < 2;
    const fade = 1 - 2 * under;
    // 平面视图中的高架阴影随轨面高度向右下偏移
    if (d.raised) this.drawRaisedBase(ctx, cs, arr, alpha, width, d);
    // 越水：桥面（地面 / 高架）或越江隧道（地下）
    for (const r of d.water) {
      const mid = (r[0] + r[1]) >> 1;
      if (hs[mid] < -DECO_FLAT) { if (!batched) { ctx.globalAlpha = alpha * fade; ctx.strokeStyle = K.tunnelWater; ctx.lineWidth = width + 4.5; strokeRange(ctx, arr, r); } }
      else { ctx.globalAlpha = alpha; ctx.strokeStyle = K.deck; ctx.lineWidth = width + 6; strokeRange(ctx, arr, r); }
    }
    ctx.lineCap = 'butt';
    // 地面：道床与枕木
    if (d.ground.length) {
      ctx.globalAlpha = alpha; ctx.strokeStyle = K.ballast; ctx.lineWidth = width + 3.5;
      for (const r of d.ground) strokeRange(ctx, arr, r);
      if (near) { ctx.strokeStyle = K.sleeper; ctx.setLineDash([1.3, Math.max(2.4, width * 0.55)]); for (const r of d.ground) strokeRange(ctx, arr, r); ctx.setLineDash([]); }
    }
    // 高出地面：留出与下方线路交叉的间隙，再画桥面衬边
    if (d.high.length) {
      ctx.globalAlpha = alpha; ctx.strokeStyle = TH.lineCase; ctx.lineWidth = width + 5;
      for (const r of d.high) strokeRange(ctx, arr, r);
      ctx.strokeStyle = TH.elevCase; ctx.lineWidth = width + 2.5;
      for (const r of d.high) strokeRange(ctx, arr, r);
    }
    ctx.lineCap = 'round';
    if (look) sysLine(ctx, look, 0, [arr], col, alpha, width);   // 制式线型（v3.9）
    // 线路本色：地下段略透明
    ctx.strokeStyle = col; ctx.lineWidth = width;
    if (d.buried.length === 1 && d.buried[0][0] === 0 && d.buried[0][1] === arr.length / 2 - 1) { ctx.globalAlpha = alpha * U.lerp(0.82, 1, under); this.strokeArr(ctx, arr); }
    else {
      ctx.globalAlpha = alpha; this.strokeArr(ctx, arr);
      if (d.buried.length && !(look && look.kind === 'hollow')) { ctx.globalAlpha = alpha * 0.25 * fade; ctx.strokeStyle = TH.lineCase; ctx.lineWidth = width * 0.5; for (const r of d.buried) strokeRange(ctx, arr, r); }
    }
    if (look) sysLine(ctx, look, 1, [arr], col, alpha, width);
    ctx.globalAlpha = alpha;
    // 中线标记：地面段白色短线，地下段白色点线
    if (s.type === 'surface') { ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1, width * 0.22); ctx.setLineDash([width, width]); for (const r of d.ground) strokeRange(ctx, arr, r); ctx.setLineDash([]); }
    if (d.buried.length) { ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = Math.max(1, width * 0.18); ctx.setLineDash([2, width * 1.6]); for (const r of d.buried) strokeRange(ctx, arr, r); ctx.setLineDash([]); }
    if (near) {
      // 桥面栏杆（高架与越水桥梁）与引桥挡墙
      ctx.strokeStyle = K.parapet; ctx.lineWidth = 1;
      for (const r of d.high) { strokeOffset(ctx, arr, r, width / 2 + 1.25); strokeOffset(ctx, arr, r, -width / 2 - 1.25); }
      for (const r of d.water) { const mid = (r[0] + r[1]) >> 1; if (hs[mid] >= -DECO_FLAT && hs[mid] <= DECO_FLAT) { strokeOffset(ctx, arr, r, width / 2 + 2.6); strokeOffset(ctx, arr, r, -width / 2 - 2.6); } }
      if (d.ramp.length) { ctx.strokeStyle = K.wall; ctx.lineWidth = 1.2; ctx.setLineDash([2, 1.5]); for (const r of d.ramp) { strokeOffset(ctx, arr, r, width / 2 + 2.6); strokeOffset(ctx, arr, r, -width / 2 - 2.6); } ctx.setLineDash([]); }
    }
    // 与铁路交叉：地下线——铁路从隧道上方经过；高架 / 地面线——跨越铁路的桥台
    if (z >= 16) for (const rc of d.rails) {
      const p = this.P(rc.x, rc.y, 0), q = {}, mg = 30 + (this._paintMg || 0);   // 线网缓存图比屏幕大一圈
      if (p.x < -mg || p.y < -mg || p.x > this.w + mg || p.y > this.h + mg) continue;
      const len = width * 2.4 + 3, c = Math.cos(rc.ang), sn = Math.sin(rc.ang);
      this.P(rc.x + c * 0.1, rc.y + sn * 0.1, 0, q);
      const ra = Math.atan2(q.y - p.y, q.x - p.x);
      ctx.save(); ctx.globalAlpha = alpha;
      if (hs[rc.i] < -DECO_FLAT) {
        ctx.translate(p.x, p.y); ctx.rotate(ra); ctx.lineCap = 'butt';
        ctx.strokeStyle = TH.road.railCase; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(len, 0); ctx.stroke();
        ctx.strokeStyle = TH.road.rail; ctx.lineWidth = 1.5; ctx.setLineDash([2, 2]); ctx.stroke(); ctx.setLineDash([]);
      } else {
        const ta = arrAngle(arr, rc.i), off = width / 2 + 3;
        ctx.translate(arr[rc.i * 2], arr[rc.i * 2 + 1]); ctx.rotate(ta);
        ctx.strokeStyle = K.wall; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath();
        for (const sx of [-1, 1]) { ctx.moveTo(sx * (width + 4), -off); ctx.lineTo(sx * (width + 4), off); }
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  };
  // 平面视图的高架阴影与水中桥墩水纹；三维桥梁由 WebGL 几何处理
  Renderer.prototype.drawRaisedBase = function (ctx, cs, arr, alpha, width, d) {
    const pts = cs.g.pts, hs = cs.h, n = pts.length, tmp = {};
    const K = TH.trk;
    if (!d) return;
    {
      const k = this.z * 2.0;
      ctx.globalAlpha = (TH.night ? 0.35 : 0.16) * alpha; ctx.strokeStyle = K.shadow; ctx.lineWidth = width + 1;
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i < n; i++) { if (hs[i] <= DECO_FLAT) { pen = false; continue; } const hh = hs[i] * k; if (pen) ctx.lineTo(arr[i * 2] + hh * 0.55, arr[i * 2 + 1] + hh); else ctx.moveTo(arr[i * 2] + hh * 0.55, arr[i * 2 + 1] + hh); pen = true; }
      ctx.stroke();
    }
    if (this.z >= 20) {
      ctx.globalAlpha = alpha; ctx.strokeStyle = K.pierFoot; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const i of d.piers) { if (!d.wet[i]) continue; const p = this.P(pts[i][0], pts[i][1], 0, tmp); ctx.moveTo(p.x + width * 0.9 + 1, p.y); ctx.ellipse(p.x, p.y, width * 0.9 + 1, width * 0.9 + 1, 0, 0, Math.PI * 2); }
      ctx.stroke();
    }
  };
  // 换乘箭头（⇄）：上箭头向右、下箭头向左
  // 天地换乘标志（v2.1 第二轮）：深色小牌上三条横杠自上而下为高架 / 地面 / 地下，本站有的站台层按层颜色点亮
  const LEVEL_ROWS = ['elevated', 'surface', 'underground'], LEVEL_COL = { elevated: '#f59f45', surface: '#4fbf7f', underground: '#6f9bff' };
  CM.LEVEL_COL = LEVEL_COL;
  function levelBadge(ctx, x, y, hh, types, ink) {
    const w = hh * 0.9, bw = w * 0.62, bh = hh * 0.17, gap = (hh - 3 * bh) / 4;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - hh / 2, w, hh, hh * 0.24);
    ctx.fillStyle = ink; ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.2, hh * 0.1); ctx.stroke();
    for (let k = 0; k < 3; k++) {
      ctx.beginPath(); ctx.roundRect(x - bw / 2, y - hh / 2 + gap + k * (bh + gap), bw, bh, bh / 2);
      ctx.fillStyle = types.indexOf(LEVEL_ROWS[k]) >= 0 ? LEVEL_COL[LEVEL_ROWS[k]] : 'rgba(255,255,255,0.18)'; ctx.fill();
    }
  }
  function xferGlyph(ctx, x, y, s, col) {
    const a = s * 0.42, hd = s * 0.5;
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.2, s * 0.3); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x - s, y - a); ctx.lineTo(x + s, y - a); ctx.lineTo(x + s - hd, y - a - hd);
    ctx.moveTo(x + s, y + a); ctx.lineTo(x - s, y + a); ctx.lineTo(x - s + hd, y + a + hd);
    ctx.stroke();
  }
  Renderer.prototype.strokeArr = function (ctx, arr) {
    ctx.beginPath();
    ctx.moveTo(arr[0], arr[1]);
    for (let i = 2; i < arr.length; i += 2) ctx.lineTo(arr[i], arr[i + 1]);
    ctx.stroke();
  };

  // 道路拥堵图层：只显示主要道路（快速路与主干道），沿真实道路线形连续着色。折线约每 100 m 取一个样点，
  // 样点对应同名的模拟路段，取其当前时刻的饱和度；相邻同档样点合并为一段，按道路等级定粗细。
  // 0 畅通 · 1 缓行 · 2 拥堵 · 3 严重拥堵；按饱和度（小时流量 ÷ 通行能力）分档。已建成的主要道路全部着色（车少时为绿色）
  // 性能：各档连续段在时刻档（5 分钟）变化时才重建为世界坐标的 Path2D（只保留原折线顶点与分档断点），每帧按地图变换整体描边
  const CONG_COLS = ['#33a660', '#f2bf3a', '#f27a24', '#d3203a'];
  const CONG_CUT = [1.15, 1.35, 1.6];
  Renderer.CONG_COLS = CONG_COLS;
  // 拥堵变化（v2.3）：与对比基准相比的工作日早高峰拥堵比之差，分为明显缓解、缓解、基本不变、加重、明显加重
  const DIFF_COLS = ['#0f8a48', '#79c58a', 'rgba(128,138,154,0.5)', '#f0a03a', '#d3203a'], DIFF_COLS_AX = ['#1f5fbf', '#7aa7e0', 'rgba(128,138,154,0.5)', '#f0a35c', '#b3261e'];
  const DIFF_CUT = [-0.12, -0.03, 0.03, 0.12];
  Renderer.DIFF_COLS = function () { return AX.enabled() ? DIFF_COLS_AX : DIFF_COLS; };
  Renderer.prototype.congIndex = function () {
    const city = this.game.city, car = city.car;
    if (this._cgIdx && this._cgIdx.city === city && this._cgIdx.ver === city.roadVersion) return this._cgIdx;
    const byName = new Map();
    for (const L of car.links) { if (L.cls < 3 || !L.name) continue; let a = byName.get(L.name); if (!a) { a = []; byName.set(L.name, a); } a.push(L); }
    const ways = [], STEP = 0.4, plan=CM.RoadPlan.geometry(city);
    for (let wi=0;wi<plan.ways.length;wi++) {
      if(plan.duplicate.has(wi)) continue;
      const w=plan.ways[wi];
      const gr = city.roadGroups[w.g];
      if (gr.cls < 3 || (gr.flags & 4)) continue;   // 快速路、主干道（匝道不画）
      const p = w.p, xs = [], ys = [], vt = [];
      for (let k = 0; k + 3 < p.length; k += 2) {
        const ax = p[k], ay = p[k + 1], bx = p[k + 2], by = p[k + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP));
        for (let q = k === 0 ? 0 : 1; q <= n; q++) { xs.push(ax + (bx - ax) * q / n); ys.push(ay + (by - ay) * q / n); vt.push(q === 0 || q === n ? 1 : 0); }
      }
      const near = byName.get(w.g + 1) || [], lk = new Int32Array(xs.length);
      for (let i = 0; i < xs.length; i++) {
        let best = -1, bd = 1.0;
        for (const L of near) {
          const b = L.bbox; if (xs[i] < b[0] - 1 || xs[i] > b[2] + 1 || ys[i] < b[1] - 1 || ys[i] > b[3] + 1) continue;
          const d = U.distToPoly(xs[i], ys[i], L.pts); if (d < bd) { bd = d; best = L.id; }
        }
        if (best < 0) { const L = this.pickLink(xs[i], ys[i], 0.6); if (L && L.cls >= 2) best = L.id; }
        lk[i] = best;
      }
      ways.push({ wi, g: w.g, cls: gr.cls, bbox: w.bbox, xs: Float32Array.from(xs), ys: Float32Array.from(ys), vt: Uint8Array.from(vt), lk: lk });
    }
    this._cgIdx = { city: city, ver: city.roadVersion, ways: ways };
    this._cgRuns = null;
    return this._cgIdx;
  };
  // 按当前时刻（5 分钟一档）把各条道路分成不同拥堵档的连续段，并生成各档、各等级的 Path2D
  Renderer.prototype.congRuns = function () {
    const g = this.game, model = g.model, city = g.city, idx = this.congIndex();
    let basis=this.layerOpt.cong||'now';
    const ref = (basis === 'build' || basis === 'year') && g.congRefFor ? g.congRefFor(basis) : null, diff = !!ref;
    if ((basis === 'build' || basis === 'year') && !ref) basis = 'am';   // 还没有对比基准：按早高峰拥堵程度显示
    const W = CM.Analysis?.congestionWeights(this) || model.weights(g.clock.minute);
    const key = model.version + ':' + basis + ':' + (ref ? ref.ym + ':' + (ref.label || '') : '') + ':' + (W.key || Math.floor(g.clock.minute / 5)) + ':' + city.roadVersion;
    if (this._cgRuns && this._cgRunsKey === key) return this._cgRuns;
    const sat = new Map(), ratio = a => CM.Analysis ? CM.Analysis.arcRatio(model,a,W) : model.arcRatioAt(a,W);
    const satOf = function (id) {
      let v = sat.get(id);
      if (v === undefined && diff) {
        // 变化：两个方向中较拥堵一侧的拥堵比，与基准的同一侧相比（基准里没有的路段视为不变）
        const P = model.resultsFor('wd').per[0], q0 = ref.q[2 * id], q1 = ref.q[2 * id + 1];
        if (q0 === 255 || q1 === 255) v = 0;
        else v = Math.max(P.arcTime[2 * id] / model.road.arcT0[2 * id], P.arcTime[2 * id + 1] / model.road.arcT0[2 * id + 1]) - (1 + Math.max(q0, q1) / 100);
        sat.set(id, v);
      }
      if (v === undefined) { const P=model.resultsFor('wd').per[0];v=basis==='am'?Math.max(P.arcTime[2*id]/model.road.arcT0[2*id],P.arcTime[2*id+1]/model.road.arcT0[2*id+1]):Math.max(ratio(2*id),ratio(2*id+1)); sat.set(id, v); }
      return v;
    };
    const cuts = diff ? DIFF_CUT : CONG_CUT, nLv = cuts.length + 1;
    const lvl = function (x) { let k = 0; while (k < nLv - 1 && x >= cuts[k]) k++; return k; };
    const paths = [], halo = { 3: new Path2D(), 4: new Path2D() };
    for (let k = 0; k < nLv; k++) paths.push({ 3: new Path2D(), 4: new Path2D() });
    let nRuns = 0;
    const push = function (w, a, b, k) {
      if (b <= a) return;
      const p = paths[k][w.cls], q = halo[w.cls];
      p.moveTo(w.xs[a], w.ys[a]); q.moveTo(w.xs[a], w.ys[a]);
      for (let i = a + 1; i < b; i++) if (w.vt[i]) { p.lineTo(w.xs[i], w.ys[i]); q.lineTo(w.xs[i], w.ys[i]); }
      p.lineTo(w.xs[b], w.ys[b]); q.lineTo(w.xs[b], w.ys[b]);
      nRuns++;
    };
    const displayOn=CM.RoadPlan.visible(city);
    for (const w of idx.ways) {
      if (!city.roadsBuilt[w.g] || !displayOn[w.wi]) continue;
      const n = w.xs.length; if (n < 2) continue;
      let first = diff ? 2 : 0; for (let i = 0; i < n; i++) if (w.lk[i] >= 0) { first = lvl(satOf(w.lk[i])); break; }   // 没有对应路段的道路按畅通（变化图为不变）显示
      let cur = first, start = 0;
      for (let i = 1; i < n; i++) {
        const k = w.lk[i] >= 0 ? lvl(satOf(w.lk[i])) : cur;
        if (k !== cur) { push(w, start, i, cur); start = i; cur = k; }
      }
      push(w, start, n - 1, cur);
    }
    this._cgRuns = { paths: paths, halo: halo, n: nRuns, diff: diff, ref: ref }; this._cgRunsKey = key;
    return this._cgRuns;
  };
  // 在世界坐标下描边各档路段；z 为对应的地图缩放（决定屏幕上的线宽）
  function strokeCong(ctx, cr, z, scale=z) {
    const lw = U.clamp(z * 0.07, 1.6, 7) / scale, halo = 3 / scale;   // 线宽换算到世界单位
    const widthOf = { 3: 1, 4: 1.45 };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 先画衬边，再按拥堵程度从轻到重画颜色（重的压在上面）
    ctx.strokeStyle = TH.halo;
    for (const cls of [3, 4]) { ctx.lineWidth = lw * widthOf[cls] * 1.15 + halo; ctx.stroke(cr.halo[cls]); }
    if (cr.diff) {
      // 变化图：先画基本不变（细、淡），再画缓解与加重，明显变化的压在上面
      const DC = Renderer.DIFF_COLS();
      for (const k of [2, 1, 3, 0, 4]) { ctx.strokeStyle = DC[k]; for (const cls of [3, 4]) { ctx.lineWidth = lw * widthOf[cls] * (k === 2 ? 0.75 : (k === 0 || k === 4 ? 1.25 : 1.05)); ctx.stroke(cr.paths[k][cls]); } }
      return;
    }
    for (let k = 0; k < 4; k++) {
      ctx.strokeStyle = AX.enabled() ? AX.statuses()[k] : CONG_COLS[k];
      ctx.setLineDash(AX.dash(k).split(' ').filter(Boolean).map(function (n) { return +n / scale; }));
      for (const cls of [3, 4]) { ctx.lineWidth = lw * widthOf[cls] * (k >= 2 ? 1.15 : 1); ctx.stroke(cr.paths[k][cls]); }
    }
    ctx.setLineDash([]);
  }
  // 性能：大城市的主要道路很多，逐帧描边的栅格化开销会让帧率掉到 30 帧。改为把描边画进一张与世界坐标对齐的位图
  // （当前视野四周各留三成余量，像素数有上限），每帧按地图变换贴图。视野移出位图范围时立即重画；
  // 缩放变化超过两成时按新线宽重画（最多每 0.12 秒一次）；拥堵分档变化时最多每 0.4 秒重画一次
  Renderer.prototype.drawCongestion = function (ctx) {
    const cr = this.congRuns(), M = this.M, z = this.z, dpr = this.dpr, city = this.game.city, now = performance.now();
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const s of [[0, 0], [this.w, 0], [0, this.h], [this.w, this.h]]) { const p = this.unproject(s[0], s[1]); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(city.W, x1); y1 = Math.min(city.H, y1);
    if (x1 <= x0 || y1 <= y0) return;
    let c = this._cgBmp;
    const fresh = c && c.city === city && c.halo === TH.halo;
    const inside = fresh && x0 >= c.x0 && y0 >= c.y0 && x1 <= c.x1 && y1 <= c.y1;
    const zoomed = fresh && Math.abs(z - c.z) > c.z * 0.2;
    if (!inside || (zoomed && now - c.t > 120) || (c.runs !== cr && now - c.t > 400)) {
      const mx = (x1 - x0) * 0.3, my = (y1 - y0) * 0.3;
      const bx0 = Math.max(0, x0 - mx), by0 = Math.max(0, y0 - my), bx1 = Math.min(city.W, x1 + mx), by1 = Math.min(city.H, y1 + my);
      const area = (bx1 - bx0) * (by1 - by0);
      const sb = Math.min(z * dpr, Math.sqrt(6e6 / area));   // 位图每世界单位的像素数（上限约 600 万像素）
      const w = Math.ceil((bx1 - bx0) * sb), h = Math.ceil((by1 - by0) * sb);
      const cv = c && c.cv.width === w && c.cv.height === h ? c.cv : makeCanvas(w, h);
      const x = cv.getContext('2d');
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h);
      x.setTransform(sb, 0, 0, sb, -bx0 * sb, -by0 * sb);
      strokeCong(x, cr, z);
      c = this._cgBmp = { city: city, halo: TH.halo, cv: cv, x0: bx0, y0: by0, x1: bx1, y1: by1, sb: sb, z: z, runs: cr, t: now };
    }
    const sb = c.sb;
    if (this.p3) { this.v3.overlay('cong', c.cv, c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0, CM.Analysis?.opacity(this,'cong') ?? 1, c.t, 1); return; }   // 三维：铺在地面上
    ctx.save();
    ctx.setTransform(dpr * M[0] * z / sb, dpr * M[2] * z / sb, dpr * M[1] * z / sb, dpr * M[3] * z / sb,
      dpr * (this.ox + z * (M[0] * c.x0 + M[1] * c.y0)), dpr * (this.oy + z * (M[2] * c.x0 + M[3] * c.y0)));
    ctx.drawImage(c.cv, 0, 0);
    ctx.restore();
  };
  // 出行方向图层：按片区（城市区域；老城区再分为越秀、东山、荔湾）汇总当前时段的出行，每个片区画出它最主要的出行方向
  // （第二方向接近最主要方向时也画出）：箭头从片区中心指向目的片区，尖端标出目的地。放置时按流量从大到小依次尝试缩短、
  // 小角度偏转，尽量不与其他箭头、片区名称重叠。新区域开放、城市发展后流向随之变化；箭头中间的蓝色部分是乘地铁的比例。
  // 结果只在模拟完成一整轮或时段变化时更新，箭头的出现、消失与粗细变化都平滑过渡（不跳闪）
  Renderer.prototype.flowAreas = function () {
    const g = this.game, city = g.city, model = g.model;
    if (this._fa && this._fa.city === city && this._fa.ver === city.version) return this._fa;
    const W = city.W, H = city.H, N = W * H;
    const names = [], idOf = new Map(), area = new Int16Array(N).fill(-1);
    const old = city.regions.findIndex(function (r) { return r.id === 'oldcity'; });
    const oldLabels = (city.districtLabels || []).filter(function (d) { return d[0] === '越秀' || d[0] === '东山' || d[0] === '荔湾'; });
    const short = function (n) { return n.replace(/（.*）/, '').replace(/·.*$/, ''); };
    for (let c = 0; c < N; c++) {
      const k = city.region[c], rg = city.regions[k];
      if (rg.scenic || !city.regionOpen[k] || city.landFrac[c] < 0.5) continue;
      let key = 'r' + k, name = short(rg.name);
      if (k === old && oldLabels.length) {
        const x = c % W + 0.5, y = ((c / W) | 0) + 0.5; let best = 0, bd = 1e9;
        oldLabels.forEach(function (d, q) { const dd = U.dist(x, y, d[1], d[2]); if (dd < bd) { bd = dd; best = q; } });
        key = 'o' + best; name = oldLabels[best][0];
      }
      let id = idOf.get(key); if (id === undefined) { id = names.length; idOf.set(key, id); names.push(name); }
      area[c] = id;
    }
    const n = names.length, sx = new Float64Array(n), sy = new Float64Array(n), sw = new Float64Array(n);
    for (let c = 0; c < N; c++) { const d = area[c]; if (d < 0) continue; const w = city.pop[c] + city.jobs[c] + 1; sx[d] += (c % W + 0.5) * w; sy[d] += (((c / W) | 0) + 0.5) * w; sw[d] += w; }
    const B = model.B, BW = model.BW, blk = new Int16Array(B).fill(-1), Z = CFG.ZONE * 2;
    for (let b = 0; b < B; b++) {
      const bi = b % BW, bj = (b / BW) | 0, cnt = new Map();
      for (let j = bj * Z; j < Math.min(H, bj * Z + Z); j++) for (let i = bi * Z; i < Math.min(W, bi * Z + Z); i++) { const c = j * W + i, d = area[c]; if (d >= 0) cnt.set(d, (cnt.get(d) || 0) + city.pop[c] + city.jobs[c] + 1); }
      let best = -1, bn = 0; cnt.forEach(function (v, d) { if (v > bn) { bn = v; best = d; } }); blk[b] = best;
    }
    this._fa = { city: city, ver: city.version, area:area, names: names, x: Array.from(sx, function (v, k) { return sw[k] ? v / sw[k] : 0; }), y: Array.from(sy, function (v, k) { return sw[k] ? v / sw[k] : 0; }), blk: blk };
    return this._fa;
  };
  Renderer.prototype.flowList = function () {
    const g = this.game, model = g.model, fa = this.flowAreas();
    const time = CM.Analysis?.when(this), p = time?.p ?? model.weights(g.clock.minute).p0, mode = this.layerOpt.flow;
    const key = model.cycles + ':' + (time?.key || model.dayType) + ':' + p + ':' + mode + ':' + fa.ver + ':' + g.netVersion;
    if (this._fl && this._flKey === key) return this._fl;
    const P = time?.P || model.live.per[p], B = model.B, n = fa.names.length;
    const tot = new Float64Array(n * n), met = new Float64Array(n * n), node = new Float64Array(n);
    const rows = P.destRows;
    for (let a = 0; rows && a < B; a++) {
      const da = fa.blk[a]; if (da < 0) continue;
      for (let k = rows.start[a]; k < rows.start[a+1]; k++) {
        const db = fa.blk[rows.dest[k]]; if (db < 0) continue;
        const t = P.desTot[k]; if (!(t > 0)) continue;
        const m = time?.open===false ? 0 : P.desMetro[k], f = mode === 'metro' ? m : (mode === 'car' ? t - m : t);
        node[da] += f;
        if (da !== db) { tot[da * n + db] += f; met[da * n + db] += m; }
      }
    }
    const list = [];
    const add = function (a, b, f, rank) { list.push({ key: a + '>' + b, a: a, b: b, f: f, rank: rank, share: mode === 'metro' ? 1 : (mode === 'car' ? 0 : met[a * n + b] / f) }); };
    for (let a = 0; a < n; a++) {
      let b1 = -1, f1 = 0, b2 = -1, f2 = 0;
      for (let b = 0; b < n; b++) { const f = tot[a * n + b]; if (f > f1) { b2 = b1; f2 = f1; b1 = b; f1 = f; } else if (f > f2) { b2 = b; f2 = f; } }
      if (b1 >= 0) add(a, b1, f1, 0);
      if (b2 >= 0 && f2 >= f1 * 0.6) add(a, b2, f2, 1);
    }
    list.sort(function (x, y) { return y.f - x.f; });
    // 两个片区互为主要方向时合并为一条双向箭头（两端都是片区圆点，不必另标目的地）
    const byKey = new Map(), top = [];
    for (const e of list) byKey.set(e.key, e);
    for (const e of list) {
      if (e.used) continue;
      e.used = true;
      const r = byKey.get(e.b + '>' + e.a);
      if (r && !r.used) {
        r.used = true;
        const a = Math.min(e.a, e.b), b = Math.max(e.a, e.b);
        top.push({ key: a + '<>' + b, a: a, b: b, f: Math.max(e.f, r.f), both: true, share: (e.share * e.f + r.share * r.f) / (e.f + r.f) });
      } else top.push(e);
    }
    const mx = top.length ? top[0].f : 1;
    let nmx = 1; for (const v of node) nmx = Math.max(nmx, v);
    this._fl = { top: top.filter(function (e) { return e.f >= mx * 0.015; }), mx: mx, node: node, nodeMax: nmx }; this._flKey = key;
    return this._fl;
  };
  // 箭头几何（屏幕坐标）：从起点片区的圆边出发，朝目的片区方向（可偏转 ang），长度约为两地距离的一半（乘 lf），并略偏向右侧，
  // 使相向的两条箭头并排而不重叠。距离太近（缩得太小）时返回 null
  const flowGeo = function (pa, pb, ra, rb, w, ang, lf) {
    const dx = pb.x - pa.x, dy = pb.y - pa.y, dist = Math.hypot(dx, dy);
    if (dist < ra + rb + 26) return null;
    const t = Math.atan2(dy, dx) + ang, ux = Math.cos(t), uy = Math.sin(t), nx = -uy, ny = ux;
    const off = w / 2 + 2, s0 = ra + 3, ah = 5 + w * 0.7;
    const L = Math.min(dist - rb - ah - 4, U.clamp(dist * 0.5, 42, 150)) * lf;
    if (L < s0 + 14) return null;
    const sx = pa.x + ux * s0 + nx * off, sy = pa.y + uy * s0 + ny * off, ex = pa.x + ux * L + nx * off, ey = pa.y + uy * L + ny * off;
    return { sx: sx, sy: sy, ex: ex, ey: ey, tx: ex + ux * ah, ty: ey + uy * ah, ux: ux, uy: uy, nx: nx, ny: ny, ah: ah };
  };
  // 双向箭头：连接两个片区圆点，两端各有箭头（ax,ay 为起点端尖端）
  const flowGeo2 = function (pa, pb, ra, rb, w) {
    const dx = pb.x - pa.x, dy = pb.y - pa.y, dist = Math.hypot(dx, dy), ah = 5 + w * 0.7;
    if (dist < ra + rb + ah * 2 + 14) return null;
    const ux = dx / dist, uy = dy / dist;
    const ax = pa.x + ux * (ra + 3), ay = pa.y + uy * (ra + 3), tx = pb.x - ux * (rb + 3), ty = pb.y - uy * (rb + 3);
    return { both: true, ax: ax, ay: ay, tx: tx, ty: ty, sx: ax + ux * ah, sy: ay + uy * ah, ex: tx - ux * ah, ey: ty - uy * ah, ux: ux, uy: uy, nx: -uy, ny: ux, ah: ah };
  };
  // 碰撞检测用的箭头线段：去掉靠近片区圆点的根部，从同一片区出发、方向不同的箭头不算重叠
  const flowSpan = function (G) {
    const t = 12, x1 = G.both ? G.ax : G.sx, y1 = G.both ? G.ay : G.sy;
    return [x1 + G.ux * t, y1 + G.uy * t, G.tx - (G.both ? G.ux * t : 0), G.ty - (G.both ? G.uy * t : 0)];
  };
  const segDist = function (ax, ay, bx, by, cx, cy, dx, dy) {
    const ps = function (px, py, x1, y1, x2, y2) { const vx = x2 - x1, vy = y2 - y1, l2 = vx * vx + vy * vy; const t = l2 ? U.clamp(((px - x1) * vx + (py - y1) * vy) / l2, 0, 1) : 0; return Math.hypot(px - x1 - vx * t, py - y1 - vy * t); };
    const cr = function (x1, y1, x2, y2, x3, y3) { return (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1); };
    const d1 = cr(ax, ay, bx, by, cx, cy), d2 = cr(ax, ay, bx, by, dx, dy), d3 = cr(cx, cy, dx, dy, ax, ay), d4 = cr(cx, cy, dx, dy, bx, by);
    if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return 0;
    return Math.min(ps(ax, ay, cx, cy, dx, dy), ps(bx, by, cx, cy, dx, dy), ps(cx, cy, ax, ay, bx, by), ps(dx, dy, ax, ay, bx, by));
  };
  const flowLabelBox = function (G, tw) {
    const k = 5 + (tw / 2) * Math.abs(G.ux) + 8 * Math.abs(G.uy), cx = G.tx + G.ux * k, cy = G.ty + G.uy * k;
    return { cx: cx, cy: cy, x0: cx - tw / 2 - 2, y0: cy - 8, x1: cx + tw / 2 + 2, y1: cy + 8 };
  };
  // 布局：只在流向列表、缩放档位或视角变化时重算（与平移无关），结果是每条箭头选定的偏转、长度与是否标注目的地
  Renderer.prototype.flowLayout = function (ctx, fa, fl, show) {
    const M = this.M, z = this.z;
    const key = this._flKey + '|' + Math.round(Math.log2(z) * 5) + '|' + M.map(function (v) { return v.toFixed(2); }).join(',') + '|' + this.w + 'x' + this.h;
    if (this._flLay && this._flLayKey === key) return this._flLay;
    const q = function (d) { return { x: (M[0] * fa.x[d] + M[1] * fa.y[d]) * z, y: (M[2] * fa.x[d] + M[3] * fa.y[d]) * z }; };
    const rad = function (d) { return 4 + 6 * Math.sqrt(fl.node[d] / fl.nodeMax); };
    const caps = [], rects = [];
    const capRect = function (x1, y1, x2, y2, r, b) { for (let k = 0; k <= 8; k++) { const px = x1 + (x2 - x1) * k / 8, py = y1 + (y2 - y1) * k / 8; if (px > b.x0 - r && px < b.x1 + r && py > b.y0 - r && py < b.y1 + r) return true; } return false; };
    const hitRect = function (b) { let n = 0; for (const r of rects) if (b.x0 < r.x1 && b.x1 > r.x0 && b.y0 < r.y1 && b.y1 > r.y0) n++; for (const c of caps) if (capRect(c.x1, c.y1, c.x2, c.y2, c.r, b)) n++; return n; };
    const hitCap = function (x1, y1, x2, y2, r, own) {
      let n = 0;
      for (const c of caps) if (c.own !== own && segDist(x1, y1, x2, y2, c.x1, c.y1, c.x2, c.y2) < r + c.r) n++;
      for (const b of rects) if (b.own !== own && capRect(x1, y1, x2, y2, r, b)) n++;
      return n;
    };
    // 片区圆点与名称先占位
    ctx.font = TYPE.place;
    const nodes = new Set(); show.forEach(function (s) { nodes.add(s.e.a); if (s.e.both) nodes.add(s.e.b); });
    nodes.forEach(function (d) { const p = q(d), r = rad(d), tw = ctx.measureText(fa.names[d]).width; caps.push({ x1: p.x, y1: p.y, x2: p.x, y2: p.y, r: r + 2, own: d }); rects.push({ x0: p.x - tw / 2 - 3, y0: p.y + r + 3, x1: p.x + tw / 2 + 3, y1: p.y + r + 19, own: d }); });
    const out = new Map();
    // 双向箭头位置固定（连接两个圆点），先占位
    show.forEach(function (s) {
      if (!s.e.both) return;
      const G = flowGeo2(q(s.e.a), q(s.e.b), rad(s.e.a), rad(s.e.b), 2.5 + 9 * Math.sqrt(s.tw)); if (!G) return;
      const sp = flowSpan(G); caps.push({ x1: sp[0], y1: sp[1], x2: sp[2], y2: sp[3], r: 2.5 + 4.5 * Math.sqrt(s.tw) + 2, own: -1 });
      out.set(s.e.key, { ang: 0, lf: 1, label: false });
    });
    // 单向箭头：按流量从大到小依次放置，依次尝试原方向、缩短、小角度偏转
    const CAND = [[0, 1], [0, 0.72], [0.2, 1], [-0.2, 1], [0.2, 0.72], [-0.2, 0.72], [0, 0.5], [0.2, 0.5], [-0.2, 0.5], [0.4, 0.72], [-0.4, 0.72], [0.4, 0.5], [-0.4, 0.5]];
    ctx.font = TYPE.place;
    const items = Array.from(show.values()).filter(function (s) { return !s.e.both; }).sort(function (x, y) { return y.tw - x.tw; });
    for (const s of items) {
      const e = s.e, pa = q(e.a), pb = q(e.b), w = 2.5 + 9 * Math.sqrt(s.tw), tw = ctx.measureText(fa.names[e.b]).width;
      let best = null;
      for (const cd of CAND) {
        const G = flowGeo(pa, pb, rad(e.a), rad(e.b), w, cd[0], cd[1]); if (!G) continue;
        const sp = flowSpan(G), ha = hitCap(sp[0], sp[1], sp[2], sp[3], w / 2 + 2, e.a), lb = flowLabelBox(G, tw), hl = hitRect(lb);
        const sc = ha * 10 + (hl ? 1 : 0);
        if (!best || sc < best.sc) best = { sc: sc, ang: cd[0], lf: cd[1], G: G, sp: sp, lb: lb, label: hl === 0 };
        if (sc === 0) break;
      }
      if (!best) continue;
      const sp = best.sp;
      caps.push({ x1: sp[0], y1: sp[1], x2: sp[2], y2: sp[3], r: w / 2 + 2, own: -1 });
      if (best.label) rects.push({ x0: best.lb.x0, y0: best.lb.y0, x1: best.lb.x1, y1: best.lb.y1, own: -1 });
      out.set(e.key, { ang: best.ang, lf: best.lf, label: best.label });
    }
    this._flLay = out; this._flLayKey = key;
    return out;
  };
  Renderer.prototype.drawDesire = function (ctx) {
    const fa = this.flowAreas(), fl = this.flowList(), mode = this.layerOpt.flow, dt = Math.min(0.1, this.dt || 0.016);
    // 平滑过渡：每条流向的透明度与粗细逐帧趋近目标值
    const show = this._flShow || (this._flShow = new Map());
    if (this._flShowArea !== fa) { show.clear(); this._flShowArea = fa; this._flLayKey = null; }
    const want = new Set();
    for (const e of fl.top) {
      want.add(e.key);
      let s = show.get(e.key);
      if (!s) { s = { a: 0, w: e.f / fl.mx, share: e.share }; show.set(e.key, s); }
      s.e = e; s.tw = e.f / fl.mx; s.ts = e.share;
    }
    show.forEach(function (s, k) {
      const on = want.has(k);
      s.a = U.clamp(s.a + (on ? dt : -dt) / 0.45, 0, 1);
      if (on) { s.w += (s.tw - s.w) * Math.min(1, dt * 4); s.share += (s.ts - s.share) * Math.min(1, dt * 4); }
      if (!on && s.a <= 0) show.delete(k);
    });
    const lay = this.flowLayout(ctx, fa, fl, show);
    const rad = function (d) { return 4 + 6 * Math.sqrt(fl.node[d] / fl.nodeMax); };
    const pos = (d) => this.P(fa.x[d], fa.y[d], 0);
    const metroCol = [33, 102, 204], carCol = mode === 'car' ? [222, 112, 46] : [128, 134, 148];
    const items = Array.from(show.values()).sort(function (x, y) { return x.w - y.w; });
    const nodeA = new Map(), labels = [];
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of items) {
      const e = s.e, c = lay.get(e.key); if (!c) continue;
      const w = 2.5 + 9 * Math.sqrt(Math.max(0, s.w));
      const G = e.both ? flowGeo2(pos(e.a), pos(e.b), rad(e.a), rad(e.b), w) : flowGeo(pos(e.a), pos(e.b), rad(e.a), rad(e.b), w, c.ang, c.lf); if (!G) continue;
      nodeA.set(e.a, Math.max(nodeA.get(e.a) || 0, s.a));
      if (e.both) nodeA.set(e.b, Math.max(nodeA.get(e.b) || 0, s.a));
      const share = mode === 'metro' ? 1 : U.clamp(s.share, 0, 1);
      ctx.globalAlpha = (s.a) * (CM.Analysis?.opacity(this) ?? 1);
      ctx.beginPath(); ctx.moveTo(G.sx, G.sy); ctx.lineTo(G.ex, G.ey);
      ctx.strokeStyle = TH.halo; ctx.lineWidth = w + 4; ctx.stroke();
      ctx.strokeStyle = U.rgb(share >= 0.999 ? metroCol : carCol, 0.94); ctx.lineWidth = w; ctx.stroke();
      if (share > 0.02 && share < 0.999) { ctx.strokeStyle = U.rgb(metroCol, 0.95); ctx.lineWidth = Math.max(1.5, w * share); ctx.stroke(); }   // 乘地铁部分
      const hw = G.ah * 0.62, fill = U.rgb(share > 0.5 ? metroCol : carCol, 1);
      const head = function (tx, ty, ux, uy) {
        const bx = tx - ux * (G.ah + 2), by = ty - uy * (G.ah + 2);
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(bx - uy * hw, by + ux * hw); ctx.lineTo(bx + uy * hw, by - ux * hw); ctx.closePath();
        ctx.strokeStyle = TH.halo; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = fill; ctx.fill();
      };
      head(G.tx, G.ty, G.ux, G.uy);
      if (G.both) head(G.ax, G.ay, -G.ux, -G.uy);
      if (c.label) labels.push({ G: G, t: fa.names[e.b], a: s.a });
    }
    // 目的地名称（箭头尖端）
    ctx.font = TYPE.place; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const L of labels) {
      const b = flowLabelBox(L.G, ctx.measureText(L.t).width);
      ctx.globalAlpha = (L.a) * (CM.Analysis?.opacity(this) ?? 1); ctx.lineWidth = 3; ctx.strokeStyle = TH.halo; ctx.strokeText(L.t, b.cx, b.cy);
      ctx.fillStyle = TH.night ? '#b9c4cf' : '#465264'; ctx.fillText(L.t, b.cx, b.cy);
    }
    // 片区圆点与名称
    ctx.font = TYPE.place;
    nodeA.forEach((a, d) => {
      const p = pos(d), r = rad(d);
      ctx.globalAlpha = (a) * (CM.Analysis?.opacity(this) ?? 1);
      ctx.fillStyle = TH.stFill; ctx.strokeStyle = TH.stInter; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 3.5; ctx.strokeStyle = TH.halo; ctx.strokeText(fa.names[d], p.x, p.y + r + 11); ctx.fillStyle = TH.ink; ctx.fillText(fa.names[d], p.x, p.y + r + 11);
    });
    ctx.globalAlpha = (1) * (CM.Analysis?.opacity(this) ?? 1);
  };
  // 车站客流图层：用典型工作日的全天数据（夜间停运时同样可看）。圆的大小 = 车站日客流，颜色 = 高峰小时负荷；
  // 线路下方的半透明色带 = 区间日断面客流（双向合计）；客流较大的车站标出数值
  // 统计口径（layerOpt.stDt）：周平均（5 个工作日 + 2 个周末日）、工作日或周末；高峰负荷为所选日类型中最大的高峰小时值
  Renderer.prototype.stationFlowData = function () {
    const model = this.game.model, net = model.net, dt = this.layerOpt.stDt || 'avg';
    const sd = model.dailyStale ? null : (dt === 'wd' ? model.stDailyWk : (dt === 'we' ? model.stDailyWe : model.stDaily));
    if (!net || !sd || !net.N) return null;
    const kind = this.layerOpt.station, key = model.cycles + ':' + model.version + ':' + net.N + ':' + net.R + ':' + kind + ':' + dt;
    if (this._sf && this._sfKey === key) return this._sf;
    const C = net.C, N = net.N, val = new Float32Array(N), ratio = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = sd.inn[i] || 0, b = sd.out[i] || 0, x = sd.xfer[i] || 0;
      val[i] = kind === 'in' ? a : (kind === 'out' ? b : (kind === 'xfer' ? x : a + b + x));
      ratio[i] = CM.Model.stRatio(sd, i, C);   // v3.7：进出站、换乘、站台三项里最紧的
    }
    const W = CFG.trips.weekWeights, dts = dt === 'avg' ? [['wd', W.wd], ['we', W.we]] : [[dt, 1]];
    const segLoad = new Map(), segLF = new Map();
    for (let r = 0; r < net.R; r++) {
      const rt = C.routes[r], re = net.rideEdge[r], capT = model.capOf(r, net, 0), rev = rt.loop ? model.capOf(r, net, 1) : capT;
      for (let k = 0; k < rt.segRefs.length; k++) {
        let d = 0, lf = 0;
        for (const x of dts) for (let p = 0; p < 4; p++) {
          const P = model.ctxs[x[0]].per[p];
          if (!P.load || P.load.length !== net.nE) continue;
          d += ((P.load[re[2 * k]] || 0) + (P.load[re[2 * k + 1]] || 0)) * model.pHours[p] * x[1];
          lf = Math.max(lf, CM.Model.sectionLF(P.load[re[2 * k]], CM.Model.dirFreq(P, net, r, 2 * k), capT), CM.Model.sectionLF(P.load[re[2 * k + 1]], CM.Model.dirFreq(P, net, r, 2 * k + 1), rev));
        }
        // 快车的一个区间跨过多段轨道（v2.5）：每段都计；同一轨道上本线各路线（全程车、加开交路、支线在主干上的两个方向）的客流相加。
        // 满载率在共用区间里已按合计运力分摊（v3.0，见 Model.shareSections），各路线相同，取最大即为合计满载率
        for (const ref of rt.legSegs[k]) { const id = ref.id; segLoad.set(id, (segLoad.get(id) || 0) + d); segLF.set(id, Math.max(segLF.get(id) || 0, lf)); }
      }
    }
    let vmax = 1; for (let i = 0; i < N; i++) vmax = Math.max(vmax, val[i]);
    let smax = 1; segLoad.forEach(function (v) { smax = Math.max(smax, v); });
    this._sf = { val: val, ratio: ratio, segLoad: segLoad, segLF: segLF, vmax: vmax, smax: smax }; this._sfKey = key;
    return this._sf;
  };
  // 商业开发图层：已开发的车站标出等级与每月净收益（圈越大净收益越高，亏损为红色）；未开发但开发后能盈利的车站标绿色虚线圈。
  // 结果按月和客流版本缓存，不用每帧重算
  Renderer.prototype.todList = function () {
    const g = this.game, ui = CM.ui, key = g.clock.y + ':' + g.clock.m + ':' + g.netVersion + ':' + g.model.cycles;
    if (this._todL && this._todL.key === key) return this._todL.list;
    const list = [];
    if (ui) for (const id in g.net.stations) {
      if (g.net.stations[id].v) continue;
      const I = ui.todInfo(id); if (!I) continue;
      if (I.lv) list.push({ id: id, lv: I.lv, net: I.net(I.lv) });
      else list.push({ id: id, lv: 0, net: I.net(1) });
    }
    this._todL = { key: key, list: list };
    return list;
  };
  // 车站营收（v3.0，商业开发图层的默认视图）：每座运营车站每月的票款（进站人次 × 全网平均票价，估算）、商业收入，
  // 以及扣除车站日常运营费和商业运营成本后的结余。按月和客流版本缓存
  Renderer.prototype.stationRevenue = function () {
    const g = this.game, ui = CM.ui, m = g.model, C = m.net ? m.net.C : null;
    const day = m.dailyStale ? null : m.daily, sd = m.dailyStale ? null : m.stDaily;
    const ym = g.ym();
    if (this._rev && this._rev.ym === ym && this._rev.network === C && this._rev.daily === day) return this._rev;
    const out = { ym: ym, network: C, daily: day, list: [], fare: 0, com: 0, cost: 0 };
    if (!C || !ui || !sd || !day) { this._rev = out; return out; }
    const avgFare = day.avgFare || 0, stationCosts = [];
    g.econ.stationDailyOps(C, g.clock.y, stationCosts);
    C.stations.forEach(function (st, k) {
      if (!C.serviced[k]) return;
      const s = g.net.stations[st.id]; if (!s) return;
      const I = ui.todInfo(st.id), lv = s.tod || 0;
      // 票价以元计，账目以万计
      const fare = (sd.inn[k] || 0) * avgFare * 30.4 / 10000, com = I && (lv || s.design) ? I.month(lv) : 0, cost = stationCosts[k] * 30.4 + (I && lv ? I.cost(lv) : 0);
      out.list.push({ id: st.id, x: s.x, y: s.y, type: s.type, name: s.name, fare: fare, com: com, cost: cost, rev: fare + com, net: fare + com - cost, lv: lv });
      out.fare += fare; out.com += com; out.cost += cost;
    });
    out.list.sort(function (a, b) { return b.rev - a.rev; });
    out.top = out.list.length ? out.list[0].rev : 1;
    this._rev = out;
    return out;
  };
  Renderer.prototype.drawRevLayer = function (ctx) {
    const R = this.stationRevenue(), v = this.view, zk = U.clamp(this.z / 26, 0.6, 1.2), a0 = this.layerFade == null ? 1 : this.layerFade;
    if (!R.list.length) return;
    const top = Math.max(1, R.top), Hmax = 66 * zk, bw = Math.max(6, 9 * zk), placed = [];
    const hit = function (b) { for (const q of placed) if (b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) return true; return false; };
    ctx.save(); ctx.globalAlpha = (a0) * (CM.Analysis?.opacity(this) ?? 1); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    // 先画柱，再按营收从高到低放标注（不重叠）；营收为零的车站只画一个灰点
    const vis = [];
    for (const o of R.list) {
      if (o.x < v.x0 - 1 || o.x > v.x1 + 1 || o.y < v.y0 - 1 || o.y > v.y1 + 1) continue;
      const p = this.P(o.x, o.y, this.stationH(this.game.net.stations[o.id])), h = o.rev > 0 ? Math.max(3, Hmax * Math.sqrt(o.rev / top)) : 0, hf = o.rev > 0 ? h * o.fare / o.rev : 0;
      vis.push({ o: o, p: p, h: h });
      ctx.fillStyle = 'rgba(20,30,45,0.18)'; ctx.fillRect(p.x - bw / 2 + 1.5, p.y - h + 1.5, bw, h);
      ctx.fillStyle = '#2f7dd1'; ctx.fillRect(p.x - bw / 2, p.y - hf, bw, hf);
      if (h > hf) { ctx.fillStyle = '#d9a514'; ctx.fillRect(p.x - bw / 2, p.y - h, bw, h - hf); }
      ctx.strokeStyle = TH.halo; ctx.lineWidth = 1; ctx.strokeRect(p.x - bw / 2, p.y - h, bw, h);
      ctx.fillStyle = o.net >= 0 ? '#2fa36b' : '#d63031'; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(3.2, 4.2 * zk), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.3; ctx.stroke();
    }
    ctx.font = '700 11px ' + FONT;
    let n = 0;
    for (const q of vis) {
      if (q.o.rev <= 0) break;
      if (n >= 14 && this.z < 16) break;
      const text = U.fmtMoney(q.o.rev) + '/月', w = ctx.measureText(text).width + 8, y = q.p.y - q.h - 9, b = [q.p.x - w / 2, y - 8, q.p.x + w / 2, y + 8];
      if (hit(b)) continue;
      placed.push(b); n++;
      ctx.lineWidth = 3; ctx.strokeStyle = TH.halo; ctx.strokeText(text, q.p.x, y);
      ctx.fillStyle = q.o.net >= 0 ? '#1f5f9e' : '#c0282a'; ctx.fillText(text, q.p.x, y);
    }
    ctx.restore();
  };
  Renderer.prototype.drawTodLayer = function (ctx) {
    if ((this.layerOpt.todMode || 'rev') === 'rev') return this.drawRevLayer(ctx);
    const list = this.todList(), net = this.game.net, v = this.view, zk = U.clamp(this.z / 26, 0.55, 1.15), a0 = this.layerFade == null ? 1 : this.layerFade;
    let top = 1; for (const o of list) if (o.lv || o.net > 0) top = Math.max(top, Math.abs(o.net));
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const o of list) {
      const s = net.stations[o.id]; if (!s || s.x < v.x0 - 1 || s.x > v.x1 + 1 || s.y < v.y0 - 1 || s.y > v.y1 + 1) continue;
      const p = this.P(s.x, s.y, this.stationH(s));
      if (!o.lv && o.net <= 0) {   // 开发后暂不盈利：只有一个灰色小圈
        ctx.globalAlpha = (a0) * (CM.Analysis?.opacity(this) ?? 1); ctx.strokeStyle = 'rgba(120,128,140,0.85)'; ctx.lineWidth = 1.6; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.arc(p.x, p.y, 11 * zk, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        continue;
      }
      const r = (o.lv ? 15 : 12) * zk + 18 * zk * Math.sqrt(Math.abs(o.net) / top);
      if (o.lv) {
        const col = o.net < 0 ? '214,48,49' : '201,151,28';
        ctx.globalAlpha = (a0) * (CM.Analysis?.opacity(this) ?? 1); ctx.fillStyle = 'rgba(' + col + ',0.24)'; ctx.strokeStyle = 'rgba(' + col + ',0.95)'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        const bx = p.x + r * 0.72, by = p.y - r * 0.72, br = Math.max(7, 8 * zk);
        ctx.fillStyle = 'rgb(' + col + ')'; ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '800 ' + Math.round(br * 1.35) + 'px ' + FONT; ctx.fillText(String(o.lv), bx, by + 0.5);
      } else {
        ctx.globalAlpha = (a0) * (CM.Analysis?.opacity(this) ?? 1); ctx.strokeStyle = 'rgba(47,163,107,0.95)'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
      if (this.z >= (o.lv ? 12 : 20)) {
        const text = (o.net < 0 ? '−' : '+') + U.fmtMoney(Math.abs(o.net)) + '/月';
        ctx.font = '700 11px ' + FONT; ctx.lineWidth = 3; ctx.strokeStyle = TH.halo; ctx.strokeText(text, p.x, p.y + r + 9);
        ctx.fillStyle = o.lv ? (o.net < 0 ? '#c0282a' : '#8a6410') : '#1d7f50'; ctx.fillText(text, p.x, p.y + r + 9);
      }
    }
    ctx.restore();
  };
  // 任务标记：进行中任务的地点（连接任务的各个站点区域、车站、设施、片区；线路任务标在线路中段），点击打开任务页
  Renderer.prototype.taskPinList = function () {
    const g = this.game, T = g.tasks, net = g.net, out = [];
    if (!T || !g.model) return out;
    if (CM.DevelopmentUI) CM.DevelopmentUI.appendPins(g, out);
    for (const t of T.active) {
      const add = function (x, y, name, r) { if (isFinite(x) && isFinite(y)) out.push({ x: x, y: y, title: t.title, name: name || '', r: r || 0 }); };
      // 连接类任务的站点区域（v4.1）：标出判定半径，车站要建在圈内才算（玩家反馈：站修在旁边、任务却不算完成）
      if (t.anchors) for (const a of t.anchors) add(a.x, a.y, a.name, /connect|combo|^hub$/i.test(t.type) && a.r > 0 ? a.r : 0);
      else if (t.station && net.stations[t.station]) add(net.stations[t.station].x, net.stations[t.station].y, net.stations[t.station].name);
      else if (t.fac) { const f=CM.Fac.byId(t.fac); if(f)for(const m of f.members||[f]){const p=CM.Fac.accessPoint?.(m,g.city)||m;add(p.x,p.y,m.name);} }
      else if (t.zone !== undefined) add(g.model.zCx[t.zone], g.model.zCy[t.zone]);
      else if (t.line && net.lines[t.line]) { const list = CM.Metro.lineTopo(net, t.line).stations, s = net.stations[list[list.length >> 1]]; if (s) add(s.x, s.y, net.lines[t.line].name); }
    }
    return out;
  };
  Renderer.prototype.drawTaskPins = function (ctx) {
    const v = this.view; this._pinPx = [];
    ctx.save(); ctx.lineJoin = 'round'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (const o of this.taskPinList()) {
      if (o.x < v.x0 - 1 || o.x > v.x1 + 1 || o.y < v.y0 - 1 || o.y > v.y1 + 1) continue;
      const p = this.P(o.x, o.y, 0), y = p.y - 30;
      if (o.r > 0) {   // 判定半径：按地面上东西、南北两个方向的投影画椭圆（三维视角下贴地）
        const pe = this.P(o.x + o.r, o.y, 0), ps = this.P(o.x, o.y + o.r, 0), rx = Math.hypot(pe.x - p.x, pe.y - p.y), ry = Math.hypot(ps.x - p.x, ps.y - p.y);
        if (rx > 6 && rx < 4000) { ctx.save(); ctx.globalAlpha = 0.75; ctx.strokeStyle = '#6d3fc4'; ctx.lineWidth = 1.6; ctx.setLineDash([6, 5]); ctx.fillStyle = 'rgba(109,63,196,0.06)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, Math.atan2(pe.y - p.y, pe.x - p.x), 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore(); }
      }
      ctx.strokeStyle = '#6d3fc4'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, y + 11); ctx.stroke();
      ctx.fillStyle = '#6d3fc4'; ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, y, 11, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.lineWidth = 1.7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(p.x - 3.5, y + 6); ctx.lineTo(p.x - 3.5, y - 6); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(p.x - 3.5, y - 6); ctx.lineTo(p.x + 5.5, y - 3); ctx.lineTo(p.x - 3.5, y); ctx.closePath(); ctx.fill();
      this._pinPx.push({ x: p.x, y: y, r: 13, title: o.title, name: o.name, tab: o.tab, itemId: o.itemId });
    }
    ctx.restore();
  };
  Renderer.prototype.pickTaskPin = function (sx, sy) {
    if (!CM.Settings.get('taskPins') || !this._pinPx) return null;
    for (const p of this._pinPx) if (Math.hypot(sx - p.x, sy - p.y) <= p.r) return p;
    return null;
  };
  Renderer.prototype.drawStationFlows = function (ctx) {
    const g = this.game, model = g.model, net = model.net;
    if (!net || !this.stPx || !this.drawnC) return;
    const sf = this.stationFlowData(); if (!sf) return;
    const C = net.C, DC = this.drawnC, zk = U.clamp(this.z / 26, 0.45, 1.15);   // 圆的大小随缩放变化，缩小时不互相压住
    const loadView = this.layerOpt.stView === 'load';
    // 区间断面客流色带（高峰负荷视图：按高峰小时满载率着色）
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    sf.segLoad.forEach((v, id) => {
      const arr = this.segPx && this.segPx.get(id); if (!arr || v <= 0) return;
      const cs = C.segs.get(id), L = cs && C.net.lines[cs.seg.line]; if (!L) return;
      if (loadView) {
        const lf = sf.segLF.get(id) || 0, col = lf > 1 ? [217, 58, 58] : (lf > 0.6 ? [232, 163, 58] : [47, 163, 107]);
        ctx.strokeStyle = U.rgb(AX.rgb(col), 0.55); ctx.lineWidth = this.lineWidthPx() + (4 + 10 * Math.min(1.5, lf)) * zk;
      } else { ctx.strokeStyle = U.rgb(U.hex2rgb(AX.line(L)), 0.32); ctx.lineWidth = this.lineWidthPx() + (3 + 22 * Math.sqrt(v / sf.smax)) * zk; }
      this.strokeArr(ctx, arr);
    });
    // 车站：按客流从小到大画，大站在上
    const list = [];
    for (let i = 0; i < C.stations.length; i++) {
      const k = DC.sIndex.get(C.stations[i].id); if (k === undefined) continue;
      const sp = this.stPx[k]; if (!sp || !(sf.val[i] > 0)) continue;
      list.push({ i: i, sp: sp, v: sf.val[i], r: (4 + 20 * Math.sqrt(sf.val[i] / sf.vmax)) * zk });
    }
    list.sort(function (a, b) { return a.v - b.v; });
    for (const it of list) {
      const rt = sf.ratio[it.i], col = rt > 1 ? [217, 58, 58] : (rt > 0.6 ? [240, 160, 32] : [31, 143, 191]);
      ctx.fillStyle = U.rgb(AX.rgb(col), 0.78); ctx.strokeStyle = TH.halo; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(it.sp.x, it.sp.y, it.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // 标注：站名 + 日客流，放在圆的下方；大站优先，互不重叠（其余车站的站名由普通站名标注补上，并避开这些标注）
    const placed = list.map(function (it) { return [it.sp.x - it.r * 0.7, it.sp.y - it.r * 0.7, it.sp.x + it.r * 0.7, it.sp.y + it.r * 0.7]; });
    this._layerRects = placed; this._layerRectsFor = 'station'; this._layerNamed = new Set();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let shown = 0;
    for (let q = list.length - 1; q >= 0 && shown < 30; q--) {
      const it = list[q], name = C.stations[it.i].name, val = loadView ? '高峰负荷 ' + U.fmtPct(sf.ratio[it.i], 0) : U.fmtPeople(it.v) + ' 人次' + (AX.enabled() ? ' · 负荷 ' + U.fmtPct(sf.ratio[it.i], 0) : '');
      ctx.font = TYPE.place; const w1 = ctx.measureText(name).width;
      ctx.font = TYPE.meta; const w2 = ctx.measureText(val).width;
      const w = Math.max(w1, w2) + 6, x = it.sp.x, y = it.sp.y + it.r + 4;
      const b = [x - w / 2, y, x + w / 2, y + 28];
      if (placed.some(function (o, k) { return k !== q && b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]; })) continue;
      placed.push(b); shown++; this._layerNamed.add(C.stations[it.i].id);
      ctx.lineJoin = 'round'; ctx.lineWidth = 3.2; ctx.strokeStyle = TH.halo;
      ctx.font = TYPE.place; ctx.strokeText(name, x, y + 7); ctx.fillStyle = TH.ink; ctx.fillText(name, x, y + 7);
      ctx.font = TYPE.meta; ctx.strokeText(val, x, y + 21); ctx.fillStyle = TH.roadInk; ctx.fillText(val, x, y + 21);
    }
  };
  // ---------------- 重要设施（v1.9）：设施出行需求与地铁服务缺口图层中的设施圆点 ----------------
  // 圆的大小 = 所选日类型的日到访量（枢纽为到达与离开合计），外环颜色 = 乘地铁比例（红 → 绿）；服务缺口图层只突出无地铁接驳的设施
  Renderer.prototype.facMarkers = function () {
    const g = this.game, model = g.model, fn = model.fn;
    if (!fn || !model.facDaily) return null;
    const dt = this.layer === 'gap' ? (this.layerOpt.gapDt === 'we' ? 'we' : 'wd') : (this.layerOpt.facDt === 'we' ? 'we' : 'wd');
    const fd = model.facData(dt); if (!fd || fd.F !== fn.F) return null;
    const acc = model.net ? model.net.acc : null, facP = this.layerOpt.facP, PK = CFG.trips.keys;
    const out = [];
    let vmax = 1;
    fn.list.forEach(function (f, k) {
      if (this.layer==='fac' && this.layerOpt.facType && this.layerOpt.facType!=='all' && this.layerOpt.facType!==f.t) return;
      let v = f.T.hub ? fd.inn[k] + fd.out[k] : fd.inn[k];
      let m = f.T.hub ? fd.innM[k] + fd.outM[k] : fd.innM[k];
      // 按目的筛选时分子分母都取该目的（玩家反馈：以前用全部地铁到访 ÷ 该目的到访，比例可超过 100%）
      if (this.layer === 'fac' && facP !== 'all') {
        const qi = PK.indexOf(facP), both = f.T.hub && facP === 'hb' ? 2 : 1;
        v = qi >= 0 ? fd.purp[k * 6 + qi] * both : 0; if (!(v > 0)) return;
        m = fd.purpM[k * 6 + qi] * both;
      }
      const cov = acc && acc.NZ === fn.NZ ? acc.zCov[model.Z + k] : 0;
      out.push({ f: f, k: k, v: v, share: v > 0 ? m / Math.max(v, 1) : 0, cov: cov });
      if (v > vmax) vmax = v;
    }, this);
    return { list: out, vmax: vmax, key: dt + ':' + (this.layer === 'fac' ? facP + ':' + (this.layerOpt.facType || 'all') : '') };
  };
  // 显示用的平滑值（v2.1）：模拟每天重算一次设施客流，数值会跳；圆点大小逐帧缓动到最新结果，
  // 设施表更新、新结果暂缺时沿用上一份（不再整体消失再出现）；出现 / 消失的设施淡入淡出
  Renderer.prototype.facSmooth = function () {
    const raw = this.facMarkers(), S = this._facS || (this._facS = { m: new Map(), vmax: 0, key: null, list: [] });
    const skey = this.layer + ':' + (raw ? raw.key : S.key && S.key.split(':').slice(1).join(':'));
    const snap = S.key !== skey && raw;   // 切换图层 / 日类型 / 出行目的：直接取新值，不做缓动
    if (snap) { S.m.clear(); S.vmax = raw.vmax; S.key = skey; }
    const a = snap ? 1 : 1 - Math.exp(-(this.dt || 0.016) / 0.35);
    if (raw) {
      const live = new Set();
      for (const it of raw.list) {
        live.add(it.f.id);
        let o = S.m.get(it.f.id);
        if (!o) { o = { f: it.f, v: snap ? it.v : 0, share: it.share, alpha: snap ? 1 : 0, lab: false, la: 0 }; S.m.set(it.f.id, o); }
        o.f = it.f; o.k = it.k; o.tv = it.v; o.tshare = it.share; o.cov = it.cov; o.on = true;
      }
      S.m.forEach(function (o, id) { if (!live.has(id)) { o.on = false; o.tv = o.v; } });
      S.tvmax = raw.vmax;
    }
    if (!S.m.size) return null;
    S.vmax += ((S.tvmax || S.vmax || 1) - S.vmax) * a;
    const list = [];
    S.m.forEach(function (o, id) {
      o.v += (o.tv - o.v) * a; o.share += (o.tshare - o.share) * a;
      o.alpha = U.clamp(o.alpha + (o.on ? 1 : -1) * (this.dt || 0.016) / 0.3, 0, 1);
      if (!o.on && o.alpha <= 0) { S.m.delete(id); return; }
      list.push(o);
    }, this);
    return { list: list, vmax: Math.max(1, S.vmax) };
  };
  // 只有选中的场地才绘制接驳点。圆头保持屏幕尺寸，针尖落在地面，不参与地图拾取。
  Renderer.prototype.drawFacilityEntries = function(ctx,id){
    // 只显示当前已发布的入口。切城、解锁、航站楼换期时跟随交通模型刷新。
    const model=this.game.model, table=model?.fn?.entriesBySite;
    if(!table)return;
    if(this._gateTable!==table||this._gateId!==id){
      this._gateTable=table;this._gateId=id;this._gateIndex=model.facIndex(id);
    }
    const points=table[this._gateIndex],hl=this.hl;
    if(hl?.facilityId===id&&hl.entrance&&points?.[hl.gate]!==hl.entrance){
      const index=CM.Fac.entryIndex(points,hl.entrance);
      if(index<0)this.hl=null;
      else{hl.gate=index;hl.entrance=points[index];}
    }
    if(!points?.length)return;
    ctx.save();
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 12px '+FONT;
    ctx.lineJoin='round';ctx.lineWidth=2;ctx.strokeStyle='#fff';
    const tmp={}, focusIndex=this.hl?.facilityId===id?this.hl.gate:-1;
    const placed=this._gatePins||=new Float32Array(6);
    const first=focusIndex>0&&focusIndex<points.length?focusIndex:0;
    let count=0;
    for(let k=0;k<points.length;k++){
      const i=(first+k)%points.length;
      const gate=points[i].gate,a=gate||points[i],p=this.P(a.x,a.y,this.siteHeight(gate),tmp),x=p.x,y=p.y-16;
      if(x< -12||y< -16||x>this.w+12||y>this.h+12)continue;
      // 最多三个入口。按屏幕距离避让，倾斜视角下优先保留正在定位的那一个。
      const focus=focusIndex===i;
      let overlap=false;
      for(let j=0;j<count;j+=2)if(Math.hypot(x-placed[j],y-placed[j+1])<21){overlap=true;break;}
      if(overlap)continue;
      placed[count++]=x;placed[count++]=y;
      ctx.fillStyle=focus?'#075985':'#00796c';
      ctx.beginPath();ctx.moveTo(x,y+16);ctx.arc(x,y,10,Math.PI*.28,Math.PI*.72,true);ctx.closePath();ctx.fill();ctx.stroke();
      ctx.fillStyle='#fff';
      if(points.length>1)ctx.fillText(String(i+1),x,y+1);
      else{ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();}
    }
    ctx.restore();
  };
  const campusZoom=25;
  // 只合并绘制数据，不把总项加回客流，不改变地铁服务缺口的判定。
  function groupCampuses(list){
    const groups=new Map(),out=[];
    for(const it of list){
      const group=it.f.groupId&&D._campuses.get(it.f.groupId);
      if(!group){out.push(it);continue;}
      if(it.hide)continue;
      let item=groups.get(group.id);
      if(!item){
        item={f:group,v:0,tv:0,share:0,tshare:0,alpha:0,on:true,lab:true,la:1};
        groups.set(group.id,item);out.push(item);
      }
      item.v+=it.v;item.tv+=it.tv;item.share+=it.v*it.share;item.tshare+=it.tv*it.tshare;
      item.alpha=Math.max(item.alpha,it.alpha);
    }
    for(const it of groups.values()){it.share/=it.v||1;it.tshare/=it.tv||1;}
    return out;
  }
  // 普通图的大型景区已由地形表现。用景区内的陆地标注名称，保留原有需求、站址和入口坐标。
  const displaySites={
    gz_bys:[23.1855,113.2958], // 摩星岭
    gz_yxpark:[23.1435,113.2635],
    su_shihu:[31.25005,120.60052],
    hz_xianghu:[30.15300,120.22550],
    bj_cyp:[39.9420,116.4800],
    bj_canalpark:[39.87237,116.73737],
    wh_expopark:[30.63026,114.21325],
    sz_central:[22.54528,114.07432],
    sg_westcoast:[1.29656,103.76305],
    ld_kew:[51.4787,-0.2956],
    ld_hamp:[51.5608,-0.1650],
    'life-sh-q17023898':[31.41035,121.49181],
    'life-bj-local-bj-park6237':[40.12505,116.80244],
    'life-sz-q11153009':[22.54205,114.00501],
    'life-nj-local-nj-park2052':[31.98228,118.67012],
    'life-cd-local-cd-park3164':[30.84706,103.95946],
    'life-cq-wk-q18418712':[29.55876,106.62742],
    'life-cq-local-cq-park3119':[29.79674,106.53781],
  };
  // 地理投影随地图切换。只缓存当前投影的标记，不修改设施、交通输入或旧档缓存。
  const siteMarkers = new WeakMap();
  const facilityMarker = CM.facilityMarker = function(f) {
    if (!f || D.nativeDesign || !Object.hasOwn(displaySites,f.id)) return null;
    const proj = CM.GEO.proj;
    let markers = siteMarkers.get(proj);
    if (!markers) siteMarkers.set(proj, markers = new Map());
    let point = markers.get(f.id);
    if (!point) {
      const [lat,lon] = displaySites[f.id];
      point = {x:(lon-proj.lon0)*proj.kx, y:(proj.lat0-lat)*proj.ky};
      markers.set(f.id,point);
    }
    return point;
  };
  // 与山体共用世界高度。分析层和地下视图会压低或隐藏山体，标记沿过渡回到平面。
  Renderer.prototype.siteHeight = function(point){
    if(!point||!this.p3)return 0;
    const k=(1-this.cam.under)*(1-(this.layerFade||0))*this.v3.uTerr.value;
    return k>0?this.terrainAt(point.x,point.y)*k:0;
  };
  Renderer.prototype.projectFacility = function(f,tmp){
    const point=facilityMarker(f), p=point||f;
    return this.P(p.x,p.y,this.siteHeight(point),tmp);
  };
  Renderer.prototype.drawFacilities = function (ctx) {
    this._facPx = []; this._facAreas = []; this._layerRects = []; this._layerRectsFor = this.layer;
    const fm = this.facSmooth(); if (!fm) return;
    const gap = this.layer === 'gap', zk = U.clamp(this.z / 26, 0.5, 1.15), tmp = {};
    // 服务缺口图层的显示门槛带回差：已显示的设施要明显越过门槛才隐藏，避免在门槛附近反复闪现
    for (const it of fm.list) { const show = it.gapOn ? (it.cov < 0.36 && it.tv >= 1300) : (it.cov < 0.3 && it.tv >= 1500); it.gapOn = show; it.hide = gap && !show; }
    const list = (this.z<campusZoom&&D._campuses?.size?groupCampuses(fm.list):fm.list.slice()).sort(function (a, b) { return (a.f.ext ? 1 : 0) - (b.f.ext ? 1 : 0) || a.v - b.v; });
    // 以屏幕像素避让。通往地图外的接驳口以及正在看的地点优先，缩放或旋转后重新投影。
    if (CM.Life?.enabled()) {
      const taken=[];
      const focus=CM.ui?.selection?.kind==='facility' ? CM.ui.selection.id : '';
      for (const it of list.slice().sort((a,b)=>Number(b.f.id===focus)-Number(a.f.id===focus)||b.v-a.v)) {
        if (it.hide || it.f.ext || it.alpha<.05) continue;
        const p=this.projectFacility(it.f,tmp), r=(4+16*Math.sqrt(it.v/fm.vmax))*zk;
        if (p.x< -r || p.y< -r || p.x>this.w+r || p.y>this.h+r) continue;
        if (taken.some(o=>(p.x-o.x)**2+(p.y-o.y)**2<(r+o.r+2)**2)) it.hide=true;
        else taken.push({x:p.x,y:p.y,r});
      }
    }
    // 底层先画一个客流目的地的整片范围，再统一画中心标记，避免遮住别的设施。
    const districts=this._facm?.city===this.game.city && this._facm.districts;
    if (districts) {
      const v=this.view,m=CFG.CELL_M,area=CM.NativeMap.Land;
      const bounds=[v.x0*m,v.y0*m,v.x1*m,v.y1*m];
      ctx.save();ctx.lineJoin='round';
      for (const {f,hide,alpha} of list) {
        if (hide || !districts.byId.has(f.id)) continue;
        const outlines=CM.GroundSites.districtPolys(this,f.id,v);
        const polys=outlines.filter(p=>area.intersects(area.box(p),bounds));
        if (!polys.length) continue;
        this._facAreas.push({id:f.id,polys});
        const color=gap?'#aa3634':f.t==='air'?'#4087b1':f.t==='cbd'?'#7665b5':'#bc7934';
        ctx.fillStyle=ctx.strokeStyle=AX.color(color);
        ctx.lineWidth=Math.max(.7,zk*1.35);
        ctx.beginPath();
        for (const poly of polys) {
          for (let j=0;j<poly.length;j++) {
            const p=this.P(poly[j][0]/CFG.CELL_M,poly[j][1]/CFG.CELL_M,0,tmp);
            if (j) ctx.lineTo(p.x,p.y); else ctx.moveTo(p.x,p.y);
          }
          ctx.closePath();
        }
        ctx.globalAlpha = (.19*alpha) * (CM.Analysis?.opacity(this) ?? 1);ctx.fill();
        ctx.globalAlpha = (.58*alpha) * (CM.Analysis?.opacity(this) ?? 1);ctx.stroke();
      }
      ctx.restore();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const it of list) {
      if (it.hide) continue;
      const p = this.projectFacility(it.f,tmp);
      if (p.x < -40 || p.y < -40 || p.x > this.w + 40 || p.y > this.h + 40) continue;
      const r = (4 + 16 * Math.sqrt(it.v / fm.vmax)) * zk;
      ctx.globalAlpha = (it.alpha) * (CM.Analysis?.opacity(this) ?? 1);
      const ring = gap ? [122, 31, 31] : AX.ramp([[0, [214, 52, 52]], [0.25, [236, 160, 50]], [0.6, [40, 160, 90]]], U.clamp(it.share, 0, 0.6) / 0.6);
      const fill = gap ? AX.color('rgba(122,31,31,0.18)') : U.rgb(U.hex2rgb(AX.category(CFG.trips.keys.indexOf(Object.keys(it.f.p)[0]), CFG.trips.color[Object.keys(it.f.p)[0]] || '#888888')), 0.55);
      if (it.f.ext) { it.ring = U.rgb(AX.rgb(ring), 0.95); it.gate = this.drawExtFacility(ctx, it.f, p, r, fill, it.ring); this._facPx.push({ id: it.f.id, x: it.gate.x, y: it.gate.y, r: Math.max(12, it.gate.r + 4) }); continue; }
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = U.rgb(AX.rgb(ring), 0.95); ctx.stroke();
      ctx.lineWidth = 1.2; ctx.strokeStyle = TH.halo; ctx.beginPath(); ctx.arc(p.x, p.y, r + 2, 0, Math.PI * 2); ctx.stroke();
      this._facPx.push({ id: it.f.id, x: p.x, y: p.y, r: Math.max(8, r + 2) });
      this._layerRects.push([p.x - r, p.y - r, p.x + r, p.y + r]);
    }
    ctx.globalAlpha = (1) * (CM.Analysis?.opacity(this) ?? 1);
    // 标注：文字用最新结果（只在每天重算后变一次，不随缓动滚动）；上一帧已标注的设施优先保留位置（回差），
    // 新出现的标注淡入，不在相近的设施之间来回跳
    const placed = [];
    let shown = 0;
    const valText = function (it) { return gap ? '无地铁接驳 · ' + U.fmtPeople(it.tv) + ' 人次' : U.fmtPeople(it.tv) + ' 人次 · 地铁 ' + U.fmtPct(it.tshare, 0); };
    // 地图外设施：名称牌接在客流圆点外侧（同在地图边缘外）；其余设施按到访量从大到小标注
    for (const it of list) {
      if (!it.f.ext || !it.gate || it.hide) continue;
      ctx.globalAlpha = (it.alpha) * (CM.Analysis?.opacity(this) ?? 1);
      this.extFacLabel(ctx, it.f, it.gate, CM.Fac.shortName(it.f) + (CM.Fac.extLink(it.f, this.game) ? ' · 已接通' : it.f.ext.gate ? ' · 未接通' : ' · 地图外 ' + it.f.ext.km + ' km'), (gap ? '无地铁接驳 · ' : '') + U.fmtPeople(it.tv) + ' 人次 · 地铁 ' + U.fmtPct(it.tshare, 0), it.ring);
    }
    ctx.globalAlpha = (1) * (CM.Analysis?.opacity(this) ?? 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const order = list.filter(function (it) { return !it.f.ext && !it.hide; }).sort(function (a, b) { return b.v * (b.lab ? 1.6 : 1) - a.v * (a.lab ? 1.6 : 1); });
    const step = (this.dt || 0.016) / 0.25;
    for (const it of order) {
      const was = it.lab; it.lab = false;
      if (shown >= 24) { it.la = 0; continue; }
      const p = this.projectFacility(it.f,tmp);
      const r = (4 + 16 * Math.sqrt(it.v / fm.vmax)) * zk;
      const name = it.f.name.replace(/（.*）/, ''), val = valText(it);
      ctx.font = TYPE.place; const w = Math.max(ctx.measureText(name).width, ctx.measureText(val).width * 0.92) + 8;
      const y0 = p.y + r + 2;
      const b = [p.x - w / 2, y0, p.x + w / 2, y0 + 28];
      if (b[2] < 0 || b[0] > this.w || b[3] < 0 || b[1] > this.h) { it.la = 0; continue; }
      if (placed.some(function (o) { return b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]; })) { it.la = 0; continue; }
      placed.push(b); shown++; it.lab = true;
      it.la = was ? Math.min(1, it.la + step) : step;
      ctx.globalAlpha = (Math.min(it.la, it.alpha)) * (CM.Analysis?.opacity(this) ?? 1);
      ctx.lineJoin = 'round'; ctx.lineWidth = 3.2; ctx.strokeStyle = TH.halo;
      ctx.strokeText(name, p.x, y0 + 7); ctx.fillStyle = TH.ink; ctx.fillText(name, p.x, y0 + 7);
      ctx.font = TYPE.meta; ctx.strokeText(val, p.x, y0 + 21); ctx.fillStyle = TH.roadInk; ctx.fillText(val, p.x, y0 + 21);
    }
    ctx.globalAlpha = (1) * (CM.Analysis?.opacity(this) ?? 1);
    for (const b of placed) this._layerRects.push(b);
  };
  // ---------------- 地图外设施的接驳口（v2.1） ----------------
  // 机场等设施在地图外：提示卡（飞机徽标指向设施方向 + 名称、距离）整块画在地图边缘外侧，不压在地图上；
  // 地图边缘线上是「接驳口」：尚未接通时为虚线圆（建站 / 绘线工具下呼吸闪烁），把线路修到边缘线附近、或点提示卡，都会自动吸附到接驳口建站；
  // 接通后接驳口换成横跨边缘线的线路颜色双向箭头，提示卡徽标也换成线路颜色。设施图层中，该设施的客流圆点同样画在边缘外侧
  const PLANE = typeof Path2D !== 'undefined' ? new Path2D('M10.5 21l1.5-1.2 1.5 1.2v-2l-1-1V13l7 2v-2l-7-4V4.5a1 1 0 0 0-2 0V9l-7 4v2l7-2v4.9l-1 1z') : null;
  // 双向箭头（屏幕坐标，沿单位方向 dx,dy，中心 x,y，半长 k）：表示与地图外双向接通
  function biArrow(ctx, x, y, dx, dy, k, color, halo) {
    const nx = -dy, ny = dx, hw = k * 0.55, hl = k * 0.6, sw = Math.max(1.6, k * 0.22);
    const head = function (sx) {
      const tx = x + dx * k * sx, ty = y + dy * k * sx, bx = tx - dx * hl * sx, by = ty - dy * hl * sx;
      ctx.moveTo(tx, ty); ctx.lineTo(bx + nx * hw, by + ny * hw); ctx.lineTo(bx - nx * hw, by - ny * hw); ctx.closePath();
    };
    ctx.beginPath(); ctx.moveTo(x - dx * (k - hl), y - dy * (k - hl)); ctx.lineTo(x + dx * (k - hl), y + dy * (k - hl));
    ctx.lineCap = 'round'; ctx.lineWidth = sw + 3.5; ctx.strokeStyle = halo; ctx.stroke();
    ctx.beginPath(); head(1); head(-1); ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - dx * (k - hl), y - dy * (k - hl)); ctx.lineTo(x + dx * (k - hl), y + dy * (k - hl));
    ctx.lineWidth = sw; ctx.strokeStyle = color; ctx.stroke();
    ctx.beginPath(); head(1); head(-1); ctx.fillStyle = color; ctx.fill();
  }
  function planeIcon(ctx, x, y, dx, dy, size, color) {
    if (!PLANE) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(dy, dx) + Math.PI / 2); ctx.scale(size / 24, size / 24); ctx.translate(-12, -12.6);
    ctx.fillStyle = color; ctx.fill(PLANE); ctx.restore();
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  // 接驳口的屏幕几何：边缘点 e（接驳口所在）、该处地图边界的外法向 n、指向设施的方向 (dx, dy)
  Renderer.prototype.gateGeom = function (f) {
    const P0 = CM.Fac.portal(f), v = f.ext.v;
    const e = this.P(P0.ex, P0.ey, 0, {}), q = this.P(P0.ex + v[0], P0.ey + v[1], 0, {});
    let dx = q.x - e.x, dy = q.y - e.y, L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    // 城市连接的接驳口在地图中间：提示朝对岸方向摆放。t 必须与法向垂直，否则下面的 o 会和 n 垂直、正负号随视角来回翻（v2.9：东西向口岸在三维下抽动的原因）
    const wn = f.ext.gate ? (v[0] || v[1] ? v : [0, 1]) : P0.ex <= 1e-6 ? [-1, 0] : P0.ex >= CFG.W - 1e-6 ? [1, 0] : P0.ey <= 1e-6 ? [0, -1] : [0, 1];
    const m = this.P(P0.ex + wn[0], P0.ey + wn[1], 0, {}), t = this.P(P0.ex - wn[1], P0.ey + wn[0], 0, {});
    let nx = m.x - e.x, ny = m.y - e.y; L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    // o：画面上垂直于边缘线、指向地图外的方向（立体视图中与 n 不同），用来保证提示整块落在边缘线外
    let ox = -(t.y - e.y), oy = t.x - e.x; L = Math.hypot(ox, oy) || 1; ox /= L; oy /= L;
    if (ox * nx + oy * ny < 0) { ox = -ox; oy = -oy; }
    return { e: e, dx: dx, dy: dy, n: { x: nx, y: ny }, o: { x: ox, y: oy }, f: f };
  };
  // 把以 (x, y, w, h) 为外框的提示推到边缘线外至少 gap px，返回需要平移的量
  function gatePush(G, x, y, w, h, gap) {
    let dm = Infinity;
    for (const cx of [x, x + w]) for (const cy of [y, y + h]) dm = Math.min(dm, (cx - G.e.x) * G.o.x + (cy - G.e.y) * G.o.y);
    const s = dm < gap ? gap - dm : 0;
    return { x: G.o.x * s, y: G.o.y * s };
  }
  // 提示卡布局：胶囊形卡片整块放在边缘外侧，徽标一端靠近接驳口；只沿边缘方向贴回画面（不往地图里挪）
  Renderer.prototype.gateCard = function (ctx, G, gr, title, sub) {
    ctx.font = TYPE.title; const w1 = title ? this.textWidth(ctx, title) : 0;
    ctx.font = TYPE.meta; const w2 = sub ? this.textWidth(ctx, sub) : 0;
    const tw = Math.max(w1, w2), pad = 5, h = Math.max(gr * 2 + pad * 2, sub ? 42 : 28), w = gr * 2 + pad * 2 + (tw ? tw + 18 : 0);
    const n = G.n, f = G.f, ax = Math.abs(n.x), ay = Math.abs(n.y);
    // 地图中间的接驳口（口岸）：卡片中心沿法向外移（离开量含卡片在该方向的半宽），位置随视角连续变化，不在几种摆法之间跳动（v2.9）
    if (f && f.ext && f.ext.gate) {
      const off = 22 + ax * w / 2 + ay * h / 2, x = G.e.x + n.x * off - w / 2, y = G.e.y + n.y * off - h / 2, bx = x + pad + gr, by = y + h / 2;
      return { x: x, y: y, w: w, h: h, bx: bx, by: by, gr: gr, tx: bx + gr + 10, title: title, sub: sub, lx: G.e.x + n.x * 22, ly: G.e.y + n.y * 22 };
    }
    // 东西两侧：卡片沿法向展开；西侧徽标在右端。三维透视下法向会随视角倾斜，加一段滞回，平移、缩放时卡片不在侧边和上下之间来回跳（v2.9）
    let side = ax > ay;
    if (f) { if (f._cardSide != null && Math.max(ax, ay) < 1.35 * Math.min(ax, ay)) side = f._cardSide; f._cardSide = side; }
    const flip = side && n.x < 0;
    const off = 22 + (side ? pad + gr : h / 2);   // 让出边缘线上接驳口（双向箭头）的位置
    let bx = G.e.x + n.x * off, by = G.e.y + n.y * off;
    let x = flip ? bx + gr + pad - w : bx - gr - pad, y = by - h / 2;
    // 地图边缘的接驳口：卡片沿边缘贴回画面
    if (side) { const y2 = U.clamp(y, 8, Math.max(8, this.h - h - 8)); by += y2 - y; y = y2; }
    else { const x2 = U.clamp(x, 8, Math.max(8, this.w - w - 8)); bx += x2 - x; x = x2; }
    const d = gatePush(G, x, y, w, h, 12); x += d.x; y += d.y; bx += d.x; by += d.y;
    return { x: x, y: y, w: w, h: h, bx: bx, by: by, gr: gr, tx: flip ? x + 14 : bx + gr + 10, title: title, sub: sub };
  };
  Renderer.prototype.drawGateCard = function (ctx, c, G, col, dim) {
    ctx.save();
    ctx.shadowColor = 'rgba(15,30,55,0.22)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
    roundRect(ctx, c.x, c.y, c.w, c.h, c.h / 2); ctx.fillStyle = TH.night ? 'rgba(24,34,50,0.94)' : 'rgba(255,255,255,0.96)'; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.beginPath(); ctx.arc(c.bx, c.by, c.gr, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
    if (dim) { ctx.fillStyle = TH.night ? 'rgba(24,34,50,0.35)' : 'rgba(255,255,255,0.35)'; ctx.fill(); }
    if (c.gate) biArrow(ctx, c.bx, c.by, 1, 0, c.gr * 0.7, '#ffffff', col);   // 城市连接的接驳口：双向箭头，不用飞机
    else planeIcon(ctx, c.bx, c.by, G.dx, G.dy, c.gr * 1.25, '#ffffff');
    if (c.title) {
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.font = TYPE.title; ctx.fillStyle = TH.ink; ctx.fillText(c.title, c.tx, c.sub ? c.by - 7.5 : c.by);
      if (c.sub) { ctx.font = TYPE.meta; ctx.fillStyle = TH.roadInk; ctx.fillText(c.sub, c.tx, c.by + 8.5); }
    }
    ctx.restore();
  };
  // 接驳口到提示卡徽标的引线
  function gateLeader(ctx, G, c, col, dashed, w) {
    const px = c.lx != null ? c.lx : c.bx, py = c.ly != null ? c.ly : c.by, rr = c.lx != null ? 0 : c.gr;   // 口岸的引线只连到卡片边缘
    const vx = px - G.e.x, vy = py - G.e.y, L = Math.hypot(vx, vy);
    if (L <= rr + 4) return;
    ctx.beginPath(); ctx.moveTo(G.e.x + vx / L * 4, G.e.y + vy / L * 4); ctx.lineTo(px - vx / L * rr, py - vy / L * rr);
    ctx.setLineDash(dashed ? [3, 4] : []); ctx.lineWidth = w; ctx.strokeStyle = col; ctx.stroke(); ctx.setLineDash([]);
  }
  // 普通视图中的接驳口（不进入地下视图、分析图层与开始界面）
  Renderer.prototype.drawPortals = function (ctx, alpha) {
    const g = this.game, Fac = CM.Fac;
    this._portals = [];
    if (!Fac || !CM.DATA.facilities || alpha <= 0.02) return;
    const yr = g.year ? g.year() : g.clock.y, z = this.z, lw = this.lineWidthPx(), net = g.net;
    const T = CM.tools, building = T && (T.tool === 'station' || T.tool === 'line'), hov = T && T.portalHover;
    const accent = TH.night ? '#6f9fe0' : '#3f6fb0', grey = TH.night ? '#5d6a7e' : '#9aa6b6';
    const gr = U.clamp(z * 0.4, 11, 15), sel = CM.ui && CM.ui.selection;
    for (const f of Fac.list()) {
      if (!f.ext) continue;
      if (f.ext.gate && !Fac.active(f, yr, g.city)) continue;   // 城市连接的接驳口没开放（年份未到或片区未开放）不显示，也没有需求
      const G = this.gateGeom(f), e = G.e, n = G.n, mg = f.ext.gate ? 340 : 240;   // 境内接驳口的卡片跟着接驳口走，留够卡片的宽度再裁掉，避免突然消失
      if (e.x < -mg || e.x > this.w + mg || e.y < -mg || e.y > this.h + mg) { this._portals.push({ f: f, sx: e.x, sy: e.y, card: null }); continue; }
      const active = yr >= f.open && (f.close == null || yr < f.close);
      const lk = active ? Fac.extLink(f, g) : null;
      const L = lk ? net.lines[lk.lines[0]] : null, col = L ? AX.line(L) : (active ? accent : grey);
      const km = f.ext.km + ' km', labels = z >= 6 && this.labelsOn;
      const sub = f.ext.gate ? (lk ? '已接通 ⇄ ' + (f.ext.to || '对岸') : '线路修到这里即接通' + (f.ext.to ? ' ' + f.ext.to : ''))
        : !active ? (f.open > yr ? Math.floor(f.open) + ' 年启用 · 地图外 ' + km : '已停用') : lk ? '已接通 ⇄ ' + (lk.portal ? '接驳口' : '经「' + lk.st.name + '」') : '地图外 ' + km + ' · 线路修到边缘即接通';
      const card = this.gateCard(ctx, G, gr, labels ? Fac.shortName(f) : '', labels ? sub : '');
      card.gate = f.ext.gate;
      this._portals.push({ f: f, sx: e.x, sy: e.y, card: card });
      ctx.save();
      ctx.globalAlpha = alpha * (active ? 1 : 0.75);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      gateLeader(ctx, G, card, col, !lk, lk ? Math.max(2, lw * 0.5) : 1.6);
      if (lk) {
        // 接通：车站 → 接驳口的线路色连线（步行接通时为虚线），接驳口画成横跨边缘线的双向箭头
        const a = this.P(lk.st.x, lk.st.y, 0, {});
        if (Math.hypot(a.x - e.x, a.y - e.y) > 1) {
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(e.x, e.y);
          ctx.lineWidth = lw + 3; ctx.strokeStyle = TH.lineCase; ctx.stroke();
          ctx.lineWidth = lw; ctx.strokeStyle = col; if (!lk.portal) ctx.setLineDash([Math.max(6, lw * 2), Math.max(4, lw * 1.3)]); ctx.stroke(); ctx.setLineDash([]);
        }
        const k = U.clamp(lw * 2, 9, 14);
        if (lk.portal && sel && sel.kind === 'station' && sel.id === lk.st.id) {
          const pulse = 0.5 + 0.5 * Math.sin(this.time * 4);
          ctx.strokeStyle = 'rgba(30,136,229,' + (0.5 + 0.4 * pulse) + ')'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(e.x, e.y, k + 5 + pulse * 2, 0, Math.PI * 2); ctx.stroke();
        }
        biArrow(ctx, e.x, e.y, n.x, n.y, k, col, TH.halo);
      } else if (active) {
        // 待接通：边缘线上的接驳口（建设工具下呼吸闪烁，鼠标靠近时变实线）
        const pulse = building ? 0.5 + 0.5 * Math.sin(this.time * 4) : 0, hot = hov === f.id, rr = 7.5 + (hot ? 2.5 : 0);
        if (building) { ctx.beginPath(); ctx.arc(e.x, e.y, rr + 3 + pulse * 6, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.globalAlpha = alpha * (0.55 - pulse * 0.45); ctx.stroke(); ctx.globalAlpha = alpha; }
        ctx.beginPath(); ctx.arc(e.x, e.y, rr, 0, Math.PI * 2);
        ctx.fillStyle = hot ? col : (TH.night ? 'rgba(20,30,46,0.92)' : 'rgba(255,255,255,0.94)'); ctx.fill();
        ctx.setLineDash(hot ? [] : [3, 2.5]); ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke(); ctx.setLineDash([]);
        // 圆内的小双向箭头：示意「接通后双向连通」
        const tx = -n.y, ty = n.x, s = rr * 0.5;
        ctx.beginPath(); ctx.moveTo(e.x - n.x * s, e.y - n.y * s); ctx.lineTo(e.x + n.x * s, e.y + n.y * s);
        for (const sg of [1, -1]) { const hx = e.x + n.x * s * sg, hy = e.y + n.y * s * sg; ctx.moveTo(hx - n.x * 3 * sg + tx * 2.6, hy - n.y * 3 * sg + ty * 2.6); ctx.lineTo(hx, hy); ctx.lineTo(hx - n.x * 3 * sg - tx * 2.6, hy - n.y * 3 * sg - ty * 2.6); }
        ctx.lineWidth = 1.6; ctx.strokeStyle = hot ? '#ffffff' : col; ctx.stroke();
      }
      this.drawGateCard(ctx, card, G, col, !active);
      ctx.restore();
    }
  };
  // 设施图层中的地图外设施：客流圆点画在边缘外侧（大小 = 接驳客流，描边颜色 = 乘地铁比例），飞机图标指向设施方向；
  // 场内接驳点 → 接驳口为虚线（接通后为实线并在边缘线上显示双向箭头）
  Renderer.prototype.drawExtFacility = function (ctx, f, p, r, fill, ring) {
    const lk = CM.Fac.extLink(f, this.game), G = this.gateGeom(f), e = G.e, n = G.n;
    r = Math.max(r, 12 * U.clamp(this.z / 26, 0.6, 1.15));
    const d = gatePush(G, e.x + n.x * (r + 16) - r, e.y + n.y * (r + 16) - r, r * 2, r * 2, 12), gx = e.x + n.x * (r + 16) + d.x, gy = e.y + n.y * (r + 16) + d.y;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(e.x, e.y); ctx.lineTo(gx - n.x * r, gy - n.y * r);
    ctx.lineWidth = 4; ctx.strokeStyle = TH.halo; ctx.stroke();
    ctx.setLineDash(lk ? [] : [5, 4]); ctx.lineWidth = 2; ctx.strokeStyle = ring; ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fillStyle = ring; ctx.fill();
    ctx.beginPath(); ctx.arc(gx, gy, r, 0, Math.PI * 2);
    ctx.lineWidth = 6; ctx.strokeStyle = TH.halo; ctx.stroke();
    ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = ring; ctx.stroke();
    planeIcon(ctx, gx, gy, G.dx, G.dy, Math.min(r * 1.25, 26), TH.night ? '#ffffff' : '#1d2b40');
    if (lk) biArrow(ctx, e.x, e.y, n.x, n.y, 8, ring, TH.halo);
    ctx.restore();
    return { x: gx, y: gy, r: r };
  };
  // 设施图层中地图外设施的名称牌：接在客流圆点外侧（东西两侧边缘横向接出，南北两侧放在圆点旁），只沿边缘方向贴回画面
  Renderer.prototype.extFacLabel = function (ctx, f, gate, title, sub, accent) {
    const G = this.gateGeom(f), n = G.n;
    ctx.font = TYPE.title; const w1 = this.textWidth(ctx, title);
    ctx.font = TYPE.meta; const w2 = this.textWidth(ctx, sub);
    const w = Math.max(w1, w2) + 22, h = 38, side = Math.abs(n.x) > Math.abs(n.y);
    let x, y;
    if (side) { x = n.x > 0 ? gate.x + gate.r + 8 : gate.x - gate.r - 8 - w; y = U.clamp(gate.y - h / 2, 8, Math.max(8, this.h - h - 8)); }
    else { x = U.clamp(gate.x + gate.r + 8, 8, Math.max(8, this.w - w - 8)); y = gate.y - h / 2; if (x < gate.x + gate.r && x + w > gate.x - gate.r) y = n.y < 0 ? gate.y - gate.r - 8 - h : gate.y + gate.r + 8; }
    const d = gatePush(G, x, y, w, h, 10); x += d.x; y += d.y;
    ctx.save();
    ctx.shadowColor = 'rgba(15,30,55,0.22)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
    roundRect(ctx, x, y, w, h, 9); ctx.fillStyle = TH.night ? 'rgba(24,34,50,0.94)' : 'rgba(255,255,255,0.96)'; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = accent; roundRect(ctx, x, y, 4, h, 2); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = TYPE.title; ctx.fillStyle = TH.ink; ctx.fillText(title, x + 12, y + 13);
    ctx.font = TYPE.meta; ctx.fillStyle = TH.roadInk; ctx.fillText(sub, x + 12, y + 27);
    ctx.restore();
  };
  // ---------------- 风景区内的景区站可建范围（v2.1） ----------------
  // 风景区一般不能设站；运营中的景点约 600 m 内可建地下景区站（metro.js M.scenicGate）。
  // 建站 / 绘线工具下与「区域」图层中标出这片范围（只含风景区内、非水面的部分）。
  // v2.1 第二轮：原来按像素格描边，边缘呈锯齿；改为由中心向外渐淡的柔和填充（边缘羽化），
  // 圆周在风景区内的部分画圆顺的虚线弧，名称放在带底色的小标签里
  const SCENIC_RAD = 2.4, SCENIC_RES = 18, SCENIC_ARC = 180;
  Renderer.prototype.scenicZones = function () {
    const g = this.game, city = g.city, Fac = CM.Fac;
    if (!Fac || !city.regions.some(function (r) { return r.scenic; })) return null;
    const yr = city.terrainYear || CFG.START.y;
    const key = (city.uid || 0) + ':' + (city.terrainVer || 0) + ':' + Math.floor(yr * 12) + ':' + this.themeName;
    if (this._scz && this._scz.key === key) return this._scz.list;
    const list = [], night = TH.night;
    const fillC = night ? [128, 214, 160] : [38, 132, 84];
    const ok = function (x, y) { const c = city.cellAt(x, y); return c >= 0 && city.regions[city.region[c]].scenic && city.waterDistAt(x, y) >= 0.05; };
    for (const f of Fac.list()) {
      if (f.T.hub || f.ext) continue;
      const c0 = city.cellAt(f.x, f.y);
      if (c0 < 0 || !city.regions[city.region[c0]].scenic || !Fac.active(f, yr, city)) continue;
      const n = Math.ceil(SCENIC_RAD * 2 * SCENIC_RES), x0 = f.x - SCENIC_RAD, y0 = f.y - SCENIC_RAD;
      const inside = new Float32Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = x0 + (i + 0.5) / SCENIC_RES, y = y0 + (j + 0.5) / SCENIC_RES;
        if (U.dist(x, y, f.x, f.y) <= SCENIC_RAD && ok(x, y)) inside[j * n + i] = 1;
      }
      // 两遍可分离的方框模糊（半径 3 格）让区域边缘羽化
      const blur = function (src) {
        const tmp = new Float32Array(n * n), out = new Float32Array(n * n), R = 3, w = 2 * R + 1;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let k = -R; k <= R; k++) { const ii = i + k; if (ii >= 0 && ii < n) s += src[j * n + ii]; } tmp[j * n + i] = s / w; }
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let k = -R; k <= R; k++) { const jj = j + k; if (jj >= 0 && jj < n) s += tmp[jj * n + i]; } out[j * n + i] = s / w; }
        return out;
      };
      const soft = blur(inside);
      const cv = makeCanvas(n, n), x = cv.getContext('2d'), img = x.createImageData(n, n), d = img.data;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = j * n + i, m = soft[k] * inside[k]; if (m <= 0) continue;
        const r = U.dist(x0 + (i + 0.5) / SCENIC_RES, y0 + (j + 0.5) / SCENIC_RES, f.x, f.y) / SCENIC_RAD;
        d[k * 4] = fillC[0]; d[k * 4 + 1] = fillC[1]; d[k * 4 + 2] = fillC[2]; d[k * 4 + 3] = Math.round(m * (night ? 60 : 46) * (0.55 + 0.45 * (1 - r * r)));
      }
      x.putImageData(img, 0, 0);
      // 圆周上落在风景区内的弧段（相邻两点都在区内才连线）
      const arcs = []; let run = null;
      for (let k = 0; k <= SCENIC_ARC; k++) {
        const a = k / SCENIC_ARC * Math.PI * 2, px = f.x + Math.cos(a) * SCENIC_RAD * 0.985, py = f.y + Math.sin(a) * SCENIC_RAD * 0.985;
        if (ok(px, py)) { if (!run) { run = []; arcs.push(run); } run.push(a); } else run = null;
      }
      if (arcs.length > 1 && arcs[0][0] === 0 && arcs[arcs.length - 1][arcs[arcs.length - 1].length - 1] >= Math.PI * 2 - 1e-6) arcs[0] = arcs.pop().concat(arcs[0].map(function (a) { return a + Math.PI * 2; }));
      list.push({ f: f, cv: cv, x0: x0, y0: y0, n: n, arcs: arcs.filter(function (r) { return r.length > 1; }), ink: U.rgb(fillC, 0.95), fillC: fillC });
    }
    this._scz = { key: key, list: list };
    return list;
  };
  // 历史城区与地下保护范围（v2.6）：选址、绘线时用淡紫色标出——这里只能走地下，隧道、车站与拆迁都更贵
  Renderer.prototype.drawHeritage = function (ctx, under) {
    const city = this.game.city, H = city.heritage; if (!H) return;
    const T = CM.tools, want = under < 0.5 && ((T && (T.tool === 'station' || T.tool === 'line')) || this.layer === 'region');
    this._herA = U.clamp((this._herA || 0) + (want ? 1 : -1) * (this.dt || 0.016) / 0.25, 0, 1);
    if (this._herA <= 0.01) return;
    const W = city.W, HH = city.H, v = this.view, A = this._herA * (1 - 2 * under), self = this;
    const i0 = Math.max(0, Math.floor(v.x0)), i1 = Math.min(W - 1, Math.ceil(v.x1)), j0 = Math.max(0, Math.floor(v.y0)), j1 = Math.min(HH - 1, Math.ceil(v.y1));
    const pt = function (x, y) { return self.P(x, y, 0, {}); };
    ctx.save(); ctx.globalAlpha = A;
    for (const lv of [1, 2]) {
      ctx.beginPath();
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if (H[j * W + i] !== lv) continue;
        const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath();
      }
      ctx.fillStyle = lv === 2 ? 'rgba(124,58,150,0.2)' : 'rgba(124,58,150,0.1)'; ctx.fill();
    }
    ctx.beginPath();
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const on = H[j * W + i] > 0;
      if (i + 1 < W && on !== (H[j * W + i + 1] > 0)) { const a = pt(i + 1, j), b = pt(i + 1, j + 1); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      if (j + 1 < HH && on !== (H[(j + 1) * W + i] > 0)) { const a = pt(i, j + 1), b = pt(i + 1, j + 1); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    }
    ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(124,58,150,0.75)'; ctx.lineWidth = 1.4; ctx.stroke(); ctx.setLineDash([]);
    if (this.z >= 12) {
      const seen = new Set();
      city.regions.forEach(function (rg) {
        if (!rg.heritage || rg.scenic || seen.has(rg.id)) return; seen.add(rg.id);   // 历史城区里的风景区（如故宫、天坛）不另标“· 历史城区”
        if (rg.cx < v.x0 || rg.cx > v.x1 || rg.cy < v.y0 || rg.cy > v.y1) return;
        const p = pt(rg.cx, rg.cy), text = String(rg.name).replace(/（.*）/, '') + ' · 历史城区';
        ctx.font = TYPE.meta; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(text).width + 16;
        ctx.beginPath(); ctx.roundRect(p.x - tw / 2, p.y - 10, tw, 20, 10); ctx.fillStyle = TH.halo; ctx.fill();
        ctx.strokeStyle = 'rgba(124,58,150,0.35)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = TH.night ? '#d9c2e6' : '#5c2b73'; ctx.fillText(text, p.x, p.y + 0.5);
      });
    }
    ctx.restore();
  };
  Renderer.prototype.drawScenicZones = function (ctx, under) {
    const T = CM.tools, want = under < 0.5 && ((T && (T.tool === 'station' || T.tool === 'line')) || this.layer === 'region');
    this._sczA = U.clamp((this._sczA || 0) + (want ? 1 : -1) * (this.dt || 0.016) / 0.25, 0, 1);
    if (this._sczA <= 0.01) return;
    const list = this.scenicZones(); if (!list || !list.length) return;
    const M = this.M, z = this.z, v = this.view;
    ctx.save();
    ctx.globalAlpha = this._sczA * (1 - 2 * under);
    ctx.imageSmoothingEnabled = true;
    for (const it of list) {
      if (it.x0 > v.x1 || it.y0 > v.y1 || it.x0 + SCENIC_RAD * 2 < v.x0 || it.y0 + SCENIC_RAD * 2 < v.y0) continue;
      if (this.p3) this.v3.overlay('scz:' + it.f.id, it.cv, it.x0, it.y0, it.n / SCENIC_RES, it.n / SCENIC_RES, this._sczA * (1 - 2 * under), this._scz.key, 2);
      else {
        ctx.save();
        ctx.transform(M[0] * z, M[2] * z, M[1] * z, M[3] * z, this.ox, this.oy);
        ctx.drawImage(it.cv, it.x0, it.y0, it.n / SCENIC_RES, it.n / SCENIC_RES);
        ctx.restore();
      }
      // 圆周虚线弧：浅色衬底 + 圆头虚线，随视图投影（2D / 3D 都按地面点投影）
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const run of it.arcs) {
        ctx.beginPath();
        for (let k = 0; k < run.length; k++) { const a = run[k], p = this.P(it.f.x + Math.cos(a) * SCENIC_RAD, it.f.y + Math.sin(a) * SCENIC_RAD, 0, {}); if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
        ctx.setLineDash([]); ctx.strokeStyle = TH.halo; ctx.globalAlpha = this._sczA * (1 - 2 * under) * 0.6; ctx.lineWidth = 4; ctx.stroke();
        ctx.setLineDash([1, 6]); ctx.strokeStyle = U.rgb(it.fillC, 0.9); ctx.globalAlpha = this._sczA * (1 - 2 * under); ctx.lineWidth = 2.6; ctx.stroke();
      }
      ctx.setLineDash([]);
      if (z >= 10) {
        // 名称标签放在范围下沿（避开地标名称），浅色圆角底
        const p = this.P(it.f.x, it.f.y + SCENIC_RAD, 0, {}), text = CM.Fac.shortName(it.f) + ' · 景区站可建范围';
        ctx.font = TYPE.meta; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(text).width + 16, ty = p.y + 13;
        ctx.beginPath(); ctx.roundRect(p.x - tw / 2, ty - 10, tw, 20, 10);
        ctx.fillStyle = TH.halo; ctx.fill(); ctx.strokeStyle = U.rgb(it.fillC, 0.35); ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = it.ink; ctx.fillText(text, p.x, ty + 0.5);
      }
    }
    ctx.restore();
  };
  // ---------------- 车站简易模型（v2.1 第二轮） ----------------
  // 立体视图中按站台层画简易模型，沿站台方向、长度按车站规模：地下站为站体轮廓与两处出入口亭，地面站为站台、雨棚与站房，
  // 高架站为桥墩上的站房与地面出入口；屋面带一道线路色。设置「车站模型」可关闭；地下视图与远景不画。
  // 画在三维地图叠加层上：按屏幕空间判断只画朝向镜头的侧面
  const SM_LEN = { S: 0.28, M: 0.36, L: 0.46, XL: 0.58 }, SM_M = EX;   // 半长（格）；米 → 世界单位
  const hexRgb = function (c) { const m = /^#?([0-9a-f]{6})$/i.exec(String(c)); if (!m) return [120, 132, 150]; const v = parseInt(m[1], 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
  const mixRgb = function (a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
  const fillXY = function (ctx, q, col, n) { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); for (let i = 1; i < n; i++) ctx.lineTo(q[i].x, q[i].y); ctx.closePath(); ctx.fill(); };
  // 颜色字符串缓存（v3.1 性能）：车站模型每帧每个侧面都要换一次填充色，按整数 RGB 复用字符串，不再每面新建数组和字符串
  const rgbCache = new Map();
  const rgbStr = function (r, g, b) { r = r < 0 ? 0 : r > 255 ? 255 : r | 0; g = g < 0 ? 0 : g > 255 ? 255 : g | 0; b = b < 0 ? 0 : b > 255 ? 255 : b | 0; const k = (r << 16) | (g << 8) | b; let s = rgbCache.get(k); if (s === undefined) { if (rgbCache.size > 4096) rgbCache.clear(); s = 'rgb(' + r + ',' + g + ',' + b + ')'; rgbCache.set(k, s); } return s; };
  // 投影点的复用缓冲（每帧画数百个盒子，不再为每个顶点新建对象）
  const B3_TOP = [], B3_Q = [{}, {}, {}, {}];
  const area4 = function (q, n) { let s = 0; for (let i = 0; i < n; i++) { const a = q[i], b = q[i + 1 < n ? i + 1 : 0]; s += a.x * b.y - b.x * a.y; } return s; };
  Renderer.prototype.box3 = function (ctx, pts, h0, h1, wall, top) {
    if (ctx.rec) { ctx.rec(pts, h0, h1, wall, top); return; }   // 三维地铁实体（metro3d.js）：只记录成网格
    const n = pts.length; while (B3_TOP.length < n) B3_TOP.push({});
    for (let i = 0; i < n; i++) this.P(pts[i][0], pts[i][1], h1, B3_TOP[i]);
    const sTop = area4(B3_TOP, n), q = B3_Q;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[i + 1 < n ? i + 1 : 0];
      this.P(a[0], a[1], h0, q[0]); this.P(b[0], b[1], h0, q[1]); this.P(b[0], b[1], h1, q[2]); this.P(a[0], a[1], h1, q[3]);
      const s = area4(q, 4); if (s * sTop <= 0 || Math.abs(s) < 0.3) continue;
      const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey) || 1, f = 0.8 + 0.14 * (ey - ex) / l;
      fillXY(ctx, q, rgbStr(wall[0] * f, wall[1] * f, wall[2] * f), 4);
    }
    if (top) fillXY(ctx, B3_TOP, rgbStr(top[0], top[1], top[2]), n);
  };
  // 换乘站的站台（v2.3：不再每层只画一个）：每条线路一座站台，沿本线的站台方向、用本线颜色；
  // 同层且方向相近（±12°，含反向）的线路并排（如同站台换乘），方向不同的线路各自成一座站台。off 为横向偏移（格）
  const PLAT_GAP = { underground: 0.14, surface: 0.17, elevated: 0.21 };
  const angGap = function (a, b) { let d = Math.abs(a - b) % Math.PI; return Math.min(d, Math.PI - d); };
  Renderer.platformsOf = function (net, s, lines) {
    const MT = CM.Metro, groups = [];
    const pos = lid => {
      if (lid) return s.po?.[lid] || null;
      const p = CM.StationDesign?.platform(s,lid);
      return p ? [p.x/CFG.CELL_M,p.y/CFG.CELL_M] : null;
    };
    const pair = s.xp && s.xp.every(l => lines.includes(l)) ? s.xp : null;
    for (const lid of lines.length ? lines : [s.design ? '' : null]) {
      if (pair && pair[1] === lid) continue; // 同一组实体站台只建一次
      const t = lid ? MT.platType(s, lid) : s.type, a0 = lid ? MT.platformDir(net, s.id, lid) : (s.ax != null ? s.ax : null), a = a0 == null ? 0 : a0;   // 还没接线的车站：拖动建站定下的走向（ax，v3.9）
      const o = pos(lid), key = o ? o[0].toFixed(2) + ',' + o[1].toFixed(2) : '';   // 站台点不同的线路各自成一座站台（v4.1）
      const level=CM.StationDesign?.platform(s,lid)?.floor;
      let gr = groups.find(function (x) { return x.level === level && x.t === t && angGap(x.a, a) < 0.21 && x.key === key; });
      if (!gr) groups.push(gr = { t: t, a: a, key: key, level, lines: [] });
      gr.lines.push(lid);
    }
    const out = [];
    // 各线站台点（v4.1，st.po）：偏移拆成沿站台方向 al 与横向两部分，横向并入 off；调用处的位置都是「车站点 + 沿轴 al + 横向 off」
    groups.forEach(function (gr, gi) { const n = gr.lines.length; gr.lines.forEach(function (lid, k) { const o = pos(lid), ca = Math.cos(gr.a), sa = Math.sin(gr.a); out.push({ t: gr.t, a: gr.a, lid: lid, mate: pair && lid === pair[0] ? pair[1] : null, lane: k - (n - 1) / 2, off: (k - (n - 1) / 2) * (PLAT_GAP[gr.t] || 0.15) + (o ? -o[0] * sa + o[1] * ca : 0), al: o ? o[0] * ca + o[1] * sa : 0, lead: k === 0, first: gi === 0 && k === 0 }); }); });
    return out;
  };
  // 线路图保留各线身份。实景先折合共用站台，再给其余独立站台分配横向位置。
  Renderer.physicalPlatformsOf = function (net, s, lines, tiers) {
    const groups = lines.length > 1 && CM.Metro.coPlatformGroups(net, s.id, tiers);
    const ids = groups?.length ? lines.filter(lid => !groups.some(g => g[0] !== lid && g.includes(lid) && lines.includes(g[0]))) : lines;
    const bars = Renderer.platformsOf(net, s, ids);
    for (let i = bars.length - 1; i >= 0; i--) {
      const p = bars[i];
      if (groups?.length) p.coLines = groups.find(g => g[0] === p.lid);
      if (!s.design) continue;
      const q = CM.StationDesign?.platform(s,p.lid);
      if (q?.pf !== 'stackSide') continue;
      const floor = CM.StationDesign.platformFloors(q)[1];
      if (floor == null) continue;
      // 两层共用同一平面轴线；附属出入口、装饰、风亭只生成一份。
      p.deck = 0;
      bars.splice(i+1, 0, { ...p, deck:1, tier:floor < 0 ? -floor - 2 : floor - 1, lead:false, first:false });
    }
    return bars;
  };
  // 车站装修主题（v2.3，纯视觉）：选定风格时固定外观年代的造型（era）与配色（pal），「随年代」按建成 / 翻新年份
  const DECOR_LOOK = { heritage: { era: 'early', pal: 'early' }, modern: { era: 'current', pal: 'current' }, tech: { era: 'future', pal: 'future' }, garden: { era: 'classic', pal: 'garden' }, industrial: { era: 'classic', pal: 'industrial' } };
  // 站台层与方向（按编译后的线网缓存）；era 为站台外观年代（建成年份、「当前年份 − 40 年翻新」与玩家翻新年份中最晚者）
  // 一座车站的站台模型数据（站台方向、年代、装修）：用到时才算（v2.6：以前第一次放大到站台模型时一次算完全网，几千座车站要卡一秒多）
  // 线路车辆的车体型式（v3.6，fleet.js）：轻轨、有轨电车、胶轮车的站台另有样式；地铁类（含双层车、蒸汽列车）返回 null。按车队版本缓存
  Renderer.prototype.lineFormOf = function (lid, net) {
    const g = this.game, fl = g && g.fleet, key = fl ? fl.ver + ':' + fl.trains.length : '-';
    let c = this._lfm; if (!c || c.key !== key || c.g !== g) c = this._lfm = { key: key, g: g, map: CM.Fleet && CM.Fleet.lineForms ? CM.Fleet.lineForms(g) : new Map() };
    const fm = lid && CM.Fleet && CM.Fleet.formForLine ? CM.Fleet.formForLine(g, lid, net && net.lines[lid], c.map) : null;
    return fm && (fm.id === 'lrv' || fm.id === 'tram' || fm.id === 'apm' || fm.id === 'mono' || fm.id === 'brt' || fm.id === 'maglev') ? fm : null;
  };
  // 站台平面（v3.9）：每座站台一块沿站台方向、按站台长度的平面（白边、本线颜色，还没接线的为灰色）。缩小时是实心色条，放大后变成半透明轮廓，
  // 不挡住站台模型与街道。地下站台画在地面上（aU），地面、高架站台按 aO（放大到站台模型后淡出）。没接线、也没定走向的车站不画
  // 放大后（约 60 → 100 像素 / 格）色块渐变为按站台形式的真实平面（Metro.platLayout）：岛式为中间一条站台、两侧两条轨道，
  // 侧式为两条轨道夹在两侧站台之间，一岛两侧为三条站台；轻轨类按本线车辆的轨道中心距与较短的站台
  // 平面近景用小型平面符号，保持线路和换乘标识可读。与站台一起缓存。
  function planDecor(renderer,ctx,s,alpha){
    const plan=s.design||s.finish;
    if(!plan?.decor?.length||renderer.p3||renderer.z<210)return;
    const pal=CM.StationDesign.palette(plan),sc=renderer.z/CFG.CELL_M;
    ctx.save();
    for(const d of plan.decor){
      const x=s.x+d.x/CFG.CELL_M,y=s.y+d.y/CFG.CELL_M,p=renderer.P(x,y,0);
      ctx.save();
      ctx.translate(p.x,p.y);
      ctx.rotate((d.angle||0)+(renderer.M?Math.atan2(renderer.M[2],renderer.M[0]):0));
      ctx.scale(sc,sc);
      ctx.globalAlpha=alpha*U.clamp((renderer.z-210)/90,0,1);
      ctx.fillStyle=pal.trim;
      if(d.kind==='lamp'||d.kind==='clock'){
        ctx.beginPath();ctx.arc(0,0,1.18,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=pal.light;ctx.beginPath();ctx.arc(0,0,.85,0,Math.PI*2);ctx.fill();
      }else if(d.kind==='art'){
        ctx.fillRect(-1.6,-1.6,3.2,3.2);ctx.rotate(.74);ctx.fillStyle=pal.accent;ctx.fillRect(-1,-1,2,2);
      }else{
        ctx.fillRect(-1.95,-.88,3.9,1.76);ctx.fillStyle=d.kind==='plant'?'#52b978':d.kind==='sign'?pal.light:pal.accent;
        ctx.fillRect(-1.7,-.56,3.4,1.12);
      }
      ctx.restore();
    }
    ctx.restore();
  }
  function planTracks(ctx,s,lid,ly,half,scale){
    const q=CM.StationDesign?.platform(s,lid);
    const reserve = ly.tracks?.length > 2;
    if(!CM.RailView || (!reserve && (!q?.track || q.track==='normal')))return;
    ctx.save();
    ctx.scale(scale,scale);ctx.lineJoin='round';ctx.lineCap='round';
    const stops=[];
    ctx.beginPath();
    const draw=(a,b,x,y,stop)=>{
      ctx.moveTo(a,b);ctx.lineTo(x,y);
      if(stop)stops.push([x,y]);
    };
    if (reserve) CM.RailView.reserve(ly,half,draw);
    else CM.RailView.siding(q,ly,half,draw);
    ctx.strokeStyle=TH.night?'#263649':'#f8fafc';ctx.lineWidth=Math.max(3.1,3.1/scale);ctx.stroke();
    ctx.strokeStyle=TH.night?'#b1c4dc':'#475664';ctx.lineWidth=Math.max(1.7,1.3/scale);ctx.stroke();
    ctx.fillStyle='#dc5a47';
    for(const [x,y] of stops)ctx.fillRect(x-1.1,y-2.4,2.2,4.8);
    ctx.restore();
  }
  function stationLayout(s,p){
    return p.mate?'shared':CM.StationDesign?.track?.(s,p.lid)==='passing'?'passing':CM.Metro.platForm(s,p.lid);
  }
  function extraLayout(pf) {
    return pf === 'mixed' || pf === 'twin' || pf === 'triple' || pf === 'stackSide' || pf === 'stackIsland';
  }
  function layoutTracks(ly) {
    return ly.tracks || (ly.inner ? [-ly.tk,-ly.inner,ly.inner,ly.tk] : [-ly.tk,ly.tk]);
  }
  const PF_GRAY = [138, 147, 163];
  // 平面轮廓、三维实体和近景拾取共用同一份横断面与站台轴线。
  function stationBars(R, C, i, s, indexed = false) {
    const fl = R.game?.fleet, fv = fl?.ver || 0, n = fl?.trains?.length || 0;
    let pc = R._pfC;
    if (!pc || pc.C !== C || pc.fv !== fv || pc.n !== n) pc = R._pfC = { C, fv, n, by: new Array(C.stations.length) };
    if (pc.by[i]) return pc.by[i];
    // 缓存未命中时同一批可见站共用区段索引。三维分块构建已有索引，不能在这里提前生成其余分块。
    if (!indexed && !CM.Metro.segsAt(C.net, s.id)) return CM.Metro.withSegIndex([C.net], () => {
      if (R.view && R.metroOrder?.C === C && pc.frame !== R.frame) {
        pc.frame = R.frame;
        const v = R.view, pad = 2 + (R._paintMg || 0) / R.z;
        for (let k = 0; k < C.stations.length; k++) {
          const st = C.stations[k];
          if (pc.by[k] || st.portal || !C.stationLines[k]?.size ||
              st.x < v.x0 - pad || st.y < v.y0 - pad || st.x > v.x1 + pad || st.y > v.y1 + pad) continue;
          stationBars(R, C, k, st, true);
        }
      }
      return stationBars(R, C, i, s, true);
    });
    const bars = Renderer.physicalPlatformsOf(C.net, s, Array.from(C.stationLines[i] || []), C.tiers);
    for (const p of bars) {
      const fm = R.lineFormOf(p.lid, C.net);
      p.half = CM.Metro.platHalfOf(s, fm, p.lid);
      p.ly = CM.Metro.platLayout(stationLayout(s,p), fm?.id, fm?.tc, p.t === 'underground', CM.StationDesign?.width(s,p.lid), p.deck);
    }
    return pc.by[i] = bars;
  }
  Renderer.prototype.drawPlatFoot = function (ctx, C, i, s, aU, aO, under) {
    if (!C.stationLines[i]?.size && s.ax == null && !s.design) return;
    const list = stationBars(this, C, i, s);
    const z = this.z, hw = Math.max(0.045, 2.2 / z), solid = U.clamp((40 - z) / 16, 0.55, 1), Q = [{}, {}, {}, {}], MC = 1 / CFG.CELL_M;
    const dz = U.clamp((z - 60) / 40, 0, 1), rail = TH.night ? '#2c323d' : '#4f5664', self = this;
    ctx.save(); ctx.lineJoin = 'round';
    // 地下站台在三维视图放大后改为虚线轮廓（v4.1 玩家反馈：浅色底板、轨道和实心站台平铺在路面上，像贴在地上的贴图，很违和）：
    // 与地下线路在地面上的画法一样只作示意，标出站台的位置和长度；缩小看全城时仍是实心色条。平面视图不变
    const ghK = U.clamp((z - 18) / 6, 0, 1) * (this.tEase || 0);
    for (const p of list) {
      const half = SM_LEN[CM.Metro.platPhysicalLen(s,p.lid)] || .36;
      const a0 = p.t === 'underground' ? aU : aO; if (a0 < 0.01) continue;
      const gh = p.t === 'underground' ? ghK : 0, a = a0 * (1 - gh);
      let hh = (CFG.metro.height[p.t] || 0) + CM.Metro.tierOffset(p.t,p.tier ?? CM.Metro.platformTier(C.tiers,s,p.lid)); if (hh < 0) hh = hh * under * this.underDepth;
      const L = p.lid && C.net.lines[p.lid], col = L ? hexRgb(AX.line(L)) : PF_GRAY, ca = Math.cos(p.a), sa = Math.sin(p.a), off = p.off || 0, al = p.al || 0, cx = s.x + ca * al - sa * off, cy = s.y + sa * al + ca * off;
      const rect = function (a0, a1, s0, s1) {   // 沿站台方向 a0..a1、横向 s0..s1（格）的矩形路径
        const pts = [[a0, s0], [a1, s0], [a1, s1], [a0, s1]];
        for (let k = 0; k < 4; k++) self.P(cx + ca * pts[k][0] - sa * pts[k][1], cy + sa * pts[k][0] + ca * pts[k][1], hh, Q[k]);
        ctx.beginPath(); ctx.moveTo(Q[0].x, Q[0].y); for (let k = 1; k < 4; k++) ctx.lineTo(Q[k].x, Q[k].y); ctx.closePath();
      };
      if (gh > 0.01 && !p.deck) {   // 虚线轮廓：本线颜色，不填充
        const LY = p.ly, hl = half * (LY ? 1 - dz + dz * LY.k : 1), wd = Math.max(hw, LY ? (LY.out + 0.5) * MC : hw);
        rect(-hl, hl, -wd, wd);
        ctx.globalAlpha = a0 * gh * 0.75; ctx.strokeStyle = U.rgb(col); ctx.lineWidth = 1.6; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
      }
      if (a < 0.01) continue;
      if (dz < 1 && !p.deck) {
        rect(-half, half, -hw, hw);
        ctx.globalAlpha = a * 0.9 * (1 - dz); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke();
        ctx.globalAlpha = a * solid * (1 - dz); ctx.fillStyle = U.rgb(col); ctx.fill();
        ctx.globalAlpha = a * (1 - dz); ctx.strokeStyle = U.rgb(col); ctx.lineWidth = 2; ctx.stroke();
      }
      if (dz > 0) {
        const LY = p.ly, h2 = half * LY.k, w = Math.max(1.2 * MC, 0.6 / z);   // 轨道半宽：约 1.2 m，至少 1.2 像素宽
        ctx.globalAlpha = a * dz;
        // 站台层底板（浅色，盖住线路色带，让站台与轨道看得清）
        const ow = (LY.out + 1.5) * MC;
        if (!p.deck) { rect(-h2 * 1.12, h2 * 1.12, -ow, ow); ctx.fillStyle = TH.night ? '#262c36' : '#f5f7fa'; ctx.fill(); }
        // 轨道（深色细条，比站台略长）
        ctx.fillStyle = rail;
        if (!p.deck) for (const lateral of layoutTracks(LY)) { const t = lateral * MC; rect(-h2 * 1.12, h2 * 1.12, t - w, t + w); ctx.fill(); }
        if(!p.deck && (s.design || LY.tracks?.length > 2) && !this.p3 && z>110){
          const o=this.P(cx,cy,hh),u=this.P(cx+ca,cy+sa,hh);
          ctx.save();ctx.translate(o.x,o.y);ctx.rotate(Math.atan2(u.y-o.y,u.x-o.x));
          planTracks(ctx,s,p.lid,LY,h2/MC,z*MC);ctx.restore();
        }
        // 站台：本线颜色（还没接线的为灰色），白边
        if (p.deck) ctx.globalAlpha *= .58;
        for (const q of LY.plats) {
          rect(-h2, h2, (q[0] - q[1]) * MC, (q[0] + q[1]) * MC);
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke();
          const finish=s.design||s.finish;
          ctx.fillStyle = finish?.style?CM.StationDesign.palette(finish,L&&AX.line(L)).accent:U.rgb(col); ctx.fill();
        }
      }
    }
    ctx.restore();
  };
  Renderer.prototype.stationModelsOf = function (C, i, y) {
    const net = C.net, list = [], g = this.game, ds = g.draft ? g.draft.net.stations : null, s = C.stations[i];
    // 停运的车站（有线路但不停靠）不画；建好还没接线的车站也画出站台（v3.9 玩家建议：方便看建设成果），接线前为灰色
    const draftNew = !!(g.draft && !g.net.stations[s.id]), noLine = !(C.stationLines[i] && C.stationLines[i].size);
    if (!C.serviced[i] && !draftNew && !(noLine && (s.ax != null || s.design || s.finish))) return list;
    const src = (ds && ds[s.id]) || g.net.stations[s.id] || s, dc = src.decor || null, look = dc && DECOR_LOOK[dc.style];
    const era = look ? look.era : CM.Agents.eraOf(Math.max((s.built && s.built[0]) || y, y - 40, src.renov || 0));
    const deco = { pal: look ? look.pal : era, tc: dc && dc.color ? hexRgb(dc.color) : null, art: dc && dc.art !== 'none' ? dc.art : null, sign: (dc && dc.sign) || 'std', tod: src.tod || 0 };
    for (const p of stationBars(this, C, i, s)) {
      const L = p.lid && net.lines[p.lid];
      const tier = p.tier ?? CM.Metro.platformTier(C.tiers, s, p.lid);
      const screen = !!s.design && [p.lid,p.mate].some(lid=>{
        const platform=CM.StationDesign.platform(s,lid);
        if (platform?.pf === 'stackSide') {
          const floor = CM.StationDesign.platformFloors(platform)[p.deck || 0];
          return s.design.facilities?.some(f => f.floor === floor && CM.StationDesign.screenFits(net,platform,f,s.design));
        }
        return platform && CM.StationFlow?.hasScreen?.(net,s.design,platform);
      });
      const finish=s.design||s.finish, paint=finish?.style?CM.StationDesign.palette(finish,L&&AX.line(L)):null;
      const skin=paint?{base:hexRgb(paint.base),roof:hexRgb(paint.roof),trim:hexRgb(paint.trim),accent:hexRgb(paint.accent),light:hexRgb(paint.light)}:null;
      const fmP = this.lineFormOf(p.lid, net);   // 各层站台与本线车辆、轨道使用同一制式
      // pf 站台形式（v3.9：岛式、侧式、一岛两侧按 Metro.platLayout 摆站台）；tcM 为轨道中心距（米。以前与装修主题色 tc 同名被覆盖，轻轨类站台按 2.4 m 摆）
      const pf = stationLayout(s,p), width = CM.StationDesign?.width(s,p.lid), deck = p.deck || 0;
      const ly = p.ly;
      list.push(Object.assign({ i: i, s: s, t: p.t, a: p.a, off: p.off, al: p.al || 0, lead: p.lead, first: p.first, era: era, col: L ? hexRgb(AX.line(L)) : [120, 132, 150], lid: p.lid, tier: tier, tf: fmP ? fmP.id : null, tcM: fmP ? fmP.tc : 2.4, pf, width, deck, ly, coLines:p.coLines, screen, skin, innerCol: p.mate ? hexRgb(AX.line(net.lines[p.mate])) : L ? hexRgb(AX.line(L)) : PF_GRAY }, deco));
    }
    // 上层结构从下层两侧支承，避免在下层轨道正中生成桥墩。
    for (const m of list) if (m.t === 'elevated' && (m.pf === 'stackSide' || m.pf === 'stackIsland')) {
      const lower = list.find(o => o.t === m.t && o.pf === m.pf && o.tier < m.tier && (o.lid === m.lid || m.pf === 'stackIsland'));
      if (lower) m.supportWidth = Math.max(lower.ly.out,m.ly.out) + 1;
    }
    return list;
  };
  // 站台外观的年代配色：早期为石材 / 砖与铸铁绿出入口，战后为混凝土，现代为玻璃钢结构，未来为白色流线雨棚
  const ERA_ST = {
    early: { wall: [150, 112, 86], roof: [74, 70, 66], glass: [96, 118, 98], slab: [168, 150, 128], pier: [128, 104, 84], arch: [46, 92, 70] },
    classic: { wall: [176, 174, 168], roof: [118, 122, 126], glass: [140, 160, 176], slab: [190, 188, 182], pier: [160, 160, 156] },
    modern: { wall: null, roof: null, glass: null, slab: null, pier: null },
    current: { wall: null, roof: null, glass: null, slab: null, pier: null },
    future: { wall: [236, 240, 244], roof: [246, 248, 250], glass: [190, 222, 240], slab: [226, 230, 236], pier: [214, 220, 228], glow: true },
    garden: { wall: [176, 146, 108], roof: [72, 96, 76], glass: [132, 160, 128], slab: [184, 172, 148], pier: [136, 112, 86] },      // 园林：木构、青瓦与竹绿
    industrial: { wall: [134, 76, 58], roof: [62, 66, 72], glass: [112, 124, 132], slab: [152, 148, 142], pier: [86, 90, 96] },     // 工业风：红砖与深灰钢构
  };
  Renderer.stationFacade = (style, era = 'current') => ERA_ST[DECOR_LOOK[style]?.pal || era] || ERA_ST.current;
  // 公共艺术与标识（v2.3 装修主题）：画在本站第一座站台旁的地面上；标识风格决定导向柱牌面的颜色
  const SIGN_LOOK = { std: null, enamel: { panel: [28, 58, 124], top: [236, 232, 220] }, neon: { panel: [255, 64, 160], top: [80, 236, 255], glow: true }, minimal: { panel: [238, 240, 242], top: null } };
  Renderer.prototype.drawStationDecor = function (ctx, m, R4, len, dim, N) {
    const tc = m.tc, art = m.art, S = SIGN_LOOK[m.sign] || null;
    // 导向柱：立柱 + 牌面（标准为线路色）
    this.box3(ctx, R4(len * 0.92, 0.11, 0.008, 0.008), 0, 4.2 * SM_M, dim([92, 98, 110]), null);
    if (S && S.glow && N) { ctx.shadowColor = U.rgb(S.panel); ctx.shadowBlur = 10; }
    this.box3(ctx, R4(len * 0.92, 0.11, 0.022, 0.01), 4.2 * SM_M, 6.4 * SM_M, S && S.glow ? S.panel : dim(S ? S.panel : m.col), S && S.top ? (S.glow ? S.top : dim(S.top)) : dim(S ? S.panel : m.col));
    ctx.shadowBlur = 0;
    if (!art) return;
    const ac = tc || null, ax = -len * 0.35, ay = 0.16;
    if (art === 'sculpture') {
      this.box3(ctx, R4(ax, ay, 0.022, 0.022), 0, 1.4 * SM_M, dim([196, 192, 184]), dim([210, 206, 198]));
      this.box3(ctx, R4(ax, ay, 0.011, 0.014), 1.4 * SM_M, 7.5 * SM_M, dim(ac || [176, 132, 70]), dim(ac || [196, 150, 84]));
    } else if (art === 'mural') {
      this.box3(ctx, R4(ax, ay, 0.08, 0.006), 0, 4.6 * SM_M, dim(ac || [222, 112, 72]), dim([210, 206, 198]));
    } else if (art === 'light') {
      if (N) { ctx.shadowColor = U.rgb(ac || [120, 220, 255]); ctx.shadowBlur = 14; }
      for (const k of [-1, 0, 1]) this.box3(ctx, R4(ax + k * 0.035, ay, 0.006, 0.006), 0, (6 + 2.5 * (1 - Math.abs(k))) * SM_M, N ? (ac || [120, 220, 255]) : dim(ac || [150, 200, 230]), N ? [255, 255, 255] : null);
      ctx.shadowBlur = 0;
    } else if (art === 'memory') {
      this.box3(ctx, R4(ax, ay, 0.1, 0.009), 0, 2.6 * SM_M, dim([172, 144, 112]), dim(ac || [120, 96, 72]));
    }
  };
  // 车站商业开发（TOD）在地图上的样子：站点外加金色细环，右上角小楼标志（楼的数量 = 开发等级），任何缩放下都能看出哪里开发了
  const TOD_GOLD = '#d99a00';
  Renderer.prototype.drawTodMark = function (ctx, x, y, r, ow, lv) {
    ctx.beginPath(); ctx.arc(x, y, r + ow / 2 + 1.6, 0, Math.PI * 2); ctx.strokeStyle = TOD_GOLD; ctx.lineWidth = Math.max(1.4, r * 0.22); ctx.stroke();
    if (r < 4) return;   // 缩得很小时只留金环
    const u = U.clamp(r * 0.42, 2, 3.4), w = u * (lv + 0.9) + (lv - 1) * u * 0.25, hgt = u * 3.1, bx = x + r * 0.62, by = y - r * 0.62 - hgt;
    ctx.fillStyle = TOD_GOLD; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(bx, by, w, hgt, u * 0.5); else ctx.rect(bx, by, w, hgt); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(0.8, u * 0.28); ctx.stroke();
    ctx.fillStyle = '#fff';
    for (let k = 0; k < lv; k++) { const bh = hgt * (0.38 + 0.2 * k); ctx.fillRect(bx + u * 0.45 + k * u * 1.25, by + hgt - bh - u * 0.3, u * 0.85, bh); }
  };
  // 站旁的便利店与灯箱（3D 视图放大时）：开发了车站商业就有；商业街与站城一体的楼宇由楼宇布置生成（cellBuildings 的 _tod.cx，v3.3），
  // 位置避开道路与其他楼宇，不再画在车站旁的固定位置
  Renderer.prototype.drawStationTod = function (ctx, m, R4, len, dim, N) {
    const accent = m.tc || m.col, gold = dim([232, 180, 60]), wall = dim([222, 214, 200]);
    this.box3(ctx, R4(len * 0.25, 0.2, 0.05, 0.04), 0, 4.5 * SM_M, wall, gold);
    this.box3(ctx, R4(len * 0.25 + 0.09, 0.2, 0.01, 0.035), 0, 8 * SM_M, dim(accent), gold);
  };
  Renderer.prototype.drawStationModels = function (ctx, C, under) {
    const z = this.z, t = this.tEase;
    if (CM.Settings.get('stationModels') === false || t < 0.05 || under > 0.5 || z < 18) return;
    if (this.p3 && this.v3 && this.v3.metro && this.v3.metro.on) return;   // 三维视图由 metro3d.js 画成参与遮挡的网格（v3.2）
    const N = TH.night, y = this.game && this.game.clock ? this.game.clock.y : 2000;
    // 只画屏幕内、离镜头足够近的站台（透视下远处的模型只有几个像素），每帧最多约 90 座；数据按需计算，每帧最多补 24 座
    const e3 = this.p3, sPx = this.stPx, lzK = this.z * (this.v3 ? this.v3.dist : 1), vis = [], missing = [];
    let sm = this._smC; if (!sm || sm.C !== C || sm.y !== y) sm = this._smC = { C: C, y: y, by: new Array(C.stations.length) };
    for (let i = 0; i < C.stations.length && vis.length < 90; i++) {
      if (!sPx[i]) continue;
      const s = C.stations[i], w3 = e3 ? e3[3] * s.x + e3[11] * s.y + e3[15] : 1;
      if (w3 <= 0 || lzK / w3 < 16) continue;
      vis.push(i); if (sm.by[i] === undefined && missing.length < 24) missing.push(i);
    }
    if (missing.length) CM.Metro.withSegIndex([C.net], () => { for (const i of missing) sm.by[i] = this.stationModelsOf(C, i, y); });
    const list = []; for (const i of vis) if (sm.by[i]) for (const m of sm.by[i]) list.push(m);
    ctx.save(); ctx.globalAlpha = Math.min(1, (z - 18) / 6) * t * (1 - 2 * under);
    this.paintStationModels(ctx, list, N);
    ctx.restore();
  };
  // 站台模型（v3.2 起画布与三维共用）：ctx.rec 存在时（metro3d.js）各盒子只记录成网格，不在画布上绘制。
  // 地面站、高架站为两侧站台、中间是轨道（列车停在站台之间），上有雨棚；地下站为出入口亭与风亭
  Renderer.prototype.paintStationModels = function (ctx, list, N) {
    const glass0 = N ? [64, 92, 126] : [126, 168, 210], roof0 = N ? [96, 104, 118] : [232, 236, 242], slab0 = N ? [86, 92, 104] : [200, 205, 212], pier0 = N ? [92, 98, 110] : [178, 184, 194];
    const eh0 = CFG.metro.height.elevated, dim = function (c) { return N ? [c[0] * 0.55, c[1] * 0.58, c[2] * 0.64] : c; };
    for (const m of list) {
      const s = m.s;
      const E = m.skin && !DECOR_LOOK[s.decor?.style] ? { wall:m.skin.base,roof:m.skin.roof,slab:m.skin.base,pier:m.skin.trim,arch:m.skin.trim } : ERA_ST[m.pal] || ERA_ST[m.era] || ERA_ST.current, glass = E.glass ? dim(E.glass) : glass0, roof = E.roof ? dim(E.roof) : roof0, slab = E.slab ? dim(E.slab) : slab0, pier = E.pier ? dim(E.pier) : pier0, wall = E.wall ? dim(E.wall) : glass;
      const len = SM_LEN[CM.Metro.platPhysicalLen(s,m.lid)] || 0.36, ca = Math.cos(m.a), sa = Math.sin(m.a), off = m.off || 0, al = m.al || 0;
      // 以站台方向为轴的矩形：沿轴 along ± hl，横向 side ± hw（换乘站的并排站台整体横移 off；站台点离开车站点时沿轴再移 al，v4.1）
      const R4 = function (along, side, hl, hw) { side += off; along += al; const cx = s.x + ca * along - sa * side, cy = s.y + sa * along + ca * side; return [[cx - ca * hl + sa * hw, cy - sa * hl - ca * hw], [cx + ca * hl + sa * hw, cy + sa * hl - ca * hw], [cx + ca * hl - sa * hw, cy + sa * hl + ca * hw], [cx - ca * hl - sa * hw, cy - sa * hl + ca * hw]]; };
      const bc = m.tc || m.skin?.accent || m.col, band = E.glow ? bc : mixRgb(roof, bc, m.tc ? 0.9 : 0.75);   // 屋面色带：主题色优先，否则线路色
      const roofT = E.glow ? band : mixRgb(roof, bc, 0.16);   // 雨棚顶面（v3.2）：浅色略带线路色，线路色留在檐口，不再整块涂满
      if (m.first && (m.art || m.sign !== 'std' || m.tc)) this.drawStationDecor(ctx, m, R4, len, dim, N);
      if (m.first && m.tod) this.drawStationTod(ctx, m, R4, len, dim, N);
      if (E.glow && N) { ctx.shadowColor = U.rgb(m.col); ctx.shadowBlur = 8; }
      if (s.design ? m.first : m.t === 'underground') {
        // 出入口亭（v3.4）：位置避开道路与铁路（stationEntrances），与地下通道、进出站的行人一致
        const eNet = this.drawnC ? this.drawnC.net : this.game.net, ents = m.lead && this.stationEntrances ? this.stationEntrances(eNet, s, this.drawnC && this.drawnC.stationLines[m.i] ? Array.from(this.drawnC.stationLines[m.i]) : CM.Metro.stationLines(eNet, s.id)) : [];
        const RE = function (q, hl, hw) { const c2 = Math.cos(q.a), s2 = Math.sin(q.a); return [[q.x - c2 * hl + s2 * hw, q.y - s2 * hl - c2 * hw], [q.x + c2 * hl + s2 * hw, q.y + s2 * hl - c2 * hw], [q.x + c2 * hl - s2 * hw, q.y + s2 * hl + c2 * hw], [q.x - c2 * hl - s2 * hw, q.y - s2 * hl + c2 * hw]]; };
        if (m.lead) for (const q of ents) {
          if (!s.design && Math.abs(q.a - m.a) > 1e-6) continue;   // 只画这座站台自己的两处出入口
          if (m.era === 'early') {
            // 早期地铁口：铸铁绿栏杆与拱形门楣
            this.box3(ctx, RE(q, 0.036, 0.024), 0, 1.6 * SM_M, dim(E.arch), null);
            this.box3(ctx, RE(q, 0.006, 0.024), 0, 5.2 * SM_M, dim(E.arch), null);
            this.box3(ctx, RE(q, 0.04, 0.008), 4.6 * SM_M, 5.4 * SM_M, dim(E.arch), band);
          } else {
            this.box3(ctx, RE(q, 0.036, 0.024), 0, 4.5 * SM_M, glass, null);
            this.box3(ctx, RE(q, m.era === 'future' ? 0.05 : 0.043, 0.031), 4.5 * SM_M, 5.3 * SM_M, roof, band);
          }
        }
      }
      if (m.t === 'underground') {
        // 地下站体轮廓（虚线，本线颜色；只在画布上）、两处出入口亭与两端风亭（并排站台只画第一座的）
        if (!ctx.rec) {
          const o = R4(0, 0, len, 0.055).map(function (p) { return this.P(p[0], p[1], 0, {}); }, this);
          ctx.setLineDash([3, 3]); ctx.strokeStyle = U.rgb(m.col, 0.6); ctx.lineWidth = 1.2;
          ctx.beginPath(); o.forEach(function (p, k) { if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
        }
        if (m.lead) for (const e of [[-0.96, -1], [0.96, 1]]) {
          this.box3(ctx, R4(len * e[0], 0.07 * e[1], 0.016, 0.011), 0, 3.4 * SM_M, dim(m.era === 'early' ? [150, 132, 112] : [176, 184, 178]), dim([92, 100, 106]));   // 风亭（顶面为格栅）
        }
      } else if (m.tf) {
        this.paintLightStation(ctx, m, R4, len, { glass: glass, roof: roof, slab: slab, pier: pier, wall: wall, band: band, roofT: roofT }, dim);   // 轻轨、有轨电车、胶轮车的站台（v3.6）
      } else if (m.t === 'surface') {
        // 站台按站台形式（v3.9，Metro.platLayout）：侧式为两侧站台、中间轨道；岛式为中间一座站台、轨道在两侧；一岛两侧为三座站台。雨棚柱立在各站台中线（侧式略靠外）
        const LY = m.ly, MC = 1 / CFG.CELL_M;
        if (m.lead && !s.design) this.box3(ctx, R4(len * -0.55, Math.max(0.12, (LY.out + 6) * MC), 0.05, 0.035), 0, 8 * SM_M, wall, roof);   // 站房（早期为砖石）
        for (const q of LY.plats) {
          const c = q[0] * MC, cl = (q[0] + Math.sign(q[0])) * MC;
          this.box3(ctx, R4(0, c, len, q[1] * MC), 0, 1.1 * SM_M, slab, slab);
          for (const k of [-0.6, -0.2, 0.2, 0.6]) this.box3(ctx, R4(len * k, cl, 0.004, 0.004), 1.1 * SM_M, 7 * SM_M, pier, pier);
        }
        if (LY.inner || LY.tracks) for (const [x, hw] of LY.plats) this.box3(ctx, R4(0, x * MC, len * .72, hw * .75 * MC), 7 * SM_M, 7.8 * SM_M, band, roofT);
        else this.box3(ctx, R4(0, 0, len * 0.82, Math.max(m.era === 'future' ? 0.05 : 0.046, (LY.out + 1) * MC)), 7 * SM_M, 7.8 * SM_M, band, roofT);    // 雨棚（檐口为线路色）
      } else {
        const old = m.era === 'early' || m.era === 'classic', eh = eh0 + CM.Metro.tierOffset('elevated', m.tier || 0);   // 相交的高架线上下错开（v3.4）
        const LY = m.ly, MC = 1 / CFG.CELL_M, isl = m.pf === 'island' || m.pf === 'stackIsland' || m.pf === 'triple' || !!LY.inner;
        for (const k of [-0.7, -0.25, 0.25, 0.7]) {
          if (m.supportWidth) {
            for (const side of [-1,1]) this.box3(ctx, R4(len*k,side*m.supportWidth*MC,.008,.72*MC), 0, eh-2.3*SM_M, pier,pier);
            this.box3(ctx, R4(len*k,0,.009,(m.supportWidth+.72)*MC),eh-2.3*SM_M,eh-1.4*SM_M,pier,slab);
          } else this.box3(ctx, R4(len * k, 0, m.era === 'early' ? 0.03 : 0.012, Math.max(0.036, LY.out * 0.62 * MC)), 0, eh - 2.3 * SM_M, pier, pier);
        }
        // 上层站台（换乘站后修的高架线）与下层共用桥下的站厅和地面出入口，楼梯从下层站台旁升上去
        if (m.lead && !m.tier && !s.design) for (const e of [[-0.5, 1], [0.5, -1]]) this.box3(ctx, R4(len * e[0], Math.max(0.125, (LY.out + 17) * MC) * e[1], 0.045, 0.03), 0, eh + 6 * SM_M, wall, roof);   // 两侧地面出入口与楼梯塔
        if (!m.tier && !s.design) this.box3(ctx, R4(0, 0, len * 0.5, 0.075), 3.4 * SM_M, eh - 2.4 * SM_M, old ? wall : glass, slab);   // 桥下站厅
        else if (!s.design) this.box3(ctx, R4(0, 0.06, 0.03, 0.014), eh0 - 1.4 * SM_M, eh + 1.1 * SM_M, old ? wall : glass, slab);   // 自定义车站按设计图生成楼梯
        // 站台按站台形式（v3.9）：岛式的轨道在站台外侧，挡墙 / 玻璃立在桥面外缘（轨道外侧）；侧式、一岛两侧立在侧站台外缘
        for (const q of LY.plats) {
          const c = q[0] * MC, cl = (q[0] + Math.sign(q[0])) * MC;
          this.box3(ctx, R4(0, c, len, q[1] * MC), eh - 1.4 * SM_M, eh + 1.1 * SM_M, slab, slab);
          for (const k of [-0.6, -0.2, 0.2, 0.6]) this.box3(ctx, R4(len * k, cl, 0.004, 0.004), eh + 1.1 * SM_M, eh + 8 * SM_M, pier, pier);
        }
        for (const sd of [-1, 1]) this.box3(ctx, R4(0, (LY.out + 0.4) * MC * sd, len * 0.96, 0.0015), isl ? eh : eh + 1.1 * SM_M, eh + 3 * SM_M, old ? wall : glass, old ? wall : glass);   // 外侧挡墙 / 玻璃
        if (LY.inner || LY.tracks) for (const [x, hw] of LY.plats) this.box3(ctx, R4(0, x * MC, len * .72, hw * .75 * MC), eh + 8 * SM_M, eh + 9 * SM_M, band, roofT);
        else this.box3(ctx, R4(0, 0, len * 1.02, Math.max(0.052, (LY.out + 2.5) * MC)), eh + 8 * SM_M, eh + 9 * SM_M, band, roofT);   // 雨棚屋面（檐口为线路色）
      }
      ctx.shadowBlur = 0;
    }
  };
  // 轻轨、有轨电车与胶轮车的站台（v3.6，按线路车辆的型式 m.tf）：站台横向位置按本制式的轨道中心距（m.tc）与车宽，列车停在两侧站台之间。
  // tram 有轨电车站：约 0.3 m 高的矮站台、站台中段的玻璃候车亭与站牌柱，不设站房；
  // lrv 轻轨站：约 0.9 m 高的站台、外侧栏杆、只盖中段的雨棚；高架站另有一侧的楼梯塔；
  // apm 胶轮车站：较短的站台、靠轨道一侧的全高玻璃屏蔽门、外侧玻璃幕墙与整片白色屋面（全封闭）；
  // mono 跨座式单轨站（v3.8）：站台面与车厢地板齐平（轨道梁顶面以上约 0.9 m），靠轨道一侧半高的站台门，外侧栏杆与通长雨棚
  const LS = { brt: { k: .31, pw: 3.2, ph: .72, hv: 1.28 }, maglev: { k: .87, pw: 5.8, ph: .88, hv: 1.65 }, tram: { k: 0.6, pw: 3.2, ph: 0.3, hv: 1.28 }, lrv: { k: 0.75, pw: 4, ph: 0.9, hv: 1.33 }, apm: { k: 0.45, pw: 4.4, ph: 0.9, hv: 1.4 }, mono: { k: 0.6, pw: 4.2, ph: 0.9, hv: 1.5 } };
  Renderer.prototype.paintLightStation = function (ctx, m, R4, len, c, dim) {
    // 站台按站台形式（v3.9，Metro.platLayout）：侧式为两侧站台；岛式为中间一座站台，候车亭、立柱与雨棚在站台中线，栏杆只设在侧站台外缘
    const tf = m.tf, S = LS[tf] || LS.lrv, MC = 1 / CFG.CELL_M, LY = m.ly, L2 = len * LY.k, W = LY.out * MC;
    const el = m.t === 'elevated', eh = el ? CFG.metro.height.elevated + CM.Metro.tierOffset('elevated', m.tier || 0) : 0, ph = eh + S.ph * SM_M;
    if (el) {
      // 高架：细柱托起的站台层（胶轮车为独柱）、一侧的楼梯塔
      for (const k of tf === 'apm' ? [-0.5, 0.5] : [-0.6, 0, 0.6]) {
        if (m.supportWidth) for (const side of [-1,1]) this.box3(ctx, R4(L2*k,side*m.supportWidth*MC,.007,1.1*MC),0,eh-1.4*SM_M,c.pier,c.pier);
        else this.box3(ctx, R4(L2 * k, 0, 0.01, tf === 'apm' ? 0.01 : W * 0.55), 0, eh - 1.4 * SM_M, c.pier, c.pier);
      }
      this.box3(ctx, R4(0, 0, L2, W), eh - 1.4 * SM_M, eh - 0.2 * SM_M, c.slab, c.slab);
      if (m.lead && !m.tier) this.box3(ctx, R4(-L2 * 0.62, W + 0.03, 0.03, 0.022), 0, ph + 3.4 * SM_M, tf === 'apm' ? c.glass : c.wall, c.roof);
    }
    const warn = dim([226, 196, 92]);
    for (const q of LY.plats) {
      const pc = q[0] * MC, hw = q[1] * MC, isl = Math.abs(q[0]) < LY.tk, sd = q[0] < 0 ? -1 : 1, at = function (f) { return isl ? pc : pc + sd * hw * f; };
      const edges = isl ? [[pc - hw, 1], [pc + hw, -1]] : [[pc - sd * hw, sd]];   // 临轨边缘 [位置, 指向站台内侧]
      this.box3(ctx, R4(0, pc, L2, hw), el ? eh - 0.2 * SM_M : 0, ph, c.slab, c.slab);   // 站台
      for (const e of edges) this.box3(ctx, R4(0, e[0] + e[1] * 0.25 * MC, L2, 0.25 * MC), ph, ph + 0.03 * SM_M, warn, warn);   // 站台边缘的警示带
      if (tf === 'apm') {
        for (const e of edges) this.box3(ctx, R4(0, e[0] + e[1] * 0.08 * MC, L2, 0.06 * MC), ph, ph + 2.6 * SM_M, c.glass, c.glass);   // 全高屏蔽门
        if (!isl) this.box3(ctx, R4(0, pc + sd * hw, L2, 0.06 * MC), ph, ph + 3.6 * SM_M, c.glass, c.glass);   // 外侧玻璃幕墙
      } else if (tf === 'tram' || tf === 'brt') {
        this.box3(ctx, R4(0, at(0.7), L2 * 0.3, 0.08 * MC), ph, ph + 2.4 * SM_M, c.glass, c.glass);   // 候车亭背板
        for (const k of [-0.28, 0.28]) this.box3(ctx, R4(L2 * k, at(-0.4), 0.1 * MC, 0.1 * MC), ph, ph + 2.4 * SM_M, c.pier, c.pier);
        this.box3(ctx, R4(0, pc, L2 * 0.32, hw * 0.95), ph + 2.4 * SM_M, ph + 2.6 * SM_M, c.band, c.roofT);   // 候车亭顶
        this.box3(ctx, R4(L2 * 0.82 * sd, pc, 0.14 * MC, 0.14 * MC), ph, ph + 3.2 * SM_M, dim(m.col), dim(m.col));   // 站牌柱
      } else if (tf === 'mono' || tf === 'maglev') {
        for (const e of edges) this.box3(ctx, R4(0, e[0] + e[1] * 0.08 * MC, L2, 0.05 * MC), ph, ph + 1.5 * SM_M, c.glass, dim(m.col));   // 半高站台门（顶边为线路色）
        if (!isl) this.box3(ctx, R4(0, pc + sd * hw, L2 * 0.98, 0.04 * MC), ph, ph + 1.1 * SM_M, c.pier, c.pier);   // 外侧栏杆
        for (const k of [-0.42, 0, 0.42]) this.box3(ctx, R4(L2 * k, at(0.7), 0.1 * MC, 0.1 * MC), ph, ph + 3.4 * SM_M, c.pier, c.pier);
        this.box3(ctx, R4(0, at(-0.2), L2 * 0.96, hw * 1.15), ph + 3.4 * SM_M, ph + 3.7 * SM_M, c.band, c.roofT);   // 通长雨棚
      } else {
        if (!isl) this.box3(ctx, R4(0, pc + sd * hw, L2 * 0.98, 0.04 * MC), ph, ph + 1.1 * SM_M, c.pier, c.pier);   // 外侧栏杆
        for (const k of [-0.42, -0.14, 0.14, 0.42]) this.box3(ctx, R4(L2 * k, at(0.6), 0.1 * MC, 0.1 * MC), ph, ph + 3 * SM_M, c.pier, c.pier);
        this.box3(ctx, R4(0, at(-0.1), L2 * 0.5, hw * 1.05), ph + 3 * SM_M, ph + 3.3 * SM_M, c.band, c.roofT);   // 只盖中段的雨棚
      }
    }
    if (tf === 'apm') {
      for (const sd of [-1, 1]) if (!LY.plats.some(q => q[0] * sd > LY.tk)) this.box3(ctx, R4(0, W * sd, L2, 0.06 * MC), ph, ph + 3.6 * SM_M, c.glass, c.glass);   // 岛式：玻璃幕墙在轨道外侧
      this.box3(ctx, R4(0, 0, L2 * 1.02, W + 0.3 * MC), ph + 3.6 * SM_M, ph + 4.1 * SM_M, c.band, dim([240, 243, 246]));   // 整片白色屋面（檐口为线路色）
    }
  };
  // ---------------- 地面 / 高架地铁占用的建筑子地块与拆迁预览（v2.1 第二轮） ----------------
  // 每格建筑布置在 4×4 子地块上（cellBuildings）。建成的地面轨道、高架桥与地面 / 高架车站经过的子地块记为占用，
  // 占用子地块上的房屋不再画出（拆迁后房屋消失，2D 与 3D 一致）。有草案时，草案新增或改动的地面 / 高架部分
  // 将占用的子地块上现有的房屋画成淡红色待拆建筑（半透明体块、描边与「×」），只标房屋
  const MT_HALF = { surface: 0.11, elevated: 0.07 }, ST_LEN = { S: 0.3, M: 0.4, L: 0.5, XL: 0.62 }, ST_HALF = 0.09, MT_STEP = 0.06;
  // net 中地面 / 高架的轨道与车站占用的子地块：Map(格 → 16 位掩码)。only(id, kind) 返回 false 的对象跳过
  Renderer.prototype.metroMaskOf = function (net, only) {
    const city = this.game.city, MT = CM.Metro, W = city.W, H = city.H, mask = new Map();
    const mark = function (x, y, r) {
      const u0 = Math.floor((x - r) * 4), u1 = Math.floor((x + r) * 4), v0 = Math.floor((y - r) * 4), v1 = Math.floor((y + r) * 4);
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
        const qx = U.clamp(x, u / 4, (u + 1) / 4), qy = U.clamp(y, v / 4, (v + 1) / 4);
        if ((qx - x) * (qx - x) + (qy - y) * (qy - y) > r * r) continue;
        const i = u >> 2, j = v >> 2; if (i < 0 || j < 0 || i >= W || j >= H) continue;
        const c = j * W + i; mask.set(c, (mask.get(c) || 0) | (1 << ((v & 3) * 4 + (u & 3))));
      }
    };
    // 全网批量查询：共用区段索引；全地下的车站不占地面，不必查站台方向（v2.6：以前几千座车站每次改网要卡半秒）
    MT.withSegIndex([net], function () {
      for (const id in net.segments) {
        const sg = net.segments[id], r = MT_HALF[sg.type];
        if (!r || (only && !only(id, 'seg'))) continue;
        const pts = MT.segGeom(net, sg, city).pts;
        for (let k = 1; k < pts.length; k++) {
          const a = pts[k - 1], b = pts[k], L = U.dist(a[0], a[1], b[0], b[1]), n = Math.max(1, Math.ceil(L / MT_STEP));
          for (let q = 0; q <= n; q++) mark(a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n, r);
        }
      }
      for (const id in net.stations) {
        const st = net.stations[id];
        if ((st.type === 'underground' && !st.lv) || st.v) continue;   // 虚拟节点没有站台
        if (only && !only(id, 'st')) continue;
        // 换乘站每条线路的地面 / 高架站台都占地（v2.3，与车站模型的站台一致）
        for (const p of Renderer.physicalPlatformsOf(net, st, MT.stationLines(net, id))) {
          if (p.t === 'underground') continue;
          const a = p.a, ca = Math.cos(a), sa = Math.sin(a), len = ST_LEN[CM.Metro.platPhysicalLen(st,p.lid)] || 0.4, n = Math.ceil(len * 2 / MT_STEP);
          for (let q = 0; q <= n; q++) { const s = -len + 2 * len * q / n + (p.al || 0); mark(st.x + ca * s - sa * p.off, st.y + sa * s + ca * p.off, ST_HALF); }
        }
      }
    });
    return mask;
  };
  // 建筑体块覆盖的子地块位
  function boxBits(b) {
    // 转动过的楼（v3.2）按四个角的外接框计
    let x0 = b[0], y0 = b[1], x1 = b[2], y1 = b[3];
    if (b[6]) { x0 = y0 = 1e9; x1 = y1 = -1e9; for (const q of bldCorners(b, 0, 0)) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); } }
    let m = 0;
    for (let v = Math.max(0, Math.floor(y0 * 4)); v <= Math.min(3, Math.floor((y1 - 1e-6) * 4)); v++) for (let u = Math.max(0, Math.floor(x0 * 4)); u <= Math.min(3, Math.floor((x1 - 1e-6) * 4)); u++) m |= 1 << (v * 4 + u);
    return m;
  }
  // 正式线网的占用掩码：线网或城市变化时重算，变化的格标为过期，建筑分块随之重绘
  Renderer.prototype.syncMetroMask = function () {
    const g = this.game; if (!g || !g.net) { this._mt = null; return; }
    const key = g.netVersion + ':' + (g.city.uid || 0) + ':' + (g.city.terrainVer || 0);
    if (this._mt && this._mt.key === key) return;
    const old = this._mt ? this._mt.mask : new Map(), mask = this.metroMaskOf(g.net), dirty = g.city.dirty;
    mask.forEach(function (m, c) { if (old.get(c) !== m) dirty.add(c); });
    old.forEach(function (m, c) { if (!mask.has(c)) dirty.add(c); });
    this._mt = { key: key, mask: mask };
  };
  // ---------------- 城市施工与站城一体 ----------------
  // 站城一体开发（车站商业第三级）在车站旁建一组裙楼加塔楼，站内商业街（第二级）建一排沿街商铺；位置避开道路、支路、铁路、水面与地面车站（todSpot）。
  // 进度随月结刷新。只标记变化的街区，后台地面块线程同步同一份进度。
  const TOD_ERA = { res: [21, 75, 150], mix: [25, 90, 170], com: [48, 180, 380] };
  Renderer.prototype.todCap = function (c, y) {
    const city = this.game.city, L = city.lu[c], e = y < 1995 ? 0 : (y < 2005 ? 1 : 2);
    let cap = L === LU.RES ? TOD_ERA.res[e] : L === LU.MIX ? TOD_ERA.mix[e] : L === LU.COM ? TOD_ERA.com[e] : L === LU.INST ? 45 : 0;
    const rg = city.regions[city.region[c]], mh = (rg && rg.maxHeight) || D.maxHeight;
    if (mh) cap = Math.min(cap, U.interp(mh, y));
    return cap;
  };
  // 能否在 (i, j) 格里放下矩形 R：整栋在格内、离道路铁路至少退界 sb、不压水面
  function bFits(city, segs, R, i, j, sb) {
    const q = bCorners(R);
    for (const p of q) if (p[0] < i + BLD_EDGE || p[0] > i + 1 - BLD_EDGE || p[1] < j + BLD_EDGE || p[1] > j + 1 - BLD_EDGE) return false;
    if (city.waterAt(R.cx, R.cy) > 0 || (segs.some(s=>s.water) && CM.Buildings.inWater(R.cx,R.cy))) return false;
    for (const p of q) if (city.waterAt(R.cx + (p[0] - R.cx) * 0.8, R.cy + (p[1] - R.cy) * 0.8) > 0) return false;
    for (const s of segs) {
      const need = s.hw + (s.st ? sb : sb + 0.012);
      const t = U.clamp((R.cx - s.ax) * s.ux + (R.cy - s.ay) * s.uy, 0, s.L), px = s.ax + s.ux * t - R.cx, py = s.ay + s.uy * t - R.cy;
      if (Math.hypot(px, py) - R.r >= need) continue;
      if (bRectSeg(R, s) < need) return false;
    }
    return true;
  }
  // 站城一体 / 商业街的位置：沿车站方向在两侧由近到远、由大到小试，取第一个放得下的
  Renderer.prototype.todSpot = function (s, id, lv, hub, fb, y) {
    const g = this.game, city = g.city, net = g.net, W = city.W, H = city.H, MT = CM.Metro;
    const pl = Renderer.physicalPlatformsOf(net, s, MT.stationLines(net, id)), a = pl.length ? pl[0].a : 0, ca = Math.cos(a), sa = Math.sin(a), mt = this._mt ? this._mt.mask : null;
    const sizes = lv >= 3 ? [[0.17, 0.085], [0.14, 0.074], [0.115, 0.064]] : [[0.1, 0.034], [0.075, 0.03]];
    const offs = lv >= 3 ? [0.2, -0.2, 0.28, -0.28, 0.36, -0.36] : [0.12, -0.12, 0.18, -0.18, 0.26, -0.26];
    const along = [0, 0.12, -0.12, 0.24, -0.24];
    const segCache = new Map();
    for (const sz of sizes) for (const n of offs) for (const t of along) {
      const px = s.x + ca * t - sa * n, py = s.y + sa * t + ca * n, i = Math.floor(px), j = Math.floor(py);
      if (i < 0 || j < 0 || i >= W || j >= H) continue;
      const c = j * W + i, L = city.lu[c];
      if (L !== LU.RES && L !== LU.MIX && L !== LU.COM && L !== LU.INST) continue;
      if (!city.street[c] || !(city.bh[c] > 0) || city.landFrac[c] * (1 - city.taken[c]) < 0.15 || (city.heritage && city.heritage[c])) continue;
      if (this.isLmCenter(c) || (this._facm && this._facm.city === city && this._facm.cells.has(c))) continue;
      let segs = segCache.get(c); if (!segs) { segs = this.bldSegs(city, i, j); segCache.set(c, segs); }
      const R = bRect(px, py, sz[0], sz[1], a);
      if (!bFits(city, segs, R, i, j, 0.008)) continue;
      if (mt) { const bits = mt.get(c); if (bits && (boxBits([px - i - sz[0], py - j - sz[1], px - i + sz[0], py - j + sz[1], 0, 0, a]) & bits)) continue; }
      const cap = Math.max(24, this.todCap(c, y)), tall = Math.min(cap * 1.05, (60 + 30 * Math.min(3, hub - 1) + 22 * fb) * (y < 1975 ? 0.55 : 1));
      const towers = lv >= 3 ? (hub >= 2 || fb >= 2 ? [tall, tall * 0.78, tall * 0.6] : [tall, tall * 0.72]) : [];
      const pod = lv >= 3 ? Math.min(24, Math.max(12, cap * 0.5)) : (hub > 1 ? 13 : 10);
      return { c: c, lv: lv, spot: [px, py, sz[0], sz[1], a], towers: towers, pod: pod, key: lv + ':' + px.toFixed(3) + ',' + py.toFixed(3) + ':' + towers.map(Math.round).join(',') + ':' + Math.round(pod) };
    }
    return null;
  };
  // 地下车站出入口亭的位置（v3.4）：先按站台方向放在两端、两侧各一处，压到道路、铁路或水面时向外（离开站台轴线）再沿站台方向挪，
  // 直到不压路为止；地面的出入口亭、地下站通往地面的通道、进出站的行人与楼宇布置共用同一组位置。按车站位置与道路版本缓存
  const ENT_LEN = { S: 0.28, M: 0.36, L: 0.46, XL: 0.58 }, ENT_HL = 0.036, ENT_HW = 0.024;
  Renderer.prototype.stationEntrances = function (net, s, lines) {
    const city = this.game && this.game.city; if (!city || !s) return [];
    if (s.design?.exits?.length) return s.design.exits.map(e => ({x:s.x+e.x/CFG.CELL_M, y:s.y+e.y/CFG.CELL_M, a:e.angle || 0, hl:ENT_HL, hw:ENT_HW}));
    const key = s.id + '|' + s.x.toFixed(4) + ',' + s.y.toFixed(4) + '|' + CM.Metro.platKey(s) + '|' + (city.roadVersion || 0) + '|' + lines.join(',') + '|' + JSON.stringify([s.po,s.pd,s.ax,s.lv]);
    const C = this._entC && this._entC.city === city ? this._entC : (this._entC = { city: city, m: new Map() });
    let out = C.m.get(key); if (out) return out;
    out = [];
    for (const p of Renderer.physicalPlatformsOf(net, s, lines)) {
      if (!p.lead || p.t !== 'underground') continue;
      const len = ENT_LEN[CM.Metro.platPhysicalLen(s,p.lid)] || 0.36, ca = Math.cos(p.a), sa = Math.sin(p.a), off = p.off || 0;
      for (const e of [[-0.72, 1], [0.72, -1]]) {
        let best = null;
        for (const sd of [0.085, 0.11, 0.135, 0.16, 0.19]) {
          for (const sh of [0, 0.07, -0.07, 0.14, -0.14]) {
            const al = (p.al || 0) + len * e[0] + sh, side = sd * e[1] + off, x = s.x + ca * al - sa * side, y = s.y + sa * al + ca * side, i = Math.floor(x), j = Math.floor(y);
            if (i < 0 || j < 0 || i >= city.W || j >= city.H) continue;
            const R = bRect(x, y, ENT_HL, ENT_HW, p.a), segs = this.bldSegs(city, i, j);
            let ok = !(city.waterAt(x, y) > 0);
            if (ok) for (const q of out) if (bRectsHit(R, bRect(q.x, q.y, q.hl, q.hw, q.a), 0.012)) { ok = false; break; }   // 换乘站各线的出入口亭不挤在一起（v3.4）
            if (ok) for (const sg of segs) if (bRectSeg(R, sg) < sg.hw + 0.004) { ok = false; break; }
            if (ok) { best = { x: x, y: y, a: p.a, hl: ENT_HL, hw: ENT_HW, al: al - (p.al || 0), side: side }; break; }
          }
          if (best) break;
        }
        if (!best) { const al = len * e[0] + (p.al || 0), side = 0.085 * e[1] + off; best = { x: s.x + ca * al - sa * side, y: s.y + sa * al + ca * side, a: p.a, hl: ENT_HL, hw: ENT_HW, al: al - (p.al || 0), side: side }; }
        out.push(best);
      }
    }
    if (C.m.size > 6000) C.m.clear();
    C.m.set(key, out);
    return out;
  };
  Renderer.prototype.syncTod = function () {
    const g = this.game; if (!g || !g.net || !g.city || !g.compiled || !g.ym) { this._tod = null; return; }
    const now = performance.now(), last = this._tod;
    if (last && now - this._todT < 700 && last.city === g.city && last.month === g.ym() &&
        last.version === g.city.version && last.netVersion === g.netVersion && last.lockVer === g.city.lockVer) return;
    this._todT = now;
    const city = g.city, net = g.net, C = g.compiled, m = g.model, ym = g.ym(), y = g.clock.y, MT = CM.Metro;
    const sd = m && !m.dailyStale ? (m.stDailyWk || m.stDaily) : null, list = [];
    let hsh = (g.netVersion * 31 + (city.uid || 0) * 7 + ym * 131 + (city.terrainVer || 0) * 17 + (city.roadVersion || 0) * 13 + (this._mt ? 1 : 0)) | 0;
    for (const id in net.stations) {
      const s = net.stations[id]; if (s.v || !s.built) continue;
      const k = C.sIndex ? C.sIndex.get(id) : undefined; if (k === undefined || !C.serviced[k]) continue;
      const flow = sd && k < sd.inn.length ? sd.inn[k] + sd.out[k] + sd.xfer[k] : 0, fb = flow < 8000 ? 0 : flow < 25000 ? 1 : flow < 60000 ? 2 : 3;
      list.push({ s: s, id: id, fb: fb });
      hsh = Math.imul(hsh ^ ((s.tod || 0) * 4 + fb + 1), 16777619);
    }
    if (last && last.sig === hsh && last.city === city && last.version === city.version && last.month === ym && last.netVersion === g.netVersion && last.lockVer === city.lockVer) return;
    const W = city.W, H = city.H, works = new Map(), cx = new Map(), cranes = [], ent = new Map();
    // 地下车站的出入口亭：楼宇布置时当作障碍，不在亭子上盖楼
    const MT2 = CM.Metro;
    for (const id in net.stations) {
      const s = net.stations[id]; if (s.v || (!s.design && s.type !== 'underground')) continue;
      for (const e of this.stationEntrances(net, s, MT2.stationLines(net, id))) { const c = Math.floor(e.y) * W + Math.floor(e.x); if (c < 0 || c >= W * H) continue; let l = ent.get(c); if (!l) ent.set(c, l = []); l.push([e.x, e.y, e.hl + 0.01, e.hw + 0.01, e.a]); }
    }
    for (const it of list) {
      const s = it.s, lv = s.tod || 0;
      if (lv < 2) continue;
      const sp = this.todSpot(s, it.id, lv, MT.stationLines(net, it.id).length, it.fb, y);
      if (sp) cx.set(sp.c, sp);
    }
    // 工地进度来自模拟。只更新真正动工的普通地块，不为车站年龄额外乘高度系数。
    if (city.nativePhase == null && city.sites?.size) for (const [c, site] of CM.Urban?.sites?.(g) || []) {
      if (site.planned || !(site.progress >= 0 && site.progress < 1) || !city.street[c] ||
          !(city.bh[c] > 0) || city.heritage?.[c] || city.protectedId?.[c] || !devBuildable(city, c) ||
          this.isLmCenter(c)) continue;
      const step = buildStage(site) === 3 ? 8 : 1 + Math.floor(site.progress * 8);
      works.set(c, (site.newLand ? 0 : 10) + step);
      if (y >= 1900 && site.progress >= .08 && site.progress < .94 && city.bh[c] > 6)
        cranes.push({ c, progress: site.progress, priority: U.hash2(c, 9, 41) });
    }
    cranes.sort((a, b) => a.priority - b.priority);
    const old = this._tod && this._tod.city === city ? this._tod : null, dirty = city.dirty;
    if (old) {
      works.forEach(function (k, c) { if (old.works.get(c) !== k) dirty.add(c); });
      old.works.forEach(function (k, c) { if (!works.has(c)) dirty.add(c); });
      cx.forEach(function (x, c) { const o = old.cx.get(c); if (!o || o.key !== x.key) dirty.add(c); });
      old.cx.forEach(function (x, c) { if (!cx.has(c)) dirty.add(c); });
      ent.forEach(function (l, c) { const o = old.ent && old.ent.get(c); if (!o || JSON.stringify(o) !== JSON.stringify(l)) dirty.add(c); });
      if (old.ent) old.ent.forEach(function (l, c) { if (!ent.has(c)) dirty.add(c); });
    } else { works.forEach(function (k, c) { dirty.add(c); }); cx.forEach(function (x, c) { dirty.add(c); }); ent.forEach(function (l, c) { dirty.add(c); }); }
    this._tod = { sig: hsh, month: ym, city, version: city.version, netVersion: g.netVersion, lockVer: city.lockVer, works, cx, cranes, ent };
  };
  // 草案将拆除的房屋：草案新增或改动的地面 / 高架部分占用、正式线网尚未占用的子地块上的现有房屋
  Renderer.prototype.demolitionBoxes = function () {
    const g = this.game, d = g.draft, city = g.city, MT = CM.Metro, off = g.net;
    const key = d.ver + ':' + city.version + ':' + (this._mt ? this._mt.key : '');
    if (this._dmb && this._dmb.net === d.net && this._dmb.key === key) return this._dmb;
    // 改动站台位置、方向或接续关系会改变轨道切线，即使玩家没有改过区间控制点。
    // 只为实际变化的地面和高架区段生成曲线及占地掩码。
    const changed = function (id, kind) {
      if (kind === 'seg') {
        const a = d.net.segments[id], b = off.segments[id];
        if (!b || a.type !== b.type || a.curve !== b.curve) return true;
        const next = MT.segControl(d.net, a), prev = MT.segControl(off, b);
        return next.length !== prev.length || next.some((p, i) => p[0] !== prev[i][0] || p[1] !== prev[i][1]);
      }
      const a = d.net.stations[id], b = off.stations[id];
      if (!b || b.v || a.x !== b.x || a.y !== b.y || MT.platKey(a) !== MT.platKey(b) || (a.design || b.design) && JSON.stringify(a.design)!==JSON.stringify(b.design)) return true;
      const next = Renderer.platformsOf(d.net, a, MT.stationLines(d.net, id));
      const prev = Renderer.platformsOf(off, b, MT.stationLines(off, id));
      return next.length !== prev.length || next.some((p, i) =>
        p.t !== prev[i].t || p.a !== prev[i].a || p.al !== prev[i].al || p.off !== prev[i].off);
    };
    const dm = MT.withSegIndex([off], () => this.metroMaskOf(d.net, changed));
    const cur = this._mt ? this._mt.mask : new Map(), boxes = [];
    dm.forEach(function (bits, c) {
      const free = bits & ~(cur.get(c) || 0); if (!free) return;
      const bl = this.cellBuildings(c); if (!bl) return;
      for (const b of bl) if (boxBits(b) & free) boxes.push({ i: c % city.W, j: (c / city.W) | 0, b: b });
    }, this);
    this._dmb = { key, net: d.net, boxes };
    return this._dmb;
  };
  Renderer.prototype.drawDemolitions = function (ctx, under) {
    const g = this.game;
    if (!g.draft) { this._dmb = null; return; }
    if (under > 0.5) return;
    const D = this.demolitionBoxes(); if (!D.boxes.length) return;
    const v = this.view, pulse = 0.9 + 0.1 * Math.sin(this.time * 4), a = 1 - 2 * under;
    const vis = function (i, j) { return i >= v.x0 - 1 && i <= v.x1 + 1 && j >= v.y0 - 1 && j <= v.y1 + 1; };
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // 将拆除的房屋：柔和淡红体块与屋顶「×」，不铺设街区底色
    const lw = U.clamp(this.z * 0.03, 1, 2);
    for (const it of D.boxes) {
      if (!vis(it.i, it.j)) continue;
      const b = it.b, h = b[4] * EX, corners = bldCorners(b, it.i, it.j);
      const base = corners.map(function (c) { return this.P(c[0], c[1], 0, {}); }, this), top = corners.map(function (c) { return this.P(c[0], c[1], h, {}); }, this);
      ctx.globalAlpha = a * 0.42 * pulse; ctx.fillStyle = '#eab0b2';
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        ctx.beginPath(); ctx.moveTo(base[k].x, base[k].y); ctx.lineTo(base[k2].x, base[k2].y); ctx.lineTo(top[k2].x, top[k2].y); ctx.lineTo(top[k].x, top[k].y); ctx.closePath(); ctx.fill();
      }
      ctx.globalAlpha = a * 0.65 * pulse; ctx.fillStyle = '#f0babc';
      ctx.beginPath(); top.forEach(function (t, k) { if (k) ctx.lineTo(t.x, t.y); else ctx.moveTo(t.x, t.y); }); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = a * 0.75; ctx.strokeStyle = '#c97f86'; ctx.lineWidth = lw; ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < 4; k++) { ctx.moveTo(base[k].x, base[k].y); ctx.lineTo(top[k].x, top[k].y); }
      ctx.moveTo(top[0].x, top[0].y); ctx.lineTo(top[2].x, top[2].y); ctx.moveTo(top[1].x, top[1].y); ctx.lineTo(top[3].x, top[3].y);
      ctx.stroke();
    }
    ctx.restore();
  };
  // ---------------- 夜景地面灯光（v2.1） ----------------
  // 点击选中设施：设施图层中的圆点；其他情况下点在设施场地（地标）或其中心附近
  Renderer.prototype.pickFacilityLabel = function(sx,sy,pointOnly=false){
    if(this.layer!=='none'||this.mapLabelsOn===false||!this.labelImage?.siteLabels)return null;
    for(const a of this.labelImage.siteLabels){
      if(pointOnly&&!a.point&&!a.campus)continue;
      const p=this.P(a.x,a.y,a.point?this.siteHeight(a.point):a.h);
      if(Math.abs(sx-p.x-a.dx)<=a.w/2+(pointOnly?0:5)&&Math.abs(sy-p.y-a.dy)<=(pointOnly?8:13))return a.id;
    }
    return null;
  };
  Renderer.prototype.pickFacility = function (sx, sy, wx, wy) {
    const g = this.game, model = g && g.model;
    if (!model || !model.fn) return null;
    if ((this.layer === 'fac' || this.layer === 'gap') && this._facPx) {
      let best = null, bd = 1e9;
      for (const it of this._facPx) { const d = Math.hypot(sx - it.x, sy - it.y); if (d <= it.r && d < bd) { bd = d; best = it.id; } }
      if (best) return best;
      const point=[wx*CFG.CELL_M,wy*CFG.CELL_M];
      for (const a of this._facAreas||[]) if (a.polys.some(poly=>CM.NativeMap.Land.contains(poly,point))) return a.id;
      if (this.layer==='gap') return null;
    } else if (this._portals) {
      for (const p of this._portals) if (p.card && sx >= p.card.x - 3 && sx <= p.card.x + p.card.w + 3 && sy >= p.card.y - 3 && sy <= p.card.y + p.card.h + 3) return p.f.id;   // 地图外设施的提示卡
    }
    let best = null, bd = 1e9;
    const label=this.pickFacilityLabel(sx,sy);
    if(label)return label;
    const year = g.year ? g.year() : g.clock.y + ((g.clock.m||1)-1)/12;
    for (const f of model.fn.list) {
      // 尚未开放的校园没有地块，不能用默认命中半径点出未来设施。
      if (f.t==='uni' && !CM.Fac.active(f,year,g.city)) continue;
      if(facilityMarker(f)){
        // 只在实际标注的屏幕位置响应。投影落在山脚、旧的需求点都不应触发。
        if(this.layer==='none'&&this.mapLabelsOn!==false&&this.z>=(f.gen?32:18)&&CM.Fac.active(f,g.clock.y,g.city)){
          const p=this.projectFacility(f);
          if(Math.hypot(sx-p.x,sy-p.y)<12)return f.id;
        }
        continue;
      }
      let hit = false, d = U.dist(wx, wy, f.x, f.y);
      const map=this._facm?.plots?.byId;
      const plot=map && (map.get(f.lmK>=0?D.landmarks[f.lmK]?.id:'fac_'+f.id) || map.get('st_'+f.id) || map.get(CM.GroundSites.stationLandmark(g.city,f)?.id));
      if (plot) hit=CM.GroundSites.inside([plot],wx,wy) || d<.16;
      else if (f.lmK >= 0) hit = g.city.inLandmarkSite(f.lmK, wx, wy) || d < 0.35;
      else hit = d < Math.min(0.6, Math.max(0.3, f.r * 0.5));
      if (hit && d < bd) { bd = d; best = f.id; }
    }
    if(!best && this._facm?.districts){
      const c=g.city.cellAt(wx,wy),front=this._facm.fronts.get(c),p=[wx*CFG.CELL_M,wy*CFG.CELL_M];
      for(const [id,a] of this._facm.districts.byId){
        const polys=front?.id===id?CM.GroundSites.districtPolys(this,id,{x0:wx,y0:wy,x1:wx,y1:wy}):a.polys;
        if(polys.some(poly=>CM.NativeMap.Land.contains(poly,p)))return id;
      }
    }
    return best;
  };
  // 地铁服务缺口：已有地铁但高峰超载的车站与区间（按所选日类型）
  Renderer.prototype.drawGapOverload = function (ctx) {
    const model = this.game.model, net = model.net;
    if (!net || !net.R || !this.stPx || !this.drawnC) return;
    const dt = this.layerOpt.gapDt === 'we' ? 'we' : 'wd', sd = dt === 'we' ? model.stDailyWe : model.stDailyWk;
    const C = net.C, DC = this.drawnC, zk = U.clamp(this.z / 26, 0.5, 1.15);
    ctx.lineCap = 'round';
    for (let r = 0; r < net.R; r++) {
      const rt = C.routes[r], re = net.rideEdge[r], capT = model.capOf(r, net, 0), rev = rt.loop ? model.capOf(r, net, 1) : capT;
      for (let k = 0; k < rt.segRefs.length; k++) {
        let lf = 0;
        for (let p = 0; p < 4; p++) { const P = model.ctxs[dt].per[p]; if (!P.load || P.load.length !== net.nE) continue; lf = Math.max(lf, CM.Model.sectionLF(P.load[re[2 * k]], CM.Model.dirFreq(P, net, r, 2 * k), capT), CM.Model.sectionLF(P.load[re[2 * k + 1]], CM.Model.dirFreq(P, net, r, 2 * k + 1), rev)); }
        if (lf <= 1) continue;
        for (const ref of rt.legSegs[k]) { const arr = this.segPx && this.segPx.get(ref.id); if (!arr) continue;
        ctx.strokeStyle = 'rgba(239,138,58,0.75)'; ctx.lineWidth = this.lineWidthPx() + 8 * zk; this.strokeArr(ctx, arr); }
      }
    }
    if (!sd || model.dailyStale) return;
    for (let i = 0; i < C.stations.length; i++) {
      const ratio = CM.Model.stRatio(sd, i, C); if (ratio <= 1) continue;
      const k = DC.sIndex.get(C.stations[i].id); if (k === undefined) continue;
      const sp = this.stPx[k]; if (!sp) continue;
      ctx.fillStyle = 'rgba(239,138,58,0.55)'; ctx.strokeStyle = 'rgba(190,90,20,0.95)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, (9 + 6 * Math.min(1, ratio - 1)) * zk, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  };
  // 地铁覆盖图层附加：地面铁路的阻隔（无通道处）、按车站划分时的分界线、选中车站的步行范围
  Renderer.prototype.coverGeom = function () {
    const g = this.game, city = g.city, model = g.model, acc = CM.Analysis ? CM.Analysis.access(this) : model.net?.acc;
    const key = city.roadVersion + ':' + city.version + ':' + g.netVersion + ':' + (acc ? 1 : 0) + ':' + this.layerOpt.cover;
    if (this._cg2 && this._cg2.key === key && this._cg2.acc === acc) return this._cg2;
    const W = city.W, H = city.H, VW = city.VW, rail = [], bound = [];
    if (city.eRail) for (let e = 0; e < city.eRail.length; e++) {
      if (city.eRail[e] !== 2 || city.eCls[e] >= 3 || city.eCls[e] < 1) continue;
      const uv = city.edgeVerts(e); rail.push([uv[0] % VW, (uv[0] / VW) | 0, uv[1] % VW, (uv[1] / VW) | 0]);
    }
    if (acc && this.layerOpt.cover === 'station') {
      const cs = acc.cellStation, cw = acc.cellWalk, mx = CFG.walk.maxAccessM;
      const st = function (c) { return cw[c] <= mx ? cs[c] : -1; };
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const c = j * W + i, a = st(c); if (a < 0) continue;
        if (i + 1 < W) { const b = st(c + 1); if (b >= 0 && b !== a) bound.push([i + 1, j, i + 1, j + 1]); }
        if (j + 1 < H) { const b = st(c + W); if (b >= 0 && b !== a) bound.push([i, j + 1, i + 1, j + 1]); }
      }
    }
    this._cg2 = { key: key, acc: acc, rail: rail, bound: bound };
    return this._cg2;
  };
  Renderer.prototype.drawCoverExtras = function (ctx, ui) {
    const cg = this.coverGeom(), tmp = {}, tmp2 = {};
    const seg = (list) => { ctx.beginPath(); for (const s of list) { this.P(s[0], s[1], 0, tmp); this.P(s[2], s[3], 0, tmp2); ctx.moveTo(tmp.x, tmp.y); ctx.lineTo(tmp2.x, tmp2.y); } };
    if (cg.bound.length) { seg(cg.bound); ctx.strokeStyle = TH.night ? 'rgba(220,230,240,0.45)' : 'rgba(40,60,50,0.45)'; ctx.lineWidth = 1; ctx.stroke(); }
    if (cg.rail.length && this.z >= 10) { seg(cg.rail); ctx.strokeStyle = 'rgba(192,57,43,0.85)'; ctx.lineWidth = 2.2; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]); }
    // 选中车站：步行 15 分钟范围的外轮廓
    const sel = ui && ui.selection, model = this.game.model, acc = CM.Analysis ? CM.Analysis.access(this) : model.net?.acc;
    if (!sel || sel.kind !== 'station' || !acc) return;
    const k = model.net.C.sIndex.get(sel.id); if (k === undefined) return;
    const tr = acc.trees[k]; if (!tr) return;
    const city = this.game.city, W = city.W, H = city.H, VW = city.VW, mx = CFG.walk.maxAccessM, extra = CFG.walk.cellExtraM;
    const dv = new Map(); for (let q = 0; q < tr.verts.length; q++) dv.set(tr.verts[q], tr.dist[q]);
    const inR = function (i, j) {
      if (i < 0 || j < 0 || i >= W || j >= H) return false;
      const v0 = j * VW + i; let m = Infinity;
      for (const v of city.walk.samples?.[j * W + i] || [v0, v0 + 1, v0 + VW, v0 + VW + 1]) { const d = dv.get(v); if (d !== undefined && d < m) m = d; }
      return m + extra <= mx;
    };
    const st = model.net.C.stations[k], ci = Math.floor(st.x), cj = Math.floor(st.y), edges = [];
    for (let j = cj - 7; j <= cj + 7; j++) for (let i = ci - 7; i <= ci + 7; i++) {
      if (!inR(i, j)) continue;
      if (!inR(i - 1, j)) edges.push([i, j, i, j + 1]); if (!inR(i + 1, j)) edges.push([i + 1, j, i + 1, j + 1]);
      if (!inR(i, j - 1)) edges.push([i, j, i + 1, j]); if (!inR(i, j + 1)) edges.push([i, j + 1, i + 1, j + 1]);
    }
    seg(edges); ctx.strokeStyle = TH.halo; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = '#14a252'; ctx.lineWidth = 2.5; ctx.stroke();
  };

  // ---------------- 地图定位高亮：片区（矩形）、区域（范围与边界）、道路（线形）、地点（圆），脉动显示数秒 ----------------
  Renderer.prototype.setHighlight = function (hl) {
    this.hl = hl ? Object.assign({ t0: this.time, dur: 7 }, hl) : null;
    if (this.hl) for (const it of this.hl.kind === 'multi' ? this.hl.items : [this.hl]) if (it.kind === 'region') this.regionMask(it.region);
  };
  // 区域范围：W×H 掩膜（填充）与边界线段（世界坐标），按区域缓存
  Renderer.prototype.regionMask = function (k) {
    const city = this.game.city, W = city.W, H = city.H;
    this._rm = this._rm || {};
    const key = k + ':' + city.version;
    if (this._rm[key]) return this._rm[key];
    const cv = makeCanvas(W, H), c2 = cv.getContext('2d'), img = c2.createImageData(W, H), d = img.data, edges = [];
    const inR = function (i, j) { return i >= 0 && j >= 0 && i < W && j < H && city.region[j * W + i] === k && city.landFrac[j * W + i] >= 0.3; };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (!inR(i, j)) continue;
      const o = (j * W + i) * 4; d[o] = 47; d[o + 1] = 111; d[o + 2] = 168; d[o + 3] = 255;
      if (!inR(i - 1, j)) edges.push([i, j, i, j + 1]); if (!inR(i + 1, j)) edges.push([i + 1, j, i + 1, j + 1]);
      if (!inR(i, j - 1)) edges.push([i, j, i + 1, j]); if (!inR(i, j + 1)) edges.push([i, j + 1, i + 1, j + 1]);
    }
    c2.putImageData(img, 0, 0);
    this._rm[key] = { cv: cv, edges: edges };
    return this._rm[key];
  };
  // 高亮：kind 为 rect / circle / region / road，或 multi（items 为多个高亮，各自带名称标签）；dur 为持续秒数
  Renderer.prototype.drawHighlight = function (ctx) {
    const hl = this.hl, age = this.time - hl.t0;
    if (age > hl.dur) { this.hl = null; return; }
    const fade = Math.min(1, age / 0.3) * Math.min(1, (hl.dur - age) / 0.8), pulse = 0.5 + 0.5 * Math.sin(age * 4.5);
    ctx.save();
    for (const it of hl.kind === 'multi' ? hl.items : [hl]) this.drawHighlightOne(ctx, it, age, fade, pulse);
    ctx.restore();
  };
  Renderer.prototype.drawHighlightOne = function (ctx, hl, age, fade, pulse) {
    const col = TH.night ? [106, 166, 230] : [30, 110, 200], tmp = {}, dpr = this.dpr, M = this.M, z = this.z;
    ctx.globalAlpha = fade; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const height=this.siteHeight(hl.sitePoint);
    const path = (pts, close) => { ctx.beginPath(); pts.forEach((p, i) => { this.P(p[0], p[1], height, tmp); if (i) ctx.lineTo(tmp.x, tmp.y); else ctx.moveTo(tmp.x, tmp.y); }); if (close) ctx.closePath(); };
    const outline = (w) => { ctx.strokeStyle = TH.halo; ctx.lineWidth = w + 4; ctx.stroke(); ctx.strokeStyle = U.rgb(col, 0.95); ctx.lineWidth = w; ctx.stroke(); };
    if (hl.kind === 'rect' || hl.kind === 'circle') {
      const pts = [];
      if (hl.kind === 'rect') pts.push([hl.x0, hl.y0], [hl.x1, hl.y0], [hl.x1, hl.y1], [hl.x0, hl.y1]);
      else for (let a = 0; a < 48; a++) pts.push([hl.x + Math.cos(a / 48 * Math.PI * 2) * hl.r, hl.y + Math.sin(a / 48 * Math.PI * 2) * hl.r]);
      path(pts, true); ctx.fillStyle = U.rgb(col, 0.12 + 0.1 * pulse); ctx.fill();
      ctx.setLineDash([10, 6]); ctx.lineDashOffset = -age * 20; outline(3); ctx.setLineDash([]);
    } else if (hl.kind === 'region') {
      const rm = this.regionMask(hl.region);
      if (this.p3) this.v3.overlay('hl', rm.cv, 0, 0, rm.cv.width, rm.cv.height, fade * (0.16 + 0.1 * pulse), hl.region, 3);
      else { ctx.save(); ctx.setTransform(dpr * M[0] * z, dpr * M[2] * z, dpr * M[1] * z, dpr * M[3] * z, dpr * this.ox, dpr * this.oy);
        ctx.globalAlpha = fade * (0.16 + 0.1 * pulse); ctx.imageSmoothingEnabled = false; ctx.drawImage(rm.cv, 0, 0, rm.cv.width, rm.cv.height); ctx.restore(); }
      ctx.beginPath();
      for (const e of rm.edges) { this.P(e[0], e[1], 0, tmp); ctx.moveTo(tmp.x, tmp.y); this.P(e[2], e[3], 0, tmp); ctx.lineTo(tmp.x, tmp.y); }
      outline(2.5);
    } else if (hl.kind === 'road') {
      ctx.beginPath();
      for (const p of hl.ways) for (let q = 0; q < p.length; q += 2) { this.P(p[q], p[q + 1], 0, tmp); if (q) ctx.lineTo(tmp.x, tmp.y); else ctx.moveTo(tmp.x, tmp.y); }
      ctx.strokeStyle = U.rgb(col, 0.25 + 0.2 * pulse); ctx.lineWidth = 14; ctx.stroke();
      outline(4);
    } else if (hl.kind === 'trip') {
      // 行程（v3.4 地铁圈的导航与市民故事）：乘车段为线路色粗线，步行与站外换乘为虚线，开车为灰蓝线；起终点为带字的标记
      for (const L of hl.legs) {
        path(L.pts);
        if (L.k === 'ride') { ctx.setLineDash([]); ctx.strokeStyle = TH.halo; ctx.lineWidth = 11; ctx.stroke(); ctx.strokeStyle = L.color; ctx.lineWidth = 7; ctx.stroke(); }
        else if (L.k === 'feed' || L.k === 'bike') {
          ctx.setLineDash([10,4]); ctx.strokeStyle=TH.halo; ctx.lineWidth=7; ctx.stroke();
          ctx.strokeStyle=AX.color(L.k === 'feed' ? '#e68a22' : '#1d9486'); ctx.lineWidth=4; ctx.stroke(); ctx.setLineDash([]);
        }
        else if (L.k === 'car') { ctx.setLineDash([]); ctx.strokeStyle = TH.halo; ctx.lineWidth = 8; ctx.stroke(); ctx.strokeStyle = U.rgb([96, 120, 156], 0.9); ctx.lineWidth = 4.5; ctx.stroke(); }
        else { ctx.setLineDash([7, 6]); ctx.lineDashOffset = -age * 14; ctx.strokeStyle = TH.halo; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = TH.night ? '#e2e8f0' : '#334155'; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]); }
      }
      for (const pn of hl.pins || []) {
        const p = this.P(pn.x, pn.y, 0, tmp), x = p.x, y = p.y;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x - 11, y - 15, x - 11, y - 29, x, y - 29); ctx.bezierCurveTo(x + 11, y - 29, x + 11, y - 15, x, y);
        ctx.fillStyle = pn.color || U.rgb(col, 1); ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = '700 12px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(pn.ch || '', x, y - 19.5);
        if (pn.label) { ctx.font = '600 12.5px ' + FONT; ctx.textAlign = 'left'; ctx.lineWidth = 3.5; ctx.strokeStyle = TH.halo; ctx.strokeText(pn.label, x + 14, y - 19); ctx.fillStyle = TH.night ? '#f1f5f9' : '#1a202c'; ctx.fillText(pn.label, x + 14, y - 19); }
      }
    }
    // 名称标签
    if (hl.label) {
      const p = this.P(hl.lx, hl.ly, height);
      ctx.font = '700 13px ' + FONT; const w = ctx.measureText(hl.label).width + 22, x = p.x - w / 2, y = p.y - 44;
      ctx.fillStyle = U.rgb(col, 0.96); ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, 26, 13) : ctx.rect(x, y, w, 26); ctx.fill();
      ctx.beginPath(); ctx.moveTo(p.x - 6, y + 26); ctx.lineTo(p.x + 6, y + 26); ctx.lineTo(p.x, y + 33); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(hl.label, p.x, y + 13.5);
    }
  };
  // ---------------- 标注 ----------------
  // 图层自带圆点与标注的位置摘要（按 6 px 取整）：变化时重新排站名
  Renderer.prototype.layerSig = function () {
    if (this._layerRectsFor !== this.layer || !this._layerRects) return '';
    let s = '';
    for (const b of this._layerRects) s += ((b[0] / 6) | 0) + ',' + ((b[1] / 6) | 0) + ',' + ((b[2] / 6) | 0) + ',' + ((b[3] / 6) | 0) + ';';
    return s;
  };
  // 标注（v2.6 性能）：排版与绘制分开。排版（避让、取字形）在镜头移动时约每 110 ms 做一次，停下后立即按新视野重排；
  // 每帧只把排好的标注贴到当前位置（每条记下所依附的车站或世界坐标与屏幕偏移），平移缩放时字跟着地图走、不闪烁
  Renderer.prototype.drawLabels = function (ctx, ui) {
    const g = this.game;
    const step = (this.dt || 0.016) / 0.25;
    this.labA = U.clamp((this.labA == null ? (this.labelsOn ? 1 : 0) : this.labA) + (this.labelsOn ? step : -step), 0, 1);
    this.mapLabA = U.clamp((this.mapLabA == null ? (this.mapLabelsOn !== false ? 1 : 0) : this.mapLabA) + (this.mapLabelsOn !== false ? step : -step), 0, 1);
    if (this.labA < 0.01 && this.mapLabA < 0.01 && !this.labelsOn && this.mapLabelsOn === false && this.layer === 'none') { this.labelImage = null; return; }
    const sig = [this.w, this.h, this.dpr, this.cam.under, this.tEase > 0.5, this.bFade > 0.5, g.city.version, g.clock.y, g.clock.m, g.netVersion, this.layer, AX.flag(), this.themeName, document.fonts ? document.fonts.status : '', this.layerSig(), !!this.labelsOn, this.mapLabelsOn !== false, !!CM.Settings.get('lineTags'), this._underBoxes?.length || 0].join('|');
    const camKey = this.z + ':' + this.ox + ':' + this.oy + ':' + this.hs + ':' + this.projKey, now = performance.now(), moving = camKey !== this._lblCam;
    this._lblCam = camKey;
    let L = this.labelImage;
    let redo = !L || !L.items || L.sig !== sig || L.C !== this.drawnC;
    if (!redo && L.cam !== camKey) redo = !moving || now - L.at >= 110;
    if (!redo && L.more) redo = now - L.at >= 50;
    if (redo) L = this.labelImage = this.layoutLabels(ui, sig, camKey, now, moving);
    // 每帧贴图
    const W = this.w, H = this.h, dpr = this.dpr, tmp = this._lblTmp || (this._lblTmp = { x: 0, y: 0 }), stPx = this.stPx, A = [this.labA, this.mapLabA, 1];
    for (const it of L.items) {
      const a = A[it.grp] * it.a; if (a < 0.01) continue;
      const p = it.st >= 0 ? stPx && stPx[it.st] : this.P(it.ax, it.ay, it.point?this.siteHeight(it.point):it.ah, tmp);
      if (!p) continue;
      if (it.tag) {
        const T = it.tag, x = p.x + it.ox, y = p.y + it.oy;
        ctx.globalAlpha = a; ctx.font = '800 11px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - T.w / 2, y - 9, T.w, 18, 6); else ctx.rect(x - T.w / 2, y - 9, T.w, 18);
        ctx.fillStyle = T.col; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = AX.ink(T.col); ctx.fillText(T.label, x, y + 0.5);
        continue;
      }
      const e = it.e; if (e.dead) { L.more = true; continue; }
      const x = p.x + it.ox, y = p.y + it.oy, dw = e.sw / dpr, dh = e.sh / dpr;
      if (x > W || y > H || x + dw < 0 || y + dh < 0) continue;
      // 快速旋转时复用上一帧排版，但不把旧位置的字贴到站台上。
      const box = p.underBox;
      if (box && x < box.x1 && x + dw > box.x0 && y < box.y1 && y + dh > box.y0) continue;
      if (it.lx != null) { ctx.save(); ctx.globalAlpha = a * 0.45; ctx.strokeStyle = TH.landmarkInk; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + it.lx, p.y + it.ly); ctx.stroke(); ctx.restore(); }
      ctx.globalAlpha = a;
      ctx.drawImage(e.cv, e.sx, e.sy, e.sw, e.sh, x, y, dw, dh);
    }
    ctx.globalAlpha = 1;
  };
  Renderer.prototype.layoutLabels = function (ui, sig, camKey, now, moving) {
    const g = this.game, z = this.z, v = this.view, city = g.city, items = [], tmp = {};
    this.labelsBegin(moving ? 70 : 800);
    // 避让网格：48 px 一格；矩形存在类型数组里，排版不产生垃圾
    const tile = 48, GW = Math.ceil(this.w / tile) + 3, GH = Math.ceil(this.h / tile) + 3;
    let G = this._lblGrid;
    if (!G || G.GW !== GW || G.GH !== GH) G = this._lblGrid = { GW: GW, GH: GH, head: new Int32Array(GW * GH), rect: new Float32Array(16384), link: new Int32Array(32768) };
    G.head.fill(-1);
    let nR = 0, nL = 0;
    const cellX = function (x) { const i = Math.floor(x / tile) + 1; return i < 0 ? 0 : i >= GW ? GW - 1 : i; }, cellY = function (y) { const j = Math.floor(y / tile) + 1; return j < 0 ? 0 : j >= GH ? GH - 1 : j; };
    const occupy = function (x0, y0, x1, y1) {
      const i0 = cellX(x0), i1 = cellX(x1), j0 = cellY(y0), j1 = cellY(y1);
      if ((nR + 1) * 4 > G.rect.length) { const a = new Float32Array(G.rect.length * 2); a.set(G.rect); G.rect = a; }
      const id = nR++, r = G.rect, b = id * 4; r[b] = x0; r[b + 1] = y0; r[b + 2] = x1; r[b + 3] = y1;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        if ((nL + 1) * 2 > G.link.length) { const a = new Int32Array(G.link.length * 2); a.set(G.link); G.link = a; }
        const c = j * GW + i, l = nL++; G.link[l * 2] = id; G.link[l * 2 + 1] = G.head[c]; G.head[c] = l;
      }
    };
    const fits = function (x0, y0, x1, y1) {
      const i0 = cellX(x0), i1 = cellX(x1), j0 = cellY(y0), j1 = cellY(y1), r = G.rect, link = G.link, head = G.head;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        for (let l = head[j * GW + i]; l >= 0; l = link[l * 2 + 1]) { const b = link[l * 2] * 4; if (x0 < r[b + 2] && x1 > r[b] && y0 < r[b + 3] && y1 > r[b + 1]) return false; }
      }
      occupy(x0, y0, x1, y1);
      return true;
    };
    // grp：0 站名（随站名开关）；1 地名（随地图标注开关）；2 不随开关。st：依附的车站序号（否则为世界坐标）
    const put = (text, x, y, font, fill, center, grp, a, st, ax, ay, ah, lead, point) => {
      const s = this.labelSprite(text, font, fill);
      if (!s) { this._lblShort = true; return; }
      const p = st >= 0 ? this.stPx[st] : this.P(ax, ay, ah, tmp);
      items.push({ e: s, st: st, ax: ax, ay: ay, ah: ah, point, grp: grp, a: a, ox: x + s.left - (center ? s.width / 2 : 0) - p.x, oy: y + s.top - p.y, lx: lead ? x - p.x : null, ly: lead ? y - p.y : null, tag: null });
    };
    this._lblShort = false;
    // 普通地图也标注独立设施。枢纽优先占位，其他设施与地标在地铁站名之后排版；两种视图共用。
    const mapOn = this.mapLabelsOn !== false || this.mapLabA > 0.01, labOn = this.labelsOn || this.labA > 0.01;
    const mapLabels = [], siteLabels=[];
    if (z >= 10 && mapOn && this.layer === 'none') {
      const yr = g.year ? g.year() : g.clock.y + ((g.clock.m || 1) - 1) / 12;
      const facilities = CM.Fac ? CM.Fac.list(city) : [], hubs = new Set(), models = new Map();
      const grouped=z<campusZoom&&D._campuses?.size,hiddenLandmarks=grouped?new Set():null;
      if(grouped)for(const group of D._campuses.values()){
        if(!CM.Fac.active(group,yr,city))continue;
        mapLabels.push({x:group.x,y:group.y,h:16,name:group.name,hub:false,siteId:group.id});
        for(const f of group.members)if(f.lmK>=0)hiddenLandmarks.add(f.lmK);
      }
      for (const f of facilities) if (f.T.hub && CM.Fac.active(f, yr, city) && f.lmK >= 0) hubs.add(f.lmK);
      for (const it of this.extraModels()) if (it.lm && (it.fac || it.id.charAt(0) === 'h')) models.set(it.fac || it.id.slice(1), it.lm);
      for (let k = 0; k < D.landmarks.length; k++) if (city.landmarkOn[k] && !hiddenLandmarks?.has(k) && (z >= 13 || hubs.has(k))) { const lm = D.landmarks[k]; mapLabels.push({ x: lm.x, y: lm.y, h: lm.h || 54, name: lm.name, hub: hubs.has(k) }); }
      for (const f of facilities) {
        const campus = f.t === 'uni' && D.groundSites?.['fac_'+f.id];
        if ((grouped && f.groupId) || f.ext || f.lmK >= 0 || (f.gen && z<32) || !CM.Fac.active(f, yr, city) || (!f.T.hub && z < (campus ? 13 : 18))) continue;
        const model = models.get(f.id), point=facilityMarker(f), p=point||model||f;
        mapLabels.push({ x:p.x, y:p.y, point, h: model ? model.h : (f.t === 'air' ? 46 : 16), name: f.groupId ? f.name.replace(/（.*）/,"") : f.label || f.name, campus:!!campus, siteId:(f.groupId||point||campus)?f.id:null, hub: !!f.T.hub });
      }
      if (CM.BgNet && z >= 13) for (const p of CM.BgNet.piers(yr)) mapLabels.push({ x: p.x, y: p.y, h: 6, name: p.name, hub: false });   // 渡轮码头：只有运营航线的码头才标注
    }
    const drawMapLabel = it => {
      if (!it.point && (it.x < v.x0 || it.x > v.x1 || it.y < v.y0 || it.y > v.y1)) return;
      const height = it.point ? this.siteHeight(it.point) : this.tEase > .5 && this.bFade > .5 ? it.h*EX : 0;
      const p = this.P(it.x, it.y, height, tmp), font = TYPE.place;   // 地标与设施名不加粗（只有换乘站加粗）
      if (p.x < -20 || p.y < -20 || p.x > this.w + 20 || p.y > this.h + 20) return;
      const px = p.x, py = p.y, text = '◆ ' + it.name, w = this.textW(font, text);
      // 在四周寻找位置，边缘收进视口；留出完整译名的宽度，避免靠近车站时整条名称消失。
      for (const d of [[0, -14], [0, 15], [w / 2 + 12, 0], [-w / 2 - 12, 0], [0, -32], [0, 33]]) {
        const x = U.clamp(px + d[0], w / 2 + 6, this.w - w / 2 - 6), y = U.clamp(py + d[1], 10, this.h - 10);
        if (!fits(x - w / 2 - 3, y - 8, x + w / 2 + 3, y + 8)) continue;
        put(text, x, y, font, TH.landmarkInk, true, 1, 1, -1, it.x, it.y, height, Math.hypot(x - px, y - py) > 22, it.point);
        if(it.siteId)siteLabels.push({id:it.siteId,x:it.x,y:it.y,h:height,point:it.point,campus:it.campus,dx:x-px,dy:y-py,w});
        break;
      }
    };
    // 地下实体优先占位，防止线路编号、设施和道路标注盖住站体。
    if (this._underBoxes) for (const b of this._underBoxes) occupy(b.x0, b.y0, b.x1, b.y1);
    // 线路编号牌
    const C = this.drawnC;
    if ((AX.enabled() || CM.Settings.get('lineTags')) && C && this.segPx) {
      const seen = new Map(); let count = 0;
      for (const [id, arr] of this.segPx) {
        const cs = C.segs.get(id), line = cs && C.net.lines[cs.seg.line];
        if (!line || arr.length < 4 || count >= 48) continue;
        const old = seen.get(line.id) || [];
        if (old.length >= 3 || U.dist(arr[0], arr[1], arr[arr.length - 2], arr[arr.length - 1]) < 70) continue;
        const label = AX.enabled() ? AX.number(line) : CM.Metro.lineBadge(line), w = Math.max(22, this.textW('800 11px ' + FONT, label) + 10), col = AX.line(line);
        for (const f of [0.5, 0.7, 0.3]) {
          const k = Math.round((arr.length / 2 - 1) * f), x = arr[k * 2], y = arr[k * 2 + 1];
          if (x < w || x > this.w - w || y < 15 || y > this.h - 15 || old.some(function (p) { return U.dist(x, y, p[0], p[1]) < 190; })) continue;
          if (this.stPx && this.stPx.some(function (p) { return p && U.dist(x, y, p.x, p.y) < 26; })) continue;
          if (!fits(x - w / 2 - 3, y - 12, x + w / 2 + 3, y + 12)) continue;
          const j = Math.round((cs.g.pts.length-1)*f), wp = cs.g.pts[j], hh = Math.max(0,cs.h[j]), p = this.P(wp[0], wp[1], hh, tmp);
          items.push({ e: null, st: -1, ax: wp[0], ay: wp[1], ah: hh, grp: 2, a: 1, ox: x - p.x, oy: y - p.y, lx: null, ly: null, tag: { label: label, w: w, col: col } });
          old.push([x, y]); seen.set(line.id, old); count++; break;
        }
      }
    }
    const busyLayer = this.layer === 'cong' || this.layer === 'flow' || this.layer === 'station' || this.layer === 'fac' || this.layer === 'gap' || this.layer === 'dev';   // 这些图层自带标注，隐藏区名与未开放区域
    // 站名在所有图层都显示（v2.1）：图层自带的圆点与标注先占位，站名避开它们；车站客流图层已标出的站不重复标
    const lr = busyLayer && this._layerRectsFor === this.layer ? this._layerRects : null;
    if (lr) for (const b of lr) occupy(b[0], b[1], b[2], b[3]);
    const named = this.layer === 'station' && this._layerRectsFor === 'station' ? this._layerNamed : null;
    for (const it of mapLabels) if (it.hub) drawMapLabel(it);
    if (C && this.stPx && z >= 8.5 && labOn) {
      const fs = 12, ix = this.metroOrder;
      // 排版顺序（线路多、规模大的站优先）每个编译结果只排一次
      let ord = ix && ix.C === C ? ix.lblOrder : null;
      if (!ord) {
        ord = Array.from({ length: C.stations.length }, function (_, i) { return i; });
        const SZ = { XL: 3, L: 2, M: 1, S: 0 };
        ord.sort(function (a, b) { return (C.stationLines[b].size - C.stationLines[a].size) || (SZ[C.stations[b].size] - SZ[C.stations[a].size]) || (a - b); });
        if (ix && ix.C === C) ix.lblOrder = ord;
      }
      for (const i of ord) {
        const p = this.stPx[i]; if (!p) continue;
        const s = C.stations[i];
        if (s.portal && CM.Fac && CM.Fac.isPortalStation(s)) continue;   // 接驳口车站的名称由接驳口名称牌显示
        if (named && named.has(s.id)) continue;
        const font = C.stationLines[i].size > 1 ? TYPE.placeMajor : TYPE.place;   // 按实际字重测宽，避免换乘站名与旁边标注重叠
        const w = this.textW(font, s.name);
        // 右侧放不下时依次试左侧、上方、下方（图层标注较多时站名仍尽量显示）。v2.9 玩家反馈（站名消失）：换乘站四处都被地标、
        // 设施名占住时仍写在右侧，不让主要车站的名字整个消失
        const lx = p.labelX ?? p.x, ly = p.labelY ?? p.y;
        if (p.underBox) {
          const b = p.underBox, left = U.clamp(lx - w / 2, 5, this.w - w - 5);
          const options = [[left, b.y1 + 15], [left, b.y0 - 15], [b.x1 + 8, ly], [b.x0 - w - 8, ly]];
          for (const [x,y] of options) {
            if (x < 4 || x + w + 4 > this.w || y < 12 || y + 12 > this.h) continue;
            if (!fits(x - 3, y - 10, x + w + 3, y + 10)) continue;
            put(s.name, x, y, font, TH.ink, false, 0, 1 - .25 * this.underFocus, i);
            break;
          }
          continue;
        }
        const right = [lx + p.r + 4, ly], cand = [right, [lx - p.r - 4 - w, ly], [lx - w / 2, ly - p.r - fs / 2 - 4], [lx - w / 2, ly + p.r + fs / 2 + 4]];
        if (p.labelX != null) {
          const margin = Math.min(36, 15 + this.z * .05);
          cand.unshift([lx - w / 2, ly - margin], [lx - w / 2, ly + margin]);
        }
        let x = 0, y = 0, placed = false;
        for (const q of cand) { x = q[0]; y = q[1]; if (fits(x - 2, y - fs / 2 - 2, x + w + 2, y + fs / 2 + 2)) { placed = true; break; } }
        if (!placed) { if (C.stationLines[i].size < 2) continue; x = right[0]; y = right[1]; occupy(x - 2, y - fs / 2 - 2, x + w + 2, y + fs / 2 + 2); }
        put(s.name, x, y, font, TH.ink, false, 0, 1, i);
      }
    }
    // 普通地标与非枢纽设施，避让已排好的枢纽及地铁站名。
    for (const it of mapLabels) if (!it.hub) drawMapLabel(it);
    // 道路名
    if (z >= 22 && this.layer === 'none' && mapOn) {
      const seen = new Set(), roads=CM.RoadPlan.geometry(city), displayOn=CM.RoadPlan.visible(city);
      for (const k of CM.Geo.query(city.roadWayBk, v.x0, v.y0, v.x1, v.y1)) {
        if(!displayOn[k])continue;
        const w = roads.ways[k], gr = city.roadGroups[w.g];
        if (gr.cls < 3 || !gr.name || (gr.flags & 6) || !city.roadsBuilt[w.g] || seen.has(gr.name)) continue;
        const p = w.p;
        let geom = this.roadLabelGeom.get(w);
        if (!geom) {
          let len = 0;
          for (let q = 2; q < p.length; q += 2) len += Math.hypot(p[q] - p[q - 2], p[q + 1] - p[q - 1]);
          let acc = 0, mx = p[0], my = p[1];
          for (let q = 2; q < p.length; q += 2) { const d = Math.hypot(p[q] - p[q - 2], p[q + 1] - p[q - 1]); if (acc + d >= len / 2) { const t = (len / 2 - acc) / (d || 1); mx = p[q - 2] + (p[q] - p[q - 2]) * t; my = p[q - 1] + (p[q + 1] - p[q - 1]) * t; break; } acc += d; }
          geom = { len: len, x: mx, y: my }; this.roadLabelGeom.set(w, geom);
        }
        const len = geom.len;
        if (len < 2.4) continue;
        const pt = this.P(geom.x, geom.y, 0, tmp), px = pt.x, py = pt.y;
        if (px < 0 || py < 0 || px > this.w || py > this.h) continue;
        const text = gr.name, tw = this.textW(TYPE.road, text);
        if (!fits(px - tw / 2, py - 7, px + tw / 2, py + 7)) continue;
        seen.add(gr.name);
        put(text, px, py, TYPE.road, TH.roadInk, true, 1, 1, -1, geom.x, geom.y, 0);
      }
    }
    // 区名
    if (z < 16 && mapOn && this.layer !== 'flow') {
      const a = U.clamp((16 - z) / 5, 0, 1) * 0.75, font = TYPE.district(z);
      for (const dl of (city.districtLabels || [])) {
        const p = this.P(dl[1], dl[2], 0, tmp), px = p.x, py = p.y;
        put(dl[0], px, py, font, TH.district, true, 1, a, -1, dl[1], dl[2], 0);
        // 占位：之后的未开放区域标签避开区名
        const tw = this.textW(font, dl[0]); fits(px - tw / 2 - 2, py - 11, px + tw / 2 + 2, py + 11);
      }
    }
    // 未开放区域标签
    if (z < 24 && !busyLayer) {
      const shown = new Set(), LK = city.lockState();
      for (let k = 0; k < city.regions.length; k++) {
        // v2.2：按各区域不能建设的部分标注（位置取该部分的中心，年份为该处的预计开放年份）；太小的零星部分不标
        const rg = city.regions[k], f = LK.info[k];
        if (rg.scenic || f.n < 20 || shown.has(k)) continue;
        const cx = f.x, cy = f.y;
        if (cx < v.x0 || cx > v.x1 || cy < v.y0 || cy > v.y1) continue;
        const p = this.P(cx, cy, 0);
        // 地图上只写简短状态（v3.1 玩家建议：以前把整句说明写在地图上太长）；完整说明在悬停提示与区域页
        const text = '🔒 ' + rg.name.replace(/（.*）/, '') + ' · ' + (f.year ? '参考 ' + f.year + ' 年开放' : (rg.passOnly ? '可穿过，不能设站' : '不开放'));
        const w = this.textW(TYPE.meta, text);
        // 靠近地图边缘的区域：标签整体收进地图范围，不越出边界
        const xl = this.P(0, cy, 0).x + w / 2 + 6, xr = this.P(CFG.W, cy, 0).x - w / 2 - 6;
        if (xl <= xr) p.x = U.clamp(p.x, xl, xr);
        const yt = this.P(cx, 0, 0).y + 12, yb = this.P(cx, CFG.H, 0).y - 12;
        if (yt <= yb) p.y = U.clamp(p.y, yt, yb);
        if (!fits(p.x - w / 2, p.y - 8, p.x + w / 2, p.y + 8)) continue;
        put(text, p.x, p.y, TYPE.meta, TH.lockInk, true, 2, 1, -1, cx, cy, 0);
        shown.add(k);
      }
    }
    return { items: items, siteLabels, sig: sig, cam: camKey, C: this.drawnC, at: now, more: this._lblShort };
  };

  // ---------------- 拾取 ----------------
  // 连续点击可能早于下一帧。此时屏幕拾取表仍属于上一份草案，按当前站位投影，避免把已有端点当作空地。
  Renderer.prototype.pickBuildStation = function (sx, sy) {
    const g = this.game, d = g.draft;
    if (d ? d.compVer === d.ver && d.compiled === this.drawnC : g.compiled === this.drawnC) {
      return this.pickStation(sx, sy);
    }
    const stations = (d || g).net.stations, p = {}, r = U.clamp(this.z * 0.11, 3.2, 9);
    let best = null, distance = Infinity;
    for (const id in stations) {
      const s = stations[id];
      this.P(s.x, s.y, this.stationH(s), p);
      const delta = Math.hypot(p.x - sx, p.y - sy);
      if (delta < distance && delta < (s.v ? 10 : 7 + r * stationScale(s))) {
        distance = delta; best = id;
      }
    }
    return best;
  };
  Renderer.prototype.pickStation = function (sx, sy, centerOnly) {
    if (!this.stPx) return null;
    let best = null, bd = 1e9;
    for (const p of this.stPx) {
      if (!p || (p.platforms && !centerOnly)) continue;
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (d < p.r + 7 && d < bd) { bd = d; best = p.id; }
    }
    if (!centerOnly) for (const h of this._platHits || []) {
      const dx = sx - h.x, dy = sy - h.y, t = U.clamp(dx * h.ux + dy * h.uy, -h.half, h.half);
      const d = Math.hypot(dx - t * h.ux, dy - t * h.uy);
      if (d < h.r + 3 && d < bd) { best = h.id; bd = d; }
    }
    if (this._vnPx) for (const q of this._vnPx) { const d = Math.hypot(q.x - sx, q.y - sy); if (d < 10 && d < bd) { bd = d; best = q.id; } }   // 虚拟节点（编辑类工具下可点选、拖动、连接）
    return best;
  };
  Renderer.prototype.pickSegment = function (sx, sy, tol) {
    if (!this.segPx) return null;
    tol = tol || 7;
    let best = null, bd = tol;
    const P = this.segPx;
    const test = function (arr, id, priority) {
      for (let i = 0; i + 3 < arr.length; i += 2) {
        const d = U.distToSeg(sx, sy, arr[i], arr[i + 1], arr[i + 2], arr[i + 3]);
        if (d < bd || (priority && d < tol && Math.abs(d-bd)<.02)) { bd = d; best = id; }
      }
    };
    for (const cs of P.visible()) {
      const id = cs.seg.id, focus = P.focus === cs.seg.line;
      test(P.arr(cs),id,focus);
      if (P.close > .5 && nearRail(P.C,cs)) for (const arr of P.physical(cs).tracks) test(arr,id,focus);
    }
    return best;
  };
  Renderer.prototype.buildLinkGrid = function () {
    const city = this.game.city;
    if (this.linkGridVer === city.roadVersion) return;
    const G = new Map();
    for (const L of city.car.links) {
      const b = L.bbox;
      for (let j = Math.floor(b[1] / 4); j <= Math.floor(b[3] / 4); j++) for (let i = Math.floor(b[0] / 4); i <= Math.floor(b[2] / 4); i++) {
        const k = i + ':' + j; if (!G.has(k)) G.set(k, []); G.get(k).push(L);
      }
    }
    this.linkGrid = G; this.linkGridVer = city.roadVersion;
  };
  // 3D 按屏幕距离选择道路。只检查落点附近一格内的线段，避免远景误选和跨网格漏选。
  Renderer.prototype.pickRoad = function (sx, sy, w, touch) {
    if (!this.p3) return this.pickLink(w.x, w.y, 0.22);
    const a = this.P(w.x, w.y, 0), b = {};
    if (Math.hypot(a.x - sx, a.y - sy) > 1) return null;   // 天空或超出反投影范围
    this.buildLinkGrid();
    const tol = touch ? 10 : 6;
    let best = null, bd = Infinity;
    for (let j = Math.floor((w.y - 1) / 4); j <= Math.floor((w.y + 1) / 4); j++) {
      for (let i = Math.floor((w.x - 1) / 4); i <= Math.floor((w.x + 1) / 4); i++) {
        const links = this.linkGrid.get(i + ':' + j);
        if (!links) continue;
        for (const L of links) {
          if (L.cls < 2 || L === best) continue;
          for (let k = 1; k < L.pts.length; k++) {
            const p = L.pts[k - 1], q = L.pts[k];
            const gap = U.distToSeg(w.x, w.y, p[0], p[1], q[0], q[1]);
            if (gap > 1) continue;
            this.P(p[0], p[1], 0, a);
            this.P(q[0], q[1], 0, b);
            const d = U.distToSeg(sx, sy, a.x, a.y, b.x, b.y);
            if (d > tol && gap > SEG_HW[L.cls]) continue;   // 近景下点到路面边缘也有效
            if (d < bd || (d === bd && L.cls > best.cls)) { bd = d; best = L; }
          }
        }
      }
    }
    return best;
  };
  Renderer.prototype.pickLink = function (wx, wy, tol) {
    this.buildLinkGrid();
    const arr = this.linkGrid.get(Math.floor(wx / 4) + ':' + Math.floor(wy / 4));
    if (!arr) return null;
    let best = null, bd = tol || 0.25;
    for (const L of arr) { const d = U.distToPoly(wx, wy, L.pts); if (d < bd) { bd = d; best = L; } }
    return best;
  };
  Renderer.prototype.fitZoom = function () { const zx = this.w / (CFG.W + 4), zy = this.h / (CFG.H + 4); return U.clamp(Math.min(zx, zy) * 1.05, 5, ZOOM_MAX); };
  // 平滑回到全图（视角复位、显示全图键）：位置与缩放按缓动飞行，3D 的旋转与俯仰同时平滑回正
  Renderer.prototype.fitAllSmooth = function () { this.flyTo(CFG.W / 2, CFG.H / 2, this.fitZoom(), 0.9); };
  CM.RENDER_CONST = { EX: EX, UNDER_DEPTH: UNDER_DEPTH };
})(window.CM);
