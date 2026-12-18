// Fault-injected browser storage; never reads a real browser profile or save.
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../js/save.js', import.meta.url), 'utf8');
const config = await readFile(new URL('../js/config.js', import.meta.url), 'utf8');
const util = await readFile(new URL('../js/util.js', import.meta.url), 'utf8');
const fault = name => Object.assign(new Error(name), { name });

function setup() {
  const data = new Map(), memory = new Map(), connections = [];
  const state = { opens: 0, transactions: 0, failOpen: 0, failTransaction: null, before: null, after: null, failIndex: false, failLocal: false, fastTimeouts: false, hangOpen: 0, hangTransaction: 0 };
  const indexedDB = {
    open() {
      state.opens++;
      const request = {};
      if (state.hangOpen > 0) { state.hangOpen--; return request; }
      queueMicrotask(() => {
        if (state.failOpen) { state.failOpen--; request.error = fault('UnknownError'); request.onerror?.(); return; }
        const connection = {
          closed: false,
          close() { this.closed = true; },
          transaction(store, mode) {
            state.transactions++;
            assert.equal(store, 'slots');
            state.before?.(connection, mode);
            if (this.closed) throw fault('InvalidStateError');
            const tx = { error: null };
            const operation = (type, key, value) => {
              const req = {};
              if (state.hangTransaction > 0) { state.hangTransaction--; return req; }
              queueMicrotask(() => {
                if (state.failTransaction) { tx.error = fault(state.failTransaction); state.failTransaction = null; }
                if (tx.error) { tx.onabort?.(); return; }
                if (type === 'put') data.set(key, value);
                if (type === 'delete') data.delete(key);
                req.result = type === 'get' ? data.get(key) : key;
                req.onsuccess?.();
                state.after?.(connection, mode, type);
                tx.oncomplete?.();
              });
              return req;
            };
            tx.objectStore = () => ({ put: (v, k) => operation('put', k, v), get: k => operation('get', k), delete: k => operation('delete', k) });
            tx.abort = () => { tx.error = fault('AbortError'); };
            return tx;
          },
        };
        connections.push(connection);
        request.result = connection;
        request.onsuccess?.();
      });
      return request;
    },
  };
  const localStorage = {
    getItem: k => memory.get(k) ?? null,
    setItem(k, v) {
      if ((state.failIndex && k === 'cm1.index') || (state.failLocal && k !== 'cm1.index')) throw fault('QuotaExceededError');
      memory.set(k, String(v));
    },
    removeItem: k => memory.delete(k),
  };
  const context = { CM: {}, console, indexedDB, localStorage, clearTimeout, atob, btoa,
    setTimeout: (work, ms) => setTimeout(work, state.fastTimeouts && ms >= 5000 ? 10 : ms) };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(config, context, { filename: 'config.js' });
  vm.runInContext(util, context, { filename: 'util.js' });
  const C = context.CM;
  C.MAPS = { test: { mapVersion: 1, cfg: { W: 1, H: 1 }, data: {} } };
  vm.runInContext(source, context, { filename: 'save.js' });
  const game = {
    id: 'storage-test', name: '隔离测试', mode: 'free', mapId: 'test', createdAt: 1,
    clock: { y: 2000, m: 1, d: 1 }, compiled: { stations: [] }, econ: { isFree: () => true },
    serialize() {
      return {
        meta: { gameId: this.id, name: this.name, mode: this.mode, map: 'test', mapVersion: 1, createdAt: 1 },
        clock: { ...this.clock }, rulesRevision: C.CFG.RULES_REVISION, traffic: { v: C.CFG.TRAFFIC_MODEL },
        city: Object.fromEntries(Object.entries({ pop: 'f32', jobs: 'f32', bh: 'f32', taken: 'f32', lu: 'u8', street: 'u8', urbanYear: 'u16' }).map(([k, type]) => [k, C.U.packTyped([0], type)])),
        net: { stations: {} }, econ: { mode: 'free', funds: 0, cur: { y: this.clock.y, m: this.clock.m } }, tasks: {},
      };
    },
  };
  return { C, S: C.Save, game, data, memory, connections, state };
}

async function save(h, kind = 'manual', opts) {
  const result = await h.S.save(h.game, kind, opts);
  assert.equal(result.ok, true, result.error);
  return result;
}
async function checkLoad(h, slotId) {
  assert.equal(JSON.stringify(await h.S.load(slotId)), JSON.stringify(h.game.serialize()));
}

