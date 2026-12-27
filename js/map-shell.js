'use strict';
// 地图外框。保留原始按钮、快捷键和工具状态，让教程、触控和键鼠走同一条操作路径。
(function (CM) {
  if (!CM.UI || !CM.Tools || typeof document === 'undefined') return;
  const P = CM.UI.prototype, T = CM.Tools.prototype, root = document.documentElement;
  const h = CM.U.h, ic = CM.icon;
  const compact = ui => !!ui.compact?.() || innerWidth <= 860 || (innerHeight < 560 && innerWidth <= 1140);
  const tr = (cn, en) => CM.I18n?.get() === 'en' ? en : cn;
  const button = (name, icon, label, onclick) => h('button', {
    class: name, type: 'button', 'aria-label': label, onclick
  }, icon && ic(icon, 19), h('span', { class: 'lb' }, label));
  const after = (name, fn) => {
    const original = P[name];
    if (original) P[name] = function (...args) {
      const result = original.apply(this, args);
      if (this.mapShell) fn.apply(this, args);
      return result;
    };
  };
  function px(name, n) {
    const v = Math.round(n * 100) / 100 + 'px';
    if (root.style.getPropertyValue(name) !== v) root.style.setProperty(name, v);
  }
  const view = ui => ui.viewport?.() || { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  function syncLayout(ui) {
    const m = ui.mapShell, small = compact(ui), open = !ui.top.classList.contains('hidden');
    const tool = ui.tools?.tool || 'select', work = open && tool !== 'select';
    const detail = open && !ui.right.classList.contains('closed');
    const v = view(ui), width = v.right - v.left, height = v.bottom - v.top;
    root.classList.toggle('map-compact', small);
    m.bounds = [v.left, v.top, v.right, v.bottom, innerWidth, innerHeight].join('/');
    root.classList.toggle('map-working', work);
    root.classList.toggle('cm-map-detail', detail);
    root.classList.toggle('map-narrow', width < 360);
    root.classList.toggle('map-wrap', small && width < 456);
    root.classList.toggle('map-short', height < 454);
    root.classList.toggle('map-landscape', small && innerWidth > innerHeight);
    root.classList.toggle('map-draft', open && !ui.draftbar.classList.contains('hidden'));
    root.classList.toggle('map-options', work && m.options);
    root.classList.toggle('map-popover', !!m.page);
    if (root.dataset.mapTool !== tool) root.dataset.mapTool = tool;
    px('--map-x', v.left); px('--map-y', v.top);
    px('--map-r', innerWidth - v.right); px('--map-b', innerHeight - v.bottom);
    px('--map-w', width); px('--map-h', height);
    ui.dock.classList.toggle('hidden', !open || (small && (m.options || m.page || (detail && innerWidth <= innerHeight))));
    ui.brDock.classList.toggle('hidden', !open || (small && (m.options || m.page || detail)));
    const aiming = !!(small && work && !detail && !m.options && !m.page &&
      tool === 'station' && ui.tools.stationMode !== 'link' && !ui._dvPick);
    m.aim.hidden = !aiming;
    if (aiming) {
      // 使用地图可见区域，草案出现前后落点保持不动。
      m.x = v.left + width / 2;
      m.y = v.top + Math.max(68, (height - 72) / 2);
      m.aim.style.left = m.x + 'px'; m.aim.style.top = m.y + 'px';
    }
    if (!open) return;
    const top = ui.top.getBoundingClientRect().bottom;
    const nav = ui.toolbar.getBoundingClientRect().top;
    px('--map-nav', innerHeight - nav + 6);
    const controls = ui.bstack.offsetHeight ? Math.min(nav, ui.bstack.getBoundingClientRect().top) : nav;
    px('--map-ceiling', top + 6);
    px('--map-floor', innerHeight - controls + 6);
    px('--map-space', Math.max(0, controls - top - 12));
    if (!ui.measureLayout) {
      px('--mobile-hud-bottom', top + 6); px('--mobile-controls-top', controls);
      px('--mobile-panel-bottom', innerHeight - controls + 6);
    }
  }
  function refresh(ui) {
    const m = ui.mapShell;
    if (m.frame) return;
    m.frame = requestAnimationFrame(() => {
      m.frame = 0; syncLayout(ui); ui.queueLayout?.();
    });
  }
  function setDrawer(ui, step) {
    const m = ui.mapShell;
    m.step = Math.max(0, Math.min(2, step));
    ui.right.dataset.stage = m.step;
    m.grip.setAttribute('aria-expanded', String(m.step > 0));
    m.grip.setAttribute('aria-label', m.step === 2 ? tr('收起详情', 'Collapse details') : tr('展开详情', 'Expand details'));
    refresh(ui);
  }
  function installDrawer(ui, m) {
    m.grip = button('map-grip', null, tr('展开详情', 'Expand details'), () => {
      if (!m.swiped) setDrawer(ui, (m.step + 1) % 3);
      m.swiped = false;
    });
    ui.right.prepend(m.grip);
    const head = ui.right.querySelector('.p-head');
    for (const el of [m.grip, head]) {
      let drag;
      el.addEventListener('pointerdown', e => {
        if (!compact(ui) || !e.isPrimary || e.button !== 0) return;
        if (el === head && e.target.closest('button, input, select, .editable')) return;
        drag = { id: e.pointerId, y: e.clientY }; m.swiped = false;
        el.setPointerCapture(e.pointerId);
      });
      el.addEventListener('pointerup', e => {
        if (drag?.id !== e.pointerId) return;
        const d = drag.y - e.clientY; drag = null;
        if (Math.abs(d) >= 20) { m.swiped = true; setDrawer(ui, m.step + Math.sign(d)); }
      });
      el.addEventListener('lostpointercapture', () => { drag = null; });
    }
    ui.right.addEventListener('focusin', e => {
      if (compact(ui) && e.target.matches('input:not([type=range]), textarea, select')) setDrawer(ui, 2);
    });
    setDrawer(ui, 1);
  }
  function options(ui, show) {
    const m = ui.mapShell;
    if (!show && m.options) ui.toolopts.scrollTop = 0;
    m.options = show;
    m.settings.setAttribute('aria-expanded', String(show));
    ui.toolopts.classList.toggle('map-open', show);
    if (show) { if (ui.stack.length) ui.closePanel(true); ui.toggleLayerPanel(false); }
    refresh(ui);
  }
  function closePopup(ui, returnFocus = false) {
    const m = ui.mapShell;
    if (!m?.page) return;
    m.page = ''; m.popup.hidden = true; m.speed.setAttribute('aria-expanded', 'false');
    if (returnFocus) m.speed.focus({ preventScroll: true });
    refresh(ui);
  }
  function toggleSpeed(ui) {
    const m = ui.mapShell;
    if (m.page) return closePopup(ui);
    ui.toggleLayerPanel(false); ui.closeTimeOptions(); ui.toggleMetricsMore(false);
    if (ui.stack.length) ui.closePanel(true);
    options(ui, false);
    m.page = 'speed'; m.speed.setAttribute('aria-expanded', 'true');
    const box = m.popup, t = ui.tbtns, title = tr('时间控制', 'Time');
    box.dataset.page = 'speed'; box.setAttribute('aria-label', title);
    const row = h('div', { class: 'map-popup-grid' });
    const item = (ico, title, act) => row.appendChild(button('map-item', ico, title, act));
    const close = button('map-close', 'close', tr('关闭', 'Close'), () => closePopup(ui, true));
    box.replaceChildren(h('div', { class: 'map-head' }, h('b', null, title), close), row);
    for (const [i, multiplier] of CM.CFG.time.speeds.entries()) {
      const b = item(null, multiplier + '×', () => ui.setSpeed(i + 1));
      b.classList.toggle('on', ui.g().speed === i + 1);
    }
    item('hourglass', tr('高峰慢放', 'Peak slow'), () => t.peak.click()).classList.toggle('on', !!CM.Settings.get('peakSlow'));
    for (const [n, text] of [[1, tr('推进 1 月', '+1 mo')], [3, tr('推进 3 月', '+3 mo')], [12, tr('推进 1 年', '+1 yr')]]) {
      item('calMonth', text, () => ui.jump(n));
    }
    row.addEventListener('click', e => { if (e.target.closest('button')) closePopup(ui); }, true);
    box.hidden = false; box.scrollTop = 0; refresh(ui);
  }
  function installNav(ui, m) {
    const t = ui.tbtns;
    // 焦点留在按钮上时，由浏览器处理键盘确认，避免同时触发暂停或确认建设。
    for (const area of [ui.toolbar, ui.dock, ui.top, ui.bstack, ui.layerPanel, ui.brDock, ui.legendCard]) {
      area.addEventListener('keydown', e => {
        if (e.target.tagName !== 'BUTTON' || e.altKey || e.ctrlKey || e.metaKey) return;
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches(':focus-visible')) {
          if (e.repeat) e.preventDefault();
          e.stopPropagation();
        }
      });
    }
    m.speed = button('map-speed', null, '1×', () => toggleSpeed(ui));
    m.speed.setAttribute('aria-label', tr('时间控制', 'Time controls'));
    m.popup = h('section', { id: 'mapPopup', class: 'glass', role: 'dialog', hidden: true });
    m.speed.setAttribute('aria-expanded', 'false'); m.speed.setAttribute('aria-controls', 'mapPopup');
    m.speed.setAttribute('aria-haspopup', 'dialog');
    ui.top.querySelector('.speed').appendChild(m.speed);
    t.select.addEventListener('click', () => {
      if (ui.stack.length) ui.closePanel(true);
      if (ui.tools.tool === 'select') ui.select(null);
    }, true);
    document.getElementById('app').appendChild(m.popup);
    for (const id of ['station', 'line', 'edit', 'demolish']) t[id].addEventListener('click', e => {
      if (ui.stack.length && !ui.topIs(['multi'])) ui.closePanel(true);
      if (ui.tools.tool === id) { e.stopImmediatePropagation(); ui.tools.setTool('select'); }
    }, true);
    ui.layerBtn.addEventListener('click', () => {
      if (ui.stack.length) ui.closePanel(true);
      options(ui, false);
    }, true);
    window.addEventListener('pointerdown', e => {
      if (m.page && !m.popup.contains(e.target) && !m.speed.contains(e.target)) {
        closePopup(ui);
        if (e.target === ui.R.cv) { e.preventDefault(); e.stopPropagation(); }
      }
      if (m.options && !ui.toolopts.contains(e.target)) {
        options(ui, false);
        if (e.target === ui.R.cv) { e.preventDefault(); e.stopPropagation(); }
      }
    }, true);
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !(m.page || m.options) || ui.blocking()) return;
      e.preventDefault(); e.stopPropagation();
      if (m.page) closePopup(ui, true); else options(ui, false);
    }, true);
  }
  function installBuild(ui, m) {
    m.aim = h('div', { id: 'mapAim', 'aria-hidden': 'true', hidden: true }, h('i'));
    ui.toolbar.after(m.aim);
    m.actions = h('div', { id: 'mapActions' });
    m.settings = button('map-settings', 'gear', tr('选项', 'Options'), () => options(ui, !m.options));
    m.settings.setAttribute('aria-expanded', 'false');
    m.place = button('map-place', 'station', tr('在此建站', 'Place here'), () => {
      const t = ui.tools;
      if (m.aim.hidden || t.tool !== 'station' || t.ptr || t.drag || t.platDrag || ui.blocking()) return;
      t.onClick(m.x, m.y, false, false, false, true);
    });
    m.continuous = true;
    m.repeat = button('map-repeat', 'check', tr('连续', 'Repeat'), () => {
      m.continuous = !m.continuous;
      m.repeat.setAttribute('aria-pressed', String(m.continuous));
    });
    m.repeat.setAttribute('aria-pressed', 'true');
    m.caption = h('span', { class: 'map-caption' });
  }
  // 准星随地图移动。双城造价不同，按当前落点估价，变化时才改文字。
  function updatePlacementPrice(ui) {
    const m = ui.mapShell, t = ui.tools, g = ui.g();
    const w = !m.aim.hidden && CM.Juris?.on() ? t.world(m.x, m.y, t.buildH()) : null;
    const factor = w ? CM.Juris.costAt(g.city, w.x, w.y, g.clock.y) : 1;
    const price = CM.Metro.stationCost(t.buildType, t.stationSize, g.clock.y, t.platLen, t.platForm) * factor;
    if (m.placePrice !== price) {
      m.placePrice = price;
      m.priceLabel.textContent = '≈ ' + CM.U.fmtMoney(price);
    }
  }
  function updateTool(ui) {
    const m = ui.mapShell, t = ui.tools, el = ui.toolopts;
    if (!t || el.classList.contains('hidden') || !ui.g() || el.contains(m.actions)) return;
    const station = t.tool === 'station' && t.stationMode !== 'link';
    const line = t.tool === 'line';
    const items = [m.settings];
    if (station) {
      m.place.querySelector('.lb').textContent = tr('在此建站', 'Place here');
      m.priceLabel = m.place.querySelector('small') || m.place.appendChild(h('small'));
      m.placePrice = null;
      updatePlacementPrice(ui);
      items.push(m.repeat, m.place);
    }
    if (line) {
      const bend = el.querySelector('[data-point="bend"]'), undo = el.querySelector('[data-bend-undo]');
      const finish = el.querySelector('[data-act="build.finish"]');
      if (bend) items.push(bend);
      if (undo) items.push(undo);
      if (finish) items.push(finish);
    }
    const labels = {
      station: t.linkFrom ? tr('点另一座车站', 'Pick next stop') : tr('选择通道起点', 'Pick first stop'),
      line: tr('点空地或车站起线', 'Choose a starting point'),
      edit: tr('修改 · 点选或拖动', 'Edit · tap or drag'),
      measure: tr('测距 · 依次选点', 'Measure · tap points'),
      demolish: tr('拆除 · 点选加入草案', 'Remove · tap to draft')
    };
    const multi = el.querySelector('.toy-touch-multi');
    if (multi) items.push(multi);
    if (!station && !(line && t.chain)) {
      m.caption.textContent = labels[t.tool] || ''; items.push(m.caption);
    }
    m.actions.replaceChildren(...items); el.prepend(m.actions);
    refresh(ui);
  }
  const build = P.buildChrome;
  P.buildChrome = function () {
    build.apply(this, arguments);
    const m = this.mapShell = { step: 1, options: false };
    root.classList.add('map-shell');
    installNav(this, m); installDrawer(this, m); installBuild(this, m);
    // 顶层按钮在读入玩家语言设置前已创建。切换语言时同步可见名称与读屏标签。
    const localizeButtons = () => {
      for (const [el, cn, en] of [[m.settings, '选项', 'Options'],
        [m.repeat, '连续', 'Repeat'], [m.place, '在此建站', 'Place here']]) {
        const label = tr(cn, en);
        el.querySelector('.lb').textContent = label;
        el.setAttribute('aria-label', label);
      }
      m.speed.setAttribute('aria-label', tr('时间控制', 'Time controls'));
      closePopup(this);
    };
    localizeButtons();
    CM.I18n?.on?.(localizeButtons);
    const layout = () => refresh(this);
    if (window.ResizeObserver) {
      m.observer = new ResizeObserver(layout);
      if (this.viewportProbe) m.observer.observe(this.viewportProbe, {box:'border-box'});
      for (const el of [this.top, this.toolbar, this.draftbar, this.bstack]) m.observer.observe(el);
    }
    window.visualViewport?.addEventListener('resize', layout);
    window.visualViewport?.addEventListener('scroll', layout);
    syncLayout(this);
  };
  // 仅在教学指向 3× 时换成快捷键，其他步骤仍可正常使用所有倍速。
  after('tick', function () {
    const m = this.mapShell;
    if (!this.g() || !root.classList.contains('map-compact')) return;
    if (!m.aim.hidden && m.priceLabel && this.tools?.tool === 'station' && CM.Juris?.on()) updatePlacementPrice(this);
    const d = this.g().clock;
    const s = d.y + '/' + d.m + '/' + d.d;
    if (m.date !== s) { m.date = s; this.pills.date.el.dataset.briefDate = s; }
  });
  after('showHUD', function (on) {
    if (!on) { closePopup(this); options(this, false); }
    syncLayout(this); refresh(this);
  });
  // 部分手机旋屏后才更新刘海与手势区，重新测量时也校对实际边距。
  after('measureLayout', function () {
    const v = this._tipViewport || view(this);
    if (this.mapShell.bounds !== [v.left, v.top, v.right, v.bottom, innerWidth, innerHeight].join('/')) syncLayout(this);
  });
  after('layoutHud', function () { syncLayout(this); refresh(this); });
  after('renderPage', function (anim) {
    closePopup(this); options(this, false);
    if (anim) setDrawer(this, this.topIs(['station','line','road','facility','zone']) ? 1 : 2);
    refresh(this);
  });
  after('closePanel', function () { refresh(this); });
  after('openScreen', function () { closePopup(this); });
  after('attachGame', function () { closePopup(this); options(this, false); refresh(this); });
  after('onToolChange', function () {
    closePopup(this); options(this, false);
    refresh(this);
  });
  after('renderToolOpts', function () { updateTool(this); });
  after('renderToolbar', function () {
    const sp = this.g()?.speed || this.prevSpeed || 1;
    const label = CM.CFG.time.speeds[sp - 1] + '×';
    const el = this.mapShell.speed.querySelector('.lb');
    if (el.textContent !== label) el.textContent = label;
  });
  after('renderDraftbar', function () {
    const m = this.mapShell, main = this.draftbar.firstElementChild;
    if (m.bar === main && m.key === this._dbKey) return;
    m.bar = main; m.key = this._dbKey;
    for (const b of this.draftbar.querySelectorAll('button[data-tip]:not([aria-label])')) {
      b.setAttribute('aria-label', b.dataset.tip);
    }
    refresh(this);
  });
  const onClick = T.onClick;
  T.onClick = function (x, y, mod, multi) {
    const ui = this.ui;
    if (this.tool === 'select' && !mod && !multi && !ui._dvPick && !this.game()?.jumping && ui.mapAnalysisTap?.(x, y)) return;
    return onClick.apply(this, arguments);
  };
  // 单次建站只在确实新建车站后退出，选中已有站或无效选址不会切换工具。
  for (const key of ['onClick', 'platFinish']) {
    const action = T[key];
    T[key] = function () {
      const m = this.ui.mapShell;
      if (!m || m.continuous || this.tool !== 'station' || this.stationMode === 'link') return action.apply(this, arguments);
      const before = this.game()?.draft?.ver;
      const result = action.apply(this, arguments);
      if (this.game()?.draft && this.game().draft.ver !== before) this.setTool('select');
      return result;
    };
  }
})(window.CM);
