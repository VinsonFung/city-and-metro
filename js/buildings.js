'use strict';
// v4.2 街坊与建筑。主视图和后台位图使用同一套地块与材质规则，不改动城市的开发数据。
(function (CM) {
  const U = CM.U, LU = CM.LU;
  // 岸线按相邻的 4 格分桶。小河常小于模拟水网的一个像素，不能仅用格心判断。
  // 只保存坐标，既不引用旧城市，也不把大量折线逐栋遍历。
  const coasts = new WeakMap();
  function waterIndex(city) {
    const G = CM.Geo;
    const stored = coasts.get(city);
    if (stored && stored.version === city.terrainVer && stored.water === G.water) return stored;
    const buckets = new Map(), stride = Math.ceil(city.W / 4);
    const line = (p, width, closed) => {
      if (p.length < 4) return;
      const pad = width + 0.04;
      for (let k = closed ? 0 : 2, prev = closed ? p.length - 2 : 0; k < p.length; prev = k, k += 2) {
        const x = p[prev], y = p[prev + 1], u = p[k], v = p[k + 1];
        if (u === x && v === y) continue;
        const x0 = Math.max(0, Math.floor((Math.min(x, u) - pad) / 4));
        const x1 = Math.min(stride - 1, Math.floor((Math.max(x, u) + pad) / 4));
        const y0 = Math.max(0, Math.floor((Math.min(y, v) - pad) / 4));
        const y1 = Math.min(Math.ceil(city.H / 4) - 1, Math.floor((Math.max(y, v) + pad) / 4));
        for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
          const key = j * stride + i;
          let a = buckets.get(key);
          if (!a) buckets.set(key, a = []);
          a.push(x, y, u, v, width);
        }
      }
    };
    for (const f of G.view('water')) for (const r of f.rings) line(r.p, 0.006, true);
    for (const f of city.reclaimWater ? city.reclaimWater() : []) for (const r of f.rings) line(r.p, 0.006, true);
    for (const l of G.waterLines || []) line(l.p, Math.max(0.025, l.w * 0.5), false);
    const index = { buckets, stride, water: G.water, version: city.terrainVer };
    coasts.set(city, index);
    return index;
  }
  function shore(city, i, j, segs) {
    if (city.bgeo && city.bgeo.streets !== CM.Geo.streets) return;
    const index = waterIndex(city);
    const a = index.buckets.get((j >> 2) * index.stride + (i >> 2));
    if (!a) return;
    for (let k = 0; k < a.length; k += 5) {
      const ax = a[k], ay = a[k + 1], bx = a[k + 2], by = a[k + 3], hw = a[k + 4], pad = hw + 0.04;
      if (Math.max(ax, bx) < i - pad || Math.min(ax, bx) > i + 1 + pad ||
          Math.max(ay, by) < j - pad || Math.min(ay, by) > j + 1 + pad) continue;
      const L = Math.hypot(bx - ax, by - ay);
      segs.push({ ax, ay, bx, by, ux: (bx - ax) / L, uy: (by - ay) / L, L, hw, st: 0, water: true });
    }
  }

  // 同绘制使用的水面多边形做精确判断。按纵向窄条索引跨越射线的边，保留河心岛。
  // 只查栅格会漏掉小湖和狭窄港汊，只有边缘测试又会漏掉整栋落在水中的小楼。
  const shoreRays=new WeakMap();
  function inWater(x,y) {
    const geo=CM.Geo,source=geo.view('water');
    let grid=shoreRays.get(source);
    if (!grid) {
      grid=new Map();
      for (const f of source) for (const r of f.rings) {
        const p=r.p;
        let lo=Infinity,hi=-Infinity;
        for(let k=0;k<p.length;k+=2){lo=Math.min(lo,p[k]);hi=Math.max(hi,p[k]);}
        const rows=new Map();
        for(let k=0,j=p.length-2;k<p.length;j=k,k+=2) {
          const x0=p[j],y0=p[j+1],x1=p[k],y1=p[k+1];
          if (y0===y1) continue;
          for(let row=Math.floor(Math.min(y0,y1));row<=Math.floor(Math.max(y0,y1));row++) {
            let a=rows.get(row);
            if(!a)rows.set(row,a=[]);
            a.push(x0,y0,x1,y1);
          }
        }
        for (const [row,a] of rows) {
          if(!grid.has(row))grid.set(row,[]);
          grid.get(row).push({lo,hi,a,sign:r.outer?1:-1});
        }
      }
      shoreRays.set(source,grid);
    }
    let count=0;
    const row=grid.get(Math.floor(y));
    if (row) for(const {lo,hi,a,sign} of row) {
      if (x<lo || x>hi) continue;
      let inside=false;
      for(let k=0;k<a.length;k+=4){
        if ((a[k+1]>y)!==(a[k+3]>y) && x<a[k]+(y-a[k+1])*(a[k+2]-a[k])/(a[k+3]-a[k+1])) inside=!inside;
      }
      if (inside) count+=sign;
    }
    return count>0;
  }

  // 在街道局部坐标系里按排切分街坊。用本排的实际深度裁道路、岸线和铁路，
  // 剩下的连续临街宽度再等分为地块。最终占地仍用旋转矩形和原始线段精确复核。
  function rows(segments, cx, cy, ca, sa) {
    const cuts = [];
    for (const s of segments) {
      const x = s.ax - cx, y = s.ay - cy, u = s.bx - cx, v = s.by - cy;
      const a = x * ca + y * sa, b = y * ca - x * sa, c = u * ca + v * sa, d = v * ca - u * sa;
      const pad = s.hw + (s.st ? 0 : 0.012);
      if (b < d) cuts.push([a, b, c, d, pad]);
      else cuts.push([c, d, a, b, pad]);
    }
    return function (v, halfDepth, setback) {
      let lo = -0.71, hi = 0.71;
      // 保证整排两端落在所属格，边缘地块由中心所在格唯一持有。
      for (const [dir, shift] of [[ca, -sa], [sa, ca]]) {
        const space = 0.496 - Math.abs(shift) * halfDepth;
        if (Math.abs(dir) < 1e-7) { if (Math.abs(shift * v) > space) return []; continue; }
        const mid = -shift * v / dir, range = space / Math.abs(dir);
        lo = Math.max(lo, mid - range);
        hi = Math.min(hi, mid + range);
      }
      if (lo >= hi) return [];
      const blocked = [];
      for (const [x0, y0, x1, y1, hw] of cuts) {
        const pad = hw + setback, bottom = v - halfDepth - pad, top = v + halfDepth + pad;
        if (y1 < bottom || y0 > top) continue;
        const dx = x1 - x0, dy = y1 - y0;
        const a = y0 < bottom ? x0 + dx * ((bottom - y0) / dy) : x0;
        const b = y1 > top ? x1 - dx * ((y1 - top) / dy) : x1;
        blocked.push([Math.min(a, b) - pad, Math.max(a, b) + pad]);
      }
      blocked.sort((a, b) => a[0] - b[0]);
      const free = [];
      for (const [a, b] of blocked) {
        if (a > lo) free.push([lo, Math.min(hi, a)]);
        lo = Math.max(lo, b);
        if (lo >= hi) break;
      }
      if (lo < hi) free.push([lo, hi]);
      return free;
    };
  }

  // 格号 + 格内中心（各 12 位）+ 层别。相同位置的裙楼、塔楼各自持有稳定编号。
  function id(c, b, tier) {
    const x = Math.round((b[0] + b[2]) * 2048), y = Math.round((b[1] + b[3]) * 2048);
    return ((c * 4096 + y) * 4096 + x) * 2 + tier;
  }

  function treeClear(city,segs,x,y,r) {
    let shore=false;
    for(const s of segs){
      const t=U.clamp((x-s.ax)*s.ux+(y-s.ay)*s.uy,0,s.L);
      if((x-s.ax-t*s.ux)**2+(y-s.ay-t*s.uy)**2<(r+s.hw)**2)return false;
      if(s.water)shore=true;
    }
    return !city.waterAt(x,y) && !(shore && inWater(x,y));
  }
  CM.Buildings = { treeClear, shore, inWater, rows, id };
})(window.CM);
