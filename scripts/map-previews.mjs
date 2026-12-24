// Run CM_GENERATE_PREVIEWS=1 node scripts/test-v27-browser.mjs after changing geography.
// Only the offline build needs the complete road, rail, water and park geometry.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function generatePreviews(evaluate, root) {
  const dir = join(root, 'img', 'previews');
  await mkdir(dir, { recursive: true });
  const ids = process.env.CM_PREVIEW_MAPS?.split(',') || await evaluate('CM.MAP_ORDER');
  for (const id of ids) {
    if (!/^[a-z]+$/.test(id)) throw Error('Invalid city ID');
    await evaluate('CM.holdGeo(' + JSON.stringify(id) + ').then(() => true)');
    try {
      for (const theme of ['light', 'dark']) {
        const data = await evaluate('(' + drawPreview + ')(' + JSON.stringify(id) + ',' + JSON.stringify(theme) + ')');
        if (!data.startsWith('data:image/webp;base64,')) throw Error('WebP encoder unavailable');
        await writeFile(join(dir, id + '-' + theme + '.webp'), Buffer.from(data.split(',')[1], 'base64'));
      }
    } finally {
      await evaluate('CM.unholdGeo(' + JSON.stringify(id) + ')');
    }
  }
  console.log('Generated light and dark previews for', ids.length, 'maps');
}

function drawPreview(id, theme) {
  const m = CM.MAPS[id];
  const G = m.geo, dec = CM.Geo.dec, Wc = m.cfg.W, Hc = m.cfg.H;
  const S = Math.min(640 / Wc, 400 / Hc), cv = document.createElement('canvas');
  cv.width = Math.round(Wc * S); cv.height = Math.round(Hc * S);
  const c = cv.getContext('2d', { willReadFrequently: true }), dark = theme === 'dark';
  c.fillStyle = dark ? '#1b2533' : '#eef3f0'; c.fillRect(0, 0, cv.width, cv.height);
  c.setTransform(S, 0, 0, S, 0, 0);
  const poly = function (rows, col) {
    c.fillStyle = col; c.beginPath();
    for (const row of rows) { for (let k = 1; k < row.length; k++) { if (typeof row[k] !== 'string') continue; const p = CM.Geo.orient(dec(row[k], 1), row[k][0] === 'o'); c.moveTo(p[0], p[1]); for (let q = 2; q < p.length; q += 2) c.lineTo(p[q], p[q + 1]); } }
    c.fill('nonzero');   // 环方向已统一（geo.js orient），重叠的水面、林地叠加而不抵消
  };
  const line = function (p) { c.beginPath(); c.moveTo(p[0], p[1]); for (let q = 2; q < p.length; q += 2) c.lineTo(p[q], p[q + 1]); c.stroke(); };
  poly(G.woods || [], dark ? '#22362f' : '#dbe9dc');
  poly(G.reserves || [], dark ? '#2a4238' : '#c9dfcc');
  poly(G.parks || [], dark ? '#264034' : '#cfe6cf');
  poly((G.water || []).filter(function (r) { return typeof r[1] !== 'number'; }), dark ? '#2b4f78' : '#a9cdeb');
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const r of G.water || []) if (typeof r[1] === 'number') { c.strokeStyle = dark ? '#2b4f78' : '#a9cdeb'; c.lineWidth = Math.max(r[1], 0.25); line(dec(r[2])); }
  for (const r of G.rail || []) { if (r[1] & 2) continue; c.strokeStyle = dark ? '#5b6676' : '#9aa3ae'; c.lineWidth = 0.18; line(dec(r[2])); }
  const roads = G.roads || [];
  for (const cls of [3, 4]) for (const r of roads) {
    if (r[1] !== cls || (r[2] & 6)) continue;
    c.strokeStyle = dark ? (cls === 4 ? '#b8964a' : cls === 3 ? '#6f7b8c' : '#4f5a68') : (cls === 4 ? '#f0b54a' : cls === 3 ? '#c4ccd6' : '#d6dce3'); c.lineWidth = cls === 4 ? 0.45 : cls === 3 ? 0.3 : 0.2;
    line(dec(r[3]));
  }
  return cv.toDataURL('image/webp', 0.84);
}
