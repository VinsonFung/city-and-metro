// 离线编译。直接复用游戏的坐标解码、包围盒和分桶规则，避免两套投影出现偏差。
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import vm from 'node:vm';

// 试点名单仅决定生成哪些资源。未列出的地图继续使用原始数据。
export const tileMaps = ['cq', 'gz'];

const sha = bytes => createHash('sha256').update(bytes).digest();

export async function prepareMapTiles(CM, web, check) {
  const Tiles = CM.MapTiles;
  for (const [id, { file }] of Object.entries(Tiles.sources)) {
    const map = CM.MAPS[id], { W, H } = map.cfg;
    const [geo, decoder] = await Promise.all(['geo_' + id, 'geo'].map(n => readFile(join(web, 'js', n + '.js'), 'utf8')));
    const box = { CM: { U: CM.U, CFG: map.cfg, DATA: map.data } };
    box.window = box;
    vm.createContext(box);
    for (const src of [geo, decoder]) vm.runInContext(src, box, { timeout: 10000 });
    box.CM.GEO = box.CM.GEOS[id];
    const G = box.CM.Geo.init();
    const meta = { signature: Tiles.signature(map), geo: sha(geo).toString('hex'), counts: {}, totals: {} };
    if (meta.geo !== Tiles.sources[id].geo) throw Error('地图分块源数据已改变 ' + id);
    const payload = [];
    const put = n => {
      if (!Number.isSafeInteger(n) || n < 0) throw Error('无效的地图要素序号');
      while (n >= 128) { payload.push((n & 127) | 128); n = Math.floor(n / 128); }
      payload.push(n);
    };
    function add(key, lists) {
      meta.counts[key] = G[key].length;
      let total = 0;
      for (const list of lists) {
        put(list.length); total += list.length;
        let prev = -1;
        for (const id of list) { put(id - prev - 1); prev = id; }
      }
      meta.totals[key] = total;
    }
    for (const [key, size] of Object.entries(Tiles.sizes)) {
      add(key, (key === 'streets' ? G.streetBk : G.buckets(G[key], size, W, H)).b);
    }
    const roads = [[], [], []];
    G.roads.forEach((road, i) => { if (!(road.flags & 6) && roads[road.cls - 2]) roads[road.cls - 2].push(i); });
    add('roads', roads);
    const head = Buffer.from(JSON.stringify(meta)), len = Buffer.alloc(4);
    len.writeUInt32LE(head.length);
    const body = Buffer.concat([len, head, Buffer.from(payload)]);
    const data = Buffer.concat([body, sha(body)]);
    const path = join(web, file);
    if (check) {
      if (!(await readFile(path)).equals(data)) throw Error('地图分块与源数据不一致 ' + id);
    } else await writeFile(path, data);
  }
}
