'use strict';
// 交通模拟：小区与重要设施的分目的出行需求（重力模型）→ 步行接驳与地铁路径 → 汽车/地铁方式选择（Logit）→ 道路分配与拥堵（BPR + 成本线搜索）
// 地铁运力按客流自动调整；所有计算分时段进行，并以时间切片方式运行，保证画面流畅。
// v1.9：出行分为通勤、上学、购物、医疗、旅游休闲与交通枢纽接驳六类；重要设施作为独立的目的地节点（自有位置与步行接驳），
// 普通设施按小区用地汇总；工作日与周末分别求解（两套各 4 个时段），实时交通按当天类型显示，日均指标按 5:2 加权。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const NP = 4;
  const INF = 1e30;
  const PK = ['hw', 'sc', 'sh', 'md', 'lz', 'hb'], NPK = 6;
  const HW = 0, SH = 2, LZ = 4;
  const skimKeys = new WeakMap(); let skimSerial = 0;
  const DT = ['wd', 'we'];
  // 夜间约九成出行发生在运营时间内。方式选择时只计一次，车站、票款和各项日统计共用同一批乘客。
  const metroService = [1, 1, 1, 0.9];
  const TKEY = ['tHW', 'tSC', 'tSH', 'tMD', 'tLZ', 'tHB'], MKEY = ['mHW', 'mSC', 'mSH', 'mMD', 'mLZ', 'mHB'];
  CM.TRIP_KEYS = PK;

  // ---------------- 汽车分配：并行最短路（v2.1） ----------------
  // 每个起点小区一棵道路最短路树：写出到各小区的汽车行程时间 / 里程（行程时间表的一行），并把该起点的汽车需求沿树回溯到路段。
  // 起点按「本次需要计算的起点列表」固定分成 CAR_BLOCKS 块：每块的路段流量在块内按起点顺序累加，各块再按块顺序合计。
  // 分块与工作线程数量无关，因此多线程与单线程（不支持 Worker、同步求解或工作线程出错时）结果逐位相同；
  // 与 v2.0 的逐起点累加相比只有浮点舍入级别的差异，最短路、需求与分配规则不变。
  // 下面三个函数会原样复制到工作线程中执行（不能引用外部变量，INF 在两边都定义为 1e30）
  const CAR_BLOCKS = 32;
  // 求解生成器在等待工作线程时让出的值：外层循环（实时求解、跳月、预测）见到它就不再空转，让工作线程的结果消息先进来
  const WAIT = CM.SIM_WAIT = Object.freeze({ wait: true });
  // Worker 异常退出不一定触发 error。只对没有完成任何分块的等待计时，保留原有主线程补算路径。
  // 切回前台时重新计时，不能把 WebView 挂起的时间当成线程失联。
  let resumed = 0;
  CM.resumeWorkers = function () { resumed++; };
  // 加载和快进覆盖地图，镜头标志可能停在点击前一帧。不能据此禁用分段选站或接驳预计算。
  function interacting() {
    return !!(CM.frameBudget?.active || CM.R?.interacting) && !CM.game?.jumping && !CM.isLoading?.();
  }
  // 只调整下一批领取任务的线程数。运行中的块不撤回，不改变求解轮次和汇总顺序。
  function trafficSlots(n, road, backlog) {
    const g = CM.game;
    if (!g || g.jumping || CM.isLoading?.()) return n;
    const moving = interacting(), budget = CM.frameBudget;
    // 暂停且松手后界面可能进入低频刷新，不能继续依赖最后一帧的超时信号。
    if (!moving && (g.pending || g.speed === 0)) return n;
    // 手势中为合成和三维分块留出时间。已经发出的任务自然完成。
    if (moving && road && budget) return Math.max(1, Math.ceil(n / 4));
    const load = budget?.workerPressure || 0;
    if (moving) return Math.max(1, Math.ceil(n / (load >= 2 ? 4 : 2)));
    if (load >= 2) return Math.max(1, Math.ceil(n * .5));
    if (load) return Math.max(1, Math.ceil(n * .75));
    if (!road) return n;
    // 画面有持续余量且队列足够长，借用余下的道路槽位。
    if (backlog >= 2 * n && budget?.workerSpare >= 24) return n;
    return Math.max(1, Math.ceil(n * .75));
  }
  function poolSlots(list) {
    return list ? trafficSlots(list.length, false, 0) : 0;
  }
  // 四种任务共享本帧的新任务额度，回包触发的续派也计入。只保存池引用，
  // 不复制请求或转移过的数组；换图、取消和超时始终由原队列处理。
  const delayedPools = [];
  function limitTraffic(b) {
    const game = CM.game;
    return Number.isFinite(b?.workerQuota) && game && !game.jumping && !game.pending && !CM.isLoading?.();
  }
  function canDispatch(pool) {
    const b = CM.frameBudget;
    if (!limitTraffic(b)) return true;
    if (b.workerQuota > 0) { b.workerQuota--; return true; }
    if (!delayedPools.includes(pool)) delayedPools.push(pool);
    return false;
  }
  CM.dispatchTraffic = function () {
    // 每池每帧最多重试一次；没拿到额度的排在下帧最前面。
    for (let n = delayedPools.length; n > 0; n--) {
      const b = CM.frameBudget;
      if (b?.workerQuota === 0 && limitTraffic(b)) break;
      const pool = delayedPools.shift();
      if (pool.list && pool.queue.length && !pool.off) pool.pump();
    }
  };
  // 故障只停用对应的池。当前请求由主线程接管，恢复只在新请求进入时发生，
  // 不重放已经转移缓冲区的任务。连续两次重试仍失败则保留本次会话的串行后备。
  function suspendWorkerPool(pool, why) {
    pool.off = true;
    pool.why = String(why);
    pool.failures = (pool.failures || 0) + 1;
    const unavailable = typeof Worker === 'undefined' || typeof Blob === 'undefined' ||
      typeof URL === 'undefined' || !URL.createObjectURL || why?.name === 'SecurityError';
    const delay = pool.failures === 1 ? 5000 : pool.failures === 2 ? 30000 : Infinity;
    pool.retryAt = unavailable ? Infinity : performance.now() + delay;
  }
  function workerBlocked(pool) {
    if (!pool.off) return false;
    if (!Number.isFinite(pool.retryAt) || globalThis.document?.hidden || performance.now() < pool.retryAt) return true;
    pool.off = false;
    return false;
  }
  function bindTrafficWorker(pool, slot, worker) {
    // 回收、缩容和重建后，旧 Worker 已排队的消息或异常不能污染下一批请求。
    const active = () => !pool.off && pool.list?.includes(slot);
    worker.onmessage = e => {
      if (!active()) return;
      const m = e.data;
      if (!Number.isInteger(m?.req) || m.stale || (slot.job && slot.job.part !== m.part)) {
        pool.fail('工作线程返回的分块已失效');
        return;
      }
      pool.done(slot, m);
    };
    worker.onerror = e => {
      e?.preventDefault?.();
      if (active()) pool.fail(e?.error || e?.message || '工作线程出错');
    };
    worker.onmessageerror = () => { if (active()) pool.fail('工作线程消息无法读取'); };
  }
  function* waitForWorker(pool, req, remaining) {
    const generation = pool.list;
    let left = remaining(), lastProgress = performance.now(), epoch = resumed;
    while (left > 0 && !req.failed) {
      yield WAIT;
      // 读档、快进、离开城市时可能没有画面帧，不能让上一帧推迟的任务阻塞新进度。
      if (delayedPools.length && !limitTraffic(CM.frameBudget)) CM.dispatchTraffic();
      const now = performance.now(), current = remaining();
      if (current !== left || epoch !== resumed || globalThis.document?.hidden) { lastProgress = now; epoch = resumed; }
      else if (!req.failed && now - lastProgress >= 30000) pool.fail('工作线程长时间未返回结果');
      left = current;
    }
    // 创建成功不代表已经恢复。只有新一轮的完整结果才能重置连续失败计数。
    if (pool.failures && !pool.off && generation === pool.list && !req.failed && !req.abandoned) {
      pool.failures = 0;
      pool.retryAt = 0;
      pool.why = null;
    }
  }
  // 普通设备和预测始终最多交错两个时段。载入和快进的并发上限还受矩阵尺寸约束。
  const PIPE_W = 2;
  // 道路最短路内核（v3.3 性能重写，结果与 v2.9 起的算法逐位一致）：
  // 1. 路段按出发节点排成连续数组（carGraph 的 csrTo / csrKm，第 k 项即 outArc[k] 号路段），每次分配先把路段时间按同一顺序排一份（carTimes），
  //    内层循环顺序读取，不再经 outArc 间接寻址；pred 记连续数组下标，回溯流量时再换回路段编号。
  // 2. 按终点判定提前停止：起点需要的每个终点小区，一旦「已定下的最佳行程 < 当前距离 + 该小区接入时间的最小值」，剩下没定下的接入点
  //    （最终距离不小于当前距离）不可能更近，该小区即可判定；全部终点判定后停止。以前要等所有接入点都定下来，实测几乎总是搜完全图。
  //    选出的接入点、行程时间、里程与回溯的路段流量都与搜完全图相同（没定下的节点不在任何选中路径上，流量为 0）。
  function carTimes(G, time, out) { const arc = G.outArc, n = G.nA; for (let k = 0; k < n; k++) out[k] = time[arc[k]]; return out; }
  // tP：排好的路段时间；nDest：起点需要判定的终点数（carOriginRow 已在 W 中登记各终点的接入点、阈值与链表）
  function carTree(G, tP, origin, W, nDest) {
    const dist = W.dist, dkm = W.dkm, pred = W.pred, order = W.order, keys = W.heapK, values = W.heapV, mark = W.mark, stamp = W.stamp;
    const start = G.start, node = G.nodes, initial = G.times, km = G.km, outStart = G.outStart, csrTo = G.csrTo, csrKm = G.csrKm;
    const head = W.nHead, lNext = W.lNext, lDest = W.lDest, lT = W.lT, best = W.dBest, left = W.dLeft, minT = W.dMinT, res = W.dRes;
    dist.fill(INF);
    let count = 0, open = nDest, unreached = nDest, nextCheck = 0;
    for (let k = start[origin]; k < start[origin + 1]; k++) {
      const v = node[k], t = initial[k];
      if (t < dist[v]) {
        dist[v] = t; dkm[v] = km[k]; pred[v] = -1;
        let i = count++;
        while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= t) break; keys[i] = keys[p]; values[i] = values[p]; i = p; }
        keys[i] = t; values[i] = v;
      }
    }
    let no = 0;
    while (count) {
      const u = values[0], du = keys[0], n = --count;
      if (n > 0) {
        const key = keys[n], val = values[n];
        let i = 0;
        for (;;) {
          const lc = i * 2 + 1; if (lc >= n) break;
          const rc = lc + 1, child = rc < n && keys[rc] < keys[lc] ? rc : lc;
          if (keys[child] >= key) break;
          keys[i] = keys[child]; values[i] = values[child]; i = child;
        }
        keys[i] = key; values[i] = val;
      }
      if (du > dist[u]) continue;
      order[no++] = u;
      if (mark[u] === stamp) {
        for (let l = head[u]; l >= 0; l = lNext[l]) {
          const j = lDest[l]; if (res[j]) continue;
          const c = du + lT[l];
          if (c < best[j]) { if (best[j] === INF) unreached--; best[j] = c; }
          if (--left[j] === 0) { res[j] = 1; open--; }
        }
      }
      if (!open) break;
      // 全部终点都有候选后，每隔约 5 分钟路程复查一次下界。严格小于才排除等长路径，
      // 保留网页版最短路堆的同距顺序，主线程和稀疏 Worker 共用。
      if (!unreached && du >= nextCheck) {
        let j = 0;
        while (j < nDest && (res[j] || du + minT[j] > best[j])) j++;
        if (j === nDest) break;
        nextCheck = du + 5;
      }
      for (let k = outStart[u], e = outStart[u + 1]; k < e; k++) {
        const v = csrTo[k], nd = du + tP[k];
        if (nd < dist[v]) {
          dist[v] = nd; dkm[v] = dkm[u] + csrKm[k]; pred[v] = k;
          let i = count++;
          while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= nd) break; keys[i] = keys[p]; values[i] = values[p]; i = p; }
          keys[i] = nd; values[i] = v;
        }
      }
    }
    return no;
  }
  // 起点 o：行程时间与里程写入 outT / outK 的 off 起一行（不可达的小区不写，保留原值；工作线程的行预先填 NaN 表示「未写」），
  // 流量累加到本块的 auxP；不可达条目保留原值。
  // v2.9 行程表只存用得到的小区对：dests[q0..q1) 为起点 o 需要的终点小区（升序），dem[q] 为对应的汽车需求，
  // 结果写入 outT / outK[q - shift]（不可达的不写，保持调用方填好的 NaN）。终点按小区编号升序处理，
  // 需求只出现在这些小区对上，所以路段流量的累加顺序与逐个小区遍历完全相同，结果逐位一致。tP 为 carTimes 排好的路段时间
  // v4.1 拆成四步（远郊节点汇总要几个起点共用一棵树）：carStamp 开新一轮登记、carRegister 登记终点（同一棵树的多个起点共用时已登记的小区跳过）、
  // carRow 写一个起点的一行、carBack 沿树回溯路段流量。单个起点的结果、累加顺序与原来的 carOriginRow 完全相同
  function carStamp(W) { if (W.stamp >= 2147480000) { W.mark.fill(0); W.djS.fill(0); W.stamp = 0; } W.nD = 0; W.nL = 0; return ++W.stamp; }
  function carComp(G, o) { const comp = G.comp, cs = G.start, cn = G.nodes; let oc = -1; if (comp) for (let k = cs[o]; k < cs[o + 1]; k++) { const c = comp[cn[k]]; if (oc === -1) oc = c; else if (c !== oc) { oc = -2; break; } } return oc; }
  function carRegister(G, dests, q0, q1, skip, oc, W, stamp) {
    const comp = G.comp, connStart = G.start, connNode = G.nodes, connTime = G.times;
    const mark = W.mark, head = W.nHead, lNext = W.lNext, lDest = W.lDest, lT = W.lT, best = W.dBest, left = W.dLeft, minT = W.dMinT, res = W.dRes, djS = W.djS;
    let nD = W.nD, nL = W.nL;
    for (let q = q0; q < q1; q++) {
      const d = dests[q];
      if (d === skip || djS[d] === stamp) continue;
      const k0 = connStart[d], k1 = connStart[d + 1]; if (k0 === k1) continue;
      const first = nL;
      djS[d] = stamp;
      const j = nD; let mt = INF;
      for (let k = k0; k < k1; k++) {
        const nd = connNode[k];
        if (oc >= 0 && comp[nd] !== oc) continue;
        if (mark[nd] !== stamp) { mark[nd] = stamp; head[nd] = -1; }
        lDest[nL] = j; lT[nL] = connTime[k]; lNext[nL] = head[nd]; head[nd] = nL; nL++;
        if (connTime[k] < mt) mt = connTime[k];
      }
      if (nL === first) continue;
      nD++; best[j] = INF; left[j] = nL - first; minT[j] = mt; res[j] = 0;
    }
    W.nD = nD; W.nL = nL;
  }
  // 写起点 o 的一行（树按 rep 建好）。o 是同组的其他小区时（远郊节点汇总），行程时间与里程按两小区到终点的直线距离差修正（每公里约 2 分钟），
  // 路段流量沿 rep 的路径加载；到 rep 本身按直线估算、不加载
  function carRow(G, o, rep, dests, q0, q1, dem, W, outT, outK, shift) {
    const dist = W.dist, dkm = W.dkm, accN = W.accN, connStart = G.start, connNode = G.nodes, connTime = G.times, connKm = G.km;
    const mem = o !== rep, zx = G.zx, zy = G.zy, kc = G.kmC;
    for (let q = q0; q < q1; q++) {
      const d = dests[q];
      if (d === o) continue;
      if (mem && d === rep) { const km = Math.sqrt((zx[o] - zx[d]) * (zx[o] - zx[d]) + (zy[o] - zy[d]) * (zy[o] - zy[d])) * kc * 1.3; outT[q - shift] = km / 0.4 + 2; outK[q - shift] = km; continue; }
      let bt = INF, bk = 0, bn = -1;
      for (let k = connStart[d]; k < connStart[d + 1]; k++) { const nd = connNode[k], v = dist[nd] + connTime[k]; if (v < bt) { bt = v; bk = dkm[nd] + connKm[k]; bn = nd; } }
      if (bn < 0 || bt >= INF) continue;
      if (mem) {
        const dd = (Math.sqrt((zx[o] - zx[d]) * (zx[o] - zx[d]) + (zy[o] - zy[d]) * (zy[o] - zy[d])) - Math.sqrt((zx[rep] - zx[d]) * (zx[rep] - zx[d]) + (zy[rep] - zy[d]) * (zy[rep] - zy[d]))) * kc * 1.2;
        bt = Math.max(bt * 0.3, bt + dd / 0.5); bk = Math.max(bk * 0.3, bk + dd);
      }
      const x = dem[q];   // 线程块按序读取后原位写回里程，此后不再读取该条需求。
      outT[q - shift] = bt; outK[q - shift] = bk;
      if (x > 0) accN[bn] += x;
    }
  }
  function carBack(G, W, no, auxP) {
    const pred = W.pred, order2 = W.order, accN = W.accN, arcFrom = G.arcFrom, outArc = G.outArc;
    for (let q = no - 1; q >= 0; q--) {
      const n = order2[q], a = accN[n];
      if (a > 0) { const e = pred[n]; if (e >= 0) { const arc = outArc[e]; auxP[arc] += a; accN[arcFrom[arc]] += a; } accN[n] = 0; }
    }
  }
  // 起点 o：行程时间与里程写入 outT / outK（不可达的不写，保留调用方填好的 NaN），流量累加到 auxP（见 carTree 的提前停止与 v2.9 只存用得到的小区对）
  function carOriginRow(G, tP, o, dests, q0, q1, dem, W, outT, outK, shift, auxP) {
    if (G.start[o] === G.start[o + 1]) return;
    const stamp = carStamp(W);
    carRegister(G, dests, q0, q1, o, carComp(G, o), W, stamp);
    if (W.nD === 0) return;   // 没有开车到得了的终点：不写结果、不加流量
    const no = carTree(G, tP, o, W, W.nD);
    carRow(G, o, o, dests, q0, q1, dem, W, outT, outK, shift);
    carBack(G, W, no, auxP);
  }
  // 一组共用一棵树的起点（远郊节点汇总，v4.1）：os[i0] 为代表小区，其余为同组小区；各起点的终点范围由 qr(k) 给出 [q0, q1, shift]
  function carGroupRows(G, tP, os, i0, i1, qr, dests, dem, W, outT, outK, auxP) {
    const rp = os[i0], stamp = carStamp(W), oc = carComp(G, rp);
    for (let k = i0; k < i1; k++) { const r = qr(k); carRegister(G, dests, r[0], r[1], rp, oc, W, stamp); }
    // 组内只有去代表小区的需求时也要算出里程，不能因为没有其他终点漏掉这一行。
    if (W.nD === 0) {
      for (let k = i0 + 1; k < i1; k++) {
        const r = qr(k);
        for (let q = r[0]; q < r[1]; q++) if (dests[q] === rp) carRow(G, os[k], rp, dests, q, q + 1, dem, W, outT, outK, r[2]);
      }
      return;
    }
    const no = carTree(G, tP, rp, W, W.nD);
    for (let k = i0; k < i1; k++) { const r = qr(k); carRow(G, os[k], rp, dests, r[0], r[1], dem, W, outT, outK, r[2]); }
    carBack(G, W, no, auxP);
  }
  function carWork(G) {
    const L = G.nodes.length, Z = G.Z;
    return { dist: new Float64Array(G.nN), dkm: new Float32Array(G.nN), pred: new Int32Array(G.nN), order: G.nN <= 32768 ? new Int16Array(G.nN) : new Int32Array(G.nN), accN: new Float64Array(G.nN), heapK: new Float64Array(G.nA + 4), heapV: G.nN <= 65536 ? new Uint16Array(G.nA + 4) : new Int32Array(G.nA + 4), mark: new Int32Array(G.nN), stamp: 0,
      tP: new Float32Array(G.nA), nHead: new Int32Array(G.nN), lNext: new Int32Array(L), lDest: new Int32Array(L), lT: new Float64Array(L),
      dBest: new Float64Array(Z), djS: new Int32Array(Z), nD: 0, nL: 0, dLeft: new Int32Array(Z), dMinT: new Float64Array(Z), dRes: new Uint8Array(Z) };
  }
  // 工作线程入口：收到道路图（每次路网变化一次）与计算块，逐起点计算并回传（缓冲区转移，不复制）。
  // 稀疏块用 JavaScript 提前结束，稠密块仍可由现有 WASM 内核计算。
  function carWorkerMain() {
    let G = null, W = null, kernel = null, module = null;
    let requestId = null, roadTime = null, orderedTime = null;
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'graph') {
        G = m.G; W = kernel = null; module = m.kernel;
        requestId = roadTime = orderedTime = null;
        return;
      }
      if (m.type !== 'block') return;
      if (!G || G.id !== m.gid) { postMessage({ req: m.req, b: m.b, stale: true }); return; }
      // 同一轮分配的所有起点块共用路段时间。新轮次到来后重建按路段排列的时间表。
      if (m.time) { requestId = m.req; roadTime = m.time; orderedTime = null; }
      if (!roadTime || requestId !== m.req) { postMessage({ req: m.req, b: m.b, stale: true }); return; }
      // 本块各起点需要的终点：tDest[tStart[i]..tStart[i+1])，需求 dem 与之对齐；结果也只回传这些终点（v2.7.1）
      const n = m.origins.length, tStart = m.tStart, tDest = m.tDest, nt = tDest.length;
      const rowsT = new Float32Array(nt).fill(NaN), rowsK = m.packed ? m.dem : new Float32Array(nt).fill(NaN);
      if (module && !m.share?.includes(1) && nt >= n * G.Z * 0.75) {
        let result;
        try {
          if (!kernel) {
            // WASM 固定使用 32 位索引，只在稠密块真正启用它时扩回对应字段。
            const wide = {...G};
            for (const k of ['nodes','arcFrom','arcTo','outArc']) if (G[k].BYTES_PER_ELEMENT === 2) wide[k] = Int32Array.from(G[k]);
            kernel = roadKernelWorker(module, wide);
          }
          const dense = new Float32Array(n * G.Z);
          for (let i = 0; i < n; i++) for (let q = tStart[i]; q < tStart[i + 1]; q++) dense[i * G.Z + tDest[q]] = m.dem[q];
          result = kernel.solve({ origins: m.origins, dem: dense, time: roadTime });
        } catch (e) { module = kernel = null; }
        // 输入已原位写回后，发送失败须交给主线程补算，不能再把里程当成需求重试。
        if (result) {
          for (let i = 0; i < n; i++) for (let q = tStart[i]; q < tStart[i + 1]; q++) {
            const k = i * G.Z + tDest[q]; rowsT[q] = result.rowsT[k]; rowsK[q] = result.rowsK[k];
          }
          postMessage({ req: m.req, b: m.b, rowsT, rowsK, aux: result.aux, kernel: true }, [rowsT.buffer, rowsK.buffer, result.aux.buffer]);
          return;
        }
      }
      if (!W) W = carWork(G);
      const aux = m.scratch?.length === G.nA ? m.scratch.fill(0) : new Float32Array(G.nA), tP = orderedTime || (orderedTime = carTimes(G, roadTime, W.tP));
      const sh = m.share, qr = function (k) { return [tStart[k], tStart[k + 1], 0]; };
      for (let i = 0; i < n;) {
        let j = i + 1; while (sh && j < n && sh[j]) j++;
        if (j === i + 1) carOriginRow(G, tP, m.origins[i], tDest, tStart[i], tStart[i + 1], m.dem, W, rowsT, rowsK, 0, aux);
        else carGroupRows(G, tP, m.origins, i, j, qr, tDest, m.dem, W, rowsT, rowsK, aux);
        i = j;
      }
      if (m.packed) for (let q = 0; q < nt; q++) if (rowsT[q] !== rowsT[q]) rowsK[q] = NaN;
      postMessage({ req: m.req, b: m.b, rowsT: rowsT, rowsK: rowsK, aux: aux }, [rowsT.buffer, rowsK.buffer, aux.buffer]);
    };
  }
  // 每个块只转移两块私有内存。偏移始终为 32 位，小区编号在范围内才用 16 位。
  // 原表和 carDem 不转移，取消或线程失败后可原样补算。
  function carPacket(run, first, end, shared, start, dest, demand, Z) {
    const n = end - first, Index = Z <= 65536 ? Uint16Array : Int32Array;
    let count = 0;
    for (let i = first; i < end; i++) count += start[run[i] + 1] - start[run[i]];
    const head = (n + 1) * 4, size = Index.BYTES_PER_ELEMENT;
    const meta = new ArrayBuffer(head + (n + count) * size + n);
    const tStart = new Int32Array(meta, 0, n + 1), origins = new Index(meta, head, n);
    const tDest = new Index(meta, head + n * size, count), share = new Uint8Array(meta, meta.byteLength - n, n);
    const dem = new Float32Array(count);
    // 连续行合并拷贝。远郊组可能跳行或倒序，遇到断点才创建下一对临时视图。
    let from = n ? start[run[first]] : 0, at = 0;
    for (let i = 0; i < n; i++) {
      const o = run[first + i], b = start[o + 1];
      origins[i] = o; share[i] = shared[first + i];
      tStart[i + 1] = at + b - from;
      if (i + 1 < n && start[run[first + i + 1]] === b) continue;
      tDest.set(dest.subarray(from, b), at); dem.set(demand.subarray(from, b), at);
      at = tStart[i + 1];
      if (i + 1 < n) from = start[run[first + i + 1]];
    }
    return { origins, tStart, tDest, dem, share, packed: true };
  }
  // 道路图（随 roadData 一起缓存）：工作线程与主线程使用同一份紧凑数组
  function carGraph(model) {
    const rd = model.roadData, road = model.road;
    if (rd.G) return rd.G;
    // 只按道路拓扑找连通片，方向仍由最短路搜索判断。
    const comp = Int32Array.from({ length: road.nN }, (_, i) => i);
    const root = function (v) {
      while (comp[v] !== v) { comp[v] = comp[comp[v]]; v = comp[v]; }
      return v;
    };
    for (let a = 0; a < road.nA; a++) comp[root(road.arcFrom[a])] = root(road.arcTo[a]);
    for (let v = 0; v < comp.length; v++) comp[v] = root(v);
    rd.G = { id: ++CarPool.gseq, Z: model.Z, nN: road.nN, nA: road.nA, outStart: road.outStart, outArc: road.outArc, arcTo: road.arcTo, arcFrom: road.arcFrom,
      start: rd.start, nodes: rd.nodes, times: rd.times, km: rd.km, zones: rd.zones, arcKm: rd.arcKm, comp: comp,
      zx: model.zCx && Float32Array.from(model.zCx), zy: model.zCy && Float32Array.from(model.zCy), kmC: CFG.CELL_M / 1000,
      csrTo: Int32Array.from(road.outArc, a => road.arcTo[a]), csrKm: Float64Array.from(road.outArc, a => rd.arcKm[a]) };
    return rd.G;
  }
  // 工作线程池：页面内用 Blob 创建（桌面 CSP 已允许 blob: 工作线程）；无法创建或出错时整体退回主线程计算。
  // 道路、寻路和出行选择有各自的工作区。弱设备只保留基本池，载入和跳月
  // 仅在内存充足时临时扩充道路池。未报告内存的触屏 WebView 保守分配。
  // 无交互的月结、快进和载入可以使用相同的并行预算。触摸地图时立即限制后续任务。
  function bulkTraffic(game) {
    return !!(game?.jumping || CM.isLoading?.() || (game?.pending && !interacting()));
  }
  function workerPlan() {
    const nav = globalThis.navigator || {};
    const touch = nav.maxTouchPoints > 0 || !!globalThis.matchMedia?.('(pointer: coarse)').matches;
    const cores = Math.max(1, Math.floor(Number(nav.hardwareConcurrency) || 2));
    const mem = Number(nav.deviceMemory) || (touch ? 4 : 8);
    const spare = Math.max(1, cores - (cores >= 4 ? 2 : 1));
    const rich = cores >= 8 && mem >= 6;
    const cap = mem <= 2 ? 1 : mem <= 4 ? 4 : touch ? 7 : 13;
    const total = Math.min(cap, spare);
    const mode = total >= 10 ? 3 : total >= 6 ? 2 : total >= 2 ? 1 : 0;
    const metro = total >= 8 ? 2 : total >= 4 ? 1 : 0;
    const road = total - mode - metro;
    const fastTotal = rich ? Math.min(touch ? 10 : 16, cores - (cores >= 12 ? 2 : 1)) : total;
    return {road, mode, metro, fastTotal, fastPeriods: rich && cores >= 12 ? (touch ? 3 : 4) : PIPE_W};
  }
  const CAR_DEPTH = 2;
  const CarPool = {
    gseq: 0, rseq: 0, list: null, off: false, queue: [], reqs: new Map(), onReq: null, stats: {wasm:0,js:0},
    spare: [], graph: null,
    trimExtra() {
      while (this.list?.length) {
        const last = this.list[this.list.length - 1];
        if (!last.fastOnly || last.n) break;
        this.list.pop().w.terminate();
      }
    },
    recycle(a) {
      if (!this.list || this.graph?.nA !== a.length || this.spare.length >= CAR_BLOCKS ||
          a.byteLength * (this.spare.length + 1) > 10 * 1024 * 1024) return;
      this.spare.push(a);
    },
    payload(G) {
      if (this.graph?.id === G.id) return this.graph;
      this.spare.length = 0;
      const data = {...G};
      if (G.nN <= 65536) for (const k of ['nodes', 'arcFrom', 'arcTo', 'csrTo']) data[k] = Uint16Array.from(G[k]);
      if (G.nA <= 65536) data.outArc = Uint16Array.from(G.outArc);
      if (G.comp && G.nN <= 65536) data.comp = Uint16Array.from(G.comp);
      return this.graph = data;
    },
    ready: function () {
      if (workerBlocked(this)) return false;
      const plan = workerPlan(), game = CM.game;
      const bulk = bulkTraffic(game);
      const metro = game?.model?.net?.N < 48 ? 0 : plan.metro;
      const expand = bulk && !(this.expandAfter > performance.now());
      const size = expand ? Math.max(plan.road, plan.fastTotal - plan.mode - metro) : plan.road;
      if (!bulk) this.trimExtra();
      if (this.list?.length && (this.list.length >= size || this.expandAfter > performance.now())) return true;
      let url;
      try {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) throw new Error('Worker 不可用');
        const kernel = CM.RoadKernel;
        const src = '"use strict";\nconst INF = 1e30;\n' + (kernel ? kernel.worker.toString() : 'function roadKernelWorker(){return null;}') + '\n' + [carTimes, carTree, carComp, carStamp, carRegister, carRow, carBack, carGroupRows, carOriginRow, carWork, carWorkerMain].map(function (f) { return f.toString(); }).join('\n') + '\ncarWorkerMain();\n';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        this.list ||= [];
        for (let i = this.list.length; i < size; i++) {
          const w = new Worker(url), slot = { w: w, n: 0, gid: 0, fastOnly: i >= plan.road };
          bindTrafficWorker(this, slot, w);
          this.list.push(slot);
        }
        return true;
      } catch (e) {
        // 部分扩容失败时保留可用池，一分钟后再尝试扩容。
        if (this.list?.length) { this.expandAfter = performance.now() + 60000; return true; }
        this.fail(e); return false;
      } finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      suspendWorkerPool(this, why);
      if (this.list) for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null; this.graph = null; this.spare.length = 0;
      for (const r of this.reqs.values()) r.failed = true;   // 未完成的块由主线程补算
      this.reqs.clear(); this.queue = [];
      if (typeof console !== 'undefined') console.warn('交通求解改为主线程计算：' + why);
      this.notify();
    },
    release: function () {
      if (!CM.game && delayedPools.length) CM.dispatchTraffic();
      if (!this.list) return true;
      if (this.reqs.size || this.queue.length || this.list.some(function (s) { return s.n > 0; })) return false;
      for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null; this.graph = null; this.spare.length = 0; return true;
    },
    notify: function () {
      resumeTraffic();
      if (!this.onReq || this.notifying) return;
      this.notifying = true;
      const self = this;
      // 创建工作线程失败时也会通知；在当前生成器让出后恢复，避免同步重入 gen.next()。
      Promise.resolve().then(function () {
        self.notifying = false;
        if (self.onReq) { try { self.onReq(); } catch (e) { if (typeof console !== 'undefined') console.error(e); } }
      });
    },
    // 提交一次分配：blocks 为 [{ origins, dem }]；alive() 为假时（求解已被放弃）尚未发出的块直接丢弃
    submit: function (G, time, blocks, alive) {
      const req = { id: ++this.rseq, G: G, time: Float32Array.from(time), res: new Array(blocks.length), widths: new Uint32Array(blocks.length), remaining: 0, failed: false, alive: alive };
      const pending = [];
      // 合并顺序不变。大图优先调度独立搜索树多的块，共享起点只计一次。
      blocks.forEach((b, i) => {
        if (!b.origins.length) { req.res[i] = null; return; }
        req.widths[i] = b.tDest.length;
        let trees = b.origins.length;
        if (b.share) for (const v of b.share) if (v) trees--;
        pending.push({req, b:i, trees, ...b});
      });
      if (G.nN >= 5000) pending.sort((a,b) => b.trees - a.trees || b.tDest.length - a.tDest.length || a.b - b.b);
      else pending.sort((a,b) => b.tDest.length - a.tDest.length || a.b - b.b);
      req.remaining = pending.length;
      this.queue.push(...pending);
      if (req.remaining) this.reqs.set(req.id, req);
      this.pump();
      return req;
    },
    pump: function () {
      if (!this.list) return;
      // 换到实时模式时，让尚未完成的临时线程自然结束，不再领取新块。
      const g = CM.game, bulk = bulkTraffic(g);
      const firstExtra = bulk ? -1 : this.list.findIndex(slot => slot.fastOnly);
      const n = firstExtra < 0 ? this.list.length : firstExtra;
      const slots = trafficSlots(n, true, this.queue.length);
      const full = bulk || !g;
      const tail = (full || slots >= 3) && this.queue[0]?.req.G.nN >= 5000 && this.queue.length <= 2 * slots;
      const limit = tail || (!full && CM.frameBudget && interacting()) ? 1 : CAR_DEPTH;
      for (let depth = 1; depth <= limit; depth++) for (let si = 0; si < slots; si++) {
        const s = this.list[si];
        if (s.n >= depth) continue;
        if (!this.queue.length || !canDispatch(this)) return;
        let t = null;
        while (this.queue.length) {
          const c = this.queue.shift();
          if (c.req.alive()) { t = c; break; }
          c.req.abandoned = true;
          if (--c.req.remaining <= 0) this.reqs.delete(c.req.id);
        }
        if (!t) return;
        try {
          if (s.gid !== t.req.G.id) {
            const msg = { type: 'graph', G: this.payload(t.req.G), kernel: CM.RoadKernel && CM.RoadKernel.module };
            try { s.w.postMessage(msg); } catch (e) { msg.kernel = null; s.w.postMessage(msg); }
            s.gid = t.req.G.id; s.timeReq = null;
          }
          s.n++;
          const time = s.timeReq === t.req.id ? undefined : t.req.time;
          const scratch = this.graph?.id === t.req.G.id ? this.spare.pop() : undefined;
          const transfer = t.packed ? [t.tStart.buffer, t.dem.buffer] : [t.tStart.buffer, t.tDest.buffer, t.dem.buffer, t.origins.buffer];
          if (!t.packed && t.share) transfer.push(t.share.buffer);
          if (scratch) transfer.push(scratch.buffer);
          s.w.postMessage({ type: 'block', req: t.req.id, b: t.b, gid: t.req.G.id, time, scratch, origins: t.origins, share: t.share, tStart: t.tStart, tDest: t.tDest, dem: t.dem, packed: t.packed }, transfer);
          s.timeReq = t.req.id;
        } catch (e) { this.fail('工作线程消息发送失败：' + (e && e.message || e)); return; }
      }
    },
    done: function (slot, m) {
      const req = this.reqs.get(m.req), width = req?.widths[m.b];
      // 请求重试时，迟到的重复块和不完整的结果都不能提前结束本轮或写入 NaN。
      if (!Number.isInteger(m.b) || width === undefined || req.res[m.b] !== undefined ||
          m.rowsT?.length !== width || m.rowsK?.length !== width || m.aux?.length !== req.G.nA) {
        this.fail('道路分配分块不匹配');
        return;
      }
      this.stats[m.kernel ? 'wasm' : 'js']++;
      slot.n = Math.max(0, slot.n - 1);
      req.res[m.b] = { rowsT: m.rowsT, rowsK: m.rowsK, aux: m.aux };
      const fin = --req.remaining <= 0;
      if (fin) this.reqs.delete(req.id);
      this.pump();
      if (fin) this.notify();
    },
  };
  // 工作线程完成后只唤醒当前游戏，加载和跳月仍使用各自的回调。
  function resumeTraffic() {
    const game = CM.game;
    if (game?.resumeTraffic) game.resumeTraffic();
  }
  CM.CarPool = CarPool;
  // 方式选择是大线网中最重的主线程任务。每次迭代仍按原起点、去返程与统计累加顺序
  // 完整执行，只把计算搬到独立线程；不拆分求和，不降低精度。需求和接驳表按版本缓存，
  // 变化的行程表与结果缓冲区往返转移并复用，避免每帧复制整份需求或保留旧城市。
  // 地铁最短路与客流回溯的固定分段数：只影响计算顺序，线程数不影响结果
  const SKIM_BLOCKS = 16;
  const OD_OUT = ['stExtra', 'mode', 'zMode', 'zGap', 'homeTrips', 'homeMetro', 'homeWorkMetro', 'zCarPotential', 'stMode', 'stFrom', 'stTo', 'stPurpose', 'carDem', 'hasCar', 'S', 'pT', 'pM', 'zTrips', 'zMetro', 'zAccess', 'zCW', 'zCT', 'desTot', 'desMetro',
    'zDest', 'zDestM', 'fIn', 'fInM', 'fOut', 'fOutM', 'fP', 'fPM', 'fAccess', 'DS', 'zBgR', 'zBgF', 'bgDS', 'bgS'];
  const OD_FIXED = ['outer','regions','rebalance','facBonus', 'sector', 'localKm', 'seniors', 'Z', 'hubEligible', 'odStart', 'odDest', 't0', 't1', 't2', 't3', 't4', 't5', 'jzN', 'hostZ', 'nx', 'ny', 'kmPerCell', 'destIndex', 'pkO', 'pkR', 'ckR'];
  const OD_MOVE = { gtS: 1, tmS: 1, kmS: 1 };
  const OD_INPUT = ['busPeriod', 'quality', 'activeCoverage', 'adopt', 'hour', 'year', 'walkRate', 'N', 'co', 'cr', 'facW', 'facWe', 'borderStart', 'borderO', 'borderR', 'odOk', 'skT', 'skK', 'zJ', 'cpk', 'park', 'vot', 'carAccess',
    'walkW', 'occ', 'theta', 'fareFlat', 'fareKm0', 'fareStep', 'fareInc', 'fareCap', 'fareTab', 'bgShare', 'bgSpeed', 'bgWait', 'bgFare', 'roadKeep', 'bgRoad', 'bgSlow', 'accOk', 'gtS', 'tmS', 'kmS', 'perMin', 'capSh', 'capLz', 'habit', 'habAsc', 'mAsc', 'service', 'habLite', 'hubAsc', 'hubFeed',
    'bgNB', 'bgG', 'bgA', 'bgF', 'bgKM', 'bgZs', 'bgZg', 'bgZt', 'jCross', 'fareTabs', 'fareKs', 'bgMax', 'stTheta', 'stGap'];
  // 地铁选站的三组权重只依赖当前时段的广义费用和接驳表。两条路径用相同运算和 Float32 舍入。
  function rankStationPairs(lo, ld, N, gtS, walkW, stTh, stGap, choices, chW, cb) {
    let cmin = INF;
    for (let a = 0; a < lo.length; a++) { const A = lo[a], row = A.s * N; for (let b = 0; b < ld.length; b++) { const Bq = ld[b]; if (A.s === Bq.s) continue; const g = gtS[row + Bq.s]; if (g >= INF) continue; const w = walkW * (A.w + Bq.w) + g; if (w < cmin) cmin = w; } }
    let c0 = -1, c1 = -1, c2 = -1, w0 = 0, w1 = 0, w2 = 0;
    if (cmin < INF) for (let a = 0; a < lo.length; a++) {
      const A = lo[a], row = A.s * N, pa = A.p != null ? A.p : 1;
      for (let b = 0; b < ld.length; b++) {
        const Bq = ld[b]; if (A.s === Bq.s) continue;
        const g = gtS[row + Bq.s]; if (g >= INF) continue;
        const dc = walkW * (A.w + Bq.w) + g - cmin; if (dc > stGap) continue;
        const w = pa * (Bq.p != null ? Bq.p : 1) * odMath.exp(-stTh * dc), code = (a << 3) | b;
        if (w > w0) { c2 = c1; w2 = w1; c1 = c0; w1 = w0; c0 = code; w0 = w; }
        else if (w > w1) { c2 = c1; w2 = w1; c1 = code; w1 = w; }
        else if (w > w2) { c2 = code; w2 = w; }
      }
    }
    const sw = w0 + w1 + w2;
    if (c0 >= 0 && sw > 0) { choices[cb] = c0; choices[cb + 1] = c1; choices[cb + 2] = c2; chW[cb] = w0 / sw; chW[cb + 1] = w1 / sw; chW[cb + 2] = w2 / sw; }
    else { choices[cb] = -1; choices[cb + 1] = -1; choices[cb + 2] = -1; }
  }
  function odWorkerMain() {
    let basis = null, id = 0, work = {}, choices, chW, tags, prefix;
    function finish(state, ranks) {
      const { K, m, out, transfer } = state;
      if (ranks) {
        K.rankStart = K.odStart[m.split];
        K.choices = ranks.codes;
        K.chW = ranks.weights;
        transfer.push(ranks.codes.buffer, ranks.weights.buffer);
      }
      for (let i = m.split || 0; i < K.Z; i++) odOrigin(K, i);
      for (const key in m.input) if (ArrayBuffer.isView(m.input[key])) transfer.push(m.input[key].buffer);
      work = {};
      postMessage({ req: m.req, out, input: m.input, ranks }, transfer);
    }
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'basis') { basis = m.data; id = m.id; return; }
      if (m.type === 'recycle') { work = m.data; return; }
      // 空闲线程只预计算尾段进出站选择，避免并行求和改变浮点数的累加顺序。
      if (m.type === 'rank') {
        if (!basis || id !== m.id) { postMessage({ req: m.req, stale: true }); return; }
        const { Z, odStart, odDest, acc } = basis, { gt, ranks, split } = m;
        const base = odStart[split], lists = acc.zl, cov = m.coverage || acc.zCov;
        for (let i = split; i < Z; i++) {
          if (!lists[i] || !(cov[i] > 0)) continue;
          for (let k = odStart[i]; k < odStart[i+1]; k++) {
            const j = odDest[k];
            if (!lists[j] || !(cov[j] > 0)) continue;
            const off = (k-base)*6;
            rankStationPairs(lists[i],lists[j],m.N,gt,m.walkW,m.theta,m.gap,ranks.codes,ranks.weights,off);
            rankStationPairs(lists[j],lists[i],m.N,gt,m.walkW,m.theta,m.gap,ranks.codes,ranks.weights,off+3);
          }
        }
        postMessage({ req: m.req, ranks, gt }, [ranks.codes.buffer, ranks.weights.buffer, gt.buffer]);
        return;
      }
      if (m.type === 'finishOd') {
        if (prefix?.m.req !== m.req) { postMessage({ req: m.req, stale: true }); return; }
        finish(prefix, m.ranks);
        prefix = null;
        return;
      }
      if (m.type !== 'solve') return;
      if (!basis || id !== m.id) { postMessage({ req: m.req, stale: true }); return; }
      const out = {}, transfer = [];
      for (const spec of m.output) {
        const key = spec[0];
        if (!spec[1]) { out[key] = null; continue; }
        let a = work[key];
        if (!a || a.constructor.name !== spec[1] || a.length !== spec[2]) a = new globalThis[spec[1]](spec[2]);
        a.fill(0);
        out[key] = a; transfer.push(a.buffer);
      }
      // 一次构造求解上下文。避免在每条出行记录里反复查找逐项追加的百余个字段。
      const K = { ...basis, ...m.input, ...out };
      // 进出站候选仅用于本次方式选择，不把每个小区对的中间值传回主线程。
      if (m.choiceSize) {
        if (choices?.length !== m.choiceSize) {
          choices = new Int8Array(m.choiceSize);
          chW = new Float32Array(m.choiceSize);
          tags = new Uint32Array(m.choiceSize / 3);
        }
        tags.fill(0); K.tags = tags;
        K.choices = choices; K.chW = chW;
      }
      K.cO = new Float64Array(6); K.cR = new Float64Array(6);
      const state = { K, m, out, transfer };
      if (m.split) {
        for (let i = 0; i < m.split; i++) odOrigin(K, i);
        prefix = state;
      } else finish(state, null);
    };
  }
  const OdPool = {
    list: null, off: false, seq: 0, keySeq: 0, queue: [],
    ready: function () {
      if (workerBlocked(this) || !workerPlan().mode) return false;
      if (this.list) return true;
      let url;
      try {
        const src = '"use strict";\nconst INF=1e30,HW=0,SH=2,LZ=4,NPK=6;\n' +
          'const odMath=Math;\n' + roadChoice.toString() + '\n' + railPreference.toString() + '\n' + recordEntry.toString() + '\n' + odOrigin.toString() + '\n' + rankStationPairs.toString() + '\n' + odWorkerMain.toString() + '\nodWorkerMain();\n';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        this.list = [];
        const count = workerPlan().mode;
        for (let i = 0; i < count; i++) {
          const w = new Worker(url), slot = { w: w, key: 0, req: null, buffers: {} };
          bindTrafficWorker(this, slot, w);
          this.list.push(slot);
        }
        return true;
      } catch (e) { this.fail(e); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      suspendWorkerPool(this, why);
      for (const s of this.list || []) {
        if (s.req) { s.req.failed = true; s.req.K = null; }
        try { s.w.terminate(); } catch (e) { /* 已结束 */ }
      }
      for (const r of this.queue) { r.failed = true; r.K = null; }
      this.list = null; this.queue = [];
      if (typeof console !== 'undefined') console.warn('方式选择改为主线程计算：' + why);
      CarPool.notify();
    },
    release: function () {
      if (!this.list) return true;
      if (this.queue.length || this.list.some(s => s.req)) return false;
      for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null; return true;
    },
    submit: function (model, K, od, fn, alive) {
      let version = model._odWorkerVersion;
      if (!version || version.od !== od || version.fn !== fn || version.acc !== K.acc) {
        version = model._odWorkerVersion = { id: ++this.keySeq, od: od, fn: fn, acc: K.acc };
      }
      const r = { id: ++this.seq, key: version.id, K: K, alive: alive, done: false, failed: false };
      this.queue.push(r); this.pump(); return r;
    },
    // 只有相同需求底表已经在空闲线程上时才拆分，不为辅助任务传输整张城市数据。
    rankTail(r, lead, n) {
      const K = r.K;
      if (n < 2 || this.queue.length || interacting() || K.N < 48 || K.N > 640 ||
          !(K.service > 0) || !K.accOk || !K.choiceSize || K.odStart[K.Z] < 16000) return 0;
      const helper = this.list.find((s,i) => i < n && !s.req && s.key === r.key);
      if (!helper) return 0;
      // 按 OD 数而非小区数切段。每对 2 × 3 个编码和权重；同一时段只借一个空闲线程。
      const total = K.odStart[K.Z], mobile = CM.frameBudget?.touch || globalThis.navigator?.maxTouchPoints > 0;
      const limit = mobile ? 32768 : 131072;
      const begin = total - Math.min(limit, Math.floor(total * .65));
      let split = K.Z;
      while (split > 1 && K.odStart[split-1] >= begin) split--;
      const count = total - K.odStart[split];
      if (count < 9000) return 0;
      // 稀疏网络可步行进站的组合很少，保留单线程缓存路径。
      const cov = K.activeCoverage || K.acc.zCov, lists = K.acc.zl;
      let pairs = 0;
      for (let i = split; i < K.Z; i++) if (cov[i] > 0)
        pairs += (lists[i]?.length || 0) * (K.odStart[i+1] - K.odStart[i]);
      if (pairs < Math.max(count * .8, 32000)) return 0;
      const len = count * 6;
      const ranks = lead.ranks?.codes.length >= len ? lead.ranks :
        { codes: new Int8Array(len), weights: new Float32Array(len) };
      const gt = helper.rankCost?.length === K.gtS.length ? helper.rankCost : new Float32Array(K.gtS.length);
      gt.set(K.gtS);
      lead.ranks = null; helper.rankCost = null;
      helper.req = r; r.lead = lead;
      helper.w.postMessage({type:'rank', id:r.key, req:r.id, N:K.N, walkW:K.walkW, theta:K.stTheta || .2,
        gap:K.stGap || 12, split, gt, coverage:K.activeCoverage, ranks}, [ranks.codes.buffer, ranks.weights.buffer, gt.buffer]);
      return split;
    },
    pump: function () {
      // 及时释放已取消、换图或过时的请求，不让排队的闭包长期持有旧模型。
      this.queue = this.queue.filter(r => { if (r.alive()) return true; r.failed = true; r.done = true; r.K = null; return false; });
      for (let i=0, n=poolSlots(this.list); i<n && this.queue.length; i++) {
        const s = this.list[i];
        if (s.req) continue;
        if (!canDispatch(this)) return;
        const r = this.queue.shift(), K = r.K;
        s.req = r;
        try {
          if (s.key !== r.key) {
            const data = {}, transfer = [];
            for (const key of OD_FIXED) {
              const v = K[key]; data[key] = ArrayBuffer.isView(v) ? v.slice() : v;
              if (ArrayBuffer.isView(data[key])) transfer.push(data[key].buffer);
            }
            data.acc = K.acc ? { zCov: K.acc.zCov, zl: K.acc.zl, feeders: K.acc.feeders, egress: K.acc.egress } : null;
            s.w.postMessage({ type: 'basis', id: r.key, data: data }, transfer); s.key = r.key;
          }
          const input = {}, transfer = [];
          for (const key of OD_INPUT) {
            const v = K[key];
            if (ArrayBuffer.isView(v) && OD_MOVE[key]) { input[key] = v; transfer.push(v.buffer); }
            else if (ArrayBuffer.isView(v)) {
              let a = s.buffers[key];
              if (!a || a.constructor !== v.constructor || a.length !== v.length) a = new v.constructor(v.length);
              a.set(v); input[key] = a; transfer.push(a.buffer);
            } else input[key] = v;
          }
          s.buffers = {};
          const output = OD_OUT.map(key => [key, K[key] ? K[key].constructor.name : null, K[key] ? K[key].length : 0]);
          const split = this.rankTail(r, s, n);
          s.w.postMessage({ type: 'solve', id: r.key, req: r.id, input: input, output: output, choiceSize: K.choiceSize, split }, transfer);
        } catch (e) { this.fail(String(e && e.message || e)); return; }
      }
    },
    done: function (s, m) {
      const r = s.req;
      if (!r || r.id !== m.req) { this.fail('方式选择请求不匹配'); return; }
      try {
        if (r.lead) {
          const lead = r.lead, ranks = m.ranks;
          if (lead === s || lead.req !== r || !ranks || !m.gt) { this.fail('选站分段失效'); return; }
          lead.w.postMessage({ type:'finishOd', req:r.id, ranks }, [ranks.codes.buffer, ranks.weights.buffer]);
          r.lead = null; s.req = null; s.rankCost = m.gt;
          this.pump(); return;
        }
        if (m.ranks) s.ranks = m.ranks;
        if (m.stale) { r.failed = true; r.done = true; r.K = null; s.req = null; }
        else {
          // 已取消的草案返回时，同一缓冲区可能已由新一轮求解接管。
          if (!r.alive()) r.failed = true;
          else {
            // 先核对所有缓冲区，防止复制一半后又在主线程对非零数组补算。
            for (const key of OD_OUT) {
              const expected = r.K[key], actual = m.out[key];
              if (!!expected !== !!actual || (actual && (!ArrayBuffer.isView(actual) || expected.length !== actual.length || expected.constructor.name !== actual.constructor.name)))
                throw new Error('方式选择结果不完整');
            }
            const K = r.K, sk = K.skimStore;
            if (sk) for (const key of ['gtS','tmS','kmS']) {
              if (!ArrayBuffer.isView(m.input[key]) || m.input[key].length !== K.N * K.N || m.input[key].constructor.name !== 'Float32Array')
                throw new Error('方式选择路径表不完整');
            }
            // 移回工作区的所有权。统计合并留给求解器，多个线程同时回包时不挤占同一帧。
            for (const key of ['carDem','DS']) if (m.out[key]) {
              const prev = K[key]; K[key] = m.out[key]; m.out[key] = prev;
            }
            K.iterBuffer.carDem = K.carDem;
            if (sk) { sk.D = K.DS; sk.gt = m.input.gtS; sk.tm = m.input.tmS; sk.km = m.input.kmS; }
          }
          delete m.input.gtS; delete m.input.tmS; delete m.input.kmS;
          s.buffers = m.input;
          // 不让已取消的迭代占住线程槽位。并行载入或快进时保留立即归还数组的路径。
          const defer = !r.failed && interacting();
          if (defer) r.batch = {slot:s, out:m.out};
          else if (!r.failed) copyModeTotals(r.K, m.out);
          r.done = true; r.K = null; s.req = null;
          if (!defer) recycleModeTotals(s, m.out);
        }
        this.pump(); CarPool.notify();
      } catch (e) { this.fail(String(e && e.message || e)); }
    },
  };
  CM.OdPool = OdPool;
  // 地铁最短路（广义成本）也放到工作线程（v2.3 高密度线网）：每次迭代要为每座车站算一棵最短路树，
  // 六百多座车站时主线程上要算一两秒、按帧切片后改线等待很久。各线程分摊一段起点，算完把这些起点的行转移回来、
  // 拷入同一套数组；算法与主线程完全相同（同一个 metroTree），结果逐位一致。工作线程不可用时照旧在主线程计算
  function skimWorkerMain() {
    let net = null, id = 0, heap = null, work = null, cachedReq = 0, cost, tAct;
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'net') { net = m.net; id = m.id; heap = new Heap(1024); work = { dist: new Float64Array(net.nNodes), dtm: new Float32Array(net.nNodes), dkm: new Float32Array(net.nNodes), tw: loadTemp(net.nNodes, net.nE) }; return; }
      if (!net || id !== m.id) { postMessage({ req: m.req, part: m.part, stale: true }); return; }
      const N = net.N, nn = net.nNodes, n = m.s1 - m.s0;
      if (m.cost) { cost = m.cost; tAct = m.tAct; cachedReq = m.req; }
      if (cachedReq !== m.req) { postMessage({ req: m.req, part: m.part, stale: true }); return; }
      if (m.type === 'load') {
        // 客流按快慢分摊：只用本段的路径表，结果与路径表一起交还（路径表留给同一输入的下一轮）
        const out = { load: new Float32Array(net.nE), stIn: new Float32Array(N), stOut: new Float32Array(N) };
        metroLoadBlock(N, nn, net, cost, m.D, m.s0, m.dq, m.order, m.nOrd, m.s0, m.s0, m.s1, out, work.tw, m.th, m.gap);
        postMessage({ req: m.req, part: m.part, s0: m.s0, s1: m.s1, load: out.load, stIn: out.stIn, stOut: out.stOut, dq: m.dq, order: m.order, nOrd: m.nOrd }, [out.load.buffer, out.stIn.buffer, out.stOut.buffer, m.dq.buffer, m.order.buffer, m.nOrd.buffer]);
        return;
      }
      if (m.type !== 'skim') return;
      // 上一轮的路径表还回来继续用：每轮不再重新申请上百 MB 内存
      // dq 已钳至 0..65535，order 只保存节点号，与边数无关，位宽和主线程相同。
      const old = m.reuse, fit = old && old.dq && old.dq.length === n * nn, Order = nn <= 65536 ? Uint16Array : Int32Array;
      const store = { gt: new Float32Array(n * N), tm: new Float32Array(n * N), km: new Float32Array(n * N), dq: fit ? old.dq : new Uint16Array(n * nn), order: fit ? old.order : new Order(n * nn), nOrd: fit ? old.nOrd : new Int32Array(n) };
      for (let s = m.s0; s < m.s1; s++) metroTree(net, cost, tAct, s, work, store, heap, m.tpen, m.s0);
      postMessage({ req: m.req, part: m.part, s0: m.s0, s1: m.s1, store: store }, [store.gt.buffer, store.tm.buffer, store.km.buffer, store.dq.buffer, store.order.buffer, store.nOrd.buffer]);
    };
  }
  const SkimPool = {
    list: null, off: false, seq: 0, netSeq: 0, queue: [], keys: new WeakMap(),
    size: function () { return workerPlan().metro; },
    ready: function () {
      if (workerBlocked(this) || !this.size()) return false;
      if (this.list) return true;
      let url;
      try {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || !URL.createObjectURL) throw new Error('Worker 不可用');
        const H = U.Heap, hp = H.prototype;
        const src = '"use strict";\nconst INF=' + INF + ';\n' + H.toString() + '\nHeap.prototype.clear=' + hp.clear.toString() + ';\nHeap.prototype.push=' + hp.push.toString() + ';\nHeap.prototype.pop=' + hp.pop.toString() + ';\n' +
          metroTree.toString() + '\n' + metroLoadBlock.toString() + '\n' + loadTemp.toString() + '\n' + skimWorkerMain.toString() + '\nskimWorkerMain();\n';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        this.list = [];
        for (let i = 0; i < this.size(); i++) {
          const w = new Worker(url), slot = { w: w, netId: 0, job: null };
          bindTrafficWorker(this, slot, w);
          this.list.push(slot);
        }
        return true;
      } catch (e) { this.fail(e); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      suspendWorkerPool(this, why);
      for (const s of this.list || []) { if (s.job) s.job.req.failed = true; try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      for (const j of this.queue) j.req.failed = true;
      this.list = null; this.queue = [];
      if (typeof console !== 'undefined') console.warn('地铁最短路改为主线程计算：' + why);
      CarPool.notify();
    },
    release: function () {
      if (!this.list) return true;
      if (this.queue.length || this.list.some(s => s.job)) return false;
      for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null; return true;
    },
    // 提交一次全网最短路：起点固定分成 SKIM_BLOCKS 段（与线程数无关，结果逐位一致）；req.done 后 req.parts 为各段结果。
    // reuse：上一轮这份存储的各段缓冲区，交给线程继续用
    submit: function (net, cost, tAct, tpen, reuse) {
      let nid = this.keys.get(net); if (!nid) { nid = ++this.netSeq; this.keys.set(net, nid); }
      const N = net.N, k = Math.min(N, SKIM_BLOCKS), req = { id: ++this.seq, net: net, nid: nid, parts: [], left: 0, done: false, failed: false };
      for (let i = 0; i < k; i++) {
        const s0 = Math.floor(N * i / k), s1 = Math.floor(N * (i + 1) / k); if (s1 <= s0) continue;
        const old = reuse && reuse[req.parts.length];
        req.left++; this.queue.push({ type: 'skim', req: req, part: req.parts.length, s0: s0, s1: s1, cost: cost, tAct: tAct, tpen: tpen, reuse: old && old.s0 === s0 && old.s1 === s1 ? old.store : null });
        req.parts.push(null);
      }
      if (!req.left) req.done = true;
      this.pump(); return req;
    },
    // 提交客流分摊：路径表与本轮边费用交给线程，算完连同各段的区间客流一起交还
    submitLoad: function (net, parts, D, N, cost, th, gap) {
      let nid = this.keys.get(net); if (!nid) { nid = ++this.netSeq; this.keys.set(net, nid); }
      const req = { id: ++this.seq, net: net, nid: nid, parts: [], left: 0, done: false, failed: false };
      const snapshot = cost.slice();
      parts.forEach(function (p, i) {
        req.left++; req.parts.push(null);
        this.queue.push({ type: 'load', req: req, part: i, s0: p.s0, s1: p.s1, D: D.slice(p.s0 * N, p.s1 * N), dq: p.store.dq, order: p.store.order, nOrd: p.store.nOrd, cost: snapshot, th: th, gap: gap });
      }, this);
      if (!req.left) req.done = true;
      this.pump(); return req;
    },
    pump: function () {
      for (let i=0, n=poolSlots(this.list); i<n && this.queue.length; i++) {
        const s = this.list[i];
        if (s.job) continue;
        if (!canDispatch(this)) return;
        const j = this.queue.shift(); s.job = j;
        try {
          if (s.netId !== j.req.nid) {
            const n = j.req.net;
            s.w.postMessage({ type: 'net', id: j.req.nid, net: { N: n.N, nNodes: n.nNodes, nE: n.nE, outStart: n.outStart, outEdge: n.outEdge, inStart: n.inStart, inEdge: n.inEdge, eTo: n.eTo, eKm: n.eKm, eFrom: n.eFrom, exits: n.exits } });
            s.netId = j.req.nid;
          }
          // 固定分段按需派发；同一线程连续处理同一请求时复用已经收到的边费用。
          const prepare = s.prepared !== j.req.id;
          if (j.type === 'load') { s.w.postMessage({ type: 'load', id: j.req.nid, req: j.req.id, part: j.part, s0: j.s0, s1: j.s1, D: j.D, dq: j.dq, order: j.order, nOrd: j.nOrd, cost: prepare ? j.cost : null, th: j.th, gap: j.gap }, [j.D.buffer, j.dq.buffer, j.order.buffer, j.nOrd.buffer]); j.D = j.dq = j.order = j.nOrd = j.cost = null; }
          else {
            const u = j.reuse, tr = u && u.dq ? [u.dq.buffer, u.order.buffer, u.nOrd.buffer] : [];
            s.w.postMessage({ type: 'skim', id: j.req.nid, req: j.req.id, part: j.part, s0: j.s0, s1: j.s1, cost: prepare ? j.cost : null, tAct: prepare ? j.tAct : null, tpen: j.tpen, reuse: u }, tr); j.reuse = null;
          }
          s.prepared = j.req.id;
        } catch (e) { this.fail(String(e && e.message || e)); return; }
      }
    },
    done: function (s, m) {
      const j = s.job; s.job = null;
      if (!j || j.req.id !== m.req) { if (j) j.req.failed = true; this.fail('地铁最短路请求不匹配'); return; }
      if (m.stale) j.req.failed = true;
      else { j.req.parts[m.part] = m; if (--j.req.left <= 0) j.req.done = true; }
      this.pump();
      if (j.req.done || j.req.failed) CarPool.notify();
    },
  };
  CM.SkimPool = SkimPool;
  // 单个起点的方式选择与统计：对起点 i 的每条需求记录，先算去程（i → j）再算返程（j → i）。
  // 汽车广义成本、最优接驳车站对（同一迭代内缓存胜出的组合）、Logit 地铁选择、新增购物 / 休闲出行（有上限），
  // 并按顺序累加全网统计（S、分目的 pT / pM）、小区与设施的吸引统计、期望线与汽车需求。
  // 需要的数组一次性读入局部变量；运算与累加顺序固定，结果与逐次调用完全相同
  // 只保存进站方式、目的与两端 8×8 分区，不按每座车站分配两张全城小区表。
  // 供逐对客流、后台求解和导航共用。高频循环复用同一对象，不为每次出行分配数组。
  // 普通路面公交。每个时段只计算一次供给，按外围程度在两种半班距间插值。
  function busPeriod(p, dt, year) {
    const peak = p === 0 || p === 2, night = p === 3, weekend = dt === 'we';
    const city = night ? 11 : peak ? (weekend ? 5 : 4) : 6;
    const edge = night ? 17 : peak ? (weekend ? 8 : 6.5) : 10;
    const era = Math.max(0, Math.min(1, (2000 - year) / 65));
    return { wait: city + era, gap: edge - city, pace: (peak ? 3.32 : night ? 2.98 : 3.15) + era * .3,
      reliability: peak && !weekend ? .22 : .10 };
  }
  const odMath = Math;
  function roadChoice(K, ct, ck, ho, hd, local, student, commute, bags, seniors, R) {
    const modern = K.modern ?? odMath.max(0, odMath.min(1, (K.year - 1900) / 95));
    const { cpk, park, vot, carAccess, theta, bgSpeed, bgWait, bgFare, bgG, bgA, bgF, bgKM, bgZs, bgZg, bgZt } = K;
    const bgShare = K.bgShare || 0, bgRoad = K.bgRoad ?? -1, bgSlow = K.bgSlow || 1, bgNB = K.bgNB || 0, bgMax = K.bgMax || 0;
    const walkT = ck * K.walkRate, bikeT = 2 + 4.3 * ck, driveT = ct + carAccess;
    // 直接插值 E[换乘次数] = P(一换) + 2P(两换)。不抽样、不增加公交寻路或 OD 矩阵。
    const period = K.busPeriod, outer = K.outer;
    const a = outer ? outer[ho] : 0, b = outer ? outer[hd] : 0, edge = .5 * (a + b);
    const cross = K.regions && K.regions[ho] !== K.regions[hd];
    const changes = local ? 0 : ck < 2 ? .025 * ck : ck < 5 ? .05 + .05 * (ck - 2)
      : ck < 8 ? .2 + .1 * (ck - 5) : ck < 12.5 ? .5 + (ck - 8) * (.35 / 4.5)
      : ck < 20 ? .85 + (ck - 12.5) * (.35 / 7.5) : odMath.min(1.35, 1.2 + .015 * (ck - 20));
    const cityBus = bgRoad >= 0 && bgShare > 0;
    // 地图自带的路面公交参数已含部分接驳时间，直达服务越密，额外换乘越少。
    const frequent = cityBus ? odMath.min(.35, bgShare) : 0;
    const transfers = changes * ((cross ? 1.08 : .94) + .06 * edge - .72 * frequent);
    // 配有路面公交的城市沿用本地年代、接管与专用道替代效果，候车只计一次。
    const wait0 = cityBus ? .55 * bgWait + .45 * period.wait : period.wait;
    const gap = period.gap * (1 - frequent);
    const wait = wait0 + a * gap + transfers * (wait0 + .65 * edge * gap);
    const walk = (4.4 + 4.6 * edge) * (1 - .6 * frequent), transferWalk = transfers * (2.8 + .8 * edge);
    // 普通街道含沿途停站。快速路节约的时间只部分传递给公交，堵车时沿用实际路况，不叠加两遍延误。
    const speedFactor = cityBus ? bgSlow : 1.2;
    const street = ck * (period.pace - 1.03 * edge - .75 * frequent) * (speedFactor / 1.2);
    const traffic = ct * speedFactor;
    const ride = traffic + .88 * odMath.max(0, street - traffic);
    const busT = ride + walk + wait + transferWalk;
    const driveG = driveT + (ck * cpk + park) / vot * 60;
    // 准点性和多次候车只影响偏好，导航和通勤统计仍用实际分钟。
    // 同一对小区有直达和换乘多种走法。常客会选近站与熟悉的班次，边际影响随额外时间递减。
    const direct = traffic + (cityBus ? bgWait : 7);
    const base = direct + (cityBus ? bgFare / vot * 60 : 3);
    const burden = busT - direct + wait * (.12 + commute * period.reliability) + .8 * transfers;
    const extra = burden * (.96 - 1.08 * frequent);
    const busG = base + (extra <= 10 ? extra : 10 + 6 * (extra - 10) / (extra - 4));
    // 有条件改开车的通勤者只占一部分，不能让所有乘客都因郊区低频转为驾车。
    const switchCost = base + odMath.min(8, burden * (.16 + .19 * modern) * (1 - .4 * student - .25 * seniors));
    // 先在非地铁方式内竞争，再与实际铁路/渡轮、地铁的广义时间比较。
    // 车拥有率、公交供给随年代和地图变化，短距离骑行/步行不占用汽车车道。
    const driveBase = (.17 + .83 * modern) * (1 - .66 * student - .23 * seniors + .16 * bags);
    const busBase = (.32 + .62 * (1 - modern) + (bgRoad >= 0 ? 1.9 * bgShare : 0)) * (1 + .66 * student + .4 * seniors);
    const wDrive = driveBase * odMath.exp(-.044 * odMath.max(-45, odMath.min(45, driveG - switchCost)));
    const wBus = busBase * odMath.min(1, ck * .65);
    const fastest = odMath.min(busG,driveG,32);
    const wWalk = ck < 3 ? (3 - ck) * (1 - .75 * bags) * odMath.exp(-.095 * (walkT - fastest)) : 0;
    const wBike = ck < 8 && K.year >= 1880 ? (.75 + .3 * commute + .45 * student) * (1 - .55 * bags - .35 * seniors) *
      odMath.min(1, ck) * (1 - ck / 8) * odMath.exp(-.085 * (bikeT - odMath.min(fastest,28))) : 0;
    const norm = 1 / (wWalk + wBike + wBus + wDrive);
    const mixedG = norm * (wWalk * walkT * 1.14 + wBike * (bikeT + 2) + wBus * busG + wDrive * driveG);
    const mixedT = norm * (wWalk * walkT + wBike * bikeT + wBus * busT + wDrive * driveT);
    const altT = bgRoad < 0 && bgShare > 0 ? ck / bgSpeed * 60 + bgWait : 0;
    const alt = altT && !local ? odMath.min(.9, bgShare * odMath.min(1, ck / 2)) : 0;
    let gtCar = (1 - alt) * mixedG + alt * (altT + bgFare / vot * 60);
    let roadF = (1 - alt) * norm * (wDrive + wBus * (bgRoad >= 0 ? bgRoad : .09));
    // 背景交通线路（v2.9）：两端各取最近的 3 个车站，选广义时间最短的一对；与开车按 Logit 分担，最多 bgMax
    let sB = 0, tBgL = 0, bgPair = -1, bgFf = 0, bgKm = 0;
    if (bgNB > 0 && !local) {
      const bo = ho * 3, bd2 = hd * 3;
      let best = INF;
      for (let a = 0; a < 3; a++) {
        const sa = bgZs[bo + a]; if (sa < 0) break;
        for (let b = 0; b < 3; b++) {
          const sb = bgZs[bd2 + b]; if (sb < 0) break;
          if (sa === sb) continue;
          const v = bgG[sa * bgNB + sb]; if (v >= INF) continue;
          const w = v + bgZg[bo + a] + bgZg[bd2 + b];
          if (w < best) { best = w; bgPair = sa * bgNB + sb; tBgL = bgA[bgPair] + bgZt[bo + a] + bgZt[bd2 + b]; }
        }
      }
      if (bgPair >= 0) {
        sB = bgMax / (1 + odMath.exp(theta * (best - gtCar)));
        if (sB > 0.002) { gtCar = (1 - sB) * gtCar + sB * best; roadF *= 1 - sB; bgFf = bgF[bgPair]; bgKm = bgKM[bgPair]; }
        else { sB = 0; bgPair = -1; }
      }
    }
    // 仅导航需要分项时间。全城求解复用的小对象只保留统计和后续选站所需的字段。
    if (R !== K.roadMix) {
      R.busWalk = walk; R.busRide = ride; R.busWait = wait; R.busXfer = transferWalk; R.busTransfers = transfers;
      R.walkT = walkT; R.bikeT = bikeT; R.busT = busT; R.driveT = driveT;
    }
    R.gtCar = gtCar; R.roadF = roadF;
    R.alt = alt; R.altT = altT; R.mixedT = mixedT; R.norm = norm;
    R.wWalk = wWalk; R.wBike = wBike; R.wBus = wBus; R.wDrive = wDrive;
    R.sB = sB; R.tBgL = tBgL; R.bgPair = bgPair; R.bgFf = bgFf; R.bgKm = bgKm;
    return R;
  }
  // 只调出行选择，实际分钟、票价和列车运力不变。绕行、低频、拥挤都会削弱改善幅度。
  function railPreference(km, minutes, walk, fareCost, friction, service, student, commute, senior, outer, site, blend) {
    if(km<=1.4 || !(service>0) || !(blend>0))return 0;
    const distance=km>=5.4?1:(km-1.4)*.25;
    const time=20+km*4.6-minutes, useful=time<=0?0:time>=18?1:time/18;
    const direct=friction<=3?1:friction>=14?0:(14-friction)/11;
    // 学生对高票价敏感，老年人更在意步行与换乘，通勤者偏好高频、少换乘。
    const hardship=.12*walk+1-direct;
    const base=1.70+1.18*outer+site+(walk>=12 ? .48:walk*.04)+
      direct*(.48+.64*commute)+student*(1.02-(fareCost>44.444?2.4:fareCost*.054))-
      senior*(hardship>3.2 ? 3.2 : hardship);
    return blend*distance*service*(.63+.37*useful)*(.67+.33*direct)*(base>6?6:base);
  }
  function recordEntry(K, a, b, walk, feed, o, d, comp, regular, hub, shop, leisure) {
    const riders = (comp[0] + comp[1] + comp[2] + comp[3] + comp[4]) * regular + comp[5] * hub + shop + leisure;
    if (!(riders > 0)) return;
    K.DS[a * K.N + b] += riders;
    const j = a * 4;
    if (walk) K.stMode[j] += riders;
    else {
      K.stMode[j + 1] += riders * feed.bike;
      K.stMode[j + 2] += riders * feed.bus;
      K.stMode[j + 3] += riders * feed.car;
    }
    K.stFrom[a * 64 + K.sector[o]] += riders;
    K.stTo[a * 64 + K.sector[d]] += riders;
    const k = a * 6, t = K.stPurpose;
    for (let p = 0; p < 5; p++) t[k + p] += comp[p] * regular;
    t[k + 5] += comp[5] * hub; t[k + 2] += shop; t[k + 4] += leisure;
  }
  function odOrigin(K, i) {
    const Z = K.Z, N = K.N;
    const odStart = K.odStart, odDest = K.odDest, t0 = K.t0, t1 = K.t1, t2 = K.t2, t3 = K.t3, t4 = K.t4, t5 = K.t5;
    const co = K.co, cr = K.cr, cO = K.cO, cR = K.cR, facW = K.facW, facWe = K.facWe, odOk = K.odOk;
    const hostZ = K.hostZ, nx = K.nx, ny = K.ny, skT = K.skT, skK = K.skK, kmPerCell = K.kmPerCell;
    const walkW = K.walkW, occ = K.occ, theta = K.theta, fareFlat = K.fareFlat;
    const fareKm0 = K.fareKm0, fareStep = K.fareStep, fareInc = K.fareInc, fareCap = K.fareCap, fareTab = K.fareTab, fareTabN = fareTab.length - 1;
    const roadKeep = K.roadKeep || 0;
    const acc = K.acc, accOk = K.accOk, zCov = K.activeCoverage || acc?.zCov, zl = acc ? acc.zl : null, choices = K.choices, chW = K.chW;
    // 选站分摊（v3.7）：每个有向小区对最多保留 3 对进出站及各自的比例（同一迭代内缓存）；stTheta 方便程度灵敏度，stGap 比最优多出的上限（分钟）
    const stTh = K.stTheta || 0.2, stGap = K.stGap || 12;
    const chA = K.chA ||= new Int32Array(3), chB = K.chB ||= new Int32Array(3), chP = K.chP ||= new Float64Array(3);
    // 小区对下标（v2.9，见 skimLayoutGen）：pkO / pkR 为第 k 条需求去程、返程在行程表与汽车需求里的位置；ckR 为返程在接驳组合缓存里的位置（去程就是 k）
    const pkO = K.pkO, pkR = K.pkR, ckR = K.ckR;
    const gtS = K.gtS, tmS = K.tmS, kmS = K.kmS, perMin = K.perMin, capSh = K.capSh, capLz = K.capLz;
    const carDem = K.carDem, hasCar = K.hasCar, S = K.S, pT = K.pT, pM = K.pM;
    const habit = K.habit, habAsc = K.habAsc || 0, habLite = K.habLite || 0, mAsc = K.mAsc || 0;
    const quality=K.quality, outer=K.outer[i], blend=K.rebalance;
    K.modern??=odMath.max(0,odMath.min(1,(K.year-1900)/95));
    const lessFive=K.lessFive??=odMath.exp(-5*theta), hubOdds=K.hubOdds??=odMath.exp(-(K.hubAsc||0)*theta);
    const hubAsc = K.hubAsc || 0;   // 枢纽接驳（v2.9）：往返火车站、机场的旅客乘地铁的额外倾向（分钟，见 CFG.choice.hubAsc）
    const HF = K.hubFeed, adopt = K.adopt, roadMix = K.roadMix ||= {}, seniors = K.seniors?.[i] || 0;
    const zBgR = K.zBgR, zBgF = K.zBgF, bgDS = K.bgDS, bgS = K.bgS;
    const zCW = K.zCW, zCT = K.zCT, zTrips = K.zTrips, zMetro = K.zMetro, zAccess = K.zAccess, zJ = K.zJ, destIndex = K.destIndex, desTot = K.desTot, desMetro = K.desMetro;
    const zDest = K.zDest, zDestM = K.zDestM, fIn = K.fIn, fInM = K.fInM, fOut = K.fOut, fOutM = K.fOutM, fP = K.fP, fPM = K.fPM;
    const {hour,homeTrips,homeMetro,homeWorkMetro} = K;
    const end = odStart[i+1];
    for (let k = odStart[i]; k < end; k++) {
      const j = odDest[k];
      if (j >= Z && !odOk) continue;
      const fw = j >= Z && facW ? facWe[j - Z] : 1;
      let F1 = 0, F2 = 0, v;
      v = t0[k]; if (v) { const a = v * (hour ? hour.o[j*5+0] : co[0]), b = v * (hour ? hour.r[j*5+0] : cr[0]); cO[0] = a; cR[0] = b; F1 += a; F2 += b; } else { cO[0] = 0; cR[0] = 0; }
      v = t1[k]; if (v) { const a = v * (hour ? hour.o[j*5+1] : co[1]) * fw, b = v * (hour ? hour.r[j*5+1] : cr[1]) * fw; cO[1] = a; cR[1] = b; F1 += a; F2 += b; } else { cO[1] = 0; cR[1] = 0; }
      v = t2[k]; if (v) { const a = v * (hour ? hour.o[j*5+2] : co[2]) * fw, b = v * (hour ? hour.r[j*5+2] : cr[2]) * fw; cO[2] = a; cR[2] = b; F1 += a; F2 += b; } else { cO[2] = 0; cR[2] = 0; }
      v = t3[k]; if (v) { const a = v * (hour ? hour.o[j*5+3] : co[3]) * fw, b = v * (hour ? hour.r[j*5+3] : cr[3]) * fw; cO[3] = a; cR[3] = b; F1 += a; F2 += b; } else { cO[3] = 0; cR[3] = 0; }
      v = t4[k]; if (v) { const a = v * (hour ? hour.o[j*5+4] : co[4]) * fw, b = v * (hour ? hour.r[j*5+4] : cr[4]) * fw; cO[4] = a; cR[4] = b; F1 += a; F2 += b; } else { cO[4] = 0; cR[4] = 0; }
      v = t5[k]; if (v) { const cross = j >= K.borderStart, coach = hour?.coach?.[j], a = v * (cross ? K.borderO : coach ? hour.coachO : co[5]) * fw, b = v * (cross ? K.borderR : coach ? hour.coachR : cr[5]) * fw; cO[5] = a; cR[5] = b; F1 += a; F2 += b; } else { cO[5] = 0; cR[5] = 0; }
      const home=hostZ[i], target=hostZ[j], site=j>=Z ? K.facBonus[j-Z] : 0;
      const edge=K.outer[target]*.5, peripheral=outer>edge?outer:edge;
      // 同一出行对的习惯和跨区费率与方向无关，去返程各自的拥堵、时刻和换乘仍独立计算。
      const hb=habit ? (habit[home]+habit[target])*.5 : 0;
      const jq=K.jzN && K.fareKs ? (K.jzN[home]===K.jzN[target] ? K.jzN[home] : 2) : -1;
      let directKm=-1;
      for (let dir = 0; dir < 2; dir++) {
        const isOut = dir === 0, o = isOut ? i : j, d = isOut ? j : i, F0 = isOut ? F1 : F2, comp = isOut ? cO : cR;
        if (F0 <= 0) continue;
        const ho = isOut ? home : target, hd = isOut ? target : home, pi = isOut ? pkO[k] : pkR[k];
        let ct = odMath.abs(skT[pi]), ck = odMath.abs(skK[pi]);
        // 同一对地点往返共用几何距离。没有道路时间的本区出行直接使用本区尺度。
        const missing=!(ct>0)||ct>=INF, sameZone=ho===hd && !comp[5];
        if(o!==d && directKm<0 && (sameZone||missing)){
          const dx=nx[j]-nx[i],dy=ny[j]-ny[i];
          directKm=odMath.sqrt(dx*dx+dy*dy)*kmPerCell;
        }
        const local=o===d || (sameZone && directKm<.6);
        if(local){ck=K.localKm?.[i] || .58;ct=ck*3.75+1;}
        else if(missing){ck=directKm*1.3;ct=ck/16*60+3;}
        const student=comp[1]/F0, commute=comp[0]/F0;
        roadChoice(K,ct,ck,ho,hd,local,student,commute,comp[5]/F0,seniors,roadMix);
        const { sB, tBgL, bgPair, bgFf, bgKm, alt, altT, mixedT, norm, wWalk, wBike, wBus, wDrive } = roadMix;
        let gtCar = roadMix.gtCar, roadF = roadMix.roadF;
        if (jq === 2) gtCar += K.jCross;
        // 地铁出行习惯（v2.3）：两端车站周边的成熟度（0–1）；偏好只加在地铁与开车的比较上，并有一部分非地铁出行不再上路
        if (hb > 0) roadF *= 1 - habLite * hb;
        let mTime = 0, fare = 0, nCh = 0, q = 0, pMc = 0, qH = 0, fM = 0, fTime = 0, fFare = 0, rM = 0, rTime = 0, rFare = 0, rSh = 0;
        const hubT = j >= Z && K.hubEligible[j - Z] ? comp[5] : 0;
        let moreMetro = 0, gtBest = gtCar, ind = 0, indSh = 0, indLz = 0;
        let reachable=0;
        if (!local && acc && K.service > 0 && (accOk || (o < Z && d < Z))) {
          const fo = zCov[o] || 0, fd = zCov[d] || 0;
          const lo = zl[o], ld = zl[d];
          if (fo > 0 && fd > 0 && lo && ld) {
            // 选站分摊（v3.7）：各进出站组合的权重 = 两端住处底数（离哪座站近）× exp(−stTheta × 比最方便的组合多出的广义分钟)，
            // 取权重最大的 3 组按比例分摊；同一有向小区对在本迭代内只算一次
            let cb;
            if (K.rankStart != null) cb = (k-K.rankStart)*6 + dir*3;
            else {
              const pair = isOut ? k : ckR[k], slot = pair % K.tags.length;
              cb = slot * 3;
              if (K.tags[slot] !== pair + 1) {
                K.tags[slot] = pair + 1;
                rankStationPairs(lo,ld,N,gtS,walkW,stTh,stGap,choices,chW,cb);
              }
            }
            let gtM = 0, sumP = 0, walkMin = 0, ticketMin = 0, supply = 0;
            for (let qq = 0; qq < 3; qq++) {
              const code = choices[cb + qq]; if (code < 0) continue;
              const A = lo[code >> 3], Bq = ld[code & 7], w = chW[cb + qq], ix = A.s * N + Bq.s, km = kmS[ix];
              let fr = fareFlat, fareN = 0;
              if (fareInc > 0 && km > fareKm0) { fareN = odMath.ceil((km - fareKm0) / fareStep - 1e-9); fr += fareN * fareInc; if (fareCap > 0 && fr > fareCap) fr = fareCap; }
              if (jq >= 0) fr *= K.fareKs[jq];
              const ticket=(jq>=0 ? K.fareTabs[jq] : fareTab)[fareN>fareTabN ? fareTabN : fareN];
              walkMin+=w*(A.w+Bq.w); ticketMin+=w*ticket;
              supply+=w*odMath.min(quality[A.s],quality[Bq.s]);
              gtM += w * (walkW * (A.w + Bq.w) + gtS[ix] + ticket);
              fare += w * fr; mTime += w * (A.w + Bq.w + tmS[ix]);
              chA[nCh] = A.s; chB[nCh] = Bq.s; chP[nCh] = w; nCh++; sumP += w;
            }
            if (nCh) {
              if (sumP > 0 && odMath.abs(sumP - 1) > 1e-9) { gtM /= sumP; fare /= sumP; mTime /= sumP; walkMin/=sumP; ticketMin/=sumP; supply/=sumP; for (let qq = 0; qq < nCh; qq++) chP[qq] /= sumP; }
              let trial = 1;
              if (adopt) {
                trial = 0;
                for (let h = 0; h < nCh; h++) trial += chP[h] * (adopt[chA[h]] + adopt[chB[h]]) * .5;
              }
              // 短途上下楼与等车占比高，越接近一公里越倾向直接步行或骑行。
              trial *= odMath.min(1, ck / 2.4);
              const bonus=railPreference(ck,mTime,walkMin,ticketMin,gtM-mTime-ticketMin-(walkW-1)*walkMin,
                supply,student,commute,seniors,peripheral,site,blend);
              const odds=odMath.exp(theta*(gtM-gtCar-habAsc*hb-mAsc-bonus));
              pMc=trial/(1+odds);
              const covered=fo*fd;
              reachable=covered;
              q=covered*pMc;
              qH=hubT>0 && hubAsc>0 ? covered*trial/(1+odds*hubOdds) : q;
              // 5 分钟改善潜力共用本次指数，避免在每条路径上重复计算。
              const fastOdds=odds*lessFive, avail=covered*odMath.min(1,ck/2.4);
              const more=K.service*((F0-hubT)*odMath.max(0,avail/(1+fastOdds)-q)
                + (hubT>0?hubT*odMath.max(0,avail/(1+fastOdds*hubOdds)-qH):0));
              moreMetro += more;
              for(let h=0;h<nCh;h++)K.stExtra[chA[h]]+=more*chP[h];
              if (gtM < gtBest) gtBest = gtM;
              // 地铁改善可达性带来的新增购物、休闲出行（Logit 组合效用的改善，按覆盖比例折算；有上限）
              if (comp[SH] > 0 || comp[LZ] > 0) {
                const x = theta * (gtCar - gtM);
                const gain = K.service * trial * fo * fd * (x > 30 ? x : odMath.log1p(odMath.exp(x))) / theta;
                const r = gain * perMin;
                indSh = comp[SH] * odMath.min(capSh, r); indLz = comp[LZ] * odMath.min(capLz, r); ind = indSh + indLz;
              }
            }
          }
          // 双端接驳按「仅起点、仅终点、两端都在步行圈外」划为互斥人群。
          // 实际快车通过 gtS 的旅行时间吸引更远客流，不能用两次进站替代同一趟出行。
          if (ck>1 && ((fo<1 && acc.feeders[o]?.length && (fd>0 || acc.egress[d]?.length)) ||
              (fd<1 && fo>0 && acc.egress[d]?.length))) {
            // 虚拟口岸与跨城接驳口只能通过指定的接入站，不能借所在小区的公交绕过。
            const A0 = acc.feeders[o];
            const B0 = acc.egress[d];
            const scale = K.service * odMath.min(1, (ck - 1) / 2);
            const tab = jq >= 0 ? K.fareTabs[jq] : fareTab;
            for (let leg = 1; leg <= 3; leg++) {
              const from = leg & 1, to = leg & 2;
              const part = (from ? 1 - fo : fo) * (to ? 1 - fd : fd);
              if (!(part > 0)) continue;
              const L = from ? A0 : lo, R = to ? B0 : ld;
              if (!L?.length || !R?.length) continue;
              let score = INF, ix = -1, best = INF, mins = 0, fr = 0, ticket = 0, orig = null, dest = null;
              for (let x = 0; x < L.length; x++) {
                const a = L[x], row = a.s * N;
                for (let y = 0; y < R.length; y++) {
                  const b = R[y], idx = row + b.s;
                  if (a.s === b.s || gtS[idx] >= INF) continue;
                  const sumKm = (from ? a.km : 0) + (to ? b.km : 0);
                  if (sumKm > ck * 1.15) continue;
                  const base = (from ? a.g : a.w * walkW) + (to ? b.g : b.w * walkW) + gtS[idx];
                  if (base + 1.2 * sumKm >= score) continue;
                  const extra = fareInc > 0 && kmS[idx] > fareKm0 ? odMath.ceil((kmS[idx] - fareKm0) / fareStep - 1e-9) : 0;
                  const cost = base + tab[odMath.min(extra, fareTabN)], penalty = cost + 1.2 * sumKm;
                  if (penalty >= score) continue;
                  score = penalty; ix = idx; best = cost; orig = a; dest = b; ticket=cost-base;
                  mins = (from ? a.min : a.w) + (to ? b.min : b.w) + tmS[idx];
                  fr = fareFlat + extra * fareInc; if (fareCap > 0) fr = odMath.min(fr, fareCap);
                }
              }
              if (ix < 0) continue;
              if (jq >= 0) fr *= K.fareKs[jq];
              const trial = adopt ? (adopt[orig.s] + adopt[dest.s]) * .5 : 1;
              const share = (from ? orig.share : 1) * (to ? dest.share : 1);
              const factor = scale * part * trial;
              reachable+=part;
              const walking=(from?0:orig.w)+(to?0:dest.w);
              const bonus=railPreference(ck,mins,walking,ticket,gtS[ix]-tmS[ix],
                odMath.min(quality[orig.s],quality[dest.s]),student,commute,seniors,peripheral,site,blend);
              const odds=odMath.exp(theta*(best-gtCar-habAsc*hb-mAsc-bonus)), fastOdds=odds*lessFive;
              const r=factor*share/(1+odds);
              const shareH=hubT>0 ? odMath.min(.92,share*(1+(HF?.k||0))) : 0;
              const h=hubT>0 ? factor*shareH/(1+odds*hubOdds) : r;
              const more=(F0-hubT)*odMath.max(0,scale*part*share/(1+fastOdds)-r)
                + (hubT>0?hubT*odMath.max(0,scale*part*shareH/(1+fastOdds*hubOdds)-h):0);
              K.stExtra[orig.s] += more; moreMetro += more;
              rSh += r; rTime += r * mins; rFare += r * fr;
              fM += hubT * h; fTime += hubT * h * mins; fFare += hubT * h * fr;
              if (best < gtBest) gtBest = best;
              recordEntry(K, orig.s, dest.s, !from, orig, o, d, comp, r, h, 0, 0);
            }
            if (rSh > 0) { rM = (F0 - hubT) * rSh; rTime /= rSh; rFare /= rSh; }
            if (fM > 0) { fTime /= fM; fFare /= fM; }
          }
        }
        // 停运时段的出行回到非地铁方式，步行进站、枢纽接驳、居民接驳和诱增需求都遵循这个比例。
        if (K.service < 1) {
          q *= K.service; qH *= K.service; pMc *= K.service;
          // 站外接驳在选站时已按服务比例计算。
        }
        const metroB = (F0 - hubT) * q + hubT * qH, indM = ind * pMc;
        const F = F0 + ind, mW = metroB + indM, metro = mW + fM + rM;
        if (mW > 0) for (let qq = 0; qq < nCh; qq++) {
          const w = chP[qq];
          recordEntry(K, chA[qq], chB[qq], true, null, o, d, comp, q * w, qH * w, indSh * pMc * w, indLz * pMc * w);
        }
        const car = F - metro;
        const roadGroup = car * (1 - sB) * (1 - alt) * norm, z = 5 * ho;
        const walking = roadGroup * wWalk, cycling = roadGroup * wBike, buses = roadGroup * wBus, driving = roadGroup * wDrive;
        const rail = car * (sB + (1 - sB) * alt);
        K.mode[0] += walking; K.mode[1] += cycling; K.mode[2] += buses; K.mode[3] += driving; K.mode[4] += rail;
        K.zMode[z] += walking; K.zMode[z + 1] += cycling; K.zMode[z + 2] += buses; K.zMode[z + 3] += driving; K.zMode[z + 4] += rail;
        // 只计算有实际地铁路径、可从汽车转移的人次。沿用进站潜力的成熟期与节约五分钟假设。
        if (ck >= 2 && moreMetro > 0 && car > 0) K.zCarPotential[ho] += driving * odMath.min(1, moreMetro / car);
        if (!local && ck >= 2) K.zGap[ho] += (.42*buses + .52*driving)*odMath.min(1,ck/4);
        // roadKeep（v2.6，伦敦）：改乘地铁的人空出的路面，有这样一部分又被别的车辆占满（公交与电车竞争、被压抑的小汽车出行），道路不会同比变空
        const onRoad = car + metro * roadKeep;
        if (onRoad > 0) { carDem[pi] += onRoad / occ * roadF; hasCar[ho] = 1; }
        S[0] += F; S[1] += metro; S[2] += car;
        let tCar = (1 - alt) * mixedT + alt * altT;
        if (sB > 0) {
          tCar = (1 - sB) * tCar + sB * tBgL;
          const nb = car * sB;   // 非地铁出行中乘铁路、渡轮的部分
          zBgR[ho] += nb * (1 - bgFf); zBgF[ho] += nb * bgFf; bgDS[bgPair] += nb;
          bgS[0] += nb; bgS[1] += nb * bgFf; bgS[2] += nb * bgKm;
        }
        S[3] += car * tCar + mW * mTime + fM * fTime + rM * rTime;
        S[4] += car * tCar; S[5] += mW * mTime + fM * fTime + rM * rTime;
        S[6] += mW * fare + fM * fFare + rM * rFare; S[7] += car * ck; S[8] += onRoad / occ * ck * roadF;
        const cw = comp[HW] / F0;
        if (cw > 0) { const mb = F0 * q, rb = F0 * rSh, tc = ((F0 - mb - rb) * tCar + mb * mTime + rb * rTime) * cw; S[9] += comp[HW]; S[10] += tc; zCW[i] += comp[HW]; zCT[i] += tc; homeWorkMetro[i] += comp[HW] * (q + rSh); }
        for (let p = 0; p < NPK; p++) { const c = comp[p]; if (c) { pT[p] += c; pM[p] += c * (p === 5 && hubT > 0 ? qH : q + rSh) + (p === 5 ? fM : 0); } }
        if (ind > 0) { pT[SH] += indSh; pT[LZ] += indLz; pM[SH] += indSh * pMc; pM[LZ] += indLz * pMc; S[11] += ind; S[12] += indM; }
        zTrips[ho] += F; zMetro[ho] += metro;
        // 出发地图按本程起点 ho；居民任务、通勤与岗位机会按住宅 i，去返程均不挪到工作地。
        // 枢纽旅客单列，诱增的购物、休闲仍属于居民出行。岗位机会每个目的地只计一次。
        homeTrips[i] += F0 - comp[5] + ind;
        homeMetro[i] += (F0 - comp[5]) * (q + rSh) + indM;
        if (isOut && j < Z) zAccess[i] += zJ[j] * odMath.exp(-gtBest / 30);
        const key = destIndex[pi];
        desTot[key] += F; desMetro[key] += metro;
        // 吸引统计：去程按目的地计（小区按目的，重要设施单独计）；设施的返程（离开设施）单独计
        if (isOut) {
          if (d < Z) {
            for (let p = 0; p < NPK; p++) { const c = comp[p]; if (c) { zDest[p * Z + d] += c; zDestM[p * Z + d] += c * (p === 5 && hubT > 0 ? qH : q + rSh) + (p === 5 ? fM : 0); } }
            if (ind > 0) { zDest[SH * Z + d] += indSh; zDest[LZ * Z + d] += indLz; zDestM[SH * Z + d] += indSh * pMc; zDestM[LZ * Z + d] += indLz * pMc; }
          } else {
            const f = d - Z;
            fIn[f] += F; fInM[f] += metro;
            // 去程按互斥的步行和接驳覆盖份额计一次。新增休闲客流已有可用路径。
            K.fAccess[2*f]+=odMath.min(F,odMath.max(metro,(F0*reachable+ind)*K.service));
            if(ck<2)K.fAccess[2*f+1]+=F;
            for (let p = 0; p < NPK; p++) if (comp[p]) { fP[f * NPK + p] += comp[p]; fPM[f * NPK + p] += comp[p] * (p === 5 && hubT > 0 ? qH : q + rSh) + (p === 5 ? fM : 0); }
            if (ind > 0) { fP[f * NPK + SH] += indSh; fP[f * NPK + LZ] += indLz; fPM[f * NPK + SH] += indSh * pMc; fPM[f * NPK + LZ] += indLz * pMc; }
          }
        } else if (o >= Z) { const f = o - Z; fOut[f] += F; fOutM[f] += metro; }
      }
    }
  }

  // 地铁网络中从车站 s 出发的最短路树（广义成本），记录到各站的广义时间、实际时间与乘车里程，以及加载客流用的前驱与访问顺序。
  // r0：store 只存从 r0 开始的若干行（工作线程分段计算时用），主线程为 0
  // v3.7：路径表不再记前驱（全有或全无），改记各节点的广义费用 dq（× 100 取整，最大 65535），客流按快慢分摊在各条合理走法上（见 metroLoadBlock）
  function metroTree(net, cost, tAct, s, work, store, heap, tpen, r0) {
    const N = net.N, nn = net.nNodes, outStart = net.outStart, outEdge = net.outEdge, eTo = net.eTo, eKm = net.eKm;
    const gt = store.gt, tm = store.tm, km = store.km, dq = store.dq, order = store.order, nOrd = store.nOrd;
    const dist = work.dist, dtm = work.dtm, dkm = work.dkm, row = s - (r0 || 0);
    dist.fill(INF);
    heap.clear();
    dist[s] = 0; dtm[s] = 0; dkm[s] = 0;
    const pb = row * nn;
    heap.push(0, s);
    let no = 0;
    while (heap.n) {
      const u = heap.pop(), du = heap.lastKey;
      if (du > dist[u]) continue;
      order[pb + no++] = u;
      const x = Math.round(du * 100); dq[pb + u] = x > 65535 ? 65535 : x;
      for (let k = outStart[u]; k < outStart[u + 1]; k++) {
        const e = outEdge[k], v = eTo[e], nd = du + cost[e];
        if (nd < dist[v]) { dist[v] = nd; dtm[v] = dtm[u] + tAct[e]; dkm[v] = dkm[u] + eKm[e]; heap.push(nd, v); }
      }
    }
    nOrd[row] = no;
    const ob = row * N;
    for (let t = 0; t < N; t++) {
      const exit = net.exits[t];
      // 至少包含一段实际乘车（乘车里程 > 0）；只靠站外步行连通的路径不算地铁行程
      if (dist[exit] >= INF || t === s || !(dkm[exit] > 0)) { gt[ob + t] = INF; tm[ob + t] = 0; km[ob + t] = 0; continue; }
      gt[ob + t] = dist[exit] - tpen; tm[ob + t] = dtm[exit]; km[ob + t] = dkm[exit];
    }
  }
  // 车站 s0..s1 出发的客流分摊到各区间（v3.7 起按快慢分摊，取代沿最短路树全有或全无）。D 的第 0 行对应车站 dBase，路径表的第 0 行对应车站 r0。
  // 做法（Dial 随机分配）：按到达先后（最短路的出队顺序）只沿「越走越远」的边前进；每条边的权重 = exp(θ ×（终点费用 − 起点费用 − 边费用）)，
  // 最短路上为 1，绕得越多越小，比最优多出 gap 分钟的不走。正向累计权重，再从各终点按入边权重比例反向分摊客流。
  // G 为线网图（出边、入边、出口节点），cost 为本轮的边费用，tw 为临时数组（pos 初值 −1）。会原样复制到工作线程执行；每段各自累加，再按段的顺序合计，线程多少不影响结果
  function metroLoadBlock(N, nn, G, cost, D, dBase, dq, order, nOrd, r0, s0, s1, out, tw, th, gap) {
    const load = out.load, stIn = out.stIn, stOut = out.stOut, eFrom = G.eFrom, eTo = G.eTo, exits = G.exits, oS = G.outStart, oE = G.outEdge, iS = G.inStart, iE = G.inEdge;
    const pos = tw.pos, W = tw.W, We = tw.We, x = tw.x;
    for (let s = s0; s < s1; s++) {
      const row = (s - dBase) * N;
      let any = false;
      for (let tt = 0; tt < N; tt++) {
        const v = D[row + tt];
        if (v > 0) { stIn[s] += v; stOut[tt] += v; x[exits[tt]] += v; any = true; }
      }
      if (!any) continue;
      const pb = (s - r0) * nn, no = nOrd[s - r0];
      for (let q = 0; q < no; q++) pos[order[pb + q]] = q;
      W[order[pb]] = 1;
      for (let q = 0; q < no; q++) {
        const u = order[pb + q], wu = W[u];
        if (!(wu > 0)) continue;
        const du = dq[pb + u];
        for (let k = oS[u]; k < oS[u + 1]; k++) {
          const e = oE[k], v = eTo[e];
          if (pos[v] <= q) continue;   // 只走向更晚到达的节点（没到达的为 −1）
          const c = cost[e]; if (c >= 1e29) continue;
          const g = (dq[pb + v] - du) * 0.01 - c;
          if (g < -gap) continue;
          const w = wu * (g >= 0 ? 1 : Math.exp(th * g));
          We[e] = w; W[v] += w;
        }
      }
      for (let q = no - 1; q > 0; q--) {
        const v = order[pb + q], xv = x[v];
        if (!(xv > 0)) continue;
        const tot = W[v];
        if (tot > 0) for (let k = iS[v]; k < iS[v + 1]; k++) { const e = iE[k], w = We[e]; if (w > 0) { const f = xv * w / tot; load[e] += f; x[eFrom[e]] += f; } }
        x[v] = 0;
      }
      // 大线网按连续内存重置，避免每个起点沿出边清扫整张图。包含该起点无法到达的出口。
      pos.fill(-1); W.fill(0); x.fill(0); We.fill(0);
    }
  }
  // 客流分摊的临时数组（每个线网一份）
  function loadTemp(nn, nE) { return { pos: new Int32Array(nn).fill(-1), W: new Float64Array(nn), We: new Float64Array(nE), x: new Float64Array(nn) }; }
  // 需求表的输出缓冲区：目的地编号与六个目的的往返次数
  function odBuffer(cap, FloatType = Float32Array) { return { cap, dest: new Int32Array(cap), t: Array.from({ length: 6 }, () => new FloatType(cap)) }; }
  function odGrow(b, n, cap) {
    const nb = odBuffer(cap, b.t[0].constructor);
    nb.dest.set(b.dest.subarray(0, n)); for (let q = 0; q < 6; q++) nb.t[q].set(b.t[q].subarray(0, n));
    return nb;
  }
  // 出行需求按起点独立求解。各段保留双精度出行量，合并时按原起点顺序累加。
  function demandWorkerMain() {
    let basis, req;
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'basis') { basis = demandWork(m.data, null); req = m.req; return; }
      if (m.type === 'clear') { basis = null; req = null; return; }
      if (!basis || req !== m.req) throw new Error('需求表输入不匹配');
      const per = m.per, rows = m.end - m.begin, start = new Int32Array(rows + 1);
      const D = basis;
      D.tot.fill(0); D.n = 0; D.out = odBuffer(Math.max(per, rows * 120), Float64Array);
      for (let i = m.begin; i < m.end; i++) {
        if (D.out.cap - D.n < per) D.out = odGrow(D.out, D.n, Math.max(D.out.cap * 2, D.n + per));
        demandOrigin(D, i);
        start[i - m.begin + 1] = D.n;
      }
      // 直接移交连续结果。空闲容量超过有效长度的一半时收紧，避免稀疏分块长期占住大缓冲。
      const n = D.n, take = a => a.length > n * 1.5 ? a.slice(0, n) : a.subarray(0, n);
      const dest = take(D.out.dest), t = D.out.t.map(take);
      D.out = null;
      postMessage({ req, part: m.part, start, dest, t }, [start.buffer, dest.buffer, ...t.map(a => a.buffer)]);
    };
  }
  const DEMAND_IDLE_MS = 15000;
  const DemandPool = {
    list: null, off: false, seq: 0, queue: [], requests: new Map(), idleTimer: 0,
    ready: function () {
      const plan = workerPlan();
      const count = Math.min(8, bulkTraffic(CM.game) ? plan.fastTotal : plan.road + plan.mode + plan.metro);
      if (workerBlocked(this) || count < 2 || typeof Worker === 'undefined' || typeof structuredClone !== 'function') return false;
      this.cancelInactive();
      if (this.list) return true;
      let url;
      try {
        const source = [odBuffer, odGrow, demandWork, demandOrigin, demandWorkerMain].map(String).join('\n');
        url = URL.createObjectURL(new Blob(['"use strict";\n', source, '\ndemandWorkerMain();'], { type: 'text/javascript' }));
        this.list = [];
        for (let i = 0; i < count; i++) {
          const worker = new Worker(url), slot = { worker, job: null, basis: 0 };
          bindTrafficWorker(this, slot, worker);
          this.list.push(slot);
        }
        this.idleTimer = setTimeout(() => this.release(), DEMAND_IDLE_MS);
        return true;
      } catch (e) { this.fail(e); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    close: function () {
      clearTimeout(this.idleTimer);
      for (const slot of this.list || []) {
        slot.worker.onmessage = slot.worker.onerror = slot.worker.onmessageerror = null;
        try { slot.worker.terminate(); } catch (e) { /* 已结束 */ }
      }
      this.list = null;
    },
    cancelInactive: function () {
      for (const req of this.requests.values()) if (!req.active()) this.cancel(req);
    },
    release: function () {
      this.cancelInactive();
      if (this.queue.length || this.list?.some(slot => slot.job)) return false;
      this.close();
      return true;
    },
    fail: function (why) {
      if (this.off) return;
      suspendWorkerPool(this, why);
      this.close();
      for (const req of this.requests.values()) { req.failed = true; req.data = null; }
      this.requests.clear();
      this.queue = [];
      console.warn('需求表改为主线程计算：' + why);
      CarPool.notify();
    },
    submit: function (data, per, active) {
      clearTimeout(this.idleTimer);
      const req = { id: ++this.seq, data, per, active, results: [], remaining: 0, failed: false };
      // 没有人口的小区计算量小，按权重划分工作量相近的任务。
      const weight = p => p >= 20 ? 20 : 1;
      const step = data.zPop.reduce((n, p) => n + weight(p), 0) / (this.list.length * 4);
      let begin = 0, n = 0;
      for (let i = 0; i < data.Z; i++) {
        n += weight(data.zPop[i]);
        if (n < step * (req.results.length + 1) && i + 1 < data.Z) continue;
        this.queue.push({ req, part: req.results.length, begin, end: i + 1 });
        req.results.push(null);
        begin = i + 1;
      }
      req.remaining = req.results.length;
      this.requests.set(req.id, req);
      this.pump();
      return req;
    },
    cancel: function (req) {
      if (!this.requests.delete(req.id)) return;
      req.failed = true;
      req.data = null;
      this.queue = this.queue.filter(job => job.req !== req);
      if (!this.requests.size) this.close();
      else this.pump();
    },
    pump: function () {
      for (let i=0, n=poolSlots(this.list); i<n && this.queue.length; i++) {
        const slot = this.list[i];
        if (slot.job) continue;
        if (!canDispatch(this)) return;
        const job = slot.job = this.queue.shift(), { req, part, begin, end } = job;
        try {
          if (slot.basis !== req.id) {
            slot.worker.postMessage({ type: 'basis', req: req.id, data: req.data });
            slot.basis = req.id;
          }
          slot.worker.postMessage({ type: 'block', req: req.id, per: req.per, part, begin, end });
        } catch (e) { this.fail(e.message); return; }
      }
      if (this.list && !this.requests.size && !this.list.some(slot => slot.job)) {
        // 保留已启动的线程供下一月复用，但先释放各线程里的城市输入快照。
        try {
          for (const slot of this.list) {
            if (slot.basis) slot.worker.postMessage({ type: 'clear' });
            slot.basis = 0;
          }
        } catch (e) { this.fail(e.message); return; }
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => this.release(), DEMAND_IDLE_MS);
      }
    },
    done: function (slot, m) {
      const job = slot.job;
      if (!job || job.req.id !== m?.req || job.part !== m.part) { this.fail('需求表请求不匹配'); return; }
      slot.job = null;
      const req = job.req;
      if (!req.failed && !req.active()) { this.cancel(req); return; }
      if (!req.failed) {
        req.results[job.part] = m;
        if (--req.remaining === 0) { req.data = null; this.requests.delete(req.id); CarPool.notify(); }
      }
      this.pump();
    },
  };
  CM.DemandPool = DemandPool;
  function demandWork(basis, out) {
    const { Z, F } = basis;
    return Object.assign({}, basis, {
      w: Array.from({ length: 5 }, () => new Float64Array(Z)),
      wf: [null, ...Array.from({ length: 4 }, () => new Float64Array(F))],
      scores: new Float64Array(Z), kk: new Float64Array(5),
      cand: new Int32Array(Z), candF: new Int32Array(F), out, n: 0, tot: new Float64Array(6),
    });
  }
  // 线程按起点计算候选，保留本区短途、不同方向和多中心通勤。合并后统一迭代岗位约束。
  function demandOrigin(D, i) {
    const {sqrt,exp,min} = Math;
    const Z = D.Z, F = D.F, A = D.A, Ls = D.Ls, fA = D.fA, fL = D.fL, produced = D.produced;
    const zCx = D.zCx, zCy = D.zCy, nx = D.nx, ny = D.ny, hostZ = D.hostZ, kmPerCell = D.kmPerCell;
    const w = D.w, wf = D.wf, scores = D.scores, kk = D.kk, cand = D.cand, candF = D.candF, tot = D.tot, o = D.out;
    const dest = o.dest, c0 = o.t[0], c1 = o.t[1], c2 = o.t[2], c3 = o.t[3], c4 = o.t[4], c5 = o.t[5];
    const w0 = w[0], w1 = w[1], w2 = w[2], w3 = w[3], w4 = w[4], A0 = A[0], A1 = A[1], A2 = A[2], A3 = A[3], A4 = A[4];
    const L0 = Ls[0], L1 = Ls[1], L2 = Ls[2], L3 = Ls[3], L4 = Ls[4];
    let n = D.n;
    const P = D.zPop[i];
    if (P > 0) {
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
      const xi = zCx[i], yi = zCy[i], corr = D.corr, RN = D.RN, zReg = D.zReg, cRow = corr ? zReg[i] * RN : 0;
      const jz = D.side, jx = D.cross, ji = jz ? jz[i] : 0;   // 一图两城（v3.3）：跨城的去向倍数
      // 距离衰减 exp(-d / L) 查表（v2.2 性能）：按距离等间隔的表线性插值，相对误差约 1e-6，结果与逐个求指数一致；超出表的距离仍逐个求指数
      const X = D.lut, inv = X.inv, nT = X.n, table = X.t;
      // 只扫有岗位或吸引力的小区（D.act，v3.3 性能：海面、市外与未开发的小区不进循环）；其余小区的权重保持为 0（w 每次生成新分配），
      // 累加顺序与逐个小区遍历相同（跳过的项本来就是 0），结果逐位一致
      const act = D.act, nAct = act.length;
      const r0 = produced[i], r1 = produced[Z+i], r2 = produced[2*Z+i], r3 = produced[3*Z+i], r4 = produced[4*Z+i];
      const total = r0+r1+r2+r3+r4;
      const peripheral=D.outer[i]*D.rebalance;
      const local = D.localKm[i];
      // 计算权重时顺便保留四个方向的近、远岗位，第二遍只按原顺序筛选。
      const protect = D.protect || (D.protect = new Int32Array(9));
      protect.fill(-1);
      const near2=D.near2, suburb=P<D.suburb, outer=D.outer, region=zReg[i];
      let strongest = -1, maxWork = 0;
      for (let q = 0; q < nAct; q++) {
        const j = act[q];
        const dx=zCx[j]-xi, dy=zCy[j]-yi, d2=dx*dx+dy*dy, d=j===i ? local : sqrt(d2)*kmPerCell;
        let v, e0, e1, e2, e3, e4;
        const u = d * inv, k = u | 0;
        if (k < nT) {
          // 每个距离档的五种出行目的相邻存放。仍按原精度逐项插值。
          const f=u-k, a=k*5;
          e0=table[a]+(table[a+5]-table[a])*f;
          e1=table[a+1]+(table[a+6]-table[a+1])*f;
          e2=table[a+2]+(table[a+7]-table[a+2])*f;
          e3=table[a+3]+(table[a+8]-table[a+3])*f;
          e4=table[a+4]+(table[a+9]-table[a+4])*f;
        }
        else { e0 = exp(-d / L0); e1 = exp(-d / L1); e2 = exp(-d / L2); e3 = exp(-d / L3); e4 = exp(-d / L4); }
        const cf = corr ? corr[cRow + zReg[j]] : 1;   // 历史阶段的区域间走廊（通勤、购物）
        if (jz && jz[j] !== ji) { e0 *= jx; e1 *= jx; e2 *= jx; e3 *= jx; e4 *= jx; }
        // 居民步行圈内的学校和生活服务更受青睐。距离按小区内部期望路程，防止零时长。
        if (j === i) { e0 *= 1.28; e1 *= 2.5; e2 *= 2.25; e3 *= 1.4; e4 *= 1.45; }
        // 外围居住区的跨区就业与横向联系。后续照常做岗位平衡与各目的总量归一。
        else if (peripheral>0 && region!==zReg[j] && d>2) {
          const reach=peripheral*min(1,(d-2)/6);
          e0*=1+reach*(.09+.14*outer[j]);
          e2*=1+.09*reach*outer[j];
        }
        v = A0[j] > 0 ? A0[j] * e0 * cf : 0; w0[j] = v; s0 += v;
        if (v > maxWork) { maxWork = v; strongest = j; }
        if (v>0 && j!==i && (suburb || d2<near2)) {
          const slot=(d2<near2?1:5)+(dx<dy?1:0)+(dx< -dy?2:0);
          const best=protect[slot];
          if(best<0 || v>w0[best])protect[slot]=j;
        }
        v = A1[j] > 0 ? A1[j] * e1 : 0; w1[j] = v; s1 += v;
        v = A2[j] > 0 ? A2[j] * e2 * cf : 0; w2[j] = v; s2 += v;
        v = A3[j] > 0 ? A3[j] * e3 : 0; w3[j] = v; s3 += v;
        v = A4[j] > 0 ? A4[j] * e4 : 0; w4[j] = v; s4 += v;
      }
      const schoolBase=s1, medicalBase=s3;
      for (let k = 0; k < F; k++) {
        if (!fL[k]) continue;
        const dx = xi - nx[Z + k], dy = yi - ny[Z + k], d = hostZ[Z + k] === i ? local : sqrt(dx * dx + dy * dy) * kmPerCell, e = exp(-d / fL[k]) * (jz && jz[hostZ[Z + k]] !== ji ? jx : 1);
        s1 += wf[1][k] = fA[1][k]*e;
        s2 += wf[2][k] = fA[2][k]*e;
        s3 += wf[3][k] = fA[3][k]*e;
        s4 += wf[4][k] = fA[4][k]*e;
      }
      let nc = 0, nf = 0;
      const q0 = s0 > 0 ? r0 / s0 : 0, q1 = s1 > 0 ? r1 / s1 : 0, q2 = s2 > 0 ? r2 / s2 : 0;
      const q3 = s3 > 0 ? r3 / s3 : 0, q4 = s4 > 0 ? r4 / s4 : 0;
      protect[0] = strongest;
      const threshold = total * .0015;
      for (let q = 0; q < nAct; q++) {
        const j = act[q], sh = q0 * w0[j] + q1 * w1[j] + q2 * w2[j] + q3 * w3[j] + q4 * w4[j];
        if (sh > threshold) { scores[j] = sh; cand[nc++] = j; }
      }
      // 先按最小客流筛选。门槛以上不足三个时再稳定补齐，保留同分候选的原始顺序。
      if (nc > 3 && D.minPair > threshold) {
        let kept = 0, a = -1, b = -1, c = -1;
        for (let k = 0; k < nc; k++) {
          const j = cand[k], v = scores[j];
          if (v >= D.minPair) cand[kept++] = j;
          else if (kept < 3) {
            if (a < 0 || v > scores[a]) { c = b; b = a; a = j; }
            else if (b < 0 || v > scores[b]) { c = b; b = j; }
            else if (c < 0 || v > scores[c]) c = j;
          }
        }
        if (kept < 3) cand[kept++] = a;
        if (kept < 3) cand[kept++] = b;
        if (kept < 3) cand[kept++] = c;
        nc = kept;
      }
      if (nc > 1) cand.subarray(0, nc).sort((a,b) => scores[b] - scores[a]);
      if (nc > 240) nc = 240;
      // 强制候选与常规候选去重。最高 240 + 9 + 本区，低人口小区也不再整行舍弃。
      for (let a = 0; a < 9; a++) {
        const j = protect[a];
        if (j < 0) continue;
        let k = 0; while (k < nc && cand[k] !== j) k++;
        if (k === nc) cand[nc++] = j;
      }
      for (let k = 0; k < F; k++) {
        const sh = q1 * wf[1][k] + q2 * wf[2][k] + q3 * wf[3][k] + q4 * wf[4][k];
        // 低频就医、就学不应被其他高频出行的总量阈值抹去。
        if (sh > .0003 * total || (sh>0 && (hostZ[Z+k]===i ||
          (r3>0 && wf[3][k]>.0042*medicalBase) || (r1>0 && wf[1][k]>.0025*schoolBase)))) candF[nf++] = k;
      }
      kk.fill(0);
      for (let q = 0; q < nc; q++) { const j = cand[q]; kk[0] += w0[j]; kk[1] += w1[j]; kk[2] += w2[j]; kk[3] += w3[j]; kk[4] += w4[j]; }
      for (let q = 0; q < nf; q++) { const k = candF[q]; for (let p = 1; p < 5; p++) kk[p] += wf[p][k]; }
      // 未达到吸引量阈值的微小居住地也有本地出行。没有可选设施时留在本区，避免丢量。
      let self = 0; while (self < nc && cand[self] !== i) self++;
      if (self === nc) {
        cand[nc++] = i;
        for (let p = 0; p < 5; p++) {
          w[p][i] = A[p][i] * exp(-local / Ls[p]) * (p === 0 ? 1.28 : p === 1 ? 2.5 : p === 2 ? 2.25 : p === 3 ? 1.4 : 1.45);
          kk[p] += w[p][i];
        }
      }
      for (let p = 0; p < 5; p++) if (!(kk[p] > 0)) kk[p] = w[p][i] = 1;
      for (let q = 0; q < nc; q++) {
        const j = cand[q];
        dest[n] = j;
        let v;
        v = kk[0] > 0 ? r0 * w0[j] / kk[0] : 0; c0[n] = v; tot[0] += v;
        v = kk[1] > 0 ? r1 * w1[j] / kk[1] : 0; c1[n] = v; tot[1] += v;
        v = kk[2] > 0 ? r2 * w2[j] / kk[2] : 0; c2[n] = v; tot[2] += v;
        v = kk[3] > 0 ? r3 * w3[j] / kk[3] : 0; c3[n] = v; tot[3] += v;
        v = kk[4] > 0 ? r4 * w4[j] / kk[4] : 0; c4[n] = v; tot[4] += v;
        c5[n] = 0; n++;
      }
      for (let q = 0; q < nf; q++) {
        const k = candF[q];
        dest[n] = Z + k; c0[n] = 0;
        let v;
        v = kk[1] > 0 ? r1 * wf[1][k] / kk[1] : 0; c1[n] = v; tot[1] += v;
        v = kk[2] > 0 ? r2 * wf[2][k] / kk[2] : 0; c2[n] = v; tot[2] += v;
        v = kk[3] > 0 ? r3 * wf[3][k] / kk[3] : 0; c3[n] = v; tot[3] += v;
        v = kk[4] > 0 ? r4 * wf[4][k] / kk[4] : 0; c4[n] = v; tot[4] += v;
        c5[n] = 0; n++;
      }
    }
    // 枢纽接驳：城市（小区 i）↔ 车站 / 机场
    for (let h = 0; h < D.hubs.length; h++) {
      const v = D.hubTours[h][i]; if (!(v > 0)) continue;
      dest[n] = Z + D.hubs[h]; c0[n] = 0; c1[n] = 0; c2[n] = 0; c3[n] = 0; c4[n] = 0; c5[n] = v; tot[5] += v; n++;
    }
    D.n = n;
  }

  // 每个出发小区一段、到达小区升序（与原来整张表逐行的顺序相同）；pkO / pkR 为每条需求去程、返程在其中的位置。
  // 接驳组合缓存的位置：去程用需求序号 k；返程（j → i）如果正好是小区 j 的某条需求 k' 的去程就共用 k'，否则另编号，
  // 与原来按「出发节点 × 到达节点」缓存的命中完全相同。fp 为排列的指纹（交通缓存核对用）
  // 只为有出行需求的片区对留位置。沿行程表的双向索引归并，同一片区内最多四个小区。
  // 每行按目的片区升序存放，去返程仍按原先的 OD 顺序逐笔累加，图层与城市发展也按原顺序读取。
  function* destinationRows(lay, blocks, B) {
    const head = new Int32Array(B).fill(-1), next = new Int32Array(lay.Z);
    for (let z = 0; z < lay.Z; z++) { next[z] = head[blocks[z]]; head[blocks[z]] = z; }
    const start = new Int32Array(B + 1), index = new Uint32Array(lay.n);
    const pos = new Int32Array(B).fill(-1), dest = B <= 65536 ? new Uint16Array(lay.n) : new Uint32Array(lay.n);
    let n = 0;
    for (let a = 0; a < B; a++) {
      const first = n;
      for (let z = head[a]; z >= 0; z = next[z]) {
        for (let k = lay.start[z]; k < lay.start[z+1]; k++) {
          const b = blocks[lay.dest[k]];
          if (pos[b] < first) { pos[b] = n; dest[n++] = b; }
        }
      }
      dest.subarray(first,n).sort();
      for (let i = first; i < n; i++) pos[dest[i]] = i;
      for (let z = head[a]; z >= 0; z = next[z]) {
        for (let k = lay.start[z]; k < lay.start[z+1]; k++) index[k] = pos[blocks[lay.dest[k]]];
      }
      start[a+1] = n;
      if ((a & 127) === 127) yield;
    }
    return { start, dest: dest.slice(0,n), index };
  }
  function* skimLayoutGen(Z, odStart, odDest, hostZ, n, previous) {
    // 每月出行量变化不一定改变路网行程表。逐项核对起点、终点顺序和设施所属小区，
    // 只复用只读索引；客流、拥挤、道路时间和票价仍逐时段求解。
    if (previous?.skim?.Z === Z && previous.dest.length === n && previous.hostZ?.length === hostZ.length) {
      let same = true;
      for (let i = Z; i < hostZ.length && same; i++) same = previous.hostZ[i] === hostZ[i];
      for (let i = 0; i <= Z && same; i++) same = previous.start[i] === odStart[i];
      for (let k = 0; k < n && same; k++) {
        same = previous.dest[k] === odDest[k];
        if ((k & 65535) === 65535) yield;
      }
      if (same) return previous.skim;
    }
    const rs = new Int32Array(Z + 1);
    for (let i = 0; i < Z; i++) {
      for (let k = odStart[i]; k < odStart[i + 1]; k++) { rs[i + 1]++; rs[hostZ[odDest[k]] + 1]++; }
      if ((i & 255) === 255) yield;
    }
    for (let z = 0; z < Z; z++) rs[z + 1] += rs[z];
    const raw = new Int32Array(rs[Z]), cur = rs.slice(0, Z);
    for (let i = 0; i < Z; i++) {
      for (let k = odStart[i]; k < odStart[i + 1]; k++) { const b = hostZ[odDest[k]]; raw[cur[i]++] = b; raw[cur[b]++] = i; }
      if ((i & 255) === 255) yield;
    }
    // 逐段排序、去重，原地压紧（写入位置不超过读取位置）
    const ps = new Int32Array(Z + 1); let w = 0;
    for (let a = 0; a < Z; a++) {
      const seg = raw.subarray(rs[a], rs[a + 1]); seg.sort();
      ps[a] = w; let last = -1;
      for (let q = 0; q < seg.length; q++) { const v = seg[q]; if (v !== last) { raw[w++] = v; last = v; } }
      if ((a & 255) === 255) yield;
    }
    ps[Z] = w;
    const dest = raw.slice(0, w);
    // 去重后的矩阵对称，每行按终点升序。依次扫起点时，反向行的写指针也按升序推进。
    // 多个设施可落在同一小区，先填一行再查表，重复 OD 共享同一对索引。
    const forward = rs, reverse = new Int32Array(Z);
    cur.set(ps.subarray(0, Z));
    const pkO = new Int32Array(n), pkR = new Int32Array(n);
    for (let i = 0; i < Z; i++) {
      for (let p = ps[i]; p < ps[i + 1]; p++) {
        const b = dest[p]; forward[b] = p; reverse[b] = cur[b]++;
      }
      for (let k = odStart[i]; k < odStart[i + 1]; k++) { const b = hostZ[odDest[k]]; pkO[k] = forward[b]; pkR[k] = reverse[b]; }
      if ((i & 255) === 255) yield;
    }
    const outK = new Int32Array(w).fill(-1);
    for (let i = 0; i < Z; i++) for (let k = odStart[i]; k < odStart[i + 1]; k++) if (odDest[k] < Z) outK[pkO[k]] = k;
    const ckR = new Int32Array(n); let nCk = n;
    for (let i = 0; i < Z; i++) for (let k = odStart[i]; k < odStart[i + 1]; k++) { const c = odDest[k] < Z ? outK[pkR[k]] : -1; ckR[k] = c >= 0 ? c : nCk++; }
    let h = 2166136261;
    h = Math.imul(h ^ Z, 16777619) >>> 0;
    for (let q = 0; q <= Z; q++) h = Math.imul(h ^ ps[q], 16777619) >>> 0;
    for (let q = 0; q < w; q++) h = Math.imul(h ^ dest[q], 16777619) >>> 0;
    return { Z: Z, n: w, start: ps, dest: dest, pkO: pkO, pkR: pkR, ckR: ckR, nCk: nCk, fp: h.toString(16) };
  }

  // 日期 → 日类型（周六、周日为周末；节假日不单独模拟）
  Model.dayType = function (y, m, d) { const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return w === 0 || w === 6 ? 'we' : 'wd'; };
  Model.DT_NAME = { wd: '工作日', we: '周末', avg: '周平均' };

  function Model(city, opts) {
    this.city = city;
    this.ZW = CFG.W / CFG.ZONE; this.ZH = CFG.H / CFG.ZONE; this.Z = this.ZW * this.ZH;
    this.BW = Math.ceil(this.ZW / 2); this.BH = Math.ceil(this.ZH / 2); this.B = this.BW * this.BH;
    const norm = function (prof) { const s = prof.reduce(function (a, b) { return a + b; }, 0); return prof.map(function (v) { return v / s; }); };
    this.profiles = { wd: norm(CFG.hourProfile.slice()), we: norm((CFG.hourProfileWe || CFG.hourProfile).slice()) };
    this.hourPeriod = new Int8Array(24);
    this.pHours = []; this.pMeans = { wd: [], we: [] };
    const self = this;
    CFG.periods.forEach(function (pd, p) {
      pd.hours.forEach(function (h) { self.hourPeriod[h] = p; });
      self.pHours.push(pd.hours.length);
      for (const dt of DT) self.pMeans[dt].push(pd.hours.reduce(function (a, h) { return a + self.profiles[dt][h]; }, 0) / pd.hours.length);
    });
    this.dayType = 'wd'; this.profile = this.profiles.wd; this.pMean = this.pMeans.wd;
    this.year = CFG.START.y;
    this.fare = Object.assign({}, CFG.fareDefault);
    this.heap = new U.Heap(8192);
    this.zoneCells = [];
    const Z = CFG.ZONE;
    for (let z = 0; z < this.Z; z++) {
      const zi = z % this.ZW, zj = (z / this.ZW) | 0, arr = [];
      for (let j = zj * Z; j < zj * Z + Z; j++) for (let i = zi * Z; i < zi * Z + Z; i++) arr.push(j * CFG.W + i);
      this.zoneCells.push(Int32Array.from(arr));
    }
    this.zPop = new Float32Array(this.Z); this.zJobs = new Float32Array(this.Z); this.zAttr = new Float32Array(this.Z);
    this.zA = new Float32Array(4 * this.Z); this.zHub = new Float32Array(this.Z); this.zReg = new Int16Array(this.Z);
    this.zIndShare = new Float32Array(this.Z); this.zComShare = new Float32Array(this.Z);
    this.zCx = new Float32Array(this.Z); this.zCy = new Float32Array(this.Z);
    this.road = city.car; this.roadVer = city.roadVersion;
    this.prepareRoad();
    this.arcZone = null; this.computeArcZones();
    this.fn = null;
    if(!opts||!opts.deferDemand){this.buildZones(); this.buildDemand();}
    this.net = null;
    this.ctxs = { wd: this.newCtx(NP, 'wd'), we: this.newCtx(NP, 'we') };
    this.live = this.ctxs.wd;
    this.gen = null; this.predJob = null;
    this.liveBuf = {}; this.predBuf = {};
    this.cycles = 0; this.version = 0;
    this.daily = null;
  }
  CM.Model = Model;
  Model.busPeriod = busPeriod;
  // 导航与独立分析入口可省略时段，按工作日早高峰计算。求解器直接调用内层函数。
  Model.roadChoice = function (K, ct, ck, ho, hd, local, student, commute, bags, seniors, R) {
    if (!K.busPeriod) K = { ...K, busPeriod: busPeriod(0, 'wd', K.year ?? 2000) };
    return roadChoice(K, ct, ck, ho, hd, local, student, commute, bags, seniors, R);
  };
  Model.railPreference = railPreference;
  Model.serviceShare = p => metroService[p] ?? 1;

  // epoch：求解流程被放弃（重新开始）时递增，工作线程队列中属于旧流程的计算块不再发出
  Model.prototype.wake = function (cycles) {
    // 基础票价或物价变化后，附加费折合分钟也会变化；更新已有口岸入口，不重跑步行寻路。
    const acc = this.net && this.net.acc, fn = this.fn;
    if (acc && fn && this.crossFee) for (const id of Object.keys(this.crossFee)) {
      const k = fn.ids.indexOf(id), f = fn.list[k], entries = acc.zl[this.Z + k];
      if (!f || !f.ext || !f.ext.gate || !entries) continue;
      const minutes = 1 + this.crossMin(f);
      for (const e of entries) if (e.w !== minutes && CM.Fac.isPortalStation(this.net.C.stations[e.s], f)) {
        e.w = minutes;
        this._odWorkerVersion = null;
      }
    }
    this.solveLimit = cycles || 2; this.settled = false; this.gen = null; this.epoch = (this.epoch || 0) + 1;
  };
  Model.prototype.setYear = function (y) { if (this.year !== y) { this.year = y; this.wake(1); } this.capF = U.interp(CFG.road.capGrowth, y); };
  // 当天的日类型：实时画面（车流、客流、拥堵）与当天的票款使用对应的求解结果；两套结果都在后台保持收敛
  Model.prototype.setDayType = function (dt) {
    dt = dt === 'we' ? 'we' : 'wd';
    if (dt === this.dayType) return;
    this.dayType = dt; this.live = this.resultsFor(dt); this.profile = this.profiles[dt]; this.pMean = this.pMeans[dt];
    this.dailyNow = dt === 'we' ? this.dailyWe : this.dailyWk;
    this.version++;
  };
  Model.prototype.dailyFor = function (dt) { return dt === 'we' ? this.dailyWe : (dt === 'wd' ? this.dailyWk : this.daily); };
  // 当前通行能力（含系统道路改造增长）
  Model.prototype.cap = function (a) { return this.road.arcCap[a] * (this.capF || 1); };
  Model.prototype.params = function () {
    const c = CFG.choice, y = this.year;
    return {
      vot: U.interp(c.vot, y), cpk: U.interp(c.carCostPerKm, y), park: U.interp(c.parking, y), occ: U.interp(c.occupancy, y),
      theta: c.theta, walkW: c.walkW, waitW: c.waitW, tpen: c.transferPen, xpen: c.xferBase != null ? c.xferBase : c.transferPen, opn: c.outTransferPen, carAccess: c.carAccess,
    };
  };
  // 票价（v2.1 第二轮）：统一票价（flat）或按里程计费（dist：起步价 flat 含 km0 公里，之后每 step 公里加 inc，最高 cap，0 为不封顶）。
  // 里程取所选进出站之间的地铁乘车距离，换乘不另收费；统一票价时 inc 为 0，与原来的计算逐位相同
  Model.prototype.fareFor = function () { return this.fare.flat; };
  Model.fareParams = function (f) {
    const d = f && f.mode === 'dist';
    return { km0: d ? f.km0 : 0, step: d ? f.step : 1, inc: d ? f.inc : 0, cap: d ? f.cap : 0 };
  };
  Model.fareAt = function (f, km) {
    let v = f.flat;
    if (f.mode === 'dist' && f.inc > 0 && km > f.km0) { v += Math.ceil((km - f.km0) / f.step - 1e-9) * f.inc; if (f.cap > 0 && v > f.cap) v = f.cap; }
    return v;
  };
  // 物价参考票价（v2.6.1）：开局票价按本图造价指数折算到当年
  Model.fareRef = function (y) { const f0 = CFG.fareDefault.flat, inf = CFG.cost.inflation, b = CFG.econBase || 1990; return f0 * U.priceIndex(y, inf, b) / U.priceIndex(CFG.START.y, inf, b); };
  // 票价折合多少分钟（v2.6.1 玩家反馈）。原来直接按「票价 ÷ 时间价值」：早期时间价值很低，票价 2 元相当于 48 分钟，涨 25% 客流掉三成多、票款反而减少；
  // 后期相当于 3 分钟，涨一倍也几乎没影响。现在以物价参考票价为锚：跟着物价涨不会被额外惩罚，超过参考票价越多越难接受，各年代的涨价反应接近
  Model.fareMinutes = function (fare, ref, vot) {
    if (!(fare > 0)) return 0;
    const c = CFG.choice, mRef = ref / vot * 60, r = fare / ref, L = Math.log(r), S = c.fareSens || 0;
    if (!S) return fare / vot * 60;
    if (r >= 1) return mRef + S * L + (c.fareOver || 0) * L * L;
    return Math.max(mRef + S * L, mRef * r);
  };
  // 跨境附加费（v2.7）折合的步行分钟：按票价折合分钟的差额，除以步行时间权重后加到接驳口的进站步行上
  Model.prototype.crossMin = function (f) {
    const fee = this.crossFee && this.crossFee[f.id]; if (!(fee > 0)) return 0;
    const vot = U.interp(CFG.choice.vot, this.year), ref = Model.fareRef(this.year), base = this.fare ? this.fare.flat : ref;
    return Math.max(0, Model.fareMinutes(base + fee, ref, vot) - Model.fareMinutes(base, ref, vot)) / (CFG.choice.walkW || 1);
  };
  // 某乘距的票价折合分钟：长途的参考票价按开局的里程阶梯放大（统一票价的地图不放大）
  Model.fareMinAt = function (f, km, y, vot) {
    const D = CFG.fareDist; let k = 1;
    if (CFG.fareDefault.dist !== false && D && km > D.km0) k = Math.min(1 + Math.ceil((km - D.km0) / D.step - 1e-9) * D.inc, D.cap);
    return Model.fareMinutes(Model.fareAt(f, km), Model.fareRef(y) * k, vot);
  };
  // 方式选择用的查表（逐 OD 不做对数运算）：下标为起步里程之外的计费段数
  Model.fareTab = function (f, y, vot) {
    const fp = Model.fareParams(f), out = [], nMax = fp.inc > 0 ? Math.min(63, fp.cap > 0 ? Math.max(1, Math.ceil((fp.cap - f.flat) / fp.inc)) : 63) : 0;
    for (let n = 0; n <= nMax; n++) out.push(Model.fareMinAt(f, n ? fp.km0 + (n - 0.5) * fp.step : Math.min(fp.km0, CFG.fareDist ? CFG.fareDist.km0 : 0), y, vot));
    return out;
  };
  // 输入签名用的票价键：统一票价仍是数值本身（与旧版缓存、签名一致），按里程时为参数串
  Model.fareKey = function (f) { return f.mode === 'dist' ? 'd' + [f.flat, f.km0, f.step, f.inc, f.cap].join(',') : f.flat; };

  // ---------------- 重要设施节点 ----------------
  // 运营中的重要设施作为独立的目的地节点（编号 Z + k）：位置、场地格与步行接驳单独计算；道路行程按所在小区计算
  // 开局、读档和月结逐段执行。同步 API 仍由同一份代码一次跑完。
  function finishBuild(gen) {
    let item;
    do { item = gen.next(); } while (!item.done);
    return item.value;
  }
  Model.prototype.buildFacNodes = function (C) { return finishBuild(this.buildFacNodesGen(C)); };
  Model.prototype.buildFacNodesGen = function* (C) {
    const city = this.city, Z = this.Z, Fac = CM.Fac;
    const all = Fac ? Fac.list(city) : [];
    const list = all.filter(function (f) { return Fac.active(f, this.year, city); }, this);
    if (CM.DATA.cityLink?.frontier) list.push(...CM.CityLink.nodes(city, C || this.net?.C, this.year));
    const F = list.length, NZ = Z + F;
    // 场馆活动有独立客流与任务编号，但复用同址场馆的门、步行时间和接驳路线。
    const venues=new Map(),siteById=new Map();
    for(let k=0;k<F;k++)siteById.set(list[k].id,k);
    for(let k=0;k<F;k++)if(list[k].venueSite){
      const j=siteById.get(list[k].venueSite);
      if(j>=0&&j!==k)venues.set(k,j);
    }
    const hostZ = new Int32Array(NZ), nx = new Float32Array(NZ), ny = new Float32Array(NZ), reach = new Float32Array(F);
    for (let z = 0; z < Z; z++) hostZ[z] = z;
    // 新路、填海、机场航站楼变化时入口失效。设施启用和到访量仍按月更新。
    let gatesBySite = this._facilityGates;
    const gateKey = [city.lockVer,!!city.unlockAll,city.roadVersion,city.terrainVer,city.geoVer,CFG.CELL_M,CFG.walk.maxAccessM].join('/');
    if (!gatesBySite || gatesBySite.walk !== city.walk || gatesBySite.road !== city.car || gatesBySite.key !== gateKey)
      gatesBySite = this._facilityGates = { walk: city.walk, road: city.car, key: gateKey, values: new WeakMap() };
    const entriesBySite=Array(F), gateIndex=new Map(), gated=new Uint8Array(F), gateRoads=Array(F);
    const cells = [], cellFac = new Map(), ringFac = new Map(), link = new Uint8Array(F), inner = new Float32Array(F), excl = new Uint8Array(city.N), we = new Float32Array(F);
    const walk = city.walk, VW = city.VW;
    const onRoad = function (cc) { if (!walk) return true; const v = ((cc / city.W) | 0) * VW + cc % city.W; return walk.deg[v] > 0 || walk.deg[v + 1] > 0 || walk.deg[v + VW] > 0 || walk.deg[v + VW + 1] > 0; };
    if (F) yield;
    for (let k = 0; k < F; k++) {
      if ((k & 15) === 15) yield;
      const f = list[k], c0 = city.cellAt(f.x, f.y);
      if(venues.has(k)){cells.push(null);we[k]=f.we||f.T.we||1;continue;}
      hostZ[Z + k] = c0 >= 0 ? city.zoneOf(c0) : 0; nx[Z + k] = f.x; ny[Z + k] = f.y;
      const cs = Fac.siteCells(f, city); cells.push(Int32Array.from(cs));
      for (const c of cs) { let a = cellFac.get(c); if (!a) { a = []; cellFac.set(c, a); } a.push(k); if (f.lmK >= 0) excl[c] = 1; }
      // 出入口（v2.2 修正）：场地格及其外围一圈的陆地格。公园、宫苑、填海地等场地内部没有可步行的街道时，
      // 车站只要能步行到达场地边缘即可服务整个设施（另计场内步行时间），不再因场内不可步行而永远无法接驳
      const siteKey = [f.t, f.x, f.y, f.r, !!f.ext, !!f.gen, f.t === 'air' ? this.year : ''].join('/');
      let entry = gatesBySite.values.get(f);
      if (!entry || entry.key !== siteKey) {
        const gates = Fac.walkGates(f,city,this.year);
        entry = { key: siteKey, gates, roads: gates && Fac.roadEntrances(city,gates) };
        gatesBySite.values.set(f,entry);
      }
      const gates = entry.gates;
      if(gates){
        // 同一入口可服务多处设施。多个入口仍只对应一个目的地，不重复计到访量。
        for(const [v,walk] of gates){
          if(!gateIndex.has(v))gateIndex.set(v,[]);
          gateIndex.get(v).push({k,walk});
        }
        const points=Fac.entries?.(f,city);
        if(points)entriesBySite[k]=points;
        gated[k]=1; link[k]=gates.size||points?.length?1:0;
        // 站外接驳与步行使用同一批入口，避免用小区中心代替大门。
        gateRoads[k]=entry.roads;
        we[k]=f.we||f.T.we||1;
        continue;
      }
      const seen = new Set();
      let linked = false;
      const addRing = function (cc) { let a = ringFac.get(cc); if (!a) { a = []; ringFac.set(cc, a); } a.push(k); if (onRoad(cc)) linked = true; };
      for (const c of cs) { const i = c % city.W, j = (c / city.W) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= city.W || jj >= city.H) continue;
          const cc = jj * city.W + ii; if (seen.has(cc) || city.landFrac[cc] < 0.3) continue; seen.add(cc);
          addRing(cc);
        } }
      // 场地周围没有路（v2.6.1）：入口向外延伸到最近的路（最多约 1 km、不跨水面），这段路程计入场内步行
      if (!linked && walk && !f.ext) {
        let x0 = city.W, x1 = 0, y0 = city.H, y1 = 0;
        seen.forEach(function (c) { const i = c % city.W, j = (c / city.W) | 0; if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; });
        for (let r = 1; r <= 4 && !linked; r++) {
          for (let jj = y0 - r; jj <= y1 + r; jj++) for (let ii = x0 - r; ii <= x1 + r; ii++) {
            if ((jj !== y0 - r && jj !== y1 + r && ii !== x0 - r && ii !== x1 + r) || ii < 0 || jj < 0 || ii >= city.W || jj >= city.H) continue;
            const cc = jj * city.W + ii; if (seen.has(cc) || city.landFrac[cc] < 0.3 || !onRoad(cc)) continue;
            let wet = false;
            for (let t = 0.1; t < 0.95 && !wet; t += 0.1) if (city.waterDistAt(f.x + (ii + 0.5 - f.x) * t, f.y + (jj + 0.5 - f.y) * t) < 0) wet = true;
            if (wet) continue;
            seen.add(cc); addRing(cc); reach[k] = r * CFG.CELL_M;
          }
        }
      }
      link[k] = linked || f.ext ? 1 : 0;
      inner[k] = Math.min(600, Math.sqrt(cs.length) * CFG.CELL_M * 0.4);   // 场内步行（米），大型公园与会展场馆约数分钟
      we[k] = f.we || f.T.we || 1;   // 单个设施可覆盖周末倍数（如主题乐园，v2.2）
    }
    for(const [k,j] of venues){
      hostZ[Z+k]=hostZ[Z+j];nx[Z+k]=nx[Z+j];ny[Z+k]=ny[Z+j];
      cells[k]=cells[j];link[k]=link[j];gated[k]=gated[j];gateRoads[k]=gateRoads[j];
      entriesBySite[k]=entriesBySite[j];inner[k]=inner[j];reach[k]=reach[j];
    }
    // 场内步行只参与短途索引。面板、任务和地图仍使用正式入口表。
    const shortEntries=Fac?.shortEntries ? list.map((f,k)=>Fac.shortEntries(city,f,entriesBySite[k],this.year)) : entriesBySite;
    const key = Fac ? Fac.nodeKey(list, this.year) : '';
    if (this.fn && this.fn.key !== key) this.facDaily = null;
    this.fn = { F: F, NZ: NZ, list: list, ids: list.map(function (f) { return f.id; }), key: key, hostZ: hostZ, nx: nx, ny: ny, cells: cells, cellFac: cellFac, ringFac: ringFac, link: link, gateIndex, gated, gateRoads, entriesBySite, shortEntries, venues, siteById, shortIndex:Fac?.shortIndex?.(shortEntries,venues), inner: inner, reach: reach, excl: excl, we: we };
    Fac?.publishEntries?.(city,this.fn,this.year);
    return this.fn;
  };
  Model.prototype.facIndex = function (id) { return this.fn ? this.fn.ids.indexOf(id) : -1; };

  // ---------------- 小区与需求 ----------------
  // 小区汇总：人口、岗位；普通设施的分目的吸引量（上学、购物、医疗、休闲，按用地与人口估算）；枢纽接驳的城市端权重。
  // 地标类重要设施的场地格不计入小区吸引（由设施节点单独吸引），避免重复计算
  Model.prototype.buildZones = function (C) { return finishBuild(this.buildZonesGen(C)); };
  Model.prototype.buildZonesGen = function* (C) {
    const city = this.city, LU = CM.LU, Z = this.Z;
    const fn = yield* this.buildFacNodesGen(C), excl = fn.excl;
    yield;
    const A = this.zA, hub = this.zHub;
    // 空置用地只在开放前排除。机场等设施自己的客流由设施节点计算。
    const vacant = city.regions.map((region, k) => region.empty && !city.regionOpen[k]);
    for (let z = 0; z < Z; z++) {
      if ((z & 511) === 511) yield;
      let indJobs=0, comJobs=0, p = 0, j = 0, a = 0, sx = 0, sy = 0, sw = 0, aSc = 0, aSh = 0, aMd = 0, aLz = 0, h = 0, bw = -1, bc = this.zoneCells[z][0];
      for (const c of this.zoneCells[z]) {
        if (vacant[city.region[c]]) continue;
        const pc = city.pop[c], jc = city.jobs[c];
        p += pc; j += jc;
        if(city.lu[c]===LU.IND)indJobs+=jc;
        if(city.lu[c]===LU.COM)comJobs+=jc;
        const L = city.lu[c], com = L === LU.COM || L === LU.MIX;
        a += jc * (com ? 1.0 : (L === LU.INST ? 0.8 : 0.35)) + pc * 0.22;
        h += pc + jc * (com ? 0.6 : 0.2);
        if (!excl[c]) {
          aSc += pc * 0.25 + (L === LU.INST ? jc * 1.2 : 0);
          aSh += jc * (com ? 1 : (L === LU.RES ? 0.5 : (L === LU.IND ? 0.1 : 0.3))) + pc * 0.05;
          aMd += (L === LU.INST ? jc * 0.5 : 0) + (com ? jc * 0.05 : 0) + pc * 0.03;
          aLz += (city.isPark[c] || L === LU.PARK ? 400 * city.landFrac[c] : 0) + (L === LU.HILL ? 60 * city.landFrac[c] : 0) + (com ? jc * 0.25 : 0) + pc * 0.12 + (L === LU.LANDMARK ? 200 : 0);
        }
        const w = pc + jc;
        if (w > bw) { bw = w; bc = c; }
        sx += w * ((c % CFG.W) + 0.5); sy += w * (((c / CFG.W) | 0) + 0.5); sw += w;
      }
      this.zIndShare[z]=j>0?indJobs/j:0; this.zComShare[z]=j>0?comJobs/j:0;
      this.zPop[z] = p; this.zJobs[z] = j; this.zAttr[z] = a; this.zReg[z] = city.region[bc];   // 小区所属片区：人口与岗位最多的格所在片区（历史阶段的出行走廊用）
      A[z] = aSc; A[Z + z] = aSh; A[2 * Z + z] = aMd; A[3 * Z + z] = aLz; hub[z] = h;
      const zi = z % this.ZW, zj = (z / this.ZW) | 0;
      this.zCx[z] = sw > 1 ? sx / sw : zi * CFG.ZONE + CFG.ZONE / 2;
      this.zCy[z] = sw > 1 ? sy / sw : zj * CFG.ZONE + CFG.ZONE / 2;
      fn.nx[z] = this.zCx[z]; fn.ny[z] = this.zCy[z];
    }
  };
  Model.prototype.buildDemand = function () {
    const g = this.buildDemandGen(true);
    while (!g.next().done) { /* run */ }
  };
  // 按年代与片区用地估算人群结构。出行次数仍服从地图给定的全城总量，
  // 分区权重只决定从哪里出发。输入只使用可存档的小区汇总，不读取临时预览网络。
  function demandPopulation(model, rate) {
    const Z = model.Z, y = model.year, ps = CFG.choice.purposeShare;
    const sc = U.interp(ps.sc, y), md = U.interp(ps.md, y);
    const worker = new Float32Array(Z), student = new Float32Array(Z);
    const senior = new Float32Array(Z), other = new Float32Array(Z);
    const localKm = new Float32Array(Z), produced = new Float64Array(5 * Z);
    const totals = new Float64Array(5), side = CFG.CELL_M * CFG.ZONE / 1000;
    let pop = 0;
    for (let i = 0; i < Z; i++) {
      const residents = model.zPop[i], jobs = model.zJobs[i], r = model.city.regions[model.zReg[i]];
      const plan = r?.plan0 || r?.plan;
      const mixed = jobs / (jobs + residents + 1);
      const w = U.clamp(U.interp(CFG.choice.workerRate, y) + .075 + .06 * (mixed - .5)
        + (plan === 'resind' ? .055 : plan === 'newtown' ? .035 : plan === 'oldmix' ? -.03 : 0), .28, .63);
      const st = U.clamp(sc * .68 + (plan === 'campus' ? .19 : plan === 'newtown' ? .025 : 0), .07, .37);
      const aged = U.clamp(md * 1.64 + (plan === 'oldmix' ? .06 : plan === 'newtown' || plan === 'campus' ? -.03 : 0), .04, .27);
      const scale = Math.max(1, (w + st + aged) / .97);
      worker[i] = w / scale; student[i] = st / scale; senior[i] = aged / scale;
      other[i] = 1 - worker[i] - student[i] - senior[i];
      localKm[i] = side * (.50 + .11 / (1 + residents / (4000 * side * side)));
      produced[i] = residents * worker[i];
      produced[Z+i] = residents * student[i];
      produced[2*Z+i] = residents * (.72 + .6 * other[i] + .28 * worker[i]);
      produced[3*Z+i] = residents * (.36 + 2.8 * senior[i]);
      produced[4*Z+i] = residents * (.62 + .75 * student[i] + .44 * other[i]);
      for (let p = 0; p < 5; p++) totals[p] += produced[p * Z + i];
      pop += residents;
    }
    for (let p = 0; p < 5; p++) {
      const k = totals[p] > 0 ? pop * rate[p] / totals[p] : 0;
      for (let i = 0; i < Z; i++) produced[p * Z + i] *= k;
    }
    return { groups: { worker, student, senior, other }, localKm, produced };
  }

  // 城市的主要就业集聚区以已开发岗位为准。每处中心仅做一棵反向自由流最短路树，
  // 不按小区对逐个寻路。跨河、绕山等稳定障碍会提高阻力，短时堵车不会使居民天天换工作。
  const centerTrees = new WeakMap();
  function* employmentAccess(m, L) {
    const road = m.city.car, Z = m.Z, cell = CFG.CELL_M / 1000;
    const centers = [], nearest = new Int16Array(Z).fill(-1), radius = new Float32Array(Z).fill(Infinity);
    if (!road?.nA) return { centers, nearest, radius };
    let cache = centerTrees.get(road);
    if (!cache) centerTrees.set(road, cache = new Map());
    const gap = Math.max(3, .72 * L);
    for (let h = 0; h < 6; h++) {
      let z = -1, best = 0;
      for (let i = 0; i < Z; i++) {
        if (m.zJobs[i] <= 0 || radius[i] < gap || !road.zoneConn[i]?.length) continue;
        const score = m.zJobs[i] * Math.min(2, radius[i] / gap);
        if (score > best) { best = score; z = i; }
      }
      if (z < 0) break;
      const entry = road.zoneConn[z].reduce((a,b) => a.t <= b.t ? a : b);
      let minutes = cache.get(entry.node);
      if (!minutes) {
        minutes = yield* timesFromLink(road, road.arcT0, entry.node, true);
        if (cache.size >= 24) cache.delete(cache.keys().next().value);
        cache.set(entry.node, minutes);
      }
      centers.push({ minutes, offset:entry.t, x:m.zCx[z], y:m.zCy[z] });
      for (let i = 0; i < Z; i++) {
        const d = U.dist(m.zCx[z],m.zCy[z],m.zCx[i],m.zCy[i]) * cell;
        if (d < radius[i]) { nearest[i] = h; radius[i] = d; }
      }
    }
    return { centers, nearest, radius };
  }

  // 在稀疏候选上做有界双约束。列目标按各就业区岗位份额，行目标始终精确还原为居民通勤量。
  // 允许岗位空缺和区域外就业，避免为填满极偏远的小区，迫使整座城市的人长距离通勤。
  function* balanceJobs(model, D, start) {
    const { Z, out, produced } = D, flow = out.t[0], dest = out.dest;
    const access = yield* employmentAccess(model, D.Ls[0]);
    const assigned = new Float64Array(Z), factor = new Float64Array(Z);
    let workers = 0, jobs = 0, stamp = performance.now();
    for (let j = 0; j < Z; j++) { workers += produced[j]; jobs += model.zJobs[j]; }
    if (!(workers > 0 && jobs > 0)) return;
    const centerFactor = new Float64Array(access.centers.length);
    for (let i = 0; i < Z; i++) {

      for (let h = 0; h < access.centers.length; h++) {
        const a = access.centers[h], minutes = a.minutes[i] + a.offset;
        const direct = U.dist(a.x,a.y,model.zCx[i],model.zCy[i]) * D.kmPerCell;
        // 以约 25 km/h 换算自由流时间。道路不通时仍给轮渡、地铁保留一部分需求。
        centerFactor[h] = Number.isFinite(minutes) ? U.clamp((direct * 2.4 + 8) / (minutes + 8), .48, 1.22) : .4;
      }
      for (let k = start[i]; k < start[i+1]; k++) {
        if (!flow[k]) continue;
        const j = dest[k], h = access.nearest[j];
        if (i !== j && h >= 0) flow[k] *= 1 + (centerFactor[h] - 1) / (1 + access.radius[j] * .52);
        assigned[j] += flow[k];
      }
    }
    const ratio = workers / jobs;
    for (let pass = 0; pass < 3; pass++) {
      for (let j = 0; j < Z; j++) {
        factor[j] = assigned[j] > 0 ? U.clamp(Math.sqrt(model.zJobs[j] * ratio / assigned[j]), .52, 1.86) : 1;
      }
      assigned.fill(0);
      for (let i = 0; i < Z; i++) {
        if (!(produced[i] > 0)) continue;
        let sum = 0;
        for (let k = start[i]; k < start[i+1]; k++) if (flow[k]) sum += flow[k] * factor[dest[k]];
        if (!(sum > 0)) continue;
        const scale = produced[i] / sum;
        for (let k = start[i]; k < start[i+1]; k++) if (flow[k]) {
          const j = dest[k];
          flow[k] *= factor[j] * scale;
          assigned[j] += flow[k];
        }
        if ((i & 63) === 0 && performance.now() - stamp > 7) { yield; stamp = performance.now(); }
      }
    }
    D.tot[0] = assigned.reduce((sum,v) => sum+v,0);
  }

  // 每人每日的出行率（来回各一次计为一次往返）：通勤、上学、购物、医疗、休闲
  Model.prototype.tripRates = function (y) {
    const c = CFG.choice, ps = c.purposeShare;
    const wr = U.interp(c.workerRate, y), hr = U.interp(c.hoRate, y);
    const sc = U.interp(ps.sc, y), md = U.interp(ps.md, y), lz = U.interp(ps.lz, y), sh = Math.max(0.05, 1 - sc - md - lz);
    const base = hr / (sc + sh + md + lz);
    return [wr, base * sc, base * sh, base * md, base * lz];
  };
  // 周末各目的出行相对工作日的倍数：双休日制度下取 CFG.trips.weekend；周六仍上班、上课的年代（CFG.workWeek）
  // 周六的通勤约为工作日的 95%、上学约 90%，周日不变，周末两天平均
  Model.prototype.weekendMult = function (y) {
    const T = CFG.trips.weekend, ww = CFG.workWeek || {};
    const sat = ww.sat ? U.clamp(U.interp(ww.sat, y), 0, 1) : 0, sch = ww.school ? U.clamp(U.interp(ww.school, y), 0, 1) : 0;
    const out = PK.map(function (k) { return T[k]; });
    out[HW] = T.hw + (0.95 - T.hw) * sat * 0.5;
    out[1] = T.sc + (0.9 - T.sc) * sch * 0.5;
    return out;
  };
  // 时间切片版本：每 16 个起点让出一次；结果在最后一次性替换 this.od
  // 生产约束的重力模型：各目的的出行总量只由居住人口与出行率决定，设施只改变去向（不凭空增加出行）；
  // 枢纽接驳由设施给定（外生的铁路与航空旅客），按人口与岗位分布到全市
  Model.prototype.buildDemandGen = function* (sync) {
    const Z = this.Z, y = this.year, c = CFG.choice, T = CFG.trips, Fac = CM.Fac;
    const fn = this.fn, F = fn.F, NZ = fn.NZ;
    // 历史发展阶段（v2.2，eras.js）：各目的出行强度、通勤与生活出行的距离、枢纽接驳与区域间走廊随年代平滑变化
    const ED = CM.Eras && CM.Eras.enabled() ? CM.Eras.demand(y) : null;
    const L1 = U.interp(c.distDecayHW, y) * (ED ? ED.decayHW : 1), L2 = U.interp(c.distDecayHO, y) * (ED ? ED.decayHO : 1);
    const rate = this.tripRates(y);
    if (ED) for (let p = 0; p < 5; p++) rate[p] *= ED.rate[p];
    const { groups, produced, localKm } = demandPopulation(this, rate);
    // 走廊：片区对之间的去向倍数（对称），作用于通勤与购物；没有走廊时为 null，计算与旧版相同
    let corr = null, RN = 0;
    if (ED && ED.corr.length) {
      const regs = this.city.regions, at = new Map(); regs.forEach(function (r, k) { at.set(r.id, k); });
      RN = regs.length; corr = new Float32Array(RN * RN).fill(1);
      for (const cr of ED.corr) { if (!at.has(cr.a) || !at.has(cr.b)) continue; const a = at.get(cr.a), b = at.get(cr.b); corr[a * RN + b] = cr.f; corr[b * RN + a] = cr.f; }
    }
    const Ls = [L1, L2 * T.decay.sc, L2 * T.decay.sh, L2 * T.decay.md, L2 * T.decay.lz];
    const kmPerCell = CFG.CELL_M / 1000 * 1.2;
    // 各目的的小区吸引（工作 = 岗位）；重要设施按参考比例取得吸引量，并从所在小区扣除（地标类设施的场地已在 buildZones 中排除）
    const A = [this.zJobs, new Float64Array(Z), new Float64Array(Z), new Float64Array(Z), new Float64Array(Z)];
    const sumA = [0, 0, 0, 0, 0];
    for (let p = 1; p < 5; p++) for (let z = 0; z < Z; z++) { A[p][z] = this.zA[(p - 1) * Z + z]; sumA[p] += A[p][z]; }
    const fA = [null, new Float64Array(F), new Float64Array(F), new Float64Array(F), new Float64Array(F)];
    const fL = new Float64Array(F), hubs = [];
    // 各目的的设施吸引合计不超过 trips.facCap（放大设施吸引后，避免设施占去该目的的大部分出行）
    const rebalance=CM.Mobility?.balance(this)??1;
    const outer=CM.Mobility?.density(this)||new Float32Array(Z);
    const profiles=fn.list.map(f=>CM.Life?.profile(f,y)||[1,1,0]);
    const shares = CM.Life?.shares(fn.list,y,profiles,rebalance);
    const facBonus=Float32Array.from(profiles,p=>p[2]);
    const fSum = [0, 0, 0, 0, 0], capK = [1, 1, 1, 1, 1], FCAP = T.facCap || 1;
    for (let k = 0; k < F; k++) { const f = fn.list[k]; if (f.T.hub) continue; const s = shares ? shares[k] : Fac.share(f, y); for (let p = 1; p < 5; p++) fSum[p] += s * (f.p[PK[p]] || 0); }
    for (let p = 1; p < 5; p++) if (fSum[p] > FCAP) capK[p] = FCAP / fSum[p];
    for (let k = 0; k < F; k++) {
      const f = fn.list[k];
      if (f.T.hub) { hubs.push(k); continue; }
      fL[k] = L2 * f.T.L * (1+rebalance*(profiles[k][1]-1));
      const s = shares ? shares[k] : Fac.share(f, y);
      for (let p = 1; p < 5; p++) {
        const fr = f.p[PK[p]] || 0; if (!fr) continue;
        const a = s * fr * capK[p] * sumA[p];
        fA[p][k] = a;
        if (f.lmK < 0) { const hz = fn.hostZ[Z + k]; A[p][hz] = Math.max(A[p][hz] * 0.3, A[p][hz] - a); }
      }
    }
    // 枢纽接驳：城市一端按人口与岗位（含商务、酒店）分布，距离衰减较弱
    const side = CM.Juris?.list().length ? this.zReg.map(r => CM.Juris.regionOf(this.city.regions[r])) : null;
    // 城际出行按两端通勤方向分配。全部跨城站共享一份需求，站点越靠近人口、就业与景点，分到的份额越大。
    const border = CM.DATA.cityLink?.frontier, links = hubs.filter(k => fn.list[k].intercity);
    const weight = (z) => (border.outbound ? this.zPop[z] : this.zJobs[z]) + 0.25 * this.zHub[z] + 0.2 * this.zA[3 * Z + z];
    let catchment = 0;
    for (const k of links) {
      const f = fn.list[k]; let v = 10000;
      for (let z = 0; z < Z; z++) {
        const d = U.dist(f.x, f.y, this.zCx[z], this.zCy[z]) * kmPerCell;
        if (d < 8) v += weight(z) * (1 - d / 8);
      }
      f.weight = Math.sqrt(v); catchment += f.weight;
    }
    const budget = links.length ? border.factor * U.interp(border.cap, Math.max(y, border.from)) * Math.min(1, ED ? ED.hub : 1) : 0;
    for (const k of links) { const f = fn.list[k]; f.daily = budget * f.weight / catchment; }
    const Lh = L1 * T.decay.hub, hubCross = side ? CM.Juris.hubCross(y) : 1, hubTours = hubs.map(function (k) {
      const length=Lh*(1+rebalance*(profiles[k][1]-1));
      const f = fn.list[k], out = new Float64Array(Z), tot = f.intercity ? f.daily / 2 : Fac.pax(f, y) / 2 * (ED ? ED.hub : 1);
      let s = 0;
      for (let z = 0; z < Z; z++) {
        if (this.zHub[z] <= 0) continue;
        const d = z === fn.hostZ[Z + k] ? localKm[z] : U.dist(f.x, f.y, this.zCx[z], this.zCy[z]) * kmPerCell;
        out[z] = (f.intercity ? weight(z) : this.zHub[z]) * Math.exp(-d / length) * (side && side[z] !== side[fn.hostZ[Z + k]] ? hubCross : 1); s += out[z];
      }
      if (s > 0) for (let z = 0; z < Z; z++) out[z] *= tot / s;
      return out;
    }, this);
    const near2 = (2.15 * CFG.ZONE) ** 2, suburb = 2000 * (CFG.CELL_M * CFG.ZONE / 1000) ** 2;
    const active = new Int32Array(Z);
    let activeCount=0;
    for(let z=0;z<Z;z++){
      if(this.zJobs[z]<5 && A[1][z]+A[2][z]+A[3][z]+A[4][z]<5)continue;
      active[activeCount++]=z;
    }
    const act=active.subarray(0,activeCount);
    // 输出写入复用的类型数组（两套交替使用：新的需求表算完前，旧表保持不变）
    this._odBufs = this._odBufs || [null, null];
    const cur = this.od && this.od.dest ? this.od.dest.buffer : null;
    this._odFlip = this._odBufs[0] && this._odBufs[0].dest.buffer === cur ? 1 : 0;   // 用当前需求表没有引用的那一套
    let ob = this._odBufs[this._odFlip];
    const per = 250 + F + hubs.length;
    if (!ob || ob.cap < Z * 120) ob = this._odBufs[this._odFlip] = odBuffer(Z * 160);
    // 距离衰减表（见 demandOrigin）：覆盖整张地图的对角距离，步长 5 m
    const LH = 0.005, nT = Math.ceil(Math.hypot(CFG.W, CFG.H) * kmPerCell / LH) + 1;
    let lut = this._decayLut;
    if (!lut || lut.n !== nT || Ls.some((L, i) => L !== lut.lengths[i])) {
      const t = new Float64Array((nT + 1) * 5), exp=Math.exp;
      for(let k=0;k<=nT;k++)for(let p=0;p<5;p++)t[k*5+p]=exp(-k*LH/Ls[p]);
      lut = this._decayLut = { inv: 1 / LH, n: nT, lengths: Ls.slice(), t };
    }
    const basis = { Z, F, A, Ls, lut, act, corr, RN, side, cross: side ? CM.Juris.cross(y) : 1, zReg: this.zReg, fA, fL, produced, localKm, outer, rebalance, near2, suburb, minPair: CFG.trips.minPair,
      zPop: this.zPop, zCx: this.zCx, zCy: this.zCy, nx: fn.nx, ny: fn.ny, hostZ: fn.hostZ, kmPerCell, hubs, hubTours };
    const D = demandWork(basis, ob), start = new Int32Array(Z + 1);
    let sliceAt = performance.now();
    let pooled = false;
    if (!sync && !this.syncSolve && act.length >= 64 && DemandPool.ready()) {
      // 各线程按需领取分块，但使用同一次提交时的小区数据。
      const epoch = this.epoch;
      const req = DemandPool.submit(structuredClone(basis), per, () => !this.retired && this.epoch === epoch);
      try {
        yield* waitForWorker(DemandPool, req, () => req.remaining);
        if (!req.failed) {
          const total = req.results.reduce((n, r) => n + r.dest.length, 0);
          if (D.out.cap < total) D.out = this._odBufs[this._odFlip] = odBuffer(total);
          const { dest, t } = D.out;
          let origin = 0;
          sliceAt = performance.now();
          for (const part of req.results) {
            const len = part.dest.length;
            dest.set(part.dest, D.n);
            for (let p = 0; p < NPK; p++) {
              const v = part.t[p];
              t[p].set(v, D.n);
              let sum = D.tot[p];
              for (let k = 0; k < len; k++) sum += v[k];
              D.tot[p] = sum;
            }
            for (let k = 1; k < part.start.length; k++) start[++origin] = D.n + part.start[k];
            D.n += len;
            if (performance.now() - sliceAt >= (interacting() ? 2 : CFG.perf.trafficBuildMs)) { yield; sliceAt = performance.now(); }
          }
          pooled = true;
        }
      } finally { DemandPool.cancel(req); }
    }
    if (!pooled) for (let i = 0; i < Z; i++) {
      if (i > 0 && (i & 3) === 0 && performance.now() - sliceAt >= (interacting() ? 2 : CFG.perf.trafficBuildMs)) { yield; sliceAt = performance.now(); }
      if (D.out.cap - D.n < per) D.out = this._odBufs[this._odFlip] = odGrow(D.out, D.n, Math.max(D.out.cap * 2, D.n + per * 64));
      demandOrigin(D, i);
      start[i + 1] = D.n;
    }
    yield* balanceJobs(this, D, start);
    if (CM.Life) yield* CM.Life.assignJobs(this,D,start,odGrow);
    const n = D.n, o = this._odBufs[this._odFlip] = D.out;
    const skim = yield* skimLayoutGen(Z, start, o.dest, fn.hostZ, n, this.od);
    const BW = this.BW, ZW = this.ZW;
    if (!this.zoneBlock) this.zoneBlock = Int32Array.from({ length: this.Z }, function (_, z) { return (((z / ZW) | 0) >> 1) * BW + ((z % ZW) >> 1); });
    if (!skim.destRows) skim.destRows = yield* destinationRows(skim, this.zoneBlock, this.B);
    this.od = { hostZ: fn.hostZ, groups, localKm, outer, rebalance, facBonus, regions:this.zReg.slice(), skim: skim, start: start, dest: o.dest.subarray(0, n), t: o.t.map(function (a) { return a.subarray(0, n); }), tot: D.tot, F: F, NZ: NZ, key: fn.key };
    this.version++;
  };
  // 分步版本（月度处理中使用，避免单帧长时间停顿）。进行期间暂停实时求解与预测（见 step），
  // 使其不会读到新旧混合的小区/需求/路网状态；计算结果与一次性执行相同。
  Model.prototype.refreshCityGen = function* (C, sync) {
    this.refreshing = true;
    this.cancelPredict();
    try {
      yield* this.buildZonesGen(C);
      yield;
      // 需求线程计算期间，主线程按帧预算先做步行覆盖。接驳比例依赖新需求和道路，必须等两者就绪。
      const NC = C || this.net?.C, city = this.city;
      const overlap = !sync && NC?.stations?.length && !(typeof navigator !== 'undefined' && navigator.deviceMemory <= 2);
      let prep = null;
      const valid = () => !this.retired && prep.epoch === this.epoch && prep.year === this.year &&
        prep.fn === this.fn && prep.walk === city.walk && prep.version === city.version &&
        prep.legacy === this.legacyXfer && NC === (C || this.net?.C);
      try {
        for (const step of this.buildDemandGen(sync)) {
          if (step !== WAIT || !overlap || this.retired || interacting() || prep?.walked) {
            yield step;
            continue;
          }
          if (!prep) {
            prep = { epoch:this.epoch, year:this.year, fn:this.fn, walk:city.walk, version:city.version, legacy:this.legacyXfer };
            prep.gen = this.computeAccessGen(NC, prep);
          }
          if (!valid()) { yield step; continue; }
          if (prep.gen.next().done) { prep = null; yield step; continue; }
          yield;
        }
        if (this.city.roadVersion !== this.roadVer) {
          if (prep && !valid()) { prep.gen.return(); prep = null; }
          this.syncRoad();
          if (prep) prep.epoch = this.epoch;
          yield;
        }
        if (prep && !valid()) { prep.gen.return(); prep = null; }
        if (this.net || C) {
          const current = C || this.net.C;
          const acc = yield* (prep?.gen || this.computeAccessGen(current));
          yield;
          this.setNetwork(current, true, acc);
        }
      } finally { prep?.gen.return(); }
      this.gen = null;
    } finally {
      this.refreshing = false;
    }
  };

  // ---------------- 道路网络同步 ----------------
  Model.prototype.computeArcZones = function () {
    const road = this.road, city = this.city;
    const az = new Int16Array(road.nA);
    for (const L of road.links) {
      const m = L.pts[Math.floor(L.pts.length / 2)];
      const c = city.cellAt(m[0], m[1]);
      const z = c < 0 ? 0 : city.zoneOf(c);
      az[2 * L.id] = z; az[2 * L.id + 1] = z;
    }
    this.arcZone = az;
    // 月结按小区多次查拥堵。按原路段方向顺序建倒排表，保留每一项的累加顺序。
    const start = new Int32Array(this.Z + 1), arcs = new Int32Array(road.nA);
    for (const z of az) start[z+1]++;
    for (let i = 1; i < start.length; i++) start[i] += start[i-1];
    const cursor = start.slice();
    for (let a = 0; a < az.length; a++) arcs[cursor[az[a]]++] = a;
    this.zoneArcs = { start, arcs };
  };
  // Immutable road topology in a compact layout; keep connection order and Float64 costs.
  Model.prototype.prepareRoad = function () {
    const road = this.road, start = new Int32Array(this.Z + 1), zones = [], nodes = [], times = [], km = [];
    for (let z = 0; z < this.Z; z++) {
      const list = road.zoneConn[z] || [];
      if (list.length) zones.push(z);
      for (const c of list) { nodes.push(c.node); times.push(c.t); km.push(c.km); }
      start[z + 1] = nodes.length;
    }
    this.roadData = { start: start, zones: Int32Array.from(zones), nodes: Int32Array.from(nodes), times: Float64Array.from(times), km: Float64Array.from(km), arcKm: Float64Array.from(road.arcLen, function (v) { return v / 1000; }), uniqueKeys: new Set(road.links.map(function (L) { return L.key; })).size === road.links.length };
  };
  Model.prototype.syncRoad = function () {
    this.wake();
    this.results=null;
    const old = this.road, nw = this.city.car;
    // Preserve legacy state remapping even for identical graphs with duplicate link keys.
    if (old === nw && this.roadData.uniqueKeys) { this.roadVer = this.city.roadVersion; this.version++; return; }
    const map = new Map();
    old.links.forEach(function (L) { map.set(L.key, L); });
    // 一次建好方向索引，工作日、周末和各时段共用。新路的流量为零，时间取自由流。
    const src = new Int32Array(nw.nA).fill(-1);
    for (const L of nw.links) {
      const o = map.get(L.key);
      if (!o) continue;
      const i = 2 * L.id, a = 2 * o.id + +(o.verts[0] !== L.verts[0]);
      src[i] = a; src[i+1] = a ^ 1;
    }
    const remap = function (arr, times) {
      const out = new Float32Array(nw.nA);
      for (let a = 0; a < src.length; a++) {
        if (src[a] >= 0) out[a] = arr[src[a]];
        else if (times) out[a] = nw.arcT0[a];
      }
      return out;
    };
    for (const dt of DT) {
      for (const P of this.ctxs[dt].per) {
        if (!P) continue;
        P.arcVol = remap(P.arcVol, false);
        P.arcTime = remap(P.arcTime, true);
        if (P.skimTime) P.skimTime = remap(P.skimTime, true);
      }
    }
    this.road = nw; this.roadVer = this.city.roadVersion;
    this.prepareRoad();
    this.computeArcZones();
    this.version++;
  };

  // ---------------- 地铁网络与步行接驳 ----------------
  // 停运时按步行网重新合并运营站的服务范围。最近站停运但仍能步行到另一站的地块保留。
  Model.prototype.serviceCoverage = function (acc, open) {
    const covered = new Uint8Array(this.city.N), zCov = acc.zCov.slice();
    for (let i = 0; i < open.length; i++) if (open[i]) {
      for (const c of acc.stationCells[i]) covered[c] = 1;
    }
    for (let z = 0; z < zCov.length; z++) {
      if (!zCov[z]) continue;
      if (z >= this.Z) {
        if (!acc.zl[z]?.some(a => open[a.s])) zCov[z] = 0;
        continue;
      }
      let n = 0, total = 0;
      for (const c of this.zoneCells[z]) {
        const w = this.city.pop[c] + this.city.jobs[c];
        total += w;
        if (covered[c]) n += w;
      }
      zCov[z] = total > 0 ? n / total : 0;
    }
    return { covered, zCov };
  };
  // 小区与重要设施节点的接驳表：可步行到达的车站（最多 ACC_MAX 个，v2.9 由 4 个增至 6 个）、覆盖比例与平均步行时间
  const ACC_MAX = 6;   // 接驳组合缓存按每端 3 位编码（a << 3 | b），不能超过 8
  // 分步执行（v2.5 性能）：月结时每处理一批车站让出主线程；结果与一次算完相同
  Model.prototype.computeAccess = function (C) { const it = this.computeAccessGen(C); let r = it.next(); while (!r.done) r = it.next(); return r.value; };
  Model.prototype.computeAccessGen = function* (C, prep) {
    const city = this.city, walk = city.walk, VW = city.VW, N = C.stations.length;
    const maxM = CFG.walk.maxAccessM, xferM = CFG.walk.transferMaxM, extra = CFG.walk.cellExtraM, mpm = CFG.walk.mPerMin;
    const nC = city.N, Z = this.Z, fn = this.fn, F = fn ? fn.F : 0, NZ = Z + F;
    const cellWalk = new Float32Array(nC).fill(Infinity), cellStation = new Int32Array(nC).fill(-1);
    const dist = this._wdist || (this._wdist = new Float64Array(city.V).fill(INF));
    if (dist.length !== city.V) { this._wdist = new Float64Array(city.V).fill(INF); }
    const D_ = this._wdist;
    if (this._wpred?.length !== city.V) this._wpred = new Int32Array(city.V);
    const pred = this._wpred;
    const touched = [];
    const heap = this.heap;
    const zMap = new Map(), fMap = new Map(), eMap = new Map();
    const cellFac = fn ? fn.cellFac : null, ringFac = fn ? fn.ringFac : null;
    const stationCells = Array.from({length:N}, () => []);
    const urbanWalk=Array.from({length:N},()=>[]);
    const trees = [], accessible = new Uint8Array(N), catchPop = new Float32Array(N), transfers = [];
    const limit = Math.max(1500, Math.max(maxM, xferM) + 200);
    const treeRules = maxM + ':' + xferM + ':' + CFG.CELL_M;
    if (this._treeWalk !== walk || this._treeRules !== treeRules) { this._treeWalk = walk; this._treeRules = treeRules; this._walkTrees = new Map(); }
    const treeCache = this._walkTrees;
    const stJ=C.stJ, JC=stJ && CM.Juris?.sideRules?.(this.year) ? CM.Juris.cells(city) : null;
    for (let k = 0; k < N; k++) {
      if ((k & (prep ? 3 : 15)) === (prep ? 3 : 15)) yield;
      const st = C.stations[k];
      trees.push(null);
      const c0 = city.cellAt(st.x, st.y);
      if (c0 < 0) continue;
      const ci = c0 % city.W, cj = (c0 / city.W) | 0;
      heap.clear(); touched.length = 0;
      // 线路可复用编译结果，出入口仍需跟随步行图和设施开闭刷新。
      if(C.stationFlow?.[k]&&C.net&&st.design)CM.StationFlow.refreshDoors?.(C,k,city);
      const design = C.stationFlow?.[k], doors = design ? new Map() : null;
      const treeKey = st.x + ':' + st.y + (design ? ':' + JSON.stringify(design.plan.exits) : '');
      const cachedTree = treeCache.get(treeKey);
      if (cachedTree) {
        treeCache.delete(treeKey); treeCache.set(treeKey,cachedTree);
        trees[k] = cachedTree.tree; accessible[k] = 1;
        for (let q = 0; q < cachedTree.tree.verts.length; q++) { const v = cachedTree.tree.verts[q]; touched.push(v); D_[v] = cachedTree.exact[q]; }
      } else {
        if (design) {
          // 多源最短路，车站中心不再充当额外出入口。只保留最终成为树根的出入口。
          const entries = design.exits.some(p=>p.connected) ? design.exits : CM.StationFlow.seedDoors(city, st, design.plan);
          for (const p of entries) for (const {v,d} of p.near) if (d < D_[v]) {
            if (D_[v] >= INF) touched.push(v);
            D_[v] = d; pred[v] = -1; heap.push(d,v);
            doors.set(v,{x:p.x,y:p.y,name:p.name,walk:p.walk});
          }
        } else {
          const corners = [cj * VW + ci, cj * VW + ci + 1, (cj + 1) * VW + ci, (cj + 1) * VW + ci + 1];
          for (const v of corners) {
            if (walk.deg[v] === 0) continue;
            const d0 = U.dist(st.x, st.y, city.vx[v], city.vy[v]) * CFG.CELL_M;
            if (d0 < D_[v] && (walk.access || !city.crossesRiver(st.x,st.y,city.vx[v],city.vy[v]))) { if (D_[v] >= INF) touched.push(v); D_[v] = d0; pred[v] = -1; heap.push(d0, v); }
          }
          // 车站所在格四角都不通步行（四周是快速路、没有街道的地块）：出入口接到 2 格内最近的步行路口，路程按直线 × 1.3（v2.9 玩家反馈：
          // 车站明明在运营，进站人数却是 0）
          if (!heap.n) for (let j = Math.max(0, cj - 2); j <= Math.min(city.H, cj + 3); j++) for (let i = Math.max(0, ci - 2); i <= Math.min(city.W, ci + 3); i++) {
            const v = j * VW + i; if (walk.deg[v] === 0) continue;
            const x = city.vx[v], y = city.vy[v], distance = U.dist(st.x, st.y, x, y);
            const d0 = distance * CFG.CELL_M * 1.3;
            if (distance > 2 || d0 > maxM * 0.5 || d0 >= D_[v]) continue;
            // 不用直线接驳跨过水面，跨河步行继续走实际步行网。
            if (!city.crossesRiver(st.x,st.y,x,y)) { if (D_[v] >= INF) touched.push(v); D_[v] = d0; pred[v] = -1; heap.push(d0, v); }
          }
        }
        if (!heap.n) continue;
        accessible[k] = 1;
        while (heap.n) {
          const u = heap.pop(), du = heap.lastKey;
          if (du > D_[u]) continue;
          for (let e = walk.start[u]; e < walk.start[u + 1]; e++) {
            const v = walk.to[e], nd = du + walk.len[e];
            if (nd < D_[v] && nd <= limit) {
              if (D_[v] >= INF) touched.push(v);
              D_[v] = nd; pred[v] = u; heap.push(nd, v);
            }
          }
        }
        // 行人路径树（未通车站也保留，用于详情中的“接入线路后的潜在覆盖”）
        const tv = Int32Array.from(touched), td = new Float32Array(tv.length), tp = new Int32Array(tv.length);
        for (let q = 0; q < tv.length; q++) { td[q] = D_[tv[q]]; tp[q] = pred[tv[q]]; }
        trees[k] = { verts: tv, dist: td, pred: tp };
        if (doors) {
          for (const v of doors.keys()) if (pred[v] !== -1) doors.delete(v);
          trees[k].doors = doors;
        }
        const exact = new Float64Array(tv.length);
        for (let q = 0; q < tv.length; q++) exact[q] = D_[tv[q]];
        // 上限须高于大型线网的车站数（v2.3）：原先 512，六百多座车站时每次改线都清空重算全部步行树
        // 撤销和移动单站时淘汰旧树，避免一次清空让整条线路重新寻路。
        while (treeCache.size >= Math.max(256, N * 2)) treeCache.delete(treeCache.keys().next().value);
        treeCache.set(treeKey, { tree: trees[k], exact: exact });
      }
      // 只有接入运营线路的车站提供服务：未通车站不计覆盖、不参与接驳与站外换乘
      if (C.serviced && !C.serviced[k]) { for (const v of touched) D_[v] = INF; continue; }
      // 用与自定义车站出口相同的步行最短路树，不额外搜索。每站到同一设施只留最短入口。
      if(fn?.gateIndex?.size)for(const v of touched){
        const entries=fn.gateIndex.get(v);
        if(!entries)continue;
        for(const {k:f,walk} of entries){
          const d=D_[v]+walk;
          if(d>maxM || (JC && stJ[k]!==CM.Juris.at(city,fn.list[f].x,fn.list[f].y)))continue;
          let m=eMap.get(f);if(!m){m=new Map();eMap.set(f,m);}
          if(d<(m.get(k)??INF))m.set(k,d);
        }
      }
      // 覆盖格
      const reach = design ? 6 + Math.ceil(300/CFG.CELL_M) : 6;
      for (let j = Math.max(0, cj - reach); j <= Math.min(city.H - 1, cj + reach); j++) {
        for (let i = Math.max(0, ci - reach); i <= Math.min(city.W - 1, ci + reach); i++) {
          const v0 = j * VW + i;
          const cd = Math.min(D_[v0], D_[v0 + 1], D_[v0 + VW], D_[v0 + VW + 1]) + extra;
          const c = j * city.W + i;
          if (cd<=1500) urbanWalk[k].push(c,cd);
          if (cd > maxM) continue;
          stationCells[k].push(c);
          if (cd < cellWalk[c]) { cellWalk[c] = cd; cellStation[c] = k; }
          // 重要设施的场地格：按格计（设施本身可能没有居住人口）
          const fl = cellFac && cellFac.get(c);
          if (fl) for (const f of fl) { if(fn.gated?.[f])continue; let m = fMap.get(f); if (!m) { m = new Map(); fMap.set(f, m); } const e = m.get(k) || [0, 0]; e[0] += 1; e[1] += cd; m.set(k, e); }
          const rl = ringFac && ringFac.get(c);
          if (rl) for (const f of rl) { let m = eMap.get(f); if (!m) { m = new Map(); eMap.set(f, m); } const d0 = m.get(k); if (d0 === undefined || cd < d0) m.set(k, cd); }
          const w = city.pop[c] + city.jobs[c];
          if (w <= 0) continue;
          if (cd <= 750) catchPop[k] += city.pop[c] + city.jobs[c];
          const z = city.zoneOf(c);
          let m = zMap.get(z); if (!m) { m = new Map(); zMap.set(z, m); }
          const e = m.get(k) || [0, 0]; e[0] += w; e[1] += w * cd; m.set(k, e);
        }
      }
      // 站外换乘：v3.7 起取消自动连通，换乘要玩家自建通道（见下方 C.links）。只在旧档迁移时（legacyXfer）按原规则临时连上，
      // 算出这些站对的换乘客流后补成通道（见 Game.migrateLegacyXfer）
      if (this.legacyXfer) for (let m2 = 0; m2 < N; m2++) {
        if (m2 === k || (C.serviced && !C.serviced[m2])) continue;
        const s2 = C.stations[m2];
        if (U.dist(st.x, st.y, s2.x, s2.y) * CFG.CELL_M > xferM + 150) continue;
        const c2 = city.cellAt(s2.x, s2.y); if (c2 < 0) continue;
        const i2 = c2 % city.W, j2 = (c2 / city.W) | 0;
        let best = INF;
        for (const v of [j2 * VW + i2, j2 * VW + i2 + 1, (j2 + 1) * VW + i2, (j2 + 1) * VW + i2 + 1]) {
          if (D_[v] >= INF) continue;
          const dd = D_[v] + U.dist(s2.x, s2.y, city.vx[v], city.vy[v]) * CFG.CELL_M;
          if (dd < best) best = dd;
        }
        if (best <= xferM) transfers.push({ a: k, b: m2, m: best, legacy: true });
      }
      for (const v of touched) D_[v] = INF;
    }
    if (C.stJ) for (const t of CM.Juris.portLinks(C, C.stJ, this.year, C.serviced)) transfers.push(t);
    // 换乘通道（v3.7）：两端都通车的通道，两个方向各一条；link 为 C.links 的下标（求解器按付费区内换乘处理，见 buildMetro）
    (C.links || []).forEach(function (L, i) {
      if (C.serviced && (!C.serviced[L.a] || !C.serviced[L.b])) return;
      transfers.push({ a: L.a, b: L.b, m: L.m, t: L.t, link: i }, { a: L.b, b: L.a, m: L.m, t: L.t, link: i });
    });
    if (prep) prep.walked = true;
    yield;
    // 背景交通接驳（v2.9）：车站旁有运营中的铁路站或码头时吸引力更高，感知步行时间缩短，更多人来这里坐地铁（见 BgNet.links）
    const bgLinks = CM.BgNet ? CM.BgNet.links(this.year, C, city) : null, wOf = function (w, s) { return bgLinks ? Math.max(0.2, w - bgLinks.bonus[s]) : w; };
    // 小区接驳表（下标 0…Z−1 为小区，Z…Z+F−1 为重要设施）
    const zl = new Array(NZ).fill(null), zCov = new Float32Array(NZ), zWalk = new Float32Array(NZ);
    // 按住处选站（v3.7）：小区里每一格的人先记到步行最近的车站（own：该站是最近站的那部分人占小区已覆盖人口的比例）；
    // 选站时以 own + stPrior × share 为底数，再按方便程度分摊（见 odOrigin）。接驳表先保留各自有住户的车站，再按步行时间补满，
    // 在线网很密、车站未入选任何小区时，仍保留有实际步行覆盖的车站。
    const stPrior = CFG.choice.stPrior != null ? CFG.choice.stPrior : 0.3, ownW = new Map();
    const zoneTotal = new Float64Array(Z);
    for (let z = 0; z < Z; z++) {
      let tot = 0, cov = 0, wsum = 0;
      ownW.clear();
      for (const c of this.zoneCells[z]) {
        const w = city.pop[c] + city.jobs[c];
        tot += w;
        if (cellWalk[c] <= maxM) { cov += w; wsum += w * cellWalk[c]; if (w > 0) { const s = cellStation[c]; ownW.set(s, (ownW.get(s) || 0) + w); } }
      }
      zoneTotal[z] = tot;
      zCov[z] = tot > 0 ? cov / tot : 0;
      zWalk[z] = cov > 0 ? wsum / cov / mpm : 0;
      const m = zMap.get(z);
      if (m && zCov[z] > 0) {
        const arr = [];
        m.forEach(function (e, s) { const own = cov > 0 ? (ownW.get(s) || 0) / cov : 0, share = e[0] / Math.max(1, tot); arr.push({ s: s, w: wOf(e[1] / e[0] / mpm, s), share: share, own: own, p: own + stPrior * share }); });
        arr.sort(function (a, b) { return a.w - b.w; });
        let pick = arr;
        if (arr.length > ACC_MAX) {
          const mine = arr.filter(function (a) { return a.own > 0; }).sort(function (a, b) { return b.own - a.own; }).slice(0, ACC_MAX), keep = new Set(mine);
          for (const a of arr) { if (keep.size >= ACC_MAX) break; keep.add(a); }
          pick = arr.filter(function (a) { return keep.has(a); });
        }
        zl[z] = pick;
      }
    }
    // 如果一座站在所覆盖的小区都排在第六名以后，给它保留一个有步行需求的入口，
    // 同时保住最近站和任何只在一个小区入选的站。背景铁路和渡轮加成也用于这项候选。
    const accessCount = new Uint32Array(N), fallback = new Array(N);
    for (let z = 0; z < Z; z++) if (zl[z]) for (const a of zl[z]) accessCount[a.s]++;
    zMap.forEach(function (row, z) {
      if (!zl[z]) return;
      row.forEach(function (e, s) {
        if (!accessCount[s] && (!fallback[s] || e[0] > fallback[s].pop)) fallback[s] = { z, pop: e[0], min: e[1] / e[0] / mpm };
      });
    });
    for (let s = 0; s < N; s++) {
      const a = fallback[s];
      if (!a || accessCount[s]) continue;
      const list = zl[a.z];
      const slot = list.length < ACC_MAX ? list.length : list.findLastIndex(e => !e.own && accessCount[e.s] > 1);
      if (slot < 0) continue;
      if (slot < list.length) accessCount[list[slot].s]--;
      const share = a.pop / Math.max(1, zoneTotal[a.z]);
      list[slot] = { s, w: wOf(a.min, s), share, own: 0, p: stPrior * share };
      accessCount[s]++;
      list.sort((a, b) => a.w - b.w);
    }
    // 无街道入口和原有景区地下站不经过道路节点，同样只保留同站到同一场地的最短路径。
    const offRoad=[],shortIndex=fn?.shortIndex;
    let indoor;
    const connectSite=(k,s,d)=>{
      if(d<0||d>maxM)return;
      const f=fn.list[k];
      if(JC&&stJ[s]!==CM.Juris.at(city,f.x,f.y))return;
      let links=eMap.get(k);
      if(!links)eMap.set(k,links=new Map());
      if(d<(links.get(s)??INF))links.set(s,d);
    };
    const shortDoor=(s,p)=>{
      if(p.directOnly){
        const k=fn.siteById.get(p.direct.id);
        if(k>=0)connectSite(k,s,p.direct.walk);
        // 站口提示取最近一个目的地，运营时同一出口也能服务相邻的其他设施。
      }
      const nearby=CM.Fac.shortSites(shortIndex,p.x,p.y);
      if(nearby)for(const k of nearby){
        if(p.directOnly && fn.list[k].id===p.direct.id)continue;
        connectSite(k,s,CM.Fac.entryWalk(city,fn.shortEntries[k],p.x,p.y,true));
      }
    };
    for(let s=0;s<N;s++){
      if(C.serviced&&!C.serviced[s])continue;
      const st=C.stations[s],custom=C.stationFlow?.[s];
      // 站厅直接接入目的地，不经街道路口。先单独保留，避免阻断常规入口回退。
      if(F&&st.design?.hubs?.length)CM.HubLinks.access(city,st,this.year,fn,custom,(k,w,key)=>{
        indoor??=new Map();
        if(!indoor.has(k))indoor.set(k,new Map());
        const links=indoor.get(k);if(w<(links.get(s)?.w??INF))links.set(s,{w,key});
      });
      if(!accessible[s]&&!custom?.doors?.some(p=>p.directOnly))offRoad.push(s);
      if(shortIndex?.size){
        if(custom){for(const door of custom.streetDoors||(custom.doors.length?custom.doors:custom.exits))shortDoor(s,door);}
        else shortDoor(s,st);
      }
      // 保留原有地下景区站的服务范围，重新设计时也只使用有效站口。
      const host=F&&CM.Fac.scenicHost?.(city,st);
      if(!host)continue;
      const k=fn.siteById.get(host.id);
      if(k<0||!fn.entriesBySite?.[k])continue;
      const sources=custom?(custom.streetDoors||(custom.doors.length?custom.doors:custom.exits)):[st];
      for(const p of sources)if(!p.directOnly)connectSite(k,s,CM.Fac.scenicWalk(city,host,p.x,p.y));
    }
    for (let k = 0; k < F; k++) {
      if(fn.venues?.has(k))continue;
      const cs = fn.cells[k], n = Math.max(1, cs.length);
      let cov = 0, wsum = 0;
      if(!fn.gated?.[k])for (const c of cs) if (cellWalk[c] <= maxM) { cov++; wsum += cellWalk[c]; }
      zCov[Z + k] = cov / n; zWalk[Z + k] = cov > 0 ? wsum / cov / mpm : 0;
      const m = fMap.get(k);
      if (m && cov > 0) {
        const arr = [];
        m.forEach(function (e, s) { arr.push({ s: s, w: wOf(e[1] / e[0] / mpm, s), share: e[0] / n }); });
        arr.sort(function (a, b) { return a.w - b.w; });
        zl[Z + k] = arr.slice(0, ACC_MAX);
      }
      // 按出入口（场地边缘）计：能步行到达边缘的车站服务全部到访者，步行时间 = 到边缘 + 场内步行
      let em = eMap.get(k);
      // 地图外设施的接驳点、接驳口附近的车站：与 Fac.extLink 同一口径，周围没有路也能接驳，路程按直线 × 1.35 计
      const fExt = fn.list[k];
      if (fExt.ext && !fExt.ext.gate) for (let s = 0; s < N; s++) {
        if ((C.serviced && !C.serviced[s]) || (em && em.has(s))) continue;
        const dc = CM.Fac.extNear(fExt, C.stations[s]);
        if (dc < 0) continue;
        if (!em) { em = new Map(); eMap.set(k, em); }
        em.set(s, Math.max(60, dc * CFG.CELL_M * 1.35));
      }
      // 步行网络没有通到场地（填海地、无街道的园区）时：直线距离 × 1.35 的绕行系数，不跨越水面，且在步行上限的八成以内。
      // 车站自己周围没有路时同样按这条算（玩家反馈：新站就在设施旁边，却因为附近没有人行道接不上；别的车站能走到时也不例外）
      if (!fExt.ext) {
        const f = fExt, none = !em || !em.size;
        const entries=fn.entriesBySite?.[k];
        if(entries&&!entries.length&&!em&&!indoor?.has(k))continue;
        const sparse=!none||fn.gated?.[k];
        const count=sparse?offRoad.length:N;
        for (let i=0;i<count;i++) {
          const s=sparse?offRoad[i]:i;
          if ((C.serviced && !C.serviced[s]) || em?.has(s) || (JC && stJ[s]!==CM.Juris.at(city,f.x,f.y))) continue;
          const st = C.stations[s], custom = C.stationFlow?.[s];
          let d = custom ? -1 : entries ? CM.Fac.entryWalk(city,entries,st.x,st.y,accessible[s]) : CM.Fac.localWalk(city,f,fn.cells[k],st.x,st.y);
          if (custom) for (const door of custom.streetDoors||(custom.doors.length?custom.doors:custom.exits)) {
            if(door.directOnly)continue;
            const m = entries ? CM.Fac.entryWalk(city,entries,door.x,door.y,accessible[s]) : CM.Fac.localWalk(city,f,fn.cells[k],door.x,door.y);
            if (m >= 0 && (d < 0 || m < d)) d = m;
          }
          if (d < 0) continue;
          if (!em) { em = new Map(); eMap.set(k, em); }
          em.set(s,d);
        }
      }
      const links=indoor?.get(k);
      if (em?.size||links) {
        const arr = [], inn = fn.inner[k] + fn.reach[k];
        em?.forEach(function (d, s) { arr.push({ s: s, w: wOf((d + inn) / mpm, s), share: 1 }); });
        if(links){
          const outside=em?.size?arr:(zl[Z+k]||[]);
          if(outside!==arr)arr.push(...outside);
          for(const [s,{w,key}] of links){
            const prior=arr.find(a=>a.s===s);
            if(!prior)arr.push({s,w,share:1,indoor:key});
            else if(w<prior.w)Object.assign(prior,{w,share:1,indoor:key});
          }
        }
        arr.sort(function (a, b) { return a.w - b.w; });
        zl[Z + k] = arr.slice(0, ACC_MAX); zCov[Z + k] = 1; zWalk[Z + k] = arr[0].w;
      }
    }
    // 地图外设施的接驳口（v2.1）：在地图边缘接驳口建成并接入线路的车站，直接服务该设施的全部接驳出行（步行约 1 分钟）
    if (fn && CM.Fac) for (let k = 0; k < F; k++) {
      const f = fn.list[k]; if (!f.ext) continue;
      if (f.ext.gate) {
        const entries = CM.Fac.gateStations(f, C).slice(0, ACC_MAX), walk = 1 + this.crossMin(f);
        zCov[Z + k] = entries.length ? 1 : 0;
        zWalk[Z + k] = entries.length ? 1 : 0;
        zl[Z + k] = entries.length ? entries.map(function (e) { return { s: e.i, w: walk, share: 1 }; }) : null;
        continue;
      }
      const link = CM.Fac.extLink(f, { compiled: C });
      if (link && link.portal) {
        zCov[Z + k] = 1; zWalk[Z + k] = 1; zl[Z + k] = [{ s: link.i, w: 1 + this.crossMin(f), share: 1 }];
      }
    }
    // 场地可达不代表城市路网可达。此处才更新站点状态，不创建步行树或小区覆盖。
    for(let k=0;k<F;k++){
      const host=fn.venues?.get(k),z=Z+k;
      if(host!=null){zl[z]=zl[Z+host];zCov[z]=zCov[Z+host];zWalk[z]=zWalk[Z+host];}
      if(zl[z])for(const a of zl[z])accessible[a.s]=1;
    }
    // 接驳车辆在道路图上行驶。车站经步行树接入真实路口，小区沿用道路分配的出入口；
    // 多源最短路在每个路口只保留三座候选站，不生成全量小区 × 车站矩阵。
    const zFeedS = new Int32Array(Z).fill(-1), zFeedD = new Float32Array(Z);
    const road = this.road, native = road?.nativePhase != null, n = road?.nN || 0;
    const FD = CFG.choice.feeder, PR = CFG.choice.parkRide;
    const bikeMax = FD?.km || 4, busMax = Math.max(8, bikeMax), carMax = Math.max(12, PR?.km || 0);
    const reach = Math.max(busMax, carMax), era = Math.max(0, Math.min(1, (this.year - 1900) / 90));
    const stationRoads = Array.from({ length: N }, () => []);
    const fast = new Float32Array(N), seeds = [];
    const byPoint = new Map(), pointKey = (x, y) => Math.round(y * 1000) * 2000000 + Math.round(x * 1000);
    // 原生地图的道路节点、步行节点编号互相独立，只能通过真实的地面端点连接。
    if (native && N) for (const L of road.links) {
      if (L.bridge || L.tunnel || L.cls >= 4) continue;
      const a = L.pts[0], b = L.pts[L.pts.length - 1];
      byPoint.set(pointKey(a[0], a[1]), L.a); byPoint.set(pointKey(b[0], b[1]), L.b);
    }
    for (let s = 0; n && s < N; s++) {
      const tree = trees[s]; if (!tree || (C.serviced && !C.serviced[s])) continue;
      // 给快车停靠站稍大的候选范围。最终选站仍取实际列车时间、换乘与票价。
      for (const r of C.stationRoutes?.[s] || []) {
        const line = C.routes[r];
        if (line && (line.skipped > 0 || line.kmh >= 110)) fast[s] = 900;
      }
      const ends = [];
      for (let j = 0; j < tree.verts.length; j++) {
        const v = tree.verts[j], m = tree.dist[j]; if (m > 850) continue;
        const u = native ? byPoint.get(pointKey(city.vx[v], city.vy[v])) : road.vertNode[v];
        if (u == null || u < 0 || u >= n) continue;
        ends.push({ u, m, s });
      }
      ends.sort((a, b) => a.m - b.m || a.u - b.u);
      for (let j = 0; j < Math.min(3, ends.length); j++) {
        seeds.push(ends[j]);
        stationRoads[s].push({ node: ends[j].u, km: ends[j].m / 1000 });
      }
    }
    const zoneSide = C.stJ && CM.Juris?.sideRules?.(this.year) ? CM.Juris.nodes(this) : null;
    // 缓存的是道路节点至车站的方向和距离。只认同一张路网和逐项一致的有序起点。
    // 票价、人口、时段、跨境限制以及设施所属小区不进入缓存，每次仍用当前数据。
    let paths = this._feederPaths;
    if (!paths || paths.road !== road || paths.reach !== reach || paths.N !== N ||
        paths.seeds.length !== seeds.length || seeds.some((v,i) => {
          const old = paths.seeds[i];
          return v.u !== old.u || v.s !== old.s || v.m !== old.m || fast[v.s] !== paths.fast[v.s];
        })) paths = this._feederPaths = { road, reach, seeds, fast, N };
    function* search(reverse) {
      const perimeter = new U.Heap(2048);
      // 原生图可能有单行道。进站用反向边、出站用正向边；旧图的双向距离相同。
      let head = road.outStart, edges = road.outArc, to = road.arcTo;
      if (reverse) {
        head = new Int32Array(n + 1); edges = new Int32Array(road.nA); to = road.arcFrom;
        for (const v of road.arcTo) head[v + 1]++;
        for (let u = 1; u <= n; u++) head[u] += head[u - 1];
        const next = head.slice();
        for (let a = 0; a < road.nA; a++) edges[next[road.arcTo[a]]++] = a;
      }
      const at = new Int32Array(3 * n).fill(-1), meters = new Float32Array(3 * n);
      const radix = n * N <= 2147483647 ? n : 0;
      // 大图超过堆的 Int32 编码范围时，改用活动标签索引。
      const labels = [], free = [];
      function push(m, u, s) {
        if (radix) { perimeter.push(m, s * n + u); return; }
        const i = free.length ? free.pop() : labels.length; labels[i] = { u, s }; perimeter.push(m, i);
      }
      for (const entry of seeds) push(entry.m - fast[entry.s], entry.u, entry.s);
      let iter = 0;
      while (perimeter.n) {
        if ((++iter & 4095) === 0) yield;
        const id = perimeter.pop(), w = perimeter.lastKey;
        const s = radix ? (id / n) | 0 : labels[id].s, u = radix ? id % n : labels[id].u;
        if (!radix) free.push(id);
        const p = u * 3;
        if (at[p + 2] >= 0 || at[p] === s || at[p + 1] === s) continue;
        const k = at[p] < 0 ? p : at[p + 1] < 0 ? p + 1 : p + 2;
        at[k] = s; meters[k] = w + fast[s];
        for (let j = head[u]; j < head[u + 1]; j++) {
          const a = edges[j], v = to[a], nd = w + road.arcLen[a], t = 3 * v;
          if (nd + fast[s] < reach * 1000 && at[t + 2] < 0 && at[t] !== s && at[t + 1] !== s) push(nd, v, s);
        }
      }
      return { at, meters };
    }
    function* connect(reverse) {
      const result = Array.from({ length: NZ }, () => []);
      if (!seeds.length) return result;
      const key = reverse ? 'inbound' : 'outbound';

      const { at, meters } = paths[key] || (paths[key] = yield* search(reverse));
      const scores = new Map();
      for (let z = 0; z < NZ; z++) {
        let links;
        if ((z & 511) === 511) yield;
        if(z<Z)links=road.zoneConn[z];
        else {
          const f=fn.list[z-Z];
          if(f.ext?.gate || f.intercity)continue;
          links=fn.gateRoads?.[z-Z];
          if(!links){result[z]=result[fn.hostZ[z]];continue;}
        }
        scores.clear();
        for (const c of links || []) for (let k = c.node * 3; k < c.node * 3 + 3; k++) {
          const s = at[k]; if (s < 0) break;
          if (zoneSide && C.stJ[s] !== zoneSide[z]) continue;
          const km = Math.max(.25, c.km + meters[k] / 1000);
          if (km < reach && km < (scores.get(s) ?? INF)) scores.set(s, km);
        }
        const list = result[z];
        // 车站接驳为一程短线，独立计候车与进站，不套用全程公交的两端步行和换乘。
        const outer = z < Z ? this.od?.outer?.[z] || 0 : 0;
        const feedWait = (FD?.min ?? 8) - 1 + 2 * outer;
        const feedPace = (FD?.perKm ?? 3) + .1 - .45 * outer;
        for (const [s, km] of scores) {
          const bikeMin = 3 + 4.3 * km, busMin = feedWait + feedPace * km;
          const carMin = (PR?.min ?? 7) + (PR?.perKm ?? 2.3) * km;
          const decay = lim => Math.min(1, Math.max(0, (lim - km) / Math.max(.5, lim - 1)));
          const b = .48 * (this.year < 1880 ? 0 : 1) * decay(bikeMax);
          const t = (.45 + .29 * era) * decay(busMax);
          const a = era * (PR ? PR.k * 1.6 : .21) * decay(carMax);
          const total = b + t + a; if (!(total > 0)) continue;
          const bike = b / total, bus = t / total, car = a / total;
          const min = bike * bikeMin + bus * busMin + car * carMin;
          const g = min + bike * 1.5 + bus * 3 + car * 4;
          // 密度越低，居民越愿意先坐公交、骑车或停车换乘。接驳半径和道路限制不变。
          const share = Math.min(.78, total * (FD?.k ?? .45)*(1+.10*outer*(this.od?.rebalance??1)));
          list.push({ s, km, bike, bus, car, bikeMin, busMin, carMin, min, g, share });
        }
        list.sort((a, b) => (a.km - b.km) * 1000 + fast[b.s] - fast[a.s] || a.s - b.s);
        if (list.length > 3) list.length = 3;
      }
      return result;
    }
    const feeders = yield* connect.call(this, native);
    const egress = native ? yield* connect.call(this, false) : feeders;
    for (let z = 0; z < Z; z++) for (const e of feeders[z]) {
      if (zFeedS[z] < 0 || e.km < zFeedD[z]) { zFeedS[z] = e.s; zFeedD[z] = e.km; }
    }
    // 人口覆盖率
    let pc = 0, pt = 0;
    for (let c = 0; c < nC; c++) { pt += city.pop[c]; if (cellWalk[c] <= maxM) pc += city.pop[c]; }
    return { urbanWalk, stationCells, cellWalk: cellWalk, cellStation: cellStation, zl: zl, zCov: zCov, zWalk: zWalk, trees: trees, accessible: accessible, catchPop: catchPop, transfers: transfers, coverage: pt > 0 ? pc / pt : 0, zFeedS: zFeedS, zFeedD: zFeedD, feeders, egress, stationRoads, NZ: NZ, facKey: fn ? fn.key : '', bgLinks: bgLinks };
  };

  // 区间车的候车边代表「这段路先来先上」，全程车的候车边仍供越过折返点的乘客使用。
  // 仅当另一班车沿同一走向、依次停靠余下各站直到本交路终点时才并班。
  // 从两端各匹配一次，跳站即止。只在编网时比较同一基础路线上的交路。
  function sharedDepartures(routes) {
    const groups = new Map(), byRoute = [];
    for (const rt of routes) if (rt.svc) {
      let group = groups.get(rt.baseId);
      if (!group) groups.set(rt.baseId, group = [rt.baseId]);
      group.push(rt.id);
    }
    for (const group of groups.values()) for (const o of group) {
      const other = routes[o].stIdx, pos = new Map();
      for (let j = 0; j < other.length; j++) pos.set(other[j], j);
      for (const r of group) {
        if (r === o) continue;
        const rt = routes[r], stops = rt.stIdx, n = stops.length;
        const add = (k, dir) => {
          const stations = byRoute[r] ??= [];
          const pair = stations[k] ??= [[], []];
          pair[dir].push(o);
        };
        if (rt.loop) {
          // 环线跳站交路无折返点，只有整圈停站相同才能在任一站并班。
          if (other.length === n && stops.every((s, k) => other[k] === s)) {
            for (let k = 0; k < n; k++) { add(k, 0); add(k, 1); }
          }
          continue;
        }
        let end = pos.get(stops[n - 1]), start = pos.get(stops[0]);
        if (end != null) for (let k = n - 2; k >= 0 && other[--end] === stops[k]; k--) add(k, 0);
        if (start != null) for (let k = 1; k < n && other[++start] === stops[k]; k++) add(k, 1);
      }
    }
    return byRoute;
  }

  // 只为同一实际走向的快慢车编译接续。用全程站序比对，不按同名站、线路颜色或共轨判断。
  function relayStops(C,departures) {
    if(!C.routes.some(r=>r.svc && r.skipped>0))return null;
    const groups=new Map(), byStation=new Map();
    for(const r of C.routes)if(r.svc && !r.div && !r.jFix){
      const base=C.routes[r.baseId];
      if(!base || base.lineId!==r.lineId || base.svc || base.loop!==r.loop || base.j!==r.j)continue;
      let group=groups.get(base);
      if(!group)groups.set(base,group=[base]);
      group.push(r);
    }
    for(const [base,group] of groups){
      if(!group.some(r=>r.skipped>0))continue;
      const n=base.stIdx.length, pos=new Map(base.stIdx.map((s,k)=>[s,k]));
      if(pos.size!==n)continue;
      const stops=new Map();
      for(const r of group){
        const seq=r.stIdx.map(s=>pos.get(s));
        if(seq.some((v,k)=>v==null || k && v<=seq[k-1]))continue;
        for(let k=0;k<seq.length;k++){
          const s=r.stIdx[k],prev=k?seq[k-1]:r.loop?seq.at(-1)-n:null,next=k+1<seq.length?seq[k+1]:r.loop?seq[0]+n:null;
          let list=stops.get(s);if(!list)stops.set(s,list=[]);
          list.push({r:r.id,k,prev,next});
        }
      }
      for(const [s,list] of stops){
        if(list.length<2)continue;
        const i=pos.get(s);
        for(const a of list)for(const b of list){
          if(a.r===b.r)continue;
          for(let dir=0;dir<2;dir++){
            const back=dir?a.next:a.prev, onward=dir?b.prev:b.next;
            if(back==null || onward==null)continue; // 无来车或发车的端点
            const via=dir?a.prev:a.next, other=dir?b.next:b.prev;
            const boardFast=(via==null?Math.abs(onward-i)>1:Math.abs(onward-i)>Math.abs(via-i));
            const leaveFast=(other==null?Math.abs(i-back)>1:Math.abs(i-back)>Math.abs(i-other));
            if(!boardFast&&!leaveFast)continue;
            // 来车已覆盖目标交路的全部后续停站，无须下车再等同一走向。
            if(via===onward && departures[b.r]?.[b.k]?.[dir]?.includes(a.r))continue;
            let site=byStation.get(s);
            if(!site)byStation.set(s,site={routes:new Set(),links:[]});
            site.routes.add(a.r);site.routes.add(b.r);
            // 只计相邻跳停区间真实的运行时间差，越行能力取停靠站和该段已建配线。
            const start=boardFast?i:back, end=boardFast?onward:i;
            let slow=0,pass=false;
            for(let j=Math.min(start,end);j<Math.max(start,end);j++){
              const k=(j+n)%n;
              slow+=base.legSec[k];
              if(j+1<Math.max(start,end)){
                const mid=(k+1)%n;
                slow+=base.dw[mid];
                if(base.passingStops?.some(x=>x.k===mid&&x.routes.includes(boardFast?b.r:a.r)))pass=true;
              }
            }
            const fast=boardFast?b:a, rt=C.routes[fast.r], len=rt.legSec.length;
            const sec=rt.legSec[(fast.k+len-(boardFast?dir:1-dir))%len];
            site.links.push({from:a.r,to:b.r,dir,at:s,
              b:b.k,pass,gain:Math.max(0,(slow-sec)/60)});
          }
        }
      }
    }
    return byStation.size?byStation:null;
  }

  // 站台接续的候车为分时段期望值。等间隔列车的可衔接比例受班次比、区间裕量和拥挤限制。
  // 不增加列车、不改变行车时间。分离上下客的西班牙式需绕行，越行配线只在本方向有效。
  function relayWait(net,P,r,delay,queue){
    const a=Model.dirFreq(P,net,r.from,r.dir), b=Model.dirFreq(P,net,r.to,r.dir);
    if(!(a>0 && b>0))return INF;
    const head=60/Math.max(.5,b), regular=head*.5;
    const crowd=Math.max(0,(P.crowd[r.next]||1)-1);
    const loss=(delay?.[r.incoming]||0)/60+(P.deny?.[r.next]||0)+queue;
    const alignment=Math.min(a,b)/Math.max(a,b);
    const opportunity=Math.min(1,r.gain/Math.max(1,head*.55));
    const reliable=Math.min(1,Math.min(a,b)/6)/(1+crowd*2+loss);
    const chance=(r.passing ? .86 : r.pass ? .67 : .39)*(.5+.5*alignment)*opportunity*reliable;
    const meet=r.passing ? .45 : r.pass ? .75 : 1.1;
    return regular-chance*Math.max(0,regular-meet);
  }

  Model.prototype.buildMetro = function (C, acc0) {
    const N = C.stations.length, R = C.routes.length, mc = CFG.metro;
    const acc = acc0 || this.computeAccess(C);
    const platBase = new Int32Array(R);
    let nNodes = N;
    for (let r = 0; r < R; r++) { platBase[r] = nNodes; nNodes += C.routes[r].stIdx.length; }
    // 换乘站（以及有换乘通道的车站，v3.7）分开车站入口、出口和各交路的候车点，进出站不经过站内换乘通道。
    const hasLink = new Uint8Array(N);
    for (const tr of acc.transfers) if (tr.link != null) { hasLink[tr.a] = 1; hasLink[tr.b] = 1; }
    const departures = sharedDepartures(C.routes);
    const sites=relayStops(C,departures), relays=sites?[]:null;
    // 单线普通站不建额外的四个候车节点，进站、出站和同向接续仍严格分离。
    if(sites)for(const [s,site] of sites){
      site.simple=!hasLink[s] && !C.stationFlow?.[s] && C.stationRoutes[s].length===2 &&
        C.stationLines[s].size===1 && site.routes.size===2 &&
        C.stationRoutes[s].every(id=>C.routes[id].loop ||
          C.routes[id].stIdx[0]!==s && C.routes[id].stIdx.at(-1)!==s);
    }
    const transfers = C.stationLines.map(function (lines, s) { return sites?.has(s) || lines.size > 1 || ((hasLink[s] || C.stationFlow?.[s]) && lines.size > 0) ? [] : null; });
    const exits = Int32Array.from(transfers, function (list, s) { return list ? nNodes++ : s; });
    // del：这条边经过的排队环节（v3.7）：1 进站闸机、2 出站闸机、4 站内换乘、8 站台上车、16 换乘通道（aux 为通道下标；旧档迁移的站外换乘 aux 为 acc.transfers 下标）
    const E = { from: [], to: [], type: [], route: [], leg: [], dir: [], st: [], km: [], t0: [], wm: [], del: [], aux: [] };
    const push = function (f, t, ty, r, leg, dir, st, km, t0, wm, del, aux) {
      E.from.push(f); E.to.push(t); E.type.push(ty); E.route.push(r); E.leg.push(leg); E.dir.push(dir); E.st.push(st); E.km.push(km); E.t0.push(t0); E.wm.push(wm); E.del.push(del || 0); E.aux.push(aux == null ? -1 : aux);
      return E.from.length - 1;
    };
    // 同台减免只给配对方向的换乘。把一半上车成本分摊到候车点的入边，
    // 进站、其他线路及站间通道仍付原值，所有边权保持非负。
    const paired = C.stations.some(st => st.xp);
    const shareCost = paired ? [] : null;
    const rideEdge = [], boardEdge = [];
    // 环线两向独立配车。其余仅在站内路径或可搭乘的交路不同时拆分上下行候车点。
    let boardShare = null;
    const reversePlat = new Map(), reverseRoute = new Map(), designTransfers = new Map(), designByStation = [];
    for (let r = 0; r < R; r++) {
      const rt = C.routes[r], n = rt.stIdx.length;
      const be = new Int32Array(n), extraBoard = [];
      for (let k = 0; k < n; k++) {
        const s = rt.stIdx[k], base = platBase[r] + k, list = transfers[s];
        const lv = rt.lvPen && rt.lvPen[k] ? mc.levelXferMin : 0;
        const cx = 0;
        const flow = C.stationFlow?.[s], pf = flow?.platforms.get(rt.lineId);
        const shared = list && paired && CM.Metro.isShared(C.stations[s], rt.lineId);
        const pair = departures[r]?.[k];
        const site=sites?.get(s);
        const separate = rt.loop || site?.routes.has(r) || shared && pf || pf?.byDirection || (pair && k > 0 && k + 1 < n &&
          (pair[0].length !== pair[1].length || pair[0].some((v, i) => v !== pair[1][i])));
        for (let dir = 0; dir <= (separate ? 1 : 0); dir++) {
          const side = pf?.byDirection?.[dir] || pf;
          const inside = side ? side.entry + flow.approach : lv, outside = side ? side.exit + flow.approach : lv;
          const plat = dir ? nNodes++ : base, queue = list && !site?.simple ? nNodes++ : s;
          if (dir) { reversePlat.set(base,plat); reverseRoute.set(plat,r); }
          if(list)list.push({route:r,line:rt.lineId,plat,queue,dir,j:rt.j,k});
          if (queue!==s) {
            const entry = push(s, queue, 4, r, k, dir, s, 0, inside + cx, 0, 1);
            if (shared) shareCost[entry] = 1;
          }
          const edge = push(queue, plat, 0, r, k, dir, s, 0, queue!==s ? 0 : inside + cx, 0, queue!==s ? 8 : 9);
          if (dir) extraBoard.push(edge);
          else be[k] = edge;
          // 非环线末站只有反向发车，未拆分时唯一的上车边也要取反向班次。
          const others = pair?.[!separate && k === n - 1 ? 1 : dir];
          if (others?.length) (boardShare ??= new Map()).set(edge, others);
          if (shared) shareCost[edge] = -1;
          const exit=push(plat, exits[s], 1, r, k, dir, s, 0, outside + cx, 0, 2);
          if(list)list[list.length-1].exit=exit;
        }
      }
      const nLegs = rt.legSec.length;
      const re = new Int32Array(nLegs * 2);
      for (let k = 0; k < nLegs; k++) {
        const a = platBase[r] + k, b = platBase[r] + ((k + 1) % n), km = rt.legLenM[k] / 1000, ls = rt.legSec[k] / 60;
        // 区间时间含到站后的停站（各站停站时间按站台形式，v3.7）
        const dwB = (rt.dw ? rt.dw[(k + 1) % n] : (rt.dwell ?? mc.dwell)) / 60, dwA = (rt.dw ? rt.dw[k] : (rt.dwell ?? mc.dwell)) / 60;
        re[2 * k] = push(a, b, 2, r, k, 0, -1, km, ls + dwB, 0);
        re[2 * k + 1] = push(reversePlat.get(b) ?? b, reversePlat.get(a) ?? a, 2, r, k, 1, -1, km, ls + dwA, 0);
      }
      rideEdge.push(re); boardEdge.push(extraBoard.length ? Int32Array.from([...be,...extraBoard]) : be);
    }
    transfers.forEach(function (list, s) {
      const site=sites?.get(s);
      if (!list) return;
      if(site){
        // 到站与发车分开，接续必须前后各有一段乘车。直达客留在车上，零额外耗时。
        for(const a of list)if(site.routes.has(a.route)){
          const rt=C.routes[a.route],n=rt.legSec.length;
          const k=a.k;
          const j=a.dir?k:k-1;
          if(!rt.loop && (j<0 || j>=n)){a.arrival=-1;continue;}
          const e=rideEdge[a.route][2*((j+n)%n)+a.dir];
          a.arrival=nNodes++; a.incoming=e;
          reverseRoute.set(a.arrival,a.route);
          E.to[e]=a.arrival;
          push(a.arrival,a.plat,5,a.route,k,a.dir,s,0,0,0);
          E.from[a.exit]=a.arrival;
        }
        for(const r of site.links){
          const a=list.find(z=>z.route===r.from&&z.dir===r.dir);
          const b=list.find(z=>z.route===r.to&&z.dir===r.dir);
          if(!a||!b||a.arrival<0)continue;
          const lid=a.line, st=C.stations[s], next=rideEdge[r.to];
          r.next=next[(2*r.b-r.dir+next.length)%next.length];
          r.incoming=a.incoming;
          r.passing=CM.StationDesign?.track(st,lid)==='passing';
          r.split=!r.passing&&CM.Metro.platForm(st,lid)==='spanish';
          r.penalty=r.split ? .8 : r.passing ? .2 : .3;
          r.walk=r.split ? .8 : r.passing ? .2 : .15;
          r.e=push(a.arrival,b.plat,7,r.to,r.b,r.dir,s,0,r.walk,0,r.split?12:8,relays.length);
          relays.push(r);
        }
        if(site.simple)return;
      }
      for (const a of list) for (const b of list) {
        if (a.route === b.route || a.arrival===-1) continue;
        if(site && a.line===b.line && site.routes.has(a.route)&&site.routes.has(b.route)){
          if(a.dir!==b.dir || site.links.some(x=>x.from===a.route&&x.to===b.route&&x.dir===a.dir))continue;
        }
        const kind = a.line === b.line ? null : CM.Metro.xferKind(C, s, a.line, b.line, a.dir, b.dir);
        const walk = CM.Metro.xferWalk(kind);   // 两线站台分开时多走一段（v4.1）
        const edge = push(a.arrival ?? a.plat, b.queue, 4, b.route, -1, b.dir, s, 0, walk, 0, 4);
        if (kind?.walk != null) {
          designTransfers.set(edge,kind);
          (designByStation[s]??=[]).push(edge);
        }
        if (paired && CM.Metro.isShared(C.stations[s], b.line) && !(kind && kind.shared)) shareCost[edge] = 1;
      }
    });
    const walkEnds = new Set();
    acc.transfers.forEach(function (tr, ti) {
      // 换乘通道（v3.7，type 6）：在付费区内，从 a 站各线路的站台走到 b 站各线路的候车点，不过闸机；同一条线不经通道换乘
      if (tr.link != null) {
        const la = transfers[tr.a], lb = transfers[tr.b]; if (!la || !lb) return;
        for (const x of la) for (const y of lb) if (x.line !== y.line && x.arrival!==-1) {
          const edge = push(x.arrival ?? x.plat, y.queue, 6, y.route, -1, y.dir, tr.b, 0, tr.t, tr.m, 16, tr.link);
          if (paired && CM.Metro.isShared(C.stations[tr.b], y.line)) shareCost[edge] = 1;
        }
        return;
      }
      const time = tr.t ?? tr.m / CFG.walk.mPerMin;   // 口岸换乘（一图两城）含通关时间
      const aux = tr.legacy ? ti : -1;
      push(tr.a, tr.b, 3, -1, -1, 0, tr.b, 0, time, tr.m, 0, aux);
      if (exits[tr.a] !== tr.a) push(exits[tr.a], tr.b, 3, -1, -1, 0, tr.b, 0, time, tr.m, 0, aux);
      if (exits[tr.b] !== tr.b) walkEnds.add(tr.b);
    });
    for (const s of walkEnds) push(s, exits[s], 5, -1, -1, 0, s, 0, 0, 0);
    const nE = E.from.length;
    const net = {
      C: C, N: N, R: R, nNodes: nNodes, nE: nE, platBase: platBase, exits: exits, acc: acc, rideEdge: rideEdge, boardEdge: boardEdge,
      eFrom: Int32Array.from(E.from), eTo: Int32Array.from(E.to), eType: Uint8Array.from(E.type), eRoute: Int32Array.from(E.route),
      eLeg: Int32Array.from(E.leg), eDir: Uint8Array.from(E.dir), eSt: Int32Array.from(E.st), eKm: Float32Array.from(E.km), eT0: Float32Array.from(E.t0), eWm: Float32Array.from(E.wm),
      eDel: Uint8Array.from(E.del), eAux: Int32Array.from(E.aux), nL: (C.links || []).length,
      routeKey: C.routes.map(function (r) { return r.lineId + ':' + (r.svc || (r.arm ? 'arm' + r.arm : '')) + ':' + r.stIds.join(','); }), isSvc: Uint8Array.from(C.routes, function (r) { return r.svc ? 1 : 0; }),
      boardShare, shareCost: shareCost, reverseRoute, designTransfers, designByStation, relays,
    };
    // 对应两个方向的到站边。只在配置了快慢车的越行站保存这些引用。
    for(const r of C.routes)if(r.passingStops){
      const re=rideEdge[r.id],n=r.legSec.length;
      const map=net.passingEdges||=new Map();
      for(const stop of r.passingStops){
        map.set(re[2*((stop.k+n-1)%n)],stop);
        map.set(re[2*stop.k+1],stop);
      }
    }
    const armOf = rt => rt.arm || (rt.svc && C.routes[rt.baseId]?.arm) || 0;
    // 共用区间（v3.0 玩家反馈：大小交路、支线的满载率不一致）：同一线路、同一方向、前后两站相同的区间，各交路（含支线在主干上的部分）
    // 合成一个区间。装载后合计客流按各交路的运力分摊，同一区间的满载率一致；智能调度按合计断面配车，差额加给小交路（见 shareSections）
    {
      const byKey = new Map();
      for (let r = 0; r < R; r++) {
        const rt = C.routes[r], n = rt.stIdx.length, re = rideEdge[r];
        for (let k = 0; k < rt.legSec.length; k++) for (let d = 0; d < 2; d++) {
          // 不同岔段可能只有虚拟节点，快车也会跳过中间站。仅同一实际走向合并运力。
          const a = rt.stIdx[k], b = rt.stIdx[(k + 1) % n];
          const track = armOf(rt) ? '|' + rt.legSegs[k].map(ref=>ref.id).join(',') : '';
          const key = rt.lineId + track + '|' + (d ? b + '>' + a : a + '>' + b);
          let L = byKey.get(key); if (!L) byKey.set(key, L = []);
          L.push({ r: r, e: re[2 * k + d], d: d });
        }
      }
      const sec = []; byKey.forEach(function (L) { if (L.length > 1 && new Set(L.map(function (x) { return x.r; })).size > 1) sec.push(L); });
      net.sharedSec = sec.length ? sec : null;
      if (net.sharedSec) { const own = new Uint8Array(nE); for (const L of sec) for (const x of L) own[x.e] = 1; net.sharedEdge = own; }
    }
    const deg = new Int32Array(nNodes + 1);
    for (let e = 0; e < nE; e++) deg[net.eFrom[e]]++;
    const os = new Int32Array(nNodes + 1);
    for (let n = 0; n < nNodes; n++) os[n + 1] = os[n] + deg[n];
    const oe = new Int32Array(nE), f = new Int32Array(nNodes);
    for (let e = 0; e < nE; e++) { const a = net.eFrom[e]; oe[os[a] + f[a]++] = e; }
    net.outStart = os; net.outEdge = oe;
    // 入边表（v3.7 客流分摊回溯用）
    const ideg = new Int32Array(nNodes + 1);
    for (let e = 0; e < nE; e++) ideg[net.eTo[e]]++;
    const is = new Int32Array(nNodes + 1);
    for (let n = 0; n < nNodes; n++) is[n + 1] = is[n] + ideg[n];
    const ie = new Int32Array(nE), fi = new Int32Array(nNodes);
    for (let e = 0; e < nE; e++) { const b = net.eTo[e]; ie[is[b] + fi[b]++] = e; }
    net.inStart = is; net.inEdge = ie;
    compileSharedTracks(net);
    return net;
  };

  // 实体轨道与客流分摊分开编译。跳站、跨线和反向绘制都占用同向轨道。
  // 虚拟节点按区间长度分配运行时间，切成几段不会重复罚时。
  function compileSharedTracks(net) {
    const C = net.C;
    if (net.R < 2 || !C.segs) return;
    const tracks = new Map();
    for (let r = 0; r < net.R; r++) {
      const rt = C.routes[r], re = net.rideEdge[r];
      for (let k = 0; k < rt.legSegs.length; k++) for (const ref of rt.legSegs[k]) {
        const cs = C.segs.get(ref.id);
        if (!cs) continue;
        const id = cs.coHost ?? ref.id, rev = !!ref.rev !== (cs.seg.a !== C.segs.get(id).seg.a);
        let list = tracks.get(id);
        if (!list) tracks.set(id, list = []);
        const seconds = rt.legSec[k] * (rt.legLenM[k] > 0 ? cs.g.lenM / rt.legLenM[k] : 0);
        list.push({r, rev, seconds, fwd:re[2*k], back:re[2*k+1], loop:rt.loop});
      }
    }
    for (const [id,list] of tracks) if (list.length < 2) tracks.delete(id);
    if (!tracks.size) return;
    const edges = new Set(), routes = new Set();
    for (const list of tracks.values()) for (const x of list) {
      edges.add(x.fwd); edges.add(x.back); routes.add(x.r);
    }
    net.sharedTracks = {tracks, edges, routes};
  }

  // 只缓存当前班表的衍生值。读档、发布和换网后按需重建，不把区间表写进存档。
  const trackTimes = new WeakMap();
  function trackTime(net, P, update = false) {
    const shared = net?.sharedTracks, plan = P?.trackPlan;
    if (!shared || !plan || plan.length !== 2*net.R) return null;
    let row = trackTimes.get(plan);
    if (row?.net !== net) {
      row = {net, delay:new Float32Array(net.nE), cycle:new Float64Array(plan.length)};
      trackTimes.set(plan,row);
    } else if (!update) return row;
    else { for (const e of shared.edges) row.delay[e] = 0; row.cycle.fill(0); }
    for (const list of shared.tracks.values()) {
      let a = 0, b = 0;
      for (const x of list) {
        const k = 2*x.r;
        a += plan[k + (x.rev ? 1 : 0)]; b += plan[k + (x.rev ? 0 : 1)];
      }
      const limit = CFG.metro.fMax;
      if (a <= limit && b <= limit) continue;
      // 超额班次占比决定额外耗时。30 列/时以内不变，60 列/时时共用部分多耗时 50%。
      const da = a > limit ? 1-limit/a : 0, db = b > limit ? 1-limit/b : 0;
      for (const x of list) {
        const k = 2*x.r, f = plan[k] ? (x.rev ? db : da)*x.seconds : 0;
        const back = plan[k+1] ? (x.rev ? da : db)*x.seconds : 0;
        row.delay[x.fwd] += f; row.delay[x.back] += back;
        row.cycle[k] += f; row.cycle[k + (x.loop ? 1 : 0)] += back;
      }
    }
    return row;
  }
  Model.trackDelay = function(net,P) { return trackTime(net,P)?.delay; };
  Model.periodCycle = function(net,P,r,plan,p,d) {
    const rt = net.C.routes[r], base = rt.passingStops ? CM.Metro.serviceCycle(rt,plan,p,d) : rt.cycleSec;
    return base + (trackTime(net,P)?.cycle[2*r+(rt.loop ? d : 0)] || 0);
  };
  Model.prototype.cycleAt = function(r,W,d) {
    const plan = this.fleetOf(this.net), per = this.live.per;
    const a = Model.periodCycle(this.net,per[W.p0],r,plan,W.p0,d);
    return W.w1 ? a*W.w0 + Model.periodCycle(this.net,per[W.p1],r,plan,W.p1,d)*W.w1 : a;
  };
  function dispatchShared(net,P,plan,p) {
    const row = trackTime(net,P,true);
    for (const r of net.sharedTracks.routes) {
      const rt = net.C.routes[r], nd = rt.loop ? 2 : 1;
      for (let d = 0; d < nd; d++) {
        const k = 2*r+d, delay = row.cycle[k];
        if (!(delay > 0)) continue;
        const base = rt.passingStops ? CM.Metro.serviceCycle(rt,plan,p,d) : rt.cycleSec;
        P.freqDir[k] = P.trackPlan[k] * base / (base + delay);
        if (nd === 1) P.freqDir[k+1] = P.freqDir[k];
      }
      P.freq[r] = (P.freqDir[2*r]+P.freqDir[2*r+1])/2;
    }
  }
  // 界面按实体方向展示较密的一侧，停运方向不继承相反方向的数字。
  Model.trackPeak = function(net,P,list,lid) {
    if (!P?.trackPlan?.length || !list) return null;
    let peak = null;
    for (let d = 0; d < 2; d++) {
      let planned = 0, actual = 0, active = lid == null;
      for (const x of list) {
        const i = 2*x.r+(x.rev ? 1-d : d);
        planned += P.trackPlan[i]; actual += P.freqDir[i];
        if (P.trackPlan[i] && net.C.routes[x.r].lineId === lid) active = true;
      }
      if (active && planned > (peak?.planned || 0)) peak = {planned,actual,d};
    }
    return peak;
  };

  // 共用区间（v3.0）：① 同一区间各交路的合计客流按运力（频率 × 载客量）分摊，满载率一致；
  // ② 智能调度的所需频率：先按各交路独有的区间配车，共用区间按合计断面补足差额，差额加给其中最短的交路（小交路；等长的支线平分）。返回各路线的所需频率（环线不参与，为 null）
  Model.prototype.shareSections = function (net, P, plan, p) {
    const C = net.C, mc = CFG.metro, R = net.R, sec = net.sharedSec, tLF = mc.targetLF;
    const capOf = function (r, d) { const fp = plan && plan[r]; return fp ? (d && fp.reverse || fp).cap : C.routes[r].cap; };
    const fOf = function (x) { return Math.max(0, P.freqDir[2 * x.r + (C.routes[x.r].loop ? x.d : 0)] || 0); };   // 没有开车的交路不分客流
    for (const L of sec) {
      let tot = 0, w = 0; for (const x of L) { tot += P.load[x.e]; w += fOf(x) * capOf(x.r, x.d); }
      if (w > 0) for (const x of L) P.load[x.e] = tot * fOf(x) * capOf(x.r, x.d) / w;
    }
    const need = new Array(R).fill(null), inv = new Uint8Array(R);
    for (const L of sec) for (const x of L) inv[x.r] = 1;
    for (let r = 0; r < R; r++) {
      if (!inv[r] || C.routes[r].loop) continue;
      const re = net.rideEdge[r], cap = capOf(r); let mx = 0;
      for (let q = 0; q < re.length; q++) { const e = re[q]; if (!net.sharedEdge[e] && P.load[e] > mx) mx = P.load[e]; }
      need[r] = Math.max(mx / (cap * tLF), Model.serviceFloor(C.routes[r], p, C.routes[r].passingStops ? CM.Metro.serviceCycle(C.routes[r],plan,p,0) : 0));
    }
    const req = sec.map(function (L) { let t = 0; for (const x of L) t += P.load[x.e]; return t / tLF; });
    const ord = sec.map(function (_, i) { return i; }).sort(function (a, b) { return req[b] - req[a]; });
    for (const i of ord) {
      const rs = []; let have = 0;
      for (const x of sec[i]) if (need[x.r] != null && rs.indexOf(x.r) < 0) { rs.push(x.r); have += need[x.r] * capOf(x.r); }
      const def = req[i] - have; if (!rs.length || def <= 0) continue;
      let minL = Infinity; for (const r of rs) minL = Math.min(minL, C.routes[r].lenM);
      const pick = rs.filter(function (r) { return C.routes[r].lenM <= minL * 1.02; });
      for (const r of pick) need[r] += def / pick.length / capOf(r);
    }
    return need;
  };
  // ---------------- 运算上下文 ----------------
  Model.prototype.newCtx = function (nPer, dt) {
    const ctx = { per: [], nPer: nPer, dt: dt || 'wd' };
    for (let p = 0; p < nPer; p++) { const P = this.makePer(this.net); P.dt = ctx.dt; ctx.per.push(P); }
    return ctx;
  };
  // 分目的、设施与小区吸引的统计数组（设施数量变化时重新分配）
  Model.prototype.allocStatArrays = function (P) {
    const Z = this.Z, F = this.fn ? this.fn.F : 0;
    if (!P.zDest || P.zDest.length !== NPK * Z) { P.zDest = new Float32Array(NPK * Z); P.zDestM = new Float32Array(NPK * Z); }
    if (!P.zCW || P.zCW.length !== Z) { P.zCW = new Float32Array(Z); P.zCT = new Float32Array(Z); }
    if (!P.fIn || P.fIn.length !== F) { P.fIn = new Float32Array(F); P.fInM = new Float32Array(F); P.fOut = new Float32Array(F); P.fOutM = new Float32Array(F); P.fP = new Float32Array(NPK * F); P.fPM = new Float32Array(NPK * F); P.fAccess = new Float32Array(F*2); }
    // 背景交通线路（v2.9）：各小区出发的铁路 / 渡轮出行与站到站需求（没有线路数据的地图不分配）
    const nb = CM.BgNet ? CM.BgNet.size() : 0;
    if (nb) { if (!P.zBgR || P.zBgR.length !== Z) { P.zBgR = new Float32Array(Z); P.zBgF = new Float32Array(Z); } if (!P.bgDS || P.bgDS.length !== nb * nb) P.bgDS = new Float32Array(nb * nb); }
    else { P.zBgR = P.zBgF = P.bgDS = null; }
  };
  Model.prototype.makePer = function (net) {
    const Z = this.Z, nA = this.road.nA, lay = this.od && this.od.skim;
    const P = {
      arcVol: new Float32Array(nA), arcTime: Float32Array.from(this.road.arcT0),
      skimTime: Float32Array.from(this.road.arcT0), skimKept: new Uint8Array(lay ? lay.n : 0),
      skimT: new Float32Array(lay ? lay.n : 0), skimK: new Float32Array(lay ? lay.n : 0), skimLay: lay || null,
      destRows: null, desTot: null, desMetro: null,
      mode: new Float64Array(5), zMode: new Float32Array(5 * Z), zGap: new Float32Array(Z),
      homeTrips: new Float32Array(Z), homeMetro: new Float32Array(Z), homeWorkMetro: new Float32Array(Z), zCarPotential: new Float32Array(Z),
      zTrips: new Float32Array(Z), zMetro: new Float32Array(Z), zAccess: new Float32Array(Z),
      stats: null, iters: 0,
    };
    this.allocStatArrays(P);
    this.initMetroPer(P, net, -1);
    return P;
  };
  // 进出站、上车、下车和换乘必须来自同一张完整的图。
  function sameFlowGraph(a, b) {
    if (!a || !b || a.N !== b.N || a.R !== b.R || a.nE !== b.nE || a.nNodes !== b.nNodes) return false;
    if (!!a.sharedTracks !== !!b.sharedTracks) return false;
    for (let i = 0; i < a.N; i++) if (a.C.stations[i].id !== b.C.stations[i].id) return false;
    for (let i = 0; i < a.R; i++) if (a.routeKey[i] !== b.routeKey[i]) return false;
    for (const k of ['eFrom', 'eTo', 'eType', 'eRoute', 'eLeg', 'eSt', 'eAux']) {
      for (let e = 0; e < a.nE; e++) if (a[k][e] !== b[k][e]) return false;
    }
    return true;
  }
  Model.prototype.initMetroPer = function (P, net, p, old, oldNet, reuseFlows = sameFlowGraph(net, oldNet)) {
    const N = net ? net.N : 0, R = net ? net.R : 0, nE = net ? net.nE : 0;
    // freqDir：两个方向各自的发车频率（v2.5 车队，环线两个方向可以不同；其余线路两个方向相同）；needDir：不受车数限制时按客流与最低服务水平所需的频率
    P.freq = new Float32Array(R); P.freqDir = new Float32Array(2 * R); P.needDir = new Float32Array(2 * R); P.crowd = new Float32Array(nE).fill(1); P.load = new Float32Array(nE);
    P.stIn = new Float32Array(N); P.stOut = new Float32Array(N); P.stXfer = new Float32Array(N); P.stBoard = new Float32Array(N);
    P.stExtra = new Float32Array(N); P.stPurpose = new Float32Array(6 * N); P.stMode = new Float32Array(4 * N);
    P.stFrom = new Float32Array(64 * N); P.stTo = new Float32Array(64 * N);
    // 排队延误（v3.7，分钟）：dG 进出站闸机、dX 站内换乘、dP 站台上车（按车站），dL 换乘通道，deny 列车满载上不去多等的时间（按区间）；stPlat 站台上下车人次
    P.dG = new Float32Array(N); P.dX = new Float32Array(N); P.dP = new Float32Array(N); P.stPlat = new Float32Array(N);
    P.dL = new Float32Array(net ? net.nL || 0 : 0); P.deny = new Float32Array(nE);
    P.trackPlan = new Float32Array(net?.sharedTracks ? 2*R : 0);
    delete P.stDelay;
    for (let r = 0; r < R; r++) { P.freq[r] = net.isSvc[r] ? 0 : Model.serviceFloor(net.C.routes[r], p < 0 ? 1 : p); P.freqDir[2 * r] = P.freqDir[2 * r + 1] = P.needDir[2 * r] = P.needDir[2 * r + 1] = P.freq[r]; }   // 加开的交路从停运开始，有配属列车时在求解中升到实际频率
    if (old && oldNet && net) {
      if (reuseFlows && net.designTransfers && old.deny?.length===nE) for (const e of net.designTransfers.keys()) P.deny[e]=old.deny[e];
      if (reuseFlows) for (const k of ['load', 'stIn', 'stOut', 'stXfer', 'stBoard', 'stPlat', 'stExtra', 'stMode', 'stPurpose', 'stFrom', 'stTo']) {
        if (old[k]?.length === P[k].length) P[k].set(old[k]);
      }
      const keyIdx = new Map(); oldNet.routeKey.forEach(function (k, i) { keyIdx.set(k, i); });
      for (let r = 0; r < R; r++) {
        const o = keyIdx.get(net.routeKey[r]);
        if (o === undefined) continue;
        P.freq[r] = old.freq[o];
        for (let d = 0; d < 2; d++) { P.freqDir[2 * r + d] = old.freqDir ? old.freqDir[2 * o + d] : old.freq[o]; P.needDir[2 * r + d] = old.needDir ? old.needDir[2 * o + d] : old.freq[o]; }
        const re = net.rideEdge[r], ore = oldNet.rideEdge[o];
        for (let q = 0; q < re.length && q < ore.length; q++) { P.crowd[re[q]] = old.crowd[ore[q]]; if (old.deny && old.deny.length === oldNet.nE) P.deny[re[q]] = old.deny[ore[q]]; }
      }
      const sIdx = new Map(); oldNet.C.stations.forEach(function (s, i) { sIdx.set(s.id, i); });
      const oN = oldNet.N, ok = function (a) { return a && a.length === oN; };
      net.C.stations.forEach(function (s, i) {
        const o = sIdx.get(s.id); if (o === undefined) return;
        if (ok(old.dG)) { P.dG[i] = old.dG[o]; P.dX[i] = old.dX[o]; P.dP[i] = old.dP[o]; }
      });
      if (old.dL && oldNet.C.links && net.C.links) { const lIdx = new Map(); oldNet.C.links.forEach(function (L, i) { lIdx.set(L.id, i); }); net.C.links.forEach(function (L, i) { const o = lIdx.get(L.id); if (o !== undefined && o < old.dL.length) P.dL[i] = old.dL[o]; }); }
    }
    if (P.trackPlan.length) P.trackPlan.set(reuseFlows && old?.trackPlan?.length === P.trackPlan.length ? old.trackPlan : P.freqDir);
  };
  // 设置正式运营网络
  Model.prototype.setNetwork = function (C, keepState, acc0) {
    // 只在运营接驳站增减或迁址时更新需求，避免重命名、调整班次引起全城重算。
    if (CM.DATA.cityLink?.frontier) {
      const prev = this.fn?.list.filter(f => f.intercity) || [], next = CM.CityLink.nodes(this.city, C, this.year);
      if (prev.length !== next.length || next.some((f,i) => f.id !== prev[i].id)) {
        this.cancelPredict(); this.buildZones(C); this.buildDemand(); acc0 = null;
      }
    }
    this.wake(keepState ? 1 : 4);
    const oldNet = this.net;
    const net = this.buildMetro(C, acc0);
    const reuseFlows = sameFlowGraph(net, oldNet);
    if (!reuseFlows) this.results = null;
    if (oldNet && (oldNet.N !== net.N || oldNet.nE !== net.nE || oldNet.nNodes !== net.nNodes)) { this.liveBuf = {}; this.predBuf = {}; this.pipeBufs = null; this.predBufs = null; }
    for (const dt of DT) for (let p = 0; p < this.ctxs[dt].per.length; p++) {
      const P = this.ctxs[dt].per[p], old = { stExtra: P.stExtra, stMode: P.stMode, stPurpose: P.stPurpose, stFrom: P.stFrom, stTo: P.stTo, freq: P.freq, freqDir: P.freqDir, needDir: P.needDir, load: P.load, crowd: P.crowd, stIn: P.stIn, stOut: P.stOut, stXfer: P.stXfer, stBoard: P.stBoard, dG: P.dG, dX: P.dX, dP: P.dP, stPlat: P.stPlat, dL: P.dL, deny: P.deny };
      old.trackPlan = P.trackPlan;
      this.initMetroPer(P, net, p, old, oldNet, reuseFlows);
    }
    this.net = net;
    if (this.habitAge) this.setHabit(this.habitAge);
    this.live=this.resultsFor(this.dayType);
    this.gen = null;
    // 车站日客流（stDaily）按旧网络统计，到下一次 computeDaily 前与新网络的车站编号不对应
    if (!keepState || !reuseFlows || !this.stDaily || this.stDaily.inn.length !== net.N) this.dailyStale = true;
    this.version++;
  };

  // 运营不变的换网（v3.7）：只新建、移动、拆除了未接线的车站，或只改了名称颜色——可走的线网与原来一样（M.opsKey 相同），边的顺序也不变。
  // 换上新的编译结果，按车站编号搬运各站数组，已收敛的结果照用，不清空、不重新求解。边或路线对不上时返回 false，调用方改用 setNetwork
  Model.prototype.rebindNetwork = function (C) {
    const old = this.net;
    if (!old || this.refreshing || this.solving) return false;
    const acc = this.computeAccess(C), net = this.buildMetro(C, acc);
    if (net.R !== old.R || net.nE !== old.nE || (net.nL || 0) !== (old.nL || 0) || net.routeKey.join('|') !== old.routeKey.join('|')) return false;
    for (let e = 0; e < net.nE; e++) if (net.eType[e] !== old.eType[e] || net.eRoute[e] !== old.eRoute[e] || net.eLeg[e] !== old.eLeg[e] || net.eDel[e] !== old.eDel[e]) return false;
    restoreLiveIteration(this);
    const sIdx = new Map(); old.C.stations.forEach(function (s, i) { sIdx.set(s.id, i); });
    const map = Int32Array.from(C.stations, function (s) { const o = sIdx.get(s.id); return o === undefined ? -1 : o; });
    const KEYS = ['stIn', 'stOut', 'stXfer', 'stBoard', 'dG', 'dX', 'dP', 'stPlat'], oN = old.N, nN = net.N;
    const remap = function (P) {
      if (!P) return;
      for (const k of KEYS) { const a = P[k]; if (!a || a.length !== oN) continue; const b = new Float32Array(nN); for (let i = 0; i < nN; i++) if (map[i] >= 0) b[i] = a[map[i]]; P[k] = b; }
      // 未接线车站增删或顺序变化，逐站搬运方式、目的及两端网格。新增站保持全零。
      for (const [k, width] of [['stExtra', 1], ['stMode', 4], ['stPurpose', 6], ['stFrom', 64], ['stTo', 64]]) {
        const a = P[k]; if (!a || a.length !== oN * width) continue;
        const b = new Float32Array(nN * width);
        for (let i = 0; i < nN; i++) if (map[i] >= 0) b.set(a.subarray(map[i] * width, (map[i] + 1) * width), i * width);
        P[k] = b;
      }
      if (P.solveSignature && P.solveSignature.net === old) P.solveSignature.net = net;
    };
    const periods = new Set(DT.flatMap(dt => this.ctxs[dt].per.concat(this.results?.[dt]?.per || [])));
    for (const P of periods) remap(P);
    this.gen = null; this.epoch = (this.epoch || 0) + 1;   // 进行中的后台求解拿的是旧线网，作废后按新线网接着算
    this.net = net;
    // 未接线的站增删只会改变数组下标，沿用已服务站的成熟度与本轮缓存版本。
    if(this.adoption?.length===oN) this.adoption=Float32Array.from(map,i=>i<0 ? CM.Mobility.rampAt(0,0,this.od?.rebalance??1) : this.adoption[i]);
    if (this.habitAge) this.setHabit(this.habitAge);
    if (this.settledAt && this.settledAt.net === old) this.settledAt.net = net;
    if (DT.every(dt => this.ctxs[dt].per.every(P => P.stats))) this.computeDaily(); else { this.live = this.resultsFor(this.dayType); this.dailyStale = true; }
    this._opportunity = null;
    this.version++;
    return true;
  };
  // 一座车站的换乘去向（v3.7）：工作日与周末按周平均，从哪条线换到哪条线各多少人次/日（含经换乘通道来的）。返回 [{ from, to, via, n }]，多的在前
  Model.prototype.xferPairs = function (k) {
    const net = this.net; if (!net || k < 0 || k >= net.N) return [];
    const C = net.C, W = CFG.trips.weekWeights, acc = new Map(), CL = C.links || [];
    const add = function (from, to, via, v) { const key = from + '>' + to + '>' + (via || ''); acc.set(key, (acc.get(key) || 0) + v); };
    for (const dt of DT) {
      const per = this.ctxs[dt].per, wt = dt === 'we' ? W.we : W.wd;
      for (let p = 0; p < NP; p++) {
        const P = per[p], h = this.pHours[p] * wt; if (!P.load || P.load.length !== net.nE) continue;
        for (let e = 0; e < net.nE; e++) {
          const ty = net.eType[e], v = P.load[e]; if (!(v > 0)) continue;
          if (ty === 4 && net.eLeg[e] < 0 && net.eSt[e] === k) {
            const ra = this.routeOfPlat(net, net.eFrom[e]), rb = net.eRoute[e];
            if (ra >= 0 && C.routes[ra].lineId !== C.routes[rb].lineId) add(C.routes[ra].lineId, C.routes[rb].lineId, null, v * h);
          } else if (ty === 6) {
            const L = CL[net.eAux[e]]; if (!L) continue;
            const ra = this.routeOfPlat(net, net.eFrom[e]), rb = net.eRoute[e], at = net.eSt[e], from = L.a === at ? L.b : L.a;
            if (ra < 0 || (at !== k && from !== k)) continue;
            add(C.routes[ra].lineId, C.routes[rb].lineId, C.stations[at === k ? from : at].id, v * h);
          }
        }
      }
    }
    return Array.from(acc.entries()).map(function (x) { const p = x[0].split('>'); return { from: p[0], to: p[1], via: p[2] || null, n: x[1] }; }).filter(function (x) { return x.n >= 1; }).sort(function (a, b) { return b.n - a.n; });
  };
  // 站台节点所属的路线（站台节点按路线连续编号，见 buildMetro 的 platBase）
  Model.prototype.routeOfPlat = function (net, node) {
    if (net.reverseRoute?.has(node)) return net.reverseRoute.get(node);
    const pb = net.platBase; let lo = 0, hi = net.R - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (pb[m] <= node) { ans = m; lo = m + 1; } else hi = m - 1; }
    if (ans < 0) return -1;
    return node < pb[ans] + net.C.routes[ans].stIdx.length ? ans : -1;
  };

  // 地铁出行习惯（v2.3）：每个小区取步行可达车站里开通最久的一座，按开通年数算成熟度（约 years 年达到满值，先快后慢），
  // 乘以小区的步行覆盖比例。ageOf(C, s) 返回编译线网 C 中车站 s 已开通的年数（游戏按开通月份与当前日期计算）。
  // 网络重建（建设、每月的城市刷新、读档）时更新；数值没有变化时不改版本，不触发重新求解
  Model.prototype.setHabit = function (ageOf) {
    const Z = this.Z, net = this.net, acc = net && net.acc, H = CFG.habit, out = new Float32Array(Z);
    if (acc && H && acc.zl && acc.zCov) for (let z = 0; z < Z; z++) {
      const L = acc.zl[z], cov = acc.zCov[z] || 0;
      if (!L || !L.length || cov <= 0) continue;
      let age = 0; for (const a of L) { const v = ageOf(net.C, a.s); if (v > age) age = v; }
      const x = U.clamp(age / H.years, 0, 1); out[z] = Math.min(1, cov) * (1 - (1 - x) * (1 - x));
    }
    let same = !!this.habit && this.habit.length === Z;
    const adoption=CM.Mobility?.adopt(this,net,ageOf);
    if(adoption && (this.adoption?.length!==adoption.length || adoption.some((v,i)=>v!==this.adoption[i]))) same=false;
    this.adoption=adoption;
    for (let z = 0; same && z < Z; z++) if (Math.abs(this.habit[z] - out[z]) > 1e-4) same = false;
    if (!same) { this.habit = out; this.habitVer = (this.habitVer || 0) + 1; }
    return this.habit;
  };
  // 全城平均成熟度（按小区人口加权；图层与说明用）
  Model.prototype.habitMean = function () {
    const H = this.habit; if (!H) return 0; let s = 0, w = 0;
    for (let z = 0; z < this.Z; z++) { const p = this.zPop[z] || 0; s += H[z] * p; w += p; }
    return w > 0 ? s / w : 0;
  };

  // 地铁网络各边的广义费用 cost 与实际分钟 tAct（求解与地铁圈导航共用）。v3.7：各排队环节的延误（进出站闸机、站内换乘、站台上车、换乘通道）
  // 按候车权重计入，实际分钟同样加上；区间加上满载上不去多等的时间。open 为本时段有列车停靠的车站。返回值：与数组原来的内容是否完全相同
  Model.fillMetroCosts = function (net, P, prm, cost, tAct, open) {
    const trackDelay = net.sharedTracks && Model.trackDelay(net,P);
    const N = net.N, nE = net.nE, wW = prm.waitW, del = net.eDel, aux = net.eAux;
    open.fill(0);
    for (let r = 0; r < net.R; r++) if (Model.boardFreq(P, net, r) > 0) for (const s of net.C.routes[r].stIdx) open[s] = 1;
    const dG = P.dG && P.dG.length === N ? P.dG : null, dX = dG ? P.dX : null, dP = dG ? P.dP : null;
    const dL = P.dL && P.dL.length === (net.nL || 0) ? P.dL : null, deny = P.deny && P.deny.length === nE ? P.deny : null;
    let same = true;
    for (let e = 0; e < nE; e++) {
      const before = cost[e], beforeT = tAct[e], ty = net.eType[e], r = net.eRoute[e];
      let c = 0, t = 0, q = 0;
      const dm = del ? del[e] : 0;
      if (dm && dG) { const s = net.eSt[e]; if (dm & 1) q += dG[s]; if (dm & 2) q += dG[s]; if (dm & 4) q += deny && net.designTransfers?.has(e) ? deny[e] : dX[s]; if (dm & 8) q += dP[s]; if ((dm & 16) && dL) q += dL[aux[e]] || 0; }
      if (ty === 0) {
        let fr = Model.dirFreq(P, net, r, net.eDir[e]);
        if (fr > 0) {
          const shareL = net.boardShare ? net.boardShare.get(e) : null;
          if (shareL) for (const o of shareL) fr += Model.dirFreq(P, net, o, net.eDir[e]);
          const w = 60 / (2 * Math.max(0.5, fr));
          c = wW * w + prm.xpen + wW * q; t = w + q;
          if (net.eT0[e] > 0) { c += prm.walkW * net.eT0[e]; t += net.eT0[e]; }   // 天地换乘的垂直通道
        } else c = INF;
      } else if (ty === 1) {
        if (!(Model.boardFreq(P, net, r) > 0)) c = INF;
        else { c = prm.walkW * net.eT0[e] + wW * q; t = net.eT0[e] + q; }
      } else if (ty === 2) {
        if (Model.dirFreq(P, net, r, net.eDir[e]) > 0) {
          const dn = deny ? deny[e] : 0, stop=net.passingEdges?.get(e);
          const sec = stop && !stop.routes.some(i=>Model.dirFreq(P,net,i,net.eDir[e])>0) ? stop.sec : 0;
          const travel=net.eT0[e]+(sec+(trackDelay ? trackDelay[e] : 0))/60;
          c = travel * P.crowd[e] + wW * dn; t = travel + dn;
        }
        else c = INF;
      } else if (ty === 7) {
        // 接续不再经过另一个候车节点。下一区间仍照常计满载留乘及车厢拥挤。
        const link=net.relays[aux[e]], wait=relayWait(net,P,link,trackDelay,q);
        if(wait>=INF)c=INF;
        else {
          t=link.walk+wait+q;
          c=link.penalty+prm.walkW*link.walk+wW*(wait+q);
        }
      } else if (ty === 3) {
        const from = net.eFrom[e];
        if ((from >= N || open[from]) && open[net.eTo[e]]) { c = prm.walkW * net.eT0[e] + prm.opn + (prm.tpen - prm.xpen); t = net.eT0[e]; }   // 口岸换乘（与旧档迁移时的站外换乘）沿用原来的总惩罚
        else c = INF;
      } else if (ty === 4 || ty === 6) {   // 站内换乘与换乘通道（v3.7）
        if (Model.boardFreq(P, net, r) > 0) { c = prm.walkW * net.eT0[e] + wW * q; t = net.eT0[e] + q; }
        else c = INF;
      }
      if (net.shareCost && net.shareCost[e] && c < INF) c += net.shareCost[e] * (1 - CM.Metro.sharedRatio) * prm.xpen;
      cost[e] = c; tAct[e] = t;
      if (before !== cost[e] || beforeT !== tAct[e]) same = false;
    }
    return same;
  };
  // 排队延误（v3.7，分钟）：能力利用率 r 超过 free 开始排队，r = 1 时 at1，之后每超出 100% 加 slope，最多 max（限流）
  Model.queueMin = function (r) {
    const Q = CFG.metro.queue;
    if (!(r > Q.free)) return 0;
    if (r <= 1) return Q.at1 * (r - Q.free) / (1 - Q.free);
    return Math.min(Q.max, Q.at1 + Q.slope * (r - 1));
  };

  // ---------------- 单时段迭代 ----------------
  Model.prototype.metroSkim = function* (net, P, p, prm, store, localOnly = false) {
    const N = net.N, nn = net.nNodes, nE = net.nE;
    let key=skimKeys.get(net);if(key===undefined){key=++skimSerial;skimKeys.set(net,key);}
    let work = store.work;
    if (!work || work.cost.length !== nE || work.dist.length !== nn || work.open.length !== N) { store.valid=false; work = store.work = { cost: new Float32Array(nE), tAct: new Float32Array(nE), dist: new Float64Array(nn), dtm: new Float32Array(nn), dkm: new Float32Array(nn), open: new Uint8Array(N) }; }
    const cost = work.cost, tAct = work.tAct, open = work.open;
    // 本时段没有列车的路线不能乘坐（代价 INF，最短路走不通，不是长时间候车）：按各方向的频率判断。环线只停一个方向时，停的方向不能乘车，另一个方向照常；
    // 没有任何路线开行的车站这一时段关站，不能进出，也不能借站外换乘穿过
    let same=store.valid&&store.skimKey===key&&store.transferPen===prm.xpen;store.valid=false;
    if (!Model.fillMetroCosts(net, P, prm, cost, tAct, open)) same = false;
    if(same){store.valid=true;return;}
    // 中途取消的生成器不能把只完成一部分的最短路当成有效缓存。
    store.valid=false;
    // 工作线程分段计算（大线网，v2.3）：费用数组各段各拷一份交给线程，结果按行拷回
    if (!localOnly && !this.syncSolve && N >= 48 && SkimPool.ready()) {
      const reuse = store.parts; store.parts = null;
      const req = SkimPool.submit(net, cost.slice(), tAct.slice(), prm.xpen, reuse);
      yield* waitForWorker(SkimPool, req, () => req.left);
      if (!req.failed) {
        for (const r of req.parts) {
          const a = r.store, s0 = r.s0;
          store.gt.set(a.gt, s0 * N); store.tm.set(a.tm, s0 * N); store.km.set(a.km, s0 * N);
          a.gt = a.tm = a.km = null;   // 已拷入整表，不再占内存
          if ((r.part & 3) === 3 || (interacting() && N >= 256)) yield;
        }
        store.parts = req.parts; store.dq = store.order = store.nOrd = null;
        store.skimKey=key;store.transferPen=prm.xpen;store.valid=true;
        return;
      }
    }
    // 没有工作线程（或线程出错）：在主线程计算，路径表放在这份存储里（dq：各节点广义费用 × 100 取整，与线程上的 16 位表逐位一致）
    store.parts = null;
    if (!store.dq) {
      // 费用已钳在 0..65535，节点序号仅超出 16 位时才需宽表。
      store.dq = new Uint16Array(N * nn);
      store.order = nn <= 65536 ? new Uint16Array(N * nn) : new Int32Array(N * nn);
      store.nOrd = new Int32Array(N);
    }
    for (let s = 0; s < N; s++) {
      metroTree(net, cost, tAct, s, work, store, this.heap, prm.xpen);
      if ((s & 3) === 3) yield;
    }
    store.skimKey=key;store.transferPen=prm.xpen;store.valid=true;
  };

  // 把某时段的汽车行程表搬到需求表 od 的小区对排列上（v2.7.1）。原有的小区对保留原值；新出现的小区对按该出发小区已算出的
  // 小区对的平均车速（时间、里程与直线距离之比）估一个值，存成负数，下一次汽车分配算到后换成实算值（见 iterate 的 merge）。
  // 已算出的小区对少于 3 个时不估，与从未算到时一样留 0（方式选择按直线距离估）。同一排列直接返回，不复制
  // 每次需求表切换只合并一次有序的行。八个时段共用索引，不共享流量和估算值。
  // 两级弱引用不会把玩家曾用过的需求表串起来。
  const transitions = new WeakMap();
  function skimTransition(old, lay) {
    let targets = transitions.get(old);
    if (!targets) transitions.set(old, targets = new WeakMap());
    if (targets.has(lay)) return targets.get(lay);
    const from = new Int32Array(lay.n), added = new Uint8Array(lay.Z);
    let same = old.n === lay.n;
    for (let a = 0; a < lay.Z; a++) {
      let p = old.start[a], end = old.start[a + 1];
      for (let q = lay.start[a]; q < lay.start[a + 1]; q++) {
        const b = lay.dest[q];
        while (p < end && old.dest[p] < b) p++;
        if (p < end && old.dest[p] === b) from[q] = p + 1;
        else if (b !== a) added[a] = 1;
        if (from[q] !== q + 1) same = false;
      }
    }
    const result = { same, from, added };
    targets.set(lay, result);
    return result;
  }
  Model.prototype.alignSkims = function (P, od) {
    const lay = od.skim, old = P.skimLay, oT = P.skimT, oK = P.skimK;
    // 不把布局写进玩家存档。载入交通缓存、切换需求表和草案都由当前行程表确定布局。
    if (P.destRows !== lay.destRows && lay.destRows) {
      P.destRows = lay.destRows;
      const size = P.destRows.dest.length;
      if (P.desTot?.length !== size) {
        P.desTot = new Float32Array(size);
        P.desMetro = new Float32Array(size);
      }
    }
    // 只保留正式线网工作日早高峰的驾车需求，缓存读档时沿用同一数组布局。
    if (P === this.ctxs?.wd.per[0] && P.peakCars?.length !== lay.n) P.peakCars = new Float32Array(lay.n);
    const compatible = old && oT && oK && oT.length === old.n && oK.length === old.n && old.Z === lay.Z;
    if (old === lay && compatible) return lay;
    const move = compatible && skimTransition(old, lay);
    const oKP = compatible && P.skimKept?.length === old.n ? P.skimKept : null;
    if (move && move.same) {
      P.skimKept = oKP || new Uint8Array(lay.n);
      P.skimLay = lay;
      return lay;
    }
    const T = new Float32Array(lay.n), K = new Float32Array(lay.n), KP = new Uint8Array(lay.n);
    if (move) {
      const { from, added } = move, cx = this.zCx, cy = this.zCy, kmc = CFG.CELL_M / 1000;
      for (let q = 0; q < lay.n; q++) {
        const p = from[q] - 1;
        if (p < 0) continue;
        T[q] = oT[p]; K[q] = oK[p]; if (oKP) KP[q] = oKP[p];
      }
      // 仅新出现的跨区行程需要求比例。沿用原顺序累加，保留单精度舍入。
      for (let a = 0; a < lay.Z; a++) {
        if (!added[a]) continue;
        const q0 = lay.start[a], q1 = lay.start[a + 1];
        let sT = 0, sK = 0, sD = 0, nOk = 0;
        for (let q = q0; q < q1; q++) {
          const b = lay.dest[q];
          if (T[q] > 0 && b !== a) { sT += T[q]; sK += K[q]; sD += U.dist(cx[a], cy[a], cx[b], cy[b]) * kmc; nOk++; }
        }
        if (nOk < 3 || !(sD > 0)) continue;
        const rT = sT / sD, rK = sK / sD;
        for (let q = q0; q < q1; q++) {
          const b = lay.dest[q];
          if (from[q] || b === a) continue;
          const dd = U.dist(cx[a], cy[a], cx[b], cy[b]) * kmc;
          if (dd > 0) { T[q] = -dd * rT; K[q] = -dd * rK; }
        }
      }
    }
    P.skimT = T; P.skimK = K; P.skimKept = KP; P.skimLay = lay;
    return lay;
  };
  // 汽车行程时间（分钟）：小区 a → b，取某时段（默认工作日早高峰）的行程表；没有这个小区对或尚未算到时为 0
  // 只在玩家点开主路时追溯早高峰出行。不保存每条路径，反向搜索使用反向弧的实际行车时间。
  function* timesFromLink(road, times, start, reverse) {
    const dist = new Float64Array(road.nN).fill(Infinity), heap = new U.Heap(512);
    dist[start] = 0; heap.push(0, start);
    let steps = 0;
    while (heap.n) {
      const u = heap.pop(), du = heap.lastKey;
      if (du > dist[u]) continue;
      for (let k = road.outStart[u]; k < road.outStart[u + 1]; k++) {
        const a = road.outArc[k], v = road.arcTo[a], t = du + times[reverse ? a ^ 1 : a];
        if (t < dist[v]) { dist[v] = t; heap.push(t, v); }
      }
      if (++steps % 768 === 0) yield;
    }
    const zones = new Float64Array(road.zoneConn.length).fill(Infinity);
    for (let z = 0; z < zones.length; z++) {
      for (const c of road.zoneConn[z] || []) zones[z] = Math.min(zones[z], dist[c.node] + c.t);
    }
    return zones;
  }
  Model.prototype.roadFlowKey = function () {
    const P = this.ctxs.wd.per[0];
    if (this.retired || !this.settled || !this.trafficReady() || this.roadVer !== this.city.roadVersion ||
        !P.skimLay || P.skimLay !== this.od?.skim || P.peakCars?.length !== P.skimLay.n ||
        P.skimTime?.length !== this.road.nA || !P.skimKept) return null;
    return P.skimT;
  };
  Model.prototype.roadFlows = function* (link) {
    const road = this.road, P = this.ctxs.wd.per[0], layout = P.skimLay;
    if (!this.roadFlowKey() || road.links[link.id] !== link || link.cls < 3) return null;
    const G = carGraph(this), rep = this.carGroups(G).rep, rows = [[], []];
    const dist = (a, b) => Math.hypot(G.zx[a] - G.zx[b], G.zy[a] - G.zy[b]);
    for (let dir = 0; dir < 2; dir++) {
      const arc = link.id * 2 + dir;
      if (!(P.arcVol[arc] >= 0.5)) continue;
      const from = yield* timesFromLink(road, P.skimTime, road.arcFrom[arc], true);
      const to = yield* timesFromLink(road, P.skimTime, road.arcTo[arc], false);
      const pairs = new Map();
      for (let o = 0; o < this.Z; o++) {
        if (o % 16 === 0) yield;
        const start = rep[o], t0 = from[start] + P.skimTime[arc];
        if (!Number.isFinite(t0)) continue;
        for (let k = layout.start[o]; k < layout.start[o + 1]; k++) {
          const d = layout.dest[k], weight = P.peakCars[k], best = P.skimT[k];
          if (!(weight > 0 && best > 0) || P.skimKept[k] || d === o || d === start) continue;
          let via = t0 + to[d];
          // 远郊合并起点与 carRow 使用相同的接入修正。等长路径可能重合，结果只展示主要方向。
          if (start !== o) via = Math.max(via * .3, via + (dist(o, d) - dist(start, d)) * G.kmC * 1.2 / .5);
          if (Math.abs(via - best) > 0.0001 + best * 1e-6) continue;
          const key = this.zoneBlock[o] * this.B + this.zoneBlock[d];
          let pair = pairs.get(key);
          if (!pair) { pair = { o, d, weight: 0, max: 0 }; pairs.set(key, pair); }
          if (weight > pair.max) { pair.o = o; pair.d = d; pair.max = weight; }
          pair.weight += weight;
        }
      }
      // 单方向只绘制前三组起讫片区，无需对全部小区对排序。
      const top = rows[dir];
      let count = 0;
      for (const pair of pairs.values()) {
        if (++count % 2048 === 0) yield;
        if (top.length === 3 && pair.weight <= top[2].weight) continue;
        let i = top.length;
        while (i && pair.weight > top[i - 1].weight) i--;
        top.splice(i, 0, pair);
        if (top.length > 3) top.pop();
      }
    }
    return rows;
  };
  Model.prototype.carSkim = function (a, b, P) {
    P = P || this.ctxs.wd.per[0];
    const L = P.skimLay, T = P.skimT;
    if (!L || !T || T.length !== L.n || a < 0 || a >= L.Z) return 0;
    let lo = L.start[a], hi = L.start[a + 1] - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, v = L.dest[m]; if (v < b) lo = m + 1; else if (v > b) hi = m - 1; else return Math.abs(T[m]); }
    return 0;
  };
  Model.prototype.allocSkimStore = function (net, buf) {
    const N = net.N, nn = net.nNodes;
    const st = buf.skim;
    if (st && st.N === N && st.nn === nn) {
      if (st.gt.length !== N * N) { st.gt = new Float32Array(N * N); st.tm = new Float32Array(N * N); st.km = new Float32Array(N * N); st.valid = false; }   // 上次在方式选择线程手里被放弃
      return st;
    }
    buf.skim = { N: N, nn: nn, gt: new Float32Array(N * N), tm: new Float32Array(N * N), km: new Float32Array(N * N), pred: null, order: null, nOrd: null, parts: null, D: new Float32Array(N * N) };
    return buf.skim;
  };

  // 一个时段的一次完整迭代（buf 为该求解流程独占的临时缓冲区）。P.dt 为日类型（工作日 / 周末）
  // 远郊节点汇总的分组（v4.1）：活动密度低于 road.groupDens（人口 + 岗位 / km²）的小区按 2×2 小区成组（同一道路连通片），
  // 代表小区取组内人口岗位最多的；按道路图与年份缓存（城市发展会改变哪些小区算稀疏）
  Model.prototype.carGroups = function (G) {
    const y = Math.floor(this.year || 0), c = this._carGrp;
    if (c && c.G === G && c.y === y) return c;
    const Z = this.Z, rep = new Int32Array(Z), members = new Array(Z), th = (CFG.road && CFG.road.groupDens) || 0;
    for (let z = 0; z < Z; z++) rep[z] = z;
    if (th > 0) {
      const ZN = CFG.ZONE || 4, km2 = ZN * ZN * CFG.CELL_M * CFG.CELL_M / 1e6, cs = G.start, by = new Map();
      for (let z = 0; z < Z; z++) {
        if (cs[z] === cs[z + 1] || (this.zPop[z] + this.zJobs[z]) / km2 >= th) continue;
        const oc = carComp(G, z); if (oc < 0) continue;
        const k = Math.floor(this.zCx[z] / (2 * ZN)) + ',' + Math.floor(this.zCy[z] / (2 * ZN)) + ',' + oc;
        let a = by.get(k); if (!a) by.set(k, a = []); a.push(z);
      }
      for (const a of by.values()) {
        if (a.length < 2) continue;
        let r = a[0]; for (const z of a) if (this.zPop[z] + this.zJobs[z] > this.zPop[r] + this.zJobs[r]) r = z;
        members[r] = a.filter(function (z) { return z !== r; });
        for (const z of a) rep[z] = r;
      }
    }
    return (this._carGrp = { G: G, y: y, rep: rep, members: members });
  };
  // 目的地矩阵的边长是出行小区块数，八个时段逐轮复制会产生大量暂存数组。
  // 发布后只读，直到该时段再次计算才换入空表。求解中途刷新车队时仍复制未完成的表。
  const publishedDest = new WeakSet(), writingDest = new WeakSet();
  function beginDest(P) {
    if (publishedDest.has(P.desTot)) {
      P.desTot = new Float32Array(P.desTot.length);
      P.desMetro = new Float32Array(P.desMetro.length);
    } else {
      P.desTot.fill(0); P.desMetro.fill(0);
    }
    writingDest.add(P.desTot);
  }
  // 路段流量和耗时在每轮结束时整体写入。独立数组发布后只读，缓存大缓冲区中的视图仍单独复制。
  const publishedRoad = new WeakSet();
  function publishPeriod(P) {
    const o = { stats:P.stats, stable:P.stable };
    for (const k of ['arcVol','arcTime']) {
      const a = P[k];
      if (!a) continue;
      if (a.byteLength !== a.buffer.byteLength) o[k] = a.slice();
      else { publishedRoad.add(a); o[k] = a; }
    }
    if (P.trackPlan?.length) o.trackPlan = P.trackPlan.slice();
    for (const k of ['freq','freqDir','needDir','load','stIn','stOut','stXfer','dG','dX','dP','stPlat','dL','deny','stBoard','zTrips','zMetro','zCW','zCT','mode','zMode','zGap','homeTrips','homeMetro','homeWorkMetro','zCarPotential']) {
      if (P[k]) o[k] = P[k].slice();
    }
    if (P.desTot && P.desMetro) {
      o.destRows = P.destRows;
      if (writingDest.has(P.desTot)) {
        o.desTot = P.desTot.slice(); o.desMetro = P.desMetro.slice();
      } else {
        publishedDest.add(P.desTot);
        o.desTot = P.desTot; o.desMetro = P.desMetro;
      }
    }
    return o;
  }
  // 回包已整体验证。站间需求和汽车需求在回调中交换缓冲，剩余统计保持原数组引用。
  function copyModeTotals(K, out) {
    for (const key of OD_OUT) if (key !== 'carDem' && key !== 'DS' && out[key]) K[key].set(out[key]);
  }
  function recycleModeTotals(slot, out) {
    const transfer = OD_OUT.filter(key => out[key]).map(key => out[key].buffer);
    slot.w.postMessage({ type:'recycle', data:out }, transfer);
  }
  function* finishModeBatch(req, K) {
    const {slot, out} = req.batch;
    req.batch = null;
    if (!req.alive()) return false;
    // 交互时把一次完整的统计提交放到自己的时间片。显示和存档始终读完整一组。
    copyModeTotals(K, out);
    yield;
    // 线程已被回收或用于下一批时不再发送旧缓冲，避免覆盖下一批的工作区。
    if (!slot.req && OdPool.list?.includes(slot)) {
      try { recycleModeTotals(slot, out); }
      catch (e) { OdPool.fail(e); } // 已提交的结果不能重复补算
    }
    return req.alive();
  }
  Model.prototype.iterate = function* (net, P, p, opts) {
    opts = opts || {};
    const freeze = !!opts.freeze;
    const buf = opts.buf || this.liveBuf;
    // 同一工作区只归当前迭代持有，避免旧回包把新一轮的需求数组转交给线程。
    const iteration = buf.iteration = (buf.iteration || 0) + 1;
    const prm = this.params();
    const signature=P.solveSignature;
    if(!signature||signature.net!==net||signature.od!==this.od||signature.year!==this.year||signature.fare!==Model.fareKey(this.fare)||signature.road!==this.roadVer||signature.habit!==(this.habitVer||0)){
      P.solveSignature={net,od:this.od,year:this.year,fare:Model.fareKey(this.fare),road:this.roadVer,habit:this.habitVer||0};P.solveSteps=0;P.quiet=0;P.stable=false;P.reviewLimit=0;
    }
    const Z = this.Z, od = this.od, fn = this.fn, F = fn.F, NZ = fn.NZ;
    const hostZ = fn.hostZ, nx = fn.nx, ny = fn.ny, facWe = fn.we;
    const N = net ? net.N : 0;
    const T = CFG.trips, dt = P.dt === 'we' ? 'we' : 'wd', SPL = T.split[dt], hrs = this.pHours[p];
    // 各目的本时段的系数：日类型倍数 × 时段占比 ÷ 小时数（去程 co、返程 cr）
    const co = new Float64Array(NPK), cr = new Float64Array(NPK), WM = dt === 'we' ? this.weekendMult(this.year) : null;
    for (let q = 0; q < NPK; q++) { const m = WM ? WM[q] : 1; co[q] = m * SPL[PK[q]].o[p] / hrs; cr[q] = m * SPL[PK[q]].r[p] / hrs; }
    const facW = dt === 'we';
    const border = CM.DATA.cityLink?.frontier, firstLink = border ? fn.list.findIndex(f => f.intercity) : -1;
    const rush = border && !facW ? 0.64 : 0;
    const borderO = (1 - rush) * co[5] + rush * (border?.outbound ? SPL.hw.o[p] : SPL.hw.r[p]) / hrs;
    const borderR = (1 - rush) * cr[5] + rush * (border?.outbound ? SPL.hw.r[p] : SPL.hw.o[p]) / hrs;
    const IND = T.induced;
    this.allocStatArrays(P);
    // 自动存档可能落在一次后台迭代中途，保留该步开始前的数据。
    // 读档、月结和预测期间不写这份状态，避免对八个时段重复分配数组。
    if (!freeze && !this.solving && !opts.pred && buf !== this.predBuf) {
      const start = { epoch: this.epoch, full: !!opts.fullSkim, metro: {}, out: {} };
      for (const k of WARM_METRO) if (P[k]) start.metro[k] = P[k].slice();
      for (const k of WARM_OUT) if (P[k]) start.out[k] = P[k].slice();
      P.warmStart = start;
    }
    let store = null;
    const hasMetro = net && net.R > 0;
    if (hasMetro) { store = this.allocSkimStore(net, buf); yield* this.metroSkim(net, P, p, prm, store); store.D.fill(0); }
    // ---- 方式选择 ----
    const lay = this.alignSkims(P, od);
    if (!buf.carDem || buf.carDem.length !== lay.n) buf.carDem = new Float32Array(lay.n);
    if (!buf.hasCar || buf.hasCar.length !== Z) buf.hasCar = new Uint8Array(Z);
    let carDem = buf.carDem;
    const hasCar = buf.hasCar;
    hasCar.fill(0);
    const st = { trips: 0, metro: 0, car: 0, timeSum: 0, commTrips: 0, commTime: 0, fare: 0, metroPkm: 0, vkt: 0, carPkm: 0, congNum: 0, congDen: 0, crowdPkm: 0, metroTime: 0, carTime: 0,
      tHW: 0, tSC: 0, tSH: 0, tMD: 0, tLZ: 0, tHB: 0, mHW: 0, mSC: 0, mSH: 0, mMD: 0, mLZ: 0, mHB: 0, ind: 0, indM: 0 };
    const pT = new Float64Array(NPK), pM = new Float64Array(NPK);
    const skT = P.skimT, skK = P.skimK;
    const acc = hasMetro ? net.acc : null;
    const accOk = acc && acc.NZ === NZ && acc.facKey === fn.key;   // 接驳表与设施节点一致（城市刷新与网络同步之间的过渡状态下只用小区部分）
    const kmPerCell = CFG.CELL_M / 1000;
    const prevMix = hasMetro && !freeze ? ((!opts.pred && buf !== this.predBuf && P.warmStart?.epoch === this.epoch ? P.warmStart.out : null) || CM.Mobility?.snapshot(P)) : null;
    P.mode.fill(0); P.zMode.fill(0); P.zGap.fill(0); P.homeTrips.fill(0); P.homeMetro.fill(0); P.homeWorkMetro.fill(0); P.zCarPotential.fill(0); P.stExtra.fill(0); P.stMode.fill(0); P.stPurpose.fill(0); P.stFrom.fill(0); P.stTo.fill(0);
    beginDest(P); P.zTrips.fill(0); P.zMetro.fill(0); P.zAccess.fill(0); P.zCW.fill(0); P.zCT.fill(0);
    P.zDest.fill(0); P.zDestM.fill(0); P.fIn.fill(0); P.fInM.fill(0); P.fOut.fill(0); P.fOutM.fill(0); P.fP.fill(0); P.fPM.fill(0); P.fAccess.fill(0);
    const bgn = P.bgDS && CM.BgNet ? CM.BgNet.forModel(this, prm) : null, bgS = new Float64Array(4);
    if (P.bgDS) { P.zBgR.fill(0); P.zBgF.fill(0); P.bgDS.fill(0); }
    // 小区与设施坐标只在重新生成设施表时变化，地图尺寸不随时段改变。
    const sector = fn.sector ||= Uint8Array.from(nx, (x,i) =>
      Math.max(0, Math.min(7, x * 8 / this.city.W | 0)) + 8 * Math.max(0, Math.min(7, ny[i] * 8 / this.city.H | 0)));
    // 固定容量的直映表只缓存本轮最优选站。冲突时按同一公式重算，不舍弃任何 OD。
    const choiceSize = hasMetro ? Math.min(lay.nCk, CM.frameBudget?.touch ? 32768 : 65536) * 3 : 0;
    const t = od.t;
    // 方式选择的输入与统计数组（每次迭代一次性组装，见 odOrigin）
    const S = new Float64Array(13), fp = Model.fareParams(this.fare), bg = CM.Eras ? CM.Eras.bg(this.year, net?.C, P.freq) : null;
    const JN = CM.Juris?.on() && (CM.DATA.juris.customs || CM.Juris.list().some(x => x.fare !== 1)) ? (this._jzN && this._jzN.od === od && this._jzN.fn === fn ? this._jzN.a : (this._jzN = { od: od, fn: fn, a: CM.Juris.nodes(this) }).a) : null;
    const fk = JN ? [CM.Juris.fareK(0, this.year), CM.Juris.fareK(1, this.year)] : null, fx = fk ? (CM.Juris.open() ? Math.max(fk[0], fk[1]) : fk[0] + fk[1]) : 0,   // 跨城：有边界时两段各付，不设边界时一次付费（按较高的一城）
      fsc = function (k) { const f0 = this.fare; return Object.assign({}, f0, { flat: f0.flat * k, inc: (f0.inc || 0) * k, cap: (f0.cap || 0) * k }); }.bind(this);
    const K = { Z: Z, N: N, odStart: od.start, odDest: od.dest, t0: t[0], t1: t[1], t2: t[2], t3: t[3], t4: t[4], t5: t[5],
      co: co, cr: cr, cO: new Float64Array(NPK), cR: new Float64Array(NPK), facW: facW, facWe: facWe, borderStart: firstLink < 0 ? Z + F : Z + firstLink, borderO, borderR, odOk: od.F === F && od.key === fn.key,
      hostZ: hostZ, nx: nx, ny: ny, skT: skT, skK: skK, kmPerCell: kmPerCell, pkO: lay.pkO, pkR: lay.pkR, ckR: lay.ckR,
      cpk: prm.cpk, park: prm.park, vot: prm.vot, carAccess: prm.carAccess, walkW: prm.walkW, occ: prm.occ, theta: prm.theta, fareFlat: this.fareFor(0),
      fareKm0: fp.km0, fareStep: fp.step, fareInc: fp.inc, fareCap: fp.cap, fareTab: Model.fareTab(this.fare, this.year, prm.vot),
      jzN: JN, jCross: JN ? CM.Juris.customs(this.year) : 0, fareKs: fk ? Float32Array.from([fk[0], fk[1], fx]) : null,
      fareTabs: fk ? [fk[0], fk[1], fx].map(function (k) { return Model.fareTab(fsc(k), this.year, prm.vot); }, this) : null,
      bgShare: bg ? bg.share * (1 - (net && CM.Takeover ? CM.Takeover.bgCut(net.C.net, this.year) : 0)) : 0, bgSpeed: bg ? bg.speed : 1, bgWait: bg ? bg.wait : 0, bgFare: bg ? bg.fare : 0, roadKeep: bg ? bg.keep : 0, bgRoad: bg && bg.road != null ? bg.road : -1, bgSlow: bg ? bg.slow || 1 : 1,
      acc: acc, accOk: !!accOk, choiceSize: choiceSize, stTheta: CFG.choice.stTheta || 0.2, stGap: CFG.choice.stGap || 12, skimStore: store, gtS: store ? store.gt : null, tmS: store ? store.tm : null, kmS: store ? store.km : null, DS: store ? store.D : null,
      perMin: IND.perMin, capSh: IND.cap.sh, capLz: IND.cap.lz,
      habit: this.habit && this.habit.length === Z ? this.habit : null, habAsc: CFG.habit ? CFG.habit.asc : 0, habLite: CFG.habit ? CFG.habit.carLite : 0, hubAsc: CFG.choice.hubAsc || 0, hubFeed: CFG.choice.hubFeed || null, mAsc: CFG.choice.metroAsc || 0, service: metroService[p],
      hubEligible: fn.hubEligible ||= Uint8Array.from(fn.list, f => f.T?.hub && !f.ext?.gate),
      mode: P.mode, zMode: P.zMode, zGap: P.zGap,
      homeTrips: P.homeTrips, homeMetro: P.homeMetro, homeWorkMetro: P.homeWorkMetro, zCarPotential: P.zCarPotential, stExtra:P.stExtra, stMode: P.stMode, stFrom: P.stFrom, stTo: P.stTo, stPurpose: P.stPurpose,
      year: this.year, walkRate: 1000 / CFG.walk.mPerMin, sector, outer:od.outer, regions:od.regions, rebalance:od.rebalance, facBonus:od.facBonus, localKm: od.localKm, seniors: od.groups?.senior,
      iterBuffer: buf, carDem: carDem, hasCar: hasCar, S: S, pT: pT, pM: pM, zTrips: P.zTrips, zMetro: P.zMetro, zAccess: P.zAccess, zCW: P.zCW, zCT: P.zCT, zJ: this.zJobs, destIndex: lay.destRows.index, desTot: P.desTot, desMetro: P.desMetro,
      zDest: P.zDest, zDestM: P.zDestM, fIn: P.fIn, fInM: P.fInM, fOut: P.fOut, fOutM: P.fOutM, fP: P.fP, fPM: P.fPM, fAccess:P.fAccess,
      bgNB: bgn ? bgn.NB : 0, bgG: bgn ? bgn.G : null, bgA: bgn ? bgn.A : null, bgF: bgn ? bgn.F : null, bgKM: bgn ? bgn.KM : null, bgZs: bgn ? bgn.zs : null, bgZg: bgn ? bgn.zg : null, bgZt: bgn ? bgn.zt : null, bgMax: bgn ? bgn.max : 0,
      zBgR: bgn ? P.zBgR : null, zBgF: bgn ? P.zBgF : null, bgDS: bgn ? P.bgDS : null, bgS: bgn ? bgS : null };
    K.busPeriod = busPeriod(p, dt, this.year);
    K.hour = CM.Mobility?.hours(this, od, dt, p, co, cr);
    K.adopt = net === this.net ? this.adoption : CM.Mobility?.adopt(this,net);
    K.quality = hasMetro ? CM.Mobility.service(net,P) : null;
    // 步行圈内只有停运站时，允许转向道路接驳；不改写各时段和草案共用的静态覆盖表。
    if (acc && net.C.serviced.some((served, i) => served && !store.work.open[i])) {
      K.activeCoverage = this.serviceCoverage(acc, store.work.open).zCov;
    }
    let odDone = false;
    if (!this.syncSolve && OdPool.ready()) {
      const self = this, isPred = !!opts.pred || buf === this.predBuf, ep = isPred ? this.predEpoch : this.epoch;
      const req = OdPool.submit(this, K, od, fn, function () { return buf.iteration === iteration && !self.retired && (isPred ? self.predEpoch === ep : self.epoch === ep); });
      yield* waitForWorker(OdPool, req, () => req.done ? 0 : 1);
      if (!req.alive()) return;
      if (req.batch && !(yield* finishModeBatch(req, K))) return;
      odDone = !req.failed;
      if (odDone) carDem = K.carDem;
      // 行程时间表在线程手里时出了错：重新算一遍，再在主线程做方式选择
      if (!odDone && store && !(store.gt.length === N * N)) {
        store.gt = new Float32Array(N * N); store.tm = new Float32Array(N * N); store.km = new Float32Array(N * N); store.valid = false; store.parts = null;
        yield* this.metroSkim(net, P, p, prm, store);
        K.gtS = store.gt; K.tmS = store.tm; K.kmS = store.km;
      }
    }
    if (!odDone) {
      carDem.fill(0);
      if (choiceSize) {
        if (buf.choice?.length !== choiceSize) { buf.choice = new Int8Array(choiceSize); buf.chW = new Float32Array(choiceSize); buf.tags = new Uint32Array(choiceSize / 3); }
        buf.tags.fill(0); K.tags = buf.tags;
        K.choices = buf.choice; K.chW = buf.chW;
      }
      // 与后台线程一致，每时段只整理一次输入字段。保留全部统计数组引用，避免逐对出行反复查找动态属性。
      const flatK = { ...K };
      for (let i = 0; i < Z; i++) {
        odOrigin(flatK, i);
        if ((i & 7) === 7 || ((i & 1) && interacting())) yield;
      }
    }
    writingDest.delete(P.desTot);
    st.trips = S[0]; st.metro = S[1]; st.car = S[2]; st.timeSum = S[3]; st.carTime = S[4]; st.metroTime = S[5]; st.fare = S[6]; st.carPkm = S[7]; st.vkt = S[8];
    st.commTrips = S[9]; st.commTime = S[10]; st.ind = S[11]; st.indM = S[12];
    if (bgn) { st.bg = bgS[0]; st.bgFerry = bgS[1]; st.bgPkm = bgS[2]; }
    for (let k = 0; k < NPK; k++) { st[TKEY[k]] = pT[k]; st[MKEY[k]] = pM[k]; }
    // ---- 地铁客流加载与自动运营 ----
    if (hasMetro) {
      const nn = net.nNodes, nE = net.nE;
      let work = buf.metroLoad;
      if (!work || !work.tw || work.load.length !== nE || work.tw.pos.length !== nn || work.stIn.length !== N || work.lFlow.length !== (net.nL || 0)) work = buf.metroLoad = { load: new Float32Array(nE), tw: loadTemp(nn, nE), stIn: new Float32Array(N), stOut: new Float32Array(N), stBoard: new Float32Array(N), alight: new Float32Array(N), xIn: new Float32Array(N), lFlow: new Float64Array(net.nL || 0) };
      const load = work.load, stIn = work.stIn, stOut = work.stOut;
      load.fill(0); stIn.fill(0); stOut.fill(0);
      const rTh = CFG.choice.rtTheta || 0.3, rGap = CFG.choice.rtGap || 12;
      // 客流分摊（v2.6 分段；v3.7 按快慢分摊）：有线程时在线程上按段计算，主线程只合计；否则按同样的分段在主线程算，结果逐位一致
      let loaded = false;
      if (store.parts && !this.syncSolve && SkimPool.ready()) {
        const parts = store.parts; store.parts = null; store.valid = false;
        const req = SkimPool.submitLoad(net, parts, store.D, N, store.work.cost, rTh, rGap);
        yield* waitForWorker(SkimPool, req, () => req.left);
        if (!req.failed) {
          for (let b = 0; b < req.parts.length; b++) {
            const r = req.parts[b], pl = r.load, a = r.stIn, c = r.stOut;
            for (let e = 0; e < nE; e++) load[e] += pl[e];
            for (let q = 0; q < N; q++) { stIn[q] += a[q]; stOut[q] += c[q]; }
            parts[b].store.dq = r.dq; parts[b].store.order = r.order; parts[b].store.nOrd = r.nOrd;
            if ((b & 3) === 3 && nE >= 2048 && interacting()) yield;
          }
          store.parts = parts; store.valid = true;
          loaded = true;
        }
      }
      if (!loaded) {
        // 分段路径已转移，主线程回退需要本地完整路径，即使此时线程池恢复也不能再生成分段表。
        if (!store.dq) { store.valid = false; yield* this.metroSkim(net, P, p, prm, store, true); }
        if (store.dq) {
          const k = Math.min(N, SKIM_BLOCKS), out = work.block ||= { load: new Float32Array(nE), stIn: new Float32Array(N), stOut: new Float32Array(N) };
          for (let b = 0; b < k; b++) {
            const s0 = Math.floor(N * b / k), s1 = Math.floor(N * (b + 1) / k); if (s1 <= s0) continue;
            out.load.fill(0); out.stIn.fill(0); out.stOut.fill(0);
            metroLoadBlock(N, nn, net, store.work.cost, store.D, 0, store.dq, store.order, store.nOrd, 0, s0, s1, out, work.tw, rTh, rGap);
            for (let e = 0; e < nE; e++) load[e] += out.load[e];
            for (let q = 0; q < N; q++) { stIn[q] += out.stIn[q]; stOut[q] += out.stOut[q]; }
            yield;
          }
        }
      }
      if (!freeze) {
        // 停运后只清除部分边会留下没有进站来源的乘客。旧路径失效时，本时段整组使用新分配。
        let lam = opts.metroLam || 0.5;
        const blocked = store.work.cost;
        for (let e = 0; e < nE; e++) if (blocked[e] >= INF && P.load[e] > 0) { lam = 1; break; }
        // 平滑仅调整分布，总量取本轮结果。
        let rawIn = 0, oldIn = 0;
        for (let s = 0; s < N; s++) { rawIn += stIn[s]; oldIn += P.stIn[s]; }
        const smoothIn = oldIn * (1 - lam) + rawIn * lam, total = smoothIn > 0 ? rawIn / smoothIn : 1;
        CM.Mobility?.blend(P,prevMix,lam,total);
        for (let e = 0; e < nE; e++) { const old = P.load[e]; P.load[e] = (old * (1 - lam) + load[e] * lam) * total; }
        const stBoard = work.stBoard, alight = work.alight, xIn = work.xIn, lFlow = work.lFlow;
        stBoard.fill(0); alight.fill(0); xIn.fill(0); if (lFlow.length) lFlow.fill(0);
        const eSt = net.eSt, eTy = net.eType, eAux = net.eAux, CL = net.C.links || [];
        for (let e = 0; e < nE; e++) {
          const ty = eTy[e], v = P.load[e]; if (!(v > 0)) continue;
          if (ty === 7) {
          // 计一次下车和一次上车，不把接续算成新进站、另一次线路客流或跨线通道换乘。
          const s=eSt[e]; stBoard[s]+=v; alight[s]+=v;
          if(net.relays[eAux[e]].split)xIn[s]+=v;
        }
        else if (ty === 0) stBoard[eSt[e]] += v;
          else if (ty === 1) alight[eSt[e]] += v;
          else if (ty === 4 && net.eLeg[e] < 0) { alight[eSt[e]] += v; xIn[eSt[e]] += v; }   // 站内换乘：在本站下车再上另一条线
          else if (ty === 6) { const L = CL[eAux[e]]; if (L) { alight[L.a === eSt[e] ? L.b : L.a] += v; xIn[eSt[e]] += v; lFlow[eAux[e]] += v; } }   // 换乘通道：在另一端下车
        }
        // 排队延误（v3.7）：进出站闸机（站厅规模）、站内换乘、站台上下车与换乘通道分别对照能力；平滑一半，避免逐轮来回跳
        const mc = CFG.metro, capG = net.C.capG, capX = net.C.capX, capP = net.C.capP, QM = Model.queueMin, QB = 0.5;
        for (let s = 0; s < N; s++) {
          P.stIn[s] = (P.stIn[s] * (1 - lam) + stIn[s] * lam) * total;
          P.stOut[s] = (P.stOut[s] * (1 - lam) + stOut[s] * lam) * total;
          P.stBoard[s] = stBoard[s];
          P.stXfer[s] = xIn[s];
          P.stPlat[s] = stBoard[s] + alight[s];
          const cg = capG ? capG[s] : mc.stationCap[net.C.stations[s].size], cx = capX ? capX[s] : cg, cp = capP ? capP[s] : cg;
          const design = net.C.stationFlow?.[s], station = design && CM.StationFlow.loads(design,P.stIn[s],P.stOut[s],P,p,this,net,QB);
          P.dG[s] = P.dG[s] * (1 - QB) + QM(station ? station.gateRatio : (P.stIn[s] + P.stOut[s]) / cg) * QB;
          P.dX[s] = P.dX[s] * (1 - QB) + (station ? station.xferQueue : QM(P.stXfer[s] / cx)) * QB;
          P.dP[s] = P.dP[s] * (1 - QB) + QM(P.stPlat[s] / cp) * QB;
        }
        for (let k = 0; k < lFlow.length && k < P.dL.length; k++) P.dL[k] = P.dL[k] * (1 - QB) + QM(lFlow[k] / (CL[k] ? CL[k].cap : 1e9)) * QB;
        // 发车频率。所需频率取「线路最低服务水平」（按站数、站距）与「最大断面客流所需」中的较大者；
        // v2.5 车队：有车队计划的线路（fleetOf）只能用投入的列车——智能调度在已有列车范围内取所需频率，手动按玩家设定的本时段列车数；
        // 列车不够时低运力运行（满载、拥挤与候车随之增加）。环线两个方向分别计算。没有车队计划的（开始界面背景等）照旧自动配车
        const plan = this.fleetOf(net);
        if (!P.freqDir || P.freqDir.length !== 2 * net.R) { P.freqDir = new Float32Array(2 * net.R); P.needDir = new Float32Array(2 * net.R); for (let r = 0; r < net.R; r++) P.freqDir[2 * r] = P.freqDir[2 * r + 1] = P.needDir[2 * r] = P.needDir[2 * r + 1] = P.freq[r]; }
        const shareNeed = net.sharedSec ? this.shareSections(net, P, plan, p) : null;   // 共用区间：合计客流按运力分摊，所需频率按合计断面（小交路补足中段）
        for (let r = 0; r < net.R; r++) {
          const rt = net.C.routes[r], re = net.rideEdge[r], fp = plan && plan[r], nd = rt.loop ? 2 : 1;
          const cap0 = fp ? fp.cap : rt.cap, cap1 = fp?.reverse?.cap ?? cap0;
          for (let d = 0; d < nd; d++) {
            const cap = d ? cap1 : cap0, cycle = rt.passingStops ? CM.Metro.serviceCycle(rt,plan,p,d) : rt.cycleSec;
            const floor = Model.serviceFloor(rt, p, cycle);
            let mx = 0;
            for (let q = d; q < re.length; q += nd) if (P.load[re[q]] > mx) mx = P.load[re[q]];
            const need = shareNeed && shareNeed[r] != null ? U.clamp(Math.max(shareNeed[r], floor), 1, mc.fMax) : U.clamp(Math.max(mx / (cap * mc.targetLF), floor), 1, mc.fMax), k = 2 * r + d;
            P.needDir[k] = need;
            let f = (net.sharedTracks ? P.trackPlan[k] : P.freqDir[k]) * 0.55 + need * 0.45;
            if (fp) { const per = 3600 / Math.max(60, cycle); f = fp.manual ? Math.min(mc.fMax, Math.min(fp.manual[d][p], fp.avail[d]) * per) : Math.min(f, mc.fMax, fp.avail[d] * per); }
            P.freqDir[k] = f; if (nd === 1) { P.freqDir[k + 1] = f; P.needDir[k + 1] = need; }
          }
          P.freq[r] = nd === 2 ? (P.freqDir[2 * r] + P.freqDir[2 * r + 1]) / 2 : P.freqDir[2 * r];

        }
        if (net.sharedTracks) { P.trackPlan.set(P.freqDir); dispatchShared(net,P,plan,p); }
        for (let r = 0; r < net.R; r++) {
          const rt = net.C.routes[r], re = net.rideEdge[r], fp = plan && plan[r];
          const cap0 = fp ? fp.cap : rt.cap, cap1 = fp?.reverse?.cap ?? cap0;
          for (let q = 0; q < re.length; q++) {
            const e = re[q];
            const d = rt.loop ? (q & 1) : 0, fdir = P.freqDir[2 * r + d], LF = P.load[e] / Math.max(1, fdir * (d ? cap1 : cap0));
            let cf = 1;
            if (LF > 0.6) cf = 1 + 0.25 * Math.min(1, (LF - 0.6) / 0.4);
            if (LF > 1) cf = 1.25 + 1.6 * (LF - 1);
            const oldCrowd = P.crowd[e]; P.crowd[e] = Math.min(3.5, oldCrowd * 0.5 + cf * 0.5);
            // 满载上不去（v3.7）：超载部分的乘客要多等车，按超载比例 × 发车间隔计，计入下一轮的路线选择
            const dn = LF > 1 && fdir > 0 ? Math.min(15, Math.min(2, LF - 1) * 60 / fdir * (mc.deny || 0)) : 0;
            P.deny[e] = P.deny[e] * 0.5 + dn * 0.5;

            // 超载客公里与总客公里均按实际分配后的同一组区间流量统计。
            const pkm = P.load[e] * net.eKm[e];
            st.metroPkm += pkm;
            if (LF > 1) st.crowdPkm += pkm;
          }
        }
      }
    }
    // ---- 汽车分配（起点分块并行，见 carOriginRow；工作线程不可用或同步求解时在主线程逐起点计算，结果相同） ----
    const road = this.road, nA = road.nA, G = carGraph(this);
    let work = buf.roadWork;
    // 正常并行时主线程只合并流量，缺块补算时才创建整套路网搜索缓冲。
    if (!work || work.G !== G) work = buf.roadWork = { G, aux: new Float32Array(nA) };
    const aux = work.aux;
    aux.fill(0);
    if (work.accN) work.accN.fill(0);
    const connStart = this.roadData.start;
    const zPop = this.zPop, fullSkim = !!opts.fullSkim, iters = P.iters, time = P.arcTime;
    const runList = [], shareL = [];
    const needRun = function (o) { return lay.start[o] !== lay.start[o + 1] && connStart[o] !== connStart[o + 1] && (hasCar[o] || (fullSkim && zPop[o] > 0) || iters === 0); };
    // 远郊节点汇总（v4.1 性能，玩家建议）：人少的远郊小区按 2×2 小区成组，组内共用代表小区的一棵路网最短路树（carGroupRows），
    // 同组其他小区的行程按距离差修正；市区小区仍各算各的。组在起点列表里连续排列，块边界不切开组
    const CG = this.carGroups(G);
    for (let o = 0; o < Z; o++) {
      const rp = CG.rep[o];
      if (rp !== o) continue;
      const mem = CG.members[o];
      if (!mem) { if (needRun(o)) { runList.push(o); shareL.push(0); } continue; }
      let any = needRun(o); for (const z of mem) if (needRun(z)) any = true;
      if (!any) continue;
      runList.push(o); shareL.push(0);
      for (const z of mem) if (needRun(z)) { runList.push(z); shareL.push(1); }
    }
    const share = Uint8Array.from(shareL);
    const nRun = runList.length, bounds = [];
    for (let b = 0; b <= CAR_BLOCKS; b++) { let v = Math.floor(b * nRun / CAR_BLOCKS); while (v < nRun && share[v]) v++; bounds.push(Math.max(v, b ? bounds[b - 1] : 0)); }
    bounds[CAR_BLOCKS] = nRun;
    // 每个起点只算行程表里有的终点（lay.dest[lay.start[o]..lay.start[o+1])，升序），需求 carDem 与之对齐
    const pS = lay.start, pD = lay.dest;
    let res = null;
    if (nRun && !this.syncSolve && CarPool.ready()) {
      const self = this, isPred = !!opts.pred || buf === this.predBuf, ep = isPred ? this.predEpoch : this.epoch, blocks = [];
      const generation = CarPool.list;
      for (let b = 0; b < CAR_BLOCKS; b++) {
        blocks.push(carPacket(runList, bounds[b], bounds[b + 1], share, pS, pD, carDem, Z));
        // 仍按固定的 32 块提交和归并。只分摊打包耗时，生成器在预算内可连续推进。
        if ((b & 3) === 3 && b + 1 < CAR_BLOCKS && interacting()) yield;
      }
      // 切片期间别的迭代可能触发回退或换图。不可向已停止的线程池追加无人领取的任务。
      const alive = () => !self.retired && (isPred ? self.predEpoch === ep : self.epoch === ep);
      if (!alive()) return;
      if (generation === CarPool.list && !CarPool.off) {
        const req = CarPool.submit(G, time, blocks, alive);
        yield* waitForWorker(CarPool, req, () => req.remaining);
        res = req.res;
      }
    }
    // 按块顺序合并：行程时间表逐个小区对写回，路段流量逐块相加；缺少的块（工作线程失败）在主线程补算。
    // 算到的值覆盖；不可达的保留原值，但新小区对的估算值（负数）改回 0（与从未算到时一样，用直线距离估）
    if (!P.skimKept || P.skimKept.length !== skT.length) P.skimKept = new Uint8Array(skT.length);
    const kept = P.skimKept;
    const merge = function (a0, len, rT, rK, off) {
      for (let q = 0; q < len; q++) {
        const v = rT[off + q], at = a0 + q;
        if (v === v) { skT[at] = v; skK[at] = rK[off + q]; kept[at] = 0; }
        else if (skT[at] < 0) { skT[at] = 0; skK[at] = 0; kept[at] = 0; }
        else if (skT[at] > 0) kept[at] = 1;
      }
    };
    let rowT = work.rowT, rowK = work.rowK, tP;
    for (let b = 0; b < CAR_BLOCKS; b++) {
      const i0 = bounds[b], i1 = bounds[b + 1];
      if (i0 === i1) continue;
      const r = res && res[b];
      let auxB;
      if (r) {
        let off = 0;
        for (let i = i0; i < i1; i++) { const o = runList[i], a0 = pS[o], len = pS[o + 1] - a0; merge(a0, len, r.rowsT, r.rowsK, off); off += len; }
        auxB = r.aux;
      } else {
        if (!work.accN) { Object.assign(work, carWork(G)); work.auxB = new Float32Array(nA); }
        auxB = work.auxB; auxB.fill(0);
        if (!tP) tP = carTimes(G, time, work.tP);
        for (let i = i0; i < i1;) {
          let j = i + 1; while (j < i1 && share[j]) j++;
          let tot = 0; const offs = []; for (let k = i; k < j; k++) { offs.push(tot); tot += pS[runList[k] + 1] - pS[runList[k]]; }
          if (!rowT || rowT.length < tot) { rowT = work.rowT = new Float32Array(Math.max(tot, 256)); rowK = work.rowK = new Float32Array(rowT.length); }
          rowT.fill(NaN, 0, tot); rowK.fill(NaN, 0, tot);
          if (j === i + 1) { const o = runList[i]; carOriginRow(G, tP, o, pD, pS[o], pS[o + 1], carDem, work, rowT, rowK, pS[o], auxB); }
          else carGroupRows(G, tP, runList, i, j, function (k) { const o = runList[k]; return [pS[o], pS[o + 1], pS[o] - offs[k - i]]; }, pD, carDem, work, rowT, rowK, auxB);
          for (let k = i; k < j; k++) { const o = runList[k]; merge(pS[o], pS[o + 1] - pS[o], rowT, rowK, offs[k - i]); }
          if (((i ^ j) & 2) === 2) yield;
          i = j;
        }
      }
      const step = nA > 32768 && interacting() ? 32768 : nA;
      for (let start = 0; start < nA; start += step) {
        const end = Math.min(start + step, nA);
        for (let a = start; a < end; a++) aux[a] += auxB[a];
        if (end < nA) yield;
      }
      if (r) { res[b] = null; CarPool.recycle(auxB); }
      yield; // 分块合并也遵守主线程时间切片，避免一次吞掉所有工作线程的结果。
    }
    if (P === this.ctxs.wd.per[0] && !opts.pred) P.peakCars.set(carDem);
    CM.Mobility?.writeModes(P,st);
    if (freeze) { P.stats = st; P.facKey = fn.key; return; }
    const A = CFG.road.bprA, capF = this.capF || 1;
    // 弹性需求先按总量投影，再对实际 BPR 成本做线搜索。固定 0.4 混合会使近似等价道路反复抢走整股客流。
    let demand=0;for(let k=0;k<carDem.length;k++)demand+=carDem[k];
    const scale=P.demandTotal>1e-6?demand/P.demandTotal:1;
    let lam=1;
    if(P.iters>0&&demand>0){
      // 二分搜索重复访问同一批路段。连续存放有效项，保留原始路段顺序和浮点运算顺序。
      let line = buf.lineSearch;
      if (!line || line.base.length !== nA) line = buf.lineSearch = {
        base: new Float64Array(nA), delta: new Float64Array(nA), cap: new Float64Array(nA), time: new Float64Array(nA)
      };
      const { base, delta, cap, time: freeTime } = line;
      let count = 0;
      for (let a = 0; a < nA; a++) {
        const v = P.arcVol[a] * scale, diff = aux[a] - v, c = road.arcCap[a] * capF, t = road.arcT0[a];
        if (diff === 0 && c > 0 && Number.isFinite(t)) continue;
        base[count] = v; delta[count] = diff; cap[count] = c; freeTime[count++] = t;
      }
      const derivative = t => {
        let v = 0;
        for (let i = 0; i < count; i++) {
          const x = (base[i] + delta[i] * t) / cap[i];
          v += delta[i] * (freeTime[i] * Math.min(8, 1 + A*x*x*x*x));
        }
        return v;
      };
      const first=derivative(0);
      yield;   // 线搜索每次都遍历全部路段，大城市分多帧做（v2.3，结果不变）
      if(first>=0){
        // 改变 OD 分布后的旧流场不一定可行，不能因成本方向为正就永久停在旧流量上。
        let total=0;for(let a=0;a<nA;a++)total+=P.arcVol[a]*P.arcTime[a];
        lam=first>Math.max(1,total)*.001?Math.min(.2,1/(P.solveSteps+1)):0;
      }
      else if(derivative(1)>0){let lo=0,hi=1;for(let k=0;k<20;k++){const mid=(lo+hi)/2;if(derivative(mid)>0)hi=mid;else lo=mid;if((k&3)===3)yield;}lam=(lo+hi)/2;}
      yield;
    }
    let timeError=0,timeWeight=0,cost=0,gap=0;
    const previousMetro=P.stats?P.stats.metro:0;
    // 本步最短路（行程时间表）所用的路段时间，存档时一并保存：读档后按它重建行程时间表，下一步与不读档时完全相同（v4.2）
    // 快照仍被界面读取时只换写入端。上次计算的时间表可直接作为本次存档的最短路输入。
    const prevVol = P.arcVol, prevTime = P.arcTime, spare = P.skimTime;
    if (publishedRoad.has(prevVol)) P.arcVol = new Float32Array(nA);
    P.skimTime = prevTime;
    P.arcTime = spare?.length === nA && spare !== prevTime && !publishedRoad.has(spare) ? spare : new Float32Array(nA);
    for (let a = 0; a < nA; a++) {
      const oldVol = prevVol[a], oldTime = prevTime[a];
      const v = oldVol * scale * (1 - lam) + aux[a] * lam;
      P.arcVol[a] = v;
      const x = P.arcVol[a] / (road.arcCap[a] * capF);   // 按存下来的（单精度）流量算，路段时间完全由流量决定
      P.arcTime[a] = road.arcT0[a] * Math.min(8, 1 + A * x * x * x * x);

      st.congNum += v * road.arcLen[a] * (P.arcTime[a] / road.arcT0[a]);
      st.congDen += v * road.arcLen[a];
      if(Math.max(v,oldVol)>5){const w=Math.max(v,oldVol)*road.arcLen[a],e=(P.arcTime[a]-oldTime)/Math.max(road.arcT0[a],oldTime);timeError+=w*e*e;timeWeight+=w;}
      cost+=oldVol*scale*oldTime;gap+=(oldVol*scale-aux[a])*oldTime;
    }
    P.demandTotal=demand;P.solveSteps=(P.solveSteps||0)+1;
    P.error={time:Math.sqrt(timeError/Math.max(1,timeWeight)),gap:Math.abs(gap)/Math.max(1,cost),metro:Math.abs(st.metro-previousMetro)/Math.max(100,st.metro),demand:Math.abs(scale-1)};
    const e=P.error,good=P.solveSteps>=6&&e.time<.015&&e.gap<.005&&e.metro<.003&&e.demand<.002;
    P.quiet=good?(P.quiet||0)+1:0;
    P.iters++;
    // 统计平滑（显示更平稳）
    if (P.stats && !opts.noSmooth) {
      const o = P.stats;
      for (const k of ['congNum','congDen']) if (o[k] !== undefined) st[k] = o[k] * 0.4 + st[k] * 0.6;   // 客流、票款与各方式必须和本轮实数同步
    }
    P.stats = st;
    P.facKey = fn.key;   // 数组下标只属于本次迭代使用的设施表，不能按新的设施顺序解读。
    P.stable=P.quiet>=3;
    P.warmStart = null;
  };

  // ---------------- 时段流水线（v2.1） ----------------
  // 同一轮里各时段（工作日 / 周末 × 4）的迭代互不依赖：每个时段只读写自己的状态与独占的缓冲区，共享的城市、需求与路网只读。
  // 只在任务开始时选定宽度，生成器挂起后保持独占的缓冲区。
  // start(job, buf) 返回该任务的生成器，onDone(job, 返回值) 在任务完成时调用（按完成顺序）。所有任务都在等工作线程时让出 WAIT
  Model.prototype.pipeline = function* (jobs, start, onDone, pred) {
    if(!jobs.length)return;
    const fast = !pred && this.net?.N <= 250 &&
      (CM.isLoading?.() || (CM.game?.model === this && bulkTraffic(CM.game)));
    const limit = fast ? workerPlan().fastPeriods : PIPE_W;
    const width = this.syncSolve || !CarPool.ready() ? 1 : Math.min(limit, jobs.length);
    const bufs = pred ? (this.predBufs || (this.predBufs = [this.predBuf])) : (this.pipeBufs || (this.pipeBufs = [this.liveBuf]));
    const mark = pred ? '_predAt' : '_liveAt';
    const act = [], free = [];
    for (let s = width - 1; s >= 0; s--) free.push(s);
    let next = 0;
    for (;;) {
      this[mark] = performance.now();
      while (act.length < width && next < jobs.length) {
        const slot = free.pop(), buf = bufs[slot] || (bufs[slot] = {});
        act.push({ job: jobs[next], slot: slot, gen: start(jobs[next], buf) });
        next++;
      }
      if (!act.length) return;
      let waiting = 0;
      for (let i = 0; i < act.length; i++) {
        const a = act[i], r = a.gen.next();
        if (r.done) { act.splice(i--, 1); free.push(a.slot); if (onDone) onDone(a.job, r.value); }
        else if (r.value === WAIT) waiting++;
        else yield; // 一次只推进一个时段的计算片段，避免 PIPE_W 倍的预算超支。
      }
      if (act.length || next < jobs.length) yield act.length && waiting === act.length && (next === jobs.length || act.length === width) ? WAIT : undefined;
    }
  };

  // Lightweight updates: fixed, deterministic round budgets. Strict stability remains
  // a separate property for threshold-sensitive tasks; it never blocks ordinary months.
  Model.prototype.periodCurrent=function(P){const s=P.solveSignature;return !!s&&s.net===this.net&&s.od===this.od&&s.year===this.year&&s.fare===Model.fareKey(this.fare)&&s.road===this.roadVer&&s.habit===(this.habitVer||0);};
  Model.prototype.periodUsable=function(P){return this.periodCurrent(P)&&P.solveSteps>=1&&!!P.stats&&P.facKey===this.fn.key;};
  Model.prototype.needsWork=function(P,limit){return !this.periodCurrent(P)||(!P.stable&&(P.solveSteps||0)<limit);};
  Model.prototype.trafficReady = function (reuseWeekend) {
    return !this.refreshing && !this.solving && !!this.results && DT.every(dt => this.ctxs[dt].per.every(P =>
      this.periodUsable(P) || (reuseWeekend && dt === 'we' && P.solveSteps >= 1 && !!P.stats && P.facKey === this.fn.key)));
  };
  Model.prototype.basisPeriods=function(basis){
    const days=basis==='wdAM'||basis==='wdPeak'||basis==='wd'?['wd']:basis==='we'?['we']:DT;
    return days.flatMap(dt=>this.ctxs[dt].per.filter((P,p)=>basis!=='wdAM'||p===0));
  };
  Model.prototype.trafficVerified=function(basis){return this.trafficReady()&&this.basisPeriods(basis).every(P=>P.stable);};
  // 任务复核（v2.6）：同一输入最多再算 REVIEW_ROUNDS 轮（原 12 轮，后期一次复核要十几秒）；结论已经明确时提前结束（见 reviewEnough）
  const REVIEW_ROUNDS = 4;
  Model.REVIEW_ROUNDS = REVIEW_ROUNDS;
  Model.prototype.clearReviews=function(){for(const dt of DT)for(const P of this.ctxs[dt].per)P.reviewLimit=0;};
  Model.prototype.reviewComplete=function(basis){return this.trafficReady()&&this.basisPeriods(basis).every(P=>P.stable||(P.reviewLimit===REVIEW_ROUNDS&&P.solveSteps>=REVIEW_ROUNDS));};
  // 运营不变的换网与月度复核都可能中断实时迭代，先恢复该步开始时的客流和班表。
  // 只读已有快照，不复制整城数据，也不回退已经完成的时段。
  function restoreLiveIteration(model) {
    if (!model.gen) return;
    for (const dt of DT) for (const [p, P] of model.ctxs[dt].per.entries()) {
      const start = P.warmStart;
      if (!start || start.epoch !== model.epoch) continue;
      for (const set of [start.metro, start.out]) for (const k in set) P[k].set(set[k]);
      if (P.trackPlan?.length) trackTimes.delete(P.trackPlan);
      if (P.stats) CM.Mobility?.restoreModes(P);
      const prev = model.results?.[dt]?.per[p];
      if (prev?.desTot && prev.destRows === P.destRows) {
        writingDest.delete(P.desTot);
        P.desTot = prev.desTot;
        P.desMetro = prev.desMetro;
        publishedDest.add(P.desTot);
      }
      P.warmStart = null;
    }
  }
  function restartReview(model) {
    restoreLiveIteration(model);
    model.wake(model.solveLimit || 2);
  }
  Model.prototype.requestReview=function(basis){
    let queued=false;for(const P of this.basisPeriods(basis))if(!P.stable&&P.reviewLimit!==REVIEW_ROUNDS){P.reviewLimit=REVIEW_ROUNDS;queued=true;}
    if (queued) restartReview(this);
    return queued;
  };
  Model.prototype.hasReviewWork=function(){return DT.some(dt=>this.ctxs[dt].per.some(P=>P.reviewLimit&&this.needsWork(P,P.reviewLimit)));};
  Model.prototype.finishTraffic=function(publishedVersion){
    // 仅复用本轮生成器刚发布的完整日汇总。读档、换网或中途更新车队时仍按当前状态汇总。
    if (publishedVersion == null || publishedVersion !== this.version || this.dailyStale || !this.results) this.computeDaily();
    this.gen=null;this.settled=true;
    this.settledAt={year:this.year,fare:Model.fareKey(this.fare),city:this.city.version,road:this.city.roadVersion,net:this.net,od:this.od};
  };
  Model.prototype.liveLoop = function* () {
    const self=this;
    let publishedVersion;
    for(;;){
      const order=this.dayType==='we'?['we','wd']:['wd','we'],jobs=[];
      for(const dt of order)for(let p=0;p<NP;p++){const P=this.ctxs[dt].per[p],limit=Math.max(this.solveLimit||2,this.periodCurrent(P)?P.reviewLimit||0:0);if(this.needsWork(P,limit))jobs.push([dt,p]);}
      if(!jobs.length){this.finishTraffic(publishedVersion);return;}
      yield* this.pipeline(jobs,(j,buf)=>self.iterate(self.net,self.ctxs[j[0]].per[j[1]],j[1],{fullSkim:!self.periodCurrent(self.ctxs[j[0]].per[j[1]]),noSmooth:true,buf}));
      this.cycles++;this.computeDaily();publishedVersion=this.version;
      if(this.reviewObserver)this.reviewObserver();if(this.reviewEnough&&this.reviewEnough())this.clearReviews();yield;
    }
  };
  // 空闲时释放多余的求解缓冲（v2.7.1 性能）：时段流水线每个并行槽位约有 4 个「车站数²」的浮点矩阵（八百站的线网每槽约 19 MB）。
  // 交通结果已收敛、TRIM_MS 内没再用到时只留实时求解的一套；建设前预测结束后同样时长内没有新的预测就全部释放。
  // 缓冲区只是临时工作区，用到时按原样重建，计算结果不变
  const TRIM_MS = 15000;
  // 只在整轮完成时丢弃工作区。挂起在生成器内的路段、预测和已发布的出行结果继续由原持有者管理。
  Model.prototype.trimBackground = function () {
    if (this.solving || this.refreshing || this.gen || this.predJob || !this.settled) return;
    this.pipeBufs = this.predBufs = null;
    this.liveBuf = {}; this.predBuf = {};
    this._odWorkerVersion = null;
    this._feederPaths = null;
    this._walkTrees?.clear();
    for (const pool of [CarPool, OdPool, SkimPool, DemandPool]) pool.release();
  };
  Model.prototype.trimIdle = function (now) {
    if (this.settled && CarPool.list?.[CarPool.list.length - 1]?.fastOnly && !CM.game?.jumping && !CM.isLoading?.()) CarPool.trimExtra();
    if (this.predBufs && !this.predJob && now - (this._predAt || 0) > TRIM_MS) { this.predBufs = null; this.predBuf = {}; }
    if (this.pipeBufs && this.pipeBufs.length > 1 && this.settled && !this.gen && now - (this._liveAt || 0) > TRIM_MS) this.pipeBufs = [this.liveBuf];
  };
  Model.prototype.step = function (budget) {
    this.waitingForWorker = false;
    if (this.refreshing || this.solving) return;
    const t0 = performance.now();
    this.trimIdle(t0);
    if (this.predJob) {
      const pj = this.predJob;
      while (performance.now() - t0 < budget * 1.2) {
        const r = pj.gen.next();
        if (r.done) { this.predJob = null; pj.done(r.value); break; }
        if (r.value === WAIT) { this.waitingForWorker = true; break; }
      }
      return;
    }
    if (this.settled) {
      const at = this.settledAt;
      if (at.year === this.year && at.fare === Model.fareKey(this.fare) && at.city === this.city.version && at.road === this.city.roadVersion && at.net === this.net && at.od === this.od) return;
      this.wake();
    }
    if (!this.gen) this.gen = this.liveLoop();
    while (!this.settled && performance.now() - t0 < budget) { if (this.gen.next().value === WAIT) { this.waitingForWorker = true; break; } }
  };
  Model.prototype.solveNow = function (cycles, dts) {
    const g = this.solveGen(cycles, dts);this.syncSolve=true;
    try { for(let r=g.next();!r.done;r=g.next()){ /* Drain synchronously; workers are disabled here. */ } }finally{this.syncSolve=false;}
  };
  Model.prototype.solveGen=function* (cycles,dts){
    cycles=Math.max(1,Math.min(12,cycles||2));this.wake(cycles);dts=dts||DT;
    const self=this;this.solving=(this.solving||0)+1;
    try{
      for(let c=0;c<cycles;c++){
        const jobs=[];for(const dt of dts)for(let p=0;p<NP;p++)if(this.needsWork(this.ctxs[dt].per[p],cycles))jobs.push([dt,p]);
        if(!jobs.length)break;
        yield* this.pipeline(jobs,(j,buf)=>self.iterate(self.net,self.ctxs[j[0]].per[j[1]],j[1],{fullSkim:c===0,buf,noSmooth:true}));
        this.cycles++;
        if(this.onSolveProgress)this.onSolveProgress((c+1)/cycles);   // 载入界面的进度（每完成一轮）
      }
      if(DT.every(dt=>this.ctxs[dt].per.every(P=>this.periodUsable(P))))this.finishTraffic();else{this.computeDaily();this.gen=null;}
    }finally{this.solving--;}
  };
  // ---------------- 存档里的交通状态（v4.2） ----------------
  // 求解每次只走几步就停（见 solveLimit），结果与从哪一步的流量出发有关：一直玩下去的城市是从开局推演一路接力来的，
  // 读档若从零算起会落到另一组结果（广州—佛山 2020：拥堵 1.187 → 1.246，通勤 30.7 → 32.2 分钟，一个月后仍有差距）。
  // 所以存档时带上继续求解所需的状态：各时段的路段流量、地铁的平滑状态（客流、拥挤、发车频率、排队）、收敛计数与统计；
  // 读档时先按原样放回，再用两遍只评估的迭代（freeze）重建行程时间表和统计数组，最后恢复存档时的统计与收敛进度。
  // 行程时间表、目的地分布等大数组由路段时间推得出来，不进存档（存流量与算表用的路段时间，广州—佛山约增加 2.7 MB）
  const WARM_METRO = ['freq', 'freqDir', 'needDir', 'trackPlan', 'crowd', 'load', 'stIn', 'stOut', 'stXfer', 'stBoard', 'dG', 'dX', 'dP', 'stPlat', 'dL', 'deny'];
  const WARM_SCALARS = ['iters', 'solveSteps', 'quiet', 'stable', 'reviewLimit', 'demandTotal', 'error', 'stats'];
  // 方式选择的输出：可达性驱动城市逐月生长（zoneAccessNorm），设施与小区客流进入结算和任务，所以按原样恢复；
  // 目的地分布 desTot / desMetro（片区稀疏行）不存，读档后由只评估的那一遍重算
  const WARM_OUT = ['stExtra','stMode','stPurpose','stFrom','stTo','zMode','zGap','homeTrips','homeMetro','homeWorkMetro','zCarPotential','zTrips', 'zMetro', 'zAccess', 'zCW', 'zCT', 'zDest', 'zDestM', 'fIn', 'fInM', 'fOut', 'fOutM', 'fP', 'fPM', 'fAccess', 'zBgR', 'zBgF', 'bgDS'];
  // 单精度数组：零值过半时只存非零项（下标 + 数值），否则整段存
  const packF32 = function (a) {
    let nz = 0; for (let i = 0; i < a.length; i++) if (a[i] !== 0) nz++;
    if (nz * 2 >= a.length) return U.packTyped(a, 'f32');
    const I = new Int32Array(nz), V = new Float32Array(nz);
    for (let i = 0, k = 0; i < a.length; i++) if (a[i] !== 0) { I[k] = i; V[k++] = a[i]; }
    return { sparse: a.length, i: U.packTyped(I, 'i32'), v: U.packTyped(V, 'f32') };
  };
  const unpackF32 = function (o, length) {
    if (!o || (o.sparse ?? o.n) !== length) throw new Error('交通数组尺寸不符');
    if (o.sparse == null) { const a = U.unpackTyped(o); if (!(a instanceof Float32Array)) throw new Error('数组类型不符'); return a; }
    if (o.i?.t !== 'i32' || o.v?.t !== 'f32' || o.i.n !== o.v.n || o.i.n > length) throw new Error('稀疏数组损坏');
    const I = U.unpackTyped(o.i), V = U.unpackTyped(o.v), a = new Float32Array(length);
    for (let k = 0; k < I.length; k++) { if (I[k] < 0 || I[k] >= length || (k && I[k] <= I[k-1])) throw new Error('稀疏数组越界'); a[I[k]] = V[k]; }
    return a;
  };
  // 需求表的小区输入（v4.2）：城市在两次交通刷新之间会变（如建线拆迁），模型仍用上次刷新时的小区汇总；
  // 存档带上这份汇总，读档后先放回再建需求表，与不读档时用的是同一张需求表（下次刷新两边都按当前城市重算）
  const ZONE_F32 = ['zIndShare','zComShare','zPop', 'zJobs', 'zAttr', 'zA', 'zHub', 'zCx', 'zCy'];
  Model.prototype.zonePack = function () {
    const o = { Z: this.Z, zReg: U.packTyped(this.zReg, 'i16') };
    for (const k of ZONE_F32) o[k] = U.packTyped(this[k], 'f32');
    return o;
  };
  Model.prototype.zoneRestore = function (o) {
    if (!o || o.Z !== this.Z) return false;
    const v = {};
    try {
      for (const k of ZONE_F32) { v[k] = U.unpackTyped(o[k]); if (!(v[k] instanceof Float32Array) || v[k].length !== this[k].length || !v[k].every(Number.isFinite)) return false; }
      v.zReg = U.unpackTyped(o.zReg); if (!(v.zReg instanceof Int16Array) || v.zReg.length !== this.zReg.length || !v.zReg.every(i => i >= -1 && i < this.city.regions.length)) return false;
    } catch (e) { return false; }
    for (const k in v) this[k].set(v[k]);
    const fn = this.fn; if (fn && fn.nx) for (let z = 0; z < this.Z; z++) { fn.nx[z] = this.zCx[z]; fn.ny[z] = this.zCy[z]; }
    return true;
  };
  Model.prototype.warmPack = function () {
    if (this.refreshing || this.solving) return null;   // 城市刷新或读档、跳转的整轮求解中途不存（这些时候也不会自动存档）
    const self = this, nA = this.road.nA, out = { v: 1, cycles: this.cycles, settled: !!this.settled, solveLimit: this.solveLimit || 2, per: {} };
    for (const dt of DT) {
      out.per[dt] = this.ctxs[dt].per.map(function (P) {
        if (!(P.arcVol instanceof Float32Array) || P.arcVol.length !== nA || !P.stats) throw new Error('交通状态不完整');
        const st = P.warmStart && P.warmStart.epoch === self.epoch ? P.warmStart : null;   // 这一步正算到一半（被放弃的旧步不算）
        const o = { arcVol: U.packTyped(P.arcVol, 'f32'), metro: {}, cur: self.periodCurrent(P) && !(st && st.full) };   // cur = false：读档后按新输入全量重算（与不读档时一致）
        if (P.skimTime instanceof Float32Array && P.skimTime.length === nA) o.skimTime = U.packTyped(P.skimTime, 'f32');
        if (P.skimKept && P.skimT && P.skimKept.length === P.skimT.length) {
          const idx = []; for (let i = 0; i < P.skimKept.length; i++) if (P.skimKept[i] && P.skimT[i] > 0) idx.push(i);
          if (idx.length) { const I = Int32Array.from(idx); o.kept = { n: P.skimT.length, i: U.packTyped(I, 'i32'), t: U.packTyped(Float32Array.from(idx, function (i) { return P.skimT[i]; }), 'f32'), k: U.packTyped(Float32Array.from(idx, function (i) { return P.skimK[i]; }), 'f32') }; }
        }
        for (const k of WARM_METRO) { const a = st && st.metro[k] ? st.metro[k] : P[k]; if (a instanceof Float32Array) o.metro[k] = packF32(a); }
        o.out = {}; for (const k of WARM_OUT) { const a = st && st.out[k] ? st.out[k] : P[k]; if (a instanceof Float32Array) o.out[k] = packF32(a); }
        for (const k of WARM_SCALARS) if (P[k] !== undefined) o[k] = P[k];
        return o;
      });
    }
    return out;
  };
  // 存档保留了每个出发小区的分方式人数。读档时重算的去向比例会随候车时间变化，
  // 按出发地分别还原地铁与其他方式的总量，避免客流图与已结算报表不一致。
  function restoreDestFlows(P, blocks, B) {
    const trips = new Float64Array(B), riders = new Float64Array(B);
    for (let z = 0; z < blocks.length; z++) {
      trips[blocks[z]] += P.zTrips[z];
      riders[blocks[z]] += P.zMetro[z];
    }
    const total = P.desTot, metro = P.desMetro;
    for (let a = 0; a < B; a++) {
      const start = P.destRows.start[a], end = P.destRows.start[a+1];
      let m = 0, other = 0;
      for (let k = start; k < end; k++) {
        m += metro[k];
        other += Math.max(0, total[k] - metro[k]);
      }
      if (m + other === 0) continue;
      const targetM = Math.min(riders[a], trips[a]), targetOther = trips[a] - targetM;
      const scaleM = targetM / (m || other), scaleOther = targetOther / (other || m);
      for (let k = start; k < end; k++) {
        const prev = metro[k], rest = Math.max(0, total[k] - prev);
        // 某种方式缺少去向样本时沿用该出发地的总去向比例。
        metro[k] = (m ? prev : rest) * scaleM;
        total[k] = metro[k] + (other ? rest : prev) * scaleOther;
      }
    }
  }
  // 按存档恢复交通状态；数据与当前路网、线网的尺寸对不上就不动任何状态，返回 false（调用方照旧从零求解）
  Model.prototype.warmRestoreGen = function* (w, sync) {
    const fail = function (why) { console.warn('读档：存档里的交通状态未使用（' + why + '），改为重新求解'); return false; };
    if (!w || w.v !== 1 || !w.per || !Number.isSafeInteger(w.cycles) || w.cycles < 0 || typeof w.settled !== 'boolean' || !Number.isInteger(w.solveLimit) || w.solveLimit < 1 || w.solveLimit > 12) return fail('格式');
    const nA = this.road.nA, staged = [];
    for (const dt of DT) {
      const list = w.per[dt]; if (!Array.isArray(list) || list.length !== this.ctxs[dt].per.length) return fail('时段数');
      for (let p = 0; p < list.length; p++) {
        const o = list[p], P = this.ctxs[dt].per[p]; if (!o || !o.arcVol || !o.stats) return fail('缺少流量');
        if (typeof o.cur !== 'boolean' || (w.settled && !o.cur) ||
            !Number.isSafeInteger(o.iters) || o.iters < 1 || !Number.isSafeInteger(o.solveSteps) || o.solveSteps < 0 ||
            typeof o.stable !== 'boolean' || !Number.isSafeInteger(o.quiet) || o.quiet < 0 ||
            ![0, REVIEW_ROUNDS].includes(o.reviewLimit) || !Number.isFinite(o.demandTotal) ||
            !o.error || !Object.values(o.error).every(Number.isFinite) ||
            !Number.isFinite(o.stats.trips) || !Object.values(o.stats).every(Number.isFinite)) return fail('求解计数或统计');
        this.allocStatArrays(P);
        let vol, skim = null, kept = null, metro = {}, outs = {};
        try {
          vol = U.unpackTyped(o.arcVol); if (o.skimTime) skim = U.unpackTyped(o.skimTime); for (const k of WARM_METRO) metro[k] = unpackF32(o.metro[k], P[k].length);
          for (const k of WARM_OUT) if (P[k]) outs[k] = unpackF32(o.out[k], P[k].length);
          if (o.kept) kept = { n: o.kept.n, i: U.unpackTyped(o.kept.i), t: U.unpackTyped(o.kept.t), k: U.unpackTyped(o.kept.k) };
        } catch (e) { return fail('数据损坏：' + e.message); }
        // 只保留可用的实测行程。负数是当轮临时估值，不得恢复为有效行程。
        if (kept && (!(kept.i instanceof Int32Array) || !(kept.t instanceof Float32Array) || !(kept.k instanceof Float32Array) ||
            kept.n !== this.od.skim.n || kept.i.length !== kept.t.length || kept.i.length !== kept.k.length ||
            kept.i.some((i, q) => i < 0 || i >= kept.n || (q && i <= kept.i[q-1]) ||
              !Number.isFinite(kept.t[q]) || kept.t[q] <= 0 || !Number.isFinite(kept.k[q]) || kept.k[q] < 0))) return fail('行程表标记');
        if (!(vol instanceof Float32Array) || vol.length !== nA || (skim && !(skim instanceof Float32Array && skim.length === nA))) return fail('路网尺寸');
        for (const k of WARM_METRO) { const a = metro[k]; if (!(P[k] instanceof Float32Array) || !a || a.length !== P[k].length) return fail('线网尺寸：' + k); }
        if (vol.some(v => !Number.isFinite(v) || v < 0) || (skim && skim.some(v => !Number.isFinite(v) || v < 0)) ||
            !Object.values(metro).every(a=>a.every(Number.isFinite)) ||
            !Object.values(outs).every(a=>a.every(Number.isFinite))) return fail('流量异常');
        if (metro.trackPlan.some(v => !Number.isFinite(v) || v < 0 || v > CFG.metro.fMax)) return fail('共线班表');
        const stats = o.stats;
        if(CM.Mobility && !CM.Mobility.checkWarm(stats,outs,metro,this.Z,!!o.cur,this.fn.F))return fail('出行方式合计');
        for (const k of ['metro', 'car', 'trips', 'fare', 'metroPkm', 'crowdPkm']) {
          if (!Number.isFinite(stats[k]) || stats[k] < 0) return fail('客流统计');
        }
        if (Math.abs(stats.metro + stats.car - stats.trips) > Math.max(0.01, stats.trips * 1e-6) ||
            stats.crowdPkm > stats.metroPkm + 0.01) return fail('出行合计');
        for (const k of ['load', 'stIn', 'stOut', 'stBoard', 'stXfer', 'stPlat']) {
          if (metro[k].some(v => !Number.isFinite(v) || v < 0)) return fail('客流值');
        }
        for (const k of ['zTrips', 'zMetro']) {
          const values = outs[k], target = k === 'zMetro' ? stats.metro : stats.trips;
          if (!values || values.length !== this.Z || values.some(v => !Number.isFinite(v) || v < 0)) return fail('小区客流');
          if (o.cur && Math.abs(values.reduce((sum, v) => sum + v, 0) - target) > Math.max(0.1, target * 1e-5)) return fail('小区客流合计');
        }
        // 刚改网、等待重算的时段允许保留上一轮统计。
        if (o.cur && o.solveSteps > 0) for (const k of ['stIn', 'stOut']) {
          const count = metro[k].reduce((sum, v) => sum + v, 0);
          if (Math.abs(count - stats.metro) > Math.max(0.1, stats.metro * 1e-5)) return fail('进出站合计');
        }
        staged.push({ dt, p, P, o, vol, skim, kept, metro, outs });
      }
    }
    const road = this.road, A = CFG.road.bprA, capF = this.capF || 1;
    for (const s of staged) {
      const P = s.P; P.arcVol = s.vol;
      s.time = new Float32Array(nA);   // 与 iterate 相同的算法：由（单精度）流量得到更新后的路段时间
      for (let a = 0; a < nA; a++) { const x = s.vol[a] / (road.arcCap[a] * capF); s.time[a] = road.arcT0[a] * Math.min(8, 1 + A * x * x * x * x); }
      P.arcTime = s.skim || s.time;   // 两遍只评估按存档那一步算行程时间表时的路段时间（旧存档没有就用更新后的）
      for (const k of WARM_METRO) P[k].set(s.metro[k]);
      trackTimes.delete(P.trackPlan);
      P.iters = s.o.iters || 1;   // 不是首轮：最短路按 fullSkim 全部重算，不当作冷启动
    }
    // 两遍只评估：第一遍按恢复的路段时间算出行程时间表，第二遍据此做方式选择，补齐各小区、车站与目的地的统计
    const self = this, jobs = staged.map(function (s) { return [s.dt, s.p]; });
    const run = function* () { for (let k = 0; k < 2; k++) yield* self.pipeline(jobs, function (j, buf) { return self.iterate(self.net, self.ctxs[j[0]].per[j[1]], j[1], { fullSkim: true, noSmooth: true, freeze: true, buf: buf }); }); };
    this.wake(w.solveLimit || 2); this.solving = (this.solving || 0) + 1;
    try {
      if (sync) { const g = run(); this.syncSolve = true; try { for (let r = g.next(); !r.done; r = g.next()) { /* 同步读档：工作线程停用，逐个时段在主线程算 */ } } finally { this.syncSolve = false; } }
      else yield* run();
    } finally { this.solving--; }
    for (const s of staged) {
      const P = s.P, o = s.o;
      P.arcTime = s.time;
      if (s.skim) P.skimTime = s.skim;
      // 上次没走通、保留旧行程的小区对（行程表排列与存档时相同，输入指纹已核对）
      for (const k in s.outs) { if (P[k] && P[k].length === s.outs[k].length) P[k].set(s.outs[k]); else console.warn('读档：交通统计 ' + k + ' 尺寸不符，按重算的值'); }
      restoreDestFlows(P, this.zoneBlock, this.B);
      if (s.kept && P.skimT && P.skimT.length === s.kept.n) { const K = s.kept; for (let q = 0; q < K.i.length; q++) { const at = K.i[q]; P.skimT[at] = K.t[q]; P.skimK[at] = K.k[q]; P.skimKept[at] = 1; } }
      P.solveSignature = { net: this.net, od: this.od, year: this.year, fare: Model.fareKey(this.fare), road: this.roadVer, habit: this.habitVer || 0 };
      for (const k of WARM_SCALARS) if (o[k] !== undefined) P[k] = o[k];
      CM.Mobility?.restoreModes(P);
      P.facKey = this.fn.key;
      if (o.cur === false) P.solveSignature = null;
    }
    this.cycles = w.cycles;
    // 存档时已收敛的直接定稿；还在补算的（比如刚改过线网）按原来的轮数接着算
    if (w.settled) this.finishTraffic(); else { this.computeDaily(); this.gen = null; this.wake(w.solveLimit || 2); }
    return true;
  };
  Model.prototype.solveReviewsGen=function*(){
    // 月结可能接管实时计算已排队的复核。先让挂起的求解和在途回包失效，再复用同一组时段工作区。
    if (this.gen) restartReview(this);
    const self=this;this.solving=(this.solving||0)+1;
    let publishedVersion;
    try{
      for(let c=0;c<REVIEW_ROUNDS;c++){
        const jobs=[];for(const dt of DT)for(let p=0;p<NP;p++){const P=this.ctxs[dt].per[p];if(P.reviewLimit&&this.needsWork(P,P.reviewLimit))jobs.push([dt,p]);}
        if(!jobs.length)break;
        yield* this.pipeline(jobs,(j,buf)=>self.iterate(self.net,self.ctxs[j[0]].per[j[1]],j[1],{buf,noSmooth:true}));
        this.cycles++;publishedVersion=undefined;
        if(this.reviewObserver){this.computeDaily();publishedVersion=this.version;this.reviewObserver();}
        if(this.reviewEnough&&this.reviewEnough()){this.clearReviews();break;}
      }
      this.finishTraffic(publishedVersion);
    }finally{this.solving--;}
  };
  Model.prototype.resultsFor=function(dt){return this.results&&this.results[dt==='we'?'we':'wd']||this.ctxs[dt==='we'?'we':'wd'];};

  // ---------------- 汇总指标 ----------------
  // 客流结算、单线统计与运营费报表使用相同的时段口径。普通线两向共用车队，环线逐向按实际频率加权。
  Model.routeCarKm = function (P, net, r, fp, hours, out) {
    const rt = net.C.routes[r], fd = P.freqDir?.length === 2 * net.R ? P.freqDir : null;
    const a = fd ? fd[2*r] : P.freq[r], b = fd ? fd[2*r+1] : a, km = rt.lenM / 1000 * hours;
    const rev = fp?.reverse;
    if (rev) {
      const x = a * km * fp.cars, y = b * km * rev.cars;
      out.carKm += x + y;
      out.carKmW += x * fp.opsF + y * rev.opsF;
    } else {
      const ck = (a + b) * km * (fp ? fp.cars : rt.cars);
      out.carKm += ck;
      out.carKmW += ck * (fp ? fp.opsF : 1);
    }
  };
  Model.prototype.aggregate = function (perList, net) {
    // carKm：车厢公里；carKmW：按车型运营成本系数加权的车厢公里（v2.5 车队：编组取投入的列车，老旧车型更费钱）
    const D = { trips: 0, metro: 0, car: 0, timeSum: 0, commTrips: 0, commTime: 0, fare: 0, metroPkm: 0, vkt: 0, carPkm: 0, congNum: 0, congDen: 0, crowdPkm: 0, carKm: 0, carKmW: 0, metroTime: 0, carTime: 0 };
    let ok = true;
    const plan = net && net.R ? this.fleetOf(net) : null;
    for (let p = 0; p < NP; p++) {
      const P = perList[p];
      if (!P || !P.stats) { ok = false; continue; }
      const h = this.pHours[p], s = P.stats;
      for (const k in s) D[k] = (D[k] || 0) + s[k] * h;
      if (net && net.R) {
        for (let r = 0; r < net.R; r++) {
          Model.routeCarKm(P, net, r, plan && plan[r], p === 3 ? 5 : h, D);
        }
      }
    }
    D.ready = ok;
    return this.finishDaily(D, perList[0] && perList[0].stats, net);
  };
  Model.prototype.finishDaily = function (D, am, net) {
    CM.Mobility?.daily(D);
    D.metroShare = D.trips > 0 ? D.metro / D.trips : 0;
    D.avgTime = D.trips > 0 ? D.timeSum / D.trips : 0;
    D.commute = D.commTrips > 0 ? D.commTime / D.commTrips : 0;
    D.cong = D.congDen > 0 ? D.congNum / D.congDen : 1;
    if (am !== undefined) D.congAM = am && am.congDen > 0 ? am.congNum / am.congDen : D.cong;
    D.crowdShare = D.metroPkm > 0 ? D.crowdPkm / D.metroPkm : 0;
    D.avgFare = D.metro > 0 ? D.fare / D.metro : 0;
    D.coverage = net ? net.acc.coverage : 0;
    return D;
  };
  // 周平均日：5 个工作日 + 2 个周末日加权（可加总的量按权重相加，比例重新计算）
  Model.prototype.weekAvg = function (a, b, net) {
    const W = CFG.trips.weekWeights, D = {};
    for (const k in a) if (typeof a[k] === 'number' && typeof b[k] === 'number') D[k] = a[k] * W.wd + b[k] * W.we;
    this.finishDaily(D, undefined, net);
    D.congAM = a.congAM;   // 早高峰拥堵：工作日
    D.ready = !!(a.ready && b.ready);
    D.dt = 'avg';
    return D;
  };
  // 按车站汇总日客流
  // 车站日汇总：进出站、换乘、高峰小时客流（进 + 出 + 换乘）。v3.7 另记各排队环节的高峰（gate 进出站、xp 换乘、plat 站台上下车）
  // 与能力利用率 ratio（含定制站的设施和出入口，各时段取最大），以及各换乘通道的日客流 link 与利用率 linkR
  Model.prototype.stationDaily = function (per, net) {
    const N = net.N, C = net.C, nL = net.nL || 0;
    const sIn = new Float32Array(N), sOut = new Float32Array(N), sX = new Float32Array(N), peak = new Float32Array(N);
    const pG = new Float32Array(N), pX = new Float32Array(N), pP = new Float32Array(N), ratio = new Float32Array(N), lk = new Float32Array(nL), lkR = new Float32Array(nL);
    const rBoard = new Float32Array(net.R), local = C.stationFlow ? [] : null;
    const relay=net.relays?.length ? new Float32Array(net.relays.length) : null;
    for (let p = 0; p < NP; p++) {
      const P = per[p], h = this.pHours[p];
      if (!P.stIn || P.stIn.length !== N) continue;
      const plat = P.stPlat && P.stPlat.length === N ? P.stPlat : null;
      for (let s = 0; s < N; s++) {
        sIn[s] += P.stIn[s] * h; sOut[s] += P.stOut[s] * h; sX[s] += P.stXfer[s] * h;
        const f = P.stIn[s] + P.stOut[s] + P.stXfer[s];
        if (f > peak[s]) peak[s] = f;
        const g = P.stIn[s] + P.stOut[s], x = P.stXfer[s], pl = plat ? plat[s] : 0;
        if (g > pG[s]) pG[s] = g; if (x > pX[s]) pX[s] = x; if (pl > pP[s]) pP[s] = pl;
        const design = C.stationFlow?.[s];
        if (design && f > 0) {
          const point = CM.StationFlow.loads(design,P.stIn[s],P.stOut[s],P,p,this,net).local;
          if (point && (!local[s] || point.r > local[s].r)) local[s] = point;
        }
        const r = C.capG ? Math.max(local?.[s]?.r || 0, g / C.capG[s], x / C.capX[s], pl / C.capP[s]) : f / CFG.metro.stationCap[C.stations[s].size];
        if (r > ratio[s]) ratio[s] = r;
      }
      for (let r = 0; r < net.R; r++) { const be = net.boardEdge[r]; for (let q = 0; q < be.length; q++) rBoard[r] += P.load[be[q]] * h; }
      if(relay && P.load?.length===net.nE)for(let j=0;j<relay.length;j++){
        const r=net.relays[j];
        if(Model.dirFreq(P,net,r.from,r.dir)>0 && Model.dirFreq(P,net,r.to,r.dir)>0)
          relay[j]+=P.load[r.e]*h;
      }
      if (nL && P.load && P.load.length === net.nE) {
        const ph = new Float64Array(nL);
        for (let e = 0; e < net.nE; e++) if (net.eType[e] === 6) ph[net.eAux[e]] += P.load[e];
        for (let k = 0; k < nL; k++) { lk[k] += ph[k] * h; const L = C.links[k], r = L ? ph[k] / L.cap : 0; if (r > lkR[k]) lkR[k] = r; }
      }
    }
    return { ...CM.Mobility?.sumStation(per,N,this.pHours), inn: sIn, out: sOut, xfer: sX, peak: peak, routeBoard: rBoard, relay, gate: pG, xp: pX, plat: pP, ratio: ratio, local, link: lk, linkR: lkR };
  };
  // 车站高峰能力利用率：sd 为 stDaily / stDailyWk 等日汇总
  Model.stRatio = function (sd, i, C) {
    if (sd && sd.ratio && i < sd.ratio.length) return sd.ratio[i];
    const s = C && C.stations[i]; return sd && s ? (sd.peak[i] || 0) / CFG.metro.stationCap[s.size] : 0;
  };
  // 旧快照和普通车站没有局部记录，仍按进出站、换乘、站台判断。
  Model.stBottleneck = function (sd, i, C) {
    if (!sd || !sd.gate || !C || !C.capG || i >= sd.gate.length) return null;
    const g = { kind: 'gate', peak: sd.gate[i], cap: C.capG[i] }, x = { kind: 'xfer', peak: sd.xp[i], cap: C.capX[i] }, p = { kind: 'plat', peak: sd.plat[i], cap: C.capP[i] };
    const all = [g, x, p], local = sd.local?.[i];
    let worst = g;
    for (const o of all) {
      o.r = o.cap > 0 ? o.peak / o.cap : 0;
      if (o.r > worst.r) worst = o;
    }
    if (local) {
      if (local.r >= worst.r) { worst = local; all.unshift(local); }
      else all.push(local);
    }
    return { worst, all };
  };
  // 重要设施与小区吸引的日汇总（设施：到达 inn / 离开 out 及其中乘地铁的部分、分目的到达；小区：分目的吸引与地铁部分、出发总量）
  Model.prototype.attractDaily = function (per) {
    const Z = this.Z, F = this.fn.F;
    const o = { inn: new Float32Array(F), access:new Float32Array(F*2), innM: new Float32Array(F), out: new Float32Array(F), outM: new Float32Array(F), purp: new Float32Array(NPK * F), purpM: new Float32Array(NPK * F),
      dest: new Float32Array(NPK * Z), destM: new Float32Array(NPK * Z), trips: new Float32Array(Z), metro: new Float32Array(Z),
      homeTrips: new Float32Array(Z), homeMetro: new Float32Array(Z), F: F, key: this.fn.key, ready: true };
    for (let p = 0; p < NP; p++) {
      const P = per[p], h = this.pHours[p];
      if (!P.stats || !P.fIn || P.fIn.length !== F || P.facKey !== o.key) { o.ready = false; continue; }
      for (let k = 0; k < F; k++) { o.inn[k] += P.fIn[k] * h; o.innM[k] += P.fInM[k] * h; o.out[k] += P.fOut[k] * h; o.outM[k] += P.fOutM[k] * h; }
      if(P.fAccess)for(let k=0;k<F*2;k++)o.access[k]+=P.fAccess[k]*h;
      for (let k = 0; k < NPK * F; k++) { o.purp[k] += P.fP[k] * h; o.purpM[k] += P.fPM[k] * h; }
      for (let k = 0; k < NPK * Z; k++) { o.dest[k] += P.zDest[k] * h; o.destM[k] += P.zDestM[k] * h; }
      for (let z = 0; z < Z; z++) { o.trips[z] += P.zTrips[z] * h; o.metro[z] += P.zMetro[z] * h; o.homeTrips[z] += P.homeTrips[z] * h; o.homeMetro[z] += P.homeMetro[z] * h; }
    }
    return o;
  };
  Model.prototype.computeDaily = function () {
    const net = this.net;
    const dW = this.aggregate(this.ctxs.wd.per, net), dE = this.aggregate(this.ctxs.we.per, net);
    dW.dt = 'wd'; dE.dt = 'we';
    this.dailyWk = dW; this.dailyWe = dE;
    this.daily = this.weekAvg(dW, dE, net);
    this.nextAge = net?.R ? (this.fleetOf(net)?.nextAge ?? Infinity) : Infinity;
    this.dailyNow = this.dayType === 'we' ? dE : dW;
    if (net) {
      const a = this.stationDaily(this.ctxs.wd.per, net), b = this.stationDaily(this.ctxs.we.per, net), W = CFG.trips.weekWeights;
      const mix = function (x, y) { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] * W.wd + y[i] * W.we; return o; };
      const mx = function (x, y) { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = Math.max(x[i], y[i]); return o; };
      this.stDailyWk = a; this.stDailyWe = b;
      const local = a.local && a.local.slice();
      b.local?.forEach((o,i) => { if (!local[i] || o.r > local[i].r) local[i] = o; });
      this.stDaily = { ...(a.mode ? {extra:mix(a.extra,b.extra),mode:mix(a.mode,b.mode),purpose:mix(a.purpose,b.purpose),from:mix(a.from,b.from),to:mix(a.to,b.to)} : {}), inn: mix(a.inn, b.inn), out: mix(a.out, b.out), xfer: mix(a.xfer, b.xfer), peak: mx(a.peak, b.peak), routeBoard: mix(a.routeBoard, b.routeBoard), relay:a.relay?mix(a.relay,b.relay):null,
        gate: mx(a.gate, b.gate), xp: mx(a.xp, b.xp), plat: mx(a.plat, b.plat), ratio: mx(a.ratio, b.ratio), local, link: mix(a.link, b.link), linkR: mx(a.linkR, b.linkR) };
      this.dailyStale = false;
    }
    this.facDaily = { wd: this.attractDaily(this.ctxs.wd.per), we: this.attractDaily(this.ctxs.we.per) };
    this.bgDaily = CM.BgNet && CM.BgNet.lines() ? CM.BgNet.daily(this) : null;   // 背景交通线路的日客流（v2.9）
    // 小区可达性（用于城市发展）：工作日早高峰
    const za = this.ctxs.wd.per[0].zAccess;
    let mx = 0; for (let z = 0; z < this.Z; z++) if (za[z] > mx) mx = za[z];
    this.zoneAccessNorm = new Float32Array(this.Z);
    if (mx > 0) for (let z = 0; z < this.Z; z++) this.zoneAccessNorm[z] = Math.sqrt(za[z] / mx);
    this.results={wd:{per:this.ctxs.wd.per.map(publishPeriod)},we:{per:this.ctxs.we.per.map(publishPeriod)}};
    this.live=this.resultsFor(this.dayType);
    this.version++;
  };
  // 设施启停期间只提供与当前设施表对应且四时段均已完成的数据。
  Model.prototype.facData = function (dt) {
    const o = this.facDaily && this.facDaily[dt === 'we' ? 'we' : 'wd'];
    return o && o.ready && o.key === this.fn.key ? o : null;
  };
  // 重要设施的日统计（dt：wd / we / avg）
  Model.prototype.facStats = function (id, dt) {
    const k = this.facIndex(id); if (k < 0 || !this.facDaily) return null;
    const one = function (o) {
      if (!o || o.F <= k) return null;
      const purp = {}, purpM = {}; for (let q = 0; q < NPK; q++) { purp[PK[q]] = o.purp[k * NPK + q]; purpM[PK[q]] = o.purpM[k * NPK + q]; }
      return { reachable:o.access?.[2*k]||0, near:o.access?.[2*k+1]||0, inn: o.inn[k], innM: o.innM[k], out: o.out[k], outM: o.outM[k], purp: purp, purpM: purpM };
    };
    if (dt === 'wd' || dt === 'we') return one(this.facData(dt));
    const a = one(this.facData('wd')), b = one(this.facData('we')), W = CFG.trips.weekWeights;
    if (!a || !b) return null;
    const purp = {}, purpM = {}; for (const q of PK) { purp[q] = a.purp[q] * W.wd + b.purp[q] * W.we; purpM[q] = a.purpM[q] * W.wd + b.purpM[q] * W.we; }
    return { reachable:a.reachable*W.wd+b.reachable*W.we, near:a.near*W.wd+b.near*W.we, inn: a.inn * W.wd + b.inn * W.we, innM: a.innM * W.wd + b.innM * W.we, out: a.out * W.wd + b.out * W.we, outM: a.outM * W.wd + b.outM * W.we, purp: purp, purpM: purpM };
  };

  // ---------------- 画面用：时刻插值 ----------------
  Model.prototype.profileAt = function (minute) {
    const h = minute / 60 - 0.5;
    const h0 = Math.floor(h), t = h - h0;
    const a = this.profile[(h0 + 24) % 24], b = this.profile[(h0 + 25) % 24];
    return a + (b - a) * t;
  };
  Model.prototype.weights = function (minute) {
    const m = ((minute % 1440) + 1440) % 1440;
    const hr = Math.floor(m / 60);
    const p0 = this.hourPeriod[hr];
    const frac = (m % 60) / 60;
    let p1 = p0, w1 = 0;
    if (frac > 0.75) { const pn = this.hourPeriod[(hr + 1) % 24]; if (pn !== p0) { p1 = pn; w1 = (frac - 0.75) / 0.5; } }
    else if (frac < 0.25) { const pp = this.hourPeriod[(hr + 23) % 24]; if (pp !== p0) { p1 = pp; w1 = (0.25 - frac) / 0.5; } }
    const prof = this.profileAt(m);
    const w0 = 1 - w1;
    return { p0: p0, w0: w0, s0: prof / this.pMean[p0], p1: p1, w1: w1, s1: prof / this.pMean[p1], svc: (m >= 360 || m < 5) ? 1 : 0, prof: prof };
  };
  Model.prototype.arcVolAt = function (a, W) {
    const live=this.resultsFor(this.dayType),P0=live.per[W.p0],P1=live.per[W.p1];
    return P0.arcVol[a] * W.w0 * W.s0 + P1.arcVol[a] * W.w1 * W.s1;
  };
  Model.prototype.arcRatioAt = function (a, W) {
    const v = this.arcVolAt(a, W), x = v / this.cap(a);
    return Math.min(8, 1 + CFG.road.bprA * x * x * x * x);
  };
  Model.prototype.cityCongAt = function (W) {
    const road = this.road; let num = 0, den = 0;
    const capF = this.capF || 1;
    for (let a = 0; a < road.nA; a++) {
      const v = this.arcVolAt(a, W); if (v <= 0) continue;
      const x = v / (road.arcCap[a] * capF);
      num += v * road.arcLen[a] * Math.min(8, 1 + CFG.road.bprA * x * x * x * x); den += v * road.arcLen[a];
    }
    return den > 0 ? num / den : 1;
  };
  // 线路最低服务水平（列/小时）：车站越多、站距越小的城区线越密，站距大的郊区线较疏；非环线保证至少 2 列车在线运行
  Model.serviceFloor = function (rt, p, cycle) {
    const mc = CFG.metro;
    if (!rt) return mc.fMin[p];
    const ns = rt.stIdx.length, sp = rt.lenM / 1000 / Math.max(1, rt.loop ? ns : ns - 1);
    const fs = U.clamp(1.5 - 0.35 * sp, 0.7, 1.3);          // 平均站距 1 km → 1.15；2.3 km 以上 → 0.7
    const fn = U.clamp(0.82 + ns / 45, 0.85, 1.3);          // 8 站 → 1.0；22 站以上 → 1.3
    let f = mc.fMin[p] * fs * fn;
    if (!rt.loop && rt.cycleSec > 0) f = Math.max(f, 2 * 3600 / (cycle||rt.cycleSec));
    return Math.min(f, mc.fMax);
  };
  // dir：环线的方向（0 / 1，v2.5 两个方向的列车数可以不同）；不传时为两个方向的平均
  Model.prototype.freqAt = function (r, W, dir) {
    if (!this.net || !W.svc) return 0;
    const a = this.live.per[W.p0], b = this.live.per[W.p1];
    if (dir != null && a.freqDir && b.freqDir && a.freqDir.length === 2 * this.net.R) return a.freqDir[2 * r + dir] * W.w0 + b.freqDir[2 * r + dir] * W.w1;
    return a.freq[r] * W.w0 + b.freq[r] * W.w1;
  };
  // ---------------- 车队（v2.5，fleet.js） ----------------
  // fleetSource(net) 返回该线网各路线的车队计划（投入的列车、平均定员与编组、运营成本系数、手动设定），没有则按自动配车
  Model.prototype.fleetOf = function (net) { return this.fleetSource && net && net.C ? this.fleetSource(net) : null; };
  // 定员与 dirFreq 的方向索引一致，普通线路往返使用同一组车。
  Model.prototype.capOf = function (r, net, q) {
    net = net || this.net;
    const fp = this.fleetOf(net)?.[r];
    return fp ? ((q & 1) && fp.reverse || fp).cap : (net?.C.routes[r]?.cap ?? 1);
  };
  // 区间 q（rideEdge 下标：偶数正向、奇数反向）的发车频率
  Model.dirFreq = function (P, net, r, q) { const rt = net.C.routes[r]; return P.freqDir && P.freqDir.length === 2 * net.R ? P.freqDir[2 * r + (rt.loop ? (q & 1) : 0)] : P.freq[r]; };
  // 线路是否有车可供进出站。环线只开一向仍开放车站，各方向的候车时间单独按 dirFreq 计算。
  Model.boardFreq = function (P, net, r) {
    if (!net.C.routes[r].loop || !P.freqDir || P.freqDir.length !== 2 * net.R) return P.freq[r];
    const a = P.freqDir[2 * r], b = P.freqDir[2 * r + 1];
    return a > 0 && b > 0 ? P.freq[r] : Math.max(a, b);
  };
  // 区间满载率（画面用）：没有列车运行的区间没有运力，不算满载
  Model.sectionLF = function (load, f, cap) { const c = f * cap; return c >= 1 ? (load || 0) / c : 0; };
  // 车队变化（购买、调拨、出售、手动设定）后立即按新的列车数重算各时段频率与运营费用，不等下个月的交通求解；
  // 所需频率（needDir）沿用上次求解结果，客流分配在下次求解时随之调整
  Model.prototype.applyFleet = function (previous) {
    const net = this.net; if (!net || !net.R) return;
    const plan = this.fleetOf(net), mc = CFG.metro; if (!plan) return;
    const sets = [this.ctxs.wd.per, this.ctxs.we.per]; if (this.results) sets.push(this.results.wd.per, this.results.we.per);
    for (const per of sets) for (let p = 0; p < per.length; p++) {
      const P = per[p]; if (!P || !P.freq || P.freq.length !== net.R || !P.freqDir || P.freqDir.length !== 2 * net.R) continue;
      let frequencyChanged = false;
      for (let r = 0; r < net.R; r++) {
        const rt = net.C.routes[r], fp = plan[r]; if (!fp) continue;
        const nd = rt.loop ? 2 : 1;
        for (let d = 0; d < nd; d++) {
          const cycle=rt.passingStops?CM.Metro.serviceCycle(rt,plan,p,d):rt.cycleSec, per1=3600/Math.max(60,cycle);
          const k = 2 * r + d, f = fp.manual ? Math.min(mc.fMax, Math.min(fp.manual[d][p], fp.avail[d]) * per1) : Math.min(P.needDir[k] || P.freqDir[k] || Model.serviceFloor(rt, p, cycle), mc.fMax, fp.avail[d] * per1);
          if ((net.sharedTracks ? P.trackPlan[k] : P.freqDir[k]) !== Math.fround(f) || (f > 0 && previous && (d ? previous[r]?.reverse?.cap !== fp.reverse?.cap : previous[r]?.cap !== fp.cap))) frequencyChanged = true;
          P.freqDir[k] = f; if (nd === 1) P.freqDir[k + 1] = f;
        }
        P.freq[r] = nd === 2 ? (P.freqDir[2 * r] + P.freqDir[2 * r + 1]) / 2 : P.freqDir[2 * r];
      }
      if (net.sharedTracks) { P.trackPlan.set(P.freqDir); dispatchShared(net,P,plan,p); }
      // 仅复核频率或在跑列车定员变化的时段，停运方向的调车不触发重算。
      if (frequencyChanged && P.solveSignature) { P.solveSteps = 0; P.quiet = 0; P.stable = false; }
    }
    if (!this.solving && !this.refreshing && this.ctxs.wd.per.every(function (P) { return P.stats; })) this.computeDaily();
    else if (this.results) CM.Economy?.refreshTrainOps?.(this);
    this.version++;
    if (this.settled) this.wake(1);   // 后台求解一轮（只处理上面作废了收敛状态的时段），让客流离开停运的路线或回到恢复开行的路线
  };
  // 还原到运营时段的实时流量，停运时仍由 W.svc 置零。
  Model.prototype.stFlowAt = function (s, W, kind) {
    const P0 = this.live.per[W.p0], P1 = this.live.per[W.p1];
    const k = kind || 'stIn';
    return (P0[k][s] * W.w0 * W.s0 / metroService[W.p0] + P1[k][s] * W.w1 * W.s1 / metroService[W.p1]) * W.svc;
  };
  Model.prototype.edgeLoadAt = function (e, W) {
    const P0 = this.live.per[W.p0], P1 = this.live.per[W.p1];
    return (P0.load[e] * W.w0 * W.s0 / metroService[W.p0] + P1.load[e] * W.w1 * W.s1 / metroService[W.p1]) * W.svc;
  };

  // 任务、开通效果和图层共用同一批已发布结果。
  Model.prototype.zoneTraffic=function(z){
    const P=this.resultsFor('wd').per[0],trips=P.zTrips[z]||0,metro=P.zMetro[z]||0;
    const car=Math.min(trips,Math.max(0,P.zMode?.[5*z+3]??(trips-metro)));
    return{trips,metro,car,carShare:trips>0?car/trips:0};
  };
  Model.prototype.zoneOpportunity=function(z){
    if (!this.net || !this.trafficReady()) return 0;
    const am = this.resultsFor('wd').per[0];
    return Math.min(this.zoneTraffic(z).car, am.zCarPotential?.[z] || 0);
  };
  Model.congestionLevel=function(r){return r<1.15?0:r<1.35?1:r<1.6?2:3;};
  Model.congestionNames=['畅通','缓行','拥堵','严重拥堵'];

  // ---------------- 建设前预测 ----------------
  // 基于同一城市状态与票价，比较当前网络与草案网络（均从当前运行状态热启动，迭代次数相同）；工作日与周末分别计算
  Model.prototype.predict = function (draftC, affectedLineIds, done, comparisonC) {
    const self = this;
    const gen = (function* () {
      const result = { conditions: { year: self.year, fare: Object.assign({}, self.fare) }, progress: 0 };
      self.predState = result;
      const baseNet = comparisonC?self.buildMetro(comparisonC):self.net;
      if (comparisonC) yield;   // 两次建网分在两帧（v2.3：大型线网每次约百毫秒，合在一帧是明显的长帧）
      const draftNet = self.buildMetro(draftC);
      yield;
      // 一个时段的预测（各时段互不依赖，交给时段流水线交错执行；进度按完成的迭代次数计）
      const ITS = [6, 4, 6, 3], nets = { base: baseNet, draft: draftNet }, out = { base: { wd: [], we: [] }, draft: { wd: [], we: [] } };
      let itDone = 0;
      const runOne = function* (job, buf) {
        const net = nets[job[0]], dt = job[1], p = job[2];
        const L = self.ctxs[dt].per[p];
        const P = {
          arcVol: Float32Array.from(L.arcVol), arcTime: Float32Array.from(L.arcTime), skimT: Float32Array.from(L.skimT), skimK: Float32Array.from(L.skimK), skimLay: L.skimLay,
          mode: new Float64Array(5), zMode: new Float32Array(5 * self.Z), zGap: new Float32Array(self.Z),
          homeTrips: new Float32Array(self.Z), homeMetro: new Float32Array(self.Z), homeWorkMetro: new Float32Array(self.Z), zCarPotential: new Float32Array(self.Z),
          destRows: null, desTot: null, desMetro: null, zTrips: new Float32Array(self.Z), zMetro: new Float32Array(self.Z), zAccess: new Float32Array(self.Z),
          stats: null, demandTotal:L.demandTotal, iters: Math.max(1, L.iters), dt: dt,
        };
        self.allocStatArrays(P);
        self.initMetroPer(P, net, p, L, self.net);
        for (let it = 0; it < ITS[p]; it++) {
          yield* self.iterate(net, P, p, { noSmooth: true, metroLam: it === 0 ? 0.7 : 0.6, buf: buf, pred: true });
          result.progress = ++itDone / itTotal;
          if(P.stable){itDone+=ITS[p]-it-1;result.progress=itDone/itTotal;break;}
        }
        // 仅保留结果所需
        return { stable:P.stable, stats: P.stats, freq: P.freq, freqDir: P.freqDir, load: P.load, stIn: P.stIn, stOut: P.stOut, stXfer: P.stXfer, arcVol: p === 0 ? P.arcVol : null, arcTime: p === 0 ? P.arcTime : null,
          fIn: P.fIn, fInM: P.fInM, fOut: P.fOut, fOutM: P.fOutM, fP: P.fP, zDest: P.zDest, zDestM: P.zDestM, zTrips: P.zTrips, zMetro: P.zMetro };
      };
      const jobs = [];
      for (const k of baseNet ? ['base', 'draft'] : ['draft']) for (const dt of DT) for (let p = 0; p < NP; p++) jobs.push([k, dt, p]);
      const itTotal = jobs.reduce(function (s, j) { return s + ITS[j[2]]; }, 0);
      result.progress = 0;
      yield* self.pipeline(jobs, runOne, function (j, per) { out[j[0]][j[1]][j[2]] = per; }, true);
      result.stable=Object.values(out).every(group=>DT.every(dt=>group[dt].every(P=>P.stable)));
      const base = baseNet ? out.base : null;
      const draft = out.draft;
      const empty = function () { return self.aggregate([0, 1, 2, 3].map(function () { return null; }), null); };
      const B = base ? { wd: self.aggregate(base.wd, baseNet), we: self.aggregate(base.we, baseNet) } : { wd: empty(), we: empty() };
      const Dr = { wd: self.aggregate(draft.wd, draftNet), we: self.aggregate(draft.we, draftNet) };
      result.base = self.weekAvg(B.wd, B.we, baseNet); result.draft = self.weekAvg(Dr.wd, Dr.we, draftNet);
      result.wk = { base: B.wd, draft: Dr.wd }; result.we = { base: B.we, draft: Dr.we };
      // 出行目的：地铁出行（人次/日），工作日与周末
      result.purpose = PK.map(function (k, q) { return { key: k, wd0: B.wd[MKEY[q]] || 0, wd1: Dr.wd[MKEY[q]] || 0, we0: B.we[MKEY[q]] || 0, we1: Dr.we[MKEY[q]] || 0, tot: Dr.wd[TKEY[q]] || 0 }; });
      result.induced = { wd: Dr.wd.indM || 0, we: Dr.we.indM || 0, wd0: B.wd.indM || 0, we0: B.we.indM || 0 };
      // 重要设施：乘地铁到达与离开（人次/日）的变化
      const facM = function (per) {
        const F = self.fn.F, out = new Float32Array(F), all = new Float32Array(F);
        if (!per) return { m: out, all: all };
        for (let p = 0; p < NP; p++) { const P = per[p], h = self.pHours[p]; if (!P.fIn || P.fIn.length !== F) continue; for (let k = 0; k < F; k++) { out[k] += (P.fInM[k] + P.fOutM[k]) * h; all[k] += (P.fIn[k] + P.fOut[k]) * h; } }
        return { m: out, all: all };
      };
      const fb = { wd: facM(base && base.wd), we: facM(base && base.we) }, fd = { wd: facM(draft.wd), we: facM(draft.we) };
      result.fac = [];
      self.fn.list.forEach(function (f, k) {
        const dw = fd.wd.m[k] - fb.wd.m[k], de = fd.we.m[k] - fb.we.m[k];
        if (Math.abs(dw) < 50 && Math.abs(de) < 50) return;
        result.fac.push({ id: f.id, name: f.name, t: f.t, wd0: fb.wd.m[k], wd1: fd.wd.m[k], we0: fb.we.m[k], we1: fd.we.m[k], allWd: fd.wd.all[k], allWe: fd.we.all[k] });
      });
      result.fac.sort(function (a, b) { return Math.max(Math.abs(b.wd1 - b.wd0), Math.abs(b.we1 - b.we0)) - Math.max(Math.abs(a.wd1 - a.wd0), Math.abs(a.we1 - a.we0)); });
      // 新线客流：受影响线路的日上车人次（周平均）
      const W = CFG.trips.weekWeights;
      const lineBoard = function (perSet, net) {
        const m = new Map();
        if (!perSet || !net) return m;
        for (const dt of DT) {
          const per = perSet[dt], wt = W[dt];
          for (let p = 0; p < NP; p++) {
            const h = self.pHours[p];
            for (let r = 0; r < net.R; r++) {
              const lid = net.C.routes[r].lineId;
              let s = 0; const be = net.boardEdge[r];
              for (let q = 0; q < be.length; q++) s += per[p].load[be[q]];
              m.set(lid, (m.get(lid) || 0) + s * h * wt);
            }
          }
        }
        return m;
      };
      const lb0 = lineBoard(base, baseNet), lb1 = lineBoard(draft, draftNet);
      result.lines = [];
      for (const lid of affectedLineIds) {
        const ln = draftC.net.lines[lid];
        result.lines.push({ id: lid, name: ln ? ln.name : '（已拆除）', color: ln ? ln.color : '#999', before: lb0.get(lid) || 0, after: lb1.get(lid) || 0 });
      }
      // 既有线的分流（v3.3）：草案没改动的线路，乘客被新线分走（或新线带来换乘）后客流也会变化，一并列出（other），
      // 变化很小的（约 2%、200 人次以内，迭代误差量级）不列；减少最多的排前面
      const affSet = new Set(affectedLineIds), others = [];
      new Set(Array.from(lb0.keys()).concat(Array.from(lb1.keys()))).forEach(function (lid) {
        if (affSet.has(lid)) return;
        const b = lb0.get(lid) || 0, a = lb1.get(lid) || 0;
        if (Math.abs(a - b) < Math.max(200, b * 0.02)) return;
        const ln = draftC.net.lines[lid] || (baseNet?.C?.net?.lines[lid]);
        others.push({ id: lid, name: ln ? ln.name : '（已拆除）', color: ln ? ln.color : '#999', before: b, after: a, other: true });
      });
      others.sort(function (x, y) { return (x.after - x.before) - (y.after - y.before); });
      result.lines = result.lines.concat(others.slice(0, 8));
      // 建设效果归因（v2.3，impact.js）：受影响线路各站的日客流（周平均，进出站 + 换乘）与工作日早高峰最大满载率
      const stFlow = function (perSet, net) {
        if (!perSet || !net) return null;
        const a = self.stationDaily(perSet.wd, net), b = self.stationDaily(perSet.we, net), out = new Float32Array(net.N);
        for (let s = 0; s < net.N; s++) out[s] = (a.inn[s] + a.out[s] + a.xfer[s]) * W.wd + (b.inn[s] + b.out[s] + b.xfer[s]) * W.we;
        return out;
      };
      const sf1 = stFlow(draft, draftNet), sf0 = stFlow(base, baseNet), seenSt = new Set();
      CM.Analysis?.capture(result,self,baseNet,draftNet,base,draft,sf0,sf1);
      result.stations = []; result.lineLF = [];
      for (const lid of affectedLineIds) {
        const tp = draftC.topo && draftC.topo.get(lid); if (!tp || !tp.routes.length) continue;
        for (const rt of tp.routes) for (const sid of rt.st) {
          if (seenSt.has(sid)) continue; seenSt.add(sid);
          const k1 = draftC.sIndex.get(sid), k0 = baseNet ? baseNet.C.sIndex.get(sid) : undefined, s = draftC.net.stations[sid];
          if (k1 === undefined || !s) continue;
          result.stations.push({ id: sid, line: lid, name: s.name, x: s.x, y: s.y, size: s.size, flow: sf1[k1] || 0, flow0: k0 !== undefined && sf0 ? sf0[k0] || 0 : 0, end: tp.adj.get(sid).length === 1 });
        }
      }
      if (draftNet.R) {
        const am = draft.wd[0];
        for (let r = 0; r < draftNet.R; r++) {
          const rt = draftNet.C.routes[r]; if (affectedLineIds.indexOf(rt.lineId) < 0) continue;
          const re = draftNet.rideEdge[r]; let mx = 0;
          for (let q = 0; q < re.length; q++) if (am.load[re[q]] > mx) mx = am.load[re[q]];
          result.lineLF.push({ id: rt.lineId, label: rt.label, lf: mx / Math.max(1, am.freq[r] * self.capOf(r, draftNet)), km: rt.lenM / 1000 });
        }
      }
      // 道路变化：工作日早高峰按道路名汇总
      if (base) {
        const road = self.road, byName = new Map();
        const v0 = base.wd[0].arcVol, v1 = draft.wd[0].arcVol;
        for (const L of road.links) {
          if (!L.name || L.cls < 3) continue;
          for (let d = 0; d < 2; d++) {
            const a = 2 * L.id + d;
            const e = byName.get(L.name) || { n0: 0, n1: 0, d0: 0, d1: 0, vkt0: 0, top: -1, pt: null };
            const x0 = base.wd[0].arcTime[a] / road.arcT0[a], x1 = draft.wd[0].arcTime[a] / road.arcT0[a];
            e.n0 += v0[a] * L.lenM * x0; e.d0 += v0[a] * L.lenM; e.n1 += v1[a] * L.lenM * x1; e.d1 += v1[a] * L.lenM; e.vkt0 += v0[a] * L.lenM;
            // 最拥堵路段的位置（归因：拥堵道路离新线多远）
            const hot = v0[a] * L.lenM * Math.max(0, x0 - 1); if (hot > e.top) { e.top = hot; e.pt = L.pts[Math.floor(L.pts.length / 2)]; }
            byName.set(L.name, e);
          }
        }
        const roads = [];
        byName.forEach(function (e, nid) {
          if (e.d0 <= 0 || !self.city.roadNames[nid]) return;
          const vc0 = e.n0 / e.d0, vc1 = e.d1 > 0 ? e.n1 / e.d1 : 0;
          roads.push({ name: self.city.roadNames[nid], vc0: vc0, vc1: vc1, delta: vc1 - vc0, w: e.vkt0, x: e.pt ? +e.pt[0].toFixed(2) : null, y: e.pt ? +e.pt[1].toFixed(2) : null });
        });
        // 早高峰最拥堵的主要道路（按拥堵车公里排序），供建设效果归因判断新线是否分流到拥堵走廊
        result.hot = roads.filter(function (r) { return r.vc0 >= 1.25 && r.x != null; }).sort(function (a, b) { return b.w * (b.vc0 - 1) - a.w * (a.vc0 - 1); }).slice(0, 4)
          .map(function (r) { return { name: r.name, vc0: r.vc0, vc1: r.vc1, x: r.x, y: r.y }; });
        roads.sort(function (a, b) { return a.delta - b.delta; });
        result.roads = roads.filter(function (r) { return r.delta < -0.004; }).slice(0, 5);
        result.roadsWorse = roads.filter(function (r) { return r.delta > 0.004; }).sort(function (a, b) { return b.delta - a.delta; }).slice(0, 3);
      } else { result.roads = []; result.roadsWorse = []; result.hot = []; }
      // 有效性
      result.valid = draftNet.R > 0 && result.draft.metro > 1;
      if (!result.valid) {
        if (draftNet.R === 0) result.reason = '草案中没有形成可运营的线路（至少需要两座车站和一段轨道）。';
        else {
          let acc = 0; for (let s = 0; s < draftNet.N; s++) acc += draftNet.acc.accessible[s];
          result.reason = acc === 0 ? '车站周边暂无可步行到达的道路，无法形成有效地铁行程。' : '车站覆盖范围内的出行需求很少，暂未形成有效地铁行程。';
        }
      }
      result.progress = 1;
      return result;
    })();
    this.predEpoch = (this.predEpoch || 0) + 1;   // 新的预测开始：之前预测尚未发出的计算块作废
    this.predJob = { gen: gen, done: done };
    return gen;
  };
  Model.prototype.cancelPredict = function () { this.predJob = null; this.predEpoch = (this.predEpoch || 0) + 1; };
})(window.CM);
