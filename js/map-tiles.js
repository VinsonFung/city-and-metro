'use strict';
// 静态要素按原文件中的序号引用。动态道路、填海与经营状态仍以城市实例为准。
(function (CM) {
  const loaded = new WeakMap(), jobs = new WeakMap();
  const Tiles = CM.MapTiles = {
    sources: CM.TILE_SOURCES || {},
    version: 2,
    sizes: { streets: 4, rail: 4, water: 16, waterLines: 16, parks: 16, reserves: 16, woods: 16 },
    get: G => loaded.get(G),
    forget: G => { loaded.delete(G); jobs.get(G)?.controller.abort(); jobs.delete(G); }
  };
  Tiles.signature = function (m) {
    const p = m.geo.proj;
    return [Tiles.version, m.id, m.mapVersion, m.fp, m.cfg.W, m.cfg.H, CM.CFG.CELL_M, p.lon0, p.lat0, p.kx, p.ky].join('|');
  };

  // 文件以 SHA-256 结尾。校验通过后才分配索引，跨块的要素只重复存储编号。
  Tiles.decode = async function (m, buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 36) throw Error('缺少分块头');
    const body = bytes.subarray(0, bytes.length - 32);
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
    if (sha.some((v, i) => v !== bytes[body.length + i])) throw Error('分块校验失败');
    let at = 4 + new DataView(buffer).getUint32(0, true);
    if (at > body.length) throw Error('分块长度异常');
    const meta = JSON.parse(new TextDecoder().decode(body.subarray(4, at)));
    const source = Tiles.sources[m.id];
    if (!source || source.geo !== meta.geo || meta.signature !== Tiles.signature(m)) throw Error('分块版本、数据源或投影不匹配');
    const read = function () {
      let n = 0;
      for (let shift = 0; shift <= 28 && at < body.length; shift += 7) {
        const b = body[at++];
        n += (b & 127) * Math.pow(2, shift);
        if (b < 128) return n;
      }
      throw Error('分块数据不完整');
    };
    const lists = function (tile, count, total, rows) {
      if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(total) || total < 0 || total > body.length - at) throw Error('分块总数异常');
      const ids = count <= 65536 ? new Uint16Array(total) : new Uint32Array(total);
      const offsets = new Uint32Array(rows + 1);
      let end = 0;
      for (let i = 0; i < rows; i++) {
        const n = read();
        if (end + n > total) throw Error('分块越界');
        let id = -1;
        for (let j = 0; j < n; j++) {
          id += read() + 1;
          if (id >= count) throw Error('要素编号越界');
          ids[end++] = id;
        }
        offsets[i + 1] = end;
      }
      if (end !== total) throw Error('分块计数不符');
      return { tile, TW: Math.ceil(m.cfg.W / tile), TH: Math.ceil(m.cfg.H / tile), ids, offsets };
    };
    const grids = {};
    for (const [key, size] of Object.entries(Tiles.sizes)) {
      const rows = Math.ceil(m.cfg.W / size) * Math.ceil(m.cfg.H / size);
      grids[key] = lists(size, meta.counts[key], meta.totals[key], rows);
    }
    const roads = lists(1, meta.counts.roads, meta.totals.roads, 3);
    const preview = {};
    for (let i = 0; i < 3; i++) preview[i + 2] = roads.ids.subarray(roads.offsets[i], roads.offsets[i + 1]);
    if (at !== body.length) throw Error('分块尾部异常');
    return { grids, preview, counts: meta.counts };
  };

  // 仅在对应城市被请求时读入。超时、旧包或浏览器禁用本地 fetch 都走原有路径。
  Tiles.load = function (m) {
    const source = m && Tiles.sources[m.id];
    if (!source || !m.geo || loaded.has(m.geo) || !globalThis.crypto?.subtle || typeof fetch !== 'function' || typeof AbortController !== 'function' || !/^https?:$/.test(globalThis.location?.protocol)) return Promise.resolve();
    const G = m.geo;
    if (jobs.has(G)) return jobs.get(G).promise;
    const job = { controller: new AbortController() };
    jobs.set(G, job);
    job.promise = (async function () {
      const ctl = job.controller;
      const timer = setTimeout(() => ctl.abort(), 2500);
      try {
        const r = await fetch(source.file + '?v=' + source.geo.slice(0, 12), { signal: ctl.signal });
        if (!r.ok) throw Error(String(r.status));
        if (jobs.get(G) !== job) return;
        const bytes = await r.arrayBuffer();
        if (jobs.get(G) !== job) return;
        const index = await Tiles.decode(m, bytes);
        if (jobs.get(G) === job) {
          if (G.roads && G.roads.length !== index.counts.roads) return;
          loaded.set(G, index);
          if (CM.GEO === G && G.water && CM.Geo?.ready) CM.Geo.init();
        }
      } catch (err) {
        if (jobs.get(G) === job) console.warn('使用原始地图数据', m.id, err);
      } finally {
        clearTimeout(timer);
        if (jobs.get(G) === job) jobs.delete(G);
      }
    })();
    return job.promise;
  };
})(window.CM);
