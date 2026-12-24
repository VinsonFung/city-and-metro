'use strict';
// 列车跟随模式：点击地图上行驶的列车，镜头平滑跟随它运行；底部卡片显示线路、方向、下一站、速度与所处位置
// （地下 / 地面 / 高架、跨江、停站）。进入地下区间时自动切换到地下视图。H 隐藏界面（只留一行字幕），Esc 或拖动地图退出。
(function (CM) {
  const AX = CM.Accessibility;
  const U = CM.U, h = U.h, CFG = CM.CFG;
  const ic = function (n, s) { return CM.icon(n, s); };
  const snd = function (n) { if (CM.Sound) CM.Sound.play(n); };
  let ui = null, R = null, t = null, card = null, el = null, under0 = 0, autoUnder = false, lastInfo = 0, lineId = null, routeR = -1;
  const TYPE = { underground: '地下', surface: '地面', elevated: '高架' };

  function trains() { return CM.agents ? CM.agents.trains : []; }
  // 当前位置信息
  function info() {
    const A = CM.agents, net = A.netRef, g = CM.game;
    if (!t || !t.g || !net || !g) return null;
    const rt = t.g.rt, L = t.g.legs[t.leg], n = rt.stIdx.length, C = net.C;
    const pos = A.trainPos(t, {}), p = {};
    U.posAt(rt.pts, rt.cum, pos.d, p);
    const nextIdx = rt.loop ? (L.rev ? rt.stIdx[L.k] : rt.stIdx[(L.k + 1) % n]) : (L.rev ? rt.stIdx[L.k] : rt.stIdx[L.k + 1]);
    const prevIdx = rt.loop ? (L.rev ? rt.stIdx[(L.k + 1) % n] : rt.stIdx[L.k]) : (L.rev ? rt.stIdx[L.k + 1] : rt.stIdx[L.k]);
    const term = rt.loop ? null : C.stations[L.rev ? rt.stIdx[0] : rt.stIdx[n - 1]];
    // 快车、虚拟节点可能让同一停站区间包含多段不同的轨道。
    const sd = CM.RailView.segment(C, rt, pos.d, pos.fwd ? 1 : -1);
    const type = sd?.seg.type || 'underground';
    const hh = A.heightAt(rt, p);
    const v = A.trainSpeed(t);
    const dwell = t.t >= L.T, hold = t.t < 0;
    const water = g.city.waterAt(p.x, p.y) ? g.city.riverNameAt(p.x, p.y) : null;
    const rg = g.city.regionAt(p.x, p.y);
    const pax = A.trainPassengers(t), capT = CM.Agents.trainCapacity(t);
    return {
      x: p.x, y: p.y, h: hh, pos: pos, rt: rt, line: rt.line, type: type, v: v, dwell: dwell, hold: hold, water: water,
      k: L.k, rev: !!L.rev, route: t.g.r,
      frac: hold ? 0 : dwell ? 1 : U.clamp(Math.abs(pos.d - L.d0) / Math.max(1e-6, Math.abs(L.d1 - L.d0)), 0, 1),
      next: C.stations[nextIdx], prev: C.stations[prevIdx], term: term, loopDir: rt.loop ? (t.g.dir === 0 ? '顺行' : '逆行') : null,
      toNext: Math.abs(L.d1 - pos.d) * CFG.CELL_M, region: rg ? rg.name.replace(/（.*）/, '') : '', lf: capT > 0 ? pax / capT : 0, cars: t.cars || rt.cars,
      pax: pax, cap: capT, model: t.mdl ? CM.Fleet.shortOf(t.mdl) + ' · ' + (t.cars || rt.cars) + ' 节' : null,
    };
  }
  const stn = function (s) { return /站$/.test(s.name) ? s.name : s.name + '站'; };
  // 车上人数（v2.4 玩家反馈：看不出每列车坐了多少人）：本区间的断面客流 ÷ 发车频率，百人以上取整到十位
  const paxNum = function (o) { const n = Math.round(o.pax); return U.fmtInt(n >= 100 ? Math.round(n / 10) * 10 : n); };
  const paxText = function (o) { return o.lf > 0 ? '车上约 ' + paxNum(o) + ' 人 · 定员 ' + U.fmtInt(o.cap) + ' 人（满载率 ' + U.fmtPct(o.lf, 0) + '）' : '车上乘客很少'; };
  function statusText(o) {
    if (o.hold) return '在' + stn(o.prev) + '等候发车';
    if (o.dwell) return '停靠' + stn(o.next);
    if (o.water) return (o.type === 'underground' ? '在' + o.water + '江底隧道中穿行' : '正在跨越' + o.water + (o.type === 'elevated' ? '（高架桥）' : '（桥梁）'));
    const where = o.type === 'underground' ? '地下区间' : (o.type === 'elevated' ? '高架区间' : '地面区间');
    return '驶向' + stn(o.next) + ' · ' + where + (o.region ? ' · ' + o.region : '');
  }
  // 卡片只建一次，之后每 0.25 秒只改文字与显隐（v2.3）：以前每次整张重建，悬停中的按钮被替换，
  // 指针下的元素不断更换，按钮的悬停样式与提示随之闪烁抽动，点击也可能落空
  function build() {
    const txt = function (cls) { return h('span', { class: cls }); };
    el = { num: txt('fc-num'), line: txt('fc-line'), dir: txt('fc-dir'), paused: h('span', { class: 'tag', style: { display: 'none' } }, '已暂停'), status: h('div', { class: 'fc-status' }),
      next: h('b'), speed: h('b'), type: h('b'), lf: h('b') };
    // 图标按钮保留说明与可访问名称。
    const underTip = function () { el.under.dataset.tip = autoUnder ? '自动地下视图：开（进入地下区间自动切到地下视图）' : '自动地下视图：关'; el.under.setAttribute('aria-pressed', autoUnder ? 'true' : 'false'); el.under.classList.toggle('on', autoUnder); localize(el.under); };
    el.under = h('button', { class: 'iconbtn sm fc-ib', 'aria-label': '自动地下视图', onclick: function () { autoUnder = !autoUnder; if (!autoUnder) setUnder(under0); underTip(); } }, ic('under', 16));
    el.play = h('button', { class: 'btn sm', style: { display: 'none' }, onclick: function () { ui.togglePause(); } }, ic('play', 14), '继续');
    el.pids = h('div', { class: 'fc-pids' }); el.pidsKey = null;
    card.replaceChildren(
      el.pids,
      h('div', { class: 'fc-head' }, el.num, el.line, el.dir, h('span', { class: 'grow' }), el.paused),
      el.status,
      h('div', { class: 'fc-grid' }, h('div', null, '下一站', el.next), h('div', null, '速度', el.speed), h('div', null, '线路', el.type), h('div', null, '载客', el.lf)),
      h('div', { class: 'fc-hint' }, h('span', null, (CM.Keys.hint('ui.hideUI') || '未绑定') + ' 显示界面 · Esc 退出跟随'), h('button', { class: 'btn sm fc-restore', onclick: function () { Follow.toggleUI(false); } }, '显示界面')),
      h('div', { class: 'fc-acts' },
        h('button', { class: 'btn sm primary', 'aria-label': '退出跟随', 'data-tip': '退出跟随', onclick: function () { Follow.stop(); } }, ic('close', 14), '退出'),
        h('button', { class: 'iconbtn sm fc-ib', 'aria-label': '上一列', 'data-tip': '同一线路的上一列车', onclick: function () { Follow.cycle(-1); } }, ic('arrowL', 16)),
        h('button', { class: 'iconbtn sm fc-ib', 'aria-label': '下一列', 'data-tip': '同一线路的下一列车', onclick: function () { Follow.cycle(1); } }, ic('arrowR', 16)),
        el.under, h('span', { class: 'grow' }), el.play,
        h('button', { class: 'iconbtn sm fc-ib', 'aria-label': '隐藏界面', 'data-tip': '隐藏界面', onclick: function () { Follow.toggleUI(); } }, ic('eyeOff', 16))));
    underTip();
    localize(card);
    localize(card);
  }
  const localize = function (node) { if (CM.I18n) CM.I18n.localize(node); };
  // 只在文字真的变化时写入（并翻译这一处），不触动其他节点
  const put = function (node, text) { if (node._t !== text) { node._t = text; node.textContent = text; localize(node); } };
  // 环线从刚经过的站起排，非环线按行驶方向取附近的站。只在窗口变化时重建站牌。
  function updateStops(o) {
    const C = CM.agents.netRef.C, rt = o.rt, n = rt.stIdx.length;
    if (n < 2) return;
    const total = rt.loop ? n + 1 : n;
    const limit = Math.min(9, Math.max(3, Math.floor((el.width || 480) / 57)));
    const count = Math.min(total, limit), prev = rt.loop ? 0 : o.rev ? n - 2 - o.k : o.k;
    const start = U.clamp(prev - Math.min(2, count - 3), 0, total - count);
    const col = AX.line(o.line), key = [o.route, o.rev, rt.loop ? o.k : start, count, col, CM.Settings.get('language')].join(':');
    if (el.network !== C || el.pidsKey !== key) {
      el.network = C; el.pidsKey = key;
      const stops = [];
      for (let i = start; i < start + count; i++) {
        const index = rt.loop ? (o.rev ? o.k + 1 - i + n : o.k + i) % n : (o.rev ? n - 1 - i : i);
        const k = rt.stIdx[index], station = C.stations[k];
        const lines = Array.from(CM.Metro.xferLines(C, k), id => CM.game.net.lines[id]).filter(l => l && l.id !== o.line.id);
        const tip = [station.name].concat(lines.map(l => l.name)).join(' · ');
        const badges = lines.slice(0, 3).map(l => {
          const color = AX.line(l);
          return h('em', { style: { background: color, color: AX.ink(color) } }, CM.Metro.lineBadge(l));
        });
        stops.push(h('div', {class: 'fp-st', 'data-tip': tip, style: {left: (i - start) / (count - 1) * 100 + '%'}},
          h('i', {class: 'fp-dot'}), h('span', {class: 'fp-name'}, station.name),
          badges.length ? h('span', {class: 'fp-x'}, badges) : null));
      }
      el.stops = stops;
      el.train = h('i', { class: 'fp-train', style: { background: col } });
      const track = 'fp-track' + (start ? ' more-l' : '') + (start + count < total ? ' more-r' : '');
      el.pids.replaceChildren(h('div', { class: track }, h('i', {class:'fp-bar',style:{background:col}}), stops, el.train));
      el.pids.style.setProperty('--fp-col', col);
      localize(el.pids);
    }
    el.stops.forEach((stop, j) => {
      const i = start + j;
      stop.classList.toggle('passed', i < prev || (i === prev && !o.hold));
      stop.classList.toggle('here', (o.hold && i === prev) || (o.dwell && i === prev + 1));
      stop.classList.toggle('next', !o.dwell && i === prev + 1);
    });
    el.train.style.left = ((prev + o.frac - start) / (count - 1) * 100).toFixed(2) + '%';
  }
  function render(o) {
    if (!card) return;
    if (!el) build();
    updateStops(o);
    const g = CM.game, paused = !g || g.speed === 0, L = o.line, col = AX.line(L);
    put(el.num, CM.Metro.lineBadge(L));
    if (el.num._c !== col) { el.num._c = col; el.num.style.background = col; el.num.style.color = AX.ink(col); }
    put(el.line, o.rt.label || L.name);
    put(el.dir, o.term ? '开往 ' + o.term.name : '环线 · ' + o.loopDir);
    put(el.status, statusText(o));
    put(el.next, o.dwell ? '本站' : U.fmtNum(o.toNext / 1000, 2) + ' km');
    put(el.speed, Math.round(o.v * 3.6) + ' km/h');
    put(el.type, TYPE[o.type] || '');
    put(el.lf, o.lf > 0 ? paxNum(o) + ' 人（' + U.fmtPct(o.lf, 0) + '）' : '—');
    if (el.lf.dataset.tip !== paxText(o)) el.lf.dataset.tip = paxText(o);
    // 显隐用 display（按钮与标签的样式会覆盖 hidden 属性）
    const disp = paused ? '' : 'none';
    if (el.paused.style.display !== disp) { el.paused.style.display = disp; el.play.style.display = disp; }
    if (!ui.layoutObserver) ui.queueLayout();
  }
  function setUnder(v) { if (R.cam.tu !== v) { R.setUnder(v === 1); if (ui) ui.renderToolbar(); } }

  const Follow = {
    used: false,
    init: function (u) { ui = u; R = u.R; },
    active: function () { return !!t; },
    layout: function (width, centerY) {
      if (!el) return;
      el.width = width;
      el.offsetY = R.h / 2 - centerY;
    },
    // 用本帧车厢投影找上沿。接近水平时对相邻车厢加权，避免转弯时指针突然从车头跳到车尾。
    drawPointer: function (ctx) {
      if (!t || t.drawn !== R.frame || !t.pickPath || !t._look || CM.Settings.get('immersive')) return;
      const path = t.pickPath, form = CM.Agents.formOf(t);
      const roof = R.p3 ? (form.floor + form.h + 1) * R.z / CFG.CELL_M : 0;
      const gap = 5 + Math.max(4, roof);
      let top = Infinity;
      for (let i = 1; i < path.length; i += 2) top = Math.min(top, path[i]);
      const anchor = Math.max(top, Math.min(86, R.h * 0.2) + gap);
      let sum = 0, weight = 0;
      for (let i = 0; i < path.length; i += 2) {
        const w = Math.exp(-Math.abs(path[i + 1] - anchor) / 7);
        sum += path[i] * w;
        weight += w;
      }
      if (!weight) return;
      ctx.save();
      ctx.translate(sum / weight, anchor - gap);
      ctx.globalAlpha = 0.92 * t.alpha;
      ctx.beginPath();
      ctx.moveTo(-5, -8);
      ctx.lineTo(5, -8);
      ctx.quadraticCurveTo(7, -8, 5.6, -6.2);
      ctx.lineTo(1.2, -0.6);
      ctx.quadraticCurveTo(0, 0.9, -1.2, -0.6);
      ctx.lineTo(-5.6, -6.2);
      ctx.quadraticCurveTo(-7, -8, -5, -8);
      ctx.closePath();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#fff';
      ctx.fillStyle = t._look.color;
      ctx.shadowColor = 'rgba(8,23,42,0.55)';
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 1;
      ctx.stroke();
      ctx.shadowColor = 'transparent';
      ctx.fill();
      ctx.restore();
    },
    // 屏幕坐标处的列车（只认本帧画出的）
    pick: function (sx, sy) {
      if (!R) return null;
      let best = null, bd = 13;
      for (const tr of trains()) {
        if (tr.dying || !tr.g || tr.drawn == null || R.frame - tr.drawn > 1 || tr.alpha < 0.3) continue;
        let d = Math.hypot(tr.sx - sx, tr.sy - sy);
        const p = tr.pickPath;
        if (p) for (let i = 0; i + 3 < p.length; i += 2) d = Math.min(d, U.distToSeg(sx, sy, p[i], p[i + 1], p[i + 2], p[i + 3]));
        if (d < bd) { bd = d; best = tr; }
      }
      return best;
    },
    describe: function (tr) {
      const old = t; t = tr; const o = info(); t = old;
      return o ? { title: (o.rt.label || o.line.name) + ' 列车', lines: [(o.term ? '开往 ' + o.term.name : '环线') + ' · ' + statusText(o), paxText(o)].concat(o.model ? ['车型 ' + o.model] : [], ['点击跟随这列车']) } : null;
    },
    start: function (tr) {
      if (!tr || !ui) return;
      const was = !!t;
      t = tr; lineId = tr.g.rt.lineId; routeR = tr.g.r;
      Follow.used = true;
      if (CM.game && CM.game.tutorial) CM.game.tutorial.followed = true;
      if (!was) { under0 = R.cam.tu; autoUnder = true; }
      R.cam.fly = null; R.cam.anchor = null;
      if (!was && R.cam.tz < 30) { R.cam.tz = 32; R.cam.anchor = null; }
      R.follow = tr;
      if (!card) { card = h('div', { id: 'followCard', class: 'hud glass' }); el = null; document.getElementById('app').appendChild(card); }
      if (!was) { ui.layoutObserver?.observe(card); ui.queueLayout(); }
      document.body.classList.add('following');
      if (!was) ui.closePanel(true);
      if (ui.tools && ui.tools.tool !== 'select') ui.tools.setTool('select');
      if (!was) snd('swoosh');
      lastInfo = 0;
      Follow.tick(0);
    },
    // quiet：换地图、返回菜单等场合，不恢复视图、不提示
    stop: function (quiet) {
      if (!t && !card) return;
      t = null; if (R) { R.follow = null; R.railFocus = null; }
      if (card) { ui.layoutObserver?.unobserve(card); card.remove(); card = null; el = null; ui.queueLayout(); }
      document.body.classList.remove('following');
      if (!quiet && R) { if (autoUnder) setUnder(under0); snd('soft'); }
    },
    toggleUI: function (on) {
      if (ui) ui.toggleImmersive(on);
    },
    cycle: function (dir) {
      if (!t) return;
      const list = trains().filter(function (tr) { return !tr.dying && tr.g && tr.g.rt.lineId === lineId; }).sort(function (a, b) { return a.id - b.id; });
      if (list.length < 2) { ui.toast('这条线路目前只有这一列车在运行', 'info'); return; }
      const k = list.indexOf(t);
      Follow.start(list[(k + dir + list.length) % list.length]);
    },
    tick: function (dt) {
      if (!t) return;
      if (!CM.game) { Follow.stop(true); return; }
      // 列车下线（线路调整或减少班次）：换同一线路的另一列，没有则退出
      if (t.dying || !t.g) {
        const alt = trains().find(function (tr) { return !tr.dying && tr.g && tr.g.rt.lineId === lineId && tr.g.r === routeR; }) || trains().find(function (tr) { return !tr.dying && tr.g && tr.g.rt.lineId === lineId; });
        if (alt) { Follow.start(alt); return; }
        Follow.stop(); ui.toast('这列车已结束运营（夜间停运或线路调整），已退出跟随', 'info'); return;
      }
      const o = info(); if (!o) return;
      const c = R.cam;
      const focus = R.railFocus = CM.RailView.focus(CM.agents, t, o.pos, R);
      c.fly = null; c.anchor = null;
      const shift = R.screenToWorldDelta(0, el?.offsetY || 0);
      const dx = focus.x + shift.x - c.cx, dy = focus.y + shift.y - c.cy;
      const lag = Math.min(30, R.w * 0.05, R.h * 0.07) / c.zoom;
      const k = dt > 0 ? Math.max(1 - Math.exp(-dt * 7), 1 - lag / Math.max(1e-6, Math.hypot(dx, dy))) : 1;
      c.cx += dx * k; c.cy += dy * k;
      if (autoUnder) setUnder(focus.h < (c.tu ? -0.005 : -0.018) ? 1 : 0);
      const now = performance.now();
      if (!lastInfo || now - lastInfo > 250) { lastInfo = now; render(o); }
    },
  };
  CM.Follow = Follow;
})(window.CM);
