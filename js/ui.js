'use strict';
// 界面框架：顶部 HUD、图层坞、详情面板（概览 → 展开详情）、工具坞、草案栏、冲突处理、开始界面与对话框
(function (CM) {
  const AX = CM.Accessibility;
  const U = CM.U, CFG = CM.CFG, M = CM.Metro;
  const h = U.h, I = CM.ICON, ic = CM.icon;
  const snd = function (name) { if (CM.Sound) CM.Sound.play(name); };

  // 滑块的已选部分着色（v2.7 界面打磨）：浏览器的滑块没有「已填充轨道」，用 CSS 变量 --p 画出来。
  // 拖动时由 input 事件更新；代码改值（el.value = …）时由下面替换的 value 写入器更新；新加入页面的滑块由观察器补上
  const fillRange = function (el) {
    const min = el.min === '' ? 0 : +el.min, max = el.max === '' ? 100 : +el.max, v = +el.value;
    el.style.setProperty('--p', (max > min ? U.clamp((v - min) / (max - min), 0, 1) * 100 : 0).toFixed(2) + '%');
  };
  (function () {
    const P = HTMLInputElement.prototype, d = Object.getOwnPropertyDescriptor(P, 'value');
    if (d && d.set && !P.__rangeFill) {
      Object.defineProperty(P, 'value', { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { d.set.call(this, v); if (this.type === 'range') fillRange(this); } });
      P.__rangeFill = true;
    }
    document.addEventListener('input', function (e) { if (e.target && e.target.type === 'range') fillRange(e.target); }, true);
    const scan = function (n) { if (n.nodeType !== 1) return; if (n.tagName === 'INPUT' && n.type === 'range') fillRange(n); else if (n.querySelectorAll) n.querySelectorAll('input[type=range]').forEach(fillRange); };
    const start = function () { new MutationObserver(function (list) { for (const m of list) m.addedNodes.forEach(scan); }).observe(document.body, { childList: true, subtree: true }); scan(document.body); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  })();
  CM.fillRange = fillRange;   // 只改了 min / max 时手动刷新

  // 十二个常用图层同时用于面板、指标绑定和快捷键轮换。
  const LAYERS = [
    { id: 'pop', metric: true, group: 'city', name: '人口密度', icon: 'lyPop', color: '#e9641f', desc: '各街区常住人口' },
    { id: 'jobs', group: 'city', name: '住宅与就业', icon: 'lyJobs', color: '#6447dc', desc: '居住与岗位的分布' },
    { id: 'fac', group: 'city', name: '设施出行需求', icon: 'lyFac', color: '#c2410c', desc: '重要设施与各片区吸引的出行（按目的）' },
    { id: 'dev', group: 'city', name: '城市发展', icon: 'trend', color: '#0f8a5f', desc: '人口、岗位、地铁带动、开发潜力与城市中心' },
    { id: 'cong', metric: true, group: 'traffic', name: '道路拥堵', icon: 'lyCong', color: '#df3030', desc: '主要道路当前的拥堵程度' },
    { id: 'flow', group: 'traffic', name: '出行与通勤', icon: 'lyFlow', color: '#2557d6', desc: '箭头显示主要出行方向，底色显示各片区的通勤时间' },
    { id: 'mshare', group: 'traffic', name: '乘地铁比例', icon: 'metro', color: '#0f7fb0', desc: '各片区居民的出行有多少乘地铁' },
    { id: 'bgt', group: 'traffic', name: '背景交通', icon: 'train', color: '#8a6a3c', desc: '普通铁路与渡轮的主要线路、客流和对地铁的竞争' },
    { id: 'cover', group: 'metro', name: '地铁覆盖', icon: 'lyCover', color: '#14a252', desc: '步行可达车站的范围与阻隔', metric: true },
    { id: 'station', group: 'metro', name: '车站客流', icon: 'lyStation', color: '#109e90', desc: '客流与运力负荷' },
    { id: 'gap', group: 'metro', name: '地铁服务缺口', icon: 'lyGap', color: '#b91c1c', desc: '查看全部出发、超载区段和缺少地铁接驳的重要设施' },
    { id: 'tod', group: 'metro', name: '商业开发', icon: 'bag', color: '#a8780c', desc: '已开发的车站、每月净收益与值得开发的车站' },
  ];
  UI.LAYERS = LAYERS;
  // 草案对比只从建设页进入，不占用图层菜单或快捷键。
  UI.DRAFT_LAYER = { id:'forecast', name:'建设预测', icon:'expand', color:'#1476c9' };
  if(CM.I18N_EN)CM.I18N_EN['人口、岗位、地铁带动、开发潜力与城市中心']='Population, jobs, metro impact, development potential and city centers';
  UI.weekdayName = function (ck) { const w = new Date(Date.UTC(ck.y, ck.m - 1, ck.d)).getUTCDay(); return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][w] + (w === 0 || w === 6 ? '（周末）' : ''); };
  // 详情页图标与配色
  const PAGE_ICON = {
    build: ['hammer', 'b-blue'], station: ['station', 'b-teal'], line: ['route', 'b-blue'], road: ['car', 'b-orange'], zone: ['map', 'b-slate'],
    finance: ['coin', 'b-gold'], tasks: ['flag', 'b-violet'], date: ['clock', 'b-teal'], saves: ['save', 'b-blue'], help: ['help', 'b-slate'], data: ['info', 'b-slate'],
    metric: ['chart', 'b-blue'], multi: ['layers', 'b-blue'], facility: ['pin', 'b-orange'], guide: ['book', 'b-green'],
  };
  const METRIC_ICON = { pop: ['people', 'b-blue'], share: ['metro', 'b-teal'], cong: ['car', 'b-orange'], commute: ['timer', 'b-violet'], sat: ['smile', 'b-green'] };
  // 统一交互反馈的范围：按钮、可点击的行与卡片、列表选项与标签页
  const PRESS_SEL = 'button, .clickable, [role="option"], [role="tab"]';

  function UI(R) {
    this.R = R;
    this.selection = null; this.layer = 'none'; this.highlightLine = null; this.hoverConflict = null;
    this.stack = []; this.open = {}; this.live = [];
    this.save = { state: 'none', at: null, msg: '' };
    this._manualSaves = new Set();
    this._celebrationQueue = []; this._celebrationActive = null;
    this.lastTick = 0; this.lastSlow = 0;
    this.buildChrome();
    // 统一的点击音效：按钮、可点击的列表行与选项（标签切换等用 data-silent 自行播放更轻的音效）
    document.addEventListener('click', function (e) { const b = e.target.closest && e.target.closest(PRESS_SEL); if (b && !b.disabled && !b.closest('[aria-disabled=true],[inert]') && !b.dataset.silent && !b.classList.contains('switch')) snd('click'); }, true);
  }
  CM.UI = UI;
  UI.prototype.g = function () { return CM.game; };

  // ======================== 外框 ========================
  // 布局：左上「城市与时间」（日期、速度、推进）；右上「指标」与「操作」（任务、统计、设置、菜单）；
  // 左下「地图控制」与图层弹层；底部中间「建设工具」；右侧详情面板。
  UI.prototype.buildChrome = function () {
    const app = document.getElementById('app');
    const self = this;
    this.pills = {};
    const pill = function (key, label, icon, badgeCls, cls, layer) {
      const badge = h('span', { class: 'badge ' + badgeCls }, ic(icon));
      const v = h('span', { class: 'v' }, '—'), k = h('span', { class: 'k' }, label);
      const b = h('button', { class: 'pill ' + (cls || ''), 'data-tip': label + ' · 点击查看详情', onclick: function () { self.openTop(key); } }, badge, h('span', { class: 'tx' }, k, v));
      self.pills[key] = { el: b, v: v, k: k, badge: badge, layer: layer || null };
      return b;
    };
    // 日期（带一天进度环）
    const C = 2 * Math.PI * 15;
    const ring = h('span', { class: 'dayring' });
    ring.innerHTML = '<svg class="r" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="var(--surface-3)" stroke-width="3.5"/><circle class="arc" cx="18" cy="18" r="15" fill="none" stroke="url(#dayg)" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="' + C + '" stroke-dashoffset="' + C + '"/><defs><linearGradient id="dayg" x1="0" x2="1"><stop offset="0" stop-color="#2fd1bf"/><stop offset="1" stop-color="#4f8bff"/></linearGradient></defs></svg>';
    const ringIco = ic('sun'); ring.appendChild(ringIco);
    this.dayRing = { el: ring, arc: ring.querySelector('.arc'), ico: ringIco, C: C, night: null };
    const dateV = h('span', { class: 'v' }, '—'), dateK = h('span', { class: 'k' }, '');
    const datePill = h('button', { class: 'pill daypill', 'data-tip': '日期、时段与城市发展', onclick: function () { self.openTop('date'); } }, ring, h('span', { class: 'tx' }, dateK, dateV));
    this.pills.date = { el: datePill, v: dateV, k: dateK };
    this.tbtns = {};
    this.timeOptions = {};
    const timeKeys = function (b) {
      b.addEventListener('keydown', function (e) {
        if ((e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.stopPropagation(); if (e.repeat) e.preventDefault(); }
      });
      return b;
    };
    const spd = function (id, label, n, tip, key) {
      const b = h('button', { class: 'sbtn' + (n === 0 ? ' pz' : ''), 'data-tip': tip, 'data-act': key, onclick: function () { if (n === 0) self.togglePause(); else self.setSpeed(n); } }, n === 0 ? ic('pause') : label);
      self.tbtns[id] = b; return timeKeys(b);
    };
    const jmp = function (id, label, n, tip, act) { const b = h('button', { class: 'jbtn', 'data-tip': tip, 'data-act': act, onclick: function () { self.jump(n); } }, label); self.tbtns[id] = b; return timeKeys(b); };
    const timeFold = function (kind, tip) {
      const o = self.timeOptions[kind] = { value: h('span', { class: 'gone' }) };
      o.button = h('button', { class: (kind === 'speed' ? 'sbtn' : 'jbtn') + ' time-fold', 'data-tip': tip, 'aria-label': tip, 'aria-expanded': 'false', 'aria-haspopup': 'menu', 'aria-controls': 'time-options-' + kind, onclick: function () { self.toggleTimeOptions(kind); } }, o.value, ic('chev', 14));
      o.button.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); self.toggleTimeOptions(kind, true); } });
      return timeKeys(o.button);
    };
    // 右上操作按钮
    this.hbtns = {};
    const hb = function (key, icon, tip, onclick, act) { const b = h('button', { class: 'hbtn', 'data-tip': tip, 'data-act': act || null, onclick: onclick }, ic(icon)); self.hbtns[key] = b; return b; };
    this.taskCnt = h('span', { class: 'cnt' }, '0');
    const taskBtn = hb('tasks', 'flag', '城市发展', function () { self.openTop('tasks'); }, 'ui.tasks');
    taskBtn.appendChild(this.taskCnt);
    taskBtn.setAttribute('aria-label', '城市发展');
    this.top = h('header', { id: 'hudTop', class: 'hud hidden' },
      h('div', { class: 'cluster glass citybar' },
        datePill,
        h('div', { class: 'speed' }, spd('pause', '', 0, '暂停 / 继续', 'pause'), spd('s1', '1×', 1, '正常速度', 'speed1'), spd('s2', '3×', 2, '3 倍速', 'speed2'), timeFold('speed', '更多倍速')),
        h('div', { class: 'jumps' }, jmp('month', '+1月', 1, '推进 1 个月', 'jumpMonth'), timeFold('jump', '更多时间推进选项'))),
      h('div', { class: 'spacer' }),
      h('div', { class: 'cluster glass metrics' },
        pill('money', '资金', 'coin', 'b-gold'), pill('econ', '经济增长', 'trend', 'b-violet', 'opt2'), pill('pop', '人口', 'people', 'b-blue', 'opt2', 'pop'), pill('share', '地铁分担率', 'metro', 'b-teal', 'opt3', 'cover'),
        pill('cong', '拥堵指数', 'car', 'b-orange', 'opt5', 'cong'),
        this.mFold = h('button', { class: 'pill mfold off', 'data-tip': '展开其余指标', 'aria-expanded': 'false', onclick: function () { self.toggleMetricsMore(); } }, h('span', { class: 'mf-n' }, ''), ic('chev'))),
      h('div', { class: 'cluster glass actions' },
        hb('search', 'search', '搜索车站、线路、道路、区域', function () { self.openSearch(); }, 'ui.search'),
        taskBtn,
        hb('stats', 'chart', '城市统计', function () { self.openStats(); }, 'ui.stats'),
        hb('theme', 'moon', '深色模式', function () { self.toggleTheme(); }, 'ui.theme'),
        hb('settings', 'gear', '设置', function () { self.showSettings(); }),
        hb('menu', 'menu', '菜单', function (e) { self.showMenu(e.currentTarget); })));
    // 窄屏（手机）顶栏只保留常用按钮：深浅模式与设置改在菜单中
    this.hbtns.theme.classList.add('wide-only'); this.hbtns.settings.classList.add('wide-only');
    // 地图工具栏：图层、视角、地下视图、线路图、缩放与复位。
    const vb = function (id, icon, tip, act, onclick, cls) { const b = h('button', { class: 'dockbtn ' + (cls || 'view'), 'data-tip': tip, 'data-act': act || null, 'data-side': 'right', onclick: onclick }, ic(icon)); self.tbtns[id] = b; return b; };
    this.layerBtn = h('button', { class: 'dockbtn layers', 'data-tip': '图层', 'data-side': 'right', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: function () { self.toggleLayerPanel(); } }, ic('layers'), h('span', { class: 'lb' }, '图层'));
    this.dockBtns = {};
    this.layerPanel = h('div', { id: 'layerPanel', class: 'glass hidden', role: 'dialog', 'aria-label': '图层', inert: true });
    window.addEventListener('pointerdown', function (e) { if (!self.layerPanel.classList.contains('hidden') && !self.layerPanel.contains(e.target) && !self.layerBtn.contains(e.target)) self.toggleLayerPanel(false); }, true);
    this.legendCard = h('aside', { id: 'legendCard', class: 'hud glass hidden' });
    // 地图比例尺（v2.6.1 玩家反馈）：按画面中心的地面距离换算，随缩放变化；显示网格时同时标出一格的大小
    this.scaleBar = h('div', { id: 'scaleBar', class: 'hud hidden', 'aria-hidden': 'true' }, h('span', { class: 'sb-t' }), h('i', { class: 'sb-b' }), h('small', { class: 'sb-g' }));
    this.renderMeter = h('span', { id: 'renderMeter' });
    this.scaleBar.appendChild(this.renderMeter);
    const R = this.R;
    this.zoomCtl = h('div', { id: 'zoomCtl' },
      h('button', { 'data-tip': '放大', 'data-act': 'cam.zoomIn', 'data-side': 'right', onclick: function () { R.zoomAt(R.w / 2, R.h / 2, 1.5); } }, ic('plus')),
      h('button', { 'data-tip': '缩小', 'data-act': 'cam.zoomOut', 'data-side': 'right', onclick: function () { R.zoomAt(R.w / 2, R.h / 2, 1 / 1.5); } }, ic('minus')),
      // 三维视角复位并平滑回到全图。
      this.compass = h('button', { class: 'compass', 'data-tip': '视角复位：回到全图', 'data-act': 'cam.reset', 'data-side': 'right', 'aria-label': '视角复位', onclick: function () { self.resetView(); },
        html: '<svg class="needle" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.2" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="1.4"/><path d="M12 3.6 15.1 12H8.9Z" fill="#e0483e"/><path d="M12 20.4 8.9 12h6.2Z" fill="currentColor" fill-opacity=".55"/></svg>' }));
    // 指南针可拖动，单指也可以调俯仰。轻点才复位。
    const compass = this.compass;
    let spin = null;
    compass.addEventListener('pointerdown', e => {
      if (e.isPrimary) spin = null;
      if (!R.is3D() || e.button !== 0 || spin) return;
      spin = { id:e.pointerId, x:e.clientX, y:e.clientY };
      compass.setPointerCapture(e.pointerId);
    });
    compass.addEventListener('pointermove', e => {
      if (!R.is3D() || spin?.id !== e.pointerId) return;
      const dx = e.clientX - spin.x, dy = e.clientY - spin.y;
      if (!spin.moved && Math.hypot(dx,dy) < 5) return;
      spin.moved = true;
      R.orbitBy(-dx * 0.012, dy * 0.48);
      spin.x = e.clientX; spin.y = e.clientY;
    });
    const stopSpin = e => { if (spin?.id === e.pointerId) spin = null; };
    compass.addEventListener('lostpointercapture', stopSpin);
    compass.addEventListener('pointercancel', stopSpin);
    compass.addEventListener('pointerup', e => {
      if (spin?.id === e.pointerId && spin.moved) {
        const cancel = ev => { if (ev.detail) ev.stopImmediatePropagation(); };
        compass.addEventListener('click', cancel, {capture:true, once:true});
        setTimeout(() => compass.removeEventListener('click', cancel, true), 0);
      }
      stopSpin(e);
    });
    this.dock = h('aside', { id: 'dock', class: 'hud glass hidden' },
      this.layerBtn,
      h('div', { class: 'dock-sep' }),
      vb('view', 'view2d', '切换至 2D 俯视', 'view.toggle', function () { self.toggleView(); }),
      vb('under', 'under', '地下视图', 'view.under', function () { self.toggleUnder(); }),
      vb('netmap', 'network', '线路示意图', 'view.netmap', function () { self.openNetMap(); }, 'plain'),
      h('div', { class: 'dock-sep' }),
      this.zoomCtl);
    // 右侧详情
    this.right = h('aside', { id: 'rightPanel', class: 'hud glass panel closed hidden', inert: true, 'aria-hidden': 'true' });
    this.rTitle = h('div', { class: 'p-title' }, '');
    this.rBadge = h('span', { class: 'badge b-blue' }, ic('info'));
    this.rBack = h('button', { class: 'iconbtn', 'data-tip': '返回', onclick: function () { self.back(); } }, ic('back'));
    this.rBody = h('div', { class: 'p-body' });
    // 输入期间推迟的页面刷新：离开输入框后补上（稍后执行，避免吞掉随后的按钮点击）
    this.rBody.addEventListener('focusout', function () {
      if (!self._pendingRefresh) return;
      setTimeout(function () {
        const a = document.activeElement;
        if (!self._pendingRefresh || (a && self.rBody.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'))) return;
        self._pendingRefresh = false; self.rerenderPage();
      }, 300);
    });
    this.right.append(h('div', { class: 'p-head' }, this.rBack, this.rBadge, this.rTitle, h('button', { class: 'iconbtn', 'data-tip': '收起', 'data-key': 'Esc', onclick: function () { self.closePanel(); } }, ic('close'))), this.rBody);
    // 底部：建设工具
    const shortLabels = { select: 'Select', station: 'Stop', line: 'Line', edit: 'Edit', demolish: 'Erase' };
    const tb = function (id, icon, label, key, onclick, cls) {
      const b = h('button', { class: 'tbtn ' + (cls || ''), 'data-tip': label, 'aria-label': label, 'data-act': key, onclick: onclick }, ic(icon), h('span', { class: 'lb' }, label), h('span', { class: 'tb-short', 'aria-hidden': 'true' }, shortLabels[id]));
      self.tbtns[id] = b; return b;
    };
    this.toolInd = h('span', { class: 'tind', 'aria-hidden': 'true' });
    this.toolbar = h('nav', { id: 'toolbar', class: 'hud glass hidden' }, this.toolInd,
      tb('select', 'cursor', '选择', 'tool.select', function () { self.tools.setTool('select'); }),
      tb('station', 'station', '建站', 'tool.station', function () { self.tools.setTool('station'); }),
      tb('line', 'route', '绘线', 'tool.line', function () { self.tools.setTool('line'); }),
      tb('edit', 'pencil', '修改', 'tool.edit', function () { self.tools.setTool('edit'); }),
      tb('demolish', 'bulldozer', '拆除', 'tool.demolish', function () { self.tools.setTool('demolish'); }, 'danger'));
    // 工具条上方：建设草案栏 + 当前工具的选项条（线路、建设方式、车站规模）
    this.draftbar = h('div', { id: 'draftbar', class: 'glass hidden' });
    this.toolopts = h('div', { id: 'toolopts', class: 'glass hidden' });
    this.bstack = h('div', { id: 'buildStack', class: 'hud hidden' }, this.draftbar, this.toolopts);
    // 顶部中间信息流：暂停提示、状态横幅、消息
    this.pauseChip = h('button', { class: 'pausechip hidden', onclick: function () { self.togglePause(); } }, ic('pause'), h('span', null, '已暂停'), this.pauseKbd = h('kbd', null, CM.Keys.hint('pause') || '▶'), h('span', { class: 'muted' }, '继续'));
    CM.Keys.onChange = function () { if (self.pauseKbd) self.pauseKbd.textContent = CM.Keys.hint('pause') || '▶'; if (CM.Tutorial) CM.Tutorial.refreshKeys(); };
    this.banner = h('div', { id: 'banner' });
    this.toasts = h('div', { id: 'toasts' });
    this.feed = h('div', { id: 'feed', class: 'hidden' }, this.pauseChip, this.banner, this.toasts);
    // 城市纪事报（v2.3）：史实与经济事件改为右下角的报纸剪报，不再占地图中央；右侧面板打开时向左让开
    this.newsHost = h('div', { id: 'newsHost', class: 'hidden', role: 'log', 'aria-live': 'polite' });
    // 满意度入口（v2.3）：顶栏的满意度指标移到右下角，点击打开「乘客之声」（满意度与乘客反馈）
    pill('sat', '满意度', 'smile', 'b-green');   // 保留指标对象（指标详情页沿用），不放进顶栏
    // 地铁芯入口（v2.5）：在满意度左边，打开全部线路与车站的管理 App；角标为持续过载的项目数
    this.opsDock = h('button', { class: 'sat-dock ops-dock hidden', 'data-tip': '地铁芯：线路、车站与列车管理', 'aria-label': '地铁芯', onclick: function () { self.openOpsApp(); } },
      h('span', { class: 'sd-face' }, ic('chip', 20)), h('span', { class: 'sd-tx' }, h('small', null, '地铁芯'), h('b', { class: 'sd-v' }, '—')), h('span', { class: 'sd-dot', style: { display: 'none' } }));
    this.satDock = h('button', { class: 'sat-dock smile hidden', 'data-tip': '乘客满意度与乘客之声', onclick: function () { self.openVoicesApp(); } },
      h('span', { class: 'sd-face' }, ic('smile', 20)), h('span', { class: 'sd-tx' }, h('small', null, '满意度'), h('b', { class: 'sd-v' }, '—')), h('span', { class: 'sd-dot' }));
    this.feed.addEventListener('transitionend', function (e) {
      if (e.target === self.feed && (e.propertyName === 'left' || e.propertyName === 'max-width')) self.placeFeed();
    });
    this.tip = h('div', { id: 'tooltip' });
    this.uitip = h('div', { id: 'uitip' });
    this.screen = h('div', { id: 'screen', class: 'hidden' });
    this.statsEl = h('div', { id: 'stats', class: 'hidden' });
    this.fxLayer = h('div', { id: 'fxLayer' });
    // 折叠的指标：放在顶栏下方的下拉框里，点击「+N」展开；点指标打开详情或点空白处收起
    this.mMore = h('div', { class: 'dropdown mmore off' });
    this.mMore.addEventListener('click', function (e) { if (e.target.closest('.pill')) self.toggleMetricsMore(false); });
    window.addEventListener('pointerdown', function (e) { if (!self.mMore.classList.contains('off') && !self.mMore.contains(e.target) && !self.mFold.contains(e.target)) self.toggleMetricsMore(false); }, true);
    document.body.appendChild(this.mMore);
    this.timeOptions.speed.menu = h('div', { id: 'time-options-speed', class: 'dropdown time-options off', role: 'menu', 'aria-label': '更多倍速', 'aria-hidden': 'true' },
      spd('s4', '0.5×', 4, '半速观察列车进出站', 'speed4'), spd('s3', '8×', 3, '8 倍速', 'speed3'));
    this.timeOptions.jump.menu = h('div', { id: 'time-options-jump', class: 'dropdown time-options off', role: 'menu', 'aria-label': '更多时间推进选项', 'aria-hidden': 'true' },
      jmp('quarter', '+3月', 3, '推进 3 个月（结束后显示变化）', 'jumpQuarter'), jmp('year', '+1年', 12, '推进 1 年（结束后显示变化）', 'jumpYear'));
    for (const kind of Object.keys(this.timeOptions)) {
      const o = this.timeOptions[kind]; o.menu.inert = true;
      o.items = Array.from(o.menu.children);
      for (const b of o.menu.children) b.setAttribute('role', kind === 'speed' ? 'menuitemradio' : 'menuitem');
      o.menu.addEventListener('focusout', function () { setTimeout(function () { if (!o.menu.contains(document.activeElement) && document.activeElement !== o.button) self.toggleTimeOptions(kind, false); }, 0); });
      document.body.appendChild(o.menu);
    }
    window.addEventListener('pointerdown', function (e) { for (const kind of Object.keys(self.timeOptions)) { const o = self.timeOptions[kind]; if (!o.menu.contains(e.target) && !o.button.contains(e.target)) self.toggleTimeOptions(kind, false); } }, true);
    window.addEventListener('keydown', function (e) {
      const kind = Object.keys(self.timeOptions).find(function (k) { return !self.timeOptions[k].menu.classList.contains('off'); });
      if (!kind) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); self.toggleTimeOptions(kind, false, true); return; }
      const dd = self.timeOptions[kind].menu;
      if (dd.contains(document.activeElement) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) document.activeElement.click(); return; }
      if (!dd.contains(document.activeElement) || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const bs = Array.from(dd.querySelectorAll('button')), i = bs.indexOf(document.activeElement);
      bs[e.key === 'Home' ? 0 : e.key === 'End' ? bs.length - 1 : (i + (e.key === 'ArrowUp' ? -1 : 1) + bs.length) % bs.length].focus();
    }, true);
    this.brDock = h('div', { class: 'br-dock' }, this.opsDock, this.satDock);
    app.append(this.top, this.dock, this.scaleBar, this.layerPanel, this.legendCard, this.right, this.toolbar, this.bstack, this.feed, this.newsHost, this.brDock, this.tip, this.uitip, this.fxLayer, this.statsEl, this.screen);
    this.initTips();
    this.initPress();
    this.renderDock();
    this.viewportProbe = h('div', { class: 'viewport-insets', 'aria-hidden': 'true' });
    app.appendChild(this.viewportProbe);
    this.layoutHud();
    window.addEventListener('resize', function () { self.layoutHud(); });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', function () { self.layoutHud(); });
      window.visualViewport.addEventListener('scroll', function () { self.queueLayout(); });
    }
    this.right.addEventListener('focusin', function () { self.queueLayout(); });
    this.right.addEventListener('focusout', function () { self.queueLayout(); });
    // 只观察外框尺寸，不在每帧或每次文字更新时重新布局。
    if (window.ResizeObserver) {
      this.layoutObserver = new ResizeObserver(function () { self.queueLayout(); });
      for (const el of [this.top, this.toolbar, this.brDock, this.scaleBar, this.bstack, this.right, this.legendCard]) this.layoutObserver.observe(el);
    }
    CM.Settings.on(function (k) {
      if (k === 'mapView' && self.g()) self.applyMapView();
      if (k === 'renderStats' || k === 'scaleBar') { self.updateRenderStats(); self.updateScale(self.R); self.layoutHud(); }
      if (k === 'immersive') self.applyImmersive();
      if (k === 'detail' && self.g()) {
        self._fitKey = self._ecoT = null;
        self.updateTop();
        self.rerenderPage();
      }
      if (k === 'grid' || k === 'gridSnap') self.renderToolbar();
      if (k === 'uiScale') { self.layoutHud(); requestAnimationFrame(function () { self.renderToolbar(); }); }
      if (k === 'theme') { self.renderThemeBtns(); if (AX.enabled()) { self.renderDock(); if (self.stack.length) self.rerenderPage(); } }
      if (k === 'colorBlind') { self._toKey = null; self.renderToolOpts(); self.renderDock(); if (self.stack.length) self.rerenderPage(); }
    });
    this.renderThemeBtns();
  };
  // 消息与提示条（暂停提示、操作提示）位置固定（v2.3 玩家反馈：以前右侧面板滑入时整条向左挪）：
  // 右侧始终按面板宽度预留、宽度限制在预留之外，面板开合都不挡面板也不挪位置
  UI.prototype.placeFeed = function () {
    const f = this.feed; if (!f) return;
    if (this.compact()) { f.style.left = ''; f.style.maxWidth = ''; }
    else {
      const z = CM.Settings.scale();
      const rw = Math.max(368 * z, this.right ? this.right.getBoundingClientRect().width : 0) + 24 * z;
      // 左侧与右侧对称（居中于窗口）；教程时让开左上的引导卡片
      const dock = document.body.classList.contains('has-coach') ? 460 * z : rw, avail = window.innerWidth - rw - dock;
      f.style.left = ((dock + avail / 2) / z) + 'px';
      f.style.maxWidth = (Math.max(280, avail - 32) / z) + 'px';
    }
    // 剪报：贴在地图右下角，右侧面板打开时让开面板（短时出现的卡片，不盖住面板内容）；
    // 满意度入口在面板下沿之下（面板最低到窗口底部 100px 处），位置固定不动
    if (this.newsHost) { const zz = CM.Settings.scale(), op = this.right && !this.right.classList.contains('closed') && !this.right.classList.contains('hidden'), rx = ((op && window.innerWidth > 760 ? this.right.getBoundingClientRect().width + 24 : 14) / zz) + 'px'; this.newsHost.style.right = rx; }
    // 空间不足时收起重复的暂停提示；顶栏暂停/继续按钮仍保留，图层标题和选项不被覆盖。
    const chip = this.pauseChip, card = this.legendCard;
    if (chip) {
      chip.classList.remove('overlap');
      if (card && !card.classList.contains('hidden')) {
        const a = chip.getBoundingClientRect(), b = card.getBoundingClientRect();
        chip.classList.toggle('overlap', a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
      }
    }
    this.queueLayout();
  };
  UI.prototype.compact = function () {
    return matchMedia('(max-width: 760px), (max-width: 1024px) and (max-height: 520px) and (pointer: coarse)').matches;
  };
  // 软键盘和浏览器工具栏缩小的是可视视口，不一定是 innerHeight。
  UI.prototype.viewport = function () {
    const v = window.visualViewport, s = this.viewportProbe ? getComputedStyle(this.viewportProbe) : null;
    const x = v ? v.offsetLeft : 0, y = v ? v.offsetTop : 0, w = v ? v.width : innerWidth, h = v ? v.height : innerHeight;
    const pad = function (k) { return s ? parseFloat(s[k]) || 0 : 0; };
    return { x: x, y: y, w: w, h: h, left: x + pad('paddingLeft'), top: y + pad('paddingTop'), right: x + w - pad('paddingRight'), bottom: y + h - pad('paddingBottom') };
  };
  UI.prototype.queueLayout = function () {
    if (this._layoutFrame) return;
    const self = this;
    this._layoutFrame = requestAnimationFrame(function () { self._layoutFrame = 0; self.measureLayout(); if (self.layerPanelOpen()) self.placeLayerPanel(); });
  };
  UI.prototype.measureLayout = function () {
    const root = document.documentElement, v = this.viewport();
    this._tipViewport = v;
    const px = function (key, val) { const str = Math.round(val * 100) / 100 + 'px'; if (root.style.getPropertyValue(key) !== str) root.style.setProperty(key, str); };
    px('--view-top', v.y); px('--view-left', v.x); px('--view-width', v.w); px('--view-height', v.h);
    px('--view-bottom', Math.max(0, innerHeight - v.y - v.h)); px('--view-right', Math.max(0, innerWidth - v.x - v.w));
    if (this._tipBox && this.tip.classList.contains('on')) {
      this._tipBox.w = this.tip.offsetWidth; this._tipBox.h = this.tip.offsetHeight;
      this.placeTip(this.tools?.tagRect);
    }
    const active = document.activeElement;
    const typing = active && this.right.contains(active) && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && /^(text|search|number|email|url|tel|password)$/.test(active.type)));
    root.classList.toggle('panel-editing', !!(this.compact() && typing && (v.h < innerHeight - 120 || v.h < 420)));
    this.right.classList.toggle('short-body', this.compact() && this.rBody.clientHeight < 160);
    this.fitHud();
    const hud = this.top.getBoundingClientRect(), toolbar = this.toolbar.getBoundingClientRect();
    const visible = function (el) { return el && !el.classList.contains('hidden') && !el.classList.contains('closed') && el.getClientRects().length; };
    px('--mobile-hud-bottom', hud.bottom + 6);
    // 两组底栏放得下时并排；窄屏或界面放大时将 App 入口放到建设工具上方。
    // 全部使用实际像素测量，再由 CSS 抵消 zoom，避免固定偏移随语言和缩放失效。
    let controlsTop = toolbar.top;
    if (this.compact()) {
      const apps = this.brDock.getBoundingClientRect();
      const inline = toolbar.left - (v.left + 8 + apps.width) >= 8;
      const dockWidth = toolbar.left - v.left - apps.width - 24;
      root.classList.toggle('mobile-dock-inline', dockWidth >= 48 * CM.Settings.scale() && !!(visible(this.toolopts) || visible(this.draftbar)));
      px('--mobile-dock-width', Math.max(0, dockWidth));
      // 同一轮排版直接用目标位置。旋屏或调节缩放时，读回的 top 可能仍是上一帧的值，
      // 导致图层按钮在按下前又移动一行，触摸穿到地图上。
      const appBottom = inline ? v.bottom - 10 : toolbar.top - 8;
      px('--mobile-app-bottom', innerHeight - appBottom);
      if (visible(this.brDock) && apps.height) controlsTop = Math.min(controlsTop, appBottom - apps.height);
      px('--mobile-build-bottom', innerHeight - controlsTop + 8);
      const detailBottom = visible(this.bstack) && visible(this.draftbar) ? Math.min(controlsTop, this.draftbar.getBoundingClientRect().top) : controlsTop;
      px('--mobile-detail-bottom', innerHeight - detailBottom + 8);
      if (v.w > v.h) px('--mobile-time-bottom', this.top.firstElementChild.getBoundingClientRect().bottom + 6);
    } else if (visible(this.brDock)) controlsTop = Math.min(controlsTop, this.brDock.getBoundingClientRect().top);
    const follow = document.getElementById('followCard');
    if (document.body.classList.contains('following') && follow) {
      const top = follow.getBoundingClientRect().top;
      controlsTop = Math.min(controlsTop, top);
      const above = document.body.classList.contains('cinema') ? v.y : hud.bottom;
      CM.Follow.layout(follow.clientWidth, Math.min(innerHeight / 2, (above + top) / 2));
    }
    if (!document.body.classList.contains('following') && visible(this.bstack) && (visible(this.draftbar) || visible(this.toolopts))) controlsTop = Math.min(controlsTop, this.bstack.getBoundingClientRect().top);
    px('--mobile-controls-top', controlsTop);
    px('--mobile-panel-bottom', Math.max(0, innerHeight - controlsTop + 8));
    // 底部抽屉出现后，图层图例与教程只使用上方剩余空间。
    // 使用布局位置，避免抽屉入场动画的临时位移让地图控件占用抽屉空间。
    const panelTop = this.compact() && innerHeight >= innerWidth && visible(this.right) ? this.right.offsetTop * (CM.Settings.scale()) : controlsTop;
    const sidePanel = this.compact() && innerWidth > innerHeight && visible(this.right) ? this.right.getBoundingClientRect() : null;
    let sideBottom = panelTop;
    const z = CM.Settings.scale(), scaleEdge = Math.min(controlsTop, panelTop);
    const scaleWidth = Math.max(0, (sidePanel ? sidePanel.left : v.right) - v.left - 68 * z);
    const scaleTight = this.compact() && (scaleEdge - hud.bottom < 72 || scaleWidth < 80 || (document.getElementById('coach') && scaleEdge - hud.bottom < 220));
    root.classList.toggle('mobile-scale-tight', scaleTight);
    if (this.compact()) {
      px('--mobile-scale-bottom', innerHeight - scaleEdge + 8);
      px('--mobile-scale-right', sidePanel ? innerWidth - sidePanel.left + 8 : innerWidth - v.right + 8);
      px('--mobile-scale-width', scaleWidth);
      this._scaleMaxPx = scaleWidth;
      if (!scaleTight && visible(this.scaleBar)) sideBottom = scaleEdge - 16 - this.scaleBar.getBoundingClientRect().height;
    } else this._scaleMaxPx = null;
    px('--mobile-side-bottom', sideBottom);
    px('--mobile-left-width', sidePanel ? Math.max(0, sidePanel.left - v.left - 68 * (CM.Settings.scale())) : v.right - v.left);
    px('--mobile-feed-right', sidePanel ? innerWidth - sidePanel.left + 8 : innerWidth - v.right + 8);
    const coach = document.getElementById('coach');
    px('--mobile-legend-top', visible(coach) ? coach.getBoundingClientRect().bottom + 8 : hud.bottom + 6);
    let feedTop = hud.bottom + 6;
    for (const el of [document.getElementById('coach'), this.legendCard]) if (visible(el)) feedTop = Math.max(feedTop, el.getBoundingClientRect().bottom + 8);
    px('--mobile-feed-top', feedTop);
    px('--mobile-feed-height', Math.max(0, Math.min(v.h * .35, sideBottom - feedTop - 8)));
    const noticeLeft = v.left + 60 * (CM.Settings.scale()), noticeBottom = Math.min(controlsTop, sideBottom);
    px('--mobile-notice-left', noticeLeft);
    px('--mobile-notice-width', Math.max(0, (sidePanel ? sidePanel.left : v.right) - noticeLeft - 8));
    px('--mobile-notice-bottom', innerHeight - noticeBottom + 8);
    const noticeHeight = Math.max(0, noticeBottom - hud.bottom - 16);
    px('--mobile-notice-height', noticeHeight);
    root.classList.toggle('mobile-notice-tight', this.compact() && noticeHeight < 96);
    if (this.dropdown && this.dropdown._place) this.dropdown._place();
    if (this.searchEl && this.searchEl._place) this.searchEl._place();
    if (this.linePicker && this.linePicker.el._place) this.linePicker.el._place();
  };
  // 顶栏按有效宽度收起次要内容（界面放大时同样适用）
  UI.prototype.layoutHud = function () {
    this.closeTimeOptions(); this.unfoldMetrics();
    this.top.classList.remove('hud-rows');
    this.placeFeed();
    const w = window.innerWidth / (CM.Settings.scale());
    for (const b of [1540, 1400, 1260, 1080, 960, 820, 400, 360, 300]) this.top.classList.toggle('lt' + b, w < b);
    const expand = !this.compact() && w >= 1080;
    this.setTimeInline('speed', expand); this.setTimeInline('jump', expand);
    for (const k in this.pills) this.pills[k].el.classList.remove('squeezed');
    this.queueLayout();
  };
  // 指标栏放不下时，按优先级从低到高收起（经济 → 满意度 → 分担率 → 人口 → 拥堵）
  const METRIC_ORDER = ['money', 'econ', 'pop', 'share', 'cong'];
  UI.prototype.fitHud = function () {
    const m = this.top.querySelector('.cluster.metrics'); if (!m || !this.top.clientWidth) return;
    const over = function () { return m.scrollWidth > m.clientWidth + 1; };
    // 宽屏先展开，空间不足先折叠推进和倍速，保留资金栏与已有触屏布局。
    for (const kind of ['jump', 'speed']) {
      if (this.timeOptions[kind].inline && (over() || this.top.scrollWidth > this.top.clientWidth + 1 || !m.clientWidth)) this.setTimeInline(kind, false);
    }
    if (!m.clientWidth) return;
    // CSS 为窄屏隐藏的指标也进入「+N」，不能只收起溢出的可见指标。
    for (const k of ['econ', 'share', 'pop', 'cong']) {
      const el = this.pills[k].el;
      if (el.parentNode === m && !el.classList.contains('gone') && getComputedStyle(el).display === 'none') { el.dataset.fold = '1'; this.mMore.appendChild(el); }
    }
    if (over() || this.mMore.children.length) this.mFold.classList.remove('off');
    for (const k of ['econ', 'share', 'pop', 'cong']) {
      if (!over()) break;
      const el = this.pills[k].el; if (el.parentNode !== m || getComputedStyle(el).display === 'none') continue;
      el.dataset.fold = '1'; this.mMore.appendChild(el);
    }
    const folded = METRIC_ORDER.filter(function (k) { return this.pills[k].el.dataset.fold; }, this);
    for (const k of folded) this.mMore.appendChild(this.pills[k].el);
    const n = folded.filter(function (k) { return !this.pills[k].el.classList.contains('gone'); }, this).length;
    this.mFold.querySelector('.mf-n').textContent = '+' + n;
    this.mFold.classList.toggle('off', !n);
    // 窄窗口或放大界面时，至少给资金和折叠菜单留足一行。
    if (!this.compact() && over()) this.top.classList.add('hud-rows');
  };
  // 指标按钮（教程指引用）：被折叠进「+N」时指向折叠按钮或已展开的下拉框中的指标
  UI.prototype.metricEl = function (key) {
    const p = this.pills[key]; if (!p) return null;
    if (p.el.dataset.fold && this.mMore.classList.contains('off')) return this.mFold;
    return p.el;
  };
  UI.prototype.showHUD = function (on) {
    for (const el of [this.top, this.dock, this.scaleBar, this.right, this.toolbar, this.zoomCtl, this.feed, this.bstack, this.newsHost, this.satDock, this.opsDock]) {
      const inactive = !on || (el === this.right && el.classList.contains('closed'));
      if (inactive && el.contains(document.activeElement)) document.activeElement.blur();
      el.classList.toggle('hidden', !on);
      el.inert = inactive;
      el.setAttribute('aria-hidden', inactive ? 'true' : 'false');
    }
    if (!on) {
      if (this.voApp) this.voApp.close(null, true);   // 「地铁圈」App 随游戏界面一起收起
      if (this.opsApp) this.opsApp.close(null, true);
      this.closeTimeOptions();
      this.toggleLayerPanel(false);
      this.toggleMetricsMore(false);
      this.draftbar.classList.add('hidden'); this.legendCard.classList.add('hidden'); this.statsEl.classList.add('hidden');
      if (this.legendCard.contains(document.activeElement)) document.activeElement.blur();
      this.legendCard.inert = true; this.legendCard.setAttribute('aria-hidden', 'true');
    }
    else { this.renderDock(); const self = this; requestAnimationFrame(function () { self.renderToolbar(); }); }
    this.applyImmersive();
  };
  UI.prototype.toggleImmersive = function (on) { CM.Settings.set('immersive', on == null ? !CM.Settings.get('immersive') : !!on); };
  UI.prototype.applyImmersive = function () {
    const self = this, on = !!CM.Settings.get('immersive') && !!this.g() && !this.top.classList.contains('hidden'), was = document.body.classList.contains('cinema');
    if (!this.immExit) {
      this.immExit = h('button', { id: 'immExit', 'aria-label': '显示界面', onclick: function () { self.toggleImmersive(false); } }, ic('eye', 16), h('span', null, '显示界面'));
      this.immHintEl = h('div', { id: 'immHint', role: 'status' });
      document.getElementById('app').append(this.immExit, this.immHintEl);
    }
    document.body.classList.toggle('cinema', on);
    this.immExit.inert = !on;
    for (const el of [this.top, this.dock, this.right, this.toolbar, this.zoomCtl, this.feed, this.bstack, this.newsHost, this.satDock, this.legendCard, document.getElementById('coach')]) if (el && (on || was)) {
      const inactive = on || el.classList.contains('hidden') || (el === this.right && el.classList.contains('closed'));
      if (inactive && el.contains(document.activeElement)) document.activeElement.blur();
      el.inert = inactive; el.setAttribute('aria-hidden', inactive ? 'true' : 'false');
    }
    if (on === was) return;
    clearTimeout(this._immT);
    if (on) {
      this.setTooltip(null); this.toggleLayerPanel(false); this.closeTimeOptions(); this.toggleMetricsMore(false); this.closeMenu(); this.closeSearch();
      const k = CM.Keys.hint('ui.hideUI');
      this.immHintEl.textContent = '沉浸模式' + (k ? ' · 按 ' + k + ' 显示界面' : ' · 点右上角显示界面');
      if (CM.I18n) CM.I18n.localize(this.immHintEl);
      this.immHintEl.classList.add('on');
      this._immT = setTimeout(function () { self.immHintEl.classList.remove('on'); }, 2600);
    } else { this.immHintEl.classList.remove('on'); this.queueLayout(); }
  };
  // 界面提示：带 data-tip 的元素悬停时显示（可附快捷键），替代浏览器默认 title
  UI.prototype.initTips = function () {
    const tipEl = this.uitip;
    let cur = null, timer = null;
    const show = function (el) {
      // data-act：提示中的按键取自当前键位（设置中可自定义），优先于固定的 data-key
      const act = el.getAttribute('data-act');
      let key = el.getAttribute('data-key');
      if (act && CM.Keys) { const hk = CM.Keys.hint(act), pre = el.getAttribute('data-key-pre'); key = pre ? (hk ? pre + ' / ' + hk : pre) : hk; }
      tipEl.innerHTML = '';
      // 注意：原生 append(null) 会把 null 写成文字，没有快捷键时不能传 null
      // data-tip 已经是当前语言，切换语言时丢弃旧提示，避免二次翻译。
      tipEl.appendChild(h('span', { 'data-no-i18n': true }, el.getAttribute('data-tip')));
      if (key) tipEl.appendChild(h('kbd', null, key));
      tipEl.className = 'on';
      const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, hh = tipEl.offsetHeight, side = el.getAttribute('data-side');
      let x, y;
      if (side === 'right') { x = r.right + 10; y = r.top + r.height / 2 - hh / 2; tipEl.classList.add('s-right'); }
      else if (side === 'left') { x = r.left - w - 10; y = r.top + r.height / 2 - hh / 2; tipEl.classList.add('s-left'); }
      else {
        x = r.left + r.width / 2 - w / 2;
        const below = r.top < window.innerHeight / 2;
        y = below ? r.bottom + 9 : r.top - hh - 9;
        tipEl.classList.add(below ? 's-below' : 's-above');
      }
      tipEl.style.left = U.clamp(x, 6, window.innerWidth - w - 6) + 'px';
      tipEl.style.top = U.clamp(y, 6, window.innerHeight - hh - 6) + 'px';
    };
    const hide = function () { clearTimeout(timer); cur = null; tipEl.className = ''; };
    if (CM.I18n) CM.I18n.on(hide);
    document.addEventListener('pointerover', function (e) {
      const el = e.target.closest && e.target.closest('[data-tip]');
      if (el === cur) return;
      hide();
      if (!el || e.pointerType === 'touch') return;
      cur = el;
      timer = setTimeout(function () { if (cur === el && document.body.contains(el)) show(el); }, 380);
    });
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('pointerout', function (e) {
      if (!cur || (e.relatedTarget && cur.contains(e.relatedTarget))) return;
      // 指针下的子元素被刷新替换（数字、文字更新）时也会触发 pointerout：指针仍在原元素范围内就不隐藏（v2.3，修复提示闪烁）
      if (!e.relatedTarget && document.body.contains(cur)) { const r = cur.getBoundingClientRect(); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return; }
      hide();
    });
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
  };
  // 按下只改变外观。使用原生 click 确认操作，滑动、失焦与系统取消不触发波纹。
  UI.prototype.initPress = function () {
    const target = e => e.target.closest?.(PRESS_SEL);
    const enabled = b => b && !b.disabled && !b.closest('[inert],[aria-disabled="true"]');
    let down = null, swiped = null, pendingTap = null;
    const cancelTap = () => { pendingTap = null; };
    // WebView 在双指手势后偶尔只发送按下与抬起。仅补发地图工具栏上完整、原地的单指轻点。
    const recoverTap = (press, x, y) => {
      const b = press.b;
      pendingTap = press;
      setTimeout(() => {
        if (pendingTap !== press) return;
        pendingTap = null;
        if (this.blocking() || !enabled(b) || !b.isConnected || !b.contains(document.elementFromPoint(x,y))) return;
        swiped = b; // 下一次按下前拦截这次轻点迟到的原生 click。
        b.click();
      }, 80);
    };
    function release() {
      if (!down) return;
      down.b.classList.remove('cm-down');
      down = null;
    }
    function begin(b, id, x, y) {
      release();
      if (!enabled(b) || b.matches('.map-grip,.compass')) return;
      down = { b, id, x, y };
      b.classList.add('cm-down');
    }
    function track(e) {
      if (!down || e.pointerId !== down.id) return;
      if (e.pointerType === 'mouse') {
        if (target(e) !== down.b) release();
      } else if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) {
        if (down.b.closest('#hudTop,#toolbar,#buildStack,#dock,#mapPopup,#layerPanel,.br-dock')) swiped = down.b;
        release();
      }
    }
    document.addEventListener('pointerdown', e => {
      cancelTap();
      if (e.isPrimary === false || e.button !== 0) { if (down) down.recover = false; return; }
      swiped = null;
      begin(target(e), e.pointerId, e.clientX, e.clientY);
      if (down && e.pointerType === 'touch' && performance.now() - this.tools?.lastPinchEnd < 500 &&
          down.b.matches('#toolbar > button[data-act],#dock > button[data-act]')) {
        down.recover = true; down.start = e.timeStamp;
      }
    }, true);
    document.addEventListener('pointermove', track, {capture:true, passive:true});
    window.addEventListener('pointerup', e => {
      if (down?.id !== e.pointerId) return;
      track(e);
      if (down?.recover && e.timeStamp - down.start < 500 && down.b === target(e) && !this.blocking()) {
        recoverTap(down, e.clientX, e.clientY);
      }
      release();
    }, true);
    window.addEventListener('pointercancel', e => {
      cancelTap();
      if (down?.id === e.pointerId) release();
    }, true);
    document.addEventListener('keydown', e => {
      if (!e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'Enter' || e.key === ' ')) {
        const b = target(e);
        if (b?.matches('button:focus-visible')) begin(b, e.key);
      }
    }, true);
    document.addEventListener('keyup', e => { if (down?.id === e.key) release(); }, true);
    document.addEventListener('focusout', e => { if (down?.b === e.target) release(); }, true);
    const interrupt = () => { cancelTap(); release(); };
    window.addEventListener('blur', interrupt);
    document.addEventListener('visibilitychange', interrupt);
    document.addEventListener('click', e => {
      cancelTap();
      const b = target(e);
      if (!enabled(b)) return;
      if (b === swiped && e.detail > 0) {
        swiped = null; e.preventDefault(); e.stopImmediatePropagation(); return;
      }
      if (!e.isTrusted || CM.Settings.reducedMotion() || b.matches('.switch,.map-grip,.compass,[data-noripple]')) return;
      const r = b.getBoundingClientRect(), w = b.clientWidth, height = b.clientHeight;
      if (w < 10 || height < 10 || !r.width || !r.height) return;
      // 用本地坐标绘制，兼容界面缩放。键盘确认从中心扩散。
      const x = e.detail ? (e.clientX - r.left) * w / r.width : w / 2;
      const y = e.detail ? (e.clientY - r.top) * height / r.height : height / 2;
      const d = Math.min(400, Math.hypot(Math.max(x,w-x), Math.max(y,height-y)) * 2);
      let wrap = b.querySelector(':scope > .rip-wrap');
      if (!wrap) {
        if (getComputedStyle(b).position === 'static') b.classList.add('press-anchor');
        wrap = h('cm-ripple', { class:'rip-wrap', 'aria-hidden':'true' });
        b.appendChild(wrap);
      }
      const rp = h('span', { class:'ripple', style:{width:d+'px',height:d+'px',left:(x-d/2)+'px',top:(y-d/2)+'px'} });
      wrap.replaceChildren(rp);
      // 连点时旧定时器不能移除新一轮反馈，也不留下影响按钮文字布局的空节点。
      setTimeout(() => { if (rp.parentNode === wrap) wrap.remove(); }, 560);
    }, true);
    // 光标柔光（v2.1）：悬停的按钮 / 卡片记下光标位置，CSS 用它画一抹跟随的柔光；每帧最多更新一次
    const GLOW_SEL = '.btn, .start-btn, .mode-card, .map-mode, .msel-item';
    let glowEl = null, gx = 0, gy = 0, glowRaf = 0;
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch' || CM.Settings.reducedMotion()) return;
      const b = e.target.closest && e.target.closest(GLOW_SEL);
      if (!b) { glowEl = null; return; }
      glowEl = b; gx = e.clientX; gy = e.clientY;
      if (glowRaf) return;
      glowRaf = requestAnimationFrame(function () {
        glowRaf = 0; if (!glowEl) return;
        const r = glowEl.getBoundingClientRect();
        glowEl.style.setProperty('--mx', (gx - r.left).toFixed(0) + 'px'); glowEl.style.setProperty('--my', (gy - r.top).toFixed(0) + 'px');
      });
    }, { passive: true });
  };
  UI.prototype.blocking = function (camera) {
    return this._cityTransition === 'exit' || (!this._cityIris && !this.screen.classList.contains('hidden')) || !this.statsEl.classList.contains('hidden') || !!this.voApp || !!this.opsApp || !!(CM.NetMap && CM.NetMap.isOpen()) || !!(this.g() && (this.g().jumping || (!camera && this.g().pending)));
  };
  // App 是模态窗口；Tab 不进入背景 HUD，内层对话框先处理键盘。
  UI.prototype.appKey = function (e, app, close) {
    if (e.key !== 'Tab' && e.key !== 'Escape') return;
    if (!this.screen.classList.contains('hidden') || Array.from(document.querySelectorAll('.qpop,.dropdown,.dd-pop')).some(function (p) { return !app.contains(p) && p.getClientRects().length; })) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    const items = Array.from(app.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href],[tabindex="0"]')).filter(function (el) { return el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]'); });
    const active = document.activeElement, first = items[0], last = items[items.length - 1];
    if (!first) { e.preventDefault(); app.focus(); }
    else if (e.shiftKey && (active === first || active === app || !app.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !app.contains(active))) { e.preventDefault(); first.focus(); }
  };
  UI.prototype.celebrationBlocked = function () {
    return this.blocking() || (this.compact() && (!this.right.classList.contains('closed') || !this.legendCard.classList.contains('hidden') || this.layerPanelOpen() || !!this.searchEl || !!this.dropdown || !!this.linePicker || !!document.getElementById('coach') || !!document.getElementById('followCard') || !!(this.g() && this.g().draft)));
  };

  // ======================== 游戏接入 ========================
  UI.prototype.attachGame = function (g) {
    this._hudFormat = null;
    this.pills.money.v._tw = this.pills.pop.v._tw = null;
    this._todoCnt = null;
    this._opsYm = null; this._opsDaily = null;
    const self = this;
    this.toggleLayerPanel(false);
    this._tot = null; this._totCity = null; this._congT = 0;
    this.clearCelebrations(); this.clearToasts(); this._nav = null;
    this.selection = null; this.stack = []; this.closePanel(true);
    this.layer = 'none'; this.R.layer = 'none'; this.renderDock();
    if (this.opsApp) this.opsApp.close(null, true);
    g.on('toast', function (t) {
      // 首批车型与制式同年开放时合并提醒，具体车型仍保留在城市纪事里。
      if (t.models && CM.SpecialTransit?.opening(g)) return;
      const go = function (tab) { return function () { self.taskTab = tab; self.openPage('tasks', tab, { root: true }); }; };
      if (t.ppp && t.kind === 'good') snd('contract');
      self.toast(t.text, t.kind, t.offer ? { label: '查看挑战', fn: go('ppp') } : (t.ppp ? { label: '查看合同', fn: go('ppp') } : (t.fleet ? { label: '列车运营', fn: function () { self.openObj('line', t.fleet, 'ops'); } } : (t.models ? { label: '查看车型', fn: function () { self.openPage('fleet', null, { root: true }); } } : (t.fare ? { label: '调整票价', fn: function () { self.openOpsApp('fare'); } } : undefined)))));
    });
    // 车队变化（v2.5）：正在看的线路页与车队页随之刷新
    g.on('archaeo', function (a) { self.showArchaeo(a); });
    g.on('fleet', function () {
      if (g.draft) self.renderDraftbar();
      const top = self.stack[self.stack.length - 1];
      if (top && top.kind === 'build') self.refreshObjectPage();
      else if (top && (top.kind === 'line' || top.kind === 'fleet')) self.rerenderPage();
      if (self.opsApp) self.opsApp.refresh();
    });
    g.on('draft', function (reason) { if(g.tutorial?.qw===1&&!g.tutorial.dismissed){g.touch();self.markUnsaved();self.scheduleAutosave();} self.lastDraftChange = performance.now(); self.tools.syncDraft(g.draft ? reason : 'closed'); self.syncSelection(); self.renderDraftbar(); self.renderToolOpts(); self.refreshObjectPage(); if (self.opsApp) self.opsApp.refresh(); });
    g.on('draftLive', function () { self.lastDraftChange = performance.now(); });
    g.on('prediction', function () { self.refreshPrediction(); self.renderDraftbar(); });
    g.on('network', function () { self.markUnsaved(); self.rerenderPage(); });
    g.on('tasksUpdated', function () { self.markUnsaved(); if (self.stack.length) self.rerenderPage(); });
    g.on('trafficImpact', function () { self.markUnsaved(); if (self.stack.length) self.rerenderPage(); if (CM.Tutorial && CM.Tutorial.onImpact && CM.Tutorial.onImpact()) return; self.toast('本次建设的效果报告已生成', 'info', { label: '查看报告', fn: function () { self.openPage('impact', null, { root: true }); } }); });
    g.on('finance', function () { self.markUnsaved(); self.rerenderPage(); self.scheduleAutosave(); });
    g.on('month', function () { if (g.clock.m === 1) CM.SpecialTransit?.notify(g, self); });
    g.on('month', function () { self.markUnsaved(); if (!g.jumping) { self.rerenderPage(); self.scheduleAutosave(); if (g.speed > 0) snd('month'); } });   // 跳月期间页面被推进卡片盖住，结束时统一刷新（v2.6）
    g.on('month', function () { if (CM.OpsAlerts) { try { CM.OpsAlerts.record(g); } catch (e) { console.error(e); } } });
    g.on('network', function () { self.updateOpsDock(); });
    g.on('autosave', function () { self.scheduleAutosave(); });
    g.on('failed', function (f) { if (!g.jumping) { snd('fail'); self.showFailure(f); } });
    g.on('settlementError', function () {
      clearTimeout(self._autoT);
      self.markUnsaved();
      self.scheduleAutosave();
      CM.Sound?.endJump(true);
      self.showSettlementError();
    });
    g.on('jump', function (jump) { CM.Sound?.beginJump(jump.months); self.showJump(); });
    g.on('jumpProgress', function (p) { self.updateJump(p); });
    g.on('settlementRollback', function () { self.R.setGame(g); CM.agents.reset(); });
    g.on('jumpDone', function (r) {
      self.closeScreen();
      self.scheduleAutosave();
      CM.Sound?.endJump(!!r.failed);
      if (r.failed) {
        if (r.after) self.lastReport = r;
        self.showFailure(r.failed);
      } else if (r.after) self.showJumpResult(r);
      else self.toast('时间推进完成', 'good');
    });
    g.on('speed', function () { self.renderToolbar(); });
    // 里程碑：消息提示；重大节点弹出庆祝横幅（跳月 / 跳年期间只记录）
    // 乘客之声：每月结算与建设效果更新后重新生成反馈（结果按月份与线网缓存）
    const voGen = function () { if (CM.Voices && !g.jumping && CM.game === g) { try { CM.Voices.generate(g); } catch (e) { console.error(e); } if (self.voApp) self.voApp.refresh(); } };
    g.on('month', voGen); g.on('trafficImpact', voGen); g.on('jumpDone', voGen);
    g.on('milestone', function (r) {
      if (g.jumping) return;
      const c = CM.Milestones.CAT[r.cat] || {};
      if (r.big) { snd('fanfare'); self.celebrate('里程碑：' + r.title, r.desc || '', c.color); }
      else self.toast('里程碑：' + r.title, 'good');
    });
    g.on('event', function (e) {
      if (g.jumping) return; // 事件已写入推进报告，避免结算时集中叠响。
      if (e.tag === '任务' && e.title.indexOf('任务完成') === 0) { snd('fanfare'); self.celebrate(e.title.replace(/^任务完成[:：]?\s*/, '任务完成：'), e.desc || '', '#f0a72b'); }
      else if (e.title.indexOf('新区域开放') === 0) {
        snd('unlock');
        const name = e.title.replace('新区域开放：', '');
        const rg = g.city.regions.find(function (r) { return r.name === name; });
        if (rg && rg.cx != null) self.R.addFx('region', rg.cx, rg.cy, { name: name });
      }
    });
    clearTimeout(this._autoT);
    this.save = { state: 'none', at: null, msg: '' };
    this.lastAuto = performance.now();
    this.showHUD(true);
    this.renderToolbar();
    this.renderDraftbar();
    this.tick(0, true);
  };

  // ======================== 每帧 ========================
  UI.prototype.tick = function (dt, force) {
    const g = this.g(); if (!g) return;
    if (CM.Quick) CM.Quick.tick();
    if (this._celebrationActive || this._celebrationQueue.length) {
      if (this.celebrationBlocked()) {
        const active = this._celebrationActive;
        if (active) {
          clearTimeout(this._celebrationTimer); clearTimeout(this._celebrationExitTimer);
          if (!active.closing) this._celebrationQueue.unshift(active.item);
          active.box.remove(); this._celebrationActive = null;
        }
      } else this.showNextCelebration();
    }
    const now = performance.now();
    if (force || now - this.lastTick > 250) {
      this.lastTick = now;
      if (this._serviceFlow) this._serviceFlow();
      if (this._overviewFlow?.size) for (const [panel, view] of this._overviewFlow) {
        if (panel.isConnected && panel.open) view.refresh(panel);
        else this._overviewFlow.delete(panel);
      }
      this.updateTop();
      if (this.pageDailyStale && !g.model.dailyStale && this.stack.length) {
        const a = document.activeElement;
        if (a && this.rBody.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) this._pendingRefresh = true;
        else this.rerenderPage();
      }
      for (const f of this.live) { try { f(); } catch (e) { /* 页面已变化 */ } }
      if (CM.Stats && CM.Stats.isOpen()) CM.Stats.tick();
    }
    if (force || now - this.lastSlow > 1000) {
      this.lastSlow = now;
      this.updateBanner();
      this.renderDraftbar();
      if (now - this.lastAuto > 5 * 60 * 1000 && this.save.state !== 'saving' && !this.isSaved() && CM.Settings.get('autosave')) this.doAutosave(false, true);
    }
    const d = g.draft;
    if (d && (d.pred.state === 'idle' || d.pred.state === 'stale') && !this.tools.drag && this.lastDraftChange && now - this.lastDraftChange > 1200 && d.autoVer !== d.ver && !g.jumping && !g.pending) {
      d.autoVer = d.ver;
      const ev = g.draftEval();
      if (ev && ev.changed) g.requestPrediction();
    }
  };
  UI.prototype.updateCompass = function (R) {
    const el = this.compass; if (!el || !el.firstChild) return;
    const on = R.is3D(), deg = on ? Math.round(R.v3.yawR * 360 / Math.PI) / 2 : 0;
    if (on !== this._cmpOn) { this._cmpOn = on; el.setAttribute('data-tip', on ? '视角复位：回到全图，转回正北并恢复默认俯仰 · 右键拖动或拖动指南针调整视角' : '视角复位：回到全图'); }
    if (deg !== this._cmpDeg) { this._cmpDeg = deg; el.firstChild.style.transform = 'rotate(' + deg + 'deg)'; }
  };
  UI.prototype.drawOverlay = function (ctx, R) {
    if (R.game?.tutorial) CM.Tutorial?.draw?.(ctx, R);
    if(CM.MobilityUI) CM.MobilityUI.draw(this,ctx,R);
    if(CM.DevelopmentNeeds) CM.DevelopmentNeeds.draw(ctx,R,this);
    const flow = this.roadFlow;
    if (flow && this.g()?.model.road.links[flow.link.id] === flow.link && this.g().model.settled) flow.draw(ctx, R, flow);
    this.tools.drawOverlay(ctx, R); if (this.tools.tagRect || this.tools.tagPrev) this.placeTip(this.tools.tagRect); if (CM.Corp) CM.Corp.drawOverlay(ctx, R, this); this.updateScale(R); this.updateCompass(R); };
  // 比例尺：画面中心横向 100 px 对应的地面距离，长度取 1-2-5 序列里不超过约 120 px 的最大值；只在内容变化时写入
  const SCALE_M = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  UI.prototype.updateRenderStats = function () {
    const s = this.R.stats;
    if (!CM.Settings.get('renderStats') && !this.renderMeter.firstChild) return;
    this.renderMeter.textContent = CM.Settings.get('renderStats') && s.width
      ? (s.backend ? s.backend + ' · ' : '') + s.width + ' × ' + s.height + '\n' + (s.fps ? Math.round(s.fps) + ' FPS · P95 ' + Math.round(s.p95Ms) + ' ms' : '…')
      : '';
  };
  UI.prototype.updateScale = function (R) {
    const el = this.scaleBar; if (!el) return;
    const on = CM.Settings.get('scaleBar') !== false, stats = CM.Settings.get('renderStats');
    if (on !== this._sbOn || stats !== this._statsOn) {
      this._sbOn = on; this._statsOn = stats;
      el.classList.toggle('sb-off', !on);
      el.style.display = on || stats ? '' : 'none';
    }
    if (!on) return;
    const cx = R.w / 2, cy = R.h / 2, a = R.unproject(cx - 50, cy, 0), b = R.unproject(cx + 50, cy, 0), zm = CM.Settings.scale();
    const mpp = U.dist(a.x, a.y, b.x, b.y) * CFG.CELL_M / 100 * zm;
    if (!(mpp > 0) || !isFinite(mpp)) return;
    const maxWidth = this._scaleMaxPx == null ? 120 : Math.min(120, this._scaleMaxPx / zm);
    let L = SCALE_M[0]; for (const s of SCALE_M) { if (s / mpp <= maxWidth) L = s; else break; }
    const w = Math.round(L / mpp), txt = L < 1000 ? L + ' m' : (L / 1000) + ' km', grid = CM.Grid && CM.Grid.on() ? '网格一格 ' + CM.Grid.stepText(R) : '';
    if (w !== this._sbW) { this._sbW = w; el.children[1].style.width = w + 'px'; }
    if (txt !== this._sbT) { this._sbT = txt; el.children[0].textContent = txt; }
    if (grid !== this._sbG) { this._sbG = grid; el.children[2].textContent = grid; el.children[2].hidden = !grid; if (CM.I18n) CM.I18n.localize(el.children[2]); }
  };


  // 只在内容变化时写入（v2.3）：每帧重写会替换指针下的子节点，悬停提示与样式随之闪烁
  const setH = function (el, html) { if (el._h !== html) { el._h = html; el.innerHTML = html; } };
  const setT = function (el, text) { if (el._t !== text) { el._t = text; el.textContent = text; } };
  UI.prototype.updateTop = function () {
    const g = this.g(), c = this.pills, d = g.model.daily || {};
    // 数值相同也可能换了语言、币制或游戏模式，旧的数字动画不能写回新界面。
    const free = g.econ.isFree(), money = CFG.money, lang = CM.I18n?.get() || 'zh-CN';
    const prevFormat = this._hudFormat;
    if (!prevFormat || prevFormat.lang !== lang || prevFormat.code !== money?.code || prevFormat.div !== money?.div || prevFormat.free !== free) {
      this._hudFormat = {lang, code:money?.code, div:money?.div, free};
      this._funds = this._popShown = this._fitKey = null;
      c.pop.v._tw = c.money.v._tw = c.money.v._h = null;
      c.money.v.className = 'v';
    }
    const W = g.model.weights(g.clock.minute);
    const per = CFG.periods[g.model.hourPeriod[Math.floor(g.clock.minute / 60) % 24]];
    setH(c.date.v, U.esc(g.clock.y + '年' + g.clock.m + '月' + g.clock.d + '日') + ' <small>' + U.fmtClock(g.clock.minute) + '</small>');
    const status = g.pending ? '正在结算' : (g.clockWaitingForTraffic() ? '客流计算中…' : '');
    c.date.el.classList.toggle('busy', !!status);
    setT(c.date.k, status || UI.weekdayName(g.clock) + ' · ' + per.name);
    c.date.el.setAttribute('data-tip', g.stageName() + ' · 点击查看日期、时段与城市发展');
    const rg = this.dayRing, frac = (g.clock.minute % 1440) / 1440;
    rg.arc.setAttribute('stroke-dashoffset', String(rg.C * (1 - frac)));
    const night = g.clock.minute < 360 || g.clock.minute >= 1140;
    if (night !== rg.night) { rg.night = night; rg.ico.innerHTML = night ? I.moon : I.sun; rg.el.classList.toggle('night', night); }
    if (free) setH(c.money.v, '∞ <small>自由建造</small>');
    else {
      const f = g.econ.funds;
      if (this._funds != null && Math.abs(f - this._funds) >= 300) this.moneyFloat(f - this._funds);
      this.tweenNum(c.money.v, this._funds == null ? f : this._funds, f, function (x) { return U.fmtMoney(x); });
      this._funds = f;
      c.money.v.className = 'v' + (f < 0 ? ' bad' : '');
    }
    const tot = this._tot && this._totCity === g.city && this._totVer === g.city.version ? this._tot : (this._tot = g.city.totals(), this._totCity = g.city, this._totVer = g.city.version, this._tot);
    this.tweenNum(c.pop.v, this._popShown == null ? tot.pop : this._popShown, tot.pop, U.fmtPeople);
    this._popShown = tot.pop;
    const hist = g.history, prev = hist.length > 1 ? hist[hist.length - 2] : null;
    const trend = function (cur, old, betterUp, pct) {
      if (old == null || !isFinite(old)) return '';
      const dlt = cur - old;
      if (Math.abs(dlt) < (pct ? 0.0005 : 0.005)) return '';
      return '<span class="trend ' + ((betterUp ? dlt > 0 : dlt < 0) ? 'good' : 'bad') + '">' + (dlt > 0 ? '▲' : '▼') + '</span>';
    };
    setH(c.share.v, U.fmtPct(d.metroShare || 0) + ' ' + trend(d.metroShare || 0, prev && prev.share, true, true));
    if (!this._congT || performance.now() - this._congT > 900) { this._congT = performance.now(); this._cong = g.model.cityCongAt(W); }
    const cg = this._cong,congLevel=CM.Model.congestionLevel(cg);
    setH(c.cong.v, cg.toFixed(2) + ' <small>' + CM.Model.congestionNames[congLevel] + '</small>');
    c.cong.badge.className = 'badge ' + ['b-green', 'b-gold', 'b-orange', 'b-red'][congLevel];
    // 城市经济：最近一年的实际增速（尚无完整年度时为本年预测）与经济环境；教程等未启用的地图不显示
    const hasEco = CM.Settings.get('detail') === 'pro' && !!(g.macro && CM.Macro);
    c.econ.el.classList.toggle('gone', !hasEco);
    if (hasEco && (!this._ecoT || performance.now() - this._ecoT > 1500 || this._ecoRev !== g.macro.rec.length)) {
      this._ecoT = performance.now(); this._ecoRev = g.macro.rec.length;
      const mv = CM.Macro.view(g), L = mv.last, gr = L && L.growth != null ? L.growth : mv.fc.growth;
      c.econ.v.innerHTML = U.esc(gr == null ? '—' : UI.pctS(gr)) + ' <small>' + U.esc(mv.env.label) + '</small>';
      c.econ.k.textContent = L && L.growth != null ? L.y + ' 年实际增长' : '本年预测增长';
      c.econ.badge.className = 'badge ' + (mv.env.cls === 'good' ? 'b-green' : (mv.env.cls === 'bad' ? 'b-red' : (mv.env.cls === 'warn' ? 'b-orange' : 'b-violet')));
      c.econ.el.setAttribute('data-tip', '城市经济：' + mv.env.label + ' · ' + (L ? L.y + ' 年 GDP ' + UI.fmtBig(L.nom) : '本年 GDP 预测 ' + UI.fmtBig(mv.fc.nom)) + ' · 点击查看');
    }
    const sat = g.econ.sat;
    setH(c.sat.v, Math.round(sat) + ' ' + trend(sat, prev && prev.sat, true));
    const sk = sat >= 60 ? 'smile' : (sat >= 40 ? 'meh' : 'frown');
    if (c.sat.ico !== sk) { c.sat.ico = sk; c.sat.badge.className = 'badge ' + (sk === 'smile' ? 'b-green' : (sk === 'meh' ? 'b-orange' : 'b-red')); c.sat.badge.innerHTML = ''; c.sat.badge.appendChild(ic(sk)); }
    if (CM.Voices && this.updateSatDock) this.updateSatDock(g);
    if (this.layer==='fac' && CM.Life?.enabled() && !g.jumping && this._facilityKey!==g.model.fn?.key && !this.legendCard.contains(document.activeElement)) this.renderDock();
    if (this.tickOps) this.tickOps(g);
    if (this.layer === 'bgt' && !this.legendCard.contains(document.activeElement)) {
      const prev = this._bgLegend, key = this.R.layerOpt.bgK + ':' + this.R.layerOpt.bgDt;
      if (!prev || prev.city !== g.city.uid || prev.daily !== g.model.bgDaily || prev.month !== g.ym() || prev.net !== g.compiled || prev.key !== key) {
        this._bgLegend = { city: g.city.uid, daily: g.model.bgDaily, month: g.ym(), net: g.compiled, key: key };
        this.renderDock();
      }
    }
    if (this.layer === 'tod' && this.R.layerOpt.todMode === 'rev' && this._revenueLegend !== this.R.stationRevenue() && !this.legendCard.contains(document.activeElement)) this.renderDock();
    const trackedCount = CM.DevelopmentUI.updateHUD(this, g);
    const todo = CM.Todo.count(g, this), n = todo.n || trackedCount;
    if (this.taskCnt.textContent !== String(n)) this.taskCnt.textContent = n;
    this.taskCnt.dataset.level = todo.n ? (todo.urgent ? 'urgent' : 'warn') : 'active';
    this.taskCnt.style.display = n ? '' : 'none';
    const s = this.save;
    this.hbtns.menu.classList.toggle('warn-dot', s.state === 'error');
    // 存档状态：保存中在菜单按钮上显示脉动小点；悬停提示注明是否已保存
    this.hbtns.menu.classList.toggle('saving-dot', s.state === 'saving');
    const mt = '菜单 · ' + this.saveStatusText();
    if (mt !== this._menuTip) { this._menuTip = mt; this.hbtns.menu.setAttribute('data-tip', mt); }
    this.pauseChip.classList.toggle('hidden', !(g.speed === 0 && !g.jumping && this.screen.classList.contains('hidden')));
    const metrics = this.top.querySelector('.cluster.metrics');
    if (metrics && !this._metricsObserver && typeof ResizeObserver === 'function') {
      this._metricsObserver = new ResizeObserver(() => { this._fitKey = null; });
      this._metricsObserver.observe(this.top);
      this._metricsObserver.observe(metrics);
    }
    const fitKey = [this.top.className, CM.Settings.scale(), document.documentElement.lang, ...METRIC_ORDER.map(function (k) {
      return c[k].v.textContent.length + ':' + c[k].el.classList.contains('gone');
    })].join('|');
    if (fitKey !== this._fitKey) { this._fitKey = fitKey; this.fitHud(); }
    const top = this.stack[this.stack.length - 1];
    for (const k in c) {
      const kind = k === 'money' || k === 'econ' ? 'finance' : (k === 'date' ? 'date' : 'metric');
      let on = !!top && top.kind === kind && (kind !== 'metric' || top.id === k);
      if (on && kind === 'finance') on = (top.id === 'econ') === (k === 'econ');
      c[k].el.classList.toggle('on', on);
    }
    this.mFold.classList.toggle('has-on', !!this.mMore.querySelector('.pill.on'));
    this.hbtns.tasks.classList.toggle('on', !!top && top.kind === 'tasks');
  };
  // 存档状态：注明已保存的是哪个游戏时刻，避免把旧快照当作当前进度
  UI.prototype.saveStatusText = function () {
    const s = this.save;
    const at = s.clock ? s.clock.y + '年' + s.clock.m + '月' + s.clock.d + '日 ' + U.fmtClock(s.clock.minute) : '';
    if (s.state === 'saving') return '保存中…';
    if (s.state === 'error') return '保存失败';
    if (this.isSaved()) return '已保存（游戏时间 ' + at + '）';
    if (s.clock) return '有未保存的进度（上次保存：' + at + '）';
    return '尚未保存';
  };
  // 数字滚动：数值变化时在约 0.45 秒内平滑过渡
  UI.prototype.tweenNum = function (el, from, to, fmt) {
    if (el._tw && el._tw.to === to) return;
    if (from === to || CM.Settings.reducedMotion() || Math.abs(to - from) < Math.abs(to) * 0.0005) { el._tw = { to: to }; el.textContent = fmt(to); return; }
    const t0 = performance.now(), tw = el._tw = { to: to };
    const step = function (t) {
      if (el._tw !== tw) return;
      const k = Math.min(1, (t - t0) / 450), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  // 资金变化飘字（拨款、建设扣费等较大变化）
  UI.prototype.moneyFloat = function (d) {
    const g = this.g();
    if (!g || g.jumping || CM.Settings.reducedMotion()) return;
    const r = this.pills.money.el.getBoundingClientRect();
    const el = h('div', { class: 'floater ' + (d > 0 ? 'good' : 'bad'), style: { left: (r.left + r.width / 2) + 'px', top: (r.bottom - 6) + 'px' } }, (d > 0 ? '+' : '−') + U.fmtMoney(Math.abs(d)));
    this.fxLayer.appendChild(el);
    this.pills.money.el.classList.remove('flash-good', 'flash-bad'); void this.pills.money.el.offsetWidth;
    this.pills.money.el.classList.add(d > 0 ? 'flash-good' : 'flash-bad');
    if (d > 0) snd('coin');
    setTimeout(function () { el.remove(); }, 1700);
  };
  // 同时触发的开通和任务依次展示，退出动画结束后再显示下一条。
  UI.prototype.clearCelebrations = function () {
    clearTimeout(this._celebrationTimer); clearTimeout(this._celebrationExitTimer);
    if (this._celebrationActive) this._celebrationActive.box.remove();
    this._celebrationActive = null; this._celebrationQueue.length = 0;
  };
  UI.prototype.celebrate = function (title, sub, color) {
    const item = { title: String(title || ''), sub: String(sub || ''), color: color };
    const same = function (o) { return o.title === item.title && o.sub === item.sub && o.color === item.color; };
    if ((this._celebrationActive && same(this._celebrationActive.item)) || this._celebrationQueue.some(same)) return;
    this._celebrationQueue.push(item);
    this.showNextCelebration();
    const count = this._celebrationActive && this._celebrationActive.box.querySelector('.celebrate-count');
    if (count) { count.hidden = !this._celebrationQueue.length; count.textContent = '另有 ' + this._celebrationQueue.length + ' 条'; }
  };
  UI.prototype.dismissCelebration = function () {
    const self = this, active = this._celebrationActive;
    if (!active || active.closing) return;
    clearTimeout(this._celebrationTimer); active.closing = true; active.box.classList.add('out');
    this._celebrationExitTimer = setTimeout(function () {
      if (self._celebrationActive !== active) return;
      active.box.remove(); self._celebrationActive = null; self.showNextCelebration(); self.pumpToasts();
    }, CM.Settings.reducedMotion() ? 0 : 350);
  };
  UI.prototype.showNextCelebration = function () {
    if (this._celebrationActive || !this._celebrationQueue.length || this.celebrationBlocked()) return;
    this._activeToast?.close(false);
    const self = this, item = this._celebrationQueue.shift(), title = item.title, sub = item.sub, color = item.color;
    const rm = CM.Settings.reducedMotion() || item.shown;
    const count = h('span', { class: 'celebrate-count', hidden: !this._celebrationQueue.length }, '另有 ' + this._celebrationQueue.length + ' 条');
    const box = h('div', { class: 'celebrate' }, h('div', { class: 'ribbon', style: { '--c': color || 'var(--accent)' } },
      h('span', { class: 'medal', 'aria-hidden': 'true' }, ic('trophy')),
      h('div', { class: 'celebrate-copy', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, h('div', { class: 't' }, title), sub ? h('div', { class: 's' }, sub) : null, count),
      h('button', { class: 'hbtn celebrate-close', 'aria-label': '关闭当前提示', title: '关闭当前提示，继续下一条', onclick: function () { self.dismissCelebration(); } }, ic('close'))));
    this._celebrationActive = { box: box, item: item, closing: false };
    if (!rm) {
      const cols = [color || '#2f6fb6', '#f0a72b', '#16a085', '#e84393', '#6c5ce7', '#e2382e'];
      for (let k = 0; k < 46; k++) {
        const p = h('i', { class: 'confetti' });
        p.style.left = (50 + (Math.random() - 0.5) * 70) + '%';
        p.style.background = cols[k % cols.length];
        p.style.setProperty('--dx', ((Math.random() - 0.5) * 260).toFixed(0) + 'px');
        p.style.setProperty('--rot', (Math.random() * 720 - 360).toFixed(0) + 'deg');
        p.style.animationDelay = (Math.random() * 0.35).toFixed(2) + 's';
        p.style.animationDuration = (1.6 + Math.random() * 1.1).toFixed(2) + 's';
        box.appendChild(p);
      }
    }
    this.fxLayer.appendChild(box);
    if (!item.shown) snd('celebrate');
    item.shown = true;
    this._celebrationTimer = setTimeout(function () { self.dismissCelebration(); }, Math.min(7000, Math.max(3800, (title.length + sub.length) * 70)));
  };

  UI.prototype.clearHist = function () {
    this._histQ = []; this._phaseQ = [];
    if (this.histHost) this.histHost.innerHTML = '';
    if (this.newsHost) this.newsHost.innerHTML = '';
  };
  UI.prototype.flushHist = function () {
    const g = this.g(); if (!g || g.jumping || this.blocking() || this.celebrationBlocked() || !this._histQ) return;
    if (this._phaseQ.length) { const er = this._phaseQ[this._phaseQ.length - 1]; this._phaseQ.length = 0; this.showPhaseBanner(er); }
    if (!this._histQ.length) return;
    // 跳月 / 跳年后一次到来的多条事件合成一份「本期要闻」
    if (this._histQ.length > 2) { this.showHistDigest(this._histQ.splice(0)); return; }
    while (this._histQ.length && this.newsHost.querySelectorAll('.news-card').length < 2) this.showHistCard(this._histQ.shift());
  };
  // 卡片的停留、悬停暂停与退出
  UI.prototype.histLife = function (box, ms) {
    const self = this; let left = ms, t0 = performance.now(), timer = null;
    const close = function () { if (box.classList.contains('out')) return; clearTimeout(timer); box.classList.add('out'); setTimeout(function () { box.remove(); self.flushHist(); }, CM.Settings.reducedMotion() ? 0 : 380); };
    const run = function () { t0 = performance.now(); timer = setTimeout(close, left); box.style.setProperty('--life-play', 'running'); };
    box.addEventListener('pointerenter', function () { clearTimeout(timer); left -= performance.now() - t0; box.style.setProperty('--life-play', 'paused'); });
    box.addEventListener('pointerleave', run);
    box.style.setProperty('--life', ms + 'ms');
    run();
    return close;
  };
  UI.prototype.showPhaseBanner = function (er) {
    const self = this, E = CM.Eras; if (!E || !er || !er.era) return;
    const L = E.list(), k = L.indexOf(er.era), e = er.era, to = E.endOf(k);
    for (const old of this.histHost.querySelectorAll('.phase-banner')) old.remove();
    // 展望：背景中「估算 / 模拟」的第一句；上一阶段的结果：人口、岗位、新开发用地与地铁
    const en = CM.I18n && CM.I18n.get() === 'en';
    const outlook = en ? (CM.I18n.text(String(e.summary || '')).split(/Estimated: |Simulated: |Fictional: /)[1] || '').split(/\.\s/)[0].replace(/\.$/, '')
      : (String(e.summary || '').split(/估算：|模拟：|虚构：/)[1] || '').split('。')[0];
    let prev = null;
    if (er.prev && er.prev.start && er.prev.end) {
      const a = er.prev.start, b = er.prev.end, pe = E.byId(er.prev.id), pc = function (x, y) { return x > 0 ? U.fmtSigned(Math.round((y / x - 1) * 100), 0) + '%' : '—'; };
      const bits = ['人口 ' + pc(a.pop, b.pop), '岗位 ' + pc(a.jobs, b.jobs)];
      if (a.dev != null && b.dev != null) bits.push('新开发用地 ' + U.fmtSigned(Math.round((b.dev - a.dev) * CFG.CELL_M * CFG.CELL_M / 1e5) / 10, 1) + ' km²');
      bits.push(b.km > 0 ? '地铁 ' + U.fmtNum(b.km, 0) + ' km' : '尚无地铁');
      prev = '「' + (pe ? pe.name : '上一阶段') + '」' + bits.join(' · ');
    }
    let close = null;
    const box = h('div', { class: 'phase-banner', style: { '--ec': UI.ERA_COLORS[k % UI.ERA_COLORS.length] }, role: 'status' },
      h('span', { class: 'pb-line' }),
      h('div', { class: 'pb-num' }, h('b', null, String(k + 1)), h('small', null, '/ ' + L.length)),
      h('div', { class: 'pb-body' },
        h('div', { class: 'pb-kick' }, h('span', null, '号外 · 新的发展阶段 · ' + e.from + (to ? '–' + to : ' 年起')), h('span', { class: 'pb-tag' }, e.tag)),
        h('div', { class: 'pb-title' }, e.name),
        outlook ? h('div', { class: 'pb-sub' }, en ? outlook.charAt(0).toUpperCase() + outlook.slice(1) + '.' : outlook + '。') : null,
        prev ? h('div', { class: 'pb-prev' }, ic('chart', 13), h('span', null, prev)) : null,
        h('div', { class: 'pb-dots' }, L.map(function (x, i) { return h('i', { class: i < k ? 'past' : (i === k ? 'cur' : '') }); }))),
      h('div', { class: 'pb-acts' },
        h('button', { class: 'btn sm', onclick: function () { if (close) close(); self.openPage('era', null, { root: true }); } }, '查看变化'),
        h('button', { class: 'iconbtn', 'aria-label': '关闭', onclick: function () { if (close) close(); } }, ic('close'))),
      h('i', { class: 'pb-life' }));
    this.histHost.prepend(box);
    snd('chime');
    close = this.histLife(box, 11000);
  };
  // 「历史时刻」：年份印章、史实 / 估算 / 模拟标签、事件说明与效果标签；能对应到片区或地标时可在地图上定位
  UI.prototype.histTarget = function (ev, chips) {
    const g = this.g(); if (!g) return null;
    const rid = chips.length && chips[0].region;
    if (rid) { const k = g.city.regions.findIndex(function (r) { return r.id === rid; }); if (k >= 0) return { region: k }; }
    const lm = (CM.DATA.landmarks || []).filter(function (x) { return x.name && x.name.length >= 3 && String(ev.title).indexOf(String(x.name).replace(/（.*）/, '')) >= 0; })[0];
    return lm ? { x: lm.x, y: lm.y, name: lm.name } : null;
  };
  // 城市纪事报（v2.3）：报头（城市与版面）、出版年月、衬线大标题、两行导语（点击展开全文）、史实 / 估算 / 模拟印章与影响标签。
  // 贴在地图右下角，最多同时两份；悬停暂停计时，点击导语展开、再点收起
  const NEWS_MAST = function (ev) { return '城市纪事 · ' + (CM.DATA.city || '') + (ev && ev.econ ? ' · 财经' : ''); };
  const newsDate = function (ev) { return ev.y + ' 年 ' + (ev.m || 1) + ' 月'; };
  UI.prototype.showHistCard = function (ev) {
    const self = this, chips = CM.Eras ? CM.Eras.fxChips(ev.fx) : [], tgt = ev.econ ? null : this.histTarget(ev, chips);
    const tagCls = { '史实': 'hist', '模拟': 'sim' }[ev.tag] || 'info';
    let close = null;
    const lead = ev.desc ? h('p', { class: 'nc-lead', 'data-tip': '点击展开或收起全文', onclick: function () { lead.classList.toggle('open'); } }, ev.desc) : null;
    const box = h('article', { class: 'news-card' + (ev.econ ? ' econ' + (ev.neg ? ' neg' : '') : '') },
      h('header', { class: 'nc-mast' }, h('b', null, NEWS_MAST(ev)), h('span', null, newsDate(ev)),
        h('span', { class: 'nc-acts' },
          tgt ? h('button', { class: 'iconbtn', 'data-tip': '在地图上查看', onclick: function () { if (tgt.region != null) self.locateRegion(tgt.region); else self.locatePoint(tgt.x, tgt.y, tgt.name, 2.5); } }, ic('locate', 14)) : null,
          h('button', { class: 'iconbtn', 'aria-label': '关闭', onclick: function () { if (close) close(); } }, ic('close', 14)))),
      h('h4', { class: 'nc-head' }, ev.econ ? h('span', { class: 'nc-trend ' + (ev.neg ? 'down' : 'up') }, ev.neg ? '▼' : '▲') : null, ev.title),
      lead,
      chips.length || ev.econ ? h('div', { class: 'nc-foot' }, ev.econ ? h('span', { class: 'nc-note' }, '对本城影响' + (ev.lvl || '')) : null,
        chips.map(function (c) { return h('span', { class: 'hc-chip ' + (c.up ? 'up' : 'down') }, ic(c.icon, 12), c.text); })) : null,
      h('span', { class: 'nc-stamp ' + tagCls }, ev.tag || '史实'),
      h('i', { class: 'hc-life' }));
    this.newsHost.appendChild(box);
    snd('notify');
    close = this.histLife(box, 10000 + Math.min(5000, String(ev.desc || '').length * 45));
  };
  UI.prototype.showHistDigest = function (list) {
    const self = this;
    let close = null;
    const rows = list.slice(-5).map(function (ev) { return h('li', null, h('b', null, ev.y + '.' + (ev.m || 1)), h('span', null, (ev.econ ? (ev.neg ? '▼ ' : '▲ ') : '') + ev.title)); });
    const box = h('article', { class: 'news-card digest' },
      h('header', { class: 'nc-mast' }, h('b', null, NEWS_MAST(null)), h('span', null, '本期要闻 · ' + list.length + ' 则'),
        h('span', { class: 'nc-acts' },
          h('button', { class: 'iconbtn', 'data-tip': '城市纪事', onclick: function () { if (close) close(); self.openStats('milestones'); } }, ic('book', 14)),
          h('button', { class: 'iconbtn', 'aria-label': '关闭', onclick: function () { if (close) close(); } }, ic('close', 14)))),
      h('ul', { class: 'nc-list' }, rows),
      list.length > 5 ? h('p', { class: 'nc-more' }, '另有 ' + (list.length - 5) + ' 则，见城市纪事') : null,
      h('i', { class: 'hc-life' }));
    this.newsHost.appendChild(box);
    snd('notify');
    close = this.histLife(box, 13000);
  };

  UI.prototype.updateBanner = function () {
    const g = this.g();
    const items = g.econ.warnings().map(function (w) { return { cls: w.level, icon: 'warn', text: w.text, page: 'finance' }; });
    if (!g.model.settled && g.netVersion > 0) items.push({ cls: 'info traffic-pending', icon: 'metro', text: '交通数据正在更新，居民出行选择正在重新计算…', page: null });
    if (g.econ.failed) items.unshift({ cls: 'danger', icon: 'error', text: '经营挑战已失败（点击查看）', page: 'failed' });
    const key = JSON.stringify(items);
    if (key === this._bannerKey) return;
    this._bannerKey = key;
    this.banner.innerHTML = '';
    const self = this;
    for (const it of items) this.banner.appendChild(h('div', { class: 'b ' + it.cls, onclick: function () { if (it.page === 'failed') self.showFailure(g.econ.failed); else if (it.page) self.openPage(it.page); } }, ic(it.icon), it.text));
  };

  // ======================== 提示 ========================
  const TOAST = { good: ['check', 'b-green'], bad: ['error', 'b-red'], info: ['info', 'b-blue'], warn: ['warn', 'b-orange'], money: ['coin', 'b-gold'], task: ['flag', 'b-violet'] };
  // 同时只展示一张普通通知，其他提示保留到待办。错误可以立即接替当前提示。
  UI.prototype.clearToasts = function () {
    clearTimeout(this._activeToast?.timer);
    this._activeToast = null; this._toastQ = []; this._noteLog = []; this._toastDropped = 0;
    this.toasts.replaceChildren();
  };
  UI.prototype.toast = function (text, kind, act) {
    if (kind==='bad') CM.Tutorial?.note?.(text,kind);
    const item = { text, kind: kind || 'info', act, t: Date.now() };
    const log = this._noteLog || (this._noteLog = []);
    log.push({ text: item.text, kind: item.kind, t: item.t });
    if (log.length > 30) log.shift();
    if (this._activeToast && !this._activeToast.node.isConnected) {
      clearTimeout(this._activeToast.timer); this._activeToast = null;
    }
    const queue = this._toastQ || (this._toastQ = []);
    // 操作结果和错误立即可见，进入记录的提示仍可在待办查阅。
    const urgent = act || kind === 'bad' || performance.now() - (this.lastActionAt ?? -Infinity) < 800;
    if (urgent) {
      if (!this._celebrationActive) this._activeToast?.close(false);
      queue.unshift(item);
    } else queue.push(item);
    if (queue.length > 3) { queue.splice(urgent ? 1 : 0, 1); this._toastDropped = (this._toastDropped || 0) + 1; }
    this.pumpToasts();
  };
  UI.prototype.pumpToasts = function () {
    if (this._celebrationActive) return;
    const queue = this._toastQ;
    if (!this._activeToast && queue?.length) {
      const { text, kind, act } = queue.shift(), k = TOAST[kind] || TOAST.info, self = this;
      const life = act ? 6500 : kind === 'bad' ? 4500 : queue.length ? 2600 : 3400;
      const close = function (next = true) {
        if (self._activeToast?.node !== node) return;
        clearTimeout(self._activeToast.timer);
        self._activeToast = null; node.remove();
        if (next) self.pumpToasts();
      };
      const more = h('button', { class: 'toast-more', hidden: true, 'aria-label': '查看刚才的提示', onclick: function (e) {
        e.stopPropagation(); close(false); queue.length = 0; self._toastDropped = 0;
        self.taskTab = 'todo'; self.openPage('tasks', 'todo', { root: true });
        self.rBody.querySelector('.td-notes')?.scrollIntoView({ block: 'nearest' });
      } });
      const node = h('div', { class: 'toast t-' + kind + (act ? ' has-act' : ''), onclick: function () { close(); } },
        h('span', { class: 'badge ' + k[1] }, ic(k[0])), h('span', { class: 'tx' }, text),
        act ? h('button', { class: 'btn sm toast-act', onclick: function (e) { e.stopPropagation(); close(false); act.fn(); self.pumpToasts(); } }, act.label) : null,
        more, h('i', { class: 'life', style: { animationDuration: life + 'ms' } }));
      this.toasts.appendChild(node);
      this._activeToast = { node, more, close, timer: setTimeout(close, life) };
      snd(kind === 'bad' ? 'error' : kind === 'good' ? 'good' : kind === 'warn' ? 'warn' : 'notify');
    }
    if (!this._activeToast) { this._toastDropped = 0; return; }
    const count = (queue?.length || 0) + (this._toastDropped || 0), more = this._activeToast.more;
    more.hidden = !count || !this.g() || !!this.g().tutorial; more.textContent = '+' + count;
  };
  UI.prototype.setTooltip = function (tip, sx, sy) {
    const el = this.tip;
    if (!tip) { el.classList.remove('on'); return; }
    // 空值（null、undefined、空串，或含 "null"/"undefined" 的拼接文字）不显示
    const ok = function (v) { return v != null && v !== '' && !/(^|[^a-z])(null|undefined|NaN)([^a-z]|$)/.test(String(v)); };
    const lines = (tip.lines || []).filter(ok), title = ok(tip.title) ? tip.title : '';
    if (!title && !lines.length) { el.classList.remove('on'); return; }
    const key = title + '|' + lines.join('|');
    if (key !== this._tipKey) {
      el.innerHTML = '';
      if (title) el.appendChild(h('div', { class: 't' }, title));
      for (const l of lines) el.appendChild(h('div', { class: 'm' }, l));
      this._tipKey = key;
    }
    el.classList.toggle('bad', !!tip.bad);
    el.classList.add('on');
    this._tipBox = { sx: sx, sy: sy, w: el.offsetWidth, h: el.offsetHeight };
    this.placeTip(this.tools ? this.tools.tagRect : null);
  };
  // 提示框默认在光标右下；avoid（绘线、建站时光标下方的预览站名）被盖住时依次改到右上、左上、站名下方
  UI.prototype.placeTip = function (avoid) {
    const b = this._tipBox, el = this.tip;
    if (!b || !el.classList.contains('on')) return;
    const v = this._tipViewport || this.viewport();
    const left = v.left + 8, top = v.top + 8, rightEdge = v.right - 8, bottom = v.bottom - 8;
    const w = b.w, hh = b.h;
    const right = b.sx + 18 + w > rightEdge ? b.sx - w - 14 : b.sx + 18, above = b.sy - hh - 14;
    let x = right, y = b.sy + 18 + hh > bottom ? above : b.sy + 18;
    if (avoid) {
      const clear = function (px, py) { return py >= top && py + hh <= bottom && px >= left && px + w <= rightEdge && !(px < avoid.x1 && px + w > avoid.x0 && py < avoid.y1 && py + hh > avoid.y0); };
      if (!clear(x, y)) for (const c of [[right, above], [b.sx - w - 14, above], [right, avoid.y1 + 4], [avoid.x1 + 6, avoid.y0]]) if (clear(c[0], c[1])) { x = c[0]; y = c[1]; break; }
    }
    // 窄屏两侧都放不下时，保持整张提示卡在可见区域内。
    x = Math.max(left, Math.min(x, rightEdge - w));
    y = Math.max(top, Math.min(y, bottom - hh));
    if (b.x !== x) { b.x = x; el.style.left = x + 'px'; }
    if (b.y !== y) { b.y = y; el.style.top = y + 'px'; }
  };

  // ======================== 工具坞与视图 ========================
  UI.prototype.archaeoChip = function (g, ev) {
    const A = CM.Traits && CM.Traits.Arch; if (!A || !A.on()) return null;
    const d = g.draft; if (!d._arch || d._arch.eval !== ev) d._arch = { eval: ev, r: A.risk(g, ev) };
    const r = d._arch.r; if (!r) return null;
    return h('span', { class: 'cfbadge info', 'data-tip': '保护区内有 ' + r.n + ' 处地下工点：确认建设时约 ' + U.fmtPct(r.p, 0) + ' 可能发现遗址，发现后另付调查与保护费，最多约 ' + U.fmtMoney(r.fee) + '，工期不变' }, ic('search'), '考古 ' + U.fmtPct(r.p, 0));
  };
  // 考古发现（v3.0）：确认建设后有发现，弹出一份「考古快讯」——城市纪事报的特刊版式：插画、大标题、导语与影响标签，
  // 可在地图上定位，或打开城市特色页的考古发现。停留约 18 秒，悬停暂停（v3.0 玩家反馈：要像新闻一样的特色弹窗）
  UI.prototype.openArchaeoPage = function () {
    this.openStats('traits');
    let tries = 0;
    const go = function () {   // 统计窗口打开有动画，等考古发现一节渲染出来再滚过去
      const el = document.querySelector('.tr-finds');
      if (!el) { if (++tries < 20) setTimeout(go, 100); return; }
      el.scrollIntoView({ behavior: CM.Settings.reducedMotion() ? 'auto' : 'smooth', block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    };
    setTimeout(go, 350);
  };
  UI.prototype.showArchaeo = function (a) {
    const self = this, q = a.finds[0], n = a.finds.length, show = a.finds.filter(function (x) { return x.fac; })[0] || null;
    let close = null;
    const lead = h('p', { class: 'nc-lead open' },
      h('span', null, '施工中挖到' + q.kind + '。'),
      n > 1 ? h('span', null, '同批工程另有 ' + (n - 1) + ' 处发现。') : null,
      h('span', null, '调查与保护费共 ' + U.fmtMoney(a.fee) + '，工期不变。'),
      h('span', null, show ? '出土文物将在' + show.facName + '展出，' + Math.floor(show.from) + '–' + Math.floor(show.to) + ' 年游客约多 ' + Math.round((show.k - 1) * 100) + '%。' : '文物移交博物馆收藏。'));
    const box = h('article', { class: 'news-card arch-card', role: 'status' },
      h('header', { class: 'nc-mast' }, h('b', null, '考古快讯 · ' + (CM.DATA.city || '')), h('span', null, q.y + ' 年 ' + q.m + ' 月'),
        h('span', { class: 'nc-acts' },
          h('button', { class: 'iconbtn', 'data-tip': '在地图上查看', onclick: function () { self.locatePoint(q.x, q.yy, q.site, 1.2); } }, ic('locate', 14)),
          h('button', { class: 'iconbtn', 'aria-label': '关闭', onclick: function () { if (close) close(); } }, ic('close', 14)))),
      // 出土文物的三维模型（v3.0 玩家建议）：展台上慢慢转动，可以拖动；WebGL 不可用时用插画
      (function () { const art = h('div', { class: 'ac-art' }); if (!(CM.Artifact && CM.Artifact.mount(art, q.kind, q.id))) art.innerHTML = CM.Sketch ? CM.Sketch.traitArt('archaeo', q.id) : ''; else { art.classList.add('is3d'); art.appendChild(h('small', { class: 'ac-cap' }, '出土文物（示意模型）· 拖动旋转')); } return art; })(),
      h('h4', { class: 'nc-head' }, h('span', null, q.site), h('span', null, '出土'), h('span', null, q.kind)),
      lead,
      h('div', { class: 'nc-foot' },
        h('span', { class: 'hc-chip down' }, ic('coin', 12), '调查与保护费 ' + U.fmtMoney(a.fee)),
        h('span', { class: 'hc-chip up' }, ic('clock', 12), '工期不变'),
        show ? h('span', { class: 'hc-chip up' }, ic('camera', 12), show.facName + ' 游客 +' + Math.round((show.k - 1) * 100) + '%') : null,
        h('button', { class: 'btn sm ac-go', onclick: function () { if (close) close(); self.openArchaeoPage(); } }, '查看考古发现')),
      h('span', { class: 'nc-stamp arch' }, '考古'),
      h('i', { class: 'hc-life' }));
    this.newsHost.appendChild(box);
    snd('chime');
    close = this.histLife(box, 18000);
  };
  // 撤销 / 重做：按钮与快捷键共用；之后结束当前绘线，下一次点击重新选择起点

  UI.prototype.renderToolbar = function () {
    const g = this.g(), t = this.tools ? this.tools.tool : 'select';
    const tools = ['select', 'station', 'line', 'edit', 'demolish'];
    for (const k of tools) {
      const button = this.tbtns[k];
      button.classList.toggle('on', t === k);
      button.setAttribute('aria-pressed', String(t === k));
    }
    const slot = tools.indexOf(t);
    this.toolInd.classList.toggle('ready', slot >= 0);
    this.toolInd.classList.toggle('danger', t === 'demolish');
    if (slot >= 0) this.toolInd.style.setProperty('--tool-slot', slot);
    const sp = g ? g.speed : 0;
    // 暂停键：运行时显示「暂停」，暂停时显示「继续」并以琥珀色提示
    const pz = this.tbtns.pause;
    if (pz._paused !== (sp === 0)) { pz._paused = sp === 0; pz.innerHTML = ''; pz.appendChild(ic(sp === 0 ? 'play' : 'pause')); pz.setAttribute('data-tip', sp === 0 ? '继续' : '暂停'); }
    pz.classList.toggle('on', sp === 0);
    this.tbtns.s1.classList.toggle('on', sp === 1);
    this.tbtns.s2.classList.toggle('on', sp === 2);
    this.tbtns.s3.classList.toggle('on', sp === 3);
    this.tbtns.s4.classList.toggle('on', sp === 4);
    const pressed = (btn, on) => btn.setAttribute(this.timeOptions.speed.inline ? 'aria-pressed' : 'aria-checked', String(on));
    for (const n of [3, 4]) pressed(this.tbtns['s' + n], sp === n);
    const fold = this.timeOptions.speed, foldedSpeed = sp === 3 || sp === 4;
    fold.value.textContent = foldedSpeed ? CFG.time.speeds[sp - 1] + '×' : '';
    fold.value.classList.toggle('gone', !foldedSpeed); fold.button.classList.toggle('has-on', foldedSpeed);
    if (this.layerPanelOpen()) this.renderLayerPanel();
    this.updateViewButton();
    this.tbtns.under.classList.toggle('on', this.R.cam.tu === 1);
    this.tbtns.under.setAttribute('aria-pressed', String(this.R.cam.tu === 1));
    if (this.tbtns.grid) this.tbtns.grid.classList.toggle('on', !!(CM.Grid && CM.Grid.on()));
    this.renderToolOpts();
    if (g) this.pauseChip.classList.toggle('hidden', !(sp === 0 && !g.jumping && this.screen.classList.contains('hidden')));
  };
  UI.prototype.setSpeed = function (s) {
    this.closeTimeOptions();
    const g = this.g(); if (!g || g.jumping) return;
    if (g.settlementError) { this.showSettlementError(); return; }
    s = U.clamp(s, 0, CFG.time.speeds.length);
    if (g.pending && s > 0) return;
    if (g.econ.failed && s > 0) { this.toast('经营挑战已失败，请选择后续操作', 'bad'); this.showFailure(g.econ.failed); return; }
    if (s > 0) this.prevSpeed = s;
    if (s !== g.speed) snd(s === 0 ? 'pause' : 'play');
    const was = g.speed;
    g.setSpeed(s); this.renderToolbar();
    if (s === 0 && was > 0 && !this.isSaved()) this.scheduleAutosave();   // 暂停时自动保存当前进度
  };
  UI.prototype.togglePause = function () { const g = this.g(); if (!g) return; this.setSpeed(g.speed > 0 ? 0 : (this.prevSpeed || 1)); };
  UI.prototype.resetView = function () { if (this.R.is3D()) this.R.resetView3D(); this.R.fitAllSmooth(); snd('swoosh'); };
  // 按钮写明点击后进入的视角，设置面板显示本机所选视角。
  UI.prototype.updateViewButton = function () {
    const btn = this.tbtns.view, flat = !this.R.cam.view;
    const label = flat ? '3D' : '2D';
    if (btn.dataset.target === label) return;
    const tip = flat ? '切换至 3D 视角' : '切换至 2D 俯视';
    btn.dataset.target = label;
    btn.setAttribute('data-tip', tip);
    btn.setAttribute('aria-label', tip);
    btn.replaceChildren(ic(flat ? 'view3d' : 'view2d'), h('span', {class:'lb'}, label));
  };
  UI.prototype.toggleView = function () {
    const next = this.R.cam.view ? '2d' : '3d';
    if (CM.Settings.get('mapView') === next) this.applyMapView();
    else CM.Settings.set('mapView', next);
    snd('swoosh');
  };
  UI.prototype.applyMapView = function () {
    const R = this.R, tools = this.tools;
    tools.cancelGesture();
    R.setMapView(CM.Settings.get('mapView'));
    this.updateViewButton();
  };
  UI.prototype.toggleUnder = function () { snd('swoosh'); this.R.setUnder(this.R.cam.tu !== 1); this.renderToolbar(); };
  // 网格（视图工具）：开关保存在本机；吸附只在网格显示时生效，默认 G 显示、Shift+G 吸附。
  UI.prototype.toggleGrid = function () { if (!CM.Grid) return; CM.Grid.toggle(); snd('toggle'); };
  UI.prototype.toggleGridSnap = function () {
    if (!CM.Grid) return;
    if (!CM.Grid.on()) { CM.Grid.toggle(); if (!CM.Settings.get('gridSnap')) CM.Grid.toggleSnap(); }
    else CM.Grid.toggleSnap();
    snd('toggle');
    this.toast(CM.Grid.snapOn() ? '已开启网格吸附：新车站、线路与转弯点落在网格交叉点（' + CM.Grid.describe(this.R) + '，随缩放变化）' : '已关闭网格吸附', 'info');
  };
  // 浅色 / 深色：游戏顶栏与开始界面上的按钮快速切换；完整选项（含跟随系统）在「设置 → 画面」
  UI.prototype.toggleTheme = function () { CM.Settings.set('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); snd('toggle'); };
  UI.prototype.renderThemeBtns = function () {
    const dark = CM.Settings.resolvedTheme() === 'dark';
    for (const b of [this.hbtns && this.hbtns.theme, this.startTheme]) {
      if (!b) continue;
      // 图标切换时旋转弹入（太阳 ↔ 月亮），首次绘制不播放
      const was = b.dataset.dark, now = dark ? '1' : '0';
      b.innerHTML = ''; const svg = ic(dark ? 'sun' : 'moon'); b.appendChild(svg);
      if (was !== undefined && was !== now && !CM.Settings.reducedMotion()) svg.classList.add('theme-ico-in');
      b.dataset.dark = now;
      b.setAttribute('data-tip', dark ? '切换为浅色模式' : '切换为深色模式');
    }
  };
  UI.prototype.toggleSound = function () { CM.Settings.set('sound', !CM.Settings.get('sound')); if (CM.Settings.get('sound')) snd('toggle'); this.toast(CM.Settings.get('sound') ? '音效已开启' : '音效已关闭', 'info'); };
  UI.prototype.openStats = function (tab) { if (CM.Stats && this.g()) { this.toggleLayerPanel(false); this.closeTimeOptions(); this.tools.cancelGesture(); snd('open'); CM.Stats.open(this, typeof tab === 'string' ? tab : null); } };
  UI.prototype.openNetMap = function () {
    this.toggleLayerPanel(false); this.closeTimeOptions();
    if (!CM.NetMap || !this.g()) return;
    this.tools.cancelGesture();
    if (CM.NetMap.isOpen()) { CM.NetMap.close(); return; }
    this.closeSearch(); snd('open'); CM.NetMap.open(this);
  };
  UI.prototype.jump = function (n) {
    this.closeTimeOptions();
    const g = this.g(); if (!g) return;
    if (g.settlementError) { this.showSettlementError(); return; }
    if (g.econ.failed) { this.showFailure(g.econ.failed); return; }
    if (!g.startJump(n)) this.toast('正在结算，请稍候', 'info');
  };
  // 切换工具：不再占用右侧面板，工具选项显示在底部工具条上方
  UI.prototype.onToolChange = function (t) {
    snd('tool');
    if (this.compact() && this.g() && ['station','line','edit','demolish'].includes(t) &&
        this.topIs(['station','line','road','zone','facility'])) this.closePanel(true);
    this.renderToolbar();
    if (this.topIs(['build']) && !this.g().draft) this.closePanel();
    if (this.multi && this.topIs(['multi'])) this.renderPage(false);   // 切到或切出拆除工具时，多选页随之变为批量拆除或批量修改
  };
  // 工具选项条：绘线时显示正在绘制的线路（可切换为新线路或支线）、建设方式与新站规模
  UI.prototype.lineColorInput = function (getColor, onPick, prefix) {
    const self = this, label = prefix || '';
    const choose = function (value) {
      if (self._replacingToolOpts || self._replacingPage || !/^#[0-9a-f]{6}$/i.test(value)) return;
      onPick(value.toLowerCase()); box.syncColor();
    };
    const picker = h('input', { type: 'color', class: 'lc-picker', value: getColor(), 'aria-label': label + '自定义颜色', onchange: function () { choose(picker.value); } });
    const preview = h('span', { class: 'lc-preview', style: { background: getColor() } });
    const box = h('div', { class: 'lc-cur' }, preview,
      h('label', { class: 'btn sm lc-custom', 'data-tip': '用取色器选择任意颜色' }, picker, ic('pencil', 14), '自定义'));
    box.syncColor = function () { const c = getColor(); preview.style.background = c; picker.value = /^#[0-9a-f]{6}$/i.test(c) ? c : '#000000'; };
    return box;
  };
  // 绘线、区段、虚拟节点和地图快改都用相同层位与自动规则。
  const constructionText = (cn, en) => CM.I18n?.get() === 'en' ? en : cn;
  UI.trackFloors = function (type, selected, pick) {
    const levels = type === 'elevated' ? [0, 1, 2, 3] : type === 'underground' ? [0, -1, -2, -3, -4] : [];
    if (!levels.length) return null;
    const tr = constructionText;
    const group = h('div', {class:'seg-ctl sm rail-floors', role:'group', 'aria-label':tr('区间轨道高度','Track level')});
    for (const f of levels) {
      const label = f ? CM.StationDesign.label(f) : tr('自动','Auto');
      group.append(h('button', {type:'button', class:selected === f ? 'on' : '', 'data-floor':f, 'aria-pressed':String(selected === f),
        'data-tip':f ? tr('区间采用 ','Set the track to ') + label : tr('同层接平，层位不同自动过渡','Match platforms and grade between different levels'),
        onclick:() => {if (selected !== f) pick(f);}
      }, label));
    }
    return group;
  };
  UI.prototype.trackLevelField = function (seg, after) {
    const g = this.g(), net = g.draft?.net || g.net;
    const control = UI.trackFloors(seg.type, M.segFloor(seg), floor => {
      const current = (g.draft?.net || g.net).segments[seg.id];
      if (!current || current.type !== seg.type || M.segFloor(current) === floor) return;
      const result = g.edit(n => { M.setSegFloor(n, seg.id, floor); });
      if (result?.error) this.toast(result.error, 'bad');
      else after?.();
    });
    if (!control) return null;
    const tr = constructionText, shared = M.coTrackSegs(net, seg).length > 0;
    return h('div', {class:'field rail-level', 'data-rail-id':seg.id},
      h('label', null, tr('区间轨道高度','Track level'), shared ? h('span',{class:'tag info'},tr('共轨同步','Shared track')) : null),
      control, h('div',{class:'tiny muted'},tr('自动衔接站台层。仅调整层高免费。','Auto follows the platforms. Level edits alone are free.')));
  };
  UI.changeTrackType = function (net, seg, type) {
    if (!seg || seg.type === type) return;
    const co = M.coTrackSegs(net, seg);
    seg.type = type;
    delete seg.floor;
    M.syncCoTrack(net, seg, co);
  };
  // 普通站的参数和蓝图二选一。切回常规时保留玩家先前所选站厅、编组。
  function stationTemplateControl(ui, tools, item) {
    const T = CM.StationDesign.templates, tr = constructionText;
    const type = tools.buildType, list = T.list(type);
    const label = tr('车站模板','Station template');
    const row = h('div', {class:'to-grp to-template'}, h('span',{class:'to-k'},tr('模板','Plan')));
    if (!list.length) {
      const help = tr('在「设计车站 → 蓝图」保存同类单站台方案，即可连续建站。','Save a single-platform plan of this type in Station design → Plans to reuse it.');
      row.append(h('button',{type:'button',class:'btn sm ghost tpl-help','aria-label':label,'data-tip':help,onclick:()=>ui.toast(help,'info')},tr('常规','Standard'),ic('info',14)));
      return row;
    }
    const line = tools.tool === 'line' ? tools.drawSysLine() : null;
    const year = ui.g().clock.y;
    const refresh = function (selector) {
      ui._toKey = null;
      ui.renderToolOpts();
      ui.toolopts.querySelector(selector)?.focus({preventScroll:true});
    };
    const picker = UI.dropdown({
      label, cls:'tpl-picker', menuClass:'tpl-menu', literal:true, value:item?.id || '',
      items:[['',tr('常规','Standard')], ...list.map(b=>[b.id,b.name])],
      onChange:id=>{
        T.select(tools, id);
        refresh('.tpl-picker');
      }
    });
    row.append(picker);
    const isDefault = item && T.defaultId(type) === item.id;
    const issue = item && T.issue(item,year,line);
    if (item) {
      const setLabel = isDefault ? tr('取消默认','Clear default') : tr('设为默认','Set default');
      row.append(h('button',{type:'button',class:'btn sm tpl-pin'+(isDefault?' primary':''),'aria-pressed':String(!!isDefault),
        'aria-label':setLabel,'data-tip':setLabel,onclick:()=>{
          if (!T.setDefault(type,isDefault?'':item.id)) {
            ui.toast(tr('无法保存默认模板，请检查本机存储。','Could not save your default. Check device storage.'),'bad');
            return;
          }
          T.select(tools, item.id);
          refresh('.tpl-pin');
        }},isDefault ? ic('check',14) : null,isDefault ? tr('默认','Default') : setLabel));
      const p = item.plan, q = p.platforms[0], fmt = f => f ? CM.StationDesign.label(f) : tr('地面','Ground');
      const cars = (M.sysOf(line)?.carsBySize || CFG.metro.carsBySize)[q.pl];
      const details = h('div',{class:'tpl-details',role:'status'});
      if (issue) details.append(h('span',{class:'bad'},tr('将用常规站 · ','Standard station · '),issue));
      else details.append(h('span',null,fmt(q.floor),' ',h('span',null,M.pfName[q.pf])), h('span',null,cars,tr(' 节',' cars')),
        h('span',null,fmt(p.hall),' ',p.size,' ',tr('站厅','hall')),
        h('span',null,'≈ ',U.fmtMoney(tools.estimateStation())));
      row.append(details);
    }
    return row;
  }
  UI.prototype.renderToolOpts = function () {
    const g = this.g(), T = this.tools, el = this.toolopts;
    if (!el) return;
    if (!g || !T || T.tool === 'select') {
      el.classList.add('hidden'); this._replacingToolOpts = true;
      try { el.innerHTML = ''; } finally { this._replacingToolOpts = false; }
      this._toKey = null; return;
    }
    const net = g.draft ? g.draft.net : g.net;
    const gridOn = !!(CM.Grid && CM.Grid.on()), snapOn = !!(CM.Grid && CM.Grid.snapOn());
    const colorLine = T.chain && net.lines[T.lineChoice];
    const lineColor = colorLine ? colorLine.color : T.nextLineColor(true);
    const nMulti = this.multi ? this.multi.stations.size + this.multi.segs.size : 0;
    T.fitSysType?.();
    const planItem = T.tool === 'line' || T.tool === 'station' && T.stationMode !== 'link'
      ? CM.StationDesign?.templates?.selected(T) : null;
    const key = [CM.I18n?.get(), T.tool, T.chain, T.lineChoice, T.buildType, T.trackFloor, planItem?.id, T.stationSize, T.platLen, T.stationMode, T.linkFrom, T.linkWidth, T.curveMode, T.pointMode, T.bends.length, T.newLineSpeed, T.newLineSys, g.draft ? g.draft.ver : 0, g.clock.y, gridOn, snapOn, lineColor, nMulti, T.meas.pts.length].join('|');
    if (key === this._toKey && !el.classList.contains('hidden')) return;
    const sameStep = el.dataset.tool === T.tool && el.dataset.chain === String(T.chain || '');
    const scrollTop = sameStep && !el.classList.contains('hidden') ? el.scrollTop : 0;
    el.dataset.chain = T.chain || '';
    el.dataset.tool = T.tool;
    this._toKey = key;
    const self = this, mc = CFG.metro, y = g.clock.y;
    const segc = function (cur, opts, set) {
      const c = h('div', { class: 'seg-ctl sm' });
      for (const o of opts) c.appendChild(h('button', { class: cur === o[0] ? 'on' : '', 'data-tip': o[2] || null, 'data-silent': '1', onclick: function () { if (cur !== o[0]) { set(o[0]); snd('soft'); self.renderToolOpts(); } } }, o[3] ? h('span', { class: 'dot', style: { background: o[3] } }) : null, o[1]));
      return c;
    };
    const grp = function (label, ctl) { return h('div', { class: 'to-grp' }, h('span', { class: 'to-k' }, label), ctl); };
    const hint = function (icon, text, touchText) {
      return h('div', { class: 'to-hint', 'data-tip': gridOn || T.tool === 'line' ? text : null }, ic(icon),
        h('span', { class: touchText ? 'to-desktop' : '' }, text), touchText ? h('span', { class: 'to-touch' }, touchText) : null);
    };
    // 网格吸附（只在显示经纬网格时出现）
    const snapCtl = function () {
      if (!gridOn) return [];
      const b = h('button', { class: snapOn ? 'on' : '', 'aria-pressed': snapOn ? 'true' : 'false', 'data-silent': '1', 'data-act': 'view.gridSnap',
        'data-tip': snapOn ? '已吸附：新车站、线路点与转弯点落在网格交叉点（间隔随缩放变化）；点击关闭' : '点击开启：新车站、线路点与转弯点落在网格交叉点',
        onclick: function () { CM.Grid.toggleSnap(); snd('soft'); } }, ic('graticule', 14), '吸附交点');
      return [h('div', { class: 'seg-ctl sm' }, b)];
    };
    // 制式限定建设方式（v3.6，如新加坡的胶轮轻轨只能高架）：画线时只列出允许的方式
    const drawSpec = T.tool === 'line' ? M.sysOf(T.drawSysLine()) : null;
    const sysT = drawSpec?.types, stationK = M.sysStationTypeK(drawSpec, T.buildType);
    const typeCtl = grp('方式', segc(T.buildType, [['underground', '地下', '造价最高；越江为隧道，可穿越山体与保护建筑'], ['surface', '地面', drawSpec?.level ? '同制式的地面有轨电车可平交。' : '造价最低；越江为桥梁，两条地面线不能平交'], ['elevated', '高架', '造价居中；越江为桥梁']].filter(function (x) { return !sysT || sysT.indexOf(x[0]) >= 0; }), function (v) { T.buildType = v; }));
    if (T.stationSize === 'XL' && !M.xlUnlocked(y)) T.stationSize = 'L';
    // 站厅规模与站台长度（v3.7 分开选）：站厅决定进出站能力，站台决定能停多长的列车
    const sizeCtl = function (label) { return grp(label, segc(T.stationSize, M.sizeList(y).map(function (sz) { return [sz, CM.I18n && CM.I18n.get() === 'en' ? mc.sizeName[sz] : mc.sizeName[sz].replace('型', ''), mc.sizeName[sz] + '站厅：进出站 ' + U.fmtInt(mc.stationCap[sz]) + ' 人次/时 · 约 ' + U.fmtMoney(M.stationCost(T.buildType, sz, y, T.buildPl()) * stationK)]; }), function (v) { T.stationSize = v; })); };
    const stationFields = label => {
      const controls = [];
      if (T.tool === 'line') {
        const floor = UI.trackFloors(T.buildType, T.trackFloor || 0, f => {
          T.trackFloor = f || null;
          self.renderToolOpts();
        });
        if (floor) controls.push(grp(constructionText('轨道层','Track'), floor));
      }
      if (CM.StationDesign?.templates) controls.push(stationTemplateControl(self, T, planItem));
      if (!planItem || !T.stationPlan()) controls.push(sizeCtl(label), platCtl());
      return controls;
    };
    const platCtl = function () {
      const cars = drawSpec?.carsBySize || mc.carsBySize;
      const lengths = M.PL_LIST.filter((pl, i, all) => !i || cars[all[i - 1]] !== cars[pl]);
      if (lengths.length === 1) return grp('站台', h('span', { class: 'tag' }, '单辆停靠'));
      const selected = T.buildPl();
      return grp('站台', segc(selected, lengths.map(function (pl) {
        const n = cars[pl], price = M.stationCost(T.buildType, T.stationSize, y, pl) * stationK;
        return [pl, n + ' 节', '站台长度：最长停 ' + n + ' 节编组（轻轨、电车按本制式的节数）· 约 ' + U.fmtMoney(price)];
      }), function (v) { T.platLen = v; }));
    };
    this._replacingToolOpts = true;
    try { el.innerHTML = ''; } finally { this._replacingToolOpts = false; }
    if (T.tool === 'line') {
      if (!T.chain || !net.stations[T.chain]) el.appendChild(hint('route', '点击空地开始新线路 · 点击线路端点继续延长', '点空地起线，点端点延长，长按拖出站台'));
      else {
        const opts = [['new', T.lineName('new').replace('（新）', ''), '从「' + net.stations[T.chain].name + '」开始一条新线路（与已有线路换乘）', T.nextLineColor()]];
        for (const lid of M.stationLines(net, T.chain)) {
          const tp = M.lineTopo(net, lid), L = net.lines[lid];
          if (tp.topo === 'loop' || (tp.topo === 'invalid' && !tp.virtualEnd)) continue;
          const end = tp.adj && tp.adj.get(T.chain) && tp.adj.get(T.chain).length === 1;
          opts.push([lid, (end ? '延长 ' : '') + L.name + (end ? '' : ' 支线'), end ? '继续延长 ' + L.name : '从这里分出 ' + L.name + ' 的支线', AX.line(L)]);
        }
        if (T.lineChoice !== 'new' && net.lines[T.lineChoice] && !opts.some(function (o) { return o[0] === T.lineChoice; })) opts.push([T.lineChoice, net.lines[T.lineChoice].name, '', AX.line(net.lines[T.lineChoice])]);
        el.appendChild(grp('线路', segc(T.lineChoice, opts, function (v) { T.lineChoice = v; T.lineLock = true; })));
      }
      const colors = this.lineColorInput(function () { return colorLine ? colorLine.color : T.nextLineColor(true); }, function (c) {
        if (colorLine) { self.setLineLook(colorLine.id, { color: c }); self.refreshObjectPage(); }
        else { T.newLineColor = c; self.renderToolOpts(); }
        const rc = (CM.Settings.get('recentColors') || []).filter(function (x) { return x !== c; }); rc.unshift(c); CM.Settings.set('recentColors', rc.slice(0, 8));
      }, '绘线');
      const colorGroup = grp(colorLine ? '线路颜色' : '新线颜色', colors);
      colorGroup.classList.add('to-color');
      colorGroup.setAttribute('data-tip', (colorLine ? '修改当前线路整条线的颜色，立即生效且不产生费用' : '为即将新建的线路选色，预览与建成后的线路使用同一颜色') + (AX.enabled() ? '；色盲辅助已开启，地图使用辅助配色，所选原色会保留' : ''));
      const curveCtl = grp('线形', segc(T.curveMode, [['smooth', '平滑', '平滑曲线：直线加圆弧，半径自动取最大；Shift+点击添加转弯点，Ctrl+点击放置虚拟节点'], ['pass', '穿点', '穿过转弯点：线路逐点经过，适合贴着道路走线']], function (v) { T.curveMode = v; CM.Settings.set('curveMode', v); }));
      const pointButton = function (id, label, tip) {
        const active = T.pointMode === id;
        return h('button', { class: 'btn sm vnode-toggle' + (active ? ' primary' : ''), type: 'button', 'data-point': id,
          'aria-pressed': String(active), 'aria-label': label, 'data-tip': tip, onclick: function (e) {
            const focused = document.activeElement === e.currentTarget;
            T.pointMode = active ? '' : id;
            self.renderToolOpts();
            if (focused) el.querySelector('[data-point="' + id + '"]')?.focus({ preventScroll: true });
          } }, h('span', { class: 'full-label' }, label), h('span', { class: 'tb-short', 'aria-hidden': 'true' }, id === 'bend' ? 'Bend' : 'Node'));
      };
      const nodeButton = pointButton('virtual', '虚拟节点', '在绘线中放置不停车的虚拟节点');
      const bendButton = T.chain ? pointButton('bend', '转弯点', '点击地图添加转弯点，再关闭此按钮以连线') : null;
      const undoBend = T.bends.length ? h('button', { class: 'btn sm vnode-toggle', type: 'button', 'data-bend-undo': '', 'aria-label': '撤销转弯点', 'data-tip': '撤销转弯点', onclick: function (e) {
        const focused = document.activeElement === e.currentTarget;
        T.undoBend();
        if (focused) (el.querySelector('[data-bend-undo]') || el.querySelector('[data-point="bend"]'))?.focus({ preventScroll: true });
      } }, ic('undo', 14)) : null;
      // 运行速度（v2.5）：新线路在这里选；延长既有线路时沿用该线的速度（在线路详情「列车运营」中调整）
      const drawSystem = T.drawSysLine().sys;
      const speedCtl = grp('速度', colorLine
        ? h('span', { class: 'tag', 'data-tip': '本线最高运行速度；转弯半径小于约 ' + M.fullSpeedRadius(colorLine) + ' m 的弯道处限速通过，可在线路详情「列车运营」中调整' }, M.lineKmh(colorLine) + ' km/h')
        : segc(M.lineKmh(T.drawSysLine()), M.speedGrades(T.drawSysLine()).filter(function (x) { return !CM.Fleet || CM.Fleet.speedOpen(g.mapId, y, x.kmh, drawSystem).ok; }).map(function (x) { return [x.kmh, String(x.kmh), x.kmh + ' km/h：半径小于约 ' + M.fullSpeedRadius({ sys: drawSystem, speed: x.kmh }) + ' m 的弯道处限速，运营成本 ×' + x.ops.toFixed(2)]; }), function (v) { T.newLineSpeed = v; }));
      // 制式（v3.6，CFG.systems）：新线路在这里选轻轨或重型地铁；延长既有线路时沿用该线的制式
      const SYS = CFG.systems, openModes = SYS && !colorLine ? M.sysList().filter(x => M.sysOpen(x.id, y)) : null;   // 只有一种制式开放时（第二种还没到年份）不显示
      const sysCtl = !SYS || (!colorLine && openModes.length < 2) ? null : grp('制式', colorLine
        ? h('span', { class: 'tag', 'data-tip': '本线的制式，建成后不能改；不同制式的线路可以在同一座车站换乘，但不能共用轨道' }, (SYS[M.sysId(colorLine)] || {}).name || '')
        : segc(T.newLineSys && M.sysOpen(T.newLineSys, y) ? T.newLineSys : SYS.def, openModes.map(function (x) { return [x.id, x.short || x.name, x.name + '：' + (x.tip || '')]; }), function (v) {
          T.chooseSystem(v);
        }));
      const finish = T.chain ? h('button', { class: 'btn sm ghost', 'data-tip': '结束本次绘线', 'data-key-pre': self.compact() ? null : '右键', 'data-act': 'build.finish', onclick: function () { T.endChain(); } }, ic('check'), '完成') : null;
      el.prepend(...[finish, nodeButton, bendButton, undoBend].filter(Boolean));
      el.append(colorGroup, typeCtl, ...stationFields('新站'), curveCtl, speedCtl);
      if (sysCtl) { sysCtl.classList.add('to-system'); el.insertBefore(sysCtl, colorGroup); }
      el.append.apply(el, snapCtl());
    } else if (T.tool === 'station') {
      // 建站工具的两种建设（v3.7）：车站，或两座车站之间的换乘通道
      const modeCtl = grp('建设', segc(T.stationMode || 'station', [['station', '车站', '新建车站，或点击轨道插入车站'], ['link', '换乘通道', '换乘通道最长 ' + CFG.link.maxM + ' m、不能隔河']], function (v) { T.stationMode = v; T.linkFrom = null; }));
      modeCtl.classList.add('to-mode');
      if (T.stationMode === 'link') {
        const from = T.linkFrom && net.stations[T.linkFrom], LK = CFG.link;
        el.append(modeCtl, hint('link', from ? '已选「' + from.name + '」· 再点另一座车站 · 点空地取消' : '先点一座车站，再点另一座车站'),
          grp('通道', segc(T.linkWidth || 'std', [['std', '标准', '标准通道：每小时约 ' + U.fmtInt(LK.cap.std) + ' 人次'], ['wide', '加宽', '加宽并加装自动步道：走得更快，每小时约 ' + U.fmtInt(LK.cap.wide) + ' 人次，造价约 ' + LK.wideK + ' 倍']], function (v) { T.linkWidth = v; })));
      } else {
        el.append(modeCtl, hint('station', '点空地建站 · 长按拖动定站台方向和长度 · 点轨道插站'), typeCtl, ...stationFields('站厅'));
        el.append.apply(el, snapCtl());
      }
    } else if (T.tool === 'edit') {
      el.appendChild(hint('pencil', '拖菱形加转弯点 · 双击删除 · Ctrl+点击多选 · 选中车站调整站台', '双击删除转弯点。选中车站后拖圆形手柄旋转，拖方块调长度，拖彩色菱形移动站台。'));
      el.append.apply(el, snapCtl());
    } else if (T.tool === 'measure') {
      el.append(hint('ruler', '依次点击量距离 · 靠近车站时吸附 · 右键结束', '依次点选测距，靠近车站时自动吸附'), typeCtl);
      if (T.meas.pts.length) el.appendChild(h('button', { class: 'btn sm ghost', onclick: function () { T.clearMeasure(); } }, '清除'));
      el.appendChild(h('button', { class: 'btn sm ghost', 'data-key': 'Esc', onclick: function () { T.setTool('select'); } }, ic('close'), '退出测距'));
    } else if (T.tool === 'demolish') {
      if (nMulti) el.append(hint('bulldozer', '已选 ' + nMulti + ' 项 · 点击已选对象或按 Enter 拆除 · 点击别处取消'),
        h('button', { class: 'btn sm danger', 'data-tip': '拆除所选（进入草案，可一次撤销）', onclick: function () { self.demolishMulti(); } }, ic('bulldozer'), '拆除所选'),
        h('button', { class: 'btn sm ghost', 'data-key': 'Esc', onclick: function () { self.clearMulti(); } }, '取消选择'));
      else el.appendChild(hint('bulldozer', '悬停查看变化 · 点击拆除 · Ctrl+点击多选 · Shift+拖动框选', '点选车站或轨道加入拆除草案，确认建设后生效'));
    }
    el.classList.toggle('has-snap', gridOn && T.tool !== 'demolish' && T.tool !== 'measure');   // 窄窗口中把说明文字收成图标，给吸附开关留出位置
    el.classList.toggle('has-color', T.tool === 'line');
    el.classList.remove('hidden');
    el.scrollTop = scrollTop;
  };
  // 绘线起点是多条线路的端点时：在车站旁弹出选择框，确认延长哪条线路（或改为新线路）。
  // 默认项已预选（当前选中的线路优先）；不选择而直接继续点击地图时按默认项绘制。数字键 1–9 选择，Esc 关闭
  UI.prototype.showLinePicker = function (sid, lids) {
    this.closeLinePicker();
    const g = this.g(), T = this.tools, net = g.draft ? g.draft.net : g.net, s = net.stations[sid];
    if (!s) return;
    const self = this, opts = [];
    for (const lid of lids) {
      const L = net.lines[lid], tp = M.lineTopo(net, lid);
      // 线路另一端的终点名，帮助区分方向相近的线路
      const other = (tp.leaves || []).filter(function (x) { return x !== sid; }).map(function (x) { return net.stations[x] && net.stations[x].name; }).filter(Boolean);
      opts.push({ lid: lid, color: AX.line(L), label: '延长 ' + L.name, sub: (other.length ? '另一端：' + other.slice(0, 2).join('、') + ' · ' : '') + tp.stations.length + ' 站' });
    }
    opts.push({ lid: 'new', color: T.nextLineColor(), label: '新建线路', sub: '从「' + s.name + '」开始，与已有线路换乘' });
    const box = h('div', { class: 'line-picker glass', role: 'dialog', 'aria-label': '选择要延长的线路' },
      h('div', { class: 'lp-h' }, ic('route', 15), h('b', null, '「' + s.name + '」是 ' + lids.length + ' 条线路的端点'), h('button', { class: 'iconbtn', 'data-tip': '关闭（保留当前选择）', 'data-key': 'Esc', onclick: function () { self.closeLinePicker(); } }, ic('close', 15))),
      h('div', { class: 'lp-sub tiny muted' }, '选择要继续绘制的线路，然后点击车站或空地'));
    const btns = opts.map(function (o, i) {
      const b = h('button', { class: 'lp-opt' + (T.lineChoice === o.lid ? ' on' : ''), onclick: function () { pick(i); } },
        h('kbd', null, String(i + 1)), h('span', { class: 'lp-sw', style: { background: o.color } }), h('span', { class: 'grow' }, h('b', null, o.label), h('small', null, o.sub)), T.lineChoice === o.lid ? ic('check', 15) : null);
      box.appendChild(b);
      return b;
    });
    const pick = function (i) {
      const o = opts[i]; if (!o || T.chain !== sid) return false;
      T.lineChoice = o.lid; T.lineLock = true;
      snd('soft'); self.renderToolOpts(); self.closeLinePicker();
      self.toast(o.lid === 'new' ? '从「' + s.name + '」开始新建线路' : '从「' + s.name + '」' + o.label, 'info');
      return true;
    };
    document.body.appendChild(box);
    box._place = function () {
      const v = self.viewport(), z = CM.Settings.scale(), q = self.R.P(s.x, s.y, 0);
      let top = v.top + 8, bottom = v.bottom - 8;
      box.style.maxWidth = Math.max(0, v.right - v.left - 16) / z + 'px';
      if (self.compact()) {
        const spaceTop = Math.max(top, self.top.getBoundingClientRect().bottom + 6);
        const spaceBottom = Math.min(bottom, self.toolbar.getBoundingClientRect().top - 8);
        const first = btns[0];
        // 短横屏的空隙放不下标题和第一项时，让选择框使用安全区内的可视空间。
        if (spaceBottom - spaceTop >= (first.offsetTop + first.offsetHeight + 9) * z) {
          top = spaceTop; bottom = spaceBottom;
        }
      }
      box.style.maxHeight = Math.max(0, bottom - top) / z + 'px';
      const r = box.getBoundingClientRect();
      let x = q.x + 22;
      if (x + r.width > v.right - 8) x = q.x - r.width - 22;
      box.style.left = U.clamp(x, v.left + 8, Math.max(v.left + 8, v.right - r.width - 8)) / z + 'px';
      box.style.top = U.clamp(q.y - r.height / 2, top, Math.max(top, bottom - r.height)) / z + 'px';
    };
    box._place();
    this.linePicker = { el: box, sid: sid, pick: pick, btns: btns };
  };
  UI.prototype.closeLinePicker = function () {
    if (!this.linePicker) return;
    const el = this.linePicker.el; this.linePicker = null;
    el.classList.add('out'); setTimeout(function () { el.remove(); }, 180);
  };
  UI.prototype.escape = function () {
    if (this._dvPick && CM.DevelopmentUI.cancelPick(this)) return;
    if (!this.screen.classList.contains('hidden')) { if (this.screenEsc) this.screenEsc(); return; }
    if (CM.NetMap && CM.NetMap.isOpen()) { CM.NetMap.close(); return; }
    if (CM.Stats && CM.Stats.isOpen()) { CM.Stats.close(); return; }
    if (this.linePicker) { this.closeLinePicker(); return; }
    if (this.dropdown) { this.closeMenu(); return; }
    if (this.layerPanelOpen()) { this.toggleLayerPanel(false); return; }
    if (this.searchEl) { this.closeSearch(); return; }
    if (this.R.hl) { this.R.setHighlight(null); return; }
    if (this.multi) { this.clearMulti(); return; }
    if (this.stack.length) { this.closePanel(); return; }   // Esc 先收起右侧面板（指标自带的图层随之恢复），再按一次关闭仍开着的图层
    if (this.layer !== 'none') { this.setLayer('none'); return; }
    this.select(null);
  };

  // ======================== 草案栏 ========================
  // 从同一份原文创建提示和读屏标签，切换语言时两者都能重新翻译。
  const draftHint = text => ({ 'data-tip': text, 'aria-label': text });
  UI.prototype.renderDraftbar = function () {
    const g = this.g(); const bar = this.draftbar;
    if (!g || !g.draft) { bar.classList.add('hidden'); this._dbKey = null; this._dbEval = null; return; }
    const ev = g.draftEval(), can = g.canConfirm();
    const key = g.draft.ver + '|' + (g.fleet && g.fleet.ver) + '|' + g.clock.y + '|' + can.ok + '|' + Math.round(g.econ.funds) + '|' + g.draft.pred.state + '|' + g.draft.undo.length + '|' + g.draft.redo.length;
    if (key === this._dbKey && ev === this._dbEval) return;
    this._dbKey = key; this._dbEval = ev;
    bar.classList.remove('hidden');
    bar.innerHTML = '';
    const self = this, n = ev.changes.add.length + ev.changes.mod.length + ev.changes.del.length;
    bar.append.apply(bar, [
      h('div', { class: 'db-summary' },
        h('button', { class: 'db-main', ...draftHint('查看草案详情：变更、费用与效果预测'), onclick: function () { self.openPage('build', null, { root: true }); } },
          h('span', { class: 'pulse' }), h('b', null, '草案'), h('span', { class: 'muted' }, n + ' 项'), h('span', { class: 'cost' }, ic('coin'), U.fmtMoney(ev.total))),
        ev.conflicts.length ? h('button', { class: 'cfbadge', 'aria-label': ev.conflicts.length + ' 处冲突', 'data-tip': '查看冲突位置与解决办法', onclick: function () { self.showConflicts(); } }, ic('error'), h('span', {class:'db-count','aria-hidden':'true'}, ev.conflicts.length), h('span', {class:'db-full'}, ev.conflicts.length + ' 处冲突')) : null,
        ev.warnings.length && !ev.conflicts.length ? h('button', { class: 'cfbadge warn', ...draftHint('查看提示'), onclick: function () { self.open['dr-warn'] = true; self.openPage('build', null, { root: true }); } }, ic('warn'), ev.warnings.length) : null,
        this.archaeoChip(g, ev)),
      h('span', { class: 'db-sep' }),
      h('button', { class: 'iconbtn', ...draftHint('撤销'), 'data-act': 'build.undo', onclick: function () { self.undo(); }, disabled: !g.draft.undo.length }, ic('undo')),
      h('button', { class: 'iconbtn', ...draftHint('重做'), 'data-act': 'build.redo', onclick: function () { self.redo(); }, disabled: !g.draft.redo.length }, ic('redo')),
      h('button', { class: 'btn sm ghost danger', ...draftHint('放弃全部修改（不产生费用）'), onclick: function () { self.discardDraft(); } }, '放弃'),
      h('button', { class: 'btn sm primary', 'aria-label': '确认建设', 'data-tip': can.ok ? '确认后立即建成并投入运营' : can.reason, 'data-act': can.ok ? 'build.confirm' : null, disabled: !can.ok, onclick: function () { self.confirmDraft(); } }, ic('hammer'), h('span', { class: 'full-label' }, '确认建设'), h('span', { class: 'tb-short', 'aria-hidden': 'true' }, 'Build'))
    ].filter(Boolean));
  };
  // 撤销 / 重做：按钮与快捷键共用；之后结束当前绘线，下一次点击重新选择起点
  UI.prototype.undo = function () {
    if (this.tools.cancelDrag()) return true;
    const g = this.g(); if (!g || !g.undo()) return false;
    snd('undo');
    return true;
  };
  UI.prototype.redo = function () {
    if (this.tools.cancelDrag()) return true;
    const g = this.g(); if (!g || !g.redo()) return false;
    snd('redo');
    return true;
  };
  // 草案变化后：选中对象已不存在时取消选择
  UI.prototype.syncSelection = function () {
    const g = this.g(), sel = this.selection; if (!g || !sel) return;
    const net = g.draft ? g.draft.net : g.net;
    if ((sel.kind === 'station' && !net.stations[sel.id]) || (sel.kind === 'seg' && !net.segments[sel.id])) this.selection = null;
    if (this.multi) this.pruneMulti && this.pruneMulti();
  };
  // 草案变化后刷新当前的建设、车站、线路页（控件始终反映最新草案；保留展开状态与滚动位置）
  UI.prototype.refreshObjectPage = function () {
    const top = this.stack[this.stack.length - 1];
    if (!top) return;
    if (['build', 'station', 'line', 'multi'].indexOf(top.kind) < 0) return;
    const a = document.activeElement;
    if (a && this.rBody.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) { this._pendingRefresh = true; return; }
    this.renderPage(false);
  };
  // 打开冲突列表并定位到第一处
  UI.prototype.showConflicts = function () {
    const g = this.g(); if (!g || !g.draft) return;
    const ev = g.draftEval();
    this.open['dr-conflicts'] = true;
    this.openPage('build', null, { replaceTop: true });
    if (ev.conflicts.length) { const c = ev.conflicts[0]; this.hoverConflict = c.n; this.flyTo(c.x, c.y, Math.max(this.R.cam.zoom, 20)); }
    const el = this.rBody.querySelector('.cf-list');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  UI.prototype.confirmDraft = function () {
    const g = this.g();
    // 记录新增的线路、车站与区段，用于建成反馈
    const dn = g.draft ? g.draft.net : null, on = g.net;
    const newLines = [], newSt = [], newSeg = [];
    if (dn) {
      for (const id in dn.lines) if (!on.lines[id]) newLines.push(dn.lines[id]);
      for (const id in dn.stations) if (!on.stations[id]) newSt.push(dn.stations[id]);
      for (const id in dn.segments) if (!on.segments[id]) newSeg.push(dn.segments[id]);
    }
    const r = g.confirmDraft();
    if (!r.ok) { this.toast(r.reason, 'bad'); snd('error'); return; }
    // 通车音效按新建区段所属线路车辆的型式（v3.6）：有轨电车、轻轨、胶轮车各一套，混建时取段数最多的一种
    let bs = 'build'; const FL = CM.Fleet;
    if (FL && FL.formForLine && newSeg.length) { const LF = FL.lineForms(g), cnt = {}; let bn = 0; for (const s of newSeg) { const k = FL.sfxOf(FL.formForLine(g, s.line, g.net.lines[s.line], LF)); cnt[k] = (cnt[k] || 0) + 1; if (cnt[k] > bn) { bn = cnt[k]; bs = 'build' + k; } } }
    // 同一批建设仅反馈一次。按新旧线网中实际接入的线路数判定换乘。
    if (newSeg.length && M.withSegIndex([g.net, on], () => newSeg.some(seg => [seg.a, seg.b].some(id => {
      const station = g.net.stations[id];
      return station && !station.v && M.stationLines(g.net, id).length >= 2 &&
        (!on.stations[id] || M.stationLines(on, id).length < 2);
    })))) bs = bs.replace('build', 'transfer');
    snd(bs);
    const R = this.R, net = g.net;
    for (const s of newSeg) {
      const ln = net.lines[s.line]; if (!ln || !net.segments[s.id]) continue;
      try { R.addFx('trace', 0, 0, { pts: M.segGeom(net, net.segments[s.id], g.city).pts, color: AX.line(ln), type: net.segments[s.id].type }); } catch (e) { /* 几何不可用时跳过 */ }
    }
    newSt.forEach(function (s, k) { const ln = M.stationLines(net, s.id).map(function (l) { return net.lines[l]; })[0]; R.addFx('burst', s.x, s.y, { color: ln ? AX.line(ln) : '#2f6fb6', delay: 0.25 + k * 0.08, type: s.type }); });
    if (newLines.length) {
      const L = newLines[0];
      const n = M.lineTopo(net, L.id).stations.length;
      this.celebrate(L.name + ' 开通运营', n + ' 座车站 · 乘客正在规划新的出行路线', AX.line(L));
    }
    this.hoverConflict = null;
    this.renderDraftbar(); this.renderToolOpts();
    if (this.stack.length && this.stack[this.stack.length - 1].kind === 'build') this.rerenderPage();
  };
  UI.prototype.discardDraft = function () {
    const g = this.g(); if (!g.draft) return;
    const ev = g.draftEval();
    const self = this;
    const doIt = function () { snd('discard'); g.cancelDraft(); self.hoverConflict = null; self.toast('已放弃草案，正式网络与资金未改变', 'info'); self.renderDraftbar(); self.rerenderPage(); };
    if (!ev.changed) { doIt(); return; }
    this.confirm('放弃建设草案？', '草案中的 ' + (ev.changes.add.length + ev.changes.mod.length + ev.changes.del.length) + ' 项修改将被丢弃，不产生任何费用。', '放弃草案', doIt, true, 'trash');
  };
  // 拆除影响预览（缓存到草案变化为止）
  UI.prototype.demolishImpact = function (t) {
    const g = this.g(); if (!g || !t) return null;
    const net = g.draft ? g.draft.net : g.net, ver = g.draft ? g.draft.ver : -1;
    // 多选与单个对象分开缓存：多选时悬停其他对象不用反复重算
    const many = t.kind === 'many', slot = many ? '_impMany' : '_imp', id = many ? t.stations.concat(t.segs).join(',') : t.id, c = this[slot];
    if (c && c.net === net && c.ver === ver && c.kind === t.kind && c.id === id) return c.v;
    let v = null;
    if (many || (t.kind === 'station' && net.stations[t.id]) || (t.kind === 'seg' && net.segments[t.id])) { try { v = M.demolishImpact(net, t); } catch (e) { console.error(e); } }
    this[slot] = { net: net, ver: ver, kind: t.kind, id: id, v: v };
    return v;
  };
  // 拆除车站或区段（进入草案），并说明实际网络变化
  UI.prototype.demolish = function (t) {
    const g = this.g(); if (!g) return;
    const net = g.draft ? g.draft.net : g.net;
    const imp = this.demolishImpact(t);
    let label = '';
    if (t.kind === 'station') { const s = net.stations[t.id]; if (!s) return; label = '车站「' + s.name + '」'; }
    else { const sg = net.segments[t.id]; if (!sg) return; label = '轨道 ' + (net.lines[sg.line] ? net.lines[sg.line].name + ' ' : '') + net.stations[sg.a].name + '—' + net.stations[sg.b].name; }
    const r = g.edit(function (n) { return { notes: t.kind === 'station' ? M.removeStation(n, t.id) : M.removeSegment(n, t.id) }; });
    if (r && r.error) { this.toast(r.error, 'bad'); return; }
    snd('demolish');
    this.toast('已在草案中拆除' + label + (imp && imp.lines.length ? '：' + imp.lines.slice(0, 3).join('；') + (imp.lines.length > 3 ? ' 等' : '') : ''), 'info');
    this.select(null);
  };
  // 拆除所选（多选）：作为一步进入草案，可一次撤销
  UI.prototype.demolishMulti = function () {
    const g = this.g(), mu = this.multi; if (!g || !mu) return;
    const net = g.draft ? g.draft.net : g.net, R = this.R;
    const st = Array.from(mu.stations).filter(function (id) { return net.stations[id]; }), sg = Array.from(mu.segs).filter(function (id) { return net.segments[id]; }), n = st.length + sg.length;
    if (!n) { this.clearMulti(); return; }
    const imp = this.demolishImpact({ kind: 'many', stations: st, segs: sg });
    for (const id of st) R.addFx('dust', net.stations[id].x, net.stations[id].y);
    for (const id of sg) { const gp = M.segGeom(net, net.segments[id], g.city).pts; for (let k = 0; k < gp.length; k += Math.max(1, Math.floor(gp.length / 3))) R.addFx('dust', gp[k][0], gp[k][1], { small: true }); }
    const r = g.edit(function (nn) { return { notes: M.removeMany(nn, st, sg) }; });
    if (r && r.error) { this.toast(r.error, 'bad'); return; }
    snd('demolish');
    this.clearMulti();
    this.toast('已在草案中拆除 ' + n + ' 项' + (imp && imp.lines.length ? '：' + imp.lines.slice(0, 2).join('；') + (imp.lines.length > 2 ? ' 等' : '') : ''), 'info');
    this.select(null);
  };
  // 执行冲突的修复建议
  UI.prototype.applyFix = function (fix) {
    const g = this.g(), net = g.draft ? g.draft.net : g.net;
    if (fix.op === 'editStation') {
      const s = net.stations[fix.station]; if (!s || s.tk) return;
      this.tools.setTool('edit'); this.select({ kind: 'station', id: fix.station }, true); this.openPage('build', null, { replaceTop: true });
      this.flyTo(s.x, s.y, Math.max(this.R.cam.zoom, 26));
      this.toast('已选中「' + s.name + '」：直接拖动车站到新位置', 'info');
      return;
    }
    if (fix.op === 'editSeg') {
      const s = net.segments[fix.seg]; if (!s) return;
      this.tools.setTool('edit'); this.select({ kind: 'seg', id: fix.seg }, true); this.openPage('build', null, { replaceTop: true });
      const A = net.stations[s.a], B = net.stations[s.b];
      this.flyTo((A.x + B.x) / 2, (A.y + B.y) / 2, Math.max(this.R.cam.zoom, 22));
      this.toast('已选中该区段：拖动圆点移动转弯点，拖动菱形添加转弯点', 'info');
      return;
    }
    if (fix.op === 'restoreStation') {
      const o = g.net.stations[fix.station];
      if (!o) return;
      g.edit(function (n) { const s = n.stations[fix.station]; if (s) { s.x = o.x; s.y = o.y; s.type = o.type; if (o.lv) s.lv = Object.assign({}, o.lv); else delete s.lv; CM.Metro.normalizeLevels(n); } });
      this.toast('已撤回「' + o.name + '」的位置与建设方式修改', 'good');
      return;
    }
    const r = g.edit(function (n) { return M.applyFix(n, fix, g.net); });
    if (r && r.error) { this.toast(r.error, 'bad'); return; }
    if (r && r.notes) for (const n of r.notes) this.toast(n, 'info');
    if (fix.op !== 'autoFit') this.toast('已在草案中应用：' + fix.label, 'good');
  };

  // ======================== 图层坞 ========================
  UI.prototype.renderDock = function () {
    const card = this.legendCard;
    const urbanFocus=this.layer==='dev' && card.contains(document.activeElement) ? document.activeElement.dataset.urbanControl : null;
    if (card.contains(document.activeElement)) document.activeElement.blur();
    for (const x of LAYERS) if (this.dockBtns[x.id]) {
      const b=this.dockBtns[x.id], on=this.layer===x.id;
      b.classList.toggle('on',on); b.setAttribute('aria-pressed',String(on));
    }
    const L = this.layer === 'forecast' ? UI.DRAFT_LAYER : LAYERS.find((x) => x.id === this.layer);
    // 「图层」按钮：开启图层时显示该图层的颜色与图标
    const lb = this.layerBtn;
    if (lb && lb._layer !== this.layer) {
      lb._layer = this.layer; lb.innerHTML = '';
      lb.append(ic(L ? L.icon : 'layers'), h('span', { class: 'lb' }, '图层'));
      lb.classList.toggle('on', !!L); if (L) lb.style.setProperty('--lc', L.color); else lb.style.removeProperty('--lc');
      lb.setAttribute('data-tip', L ? '图层：' + L.name + ' · 点击更换或关闭' : '图层');
    }
    const hidden = !L || !this.g();
    card.inert = hidden; card.setAttribute('aria-hidden', hidden ? 'true' : 'false');
    if (hidden) { card.classList.add('hidden'); this.placeFeed(); return; }
    const previousBody = card.querySelector('.lc-body');
    const scrollTop = previousBody ? previousBody.scrollTop : 0;
    card.innerHTML = '';
    const self = this;
    const badge = h('span', { class: 'badge lc-badge' }, ic(L.icon)); badge.style.background = L.color;
    this._revenueLegend = L.id === 'tod' ? this.R.stationRevenue() : null;
    card.append(h('div', { class: 'lc-head' }, badge, h('div', { class: 'p-title' }, L.name), h('button', { class: 'iconbtn', 'data-tip': '关闭图层', onclick: function () { self.setLayer('none'); } }, ic('close'))),
      h('div', { class: 'lc-body' }, this.legend(L.id)));
    card.lastElementChild.scrollTop = scrollTop;
    card.classList.remove('hidden');
    if(urbanFocus)card.querySelector('[data-urban-control="'+urbanFocus+'"]')?.focus({preventScroll:true});
    this.placeFeed();
  };
  UI.prototype.setLayer = function (id, day) {
    if (id === 'commute') id = 'flow';
    const changed = id !== this.layer;
    if (changed) snd('layer');
    this.R.changeLayer(id, day);
    this.layer = id; this.renderDock();
    if (changed && this.topIs(['metric']) && !this.right.classList.contains('closed')) this.rerenderPage();
  };
  UI.prototype.layerPanelOpen = function () { return !!this.layerPanel && !this.layerPanel.classList.contains('hidden'); };
  UI.prototype.toggleLayerPanel = function (open) {
    const p = this.layerPanel, on = open == null ? !this.layerPanelOpen() : !!open;
    if (on && (!this.g() || this.blocking())) return;
    if (on === this.layerPanelOpen()) return;
    if (!on && p.contains(document.activeElement)) this.layerBtn.focus();
    p.classList.toggle('hidden', !on); p.inert = !on;
    document.body.classList.toggle('layer-panel-open', on);
    this.layerBtn.classList.toggle('open', on); this.layerBtn.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (!on) { this.dockBtns = {}; this._lpKey = null; this.queueLayout(); return; }
    snd('open');
    this.closeTimeOptions();
    this.measureLayout();
    this.renderLayerPanel();
  };
  UI.prototype.syncMetricLayer = function (key) {
    const p = key && this.pills[key], want = p && p.layer ? p.layer : null, a = this._autoLayer;
    if (a && a.layer !== want) { this._autoLayer = null; if (this.layer === a.layer) this.setLayer(a.prev); }
    if (want && (!this._autoLayer || this._autoLayer.layer !== want)) {
      this._autoLayer = { layer: want, prev: this.layer === want ? 'none' : this.layer };
      if (this.layer !== want) this.setLayer(want);
    }
  };
  // Z 向前、X 向后循环切换分析图层，包含关闭图层。
  UI.prototype.cycleLayer = function (dir) {
    const ids = ['none'].concat(LAYERS.map(function (L) { return L.id; }));
    const k = Math.max(0, ids.indexOf(this.layer));
    const next = ids[(k + (dir < 0 ? ids.length - 1 : 1)) % ids.length];
    this.setLayer(next);
    if (next !== 'none') { const L = LAYERS.find(function (x) { return x.id === next; }); if (L) this.toast('图层：' + L.name, 'info'); }
  };
  // 快速保存（键位「保存进度」）：立即保存到自动存档并提示
  UI.prototype.quickSave = function () {
    const self = this;
    if (!this.g()) return;
    this.doAutosave(true).then(function (r) { if (r && r.ok) self.toast('进度已保存', 'good'); else if (r && r.error) self.toast('未能保存：' + r.error, 'warn'); });
  };
  // 图例：只保留读图所需的色标与一句说明
  UI.prototype.legend = function (id) {
    const self = this, R = this.R;
    const box = h('div', { class: 'legend' });
    const grad = function (stops, a, b) { box.append(h('div', { class: 'bar', style: { background: 'linear-gradient(90deg,' + stops.map(AX.color).join(',') + ')' } }), h('div', { class: 'row between tiny muted' }, h('span', null, a), h('span', null, b))); };
    const li = function (col, text, kind) { col = AX.color(col); box.appendChild(h('div', { class: 'li' }, h('span', { class: kind === 'line' ? 'swatch' : (kind === 'ring' ? 'dot ring' : 'dot'), style: kind === 'ring' ? { borderColor: col } : { background: col } }), text)); };
    const opts = function (key, list) {
      const ctl = h('div', { class: 'seg-ctl sm', style: { margin: '2px 0 8px' } });
      for (const o of list) ctl.appendChild(h('button', {
        class: R.layerOpt[key] === o[0] ? 'on' : '', 'aria-pressed':String(R.layerOpt[key] === o[0]), 'data-silent':'1',
        onclick: function () {
          snd('soft');
          if (key === 'gapDt') self.setLayer('gap', o[0]);
          else { R.layerOpt[key] = o[0]; self.renderDock(); }
        }
      }, o[1]));
      box.appendChild(ctl);
    };
    const CC = AX.enabled() ? AX.statuses() : CM.Renderer.CONG_COLS;
    let note = '';
    switch (id) {
      case 'pop': grad(['#ffe296', '#f99e4c', '#de5434'], '0', '6 万人/km²'); note = '每个街区的常住人口密度（每月更新）。'; break;
      case 'jobs':
        opts('jobsView', [['mix','职住结构'],['homes','居住'],['work','就业']]);
        if (R.layerOpt.jobsView !== 'work') li('#f0963c', '以住宅为主');
        if (R.layerOpt.jobsView === 'mix') li('#9aa0b0', '职住混合');
        if (R.layerOpt.jobsView !== 'homes') li('#3468d6', '以就业岗位为主');
        note = '颜色越深，人口与岗位越密集。'; break;
      case 'cong': {
        // v2.3 重新设计：「拥堵程度」看当前时刻或工作日早高峰；「拥堵变化」与对比基准（最近一次新增车站的建设前、一年前）相比
        const g = self.g(), v = R.layerOpt.cong || 'now', diff = v === 'build' || v === 'year';
        const seg = function (list, cur, set) { const ctl = h('div', { class: 'seg-ctl sm', style: { margin: '2px 0 8px' } }); for (const o of list) ctl.appendChild(h('button', { class: cur === o[0] ? 'on' : '', 'data-silent': '1', onclick: function () { set(o[0]); snd('soft'); self.renderDock(); } }, o[1])); box.appendChild(ctl); };
        seg([['lvl', '拥堵程度'], ['diff', '拥堵变化']], diff ? 'diff' : 'lvl', function (k) { if (k === (diff ? 'diff' : 'lvl')) return; if (k === 'diff') { R._congL = v; R.layerOpt.cong = R._congD || 'build'; } else { R._congD = v; R.layerOpt.cong = R._congL || 'am'; } });
        if (diff) {
          seg([['build', '建设以来'], ['year', '一年来']], v, function (k) { R.layerOpt.cong = k; });
          const ref = g && g.congRefFor ? g.congRefFor(v) : null, DC = CM.Renderer.DIFF_COLS();
          if (ref) {
            li(DC[0], '明显缓解', 'line'); li(DC[1], '有所缓解', 'line'); li(DC[2], '基本不变', 'line'); li(DC[3], '有所加重', 'line'); li(DC[4], '明显加重', 'line');
            box.appendChild(h('div', { class: 'tiny muted', style: { margin: '6px 0 2px' } }, '对比：' + Math.floor(ref.ym / 12) + ' 年 ' + (ref.ym % 12 + 1) + ' 月' + (v === 'build' && ref.label ? '（' + ref.label + (ref.label === '手动设定' ? '' : ' 建设前') + '）' : '')));
          } else box.appendChild(h('div', { class: 'tiny muted', style: { margin: '2px 0 6px' } }, v === 'build' ? '确认一次新增车站的建设后开始对比。' : '年度基准每年 1 月更新。'));
          if (g && g.compiled.routes.length) { const hm = g.model.habitMean(); box.appendChild(h('div', { class: 'lg-habit', 'data-tip': '按人口平均：车站开通后约 3 年，周边居民的出行习惯逐步转向地铁' }, h('span', null, '车站周边出行习惯'), h('i', null, h('em', { style: { width: Math.round(hm * 100) + '%' } })), h('b', null, U.fmtPct(hm, 0)))); }
          if (g) box.appendChild(h('button', { class: 'btn sm ghost', style: { marginTop: '6px' }, onclick: function () { const sn = g.congSnapshot(); if (!sn) { self.toast('交通数据正在更新，稍后再试', 'info'); return; } sn.label = '手动设定'; (g.congRef || (g.congRef = {})).build = sn; R.layerOpt.cong = 'build'; self.markUnsaved(); self.renderDock(); self.toast('已把现在设为拥堵变化的对比基准', 'good'); } }, ic('flag', 13), '从现在开始对比'));
          note = '工作日早高峰拥堵比下降 0.03 表示缓解，下降 0.12 表示明显缓解。';
          break;
        }
        seg([['now', '当前时刻'], ['am', '工作日早高峰']], v, function (k) { R.layerOpt.cong = k; });
        li(CC[0], AX.enabled() ? '畅通 · 实线' : '畅通', 'line'); li(CC[1], AX.enabled() ? '缓行 · 长虚线' : '缓行', 'line'); li(CC[2], AX.enabled() ? '拥堵 · 点线' : '拥堵', 'line'); li(CC[3], AX.enabled() ? '严重拥堵 · 点划线' : '严重拥堵', 'line'); note = '颜色按实际行驶时间 ÷ 自由流时间：<1.15 畅通，1.15–1.35 缓行，1.35–1.60 拥堵，≥1.60 严重拥堵；显示较拥堵方向。可切换工作日早高峰，与任务和建设效果使用同一口径；「拥堵变化」显示地铁开通以来道路的缓解。'; break;
      }
      case 'flow': {
        opts('flow', [['all','全部'],['car','非地铁'],['metro','地铁'],['commute','通勤方向']]);
        if (R.layerOpt.flow === 'all') { li('#80869a','全部出行','line'); li('#2166cc','其中乘地铁（箭头中间的蓝色部分）','line'); }
        if (R.layerOpt.flow === 'commute') li('#275caf',CM.I18n?.get()==='en'?'Commute, both directions':'上下班通勤','line');
        const sc = R.rateScales?.flow || {lo:15, hi:45};
        grad(['#40aa78', '#f5c850', '#cd3232'], sc.lo + ' 分钟以内', sc.hi + ' 分钟以上');
        note = CM.I18n?.get()==='en'?'The colors show commute time. Thicker arrows mean more trips. Tap an area to see destinations.':'底色表示通勤时间，箭头越粗，出行人数越多。点选片区查看去向。';
        break;
      }
      case 'cover': opts('cover', [['time', '步行时间'], ['station', '所属车站'], ['access','接驳范围']]);
        if (R.layerOpt.cover === 'access') {
          li(AX.category(0,'#20936e'),'步行可达'); li(AX.category(1,'#287fc8'),'骑行接驳'); li(AX.category(2,'#9962c7'),'公交接驳'); li(AX.category(3,'#ce7429'),'驾车接驳');
          note = '按片区估算。打开车站的客流页，可查看该站接驳范围。'; break;
        }
        if (R.layerOpt.cover === 'station') { li('rgba(20,162,82,0.5)', '每个颜色块为步行最近的车站（细线为分界）'); li('#d73027', '人口密集但无地铁'); }
        else { li('#1b7837', '步行 5 分钟内'); li('#5aae61', '步行 10 分钟内'); li('#acdc8c', '步行 15 分钟内'); li('#d73027', '人口密集但无地铁'); }
        li('#c0392b', '地面铁路（无道口、地道或天桥处阻隔步行）', 'line');
        note = '沿道路计算步行时间。河流和地面铁路可能迫使行人绕行。'; break;
      case 'station': opts('stView', [['flow', '全日客流'], ['load', '高峰负荷']]); opts('stDt', [['avg', '周平均'], ['wd', '工作日'], ['we', '周末']]);
        if (R.layerOpt.stView === 'load') { li('#2fa36b', '高峰小时满载率 < 60%', 'line'); li('#e8a33a', '60%–100%', 'line'); li('#d93a3a', '超过 100%（拥挤）', 'line'); li('rgba(217,58,58,0.85)', '车站高峰负荷超过能力'); note = '高峰小时客流 ÷ 运力。'; }
        else { opts('station', [['all', '合计'], ['in', '进站'], ['out', '出站'], ['xfer', '换乘']]); li('rgba(31,143,191,0.8)', '高峰负荷正常（< 60%）'); li('rgba(240,160,32,0.85)', '负荷较高（60%–100%）'); li('rgba(217,58,58,0.85)', '超过车站能力'); note = '圆越大客流越大，颜色为高峰负荷。'; }
        note = (self.g() && self.g().model.stDaily && self.g().compiled.routes.length ? '' : '还没有运营线路或客流仍在计算。') + note + ' 统计口径：' + { avg: '周平均（5 个工作日 + 2 个周末日）', wd: '工作日', we: '周末' }[R.layerOpt.stDt] + '。'; break;
      case 'fac': {
        opts('facP', [['all', '设施类'], ['sc', '上学'], ['sh', '购物'], ['md', '医疗'], ['lz', '休闲'], ['hb', '枢纽'], ['hw', '通勤']]);
        opts('facDt', [['wd', '工作日'], ['we', '周末']]);
        if(CM.Life?.enabled()){
          const filter=h('select',{class:'fac-type','aria-label':'设施类型',style:{width:'100%',maxWidth:'100%',minHeight:'34px',padding:'4px 8px',margin:'0 0 8px',border:'1px solid var(--line-strong)',borderRadius:'8px'},
            onchange:e=>{R.layerOpt.facType=e.target.value;R.layerOpt.facP='all';self.renderDock();}});
          const game=self.g(), available=new Set((game?.model?.fn?.list || []).map(f=>f.t));
          self._facilityKey=game?.model?.fn?.key;
          filter.appendChild(h('option',{value:'all'},'全部设施'));
          for(const [key,type] of Object.entries(CM.Fac.TYPES))if(available.has(key))filter.appendChild(h('option',{value:key},type.name));
          filter.value=available.has(R.layerOpt.facType)?R.layerOpt.facType:'all';
          R.layerOpt.facType=filter.value;
          box.appendChild(filter);
        }else R.layerOpt.facType='all';
        const TR = CFG.trips;
        if (R.layerOpt.facP === 'all') { for (const k of ['sc', 'sh', 'md', 'lz']) li(AX.category(TR.keys.indexOf(k), TR.color[k]), TR.name[k] + '为主的片区'); }
        else li(AX.category(TR.keys.indexOf(R.layerOpt.facP), TR.color[R.layerOpt.facP]), TR.name[R.layerOpt.facP] + '吸引（片区汇总）');
        li('#7a8699', AX.enabled() ? '圆点大小为日到访量；外环由紫到蓝表示地铁比例提高，可点击查看数值' : '圆点：重要设施（大小为日到访量，外环越绿乘地铁比例越高）', 'ring');
        note = (CM.DATA.bg ? "片区颜色为普通设施（中小学、社区商业、诊所、街区公园等）按片区汇总的吸引出行；重要设施单独计算，点击圆点查看详情。设施位置与年份为史实参考，规模为估算，到访量为模拟结果（道路、背景交通及地铁出行）。" : '片区颜色为普通设施（中小学、社区商业、诊所、街区公园等）按片区汇总的吸引出行；重要设施单独计算，点击圆点查看详情。设施位置与年份为史实参考，规模为估算，到访量为模拟结果（汽车 + 地铁出行，不含步行）。');
        break;
      }
      case 'dev': {
        const t=(zh,en)=>CM.I18n?.get()==='en'?en:zh;
        const g=self.g(), opt=R.layerOpt, key=opt.devK||'pop', pull=key==='pull';
        const history=pull||key==='pop'||key==='jobs'||key==='land';
        const rolling=pull||!['era','start'].includes(opt.devB);
        const scale=R.devScale?.key===key?R.devScale:null;
        box.classList.add('urban-legend');
        // 下拉选择在窄屏沿用原生菜单，避免时期、指标和图例挤占地图。
        function choose(name,title,value,items,set){
          const el=h('select',{'aria-label':title,'data-urban-control':name,onchange:e=>{
            if(e.target.value===String(value))return;
            set(e.target.value);
            R.heatKey='';
            R.devScale=null;
            snd('soft');self.renderDock();
            self.legendCard.querySelector('[data-urban-control="'+name+'"]')?.focus({preventScroll:true});
          }});
          for(const [id,label] of items)el.appendChild(h('option',{value:id},label));
          el.value=String(value);
          box.appendChild(h('label',{class:'urban-picker'},h('span',null,title),el));
        }
        choose('metric',t('查看','View'),key,[
          ['pop',t('人口变化','Residents')],['jobs',t('岗位变化','Jobs')],['land',t('新开发用地','New blocks')],
          ['pull',t('地铁带动','Metro impact')],['potential',t('开发潜力','Potential')],
          ['sites',t('建设动态','Construction')],['centers',t('城市中心','City centers')]
        ],v=>{opt.devK=v;if(v==='pull')opt.devB='rolling';});
        if(pull)choose('measure',t('贡献','Impact'),opt.devLed||'pop',[['pop',t('人口','Residents')],['jobs',t('岗位','Jobs')]],v=>opt.devLed=v);
        if(history){
          const periods=[1,3,5,10].map(n=>[n,t('近 '+n+' 年',n===1?'Last year':'Last '+n+' years')]);
          if(!pull){
            if(g?.eraBase)periods.push(['era',t('本阶段以来','This era')]);
            if(g?.startBase)periods.push(['start',t('本局以来','This game')]);
          }
          choose('period',t('对比','Period'),rolling?(opt.devYears||1):opt.devB,periods,v=>{
            if(v==='era'||v==='start')opt.devB=v;
            else{opt.devB='rolling';opt.devYears=Number(v);}
          });
        }
        const words={'新开发街区':'New blocks','准备施工':'Site preparation','基础施工':'Foundations','主体施工':'Structure','封顶装修':'Fitting out','新兴中心':'Emerging center','城市副中心':'Secondary center','主中心':'Main center','低':'Low','高':'High','减少':'Loss','增加':'Gain'};
        const label=v=>t(v,words[v]||v);
        const legend=CM.Renderer.DEV_LEGEND?.[key];
        const msg=text=>box.appendChild(h('div',{class:'urban-legend-text'},text));
        if(scale?.preview){
          grad(['#eadffd','#985fcf','#6e32bb'],t('弱','Weak'),t('强','Strong'));
          msg(g?.metroPull?.()?.all?.length?t('尚无累计贡献，暂时显示地铁带动范围。','No totals yet. Showing current metro influence.'):t('运营车站开通后可查看带动范围。','Start service to see metro influence.'));
        }else if(scale?.plan){
          grad(['#def1e0','#48b278','#147846'],t('低','Low'),t('高','High'));
          msg(t('暂未观察到明显变化，斜纹表示本阶段规划重点。','No clear change yet. Hatching marks planned growth areas.'));
        }else if(legend?.bins){
          for(let i=0;i<legend.bins.length;i++)li(legend.colors[i],label(legend.bins[i]));
        }else if(legend?.labels){
          const full=history&&scale?.any&&scale.full>0?U.fmtPeople(Math.max(1,Math.round(scale.full))):'';
          const mark=v=>full?label(v)+' '+full+'+':label(v);
          grad(legend.colors,...legend.labels.map(mark));
        }
        if(history&&!scale?.preview&&!scale?.plan){
          const base=opt.devB==='era'?g?.eraBase:g?.startBase;
          const months=rolling?scale?.months:base?g.ym()-U.ymIndex(base.y,base.m):0;
          if(months===0)msg(t('首次月结后显示变化。','Changes appear after the first month.'));
          else if(months>0){
            if(rolling)msg(t('近 '+months+' 个月 · 按年度快照估算','Last '+months+' mo · Annual snapshot estimate'));
            else if(base)msg(t('与 '+base.y+' 年 '+base.m+' 月相比','Compared with '+base.y+'-'+String(base.m).padStart(2,'0'))+(base.joined?t(' · 自读档起',' · Since loading'):''));
            if(scale&&!scale.any)msg(t('所选时段暂无明显变化。','No clear change in this period.'));
          }
        }
        if(pull)note=t('颜色表示每格因地铁改变增长分布而产生的净增减估算，不含全市增长加成。各站详情按月累计。','Estimated redistribution per cell excludes citywide growth bonuses. Station figures accumulate monthly.');
        else if(key==='potential')note=t('结合交通改善、运营质量和用地条件，比较各地块的发展机会。','Potential reflects access, service quality and available land.');
        else if(key==='sites')note=t('标注正在施工的地块及建设进度。','Each site shows its current construction stage.');
        else if(key==='centers')note=t('中心随人口、就业和线网联系逐渐形成。','Centers emerge as residents, jobs and connections grow.');
        else if(key!=='land')note=t('颜色表示每格的净增减，包括自然增长和迁移。','Net change per cell includes natural growth and migration.');
        break;
      }
      case 'mshare': opts('shareDt', [['wd', '工作日'], ['we', '周末']]);
        grad(['#d6e8f5', '#5aa0dc', '#14469f'], '很少', U.fmtPct(R.rateScales && R.rateScales.mshare ? R.rateScales.mshare.hi : 0.2, 0) + ' 以上');
        note = '该片区居民全天的出行中乘地铁的比例；浅色片区是地铁还有潜力的地方。';
        break;
      case 'bgt': {
        // 背景交通（v2.9）：铁路与渡轮分开看；有线路数据的地图按真实线路分走沿线出行，列出各线路的日客流和与基准相比的变化；其他地图用通用数据自动生成（BgNet.auto）
        const BN = CM.BgNet, ls = BN.lines(), hasCab = !!ls?.some(L => L.kind === 'cable'), ferryName = hasCab ? '渡轮与索道' : '渡轮';
        opts('bgK', [['rail', '铁路'], ['ferry', ferryName]]);
        const g = self.g(), ferry = R.layerOpt.bgK === 'ferry', t = g ? g.year() : 2000, kind = ferry ? 'ferry' : 'rail';
        const yr = function (v) { return Array.isArray(v) ? v[0] + ' 年 ' + v[1] + ' 月' : v + ' 年'; };
        // 图例图标和地图上一致：铁路黑白相间、车站方块；渡轮蓝色虚线、码头菱形
        const lineIcon = function (L) { return L?.kind === 'cable' ? h('span', { class: 'swatch', style: { background: 'repeating-linear-gradient(90deg,' + BN.CABLE_INK + ' 0 3px,transparent 3px 6px)' } }) : L && L.kind === 'ferry' || (!L && ferry) ? h('span', { class: 'swatch', style: { background: 'repeating-linear-gradient(90deg,#2f8fbf 0 5px,transparent 5px 8px)' } }) : h('span', { class: 'swatch', style: BN.railCss(L && L.hsr) }); };
        const stopIcon = function (col) { return h('span', { style: { display: 'inline-block', flex: 'none', width: '8px', height: '8px', margin: '0 4px', background: 'var(--surface-solid)', border: '2px solid ' + col, transform: ferry ? 'rotate(45deg)' : 'none' } }); };
        const row = function (icon, text) { box.appendChild(h('div', { class: 'li' }, icon, text)); };
        const noteParts = (...parts) => parts.filter(Boolean).map((part, i) => h('span', null, (i ? ' ' : '') + part));
        const mix = '互补：把地铁站修到铁路站或码头旁（约 ' + BN.LINK_M + ' 米内），乘客可以换乘，这座地铁站吸引力更高，周边更多人会来这里坐地铁。竞争：沿线居民本来就有铁路、渡轮可选，地铁要更快、更直接或更便宜才争得到乘客；浅色的地方是它们照顾不到的走廊。';
        if (ferry && g && !BN.ferries(t).length && !BN.cables(t).length) { box.appendChild(h('div', { class: 'tiny muted', style: { margin: '4px 0 2px' } }, '本图现在没有标注码头的渡轮航线。')); note = mix; break; }
        // 接驳：所有地图都有
        if (g) {
          const LK = BN.linkStats(g, kind);
          if (LK.total) {
            box.appendChild(h('div', { class: 'lg-habit', 'data-tip': '地铁站约 ' + BN.LINK_M + ' 米内有运营中的' + (ferry ? (hasCab ? '码头与索道站' : '码头') : '铁路站') + '，可以换乘' }, h('span', null, ferry && !hasCab ? '接驳码头' : '接驳车站'), h('i', null, h('em', { style: { width: Math.round(LK.linked / LK.total * 100) + '%', background: '#1f9d63' } })), h('b', null, LK.linked + ' / ' + LK.total)));
            if (LK.gain >= 50) box.appendChild(h('div', { class: 'tiny muted', style: { margin: '2px 0 4px' } }, '接驳带来约 ' + U.fmtPeople(Math.round(LK.gain)) + ' 人次/日上车（估算）'));
            if (LK.items.length) { const kl = h('div', { class: 'lg-lines' }); for (const e of LK.items.slice(0, 5)) kl.appendChild(h('div', { class: 'li', 'data-tip': '步行约 ' + e.m + ' 米，估算增加 ' + U.fmtPeople(Math.round(e.add)) + ' 人次/日' }, h('span', { class: 'swatch', style: { background: '#1f9d63' } }), e.stop.name + ' ⇄ ' + e.st.name + (e.add >= 50 ? ' · +' + U.fmtPeople(Math.round(e.add)) : ''))); box.appendChild(kl); }
            li('#1f9d63', '已接驳（虚线连到地铁站）', 'line');
            row(stopIcon(ferry ? '#2f8fbf' : '#4b5563'), ferry ? (hasCab ? '码头与索道站' : '码头') + '（空心：还没有地铁接驳）' : '车站（空心：还没有地铁接驳）');
          }
        }
        if (!BN.hasLines(ls, kind)) {
          const b = !ls && g && CM.Eras ? CM.Eras.bg(t, g.compiled) : null, tail = b ? '客流模拟里，本图的' + b.name + '不分线路，约占非地铁出行的 ' + U.fmtPct(b.share, 0) + (b.road != null ? '，和汽车一起走道路、一起堵。' : '，在全城平均分走客流。') : '';
          if (ferry) { const fl = h('div', { class: 'lg-lines' }); for (const f of BN.ferries(t).slice(0, 8)) fl.appendChild(h('div', { class: 'li', 'data-tip': f.piers.map(function (p) { return p[0]; }).join(' — ') }, lineIcon({ kind: 'ferry' }), f.name)); box.appendChild(fl); note = noteParts(tail, mix); break; }
          const net = g ? BN.auto(t) : null;
          if (!net || !net.rail.length) { box.appendChild(h('div', { class: 'tiny muted', style: { margin: '4px 0 2px' } }, '本图现在没有普通铁路。')); note = noteParts(tail, mix); break; }
          if (net.rail.some(function (L) { return L.hsr; })) row(lineIcon({ kind: 'rail', hsr: true }), '高速铁路（红白相间线）');
          row(lineIcon({ kind: 'rail' }), '普通铁路（黑白相间线）');
          if (net.named.length) { const rl = h('div', { class: 'lg-lines' }); for (const L of net.named.slice(0, 8)) rl.appendChild(h('div', { class: 'li' }, lineIcon({ kind: 'rail', hsr: L.hsr }), L.name + ' · ' + Math.round(L.km) + ' km')); box.appendChild(rl); }
          note = noteParts(tail, mix);
          break;
        }
        opts('bgDt', [['avg', '周平均'], ['wd', '工作日'], ['we', '周末']]);
        const sc = (R.rateScales && R.rateScales.bgt) || { hi: 0.2 };
        grad(ferry ? ['#d0eeec', '#50b6b0', '#106e78'] : ['#ece4d2', '#d69650', '#96461e'], '很少', U.fmtPct(sc.hi, 0) + ' 以上');
        if (!ls.auto) row(lineIcon(null), ferry ? '线越粗断面客流越大；淡色为停运或未开通' : '线越粗断面客流越大；淡色虚线为停运或未开通');
        if (ferry && hasCab) row(lineIcon({ kind: 'cable' }), '客运索道（红褐色点线）');
        const dt = R.layerOpt.bgDt || 'avg', st = g ? BN.lineStats(g, dt) : null, d = g && g.model.bgDaily ? g.model.bgDaily[dt] : null;
        if (st && d && d.ready) {
          const ref = BN.baseline(g, dt);
          const tot = ferry ? d.ferry : d.total - d.ferry, base = ref && ref.total != null ? (ferry ? ref.ferry : ref.total - ref.ferry) : null;
          const chg = base > 0 ? tot / base - 1 : 0;
          box.appendChild(h('div', { class: 'lg-habit', 'data-tip': '与第一次统计到的客流（开局或线路开通当月）相比；地铁分走的乘客越多，下降越多' }, h('span', null, ferry ? ferryName + '日客流' : '铁路日客流'), h('b', null, U.fmtPeople(Math.round(tot)) + ' 人次' + (Math.abs(chg) >= 0.005 ? '（' + (chg > 0 ? '+' : '−') + U.fmtPct(Math.abs(chg), 0) + '）' : ''))));
          // 自动串联的地图：同名线路的各段合并成一行
          let rows = st.filter(function (s) { return BN.pageOf(s.L.kind) === kind; });
          if (ls.auto) { const by = new Map(); for (const s of rows) { const o = by.get(s.L.name); if (!o) by.set(s.L.name, Object.assign({}, s)); else { o.on = o.on || s.on; if (s.riders != null) o.riders = (o.riders || 0) + s.riders; o.change = null; } } rows = Array.from(by.values()); }
          rows.sort(function (a, b) { return (b.riders || 0) - (a.riders || 0); });
          const list = h('div', { class: 'lg-lines' });
          for (const s of rows.slice(0, 8)) {
            const state = s.on ? (s.riders != null ? U.fmtPeople(Math.round(s.riders)) + ' 人次/日' + (s.change != null && Math.abs(s.change) >= 0.01 ? '，' + (s.change > 0 ? '+' : '−') + U.fmtPct(Math.abs(s.change), 0) : '') : '计算中') : (s.L.y0 && t < BN.yearOf(s.L.y0) ? yr(s.L.y0) + '开通' : '已停运');
            list.appendChild(h('div', { class: 'li', 'data-tip': s.L.name + (ls.auto ? '' : '：' + s.L.stops.length + ' 站') + (s.L.y1 && !ls.auto ? '，' + yr(s.L.y1) + '停运' : '') }, (function () { const ic2 = lineIcon(s.L); if (!s.on) ic2.style.opacity = 0.4; return ic2; })(), s.L.name + ' · ' + state));
          }
          box.appendChild(list);
        } else box.appendChild(h('div', { class: 'tiny muted', style: { margin: '4px 0 2px' } }, '客流正在计算。'));
        note = noteParts(ferry ? '颜色为各片区居民的出行里乘' + ferryName + '的比例。' : '颜色为各片区居民的出行里乘铁路的比例。', ls.auto ? '本图的线路由地图上标注的车站和码头串成，班次和速度按通用值估算。' : '', mix, '铁路和渡轮不归你经营，不占道路。');
        break;
      }
      case 'tod': {
        // v2.7.1：默认看各站每月营收（票款 + 商业），另一页仍是开发等级与值得开发的车站
        if (!R.layerOpt.todMode) R.layerOpt.todMode = 'rev';
        opts('todMode', [['rev', '车站营收'], ['tod', '商业开发']]);
        const g = self.g();
        if (R.layerOpt.todMode === 'rev') {
          li('#2f7dd1', '票款：进站人次 × 平均票价（估算）'); li('#d9a514', '车站商业收入'); li('#2fa36b', '扣除车站运营费后有结余'); li('#d63031', '扣除车站运营费后亏损');
          const RV = g && R.stationRevenue ? R.stationRevenue() : null;
          if (RV && RV.list.length) {
            box.appendChild(h('div', { class: 'lg-sum' }, h('span', null, '全网每月 ' + U.fmtMoney(RV.fare + RV.com)), h('small', null, '票款 ' + U.fmtMoney(RV.fare) + ' · 商业 ' + U.fmtMoney(RV.com) + ' · 车站运营 ' + U.fmtMoney(RV.cost))));
            const list = h('div', { class: 'lg-rank' });
            RV.list.slice(0, 6).forEach(function (o, i) {
              list.appendChild(h('button', { class: 'lg-rank-i', 'data-silent': '1', onclick: function () { self.flyTo(o.x, o.y, Math.max(R.cam.zoom, 20)); } },
                h('b', null, String(i + 1)), h('span', { class: 'grow' }, o.name), h('em', { class: o.net < 0 ? 'bad' : '' }, U.fmtMoney(o.rev))));
            });
            box.appendChild(list);
          }
          note = '柱越高，这座车站每月营收越多；蓝色是票款，金色是商业收入。票款按进站人次和全网平均票价估算，换乘不重复计。圆点为扣除车站日常运营费与商业运营成本后的结余，不含列车运营。点击车站可开发或升级商业空间。';
        } else {
          li('#c9971c', '已开发：数字为等级，圈越大每月净收益越高');
          li('#d63031', '已开发但每月净亏损');
          li('#2fa36b', '尚未开发、开发后能盈利：圈越大收益越高', 'ring');
          li('#78808c', '尚未开发、开发后暂不盈利', 'ring');
          note = '车站接入运营线路后才会显示。点击车站，在详情中开发或升级商业空间。';
        }
        break;
      }
      case 'gap': opts('gapDt', [['wd', '工作日'], ['we', '周末']]);
        li('#c62828', '全部出发'); li('#ef8a3a', '已有地铁，但车站或区间高峰超载'); li('#7a1f1f', '重要设施：步行 15 分钟内没有地铁站', 'ring');
        note = '出发量越多，颜色越深。';
        break;
    }
    // v2.3 精简：色标与选项常显，较长的说明收进可折叠的「说明」（按图层记住展开状态）
    if (note && note.length > 36) {
      const key = 'lg-' + id, det = h('details', { class: 'lg-more' }, h('summary', null, ic('info', 13), '说明'), h('div', { class: 'note' }, note));
      if (self.open[key]) det.open = true;
      det.addEventListener('toggle', function () { self.open[key] = det.open; });
      box.appendChild(det);
    } else if (note) box.appendChild(h('div', { class: 'note', style: { marginTop: '6px' } }, note));
    return box;
  };

  // ======================== 右侧面板（页面栈） ========================
  UI.prototype.openTop = function (key) {
    const top = this.stack[this.stack.length - 1], open = !!top && !this.right.classList.contains('closed');
    if (key === 'date') this.openPage('date', null, { toggle: true, root: true });
    // 资金与经济：同一个面板的不同分页。面板已打开时再次点击同一入口收起，点击另一入口切换分页
    else if (key === 'money' || key === 'econ') {
      const want = key === 'econ' ? 'econ' : 'ov';
      if (open && top.kind === 'finance' && ((want === 'econ') === (top.id === 'econ'))) { this.closePanel(); return; }
      this.finTab = want;
      this.openPage('finance', want, { root: true });
    }
    else if (key === 'tasks') {
      if (open && top.kind === 'tasks') { this.closePanel(); return; }
      const tab = 'plan';
      this.openPage('tasks', tab, { root: true });
    }
    else if (key === 'save') this.openPage('saves', null, { toggle: true, root: true });
    else this.openPage('metric', key, { toggle: true, root: true });
  };
  UI.prototype.openPage = function (kind, id, opts) {
    this.setTooltip(null);
    opts = opts || {};
    if (kind === 'takeover') { this.openOpsApp('takeover', id); return; }
    if (kind === 'finance' && id === 'fare') { this.openOpsApp('fare'); return; }
    // 居民满意度详情（v2.3）融入「地铁圈」App 的满意度视图，不再从右侧面板打开
    if (kind === 'metric' && id === 'sat' && this.openVoicesApp) { this.openVoicesApp('sat'); return; }
    const top = this.stack[this.stack.length - 1];
    if (top && top.kind === kind && top.id === id && !this.right.classList.contains('closed')) { if (opts.toggle) this.closePanel(); else this.renderPage(false); return; }
    if (opts.replaceTop && top) this.stack[this.stack.length - 1] = { kind: kind, id: id };
    else if (opts.root) this.stack = [{ kind: kind, id: id }];
    else { this.stack.push({ kind: kind, id: id }); if (this.stack.length > 8) this.stack.shift(); }
    if (opts.root) this.syncMetricLayer(kind === 'metric' ? id : null);
    snd('open');
    this.renderPage(true);
  };
  UI.prototype.back = function () {
    if (this.topIs(['multi'])) this.multi = null;
    if (this.stack.length > 1) { this.stack.pop(); this.renderPage(true); }
    else this.closePanel();
  };
  UI.prototype.closePanel = function (silent) {
    if (!silent && this.stack.length) snd('close');
    this.stack = []; this.live = []; this.multi = null; this.roadFlow = null;
    if (this.right.contains(document.activeElement)) document.activeElement.blur();
    this.right.inert = true;
    this.right.setAttribute('aria-hidden', 'true');
    this.right.classList.add('closed');
    if (!silent && this.selection && this.selection.kind !== 'station') this.select(null, true);
    this.highlightLine = null;
    this.syncMetricLayer(null);
    this.placeFeed();
  };
  UI.prototype.rerenderPage = function () { if (this.stack.length) this.renderPage(false); if(this.opsApp)this.opsApp.refresh(); };
  UI.prototype.refreshPrediction = function () {
    const top = this.stack[this.stack.length - 1];
    if (!top || top.kind !== 'build' || !this.predBox) return;
    const n = this.predictionBlock();
    this.predBox.replaceWith(n); this.predBox = n;
  };
  UI.prototype.renderPage = function (anim) {
    const top = this.stack[this.stack.length - 1];
    if (!top || !this.g()) { this.closePanel(true); return; }
    this.live = []; this.roadFlow = null;
    // 网络刚变化、车站客流尚未按新网络统计时渲染的页面：统计完成后自动重绘一次（见 tick）
    this.pageDailyStale = !!this.g().model.dailyStale;
    const scroll = anim ? 0 : this.rBody.scrollTop;
    let page;
    try { const g = this.g(); page = M.withSegIndex([g.net, g.draft && g.draft.net], () => this['page_' + top.kind](top.id)); }
    catch (e) { console.error(e); page = { title: '详情', el: h('div', { class: 'callout bad' }, '无法显示：' + e.message) }; }
    if (!page) { this.back(); return; }
    if (!this.g().tutorial && !CM.DATA.tutorial) {
      const key={station:'qwStation',facility:'qwFacility',line:'qwLine'}[top.kind];
      if(key){const note=this.tip1(key);if(note)page.el.prepend(note);}
    }
    // 标题直接改名（v2.1 第二轮）：车站、线路详情点标题即可改名；线路的彩色徽标点一下改颜色。
    // 正在改名时页面自动刷新不打断输入
    if (!(this._titleEditKey === top.kind + '|' + top.id && this.rTitle.querySelector('input'))) {
      this._titleEditKey = null;
      this.rTitle.textContent = page.title;
      this.rTitle.classList.toggle('editable', !!page.titleEdit);
      this.rTitle.onclick = page.titleEdit ? this.titleEditor.bind(this, page.titleEdit) : null;
      this.rTitle.setAttribute('data-tip', page.titleEdit ? '点击改名' : '');
      if (page.titleEdit) this.rTitle.appendChild(ic('pencil', 14, 'p-title-ico'));
    }
    const pi = top.kind === 'metric' ? (METRIC_ICON[top.id] || PAGE_ICON.metric) : (PAGE_ICON[top.kind] || ['info', 'b-slate']);
    this.rBadge.className = 'badge ' + pi[1];
    this.rBadge.innerHTML = ''; this.rBadge.appendChild(ic(pi[0]));
    if (top.kind === 'line' && page.highlightLine) { const ln = (this.g().draft ? this.g().draft.net : this.g().net).lines[page.highlightLine]; if (ln) { this.rBadge.className = 'badge'; this.rBadge.style.background = AX.line(ln); } }
    else this.rBadge.style.background = '';
    this.rBack.style.visibility = this.stack.length > 1 ? 'visible' : 'hidden';
    this.rBadge.onclick = page.badgeClick || null;
    this.rBadge.classList.toggle('clickable', !!page.badgeClick);
    this.rBadge.setAttribute('data-tip', page.badgeTip || '');
    // 只刷新当前详情时保留教程按钮，避免客流结算重绘打断触屏点击。
    const preserveTip = !anim && this.rBody.childElementCount === 2 && this.rBody.firstElementChild.classList.contains('qw-inline');
    // 移除仍聚焦的输入框可能同步触发 change；旧页面的值不能覆盖刚更新的线路外观。
    this._replacingPage = true;
    try { if (preserveTip) this.rBody.lastElementChild.remove(); else this.rBody.replaceChildren(); } finally { this._replacingPage = false; }
    if (anim) page.el.classList.add('page-enter');
    this.rBody.appendChild(page.el);
    this.rBody.scrollTop = scroll;
    const wasClosed = this.right.classList.contains('closed');
    this.right.inert = false;
    this.right.setAttribute('aria-hidden', 'false');
    this.right.classList.remove('closed');
    if (wasClosed) this.placeFeed();
    this.highlightLine = page.highlightLine || null;
  };
  // 详情标题就地改名：回车或失焦保存，Esc取消；非法输入保留编辑器并提示。
  UI.prototype.titleEditor = function (spec) {
    const self = this, t = this.rTitle;
    if (t.querySelector('input')) return;
    const top = this.stack[this.stack.length - 1]; if (!top) return;
    const input = h('input', { type: 'text', class: 'p-title-in', value: spec.value, maxlength: spec.max || 16, 'aria-label': '名称' });
    let done = false;
    this._titleEditKey = top.kind + '|' + top.id;
    const finish = function (save) {
      if (done) return;
      if (save) {
        const v = input.value.trim();
        if (!v) { self.toast('名称不能为空', 'bad'); input.focus(); return; }
        if (v !== spec.value) { const r = spec.apply(v) || {}; if (r.error) { self.toast(r.error, 'bad'); input.focus(); return; } }
      }
      done = true; self._titleEditKey = null;
      self.rerenderPage();
    };
    input.addEventListener('keydown', function (e) { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } });
    input.addEventListener('blur', function () { finish(true); });
    t.textContent = ''; t.appendChild(input); input.focus(); input.select();
  };
  // 打开车站或线路详情的指定分页（概况 info / 建设 build）
  UI.prototype.openObj = function (kind, id, tab) {
    this._tab = this._tab || {}; this._tab[kind] = tab;
    const top = this.stack[this.stack.length - 1];
    if (top && top.kind === kind && top.id === id && !this.right.classList.contains('closed')) { this.renderPage(false); return; }
    this.openPage(kind, id, { replaceTop: this.topIs(['station', 'line', 'road', 'zone', 'facility']) });
  };
  UI.prototype.sec = function (key, title, summary, bodyFn, defOpen, icon) {
    const open = this.open[key] !== undefined ? this.open[key] : !!defOpen;
    const wrap = h('div', { class: 'sec' + (open ? ' open' : '') });
    const head = h('button', { class: 'sec-h', 'aria-expanded': open ? 'true' : 'false', 'data-silent': '1' }, icon ? ic(icon) : null, h('span', null, title), summary ? h('span', { class: 'sum' }, summary) : null, ic('chev', 14, 'chev'));
    const body = h('div', { class: 'sec-b', inert: !open, 'aria-hidden': open ? 'false' : 'true' }), inner = h('div', { class: 'inner' });
    body.appendChild(inner);
    let built = false;
    const build = function () { if (!built) { built = true; const c = bodyFn(); if (c) inner.appendChild(c); } };
    if (open) { build(); body.style.height = 'auto'; }
    const self = this;
    head.addEventListener('click', function () {
      const isOpen = wrap.classList.contains('open');
      if (isOpen && body.contains(document.activeElement)) head.focus();
      body.inert = isOpen; body.setAttribute('aria-hidden', isOpen ? 'true' : 'false');
      snd(isOpen ? 'close' : 'open');
      if (isOpen) {
        body.style.height = body.scrollHeight + 'px';
        void body.offsetHeight;
        wrap.classList.remove('open'); body.style.height = '0px';
      } else {
        build();
        wrap.classList.add('open'); body.style.height = '0px';
        void body.offsetHeight;
        body.style.height = inner.scrollHeight + 'px';
        const te = function () { if (wrap.classList.contains('open')) body.style.height = 'auto'; body.removeEventListener('transitionend', te); };
        body.addEventListener('transitionend', te);
      }
      head.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
      self.open[key] = !isOpen;
    });
    wrap.append(head, body);
    return wrap;
  };
  UI.prototype.kv = function (rows) {
    const el = h('div', { class: 'kv' });
    for (const r of rows) { if (!r) continue; el.append(h('div', { class: 'k' }, r[0]), h('div', { class: 'v' + (r[2] ? ' ' + r[2] : '') }, r[1])); }
    return el;
  };
  // 一句话引导（v3.4）：第一次打开某个功能时在顶部出现一句说明，点「知道了」后不再出现（记在设置里，所有存档共用）
  const TIPS1 = {
    qwFacility: '选择入口后点「在附近建站」，最后确认站位。多个入口共用同一批到访需求。',
    qwLine: '打开地铁芯的列车运营页，可以比较发车间隔和客流。端点站可继续延长线路。',
    qwStation: '在建设页打开车站设计。新线绘制到已有车站时，可以在这里换乘。',
    todo: '需要处理的事都在这里：委托临期、线路过载、招标与财政预警。处理完会自动消失，紧急的排在最前。',
    ops: '地铁芯集中管理全部线路与车站：改名改色、列车、站台规模、车站商业和票价。建线、建站仍在地图上完成。',
    fare: '票价跟着物价走最稳：涨得比物价快会掉满意度，定得太高反而收不到钱。调价前先看下方的预估。',
    trains: '列车越多发车越密。智能调度按客流安排已有列车；不够时去车辆段买车，或开启每月自动购车。',
    debt: '债券只能用于建设，按期还本付息；每年有发行额度，逾期会停发新债。',
    ppp: '政府合同：中标后自己设计、出资建设，按期开通拿补助，运营期按服务与拥挤情况收取付费。',
  };
  UI.prototype.tip1 = function (key) {
    const seen = CM.Settings.get('seenTips') || [], text = TIPS1[key];
    if (!text || seen.indexOf(key) >= 0) return null;
    const el = h('div', { class: 'tip1', role: 'note' }, ic('info'), h('span', null, text),
      h('button', { onclick: function () { CM.Settings.set('seenTips', (CM.Settings.get('seenTips') || []).concat([key])); el.remove(); snd('soft'); } }, '知道了'));
    return el;
  };
  UI.prototype.stat = function (k, v, d, dcls, icon) {
    const vv = h('div', { class: 'v' }, v), dd = h('div', { class: 'd ' + (dcls || 'muted') }, d || '');
    const el = h('div', { class: 'stat' }, h('div', { class: 'k' }, icon ? ic(icon) : null, k), vv, dd);
    el.setV = function (x, y, c) { vv.textContent = x; if (y !== undefined) dd.textContent = y; if (c !== undefined) dd.className = 'd ' + c; };
    return el;
  };
  UI.prototype.liveText = function (fn, cls) {
    const el = h('span', { class: cls || '' }, '');
    const upd = function () { el.textContent = fn(); };
    upd(); this.live.push(upd);
    return el;
  };
  UI.prototype.callout = function (kind, icon, content) { return h('div', { class: 'callout ' + kind }, ic(icon), h('div', { class: 'ct' }, content)); };

  // ======================== 选择 ========================
  UI.prototype.select = function (sel, noPage) {
    // 建成车站或改选其他对象后，不再让接驳提示挡住站名。
    if(this.R?.hl?.facilityId&&sel&&(sel.kind!=='facility'||sel.id!==this.R.hl.facilityId))this.R.setHighlight(null);
    this.selection = sel;
    if (CM.Quick) CM.Quick.show(sel);   // 地图上的快捷操作条（选择工具下的车站、线路）
    if (!sel) { this.highlightLine = null; if (!noPage && this.stack.length && ['station', 'line', 'road', 'zone', 'facility'].indexOf(this.stack[this.stack.length - 1].kind) >= 0) this.back(); return; }
    if (noPage) return;
    const g = this.g();
    const inBuild = this.tools.tool !== 'select';
    if (sel.kind === 'station') this.openPage('station', sel.id, { replaceTop: this.topIs(['station', 'line', 'road', 'zone', 'facility']) || inBuild });
    else if (sel.kind === 'seg') {
      const net = g.draft ? g.draft.net : g.net;
      const s = net.segments[sel.id];
      if (s) this.openPage('line', s.line + '|' + sel.id, { replaceTop: this.topIs(['station', 'line', 'road', 'zone', 'facility']) || inBuild });
    } else if (sel.kind === 'road') this.openPage('road', sel.id, { replaceTop: this.topIs(['station', 'line', 'road', 'zone', 'facility']) });
    else if (sel.kind === 'zone') this.openPage('zone', sel.id, { replaceTop: this.topIs(['station', 'line', 'road', 'zone', 'facility']) });
    else if (sel.kind === 'facility') this.openPage('facility', sel.id, { replaceTop: this.topIs(['station', 'line', 'road', 'zone', 'facility']) });
  };
  // ---------------- 多选（批量修改） ----------------
  UI.prototype.setMulti = function (sel) {
    this.multi = { stations: new Set(sel.stations || []), segs: new Set(sel.segs || []) };
    this.pruneMulti();
    if (this.multi) this.openPage('multi', null, { replaceTop: this.topIs(['station', 'line', 'road', 'zone', 'facility', 'multi']) });
  };
  UI.prototype.toggleMulti = function (kind, id) {
    if (!this.multi) {
      this.multi = { stations: new Set(), segs: new Set() };
      // 已选中的单个对象作为多选的第一项（拆除工具除外：只拆玩家这次点到的）
      const s = this.tools && this.tools.tool === 'demolish' ? null : this.selection;
      if (s && s.kind === 'station') this.multi.stations.add(s.id);
      if (s && s.kind === 'seg') this.multi.segs.add(s.id);
    }
    const set = kind === 'station' ? this.multi.stations : this.multi.segs;
    if (set.has(id)) set.delete(id); else set.add(id);
    snd('soft');
    this.showMulti();
  };
  // 框选：把一批对象加入多选
  UI.prototype.addMulti = function (stations, segs) {
    if (!this.multi) this.multi = { stations: new Set(), segs: new Set() };
    for (const id of stations) this.multi.stations.add(id);
    for (const id of segs) this.multi.segs.add(id);
    snd('soft');
    this.showMulti();
  };
  UI.prototype.showMulti = function () {
    this.pruneMulti();
    if (this.multi) { if (this.topIs(['multi'])) this.renderPage(false); else this.openPage('multi', null, { replaceTop: this.topIs(['station', 'line', 'road', 'zone', 'facility']) }); }
    this.renderToolOpts();
  };
  UI.prototype.pruneMulti = function () {
    const g = this.g(), mu = this.multi; if (!mu || !g) return;
    const net = g.draft ? g.draft.net : g.net;
    mu.stations.forEach(function (id) { if (!net.stations[id]) mu.stations.delete(id); });
    mu.segs.forEach(function (id) { if (!net.segments[id]) mu.segs.delete(id); });
    if (!mu.stations.size && !mu.segs.size) { this.multi = null; if (this.topIs(['multi'])) this.back(); this.renderToolOpts(); }
  };
  UI.prototype.clearMulti = function () { this.multi = null; if (this.topIs(['multi'])) this.back(); this.renderToolOpts(); };
  UI.prototype.topIs = function (kinds) { const t = this.stack[this.stack.length - 1]; return !!t && kinds.indexOf(t.kind) >= 0; };
  UI.prototype.flyTo = function (x, y, z) { this.R.flyTo(x, y, z || Math.max(this.R.cam.zoom, 22)); };

  // ======================== 页面：建设 ========================
  UI.prototype.page_build = function () {
    const g = this.g(), self = this;
    const el = h('div');
    if (!g.draft) {
      el.appendChild(h('div', { class: 'note' }, '还没有建设草案。用底部的「建站」「绘线」等工具开始规划；草案确认前不会扣费，也不会改变正式网络。'));
      return { title: '建设草案', el: el };
    }
    const ev = g.draftEval();
    if (ev.conflicts.length) el.appendChild(this.conflictBlock(ev));
    else if (ev.changed) el.appendChild(this.callout('good', 'good', '没有冲突，可以确认建设。'));
    const nAdd = ev.changes.add.length, nMod = ev.changes.mod.length, nDel = ev.changes.del.length;
    el.appendChild(this.sec('dr-changes', '变更内容', nAdd + ' 新建 · ' + nMod + ' 修改 · ' + nDel + ' 拆除', function () {
      const box = h('div');
      const sect = function (title, arr, cls) { if (!arr.length) return; box.appendChild(h('div', { class: 'small ' + cls, style: { margin: '6px 0 2px', fontWeight: 600 } }, title)); for (const t of arr) box.appendChild(h('div', { class: 'small', style: { padding: '2px 0' } }, '· ' + t)); };
      sect('新建', ev.changes.add, 'good'); sect('修改', ev.changes.mod, 'warn'); sect('拆除', ev.changes.del, 'bad');
      if (!nAdd && !nMod && !nDel) box.appendChild(h('div', { class: 'note' }, '草案暂无变化。'));
      return box;
    }, true, 'tasks'));
    el.appendChild(this.sec('dr-cost', '费用', U.fmtMoney(ev.total), function () {
      const box = h('div');
      for (const it of ev.items) box.appendChild(h('div', { class: 'chg small' }, h('span', null, it.label), h('span', { class: 'num' }, U.fmtMoney(it.amount))));
      if (!ev.items.length) box.appendChild(h('div', { class: 'note' }, '本次修改不产生费用（拆除与小范围调整免费）。'));
      const nDem = self.R.demolitionBoxes().boxes.length;
      if (nDem) box.appendChild(h('div', { class: 'callout warn', style: { marginTop: '6px' } }, '将拆除房屋 ' + nDem + ' 栋，地图上以红色标出。'));
      box.appendChild(h('div', { class: 'note', style: { marginTop: '6px' } }, g.econ.isFree() ? '自由建造：资金不限。' : '当前资金 ' + U.fmtMoney(g.econ.funds) + '。'));
      return box;
    }, false, 'coin'));
    if (ev.warnings.length) {
      el.appendChild(this.sec('dr-warn', '提示', ev.warnings.length + ' 条', function () {
        const box = h('div');
        for (const w of ev.warnings) box.appendChild(h('div', { class: 'wn-card', onclick: function () { self.flyTo(w.x, w.y); } }, ic('warn'), h('span', null, w.msg)));
        return box;
      }, false, 'warn'));
    }
    if(ev.changed && !ev.conflicts.length){
      const growth=this.urbanForecastBlock();
      if(growth)el.appendChild(growth);
    }
    this.predBox = this.predictionBlock();
    el.appendChild(this.predBox);
    if(g.draft&&CM.Analysis&&ev.changed)el.appendChild(h('button',{class:'btn sm ghost','data-forecast-map':'1',onclick:()=>{
      this.closePanel(true);this.setLayer('forecast');this.R.layerOpt.forecastView='split';this._lyFold=false;this.renderDock();
    }},ic('layers',15),CM.I18n?.get()==='en'?'Compare draft on map':'在地图上对比建设前后'));
    return { title: '建设草案', el: el };
  };
  // 冲突列表：编号与地图图钉一致，说明原因、怎么解决，并提供一键修复
  UI.prototype.conflictBlock = function (ev) {
    const self = this;
    const wrap = h('div');
    wrap.appendChild(this.callout('bad', 'error', h('span', null, h('b', null, '有 ' + ev.conflicts.length + ' 处冲突，需解决后才能确认建设。'), h('br'), '地图上的红色编号图钉标出了每处冲突的位置，相关轨道或车站以红色高亮。')));
    const list = h('div', { class: 'cf-list' });
    for (const c of ev.conflicts) {
      const fixes = h('div', { class: 'cf-fix' }), gd = this.tools && this.tools.guideFor ? this.tools.guideFor(c) : null;
      fixes.appendChild(h('button', { class: 'btn sm', onclick: function (e) { e.stopPropagation(); self.hoverConflict = c.n; self.flyTo(c.x, c.y, Math.max(self.R.cam.zoom, 22)); } }, ic('locate'), '定位'));
      // 试算得到的具体调整（v2.3）：一键按建议移动转弯点或车站
      // 支线把既有线路的站台方向拉偏时（v2.4），「保持原站台方向」优先于移动受影响区段的转弯点
      const preferredFix = (c.fixes || []).some(function (f) { return f.op === 'platDir' || f.op === 'restoreTk'; });
      if (gd && gd.fix) fixes.appendChild(h('button', { class: 'btn sm' + (preferredFix ? '' : ' primary'), onclick: function (e) { e.stopPropagation(); self.applyFix(gd.fix); } }, ic('sparkle', 14), gd.fix.label));
      for (const f of (c.fixes || [])) fixes.appendChild(h('button', { class: 'btn sm' + (f.op === 'platDir' || f.op === 'autoFit' || f.op === 'restoreTk' || (!(gd && gd.fix) && (f.op === 'segType' || f.op === 'splitBranch' || f.op === 'normalize' || f.op === 'removeBend')) ? ' primary' : ''), onclick: function (e) { e.stopPropagation(); self.applyFix(f); } }, f.label));
      const card = h('div', { class: 'cf-card' + (self.hoverConflict === c.n ? ' on' : ''),
        onmouseenter: function () { self.hoverConflict = c.n; },
        onmouseleave: function () { if (self.hoverConflict === c.n) self.hoverConflict = null; },
        onclick: function () { self.hoverConflict = c.n; self.flyTo(c.x, c.y, Math.max(self.R.cam.zoom, 20)); } },
        h('div', { class: 'cf-top' }, h('span', { class: 'cf-num' }, String(c.n)), h('div', { class: 'cf-msg' }, c.msg)),
        gd && gd.text ? h('div', { class: 'cf-guide' }, ic('target', 14), h('span', null, gd.text)) : null,
        c.how ? h('div', { class: 'cf-how' }, h('b', null, '怎么解决：'), c.how) : null,
        fixes);
      list.appendChild(card);
    }
    wrap.appendChild(list);
    return wrap;
  };

  // ======================== 菜单与全屏界面 ========================
  UI.prototype.closeMenu = function () {
    if (this._menuOutside) { window.removeEventListener('pointerdown', this._menuOutside, true); this._menuOutside = null; }
    if (this.dropdown) { this.dropdown.remove(); this.dropdown = null; }
  };
  UI.prototype.showMenu = function (anchor) {
    this.toggleLayerPanel(false); this.closeTimeOptions(); this.toggleMetricsMore(false);
    if (this.tools) { this.tools.keys.clear(); this.tools.keyMods = {}; }
    const self = this;
    if (this.dropdown) { this.closeMenu(); return; }
    const item = function (icon, label, fn, key) { return h('button', { onclick: function () { self.closeMenu(); fn(); } }, ic(icon), h('span', { class: 'grow' }, label), key ? h('kbd', null, key) : null); };
    const narrowItem = function (icon, label, fn) { const b = item(icon, label, fn); b.classList.add('dd-narrow'); return b; };
    const g = this.g();
    const dd = h('div', { class: 'dropdown' },
      h('div', { class: 'dd-head' }, h('img', { src: 'img/logo-white.png', alt: '' }), h('div', null, h('b', null, g ? g.name : '城市与地铁'), h('div', { class: 'tiny muted' }, g ? (g.econ.isFree() ? '自由建造' : '经营挑战') + ' · ' + g.clock.y + '年' + g.clock.m + '月' : ''), g ? h('div', { class: 'tiny ' + (self.save.state === 'error' ? 'bad' : (self.isSaved() ? 'good' : 'muted')) }, self.saveStatusText()) : null)),
      item('save', '保存进度', function () { self.manualSave(); }),
      item('folder', '读取存档', function () { self.showSaveManager(true); }),
      h('hr'),
      g && CM.DATA.briefing ? item('briefing', '开局简报', function () { self.showBriefing(); }) : null,
      g ? item('book', '城市纪事', function () { self.openStats('milestones'); }) : null,
      g ? item('book', '新手指南', function () { self.openPage('guide', null, { root: true }); }) : null,
      item('help', '操作说明', function () { self.openPage('help', null, { root: true }); }),
      item('megaphone', '更新公告', function () { self.showNews(); }),
      g ? item(CM.Settings.get('immersive') ? 'eye' : 'eyeOff', CM.Settings.get('immersive') ? '显示界面' : '沉浸模式', function () { self.toggleImmersive(); }, CM.Keys.hint('ui.hideUI')) : null,
      // 窄屏（手机）顶栏收起了深浅模式与设置按钮，在菜单里提供
      narrowItem(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', document.documentElement.dataset.theme === 'dark' ? '浅色模式' : '深色模式', function () { self.toggleTheme(); }),
      narrowItem('gear', '设置', function () { self.showSettings(); }),
      h('hr'),
      item('home', '返回主菜单', function () { self.backToMenu(); }));
    document.body.appendChild(dd);
    this.dropdown = dd;
    // 矮窗口内保留菜单自身的滚动区域；窗口或界面缩放后重新跟随菜单按钮定位。
    dd._place = function () {
      const r = anchor.getBoundingClientRect(), v = self.viewport();
      const top = Math.max(v.top + 8, Math.min(r.bottom + 8, v.top + (v.bottom - v.top) / 2));
      dd.style.top = top + 'px';
      dd.style.maxWidth = Math.max(0, v.right - v.left - 16) + 'px';
      dd.style.maxHeight = Math.max(0, v.bottom - top - 8) + 'px';
      const x = r.left < v.x + v.w / 2 ? r.left : r.right - dd.offsetWidth;
      dd.style.left = Math.max(v.left + 8, Math.min(x, v.right - dd.offsetWidth - 8)) + 'px';
    };
    dd._place();
    this._menuOutside = function (e) { if (self.dropdown && !self.dropdown.contains(e.target) && !anchor.contains(e.target)) self.closeMenu(); };
    window.addEventListener('pointerdown', this._menuOutside, true);
  };

  // ======================== 收藏与搜索 ========================
  // 收藏按 id 引用实际站点或线路（改名自动同步）；同时记住最后的名称，用于说明已拆除的收藏
  UI.prototype.isFav = function (kind, id) { const g = this.g(); return !!g && g.favs[kind].indexOf(id) >= 0; };
  UI.prototype.toggleFav = function (kind, id) {
    const g = this.g(); if (!g) return;
    const a = g.favs[kind], i = a.indexOf(id);
    if (i >= 0) a.splice(i, 1);
    else {
      a.push(id);
      const net = g.draft ? g.draft.net : g.net, o = kind === 'stations' ? net.stations[id] : net.lines[id];
      g.favs.names = g.favs.names || {}; if (o) g.favs.names[id] = o.name;
    }
    g.touch(); this.markUnsaved(); snd('soft');
  };
  UI.prototype.favBtn = function (kind, id) {
    const self = this;
    const b = h('button', { class: 'iconbtn fav', onclick: function () { self.toggleFav(kind, id); upd(); } });
    const upd = function () { const on = self.isFav(kind, id); b.classList.toggle('on', on); b.innerHTML = ''; b.appendChild(ic(on ? 'starOn' : 'star')); b.setAttribute('aria-pressed',String(on)); b.setAttribute('aria-label',CM.I18n?.get?.()==='en'?'Favorite':'收藏'); b.setAttribute('data-tip', on ? '取消收藏' : '收藏（在搜索中置顶）'); };
    upd();
    return b;
  };
  // 定位一组车站（线路）：飞到其范围
  UI.prototype.flyToStations = function (pts) {
    if (!pts.length) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const z = U.clamp(Math.min(this.R.w * 0.55 / (x1 - x0 + 2), this.R.h * 0.55 / (y1 - y0 + 2)), 8, 30);
    this.R.flyTo((x0 + x1) / 2, (y0 + y1) / 2, z);
  };
  // ---------------- 在地图上定位并高亮（片区、区域、道路、地点） ----------------
  // 地图上未被遮挡的区域（除去左侧图层栏、右侧详情面板、顶栏与底部工具栏）
  UI.prototype.mapViewport = function () {
    let x0 = 0, x1 = this.R.w, y0 = 0, y1 = this.R.h;
    const box = function (id) { const el = document.getElementById(id); return el && !el.classList.contains('hidden') && el.offsetWidth > 0 ? el.getBoundingClientRect() : null; };
    const rp = box('rightPanel'), dk = box('dock'), tp = box('hudTop'), tb = box('toolbar');
    if (rp && rp.left > this.R.w * 0.3) x1 = rp.left - 8;
    if (dk) x0 = dk.right + 8;
    if (tp) y0 = tp.bottom + 8;
    if (tb && tb.top > this.R.h * 0.5) y1 = tb.top - 8;
    const bs = box('buildStack'), co = box('coach');
    if (bs && bs.top > this.R.h * 0.4) y1 = Math.min(y1, bs.top - 8);
    if (co && co.left < this.R.w * 0.3 && co.right < this.R.w * 0.45) x0 = Math.max(x0, co.right + 8);
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  };
  // 飞到一个范围并让它落在可见区域中央（略偏下，给上方的名称标签留位置）
  UI.prototype.fitBox = function (x0, y0, x1, y1, maxZ) {
    const R = this.R, M = R.M, vp = this.mapViewport();
    let sx0 = 1e9, sx1 = -1e9, sy0 = 1e9, sy1 = -1e9;
    for (const c of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      const sx = M[0] * c[0] + M[1] * c[1], sy = M[2] * c[0] + M[3] * c[1];
      sx0 = Math.min(sx0, sx); sx1 = Math.max(sx1, sx); sy0 = Math.min(sy0, sy); sy1 = Math.max(sy1, sy);
    }
    const z = U.clamp(Math.min((vp.x1 - vp.x0) * 0.7 / (sx1 - sx0 + 1), (vp.y1 - vp.y0 - 50) * 0.75 / (sy1 - sy0 + 1)), 7, maxZ || 30);
    const dx = R.w / 2 - (vp.x0 + vp.x1) / 2, dy = R.h / 2 - ((vp.y0 + vp.y1) / 2 + 18), det = M[0] * M[3] - M[1] * M[2] || 1;
    R.flyTo((x0 + x1) / 2 + (M[3] * dx - M[1] * dy) / det / z, (y0 + y1) / 2 + (M[0] * dy - M[2] * dx) / det / z, z);
  };
  UI.prototype.locateZone = function (z, label) {
    const site = CM.Tasks.zoneSite(this.g(), z);
    if (site) return this.locatePoint(site.x, site.y, label || this.g().zoneName(z), 1.2, 3);
    const g = this.g(), m = g.model, Z = CFG.ZONE, zi = z % m.ZW, zj = (z / m.ZW) | 0;
    const x0 = zi * Z, y0 = zj * Z;
    this.R.setHighlight({ kind: 'rect', x0: x0, y0: y0, x1: x0 + Z, y1: y0 + Z, lx: x0 + Z / 2, ly: y0, label: label || g.zoneName(z) });
    this.fitBox(x0 - 2, y0 - 2, x0 + Z + 2, y0 + Z + 2, 26);
  };
  UI.prototype.locatePoint = function (x, y, label, r, pad) {
    r = r || 1.2; pad = pad || 2;
    this.R.setHighlight({ kind: 'circle', x: x, y: y, r: r, lx: x, ly: y - r, label: label });
    this.fitBox(x - r - pad, y - r - pad, x + r + pad, y + r + pad, 26);
  };
  UI.prototype.locateRegion = function (k) {
    const g = this.g(), rg = g.city.regions[k]; if (!rg || !rg.bbox) return;
    const b = rg.bbox;
    this.R.setHighlight({ kind: 'region', region: k, lx: rg.cx, ly: rg.cy, label: rg.name.replace(/（.*）/, '') });
    this.fitBox(b[0], b[1], b[2], b[3], 22);
  };
  UI.prototype.locateRoad = function (name) {
    const city = this.g().city, ways = [];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    city.roadGroups.forEach(function (gr) { if (gr.name !== name) return; for (const p of gr.ways) ways.push(p); x0 = Math.min(x0, gr.bbox[0]); y0 = Math.min(y0, gr.bbox[1]); x1 = Math.max(x1, gr.bbox[2]); y1 = Math.max(y1, gr.bbox[3]); });
    if (!ways.length) return;
    const p = ways[0], m = (p.length / 4 | 0) * 2;
    this.R.setHighlight({ kind: 'road', ways: ways, lx: p[m], ly: p[m + 1], label: name });
    this.fitBox(x0, y0, x1, y1, 24);
  };
  UI.prototype.openSearch = function () {
    this.toggleLayerPanel(false); this.closeTimeOptions(); this.toggleMetricsMore(false);
    const g = this.g(); if (!g) return;
    if (this.searchEl) { this.closeSearch(); return; }
    if (this.dropdown) this.closeMenu();
    const self = this, favs = g.favs, city = g.city, D = CM.DATA;
    favs.names = favs.names || {};
    const input = h('input', { type: 'search', placeholder: '搜索车站、线路、道路、区域或地名', 'aria-label': '搜索车站、线路、道路、区域或地名', autocomplete: 'off' });
    const list = h('div', { class: 'srch-list', role: 'listbox' });
    const pop = h('div', { class: 'search-pop' }, h('div', { class: 'srch-in' }, ic('search'), input, h('kbd', null, 'Esc'), h('button', { class: 'iconbtn', 'aria-label': '关闭搜索', onclick: function () { self.closeSearch(); } }, ic('close'))), list);
    pop._place = function () {
      const v = self.viewport(), r = self.hbtns.search.getBoundingClientRect();
      // 键盘弹出后至少留出一行结果；高度不足时搜索框可上移。
      const top = Math.max(v.top + 8, Math.min(r.bottom + 8, v.bottom - 140));
      pop.style.top = top + 'px';
      pop.style.maxHeight = Math.max(0, v.bottom - top - 8) + 'px';
      pop.style.maxWidth = Math.max(0, v.right - v.left - 16) + 'px';
      pop.style.left = Math.max(v.left + 8, Math.min(r.right - pop.offsetWidth + 40, v.right - pop.offsetWidth - 8)) + 'px';
    };
    let items = [], cur = 0;
    // 地理条目（区域、城区、地标、道路、地名）：打开时生成一次
    const RANK = { lines: 0, stations: 1, region: 2, district: 2, facility: 2, landmark: 3, road: 4, place: 5 };
    const geo = [];
    city.regions.forEach(function (rg, k) {
      if (!rg.name || !rg.cells || !rg.bbox) return;
      geo.push({ kind: 'region', id: k, name: rg.name, sub: '区域 · ' + (rg.scenic ? '风景区' : city.regionLockText(k)), icon: 'map' });
    });
    for (const d of city.districtLabels || []) geo.push({ kind: 'district', name: d[0], sub: '城区', x: d[1], y: d[2], icon: 'map' });
    // 与导航共用场地目录。只在打开搜索时整理名称，点击后再取当前入口。
    const names=new Set(),marks=new Set();
    const addSite=f=>{
      if(f.ext||f.gen||f.t==='event'||names.has(f.name))return;
      names.add(f.name);
      if(f.lmK>=0&&D.landmarks[f.lmK]?.name===f.name)marks.add(f.lmK);
      geo.push({kind:'facility',id:f.id,name:f.name,sub:f.groupName||f.T.name,icon:f.T.icon});
    };
    if(!D.nativeDesign&&!D.fictional){
      for(const f of g.model?.fn?.list||[])if(f.T&&D._facIndex?.has(f.id))addSite(f);
      for(const f of D._campuses?.values()||[])if(CM.Fac.active(f,g.year(),city))addSite(f);
    }
    D.landmarks.forEach(function (lm, k) { if(marks.has(k))return; geo.push({ kind: 'landmark', name: lm.name, sub: '地标' + (city.landmarkOn[k] ? '' : ' · 尚未建成（' + lm.year + ' 年）'), x: lm.x, y: lm.y, icon: 'building' }); });
    const roads = new Map(), CLS = ['', '支路', '次干道', '主干道', '快速路'];
    city.roadGroups.forEach(function (gr, k) {
      if (!gr.name || !city.roadsBuilt[k]) return;
      const e = roads.get(gr.name);
      if (!e) roads.set(gr.name, { kind: 'road', name: gr.name, cls: gr.cls, icon: 'car' }); else e.cls = Math.max(e.cls, gr.cls);
    });
    roads.forEach(function (e) { e.sub = '道路 · ' + (CLS[e.cls] || '道路'); geo.push(e); });
    const seen = names;
    for (const p of D.places) if (!seen.has(p[0])) { seen.add(p[0]); geo.push({ kind: 'place', name: p[0], sub: '地名', x: p[1], y: p[2], icon: 'locate' }); }
    const entries = function () {
      const net = g.draft ? g.draft.net : g.net, out = [];
      for (const id in net.stations) {
        const s = net.stations[id], ls = M.stationLines(net, id).map(function (l) { return net.lines[l]; }).filter(Boolean);
        out.push({ kind: 'stations', id: id, name: s.name, sub: ls.length ? ls.map(function (l) { return l.name; }).join('、') + (ls.length > 1 ? ' · 换乘站' : '') : '未接入线路', color: ls[0] ? AX.line(ls[0]) : null, x: s.x, y: s.y, st: true });
        if (favs.stations.indexOf(id) >= 0) favs.names[id] = s.name;
      }
      for (const id in net.lines) {
        const L = net.lines[id], tp = M.lineTopo(net, id);
        out.push({ kind: 'lines', id: id, name: L.name, sub: M.TOPO_NAME[tp.topo] + ' · ' + tp.stations.length + ' 站', color: AX.line(L), line: true, stations: tp.stations.map(function (sid) { return net.stations[sid]; }).filter(Boolean) });
        if (favs.lines.indexOf(id) >= 0) favs.names[id] = L.name;
      }
      return out;
    };
    const open = function (it) {
      if (it.gone) return;
      self.closeSearch();
      if (it.st) { self.select({ kind: 'station', id: it.id }); self.flyTo(it.x, it.y, Math.max(self.R.cam.zoom, 24)); }
      else if (it.line) { self.openPage('line', it.id, { replaceTop: self.topIs(['station', 'line', 'road', 'zone', 'facility']) }); self.flyToStations(it.stations); }
      else if(it.kind==='facility'){
        const f=CM.Fac.byId(it.id);
        if(f){self.select({kind:'facility',id:f.id});self.locateFacility(f);}
      }
      else if (it.kind === 'region') self.locateRegion(it.id);
      else if (it.kind === 'road') self.locateRoad(it.name);
      else if (it.kind === 'district') self.locatePoint(it.x, it.y, it.name, 4, 4);
      else self.locatePoint(it.x, it.y, it.name, it.kind === 'landmark' ? 0.8 : 1.2);
    };
    const canFav = function (it) { return it.kind === 'stations' || it.kind === 'lines'; };
    const row = function (it, k) {
      const star = canFav(it) ? h('button', { class: 'iconbtn fav' + (self.isFav(it.kind, it.id) ? ' on' : ''), 'data-tip': self.isFav(it.kind, it.id) ? '取消收藏' : '收藏', onclick: function (e) { e.stopPropagation(); self.toggleFav(it.kind, it.id); render(); input.focus(); } }, ic(self.isFav(it.kind, it.id) ? 'starOn' : 'star')) : null;
      const mark0 = it.line ? h('span', { class: 'swatch', style: { background: it.color } }) : it.st ? h('span', { class: 'st-dot', style: { borderColor: it.color || 'var(--muted)' } }) : h('span', { class: 'srch-ic' }, ic(it.icon));
      return h('div', { class: 'srch-item' + (k === cur ? ' on' : '') + (it.gone ? ' gone' : ''), role: 'option', onclick: function () { open(it); }, onmouseenter: function () { cur = k; mark(); } },
        mark0, h('div', { class: 'grow' }, h('div', { class: 'srch-name' }, it.name), h('div', { class: 'tiny muted' }, it.sub)), star);
    };
    const mark = function () { Array.prototype.forEach.call(list.querySelectorAll('.srch-item'), function (el, k) { el.classList.toggle('on', k === cur); }); };
    const render = function () {
      const q = input.value.trim().toLowerCase(), all = M.withSegIndex([g.net, g.draft && g.draft.net], entries);
      list.innerHTML = ''; items = []; cur = 0;
      if (!q) {
        const fav = [];
        for (const kind of ['lines', 'stations']) for (const id of favs[kind]) {
          const e = all.find(function (x) { return x.kind === kind && x.id === id; });
          fav.push(e || { kind: kind, id: id, name: favs.names[id] || (kind === 'lines' ? '线路' : '车站'), sub: '已拆除，无法定位', gone: true });
        }
        if (fav.length) { list.appendChild(h('div', { class: 'srch-h' }, '收藏')); fav.forEach(function (it) { items.push(it); list.appendChild(row(it, items.length - 1)); }); }
        else list.appendChild(h('div', { class: 'note', style: { padding: '8px 10px' } }, '输入名称搜索车站、线路、道路、区域、地标或地名，选中后在地图上定位并高亮。在车站或线路详情中点击 ☆ 可收藏，收藏会显示在这里。'));
        const lines = all.filter(function (x) { return x.line && !self.isFav('lines', x.id); });
        if (lines.length) { list.appendChild(h('div', { class: 'srch-h' }, '全部线路')); lines.forEach(function (it) { items.push(it); list.appendChild(row(it, items.length - 1)); }); }
        return;
      }
      const searchable=x=>x.searchKey??=(CM.I18n?CM.I18n.search(x.name):x.name.toLowerCase());
      const hits = all.concat(geo).filter(function (x) { return searchable(x).indexOf(q) >= 0; });
      const score = function (x) { const n = searchable(x); return (canFav(x) && self.isFav(x.kind, x.id) ? 0 : 1000) + (x.name.toLowerCase() === q ? 0 : n.indexOf(q) === 0 ? 100 : 200) + RANK[x.kind] * 10; };
      hits.sort(function (a, b) { return score(a) - score(b) || a.name.length - b.name.length; });
      if (!hits.length) { list.appendChild(h('div', { class: 'note', style: { padding: '8px 10px' } }, '没有名称包含「' + input.value.trim() + '」的车站、线路、道路、区域或地名。')); return; }
      hits.slice(0, 50).forEach(function (it) { items.push(it); list.appendChild(row(it, items.length - 1)); });
    };
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { cur = (cur + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; mark(); const el = list.querySelectorAll('.srch-item')[cur]; if (el) el.scrollIntoView({ block: 'nearest' }); } }
      else if (e.key === 'Enter') { e.preventDefault(); if (items[cur]) open(items[cur]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); self.closeSearch(); }
    });
    document.body.appendChild(pop);
    this.searchEl = pop;
    pop._place();
    if (this.tools) { this.tools.keys.clear(); this.tools.keyMods = {}; }
    render();
    setTimeout(function () { if (self.searchEl === pop) input.focus(); }, 0);
    this._searchClose = function (e) { if (self.searchEl && !self.searchEl.contains(e.target) && !self.hbtns.search.contains(e.target)) self.closeSearch(); };
    const outside = this._searchClose;
    setTimeout(function () { if (self.searchEl === pop && self._searchClose === outside) window.addEventListener('pointerdown', outside, true); }, 0);
  };
  UI.prototype.closeSearch = function () {
    if (this.searchEl) { this.searchEl.remove(); this.searchEl = null; }
    if (this._searchClose) { window.removeEventListener('pointerdown', this._searchClose, true); this._searchClose = null; }
  };
  UI.prototype.closeScreenDialogs = function () {
    for (const dialog of this.screen.querySelectorAll('dialog[open]')) dialog.close();
  };
  UI.prototype.openScreen = function (card, onEsc, cls, tr) {
    CM.Trans?.cancelIris(this);
    this.closeScreenDialogs();
    this.toggleLayerPanel(false);
    if (this.tools) { this.tools.keys.clear(); this.tools.keyMods = {}; }
    this.closeMenu(); this.closeSearch(); this.closeLinePicker();
    if (this._keyCap) this._keyCap();
    this.toggleMetricsMore(false);
    this.closeTimeOptions();
    if (CM.Quick) CM.Quick.hide();
    if (this.tools) this.tools.cancelGesture();
    // 载入背景（#stagebg）常驻在界面层里，切换界面时保留
    const sc = this.screen, bg = this._stageBg, kids = Array.from(sc.childNodes).filter(function (n) { return n !== bg; });
    const live = tr && sc.className.indexOf('hidden') < 0 && kids.length && !CM.Settings.reducedMotion();
    if (live) {
      const old = document.createElement('div'), cs = getComputedStyle(sc);
      old.className = 'scr-out scr-' + tr; old.style.placeItems = cs.placeItems; old.setAttribute('aria-hidden', 'true');
      for (const n of kids) { if (n.classList && n.classList.contains('scr-out')) n.remove(); else old.appendChild(n); }
      sc.className = (cls || '') + ' scr-in-' + tr;
      sc.appendChild(old); sc.appendChild(card);
      clearTimeout(this._scrT);
      // 只移走旧界面；scr-in-* 类保留到下一次换界面（v2.3）：以前过渡结束时摘掉它，标题与菜单的入场动画名随之改变、
      // 浏览器会把动画从头再播一遍，返回主菜单时整块内容先消失再浮现（闪一下）
      this._scrT = setTimeout(function () { old.remove(); }, 420);
    } else {
      for (const n of kids) n.remove();
      sc.className = cls || '';
      sc.appendChild(card);
    }
    if (!/\bld-screen\b/.test(cls || '')) { this._ld = null; this.stageBg(null); }
    this._serviceFlow = null;
    this.screenEsc = onEsc || null;
  };
  UI.prototype.closeScreen = function () { this._serviceFlow = null; CM.Trans?.cancelIris(this); this.closeScreenDialogs(); if (this._keyCap) this._keyCap(); this._ld = null; this.screen.className = 'hidden'; this.screenEsc = null; this.screenRefresh = null; this.stageBg(null); };
  // 载入背景（v2.2）：所选城市的地图画面铺满全屏（模糊、提亮），载入卡片浮在上面；from 为选择地图里地图画面的位置，
  // 给出时由该处放大到全屏，否则直接淡入。src 为 null 时淡出
  UI.prototype.stageBg = function (src, from) {
    let bg = this._stageBg;
    if (!src) { if (bg) bg.classList.remove('on'); return; }
    if (!bg) bg = this._stageBg = h('div', { id: 'stagebg', 'aria-hidden': 'true' }, h('div', { class: 'sb-frame' }, h('img', { alt: '' })));
    if (bg.parentNode !== this.screen) this.screen.insertBefore(bg, this.screen.firstChild);   // 在界面层最下方：盖住背景渐变，位于界面内容之下
    const fr = bg.firstChild, img = fr.firstChild, vw = innerWidth, vh = innerHeight;
    img.src = src;
    fr.style.transition = 'none';
    if (from && !CM.Settings.reducedMotion()) {
      // 均匀缩放的全屏画面盖住原位置，再用裁切只露出原位置，随后两者同时过渡到全屏
      const s = Math.max(from.width / vw, from.height / vh), tx = from.left + from.width / 2 - vw * s / 2, ty = from.top + from.height / 2 - vh * s / 2;
      fr.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')';
      const l = (from.left - tx) / s, t = (from.top - ty) / s, r = vw - l - from.width / s, b = vh - t - from.height / s;
      fr.style.clipPath = 'inset(' + t + 'px ' + r + 'px ' + b + 'px ' + l + 'px round ' + (18 / s) + 'px)';
      bg.classList.add('on', 'zoom');
      this._zoomUntil = performance.now() + 560;   // 载入的重活在动效结束后开始（main.js runLoad）
      void fr.offsetWidth;
      fr.style.transition = '';
      fr.style.transform = 'none'; fr.style.clipPath = 'inset(0 round 0)';
    } else {
      fr.style.transform = 'none'; fr.style.clipPath = 'none';
      bg.classList.remove('zoom');
      void fr.offsetWidth; fr.style.transition = '';
      bg.classList.add('on');
    }
  };
  UI.prototype.cardHead = function (icon, badge, title) { return h('div', { class: 'card-head' }, h('span', { class: 'badge ' + badge }, ic(icon)), h('h2', null, title)); };
  // 游戏风格的下拉菜单（v2.7）：代替系统下拉框，外观跟随主题和界面缩放。用法与系统下拉框相同：读写 el.value，监听 'change'。
  // o.items：[[值, 文字, 线路（可选，显示线路色块）]]；o.value 当前值；o.label 无障碍名称；o.cls 附加样式。键盘 ↑↓ 选择、Enter 确定、Esc 收起
  let ddSerial = 0, closeActive = null;
  UI.dropdown = function (o) {
    const popId = 'cm-options-' + (++ddSerial);
    const items = (o.items || []).map(function (it) { return [String(it[0]), it[1], it[2] || null]; });
    let val = o.value != null ? String(o.value) : (items[0] ? items[0][0] : ''), pop = null;
    const sw = function (L) { return L ? h('span', { class: 'dd-sw', style: { background: AX.line(L) } }) : null; };
    const txt = h('span', { class: 'dd-t' });
    const btn = h('button', { type: 'button', class: 'dd' + (o.cls ? ' ' + o.cls : ''), 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': o.label || null, 'data-silent': '1' }, txt, h('i', { class: 'dd-c' }, ic('chev', 13)));
    const sync = function () {
      const it = items.find(function (x) { return x[0] === val; });
      txt.replaceChildren.apply(txt, [sw(it && it[2]), it && o.optionContent ? o.optionContent(it[0]) : h('span', {'data-no-i18n':o.literal && !!it?.[0]}, it ? it[1] : '')].filter(Boolean));
      if (CM.I18n) CM.I18n.localize(btn);
    };
    // 只在菜单内部滚动（scrollIntoView 会连带滚动后面的面板，触发「滚动即收起」）
    const reveal = function (el) { if (!pop || !el) return; el.focus({ preventScroll: true }); if (el.offsetTop < pop.scrollTop) pop.scrollTop = el.offsetTop - 4; else if (el.offsetTop + el.offsetHeight > pop.scrollTop + pop.clientHeight) pop.scrollTop = el.offsetTop + el.offsetHeight - pop.clientHeight + 4; };
    const onKey = function (e) {
      if (!pop) return;
      const opts = Array.from(pop.querySelectorAll('.dd-o')), i = opts.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); e.stopPropagation(); reveal(opts[e.key === 'Home' ? 0 : opts.length - 1]); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); const n = opts.length; if (n) reveal(opts[i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n]); }
      else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); e.stopPropagation(); opts[i].click(); }
      else if (e.key === 'Tab') close(true);
    };
    const outside = function (e) { if (pop && !pop.contains(e.target) && !btn.contains(e.target)) close(false); };
    const away = function (e) { if (e && e.type === 'scroll' && pop && pop.contains(e.target)) return; close(false); };
    let watch = 0;   // 所在界面重画、按钮被移走时一并收起
    function close(focus) {
      if (!pop) return;
      clearInterval(watch);
      if (closeActive === close) closeActive = null;
      btn.removeAttribute('aria-controls');
      pop.remove(); pop = null;
      btn.classList.remove('open'); btn.setAttribute('aria-expanded', 'false');
      window.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', away); document.removeEventListener('scroll', away, true); document.removeEventListener('keydown', onKey, true);
      if (focus) btn.focus({ preventScroll: true });
    }
    const pick = function (v) {
      const changed = v !== val; val = v; sync(); close(true);
      if (changed) { snd('soft'); btn.dispatchEvent(new Event('change')); if (o.onChange) o.onChange(v); }
    };
    const open = function () {
      if (pop) { close(true); return; }
      if (btn.disabled || !items.length) return;
      if (closeActive) closeActive(false);
      closeActive = close;
      btn.setAttribute('aria-controls', popId);
      pop = h('div', { id: popId, class: 'dd-pop' + (o.menuClass ? ' ' + o.menuClass : ''), role: 'listbox', 'aria-label': o.label || null }, items.map(function (it) {
        const on = it[0] === val;
        return h('button', { type: 'button', class: 'dd-o' + (on ? ' on' : ''), tabindex: '-1', role: 'option', 'aria-selected': on ? 'true' : 'false', 'data-silent': '1', onclick: function () { pick(it[0]); } }, sw(it[2]), o.optionContent ? o.optionContent(it[0]) : h('span', { class: 'grow', 'data-no-i18n':o.literal && !!it[0] }, it[1]), on ? ic('check', 14) : null);
      }));
      document.body.appendChild(pop);
      if (CM.I18n) CM.I18n.localize(pop);
      // 放在按钮下方，下方放不下且上方更宽时放到上方；不超出窗口。菜单随界面缩放（zoom），位置和尺寸按缩放换算
      const z = (CM.Settings && CM.Settings.scale()) || 1, r = btn.getBoundingClientRect();
      const v = CM.ui ? CM.ui.viewport() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      pop.style.maxWidth = Math.max(0, (v.right - v.left - 16) / z) + 'px';
      pop.style.minWidth = (Math.min(r.width, v.right - v.left - 16) / z) + 'px';
      const want = Math.min(pop.scrollHeight * z, 320 * z), below = v.bottom - r.bottom - 10, above = r.top - v.top - 10, up = below < want && above > below;
      const ht = Math.max(0, Math.min(want, up ? above : below));
      pop.style.maxHeight = (ht / z) + 'px';
      pop.style.left = (U.clamp(r.left, v.left + 8, Math.max(v.left + 8, v.right - pop.offsetWidth * z - 8)) / z) + 'px';
      pop.style.top = ((up ? r.top - ht - 4 : r.bottom + 4) / z) + 'px';
      if (up) pop.classList.add('up');
      btn.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
      window.addEventListener('pointerdown', outside, true); window.addEventListener('resize', away); document.addEventListener('scroll', away, true); document.addEventListener('keydown', onKey, true);
      watch = setInterval(function () { if (!btn.isConnected || !btn.getClientRects().length || btn.disabled) close(false); }, 200);
      reveal(pop.querySelector('.dd-o.on') || pop.querySelector('.dd-o'));
      snd('soft');
    };
    btn.addEventListener('click', open);
    btn.addEventListener('keydown', function (e) { if (!pop && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); open(); } });
    Object.defineProperty(btn, 'value', { get: function () { return val; }, set: function (v) { val = String(v); sync(); } });
    btn.ddClose = close;
    sync();
    return btn;
  };
  UI.prototype.confirm = function (title, text, okLabel, onOk, danger, icon) {
    const self = this;
    const prevCls = this.screen.className;
    const prev = prevCls.indexOf('hidden') >= 0 ? null : Array.from(this.screen.childNodes);
    const prevEsc = this.screenEsc;
    // 取消时原样放回上一个界面（不重播入场动画，避免闪动）
    const restore = function () { if (prev) { self.screen.innerHTML = ''; self.screen.className = prevCls + ' noanim'; prev.forEach(function (n) { self.screen.appendChild(n); }); self.screenEsc = prevEsc; } else self.closeScreen(); };
    const card = h('div', { class: 'card' }, this.cardHead(icon || (danger ? 'warn' : 'help'), danger ? 'b-red' : 'b-blue', title), h('div', { class: 'note', style: { fontSize: '13px' } }, text),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: restore }, '取消'), h('button', { class: 'btn ' + (danger ? 'danger fill' : 'primary'), onclick: function () { restore(); onOk(); } }, okLabel)));
    this.openScreen(card, restore);
  };
  // 开始界面、选择地图、开局简报与更新公告见 screens.js
  // 退出：网页无法强制关闭自己打开的标签页时，给出提示
  UI.prototype.quitGame = function () {
    const self = this;
    this.confirm('退出游戏？', '进度已自动保存在本浏览器中，下次打开 index.html 可点击「继续游戏」。', '退出', function () {
      try { window.close(); } catch (e) { /* ignore */ }
      setTimeout(function () { if (!window.closed) self.openScreen(h('div', { class: 'card', style: { width: 'min(420px, calc(100vw - 32px))', textAlign: 'center' } }, h('img', { class: 'logo-ink', src: 'img/logo-navy.png', alt: '', style: { width: '72px', margin: '6px auto 12px', display: 'block' } }), h('h2', { style: { justifyContent: 'center' } }, '感谢游玩'), h('div', { class: 'note' }, '浏览器不允许网页自行关闭此标签页，请直接关闭它。'), h('div', { class: 'modal-actions', style: { justifyContent: 'center' } }, h('button', { class: 'btn primary', onclick: function () { self.showStart(); } }, '返回主菜单'))), function () { self.showStart(); }); }, 120);
    }, false, 'power');
  };
  // ======================== 设置 ========================
  // 设置：单页，只保留常用项；控件就地更新（不整页重绘），主题与界面大小平滑过渡
  UI.settingsExtra = { display: [], data: [] };
  const SET_TABS = [['display', 'view2d', '画面'], ['audio', 'sound', '声音'], ['game', 'metro', '游戏'], ['keys', 'keyboard', '键位'], ['data', 'save', '存档'], ['about', 'info', '关于']];
  UI.prototype.showSettings = function (tab) {
    const self = this, S = CM.Settings;
    const inGame = !!this.g();
    const back = function () { if (self._keyCap) self._keyCap(); if (inGame) self.closeScreen(); else self.showStart(); };
    let cur = SET_TABS.some(function (t) { return t[0] === tab; }) ? tab : (this._setTab || 'display');
    const row = function (icon, title, ctl, desc) { if (ctl && ctl.dataset && ctl.dataset.setting) ctl.setAttribute('aria-label', title); return h('div', { class: 'set-row' }, h('span', { class: 'set-ico' }, ic(icon)), h('div', { class: 'grow' }, h('div', { class: 'set-t' }, title), desc ? h('div', { class: 'set-d' }, desc) : null), ctl); };
    const toggle = function (key, onChange) {
      const b = h('button', { class: 'switch' + (S.get(key) ? ' on' : ''), role: 'switch', 'data-setting': key, 'aria-checked': S.get(key) ? 'true' : 'false', 'data-silent': '1', onclick: function () {
        S.set(key, !S.get(key)); b.classList.toggle('on', !!S.get(key)); b.setAttribute('aria-checked', S.get(key) ? 'true' : 'false'); snd('toggle'); if (onChange) onChange();
      } }, h('i'));
      return b;
    };
    const seg = function (key, opts, after) {
      const c = h('div', { class: 'seg-ctl', 'data-setting': key, role: 'group' });
      const btns = opts.map(function (o) {
        return h('button', { class: S.get(key) === o[0] ? 'on' : '', 'data-silent': '1', onclick: function () {
          if (S.get(key) === o[0]) return;
          if (key === 'uiScale' && !S.reducedMotion()) document.getElementById('app').animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 380, easing: 'ease-out' });
          S.set(key, o[0]); snd('soft');
          btns.forEach(function (b, k) { b.classList.toggle('on', opts[k][0] === o[0]); });
          if (after) after();
        } }, o[2] ? ic(o[2]) : null, o[1]);
      });
      btns.forEach(function (b) { c.appendChild(b); });
      return c;
    };
    // 总音量和四个分组共用一个试听计时器。关闭声音后禁用滑块。
    let previewTimer;
    const volRow = function (key, icon, title, desc) {
      const val = h('span', { class: 'set-val' }, Math.round(S.get(key) * 100) + '%');
      const input = h('input', {
        type: 'range', min: 0, max: 1, step: 0.05, value: S.get(key), 'aria-label': title,
        'data-volume': key, 'aria-valuetext': val.textContent, 'aria-description': desc,
        oninput: function (e) {
          clearTimeout(previewTimer);
          S.set(key, +e.target.value);
          val.textContent = Math.round(e.target.value * 100) + '%';
          input.setAttribute('aria-valuetext', val.textContent);
        },
        onchange: function () {
          // 方向键连续调节时只试听最后一次，避免多个车门或站厅提示同时响起。
          clearTimeout(previewTimer);
          previewTimer = setTimeout(function () {
            if (!input.isConnected || !CM.Sound || input.disabled || !S.get(key)) return;
            CM.Sound.preview(key);
          }, 120);
        },
      });
      const r = row(icon, title, h('div', { class: 'set-slider' }, input, val), desc);
      input.disabled = !S.get('sound');
      r.classList.add('vol-row'); if (input.disabled) r.classList.add('off');
      return r;
    };
    const group = function (title) { return h('div', { class: 'set-group' }, title); };
    const extra = function (key) { return (UI.settingsExtra[key] || []).map(function (f) { try { return f(); } catch (e) { console.error(e); return null; } }).filter(Boolean); };
    const pages = {
      display: function () {
        return [group('显示')].concat(extra('display'), [
          row('label', '界面语言', seg('language', [['zh-CN', '简体中文'], ['zh-TW', '繁体中文'], ['en', 'English']]), '切换后立即生效，下次启动保留此选择'),
          row('view3d', '地图视角', seg('mapView', [['2d', '2D', 'view2d'], ['3d', '3D', 'view3d']])),
          row('sun', '主题', seg('theme', [['light', '浅色', 'sun'], ['dark', '深色', 'moon'], ['auto', '跟随系统']], function () { self.renderThemeBtns(); })),
          row('expand', '界面大小', seg('uiScale', [[0.9, '小'], [1, '标准'], [1.15, '大']])),
          row('eyeOff', '沉浸模式', toggle('immersive'), '城市中隐藏全部界面，只看画面' + (CM.Keys.hint('ui.hideUI') ? '（' + CM.Keys.hint('ui.hideUI') + ' 切换）' : '')),
          group('地图'),
          row('view3d', S.get('language') === 'en' ? 'Graphics' : '画质', seg('gfx', S.get('language') === 'en'
            ? [['auto','Auto'], ['eco','Eco'], ['standard','Smooth'], ['high','High']]
            : [['auto','自动'], ['eco','省电'], ['standard','流畅'], ['high','高画质']]),
            S.get('language') === 'en' ? 'Eco limits map refresh. Smooth reduces detail. Simulation is unchanged.'
              : '省电降低地图刷新频率，流畅减少远景细节。各档模拟精度相同。'),
          row('expand', '渲染分辨率', seg('resolution', [['auto', '自动'], ['native', '原生'], ['1080p', '1080p'], ['1440p', '1440p'], ['4k', '4K']]), '自动按负载调整，原生跟随窗口实际像素。固定档按窗口比例缩放，手机会限制像素总量。'),
          row('chart', '渲染统计', toggle('renderStats'), '在地图上显示实际分辨率、绘制帧率和帧间隔 P95。暂停且画面静止时会减少重绘。'),
          row('label', '地图标注', seg('labels', [['all', '全部'], ['stations', '仅车站'], ['none', '关闭']])),
          row('car', '车辆与行人', toggle('agents'), '关闭后交通模拟照常进行，只是不显示运动的车辆和行人'),
          group('辅助功能'),
          row('eyeOff', '色盲辅助模式', (function () { const b = toggle('colorBlind'); b.setAttribute('aria-label', '色盲辅助模式'); return b; })(), '增强线路配色与编号、图表线型和拥堵分级，原有线路颜色保留')]);
      },
      audio: function () {
        return [group('声音'),
          row('sound', '启用声音', toggle('sound', function () { clearTimeout(previewTimer);
            for (const r of body.querySelectorAll('.vol-row')) {
              r.classList.toggle('off', !S.get('sound'));
              r.querySelector('input').disabled = !S.get('sound');
            }
          })),
          volRow('volume', 'sound', '总音量', '界面音效与全部声音'),
          volRow('sfxVol', 'hammer', '界面与建造音效', '按钮、图层、建站与铺轨'),
          volRow('eventVol', 'flag', '事件与奖励提示', '时间推进、任务完成与经营提醒'),
          volRow('trainVol', 'train', '列车音效', '列车行驶、进出站与车门提示；跟随列车时更突出'),
          volRow('ambVol', 'building', '城市环境音', '车流、人声、水面与鸟鸣，随镜头位置、城区和时段变化'),
          row('sound', '柔和声音模式', toggle('softSound'), '减弱高频和突发响声，适合戴耳机或夜间游玩')];
      },
      game: function () {
        return [group('进度'),
          row('info', '信息详略', seg('detail', [['simple', '简洁'], ['pro', '专业']]), '简洁：只显示关键数字，详细说明可展开。专业：显示完整信息。'),
          row('save', '自动保存', toggle('autosave'), '暂停、每月结算与每次建设后自动保存'),
          group('时间'),
          row('clock', '停运时段快速掠过', toggle('nightFast'), '地铁停运的 00:00–06:00 按所选速度的 ' + CFG.time.nightFast + ' 倍推进，一天更快过去；结算与客流不受影响'),
          group('建设'),
          row('graticule', '网格吸附', toggle('gridSnap'), '显示网格' + (CM.Keys.hint('view.grid') ? '（' + CM.Keys.hint('view.grid') + '）' : '') + '时，新车站、线路与转弯点落在网格交叉点'),
          row('graticule', '网格单位', seg('gridUnit', [['km', '公里网格'], ['deg', '经纬度网格']]), '公里网格是正方形，一格多远一目了然；经纬度网格按度数划分'),
          row('ruler', '地图比例尺', toggle('scaleBar'), '在地图边缘显示比例尺，随缩放变化')];
      },
      // 键位（v2.1）：点击按键框后按下新按键或组合键；右键清除；冲突时从原操作上移除并提示
      keys: function () {
        const K = CM.Keys, out = [h('div', { class: 'set-note' }, '默认用 WASD 或方向键平移，Q / E 旋转，R / F 抬高或压低视角。Home 复位，End 显示全图。点击按键框可改键，右键可清除。自定义按键优先，Esc 和 F11 固定不变。')];
        const rerender = function () { const top = body.scrollTop; body.replaceChildren.apply(body, pages.keys()); body.scrollTop = top; };
        const capture = function (a, i, btn) {
          if (self._keyCap) self._keyCap();
          btn.classList.add('listening'); btn.textContent = '按下新按键…';
          const end = function () { window.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onDown, true); self._keyCap = null; };
          const onDown = function (e) { if (!btn.contains(e.target)) { end(); rerender(); } };
          const onKey = function (e) {
            e.preventDefault(); e.stopImmediatePropagation();
            if (e.code === 'Escape') { end(); rerender(); return; }
            const combo = K.comboOf(e); if (!combo) return;   // 只按了修饰键：继续等待
            const reserved = K.reserved(combo);
            if (reserved) { self.toast(reserved, 'warn'); return; }
            const owner = K.owner(combo, a.id);
            if (owner) { K.set(owner.id, K.get(owner.id).filter(function (c) { return c !== combo; })); self.toast(K.label(combo) + ' 已从「' + owner.name + '」改到「' + a.name + '」', 'info'); }
            const list = K.get(a.id); list[i] = combo;
            K.set(a.id, list.filter(function (c, j) { return c && list.indexOf(c) === j; }));
            end(); snd('good'); rerender();
          };
          self._keyCap = function () { end(); };
          window.addEventListener('keydown', onKey, true);
          document.addEventListener('pointerdown', onDown, true);
        };
        const keyRow = function (a) {
          const cur = K.get(a.id);
          const slot = function (i) {
            const c = cur[i];
            return h('button', { class: 'keycap' + (c ? '' : ' empty'), 'data-silent': '1', 'data-tip': c ? '点击修改，右键清除' : '点击设置按键',
              onclick: function (e) { capture(a, i, e.currentTarget); },
              oncontextmenu: function (e) { e.preventDefault(); if (!c) return; K.set(a.id, cur.filter(function (x, j) { return j !== i; })); snd('soft'); rerender(); } }, c ? K.label(c) : (i ? '＋' : '未设置'));
          };
          return h('div', { class: 'set-row key-row', 'data-action': a.id }, h('div', { class: 'grow set-t' }, a.name),
            h('div', { class: 'key-slots' }, slot(0), slot(1)),
            h('button', { class: 'iconbtn', 'data-tip': '恢复默认（' + (a.def.map(K.label).join(' / ') || '未设置') + '）', disabled: K.isDefault(a.id), onclick: function () { K.reset(a.id); snd('soft'); rerender(); } }, ic('undo')));
        };
        for (const gr of K.GROUPS) {
          out.push(group(gr[1]));
          for (const a of K.ACTIONS) if (a.group === gr[0]) out.push(keyRow(a));
        }
        out.push(h('div', { class: 'set-row' }, h('span', { class: 'grow' }), h('button', { class: 'btn sm ghost', onclick: function () { K.resetAll(); snd('soft'); rerender(); self.toast('键位已恢复默认', 'info'); } }, '全部恢复默认')));
        return out;
      },
      data: function () {
        return [group('存档'), h('div', { class: 'set-note' }, '进度保存在当前浏览器、当前网址的站点数据（' + CM.Save.backend() + '）中；更换环境前请导出备份。')].concat(extra('data'), [
          row('folder', '存档管理', h('button', { class: 'btn sm', onclick: function () { self.showSaveManager(inGame); } }, '打开'), '查看、改名、导入或导出全部进度与存档')]);
      },
      about: function () {
        const doc = function (title, file) {
          return h('button', { class: 'btn sm', onclick: function () { self.showTextDoc(title, file, function () { self.showSettings('about'); }); } }, '查看');
        };
        const link = function (icon, title, label, href) {
          const email = href.indexOf('mailto:') === 0;
          return h('a', { class: 'set-row about-link', href: href, target: email ? null : '_blank', rel: email ? null : 'noopener noreferrer' },
            h('span', { class: 'set-ico' }, ic(icon)),
            h('div', { class: 'grow' }, h('div', { class: 'set-t' }, title), h('div', { class: 'set-d', 'data-no-i18n': true }, label)), ic(email ? 'mail' : 'external', 16));
        };
        const osm = h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, 'openstreetmap.org/copyright');
        return [h('div', { class: 'about-head' },
            h('img', { class: 'logo-ink', src: 'img/logo-navy.png', alt: '' }),
            h('div', null, h('div', { class: 'about-name' }, '城市与地铁'), h('div', { class: 'muted' }, '版本 v' + CFG.GAME_VERSION + ' · 网页版'))),
          group('版权与许可'),
          row('shield', '使用许可', doc('使用许可', 'LICENSE.txt'), '© 2026 VinsonFung，保留所有权利'),
          row('book', '第三方声明', doc('第三方声明', 'THIRD_PARTY_NOTICES.txt'), '游戏使用的开源组件与数据的许可说明'),
          row('globe', '地图数据', null, h('span', null, '© OpenStreetMap 贡献者，按 ODbL 1.0 授权（', osm, '）')),
          group('版本'),
          row('megaphone', '更新公告', h('button', { class: 'btn sm', onclick: function () { self.showNews(function () { self.showSettings('about'); }); } }, '查看'), '各版本的主要变化'),
          link('github', '游戏 GitHub 仓库', 'VinsonFung/city-and-metro', 'https://github.com/VinsonFung/city-and-metro'),
          group('联系作者'),
          link('globe', '博客', 'vinsonblog.cn', 'https://vinsonblog.cn/'),
          link('mail', '邮箱', 'hello@vinsonblog.cn', 'mailto:hello@vinsonblog.cn'),
          link('youtube', 'YouTube', '@vinson_fung', 'https://youtube.com/@vinson_fung'),
          link('socialX', 'X', '@vinson_fung', 'https://x.com/vinson_fung')];
      },
    };
    const body = h('div', { class: 'set-body' });
    const nav = h('div', { class: 'set-nav', role: 'tablist', 'aria-label': '设置分类' });
    const tabs = {};
    const show = function (id, silent) {
      if (self._keyCap) self._keyCap();   // 切换分页时结束正在进行的按键录制
      cur = id; self._setTab = id;
      for (const k in tabs) { tabs[k].classList.toggle('on', k === id); tabs[k].setAttribute('aria-selected', k === id ? 'true' : 'false'); }
      body.replaceChildren.apply(body, pages[id]());
      body.scrollTop = 0;
      if (!silent) snd('soft');
    };
    SET_TABS.forEach(function (t) {
      tabs[t[0]] = h('button', { class: 'set-tab', role: 'tab', 'data-silent': '1', onclick: function () { if (cur !== t[0]) show(t[0]); } }, ic(t[1]), h('span', null, t[2]));
      nav.appendChild(tabs[t[0]]);
    });
    const card = h('div', { class: 'card settings tabbed' },
      h('div', { class: 'card-head' }, h('span', { class: 'badge b-slate' }, ic('gear')), h('h2', null, '设置'), h('span', { class: 'grow' }), h('button', { class: 'iconbtn', 'data-tip': '关闭', 'data-key': 'Esc', onclick: back }, ic('close'))),
      h('div', { class: 'set-wrap' }, nav, body),
      h('div', { class: 'set-foot' },
        h('span', { class: 'grow' }),
        h('button', { class: 'btn sm ghost', onclick: function () { self.confirm('恢复默认设置？', '所有设置恢复为默认值，存档不受影响。', '恢复默认', function () { S.reset(); self.showSettings(cur); self.toast('已恢复默认设置', 'info'); }, true, 'gear'); } }, '恢复默认'),
        h('button', { class: 'btn primary sm', onclick: back }, '完成')));
    show(cur, true);
    CM.WorkspaceUI?.settings(card, nav, body, SET_TABS, pages, show);
    this.openScreen(card, back);
  };
  // 文本文档（使用许可、第三方声明）：在游戏内显示，不打开外部程序。
  // v2.1：全文内嵌在 js/legal.js（直接打开 index.html 时 fetch 读不到本地文件），按文档排版：标题、分节、段落与链接
  const CJK = /[⺀-鿿＀-￯　-〿]/;
  function docBlocks(text) {
    const lines = text.replace(/\r\n?/g, '\n').replace(/^﻿/, '').split('\n'), out = [];
    let para = [];
    const flush = function () { if (para.length) { out.push({ t: 'p', lines: para }); para = []; } };
    for (let i = 0; i < lines.length; i++) {
      const s = lines[i].trim();
      if (!s) { flush(); continue; }
      if (/^-{3,}$/.test(s)) continue;
      if (/^-{3,}$/.test((lines[i + 1] || '').trim()) || /^\d+\.\s*\S/.test(s)) { flush(); out.push({ t: 'h', text: s }); continue; }
      para.push(s);
    }
    flush();
    return out;
  }
  function docInline(text) {
    const frag = document.createDocumentFragment(), re = /https?:\/\/[^\s）)]+/g;
    let k = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > k) frag.appendChild(document.createTextNode(text.slice(k, m.index)));
      frag.appendChild(h('a', { href: m[0], target: '_blank', rel: 'noopener' }, m[0]));
      k = m.index + m[0].length;
    }
    if (k < text.length) frag.appendChild(document.createTextNode(text.slice(k)));
    return frag;
  }
  function docRender(text) {
    const box = h('div', { class: 'doc-body', 'data-no-i18n': '' }), blocks = docBlocks(text);
    blocks.forEach(function (b, n) {
      if (b.t === 'h') { box.appendChild(h('h3', null, b.text)); return; }
      // 第一段为文档标题；「键: 值」形式的行逐行显示；其余按原文折行重新连成段落（中文之间不加空格）
      if (n === 0) { box.appendChild(h('div', { class: 'doc-title' }, b.lines.map(function (l, i) { return h('div', { class: i ? 'muted' : 'strong' }, l); }))); return; }
      if (b.lines.length > 1 && b.lines.every(function (l) { return /^[A-Za-z][\w ./-]*:\s/.test(l); })) {
        box.appendChild(h('dl', { class: 'doc-kv' }, b.lines.map(function (l) { const i = l.indexOf(':'); return h('div', null, h('dt', null, l.slice(0, i)), h('dd', null, docInline(l.slice(i + 1).trim()))); })));
        return;
      }
      let s = '';
      for (const l of b.lines) s += !s ? l : (CJK.test(s.slice(-1)) && CJK.test(l[0]) ? '' : ' ') + l;
      box.appendChild(h('p', null, docInline(s)));
    });
    return box;
  }
  UI.prototype.showTextDoc = function (title, file, onBack) {
    const self = this;
    const close = function () { if (onBack) onBack(); else self.closeScreen(); };
    const wrap = h('div', { class: 'doc-text' });
    const embedded = CM.LEGAL && CM.LEGAL[file];
    if (embedded) wrap.appendChild(docRender(embedded));
    else {
      wrap.textContent = '正在读取…';
      fetch(file, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function (t) { wrap.replaceChildren(docRender(t)); }).catch(function (e) { wrap.textContent = '无法读取 ' + file + '：' + (e && e.message || e); });
    }
    const card = h('div', { class: 'card doc' },
      h('div', { class: 'card-head' }, h('span', { class: 'badge b-slate' }, ic('book')), h('h2', null, title), h('span', { class: 'grow' }),
        h('button', { class: 'iconbtn', 'data-tip': '返回', 'data-key': 'Esc', onclick: close }, ic('close'))),
      wrap,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary sm', onclick: close }, '返回')));
    this.openScreen(card, close);
  };
  // mapId：只显示该地图的进度（从地图选择页进入时）
  // onBack：返回时回到打开它的界面。
  UI.prototype.showSaveManager = function (inGame, mapId, onBack) {
    const self = this;
    const fileIn = h('input', { type: 'file', accept: '.json,.cmsave,application/json', style: { display: 'none' }, onchange: function (e) { const f = e.target.files[0]; if (f) self.importFile(f, true); e.target.value = ''; } });
    const list = h('div');
    const editing = new Set();
    const draw = function () {
      // 保存、导入等后台操作可能要求刷新列表；编辑结束前保留原输入框，避免丢字、焦点或打断中文输入。
      if (editing.size) return;
      list.innerHTML = '';
      const games = CM.Save.list(mapId);
      if (!games.length) list.appendChild(h('div', { class: 'note' }, mapId ? '该地图暂无存档。' : '暂无存档。'));
      for (const gm of games) {
        const grp = h('div', { class: 'game-group', 'data-game-id': gm.gameId });
        const title = h('span', { class: 'save-name-title', 'data-no-i18n': '' }, gm.name);
        const rename = h('button', { class: 'btn sm ghost save-name-rename', onclick: function () {
          if (editing.has(gm.gameId)) return;
          editing.add(gm.gameId); rename.disabled = true;
          const inputId = U.uid('save-name-');
          const input = h('input', { id: inputId, class: 'save-name-input', type: 'text', value: gm.name, autocomplete: 'off' });
          const status = h('div', { class: 'save-name-status tiny', role: 'status', 'aria-live': 'polite' });
          let busy = false;
          const finish = function () {
            editing.delete(gm.gameId); editor.remove(); rename.disabled = false;
            if (!editing.size) draw();
            const group = Array.from(list.children).find(function (el) { return el.dataset.gameId === gm.gameId; });
            const btn = group && group.querySelector('.save-name-rename'); if (btn) btn.focus();
          };
          const error = function (text) { status.textContent = text; status.classList.add('bad'); input.setAttribute('aria-invalid', 'true'); input.focus(); };
          const saveName = async function () {
            if (busy) return;
            const name = input.value.trim();
            if (!name) { error('名称不能为空，请输入进度名称。'); return; }
            busy = true; input.readOnly = true; save.disabled = cancel.disabled = true;
            status.textContent = '正在保存名称…'; status.classList.remove('bad'); input.removeAttribute('aria-invalid');
            try {
              // 已开始的自动或手动存档仍可能写入旧名称；等它们结束后再改索引。
              while (self.saving || self._manualSaves.size) {
                const pending = Array.from(self._manualSaves); if (self.saving) pending.push(self.saving);
                await Promise.all(pending);
              }
              const current = CM.Save.list().find(function (g) { return g.gameId === gm.gameId; });
              if (!current) throw new Error('该进度已不存在，请取消后刷新列表。');
              if (current.name !== name) CM.Save.rename(gm.gameId, name);
              const saved = CM.Save.list().find(function (g) { return g.gameId === gm.gameId; });
              if (!saved || saved.name !== name) throw new Error('未能写入名称，请重试。');
              const active = self.g();
              if (active && active.id === gm.gameId && active.name !== name) {
                active.name = name; active.touch(); self.markUnsaved(); self.scheduleAutosave();
              }
              gm.name = name; title.textContent = name;
              finish(); self.toast('进度名称已保存', 'good');
            } catch (e) {
              const reason = e && e.name === 'QuotaExceededError' ? '浏览器本地存储空间不足，请清理空间后重试。' : (e && e.message || '请稍后重试。');
              error('名称保存失败：' + reason);
            } finally { busy = false; input.readOnly = false; save.disabled = cancel.disabled = false; }
          };
          const save = h('button', { class: 'btn primary sm', onclick: saveName }, '保存');
          const cancel = h('button', { class: 'btn sm ghost', onclick: function () { if (!busy) finish(); } }, '取消');
          const editor = h('div', { class: 'save-name-editor' },
            h('label', { class: 'save-name-label', for: inputId }, '进度名称'),
            h('div', { class: 'save-name-controls' }, input, h('div', { class: 'save-name-actions' }, save, cancel)), status);
          editor.addEventListener('keydown', function (e) {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter' && e.target === input) { e.preventDefault(); e.stopPropagation(); saveName(); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!busy) finish(); }
          });
          input.addEventListener('input', function () { status.textContent = ''; status.classList.remove('bad'); input.removeAttribute('aria-invalid'); });
          grp.insertBefore(editor, grp.children[1] || null); input.focus(); input.select();
        } }, ic('pencil'), '重命名');
        grp.appendChild(h('div', { class: 'h save-name-heading' }, ic(gm.mode === 'free' ? 'sparkle' : 'trophy'), title, h('span', { class: 'tag' }, gm.mode === 'free' ? '自由建造' : '经营挑战'), mapId && gm.map !== 'gf' ? null : h('span', { class: 'tag info' }, CM.mapDisplayName(gm.map || 'gz')),
          h('div', { class: 'save-name-actions' }, rename,
            h('button', { class: 'btn sm ghost danger', onclick: function () { self.confirm('删除整个进度？', '「' + gm.name + '」的全部 ' + gm.slots.length + ' 个存档将被永久删除。', '删除', function () { try { CM.Save.removeGame(gm.gameId); self.showSaveManager(inGame, mapId); } catch (e) { self.toast('删除失败：' + e.message, 'bad'); } }, true, 'trash'); } }, ic('trash'), '删除进度'))));
        for (const sl of gm.slots) grp.appendChild(self.slotRow(sl, inGame));
        list.appendChild(grp);
      }
    };
    draw();
    this.screenRefresh = draw;
    const back = function () { if (onBack) onBack(); else if (inGame) self.closeScreen(); else if (mapId) self.showMapSelect(mapId); else self.showStart(); };
    const card = h('div', { class: 'card wide' }, this.cardHead('folder', 'b-blue', '读取存档' + (mapId && CM.MAPS[mapId] ? ' · ' + CM.mapDisplayName(mapId) : '')),
      h('div', { class: 'note' }, '存档保存在当前浏览器、当前网址的站点数据中。每个进度相互独立；自动保存使用两个轮换槽位，手动存档最多 ' + CFG.saves.maxManual + ' 个。导入存档会新增槽位；同一进度已存在时创建独立副本。更换网址、浏览器或设备前请先导出备份。'),
      list, fileIn,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: function () { fileIn.click(); } }, ic('import'), '导入存档文件'), h('button', { class: 'btn primary', onclick: back }, inGame ? '关闭' : '返回')));
    CM.WorkspaceUI?.saves(card, list);
    this.openScreen(card, back);
  };
  UI.prototype.importFile = function (file, keepScreen) {
    const self = this;
    if (file.size > 30 * 1024 * 1024) { this.toast('文件过大，不是有效的存档', 'bad'); return; }
    const rd = new FileReader();
    rd.onload = function () {
      CM.Save.importText(String(rd.result)).then(function (r) {
        self.toast('已导入存档「' + r.name + '」（地图：' + ((CM.MAPS[r.map] || {}).name || r.map) + '）', 'good');
        if (keepScreen && self.screenRefresh) self.screenRefresh();
        else self.confirm('导入成功', '存档「' + r.name + '」已加入存档列表。是否立即载入？', '载入', function () { self.loadSlot(r.slotId); }, false, 'import');
      }).catch(function (e) {
        snd('error');
        self.openScreen(h('div', { class: 'card' }, self.cardHead('error', 'b-red', '导入失败'), self.callout('bad', 'error', e.message), h('div', { class: 'note' }, '原有存档未受影响。'), h('div', { class: 'modal-actions' }, h('button', { class: 'btn primary', onclick: function () { if (self.g()) self.closeScreen(); else self.showStart(); } }, '确定'))));
      });
    };
    rd.onerror = function () { self.toast('读取文件失败', 'bad'); };
    rd.readAsText(file);
  };
  UI.prototype.exportSlot = function (slotId, original = false) {
    const self = this;
    return CM.Save.exportSlot(slotId, original).then(function (r) {
      const unverified = r?.raw && !original;
      self.toast(unverified ? '已导出原始存档数据，可用于恢复检查；当前载入问题仍需处理' : '已导出存档', unverified ? 'warn' : 'good');
      return r;
    }).catch(function (e) { self.toast('导出失败：' + e.message, 'bad'); return { error: e.message }; });
  };
  UI.prototype.showLoadError = function (e, slotId) {
    const self = this;
    this._slotLoadRequest = null; snd('error');
    const message = e && e.message || '存档数据未能在当前版本中恢复。';
    this.openScreen(h('div', { class: 'card' }, this.cardHead('error', 'b-red', '无法载入'), this.callout('bad', 'error', message),
      h('div', { class: 'note' }, '原存档与当前进度已保留。可以重试载入、导出原存档，或选择其他存档。'),
      h('div', { class: 'modal-actions' },
        slotId ? h('button', { class: 'btn', onclick: function () { self.exportSlot(slotId, true); } }, '导出原存档') : null,
        h('button', { class: 'btn', onclick: function () { self.showSaveManager(!!self.g(), CM.Save.slotInfo(slotId)?.map); } }, '其他存档'),
        h('button', { class: 'btn' + (slotId ? '' : ' primary'), onclick: function () { if (self.g()) self.closeScreen(); else self.showStart(); } }, '返回'),
        slotId ? h('button', { class: 'btn primary', onclick: function () { self.loadSlot(slotId); } }, '重试载入') : null)));
  };
  UI.prototype.loadSlot = function (slotId) {
    const self = this, g = this.g();
    const load = function () {
      if (CM.isLoading() || self.g() !== g) return;
      if (g?.pending || g?.jumping) { self.toast('正在结算，请稍候', 'info'); return; }
      // 读 IndexedDB 和备份期间先暂停旧进度，避免切图前刚好进入尚未提交的月结。
      if (g?.speed > 0) g.setSpeed(0);
      const request = self._slotLoadRequest = {};
      self.showLoading('正在读取存档…', 'load', CM.Save.slotInfo(slotId)?.map);
      CM.Save.load(slotId).then(function (data) { if (self._slotLoadRequest === request) { self._loadingSlotId = slotId; CM.loadGame(data); } }, function (e) {
        if (self._slotLoadRequest !== request) return; self._slotLoadRequest = null;
        self.showLoadError(e, slotId);
      });
    };
    if (g && (!this.isSaved() || g.draft?.liveSnap || g.draft && g.draftEval().changed)) {
      this.confirm('载入存档？', '载入后会舍弃未保存的进度和未确认的建设草案。', '放弃改动并载入', load, true, 'folder');
    } else load();
  };
  // 返回主菜单：先确认最新状态已成功保存；保存失败时保留当前游戏
  // after：返回后要打开的界面（默认主菜单）
  // 短暂的忙碌遮罩（透明，挡住点击）：保存等很快完成的操作不弹出卡片（v2.3）
  UI.prototype.showBusy = function (on) {
    if (!this._busy) { this._busy = h('div', { id: 'busyBlock', 'aria-hidden': 'true' }); document.body.appendChild(this._busy); }
    this._busy.classList.toggle('on', !!on);
  };
  UI.prototype.backToMenu = function (after) {
    if (this._cityTransition === 'exit') return;
    const self = this;
    const g = this.g();
    // 回主菜单（v2.3）：开始界面整体淡入，标题与按钮不再逐个重新弹出
    const go = function () {
      const finish = function () { CM.endGame(); if (typeof after === 'function') after(); else self.showStart(null, true); };
      if (CM.Trans) CM.Trans.exitCity(self, g, finish); else finish();
    };
    if (!g) { go(); return; }
    const leave = function () {
      if (g.speed > 0) self.setSpeed(0);   // 先暂停，保证保存的就是离开时的状态
      if (self.isSaved()) { go(); return; }
      // 保存很快时不弹出保存卡片（以前会一闪而过）；超过 0.35 秒才显示
      self.showBusy && self.showBusy(true);
      const slow = setTimeout(function () { if (self.g() === g) self.showLoading('正在保存当前进度…'); }, 350);
      self.doAutosave(true).then(function (r) {
        clearTimeout(slow); self.showBusy && self.showBusy(false);
        if (self.g() !== g) return;
        if (r && r.ok && self.isSaved()) { go(); return; }
        snd('error');
        self.openScreen(h('div', { class: 'card' }, self.cardHead('error', 'b-red', '保存失败，未返回主菜单'),
          self.callout('bad', 'error', (r && r.error) || '当前进度未能保存。'),
          h('div', { class: 'note' }, '当前游戏仍保留在内存中。可以重试，或先「导出当前进度」作为备份。'),
          h('div', { class: 'modal-actions' },
            h('button', { class: 'btn danger', onclick: function () { go(); } }, '不保存，直接返回'),
            h('button', { class: 'btn', onclick: function () { self.closeScreen(); } }, '留在游戏'),
            h('button', { class: 'btn primary', onclick: function () { self.closeScreen(); leave(); } }, '重试保存'))));
      });
    };
    const ev = g.draft ? g.draftEval() : null;
    if (ev?.changed) {
      const { add, mod, del } = ev.changes;
      const count = add.length + mod.length + del.length;
      this.confirm('返回主菜单？', CM.Tutorial?.canPractice(g) ? '练习草案和教程进度会一起保存。' : '未确认的建设草案不会保存（' + count + ' 项修改）。当前进度会先保存，再返回主菜单。', CM.Tutorial?.canPractice(g) ? '保存并返回' : '放弃草案并返回', leave, !CM.Tutorial?.canPractice(g), 'home');
    } else leave();
  };

  // ======================== 保存 ========================
  // 写入失败也要释放进行中标记，允许重试或另存为。
  async function writeSave(g, kind, options) {
    try { return await CM.Save.save(g, kind, options); }
    catch (e) { return { ok: false, error: e?.message || '保存失败' }; }
  }
  UI.prototype.markUnsaved = function () { if (this.save.state !== 'saving') this.save.state = this.save.state === 'error' ? 'error' : 'unsaved'; };
  // 已保存 = 最近一次成功保存的就是当前状态（游戏版本与游戏时钟都一致）
  UI.prototype.isSaved = function () {
    const g = this.g(), s = this.save;
    if (!g || s.state !== 'saved' || !s.clock) return false;
    const c = g.clock;
    return s.rev === g.rev && s.clock.y === c.y && s.clock.m === c.m && s.clock.d === c.d && Math.abs(s.clock.minute - c.minute) < 1;
  };
  UI.prototype.saveSnap = function (g) { return { rev: g.rev, clock: Object.assign({}, g.clock) }; };
  UI.prototype.markSaved = function (g, at, snap) { this.save = Object.assign({ state: 'saved', at: at, msg: '' }, snap || this.saveSnap(g)); };
  UI.prototype.scheduleAutosave = function () {
    const self = this;
    if (!CM.Settings.get('autosave')) return;
    clearTimeout(this._autoT);
    const game = this.g();
    this._autoT = setTimeout(function () {
      if (!game || game !== self.g() || !CM.Settings.get('autosave') || self.isSaved()) return;
      if (game.jumping || game.pending || game.draft?.liveSnap || self.saving) self.scheduleAutosave();
      else self.doAutosave(false, true);
    }, 700);
  };
  // 自动保存；返回 Promise<{ok, error}>。force：返回菜单等场合，等待进行中的保存结束后再保存最新状态
  UI.prototype.doAutosave = function (force, background) {
    if (CM.isLoading && CM.isLoading()) return Promise.resolve({ ok: false, error: '正在载入游戏，请稍后保存' });
    const g = this.g(); if (!g) return Promise.resolve({ ok: true });
    this.lastAuto = performance.now();
    const self = this;
    // 旧存档升级但升级前备份未能建立：暂停自动保存，避免自动存档轮换覆盖原存档（手动保存为新存档不受影响）
    if (g.backupFailed) return Promise.resolve({ ok: false, error: '升级前备份未建立，已暂停自动保存（可手动保存为新存档）' });
    // 结算和拖动结束后再保存。排队的请求始终只属于发起时的这一局。
    const retry = function () {
      if (self.g() !== g) return { ok: false, error: '当前游戏已切换' };
      return self.isSaved() ? { ok: true } : self.doAutosave(true);
    };
    if (g.draft?.liveSnap || g.pending || g.jumping) {
      if (!force) return Promise.resolve({ ok: false, error: '正在结算' });
      return new Promise(resolve => setTimeout(resolve, 200)).then(retry);
    }
    if (this.saving && this._savingGame === g) return force ? this.saving.then(retry) : this.saving;
    this._savingGame = g;
    this.save.state = 'saving';
    const ver = this.saveSeq = (this.saveSeq || 0) + 1;
    const snap = this.saveSnap(g);
    const pending = writeSave(g, 'auto', { background: !!background && !force }).then(function (r) {
      if (self.saving === pending) { self.saving = null; self._savingGame = null; }
      if (self.g() !== g || self.saveSeq !== ver) return r;
      if (r.ok) self.markSaved(g, r.savedAt, snap);
      else { self.save = Object.assign({}, self.save, { state: 'error', at: Date.now(), msg: r.error }); self.toast('自动保存失败：' + r.error, 'bad'); }
      return r;
    });
    this.saving = pending;
    return pending;
  };
  UI.prototype.manualSave = function (slotId, label) {
    if (CM.isLoading && CM.isLoading()) return Promise.resolve({ ok: false, error: '正在载入游戏，请稍后保存' });
    const g = this.g(); if (!g) return Promise.resolve();
    if (g.pending || g.jumping) { this.toast('正在进行月度结算，请稍候再保存', 'info'); return Promise.resolve({ ok: false, error: '正在结算' }); }
    if (g.draft?.liveSnap) {
      const error = '请先结束当前拖动再保存';
      this.toast(error, 'info');
      return Promise.resolve({ ok: false, error });
    }
    const ver = this.saveSeq = (this.saveSeq || 0) + 1;
    const self = this, snap = this.saveSnap(g);
    const pending = writeSave(g, 'manual', { slotId: slotId, label: label || ('手动存档 ' + g.clock.y + '年' + g.clock.m + '月') }).then(function (r) {
      if (self.g() !== g) return r;
      if (r.ok) { if (self.saveSeq === ver) self.markSaved(g, r.savedAt, snap); self.toast('已保存到本地（' + (r.size / 1024).toFixed(0) + ' KB）', 'good'); }
      else { if (self.saveSeq === ver) self.save = Object.assign({}, self.save, { state: 'error', at: Date.now(), msg: r.error }); self.toast('保存失败：' + r.error, 'bad'); }
      self.rerenderPage();
      if (self.screenRefresh) self.screenRefresh();
      return r;
    });
    this._manualSaves.add(pending);
    return pending.finally(function () { self._manualSaves.delete(pending); });
  };

  // ======================== 跳月/跳年 与 失败 ========================
  UI.prototype.showJump = function () {
    const g = this.g(), j = g.jumping;
    this.jumpBar = h('i', { style: { width: '2%' } });
    const t = j.target;
    this.openScreen(h('div', { class: 'card' }, this.cardHead('calYear', 'b-teal', '时间推进中'), h('div', { class: 'note' }, g.clock.y + '年' + g.clock.m + '月 → ' + t[0] + '年' + t[1] + '月：逐日结算票款与运营费用，按月处理拨款、城市发展、区域开放与任务。'), h('div', { class: 'progress', style: { marginTop: '14px', height: '9px' } }, this.jumpBar)), null);
  };
  UI.prototype.updateJump = function (p) { if (this.jumpBar) this.jumpBar.style.width = Math.round(p * 100) + '%'; };
  // 推进完成报告：推进一个月给出简短消息（可展开完整报告）；推进一年直接显示报告。
  // 报告：期间时间轴（大事标记）· 城市与交通指标卡（前 → 后与变化）· 城市经济 · 财政收支（经营挑战）· 任务 · 期间大事
  UI.prototype.showJumpResult = function (r) {
    const g = this.g(), self = this, a = r.after;
    const months = (r.to[0] - r.from[0]) * 12 + (r.to[1] - r.from[1]);
    this.lastReport = r;
    if (months <= 1 && !r.failed) {
      this.closeScreen();
      const d = a.pop - r.before.pop;
      const opened = CM.SpecialTransit?.opening(g);
      this.toast((opened ? CFG.systems[opened].name + ' · 开放建设 · ' : '') + '已推进到 ' + r.to[0] + '年' + r.to[1] + '月：人口 ' + U.fmtPeople(a.pop) + '（' + (d >= 0 ? '+' : '−') + U.fmtPeople(Math.abs(d)) + '），地铁分担率 ' + U.fmtPct(a.share) + (g.econ.isFree() ? '' : '，资金 ' + U.fmtMoney(a.funds)), 'good', { label: '查看报告', fn: function () { self.showReport(r); } });
      this.rerenderPage();
      return;
    }
    this.showReport(r);
    this.rerenderPage();
  };
  // 推进报告（v3.4 重新设计，玩家反馈：要易读、美观）：先给结论——三项核心指标大字对比、几句要点；其余指标写成「原值 → 新值」的对照行，
  // 没变化的并成一行；财政用收入与支出两根条对比；任务按完成、未完成、新发布分组；大事按年份分组。颜色只用主题变量，深浅色自动适配
  UI.prototype.showReport = function (r) {
    const g = this.g(), self = this, b = r.before, a = r.after, free = g.econ.isFree(), pro = CM.Settings && CM.Settings.get('detail') === 'pro';
    const fromYm = U.ymIndex(r.from[0], r.from[1]), toYm = U.ymIndex(r.to[0], r.to[1]), months = Math.max(0, toYm - fromYm);
    const evs = g.events.filter(function (e, i) { const ym = U.ymIndex(e.y, e.m); return (ym > fromYm && ym <= toYm) || (ym === fromYm && i >= b.events); });
    const cat = function (e) {
      if (e.kind === 'econ') return ['econ', '经济', '#7c5cd6'];
      if (e.tag === '任务') return ['task', '城市发展', '#c27c0e'];
      if (/^新区域开放|^填海成陆/.test(e.title)) return ['city', '城市', '#1f9254'];
      if (e.tag === '建设' || e.tag === '经营') return ['build', e.tag, '#2f6fa8'];
      if (e.tag === '模拟') return ['sim', '模拟', '#8a7ad6'];
      return ['hist', '史实', '#c46a2a'];
    };
    const showDay = !months && Number.isFinite(r.from[2]) && Number.isFinite(r.to[2]);
    const date = a => a[0] + '年' + a[1] + '月' + (showDay ? a[2] + '日' : '');
    const span = !months ? (showDay ? Math.max(0, r.to[2] - r.from[2]) + ' 天' : '') : months % 12 === 0 ? (months / 12) + ' 年' : (months > 12 ? Math.floor(months / 12) + ' 年 ' + (months % 12) + ' 个月' : months + ' 个月');
    // 变化：数值、方向（好 / 坏 / 持平）
    const trend = function (x0, x1, betterUp, fmt) { const d = x1 - x0, flat = Math.abs(d) < Math.abs(x0) * 1e-4 + 1e-9 || (fmt && fmt(x0) === fmt(x1)); return { d: d, cls: flat ? 'is-flat' : ((d > 0) === betterUp ? 'is-good' : 'is-bad'), flat: flat }; };
    const pctTxt = function (x0, d) { return Math.abs(x0) > 1e-9 && Math.abs(d / x0) >= 0.001 ? '（' + (d >= 0 ? '+' : '−') + (Math.abs(d / x0) * 100).toFixed(1) + '%）' : ''; };
    const chip = function (t, txt) { return h('span', { class: 'jr-chg ' + t.cls }, t.flat ? '持平' : h('b', null, t.d > 0 ? '▲' : '▼'), t.flat ? null : txt); };
    const pp = function (x) { return (x * 100).toFixed(1) + ' 个百分点'; };
    const F = {
      pop: U.fmtPeople, riders: U.fmtPeople, share: function (x) { return U.fmtPct(x); }, cong: function (x) { return x.toFixed(2); },
      commute: function (x) { return U.fmtNum(x, 1) + ' 分钟'; }, sat: function (x) { return String(Math.round(x)); }, n: function (x) { return x + ' 个'; }, st: function (x) { return x + ' 座'; }
    };
    // ---- 核心指标 ----
    const kpi = function (icon, label, x0, x1, fmt, dfmt, extra) {
      const t = trend(x0, x1, true, fmt);
      return h('div', { class: 'jr-kpi ' + t.cls },
        h('div', { class: 'jk-k' }, ic(icon, 15), label),
        h('div', { class: 'jk-v num' }, fmt(x1)),
        h('div', { class: 'jk-f' }, chip(t, ' ' + (dfmt || fmt)(Math.abs(t.d)) + (extra ? pctTxt(x0, t.d) : '')), h('span', { class: 'jk-from' }, '原 ' + fmt(x0))));
    };
    const hero = h('div', { class: 'jr-hero' },
      kpi('people', '人口', b.pop, a.pop, F.pop, null, true),
      kpi('metro', '日均地铁客运', b.riders, a.riders, F.riders, null, true),
      kpi('train', '地铁分担率', b.share, a.share, F.share, pp));
    // ---- 要点 ----
    const status = { '任务完成': 'ok', '任务未完成': 'bad', '新任务': 'new', '任务撤销': 'withdrawn' };
    const tState = e => /^(城市发展 · |任务部分完成)/.test(e.title) ? 'ok' : status[e.title.split(/[:：]/, 1)[0]];
    const tName = function (e) { return e.title.replace(/^城市发展 · /, '').replace(/^(新任务|任务完成|任务部分完成|任务未完成|任务撤销)[:：]\s*/, ''); };
    const tMap = new Map(); for (const e of evs) if (e.tag === '任务' && tState(e)) { const k = tName(e), o = tMap.get(k); if (!o || tState(e) !== 'new') tMap.set(k, e); }
    const tEv = Array.from(tMap.values());
    const nOk = tEv.filter(function (e) { return tState(e) === 'ok'; }).length, nBad = tEv.filter(function (e) { return tState(e) === 'bad'; }).length, nNew = tEv.filter(e => tState(e) === 'new').length;
    const pills = [];
    const pill = function (cls, icon, txt) { pills.push(h('span', { class: 'jr-pill p-' + cls }, ic(icon, 14), h('span', null, txt))); };
    if (a.stations > b.stations) pill('acc', 'station', '新开 ' + (a.stations - b.stations) + ' 座车站');
    if (a.regions > b.regions) pill('good', 'map', '开放 ' + (a.regions - b.regions) + ' 个新区域');
    if (nOk) pill('good', 'check', '完成 ' + nOk + ' 项发展目标');
    if (nBad) pill('bad', 'close', nBad + ' 项挑战未完成');
    if (nNew) pill('acc', 'flag', '新发布 ' + nNew + ' 项任务');
    if (!free && Math.abs(a.funds - b.funds) > 1e-7) pill(a.funds >= b.funds ? 'good' : 'warn', 'coin', '资金' + (a.funds >= b.funds ? '增加 ' : '减少 ') + U.fmtMoney(Math.abs(a.funds - b.funds), undefined, r.money));
    // ---- 期间时间轴 ----
    const tl = h('div', { class: 'jr-tl' });
    const usedCats = new Map();
    for (let k = 0; k <= months; k++) {
      const ym = fromYm + k, y = Math.floor(ym / 12), m = ym % 12 + 1;
      const here = evs.filter(function (e) { return U.ymIndex(e.y, e.m) === ym; });
      const cats = Array.from(new Set(here.map(function (e) { const c = cat(e); usedCats.set(c[0], c); return c[0]; })));
      tl.appendChild(h('div', { class: 'jr-m' + (k === 0 ? ' first' : '') + (k === months ? ' last' : ''), 'data-tip': here.length ? y + '年' + m + '月：' + here.slice(0, 4).map(e => CM.I18n ? CM.I18n.text(e.title) : e.title).join('；') : null },
        h('i', { class: 'jr-dot' + (here.length ? ' on' : '') }, cats.slice(0, 3).map(function (c) { const e = here.find(function (x) { return cat(x)[0] === c; }); return h('b', { style: { background: cat(e)[2] } }); })),
        (k === 0 || k === months || (m === 1 && k >= 3 && months - k >= 3)) ? h('span', null, y + '.' + m) : null));
    }
    const legend = usedCats.size ? h('div', { class: 'jr-legend' }, Array.from(usedCats.values()).map(function (c) { return h('span', null, h('i', { style: { background: c[2] } }), c[1]); })) : null;
    const parts = [];
    const sec = function (icon, title, link, body, note) {
      return h('section', { class: 'jr-box' }, h('div', { class: 'jr-sec' }, ic(icon, 15), h('span', null, title), note ? h('em', null, note) : null,
        link ? h('button', { class: 'linkbtn', onclick: function () { self.closeScreen(); link(); } }, '查看', ic('chev', 13)) : null), body);
    };
    // ---- 城市与交通：对照行 ----
    const rowsDef = [
      ['briefcase', '就业岗位', b.jobs, a.jobs, F.pop, true],
      ['car', '拥堵指数', b.cong, a.cong, F.cong, false],
      ['timer', '平均通勤', b.commute, a.commute, F.commute, false],
      ['smile', '满意度', b.sat, a.sat, F.sat, true, function (x) { return x.toFixed(1); }],
      ['station', '车站', b.stations, a.stations, F.st, true],
      ['map', '已开放区域', b.regions, a.regions, F.n, true]
    ];
    if (pro && b.coverage != null) rowsDef.splice(4, 0, ['lyCover', '步行可达覆盖', b.coverage, a.coverage, F.share, true, pp]);
    const changed = [], flat = [];
    for (const d of rowsDef) { const t = trend(d[2], d[3], d[5], d[4]); (t.flat ? flat : changed).push([d, t]); }
    const rows = h('div', { class: 'jr-rows' }, changed.map(function (x) {
      const d = x[0], t = x[1];
      return h('div', { class: 'jr-row' }, h('span', { class: 'jr-rk' }, ic(d[0], 15), d[1]), h('span', { class: 'jr-rv num' }, h('i', null, d[4](d[2])), ic('arrowR', 12), h('b', null, d[4](d[3]))), chip(t, ' ' + (d[6] || d[4])(Math.abs(t.d))));
    }));
    const flatLine = flat.length ? h('div', { class: 'jr-flat' }, h('span', null, '持平'), flat.map(function (x) { return h('span', null, x[0][1] + ' ' + x[0][4](x[0][3])); })) : null;
    parts.push(sec('building', '城市与交通', function () { self.openStats(); }, h('div', null, changed.length ? rows : null, flatLine)));
    // ---- 财政（经营挑战）：期间实际发生的收支 ----
    if (r.finance) {
      const f = r.finance, money = function (v) { return U.fmtMoney(v, undefined, r.money); };
      const outs = [['ops', '运营', f.ops], ['contract', '合同', f.contractOut], ['build', '建设', f.build], ['debt', '偿债', f.debt]].filter(function (x) { return x[2] > 1e-7; });
      const outSum = outs.reduce(function (s, x) { return s + x[2]; }, 0), top = Math.max(f.income, outSum, 1);
      const bar = function (cls, label, total, segs) {
        return h('div', { class: 'jr-fbar' }, h('span', { class: 'jf-l' }, label), h('div', { class: 'jf-track' }, h('div', { class: 'jf-fill', style: { width: (total / top * 100).toFixed(1) + '%' } },
          segs.map(function (s) { return h('i', { class: 'jf-' + s[0], style: { flex: String(Math.max(s[2], 1e-6)) }, 'data-tip': s[1] + ' ' + money(s[2]) }); }))), h('b', { class: 'jf-v num ' + cls }, (cls === 'good' ? '+' : '−') + money(total)));
      };
      const ft = trend(b.funds, a.funds, true, money);
      const fbody = h('div', { class: 'jr-fin2' },
        h('div', { class: 'jr-fund' }, h('span', null, '一般资金'), h('span', { class: 'jr-rv num' }, h('i', null, money(b.funds)), ic('arrowR', 12), h('b', { class: a.funds < 0 ? 'bad' : null }, money(a.funds))), chip(ft, ' ' + money(Math.abs(ft.d)))),
        bar('good', '收入', f.income, [['inc', '财政收入', f.income]]),
        outSum > 1e-7 ? bar('warn', '支出', outSum, outs) : null,
        h('div', { class: 'jr-flegend' }, outs.map(function (x) { return h('span', null, h('i', { class: 'jf-' + x[0] }), x[1] + ' ' + money(x[2])); }),
          f.bond > 1e-7 ? h('span', null, h('i', { class: 'jf-bond' }), '债券募集 +' + money(f.bond)) : null,
          f.capexUse > 1e-7 ? h('span', { class: 'muted' }, '建设中由专项资金支付 ' + money(f.capexUse)) : null));
      parts.push(sec('coin', '财政收支', function () { self.openTop('money'); }, fbody));
    }
    // ---- 任务 ----
    if (tEv.length) {
      const order = { ok: 0, bad: 1, new: 2, withdrawn: 3 }, lab = { ok: '完成', bad: '未完成', new: '新任务', withdrawn: '已撤销' }, icn = { ok: 'check', bad: 'close', new: 'flag', withdrawn: 'info' };
      const list = tEv.slice(-10).sort(function (x, y) { return order[tState(x)] - order[tState(y)]; });
      parts.push(sec('flag', '城市发展', function () { self.openPage('tasks', 'history', { root: true }); }, h('div', { class: 'jr-tasks' }, list.map(function (e) {
        const s = tState(e);
        return h('div', { class: 'jr-task st-' + s }, h('span', { class: 'jt-i' }, ic(icn[s], 13)), h('span', { class: 'jt-t' }, tName(e)), h('em', null, lab[s]));
      })), [nOk ? nOk + ' 项完成' : null, nBad ? nBad + ' 项未完成' : null, nNew ? nNew + ' 项新发布' : null].filter(Boolean).map(function (x, i) { return h('span', null, (i ? ' · ' : ''), h('span', null, x)); })));
    }
    // ---- 城市经济 ----
    if (g.macro && CM.Macro && (pro || g.macro.rec.length > (b.macroRecs || 0))) {
      const mv = CM.Macro.view(g), recs = g.macro.rec.slice(b.macroRecs || 0);
      const box = h('div', { class: 'jr-econ' });
      if (recs.length) for (const rc of recs) box.appendChild(h('div', { class: 'je-row' }, h('b', null, rc.y + ' 年'), h('span', null, 'GDP ' + UI.fmtBig(rc.nom)), h('span', { class: rc.growth == null ? 'muted' : (rc.growth >= 0 ? 'good' : 'bad') }, '实际增长 ' + UI.pctS(rc.growth)), h('span', { class: 'muted' }, '价格 ' + UI.pctS(rc.infl))));
      else box.appendChild(h('div', { class: 'small muted' }, '期间没有年度结算（每年 1 月结算上一年）。本年预测：GDP 约 ' + UI.fmtBig(mv.fc.nom) + (mv.fc.growth != null ? '，实际增长约 ' + UI.pctS(mv.fc.growth) : '') + '。'));
      box.appendChild(h('div', { class: 'je-env' }, h('span', { class: 'env-chip ' + mv.env.cls }, ic('pulse', 13), '经济环境：' + mv.env.label), h('span', { class: 'env-chip ' + (mv.te.eff >= 1 ? 'good' : 'warn') }, ic('metro', 13), '交通对经济 ' + UI.pctS(mv.te.eff - 1)),
        !free && Math.abs(a.fiscF - b.fiscF) > 1e-6 ? h('span', { class: 'env-chip ' + (a.fiscF >= b.fiscF ? 'good' : 'warn') }, ic('bank', 13), '财力系数 ×' + b.fiscF.toFixed(2) + ' → ×' + a.fiscF.toFixed(2)) : null));
      parts.push(sec('trend', '城市经济', function () { self.openTop('econ'); }, box));
    }
    // ---- 期间大事（不含任务），按年份分组 ----
    const other = evs.filter(function (e) { return e.tag !== '任务' || !tState(e); });
    if (other.length) {
      // 最近的在前，按年份分组；超过 6 条时先收起，点「展开」看全部（最多 40 条）
      const list = other.slice(-40).reverse(), x = h('div', { class: 'jr-evs' + (list.length > 6 ? ' clip' : '') }); let yr = null;
      list.forEach(function (e, i) {
        if (e.y !== yr) { yr = e.y; x.appendChild(h('div', { class: 'jr-evy' + (i >= 6 ? ' more' : '') }, yr + ' 年')); }
        const c = cat(e);
        x.appendChild(h('div', { class: 'jr-ev' + (i >= 6 ? ' more' : '') }, h('span', { class: 'jr-ed' }, e.m + ' 月'), h('span', { class: 'jr-ec', style: { color: c[2], background: c[2] + '1a' } }, c[1]), h('span', { class: 'grow' }, e.title)));
      });
      const more = list.length > 6 ? h('button', { class: 'linkbtn jr-more', onclick: function () { x.classList.remove('clip'); more.remove(); } }, '展开全部 ' + list.length + ' 条', ic('chev', 13)) : null;
      parts.push(sec('tasks', '期间大事', null, h('div', null, x, more), other.length + ' 条'));
    }
    const failBox = r.failed ? this.callout('bad', 'error', h('div', null, h('b', null, '经营挑战失败'), (r.failed.reasons || []).map(function (x) { return h('div', null, '· ' + x); }))) : null;
    const card = h('div', { class: 'card jr' + (r.failed ? ' failed' : '') },
      h('div', { class: 'card-head' }, h('span', { class: 'badge ' + (r.failed ? 'b-red' : 'b-green') }, ic(r.failed ? 'error' : 'report')),
        h('div', { class: 'grow' }, h('h2', null, r.failed ? '推进中止' : '推进完成'),
          h('div', { class: 'jr-when' }, h('b', null, date(r.from)), ic('arrowR', 12), h('b', null, date(r.to)), span ? h('span', { class: 'jr-span' }, span) : null)),
        h('button', { class: 'iconbtn', 'data-tip': '关闭', 'data-key': 'Esc', onclick: function () { self.closeScreen(); } }, ic('close'))),
      h('div', { class: 'jr-scroll' }, failBox, hero, pills.length ? h('div', { class: 'jr-pills' }, pills) : null, h('div', { class: 'jr-tlw' }, tl, legend), parts),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: function () { self.closeScreen(); self.openStats(); } }, ic('chart'), '查看统计'), h('button', { class: 'btn primary', onclick: function () { self.closeScreen(); } }, '继续')));
    this.openScreen(card, function () { self.closeScreen(); });
  };
  UI.prototype.showSettlementError = function () {
    const g = this.g(), self = this;
    const close = function () {
      g.settlementError = g.settlementRetry = null;
      self.closeScreen();
    };
    this.openScreen(h('div', { class: 'card' }, this.cardHead('warn', 'b-teal', '当前进度已保留'),
      this.callout('info', 'info', '暂时无法推进日期。可以重试，也可以返回游戏并保存当前进度。'),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onclick: close }, '返回游戏'),
        h('button', { class: 'btn primary', onclick: function () { self.closeScreen(); g.retrySettlement(); } }, ic('redo'), '重试推进'))), close);
  };
  UI.prototype.showFailure = function (f) {
    const g = this.g(), self = this;
    const card = h('div', { class: 'card' }, this.cardHead('error', 'b-red', '经营挑战失败'),
      this.callout('bad', 'error', h('div', null, f.reasons.map(function (r) { return h('div', null, '· ' + r); }))),
      this.kv([['资金', U.fmtMoney(f.funds != null ? f.funds : g.econ.funds)], ['满意度', Math.round(g.econ.sat) + ''], ['连续负余额', g.econ.negMonths + ' 个月'], ['满意度过低', g.econ.lowSatMonths + ' 个月']]),
      h('div', { class: 'note', style: { marginTop: '8px' } }, '可以查看财政与指标详情了解恶化原因；读取之前的存档重新经营，或转为自由建造继续发展这座城市（城市经济照常模拟）。'),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onclick: function () { self.closeScreen(); self.openPage('finance', null, { root: true }); } }, ic('coin'), '财政详情'),
        h('button', { class: 'btn', onclick: function () { self.showSaveManager(true); } }, ic('folder'), '读取存档'),
        h('button', { class: 'btn', onclick: function () { self.backToMenu(); } }, ic('home'), '主菜单'),
        h('button', { class: 'btn primary', onclick: function () { g.econ.mode = 'free'; g.mode = 'free'; g.econ.failed = null; g.logEvent({ tag: '经营', title: '转为自由建造模式继续', desc: '' }); self.closeScreen(); self.toast('已转为自由建造模式', 'info'); self.markUnsaved(); } }, ic('sparkle'), '转为自由建造继续')));
    this.openScreen(card, function () { self.closeScreen(); });
  };
  // 半速、8 倍速与长时推进：inline 时直接显示在顶栏（下拉按钮隐藏），否则收进下拉菜单
  UI.prototype.setTimeInline = function (kind, inline) {
    const o = this.timeOptions[kind];
    if (o.inline === inline) return;
    o.inline = inline;
    if (!inline) this.toggleTimeOptions(kind, false);
    for (const b of o.items) {
      if (kind === 'speed') {
        b.removeAttribute(inline ? 'aria-checked' : 'aria-pressed');
        b.setAttribute(inline ? 'aria-pressed' : 'aria-checked', String(b.classList.contains('on')));
      }
      if (inline) { o.button.parentNode.insertBefore(b, b === this.tbtns.s4 ? this.tbtns.s1 : o.button); b.removeAttribute('role'); }
      else { o.menu.appendChild(b); b.setAttribute('role', kind === 'speed' ? 'menuitemradio' : 'menuitem'); }
    }
    o.button.classList.toggle('off', inline);
  };
  UI.prototype.unfoldMetrics = function () {
    if (!this.mFold) return;
    this.toggleMetricsMore(false);
    if (this.mMore.children.length) for (const k of METRIC_ORDER) { const el = this.pills[k].el; delete el.dataset.fold; this.mFold.parentNode.insertBefore(el, this.mFold); }
    this.mFold.classList.add('off');
  };

  UI.prototype.toggleMetricsMore = function (open) {
    const dd = this.mMore; if (!dd) return;
    const on = open == null ? dd.classList.contains('off') && dd.children.length > 0 : !!open;
    dd.classList.toggle('off', !on);
    this.mFold.classList.toggle('open', on); this.mFold.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (!on) return;
    this.closeTimeOptions();
    const r = this.mFold.getBoundingClientRect();
    dd.style.top = (r.bottom + 8) + 'px';
    dd.style.left = Math.max(8, Math.min(r.right - dd.offsetWidth, window.innerWidth - dd.offsetWidth - 8)) + 'px';
  };

  UI.prototype.closeTimeOptions = function () {
    if (this.timeOptions) for (const kind of Object.keys(this.timeOptions)) this.toggleTimeOptions(kind, false);
  };

  UI.prototype.toggleTimeOptions = function (kind, open, focus) {
    const o = this.timeOptions && this.timeOptions[kind]; if (!o || !o.menu) return;
    const on = open == null ? o.menu.classList.contains('off') : !!open;
    if (on && (o.inline || !this.g() || this.blocking())) return;
    if (!on && o.menu.classList.contains('off')) return;
    o.menu.classList.toggle('off', !on); o.menu.inert = !on; o.menu.setAttribute('aria-hidden', on ? 'false' : 'true');
    o.button.classList.toggle('open', on); o.button.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (!on) { if (focus) o.button.focus(); return; }
    for (const k of Object.keys(this.timeOptions)) if (k !== kind) this.toggleTimeOptions(k, false);
    this.toggleMetricsMore(false);
    if (this.tools) this.tools.keys.clear();
    const r = o.button.getBoundingClientRect(), z = CM.Settings.scale(), w = o.menu.offsetWidth * z, hh = o.menu.offsetHeight * z;
    o.menu.style.left = (U.clamp(r.right - w, 8, Math.max(8, window.innerWidth - w - 8)) / z) + 'px';
    o.menu.style.top = (U.clamp(r.bottom + 8, 8, Math.max(8, window.innerHeight - hh - 8)) / z) + 'px';
    (o.menu.querySelector('button.on') || o.menu.querySelector('button'))?.focus({preventScroll:true});
  };

})(window.CM);
