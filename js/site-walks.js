'use strict';
// 园路先定入口与主轴，再从各楼门前就近并入已走通的步道。只在建图时求解，不加入通勤图。
(function(api) {
  const {contains,near}=api.Land;
  const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
  function siteWalks(site,env,plots,rng) {
    const f=site.feature,s=f.site,{poly}=site,{roads,submerged,obstacles}=env;
    const [l,t,r,b]=f.bounds;
    const pitch=Math.max(5,Math.max(r-l,b-t)/118);
    const W=Math.ceil((r-l)/pitch)+2,H=Math.ceil((b-t)/pitch)+2,N=W*H;
    const pos=new Array(N),land=new Uint8Array(N),prev=new Int32Array(N),queue=new Int32Array(N);
    const green=f.kind==='park',campus=api.Estate.campus.has(s.style);
    const walkThrough=o=>o.kind==='street'||o.kind==='path';
    const valid=p=>contains(poly,p) && !obstacles.hit([p],1.6,walkThrough) && !submerged(p);
    let free=0;
    for (let j=1;j<H-1;j++) for(let i=1;i<W-1;i++) {
      const k=j*W+i;
      const p=pos[k]=[l+(i-.5)*pitch,t+(j-.5)*pitch];
      if (valid(p)) { land[k]=1;free++; }
    }
    if (!free) return;
    // 对外入口取最近街道一侧，另一端取相对方向较远的入口；路口和沿街院落共用一支步道。
    const center=[(l+r)*.5,(t+b)*.5],targets=[];
    for (const road of roads) {
      if (road.weight>=4) continue;
      const p=road.q;
      if (!targets.some(q=>dist(p,q)<28)) targets.push(p);
      if (targets.length>=18) break;
    }
    const edge=[];
    for(let i=0;i<N;i++) if (land[i] && (!land[i-1]||!land[i+1]||!land[i-W]||!land[i+W])) edge.push(i);
    function best(ids,score) {
      let index=-1,v=Infinity;
      for(const i of ids) {const d=score(pos[i]);if(d<v){index=i;v=d;}}
      return index;
    }
    const doors=[],entries=[];
    for (const plot of plots) {
      const [x,y,w,d,a]=plot,c=Math.cos(a*Math.PI/180),sn=Math.sin(a*Math.PI/180);
      const p=[x-sn*(d/2+6),y+c*(d/2+6)];
      const k=best(edge,q=>dist(p,q)*.65+dist(plot,q)*.35);
      if (k<0 || dist(plot,pos[k])>=Math.max(31,Math.hypot(w,d)*.65+pitch*1.6)) continue;
      doors.push(k);
      const dx=pos[k][0]-x,dy=pos[k][1]-y;
      const u=Math.max(-w/2,Math.min(w/2,c*dx+sn*dy)),v=Math.max(-d/2,Math.min(d/2,c*dy-sn*dx));
      const door=[x+c*u-sn*v,y+sn*u+c*v];
      if (!obstacles.hit([door,pos[k]],1,o=>o.id===plot || walkThrough(o))) entries.push({door,k});
    }
    const bias=doors.length?pos[doors[0]]:center;
    const street=p=>targets.length?Math.min(...targets.map(q=>dist(p,q))):Math.abs(p[1]-b);
    // 院门落到道路边缘。保留既有道路交点，只有清空的窄通道可伸过用地红线。
    const entrances=new Map();
    for (const i of edge) {
      const p=pos[i];let cost=Infinity,stop=null;
      for(const source of obstacles.nearby([p[0]-25,p[1]-25,p[0]+25,p[1]+25])) {
        const road=source.road;
        if (!road || road.weight>=4 || !road.access) continue;
        const {a,b}=road,dx=b[0]-a[0],dy=b[1]-a[1];
        const t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)));
        const x=a[0]+dx*t,y=a[1]+dy*t,d=Math.hypot(x-p[0],y-p[1]);
        const gap=d-(road.pad-3);
        if (gap<-.2 || gap>24 || gap>=cost) continue;
        const end=[p[0]+(x-p[0])*(gap+.6)/(d||1),p[1]+(y-p[1])*(gap+.6)/(d||1)];
        if (submerged(end) || obstacles.hit([p,end],1,o=>o===road.source || walkThrough(o)))continue;
        cost=gap; stop=end;
      }
      if(stop) entrances.set(i,stop);
    }
    const gate=best(entrances.size?entrances.keys():edge,p=>street(p)+dist(p,bias)*.09);
    const end=best(entrances.size>1?entrances.keys():edge,p=>street(p)*.33-dist(p,pos[gate]));
    const gateways=new Set([gate]);
    const order=[1,W,-1,-W,W+1,W-1,1-W,-1-W],network=new Set([gate]);
    function segment(a,b) {
      if (obstacles.hit([a,b],1.15,walkThrough)) return false;
      const n=Math.ceil(dist(a,b)/Math.min(pitch,8));
      for(let i=1;i<n;i++) if(!contains(poly,[a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n]))return false;
      return true;
    }
    // 每条支路只搜索到首个可接入点。最短通路沿已有园路汇合，折点抽稀后做小幅圆滑。
    function connect(start) {
      if (start<0 || network.has(start)) return;
      prev.fill(0);prev[start]=-1;
      let n=1,k=0,found=-1;
      queue[0]=start;
      while(k<n && found<0) {
        const i=queue[k++];
        for (let j=0;j<8;j++) {
          const next=i+order[j];
          if (!land[next] || prev[next]) continue;
          if (j>3 && (!land[i+(j<6?W:-W)] || !land[i+(j%2?-1:1)])) continue;
          prev[next]=i;
          if (network.has(next)) {found=next;break;}
          queue[n++]=next;
        }
      }
      if (found<0) {
        // 被穿行主路或河涌隔开时，本片楼群单独开门，不跨越障碍物。
        found=best(queue.subarray(0,n),p=>street(p)+dist(pos[start],p)*.05);
        let cost=Infinity;
        for(let i=0;i<n;i++) if(entrances.has(queue[i])){
          const j=queue[i],s=dist(pos[j],pos[start]);
          if (s<cost) {found=j;cost=s;}
        }
        if(found<0) return;
        gateways.add(found);network.add(found);
        if(found===start)return;
      }
      const run=[];
      for(let i=found;i>=0;i=prev[i])run.push(i);
      const nodes=[pos[run[0]]],ids=[found];
      for(let i=0;i<run.length-1;) {
        let j=Math.min(run.length-1,i+Math.max(4,Math.floor(90/pitch)));
        while (j>i && !segment(pos[run[i]],pos[run[j]])) j--;
        if (j===i) return;
        ids.push(run[j]);
        nodes.push(pos[run[j]]);i=j;
      }
      const path=[nodes[0]];
      for(let j=1;j<nodes.length;j++) {
        const a=nodes[j-1],b=nodes[j],len=dist(a,b);
        if (len>26) {
          const bend=(rng()-.5)*Math.min(10,len*.19)/len;
          const x=(a[0]+b[0])*.5-(b[1]-a[1])*bend,y=(a[1]+b[1])*.5+(b[0]-a[0])*bend;
          const mid=[x,y];
          if (segment(a,mid)&&segment(mid,b)) path.push(mid);
        }
        path.push(b);
      }
      // 只共享实际折线上的点，避免把寻路时绕过的旧格子误当作路口。
      for(let j=1;j<path.length;j++){
        const a=path[j-1],b=path[j];
        obstacles.reserve(null,'path',[a,b],3.6);
        const n=Math.ceil(dist(a,b)/pitch);
        for(let i=1;i<n;i++) {
          const p=[a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n];
          const v=Math.round((p[0]-l)/pitch+.5)+W*Math.round((p[1]-t)/pitch+.5);
          if (land[v] && !network.has(v)) {pos[v]=p;network.add(v);}
        }
      }
      for(const i of ids) network.add(i);
      s.paths.push(path);
    }
    if (doors.length) connect(doors[0]);
    function entry(i) {
      if(i<0 || [...gateways].some(k=>dist(pos[k],pos[i])<Math.min(115,Math.max(r-l,b-t)*.22)))return;
      connect(i);
      if(network.has(i) && entrances.has(i))gateways.add(i);
    }
    if (green || campus || plots.length>=3) entry(end);
    if (green || campus) {
      for(const side of [-1,1]) entry(best(entrances.size>2?entrances.keys():edge,p=>side*p[0]+Math.abs(p[1]-center[1])*.38));
    }
    s.trunks=s.paths.length;
    doors.sort((a,b)=>dist(pos[a],bias)-dist(pos[b],bias));
    for (const k of doors) connect(k);
    for (const {k,door} of entries) if(network.has(k) && dist(pos[k],door)>.55) {
      s.paths.push([door,pos[k]]);
      obstacles.reserve(null,'path',[door,pos[k]],2);
    }
    for(const k of gateways) if(entrances.has(k) && network.has(k)) {
      const stop=entrances.get(k),p=pos[k];
      site.gates.push({p,stop});
      obstacles.reserve(null,'path',[p,stop],2);
    }
    // 保留运动场、庭院与步道净空。园内树木交给普通地块的合批与远近细节切换。
    const count=Math.min(520,Math.round(free*pitch*pitch/(green?1300:campus?2100:3500)));
    const trees=site.trees=[];
    for(let trial=0;trial<count*6 && trees.length<count;trial++){
      const k=Math.floor(rng()*N);
      if(!land[k]) continue;
      const [x,y]=pos[k],p=[x+pitch*(rng()-.5),y+pitch*(rng()-.5)];
      if(!contains(poly,p) || near(poly,p,4) || obstacles.hit([p],5.5) || submerged(p)) continue;
      obstacles.reserve(null,'tree',[p],6.5);
      trees.push(p);
    }
  }
  api.siteWalks=siteWalks;
})(window.CM.NativeMap);
