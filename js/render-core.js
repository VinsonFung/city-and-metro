'use strict';
// 城市画面共用的尺寸策略、生成预算和绘制统计。模拟与鼠标坐标始终使用原来的单位。
(function (CM) {

  class RenderCore {
    constructor() {
      this.intervals = [];
      this.resetMeter();
    }

    // WebView2 在 200% 缩放时可能报告 1.99999996。先对物理像素取整，
    // 再交给 Three.js，避免其向下取整使画布少一行或一列。
    resize(view, R, tier, flat) {
      const w = R.w, h = R.h;
      const ratio = Math.min(R.renderRatio(w,h,tier), view.maxSide / Math.max(w,h));
      const width = Math.max(1, Math.round(w * ratio));
      const height = Math.max(1, Math.round(h * ratio));
      if (view.cw === w && view.ch === h && view.cv.width === width && view.cv.height === height) return;
      view.cw = w;
      view.ch = h;
      view.pr = ratio;
      // 一次更新视口和缓冲区，保留点精灵依赖的像素倍率。微量偏移只抵消浮点除乘误差。
      view.r.setDrawingBufferSize((width + 1e-7) / ratio, (height + 1e-7) / ratio, ratio);
      view.cv.style.width = w + 'px';
      view.cv.style.height = h + 'px';
    }

    beginFrame(start, moving, warming) {
      const perf = CM.CFG.perf;
      this.spentMs = 0;
      this.limitMs = moving ? perf.movingBudgetMs : warming ? perf.warmBudgetMs : perf.sharpBudgetMs;
      // 加载过渡期间可多做一些。正常绘制时还需扣除本帧已执行的模拟与绘制。
      this.deadline = warming && !moving ? Infinity : start + 14;
    }

    allowance(cap, floor) {
      const left = Math.min(this.limitMs - this.spentMs, this.deadline - performance.now());
      return Math.min(cap, Math.max(floor, left));
    }

    charge(start) {
      this.spentMs += performance.now() - start;
    }

    resetMeter() {
      this.intervals.length = 0;
      this.start = this.previous = null;
      this.work = 0;
      this.phase = '';
    }

    // 只从实际重绘的帧采样。主线程时间含本帧模拟、UI 和绘制提交，非 GPU 时间。
    record(R, t, phase) {
      const stats = R.stats;
      const view = R.v3;
      const gl = view && view.shown && view.usable() ? view.r.getContext() : null;
      const width = gl ? gl.drawingBufferWidth : R.cv.width;
      const height = gl ? gl.drawingBufferHeight : R.cv.height;
      if (this.phase !== phase || stats.width !== width || stats.height !== height) {
        this.resetMeter();
        this.phase = phase;
        stats.width = width;
        stats.height = height;
        stats.fps = stats.p95Ms = stats.mainMs = 0;
      }
      stats.phase = phase;
      const gpu = gl && view.gpu?.ready && view.gpu.frames ? view.gpu : null;
      stats.backend = !gl ? '' : gpu ? 'WebGPU + WebGL 2' : 'WebGL 2';
      stats.drawCalls = gl ? view.r.info.render.calls + (gpu?.calls || 0) : 0;
      stats.triangles = gl ? view.r.info.render.triangles + (gpu?.triangles || 0) : 0;
      stats.groundPasses = gl && R.is3D() ? view.stats.groundPasses : 0;
      stats.groundCalls = gl && R.is3D() ? view.stats.groundCalls : 0;
      stats.buildMs = this.spentMs;
      if (this.previous === null) {
        this.start = this.previous = t;
        return true;
      }
      this.intervals.push(t - this.previous);
      this.previous = t;
      this.work += R.lastFrameMs;
      const elapsed = t - this.start;
      if (elapsed < 1000) return false;
      const count = this.intervals.length;
      stats.fps = count * 1000 / elapsed;
      stats.mainMs = this.work / count;
      this.intervals.sort((a, b) => a - b);
      stats.p95Ms = this.intervals[Math.ceil(count * 0.95) - 1];
      this.start = t;
      this.intervals.length = 0;
      this.work = 0;
      return true;
    }
  }
  CM.RenderCore = RenderCore;
})(window.CM);
