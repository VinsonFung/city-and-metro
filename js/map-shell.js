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
  const canPlace = t => t?.tool === 'station' ? t.stationMode !== 'link' : t?.tool === 'line' && !t.pointMode;
  function syncLayout(ui) {
    const m = ui.mapShell, small = compact(ui), open = !ui.top.classList.contains('hidden');
    const tool = ui.tools?.tool || 'select', work = open && tool !== 'select';
    const detail = open && !ui.right.classList.contains('closed');
    const v = view(ui), width = v.right - v.left, height = v.bottom - v.top;
    root.classList.toggle('map-compact', small);
    const bounds = [v.left, v.top, v.right, v.bottom, innerWidth, innerHeight].join('/');
    // 旋屏、窗口缩放或改用触屏时，上一视口的鼠标位置已不能代表当前落点。
    if (small && ui.tools?.cursor && !ui.tools.ptr && (m.bounds !== bounds || root.dataset.mapTool !== tool)) {
      const t = ui.tools;
      t.cursor = t.hover = t.hint = t.snapPt = t.portalHover = null;
      ui.setTooltip(null);
    }
    m.bounds = bounds;
    root.classList.toggle('map-working', work);
    root.classList.toggle('cm-map-detail', detail);
    root.classList.toggle('map-narrow', width < 360);
    root.classList.toggle('map-wrap', small && width < 456);
    root.classList.toggle('map-short', height < 454);
    root.classList.toggle('map-landscape', small && innerWidth > innerHeight);
    // 短横屏的草案栏与工具栏靠左，给右侧车站/线路详情留下完整滚动区域。
    root.classList.toggle('map-side-detail', small && detail && width >= 552 && height < 454 && innerWidth > innerHeight && ui.right.dataset.stage === '1');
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
      canPlace(ui.tools) && !ui._dvPick);
    m.aim.hidden = !aiming;
    if (!aiming) {
      m.buildName.hidden = true;
      m.aim.classList.remove('map-aim-direct');
    }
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
    m.nameBounds = { left: v.left, right: v.right, top, controls };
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
    if (!show && m.options) {
      ui.toolopts.querySelector('.tpl-picker.open')?.ddClose(false);
      ui.toolopts.scrollTop = 0;
    }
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
    const box = m.popup, title = tr('时间控制', 'Time');
    box.dataset.page = 'speed'; box.setAttribute('aria-label', title);
    const row = h('div', { class: 'map-popup-grid' });
    const item = (ico, title, act) => row.appendChild(button('map-item', ico, title, act));
    const close = button('map-close', 'close', tr('关闭', 'Close'), () => closePopup(ui, true));
    box.replaceChildren(h('div', { class: 'map-head' }, h('b', null, title), close), row);
    for (const id of [4, 1, 2, 3]) {
      const multiplier = CM.CFG.time.speeds[id - 1];
      const b = item(null, multiplier + '×', () => ui.setSpeed(id));
      b.classList.toggle('on', ui.g().speed === id);
      b.setAttribute('aria-pressed', String(ui.g().speed === id));
    }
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
      if (m.options && !ui.toolopts.contains(e.target) && !e.target.closest?.('.tpl-menu')) {
        options(ui, false);
        if (e.target === ui.R.cv) { e.preventDefault(); e.stopPropagation(); }
      }
    }, true);
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !(m.page || m.options) || ui.blocking() || ui.toolopts.querySelector('.tpl-picker.open')) return;
      e.preventDefault(); e.stopPropagation();
      if (m.page) closePopup(ui, true); else options(ui, false);
    }, true);
  }
  function installBuild(ui, m) {
    m.aim = h('div', { id: 'mapAim', 'aria-hidden': 'true', hidden: true }, h('i'));
    m.buildName = h('span', { id: 'mapBuildName', 'data-no-i18n': '1', hidden: true });
    ui.toolbar.after(m.aim, m.buildName);
    m.actions = h('div', { id: 'mapActions' });
    m.settings = button('map-settings', 'gear', tr('选项', 'Options'), () => options(ui, !m.options));
    m.settings.setAttribute('aria-expanded', 'false');
    const place = tool => {
      const t = ui.tools;
      if (m.aim.hidden || t.tool !== tool || !canPlace(t) || ui._dvPick || m.options || m.page ||
          t.ptr || t.drag || t.platDrag || t.multiTouch || ui.blocking()) return;
      // 定位飞行动画中提前确认时，先完成镜头定位，避免站点落在移动途中的准星下。
      if(ui.R.cam.fly?.screen&&(ui.R.hl?.facilityId||ui.R.cam.fly.tutorial)){
        const R=ui.R,c=R.cam,f=c.fly;
        c.zoom=c.tz=f.tzm;c.cx=f.tx;c.cy=f.ty;c.fly=null;
        R.computeTransform();
        const p=t.world(m.x,m.y,t.buildH());
        c.cx+=f.tx-p.x;c.cy+=f.ty-p.y;R.clampCam();R.computeTransform();
      }
      // 重复点到当前端点不结束绘线，保留独立的结束按钮。
      if (tool === 'line' && t.chain && t.pickTarget(m.x, m.y, false, false, t.world(m.x, m.y, t.buildH())).st === t.chain) return;
      t.onClick(m.x, m.y, false, false, false, true);
    };
    m.place = button('map-place', 'station', tr('在此建站', 'Place here'), () => place('station'));
    m.linePlace = button('map-line-place', null, tr('起线', 'Start'), () => place('line'));
    m.continuous = true;
    m.repeat = button('map-repeat', 'check', tr('连续', 'Repeat'), () => {
      m.continuous = !m.continuous;
      m.repeat.setAttribute('aria-pressed', String(m.continuous));
    });
    m.repeat.setAttribute('aria-pressed', 'true');
    m.caption = h('span', { class: 'map-caption' });
  }
  // 无悬停时以准星为准。直接按住地图时预览指下位置，拖图后回到准星。
  function updateBuildName(ui) {
    const m = ui.mapShell, t = ui.tools, el = m.buildName, p = t?.ptr;
    const touch = p && t.touches.has(p.id) && !p.extend && !p.handle && (!p.moved || t.platDrag?.c);
    const b = m.nameBounds;
    const direct = touch || (!m.aim.hidden && t?.cursor && !t.cursorOut);
    m.aim.classList.toggle('map-aim-direct', !!direct);
    if (!b || !canPlace(t) || (!touch && (m.aim.hidden || direct)) ||
        t.multiTouch || t.drag || p?.extend || p?.settling || m.options || m.page || ui._dvPick ||
        ui.top.classList.contains('hidden') || !ui.right.classList.contains('closed') || ui.blocking()) {
      if (!el.hidden) el.hidden = true;
      return;
    }
    const R = ui.R, g = ui.g(), cam = R.cam, platform = touch && t.platDrag?.c ? t.platDrag : null;
    const sx = touch ? p.x : m.x, sy = touch ? p.y : m.y;
    const w = platform ? platform.c : t.world(sx, sy, t.buildH());
    if (!w || !Number.isFinite(w.x + w.y)) { el.hidden = true; return; }
    // 静止时复用命中结果，避免每帧搜索路网、站点和设施。
    const key = [sx, sy, w.x, w.y, R.z, cam.yaw, cam.pitch, cam.view, cam.under, t.tool, t.buildType,
      t.chain, t.bends.length, t.newLineSys, t.lineChoice, !!platform, platform?.snapSt,
      CM.Grid?.snapOn() && CM.Settings.get('gridUnit'), g.draft ? 'd' + g.draft.ver : 'n' + g.netVersion,
      g.rev, g.city.terrainYear, g.clock.y, g.clock.m].join('|');
    if (m.nameKey !== key) {
      m.nameTarget = t.buildNameAt(sx, sy, w, platform);
      m.nameKey = key;
    }
    const hit = m.nameTarget;
    const label = hit.bad ? tr(CM.I18n?.text?.('此处不能建站') || '此处不能建站', 'Cannot build here') : hit.name;
    if (!touch && t.tool === 'line') {
      const same = !!t.chain && t.chain === hit.st;
      if (m.linePlace.disabled !== same) m.linePlace.disabled = same;
    }
    if (!label) { el.hidden = true; return; }
    if (el.textContent !== label) el.textContent = label;
    el.classList.toggle('bad', !!hit.bad);
    const pos = platform ? R.P(w.x, w.y, t.buildH()) : { x: sx, y: sy };
    const margin = Math.min(122, (b.right - b.left) / 2 - 8);
    const x = Math.max(b.left + margin, Math.min(b.right - margin, pos.x));
    const above = touch && (pos.y - 76 > b.top || pos.y + 90 > b.controls);
    const y = above ? pos.y - 76 : pos.y + (touch ? 42 : 26);
    const left = Math.round(x) + 'px', top = Math.round(Math.max(b.top + 2, Math.min(b.controls - 32, y))) + 'px';
    if (el.style.left !== left) el.style.left = left;
    if (el.style.top !== top) el.style.top = top;
    if (el.hidden) el.hidden = false;
  }
  const onDown = T.onDown;
  T.onDown = function (e) {
    onDown.apply(this, arguments);
    if (e.pointerType === 'touch' && this.ptr && this.ui.mapShell && canPlace(this)) updateBuildName(this.ui);
  };
  // 准星随地图移动。双城造价不同，按当前落点估价，变化时才改文字。
  function updatePlacementPrice(ui) {
    const m = ui.mapShell, t = ui.tools, g = ui.g();
    const w = !m.aim.hidden && CM.Juris?.on() ? t.world(m.x, m.y, t.buildH()) : null;
    const factor = w ? CM.Juris.costAt(g.city, w.x, w.y, g.clock.y) : 1;
    const price = t.estimateStation() * factor;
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
      if (!t.pointMode) {
        const label = t.chain ? tr('连接', 'Connect') : tr('起线', 'Start');
        m.linePlace.querySelector('.lb').textContent = label;
        m.linePlace.setAttribute('aria-label', label);
        m.linePlace.disabled = false;
        items.push(m.linePlace);
      }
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
      if (this.tools && this.toolopts && this.g()) {
        this._toKey = null;
        this.renderToolOpts();
      }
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
    if (!this.g()) return;
    if (!m.aim.hidden || !m.buildName.hidden || this.tools?.ptr) updateBuildName(this);
    if (!root.classList.contains('map-compact')) return;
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
  after('attachGame', function () { this.mapShell.nameKey = null; closePopup(this); options(this, false); refresh(this); });
  after('onToolChange', function () {
    closePopup(this); options(this, false);
    // 窄屏工具行切换会移动两侧入口。先同步命中位置，保留 options 安排的下一帧校正。
    if (compact(this)) syncLayout(this);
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
    refresh(this);
  });
  // 只响应一次明确的地图点选。面板完成布局后沿被遮挡方向平移，不改变镜头角度和缩放。
  function revealSelection(ui, x, y) {
    const sel = ui.selection, R = ui.R, c = R.cam;
    if (!sel || (sel.kind !== 'station' && sel.kind !== 'seg')) return;
    requestAnimationFrame(() => {
      const t = ui.tools, g = ui.g(), panel = ui.right;
      if (!g || g.jumping || g.pending || g.tutorial || ui.blocking() || ui.selection !== sel ||
          t.tool !== 'select' || t.ptr || t.pinch || t.drag || t.platDrag || t.multiTouch ||
          document.body.classList.contains('has-coach') || CM.Follow?.active() || CM.Quick?.busy() ||
          !root.classList.contains('map-compact') || panel.classList.contains('closed') || panel.dataset.stage !== '1' ||
          c.fly || c.tween || c.view !== c.t || c.tu !== c.under || Math.abs(c.tz-c.zoom) > .001) return;
      const station = sel.kind === 'station', net = g.draft?.net || g.net;
      const obj = station ? net.stations[sel.id] : net.segments[sel.id];
      if (!obj || obj.v || ui.stack[ui.stack.length - 1]?.kind !== (station ? 'station' : 'line')) return;
      const h = station ? R.stationH(obj) : R.segmentH(obj);
      const p = station ? R.P(obj.x, obj.y, h) : {x, y};
      const side = innerWidth > innerHeight, vp = view(ui);
      const edge = side ? panel.offsetLeft : panel.offsetTop;
      const start = side ? Math.max(vp.left, ui.dock.getBoundingClientRect().right) : ui.top.getBoundingClientRect().bottom;
      const pos = side ? p.x : p.y;
      if (edge - start < 64 || pos < edge - 14 || pos > (side ? vp.right : vp.bottom)) return;
      const dest = edge - 26;
      const a = R.unproject(p.x, p.y, h), b = R.unproject(side ? dest : p.x, side ? p.y : dest, h);
      const dx = a.x - b.x, dy = a.y - b.y;
      if (Number.isFinite(dx + dy)) R.flyTo(c.cx + dx, c.cy + dy, c.zoom, CM.Settings.reducedMotion() ? .001 : .22);
    });
  }
  const onClick = T.onClick;
  T.onClick = function (x, y, mod, multi) {
    const ui = this.ui, select = this.tool === 'select' && !mod && !multi && !ui._dvPick && !this.game()?.jumping;
    if (select && ui.mapAnalysisTap?.(x, y)) return;
    const previous = ui.selection;
    const result = onClick.apply(this, arguments);
    if (select && ui.selection && previous !== ui.selection && !ui.right.classList.contains('closed')) {
      // 详情已给出信息，清掉刚刚点选位置的悬浮提示，避免在手机上覆盖标题。
      ui.setTooltip(null);
      if (compact(ui)) revealSelection(ui, x, y);
    }
    return result;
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
