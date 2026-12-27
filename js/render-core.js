'use strict';
// 城市画面共用的尺寸策略、生成预算和绘制统计。模拟与鼠标坐标始终使用原来的单位。
(function (CM) {


  // 按实际帧间隔和上一帧主线程余量调度，不改变游戏时钟、求解精度和玩家画质设置。
  class FrameBudget {
    constructor() {
      const nav = globalThis.navigator || {};
      this.touch = !!globalThis.matchMedia?.('(pointer: coarse)').matches || nav.maxTouchPoints > 0;
      this.small = this.touch && (nav.deviceMemory <= 4 || nav.hardwareConcurrency <= 4);
      this.reset();
    }
    reset() {
      this.period = 1000/60;
      this.samples = this.busy = this.spare = this.last = 0;
      this.pressure = 0;
      this.active = false;
      this.frameMs = 14;
      this.lastIdle = -Infinity;
      this.simMs = 0;
      this.other = 5;
    }
    begin(t, input, moving) {
      const delta=t-this.last;
      // 取近期最快的稳定刷新间隔。长任务与浏览器限帧不能换来更大的计算预算。
      if (this.last && delta>=5.5 && delta<20) {
        this.samples = delta < this.period - 1 ? this.samples+1 : 0;
        if(this.samples>=4){ this.period=Math.max(6.94,delta); this.samples=0; }
        else if(delta>this.period && delta<=17.5)this.period+=(delta-this.period)*.035;
      } else this.samples=0;
      this.last=t;
      this.active=moving || t-input<160;
      this.frameMs=Math.min(14,this.period*.84);
    }
    solver(perf) {
      if(this.active)return Math.min(perf.solverInputMs,this.frameMs*.2);
      const low=this.pressure ? 1.5 : Math.min(perf.solverBudgetMs,this.frameMs*.32);
      return Math.max(low, Math.min(perf.solverBudgetMaxMs, this.frameMs-this.other-1));
    }
    finish(ms, simulation) {
      this.simMs=simulation;
      this.other+=(Math.min(40,Math.max(0,ms-simulation))-this.other)*.17;
      if(ms>this.frameMs){this.busy++;this.spare=0;}
      else if(ms<this.frameMs*.78){this.spare++;this.busy=Math.max(0,this.busy-1);}
      if(this.busy>=8){this.pressure=Math.min(2,this.pressure+1);this.busy=0;}
      if(this.spare>=60){this.pressure=Math.max(0,this.pressure-1);this.spare=0;}
    }
    settle() { return this.active ? Math.min(2.5,this.frameMs*.24) : this.pressure ? 4 : 6; }
    jump() { return this.small ? 5 : this.touch ? 7 : 10; }
    idlePaint(t, animated) {
      if(t-this.lastIdle+.6 < (animated ? 1000/30 : this.touch ? 200 : 100))return false;
      this.lastIdle=t;return true;
    }
    // 只降低装饰对象补充频率。已在行驶的车辆、列车及乘客仍由原始时间步推进。
    spawnInterval(rate) {
      const factor = this.pressure ? (this.touch ? 1.5 : 1.15) : 1;
      return .2*factor / Math.max(1,Math.sqrt(rate||1));
    }
  }
  CM.FrameBudget=FrameBudget;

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
      const budget=CM.frameBudget;
      if (budget?.active) this.limitMs=Math.min(this.limitMs, perf.movingBudgetMs);
      this.deadline = warming && !moving && !budget?.active ? Infinity : start + (budget?.frameMs || 14);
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
