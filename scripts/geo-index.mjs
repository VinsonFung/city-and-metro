import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { tileMaps, prepareMapTiles } from './map-tiles.mjs';
import { createHash } from 'node:crypto';

export async function geoIndex(root, write = false) {
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  const entries = [...html.matchAll(/<script src="(js\/geo_([a-z]+)\.js)" type="application\/city-metro-geo">/g)];
  if (!entries.length) throw new Error('入口缺少按需加载的地图');
  const index = {};
  for (const [, file, id] of entries) {
    const CM = {};
    const bytes = await readFile(path.join(root, file));
    vm.runInNewContext(bytes.toString('utf8'), { window: { CM } }, { filename: file, timeout: 10000 });
    const G = CM.GEOS?.[id];
    if (!G?.proj || !G.water || !G.roads) throw new Error('地图数据不完整：' + file);
    const integrity = 'sha256-' + createHash('sha256').update(bytes).digest('base64');
    index[id] = { file, integrity, proj: G.proj, names: G.names || [], places: G.places || [], count: { water: G.water.length, roads: G.roads.length } };
  }
  // 只把小图的内容指纹放进入口索引。构建时校验两套预览，避免缺图时回退到下载城市。
  const previews = {};
  for (const id of ['tutorial', ...Object.keys(index)]) {
    previews[id] = {};
    for (const theme of ['light', 'dark']) {
      const file = 'img/previews/' + id + '-' + theme + '.webp';
      const b = await readFile(path.join(root, file));
      if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') throw Error('无效的地图预览：' + file);
      previews[id][theme] = file + '?v=' + createHash('sha256').update(b).digest('hex').slice(0, 16);
    }
  }
  const tiles = {};
  for (const id of tileMaps) {
    const geo = createHash('sha256').update(await readFile(path.join(root, 'js', 'geo_' + id + '.js'))).digest('hex');
    tiles[id] = { file: 'js/blocks_' + id + '.bin', geo };
  }
  const output = "'use strict';\n// 由 scripts/geo-index.mjs 根据各城市地理数据生成。\n" +
    '(function (CM) {\n  const geos = CM.GEOS = CM.GEOS || {};\n  const index = {\n' +
    Object.entries(index).map(([id, geo]) => '    ' + id + ': ' + JSON.stringify(geo)).join(',\n') +
    '\n  };\n  CM.TILE_SOURCES = ' + JSON.stringify(tiles) + ';\n  CM.MAP_PREVIEWS = ' + JSON.stringify(previews) + ';\n  for (const id in index) if (!geos[id]) geos[id] = index[id];\n  CM.GEO = geos.gz;\n})(window.CM);\n';
  if (write) {
    const c = vm.createContext({ console, performance, btoa, atob, TextEncoder, TextDecoder });
    c.window = c;
    for (const [, file] of html.matchAll(/<script src="(js\/(?:util|config|geo|geo-index|map-tiles|data_\w+|traits|maps)\.js)">/g)) {
      vm.runInContext(file === 'js/geo-index.js' ? output : await readFile(path.join(root, file), 'utf8'), c, { filename: file });
    }
    await prepareMapTiles(c.CM, root, false);
  }
  const dest = path.join(root, 'js/geo-index.js');
  if (write) await writeFile(dest, output);
  else if (await readFile(dest, 'utf8') !== output) throw new Error('地图索引已过期，请重新构建');
}
