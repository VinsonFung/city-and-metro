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
  function* waitForWorker(pool, req, remaining) {
    let left = remaining(), lastProgress = performance.now();
    while (left > 0 && !req.failed) {
      yield WAIT;
      const now = performance.now(), current = remaining();
      if (current !== left) lastProgress = now;
      else if (!req.failed && now - lastProgress >= 30000) pool.fail('工作线程长时间未返回结果');
      left = current;
    }
  }
  // 同时交错执行的时段数（v2.1）：一个时段等汽车分配时，主线程先算其他时段的地铁路径与方式选择。
  // v2.3：12 个逻辑核心以上交错 4 个时段（方式选择线程随之增至 4 个），跳月 / 跳年少等工作线程；各时段互不依赖，结果与宽度无关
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
      outT[q - shift] = bt; outK[q - shift] = bk;
      const x = dem[q];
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
      const rowsT = new Float32Array(nt).fill(NaN), rowsK = new Float32Array(nt).fill(NaN);
      if (module && !m.share?.includes(1) && nt >= n * G.Z * 0.75) {
        try {
          if (!kernel) {
            // WASM 固定使用 32 位索引，只在稠密块真正启用它时扩回对应字段。
            const wide = {...G};
            for (const k of ['nodes','arcFrom','arcTo','outArc']) if (G[k].BYTES_PER_ELEMENT === 2) wide[k] = Int32Array.from(G[k]);
            kernel = roadKernelWorker(module, wide);
          }
          const dense = new Float32Array(n * G.Z);
          for (let i = 0; i < n; i++) for (let q = tStart[i]; q < tStart[i + 1]; q++) dense[i * G.Z + tDest[q]] = m.dem[q];
          const result = kernel.solve({ origins: m.origins, dem: dense, time: roadTime });
          for (let i = 0; i < n; i++) for (let q = tStart[i]; q < tStart[i + 1]; q++) {
            const k = i * G.Z + tDest[q]; rowsT[q] = result.rowsT[k]; rowsK[q] = result.rowsK[k];
          }
          postMessage({ req: m.req, b: m.b, rowsT, rowsK, aux: result.aux, kernel: true }, [rowsT.buffer, rowsK.buffer, result.aux.buffer]);
          return;
        } catch (e) { module = kernel = null; }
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
      postMessage({ req: m.req, b: m.b, rowsT: rowsT, rowsK: rowsK, aux: aux }, [rowsT.buffer, rowsK.buffer, aux.buffer]);
    };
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
  // 道路线程按可用逻辑核心分配，最多 24 个，为方式选择、界面与 GPU 驱动保留至少四分之一；分块数固定，线程数不改变结果。每个线程同时排队两块，
  // 算完一块马上开始下一块，不必等主线程转发。onReq 在一次分配全部完成（或改为主线程计算）时调用，供跳月 / 跳年立即继续
  function workerPlan() {
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    const cores = Math.max(1, Number(nav.hardwareConcurrency) || 2), memory = Number(nav.deviceMemory) || 8;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const cap = memory <= 2 ? 1 : memory <= 4 || touch ? 4 : 8;
    const total = Math.max(1, Math.min(cap, cores - (cores >= 4 ? 2 : 1)));
    const mode = total >= 6 ? 2 : total >= 3 ? 1 : 0;
    const metro = total >= 6 ? 2 : total >= 4 ? 1 : 0;
    // 桌面快进期间地图降频，可临时借用更多线程；触屏及低内存设备仍用原来的总上限。
    const fastCap = !touch && memory >= 8 && cores >= 12 ? 16 : cap;
    const fastTotal = Math.max(total, Math.min(fastCap, cores - (cores >= 8 ? 2 : 1)));
    return { road: total - mode - metro, mode, metro, fastTotal, fastPeriods: fastCap > cap ? 4 : PIPE_W };
  }
  const CAR_DEPTH = 2;
  const CarPool = {
    gseq: 0, rseq: 0, list: null, off: false, queue: [], reqs: new Map(), onReq: null, stats: {wasm:0,js:0},
    spare: [], graph: null,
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
      return this.graph = data;
    },
    ready: function () {
      if (this.off) return false;
      const plan = workerPlan(), game = CM.game;
      const fast = game?.jumping && !this.extraUnavailable;
      // 小线网用不到独立的地铁最短路线程，把其名额留给道路。
      const metro = game?.model?.net?.N < 48 ? 0 : plan.metro;
      const size = fast ? plan.fastTotal - plan.mode - metro : plan.road;
      if (!game?.jumping) while (this.list?.length > size) {
        const slot = this.list[this.list.length - 1];
        if (!slot.fastOnly || slot.n) break;
        this.list.pop().w.terminate();
      }
      if (this.list && this.list.length >= size) return true;
      let url;
      try {
        if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) throw new Error('Worker 不可用');
        const kernel = CM.RoadKernel;
        const src = '"use strict";\nconst INF = 1e30;\n' + (kernel ? kernel.worker.toString() : 'function roadKernelWorker(){return null;}') + '\n' + [carTimes, carTree, carComp, carStamp, carRegister, carRow, carBack, carGroupRows, carOriginRow, carWork, carWorkerMain].map(function (f) { return f.toString(); }).join('\n') + '\ncarWorkerMain();\n';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        const self = this;
        this.list ||= [];
        for (let i = this.list.length; i < size; i++) {
          const w = new Worker(url), slot = { w: w, n: 0, gid: 0, fastOnly: i >= plan.road };
          w.onmessage = function (e) { self.done(slot, e.data); };
          w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); self.fail('工作线程出错：' + ((e && e.message) || '未知错误')); };
          w.onmessageerror = function () { self.fail('工作线程消息无法读取'); };
          this.list.push(slot);
        }
        return true;
      } catch (e) {
        if (this.list?.length >= plan.road) { this.extraUnavailable = true; return true; }
        this.fail(String(e && e.message || e)); return false;
      } finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      this.off = true; this.why = why;
      if (this.list) for (const s of this.list) { try { s.w.terminate(); } catch (e) { /* 已结束 */ } }
      this.list = null; this.graph = null; this.spare.length = 0;
      for (const r of this.reqs.values()) r.failed = true;   // 未完成的块由主线程补算
      this.reqs.clear(); this.queue = [];
      if (typeof console !== 'undefined') console.warn('交通求解改为主线程计算：' + why);
      this.notify();
    },
    release: function () {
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
      const req = { id: ++this.rseq, G: G, time: Float32Array.from(time), res: new Array(blocks.length), remaining: 0, failed: false, alive: alive };
      const pending = [];
      // 合并顺序不变。大图优先调度独立搜索树多的块，共享起点只计一次。
      blocks.forEach((b, i) => {
        if (!b.origins.length) { req.res[i] = null; return; }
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
      // 每个线程先领一块，再补第二块。实时求解给渲染留出核心，载入和快进使用整个道路线程池。
      const game = CM.game, n = this.list.length;
      const share = CM.R && CM.R.interacting ? 0.5 : 0.75;
      const firstExtra = game?.jumping ? -1 : this.list.findIndex(slot => slot.fastOnly);
      const normal = firstExtra < 0 ? n : firstExtra;
      const slots = game?.jumping || !game || CM.isLoading?.() ? normal : Math.ceil(normal * share);
      // 大图载入或快进的末轮按需领取，避免最后一组都排在繁忙线程后面。
      const full = game?.jumping || !game || CM.isLoading?.();
      const limit = full && this.queue[0]?.req.G.nN >= 5000 && this.queue.length <= 2 * slots ? 1 : CAR_DEPTH;
      for (let depth = 1; depth <= limit; depth++) for (let si = 0; si < slots; si++) {
        const s = this.list[si];
        if (s.n >= depth) continue;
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
          const transfer = [t.tStart.buffer, t.tDest.buffer, t.dem.buffer, t.origins.buffer];
          if (t.share) transfer.push(t.share.buffer);
          if (scratch) transfer.push(scratch.buffer);
          s.w.postMessage({ type: 'block', req: t.req.id, b: t.b, gid: t.req.G.id, time, scratch, origins: t.origins, share: t.share, tStart: t.tStart, tDest: t.tDest, dem: t.dem }, transfer);
          s.timeReq = t.req.id;
        } catch (e) { this.fail('工作线程消息发送失败：' + (e && e.message || e)); return; }
      }
    },
    done: function (slot, m) {
      if (!m.stale) this.stats[m.kernel ? 'wasm' : 'js']++;
      slot.n = Math.max(0, slot.n - 1);
      const req = this.reqs.get(m.req);
      let fin = false;
      if (req) {
        if (m.stale) req.failed = true;
        else req.res[m.b] = { rowsT: m.rowsT, rowsK: m.rowsK, aux: m.aux };
        if (--req.remaining <= 0) { this.reqs.delete(req.id); fin = true; }
        else if (req.failed) fin = true;
      }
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
  const OD_OUT = ['carDem', 'hasCar', 'S', 'pT', 'pM', 'zTrips', 'zMetro', 'zAccess', 'zCW', 'zCT', 'desTot', 'desMetro',
    'zDest', 'zDestM', 'fIn', 'fInM', 'fOut', 'fOutM', 'fP', 'fPM', 'DS', 'choices', 'chW', 'zBgR', 'zBgF', 'bgDS', 'bgS'];
  const OD_FIXED = ['Z', 'NZ', 'B', 'odStart', 'odDest', 't0', 't1', 't2', 't3', 't4', 't5', 'hostZ', 'nx', 'ny', 'kmPerCell', 'blocks', 'pkO', 'pkR', 'ckR'];
  const OD_MOVE = { gtS: 1, tmS: 1, kmS: 1 };
  const OD_INPUT = ['N', 'co', 'cr', 'facW', 'facWe', 'borderStart', 'borderO', 'borderR', 'odOk', 'skT', 'skK', 'zJ', 'cpk', 'park', 'vot', 'carAccess',
    'walkW', 'occ', 'theta', 'fareFlat', 'fareKm0', 'fareStep', 'fareInc', 'fareCap', 'fareTab', 'bgShare', 'bgSpeed', 'bgWait', 'bgFare', 'roadKeep', 'bgRoad', 'bgSlow', 'accOk', 'gtS', 'tmS', 'kmS', 'perMin', 'capSh', 'capLz', 'habit', 'habAsc', 'mAsc', 'service', 'feeder', 'habLite', 'hubAsc', 'hubFeed', 'hubEligible',
    'bgNB', 'bgG', 'bgA', 'bgF', 'bgKM', 'bgZs', 'bgZg', 'bgZt', 'bgMax', 'stTheta', 'stGap'];
  function odWorkerMain() {
    let basis = null, id = 0, work = {};
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'basis') { basis = m.data; id = m.id; return; }
      if (m.type === 'recycle') { work = m.data; return; }
      if (m.type !== 'solve') return;
      if (!basis || id !== m.id) { postMessage({ req: m.req, stale: true }); return; }
      const K = Object.assign({}, basis, m.input), out = {}, transfer = [];
      for (const spec of m.output) {
        const key = spec[0];
        if (!spec[1]) { K[key] = out[key] = null; continue; }
        let a = work[key];
        if (!a || a.constructor.name !== spec[1] || a.length !== spec[2]) a = new globalThis[spec[1]](spec[2]);
        a.fill(key === 'choices' ? -2 : 0);
        K[key] = out[key] = a; transfer.push(a.buffer);
      }
      K.cO = new Float64Array(6); K.cR = new Float64Array(6);
      for (let i = 0; i < K.Z; i++) odOrigin(K, i);
      for (const key in m.input) if (ArrayBuffer.isView(m.input[key])) transfer.push(m.input[key].buffer);
      work = {};
      postMessage({ req: m.req, out: out, input: m.input }, transfer);
    };
  }
  const OdPool = {
    list: null, off: false, seq: 0, keySeq: 0, queue: [],
    ready: function () {
      if (this.off || !workerPlan().mode) return false;
      if (this.list) return true;
      let url;
      try {
        const src = '"use strict";\nconst INF=1e30,HW=0,SH=2,LZ=4,NPK=6;\nconst U={dist:' + U.dist.toString() + '};\n' +
          odOrigin.toString() + '\n' + odWorkerMain.toString() + '\nodWorkerMain();\n';
        url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        this.list = [];
        const count = workerPlan().mode;
        for (let i = 0; i < count; i++) {
          const w = new Worker(url), slot = { w: w, key: 0, req: null, buffers: {} };
          w.onmessage = e => this.done(slot, e.data);
          w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); this.fail((e && e.message) || '工作线程出错'); };
          w.onmessageerror = () => this.fail('工作线程消息无法读取');
          this.list.push(slot);
        }
        return true;
      } catch (e) { this.fail(String(e && e.message || e)); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      this.off = true; this.why = why;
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
    pump: function () {
      // 及时释放已取消、换图或过时的请求，不让排队的闭包长期持有旧模型。
      this.queue = this.queue.filter(r => { if (r.alive()) return true; r.failed = true; r.done = true; r.K = null; return false; });
      for (const s of this.list || []) {
        if (s.req || !this.queue.length) continue;
        const r = this.queue.shift(), K = r.K;
        s.req = r;
        try {
          if (s.key !== r.key) {
            const data = {}, transfer = [];
            for (const key of OD_FIXED) {
              const v = K[key]; data[key] = ArrayBuffer.isView(v) ? v.slice() : v;
              if (ArrayBuffer.isView(data[key])) transfer.push(data[key].buffer);
            }
            data.acc = K.acc ? { zCov: K.acc.zCov, zl: K.acc.zl, zFeedS: K.acc.zFeedS, zFeedD: K.acc.zFeedD } : null;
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
          s.w.postMessage({ type: 'solve', id: r.key, req: r.id, input: input, output: output }, transfer);
        } catch (e) { this.fail(String(e && e.message || e)); return; }
      }
    },
    done: function (s, m) {
      const r = s.req;
      if (!r || r.id !== m.req) { this.fail('方式选择请求不匹配'); return; }
      try {
        if (m.stale) r.failed = true;
        else {
          if (!r.alive()) r.failed = true;
          else for (const key of OD_OUT) if (m.out[key]) r.K[key].set(m.out[key]);
          const sk = r.K.skimStore;
          if (sk) { sk.gt = m.input.gtS; sk.tm = m.input.tmS; sk.km = m.input.kmS; }
          delete m.input.gtS; delete m.input.tmS; delete m.input.kmS;
          s.buffers = m.input;
          const transfer = OD_OUT.filter(key => m.out[key]).map(key => m.out[key].buffer);
          s.w.postMessage({ type: 'recycle', data: m.out }, transfer);
        }
        r.done = true; r.K = null; s.req = null;
        this.pump(); CarPool.notify();
      } catch (e) { this.fail(String(e && e.message || e)); }
    },
  };
  CM.OdPool = OdPool;
  // 地铁最短路（广义成本）也放到工作线程（v2.3 高密度线网）：每次迭代要为每座车站算一棵最短路树，
  // 六百多座车站时主线程上要算一两秒、按帧切片后改线等待很久。各线程分摊一段起点，算完把这些起点的行转移回来、
  // 拷入同一套数组；算法与主线程完全相同（同一个 metroTree），结果逐位一致。工作线程不可用时照旧在主线程计算
  function skimWorkerMain() {
    let net = null, id = 0, heap = null, work = null;
    onmessage = function (e) {
      const m = e.data;
      if (m.type === 'net') { net = m.net; id = m.id; heap = new Heap(1024); work = { dist: new Float64Array(net.nNodes), dtm: new Float32Array(net.nNodes), dkm: new Float32Array(net.nNodes), tw: loadTemp(net.nNodes, net.nE) }; return; }
      if (!net || id !== m.id) { postMessage({ req: m.req, part: m.part, stale: true }); return; }
      const N = net.N, nn = net.nNodes, n = m.s1 - m.s0;
      if (m.type === 'load') {
        // 客流按快慢分摊：只用本段的路径表，结果与路径表一起交还（路径表留给同一输入的下一轮）
        const out = { load: new Float32Array(net.nE), stIn: new Float32Array(N), stOut: new Float32Array(N) };
        metroLoadBlock(N, nn, net, m.cost, m.D, m.s0, m.dq, m.order, m.nOrd, m.s0, m.s0, m.s1, out, work.tw, m.th, m.gap);
        postMessage({ req: m.req, part: m.part, s0: m.s0, s1: m.s1, load: out.load, stIn: out.stIn, stOut: out.stOut, dq: m.dq, order: m.order, nOrd: m.nOrd, D: m.D }, [out.load.buffer, out.stIn.buffer, out.stOut.buffer, m.dq.buffer, m.order.buffer, m.nOrd.buffer, m.D.buffer]);
        return;
      }
      if (m.type !== 'skim') return;
      // 上一轮的路径表还回来继续用：每轮不再重新申请上百 MB 内存
      const old = m.reuse, fit = old && old.dq && old.dq.length === n * nn, P16 = nn < 65535 && net.nE < 65535 ? Uint16Array : Int32Array;
      const store = { gt: new Float32Array(n * N), tm: new Float32Array(n * N), km: new Float32Array(n * N), dq: fit ? old.dq : new P16(n * nn), order: fit ? old.order : new P16(n * nn), nOrd: fit ? old.nOrd : new Int32Array(n) };
      for (let s = m.s0; s < m.s1; s++) metroTree(net, m.cost, m.tAct, s, work, store, heap, m.tpen, m.s0);
      postMessage({ req: m.req, part: m.part, s0: m.s0, s1: m.s1, store: store }, [store.gt.buffer, store.tm.buffer, store.km.buffer, store.dq.buffer, store.order.buffer, store.nOrd.buffer]);
    };
  }
  const SkimPool = {
    list: null, off: false, seq: 0, netSeq: 0, queue: [], keys: new WeakMap(),
    size: function () { return workerPlan().metro; },
    ready: function () {
      if (this.off || !this.size()) return false;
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
          w.onmessage = e => this.done(slot, e.data);
          w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); this.fail((e && e.message) || '工作线程出错'); };
          w.onmessageerror = () => this.fail('地铁最短路消息无法读取');
          this.list.push(slot);
        }
        return true;
      } catch (e) { this.fail(String(e && e.message || e)); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    fail: function (why) {
      if (this.off) return;
      this.off = true;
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
      parts.forEach(function (p, i) {
        req.left++; req.parts.push(null);
        this.queue.push({ type: 'load', req: req, part: i, s0: p.s0, s1: p.s1, D: D.slice(p.s0 * N, p.s1 * N), dq: p.store.dq, order: p.store.order, nOrd: p.store.nOrd, cost: cost.slice(), th: th, gap: gap });
      }, this);
      if (!req.left) req.done = true;
      this.pump(); return req;
    },
    pump: function () {
      for (const s of this.list || []) {
        if (s.job || !this.queue.length) continue;
        const j = this.queue.shift(); s.job = j;
        try {
          if (s.netId !== j.req.nid) {
            const n = j.req.net;
            s.w.postMessage({ type: 'net', id: j.req.nid, net: { N: n.N, nNodes: n.nNodes, nE: n.nE, outStart: n.outStart, outEdge: n.outEdge, inStart: n.inStart, inEdge: n.inEdge, eTo: n.eTo, eKm: n.eKm, eFrom: n.eFrom, exits: n.exits } });
            s.netId = j.req.nid;
          }
          if (j.type === 'load') { s.w.postMessage({ type: 'load', id: j.req.nid, req: j.req.id, part: j.part, s0: j.s0, s1: j.s1, D: j.D, dq: j.dq, order: j.order, nOrd: j.nOrd, cost: j.cost, th: j.th, gap: j.gap }, [j.D.buffer, j.dq.buffer, j.order.buffer, j.nOrd.buffer, j.cost.buffer]); j.D = j.dq = j.order = j.nOrd = j.cost = null; }
          else {
            const u = j.reuse, tr = u && u.dq ? [u.dq.buffer, u.order.buffer, u.nOrd.buffer] : [];
            s.w.postMessage({ type: 'skim', id: j.req.nid, req: j.req.id, part: j.part, s0: j.s0, s1: j.s1, cost: j.cost, tAct: j.tAct, tpen: j.tpen, reuse: u }, tr); j.reuse = null;
          }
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
  function odOrigin(K, i) {
    const Z = K.Z, NZ = K.NZ, N = K.N, B = K.B;
    const odStart = K.odStart, odDest = K.odDest, t0 = K.t0, t1 = K.t1, t2 = K.t2, t3 = K.t3, t4 = K.t4, t5 = K.t5;
    const co = K.co, cr = K.cr, cO = K.cO, cR = K.cR, facW = K.facW, facWe = K.facWe, odOk = K.odOk;
    const hostZ = K.hostZ, nx = K.nx, ny = K.ny, skT = K.skT, skK = K.skK, kmPerCell = K.kmPerCell;
    const cpk = K.cpk, park = K.park, vot = K.vot, carAccess = K.carAccess, walkW = K.walkW, occ = K.occ, theta = K.theta, fareFlat = K.fareFlat;
    const fareKm0 = K.fareKm0, fareStep = K.fareStep, fareInc = K.fareInc, fareCap = K.fareCap, fareTab = K.fareTab, fareTabN = fareTab.length - 1;
    const bgShare = K.bgShare || 0, bgSpeed = K.bgSpeed, bgWait = K.bgWait, bgFare = K.bgFare, roadKeep = K.roadKeep || 0, bgRoad = K.bgRoad != null ? K.bgRoad : -1, bgSlow = K.bgSlow || 1;
    const acc = K.acc, accOk = K.accOk, zCov = acc ? acc.zCov : null, zl = acc ? acc.zl : null, choices = K.choices, chW = K.chW;
    // 选站分摊（v3.7）：每个有向小区对最多保留 3 对进出站及各自的比例（同一迭代内缓存）；stTheta 方便程度灵敏度，stGap 比最优多出的上限（分钟）
    const stTh = K.stTheta || 0.2, stGap = K.stGap || 12, chA = new Int32Array(3), chB = new Int32Array(3), chP = new Float64Array(3);
    const pkO = K.pkO, pkR = K.pkR, ckR = K.ckR;
    const gtS = K.gtS, tmS = K.tmS, kmS = K.kmS, DS = K.DS, perMin = K.perMin, capSh = K.capSh, capLz = K.capLz;
    const carDem = K.carDem, hasCar = K.hasCar, S = K.S, pT = K.pT, pM = K.pM;
    const habit = K.habit, habAsc = K.habAsc || 0, habLite = K.habLite || 0, mAsc = K.mAsc || 0;
    const hubAsc = K.hubAsc || 0;   // 枢纽接驳（v2.9）：往返火车站、机场的旅客乘地铁的额外倾向（分钟，见 CFG.choice.hubAsc）
    const HF = K.hubFeed, zFeedS = acc && HF ? acc.zFeedS : null, zFeedD = acc && HF ? acc.zFeedD : null;   // 枢纽旅客打车 / 坐公交到附近车站（见 CFG.choice.hubFeed）
    const FD = K.feeder;     // 公交与单车接驳（v4.1，见 CFG.choice.feeder）：住处步行范围以外的居民坐公交或骑车到附近车站换乘，各图通用
    // 背景交通线路（v2.9）：站到站广义时间 bgG、实际时间 bgA、渡轮比例 bgF、里程 bgKM；各小区最近的 3 个车站 bgZs 与接驳时间 bgZg / bgZt
    const bgNB = K.bgNB || 0, bgG = K.bgG, bgA = K.bgA, bgF = K.bgF, bgKM = K.bgKM, bgZs = K.bgZs, bgZg = K.bgZg, bgZt = K.bgZt, bgMax = K.bgMax || 0;
    const zBgR = K.zBgR, zBgF = K.zBgF, bgDS = K.bgDS, bgS = K.bgS;
    const zCW = K.zCW, zCT = K.zCT, zTrips = K.zTrips, zMetro = K.zMetro, zAccess = K.zAccess, zJ = K.zJ, blocks = K.blocks, desTot = K.desTot, desMetro = K.desMetro;
    const zDest = K.zDest, zDestM = K.zDestM, fIn = K.fIn, fInM = K.fInM, fOut = K.fOut, fOutM = K.fOutM, fP = K.fP, fPM = K.fPM;
    for (let k = odStart[i]; k < odStart[i + 1]; k++) {
      const j = odDest[k];
      if (j >= Z && !odOk) continue;
      const fw = j >= Z && facW ? facWe[j - Z] : 1;
      let F1 = 0, F2 = 0, v;
      v = t0[k]; if (v) { const a = v * co[0] * fw, b = v * cr[0] * fw; cO[0] = a; cR[0] = b; F1 += a; F2 += b; } else { cO[0] = 0; cR[0] = 0; }
      v = t1[k]; if (v) { const a = v * co[1] * fw, b = v * cr[1] * fw; cO[1] = a; cR[1] = b; F1 += a; F2 += b; } else { cO[1] = 0; cR[1] = 0; }
      v = t2[k]; if (v) { const a = v * co[2] * fw, b = v * cr[2] * fw; cO[2] = a; cR[2] = b; F1 += a; F2 += b; } else { cO[2] = 0; cR[2] = 0; }
      v = t3[k]; if (v) { const a = v * co[3] * fw, b = v * cr[3] * fw; cO[3] = a; cR[3] = b; F1 += a; F2 += b; } else { cO[3] = 0; cR[3] = 0; }
      v = t4[k]; if (v) { const a = v * co[4] * fw, b = v * cr[4] * fw; cO[4] = a; cR[4] = b; F1 += a; F2 += b; } else { cO[4] = 0; cR[4] = 0; }
      v = t5[k]; if (v) { const cross = j >= K.borderStart, a = v * (cross ? K.borderO : co[5]) * fw, b = v * (cross ? K.borderR : cr[5]) * fw; cO[5] = a; cR[5] = b; F1 += a; F2 += b; } else { cO[5] = 0; cR[5] = 0; }
      for (let dir = 0; dir < 2; dir++) {
        const isOut = dir === 0, o = isOut ? i : j, d = isOut ? j : i, F0 = isOut ? F1 : F2, comp = isOut ? cO : cR;
        if (F0 <= 0) continue;
        const ho = hostZ[o], hd = hostZ[d], pi = isOut ? pkO[k] : pkR[k];
        let ct = Math.abs(skT[pi]), ck = Math.abs(skK[pi]);
        if (!(ct > 0) || ct >= INF) { const straight = U.dist(nx[o], ny[o], nx[d], ny[d]) * kmPerCell * 1.3; ct = straight / 16 * 60 + 3; ck = straight; }
        const carMoney = ck * cpk + park;
        let gtCar = ct + carAccess + carMoney / vot * 60, roadF = 1, tBg = 0;
        // 背景交通（v2.2）：非地铁出行中有 bgShare 比例乘坐电车、普通铁路、渡轮或步行，不占用道路；广义成本按比例混合
        // 路面公交（v3.0，bgRoad ≥ 0）：公交与小巴走道路，行程按拥堵后的汽车时间 × bgSlow 加候车；每位乘客占用的路面为小汽车乘客的 bgRoad 倍
        if (bgShare > 0) {
          if (bgRoad >= 0) { tBg = ct * bgSlow + bgWait; roadF = 1 - bgShare * (1 - bgRoad); }
          else { const dk = U.dist(nx[o], ny[o], nx[d], ny[d]) * kmPerCell * 1.25; tBg = dk / bgSpeed * 60 + bgWait; roadF = 1 - bgShare; }
          gtCar = (1 - bgShare) * gtCar + bgShare * (tBg + bgFare / vot * 60);
        }
        // 背景交通线路（v2.9）：两端各取最近的 3 个车站，选广义时间最短的一对；与开车按 Logit 分担，最多 bgMax
        let sB = 0, tBgL = 0, bgPair = -1, bgFf = 0, bgKm = 0;
        if (bgNB > 0) {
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
            sB = bgMax / (1 + Math.exp(theta * (best - gtCar)));
            if (sB > 0.002) { gtCar = (1 - sB) * gtCar + sB * best; roadF *= 1 - sB; bgFf = bgF[bgPair]; bgKm = bgKM[bgPair]; }
            else { sB = 0; bgPair = -1; }
          }
        }
        // 地铁出行习惯（v2.3）：两端车站周边的成熟度（0–1）；偏好只加在地铁与开车的比较上，并有一部分非地铁出行不再上路
        const hb = habit ? (habit[ho] + habit[hd]) * 0.5 : 0;
        if (hb > 0) roadF *= 1 - habLite * hb;
        let mTime = 0, fare = 0, nCh = 0, q = 0, pMc = 0, qH = 0, fM = 0, fS = -1, fT = -1, fTime = 0, fFare = 0, fKm = 0, rM = 0, rS = -1, rT = -1, rTime = 0, rFare = 0, rKm = 0, rSh = 0;
        const hubT = j >= Z && K.hubEligible[j - Z] ? comp[5] : 0;
        let gtBest = gtCar, ind = 0, indSh = 0, indLz = 0;
        if (acc && (accOk || (o < Z && d < Z))) {
          const fo = zCov[o] || 0, fd = zCov[d] || 0;
          const lo = zl[o], ld = zl[d];
          if (fo > 0 && fd > 0 && lo && ld) {
            // 选站分摊（v3.7）：各进出站组合的权重 = 两端住处底数（离哪座站近）× exp(−stTheta × 比最方便的组合多出的广义分钟)，
            // 取权重最大的 3 组按比例分摊；同一有向小区对在本迭代内只算一次
            const pair = isOut ? k : ckR[k], cb = pair * 3;
            if (choices[cb] === -2) {
              let cmin = INF;
              for (let a = 0; a < lo.length; a++) { const A = lo[a], row = A.s * N; for (let b = 0; b < ld.length; b++) { const Bq = ld[b]; if (A.s === Bq.s) continue; const g = gtS[row + Bq.s]; if (g >= INF) continue; const w = walkW * (A.w + Bq.w) + g; if (w < cmin) cmin = w; } }
              let c0 = -1, c1 = -1, c2 = -1, w0 = 0, w1 = 0, w2 = 0;
              if (cmin < INF) for (let a = 0; a < lo.length; a++) {
                const A = lo[a], row = A.s * N, pa = A.p != null ? A.p : 1;
                for (let b = 0; b < ld.length; b++) {
                  const Bq = ld[b]; if (A.s === Bq.s) continue;
                  const g = gtS[row + Bq.s]; if (g >= INF) continue;
                  const dc = walkW * (A.w + Bq.w) + g - cmin; if (dc > stGap) continue;
                  const w = pa * (Bq.p != null ? Bq.p : 1) * Math.exp(-stTh * dc), code = (a << 3) | b;
                  if (w > w0) { c2 = c1; w2 = w1; c1 = c0; w1 = w0; c0 = code; w0 = w; }
                  else if (w > w1) { c2 = c1; w2 = w1; c1 = code; w1 = w; }
                  else if (w > w2) { c2 = code; w2 = w; }
                }
              }
              const sw = w0 + w1 + w2;
              if (c0 >= 0 && sw > 0) { choices[cb] = c0; choices[cb + 1] = c1; choices[cb + 2] = c2; chW[cb] = w0 / sw; chW[cb + 1] = w1 / sw; chW[cb + 2] = w2 / sw; }
              else { choices[cb] = -1; choices[cb + 1] = -1; choices[cb + 2] = -1; }
            }
            let gtM = 0, sumP = 0;
            for (let qq = 0; qq < 3; qq++) {
              const code = choices[cb + qq]; if (code < 0) continue;
              const A = lo[code >> 3], Bq = ld[code & 7], w = chW[cb + qq], ix = A.s * N + Bq.s, km = kmS[ix];
              let fr = fareFlat, fareN = 0;
              if (fareInc > 0 && km > fareKm0) { fareN = Math.ceil((km - fareKm0) / fareStep - 1e-9); fr += fareN * fareInc; if (fareCap > 0 && fr > fareCap) fr = fareCap; }
              gtM += w * (walkW * (A.w + Bq.w) + gtS[ix] + fareTab[fareN > fareTabN ? fareTabN : fareN]);
              fare += w * fr; mTime += w * (A.w + Bq.w + tmS[ix]);
              chA[nCh] = A.s; chB[nCh] = Bq.s; chP[nCh] = w; nCh++; sumP += w;
            }
            if (nCh) {
              if (sumP > 0 && Math.abs(sumP - 1) > 1e-9) { gtM /= sumP; fare /= sumP; mTime /= sumP; for (let qq = 0; qq < nCh; qq++) chP[qq] /= sumP; }
              pMc = 1 / (1 + Math.exp(theta * (gtM - gtCar - habAsc * hb - mAsc)));
              q = fo * fd * pMc;
              // 旅客带着行李、不开自家车，打车还要排队：同样的地铁条件下比一般出行更愿意乘地铁
              qH = hubT > 0 && hubAsc > 0 ? fo * fd / (1 + Math.exp(theta * (gtM - gtCar - habAsc * hb - mAsc - hubAsc))) : q;
              if (gtM < gtBest) gtBest = gtM;
              // 地铁改善可达性带来的新增购物、休闲出行（Logit 组合效用的改善，按覆盖比例折算；有上限）
              if (comp[SH] > 0 || comp[LZ] > 0) {
                const x = theta * (gtCar - gtM);
                const gain = fo * fd * (x > 30 ? x : Math.log1p(Math.exp(x))) / theta;
                const r = gain * perMin;
                indSh = comp[SH] * Math.min(capSh, r); indLz = comp[LZ] * Math.min(capLz, r); ind = indSh + indLz;
              }
            }
          }
          // 枢纽旅客的接驳（v2.9 玩家反馈：火车站、机场客流太少）：住处步行范围以外的旅客，可以打车或坐公交到 hubFeed.km 以内的
          // 地铁站，再乘地铁往返车站、机场（一般出行不这样做）。接驳按固定分钟 + 每公里分钟计入广义时间，最多 hubFeed.k 的人愿意这样走
          if (hubT > 0 && zFeedS) {
            const zc = isOut ? o : d, zh = isOut ? d : o, fc = zCov[zc] || 0, fh = zCov[zh] || 0, Lh = zl[zh], sF = zc < Z ? zFeedS[zc] : -1;
            if (fc < 1 && fh > 0 && Lh && sF >= 0) {
              const dk = zFeedD[zc], feed = HF.k * Math.min(1, Math.max(0, (HF.km - dk) / (HF.km - 1)));
              let bh = -1, bestH = INF, bwH = 0;
              if (feed > 0) for (let b = 0; b < Lh.length; b++) {
                const Bq = Lh[b]; if (Bq.s === sF) continue;
                const g2 = isOut ? gtS[sF * N + Bq.s] : gtS[Bq.s * N + sF];
                if (g2 >= INF) continue;
                const w = walkW * Bq.w + g2; if (w < bestH) { bestH = w; bh = Bq.s; bwH = Bq.w; }
              }
              if (bh >= 0) {
                const a2 = isOut ? sF : bh, b2 = isOut ? bh : sF, fMin = HF.min + HF.perKm * dk;
                fKm = kmS[a2 * N + b2]; fFare = fareFlat; let fN = 0;
                if (fareInc > 0 && fKm > fareKm0) { fN = Math.ceil((fKm - fareKm0) / fareStep - 1e-9); fFare += fN * fareInc; if (fareCap > 0 && fFare > fareCap) fFare = fareCap; }
                const gtF = bestH + fMin + fareTab[fN > fareTabN ? fareTabN : fN];
                const pF = 1 / (1 + Math.exp(theta * (gtF - gtCar - habAsc * hb - mAsc - hubAsc)));
                fM = hubT * (1 - fc) * feed * fh * pF; fS = a2; fT = b2; fTime = bwH + fMin + tmS[a2 * N + b2];
                if (gtF < gtBest) gtBest = gtF;
              }
            }
          }
          // 通勤接驳只补足居住端步行未覆盖的需求，枢纽旅客已另算。
          if (FD && zFeedS && F0 - hubT > 0) {
            const zc = isOut ? o : d, zh = isOut ? d : o, fc = zCov[zc] || 0, fh = zCov[zh] || 0, Lh = zl[zh], sF = zc < Z ? zFeedS[zc] : -1;
            if (fc < 1 && fh > 0 && Lh && sF >= 0) {
              const dk = zFeedD[zc], feed = FD.k * Math.min(1, Math.max(0, (FD.km - dk) / Math.max(0.5, FD.km - 1)));
              let bh = -1, bestR = INF, bwR = 0;
              if (feed > 0) for (let b = 0; b < Lh.length; b++) {
                const Bq = Lh[b]; if (Bq.s === sF) continue;
                const g2 = isOut ? gtS[sF * N + Bq.s] : gtS[Bq.s * N + sF];
                if (g2 >= INF) continue;
                const w = walkW * Bq.w + g2; if (w < bestR) { bestR = w; bh = Bq.s; bwR = Bq.w; }
              }
              if (bh >= 0) {
                const a2 = isOut ? sF : bh, b2 = isOut ? bh : sF;
                rKm = kmS[a2 * N + b2]; rFare = fareFlat; let rN = 0;
                if (fareInc > 0 && rKm > fareKm0) { rN = Math.ceil((rKm - fareKm0) / fareStep - 1e-9); rFare += rN * fareInc; if (fareCap > 0 && rFare > fareCap) rFare = fareCap; }
                const fTab = fareTab[Math.min(rN, fareTabN)];
                const rMin = FD.min + FD.perKm * dk, gtR = bestR + rMin + fTab;
                rSh = (1 - fc) * fh * feed / (1 + Math.exp(theta * (gtR - gtCar - habAsc * hb - mAsc)));
                rM = (F0 - hubT) * rSh; rS = a2; rT = b2; rTime = bwR + rMin + tmS[a2 * N + b2];
                if (gtR < gtBest) gtBest = gtR;
              }
            }
          }
        }
        // 停运时段的出行回到非地铁方式，步行进站、枢纽接驳、居民接驳和诱增需求都遵循这个比例。
        if (K.service < 1) {
          q *= K.service; qH *= K.service; pMc *= K.service;
          fM *= K.service; rSh *= K.service; rM *= K.service;
        }
        const metroB = (F0 - hubT) * q + hubT * qH, indM = ind * pMc;
        const F = F0 + ind, mW = metroB + indM, metro = mW + fM + rM;
        if (mW > 0) for (let qq = 0; qq < nCh; qq++) DS[chA[qq] * N + chB[qq]] += mW * chP[qq];
        if (fM > 0) DS[fS * N + fT] += fM;
        if (rM > 0) DS[rS * N + rT] += rM;
        const car = F - metro;
        // roadKeep（v2.6，伦敦）：改乘地铁的人空出的路面，有这样一部分又被别的车辆占满（公交与电车竞争、被压抑的小汽车出行），道路不会同比变空
        const onRoad = car + metro * roadKeep;
        if (onRoad > 0) { carDem[pi] += onRoad / occ * roadF; hasCar[ho] = 1; }
        S[0] += F; S[1] += metro; S[2] += car;
        let tCar = bgShare > 0 ? (1 - bgShare) * (ct + carAccess) + bgShare * tBg : ct + carAccess;   // 停车取车全额计入（v4.1，与导航一致）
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
        if (cw > 0) { const mb = F0 * q, rb = F0 * rSh, tc = ((F0 - mb - rb) * tCar + mb * mTime + rb * rTime) * cw; S[9] += comp[HW]; S[10] += tc; zCW[ho] += comp[HW]; zCT[ho] += tc; }
        for (let p = 0; p < NPK; p++) { const c = comp[p]; if (c) { pT[p] += c; pM[p] += c * (p === 5 && hubT > 0 ? qH : q + rSh) + (p === 5 ? fM : 0); } }
        if (ind > 0) { pT[SH] += indSh; pT[LZ] += indLz; pM[SH] += indSh * pMc; pM[LZ] += indLz * pMc; S[11] += ind; S[12] += indM; }
        zTrips[ho] += F; zMetro[ho] += metro;
        if (o < Z && d < Z) zAccess[o] += zJ[d] * Math.exp(-gtBest / 30);
        const key = blocks[ho] * B + blocks[hd];
        desTot[key] += F; desMetro[key] += metro;
        // 吸引统计：去程按目的地计（小区按目的，重要设施单独计）；设施的返程（离开设施）单独计
        if (isOut) {
          if (d < Z) {
            for (let p = 0; p < NPK; p++) { const c = comp[p]; if (c) { zDest[p * Z + d] += c; zDestM[p * Z + d] += c * (p === 5 && hubT > 0 ? qH : q + rSh) + (p === 5 ? fM : 0); } }
            if (ind > 0) { zDest[SH * Z + d] += indSh; zDest[LZ * Z + d] += indLz; zDestM[SH * Z + d] += indSh * pMc; zDestM[LZ * Z + d] += indLz * pMc; }
          } else {
            const f = d - Z;
            fIn[f] += F; fInM[f] += metro;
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
      for (let tt = 0; tt < N; tt++) { const v = D[row + tt]; if (v > 0) { stIn[s] += v; stOut[tt] += v; any = true; } }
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
      for (let tt = 0; tt < N; tt++) { const v = D[row + tt]; if (v > 0) x[exits[tt]] += v; }
      for (let q = no - 1; q > 0; q--) {
        const v = order[pb + q], xv = x[v];
        if (!(xv > 0)) continue;
        const tot = W[v];
        if (tot > 0) for (let k = iS[v]; k < iS[v + 1]; k++) { const e = iE[k], w = We[e]; if (w > 0) { const f = xv * w / tot; load[e] += f; x[eFrom[e]] += f; } }
        x[v] = 0;
      }
      for (let q = 0; q < no; q++) { const u = order[pb + q]; pos[u] = -1; W[u] = 0; x[u] = 0; for (let k = oS[u]; k < oS[u + 1]; k++) We[oE[k]] = 0; }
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
      if (m.type === 'basis') { basis = m.data; req = m.req; return; }
      if (m.type === 'clear') { basis = null; req = null; return; }
      if (!basis || req !== m.req) throw new Error('需求表输入不匹配');
      const per = m.per, rows = m.end - m.begin, start = new Int32Array(rows + 1);
      const D = demandWork(basis, odBuffer(Math.max(per, rows * 120), Float64Array));
      for (let i = m.begin; i < m.end; i++) {
        if (D.out.cap - D.n < per) D.out = odGrow(D.out, D.n, Math.max(D.out.cap * 2, D.n + per * 64));
        demandOrigin(D, i);
        start[i - m.begin + 1] = D.n;
      }
      const dest = D.out.dest.subarray(0, D.n), t = D.out.t.map(a => a.subarray(0, D.n));
      postMessage({ req, part: m.part, start, dest, t }, [start.buffer, dest.buffer, ...t.map(a => a.buffer)]);
    };
  }
  const DEMAND_IDLE_MS = 15000;
  const DemandPool = {
    list: null, off: false, seq: 0, queue: [], requests: new Map(), idleTimer: 0,
    ready: function () {
      const plan = workerPlan();
      const count = Math.min(8, CM.game?.jumping || CM.isLoading?.() ? plan.fastTotal : plan.road + plan.mode + plan.metro);
      if (this.off || count < 2 || typeof Worker === 'undefined' || typeof structuredClone !== 'function') return false;
      this.cancelInactive();
      if (this.list) return true;
      let url;
      try {
        const source = [odBuffer, odGrow, demandWork, demandOrigin, demandWorkerMain].map(String).join('\n');
        url = URL.createObjectURL(new Blob(['"use strict";\n', source, '\ndemandWorkerMain();'], { type: 'text/javascript' }));
        this.list = [];
        for (let i = 0; i < count; i++) {
          const worker = new Worker(url), slot = { worker, job: null, basis: 0 };
          worker.onmessage = e => this.done(slot, e.data);
          worker.onerror = e => { e.preventDefault?.(); this.fail(e.message || '工作线程出错'); };
          worker.onmessageerror = () => this.fail('工作线程消息无法读取');
          this.list.push(slot);
        }
        this.idleTimer = setTimeout(() => this.release(), DEMAND_IDLE_MS);
        return true;
      } catch (e) { this.fail(e.message); return false; }
      finally { if (url) URL.revokeObjectURL(url); }
    },
    close: function () {
      clearTimeout(this.idleTimer);
      for (const slot of this.list || []) {
        slot.worker.onmessage = slot.worker.onerror = slot.worker.onmessageerror = null;
        slot.worker.terminate();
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
      this.off = true;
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
      for (const slot of this.list || []) {
        if (slot.job || !this.queue.length) continue;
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
      scores: new Float64Array(Z), s: new Float64Array(5), kk: new Float64Array(5),
      cand: new Int32Array(Z), candF: new Int32Array(F), out, n: 0, tot: new Float64Array(6),
    });
  }
  // 单个起点的分目的出行分布（生产约束重力模型）：小区按各目的的吸引与距离衰减，重要设施作为独立目的地；
  // 候选目的地取综合份额最高的 240 个小区与份额足够的设施，各目的在候选中按比例分配；最后加上枢纽接驳
  function demandOrigin(D, i) {
    const Z = D.Z, F = D.F, A = D.A, Ls = D.Ls, fA = D.fA, fL = D.fL, rate = D.rate, rw = D.rw, act = D.act;
    const zCx = D.zCx, zCy = D.zCy, nx = D.nx, ny = D.ny, hostZ = D.hostZ, kmPerCell = D.kmPerCell;
    const w = D.w, wf = D.wf, scores = D.scores, s = D.s, kk = D.kk, cand = D.cand, candF = D.candF, tot = D.tot, o = D.out;
    const dest = o.dest, c0 = o.t[0], c1 = o.t[1], c2 = o.t[2], c3 = o.t[3], c4 = o.t[4], c5 = o.t[5];
    const w0 = w[0], w1 = w[1], w2 = w[2], w3 = w[3], w4 = w[4], A0 = A[0], A1 = A[1], A2 = A[2], A3 = A[3], A4 = A[4];
    const L0 = Ls[0], L1 = Ls[1], L2 = Ls[2], L3 = Ls[3], L4 = Ls[4];
    let n = D.n;
    const P = D.zPop[i];
    if (P >= 20) {
      s.fill(0);
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
      const side = D.side, homeSide = side?.[i];
      const xi = zCx[i], yi = zCy[i], corr = D.corr, RN = D.RN, zReg = D.zReg, cRow = corr ? zReg[i] * RN : 0;
      // 距离衰减 exp(-d / L) 查表（v2.2 性能）：按距离等间隔的表线性插值，相对误差约 1e-6，结果与逐个求指数一致；超出表的距离仍逐个求指数
      const X = D.lut, inv = X.inv, nT = X.n, T0 = X.t[0], T1 = X.t[1], T2 = X.t[2], T3 = X.t[3], T4 = X.t[4];
      w0[i] = w1[i] = w2[i] = w3[i] = w4[i] = 0;
      for (const j of act) {
        if (j === i) continue;
        const dx = xi - zCx[j], dy = yi - zCy[j], d = Math.sqrt(dx * dx + dy * dy) * kmPerCell;
        let v, e0, e1, e2, e3, e4;
        const u = d * inv, k = u | 0;
        if (k < nT) { const f = u - k; e0 = T0[k] + (T0[k + 1] - T0[k]) * f; e1 = T1[k] + (T1[k + 1] - T1[k]) * f; e2 = T2[k] + (T2[k + 1] - T2[k]) * f; e3 = T3[k] + (T3[k + 1] - T3[k]) * f; e4 = T4[k] + (T4[k + 1] - T4[k]) * f; }
        else { e0 = Math.exp(-d / L0); e1 = Math.exp(-d / L1); e2 = Math.exp(-d / L2); e3 = Math.exp(-d / L3); e4 = Math.exp(-d / L4); }
        if (side && side[j] !== homeSide) { e0 *= D.cross; e1 *= D.cross; e2 *= D.cross; e3 *= D.cross; e4 *= D.cross; }
        const cf = corr ? corr[cRow + zReg[j]] : 1;   // 历史阶段的区域间走廊（通勤、购物）
        v = A0[j] > 0 ? A0[j] * e0 * cf : 0; w0[j] = v; s0 += v;
        v = A1[j] > 0 ? A1[j] * e1 : 0; w1[j] = v; s1 += v;
        v = A2[j] > 0 ? A2[j] * e2 * cf : 0; w2[j] = v; s2 += v;
        v = A3[j] > 0 ? A3[j] * e3 : 0; w3[j] = v; s3 += v;
        v = A4[j] > 0 ? A4[j] * e4 : 0; w4[j] = v; s4 += v;
      }
      s[0] = s0; s[1] = s1; s[2] = s2; s[3] = s3; s[4] = s4;
      for (let k = 0; k < F; k++) {
        if (!fL[k] || hostZ[Z + k] === i) { for (let p = 1; p < 5; p++) wf[p][k] = 0; continue; }
        const dx = xi - nx[Z + k], dy = yi - ny[Z + k], d = Math.sqrt(dx * dx + dy * dy) * kmPerCell, e = Math.exp(-d / fL[k]) * (side && side[hostZ[Z + k]] !== homeSide ? D.cross : 1);
        for (let p = 1; p < 5; p++) { const v = fA[p][k] * e; wf[p][k] = v; s[p] += v; }
      }
      let nc = 0, nf = 0;
      // 各目的的份额系数（rw / s）先算好，逐个去向只做乘法
      const q0 = s[0] > 0 ? rw[0] / s[0] : 0, q1 = s[1] > 0 ? rw[1] / s[1] : 0, q2 = s[2] > 0 ? rw[2] / s[2] : 0, q3 = s[3] > 0 ? rw[3] / s[3] : 0, q4 = s[4] > 0 ? rw[4] / s[4] : 0;
      for (const j of act) {
        const sh = q0 * w0[j] + q1 * w1[j] + q2 * w2[j] + q3 * w3[j] + q4 * w4[j];
        if (sh > 0.0015) { scores[j] = sh; cand[nc++] = j; }
      }
      const cs = cand.subarray(0, nc);
      cs.sort(function (a, b) { return scores[b] - scores[a]; });
      if (nc > 240) nc = 240;
      // 零碎去向并入（v4.1 性能，玩家建议「远郊 OD 节点汇总」）：预计每天不到 minPair 人次的小区对不单独保留，出行按比例并到本小区
      // 保留的去向（下面按候选的权重和归一化，总量不变）。人少的远郊小区原来也有上百个零碎去向：广州—佛山 2020 年密度低于 2000 人/km²
      // 的小区只有 6.6% 的人口岗位，却占了一半小区对；市区小区对的人次远高于下限，不受影响。每个小区至少保留份额最大的 3 个去向
      if (D.minPair > 0 && P * D.rsum > 0) { const thr = D.minPair / (P * D.rsum); let keep = 0; while (keep < nc && scores[cand[keep]] >= thr) keep++; nc = Math.min(nc, Math.max(keep, 3)); }
      for (let k = 0; k < F; k++) {
        let sh = 0; for (let p = 1; p < 5; p++) if (s[p] > 0) sh += rw[p] * wf[p][k] / s[p];
        if (sh > 0.0003) candF[nf++] = k;
      }
      kk.fill(0);
      for (let q = 0; q < nc; q++) { const j = cand[q]; kk[0] += w0[j]; kk[1] += w1[j]; kk[2] += w2[j]; kk[3] += w3[j]; kk[4] += w4[j]; }
      for (let q = 0; q < nf; q++) { const k = candF[q]; for (let p = 1; p < 5; p++) kk[p] += wf[p][k]; }
      const r0 = P * rate[0], r1 = P * rate[1], r2 = P * rate[2], r3 = P * rate[3], r4 = P * rate[4];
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
  function* skimLayoutGen(Z, odStart, odDest, hostZ, n) {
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
    const find = function (a, b) { let lo = ps[a], hi = ps[a + 1] - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = dest[m]; if (v < b) lo = m + 1; else if (v > b) hi = m - 1; else return m; } return -1; };
    const pkO = new Int32Array(n), pkR = new Int32Array(n);
    for (let i = 0; i < Z; i++) {
      for (let k = odStart[i]; k < odStart[i + 1]; k++) { const b = hostZ[odDest[k]]; pkO[k] = find(i, b); pkR[k] = find(b, i); }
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
  Model.prototype.buildFacNodes = function (C) {
    const city = this.city, Z = this.Z, Fac = CM.Fac;
    const all = Fac ? Fac.list(city) : [];
    const list = all.filter(function (f) { return Fac.active(f, this.year, city); }, this);
    if (CM.DATA.cityLink?.frontier) list.push(...CM.CityLink.nodes(city, C || this.net?.C, this.year));
    const F = list.length, NZ = Z + F;
    const hostZ = new Int32Array(NZ), nx = new Float32Array(NZ), ny = new Float32Array(NZ), reach = new Float32Array(F);
    for (let z = 0; z < Z; z++) hostZ[z] = z;
    const cells = [], cellFac = new Map(), ringFac = new Map(), link = new Uint8Array(F), inner = new Float32Array(F), excl = new Uint8Array(city.N), we = new Float32Array(F);
    const walk = city.walk, VW = city.VW;
    const onRoad = function (cc) { if (!walk) return true; const v = ((cc / city.W) | 0) * VW + cc % city.W; return walk.deg[v] > 0 || walk.deg[v + 1] > 0 || walk.deg[v + VW] > 0 || walk.deg[v + VW + 1] > 0; };
    list.forEach(function (f, k) {
      const c0 = city.cellAt(f.x, f.y);
      hostZ[Z + k] = c0 >= 0 ? city.zoneOf(c0) : 0; nx[Z + k] = f.x; ny[Z + k] = f.y;
      const cs = Fac.siteCells(f, city); cells.push(Int32Array.from(cs));
      for (const c of cs) { let a = cellFac.get(c); if (!a) { a = []; cellFac.set(c, a); } a.push(k); if (f.lmK >= 0) excl[c] = 1; }
      // 出入口（v2.2 修正）：场地格及其外围一圈的陆地格。公园、宫苑、填海地等场地内部没有可步行的街道时，
      // 车站只要能步行到达场地边缘即可服务整个设施（另计场内步行时间），不再因场内不可步行而永远无法接驳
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
    });
    const key = list.map(function (f) { return f.id; }).join(',');
    if (this.fn && this.fn.key !== key) this.facDaily = null;
    this.fn = { F: F, NZ: NZ, list: list, ids: list.map(function (f) { return f.id; }), key: key, hostZ: hostZ, nx: nx, ny: ny, cells: cells, cellFac: cellFac, ringFac: ringFac, link: link, inner: inner, reach: reach, excl: excl, we: we };
    return this.fn;
  };
  Model.prototype.facIndex = function (id) { return this.fn ? this.fn.ids.indexOf(id) : -1; };

  // ---------------- 小区与需求 ----------------
  // 小区汇总：人口、岗位；普通设施的分目的吸引量（上学、购物、医疗、休闲，按用地与人口估算）；枢纽接驳的城市端权重。
  // 地标类重要设施的场地格不计入小区吸引（由设施节点单独吸引），避免重复计算
  Model.prototype.buildZones = function (C) {
    const city = this.city, LU = CM.LU, Z = this.Z;
    const fn = this.buildFacNodes(C), excl = fn.excl;
    const A = this.zA, hub = this.zHub;
    // 空置用地只在开放前排除。机场等设施自己的客流由设施节点计算。
    const vacant = city.regions.map((region, k) => region.empty && !city.regionOpen[k]);
    for (let z = 0; z < Z; z++) {
      let p = 0, j = 0, a = 0, sx = 0, sy = 0, sw = 0, aSc = 0, aSh = 0, aMd = 0, aLz = 0, h = 0, bw = -1, bc = this.zoneCells[z][0];
      for (const c of this.zoneCells[z]) {
        if (vacant[city.region[c]]) continue;
        const pc = city.pop[c], jc = city.jobs[c];
        p += pc; j += jc;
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
  // 每人每日的出行率（来回各一次计为一次往返）：通勤、上学、购物、医疗、休闲
  Model.prototype.tripRates = function (y) {
    const c = CFG.choice, ps = c.purposeShare;
    const wr = U.interp(c.workerRate, y), hr = U.interp(c.hoRate, y);
    const sc = U.interp(ps.sc, y), md = U.interp(ps.md, y), lz = U.interp(ps.lz, y), sh = Math.max(0.05, 1 - sc - md - lz);
    return [wr, hr * sc, hr * sh, hr * md, hr * lz];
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
    const fSum = [0, 0, 0, 0, 0], capK = [1, 1, 1, 1, 1], FCAP = T.facCap || 1;
    for (let k = 0; k < F; k++) { const f = fn.list[k]; if (f.T.hub) continue; const s = Fac.share(f, y); for (let p = 1; p < 5; p++) fSum[p] += s * (f.p[PK[p]] || 0); }
    for (let p = 1; p < 5; p++) if (fSum[p] > FCAP) capK[p] = FCAP / fSum[p];
    for (let k = 0; k < F; k++) {
      const f = fn.list[k];
      if (f.T.hub) { hubs.push(k); continue; }
      fL[k] = L2 * f.T.L;
      const s = Fac.share(f, y);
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
      const f = fn.list[k], out = new Float64Array(Z), tot = f.intercity ? f.daily / 2 : Fac.pax(f, y) / 2 * (ED ? ED.hub : 1);
      let s = 0;
      for (let z = 0; z < Z; z++) {
        if (this.zHub[z] <= 0 || z === fn.hostZ[Z + k]) continue;
        const d = U.dist(f.x, f.y, this.zCx[z], this.zCy[z]) * kmPerCell;
        out[z] = (f.intercity ? weight(z) : this.zHub[z]) * Math.exp(-d / Lh) * (side && side[z] !== side[fn.hostZ[Z + k]] ? hubCross : 1); s += out[z];
      }
      if (s > 0) for (let z = 0; z < Z; z++) out[z] *= tot / s;
      return out;
    }, this);
    const rsum = rate[0] + rate[1] + rate[2] + rate[3] + rate[4];
    const zAsum = new Float64Array(Z);
    for (let z = 0; z < Z; z++) zAsum[z] = A[1][z] + A[2][z] + A[3][z] + A[4][z];
    const act = [];
    for (let z = 0; z < Z; z++) if (!(this.zJobs[z] < 5 && zAsum[z] < 5)) act.push(z);
    // 输出写入复用的类型数组（两套交替使用：新的需求表算完前，旧表保持不变）
    this._odBufs = this._odBufs || [null, null];
    const cur = this.od && this.od.dest ? this.od.dest.buffer : null;
    this._odFlip = this._odBufs[0] && this._odBufs[0].dest.buffer === cur ? 1 : 0;   // 用当前需求表没有引用的那一套
    let ob = this._odBufs[this._odFlip];
    const per = 240 + F + hubs.length;
    if (!ob || ob.cap < Z * 120) ob = this._odBufs[this._odFlip] = odBuffer(Z * 160);
    // 距离衰减表（见 demandOrigin）：覆盖整张地图的对角距离，步长 5 m
    const LH = 0.005, nT = Math.ceil(Math.hypot(CFG.W, CFG.H) * kmPerCell / LH) + 1;
    const lut = { inv: 1 / LH, n: nT, t: Ls.map(function (Lk) { const t = new Float64Array(nT + 1); for (let k = 0; k <= nT; k++) t[k] = Math.exp(-k * LH / Lk); return t; }) };
    const basis = { Z, F, A, Ls, lut, act, corr, RN, side, cross: side ? CM.Juris.cross(y) : 1, zReg: this.zReg, fA, fL, rate, rw: rate.map(r => r / rsum), minPair: CFG.trips.minPair, rsum,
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
            if (performance.now() - sliceAt >= CFG.perf.trafficBuildMs) { yield; sliceAt = performance.now(); }
          }
          pooled = true;
        }
      } finally { DemandPool.cancel(req); }
    }
    if (!pooled) for (let i = 0; i < Z; i++) {
      if (i > 0 && (i & 3) === 0 && performance.now() - sliceAt >= CFG.perf.trafficBuildMs) { yield; sliceAt = performance.now(); }
      if (D.out.cap - D.n < per) D.out = this._odBufs[this._odFlip] = odGrow(D.out, D.n, Math.max(D.out.cap * 2, D.n + per * 64));
      demandOrigin(D, i);
      start[i + 1] = D.n;
    }
    const n = D.n, o = D.out;
    const skim = yield* skimLayoutGen(Z, start, o.dest, fn.hostZ, n);
    this.od = { skim: skim, start: start, dest: o.dest.subarray(0, n), t: o.t.map(function (a) { return a.subarray(0, n); }), tot: D.tot, F: F, NZ: NZ, key: fn.key };
    this.version++;
  };
  // 分步版本（月度处理中使用，避免单帧长时间停顿）。进行期间暂停实时求解与预测（见 step），
  // 使其不会读到新旧混合的小区/需求/路网状态；计算结果与一次性执行相同。
  Model.prototype.refreshCityGen = function* (C, sync) {
    this.refreshing = true;
    this.cancelPredict();
    try {
      this.buildZones(C);
      yield* this.buildDemandGen(sync);
      if (this.city.roadVersion !== this.roadVer) { this.syncRoad(); yield; }
      if (this.net || C) { const NC = C || this.net.C, acc = yield* this.computeAccessGen(NC); this.setNetwork(NC, true, acc); } // 步行网络与覆盖随城市变化重算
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
  // 小区与重要设施节点的接驳表：可步行到达的车站（最多 ACC_MAX 个，v2.9 由 4 个增至 6 个）、覆盖比例与平均步行时间
  const ACC_MAX = 6;   // 接驳组合缓存按每端 3 位编码（a << 3 | b），不能超过 8
  // 分步执行（v2.5 性能）：月结时每处理一批车站让出主线程；结果与一次算完相同
  Model.prototype.computeAccess = function (C) { const it = this.computeAccessGen(C); let r = it.next(); while (!r.done) r = it.next(); return r.value; };
  Model.prototype.computeAccessGen = function* (C) {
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
    const trees = [], accessible = new Uint8Array(N), catchPop = new Float32Array(N), transfers = [];
    const limit = Math.max(maxM, xferM) + 200;
    const treeRules = maxM + ':' + xferM + ':' + CFG.CELL_M;
    if (this._treeWalk !== walk || this._treeRules !== treeRules) { this._treeWalk = walk; this._treeRules = treeRules; this._walkTrees = new Map(); }
    const treeCache = this._walkTrees;
    for (let k = 0; k < N; k++) {
      if ((k & 31) === 31) yield;
      const st = C.stations[k];
      trees.push(null);
      const c0 = city.cellAt(st.x, st.y);
      if (c0 < 0) continue;
      const ci = c0 % city.W, cj = (c0 / city.W) | 0;
      heap.clear(); touched.length = 0;
      const treeKey = st.x + ':' + st.y;
      const cachedTree = treeCache.get(treeKey);
      if (cachedTree) {
        trees[k] = cachedTree.tree; accessible[k] = 1;
        for (let q = 0; q < cachedTree.tree.verts.length; q++) { const v = cachedTree.tree.verts[q]; touched.push(v); D_[v] = cachedTree.exact[q]; }
      } else {
        const corners = [cj * VW + ci, cj * VW + ci + 1, (cj + 1) * VW + ci, (cj + 1) * VW + ci + 1];
        for (const v of corners) {
          if (walk.deg[v] === 0) continue;
          const d0 = U.dist(st.x, st.y, city.vx[v], city.vy[v]) * CFG.CELL_M;
          if (d0 < D_[v]) { if (D_[v] >= INF) touched.push(v); D_[v] = d0; pred[v] = -1; heap.push(d0, v); }
        }
        // 车站所在格四角都不通步行（四周是快速路、没有街道的地块）：出入口接到 2 格内最近的步行路口，路程按直线 × 1.3（v2.9 玩家反馈：
        // 车站明明在运营，进站人数却是 0）
        if (!heap.n) for (let j = Math.max(0, cj - 2); j <= Math.min(city.H, cj + 3); j++) for (let i = Math.max(0, ci - 2); i <= Math.min(city.W, ci + 3); i++) {
          const v = j * VW + i; if (walk.deg[v] === 0) continue;
          const x = city.vx[v], y = city.vy[v], distance = U.dist(st.x, st.y, x, y);
          const d0 = distance * CFG.CELL_M * 1.3;
          if (distance > 2 || d0 > maxM * 0.5 || d0 >= D_[v]) continue;
          // 不用直线接驳跨过水面，跨河步行继续走实际步行网。
          let dry = true;
          for (let q = 0.25; q < 1; q += 0.25) if (city.waterDistAt(st.x + (x - st.x) * q, st.y + (y - st.y) * q) < 0) { dry = false; break; }
          if (dry) { if (D_[v] >= INF) touched.push(v); D_[v] = d0; pred[v] = -1; heap.push(d0, v); }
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
        const exact = new Float64Array(tv.length);
        for (let q = 0; q < tv.length; q++) exact[q] = D_[tv[q]];
        // 上限须高于大型线网的车站数（v2.3）：原先 512，六百多座车站时每次改线都清空重算全部步行树
        if (treeCache.size >= Math.max(2048, N * 2)) treeCache.clear();
        treeCache.set(treeKey, { tree: trees[k], exact: exact });
      }
      // 只有接入运营线路的车站提供服务：未通车站不计覆盖、不参与接驳与站外换乘
      if (C.serviced && !C.serviced[k]) { for (const v of touched) D_[v] = INF; continue; }
      // 覆盖格
      for (let j = Math.max(0, cj - 6); j <= Math.min(city.H - 1, cj + 6); j++) {
        for (let i = Math.max(0, ci - 6); i <= Math.min(city.W - 1, ci + 6); i++) {
          const v0 = j * VW + i;
          const cd = Math.min(D_[v0], D_[v0 + 1], D_[v0 + VW], D_[v0 + VW + 1]) + extra;
          if (cd > maxM) continue;
          const c = j * city.W + i;
          if (cd < cellWalk[c]) { cellWalk[c] = cd; cellStation[c] = k; }
          // 重要设施的场地格：按格计（设施本身可能没有居住人口）
          const fl = cellFac && cellFac.get(c);
          if (fl) for (const f of fl) { let m = fMap.get(f); if (!m) { m = new Map(); fMap.set(f, m); } const e = m.get(k) || [0, 0]; e[0] += 1; e[1] += cd; m.set(k, e); }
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
    // 换乘通道（v3.7）：两端都通车的通道，两个方向各一条；link 为 C.links 的下标（求解器按付费区内换乘处理，见 buildMetro）
    (C.links || []).forEach(function (L, i) {
      if (C.serviced && (!C.serviced[L.a] || !C.serviced[L.b])) return;
      transfers.push({ a: L.a, b: L.b, m: L.m, t: L.t, link: i }, { a: L.b, b: L.a, m: L.m, t: L.t, link: i });
    });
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
    for (let k = 0; k < F; k++) {
      const cs = fn.cells[k], n = Math.max(1, cs.length);
      let cov = 0, wsum = 0;
      for (const c of cs) if (cellWalk[c] <= maxM) { cov++; wsum += cellWalk[c]; }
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
        for (let s = 0; s < N; s++) {
          if ((C.serviced && !C.serviced[s]) || (em && em.has(s)) || (!none && accessible[s])) continue;
          const st = C.stations[s], d = CM.Fac.localWalk(city, f, fn.cells[k], st.x, st.y);
          if (d < 0) continue;
          if (!em) { em = new Map(); eMap.set(k, em); }
          em.set(s, d);
        }
      }
      if (em && em.size) {
        const arr = [], inn = fn.inner[k] + fn.reach[k];
        em.forEach(function (d, s) { arr.push({ s: s, w: wOf((d + inn) / mpm, s), share: 1 }); });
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
    // 枢纽旅客的接驳车站（v2.9）：各小区中心直线 hubFeed.km 以内最近的运营车站（打车或坐公交过去），供 odOrigin 计算
    const HF = CFG.choice.hubFeed, zFeedS = new Int32Array(Z).fill(-1), zFeedD = new Float32Array(Z);
    if (HF && this.zCx) {
      const kmC = CFG.CELL_M / 1000, lim = Math.max(HF.km, CFG.choice.feeder?.km || 0) / kmC, sv = [];
      for (let s = 0; s < N; s++) if (!C.serviced || C.serviced[s]) sv.push(s);
      for (let z = 0; z < Z; z++) {
        const x = this.zCx[z], y = this.zCy[z]; let bd = lim, bs2 = -1;
        for (const s of sv) { const st = C.stations[s], dx = st.x - x; if (dx > bd || -dx > bd) continue; const d = Math.hypot(dx, st.y - y); if (d < bd) { bd = d; bs2 = s; } }
        if (bs2 >= 0) { zFeedS[z] = bs2; zFeedD[z] = bd * kmC; }
      }
    }
    // 人口覆盖率
    let pc = 0, pt = 0;
    for (let c = 0; c < nC; c++) { pt += city.pop[c]; if (cellWalk[c] <= maxM) pc += city.pop[c]; }
    return { cellWalk: cellWalk, cellStation: cellStation, zl: zl, zCov: zCov, zWalk: zWalk, trees: trees, accessible: accessible, catchPop: catchPop, transfers: transfers, coverage: pt > 0 ? pc / pt : 0, zFeedS: zFeedS, zFeedD: zFeedD, NZ: NZ, facKey: fn ? fn.key : '', bgLinks: bgLinks };
  };

  Model.prototype.buildMetro = function (C, acc0) {
    const N = C.stations.length, R = C.routes.length, mc = CFG.metro;
    const acc = acc0 || this.computeAccess(C);
    const platBase = new Int32Array(R);
    let nNodes = N;
    for (let r = 0; r < R; r++) { platBase[r] = nNodes; nNodes += C.routes[r].stIdx.length; }
    // 换乘站（以及有换乘通道的车站，v3.7）分开车站入口、出口和各交路的候车点，进出站不经过站内换乘通道。
    const hasLink = new Uint8Array(N);
    for (const tr of acc.transfers) if (tr.link != null) { hasLink[tr.a] = 1; hasLink[tr.b] = 1; }
    const transfers = C.stationLines.map(function (lines, s) { return lines.size > 1 || (hasLink[s] && lines.size > 0) ? [] : null; });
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
    for (let r = 0; r < R; r++) {
      const rt = C.routes[r], n = rt.stIdx.length;
      const be = new Int32Array(n);
      for (let k = 0; k < n; k++) {
        const s = rt.stIdx[k], plat = platBase[r] + k, list = transfers[s];
        const lv = rt.lvPen && rt.lvPen[k] ? mc.levelXferMin : 0;
        const queue = list ? nNodes++ : s;
        if (list) {
          list.push({ route: r, line: rt.lineId, plat: plat, queue: queue });
          const entry = push(s, queue, 4, r, k, 0, s, 0, lv, 0, 1);
          if (paired && CM.Metro.isShared(C.stations[s], rt.lineId)) shareCost[entry] = 1;
        }
        be[k] = push(queue, plat, 0, r, k, 0, s, 0, list ? 0 : lv, 0, list ? 8 : 9);
        if (list && paired && CM.Metro.isShared(C.stations[s], rt.lineId)) shareCost[be[k]] = -1;
        push(plat, exits[s], 1, r, k, 0, s, 0, lv, 0, 2);
      }
      const nLegs = rt.legSec.length;
      const re = new Int32Array(nLegs * 2);
      for (let k = 0; k < nLegs; k++) {
        const a = platBase[r] + k, b = platBase[r] + ((k + 1) % n), km = rt.legLenM[k] / 1000, ls = rt.legSec[k] / 60;
        // 区间时间含到站后的停站（各站停站时间按站台形式，v3.7）
        const dwB = (rt.dw ? rt.dw[(k + 1) % n] : (rt.dwell ?? mc.dwell)) / 60, dwA = (rt.dw ? rt.dw[k] : (rt.dwell ?? mc.dwell)) / 60;
        re[2 * k] = push(a, b, 2, r, k, 0, -1, km, ls + dwB, 0);
        re[2 * k + 1] = push(b, a, 2, r, k, 1, -1, km, ls + dwA, 0);
      }
      rideEdge.push(re); boardEdge.push(be);
    }
    transfers.forEach(function (list, s) {
      if (!list) return;
      for (const a of list) for (const b of list) {
        if (a.route === b.route) continue;
        const kind = a.line === b.line ? null : CM.Metro.xferKind(C, s, a.line, b.line);
        const walk = CM.Metro.xferWalk(kind);   // 两线站台分开时多走一段（v4.1）
        const edge = push(a.plat, b.queue, 4, b.route, -1, 0, s, 0, walk, 0, 4);
        if (paired && CM.Metro.isShared(C.stations[s], b.line) && !(kind && kind.shared)) shareCost[edge] = 1;
      }
    });
    const walkEnds = new Set();
    acc.transfers.forEach(function (tr, ti) {
      // 换乘通道（v3.7，type 6）：在付费区内，从 a 站各线路的站台走到 b 站各线路的候车点，不过闸机；同一条线不经通道换乘
      if (tr.link != null) {
        const la = transfers[tr.a], lb = transfers[tr.b]; if (!la || !lb) return;
        for (const x of la) for (const y of lb) if (x.line !== y.line) {
          const edge = push(x.plat, y.queue, 6, y.route, -1, 0, tr.b, 0, tr.t, tr.m, 16, tr.link);
          if (paired && CM.Metro.isShared(C.stations[tr.b], y.line)) shareCost[edge] = 1;
        }
        return;
      }
      const time = tr.m / CFG.walk.mPerMin;   // 口岸换乘（一图两城）含通关时间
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
      routeKey: C.routes.map(function (r) { return r.lineId + ':' + (r.svc || '') + ':' + r.stIds.join(','); }), isSvc: Uint8Array.from(C.routes, function (r) { return r.svc ? 1 : 0; }),
      boardShare: null, shareCost: shareCost,
    };
    // 同一线路的交路在同一站有相同的前一站或后一站时，这一段上乘客先来先上：候车按合计频率（区间车在客流大的一段加密）
    if (C.routes.some(function (r) { return r.svc; })) {
      const share = new Map();
      for (let r = 0; r < R; r++) {
        const rt = C.routes[r], n = rt.stIds.length;
        for (let k = 0; k < n; k++) {
          const next = k + 1 < n ? rt.stIds[k + 1] : (rt.loop ? rt.stIds[0] : null), prev = k > 0 ? rt.stIds[k - 1] : (rt.loop ? rt.stIds[n - 1] : null), list = [];
          for (let o = 0; o < R; o++) {
            const ro = C.routes[o]; if (o === r || ro.lineId !== rt.lineId) continue;
            const j = ro.stIds.indexOf(rt.stIds[k]); if (j < 0) continue;
            const m = ro.stIds.length, onext = j + 1 < m ? ro.stIds[j + 1] : (ro.loop ? ro.stIds[0] : null), oprev = j > 0 ? ro.stIds[j - 1] : (ro.loop ? ro.stIds[m - 1] : null);
            if ((next && next === onext) || (prev && prev === oprev)) list.push(o);
          }
          if (list.length) share.set(boardEdge[r][k], list);
        }
      }
      net.boardShare = share;
    }
    // 共用区间（v3.0 玩家反馈：大小交路、支线的满载率不一致）：同一线路、同一方向、前后两站相同的区间，各交路（含支线在主干上的部分）
    // 合成一个区间。装载后合计客流按各交路的运力分摊，同一区间的满载率一致；智能调度按合计断面配车，差额加给小交路（见 shareSections）
    {
      const byKey = new Map();
      for (let r = 0; r < R; r++) {
        const rt = C.routes[r], n = rt.stIdx.length, re = rideEdge[r];
        for (let k = 0; k < rt.legSec.length; k++) for (let d = 0; d < 2; d++) {
          const a = rt.stIdx[k], b = rt.stIdx[(k + 1) % n], key = rt.lineId + '|' + (d ? b + '>' + a : a + '>' + b);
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
    return net;
  };

  // 共用区间（v3.0）：① 同一区间各交路的合计客流按运力（频率 × 载客量）分摊，满载率一致；
  // ② 智能调度的所需频率：先按各交路独有的区间配车，共用区间按合计断面补足差额，差额加给其中最短的交路（小交路；等长的支线平分）。返回各路线的所需频率（环线不参与，为 null）
  Model.prototype.shareSections = function (net, P, plan, p) {
    const C = net.C, mc = CFG.metro, R = net.R, sec = net.sharedSec, tLF = mc.targetLF;
    const capOf = function (r) { const fp = plan && plan[r]; return fp ? fp.cap : C.routes[r].cap; };
    const fOf = function (x) { return Math.max(0, P.freqDir[2 * x.r + (C.routes[x.r].loop ? x.d : 0)] || 0); };   // 没有开车的交路不分客流
    for (const L of sec) {
      let tot = 0, w = 0; for (const x of L) { tot += P.load[x.e]; w += fOf(x) * capOf(x.r); }
      if (w > 0) for (const x of L) P.load[x.e] = tot * fOf(x) * capOf(x.r) / w;
    }
    const need = new Array(R).fill(null), inv = new Uint8Array(R);
    for (const L of sec) for (const x of L) inv[x.r] = 1;
    for (let r = 0; r < R; r++) {
      if (!inv[r] || C.routes[r].loop) continue;
      const re = net.rideEdge[r], cap = capOf(r); let mx = 0;
      for (let q = 0; q < re.length; q++) { const e = re[q]; if (!net.sharedEdge[e] && P.load[e] > mx) mx = P.load[e]; }
      need[r] = Math.max(mx / (cap * tLF), Model.serviceFloor(C.routes[r], p));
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
    if (!P.fIn || P.fIn.length !== F) { P.fIn = new Float32Array(F); P.fInM = new Float32Array(F); P.fOut = new Float32Array(F); P.fOutM = new Float32Array(F); P.fP = new Float32Array(NPK * F); P.fPM = new Float32Array(NPK * F); }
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
      desTot: new Float32Array(this.B * this.B), desMetro: new Float32Array(this.B * this.B),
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
    // 排队延误（v3.7，分钟）：dG 进出站闸机、dX 站内换乘、dP 站台上车（按车站），dL 换乘通道，deny 列车满载上不去多等的时间（按区间）；stPlat 站台上下车人次
    P.dG = new Float32Array(N); P.dX = new Float32Array(N); P.dP = new Float32Array(N); P.stPlat = new Float32Array(N);
    P.dL = new Float32Array(net ? net.nL || 0 : 0); P.deny = new Float32Array(nE);
    delete P.stDelay;
    for (let r = 0; r < R; r++) { P.freq[r] = net.isSvc[r] ? 0 : Model.serviceFloor(net.C.routes[r], p < 0 ? 1 : p); P.freqDir[2 * r] = P.freqDir[2 * r + 1] = P.needDir[2 * r] = P.needDir[2 * r + 1] = P.freq[r]; }   // 加开的交路从停运开始，有配属列车时在求解中升到实际频率
    if (old && oldNet && net) {
      if (reuseFlows) for (const k of ['load', 'stIn', 'stOut', 'stXfer', 'stBoard', 'stPlat']) P[k].set(old[k]);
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
      const P = this.ctxs[dt].per[p], old = { freq: P.freq, freqDir: P.freqDir, needDir: P.needDir, load: P.load, crowd: P.crowd, stIn: P.stIn, stOut: P.stOut, stXfer: P.stXfer, stBoard: P.stBoard, dG: P.dG, dX: P.dX, dP: P.dP, stPlat: P.stPlat, dL: P.dL, deny: P.deny };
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
    const sIdx = new Map(); old.C.stations.forEach(function (s, i) { sIdx.set(s.id, i); });
    const map = Int32Array.from(C.stations, function (s) { const o = sIdx.get(s.id); return o === undefined ? -1 : o; });
    const KEYS = ['stIn', 'stOut', 'stXfer', 'stBoard', 'dG', 'dX', 'dP', 'stPlat'], oN = old.N, nN = net.N;
    const remap = function (P) {
      if (!P) return;
      for (const k of KEYS) { const a = P[k]; if (!a || a.length !== oN) continue; const b = new Float32Array(nN); for (let i = 0; i < nN; i++) if (map[i] >= 0) b[i] = a[map[i]]; P[k] = b; }
      if (P.solveSignature && P.solveSignature.net === old) P.solveSignature.net = net;
    };
    const periods = new Set(DT.flatMap(dt => this.ctxs[dt].per.concat(this.results?.[dt]?.per || [])));
    for (const P of periods) remap(P);
    const wasLive = !!this.gen && !this.settled;
    this.gen = null; this.epoch = (this.epoch || 0) + 1;   // 进行中的后台求解拿的是旧线网，作废后按新线网接着算
    this.net = net;
    if (this.habitAge) this.setHabit(this.habitAge);
    if (this.settledAt && this.settledAt.net === old) this.settledAt.net = net;
    if (wasLive) this.settled = false;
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
      if (dm && dG) { const s = net.eSt[e]; if (dm & 1) q += dG[s]; if (dm & 2) q += dG[s]; if (dm & 4) q += dX[s]; if (dm & 8) q += dP[s]; if ((dm & 16) && dL) q += dL[aux[e]] || 0; }
      if (ty === 0) {
        let fr = Model.boardFreq(P, net, r);
        if (fr > 0) {
          const shareL = net.boardShare ? net.boardShare.get(e) : null;
          if (shareL) for (const o of shareL) fr += Model.boardFreq(P, net, o);
          const w = 60 / (2 * Math.max(0.5, fr));
          c = wW * w + prm.xpen + wW * q; t = w + q;
          if (net.eT0[e] > 0) { c += prm.walkW * net.eT0[e]; t += net.eT0[e]; }   // 天地换乘的垂直通道
        } else c = INF;
      } else if (ty === 1) {
        if (!(Model.boardFreq(P, net, r) > 0)) c = INF;
        else { c = prm.walkW * net.eT0[e] + wW * q; t = net.eT0[e] + q; }
      } else if (ty === 2) {
        if (Model.dirFreq(P, net, r, net.eDir[e]) > 0) { const dn = deny ? deny[e] : 0; c = net.eT0[e] * P.crowd[e] + wW * dn; t = net.eT0[e] + dn; }
        else c = INF;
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
  Model.prototype.metroSkim = function* (net, P, p, prm, store) {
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
    if (!this.syncSolve && N >= 48 && SkimPool.ready()) {
      const reuse = store.parts; store.parts = null;
      const req = SkimPool.submit(net, cost.slice(), tAct.slice(), prm.xpen, reuse);
      yield* waitForWorker(SkimPool, req, () => req.left);
      if (!req.failed) {
        for (const r of req.parts) {
          const a = r.store, s0 = r.s0;
          store.gt.set(a.gt, s0 * N); store.tm.set(a.tm, s0 * N); store.km.set(a.km, s0 * N);
          a.gt = a.tm = a.km = null;   // 已拷入整表，不再占内存
          if ((r.part & 3) === 3) yield;
        }
        store.parts = req.parts; store.dq = store.order = store.nOrd = null;
        store.skimKey=key;store.transferPen=prm.xpen;store.valid=true;
        return;
      }
    }
    // 没有工作线程（或线程出错）：在主线程计算，路径表放在这份存储里（dq：各节点广义费用 × 100 取整，与线程上的 16 位表逐位一致）
    store.parts = null;
    if (!store.dq) { store.dq = new Int32Array(N * nn); store.order = new Int32Array(N * nn); store.nOrd = new Int32Array(N); }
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
    const BW = this.BW, ZW = this.ZW;
    if (!this.zoneBlock) this.zoneBlock = Int32Array.from({ length: this.Z }, function (_, z) { return (((z / ZW) | 0) >> 1) * BW + ((z % ZW) >> 1); });
    const lay = od.skim, old = P.skimLay, oT = P.skimT, oK = P.skimK;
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
  function publishPeriod(P) {
    const o = { stats:P.stats, stable:P.stable };
    for (const k of ['arcVol','arcTime','freq','freqDir','needDir','load','stIn','stOut','stXfer','dG','dX','dP','stPlat','dL','deny','stBoard','zTrips','zMetro','zCW','zCT']) {
      if (P[k]) o[k] = P[k].slice();
    }
    if (P.desTot && P.desMetro) {
      if (writingDest.has(P.desTot)) {
        o.desTot = P.desTot.slice(); o.desMetro = P.desMetro.slice();
      } else {
        publishedDest.add(P.desTot);
        o.desTot = P.desTot; o.desMetro = P.desMetro;
      }
    }
    return o;
  }
  Model.prototype.iterate = function* (net, P, p, opts) {
    opts = opts || {};
    const freeze = !!opts.freeze;
    const buf = opts.buf || this.liveBuf;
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
    const carDem = buf.carDem, hasCar = buf.hasCar;
    carDem.fill(0);
    hasCar.fill(0);
    const st = { trips: 0, metro: 0, car: 0, timeSum: 0, commTrips: 0, commTime: 0, fare: 0, metroPkm: 0, vkt: 0, carPkm: 0, congNum: 0, congDen: 0, crowdPkm: 0, metroTime: 0, carTime: 0,
      tHW: 0, tSC: 0, tSH: 0, tMD: 0, tLZ: 0, tHB: 0, mHW: 0, mSC: 0, mSH: 0, mMD: 0, mLZ: 0, mHB: 0, ind: 0, indM: 0 };
    const pT = new Float64Array(NPK), pM = new Float64Array(NPK);
    const skT = P.skimT, skK = P.skimK;
    const acc = hasMetro ? net.acc : null;
    const accOk = acc && acc.NZ === NZ && acc.facKey === fn.key;   // 接驳表与设施节点一致（城市刷新与网络同步之间的过渡状态下只用小区部分）
    const kmPerCell = CFG.CELL_M / 1000;
    beginDest(P); P.zTrips.fill(0); P.zMetro.fill(0); P.zAccess.fill(0); P.zCW.fill(0); P.zCT.fill(0);
    P.zDest.fill(0); P.zDestM.fill(0); P.fIn.fill(0); P.fInM.fill(0); P.fOut.fill(0); P.fOutM.fill(0); P.fP.fill(0); P.fPM.fill(0);
    const bgn = P.bgDS && CM.BgNet ? CM.BgNet.forModel(this, prm) : null, bgS = new Float64Array(4);
    if (P.bgDS) { P.zBgR.fill(0); P.zBgF.fill(0); P.bgDS.fill(0); }
    const blocks = this.zoneBlock;
    // The same directed OD can appear in several purpose flows. Cache only the winning
    // access-pair indices within this iteration, never rounded costs or stale results.
    // v3.7：每个有向小区对缓存 3 组进出站（Int8 编码）及其比例
    if (hasMetro && (!buf.choice || buf.choice.length !== lay.nCk * 3)) { buf.choice = new Int8Array(lay.nCk * 3); buf.chW = new Float32Array(lay.nCk * 3); }
    const choices = hasMetro ? buf.choice : null, chW = hasMetro ? buf.chW : null;
    if (choices) choices.fill(-2);
    const t = od.t;
    // 方式选择的输入与统计数组（每次迭代一次性组装，见 odOrigin）
    const S = new Float64Array(13), fp = Model.fareParams(this.fare), bg = CM.Eras ? CM.Eras.bg(this.year) : null;
    const K = { Z: Z, NZ: NZ, N: N, B: this.B, odStart: od.start, odDest: od.dest, t0: t[0], t1: t[1], t2: t[2], t3: t[3], t4: t[4], t5: t[5],
      co: co, cr: cr, cO: new Float64Array(NPK), cR: new Float64Array(NPK), facW: facW, facWe: facWe, borderStart: firstLink < 0 ? Z + F : Z + firstLink, borderO, borderR, odOk: od.F === F && od.key === fn.key,
      hostZ: hostZ, nx: nx, ny: ny, skT: skT, skK: skK, kmPerCell: kmPerCell, pkO: lay.pkO, pkR: lay.pkR, ckR: lay.ckR,
      cpk: prm.cpk, park: prm.park, vot: prm.vot, carAccess: prm.carAccess, walkW: prm.walkW, occ: prm.occ, theta: prm.theta, fareFlat: this.fareFor(0),
      fareKm0: fp.km0, fareStep: fp.step, fareInc: fp.inc, fareCap: fp.cap, fareTab: Model.fareTab(this.fare, this.year, prm.vot),
      bgShare: bg ? bg.share * (1 - (net && CM.Takeover ? CM.Takeover.bgCut(net.C.net, this.year) : 0)) : 0, bgSpeed: bg ? bg.speed : 1, bgWait: bg ? bg.wait : 0, bgFare: bg ? bg.fare : 0, roadKeep: bg ? bg.keep : 0, bgRoad: bg && bg.road != null ? bg.road : -1, bgSlow: bg ? bg.slow || 1 : 1,
      acc: acc, accOk: !!accOk, choices: choices, chW: chW, stTheta: CFG.choice.stTheta || 0.2, stGap: CFG.choice.stGap || 12, skimStore: store, gtS: store ? store.gt : null, tmS: store ? store.tm : null, kmS: store ? store.km : null, DS: store ? store.D : null,
      perMin: IND.perMin, capSh: IND.cap.sh, capLz: IND.cap.lz,
      habit: this.habit && this.habit.length === Z ? this.habit : null, habAsc: CFG.habit ? CFG.habit.asc : 0, habLite: CFG.habit ? CFG.habit.carLite : 0, hubAsc: CFG.choice.hubAsc || 0, hubFeed: CFG.choice.hubFeed || null, mAsc: CFG.choice.metroAsc || 0, service: metroService[p], feeder: CFG.choice.feeder,
      hubEligible: Uint8Array.from(fn.list, f => f.T?.hub && !f.ext?.gate),
      carDem: carDem, hasCar: hasCar, S: S, pT: pT, pM: pM, zTrips: P.zTrips, zMetro: P.zMetro, zAccess: P.zAccess, zCW: P.zCW, zCT: P.zCT, zJ: this.zJobs, blocks: blocks, desTot: P.desTot, desMetro: P.desMetro,
      zDest: P.zDest, zDestM: P.zDestM, fIn: P.fIn, fInM: P.fInM, fOut: P.fOut, fOutM: P.fOutM, fP: P.fP, fPM: P.fPM,
      bgNB: bgn ? bgn.NB : 0, bgG: bgn ? bgn.G : null, bgA: bgn ? bgn.A : null, bgF: bgn ? bgn.F : null, bgKM: bgn ? bgn.KM : null, bgZs: bgn ? bgn.zs : null, bgZg: bgn ? bgn.zg : null, bgZt: bgn ? bgn.zt : null, bgMax: bgn ? bgn.max : 0,
      zBgR: bgn ? P.zBgR : null, zBgF: bgn ? P.zBgF : null, bgDS: bgn ? P.bgDS : null, bgS: bgn ? bgS : null };
    let odDone = false;
    if (!this.syncSolve && OdPool.ready()) {
      const self = this, isPred = !!opts.pred || buf === this.predBuf, ep = isPred ? this.predEpoch : this.epoch;
      const req = OdPool.submit(this, K, od, fn, function () { return !self.retired && (isPred ? self.predEpoch === ep : self.epoch === ep); });
      yield* waitForWorker(OdPool, req, () => req.done ? 0 : 1);
      odDone = !req.failed;
      // 行程时间表在线程手里时出了错：重新算一遍，再在主线程做方式选择
      if (!odDone && store && !(store.gt.length === N * N)) {
        store.gt = new Float32Array(N * N); store.tm = new Float32Array(N * N); store.km = new Float32Array(N * N); store.valid = false; store.parts = null;
        yield* this.metroSkim(net, P, p, prm, store);
        K.gtS = store.gt; K.tmS = store.tm; K.kmS = store.km;
      }
    }
    if (!odDone) for (let i = 0; i < Z; i++) { odOrigin(K, i); if ((i & 7) === 7) yield; }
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
          }
          store.parts = parts; store.valid = true;
          loaded = true;
        } else { store.valid = false; yield* this.metroSkim(net, P, p, prm, store); }
      }
      if (!loaded) {
        if (!store.dq) { store.valid = false; yield* this.metroSkim(net, P, p, prm, store); }
        if (store.dq) {
          const k = Math.min(N, SKIM_BLOCKS), out = { load: new Float32Array(nE), stIn: new Float32Array(N), stOut: new Float32Array(N) };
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
        for (let e = 0; e < nE; e++) { const old = P.load[e]; P.load[e] = (old * (1 - lam) + load[e] * lam) * total; }
        const stBoard = work.stBoard, alight = work.alight, xIn = work.xIn, lFlow = work.lFlow;
        stBoard.fill(0); alight.fill(0); xIn.fill(0); if (lFlow.length) lFlow.fill(0);
        const eSt = net.eSt, eTy = net.eType, eAux = net.eAux, CL = net.C.links || [];
        for (let e = 0; e < nE; e++) {
          const ty = eTy[e], v = P.load[e]; if (!(v > 0)) continue;
          if (ty === 0) stBoard[eSt[e]] += v;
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
          P.dG[s] = P.dG[s] * (1 - QB) + QM((P.stIn[s] + P.stOut[s]) / cg) * QB;
          P.dX[s] = P.dX[s] * (1 - QB) + QM(P.stXfer[s] / cx) * QB;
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
          const rt = net.C.routes[r], re = net.rideEdge[r], fp = plan && plan[r], cap = fp ? fp.cap : rt.cap, floor = Model.serviceFloor(rt, p), nd = rt.loop ? 2 : 1;
          for (let d = 0; d < nd; d++) {
            let mx = 0;
            for (let q = 0; q < re.length; q++) if ((nd === 1 || (q & 1) === d) && P.load[re[q]] > mx) mx = P.load[re[q]];
            const need = shareNeed && shareNeed[r] != null ? U.clamp(Math.max(shareNeed[r], floor), 1, mc.fMax) : U.clamp(Math.max(mx / (cap * mc.targetLF), floor), 1, mc.fMax), k = 2 * r + d;
            P.needDir[k] = need;
            let f = P.freqDir[k] * 0.55 + need * 0.45;
            if (fp) { const per = 3600 / Math.max(60, rt.cycleSec); f = fp.manual ? Math.min(mc.fMax, Math.min(fp.manual[d][p], fp.avail[d]) * per) : Math.min(f, mc.fMax, fp.avail[d] * per); }
            P.freqDir[k] = f; if (nd === 1) { P.freqDir[k + 1] = f; P.needDir[k + 1] = need; }
          }
          P.freq[r] = nd === 2 ? (P.freqDir[2 * r] + P.freqDir[2 * r + 1]) / 2 : P.freqDir[2 * r];

          for (let q = 0; q < re.length; q++) {
            const e = re[q];
            const fdir = P.freqDir[2 * r + (nd === 2 ? (q & 1) : 0)], LF = P.load[e] / Math.max(1, fdir * cap);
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
    if (!work || work.G !== G) { work = buf.roadWork = carWork(G); work.G = G; work.aux = new Float32Array(nA); work.auxB = new Float32Array(nA); }
    const aux = work.aux;
    aux.fill(0); work.accN.fill(0);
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
      for (let b = 0; b < CAR_BLOCKS; b++) {
        const os = Int32Array.from(runList.slice(bounds[b], bounds[b + 1])), tStart = new Int32Array(os.length + 1);
        for (let i = 0; i < os.length; i++) tStart[i + 1] = tStart[i] + (pS[os[i] + 1] - pS[os[i]]);
        const tDest = new Int32Array(tStart[os.length]), dem = new Float32Array(tStart[os.length]);
        for (let i = 0; i < os.length; i++) { const a = pS[os[i]], e = pS[os[i] + 1]; tDest.set(pD.subarray(a, e), tStart[i]); dem.set(carDem.subarray(a, e), tStart[i]); }
        blocks.push({ origins: os, tStart: tStart, tDest: tDest, dem: dem, share: share.slice(bounds[b], bounds[b + 1]) });
      }
      const req = CarPool.submit(G, time, blocks, function () { return !self.retired && (isPred ? self.predEpoch === ep : self.epoch === ep); });
      yield* waitForWorker(CarPool, req, () => req.remaining);
      res = req.res;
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
      for (let a = 0; a < nA; a++) aux[a] += auxB[a];
      if (r) { res[b] = null; CarPool.recycle(auxB); }
      yield; // 分块合并也遵守主线程时间切片，避免一次吞掉所有工作线程的结果。
    }
    if (P === this.ctxs.wd.per[0] && !opts.pred) P.peakCars.set(carDem);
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
    if (!P.skimTime || P.skimTime.length !== nA) P.skimTime = new Float32Array(nA);
    P.skimTime.set(P.arcTime);
    for (let a = 0; a < nA; a++) {
      const oldVol = P.arcVol[a], oldTime = P.arcTime[a];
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
      for (const k in st) if (o[k] !== undefined) st[k] = o[k] * 0.4 + st[k] * 0.6;
    }
    P.stats = st;
    P.facKey = fn.key;   // 数组下标只属于本次迭代使用的设施表，不能按新的设施顺序解读。
    P.stable=P.quiet>=3;
    P.warmStart = null;
  };

  // ---------------- 时段流水线（v2.1） ----------------
  // 同一轮里各时段（工作日 / 周末 × 4）的迭代互不依赖：每个时段只读写自己的状态与独占的缓冲区，共享的城市、需求与路网只读。
  // 实时最多 PIPE_W 个时段。高配桌面快进时可再并行两段，结果与逐个执行逐位相同。
  // start(job, buf) 返回该任务的生成器，onDone(job, 返回值) 在任务完成时调用（按完成顺序）。所有任务都在等工作线程时让出 WAIT
  Model.prototype.pipeline = function* (jobs, start, onDone, pred) {
    if(!jobs.length)return;
    const fast = !pred && CM.game?.model === this && CM.game.jumping && this.net?.N <= 250;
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
  Model.prototype.requestReview=function(basis){
    let queued=false;for(const P of this.basisPeriods(basis))if(!P.stable&&P.reviewLimit!==REVIEW_ROUNDS){P.reviewLimit=REVIEW_ROUNDS;queued=true;}
    if(queued)this.wake(this.solveLimit||2);return queued;
  };
  Model.prototype.hasReviewWork=function(){return DT.some(dt=>this.ctxs[dt].per.some(P=>P.reviewLimit&&this.needsWork(P,P.reviewLimit)));};
  Model.prototype.finishTraffic=function(){
    this.computeDaily();this.gen=null;this.settled=true;
    this.settledAt={year:this.year,fare:Model.fareKey(this.fare),city:this.city.version,road:this.city.roadVersion,net:this.net,od:this.od};
  };
  Model.prototype.liveLoop = function* () {
    const self=this;
    for(;;){
      const order=this.dayType==='we'?['we','wd']:['wd','we'],jobs=[];
      for(const dt of order)for(let p=0;p<NP;p++){const P=this.ctxs[dt].per[p],limit=Math.max(this.solveLimit||2,this.periodCurrent(P)?P.reviewLimit||0:0);if(this.needsWork(P,limit))jobs.push([dt,p]);}
      if(!jobs.length){this.finishTraffic();return;}
      yield* this.pipeline(jobs,(j,buf)=>self.iterate(self.net,self.ctxs[j[0]].per[j[1]],j[1],{fullSkim:!self.periodCurrent(self.ctxs[j[0]].per[j[1]]),noSmooth:true,buf}));
      this.cycles++;this.computeDaily();if(this.reviewObserver)this.reviewObserver();if(this.reviewEnough&&this.reviewEnough())this.clearReviews();yield;
    }
  };
  // 空闲时释放多余的求解缓冲（v2.7.1 性能）：时段流水线每个并行槽位约有 4 个「车站数²」的浮点矩阵（八百站的线网每槽约 19 MB）。
  // 交通结果已收敛、TRIM_MS 内没再用到时只留实时求解的一套；建设前预测结束后同样时长内没有新的预测就全部释放。
  // 缓冲区只是临时工作区，用到时按原样重建，计算结果不变
  const TRIM_MS = 15000;
  Model.prototype.trimIdle = function (now) {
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
  const WARM_METRO = ['freq', 'freqDir', 'needDir', 'crowd', 'load', 'stIn', 'stOut', 'stXfer', 'stBoard', 'dG', 'dX', 'dP', 'stPlat', 'dL', 'deny'];
  const WARM_SCALARS = ['iters', 'solveSteps', 'quiet', 'stable', 'reviewLimit', 'demandTotal', 'error', 'stats'];
  // 方式选择的输出：可达性驱动城市逐月生长（zoneAccessNorm），设施与小区客流进入结算和任务，所以按原样恢复；
  // 目的地分布 desTot / desMetro（小区块²）只用于画面，不存，读档后由只评估的那一遍重算
  const WARM_OUT = ['zTrips', 'zMetro', 'zAccess', 'zCW', 'zCT', 'zDest', 'zDestM', 'fIn', 'fInM', 'fOut', 'fOutM', 'fP', 'fPM', 'zBgR', 'zBgF', 'bgDS'];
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
  const ZONE_F32 = ['zPop', 'zJobs', 'zAttr', 'zA', 'zHub', 'zCx', 'zCy'];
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
      const start = a * B, end = start + B;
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
        if (kept && (!(kept.i instanceof Int32Array) || !(kept.t instanceof Float32Array) || !(kept.k instanceof Float32Array) || kept.n !== this.od.skim.n || !kept.t.every(Number.isFinite) || !kept.k.every(Number.isFinite) || kept.i.length !== kept.t.length || kept.i.length !== kept.k.length || kept.i.some(function (i) { return !(i >= 0 && i < kept.n); }))) return fail('行程表标记');
        if (!(vol instanceof Float32Array) || vol.length !== nA || (skim && !(skim instanceof Float32Array && skim.length === nA))) return fail('路网尺寸');
        for (const k of WARM_METRO) { const a = metro[k]; if (!(P[k] instanceof Float32Array) || !a || a.length !== P[k].length) return fail('线网尺寸：' + k); }
        if (!vol.every(Number.isFinite) || (skim && !skim.every(Number.isFinite)) ||
            !Object.values(metro).every(a=>a.every(Number.isFinite)) ||
            !Object.values(outs).every(a=>a.every(Number.isFinite))) return fail('流量异常');
        const stats = o.stats;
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
      const P = s.P; P.arcVol.set(s.vol);
      s.time = new Float32Array(nA);   // 与 iterate 相同的算法：由（单精度）流量得到更新后的路段时间
      for (let a = 0; a < nA; a++) { const x = s.vol[a] / (road.arcCap[a] * capF); s.time[a] = road.arcT0[a] * Math.min(8, 1 + A * x * x * x * x); }
      P.arcTime.set(s.skim || s.time);   // 两遍只评估按存档那一步算行程时间表时的路段时间（旧存档没有就用更新后的）
      for (const k of WARM_METRO) P[k].set(s.metro[k]);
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
      P.arcTime.set(s.time);
      if (s.skim) { if (!P.skimTime || P.skimTime.length !== nA) P.skimTime = new Float32Array(nA); P.skimTime.set(s.skim); }
      // 上次没走通、保留旧行程的小区对（行程表排列与存档时相同，输入指纹已核对）
      for (const k in s.outs) { if (P[k] && P[k].length === s.outs[k].length) P[k].set(s.outs[k]); else console.warn('读档：交通统计 ' + k + ' 尺寸不符，按重算的值'); }
      restoreDestFlows(P, this.zoneBlock, this.B);
      if (s.kept && P.skimT && P.skimT.length === s.kept.n) { const K = s.kept; for (let q = 0; q < K.i.length; q++) { const at = K.i[q]; P.skimT[at] = K.t[q]; P.skimK[at] = K.k[q]; P.skimKept[at] = 1; } }
      P.solveSignature = { net: this.net, od: this.od, year: this.year, fare: Model.fareKey(this.fare), road: this.roadVer, habit: this.habitVer || 0 };
      for (const k of WARM_SCALARS) if (o[k] !== undefined) P[k] = o[k];
      P.facKey = this.fn.key;
      if (o.cur === false) P.solveSignature = null;
    }
    this.cycles = w.cycles;
    // 存档时已收敛的直接定稿；还在补算的（比如刚改过线网）按原来的轮数接着算
    if (w.settled) this.finishTraffic(); else { this.computeDaily(); this.gen = null; this.wake(w.solveLimit || 2); }
    return true;
  };
  Model.prototype.solveReviewsGen=function*(){
    const self=this;this.solving=(this.solving||0)+1;
    try{
      for(let c=0;c<REVIEW_ROUNDS;c++){
        const jobs=[];for(const dt of DT)for(let p=0;p<NP;p++){const P=this.ctxs[dt].per[p];if(P.reviewLimit&&this.needsWork(P,P.reviewLimit))jobs.push([dt,p]);}
        if(!jobs.length)break;
        yield* this.pipeline(jobs,(j,buf)=>self.iterate(self.net,self.ctxs[j[0]].per[j[1]],j[1],{buf,noSmooth:true}));this.cycles++;if(this.reviewObserver){this.computeDaily();this.reviewObserver();}
        if(this.reviewEnough&&this.reviewEnough()){this.clearReviews();break;}
      }
      this.finishTraffic();
    }finally{this.solving--;}
  };
  Model.prototype.resultsFor=function(dt){return this.results&&this.results[dt==='we'?'we':'wd']||this.ctxs[dt==='we'?'we':'wd'];};

  // ---------------- 汇总指标 ----------------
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
          const rt = net.C.routes[r], fp = plan && plan[r];
          const svcH = p === 3 ? 5 : h, fd = P.freqDir && P.freqDir.length === 2 * net.R ? P.freqDir[2 * r] + P.freqDir[2 * r + 1] : 2 * P.freq[r];
          const ck = fd * (rt.lenM / 1000) * (fp ? fp.cars : rt.cars) * svcH;
          D.carKm += ck; D.carKmW += ck * (fp ? fp.opsF : 1);
        }
      }
    }
    D.ready = ok;
    return this.finishDaily(D, perList[0] && perList[0].stats, net);
  };
  Model.prototype.finishDaily = function (D, am, net) {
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
  // 与能力利用率 ratio（三项里最紧的一项，各时段取最大），以及各换乘通道的日客流 link 与利用率 linkR
  Model.prototype.stationDaily = function (per, net) {
    const N = net.N, C = net.C, nL = net.nL || 0;
    const sIn = new Float32Array(N), sOut = new Float32Array(N), sX = new Float32Array(N), peak = new Float32Array(N);
    const pG = new Float32Array(N), pX = new Float32Array(N), pP = new Float32Array(N), ratio = new Float32Array(N), lk = new Float32Array(nL), lkR = new Float32Array(nL);
    const rBoard = new Float32Array(net.R);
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
        const r = C.capG ? Math.max(g / C.capG[s], x / C.capX[s], pl / C.capP[s]) : f / CFG.metro.stationCap[C.stations[s].size];
        if (r > ratio[s]) ratio[s] = r;
      }
      for (let r = 0; r < net.R; r++) { const be = net.boardEdge[r]; for (let q = 0; q < be.length; q++) rBoard[r] += P.load[be[q]] * h; }
      if (nL && P.load && P.load.length === net.nE) {
        const ph = new Float64Array(nL);
        for (let e = 0; e < net.nE; e++) if (net.eType[e] === 6) ph[net.eAux[e]] += P.load[e];
        for (let k = 0; k < nL; k++) { lk[k] += ph[k] * h; const L = C.links[k], r = L ? ph[k] / L.cap : 0; if (r > lkR[k]) lkR[k] = r; }
      }
    }
    return { inn: sIn, out: sOut, xfer: sX, peak: peak, routeBoard: rBoard, gate: pG, xp: pX, plat: pP, ratio: ratio, link: lk, linkR: lkR };
  };
  // 车站高峰能力利用率（v3.7 起取进出站、换乘、站台三项里最紧的）：sd 为 stDaily / stDailyWk 等日汇总
  Model.stRatio = function (sd, i, C) {
    if (sd && sd.ratio && i < sd.ratio.length) return sd.ratio[i];
    const s = C && C.stations[i]; return sd && s ? (sd.peak[i] || 0) / CFG.metro.stationCap[s.size] : 0;
  };
  // 一座车站最紧的排队环节：'gate' 进出站 / 'xfer' 换乘 / 'plat' 站台，以及各项的高峰与能力
  Model.stBottleneck = function (sd, i, C) {
    if (!sd || !sd.gate || !C || !C.capG || i >= sd.gate.length) return null;
    const g = { kind: 'gate', peak: sd.gate[i], cap: C.capG[i] }, x = { kind: 'xfer', peak: sd.xp[i], cap: C.capX[i] }, p = { kind: 'plat', peak: sd.plat[i], cap: C.capP[i] };
    const all = [g, x, p].map(function (o) { o.r = o.cap > 0 ? o.peak / o.cap : 0; return o; });
    return { worst: all.slice().sort(function (a, b) { return b.r - a.r; })[0], all: all };
  };
  // 重要设施与小区吸引的日汇总（设施：到达 inn / 离开 out 及其中乘地铁的部分、分目的到达；小区：分目的吸引与地铁部分、出发总量）
  Model.prototype.attractDaily = function (per) {
    const Z = this.Z, F = this.fn.F;
    const o = { inn: new Float32Array(F), innM: new Float32Array(F), out: new Float32Array(F), outM: new Float32Array(F), purp: new Float32Array(NPK * F), purpM: new Float32Array(NPK * F),
      dest: new Float32Array(NPK * Z), destM: new Float32Array(NPK * Z), trips: new Float32Array(Z), metro: new Float32Array(Z), F: F, key: this.fn.key, ready: true };
    for (let p = 0; p < NP; p++) {
      const P = per[p], h = this.pHours[p];
      if (!P.stats || !P.fIn || P.fIn.length !== F || P.facKey !== o.key) { o.ready = false; continue; }
      for (let k = 0; k < F; k++) { o.inn[k] += P.fIn[k] * h; o.innM[k] += P.fInM[k] * h; o.out[k] += P.fOut[k] * h; o.outM[k] += P.fOutM[k] * h; }
      for (let k = 0; k < NPK * F; k++) { o.purp[k] += P.fP[k] * h; o.purpM[k] += P.fPM[k] * h; }
      for (let k = 0; k < NPK * Z; k++) { o.dest[k] += P.zDest[k] * h; o.destM[k] += P.zDestM[k] * h; }
      for (let z = 0; z < Z; z++) { o.trips[z] += P.zTrips[z] * h; o.metro[z] += P.zMetro[z] * h; }
    }
    return o;
  };
  Model.prototype.computeDaily = function () {
    const net = this.net;
    const dW = this.aggregate(this.ctxs.wd.per, net), dE = this.aggregate(this.ctxs.we.per, net);
    dW.dt = 'wd'; dE.dt = 'we';
    this.dailyWk = dW; this.dailyWe = dE;
    this.daily = this.weekAvg(dW, dE, net);
    this.dailyNow = this.dayType === 'we' ? dE : dW;
    if (net) {
      const a = this.stationDaily(this.ctxs.wd.per, net), b = this.stationDaily(this.ctxs.we.per, net), W = CFG.trips.weekWeights;
      const mix = function (x, y) { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] * W.wd + y[i] * W.we; return o; };
      const mx = function (x, y) { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = Math.max(x[i], y[i]); return o; };
      this.stDailyWk = a; this.stDailyWe = b;
      this.stDaily = { inn: mix(a.inn, b.inn), out: mix(a.out, b.out), xfer: mix(a.xfer, b.xfer), peak: mx(a.peak, b.peak), routeBoard: mix(a.routeBoard, b.routeBoard),
        gate: mx(a.gate, b.gate), xp: mx(a.xp, b.xp), plat: mx(a.plat, b.plat), ratio: mx(a.ratio, b.ratio), link: mix(a.link, b.link), linkR: mx(a.linkR, b.linkR) };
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
      return { inn: o.inn[k], innM: o.innM[k], out: o.out[k], outM: o.outM[k], purp: purp, purpM: purpM };
    };
    if (dt === 'wd' || dt === 'we') return one(this.facData(dt));
    const a = one(this.facData('wd')), b = one(this.facData('we')), W = CFG.trips.weekWeights;
    if (!a || !b) return null;
    const purp = {}, purpM = {}; for (const q of PK) { purp[q] = a.purp[q] * W.wd + b.purp[q] * W.we; purpM[q] = a.purpM[q] * W.wd + b.purpM[q] * W.we; }
    return { inn: a.inn * W.wd + b.inn * W.we, innM: a.innM * W.wd + b.innM * W.we, out: a.out * W.wd + b.out * W.we, outM: a.outM * W.wd + b.outM * W.we, purp: purp, purpM: purpM };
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
  Model.serviceFloor = function (rt, p) {
    const mc = CFG.metro;
    if (!rt) return mc.fMin[p];
    const ns = rt.stIdx.length, sp = rt.lenM / 1000 / Math.max(1, rt.loop ? ns : ns - 1);
    const fs = U.clamp(1.5 - 0.35 * sp, 0.7, 1.3);          // 平均站距 1 km → 1.15；2.3 km 以上 → 0.7
    const fn = U.clamp(0.82 + ns / 45, 0.85, 1.3);          // 8 站 → 1.0；22 站以上 → 1.3
    let f = mc.fMin[p] * fs * fn;
    if (!rt.loop && rt.cycleSec > 0) f = Math.max(f, 2 * 3600 / rt.cycleSec);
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
  // 路线每列车的平均定员（有车队时按配属列车，否则按编组上限 × 默认定员）
  Model.prototype.capOf = function (r, net) { net = net || this.net; const pl = this.fleetOf(net), fp = pl && pl[r]; return fp ? fp.cap : (net && net.C.routes[r] ? net.C.routes[r].cap : 1); };
  // 区间 q（rideEdge 下标：偶数正向、奇数反向）的发车频率
  Model.dirFreq = function (P, net, r, q) { const rt = net.C.routes[r]; return P.freqDir && P.freqDir.length === 2 * net.R ? P.freqDir[2 * r + (rt.loop ? (q & 1) : 0)] : P.freq[r]; };
  // 路线的候车频率（0 表示本时段没有列车）。环线两个方向共用一个上车环节，P.freq 是两向平均；只开一个方向时按在跑的方向算，不被停运方向拉低一半
  Model.boardFreq = function (P, net, r) {
    if (!net.C.routes[r].loop || !P.freqDir || P.freqDir.length !== 2 * net.R) return P.freq[r];
    const a = P.freqDir[2 * r], b = P.freqDir[2 * r + 1];
    return a > 0 && b > 0 ? P.freq[r] : Math.max(a, b);
  };
  // 区间满载率（画面用）：没有列车运行的区间没有运力，不算满载
  Model.sectionLF = function (load, f, cap) { const c = f * cap; return c >= 1 ? (load || 0) / c : 0; };
  // 车队变化（购买、调拨、出售、手动设定）后立即按新的列车数重算各时段频率与运营费用，不等下个月的交通求解；
  // 所需频率（needDir）沿用上次求解结果，客流分配在下次求解时随之调整
  Model.prototype.applyFleet = function () {
    const net = this.net; if (!net || !net.R) return;
    const plan = this.fleetOf(net), mc = CFG.metro; if (!plan) return;
    const sets = [this.ctxs.wd.per, this.ctxs.we.per]; if (this.results) sets.push(this.results.wd.per, this.results.we.per);
    for (const per of sets) for (let p = 0; p < per.length; p++) {
      const P = per[p]; if (!P || !P.freq || P.freq.length !== net.R || !P.freqDir || P.freqDir.length !== 2 * net.R) continue;
      let flipped = false;
      for (let r = 0; r < net.R; r++) {
        const rt = net.C.routes[r], fp = plan[r]; if (!fp) continue;
        const per1 = 3600 / Math.max(60, rt.cycleSec), nd = rt.loop ? 2 : 1;
        for (let d = 0; d < nd; d++) {
          const k = 2 * r + d, f = fp.manual ? Math.min(mc.fMax, Math.min(fp.manual[d][p], fp.avail[d]) * per1) : Math.min(P.needDir[k] || P.freqDir[k] || Model.serviceFloor(rt, p), mc.fMax, fp.avail[d] * per1);
          if ((P.freqDir[k] > 0) !== (f > 0)) flipped = true;
          P.freqDir[k] = f; if (nd === 1) P.freqDir[k + 1] = f;
        }
        P.freq[r] = nd === 2 ? (P.freqDir[2 * r] + P.freqDir[2 * r + 1]) / 2 : P.freqDir[2 * r];
      }
      // 有路线在这一时段开行或停运：可走的线网变了，旧的收敛状态作废，下面的后台求解要重新分配这一时段的客流（只调整列车数时不重算）
      if (flipped && P.solveSignature) { P.solveSteps = 0; P.quiet = 0; P.stable = false; }
    }
    if (!this.solving && !this.refreshing && this.ctxs.wd.per.every(function (P) { return P.stats; })) this.computeDaily();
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
    return{trips,metro,car:Math.max(0,trips-metro),carShare:trips>0?1-metro/trips:1};
  };
  Model.prototype.zoneOpportunity=function(z){
    const net=this.net,acc=net&&net.acc,od=this.od;if(!acc||!od||!this.trafficReady())return 0;
    // 只承诺现有可步行接入且已连通的地铁网络能服务的那部分需求，不把过境车流全算成本地可替代出行。
    if(!this._opportunity||this._opportunity.net!==net){
      const roots=Array.from({length:net.N},(_,i)=>i),find=i=>{while(roots[i]!==i)i=roots[i];return i;};
      for(const r of net.C.routes)for(const st of r.stIdx)roots[find(st)]=find(r.stIdx[0]);
      for(const tr of acc.transfers)roots[find(tr.a)]=find(tr.b);
      this._opportunity={net,roots:roots.map(find)};
    }
    const lo=acc.zl[z];if(!lo)return 0;const connected=new Set(lo.map(a=>this._opportunity.roots[a.s]));let eligible=0;
    for(let k=od.start[z];k<od.start[z+1];k++){
      const d=od.dest[k],ld=acc.zl[d];if(!ld||!ld.some(a=>connected.has(this._opportunity.roots[a.s])))continue;
      let flow=0;for(let p=0;p<NPK;p++)flow+=(od.t[p][k]||0)*CFG.trips.split.wd[PK[p]].o[0]/this.pHours[0];
      eligible+=flow*(acc.zCov[z]||0)*(acc.zCov[d]||0);
    }
    return Math.max(0,eligible-this.zoneTraffic(z).metro);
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
          desTot: new Float32Array(self.B * self.B), desMetro: new Float32Array(self.B * self.B), zTrips: new Float32Array(self.Z), zMetro: new Float32Array(self.Z), zAccess: new Float32Array(self.Z),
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
