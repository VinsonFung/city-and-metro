'use strict';
// 普通地图的住区细节。按相机附近 750 米分片借用现有的楼基、道路和水岸，交给后台编排。
// 这里的通道不写入月结和通勤图。分析图层、地下和远景共用原有地表。
(function(CM){
  const api=CM.NativeMap,C=250,N=3,side=C*N;
  const id=(i,j)=>i*4096+j;
  const xy=key=>[Math.floor(key/4096)*N,(key%4096)*N];

  // 只把当前分片及一圈邻居的平面几何发给线程。建筑按真实旋转中心占地，跨片取同一份轮廓。
  function gather(R,key,metro){
    const city=R.game.city,{W,H}=city,[x,y]=xy(key),plan=CM.RoadPlan.geometry(city);
    const buildings=[],lines=[],barriers=[],visited=new Set(),sites=new Set(),LU=CM.LU;
    const bounds=[x*C-190,y*C-190,(x+N)*C+190,(y+N)*C+190];
    for(let j=Math.max(0,y-1);j<Math.min(y+N+1,H);j++)for(let i=Math.max(0,x-1);i<Math.min(x+N+1,W);i++){
      const cell=j*W+i,blocks=R.cellBuildings(cell);
      let serial=0;
      for(const b of blocks||[]){
        const [l,t,r,d,,use,angle]=b;
        const cls=use===LU.IND?'works':use===LU.COM?'office':use===LU.INST?'civic':use===LU.RURAL?'village':'home';
        buildings.push(['b'+cell+'-'+serial++,C*(i+(l+r)/2),C*(j+(t+d)/2),C*(r-l),C*(d-t),angle||0,cls]);
      }
      const grounds=R._facm?.plots?.cells.get(cell);
      if(grounds)for(const f of grounds)sites.add(f);
      if(!grounds && !blocks && (R._facm?.cells.has(cell) || R.isLmCenter(cell))) {
        barriers.push(api.Mesh.rect((i+.5)*C,(j+.5)*C,C,C));
      }
      for(const a of R.bldSegs(city,i,j)){
        const {ax,ay,bx,by,wi}=a;
        const tag=ax+'/'+ay+'/'+bx+'/'+by+'/'+a.hw+'/'+a.st;
        if(visited.has(tag))continue;
        visited.add(tag);
        let walk=0,half=a.hw*C;
        if(a.st && wi>=0){
          const w=plan.ways[wi],g=city.roadGroups[w.g];
          const width=CM.RoadPlan.width(g.cls,g.flags)*CM.RoadPlan.scale(w.one,g.flags)*C*.5;
          if(!(g.flags&7) && g.cls<4)walk=width+1.35;
          else half=Math.max(half,width+1.4);
        }else if(a.st){
          const c=city.cellAt((ax+bx)/2,(ay+by)/2);
          if(c<0 || !city.street[c] || city.lu[c]===LU.PARK)continue;
          walk=4.5;
        }
        lines.push([ax*C,ay*C,bx*C,by*C,half,walk]);
      }
    }
    for(const f of sites){
      barriers.push(f.poly);
      for(const g of f.gates)lines.push([g.p[0],g.p[1],g.stop[0],g.stop[1],2.7,0]);
    }
    for(const f of metro.nearby(bounds)){
      if(f.poly.length===2){
        const [a,b]=f.poly;
        lines.push([a[0],a[1],b[0],b[1],f.pad,0]);
      }else barriers.push(f.poly);
    }
    return {key,x:x*C,y:y*C,width:W*C,height:H*C,span:side,buildings,lines,barriers};
  }

  function paving(T,night){
    const mat=new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true});
    mat.onBeforeCompile=sh=>{
      sh.uniforms.uPathNight=night;
      sh.fragmentShader='uniform float uPathNight;\n'+sh.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb*=1.-.84*uPathNight;');
    };
    mat.customProgramCacheKey=()=> 'cm-path-classic';
    return mat;
  }
  function ribbon(path,width,z,draw) {
    const normals=[];
    for (let i=1;i<path.length;i++) {
      const p=path[i-1],q=path[i],d=Math.hypot(p[0]-q[0],p[1]-q[1])||1;
      normals.push([(p[1]-q[1])/d,(q[0]-p[0])/d]);
    }
    let prev;
    for (let i=0;i<path.length;i++) {
      const [x,y]=path[i],a=normals[i-1]||normals[0],b=normals[i]||a;
      const t=width*.5/Math.max(.82,1+a[0]*b[0]+a[1]*b[1]);
      const dx=t*(a[0]+b[0]),dy=t*(a[1]+b[1]),next=[[x+dx,y+dy,z],[x-dx,y-dy,z]];
      if (prev) draw([prev[0],prev[1],next[1],next[0]]);
      prev=next;
    }
  }
  function districtMesh(layer,data){
    const T=layer.V.T,group=new T.Group(),batch=api.Mesh.batch(T);
    for(const [ps,w] of data.walks){
      ribbon(ps,w+.44,.115,p=>batch.fill(p,0xc3ccd2));
      ribbon(ps,w,.16,p=>batch.fill(p,w>2.3?0xe1dcd1:0xd6d4cb));
    }
    if(batch.triangles)group.add(batch.mesh(layer.surface));
    group.userData={total:data.total,connected:data.connected};
    group.district=data.key;
    return group;
  }
  class Neighborhoods{
    constructor(V){
      this.V=V;
      this.group=new V.T.Group();this.group.name='Neighborhood paths';this.group.visible=false;V.scene.add(this.group);
      this.cache=new Map();this.queue=[];this.visible=new Set();
      this.surface=paving(V.T,V.uNight);
      // 同时只保留一个计算任务，快速移动中放弃已经离开视野的结果。
      try{
        this.worker=new Worker('js/walk-worker.js');
        this.worker.onmessage=e=>{if(!this.disposed)this.done=e.data;};
        this.worker.onerror=e=>{e.preventDefault();this.fail(e.message);};
        this.worker.onmessageerror=()=>this.fail('步道数据无法读取');
      }catch(e){this.fail(e);}
    }
    fail(e){
      this.worker?.terminate();this.worker=null;this.job=this.done=null;this.queue.length=0;
      this.hide();
      console.warn('街坊细节未启用',e);
    }
    drop(key){
      const item=this.cache.get(key);
      if(!item)return;
      this.cache.delete(key);
      item.group.removeFromParent();
      for(const m of item.group.children){
        m.geometry.dispose();
      }
    }
    hide(){
      this.group.visible=false;this.V.stats.walks=null;
      if(this.job)this.job.start=null;
    }
    dispose(){
      this.disposed=true;this.worker?.terminate();
      for(const key of this.cache.keys())this.drop(key);
      this.surface.dispose();this.group.removeFromParent();
    }
    markCells(cells,W){
      for(const item of this.cache.values())if(!item.stale)this.expire(item,cells,W);
      if(this.job)this.expire(this.job,cells,W);
    }
    expire(item,cells,W){
      const [i,j]=xy(item.key);
      for(let y=Math.max(0,j-1);y<j+N+1;y++)for(let x=Math.max(0,i-1);x<Math.min(W,i+N+1);x++){
        if(cells.has(y*W+x)){item.stale=true;this.stamp=null;return;}
      }
    }
    update(R,enabled){
      try{this.refresh(R,enabled);}catch(e){this.fail(e);}
    }
    refresh(R,enabled){
      if(!enabled || !this.worker){this.hide();return;}
      const V=this.V,city=V.city,c=R.cam,view=R.view;
      if(!view){this.hide();return;}
      const version=[city.roadVersion,city.terrainVer,R.game.netVersion,R._facm?.plots?.version].join('/');
      if(this.version!==version){
        this.version=version;
        this.metro=api.Land.space();
        for(const m of api.reserveMetro(R,R.game.compiled,C))this.metro.reserve(m.id,m.kind,m.poly,m.pad);
        for(const item of this.cache.values())item.stale=true;
        if(this.job)this.job.stale=true;
        this.stamp=null;
      }
      const cap=V.prTier===2?3.6:V.prTier>0?5.2:6.95;
      const l=Math.max(0,Math.floor(Math.max(c.cx-cap,view.x0-.25)/N));
      const t=Math.max(0,Math.floor(Math.max(c.cy-cap,view.y0-.25)/N));
      const r=Math.min(Math.ceil(city.W/N),Math.ceil(Math.min(c.cx+cap,view.x1+.25)/N));
      const b=Math.min(Math.ceil(city.H/N),Math.ceil(Math.min(c.cy+cap,view.y1+.25)/N));
      const stamp=[l,t,r,b].join('/');
      let changed=!this.group.visible;
      if(this.stamp!==stamp){
        this.stamp=stamp;changed=true;
        const targets=this.visible=new Set();
        for(let j=t;j<b;j++)for(let i=l;i<r;i++)targets.add(id(i,j));
        for(const [key,item] of this.cache){
          if(!targets.has(key))item.group.removeFromParent();
          else if(!item.group.parent)this.group.add(item.group);
        }
        const dist=k=>{
          const [x,y]=xy(k);
          return (x+N*.5-c.cx)**2+(y+N*.5-c.cy)**2;
        };
        this.queue=Array.from(targets).filter(k=>(!this.cache.has(k)||this.cache.get(k).stale) &&
          (!this.job || this.job.key!==k || this.job.stale)).sort((a,b)=>dist(b)-dist(a));
      }
      if(this.done){
        const data=this.done,key=data.key;
        if(this.job && !this.job.stale && this.visible.has(key)){
          const group=districtMesh(this,data);
          this.drop(key);
          this.cache.set(key,{key,group});
          this.group.add(group);changed=true;
        }
        this.done=null;this.job=null;
      }
      if(this.job && this.job.start==null)this.job.start=performance.now();
      if(this.job && !document.hidden && performance.now()-this.job.start>15000){this.fail('计算超时');return;}
      if(!this.job && this.queue.length && !R.interacting && !R.cam.fly && !R.cam.tween){
        const key=this.queue.pop();
        this.job={key,start:performance.now()};
        this.worker.postMessage(gather(R,key,this.metro));
      }
      this.group.visible=true;
      this.group.scale.set(1/C,R.tEase/C,1/C);
      if(changed){
        for(const key of this.cache.keys()){
          if(this.cache.size<=this.visible.size+8)break;
          if(!this.visible.has(key))this.drop(key);
        }
        V.geoVer++;
      }
      if(changed || !V.stats.walks){
        const stats=V.stats.walks={total:0,connected:0};
        for(const g of this.group.children)for(const k of ['total','connected'])stats[k]+=g.userData[k];
      }
      V.stats.walks.pending=this.queue.length+Number(!!this.job);
    }
  }
  CM.Neighborhoods=Neighborhoods;
})(window.CM);
