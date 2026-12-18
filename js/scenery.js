'use strict';
// WebGL 2 不可用时冻结地图和时钟，保留读档、导出和恢复机会。
(function (CM) {
  const R = CM.Renderer.prototype;
  function dismiss(r) {
    if (r.sceneDialog) { r.sceneDialog.close(); r.sceneDialog.remove(); r.sceneDialog = null; }
  }
  R.suspendScene = function (error, retry) {
    if (error) console.error('3D', error);
    this.scenePaused = true;
    if (this.game) this.game.setSpeed(0);
    if (this.sceneDialog) return;
    const ui = CM.ui, h = CM.U.h;
    ui.tools.cancelGesture();
    const dlg = this.sceneDialog = h('dialog', {class:'scene-error glass', 'aria-labelledby':'scene-title'});
    const again = () => { if (this.resumeScene() && retry) retry(); };
    const back = () => { dismiss(this); if (!CM.game) this.scenePaused = false; };
    const other = this.game
      ? h('button', { class:'btn', onclick:() => { back(); ui.showSaveManager(true,null,()=>{ ui.closeScreen(); if (this.scenePaused) this.suspendScene(); }); } }, '存档管理')
      : h('button', { class:'btn', onclick:back }, '返回');
    const flat = () => {
      dismiss(this);
      this.scenePaused = false;
      CM.Settings.set('mapView', '2d');
      if (retry) retry();
    };
    dlg.append(h('h2', {id:'scene-title'}, '三维地图暂时不可用'),
      h('p', null, this.game ? '游戏已暂停。可以重试或先备份存档。' : '3D 视角需要 WebGL 2。可以使用 2D 地图，或启用硬件加速后重试。'),
      h('div', {class:'modal-actions'}, other, h('button', {class:'btn',onclick:flat},'切换至 2D 俯视'), h('button', {class:'btn primary',onclick:again},'重试')));
    document.getElementById('app').appendChild(dlg);
    dlg.oncancel = e => { e.preventDefault(); if (!this.game) back(); };
    if (CM.I18n) CM.I18n.localize(dlg);
    dlg.showModal();
  };
  R.resumeScene = function () {
    const old = this.v3;
    this.v3 = null;
    if (old) { try { old.dispose(false); } catch (_) { old.cv.remove(); } }
    if (!this.use3D()) { this.suspendScene(); return false; }
    this.scenePaused = false;
    dismiss(this);
    this.cam.view = this.cam.t = CM.Settings.get('mapView') === '2d' ? 0 : 1;
    CM.ui.updateViewButton();
    this.computeTransform();
    this.warm(1000);
    return true;
  };
  R.closeSceneError = function () { dismiss(this); this.scenePaused = false; };
})(window.CM);
