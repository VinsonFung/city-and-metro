'use strict';
// 城市：地形、区域、土地利用、人口与就业、道路网络（格网顶点 + 边）及城市发展
(function (CM) {
  const U = CM.U, CFG = CM.CFG, D = CM.DATA;
  const LU = { RURAL: 0, RES: 1, COM: 2, IND: 3, MIX: 4, PARK: 5, INST: 6, WATER: 7, HILL: 8, AIRPORT: 9, LANDMARK: 10 };
  CM.LU = LU;
  CM.LU_NAME = ['农村/待开发', '住宅', '商业办公', '工业仓储', '混合功能', '公园绿地', '学校与机构', '水域', '山地风景区', '机场', '历史地标'];
  const PLAN_KEYS = { RES: LU.RES, COM: LU.COM, IND: LU.IND, MIX: LU.MIX, INST: LU.INST };
  const CELL_KM2 = 0.0625;

  let CITY_SEQ = 0;
  function City() {
    this.uid = ++CITY_SEQ;   // 城市实例编号：几何等缓存按实例区分（不同地图、不同进度不会互相复用）
    this.mapId = CM.mapId;   // 所属地图：切换地图后旧城市的迟到调用不能混用新地图的数据（见 Fac.list）
    this.terrainVer = 0;     // 地形阶段（填海后递增）
    this.W = CFG.W; this.H = CFG.H; this.N = this.W * this.H;
    this.VW = this.W + 1; this.VH = this.H + 1; this.V = this.VW * this.VH;
    this.version = 0; this.roadVersion = 0; this.roadGrowthVersion = 0;
    this.lockVer = 0;        // 区域开放状态（可建设范围缓存，见 lockState）
    this.geoVer = 0;         // 线路几何依赖的城市数据（水面、铁路、地标、机场）：月度增长不变，线路几何不必每月重算
    this.dirty = new Set();
  }
  CM.City = City;

  City.prototype.idx = function (i, j) { return j * this.W + i; };
  City.prototype.cellAt = function (x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i >= this.W || j >= this.H) return -1;
    return j * this.W + i;
  };
  City.prototype.zoneOf = function (c) {
    const Z = CFG.ZONE;
    const i = c % this.W, j = (c / this.W) | 0;
    return ((j / Z) | 0) * (this.W / Z) + ((i / Z) | 0);
  };

  // ---------------- 生成 ----------------
  const FS = 4;   // 水域、绿地栅格：每格 4×4 子像素（约 62 m）
  const BS = 8;   // 建筑避让栅格：每格 8×8 子像素（约 31 m）
  // opts.densityScale：人口中心密度（按开局年标定）放大的倍数，只影响「是否已城市化」的判断（地图扩展迁移按存档年份生成新增范围时使用）
  // 生成与恢复城市分步执行（v2.6）：载入界面的动画和进度不再被几秒钟的同步计算卡住；结果与一次算完相同
  City.prototype.generate = function (seed, startYear, opts) { const it = this.generateGen(seed, startYear, opts); let r = it.next(); while (!r.done) r = it.next(); };
  City.prototype.generateGen = function* (seed, startYear, opts) {
    const W = this.W, H = this.H, N = this.N, ds = (opts && opts.densityScale) || 1;
    this.seed = seed;
    // 各局独立持有随年代变化的片区规划。
    this.buildArea = D.buildArea || null;
    this.regions = D.regions.concat([D.defaultRegion]).map(function (r) {
      const rg = { ...r };
      if (Array.isArray(rg.open)) { rg.openMonth = rg.open[1] || 1; rg.open = rg.open[0]; }
      rg.openYm = Number.isFinite(rg.open) ? U.ymIndex(rg.open, rg.openMonth || 1) : Infinity;
      return rg;
    });
    this.regionOpen = new Uint8Array(this.regions.length);
    this.regionOpenDate = this.regions.map(function () { return null; });
    for (let k = 0; k < this.regions.length; k++) {
      const rg = this.regions[k];
      if (rg.openYm <= U.ymIndex(startYear, 1)) { this.regionOpen[k] = 1; this.regionOpenDate[k] = [startYear, 1]; }
    }
    this.lu = new Uint8Array(N);
    this.plan = new Uint8Array(N);
    this.pop = new Float32Array(N);
    this.jobs = new Float32Array(N);
    this.bh = new Float32Array(N);
    this.street = new Uint8Array(N);
    this.protectedId = new Int16Array(N);
    this.taken = new Float32Array(N);
    this.urbanYear = new Uint16Array(N);
    this.isPark = new Uint8Array(N);
    this.landmarkOn = new Uint8Array(D.landmarks.length);
    this.terrainYear = startYear;   // 历史海岸线：此年份之后才形成的填海土地仍按水域处理
    this.buildTerrain();
    yield;

    // 规划用地
    const airportK = this.regions.findIndex(function (r) { return r.id === 'airport'; });
    for (let c = 0; c < N; c++) {
      if (this.waterD[c] < 0 && this.landFrac[c] < 0.5) { this.plan[c] = LU.WATER; this.lu[c] = LU.WATER; continue; }
      if (this.regions[this.region[c]].scenic) { this.plan[c] = LU.HILL; this.lu[c] = LU.HILL; continue; }
      this.plan[c] = this.planFor(c);
      this.lu[c] = LU.RURAL;
      // 公园，或整体保留为绿地的区域（如湿地公园）
      if (D.airport && D.airport.runwayExt && this.region[c] === airportK && startYear < D.airport.closeYear) this.lu[c] = LU.AIRPORT;
      else if (this.parkCov[c] >= 0.45 || this.regions[this.region[c]].park) { this.plan[c] = LU.PARK; this.lu[c] = LU.PARK; this.isPark[c] = 1; }
      else if (D.airport && this.region[c] === airportK && startYear < D.airport.closeYear) this.lu[c] = LU.AIRPORT;
    }
    this.activateLandmarks(startYear);
    yield;

    // 开局人口与就业（估算）
    const hills = this.hillLimits();
    let sumP = 0, sumJ = 0;
    for (let c = 0; c < N; c++) {
      if ((c & 4095) === 4095) yield;
      const L = this.lu[c];
      if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT) continue;
      if (this.regions[this.region[c]].empty) continue;   // empty（v2.8）：境外土地和不开放的管制用地，没有人口和岗位，也不吸引出行
      const i = c % W, j = (c / W) | 0, cx = i + 0.5, cy = j + 0.5;
      let p = D.rural.pop, jb = D.rural.jobs;
      // 扩图的新增范围可以单独压低乡村底数（v2.9，rural.out = { box: [x, y, 宽, 高]（原范围）, k: 倍率 }）：原范围的底数按市区校准，放到新增的远郊会偏高
      const rOut = D.rural.out;
      if (rOut && (i < rOut.box[0] || j < rOut.box[1] || i >= rOut.box[0] + rOut.box[2] || j >= rOut.box[1] + rOut.box[3])) { p *= rOut.k; jb *= rOut.k; }
      for (const ct of D.centers) {
        const d = U.dist(cx, cy, ct.x, ct.y) / (ct.r * 4);
        const w = Math.exp(-d * d);
        p += ct.pop * w; jb += ct.jobs * w;
      }
      p *= 0.7 + 0.6 * U.fbm(cx * 0.3, cy * 0.3, seed + 3);
      jb *= 0.65 + 0.7 * U.hash2(i, j, seed + 5);
      // 林地与未开放区域人口较少
      p *= 1 - 0.6 * this.wood[c]; jb *= 1 - 0.6 * this.wood[c];
      p *= hills.homes[c]; jb *= hills.jobs[c];
      const urban = (p + jb) * ds > 2600;
      if (urban && L !== LU.LANDMARK) {
        this.lu[c] = this.plan[c];
        const f = luSplit(this.lu[c]);
        p *= f[0]; jb *= f[1];
        this.street[c] = 1; this.urbanYear[c] = startYear;
      }
      if (L === LU.LANDMARK) { const lm = D.landmarks[this.protectedId[c] - 1]; if (lm && lm.kind === 'campus') { p *= 0.5; } else { p = 0; jb *= 0.3; } this.street[c] = 1; }
      const lf = this.landFrac[c];
      this.pop[c] = p * CELL_KM2 * lf; this.jobs[c] = jb * CELL_KM2 * lf;
      sumP += this.pop[c]; sumJ += this.jobs[c];
    }
    const tP = U.interp(CFG.growth.popCurve, startYear), tJ = tP * U.interp(CFG.growth.jobsRatio, startYear);
    const SC = CM.Juris && CM.Juris.sideCurves ? CM.Juris.sideCurves(startYear) : null, JS = SC ? CM.Juris.cells(this) : null;
    if (SC) {   // 两城各按自己的曲线（v3.9）
      const sp = new Float64Array(SC.length), sj = new Float64Array(SC.length);
      for (let c = 0; c < N; c++) { sp[JS[c]] += this.pop[c]; sj[JS[c]] += this.jobs[c]; }
      for (let c = 0; c < N; c++) { const k = JS[c]; this.pop[c] *= sp[k] > 0 ? SC[k].pop / sp[k] : 0; this.jobs[c] *= sj[k] > 0 ? SC[k].jobs / sj[k] : 0; }
    } else for (let c = 0; c < N; c++) { this.pop[c] *= tP / sumP; this.jobs[c] *= tJ / sumJ; }
    this.capDensity(startYear, JS);
    if (CM.GEO?.initialBlocks && !opts?.deferGraphs) this.seedExistingBlocks(false);
    for (let c = 0; c < N; c++) this.bh[c] = this.heightFor(c, startYear);
    yield;

    // 道路格网顶点（规则方格；真实道路在其上近似通行，绘制使用真实线形）
    this.vx = new Float32Array(this.V); this.vy = new Float32Array(this.V);
    for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) { const v = j * this.VW + i; this.vx[v] = i; this.vy[v] = j; }

    // 道路格网
    const nH = (H + 1) * W, nV = H * (W + 1), nD = H * W;
    this.nE = [nH, nV, nD, nD];
    this.eOff = [0, nH, nH + nV, nH + nV + nD];
    const nTot = nH + nV + 2 * nD;
    this.eArt = new Uint8Array(nTot);   // 规划道路等级
    this.eName = new Uint16Array(nTot);
    this.eCls = new Uint8Array(nTot);   // 最终等级
    this.eBlock = new Uint8Array(nTot); // 跨水
    for (let e = 0; e < nTot; e++) { this.eBlock[e] = this.edgeBlock(e); if ((e & 16383) === 16383) yield; }
    this.buildRoadGroups();
    yield;
    if (!opts?.deferRoads) {
      yield* this.applyRoadsGen(startYear);
      this.updateStreets();
    }
    yield;
    if(!opts||!opts.deferGraphs)yield* this.buildGraphsGen();
    this.version++; this.geoVer++;
  };

  // 稀疏街区表，每三项为格号、常住人口、岗位。只填未使用的既有聚落，按原总量分配。
  // 与普通街区共用路网、出行和绘制逻辑。月结不读取源表，也不对已拆迁街区补建。
  City.prototype.seedExistingBlocks = function (restore) {
    const cells = [], rows = CM.GEO.initialBlocks;
    let addP = 0, addJ = 0;
    for (const rg of this.regions) {
      const a = rows[rg.id];
      if (!a || !rg.empty) continue;
      for (let i = 0; i < a.length; i += 3) {
        const c = a[i];
        if (this.regions[this.region[c]] !== rg || !this.regionOpen[this.region[c]] ||
            this.lu[c] !== LU.RURAL || this.landFrac[c] < .5 || this.isPark[c] ||
            this.protectedId[c] || this.street[c] || this.pop[c] || this.jobs[c] || this.taken[c] >= .85) continue;
        const p = a[i+1] * (1-this.taken[c]), j = a[i+2] * (1-this.taken[c]);
        cells.push(c,p,j);
        addP += p; addJ += j;
      }
    }
    if (!cells.length) return;
    const total = this.totals();
    const kp = Math.min(1, total.pop / Math.max(1,addP)), kj = Math.min(1, total.jobs / Math.max(1,addJ));
    const keepP = 1 - addP * kp / Math.max(1,total.pop), keepJ = 1 - addJ * kj / Math.max(1,total.jobs);
    for (let c = 0; c < this.N; c++) {
      this.pop[c] *= keepP; this.jobs[c] *= keepJ;
    }
    for (let i = 0; i < cells.length; i += 3) {
      const c = cells[i];
      this.pop[c] = cells[i+1] * kp; this.jobs[c] = cells[i+2] * kj;
      this.street[c] = 1; this.urbanYear[c] = CFG.START.y;
      this.lu[c] = this.plan[c] = this.jobs[c] > this.pop[c] * .36 ? LU.MIX : LU.RES;
      if (restore) this.bh[c] = this.heightFor(c, CFG.START.y);
    }
  };

  function luSplit(L) {
    switch (L) {
      case LU.RES: return [1.25, 0.35];
      case LU.COM: return [0.35, 1.6];
      case LU.IND: return [0.25, 1.35];
      case LU.INST: return [0.55, 0.9];
      default: return [1, 1];
    }
  }

  // 规划用地：按所在区域的用地配方随机选取，并用低频噪声让同类用地成片（确定性，填海后的新土地复用）
  // 历史城区（v2.6，机制见 traits.js）：区域的 heritage 标记（1，只能走地下、造价更高）与地标周围的地下保护范围（D.heritage.guards，2，更贵）。
  // 只由地图数据决定，不进存档。
  // 水面过半的格：整片水面（四邻连通）都在历史城区区域内的湖泊算历史城区（如北京旧城的什刹海、北海、中南海，现实中同属旧城保护范围，
  // 以前排除在外，选址时湖面成了一块块虚线方框的“漏洞”）；流出历史城区的江河不算（如泰晤士河，可以架桥跨越）
  City.prototype.buildHeritage = function () {
    this.heritage = null; const H = D.heritage; if (!H) return;
    const W = this.W, HH = this.H, a = new Uint8Array(this.N), R = this.regions, lm = this.landMax;
    for (let c = 0; c < this.N; c++) if (R[this.region[c]].heritage && lm[c] >= 0.5) a[c] = 1;
    const seen = new Uint8Array(this.N);
    for (let s = 0; s < this.N; s++) {
      if (seen[s] || lm[s] >= 0.5 || !R[this.region[s]].heritage) continue;
      const comp = [s], st = [s]; let inside = true; seen[s] = 1;
      while (st.length) {
        const q = st.pop(), x = q % W, y = (q / W) | 0;
        if (!R[this.region[q]].heritage) inside = false;
        if (x > 0 && !seen[q - 1] && lm[q - 1] < 0.5) { seen[q - 1] = 1; st.push(q - 1); comp.push(q - 1); }
        if (x + 1 < W && !seen[q + 1] && lm[q + 1] < 0.5) { seen[q + 1] = 1; st.push(q + 1); comp.push(q + 1); }
        if (y > 0 && !seen[q - W] && lm[q - W] < 0.5) { seen[q - W] = 1; st.push(q - W); comp.push(q - W); }
        if (y + 1 < HH && !seen[q + W] && lm[q + W] < 0.5) { seen[q + W] = 1; st.push(q + W); comp.push(q + W); }
      }
      if (inside) for (const q of comp) a[q] = 1;
    }
    this.heritageGuards = [];
    const a2 = function (q) { a[q] = 2; };
    for (const g of H.guards || []) {
      if (g.wall) {   // 城墙：线位两侧 r 格内（陆地）
        const w = (D.walls || []).find(function (x) { return x.id === g.wall; }); if (!w) continue;
        this.heritageGuards.push({ lines: w.lines, r: g.r, name: g.name || w.name });
        for (const L of w.lines) for (let k = 0; k + 1 < L.length; k++) {
          const a = L[k], b = L[k + 1], i0 = Math.floor(Math.min(a[0], b[0]) - g.r - 1), i1 = Math.ceil(Math.max(a[0], b[0]) + g.r + 1), j0 = Math.floor(Math.min(a[1], b[1]) - g.r - 1), j1 = Math.ceil(Math.max(a[1], b[1]) + g.r + 1);
          for (let j = Math.max(0, j0); j <= Math.min(HH - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(W - 1, i1); i++) if (U.distToSeg(i + 0.5, j + 0.5, a[0], a[1], b[0], b[1]) <= g.r && this.landMax[j * W + i] >= 0.5) a2(j * W + i);
        }
        continue;
      }
      const lm = D.landmarks.find(function (l) { return l.id === g.lm; }); if (!lm) continue;
      this.heritageGuards.push({ x: lm.x, y: lm.y, r: g.r, name: g.name || lm.name });
      const r = Math.ceil(g.r + 1), i0 = Math.floor(lm.x), j0 = Math.floor(lm.y);
      for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) { if (i < 0 || j < 0 || i >= W || j >= this.H) continue; if (U.dist(i + 0.5, j + 0.5, lm.x, lm.y) <= g.r && this.landMax[j * W + i] >= 0.5) a[j * W + i] = 2; }
    }
    this.heritage = a;
  };
  City.prototype.heritageName = function (c) {
    const x = c % this.W + 0.5, y = ((c / this.W) | 0) + 0.5;
    const g = (this.heritageGuards || []).find(function (q) { return q.lines ? q.lines.some(function (L) { for (let k = 0; k + 1 < L.length; k++) if (U.distToSeg(x, y, L[k][0], L[k][1], L[k + 1][0], L[k + 1][1]) <= q.r) return true; return false; }) : U.dist(x, y, q.x, q.y) <= q.r; });
    return g && this.heritage[c] === 2 ? g.name : String(this.regions[this.region[c]].name).replace(/（.*）/, '');
  };
  // 片区规划随年代改变（v2.6，码头关闭后改作商务区，D.replan）：之后这里长出的是办公楼。keepLu 为读档时（用地已从存档恢复）只重建规划，不覆盖实际用地
  City.prototype.applyReplan = function (year, keepLu) {
    const list = D.replan; if (!list) return [];
    const done = this._replan || (this._replan = {}), out = [];
    list.forEach(function (e, i) {
      if (done[i] || year < e.year) return;
      done[i] = 1;
      const k = this.regions.findIndex(function (r) { return r.id === e.region; }); if (k < 0) return;
      const rg = this.regions[k];
      rg.plan = e.plan; if (e.maxHeight) rg.maxHeight = e.maxHeight;
      out.push(e);
      for (let c = 0; c < this.N; c++) {
        if (this.region[c] !== k || this.plan[c] === LU.WATER || this.plan[c] === LU.PARK || this.plan[c] === LU.HILL || this.plan[c] === LU.AIRPORT) continue;
        const p = this.planFor(c); this.plan[c] = p;
        if (!keepLu && this.lu[c] === LU.IND) { this.lu[c] = p; this.dirty.add(c); }
      }
    }, this);
    return out;
  };
  City.prototype.planFor = function (c) {
    const W = this.W, i = c % W, j = (c / W) | 0, rg = this.regions[this.region[c]];
    const planName = rg.plan || 'res', dist = D.plans[planName] || D.plans.res;
    const r = U.hash2(i, j, this.seed + 7);
    let acc = 0, pick = LU.RES;
    for (const key in dist) { acc += dist[key]; if (r <= acc) { pick = PLAN_KEYS[key]; break; } }
    const nz = U.noise2((i + 0.5) * 0.22, (j + 0.5) * 0.22, this.seed + 11);
    if (planName !== 'cbd' && nz > 0.72 && dist.COM) pick = LU.COM;
    else if (nz < 0.18 && dist.IND) pick = LU.IND;
    return pick;
  };
  // 历史海岸线：D.reclaim 为后来形成的填海土地（多边形，格坐标）。year 大于当前地形年份的仍按水域处理
  City.prototype.reclaimFeats = function (pendingOnly) {
    const out = [], self = this;
    (D.reclaim || []).forEach(function (r, k) {
      if (pendingOnly && r.year <= self.terrainYear) return;
      // holes（v2.8）：填海范围里本来就有的小岛，一开局就是陆地
      if (!r._f) { const p = new Float32Array([].concat.apply([], r.poly)); r._f = { name: r.name, rings: [{ outer: true, p: p }].concat((r.holes || []).map(function (h) { return { outer: false, p: new Float32Array([].concat.apply([], h)) }; })), bbox: CM.Geo.bbox(p), k: k }; }
      out.push(r._f);
    });
    return out;
  };
  // 填海范围的实际水面（v2.1）：数据中的填海多边形是手绘的近似范围，整片画成水面会盖住本来就是陆地的山林与旧街区。
  // 只保留多边形内「现代为陆地、不是旧陆地上的林地、离现代水面不超过约 2.5 km、且与现代水面连通」的部分，再平滑边缘。
  // 结果按子像素栅格缓存（确定性，只依赖地图数据）：
  //   mask：Uint16Array(FW*FH)，填海土地像素为 60001+k（全部填海项，不论是否已成陆）
  //   parts[k]：{ k, bbox, fill: [Float32Array 多边形…]（格坐标，含相邻的现代水面，便于无缝衔接）, edge: Float32Array 岸线线段 [x0,y0,x1,y1,…] }
  City.prototype.reclaimGeom = function () {
    if (this._rcg) return this._rcg;
    const Geo = CM.Geo, FW = this.FW, FH = this.FH, S = FS, list = D.reclaim || [];
    const mask = new Uint16Array(FW * FH), parts = [];
    this._rcg = { mask: mask, parts: parts };
    if (!list.length) return this._rcg;
    const w0 = new Uint8Array(FW * FH);
    Geo.fill(w0, FW, FH, S, Geo.water);
    Geo.waterLines.forEach(function (l) { Geo.stroke(w0, FW, FH, S, l.p, Math.max(l.w / 2, 0.025), 1, null, D.keepGrid && D.seam); });
    const wd = new Uint8Array(FW * FH);
    Geo.fill(wd, FW, FH, S, Geo.woods); Geo.fill(wd, FW, FH, S, Geo.reserves);
    const sdf = Geo.sdf(w0, FW, FH), DMAX = 10 * S, loc = new Uint8Array(FW * FH);
    const self = this, fields = [];
    list.forEach(function (r, k) {
      const f = self.reclaimFeats(false)[k];
      const bb = f.bbox, x0 = Math.max(0, Math.floor(bb[0] * S) - 16), y0 = Math.max(0, Math.floor(bb[1] * S) - 16);
      const x1 = Math.min(FW - 1, Math.ceil(bb[2] * S) + 16), y1 = Math.min(FH - 1, Math.ceil(bb[3] * S) + 16);
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      Geo.fill(loc.fill(0), FW, FH, S, [f]);   // 多边形栅格（全图尺寸的扫描线填充，只读局部）
      // 旧陆地上的林地：与多边形外的林地连成一片的（如香港的山体）；完全在多边形内的林地是填海土地上的公园（如东京葛西临海公园），仍按填海处理
      const old = new Uint8Array(bw * bh), ost = [];
      // 只沿陆地上的林地连通（自然保护区的范围常延伸到海面，如葛西的湿地，不能借此把海中小岛连成旧陆地）
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const i = (y + y0) * FW + x + x0; if (wd[i] && !w0[i] && !loc[i]) { old[y * bw + x] = 1; ost.push(y * bw + x); } }
      while (ost.length) {
        const q = ost.pop(), x = q % bw, y = (q / bw) | 0;
        const nb = [x > 0 ? q - 1 : -1, x < bw - 1 ? q + 1 : -1, y > 0 ? q - bw : -1, y < bh - 1 ? q + bw : -1];
        for (const n of nb) { if (n < 0 || old[n]) continue; const gi = ((n / bw) | 0) * FW + y0 * FW + (n % bw) + x0; if (wd[gi] && !w0[gi]) { old[n] = 1; ost.push(n); } }
      }
      const keep = new Uint8Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const i = (y + y0) * FW + x + x0;
        if (loc[i] && !w0[i] && !old[y * bw + x] && (r.far || sdf[i] <= DMAX)) keep[y * bw + x] = 1;
      }
      // 与现代水面连通（从紧邻水面的保留像素出发泛洪）
      const seen = new Uint8Array(bw * bh), st = [];
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const q = y * bw + x; if (!keep[q]) continue;
        const gx = x + x0, gy = y + y0;
        if ((gx > 0 && w0[gy * FW + gx - 1]) || (gx < FW - 1 && w0[gy * FW + gx + 1]) || (gy > 0 && w0[(gy - 1) * FW + gx]) || (gy < FH - 1 && w0[(gy + 1) * FW + gx])) { seen[q] = 1; st.push(q); }
      }
      while (st.length) {
        const q = st.pop(), x = q % bw, y = (q / bw) | 0;
        const nb = [x > 0 ? q - 1 : -1, x < bw - 1 ? q + 1 : -1, y > 0 ? q - bw : -1, y < bh - 1 ? q + bw : -1];
        for (const n of nb) if (n >= 0 && keep[n] && !seen[n]) { seen[n] = 1; st.push(n); }
      }
      // 平滑场：保留像素为 1，紧邻保留像素（6 像素内）的现代水面也为 1（岸线只出现在旧海岸一侧）
      let v = new Float32Array(bw * bh);
      for (let q = 0; q < bw * bh; q++) if (seen[q]) v[q] = 1;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const q = y * bw + x; if (v[q] || !w0[(y + y0) * FW + x + x0]) continue;
        let near = false;
        for (let dy = -6; dy <= 6 && !near; dy++) for (let dx = -6; dx <= 6; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < bw && yy < bh && seen[yy * bw + xx]) { near = true; break; } }
        if (near) v[q] = 1;
      }
      // 手绘多边形的直边与尖角：多次平均磨圆，再叠加低频噪声，让旧海岸线有自然的曲折（只在过渡带内起作用）
      for (let pass = 0; pass < 6; pass++) {
        const o = new Float32Array(bw * bh);
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
          let s = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) { n++; continue; } s += v[yy * bw + xx]; n++; }
          o[y * bw + x] = s / n;
        }
        v = o;
      }
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const q = y * bw + x, a = v[q];
        if (a <= 0.02 || a >= 0.98 || w0[(y + y0) * FW + x + x0]) continue;
        const gx = x + x0, gy = y + y0;
        const nz = U.noise2(gx * 0.07, gy * 0.07, 7 + k) * 0.65 + U.noise2(gx * 0.2, gy * 0.2, 19 + k) * 0.35 - 0.5;
        v[q] = a + nz * 1.1 * 4 * a * (1 - a);
      }
      // 平滑不能把水面推出多边形或推上林地（如启德跑道这样紧贴填海区的窄条陆地）
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const i = (y + y0) * FW + x + x0;
        if (!w0[i] && (!loc[i] || old[y * bw + x])) v[y * bw + x] = Math.min(v[y * bw + x], 0.45);
      }
      let any = false;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const i = (y + y0) * FW + x + x0;
        if (v[y * bw + x] >= 0.5 && !w0[i]) { mask[i] = 60001 + k; any = true; }
      }
      fields[k] = any ? { v: v, x0: x0, y0: y0, bw: bw, bh: bh } : null;
    });
    // 并入某填海项：该像素成为填海土地；它与周围 2 像素内的现代水面都并入水面场，不在海中留下岸线
    const absorb = function (q, id) {
      const F = fields[id - 60001]; if (!F) return false;
      const x = q % FW - F.x0, y = ((q / FW) | 0) - F.y0;
      if (x < 0 || y < 0 || x >= F.bw || y >= F.bh) return false;
      mask[q] = id;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= F.bw || yy >= F.bh) continue;
        if ((dx || dy) && !w0[(yy + F.y0) * FW + xx + F.x0]) continue;
        F.v[yy * F.bw + xx] = 1;
      }
      return true;
    };
    // 伸入填海前水面的细长陆地（防波堤、河口导堤、码头栈桥）：9×9 邻域内七成以上是水、一成五以上是尚未成陆的填海水面，
    // 一并归入其中最多的填海项。宽度在 6 像素（约 350 m）以上的陆地（如启德的旧跑道）不受影响
    // 只处理与大片陆地相连的部分（小岛按下面的碎片规则处理，主要临外海的小岛如旧台场炮台保持原状）
    const lab = new Int32Array(FW * FH), sizes = [0];
    for (let i0 = 0, stk = []; i0 < FW * FH; i0++) {
      if (w0[i0] || mask[i0] || lab[i0]) continue;
      const L = sizes.length; let n = 0; stk.push(i0); lab[i0] = L;
      while (stk.length) {
        const q = stk.pop(); n++;
        const x = q % FW;
        if (x > 0 && !lab[q - 1] && !w0[q - 1] && !mask[q - 1]) { lab[q - 1] = L; stk.push(q - 1); }
        if (x < FW - 1 && !lab[q + 1] && !w0[q + 1] && !mask[q + 1]) { lab[q + 1] = L; stk.push(q + 1); }
        if (q >= FW && !lab[q - FW] && !w0[q - FW] && !mask[q - FW]) { lab[q - FW] = L; stk.push(q - FW); }
        if (q < FW * (FH - 1) && !lab[q + FW] && !w0[q + FW] && !mask[q + FW]) { lab[q + FW] = L; stk.push(q + FW); }
      }
      sizes.push(n);
    }
    for (let pass = 0; pass < 2; pass++) {
      const add = [];
      fields.forEach(function (F) {
        if (!F) return;
        for (let y = 0; y < F.bh; y++) for (let x = 0; x < F.bw; x++) {
          const gx = x + F.x0, gy = y + F.y0, i = gy * FW + gx;
          if (w0[i] || mask[i] || sizes[lab[i]] <= 200 || gx < 4 || gy < 4 || gx >= FW - 4 || gy >= FH - 4) continue;
          let wet = 0, pend = 0, id = 0, cnt = null;
          for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const j = i + dy * FW + dx, m = mask[j];
            if (m) { wet++; pend++; if (!cnt) cnt = new Map(); cnt.set(m, (cnt.get(m) || 0) + 1); } else if (w0[j]) wet++;
          }
          if (wet < 57 || pend < 12) continue;
          let best = -1; cnt.forEach(function (c, m) { if (c > best) { best = c; id = m; } });
          add.push(i, id);
        }
      });
      if (!add.length) break;
      for (let a = 0; a < add.length; a += 2) if (!mask[add[a]]) absorb(add[a], add[a + 1]);
    }
    // 海上的陆地碎片：填海范围旁边的小块现代陆地（之后修的码头、防波堤、人工海滩，或相邻两个填海范围之间的缝隙），
    // 一并归入相邻的填海项，成陆前同样是海面。主要与外海相接的小岛（如东京的旧台场炮台）不受影响
    const seen = new Uint8Array(FW * FH), comp = [], st = [];
    for (let i0 = 0; i0 < FW * FH; i0++) {
      if (w0[i0] || mask[i0] || seen[i0]) continue;
      comp.length = 0; st.length = 0; st.push(i0); seen[i0] = 1;
      let big = false, edge = false, tR = 0, tM = 0;
      const touch = new Map();
      while (st.length) {
        const q = st.pop(); comp.push(q);
        if (comp.length > 200) big = true;
        const x = q % FW, y = (q / FW) | 0;
        if (x === 0 || y === 0 || x === FW - 1 || y === FH - 1) edge = true;
        const nb = [x > 0 ? q - 1 : -1, x < FW - 1 ? q + 1 : -1, y > 0 ? q - FW : -1, y < FH - 1 ? q + FW : -1];
        for (const n of nb) {
          if (n < 0) continue;
          if (mask[n]) { tR++; touch.set(mask[n], (touch.get(mask[n]) || 0) + 1); }
          else if (w0[n]) tM++;
          else if (!seen[n]) { seen[n] = 1; st.push(n); }
        }
      }
      if (big || edge || !tR || tR < 0.25 * (tR + tM)) continue;
      let id = 0, best = -1;
      touch.forEach(function (c, m) { if (c > best) { best = c; id = m; } });
      for (const q of comp) absorb(q, id);
    }
    // 旧跑道不是后来才形成的码头碎片：现代绿地与平滑吸收不能把历史上已有的跑道误算为待填海水面。
    const ap = D.airport, rw = ap && ap.runway, oldEnd = ap && ap.runwayExt && ap.runwayExt.end;
    if (rw && oldEnd) {
      const a = rw[0], b = oldEnd, dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
      for (let y = Math.max(0, Math.floor((Math.min(a[1], b[1]) - 0.5) * S)); y < Math.min(FH, Math.ceil((Math.max(a[1], b[1]) + 0.5) * S)); y++) {
        for (let x = Math.max(0, Math.floor((Math.min(a[0], b[0]) - 0.5) * S)); x < Math.min(FW, Math.ceil((Math.max(a[0], b[0]) + 0.5) * S)); x++) {
          const i = y * FW + x, px = (x + 0.5) / S, py = (y + 0.5) / S, t = ((px - a[0]) * dx + (py - a[1]) * dy) / len2;
          if (w0[i] || t < 0 || t > 1 || U.distToSeg(px, py, a[0], a[1], b[0], b[1]) > 0.5) continue;
          mask[i] = 0;
          for (const F of fields) if (F && x >= F.x0 && y >= F.y0 && x < F.x0 + F.bw && y < F.y0 + F.bh) {
            const q = (y - F.y0) * F.bw + x - F.x0; F.v[q] = Math.min(F.v[q], 0.45);
          }
        }
      }
    }
    list.forEach(function (r, k) {
      const F = fields[k];
      if (!F) { parts[k] = null; return; }
      parts[k] = Object.assign({ k: k }, contour(F.v, F.bw, F.bh, F.x0, F.y0, S, function (x, y) { return w0[(y + F.y0) * FW + x + F.x0]; }));
    });
    return this._rcg;
  };
  // 插值等值线（阈值 0.5）：采样点为子像素中心。填充为逐行合并的整格矩形加边界格多边形，岸线为线段；
  // 四角都是现代水面的格不出岸线（平滑场在水中的过渡只影响同色填充，不能画出海中的岸线）
  function contour(v, bw, bh, x0, y0, S, wet) {
    const fill = [], edge = [], T = 0.5;
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    const X = function (x) { return (x0 + x + 0.5) / S; }, Y = function (y) { return (y0 + y + 0.5) / S; };
    for (let y = 0; y + 1 < bh; y++) {
      let run = -1;
      for (let x = 0; x + 1 <= bw; x++) {
        const full = x + 1 < bw && v[y * bw + x] >= T && v[y * bw + x + 1] >= T && v[(y + 1) * bw + x] >= T && v[(y + 1) * bw + x + 1] >= T;
        if (full) { if (run < 0) run = x; continue; }
        if (run >= 0) { fill.push(new Float32Array([X(run), Y(y), X(x), Y(y), X(x), Y(y + 1), X(run), Y(y + 1)])); run = -1; }
        if (x + 1 >= bw) break;
        const c = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]], val = c.map(function (p) { return v[p[1] * bw + p[0]]; });
        if (val.every(function (a) { return a < T; })) continue;
        const pts = [], cross = [];
        for (let e = 0; e < 4; e++) {
          const a = c[e], b = c[(e + 1) % 4], va = val[e], vb = val[(e + 1) % 4];
          if (va >= T) pts.push(X(a[0]), Y(a[1]));
          if ((va >= T) !== (vb >= T)) {
            const t = (T - va) / (vb - va), px = X(a[0] + (b[0] - a[0]) * t), py = Y(a[1] + (b[1] - a[1]) * t);
            pts.push(px, py); cross.push(px, py);
          }
        }
        if (pts.length >= 6) fill.push(new Float32Array(pts));
        if (!(wet(x, y) && wet(x + 1, y) && wet(x, y + 1) && wet(x + 1, y + 1))) for (let q = 0; q + 3 < cross.length; q += 4) edge.push(cross[q], cross[q + 1], cross[q + 2], cross[q + 3]);
      }
    }
    for (const p of fill) for (let q = 0; q < p.length; q += 2) { if (p[q] < bx0) bx0 = p[q]; if (p[q] > bx1) bx1 = p[q]; if (p[q + 1] < by0) by0 = p[q + 1]; if (p[q + 1] > by1) by1 = p[q + 1]; }
    return { fill: fill, edge: new Float32Array(edge), bbox: [bx0, by0, bx1, by1] };
  }
  // 尚未成陆的填海范围（平滑后的实际水面，供绘制与线路图使用）：要素格式同 Geo.water（rings 为多边形），另带岸线 edge
  City.prototype.reclaimWater = function () {
    if (!D.reclaim || !D.reclaim.length) return [];
    if (this._reclaimWater && this._reclaimWater.year === this.terrainYear) return this._reclaimWater.features;
    const g = this.reclaimGeom(), out = [], self = this;
    (D.reclaim || []).forEach(function (r, k) {
      if (r.year <= self.terrainYear) return;
      const p = g.parts[k]; if (!p) return;
      if (!p.feat) p.feat = { rings: p.fill.map(function (a) { return { outer: true, p: a }; }), bbox: p.bbox, edge: p.edge, k: k };
      out.push(p.feat);
    });
    this._reclaimWater = { year: this.terrainYear, features: out };
    return out;
  };
  // 水域栅格（值为水体序号：面 1…，线 30001…，尚未填海的海域 60001…）、有符号距离场与每格陆地比例
  City.prototype.buildWater = function () {
    const Geo = CM.Geo, W = this.W, H = this.H, N = this.N, FW = this.FW, FH = this.FH;
    const wm = new Uint16Array(FW * FH);
    Geo.fill(wm, FW, FH, FS, Geo.water, function (f, i) { return i + 1; });
    Geo.waterLines.forEach(function (l, i) { Geo.stroke(wm, FW, FH, FS, l.p, Math.max(l.w / 2, 0.025), 30001 + i, null, D.keepGrid && D.seam); });
    if (!this.landMax) { const cov0 = Geo.coverage(wm, FW, FS, W, H); this.landMax = new Float32Array(N); for (let c = 0; c < N; c++) this.landMax[c] = 1 - cov0[c]; }   // 现代陆地（含全部填海）
    // 尚未成陆的填海范围按平滑后的实际水面（reclaimGeom）计入
    if ((D.reclaim || []).some((r) => r.year > this.terrainYear)) {
      const rm = this.reclaimGeom().mask, rc = D.reclaim;
      for (let i = 0; i < rm.length; i++) if (rm[i] && !wm[i] && rc[rm[i] - 60001].year > this.terrainYear) wm[i] = rm[i];
    }
    this.wmask = wm;
    this.wsdf = Geo.sdf(wm, FW, FH);
    const wcov = Geo.coverage(wm, FW, FS, W, H);
    this.landFrac = new Float32Array(N); this.waterD = new Float32Array(N);
    for (let c = 0; c < N; c++) { this.landFrac[c] = 1 - wcov[c]; this.waterD[c] = this.waterDistAt(c % W + 0.5, ((c / W) | 0) + 0.5); }
  };
  // 运营中的机场范围（数据中的 airport 区域，关闭前）
  City.prototype.isAirportCell = function (c, year) {
    if (!D.airport || year > D.airport.closeYear) return false;   // 关闭当年由 game.js 按月份统一转为普通用地
    const rg = this.regions[this.region[c]];
    return !!rg && rg.id === 'airport';
  };
  // 系统填海：到达年份的填海土地成陆。更新水域、陆地比例、建筑避让、道路跨水标记与新土地的用地；
  // keepLu 为读档恢复时使用（用地等已从存档恢复，只重建地形）。返回本次成陆的填海项
  City.prototype.applyReclaim = function (year, keepLu) {
    const list = (D.reclaim || []).filter((r) => r.year > this.terrainYear && r.year <= year);
    if (year > this.terrainYear) this.terrainYear = year;
    if (!list.length) return list;
    const N = this.N, FW = this.FW, BW = this.BW, BH = this.BH, Geo = CM.Geo, old = this.landFrac;
    this._lkPrevMask = this._lk ? this._lk.over : null;
    this.buildWater();
    this.terrainVer++;
    const fresh = new Set();
    for (let c = 0; c < N; c++) {
      if (old[c] === this.landFrac[c]) continue;
      this.dirty.add(c);
      if (this.landFrac[c] < 0.5) continue;
      // 风景区内成陆的格与开局时一样作为山林保护（不能留作“陆地上的水域”）
      if (this.regions[this.region[c]].scenic) { if (this.lu[c] === LU.WATER) { this.plan[c] = LU.HILL; this.lu[c] = LU.HILL; fresh.add(c); } continue; }
      // 整体保留为绿地 / 乐园的区域（如竹篙湾迪士尼乐园，v2.2）：成陆后为公园用地，不分配普通住宅与就业
      if (this.regions[this.region[c]].park) { this.plan[c] = LU.PARK; if (this.lu[c] === LU.WATER) { this.lu[c] = LU.PARK; this.isPark[c] = 1; fresh.add(c); } continue; }
      if (this.plan[c] === LU.WATER) this.plan[c] = this.planFor(c);
      // 读档时（keepLu）用地已恢复，通常不会再有“陆地上的水域用地”；若填海年份在新版数据中提前，这里同样补成陆地
      if (this.lu[c] === LU.WATER) { this.lu[c] = this.isAirportCell(c, year) ? LU.AIRPORT : LU.RURAL; fresh.add(c); }   // 机场范围内的填海（如启德跑道延长）成为机场用地
    }
    // 已落成地标场地内刚成陆的格同样受保护（不会变成普通农田再被开发）
    if (fresh.size) for (let k = 0; k < D.landmarks.length; k++) if (this.landmarkOn[k]) this.protectLandmark(k, fresh);
    // 建筑避让：已成陆处去掉水域标记，补上街道
    const wm = this.wmask, bm = this.bmask;
    for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) { const i = y * BW + x; if (bm[i] === 3 && !wm[((y >> 1) * FW) + (x >> 1)]) bm[i] = 0; }
    const free = function (v) { return v === 0; };
    for (const r of list) for (const k of Geo.query(Geo.streetBk, r._f.bbox[0], r._f.bbox[1], r._f.bbox[2], r._f.bbox[3])) Geo.stroke(bm, BW, BH, BS, Geo.streets[k].p, 0.035, 1, free);
    // 道路格网的跨水标记：只重算本次填海范围附近的边（v2.9 性能）。跨水标记只取决于边两端附近的水面，
    // 填海只改变范围内的水面，范围外 3 格以上的边结果不变；以前每次填海都重算全图十几万条边
    const bx = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of list) { const b = r._f && r._f.bbox; if (!b) { bx[0] = -Infinity; bx[1] = -Infinity; bx[2] = Infinity; bx[3] = Infinity; break; } bx[0] = Math.min(bx[0], b[0]); bx[1] = Math.min(bx[1], b[1]); bx[2] = Math.max(bx[2], b[2]); bx[3] = Math.max(bx[3], b[3]); }
    const VW = this.VW, x0 = bx[0] - 3, y0 = bx[1] - 3, x1 = bx[2] + 3, y1 = bx[3] + 3;
    for (let e = 0; e < this.eBlock.length; e++) {
      const uv = this.edgeVerts(e), ax = uv[0] % VW, ay = (uv[0] / VW) | 0;
      if (ax < x0 || ax > x1 || ay < y0 || ay > y1) continue;
      this.eBlock[e] = this.edgeBlock(e);
    }
    // 新土地可能把隔开的片区连起来（v2.2 可建设范围按格计算）：范围有变化的格重画
    const prevLock = this._lkPrevMask;
    if (prevLock) { const now = this.lockState().over; for (let c = 0; c < N; c++) if (prevLock[c] !== now[c]) this.dirty.add(c); }
    this.version++; this.geoVer++;
    return list;
  };
  // 格网边的跨水标记：0 陆地；1 跨越现代水面（快速路、主干道可作为桥梁通行）；
  // 2 位于尚未填海成陆的海面（v2.1）：任何道路都不通行，车辆与行人不会出现在填海前的海上
  City.prototype.edgeBlock = function (e) {
    const uv = this.edgeVerts(e), VW = this.VW;
    const ax = uv[0] % VW, ay = (uv[0] / VW) | 0, bx = uv[1] % VW, by = (uv[1] / VW) | 0, mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (this.waterAt(mx, my) > 60000) return 2;
    return this.waterDistAt(mx, my) < 0.08 || this.crossesRiver(ax, ay, bx, by) ? 1 : 0;
  };

  // 真实地理：水域、绿地、林地、区域（确定性，不随存档保存）
  City.prototype.buildTerrain = function () {
    const Geo = CM.Geo.init(), W = this.W, H = this.H, N = this.N;
    const FW = W * FS, FH = H * FS;
    this.FS = FS; this.FW = FW; this.FH = FH;
    this.buildWater();
    const wm = this.wmask;    // 公园与林地覆盖率
    const pm = new Uint8Array(FW * FH);
    Geo.fill(pm, FW, FH, FS, Geo.parks);
    this.parkCov = Geo.coverage(pm, FW, FS, W, H);
    const wd = new Uint8Array(FW * FH);
    Geo.fill(wd, FW, FH, FS, Geo.woods);
    Geo.fill(wd, FW, FH, FS, Geo.reserves);
    this.wood = Geo.coverage(wd, FW, FS, W, H);
    // 区域：风景区（真实保护区/公园范围）→ 街道 → 所属区 → 外围
    const self = this, regions = this.regions, NONE = 255;
    const rr = new Uint8Array(N).fill(NONE);
    const fillCells = function (feats, k) {
      if (!feats.length) return;
      const tmp = new Uint8Array(N);
      Geo.fill(tmp, W, H, 1, feats);
      for (let c = 0; c < N; c++) if (tmp[c] && rr[c] === NONE) rr[c] = k;
    };
    const polyFeats = function (poly) {
      const polys = typeof poly[0][0] === 'number' ? [poly] : poly;
      return polys.map(function (pl) { const p = new Float32Array([].concat.apply([], pl)); return { rings: [{ outer: true, p: p }], bbox: Geo.bbox(p) }; });
    };
    const fillPoly = function (poly, k) { fillCells(polyFeats(poly), k); };
    const nameOf = name => (name || '').normalize('NFC');
    const hasName = (f, name) => nameOf(f.name) === nameOf(name);
    const streetOf = new Map(), distOf = new Map(), withinK = [];
    regions.forEach(function (rg, k) {
      if (rg.geo) {
        // 风景区 / 公园范围，或按行政界线整体划定（geo.admin：嵌在区里的风景区、开发区等，按区域顺序优先于街道与区）
        // geo.wood（v3.3）：取林地图层里同名的范围（OSM 把风景名胜区画成林地时，如深圳梧桐山）
        const list = rg.geo.reserve ? Geo.reserves.filter(function (f) { return hasName(f, rg.geo.reserve); }) : rg.geo.admin ? Geo.admin.filter(function (f) { return hasName(f, rg.geo.admin); }) : rg.geo.wood ? Geo.woods.filter(function (f) { return hasName(f, rg.geo.wood); }) : Geo.parks.filter(function (f) { return hasName(f, rg.geo.park); });
        fillCells(list, k);
      }
      // 山地风景区按林地覆盖率划定（如香港郊野公园的山体），woodMin 为最低林地覆盖率；
      // woodIn（v3.3）只认这几个区（6、7 级行政区）里的林地，一张图上有两座城市时各自的山地分开划片
      if (rg.woodMin) {
        let inn = null, pin = null;
        if (rg.woodIn) { inn = new Uint8Array(N); Geo.fill(inn, W, H, 1, Geo.admin.filter(function (f) { return (f.level === 6 || f.level === 7) && rg.woodIn.some(name => hasName(f, name)); })); }
        if (rg.woodPoly) { pin = new Uint8Array(N); Geo.fill(pin, W, H, 1, polyFeats(rg.woodPoly)); }
        for (let c = 0; c < N; c++) if (rr[c] === NONE && (!inn || inn[c]) && (!pin || pin[c]) && self.wood[c] >= rg.woodMin && self.landMax[c] >= 0.5) rr[c] = k;
      }
      // 显式多边形（格坐标），可为多个：[[x, y], …] 或 [[[x, y], …], …]；late（v3.3）的多边形放到街道与区之后，只补剩下的格
      if (rg.poly && !rg.late) fillPoly(rg.poly, k);
      if (rg.within) { withinK.push(k); return; }
      for (const s of rg.streets || []) if (!streetOf.has(nameOf(s))) streetOf.set(nameOf(s), k);
      for (const s of rg.district || []) if (!distOf.has(nameOf(s))) distOf.set(nameOf(s), k);
    });
    // 跨越扩图接缝的行政区，只取新增一侧；已有片区保持原边界。
    for (const k of withinK) {
      const rg = regions[k], streets = new Set((rg.streets || []).map(nameOf)), districts = new Set((rg.district || []).map(nameOf));
      const windowMask = new Uint8Array(N), adminMask = new Uint8Array(N);
      Geo.fill(windowMask, W, H, 1, polyFeats(rg.within));
      Geo.fill(adminMask, W, H, 1, Geo.admin.filter(f => f.level === 8 ? streets.has(nameOf(f.name)) :
        (f.level === 6 || f.level === 7) && districts.has(nameOf(f.name))));
      for (let c = 0; c < N; c++) if (rr[c] === NONE && windowMask[c] && adminMask[c]) rr[c] = k;
    }
    for (const f of Geo.admin) if (f.level === 8 && streetOf.has(nameOf(f.name))) fillCells([f], streetOf.get(nameOf(f.name)));
    for (const f of Geo.admin) if ((f.level === 6 || f.level === 7) && distOf.has(nameOf(f.name))) fillCells([f], distOf.get(nameOf(f.name)));   // 区（东京特别区为 7 级）
    // 兜底多边形（late）：行政界线没覆盖到的新填海地划给所属片区（一图两城里决定归哪座城市）
    regions.forEach(function (rg, k) { if (rg.poly && rg.late) fillPoly(rg.poly, k); });
    // 种子划片（v3.0）：数据没有区一级边界的城市（开罗只有省界），其余未划定的格归最近的种子片区（seed 格坐标，seedW 放大或缩小范围）；
    // 写了 seedIn 的种子只认这几个一级行政区里的格，尼罗河两岸分属两省时不会越河划片
    const seeds = [];
    regions.forEach(function (rg, k) { if (rg.seed) seeds.push({ k: k, x: rg.seed[0], y: rg.seed[1], w: rg.seedW || 1, inn: rg.seedIn || null }); });
    if (seeds.length) {
      const adm = new Int16Array(N).fill(-1), anames = [];
      Geo.admin.filter(function (f) { return f.level === 6 || f.level === 7; }).forEach(function (f) {
        const name = nameOf(f.name);
        let a = anames.indexOf(name); if (a < 0) { a = anames.length; anames.push(name); }
        const tmp = new Uint8Array(N); Geo.fill(tmp, W, H, 1, [f]);
        for (let c = 0; c < N; c++) if (tmp[c] && adm[c] < 0) adm[c] = a;
      });
      for (const s of seeds) s.ai = s.inn ? s.inn.map(function (n) { return anames.indexOf(nameOf(n)); }) : null;
      for (let c = 0; c < N; c++) {
        if (rr[c] !== NONE) continue;
        const x = c % W + 0.5, y = ((c / W) | 0) + 0.5; let best = Infinity, bk = -1;
        for (const s of seeds) { if (s.ai && s.ai.indexOf(adm[c]) < 0) continue; const d = ((x - s.x) * (x - s.x) + (y - s.y) * (y - s.y)) / (s.w * s.w); if (d < best) { best = d; bk = s.k; } }
        if (bk >= 0) rr[c] = bk;
      }
    }
    const def = regions.length - 1;
    this.region = new Uint8Array(N);
    for (let c = 0; c < N; c++) this.region[c] = rr[c] === NONE ? def : rr[c];
    if (D.seam) this.seamRegions(D.regionSeam || D.seam);
    this.mergeRegionFragments();
    this.buildHeritage();
    // 区域中心（标注与定位用）与范围
    const sx = new Float64Array(regions.length), sy = new Float64Array(regions.length), sn = new Float64Array(regions.length);
    const bb = regions.map(function () { return [1e9, 1e9, -1e9, -1e9]; });
    const LM = this.landMax;   // 区域范围与标注按现代陆地（含之后的填海）计算
    for (let c = 0; c < N; c++) {
      if (LM[c] < 0.5) continue;
      const k = this.region[c], i = c % W, j = (c / W) | 0;
      sx[k] += i + 0.5; sy[k] += j + 0.5; sn[k]++;
      const b = bb[k]; if (i < b[0]) b[0] = i; if (j < b[1]) b[1] = j; if (i + 1 > b[2]) b[2] = i + 1; if (j + 1 > b[3]) b[3] = j + 1;
    }
    regions.forEach(function (rg, k) {
      // 标注点取离质心最近的本区域格，避免落在别的区域上
      let cx = sn[k] ? sx[k] / sn[k] : W / 2, cy = sn[k] ? sy[k] / sn[k] : H / 2;
      let best = 1e9, bx = cx, by = cy;
      for (let c = 0; c < N; c++) if (self.region[c] === k && LM[c] >= 0.5) { const d = U.dist(c % W + 0.5, ((c / W) | 0) + 0.5, cx, cy); if (d < best) { best = d; bx = c % W + 0.5; by = ((c / W) | 0) + 0.5; } }
      rg.cx = bx; rg.cy = by; rg.bbox = bb[k]; rg.cells = sn[k];
    });
    const ak = regions.findIndex(function (r) { return r.id === 'airport'; });
    this.airportBox = D.airport && ak >= 0 && sn[ak] ? regions[ak].bbox : null;
    // 区名标注位置：所列街道的质心
    this.districtLabels = (D.districtLabels || []).map(function (dl) {
      const feats = Geo.admin.filter(function (f) { return dl[1].indexOf(f.name) >= 0; });
      if (!feats.length) return null;
      const tmp = new Uint8Array(N); Geo.fill(tmp, W, H, 1, feats);
      let x = 0, y = 0, n = 0;
      for (let c = 0; c < N; c++) if (tmp[c] && self.landFrac[c] >= 0.5) { x += c % W + 0.5; y += ((c / W) | 0) + 0.5; n++; }
      return n ? [dl[0], x / n, y / n] : null;
    }).filter(Boolean);
    // 建筑避让栅格：水域、道路、铁路处不放建筑（1 支路，2 干道/铁路，3 水域）
    const BW = W * BS, BH = H * BS;
    this.BS = BS; this.BW = BW; this.BH = BH;
    const bm = new Uint8Array(BW * BH);
    for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) if (wm[((y >> 1) * FW) + (x >> 1)]) bm[y * BW + x] = 3;
    const free = function (v) { return v === 0; }, notWater = function (v) { return v < 2; };
    for (const s of Geo.streets) Geo.stroke(bm, BW, BH, BS, s.p, 0.035, 1, free);
    for (const r of Geo.rail) if (!(r.flags & 2)) Geo.stroke(bm, BW, BH, BS, r.p, 0.07, 2, notWater);
    this.bmask = bm;
  };

  // 有符号水域距离（格）：陆地为正，水面为负
  City.prototype.waterDistAt = function (x, y) {
    const S = this.FS, FW = this.FW, FH = this.FH, d = this.wsdf;
    let fx = x * S - 0.5, fy = y * S - 0.5;
    if (fx < 0) fx = 0; if (fy < 0) fy = 0; if (fx > FW - 1.001) fx = FW - 1.001; if (fy > FH - 1.001) fy = FH - 1.001;
    const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * FW + i;
    const a = d[k] * (1 - u) + d[k + 1] * u, b = d[k + FW] * (1 - u) + d[k + FW + 1] * u;
    return (a * (1 - v) + b * v) / S;
  };
  City.prototype.waterAt = function (x, y) {
    const i = Math.floor(x * this.FS), j = Math.floor(y * this.FS);
    if (i < 0 || j < 0 || i >= this.FW || j >= this.FH) return 0;
    return this.wmask[j * this.FW + i];
  };
  // 窄河道（v2.7 玩家反馈）：只画成线的溪流、水渠、小河（约 12–22 m 宽），附近约 75 m 内没有湖面、河面和海。
  // 水域栅格比这些线粗，紧挨河道的陆地也会被当成水面；地下车站可以从下面过、高架车站可以跨过去
  City.prototype.narrowWaterAt = function (x, y) {
    let line = false;
    for (let r = 0; r <= 0.3001; r += 0.1) for (let a = 0; a < (r ? 12 : 1); a++) {
      const t = a / 12 * Math.PI * 2, id = this.waterAt(x + Math.cos(t) * r, y + Math.sin(t) * r);
      if (!id) continue;
      if (id <= 30000 || id > 60000) return false;
      line = true;
    }
    return line;
  };
  City.prototype.crossesRiver = function (ax, ay, bx, by) {
    const L = U.dist(ax, ay, bx, by), n = Math.max(1, Math.ceil(L * this.FS));
    for (let k = 0; k <= n; k++) { const t = k / n; if (this.waterAt(ax + (bx - ax) * t, ay + (by - ay) * t)) return true; }
    return false;
  };
  // seaZones（v2.8）：同一片海面在不同水域有不同的名字
  function seaZone(x, y) {
    for (const z of D.seaZones || []) { let ins = false; for (let i = 0, j = z.poly.length - 1; i < z.poly.length; j = i++) { const a = z.poly[i], b = z.poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } if (ins) return z.name; }
    return null;
  }
  // 某处水体的名称：没有名字的水面算作本城主要河流；没有名字的小河道（只画成线）先找附近有名字的水体，找不到就叫「河道」
  //（v2.7 玩家反馈：北京什刹海旁的无名小河被说成「永定河」）
  City.prototype.riverNameAt = function (x, y) {
    const Geo = CM.Geo;
    let line = false;
    for (let r = 0; r <= 8; r++) {
      for (let a = 0; a < (r ? 16 : 1); a++) {
        const t = a / 16 * Math.PI * 2, id = this.waterAt(x + Math.cos(t) * r / this.FS, y + Math.sin(t) * r / this.FS);
        if (!id) continue;
        if (id > 60000) { const rc = (D.reclaim || [])[id - 60001]; return (rc && rc.sea) || D.seaName || D.riverName || '海'; }
        const f = id > 30000 ? Geo.waterLines[id - 30001] : Geo.water[id - 1];
        if (f && f.name && f.name === D.seaName) { const z = seaZone(x, y); if (z) return z; }
        if (f && f.name) return f.name;
        if (f && id > 30000) { line = true; continue; }
        if (f) return D.riverName || '珠江';
      }
    }
    return line ? '河道' : (D.riverName || '珠江');
  };
  // 水体序号（水域栅格的值）本身的名称，没有名字时为空串；尚未填海的海域取填海项的海名或本城海名
  City.prototype.waterName = function (id, x, y) {
    if (id > 60000) { const rc = (D.reclaim || [])[id - 60001]; return (rc && rc.sea) || D.seaName || D.riverName || '海'; }
    const f = id > 30000 ? CM.Geo.waterLines[id - 30001] : CM.Geo.water[id - 1];
    if (!f || !f.name) return '';
    return (f.name === D.seaName && seaZone(x, y)) || f.name;
  };
  // 无名水面里最长的有名河道中心线（OSM 常把河名只标在河道中心线上，河面本身没有名字，如广州前航道、武汉长江）；按水体缓存
  const CENTER_NAME = new WeakMap();
  City.prototype.waterCenterName = function (id) {
    const Geo = CM.Geo, f = Geo.water[id - 1];
    if (!f || !f.bbox) return '';
    if (CENTER_NAME.has(f)) return CENTER_NAME.get(f);
    const bb = f.bbox, len = new Map();
    const inside = function (x, y) {
      let ins = false;
      for (const r of f.rings) { const p = r.p; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) ins = !ins; }
      return ins;
    };
    for (const l of Geo.waterLines) {
      if (!l.name || l.bbox[2] < bb[0] || l.bbox[0] > bb[2] || l.bbox[3] < bb[1] || l.bbox[1] > bb[3]) continue;
      const p = l.p;
      for (let q = 0; q + 3 < p.length; q += 2) {
        const mx = (p[q] + p[q + 2]) / 2, my = (p[q + 1] + p[q + 3]) / 2;
        if (mx < bb[0] || mx > bb[2] || my < bb[1] || my > bb[3] || !inside(mx, my)) continue;
        len.set(l.name, (len.get(l.name) || 0) + Math.hypot(p[q + 2] - p[q], p[q + 3] - p[q + 1]));
      }
    }
    let best = '', bv = 0;
    len.forEach(function (v, nm) { if (v > bv) { bv = v; best = nm; } });
    CENTER_NAME.set(f, best);
    return best;
  };
  // 一段线位跨过的水体（v3.1）：沿线位约每 12 m 取一次水域栅格，连续的水面算一处跨越，返回 [{ name, m }]（m 为跨水长度，米）。
  // 名称只取这处实际经过的有名水体，按经过的长度取最多的一个：有名字的水面、海面与河道照名字计；无名水面被一条有名河道的中心线
  // 从中间穿过时算作该河道，否则算作这片水面里最长的有名河道中心线；都没有（鱼塘、明渠、无名河段）时名称为空，不当成本城主要水体
  //（v3.1：香港接管东铁红磡—罗湖后曾报「地铁首次跨越维多利亚港」，实际跨的是吐露港沿岸的无名水面和大埔河）
  City.prototype.waterCrossings = function (pts) {
    const Geo = CM.Geo, self = this, out = [], STEP = 0.05;
    let run = null;
    const close = function () {
      if (!run) return;
      const cnt = run.names;
      if (run.unnamed.size) {
        // 这处跨越穿过的有名河道中心线（几何相交；中心线在栅格里只有零星几格），多条时取栅格上经过最多的
        const P = run.p, bb = [1e9, 1e9, -1e9, -1e9];
        for (let q = 0; q < P.length; q += 2) { bb[0] = Math.min(bb[0], P[q]); bb[1] = Math.min(bb[1], P[q + 1]); bb[2] = Math.max(bb[2], P[q]); bb[3] = Math.max(bb[3], P[q + 1]); }
        let cl = '', cv = -1;
        for (const l of Geo.waterLines) {
          if (!l.name || l.bbox[2] < bb[0] || l.bbox[0] > bb[2] || l.bbox[3] < bb[1] || l.bbox[1] > bb[3] || (cnt.get(l.name) || 0) <= cv) continue;
          const p = l.p;
          let hit = false;
          for (let q = 0; q + 3 < p.length && !hit; q += 2) for (let r = 0; r + 3 < P.length; r += 2) if (segT(p[q], p[q + 1], p[q + 2], p[q + 3], P[r], P[r + 1], P[r + 2], P[r + 3]) >= 0) { hit = true; break; }
          if (hit) { cl = l.name; cv = cnt.get(l.name) || 0; }
        }
        run.unnamed.forEach(function (length, id) {
          const name = cl || self.waterCenterName(id);
          if (name) cnt.set(name, (cnt.get(name) || 0) + length);
        });
      }
      let best = '', bv = 0;
      cnt.forEach(function (v, nm) { if (!best || v > bv + 1e-9 || (Math.abs(v - bv) <= 1e-9 && nm < best)) { bv = v; best = nm; } });
      out.push({ name: best, m: run.len * CFG.CELL_M });
      run = null;
    };
    for (let i = 0; i + 1 < pts.length; i++) {
      const ax = pts[i][0], ay = pts[i][1], dx = pts[i + 1][0] - ax, dy = pts[i + 1][1] - ay, L = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(L / STEP));
      if (!L) continue;
      const length = L / n;
      for (let k = 0; k < n; k++) {
        const x = ax + dx * (k + 0.5) / n, y = ay + dy * (k + 0.5) / n, id = this.waterAt(x, y);
        if (!id) { close(); continue; }
        if (!run) run = { len: 0, names: new Map(), unnamed: new Map(), p: [] };
        run.len += length; run.p.push(x, y);
        const name = this.waterName(id, x, y);
        if (name) run.names.set(name, (run.names.get(name) || 0) + length);
        else if (id <= 30000) run.unnamed.set(id, (run.unnamed.get(id) || 0) + length);
      }
    }
    close();
    return out;
  };

  // 车站详情指向步行图里的最近路段。只有该路段有已记录的道路名时才显示名称。
  City.prototype.nearestWalk = function (x, y, maxCells) {
    const walk = this.walk; if (!walk) return null;
    const VW = this.VW, x0 = Math.max(0, Math.floor(x - maxCells)), x1 = Math.min(this.W, Math.ceil(x + maxCells));
    const y0 = Math.max(0, Math.floor(y - maxCells)), y1 = Math.min(this.H, Math.ceil(y + maxCells));
    let best = null, bd = maxCells;
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const v = j * VW + i;
        for (let k = walk.start[v]; k < walk.start[v + 1]; k++) {
          const w = walk.to[k]; if (w <= v) continue;
          const px = this.vx[w], py = this.vy[w];
          const d = U.distToSeg(x, y, this.vx[v], this.vy[v], px, py);
          if (d > bd) continue;
          const edge = this.edgeBetween(i, j, w % VW, Math.floor(w / VW));
          const name = this.roadNames[this.eName[edge]] || null;
          if (d === bd && best && (best.name || !name)) continue;
          const t = U._t;
          bd = d;
          best = { x: this.vx[v] + (px - this.vx[v]) * t, y: this.vy[v] + (py - this.vy[v]) * t, m: d * CFG.CELL_M, name: name };
        }
      }
    }
    return best;
  };
  // 沿街铺设（v3.6，CFG.systems 里写了 street 的制式，如有轨电车）：已通车道路的栅格（每格 8×8 子像素，道路中线两侧约 25 m 以内），
  // 随路网版本缓存。onStreet 判断一点是不是在街道上
  City.prototype.streetMask = function () {
    const ver = this.roadVersion;
    if (this._stm && this._stm.v === ver && this._stm.car === this.car) return this._stm;
    const S = 8, FW = this.W * S, FH = this.H * S, m = new Uint8Array(FW * FH), Geo = CM.Geo, p = [];
    for (const L of (this.car && this.car.links) || []) {
      if (!L.pts || L.pts.length < 2) continue;
      p.length = 0; for (const q of L.pts) p.push(q[0], q[1]);
      Geo.stroke(m, FW, FH, S, p, 0.1, 1);
    }
    this._stm = { v: ver, car: this.car, S: S, FW: FW, FH: FH, m: m };
    return this._stm;
  };
  City.prototype.onStreet = function (x, y) {
    const T = this.streetMask(), i = Math.floor(x * T.S), j = Math.floor(y * T.S);
    return i >= 0 && j >= 0 && i < T.FW && j < T.FH && T.m[j * T.FW + i] === 1;
  };
  // r 格内离某点最近的道路（ok 筛选道路组），返回贴到线形上的点、路名与等级
  City.prototype.roadNear = function (x, y, r, ok) {
    let best = null, bd = r;
    for (const gr of this.roadGroups || []) {
      const b = gr.bbox; if (!b || x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r || (ok && !ok(gr))) continue;
      for (const p of gr.ways) for (let k = 0; k + 3 < p.length; k += 2) {
        const d = U.distToSeg(x, y, p[k], p[k + 1], p[k + 2], p[k + 3]);
        if (d < bd) { const t = U._t; bd = d; best = { x: p[k] + (p[k + 2] - p[k]) * t, y: p[k + 1] + (p[k + 3] - p[k + 1]) * t, name: gr.name || null, cls: gr.cls, d: d }; }
      }
    }
    return best;
  };

  // 地标场地：旋转矩形（米）内的格
  City.prototype.landmarkCells = function (lm) {
    const out = [], hw = lm.w / 2 / CFG.CELL_M, hd = lm.d / 2 / CFG.CELL_M, a = (lm.rot || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const R = Math.hypot(hw, hd) + 1;
    for (let j = Math.floor(lm.y - R); j <= Math.ceil(lm.y + R); j++) for (let i = Math.floor(lm.x - R); i <= Math.ceil(lm.x + R); i++) {
      if (i < 0 || j < 0 || i >= this.W || j >= this.H) continue;
      const dx = i + 0.5 - lm.x, dy = j + 0.5 - lm.y, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
      if (Math.abs(u) <= hw + 0.15 && Math.abs(v) <= hd + 0.15) out.push(j * this.W + i);
    }
    const c0 = this.cellAt(lm.x, lm.y);
    if (c0 >= 0 && out.indexOf(c0) < 0) out.push(c0);
    return out;
  };
  // 点是否在地标的真实场地范围内（不含格的粗略误差）
  City.prototype.inLandmarkSite = function (k, x, y) {
    const lm = D.landmarks[k]; if (!lm) return false;
    const a = (lm.rot || 0) * Math.PI / 180, dx = x - lm.x, dy = y - lm.y;
    const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(u) <= lm.w / 2 / CFG.CELL_M && Math.abs(v) <= lm.d / 2 / CFG.CELL_M;
  };
  // 地标按落成年份出现；建在填海土地上的地标要等场地成陆（中心所在格为陆地）后才出现
  // 可建设范围（v2.2）：未开放区域连成一整块，不出现飞地，也不在已开放城区里夹着未开放的小块——
  //  · 区域开放（regionOpen）决定城市开发；可以建设地铁的范围按格计算。自由建造开启「解锁全图」时，境外等永不开放的区域以外都算开放；
  //  · 从开局城区（开局即开放的区域里最大的一片）出发，与之连成一片的格可以建设；隔着 2.5 km 以内的江面、海湾算相连；
  //  · 风景区随所在区域，运营中的机场（交通枢纽）随连片范围；与连片城区隔开的已开放区域（远处的新市镇等）暂不能建设，连通后即可建设；
  //  · 被可建设范围完全包围的未开放小块（未迁走的水厂、运营中的旧机场等规划用地）可以建设，城市开发仍按参考年份进行。
  // 结果按区域开放状态缓存：mask 为 1 的陆地格不能建设；year 为按参考年份推演的预计开放年份（0 为不开放）
  const LOCK_BRIDGE = 10;
  City.prototype.lockMaskFor = function (open) {
    const W = this.W, N = this.N, reg = this.region, R = this.regions, LF = this.landFrac, host = this.scenicHost, y0 = CFG.START.y;
    const air = !!(D.airport && D.airport.buildable);
    const el = new Uint8Array(N), seed = new Uint8Array(N);
    // 规划可以先行。只把同组的相邻地块加入连通性检查，人口、道路和事件仍按实际开发时间推进。
    const area = this.buildArea, plan = area ? open.slice() : open, islands = new Set();
    if (area) {
      const ready = new Set(R.filter((r, k) => open[k]).map(r => r.id));
      for (const [trigger, ids] of Object.entries(area.links || {})) if (ready.has(trigger)) {
        for (let k = 0; k < R.length; k++) {
          const r = R[k];
          if (ids.includes(r.id) && r.open != null && !r.empty && !r.passOnly && !r.lockNote) plan[k] = 1;
        }
      }
      for (const [id, trigger] of Object.entries(area.islands || {})) if (ready.has(trigger)) islands.add(id);
    }
    for (let c = 0; c < N; c++) {
      if (LF[c] < 0.5) continue;
      const k0 = reg[c], k = R[k0].scenic && host && host[c] !== 255 ? host[c] : k0, rg = R[k];
      if (rg.scenic) continue;
      const hub = rg.hub || (air && rg.id === 'airport');
      if (plan[k] || hub) el[c] = 1;
      // 独立离岛开放后可自成一片，不参与开局主城区评选。
      if (!R[k0].scenic && !hub && !rg.island && rg.open != null && rg.open <= y0 && (!area || area.core === rg.id)) seed[c] = 1;
    }
    // 广度优先：陆地格按 pass 通行，水面最多连续跨越 LOCK_BRIDGE 格（wr 记该水面格到岸的最短跨越格数）
    const bfs = function (q, pass, vis, wr) {
      for (let h = 0; h < q.length; h++) {
        const c = q[h], i = c % W, r = LF[c] >= 0.5 ? 0 : wr[c];
        for (let t = 0; t < 4; t++) {
          const v = t === 0 ? (i > 0 ? c - 1 : -1) : t === 1 ? (i < W - 1 ? c + 1 : -1) : t === 2 ? c - W : c + W;
          if (v < 0 || v >= N) continue;
          if (LF[v] >= 0.5) { if (!vis[v] && pass(v)) { vis[v] = 1; q.push(v); } }
          else if (r + 1 <= LOCK_BRIDGE && (!wr[v] || r + 1 < wr[v])) { wr[v] = r + 1; q.push(v); }
        }
      }
    };
    // 连片：从开局城区里种子格最多的一片出发（没有开局城区时取最大的一片）
    const vis = new Uint8Array(N), wr = new Uint8Array(N), comp = new Int32Array(N).fill(-1);
    let best = -1, bestN = 0, id = 0;
    for (const useSeed of [true, false]) {
      for (let s = 0; s < N; s++) {
        if (!el[s] || vis[s] || (useSeed && !seed[s])) continue;
        const q = [s]; vis[s] = 1; wr.fill(0); bfs(q, function (v) { return el[v]; }, vis, wr);
        let ns = 0; for (const c of q) if (LF[c] >= 0.5) { comp[c] = id; if (!useSeed || seed[c]) ns++; }
        if (ns > bestN) { bestN = ns; best = id; }
        id++;
      }
      if (best >= 0) break;
    }
    // 旧存档兼容：已有车站所在的连片同样可以建设（见 keepLegacyOpen）
    const keep = new Set([best]);
    for (const c of this.legacySeeds || []) {
      if (el[c] && comp[c] < 0) {   // 不含开局城区的连片在上面没有编号
        const q = [c]; vis[c] = 1; wr.fill(0); bfs(q, function (v) { return el[v]; }, vis, wr);
        for (const v of q) if (LF[v] >= 0.5) comp[v] = id;
        id++;
      }
      if (comp[c] >= 0) keep.add(comp[c]);
    }
    // island（v2.9）：离城区较远的离岛片区，开放后自成一片可以建设（要修过海隧道才能接上线网）
    for (let c = 0; c < N; c++) {
      if (!el[c] || (!R[reg[c]].island && (!islands.size || !islands.has(R[this.lockRegion(c)].id)))) continue;
      if (comp[c] < 0) { const q = [c]; vis[c] = 1; wr.fill(0); bfs(q, function (v) { return el[v]; }, vis, wr); for (const v of q) if (LF[v] >= 0.5) comp[v] = id; id++; }
      keep.add(comp[c]);
    }
    const inM = function (c) { return keep.has(comp[c]); };
    // 从地图边缘出发、不经过可建设范围能到达的未开放格属于外围的一整块；到达不了的是被包围的小块（可以建设）
    const out = new Uint8Array(N), q = [], H = this.H;
    wr.fill(0);
    for (let c = 0; c < N; c++) {
      const i = c % W, j = (c / W) | 0; if (i && j && i < W - 1 && j < H - 1) continue;
      if (LF[c] >= 0.5) { if (!inM(c)) { out[c] = 1; q.push(c); } } else { wr[c] = 1; q.push(c); }
    }
    bfs(q, function (v) { return !inM(v); }, out, wr);
    const mask = new Uint8Array(N);
    // 岛屿地图不豁免被包围的未开放片区。empty 表示开局空置：尚未开放的空置地也不享受豁免，按期开放或作为枢纽连通后可建设。
    for (let c = 0; c < N; c++) if (LF[c] >= 0.5 && !inM(c) && (out[c] || D.lockEnclaves || R[reg[c]].empty)) mask[c] = 1;
    if (area) this.tidyBuildArea(mask);
    else this.dropLockFragments(mask);
    return mask;
  };
  // 水面的未开放斜线（v3.6）：按离得最近的岸边算——最近的陆地格不能建设、离岸不超过 LOCK_BRIDGE 格（2.5 km）的水面画斜线。
  // 以前按水面所属的区域整片判断：行政界线伸进海里的部分画成方块，两岸都开放的海峡、城里的湖也会画上斜线。
  // lab：每个水面格最近的陆地格（倒角距离，正交 1、对角 √2），超出范围为 −1；只随地形（填海）变化
  City.prototype.shoreOf = function () {
    if (this._shore && this._shore.t === this.terrainVer && this._shore.lf === this.landFrac) return this._shore;
    const W = this.W, H = this.H, N = this.N, LF = this.landFrac, lab = new Int32Array(N).fill(-1), d = new Float32Array(N).fill(1e9), D2 = Math.SQRT2;
    for (let c = 0; c < N; c++) if (LF[c] >= 0.5) { lab[c] = c; d[c] = 0; }
    const relax = function (c, n, w) { if (lab[n] >= 0 && d[n] + w < d[c]) { d[c] = d[n] + w; lab[c] = lab[n]; } };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i; if (LF[c] >= 0.5) continue;
      if (i > 0) relax(c, c - 1, 1);
      if (j > 0) { relax(c, c - W, 1); if (i > 0) relax(c, c - W - 1, D2); if (i < W - 1) relax(c, c - W + 1, D2); }
    }
    for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
      const c = j * W + i; if (LF[c] >= 0.5) continue;
      if (i < W - 1) relax(c, c + 1, 1);
      if (j < H - 1) { relax(c, c + W, 1); if (i < W - 1) relax(c, c + W + 1, D2); if (i > 0) relax(c, c + W - 1, D2); }
    }
    for (let c = 0; c < N; c++) if (LF[c] < 0.5 && d[c] > LOCK_BRIDGE) lab[c] = -1;
    this._shore = { t: this.terrainVer, lf: LF, lab: lab };
    return this._shore;
  };
  // 未开放范围的显示（陆地按 mask，水面按最近的岸），地面图的斜线按它画
  City.prototype.lockOverlay = function (mask) {
    const W = this.W, H = this.H, N = this.N, LF = this.landFrac, lab = this.shoreOf().lab, o = new Uint8Array(N);
    for (let c = 0; c < N; c++) o[c] = LF[c] >= 0.5 ? mask[c] : (lab[c] >= 0 ? mask[lab[c]] : 0);
    // 按 v 值连片：e8 为 8 邻接；对每一片回调 (格表, 含陆地, 碰到地图边缘)
    const pieces = function (v, e8, fn) {
      const seen = new Uint8Array(N), q = [];
      for (let s = 0; s < N; s++) {
        if (seen[s] || o[s] !== v) continue;
        q.length = 0; q.push(s); seen[s] = 1; let land = false, edge = false;
        for (let h = 0; h < q.length; h++) {
          const c = q[h], i = c % W, j = (c / W) | 0;
          if (LF[c] >= 0.5) land = true;
          if (!i || !j || i === W - 1 || j === H - 1) edge = true;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            if ((!di && !dj) || (!e8 && di && dj)) continue;
            const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
            const n = jj * W + ii; if (!seen[n] && o[n] === v) { seen[n] = 1; q.push(n); }
          }
        }
        fn(q, land, edge);
      }
    };
    // 与未开放陆地不相连的零星斜线水面（离两边岸差不多远时偶尔出现的一两格）：不画
    pieces(1, true, function (q, land, edge) { if (!land && !edge) for (const c of q) o[c] = 0; });
    // 离岸超过 2.5 km、四周全是斜线水面的一片水（宽阔海湾的中央），旁边没有可以建设的陆地、也不通到地图边缘的大海
    // （或者只是地图边上一两格的小缺口）：同样画斜线，不留空洞
    pieces(0, false, function (q, land, edge) { if (!land && (!edge || q.length < LOCK_FRAG)) for (const c of q) o[c] = 1; });
    return o;
  };
  // 未开放范围不留飞地与碎块（v3.6）：连同按岸线画斜线的水面一起按 8 邻接连片，不与地图边缘相连的未开放片——
  //  · 嵌在开放城区里（四周以可以建设的陆地为主）：不论大小都算「被可建设范围包围的规划用地」，可以建设（以前隔着河道、湖泊能通到地图边缘的仍不能建设，成了城里的飞地）；
  //  · 海上的岛（四周以水面为主）或 lockEnclaves 的岛屿地图：只有陆地不足 LOCK_FRAG 格（约 1.5 km²）的小块可以建设。
  // 只处理以后会开放的片区；境外、永不开放、空置与只能穿过的片区照旧不能建设。城市开发仍按各片区的参考年份进行
  const LOCK_FRAG = 24, EDGE_FRAG = 8;
  City.prototype.dropLockFragments = function (mask) {
    const W = this.W, H = this.H, N = this.N, LF = this.landFrac, lab = this.shoreOf().lab, R = this.regions, self = this;
    const on = function (c) { return LF[c] >= 0.5 ? mask[c] === 1 : (lab[c] >= 0 && mask[lab[c]] === 1); };
    const later = function (c) { const rg = R[self.lockRegion(c)]; return rg.open != null && !rg.lockNote && !rg.empty && !rg.passOnly; };
    const seen = new Uint8Array(N), q = [];
    for (let s = 0; s < N; s++) {
      if (seen[s] || !on(s)) continue;
      q.length = 0; q.push(s); seen[s] = 1;
      let land = 0, edge = false, bl = 0, bw = 0;
      for (let h = 0; h < q.length; h++) {
        const c = q[h], i = c % W, j = (c / W) | 0;
        if (LF[c] >= 0.5) land++;
        if (!i || !j || i === W - 1 || j === H - 1) edge = true;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
          const n = jj * W + ii; if (seen[n]) continue;
          if (on(n)) { seen[n] = 1; q.push(n); } else if (LF[n] >= 0.5) bl++; else bw++;
        }
      }
      // 贴边的片区按图外仍有延续处理，只有少于 8 格陆地的碎块可豁免。
      if (edge ? land >= EDGE_FRAG : !(land < LOCK_FRAG || (!D.lockEnclaves && bl >= bw))) continue;
      for (const c of q) if (LF[c] >= 0.5 && later(c)) mask[c] = 0;
    }
  };
  // 连片规划按真实陆地四邻接处理。岸边的斜线水面不能把两个独立的边角误拼成大片锁区。
  City.prototype.tidyBuildArea = function (mask) {
    const W = this.W, N = this.N, land = this.landFrac, R = this.regions;
    const state = new Uint8Array(N), q = [];
    // 0 水面或保留地，1 已通，2 尚待开放。保留口岸、未启用的填海地及行政边界。
    for (let c = 0; c < N; c++) {
      if (land[c] < 0.5) continue;
      if (!mask[c]) { state[c] = 1; continue; }
      const r = R[this.lockRegion(c)];
      if (r.open != null && !r.lockNote && !r.empty && !r.passOnly && !r.scenic) state[c] = 2;
    }
    // 先削掉三面被包围的尖角。每轮同时合并，避免结果受扫描方向影响。
    for (let round = 0; round < 3; round++) {
      q.length = 0;
      for (let c = 0; c < N; c++) {
        if (state[c] !== 2) continue;
        const x = c % W;
        const n = +(x > 0 && state[c - 1] === 1) + (x < W - 1 && state[c + 1] === 1) +
          (state[c - W] === 1) + (state[c + W] === 1);
        if (n >= 3) q.push(c);
      }
      if (!q.length) break;
      for (const c of q) { state[c] = 1; mask[c] = 0; }
    }
    // 小片必须与已开城区共边，隔海和隔着禁建地的远端不会凭空解锁。
    for (let s = 0; s < N; s++) {
      if (state[s] !== 2) continue;
      q.length = 0; q.push(s); state[s] = 3;
      let contact = 0, edge = false, border = 0;
      for (let h = 0; h < q.length; h++) {
        const c = q[h], x = c % W;
        for (let t = 0; t < 4; t++) {
          const v = t === 0 ? (x ? c - 1 : -1) : t === 1 ? (x < W - 1 ? c + 1 : -1) : t === 2 ? c - W : c + W;
          if (v < 0 || v >= N) edge = true;
          else if (state[v] === 2) { state[v] = 3; q.push(v); }
          else if (state[v] === 1) contact++;
          else if (!state[v]) border++;
        }
      }
      if (contact && (q.length <= 64 || (!edge && !border))) for (const c of q) mask[c] = 0;
    }
  };
  City.prototype.lockState = function () {
    const u = !!this.unlockAll, lk = this._lk;
    if (lk && lk.v === this.lockVer && lk.t === this.terrainVer && lk.u === u && lk.reg === this.region) return lk;
    const R = this.regions, n = R.length, N = this.N, open = new Uint8Array(n);
    for (let k = 0; k < n; k++) open[k] = this.regionOpen[k] || (u && R[k].open != null && !R[k].lockNote && !R[k].scenic) ? 1 : 0;
    const mask = this.lockMaskFor(open), year = new Uint16Array(N), ym = new Int32Array(N);
    // 预计开放年份：按尚未开放区域的参考年份依次推演（开放只会让可建设范围变大）
    const ys = Array.from(new Set(R.filter((rg, k) => !open[k] && Number.isFinite(rg.openYm)).map(rg => rg.openYm))).sort((a, b) => a - b);
    const sim = open.slice();
    for (const Y of ys) {
      for (let k = 0; k < n; k++) if (!sim[k] && R[k].openYm <= Y) sim[k] = 1;
      const m = this.lockMaskFor(sim);
      for (let c = 0; c < N; c++) if (mask[c] && !ym[c] && !m[c]) { year[c] = Math.floor(Y / 12); ym[c] = Y; }
    }
    // 各区域的未开放部分：格数、可建设格数、标注点（离未开放部分质心最近的格）与最常见的预计开放年份
    const info = R.map(function () { return { n: 0, b: 0, sx: 0, sy: 0, years: new Map(), x: null, y: null, year: 0, bd: Infinity }; });
    const W = this.W, LF = this.landFrac, rk = new Uint8Array(N);
    for (let c = 0; c < N; c++) {
      if (LF[c] < 0.5) continue;
      const f = info[rk[c] = this.lockRegion(c)];
      if (!mask[c]) { f.b++; continue; }
      f.n++; f.sx += c % W + 0.5; f.sy += ((c / W) | 0) + 0.5; f.years.set(year[c], (f.years.get(year[c]) || 0) + 1);
    }
    for (const f of info) {
      if (!f.n) continue;
      let bn = 0; f.years.forEach(function (v, y) { if (v > bn) { bn = v; f.year = y; } });
      f.cx = f.sx / f.n; f.cy = f.sy / f.n;
    }
    // 标注点：一次遍历，各区域取离未开放部分质心最近的未开放格
    for (let c = 0; c < N; c++) {
      if (!mask[c]) continue;
      const f = info[rk[c]], x = c % W + 0.5, y = ((c / W) | 0) + 0.5, d = (x - f.cx) * (x - f.cx) + (y - f.cy) * (y - f.cy);
      if (d < f.bd) { f.bd = d; f.x = x; f.y = y; }
    }
    this._lk = { v: this.lockVer, t: this.terrainVer, u: u, reg: this.region, mask, year, ym, info, over: this.lockOverlay(mask) };
    return this._lk;
  };
  // 旧存档兼容（v2.2）：区域开放年份调整、区域拆分或可建设范围改为按格计算后，旧存档里已有的车站与进行中任务的锚点
  // 不会落在未开放区域——所在区域随之开放，所在的连片保持可以建设。只处理落在不能建设的格上的车站与锚点
  // （规划用地、交通枢纽上的车站本就可以建设，重新载入不提前开放其区域）。任务锚点只在旧存档（没有 lockRule 标记）
  // 首次载入时处理并记下 legacy，之后每次载入沿用，不随重新载入变化。返回因此开放的区域
  City.prototype.keepLegacyOpen = function (net, tasks, y, m) {
    const self = this, seeds = [], opened = [], mask = this.lockState().mask;
    const openAt = function (x, y0) {
      const c = self.cellAt(x, y0); if (c < 0 || !mask[c]) return -1;
      const k = self.lockRegion(c), rg = self.regions[k];
      if (!self.regionOpen[k] && rg.open != null && !rg.scenic && !rg.lockNote) { self.regionOpen[k] = 1; self.regionOpenDate[k] = [y, m]; opened.push(k); }
      return c;
    };
    for (const id in net.stations) { const s = net.stations[id]; if (s.v) continue; const c = openAt(s.x, s.y); if (c >= 0) seeds.push(c); }
    for (const t of (tasks && tasks.active) || []) for (const a of t.anchors || []) {
      if (!a.legacy && !this.lockRuleOld && !this.oldArea) continue;
      const c = openAt(a.x, a.y); if (c >= 0) { a.legacy = 1; seeds.push(c); }
    }
    this.lockRuleOld = false; this.oldArea = false;
    this.legacySeeds = seeds.length ? seeds : null;
    if (seeds.length || opened.length) this.lockVer++;
    return opened;
  };
  // 风景区按所在区域计（提示与标注用）
  City.prototype.lockRegion = function (c) { const k = this.region[c]; return this.regions[k].scenic && this.scenicHost && this.scenicHost[c] !== 255 ? this.scenicHost[c] : k; };
  City.prototype.inBuildArea = function (x, y) {
    const c = this.cellAt(x, y);
    return c >= 0 && this.landFrac[c] >= 0.5 && !this.cellLocked(c);
  };
  City.prototype.cellLocked = function (c) { return c >= 0 && this.lockState().mask[c] === 1; };
  City.prototype.lockText = function (c) {
    const lk = this.lockState(), y = lk.year[c], k = this.lockRegion(c), rg = this.regions[k];
    if (this.regionOpen[k]) return y ? '尚未与已开放城区连成一片，参考 ' + y + ' 年连通' : '尚未与已开放城区连成一片';
    return y ? '参考 ' + y + ' 年开放' : (rg.lockNote || '不开放');
  };
  // 区域开放提示的补充（v2.2）：开放后仍与城区隔开的，说明连通后才能建设；连带连通的其他区域一并列出
  City.prototype.openNote = function (k) {
    const f = this.lockState().info[k], R = this.regions, linked = (this.lastLinked || []).filter(function (j) { return !R[j].scenic; });
    let s = f.n && !f.b ? '。尚未与已开放城区连成一片，连通后即可建设地铁' : '';
    if (linked.length) s += '。同时与城区连通：' + linked.map(function (j) { return R[j].name; }).join('、');
    return s;
  };
  // 区域状态（界面文字）：整片可以建设 / 部分可以建设 / 尚未开放；未开放但被城区包围的规划用地可以建设，开发按参考年份
  City.prototype.regionLockText = function (k) {
    const f = this.lockState().info[k], rg = this.regions[k];
    if (!f.n) return this.regionOpen[k] || rg.open == null ? '已开放' : '可以建设（规划用地，参考 ' + rg.open + ' 年起开发）';
    // 已开放、但与连片城区隔开（不能建设的部分只因尚未连通）
    if (this.regionOpen[k]) {
      const t = f.year ? '尚未与已开放城区连成一片，参考 ' + f.year + ' 年连通' : '尚未与已开放城区连成一片';
      return f.b ? '部分开放（其余' + t + '）' : t;
    }
    const yr = f.year ? '参考 ' + f.year + ' 年开放' : (rg.lockNote || '不开放');
    return f.b ? '部分开放（其余' + yr + '）' : '尚未开放（' + yr + '）';
  };
  // 扩图接缝（v4.0，地图数据 seam = [x, y, 宽, 高]，扩图前的原范围，格坐标）：跨接缝的镇街（8 级行政区）在新增范围里的部分，
  // 归入它在原范围里占多数的片区——未开放范围与片区边界沿镇街界线走，不在原图边缘切出一条直线，原有片区的方框、纬度带也不再伸进新增范围；
  // 原范围内每一格的归属不变。原范围里不足 6 格陆地的镇街不算跨接缝（行政界线栅格化的零星差异）。
  // 只移动按街道与区划定的普通片区的格：风景区、公园、交通枢纽、空置与只能穿过的片区，以及按多边形划定的片区（校园、商务区等，
  // 多边形本来就是它的真实范围）不动，也不参与「占多数」的统计；一图两城只在同一座城市的片区之间移动
  City.prototype.seamRegions = function (box) {
    const Geo = CM.Geo, W = this.W, N = this.N, reg = this.region, R = this.regions, LM = this.landMax;
    const limit = D.regionSeam && D.seam;
    const bx = box[0], by = box[1], bw = box[2], bh = box[3];
    const plain = R.map(function (r) { return !r.scenic && !r.park && !r.hub && !r.empty && !r.passOnly && !(r.poly && !r.late) && !r.geo && !r.woodMin; });
    const JL = D.juris && D.juris.list, jdef = JL ? (D.juris.def || JL[0].id) : null, jOf = R.map(function (r) { return JL ? (r.juris || jdef) : null; });
    // 同名、范围相接的镇街算一处（扩图后原范围与新增部分各有一份行政界线）；不同区里重名的街道不合并
    const groups = [];
    for (const f of Geo.admin || []) {
      if (f.level !== 8 || !f.name || !f.bbox) continue;
      const b = f.bbox; let g = null;
      for (const q of groups) if (q.name === f.name && b[0] <= q.b[2] + 1 && b[2] >= q.b[0] - 1 && b[1] <= q.b[3] + 1 && b[3] >= q.b[1] - 1) { g = q; break; }
      if (g) { g.feats.push(f); g.b = [Math.min(g.b[0], b[0]), Math.min(g.b[1], b[1]), Math.max(g.b[2], b[2]), Math.max(g.b[3], b[3])]; }
      else groups.push({ name: f.name, feats: [f], b: b.slice() });
    }
    const tmp = new Uint8Array(N);
    for (const g of groups) {
      const b = g.b;
      if (b[2] <= bx || b[0] >= bx + bw || b[3] <= by || b[1] >= by + bh) continue;                 // 整个在原范围以外
      if (b[0] >= bx && b[2] <= bx + bw && b[1] >= by && b[3] <= by + bh) continue;                 // 整个在原范围里
      tmp.fill(0); Geo.fill(tmp, W, this.H, 1, g.feats);
      const cnt = new Map(), out = []; let nIn = 0;
      for (let c = 0; c < N; c++) {
        if (!tmp[c]) continue;
        const i = c % W, j = (c / W) | 0;
        if (limit && (i < limit[0] || j < limit[1] || i >= limit[0] + limit[2] || j >= limit[1] + limit[3])) continue;
        if (i >= bx && i < bx + bw && j >= by && j < by + bh) { if (LM[c] >= 0.5 && plain[reg[c]]) { nIn++; cnt.set(reg[c], (cnt.get(reg[c]) || 0) + 1); } }
        else out.push(c);
      }
      if (nIn < 6 || !out.length) continue;
      let best = -1, bn = 0; cnt.forEach(function (v, k) { if (v > bn) { bn = v; best = k; } });
      if (best < 0) continue;
      for (const c of out) { const k = reg[c]; if (k !== best && plain[k] && jOf[k] === jOf[best]) reg[c] = best; }
    }
  };
  // 细碎的陆地飞地并入相邻片区，规整普通片区边界。
  function mergeFragments(reg, LM, W, regions) {
    const N = reg.length;
    // 只按陆地格连片：隔着湖面、江面与本区域相连的岸边小块同样算飞地；四周都是水的岛屿保留
    const comp = new Int32Array(N).fill(-1), comps = [], largest = new Int32Array(regions.length);
    for (let c = 0; c < N; c++) if (LM[c] < 0.5) comp[c] = -2;
    for (let s = 0; s < N; s++) {
      if (comp[s] !== -1) continue;
      const k = reg[s], id = comps.length, cells = [s]; comp[s] = id;
      for (let q = 0; q < cells.length; q++) {
        const c = cells[q], i = c % W;
        if (i > 0 && reg[c - 1] === k && comp[c - 1] === -1) { comp[c - 1] = id; cells.push(c - 1); }
        if (i < W - 1 && reg[c + 1] === k && comp[c + 1] === -1) { comp[c + 1] = id; cells.push(c + 1); }
        if (c >= W && reg[c - W] === k && comp[c - W] === -1) { comp[c - W] = id; cells.push(c - W); }
        if (c + W < N && reg[c + W] === k && comp[c + W] === -1) { comp[c + W] = id; cells.push(c + W); }
      }
      comps.push({ k: k, cells: cells });
      if (cells.length > largest[k]) largest[k] = cells.length;
    }
    const jOf = regions.map(r => CM.Juris?.regionOf(r) || 0);
    for (const p of comps) {
      const n = p.cells.length, rg = regions[p.k];
      if (n >= largest[p.k] || rg.empty || rg.passOnly || rg.hub || rg.lockNote || (rg.scenic ? n >= 4 || !rg.woodMin : n >= LOCK_FRAG)) continue;
      const cnt = new Map(), alt = new Map();   // alt：四周只有风景区时并入风景区
      for (const c of p.cells) {
        const i = c % W;
        for (const nb of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) {
          if (nb < 0 || nb >= N || comp[nb] === -2) continue;
          const k2 = reg[nb]; if (k2 === p.k || jOf[k2] !== jOf[p.k]) continue;
          const m = regions[k2].scenic ? alt : cnt; m.set(k2, (m.get(k2) || 0) + 1);
        }
      }
      let best = -1, bn = 0; (cnt.size ? cnt : alt).forEach(function (v, k2) { if (v > bn) { bn = v; best = k2; } });
      if (best >= 0) for (const c of p.cells) reg[c] = best;
    }
    // 边界规整（v3.6）：普通片区之间只有一格伸出去的尖角、一格凹进来的缺口（四邻里本片区不超过 1 格、另一片区占 3 格以上），
    // 按四周的片区抹平，未开放范围的边缘不再犬牙交错。风景区、交通枢纽、空置、只能穿过的片区与双城领土不参与
    const plain = regions.map(function (r) { return !r.scenic && !r.hub && !r.empty && !r.passOnly && !r.lockNote && !r.island ? 1 : 0; });
    for (let pass = 0; pass < 2; pass++) {
      const nxt = reg.slice(); let changed = 0;
      for (let c = 0; c < N; c++) {
        if (LM[c] < 0.5 || !plain[reg[c]]) continue;
        const i = c % W, k = reg[c]; let same = 0, land = 0, b1 = -1, n1 = 0, b2 = -1, n2 = 0;
        for (const nb of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) {
          if (nb < 0 || nb >= N || LM[nb] < 0.5) continue;
          land++; const k2 = reg[nb];
          if (k2 === k) { same++; continue; }
          if (!plain[k2] || jOf[k2] !== jOf[k]) continue;
          if (k2 === b1) n1++; else if (k2 === b2) n2++; else if (b1 < 0) { b1 = k2; n1 = 1; } else if (b2 < 0) { b2 = k2; n2 = 1; }
        }
        if (land < 3 || same > 1) continue;
        const best = n1 >= n2 ? b1 : b2, bn = Math.max(n1, n2);
        if (best >= 0 && bn >= 3) { nxt[c] = best; changed++; }
      }
      reg.set(nxt);
      if (!changed) break;
    }
  }
  City.prototype.mergeRegionFragments = function () {
    const W = this.W, N = this.N, reg = this.region, regions = this.regions, LM = this.landMax;
    const box = D.keepGrid && D.seam;
    if (box) {
      // 先按旧边界独立处理旧区。否则接缝外的陆地会改变飞地面积和相邻票数，
      // 可能使已有车站落入另一片尚未开放的区域。新旧区合并后再推算景区归属。
      const [x, y, w, h] = box, old = new Uint8Array(w * h), land = new Float32Array(w * h);
      for (let j = 0; j < h; j++) {
        const start = (y + j) * W + x;
        old.set(reg.subarray(start, start + w), j * w);
        land.set(LM.subarray(start, start + w), j * w);
      }
      mergeFragments(old, land, w, regions);
      mergeFragments(reg, LM, W, regions);
      for (let j = 0; j < h; j++) reg.set(old.subarray(j * w, (j + 1) * w), (y + j) * W + x);
    } else mergeFragments(reg, LM, W, regions);
    // 风景区每格的「所在区域」：多源广度优先，取最近的非风景区格的区域
    const host = new Uint8Array(N).fill(255), q = [];
    for (let c = 0; c < N; c++) if (!regions[reg[c]].scenic) { host[c] = reg[c]; q.push(c); }
    for (let h = 0; h < q.length; h++) {
      const c = q[h], i = c % W;
      for (const nb of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) if (nb >= 0 && nb < N && host[nb] === 255) { host[nb] = host[c]; q.push(nb); }
    }
    // host（v2.8）：离岛风景区指定开放状态随哪个片区（host: 片区 id），或不随任何片区、始终按风景区自己算（host: null）；不写时取最近的格
    regions.forEach(function (rg, k) {
      if (!rg.scenic || rg.host === undefined) return;
      const h = rg.host ? regions.findIndex(function (r) { return r.id === rg.host; }) : -1;
      for (let c = 0; c < N; c++) if (reg[c] === k) host[c] = h < 0 ? 255 : h;
    });
    this.scenicHost = host;
  };
  City.prototype.activateLandmarks = function (year) {
    let changed = false;
    for (let k = 0; k < D.landmarks.length; k++) {
      const lm = D.landmarks[k];
      if (this.landmarkOn[k] || lm.year > year) continue;
      const c0 = this.cellAt(lm.x, lm.y);
      if (c0 >= 0 && this.landFrac[c0] < 0.5 && !lm.shore) continue;   // shore（v2.8）：紧贴水边的地标，所在格按面积算是水面，也要立在真实位置
      this.landmarkOn[k] = 1; changed = true;
      this.protectLandmark(k, null);
    }
    return changed;
  };
  // 地标场地内的陆地格设为受保护（cells 为 null 时处理全部场地格，否则只处理其中的格，如刚成陆的格）
  City.prototype.protectLandmark = function (k, cells) {
    this.geoVer++;
    const lm = D.landmarks[k];
    for (const c of this.landmarkCells(lm)) {
      if (cells && !cells.has(c)) continue;
      if (this.lu[c] === LU.WATER) continue;
      this.protectedId[c] = k + 1;
      // 校园：保留为学校与机构用地（照常生成校舍与人口），只受保护
      if (lm.kind === 'campus') { this.lu[c] = LU.INST; this.plan[c] = LU.INST; this.street[c] = 1; this.dirty.add(c); continue; }
      this.lu[c] = LU.LANDMARK;
      this.pop[c] = 0; this.jobs[c] = Math.min(this.jobs[c], 300);
      this.street[c] = 1;
      this.dirty.add(c);
    }
  };

  // ---------------- 道路 ----------------
  City.prototype.edgeVerts = function (e) {
    const W = this.W, VW = this.VW;
    if (e < this.eOff[1]) { const j = (e / W) | 0, i = e % W; return [j * VW + i, j * VW + i + 1]; }
    if (e < this.eOff[2]) { const k = e - this.eOff[1]; const j = (k / VW) | 0, i = k % VW; return [j * VW + i, (j + 1) * VW + i]; }
    if (e < this.eOff[3]) { const k = e - this.eOff[2]; const j = (k / W) | 0, i = k % W; return [j * VW + i, (j + 1) * VW + i + 1]; }
    const k = e - this.eOff[3]; const j = (k / W) | 0, i = k % W; return [j * VW + i + 1, (j + 1) * VW + i];
  };
  // 两相邻顶点之间的边编号
  City.prototype.edgeBetween = function (i, j, ni, nj) {
    const W = this.W, VW = this.VW;
    if (nj === j) return this.eOff[0] + j * W + Math.min(i, ni);
    if (ni === i) return this.eOff[1] + Math.min(j, nj) * VW + i;
    const ci = Math.min(i, ni), cj = Math.min(j, nj);
    if ((ni - i) * (nj - j) > 0) return this.eOff[2] + cj * W + ci;
    return this.eOff[3] + cj * W + ci;
  };
  // 真实道路分组：同名同级道路为一组（桥梁、隧道单独成组），并确定通车年份
  City.prototype.buildRoadGroups = function () {
    const Geo = CM.Geo, self = this;
    const groups = [], byKey = new Map();
    const yearOfName = function (name, flags, p) {
      if (!name) return null;
      if (D.roadYears[name] != null) return D.roadYears[name];
      if (flags & 3) for (const k in D.bridgeYears) if (name.indexOf(k) >= 0) return D.bridgeYears[k];
      let best = null, bl = 0;
      for (const k in D.roadYears) if (k.length > bl && name.indexOf(k) === 0) { best = D.roadYears[k]; bl = k.length; }
      return best;
    };
    Geo.roads.forEach(function (r) {
      const link = (r.flags & 4) !== 0;
      // 未定年份的普通次干道按实测路段分别开放，同名路段可能属于不同片区。
      const bySection = r.cls === 2 && !(r.flags & 3) && yearOfName(r.name, r.flags, r.p) == null;
      const key = r.name && !link && !bySection ? r.name + '|' + r.cls + '|' + (r.flags & 3) : null;
      let g = key ? byKey.get(key) : null;
      if (!g) {
        g = { name: r.name, cls: r.cls, flags: r.flags & 7, ways: [], bbox: [1e9, 1e9, -1e9, -1e9], year: null, notable: false };
        groups.push(g); if (key) byKey.set(key, g);
      }
      g.ways.push(r.p);
      const b = g.bbox; b[0] = Math.min(b[0], r.bbox[0]); b[1] = Math.min(b[1], r.bbox[1]); b[2] = Math.max(b[2], r.bbox[2]); b[3] = Math.max(b[3], r.bbox[3]);
    });
    for (const sr of D.simRoads || []) {
      const p = new Float32Array([].concat.apply([], sr.p));
      groups.push({ name: sr.n, cls: sr.c, flags: 0, ways: [p], bbox: [Math.min.apply(null, sr.p.map(function (q) { return q[0]; })), Math.min.apply(null, sr.p.map(function (q) { return q[1]; })), Math.max.apply(null, sr.p.map(function (q) { return q[0]; })), Math.max.apply(null, sr.p.map(function (q) { return q[1]; }))], year: sr.y, notable: true, sim: true });
    }
    // 年份：名称表 → 跨江桥梁默认 → 所在区域开放年份
    for (const g of groups) {
      if (g.sim) continue;
      const y = yearOfName(g.name, g.flags, g.ways[0]);
      // 只为名称与年份表完全一致的道路/桥梁播报通车（匝道、辅路、出入口不单独播报；已有历史事件的不重复）
      if (y != null) { g.year = y; g.notable = y > CFG.START.y && !(g.flags & 4) && (D.roadYears[g.name] != null || D.bridgeYears[g.name] != null) && !D.events.some(function (e) { return e.title.indexOf(g.name) >= 0; }); continue; }
      let water = 0;
      if (g.flags & 3) for (const p of g.ways) for (let k = 0; k + 3 < p.length; k += 2) if (self.crossesRiver(p[k], p[k + 1], p[k + 2], p[k + 3])) water++;
      // 一图两城（v3.9）：城市写了 bridgeYear 的，所在城市的无名跨江桥梁按它（如佛山的河涌桥 1990 年已在，广州的按地图的 bridgeDefaultYear）
      if (water >= 2 && (g.flags & 3)) { const jb = CM.Juris && CM.Juris.bridgeYear ? CM.Juris.bridgeYear(self, g.ways[0]) : null; g.year = jb != null ? jb : D.bridgeDefaultYear; continue; }
      // tunnelDefaultYear（v3.8）：名称表里没有的城市隧道（名称含「隧道」）统一按这一年通车，适用于开局后才大批修隧道穿山的城市；
      // 开局前已有的隧道在 roadYears 里写开局年或更早
      if (D.tunnelDefaultYear && (g.flags & 2) && g.name && g.name.indexOf('隧道') >= 0) { g.year = Math.max(CFG.START.y, D.tunnelDefaultYear); continue; }
      const p = g.ways[0], m = (p.length / 4 | 0) * 2;
      const c = self.cellAt(p[m], p[m + 1]);
      const rg = c >= 0 ? self.regions[self.region[c]] : D.defaultRegion;
      // roadsAtStart（v2.9）：开局时已经建成的城市，既有道路一开始就在，片区开放只决定能不能建设
      g.year = rg.scenic || rg.open == null || D.roadsAtStart ? CFG.START.y : Math.max(CFG.START.y, rg.open);
      if (g.cls === 2 && !(g.flags & 3) && !rg.scenic && !rg.park && !rg.hub && !rg.empty && !rg.passOnly && !rg.lockNote) g.grow = true;
    }
    // linkRoadYears（v2.8）：没有名称的快速路匝道跟随相连的晚通车道路，快速路还没修时匝道不先出现（连续匝道逐轮传递）
    if (D.linkRoadYears) {
      const touch = function (x, y, g) { const b = g.bbox; if (x < b[0] - 0.3 || x > b[2] + 0.3 || y < b[1] - 0.3 || y > b[3] + 0.3) return false; for (const p of g.ways) for (let k = 0; k + 3 < p.length; k += 2) if (U.distToSeg(x, y, p[k], p[k + 1], p[k + 2], p[k + 3]) < 0.15) return true; return false; };
      const links = groups.filter(function (g) { return !g.sim && !g.name && g.cls === 4; });
      for (let round = 0; round < 4; round++) {
        const later = groups.filter(function (g) { return !g.sim && g.year > CFG.START.y && g.cls >= 3 && (g.name || round > 0); });
        let moved = 0;
        for (const g of links) for (const p of g.ways) for (const e of [0, p.length - 2]) for (const m of later) if (m !== g && m.year > g.year && touch(p[e], p[e + 1], m)) { g.year = m.year; moved++; }
        if (!moved) break;
      }
    }
    // 填海土地上的道路：不早于该处填海成陆的年份（道路有三成以上的点在填海范围内，或桥梁接到填海土地上）
    // 按平滑后的实际填海范围（reclaimGeom）判断，旧陆地上的道路不受多边形近似范围的影响
    const rf = this.reclaimFeats(false), rgm = rf.length ? this.reclaimGeom().mask : null, FW = this.FW, FH = this.FH;
    const inRc = function (x, y, k) { const i = Math.floor(x * FS), j = Math.floor(y * FS); return i >= 0 && j >= 0 && i < FW && j < FH && rgm[j * FW + i] === 60001 + k; };
    if (rf.length) for (const g of groups) {
      for (const f of rf) {
        const a = g.bbox, b = f.bbox;
        if (a[0] > b[2] || a[2] < b[0] || a[1] > b[3] || a[3] < b[1]) continue;
        let n = 0, inside = 0;
        for (const p of g.ways) for (let k = 0; k + 1 < p.length; k += 2) { n++; if (inRc(p[k], p[k + 1], f.k)) inside++; }
        if (inside && (inside >= 0.3 * n || (g.flags & 3))) g.year = Math.max(g.year, D.reclaim[f.k].year);
      }
    }
    // 随开发延伸的道路：沿线每隔约一格取样（去重），openGrowRoads 按这些格是否已开发判断
    for (const g of groups) {
      if (!g.grow) continue;
      const seen = new Set();
      for (const p of g.ways) for (let q = 0; q + 3 < p.length; q += 2) {
        const dx = p[q + 2] - p[q], dy = p[q + 3] - p[q + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
        for (let s = 0; s <= n; s++) { const c = self.cellAt(p[q] + dx * s / n, p[q + 1] + dy * s / n); if (c >= 0) seen.add(c); }
      }
      g.cells = Int32Array.from(seen);
    }
    this.roadGroups = groups;
    this.growRoads = groups.flatMap((g, i) => g.grow ? [i] : []);
    this.roadWays = [];
    groups.forEach(function (g, gi) { for (const p of g.ways) self.roadWays.push({ g: gi, p: p, bbox: CM.Geo.bbox(p) }); });
    this.roadWayBk = CM.Geo.buckets(this.roadWays, 4, this.W, this.H);
    this.roadNames = [''].concat(groups.map(function (g) { return g.name; }));
    this.roadsBuilt = new Uint8Array(groups.length);
  };
  City.prototype.applyRoads = function (year) { const it = this.applyRoadsGen(year); let r = it.next(); while (!r.done) r = it.next(); return r.value; };
  City.prototype.applyRoadsGen = function* (year, savedGrowth) {
    // 道路按年推进，铁路还需处理年中通车和年中存档恢复。
    let changed = this.updateRail(Math.floor(this.clockY) === year ? this.clockY : year);
    const groups = this.roadGroups;
    for (let k = 0; k < groups.length; k++) {
      const g = groups[k];
      if (this.roadsBuilt[k] || g.year > year || g.grow) continue;
      if ((k & 127) === 127) yield;
      this.buildRoadGroup(k, year); changed = true;
    }
    this.openGrowRoads(year, savedGrowth);
    if (changed) { this.version++; this.geoVer++; }
    return changed;
  };
  City.prototype.edgeNameBefore = function (k, cur) {
    if (cur < 0) return true;
    const named = !!this.roadGroups[k].name, curNamed = !!(this.roadGroups[cur] && this.roadGroups[cur].name);
    return named !== curNamed ? named : k < cur;
  };
  City.prototype.buildRoadGroup = function (k, year) {
    const g = this.roadGroups[k], BW = this.BW, BH = this.BH, bm = this.bmask;
    const notWater = function (v) { return v < 3; };
    this.roadsBuilt[k] = 1;
    // 建筑避让
    const hw = g.cls === 4 ? 0.1 : (g.cls === 3 ? 0.075 : 0.05);
    if (!(g.flags & 2)) for (const p of g.ways) Geo2().stroke(bm, BW, BH, BS, p, (g.flags & 4) ? 0.04 : hw, 2, notWater);
    // 车行格网：快速路与主干道（匝道除外）
    if (g.cls >= 3 && !(g.flags & 4)) {
      for (const p of g.ways) {
        for (let q = 0; q + 3 < p.length; q += 2) {
          let i = U.clamp(Math.round(p[q]), 0, this.W), j = U.clamp(Math.round(p[q + 1]), 0, this.H);
          const i1 = U.clamp(Math.round(p[q + 2]), 0, this.W), j1 = U.clamp(Math.round(p[q + 3]), 0, this.H);
          const dx = Math.abs(i1 - i), dy = Math.abs(j1 - j), sx = i < i1 ? 1 : -1, sy = j < j1 ? 1 : -1;
          let err = dx - dy, guard = 0;
          while ((i !== i1 || j !== j1) && guard++ < 1000) {
            const e2 = 2 * err; let ni = i, nj = j;
            if (e2 > -dy) { err -= dy; ni += sx; }
            if (e2 < dx) { err += dx; nj += sy; }
            const e = this.edgeBetween(i, j, ni, nj);
            if (g.cls > this.eArt[e] || (g.cls === this.eArt[e] && this.edgeNameBefore(k, this.eName[e] - 1))) { this.eArt[e] = g.cls; this.eName[e] = k + 1; }
            i = ni; j = nj;
          }
        }
      }
    }
    // 道路沿线的格重新绘制
    const b = g.bbox;
    if (year > CFG.START.y || this.version > 0) for (let jj = Math.max(0, Math.floor(b[1])); jj <= Math.min(this.H - 1, Math.floor(b[3])); jj++) for (let ii = Math.max(0, Math.floor(b[0])); ii <= Math.min(this.W - 1, Math.floor(b[2])); ii++) this.dirty.add(jj * this.W + ii);
  };

  // 存档按路段线形识别已开放道路，分组增删或排序变化后仍能找到相同路段。
  function grownRoadKey(group) {
    const p = group.ways[0];
    return p.length + ":" + p[0] + ":" + p[1] + ":" + U.fnv(p.join(","));
  }
  City.prototype.openGrowRoads = function (year, savedGrowth) {
    const street = this.street, W = this.W, N = this.N;
    const saved = Array.isArray(savedGrowth) ? new Set(savedGrowth) : null;
    let opened = 0;
    for (const k of this.growRoads || []) {
      const g = this.roadGroups[k];
      if (this.roadsBuilt[k] || g.year > year) continue;
      const cells = g.cells;
      let urban = 0;
      for (const c of cells) {
        const i = c % W;
        if (street[c] || (i > 0 && street[c - 1]) || (i < W - 1 && street[c + 1]) ||
            (c >= W && street[c - W]) || (c + W < N && street[c + W])) urban++;
      }
      if ((!cells.length || urban * 3 < cells.length) && !saved?.has(grownRoadKey(g))) continue;
      this.buildRoadGroup(k, year); opened++;
    }
    if (opened) { this.version++; this.roadGrowthVersion++; }
    return opened;
  };
  function Geo2() { return CM.Geo; }
  // ---------------- 地面铁路（v1.9） ----------------
  // 普通铁路不参与乘客出行模拟，但地面铁路（非高架、非隧道）是城市空间的阻隔：在没有道口、地道或天桥的地方阻断步行与支路、次干道。
  // 合法通道 = 真实道路（已通车）或街道（所在街区已开发）跨越铁路的位置；格网边在通道附近（RAIL_R 以内）越过铁路时绕行到通道通过，
  // 否则阻断。主干道与快速路按真实道路处理（立交或道口），不受影响。高架铁路下方可以通行，隧道不构成阻隔。
  // 几何按地图缓存（与年份无关）；铁路是否运营按开通年份（未标年份的高铁按地图的高铁年份）每月判断。
  const RAIL_CACHE = new WeakMap(), RAIL_R = 0.7;
  function segT(ax, ay, bx, by, cx, cy, dx, dy) {
    const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy, den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12) return -1;
    const qx = cx - ax, qy = cy - ay, t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
    return t < 0 || t > 1 || u < 0 || u > 1 ? -1 : t;
  }
  City.prototype.railGeom = function () {
    const Geo = CM.Geo, W = this.W, H = this.H;
    const hit = RAIL_CACHE.get(Geo.rail);
    if (hit && hit.W === W && hit.H === H && hit.nWays === this.roadWays.length) return hit;
    // 铁路线段：kind 0 地面（含路堤），1 高架；隧道不计
    const ax = [], ay = [], bx = [], by = [], fk = [], kind = [];
    Geo.rail.forEach(function (r, k) {
      if (r.flags & 2) return;
      const p = r.p, kd = (r.flags & 1) ? 1 : 0;
      for (let q = 0; q + 3 < p.length; q += 2) { ax.push(p[q]); ay.push(p[q + 1]); bx.push(p[q + 2]); by.push(p[q + 3]); fk.push(k); kind.push(kd); }
    });
    const n = fk.length, bk = new Array(W * H);
    for (let i = 0; i < n; i++) {
      const i0 = U.clamp(Math.floor(Math.min(ax[i], bx[i])), 0, W - 1), i1 = U.clamp(Math.floor(Math.max(ax[i], bx[i])), 0, W - 1);
      const j0 = U.clamp(Math.floor(Math.min(ay[i], by[i])), 0, H - 1), j1 = U.clamp(Math.floor(Math.max(ay[i], by[i])), 0, H - 1);
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) { const t = j * W + ii; (bk[t] || (bk[t] = [])).push(i); }
    }
    const R = { W: W, H: H, nWays: this.roadWays.length, n: n, ax: Float32Array.from(ax), ay: Float32Array.from(ay), bx: Float32Array.from(bx), by: Float32Array.from(by), fk: Int32Array.from(fk), kind: Uint8Array.from(kind), bk: bk };
    // 线段 (x0,y0)-(x1,y1) 与地面铁路的交点
    const surfHits = function (x0, y0, x1, y1, cb) {
      const i0 = U.clamp(Math.floor(Math.min(x0, x1)), 0, W - 1), i1 = U.clamp(Math.floor(Math.max(x0, x1)), 0, W - 1);
      const j0 = U.clamp(Math.floor(Math.min(y0, y1)), 0, H - 1), j1 = U.clamp(Math.floor(Math.max(y0, y1)), 0, H - 1);
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const list = bk[j * W + ii]; if (!list) continue;
        for (const s of list) {
          if (R.kind[s]) continue;
          const t = segT(x0, y0, x1, y1, R.ax[s], R.ay[s], R.bx[s], R.by[s]);
          if (t >= 0) cb(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s);
        }
      }
    };
    R.surfHits = surfHits;
    // 合法通道：真实道路（g ≥ 0 为道路组）与街道（g = −1）跨越地面铁路的位置
    const cx = [], cy = [], cg = [];
    const scan = function (p, g) { for (let q = 0; q + 3 < p.length; q += 2) surfHits(p[q], p[q + 1], p[q + 2], p[q + 3], function (x, y) { cx.push(x); cy.push(y); cg.push(g); }); };
    for (const w of this.roadWays) scan(w.p, w.g);
    for (const s of Geo.streets) scan(s.p, -1);
    const cbk = new Array(W * H);
    for (let i = 0; i < cx.length; i++) { const t = U.clamp(Math.floor(cy[i]), 0, H - 1) * W + U.clamp(Math.floor(cx[i]), 0, W - 1); (cbk[t] || (cbk[t] = [])).push(i); }
    R.cross = { x: Float32Array.from(cx), y: Float32Array.from(cy), g: Int32Array.from(cg), bk: cbk };
    // 格网边越过地面铁路的位置（每条边每条铁路线最多记一次）
    const ee = [], ex = [], ey = [], ek = [];
    const nTot = this.eCls.length, VW = this.VW;
    for (let e = 0; e < nTot; e++) {
      const uv = this.edgeVerts(e), x0 = uv[0] % VW, y0 = (uv[0] / VW) | 0, x1 = uv[1] % VW, y1 = (uv[1] / VW) | 0;
      let lastK = -1;
      surfHits(x0, y0, x1, y1, function (x, y, s) { const k = R.fk[s]; if (k === lastK) return; lastK = k; ee.push(e); ex.push(x); ey.push(y); ek.push(k); });
    }
    R.edge = { e: Int32Array.from(ee), x: Float32Array.from(ex), y: Float32Array.from(ey), k: Int32Array.from(ek) };
    RAIL_CACHE.set(Geo.rail, R);
    return R;
  };
  City.railActiveAt = function (r, year) { return year >= CM.Geo.railOpenYear(r) && !(r.close && year >= r.close); };
  // 按年份更新运营中的铁路；返回是否有变化（新线开通时需要重建步行与道路网络）
  City.prototype.updateRail = function (year) {
    const rail = CM.Geo.rail || [];
    // 没有名称和年份的铁路（开局很早、大量线路当时还没修的地图，D.railByRegion）：随所在片区开放出现
    if (D.railByRegion && !rail._byRegion) {
      rail._byRegion = true;
      for (const r of rail) { if (r.name || r.year) continue; const m = (r.p.length >> 2) * 2, k = this.cellAt(r.p[m], r.p[m + 1]); if (k < 0) continue; const o = this.regions[this.region[k]].open; if (o != null && o > CFG.START.y) r.year = o; }
      CM.Geo.resetRailJoins();
    }
    const on = new Uint8Array(rail.length);
    let changed = !this.railOn || this.railOn.length !== on.length;
    for (let k = 0; k < rail.length; k++) { on[k] = City.railActiveAt(rail[k], year) ? 1 : 0; if (!changed && on[k] !== this.railOn[k]) changed = true; }
    this.railOn = on; this.railYear = year; if (changed) this.geoVer++;
    return changed && this.version > 0;
  };
  // 每条格网边的铁路状态：eRail 0 无、1 绕行到附近通道（eRailDet 为附加米数）、2 阻断
  City.prototype.computeRailBlock = function () {
    const nTot = this.eCls.length;
    if (!this.eRail || this.eRail.length !== nTot) { this.eRail = new Uint8Array(nTot); this.eRailDet = new Float32Array(nTot); }
    const eR = this.eRail, eD = this.eRailDet;
    eR.fill(0); eD.fill(0);
    if (!this.railOn || !this.railOn.some(function (v) { return v; })) return;
    const R = this.railGeom(), W = this.W, H = this.H, C = R.cross, E = R.edge, st = this.street, built = this.roadsBuilt;
    const legal = (i) => {
      const g = C.g[i];
      if (g >= 0) return !!built[g];
      const ci = Math.floor(C.x[i]), cj = Math.floor(C.y[i]);
      for (let j = cj - 1; j <= cj + 1; j++) for (let ii = ci - 1; ii <= ci + 1; ii++) if (ii >= 0 && j >= 0 && ii < W && j < H && st[j * W + ii]) return true;
      return false;
    };
    for (let q = 0; q < E.e.length; q++) {
      const e = E.e[q];
      if (!this.railOn[E.k[q]] || eR[e] === 2) continue;
      const x = E.x[q], y = E.y[q];
      let best = Infinity;
      for (let j = Math.max(0, Math.floor(y - RAIL_R)); j <= Math.min(H - 1, Math.floor(y + RAIL_R)); j++) for (let i = Math.max(0, Math.floor(x - RAIL_R)); i <= Math.min(W - 1, Math.floor(x + RAIL_R)); i++) {
        const list = C.bk[j * W + i]; if (!list) continue;
        for (const c of list) { const d = U.dist(x, y, C.x[c], C.y[c]); if (d < best && d <= RAIL_R && legal(c)) best = d; }
      }
      if (best === Infinity) { eR[e] = 2; eD[e] = 0; }
      else { eR[e] = 1; eD[e] = Math.max(eD[e], 2 * Math.max(0, best - 0.15) * CFG.CELL_M); }
    }
  };
  // 折线与运营中铁路的交叉：surf 地面铁路、via 高架铁路；同一走廊的多股轨道（相距不足约 150 m）计为一处
  City.prototype.railCross = function (pts) {
    const out = { surf: [], via: [] };
    if (!this.railOn || !CM.Geo.rail.length) return out;
    const R = this.railGeom(), W = this.W, H = this.H, on = this.railOn;
    for (let q = 0; q + 1 < pts.length; q++) {
      const x0 = pts[q][0], y0 = pts[q][1], x1 = pts[q + 1][0], y1 = pts[q + 1][1];
      const i0 = U.clamp(Math.floor(Math.min(x0, x1)), 0, W - 1), i1 = U.clamp(Math.floor(Math.max(x0, x1)), 0, W - 1);
      const j0 = U.clamp(Math.floor(Math.min(y0, y1)), 0, H - 1), j1 = U.clamp(Math.floor(Math.max(y0, y1)), 0, H - 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const list = R.bk[j * W + i]; if (!list) continue;
        for (const s of list) {
          if (!on[R.fk[s]]) continue;
          const t = segT(x0, y0, x1, y1, R.ax[s], R.ay[s], R.bx[s], R.by[s]); if (t < 0) continue;
          const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, arr = R.kind[s] ? out.via : out.surf;
          if (!arr.some(function (p) { return U.dist(p[0], p[1], x, y) < 0.6; })) arr.push([x, y, R.fk[s]]);
        }
      }
    }
    return out;
  };
  // 到最近的运营中地面铁路的距离（格，只查 1.5 格以内）
  City.prototype.railDist = function (x, y) {
    if (!this.railOn || !CM.Geo.rail.length) return Infinity;
    const R = this.railGeom(), W = this.W, H = this.H;
    let best = Infinity;
    for (let j = Math.max(0, Math.floor(y - 1.5)); j <= Math.min(H - 1, Math.floor(y + 1.5)); j++) for (let i = Math.max(0, Math.floor(x - 1.5)); i <= Math.min(W - 1, Math.floor(x + 1.5)); i++) {
      const list = R.bk[j * W + i]; if (!list) continue;
      for (const s of list) { if (R.kind[s] || !this.railOn[R.fk[s]]) continue; const d = segDist(x, y, R.ax[s], R.ay[s], R.bx[s], R.by[s]); if (d < best) best = d; }
    }
    return best;
  };
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    let t = L > 0 ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return Math.hypot(ax + dx * t - px, ay + dy * t - py);
  }

  // 根据街区开发情况生成支路与次干道（系统建设）
  City.prototype.updateStreets = function () {
    const W = this.W, H = this.H, Z = CFG.ZONE, st = this.street;
    const cls = this.eCls;
    cls.set(this.eArt);
    const hasSt = function (i, j) { return i >= 0 && j >= 0 && i < W && j < H && st[j * W + i] === 1; };
    // 横向边 (i,j)-(i+1,j)：相邻格 (i,j-1) 与 (i,j)
    for (let j = 0; j <= H; j++) {
      for (let i = 0; i < W; i++) {
        const e = this.eOff[0] + j * W + i;
        if (this.eBlock[e]) continue;
        if (hasSt(i, j - 1) || hasSt(i, j)) {
          const want = (j % Z === 0) ? 2 : 1;
          if (cls[e] < want) cls[e] = want;
        }
      }
    }
    for (let j = 0; j < H; j++) {
      for (let i = 0; i <= W; i++) {
        const e = this.eOff[1] + j * this.VW + i;
        if (this.eBlock[e]) continue;
        if (hasSt(i - 1, j) || hasSt(i, j)) {
          const want = (i % Z === 0) ? 2 : 1;
          if (cls[e] < want) cls[e] = want;
        }
      }
    }
  };

  // 构建步行图（CSR）与汽车图（收缩后的路段 + 小区连接线）
  // 分步执行（v2.5 性能）：月结时每步之间让出主线程；结果与一次算完相同
  City.prototype.buildGraphs = function () { const it = this.buildGraphsGen(); while (!it.next().done); };
  City.prototype.buildGraphsGen = function* () {
    const V = this.V, VW = this.VW, nTot = this.eCls.length;
    const vx = this.vx, vy = this.vy, CM_ = CFG.CELL_M;
    // 地面铁路：没有通道处阻断支路与次干道（含步行），有通道时绕行（v1.9）
    this.computeRailBlock();
    yield;
    const eRail = this.eRail, eDet = this.eRailDet;
    // ---- 步行 ----
    // 同一次建图内缓存常用数学函数。步行边按既有边号顺序写入，保持等长路径的先后不变。
    const {sqrt,min,max}=Math;
    const width=this.W, vertical=this.eOff[1], diag=this.eOff[2], otherDiag=this.eOff[3];
    const firstVertex=e=>{
      if(e<vertical)return e+((e/width)|0);
      if(e<diag)return e-vertical;
      const a=e<otherDiag?e-diag:e-otherDiag;
      return a+((a/width)|0)+(e<otherDiag?0:1);
    };
    const span=e=>e<vertical?1:e<diag?VW:e<otherDiag?VW+1:VW-1;
    const wDeg = new Int32Array(V + 1);
    const walkable = new Uint8Array(nTot);
    for (let e = 0; e < nTot; e++) {
      const c = this.eCls[e];
      if (c < 1 || c === 4) continue;
      if ((this.eBlock[e] && c < 3) || this.eBlock[e] === 2) continue;
      if (eRail[e] === 2 && c < 3) continue;
      walkable[e] = 1;
      const a=firstVertex(e); wDeg[a]++; wDeg[a+span(e)]++;
    }
    const wStart = new Int32Array(V + 1);
    for (let v = 0; v < V; v++) wStart[v + 1] = wStart[v] + wDeg[v];
    const wTo = new Int32Array(wStart[V]), wLen = new Float32Array(wStart[V]);
    const fill = new Int32Array(V);
    for (let e = 0; e < nTot; e++) {
      if (!walkable[e]) continue;
      const a=firstVertex(e), b=a+span(e), dx=vx[b]-vx[a], dy=vy[b]-vy[a];
      const L = sqrt(dx*dx+dy*dy) * CM_ + (this.eCls[e] < 3 ? eDet[e] : 0);
      wTo[wStart[a] + fill[a]] = b; wLen[wStart[a] + fill[a]] = L; fill[a]++;
      wTo[wStart[b] + fill[b]] = a; wLen[wStart[b] + fill[b]] = L; fill[b]++;
    }
    const walk = { start: wStart, to: wTo, len: wLen, deg: wDeg };

    yield;
    // ---- 汽车 ----
    // New pedestrian streets often leave the car graph exactly unchanged. Compare
    // all effective inputs instead of rebuilding contraction, snapping and OD links.
    const prior = this._carInputs;
    const sg = CFG.road.signal || {}, rules = CFG.CELL_M + '|' + CFG.ZONE + '|' + CFG.road.speed.join(',') + '|' + CFG.road.cap.join(',') + '|' + [sg.main, sg.minor, sg.fw].join(',');
    let same = !!(this.car && prior && prior.rules === rules && prior.ways === this.roadWays && prior.cls.length === nTot && prior.vx.length === V);
    if (same) for (let v = 0; v < V; v++) if (prior.vx[v] !== vx[v] || prior.vy[v] !== vy[v]) { same = false; break; }
    // 第三方城市没有本城的人口岗位，内部道路不进本城汽车网络。保留通往市界的路段。
    const offR = this.regions.map(r => !!r.foreign);
    let offV = null;
    if (offR.some(Boolean)) {
      const W = this.W, H = this.H;
      offV = new Uint8Array(V);
      // 只算陆地：界河上的桥和过河段（河面常划在对方或第三方一侧）保留，否则河中岛会和本城路网断开
      const offCell = function (i, j) { if (i < 0 || j < 0 || i >= W || j >= H) return true; const c = j * W + i; return offR[this.region[c]] && this.landFrac[c] >= 0.5; }.bind(this);
      for (let v = 0; v < V; v++) { const i = v % VW, j = (v / VW) | 0; offV[v] = offCell(i - 1, j - 1) && offCell(i, j - 1) && offCell(i - 1, j) && offCell(i, j) ? 1 : 0; }
    }
    const carOn = function (e, c) {
      if (!(c >= 2 && this.eBlock[e] !== 2 && !(c < 3 && (this.eBlock[e] || eRail[e] === 2)))) return false;
      if (offV) { const uv = this.edgeVerts(e); if (offV[uv[0]] && offV[uv[1]]) return false; }
      return true;
    }.bind(this);
    const detOf = function (e, c) { return c < 3 ? eDet[e] : 0; };
    if (same && !prior.det) same = false;
    if (same) for (let e = 0; e < nTot; e++) {
      const c = this.eCls[e], active = carOn(e, c);
      if (prior.cls[e] !== (active ? c : 0) || prior.name[e] !== (active ? this.eName[e] : 0) || prior.block[e] !== (active ? this.eBlock[e] : 0) || prior.det[e] !== (active ? Math.fround(detOf(e, c)) : 0)) { same = false; break; }
    }
    if (same) { this.walk = walk; this.roadVersion++; return; }
    const cDeg = new Int32Array(V);
    const carE = [];
    for (let e = 0; e < nTot; e++) {
      const c = this.eCls[e];
      if (!carOn(e, c)) continue;
      carE.push(e);
      const uv = this.edgeVerts(e); cDeg[uv[0]]++; cDeg[uv[1]]++;
    }
    const cStart = new Int32Array(V + 1);
    for (let v = 0; v < V; v++) cStart[v + 1] = cStart[v] + cDeg[v];
    const cEdge = new Int32Array(cStart[V]);
    const cf = new Int32Array(V);
    for (const e of carE) {
      const uv = this.edgeVerts(e);
      cEdge[cStart[uv[0]] + cf[uv[0]]++] = e;
      cEdge[cStart[uv[1]] + cf[uv[1]]++] = e;
    }
    const forced = new Uint8Array(V);
    for (let v = 0; v < V; v++) {
      const d = cDeg[v];
      if (d === 0) continue;
      if (d !== 2) { forced[v] = 1; continue; }
      const e1 = cEdge[cStart[v]], e2 = cEdge[cStart[v] + 1];
      if (this.eCls[e1] !== this.eCls[e2] || this.eName[e1] !== this.eName[e2]) forced[v] = 1;
    }
    yield;
    // 小区连接点
    const Z = CFG.ZONE, ZW = this.W / Z, ZH = this.H / Z;
    const zoneCand = [];
    // 小区最多取三个相互分开的连接点。复用一个小区的空间，按最近距离稳定选择，
    // 不为被排除的候选建数组，也不排序。相同距离仍优先取行列遍历时遇到的第一个。
    const maxCandidates=(Z+19)*(Z+19);
    const candidates=new Int32Array(maxCandidates), distance=new Float64Array(maxCandidates);
    // 月结按耗时切分。让出期间保留上一份完整路网供画面使用。
    const sliceMs = CFG.perf.trafficBuildMs;
    let sliceAt = performance.now();
    for (let zj = 0; zj < ZH; zj++) {
      for (let zi = 0; zi < ZW; zi++) {
        if (zoneCand.length > 0 && (zoneCand.length & 15) === 0 && performance.now() - sliceAt >= sliceMs) { yield; sliceAt = performance.now(); }
        const cx = zi * Z + Z / 2, cy = zj * Z + Z / 2;
        let count=0;
        for(let rad=1;rad<=9&&!count;rad+=rad<3?2:3){
          const left=max(0,zi*Z-rad),right=min(this.W,zi*Z+Z+rad);
          const top=max(0,zj*Z-rad),bottom=min(this.H,zj*Z+Z+rad);
          for(let j=top;j<=bottom;j++)for(let v=j*VW+left,last=j*VW+right;v<=last;v++){
            if(!cDeg[v])continue;
            const dx=cx-vx[v],dy=cy-vy[v];
            candidates[count]=v;
            distance[count++]=sqrt(dx*dx+dy*dy);
          }
        }
        const pick=[];
        while(pick.length<3){
          let at=-1, best=Infinity;
          for(let k=0;k<count;k++)if(distance[k]<best){at=k;best=distance[k];}
          if(at<0)break;
          const v=candidates[at];
          pick.push([v,best]);forced[v]=1;
          if(pick.length===3)break;
          for(let k=0;k<count;k++)if(distance[k]!==Infinity){
            const w=candidates[k],dx=vx[w]-vx[v],dy=vy[w]-vy[v];
            if(sqrt(dx*dx+dy*dy)<1.6)distance[k]=Infinity;
          }
        }
        zoneCand.push(pick);
      }
    }
    yield; sliceAt = performance.now();
    // 收缩路段
    const visited = new Uint8Array(nTot);
    const links = [];
    const self = this;
    function walkChain(s, e0) {
      const verts = [s];
      let cur = s, e = e0, lenM = 0, bridge = 0, guard = 0;
      for (;;) {
        visited[e] = 1;
        const uv = self.edgeVerts(e);
        const nxt = uv[0] === cur ? uv[1] : uv[0];
        lenM += U.dist(vx[cur], vy[cur], vx[nxt], vy[nxt]) * CM_ + detOf(e, self.eCls[e]);
        if (self.eBlock[e]) bridge = 1;
        verts.push(nxt);
        if (forced[nxt] || guard++ > 5000) break;
        let ne = -1;
        for (let k = cStart[nxt]; k < cStart[nxt + 1]; k++) if (cEdge[k] !== e) { ne = cEdge[k]; break; }
        if (ne < 0 || visited[ne]) break;
        cur = nxt; e = ne;
      }
      links.push({ verts: verts, lenM: lenM, cls: self.eCls[e0], name: self.eName[e0], bridge: bridge });
    }
    for (let v = 0; v < V; v++) {
      if ((v & 1023) === 1023 && performance.now() - sliceAt >= sliceMs) { yield; sliceAt = performance.now(); }
      if (!forced[v]) continue;
      for (let k = cStart[v]; k < cStart[v + 1]; k++) if (!visited[cEdge[k]]) walkChain(v, cEdge[k]);
    }
    for (const e of carE) if (!visited[e]) { const uv = this.edgeVerts(e); forced[uv[0]] = 1; walkChain(uv[0], e); }

    // 节点编号
    const vertNode = new Int32Array(V).fill(-1);
    const nodeVert = [];
    const nodeOf = function (v) { if (vertNode[v] < 0) { vertNode[v] = nodeVert.length; nodeVert.push(v); } return vertNode[v]; };
    for (const L of links) { L.a = nodeOf(L.verts[0]); L.b = nodeOf(L.verts[L.verts.length - 1]); }
    const nN = nodeVert.length, nA = links.length * 2;
    const arcFrom = new Int32Array(nA), arcTo = new Int32Array(nA), arcLen = new Float32Array(nA), arcCap = new Float32Array(nA), arcT0 = new Float32Array(nA);
    const outDeg = new Int32Array(nN + 1);
    for (let k = 0; k < links.length; k++) {
      if ((k & 31) === 31 && performance.now() - sliceAt >= sliceMs) { yield; sliceAt = performance.now(); }
      const L = links[k];
      L.id = k;
      L.key = Math.min(L.verts[0], L.verts[L.verts.length - 1]) + '_' + Math.max(L.verts[0], L.verts[L.verts.length - 1]) + '_' + L.verts.length;
      const cap = CFG.road.cap[L.cls] * (L.bridge ? 0.75 : 1);
      const t0 = L.lenM / (CFG.road.speed[L.cls] * 1000 / 60);
      arcFrom[2 * k] = L.a; arcTo[2 * k] = L.b; arcFrom[2 * k + 1] = L.b; arcTo[2 * k + 1] = L.a;
      arcLen[2 * k] = arcLen[2 * k + 1] = L.lenM;
      arcCap[2 * k] = arcCap[2 * k + 1] = cap;
      arcT0[2 * k] = arcT0[2 * k + 1] = Math.max(0.05, t0);
      outDeg[L.a]++; outDeg[L.b]++;
      // 几何
      let pts = L.verts.map(function (v) { return [vx[v], vy[v]]; });
      // 贴合真实道路线形（车辆沿真实道路行驶）；无法贴合的格网连接线只参与模拟、不显示车辆
      const real = L.name ? this.snapToRoad(L.name, pts, L) : null;
      if (real) { pts = real; L.real = true; }
      else if (L.cls >= 3 && pts.length > 2) pts = U.chaikin(pts, 2);
      L.pts = pts; L.cum = U.cumLen(pts);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      L.bbox = [x0, y0, x1, y1];
    }
    // 路口等灯（v4.1，CFG.road.signal）：驶入三条及以上道路相交的节点时加等灯时间；本路是路口最高等级道路时等得少，横穿更高等级道路时等得久
    if (sg.main || sg.minor || sg.fw) {
      const topCls = new Uint8Array(nN);
      for (const L of links) { if (L.cls > topCls[L.a]) topCls[L.a] = L.cls; if (L.cls > topCls[L.b]) topCls[L.b] = L.cls; }
      for (let a = 0; a < nA; a++) {
        const n = arcTo[a], L = links[a >> 1]; if (outDeg[n] < 3) continue;
        arcT0[a] += L.cls >= 4 ? (sg.fw || 0) : L.cls >= topCls[n] ? (sg.main || 0) : (sg.minor || 0);
      }
    }
    const outStart = new Int32Array(nN + 1);
    for (let n = 0; n < nN; n++) outStart[n + 1] = outStart[n] + outDeg[n];
    const outArc = new Int32Array(nA);
    const of = new Int32Array(nN);
    for (let a = 0; a < nA; a++) { const f = arcFrom[a]; outArc[outStart[f] + of[f]++] = a; }
    const zoneConn = zoneCand.map(function (pick) {
      return pick.map(function (p) {
        const m = p[1] * CM_;
        return { node: vertNode[p[0]], t: m / 250 + 1.0, km: m / 1000 };
      }).filter(function (c) { return c.node >= 0; });
    });
    this.walk = walk;
    this.car = { nN: nN, nA: nA, nodeVert: nodeVert, vertNode: vertNode, arcFrom: arcFrom, arcTo: arcTo, arcLen: arcLen, arcCap: arcCap, arcT0: arcT0, outStart: outStart, outArc: outArc, links: links, zoneConn: zoneConn };

    // 主干道旁的格（用于新区沿路开发）
    this.nearArt = new Uint8Array(this.N);
    for (let e = 0; e < nTot; e++) {
      if (this.eCls[e] < 3) continue;
      const uv = this.edgeVerts(e);
      for (const v of uv) {
        const i = v % VW, j = (v / VW) | 0;
        for (let dj = -1; dj <= 0; dj++) for (let di = -1; di <= 0; di++) {
          const ci = i + di, cj = j + dj;
          if (ci >= 0 && cj >= 0 && ci < this.W && cj < this.H) this.nearArt[cj * this.W + ci] = 1;
        }
      }
    }
    const inputs = { rules: rules, ways: this.roadWays, vx: Float64Array.from(vx), vy: Float64Array.from(vy), cls: new Uint8Array(nTot), name: new Int32Array(nTot), block: new Uint8Array(nTot), det: new Float32Array(nTot) };
    for (let e = 0; e < nTot; e++) {
      const c = this.eCls[e];
      if (!carOn(e, c)) continue;
      inputs.cls[e] = c; inputs.name[e] = this.eName[e]; inputs.block[e] = this.eBlock[e]; inputs.det[e] = detOf(e, c);
    }
    this._carInputs = inputs;
    this.roadVersion++;
  };

  // 把格网路段投影到所属真实道路上，取两端投影点之间的真实折线
  function projPoly(p, x, y) {
    let best = { d: 1e9, k: 0, t: 0, s: 0 }, acc = 0;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], ay = p[k + 1], dx = p[k + 2] - ax, dy = p[k + 3] - ay, L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
      let t = L2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / L2 : 0; t = t < 0 ? 0 : (t > 1 ? 1 : t);
      const qx = ax + dx * t - x, qy = ay + dy * t - y, d = Math.sqrt(qx * qx + qy * qy);
      if (d < best.d) best = { d: d, k: k / 2, t: t, s: acc + L * t, x: ax + dx * t, y: ay + dy * t };
      acc += L;
    }
    return best;
  }
  City.prototype.snapToRoad = function (name, pts, link) {
    const g = this.roadGroups[name - 1]; if (!g) return null;
    const a = pts[0], b = pts[pts.length - 1];
    let latLen = 0; for (let k = 1; k < pts.length; k++) latLen += U.dist(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]);
    let best = null, bd = 1.5;
    const plan = CM.RoadPlan?.geometry(this);
    for (const original of g.ways) {
      const i = plan ? plan.bySource.get(original) : undefined;
      const p = i != null ? plan.ways[i].p : original;
      if (p.length < 4) continue;
      const A = projPoly(p, a[0], a[1]); if (A.d > 0.8) continue;
      const B = projPoly(p, b[0], b[1]); if (B.d > 0.8) continue;
      const len = Math.abs(B.s - A.s);
      if (len < latLen * 0.35 || len > latLen * 2.5 + 0.5) continue;
      if (A.d + B.d < bd) { bd = A.d + B.d; best = [p, A, B, i]; }
    }
    if (!best) return null;
    const p = best[0], A = best[1], B = best[2], out = [[A.x, A.y]];
    if (link && best[3] != null) {
      link.drawWay=best[3]; link.drawFlags=g.flags; link.drawClass=g.cls;
      if (plan.ways[best[3]].one) link.oneDir=A.s <= B.s ? 0 : 1;
    }
    if (A.s <= B.s) { for (let k = A.k + 1; k <= B.k; k++) out.push([p[2 * k], p[2 * k + 1]]); }
    else { for (let k = A.k; k > B.k; k--) out.push([p[2 * k], p[2 * k + 1]]); }
    out.push([B.x, B.y]);
    return out.length >= 2 ? out : null;
  };

  // 用山地格的累积和，按 5×5 和 7×7 邻域限制住宅及岗位。填海或读档换用新地形时重算。
  City.prototype.hillLimits = function () {
    const lu = this.lu, cached = this._hillLimits;
    if (cached && cached.lu === lu && cached.version === this.terrainVer) return cached;
    const W = this.W, H = this.H, stride = W + 1, sums = new Uint32Array(stride * (H + 1));
    const homes = new Float32Array(this.N).fill(1), jobs = new Float32Array(this.N).fill(1);
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        row += lu[y * W + x] === LU.HILL ? 1 : 0;
        sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
      }
    }
    const fraction = function (x, y, r) {
      const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r);
      const x1 = Math.min(W, x + r + 1), y1 = Math.min(H, y + r + 1);
      const n = (x1 - x0) * (y1 - y0) - 1;
      const count = sums[y1 * stride + x1] - sums[y1 * stride + x0] - sums[y0 * stride + x1] + sums[y0 * stride + x0];
      return n ? (count - (lu[y * W + x] === LU.HILL ? 1 : 0)) / n : 0;
    };
    for (let c = 0; c < this.N; c++) {
      const x = c % W, y = Math.floor(c / W);
      homes[c] = U.clamp(1 - (fraction(x, y, 2) - 0.4) / 0.2, 0.05, 1);
      jobs[c] = U.clamp(1 - (fraction(x, y, 3) - 0.25) / 0.15, 0.05, homes[c]);
    }
    return (this._hillLimits = { lu, version: this.terrainVer, homes, jobs });
  };

  // ---------------- 建筑高度 ----------------
  function hillHeightCap(land, homes, jobs) {
    const homeCap = homes < 1 ? 10 + 30 * homes : Infinity;
    return jobs < 1 && (land === LU.COM || land === LU.MIX || land === LU.INST)
      ? Math.min(homeCap, 15 + 60 * jobs) : homeCap;
  }
  City.prototype.heightFor = function (c, year) {
    const L = this.lu[c];
    const pd = this.pop[c] / CELL_KM2, jd = this.jobs[c] / CELL_KM2;
    const hsh = U.hash2(c, 7, this.seed);
    let h = 0, cap = 400;
    const era = year < 1995 ? 0 : (year < 2005 ? 1 : 2);
    switch (L) {
      case LU.RES: h = 6 + 0.0011 * pd + 0.0004 * jd; cap = [21, 75, 150][era]; break;
      case LU.MIX: h = 8 + 0.0009 * (pd + jd); cap = [25, 90, 170][era]; break;
      case LU.COM: h = 10 + 0.0016 * jd + 0.0005 * pd; cap = [48, 180, 380][era]; break;
      case LU.IND: h = 7 + 0.00025 * jd; cap = 26; break;
      case LU.INST: h = 10 + 0.0003 * (pd + jd); cap = 45; break;
      case LU.RURAL: h = (pd + jd) > 300 ? 5 : 0; cap = 8; break;
      default: return 0;
    }
    // 历史限高（可选）：区域的 maxHeight 优先，其次地图的 maxHeight（如巴黎 1950 年代以前约 20 m 檐口 + 屋顶、1977 年起市内限高）
    const rg = this.regions[this.region[c]], mh = (rg && rg.maxHeight) || D.maxHeight;
    if (mh) cap = Math.min(cap, U.interp(mh, year));
    const hills = this.hillLimits();
    return Math.min(hillHeightCap(L, hills.homes[c], hills.jobs[c]), Math.min(cap, h) * (0.8 + 0.4 * hsh));
  };

  // ---------------- 区域 ----------------
  City.prototype.regionAt = function (x, y) { const c = this.cellAt(x, y); return c < 0 ? null : this.regions[this.region[c]]; };
  City.prototype.openRegion = function (k, y, m) {
    if (this.regionOpen[k]) return false;
    this.regionOpen[k] = 1; this.regionOpenDate[k] = [y, m];
    // 可建设范围可能连带变化（连通的已开放片区、被包围的规划用地），这些格也要重画；
    // lastLinked：因此由「整片不能建设」变为可以建设的其他区域（开放提示用）
    const prev = this._lk, before = prev && prev.over;
    this.lockVer++;
    const now = this.lockState(), after = now.over;
    for (let c = 0; c < this.N; c++) if (this.region[c] === k || (before && before[c] !== after[c])) this.dirty.add(c);
    this.lastLinked = prev ? this.regions.map(function (r, j) { return j; }).filter(function (j) { return j !== k && !prev.info[j].b && prev.info[j].n && now.info[j].b; }) : [];
    this.version++;
    return true;
  };
  City.prototype.closeAirport = function () {
    let n = 0;
    for (let c = 0; c < this.N; c++) {
      if (this.lu[c] === LU.AIRPORT) { this.lu[c] = LU.RURAL; this.dirty.add(c); n++; }
    }
    if (n) { this.version++; this.geoVer++; }
  };

  City.prototype.totals = function () {
    let p = 0, j = 0;
    for (let c = 0; c < this.N; c++) { p += this.pop[c]; j += this.jobs[c]; }
    return { pop: p, jobs: j };
  };

  // ---------------- 城市发展（每月） ----------------
  // ctx: { year, monthIndex, zoneAccess (Float32Array 0..1), cellWalk (Float32Array m), coverage, econ, pull }
  // pull 为本月开通服务产生的区位倍率、影响强度和城市目标上浮，缺省时按基准增长。
  // econ（城市经济，可空）：popGrowth 人口增速系数、jobs 就业水平系数、com 商业发展系数。只调整增速与就业水平，
  // 长期人口仍回到本城的人口曲线；地铁覆盖对人口的吸引（boost）不经过经济系数，避免重复计算
  // 城区居住密度上限（v4.1，CFG.growth.densCap）：开局生成后，超出「居住容量 × 年代系数」的人口按比例分到同一座城市里没有超出的格（总量不变），
  // 重复几遍直到基本不再超出。js 为两城地图的格所属城市（没有时全图一起）
  City.prototype.capDensity = function (year, js) {
    const dk = densK(year); if (!(dk > 0)) return;
    const N = this.N, em = eraMulAt(year), homes = this.hillLimits().homes, cap = new Float32Array(N);
    for (let c = 0; c < N; c++) {
      if (this.pop[c] <= 0 || this.lu[c] === LU.LANDMARK) continue;
      cap[c] = resCap(this.lu[c] === LU.RURAL ? this.plan[c] : this.lu[c]) * em * dk * Math.max(0.05, this.landFrac[c]) * homes[c];
    }
    const K = js ? 1 + Math.max.apply(null, Array.from(new Set(js))) : 1;
    for (let it = 0; it < 4; it++) {
      const ex = new Float64Array(K), room = new Float64Array(K);
      for (let c = 0; c < N; c++) { if (!(cap[c] > 0)) continue; const k = js ? js[c] : 0, v = this.pop[c] - cap[c]; if (v > 0) { ex[k] += v; } else if (v < 0) room[k] += this.pop[c]; }
      let any = false;
      for (let k = 0; k < K; k++) if (ex[k] > 1 && room[k] > 0) any = true;
      if (!any) break;
      for (let c = 0; c < N; c++) { if (!(cap[c] > 0)) continue;
        const k = js ? js[c] : 0;
        if (room[k] > 0) this.pop[c] = this.pop[c] >= cap[c] ? cap[c] : this.pop[c] * (1 + ex[k] / room[k]); }
    }
  };
  // 月结临时数组按城市复用，不进入存档。每个城市的候选格按原顺序串联。
  const growthBuffers = new WeakMap();
  function growthBuffer(city) {
    let work = growthBuffers.get(city);
    const n = city.N;
    if (!work || work.wR.length !== n) {
      work = {
        wR: new Float32Array(n), wJ: new Float32Array(n), capR: new Float32Array(n), capJ: new Float32Array(n),
        k: new Float32Array(n), gid: new Int32Array(n), link: new Int32Array(n),
        changed: new Int32Array(n), seen: new Uint8Array(n),
        moveCells: new Int32Array(n), amounts: new Float64Array(n),
      };
      growthBuffers.set(city, work);
    }
    return work;
  }
  // 地铁影响量按本月实际分配与同额度、同地块、同市场条件下去掉站区倾斜的分配差计算。
  // ledPop / ledJobs 还包括迁居的正负两端。数组下月复用，纳入历史时只累计当月增量。
  // 同步调用者与分帧结算共用一套公式，所有人口与岗位写入在最后一段一起完成。
  City.prototype.growMonth = function (ctx) {
    const work=this.growMonthGen(ctx);
    let r;do { r=work.next(); } while(!r.done);
    return r.value;
  };
  City.prototype.growMonthGen = function* (ctx) {
    const N = this.N, W = this.W, year = ctx.year, mi = ctx.monthIndex;
    const PL = ctx.pull, GL = CFG.metroLed, live = !!(PL?.res && PL?.job);
    const work = growthBuffer(this), {wR,wJ,capR,capJ,changed,seen,link,moveCells,amounts} = work;
    const ledPop = live ? (work.ledPop ||= new Float32Array(N)).fill(0) : null;
    const ledJobs = live ? (work.ledJobs ||= new Float32Array(N)).fill(0) : null;
    wR.fill(0); wJ.fill(0); capR.fill(0); capJ.fill(0); seen.fill(0);
    let count=0, revised=false;
    const mark = c => { if (!seen[c]) { seen[c]=1; changed[count++]=c; } };
    const E = ctx.econ, egp = E?.popGrowth ?? 1, ejf = E?.jobs ?? 1, ecom = E?.com ?? 1;
    const growth = CFG.growth;
    const baseBonus = (live ? U.clamp(PL.bonus || 0,0,.10) : PL ? growth.metroBoostMax * U.clamp((ctx.coverage || 0) / .5,0,1) : 0);
    const SC = CM.Juris?.sideCurves?.(year), JS = SC ? CM.Juris.cells(this) : null, sides = SC ? SC.length : 1;
    const first = new Int32Array(sides).fill(-1), last = first.slice();
    const sums = () => new Float64Array(sides);
    const pop = sums(), jobs = sums(), dP = sums(), dJ = sums(), sR = sums(), sJ = sums(), covered = sums();
    // 目标与自然增长只按迁出前的存量计算。多城地图各算各的，疏解不变成额外外来增量。
    for (let c=0;c<N;c++) {
      const side = JS ? JS[c] : 0;
      pop[side] += this.pop[c]; jobs[side] += this.jobs[c];
      if (JS && live && (PL.walk ? Number.isFinite(PL.walk[c]) : PL.field[c]>0)) covered[side] += this.pop[c];
    }
    const next = SC && CM.Juris.sideCurves(year + 1/12);
    for (let k=0;k<sides;k++) {
      // 双城按各自覆盖率折算奖励，单侧开通时另一座城市不会无故提速。
      const share = JS && live ? Math.min(.6,covered[k]/Math.max(1,pop[k]))/Math.max(.00001,Math.min(.6,PL.coverage||.6)) : 1;
      const boost = 1+Math.min(.10,baseBonus*share);
      const now = (SC ? SC[k].pop : U.interp(growth.popCurve,year)) * boost;
      const future = (SC ? next[k].pop : U.interp(growth.popCurve,year+1/12)) * boost;
      const ratio = SC ? (SC[k].pop > 0 ? SC[k].jobs/SC[k].pop : .5) : U.interp(growth.jobsRatio,year);
      const targetJobs = (SC ? next[k].jobs * boost : future * U.interp(growth.jobsRatio,year+1/12)) * ejf;
      // 通车后已经安家、落户的居民和企业不会随停运立刻消失。基准本身萎缩或经济衰退仍按正常速度回调。
      const gradual = future>=now && egp>=.95 && pop[k]<=now*1.12;
      const jobStable = gradual && ejf>=.98 && targetJobs>=jobs[k]*.88;
      dP[k] = Math.max((future-now)*egp + .04*(now-pop[k]), -(gradual ? .0004 : .002)*pop[k]);
      dJ[k] = Math.max((targetJobs-jobs[k])*.12 + Math.max(0,dP[k])*ratio*.3, -(jobStable ? .00075 : .002)*jobs[k]);
    }
    const EF = CM.Eras?.enabled() ? CM.Eras.regionFactors(this,year) : null;
    const eraMul = eraMulAt(year), dk = densK(year), out = growth.densOut || 0;
    const GO = D.growOut, gb = GO && GO.box;
    const curve = v => v == null ? 1 : typeof v === 'number' ? v : U.interp(v,year);
    const goP = curve(GO?.pop), goJ = GO?.jobs == null ? goP : curve(GO.jobs);
    const regP = new Float64Array(this.regions.length), regJ = new Float64Array(this.regions.length);
    for(let r=0;r<this.regions.length;r++){
      const k = this.regions[r].growK;
      regP[r] = (EF ? EF.pop[r] : 1) * (k ? k[0] : 1);
      regJ[r] = (EF ? EF.jobs[r] : 1) * (k ? k[1] ?? k[0] : 1);
    }
    const access=this.roadAccess();
    const {homes,jobs:business}=this.hillLimits(), NK=this.newAreaK(year,access,work).k;
    const blocked = this.buildArea || this.landMax ? this.lockState().mask : null;
    const retreat = [];
    const stride=CM.frameBudget?.touch ? 4096 : 8192;
    if(N>=stride)yield;
    for (let c=0;c<N;c++) {
      if(c && (c & (stride-1))===0)yield;
      const L=this.lu[c], k=this.region[c], rg=this.regions[k];
      if (!access[c] && this.street[c] && this.urbanYear[c]>CFG.START.y && L!==LU.LANDMARK) retreat.push(c);
      if (L===LU.WATER || L===LU.HILL || L===LU.PARK || L===LU.AIRPORT || L===LU.LANDMARK) continue;
      if (!this.regionOpen[k] || blocked?.[c] || rg.passOnly || rg.lockNote || rg.scenic || rg.park || rg.hub || (rg.empty && rg.open==null) || this.protectedId?.[c]) continue;
      const lf=this.landFrac[c]*(1-this.taken[c]);
      if (lf <= .05 || this.landFrac[c]<.5) continue;
      const P=L===LU.RURAL ? this.plan[c] : L;
      if (P===LU.PARK || P===LU.HILL || P===LU.AIRPORT || P===LU.WATER || P===LU.LANDMARK) continue;
      const field=PL ? PL.field[c] || 0 : 0;
      const r=live ? PL.res[c] || 1 : 1, b=live ? PL.job[c] || 1 : 1;
      // 容量与用途匹配。既有建筑在减班、拆线后保留，不会随权重下降而直接消失。
      const capHome=live ? Math.min(.42,Math.max(0,r-1)*.16) : field*(PL?.w || 0)*GL.capR;
      const capWork=live ? Math.min(.70,Math.max(0,b-1)*.24) : field*(PL?.w || 0)*GL.capJ;
      const cr=resCap(P)*eraMul*lf*homes[c]*(1+capHome), cj=jobCap(P,rg.plan)*eraMul*lf*business[c]*(1+capWork);
      capR[c]=cr; capJ[c]=cj;
      if (!access[c]) continue;
      const i=c%W, j=(c/W)|0, street=this.street, left=i>0, right=i+1<W;
      let nb=(left?street[c-1]:0)+(right?street[c+1]:0);
      if(j>0)nb+=(left?street[c-W-1]:0)+street[c-W]+(right?street[c-W+1]:0);
      if(j+1<this.H)nb+=(left?street[c+W-1]:0)+street[c+W]+(right?street[c+W+1]:0);
      nb/=8;
      const walk=ctx.cellWalk?.[c] ?? Infinity, nk=NK[c];
      const near=live ? Math.max(r,b)>1.12 && field>.04 : walk<1125;
      let seed=1;
      if (nk>1.05 && (street[c] || nb>0 || near || this.nearArt?.[c])) {
        nb=Math.max(nb,.5);
        if(!street[c])seed=.8;
      } else if (!street[c]) {
        if (nb<.2 && !near && !this.nearArt?.[c]) continue;
        seed=.35+(this.nearArt?.[c] ? .3 : 0);
      }
      const side=JS ? JS[c] : 0;
      const a=ctx.zoneAccess ? ctx.zoneAccess[this.zoneOf(c)] : .3;
      const outside=gb && (i<gb[0] || j<gb[1] || i>=gb[0]+gb[2] || j>=gb[1]+gb[3]);
      const rnd=.6+.8*U.hash2(c,mi,this.seed+31);
      const weight=(.3+nb)*rnd*seed*nk;
      const useCommerce=live && (P===LU.COM || P===LU.MIX) ? ecom : 1;
      // 新算法的区位倍率只应用一次，不额外叠加旧步行距离或换乘倍率。
      const legacy=live || !PL ? 0 : walk<500 ? 1 : walk<850 ? .55 : walk<1125 ? .22 : 0;
      if(cr>this.pop[c]) {
        wR[c]=(cr-this.pop[c])*(.25+a)*weight*regP[k]*(outside?goP:1)*r*(1+1.6*legacy);
        sR[side]+=wR[c];
      }
      if(cj>this.jobs[c]) {
        wJ[c]=(cj-this.jobs[c])*(.2+1.2*a)*weight*regJ[k]*(outside?goJ:1)*b*useCommerce*(1+1.6*legacy);
        sJ[side]+=wJ[c];
      }
      if(wR[c]>0 || wJ[c]>0) {
        if(last[side]<0) first[side]=c;
        else link[last[side]]=c;
        last[side]=c; link[c]=-1;
      }
    }

    if(N>=stride)yield;
    // 自然增减与搬迁分开结算。后者只从确有去向的地块扣除，分配不完的部分留在原址。
    // 在站区定向迁居时，不把已完成的自然增长再乘一次区位系数。
    const distribute = (arr, cap, w, total, side, change, hills, multiplier, ledger, housing) => {
      const base=first[side];
      let moved=0, n=0, net=0, growthUsed=0;
      const add = (amount, directed) => {
        if (!(amount>0 && total>0)) return 0;
        let left=amount, sum=total, plain=0, usedTotal=0;
        if (ledger && !directed) {
          for (let c=base;c>=0;c=link[c]) plain+=w[c]/(multiplier[c]||1);
        }
        for (let pass=0;pass<3 && left>.01 && sum>0;pass++) {
          const scale=left/sum;
          let used=0, more=0;
          for (let c=base;c>=0;c=link[c]) {
            if (!(w[c]>0)) continue;
            const before=arr[c], room=cap[c]-before;
            const inc=Math.min(room,w[c]*scale,Math.max(60,cap[c]*.05));
            if (inc>0) {
              arr[c]+=inc;
              const actual=arr[c]-before;
              used+=actual; mark(c);
              if(ledger) ledger[c]+=actual;
            }
            if (cap[c]>arr[c]) more+=w[c];
          }
          usedTotal+=used; left-=used; sum=more;
          if (!(used>0)) break;
        }
        if (plain>0 && usedTotal>0) {
          const factor=usedTotal/plain;
          for (let c=base;c>=0;c=link[c]) ledger[c]-=factor*w[c]/(multiplier[c]||1);
        }
        return usedTotal;
      };
      const take = (c,amount) => {
        if (!(amount>0)) return;
        const before=arr[c]; arr[c]=Math.max(0,before-amount);
        if (before>arr[c]) {
          moveCells[n]=c; amounts[n++]=before-arr[c]; moved+=before-arr[c];
        }
      };
      const settle = (accepted,directed) => {
        const share=moved>0 ? Math.min(1,accepted/moved) : 0;
        for (let i=0;i<n;i++) {
          const c=moveCells[i], refund=amounts[i]*(1-share);
          if (refund>0) arr[c]+=refund;
          if (directed && ledger) ledger[c]-=amounts[i]*share;
          if (share>0) {
            revised=true;
            if (!directed && hills[c]<1) this.dirty.add(c);
          }
        }
        n=0; moved=0;
      };
      // 旧区疏解、历史阶段调整和无路地块退出。目的地不足不损失居民和岗位。
      const regionRates=housing ? EF?.relocP : EF?.relocJ;
      for(let c=0;c<N;c++) {
        if ((JS && JS[c]!==side) || !(arr[c]>0)) continue;
        const excess=arr[c]-cap[c];
        let amount=regionRates ? arr[c]*(regionRates[this.region[c]] || 0) : 0;
        if (cap[c]>0) {
          if(housing && dk>0 && out>0) amount=Math.max(amount,(arr[c]-cap[c]*dk)*out);
          if(hills[c]<1 && excess>1) amount=Math.max(amount,Math.min(excess,excess*.04+1));
        }
        if(!access[c] && this.street[c] && this.urbanYear[c]>CFG.START.y && this.lu[c]!==LU.LANDMARK) amount=Math.max(amount,arr[c]*.08+15);
        take(c,amount);
      }
      if (change+moved>0) {
        const placed=add(change+moved,false);
        const accepted=Math.min(moved,placed-Math.min(0,change));
        growthUsed=placed-accepted;
        settle(accepted,false);
      } else {
        // 已迁出的份额优先抵扣自然减少，避免负增长时期仍由原地重复扣人。
        const residual=change+moved;
        growthUsed=change;
        settle(moved,false);
        if (residual<0) {
          const factor=Math.max(0,1+residual/Math.max(1,(housing ? pop[side] : jobs[side])+change-residual));
          for (let c=0;c<N;c++) if (!JS || JS[c]===side) arr[c]*=factor;
          revised=true;
        }
      }
      // 第一个新站也能带动内部迁移。按站区剩余空间、实际吸引力限速，避免小线网抽空远郊。
      if (PL && (live || PL.M>.01) && total>0) {
        const strength=live ? .4+.6*U.clamp(PL.M||0,0,1) : PL.M;
        const rate=strength*(housing ? (CFG.newArea?.churnP ?? .0006)*1.4 : (CFG.newArea?.churnJ ?? .001)*1.25);
        let wanted=0;
        total=0;
        for (let c=base;c>=0;c=link[c]) {
          const extra=live ? Math.max(0,(multiplier[c]||1)-1) : PL.field[c];
          const gap=cap[c]-arr[c];
          const interest=Math.min(1.5,extra);
          w[c]=gap>0 && interest>.015 && w[c]>0 ? gap*interest : 0;
          total+=w[c];
          // 约 3–6 年填充核心站区，近郊和外围更慢。新城有土地，也要有外部迁入来源。
          wanted+=w[c]*(housing ? .014 : .017);
        }
        if (total>0 && rate>0) {
          for (let c=0;c<N;c++) {
            if ((JS && JS[c]!==side) || !this.street[c] || cap[c]<=0 || !access[c] || NK[c]>1.05 || arr[c]<=50) continue;
            if (PL.field[c]>.015 || (PL.walk?.[c]??ctx.cellWalk?.[c]??Infinity)<1125) continue;
            const movedShare=live ? Math.min(1,(arr[c]-50)/Math.max(1,cap[c]*.35)) : 1;
            take(c,arr[c]*rate*movedShare);
          }
          net=add(Math.min(wanted,moved),true);
          settle(net,true);
        }
      }
      return [growthUsed,net];
    };
    let dp=0,dj=0,mp=0,mj=0;
    for(let k=0;k<sides;k++) {
      const a=distribute(this.pop,capR,wR,sR[k],k,dP[k],homes,PL?.res,ledPop,true);
      const b=distribute(this.jobs,capJ,wJ,sJ[k],k,dJ[k],business,PL?.job,ledJobs,false);
      dp+=a[0]; dj+=b[0]; mp+=a[1]; mj+=b[1];
    }
    this.churn=mp+mj>0 ? {pop:mp,jobs:mj} : null;
    const projects=this.simPlan && CM.SimPlan?.grow(this,year,capR,capJ,access);
    if (projects) for(const c of projects)mark(c);
    let newUrban=0, streetsChanged=false;
    const sites=this.sites || (this.sites=new Map());
    for(const [c,m0] of sites) if(mi-m0>24) sites.delete(c);
    for(const c of retreat) {
      if(this.pop[c]+this.jobs[c]<120) {
        this.street[c]=0; this.urbanYear[c]=0;
        if(this.lu[c]!==LU.WATER && this.lu[c]!==LU.PARK && this.lu[c]!==LU.HILL && this.lu[c]!==LU.AIRPORT) this.lu[c]=LU.RURAL;
        sites.delete(c); streetsChanged=true;
      }
      const h=this.heightFor(c,year);
      if(this.bh[c]>h*1.15+1)this.bh[c]=h;
      this.dirty.add(c);
    }
    for(let c=0;c<N;c++) {
      if (business[c]>=1 || capR[c]<=0) continue;
      const hm=this.heightFor(c,year);
      if(this.bh[c]>hm*1.15+1) { this.bh[c]=hm; this.dirty.add(c); revised=true; }
    }
    for(let i=0;i<count;i++) {
      const c=changed[i];
      const led=live && (ledPop[c]>0 || ledJobs[c]>0) && PL.field[c]>.045;
      if (!this.street[c] && access[c] && this.pop[c]+this.jobs[c]>(led?125:160)) {
        this.street[c]=1; this.urbanYear[c]=Math.floor(year);
        if(this.lu[c]===LU.RURAL) this.lu[c]=this.plan[c];
        newUrban++; streetsChanged=true; this.dirty.add(c); sites.set(c,mi);
      }
      const nh=this.heightFor(c,year), old=this.bh[c];
      // 已建成街区按实际累积楼高增量改造，约每三处小型加建显示一处施工；同格至少间隔两年。
      const rise=nh-old;
      if (rise>(led ? Math.max(1.3,old*.045) : old*.12+1)) {
        const rebuild=rise>=6 || (led && U.hash2(c,26,this.seed)<.33);
        if(this.street[c] && rebuild && !sites.has(c)) sites.set(c,mi);
        this.bh[c]=nh; this.dirty.add(c);
      }
    }
    this.openGrowRoads(Math.floor(year));
    if (streetsChanged && !ctx.deferStreets) this.updateStreets();
    if (count || revised || streetsChanged) this.version++;
    return { dPop:dp, dJobs:dj, newUrban, streetsChanged, ledPop, ledJobs };
  };

  // 新区开发（v3.4，CFG.newArea）：规划为新市镇或中心的片区、填海形成的土地（按填海项分组），各组「已有人口岗位 ÷ 可容纳量」不到 full 时
  // 算开发中，组内各格的增长倍率 1 + boost ×（1 − 开发度 ÷ full）；可容纳量按用地规划估算（与 growMonth 相同的容量表，不含线网加成）。
  // v3.5：只算有真实道路通达的土地（roadAccess；没有道路的山地、湿地不算可容纳量，也不加速）；码头、机场、工业岛等设施填海（reclaim 项
  // dev: false）以及规划为港口、工业或交通枢纽的片区不算新区；加成只在片区开放（填海成陆）后 years 年内有效，之后 fade 年内减到 1，
  // 后期成熟的新城、中心与填海地回到普通增长。year 省略时按 CFG.START.y。
  // 每月算一次；返回 { k: Float32Array(N), groups: [{ name, fill, age, k }] }（检查与测试用）
  City.prototype.newAreaK = function (year = CFG.START.y, access = this.roadAccess(), work) {
    const N = this.N, A = CFG.newArea, k = (work?.k || new Float32Array(N)).fill(1);
    if (!A) return { k: k, groups: [] };
    const R = this.regions, RC = D.reclaim || [], rc = RC.length ? this.reclaimGeom().mask : null, S = this.FS, FW = this.FW, W = this.W;
    const self = this;
    const gid = (work?.gid || new Int32Array(N)).fill(-1), sums = new Map();
    // 片区的开发起始年：数据里的开放年；玩家提前开放的按实际开放年
    const regionY0 = function (rk) {
      const rg = R[rk], od = self.regionOpenDate && self.regionOpenDate[rk];
      const opened = od ? od[0] + ((od[1] || 1) - 1) / 12 : null;
      if (rg.open == null) return opened ?? -Infinity;
      return opened == null || opened >= rg.open ? rg.open : opened;
    };
    for (let c = 0; c < N; c++) {
      const L = this.lu[c];
      if (L === LU.WATER || L === LU.HILL || L === LU.PARK || L === LU.AIRPORT || L === LU.LANDMARK || this.landFrac[c] < 0.3 || !access[c]) continue;
      const rk = this.region[c]; if (!this.regionOpen[rk]) continue;
      const rg = R[rk], rp = rg.plan;
      if (rp === 'port' || rp === 'ind' || rg.hub) continue;
      let g = -1;
      if (rc) {
        const i = c % W, j = (c / W) | 0, id = rc[(j * S + (S >> 1)) * FW + i * S + (S >> 1)];
        if (id > 60000) {   // 填海土地（60001 + 填海项序号）
          if (RC[id - 60001]?.dev === false) continue;
          g = id;
        }
      }
      if (g < 0) { if (rp === 'newtown' || rp === 'cbd') g = rk; }
      if (g < 0) continue;
      gid[c] = g;
      const P = L === LU.RURAL ? this.plan[c] : L, lf = this.landFrac[c] * (1 - this.taken[c]);
      let s = sums.get(g); if (!s) sums.set(g, s = { have: 0, cap: 0, y0: g > 60000 ? (RC[g - 60001].year || CFG.START.y) : regionY0(g) });
      if (g > 60000) s.y0 = Math.max(s.y0, regionY0(rk));   // 填海地按成陆与所在片区开放两者中较晚的一年起算（如机场搬走后才开发的跑道）
      s.have += this.pop[c] + this.jobs[c]; s.cap += (resCap(P) + jobCap(P, rp)) * lf;
    }
    const kk = new Map(), groups = [];
    sums.forEach(function (s, g) {
      const age = year - s.y0, tk = U.clamp(1 - (age - A.years) / A.fade, 0, 1);
      const fill = s.cap > 0 ? s.have / s.cap : 1, v = 1 + A.boost * U.clamp(1 - fill / A.full, 0, 1) * tk; kk.set(g, v);
      groups.push({ name: g > 60000 ? ((RC[g - 60001] || {}).name || '填海') : R[g].name, fill: +fill.toFixed(3), age: Math.round(age), k: +v.toFixed(2) });
    });
    for (let c = 0; c < N; c++) if (gid[c] >= 0) k[c] = kk.get(gid[c]);
    return { k: k, groups: groups };
  };
  // 真实道路通达（v3.5）：真实道路或街道（OpenStreetMap，含地图的模拟道路 simRoads）经过的格及其周围一格；标 sim 的远期规划片区
  // 按规划路网处理。没有道路通达的土地不会长成城区（以前新区「按先修好路网处理」，在没有道路的山坡、湿地上长出成片的规整建筑）。
  // 地图没有道路数据时全部算通达。按道路数据与片区缓存
  City.prototype.roadAccess = function () {
    const Geo = CM.Geo, roads = Geo && Geo.roads;
    if (this._racc && this._raccKey === roads && this._raccReg === this.region) return this._racc;
    const W = this.W, H = this.H, N = this.N, hit = new Uint8Array(N), a = new Uint8Array(N);
    let any = 0;
    const mark = function (p) {
      for (let q = 0; q + 3 < p.length; q += 2) {
        const x0 = p[q], y0 = p[q + 1], dx = p[q + 2] - x0, dy = p[q + 3] - y0, n = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 3));
        for (let s = 0; s <= n; s++) {
          const i = Math.floor(x0 + dx * s / n), j = Math.floor(y0 + dy * s / n);
          if (i >= 0 && j >= 0 && i < W && j < H) { hit[j * W + i] = 1; any = 1; }
        }
      }
    };
    for (const r of roads || []) mark(r.p);
    for (const s of (Geo && Geo.streets) || []) mark(s.p);
    for (const sr of D.simRoads || []) mark([].concat.apply([], sr.p));
    if (!any) a.fill(1);
    else {
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        if (!hit[j * W + i]) continue;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj;
          if (ii >= 0 && jj >= 0 && ii < W && jj < H) a[jj * W + ii] = 1;
        }
      }
      const R = this.regions || [];
      if (this.region) for (let c = 0; c < N; c++) { const rg = R[this.region[c]]; if (rg && rg.sim) a[c] = 1; }
    }
    this._racc = a; this._raccKey = roads; this._raccReg = this.region;
    return a;
  };
  // 年代容量系数：早年住房标准低、楼层矮，后期逐步提高（growMonth 与开局密度上限共用）
  function eraMulAt(year) { return year < 2000 ? 0.8 : (year < 2010 ? 0.8 + 0.2 * (year - 2000) / 10 : Math.min(1.15, 1 + 0.15 * (year - 2010) / 20)); }
  function densK(year) { const v = CFG.growth.densCap; return v ? U.interp(v, year) : 0; }
  function resCap(L) {
    switch (L) { case LU.RES: return 3000; case LU.MIX: return 2200; case LU.COM: return 600; case LU.IND: return 160; case LU.INST: return 700; default: return 300; }
  }
  function jobCap(L, plan) {
    switch (L) {
      case LU.COM: return plan === 'cbd' ? 12500 : 8000;
      case LU.MIX: return 3500; case LU.IND: return 1900; case LU.INST: return 1600; case LU.RES: return 450; default: return 150;
    }
  }

  // 地铁设施拆迁：按比例减少用地
  City.prototype.demolish = function (c, frac) {
    if (c < 0 || frac <= 0) return;
    const f = U.clamp(frac, 0, 1 - this.taken[c]);
    if (f <= 0) return;
    const keep = 1 - f / Math.max(0.05, 1 - this.taken[c]);
    this.pop[c] *= keep; this.jobs[c] *= keep;
    this.taken[c] += f;
    this.dirty.add(c);
    this.version++;
  };

  // ---------------- 存档 ----------------
  // 月结内原地更新的数组需要保留副本，路网和水域等整块替换的数据只保留旧引用。
  City.prototype.monthCheckpoint = function (year) {
    const state = { ...this, dirty: new Set(this.dirty), sites: this.sites && new Map(this.sites),
      regions: this.regions.map(r => ({ ...r })), _replan: this._replan && { ...this._replan } };
    const fields = ['pop', 'jobs', 'bh', 'lu', 'plan', 'street', 'urbanYear', 'regionOpen', 'regionOpenDate',
      'protectedId', 'landmarkOn', 'eCls', 'eRail', 'eRailDet'];
    const reclaim = (D.reclaim || []).some(r => r.year > this.terrainYear && r.year <= year);
    if (reclaim || this.roadGroups.some((r, i) => !this.roadsBuilt[i] && r.year <= year)) {
      fields.push('bmask', 'roadsBuilt', 'eArt', 'eName');
    }
    if (reclaim) fields.push('eBlock', 'isPark');
    for (const key of fields) if (this[key]) state[key] = this[key].slice();
    return state;
  };

  City.prototype.serialize = function () {
    const out = {
      seed: this.seed,
      pop: U.packTyped(this.pop, 'f32'), jobs: U.packTyped(this.jobs, 'f32'), bh: U.packTyped(this.bh, 'f32'),
      taken: U.packTyped(this.taken, 'f32'), lu: U.packTyped(this.lu, 'u8'), street: U.packTyped(this.street, 'u8'),
      urbanYear: U.packTyped(this.urbanYear, 'u16'),
      regionOpen: Array.from(this.regionOpen), regionOpenDate: this.regionOpenDate,
      landmarkOn: Array.from(this.landmarkOn),
      // 稳定标识（v2.1 起）：区域与地标按 id 对应，地图版本增删区域或地标后旧存档仍能正确恢复
      regionIds: this.regions.map(function (r) { return r.id; }), landmarkIds: D.landmarks.map(function (l) { return l.id; }),
    };
    const grown = (this.growRoads || []).filter(k => this.roadsBuilt[k]).map(k => grownRoadKey(this.roadGroups[k]));
    if (grown.length) out.grownRoads = grown;
    if (CM.GEO?.initialBlocks) out.initialBlocks = 1;
    if (D.terrainRevision) out.terrainRevision = D.terrainRevision;
    if (D.scenicRevision) out.scenicRevision = D.scenicRevision;
    if (D.displayRevision) out.displayRevision = D.displayRevision;
    if (this.buildArea) out.areaRule = 1;
    out.lockRule = 3;
    return out;
  };
  // 按 id 把存档中的区域 / 地标状态对应到当前数据；没有 id 的旧存档按数组位置对应
  function byIds(savedIds, curIds, vals) {
    if (!savedIds) return curIds.map(function (id, k) { return vals[k]; });
    const at = new Map(); savedIds.forEach(function (id, k) { at.set(id, k); });
    return curIds.map(function (id) { return at.has(id) ? vals[at.get(id)] : undefined; });
  }
  City.byIds = byIds;
  // 地图扩展：mask 为 1 的格（新增范围）取「按 year 年生成的城市」的状态；人口按该年人口曲线在全图分配后的份额，
  // 城市化判断按人口增长放大密度。只在迁移后的首次载入执行一次，之后随存档保存
  City.prototype.fillNewCells = function (mask, year, t) {
    const T = new City(), at = t ?? year;
    const p0 = U.interp(CFG.growth.popCurve, CFG.START.y), p1 = U.interp(CFG.growth.popCurve, at);
    T.generate(this.seed, year, { densityScale: Math.max(1, p1 / Math.max(1, p0)) });
    const keys = ['pop', 'jobs', 'bh', 'taken', 'lu', 'street', 'urbanYear'];
    let n = 0, oldP = 0, oldJ = 0, newP = 0, newJ = 0;
    for (let c = 0; c < this.N; c++) {
      if (!mask[c]) { oldP += this.pop[c]; oldJ += this.jobs[c]; continue; }
      for (const k of keys) this[k][c] = T[k][c];
      newP += this.pop[c]; newJ += this.jobs[c];
      n++;
    }
    const tJ = p1 * U.interp(CFG.growth.jobsRatio, at);
    const fP = newP > 0 ? U.clamp((p1 - oldP) / newP, 0.9, 3) : 1, fJ = newJ > 0 ? U.clamp((tJ - oldJ) / newJ, 1, 3) : 1;
    for (let c = 0; c < this.N; c++) if (mask[c]) { this.pop[c] *= fP; this.jobs[c] *= fJ; }
    this.filled = { year: year, cells: n, fP: +fP.toFixed(3), fJ: +fJ.toFixed(3) };
    return n;
  };
  City.prototype.restore = function (s, year) { const it = this.restoreGen(s, year); let r = it.next(); while (!r.done) r = it.next(); };
  City.prototype.restoreGen = function* (s, year) {
    this.oldArea = !!this.buildArea && !s.areaRule;
    this.lockRuleOld = (s.lockRule || 1) < 3; this.lockVer++; this._lk = null;
    const N = this.N;
    const chk = function (a, n) { if (a.length !== n) throw new Error('城市数据尺寸不符'); return a; };
    this.pop = chk(U.unpackTyped(s.pop), N); this.jobs = chk(U.unpackTyped(s.jobs), N); this.bh = chk(U.unpackTyped(s.bh), N);
    this.taken = chk(U.unpackTyped(s.taken), N); this.lu = chk(U.unpackTyped(s.lu), N); this.street = chk(U.unpackTyped(s.street), N);
    this.urbanYear = chk(U.unpackTyped(s.urbanYear), N);
    // 地图扩展迁移：新增范围的格按存档年份重新生成（见 maps.js CM.extentMigration），原有范围保持存档状态
    let fill = s.fillNew ? chk(U.unpackTyped(s.fillNew), N) : null;
    // 合图迁移（v3.9，maps.js CM.mergeMigration）：其余城市的逐格数据按格所属的城市（juris）取；存档里没有的城市、
    // 几份旧图都不覆盖的格按存档年份生成。合图后第一次保存起存档里就是完整的逐格数据
    const jm = s.jMerge;
    if (jm) {
      const J = CM.Juris, JC = J ? J.cells(this) : null, KEYS = ['pop', 'jobs', 'bh', 'taken', 'lu', 'street', 'urbanYear'];
      const base = chk(U.unpackTyped(jm.cover), N), bf = jm.fill ? chk(U.unpackTyped(jm.fill), N) : null;
      const mask = new Uint8Array(N), got = new Uint8Array(N);
      for (let c = 0; c < N; c++) if (base[c]) { got[c] = 1; if (bf && bf[c]) mask[c] = 1; }
      for (const part of jm.parts || []) {
        const k = J ? J.index(part.juris) : -1;
        if (!part.cells) { if (JC) for (let c = 0; c < N; c++) if (JC[c] === k) { got[c] = 1; mask[c] = 1; } continue; }
        const cov = chk(U.unpackTyped(part.cover), N), pf = part.fill ? chk(U.unpackTyped(part.fill), N) : null, arr = {};
        for (const key of KEYS) arr[key] = chk(U.unpackTyped(part.cells[key]), N);
        for (let c = 0; c < N; c++) {
          const mine = !!JC && JC[c] === k;
          if (!cov[c] || (!mine && base[c])) continue;
          for (const key of KEYS) this[key][c] = arr[key][c];
          got[c] = 1; mask[c] = pf && pf[c] ? 1 : 0;
        }
      }
      for (let c = 0; c < N; c++) if (!got[c]) mask[c] = 1;
      // 状态过期（落后两年以上）的城市：逐格数据按存档年份重新生成
      const regen = new Set((jm.regen || []).map(function (id) { return J ? J.index(id) : -1; }));
      if (regen.size && JC) for (let c = 0; c < N; c++) if (regen.has(JC[c])) mask[c] = 1;
      if (fill) { for (let c = 0; c < N; c++) if (mask[c]) fill[c] = 1; } else fill = mask;
      this.merged = true;
    }

    if (fill && s.fillFoshan && CM.mapId === 'gf') {
      for (let c = 0; c < N; c++) if (this.regions[this.region[c]].account === 'fs') fill[c] = 1;
    }
    if (fill) this.fillNewCells(fill, s.fillYear || year, s.fillT);
    // 区域开放状态按 id 恢复；本版本新增、存档中没有的区域按存档年份判断是否已开放
    const rIds = this.regions.map(function (r) { return r.id; });
    const ro = byIds(s.regionIds, rIds, s.regionOpen || []), rd = byIds(s.regionIds, rIds, s.regionOpenDate || []);
    const fy = s.fillYear || year, restoredYm = Math.round((s.fillT ?? fy) * 12);
    this.regionOpen = new Uint8Array(this.regions.length); this.regionOpenDate = this.regions.map(function () { return null; });
    for (let k = 0; k < this.regions.length; k++) {
      // 开局即开放的离岛可能在旧版中整岛封闭。按地图的初始日期恢复，保留此后各片区的进度。
      const initialIsland = this.regions[k].island && this.regions[k].open === CFG.START.y && (this.regions[k].openMonth || 1) === 1;
      if (ro[k] !== undefined && (ro[k] || !initialIsland)) { this.regionOpen[k] = ro[k] ? 1 : 0; this.regionOpenDate[k] = rd[k] || null; }
      else { const rg = this.regions[k]; if (rg.openYm <= restoredYm && (rg.id !== 'airport' || !D.airport)) { this.regionOpen[k] = 1; this.regionOpenDate[k] = [rg.open, rg.openMonth || 1]; } }
      // 同一网页版格网内的展示修订；不接受独立版扩图数据，也不平移玩家线网。
      const rg = this.regions[k];
      if (D.displayRevision && (s.displayRevision || 1) < D.displayRevision && ((CM.mapId === 'hz' && rg.id === 'jianqiao') || (!D.airport && rg.id === 'airport')) && rg.open != null && rg.open <= year && !this.regionOpen[k]) {
        this.regionOpen[k] = 1; this.regionOpenDate[k] = [rg.open, 1];
      }
    }
    this.landmarkOn = new Uint8Array(D.landmarks.length);
    this.protectedId.fill(0);
    const lIds = D.landmarks.map(function (l) { return l.id; });
    // 本版本新增的地标：位于新增范围（已按存档年份生成）且已落成的直接启用；其余由下一次月度更新按年份启用
    const self = this;
    const on = byIds(s.landmarkIds, lIds, s.landmarkOn || []).map(function (v, k) {
      if (v !== undefined) return v;
      const lm = D.landmarks[k], c = self.cellAt(lm.x, lm.y);
      // 旧档里没有的新景点，在已开放的空置离岛即时落位。只处理新增 ID，不重启已迁址地标。
      const region = c >= 0 && self.regions[self.region[c]];
      if (region?.island && region.empty && region.noGen && self.regionOpen[self.region[c]] &&
          lm.year <= fy && (self.landFrac[c] >= .5 || lm.shore)) {
        self.protectLandmark(k, null);
        return 1;
      }
      return fill && c >= 0 && fill[c] && lm.year <= fy ? 1 : 0;
    });
    // sited：场地内至少有一格在存档里是地标用地（与相邻地标共用的格也算，如星海音乐厅与广东美术馆共用一格，
    // 共用格的编号归表中靠后的地标，靠前的一个不能因此被当成「已迁址」熄灭）
    const sited = new Uint8Array(D.landmarks.length);
    for (let k = 0; k < D.landmarks.length; k++) {
      if (!on[k]) continue;
      this.landmarkOn[k] = 1;
      for (const c of this.landmarkCells(D.landmarks[k])) if (this.lu[c] === LU.LANDMARK || (D.landmarks[k].kind === 'campus' && this.lu[c] !== LU.WATER)) { this.protectedId[c] = k + 1; sited[k] = 1; }
    }
    // v2.3 位置校正后，旧存档里地标原址留下的场地格不再属于任何地标：恢复为规划用地，之后照常开发；
    // 地标新址的格在下一次月度更新时按年份启用并受保护
    for (let c = 0; c < N; c++) if (this.lu[c] === LU.LANDMARK && !this.protectedId[c]) this.lu[c] = this.plan[c] === LU.LANDMARK ? LU.RES : this.plan[c];
    for (let k = 0; k < D.landmarks.length; k++) if (this.landmarkOn[k] && !D.landmarks[k].shore && !sited[k]) this.landmarkOn[k] = 0;
    this.applyReclaim(year, true);   // 历史海岸线恢复到存档年份（用地已从存档恢复）
    this.applyReplan(year, true);
    // 同范围地形修订：填海 / 机场边界校正及武汉河渠异常宽度修复，按当前地理重新核验旧档用地。
    // 旧存档的用地与新地形不一致的格就地修正：陆地上的水域格补成陆地，仍是海面的格改回水域，机场用地按新范围
    if (s.jMerge || (s.terrainRevision || 1) < (D.terrainRevision || 1)) {
      const airportOpen = D.airport && year <= D.airport.closeYear && this.lu.indexOf(LU.AIRPORT) >= 0;
      for (let c = 0; c < N; c++) {
        const wet = this.waterD[c] < 0 && this.landFrac[c] < 0.5;
        if (wet) {
          if (this.lu[c] !== LU.WATER) { this.lu[c] = LU.WATER; this.plan[c] = LU.WATER; this.pop[c] = 0; this.jobs[c] = 0; this.bh[c] = 0; }
          continue;
        }
        if (this.lu[c] === LU.WATER && this.landFrac[c] >= 0.5) {
          if (this.regions[this.region[c]].scenic) { this.lu[c] = LU.HILL; if (this.plan[c] === LU.WATER) this.plan[c] = LU.HILL; continue; }
          if (this.plan[c] === LU.WATER) this.plan[c] = this.planFor(c);
          this.lu[c] = airportOpen && this.isAirportCell(c, year) ? LU.AIRPORT : LU.RURAL;
          continue;
        }
        if (!airportOpen) continue;
        const inAp = this.isAirportCell(c, year);
        if (inAp && this.lu[c] !== LU.AIRPORT && this.lu[c] !== LU.HILL && (D.airport.runwayExt || this.lu[c] !== LU.PARK)) { this.lu[c] = LU.AIRPORT; this.pop[c] = 0; this.jobs[c] = 0; this.bh[c] = 0; }
        else if (!inAp && this.lu[c] === LU.AIRPORT) { this.lu[c] = LU.RURAL; if (this.plan[c] === LU.WATER) this.plan[c] = this.planFor(c); }
      }
    }
    if (D.displayRevision && (s.displayRevision || 1) < D.displayRevision && !D.airport) {
      for (let c = 0; c < N; c++) if (this.lu[c] === LU.AIRPORT) {
        this.lu[c] = LU.RURAL; this.plan[c] = this.planFor(c); this.bh[c] = 0;
      }
    }
    // 风景区范围更新后，释放旧边界留下的山地。新划入的空地改作山地，保留已开发的地块。
    if ((s.scenicRevision || 1) < (D.scenicRevision || 1)) {
      for (let c = 0; c < N; c++) {
        if (this.lu[c] === LU.WATER) continue;
        const rg = this.regions[this.region[c]], lu = this.lu[c];
        if (!rg.scenic && lu === LU.HILL) {
          this.plan[c] = this.planFor(c);
          this.lu[c] = LU.RURAL;
        } else if (rg.scenic && (lu === LU.RURAL || lu === LU.PARK) && !this.pop[c] && !this.jobs[c]) {
          this.lu[c] = this.plan[c] = LU.HILL;
          this.isPark[c] = 0;
        }
      }
    }
    // Newly defined park / protected areas retain their intended land use after upgrade.
    for (let c = 0; c < N; c++) if (this.regions[this.region[c]].park && this.landFrac[c] >= 0.5 && this.lu[c] === LU.RURAL) { this.lu[c] = this.plan[c] = LU.PARK; this.isPark[c] = 1; }
    if (CM.GEO?.initialBlocks && !s.initialBlocks) this.seedExistingBlocks(true);
    this.eArt.fill(0); this.eName.fill(0); this.roadsBuilt.fill(0);
    yield;
    yield* this.applyRoadsGen(year, s.grownRoads);
    this.updateStreets();
    yield;
    yield* this.buildGraphsGen();
    this.version++; this.geoVer++;
    for (let c = 0; c < N; c++) this.dirty.add(c);
  };
})(window.CM);
