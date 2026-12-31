'use strict';
// 手绘简图与图文分页（v2.3）：新手教程的任务简报、经营挑战的财政小课。
// 简图用带固定抖动的双线条模拟手绘（同一张图每次画出来都一样），颜色取主题变量，浅色 / 深色都可读。
(function (CM) {
  const U = CM.U, h = U.h, ic = function (n, s) { return CM.icon(n, s); };
  // ---------------- 手绘笔触 ----------------
  function pen(seed) {
    let s = 0; for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0;
    const rnd = function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
    const f = function (v) { return (Math.round(v * 10) / 10).toString(); };
    const P = {
      // 线段：两遍略有偏差的笔画，中点轻微弯曲
      line: function (x1, y1, x2, y2, cls, j) {
        j = j == null ? 1.6 : j; let d = '';
        for (let k = 0; k < 2; k++) {
          const mx = (x1 + x2) / 2 + rnd() * j * 2, my = (y1 + y2) / 2 + rnd() * j * 2;
          d += 'M' + f(x1 + rnd() * j) + ' ' + f(y1 + rnd() * j) + 'Q' + f(mx) + ' ' + f(my) + ' ' + f(x2 + rnd() * j) + ' ' + f(y2 + rnd() * j);
        }
        return '<path class="' + (cls || 'sk-ink') + '" d="' + d + '"/>';
      },
      // 折线（可闭合），fill 为填充类名
      poly: function (pts, cls, fill, close) {
        let out = '';
        if (fill) out += '<path class="' + fill + '" d="M' + pts.map(function (p) { return f(p[0] + rnd()) + ' ' + f(p[1] + rnd()); }).join('L') + 'Z"/>';
        for (let i = 0; i + 1 < pts.length; i++) out += P.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], cls);
        if (close) out += P.line(pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1], cls);
        return out;
      },
      rect: function (x, y, w, hh, cls, fill) { return P.poly([[x, y], [x + w, y], [x + w, y + hh], [x, y + hh]], cls, fill, true); },
      circle: function (cx, cy, r, cls, fill) {
        let out = '';
        for (let k = 0; k < 2; k++) {
          const n = 14, pts = [];
          for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2 + k * 0.3, rr = r * (1 + rnd() * 0.08); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
          out += '<path class="' + (k === 0 && fill ? fill + ' ' : '') + (cls || 'sk-ink') + '" d="M' + pts.map(function (p) { return f(p[0]) + ' ' + f(p[1]); }).join('L') + '"/>';
        }
        return out;
      },
      // 波浪带（河流）：上下两条手绘曲线之间填色
      river: function (y, w, hw) {
        const top = [], bot = [];
        for (let x = -10; x <= w + 10; x += 20) { top.push([x, y - hw + Math.sin(x / 40) * 5 + rnd() * 2]); bot.push([x, y + hw + Math.sin(x / 40 + 0.6) * 5 + rnd() * 2]); }
        const d = 'M' + top.map(function (p) { return f(p[0]) + ' ' + f(p[1]); }).join('L') + 'L' + bot.reverse().map(function (p) { return f(p[0]) + ' ' + f(p[1]); }).join('L') + 'Z';
        let out = '<path class="sk-water" d="' + d + '"/>';
        for (let x = 30; x < w; x += 70) out += '<path class="sk-wave" d="M' + f(x) + ' ' + f(y + rnd() * 4) + 'q8 -5 16 0t16 0"/>';
        return out;
      },
      text: function (x, y, t, cls, anchor) { return '<text class="' + (cls || 'sk-t') + '" x="' + f(x) + '" y="' + f(y) + '" text-anchor="' + (anchor || 'middle') + '">' + U.esc(t) + '</text>'; },
      // 用图中的预留区域换行，切换语言后同一标签仍留在画框内。
      caption: function (x, y, w, hh, text, cls) {
        const value = U.esc(text);
        return '<foreignObject x="' + x + '" y="' + y + '" width="' + w + '" height="' + hh + '"><div xmlns="http://www.w3.org/1999/xhtml" class="sk-caption' + (cls ? ' ' + cls : '') + '" title="' + value + '">' + value + '</div></foreignObject>';
      },
      house: function (x, y, s) { s = s || 1; return P.poly([[x, y], [x + 8 * s, y - 8 * s], [x + 16 * s, y], [x + 16 * s, y + 12 * s], [x, y + 12 * s]], 'sk-ink', 'sk-home', true); },
      tower: function (x, y, w, hh) { let out = P.rect(x, y - hh, w, hh, 'sk-ink', 'sk-work'); for (let yy = y - hh + 6; yy < y - 4; yy += 8) out += P.line(x + 3, yy, x + w - 3, yy, 'sk-thin', 0.6); return out; },
      coin: function (x, y, r) { return P.circle(x, y, r || 8, 'sk-ink', 'sk-gold') + P.text(x, y + 4, '¤', 'sk-t sk-small'); },
      arrow: function (x1, y1, x2, y2, cls) {
        const a = Math.atan2(y2 - y1, x2 - x1), l = 8;
        return P.line(x1, y1, x2, y2, cls || 'sk-ink') + P.line(x2, y2, x2 - Math.cos(a - 0.5) * l, y2 - Math.sin(a - 0.5) * l, cls || 'sk-ink', 0.6) + P.line(x2, y2, x2 - Math.cos(a + 0.5) * l, y2 - Math.sin(a + 0.5) * l, cls || 'sk-ink', 0.6);
      },
      train: function (x, y, w) { w = w || 46; return P.rect(x, y, w, 14, 'sk-ink', 'sk-metro-f') + P.circle(x + 9, y + 16, 3, 'sk-ink') + P.circle(x + w - 9, y + 16, 3, 'sk-ink') + P.rect(x + 5, y + 3, 8, 6, 'sk-thin') + P.rect(x + w - 13, y + 3, 8, 6, 'sk-thin'); },
    };
    return P;
  }
  const wrap = function (name, body) { return '<svg class="sk sk-illustration" viewBox="0 0 320 180"' + (name ? ' role="img" aria-label="' + U.esc(name) + '"' : ' aria-hidden="true"') + '>' + body + '</svg>'; };

  // ---------------- 简图 ----------------
  const D = {
    // 教程任务：江北老城的就业中心与江南的居住区，只能挤过一座大桥
    mission: function (o) {
      const P = pen('mission'); o = o || {};
      let s = P.river(92, 320, 14);
      for (let i = 0; i < 4; i++) s += P.tower(28 + i * 22, 66, 16, 26 + (i % 2) * 14);
      s += P.text(70, 20, '老城 · 就业中心', 'sk-t sk-b');
      for (let i = 0; i < 4; i++) s += P.house(190 + i * 26, 128 + (i % 2) * 8, 1);
      s += P.text(240, 172, '南岸 · 居住区', 'sk-t sk-b');
      s += P.rect(232, 74, 14, 36, 'sk-ink', 'sk-road') + P.text(252, 92, '跨河大桥', 'sk-t sk-small', 'start');
      for (let i = 0; i < 3; i++) s += P.rect(235, 80 + i * 9, 8, 5, 'sk-thin', 'sk-car');
      s += '<path class="sk-metro" d="M206 126 C 190 104, 150 96, 112 60"/>';
      s += P.circle(206, 126, 6, 'sk-ink', 'sk-st') + P.circle(160, 92, 6, 'sk-ink', 'sk-st') + P.circle(112, 60, 6, 'sk-ink', 'sk-st');
      s += P.text(150, 120, '你的第一条地铁', 'sk-t sk-accent');
      if (o.clock) s += P.circle(276, 34, 13, 'sk-ink', 'sk-paper') + P.line(276, 34, 276, 26, 'sk-ink', 0.4) + P.line(276, 34, 283, 37, 'sk-ink', 0.4) + P.text(276, 62, o.clock, 'sk-t sk-small');
      return wrap('任务简图', s);
    },
    moneyIn: function () {
      const P = pen('in');
      let s = P.rect(130, 66, 60, 56, 'sk-ink', 'sk-paper') + P.caption(132, 68, 56, 52, '地铁资金', 'sk-b');
      s += P.rect(20, 18, 54, 36, 'sk-ink', 'sk-work') + P.poly([[14, 18], [47, 4], [80, 18]], 'sk-ink') + P.text(47, 70, '政府拨款', 'sk-t sk-small') + P.text(47, 82, '每月一次', 'sk-t sk-small sk-muted');
      s += P.rect(20, 118, 12, 30, 'sk-ink', 'sk-paper') + P.rect(40, 118, 12, 30, 'sk-ink', 'sk-paper') + P.line(32, 132, 40, 128, 'sk-ink') + P.text(47, 168, '票款 · 每天', 'sk-t sk-small');
      s += P.poly([[262, 22], [286, 22], [282, 42], [266, 42]], 'sk-ink', 'sk-gold', true) + P.line(274, 42, 274, 54, 'sk-ink') + P.line(264, 56, 284, 56, 'sk-ink') + P.text(274, 78, '任务奖励', 'sk-t sk-small');
      s += P.arrow(80, 44, 128, 76) + P.arrow(58, 134, 128, 108) + P.arrow(264, 64, 194, 82);
      s += P.coin(104, 54, 7) + P.coin(96, 122, 7) + P.coin(230, 66, 7);
      // 车站商业与政府合同
      s += P.rect(250, 122, 24, 30, 'sk-ink', 'sk-work') + P.rect(280, 132, 20, 20, 'sk-ink', 'sk-paper') + P.line(284, 138, 296, 138, 'sk-thin') + P.line(284, 144, 296, 144, 'sk-thin') + P.caption(228, 154, 90, 24, '商业 · 合同');
      s += P.arrow(246, 128, 194, 108);
      return wrap('钱从哪里来', s);
    },
    fleetCost: function () {
      const P = pen('fleetCost');
      let s = P.train(26, 46, 96) + P.line(16, 70, 136, 70, 'sk-ink') + P.text(76, 34, '整列购买', 'sk-t sk-b') + P.caption(9, 76, 134, 24, '计入建设支出', 'sk-muted');
      s += P.arrow(138, 58, 176, 58) + P.coin(158, 44, 7);
      s += P.rect(182, 30, 118, 62, 'sk-ink', 'sk-paper') + P.text(241, 52, '运营费', 'sk-t sk-b') + P.text(241, 70, '车厢公里 × 车型系数', 'sk-t sk-small') + P.text(241, 84, '超龄 ×1.25', 'sk-t sk-small sk-muted');
      s += P.rect(38, 112, 76, 40, 'sk-ink', 'sk-gold') + P.caption(40, 113, 72, 38, '残值出售', 'sk-b');
      s += P.rect(182, 112, 118, 40, 'sk-ink', 'sk-work') + P.caption(184, 113, 114, 38, '调往其他线路', 'sk-b');
      s += P.text(160, 172, '车多发车密，但钱也花得多', 'sk-t sk-small sk-accent');
      return wrap('列车也是一笔账', s);
    },
    tod: function () {
      const P = pen('tod');
      let s = P.line(20, 148, 300, 148, 'sk-ink');
      const stage = function (x, label, hh, cls) { return P.rect(x, 148 - hh, 62, hh, 'sk-ink', cls) + P.text(x + 31, 168, label, 'sk-t sk-small'); };
      s += stage(26, '广告便利店', 22, 'sk-paper') + stage(128, '站内商业街', 48, 'sk-work') + stage(230, '站城一体', 92, 'sk-gold');
      s += P.arrow(92, 118, 124, 108, 'sk-thin') + P.arrow(194, 96, 226, 76, 'sk-thin');
      s += P.coin(57, 112, 7) + P.coin(159, 86, 7) + P.coin(261, 42, 7);
      s += P.text(26, 34, '客流够大才赚钱', 'sk-t sk-b sk-accent', 'start') + P.text(26, 52, '太少会亏：有维护成本', 'sk-t sk-small sk-muted', 'start');
      return wrap('车站商业', s);
    },
    contract: function () {
      const P = pen('contract');
      const step = function (x, y, t, sub, cls) { return P.rect(x, y, 84, 44, 'sk-ink', cls || 'sk-paper') + P.caption(x + 3, y + 1, 78, 22, t, 'sk-b') + P.caption(x + 3, y + 22, 78, 22, sub, 'sk-muted'); };
      let s = step(10, 20, '投标', '三档报价') + P.arrow(96, 42, 116, 42) + step(118, 20, '中标建设', '自己出资', 'sk-work') + P.arrow(204, 42, 224, 42) + step(226, 20, '按期开通', '补助＋退保证金', 'sk-gold');
      s += P.arrow(268, 66, 268, 90) + step(226, 92, '运营考核', '可用性付费', 'sk-home') + P.arrow(224, 114, 204, 114) + step(118, 92, '期满移交', '信誉上升');
      s += P.circle(52, 114, 22, 'sk-ink', 'sk-bad') + P.text(52, 118, '违约', 'sk-t sk-b sk-small sk-white') + P.line(118, 114, 78, 114, 'sk-thin');
      s += P.text(160, 164, '违约：扣保证金、拨款打折、信誉下降', 'sk-t sk-small');
      return wrap('政府合同', s);
    },
    grant: function () {
      const P = pen('grant');
      const box = function (x, label, sub, cls) { return P.rect(x, 58, 62, 46, 'sk-ink', cls || 'sk-paper') + P.caption(x + 2, 59, 58, 22, label, 'sk-b sk-compact') + P.caption(x + 2, 81, 58, 22, sub, 'sk-muted'); };
      let s = box(6, '基础额度', '城市与年代') + P.text(74, 86, '×', 'sk-t sk-b') + box(82, '财力', '城市经济') + P.text(150, 86, '×', 'sk-t sk-b') + box(158, '满意度', '乘客评价', 'sk-home') + P.text(226, 86, '×', 'sk-t sk-b') + box(234, '信誉', '政府合同');
      s += P.text(160, 30, '每月拨款 =', 'sk-t sk-b sk-accent');
      s += P.circle(189, 140, 14, 'sk-ink', 'sk-gold') + P.line(182, 137, 184, 137, 'sk-ink', 0.3) + P.line(194, 137, 196, 137, 'sk-ink', 0.3) + '<path class="sk-ink" d="M182 144 Q189 150 196 144"/>';
      s += P.caption(207, 125, 108, 34, '满意度越高拨款越多');
      return wrap('拨款怎么算', s);
    },
    moneyOut: function () {
      const P = pen('out');
      let s = P.line(40, 150, 40, 30, 'sk-ink') + P.line(40, 30, 120, 30, 'sk-ink') + P.line(110, 30, 110, 60, 'sk-thin') + P.rect(98, 60, 24, 16, 'sk-ink', 'sk-gold') + P.line(26, 150, 70, 150, 'sk-ink');
      s += P.text(80, 172, '建设：确认时一次付清', 'sk-t sk-small');
      s += P.train(190, 92, 70) + P.line(180, 116, 300, 116, 'sk-ink') + P.rect(206, 40, 40, 30, 'sk-ink', 'sk-paper') + P.text(226, 60, 'M', 'sk-t sk-b');
      s += P.text(240, 140, '运营：每天都要花', 'sk-t sk-small') + P.text(240, 156, '线越长、站越多越贵', 'sk-t sk-small sk-muted');
      s += P.coin(150, 60, 7) + P.coin(162, 74, 7) + P.arrow(150, 84, 150, 120, 'sk-thin');
      return wrap('钱花在哪里', s);
    },
    fare: function () {
      const P = pen('fare');
      let s = P.poly([[150, 140], [160, 120], [170, 140]], 'sk-ink', 'sk-paper', true) + P.line(50, 112, 270, 128, 'sk-ink');
      s += P.coin(70, 98, 10) + P.coin(92, 96, 10) + P.text(80, 74, '票价高：每人付得多', 'sk-t sk-small');
      for (let i = 0; i < 5; i++) s += P.circle(214 + (i % 3) * 16, 110 - Math.floor(i / 3) * 16, 6, 'sk-ink', 'sk-home');
      s += P.text(238, 74, '乘客变少', 'sk-t sk-small');
      s += P.text(160, 168, '收入 = 乘客 × 票价，两头要平衡', 'sk-t sk-b sk-accent');
      return wrap('票价的取舍', s);
    },
    econ: function () {
      const P = pen('econ');
      const hs = [40, 54, 66, 48, 58, 74, 86];
      let s = P.line(30, 140, 300, 140, 'sk-ink') + P.line(30, 140, 30, 30, 'sk-ink');
      hs.forEach(function (v, i) { s += P.rect(44 + i * 34, 140 - v, 20, v, 'sk-ink', i === 3 ? 'sk-bad' : 'sk-work'); });
      s += P.text(155, 78, '危机', 'sk-t sk-small sk-bad-t') + P.arrow(168, 66, 156, 86, 'sk-thin');
      s += P.text(165, 166, 'GDP 好的年份，财力系数高，拨款多', 'sk-t sk-small');
      s += P.text(60, 26, '城市经济', 'sk-t sk-b', 'start');
      return wrap('城市经济', s);
    },
    bonds: function () {
      const P = pen('bonds');
      let s = P.rect(16, 50, 70, 56, 'sk-ink', 'sk-paper') + P.poly([[10, 50], [51, 28], [92, 50]], 'sk-ink') + P.caption(18, 52, 66, 52, '发行债券', 'sk-b');
      s += P.arrow(92, 78, 140, 78) + P.coin(116, 66, 7);
      s += P.rect(146, 50, 74, 56, 'sk-ink', 'sk-gold') + P.caption(149, 54, 68, 22, '建设专项', 'sk-b sk-compact') + P.caption(149, 76, 68, 24, '只能修地铁');
      s += P.rect(176, 104, 14, 12, 'sk-ink', 'sk-paper') + '<path class="sk-ink" d="M179 104 v-5 a4 4 0 0 1 8 0 v5"/>';
      for (let i = 0; i < 4; i++) s += P.rect(236 + (i % 2) * 34, 40 + Math.floor(i / 2) * 40, 28, 30, 'sk-thin', 'sk-paper') + P.text(250 + (i % 2) * 34, 60 + Math.floor(i / 2) * 40, '%', 'sk-t sk-small');
      s += P.text(268, 134, '每年付息', 'sk-t sk-small') + P.text(160, 160, '3 或 6 年到期还本，利率发行时锁定', 'sk-t sk-small sk-muted');
      return wrap('债券融资', s);
    },
    overdue: function () {
      const P = pen('overdue');
      let s = P.poly([[60, 30], [100, 100], [20, 100]], 'sk-ink', 'sk-gold', true) + P.text(60, 88, '!', 'sk-t sk-big');
      s += P.caption(7, 108, 106, 22, '还不上 → 逾期') + P.caption(7, 131, 106, 22, '每月加收费用', 'sk-muted');
      s += P.arrow(110, 70, 150, 70);
      s += P.circle(190, 70, 26, 'sk-ink', 'sk-bad') + P.text(190, 75, '✕', 'sk-t sk-b sk-white');
      s += P.caption(117, 108, 113, 22, '先停城投债') + P.caption(117, 131, 113, 22, '满 6 个月停全部', 'sk-muted');
      s += P.arrow(226, 70, 254, 70) + P.coin(282, 70, 12) + P.caption(234, 108, 84, 22, '有钱自动还清');
      return wrap('还不上会怎样', s);
    },
    howto: function () {
      const P = pen('howto');
      let s = P.rect(20, 20, 280, 34, 'sk-ink', 'sk-paper') + P.rect(120, 26, 64, 22, 'sk-ink', 'sk-gold') + P.text(152, 41, '资金', 'sk-t sk-b');
      s += P.arrow(152, 56, 152, 82);
      s += P.rect(60, 84, 200, 80, 'sk-ink', 'sk-paper');
      ['概览', '经济', '财政', '融资'].forEach(function (t, i) { s += P.rect(66 + i * 48, 90, 44, 18, 'sk-thin', i === 3 ? 'sk-home' : null) + P.text(88 + i * 48, 103, t, 'sk-t sk-small'); });
      s += P.text(160, 136, '票价在「财政」页，发债在「融资」页', 'sk-t sk-small');
      return wrap('怎么操作', s);
    },
  };
  CM.Sketch = { draw: function (name, o) { return D[name] ? D[name](o) : ''; } };

  // ---------------- 乘客动态的随手涂鸦（v2.3 乘客之声） ----------------
  // 按话题画一张简笔配图，seed 固定笔触（同一条动态每次一样），o 为站名、距离等文字
  const n1 = function (v) { return (Math.round(v * 10) / 10).toString(); };
  const man = function (P, x, y, mood, bag) {   // 简笔小人，脚在 y；mood：sad / happy
    let s = P.circle(x, y - 27, 6, 'sk-ink', 'sk-paper') + P.line(x, y - 21, x, y - 9, 'sk-ink', 0.6) + P.line(x, y - 9, x - 5, y, 'sk-ink', 0.6) + P.line(x, y - 9, x + 5, y, 'sk-ink', 0.6) + P.line(x - 7, y - 18, x + 7, y - 15, 'sk-ink', 0.6);
    if (mood) s += '<path class="sk-ink" d="M' + n1(x - 3) + ' ' + n1(y - 24.5) + (mood === 'happy' ? ' q3 3 6 0' : ' q3 -2.5 6 0') + '"/>';
    if (bag) s += P.rect(x + 7, y - 13, 8, 10, 'sk-thin', 'sk-gold');
    return s;
  };
  const sign = function (P, x, y) { return P.line(x, y, x, y - 34, 'sk-ink') + P.circle(x, y - 42, 10, 'sk-ink', 'sk-metro-f') + P.text(x, y - 38, 'M', 'sk-t sk-b sk-white'); };
  const car = function (P, x, y, w) { w = w || 34; return P.rect(x, y, w, 12, 'sk-ink', 'sk-car') + P.rect(x + 6, y - 7, w - 14, 7, 'sk-thin') + P.circle(x + 8, y + 13, 3, 'sk-ink') + P.circle(x + w - 8, y + 13, 3, 'sk-ink'); };
  const sparkle = function (P, x, y, r) { return P.line(x - r, y, x + r, y, 'sk-ink', 0.4) + P.line(x, y - r, x, y + r, 'sk-ink', 0.4); };
  const DOODLE = {
    crowd: function (P, o) {
      let s = P.rect(30, 34, 260, 92, 'sk-ink', 'sk-paper') + P.rect(30, 110, 260, 8, 'sk-thin', 'sk-metro-f') + P.circle(70, 132, 6, 'sk-ink') + P.circle(250, 132, 6, 'sk-ink');
      for (let i = 0; i < 20; i++) { const x = 48 + (i % 10) * 25 + (i >= 10 ? 12 : 0), y = i < 10 ? 66 : 90; s += P.circle(x, y, 9, 'sk-ink', 'sk-home') + P.line(x - 10, y + 16, x + 10, y + 16, 'sk-thin', 0.5); }
      s += P.text(272, 26, '!!', 'sk-t sk-b sk-bad-t') + '<path class="sk-thin" d="M286 50 q3 5 0 8 q-3 -3 0 -8"/>';
      return s + P.caption(8, 148, 304, 28, (o.s ? o.s + ' · ' : '') + '早高峰 8:15');
    },
    xfer: function (P, o) {
      let s = P.circle(48, 70, 20, 'sk-ink', 'sk-metro-f') + P.text(48, 75, 'M', 'sk-t sk-b sk-white') + P.circle(272, 70, 20, 'sk-ink', 'sk-metro-f') + P.text(272, 75, 'M', 'sk-t sk-b sk-white');
      s += '<path class="sk-ink" stroke-dasharray="3 6" d="M68 80 C 110 150, 140 10, 178 92 S 236 132, 252 82"/>';
      s += man(P, 160, 152, 'sad', true) + P.text(160, 34, (o.m || '400') + ' m', 'sk-t sk-b sk-accent');
      return s + P.caption(6, 98, 108, 34, o.s || '') + P.caption(206, 98, 108, 34, o.t || '');
    },
    level: function (P) {
      let s = '', x = 70, y = 40; const pts = [[40, 40]];
      for (let i = 0; i < 6; i++) { pts.push([x, y]); y += 18; pts.push([x, y]); x += 30; }
      s += P.poly(pts.concat([[300, y]]), 'sk-ink');
      s += P.text(22, 60, 'B1', 'sk-t sk-small') + P.text(22, 100, 'B2', 'sk-t sk-small') + P.text(22, 140, 'B3', 'sk-t sk-small');
      return s + man(P, 56, 40, 'sad', true) + P.arrow(150, 40, 220, 80, 'sk-thin') + P.text(250, 40, '还要走多久…', 'sk-t sk-small');
    },
    cover: function (P) {
      let s = '';
      for (let i = 0; i < 4; i++) s += P.house(18 + (i % 2) * 28, 92 + Math.floor(i / 2) * 24 - (i % 2) * 6, 1.2);
      s += '<path class="sk-thin" stroke-dasharray="2 7" d="M86 140 Q 160 120, 270 140"/>' + sign(P, 280, 140);
      s += P.circle(176, 62, 16, 'sk-ink', 'sk-paper') + P.line(176, 62, 176, 51, 'sk-ink', 0.3) + P.line(176, 62, 185, 66, 'sk-ink', 0.3) + P.text(176, 100, '步行 20+ 分钟', 'sk-t sk-small');
      return s + man(P, 98, 136, 'sad');
    },
    newst: function (P, o) {
      let s = P.rect(96, 70, 110, 64, 'sk-ink', 'sk-paper') + P.poly([[88, 70], [151, 46], [214, 70]], 'sk-ink', 'sk-metro-f', true) + P.rect(134, 96, 34, 38, 'sk-thin', 'sk-work') + P.text(151, 64, 'M', 'sk-t sk-b sk-white');
      s += sparkle(P, 70, 50, 7) + sparkle(P, 236, 40, 9) + sparkle(P, 226, 92, 5) + sparkle(P, 60, 110, 5);
      return s + man(P, 252, 150, 'happy') + P.caption(8, 152, 304, 26, (o.s ? o.s + '站 · ' : '') + '开通啦', 'sk-b sk-accent');
    },
    road: function (P, o) {
      let s = P.rect(0, 112, 320, 34, 'sk-thin', 'sk-road');
      for (let i = 0; i < 7; i++) s += car(P, 6 + i * 44, 120, 34);
      s += P.text(60, 92, '#!@', 'sk-t sk-b sk-bad-t') + P.circle(250, 54, 34, 'sk-thin', 'sk-paper') + P.circle(210, 98, 5, 'sk-thin', 'sk-paper') + P.circle(200, 108, 3, 'sk-thin') + P.train(222, 46, 56);
      return s + P.caption(8, 16, 204, 26, o.r || '');
    },
    roadok: function (P) {
      let s = P.rect(0, 128, 320, 30, 'sk-thin', 'sk-road') + car(P, 60, 136, 34) + car(P, 210, 136, 34);
      s += P.line(0, 82, 320, 82, 'sk-ink') + P.line(70, 82, 70, 126, 'sk-thin') + P.line(250, 82, 250, 126, 'sk-thin') + P.train(120, 62, 84);
      return s + P.circle(280, 32, 13, 'sk-ink', 'sk-gold') + P.line(100, 70, 86, 70, 'sk-thin', 0.4) + P.line(100, 76, 80, 76, 'sk-thin', 0.4);
    },
    fac: function (P, o) {
      let s = P.rect(30, 52, 92, 92, 'sk-ink', 'sk-work') + P.rect(64, 110, 24, 34, 'sk-thin', 'sk-paper');
      s += P.rect(66, 62, 20, 20, 'sk-thin', 'sk-paper') + P.text(76, 77, '?', 'sk-t sk-b');
      s += '<path class="sk-thin" stroke-dasharray="2 7" d="M128 140 Q 200 110, 262 140"/>' + sign(P, 272, 140) + P.text(196, 80, '???', 'sk-t sk-b sk-muted');
      return s + P.caption(8, 149, 304, 28, o.x || '');
    },
    fare: function (P, o) {
      let s = '';
      for (let i = 0; i < 5; i++) s += P.coin(80 + (i % 2) * 3, 140 - i * 16, 13);
      s += P.rect(150, 70, 90, 50, 'sk-ink', 'sk-paper') + P.line(170, 70, 170, 120, 'sk-thin') + P.caption(172, 73, 66, 44, o.f || '', 'sk-b');
      return s + man(P, 274, 150, 'sad');
    },
    line: function (P, o) {
      let s = P.line(10, 120, 310, 120, 'sk-ink') + P.train(110, 96, 110);
      for (let i = 0; i < 3; i++) s += P.line(40 + i * 8, 100 + i * 7, 96, 100 + i * 7, 'sk-thin', 0.4);
      s += '<path class="sk-ink sk-heart" d="M160 64 c -16 -14 -30 -2 -22 10 l 22 18 l 22 -18 c 8 -12 -6 -24 -22 -10z"/>';
      return s + man(P, 270, 150, 'happy') + P.caption(8, 151, 304, 26, o.l || '', 'sk-accent');
    },
  };
  DOODLE.linecrowd = DOODLE.crowd; DOODLE.impact = DOODLE.roadok;
  CM.Sketch.doodle = function (kind, seed, o) {
    const fn = DOODLE[kind]; if (!fn) return '';
    return wrap('配图', fn(pen('dd' + seed), o || {}));
  };


  // ---------------- 城市特色插画（v2.6）：按机制画，不按城市画；同一机制在不同城市只有笔触差别 ----------------
  const G = function (cls, inner) { return '<g class="' + cls + '">' + inner + '</g>'; };
  const dash = function (x1, y1, x2, y2, cls) { return '<path class="' + (cls || 'sk-dash') + '" d="M' + x1 + ' ' + y1 + 'L' + x2 + ' ' + y2 + '"/>'; };
  const ground = function (P, y, a, b) { return P.line(a == null ? 8 : a, y, b == null ? 312 : b, y, 'sk-ink', 0.8); };
  // 地下隧道：一段灰色断面，列车在里面来回
  const tube = function (P, y, a, b, w) { return P.rect(a, y, b - a, 22, 'sk-thin', 'sk-road') + G('tr-a-run', P.train(a + 18, y + 3, w || 54)); };
  const tree = function (P, x, y, r) { r = r || 9; return P.line(x, y, x, y - r, 'sk-ink', 0.5) + P.circle(x, y - r - r * 0.7, r, 'sk-ink', 'sk-green'); };
  const towerB = function (P, x, y, w, hh, f) { let o = P.rect(x, y - hh, w, hh, 'sk-ink', f || 'sk-work'); for (let yy = y - hh + 8; yy < y - 4; yy += 9) o += P.line(x + 3, yy, x + w - 3, yy, 'sk-thin', 0.5); return o; };
  const domeB = function (P, x, y, w, hh) { return P.rect(x, y - hh, w, hh, 'sk-ink', 'sk-stone') + P.circle(x + w / 2, y - hh - w * 0.28, w * 0.34, 'sk-ink', 'sk-gold') + P.line(x + w / 2, y - hh - w * 0.62, x + w / 2, y - hh - w * 0.86, 'sk-ink', 0.4); };
  const gable = function (P, x, y, w, hh) { return P.poly([[x, y], [x, y - hh], [x + w / 2, y - hh - w * 0.5], [x + w, y - hh], [x + w, y]], 'sk-ink', 'sk-home', true); };
  const pagodaB = function (P, cx, y, n) { let o = ''; for (let i = 0; i < n; i++) { const w = 40 - i * 7, yy = y - i * 19; o += P.poly([[cx - w / 2 + 4, yy], [cx - w / 2 + 4, yy - 12], [cx - w / 2 - 3, yy - 12], [cx, yy - 19], [cx + w / 2 + 3, yy - 12], [cx + w / 2 - 4, yy - 12], [cx + w / 2 - 4, yy]], 'sk-ink', i % 2 ? 'sk-home' : 'sk-stone', true); } return o; };
  const factoryB = function (P, x, y) { return P.poly([[x, y], [x, y - 26], [x + 16, y - 38], [x + 16, y - 26], [x + 32, y - 38], [x + 32, y - 26], [x + 48, y - 38], [x + 48, y]], 'sk-ink', 'sk-stone', true) + P.rect(x + 52, y - 62, 10, 62, 'sk-ink', 'sk-road') + G('tr-a-rise', P.circle(x + 59, y - 72, 6, 'sk-thin') + P.circle(x + 67, y - 84, 8, 'sk-thin')); };
  const craneB = function (P, x, y, hh) { return P.line(x, y, x, y - hh, 'sk-ink', 0.6) + P.line(x - 12, y - hh + 4, x + 38, y - hh + 4, 'sk-ink', 0.6) + P.line(x, y - hh, x + 28, y - hh + 4, 'sk-thin', 0.4) + G('tr-a-sway', P.line(x + 30, y - hh + 4, x + 30, y - hh + 26, 'sk-thin', 0.3) + P.rect(x + 25, y - hh + 26, 10, 6, 'sk-thin', 'sk-gold')); };
  const cloudB = function (P, x, y) { return P.circle(x, y, 13, 'sk-ink', 'sk-paper') + P.circle(x + 20, y - 5, 17, 'sk-ink', 'sk-paper') + P.circle(x + 42, y, 13, 'sk-ink', 'sk-paper'); };
  const carB = function (P, x, y, f) { return P.rect(x, y - 12, 34, 12, 'sk-ink', f || 'sk-car') + P.poly([[x + 7, y - 12], [x + 11, y - 21], [x + 25, y - 21], [x + 29, y - 12]], 'sk-ink', 'sk-paper') + P.circle(x + 8, y + 1, 3.5, 'sk-ink') + P.circle(x + 26, y + 1, 3.5, 'sk-ink'); };
  const planeB = function (P, x, y) { return '<path class="sk-ink sk-paper-s" d="M' + x + ' ' + y + 'q22 -8 54 -7q9 1 9 5q0 4 -9 5l-42 3zM' + (x + 28) + ' ' + (y - 5) + 'l-14 -15h8l22 15M' + (x + 26) + ' ' + (y + 5) + 'l-10 13h7l18 -14M' + (x + 2) + ' ' + y + 'l-4 -11h6l6 8"/>'; };
  const coinFall = function (P, xs, y) { return G('tr-a-fall', xs.map(function (x, i) { return P.coin(x, y - (i % 2) * 18, 7); }).join('')); };
  const stadiumB = function (P, cx, y) { return '<path class="sk-ink sk-stone-s" d="M' + (cx - 66) + ' ' + y + 'q0 -36 66 -36t66 36z"/><path class="sk-ink sk-green-s" d="M' + (cx - 40) + ' ' + y + 'q0 -16 40 -16t40 16z"/>' + P.line(cx - 66, y, cx + 66, y, 'sk-ink', 0.5); };
  const spark = function (x, y, r) { let d = ''; for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; d += 'M' + (x + Math.cos(a) * r * 0.35).toFixed(1) + ' ' + (y + Math.sin(a) * r * 0.35).toFixed(1) + 'L' + (x + Math.cos(a) * r).toFixed(1) + ' ' + (y + Math.sin(a) * r).toFixed(1); } return '<path class="sk-spark" d="' + d + '"/>'; };
  const TRAIT_ART = {
    dualCity: function (P) { return towerB(P, 24, 92, 28, 52) + towerB(P, 56, 92, 22, 34, 'sk-home') + towerB(P, 238, 92, 30, 62, 'sk-stone') + towerB(P, 272, 92, 24, 40) + dash(160, 18, 160, 152, 'sk-dash-bad') + P.line(14, 118, 148, 118, 'sk-ink', 0.5) + P.line(172, 118, 306, 118, 'sk-ink', 0.5) + G('tr-a-run', P.train(30, 96, 70)) + P.train(200, 96, 60) + sign(P, 136, 118) + sign(P, 184, 118) + G('tr-a-pulse', P.arrow(124, 66, 196, 66, 'sk-ink')); },
    cityLink: function (P) { return '<path class="sk-water" d="M138 84h44v52h-44z"/><path class="sk-wave" d="M146 104q7 -5 14 0t14 0"/>' + towerB(P, 34, 84, 26, 40, 'sk-stone') + towerB(P, 68, 84, 24, 28, 'sk-home') + towerB(P, 226, 84, 24, 34, 'sk-home') + towerB(P, 258, 84, 28, 46, 'sk-stone') + ground(P, 84, 14, 138) + ground(P, 84, 182, 306) + dash(160, 24, 160, 78, 'sk-dash-bad') + tube(P, 118, 24, 296) + G('tr-a-run', P.train(90, 108, 64)); },
    conserve: function (P) { return '<rect class="sk-zone" x="14" y="24" width="292" height="88" rx="10"/>' + domeB(P, 34, 112, 52, 38) + gable(P, 98, 112, 24, 26) + gable(P, 126, 112, 24, 34) + gable(P, 154, 112, 24, 24) + P.rect(190, 56, 18, 56, 'sk-ink', 'sk-stone') + P.poly([[186, 56], [199, 34], [212, 56]], 'sk-ink', 'sk-gold', true) + gable(P, 222, 112, 26, 30) + gable(P, 254, 112, 26, 24) + ground(P, 112) + tube(P, 130, 30, 290); },
    guard: function (P) { return pagodaB(P, 160, 112, 4) + tree(P, 92, 112) + tree(P, 232, 112, 8) + '<ellipse class="sk-guard" cx="160" cy="112" rx="86" ry="20"/>' + ground(P, 112) + tube(P, 134, 50, 270); },
    scenic: function (P) { return P.poly([[20, 112], [92, 34], [150, 112]], 'sk-ink', 'sk-green', true) + P.poly([[110, 112], [186, 22], [282, 112]], 'sk-ink', 'sk-green', true) + '<ellipse class="sk-water sk-thin-s" cx="238" cy="124" rx="56" ry="10"/>' + tree(P, 40, 112, 8) + tree(P, 286, 112, 9) + ground(P, 112, 8, 180) + dash(30, 148, 290, 148) + G('tr-a-run', P.train(60, 138, 44)); },
    heightCap: function (P) { return towerB(P, 44, 112, 30, 58, 'sk-stone') + towerB(P, 82, 112, 34, 58, 'sk-home') + towerB(P, 124, 112, 28, 58, 'sk-stone') + towerB(P, 160, 112, 36, 58, 'sk-home') + towerB(P, 204, 112, 30, 58, 'sk-stone') + dash(26, 50, 262, 50, 'sk-dash-bad') + P.line(278, 112, 278, 40, 'sk-ink', 0.3) + P.line(272, 50, 284, 50, 'sk-ink', 0.3) + P.line(272, 80, 284, 80, 'sk-thin', 0.3) + ground(P, 112); },
    crossing: function (P) { return '<path class="sk-water" d="M96 92h128v44h-128z"/><path class="sk-wave" d="M112 104q8 -5 16 0t16 0M170 112q8 -5 16 0t16 0"/>' + P.poly([[8, 92], [96, 92], [106, 136], [8, 136]], 'sk-ink', 'sk-home') + P.poly([[312, 92], [224, 92], [214, 136], [312, 136]], 'sk-ink', 'sk-home') + P.line(70, 70, 250, 70, 'sk-ink', 0.5) + P.line(120, 70, 120, 92, 'sk-ink', 0.4) + P.line(200, 70, 200, 92, 'sk-ink', 0.4) + '<path class="sk-ink" d="M120 70q40 -36 80 0"/>' + tube(P, 142, 40, 280); },
    mountain: function (P) { return P.poly([[40, 124], [130, 26], [190, 80], [226, 46], [296, 124]], 'sk-ink', 'sk-green', true) + '<path class="sk-paper-s sk-ink" d="M92 124v-16a10 10 0 0 1 20 0v16z"/><path class="sk-paper-s sk-ink" d="M216 124v-16a10 10 0 0 1 20 0v16z"/>' + dash(104, 116, 226, 116) + ground(P, 124, 8, 312) + G('tr-a-run', P.train(20, 108, 44)); },
    reclaim: function (P) { return '<path class="sk-water" d="M0 96h320v74h-320z"/><path class="sk-wave" d="M230 118q8 -5 16 0t16 0M60 140q8 -5 16 0t16 0M180 150q8 -5 16 0t16 0"/>' + P.poly([[8, 96], [150, 96], [176, 122], [8, 122]], 'sk-ink', 'sk-home', true) + dash(150, 96, 262, 96) + dash(262, 96, 262, 122) + dash(176, 122, 262, 122) + towerB(P, 34, 96, 24, 42) + towerB(P, 70, 96, 22, 28) + craneB(P, 150, 96, 54) + G('tr-a-sway', P.poly([[272, 92], [312, 92], [304, 104], [278, 104]], 'sk-ink', 'sk-stone', true) + P.line(286, 92, 262, 74, 'sk-ink', 0.3)); },
    newDistrict: function (P) { return towerB(P, 56, 124, 28, 34) + towerB(P, 96, 124, 30, 56) + towerB(P, 136, 124, 34, 82) + towerB(P, 180, 124, 30, 58, 'sk-home') + craneB(P, 228, 124, 90) + G('tr-a-pulse', P.arrow(36, 108, 36, 50, 'sk-accent-s')) + ground(P, 124); },
    relocate: function (P) { let o = ''; for (let i = 0; i < 5; i++) o += P.house(22 + i * 19, 112 - (i % 2) * 15, 1); for (let i = 0; i < 4; i++) o += P.house(30 + i * 20, 86 - (i % 2) * 8, 0.9); return o + G('tr-a-pulse', P.arrow(138, 90, 196, 90, 'sk-accent-s') + P.arrow(138, 112, 196, 112, 'sk-accent-s')) + towerB(P, 214, 124, 26, 70) + towerB(P, 246, 124, 26, 46, 'sk-home') + towerB(P, 278, 124, 24, 58) + ground(P, 124); },
    // 产业集群（v3.2）：三个各有厂房和小中心的镇，镇内短箭头来回，镇与镇之间一条地铁把几个中心连起来
    cluster: function (P) { return factoryB(P, 14, 100) + towerB(P, 78, 100, 16, 30, 'sk-home') + factoryB(P, 118, 100) + towerB(P, 182, 100, 16, 40, 'sk-home') + factoryB(P, 222, 100) + towerB(P, 286, 100, 16, 26, 'sk-home') + ground(P, 100)
      + G('tr-a-pulse', '<path class="sk-accent-s" d="M30 112q24 10 48 0M134 112q24 10 48 0M238 112q24 10 48 0"/>') + tube(P, 128, 20, 300); },
    transition: function (P) { return factoryB(P, 26, 120) + G('tr-a-pulse', P.arrow(120, 90, 182, 90, 'sk-accent-s')) + towerB(P, 200, 120, 26, 74) + towerB(P, 232, 120, 28, 50, 'sk-home') + tree(P, 276, 120, 10) + tree(P, 298, 120, 8) + ground(P, 120); },
    finance: function (P) {
      const office = P.rect(38, 68, 76, 54, 'sk-ink', 'sk-paper') + P.poly([[30, 68], [76, 42], [122, 68]], 'sk-ink', 'sk-stone', true)
        + P.line(58, 78, 58, 113, 'sk-ink') + P.line(76, 78, 76, 113, 'sk-ink') + P.line(94, 78, 94, 113, 'sk-ink');
      return office + P.arrow(124, 96, 188, 96, 'sk-accent-s') + P.coin(156, 71, 11) + P.train(200, 100, 82) + ground(P, 122, 24, 296);
    },
    investWindow: function (P) { return coinFall(P, [84, 122, 160, 198, 236], 56) + P.rect(44, 96, 232, 18, 'sk-ink', 'sk-road') + G('tr-a-run', P.train(70, 98, 60)) + P.line(36, 120, 284, 120, 'sk-ink', 0.5) + P.line(36, 128, 284, 128, 'sk-ink', 0.5) + P.arrow(292, 130, 292, 62, 'sk-accent-s'); },
    austerity: function (P) { let o = ''; for (let i = 0; i < 6; i++) o += P.coin(70, 122 - i * 12, 12); for (let i = 0; i < 3; i++) o += P.coin(160, 122 - i * 12, 12); o += P.coin(250, 122, 12); return o + G('tr-a-pulse', P.arrow(104, 58, 226, 110, 'sk-bad-s')) + ground(P, 136); },
    currency: function (P) { return P.circle(92, 84, 40, 'sk-ink', 'sk-gold') + P.text(92, 96, '₣', 'sk-t sk-big', 'middle') + G('tr-a-pulse', P.arrow(144, 84, 180, 84, 'sk-accent-s')) + P.circle(228, 84, 40, 'sk-ink', 'sk-work') + P.text(228, 96, '€', 'sk-t sk-big', 'middle'); },
    war: function (P) { return P.poly([[30, 124], [30, 70], [44, 82], [52, 58], [66, 76], [78, 66], [84, 124]], 'sk-ink', 'sk-bad', true) + P.poly([[104, 124], [104, 84], [122, 68], [134, 92], [150, 76], [156, 124]], 'sk-ink', 'sk-road', true) + P.poly([[178, 124], [178, 60], [196, 76], [208, 52], [220, 74], [236, 62], [240, 124]], 'sk-ink', 'sk-bad', true) + G('tr-a-rise', P.circle(70, 50, 9, 'sk-thin') + P.circle(214, 40, 11, 'sk-thin') + P.circle(130, 56, 7, 'sk-thin')) + P.arrow(280, 54, 280, 112, 'sk-bad-s') + ground(P, 124); },
    disaster: function (P) { let rain = ''; for (let i = 0; i < 16; i++) rain += P.line(62 + i * 14, 48 + (i % 3) * 5, 56 + i * 14, 64 + (i % 3) * 5, 'sk-rain', 0.3); return cloudB(P, 74, 34) + cloudB(P, 178, 30) + G('tr-a-fall', rain) + towerB(P, 56, 120, 40, 34, 'sk-stone') + sign(P, 228, 120) + '<path class="sk-water" d="M0 102h320v60h-320z"/><path class="sk-wave" d="M30 112q8 -5 16 0t16 0M120 120q8 -5 16 0t16 0M250 112q8 -5 16 0t16 0"/>' + P.line(0, 102, 320, 102, 'sk-thin', 0.6); },
    accident: function (P) { return '<path class="sk-road sk-ink" d="M40 136v-46a120 60 0 0 1 240 0v46z"/>' + P.train(112, 108, 96) + '<path class="sk-bad-s" d="M192 44l-14 18 12 6 -16 22"/>' + G('tr-a-pulse', P.poly([[250, 22], [282, 74], [218, 74]], 'sk-ink', 'sk-gold', true) + P.text(250, 66, '!', 'sk-t sk-big', 'middle')) + ground(P, 136); },
    rival: function (P) { return P.line(16, 48, 304, 48, 'sk-thin', 0.4) + G('tr-a-run', P.train(40, 58, 92)) + P.line(14, 78, 306, 78, 'sk-ink', 0.5) + P.rect(186, 96, 58, 24, 'sk-ink', 'sk-gold') + P.line(214, 96, 214, 84, 'sk-thin', 0.3) + P.circle(198, 123, 3, 'sk-ink') + P.circle(232, 123, 3, 'sk-ink') + P.line(14, 126, 306, 126, 'sk-ink', 0.5) + man(P, 92, 126, 'happy') + man(P, 118, 126); },
    // 铁路与渡轮走廊（v2.9）：地面上的铁路连着几座车站，水面上有渡轮；地铁画在地下，走铁路照顾不到的地方
    railTakeover: function (P) { return P.line(14, 92, 160, 92, 'sk-ink', 0.5) + dash(160, 92, 306, 92, 'sk-dash-bad') + P.circle(60, 92, 5, 'sk-ink') + P.circle(160, 92, 6, 'sk-ink') + P.circle(260, 92, 5, 'sk-ink') + G('tr-a-run', P.train(46, 82, 84)) + P.rect(140, 34, 40, 28, 'sk-ink', 'sk-gold') + P.line(160, 62, 160, 84, 'sk-ink', 0.5) + man(P, 210, 92, 'happy'); },
    corridors: function (P) { return '<path class="sk-water" d="M14 100h292v34h-292z"/><path class="sk-wave" d="M40 114q7 -5 14 0t14 0M230 120q7 -5 14 0t14 0"/>' + P.rect(130, 104, 46, 10, 'sk-ink', 'sk-gold') + P.rect(140, 96, 24, 8, 'sk-thin', 'sk-home') + P.line(14, 62, 306, 62, 'sk-ink', 0.5) + P.circle(60, 62, 5, 'sk-ink') + P.circle(160, 62, 5, 'sk-ink') + P.circle(260, 62, 5, 'sk-ink') + G('tr-a-run', P.train(88, 52, 84)) + dash(20, 30, 300, 30, 'sk-dash-bad') + man(P, 200, 62, 'happy'); },
    modeChart: function (P) { const c = [[30, 42, 24], [24, 34, 36], [16, 30, 48], [12, 22, 62]]; let o = ''; c.forEach(function (v, i) { const x = 62 + i * 54; let y = 128; [['sk-work', v[0]], ['sk-gold', v[1]], ['sk-metro-f', v[2]]].forEach(function (b) { o += P.rect(x, y - b[1], 34, b[1], 'sk-thin', b[0]); y -= b[1]; }); }); return o + ground(P, 128, 40, 284); },
    roadRefill: function (P) { let o = P.rect(20, 96, 280, 34, 'sk-thin', 'sk-road') + G('tr-a-run', P.train(90, 54, 110)) + P.line(40, 74, 280, 74, 'sk-ink', 0.5); for (let i = 0; i < 7; i++) o += carB(P, 28 + i * 40, 118, i % 2 ? 'sk-car' : 'sk-gold'); return o; },
    // v3.0：考古发现（地下工点挖出陶罐与石块）、旅游客流（金字塔与游客）、路面公交竞争（公交小巴与汽车同堵，地铁在下面）
    archaeo: function (P) { return '<rect class="sk-zone" x="14" y="30" width="292" height="70" rx="10"/>' + domeB(P, 52, 100, 44, 32) + gable(P, 112, 100, 24, 28) + gable(P, 236, 100, 26, 24) + ground(P, 100) + P.poly([[118, 100], [128, 140], [206, 140], [216, 100]], 'sk-ink', 'sk-road', true) + P.poly([[146, 140], [150, 124], [158, 120], [166, 124], [170, 140]], 'sk-ink', 'sk-gold', true) + P.rect(180, 128, 20, 12, 'sk-ink', 'sk-stone') + G('tr-a-pulse', P.circle(158, 112, 4, 'sk-accent-s')) + P.line(214, 86, 236, 64, 'sk-ink', 0.5) + tube(P, 152, 30, 290); },
    tourism: function (P) { return P.poly([[30, 118], [92, 40], [154, 118]], 'sk-ink', 'sk-gold', true) + P.poly([[126, 118], [172, 60], [218, 118]], 'sk-ink', 'sk-gold', true) + P.line(92, 40, 112, 118, 'sk-thin', 0.4) + ground(P, 118) + man(P, 240, 118, 'happy') + man(P, 262, 118, 'happy') + P.rect(276, 96, 18, 12, 'sk-ink', 'sk-stone') + P.circle(285, 102, 3, 'sk-ink') + tube(P, 140, 30, 290) + G('tr-a-run', P.train(50, 130, 60)); },
    roadTransit: function (P) { return P.rect(14, 74, 292, 34, 'sk-ink', 'sk-road') + dash(14, 91, 306, 91) + P.rect(30, 58, 70, 30, 'sk-ink', 'sk-gold') + P.rect(36, 64, 12, 9, 'sk-thin', 'sk-paper') + P.rect(54, 64, 12, 9, 'sk-thin', 'sk-paper') + P.rect(72, 64, 12, 9, 'sk-thin', 'sk-paper') + P.rect(118, 66, 40, 22, 'sk-ink', 'sk-home') + carB(P, 176, 72) + carB(P, 230, 72) + G('tr-a-sway', man(P, 104, 74)) + tube(P, 138, 30, 290) + G('tr-a-run', P.train(60, 128, 70)); },
    carLimit: function (P) { return carB(P, 54, 92) + P.rect(62, 94, 20, 9, 'sk-thin', 'sk-paper') + G('tr-a-pulse', P.coin(114, 54, 13) + P.coin(138, 40, 11) + P.arrow(112, 86, 146, 58, 'sk-bad-s')) + '<path class="sk-dash-bad" d="M28 34L100 110"/>' + P.line(150, 104, 306, 104, 'sk-ink', 0.5) + G('tr-a-run', P.train(170, 80, 92)) + man(P, 280, 104, 'happy'); },
    hubMove: function (P) { return G('tr-a-rise', planeB(P, 214, 52)) + P.line(14, 124, 186, 124, 'sk-ink', 0.5) + dash(30, 112, 170, 112) + craneB(P, 40, 124, 58) + towerB(P, 92, 124, 24, 40) + towerB(P, 124, 124, 26, 58, 'sk-home') + P.line(198, 124, 306, 124, 'sk-ink', 0.5) + P.rect(226, 96, 62, 28, 'sk-ink', 'sk-stone'); },
    portal: function (P) { return dash(232, 18, 232, 152, 'sk-dash-bad') + P.line(14, 112, 306, 112, 'sk-ink', 0.5) + G('tr-a-run', P.train(44, 90, 84)) + sign(P, 196, 112) + planeB(P, 246, 66) + P.rect(252, 90, 54, 22, 'sk-ink', 'sk-stone'); },
    megaEvent: function (P) { return stadiumB(P, 160, 128) + G('tr-a-pulse', spark(74, 46, 22) + spark(246, 38, 26) + spark(160, 26, 16)) + P.line(92, 96, 92, 66, 'sk-ink', 0.3) + '<path class="sk-metro-f" d="M92 66l16 5-16 6z"/>' + P.line(228, 96, 228, 66, 'sk-ink', 0.3) + '<path class="sk-gold" d="M228 66l16 5-16 6z"/>' + ground(P, 128); },
    railProperty: function (P) { return towerB(P, 126, 92, 30, 74) + towerB(P, 160, 92, 40, 46, 'sk-home') + P.rect(92, 92, 142, 12, 'sk-ink', 'sk-gold') + coinFall(P, [64, 262], 52) + ground(P, 104) + tube(P, 118, 40, 280); },
    foresight: function (P) { return P.line(14, 118, 200, 118, 'sk-ink', 0.5) + G('tr-a-run', P.train(24, 96, 70)) + sign(P, 156, 118) + '<rect class="sk-ghost" x="208" y="46" width="28" height="72"/><rect class="sk-ghost" x="244" y="70" width="26" height="48"/><rect class="sk-ghost" x="276" y="58" width="24" height="60"/>' + P.line(200, 118, 310, 118, 'sk-thin', 0.5) + G('tr-a-pulse', spark(226, 30, 14)) + P.line(190, 118, 190, 84, 'sk-ink', 0.3) + '<path class="sk-metro-f" d="M190 84l16 5-16 6z"/>'; },
    landBoom: function (P) { return P.poly([[30, 132], [290, 132], [270, 108], [50, 108]], 'sk-ink', 'sk-green', true) + P.house(92, 92, 1.2) + P.rect(160, 54, 44, 26, 'sk-ink', 'sk-paper') + P.text(182, 72, '¤¤¤', 'sk-t sk-b', 'middle') + P.line(182, 80, 182, 108, 'sk-ink', 0.3) + G('tr-a-pulse', P.arrow(226, 104, 276, 34, 'sk-bad-s')); },
  };
  // 新机制尚未提供专图时，用城市与轨道作底图，避免特色卡片空白。
  function citySketch(P) {
    return tree(P, 32, 114, 12) + towerB(P, 56, 114, 32, 50, 'sk-home') +
      towerB(P, 98, 114, 30, 76) + towerB(P, 140, 114, 40, 58, 'sk-stone') +
      towerB(P, 190, 114, 26, 82) + towerB(P, 226, 114, 34, 44, 'sk-home') +
      tree(P, 284, 114, 10) + ground(P, 114) + tube(P, 126, 22, 298);
  }
  CM.Sketch.traitArt = function (use, seed) {
    const draw = Object.prototype.hasOwnProperty.call(TRAIT_ART, use) ? TRAIT_ART[use] : citySketch;
    return wrap('', draw(pen('tr' + use + seed)));
  };

  // ---------------- 图文分页 ----------------
  // slides：[{ sketch, title, lines: [...], note }]；← → 键翻页，Esc 关闭；最后一页按钮为「完成」
  CM.UI.prototype.showSlides = function (title, slides, opts) {
    opts = opts || {};
    const self = this; let k = 0;
    const close = function (done) { document.removeEventListener('keydown', key, true); self.closeScreen(); if (opts.onClose) opts.onClose(!!done); };
    const pic = h('div', { class: 'sl-pic' }), head = h('h3', { class: 'sl-title' }), list = h('ul', { class: 'sl-lines' }), note = h('div', { class: 'sl-note tiny muted' });
    const dots = h('div', { class: 'sl-dots' }), prev = h('button', { class: 'btn sm ghost', onclick: function () { go(k - 1); } }, ic('arrowL', 14), '上一页');
    const next = h('button', { class: 'btn sm primary', onclick: function () { if (k >= slides.length - 1) close(true); else go(k + 1); } });
    const count = h('span', { class: 'tiny muted' });
    slides.forEach(function (s, i) { dots.appendChild(h('button', { 'aria-label': '第 ' + (i + 1) + ' 页', onclick: function () { go(i); } })); });
    const go = function (i) {
      const dir = i >= k ? 1 : -1; k = U.clamp(i, 0, slides.length - 1);
      const s = slides[k];
      pic.innerHTML = CM.Sketch.draw(s.sketch, s.o);
      pic.classList.remove('in-l', 'in-r'); void pic.offsetWidth; pic.classList.add(dir > 0 ? 'in-r' : 'in-l');
      head.textContent = s.title;
      list.innerHTML = ''; for (const t of s.lines) list.appendChild(h('li', null, t));
      note.textContent = s.note || '';
      Array.from(dots.children).forEach(function (d, j) { d.classList.toggle('on', j === k); });
      prev.disabled = k === 0; next.innerHTML = ''; next.append(k >= slides.length - 1 ? (opts.doneLabel || '完成') : '下一页', ic(k >= slides.length - 1 ? 'check' : 'arrowR', 14));
      count.textContent = (k + 1) + ' / ' + slides.length;
      if (CM.I18n) CM.I18n.localize(card);
    };
    const key = function (e) { if (e.key === 'ArrowRight') { e.preventDefault(); if (k < slides.length - 1) go(k + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(k - 1); } };
    const card = h('div', { class: 'card sl-card' },
      h('div', { class: 'card-head' }, h('span', { class: 'badge b-gold' }, ic(opts.icon || 'coin')), h('div', { class: 'grow' }, h('h2', null, title), h('div', { class: 'tiny muted' }, opts.sub || '')), h('button', { class: 'iconbtn', 'data-tip': '关闭', 'data-key': 'Esc', onclick: function () { close(false); } }, ic('close'))),
      pic, head, list, note,
      h('div', { class: 'sl-foot' }, prev, dots, count, next));
    this.openScreen(card, function () { close(false); }, 'sl-screen');
    document.addEventListener('keydown', key, true);
    go(0);
  };
})(window.CM);
