// node scripts/test-build-areas.mjs [mapId ...]
// 使用真实城市、模拟器和内存存储，逐期验证建设范围、任务与地铁圈。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const env = vm.createContext({
  console, MessageChannel, performance, crypto: globalThis.crypto, atob, btoa, TextEncoder, TextDecoder,
  setTimeout, clearTimeout, setInterval: () => 0, navigator: { hardwareConcurrency: 3, deviceMemory: 4 },
  matchMedia: () => ({matches: false}), localStorage: {getItem: () => null, setItem() {}, removeItem() {}}
});
env.window = env;
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const load = file => vm.runInContext(read(file), env, { filename: file });
for (const [,file,attrs] of read('index.html').matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"([^>]*)>/g)) {
  if (attrs.includes('application/city-metro-geo')) continue;
  load(file);
  if (file === 'js/save.js') break;
}
const C = env.CM, T = C.Tasks;
C.UI = function () {};
for (const f of ['settings','corp','fleet','takeover','folks','circle-talk','circle-life','circle','voices']) load('js/' + f + '.js');
const maps = Object.keys(C.MAPS).filter(id => C.MAPS[id].data.buildArea);
assert.ok(maps.length && !maps.some(id => ['hzpan', 'gzdelta', 'tutorial'].includes(id)));
const requested = process.argv.slice(2);
for (const id of requested.length ? requested : maps) {
  assert.ok(maps.includes(id), id);
  if (!C.geoReady(id)) {
    load('js/geo_' + id + '.js');
    Object.assign(C.MAPS[id].geo, C.GEOS[id]);
    C.GEOS[id] = C.MAPS[id].geo;
  }
  C.useMap(id);
  const g = C.Game.create({mode: 'challenge', seed: 20000101}), city = g.city, m = g.model;
  const area = city.buildArea, R = city.regions, ids = new Set(R.map(r => r.id)), start = C.CFG.START.y;
  const links = area.links || {}, islands = area.islands || {};
  for (const name of [area.core, ...Object.keys(links), ...Object.values(links).flat(), ...Object.keys(islands), ...Object.values(islands)]) {
    assert.ok(ids.has(name), id + ' unknown region ' + name);
  }
  const lk = city.lockState();
  assert.ok(lk.info[R.findIndex(r => r.id === area.core)].b > 0);
  let sites = 0;
  for (let z = 0; z < m.Z; z++) {
    const p = T.zoneSite(g,z);
    if (!p) continue;
    assert.ok(city.inBuildArea(p.x,p.y) && C.Metro.checkSite(city,p.x,p.y,'underground').ok);
    assert.equal(city.zoneOf(city.cellAt(p.x,p.y)),z);
    sites++;
  }
  assert.ok(sites > 0);
  const people = C.Folks.ensure(g).list;
  assert.ok(people.length);
  for (const c of people) for (const p of [c.home,c.dest]) assert.ok(city.inBuildArea(p.x,p.y), id + ' ' + p.name);
  const posts = C.Voices.generate(g);
  for (const post of posts) {
    if (post.at?.zone != null) assert.ok(T.zoneSite(g,post.at.zone));
  }
  const date = r => r.open == null ? Infinity : r.open + ((r.openMonth || 1) - 1) / 12;
  const dates = Array.from(new Set([start, ...R.map(date), ...(C.DATA.reclaim || []).map(r => r.year)]))
    .filter(y => Number.isFinite(y) && y >= start).sort((a,b) => a-b);
  let prev = null, land = null;
  const after = new Uint8Array(city.N);
  for (const year of dates) {
    city.applyReclaim(year);
    const mask = city.lockMaskFor(R.map(r => +(date(r) <= year)));
    if (!prev) assert.deepEqual(mask, lk.mask);
    for (let c = 0; c < city.N; c++) {
      if (city.landFrac[c] < 0.5) continue;
      const r = R[city.lockRegion(c)];
      if (prev && !prev[c] && mask[c] && land[c] >= 0.5) assert.fail(id + ' relocked ' + r.id + ' ' + year + ' cell ' + c);
      if (r.passOnly && !mask[c]) assert.fail(id + ' pass-only ' + r.id);
      if (r.empty && !r.hub && date(r) > year && !mask[c]) assert.fail(id + ' reserved ' + r.id);
      if (!mask[c]) after[c] = 1;
    }
    // 比较真实陆地四邻接，不让斜线水面掩盖图边碎片。
    const seen = new Uint8Array(city.N), W = city.W;
    const ordinary = c => {
      const r = R[city.lockRegion(c)];
      return mask[c] && r.open != null && !r.empty && !r.lockNote && !r.scenic && !r.passOnly;
    };
    for (let s = 0; s < city.N; s++) {
      if (seen[s] || !ordinary(s)) continue;
      const q = [s]; seen[s] = 1;
      let contact = false;
      for (const c of q) {
        const x = c % W;
        for (const n of [x ? c-1 : -1, x < W-1 ? c+1 : -1, c-W, c+W]) {
          if (n < 0 || n >= city.N || seen[n] || city.landFrac[n] < 0.5) continue;
          if (!mask[n]) contact = true;
          else if (ordinary(n)) { seen[n] = 1; q.push(n); }
        }
      }
      if (contact && q.length <= 64) assert.fail(id + ' fragment ' + year + ' at ' + s);
    }
    prev = mask; land = city.landFrac.slice();
  }
  for (let c = 0; c < city.N; c++) {
    const r = R[city.lockRegion(c)];
    if (!after[c] && city.landFrac[c] >= 0.5 && r.open != null && !r.lockNote && !r.passOnly) assert.fail(id + ' never available ' + r.id + ' ' + c);
  }
  if (C.DATA.cityLink?.frontier) {
    const CL = C.CityLink, F = CL.info().frontier, P = C.GEO.proj, net = C.Metro.clone(g.net);
    assert.equal(C.MAPS[CL.info().map].data.cityLink.map, id);
    const path = CL.boundary();
    assert.ok(path.length > 2 && path.every(p => city.cellAt(p.x, p.y) >= 0));
    const plan = (p, from) => CL.plan(g, net, from, [], p, 'underground', undefined, 0.5);
    if (start < F.from) assert.ok(plan(path[1]).error);
    city.unlockAll = true;
    const chosen = [];
    for (const q of path) {
      if (chosen.some(p => Math.hypot(p.x - q.x, p.y - q.y) < 30)) continue;
      const a = plan(q);
      if (!a?.site) continue;
      assert.ok(C.Metro.checkSite(city, a.site.x, a.site.y, 'underground').ok);
      const [lon,lat] = a.site.intercity;
      assert.ok(Math.abs(P.lon0 + q.x / P.kx - lon) < 1e-6 && Math.abs(P.lat0 - q.y / P.ky - lat) < 1e-6);
      const dir = F.outbound ? -1 : 1;
      const origin = { x: q.x + dir * 5, y: q.y }, across = { x: q.x - dir * 5, y: q.y };
      if (city.cellAt(across.x, across.y) < 0 || !C.Metro.checkSite(city, origin.x, origin.y, 'underground').ok) continue;
      const b = plan(across, origin);
      if (!b?.site) continue;
      const sid = C.Metro.addStation(net, b.site.x, b.site.y, b.site, city);
      const active = () => CL.nodes(city, C.Metro.compile(net, city), start);
      assert.equal(active().length, chosen.length, '孤站不能生成跨城出行');
      const source = C.Metro.addStation(net, origin.x, origin.y, {}, city);
      const segment = C.Metro.addSegment(net, C.Metro.newLine(net), source, sid, [], 'underground');
      assert.ok(!segment.error);
      chosen.push(q);
      assert.equal(active().length, chosen.length);
      if (chosen.length === 2) break;
    }
    assert.equal(chosen.length, 2, '不同位置应能分别接驳');
    m.setNetwork(C.Metro.compile(net,city));
    const stops = m.fn.list.filter(f => f.intercity);
    const budget = C.U.interp(F.cap, Math.max(start,F.from)) * F.factor;
    assert.ok(stops.every(f => f.daily > 0) && stops.reduce((sum,f) => sum + f.daily,0) <= budget + 1e-5);
    m.setNetwork(g.compiled);
    assert.ok(!m.fn.list.some(f => f.intercity), '拆除后不残留跨城需求');
    city.unlockAll = false;
  }
  console.log('PASS', id, dates.length, 'stages', sites, 'sites', people.length, 'residents', posts.length, 'posts');
}
// 模拟器的 MessageChannel 在 Node 下会保持事件循环。
process.exit(0);
