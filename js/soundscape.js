'use strict';
// 11 层区域环境、固定数量的近景列车声部与限频短音。每秒约八次更新混音，不改变模拟。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  let S = null;                         // 音频节点（解锁后创建）
  let acc = 0, envAcc = 9, env = null;
  let focus = null;
  const PROFILES = {
    metro:  { base: 76, slope: 6.4, ratio: 2.005, body: 0.26, rail: 0.142, joint: 11.8, motor: 0.014 },
    tram:   { base: 98, slope: 8.1, ratio: 2.51,  body: 0.16, rail: 0.163, joint: 7.6, motor: 0.011 },
    lrv:    { base: 88, slope: 7.3, ratio: 2.17,  body: 0.21, rail: 0.119, joint: 9.8, motor: 0.013 },
    rubber: { base: 99, slope: 8.2, ratio: 1.51,  body: 0.16, rail: 0, joint: 12, motor: 0.017 },
    steam:  { base: 66, slope: 4, ratio: 2, body: 0.29, rail: 0.18, joint: 9.5, motor: 0 },
  };
  const last = {};                      // 短音的上次播放时间
  let owner = null, wasRunning = false, shotGeneration = 0;
  const ACT = [0.25, 0.18, 0.14, 0.13, 0.16, 0.3, 0.6, 0.9, 1, 0.9, 0.85, 0.88, 0.92, 0.88, 0.86, 0.88, 0.92, 1, 1, 0.9, 0.78, 0.62, 0.45, 0.33];
  const BEDS = ['traffic', 'hum', 'crowd', 'babble', 'water', 'leaves', 'wind', 'jet', 'jetHi', 'machine', 'hvac'];

  function build(ac) {
    const amb = CM.Sound.bus('amb'), train = CM.Sound.bus('train'), buffer = CM.Sound.noiseBuffer();
    function gain(dest, level) {
      const node = ac.createGain(); node.gain.value = level; node.connect(dest);
      return node;
    }
    function pan(dest) {
      if (!ac.createStereoPanner) return dest;
      const p = ac.createStereoPanner(); p.connect(dest); return p;
    }
    function osc(dest, freq, level) {
      const o = ac.createOscillator();
      o.frequency.value = freq; o.connect(gain(dest, level)); o.start();
      return o;
    }
    function filter(dest, type, freq, q) {
      const f = ac.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(dest);
      return f;
    }
    function noise(dest, type, freq, q) {
      const src = ac.createBufferSource(), f = filter(dest, type, freq, q);
      src.buffer = buffer; src.loop = true;
      src.playbackRate.value = 0.88 + Math.random() * 0.24;
      src.connect(f); src.start(0, Math.random() * buffer.duration);
      return f;
    }

    // 城市远景以低频为主。音量与滤波的起伏错开，减少短噪声循环的重复感。
    function layer(type, freq, q, rate, depth) {
      const p = pan(amb), g = gain(p, 0), wave = gain(g, 1 - depth);
      const f = noise(wave, type, freq, q);
      osc(wave.gain, rate, depth * 0.72);
      osc(wave.gain, rate * 1.713, depth * 0.28);
      osc(f.frequency, rate * 0.573, freq * depth * 0.48);
      return { g, f, pan: p.pan };
    }

    function voice() {
      const p = pan(train), out = gain(p, 0);
      const muff = filter(out, 'lowpass', 3600, 0.61);
      const rumble = gain(muff, 0), rf = noise(rumble, 'lowpass', 220, 0.78);
      const air = gain(muff, 0);
      noise(air, 'bandpass', 1150, 0.87);
      // 两组轮对依次经过接缝，调制只作用在轨面摩擦声上，持续的电机声不被切断。
      const rail = gain(muff, 0), pulse = gain(rail, 0.49);
      noise(pulse, 'bandpass', 570, 1.3);
      const wheels = osc(pulse.gain, 1, 0.44);
      wheels.setPeriodicWave(ac.createPeriodicWave(
        new Float32Array([0, 0.36, 0.64, 0.23, 0.34, 0.12]), new Float32Array(6)));
      const motor = gain(muff, 0);
      const low = osc(motor, 86, 1), high = osc(motor, 172, 0.3);
      // 固定声部复用同一个低频源。隧道只取一次短反射，高架增加梁体共振。
      const bridge = gain(muff, 0), body = filter(bridge, 'bandpass', 146, 1.28);
      rf.connect(body);
      const tunnel = gain(muff, 0), echo = ac.createDelay(0.1);
      echo.delayTime.value = 0.064;
      rumble.connect(echo); echo.connect(tunnel);
      return { rf, rumble, air, rail, wheels, motor, low, high, muff, out, bridge, tunnel, pan: p.pan, id: null };
    }
    S = {
      ac,
      traffic: layer('lowpass', 360, 0.63, 0.123, 0.19),
      hum: layer('bandpass', 172, 0.85, 0.054, 0.17),
      crowd: layer('bandpass', 865, 1.37, 0.36, 0.28),
      babble: layer('bandpass', 388, 1.22, 0.67, 0.36),
      water: layer('bandpass', 475, 0.62, 0.168, 0.39),
      leaves: layer('bandpass', 1960, 0.75, 0.127, 0.45),
      wind: layer('lowpass', 365, 0.74, 0.071, 0.42),
      jet: layer('lowpass', 142, 0.91, 0.058, 0.31),
      jetHi: layer('bandpass', 1530, 1.28, 0.093, 0.37),
      machine: layer('bandpass', 197, 1.51, 1.13, 0.34),
      hvac: layer('lowpass', 225, 0.64, 0.047, 0.18),
      voices: [], shots: 0, phase: {}, candidates: [],
    };
    osc(S.machine.g, 73, 0.13); osc(S.machine.g, 147.5, 0.055);
    osc(S.hvac.g, 110, 0.052);
    const count = Math.min(CFG.perf.trainVoices || 3, CM.Sound.mobile ? 2 : 3);
    for (let i = 0; i < count; i++) { S.voices.push(voice()); S.candidates.push({}); }
  }
  function set(param, v, tau) { if (param && isFinite(v)) param.setTargetAtTime(v, S.ac.currentTime, tau || 0.25); }

  // 视野采样（约每 0.5 秒）：用地构成、开发强度、商业、绿地与水面的比例和它们在画面中的左右位置；道路交通量与拥堵
  function sample(g, R) {
    const city = g.city, v = R.view, W = city.W, H = city.H, LU = CM.LU, tmp = {};
    const nx = CM.Sound.mobile ? 7 : 9, ny = CM.Sound.mobile ? 5 : 7, x0 = Math.max(0, v.x0), x1 = Math.min(W - 0.01, v.x1), y0 = Math.max(0, v.y0), y1 = Math.min(H - 0.01, v.y1);
    // v2.2 分区：居住（res）、商业街市（shop）、办公（office）、工业（ind）、景区（scenic）按用地采样；机场（air）、火车站（rail）按设施离画面中心的远近
    const e = { urban: 0, com: 0, comX: 0, water: 0, waterX: 0, green: 0, greenX: 0, traffic: 0, trafficX: 0, cong: 1, res: 0, resX: 0, shop: 0, shopX: 0, office: 0, officeX: 0, ind: 0, indX: 0, scenic: 0, scenicX: 0, air: 0, airX: 0, rail: 0, railX: 0 };
    let n = 0;
    if (x1 > x0 && y1 > y0) for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) {
      const x = x0 + (a + 0.5) / nx * (x1 - x0), y = y0 + (b + 0.5) / ny * (y1 - y0), c = city.cellAt(x, y);
      if (c < 0) continue;
      n++;
      const L = city.lu[c], px = U.clamp((R.P(x, y, 0, tmp).x - R.w / 2) / (R.w / 2), -1, 1), rg = city.regions[city.region[c]];
      const dens = U.clamp((city.pop[c] + city.jobs[c]) / 3000, 0, 1.5);
      if (city.street[c]) e.urban += dens;
      if (L === LU.COM || L === LU.MIX) {
        const k = U.clamp(city.jobs[c] / 2500, 0, 1.5) * (L === LU.COM ? 1 : 0.5); e.com += k; e.comX += k * px;
        // 高楼林立、岗位密集的商业格算办公区，其余为商铺街市
        if (L === LU.COM && (city.bh[c] >= 60 || city.jobs[c] > 4000)) { e.office += k; e.officeX += k * px; } else { e.shop += k; e.shopX += k * px; }
      }
      if (L === LU.RES || L === LU.MIX) { const k = U.clamp(city.pop[c] / 2500, 0, 1.2) * (L === LU.RES ? 1 : 0.5); e.res += k; e.resX += k * px; }
      if (L === LU.IND) { const k = U.clamp(0.4 + city.jobs[c] / 2000, 0, 1.2); e.ind += k; e.indX += k * px; }
      if (L === LU.AIRPORT) { e.air += 1; e.airX += px; }
      if (L === LU.HILL || (rg && rg.scenic)) { e.scenic += 1; e.scenicX += px; }
      if (L === LU.WATER || city.waterAt(x, y)) { e.water += 1; e.waterX += px; }
      if (L === LU.PARK || L === LU.HILL || city.wood[c] > 0.5) { e.green += 1; e.greenX += px; }
    }
    const avg = function (k) { e[k + 'X'] = e[k] > 0 ? e[k + 'X'] / e[k] : 0; e[k] /= n; };
    if (n) { e.urban /= n; for (const k of ['com', 'water', 'green', 'res', 'shop', 'office', 'ind', 'scenic', 'air']) avg(k); }
    // 机场与火车站：运营中的枢纽设施离画面中心越近越响（半个视野宽度内）；景区、商圈、商务区设施分别加强景区、街市与办公声
    const Fac = CM.Fac, yr = g.year ? g.year() : g.clock.y, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rad = Math.max(1.5, (x1 - x0) * 0.55);
    if (Fac) for (const f of Fac.list(city)) {
      const key = { air: 'air', rail: 'rail', scenic: 'scenic', shop: 'shop', cbd: 'office' }[f.t];
      if (f.ext || !key) continue;
      const at=CM.facilityMarker?.(f)||f;
      const d = U.dist(at.x, at.y, cx, cy) / rad; if (d >= 1 || !Fac.active(f, yr, city)) continue;
      const w = (1 - d) * (1 - d) * (key === 'shop' || key === 'office' ? 0.8 : 1), px = U.clamp((R.P(at.x, at.y, 0, tmp).x - R.w / 2) / (R.w / 2), -1, 1);
      if (w > e[key] * 0.8) { e[key + 'X'] = px; }
      e[key] = Math.min(1, Math.max(e[key], w) + (key === 'air' || key === 'rail' ? w * 0.3 : 0));   // 商圈、商务区设施让街市 / 办公声更明确
    }
    // 道路交通：视野内主要道路的当前流量（交通模型的路段流量，画面上的车辆也按它生成）
    const A = CM.agents, model = g.model, Wt = A && A.W;
    if (A && A.visibleRoads && A.roadRef === model.road && Wt) {
      const ids = A.visibleRoads.ids, road = model.road, step = Math.max(1, Math.ceil(ids.length / (CM.Sound.mobile ? 48 : 80)));
      let sv = 0, sx = 0, sr = 0, m = 0;
      for (let q = 0; q < ids.length; q += step) {
        const L = road.links[ids[q]]; if (L.cls < 2 || !L.real) continue;
        const vol = model.arcVolAt(2 * L.id, Wt) + model.arcVolAt(2 * L.id + 1, Wt);
        const p = L.pts[L.pts.length >> 1], px = U.clamp((R.P(p[0], p[1], 0, tmp).x - R.w / 2) / (R.w / 2), -1, 1);
        sv += vol; sx += vol * px; sr += vol * Math.max(model.arcRatioAt(2 * L.id, Wt), model.arcRatioAt(2 * L.id + 1, Wt)); m++;
      }
      if (m) { e.traffic = U.clamp(sv / m / 1400, 0, 1) * U.clamp(m / 12, 0.3, 1); e.trafficX = sv > 0 ? sx / sv : 0; e.cong = sv > 0 ? sr / sv : 1; }
    } else e.traffic = U.clamp(e.urban * 0.6, 0, 1);
    // 放大时取近处车站的实际进出站客流，优先复用行人系统的空间索引。
    e.station = 0;
    const stations = model.net?.C?.stations;
    if (R.z >= 17 && stations?.length) {
      const grid = A?.pedGrid;
      const ids = grid && grid.net === model.net && grid.stations === stations ?
        CM.Geo.query(grid.index, x0, y0, x1, y1) : null;
      const span = Math.max(1, Math.min(R.w, R.h) * 0.47);
      let best = 1, nearest = -1, side = 0;
      for (let i = 0, count = ids ? ids.length : stations.length; i < count; i++) {
        const idx = ids ? ids[i] : i, s = stations[idx];
        if (s.x < x0 || s.y < y0 || s.x > x1 || s.y > y1) continue;
        const pt = R.P(s.x, s.y, 0, tmp), dx = (pt.x - R.w / 2) / span, dy = (pt.y - R.h / 2) / span;
        const d = dx * dx + dy * dy;
        if (d < best) { best = d; nearest = idx; side = dx; }
      }
      if (nearest >= 0) {
        const flow = Wt && A.netRef === model.net && model.stFlowAt ?
          model.stFlowAt(nearest, Wt, 'stIn') + model.stFlowAt(nearest, Wt, 'stOut') : 0;
        e.station = (1 - best) * (0.32 + 0.68 * U.clamp(Math.sqrt(Math.max(0, flow || 0) / 4500), 0, 1));
        if (e.station > e.rail) { e.rail = e.station; e.railX = side; }
      }
    }
    return e;
  }

  function oneShot(name, bus, pan, minGap, power = 1) {
    const now = performance.now();
    if (bus === 'amb' && now - last.ambient < (CM.Sound.mobile ? 3900 : 3100)) return;
    if (last[name] && now - last[name] < minGap * 1000) return;
    if (S.shots >= Math.min(CFG.perf.maxOneShots || 6, CM.Sound.maxCues)) return;
    const state = S, generation = shotGeneration;
    if (!CM.Sound.cue(name, bus, pan, function () {
      if (S === state && generation === shotGeneration) state.shots = Math.max(0, state.shots - 1);
    }, power)) return;
    if (bus === 'amb') last.ambient = now;
    last[name] = now; S.shots++;
  }

  // 固定数量的近景声部，按响度插入。大线网不排序整批列车，也不为视野外列车分配对象。
  function trains(g, R, prox, running, under, z) {
    const A = CM.agents, W = R.w, H = R.h, diag = Math.max(1, Math.hypot(W, H) / 2);
    if (focus !== R.follow) {
      focus = R.follow;
      for (const v of S.voices) v.phase = null;
      CM.Sound.stopCues(false, 'train');
      for (const name of ['doorOpen', 'doorClose', 'brake', 'depart']) delete last[name];
    }
    const top = S.candidates, n = S.voices.length;
    let count = 0;
    if (running && A && (prox > 0.03 || R.follow)) for (const t of A.trains) {
      if (!t.g || t.dying) continue;
      const fol = R.follow === t;
      if (!fol && (t.drawn !== R.frame || !isFinite(t.sx) || !isFinite(t.sy))) continue;
      const buried = (t.hh || 0) < -0.01 || (t.hh == null && t.segType === 'underground');
      const hear = buried && !fol && under < 0.5 ? 0.3 : 1;
      const d = fol ? 0 : Math.hypot(t.sx - W / 2, t.sy - H / 2) / diag;
      const distance = Math.exp(-d * 2.4) * prox * hear;
      if (!fol && (distance < 0.03 || (count === n && distance <= top[n - 1].loud))) continue;
      const sp = U.clamp(A.trainSpeed(t) || 0, 0, 115);
      const loud = fol ? 1.03 : (0.55 + 0.45 * Math.min(1, sp / 18)) * distance;
      if (loud < 0.03 || (count === n && loud <= top[n - 1].loud)) continue;
      let idx = Math.min(count, n - 1);
      const c = top[idx];
      while (idx && top[idx - 1].loud < loud) { top[idx] = top[idx - 1]; idx--; }
      top[idx] = c;
      c.t = t; c.sp = sp; c.loud = loud; c.fol = fol; c.buried = buried; c.used = false;
      c.pan = fol ? 0 : U.clamp(t.sx * 2 / W - 1, -1, 1) * 0.68;
      if (count < n) count++;
    }
    // 先续用上一帧的声部，再把空位分配给新车，跟随时只播本车的车门声。
    for (const v of S.voices) {
      v.c = null;
      for (let i = 0; i < count; i++) if (top[i].t.id === v.id) { v.c = top[i]; v.c.used = true; break; }
    }
    for (let i = 0; i < count; i++) if (!top[i].used) {
      for (const v of S.voices) if (!v.c) { v.c = top[i]; break; }
    }
    const lead = CM.Agents.DOOR.closeLead;
    for (const v of S.voices) {
      const c = v.c;
      if (!c) {
        if (v.id !== null) set(v.out.gain, 0, 0.055);
        v.id = null; v.phase = null; v.kind = null;
        continue;
      }
      const t = c.t, sp = c.sp, speed = U.clamp(sp / 21, 0, 1);
      const same = t.id === v.id;
      const decel = same && sp < v.sp && sp > 0.2 ? U.clamp((v.sp - sp) * 2, 0, 1) : 0;
      v.id = t.id; v.sp = sp;
      const elevated = !c.buried && t.segType === 'elevated';
      const form = CM.Agents.formOf(t);
      const kind = form.rubber ? 'rubber' : form.cab === 'steam' ? 'steam' : form.id;
      const profile = PROFILES[kind] || PROFILES.metro;
      v.kind = kind; v.track = c.buried ? 'underground' : elevated ? 'elevated' : 'ground';
      const hearDoors = A.rate <= 3 && (c.fol || (!R.follow && z >= 26 && c.loud > 0.22));
      if (hearDoors) {
        const ph = A.phase(t, S.phase), strength = c.fol ? 1 : Math.min(0.83, c.loud * 1.45);
        if (same && v.phase) {
          if (v.phase === 'run' && ph.state !== 'run') oneShot('brake', 'train', c.pan, 1.65, strength);
          if (v.door <= 0 && ph.door > 0) oneShot('doorOpen', 'train', c.pan, 1.45, strength);
          if (v.until > lead && ph.until <= lead && ph.state !== 'run') oneShot('doorClose', 'train', c.pan, 1.45, strength);
          if (v.phase !== 'run' && ph.state === 'run') oneShot('depart', 'train', c.pan, 2.1, strength);
        }
        v.phase = ph.state; v.door = ph.door; v.until = ph.until;
      } else v.phase = null;
      const pitch = profile.base + 305 * Math.tanh(sp * profile.slope / 305);
      const mix = R.follow ? (c.fol ? 1 : 0.16) : 1 / Math.sqrt(1 + 0.27 * (count - 1));
      set(v.out.gain, c.loud * mix, 0.105);
      set(v.rumble.gain, 0.02 + profile.body * speed * (c.buried ? 1.18 : 1), 0.12);
      set(v.rf.frequency, 130 + 305 * speed + (elevated ? 104 : 0), 0.17);
      set(v.air.gain, (c.buried ? 0.133 : 0.077) * speed * speed + 0.047 * decel, 0.14);
      set(v.rail.gain, profile.rail * speed * (elevated ? 1.34 : c.buried ? 0.84 : 1), 0.14);
      set(v.wheels.frequency, Math.max(0.24, sp / profile.joint), 0.135);
      set(v.motor.gain, profile.motor * Math.sqrt(speed) * (1 - 0.44 * decel), 0.16);
      set(v.low.frequency, pitch, 0.19);
      set(v.high.frequency, profile.ratio * pitch, 0.19);
      set(v.bridge.gain, elevated ? speed * 0.083 : 0, 0.14);
      set(v.tunnel.gain, c.buried ? 0.19 : 0, 0.1);
      set(v.muff.frequency, c.buried && !c.fol && under < 0.5 ? 335 : (c.buried ? 1390 : (elevated ? 3360 : 2780)), 0.23);
      set(v.pan, c.pan, 0.15);
    }
    for (let i = count; i < n; i++) top[i].t = null;
  }

  const Soundscape = {
    reset: function () {
      focus = null; env = null; envAcc = 1; acc = 0; owner = null; wasRunning = false; shotGeneration++;
      for (const k of Object.keys(last)) delete last[k];
      if (CM.Sound) { CM.Sound.stopCues(); CM.Sound.resetScene(); }
      if (S && S.ac.state !== 'closed') {
        S.shots = 0;
        for (const c of S.candidates) c.t = null;
        for (const k of BEDS) set(S[k].g.gain, 0, 0.15);
        for (const v of S.voices) { set(v.out.gain, 0, 0.1); v.id = null; v.c = null; }
      }
    },
    // 诊断：当前各声部的目标音量（未解锁音频时为 null）
    levels: function () {
      if (!S) return null;
      const o = { shots: S.shots, env: env };
      for (const k of BEDS) o[k] = +S[k].g.gain.value.toFixed(4);
      o.voices = S.voices.map(function (v) { return { id: v.id, kind: v.kind, track: v.track, gain: +v.out.gain.value.toFixed(3), f: Math.round(v.rf.frequency.value) }; });
      return o;
    },
    tick: function (dt) {
      const g = CM.game, R = CM.R;
      if (owner !== g) { Soundscape.reset(); owner = g; }
      const ac = CM.Sound && CM.Sound.ctx();
      if (!ac || !g && !S) return;
      if (!S || S.ac !== ac) {
        if (!g || g.jumping) return;
        build(ac);
      }
      acc += dt; envAcc += dt;
      if (acc < (CM.Sound.mobile ? 0.16 : 0.12)) return;
      const step = Math.min(0.32, acc); acc = 0;
      const screen = CM.ui && CM.ui.screen;
      const loading = screen && !screen.classList.contains('hidden') && screen.querySelector('.loading');
      if (!g || !R || !R.view || loading || g.jumping) {
        // 开始界面与读取中：环境声与列车声淡出
        if (wasRunning) { CM.Sound.stopCues(); wasRunning = false; }
        for (const k of BEDS) set(S[k].g.gain, 0, 0.5);
        for (const v of S.voices) { set(v.out.gain, 0, 0.075); v.id = null; v.phase = null; }
        envAcc = 1;
        return;
      }
      if (envAcc > (CM.Sound.mobile ? 0.68 : 0.5) || !env) { env = sample(g, R); envAcc = 0; }
      const z = R.z, prox = U.clamp((Math.log(z) - Math.log(8)) / (Math.log(56) - Math.log(8)), 0, 1);
      const minute = g.clock.minute, hr = Math.floor(minute / 60) % 24, night = hr < 6 || hr >= 22, act = ACT[hr] + (ACT[(hr + 1) % 24] - ACT[hr]) * (minute % 60) / 60;
      const we = CM.Model && CM.Model.dayType ? CM.Model.dayType(g.clock.y, g.clock.m, g.clock.d) === 'we' : false;
      const running = g.speed > 0 && !g.pending;
      if (wasRunning && !running) CM.Sound.stopCues();
      wasRunning = running;
      const under = U.smooth(R.cam.under), fol = !!R.follow;
      // 暂停时城市声音减弱，结算与跳月 / 跳年时几乎静音；地下视图变闷；跟随列车时环境让位给列车声
      let k = running ? 1 : (g.pending ? 0.2 : 0.55);
      k *= (1 - 0.4 * under) * (fol ? 0.39 : 1) * (R.layerFade > 0.5 ? 0.7 : 1);
      CM.Sound.setAmbFilter(under > 0.5 ? 510 : 9500);
      const e = env, work = !we && hr >= 8 && hr < 19, quiet = 1 - 0.55 * U.clamp(e.scenic + 0.5 * e.res - e.office - e.shop, 0, 1);   // 景区、居住区的道路声更轻
      const rush = !we && ((hr >= 7 && hr < 10) || (hr >= 17 && hr < 20));
      const lunch = hr >= 11 && hr < 14;
      const street = (night ? 0.52 : rush ? 1.2 : 1) * quiet * (1 + 0.24 * e.office);
      set(S.traffic.g.gain, 0.128 * e.traffic * (0.3 + 0.7 * prox) * act * street * k);
      set(S.traffic.f.frequency, 185 + 530 * prox * (0.6 + 0.4 * e.traffic));
      set(S.traffic.pan, e.trafficX * 0.6 * prox);
      set(S.hum.g.gain, (0.012 + 0.07 * e.urban * (1 - 0.65 * prox)) * (0.55 + 0.45 * act) * k);
      // 商铺街市：人声更密、周末更热闹；火车站大厅：人声加回响般的低语
      const people = (lunch ? 1.25 : 1) * e.shop + (work ? 0.42 : 0.16) * e.office + (rush ? 1.12 : 0.8) * e.rail;
      set(S.crowd.g.gain, 0.061 * people * Math.pow(prox, 1.3) * act * (we ? 1.35 : 1) * (night ? 0.5 : 1) * k);
      set(S.crowd.pan, (e.shop * e.shopX + e.rail * e.railX) / (e.shop + e.rail || 1) * 0.6);
      set(S.babble.g.gain, 0.048 * (e.shop + e.rail) * Math.pow(prox, 1.2) * act * (we ? 1.3 : 1) * (night ? 0.4 : 1) * k);
      set(S.babble.pan, (e.shop * e.shopX + e.rail * e.railX) / (e.shop + e.rail || 1) * 0.6);
      set(S.water.g.gain, 0.108 * e.water * (0.24 + 0.76 * prox) * k);
      set(S.water.pan, e.waterX * 0.6);
      set(S.leaves.g.gain, 0.042 * (e.green + 0.32 * e.res) * prox * (night ? 0.5 : 1) * k);
      set(S.leaves.pan, e.greenX * 0.6);
      set(S.wind.g.gain, 0.054 * (e.scenic + 0.24 * e.green) * (0.32 + 0.68 * prox) * k);
      set(S.wind.pan, e.scenicX * 0.5);
      // 机场：低频轰鸣与涡轮嘶声（深夜航班少）；工业：工作时段的机械嗡鸣；办公：写字楼空调低嗡
      set(S.jet.g.gain, 0.12 * e.air * (0.4 + 0.6 * prox) * (night ? 0.35 : 1) * k);
      set(S.jet.pan, e.airX * 0.6);
      set(S.jetHi.g.gain, 0.025 * e.air * prox * (night ? 0.3 : 1) * k);
      set(S.jetHi.pan, e.airX * 0.6);
      set(S.machine.g.gain, 0.083 * e.ind * prox * (work ? 1 : 0.3) * k);
      set(S.machine.pan, e.indX * 0.6);
      set(S.hvac.g.gain, 0.061 * e.office * prox * (0.6 + 0.4 * act) * k);
      set(S.hvac.pan, e.officeX * 0.6);
      trains(g, R, prox, running && CM.Settings.get('trainVol') > 0, under, z);
      // 偶发短音：只在运行中、近景、非地下视图时出现，概率按每秒计算
      if (running && under < 0.5 && !fol && CM.Settings.get('ambVol') > 0) {
        const r = function (perSec) { return Math.random() < perSec * step; }, pan = function () { return (Math.random() - 0.5) * 1.2; };
        const m = g.clock.m, rk = CM.curMap && CM.curMap().region;
        if (!night && hr >= 5 && hr < 19 && r(0.115 * e.green * prox)) oneShot('bird', 'amb', e.greenX * 0.6 + pan() * 0.4, 8);
        if (night && m >= 6 && m <= 9 && r(0.105 * (e.green + 0.2 * (1 - e.urban)) * prox)) oneShot('insect', 'amb', pan(), 10);
        if (!night && e.cong > 1.5 && prox > 0.45 && r(0.041 * Math.min(3, e.cong - 1.4))) oneShot('horn', 'amb', e.trafficX * 0.5 + pan() * 0.5, 14);
        if (rk === '中国内地' && g.clock.y < 2005 && !night && prox > 0.55 && r(0.08 * e.traffic)) oneShot('bikeBell', 'amb', pan(), 4);
        if (e.water > 0.25 && r(0.012 * e.water)) oneShot('ship', 'amb', e.waterX * 0.7, 30);
        // 分区短音（v2.2）
        const P = function (x) { return U.clamp(x * 0.7 + pan() * 0.3, -1, 1); };
        if (e.air > 0.15 && r(0.05 * e.air * (night ? 0.2 : 1))) oneShot('jetPass', 'amb', P(e.airX), 14);
        if (e.air > 0.3 && prox > 0.4 && r(0.04 * e.air)) oneShot('paChime', 'amb', P(e.airX), 20);
        if (e.rail > 0.3 && prox > 0.35 && !night && r(0.05 * e.rail)) oneShot('stationChime', 'amb', P(e.railX), 29);
        if (e.rail > 0.2 && !night && !e.station && r(0.015 * e.rail)) oneShot('trainHorn', 'amb', P(e.railX), 48);
        if (e.scenic > 0.2 && hr >= 6 && hr < 19 && r(0.025 * e.scenic)) oneShot(CM.mapId === 'pa' ? 'churchBell' : 'templeBell', 'amb', P(e.scenicX), 40);
        if (e.res > 0.25 && prox > 0.5 && r(0.03 * e.res * (night ? 0.5 : 1))) oneShot('dog', 'amb', P(e.resX), 18);
        if (e.shop > 0.2 && prox > 0.55 && !night && r(0.06 * e.shop)) oneShot('shopChime', 'amb', P(e.shopX), 8);
        if (rk === '中国台湾' && e.traffic > 0.2 && prox > 0.5 && !night && r(0.08 * e.traffic)) oneShot('scooter', 'amb', pan(), 5);
        if ((e.office > 0.15 || e.traffic > 0.35) && prox > 0.5 && r(0.06 * Math.max(e.office, e.traffic * 0.6))) oneShot('carPass', 'amb', P(e.officeX || e.trafficX), 4);
        if (e.ind > 0.2 && prox > 0.45 && work && r(0.034 * e.ind)) oneShot('clank', 'amb', P(e.indX), 13);
        if (e.ind > 0.25 && prox > 0.55 && work && r(0.02 * e.ind)) oneShot('reverseBeep', 'amb', P(e.indX), 15);
      }
    },
  };
  CM.Soundscape = Soundscape;
})(window.CM);
