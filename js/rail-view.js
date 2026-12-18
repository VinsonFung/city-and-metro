'use strict';
// 轨道特写。只缓存画面需要的采样，换线网时连同旧的编译结果一起回收。
(function (CM) {
  const U = CM.U, M = CM.Metro, cell = CM.CFG.CELL_M;
  const paths = new WeakMap(), profiles = new WeakMap(), platforms = new WeakMap();
  const Rail = CM.RailView = {};
  const wrap = (d, total) => ((d % total) + total) % total;

  // 一个停站区间可能经过不停靠站、虚拟节点和反向使用的区段。
  function route(C, rt) {
    const cached = paths.get(rt);
    if (cached && cached.C === C) return cached;
    const pieces = [];
    let d = 0;
    for (let k = 0; k < rt.segRefs.length; k++) {
      for (const ref of rt.legSegs ? rt.legSegs[k] : [rt.segRefs[k]]) {
        const cs = C.segs.get(ref.id);
        if (!cs) continue;
        const end = d + cs.g.cum[cs.g.cum.length - 1];
        pieces.push({ cs, rev: !!ref.rev, start: d, end });
        d = end;
      }
    }
    const r = { C, pieces, total: rt.cum[rt.cum.length - 1], loop: rt.loop };
    paths.set(rt, r);
    return r;
  }
  function locate(r, d, dir) {
    const a = r.pieces;
    let lo = 0, hi = a.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a[m].end < d || (dir > 0 && a[m].end === d)) lo = m + 1;
      else hi = m;
    }
    return a[lo];
  }
  Rail.segment = (C, rt, d, dir) => locate(route(C, rt), d, dir)?.cs;

  // platPt 已把独立站台点计入线形。并排站台只再计同向站台间的横移。
  function lateral(C, st, lid) {
    const ix = C.sIndex.get(st.id), lines = C.stationLines[ix];
    if (st.v || !lines || lines.size < 2) return 0;
    let cache = platforms.get(C);
    if (!cache) platforms.set(C, cache = new Map());
    let set = cache.get(ix);
    if (!set) {
      set = CM.Renderer.platformsOf(C.net, st, Array.from(lines));
      cache.set(ix, set);
    }
    const p = set.find(q => q.lid === lid || q.mate === lid);
    if (!p) return 0;
    const po = st.po && st.po[lid];
    const side = p.off - (po ? -po[0] * Math.sin(p.a) + po[1] * Math.cos(p.a) : 0);
    return { dx: -Math.sin(p.a) * side, dz: Math.cos(p.a) * side };
  }
  Rail.ends = function (C, cs) {
    const s = cs.seg;
    return [lateral(C, C.net.stations[s.a], s.line), lateral(C, C.net.stations[s.b], s.line)];
  };
  // 轨面、列车、点选共用同一组截面。站台边界与展宽过渡额外取样，避免直线采样过疏导致折角。
  Rail.frames = function (C, cs, fm) {
    const tc = fm.tc || 2.4, key = fm.id + ':' + tc, cached = profiles.get(cs);
    if (cached && cached.key === key && cached.C === C) return cached.frames;
    const s = cs.seg, pts = cs.g.pts, cum = cs.g.cum, last = pts.length - 1, length = cum[last];
    const stA = C.net.stations[s.a], stB = C.net.stations[s.b], [a, b] = Rail.ends(C, cs);
    const sa = M.platSpread(stA, fm, s.line), sb = M.platSpread(stB, fm, s.line);
    const sharedA = M.isShared(stA, s.line), sharedB = M.isShared(stB, s.line);
    const la = stA.v ? 0 : M.platHalfOf(stA, fm), lb = stB.v ? 0 : M.platHalfOf(stB, fm);
    const shift = (cs.shift || 0) * 11 / cell, out = [];
    function add(d, x, z, h, tx, tz) {
      const len = Math.hypot(tx, tz) || 1;
      tx /= len; tz /= len;
      // 共用站台的两条线路在整个站台长度内走同一条直轴，出站才平滑接回各自的曲线。
      if (sharedA || sharedB) {
        const fromA = sharedA && (!sharedB || d <= length / 2);
        const st = fromA ? stA : stB, along = fromA ? d : d - length;
        const w = M.platRamp(along, fromA ? la : lb);
        if (w) {
          const dir = st.pd[s.line], ca = Math.cos(dir), sn = Math.sin(dir);
          const sign = tx * ca + tz * sn < 0 ? -1 : 1, center = M.platPt(st, s.line);
          x = U.lerp(x, center[0] + sign * ca * along, w);
          z = U.lerp(z, center[1] + sign * sn * along, w);
          tx = U.lerp(tx, sign * ca, w); tz = U.lerp(tz, sign * sn, w);
          const n = Math.hypot(tx, tz) || 1; tx /= n; tz /= n;
        }
      }
      const spread = Math.max(sa * M.platRamp(d, la), sb * M.platRamp(length - d, lb));
      let dx = -tz * shift, dz = tx * shift;
      if (a || b || shift) {
        const run = Math.max(0.0001, Math.min(1.6, (length - la - lb) * 0.5));
        const A = !stA.v ? U.smooth(U.clamp(1 - (d - la) / run, 0, 1)) : 0;
        const B = !stB.v ? U.smooth(U.clamp(1 - (length - d - lb) / run, 0, 1)) : 0;
        dx = dx * (1 - A - B) + (a && a.dx) * A + (b && b.dx) * B;
        dz = dz * (1 - A - B) + (a && a.dz) * A + (b && b.dz) * B;
      }
      out.push({ x: x + dx, z: z + dz, h, nx: -tz, nz: tx, tx, tz, al: d / (length || 1), d, spread });
    }
    for (let i = 0; i <= last; i++) {
      const p = pts[i], prev = pts[Math.max(i - 1, 0)], next = pts[Math.min(i + 1, last)];
      const h = cs.h[i], d = cum[i];
      if (i && ((sharedA && cum[i-1] < la + 0.2) || (sharedB && d > length - lb - 0.2) || (sa && cum[i-1] < la + 0.2 && d > la) || (sb && d > length - lb - 0.2 && cum[i-1] < length - lb))) {
        const n = Math.ceil((d - cum[i-1]) / 0.035);
        for (let j = 1; j < n; j++) {
          const k = j / n;
          add(U.lerp(cum[i-1], d, k), U.lerp(prev[0], p[0], k), U.lerp(prev[1], p[1], k), U.lerp(cs.h[i-1], h, k), p[0] - prev[0], p[1] - prev[1]);
        }
      }
      add(d, p[0], p[1], h, next[0] - prev[0], next[1] - prev[1]);
    }
    profiles.set(cs, { key, C, frames: out });
    return out;
  };
  Rail.sample = function (C, rt, d, dir, fm, out) {
    const seg = locate(route(C, rt), d, dir);
    if (!seg) return null;
    const F = Rail.frames(C, seg.cs, fm), t = seg.rev ? seg.end - d : d - seg.start;
    let i = 0, j = F.length - 1;
    while (j - i > 1) {
      const m = (i + j) >> 1;
      if (F[m].d <= t) i = m; else j = m;
    }
    const a = F[i], b = F[j], k = U.clamp((t - a.d) / Math.max(1e-9, b.d - a.d), 0, 1);
    const side = (seg.rev ? -dir : dir) / cell;
    const x = ((fm.tc || 2.4) + a.spread) * side, y = ((fm.tc || 2.4) + b.spread) * side;
    out.x = U.lerp(a.x + a.nx * x, b.x + b.nx * y, k);
    out.y = U.lerp(a.z + a.nz * x, b.z + b.nz * y, k);
    out.h = U.lerp(a.h, b.h, k);
    return out;
  };

  // 根据真实经过的路线预取。非环线折返前停在端点，环线跨越零里程继续取样。
  Rail.focus = function (A, tr, pos, R) {
    const rt = tr.g.rt, C = A.netRef.C, span = A.trainSpan(tr, pos, {});
    const d = (span.head + span.rear) * 0.5, dir = span.dir, path = route(C, rt);
    const at = v => path.loop && path.total ? wrap(v, path.total) : U.clamp(v, 0, path.total);
    const center = at(d), q = U.posAt(rt.pts, rt.cum, center, {});
    q.h = A.heightAt(rt, q);
    if (R.is3D() && CM.Settings.get('stationModels') !== false && R.cam.zoom > 70) {
      const p = Rail.sample(C, rt, center, dir, R.lineFormOf(rt.lineId, C.net) || CM.Agents.formOf(tr), {});
      const f = U.smooth(U.clamp((R.cam.zoom - 70) / 80, 0, 1));
      if (p) { q.x = U.lerp(q.x, p.x, f); q.y = U.lerp(q.y, p.y, f); }
    }
    const speed = A.trainSpeed(tr) * (A.rate || 0) * CM.CFG.time.visualPerSec / cell;
    const reach = Math.min(20, 3 + speed * 0.55, path.total), ahead = [];
    if (R.is3D()) for (let i = 0; i <= 6; i++) {
      const distance = at(d + dir * reach * i / 6);
      const p = U.posAt(rt.pts, rt.cum, distance, {});
      p.id = locate(path, distance, dir)?.cs.seg.id;
      ahead.push(p);
      if (!path.loop && (dir > 0 ? distance >= path.total : distance <= 0)) break;
    }
    q.ahead = ahead; q.speed = speed;
    return q;
  };
  // 使用列车前、中、后三处的屏幕坐标与逆深度。只对视线前方的遮挡面开窗，
  // 保留车下的轨道、远侧建筑和原有阴影，无需为跟车另绘一遍场景。
  Rail.Sight = class {
    constructor(T) {
      this.patched = new WeakSet();
      this.points = Array.from({ length: 3 }, () => ({ value: new T.Vector4(0, 0, 0, 0) }));
    }
    update(V, R) {
      const f = R.railFocus, t = R.follow, path = t && t.pickPath;
      const k = U.smooth(U.clamp((R.cam.zoom - 100) / 180, 0, 1));
      this.points[0].value.w = 0;
      if (!k || !f || !path || t.drawn !== R.frame || !f.depth || R.layerFade > .3) return;
      const scale = V.cv.width / R.w, half = (path.length / 2 - 1) / 2;
      for (let i = 0; i < 3; i++) {
        const j = Math.round(i * half), w = f.depth[i];
        if (!(w > .02)) { this.points[0].value.w = 0; return; }
        const radius = scale * Math.max(10, R.cam.zoom * 12 / cell) * k;
        this.points[i].value.set(path[2*j] * scale, V.cv.height - path[2*j+1] * scale, 1 / (w - .012), radius);
      }
    }
    patch(material) {
      if (this.patched.has(material)) return;
      this.patched.add(material);
      const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => key + '|train-sight1';
      material.onBeforeCompile = (sh, renderer) => {
        previous.call(material, sh, renderer);
        [sh.uniforms.uRailA, sh.uniforms.uRailB, sh.uniforms.uRailC] = this.points;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
          uniform vec4 uRailA, uRailB, uRailC;
          float cmTrainMask(vec4 a, vec4 b) {
            vec2 delta = b.xy - a.xy, offset = gl_FragCoord.xy - a.xy;
            float k = clamp(dot(offset,delta) / max(1.0,dot(delta,delta)),0.0,1.0);
            if (gl_FragCoord.w <= mix(a.z,b.z,k)) return 0.0;
            return 1.0 - smoothstep(.47,1.0,length(offset-delta*k)/a.w);
          }`).replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (uRailA.w > .01) {
            float hide = max(cmTrainMask(uRailA,uRailB),cmTrainMask(uRailB,uRailC));
            float noise = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
            if (hide > noise) discard;
          }`);
      };
    }
  };
})(window.CM);
