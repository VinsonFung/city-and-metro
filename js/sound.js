'use strict';
// 短反馈、事件、列车和城市独立混音。持续声部由 soundscape.js 维护。
(function (CM) {
  const S = CM.Settings;
  const read = (key, fallback) => S?.get(key) ?? fallback;
  const pref = { enabled: read('sound', true), volume: read('volume', 0.6), soft: read('softSound', false),
    sfxVol: read('sfxVol', 0.75), eventVol: read('eventVol', 0.65), trainVol: read('trainVol', 0.7), ambVol: read('ambVol', 0.6) };
  const mobile = !!window.matchMedia?.('(pointer: coarse), (max-width: 760px)').matches;
  const limits = { sfx: mobile ? 4 : 6, cues: mobile ? 3 : 5 };
  const buses = {}, active = new Set(), last = Object.create(null);
  let ac, master, trim, noiseBuf, ambFilter, shelf, top, compressor, scene, clickTimer, suspendTimer;
  let lastAction = -Infinity, lastReward = -Infinity, quietUntil = 0, jumpSound = null;
  let pageAway = false, asleep = false, waking = false, generation = 0, pending = null;
  const blocked = () => document.hidden || pageAway || asleep || !pref.enabled || !pref.volume;
  // 在压缩器之前调平各组。保留玩家滑块和静音，时间推进维持原有电平。
  const mix = { sfx: 3.2, event: 2.05, train: 1.4, amb: 1.32 };
  const level = bus => pref[bus + 'Vol'] * mix[bus];
  function target(param, value, tau = 0.022) {
    if (param && ac && ac.state !== 'closed') param.setTargetAtTime(value, ac.currentTime, tau);
  }
  function fadeMaster(immediate) {
    if (!master || ac.state === 'closed') return;
    const t = ac.currentTime, g = master.gain, v = blocked() ? 0 : pref.volume;
    const current = g.value;
    g.cancelScheduledValues(t);
    g.setValueAtTime(immediate ? 0 : current, t);
    g.linearRampToValueAtTime(v, t + (v ? 0.05 : 0.026));
  }
  function shape(initial) {
    const set = (param, v) => { if (initial) param.value = v; else target(param, v, 0.04); };
    set(shelf.gain, pref.soft ? -8.5 : -1.7);
    set(top.frequency, Math.min(ac.sampleRate * 0.45, pref.soft ? 3200 : 11500));
    // 压缩器带自动补偿增益。柔和模式额外留出余量，防止压低阈值反而更响。
    set(trim.gain, pref.soft ? 0.43 : 1);
    set(compressor.threshold, pref.soft ? -24 : -18);
    set(compressor.ratio, pref.soft ? 5 : 3);
  }
  function build(ac) {
    master = ac.createGain(); master.gain.value = pref.volume;
    shelf = ac.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 1680;
    top = ac.createBiquadFilter(); top.Q.value = -1;
    compressor = ac.createDynamicsCompressor();
    compressor.knee.value = 12; compressor.attack.value = 0.004; compressor.release.value = 0.19;
    trim = ac.createGain(); compressor.connect(trim);
    shape(true);
    master.connect(shelf); shelf.connect(top); top.connect(compressor);
    // 压缩器来不及处理的瞬态也要留余量。常规信号通过线性区。
    if (ac.createWaveShaper) {
      const guard = ac.createWaveShaper(), curve = new Float32Array(2049);
      for (let i = 0; i < curve.length; i++) {
        const x = i / 1024 - 1, a = Math.abs(x);
        curve[i] = a <= 0.52 ? x : Math.sign(x) * (0.52 + 0.34 * Math.tanh((a - 0.52) / 0.34));
      }
      guard.curve = curve;
      trim.connect(guard); guard.connect(ac.destination);
    } else trim.connect(ac.destination);
    scene = ac.createGain(); scene.connect(master);
    ambFilter = ac.createBiquadFilter(); ambFilter.frequency.value = 9500; ambFilter.Q.value = 0.55;
    ambFilter.connect(scene);
    for (const name of ['sfx', 'event', 'train', 'amb']) {
      const b = buses[name] = ac.createGain();
      b.gain.value = level(name);
      b.connect(name === 'amb' ? ambFilter : name === 'train' ? scene : master);
    }
    // 轻微的短房间反射，仅用于界面声。
    for (const side of [-1, 1]) {
      const delay = ac.createDelay(0.1), shade = ac.createBiquadFilter(), send = ac.createGain();
      delay.delayTime.value = side < 0 ? 0.039 : 0.057;
      shade.frequency.value = 1380; send.gain.value = 0.052;
      buses.sfx.connect(delay); delay.connect(shade); shade.connect(send);
      send.connect(panner(master, side * 0.55));
    }
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  function stateChanged(ctx) {
    if (ctx !== ac) return;
    if (ctx.state !== 'running') {
      // 系统电话等中断可能没有 visibilitychange，丢弃已过期的反馈。
      waking = true;
      silence(true);
      fadeMaster(true);
      return;
    }
    if (blocked()) { fadeMaster(true); return; }
    const item = pending;
    if (waking) { waking = false; CM.Soundscape?.reset(); fadeMaster(true); }
    pending = null;
    if (item && item.gen === generation && performance.now() - item.time < 145) feedback(item.name);
  }
  function ensure() {
    if (blocked()) return null;
    if (!ac || ac.state === 'closed') {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        const ctx = ac = new AC();
        build(ac);
        ac.addEventListener('statechange', () => stateChanged(ctx));
      } catch (e) { if (ac) ac.close().catch(function () {}); ac = null; master = null; return null; }
    }
    if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume().catch(function () {});
    return ac;
  }

  function panner(dest, pan) {
    if (!pan || !ac.createStereoPanner) return dest;
    const p = ac.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(dest);
    return p;
  }

  // 0 = D4，负级数用于低音。每一类操作独立沿旋律走，避免连续操作同音重复。
  const scale = [0, 2, 4, 7, 9];
  function hz(n) { return 293.665 * Math.pow(2, Math.floor(n / 5) + scale[(n % 5 + 5) % 5] / 12); }
  const indices = Object.create(null);
  function next(key, notes) {
    const i = indices[key] || 0;
    indices[key] = (i + 1) % notes.length;
    return notes[i];
  }
  // 起音（秒），泛音的倍频、相对强度和衰减时长。高频先退，保留圆润的基音。
  const voices = {
    felt:  [0.012, [2, 0.23, 0.58], [3, 0.06, 0.28]],
    wood:  [0.006, [2.76, 0.19, 0.34], [4.1, 0.05, 0.2]],
    tine:  [0.01, [2.01, 0.17, 0.58], [3.98, 0.05, 0.29]],
    bell:  [0.011, [2.71, 0.13, 0.46], [4.07, 0.044, 0.25]],
    pluck: [0.007, [2, 0.27, 0.41], [3, 0.12, 0.26]],
    round: [0.014, [1.5, 0.11, 0.63], [2, 0.08, 0.55]],
    pad:   [0.075, [1.003, 0.35, 0.95], [2, 0.12, 0.68]],
  };

  // 一次反馈下的所有声源一起淡出，最后一个结束时只释放一次并通知动态声部。
  class Phrase {
    constructor(bus, pan, onEnded) {
      this.bus = bus; this.onEnded = onEnded;
      this.start = ac.currentTime + 0.005;
      this.sources = new Set();
      this.out = ac.createGain();
      this.dest = panner(buses[bus], pan);
      this.out.connect(this.dest);
      active.add(this);
    }
    finish() {
      if (!active.delete(this)) return;
      if (jumpSound === this) jumpSound = null;
      this.out.disconnect();
      if (this.dest !== buses[this.bus]) this.dest.disconnect();
      if (this.onEnded) this.onEnded();
    }
    stop(now) {
      if (!active.has(this) || (this.stopping && !now)) return;
      this.stopping = true;
      const t = ac.currentTime, end = t + (now ? 0 : 0.032);
      const level = this.out.gain.value;
      this.out.gain.cancelScheduledValues(t);
      this.out.gain.setValueAtTime(level, t);
      this.out.gain.linearRampToValueAtTime(0, end);
      for (const src of this.sources) src.stop(end);
      if (now) this.finish();
    }
    // 旋律用指数衰减，气流、制动和远处交通用较长的渐弱。
    emit(src, filter, at, dur, level, attack, pan) {
      const t = this.start + at, env = ac.createGain(), dest = panner(this.out, pan);
      const peak = t + Math.min(attack, dur * 0.55);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level, peak);
      if (filter || attack >= 0.055) env.gain.linearRampToValueAtTime(level * 0.3, peak + (t + dur - peak) * 0.62);
      env.gain.exponentialRampToValueAtTime(level * 0.004, t + dur);
      env.gain.linearRampToValueAtTime(0, t + dur + 0.004);
      if (filter) src.connect(filter);
      (filter || src).connect(env); env.connect(dest);
      this.sources.add(src);
      src.onended = () => {
        src.disconnect(); env.disconnect();
        if (filter) filter.disconnect();
        if (dest !== this.out) dest.disconnect();
        this.sources.delete(src);
        if (!this.sources.size) this.finish();
      };
      if (filter) src.start(t, Math.random() * noiseBuf.duration);
      else src.start(t);
      src.stop(t + dur + 0.006);
    }
    tone(f, at, dur, level, attack, end, pan) {
      const o = ac.createOscillator();
      o.frequency.setValueAtTime(f, this.start + at);
      if (end) o.frequency.exponentialRampToValueAtTime(end, this.start + at + dur * 0.78);
      this.emit(o, null, at, dur, level, attack, pan);
    }
    air(f, end, at, dur, level, attack, pan) {
      const src = ac.createBufferSource(), fl = ac.createBiquadFilter();
      src.buffer = noiseBuf; src.loop = true;
      fl.type = 'bandpass'; fl.Q.value = 0.9;
      fl.frequency.setValueAtTime(f, this.start + at);
      fl.frequency.exponentialRampToValueAtTime(end, this.start + at + dur);
      this.emit(src, fl, at, dur, level, attack, pan);
    }
    note(voice, step, at, dur, level, pan) {
      const v = voices[voice], f = hz(step), amp = level * Math.min(1, Math.sqrt(440 / f));
      this.tone(f, at, dur, amp, v[0], null, pan);
      for (let i = 1; i < v.length; i++) {
        const [ratio, gain, length] = v[i];
        if (ratio * f < 3600) this.tone(f * ratio, at, dur * length, amp * gain, v[0], null, pan);
      }
    }
    line(voice, notes, gap, dur, level, at = 0) {
      notes.forEach((n, i) => this.note(voice, n, at + i * gap, dur, level * (i === notes.length - 1 ? 1 : 0.85)));
    }
  }

  // 音色、相对音级、音间距、尾长、力度。常用按钮轻短，互逆操作使用相反的音程方向。
  const patterns = {
    click: ['wood', [1], 0, 0.095, 0.042],
    tap: ['pluck', [0], 0, 0.13, 0.049],
    tab: ['felt', [0, 2], 0.045, 0.17, 0.047],
    soft: ['felt', [2], 0, 0.15, 0.032],
    open: ['felt', [-2, 1], 0.055, 0.23, 0.056],
    close: ['felt', [1, -2], 0.046, 0.19, 0.047],
    toggle: ['wood', [0, 3], 0.036, 0.155, 0.05],
    appOpen: ['tine', [-2, 0, 3], 0.068, 0.33, 0.053],
    appClose: ['tine', [3, 0, -2], 0.058, 0.225, 0.046],
    socialOpen: ['round', [0, 2, 5], 0.056, 0.29, 0.061],
    socialClose: ['round', [4, 2, 0], 0.047, 0.24, 0.05],
    like: ['round', [3, 5], 0.058, 0.24, 0.065],
    repost: ['pluck', [2, 0, 3], 0.05, 0.26, 0.047],
    follow: ['tine', [1, 3, 6], 0.08, 0.34, 0.053],
    tool: ['wood', [-2, 0], 0.038, 0.18, 0.059],
    undo: ['pluck', [2, -1], 0.052, 0.18, 0.057],
    redo: ['pluck', [-1, 2], 0.052, 0.18, 0.057],
    trainBuy: ['felt', [-5, -2, 0, 3], 0.071, 0.38, 0.065],
    trainMove: ['wood', [-2, 0, 1], 0.093, 0.21, 0.058],
    trainSell: ['tine', [3, 1, -2], 0.08, 0.31, 0.052],
    speedUp: ['round', [-3, -1, 2], 0.072, 0.28, 0.059],
    speedDown: ['round', [2, -1, -3], 0.072, 0.28, 0.059],
    service: ['tine', [0, 3, 5], 0.092, 0.43, 0.058],
    serviceDel: ['tine', [5, 3, 0], 0.076, 0.31, 0.048],
    develop: ['pluck', [-3, 0, 2, 4], 0.09, 0.45, 0.054],
    decor: ['bell', [0, 3, 5], 0.064, 0.42, 0.043],
    contract: ['felt', [-3, -1, 2, 5], 0.075, 0.39, 0.065],
    coin: ['bell', [3, 6], 0.064, 0.34, 0.045],
    opsAlert: ['wood', [1, 1, -2], 0.14, 0.36, 0.075],
    opsFix: ['pluck', [-2, 1, 3], 0.088, 0.32, 0.063],
    good: ['felt', [0, 3], 0.075, 0.34, 0.058],
    error: ['wood', [0, -3], 0.105, 0.34, 0.092],
    warn: ['pluck', [2, 1], 0.108, 0.31, 0.074],
    notify: ['tine', [2], 0, 0.4, 0.048],
    chime: ['tine', [-2, 2, 3], 0.113, 0.59, 0.057],
    unlock: ['bell', [0, 2, 3, 5], 0.095, 0.55, 0.053],
    fanfare: ['pluck', [-2, 0, 3, 2, 5], 0.12, 0.64, 0.069],
    celebrate: ['tine', [0, 3, 5, 7, 6, 5], 0.124, 0.68, 0.06],
    fail: ['felt', [2, 0, -1, -3, -6], 0.235, 1.1, 0.075],
    month: ['felt', [0], 0, 0.27, 0.024],
    pause: ['round', [1, -2], 0.062, 0.22, 0.06],
    play: ['round', [-2, 1], 0.06, 0.25, 0.06],
  };
  const rewards = new Set(['unlock', 'fanfare', 'celebrate']);
  const generic = new Set(['good', 'notify', 'warn']);
  const SFX = {
    // 时间推进以真实时间播放一次，模拟时钟只决定报告内容。
    jumpMonth(p) {
      p.air(680, 410, 0, 0.15, 0.069, 0.034);
      p.air(445, 255, 0.071, 0.16, 0.063, 0.044);
      p.note('felt', -2, 0.07, 0.16, 0.048);
    },
    jumpQuarter(p) {
      p.air(285, 545, 0, 0.32, 0.075, 0.088);
      p.note('round', -4, 0.01, 0.25, 0.048);
      p.note('felt', -1, 0.115, 0.26, 0.042);
    },
    jumpYear(p) {
      p.air(155, 335, 0, 0.52, 0.095, 0.13);
      p.air(370, 195, 0.14, 0.44, 0.05, 0.11);
      p.note('pad', -5, 0, 0.61, 0.041);
      p.note('round', -2, 0.11, 0.35, 0.034);
    },
    arrival(p) { p.line('round', [-2, 0], 0.114, 0.34, 0.066, 0.046); },
    stalled(p) { p.line('felt', [-2, -5], 0.15, 0.39, 0.062, 0.046); },
    layer(p) { p.air(525, 320, 0, 0.165, 0.053, 0.039); p.note('felt', 1, 0.022, 0.116, 0.031); },
    swoosh(p) { p.air(390, 970, 0, 0.22, 0.077, 0.062); p.note('round', next('view', [-2, 0, 1, 0]), 0.04, 0.23, 0.038); },
    discard(p) { p.air(740, 210, 0, 0.25, 0.091, 0.035); p.line('wood', [0, -2, -5], 0.052, 0.2, 0.051); },
    demolish(p) {
      p.air(720, 145, 0, 0.36, 0.124, 0.034);
      p.tone(146, 0, 0.28, 0.075, 0.015, 67);
      p.note('wood', -3, 0.075, 0.2, 0.045);
      p.air(465, 196, 0.12, 0.14, 0.073, 0.025);
    },
  };
  for (const [key, [voice, notes, gap, dur, level]] of Object.entries(patterns)) {
    SFX[key] = function (p) {
      const shift = rewards.has(key) || key === 'fail' ? 0 : next(key, [0, 1, 0, 2, 1, -1]);
      p.line(voice, notes.map(n => n + shift), gap, dur, level);
      if (rewards.has(key) || key === 'fail') {
        const root = key === 'fail' ? -6 : -5;
        p.note('pad', root, 0.01, 1.35, 0.029);
        p.note('pad', root + 3, 0.16, 1.18, 0.022);
      }
    };
  }

  // 站点与轨道各走一条旋律。地铁用低音木槌，电车用铜铃，轻轨用拨弦，胶轮用柔和的电子音。
  for (const [suffix, voice, base, finish] of [
    ['', 'wood', -2, [-5, -2, 0, 2, 5]], ['_tram', 'bell', 1, [0, 3, 2, 5]],
    ['_lrv', 'pluck', -1, [-3, 0, 2, 4, 5]], ['_apm', 'round', 0, [-2, 1, 3, 6]],
  ]) {
    SFX['place' + suffix] = function (p) {
      const n = base + next('place', [0, 1, 2, 4, 3, 1, 3, 2]);
      p.tone(155, 0, 0.156, 0.066, 0.009, 88);
      p.note(voice, n, 0.018, 0.32, 0.08);
      p.note('felt', n + 3, 0.046, 0.27, 0.026);
    };
    SFX['lay' + suffix] = function (p) {
      const n = base + next('lay', [0, 2, 1, 3, 4, 2, 3, 1]);
      p.air(620, 295, 0, 0.12, 0.067, 0.013);
      p.note(voice, n, 0, 0.2, 0.056);
      p.note(voice, n + 2, 0.057, 0.18, 0.041);
    };
    SFX['transfer' + suffix] = function (p) {
      SFX['build' + suffix](p);
      p.note('felt', -2, 0.04, 0.54, 0.034, -0.18);
      p.note('round', 2, 0.35, 0.57, 0.033, 0.18);
    };
    SFX['build' + suffix] = function (p) {
      p.note('pad', -5, 0, 0.84, 0.036);
      p.line(voice, finish, 0.087, 0.45, 0.067);
      p.note('round', 3, 0.35, 0.49, 0.038);
    };
  }

  // 车门为一对呼应的下行 / 上行两音，制动与起步用阀门气流和电机滑音让出旋律空间。
  const CUE = {
    doorOpen(p) {
      const n = next('doorOpen', [5, 4, 5, 6]);
      p.air(1210, 460, 0, 0.31, 0.075, 0.056);
      p.line('tine', [n, n - 2], 0.113, 0.3, 0.053, 0.026);
    },
    doorClose(p) {
      const n = next('doorClose', [2, 1, 2, 3]);
      p.line('felt', [n, n + 3], 0.1, 0.27, 0.061);
      p.air(850, 265, 0.132, 0.155, 0.105, 0.015);
    },
    brake(p) { p.air(1070, 310, 0, 0.37, 0.076, 0.073); p.tone(249, 0, 0.22, 0.014, 0.047, 159); },
    depart(p) { p.air(205, 660, 0, 0.61, 0.068, 0.16); p.tone(84, 0.028, 0.61, 0.019, 0.16, 152); },
    bird(p) {
      const f = hz(next('bird', [6, 8, 5, 7])) * 2;
      p.tone(f, 0, 0.155, 0.013, 0.038, f * 1.38);
      p.tone(f * 1.27, 0.165, 0.19, 0.011, 0.046, f * 0.86);
      if (Math.random() < 0.4) p.tone(f, 0.43, 0.135, 0.01, 0.031, f * 1.18);
    },
    insect(p) {
      const f = 1820 + 270 * Math.random();
      for (let i = 0; i < 3; i++) p.tone(f, i * 0.083, 0.069, 0.0036, 0.028, f * 1.04);
    },
    horn(p) {
      const f = next('horn', [350, 294, 330]);
      p.tone(f, 0, 0.26, 0.021, 0.07, f * 0.96); p.tone(f * 1.24, 0.012, 0.23, 0.013, 0.056);
    },
    ship(p) { p.tone(98, 0, 2.35, 0.046, 0.33, 96); p.tone(147, 0.07, 1.98, 0.025, 0.36, 144); },
    bikeBell(p) { p.line('bell', [8, 9], 0.085, 0.48, 0.027); },
    jetPass(p) { p.air(260, 90, 0, 5.4, 0.29, 2.1); p.air(1850, 510, 0.26, 4.7, 0.077, 1.48); p.tone(275, 0.1, 4, 0.013, 1.78, 135); },
    paChime(p) { p.line('round', [0, 2, 3, 5], 0.21, 0.59, 0.037); },
    stationChime(p) { p.line('tine', [3, 5, 2, 0], 0.168, 0.58, 0.042); },
    trainHorn(p) { p.tone(220, 0, 1.13, 0.031, 0.104, 207); p.tone(329, 0.035, 0.95, 0.022, 0.128, 309); },
    templeBell(p) { p.note('bell', -5, 0, 3.7, 0.049); p.tone(148, 0.08, 2.89, 0.018, 0.13); },
    churchBell(p) { p.line('bell', [-2, 0, -2], 0.76, 2.24, 0.039); },
    dog(p) {
      for (const at of [0, 0.265]) {
        p.air(720, 380, at, 0.22, 0.105, 0.024);
        p.tone(385 - at * 150, at, 0.196, 0.023, 0.047, 166);
      }
    },
    shopChime(p) { p.line('bell', [5, 3], 0.18, 0.6, 0.033); },
    carPass(p) { p.air(560, 210, 0, 1.86, 0.18, 0.72); p.air(1360, 540, 0.21, 1.34, 0.061, 0.49); },
    scooter(p) { p.air(490, 285, 0, 1.53, 0.13, 0.64); p.tone(247, 0, 1.39, 0.019, 0.56, 147); p.tone(488, 0.04, 1.13, 0.009, 0.5, 294); },
    clank(p) { p.air(1480, 360, 0, 0.23, 0.093, 0.018); p.note('bell', -1, 0, 0.63, 0.032); p.note('wood', -4, 0.12, 0.23, 0.044); },
    reverseBeep(p) { for (const at of [0, 0.48]) p.tone(659, at, 0.236, 0.019, 0.066); },
  };

  function playPhrase(fn, bus, pan, onEnded, gain = 1) {
    const p = new Phrase(bus, pan, onEnded);
    p.out.gain.value = gain;
    try { fn(p); } catch (e) { p.onEnded = null; p.stop(true); return null; }
    return p;
  }

  const isCue = p => p.bus === 'train' || p.bus === 'amb';
  const events = new Set([...rewards, 'month', 'chime', 'notify', 'good', 'warn', 'error', 'fail', 'contract',
    'coin', 'opsAlert', 'opsFix', 'jumpMonth', 'jumpQuarter', 'jumpYear', 'arrival', 'stalled']);
  const transition = name => name === 'jumpMonth' || name === 'jumpQuarter' || name === 'jumpYear';
  function silence(immediate = false) {
    generation++;
    pending = null;
    clearTimeout(clickTimer);
    for (const p of active) p.stop(immediate);
    for (const k of Object.keys(last)) delete last[k];
    lastAction = lastReward = -Infinity;
  }
  function visibility() {
    const away = document.hidden || pageAway;
    if (away === asleep) return;
    clearTimeout(suspendTimer);
    asleep = away;
    if (!ac) return;
    if (asleep) {
      silence(ac.state !== 'running');
      fadeMaster(false);
      // 隐藏后即使计时器被冻结，音频线程仍可完成淡出。
      suspendTimer = setTimeout(() => {
        if (asleep && ac?.state === 'running') ac.suspend().catch(function () {});
      }, 65);
    } else if (!blocked()) {
      silence(true);
      CM.Soundscape?.reset();
      fadeMaster(true);
      ensure();
    }
  }
  function unlock() { if (!blocked() && ac?.state !== 'running') ensure(); }
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  window.addEventListener('touchend', unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', () => { pageAway = true; visibility(); });
  window.addEventListener('pageshow', () => { pageAway = false; visibility(); });

  // 短按键比持续音更容易被环境声盖住，单独补偿，避免抬高开场和推进音。
  const shortActions = new Set(['click', 'tap', 'soft', 'layer']);
  function feedbackGain(name) {
    if (shortActions.has(name)) return 1.7;
    if (name.startsWith('build') || name.startsWith('transfer')) return 1.1;
    return 1.4;
  }

  function feedback(name) {
    if (!Sound.ctx()) return;
    const bus = events.has(name) ? 'event' : 'sfx', now = performance.now();
    if (!pref[bus + 'Vol']) return;
    const jump = transition(name), result = name === 'arrival' || name === 'stalled';
    const urgent = name === 'fail' || name === 'error' || name === 'opsAlert';
    if (!jump && !result && (CM.game?.jumping || (bus === 'event' && !urgent && now < quietUntil))) return;
    if (!jump && !result && now - last[name] < (name === 'notify' ? 280 : 52)) return;
    if (name === 'click' && now - lastAction < 65) return;
    if (generic.has(name) && now - lastAction < 170) return;
    if (rewards.has(name)) {
      if (now - lastReward < 670) return;
      lastReward = now;
    }
    // 优先保留建设、推进和故障结果。低优先级通知不能挤掉这些声音。
    let count = 0, oldest, low;
    for (const p of active) {
      if (p.stopping || isCue(p)) continue;
      if (jump || result || (urgent && p.low)) { p.stop(); continue; }
      count++;
      if (!oldest) oldest = p;
      if (!low && p.low) low = p;
    }
    const minor = generic.has(name) || name === 'coin';
    const short = shortActions.has(name);
    if (minor && count >= 2) return;
    if (count >= limits.sfx) {
      if (short && !low) return;
      (low || oldest).stop();
    }
    const strength = jump || result ? 1 : feedbackGain(name);
    const gain = strength / Math.sqrt(1 + count * (minor ? 1.4 : 0.55));
    if (name !== 'click' && !generic.has(name)) lastAction = now;
    last[name] = now;
    const p = playPhrase(SFX[name], bus, 0, null, gain);
    if (p) p.low = minor || short;
    if (jump || result) jumpSound = p;
  }

  function volume(bus, v) {
    pref[bus + 'Vol'] = Math.max(0, Math.min(1, v));
    if (!pref[bus + 'Vol']) {
      for (const p of active) if (p.bus === bus) p.stop();
      if (pending && (events.has(pending.name) ? 'event' : 'sfx') === bus) pending = null;
    }
    const gain = buses[bus]?.gain;
    if (gain && ac?.state !== 'closed') {
      const t = ac.currentTime, v = gain.value;
      gain.cancelScheduledValues(t);
      gain.setValueAtTime(v, t);
      gain.linearRampToValueAtTime(level(bus), t + 0.033);
    }
  }
  const Sound = {
    get enabled() { return pref.enabled; },
    get volume() { return pref.volume; },
    mobile,
    get maxCues() { return limits.cues; },
    play: function (name) {
      if (!Object.prototype.hasOwnProperty.call(SFX, name) || blocked()) return;
      if (CM.game?.jumping && !transition(name)) return;
      clearTimeout(clickTimer);
      if (!pref[events.has(name) ? 'eventVol' : 'sfxVol'] || !ensure()) return;
      if (name === 'click') clickTimer = setTimeout(() => feedback(name), 22);
      else if (ac.state !== 'running') pending = { name, gen: generation, time: performance.now() };
      else feedback(name);
    },
    preview: function (key) {
      if (!Sound.ctx() || CM.game?.jumping) return;
      for (const p of active) if (p.preview) p.stop();
      const bus = key === 'volume' ? null : key.slice(0, -3);
      const track = bus || ['sfx', 'event', 'train', 'amb'].find(b => pref[b + 'Vol']);
      if (!track || !pref[track + 'Vol']) return;
      const name = { sfx: 'place', event: 'good', train: 'doorOpen', amb: 'stationChime' }[track];
      const p = playPhrase(SFX[name] || CUE[name], track, 0, null, SFX[name] ? feedbackGain(name) : 1);
      if (p) p.preview = true;
    },
    beginJump: function (months) {
      clearTimeout(clickTimer); pending = null;
      for (const p of active) p.stop();
      if (scene) target(scene.gain, 0.12, 0.043);
      Sound.play(months >= 12 ? 'jumpYear' : months > 1 ? 'jumpQuarter' : 'jumpMonth');
    },
    endJump: function (failed) {
      pending = null;
      if (scene) target(scene.gain, 1, 0.2);
      if (jumpSound) jumpSound.stop();
      quietUntil = performance.now() + 740;
      Sound.play(failed ? 'stalled' : 'arrival');
    },
    resetScene: function () {
      if (jumpSound && !CM.game?.jumping) jumpSound.stop();
      jumpSound = null; quietUntil = 0; pending = null;
      if (scene) target(scene.gain, CM.game?.jumping ? 0.12 : 1, 0.12);
    },
    ctx: function () { return !blocked() && ac && ac.state === 'running' ? ac : null; },
    bus: function (name) { return buses[name] || buses.sfx; },
    noiseBuffer: function () { return noiseBuf; },
    cue: function (name, bus, pan, onEnded, power = 1) {
      if (!Sound.ctx() || CM.game?.jumping || !Object.prototype.hasOwnProperty.call(CUE, name) || !pref[bus + 'Vol']) return false;
      let n = 0;
      for (const p of active) if (isCue(p) && !p.stopping) n++;
      if (n >= limits.cues) return false;
      const duck = performance.now() - lastAction < 170 ? 0.68 : 1;
      return !!playPhrase(CUE[name], bus, pan, onEnded, power * duck / Math.sqrt(1 + 0.58 * n));
    },
    stopCues: function (immediate, bus) {
      for (const p of active) if (isCue(p) && (!bus || p.bus === bus)) p.stop(immediate);
    },
    setAmbFilter: function (hz) { if (ambFilter) target(ambFilter.frequency, hz, 0.2); },
    setEnabled: function (on) {
      if (pref.enabled === !!on) return;
      pref.enabled = !!on;
      if (on) { CM.Soundscape?.reset(); ensure(); } else silence();
      fadeMaster(false);
    },
    setVolume: function (v) {
      const muted = !pref.volume;
      pref.volume = Math.max(0, Math.min(1, v));
      if (!pref.volume) silence();
      else if (pref.enabled && muted) { CM.Soundscape?.reset(); ensure(); }
      fadeMaster(false);
    },
    setTrainVolume: function (v) { volume('train', v); },
    setAmbVolume: function (v) { volume('amb', v); },
    setSfxVolume: function (v) { volume('sfx', v); },
    setEventVolume: function (v) { volume('event', v); },
    setSoft: function (on) { pref.soft = !!on; if (master) shape(false); },
  };
  CM.Sound = Sound;
})(window.CM);
