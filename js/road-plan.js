'use strict';
// 正式城市共用的道路平面几何。保留原始折线、道路组、通车年份和交通图编号，所有显示端共用这份只读修正。
(function (CM) {
  const U = CM.U, cache = new WeakMap();
  const width = (cls, flags) => flags & 4 ? .04 : cls >= 4 ? .12 : cls === 3 ? .085 : cls === 2 ? .055 : .03;
  const scale = (one, flags) => one && !(flags & 6) ? .46 : 1;
  function laneOffset(cls, flags, one, lane) {
    const w = width(cls, flags) * scale(one, flags);
    return w * (one ? (lane ? .18 : -.11) : (lane ? .34 : .18));
  }
  function side(city,p) {
    const rules=CM.DATA?.roadTraffic;
    if(!rules) return 1;
    if(rules.leftIn && city && CM.Juris) {
      const part=CM.Juris.list()[CM.Juris.at(city,p[0],p[1])];
      return part && rules.leftIn.includes(part.id) ? -1 : 1;
    }
    if(rules.leftBefore && CM.game?.clock) {
      const [year,month]=rules.leftBefore,{y,m}=CM.game.clock;
      return y<year || (y===year && m<month) ? -1 : 1;
    }
    return rules.left ? -1 : 1;
  }
  function cleaned(p) {
    let a = null;
    for (let k = 2; k < p.length; k += 2) {
      const b = a || p, i = a ? a.length : k;
      const x = p[k], y = p[k + 1];
      if (b[i - 2] === x && b[i - 1] === y) {
        if (!a) a = Array.from(p.subarray(0,k));
      } else if (i >= 4 && b[i - 4] === x && b[i - 3] === y && Math.hypot(b[i - 2] - x,b[i - 1] - y) <= .04) {
        // 仅去掉沿原线折返的十米以内毛刺，真实掉头弯和街区环线不动。
        if (!a) a = Array.from(p.subarray(0,k));
        a.length -= 2;
      } else if (a) a.push(x,y);
    }
    return a ? new Float32Array(a) : p;
  }
  // 有些拼接区域给同一座桥留了两份不同精度的线形。只比较同向、同名、同级和
  // 同标记的记录。保留所有原始序号，离线剖面和运行时使用同一份对应关系。
  function copies(roads) {
    const groups=new Map(),aliases=new Map();
    // 共同首尾之间，只接受按序抽稀了折点、没有折返或另走其他弯道的副本。
    function reduced(p,q){
      const n=p.length,m=q.length;
      if(n>=m || p[0]!==q[0] || p[1]!==q[1] || p[n-2]!==q[m-2] || p[n-1]!==q[m-1])return false;
      let length=0,full=0,k=0;
      for(let i=2;i<n;i+=2){
        const x=p[i-2],y=p[i-1],dx=p[i]-x,dy=p[i+1]-y,ds=Math.hypot(dx,dy);
        if(ds<.0001)return false;
        length+=ds;
        let s=0;
        for(k+=2;k<m;k+=2){
          full+=Math.hypot(q[k]-q[k-2],q[k+1]-q[k-1]);
          if(q[k]===p[i] && q[k+1]===p[i+1])break;
          const u=q[k]-x,v=q[k+1]-y,t=(u*dx+v*dy)/ds;
          if(t<s || t>ds || Math.abs(u*dy-v*dx)>ds*.056)return false;
          s=t;
        }
        if(k>=m)return false;
      }
      return full<length*1.05;
    }
    // 裁切到图幅边缘的旧匝道可能只剩一截。至少三点重合且整段沿同向中心线通过。
    function contained(p,q,e){
      if(p.length<8 || q.length<8 || p.length*q.length>16000)return false;
      let n=0,last=-1,first=0,total=0;
      for(let i=0;i<p.length;i+=2){
        let d=Infinity,t=0;
        total=0;
        for(let k=2;k<q.length;k+=2){
          const x=p[i]-q[k-2],y=p[i+1]-q[k-1],u=q[k]-q[k-2],v=q[k+1]-q[k-1],s=u*u+v*v;
          if(!s)continue;
          const f=Math.min(1,Math.max(0,(x*u+y*v)/s)),r=(x-u*f)**2+(y-v*f)**2;
          if(r<d){d=r;t=total+f*Math.sqrt(s);}
          total+=Math.sqrt(s);
        }
        if(d<1e-10)n++;
        if(d>((i===0 || i===p.length-2)?.006:.04)**2 || t<=last)return false;
        if(!i)first=t;
        last=t;
      }
      return n>=3 && last-first>.32 && (e?first:total-last)>.08;
    }
    for(let i=0;i<roads.length;i++){
      const {p,flags,name,cls}=roads[i],n=p.length;
      if(!(flags&5) || flags&2 || n<4 || (p[0]===p[n-2] && p[1]===p[n-1]))continue;
      for(let e=0;e<2;e++){
        const a=e?n-2:0,key=(p[a]*64+131072)*1048576+p[a+1]*128+e;
        const list=groups.get(key);
        if(!list){groups.set(key,[i]);continue;}
        for(const j of list){
          const q=roads[j];
          if(q.flags!==flags || q.name!==name || q.cls!==cls || aliases.has(j))continue;
          if(reduced(p,q.p)){aliases.set(i,j);break;}
          if(reduced(q.p,p)){aliases.set(j,i);continue;}
          if((flags&12)===12){
            if(contained(p,q.p,e)){aliases.set(i,j);break;}
            if(contained(q.p,p,e))aliases.set(j,i);
          }
        }
        if(aliases.has(i))break;
        list.push(i);
      }
    }
    for(const [i,j] of aliases){
      let k=j;
      while(aliases.has(k)){
        if(k===i)throw Error('道路副本形成循环');
        k=aliases.get(k);
      }
      aliases.set(i,k);
    }
    return aliases;
  }
  function equalPath(p,q) {
    if (p.length !== q.length) return false;
    let forward = true, reverse = true;
    for (let k=0;k<p.length && (forward || reverse);k+=2) {
      if (p[k] !== q[k] || p[k+1] !== q[k+1]) forward = false;
      if (p[k] !== q[q.length-k-2] || p[k+1] !== q[q.length-k-1]) reverse = false;
    }
    return forward || reverse;
  }
  const key = (x,y) => (x+65536)*262144 + y + 65536;
  // 折点按两侧切向过渡，偏离原线最多约 1.6 米。保留交会点、端点和掉头弯。
  function fillet(p,nodes) {
    let out;
    for(let k=2;k+2<p.length;k+=2) {
      const x=p[k],y=p[k+1],dx=x-p[k-2],dy=y-p[k-1],ex=p[k+2]-x,ey=p[k+3]-y;
      const a=Math.hypot(dx,dy),b=Math.hypot(ex,ey),c=(dx*ex+dy*ey)/(a*b);
      if(!(c<.996 && c>-.42) || Math.min(a,b)<.035 ||
          nodes.has(key(Math.round(x*128),Math.round(y*128)))) { if(out)out.push(x,y);continue; }
      const r=Math.min(a*.44,b*.44,.14,.026/Math.sqrt(2-2*c));
      const ax=-dx*r/a,ay=-dy*r/a,bx=ex*r/b,by=ey*r/b,n=c>.93?2:4;
      if(!out)out=Array.from(p.subarray(0,k));
      for(let s=0;s<=n;s++) {
        const t=s/n,u=1-t;
        out.push(x+ax*u*u+bx*t*t,y+ay*u*u+by*t*t);
      }
    }
    if(!out)return p;
    out.push(p[p.length-2],p[p.length-1]);
    return new Float32Array(out);
  }
  function geometry(city) {
    if (city.displayRoads) return city.displayRoads; // 后台地面块使用主线程的结果
    let plan = cache.get(city);
    const raw = city.roadWays || [];
    if (plan && plan.raw === raw) return plan;
    const ways = raw.slice(), bySource = new WeakMap(), one = new WeakSet();
    plan = {raw,ways,bySource,repairs:0,trimmed:0,duplicate:new Set()};
    cache.set(city,plan);
    if (!raw.length) return plan;
    const features=CM.Geo.roads || [],overlap=copies(features),redirect=new Map();
    for (const r of features) if (r.flags & 8) one.add(r.p);
    if(overlap.size){
      for(let i=0;i<raw.length;i++)bySource.set(raw[i].p,i);
      for(const [loser,kept] of overlap){
        const a=bySource.get(features[loser].p),b=bySource.get(features[kept].p);
        if(a==null || b==null)continue;
        const g=city.roadGroups[raw[a].g],h=city.roadGroups[raw[b].g];
        if(g===h || (g.year===h.year && !g.grow && !h.grow))redirect.set(a,raw[b].p);
      }
    }
    const ends = new Map(), points = new Set(), starts = new Map(), isolated = [];
    // 先以两端和长度筛选，再逐点核对。分层、分期或横向偏移的两幅路绝不合并。
    for (let i=0;i<raw.length;i++) {
      if(redirect.has(i)){plan.duplicate.add(i);continue;}
      const w=raw[i],g=city.roadGroups[w.g],p=cleaned(w.p),n=p.length;
      if (p !== w.p) plan.trimmed++;
      const single=one.has(w.p);
      if (p!==w.p || single) ways[i]={...w,p,one:single};
      if (p.length<4) { plan.duplicate.add(i); continue; }
      const id=key(Math.round((p[0]+p[n-2])*128), Math.round((p[1]+p[n-1])*128));
      const bucket=starts.get(id);
      let same=-1;
      if (bucket) for (const j of bucket) {
        const v=ways[j],h=city.roadGroups[v.g];
        if (g.cls===h.cls && g.flags===h.flags && (w.g===v.g || (g.year===h.year && !g.grow && !h.grow)) && equalPath(p,v.p)) { same=j; break; }
      }
      if (same>=0) {
        const v=ways[same],q=v.p;
        // 若原图把双幅中心线压成完全重合的正反两笔，留下的整幅必须容纳两个方向。
        // 同向重复记录仍是单行，真正错开哪怕一个量化格的两幅也各自保留。
        if(v.one && (!single || (p[0]===q[n-2] && p[1]===q[n-1] && p[2]===q[n-4] && p[3]===q[n-3] &&
            (p[0]!==q[0] || p[1]!==q[1] || p[2]!==q[2] || p[3]!==q[3])))){
          ways[same]={...v,one:false};
        }
        plan.duplicate.add(i); bySource.set(w.p,same); continue;
      }
      if (bucket) bucket.push(i); else starts.set(id,[i]);
      bySource.set(w.p,i);
      for (let k=0;k<n;k+=2) {
        const x=p[k],y=p[k+1],pt=key(Math.round(x*128),Math.round(y*128));
        if (!k || k===n-2) {
          if (points.has(pt) || g.flags&7 || g.sim) ends.set(pt,null);
          else ends.set(pt,{x,y,i,k});
        } else if (ends.has(pt)) ends.set(pt,null);
        points.add(pt);
      }
    }
    for(const [i,p] of redirect)bySource.set(raw[i].p,bySource.get(p));
    // 只接同级、互相正对、双方都只剩一个出口的短缝。禁止跨水、连到主线中间、跨桥隧或匝道吸附。
    const grid=new Map(), gap=.048;
    for (const e of ends.values()) if (e) {
      const p=ways[e.i].p,k=e.k?e.k-2:2,dx=e.x-p[k],dy=e.y-p[k+1],d=Math.hypot(dx,dy);
      if (!d) continue;
      e.dx=dx/d; e.dy=dy/d;
      const ix=Math.floor(e.x/gap),iy=Math.floor(e.y/gap),id=key(ix,iy);
      const g=city.roadGroups[ways[e.i].g];
      for (let j=iy-1;j<=iy+1;j++) for (let i=ix-1;i<=ix+1;i++) {
        const near=grid.get(key(i,j));
        if (!near) continue;
        for (const f of near) {
          if (e.i===f.i) continue;
          const h=city.roadGroups[ways[f.i].g];
          if (g.cls!==h.cls || (g.name && h.name && g.name!==h.name)) continue;
          const x=f.x-e.x,y=f.y-e.y,l=Math.hypot(x,y);
          if (!l || l>gap || x*e.dx+y*e.dy<l*.86 || x*f.dx+y*f.dy>-l*.86 || e.dx*f.dx+e.dy*f.dy>-.90) continue;
          if (city.waterDistAt && city.waterDistAt((e.x+f.x)/2,(e.y+f.y)/2)<0) continue;
          if (!e.to || e.d>l) { e.to=f; e.d=l; }
          if (!f.to || f.d>l) { f.to=e; f.d=l; }
        }
      }
      if (!grid.has(id)) grid.set(id,[]);
      grid.get(id).push(e);
      isolated.push(e);
    }
    for (const e of isolated) {
      const f=e.to;
      if (!f || f.to!==e || e.i>f.i) continue;
      for (const end of [e,f]) {
        const w=ways[end.i],p=w.p.slice();
        p[end.k]=(e.x+f.x)/2; p[end.k+1]=(e.y+f.y)/2;
        ways[end.i]={...w,p,bbox:CM.Geo.bbox(p)};
      }
      plan.repairs++;
    }
    // 地图数据、模拟里程与编号保持原样，绘制、可见车流及分析色带沿同一条缓和曲线。
    for(let i=0;i<ways.length;i++) {
      const w=ways[i],g=city.roadGroups[w.g];
      if(!(g.flags&5) || (g.flags&2) || w.p.length<6 || plan.duplicate.has(i))continue;
      const p=fillet(w.p,ends);
      if(p!==w.p)ways[i]={...w,p,bbox:CM.Geo.bbox(p)};
    }
    return plan;
  }
  // 通车年份造成的短断口（v3.2 玩家反馈）：道路按整条路（同名同级）定通车年份，相邻的一小段年份更晚时，地面图上两段路中间缺一截。
  // 未通车、总长不到约 150 m、每一段两头都接着已通车道路端点的路段先画出来（只改显示，不改通车年份与交通模拟）。桥梁与隧道不补
  function gapFill(city) {
    if (!city.roadGroups) return new Set();
    if (this._gf && this._gf.city === city && this._gf.v === city.roadVersion) return this._gf.set;
    // 端点网格用数字键（v3.7 性能：以前拼字符串键，伦敦每次道路通车约 15 ms），结果不变
    const set = new Set(), cell = 0.3, grid = new Map(), ck = function (gx, gy) { return (gx + 4096) * 65536 + (gy + 4096); };
    for (const w of this.ways) if (city.roadsBuilt[w.g]) {
      const p = w.p; if (p.length<4) continue;
      for (let q = 0; q < 2; q++) { const x = q ? p[p.length - 2] : p[0], y = q ? p[p.length - 1] : p[1], k = ck(Math.floor(x / cell), Math.floor(y / cell)); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(x, y); }
    }
    const near = function (x, y) {
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const e = grid.get(ck(gx + a, gy + b)); if (e) for (let i = 0; i < e.length; i += 2) if (Math.hypot(e[i] - x, e[i + 1] - y) < 0.08) return true; }
      return false;
    };
    city.roadGroups.forEach((g,gi)=>{
      if (city.roadsBuilt[gi] || (g.flags & 7) || g.sim) return;
      let len = 0;
      for (const source of g.ways) { const p = this.ways[this.bySource.get(source)]?.p || source; for (let k = 0; k + 3 < p.length; k += 2) len += Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]); if (len >= 0.6 || !near(p[0], p[1]) || !near(p[p.length - 2], p[p.length - 1])) return; }
      set.add(gi);
    });
    this._gf = { city: city, v: city.roadVersion, set: set };
    return set;
  }
  // 只在匝道端点找实际接入的路。不能用碎路筛查的 20 米范围判定桥上桥下相通。
  // 正好共点的连接优先。旧图简化掉的汇入口允许落在同层主线中段，要求间距小、走向接近。
  function rampAccess(ways,groups,i,e,start,target,duplicate) {
    const w=ways[i],p=w.p,gr=groups[w.g],a=e?p.length-2:0,b=e?a-2:2;
    const x=p[a],y=p[a+1],dx=x-p[b],dy=y-p[b+1],len=Math.hypot(dx,dy);
    const adjacent=[],at=2*i+e;
    let best=-1,delta=.018; // 4.5 m，略大于原图的一个坐标量化单位
    for(let k=start[at];k<start[at+1];k++) {
      const j=target[k],v=ways[j],q=v.p,h=groups[v.g];
      if(duplicate.has(j))continue;
      for(let r=2;r<q.length;r+=2) {
        const u=q[r-2],t=q[r-1],sx=q[r]-u,sy=q[r+1]-t;
        if((x===u && y===t) || (x===q[r] && y===q[r+1])) {adjacent.push(j);break;}
        if((h.flags&6) || ((h.flags^gr.flags)&1) || h.cls<gr.cls)continue;
        const l2=sx*sx+sy*sy,proj=(x-u)*sx+(y-t)*sy;
        if(proj<=0 || proj>=l2 || Math.abs(dx*sx+dy*sy)<.87*len*Math.sqrt(l2))continue;
        const d=Math.abs((x-u)*sy-(y-t)*sx)/Math.sqrt(l2);
        if(d<delta){delta=d;best=j;}
      }
    }
    if(!adjacent.length && best>=0)adjacent.push(best);
    return adjacent;
  }
  // 匝道的分段、引道可能比所接的桥早开通。逐段剔除只能通往未开放路段的分支，
  // 保留已能接入其他道路的分流口和地图边界。只影响画面、道路名、可见车流。
  function hideWaitingRamps(plan,city,on,hidden) {
    const {ways,duplicate,junctions:j}=plan;
    if(!j.ramps) {
      const ramps=j.ramps=[];
      for(let i=0;i<ways.length;i++) {
        const gr=city.roadGroups[ways[i].g],ramp=gr.flags&4;
        if(!j.length[i] || (!ramp && ((gr.flags&3) || j.length[i]>=1.6)))continue;
        const p=ways[i].p;
        for(let e=0;e<2;e++) {
          const k=e?p.length-2:0,x=p[k],y=p[k+1];
          if(x<.08 || y<.08 || x>city.W-.08 || y>city.H-.08)continue;
          // 有些主线在桥头被切出一段地面短线，同名桥或高速接匝道的部分一起等候。
          let access=null;
          if(!ramp) {
            const at=i*2+e;
            for(let k=j.start[at];k<j.start[at+1];k++) {
              const g=city.roadGroups[ways[j.target[k]].g];
              if(((g.flags&1) && gr.name && gr.name===g.name) ||
                  (gr.cls===4 && j.length[i]<.4 && (g.flags&4))) {access=true;break;}
            }
            if(!access)continue;
          }
          const host=plan.elevation?.joins?.get(2*i+e);
          const links=host==null?rampAccess(ways,city.roadGroups,i,e,j.start,j.target,duplicate):[host];
          if(links.length && (ramp || links.every(k=>{
            const g=city.roadGroups[ways[k].g];
            return ((g.flags&1) && gr.name && gr.name===g.name) || (gr.cls===4 && (g.flags&4));
          })))ramps.push({i,links});
        }
      }
    }
    let changed;
    do {
      changed=false;
      for(const {i,links} of j.ramps) {
        if(!on[i] || hidden.has(i))continue;
        let open=false;
        for(const k of links) {
          const f=city.roadGroups[ways[k].g].flags;
          if((f&2 ? city.roadsBuilt[ways[k].g] : on[k]) && !hidden.has(k)){open=true;break;}
        }
        if(!open){hidden.add(i);changed=true;}
      }
    } while(changed);
  }
  // 道路碎段（v4.1 玩家反馈：地图上悬着一小截一小截的路、桥）：只改显示，不改通车年份与交通模拟。按当年已通车的路段算连通：
  // ① 连起来总长不到约 150 m、两头都没接上别的道路、已建成的支路或图边的一小片；② 只有桥、两头都没接上任何道路的桥；
  // ③ 未通车桥梁两头的引道：一头正对着未通车的桥、这一头又没接别的路，长度不到约 400 m 的一段先不画（桥通车后一起出现）
  function roadHide(city, gap) {
    const key = city.roadVersion + ':' + Math.floor((city.version || 0) / 12);
    if (this._rh && this._rh.city === city && this._rh.key === key) return this._rh.set;
    const ways = this.ways, groups = city.roadGroups, bk = city.roadWayBk, W = city.W, H = city.H, n = ways.length, set = new Set();
    if (!bk || !n) { this._rh = { city: city, key: key, set: set }; return set; }
    // 折线和端点不随月份改变。每个端点在扁平邻接表中占一段，通车时只复查开通状态。
    if (!this.junctions) {
      const start=new Uint32Array(n*2+1),targets=[],length=new Float32Array(n);
      const limit=.08,seen=new Set();
      for(let i=0;i<n;i++) {
        const w=ways[i],p=w.p;
        if (this.duplicate.has(i) || (groups[w.g].flags&2)) {
          start[i*2+1]=start[i*2+2]=targets.length;
          continue;
        }
        let sum=0;
        for(let k=2;k<p.length;k+=2)sum+=Math.hypot(p[k]-p[k-2],p[k+1]-p[k-1]);
        length[i]=sum;
        for(let e=0;e<2;e++) {
          const at=e?p.length-2:0,x=p[at],y=p[at+1];
          seen.clear();
          for(const j of CM.Geo.query(bk,x-limit,y-limit,x+limit,y+limit,seen)){
            if(j===i)continue;
            const q=ways[j].p,b=ways[j].bbox;
            if(x<b[0]-limit || x>b[2]+limit || y<b[1]-limit || y>b[3]+limit)continue;
            for(let k=2;k<q.length;k+=2) {
              if(U.distToSeg(x,y,q[k-2],q[k-1],q[k],q[k+1])<limit){targets.push(j);break;}
            }
          }
          start[i*2+e+1]=targets.length;
        }
      }
      this.junctions={start,target:Uint32Array.from(targets),length};
    }
    const {start,target,length:len}=this.junctions;
    const on=new Uint8Array(n),par=new Int32Array(n),touch=new Uint8Array(n);
    for(let i=0;i<n;i++) {
      par[i]=i;
      const g=ways[i].g;
      if (len[i] && (city.roadsBuilt[g] || gap.has(g)))on[i]=1;
    }
    const find = function (x) { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    const streetAt = function (x, y) { const c = city.cellAt(x, y); return c >= 0 && !!city.street[c]; };
    const dead = new Uint8Array(n * 2);   // 端点没接任何已通车道路
    for (let i = 0; i < n; i++) {
      if (!on[i]) continue;
      const p = ways[i].p;
      for (let e = 0; e < 2; e++) {
        const x = e ? p[p.length - 2] : p[0], y = e ? p[p.length - 1] : p[1];
        if (x < 1 || y < 1 || x > W - 1 || y > H - 1) { touch[i] = 1; continue; }
        const at=i*2+e;dead[at]=1;
        for (let k=start[at];k<start[at+1];k++) {
          const j=target[k];if(!on[j])continue;
          const a=find(i),b=find(j);if(a!==b)par[a]=b;
          dead[at]=0;
        }
        if (streetAt(x, y)) touch[i] = 1;
      }
    }
    const cLen = new Float64Array(n), cTouch = new Uint8Array(n), cRoad = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (on[i]) {
      const r = find(i); cLen[r]+=len[i]; if (touch[i]) cTouch[r]=1;
      if (!(groups[ways[i].g].flags & 1)) cRoad[r]=1;
    }
    for (let i = 0; i < n; i++) if (on[i]) {
      const r = find(i); if (cTouch[r]) continue;
      if (cLen[r] < 0.6 || !cRoad[r]) set.add(i);
    }
    // ③ 未通车桥梁两头的断头引道
    for (let i = 0; i < n; i++) {
      if (this.duplicate.has(i) || on[i] || !(groups[ways[i].g].flags & 1) || (groups[ways[i].g].flags & 2)) continue;
      const p = ways[i].p;
      for (let e = 0; e < 2; e++) {
        const x = e ? p[p.length - 2] : p[0], y = e ? p[p.length - 1] : p[1];
        const at=i*2+e;
        for (let k=start[at];k<start[at+1];k++) {
          const j=target[k]; if(!on[j])continue;
          if (len[j] >= 1.6 || (groups[ways[j].g].flags & 1)) continue;
          const q = ways[j].p, d0 = Math.hypot(q[0] - x, q[1] - y), d1 = Math.hypot(q[q.length - 2] - x, q[q.length - 1] - y);
          if (Math.min(d0, d1) < 0.12 && dead[j * 2 + (d0 < d1 ? 0 : 1)]) set.add(j);
        }
      }
    }
    hideWaitingRamps(this,city,on,set);
    this._rh = { city: city, key: key, set: set };
    return set;
  }
  function visible(city) {
    const plan=geometry(city),epoch=Math.floor((city.version || 0)/12);
    if (city.displayRoads || (plan.on && plan.epoch===epoch && plan.version===city.roadVersion)) return plan.on;
    const gap=gapFill.call(plan,city),hide=roadHide.call(plan,city,gap);
    const on=new Uint8Array(plan.ways.length);
    for (let i=0;i<on.length;i++) {
      const g=plan.ways[i].g;
      if ((city.roadsBuilt[g] || gap.has(g)) && !plan.duplicate.has(i) && !hide.has(i)) on[i]=1;
    }
    plan.epoch=epoch; plan.version=city.roadVersion;
    return plan.on=on;
  }

  // 按原地理数据采样一次。只有过水和填海边界需要另存片段，原折线可直接复用。
  function partitions(city) {
    const plan=geometry(city);
    if (plan.cuts) return plan.cuts;
    const cuts=new Map();
    if (!plan.ways.length) return plan.cuts=cuts;
    // 填海土地上的路段（v3.2）：道路按整条路的年份通车，但一条长路常常只有一段在后来的填海土地上（香港葵涌道、柴湾道、广东道等），
    // 以前这一段在填海前就画在海面上。现在按段拆开：落在某片填海土地上的一段另编显示序号，该片成陆、且整条路已通车才显示；桥梁与隧道不拆
    const rcm = (CM.DATA.reclaim || []).length ? city.reclaimGeom().mask : null, FSc = city.FW / city.W;
    const rkAt = function (x, y) { const i = Math.floor(x * FSc), j = Math.floor(y * FSc); if (!rcm || i < 0 || j < 0 || i >= city.FW || j >= city.FH) return -1; const v = rcm[j * city.FW + i]; return v >= 60001 ? v - 60001 : -1; };
    // 不在任何填海范围、却落在水面上的路段（地图底图是旧岸线、没有填海数据的地方，如香港图北部的深圳湾一带）：长于约 37 m 的一律不画；
    // 跨小河涌、水道的短段照常画，避免普通道路被切断
    // 判断用水面距离场（负值在水里）：水面栅格约 62 m 一格，直接查栅格会把岸边、河边的路当成在水上而整段藏掉（v3.2 修正）。
    // 永久水面要在水里约 30 m 以上才算；填海片区要在当年的水面里约 15 m 以上才按「成陆后再画」处理
    const NEVER = -2, kAt = function (x, y) { const wd = city.waterDistAt(x, y), k = rkAt(x, y); if (k >= 0) return wd < -0.06 ? k : -1; return wd < -0.12 ? NEVER : -1; };
    const split = function (p, id) {   // 按所在填海片区 / 水面把折线拆成几段（每 0.05 格取样，分界点两段共用）
      const X = [p[0]], Y = [p[1]], K = [kAt(p[0], p[1])], vertex = [true];
      for (let q = 0; q + 3 < p.length; q += 2) {
        const n = Math.max(1, Math.ceil(Math.hypot(p[q + 2] - p[q], p[q + 3] - p[q + 1]) / 0.05));
        for (let s = 1; s <= n; s++) { const x = p[q] + (p[q + 2] - p[q]) * s / n, y = p[q + 1] + (p[q + 3] - p[q + 1]) * s / n; X.push(x); Y.push(y); K.push(kAt(x, y)); vertex.push(s===n); }
      }
      for (let i = 0; i < K.length;) {   // 短的水面段并回陆地
        if (K[i] !== NEVER) { i++; continue; }
        let j = i, len = 0; while (j + 1 < K.length && K[j + 1] === NEVER) { len += Math.hypot(X[j + 1] - X[j], Y[j + 1] - Y[j]); j++; }
        if (len < 0.15) for (let q = i; q <= j; q++) K[q] = -1;
        i = j + 1;
      }
      if (K.every(k=>k===-1)) return;
      const pieces=[];
      let run = [X[0], Y[0]], k0 = K[0];
      for (let i = 1; i < K.length; i++) {
        if (vertex[i] || K[i] !== k0) run.push(X[i], Y[i]);   // 水陆边界仍按 12.5 m 采样，仅提交实际折点和边界
        if (K[i] !== k0 || i === K.length - 1) { if (run.length >= 4 && k0!==NEVER) pieces.push({p:new Float32Array(run),zone:k0}); run = [X[i], Y[i]]; k0 = K[i]; }
      }
      cuts.set(id,pieces);
    };
    for(let i=0;i<plan.ways.length;i++) {
      const w=plan.ways[i];
      if (!plan.duplicate.has(i) && !(city.roadGroups[w.g].flags&3)) split(w.p,i);
    }
    return plan.cuts=cuts;
  }

  // 道路两侧按切线交点收口。同层连续段共享斜切边，桥接地面处留出渐变距离。
  const rim=(cls,bridge)=>bridge ? .0036 : cls===0 ? .003 : cls===1 ? .0036 : cls===4 ? .0046 : .006;
  function endCuts(city) {
    const plan=geometry(city),ways=plan.ways,groups=city.roadGroups;
    if(plan.endCuts)return plan.endCuts;
    const cuts=new Float32Array(ways.length*2);
    // 对向半幅彼此很近时，逐条按原始文件顺序覆盖会让中间护栏在分段处换边。
    // 将同一路组、同一行驶方向的连续桥段归在一起，保持两侧的覆盖次序稳定。
    const decks=[],parent=new Map(),ports=[];
    function root(i) {
      let r=i;
      while(parent.has(r))r=parent.get(r);
      if(i!==r)parent.set(i,r);
      return r;
    }
    // NaN 表示真正的道路端口，有限值是连续段的半角正切。
    cuts.fill(NaN);
    const nodes=new Map();
    for(let i=0;i<ways.length;i++) {
      const w=ways[i],f=groups[w.g].flags,p=w.p;
      if(plan.duplicate.has(i) || (f&2) || p.length<4)continue;
      if(f&1)decks.push(i);
      for(let e=0;e<2;e++){
        const a=e?p.length-2:0,x=p[a],y=p[a+1],k=key(Math.round(x*512),Math.round(y*512));
        const first=nodes.get(k),id=i*2+e;
        if(first===undefined)nodes.set(k,id);
        else if(typeof first==='number')nodes.set(k,[first,id]);
        else first.push(id);
      }
    }
    for(const ids of nodes.values()) {
      if(typeof ids==='number' || ids.length>16)continue;
      for(const id of ids) {
        const w=ways[id>>1],g=groups[w.g],p=w.p;
        const e=id&1,a=e?p.length-2:0,b=e?a-2:2,x=p[a],y=p[a+1],dx=p[b]-x,dy=p[b+1]-y;
        let best=.48,continuation=-1;
        for(const jd of ids) {
          if(jd===id)continue;
          const v=ways[jd>>1],h=groups[v.g],q=v.p;
          const r=jd&1?q.length-2:0,s=jd&1?r-2:2;
          if(x!==q[r] || y!==q[r+1])continue;
          const ux=x-q[s],uy=y-q[s+1],d=Math.hypot(dx,dy)*Math.hypot(ux,uy),dot=dx*ux+dy*uy;
          if(!d)continue;
          // 汇入口只沿分流一侧打开护栏，转向越平缓，渐变距离越长。不同层的交叉不留口。
          if(g.flags===1 && h.flags===5 && Math.abs(dot)>.15*d){
            const side=(ux*dy-uy*dx)*(e?-1:1);
            const reach=dot>0 ? 5 : Math.min(52,Math.round(7*d/Math.max(1e-8,Math.abs(side))));
            ports.push([id,jd>>1,(side<0?128:192)+reach]);
          }
          // 仅在有第三条路臂、近似正交的城市平交口预留过街标线。记录横路的半宽（1/4 米）。
          if(ids.length>=3 && !g.flags && !h.flags && g.cls<=3 && h.cls<=3 &&
              Math.abs(dot)<.43*d && (id>>1)!==(jd>>1)){
            ports.push([id,jd>>1,Math.round(width(h.cls,0)*scale(v.one,0)*500),ids]);
          }
          if(((h.flags^g.flags)&5) || (!(g.flags&4) && (h.cls!==g.cls || !!v.one!==!!w.one)))continue;
          if(dot<=d*best)continue;
          best=dot/d;
          cuts[id]=(ux*dy-uy*dx)/(d+dot);
          continuation=jd;
        }
        if(continuation>=0 && (g.flags&1) && w.one && (continuation&1)!==e && w.g===ways[continuation>>1].g){
          const u=root(id>>1),v=root(continuation>>1);
          if(u!==v)parent.set(Math.max(u,v),Math.min(u,v));
        }
      }
    }
    decks.sort((a,b)=>root(a)-root(b)||a-b);
    return plan.endCuts={cuts,decks,ports};
  }

  // 随通车状态更新已有显隐纹理的 G/B 分量，不增加每帧查询和绘制批次。
  function markings(city,tex) {
    const plan=geometry(city),on=visible(city),cuts=partitions(city),joint=plan.junctions;
    if(!joint)return;
    for(const [end,j,code,arms] of endCuts(city).ports) {
      const i=end>>1;
      if(!on[i] || !on[j] || cuts.has(i) || cuts.has(j))continue;
      if(arms) {
        if(joint.length[i]<.16 || joint.length[j]<.055)continue;
        let junction=false;
        for(const arm of arms) {
          const k=arm>>1;
          if(k!==i && k!==j && on[k] && !cuts.has(k) && !city.roadGroups[plan.ways[k].g].flags){junction=true;break;}
        }
        if(!junction)continue;
      }
      const k=i*4+1+(end&1);
      if(!tex[k] || code>tex[k])tex[k]=code;
    }
  }
  // 桥梁按路缘、路面两遍压在地面路上，仍是平面画法；隧道保留虚线。
  function canvas(R,city,ctx,indices,streets,colors,px,lvl,dry,grounds) {
    const ways=geometry(city).ways,on=visible(city),cuts=partitions(city),paths=new Map();
    const shapes=[[2,'coll',1.7],[3,'art',2.3],[1,'exp',1.4],[4,'exp',3]];
    for (const i of indices) if (on[i]) {
      const w=ways[i],g=city.roadGroups[w.g],f=g.flags;
      const k=f&2?0:(f&1?10:0)+(f&4?1:g.cls)+(scale(w.one,f)<1?5:0);
      if (!paths.has(k)) paths.set(k,new Path2D());
      const parts=cuts.get(i);
      if (parts) {
        for(const p of parts) if(p.zone<0 || CM.DATA.reclaim?.[p.zone]?.year<=city.terrainYear) paths.get(k).addPath(R.featurePath(p,false));
      } else paths.get(k).addPath(R.featurePath(w,false));
    }
    ctx.lineCap='butt';ctx.lineJoin='round';
    function stroke(p,color,ww,wp) {
      if (!p) return;
      ctx.strokeStyle=color;ctx.lineWidth=Math.max(ww,px*wp);ctx.stroke(p);
    }
    function local(edge){
      ctx.save();
      if(dry)ctx.clip(dry,'evenodd');
      if(grounds)for(const mask of grounds)ctx.clip(mask,'evenodd');
      stroke(streets,edge?colors.localCase:colors.local,edge ? .036 : .03,edge ? 2 : 1.1);
      ctx.restore();
    }
    // 街道先铺侧石再铺行车面，避免在平交路口留下封边。桥面按道路等级覆盖下层。
    function draw(b,cls,c,pw,edge) {
      for (const side of [0,5]) {
        const shape=paths.get(b+cls+side);
        if(!shape)continue;
        const w=width(cls,cls===1?4:0)*scale(side,0);
        if(edge){
          stroke(shape,b?colors.bridgeCase:colors[c+'Case'],w+2*rim(cls,b),pw+.86);
        } else {
          stroke(shape,colors[c],w,pw);
          if(lvl>=32 && cls===4 && !side)stroke(shape,colors.expLine,0,1);
        }
      }
    }
    for(const edge of [true,false]){
      local(edge);
      for(const [cls,c,pw] of shapes)draw(0,cls,c,pw,edge);
    }
    for(const [cls,c,pw] of shapes) {
      draw(10,cls,c,pw,true);
      draw(10,cls,c,pw,false);
    }
    if (paths.has(0)) { ctx.setLineDash([.12,.08]); stroke(paths.get(0),colors.tunnel,.05,1.6); ctx.setLineDash([]); }
  }
  CM.RoadPlan={copies,geometry,endCuts,markings,rim,partitions,visible,width,scale,laneOffset,side,canvas};
})(window.CM);
