'use strict';
// Browser map revisions and clipping retained across the shared airport expansion.
(function (CM) {
  for (const id of ['hk', 'tk']) {
    const m = CM.MAPS[id]; m.data.terrainRevision = 2;
    for (const r of m.data.reclaim || []) r.poly = CM.U.clipMapPolygon(r.poly, m.cfg.W, m.cfg.H);
    m.data.reclaim = (m.data.reclaim || []).filter(r => r.poly.length >= 3);
  }
  for (const id of ['hz', 'wh']) CM.MAPS[id].data.displayRevision = 2;
  for (const t of CM.MAPS.hz.data.histTasks || []) if (/亚运/.test(t.title)) t.deadline = [2023, 8];
  Object.assign(CM.DATA, CM.MAPS[CM.mapId || 'gz'].data);
})(window.CM);