// Closing a cached connection without an event reproduces the player's exact
// InvalidStateError. Reopen before overwriting, then verify the committed body.
{
  const h = setup(), first = await save(h);
  const oldKey = h.S.slotInfo(first.slotId).key;
  h.connections[0].close(); h.game.clock.m = 2;
  const second = await save(h, 'manual', { slotId: first.slotId });
  assert.equal(second.slotId, first.slotId);
  assert.equal(h.state.opens, 2);
  await checkLoad(h, second.slotId);
  assert.equal(h.S.list()[0].slots.length, 1);
  // Cleanup is asynchronous, but the replacement must always remain readable.
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.data.has(oldKey), false);
}

// Abnormal close and versionchange invalidate only their own connection.
// Concurrent consumers share one reopen; a late old close cannot clear it.
for (const event of ['onclose', 'onversionchange']) {
  const h = setup(); await h.S.init();
  const old = h.connections[0]; old.close(); old[event]?.();
  await Promise.all([h.S.init(), h.S.init(), h.S.init()]);
  assert.equal(h.state.opens, 2, event);
  old[event]?.();
  const result = await save(h); await checkLoad(h, result.slotId);
  assert.equal(h.state.opens, 2, 'late event must not discard the new connection');
}

// A forced close can abort an in-flight write before its close event arrives.
{
  const h = setup(); await h.S.init();
  const old = h.connections[0], transaction = old.transaction.bind(old);
  old.transaction = (store, mode) => { const tx = transaction(store, mode); old.close(); tx.abort(); return tx; };
  const result = await save(h); await checkLoad(h, result.slotId);
  assert.equal(h.state.opens, 2);
}

// Also reconnect when the connection closes between the write and read-back.
{
  const h = setup();
  h.state.after = (connection, mode) => { if (mode === 'readwrite') { h.state.after = null; connection.close(); } };
  const result = await save(h); await checkLoad(h, result.slotId);
  assert.equal(h.state.opens, 2);
  assert.equal(h.S.slotInfo(result.slotId).store, 'idb');
}

// Reopen failure uses the existing localStorage fallback. A later request can
// recover IndexedDB; the earlier fallback and old IDB saves remain readable.
{
  const h = setup(), original = await save(h);
  h.connections[0].close(); h.state.failOpen = 1; h.game.clock.m = 2;
  const fallback = await save(h);
  assert.equal(h.S.slotInfo(fallback.slotId).store, 'ls');
  h.game.clock.m = 3;
  const recovered = await save(h);
  assert.equal(h.S.slotInfo(recovered.slotId).store, 'idb');
  await checkLoad(h, recovered.slotId);
  assert.equal((await h.S.load(original.slotId)).clock.m, 1);
  assert.equal((await h.S.load(fallback.slotId)).clock.m, 2);
}
{
  const h = setup(); h.state.failOpen = 1; await h.S.init();
  const result = await save(h); await checkLoad(h, result.slotId);
  assert.equal(h.S.slotInfo(result.slotId).store, 'idb', 'an initial open error must not disable IDB for the session');
}

// Repeated closing is bounded at two attempts, with no index duplication.
{
  const h = setup(); h.state.before = connection => connection.close();
  const result = await save(h); await checkLoad(h, result.slotId);
  assert.equal(h.state.opens, 2);
  assert.equal(h.S.slotInfo(result.slotId).store, 'ls');
  assert.equal(h.S.list()[0].slots.length, 1);
}

// Real quota errors must not be mistaken for a disconnected database. Neither
// a failed IDB write nor a failed index commit may replace the previous slot.
for (const indexFailure of [false, true]) {
  const h = setup(), first = await save(h), original = JSON.stringify(h.S.slotInfo(first.slotId));
  h.game.clock.m = 2;
  if (indexFailure) h.state.failIndex = true;
  else h.state.failTransaction = 'QuotaExceededError';
  const result = await h.S.save(h.game, 'manual', { slotId: first.slotId });
  assert.equal(result.ok, false);
  assert.match(result.error, /空间不足/);
  assert.equal(JSON.stringify(h.S.slotInfo(first.slotId)), original);
  assert.equal(h.state.opens, 1, 'quota errors must not trigger a reconnect');
  h.state.before = null; h.state.failIndex = false;
  assert.equal((await h.S.load(first.slotId)).clock.m, 1);
}

