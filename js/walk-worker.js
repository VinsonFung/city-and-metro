'use strict';
// 普通地图近景步道。主线程给出已开通的路、当年的楼基和地块边界，在分片内计算院路。
// 仅保留任务内的几何，线程不持有城市、存档或模拟对象。
self.window=self;
self.CM={NativeMap:{}};
importScripts('native-mesh.js','native-parcels.js');
// 近景步道与楼宇沿用同一坐标和占地索引。多源寻路只在分片第一次进入近景时执行。
// 结果用于街坊内部的步行接入，不把每栋楼增添到全城每月求解的出行图里。
(function (api) {
  const {intersects,box}=api.Land;
  const mix=(a,b,k)=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k];
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  // 先排小区内部的步道。墙面中心垂直出门，落到相邻两排楼之间的通道。
  // 候选通道只沿真实街坊的局部轴线生成，按服务楼栋数、距离和楼门朝向择优保留。
  function courtRows(job,lots,clear,connect) {
    const rows=new Map(),layouts=new Map(job.layouts.map(q=>[q.blockId,q]));
    for (const lot of lots) {
      if (lot.walk) continue;
      const {col,row}=lot;
      const {c,s,l,t,pitchU,pitchV,shifts,cutsU,cutsV}=layouts.get(lot.block);
      for (const vertical of [false,true]) for (const sign of [-1,1]) {
        const dx=vertical?-s:c,dy=vertical?c:s;
        const i=col+(sign<0?1:0),j=row+(sign>0?1:0);
        const edge=vertical?-(l+pitchU*(i+shifts[row]+cutsU[i])):t+pitchV*(j+cutsV[j]);
        let door,p,best=0;
        for (let i=0;i<4;i++) {
          const q=mix(lot.poly[i],lot.poly[(i+1)%4],.5);
          const dot=sign*((q[1]-lot.y)*dx-(q[0]-lot.x)*dy)/dist(q,[lot.x,lot.y]);
          if (dot>best) {door=i;p=q;best=dot;}
        }
        const k=(edge-(p[1]*dx-p[0]*dy))*sign;
        if (k<2.1 || k>42 || best<.96) continue;
        const stop=mix(p,[lot.x,lot.y],-k/(best*dist(p,[lot.x,lot.y])));
        if (!clear(p,stop,lot)) continue;
        const key=lot.block+'/'+(vertical?'u':'v')+Math.round(edge*1000);
        let list=rows.get(key);
        if (!list) rows.set(key,list={dx,dy,edge,links:[]});
        list.links.push({lot,door,p,stop,along:stop[0]*dx+stop[1]*dy,d:k});
      }
    }
    const options=[];
    function offer(axis,links) {
      if (links.length<2) return;
      const len=links.at(-1).along-links[0].along;
      const cost=links.reduce((x,q)=>x+q.d+((q.door%2)?3:0),0);
      options.push({axis,links,score:links.length*32-(cost+len*.2)/links.length});
    }
    for (const axis of rows.values()) {
      const {links}=axis;
      if (links.length<2) continue;
      links.sort((a,b)=>a.along-b.along);
      let part=[];
      for (const q of links) {
        const prev=part.at(-1);
        if (prev && (q.along-prev.along>88 || q.along-part[0].along>202 ||
            !clear(prev.stop,q.stop,null,null,1.53))) {
          offer(axis,part);part=[];
        }
        part.push(q);
      }
      offer(axis,part);
    }
    options.sort((a,b)=>b.score-a.score);
    for (const {axis,links} of options) {
      let part=[];
      for (const q of links) {
        if (q.lot.walk) continue;
        if (part.length && q.along-part.at(-1).along>91) {
          if (part.length>=2) connect(axis,part);
          part=[];
        }
        part.push(q);
      }
      if (part.length>=2) connect(axis,part);
    }
  }

  function paths(plan,job,apron=175) {
    const lots=job.lots,{map}=plan.graph,S=4;
    const walks=job.walks??=[],lanes=job.lanes??=[];
    if (lots.length===walks.length) return walks;
    const l=Math.max(0,job.x-apron),t=Math.max(0,job.y-apron);
    const r=Math.min(map.width,job.x+plan.span+apron),b=Math.min(map.height,job.y+plan.span+apron);
    const area=[l,t,r,b];
    const W=Math.ceil((r-l)/S)+2,H=Math.ceil((b-t)/S)+2,N=W*H;
    const index=(x,y)=>Math.floor((x-l)/S)+1+(Math.floor((y-t)/S)+1)*W;
    const point=i=>[l+(i%W-.5)*S,t+(Math.floor(i/W)-.5)*S];
    const parent=new Int32Array(N),queue=new Int32Array(N),steps=new Uint16Array(N);
    const exits=new Map();
    let end=0;
    parent.fill(-1,0,W);parent.fill(-1,N-W);
    for (let y=W;y<N-W;y+=W) parent[y]=parent[y+W-1]=-1;
    // 扫描填实建筑和水域，沿边缘留出净宽。最终线段还要按原始浮点轮廓复核。
    function block(it) {
      const p=it.poly,padM=1.62;
      const xs=[];
      const y0=Math.max(1,Math.floor((it.bounds[1]-t-padM)/S)+1);
      const y1=Math.min(H-2,Math.ceil((it.bounds[3]-t+padM)/S)+1);
      for (let row=y0;row<=y1;row++) {
        const y=t+(row-.5)*S;
        xs.length=0;
        for (let j=0,k=p.length-1;j<p.length;k=j++) {
          const a=p[k],c=p[j],dy=c[1]-a[1],dx=c[0]-a[0];
          if ((a[1]>y)!==(c[1]>y)) xs.push(a[0]+(y-a[1])*dx/dy);
          if (y<Math.min(a[1],c[1])-padM || y>Math.max(a[1],c[1])+padM) continue;
          const u=dy>0?(y-padM-a[1])/dy:dy<0?(y+padM-a[1])/dy:0;
          const v=dy>0?(y+padM-a[1])/dy:dy<0?(y-padM-a[1])/dy:1;
          const a0=a[0]+Math.max(0,u)*dx,b0=a[0]+Math.min(1,v)*dx;
          span(row,Math.min(a0,b0)-padM,Math.max(a0,b0)+padM);
        }
        if (xs.length>2) xs.sort((x,y)=>x-y);
        for (let j=1;j<xs.length;j+=2) span(row,Math.min(xs[j-1],xs[j]),Math.max(xs[j-1],xs[j]));
      }
    }
    function span(row,x0,x1) {
      const lo=Math.max(1,Math.ceil((x0-l)/S+.5)),hi=Math.min(W-2,Math.floor((x1-l)/S+.5));
      if (lo<=hi) parent.fill(-1,row*W+lo,row*W+hi+1);
    }
    for (const it of plan.space.nearby(area)) block(it);
    function seed(q,a,road,site) {
      if (a[0]<l || a[1]<t || a[0]>=r || a[1]>=b) return;
      const pos=index(...a);
      if (parent[pos]!==0) return;
      parent[pos]=pos;queue[end++]=pos;
      exits.set(pos,{q,road,site,a});
    }
    for (const f of map.query(area,plan.graph.year)) {
      const e=plan.graph.edges.get(f.id);
      if (!e || f.kind!=='road'||f.line.cls>=4||e.outer-e.inner<1.5) continue;
      for (let j=1;j<e.rows.length;j++) {
        const a=e.rows[j-1],z=e.rows[j];
        if (!intersects(area,box([a.p,z.p],e.outer+5))) continue;
        for (const sign of [-1,1]) {
          const curb=e.outer-.64;
          const c=api.side(a,sign*curb),d=api.side(z,sign*curb);
          const u=api.side(a,sign*(e.outer+3.9)),v=api.side(z,sign*(e.outer+3.9));
          const n=Math.max(1,Math.ceil(dist(c,d)/4));
          for (let i=0;i<n;i++) {
            const k=(i+.5)/n;
            seed(mix(c,d,k),mix(u,v,k),e.id);
          }
        }
      }
    }
    // 同时从两侧人行道向街坊内部扩展，禁止贴角斜穿。
    const offsets=[1,-1,W,-W,W+1,W-1,1-W,-1-W];
    for (let head=0;head<end;head++) {
      const pos=queue[head];
      for (let j=0;j<8;j++) {
        const to=pos+offsets[j];
        if (parent[to]!==0) continue;
        if (j>=4 && (parent[pos+(j%2?-1:1)]<0 || parent[pos+(j<6?W:-W)]<0)) continue;
        parent[to]=pos;steps[to]=steps[pos]+1;queue[end++]=to;
      }
    }
    const junctions=new Map();
    function clear(a,b,lot,road,width=1.02) {
      if (b[0]<.1 || b[1]<.1 || b[0]>map.width-.1 || b[1]>map.height-.1) return false;
      if (lot && (b[0]-a[0])*(a[0]-lot.x)+(b[1]-a[1])*(a[1]-lot.y)<.01) return false;
      const line=[a,b];
      return !plan.space.hit(line,width,it=>it.id===lot?.id||it.id===road);
    }
    // 以楼排为骨架，在可用净宽内放松院路。端点及切线固定，避免小幅抖动或读档后漂移。
    // 每次变形按整条弧线复核，拥挤处先减弱弧度，再尝试换边，最后才保留直线。
    function soften(w,lot,links) {
      const seed=api.Land.random('paths/'+w.id);
      const result=[w.ps[0]],width=w.width*.5;
      for (let j=1;j<w.ps.length;j++) {
        const a=w.ps[j-1],b=w.ps[j],len=dist(a,b);
        if (len<(lot?11:17) || seed()<(lot?.44:.11)) {result.push(b);continue;}
        const dx=(b[0]-a[0])/len,dy=(b[1]-a[1])/len;
        const count=Math.min(32,Math.max(6,Math.ceil(len/5)));
        const amp=(seed()<.5?-1:1)*(.59+.41*seed())*Math.min(lot?2.1:w.green?9.4:6.1,len*(lot?.094:.124));
        const bend=len>64 && seed()<.64,skew=(seed()-.5)*1.25;
        let accepted;
        for (const scale of [1,-.82,.43]) {
          const ps=[a];
          for (let k=1;k<=count;k++) {
            const t=k/count,phase=Math.PI*t;
            const u=lot?Math.max(0,(t-.18)/.82):t;
            const fade=Math.sin(u*Math.PI);
            const shift=scale*amp*fade*(bend?Math.sin(2*phase):fade*(1+skew*(t-.5)));
            const v=k===count?b:[a[0]+dx*t*len-dy*shift,a[1]+dy*t*len+dx*shift];
            if (!clear(ps.at(-1),v,k===1?lot:null,k===count&&j===w.ps.length-1?w.road:null,width+.04)) break;
            ps.push(v);
          }
          if (ps.length!==count+1) continue;
          if (links && links.some(q=>{
            const stop=along(ps,q.stop);
            return dist(q.p,stop)<2.3 || !clear(q.p,stop,q.lot);
          })) continue;
          accepted=ps;break;
        }
        if (accepted) result.push(...accepted.slice(1));else result.push(b);
      }
      w.ps=result;
    }
    // 门前支路按原投影比例落在弯曲后的主路上。主路按等间隔采样，插值后没有断头。
    function along(ps,q) {
      const a=ps[0],b=ps.at(-1),dx=b[0]-a[0],dy=b[1]-a[1];
      const t=((q[0]-a[0])*dx+(q[1]-a[1])*dy)/(dx*dx+dy*dy||1);
      const f=Math.max(0,Math.min(1,t))*(ps.length-1);
      const k=Math.min(ps.length-2,Math.floor(f));
      return mix(ps[k],ps[k+1],f-k);
    }

    // 从院路出口到市政步道，先试顺着楼排折转的短路线。遇到障碍时沿可达网格绕行，
    // 保留与建筑平行的路段，最后只在拐角很小的范围内做圆角过渡。
    function way(start,axis,link=true) {
      const {p,idx,porch}=start;
      const raw=[porch||p];
      let exit;
      for (let j=idx;;j=parent[j]) {
        if (link && steps[j]>2) {
          exit=junctions.get(j);
          if (!exit && steps[j]>5 && raw.length%2) {
            for (const delta of offsets) {
              exit=junctions.get(j+delta)||junctions.get(j+2*delta);
              if (exit) break;
            }
          }
          if (exit && exit.remaining<steps[j]*S*1.5+25) break;
        }
        raw.push(point(j));
        if (parent[j]===j) {exit=exits.get(j);break;}
      }
      const {road,q,to,site}=exit;
      const {dx,dy}=axis;
      raw.push(q);
      const ps=porch?[p,porch]:[p];
      const faces=(v,last)=>!last||!road||(v[0]-q[0])*(exit.a[0]-q[0])+(v[1]-q[1])*(exit.a[1]-q[1])>0;
      for (let a=0;a<raw.length-1;) {
        let k=raw.length-1,turn=null;
        const u=raw[a];
        while (k>a) {
          const last=k===raw.length-1,v=raw[k];
          const x=v[0]-u[0],y=v[1]-u[1],du=x*dx+y*dy,dv=y*dx-x*dy;
          const end=last?road:null;
          const bend=Math.min(Math.abs(du),Math.abs(dv))>3.8 && Math.hypot(x,y)>14;
          if (bend) {
            const along=[u[0]+dx*du,u[1]+dy*du],across=[u[0]-dy*dv,u[1]+dx*dv];
            const candidates=Math.abs(du)>Math.abs(dv)?[along,across]:[across,along];
            for (const z of candidates) {
              if (!faces(z,last) || !clear(u,z) || !clear(z,v,null,end)) continue;
              turn=z;break;
            }
            if (turn) break;
          }
          if (faces(u,last) && clear(u,v,null,end) && (k-a<=4||!bend)) break;
          k=a+Math.floor((k-a)*.66);
        }
        if (k===a) return to && link?way(start,axis,false):null;
        if (turn) ps.push(turn);
        if (dist(ps.at(-1),raw[k])>.04) ps.push(raw[k]);
        a=k;
      }
      if (ps.length<2) return;
      // 删除背靠背的小折返，短切只在完整退界内做。
      for (let i=1;i<ps.length-1;) {
        const a=ps[i-1],b=ps[i],c=ps[i+1],ab=dist(a,b),bc=dist(b,c);
        const cos=((b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1]))/(ab*bc);
        if (i===1 && porch) {
          if (cos<-.55) return;
          i++;continue;
        }
        if ((cos<-.45||cos>.996||Math.min(ab,bc)<1.1) && clear(a,c,null,i===ps.length-2?road:null)) {
          ps.splice(i,1);continue;
        }
        i++;
      }
      const smooth=[p];
      for (let i=1;i<ps.length-1;i++) {
        const a=ps[i-1],b=ps[i],c=ps[i+1],ab=dist(a,b),bc=dist(b,c);
        const radius=Math.min(ab*.32,bc*.32,4.8);
        if (radius>.9) {
          const u=mix(b,a,radius/ab),v=mix(b,c,radius/bc),m=mix(b,mix(u,v,.5),.5);
          if (clear(u,m) && clear(m,v)) {smooth.push(u,m,v);continue;}
        }
        smooth.push(b);
      }
      smooth.push(ps.at(-1));
      return {ps:smooth,road,to,site,remaining:exit.remaining||0};
    }

    // 只有已接通的主路才能向其他楼栋提供接入，不允许相互指向形成孤立闭环。
    function trunk(w,links) {
      // 入口仅在窄缝中收窄到支路宽度，不能把较宽的铺装压到楼角上。
      if (w.width<3) for (let i=1;i<w.ps.length;i++) {
        if (!clear(w.ps[i-1],w.ps[i],null,i===w.ps.length-1?w.road:null,w.width*.5)) {w.width=2.02;break;}
      }
      soften(w,null,links);
      lanes.push(w);
      let remaining=w.remaining||0;
      for (let j=w.ps.length-1;j>0;j--) {
        const a=w.ps[j-1],b=w.ps[j],d=dist(a,b);
        for (let i=0;i<d;i+=1.8) {
          const q=mix(a,b,i/d),key=index(...q);
          const left=remaining+d-i;
          if (!junctions.has(key)||junctions.get(key).remaining>left) junctions.set(key,{q,to:w.id,remaining:left});
        }
        remaining+=d;
      }
      return remaining;
    }
    function assign(lot,door,walk) {
      const w={...walk,id:lot.id,door};
      soften(w,lot);
      lot.walk=w;lot.door=door;walks.push(w);
    }
    function gate(axis,links) {
      const first=links[0].stop,last=links.at(-1).stop;
      const choices=[];
      for (const frac of [0,1,.5,.25,.75]) {
        const p=mix(first,last,frac);
        if (p[0]<l||p[1]<t||p[0]>=r||p[1]>=b) continue;
        const idx=index(...p);
        if (parent[idx]<=0 || steps[idx]>142) continue;
        choices.push({p,idx,score:steps[idx]*S+(frac===0||frac===1?0:7)});
      }
      choices.sort((a,b)=>a.score-b.score);
      for (const start of choices) {
        const result=way(start,axis);
        if (!result) continue;
        // 如果出入口顺着院路走了一段，先剪掉共线部分。不能在同一位置铺两条路。
        const path=result.ps,z=path[1],u=path[0],dx=z[0]-u[0],dy=z[1]-u[1];
        if (Math.abs(dx*axis.dy-dy*axis.dx)<.018) {
          const target=dx*axis.dx+dy*axis.dy<0?first:last;
          if (dist(u,target)>1) {
            if (dist(u,target)<dist(u,z)) path[0]=target;
            else if (path.length>2) path.shift();
          }
        }
        start.p=path[0];
        const key=links[0].lot.id;
        const exit={...result,id:'exit-'+key,width:2.52};
        const remaining=trunk(exit);
        const a=dist(start.p,first),b=dist(start.p,last);
        // 分开记录门两侧的主路，保证每条支路沿父路能一直追溯到同岸街道。
        const halves=[];
        const sideOf=q=>q.along<=start.p[0]*axis.dx+start.p[1]*axis.dy?0:1;
        for (const [i,d] of [a,b].entries()) {
          const end=i?last:first;
          if (d<.2) {halves.push(null);continue;}
          const id='lane-'+i+'-'+key;
          const green=links.some(q=>q.lot.use==='home'||q.lot.use==='village'||q.lot.use==='civic');
          const half={id,to:exit.id,ps:[end,start.p],width:3.04,green,remaining};
          trunk(half,links.filter(q=>sideOf(q)===i));
          halves.push(half);
        }
        for (const q of links) {
          const half=halves[sideOf(q)];
          const stop=half?along(half.ps,q.stop):start.p;
          assign(q.lot,q.door,{ps:[q.p,stop],to:half?.id||exit.id,width:1.94});
        }
        return;
      }
    }
    courtRows(job,lots,clear,gate);
    const requests=[];
    for (const lot of lots) {
      if (lot.walk) continue;
      const choices=[];
      for (let door=0;door<4;door++) {
        const p=mix(lot.poly[door],lot.poly[(door+1)%4],.5);
        const d=dist([lot.x,lot.y],p);
        const nx=(p[0]-lot.x)/d,ny=(p[1]-lot.y)/d;
        for (const u of [3.8,6.2,8.6]) {
          const x=p[0]+u*nx,y=p[1]+u*ny;
          if (x<l || x>=r || y<t || y>=b) break;
          const idx=index(x,y);
          if (parent[idx]<=0 || steps[idx]>142) continue;
          const porch=[x,y];
          if (!clear(p,porch,lot)) continue;
          choices.push({door,lot,p,idx,porch,score:steps[idx]*S+u+(door%2?2:0)});
          break;
        }
      }
      choices.sort((a,b)=>a.score-b.score);
      requests.push({lot,choices,d:choices[0]?.score||0});
    }
    requests.sort((a,b)=>b.d-a.d);
    for (const {lot,choices} of requests) {
      const axis={dx:Math.cos(lot.angle),dy:Math.sin(lot.angle)};
      for (const start of choices) {
        const result=way(start,axis);
        if (!result) continue;
        if (result.ps.length>2) {
          const exit={...result,ps:result.ps.slice(1),id:'approach-'+lot.id,width:2.22};
          trunk(exit);
          assign(lot,start.door,{ps:result.ps.slice(0,2),to:exit.id,width:1.92});
        } else assign(lot,start.door,{...result,width:2.02});
        break;
      }
    }
    const indexWalk=plan.footways??=api.Land.space();
    for (const w of [...walks,...lanes]) {
      for (let i=1;i<w.ps.length;i++) indexWalk.reserve(w.id,'walk',[w.ps[i-1],w.ps[i]],w.width/2+.32);
    }
    return walks;
  }
  api.access=paths;
})(self.CM.NativeMap);

