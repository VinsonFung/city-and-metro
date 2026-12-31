'use strict';
// 转场（v2.4 玩家反馈：主菜单、选择地图与城市之间不要瞬间硬切）——
// · 进入城市：载入层从画面中心像光圈一样打开（径向遮罩），镜头同时从高处、略偏的机位缓缓落到开局机位，
//   顶栏、左下控制组、底部工具栏与右下入口随后依次滑入；
// · 离开城市：界面依次退场、镜头抬升拉远，再淡入主菜单（主菜单整体滑入，不逐个弹出）；
// 减少动态效果时直接切换
(function (CM) {
  const T = CM.Trans = {};
  const reduced = function () { return !!(CM.Settings && CM.Settings.reducedMotion()); };
  T.reduced = reduced;
  T.easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };
  T.easeInOut = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

  // 界面依次入场 / 退场（CSS：body.hud-enter / body.hud-exit）
  let hudTimer = 0;
  T.hudEnter = function (delay) {
    const b = document.body;
    b.classList.remove('hud-exit');
    if (reduced()) return;
    b.style.setProperty('--hud-d', (delay || 0) + 'ms');
    b.classList.remove('hud-enter'); void b.offsetWidth; b.classList.add('hud-enter');
    clearTimeout(hudTimer); hudTimer = setTimeout(function () { b.classList.remove('hud-enter'); }, 1300 + (delay || 0));
  };
  T.hudExit = function () {
    clearTimeout(hudTimer);
    document.body.classList.remove('hud-enter');
    document.body.classList.add('hud-exit');
  };

  // 镜头着陆：以当前（开局）机位为终点，从更高、更远且略偏转的机位缓缓落下，玩家操作时原地停止
  T.land = function (R, dur) {
    if (reduced()) return;
    const c = R.cam, to = { cx: c.cx, cy: c.cy, zoom: c.zoom, yaw: c.yaw, pitch: c.pitch };
    R.camTween({ cx: c.cx + 2.5, cy: c.cy + 4, zoom: c.zoom / 1.45, yaw: c.view ? c.yaw - 0.36 : c.yaw, pitch: c.view ? Math.min(78, c.pitch + 20) : c.pitch }, to, dur || 1.9, T.easeOut);
  };
  // 镜头抬升：离开城市时拉远、转开
  T.rise = function (R, dur) {
    if (reduced()) return;
    const c = R.cam;
    R.camTween({}, { zoom: c.zoom / 1.35, yaw: c.view ? c.yaw + 0.25 : c.yaw, pitch: c.view ? Math.min(80, c.pitch + 14) : c.pitch }, dur || 0.7, T.easeInOut);
  };

  // 光圈揭开：界面层（载入卡片与城市画面背景）从画面中心向外打开，结束后关闭界面层。
  // 期间换上了别的界面（如开局简报、教程简报）时停止，遮罩随之清除
  T.cancelIris = function (ui) {
    if (!ui._cityIris) return;
    ui._cityIris = null;
    const sc = ui.screen;
    sc.classList.remove('irising');
    sc.style.maskImage = sc.style.webkitMaskImage = '';
  };
  // 正常结束和中途打断共用同一收尾。撤去光圈时让界面层立即隐藏，
  // 避免载入卡片恢复可见后再跟着 #screen 淡出。
  function closeCityScreen(ui) {
    const sc = ui.screen, transition = sc.style.transition;
    sc.style.transition = 'none';
    try {
      ui.closeScreen();
      void sc.offsetWidth;   // 先应用隐藏状态，再恢复后续界面的淡入
    } finally {
      sc.style.transition = transition;
    }
  }
  T.iris = function (ui, after) {
    const sc = ui.screen;
    if (reduced() || sc.classList.contains('hidden')) { closeCityScreen(ui); if (after) after(); return; }
    const token = ui._cityIris = {};
    ui.screenEsc = null;
    sc.classList.add('irising');
    const t0 = performance.now(), D = 950;
    const step = function (now) {
      if (ui._cityIris !== token) return;
      const live = sc.classList.contains('irising'), k = Math.max(0, Math.min(1, (now - t0) / D)), r = -14 + T.easeInOut(k) * 128;
      if (live && k < 1) {
        const m = 'radial-gradient(circle at 50% 54%, transparent ' + r.toFixed(1) + '%, #000 ' + (r + 14).toFixed(1) + '%)';
        sc.style.maskImage = m; sc.style.webkitMaskImage = m;
        requestAnimationFrame(step); return;
      }
      if (live) closeCityScreen(ui);
      else T.cancelIris(ui);
      if (after) after();
    };
    requestAnimationFrame(step);
  };

  // 进场时第一下拖动、滚轮或双指手势直接交给地图。退场只跳过表现，保存已在调用前完成。
  let active = null;
  function interrupt(event) {
    const run = active;
    if (!run) return;
    if (event.type === 'keydown' && (event.repeat || event.isComposing || ['Shift','Alt','Control','Meta'].includes(event.key))) return;
    const consume = !run.entering || (event.type === 'keydown' && (event.key === 'Escape' || event.key === ' ' || event.key === 'Enter'));
    if (consume) {
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
    }
    run.end(true);
  }
  const events = ['pointerdown', 'touchstart', 'wheel', 'click', 'keydown'];

  function transition(ui, entering, finish) {
    if (active) {
      if (!active.entering || entering) return;
      active.end(true);
    }
    const g = ui.g(), R = ui.R;
    if (!g || g.tutorial || reduced() || !R?.camTween) {
      if (entering) closeCityScreen(ui);
      finish?.();
      return;
    }
    const app = document.getElementById('app'), inert = app.inert;
    CM.tools?.cancelGesture?.();
    CM.tools?.keys?.clear();
    if (entering) {
      T.land(R, 1.9);
      R.computeTransform();
      T.hudEnter(360);
      T.iris(ui);
    } else {
      closeCityScreen(ui);
      T.hudExit();
      T.rise(R, .64);
      app.inert = true;
    }
    const move = R.cam.tween, iris = entering && ui._cityIris;
    move.start = performance.now();
    ui._cityTransition = entering ? 'enter' : 'exit';
    const run = active = { entering, end };
    for (const type of events) window.addEventListener(type, interrupt, { capture:true, passive:false });
    function end(skip) {
      if (active !== run) return;
      active = null;
      for (const type of events) window.removeEventListener(type, interrupt, true);
      ui._cityTransition = null;
      if (!entering) app.inert = inert;
      clearTimeout(hudTimer);
      document.body.classList.remove('hud-exit', 'hud-enter');
      if (R.cam.tween === move) {
        if (skip || ui.g() !== g) R.cam.tween = null;
        else R.updateCamera(0);
      }
      if (ui.g() !== g) return;
      if (iris && ui._cityIris === iris) closeCityScreen(ui);
      finish?.();
      if (!entering && skip && ui.screen.matches('.start.calm')) ui.screen.classList.add('city-skip');
    }
    function step() {
      if (active !== run) return;
      if (ui.g() !== g || (R.cam.tween !== move && move.t < 1)) { end(true); return; }
      if (performance.now() - move.start >= 1000 * move.dur) { end(false); return; }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  T.enterCity = (ui, finish) => transition(ui, true, finish);
  T.exitCity = (ui, g, finish) => transition(ui, false, finish);
})(window.CM);