// A quota error can discard the optional solver snapshot, never the game itself.
{
  const h = setup(), base = h.game.serialize();
  h.game.serialize = () => ({ ...base, trafficWarm: { v: 1, per: {} } });
  h.state.failTransaction = 'QuotaExceededError';
  const slot = await save(h);
  assert.equal(JSON.stringify(await h.S.load(slot.slotId)), JSON.stringify(base));
  assert.equal(h.state.opens, 1);
}

// A temporary read/open error must not claim that an indexed save disappeared.
{
  const h = setup(), first = await save(h), original = h.memory.get('cm1.index');
  const before = new Map(h.data);
  h.connections[0].close(); h.connections[0].onclose(); h.state.failOpen = 2;
  await assert.rejects(h.S.load(first.slotId), /IndexedDB 不可用/);
  assert.equal(h.memory.get('cm1.index'), original); assert.deepEqual(h.data, before);
  h.state.failOpen = 1;
  await checkLoad(h, first.slotId);
  assert.equal(h.state.opens, 5, 'A temporary open failure is retried within the same read');
}

// Queued autosaves still rotate between exactly two slots after reconnecting.
{
  const h = setup(); await h.S.init(); h.connections[0].close();
  const snapshots = [];
  for (let month = 1; month <= 4; month++) { h.game.clock.m = month; snapshots.push(h.S.save(h.game, 'auto')); }
  for (const result of await Promise.all(snapshots)) assert.equal(result.ok, true, result.error);
  const slots = h.S.list()[0].slots;
  assert.equal(slots.length, 2); assert.equal(h.state.opens, 2);
  assert.deepEqual((await Promise.all(slots.map(async slot => (await h.S.load(slot.slotId)).clock.m))).sort(), [3, 4]);
}

// Both backends unavailable: report failure, preserve old data/index, and let
// export-current-progress work without needing a database connection.
{
  const h = setup(), first = await save(h), original = h.memory.get('cm1.index');
  h.connections[0].close(); h.state.failOpen = 1; h.state.failLocal = true;
  h.game.clock.m = 2;
  const result = await h.S.save(h.game, 'manual', { slotId: first.slotId });
  assert.equal(result.ok, false); assert.equal(h.memory.get('cm1.index'), original);
  let exported; h.S.download = text => { exported = JSON.parse(text); };
  h.S.exportGame(h.game);
  assert.equal(JSON.parse(exported.body).clock.m, 2);
  assert.equal((await h.S.load(first.slotId)).clock.m, 1);
}

// Read and export existing IDB saves after closure without altering their bytes.
{
  const h = setup(), first = await save(h), key = h.S.slotInfo(first.slotId).key;
  const bytes = h.data.get(key); h.connections[0].close();
  await checkLoad(h, first.slotId);
  h.connections.at(-1).close();
  let exported; h.S.download = text => { exported = text; };
  await h.S.exportSlot(first.slotId);
  assert.equal(exported, bytes); assert.equal(h.data.get(key), bytes);
}

// A store that never fires an event must release the UI and subsequent operations.
{
  const h = setup();
  h.state.fastTimeouts = true;
  h.state.hangOpen = 1;
  const fallback = await save(h);
  assert.equal(h.S.slotInfo(fallback.slotId).store, 'ls');
  h.state.hangTransaction = 1;
  const recovered = await save(h);
  assert.equal(h.S.slotInfo(recovered.slotId).store, 'idb');
  assert.equal(h.state.opens, 3);
  await checkLoad(h, fallback.slotId);
  await checkLoad(h, recovered.slotId);
  h.state.hangTransaction = 2;
  await assert.rejects(h.S.load(recovered.slotId), /IndexedDB 不可用/);
  await checkLoad(h, recovered.slotId);
}

// Another tab can replace a slot after the index read and before the data read.
{
  const h = setup(), first = await save(h);
  const prior = h.S.slotInfo(first.slotId), key = prior.key + '.other-tab';
  h.game.clock.m = 2;
  h.state.before = (_db, mode) => {
    if (mode !== 'readonly') return;
    h.state.before = null;
    h.data.set(key, JSON.stringify(h.S.envelope(h.game)));
    const updated = JSON.parse(h.memory.get('cm1.index'));
    updated.slots[first.slotId].key = key;
    h.memory.set('cm1.index', JSON.stringify(updated));
    h.data.delete(prior.key);
  };
  await checkLoad(h, first.slotId);
}

