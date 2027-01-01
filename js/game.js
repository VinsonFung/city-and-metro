'use strict';
// 游戏状态与流程：时钟、日/月结算、跳月/跳年、建设草案、预测与存档序列化
(function (CM) {
  const U = CM.U, CFG = CM.CFG, D = CM.DATA, M = CM.Metro;
  const DAY_END = 1440 - 1e-6;

  function Game() {
    U.Emitter.call(this);
    this.speed = 0;
    this.pending = null;
    this.jumping = null;
    this.draft = null;
    this.events = [];
    this.history = [];
    this.netVersion = 0;
    this.opsVersion = 0;
    this.xferV = 1;
    this.rev = 0;            // 持久状态版本：日结算、建设、票价等变化时递增（时钟另行比较）
    this.favs = { stations: [], lines: [] };
  }
  Game.prototype = Object.create(U.Emitter.prototype);
  CM.Game = Game;
  Game.prototype.touch = function () { this.rev++; };
  Game.prototype.emit = function (event, data) {
    if (this._settlementEvents) { this._settlementEvents.push([event, data]); return; }
    // 界面监听器失败不影响模拟或同一事件的其他监听器。
    for (const fn of (this._h[event] || []).slice()) {
      try { fn(data); } catch (error) { console.error('游戏事件处理失败：' + event, error); }
    }
  };

  // 开局与无有效缓存的读档完成四轮交通求解：createGen / restoreGen 交给工作线程流水线（等待时让出 CM.SIM_WAIT），
  // 由载入界面驱动、不阻塞页面；create / restore 为同步版本（主线程求解，结果逐位相同）
  function drain(gen) { for (;;) { const r = gen.next(); if (r.done) return r.value; } }
  const lp = function (p, label) { if (CM.loadProgress) CM.loadProgress(p, label); };
  Game.create = function (opts) { return drain(Game.createGen(opts, true)); };
  Game.restore = function (s) { return drain(Game.restoreGen(s, true)); };
  // 片区提前开放的人口门槛按哪份人口比较：一图两城各按自己的人口曲线增长时（v3.9 广州—佛山），比较片区所属城市的人口；否则比较全图人口
  Game.regionPopFn = function (city, tot) {
    // 只有片区进入提前开放窗口时才需要人口，本月所有候选片区共用一次汇总。
    let sides;
    return function (rg) {
      if (sides === undefined) sides = CM.Juris?.sidePop?.(city) || null;
      if (sides) return sides[CM.Juris.regionOf(rg)] || 0;
      tot ||= city.totals();
      return tot.pop;
    };
  };
  Game.createGen = function* (opts, sync) {
    const g = new Game();
    let complete=false;
    try {
      g.id = U.uid('g');
      g.mapId = CM.mapId || 'gz';   // 当前地图（CM.useMap 已切换好数据）
      g.name = opts.name || ((D.city || '广州') + ' ' + CFG.START.y);
      g.mode = opts.mode;
      g.seed = opts.seed || (CFG.START.y * 10000 + 101);
      if (opts.tutorial) g.tutorial = { step: 0, done: [], started: Date.now() };
      g.noTasks = opts.mode === 'free' && !opts.tutorial && !!opts.noTasks;   // 自由建造关闭任务（v4.1）：不发布任何任务
      g.createdAt = Date.now();
      if (CM.Traits) CM.Traits.Arch.attach(g);   // 考古发现（v3.0）：新局没有发现，清掉同一地图上一局的展示加成
      g.clock = Object.assign({}, CFG.START);
      if (CM.applyMoneyEra) CM.applyMoneyEra(g.clock.y, g.clock.m);   // 货币时期（巴黎）：显示货币随日期
      g.city = new CM.City();
      const mayAdvance = !opts.tutorial && opts.mode === 'free';
      const pre = mayAdvance && opts.startYear && Math.round(opts.startYear) > CFG.START.y;
      lp(0.06, '准备地图');
      yield* g.city.generateGen(g.seed, g.clock.y);
      g.city.clockY = g.clock.y + (g.clock.m - 1) / 12;
      // 首轮需求即使用与读档相同的建设范围，避免全图开局遗漏设施并在读档后突增。
      g.unlockAll = opts.mode === 'free' && !opts.tutorial && !!opts.unlockAll; g.city.unlockAll = g.unlockAll;
      lp(0.2, '生成城市与道路');
      g.model = new CM.Model(g.city, { deferDemand: true });
      g.model.habitAge = Game.habitAge(g);
      g.model.setYear(g.clock.y);
      g.model.setDayType(CM.Model.dayType(g.clock.y, g.clock.m, g.clock.d));
      g.traffic = { v: CFG.TRAFFIC_MODEL };
      yield* g.model.buildZonesGen();
      yield* g.model.buildDemandGen(sync);
      g.net = M.empty();
      g.mapInit = buildInitialNetwork(g);   // 开局既有地铁（东京 1950 年等），只在新建时生成一次，随存档保存
      g.compiled = M.compile(g.net, g.city);
      g.model.setNetwork(g.compiled, false, yield* g.model.computeAccessGen(g.compiled));
      lp(0.3, '建立交通模型');
      g.econ = new CM.Economy(g.mode, g.clock.y, g.clock.m);
      if (CM.Guangfo) CM.Guangfo.seed(g.econ);
      g.model.fare = g.econ.fare; g.model.crossFee = g.econ.cross;
      g.tasks = new CM.Tasks();
      g.model.onSolveProgress = function (f) { lp(0.3 + (pre ? 0.08 : 0.62) * f, '计算居民出行'); };
      try { if (sync) g.model.solveNow(4); else yield* g.model.solveGen(4); } finally { g.model.onSolveProgress = null; }
      g.econ.startMonth(g.clock.y, g.clock.m);
      const e0 = D.events && D.events[0];
      if (e0) g.logEvent({ tag: e0.tag || '史实', title: e0.title, desc: e0.desc });
      g.firedEvents = { 0: 1 };
      g.tasks.monthly(g).forEach(function (o) { g.logTask(o); });
      // 城市经济：真实城市开局即接入（教程不启用）；开局当月已发生的经济事件一并记录
      if (CM.Macro) for (const x of CM.Macro.create(g) || []) g.logMacroEvent(x);
      g.recordHistory();
      if (CM.Eras) { const er = CM.Eras.month(g); if (er) g.logEra(er, false); }
      // 自由建造选项（v2.2）：解锁全图（未开放区域也可建设，城市仍按历史开放与发展）；自定义起始年份（先按默认开局年份生成，
      // 再逐月快速推演到所选年份的 1 月，见 prehistoryGen）
      const sy = mayAdvance && opts.startYear ? U.clamp(Math.round(opts.startYear), CFG.START.y, CFG.growth.histEnd || 2020) : 0;
      if (sy > CFG.START.y) yield* g.prehistoryGen(sy, sync, opts.onProgress);
      if (CM.BgNet) CM.BgNet.noteBase(g);
      if (CM.Eras) CM.Eras.ensureBases(g);   // 城市发展对比基准：本局开始规划时（v2.2 阶段可视化）
      if (CM.Milestones) CM.Milestones.onStart(g);
      CM.Urban?.init(g);
      complete=true;
      return g;
    } finally {
      if(!complete&&g.model){
        g.model.retired=true;
        g.model.cancelPredict();
        if(CM.CarPool)CM.CarPool.pump();
        if(CM.OdPool)CM.OdPool.pump();
      }
    }
  };

  // 开局时已运营的真实地铁：直接属于玩家，不收取历史建设费；之后正常产生运营费用与票款，可改造、扩建或拆除
  function buildInitialNetwork(g) {
    const IN = D.initialNetwork; if (!IN) return null;
    const net = g.net, city = g.city, desc = [], byName = {};
    for (const L of IN.lines) {
      const lid = M.newLine(net);
      if (L.color) net.lines[lid].color = L.color;
      if (L.name) net.lines[lid].name = L.name;
      if (L.model) net.lines[lid].model0 = L.model;   // 开局列车的车型
      let prev = null, first = null, count = 0;
      // st[5]：这一站与到这一站的区间的建设方式
      const stationOf = function (st) {
        // 同名车站为换乘站（北京 1 号线与环线在复兴门换乘，v2.4）：共用同一座车站
        let sid = byName[st[0]];
        if (!sid) {
          sid = M.addStation(net, st[1], st[2], { size: st[3] || L.size || 'M', type: st[5] || L.type || 'underground' }, city);
          const s = net.stations[sid]; s.name = st[0]; s.built = [st[4] || L.year || CFG.START.y, 1]; s.site = [s.x, s.y]; s.inherited = true;
          byName[st[0]] = sid; count++;
        }
        return sid;
      };
      for (const st of L.stations) {
        const sid = stationOf(st);
        if (prev) M.addSegment(net, lid, prev, sid, [], st[5] || L.type || 'underground');
        if (!first) first = sid;
        prev = sid;
      }
      if (L.loop && prev && first && prev !== first) M.addSegment(net, lid, prev, first, [], L.type || 'underground');   // 环线：首尾相连
      // 支线（v2.6）：从本线的某座车站分出去
      for (const b of L.branches || []) {
        let p = byName[b.from];
        for (const st of b.stations) { const sid = stationOf(st); if (p) M.addSegment(net, lid, p, sid, [], st[5] || L.type || 'underground'); p = sid; }
      }
      const nSt = L.stations.length + (L.branches || []).reduce(function (s, b) { return s + b.stations.length; }, 0);
      desc.push(net.lines[lid].name + (L.loop ? '（环线，' : ' ' + L.stations[0][0] + '—' + L.stations[L.stations.length - 1][0] + '（') + nSt + ' 站）');
    }
    M.normalizeLines(net);
    for (const id in net.segments) { net.segments[id].built = [IN.year || CFG.START.y, 1]; net.segments[id].inherited = true; }
    return { metro: (IN.note ? IN.note + '：' : '') + desc.join('；'), year: CFG.START.y };
  }

  // 自定义起始年份的开局推演（v2.2，仅自由建造）：从默认开局逐月推进到 toYear 年 1 月，按与每月结算相同的规则处理历史事件、
  // 城市经济、机场关闭、填海、道路、地标、区域开放与人口就业增长；不逐月计算交通（每 5 年刷新一次道路可达性），不弹出提示。
  // 开局前的事件与经济变化记入城市纪事；推演结束后按所选年份重新开账，发布当年的任务，统计从所选年份开始
  Game.prototype.prehistoryGen = function* (toYear, sync, onProgress) {
    const city = this.city, model = this.model, y0 = this.clock.y;
    let n = 0;
    while (U.ymIndex(this.clock.y, this.clock.m) < U.ymIndex(toYear, 1)) {
      let y = this.clock.y, m = this.clock.m + 1; if (m > 12) { m = 1; y++; }
      this.clock = Object.assign({}, this.clock, { y: y, m: m, d: 1 });
      const yr = y + (m - 1) / 12;
      if (m === 1 && onProgress) onProgress(y, toYear);
      if (m === 1) lp(0.38 + 0.45 * (y - y0) / Math.max(1, toYear - y0), '推演城市发展 · ' + y + ' 年');
      city.applyReplan(yr);
      if (CM.applyMoneyEra) CM.applyMoneyEra(y, m);
      model.setYear(yr);
      D.events.forEach((e, k) => { if (!this.firedEvents[k] && U.ymIndex(e.y, e.m) <= U.ymIndex(y, m)) { this.firedEvents[k] = 1; if (CM.Eras) CM.Eras.applyStrike(this, e); this.logEvent({ tag: e.tag, title: e.title, desc: e.desc + (CM.Eras ? CM.Eras.fxNote(e) : "") }); } });
      if (this.macro && CM.Macro) for (const x of CM.Macro.month(this, y, m)) this.logMacroEvent(x);
      const ef = this.macro && CM.Macro ? CM.Macro.cityFactors(this) : null;
      if (D.airport && yr >= D.airport.closeYear + ((D.airport.closeM || 8) - 1) / 12 && city.lu.some(function (v) { return v === CM.LU.AIRPORT; })) city.closeAirport();
      let roads = false;
      for (const r of city.applyReclaim(y)) { roads = true; this.logEvent({ tag: r.tag || '史实', title: '填海成陆：' + r.name, desc: r.desc || '' }); }
      city.clockY = yr;
      if (city.applyRoads(y)) roads = true;
      city.activateLandmarks(y);
      const popOf = Game.regionPopFn(city);
      for (let k = 0; k < city.regions.length; k++) {
        const rg = city.regions[k];
        if (city.regionOpen[k] || rg.open == null) continue;
        if (rg.id === 'airport' && D.airport && D.airport.closeYear < 9999 && yr < D.airport.closeYear + ((D.airport.closeM || 8) - 1) / 12) continue;
        const byYear = U.ymIndex(y, m) >= rg.openYm, early = !byYear && rg.pop && U.ymIndex(y, m) >= rg.openYm - 12 * (ef && ef.dev > 0.02 ? 4 : 3) && popOf(rg) >= rg.pop * (ef && ef.dev < -0.03 ? 1.03 : 1);
        if (byYear || early) { city.openRegion(k, y, m); this.logEvent({ tag: byYear ? '史实' : '模拟', title: '新区域开放：' + rg.name, desc: (byYear ? '参考 ' + rg.open + ' 年开放' : '城市人口增长，提前开放（参考 ' + rg.open + ' 年）') + (rg.note ? '。' + rg.note : '') + city.openNote(k) }); roads = true; }
      }
      const econF = this.macro && CM.Macro ? CM.Macro.applyFactors(this) : null;
      yield* city.growMonthGen({ year: yr, monthIndex: this.ym(), zoneAccess: model.zoneAccessNorm, cellWalk: null, coverage: 0, econ: econF });
      if (roads) city.updateStreets();
      if (this.macro && CM.Macro) CM.Macro.sample(this);
      if (CM.Eras) { const er = CM.Eras.month(this); if (er) this.logEra(er, false); }
      // 每 5 年刷新一次道路网络与可达性（新区、道路与人口分布改变了出行条件）
      // 推演中途只算工作日（v2.9 性能）：城市发展只用工作日早高峰的小区可达性与工作日的通勤、拥堵（macro.js），
      // 周末各时段与工作日各自独立迭代，不算它们推演出的城市逐格相同；周末留到推演结束时与工作日一起完整求解
      if (m === 1 && (y - y0) % 5 === 0) {
        city.buildGraphs(); const C = M.compile(this.net, city);
        yield* model.refreshCityGen(C, sync);
        this.compiled = C; if (sync) model.solveNow(1, ['wd']); else yield* model.solveGen(1, ['wd']);
      }
      if ((++n & 3) === 0) yield;
    }
    city.updateStreets(); city.buildGraphs();
    const C = M.compile(this.net, city);
    yield* model.refreshCityGen(C, sync);
    this.compiled = C;
    model.setYear(this.clock.y); model.setDayType(CM.Model.dayType(this.clock.y, this.clock.m, this.clock.d));
    model.onSolveProgress = function (f) { lp(0.84 + 0.12 * f, '计算居民出行'); };
    try { if (sync) model.solveNow(4); else { yield* model.solveGen(2); model.wake(4); } } finally { model.onSolveProgress = null; }
    // 按所选年份重新开账：票价、拨款口径与任务从这一年开始；开局前的任务与统计不保留
    this.econ = new CM.Economy(this.mode, this.clock.y, this.clock.m);
    model.fare = this.econ.fare; model.crossFee = this.econ.cross;
    if (this.macro && CM.Macro) CM.Macro.sync(this);
    this.startYear = this.clock.y;
    this.tasks = new CM.Tasks();
    this.events = this.events.filter(function (e) { return e.tag !== '任务'; });
    this.econ.startMonth(this.clock.y, this.clock.m);
    this.tasks.monthly(this).forEach((o) => this.logTask(o));
    this.history = [];
    this.recordHistory();
    this.name = this.name.replace(/\d{4}$/, String(this.clock.y));
    this.logEvent({ tag: '自由建造', title: '从 ' + this.clock.y + ' 年开始规划', desc: CFG.START.y + '–' + (this.clock.y - 1) + ' 年的城市发展按历史资料与发展规则推演，开局时' + (this.mapInit && this.mapInit.metro ? '只有既有地铁' : '尚无地铁') + '。' });
  };

  Game.prototype.year = function () { return this.clock.y + (this.clock.m - 1) / 12 + (this.clock.d - 1) / 365; };
  Game.prototype.ym = function () { return U.ymIndex(this.clock.y, this.clock.m); };
  Game.prototype.logEvent = function (e) {
    e.y = e.y || this.clock.y; e.m = e.m || this.clock.m;
    this.events.push(e);
    if (this.events.length > 400) this.events.shift();
    this.emit('event', e);
  };
  // 经济事件：记入城市纪事的事件列表（史实 / 模拟），说明本城受影响的程度
  Game.prototype.logEra = function (er, toast) {
    const E = CM.Eras, e = er.era, to = E.endOf(E.list().indexOf(e));
    if (er.prev && er.prev.text) {
      const pe = E.byId(er.prev.id);
      this.logEvent({ tag: '阶段总结', title: '阶段总结：' + (pe ? pe.name : er.prev.id), desc: er.prev.text });
      if (CM.Milestones) CM.Milestones.onEra(this, pe, er.prev, 'end');
    }
    this.logEvent({ tag: e.tag || '史实', title: '进入发展阶段：' + e.name + '（' + e.from + (to ? '–' + to : ' 年起') + '）', desc: e.summary || '' });
    if (CM.Milestones) CM.Milestones.onEra(this, e, null, 'start');
    if (toast) this.emit('era', er);   // 阶段横幅（界面显示；跳月期间待结束后显示）
  };

  Game.prototype.logMacroEvent = function (x) {
    const ev = x.ev, f = x.f, k = f.k, neg = Math.min.apply(null, ev.lv) < 0;
    const peak = ev.lv.reduce(function (a, v) { return Math.abs(v) > Math.abs(a) ? v : a; }, 0) * k;
    const lvl = Math.abs(peak) < 0.005 ? '较小' : (Math.abs(peak) < 0.02 ? '中等' : (Math.abs(peak) < 0.045 ? '较大' : '严重'));
    const sim = ev.tag === '模拟', name = ev.title.replace(/^模拟：/, '');
    this.logEvent({ tag: ev.tag || '史实', kind: 'econ', econId: ev.id, title: (sim ? '经济（模拟）：' : '经济：') + name, desc: ev.desc + (neg ? ' 对本城经济的影响：' + lvl + '。' : ' 对本城经济的带动：' + lvl + '。') + (CM.Eras ? CM.Eras.macroNote(ev.id) : '') });
    this.emit('histEvent', { y: ev.y || this.clock.y, m: ev.m || this.clock.m, tag: ev.tag || '史实', title: name, desc: ev.desc, econ: true, neg: neg, lvl: lvl, fx: CM.Eras ? CM.Eras.macroFx(ev.id) : null });
    this.emit('macroEvent', x);
  };
  Game.prototype.logTask = function (o) {
    const t = o.task;
    if(o.type==='development')return CM.Development.completed(this,t);
    if(o.type==='expired'){this.logEvent({tag:'任务',title:'挑战结束 · '+t.title,desc:'未获得奖励，拨款和满意度不受影响。'});return;}
    if (o.type === 'issued') { this.logEvent({ tag: '任务', title: '新任务：' + t.title, desc: t.desc }); this.emit('toast', { kind: 'info', text: '新任务：' + t.title }); }
    else if (o.type === 'done' && t.partial) { this.logEvent({ tag: '任务', title: '任务部分完成：' + t.title, desc: (t.desc ? t.desc + ' ' : '') + (this.econ.mode === 'challenge' ? '主体目标已达成，获得奖励拨款 ' + U.fmtMoney(t.reward) + '，拨款不受影响。' : '') }); this.emit('toast', { kind: 'good', text: '任务部分完成：' + t.title + '（城市发展 → 发展历程 可查看详情）' }); }
    else if (o.type === 'done') { this.logEvent({ tag: '任务', title: '任务完成：' + t.title, desc: (t.desc ? t.desc + ' ' : '') + (this.econ.mode === 'challenge' ? '获得奖励拨款 ' + U.fmtMoney(t.reward) + '。' : '') }); this.emit('toast', { kind: 'good', text: '任务完成：' + t.title + '（城市发展 → 发展历程 可查看详情）' }); }
    else if (o.type === 'lapsed') { this.logEvent({ tag: '任务', title: '可选任务到期：' + t.title, desc: '这项任务要把地铁修进风景区，是可选的，未完成没有惩罚。' }); this.emit('toast', { kind: 'info', text: '可选任务到期：' + t.title }); }
    else if (o.type === 'withdrawn') { this.logEvent({ tag: '任务', title: '任务撤销：' + t.title, desc: (t.why || '设施已停用或当前无法接驳') + '，任务取消，没有奖惩。' }); this.emit('toast', { kind: 'info', text: '任务撤销：' + t.title }); }
    // 可选挑战（v2.3）：只提示，玩家在任务面板中决定是否接受
    else if (o.type === 'offer') { this.logEvent({ tag: '任务', title: '可选挑战：' + t.title, desc: (t.theme ? t.theme + '。' : '') + t.desc }); this.emit('toast', { kind: 'info', text: '新的可选挑战：' + t.title, offer: t.id }); }
  };

  // ---------------- 时钟 ----------------
  Game.prototype.setSpeed = function (s) { this.speed = this.settlementError ? 0 : s; this.emit('speed', this.speed); };
  // 重试保留快进的原目标与收支报告起点，避免从中途又多跳一整段。
  Game.prototype.failSettlement = function (error) {
    const jump = this.jumping;
    if (jump) {
      clearTimeout(jump.waitTimer);
      if (CM.CarPool && CM.CarPool.onReq === jump.resume) CM.CarPool.onReq = null;
    }
    this.settlementRetry = { jump: jump, speed: this.speed };
    this.jumping = this.pending = null;
    this.settlementError = error;
    this.setSpeed(0);
    console.error('时间推进失败', { map: this.mapId, date: [this.clock.y, this.clock.m, this.clock.d], target: jump?.target, rebuildingTraffic: !!this._settlementTrafficNeedsRebuild }, error);
    this.emit('settlementError', error);
  };
  Game.prototype.retrySettlement = function () {
    const retry = this.settlementRetry;
    this.settlementError = this.settlementRetry = null;
    if (!retry) return;
    const jump = retry.jump;
    if (!jump) { this.setSpeed(retry.speed || 1); return; }
    this.jumping = { ...jump, waiting: false, next: false, resume: null,
      gen: this.jumpGen(...jump.target, jump.total) };
    this.emit('jump', this.jumping);
  };

  Game.prototype.settlementCheckpoint = function (monthEnd) {
    const { clock, econ, rev } = this;
    const lastDay = { clock: { ...clock }, rev, speed: this.speed, cur: { ...econ.cur }, funds: econ.funds, lastDay: econ.lastDay, cityAccounts: econ.cityAccounts && { ...econ.cityAccounts, cash: { ...econ.cityAccounts.cash }, capital: { ...econ.cityAccounts.capital }, cur: M.clone(econ.cityAccounts.cur) } };
    econ.captureBalances(lastDay);
    if (!monthEnd) return lastDay;

    const { ledger, flow, ...accounts } = econ;
    lastDay.accounts = { ...accounts, ...M.clone(accounts), revIdx: econ.revIdx, ledger: ledger.slice(), flow: flow.slice() };
    lastDay.city = this.city.monthCheckpoint(clock.y + (clock.m === 12 ? 1 : 0));
    lastDay.trafficYear = this.model.year;
    if (this.jumping) lastDay.jumpTraffic = { lastRefresh: this.jumping.lastRefresh, deferred: this.jumping.deferred };
    const state = lastDay.state = {
      compiled: this.compiled, events: this.events.slice(), history: this.history.slice(), urbanState:this.urbanState,
      congRef: this.congRef && { ...this.congRef }, eraBase: this.eraBase, xlNoted: this.xlNoted,
      _graphsDirty: this._graphsDirty, _compKey: this._compKey, _demandRef: this._demandRef,
      _seenNet: this._seenNet, _seenFare: this._seenFare, _seenFleet: this._seenFleet,
      trafficChangedYm: this.trafficChangedYm, taskRecheckYM: this.taskRecheckYM,
    };
    state.tasks = Object.assign(new CM.Tasks(), this.tasks, M.clone(this.tasks));
    for (const key of ['firedEvents', 'foresight', 'macro', 'corp', 'fleet', 'milestones', 'bgBase', 'eraLog', 'plan']) {
      state[key] = this[key] && M.clone(this[key]);
    }
    return lastDay;
  };
  Game.prototype.restoreSettlementCheckpoint = function* (lastDay) {
    this.econ.recoverBalances(lastDay);
    this.clock = lastDay.clock;
    this.rev = lastDay.rev;
    // 只撤销经营失败带来的自动暂停，保留结算期间玩家主动暂停的操作。
    if (this.econ.failed && lastDay.accounts && !lastDay.accounts.failed) this.speed = lastDay.speed;
    if (!lastDay.city) {
      Object.assign(this.econ, { cur: lastDay.cur, funds: lastDay.funds, lastDay: lastDay.lastDay });
      if (lastDay.cityAccounts) this.econ.cityAccounts = lastDay.cityAccounts;
      this.model.setDayType(this.dayType());
      return;
    }
    Object.assign(this, lastDay.state);
    if (this.jumping && lastDay.jumpTraffic) Object.assign(this.jumping, lastDay.jumpTraffic, { weekendModel: null });
    for (const [target, state] of [[this.econ, lastDay.accounts], [this.city, lastDay.city]]) {
      for (const key of Object.keys(target)) if (!Object.hasOwn(state, key)) delete target[key];
      Object.assign(target, state);
    }
    this.city.foresight = this.foresight;
    if (CM.SimPlan) CM.SimPlan.attach(this);
    if (CM.Macro && this.macro) CM.Macro.sync(this);
    if (CM.applyMoneyEra) CM.applyMoneyEra(this.clock.y, this.clock.m);
    yield* this.rebuildSettlementTraffic(lastDay.trafficYear);
  };
  Game.prototype.rebuildSettlementTraffic = function* (year) {
    // 从当前城市和正式线网重建，全部时段可用后才替换半途中断的交通模型。
    const previous = this.model;
    if (this.jumping) this.jumping.weekendModel = null;
    this._settlementTrafficNeedsRebuild = true;
    previous.cancelPredict();
    previous.epoch = (previous.epoch || 0) + 1;
    this._trafficCacheTarget = null;
    const model = new CM.Model(this.city, { deferDemand: true });
    model.rampMonth=this.traffic?.rampMonth;
    model.habitAge = Game.habitAge(this);
    model.fare = this.econ.fare;
    model.crossFee = this.econ.cross;
    if (this.fleet && CM.Fleet) model.fleetSource = net => CM.Fleet.plan(this, net);
    model.setYear(year);
    model.setDayType(this.dayType());
    model.syncSolve = true;
    try {
      yield* model.refreshCityGen(this.compiled);
      yield* model.solveGen(1);
      if (!model.trafficReady()) throw new Error('客流数据未准备好，无法结算票款和运营费用。');
    } finally { model.syncSolve = false; }
    previous.retired = true;
    this.model = model;
    this._settlementTrafficNeedsRebuild = false;
    if (this.draft) {
      this.draft.compVer = this.draft.evalVer = -1;
      this.invalidatePrediction();
    }
    this.emit('settlementRollback');
  };
  // 普通时钟与快进共用同一提交点。仅在完整的一天和必要的月初结算成功后发布事件。
  Game.prototype.settleDay = function* (resetMinute) {
    for (let attempt = 0; ; attempt++) {
      const { y, m, d } = this.clock;
      const monthEnd = d === U.daysInMonth(y, m);
      const lastDay = this.settlementCheckpoint(monthEnd);
      const notices = this._settlementEvents = [];
      const model = this.model, previousSync = model.syncSolve;
      if (attempt) model.syncSolve = true;
      let committed = false, error;
      try {
        if (resetMinute) this.clock.minute = 0;
        const crossed = this.endDay();
        if (crossed !== monthEnd) throw new Error('日结日期未正确推进');
        if (crossed) {
          if (!(yield* this.monthGen())) throw new Error('月度账目未完成');
          const cur = this.econ.cur, previous = this.econ.ledger[this.econ.ledger.length - 1];
          if (cur.y !== this.clock.y || cur.m !== this.clock.m || cur.closed || !previous?.closed ||
              previous.y !== y || previous.m !== m) throw new Error('月度账目未完成');
        }
        if (!Number.isFinite(this.econ.funds) || !Number.isFinite(this.econ.capex)) throw new Error('结算余额无效');
        committed = true;
      } catch (e) { error = e; }
      finally {
        this._settlementEvents = null;
        model.syncSolve = previousSync;
      }

      if (committed) {
        if (monthEnd && CM.Folks && this === CM.game) {
          try { CM.Folks.monthly(this); } catch (error) { console.warn('市民故事更新失败', error); }
          try { CM.CircleLife?.tick(this); CM.Circle?.tick(this); } catch (error) { console.warn('地铁圈月度回访失败', error); }
        }
        for (const [event, value] of notices) this.emit(event, value);
        return;
      }
      yield* this.restoreSettlementCheckpoint(lastDay);
      if (attempt) throw error || new Error('时间推进失败');
      console.warn('重新结算当前日期', error);
    }
  };
  Game.validImpact = function (r) {
    return !!r && r.status === 'done' && Array.isArray(r.at) && r.at.length === 2 && r.at.every(Number.isFinite) &&
      ['base', 'draft'].every(k => r[k] && ['car', 'commute', 'cong'].every(v => Number.isFinite(r[k][v]))) &&
      ['roads', 'roadsWorse'].every(k => Array.isArray(r[k]) && r[k].length <= 5 && r[k].every(v => typeof v.name === 'string' && ['vc0', 'vc1', 'delta'].every(n => Number.isFinite(v[n]))));
  };
  Game.prototype.updateTrafficImpact = function () {
    const plan = this._impactPlan, m = this.model;
    if (!plan) return;
    // 未接线的车站只改变编辑版本。报告从启动到回收都以运营线网版本为准。
    if (plan.version !== this.opsVersion) {
      this._impactPlan = null;
      if (this.impactReport?.status !== 'done') this.impactReport = null;
      return;
    }
    // 先完成正式客流和任务复核，再让对比预测占用求解器。
    if (this.draft || this.pending || this.jumping || m.predJob || !m.settled || m.dailyStale || !m.trafficReady() || m.hasReviewWork()) return;
    const cityVersion = this.city.version, roadVersion = this.city.roadVersion, year = m.year, fare = CM.Model.fareKey(m.fare);
    this.impactReport = { status: 'calculating', at: [this.clock.y, this.clock.m] };
    const beforeC = M.compile(plan.before, this.city);
    m.predict(this.compiled, plan.lines, res => {
      if (this._impactPlan !== plan || m.retired) return;
      if (this.opsVersion !== plan.version || this.city.version !== cityVersion || this.city.roadVersion !== roadVersion || m.year !== year || CM.Model.fareKey(m.fare) !== fare) {
        this.impactReport = { status: 'waiting', at: [this.clock.y, this.clock.m] }; return;
      }
      this._impactPlan = null;

      this.impactReport = { status: 'done', at: [this.clock.y, this.clock.m], stable: !!res.stable,
        base: res.base, draft: res.draft, roads: res.roads || [], roadsWorse: res.roadsWorse || [], lines: res.lines || [], stations: res.stations || [], lineLF: res.lineLF || [], hot: res.hot || [], induced: res.induced || null, cost: plan.cost || 0, summary: plan.summary || "", ops: CM.Impact ? CM.Impact.opsInputs(this, beforeC, this.compiled) : null };
      this.touch(); this.emit('trafficImpact');
    }, beforeC);
  };
  // 有结果才追加短时间片。切图、跳月、手势和旧任务都交回正常帧循环。
  Game.prototype.resumeTraffic = function () {
    const model = this.model, pending = this.pending;
    if (this._trafficQueued || !model || model.retired || this.jumping || this.settlementError ||
        CM.frameBudget?.active || CM.R?.interacting || CM.isLoading?.() || (!pending && !model.waitingForWorker)) return;
    const epoch = model.epoch, prediction = model.predJob;
    this._trafficQueued = true;
    nextTask(() => {
      this._trafficQueued = false;
      if (this !== CM.game || model !== this.model || model.retired || epoch !== model.epoch ||
          pending !== this.pending || prediction !== model.predJob || this.jumping || this.settlementError ||
          CM.frameBudget?.active || CM.R?.interacting || CM.isLoading?.() || globalThis.document?.hidden) return;
      if (pending) { this.stepPending(3); return; }
      if (!model.waitingForWorker || model.solving || model.refreshing) return;
      try { model.step(2); }
      catch (error) {
        if (prediction) { model.cancelPredict(); this.invalidatePrediction(); }
        else this.pending = this.rebuildSettlementTraffic(model.year);
      }
    });
  };
  // 使用正式线网。交通求解完成后即使暂停也能领奖，同一批结果只检查一次。
  Game.prototype.checkTaskResults = function () {
    const model = this.model, tasks = this.tasks;
    if (this.tutorial || this.noTasks || this.jumping || this.pending || (!tasks.active.length && !tasks.development) ||
        !model.settled || model.dailyStale) return;
    if (this._taskResult === model.daily && this._taskList === tasks.active &&
        this._taskCount === tasks.active.length && this._taskYM === this.ym()) return;
    if (!model.trafficReady() || model.hasReviewWork()) return;
    this._taskResult = model.daily;
    this._taskList = tasks.active;
    this._taskYM = this.ym();
    const done = tasks.quickCheck(this);
    this._taskCount = tasks.active.length;
    if (done.length) {
      done.forEach(o => this.logTask(o));
      this.touch();
      this.emit('tasksUpdated');
    }
  };
  Game.prototype.update = function (dt) {
    if (this.settlementError) return;
    // 交通求解的每帧预算（v2.3 高密度线网）：上一帧除求解外的主线程耗时较少时，把余量让给求解（最多 solverBudgetMaxMs），
    // 大线网改线后更快收敛；画面吃紧时回到基础预算，不降低帧率
    // 镜头移动、拖动时（v2.5 性能）优先保证画面与输入：求解和月结只拿最低预算。只改调度，计算轮次与结果不变
    const P = CFG.perf, moving = !!(CM.R && CM.R.interacting), other = Math.max(0, ((CM.R && CM.R.lastFrameMs) || 0) - (this._solveMs || 0));
    const budget = CM.frameBudget ? CM.frameBudget.solver(P) : moving ? P.solverInputMs : U.clamp((P.frameTargetMs || 13) - other, P.solverBudgetMs, P.solverBudgetMaxMs || P.solverBudgetMs);
    if (this.jumping) {
      // 等待期间由工作线程完成消息唤醒。帧循环只负责挂起恢复或丢失消息时的兜底。
      const j = this.jumping;
      if (!j.next && (!j.waiting || performance.now() >= j.pollAt)) this.stepJump();
      return;
    }
    if (this.pending) { this.stepPending(); return; }
    if (this._settlementTrafficNeedsRebuild) {
      if (this.speed > 0) this.pending = this.ensureSettlementTraffic();
      return;
    }
    if (this.speed > 0 && !this.econ.failed && !this.draft?.liveSnap) {
      try { this.advanceClock(dt); }
      catch (error) { this.failSettlement(error); return; }
      if (this.pending) return;
    }
    const ts = performance.now();
    try { this.model.step(budget); }
    catch (error) {
      console.warn('恢复交通计算', error);
      if (this.model.predJob) {
        this.model.cancelPredict();
        this.invalidatePrediction();
      } else this.pending = this.rebuildSettlementTraffic(this.model.year);
      return;
    }
    this._solveMs = performance.now() - ts;
    if(CM.TrafficCache)CM.TrafficCache.tick(this);
    if(this.model.trafficReady()&&this.tasks.active.some(t=>t.type==='zoneCong'&&!t.metric))this.tasks.rebaseCongestion(this);
    if(this.model.trafficReady()&&!this.model.hasReviewWork()&&this.taskRecheckYM===this.ym()){
      this.taskRecheckYM=null;this.tasks.monthly(this).forEach(o=>this.logTask(o));this.touch();this.emit('tasksUpdated');
    }
    this.checkTaskResults();
    this.updateTrafficImpact();
  };
  // 日终：按当天的日类型（工作日 / 周末）结算票款与运营费用，推进日期；返回是否跨月
  Game.prototype.dayType = function () { return CM.Model.dayType(this.clock.y, this.clock.m, this.clock.d); };
  Game.prototype.endDay = function () {
    const dt = this.dayType();
    this.econ.day(this.model.dailyFor(dt), this.compiled, this.clock.y, dt, CM.CityLink.dayIncome(this, dt), this.econ.cityAccounts ? CM.Guangfo.trafficWeights(this, dt) : null);
    // 车站商业开发（TOD，v2.3）：广告与商铺租金，按当天客流逐日计入非票务收入；v2.5 起逐日扣除开发后的运营与维护成本
    if (CM.TOD) { const v = CM.TOD.daily(this, dt); if (v.rev > 0) this.econ.income('commerce', v.rev, v.revBy); if (v.cost > 0) this.econ.spend('todCost', v.cost, v.costBy); }
    this.clock.d++;
    this.rev++;
    if (this.clock.d > U.daysInMonth(this.clock.y, this.clock.m)) {
      this.clock.d = 1;
      this.econ.closeMonth();
      const f = this.econ.checkFailure(this.clock.y, this.inTransition(U.ymIndex(this.clock.y, this.clock.m) + 1));
      this.clock.m++;
      if (this.clock.m > 12) { this.clock.m = 1; this.clock.y++; }
      this.model.setDayType(this.dayType());
      if (f) this.onFailure(f);
      return true;
    }
    this.model.setDayType(this.dayType());
    this.emit('day');
    return false;
  };
  // 交通模型升级过渡期（旧存档升级后的三次月末结算）：满意度不因统计口径变化而下降，任务不判失败、连续进度不清零
  Game.prototype.inTransition = function (ym) { const t = this.traffic; return !!(t && t.until != null && ym <= t.until); };
  Game.prototype.onFailure = function (f) {
    this.setSpeed(0);
    this.logEvent({ tag: '经营', title: '经营挑战失败', desc: f.reasons.join('；') });
    this.emit('failed', f);
  };

  // 月度处理（分步执行，避免画面卡顿）
  // 交通刷新节奏（v2.6）：全部时段的出行要算几千个起点的最短路，后期一个月要好几秒，而网络不变时城市每月的变化很小。
  // 网络、票价或车队变动后的半年每月刷新（客流还在调整），之后每 3 个月，稳定两年后每 6 个月。
  // 道路通车、区域开放、大片新城区、重要设施变化、事件引起的出行变化、有任务当月到期时，都立即刷新。
  // 规则只看日期与局面，普通推进与快进走同一条路，结果相同；没有算完的交通（如刚改票价）也算到期
  const DEMAND_SHIFT = 0.03, DEMAND_SHIFT_LONG = 0.1;
  Game.prototype.trafficDue = function (yr, bigChange) {
    const model = this.model, ym = this.ym();
    if(Number.isInteger(model.rampMonth) && model.od?.rebalance<1 && ym>=model.rampMonth)return true;
    if (bigChange || !model.trafficReady(this.jumping?.weekendModel === model)) return true;
    // 网络、票价与车队的变动：记下月份，存档保存
    const fareKey = CM.Model.fareKey(model.fare), fleetVer = this.fleet ? this.fleet.ver : 0;
    if (this._seenNet !== this.opsVersion || this._seenFare !== fareKey || this._seenFleet !== fleetVer) {
      if (this._seenNet !== undefined) this.trafficChangedYm = ym;
      this._seenNet = this.opsVersion; this._seenFare = fareKey; this._seenFleet = fleetVer;
    }
    if (this.trafficChangedYm == null) this.trafficChangedYm = ym;
    // 线网刚变化时客流还在爬升，勤算；越稳定越省。半年以上的长跳看不到每月的变化，节奏再放宽（v2.6）
    const long = this.jumping && this.jumping.months >= 6;
    const age = ym - this.trafficChangedYm, every = long ? (age < 6 ? 6 : 12) : (age < 6 ? 1 : age < 24 ? 3 : 6);
    if (ym % every === 0) return true;
    // 重要设施开放或停用：设施表一变，客流去向就变
    if (CM.Fac && model.fn) {
      const city = this.city, list = CM.Fac.list(city).filter(f => CM.Fac.active(f, yr, city));
      if (CM.DATA.cityLink?.frontier) list.push(...CM.CityLink.nodes(city, this.compiled, yr));
      if (CM.Fac.nodeKey(list,yr)!==model.fn.key) return true; }
    // 事件与阶段引起的出行强度变化（大型活动、战争、疫情）
    if (CM.Eras && this._demandRef) {
      const now = CM.Eras.demand(yr), ref = this._demandRef;
      const shift = long ? DEMAND_SHIFT_LONG : DEMAND_SHIFT;
      if (Math.abs(now.hub / ref.hub - 1) > shift || now.rate.some(function (v, i) { return Math.abs(v / ref.rate[i] - 1) > shift; })) return true;
    }
    if (!long && D.tourSeason && Math.abs(CM.Fac.seasonK(yr) / CM.Fac.seasonK(model.year) - 1) > 0.1) return true;
    // 当月到期的任务要用新结果判定
    return !!CM.Development?.due(this,ym) || this.tasks.active.some(function (t) { return t.deadline && U.ymIndex(t.deadline[0], t.deadline[1]) <= ym; });
  };
  Game.prototype.monthGen = function* () {
    const y = this.clock.y, m = this.clock.m, city = this.city;
    let model = this.model;
    // 上月已封账。历史事件、提前布局和本月任务的收支都记入新月。
    this.econ.openMonth(y, m);
    // 城市更新前停止旧预测，避免分步刷新后恢复到旧需求或旧路网的计算中。
    if (this.draft) this.invalidatePrediction('城市正在更新，请在结算完成后重新计算预测');
    model.cancelPredict();
    const oldFacKey = model.fn.key;
    const yr = y + (m - 1) / 12;
    if (CM.applyMoneyEra && CM.applyMoneyEra(y, m)) this.emit('money');   // 货币改革（巴黎 1960、2002）：只改变显示货币，内部记账单位不变
    // 超大型站（v2.7）：进入最后一个历史阶段时解锁并提示一次
    if (!this.xlNoted && !this.tutorial && M.xlUnlocked(y)) {
      this.xlNoted = true;
      this.logEvent({ tag: '建设', title: '超大型车站已解锁', desc: '车站容量是大型站的 2 倍，造价和运营费也更高。新建车站时可选，既有大型站可以在车站页升级。' });
      this.emit('toast', { kind: 'good', text: '超大型车站已解锁：容量是大型站的 2 倍，可在建站时选择或在车站页升级' });
    }
    // 票价随物价（v2.6.1）：1 月自动调价或提醒
    if (m === 1) {
      const fy = this.econ.fareYearly(y, m);
      if (fy.changed) { model.fare = this.econ.fare; model.crossFee = this.econ.cross; model.wake(2); this.logEvent({ tag: '经营', title: '票价随物价调整', desc: CM.UI.fareText(this.econ.fare, true) }); }
      else if (fy.remind) {
        this.logEvent({ tag: '经营', title: '票价实际水平只有开局时的 ' + Math.round(fy.real * 100) + '%', desc: '物价上涨后，票价一直没有调整。可以在地铁芯的「票价管理」调价，或开启随物价自动调价。' });
        this.emit('toast', { kind: 'info', text: '票价实际水平只有开局时的 ' + Math.round(fy.real * 100) + '%，运营成本却一直在涨', fare: true });
      }
    }
    // 历史事件
    D.events.forEach((e, k) => {
      if (this.firedEvents[k]) return;
      const late = U.ymIndex(y, m) - U.ymIndex(e.y, e.m);
      if (late > 1) { this.firedEvents[k] = 1; return; }   // 新版本补充的较早事件（旧存档已过其日期）：只标记，不在当前日期补记
      if (late >= 0) { this.firedEvents[k] = 1; if (CM.Eras) CM.Eras.applyStrike(this, e); const dmg = CM.Traits && CM.Traits.Damage ? CM.Traits.Damage.apply(this, e) : null; this.logEvent({ tag: e.tag, title: e.title, desc: e.desc + (CM.Eras ? CM.Eras.fxNote(e) : '') + (dmg ? CM.Traits.Damage.note(dmg) : '') }); this.emit('histEvent', { y: e.y, m: e.m, tag: e.tag, title: e.title, desc: e.desc, fx: e.fx || null }); if (CM.Milestones) CM.Milestones.onEvent(this, e, k); }
    });
    // 提前布局的回报（v2.6）与片区规划变化（码头关闭后改作商务区）
    if (CM.Eras) for (const x of CM.Eras.foresightMonth(this, y, m)) {
      const desc = x.hit ? x.f.hit.replace('{st}', x.hit.name) + (x.reward > 0 ? ' 开发商出资 ' + U.fmtMoney(x.reward) + '。' : '') : x.f.miss;
      this.logEvent({ tag: '模拟', title: x.f.title, desc: desc });
      this.emit('histEvent', { y: y, m: m, tag: '模拟', title: x.f.title, desc: desc, fx: null });
    }
    city.applyReplan(yr);
    if (CM.SimPlan) CM.SimPlan.month(this, y, m);
    // 城市经济：1 月结算上一年 GDP 与地方财政、确定本年预算与经济周期；触发到期的经济事件（每个事件只生效一次）
    if (this.macro && CM.Macro) for (const x of CM.Macro.month(this, y, m)) this.logMacroEvent(x);
    const ef = this.macro && CM.Macro ? CM.Macro.cityFactors(this) : null;
    if (D.airport && yr >= D.airport.closeYear + ((D.airport.closeM || 8) - 1) / 12) {
      if (city.lu.some(function (v) { return v === CM.LU.AIRPORT; })) city.closeAirport();
    }
    let roadsChanged = false;
    // 系统填海：到达年份的填海土地成陆（之后可开发与建设）
    for (const r of city.applyReclaim(y)) {
      roadsChanged = true;
      this.logEvent({ tag: r.tag || '史实', title: '填海成陆：' + r.name, desc: r.desc || '新土地将逐步开发，之后可以在此建站与铺轨。' });
      this.emit('toast', { kind: 'info', text: '填海成陆：' + r.name });
      if (CM.Milestones) CM.Milestones.onReclaim(this, r);
    }
    yield;
    const before = city.roadsBuilt.slice();
    city.clockY = yr;
    if (city.applyRoads(y)) {
      roadsChanged = true;
      const told = new Set();
      city.roadGroups.forEach((r, k) => {
        if (before[k] || !city.roadsBuilt[k] || !r.notable || !r.name || told.has(r.name) || r.cls < 2) return;
        told.add(r.name);
        this.logEvent({ tag: r.sim ? '模拟' : '史实', title: r.name + (r.sim ? '建成（模拟规划）' : '通车（参考）'), desc: '' });
      });
    }
    yield;
    const lmBefore = city.landmarkOn.slice();
    city.activateLandmarks(y);
    if (CM.Milestones) CM.Milestones.onLandmarks(this, lmBefore);
    // 区域开放
    let regionOpened = false;
    const popOf = Game.regionPopFn(city);
    for (let k = 0; k < city.regions.length; k++) {
      const rg = city.regions[k];
      if (city.regionOpen[k] || rg.open == null) continue;
      if (rg.id === 'airport' && D.airport && D.airport.closeYear < 9999 && yr < D.airport.closeYear + ((D.airport.closeM || 8) - 1) / 12) continue;
      const byYear = U.ymIndex(y, m) >= rg.openYm;
      // 人口提前达到门槛时可提前开放；经济繁荣时提前窗口放宽一年，衰退时门槛略为提高
      const early = !byYear && rg.pop && U.ymIndex(y, m) >= rg.openYm - 12 * (ef && ef.dev > 0.02 ? 4 : 3) && popOf(rg) >= rg.pop * (ef && ef.dev < -0.03 ? 1.03 : 1);
      if (byYear || early) {
        city.openRegion(k, y, m); regionOpened = true;
        const why = byYear ? '参考 ' + rg.open + ' 年开放' : '城市人口增长，提前开放（参考 ' + rg.open + ' 年）';
        this.logEvent({ tag: byYear && !rg.sim ? '史实' : '模拟', title: '新区域开放：' + rg.name, desc: why + (rg.note ? '。' + rg.note : '') + city.openNote(k) });   // sim（v2.9）：开放年份为模拟的片区
        this.emit('toast', { kind: 'info', text: '新区域开放：' + rg.name });
      }
    }
    yield;
    // 城市发展
    const acc = model.net ? model.net.acc : null;
    const econF = this.macro && CM.Macro ? CM.Macro.applyFactors(this) : null;
    const urban = CM.Urban?.begin(this), pull = urban ? urban.pull : this.metroPull();
    yield;
    const gr = yield* city.growMonthGen({ year: yr, monthIndex: this.ym(), zoneAccess: model.zoneAccessNorm, cellWalk: urban ? urban.walk : acc?.cellWalk, coverage: urban ? urban.coverage : acc?.coverage, econ: econF, pull });
    yield;
    if (urban) CM.Urban.finish(this,urban,gr);
    yield;
    // 交通刷新节奏（v2.6）：见 trafficDue。不刷新的月份沿用上次的出行结果（模型年份也不变，结果仍算有效），城市发展与经营照常按月结算
    this._graphsDirty = this._graphsDirty || gr.streetsChanged;
    // 背景交通线路开通或停运（v2.9）：当月就重算出行
    const bgChanged = !!(CM.BgNet && CM.BgNet.lines() && CM.BgNet.keyAt(yr) !== CM.BgNet.keyAt(model.year));
    // 长跳（半年以上）时新城区只随节奏刷新，不再单独触发求解（v2.9 性能：后期大城市几乎每月都有成片新城区）
    const longJump = this.jumping && this.jumping.months >= 6;
    const portsChanged = !!CM.DATA.juris?.ports?.length && CM.Juris.ports(model.year).map(p => p.id).join() !== CM.Juris.ports(yr).map(p => p.id).join();
    const hubPhase=CM.HubLinks.phase(city,this.compiled,yr);
    const hubsChanged=!!hubPhase && hubPhase!==CM.HubLinks.phase(city,this.compiled,model.year);
    const bigChange = hubsChanged || roadsChanged || regionOpened || bgChanged || portsChanged || (!longJump && gr.newUrban >= Math.max(32, Math.ceil(city.N * .005)));
    // 快进仍逐日结算。连续的小幅客流刷新可以合并，重要变化和任务到期月保留完整求解。
    const jump = this.jumping?.months >= 3 ? this.jumping : null, ym = this.ym();
    const structural = hubsChanged || roadsChanged || regionOpened || bgChanged || portsChanged;
    const deadline = !!CM.Development?.due(this,ym) || this.tasks.active.some(t => t.deadline && U.ymIndex(...t.deadline) <= ym);
    const last = jump && ym >= U.ymIndex(jump.target[0], jump.target[1]);
    const activeContract = this.corp?.contracts?.some(c => c.status === 'active');
    const ready = model.trafficReady(jump?.weekendModel === model);
    const ramping=model.od?.rebalance<1;
    let due = hubsChanged || this.trafficDue(yr, bigChange);
    if (jump) {
      const gap = longJump ? 3 : 2;
      const urgent = ramping || structural || deadline || last || !ready || this._settlementTrafficNeedsRebuild;
      if (due && !urgent && !activeContract && jump.lastRefresh != null && ym - jump.lastRefresh < gap) {
        jump.deferred = true;
        due = false;
      } else if (urgent || (jump.deferred && ym - jump.lastRefresh >= gap)) due = true;
    }
    if (due) {
      const previousRoad = model.road, previousCompiled = this.compiled;
      model.setYear(yr);
      if (this._graphsDirty || roadsChanged) { if (roadsChanged) { city.updateStreets(); yield; } yield* city.buildGraphsGen(); this._graphsDirty = false; yield; }
      // 编译与模型刷新分多步执行；this.compiled 与模型网络在同一步内一起替换
      // 相同线网、地形和枢纽状态沿用编译结果，避免重建三维轨道网格。
      // 已接入的公共厅可能随航站楼或铁路站改造停用，重建站内分流。
      const compKey = this.netVersion + ':' + city.geoVer + ':' + city.terrainVer + ':' + hubPhase;
      const C = this._compKey === compKey && this.compiled ? this.compiled : M.compile(this.net, city);
      this._compKey = compKey;
      yield;
      yield* model.refreshCityGen(C);
      this.compiled = C;
      // Small monthly growth uses one warm-start round; topology/facility changes get four.
      const majorTrafficChange = bigChange || model.fn.key !== oldFacKey;
      // 跳月 / 跳年时只算两轮，下一次刷新接着收敛（v2.6）；结束后实时求解继续补足
      const reuseWeekend = jump && !ramping && ready && !bigChange && !deadline && !last && !this.tasks.active.length &&
        !activeContract && previousRoad === model.road && previousCompiled === C && model.fn.key === oldFacKey;
      if (jump) jump.weekendModel = reuseWeekend ? model : null;
      yield* model.solveGen(reuseWeekend ? 1 : majorTrafficChange ? (this.jumping ? 2 : 4) : 1, reuseWeekend ? ['wd'] : undefined);
      yield* this.ensureSettlementTraffic();
      if (jump) { jump.lastRefresh = ym; jump.deferred = false; }
      model = this.model;
      this._demandRef = CM.Eras ? CM.Eras.demand(yr) : null;
    } else if (model.nextAge <= this.ym()) CM.Economy.refreshTrainOps(model);
    if (CM.BgNet && model.bgDaily) CM.BgNet.noteBase(this);   // 背景交通线路的对比基准（v2.9）
    this.tasks.prepareTrafficReviews(this);
    if (model.hasReviewWork()) yield* model.solveReviewsGen();
    if (this.macro && CM.Macro) CM.Macro.sample(this);   // 本月的岗位与交通效率（年度 GDP 取全年平均）
    yield;
    // 经营与任务：最后按本月任务结果发放拨款
    // 满意度按周平均日（5 个工作日 + 2 个周末日）计算，通勤时间按工作日；升级过渡期内不因统计口径变化而下降
    this.econ.updateSatisfaction(model.daily, model, y, m, { protect: this.inTransition(this.ym()) });
    if (model.trafficReady()) this.tasks.rebaseCongestion(this);
    this.tasks.monthly(this).forEach((o) => this.logTask(o));
    if(model.hasReviewWork()){yield* model.solveReviewsGen();this.tasks.monthly(this).forEach(o=>this.logTask(o));}
    if (CM.Corp) CM.Corp.monthly(this);   // 政府合同（v2.5）：评标、履约考核与付费、招标；履约信誉影响本月拨款
    if (CM.Fleet && this.fleet) CM.Fleet.monthly(this);   // 车队（v2.5）：高峰运力不足、列车超龄提示
    this.econ.payGrant(y, m);
    this.econ.serviceDebt(y, m);   // 债券：到期利息与本金、逾期处理（每月一次，不会重复结算）
    this.recordHistory();
    // 拥堵变化的年度基准：每年 1 月记一次（保留上一年的一份）；还没有时先记下当前月份
    if (m === 1 || !(this.congRef && this.congRef.year)) { const sn = this.congSnapshot(); if (sn) { const R = this.congRef || (this.congRef = {}); if (R.year && R.year.ym < sn.ym) R.yearPrev = R.year; R.year = sn; } }
    if (CM.Eras) { const er = CM.Eras.month(this); if (er) this.logEra(er, true); }   // 历史发展阶段的开始、结束与总结（v2.2）
    if (CM.Milestones) CM.Milestones.onMonth(this);
    if (this.draft) {
      this.draft.evalVer = -1; this.draft.compVer = -1;
      this.invalidatePrediction('城市状态已更新（' + y + '年' + m + '月），请重新计算预测');
    }
    this.emit('month', { y: y, m: m });
    return true;
  };

  // ---------------- 债券融资（经营挑战） ----------------
  Game.prototype.issueBond = function (kind, term, amount) {
    if (this.jumping || this.pending) return { ok: false, error: '正在结算，请稍候再发行债券' };
    const r = this.econ.issueBond(kind, term, amount, { y: this.clock.y, m: this.clock.m, d: this.clock.d });
    if (!r.ok) return r;
    const b = r.bond, D0 = CM.Economy.BOND_DEF[kind];
    this.rev++;
    this.logEvent({ tag: '经营', title: '发行' + D0.name + ' ' + U.fmtMoney(b.amount), desc: term + ' 年期，年利率 ' + (b.rate * 100).toFixed(2) + '%，每年付息、' + (b.issued[0] + term) + '年' + b.issued[1] + '月到期还本；资金进入建设专项资金，只能用于地铁建设及改扩建。' });
    this.emit('finance');
    return r;
  };
  // 月度历史：客流、分担率与拥堵为周平均日（v1.9 起，tm: 2）；此前的记录为典型工作日口径（不重算）
  Game.prototype.recordHistory = function () {
    const d = this.model.daily || {}, dw = this.model.dailyWk || {}, de = this.model.dailyWe || {};
    const tot = this.city.totals();
    const last = this.econ.ledger[this.econ.ledger.length - 1];
    this.history.push({
      y: this.clock.y, m: this.clock.m, pop: tot.pop, jobs: tot.jobs, share: d.metroShare || 0, cong: d.cong || 1, commute: dw.commute || d.commute || 0,
      riders: d.metro || 0, sat: this.econ.sat, funds: this.econ.isFree() ? null : this.econ.funds, coverage: d.coverage || 0,
      debt: this.econ.isFree() ? null : this.econ.debtTotal(), capex: this.econ.isFree() ? null : this.econ.capex,
      fare: last ? last.fare : 0, ops: last ? last.ops : 0, grant: last ? last.grant : 0, stations: this.compiled.stations.length,
      trips: d.trips || 0, crowd: d.crowdShare || 0, ridersWk: dw.metro || 0, ridersWe: de.metro || 0, tm: CFG.TRAFFIC_MODEL,
    });
    if (this.history.length > 1200) this.history.shift();
  };

  // ---------------- 跳月 / 跳年 ----------------
  Game.prototype.startJump = function (months) {
    if (!Number.isInteger(months) || months <= 0 || this.settlementError || this.jumping || this.pending || this.draft?.liveSnap) return false;
    if (this.draft) this.invalidatePrediction();
    const t = U.ymIndex(this.clock.y, this.clock.m) + months;
    const ty = Math.floor(t / 12), tm = t % 12 + 1;
    const td = Math.min(this.clock.d, U.daysInMonth(ty, tm));
    const snap = this.snapshotMetrics();
    const total = Math.max(1, months * 30);
    this.jumping = { months: months, target: [ty, tm, td], from: [this.clock.y, this.clock.m, this.clock.d], snap: snap,
      ledgerStart: this.econ.isFree() ? null : Object.assign({}, this.econ.cur), progress: 0, total: total, gen: this.jumpGen(ty, tm, td, total) };
    this.prevSpeed = this.speed;
    this.speed = 0;
    this.emit('jump', this.jumping);
    return true;
  };
  Game.prototype.jumpGen = function* (ty, tm, td, total) {
    let n = Math.max(0, Math.round(this.jumping.progress * total));
    const tgt = U.ymIndex(ty, tm) * 32 + td;
    while (U.ymIndex(this.clock.y, this.clock.m) * 32 + this.clock.d < tgt && !this.econ.failed) {
      // 建设、调价或配车刚变更时，先算本线网的客流，再开始结算。
      yield* this.ensureSettlementTraffic();
      yield* this.settleDay(false);
      this.jumping.progress = Math.min(0.98, ++n / total);
      if ((n & 7) === 0) yield;
    }
    this.jumping.weekendModel = null;
    if (!this.econ.failed) yield* this.ensureSettlementTraffic();
  };
  Game.prototype.ensureSettlementTraffic = function* () {
    const model = this.model;
    if (!this._settlementTrafficNeedsRebuild) {
      try {
        if (model.trafficReady(this.jumping?.weekendModel === model)) return;
        if (this.jumping) this.jumping.weekendModel = null;
        yield* model.solveGen(1);
        if (model.trafficReady()) return;
      } catch (error) { console.warn('客流计算异常，正在重建交通', error); }
    }
    yield* this.rebuildSettlementTraffic(model.year);
  };
  // 跳转时求解在等工作线程（v2.1）：本次先返回、不空转，分配一完成（CarPool.onReq）就立即继续，不必等下一帧
  // 时间推进卡片覆盖地图期间（v2.3）：地图降频重绘（见 main.js），只改调度、不改结算结果
  // 细粒度时间片（v2.5 性能）：每片约 10 ms，片与片之间让出主线程（输入与卡片动画照常），不等下一帧就接着算，总耗时不增加
  const nextTask = (function () {
    if (typeof MessageChannel === 'undefined') return function (f) { setTimeout(f, 0); };
    // 月结与快进可能在相邻事件中分别排队，不能共用一个回调槽。
    // 前后台切换可能丢失消息。按编号恢复同一时间片，迟到的消息不重复执行或取走下一片。
    const ch = new MessageChannel(), queue = new Map();
    let serial = 0;
    function run(id) {
      const job = queue.get(id);
      if (!job) return;
      queue.delete(id);
      clearTimeout(job.timer);
      job.f();
    }
    ch.port1.onmessage = e => run(e.data);
    return function (f) {
      const id = ++serial;
      queue.set(id, { f, timer: setTimeout(() => run(id), 500) });
      ch.port2.postMessage(id);
    };
  })();
  // 普通月结也用短任务主动让出主线程，无需等下一帧才继续。工作线程完成后可提前继续，帧循环保留超时检查。
  Game.prototype.stepPending = function (limit = CFG.perf.jumpSliceMs) {
    const pending = this.pending;
    if (!pending || this.model.retired) return;
    const moving = !!(CM.frameBudget?.active || CM.R?.interacting);
    const start = performance.now(), slice = Math.min(limit,CM.frameBudget?.settle() ?? (moving ? 3 : limit));
    while (performance.now() - start < slice) {
      let result;
      try { result = pending.next(); }
      catch (error) { this.failSettlement(error); return; }
      if (result.done) { this.pending = null; return; }
      if (result.value === CM.SIM_WAIT) return;
    }
    if (!moving && this === CM.game && this._queuedPending !== pending) {
      this._queuedPending = pending;
      nextTask(() => {
        if (this._queuedPending === pending) this._queuedPending = null;
        if (this === CM.game && this.pending === pending && !CM.isLoading?.() && !globalThis.document?.hidden && !CM.frameBudget?.active) this.stepPending();
      });
    }
  };
  Game.prototype.stepJump = function () {
    const j = this.jumping, t0 = performance.now();
    if (!j || this.model.retired) return;
    clearTimeout(j.waitTimer);
    j.waiting = false;
    const slice = CM.frameBudget?.jump() ?? CFG.perf.jumpSliceMs;
    while (performance.now() - t0 < slice) {
      let r;
      try { r = j.gen.next(); }
      catch (error) { this.failSettlement(error); return; }
      if (!r.done && r.value === CM.SIM_WAIT) {
        j.waiting = true; j.pollAt = performance.now() + 250;
        const self = this;
        if (!j.resume) j.resume = function () { if (self.jumping === j && j.waiting && !self.model.retired && !CM.isLoading?.() && !globalThis.document?.hidden) self.stepJump(); };
        if (CM.CarPool) CM.CarPool.onReq = j.resume;
        j.waitTimer = setTimeout(j.resume, 250);
        break;
      }
      if (r.done) {
        const [y, m, d] = j.target;
        if (!this.econ.failed && (this.clock.y !== y || this.clock.m !== m || this.clock.d !== d)) {
          this.failSettlement(new Error('时间推进未到达目标日期'));
          return;
        }
        if (CM.CarPool && CM.CarPool.onReq === j.resume) CM.CarPool.onReq = null;
        this.jumping = null;
        this.speed = 0;
        const to = [this.clock.y, this.clock.m, this.clock.d];
        let report;
        try {
          const finance = j.ledgerStart ? this.econ.summarizeAdvance(j.from, to, j.ledgerStart) : null;
          const money = finance ? CM.moneyAt(CM.MAPS[this.mapId], to[0], to[1]) : null;
          report = { from: j.from, to: to, before: j.snap, after: this.snapshotMetrics(), finance, money, failed: this.econ.failed };
        } catch (error) { console.error('推进报告生成失败', error); }
        this.emit('jumpDone', report || { to, failed: this.econ.failed });
        return;
      }
    }
    const now = performance.now();
    if (now - (j.shownAt || 0) > 33) { j.shownAt = now; this.emit('jumpProgress', j.progress); }
    if (!j.waiting && !j.next) {
      const self = this; j.next = true;
      nextTask(function () { j.next = false; if (self.jumping === j && !j.waiting && !self.model.retired && !CM.isLoading?.() && !globalThis.document?.hidden) self.stepJump(); });
    }
  };
  Game.prototype.snapshotMetrics = function () {
    const d = this.model.daily || {};
    const tot = this.city.totals();
    let open = 0; for (let k = 0; k < this.city.regions.length; k++) open += this.city.regionOpen[k];
    const dw = this.model.dailyWk || {}, de = this.model.dailyWe || {};
    return { pop: tot.pop, jobs: tot.jobs, funds: this.econ.funds, capex: this.econ.capex, debt: this.econ.debtTotal(), share: d.metroShare || 0, cong: d.cong || 1, commute: dw.commute || d.commute || 0, riders: d.metro || 0, sat: this.econ.sat, regions: open, events: this.events.length, tasksDone: CM.Development?.count(this) ?? this.tasks.done.length, tasksFailed: this.tasks.failed.length,
      coverage: d.coverage || 0, stations: this.compiled.stations.length, fiscF: this.econ.fiscalFactor(), macroRecs: this.macro ? this.macro.rec.length : 0, ridersWk: dw.metro || 0, ridersWe: de.metro || 0 };
  };

  // ---------------- 建设草案 ----------------
  // 每步按表存差异，车站和区段同时变化时不用保留两者之间的整段文本。
  // 每张表使用与存档一致的 JSON 编码，完整保留嵌套控制点、缺省字段和删除前的键顺序。
  const HISTORY_KEYS = ['stations', 'segments', 'lines', 'links'];
  function draftSnapshot(net) {
    const header = {}, data = [];
    for (const k of Object.keys(net)) {
      const i = HISTORY_KEYS.indexOf(k);
      if (i < 0 || net[k] === undefined) header[k] = net[k];
      else { header[k] = null; data[i] = JSON.stringify(net[k]); }
    }
    return { header: JSON.stringify(header), data };
  }
  function readSnapshot(snapshot) {
    const net = JSON.parse(snapshot.header);
    snapshot.data.forEach((text, i) => { if (text != null) net[HISTORY_KEYS[i]] = JSON.parse(text); });
    return net;
  }
  function historyDelta(old, next) {
    if (old === next) return null;
    if (!next || old.length < 512) return old;
    const end = Math.min(old.length, next.length);
    let left = 0, right = 0;
    // 分块定位前后相同部分，仅拷贝中间差异。避免 slice 引用完整旧字符串。
    for (let size = 16384; size >= 64; size >>= 2) {
      while (left + size <= end && next.startsWith(old.slice(left, left + size), left)) left += size;
      while (left + right + size <= end && next.endsWith(old.slice(old.length - right - size, old.length - right), next.length - right)) right += size;
    }
    if (left + right < old.length / 2) return old;
    const middle = old.slice(left, old.length - right);
    return { left, right, middle: middle.split('').join('') };
  }
  function expandHistory(entry, next) {
    if (!entry.delta) return entry;
    const data = entry.data.map(function (part, i) {
      if (typeof part === 'string') return part;
      const ref = next.data[i];
      return part === null ? ref : ref.slice(0, part.left) + part.middle + ref.slice(ref.length - part.right);
    });
    return { header: entry.header, data };
  }
  function compressHistory(entry, next) {
    return { header: entry.header, data: entry.data.map((text, i) => historyDelta(text, next.data[i])), delta: true };
  }
  // 栈顶始终完整，每 32 步再留一个独立快照，旧记录只依赖较新记录，截断时无需重建。
  function pushHistory(stack, snapshot) {
    const top = stack.length - 1;
    if (top >= 0 && stack.serial % 32 !== 0) stack[top] = compressHistory(stack[top], snapshot);
    stack.serial = (stack.serial || 0) + 1;
    stack.push(snapshot);
    if (stack.length > 120) stack.shift();
  }
  function popHistory(stack) {
    const snapshot = stack.pop(), top = stack.length - 1;
    stack.serial--;
    if (top >= 0) stack[top] = expandHistory(stack[top], snapshot);
    return readSnapshot(snapshot);
  }
  // 补回正式线网或立即生效的改名、改色时，从栈顶逐步还原并替换，避免一次展开整条历史。
  function mapHistory(stack, update) {
    let next, changed;
    for (let i = stack.length - 1; i >= 0; --i) {
      const entry = stack[i], full = expandHistory(entry, next), value = update(full);
      stack[i] = entry.delta ? compressHistory(value, changed) : value;
      next = full; changed = value;
    }
  }
  Game.patchDraftHistory = function (d, kind, id, patch) {
    const i = HISTORY_KEYS.indexOf(kind);
    const update = function (snap) {
      if (!snap.data[i]) return snap;
      const table = JSON.parse(snap.data[i]);
      // 批量外观操作按快照合并各站字段，每个撤销点只解压和序列化一次。
      if (typeof patch === 'function') {
        if (!patch(table)) return snap;
      } else {
        if (!table[id] || (kind === 'stations' && table[id].v)) return snap;
        Object.assign(table[id], patch);
      }
      const data = snap.data.slice();
      data[i] = JSON.stringify(table);
      return { header: snap.header, data };
    };
    mapHistory(d.undo, update); mapHistory(d.redo, update);
    if (d.liveSnap) d.liveSnap = update(d.liveSnap);
  };

  Game.prototype.ensureDraft = function () {
    if (!this.draft) {
      this.draft = { net: M.clone(this.net), base: M.netBase(this.net), undo: [], redo: [], ver: 1, evalVer: -1, eval: null, compiled: null, compVer: -1, pred: { state: 'idle' } };
      this.emit('draft');
    }
    return this.draft;
  };
  // 草案与正式线网对齐（v3.9 玩家反馈：广佛地图「吞线」）：正式线网里有、草案开始时还没有的车站与轨道补进草案，
  // 不会显示成「拆除」、画成虚线，确认时也不会被删掉；撤销、重做记录一并补上。补了东西返回 true
  Game.prototype.rebaseDraft = function () {
    const d = this.draft; if (!d || d.liveSnap || d.net === this.net) return false;   // 确认建设的过程中草案已成为正式线网
    // 正式线网没变（同一个对象、编号计数器与各类对象数都一样）就不必再比
    const off0 = this.net, sig = M.netSig(off0);
    if (d._offNet === off0 && d._offSig === sig) return false;
    d._offNet = off0; d._offSig = sig;
    if (!d.base) { d.base = M.netBase(this.net); return false; }   // 没有基准的旧草案：从现在开始记
    const base0 = JSON.stringify(d.base), remap = {}, n = M.rebase(d.net, this.net, d.base, remap);
    if (!n) return false;
    const fix = snap => { const net = readSnapshot(snap); M.rebase(net, this.net, JSON.parse(base0)); return draftSnapshot(net); };
    mapHistory(d.undo, fix); mapHistory(d.redo, fix);
    d.ver++;
    this.invalidatePrediction();
    // 草案里改了编号的车站、线路：正在画的线跟着换
    const t = CM.game === this && CM.ui && CM.ui.tools;
    if (t) { if (t.chain && remap[t.chain]) t.chain = remap[t.chain]; if (t.lineChoice && remap[t.lineChoice]) t.lineChoice = remap[t.lineChoice]; }
    console.warn('草案缺少 ' + n + ' 个已建成的对象（草案开始之后才建成），已补回草案');
    return true;
  };

  // 草案编辑：出错、抛出异常或产生不完整网络时整体回滚，不留下失效轨道
  Game.prototype.edit = function (fn) {
    const d = this.ensureDraft();
    if (d.liveSnap) return { error: '请先松开鼠标或结束当前拖动，再确认建设' };
    const snap = draftSnapshot(d.net);
    let r;
    try {
      r = fn(d.net);
      if (!(r && r.error)) {
        const bad = M.validate(d.net);
        if (bad) r = { error: '操作已撤回：' + bad };
        else M.pruneShared(d.net);
      }
    } catch (e) { console.error(e); r = { error: '操作未能完成，已撤回（' + e.message + '）' }; }
    if (r && r.error) {
      d.net = readSnapshot(snap); d.ver++;
      // 编译和运行中的预测可能仍引用编辑期间被改过的对象，回滚数据后一起作废。
      this.invalidatePrediction(); this.emit('draft');
      return r;
    }
    pushHistory(d.undo, snap);
    d.redo = [];
    d.ver++;
    this.invalidatePrediction();
    this.emit('draft');
    return r || {};
  };
  // 拖动等连续编辑：开始时记一次撤销点
  Game.prototype.beginLive = function () { const d = this.ensureDraft(); if (!d.liveSnap) d.liveSnap = draftSnapshot(d.net); };
  Game.prototype.liveEdit = function (fn) { const d = this.ensureDraft(); fn(d.net); d.ver++; this.invalidatePrediction(); this.emit('draftLive'); };
  Game.prototype.endLive = function (changed) {
    const d = this.draft; if (!d || !d.liveSnap) return;
    if (changed) { M.pruneShared(d.net); pushHistory(d.undo, d.liveSnap); d.redo = []; }
    else d.net = readSnapshot(d.liveSnap);
    d.liveSnap = null; d.ver++; this.invalidatePrediction(); this.emit('draft');
  };
  Game.prototype.undo = function () {
    const d = this.draft; if (!d || d.liveSnap || !d.undo.length) return false;
    pushHistory(d.redo, draftSnapshot(d.net)); d.net = popHistory(d.undo); d.ver++;
    this.invalidatePrediction(); this.emit('draft', 'history'); return true;
  };
  Game.prototype.redo = function () {
    const d = this.draft; if (!d || d.liveSnap || !d.redo.length) return false;
    pushHistory(d.undo, draftSnapshot(d.net)); d.net = popHistory(d.redo); d.ver++;
    this.invalidatePrediction(); this.emit('draft', 'history'); return true;
  };
  Game.prototype.cancelDraft = function () {
    if (!this.draft) return;
    this.model.cancelPredict();
    this.draft = null;
    this.emit('draft');
  };
  Game.prototype.draftEval = function () {
    const d = this.draft; if (!d) return null;
    const fleetVer = this.fleet && this.fleet.ver;
    this.rebaseDraft();
    if (d.evalVer !== d.ver || d.evalFleetVer !== fleetVer || d.evalYear !== this.clock.y) {
      d.eval = M.evaluate(d.net, this.net, this.city, this.clock.y);
      if (CM.Fleet && this.fleet) CM.Fleet.draftExtra(this, d.eval);   // 随线配车（v2.5）：新线与延长后补足最低服务所需列车，费用计入建设
      d.evalVer = d.ver;
      d.evalFleetVer = fleetVer;
      d.evalYear = this.clock.y;
    }
    return d.eval;
  };
  Game.prototype.draftCompiled = function () {
    const d = this.draft; if (!d) return null;
    this.rebaseDraft();
    if (d.compVer !== d.ver) { d.compiled = M.compile(d.net, this.city); d.compVer = d.ver; }
    return d.compiled;
  };
  // 旧存档没有记录玩家自建通道的月份，存档当月是可确定它已存在的最早时间。
  function dateLegacyLinks(state) {
    if (!state || !state.net || !state.clock) return;
    for (const link of Object.values(state.net.links || {})) {
      if (!link.built && !link.replayFrom) link.replayFrom = [state.clock.y, state.clock.m];
    }
  }
  Game.recordNetworkHistory = function (state, nextNet, at) {
    const off = state.net, gone = state.netGone || { stations: {}, segments: {}, lines: {} };
    const merges = nextNet.stationMerges; let any = false;
    const keepLine = function (lid) { const L = off.lines[lid]; if (L) gone.lines[lid] = { id: lid, name: L.name, color: L.color }; };
    for (const id in off.segments) {
      const o = off.segments[id], s = nextNet.segments[id];
      const rewired = s && merges && (merges[o.a] === s.a || merges[o.b] === s.b);
      if (s && !rewired) {
        // 轨道只改归线路时保留几何，记录 [年, 月, 原线路]。
        if (o.line !== s.line) { s.lh = (o.lh || []).concat([[at[0], at[1], o.line]]); keepLine(o.line); any = true; }
        continue;
      }
      const key = rewired ? id + '@' + at.join('-') : id;
      if (!gone.segments[key]) {
        gone.segments[key] = { id: key, line: o.line, a: o.a, b: o.b, type: o.type, pts: o.pts || undefined,
          curve: o.curve || undefined, built: o.built || null, replayFrom: o.replayFrom, lh: o.lh || undefined, gone: at };
        keepLine(o.line); any = true;
      }
      if (rewired) { s.replayFrom = at; delete s.lh; }
    }
    for (const id in off.stations) {
      const s = off.stations[id], next = nextNet.stations[id];
      if (!next || (!M.isVirt(s) && M.isVirt(next))) {
        const archived = M.clone(s); delete archived.buildPayments;
        gone.stations[id] = Object.assign(archived, { built: s.built || null, gone: at }); any = true;
      }
    }
    for (const L of Object.values(off.links || {})) {
      const next = nextNet.links?.[L.id];
      if (next && next.a === L.a && next.b === L.b) continue;
      const from = L.replayFrom || L.built || at, key = L.id + '@' + at.join('-');
      const archived = gone.links || (gone.links = {});
      if (!archived[key]) archived[key] = { ...L, replayFrom: from, gone: at };
      any = true;
      if (next) next.replayFrom = at;
    }
    for (const id in off.lines) if (!nextNet.lines[id]) { keepLine(id); any = true; }
    if (any) state.netGone = gone;
  };
  Game.prototype.canConfirm = function () {
    const ev = this.draftEval();
    if (!ev) return { ok: false, reason: '没有草案' };
    if (this.draft.liveSnap) return { ok: false, reason: '请先松开鼠标或结束当前拖动，再确认建设' };
    if (!ev.changed) return { ok: false, reason: '草案没有变化' };
    if (ev.conflicts.length) return { ok: false, reason: '存在 ' + ev.conflicts.length + ' 处冲突，需先解决' };
    const accounts = this.econ.cityAccounts ? CM.Guangfo.building(this, ev, this.draft.net) : null;
    const short = this.econ.shortBuildAccount(ev.total, accounts);
    if (short) return { ok: false, reason: CM.Guangfo.names[short] + '账户资金不足，无法共同确认这份草案' };
    if (!this.econ.canAffordBuild(ev.total, accounts)) return { ok: false, reason: '资金不足：需要 ' + U.fmtMoney(ev.total) + '，当前一般资金 ' + U.fmtMoney(this.econ.funds) + (this.econ.capex > 0.5 ? ' + 建设专项资金 ' + U.fmtMoney(this.econ.capex) : '') };
    if (this.jumping || this.pending) return { ok: false, reason: '正在结算，请稍候' };
    return { ok: true, accounts };
  };
  Game.prototype.confirmDraft = function () {
    const can = this.canConfirm();
    if (!can.ok) return can;
    const ev = this.draftEval(), d = this.draft, beforeNet = M.clone(this.net), opsBefore = M.opsKey(this.compiled);
    // 扣费（按类别记入当月收支）
    // 建设费用先从建设专项资金（债券募集）支付，不足部分用一般资金
    this.econ.spendBuild(ev.byKind, '地铁建设（' + ev.changes.add.length + ' 项新建、' + ev.changes.mod.length + ' 项修改）', { y: this.clock.y, m: this.clock.m, d: this.clock.d }, false, can.accounts);
    this.buildSeq = (this.buildSeq || 0) + 1;
    M.recordBuildPayments(d.net, ev.items || [], this.buildSeq);
    // 考古发现（v3.0）：保护区内的地下工点在这里判定一次（草案和原线网都还在），发现后另付调查与保护费，工期不变
    const arch = CM.Traits && CM.Traits.Arch.on() ? CM.Traits.Arch.judge(this, ev) : null;
    for (const dm of ev.demolitions) this.city.demolish(dm.c, dm.frac);
    for (const id in d.net.stations) if (!this.net.stations[id] || (this.net.stations[id].v && !d.net.stations[id].v)) d.net.stations[id].built = [this.clock.y, this.clock.m];
    // 新建、改建与搬迁后的位置成为新的“付费选址”，之后的免费微调以此为基准
    for (const id in d.net.stations) { const s = d.net.stations[id], o = this.net.stations[id]; if (o && !s.site) s.site = [o.x, o.y]; }
    for (const id of ev.siteReset || []) { const s = d.net.stations[id]; if (s) s.site = [s.x, s.y]; }
    for (const id in d.net.segments) {
      const s = d.net.segments[id];
      if (!this.net.segments[id] && !(s.tk && s.built && s.tkSplit)) s.built = [this.clock.y, this.clock.m];
      if (s.tkSplit) s.replayFrom = [this.clock.y, this.clock.m];
      delete s.tkSplit;
    }
    // 轨道的“已付费长度”：之后的免费小幅调整以此为基准累计
    for (const id in d.net.segments) { const v = ev.paidLen && ev.paidLen[id]; if (v != null) d.net.segments[id].paidLen = Math.round(v); }
    // 收藏：记下被拆除或改名对象的最新名称（读档后已拆除的收藏仍显示原名）
    const fv = this.favs; fv.names = fv.names || {};
    for (const id of fv.stations) { const s = d.net.stations[id] || this.net.stations[id]; if (s) fv.names[id] = s.name; }
    for (const id of fv.lines) { const L = d.net.lines[id] || this.net.lines[id]; if (L) fv.names[id] = L.name; }
    M.normalizeLines(d.net);
    for (const L of Object.values(d.net.links || {})) if (!L.built) L.built = [this.clock.y, this.clock.m];
    for (const id in d.net.segments) d.net.segments[id].base = null;
    const summary = ev.changes.add.length + ' 项新建、' + ev.changes.mod.length + ' 项修改、' + ev.changes.del.length + ' 项拆除';
    // 拥堵变化的对比基准：新增车站的建设确认前，记下此刻的工作日早高峰道路拥堵（拥堵图层「建设以来」与之对比）
    const newSt = Object.keys(d.net.stations).filter(function (id) { return !this.net.stations[id]; }, this);
    if (newSt.length) {
      const sn = this.congSnapshot();
      if (sn) { const names = Array.from(ev.affectedLines).map(function (lid) { return d.net.lines[lid] && d.net.lines[lid].name; }).filter(Boolean); sn.label = names.length ? names.slice(0, 2).join('、') + (names.length > 2 ? ' 等' : '') : newSt.length + ' 座新站'; (this.congRef || (this.congRef = {})).build = sn; }
    }
    // 线网成长回放：记下拆除的站线与合并前的轨道端点
    const merges = d.net.stationMerges;
    Game.recordNetworkHistory(this, d.net, [this.clock.y, this.clock.m]);
    const netBefore = this.net;
    delete d.net.stationMerges;
    const prevService=this.compiled;
    CM.Urban?.beforeBuild(this,d.net);
    this.net = d.net;
    this.netVersion++;
    this.rev++;
    this.compiled = M.compile(this.net, this.city);
    CM.Mobility?.opened(this,prevService);
    const opsSame = M.opsKey(this.compiled) === opsBefore;
    if (CM.Fleet && this.fleet && (!opsSame || ev.fleetAdd?.length)) { CM.Fleet.applyAdd(this, ev.fleetAdd); CM.Fleet.sync(this, merges); this.fleet.ver++; }   // 随线配车落实；拆除线路的列车回到车辆段
    if (CM.OpsAlerts) { try { CM.OpsAlerts.restructure(this, netBefore); } catch (e) { console.error(e); } }   // 贯通、拆开后地铁芯的历史记录跟着调整（只影响显示）
    this.model.cancelPredict();
    // 拆迁产生的需求变化与月度刷新合并。
    if (!(opsSame && this.model.rebindNetwork(this.compiled))) {
      this.opsVersion++;
      this.model.setNetwork(this.compiled);
      if (!opsSame) {
        this._impactPlan = { before: beforeNet, version: this.opsVersion, lines: Array.from(ev.affectedLines), cost: ev.total || 0, summary: summary };
        this.impactReport = { status: 'waiting', at: [this.clock.y, this.clock.m] };
      }
    }
    this.draft = null;
    this.logEvent({ tag: '建设', title: '建设完成并投入运营', desc: summary + (ev.total > 0 ? '，费用 ' + U.fmtMoney(ev.total) : '，无费用') });
    this.tasks?.quickCheck?.(this).forEach((o) => this.logTask(o));
    if (CM.Milestones) CM.Milestones.onNetwork(this);
    this.emit('network');
    this.emit('draft');
    this.emit('toast', { kind: 'good', text: '建设完成，已投入运营' + (ev.total > 0 ? '（' + U.fmtMoney(ev.total) + '）' : '') });
    if (arch && arch.finds.length) this.emit('archaeo', arch);   // 界面自动打开城市特色页的考古发现
    this.emit('autosave', 'build');
    return { ok: true };
  };

  // 旧档换乘迁移（v3.7，只做一次）：以前两座运营车站之间 500 m 内能步行就自动连通（站外换乘），现在换乘通道要玩家自建。
  // 读档时先按原规则算一遍交通，周平均每日有 100 人次以上换乘客流的站对免费补成标准通道；停靠线路完全相同的两站（如同一条线的相邻站）不补。之后这些站对之外不再自动连通
  Game.prototype.migrateLegacyXfer = function () {
    const m = this.model, net = m.net, W = CFG.trips.weekWeights, flows = new Map(), done = [];
    m.legacyXfer = false;
    if (net && net.acc && net.nE) {
      for (const dt of ['wd', 'we']) {
        const per = m.ctxs[dt].per, wt = dt === 'we' ? W.we : W.wd;
        for (let p = 0; p < per.length; p++) {
          const P = per[p], h = m.pHours[p] * wt; if (!P.load || P.load.length !== net.nE) continue;
          for (let e = 0; e < net.nE; e++) {
            if (net.eType[e] !== 3 || net.eAux[e] < 0 || !(P.load[e] > 0)) continue;
            const tr = net.acc.transfers[net.eAux[e]]; if (!tr || !tr.legacy) continue;
            const a = net.C.stations[tr.a].id, b = net.C.stations[tr.b].id, k = M.idNum(a) < M.idNum(b) ? a + '|' + b : b + '|' + a;
            flows.set(k, (flows.get(k) || 0) + P.load[e] * h);
          }
        }
      }
      const pairs = Array.from(flows.entries()).filter(function (x) { return x[1] >= 100; }).sort(function (x, y) { return y[1] - x[1]; });
      for (const pr of pairs) {
        const ab = pr[0].split('|'), la = M.stationLines(this.net, ab[0]), lb = M.stationLines(this.net, ab[1]);
        if (la.length === lb.length && lb.every(function (l) { return la.indexOf(l) >= 0; })) continue;
        const r = M.addLink(this.net, ab[0], ab[1], 'std'); if (r.error) continue;
        this.net.links[r.id].built = [this.clock.y, this.clock.m]; this.net.links[r.id].gift = 1;
        done.push(this.net.stations[ab[0]].name + '—' + this.net.stations[ab[1]].name);
      }
    }
    this.xferV = 1;
    this.netVersion++; this.opsVersion++; this.rev++;
    this.compiled = M.compile(this.net, this.city);
    m.setNetwork(this.compiled);
    this.logEvent({ tag: '建设', title: done.length ? '换乘改为自建通道：已免费补建 ' + done.length + ' 条' : '换乘改为自建通道',
      desc: '从 网页版 v3.1 起，相邻的两座车站之间不再自动步行换乘，要修换乘通道（车站快捷操作或底部建站按钮里的「换乘通道」）。' + (done.length ? '本存档里原来有人走的站外换乘已补成标准通道，不收费：' + done.slice(0, 8).join('、') + (done.length > 8 ? ' 等' : '') + '。' : '本存档里没有在用的站外换乘。') });
    return done;
  };
  // 运营组织变化（运行交路，v2.5）：不改动轨道、不收费，立即重新编译并按新的路线求解；草案随之重新检查
  Game.prototype.refreshOperations = function () {
    this.netVersion++; this.opsVersion++; this.rev++;
    // 交路已变，刷新面板前撤销旧评估。已完成的历史报告仍可查阅。
    if (this._impactPlan) {
      this._impactPlan = null;
      if (this.impactReport?.status !== 'done') this.impactReport = null;
    }
    this.compiled = M.compile(this.net, this.city);
    if (CM.Fleet && this.fleet) { CM.Fleet.sync(this); this.fleet.ver++; }
    this.model.cancelPredict();
    this.model.setNetwork(this.compiled);
    this.tasks.quickCheck(this).forEach(o => this.logTask(o));
    const d = this.draft; if (d) { d.compVer = -1; d.evalVer = -1; this.invalidatePrediction(); }
    this.emit('network');
    this.emit('autosave', 'build');
  };
  // 预测
  Game.prototype.invalidatePrediction = function (msg) {
    const d = this.draft; if (!d) return;
    d.autoVer = null;   // 票价、月份等外部条件变化时，即使草案版本没变也要允许自动重算。
    if (d.pred.state === 'running') this.model.cancelPredict();
    if (d.pred.state !== 'idle') d.pred = { state: 'stale', msg: msg || '草案已修改，预测需要重新计算', last: d.pred.result || d.pred.last };
    this.emit('prediction');
  };
  Game.prototype.requestPrediction = function () {
    const d = this.draft; if (!d) return;
    if (this.pending || this.jumping || this._settlementTrafficNeedsRebuild || this.model.refreshing) {
      this.invalidatePrediction('正在进行城市结算，请稍后重新计算预测');
      return;
    }
    const ev = this.draftEval();
    if (d.pred.state === 'running' && d.pred.ver === d.ver) return;
    const C = this.draftCompiled();
    const ver = d.ver;
    if (M.opsKey(C) === M.opsKey(this.compiled)) {
      this.model.cancelPredict();
      d.pred = { state: 'same', ver };
      this.emit('prediction');
      return;
    }
    const affected = Array.from(ev.affectedLines);
    const self = this;
    const prediction = d.pred = { state: 'running', progress: 0, ver: ver };
    const gen = this.model.predict(C, affected, function (res) {
      if (self.draft !== d || d.pred !== prediction) return;
      res.conditions.y = self.clock.y; res.conditions.m = self.clock.m;
      self.draft.pred = { state: 'done', result: res, ver: ver };
      self.emit('prediction');
    });
    prediction.gen = gen;
    this.emit('prediction');
  };

  // ---------------- 查询 ----------------
  // 跨境附加费（v2.7，城市连接）：按接驳口单独设，折合成接驳口车站的进站成本后重新计算出行选择；0 表示不收
  Game.prototype.setCrossFee = function (id, v) {
    const c = this.econ.cross, old = c[id] || 0;
    if (!Number.isFinite(+v) || !CM.Fac.list(this.city).some(f => f.id === id && f.ext && f.ext.gate)) return false;
    v = Math.max(0, +v);
    if (v === old) return false;
    if (v > 0) c[id] = v; else delete c[id];
    this.rev++;
    this.model.cancelPredict();
    this.model.setNetwork(this.compiled, true);
    this.invalidatePrediction('跨境附加费已修改，建设预测需要重新计算');
    this.touch();
    return true;
  };


  Game.prototype.zoneName = function (z, site) {
    const m = this.model;
    const x = site?.x ?? m.zCx[z], y = site?.y ?? m.zCy[z];
    let best = null, bd = 1e9;
    for (const p of D.places) { const d = U.dist(x, y, p[1], p[2]); if (d < bd && (!site || (d < 5 && CM.Tasks.goalPointOpen(this.city, {x:p[1],y:p[2]})))) { bd = d; best = p[0]; } }
    // 附近有地名时只说地名（v2.6.1 玩家反馈）：片区按街道划分、范围很大，「石榴岗一带（官洲·生物岛）」读起来像在岛上
    if (bd < 5) return best + '一带';
    const rg = this.city.regionAt(x, y);
    return '片区' + (rg ? '（' + rg.name.replace(/（.*）/, '') + '）' : '');
  };
  // 片区早高峰拥堵：默认工作日（通勤口径）
  Game.prototype.zoneCong = function (z, dt) {
    const model = this.model, P = model.resultsFor(dt === 'we' ? 'we' : 'wd').per[0], road = model.road;
    let num = 0, den = 0;
    if (!Number.isInteger(z) || z < 0 || z >= model.Z) return 1;
    const { start, arcs } = model.zoneArcs;
    for (let i = start[z]; i < start[z + 1]; i++) {
      const a = arcs[i];
      const v = P.arcVol[a]; if (v <= 0) continue;
      num += v * road.arcLen[a] * (P.arcTime[a] / road.arcT0[a]); den += v * road.arcLen[a];
    }
    return den > 0 ? num / den : 1;
  };
  // 发展阶段名称：由各地图的场景数据提供（stages 为 [截止年份（不含）, 名称]，stageLast 为史料截止前的最后阶段）
  Game.prototype.stageName = function () {
    // 历史发展阶段（v2.2）：有 DATA.eras 的地图显示当前阶段名称
    if (CM.Eras && CM.Eras.enabled()) { const e = CM.Eras.current(this.year()); if (e) return e.name; }
    const y = this.clock.y;
    for (const s of D.stages || []) if (y < s[0]) return s[1];
    if (y <= CFG.growth.histEnd) return D.stageLast || '发展期';
    return D.fictional ? '持续发展' : '模拟未来';
  };

  // 从当期实际发车、步行与换乘网络计算站区发展。兼容单独加载旧模块的工具。
  Game.prototype.metroPull = function () {
    if (CM.Urban) return CM.Urban.pull(this);
    const m = this.model, net = m.net, C = net && net.C, acc = net && net.acc, city = this.city, W = city.W, H = city.H, G = CFG.metroLed;
    if (!C || !C.stations.length || !acc || !G) return null;
    const sd = m.stDailyWk && !m.dailyStale && m.stDailyWk.inn.length === C.stations.length ? m.stDailyWk : null;
    const field = new Float32Array(city.N), now = this.clock.y + (this.clock.m - 1) / 12, R = G.radius;
    const top = [];
    for (let i = 0; i < C.stations.length; i++) {
      const s = C.stations[i], st = this.net.stations[s.id]; if (!st || (C.serviced && !C.serviced[i])) continue;
      const since=st.serviceSince || st.built, age = since ? now - since[0] - (since[1] - 1) / 12 : G.years, x = U.clamp(age / G.years, 0, 1), ramp = 1 - (1 - x) * (1 - x);
      const lines = C.stationLines[i] ? C.stationLines[i].size : 1, flow = sd ? sd.inn[i] + sd.out[i] + sd.xfer[i] : 0;
      const k = (G.base + G.xfer * Math.max(0, lines - 1) + G.flow * Math.min(1, flow / G.flowFull) + (G.tod[st.tod || 0] || 0)) * ramp;
      if (k <= 0.001) continue;
      top.push({ name: st.name, x: s.x, y: s.y, k: k });
      const i0 = Math.max(0, Math.floor(s.x - R)), i1 = Math.min(W - 1, Math.ceil(s.x + R)), j0 = Math.max(0, Math.floor(s.y - R)), j1 = Math.min(H - 1, Math.ceil(s.y + R));
      for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) { const d = Math.hypot(q + 0.5 - s.x, j + 0.5 - s.y) / R; if (d < 1) field[j * W + q] += k * (1 - d) * (1 - d); }
    }
    if (!top.length) return null;
    top.sort(function (a, b) { return b.k - a.k; });
    const y = U.clamp(((acc.coverage || 0) - G.cov0) / (G.cov1 - G.cov0), 0, 1), M = y * y * (3 - 2 * y);
    return { field: field, M: M, w: G.wMin + (1 - G.wMin) * M, top: top.slice(0, 24), all: top };
  };
  // 地铁出行习惯（v2.3）：编译线网中车站 s 已开通的年数（按开通月份与当前日期；草案中的新站为 0）
  Game.habitAge = g => (C,s) => CM.Mobility ? CM.Mobility.age(g,C,s) : 0;

  // 拥堵变化的对比基准（v2.3）：工作日早高峰各路段的拥堵比（行驶时间 ÷ 自由流时间）按 0.01 一档存成字节（255 为未知）。
  // build：最近一次新增车站的建设确认前；year / yearPrev：每年 1 月。随存档保存；道路网络变化时按路段键重新对应
  Game.prototype.congSnapshot = function () {
    const m = this.model, road = m.road, P = m.resultsFor('wd').per[0];
    if (!road || !P || !P.arcTime || P.arcTime.length !== road.nA || !P.stats) return null;   // 发布的结果副本带统计（还没算过一轮的不记）
    const q = new Uint8Array(road.nA);
    for (let a = 0; a < road.nA; a++) q[a] = Math.max(0, Math.min(254, Math.round((P.arcTime[a] / road.arcT0[a] - 1) * 100)));
    return { ym: this.ym(), q: q, road: road };
  };
  // 对比用的基准（与当前道路网络对齐）；kind：build 建设以来，year 一年来（取 12 个月以前的一份）
  Game.prototype.congRefFor = function (kind) {
    const R = this.congRef; if (!R) return null;
    const ref = kind === 'year' ? (R.yearPrev && this.ym() - R.year.ym < 12 ? R.yearPrev : R.year) : R.build;
    if (!ref) return null;
    const road = this.model.road;
    if (ref.road !== road) {
      if (ref.road && ref.road.links) {
        const map = new Map(), old = ref.road, q = new Uint8Array(road.nA).fill(255);
        old.links.forEach(function (L) { map.set(L.key, L); });
        for (const L of road.links) { const o = map.get(L.key); if (!o) continue; const same = o.verts[0] === L.verts[0]; for (let d = 0; d < 2; d++) q[2 * L.id + d] = ref.q[2 * o.id + (same ? d : 1 - d)]; }
        ref.q = q;
      } else if (ref.q.length !== road.nA) return null;
      ref.road = road;
    }
    return ref;
  };
  const b64 = U.bytesToB64, unb64 = U.b64ToBytes;
  Game.packCong = function (R) {
    const out = {}; let any = false;
    for (const k of ['build', 'year', 'yearPrev']) { const r = R && R[k]; if (r && r.q) { out[k] = { ym: r.ym, label: r.label || '', q: b64(r.q) }; any = true; } }
    return any ? out : undefined;
  };
  Game.unpackCong = function (S) {
    if (!S) return null; const out = {};
    for (const k of ['build', 'year', 'yearPrev']) { const r = S[k]; if (r && typeof r.q === 'string') { try { out[k] = { ym: r.ym, label: r.label || '', q: unb64(r.q), road: null }; } catch (e) { /* 损坏的基准忽略 */ } } }
    return out;
  };

  // ---------------- 存档 ----------------
  // 交通状态随存档导出。浏览器缓存仍优先，缺少或失效时可以独立恢复。
  Game.prototype.trafficWarmState = function () {
    if (!CM.TrafficCache?.guard || !CM.SIM_STAMP || !this.model || this._settlementTrafficNeedsRebuild) return;
    try {
      const state = this.model.warmPack();
      if (!state) return;
      state.stamp = CM.SIM_STAMP;
      state.zones = this.model.zonePack();
      state.zoneHash = U.fnv(JSON.stringify(state.zones));
      state.guard = U.fnv(CM.TrafficCache.guard(this));
      return state;
    } catch (e) { console.warn('交通状态将在读档时重算', e); }
  };
  Game.prototype.serialize = function () {
    if (this.pending || this.jumping) throw new Error('正在进行月度结算，请稍候再保存');
    return {
      meta: { gameId: this.id, name: this.name, mode: this.mode, seed: this.seed, createdAt: this.createdAt, gameVersion: CFG.GAME_VERSION, map: this.mapId || 'gz', mapVersion: (CM.MAPS[this.mapId || 'gz'] || {}).mapVersion || 1, scenario: (CM.MAPS[this.mapId || 'gz'] || {}).scenario || '', mapFp: (CM.MAPS[this.mapId || 'gz'] || {}).fp || '' },
      clock: Object.assign({}, this.clock),
      city: this.city.serialize(),
      trafficWarm: this.trafficWarmState(),
      net: this.net,
      // 叠图只标出保存时正在运营的接驳站，避免停运或仅接了虚拟节点的车站引导邻城误接。
      intercityStops: CM.DATA.cityLink?.frontier ? CM.CityLink.nodes(this.city, this.compiled, this.year()).map(f => f.stationId) : undefined,
      econ: this.econ.serialize(),
      tasks: this.tasks.serialize(),
      corp: this.corp || undefined,   // 地铁公司的政府合同：招标、履约中与已结束的合同、履约信誉（v2.5）
      fleet: this.fleet || undefined,   // 车队：列车（车型、编组、购置年月与价格、配属线路与交路）与各线运营模式（v2.5）
      opsNote: this.opsNote || undefined,   // 地铁芯的过载提醒：持续月数与静默期（v2.5）
      events: this.events.slice(-300),
      history: this.history.slice(-1200),
      urban: CM.Urban?.save(this),
      netGone: this.netGone || undefined,   // 成长回放：拆除与线路改归的历史，旧档可缺省
      xlNoted: this.xlNoted || undefined, cityReview: this.cityReview || undefined, foresight: this.foresight || undefined,
      digs: this.digs || undefined, finds: this.finds || undefined,
      bgBase: this.bgBase || undefined,
      firedEvents: this.firedEvents, noTasks: this.noTasks || undefined, trafficYear: this.model.year, trafficChangedYm: this.trafficChangedYm,
      unlockAll: this.unlockAll || undefined, startYear: this.startYear || undefined, eraLog: this.eraLog || undefined,
      eraBase: this.eraBase || undefined, startBase: this.startBase || undefined,
      favs: this.favs,
      tutorial: this.tutorial && CM.Tutorial?.pack ? CM.Tutorial.pack(this) : this.tutorial || null,
      folks: this.folks ? { ...this.folks, netVersion: this.netVersion } : undefined,
      voices: this.voices || undefined,   // 地铁圈：关注的市民与他们的动态存档（v2.3）
      congRef: this.congRef ? Game.packCong(this.congRef) : undefined,   // 拥堵变化的对比基准（v2.3）
      milestones: this.milestones || null,
      mapInit: this.mapInit || null,
      macro: this.macro && CM.Macro ? CM.Macro.serialize(this.macro) : null,
      traffic: this.traffic || { v: CFG.TRAFFIC_MODEL },
      rulesRevision: CFG.RULES_REVISION,
      xferV: this.xferV,
      buildSeq: this.buildSeq || undefined,
      plan: this.plan || undefined,
      taskRecheckYM: this.taskRecheckYM ?? null,
      impactReport: Game.validImpact(this.impactReport) ? this.impactReport : null,
    };
  };
  Game.restoreGen = function* (s, sync) {
    const g = new Game();
    let complete = false;
    try {
      const m = s.meta;
      g.id = m.gameId; g.name = m.name; g.mode = m.mode; g.seed = m.seed; g.createdAt = m.createdAt;
      g.backupFailed = s.__backupFailed || null;
      g.mapId = m.map || 'gz';   // 调用前 CM.useMap 已切换到该地图
      g.digs = s.digs || null; g.finds = s.finds || null;   // 考古发现（v3.0）：已判定的工点与发现，建需求之前接上
      if (CM.Traits) CM.Traits.Arch.attach(g);
      if (s.tutorial) g.tutorial = s.tutorial;
      if (s.voices) { g.voices = s.voices; CM.Circle?.restore(g); }
      // 市民故事的年代迁移会读取存档日期，先恢复时钟。
      if (!s.clock) throw new Error('存档缺少可核实的游戏日期');
      g.clock = { ...s.clock, minute: s.clock.minute ?? CFG.START.minute };
      if (CM.applyMoneyEra) CM.applyMoneyEra(g.clock.y, g.clock.m);
      if (CM.Folks) CM.Folks.restore(g, s.folks);
      g.congRef = Game.unpackCong(s.congRef);
      g.city = new CM.City();
      yield* g.city.generateGen(g.seed, CFG.START.y, { deferGraphs: true, deferRoads: true });
      g.city.clockY = g.clock.y + (g.clock.m - 1) / 12;
      yield* g.city.restoreGen(s.city, g.clock.y);
      if (s.pendDemolish) for (const dm of s.pendDemolish) g.city.demolish(dm.c, dm.frac);
      g.plan = s.plan || null;
      if (g.plan && CM.SimPlan) CM.SimPlan.attach(g);
      // 全图解锁要在编译线网之前恢复：线路几何带有可建设范围的判断（玩家反馈：读档后已建线路在未开放区段报冲突）
      g.unlockAll = !!s.unlockAll && g.mode === 'free'; g.city.unlockAll = g.unlockAll;
      g.noTasks = !!s.noTasks && g.mode === 'free';
      dateLegacyLinks(s);
      g.net = s.net;
      const repairedRail = CM.Takeover?.repairAlignments?.(g.net);
      g.tasks = CM.Tasks.restore(s.tasks);
      M.pruneLinks(g.net);
      const repairedPlatforms=M.pruneShared(g.net,true);
      const kept = g.city.keepLegacyOpen(g.net, g.tasks, g.clock.y, g.clock.m).map(k => g.city.regions[k].name).join('、');
      lp(0.3, '恢复城市');
      // 交通模型版本：1.8 及更早的存档为 1（典型工作日、通勤与其他两类出行），载入时升级到当前模型
      const tv = (s.traffic && s.traffic.v) || 1, upgrade = tv < CFG.TRAFFIC_MODEL;
      const rampMonth=upgrade ? g.ym() : s.traffic?.rampMonth;
      const rulesUpgrade = (s.rulesRevision || 0) < CFG.RULES_REVISION;
      // 台北松山机场（v1.9 起可地下建设）：旧存档中该区域仍为未开放，读档时开放（机场照常运营，用地不开发）
      let airportOpened = null;
      if (D.airport && D.airport.buildable && D.airport.closeYear >= 9999) {
        const k = g.city.regions.findIndex(function (r) { return r.id === 'airport'; });
        if (k >= 0 && !g.city.regionOpen[k] && g.city.regions[k].open != null && g.city.regions[k].open <= g.clock.y) { g.city.openRegion(k, g.clock.y, g.clock.m); airportOpened = g.city.regions[k]; }
      }
      // 先设置存档年份，再构建一次需求，避免构造器按开局年完整求一遍后立即丢弃。
      g.econ = CM.Economy.restore(s.econ, g.clock);
      const repairedLedger = g.econ.cur !== s.econ.cur;
      if (s.mapUpgrade?.guangfoSource) g.econ.restoreOpeningGrant(g.clock);
      if (CM.Guangfo) g.econ.restoreCityAccounts(s.econ.cityAccounts, s.mapUpgrade?.guangfoSource);
      const reuseTraffic = !repairedRail && !repairedPlatforms && !upgrade && !rulesUpgrade && !airportOpened && !s.__mapMigratedFrom && !s.mapUpgrade;
      const warm = reuseTraffic && CM.TrafficCache?.guard && CM.SIM_STAMP && (s.trafficWarm?.stamp === CM.SIM_STAMP || CM.Save?.compatibleTraffic?.(s.trafficWarm?.stamp)) ? s.trafficWarm : null;
      // 建城和上一次交通刷新之间可能已有拆迁，先恢复求解使用的小区输入。
      function* initModel(state) {
        g.model = new CM.Model(g.city, {deferDemand:true});
        g.model.rampMonth=rampMonth;
        g.model.habitAge = Game.habitAge(g);
        g.model.fare = g.econ.fare; g.model.crossFee = g.econ.cross;
        g.model.setYear(s.trafficYear != null ? s.trafficYear : g.clock.y + (g.clock.m - 1) / 12);   // 不刷新的月份里，交通结果对应的年份早于当前日期（v2.6）
        g.model.setDayType(CM.Model.dayType(g.clock.y, g.clock.m, g.clock.d));
        yield* g.model.buildZonesGen();
        const restored = state && state.v === 1 && state.zones && state.zoneHash === U.fnv(JSON.stringify(state.zones)) && g.model.zoneRestore(state.zones);
        yield* g.model.buildDemandGen(sync);
        return !!restored;
      }
      const zonesRestored = yield* initModel(warm);
      M.repairStationNames(g.net, g.city);
      // 扩图后原接驳口可能移位或已成为图内机场。兼容已经转存过的旧档，只取消失效的接驳标记。
      if (CM.Fac) for (const st of Object.values(g.net.stations)) {
        if (st.portal && !CM.Fac.isPortalStation(st)) delete st.portal;
      }
      g.compiled = M.compile(g.net, g.city);
      g.xferV = s.xferV === 1 || !g.compiled.routes.length ? 1 : 0;
      g.model.legacyXfer = !g.xferV;
      g.model.setNetwork(g.compiled, false, yield* g.model.computeAccessGen(g.compiled));
      g.model.fare = g.econ.fare; g.model.crossFee = g.econ.cross;
      g.buildSeq = Number.isSafeInteger(s.buildSeq) && s.buildSeq > 0 ? s.buildSeq : 0;
      g.corp = s.corp && Array.isArray(s.corp.contracts) ? (CM.Corp ? CM.Corp.restore(s.corp, g.ym()) : s.corp) : null;
      g.fleet = s.fleet && Array.isArray(s.fleet.trains) ? s.fleet : null;
      if (g.fleet && CM.Fleet) g.model.fleetSource = function (net) { return CM.Fleet.plan(g, net); };
      g.opsNote = s.opsNote || null;
      g.bgBase = s.bgBase || null;
      g.trafficChangedYm = s.trafficChangedYm ?? null;
      g.events = s.events || []; g.history = s.history || []; g.firedEvents = s.firedEvents || {};
      g.xlNoted = !!s.xlNoted; g.netGone = s.netGone || null; g.cityReview = s.cityReview || null; g.foresight = s.foresight || null; g.city.foresight = g.foresight;
      g.favs = { stations: (s.favs && s.favs.stations) || [], lines: (s.favs && s.favs.lines) || [], names: (s.favs && s.favs.names) || {} };
      g.mapInit = s.mapInit || null;
      g.startYear = s.startYear || null; g.eraLog = s.eraLog || null;
      g.eraBase = s.eraBase || null; g.startBase = s.startBase || null;
      g.taskRecheckYM = s.taskRecheckYM ?? null;
      g.impactReport = Game.validImpact(s.impactReport) ? s.impactReport : null;
      g.milestones = s.milestones || null;
      lp(0.42, '恢复交通模型');
      const repairedTakeoverFleet = CM.Fleet && CM.Fleet.repairTakeoverFleet(g);
      const reusable = reuseTraffic && !g.model.legacyXfer && !repairedTakeoverFleet;
      const cacheHit = reusable && CM.TrafficCache && CM.TrafficCache.restore(g, s.__trafficState);
      let warmHit = false;
      if (!cacheHit && zonesRestored && reusable) {
        try {
          if (warm.guard === U.fnv(CM.TrafficCache.guard(g))) {
            lp(0.45, '恢复交通模型');
            warmHit = yield* g.model.warmRestoreGen(warm, sync);
          }
        } catch (e) { console.warn('重算存档中的交通状态', e); }
      }
      if (!cacheHit && !warmHit) {
        if (zonesRestored) {
          // 任何数据不匹配都丢弃整个候选模型，不能让已恢复的部分流量或旧小区数据参与冷启动。
          g.model.retired = true;
          yield* initModel(null);
          g.model.legacyXfer = !g.xferV;
          g.model.setNetwork(g.compiled, false, yield* g.model.computeAccessGen(g.compiled));
          if (g.fleet && CM.Fleet) g.model.fleetSource = net => CM.Fleet.plan(g, net);
        }
        g.model.onSolveProgress = f => lp(0.42 + 0.53 * f, '恢复居民出行');
        try { if (sync) g.model.solveNow(4); else { yield* g.model.solveGen(2); g.model.wake(4); } } finally { g.model.onSolveProgress = null; }
        if (g.model.legacyXfer) {
          if (g.model.net.acc.transfers.some(t => t.legacy)) {
            lp(0.96, '整理旧档换乘通道');
            g.migrateLegacyXfer();
            if (sync) g.model.solveNow(2); else { yield* g.model.solveGen(2); g.model.wake(4); }
          } else {
            g.model.legacyXfer = false;
            g.xferV = 1;
          }
        }
        if (sync && s.__trafficKey && !upgrade && !airportOpened && !s.__mapMigratedFrom && !s.mapUpgrade && CM.TrafficCache) CM.TrafficCache.put(s.__trafficKey, CM.TrafficCache.capture(g));
      }
      if (!cacheHit && s.__trafficKey && CM.TrafficCache) CM.TrafficCache.track(g, s.__trafficKey);
      if (CM.Milestones) CM.Milestones.backfill(g);
      if (CM.Eras) {
        CM.Eras.attach(g);
        if (s.mapUpgrade && !s.mapUpgrade.displayOnly && !s.mapUpgrade.zoneOnly) CM.Eras.rebaseMap(g);
        CM.Eras.ensureBases(g, true);
      }
      // 城市经济：有数据则恢复；1.7 及更早的存档（或数据不完整）从当前状态接入，不补造过去的记录，不改变已有资金与债务。
      // 接入失败时本局不启用经济模拟，原存档不受影响
      g.macro = null;
      if (CM.Macro && CM.Macro.enabled()) {
        try { CM.Macro.attach(g, s.macro || null); }
        catch (e) {
          console.error(e);
          try { g.macro = null; CM.Macro.attach(g, null); g.macroNote = '存档中的城市经济数据无法识别，已从当前状态重新接入'; }
          catch (e2) { console.error(e2); g.macro = null; g.econ.fisc = null; g.econ.quoteFn = null; g.macroError = '城市经济数据未能初始化（' + (e2 && e2.message || e2) + '），本局暂不启用；原存档未受影响'; }
        }
        if (g.macro && !s.macro) g.macroNote = '城市经济自 ' + g.clock.y + ' 年 ' + g.clock.m + ' 月起接入：此前的经济数据未记录，不作补造';
      }
      // 地图版本升级（范围扩展）：新增范围已按存档年份生成；城市经济按新范围调整统计口径。其余进度不变
      // mapUpgrade 由迁移函数写入解析出的副本（导入时随副本保存一次）；正常保存不再包含它，因此只执行一次
      if (s.mapUpgrade) {
        const mu = s.mapUpgrade;
        const ab = s.macro && s.macro.areaRebase;
        if (g.macro && CM.Macro && CM.Macro.rebaseArea && ab) {
          try {
            const c = g.city, W = c.W, b = ab.oldBox; let inBox = 0;
            if (b) {
              for (let j = Math.max(0,b[1]); j < Math.min(c.H,b[1]+b[3]); j++) for (let i = Math.max(0,b[0]); i < Math.min(W,b[0]+b[2]); i++) inBox += c.jobs[j * W + i];
            } else if (ab.juris) {
              const side = CM.Juris.index(ab.juris), cells = CM.Juris.cells(c);
              if (cells && side >= 0) for (let i = 0; i < c.N; i++) if (cells[i] === side) inBox += c.jobs[i];
            }
            if (inBox > 0) CM.Macro.rebaseArea(g, c.totals().jobs / inBox);
            delete g.macro.areaRebase;
          } catch (e) { console.error(e); }
        }
        g.backupFailed = s.__backupFailed || null;
        g.mapUpgradeInfo = mu;
        if (mu.merge) {
          g.logEvent({ tag: '版本', title: '地图合并：广州—佛山', desc: mu.note });
          g.upgradeNote = s.__backupFailed ? '存档已在内存中合并到新地图；升级前备份未能建立，不会自动保存，原存档保持不变' :
            (mu.imported ? mu.note : mu.note + '（升级前的原存档已另存为「升级前备份」，可在存档列表中载入或导出）');
        } else if (mu.zoneOnly) {
          g.logEvent({ tag: '版本', title: '交通小区更新', desc: mu.note });
          g.upgradeNote = s.__backupFailed ? '交通小区已更新，升级前备份未能建立，原存档保持不变' : '交通小区已更新，站线和经营进度保留';
        } else if (mu.displayOnly) {
          g.logEvent({ tag: '版本', title: '地图展示更新', desc: mu.note });
          g.upgradeNote = s.__backupFailed ? '地图展示已更新；升级前备份未能建立，不会自动保存，原存档保持不变' : '地图展示已更新，原有线网与经营进度保留；升级前的存档已单独备份';
        } else {
        g.logEvent({ tag: '版本', title: '地图范围扩展（第 ' + mu.from + ' 版 → 第 ' + mu.to + ' 版）', desc: (mu.note ? mu.note + '。' : '') + '新增范围按 ' + g.clock.y + ' 年的城市状态生成，原有车站、线路、资金、债务、任务与历史记录全部保留；城市经济按新范围调整统计口径。' });
        g.upgradeNote = s.__backupFailed ? '存档已在内存中升级到新的地图范围；升级前备份未能建立（' + s.__backupFailed + '），不会自动保存，原存档保持不变' :
          (mu.imported ? '导入的进度已接入大地图，原导入文件保持不变；新增区域按存档年份生成' : '地图范围已扩展：新增区域按 ' + g.clock.y + ' 年生成（升级前的原存档已另存为「升级前备份」，可在存档列表中载入或导出）');
        }
      }
      // 交通模型升级：保留原有建设、资金、债务、历史结算与任务进度；已结算的历史不重算。升级后三次结算设过渡保护（见 inTransition）
      if (upgrade) {
        g.traffic = { v: CFG.TRAFFIC_MODEL, from: m.gameVersion || '1.8.0', at: [g.clock.y, g.clock.m, g.clock.d], until: Math.max(g.ym()+3,Number(s.traffic?.until)||0), rampMonth };
        for(const t of g.tasks.active) if(t.type==='zoneCong' && t.metric==='carShare')delete t.metric;
        if (g.model.trafficReady()) g.tasks.rebaseCongestion(g);
        for (const t of g.tasks.active) if (t.type === 'ridership' && !t.basis) t.basis = 'wd';   // 进行中的客流任务沿用发布时的口径（典型工作日）
        if (g.macro && CM.Macro && CM.Macro.rebaseTE) { try { CM.Macro.rebaseTE(g); } catch (e) { console.error(e); } }
        g.logEvent({ tag: '版本', title: '交通模型升级（v' + CFG.GAME_VERSION + '）', desc: '存档来自 v' + g.traffic.from + '。设施吸引力、接驳和乘车偏好会在前三次月结中逐步调整。线网、资金、债务与历史记录保留。前三次月末结算保护满意度、任务和经营，实际收支照常结算。' });
        g.backupFailed = s.__backupFailed || null;
        g.upgradeNote = (s.__backupFailed ? '存档已在内存中升级到 v' + CFG.GAME_VERSION + ' 交通模型；升级前备份未能建立（' + s.__backupFailed + '），不会自动保存，原存档保持不变' :
          '存档已升级到 v' + CFG.GAME_VERSION + ' 交通模型（升级前的原存档已另存为「升级前备份」，可在存档列表中载入或导出）') + (s.__mapMigratedFrom && !s.mapUpgrade?.zoneOnly ? '；地图范围同时扩展' : '');
      } else g.traffic = Object.assign({ v: CFG.TRAFFIC_MODEL }, s.traffic);
      g.tasks.upgradeGoals(g);
      if(CM.Development) CM.Development.restore(g,upgrade);
      if (s.mapUpgrade && !s.mapUpgrade.displayOnly) g.traffic.until = Math.max(g.traffic.until || 0, g.ym() + 1);
      if (rulesUpgrade) {
        g.backupFailed = s.__backupFailed || null;
        g.traffic.until = Math.max(g.traffic.until || 0, g.ym() + 1);
        g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + '经营与任务规则已更新，旧票制、线网及历史账目保留' +
          (g.backupFailed ? '；升级前备份未能建立，不会自动保存，原存档保持不变' : (s.__backupSlot ? '（原存档已另存为升级前备份）' : ''));
        g.logEvent({ tag: '版本', title: '经营与建设功能更新', desc: (s.mapUpgrade && !s.mapUpgrade.displayOnly && !s.mapUpgrade.zoneOnly ? '地图范围同时扩展，' : '') + '保留原票制、站线、资金、债务、任务与已结算历史；更新后的规则只影响未来经营与任务评估，升级当月提供任务与满意度保护。' });
      }
      if ((s.city.terrainRevision || 1) < (D.terrainRevision || 1)) {
        const correction = D.terrainCorrection || {};
        g.backupFailed = s.__backupFailed || null;
        g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + (correction.summary || '历史海岸线已校正，原有车站和线路保留') +
          (g.backupFailed ? '；升级前备份未能建立（' + g.backupFailed + '），不会自动保存，原存档保持不变' : (s.__backupSlot ? '（原存档已另存为升级前备份）' : ''));
        g.logEvent({ tag: '版本', title: correction.title || '历史海岸线校正', desc: correction.desc || '在原地图范围内更新填海与机场边界，按存档年份修正水陆用地；保留原有车站、线路、资金、债务及已结算的历史记录。' });
      }
      if ((s.city.displayRevision || 1) < (D.displayRevision || 1)) {
        g.backupFailed = s.__backupFailed || null;
        g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + '地图展示已调整，原有线网与经营进度保留' +
          (g.backupFailed ? '；升级前备份未能建立，不会自动保存，原存档保持不变' : (s.__backupSlot ? '（原存档已另存为升级前备份）' : ''));
        g.logEvent({ tag: '版本', title: '地图展示调整', desc: '相关片区按当前地图与存档年份恢复为城市发展用地；保留原有车站、线路、资金、债务及已结算历史。' });
      }
      if (kept) {
        g.logEvent({ tag: '版本', title: '已有车站所在区域保持开放', desc: kept + '。已有车站及旧任务所在的区域和连片保留建设权限。' });
        g.upgradeNote = (g.upgradeNote ? g.upgradeNote + '；' : '') + '已有车站与任务所在的区域保持开放：' + kept;
      }
      if (airportOpened) g.logEvent({ tag: '规则', title: '新区域开放：' + airportOpened.name, desc: (D.airport.name || '机场') + '照常运营，用地不开发；范围内可以地下设站与地下穿越（v1.9 起）。' });
      g.econ.restoreOpeningGrant(g.clock);
      if (s.__saveRepair || repairedLedger) {
        const notes = [];
        if (s.__saveRepair?.clock) notes.push('存档日期已从本地记录恢复');
        if (repairedLedger || s.__saveRepair?.partnerLedger) notes.push(g.econ.cur.recovered || s.__saveRepair?.partnerLedger
          ? '当月账本部分明细缺失，已保留账户余额、已结算历史与可核实的记录'
          : '当月账本日期已恢复，账户余额与已结算历史保留');
        if (g.backupFailed) notes.push('原存档备份未能写入，本次不会自动保存');
        g.upgradeNote = [g.upgradeNote, ...notes].filter(Boolean).join('；');
      }
      CM.Urban?.init(g,s.urban);
      complete = true;
      return g;
    } finally {
      // 取消或载入出错后，尚未发出的后台任务不再继续占用线程。
      if (!complete && g.model) { g.model.retired = true; g.model.cancelPredict(); if (CM.CarPool) CM.CarPool.pump(); if (CM.OdPool) CM.OdPool.pump(); }
    }
  };
  Game.prototype.clockRate = function (minute) {
    const base = CFG.time.speeds[this.speed - 1] || 0, m = minute == null ? this.clock.minute : minute;
    if (m < 360 && (!CM.Settings || CM.Settings.get('nightFast') !== false)) return base * CFG.time.nightFast;
    return base;
  };

  Game.prototype.visualRate = function () {
    if (!(this.speed > 0) || this.jumping) return 0;
    return Math.min(CFG.time.speeds[this.speed - 1], CFG.time.visualMaxSpeed);
  };

  Game.prototype.clockWaitingForTraffic = function () {
    return this.speed > 0 && this.clock.minute >= DAY_END && !this.model.trafficReady();
  };
  Game.prototype.advanceClock = function (dt) {
    let left = dt;
    for (let guard = 0; guard < 8 && left > 1e-9; guard++) {
      const m = this.clock.minute, rate = this.clockRate(m);
      if (!(rate > 0)) return;
      const edge = m < 360 ? 360 : 1440;
      const perSec = rate / CFG.time.secPerHour * 60, need = (edge - m) / perSec;
      if (left < need) { this.clock.minute = m + left * perSec; return; }
      left -= need;
      this.clock.minute = Math.min(edge, DAY_END);
      if (edge >= 1440) {
        // 白天可与客流计算并行。只在日终需要新结果才能结算票款与成本。
        if (!this.model.trafficReady()) return;
        this.pending = this.settleDay(true);
        if (!this.pending.next().done) return;
        this.pending = null;
      }
    }
  };

})(window.CM);
