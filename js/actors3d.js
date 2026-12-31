'use strict';
// 只读取既有动画代理：实例化车身/车窗/车轮、人物与地铁车厢。时刻、路径、发车和客流仍由 Agents 决定。
(function(CM){
 const T=window.THREE,U=CM.U;if(!T)return;
 // 每帧只上传正在显示的实例。隐藏、异步编译时尚未提交的旧范围由本帧完整前缀取代。
 function publish(attr,count){
   attr.clearUpdateRanges();
   if(count<attr.count)attr.addUpdateRange(0,count*attr.itemSize);
   attr.needsUpdate=true;
 }
 class Actors3D{
  constructor(V){this.V=V;this.group=new T.Group();this.group.name='traffic-3d';V.scene.add(this.group);this.pools=new Map();this.box=new T.BoxGeometry(1,1,1);this.metroGeo=this.trainGeometry();this.sphere=new T.SphereGeometry(.5,8,6);this.wheel=new T.CylinderGeometry(.5,.5,1,10);this.wheel.rotateX(Math.PI/2);this.boiler=new T.CylinderGeometry(.5,.5,1,12);this.boiler.rotateZ(Math.PI/2);this.post=new T.CylinderGeometry(.5,.5,1,10);this.body=new T.MeshLambertMaterial({color:0xffffff});this.dark=new T.MeshLambertMaterial({color:0xffffff});this.light=new T.MeshBasicMaterial({color:0xffffff});this.glow=new T.MeshBasicMaterial({color:0xffffff,transparent:true,blending:T.AdditiveBlending,depthWrite:false});this.obj=new T.Object3D();this.color=new T.Color();this.counts={cars:0,pedestrians:0,trainCars:0,passengers:0};this.q={};this.e={};this.cols=new Map();}
  reset(){for(const p of this.pools.values()){p.used=0;p.mesh.count=0;}this.group.visible=false;this.underCount=0;this.counts={cars:0,pedestrians:0,trainCars:0,passengers:0};}
  resetCity(){
    this.reset();
    this.ugPrograms=null;this.ugReady=false;
    this._ustQueue=null;
    this._ust=this.surfaceGrid=this.surfaceGeometry=this.surfaceModels=this.surfaceCity=null;
    this.surfaceFrame=-1;
  }
  // 地下视图是透视地面的观察模式：单独清深度绘制地下车厢，保留车厢自身的前后遮挡。
  underScene(){if(!this.underground){this.underground=new T.Scene();this.underGroup=new T.Group();this.underHemi=this.V.hemi.clone();this.underSun=this.V.sun.clone();this.underSun.castShadow=false;this.underground.add(this.underGroup,this.underHemi,this.underSun,this.underSun.target);}return this.underground;}
  // 地下场景的着色器第一次使用时改为后台并行编译（v2.3）：以前第一次切到地下视图要同步编译，整页卡住数秒；编译完成前先不画地下车厢与线路
  renderUnderground(){if(!this.underCount&&!this.V.trackUnderground)return;const V=this.V,renderer=V.r,auto=renderer.autoClear;this.underHemi.copy(V.hemi);this.underSun.color.copy(V.sun.color);this.underSun.intensity=V.sun.intensity;this.underSun.position.copy(V.sun.position);this.underSun.target.position.copy(V.sun.target.position);this.underground.fog=V.scene.fog;
   // 只在地下视图还在绘制时查询编译进度。换城、切换采样档或丢失上下文后不再轮询旧程序。
   if(!this.ugReady){
     if(renderer.compile && renderer.properties?.get){
       try {
         const mats=this.ugPrograms ||= renderer.compile(this.underground,V.camera);
         for(const mat of mats){
           const program=renderer.properties.get(mat)?.currentProgram;
           if(!program?.isReady || program.isReady())mats.delete(mat);
         }
         if(mats.size)return;
       } catch(e) { /* 首次绘制时由渲染器编译 */ }
     }
     this.ugPrograms=null;this.ugReady=true;
   }
   renderer.autoClear=false;try{renderer.clearDepth();renderer.render(this.underground,V.camera);}finally{renderer.autoClear=auto;}}
  trainGeometry(){const s=new T.Shape(),rx=.08,rz=.33;s.moveTo(-.5+rx,-.5);s.lineTo(.5-rx,-.5);s.quadraticCurveTo(.5,-.5,.5,-.5+rz);s.lineTo(.5,.5-rz);s.quadraticCurveTo(.5,.5,.5-rx,.5);s.lineTo(-.5+rx,.5);s.quadraticCurveTo(-.5,.5,-.5,.5-rz);s.lineTo(-.5,-.5+rz);s.quadraticCurveTo(-.5,-.5,-.5+rx,-.5);const g=new T.ExtrudeGeometry(s,{depth:1,bevelEnabled:false,curveSegments:3});g.rotateX(-Math.PI/2);g.translate(0,-.5,0);return g;}
  prepareMaterial(m){if(m.userData.actorFade)return;m.userData.actorFade=true;m.transparent=true;m.forceSinglePass=true;m.onBeforeCompile=sh=>{sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute float actorFade;varying float vActorFade;').replace('#include <begin_vertex>','#include <begin_vertex>\nvActorFade=actorFade;');sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying float vActorFade;').replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=vActorFade;');};m.customProgramCacheKey=()=> 'cm-actor-fade-1';}
  pool(key,geo,mat){
   let p=this.pools.get(key);
   // 昼夜切换时，同一组车窗可能由受光材质切换到发光材质。
   if(p && !p.used && p.mat!==mat){
     this.prepareMaterial(mat);
     p.mesh.material=p.mat=mat;
   }
   if(p&&p.used<p.capacity)return p;
   const capacity=p ? p.capacity*2 : 128;
   if(!p)this.prepareMaterial(mat);
   // 扩容时连同几何一并替换，旧透明度属性仍挂在旧几何上，能随它释放显存。
   const geometry=geo.clone();
   const fade=new T.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(T.DynamicDrawUsage);
   geometry.setAttribute('actorFade',fade);
   const mesh=new T.InstancedMesh(geometry,p ? p.mat : mat,capacity);
   mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
   mesh.frustumCulled=false;
   mesh.count=0;
   if(p){
     fade.array.set(p.geo.attributes.actorFade.array);
     mesh.instanceMatrix.array.set(p.mesh.instanceMatrix.array);
     if(p.mesh.instanceColor){
       mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
       mesh.instanceColor.array.set(p.mesh.instanceColor.array);
     }
     p.group.remove(p.mesh);
     p.mesh.dispose();p.geo.dispose();
     p.mesh=mesh;p.capacity=capacity;p.geo=geometry;
   }else{
     const group=key.startsWith('under:')?(this.underScene(),this.underGroup):this.group;
     p={mesh,group,used:0,capacity,geo:geometry,mat};this.pools.set(key,p);
   }
   p.group.add(mesh);
   return p;
  }
  // 每个部件一个实例：不倾斜的部件直接写实例矩阵（绕竖轴转 -a 再缩放，与 Object3D 的结果相同），颜色按值缓存；列车很多时省下大量矩阵与颜色字符串解析（v2.6）
  part(key,e,x,y,z,w,h,d,color,geo=this.box,mat=this.body,tilt=0){if(e.underground){key='under:'+key;this.underCount++;}const p=this.pool(key,geo,mat),co=e.co,si=e.si,s=e.s,t=this.t,l=e.long||1,b=e.wide||1,v=e.tall||1,cos=co===undefined?Math.cos(e.a):co,sin=co===undefined?Math.sin(e.a):si,along=x*l,up=y*t*v;
   // 整节车共用坡度，车身、门窗和转向架绕同一中心旋转。
   const ax=e.grade?along*e.gc-up*e.gs:along,ay=e.grade?along*e.gs+up*e.gc:up;
   const px=e.x+(ax*cos-z*sin*b)*s,py=e.y+ay*s,pz=e.z+(ax*sin+z*cos*b)*s,sx=w*s*l,sy=h*s*t*v,sz=d*s*b;
   if(tilt||e.grade){this.obj.position.set(px,py,pz);this.obj.scale.set(sx,sy,sz);this.obj.rotation.set(0,-e.a,tilt+(e.grade||0));this.obj.updateMatrix();p.mesh.setMatrixAt(p.used,this.obj.matrix);}
   else{const m=p.mesh.instanceMatrix.array,o=p.used*16;m[o]=cos*sx;m[o+1]=0;m[o+2]=sin*sx;m[o+3]=0;m[o+4]=0;m[o+5]=sy;m[o+6]=0;m[o+7]=0;m[o+8]=-sin*sz;m[o+9]=0;m[o+10]=cos*sz;m[o+11]=0;m[o+12]=px;m[o+13]=py;m[o+14]=pz;m[o+15]=1;}
   let cc=this.cols.get(color);if(!cc){this.color.set(color);cc=[this.color.r,this.color.g,this.color.b];if(this.cols.size>2048)this.cols.clear();this.cols.set(color,cc);}
   const ic=p.mesh.instanceColor;if(ic){const ca=ic.array,c3=p.used*3;ca[c3]=cc[0];ca[c3+1]=cc[1];ca[c3+2]=cc[2];}else{this.color.setRGB(cc[0],cc[1],cc[2]);p.mesh.setColorAt(p.used,this.color);}
   p.geo.attributes.actorFade.array[p.used]=e.fade==null?1:e.fade;p.used++;}
  // 用对象的实际相机距离控制最小屏幕尺寸，常用缩放也能识别交通工具；近景平滑恢复比例。
  pixelsPerMetre(R,x,y,z){const c=this.V.camera;if(!c)return (R.cam?.zoom||80)/CM.CFG.CELL_M;const m=c.matrixWorldInverse.elements,depth=Math.max(.1,-(m[2]*x+m[6]*y+m[10]*z+m[14]));return R.h*.5*c.projectionMatrix.elements[5]/depth/CM.CFG.CELL_M;}
  displayScale(R,x,y,z,metres,pixels,lo,hi){return U.clamp(pixels/Math.max(.001,metres*this.pixelsPerMetre(R,x,y,z)),lo,hi);}
  visible(R,x,z,pad=30){const q=R.P(x,z,0,this.screen||(this.screen={}));return q.x>-pad&&q.y>-pad&&q.x<R.w+pad&&q.y<R.h+pad;}
  syncSurface(R){
    const city=R.game?.city;
    if(!this.surfaceGeometry||this.surfaceCity!==city){this.surfaceCity=city;this.surfaceGeometry=new WeakMap();this.surfaceModels=null;}
    this.surfaceFrame=R.frame;
    const models=[];for(const m of this.V.models.values())if(m.group.visible&&m.source?.owner&&m.source.pts)models.push(m);
    if(this.surfaceModels&&models.length===this.surfaceModels.length&&models.every((m,i)=>m===this.surfaceModels[i]))return;
    this.surfaceModels=models;const grid=this.surfaceGrid=new Map(),tile=2;
    const add=s=>{const r=s.radius;for(let j=Math.floor((Math.min(s.az,s.az+s.dz)-r)/tile);j<=Math.floor((Math.max(s.az,s.az+s.dz)+r)/tile);j++)for(let i=Math.floor((Math.min(s.ax,s.ax+s.dx)-r)/tile);i<=Math.floor((Math.max(s.ax,s.ax+s.dx)+r)/tile);i++){const key=i+':'+j;let a=grid.get(key);if(!a)grid.set(key,a=[]);a.push(s);}};
    for(const m of models){let segments=this.surfaceGeometry.get(m);if(!segments){segments=[];
      const b=m.source;{let total=0;const cum=[0];for(let i=0;i+1<b.pts.length;i++){total+=U.dist(...b.pts[i],...b.pts[i+1]);cum.push(total);}for(let i=0;i+1<b.pts.length;i++){const a=b.pts[i],c=b.pts[i+1],dx=c[0]-a[0],dz=c[1]-a[1],L=dx*dx+dz*dz;if(L)segments.push({ax:a[0],az:a[1],dx,dz,L,length:Math.sqrt(L),radius:.16+(b.sepC||0)/2,bridge:b,start:cum[i],total});}}   // 半径含快速路外侧车道的偏移（约 28 m）
      this.surfaceGeometry.set(m,segments);
    }for(const s of segments)add(s);}
  }
  surface(R,x,z,link,pose){
    if(this.surfaceFrame!==R.frame||this.surfaceCity!==R.game?.city)this.syncSurface(R);
    let y=R.terrainAt?R.terrainAt(x,z)*R.h3*this.V.uTerr.value:0;const C=CM.CFG.CELL_M;
    if(!link)return y;   // 没有道路编号的（背景铁路列车、车站周边的行人）只贴地面，不会被抬上从头顶跨过的地标桥
    for(const s of this.surfaceGrid.get(Math.floor(x/2)+':'+Math.floor(z/2))||[]){
      const b=s.bridge;
      // 地标桥：交叉的道路上的车辆不能被抬到桥面；桥可能由同名道路的几个组组成（分幅、分段），gis 列出全部
      if(!b.gis.includes(link.name-1))continue;
      const bounds=b.bbox;if(x<bounds[0]-.2||x>bounds[2]+.2||z<bounds[1]-.2||z>bounds[3]+.2)continue;
      const f=U.clamp(((x-s.ax)*s.dx+(z-s.az)*s.dz)/s.L,0,1),distance=Math.hypot(x-s.ax-f*s.dx,z-s.az-f*s.dz);
      // 桥面剖面与 Renderer.bridgeGeometry 一致：中间 flat 一段水平，两端各一段引桥
      if(distance<=s.radius){const d=s.start+f*s.length,T=s.total,u=U.clamp(Math.min(d/Math.max(.05,b.flat[0]),(T-d)/Math.max(.05,T-b.flat[1])),0,1);const w=u*u*(3-2*u);y=Math.max(y,b.H*w*2/C*1.3*R.h3);}
    }
    const q=pose===undefined?this.V.decks?.surface(link.drawWay,x,z,0):pose;
    if(q)y+=(q.z+.085)*R.tEase/C;
    return y;
  }
  // 运动拖影（v3.2 玩家反馈「加速后卡顿」）：高倍速下一帧的位移超过车身约三成时，沿运动方向把车身拉长（中心后移半个位移）、略为变淡，
  // 读成一道连续的车流而不是一格一格地跳。o 记录上一帧的位置；超过 3 格的跳变（换图、跟随切换）不算。v3.5 起只用于列车，道路车辆保持原长
  streak(R,o,x,z,len,e,d0){
    const f=R.frame;let d=d0;
    if(d==null){d=0;if(o._sf===f-1)d=Math.hypot(x-o._sx,z-o._sz);o._sf=f;o._sx=x;o._sz=z;}
    if(!(d>0)||d>3)return;
    const C=CM.CFG.CELL_M,L=len*(e.long||1),ext=d*C;if(ext<L*.3)return;
    const k=(L+ext)/L,ca=e.co!==undefined?e.co:Math.cos(e.a),sa=e.co!==undefined?e.si:Math.sin(e.a);
    e.long=(e.long||1)*k;e.x-=ca*ext/2/C;e.z-=sa*ext/2/C;e.fade*=U.clamp(1/Math.sqrt(k),.35,1);
  }
  person(e,color,phase=0){const swing=Math.sin(phase)*.22;this.part('people-body',e,0,1.12,0,.38,.64,.3,color);this.part('people-head',e,0,1.65,0,.29,.32,.29,0xd9b194,this.sphere);for(const side of [-1,1]){this.part('people-leg',e,side*swing*.35,.42,side*.105,.12,.8,.13,0x4e5968,this.box,this.body,side*swing);this.part('people-arm',e,-side*swing*.3,1.1,side*.25,.1,.62,.1,color,this.box,this.body,-side*swing);}this.counts.pedestrians++;}
  car(e,a,N,detail){const kind=a.kind||'car',bus=kind==='bus',truck=kind==='truck',two=kind==='bike'||kind==='moto';
    // 保留巴黎等早期地图已有的马车类型，不能把它们换成现代汽车。
    if(a.horse||kind==='horse'){
      const length=bus?6:3.3,w=bus?2.1:1.6,col=a.color||0x655447;
      this.part('carriage-body',e,-1,1.1,0,length,1.4,w,col);this.part('carriage-roof',e,-1,2.65,0,length+.15,.16,w+.15,0x474c52);
      for(const side of [-1,1])this.part('carriage-windows',e,-1,2.1,side*w*.505,length*.8,.7,.035,N?0x899b9e:0x596f7a,this.box,N?this.light:this.dark);
      for(const x of [-1-length*.32,-1+length*.32])for(const z of [-w*.52,w*.52])this.part('carriage-wheels',e,x,.65,z,1.15,1.15,.15,0x544b40,this.wheel);
      const hx=length*.5+1.4,swing=Math.sin(a.s*85)*.18;
      for(const z of bus?[-.58,.58]:[0]){
        this.part('horse-body',e,hx,1.2,z,1.7,.8,.65,0x85634e,this.sphere);this.part('horse-neck',e,hx+.72,1.55,z,.4,.9,.4,0x85634e,this.box,this.body,-.25);this.part('horse-head',e,hx+1.02,2,z,.65,.4,.38,0x7a5945);
        for(const x of [-.55,.55])for(const side of [-1,1])this.part('horse-legs',e,hx+x,.55,z+side*.22,.16,1.1,.16,0x694f40,this.box,this.body,(x>0?1:-1)*side*swing);
        this.part('carriage-shaft',e,hx-.9,.85,z,2.4,.08,.08,0x62584c);
      }
      const driver={...e,x:e.x+Math.cos(e.a)*(length*.5-.6)*e.s,z:e.z+Math.sin(e.a)*(length*.5-.6)*e.s,y:e.y+.7*e.s*this.t};this.person(driver,0x56616c,0);this.counts.cars++;return;
    }
    // 有轨电车（背景交通，v2.2）：长车身、浅色车顶、两侧车窗与车顶集电杆
    if(kind==='tram'){const l=13,w=2.3,h=3,col=a.color||0x3e6b4f;
      this.part('tram-body',e,0,h*.42,0,l,h*.62,w,col);this.part('tram-roof',e,0,h*.86,0,l*.96,.24,w*.92,0xd9d3c2);
      for(const side of [-1,1])this.part('car-windows',e,0,h*.62,side*w*.505,l*.82,.66,.03,N?0x899b9e:0x596f7a,this.box,N?this.light:this.dark);
      this.part('tram-pole',e,-l*.12,h+.75,0,3,.09,.09,0x3a3f45,this.box,this.body,.45);
      if(N)for(const x of [l/2+.03,-l/2-.03])this.part('car-headlights',e,x,h*.35,0,.05,.18,.36,x>0?0xffedb6:0xff5749,this.box,this.light);
      this.counts.cars++;return;
    }
    if(two){const length=kind==='bike'?1.8:2.1;for(const x of [-length*.36,length*.36])this.part('bike-wheels',e,x,.34,0,.64,.64,.13,0x313b46,this.wheel);this.part('bike-frame',e,0,.65,0,length*.75,.15,.18,a.color||0x71869e);const rider={...e,y:e.y+.5*e.s*this.t};this.person(rider,a.color||0x8096ae,a.s*85);this.counts.cars++;return;}
    const l=bus?11.8:truck?8:4.7,w=bus?2.5:truck?2.4:1.85,h=bus?2.9:truck?2.8:1.5,col=a.color||0xc9d1db;
    this.part('car-body',e,0,h*.32,0,l,h*.5,w,col);
    if(truck){this.part('truck-cargo',e,-1.2,1.65,0,5.3,2.1,w*.98,0xc1cbd4);this.part('car-cabin',e,2.4,1.35,0,2.6,1.5,w*.92,col);this.part('car-windows',e,3.74,1.8,0,.03,.72,w*.76,0x4a6578);}
    else{const cabin=bus?l*.92:l*.6;this.part('car-cabin',e,bus?0:-.2,h*.7,0,cabin,h*.48,w*.88,col);for(const side of [-1,1])this.part('car-windows',e,bus?0:-.2,h*.77,side*w*.447,cabin*.9,h*.26,.025,N?0x778b9b:0x496477,this.box,bus&&N?this.light:this.dark);this.part('car-windows',e,cabin/2+(bus?0:-.2)+.015,h*.76,0,.025,h*.27,w*.73,0x476174);}
    if(detail)for(const x of [-l*.32,l*.32])for(const z of [-w*.49,w*.49])this.part('car-wheels',e,x,.36,z,.68,.68,.18,0x34404b,this.wheel);
    if(kind==='taxi')this.part('taxi-sign',e,0,h+.09,0,.65,.22,.34,0xe3cb7c);
    const turn=a.turn;
    const angle=turn && (turn.active || turn.start-a.s<Math.max(18/CM.CFG.CELL_M,2*a.v))?turn.aout-turn.ain:0;
    const blink=detail && Math.cos(angle)<.90 && this.blink ? Math.sign(Math.sin(angle)):0;
    if(N || blink || (detail && a.brake))for(const side of [-1,1]){
      const z=w*.32*side,signal=side===blink;
      if(N||signal)this.part('car-headlights',e,l/2+.025,h*.36,z,.05,.14,.28,signal?0xffaa28:0xffedb6,this.box,this.light);
      if(N||signal||a.brake)this.part('car-taillights',e,-l/2-.025,h*.36,z,.05,a.brake?.19:.12,.27,signal?0xffa21a:a.brake?0xff3023:0xc74236,this.box,this.light);
    }
    this.counts.cars++;
  }
  // 两端沿同一轨道截面取样，避免弯道、坡道、岛式站台与并排线路上车体浮空或错轨。
  railCar(R,Cc,rt,fm,dir,q,blend,under,a,b,tr){
    const sample=CM.RailView.sample;
    if(!sample(Cc,rt,q.d0,dir,fm,a,tr)||!sample(Cc,rt,q.d1,dir,fm,b,tr))return 0;
    const dx=a.x-b.x,dz=a.y-b.y,len=Math.hypot(dx,dz);
    if(len<1e-6)return 0;
    const bearing=Math.atan2(dz,dx),delta=bearing-q.a;
    q.a+=Math.atan2(Math.sin(delta),Math.cos(delta))*blend;
    q.x=U.lerp(q.x,(a.x+b.x)/2,blend);q.y=U.lerp(q.y,(a.y+b.y)/2,blend);
    q.h=U.lerp(q.h,(a.h+b.h)/2,blend);
    const height=p=>p.h<0?p.h*under*R.underDepth:p.h;
    const rise=(height(a)-height(b))*R.h3;
    q.length=U.lerp(q.length,Math.hypot(len,rise)*CM.CFG.CELL_M,blend);
    return U.clamp(Math.atan2(rise,len),-.38,.38)*blend;
  }
  // 按每节车厢的实际埋深调整光线，不在区段切换时整列跳变。
  cabinTint(color, amount){
    this.color.set(color);
    this.color.lerp(this.cabinLight||(this.cabinLight=new T.Color(0xffe5b3)),amount);
    return this.color.getHex();
  }
  trains(R,A,N){const q={},pos={},span={},C=CM.CFG.CELL_M,under=U.smooth(R.cam.under),tierOk=R.detail.tier<2;let budget=1800;
    // 地铁实体模型（v3.2）：推近时列车从「看得清的放大尺寸」回到接近真实（约 1.6 倍 → 最近约 1.1 倍），两个方向分别跑在桥面的两条轨道上
    const sF=this.V.metro?this.V.metro.factor(R):0,zm=R.cam.zoom,cap=U.lerp(28,U.lerp(1.6,1,U.smooth(U.clamp((zm-150)/170,0,1))),sF);
    const a={},b={}; let fineLeft=R.detail.tier===0?64:28;
    for(let ti=R.follow?-1:0;ti<A.trains.length;ti++){
      const tr=ti<0?R.follow:A.trains[ti];if(ti>=0&&tr===R.follow)continue;
      if(!tr.g||tr.drawn!==R.frame||tr.alpha<.08||budget<=0)continue;const rt=tr.g.rt;A.trainPos(tr,pos);U.posAt(rt.pts,rt.cum,pos.d,q);A.trainSpan(tr,pos,span);
      const phase=tr.animation||A.phase(tr,{}),L=tr.g.legs[tr.leg],lf=L?A.trainLoad(tr):0,look=A.trainLook(tr,R,lf),color=look.color;
      // 细节按这列车所在位置的实际比例（每格像素）：远处的车只画车身，近处才有色带、车窗与车门
      const lz=this.pixelsPerMetre(R,q.x,0,q.y)*C,far=lz<9,detail=lz>=80&&tierOk;
      // 车体型式（v3.6，fleet.js 的 FORM）：铰接车按段画，count 为全列段数（车数 × 每车段数），各段沿轨道分别转弯
      const fm=CM.Agents.formOf(tr),fsec=fm.sec||1;
      const count=lz>=14?(tr.cars||rt.cars)*fsec:1,showDoor=lz>=30&&(count>1||sF>.5),sec=count===1?1:fsec;
      const Cc=A.netRef&&A.netRef.C,form=sF>0&&Cc&&(R.lineFormOf(rt.lineId,Cc.net)||fm);
      const fine=sF>.8&&lz>=200&&(tierOk||tr===R.follow);
      // 正反向都沿本车右侧轨道运行。侧式在车右，岛式在车左，一岛两侧可两边上下客。
      let doorSide=0;
      if (phase.door>0 && L && Cc) {
        const stop=L.k+Number(!!L.rev === (phase.state==='hold'));
        const index=rt.stIdx[stop%rt.stIdx.length],st=Cc.stations[index];
        // 关门前候车队伍减小，随后逐渐补充。只更新地铁实体缓存，不改车次或乘客总量。
        if(under>.3&&this._ust?.C===Cc&&tr.riderFrame===R.frame&&phase.until<10&&tr.riders?.some(r=>r.board)){
          const station=this._ust.byIndex[index];
          if(station)for(const p of station.plats){
            if(p.lid!==rt.lineId&&p.mate!==rt.lineId&&!p.coLines?.includes(rt.lineId))continue;
            const progress=U.smooth(U.clamp((10-phase.until)/3.6,0,1));
            if(p.departure===A.vt)p.boarding=Math.max(p.boarding,progress);
            else {p.departure=A.vt;p.boarding=progress;}
          }
        }
        doorSide=CM.RailView.doorSide(Cc,rt,tr,st,span.dir);
      }
      for(let k=0;k<count&&budget-->0;k++){
        A.trainCar(tr,k,count,span,q);
        const grade=form?this.railCar(R,Cc,rt,form,span.dir,q,sF,under,a,b,tr):0;
        const raw=q.h,ang=q.a,co=Math.cos(ang),si=Math.sin(ang),off=.014*(1-sF);
        const x=q.x-si*off,z=q.y+co*off;
        let h=raw<0?raw*under*R.underDepth:raw;
        const covered=U.smooth(U.clamp((-raw-.004)/.056,0,1));
        const e={x,z,y:h*R.h3+.001,a:ang,co,si,grade,gc:Math.cos(grade),gs:Math.sin(grade),s:1/C,
          fade:tr.alpha*U.lerp(U.lerp(1,.4,under),U.lerp(.55,1,under),covered)*(CM.ui&&CM.ui.highlightLine&&CM.ui.highlightLine!==rt.lineId ? 0.3 : 1)};
        const length=q.length;
        e.underground=raw<-.004&&under>.01;
        if(form&&raw>=-.004&&raw<.004&&form.id!=='tram'&&form.id!=='brt')e.y+=.38*sF*R.tEase/C;
        e.wide=this.displayScale(R,e.x,e.y,e.z,3.05,Math.max(5.5,R.lineWidthPx()*.9),Math.min(1.8,cap),cap);e.tall=U.clamp(e.wide,1,2.4);
        if(count===1)e.long=U.clamp(18/Math.max(1,length*this.pixelsPerMetre(R,e.x,e.y,e.z)),1,3);
        // 运动拖影：按头车这一帧的位移，各节车厢一起拉长（v3.2）
        if(k===0){tr._sd=0;if(tr._sf===R.frame-1)tr._sd=Math.hypot(e.x-tr._sx,e.z-tr._sz);tr._sf=R.frame;tr._sx=e.x;tr._sz=e.z;}
        if (tr !== R.follow) this.streak(R,tr,e.x,e.z,length,e,tr._sd);
        // 年代外观（v2.3）：车身、车顶与侧面色带按年代；地铁电动车的车宽另按年代略收（其他型式按自身车宽）
        if(fm.id==='metro')e.wide*=look.wf||1;
        this.trainBody(R,e,{fm,look,length,k,count,j:k%sec,sec,N,lz,far,detail,showDoor,phase,color,raw,covered,doorSide,fine:fine && fineLeft-- > 0});
        this.counts.trainCars++;
        if(far)continue;
        const hw=fm.w/2;
        if(tr.riderFrame===R.frame)for(const rider of tr.riders||[]){if(rider.car!==k)continue;const ppm=Math.max(.02,this.pixelsPerMetre(R,e.x,e.y,e.z)),near=hw*e.wide+.8/ppm,far2=hw*e.wide+3/ppm+fm.w*e.wide*.6,walk=rider.board?1-rider.u:rider.u,side=doorSide?-doorSide:rider.side,along=(.5-rider.f)*length-rider.spread*fm.w*e.wide*3*walk,lateral=-U.lerp(near,far2,walk)*side,co=Math.cos(e.a),si=Math.sin(e.a),p={x:e.x+(along*co-lateral*si)/C,z:e.z+(along*si+lateral*co)/C,y:e.y,a:e.a+(rider.board?side:-side)*Math.PI/2,s:this.displayScale(R,e.x,e.y,e.z,.4,1.6,2.6,24)/C,fade:e.fade*rider.alpha,underground:e.underground};this.person(p,rider.color,rider.p*9);this.counts.passengers++;}
      }
    }
  }
  // 一段车体（v3.6）：同一套部件实例池按车体型式改尺寸与组合（fleet.js 的 FORM）。
  // metro 地铁电动车 · lrv 高地板铰接轻轨车（斜面大窗车头、露出转向架）· tram 低地板电车（贴地车身、落地大窗、铰接棚、车顶设备舱、圆弧车头）·
  // apm 胶轮全自动车（短车厢、两端整面圆弧玻璃、胶轮）· deck2 双层车（两排车窗）· steam 头一辆为蒸汽机车。panto 受电弓
  // c：fm 型式、look 外观、length 段长（米）、k／count 全列第几段与段数、j／sec 本车第几段与每车段数、lz 每格像素、far／detail／showDoor 细节档、phase 运行状态、color 线路色、raw 轨面高度
  trainBody(R,e,c){
    const fm=c.fm,look=c.look,era=look.era,L=c.length,W=fm.w,H=fm.h,F0=fm.floor,top=F0+H,N=c.N,lz=c.lz,id=fm.id,k=c.k,count=c.count,j=c.j,sec=c.sec,gl=N?0xbfd4e6:0x395b72,run=c.phase.state==='run';
    if(c.far){this.part('metro-body',e,0,F0+H/2,0,L,H,W,look.body,this.metroGeo);if(N)this.part('metro-lit-far',e,0,F0+H*.66,0,L*.9,.95,W+.09,0xffd890,this.box,this.light);return;}   // 夜里远处的列车：一条亮着的车窗带（v3.4）
    if(fm.cab==='steam'&&k===0&&count>1){this.steamLoco(R,e,c);return;}
    // 两头都有司机室的车（轻轨、电车、胶轮车）每辆车两端画车头，地铁与双层车只画列车两端
    const two=id==='lrv'||id==='tram'||id==='apm'||id==='brt',cabF=two?j===0:k===0,cabR=two?j===sec-1:k===count-1;
    const nose=fm.cab==='maglev'?Math.min(5,L*.26):fm.cab==='slope'?.8:0,trimF=cabF?nose:0,trimR=cabR?nose:0,bx=(trimR-trimF)/2,bl=L-trimF-trimR;
    this.part('metro-outline',e,0,F0>.3?F0-.06:.18,0,L+.2,.22,W+.15,0x202731,this.metroGeo);
    if(fm.skirt)this.part('train-skirt',e,0,(F0-fm.skirt)/2,0,L*.97,F0+fm.skirt,W*.97,look.body);   // 跨座式单轨（v3.8）：车底裙板向下包住轨道梁
    // 铰接车的各段用平头车身（段与段之间由折棚连成一体），单段车用圆角车身
    if(sec>1){this.part('train-body',e,bx,F0+H/2,0,bl+.1,H,W,look.body);this.part('train-roof',e,bx,top+.14,0,bl+.1,.28,W-.05,look.roof,this.box,era==='current'?this.light:this.body);}
    else{this.part('metro-body',e,bx,F0+H/2,0,bl,H,W,look.body,this.metroGeo);this.part('metro-roof',e,bx,top+.14,0,bl*.98,.28,W-.05,look.roof,this.metroGeo,era==='current'?this.light:this.body);}
    if(era==='early')this.part('metro-clerestory',e,0,top+.48,0,L*.82,.42,W*.49,look.roof,this.box);
    // 斜面车头（高地板轻轨）：车身前端上部让出约 0.8 m，下部是车头，上面一块后倾的大玻璃
    for(const sx of [1,-1]){if(!(sx>0?trimF:trimR))continue;
      this.part('metro-body',e,sx*(L/2-nose/2),F0+H*.275,0,nose,H*.55,W,look.body,this.metroGeo);
      this.part('train-screen',e,sx*(L/2-nose/2),F0+H*.775,0,.06,Math.hypot(nose,H*.45),W*.88,gl,this.box,this.body,sx*Math.atan2(nose,H*.45));}
    // 色带与车窗：电车是落地大窗与贴地的裙边色带，胶轮车是环绕的大窗，双层车上下两排车窗、两层之间一道色带
    const wx=id==='maglev'?bx:0,wl=id==='maglev'?bl:L;
    const winY=id==='tram'?F0+H*.52:id==='apm'?F0+H*.58:F0+H*.657,winH=id==='tram'?H*.5:id==='apm'?H*.46:era==='early'?.85:1.05,winL=id==='tram'?.84:id==='apm'?.78:era==='early'?.6:.68;
    if(lz>=18)for(const side of [-1,1]){
      if(id==='deck2')this.part('metro-band',e,0,F0+H*.51,side*(W/2+.015),L*.96,.4,.03,look.band,this.box);
      else if(era==='current')this.part('metro-band',e,wx,winY,side*(W/2+.015),wl*.94,winH+.3,.03,look.band,this.box);
      else if(id==='tram')this.part('metro-band',e,0,F0+.45,side*(W/2+.015),L*.96,.3,.03,look.band,this.box);
      else this.part(era==='future'?'metro-glow':'metro-band',e,0,F0+(era==='classic'?1.45:1.35),side*(W/2+.02),L*.96,era==='modern'?.32:.5,.03,look.band,this.box,era==='future'?this.light:this.body);
    }
    if(era==='future'&&k===0&&id==='metro')this.part('metro-nose',e,L/2+.55,F0+1.55,0,1.3,H*.83,W*.885,look.body,this.metroGeo);
    const wc=N?0xffe2a6:c.covered>0?this.cabinTint(look.window,c.covered):look.window;
    if(lz>=22 && !c.fine){this.part('metro-top-windows',e,wx,top+.3,0,wl*.68,.025,W*.28,wc,this.box,this.light);
      for(const side of [-1,1]){const z=side*(W/2+.03);if(id==='deck2'){for(const y of [F0+H*.3,F0+H*.72])this.part('metro-windows',e,0,y,z,L*.74,.85,.03,wc,this.box,this.light);}else this.part('metro-windows',e,wx,winY,z,wl*winL,winH,.03,wc,this.box,this.light);}}
    if(c.fine){
      // 车厢按长度分窗。共用实例批次，限制同屏精细车厢数。
      const n=Math.max(3,Math.round(wl/2.25)),step=wl*.84/n;
      const glass=(x,y,z,w,h)=>this.part('rail-glass',e,x,y,z,w,h,.036,wc,this.box,this.light);
      for(const side of [-1,1]){
        const z=side*(W/2+.034);
        for(let i=0;i<n;i++){
          const x=wx+step*(i+.5-n/2);
          if(id==='deck2'){glass(x,F0+H*.3,z,step*.83,.85);glass(x,F0+H*.72,z,step*.83,.85);}
          else glass(x,winY,z,step*.84,winH);
        }
        this.part('rail-trim',e,0,F0+.34,side*W/2,L*.89,.12,.068,0x434c5a);
      }
      if(!fm.pods&&era!=='early'){
        for(const dir of [-1,1]){
          const x=wx+wl*.26*dir,w=Math.min(2.5,wl*.2);
          this.part('rail-hvac',e,x,top+.47,0,w,.38,W*.61,0xb7c1c7);
          for(const f of [-.28,0,.28])this.part('rail-hvac',e,x+f*w,top+.68,0,w*.14,.045,W*.46,0x546574);
        }
      }
      if(k>0&&j===0)this.part('rail-link',e,L*.5+.77,F0+H*.42,0,1.68,H*.73,W*.68,0x343b44);
      if(!fm.rubber&&id!=='tram')for(const pos of [-.3,.3])for(const axle of [-.78,.78])
        this.part('rail-axles',e,L*pos+axle,.31,0,.62,.62,W*.87,0x202832,this.wheel);
    }
    if(fm.pods&&lz>=18)this.part('train-pod',e,0,top+.42,0,L*(id==='apm'?.4:.5),.5,W*.62,look.roof===look.body?0xc9ced4:look.roof);   // 车顶设备舱（空调、电池）
    if(sec>1&&j<sec-1)this.part('train-bellows',e,-L/2-.18,F0+H*.5,0,.55,H*.94,W*.94,0x3b4148);   // 铰接处的折棚
    if(fm.panto&&lz>=30&&(sec>1?j===(sec>>1):id==='lrv'||k%2===1))this.panto(e,sec>1||id==='lrv'?0:-L*.2,top+.28,W);
    // 走行部：胶轮车近看是黑色胶轮，高地板轻轨车底露出转向架，低地板电车有裙板遮住，地铁近看画转向架
    if(fm.skirt){}   // 跨座式单轨的走行部藏在裙板里
    else if(fm.rubber&&(c.detail||((id==='apm'||id==='brt')&&lz>=40)))for(const x of id==='brt'&&j>0?[-L*.22]:[-L*.3,L*.3])for(const side of [-1,1])this.part('train-tyre',e,x,.42,side*W*.36,.84,.84,.3,0x15181b,this.wheel);
    else if(id==='lrv'&&lz>=22)for(const x of [-L*.3,L*.3])this.part('metro-bogies',e,x,F0*.5,0,2.2,F0*.9,W*.82,0x394957);
    else if(c.detail&&id!=='tram'&&!fm.rubber)for(const x of [-L*.3,L*.3])this.part('metro-bogies',e,x,.34,0,2.5,.55,W*.885,0x394957);
    // 车门；多模块电车只有单数模块开门（中间的悬浮模块没有门）
    if(c.showDoor&&!(id==='tram'&&j%2===1)){
      const dh=Math.min(2.85,H*.8),dy=F0+.25+dh/2;
      for(const side of [-1,1]){
        const open=(!c.doorSide||c.doorSide===side)?c.phase.door:0;
        for(const f of fm.doors){
          const door=wx+(.5-f)*wl;
          if(open>0)this.part('metro-door-opening',e,door,dy,side*(W/2+.035),1.5,dh,.035,look.door,this.box,this.light);
          for(const leaf of [-1,1]){
            const x=door+leaf*(.36+open*.68);
            this.part('metro-doors',e,x,dy,side*(W/2+.05),.68,dh,.055,c.color,this.box,this.light);
            if(c.fine)this.part('rail-glass',e,x,dy+.28,side*(W/2+.09),.49,dh*.42,.025,wc,this.box,this.light);
          }
        }
      }
    }
    if(k===0&&(N||c.covered>.3)&&run){this.part('metro-beam',e,L/2+5,.25,0,10,.04,2.2,0x6e6247,this.box,this.glow);this.part('metro-beam-far',e,L/2+14,.24,0,9,.04,3,0x3a3426,this.box,this.glow);}   // 夜里车头灯照亮前方轨道（v3.4）
    // 车头：圆弧大窗（电车）、两端整面玻璃（胶轮车）、斜面大窗（轻轨，已画）、平头司机室（地铁）；列车最前端亮前照灯，最后端夜里亮尾灯
    const ext=fm.cab==='round'?.76:fm.cab==='glass'?.96:.05,ly=F0+(id==='tram'?.6:id==='apm'?.7:1);
    for(const sx of [1,-1]){if(!(sx>0?cabF:cabR))continue;const xe=sx*L/2;
      if(fm.cab==='round'){this.part('metro-nose',e,sx*(L/2+.35),F0+H*.46,0,.7,H*.9,W*.96,look.body,this.metroGeo);this.part('metro-front-window',e,sx*(L/2+.71),F0+H*.6,0,.035,H*.5,W*.8,gl);}
      else if(fm.cab==='glass'){this.part('metro-nose',e,sx*(L/2+.45),F0+H*.5,0,.9,H*.96,W*.94,look.body,this.metroGeo);this.part('metro-front-window',e,sx*(L/2+.91),F0+H*.56,0,.035,H*.62,W*.84,gl);}
      else if(fm.cab==='bus'&&sx>0){this.part('metro-front-window',e,xe+.025,F0+H*.59,0,.04,H*.59,W*.92,gl);this.part('metro-band',e,xe+.03,F0+H*.93,0,.04,H*.1,W*.92,look.band);}
      else if(!nose&&(sx>0||c.fine))this.part('metro-front-window',e,sx*(L/2+.025),F0+H*.7,0,.035,.9,W*.82,gl);
      if(sx>0&&k===0)for(const z of [-W*.3,W*.3])this.part('metro-lamps',e,xe+ext,ly,z,.06,.22,.3,N?0xfff6d2:0xffffff,this.box,this.light);
      if(sx<0&&k===count-1&&(N||c.fine||c.covered>.3)&&run)for(const z of [-W*.3,W*.3])this.part('metro-tail-lamps',e,xe-ext,ly,z,.06,.18,.25,0xff463c,this.box,this.light);
    }
  }
  // 单臂受电弓（架空接触网供电的车）：底座、下臂、上臂与弓头
  panto(e,x0,yR,W){
    const c=0x2f353c,reach=Math.max(.58,5.4/Math.max(1,e.tall)-yR),r=reach*.5;
    this.part('panto-base',e,x0-.2,yR+.05,0,1,.1,W*.42,0x4a5058);
    for(const side of [1,-1])this.part('panto-arm',e,x0+.08,yR+(side>0?.5:1.5)*r,0,Math.hypot(.96,r),.075,.075,c,this.box,this.body,side*Math.atan2(r,.96));
    this.part('panto-head',e,x0-.4,yR+reach,0,.22,.06,W*.62,c);
  }
  // 蒸汽机车（伦敦大都会铁路式水柜机车，v3.6）：锅炉、烟箱、烟囱、汽包、两侧水柜、司机室、两对动轮与导轮；在地面行驶时烟囱冒烟
  steamLoco(R,e,c){const L=c.length,W=c.fm.w,N=c.N,g=0x2d4a37,blk=0x1d2124;
    this.part('metro-outline',e,0,.18,0,L+.2,.22,W+.15,0x202731,this.metroGeo);
    this.part('steam-frame',e,0,1,0,L,.32,W*.95,blk);
    this.part('steam-boiler',e,L*.08,2.05,0,L*.6,1.55,1.55,g,this.boiler);this.part('steam-boiler',e,L*.41,2.05,0,L*.1,1.6,1.6,blk,this.boiler);
    this.part('steam-chimney',e,L*.42,3.2,0,.5,.9,.5,blk,this.post);this.part('steam-dome',e,L*.08,2.9,0,.7,.55,.7,g,this.sphere);
    for(const side of [-1,1])this.part('steam-tank',e,L*.06,1.7,side*W*.36,L*.42,1.1,.5,g);
    this.part('steam-cab',e,-L*.31,2.2,0,L*.3,2.5,W*.92,g);this.part('steam-cab-roof',e,-L*.31,3.52,0,L*.34,.14,W,blk);
    if(c.lz>=22)for(const side of [-1,1])this.part('metro-windows',e,-L*.31,2.85,side*(W*.46+.02),L*.12,.55,.03,N?0xffe2a6:0x4a5a66,this.box,this.light);
    this.part('steam-buffer',e,L/2+.05,1,0,.12,.45,W*.95,0xa8322a);
    if(c.lz>=18){for(const x of [-L*.18,L*.04])for(const side of [-1,1])this.part('steam-wheel',e,x,.8,side*W*.4,1.6,1.6,.14,0x2a2c2e,this.wheel);for(const side of [-1,1])this.part('steam-wheel',e,L*.33,.48,side*W*.4,.9,.9,.12,0x2a2c2e,this.wheel);}
    for(const z of [-W*.3,W*.3])this.part('metro-lamps',e,L/2+.1,1.45,z,.06,.22,.26,N?0xfff6d2:0xf4efe0,this.box,this.light);
    if(c.phase.state==='run'&&c.raw>=0){const f0=e.fade,tm=R.time||0;for(let i=0;i<2;i++){const f=(tm*.9+i*.5)%1;e.fade=f0*(1-f)*.7;this.part('steam-smoke',e,L*.42-f*5,3.9+f*1.8,0,1+f*2,.8+f*1.4,1+f*2,N?0x7d8287:0xd9dcde,this.sphere);}e.fade=f0;}
  }
  update(R,info){this.reset();const A=CM.agents;if(!A||!R.agentsOn||(R.layerFade||0)>=.5)return;this.group.visible=true;this.t=R.tEase;this.counts={cars:0,pedestrians:0,trainCars:0,passengers:0};const N=!!R.th.night,detail=R.cam.zoom>=70&&R.detail.tier<2,C=CM.CFG.CELL_M,q=this.q,e=this.e;
    if(info.under<.5 && !this.V.nativeCity?.active){const road=A.roadRef;
      this.blink=CM.Settings?.reducedMotion?.() || (R.time||0)% .8<.43;
      if(road)for(const a of A.cars){
        if(a.alpha<=.01 || (a.tunA!=null && a.tunA<=.01))continue;A.carWorld(a,road,q);if(!A.actorVisible(R,q.x,q.y))continue;
        const deck=this.V.decks?.carPose(a,road,q);
        if(deck){q.x+=deck.ox/C;q.y+=deck.oy/C;}
        const y=a.frozen&&a.surfaceY!=null?a.surfaceY:this.surface(R,q.x,q.y,road.links[a.link],deck||null)+.0006,style=CM.Agents.trafficStyle(R,a.kind),ppm=Math.max(.0001,this.pixelsPerMetre(R,q.x,y,q.y)),two=a.kind==='bike'||a.kind==='moto',bus=a.kind==='bus',truck=a.kind==='truck';a.surfaceY=y;
        const tram=a.kind==='tram',length=a.horse?(bus?10.7:6.95):two?(a.kind==='bike'?1.8:2.1):tram?13:bus?11.8:truck?8:4.7,width=a.horse?(bus?2.1:1.6):two?.6:tram?2.3:bus?2.5:truck?2.4:1.85;
        // 保留真实车身结构，以共享的交通世界长度、屏幕宽度决定显示尺寸。
        Object.assign(e,{x:q.x,z:q.y,y,a:q.ang||0,s:1/C,long:(style.length*C+style.width/ppm)/length,wide:style.width/(ppm*width),tall:Math.max(1,style.width/(ppm*width)*.65),underground:false,fade:a.alpha*(a.tunA==null?1:a.tunA)*(1-info.under)*(1-(R.layerFade||0))});
        // 道路车辆不画运动拖影（v3.5 玩家反馈：高倍速下车流被拉成长条很难看），车身始终保持原长；列车仍用拖影
        // 写实近景按车辆原长宽比例显示，避免整辆小车被拉成长条并穿过匝道折角。
        if(this.V.decks?.group.visible){
          const size=U.clamp(style.width/(ppm*width),1,2.25);
          e.long=e.wide=size;e.tall=Math.min(1.4,size);
        }
        if(deck){e.grade=Math.atan(deck.grade*R.tEase);e.gc=Math.cos(e.grade);e.gs=Math.sin(e.grade);}
        this.car(e,a,N,detail);
        e.grade=0;
      }
      const draw=(a,walker)=>{
        if(a.alpha<=.01)return;if(walker)A.walkerWorld(a,q);else U.posAt(a.pts,a.cum,a.s,q);if(!A.actorVisible(R,q.x,q.y))return;
        const y=a.frozen&&a.surfaceY!=null?a.surfaceY:this.surface(R,q.x,q.y,walker?road.links[a.link]:null)+.0006,ppm=Math.max(.0001,this.pixelsPerMetre(R,q.x,y,q.y)),style=CM.Agents.trafficStyle(R,'car'),pitch=Math.sin((R.cam.pitch||52)*Math.PI/180);a.surfaceY=y;
        Object.assign(e,{x:q.x,z:q.y,y,a:q.a||0,s:1/C,long:style.personWidth/(.6*ppm),wide:style.personWidth/(.6*ppm),tall:style.personHeight/(1.81*ppm*Math.max(.25,pitch)),underground:false,fade:a.alpha*(1-info.under)*(1-(R.layerFade||0))});
        this.person(e,a.color||0x8b9db1,a.s*90);
      };for(const a of A.peds)draw(a,false);if(road)for(const a of A.walkers)draw(a,true);
    }
    if(CM.BgTransit&&info.under<.5)CM.BgTransit.draw3D(this,R,N);   // 背景交通：普通铁路列车与渡轮
    this.trains(R,A,N);if(info.under>.3)this.underPeople(R,A,info);
    for(const p of this.pools.values()){
      p.mesh.count=p.used;
      if(!p.used)continue;
      publish(p.mesh.instanceMatrix,p.used);
      publish(p.geo.attributes.actorFade,p.used);
      if(p.mesh.instanceColor)publish(p.mesh.instanceColor,p.used);
    }
  }
  // 地下车站里的人（v3.4，地下视图）：站台上候车的人按这一小时的进站与换乘客流，进出站的人沿「地面出入口 → 通道 → 站厅 → 扶梯 → 站台」走，
  // 换乘站另有在两条线的站台之间经站厅换乘的人。只是代表性的人数（不逐人模拟），位置与 metro3d.js 的地下车站模型一致；暂停时静止
  underStations(C,R){let m=this._ust;if(m&&m.C===C&&m.ver===R.game.fleet?.ver)return m.list;const list=[],byIndex=[],Rn=CM.Renderer;
    if(Rn&&Rn.platformsOf&&C&&C.net)CM.Metro.withSegIndex([C.net],()=>C.stations.forEach((s,k)=>{if(s.v)return;const plats=[];
      for(const p of (Rn.physicalPlatformsOf||Rn.platformsOf)(C.net,s,Array.from(C.stationLines[k]||[]),C.tiers)){
      if(p.t!=='underground')continue;
      const ca=Math.cos(p.a),sa=Math.sin(p.a),off=p.off||0,al=p.al||0,tier=p.tier??CM.Metro.platformTier(C.tiers,s,p.lid);
      const fm=R.lineFormOf(p.lid,C.net),ly=CM.Metro.platLayout(p.mate?'shared':CM.StationDesign?.track(s,p.lid)==='passing'?'passing':CM.Metro.platForm(s,p.lid),fm?.id,fm?.tc,true,CM.StationDesign?.width(s,p.lid),p.deck);
      // 面向可上车的轨道边缘。对双侧均有车的岛台，两侧交错排队。
      const sides=ly.plats.map(([center,half])=>{
        const left=ly.edges.some(x=>Math.abs(x-center+half)<.01);
        const right=ly.edges.some(x=>Math.abs(x-center-half)<.01);
        return left===right?0:left?-1:1;
      });
      const len=CM.Metro.platHalfOf(s,fm,p.lid);
      plats.push({ly,sides,ca,sa,angle:p.a,lid:p.lid,mate:p.mate,coLines:p.coLines,board:0,
        cx:s.x+ca*al-sa*off,cz:s.y+sa*al+ca*off,lead:p.lead,len,tier,
        extent:Math.hypot(al,off)+len+.16});
      }
      if(plats.length){
        plats.sort((a,b)=>a.tier-b.tier);
        const radius=plats.reduce((r,p)=>Math.max(r,p.extent),s.design?1.3:0);
        const st={k,s,plats,radius,lead:plats.find(p=>p.lead&&p.tier===plats[0].tier)||plats[0],
          paired:plats.find(p=>p.mate&&p.ly.inner),access:[],transfer:[]};
        byIndex[k]=st;list.push(st);
      }
    }));
    this._ust={C,list,byIndex,ver:R.game.fleet?.ver};return list;}
  underPeople(R,A,info){
    const g=R.game,model=g&&g.model,net=model&&model.net,C=net&&net.C,W=A.W;if(!C||!W||R.cam.zoom<36||!model.stFlowAt)return;
    const Cc=CM.CFG,CELL=Cc.CELL_M,MH=2/CELL,hh=Cc.metro.height.underground,TO=CM.Metro.tierOffset,PLof=P=>hh+TO('underground',P.tier||0)+1.1*MH,under=U.smooth(R.cam.under),Ys=R.h3*under*R.underDepth,vt=A.vt||0,pal=A.pal||['#4a5568','#2d3748','#9b2c2c','#2b6cb0','#744210','#553c9a','#2f855a'],fade=U.clamp((info.under-.3)/.4,0,1);
    if(CM.Settings?.get('stationModels')===false||W.svc===0)return;
    const flow=CM.StationFlow,small=CM.frameBudget?.small,phone=CM.frameBudget?.touch;
    const busy=CM.frameBudget?.pressure===2||R.detail?.tier===2;
    const limit=small?36:phone?48:64,zoom=R.cam.zoom;
    const density=U.clamp((zoom-36)/155,.10,1);
    let budget=Math.max(0,(busy?64:small?88:phone?112:160)-this.counts.passengers);
    const e=this.ue||(this.ue={}),selected=CM.ui?.selection;
    const queue=this._ustQueue??=[];
    queue.length=0;
    for(const st of this.underStations(C,R)){
      const s=st.s;
      if(!this.visible(R,s.x,s.y,45+st.radius*zoom))continue;
      st.priority=selected?.kind==='station'&&s.id===selected.id?-1:(s.x-R.cam.cx)**2+(s.y-R.cam.cy)**2;
      queue.push(st);
    }
    queue.sort((a,b)=>a.priority-b.priority);
    // 只在可见车站中取样。排队、进出站、换乘共用名额，进站的列车另有门区动画。
    const W3=(p,x,z)=>[p.cx+p.ca*x-p.sa*z,p.cz+p.sa*x+p.ca*z];
    const put=(x,z,h,a,col,ph,alpha=1)=>{
      if(budget<=0||alpha<=0)return;
      const y=h*Ys+.001;
      const clip=R.P(x,z,h*under*R.underDepth,this.screen||(this.screen={}));
      if(clip.x< -18||clip.y< -28||clip.x>R.w+18||clip.y>R.h+28)return;
      budget--;
      Object.assign(e,{x,z,y,a,s:this.displayScale(R,x,y,z,.4,1.5,2.1,16)/CELL,fade:fade*alpha,underground:true,long:1,wide:1,tall:1});
      this.person(e,col,ph);this.counts.passengers++;
    };
    const rampSide=(p,sign)=>{
      const slots=p.ly.plats,b=slots[sign<0?0:slots.length-1];
      return (b[0]||sign*b[1]*.45)/CELL;
    };
    const active=model.live?.per;
    const hasBoard=active?.[W.p0]?.stBoard&&active?.[W.p1]?.stBoard;
    const countAt=(k,name)=>Math.max(0,model.stFlowAt(k,W,name)||0);
    // 从已缓存的折线累计里程查找步行位置。每位行人只定位一次，不在每帧重新测量整条路径。
    const walk=(path,offset,seed)=>{
      const u=(vt*path.speed/CELL/path.len+offset)%1;
      const d=u*path.len,pts=path.pts,lens=path.lens;
      let i=1;while(i+1<pts.length&&lens[i]<d)i++;
      const a=pts[i-1],b=pts[i],t=(d-lens[i-1])/(lens[i]-lens[i-1]||1);
      const h=U.lerp(a[2],b[2],t);if(h>=0)return;
      const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
      put(U.lerp(a[0],b[0],t),U.lerp(a[1],b[1],t),h,angle,pal[seed%pal.length],vt*6+seed,Math.min(1,u*20,(1-u)*20));
    };
    const measure=(pts,ratio=0)=>{
      const lens=[0];let len=0;
      for(let i=1;i<pts.length;i++){
        const a=pts[i-1],b=pts[i];
        len+=Math.hypot(b[0]-a[0],b[1]-a[1],(b[2]-a[2])*.5);
        lens.push(len);
      }
      return {pts,lens,len:len||.001,speed:1.3/U.clamp(ratio,1,1.8)};
    };
    for(const st of queue){
      if(budget<=0)break;
      const {s,k,plats}=st,P0=plats[0],nP=plats.length;
      const fin=countAt(k,'stIn'),fout=countAt(k,'stOut'),fx=countAt(k,'stXfer');
      const board=hasBoard?countAt(k,'stBoard'):fin+fx;
      const moving=fin+fout+fx,volume=Math.max(board,moving);
      const n=Math.min(budget,Math.round(density*flow.sampleCount(volume,limit)));
      if(!n)continue;
      const nWait=Math.min(n,Math.round(n*board*1.5/(moving+board*1.5)));
      const nWalk=n-nWait;
      const CON=hh+TO('underground',P0.tier||0)+5.4*MH,PL=PLof(P0);
      const custom=s.design&&CM.Metro3D?.stationWalk;
      if(custom){
        // 缓存已规划的通路，不做逐帧客流求解。新时段、线网或客流结果改变后才重新取路。
        const stamp=Math.floor(g.clock.minute/60)+24*(g.clock.d+32*g.ym());
        if(st.stamp!==stamp||st.daily!==model.daily||st.live!==model.live){
          const plan=flow.preview(g,s.id,s.design,'live');
          st.stamp=stamp;st.daily=model.daily;st.live=model.live;
          st.walks=[];st.weight=0;
          for(const p of plats)p.board=0;
          if(plan&&!plan.simulated)for(const path of plan.animation||plan.paths||[]){
            if(!(path.flow>0)||path.points.length<2||!path.points.some(a=>a.floor<0))continue;
            const pts=CM.Metro3D.stationWalk(s,path);if(pts.length<2)continue;
            const way=measure(pts,path.ratio);
            way.flow=path.flow;st.weight+=way.flow;st.walks.push(way);
            if(path.kind==='out')continue;
            const lid=path.kind==='in'?path.lid:path.to;
            const serving=plats.filter(p=>p.lid===lid||p.mate===lid||p.coLines?.includes(lid));
            for(const p of serving)p.board+=path.flow/serving.length;
          }
          st.alloc=new Uint8Array(st.walks.length);st.lastCount=-1;
        }
      }
      // 同一人固定相对站台的位置。客流增减只增减队尾，不把原有乘客随机重排。
      let sum=0;
      for(const p of plats)sum+=(p.board||0);
      let acc=0,assigned=0;
      for(let pi=0;pi<nP;pi++){
        const P=plats[pi],seed=k*31+pi;
        acc+=sum?P.board:1;
        const end=Math.round(nWait*acc/(sum||nP)),count=end-assigned;assigned=end;
        for(let j=0;j<count;j++){
          const slot=P.ly.plats[j%P.ly.plats.length],center=slot[0],half=slot[1];
          const side=P.sides[j%P.ly.plats.length]||((Math.floor(j/P.ly.plats.length)+pi)&1?1:-1);
          const along=(((Math.floor(j/P.ly.plats.length)*.61803399+U.hash2(seed,j%P.ly.plats.length,3))%1)-.5)*1.75*P.len;
          const off=(center+side*half*(.25+.45*U.hash2(seed,j,5)))/CELL;
          const wave=P.departure==null?0:U.clamp(1-(vt-P.departure)/80,0,1)*P.boarding;
          const alpha=1-wave*U.clamp((U.hash2(seed,j,17)-.56)*8,0,1);
          put(P.cx+P.ca*along-P.sa*off,P.cz+P.sa*along+P.ca*off,PLof(P),P.angle+side*Math.PI/2+(U.hash2(seed,j,6)-.5)*.48,pal[(U.hash2(seed,j,7)*pal.length)|0],0,alpha);
        }
      }
      if(!nWalk)continue;
      if(custom){
        if(st.lastCount!==nWalk){
          flow.distribute(st.walks,st.weight,nWalk,st.alloc);st.lastCount=nWalk;
        }
        for(let i=0;i<st.walks.length;i++){
          const path=st.walks[i],num=st.alloc[i];
          for(let j=0;j<num;j++)walk(path,(U.hash2(k,i,15)+j*.61803399)%1,k*13+i*5+j);
        }
        continue;
      }
      // 自动生成的老站也沿实体岛台、侧台及扶梯行走。每条示意路径只在首次使用时构造。
      const paired=st.paired,nX=paired||nP>1?Math.round(nWalk*fx/(moving||1)):0;
      const nF=nWalk-nX;
      const nIn=Math.round(nF*fin/(fin+fout||1));
      const P=st.lead,len=P.len;
      for(let j=0;j<nF;j++){
        const inbound=j<nIn,id=inbound?j:(j-nIn),key=id*2+Number(inbound);
        let path=st.access[key];
        if(!path){
          const es=U.hash2(k,id,11)<.5?-1:1,e1=-es,lat=rampSide(P,U.hash2(k,key,12)<.5?-1:1);
          const spot=(U.hash2(k,key,13)-.5)*1.4*len;
          const at=(l,d,h)=>[...W3(P,l,d),h];
          const pts=[at(es*len*.72,.085*e1,-.004),at(es*len*.72,.06*e1,CON),at(es*len*.72,0,CON),
            at(es*len*.56,lat,CON),at(es*len*.22,lat,PL),at(spot,lat,PL)];
          path=st.access[key]=measure(inbound?pts:pts.reverse());
        }
        walk(path,U.hash2(k,key,15),k*7+key);
      }
      const same=paired?Math.round(nX/nP):0;
      for(let j=0;j<same;j++){
        const [center,half]=paired.ly.plats[1];
        const u=(vt*1.3/(half*1.55)+U.hash2(k,j,32))%1,sign=j%2?1:-1,dir=j%4<2?1:-1;
        const p=W3(paired,(U.hash2(k,j,33)-.5)*paired.len*1.2,(sign*center+dir*(u-.5)*half*1.55)/CELL);
        put(p[0],p[1],PLof(paired),paired.angle+dir*Math.PI/2,pal[j%pal.length],vt*6+j);
      }
      for(let j=0;j<nX-same;j++){
        let path=st.transfer[j];
        if(!path){
          const ia=(U.hash2(k,j,21)*nP)|0,a=plats[ia],b=plats[(ia+1+((U.hash2(k,j,22)*(nP-1))|0))%nP];
          const half=(p,salt)=>{
            const lat=rampSide(p,U.hash2(k,j,salt)<.5?-1:1),level=PLof(p),top=p.tier===P0.tier;
            const end=top?(U.hash2(k,j,salt+2)<.5?-1:1):Math.sign(lat);
            const low=top?p.len*.22:.05,high=top?p.len*.56:low+Math.min(p.len*.5,.24);
            return [[...W3(p,(U.hash2(k,j,salt+4)-.5)*p.len,lat),level],[...W3(p,end*low,lat),level],
              [...W3(p,end*high,lat),top?CON:PL]];
          };
          path=st.transfer[j]=measure([...half(a,23),[s.x,s.y,CON],...half(b,24).reverse()]);
        }
        walk(path,U.hash2(k,j,29),k*17+j);
      }
    }
  }
  dispose(){this.resetCity();for(const p of this.pools.values()){p.mesh.dispose();p.geo.dispose();}for(const g of [this.box,this.sphere,this.wheel,this.metroGeo,this.boiler,this.post])g.dispose();for(const m of [this.body,this.dark,this.light,this.glow])m.dispose();this.group.removeFromParent();this.group.clear();this.underground?.clear();this.pools.clear();}
 }
 CM.Actors3D=Actors3D;
})(window.CM);