// A writer must also keep a replacement that another tab has already committed.
{
  const h = setup(), first = await save(h), prior = h.S.slotInfo(first.slotId), key = prior.key + '.other-tab';
  h.game.clock.m = 2;
  const otherTab = JSON.stringify(h.S.envelope(h.game));
  h.game.clock.m = 3;
  h.state.after = (_db, _mode, operation) => {
    if (operation !== 'put') return;
    h.state.after = null;
    h.data.set(key, otherTab);
    const updated = JSON.parse(h.memory.get('cm1.index'));
    updated.slots[first.slotId].key = key;
    h.memory.set('cm1.index', JSON.stringify(updated));
    h.data.delete(prior.key);
  };
  const attempt = await h.S.save(h.game, 'manual', { slotId: first.slotId });
  assert.equal(attempt.ok, false);
  assert.equal(h.S.slotInfo(first.slotId).key, key);
  assert.equal((await h.S.load(first.slotId)).clock.m, 2);
}

// An invalid date cannot displace a readable save or become a new import.
{
  const h = setup(), first = await save(h);
  const good = h.S.envelope(h.game);
  h.game.clock.m = 2;
  h.game.clock.d = 31;
  const result = await h.S.save(h.game, 'manual', { slotId: first.slotId });
  assert.equal(result.ok, false);
  assert.match(result.error, /存档日期无效/);
  const body = JSON.stringify(h.game.serialize());
  await assert.rejects(h.S.importText(JSON.stringify({ ...good, body, checksum: h.C.U.fnv(body) })), /存档日期无效/);
  h.game.clock.d = 1;
  h.C.MAPS.test.cfg.W = 2;
  const wrongMap = await h.S.save(h.game, 'manual', { slotId: first.slotId });
  assert.equal(wrongMap.ok, false);
  assert.match(wrongMap.error, /尺寸不符/);
  h.C.MAPS.test.cfg.W = 1;
  assert.equal((await h.S.load(first.slotId)).clock.d, 1);
  assert.equal(h.S.list()[0].slots.length, 1);
}

// An imported payload is only listed after a byte-for-byte read-back.
{
  const h = setup(), first = await save(h);
  const index = h.memory.get('cm1.index'), bytes = new Map(h.data);
  const raw = JSON.stringify(h.S.envelope(h.game));
  h.state.after = (_db, _mode, operation) => {
    if (operation !== 'put') return;
    h.state.after = null;
    const key = [...h.data.keys()].find(k => !bytes.has(k));
    h.data.set(key, '{truncated');
  };
  await assert.rejects(h.S.importText(raw), /写入后校验失败/);
  assert.equal(h.memory.get('cm1.index'), index);
  await checkLoad(h, first.slotId);
  assert.deepEqual(h.data, bytes);
  const imported = await h.S.importText(raw);
  assert.equal((await h.S.load(imported.slotId)).clock.y, h.game.clock.y);
}

// Cache hash or database failure must leave the primary save readable.
{
  const h = setup();
  h.state.fastTimeouts = true;
  let discarded = false, savedBody;
  const algorithms = {
    capture: () => ({}),
    keyFor: body => { savedBody = body; return new Promise(() => {}); },
    put: () => assert.fail('A cache write must have a hash'),
    discard: () => { discarded = true; },
  };
  h.C.TrafficCache = algorithms;
  const committed = await save(h);
  await checkLoad(h, committed.slotId);
  assert.ok(discarded);
  const original = JSON.parse(h.data.get(h.S.slotInfo(committed.slotId).key));
  assert.equal(savedBody, original.body);
  algorithms.keyFor = body => { assert.equal(body, original.body); return Promise.resolve('valid-key'); };
  algorithms.get = () => { throw Error('Optional secondary database interrupted'); };
  h.S.rename(h.game.id, '改名后的进度');
  const loaded = await h.S.load(committed.slotId);
  assert.equal(loaded.meta.name, '改名后的进度');
  assert.equal(loaded.clock.y, 2000);
  algorithms.capture = () => { throw Error('Optional work unavailable'); };
  await save(h);
}

