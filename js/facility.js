'use strict';
// 城市设施（v1.9）：重要设施（铁路客运站、机场、大学、医院、商圈、商务区、景点、公园、体育场馆、会展中心）
// 按真实位置、启用/停用年份与规模单独参与出行需求（sim.js 中作为独立的出行目的地节点）；
// 普通设施（中小学、社区商业、诊所、街区公园等）不逐个建模，按交通小区的用地、人口与岗位汇总（sim.js buildZones）。
// 数据来源：位置与年份见各地图数据文件 facilities（史实参考 / 虚构），规模均为估算；模拟到访量为游戏结果。
(function (CM) {
  const U = CM.U, D = CM.DATA;

  // p：吸引的出行目的及比例；we：周末相对该目的平均水平的吸引倍数；L：距离衰减长度相对 distDecayHO 的倍数；r：默认场地半径（格）
  const TYPES = {
    rail: { name: '铁路客运站', icon: 'train', p: { hb: 1 }, hub: true, we: 1, L: 0, r: 0.6, group: '交通枢纽' },
    air: { name: '机场', icon: 'plane', p: { hb: 1 }, hub: true, we: 1, L: 0, r: 1.2, group: '交通枢纽' },
    port: { name: '客运码头', icon: 'ferry', p: { hb: 1 }, hub: true, we: 1, L: 0, r: 0.8, group: '交通枢纽' },   // 邮轮与客运码头（v3.1）
    uni: { name: '大学', icon: 'school', p: { sc: 1 }, we: 3, L: 1.8, r: 1.0, group: '教育' },
    hosp: { name: '医院', icon: 'hospital', p: { md: 1 }, we: 1, L: 1.8, r: 0.5, group: '医疗' },
    shop: { name: '商圈', icon: 'bag', p: { sh: 0.8, lz: 0.2 }, we: 1.1, L: 1.5, r: 1.0, group: '商业' },
    cbd: { name: '商务区', icon: 'building', p: { sh: 1 }, we: 0.35, L: 1.6, r: 1.4, group: '商业' },
    scenic: { name: '景点', icon: 'camera', p: { lz: 1 }, we: 1.25, L: 2.6, r: 0.8, group: '旅游休闲' },
    park: { name: '公园', icon: 'tree', p: { lz: 1 }, we: 1.15, L: 1.4, r: 1.0, group: '旅游休闲' },
    stadium: { name: '体育场馆', icon: 'stadium', p: { lz: 1 }, we: 1.3, L: 2.4, r: 0.6, group: '旅游休闲' },
    venue: { name: '会展中心', icon: 'expo', p: { sh: 0.6, lz: 0.4 }, we: 0.6, L: 2.4, r: 0.8, group: '商业' },
    event: { name: '大型活动', icon: 'flag', p: { hb: 1 }, hub: true, we: 1.3, L: 0, r: 0.8, group: '旅游休闲' },
  };
  const Fac = { TYPES: TYPES };
  CM.Fac = Fac;

  // 地图外设施的接驳点（v2.1，数据中 ext: [方向, 距地图边缘公里数]）：设施本体在地图外，图上标出方向与距离
  const EXT_DIR = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], NE: [0.7071, -0.7071], NW: [-0.7071, -0.7071], SE: [0.7071, 0.7071], SW: [-0.7071, 0.7071] };
  const EXT_NAME = { N: '北', S: '南', E: '东', W: '西', NE: '东北', NW: '西北', SE: '东南', SW: '西南' };
  // 从 (x,y) 沿方向 v 到地图边缘的距离（格）
  Fac.edgeDist = function (x, y, v) {
    const W = CM.CFG.W, H = CM.CFG.H;
    let s = Infinity;
    if (v[0] > 0) s = Math.min(s, (W - x) / v[0]); else if (v[0] < 0) s = Math.min(s, -x / v[0]);
    if (v[1] > 0) s = Math.min(s, (H - y) / v[1]); else if (v[1] < 0) s = Math.min(s, -y / v[1]);
    return isFinite(s) ? Math.max(0, s) : 0;
  };
  // 地图外设施的接驳口（v2.1）：设施方向上的地图边缘点（ex, ey），以及紧贴边缘线内侧的建站位置（x, y）。
  // 线路修到边缘线上的接驳口附近（或点击地图外的提示卡）即吸附到这里建站，在地图边缘接通该设施：不受区域开放、水面等选址限制
  Fac.portal = function (f) {
    if (!f || !f.ext) return null;
    if (f._portal && f._portalW === CM.CFG.W) return f._portal;
    // 城市连接的接驳口（v2.7）：边境在地图中间，接驳口就在设施自己的位置
    if (f.ext.gate) { f._portal = { x: f.x, y: f.y, ex: f.x, ey: f.y }; f._portalW = CM.CFG.W; return f._portal; }
    const v = f.ext.v, s = Fac.edgeDist(f.x, f.y, v), ex = f.x + v[0] * s, ey = f.y + v[1] * s;
    f._portal = { x: ex - v[0] * 0.1, y: ey - v[1] * 0.1, ex: ex, ey: ey }; f._portalW = CM.CFG.W;
    return f._portal;
  };
  Fac.isPortalStation = function (st, f) {
    if (f?.intercity) return st?.id === f.stationId && !st.v && st.x === f.x && st.y === f.y;
    if (!st) return false;
    // 没经吸附、直接建在接驳口上的普通车站（250 m 内）同样算接通（v2.7.1 玩家反馈：香港罗湖接驳口里的车站离接驳口约 1 m，仍提示没接通）
    if (!st.portal) { const p0 = Fac.portal(f); return !!p0 && U.dist(st.x, st.y, p0.x, p0.y) < 1; }
    if (f && st.portal !== f.id) return false;
    const pf = f || Fac.byId(st.portal), p = Fac.portal(pf);
    return !!p && U.dist(st.x, st.y, p.x, p.y) < 1.2;   // 车站被拖离接驳口后不再算接通
  };
  // 口岸附近可接驳的车站按距离排序，供各时段从实际开行的线路中选路。
  Fac.gateStations = function (f, C) {
    const p = Fac.portal(f), matches = [];
    C.stations.forEach(function (s, i) {
      if (C.serviced[i] && Fac.isPortalStation(s, f)) matches.push({ i: i, d: U.dist(s.x, s.y, p.x, p.y) });
    });
    return matches.sort(function (a, b) { return a.d - b.d; });
  };
  Fac.openDate = function (f) { return Math.floor(f.open) + ' 年' + (f.openMonth ? ' ' + f.openMonth + ' 月' : ''); };
  Fac.shortName = function (f) { return f.name.replace(/（.*）/, ''); };
  // 接驳点或接驳口附近的普通车站（玩家反馈：大兴机场的接驳点周围没有人行道，车站显示已接通却没有旅客）：
  // 直线距离在范围内就算接通，不要求有路。界面（extLink）和客流（sim.js computeAccess）都用这一条。
  // 返回到较近一处的距离（格），不算接通时为 -1；口岸只认建在接驳口上的车站，这里总是 -1
  Fac.extNear = function (f, st) {
    if (!f.ext || f.ext.gate) return -1;
    const P = Fac.portal(f), d = Math.min(U.dist(st.x, st.y, f.x, f.y), U.dist(st.x, st.y, P.x, P.y));
    return d <= 0.8 * CM.CFG.walk.maxAccessM / CM.CFG.CELL_M ? d : -1;
  };
  // 地铁接通地图外（v2.1）：接驳口有运营中的车站，或接驳点、接驳口约 800 m 内有运营中的车站，即视为线路在地图边缘接通该设施，
  // 接驳需求由地铁满足。返回车站（编译后网络中的序号、车站、经过的线路），未接通时为 null；按运营网络缓存
  Fac.extLink = function (f, g) {
    if (!f.ext || !g || !g.compiled) return null;
    const C = g.compiled;
    if (C._ext && C._ext.has(f.id)) return C._ext.get(f.id);
    let best = -1, bd = Infinity, portal = false, closestPortal = Infinity;
    C.stations.forEach(function (s, i) {
      if (!C.serviced[i]) return;
      if (Fac.isPortalStation(s, f)) {
        const p = Fac.portal(f), d = U.dist(s.x, s.y, p.x, p.y);
        if (d < closestPortal) { best = i; bd = 0; portal = true; closestPortal = d; }
        return;
      }
      const d = Fac.extNear(f, s); if (!portal && d >= 0 && d <= bd) { bd = d; best = i; }
    });
    const r = best < 0 ? null : { i: best, st: C.stations[best], lines: Array.from(C.stationLines[best]), d: bd, portal: portal };
    (C._ext || (C._ext = new Map())).set(f.id, r);
    return r;
  };
  Fac.extText = function (f) { return !f.ext ? '' : f.ext.gate ? '通往' + (f.ext.to || '对岸') : '在地图' + (EXT_NAME[f.ext.dir] || '') + '侧外约 ' + f.ext.km + ' km'; };
  const yrOf = function (v) { return v == null ? null : (Array.isArray(v) ? v[0] + ((v[1] || 1) - 1) / 12 : v); };
  const curve = function (v) { return typeof v === 'number' ? [[0, v]] : v; };

  // 按现代岸线核对客流点。填海格在成陆前仍由启用规则控制，地标本体保持原位。
  function onWater(city, x, y) {
    if (!city.wmask || city._nativeCoast) return false;
    const id = city.wmask[Math.floor(y * city.FS) * city.FW + Math.floor(x * city.FS)];
    return id > 0 && id <= 60000;
  }
  function snapToLand(f, city) {
    const LM = city.landMax, c0 = city.cellAt(f.x, f.y);
    if (!LM || c0 < 0 || (LM[c0] >= 0.5 && !onWater(city, f.x, f.y))) return;
    const i0 = Math.floor(f.x), j0 = Math.floor(f.y);
    const S = city.wmask && !city._nativeCoast ? city.FS : 1;
    // 半水半陆时优先在原格内找干地，整格不可用才查邻格，避免吸到河对岸或湖心。
    const r = LM[c0] >= 0.5 ? 0 : 8;
    let best = null, bd = Infinity;
    for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) {
      if (i < 0 || j < 0 || i >= city.W || j >= city.H || LM[j * city.W + i] < 0.5) continue;
      for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) {
        const x = i + (u + 0.5) / S, y = j + (v + 0.5) / S;
        const d = (x - f.x) ** 2 + (y - f.y) ** 2;
        if (d < bd && !onWater(city, x, y)) { bd = d; best = [x, y]; }
      }
    }
    if (best) { f.x = best[0]; f.y = best[1]; }
  }
  // 场馆活动（v3.6，地图数据 D.venueEvents）：颁奖典礼、演唱会季、单项赛事与奥运会等在已有场馆举办的活动，按年份展开成活动设施
  // （t: 'event'，枢纽方式以人次计，观众从全城前来），只在活动月份出现。每项：{ id, n: 名称（{y} 年份，{n} 届数 = 年份 − nBase）,
  // lm: 地标 或 at: [x, y], from, to（年，含）, every（每几年一次，默认 1）, skip: [不在本地举办的年份], m: 开始月份, months: 持续月数,
  // visit: 每天观众人次（数或 [[年, 值]…]）}。展开出的设施编号为「id-年份」，事件任务（eventShare）按这个编号考核
  Fac.venueEvents = function () {
    const L = D.venueEvents; if (!L || !L.length) return [];
    if (D._veSrc === L && D._ve) return D._ve;
    const out = [];
    for (const v of L) {
      // 同址活动复用场馆入口。只按明确标识或同一原始坐标匹配，不按距离猜测邻近设施。
      const host=!D.nativeDesign&&(D.facilities||[]).find(f=>f.id&&!f.ext&&f.t!=='event'&&
        (v.lm&&(f.lm===v.lm||f.id===v.lm)||v.at&&f.at&&f.at[0]===v.at[0]&&f.at[1]===v.at[1]));
      const to = Math.min(v.to || 2100, 2100), every = v.every || 1, mo = v.months || 1;
      for (let y = v.from; y <= to; y += every) {
        if (v.skip && v.skip.indexOf(y) >= 0) continue;
        const ym = y * 12 + (v.m || 1) - 1, e = ym + mo, V = typeof v.visit === 'number' ? v.visit : U.interp(v.visit, y);
        const name = String(v.n).replace('{y}', y).replace('{n}', y - (v.nBase || 0));
        const s = { id: v.id + '-' + y, n: name, t: 'event', y0: [y, (v.m || 1)], y1: [Math.floor(e / 12), e % 12 + 1], pax: [[0, +(2 * V / 1e4).toFixed(2)]], r: v.r || 0.8, note: v.note || '', venue: true };
        if(host)s.venueSite=host.id;
        if (v.lm) s.lmAt = v.lm; else s.at = v.at;
        out.push(s);
      }
    }
    // 引用地标的活动取地标位置（不占用地标：活动设施只是观众的去向）
    for (const s of out) if (s.lmAt) { const lm = (D.landmarks || []).find(function (l) { return l.id === s.lmAt; }); if (lm) s.at = [lm.x, lm.y]; delete s.lmAt; }
    D._veSrc = L; D._ve = out.filter(function (s) { return s.at; });
    return D._ve;
  };
  // 当前地图的设施表（按地图数据缓存）。lm：引用地标（位置、场地与落成年份取自地标）
  // city：传入时同时生成片区设施（需要城市的片区划分）；不传时沿用最近一次生成的表
  Fac.list = function (city) {
    // 切换地图后旧城市的迟到调用：不按新地图的设施表生成，也不覆盖缓存（玩家反馈：不同城市的设施与需求混在一起）
    if (city && city.mapId && city.mapId !== CM.mapId) return [];
    const c0 = city || D._facCity, pv = c0?.planFacVer || 0;
    // 迁址沿用同一设施编号。只在跨过迁址月份（含读档回退）时重建缓存。
    const epoch = c0?.clockY ?? c0?.terrainYear ?? -Infinity;
    if (D._facSrc === D.facilities && D._fac && (!city || D._facCity === city) && D._facPV === pv && epoch >= D._facSince && epoch < D._facUntil) return D._fac;
    if (!city && D._facSrc === D.facilities) city = c0;
    const out = [];
    let since = -Infinity, until = Infinity;
    const lms = D.landmarks || [];
    function appendFacility(s, i) {
      const T = TYPES[s.t]; if (!T) return;
      const f = { k: out.length, id: s.id || ('f' + i), name: s.n, label: s.label || s.n, t: s.t, T: T, x: 0, y: 0, r: s.r != null ? s.r : T.r, lmK: -1,
        open: null, openMonth: Array.isArray(s.y0) ? s.y0[1] : null, close: yrOf(s.y1), w: s.w != null ? curve(s.w) : null, pax: s.pax || null, p: s.p || T.p, we: s.we || null, note: s.note || '', src: s.src || null,
        ext: s.ext ? { dir: s.ext[0], km: s.ext[1], v: EXT_DIR[s.ext[0]] || [0, 0], gate: !!s.gate, to: s.to || null } : null, rw: s.rw || null, noModel: !!s.noModel, tour: !!s.tour, plan: s.plan || null };   // rw：机场自己的跑道（格坐标，v2.2，用于模型选址）；tour：旅游景点（v3.0）
      if (s.lm) {
        const k = lms.findIndex(function (l) { return l.id === s.lm; });
        if (k < 0) return;
        f.lmK = k; f.x = lms[k].x; f.y = lms[k].y;
        f.open = s.y0 != null ? yrOf(s.y0) : lms[k].year;
      } else if (s.at) {
        let at = s.at;
        if (s.move) {
          const from = yrOf(s.move.from);
          if (epoch >= from) { at = s.move.at; f.moved = from; since = Math.max(since, from); }
          else until = Math.min(until, from);
        }
        f.x = at[0]; f.y = at[1]; f.open = s.y0 != null ? yrOf(s.y0) : -1e9;
      }
      else return;
      if (f.open == null) f.open = -1e9;
      CM.Life?.prepare(f,s);
      if(s.trainingEntry) f.trainingEntry=true;
      if(s.venueSite)f.venueSite=s.venueSite;
      if (s.groupId) {
        f.groupId=s.groupId; f.groupName=s.groupName; f.ratio=s.ratio;
        if(f.work)f.work*=s.ratio;
      }
      // 需求点落在水面格时挪到最近的陆地格（引用地标的设施也挪，地标模型仍在原处，如沙面、鱼尾狮、悉尼歌剧院）
      if (city && !f.ext) {
        const x=f.x,y=f.y;
        snapToLand(f,city);
        // 海岸格的陆地占比不足时，保留实际在岸上的原址供显示。路网仍使用可达的陆地格。
        if (!D.nativeDesign && f.lmK < 0 && (x!==f.x || y!==f.y) && !onWater(city,x,y)) f.sitePoint={x,y};
      }
      out.push(f);
    }
    const records=(D.facilities || []).concat(Fac.venueEvents(), city?.planFac || []).concat(CM.Life?.records() || []);
    if(Fac.expandSites)Fac.expandSites(records,appendFacility);
    else records.forEach(appendFacility);
    if (city) genDistrict(out, city);
    Fac.indexSites?.(out);
    D._facSince = since; D._facUntil = until;
    D._fac = out; D._facSrc = D.facilities; D._facCity = city || null; D._facPV = pv;
    return out;
  };
  // 片区设施（v2.1 第二轮：重要设施集中在老城与天河，外围片区发展起来后没有设施需求）：真实地图的每个片区
  // 生成区域级商业中心、医院与文体公园，片区开放且人口达到门槛后启用；附近已有同类真实设施时不生成。
  // 位置取片区内规模最大的发展中心（DATA.centers），没有时取片区中心。门槛按本图 2020 年人口的比例
  const GEN = [
    { t: 'shop', suf: '商业中心', w: 0.012, min: 0.012, near: 3.5, like: ['shop', 'cbd'] },
    { t: 'hosp', suf: '区域医院', w: 0.015, min: 0.02, near: 4, like: ['hosp'] },
    { t: 'park', suf: '文体公园', w: 0.008, min: 0.015, near: 3, like: ['park', 'scenic', 'stadium'] },
  ];
  // 路网密度（5×5 格内的道路与街道总长，单位格）：只看地图数据、不看年份，片区设施的位置不随存档进度变化。快速路不能步行，桥隧不算
  function roadField(city) {
    if (city._roadField) return city._roadField;
    const W = city.W, H = city.H, raw = new Float32Array(W * H), F = new Float32Array(W * H);
    const add = function (p) { for (let q = 0; q + 3 < p.length; q += 2) { const i = Math.floor((p[q] + p[q + 2]) / 2), j = Math.floor((p[q + 1] + p[q + 3]) / 2); if (i >= 0 && j >= 0 && i < W && j < H) raw[j * W + i] += U.dist(p[q], p[q + 1], p[q + 2], p[q + 3]); } };
    for (const w of city.roadWays || []) { const g = city.roadGroups[w.g]; if (g.cls !== 4 && !(g.flags & 3)) add(w.p); }
    for (const s of (CM.Geo && CM.Geo.streets) || []) add(s.p);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      let v = 0;
      for (let b = Math.max(0, j - 2); b <= Math.min(H - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(W - 1, i + 2); a++) v += raw[b * W + a];
      F[j * W + i] = v;
    }
    return (city._roadField = F);
  }
  // 片区设施的位置（v2.6.1 玩家反馈：蔡甸商业中心落在湖边没有路的洼地上，周围修了 4 座站也走不到）：
  // 有发展中心且周围路够密时用发展中心；否则取片区里路最密、又靠近片区路网重心的地方。路太少（不足约 1.5 km）的片区不生成
  const GEN_MIN_ROAD = 6;
  function genSite(city, k, ct) {
    const W = city.W, F = roadField(city), reg = city.region, LM = city.landMax;
    let mx = 0, sx = 0, sy = 0, sw = 0, n = 0;
    for (let c = 0; c < city.N; c++) {
      if (reg[c] !== k || LM[c] < 0.5) continue;
      const v = F[c], i = c % W + 0.5, j = ((c / W) | 0) + 0.5; n++;
      if (v > mx) mx = v;
      sx += i * v; sy += j * v; sw += v;
    }
    if (mx < GEN_MIN_ROAD) return null;
    if (ct) { const c0 = city.cellAt(ct[0], ct[1]); if (c0 >= 0 && F[c0] >= mx * 0.4 && LM[c0] >= 0.5) return ct; }
    const rx = ct ? ct[0] : sx / sw, ry = ct ? ct[1] : sy / sw, sig = ct ? 8 : Math.max(8, Math.sqrt(n) * 0.6);
    let best = -1, at = null;
    for (let c = 0; c < city.N; c++) {
      if (reg[c] !== k || LM[c] < 0.5) continue;
      const i = c % W + 0.5, j = ((c / W) | 0) + 0.5, s = F[c] * Math.exp(-U.dist(i, j, rx, ry) / sig);
      if (s > best) { best = s; at = [i, j]; }
    }
    return at;
  }
  function genDistrict(out, city) {
    const CFG = CM.CFG, regs = city.regions || [];
    if (D.fictional || !city.region) return;
    // 出现门槛的人口基准：默认取史料末年的全图人口；扩图的地图写 D.facPopRef（扩图前的值），原有片区设施出现的时机不随地图扩大而推迟（v2.9）
    const km = CFG.CELL_M / 1000, popRef0 = D.facPopRef || U.interp(CFG.growth.popCurve, CFG.growth.histEnd);
    // 旧设施先全部落位，学校追加在末尾，不改变原有设施的编号和位置。
    const schools=[];
    regs.forEach(function (rg, k) {
      if (rg.scenic || rg.hub || rg.noGen || rg.open == null || !rg.cells || rg.cx == null || rg === D.defaultRegion) return;   // 不含风景区、机场等枢纽、纯工业区（noGen，v2.8）、永久不开放的片区与「外围地区」
      const popRef = rg.facPopRef || popRef0;   // 片区可写自己的基准（v3.9 广州—佛山合图：佛山的片区沿用原佛山图的全图人口）
      let ctAt = null, best = -1;
      for (const ct of D.centers || []) {
        const c = city.cellAt(ct.x, ct.y);
        if (c >= 0 && city.region[c] === k && ct.pop + ct.jobs > best) { best = ct.pop + ct.jobs; ctAt = [ct.x, ct.y]; }
      }
      const at = genSite(city, k, ctAt);
      if (!at) return;
      // 名称取片区名去掉括注；机场旧址片区以括注中的新城名命名（如「白云新城」）
      const nm = String(rg.name), paren = /（([^（）·]+)）/.exec(nm), short = rg.id === 'airport' && paren ? paren[1] : nm.replace(/（.*）/, '');
      if(CM.Life?.enabled() && TYPES.school && !rg.park && !rg.passOnly && !rg.lockNote)
        schools.push({rg,k,at,short,popRef});
      for (const G of GEN) {
        if (out.some(function (f) { return !f.life && G.like.indexOf(f.t) >= 0 && !f.ext && U.dist(f.x, f.y, at[0], at[1]) * km < G.near; })) continue;
        const T = TYPES[G.t];
        const site = CM.Life?.enabled() ? CM.Life.districtSite(city,k,at,roadField(city),out) : at;
        if (!site) continue;
        const nearby = out.filter(f=>f.life && G.like.includes(f.t) && U.dist(f.x,f.y,site[0],site[1])*km<G.near);
        out.push({ k: out.length, id: 'gen-' + (rg.id || k) + '-' + G.t, name: short + G.suf, t: G.t, T: T, x: site[0], y: site[1], r: T.r, lmK: -1,
          open: -1e9, close: null, w: [[0, G.w]], pax: null, p: T.p, note: '片区人口达到约 ' + U.fmtPeople(popRef * G.min) + ' 后出现的区域级设施（按片区发展生成，非真实设施）', src: null, ext: null,
          gen: { k: k, min: popRef * G.min, nearby } });
      }
    });
    for(const {rg,k,at,short,popRef} of schools){
      const site=CM.Life.districtSite(city,k,at,roadField(city),out);
      if(!site)continue;
      const [x,y]=site, c=city.cellAt(x,y), T=TYPES.school;
      if(c<0||city.protectedId?.[c]||[CM.LU.HILL,CM.LU.PARK,CM.LU.LANDMARK,CM.LU.AIRPORT].includes(city.lu[c]))continue;
      const nearby=out.filter(f=>f.t==='school'&&U.dist(f.x,f.y,x,y)*km<2.5);
      if(nearby.some(f=>!f.life))continue;
      const min=Math.max(6000,popRef*.008);
      const f={k:out.length,id:'gen-'+(rg.id||k)+'-school',name:short+'社区学校',t:'school',T,x,y,r:T.r,lmK:-1,
        open:-1e9,close:null,w:[[0,.00096]],pax:null,p:T.p,src:null,ext:null,
        note:'片区人口达到约 '+U.fmtPeople(min)+' 且周边形成街区后启用的社区学校（模拟设施）',gen:{k,min,nearby}};
      CM.Life.prepare(f,{});
      out.push(f);
    }
  }
  // 片区人口（按城市版本缓存）
  Fac.regionPop = function (city, k) {
    let c = city._regPop;
    if (!c || c.v !== city.version) {
      const pop = new Float64Array(city.regions.length);
      for (let i = 0; i < city.N; i++) { const r = city.region[i]; if (r < pop.length) pop[r] += city.pop[i]; }
      c = city._regPop = { v: city.version, pop: pop };
    }
    return c.pop[k] || 0;
  };
  Fac.byId = function (id) { const L = Fac.list(); if(D._facIndex)return D._facIndex.get(id)||null; for (const f of L) if (f.id === id) return f; return null; };
  // 是否在运营：启用年份之后、停用年份之前；引用地标的须地标已落成（填海等场地成陆后），其余须所在格为陆地
  Fac.taskTarget = Fac.byId;
  // 经典图的航站楼在同一机场节点内分期开放。模型和接驳取同一张表。
  Fac.terminals = function(f,year,accessOnly=false) {
    if(f.t!=='air' || f.ext || D.nativeDesign) return [];
    const table=CM.TERMINALS?.[CM.mapId]?.[f.id],p=CM.GEOS?.[CM.mapId]?.proj;
    if(!table || !p)return [];
    const hub=CM.HubSites?.[CM.mapId]?.[f.id],pose=hub?.terminalPose;
    // 卫星厅、塔台及隔离区指廊保留模型，公共接驳与站城直连共用同一排除表。
    const excluded=accessOnly&&hub?.exclude;
    return table.filter(t=>CM.TerminalActive(t,year)&&!(excluded&&excluded.includes(t.id))).map(source=>{
      const t=pose?.[source.id]?{...source,...pose[source.id]}:source;
      return {t,x:(t.lon-p.lon0)*p.kx,y:(p.lat0-t.lat)*p.ky};
    });
  };
  Fac.nodeKey = function (list, year) {
    return list.map(f=>f.moved != null ? f.id+'@'+f.moved : f.t==='air' && !f.ext ? f.id+'@'+Fac.terminals(f,year).map(q=>q.t.id).join('+') : f.id).join(',');
  };
  const areas=new Set(['uni','hosp','stadium','venue','shop','cbd','air','school','market','industry','tech','theme','culture']);
  // 接驳只依赖当前城市步行图。按场地外围的四个方向挑选可步行路口，不依赖镜头或绘制进度。
  Fac.walkGates = function(f,city,year) {
    if(f.t==='air')Fac.updateTerminalYear?.(f,year);
    const points=Fac.entries?.(f,city);
    if(points)return Fac.entryMap(points);
    if(city.nativePhase!=null || city.mapId==='tutorial' || !areas.has(f.t) || f.ext || f.gen ||
       !city.walk?.deg || !city.vx || city.walk.samples)return null;
    const terminals=Fac.terminals(f,year,true), gates=new Map(), scale=CM.CFG.CELL_M;
    for(const p of terminals.length?terminals:[f]){
      const radius=terminals.length?.72:U.clamp(f.r,.38,2.4);
      const limit=radius+1.12, picks=[];
      for(let j=Math.max(0,Math.ceil(p.y-limit));j<=Math.min(city.H,p.y+limit);j++)
        for(let i=Math.max(0,Math.ceil(p.x-limit));i<=Math.min(city.W,p.x+limit);i++){
          const v=j*city.VW+i;
          if(!city.walk.deg[v] || city.waterAt(city.vx[v],city.vy[v]))continue;
          const dx=city.vx[v]-p.x,dy=city.vy[v]-p.y,d=Math.hypot(dx,dy);
          if(d>limit || city.crossesRiver(p.x,p.y,city.vx[v],city.vy[v]))continue;
          const side=Math.abs(dx)>Math.abs(dy)?(dx<0?0:1):(dy<0?2:3);
          const score=Math.abs(d-radius*.82)+.16*d;
          if(!picks[side] || score<picks[side].score)picks[side]={v,score,
            walk:Math.round(Math.max(25,(Math.max(0,d-radius)+.32*Math.min(d,radius))*scale))};
        }
      for(const gate of picks)if(gate && (!gates.has(gate.v) || gates.get(gate.v)>gate.walk))gates.set(gate.v,gate.walk);
    }
    const sites=Fac.streetEntries?.(f,city,gates,terminals);
    return sites?Fac.entryMap(sites):gates.size?gates:null;
  };
  // 步行路口可能位于合并后的车行路段中间。沿步行图找到实际路口，禁止隔河或穿越封闭场地直连。
  Fac.roadEntrances=function(city,gates){
    const road=city.car,walk=city.walk,links=[],limit=CM.CFG.walk.maxAccessM;
    if(!road?.vertNode || !walk)return links;
    const heap=new U.Heap(32),dist=new Map();
    for(const [v,m] of gates){dist.set(v,m);heap.push(m,v);}
    while(heap.n && links.length<4){
      const u=heap.pop(),m=heap.lastKey;
      if(m>limit)break;
      if(m!==dist.get(u))continue;
      const node=road.vertNode[u];
      if(node>=0 && node<road.nN){links.push({node,km:m/1000});continue;}
      for(let e=walk.start[u];e<walk.start[u+1];e++){
        const v=walk.to[e],d=m+walk.len[e];
        if(d<=limit && d<(dist.get(v)??Infinity)){dist.set(v,d);heap.push(d,v);}
      }
    }
    return links;
  };
  Fac.active = function (f, yr, city) {
    if (f.members) return f.members.some(m=>Fac.active(m,yr,city));
    if (yr < f.open || (f.close != null && yr >= f.close)) return false;
    if (f.lmK >= 0) return !!(city.landmarkOn && city.landmarkOn[f.lmK]);
    if (f.life) {
      const c=city.cellAt(f.x,f.y);
      if (c<0 || city.cellLocked(c)) return false;
      const region=city.regions[city.lockRegion(c)];
      if ((region?.empty && region.open == null) || region?.passOnly || region?.lockNote) return false;
    }
    if (f.gen?.nearby?.some(g=>Fac.active(g,yr,city))) return false;
    if(f.gen && f.t==='school'){
      const c=city.cellAt(f.x,f.y);
      if(c<0||!city.street[c]||city.cellLocked(c)||city.protectedId?.[c])return false;
    }
    if (f.gen && (!city.regionOpen[f.gen.k] || Fac.regionPop(city, f.gen.k) < f.gen.min)) return false;
    const c = city.cellAt(f.x, f.y);
    // 城市连接的接驳口（口岸）：到了启用年份、所在片区也开放了才启用；没开放前不显示、不能接通、没有需求。永不开放的境外片区不算未开放（v2.9）
    if (f.ext && f.ext.gate) { if (c < 0) return true; const k = city.lockRegion(c); return !!city.regionOpen[k] || city.regions[k].open == null; }
    return c >= 0 && city.landFrac[c] >= 0.3;
  };
  // 枢纽：接驳出行（汽车 + 地铁，到达与离开合计，人次/日，工作日）；其他：占全市该目的出行吸引的比例（周期规模，估算）
  // 枢纽的市内接驳出行按 trips.hubBoost 放大（v4.1 玩家反馈：枢纽需求偏少。地图数据的估算约为实际到发旅客的三到五成，如广州南站 2019 年数据 12 万、实际到发约 50 万人次/日）
  Fac.pax = function (f, yr) { return f.pax ? U.interp(f.pax, yr) * 1e4 * (CM.CFG.trips.hubBoost || 1) : 0; };
  // 吸引比例按 trips.facBoost 放大（v2.1 第二轮：设施出行需求整体偏少）；sim.js 中各目的的设施合计另有上限
  Fac.share = function (f, yr) { return f.w ? U.interp(f.w, yr) * (CM.CFG.trips.facBoost || 1) * (f.tour ? Fac.tourK(f, yr) : 1) : 0; };
  // 旅游景点（v3.0，设施 tour: true）：游客量随 DATA.tourism 的年份曲线起落，考古发现的展示另有限时倍数（traits.js Arch.facK）
  Fac.tourK = function (f, yr) { return (D.tourism ? U.interp(D.tourism, yr) : 1) * Fac.seasonK(yr) * (CM.Traits && CM.Traits.Arch ? CM.Traits.Arch.facK(f.id, yr) : 1); };
  // 旅游淡旺季（v3.8）：D.tourSeason 写 12 个月的游客倍数（全年平均约为 1），按当月取值；没有写的地图恒为 1。game.js trafficDue 在倍数明显变化的月份重算客流
  Fac.seasonK = function (yr) { const S = D.tourSeason; if (!S || S.length !== 12) return 1; return S[((Math.round((yr - Math.floor(yr)) * 12) % 12) + 12) % 12]; };
  // 无街道接入时，客流模型和任务选址共用这条短途步行规则。返回步行距离（米），负值表示走不通。
  Fac.localWalk = function (city, f, cells, x, y) {
    const points=Fac.entries?.(f,city);
    if(points)return Fac.entryWalk(city,points,x,y);
    const scale = CM.CFG.CELL_M;
    const d = U.dist(x, y, f.x, f.y) * scale * 1.35 - Math.sqrt(cells.length) * scale * 0.5;
    if (d > CM.CFG.walk.maxAccessM * 0.8) return -1;
    // 只走到最近的场地格，避免把公园内部的湖误判成入口前的河道。
    let ex = f.x, ey = f.y, best = Infinity;
    for (const c of cells) {
      const cx = c % city.W + 0.5, cy = Math.floor(c / city.W) + 0.5, q = U.dist(x, y, cx, cy);
      if (q < best) { best = q; ex = cx; ey = cy; }
    }
    for (let t = 0.1; t < 0.95; t += 0.1) {
      if (city.waterDistAt(x + (ex - x) * t, y + (ey - y) * t) < 0) return -1;
    }
    return Math.max(60, d);
  };

  // 场地格：地标场地或以设施为中心、半径 r 的格（只取陆地）
  Fac.siteCells = function (f, city) {
    const out = [];
    if (f.lmK >= 0) { for (const c of city.landmarkCells(D.landmarks[f.lmK])) if (city.landFrac[c] >= 0.3) out.push(c); }
    else {
      const R = Math.max(0.5, f.r);
      for (let j = Math.floor(f.y - R); j <= Math.floor(f.y + R); j++) for (let i = Math.floor(f.x - R); i <= Math.floor(f.x + R); i++) {
        if (i < 0 || j < 0 || i >= city.W || j >= city.H) continue;
        if (U.dist(i + 0.5, j + 0.5, f.x, f.y) > R + 0.2) continue;
        const c = j * city.W + i; if (city.landFrac[c] >= 0.3) out.push(c);
      }
    }
    const c0 = city.cellAt(f.x, f.y);
    if (!out.length && c0 >= 0) out.push(c0);
    return out;
  };
  // 规模说明（参考规模，估算）
  Fac.sizeText = function (f, yr) {
    if (f.work) return '通勤来自本区已有岗位' + ' · ' + f.peak;
    if (f.T.hub) return '约 ' + U.fmtNum(Fac.pax(f, yr) / 1e4, 1) + ' 万人次/日的市内接驳出行（工作日，估算）';
    const keys = Object.keys(f.p), nm = CM.CFG.trips.name;
    return '约占全市' + keys.map(function (k) { return nm[k]; }).join('、') + '出行吸引的 ' + U.fmtPct(Fac.share(f, yr), 1) + '（估算）';
  };
  Fac.purposeText = function (f) { const nm = CM.CFG.trips.name; return Object.keys(f.p).map(function (k) { return nm[k]; }).join('、'); };
  // 数据来源标签：[标签, 样式]
  Fac.sources = function (f) {
    if (D.fictional) return [['虚构设定', 'info'], ['规模：估算', 'est']];
    if (f.gen) return [['按片区发展生成', 'info'], ['规模：估算', 'est']];
    const s = f.src || {};
    return [[s.pos || '位置：真实地理', 'hist'], [s.year || (f.lmK >= 0 ? '年份：地标落成（史实）' : '年份：史实参考'), 'hist'], ['规模：估算', 'est']];
  };
})(window.CM);