(function(api){
  const {rect}=api.Mesh,{space}=api.Land;
  api.side=(row,d)=>[row.p[0]+row.n[0]*d,row.p[1]+row.n[1]*d,0];

  // 沿附近楼群的主方向找门前可共用的通道。只把朝向、间距兼容的门归到一起。
  // 具体弯曲、碰撞复核和通往街道的出口由 access 统一处理。
  function fronts(lots){
    const groups=new Map(),quarter=Math.PI*.5;
    for(const lot of lots){
      const a=Math.round(lot.angle/quarter*18);
      const i=((a%18)+18)%18;
      if(!groups.has(i))groups.set(i,[]);
      groups.get(i).push(lot);
      lot.block=i;
    }
    const layouts=[];
    for(const [blockId,items] of groups){
      const angle=quarter*blockId/18,c=Math.cos(angle),s=Math.sin(angle);
      // 在旋转坐标中聚类。中心间的空隙比规则方格更能反映真实的楼排节奏。
      function axis(dx,dy,key){
        const runs=[];
        for(const lot of items.slice().sort((p,q)=>(p.x-q.x)*dx+(p.y-q.y)*dy)){
          const center=lot.x*dx+lot.y*dy;
          const radius=Math.max(...lot.poly.map(p=>p[0]*dx+p[1]*dy))-center;
          let r=runs.at(-1);
          if(!r || center-r.center>Math.min(14,radius+3)){
            r={center,lo:Infinity,hi:-Infinity};runs.push(r);
          }
          lot[key]=runs.length-1;
          r.lo=Math.min(r.lo,center-radius);r.hi=Math.max(r.hi,center+radius);
        }
        const cut=[runs[0].lo-9];
        for(let i=1;i<runs.length;i++)cut.push((runs[i-1].hi+runs[i].lo)*.5);
        cut.push(runs.at(-1).hi+9);
        return cut.map((v,i)=>v-i);
      }
      const cutsU=axis(c,s,'col'),cutsV=axis(-s,c,'row');
      layouts.push({blockId,c,s,l:0,t:0,pitchU:1,pitchV:1,cutsU,cutsV,shifts:new Float32Array(cutsV.length)});
    }
    return layouts;
  }

  // 四米网格容不下很短的门前铺地时，直接向人行道或已接通的院路作垂足。
  // 检查整段与楼墙、地铁、水域的净距，只补接同侧的小缺口。
  function entrances(plan,job,lots){
    const {space:index,footways}=plan;
    for(const lot of lots){
      if(lot.walk)continue;
      let best;
      for(let door=0;door<4;door++){
        const a=lot.poly[door],b=lot.poly[(door+1)%4];
        for(const f of [.5,.24,.76]){
          const x=a[0]+(b[0]-a[0])*f,y=a[1]+(b[1]-a[1])*f;
          const region=[x-38,y-38,x+38,y+38];
          function test(p,q,outer,id,isWalk){
            const dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);
            if(len<.2)return;
            const t=Math.max(0,Math.min(1,((x-p[0])*dx+(y-p[1])*dy)/(len*len)));
            const ex=p[0]+dx*t,ey=p[1]+dy*t;
            const u=ex-x,v=ey-y,d=Math.hypot(u,v);
            const end=d-outer;
            if(end<.35 || end>29 || (b[0]-a[0])*v-(b[1]-a[1])*u>=-.25*d*Math.hypot(a[0]-b[0],a[1]-b[1]))return;
            const score=end+Math.abs(f-.5)*6;
            if(best && score>=best.score)return;
            const ps=[[x,y],[x+u*end/d,y+v*end/d]];
            if(index.hit(ps,.85,it=>it.id===lot.id || it.id===id))return;
            best={score,ps,door,target:isWalk?{to:id}:{road:id}};
          }
          for(const o of index.nearby(region)){
            const e=plan.graph.edges.get(o.id);
            if(e)test(e.rows[0].p,e.rows[1].p,e.outer-.65,e.id,false);
          }
          for(const o of footways.nearby(region))test(o.poly[0],o.poly[1],0,o.id,true);
          if(best && best.score<6)break;
        }
      }
      if(!best)continue;
      const {ps,door,target}=best;
      lot.walk={id:lot.id,door,ps,width:1.74,...target};
      job.walks.push(lot.walk);
      footways.reserve(lot.id,'walk',ps,1.19);
    }
  }

  function district(input){
    const {x,y,span,width,height,buildings,barriers,lines,key}=input;
    const inside=(u,v,pad=0)=>u>=x+pad && v>=y+pad && u<x+span-pad && v<y+span-pad;
    const index=space(),edges=new Map(),features=[],lots=[];
    for(const [id,u,v,w,d,angle,use] of buildings){
      const poly=rect(u,v,w,d,angle);
      index.reserve(id,'building',poly);
      if(inside(u,v))lots.push({id,x:u,y:v,poly,angle,use});
    }
    const result={key,walks:[],total:lots.length,connected:0};
    if(!lots.length)return result;
    for(const poly of barriers)index.reserve('area','landmark',poly);
    let serial=0;
    for(const [ax,ay,bx,by,half,walk] of lines){
      const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
      if(len<.01)continue;
      const id='s'+serial++,n=[-dy/len,dx/len];
      const outer=walk||half;
      const poly=rect((ax+bx)/2,(ay+by)/2,len+.18,outer*2,Math.atan2(dy,dx));
      index.reserve(id,'road',poly);
      if(!walk)continue;
      const rows=[{p:[ax,ay,0],n},{p:[bx,by,0],n}];
      edges.set(id,{id,rows,inner:outer-1.85,outer});
      features.push({id,kind:'road',line:{cls:2}});
    }
    const graph={map:{width,height,query:()=>features},edges};
    const plan={span,graph,space:index};
    const job={x,y,lots,layouts:fronts(lots)};
    if(features.length){
      const walks=api.access(plan,job);
      if(walks.length<lots.length)entrances(plan,job,lots);
      result.connected=walks.length;
      for(const w of [...job.lanes,...walks])result.walks.push([w.ps,w.width]);
    }
    return result;
  }
  self.onmessage=({data})=>self.postMessage(district(data));
})(self.CM.NativeMap);