// Load/backup can migrate a renamed old map; both regular exports and
// rescue exports preserve its original map revision for future migration.
{
  const h = setup(), first = await save(h);
  const original = h.data.get(h.S.slotInfo(first.slotId).key);
  h.C.MAPS.test.mapVersion = 2;
  let migrations = 0;
  h.C.MAPS.test.migrate = payload => { migrations++; payload.mapUpgrade = { from: 1, to: 2 }; };
  h.S.rename(h.game.id, '改名后的旧档');
  const upgraded = await h.S.load(first.slotId);
  assert.equal(migrations, 1);
  assert.equal(upgraded.meta.mapVersion, 2);
  assert.ok(upgraded.__backupSlot);
  assert.equal(h.data.get(h.S.slotInfo(upgraded.__backupSlot).key), original);
  let exported;
  h.S.download = text => { exported = text; };
  await h.S.exportSlot(first.slotId);
  const renamed = JSON.parse(JSON.parse(exported).body);
  assert.equal(renamed.meta.name, upgraded.meta.name);
  assert.equal(renamed.meta.mapVersion, 1);
  assert.equal(renamed.mapUpgrade, undefined);
  assert.equal(migrations, 1);
  await h.S.exportSlot(first.slotId, true);
  assert.equal(exported, original);
  h.state.failIndex = true;
  const backup = h.S.slotInfo(upgraded.__backupSlot);
  h.data.delete(backup.key);
  const loaded = await h.S.load(first.slotId);
  assert.ok(loaded.__backupFailed && !loaded.__backupSlot);
  assert.equal(h.data.get(h.S.slotInfo(first.slotId).key), original);
  assert.equal(loaded.meta.mapVersion, 2);
}

// A transient read failure recovers by reopening and reading the same key.
{
  const h = setup(), committed = await save(h);
  const opens = h.state.opens;
  h.state.failTransaction = 'UnknownError';
  await checkLoad(h, committed.slotId);
  assert.equal(h.state.opens, opens + 1);
}

// A local save with a missing date can recover from the matching committed index.
{
  const h = setup();
  h.game.clock = { y: 2004, m: 2, d: 29, minute: 720 };
  const committed = await save(h), slot = h.S.slotInfo(committed.slotId);
  const original = JSON.parse(h.data.get(slot.key)), body = JSON.parse(original.body);
  delete body.clock.y;
  const raw = JSON.stringify({ ...original, body: JSON.stringify(body), checksum: h.C.U.fnv(JSON.stringify(body)) });
  h.data.set(slot.key, raw);
  const loaded = await h.S.load(slot.slotId);
  assert.equal(loaded.clock.y, 2004);
  assert.equal(loaded.clock.d, 29);
  assert.equal(loaded.clock.minute, 720);
  assert.ok(loaded.__saveRepair.clock && loaded.__backupSlot);
  assert.equal(h.data.get(h.S.slotInfo(loaded.__backupSlot).key), raw);
  assert.equal(h.data.get(slot.key), raw);
  let exported;
  h.S.download = text => { exported = text; };
  await h.S.exportSlot(slot.slotId);
  assert.equal(h.S.parseEnvelope(exported).payload.clock.y, 2004);
  await h.S.exportSlot(slot.slotId, true);
  assert.equal(exported, raw);
  const index = JSON.parse(h.memory.get('cm1.index'));
  index.slots[slot.slotId].date[2] = 28;
  h.memory.set('cm1.index', JSON.stringify(index));
  await assert.rejects(h.S.load(slot.slotId), /存档日期无效/);
}

// Full city buffers and the dormant twin must be checked before an overwrite commits.
{
  const h = setup();
  h.C.MAPS.test.twin = { map: 'partner' };
  h.C.MAPS.partner = { ...h.C.MAPS.test, twin: { map: 'test' } };
  const serialize = h.game.serialize.bind(h.game);
  const peer = serialize();
  peer.meta.map = 'partner';
  h.game.serialize = () => ({ ...serialize(), twin: { map: 'partner', state: peer } });
  const committed = await save(h), slot = h.S.slotInfo(committed.slotId);
  const raw = h.data.get(slot.key);
  peer.city.urbanYear.b = 'AA==';
  const badGrid = await h.S.save(h.game, 'manual', { slotId: slot.slotId });
  assert.equal(badGrid.ok, false);
  assert.match(badGrid.error, /城市数据不完整或尺寸不符/);
  peer.city.urbanYear.b = 'AAA=';
  peer.rulesRevision++;
  const unsupported = await h.S.save(h.game, 'manual', { slotId: slot.slotId });
  assert.equal(unsupported.ok, false);
  assert.match(unsupported.error, /尚不支持/);
  assert.equal(h.S.slotInfo(slot.slotId).key, slot.key);
  assert.equal(h.data.get(slot.key), raw);
  assert.equal((await h.S.load(slot.slotId)).twin.state.meta.map, 'partner');
}

console.log('PASS save storage: reconnects, timeouts, verified writes, concurrent reads, isolated cache faults, and unmodified legacy backups');
