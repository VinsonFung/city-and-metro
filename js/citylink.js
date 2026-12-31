'use strict';
// 城市连接（v2.7，数据来自 traits.js 的 cityLink 机制）：相邻两张地图各算各的，边境上的接驳口接通后：
//  · 过境旅客可以乘地铁，可以单独设跨境附加费（Model.crossMin 折合进站分钟，Economy.day 计入票款）；
//  · 可以切换到对岸最新的存档（只切同一模式：经营挑战只看经营挑战，自由建造只看自由建造）；
//  · 对岸存档的线网半透明地叠在图内看得到的范围。对岸的线网只读，不参与模拟，也不写进当前存档。
// 这里不判断具体城市，换一对相邻城市只要在地图数据里声明 cityLink。
(function (CM) {
  const CFG = CM.CFG, KEY = 'cm1.linkOverlay';
  const info = function () { return CM.DATA.cityLink || null; };
  // 自由市界共用一条经纬度折线。存档只写市界交点，车站在本侧正常选址、计费、验收。
  const frontier = () => info()?.frontier;
  const enabled = g => !!frontier() && (g.year() >= frontier().from || g.city.unlockAll);
  const project = a => {
    const P = CM.GEO.proj;
    return { x: (a[0] - P.lon0) * P.kx, y: (P.lat0 - a[1]) * P.ky };
  };
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let cache;
  function boundary() {
    const f = frontier();
    if (!f) return [];
    if (cache?.f !== f || cache.proj !== CM.GEO.proj) {
      const path = f.path || CM.MAPS[info().map].data.cityLink?.frontier?.path || [];
      cache = { f, proj: CM.GEO.proj, points: path.map(project) };
    }
    return cache.points;
  }
  // 依照绘线顺序取首个交点。直接点虚线时投影到最近一段。
  function hit(w, from, radius) {
    const path = boundary();
    let best = null, min = from ? Infinity : radius * radius;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], dx = b.x - a.x, dy = b.y - a.y;
      let t, d;
      if (from) {
        const vx = w.x - from.x, vy = w.y - from.y, det = vx * dy - vy * dx;
        if (Math.abs(det) < 1e-10) continue;
        t = ((a.x - from.x) * vy - (a.y - from.y) * vx) / det;
        d = ((a.x - from.x) * dy - (a.y - from.y) * dx) / det;
        if (t < 0 || t > 1 || d <= 1e-6 || d > 1) continue;
      } else {
        t = Math.min(1, Math.max(0, ((w.x - a.x) * dx + (w.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        d = (a.x + t * dx - w.x) ** 2 + (a.y + t * dy - w.y) ** 2;
      }
      if (d <= min) { best = { x: a.x + t * dx, y: a.y + t * dy }; min = d; }
    }
    return best;
  }
  const markers = new WeakMap();
  function marker(a) {
    if (!Array.isArray(a) || a.length !== 2 || !a.every(Number.isFinite)) return null;
    const old = markers.get(a);
    if (old && old.f === frontier() && old.proj === CM.GEO.proj && old.lon === a[0] && old.lat === a[1]) return old.point;
    const w = project(a), point = hit(w, null, 0.002) ? w : null;
    markers.set(a, { f: frontier(), proj: CM.GEO.proj, lon: a[0], lat: a[1], point });
    return point;
  }
  function valid(city, s) {
    if (!s?.intercity || s.v || s.portal || !frontier()) return false;
    const w = marker(s.intercity), c = city.cellAt(s.x, s.y);
    return !!w && distance(w, s) <= 3.01 && c >= 0 && !city.cellLocked(c) && !city.regions[city.region[c]].passOnly;
  }
  function plan(g, net, from, bends, w, type, opt, snap) {
    if (!frontier() || w.portal || w.intercity) return null;
    let q, n = 0, a = from;
    if (a) for (const b of (bends || []).concat([[w.x, w.y]])) {
      const end = { x: b[0], y: b[1] };
      q = hit(end, a);
      if (q) break;
      a = end; n++;
    }
    const near = st.g === g && visible() && st.data?.junctions || [];
    const closest = (pos, radius) => near.reduce((best, p) => {
      const d = distance(pos,p);
      return d <= radius && (!best || d < distance(pos,best)) ? p : best;
    }, null);
    const peer = closest(w, snap) || (q && closest(q, Math.min(1, snap)));
    const point = peer || q || hit(w, null, snap);
    // 不抢占原有线路穿过市外、回到本城正常建站的操作。
    if (q && !peer && !hit(w, null, snap) && CM.Metro.checkSite(g.city, w.x, w.y, type, opt).ok) return null;
    if (!point) return null;
    if (!enabled(g)) return { error: frontier().from + ' 年起开放跨城连接，自由建造可选择解锁全图。' };
    const P = CM.GEO.proj;
    const ll = peer ? peer.ll : [+(P.lon0 + point.x / P.kx).toFixed(6), +(P.lat0 - point.y / P.ky).toFixed(6)];
    const stations = Object.values(net.stations);
    const existing = stations.find(s => valid(g.city, s) && distance(project(s.intercity), point) < 0.16);
    if (existing && existing.id === from?.id) return { error: '此处已有接驳站，可在地铁芯切换到邻城继续建设。' };
    const site = { intercity: ll }, linked = !!peer;
    if (existing) return { existing, site: Object.assign(site, {x: existing.x, y: existing.y}), n, linked };
    // 市界常与河流重合。只在交点附近寻找合法站位，不跨越未开放的城区去找远处的站。
    let best = Infinity;
    for (let y = Math.floor(point.y) - 3; y <= point.y + 3; y++) for (let x = Math.floor(point.x) - 3; x <= point.x + 3; x++) {
      const b = { x: x + 0.5, y: y + 0.5 }, d = distance(b, point);
      if (d > 3 || d >= best) continue;
      const c = g.city.cellAt(b.x, b.y);
      if (c < 0 || g.city.regions[g.city.region[c]].passOnly || g.city.cellLocked(c)) continue;
      if (!CM.Metro.checkSite(g.city, b.x, b.y, type, opt).ok || stations.some(s => !s.v && distance(s, b) * CFG.CELL_M < CFG.metro.minSpacingM)) continue;
      best = d; site.x = b.x; site.y = b.y;
    }
    if (!Number.isFinite(best)) return { error: '市界附近没有可用站位，请沿虚线换一处已开放的陆地。' };
    return { site, n, linked };
  }
  function nodes(city, C, year) {
    const f = frontier();
    if (!f || !C || !(city.unlockAll || year >= f.from)) return [];
    const stations = C.stations.filter((s, i) => C.serviced[i] && valid(city, s));
    const T = CM.Fac.TYPES.rail;
    return stations.map(s => ({
      id: 'intercity_' + s.id + '@' + s.x + ',' + s.y, stationId: s.id, intercity: s.intercity, name: s.name,
      t: 'rail', T, p: T.p, we: 0.76, x: s.x, y: s.y, r: 0, lmK: -1, ext: { gate: true, to: info().name },
    }));
  }
  function peers(g) { return st.g === g && visible() ? st.data?.junctions || [] : []; }
  function junctions(g) {
    return nodes(g.city, g.compiled, g.year()).map(f => {
      const s = g.model.facStats(f.id, 'avg');
      return { f, open: true, link: true, paired: peers(g).some(p => p.ll[0] === f.intercity[0] && p.ll[1] === f.intercity[1]),
        riders: s ? s.innM + s.outM : 0, total: s ? s.inn + s.out : 0 };
    });
  }
  function drawFrontier(g, R, ctx, alpha) {
    const line = CM.tools?.tool === 'line', net = g.draft?.net || g.net;
    if (!frontier() || !net) return;
    ctx.save(); ctx.globalAlpha = alpha * 0.92;
    const on = enabled(g);
    if (line) {
      ctx.beginPath();
      boundary().forEach((a, i) => { const p = R.P(a.x, a.y, 0, {}); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      ctx.setLineDash([8,5]); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.82)'; ctx.stroke();
      ctx.lineWidth = 2; ctx.strokeStyle = on ? '#07887c' : '#858995'; ctx.stroke(); ctx.setLineDash([]);
    }
    const mark = (w, s, color) => {
      const p = R.P(w.x,w.y,0,{}), q = R.P(s.x,s.y,0,{});
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash([3,3]);
      ctx.beginPath(); ctx.moveTo(q.x,q.y); ctx.lineTo(p.x,p.y); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(p.x,p.y,5.5,0,Math.PI*2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke();
      ctx.fillStyle = color; ctx.fillRect(p.x-2,p.y-2,4,4);
    };
    for (const q of peers(g)) mark(q, q.station, '#ad52c4');
    for (const id in net.stations) {
      const s = net.stations[id];
      if (s.intercity && valid(g.city,s)) mark(project(s.intercity), s, '#008578');
    }
    ctx.restore();
  }
  const facs = function (g) { if (!info() || !CM.Fac) return []; return CM.Fac.list(g.city).filter(function (f) { return f.ext && f.ext.gate; }); };
  // 各接驳口的状态：是否开放、是否接通、附加费、乘地铁的过境旅客（人次/日）
  const gates = function (g) {
    if (frontier()) return junctions(g);
    const yr = g.year();
    return facs(g).map(function (f) {
      const open = CM.Fac.active(f, yr, g.city), lk = open ? CM.Fac.extLink(f, g) : null;
      const s = open ? g.model.facStats(f.id, 'avg') : null;
      return { f: f, open: open, link: lk, fee: g.econ.cross[f.id] || 0, riders: s ? s.innM + s.outM : 0, total: s ? s.inn + s.out : 0 };
    });
  };
  const connected = function (g) {
    if (frontier()) {
      const C=g.compiled, sites=nodes(g.city,C,g.year());
      if (!sites.length) return false;
      if (!g.model?.net || !CM.Development) return false;
      const active=CM.Development.service(g);
      return sites.some(f=>C.stationRoutes[C.sIndex.get(f.stationId)].some(r=>active[r]));
    }
    const yr = g.year(); return facs(g).some(function (f) { return CM.Fac.active(f, yr, g.city) && !!CM.Fac.extLink(f, g); });
  };
  // 当天的跨境附加费（元）：没接通的接驳口没有地铁乘客，自然是 0。每天都要算，不收费时不做任何查询
  const dayIncome = function (g, dt) {
    const c = g.econ.cross; let sum = 0;
    for (const id in c) { const s = c[id] > 0 ? g.model.facStats(id, dt) : null; if (s) sum += c[id] * (s.innM + s.outM); }
    return sum;
  };
  // 对岸最新的存档：只看同一模式，备份不算
  const latest = function (mode) {
    const L = info(); if (!L || !CM.Save) return null;
    // 经营失败后可以转为自由建造；同一进度的历史槽位可能属于不同模式。旧槽位缺少模式时沿用进度模式。
    let best = null;
    for (const game of CM.Save.list(L.map)) {
      for (const slot of game.slots) {
        if (slot.kind === 'backup' || (slot.mode || game.mode) !== mode) continue;
        if (!best || slot.savedAt > best.savedAt) best = slot;
      }
    }
    return best;
  };
  const modeName = function (mode) { return mode === 'free' ? '自由建造' : '经营挑战'; };
  // 切换到对岸：先保存当前城市（保存失败时留在原地，见 backToMenu），再读对岸存档；对岸没有同模式的存档就到它的开局页面
  const switchTo = function (ui) {
    const g = ui.g(), L = info(); if (!g || !L) return;
    const s = latest(g.mode), mode = g.mode;
    ui.backToMenu(function () {
      if (s) ui.loadSlot(s.slotId);
      else { ui.showMapSelect(L.map); ui.toast(L.name + '还没有' + modeName(mode) + '的存档，可以从这里开局', 'info'); }
    });
  };

  // 图内对岸城市的范围（地图数据的 region）：接通后点击进入对岸
  const at = function (g, x, y) {
    const L = info(); if (!L || !L.region || g.preview || g.tutorial) return false;
    const r = g.city.regionAt(x, y); return !!r && (L.frontier ? L.frontier.regions.includes(r.id) : r.id === L.region && connected(g));
  };
  const hoverTip = function (g, x, y) { if (!at(g, x, y)) return null; const L = info(); return { title: '进入' + L.name, lines: [(L.frontier ? '点击切换到' : '口岸已接通：点击切换到') + L.name + '（' + modeName(g.mode) + '）'] }; };
  const offer = function (ui) {
    const g = ui.g(), L = info(); if (!g || !L) return;
    const s = latest(g.mode), mn = modeName(g.mode);
    ui.confirm('进入' + L.name + '？', s ? '先保存当前进度，再读取' + L.name + '最新的' + mn + '存档「' + s.name + '」（' + s.date[0] + ' 年 ' + s.date[1] + ' 月）。两座城市各算各的，时间不同步。' : L.name + '还没有' + mn + '的存档。先保存当前进度，再到' + L.name + '的开局页面。', s ? '进入' + L.name : '前往开局', function () { switchTo(ui); }, false, 'map');
  };

  // ---------------- 对岸线网 ----------------
  const st = { g: null, nv: -1, ym: -1, checkedAt: -Infinity, key: null, loading: null, data: null, failedKey: null, retryAt: 0 };
  const clearPreview = function () { st.data = null; st.key = null; st.loading = null; st.failedKey = null; st.retryAt = 0; };
  const visible = function () { try { return localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } };
  const setVisible = function (on) { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* 存储不可用时只是记不住 */ } st.nv = -1; };
  // 对岸的格坐标换算到本图：经纬度为中介，只留碰到本图范围的部分
  const convert = function (pv, L, meta) {
    const Pa = CM.MAPS[L.map].geo.proj, Pb = CM.GEO.proj, W = CFG.W, H = CFG.H;
    const tx = function (x) { return (Pa.lon0 + x / Pa.kx - Pb.lon0) * Pb.kx; }, ty = function (y) { return (Pb.lat0 - (Pa.lat0 - y / Pa.ky)) * Pb.ky; };
    const inside = function (x, y) { return x >= -2 && y >= -2 && x <= W + 2 && y <= H + 2; };
    const segs = [], dots = [];
    for (const s of pv.segs) {
      const p = new Float32Array(s[2].length); let hit = false;
      for (let i = 0; i + 1 < s[2].length; i += 2) {
        p[i] = tx(s[2][i]); p[i + 1] = ty(s[2][i + 1]);
        // 两端都在图外的长区段也可能穿过地图；最终由画布按地图边界裁剪。
        if (inside(p[i], p[i + 1]) || (i >= 2 && Math.max(p[i - 2], p[i]) >= -2 && Math.min(p[i - 2], p[i]) <= W + 2 && Math.max(p[i - 1], p[i + 1]) >= -2 && Math.min(p[i - 1], p[i + 1]) <= H + 2)) hit = true;
      }
      if (hit) segs.push({ c: s[0], p: p });
    }
    for (let i = 0; i + 1 < pv.st.length; i += 2) { const x = tx(pv.st[i]), y = ty(pv.st[i + 1]); if (inside(x, y)) dots.push(x, y); }
    const junctions = [];
    if (L.frontier) for (const j of pv.junctions || []) {
      const w = marker(j.ll), station = { x: tx(j.x), y: ty(j.y) };
      if (w && distance(w, station) <= 3.1) junctions.push({ ...w, station, ll: j.ll, name: j.name });
    }
    return { junctions, segs: segs, dots: new Float32Array(dots), lines: pv.lines, stations: pv.stations, clock: pv.clock || null, name: meta.name || '', shown: segs.length };
  };
  const refresh = function (g) {
    const L = info(), s = latest(g.mode);
    if (!s) { clearPreview(); return; }
    const key = g.id + '|' + s.slotId + '|' + s.savedAt;
    if (st.key === key || st.loading?.key === key) return;
    if (st.failedKey === key && performance.now() < st.retryAt) return;
    // 同一进度重载、断开后重接都可能再次读取同一槽位。旧请求不得写回或取消新的读取。
    const request = { key };
    st.loading = request; st.key = null; st.data = null; st.failedKey = null;
    CM.Save.linePreview(s.slotId).then(function (pv) {
      if (st.loading !== request || CM.game !== g) return;
      const current = latest(g.mode);
      if (!visible() || (!frontier() && !connected(g)) || !current || g.id + '|' + current.slotId + '|' + current.savedAt !== key) { clearPreview(); return; }
      if (!pv) throw new Error('存档没有有效的线网预览');
      st.data = convert(pv, L, s);
      st.loading = null; st.key = key;
      if (CM.ui && CM.ui.opsApp && CM.ui.opsApp.state().root === 'gates') CM.ui.opsApp.refresh();
    }).catch(function (e) {
      if (st.loading !== request) return;
      st.loading = null; st.key = null; st.data = null; st.failedKey = key; st.retryAt = performance.now() + 10000;
      console.warn('对岸存档读不出来，不显示线网', e);
    });
  };
  // 线网、月份变化时重查口岸，其余时间两秒核对一次槽位，只在存档变更或重试时读取线网。
  const tick = function (g) {
    if (st.g !== g) { st.g = g; st.nv = -1; st.ym = -1; clearPreview(); }
    const ym = Math.floor(g.year() * 12 + 1e-6), now = performance.now();
    if (st.nv === g.netVersion && st.ym === ym && now - st.checkedAt < 2000) return;
    st.nv = g.netVersion; st.ym = ym; st.checkedAt = now;
    if (visible() && (frontier() || connected(g))) refresh(g); else clearPreview();
  };
  // 叠加层：半透明，裁到地图范围内，不接受点击
  const P0 = {};
  const draw = function (R, ctx, alpha) {
    if (st.g && st.g !== CM.game) { st.g = null; st.nv = -1; st.ym = -1; clearPreview(); }
    const g = R.game; if (!g || g !== CM.game || g.preview || !info() || alpha <= 0.02 || !g.compiled) return;
    tick(g);
    drawFrontier(g, R, ctx, alpha);
    const d = st.data; if (!d || !d.segs.length || !visible()) return;
    const W = CFG.W, H = CFG.H, lw = Math.max(1.4, R.lineWidthPx() * 0.7);
    ctx.save();
    ctx.beginPath();
    [[0, 0], [W, 0], [W, H], [0, H]].forEach(function (c, i) { const q = R.P(c[0], c[1], 0, {}); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
    ctx.closePath(); ctx.clip();
    ctx.globalAlpha = alpha * 0.45; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = lw;
    for (const s of d.segs) {
      ctx.beginPath();
      for (let i = 0; i + 1 < s.p.length; i += 2) { const q = R.P(s.p[i], s.p[i + 1], 0, P0); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
      ctx.strokeStyle = s.c; ctx.stroke();
    }
    if (R.z >= 6) {
      const r = Math.max(1.6, lw * 0.7);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(60,72,90,.9)'; ctx.lineWidth = 1;
      for (let i = 0; i + 1 < d.dots.length; i += 2) { const q = R.P(d.dots[i], d.dots[i + 1], 0, P0); ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
    ctx.restore();
  };
  CM.CityLink = {
    boundary, plan, nodes, peers, enabled, valid,
    info: info, gates: gates, connected: connected, dayIncome: dayIncome, latest: latest, modeName: modeName, switchTo: switchTo, at: at, hoverTip: hoverTip, offer: offer,
    draw: draw, clear: function () { st.g = null; st.nv = -1; st.ym = -1; clearPreview(); }, visible: visible, setVisible: setVisible, overlay: function () { return st.data; }, loading: function () { return !!st.loading; },
    // 附加费滑块的范围：跟票价滑块同一套，按当年物价放大
    feeRange: function (g) { const R = CM.fareRangeNow(g); return { min: 0, max: Math.max(R.step, R.max), step: R.step }; },
  };
})(window.CM);
