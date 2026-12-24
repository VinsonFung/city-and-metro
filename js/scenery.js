'use strict';
// WebGL 故障时继续使用平面地图，保留本机视角偏好和当前游戏进度。
(function (CM) {
  const R = CM.Renderer.prototype;
  R.fallback2D = function (announce) {
    const c = this.cam;
    c.view = c.t = 0;
    c.anchor = null;
    this._ssFrame = -1;
    this.computeTransform();
    this.warm(1200);
    if (!this.game || !CM.ui) return;
    CM.ui.tools.cancelGesture();
    CM.ui.updateViewButton();
    if (announce) CM.ui.toast(this.lostCanvas
      ? '已临时切换至 2D，显卡恢复后会自动返回 3D。'
      : '3D 视角暂时不可用，已切换至 2D。', 'warn');
  };
  R.fail3D = function (error, keepCanvas = false) {
    if (error) console.warn('三维绘制失败', error);
    const old = this.v3;
    this.v3 = null;
    if (old) {
      old.show(false);
      try { old.dispose(keepCanvas); }
      catch (e) { if (!keepCanvas) old.cv.remove(); }
    }
    this.fallback2D(this.cam.view === 1 && CM.Settings.get('mapView') === '3d');
  };

  // 平面地图也无法继续绘制时才暂停，并保留导出和重试入口。
  R.closeSceneError = function () {
    if (this.sceneDialog) {
      this.sceneDialog.close();
      this.sceneDialog.remove();
      this.sceneDialog = null;
    }
    this.scenePaused = false;
  };
  R.suspendScene = function (error) {
    if (error) console.error('地图绘制失败', error);
    this.scenePaused = true;
    if (this.game) this.game.setSpeed(0);
    if (this.sceneDialog) return;
    const ui = CM.ui, h = CM.U.h;
    ui.tools.cancelGesture();
    const dlg = this.sceneDialog = h('dialog', {class:'scene-error glass', 'aria-labelledby':'scene-title'});
    const backup = () => {
      dlg.close(); dlg.remove(); this.sceneDialog = null;
      ui.showSaveManager(true, null, () => { ui.closeScreen(); if (this.scenePaused) this.suspendScene(); });
    };
    const retry = () => {
      this.closeSceneError();
      this.clearImages();
      this.warm(1000);
    };
    dlg.append(h('h2', {id:'scene-title'}, '地图暂时无法显示'),
      h('p', null, '游戏已暂停。可以重试或先备份存档。'),
      h('div', {class:'modal-actions'}, h('button', {class:'btn',onclick:backup}, '存档管理'),
        h('button', {class:'btn primary',onclick:retry}, '重试')));
    document.getElementById('app').appendChild(dlg);
    dlg.oncancel = e => e.preventDefault();
    CM.I18n?.localize(dlg);
    dlg.showModal();
  };
})(window.CM);
