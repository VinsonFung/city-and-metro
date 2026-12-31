'use strict';
// 轨道特写。只缓存画面需要的采样，换线网时连同旧的编译结果一起回收。
(function (CM) {
  const U = CM.U, M = CM.Metro, cell = CM.CFG.CELL_M;
  const paths = new WeakMap(), profiles = new WeakMap(), platforms = new WeakMap();
  const Rail = CM.RailView = {};
  const wrap = (d, total) => ((d % total) + total) % total;

  // 站端的道岔、截面与折返列车共用米制线形。双岛内侧为正线，外侧股道两端各收拢 62 米。
  const ease = t => U.smooth(U.clamp(t,0,1));
  // 一岛一侧、双岛三线的备用中线与双岛四线的内轨。从站台端部切入两侧正线。
  // 这里与站台平面、设计器、三维模型使用同一个米制断面，不增加运营交路。
  const reserveLength = pf => CM.StationDesign?.reserveLength?.({pf}) ?? 60;
  Rail.reserve = function(ly,half,draw) {
    const tracks = ly?.tracks;
    if (!tracks || tracks.length < 3) return;
    const len = reserveLength(tracks.length === 4 ? 'twin' : 'triple');
    for (let i = 1; i < tracks.length - 1; i++) {
      const mid = tracks[i];
      draw(-half,mid,half,mid);
      for (const end of [-1,1]) {
        const tip = tracks[(Math.sign(mid) || end) < 0 ? 0 : tracks.length - 1];
        let x = end*half, y = mid;
        for (let k = 1; k <= 10; k++) {
          const to = end*(half + k*len/10), at = U.lerp(mid,tip,ease(k/10));
          draw(x,y,to,at);
          x = to; y = at;
        }
      }
    }
  };
  const throat = q => Math.min(42, CM.StationDesign.trackLength(q)*(q.track==='pocket' ? .17 : .23));
  const cross = (q,k,d) => U.lerp(k,q.track==='tail'?-k:0,ease(d/throat(q)));
  Rail.siding = function(q,ly,half,draw) {
    const len=CM.StationDesign?.trackLength?.(q);
    if(!len)return;
    const end=q.end===-1?-1:1;
    const curve=(x0,k,sign,L,y)=>{
      let x=x0;
      for(let j=1;j<=8;j++){
        const next=x0+sign*L*j/8,b=y(j/8);
        draw(x,k,next,b);x=next;k=b;
      }
    };
    for(const side of [-1,1]){
      const k=side*ly.tk;
      if(q.track==='passing'){
        const inner=side*ly.inner;
        draw(-half-len,inner,half+len,inner);
        for(const sign of [-1,1])curve(sign*half,k,sign,len,t=>U.lerp(k,inner,ease(t)));
      }else{
        const x=end*half,r=throat(q),tip=x+end*len;
        curve(x,k,end,r,t=>cross(q,k,t*r));
        if(q.track==='tail')draw(x,k,tip,k,true);
        else {
          const outer=side*Math.max(ly.tk,4.8);
          draw(x,k,x+end*r,outer,false,true);
          draw(x+end*r,outer,tip,outer,false,true);
          if(side===1)draw(x+end*r,0,tip,0,true);
        }
      }
    }
  };
  // 设计器和地下近景均按米布置站内构件，地图只换算坐标和标高。
  Rail.platformFittings = function(q,floor,center,half,len,plan,emit) {
    const clear=(u,r)=>{
      const occupied=item=>{
        if(item.floor!==floor||item.kind==='screen')return false;
        const x=item.x-q.x,y=item.y-q.y;
        const extent=item.kind==='stairs'||item.kind==='escalator'?14:item.kind==='hall'?12:item.kind==='shop'?4.5:2.4;
        return Math.abs(q.c*x+q.s*y-u)<r+extent&&Math.abs(q.c*y-q.s*x-center)<half+1;
      };
      return !plan?.facilities?.some(occupied)&&!plan?.decor?.some(occupied);
    };
    for(let j=-len*.88;j<=len*.89;j+=13.5)if(clear(j,1))emit('column',j);
    if(half>=1.65)for(const j of [-.61,.58])if(clear(j*len,3.5))emit('bench',j*len);
    for(const j of [-.785,.785])if(clear(j*len,3.3))emit('sign',j*len);
  };
  Rail.accessSize = function(kind,n,clearance,rise) {
    if(kind==='lift')return {half:Math.min(n+1,clearance)};
    const steps=Math.max(6,Math.min(34,Math.ceil(Math.abs(rise)/.48)));
    return {half:Math.min(n*.75+.4,clearance),steps,run:Math.min(14,Math.max(4,steps*.41))};
  };
  // 同层厅、闸机等在轨面上方时使用透视，检查范围包含两端的预留道岔。
  Rail.inTracks = function(decks,floor,v,rx,ry) {
    return decks.some(({q,ly})=>{
      if(q.floor!==floor)return false;
      const dx=v.x-q.x,dy=v.y-q.y,c=Math.cos(q.angle),s=Math.sin(q.angle);
      const u=Math.abs(dx*c+dy*s),t=dy*c-dx*s;
      const cos=Math.abs(v.c*c+v.s*s),sin=Math.abs(v.s*c-v.c*s);
      const reach=rx*cos+ry*sin,side=ry*cos+rx*sin+1.7;
      const reserve=CM.StationDesign.reserveLength(q);
      if(u>ly.half+reach+reserve)return false;
      if(u>ly.half&&reserve)return Math.abs(t)<ly.tk+side;
      const rails=ly.tracks||(ly.inner?[ly.tk,-ly.tk,ly.inner,-ly.inner]:[ly.tk,-ly.tk]);
      return rails.some(k=>Math.abs(t-k)<side);
    });
  };
  // 小件复用材质并合入站体网格。局部轴以物件朝向为准，避免为每盏灯增设光源。
  Rail.ornament = function(o,p,b) {
    const {base,trim,roof,accent,light}=p;
    switch(o.kind){
      case 'bench':
        for(const x of [-1.36,1.36])b(x,0,0,.12,.45,.52,trim);
        b(0,0,.52,1.85,.52,.17,roof);b(0,-.45,.69,1.85,.09,.62,accent);break;
      case 'plant':
        b(0,0,0,1.25,.62,.72,base);b(0,0,.72,1.31,.68,.12,trim);
        for(const x of [-.8,0,.8])b(x,0,.84,.42,.53,x?.61:1,x?'#69a36a':'#45826d');
        b(.8,0,1.45,.29,.35,.14,'#ffe395');break;
      case 'clock':
        b(0,0,0,.16,.16,3.28,trim);b(0,0,2.72,.84,.26,1.68,accent);
        b(0,0,2.86,.7,.28,1.4,light);b(0,0,3.54,.065,.31,.54,trim);b(.19,0,3.5,.24,.31,.09,trim);break;
      case 'sign':
        for(const x of [-1.7,1.7])b(x,0,0,.12,.12,2.65,trim);
        b(0,0,2.48,2.2,.24,1.34,trim);b(-1.54,0,2.65,.47,.26,.97,accent);
        b(.48,0,3.19,1.06,.27,.16,light);b(.18,0,2.88,.76,.27,.11,light);break;
      case 'art':
        b(0,0,0,1.64,1.45,.58,trim);
        for(let i=0;i<6;i++)b(Math.sin(i)*.58,Math.cos(i)*.48,.58+i*.76,1.2,.53,.76,i===3?light:i%2?accent:roof,i*.54);
        break;
      case 'lamp':
        b(0,0,0,.4,.4,.3,trim);b(0,0,.3,.125,.125,3.36,trim);
        b(0,0,3.66,.35,.35,1.1,light);b(0,0,4.76,.51,.51,.18,accent);break;
    }
  };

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
    if(rt.passages?.length)r.passIds=new Set(rt.passages.map(p=>p.sid));
    if(!rt.loop&&rt.turnKind){
      r.first=terminal(C,rt,r,true);r.last=terminal(C,rt,r,false);
    }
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
      const R = CM.Renderer;
      set = (R.physicalPlatformsOf || R.platformsOf)(C.net, st, Array.from(lines), C.tiers);
      cache.set(ix, set);
    }
    const p = set.find(q => q.lid === lid || q.mate === lid || q.coLines?.includes(lid));
    if (!p) return 0;
    const po = st.po && st.po[lid];
    const side = p.off - (po ? -po[0] * Math.sin(p.a) + po[1] * Math.cos(p.a) : 0);
    return { dx: -Math.sin(p.a) * side, dz: Math.cos(p.a) * side, angle: p.a };
  }
  Rail.ends = function (C, cs) {
    const s = cs.seg;
    return [lateral(C, C.net.stations[s.a], cs.coA || s.line), lateral(C, C.net.stations[s.b], cs.coB || s.line)];
  };
  Rail.trackOffset = (f,side,tc=2.4,pass=false) => side * f.side * (tc + (pass && f.pass!=null ? 0 : f.spread));
  Rail.trackHeight = (f,side) => side === f.deckSide ? f.h + f.deckRise : f.h;
  // 同一站的两端可能一端共轨、另一端出岔。按站台轴向分别找出分岔侧的主股道。
  Rail.junctions = function(C) {
    const byEnd = new Map(), splits = new Map();
    if (!C.tiers?.coHosts?.size) return splits;
    for (const cs of C.segs.values()) {
      const s=cs.seg;
      if ((!cs.coA && !cs.coB) || (cs.coHost && cs.coHost!==s.id)) continue;
      const pts=(cs.railG||cs.g).pts;
      if (pts.length<2) continue;
      const ends=Rail.ends(C,cs);
      for (const i of [0,1]) {
        const lid=i?cs.coB:cs.coA;
        if(!lid)continue;
        const sid=i?s.b:s.a, a=(i?cs.coAngleB:cs.coAngleA)??ends[i]?.angle??0;
        const x=i?pts.length-1:0, p=pts[x], q=pts[x+(i?-1:1)];
        const sign=(q[0]-p[0])*Math.cos(a)+(q[1]-p[1])*Math.sin(a)<0?-1:1;
        const key=sid+'|'+lid+'|'+sign;
        if(!byEnd.has(key))byEnd.set(key,[]);
        byEnd.get(key).push({id:s.id,i,primary:s.line===lid});
      }
    }
    for(const group of byEnd.values()){
      if(group.length<2)continue;
      const main=group.find(v=>v.primary)||group[0];
      for(const v of group){
        if(!splits.has(v.id))splits.set(v.id,[0,0]);
        splits.get(v.id)[v.i]=v===main?1:2;
      }
    }
    return splits;
  };
  // 同一物理端点的所有支线先沿同一轴线通过车站，再在站外渐变到各自原有的线形。
  // 虚拟节点没有站面，沿宿主线的切向接入。方向只在端点确定一次，避免弯道中途反向。
  function axis(C,st,lid,off,q,p0,p1,coAngle) {
    const angle = coAngle ?? off?.angle ?? q?.angle ?? st.pd?.[lid] ?? M.platformDir(C.net,st.id,lid) ?? 0;
    const ca = Math.cos(angle), sn = Math.sin(angle);
    const sign = (p1[0]-p0[0])*ca + (p1[1]-p0[1])*sn < 0 ? -1 : 1;
    let rise = 0;
    if (q?.pf === 'stackSide') {
      const [from,to] = CM.StationDesign.platformFloors(q);
      const type = from < 0 ? 'underground' : 'elevated', base = from < 0 ? 2 : 1;
      rise = M.tierOffset(type,Math.abs(to)-base) - M.tierOffset(type,Math.abs(from)-base);
    }
    const center = M.platPt(st,lid);
    return { cx:center[0], cz:center[1], tx:ca*sign, tz:sn*sign, sign, rise };
  }
  // 轨面、列车、点选共用同一组截面。站台边界与展宽过渡额外取样，避免直线采样过疏导致折角。
  Rail.frames = function (C, cs, fm) {
    const tc = fm.tc || 2.4, key = fm.id + ':' + tc, cached = profiles.get(cs);
    if (cached && cached.key === key && cached.C === C) return cached.frames;
    const s = cs.seg, {pts,cum} = cs.railG || cs.g, heights = cs.railH || cs.h;
    const last = pts.length - 1, length = cum[last], lidA = cs.coA || s.line, lidB = cs.coB || s.line;
    const stA = C.net.stations[s.a], stB = C.net.stations[s.b], [a, b] = Rail.ends(C, cs);
    const sa = M.platSpread(stA, fm, lidA), sb = M.platSpread(stB, fm, lidB);
    const qa=CM.StationDesign?.platform?.(stA,lidA),qb=CM.StationDesign?.platform?.(stB,lidB);
    const pfA = !stA.v && M.platForm(stA,lidA), pfB = !stB.v && M.platForm(stB,lidB);
    const reserve = pf => pf==='mixed'||pf==='triple'||pf==='twin' ? reserveLength(pf)/cell : 0;
    const ra=reserve(pfA),rb=reserve(pfB);
    const pa=qa?.track==='passing',pb=qb?.track==='passing';
    const turn=q=>q?.track==='pocket'||q?.track==='tail';
    const sharedA = cs.coA||ra||sa<0||M.isShared(stA, s.line)||pa||turn(qa);
    const sharedB = cs.coB||rb||sb<0||M.isShared(stB, s.line)||pb||turn(qb);
    const axA=sharedA && axis(C,stA,lidA,a,qa,pts[0],pts[1],cs.coAngleA);
    const axB=sharedB && axis(C,stB,lidB,b,qb,pts[last-1],pts[last],cs.coAngleB);
    // 有正线继续向前时，在折返线两侧留出车体净空，越过车挡后再渐变到区间线距。
    function flanking(q,p0,p1,k) {
      if(!turn(q)||((p1[0]-p0[0])*Math.cos(q.angle)+(p1[1]-p0[1])*Math.sin(q.angle))*(q.end||1)<0)return null;
      const width=q.track==='tail'?k+4.8:Math.max(k,4.8);
      const len=CM.StationDesign.trackLength(q),delta=throat(q);
      return x=>U.lerp(k,width,ease(x/delta))*ease(1-(x-len)/56);
    }
    const flankA=flanking(qa,pts[0],pts[1],tc+sa),flankB=flanking(qb,pts[last],pts[last-1],tc+sb);
    const throatM=pa||pb?CM.StationDesign.trackLength(pa?qa:qb)/cell:.2;
    const la = stA.v ? 0 : M.platHalfOf(stA, fm, lidA), lb = stB.v ? 0 : M.platHalfOf(stB, fm, lidB);
    const clear = Math.max(1e-6,(length-la-ra-lb-rb)*.5);
    const spanA = Math.min(clear,cs.coA ? .86 : ra ? .45 : throatM), spanB = Math.min(clear,cs.coB ? .86 : rb ? .45 : throatM);
    const slope = Math.min(clear, 2.1);
    const flipA=CM.StationDesign?.flip(stA,s.line), flipB=CM.StationDesign?.flip(stB,s.line);
    // 示意图色带的横向分色不改变共用道床。独立平行轨道继续保留原来的间距。
    const shift = cs.coHost ? 0 : (cs.shift || 0) * 11 / cell, out = [];
    const startFlat=Math.min(length*.48,la+ra), endFlat=Math.min(length*.48,lb+rb);
    function add(d, x, z, h, tx, tz) {
      const len = Math.hypot(tx, tz) || 1;
      tx /= len; tz /= len;
      // 共用站台的两条线路在整个站台长度内走同一条直轴，出站才平滑接回各自的曲线。
      let deckSide = 0, deckRise = 0;
      if (sharedA || sharedB) {
        const fromA = sharedA && (!sharedB || d-la-ra <= length-d-lb-rb);
        const ax = fromA ? axA : axB, along = fromA ? d : d - length;
        const gap = Math.abs(along) - (fromA ? startFlat : endFlat);
        const w = ease(1-gap/(fromA ? spanA : spanB));
        if (w) {
          x = U.lerp(x, ax.cx + ax.tx * along, w);
          z = U.lerp(z, ax.cz + ax.tz * along, w);
          tx = U.lerp(tx, ax.tx, w); tz = U.lerp(tz, ax.tz, w);
          const n = Math.hypot(tx, tz) || 1; tx /= n; tz /= n;
          // 保持道岔及停站段水平。原有里程和坡度校核仍使用编译线网。
          if (!(fromA?stA:stB).v) h = U.lerp(h,heights[fromA?0:last],w);
        }
        if (ax.rise && gap < slope) {
          deckSide = ax.sign;
          deckRise = ax.rise * ease(1-gap/slope);
        }
      }
      const wa = pa?ease(1-(d-la)/throatM):M.platRamp(d,la+ra);
      const wb = pb?ease(1-(length-d-lb)/throatM):M.platRamp(length-d,lb+rb);
      let spread = sa<0||sb<0 ? (sa*wa+sb*wb)/Math.max(1,wa+wb) : Math.max(sa*wa,sb*wb);
      if(flankA)spread=Math.max(spread,flankA((d-la)*cell)-tc);
      if(flankB)spread=Math.max(spread,flankB((length-d-lb)*cell)-tc);
      const pass=pa&&d<=la+throatM?stA.id:pb&&length-d<=lb+throatM?stB.id:null;
      let dx = -tz * shift, dz = tx * shift;
      if (a || b || shift) {
        const run = Math.max(0.0001, Math.min(1.6, (length - la - lb) * 0.5));
        const A = !stA.v ? U.smooth(U.clamp(1 - (d - startFlat) / run, 0, 1)) : 0;
        const B = !stB.v ? U.smooth(U.clamp(1 - (length - d - endFlat) / run, 0, 1)) : 0;
        dx = dx * (1 - A - B) + (a && a.dx) * A + (b && b.dx) * B;
        dz = dz * (1 - A - B) + (a && a.dz) * A + (b && b.dz) * B;
      }
      // 反向配对的内线在站台范围改用另一股轨道；站外通过同一组交叉渡线平滑回正。
      const side = flipA || flipB ? 1 - 2*Math.max(flipA ? M.platRamp(d,la) : 0, flipB ? M.platRamp(length-d,lb) : 0) : 1;
      out.push({ x: x + dx, z: z + dz, h, side, nx: -tz, nz: tx, tx, tz, al: d / (length || 1), d, spread, pass, deckSide, deckRise });
    }
    for (let i = 0; i <= last; i++) {
      const p = pts[i], prev = pts[Math.max(i - 1, 0)], next = pts[Math.min(i + 1, last)];
      const h = heights[i], d = cum[i];
      if (i && ((sharedA && cum[i-1] < la + ra + spanA) || (sharedB && d > length - lb - rb - spanB) || (sa && cum[i-1] < la + 0.2 && d > la) || (sb && d > length - lb - 0.2 && cum[i-1] < length - lb))) {
        const n = Math.ceil((d - cum[i-1]) / 0.035);
        for (let j = 1; j < n; j++) {
          const k = j / n;
          add(U.lerp(cum[i-1], d, k), U.lerp(prev[0], p[0], k), U.lerp(prev[1], p[1], k), U.lerp(heights[i-1], h, k), p[0] - prev[0], p[1] - prev[1]);
        }
      }
      add(d, p[0], p[1], h, next[0] - prev[0], next[1] - prev[1]);
    }
    if(cs.coA||cs.coB||ra||rb){
      // 合流处法向跟随实际弧线，轨枕、桥面和车身朝向一致，避免斜接断面错切。
      for(let i=1;i<out.length-1;i++){
        const f=out[i], p=out[i-1], q=out[i+1];
        if(!((axA&&f.d>startFlat&&f.d<startFlat+spanA)||(axB&&length-f.d>endFlat&&length-f.d<endFlat+spanB)))continue;
        const dx=q.x-p.x,dz=q.z-p.z,n=Math.hypot(dx,dz);
        if(n>1e-8){f.tx=f.nz=dx/n;f.tz=dz/n;f.nx=-f.tz;}
      }
    }
    profiles.set(cs, { key, C, frames: out });
    return out;
  };
  // 区间车按自身端点判别折返方向。站前折返在进站时过渡到出发股道。
  function terminal(C,rt,r,start) {
    const piece=r.pieces[start?0:r.pieces.length-1];
    if(!piece)return null;
    const cs=piece.cs,atA=start!==piece.rev,st=C.net.stations[cs.seg[atA?'a':'b']];
    const q=CM.StationDesign?.platform?.(st,rt.lineId);
    if(!q||!(q.track==='pocket'||q.track==='tail'))return null;
    const pts=cs.g.pts,a=pts[atA?0:pts.length-1],b=pts[atA?1:pts.length-2];
    const ca=Math.cos(q.angle),sa=Math.sin(q.angle);
    const sign=(a[0]-b[0])*ca+(a[1]-b[1])*sa<0?-1:1;
    return {st,q,cs,atA,tx:sign*ca,tz:sign*sa,front:sign!==(q.end===-1?-1:1)};
  }
  Rail.turnDoor = function(C,rt,tr) {
    const leg=tr?.g.legs[tr.leg];
    if(!leg?.turn||leg.turn==='normal')return 1;
    const r=route(C,rt),end=leg.rev?r.first:r.last;
    return end&&(end.front||CM.Agents.turnPhase(tr)===1)?-1:1;
  };
  // 一岛一侧的负侧外轨靠内开门，正侧外轨靠外开门。线路的编排方向可以相反。
  Rail.doorSide = function(C,rt,tr,st,dir) {
    if (!st) return 0;
    const lid = C.tiers?.coHosts?.get(st.id)?.get(rt.lineId) || rt.lineId;
    let side = M.doorSide(st,lid);
    if (M.platForm(st,lid)==='mixed') {
      const i=rt.stIds.indexOf(st.id), k=rt.stopPt[i];
      const a=rt.pts[Math.max(0,k-1)], b=rt.pts[Math.min(rt.pts.length-1,k+1)];
      const angle=CM.StationDesign?.platform(st,lid)?.angle ?? st.pd?.[lid] ?? M.platformDir(C.net,st.id,lid) ?? 0;
      if(a&&b)side=dir*((b[0]-a[0])*Math.cos(angle)+(b[1]-a[1])*Math.sin(angle))<0 ? -1 : 1;
    }
    return side*Rail.turnDoor(C,rt,tr);
  };
  // 逐列还原端点夹紧时丢失的里程，车身上的各采样点使用同一补偿，避免进站时拉长。
  const turnPos=new WeakMap();
  function sampleTurn(rt,r,d,dir,fm,out,tr) {
    if(!tr||Math.min(d,r.total-d)*cell>520)return;
    let rec=turnPos.get(tr);
    if(!rec||rec.rt!==rt||rec.leg!==tr.leg||rec.t!==tr.t){
      if(!rec)turnPos.set(tr,rec={});
      rec.rt=rt;rec.leg=tr.leg;rec.t=tr.t;
      const L=tr.g.legs[tr.leg];
      if(Number.isFinite(L.d1)&&Number.isFinite(L.d0)){
        CM.Agents.prototype.trainPos(tr,rec);
      }else rec.d=dir===1?r.total:0;
      rec.half=Math.max(15,CM.Agents.formOf(tr).car*(tr.cars||rt.cars||1)*.5);
    }
    const start=rec.d<r.total*.5,t=start?r.first:r.last;
    if(!t)return;
    const {st,q,cs,atA,tx,tz,front}=t;
    const half=M.platHalfOf(st,fm,rt.lineId)*cell;
    const center=(start?rec.d:r.total-rec.d)*cell,dist=(start?d:r.total-d)*cell;
    const x0=Math.max(0,rec.half-center)-dist;
    const blend=ease((half+throat(q)+24+x0)/24);
    if(!blend)return;
    const arr=dir===(start?-1:1),phase=arr?CM.Agents.turnPhase(tr):0;
    const k=(fm.tc||2.4)+M.platSpread(st,fm,rt.lineId);
    const travel=Math.max(0,half+CM.StationDesign.trackLength(q)-rec.half-2);
    const x=x0+(front?0:travel*ease(1-Math.abs(2*phase-1)));
    let y=arr?k:-k;
    if(front&&arr)y=U.lerp(-k,k,ease((-x-half)/throat(q)));
    if(!front&&arr&&phase>0){
      if(q.track==='pocket')y=cross(q,phase<.5?k:-k,x-half);
      else y=phase<.5?cross(q,k,x-half):-k;
    }
    const F=Rail.frames(r.C,cs,fm),f=F[atA?0:F.length-1];
    out.x=U.lerp(out.x,f.x+(x*tx-y*tz)/cell,blend);
    out.y=U.lerp(out.y,f.z+(x*tz+y*tx)/cell,blend);
    out.h=U.lerp(out.h,f.h,blend);
  }
  Rail.sample = function (C, rt, d, dir, fm, out, tr) {
    const r=route(C,rt),seg = locate(r, d, dir);
    if (!seg) return null;
    const F = Rail.frames(C, seg.cs, fm), dist = seg.rev ? seg.end - d : d - seg.start;
    // 旧交路仍按原有运行里程计时，列车位置按比例投影到宿主道床。
    const t = seg.cs.railG ? dist * F[F.length-1].d / Math.max(1e-9,seg.end-seg.start) : dist;
    let i = 0, j = F.length - 1;
    while (j - i > 1) {
      const m = (i + j) >> 1;
      if (F[m].d <= t) i = m; else j = m;
    }
    const a = F[i], b = F[j], k = U.clamp((t - a.d) / Math.max(1e-9, b.d - a.d), 0, 1);
    const side = seg.rev ? -dir : dir;
    const x = Rail.trackOffset(a,side,fm.tc,r.passIds?.has(a.pass))/cell;
    const y = Rail.trackOffset(b,side,fm.tc,r.passIds?.has(b.pass))/cell;
    out.x = U.lerp(a.x + a.nx * x, b.x + b.nx * y, k);
    out.y = U.lerp(a.z + a.nz * x, b.z + b.nz * y, k);
    out.h = U.lerp(Rail.trackHeight(a,side),Rail.trackHeight(b,side),k);
    if(r.first||r.last)sampleTurn(rt,r,d,dir,fm,out,tr);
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
      const p = Rail.sample(C, rt, center, dir, R.lineFormOf(rt.lineId, C.net) || CM.Agents.formOf(tr), {},tr);
      const f = U.smooth(U.clamp((R.cam.zoom - 70) / 80, 0, 1));
      if (p) { q.x = U.lerp(q.x, p.x, f); q.y = U.lerp(q.y, p.y, f); q.h = U.lerp(q.h,p.h,f); }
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
