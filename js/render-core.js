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
      this.workerPressure = this.workerBusy = this.workerSpare = 0;
      this.workerLate = false;
      this.workerQuota = Infinity;
      this.canSolve = true;
      this.nextSolve = 0;
      this.active = false;
      this.frameMs = 14;
      this.simMs = 0;
      this.other = 5;
    }
    begin(t, input, moving) {
      const delta=t-this.last;
      // 空闲节流、挂起与切后台不作为卡帧样本。只有连续交互才参考真实帧间隔。
      this.workerLate = !!(moving && this.active && delta > this.period * 1.65 && delta < 250);
      // 取近期最快的稳定刷新间隔。长任务与浏览器限帧不能换来更大的计算预算。
      if (this.last && delta>=5.5 && delta<20) {
        this.samples = delta < this.period - 1 ? this.samples+1 : 0;
        if(this.samples>=4){ this.period=Math.max(6.94,delta); this.samples=0; }
        else if(delta>this.period && delta<=17.5)this.period+=(delta-this.period)*.035;
      } else this.samples=0;
      this.last=t;
      const wasActive = this.active;
      this.active=moving || t-input<160;
      this.frameMs=Math.min(14,this.period*.84);
      if (!this.active || CM.game?.jumping || CM.game?.pending || CM.isLoading?.()) {
        if (wasActive && !this.active) this.workerPressure = this.workerBusy = this.workerSpare = 0;
        this.nextSolve = 0;
        this.workerQuota = Infinity;
      } else {
        // 只限制新派发，共享给道路、地铁、需求表和出行选择。画面有缺块时优先补齐。
        const v = CM.R;
        const visible = v?.stats?.pendingVisible > 0 || v?.v3?.chunkSlots?.some(s => s.busy);
        const narrow = visible || this.workerPressure || this.workerLate;
        const quota = narrow ? (this.touch ? 1 : 2) : (this.touch ? 2 : 4);
        this.workerQuota = this.workerPressure && t < this.nextSolve ? 0 : quota;
        if (this.workerQuota) this.nextSolve = t + (this.workerPressure === 2 ? 32 : this.workerPressure ? 16 : 0);
      }
      this.canSolve = this.workerQuota > 0;
      CM.dispatchTraffic?.();
    }
    solver(perf) {
      if (this.active) {
        if (!this.canSolve) return 0;
        return Math.min(perf.solverInputMs,this.frameMs*.2,this.touch ? .65 : .9);
      }
      const low=this.pressure ? 1.5 : Math.min(perf.solverBudgetMs,this.frameMs*.32);
      return Math.max(low, Math.min(perf.solverBudgetMaxMs, this.frameMs-this.other-1));
    }
    finish(ms, simulation) {
      // 调度反馈与画质、时钟分离。持续超时才收紧，连续稳定后逐级放开。
      if (this.workerLate || ms > this.frameMs) {
        this.workerSpare = 0;
        // 手势中快慢帧交替也会造成卡顿，避免单个正常帧就重置过载判断。
        this.workerBusy += 2;
        if (this.workerBusy >= 10) {
          this.workerPressure = Math.min(2, this.workerPressure + 1);
          this.workerBusy = 0;
        }
      } else {
        this.workerBusy = this.active ? Math.max(0,this.workerBusy-1) : 0;
        if (ms < this.frameMs * .85) {
          this.workerSpare = Math.min(32, this.workerSpare + 1);
          if (this.workerSpare >= 24 && this.workerPressure) {
            this.workerPressure--; this.workerSpare = 0;
          }
        } else this.workerSpare = 0;
      }
      this.simMs=simulation;
      this.other+=(Math.min(40,Math.max(0,ms-simulation))-this.other)*.17;
      if(ms>this.frameMs){this.busy++;this.spare=0;}
      else if(ms<this.frameMs*.78){this.spare++;this.busy=Math.max(0,this.busy-1);}
      if(this.busy>=8){this.pressure=Math.min(2,this.pressure+1);this.busy=0;}
      if(this.spare>=60){this.pressure=Math.max(0,this.pressure-1);this.spare=0;}
    }
    settle() { return this.active ? Math.min(2.5,this.frameMs*.24) : this.pressure ? 4 : 6; }
    jump() { return this.small ? 5 : this.touch ? 7 : 10; }
    // 绘制与时钟分开。低功耗只限制地图重绘，触控、镜头过渡和求解照常运行。
    cadence(still, draft, animated, busy) {
      const mode = CM.Settings?.get('gfx');
      if (busy || this.active) return 0;
      if (still) {
        if (animated) return 1000/30;
        if (draft) return mode === 'eco' ? 200 : this.touch ? 125 : 100;
        return mode === 'eco' ? 400 : 200;
      }
      if (mode === 'eco' || (mode === 'auto' && this.touch && this.pressure === 2)) return 1000/30;
      return 0;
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
      const ratio = Math.min(R.renderRatio(w,h,tier,flat), view.maxSide / Math.max(w,h));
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
      stats.backend = gl ? 'WebGL 2' : '';
      stats.drawCalls = gl ? view.r.info.render.calls : 0;
      stats.triangles = gl ? view.r.info.render.triangles : 0;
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
