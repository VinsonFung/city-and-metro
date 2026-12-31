'use strict';
// 本地存档（无账号）：存档数据保存在浏览器 IndexedDB（容量大），不可用时退回 localStorage；
// 存档索引保存在 localStorage。支持多进度、自动/手动存档、文件导入导出（格式、版本、校验和检查）。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const P = CFG.saves.prefix;
  const IDX = P + 'index';
  const OPEN_TIMEOUT = 5000, TRANSACTION_TIMEOUT = 10000, CACHE_TIMEOUT = 5000;

  // ---------------- 存储后端 ----------------
  let db = null, opening = null;
  function closeDB(connection) {
    // 旧连接的迟到事件不能清掉已经重建的新连接。
    if (db === connection) db = null;
    try { connection.close(); } catch (e) { /* 已关闭。 */ }
  }
  function unavailableDB() {
    const e = new Error('IndexedDB 不可用');
    e.idbUnavailable = true;
    return e;
  }
  function openDB() {
    if (db) return Promise.resolve(db);
    if(opening)return opening;
    opening = new Promise(function (resolve) {
      let settled=false;
      // 打开失败只影响本次操作；下次保存 / 读取仍可恢复，不能整场禁用数据库。
      const fail = function () { if (settled) return; settled = true; clearTimeout(timer); resolve(null); };
      const timer = setTimeout(fail, OPEN_TIMEOUT);
      let req;
      try { req = indexedDB.open('city-metro', 1); } catch (e) { fail(); return; }
      req.onupgradeneeded = function () { if(!req.result.objectStoreNames.contains('slots'))req.result.createObjectStore('slots'); };
      req.onsuccess = function () {
        if(settled){req.result.close();return;}
        settled = true; clearTimeout(timer); db = req.result; const opened = db;
        opened.onversionchange=opened.onclose=function(){closeDB(opened);};
        resolve(db);
      };
      req.onerror = req.onblocked = fail;
    }).finally(function(){opening=null;});
    return opening;
  }
  function idbOp(mode, fn, retry = true) {
    return openDB().then(function (d) {
      if (!d) {
        if (retry && mode === 'readonly') return idbOp(mode, fn, false);
        throw unavailableDB();
      }
      return new Promise(function (resolve, reject) {
        let tx, result, done = false;
        const finish = function (error) {
          if (done) return;
          done = true; clearTimeout(timer);
          if (error) reject(error); else resolve(result);
        };
        const timer = setTimeout(function () {
          finish(Object.assign(new Error('IndexedDB 事务超时'), { name: 'TimeoutError' }));
          try { tx?.abort(); } catch (e) { /* 已结束。 */ }
        }, TRANSACTION_TIMEOUT);
        try {
          tx = d.transaction('slots', mode);
          tx.oncomplete = function () { finish(); };
          // 请求错误会先冒泡到事务，等到 abort 才能从 tx.error 取得具体原因。
          tx.onerror = tx.onabort = function (event) { finish(tx.error || event?.target?.error || new Error('IndexedDB 事务中止')); };
          const request = fn(tx.objectStore('slots'));
          request.onsuccess = function () { result = request.result; };
        } catch (e) {
          finish(e);
          try { tx?.abort(); } catch (e) { /* 已结束。 */ }
        }
      }).catch(function (e) {
        // 关闭中的连接不能再创建事务；异常关闭也可能先中止事务，再派发 close。
        // 本层只有按键 put/get/delete，重新执行同一次操作不会重复创建存档槽位。
        if (!e || (!['InvalidStateError', 'AbortError', 'TimeoutError'].includes(e.name) && !(mode === 'readonly' && e.name === 'UnknownError'))) throw e;
        closeDB(d);
        if (retry) return idbOp(mode, fn, false);
        throw unavailableDB();
      });
    });
  }
  const store = {
    put: function (key, str) {
      return idbOp('readwrite', function (st) { return st.put(str, key); }).then(function () { return 'idb'; })
        .catch(function (e) { if (!e.idbUnavailable) throw e; localStorage.setItem(key, str); return 'ls'; });
    },
    get: function (key, where) {
      if (where === 'ls') return Promise.resolve().then(function () { return localStorage.getItem(key); });
      return idbOp('readonly', function (st) { return st.get(key); })
        .then(function (v) { return v != null ? v : localStorage.getItem(key); }, function (e) {
          const fallback = localStorage.getItem(key);
          // 已知在 IDB 中的存档不能因暂时断连就被误报为「数据丢失」。
          if (fallback == null && where === 'idb') throw e;
          return fallback;
        });
    },
    del: function (key, where) {
      try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
      if (where === 'ls') return Promise.resolve();
      return idbOp('readwrite', function (st) { return st.delete(key); }).catch(function () { /* ignore */ });
    },
  };

  // 手动、自动、导入与备份共用同一提交前校验。
  async function putVerified(key, text) {
    const where = await store.put(key, text);
    try {
      if (await store.get(key, where) !== text) throw new Error('写入后校验失败');
      return where;
    } catch (error) {
      store.del(key, where);
      throw error;
    }
  }

  function quotaError(e) { return e?.name === 'QuotaExceededError' || e?.code === 22 || e?.code === 1014; }

  // 存档和导入额度不足时仅舍弃可重建的交通快照，迁移备份仍须逐字保留。
  function trimOnQuota(env, error, state) {
    if (!quotaError(error)) throw error;
    state = state || JSON.parse(env.body);
    const partner = state.twin?.state;
    if (!state.trafficWarm && !partner?.trafficWarm) throw error;
    if (partner) delete partner.trafficWarm;
    delete state.trafficWarm;
    env.body = JSON.stringify(state);
    env.checksum = U.fnv(env.body);
    return JSON.stringify(env);
  }

  function emptyIndex() { return { games: {}, slots: {} }; }
  function readIndex(strict) {
    try {
      const s = localStorage.getItem(IDX);
      if (!s) return emptyIndex();
      const o = JSON.parse(s);
      const object=function(v){return v&&typeof v==='object'&&!Array.isArray(v);};
      if(!object(o)||!object(o.games)||!object(o.slots)||!Object.values(o.games).every(object)||!Object.values(o.slots).every(object))throw new Error('存档索引格式无效');
      return o;
    } catch (e) { if(strict)throw new Error('存档索引无法读取，已停止改写并保留原数据；请先导出当前进度作为备份。');return emptyIndex(); }
  }
  function writeIndex(idx) { localStorage.setItem(IDX, JSON.stringify(idx)); }
  // 恢复后的多个槽位可能引用同一份正文。仅在索引提交且最后一个引用消失后回收。
  function discardUnused(idx, slot) {
    if (slot?.key && !Object.values(idx.slots).some(s => s.key === slot.key)) store.del(slot.key, slot.store);
  }
  function errMsg(e) {
    if (!e) return '未知错误';
    if (quotaError(e)) return '浏览器本地存储空间不足（可删除旧存档或导出备份后清理）';
    if (e.name === 'SecurityError') return '浏览器禁止本地存储（隐私模式或站点数据被阻止）';
    return e.message || String(e);
  }

  const Save = {};
  // 只复用经逐项核对的旧档。模型、当前指纹、线网或数组校验不通过时重新计算。
  // 仅作用于随存档保存的状态，数据库缓存继续使用当前版本的独立键。
  Save.compatibleTraffic = stamp => CM.CFG.TRAFFIC_MODEL === 11 &&
    CM.SIM_STAMP === '170e7e7b371efefa918fb396b944f9003e9f4490e148724ee6ab0977ecf60d63' &&
    (stamp === '55913a25dae48fa0223daec2c69e7be9506689ac117474361c6826637156e62c' ||
     stamp === '31e51e4059697a726bf0b8c97e1564bf12a12dd3e0328a0ef3c6af9c682019a6' ||
     stamp === 'a3fc22da269752114970d3f3ce5defba43daba9019d85dcb94100edeac785857');
  let writeTail = Promise.resolve(), writeSeq = 0, lastSavedAt = 0;
  // 只跟踪仍在排队的保存，操作完成即释放；删除 / 改名先于数据写入开始时同样有效。
  const pendingWrites = new Set();
  function queueWrite(work) {
    const next = writeTail.then(work);
    writeTail = next.then(function () {}, function () {});
    return next;
  }
  function uniqueWriteId() { return U.uid('') + '-' + (++writeSeq).toString(36); }
  // 同一时钟刻度内也按写入顺序排序，确保自动轮换及「最近存档」正确。
  function savedAt(requested) { lastSavedAt = Math.max(Date.now(), requested || 0, lastSavedAt + 1); return lastSavedAt; }
  Save.init = function () { return openDB(); };
  Save.backend = function () { return db ? 'IndexedDB' : 'localStorage'; };
  Save.available = function () {
    try { const k = P + '__t'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch (e) { return false; }
  };
  // 存档请求当场冻结正文。只有定时自动保存会后台计算校验值与转义外层，
  // 直接保存、退出及小存档仍立即执行。Worker 无响应或受限时用原正文回退。
  function wrapSnapshot(env) {
    const fallback = () => { env.checksum = U.fnv(env.body); return JSON.stringify(env); };
    if (env.body.length < 262144 || typeof Worker !== 'function' || globalThis.document?.hidden) return fallback();
    return new Promise((resolve, reject) => {
      let worker, timer, url, done = false;
      function finish(text) {
        if (done) return;
        done = true; clearTimeout(timer);
        if (worker) worker.terminate();
        if (url) URL.revokeObjectURL(url);
        try { resolve(text || fallback()); } catch (error) { reject(error); }
      }
      try {
        const source = 'const checksum = ' + U.fnv.toString() + '; onmessage = e => {const env=e.data; env.checksum=checksum(env.body); postMessage(JSON.stringify(env));};';
        url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        worker = new Worker(url);
        worker.onmessage = e => finish(typeof e.data === 'string' && e.data.length > env.body.length ? e.data : null);
        worker.onerror = worker.onmessageerror = e => { e.preventDefault?.(); finish(); };
        timer = setTimeout(finish, 1500);
        worker.postMessage(env);
      } catch (_) { finish(); }
    });
  }
  Save.envelope = function (game) { return snapshotEnvelope(game, false); };
  function snapshotEnvelope(game, background) {
    const payload = game.serialize();
    for (const state of saveStates(payload)) {
      const map = saveMap(state);
      supportedMapVersion(state, map);
      validateCityDimensions(state, map);
      if (missingLedgerDate(state.econ)) throw new Error('存档当月账本日期不完整');
    }
    const body = JSON.stringify(payload);
    return { format: CFG.SAVE_FORMAT, version: CFG.SAVE_VERSION, gameVersion: CFG.GAME_VERSION, savedAt: Date.now(), checksum: background ? null : U.fnv(body), body: body };
  }
  // kind: 'auto' | 'manual'；opts: { slotId（覆盖）, label }。返回 Promise<{ok, error, slotId}>
  Save.save = function (game, kind, opts) {
    opts = Object.assign({}, opts);
    let env, trafficSnapshot;
    const background = kind === 'auto' && opts.background === true;
    try { env = snapshotEnvelope(game, background); } catch (e) { return Promise.resolve({ ok: false, error: '序列化失败：' + errMsg(e) }); }
    const cache = CM.TrafficCache;
    try { trafficSnapshot = cache?.capture(game); } catch (e) { /* 交通缓存可以重算。 */ }
    // 请求时即冻结快照及索引摘要；排队期间时间推进、切图或改名不改写本次快照。
    const snap = { id: game.id, name: game.name, mode: game.mode, map: game.mapId || 'gz', createdAt: game.createdAt,
      date: [game.clock.y, game.clock.m, game.clock.d], stations: game.compiled.stations.length, funds: game.econ.isFree() ? null : game.econ.funds };
    const pending = { gameId: snap.id, slotId: opts.slotId, cancelled: false, name: null };
    pendingWrites.add(pending);
    return queueWrite(async function () {
      if (pending.cancelled) return { ok: false, error: '该进度或存档已被删除，本次写入已取消' };
      const idx = readIndex(true); let slotId = opts.slotId;
      if (kind === 'auto') {
        const a1 = idx.slots[snap.id + '.a1'], a2 = idx.slots[snap.id + '.a2'];
        slotId = !a1 ? snap.id + '.a1' : (!a2 ? snap.id + '.a2' : (a1.savedAt <= a2.savedAt ? snap.id + '.a1' : snap.id + '.a2'));
      } else if (!slotId || !idx.slots[slotId]) {
        const manual = Object.values(idx.slots).filter(function (s) { return s.gameId === snap.id && s.kind === 'manual'; });
        if (manual.length >= CFG.saves.maxManual) return { ok: false, error: '该进度的手动存档已达上限（' + CFG.saves.maxManual + ' 个），请覆盖或删除旧存档' };
        slotId = snap.id + '.m' + uniqueWriteId();
      }
      const old = idx.slots[slotId];
      pending.slotId = slotId;
      if (old && old.gameId !== snap.id) return { ok: false, error: '不能覆盖其他进度的存档' };
      const key = P + 'slot.' + slotId + '.' + uniqueWriteId();
      env.savedAt = savedAt(env.savedAt); let str = background ? await wrapSnapshot(env) : JSON.stringify(env);
      const meta = { slotId: slotId, key: key, gameId: snap.id, kind: kind, label: opts.label || (kind === 'auto' ? '自动存档' : '手动存档'),
        date: snap.date, savedAt: env.savedAt, size: str.length, mode: snap.mode, name: snap.name, map: snap.map, stations: snap.stations, funds: snap.funds };
      // 写入串行化，使额度、轮换和覆盖均依据上一次已提交的索引；失败不覆盖旧数据。
      return putVerified(key, str).catch(function (e) {
        str = trimOnQuota(env, e);
        meta.size = str.length;
        if (trafficSnapshot) { cache.discard(trafficSnapshot); trafficSnapshot = null; }
        return putVerified(key, str);
      }).then(function (where) {
        let idx2; try { idx2 = readIndex(true); } catch (e) { store.del(key, where); throw e; }
        // 写入期间删除、改名或其他标签页已提交新快照时，保留较新的索引。
        if (pending.cancelled || (idx.games[snap.id] && !idx2.games[snap.id]) || (old && !idx2.slots[slotId])) {
          store.del(key, where); return { ok: false, error: '该进度或存档已被删除，本次写入已取消' };
        }
        if (idx2.slots[slotId]?.key !== old?.key) {
          store.del(key, where); return { ok: false, error: '该存档已在其他标签页更新，请重试保存' };
        }
        const name = pending.name !== null ? pending.name : (idx.games[snap.id] && idx2.games[snap.id] && idx.games[snap.id].name !== idx2.games[snap.id].name ? idx2.games[snap.id].name : snap.name);
        idx2.games[snap.id] = { gameId: snap.id, name: name, mode: snap.mode, map: snap.map, createdAt: snap.createdAt, updatedAt: env.savedAt };
        meta.name = name;
        meta.store = where; idx2.slots[slotId] = meta;
        try { writeIndex(idx2); } catch (e) { store.del(key, where); throw e; }
        discardUnused(idx2, old);
        return { ok: true, slotId: slotId, savedAt: env.savedAt, size: str.length };
      });
    }).catch(function (e) { return { ok: false, error: errMsg(e) }; }).then(function (result) {
      if (trafficSnapshot && result.ok) {
        // 可重建的缓存独立处理，缓存挂起或写入失败时，已提交的存档仍算保存成功。
        writeTrafficCache(cache, env.body, trafficSnapshot);
      } else if (trafficSnapshot) cache.discard(trafficSnapshot);
      return result;
    }).finally(function () { pendingWrites.delete(pending); });
  };
  function optionalTrafficCache(work) {
    let timer;
    return Promise.race([
      Promise.resolve().then(work).catch(function () { return null; }),
      new Promise(function (resolve) { timer = setTimeout(function () { resolve(null); }, CACHE_TIMEOUT); }),
    ]).finally(function () { clearTimeout(timer); });
  }
  async function writeTrafficCache(cache, body, snapshot) {
    const key = await optionalTrafficCache(function () { return cache.keyFor(body); });
    try { if (key) await cache.put(key, snapshot); }
    catch (e) { /* 可重建的缓存不影响存档。 */ }
    finally { cache.discard(snapshot); }
  }

  // mapId：只列出该地图的进度（不传则列出全部）
  Save.list = function (mapId) {
    const idx = readIndex();
    const grouped = new Map();
    for (const slot of Object.values(idx.slots)) { let a = grouped.get(slot.gameId); if (!a) grouped.set(slot.gameId, a = []); a.push(slot); }
    const games = Object.values(idx.games).filter(function (g) { return !mapId || (CM.mapIdOf ? CM.mapIdOf(g.map) : (g.map || 'gz')) === mapId; }).map(function (g) {
      const slots = (grouped.get(g.gameId) || []).sort(function (a, b) { return b.savedAt - a.savedAt; });
      return Object.assign({}, g, { slots: slots, latest: slots[0] ? slots[0].savedAt : 0 });
    }).filter(function (g) { return g.slots.length; });
    games.sort(function (a, b) { return b.latest - a.latest; });
    return games;
  };
  Save.latest = function (mapId) {
    const g = Save.list(mapId)[0];
    return g ? g.slots[0] : null;
  };
  Save.slotInfo = function (slotId) {
    return readIndex().slots[slotId] || null;
  };
  const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const validMonth = (y, m) => Number.isSafeInteger(y) && Number.isSafeInteger(m) && m >= 1 && m <= 12;
  const validDate = (y, m, d) => validMonth(y, m) && Number.isSafeInteger(d) && d >= 1 && d <= U.daysInMonth(y, m);
  const missingLedgerDate = econ => econ.cur == null || econ.cur.y == null || econ.cur.m == null;

  function validatePayload(payload) {
    if (!payload || !['meta', 'city', 'net', 'econ', 'tasks'].every(name => record(payload[name]))) throw new Error('存档缺少必要数据');
    if (payload.rulesRevision != null && (!Number.isSafeInteger(payload.rulesRevision) || payload.rulesRevision < 0 || payload.rulesRevision > (CFG.RULES_REVISION || 0))) throw new Error('存档使用了当前游戏尚不支持的经营与建设规则，请使用对应版本载入');
    const clock = payload.clock;
    if (!record(clock) || !validDate(clock.y, clock.m, clock.d) ||
        (clock.minute != null && (!Number.isFinite(clock.minute) || clock.minute < 0 || clock.minute > 1440))) throw new Error('存档日期无效');
    if (!Number.isFinite(payload.econ.funds)) throw new Error('存档账户余额无效');
    const cur = payload.econ.cur;
    if (cur != null && (!record(cur) || (cur.y != null && !Number.isSafeInteger(cur.y)) ||
        (cur.m != null && (!Number.isSafeInteger(cur.m) || cur.m < 1 || cur.m > 12)))) throw new Error('存档当月账本日期无效');
  }

  function saveStates(payload) {
    validatePayload(payload);
    if (payload.twin == null) return [payload];
    const id = payload.meta.map || 'gz', merged = CM.MAPS?.gz?.merge?.parts;
    const partner = merged?.[id] && (id === 'fs' || (id === 'gz' && (payload.meta.mapVersion ?? 1) <= merged.gz.ver)) ? (id === 'gz' ? 'fs' : 'gz') : saveMap(payload).twin?.map;
    const other = payload.twin.state;
    if (!partner || payload.twin.map !== partner || other?.meta?.map !== partner || other.twin != null) throw new Error('双城存档中的邻城数据无效');
    validatePayload(other);
    return [payload, other];
  }

  // 存档索引与正文在同一次写入中使用同一个日期。只补齐缺项，保留正文中已确认的日期。
  function recoverIndexedDate(payload, env, slot) {
    if (!slot || !Array.isArray(slot.date) || !Number.isSafeInteger(slot.savedAt) || typeof slot.gameId !== 'string' || !payload?.meta || slot.savedAt !== env.savedAt ||
        slot.gameId !== payload.meta.gameId || (slot.map || 'gz') !== (payload.meta.map || 'gz')) return false;
    const [y, m, d] = slot.date, clock = payload.clock;
    if (!validDate(y, m, d) || (clock != null && !record(clock)) || (clock?.y != null && clock?.m != null && clock?.d != null)) return false;
    if ([['y', y], ['m', m], ['d', d]].some(([key, value]) => clock?.[key] != null && clock[key] !== value)) return false;
    payload.clock = { ...clock, y, m, d };
    return true;
  }

  function readEnvelope(text, slot) {
    let env;
    try { env = JSON.parse(text); } catch (e) { throw new Error('文件不是有效的存档（JSON 解析失败）'); }
    if (!env || env.format !== CFG.SAVE_FORMAT) throw new Error('文件格式不正确：不是《城市与地铁》存档');
    if (!Number.isSafeInteger(env.version)) throw new Error('存档版本格式不正确');
    if (env.version > CFG.SAVE_VERSION) throw new Error('存档版本（' + env.version + '）高于当前游戏支持的版本（' + CFG.SAVE_VERSION + '），无法导入');
    if (env.version < CFG.SAVE_MIN_VERSION) throw new Error('该存档来自 1.0 版（旧示意地图）。1.1 版起改用真实的广州地理，旧存档的城市数据无法对应，请开始新游戏。');
    if (typeof env.body !== 'string' || U.fnv(env.body) !== env.checksum) throw new Error('存档校验失败：文件可能已损坏或被修改');
    let payload;
    try { payload = JSON.parse(env.body); } catch (e) { throw new Error('存档内容损坏'); }
    const clockRecovered = recoverIndexedDate(payload, env, slot);
    validatePayload(payload);
    return { env, payload, clockRecovered };
  }
  Save.parseEnvelope = function (text, slot) {
    const { env, payload, clockRecovered } = readEnvelope(text, slot);
    const states = saveStates(payload);
    const partnerLedger = states.length === 2 && missingLedgerDate(states[1].econ);
    migrateCity(payload);
    if (payload.twin && states.length === 2) migrateCity(states[1]);
    const repair = { clock: clockRecovered, ledger: missingLedgerDate(payload.econ), partnerLedger: !!payload.twin && partnerLedger };
    if (repair.clock || repair.ledger || repair.partnerLedger) Object.defineProperty(payload, '__saveRepair', { value: repair });
    return { env, payload };
  }

  function migrateCity(payload) {
    const mp = saveMap(payload);
    // 地图数据版本：缺省为 1（1.4 版及更早的广州 / 青湾存档）。存档版本高于当前地图数据时拒绝载入；
    // 低于当前版本时按地图登记的迁移函数处理（迁移只作用于解析出的副本，失败时原存档不受影响）
    const mv = supportedMapVersion(payload, mp);
    if (mv < mp.mapVersion || (payload.meta.map || 'gz') !== (mp.id || payload.meta.map || 'gz')) {
      if (!mp.migrate) throw new Error('「' + mp.name + '」地图数据已从第 ' + mv + ' 版更新到第 ' + mp.mapVersion + ' 版，且没有可用的迁移方法');
      try { mp.migrate(payload, mv); payload.meta.mapVersion = mp.mapVersion; } catch (e) { throw new Error('存档迁移失败（' + (e && e.message || e) + '），原存档未改动'); }
      payload.__mapMigratedFrom = mv;   // 载入时先为原存档建立「升级前备份」（见 Save.load）
    }
    validateCityDimensions(payload, mp);
    if ((payload.rulesRevision || 0) < 30 && mp.data && payload.tasks) {
      // v3.5 校正任务地点。按原任务编号和目标名称匹配，保留玩家已取得的进度、期限与历史记录。
      const data = mp.data;
      const specs = [...(data.histTasks || []), ...(data.dynTasks || []), ...(data.eras || []).flatMap(e => e.goals || [])];
      for (const t of [...(payload.tasks.active || []), ...(payload.tasks.offers || [])]) {
        const id = t.kind === 'hist' ? t.id : t.cityId;
        const ref = id && specs.find(s => s.id === id);
        if (!ref?.anchors) continue;
        for (const part of [t, ...(t.parts || [])]) for (const a of part.anchors || []) {
          const point = ref.anchors.find(q => q.name === a.name);
          if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
          a.x = point.x; a.y = point.y;
          if (point.facilityId) a.facilityId = point.facilityId;
        }
      }
    }
  }
  function supportedMapVersion(payload, mp) {
    const mv = payload.meta.mapVersion ?? 1, id = payload.meta.map || 'gz';
    const latest = mp.id && id !== mp.id ? mp.merge?.parts[id]?.ver : mp.mapVersion;
    if (!Number.isSafeInteger(mv) || mv < 1) throw new Error('存档的地图数据版本无效');
    if (latest == null || mv > latest) throw new Error('存档使用的「' + mp.name + '」地图数据为第 ' + mv + ' 版，当前游戏使用第 ' + mp.mapVersion + ' 版，暂不兼容。请使用支持第 ' + mv + ' 版地图的游戏载入，或导出原存档进行兼容检查；刷新当前游戏不能保证解决。');
    if (mv < (mp.minVersion || 1)) throw new Error('存档的「' + mp.name + '」地图数据版本（第 ' + mv + ' 版）过旧，当前版本无法兼容');
    return mv;
  }
  function saveMap(payload) {
    const id = CM.mapIdOf ? CM.mapIdOf(payload.meta.map) : (payload.meta.map || 'gz');
    if (!CM.MAPS || !Object.hasOwn(CM.MAPS, id)) throw new Error('存档使用的地图「' + id + '」在当前版本中不存在');
    return CM.MAPS[id];
  }
  const cityArrays = ['pop', 'jobs', 'bh', 'taken', 'lu', 'street', 'urbanYear'];
  const packedWidths = new Map([['f32', 4], ['i32', 4], ['u16', 2], ['i16', 2], ['u8', 1]]);
  function validateCityDimensions(payload, map) {
    const cells = map.cfg.W * map.cfg.H;
    const verify = name => {
      const a = payload.city[name], size = packedWidths.get(a?.t), bytes = cells * size, pad = (3 - bytes % 3) % 3;
      if (!size || a.n !== cells || typeof a.b !== 'string' || a.b.length !== 4 * Math.ceil(bytes / 3) ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(a.b) || (a.b.endsWith('==') ? 2 : a.b.endsWith('=') ? 1 : 0) !== pad) throw new Error('城市数据不完整或尺寸不符（' + name + '）');
    };
    for (const key of cityArrays) verify(key);
    if (payload.city.fillNew != null) verify('fillNew');
  }
  async function readSlotText(slotId, retry = true) {
    const meta = readIndex(true).slots[slotId];
    if (!meta) throw new Error('存档不存在');
    const text = await store.get(meta.key, meta.store);
    if (text != null) return { meta: meta, text: text };
    // 其他标签页可能已替换该槽位并清理旧键。只追踪同一个槽位的最新索引。
    const updated = retry && readIndex(true).slots[slotId];
    if (updated && updated.key !== meta.key) return readSlotText(slotId, false);
    throw new Error('存档数据丢失（浏览器数据可能已被清理）');
  }
  // 对岸城市的只读线网预览；沿用网页存储重连与迁移校验。
  const previews = new Map();
  Save.linePreview = function (slotId) {
    const meta = Save.slotInfo(slotId);
    if (!meta) return Promise.reject(new Error('存档不存在'));
    if (previews.has(meta.key)) return Promise.resolve(previews.get(meta.key));
    return readSlotText(slotId).then(function (r) {
      const pl = Save.parseEnvelope(r.text, r.meta).payload, net = pl.net, q = function (v) { return Math.round(v * 10) / 10; };
      const out = { junctions: [], segs: [], st: [], lines: Object.keys(net.lines || {}).length, stations: 0, clock: pl.clock ? [pl.clock.y, pl.clock.m] : null };
      const connectedIds = new Set(Array.isArray(pl.intercityStops) ? pl.intercityStops : []);
      for (const id in net.segments) {
        const s = net.segments[id], a = net.stations[s.a], b = net.stations[s.b], L = net.lines[s.line]; if (!a || !b) continue;
        const pts = [q(a.x), q(a.y)]; for (const p of s.pts || []) pts.push(q(p[0]), q(p[1])); pts.push(q(b.x), q(b.y));
        out.segs.push([L && L.color || '#8a94a6', s.type || 'underground', pts]);
      }
      for (const s of Object.values(net.stations)) {
        if (s.v) continue;
        if (s.intercity && connectedIds.has(s.id)) out.junctions.push({ ll: s.intercity, x: s.x, y: s.y, name: s.name });
        out.st.push(q(s.x), q(s.y)); out.stations++;
      }
      if (previews.size > 24) previews.clear();
      previews.set(r.meta.key, out);
      return out;
    });
  };
  // 进度重命名保存在索引中。载入时只修改恢复副本，原始正文仍用于校验与缓存。
  function applySlotName(payload, meta) {
    if (typeof meta.name === 'string') payload.meta.name = meta.name;
  }
  // 载入：旧交通模型的存档（v1.8 及更早）或旧地图版本的存档（地图范围扩展前）在升级前先把原始存档另存为「升级前备份」
  // （只建一次，不计入手动存档上限），备份失败时仍可载入，但不自动保存升级后的进度（见 main.js），原存档不受影响
  Save.load = function (slotId) {
    return readSlotText(slotId).then(function (r) {
      const { env, payload: p } = Save.parseEnvelope(r.text, r.meta);
      applySlotName(p, r.meta);
      const tv = (p.traffic && p.traffic.v) || 1;
      const mp = CM.MAPS[p.meta.map || 'gz'];
      const terrainUpgrade = (p.city.terrainRevision || 1) < (mp.data.terrainRevision || 1);
      const scenicUpgrade = (p.city.scenicRevision || 1) < (mp.data.scenicRevision || 1);
      const displayUpgrade = (p.city.displayRevision || 1) < (mp.data.displayRevision || 1);
      const rulesUpgrade = (p.rulesRevision || 0) < (CFG.RULES_REVISION || 0);
      if (tv >= (CFG.TRAFFIC_MODEL || 1) && !rulesUpgrade && !p.__saveRepair && !p.twin?.state.__mapMigratedFrom && !p.__mapMigratedFrom && !terrainUpgrade && !scenicUpgrade && !displayUpgrade) {
        if (!CM.TrafficCache) return p;
        const cache = CM.TrafficCache;
        return optionalTrafficCache(async function () {
          const key = await cache.keyFor(env.body);
          if (key) return { key: key, state: await cache.get(key) };
          return null;
        }).then(function (cached) {
          if (cached) Object.defineProperties(p, { __trafficKey: { value: cached.key }, __trafficState: { value: cached.state } });
          return p;
        });
      }
      if (r.meta.kind === 'backup') return p;
      return backupBeforeUpgrade(r, p, env).then(function (res) {
        if (res.ok) p.__backupSlot = res.slotId; else p.__backupFailed = res.error || '未知错误';
        return p;
      });
    });
  };
  function backupBeforeUpgrade(r, payload, env) {
    const meta = r.meta, from = (payload.meta && payload.meta.gameVersion) || env.gameVersion || '1.8.0';
    const slotId = meta.gameId + '.bk' + String(env.savedAt || meta.savedAt || 0);
    return queueWrite(async function () {
      const idx = readIndex(true);
      const old = idx.slots[slotId];
      if (old && old.kind === 'backup' && old.gameId === meta.gameId && old.key !== meta.key) {
        try {
          const cached = readEnvelope(await store.get(old.key, old.store), old);
          // 索引存在不代表备份有效；确认格式、校验和及原始快照一致后，才允许跳过备份。
          if (cached.env.body === env.body) return { ok: true, slotId: slotId, existed: true };
        } catch (e) { /* 损坏或丢失的备份从已校验的原存档重建 */ }
      }
      const key = P + 'slot.' + slotId + '.' + uniqueWriteId(), text = r.text;
      return putVerified(key, text).then(function (where) {
        let idx2; try { idx2 = readIndex(true); } catch (e) { store.del(key, where); throw e; }
        if (!idx2.games[meta.gameId] || !idx2.slots[meta.slotId]) { store.del(key, where); return { ok: false, error: '原存档已被删除，备份已取消' }; }
        if (idx2.slots[meta.slotId].key !== meta.key || idx2.slots[slotId]?.key !== old?.key) {
          store.del(key, where);
          return { ok: false, error: '原存档或备份已更新，请重试载入' };
        }
        idx2.slots[slotId] = Object.assign({}, meta, { name: idx2.games[meta.gameId].name ?? meta.name, slotId: slotId, key: key, store: where, kind: 'backup', label: '升级前备份（v' + from + '）', savedAt: meta.savedAt, size: text.length });
        try { writeIndex(idx2); } catch (e) { store.del(key, where); throw e; }
        // 新副本及索引提交后才清理旧备份；不删除原档或其他槽仍引用的数据。
        if (old?.kind === 'backup' && old.gameId === meta.gameId) discardUnused(idx2, old);
        return { ok: true, slotId: slotId, repaired: !!old };
      });
    }).catch(function (e) { return { ok: false, error: errMsg(e) }; });
  }
  Save.remove = function (slotId) {
    const idx = readIndex(true);
    const meta = idx.slots[slotId];
    if (!meta) return;
    delete idx.slots[slotId];
    if (!Object.values(idx.slots).some(function (s) { return s.gameId === meta.gameId; })) delete idx.games[meta.gameId];
    writeIndex(idx);
    for (const pending of pendingWrites) if (pending.slotId === slotId || (!idx.games[meta.gameId] && pending.gameId === meta.gameId)) pending.cancelled = true;
    discardUnused(idx, meta);
  };
  Save.removeGame = function (gameId) {
    const idx = readIndex(true), removed=[];
    for (const s of Object.values(idx.slots)) if (s.gameId === gameId) { delete idx.slots[s.slotId]; removed.push(s); }
    delete idx.games[gameId];
    writeIndex(idx);
    for (const pending of pendingWrites) if (pending.gameId === gameId) pending.cancelled = true;
    for (const slot of removed) discardUnused(idx, slot);
  };
  Save.rename = function (gameId, name) {
    const idx = readIndex(true);
    if (!idx.games[gameId]) return;
    idx.games[gameId].name = name;
    for (const s of Object.values(idx.slots)) if (s.gameId === gameId) s.name = name;
    writeIndex(idx);
    for (const pending of pendingWrites) if (pending.gameId === gameId) pending.name = name;
  };
  Save.fileName = function (meta) {
    const d = meta.date || [0, 0];
    const t = CM.I18n ? CM.I18n.text : function (s) { return s; };
    return t('城市与地铁') + '_' + Array.from(String(meta.name || t('存档'))).slice(0, 46).join('').replace(/[\u0000-\u001f\u007f]/g, '_').replace(/[\\/:*?"<>|]/g, '_') + '_' + U.fileDate(d[0], d[1]) + '.cmsave.json';
  };
  Save.download = function (text, filename) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  };
  Save.exportSlot = function (slotId, original = false) {
    return readSlotText(slotId).then(function (r) {
      let text = r.text, raw = original;
      // 救援入口逐字导出。常规导出只应用进度名称，保留地图版本和所有原始数据。
      if (!raw) {
        try {
          const { env, payload, clockRecovered } = readEnvelope(text, r.meta);
          if (clockRecovered || (typeof r.meta.name === 'string' && payload.meta.name !== r.meta.name)) {
            applySlotName(payload, r.meta);
            env.body = JSON.stringify(payload); env.checksum = U.fnv(env.body);
            text = JSON.stringify(env);
          }
        } catch (e) { raw = true; }
      }
      Save.download(text, Save.fileName(r.meta));
      return { raw: raw };
    });
  };
  Save.exportGame = function (game) {
    const env = Save.envelope(game);
    Save.download(JSON.stringify(env), Save.fileName({ name: game.name, date: [game.clock.y, game.clock.m] }));
  };
  // 导入：校验通过后作为新的手动存档保存，不覆盖已有进度。返回 Promise
  Save.importText = function (text) {
    let r;
    try { r = Save.parseEnvelope(text.replace(/^\uFEFF/, '')); } catch (e) { return Promise.reject(e); }
    return queueWrite(function () {
      const idx = readIndex(true);
      const p = r.payload;
      delete p.__mapMigratedFrom;   // 导入即为新副本（原文件仍在玩家手中），不再另建升级前备份；迁移结果随副本保存
      if (p.mapUpgrade) p.mapUpgrade.imported = true;
      let gameId = p.meta.gameId, name = p.meta.name;
      if (typeof gameId !== 'string' || !gameId.trim()) gameId = p.meta.gameId = U.uid('g');
      if (typeof name !== 'string' || !name.trim()) name = p.meta.name = CM.MAPS[p.meta.map || 'gz']?.name || '存档';
      if (idx.games[gameId]) { gameId = U.uid('g'); name = name + '（导入）'; p.meta.gameId = gameId; p.meta.name = name; }
      const body = JSON.stringify(p);
      const env = { format: CFG.SAVE_FORMAT, version: CFG.SAVE_VERSION, gameVersion: CFG.GAME_VERSION, savedAt: savedAt(), checksum: U.fnv(body), body: body };
      let str = JSON.stringify(env);
      const slotId = gameId + '.m' + uniqueWriteId();
      const key = P + 'slot.' + slotId + '.' + uniqueWriteId();
      return putVerified(key, str).catch(function (e) {
        str = trimOnQuota(env, e, p);
        return putVerified(key, str);
      }).then(function (where) {
        let idx2; try { idx2 = readIndex(true); } catch (e) { store.del(key, where); throw e; }
        // 写入正文期间另一个窗口可能已导入相同进度。不能把两个不同的副本合并到同一索引。
        if (idx2.games[gameId] || idx2.slots[slotId]) {
          store.del(key, where);
          throw new Error('此进度已在其他窗口写入，请重试导入');
        }
        idx2.games[gameId] = { gameId: gameId, name: name, mode: p.meta.mode, map: p.meta.map || 'gz', createdAt: p.meta.createdAt, updatedAt: env.savedAt };
        idx2.slots[slotId] = { slotId: slotId, key: key, store: where, gameId: gameId, kind: 'manual', label: '导入的存档', date: [p.clock.y, p.clock.m, p.clock.d], savedAt: env.savedAt, size: str.length, mode: p.meta.mode, map: p.meta.map || 'gz', name: name, stations: Object.values(p.net.stations || {}).filter(st => st && !st.v).length, funds: p.econ.mode === 'free' ? null : p.econ.funds };
        try { writeIndex(idx2); } catch (e) { store.del(key, where); throw new Error(errMsg(e)); }
        return { slotId: slotId, gameId: gameId, name: name, map: p.meta.map || 'gz' };
      }, function (e) { throw new Error(errMsg(e)); });
    });
  };

  Save.usage = function () {
    let n = 0;
    for (const s of Object.values(readIndex().slots)) n += s.size || 0;
    return n;
  };
  CM.Save = Save;
})(window.CM);
