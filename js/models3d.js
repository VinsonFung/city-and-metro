'use strict';
// 独立三维地标：按材质合批。程序模型参考真实体量与主要立面特征，不改变地图/经营数据。
(function (CM) {
  const T = window.THREE;
  if (!T) return;
  const complexSite=lm=>['campus','expo','conference'].includes(lm.kind);
  let siteSerial=0;
  function siteVersion(R,lm){
    if(!complexSite(lm)||!R.game||!R.game.city)return null;
    const c=R.game.city,old=R._siteStamp;
    if(old&&old.city===c&&old.road===c.roadVersion&&old.terrain===c.terrainVer&&old.ways===c.roadWays)return old.id;
    const built=c.roadsBuilt.join(''),same=old&&old.city===c&&old.terrain===c.terrainVer&&old.ways===c.roadWays&&old.built===built;
    R._siteStamp={city:c,road:c.roadVersion,terrain:c.terrainVer,ways:c.roadWays,built,id:same?old.id:++siteSerial};return R._siteStamp.id;
  }
  function sitePlan(R,lm){
    if(R.nativeSite&&lm.kind==='campus')return {clear(x,z,w,d,plots=[]){
      return Math.abs(x)+w/2<=lm.w*.49&&Math.abs(z)+d/2<=lm.d*.49&&
        !plots.some(p=>Math.abs(p.x-x)<(w+p.w)/2+2&&Math.abs(p.z-z)<(d+p.d)/2+2);
    }};
    const version=siteVersion(R,lm);if(version==null)return null;
    const cache=R._sitePlans||(R._sitePlans=new WeakMap()),old=cache.get(lm);if(old&&old.version===version)return old;
    const city=R.game.city,C=CM.CFG.CELL_M,angle=(lm.rot||0)*Math.PI/180,ca=Math.cos(angle),sa=Math.sin(angle),radius=Math.hypot(lm.w,lm.d)/C/2+.2,roads=[];
    const local=(x,y)=>{const dx=(x-lm.x)*C,dy=(y-lm.y)*C;return [dx*ca+dy*sa,-dx*sa+dy*ca];};
    for(const k of CM.Geo.query(city.roadWayBk,lm.x-radius,lm.y-radius,lm.x+radius,lm.y+radius)){
      const way=city.roadWays[k],g=city.roadGroups[way.g];if(!city.roadsBuilt[way.g]||(g.flags&2))continue;
      const margin=(g.flags&4?.04:g.cls===4?.1:g.cls===3?.075:.05)*C+3;
      for(let j=0;j+3<way.p.length;j+=2){const a=local(way.p[j],way.p[j+1]),b=local(way.p[j+2],way.p[j+3]);roads.push({a,b,margin});}
    }
    const crosses=(a,b,x0,z0,x1,z1)=>{let lo=0,hi=1;const dx=b[0]-a[0],dz=b[1]-a[1];for(const [p,q]of [[-dx,a[0]-x0],[dx,x1-a[0]],[-dz,a[1]-z0],[dz,z1-a[1]]]){if(Math.abs(p)<1e-10){if(q<0)return false;}else{const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return false;}}return true;};
    const plan={version,clear(x,z,w,d,plots=[]){
      const x0=x-w/2,z0=z-d/2,x1=x+w/2,z1=z+d/2;if(x0<-lm.w*.47||x1>lm.w*.47||z0<-lm.d*.47||z1>lm.d*.47)return false;
      for(const p of plots)if(Math.abs(x-p.x)<(w+p.w)/2+3&&Math.abs(z-p.z)<(d+p.d)/2+3)return false;
      for(const u of [x0,x,x1])for(const v of [z0,z,z1])if(city.waterAt(lm.x+(u*ca-v*sa)/C,lm.y+(u*sa+v*ca)/C))return false;
      return !roads.some(r=>crosses(r.a,r.b,x0-r.margin,z0-r.margin,x1+r.margin,z1+r.margin));
    }};cache.set(lm,plan);return plan;
  }
  // 单位几何体：只取顶点并入合批，不上传 GPU，所有模型共用
  const UNIT_BOX=new T.BoxGeometry(1,1,1),UNIT_ROD=new T.CylinderGeometry(1,1,1,6),UNIT_SPHERE=new T.SphereGeometry(1,24,12),UNIT_TREE=new T.SphereGeometry(1,12,8),UNIT_TREE_LOW=new T.SphereGeometry(1,8,5);
  class Batch {
    constructor() { this.groups = new Map(); this.obj = new T.Object3D(); this.normalMatrix=new T.Matrix3();this.siteScale=1;this.siteX=this.siteZ=0; }
    mat(color, night, emissive) { const m = new T.MeshLambertMaterial({color, side:T.DoubleSide, emissive:night?(emissive||0x000000):0x000000, emissiveIntensity:night?.6:0}); designShade(m, !!(night && emissive)); return m; }
    add(geo, mat, x=0,y=0,z=0,sx=1,sy=1,sz=1,rx=0,ry=0,rz=0) {
      this.obj.position.set(x,y,z); this.obj.scale.set(sx,sy,sz); this.obj.rotation.set(rx,ry,rz); this.obj.updateMatrix();
      this.append(geo,mat,this.obj.matrix);
    }
    bucket(mat){let a=this.groups.get(mat);if(!a){a={p:[],n:[]};this.groups.set(mat,a);}return a;}
    append(geo,mat,matrix){
      const a=this.bucket(mat),p=geo.attributes.position.array,n=geo.attributes.normal.array,idx=geo.index&&geo.index.array,M=matrix.elements,N=this.normalMatrix.getNormalMatrix(matrix).elements,count=idx?idx.length:p.length/3,S=this.siteScale,DX=this.siteX,DZ=this.siteZ;
      for(let j=0;j<count;j++){
        const i=(idx?idx[j]:j)*3,x=p[i],y=p[i+1],z=p[i+2],nx=n[i],ny=n[i+1],nz=n[i+2];
        a.p.push((M[0]*x+M[4]*y+M[8]*z+M[12])*S+DX,M[1]*x+M[5]*y+M[9]*z+M[13],(M[2]*x+M[6]*y+M[10]*z+M[14])*S+DZ);
        const u=(N[0]*nx+N[3]*ny+N[6]*nz)/S,v=N[1]*nx+N[4]*ny+N[7]*nz,w=(N[2]*nx+N[5]*ny+N[8]*nz)/S,L=Math.hypot(u,v,w)||1;a.n.push(u/L,v/L,w/L);
      }
    }
    box(x,y,z,w,h,d,m,ry=0){this.add(UNIT_BOX,m,x,y+h/2,z,w,h,d,0,ry);}
    rod(a,b,r,m){const dv=new T.Vector3().subVectors(b,a),length=dv.length();if(length<1e-6)return;const mid=a.clone().add(b).multiplyScalar(.5);this.obj.position.copy(mid);this.obj.scale.set(r,length,r);this.obj.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),dv.normalize());this.obj.updateMatrix();this.append(UNIT_ROD,m,this.obj.matrix);}
    quad(a,b,c,d,m){this.tri(a,b,c,m);this.tri(a,c,d,m);}
    tri(a,b,c,m){const out=this.bucket(m),ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2],nx=(uy*vz-uz*vy)/this.siteScale,ny=uz*vx-ux*vz,nz=(ux*vy-uy*vx)/this.siteScale,L=Math.hypot(nx,ny,nz)||1;for(const p of [a,b,c]){out.p.push(p[0]*this.siteScale+this.siteX,p[1],p[2]*this.siteScale+this.siteZ);out.n.push(nx/L,ny/L,nz/L);}}
    loft(a,b,m,cap=true){
      const area=a.reduce((sum,p,i)=>{const q=a[(i+1)%a.length];return sum+p[0]*q[2]-q[0]*p[2];},0);
      for(let i=0;i<a.length;i++){const j=(i+1)%a.length;if(area>0)this.quad(a[j],a[i],b[i],b[j],m);else this.quad(a[i],a[j],b[j],b[i],m);}
      if(cap){const shape=b.map(p=>new T.Vector2(p[0],p[2]));for(const f of T.ShapeUtils.triangulateShape(shape,[])){const [i,j,k]=f;if(area>0)this.tri(b[k],b[j],b[i],m);else this.tri(b[i],b[j],b[k],m);}}
    }
    prism(pts,lo,hi,m){this.loft(pts.map(p=>[p[0],lo,p[1]]),pts.map(p=>[p[0],hi,p[1]]),m);}
    finish(lm){const group=new T.Group();for(const [mat,a] of this.groups){const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(a.p,3)).setAttribute('normal',new T.Float32BufferAttribute(a.n,3));g.computeBoundingSphere();const mesh=new T.Mesh(g,mat);mesh.castShadow=true;group.add(mesh);}group.position.set(lm.x,0,lm.y);group.rotation.y=-(lm.rot||0)*Math.PI/180;group.scale.set(1/CM.CFG.CELL_M,2/CM.CFG.CELL_M,1/CM.CFG.CELL_M);return {group,ownedMaterials:[...this.groups.keys()],custom:true};}
  }
  // 设计地标的着色（v3.3，幅度很小）：竖直面离地约 5 m 内略暗（最多一成），与地面的交界更有层次；夜里发光的材质按高度下亮上暗
  // （约 +20% 到 −20%，45 m 以上不再变），像地面投光灯照亮的样子。所有设计地标共用两个着色程序
  function designShade(m, flood) {
    m.onBeforeCompile = function (sh) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDs;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDs = vec2(position.y, abs(normal.y));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vDs;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vDs.y < 0.5) diffuseColor.rgb *= mix(0.9, 1.0, smoothstep(0.0, 5.0, vDs.x));');
      if (flood) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(1.2, 0.8, clamp(vDs.x / 45.0, 0.0, 1.0));');
    };
    m.customProgramCacheKey = function () { return 'cm-design-shade-1' + (flood ? '-f' : ''); };
  }
  // 夜里地标脚下的一圈暖色光晕（v3.3）：加性混合、很淡，像投光灯照亮的地面；示意建筑（任务设施、机场、车站）不加。
  // 材质共用（不随模型释放），几何每个模型一份（随模型释放）
  let GLOW = null;
  function groundGlow(lm) {
    if (!GLOW) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128;
      const g = cv.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
      GLOW = new T.MeshBasicMaterial({ map: tex, color: 0xffcf96, transparent: true, opacity: 0.16, depthWrite: false, blending: T.AdditiveBlending });
    }
    // 光晕铺到楼外约一圈（底面的 1.9 倍，最多约 640 m），楼边处约为中心亮度的八成，再往外淡出；只露出楼外的部分
    const w = Math.max(30, lm.w || 60), d = Math.max(30, lm.d || 60), k = Math.min(1.9, 640 / Math.max(w, d));
    const m = new T.Mesh(new T.PlaneGeometry(w * k, d * k).rotateX(-Math.PI / 2), GLOW);
    m.position.y = 0.3; m.renderOrder = 2; m.castShadow = false; m.receiveShadow = false;
    return m;
  }
  function facade(B,night,seed,color=0xc0d0db,windowOnly=false){
    const mat=B.mat(night?0x35485b:color,false);
    mat.userData.facade=true;mat.userData.night=night;mat.userData.seed=seed;mat.userData.windowOnly=windowOnly;
    // 夜间亮窗的随机种子作为 uniform 传入（v2.4）：以前写进着色器代码与程序缓存键，每个地标各编译一个程序，地标出现时接连卡顿
    const uDark=mat.userData.uDark={value:0};   // 停电、灯火管制（v3.7，eventfx.js）：1 为不亮灯
    mat.onBeforeCompile=sh=>{
      sh.uniforms.uSeed={value:seed};sh.uniforms.uDark=uDark;
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vLocal;varying vec3 vWall;').replace('#include <begin_vertex>','#include <begin_vertex>\nvLocal=position;vWall=normal;');
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform float uSeed;uniform float uDark;varying vec3 vLocal;varying vec3 vWall;');
      const detail=['float axis=abs(vWall.z)>0.5?vLocal.x:vLocal.z;vec2 g=vec2(axis/3.0,vLocal.y/3.8),f=fract(g),fw=max(fwidth(g),vec2(0.001));float close=1.0-smoothstep(0.3,0.8,max(fw.x,fw.y));float pane=smoothstep(0.04,0.04+fw.x,f.x)*(1.0-smoothstep(0.94-fw.x,0.94,f.x))*smoothstep(0.1,0.1+fw.y,f.y);','if(abs(vWall.y)<0.5){diffuseColor.rgb*=mix(vec3(1.04),vec3(0.88,0.94,1.0),pane*close);}'];
      if(windowOnly)detail.push('if(abs(vWall.y)>0.5 || pane*close+0.22*(1.0-close)<0.2) discard;');
      sh.fragmentShader=sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+detail.join('\n'));
      if(night)sh.fragmentShader=sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\nif(abs(vWall.y)<0.5){float rnd=fract(sin(dot(floor(g),vec2(12.9898,78.233))+uSeed)*43758.5453);float lit=step(0.3,rnd);vec3 light=mix(vec3(1.0,0.78,0.47),vec3(0.78,0.9,1.0),step(0.64,rnd));totalEmissiveRadiance+=light*(lit*pane*close*0.85+(1.0-close)*0.25)*(1.0-uDark);}');
    };mat.customProgramCacheKey=()=> 'cm-landmark-facade-3-'+night+'-'+windowOnly;return mat;
  }
  // 自定义发光在自发光贴图之后叠加，和窗光共用事件层的断电状态。
  function poweredEmission(mat,sh,code){
    sh.uniforms.uDark=mat.userData.uDark;
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform float uDark;')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n'+code);
  }
  function towerLights(steel,clock){
    steel.userData.uDark={value:0};
    steel.onBeforeCompile=sh=>{
      sh.uniforms.uTowerTime=clock;
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vTower;').replace('#include <begin_vertex>','#include <begin_vertex>\nvTower=position;');
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform float uTowerTime;varying vec3 vTower;\nvec3 towerRgb(float h){return clamp(abs(fract(h+vec3(0.0,0.666667,0.333333))*6.0-3.0)-1.0,0.0,1.0);}');
      poweredEmission(steel,sh,'float hue=fract(uTowerTime/16.0+vTower.y/540.0+sin(vTower.y/120.0-uTowerTime*0.24)*0.08);totalEmissiveRadiance+=mix(vec3(0.86,0.9,0.96),towerRgb(hue),0.46)*0.88*(1.0-uDark);');
    };
    steel.customProgramCacheKey=()=> 'cm-tower-led-3';
  }
  function tower(lm,R){
    const B=new Batch(),night=!!R.th.night,clock={value:0},steel=B.mat(night?0x273747:0xf1f3f6,false),core=B.mat(night?0x34435a:0xd2dae2,false),glass=facade(B,night,29,0xb4c8d5),base=B.mat(night?0x3c4655:0xdfe5e8,false),lamp=B.mat(0xff4646,true,0xff3030);
    if(night)towerLights(steel,clock);
    const V=(x,y,z)=>new T.Vector3(x,y,z),H=454,waist=280/H;
    const point=(t,a)=>{const d=t-waist,rx=Math.sqrt(13.5*13.5+3692*d*d),rz=Math.sqrt(10.5*10.5+2057*d*d),angle=a+t*Math.PI*.9;return V(Math.cos(angle)*rx,t*H,Math.sin(angle)*rz);};
    const columns=16,steps=16,braces=8,rings=20,sides=24;
    for(let j=0;j<columns;j++)for(let k=0;k<steps;k++)B.rod(point(k/steps,j/columns*Math.PI*2),point((k+1)/steps,j/columns*Math.PI*2),.75,steel);
    for(let j=0;j<braces;j++)for(let k=0;k<steps;k++){const a=j/braces*Math.PI*2-k/steps*Math.PI*1.45,b=j/braces*Math.PI*2-(k+1)/steps*Math.PI*1.45;B.rod(point(k/steps,a),point((k+1)/steps,b),.42,steel);}
    for(let k=1;k<=rings;k++)for(let j=0;j<sides;j++)B.rod(point(k/rings,j/sides*Math.PI*2),point(k/rings,(j+1)/sides*Math.PI*2),.45,steel);
    const cylinder=new T.CylinderGeometry(6.5,7.5,440,16);B.add(cylinder,core,0,220,0);cylinder.dispose();
    for(const [y,r,h] of [[423,28,7],[443,27,5]]){const g=new T.CylinderGeometry(r,r,h,36,true);B.add(g,glass,0,y+h/2,0,1,1,.78);g.dispose();}
    const antenna=new T.CylinderGeometry(.4,1.45,146,10);B.add(antenna,steel,0,527,0);antenna.dispose();
    // 塔顶水平摩天轮的倾斜轨环与球舱，避免把观光层画成普通圆柱电视塔。
    const rail=new T.TorusGeometry(25,.28,5,24);B.add(rail,steel,0,457,0,1,.8,1,Math.PI/2+.08);rail.dispose();
    const capsule=new T.SphereGeometry(1,6,6);for(let i=0;i<16;i++){const a=i/16*Math.PI*2;B.add(capsule,glass,Math.cos(a)*25,459+Math.sin(a)*2,Math.sin(a)*20,1.8,2.3,1.8);}capsule.dispose();
    B.box(0,0,0,84,1.2,64,base);const red=new T.SphereGeometry(.55,8,6);B.add(red,lamp,0,600,0);red.dispose();
    const model=B.finish(lm);model.animate=R=>{clock.value=R.time*(CM.Settings&&CM.Settings.reducedMotion()?.25:1);};model.lightTime=clock;model.kind='canton-tower';return model;
  }
  function finance(lm,R){
    const B=new Batch(),N=!!R.th.night,glass=facade(B,N,17,0xc0d0d9),white=B.mat(N?0xa3adba:0xebe8de,N,0x3c3932),podium=B.mat(N?0x657281:0xd6dce0,false),roof=B.mat(N?0x465463:0xb8c5cf,false),light=B.mat(0xdde8ed,N,0xb8d7ee);
    B.box(0,0,0,76,21,68,podium);
    // 办公、住宅、酒店的体量在不同方向退台，肩部及塔冠为斜面；竖向浅色陶土肋连续到顶。
    const rect=(x,w,d,y)=>[[x-w/2,y,-d/2],[x+w/2,y,-d/2],[x+w/2,y,d/2],[x-w/2,y,d/2]],profile=[[21,286,72,62,0],[304,389,64,56,-4],[408,504,52,48,-10],[516,530,43,42,-14]];
    for(let i=0;i<profile.length;i++){const [lo,hi,w,d,x]=profile[i];
      if(i){const prev=profile[i-1];B.loft(rect(prev[4],prev[2],prev[3],prev[1]),rect(x,w,d,lo),glass);B.box(x,lo-.6,0,w+1.2,1.2,d+1.2,white);}
      const top=(u)=>hi-(i===3?(u-(x-w/2))/w*9:0);const bottom=rect(x,w,d,lo),upper=rect(x,w,d,hi).map(p=>[p[0],top(p[0]),p[2]]);B.loft(bottom,upper,glass);
      for(const side of [-1,1]){for(let n=0;n<=Math.round(w/3.2);n++){const u=x-w/2+n*w/Math.round(w/3.2);B.box(u,lo,side*(d/2+.2),.46,top(u)-lo,.9,white);}for(let n=0;n<=Math.round(d/3.2);n++){const v=-d/2+n*d/Math.round(d/3.2);B.box(x+side*(w/2+.2),lo,v,.9,top(x+side*w/2)-lo,.46,white);}}
      for(const side of [-1,1])B.rod(new T.Vector3(x-w/2,top(x-w/2),side*d/2),new T.Vector3(x+w/2,top(x+w/2),side*d/2),.5,i===3?light:white);
      if(i===3)for(let n=1;n<5;n++)B.box(x-w/2+n*w/5,lo-6,0,.35,6,d*.85,roof);
    }
    for(let j=0;j<5;j++){B.box(-8,2+j*3.5,34.2,58,1,1.2,white);B.box(-8,2+j*3.5,-34.2,58,1,1.2,white);}
    for(const x of [-28,-14,0,14,28])B.box(x,0,34.7,.8,18,1,white);
    const model=B.finish(lm);model.kind='ctf';model.design=2;return model;
  }
  function libraryStone(B,N){
    const m=B.mat(N?0x8a939d:0xe3e2da,N,0x35312b);
    if(N)m.userData.uDark={value:0};
    m.onBeforeCompile=sh=>{
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vLibrary;varying vec3 nLibrary;').replace('#include <begin_vertex>','#include <begin_vertex>\nvLibrary=position;nLibrary=normal;');
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vLibrary;varying vec3 nLibrary;');
      sh.fragmentShader=sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nfloat row=floor(vLibrary.y/0.7),axis=abs(nLibrary.x)>0.5?vLibrary.z:vLibrary.x;vec2 g=vec2(axis/8.0+fract(sin(row*17.1)*478.2),vLibrary.y/0.7),fw=max(fwidth(g),vec2(0.0001)),f=fract(g);float slot=step(0.46,fract(sin(floor(g.x)*71.3+row*19.7)*437.8))*smoothstep(0.1,0.1+fw.x,f.x)*(1.0-smoothstep(0.88-fw.x,0.88,f.x))*smoothstep(0.3,0.3+fw.y,f.y)*(1.0-smoothstep(0.82-fw.y,0.82,f.y));float detail=1.0-smoothstep(0.3,0.7,max(fw.x,fw.y));if(abs(nLibrary.y)<0.5)diffuseColor.rgb*=mix(vec3(1.0),vec3(0.44,0.57,0.66),slot*detail);');
      if(N)poweredEmission(m,sh,'if(abs(nLibrary.y)<0.5)totalEmissiveRadiance+=vec3(1.0,0.84,0.63)*(slot*detail*0.75+(1.0-detail)*0.12)*(1.0-uDark);');
    };
    m.customProgramCacheKey=()=> 'cm-library-stone-'+N;
    return m;
  }
  function library(lm,R){
    const B=new Batch(),N=!!R.th.night,stone=libraryStone(B,N),edge=B.mat(N?0x9ca7b1:0xf0eee7,false),glass=facade(B,N,37,0xb4c8d4),floor=B.mat(N?0x394957:0xd5dde1,false);
    B.box(0,0,0,144,1.1,86,floor);
    // 两个向中庭倾靠的弧形体量、贯通的峡谷与北侧 V 形切口，外墙是细密横向石材书页。
    const outline=(wing,t)=>{const pts=[],side=wing?1:-1;for(let j=0;j<=12;j++){const z=-38+j*76/12,curve=Math.cos(z/76*Math.PI)*5,x=side*(61+curve-3*t);pts.push([x,z]);}for(let j=12;j>=0;j--){const z=-38+j*76/12,curve=Math.sin((z+12)/76*Math.PI)*6,gap=10-4*t+(wing&&z<-8&&t>.5?(t-.5)*18*(1-(-z-8)/30):0);pts.push([side*(gap+curve),z]);}return pts;};
    for(let wing=0;wing<2;wing++)for(let k=0;k<10;k++){const lo=1.1+k*4.85,hi=lo+4.85,low=outline(wing,k/10).map(p=>[p[0],lo,p[1]]),upper=outline(wing,(k+1)/10).map(p=>[p[0],hi,p[1]]);B.loft(low,upper,stone);const seam=outline(wing,(k+1)/10);for(let j=0;j<seam.length;j++){const a=seam[j],b=seam[(j+1)%seam.length];B.rod(new T.Vector3(a[0],hi,a[1]),new T.Vector3(b[0],hi,b[1]),.12,edge);}}
    B.box(0,1.1,-36,22,47,1,glass);for(let k=1;k<10;k++)B.box(0,1.1+k*4.85,-22+(k%3)*14,24,.7,3.2,edge);
    B.quad([-9,49,-38],[9,49,-38],[7,50,38],[-7,50,38],glass);for(let i=-30;i<=30;i+=6)B.rod(new T.Vector3(-8,49,i),new T.Vector3(8,49,i),.15,edge);
    for(let j=-3;j<=3;j++){const z=j*10;B.box(-54,1,z,.9,4,8,floor);B.box(54,1,z,.9,4,8,floor);}
    const model=B.finish(lm);model.kind='guangzhou-library';model.design=2;return model;
  }
  function westTower(lm,R){
    const B=new Batch(),N=!!R.th.night,H=lm.h||440,glass=facade(B,N,43,0xb9d0de),steel=B.mat(N?0x899fb5:0xdce5ec,false),base=B.mat(N?0x4c5d6f:0xd0dbe2,false),n=24,levels=10;
    const point=(t,a)=>{const r=32*(1+.105*Math.cos(3*a))*(1-.09*t*t);return new T.Vector3(Math.cos(a)*r,t*H,Math.sin(a)*r);};
    for(let k=0;k<levels;k++)for(let j=0;j<n;j++){const a=j/n*Math.PI*2,b=(j+1)/n*Math.PI*2;B.quad(point(k/levels,a).toArray(),point(k/levels,b).toArray(),point((k+1)/levels,b).toArray(),point((k+1)/levels,a).toArray(),glass);}
    const fins=9,steps=12;for(let j=0;j<fins;j++)for(const sign of [-1,1])for(let k=0;k<steps;k++){const a=j/fins*Math.PI*2+sign*k/steps*1.35,b=j/fins*Math.PI*2+sign*(k+1)/steps*1.35;B.rod(point(k/steps,a),point((k+1)/steps,b),.23,steel);}
    const cap=Array.from({length:n},(_,j)=>point(1,j/n*Math.PI*2).toArray());for(const f of T.ShapeUtils.triangulateShape(cap.map(p=>new T.Vector2(p[0],p[2])),[]))B.tri(cap[f[2]],cap[f[1]],cap[f[0]],steel);
    for(let j=0;j<n;j++)B.rod(point(1,j/n*Math.PI*2),point(1,(j+1)/n*Math.PI*2),.35,steel);
    B.box(0,0,0,60,2,60,base);const model=B.finish(lm);model.kind='guangzhou-ifc';model.design=2;return model;
  }
  function museum(lm,R){
    const B=new Batch(),N=!!R.th.night,red=B.mat(N?0x946b60:0xb8756b,N,0x3f261d),edge=B.mat(N?0xb8967b:0xc48c7f,N,0x54422a),dark=B.mat(N?0x353e48:0x705c5d,false),glass=facade(B,N,59,0xc0d0d9),floor=B.mat(N?0x586476:0xd5d8d6,false);
    B.box(0,0,0,144,1.2,124,floor);B.box(0,1.2,0,72,12,66,glass);for(const x of [-39,39])for(const z of [-32,32])B.box(x,1.2,z,4.5,13,5,floor);
    B.box(0,14,0,130,28,112,red);B.box(0,42,0,128,1.2,110,edge);
    for(const side of [-1,1])for(let k=0;k<11;k++){const x=-56+k*11,h=5+(k%4)*2.1,y=20+(k%3)*2;B.box(x,y,side*56.2,3.5,h,.5,dark);B.box(x+3.8,18,side*56.5,1.1,20,.8,edge);}
    for(const side of [-1,1])for(let k=0;k<8;k++){const z=-45+k*13;B.box(side*65.2,21+(k%3)*2,z,.45,8+(k%4)*2,3.8,dark);}
    for(let j=0;j<7;j++)for(const side of [-1,1])B.box(-52+j*17,15.5,side*56.8,7,1,.7,dark);
    const model=B.finish(lm);model.kind='guangdong-museum';model.design=2;return model;
  }
  function opera(lm,R){
    const B=new Batch(),N=!!R.th.night,stone=B.mat(N?0x8694a2:0xd9e0e3,N,0x2e343a),dark=B.mat(N?0x758494:0xc2cdd4,N,0x252c32),glass=facade(B,N,71,0xa7bbc8),seam=B.mat(N?0xc2bdb0:0xb4c3cd,N,0x655846),floor=B.mat(N?0x3a4a5d:0xe0e5e7,false);
    B.box(0,0,0,194,1,150,floor);
    // 广州大剧院的大小双砾石：倾斜、不对称的三角网格外壳，玻璃切面朝向中间步行空间。
    for(const [cx,cz,rx,rz,H] of [[-30,5,61,64,43],[58,-20,31,40,26]]){
      const n=18,rings=[];for(let k=0;k<7;k++){const t=k/6,y=1+t*H,scale=Math.pow(Math.max(.002,1-t*t),.55),ring=[];for(let j=0;j<n;j++){const a=j/n*Math.PI*2,r=1+.06*Math.sin(3*a);ring.push([cx+Math.cos(a)*rx*scale*r+t*9,y+Math.cos(a)*t*(1-t)*9,cz+Math.sin(a)*rz*scale*r-t*8]);}rings.push(ring);}
      for(let k=0;k<6;k++)for(let j=0;j<n;j++){const next=(j+1)%n,a=rings[k][j],b=rings[k][next],c=rings[k+1][next],d=rings[k+1][j],glazed=(cx<0?j<4||j>14:j>=6&&j<=12)&&k<4,mat=glazed?glass:(k+j)%3?stone:dark;
        B.tri(a,b,c,mat);B.tri(a,c,d,mat);for(const [p,q] of [[a,b],[a,c],[a,d]])B.rod(new T.Vector3(...p),new T.Vector3(...q),.12,seam);
      }
    }const model=B.finish(lm);model.kind='guangzhou-opera';model.design=2;return model;
  }
  function hongkongTower(lm,R){
    const B=new Batch(),N=!!R.th.night,glass=facade(B,N,83,lm.id==='hk_cp'?0xb5c3c0:0xb7cbd7),steel=B.mat(N?0x93a9bb:0xe0e7eb,false),base=B.mat(N?0x526171:0xd7dde1,false),V=(p)=>new T.Vector3(...p);
    if(lm.id==='hk_boc'){
      B.box(0,0,0,58,10,58,base);const corner=[[-25,-25],[25,-25],[25,25],[-25,25]],height=[315,288,225,195];
      for(let i=0;i<4;i++){const a=corner[i],b=corner[(i+1)%4],top=[[a[0],height[i]-22,a[1]],[b[0],height[i]-22,b[1]],[0,height[i],0]],bottom=[[a[0],10,a[1]],[b[0],10,b[1]],[0,10,0]];B.loft(bottom,top,glass);for(let j=0;j<3;j++)B.rod(V(top[j]),V(top[(j+1)%3]),.55,steel);B.rod(V(bottom[0]),V(top[0]),.65,steel);
        for(let y=18;y+52<height[i]-22;y+=52){const aa=[a[0],y,a[1]],bb=[b[0],y+52,b[1]],cc=[a[0],y+52,a[1]],dd=[b[0],y,b[1]];B.rod(V(aa),V(bb),.42,steel);B.rod(V(cc),V(dd),.42,steel);}
      }for(const x of [-7,7])B.rod(new T.Vector3(x,299,-7),new T.Vector3(x,367,-7),.65,steel);
    }else if(lm.id==='hk_cp'){
      const triangle=(r,y)=>Array.from({length:3},(_,j)=>[Math.cos(j*Math.PI*2/3-Math.PI/2)*r,y,Math.sin(j*Math.PI*2/3-Math.PI/2)*r]);
      B.box(0,0,0,62,18,62,base);B.loft(triangle(33,18),triangle(33,280),glass);B.loft(triangle(33,280),triangle(3,310),steel);
      for(let j=0;j<3;j++){const a=j*Math.PI*2/3-Math.PI/2;B.rod(new T.Vector3(Math.cos(a)*33,18,Math.sin(a)*33),new T.Vector3(Math.cos(a)*33,280,Math.sin(a)*33),.6,steel);}B.rod(new T.Vector3(0,310,0),new T.Vector3(0,374,0),.65,steel);
    }else if(lm.id==='hk_ifc'){
      const ring=(r,y)=>Array.from({length:32},(_,j)=>{const a=j*Math.PI/16;return [Math.sign(Math.cos(a))*Math.pow(Math.abs(Math.cos(a)),.55)*r,y,Math.sign(Math.sin(a))*Math.pow(Math.abs(Math.sin(a)),.55)*r];});
      B.box(0,0,0,66,12,62,base);const sections=[[12,30],[290,28],[365,23],[398,18]];for(let i=0;i+1<sections.length;i++)B.loft(ring(sections[i][1],sections[i][0]),ring(sections[i+1][1],sections[i+1][0]),glass);
      for(let j=0;j<16;j++){const a=j*Math.PI/8;B.rod(new T.Vector3(Math.cos(a)*18,378,Math.sin(a)*18),new T.Vector3(Math.cos(a)*16,412-(j%4===0?0:5),Math.sin(a)*16),.65,steel);}
    }else{
      const ring=(w,y)=>[[-w/2+4,y,-w/2],[w/2-4,y,-w/2],[w/2,y,-w/2+4],[w/2,y,w/2-4],[w/2-4,y,w/2],[-w/2+4,y,w/2],[-w/2,y,w/2-4],[-w/2,y,-w/2+4]];
      B.box(0,0,0,72,14,70,base);B.loft(ring(60,14),ring(60,412),glass);B.loft(ring(60,412),ring(51,474),glass);B.loft(ring(51,474),ring(48,484),steel);
      for(const side of [-1,1])for(let n=-24;n<=24;n+=4){B.box(n,14,side*30.2,.3,398,.4,steel);B.box(side*30.2,14,n,.4,398,.3,steel);}
    }const model=B.finish(lm);model.kind=lm.id;model.design=2;return model;
  }
  // All landmarks share these metre-based architectural parts. Keep silhouette, restrained
  // colours and real openings in geometry; the Canvas fallback projects this same mesh.
  class Design {
    constructor(lm,R){
      this.lm=lm;this.R=R;this.B=new Batch();this.N=!!R.th.night;
      this.site=complexSite(lm)?sitePlan(R,lm):null;this.plots=[];
      this.cache={};
      // 任务设施、机场与车站的示意建筑夜里不打泛光（只留窗光、招牌与灯具），不比真实地标更亮
      this.quiet=this.N&&!!(lm.fac||lm.kind==='airport'||lm.kind==='terminal'||lm.kind==='station2');
    }
    box(x,z,w,d,y,h,m=this.stone){if(w>0&&d>0&&h>0)this.B.box(x,y,z,w,h,d,m);}
    plot(x,z,w,d,draw){
      if(!this.site){draw();return true;}
      for(const scale of [1,.85,.7,.55,.4])for(const [dx,dz]of [[0,0],[35,0],[-35,0],[0,35],[0,-35],[70,0],[-70,0],[0,70],[0,-70],[35,35],[-35,35],[35,-35],[-35,-35],[70,35],[-70,35],[70,-35],[-70,-35]]){
        const px=x+dx,pz=z+dz;if(!this.site.clear(px,pz,w*scale,d*scale,this.plots))continue;
        this.B.siteScale=scale;this.B.siteX=px-x*scale;this.B.siteZ=pz-z*scale;this.inPlot=true;
        try{draw();}finally{this.B.siteScale=1;this.B.siteX=this.B.siteZ=0;this.inPlot=false;}
        this.plots.push({x:px,z:pz,w:w*scale,d:d*scale});return true;
      }return false;
    }
    rect(x,z,w,d,y){return [[x-w/2,y,z-d/2],[x+w/2,y,z-d/2],[x+w/2,y,z+d/2],[x-w/2,y,z+d/2]];}
    ring(x,z,rx,rz,y,n=32,rot=0){return Array.from({length:n},(_,j)=>{const a=j/n*Math.PI*2+rot;return [x+Math.cos(a)*rx,y,z+Math.sin(a)*rz];});}
    taper(x,z,w,d,w1,d1,y,h,m=this.stone){this.B.loft(this.rect(x,z,w,d,y),this.rect(x,z,w1,d1,y+h),m);}
    cyl(x,z,r,y,h,m=this.stone,rz=r,n=24,r1=r){this.B.loft(this.ring(x,z,r,rz,y,n),this.ring(x,z,r1,rz*r1/r,y+h,n),m);}
    rod(a,b,r,m=this.white){this.B.rod(new T.Vector3(...a),new T.Vector3(...b),r,m);}
    sphere(x,z,y,rx,ry,rz,m=this.glass){this.B.add(UNIT_SPHERE,m,x,y,z,rx,ry,rz);}
    dome(x,z,rx,rz,y,h,m=this.white){
      let prev=this.ring(x,z,rx,rz,y);for(let j=1;j<=10;j++){const a=j/10*Math.PI/2,next=this.ring(x,z,Math.max(.025,rx*Math.cos(a)),Math.max(.025,rz*Math.cos(a)),y+h*Math.sin(a));this.B.loft(prev,next,m,j===10);prev=next;}
    }
    roof(x,z,w,d,y,h,m=this.tile,up=.75){
      // Segmented concave eaves, a narrow ridge and lifted corners instead of a flat pyramid.
      const outline=(t,yy)=>{const a=w*(1-.74*t)/2,b=d*(1-.94*t)/2,lift=(1-t)*(1-t)*up;return [[x-a,yy+lift,z-b],[x+a,yy+lift,z-b],[x+a,yy+lift,z+b],[x-a,yy+lift,z+b]];};
      let prev=outline(0,y);for(let j=1;j<=4;j++){const t=j/4,next=outline(t,y+h*Math.pow(t,.75));this.B.loft(prev,next,m,j===4);prev=next;}
      this.rod([x-w*.16,y+h+.2,z],[x+w*.16,y+h+.2,z],.32,m);
      for(const a of [-1,1])this.rod([x+a*w*.38,y+h*.23,z-d*.38],[x+a*w*.5,y+up+.35,z-d*.5],.22,m);
      if(this.N)for(const side of [-1,1])this.box(x,z+side*d*.46,w*.85,.18,y+.15,.16,this.lamp);
    }
    octRoof(x,z,r,y,h,m=this.blue,n=8){
      const a=this.ring(x,z,r,r,y,n,Math.PI/n),b=this.ring(x,z,r*.62,r*.62,y+h*.33,n,Math.PI/n),c=this.ring(x,z,.2,.2,y+h,n,Math.PI/n);
      this.B.loft(a,b,m,false);this.B.loft(b,c,m);for(let j=0;j<n;j++)this.rod(a[j],b[j],.15,this.gold);
    }
    windows(x,z,w,d,y,h,cols=8,rows=3){
      if(['campus','expo','conference'].includes(this.lm.kind)||this.lm.fac){
        // 大型场地与任务设施示意建筑的重复窗格交给同一材质；保留窗光与立面节奏，避免成千上万的窗框三角形。
        if(!this.windowBand)this.windowBand=facade(this.B,this.N,37,0x748798,true);
        for(const side of [-1,1])this.box(x,z+side*(d/2+.07),w*.92,.08,y,h,this.windowBand);
        return;
      }
      cols=Math.max(1,Math.min(28,cols));rows=Math.max(1,Math.min(12,rows));
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const xx=x-w/2+(i+.5)*w/cols,yy=y+(j+.42)*h/rows,m=this.N&&((i*7+j*13)%11<7)?this.lamp:this.dark;
        for(const side of [-1,1])this.box(xx,z+side*(d/2+.06),w/cols*.4,.12,yy,h/rows*.45,m);
      }
    }
    columns(x,z,w,d,y,h,n=8,m=this.white){for(let j=0;j<n;j++){const xx=x-w/2+j*w/(n-1);for(const s of [-1,1]){this.cyl(xx,z+s*d/2,.65,y,h,m,.65,8);this.box(xx,z+s*d/2,2,2,y+h-.4,.5,m);}}}
    cornice(x,z,w,d,y,m=this.white){this.box(x,z,w+1.4,d+1.4,y,.6,m);if(this.N)for(const side of [-1,1])this.box(x,z+side*(d/2+.72),w,.12,y+.05,.14,this.lamp);}
    steps(x,z,w,d,n=5,h=2){for(let j=0;j<n;j++)this.box(x,z,w-j*1.3,d-j*1.3,j*h/n,h/n,this.stone);}
    tree(x,z,r=3){if(this.site&&!this.inPlot&&!this.site.clear(x,z,r*2,r*2,this.R.nativeSite?this.plots:undefined))return;this.cyl(x,z,.35,0,4,this.wood,.35,6);this.B.add(this.lm.fac?UNIT_TREE_LOW:UNIT_TREE,this.green,x,6,z,r,4,r);}
    plaza(w,d){if(!this.site&&!this.R.nativeSite)this.box(0,0,w,d,0,.35,this.paving);}
    finish(kind=this.lm.id){
      if(this.N){const w=Math.min(24,this.lm.w*.3),z=Math.min(24,this.lm.d*.28);for(const side of [-1,1]){if(this.site&&!this.site.clear(side*w,z,3,3))continue;this.box(side*w,z,.8,.8,0,1.3,this.slate);this.box(side*w,z,1.1,1.1,1.3,.22,this.lamp);}}
      const out=this.B.finish(this.lm);out.kind=kind;out.design=2;out.siteVersion=this.site&&this.site.version;out.sitePlots=this.plots;
      if(this.N&&!this.quiet&&!this.lm.fac&&!this.R.nativeSite)out.group.add(groundGlow(this.lm));   // 夜里脚下的光晕（v3.3）
      return out;
    }
  }

  // 常用材质用到时才创建，一个模型通常只用其中几种。[白天色, 夜间色, 夜间泛光, 示意建筑夜里压暗]
  const DESIGN_MATS={stone:[0xe1dfd5,0x89909a,0x8f7b60,1],white:[0xf0eee7,0xadb6c0,0xa2947b,1],concrete:[0xcbd4dc,0x707e8c,0x42505e,1],slate:[0x899baa,0x455466],brick:[0xb78679,0x865f59,0x73543f,1],red:[0xc68d7c,0xa16d60,0x855b43,1],wood:[0x9d8874,0x74635b],tile:[0x7f9f96,0x536c68,0x474f43,1],blue:[0x6c8db0,0x4c6a8d,0x3f5675,1],gold:[0xd0b88a,0xc1ab7e,0x604a21,1],lamp:[0xbdcbd2,0xf4ddae,0xe6bb79],cool:[0xc2d6de,0xc9e1f0,0x8dabc3],green:[0x91b69a,0x36594c],paving:[0xd9dfe0,0x444f5c],dark:[0x91a6b5,0x293c50]};
  for(const name of Object.keys(DESIGN_MATS))Object.defineProperty(Design.prototype,name,{get(){
    if(this.cache[name])return this.cache[name];
    const [day,night,glow,dim]=DESIGN_MATS[name],mat=this.B.mat(this.N?night:day,glow==null?false:this.N,glow);
    if(dim&&this.quiet)mat.emissiveIntensity=.1;
    return this.cache[name]=mat;
  }});
  Object.defineProperty(Design.prototype,'glass',{get(){return this.cache.glass||(this.cache.glass=facade(this.B,this.N,Array.from(this.lm.id).reduce((s,c)=>s+c.charCodeAt(0),0),0xb6cbd8));}});

  function heritage(lm,R){
    const K=new Design(lm,R),id=lm.id,w=Math.min(lm.w*.85,220),d=Math.min(lm.d*.84,240);
    K.plaza(w+8,d+8);
    if(id==='qw_zl'){
      K.steps(0,0,39,39);K.box(0,0,20,20,2,27,K.brick);K.cornice(0,0,20,20,28);K.box(0,0,15,15,29,9,K.white);K.roof(0,0,21,21,38,7,K.slate);clock(K,0,10.15,32,2.8);return K.finish();
    }
    if(lm.kind==='pagoda'){
      const profiles={lrs:[9,57,9,7,K.red,K.tile],hz_liuhe:[13,60,12,0,K.brick,K.wood],hz_leifeng:[5,72,16,0,K.stone,K.gold],wh_baotong:[7,43,8,0,K.brick,K.tile],sh_longhua:[7,41,9,0,K.brick,K.wood]};
      const [floors,H,r,x,body,roof]=profiles[id]||[7,lm.h||50,10,0,K.stone,K.tile],yy=3,step=(H-8)/floors;
      K.cyl(x,0,r+5,0,yy,K.stone,r+5,8);for(let j=0;j<floors;j++){const rr=r*(1-j*.035),y=yy+j*step;K.cyl(x,0,rr,y,step*.68,body,rr,8);K.cyl(x,0,rr+1,y+step*.62,.6,K.white,rr+1,8);K.B.loft(K.ring(x,0,rr+3,rr+3,y+step*.7,8,Math.PI/8),K.ring(x,0,rr*.8,rr*.8,y+step,8,Math.PI/8),roof);for(let a=0;a<8;a++){const t=(a+.5)/8*Math.PI*2,xx=x+Math.cos(t)*rr*.925,zz=Math.sin(t)*rr*.925;K.rod([xx,y+1,zz],[xx,y+step*.62,zz],.22,K.wood);K.B.box(xx,y+step*.24,zz,.8,step*.32,.8,K.N?K.lamp:K.dark);}}
      K.rod([x,H-5,0],[x,H+2,0],.45,K.gold);
      if(id==='lrs'||id==='sh_longhua'){const xx=id==='lrs'?-36:0,zz=id==='lrs'?-10:-58;K.box(xx,zz,44,24,0,8,K.stone);K.roof(xx,zz,50,30,8,6,K.tile);}
      return K.finish();
    }
    if(lm.kind==='minaret'){
      K.box(-18,0,38,30,0,8,K.white);K.roof(-18,0,42,34,8,4,K.tile);K.cyl(22,0,4.3,0,30,K.white,4.3,32,3.6);K.cyl(22,0,5.2,28,1.4,K.stone);K.dome(22,0,4.2,4.2,31,4,K.white);K.cyl(22,0,1.8,35,2.5,K.white);return K.finish();
    }
    if(lm.kind==='tower'){
      const yellow=id==='wh_yhl',floors=5,H=yellow?51:28,rx=yellow?22:21,rz=yellow?22:14,body=K.red,tile=yellow?K.gold:K.tile;
      K.steps(0,0,rx*2+12,rz*2+12,6,4);for(let j=0;j<floors;j++){const ww=rx*2-j*(yellow?3:2),dd=rz*2-j*2.1,y=4+j*(H-4)/floors,h=(H-4)/floors;K.box(0,0,ww*.84,dd*.84,y,h*.65,body);K.columns(0,0,ww*.9,dd*.88,y,h*.7,6,K.red);K.roof(0,0,ww+6,dd+6,y+h*.68,h*.32,tile,1.2);if(yellow&&j<3){K.roof(0,0,ww+11,dd*.6,y+h*.55,h*.32,tile);}}
      K.rod([0,H,0],[0,H+3,0],.4,K.gold);return K.finish();
    }
    if(id==='tp_grand'){
      K.box(0,0,141,64,0,49,K.red);K.windows(0,0,138,64,5,41,24,10);for(let j=0;j<10;j++)K.cornice(0,0,143,65,5+j*4.6,K.red);K.roof(0,0,158,82,49,14,K.gold,2.5);K.columns(0,0,134,69,1,9,14,K.red);return K.finish();
    }
    if(id==='tk_sensoji'){
      K.box(0,-30,48,58,1,17,K.red);K.roof(0,-30,59,70,18,13,K.slate,2);K.box(0,65,38,19,0,8,K.red);K.roof(0,65,49,28,8,7,K.slate);for(let j=0;j<5;j++){K.box(-56,5,12-j*.7,12-j*.7,2+j*9,6,K.stone);K.octRoof(-56,5,12-j*.65,8+j*9,3,K.slate,4);}K.tree(62,-45,6);return K.finish();
    }
    const gold=/jingan|lingyin|xingtian|longshan/.test(id),tile=gold?K.gold:(/sysmh/.test(id)?K.blue:K.tile),brick=/cjc|njs|qingchuan/.test(id)?K.stone:K.red;
    const nx=id==='cjc'?3:1,nz=id==='njs'?2:3,front=d*.35,spacing=d*.65/nz;
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const xx=(i-(nx-1)/2)*w*.28,zz=front-j*spacing,ww=w*(nx===3?.26:.53),dd=Math.min(30,d*.18),h=j===nz-1?13:8;
      K.box(xx,zz,ww,dd,1,h,brick);K.roof(xx,zz,ww+5,dd+5,h+1,j===nz-1?8:5,tile,1.2);K.columns(xx,zz,ww*.9,dd+1,1,h,Math.max(4,Math.round(ww/9)),K.red);
      if(id==='cjc')for(let q=-2;q<=2;q++)K.sphere(xx+q*ww/6,zz,h+7,.8,1.5,.6,K.white);
    }
    for(const s of [-1,1]){K.box(s*w*.38,0,w*.14,d*.7,1,6,K.stone);K.roof(s*w*.38,0,w*.17,d*.75,7,4,tile);K.tree(s*w*.32,-d*.39,4);}
    if(id==='sh_yuyuan'){K.cyl(w*.2,d*.15,15,.4,.15,K.dark,9);K.roof(w*.21,d*.15,14,12,6,5,K.tile);K.box(w*.21,d*.15,8,7,0,6,K.red);}
    return K.finish();
  }

  function clock(K,x,z,y,r){
    // Face is a vertical disk, not a roof decal.
    const disk=new T.CircleGeometry(r,24);K.B.add(disk,K.white,x,y,z);disk.dispose();
    K.rod([x,y,z+.12],[x,y+r*.72,z+.12],.13,K.slate);K.rod([x,y,z+.12],[x+r*.48,y,z+.12],.13,K.slate);
  }

  function civicHall(lm,R){
    const K=new Design(lm,R),id=lm.id;
    if(id==='hz_icc'){
      K.plaza(115,115);K.cyl(0,0,49,0,12,K.stone,49,48);K.sphere(0,0,35,47,35,47,K.gold);
      for(let j=0;j<12;j++){const y=14+j*4.1,r=Math.sqrt(Math.max(1,1-Math.pow((y-35)/35,2)))*47;const g=new T.TorusGeometry(r,.17,4,64);K.B.add(g,K.white,0,y,0,1,1,1,Math.PI/2);g.dispose();}return K.finish();
    }
    if(id==='tk_budokan'||id==='tk_kokugikan'){
      const budo=id==='tk_budokan';K.cyl(0,0,48,0,15,K.white,48,8);K.octRoof(0,0,58,15,budo?18:16,K.tile,budo?8:4);K.cyl(0,0,3,32,2,K.gold,3,8);K.windows(0,0,69,72,3,9,12,2);return K.finish();
    }
    if(id==='tp_sysmh'){
      K.plaza(210,190);K.steps(0,0,120,98,5,3);K.box(0,0,94,72,3,21,K.stone);K.columns(0,0,98,78,3,21,14,K.red);K.roof(0,0,116,98,24,10,K.gold,2.8);K.cornice(0,0,105,85,23,K.red);return K.finish();
    }
    K.plaza(142,140);K.steps(0,0,90,87,5,3);
    K.cyl(0,0,34,3,21,K.stone,34,8);K.columns(0,0,52,50,3,18,6,K.red);K.octRoof(0,0,43,24,8,K.blue);K.cyl(0,0,22,30,5,K.stone,22,8);K.octRoof(0,0,31,35,14,K.blue);K.rod([0,49,0],[0,52,0],.7,K.gold);
    for(const side of [-1,1]){K.box(side*40,0,22,33,3,13,K.stone);K.roof(side*40,0,31,42,16,7,K.blue);K.tree(side*58,48,5);}return K.finish();
  }

  // 原生地块已经避让外面的道路与水域。校园内再按实际楼群给林荫道和庭院留空。
  function nativeCampus(K,w,d) {
    const lawn=K.B.mat(K.N?0x3c5848:0x90a976),pale=K.B.mat(K.N?0x61666a:0xc6bfae);
    K.box(0,0,w*.999,d*.999,0,.035,lawn);
    const paths=[];
    for(const p of K.plots) K.box(p.x,p.z,p.w+2,p.d+2,.035,.04,K.paving);
    function path(across,offset,width) {
      const half=(across?w:d)*.491,pieces=[];
      let cursor=-half;
      const ranges=[];
      for(const p of K.plots) {
        const [x,y,a,b]=across?[p.x,p.z,p.w,p.d]:[p.z,p.x,p.d,p.w];
        if(Math.abs(offset-y)<(b+width)/2+1)ranges.push([x-a/2-1,x+a/2+1]);
      }
      ranges.sort((a,b)=>a[0]-b[0]);
      for(const [x0,x1] of ranges) {
        if(x0>cursor)pieces.push([cursor,x0]);
        cursor=Math.max(cursor,x1);
      }
      if(cursor<half)pieces.push([cursor,half]);
      for(const [a,b] of pieces){
        if(b-a<12)continue;
        const center=(a+b)/2;
        const p=across?[center,offset,b-a,width]:[offset,center,width,b-a];
        K.box(...p,.036,across?.048:.076,pale);
        paths.push({x:p[0],z:p[1],w:p[2],d:p[3]});
      }
    }
    for(const q of [-.37,-.14,.14,.37])path(true,d*q,4.8);
    for(const q of [-.38,-.195,0,.195,.38])path(false,w*q,q===0?9:4);
    const obstacles=K.plots.concat(paths);
    const pitch=Math.max(19,Math.sqrt(w*d/405));
    for(let x=-.45*w;x<.46*w;x+=pitch) for(let z=-.45*d;z<.46*d;z+=pitch){
      const q=Math.sin(x*1.31+z*2.649),r=4.5+q*1.6;
      if(q<-.39)continue;
      const u=x+Math.sin(z)*pitch*.24,v=z+Math.cos(x+z)*pitch*.21;
      if(!K.site.clear(u,v,r*2,r*2,obstacles))continue;
      K.B.add(UNIT_TREE_LOW,K.green,u,6.9,v,r,4+q,r);
      K.cyl(u,v,.37,0,5,K.wood,.37,5);
    }
  }
  function campus(lm,R){
    const K=new Design(lm,R),id=lm.id,W=Math.min(lm.w*.76,1800),D=Math.min(lm.d*.76,1100),ox=W*.35,oz=D*.29,palace=/scut|wh_whu|tp_ntu|sh_sjtu/.test(id),historic=/sysu|hk_hku|utokyo|waseda|sh_fudan|pa_ciu/.test(id),brick=historic?K.brick:K.stone;
    // 楼群避让道路与水域；统一场地底板另按实际道路、水面裁剪留空。
    const cols=Math.max(2,Math.min(8,Math.floor(W/190))),rows=Math.max(2,Math.min(6,Math.floor(D/170)));
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const x=(i-(cols-1)/2)*W*.8/cols,z=(j-(rows-1)/2)*D*.82/rows;
      if(Math.abs(x)<58||Math.abs(Math.abs(x)-ox)<42&&Math.abs(z)<oz||j===0&&i>cols-3)continue;
      const w=Math.min(65,W/cols*.62),d=Math.min(36,D/rows*.42),h=12+((i+2*j)%3)*4;
      K.plot(x,z,w+24,d+20,()=>{K.box(x,z,w,d,0,h,brick);K.windows(x,z,w,d,2,h-4,Math.min(10,Math.round(w/6)),3);
        if(historic||palace)K.roof(x,z,w+3,d+3,h,4,palace?K.tile:K.slate);else K.cornice(x,z,w,d,h);
        K.box(x,z+d/2+5,w+5,3,.14,.06,K.paving);K.tree(x-w/2-7,z,4);});
    }
    if(W>500&&D>350){const x=W*.3,z=-D*.32;K.plot(x,z,124,86,()=>{K.box(x,z,120,82,.13,.08,K.red);K.box(x,z,98,62,.22,.06,K.green);for(const s of [-1,1]){K.box(x+s*49,z,.3,62,.3,.04,K.white);K.box(x,z+s*31,98,.3,.3,.04,K.white);}});}
    for(const s of [-1,1])for(const z of [-oz*.6,oz*.6])K.plot(s*ox,z,45,87,()=>{K.box(s*ox,z,28,70,0,15,brick);K.windows(s*ox,z,28,70,2,12,5,3);if(historic||palace)K.roof(s*ox,z,33,75,15,6,palace?K.tile:K.slate);else K.cornice(s*ox,z,28,70,15);});
    K.plot(0,oz,112,90,()=>{
    K.box(0,oz,91,30,0,20,brick);K.windows(0,oz,91,30,3,14,14,3);
    if(id==='tk_utokyo'){
      K.box(0,oz-20,24,20,0,39,K.brick);K.box(0,oz-20,27,24,38,3,K.stone);K.windows(0,oz-20,24,20,27,9,4,3);K.box(0,oz-30,7,2,0,12,K.dark);
    }else if(id==='tk_waseda'||id==='sysu'||id==='hk_hku'){
      K.box(-31,oz-6,15,20,0,id==='tk_waseda'?36:29,brick);K.roof(-31,oz-6,19,24,id==='tk_waseda'?36:29,7,K.slate);clock(K,-31,oz+4.1,id==='tk_waseda'?31:24,2.4);
    }else if(palace){K.roof(0,oz,99,38,20,10,K.tile);K.box(0,oz,27,36,20,4,brick);K.roof(0,oz,35,44,24,9,K.tile);}
    else {K.box(0,oz,28,32,20,5,K.glass);K.cornice(0,oz,94,33,20);}});
    K.plot(0,-oz,100,52,()=>{K.box(0,-oz,80,27,0,13,brick);K.windows(0,-oz,80,27,2,10,12,2);if(palace)K.roof(0,-oz,88,33,13,7,K.tile);});
    for(const s of [-1,1])for(let j=-2;j<=2;j++)K.tree(s*36,j*oz/3,4.5);
    const mark=CM.Models3D.campusMark&&CM.Models3D.campusMark[id];if(mark)K.plot(0,0,110,70,()=>mark(K));   // 校园的标志建筑（models3d-landmarks.js）
    if(R.nativeSite)nativeCampus(K,lm.w,lm.d);
    return K.finish();
  }

  function civicBlock(lm,R){
    const K=new Design(lm,R),id=lm.id;
    if(id==='hk_pen'){
      for(const side of [-1,1]){K.box(side*30,0,23,58,0,25,K.stone);K.windows(side*30,0,23,58,3,19,4,5);K.taper(side*30,0,26,61,19,54,25,4,K.tile);K.columns(side*30,0,22,60,0,6,4);}
      K.box(0,-19,61,20,0,26,K.stone);K.windows(0,-19,60,20,3,20,12,5);K.roof(0,-19,65,26,26,4,K.tile);
      if((R.styleYear||0)>=1994){K.box(0,-20,29,24,30,80,K.stone);K.windows(0,-20,29,24,32,72,6,12);K.box(0,-20,33,28,109,3,K.white);}
      return K.finish();
    }
    if(id==='tp_cks'){
      K.plaza(280,210);K.steps(0,-28,90,90,10,12);K.box(0,-28,58,58,12,34,K.white);K.box(0,1.2,16,1,12,24,K.dark);K.octRoof(0,-28,48,46,17,K.blue);K.octRoof(0,-28,32,59,10,K.blue);for(const s of [-1,1]){K.box(s*100,60,78,42,0,17,K.red);K.roof(s*100,60,90,55,17,13,K.gold,2.3);}return K.finish();
    }
    if(lm.kind==='memorial'){
      K.plaza(90,120);K.steps(0,-23,48,44,6,4);if(id==='hhg'){K.box(0,-23,48,10,4,14,K.stone);for(const s of [-1,1])K.box(s*15,-23,8,15,0,8,K.stone);K.box(0,-23,4,4,18,10,K.white);K.rod([-4,28,-23],[4,28,-23],.4,K.white);}else {K.box(0,-23,8,8,4,23,K.stone);K.box(0,-23,21,10,27,7,K.red);K.rod([-10,33,-23],[0,42,-23],2,K.red);}for(const s of [-1,1])for(let j=0;j<4;j++)K.tree(s*34,-45+j*25,5);return K.finish();
    }
    if(id==='tp_office'||id==='tk_diet'){
      const diet=id==='tk_diet',w=diet?192:128,d=diet?66:104;K.plaza(w+10,d+10);K.box(0,-d/2+8,w,16,0,22,diet?K.stone:K.brick);
      for(const s of [-1,1]){K.box(s*(w/2-12),0,24,d,0,22,diet?K.stone:K.brick);K.cornice(s*(w/2-12),0,24,d,22);K.windows(s*(w/2-12),0,24,d,3,16,5,3);}
      K.box(0,d/2-10,w,20,0,23,diet?K.stone:K.brick);K.windows(0,d/2-10,w,20,3,17,Math.round(w/5),3);K.box(0,d/2-6,23,26,0,diet?34:48,K.stone);
      if(diet)K.taper(0,d/2-6,31,31,8,8,34,29,K.stone);else {K.box(0,d/2-6,18,21,48,7,K.brick);K.roof(0,d/2-6,23,26,55,5,K.slate);}
      return K.finish();
    }
    if(id==='tk_museum'||id==='hpjx'){
      K.box(0,0,Math.min(lm.w*.8,135),50,0,15,K.stone);K.roof(0,0,Math.min(lm.w*.8,135)+8,59,15,9,K.slate);K.box(0,4,30,58,0,21,K.stone);K.roof(0,4,39,67,21,9,K.slate);K.windows(0,0,120,50,2,11,20,2);return K.finish();
    }
    // Shamian is a district, not a single huge hotel; small masonry villas have actual arcades.
    if(id==='sm'){
      for(let j=0;j<7;j++)for(const side of [-1,1]){const x=-lm.w*.36+j*lm.w*.12,z=side*lm.d*.24,h=12+(j%3)*3;K.box(x,z,36,32,0,h,j%2?K.stone:K.red);K.windows(x,z,36,32,2,h-4,6,3);K.roof(x,z,40,36,h,4,K.tile);K.columns(x,z,31,34,0,5,6);K.tree(x,z-side*25,4);}return K.finish();
    }
    K.plaza(93,72);K.box(0,0,84,58,0,19,K.stone);K.windows(0,0,82,58,2,15,14,3);K.columns(0,0,78,60,1,9,10);K.box(0,-18,66,17,19,12,K.white);K.roof(0,-18,73,23,31,5,K.tile);for(const side of [-1,1])K.tree(side*49,27,5);return K.finish();
  }

  function skyscraper(lm,R){
    const K=new Design(lm,R),id=lm.id,H=lm.h||160,W=Math.min(lm.w*.88,H>300?68:75),D=Math.min(lm.d*.88,58);
    const flutes=(x,z,w,d,y,h,n=12,m=K.white)=>{for(const side of [-1,1])for(let j=0;j<=n;j++){const u=(j/n-.5);K.box(x+u*w,z+side*d/2,.32,.7,y,h,m);K.box(x+side*w/2,z+u*d,.7,.32,y,h,m);}};
    if(id==='tp_101'){
      const g=facade(K.B,K.N,101,0x9ebbb9);K.box(0,0,105,94,0,21,K.stone);K.taper(0,0,60,56,49,46,21,89,g);
      for(let j=0;j<8;j++){const y=110+j*37;K.taper(0,0,45,43,57,55,y,32,g);K.cornice(0,0,59,57,y+32,K.tile);flutes(0,0,57,55,y,31,4,K.tile);for(const side of [-1,1])K.box(side*29,0,3,9,y+27,5,K.gold);}
      K.taper(0,0,36,34,26,25,406,40,g);K.box(0,0,27,26,446,8,K.tile);K.cyl(0,0,3.5,454,54,K.white,3.5,12,1.3);return K.finish();
    }
    if(id==='sh_tower'||id==='wh_center'){
      const h=id==='sh_tower'?632:H,n=48,levels=40,r=W*.5;
      const ring=t=>Array.from({length:n},(_,j)=>{const a=j/n*Math.PI*2+t*(id==='sh_tower'?Math.PI*2/3:.46),a0=j/n*Math.PI*2,rr=r*(1+.13*Math.cos(3*a0))*(1-.47*t);return [Math.cos(a)*rr,t*h,Math.sin(a)*rr*.94];});
      for(let j=0;j<levels;j++)K.B.loft(ring(j/levels),ring((j+1)/levels),K.glass,j===levels-1);
      for(let j=0;j<12;j++)for(let k=0;k<levels;k++)K.rod(ring(k/levels)[j*4],ring((k+1)/levels)[j*4],.22,K.white);
      for(let j=1;j<9;j++){const t=j/9,rr=r*(1-.47*t);K.cyl(0,0,rr,t*h,.8,K.slate,rr,48);}
      K.cyl(0,0,r*.53,h-11,11,K.glass,r*.53,48);return K.finish();
    }
    if(id==='sh_swfc'){
      // Two sloping shoulders frame the real, open trapezoidal sky portal.
      const ring=(w,d,y)=>K.rect(0,0,w,d,y);K.B.loft(ring(57,57,0),ring(39,38,420),K.glass);
      for(const side of [-1,1])K.B.prism([[side*19.5,-19],[side*9,-19],[side*9,19],[side*19.5,19]],420,474,K.glass);
      K.B.loft(ring(39,38,474),ring(34,29,492),K.glass);K.box(0,0,39,38,418,5,K.white);K.box(0,0,39,38,473,3,K.white);
      for(const side of [-1,1])K.rod([side*28.5,0,28.6],[side*19.5,420,19.1],.45,K.white);return K.finish();
    }
    if(id==='sh_jinmao'){
      K.box(0,0,67,67,0,32,K.stone);let y=32;const sizes=[12,10,9,8,7,6,5,4,3,2,2,1.5];
      for(let j=0;j<sizes.length;j++){const h=sizes[j]*4,w=57-j*3.1;K.cyl(0,0,w*.53,y,h,K.glass,w*.53,8);K.cyl(0,0,w*.57,y+h-1.2,1.2,K.white,w*.57,8);for(let q=0;q<8;q++){const a=(q+.5)/8*Math.PI*2;K.rod([Math.cos(a)*w*.53,y,Math.sin(a)*w*.53],[Math.cos(a)*w*.53,y+h,Math.sin(a)*w*.53],.65,K.white);}y+=h;}
      K.cyl(0,0,10,y,420.5-y,K.white,10,8,.6);return K.finish();
    }
    if(id==='tk_tocho'){
      K.box(0,0,97,53,0,130,K.concrete);for(const side of [-1,1]){K.box(side*29,0,35,47,130,80,K.glass);K.taper(side*29,0,35,47,27,36,210,33,K.concrete);flutes(side*29,0,35,47,130,79,6,K.white);}K.windows(0,0,96,53,7,115,18,12);K.cornice(0,0,98,54,128);return K.finish();
    }
    if(id==='tp_cityhall'){
      for(const side of [-1,1]){K.box(side*58,0,58,125,0,39,K.stone);K.box(side*58,-48,69,30,39,11,K.white);K.windows(side*58,0,57,125,4,31,10,7);}K.box(0,-48,120,30,0,46,K.stone);return K.finish();
    }
    if(id==='citic'){
      K.box(0,0,95,80,0,24,K.stone);K.box(0,0,54,51,24,302,K.glass);K.taper(0,0,54,51,39,36,326,42,K.stone);K.box(0,0,32,30,368,8,K.glass);for(const x of [-12,12])K.rod([x,376,0],[x,391,0],.65,K.white);flutes(0,0,54,51,24,302,12);for(const x of [-62,62]){K.box(x,0,30,35,0,72,K.glass);K.cornice(x,0,32,37,72);}return K.finish();
    }
    if(id==='tk_hills'){
      const ring=(r,y)=>Array.from({length:40},(_,j)=>{const a=j/40*Math.PI*2,rr=r*(1+.06*Math.cos(6*a));return [Math.cos(a)*rr,y,Math.sin(a)*rr*.8];});K.B.loft(ring(34,0),ring(37,H*.65),K.glass);K.B.loft(ring(37,H*.65),ring(26,H),K.glass);for(let j=0;j<12;j++){const a=j/12*Math.PI*2;K.rod([Math.cos(a)*34,0,Math.sin(a)*27],[Math.cos(a)*26,H,Math.sin(a)*21],.4,K.white);}return K.finish();
    }
    const spec={sh_park:[0x9f867b,7],pa_tmp:[0x7a8b97,0],pa_areva:[0x9d9691,0],pa_total:[0xaebfc8,1],pa_first:[0xbacbd6,2],tp_skm:[0xc0c3bd,4],wh_minsheng:[0xb1c7d1,3],tk_keio:[0xc5c9c6,0],tk_s60:[0xb4bdc6,0],qw_jw:[0xb7cad5,1]},[color,shape]=spec[id]||[0xb9cbd7,1],gl=facade(K.B,K.N,57,color);
    K.box(0,0,W+9,D+9,0,12,K.stone);
    if(shape===7){for(let j=0;j<6;j++){const y=j*11,w=W*(1-j*.08);K.box(0,0,w,D*(1-j*.07),y,11,K.brick);K.cornice(0,0,w,D*(1-j*.07),y+10.4,K.stone);}K.box(0,0,W*.42,D*.43,66,H-66,K.brick);}
    else if(shape===3){K.box(0,0,W,D,12,H-26,gl);K.taper(0,0,W,D,W*.55,D*.7,H-14,14,K.white);K.rod([0,H-2,0],[0,H+5,0],.6,K.white);}
    else if(shape===4){K.box(0,0,W,D,12,H-35,gl);K.box(0,0,W*.72,D*.72,H-23,15,K.stone);K.box(0,0,W*.44,D*.44,H-8,8,K.white);}
    else if(shape===2){K.B.loft(K.rect(0,0,W,D,12),[[ -W*.4,H-20,-D*.4],[W*.38,H,-D*.4],[W*.38,H,D*.4],[-W*.4,H-20,D*.4]],gl);}
    else {K.box(0,0,W,D,12,H-15,gl);K.cornice(0,0,W,D,H-3);K.box(0,0,W*.8,D*.8,H-2,2,K.slate);}
    flutes(0,0,W,D,12,Math.max(1,H-38),Math.round(W/4),shape===7?K.stone:K.white);return K.finish();
  }

  function observation(lm,R){
    const K=new Design(lm,R),id=lm.id,H=lm.h||221;
    if(id==='sh_pearl'){
      for(let j=0;j<3;j++){const a=j/3*Math.PI*2;K.rod([Math.cos(a)*42,0,Math.sin(a)*42],[Math.cos(a)*10,94,Math.sin(a)*10],3.3,K.white);K.cyl(Math.cos(a)*9,Math.sin(a)*9,4,0,330,K.white);}
      for(const [y,r] of [[93,25],[272,22.5],[342,7]]){K.sphere(0,0,y,r,r,r,K.red);for(let j=-2;j<=2;j++){const yy=y+j*r*.25,rr=Math.sqrt(r*r-(yy-y)*(yy-y));K.cyl(0,0,rr+.15,yy,1.7,K.glass,rr+.15,32);}}
      K.cyl(0,0,3,349,42,K.white,3,12,1.2);K.cyl(0,0,1.2,391,77,K.white,1.2,8,.3);return K.finish();
    }
    if(id==='wh_tv'){
      K.cyl(0,0,8,0,138,K.concrete,8,16,4.8);K.cyl(0,0,5,138,10,K.white,5,32,17);K.cyl(0,0,17,148,10,K.glass,17,32);K.cyl(0,0,17,158,8,K.white,17,32,6);K.cyl(0,0,3,166,20,K.white,3,12,2);K.cyl(0,0,1,186,35,K.white,1,8,.25);return K.finish();
    }
    if(id==='tk_skytree'){
      const n=18,levels=32,point=(t,j)=>{const a=j/n*Math.PI*2,r=31*(1-t*.8)*(1+.12*(1-t)*Math.cos(3*a));return [Math.cos(a)*r,t*500,Math.sin(a)*r];};
      for(let j=0;j<n;j++)for(let k=0;k<levels;k++){const a=point(k/levels,j),b=point((k+1)/levels,j),c=point((k+1)/levels,(j+1)%n);K.rod(a,b,.52,K.white);K.rod(a,c,.3,K.white);if(k%2===0)K.rod(a,point(k/levels,(j+1)%n),.3,K.white);}
      K.cyl(0,0,11,331,10,K.white,11,48,19);K.cyl(0,0,19,341,12,K.glass,19,48,16);K.cyl(0,0,12,435,14,K.white,12,40);K.cyl(0,0,12,449,6,K.glass,12,40,9);K.cyl(0,0,3,500,134,K.white,3,12,.3);return K.finish();
    }
    const eiffel=id==='pa_eiffel',n=18,levels=eiffel?[0,57,115,200,276]:[0,60,120,180,250],radii=eiffel?[60,35,21,10,3.4]:[45,24,14,7,2.8],red=K.B.mat(K.N?0xbb9468:eiffel?0xa49789:0xc68e77,K.N,eiffel?0x5b3915:0x4d2116);
    for(let k=0;k<levels.length-1;k++)for(let side=0;side<4;side++){
      const signs=[[-1,-1],[1,-1],[1,1],[-1,1]],a=signs[side],b=signs[(side+1)%4],sub=k===0?6:4;
      for(let j=0;j<sub;j++){const t=j/sub,u=(j+1)/sub,y=levels[k]+(levels[k+1]-levels[k])*t,yy=levels[k]+(levels[k+1]-levels[k])*u,r=radii[k]+(radii[k+1]-radii[k])*t,rr=radii[k]+(radii[k+1]-radii[k])*u,m=!eiffel&&Math.floor(y/35)%2?K.white:red;
        const p=[a[0]*r,y,a[1]*r],q=[a[0]*rr,yy,a[1]*rr];K.rod(p,q,k?1.1:2,m);K.rod(p,[b[0]*rr,yy,b[1]*rr],.48,m);K.rod([b[0]*r,y,b[1]*r],q,.48,m);K.rod(p,[b[0]*r,y,b[1]*r],.42,m);
      }
    }
    for(let j=1;j<levels.length;j++){const r=radii[j]+3;K.box(0,0,r*2,r*2,levels[j],j===1?4:3,eiffel?K.wood:K.white);K.box(0,0,r*1.8,r*1.8,levels[j]+3,4,K.glass);}
    if(eiffel){for(let side=0;side<4;side++){const a=side*Math.PI/2;for(let j=0;j<n;j++){const t=j/n*Math.PI,u=(j+1)/n*Math.PI,p=(q)=>{const x=Math.cos(q)*35,y=53-Math.sin(q)*30;return [Math.cos(a)*x+Math.sin(a)*35,y,Math.sin(a)*x-Math.cos(a)*35];};K.rod(p(t),p(u),1.1,red);}}}
    K.cyl(0,0,2.1,levels[4]+4,H-levels[4]-4,eiffel?red:K.white,2.1,10,.3);return K.finish();
  }

  function arena(lm,R){
    const K=new Design(lm,R),id=lm.id,rx=Math.min(lm.w*.43,190),rz=Math.min(lm.d*.43,160),n=64;
    const ring=(r,y)=>K.ring(0,0,rx*r,rz*r,y,n),band=(a,b,y,z,m)=>{const A=ring(a,y),B=ring(b,z);for(let j=0;j<n;j++){const k=(j+1)%n;K.B.quad(A[j],A[k],B[k],B[j],m);}};
    if(id==='hk_col'){
      K.plaza(116,116);K.taper(0,0,65,65,110,110,3,27,K.concrete);K.box(0,0,112,112,30,2,K.white);K.windows(0,0,65,65,3,9,15,2);for(const x of [-27,27])for(const z of [-27,27])K.box(x,z,5,5,0,6,K.stone);return K.finish();
    }
    if(id==='hk_stra'||lm.style==='race'){
      const rr=lm.w*.45,dd=lm.d*.4;K.cyl(0,0,rr,0,.3,K.green,dd,96);
      for(let j=0;j<8;j++){const a=K.ring(0,0,rr-j*4,dd-j*4,.4,96),b=K.ring(0,0,rr-j*4-2,dd-j*4-2,.4,96);for(let k=0;k<96;k++)K.B.quad(a[k],a[(k+1)%96],b[(k+1)%96],b[k],K.stone);}
      K.box(0,-dd*.85,lm.w*.63,65,0,25,K.glass);for(let j=0;j<6;j++)K.box(0,-dd*.85,lm.w*.64,67,5+j*4,.6,K.white);K.box(0,-dd*.85,lm.w*.66,72,25,2,K.white);return K.finish();
    }
    if(id==='tk_dome'||id==='tp_arena'||id==='pa_bercy'){
      K.cyl(0,0,rx,0,15,K.concrete,rz,64);K.cyl(0,0,rx*.97,9,4,K.glass,rz*.97,64);
      if(id==='pa_bercy')K.taper(0,0,rx*2,rz*2,rx*1.15,rz*1.1,12,20,K.green);else K.dome(0,0,rx*1.02,rz*1.02,15,id==='tk_dome'?39:24,K.white);
      for(let j=0;j<12;j++){const a=j/12*Math.PI*2;K.box(Math.cos(a)*rx*.96,Math.sin(a)*rz*.96,5,5,0,9,K.glass);}return K.finish();
    }
    K.cyl(0,0,rx,0,1.1,K.paving,rz,64);K.cyl(0,0,rx*.7,1.2,.2,K.red,rz*.7,64);K.box(0,0,Math.min(105,rx*1.1),Math.min(68,rz),1.5,.2,K.green);
    const fw=Math.min(105,rx*1.1),fd=Math.min(68,rz);for(const s of [-1,1]){K.box(s*fw/2,0,.24,fd,1.75,.05,K.white);K.box(0,s*fd/2,fw,.24,1.75,.05,K.white);}K.box(0,0,.22,fd,1.75,.05,K.white);const g=new T.TorusGeometry(Math.min(9,fw*.09),.12,4,40);K.B.add(g,K.white,0,1.8,0,1,1,1,Math.PI/2);g.dispose();
    for(let j=0;j<10;j++)band(.72+j*.027,.747+j*.027,3+j*1.9,3+(j+1)*1.9,j%3?K.concrete:K.blue);
    band(.995,1.003,22,1,K.stone);
    if(id==='tk_yoyogi'){
      // Twin pylons carry a saddle roof: no ellipse covering the distinctive suspended canopy.
      const roof=(u,v)=>{const x=u*rx,z=v*rz*Math.sqrt(Math.max(0,1-u*u)),y=17+33*u*u+20*(1-v*v)*(1-u*u);return [x,y,z];};
      for(let j=0;j<32;j++)for(let q=0;q<20;q++){const u=-1+j/16,v=-1+q/10;K.B.quad(roof(u,v),roof(u+1/16,v),roof(u+1/16,v+.1),roof(u,v+.1),K.slate);}
      for(const s of [-1,1])K.rod([s*rx,0,0],[s*rx,62,0],1.6,K.concrete);
      for(let j=-14;j<=14;j+=2){const u=j/16;K.rod([u*rx,37+13*u*u,0],roof(u,1),.2,K.white);K.rod([u*rx,37+13*u*u,0],roof(u,-1),.2,K.white);}return K.finish();
    }
    const lotus=id==='hz_olympic',noRoof=/yxst|tp_stadium/.test(id),H=lotus?42:id==='hz_huanglong'?32:29;
    if(!noRoof)for(let j=0;j<n;j++){
      const a=j/n*Math.PI*2,b=(j+1)/n*Math.PI*2,petal=t=>H+(lotus?Math.pow(Math.sin(t*14),2)*13:Math.pow(Math.cos(t),2)*5),pt=(r,t,y)=>[Math.cos(t)*rx*r,y,Math.sin(t)*rz*r];
      K.B.quad(pt(1.04,a,petal(a)),pt(1.04,b,petal(b)),pt(.77,b,26),pt(.77,a,26),K.white);
      if(j%2===0)K.rod(pt(1.04,a,petal(a)),pt(.77,a,26),.18,K.concrete);
    }
    if(id==='hz_huanglong')for(const s of [-1,1]){
      K.rod([s*(rx+6),0,0],[s*(rx+6),78,0],1.5,K.white);for(let j=-6;j<=6;j++){const a=j/6*Math.PI/2;K.rod([s*(rx+6),74,0],[s*Math.cos(a)*rx,H+3,Math.sin(a)*rz],.18,K.slate);}
    }
    for(const s of [-1,1])for(const q of [-1,1]){const x=s*rx*.72,z=q*rz*.72;K.rod([x,0,z],[x,42,z],.4,K.concrete);K.box(x,z,7,2,41,1.5,K.lamp);}
    if(id==='thty'){K.dome(-270,170,66,54,8,23,K.white);K.cyl(-270,170,65,0,9,K.concrete,54,40);K.box(270,170,125,76,0,12,K.glass);K.box(270,170,134,84,12,2,K.white);}
    return K.finish();
  }

  function station(lm,R){
    const K=new Design(lm,R),id=lm.id,w=Math.min(lm.w*.86,520),d=Math.min(lm.d*.8,300),paris=id.startsWith('pa_');
    K.plaza(w+12,d+12);
    const vault=(x,z,ww,dd,y,h,m=K.white)=>{
      for(let j=0;j<20;j++){const a=-Math.PI/2+j/20*Math.PI,b=-Math.PI/2+(j+1)/20*Math.PI,p=t=>[x+Math.sin(t)*ww/2,y+Math.cos(t)*h,z-dd/2],q=t=>[x+Math.sin(t)*ww/2,y+Math.cos(t)*h,z+dd/2];K.B.quad(p(a),q(a),q(b),p(b),m);}
      for(let j=0;j<7;j++){const zz=z-dd/2+j*dd/6;for(let q=0;q<20;q++){const a=-Math.PI/2+q/20*Math.PI,b=-Math.PI/2+(q+1)/20*Math.PI;K.rod([x+Math.sin(a)*ww/2,y+Math.cos(a)*h+.15,zz],[x+Math.sin(b)*ww/2,y+Math.cos(b)*h+.15,zz],.17,K.slate);}}
    };
    if(id==='tk_tst'){
      K.box(0,0,296,28,0,18,K.brick);K.windows(0,0,290,28,2,13,28,3);K.box(0,0,38,36,0,25,K.brick);K.roof(0,0,43,41,25,6,K.slate);
      for(const x of [-118,118]){K.cyl(x,0,18,0,25,K.brick,18,8);K.dome(x,0,19,19,25,12,K.slate);K.cyl(x,0,2,37,3,K.gold);K.windows(x,0,24,35,3,19,4,3);}K.cornice(0,0,296,29,17);return K.finish();
    }
    if(id==='tp_station'){
      K.box(0,0,235,134,0,25,K.stone);K.windows(0,0,232,134,4,16,28,3);K.roof(0,0,261,159,25,9,K.tile,2);K.box(0,0,113,60,31,11,K.stone);K.roof(0,0,130,77,42,9,K.tile,2);return K.finish();
    }
    if(lm.style==='round'){
      K.cyl(0,0,125,0,16,K.glass,125,64);K.dome(0,0,137,137,16,17,K.white);for(let j=0;j<24;j++){const a=j/24*Math.PI*2;K.rod([Math.cos(a)*135,17,Math.sin(a)*135],[0,33,0],.2,K.slate);}return K.finish();
    }
    if(paris){
      const faceD=id==='pa_orsay'?46:30,h=id==='pa_orsay'?26:22;K.box(0,d*.31,w,faceD,0,h,K.stone);K.windows(0,d*.31,w,faceD,4,h-8,Math.min(28,Math.round(w/7)),3);K.cornice(0,d*.31,w,faceD,h);K.columns(0,d*.31,w*.92,faceD+1,0,h-2,Math.max(6,Math.round(w/12)));
      const bays=3;for(let j=0;j<bays;j++)vault((j-1)*w/bays,-d*.1,w/bays*.95,d*.65,11,12,K.glass);
      if(id==='pa_lyon'){K.box(w*.4,d*.32,17,20,0,55,K.stone);K.box(w*.4,d*.32,23,25,49,3,K.white);K.roof(w*.4,d*.32,24,26,55,10,K.slate);clock(K,w*.4,d*.32+10.15,45,4);}
      else if(id==='pa_orsay'){for(const s of [-1,1]){K.box(s*w*.35,d*.31,21,faceD+3,h,7,K.stone);K.roof(s*w*.35,d*.31,26,faceD+7,h+7,8,K.slate);}clock(K,0,d*.31+faceD/2+.15,20,3);}
      else {for(let j=-2;j<=2;j++)K.box(j*w/5,d*.31,6,faceD+3,h,4,K.white);}return K.finish();
    }
    const modern=/gznz|hz_east|wh_station|sh_hqstation/.test(id),num=modern?7:5;
    for(let j=0;j<num;j++){
      const xx=(j-(num-1)/2)*w/num;K.box(xx,0,w/num*.96,d,0,modern?14:10,K.glass);vault(xx,0,w/num*1.05,d+8,modern?14:10,modern?14:7,j%2?K.concrete:K.white);
    }
    K.box(0,d*.36,w,Math.min(46,d*.25),0,modern?19:20,K.stone);K.windows(0,d*.36,w,Math.min(46,d*.25),3,modern?12:13,Math.round(w/8),2);K.box(0,d*.48,w+6,7,modern?15:17,1,K.white);
    if(id==='gzzhan'||id==='wh_hankou'){K.box(0,d*.36,24,32,20,14,K.stone);K.box(0,d*.36,27,35,33,2,K.white);clock(K,0,d*.36+16.15,28,3.5);}
    if(id==='wh_hankou')for(const s of [-1,1]){K.box(s*w*.4,d*.36,28,38,20,9,K.stone);K.roof(s*w*.4,d*.36,33,43,29,9,K.slate);}
    return K.finish();
  }

  function cultural(lm,R){
    const complex=lm.kind==='expo'||lm.kind==='conference';
    const K=new Design(lm,R),id=lm.id,w=complex?lm.w*.78:Math.min(lm.w*.9,390),d=complex?lm.d*.72:Math.min(lm.d*.85,270);
    K.plaza(w+9,d+9);
    if(id==='pa_bnf'){
      K.box(0,0,285,185,0,7,K.wood);K.box(0,0,180,94,7,.2,K.green);for(const x of [-119,119])for(const z of [-69,69]){K.box(x,z,39,14,7,72,K.glass);K.box(x-Math.sign(x)*12.5,z-Math.sign(z)*12,14,38,7,72,K.glass);K.cornice(x,z,39,14,79);}for(let j=-3;j<=3;j++)K.tree(j*20,0,6);return K.finish();
    }
    if(id==='pa_pompidou'){
      K.box(0,0,158,56,0,36,K.glass);for(let j=0;j<7;j++)K.cornice(0,0,160,58,j*6,K.white);
      for(let j=-6;j<=6;j++){const x=j*12;K.rod([x,0,-32],[x,40,-32],.45,K.white);K.rod([x,0,32],[x,40,32],.45,K.white);for(let q=0;q<6;q++)K.rod([x,q*6,32],[x+12,(q+1)*6,32],.22,K.white);}
      const pipes=[K.B.mat(0x9ebcbd,false),K.B.mat(0xb8b59a,false),K.B.mat(0xb68c82,false)];for(let j=0;j<6;j++)K.rod([-70+j*24,0,-34],[-70+j*24,42,-34],1.1,pipes[j%3]);K.rod([-77,2,36],[77,37,36],2.2,K.red);return K.finish();
    }
    if(id==='tp_palace'){
      K.steps(0,0,197,99,7,5);K.box(0,0,153,63,5,17,K.stone);K.windows(0,0,151,63,7,11,24,2);K.roof(0,0,167,76,22,9,K.tile);K.box(0,0,41,69,22,9,K.stone);K.roof(0,0,54,80,31,10,K.tile);for(const s of [-1,1]){K.box(s*65,0,29,66,22,5,K.stone);K.roof(s*65,0,40,77,27,8,K.tile);}return K.finish();
    }
    if(id==='sh_museum'){
      K.box(0,0,108,108,0,17,K.stone);K.windows(0,0,107,108,4,9,18,2);K.cyl(0,0,45,17,9,K.stone,45,48);K.cyl(0,0,45,26,3,K.white,45,48,51);for(const side of [-1,1]){K.rod([side*40,22,-13],[side*40,32,-13],2,K.stone);K.rod([side*40,32,-13],[side*40,32,13],2,K.stone);K.rod([side*40,32,13],[side*40,22,13],2,K.stone);}return K.finish();
    }
    if(id==='sh_cnpav'){
      for(const x of [-28,28])for(const z of [-28,28])K.box(x,z,13,13,0,34,K.red);
      for(let j=0;j<6;j++){const a=68+j*11;K.taper(0,0,a,a,a+11,a+11,31+j*5,5,K.red);K.cornice(0,0,a+11,a+11,35+j*5,K.red);}return K.finish();
    }
    if(id==='nyw'){
      K.box(0,0,104,66,0,9,K.red);K.steps(0,42,42,25,9,9);K.box(-20,-10,44,35,9,10,K.red);K.taper(-20,-10,48,39,26,22,19,9,K.glass);K.windows(0,0,102,66,2,5,17,1);return K.finish();
    }
    if(id==='tp_tfam'||lm.kind==='gallery'){
      for(let j=0;j<3;j++){K.box((j-1)*31,(j%2-.5)*28,37,76,3+j*3,9,K.white);K.box((j-1)*31,0,34,33,0,5,K.glass);}for(const s of [-1,1])K.box(s*33,-8,22,68,12,7,K.white);return K.finish();
    }
    if(id==='tk_bigsight'){
      K.plot(0,0,250,140,()=>{K.box(0,0,240,130,0,10,K.glass);for(const x of [-39,39])for(const z of [-35,35]){K.box(x,z,19,19,10,20,K.stone);K.taper(x,z,22,22,69,69,30,26,K.concrete);K.cornice(x,z,70,70,56,K.white);}});return K.finish();
    }
    if(lm.kind==='expo'||lm.kind==='conference'){
      if(id==='hk_cec'){
        K.plot(0,0,276,162,()=>{
        K.cyl(0,0,126,0,17,K.glass,66,64);
        for(let j=0;j<44;j++)for(let q=0;q<14;q++){
          const u=-1+j/22,v=-1+q/7,point=(a,b)=>[a*136,21+23*Math.pow(Math.max(0,1-a*a),.7)+11*b*b,b*79*Math.sqrt(Math.max(0,1-a*a))];K.B.quad(point(u,v),point(u+1/22,v),point(u+1/22,v+1/7),point(u,v+1/7),q%5===0?K.concrete:K.white);
        }});return K.finish();
      }
      const count=id==='bycc'?5:Math.max(3,Math.min(8,Math.round(w/180))),rows=Math.max(1,Math.min(3,Math.round(d/270))),ww=w/count*.78,depth=d/rows*.72;
      for(let r=0;r<rows;r++)for(let j=0;j<count;j++){
        const x=(j-(count-1)/2)*w/count,cz=(r-(rows-1)/2)*d/rows;
        K.plot(x,cz,ww*1.08+4,depth*1.06+4,()=>{
        K.box(x,cz,ww,depth,0,16,K.glass);K.windows(x,cz,ww,depth,3,10,Math.min(12,Math.round(ww/10)),2);
        for(let q=0;q<12;q++){const z=cz-depth*.53+q*depth*1.06/12,zz=z+depth*1.06/12,y=19+4*Math.sin(q/12*Math.PI);K.B.quad([x-ww*.54,y,z],[x+ww*.54,y,z],[x+ww*.54,19+4*Math.sin((q+1)/12*Math.PI),zz],[x-ww*.54,19+4*Math.sin((q+1)/12*Math.PI),zz],K.white);}K.box(x,cz,ww*.15,depth*.8,23,.8,K.glass);
        });
      }return K.finish();
    }
    if(id==='tk_forum'){
      const n=48,outline=Array.from({length:n},(_,j)=>{const a=j/n*Math.PI*2;return [Math.cos(a)*88,Math.sin(a)*25];});K.B.prism(outline,0,48,K.glass);
      for(let j=0;j<24;j++){const x=-84+j*168/23,z=25*Math.sqrt(Math.max(0,1-x*x/(88*88)));K.rod([x,0,-z],[x,48,-z],.35,K.white);K.rod([x,0,z],[x,48,z],.35,K.white);K.rod([x,49,-z],[x,57,0],.3,K.white);K.rod([x,57,0],[x,49,z],.3,K.white);}K.box(0,-39,157,25,0,38,K.stone);return K.finish();
    }
    if(id==='pa_cnit'){
      const n=36,points=Array.from({length:n},(_,j)=>{const a=j/n*Math.PI*2,r=68*(1+.18*Math.cos(3*a));return [Math.cos(a)*r,Math.sin(a)*r];});
      for(let j=0;j<n;j++){const a=points[j],b=points[(j+1)%n],ya=7+7*(1-Math.cos(j/n*Math.PI*6)),yb=7+7*(1-Math.cos((j+1)/n*Math.PI*6));K.B.tri([a[0],ya,a[1]],[b[0],yb,b[1]],[0,47,0],K.white);K.rod([a[0],ya,a[1]],[0,47,0],.17,K.concrete);}return K.finish();
    }
    if(id==='hz_opera'||id==='hk_hkcc'||id==='sh_gt'||id==='wh_qintai'||id==='xhyyt'){
      K.box(0,0,w*.75,d*.7,0,21,K.glass);
      for(let j=0;j<30;j++)for(let q=0;q<8;q++){
        const u=-1+j/15,v=-1+q/4,p=(a,b)=>[a*w*.5,25+9*a*a+(/hz_opera|hk_hkcc/.test(id)?13*Math.sin((b+1)*Math.PI/2):8*b*b)+4*Math.sin(a*Math.PI),b*d*.48];K.B.quad(p(u,v),p(u+1/15,v),p(u+1/15,v+.25),p(u,v+.25),K.white);
      }
      if(id==='hz_opera')K.sphere(0,-d*.04,23,34,21,25,K.red);
      if(id==='wh_qintai')for(let j=-2;j<=2;j++)K.box(j*w/6,0,1.2,d*.8,24,6,K.concrete);
      return K.finish();
    }
    if(id==='pa_bastille'){
      K.cyl(-23,0,44,0,42,K.glass,48,48);K.box(31,-15,69,89,0,39,K.stone);K.box(36,-15,66,86,39,6,K.white);for(let j=0;j<7;j++)K.cyl(-23,0,44.2,j*6,1,K.white,48.2,48);return K.finish();
    }
    // Smaller civic / commercial buildings use restrained terraced volumes and transparent entrances.
    K.box(0,0,w*.86,d*.8,0,16,K.stone);K.windows(0,0,w*.86,d*.8,3,10,Math.round(w/7),2);K.box(0,0,w*.67,d*.65,16,9,K.glass);K.cornice(0,0,w*.67,d*.65,25);K.box(0,d*.38,w*.56,8,0,11,K.glass);for(const s of [-1,1])K.tree(s*w*.45,d*.4,4);return K.finish();
  }

  function archPortal(K,x,z,w,h,depth,m=K.stone,opening=.56){
    const r=w*opening/2,pier=w/2-r,spring=h*.5,n=24;
    for(const side of [-1,1])K.box(x+side*(r+pier/2),z,pier,depth,0,h,m);
    for(let j=0;j<n;j++){
      const a=j/n*Math.PI,b=(j+1)/n*Math.PI,P=(t,zz)=>[x+Math.cos(t)*r,spring+Math.sin(t)*r,zz],A=P(a,z-depth/2),B=P(b,z-depth/2),C=P(a,z+depth/2),D=P(b,z+depth/2);
      K.B.quad(A,B,[B[0],h,B[2]],[A[0],h,A[2]],m);K.B.quad(D,C,[C[0],h,C[2]],[D[0],h,D[2]],m);K.B.quad(A,C,D,B,m);
    }
    K.box(x,z,w,depth,h,2,K.white);
  }
  function archedWindow(K,x,z,y,w,h){
    const path=new T.Shape();path.moveTo(-w/2,0);path.lineTo(w/2,0);path.lineTo(w/2,h-w/2);path.absarc(0,h-w/2,w/2,0,Math.PI,false);path.closePath();
    const g=new T.ShapeGeometry(path,12);K.B.add(g,K.N?K.lamp:K.dark,x,y,z);g.dispose();
    K.rod([x,y,z+.04],[x,y+h,z+.04],.14,K.white);K.rod([x-w/2,y+h*.42,z+.04],[x+w/2,y+h*.42,z+.04],.14,K.white);
  }
  function church(lm,R){
    const K=new Design(lm,R),id=lm.id,nd=id==='pa_notredame',brick=id==='sh_xjh',w=nd?41:36,d=nd?118:Math.min(lm.d*.9,76),wall=brick?K.brick:K.stone,H=nd?69:brick?58:62;
    K.plaza(w+14,d+8);K.box(0,-4,w,d-8,0,22,wall);K.box(0,-4,w*.55,d-8,22,11,wall);K.roof(0,-4,w*.65,d+2,33,10,K.slate,.1);
    K.box(0,-d*.16,w+19,23,0,24,wall);K.roof(0,-d*.16,w+25,29,24,9,K.slate,.2);
    for(const s of [-1,1]){
      const x=s*(w/2-6),z=d/2-12;K.box(x,z,12,18,0,nd?H:33,wall);K.cornice(x,z,13,19,nd?H-1:32);
      for(let j=0;j<3;j++)archedWindow(K,x-3+j*3,z+9.1,nd?43:22,1.8,nd?14:8);
      if(!nd){K.B.loft(K.rect(x,z,13,19,33),K.rect(x,z,.2,.2,H),K.slate);K.rod([x,H,z],[x,H+2,z],.2,K.gold);}
      for(let j=0;j<6;j++){const zz=-d/2+9+j*(d-28)/5;K.box(s*(w/2+1),zz,2.7,3.2,0,18,wall);K.rod([s*(w*.29),28,zz],[s*(w/2+5),15,zz],.55,K.stone);}
    }
    for(let j=-1;j<=1;j++)archedWindow(K,j*7,d/2-2.8,0,5.4,11);
    const rose=new T.CircleGeometry(5.5,32);K.B.add(rose,K.N?K.cool:K.dark,0,24,d/2-2.7);rose.dispose();for(let j=0;j<12;j++){const a=j/12*Math.PI*2;K.rod([0,24,d/2-2.5],[Math.cos(a)*5.5,24+Math.sin(a)*5.5,d/2-2.5],.18,K.white);}
    if(nd){K.box(0,d/2-12,23,18,30,8,wall);K.rod([0,40,-18],[0,88,-18],.65,K.slate);for(let j=-3;j<=3;j++)K.box(j*4.5,d/2-2.6,1.8,.9,38,2,K.white);}
    return K.finish();
  }
  function classical(lm,R){
    const K=new Design(lm,R),id=lm.id,hw=lm.style==='louvre'?lm.w*.44:Math.min(lm.w*.44,128),hd=Math.min(lm.d*.42,79),H=lm.h||42;
    if(lm.kind==='arch'){
      if(lm.style==='defense'){for(const s of [-1,1])K.box(s*45,0,18,106,0,91,K.white);K.box(0,0,108,106,91,19,K.white);K.steps(0,0,120,120,6,4);}
      else {K.steps(0,0,50,28,3,1.5);archPortal(K,0,0,45,44,22,K.stone,.34);K.box(0,0,45,22,44,6,K.white);for(const s of [-1,1]){K.box(s*15,11.3,8,.6,5,14,K.stone);K.box(s*15,-11.3,8,.6,5,14,K.stone);}K.cornice(0,0,47,24,43);}
      return K.finish();
    }
    if(id==='sh_bund'){
      const n=16;for(let j=0;j<n;j++){const x=-lm.w*.46+(j+.5)*lm.w*.92/n,w=lm.w*.88/n,h=[29,37,31,43,36,28,33,44][j%8];K.box(x,0,w,38,0,h,j%3?K.stone:K.red);K.windows(x,0,w,38,3,h-6,Math.round(w/5),Math.round(h/6));K.cornice(x,0,w,39,h);if(j===4){K.cyl(x,0,12,h,8,K.stone,12,24);K.dome(x,0,14,14,h+8,12,K.tile);}if(j===6){K.box(x,0,13,26,h,23,K.stone);clock(K,x,13.15,h+16,3.2);K.roof(x,0,17,30,h+23,7,K.tile);}}return K.finish();
    }
    if(id==='pa_vincennes'){
      const w=lm.w*.85,d=lm.d*.8;for(const s of [-1,1]){K.box(0,s*d/2,w,5,0,12,K.stone);K.box(s*w/2,0,5,d,0,12,K.stone);for(const q of [-1,1]){K.box(s*w/2,q*d/2,16,16,0,22,K.stone);for(let j=-1;j<=1;j++)K.box(s*w/2+j*5,q*d/2,3,17,22,2,K.white);}}
      K.box(-w*.26,0,38,38,0,49,K.stone);for(const s of [-1,1])for(const q of [-1,1])K.cyl(-w*.26+s*19,q*19,4,0,51,K.white,4,12);K.windows(-w*.26,0,38,38,8,30,4,5);return K.finish();
    }
    if(id==='wh_customs'||id==='sh_expoctr'){
      K.box(0,0,hw*2,hd*2,0,20,K.stone);K.windows(0,0,hw*2,hd*2,3,14,Math.round(hw/3),3);K.columns(0,0,hw*1.9,hd*2+1,0,18,12);const y=20,spire=id==='sh_expoctr';K.box(0,0,spire?28:17,spire?28:17,y,spire?24:17,K.stone);
      if(spire){K.cyl(0,0,15,44,13,K.white,15,8,6);K.cyl(0,0,2.5,57,53,K.gold,2.5,8,.2);}else {K.roof(0,0,23,23,37,8,K.tile);clock(K,0,8.65,31,3.4);}return K.finish();
    }
    if(lm.style==='louvre'){
      const ce=hw-62,wing=(x,z,w,d)=>{K.box(x,z,w,d,0,21,K.stone);K.windows(x,z,w,d,3,15,Math.round(w/5),3);K.taper(x,z,w+2,d+2,w-4,d-4,21,8,K.slate);K.cornice(x,z,w,d,20);};
      for(const s of [-1,1])wing(-57,s*hd,(ce+hw-60),23);
      for(const s of [-1,1]){wing(ce,s*51,124,20);wing(ce+s*52,0,20,84);}
      if((R.styleYear||0)>=1989){const x=-hw*.32,y=22;K.B.loft(K.rect(x,0,35,35,0),K.rect(x,0,.04,.04,y),K.glass);for(const s of [-1,1])for(const q of [-1,1])K.rod([x+s*17.5,0,q*17.5],[x,y,0],.2,K.white);}
      return K.finish();
    }
    const white=lm.style==='white',gold=lm.style==='gold',glass=lm.style==='glass',copper=lm.style==='copper',body=white?K.white:K.stone,roof=gold?K.gold:copper?K.tile:glass?K.glass:K.slate;
    if(lm.kind==='dome'){
      const bw=Math.min(hw,67),bd=Math.min(hd,55),baseH=H*.29,r=Math.min(bw,bd)*.48;
      K.box(0,0,bw*2,bd*2,0,baseH,body);K.windows(0,0,bw*2,bd*2,3,Math.max(4,baseH-5),Math.round(bw/3),2);K.cornice(0,0,bw*2,bd*2,baseH);
      if(glass){
        // Grand Palais: iron ribs and a long glazed barrel, with the crossing dome.
        for(let j=0;j<24;j++){const a=j/24*Math.PI,b=(j+1)/24*Math.PI,p=(t,z)=>[Math.cos(t)*bd*.75,baseH+Math.sin(t)*20,z];K.B.quad(p(a,-bw),p(a,bw),p(b,bw),p(b,-bw),K.glass);}
        K.dome(0,0,23,23,baseH+15,18,K.glass);for(let j=-4;j<=4;j++)K.rod([-bd*.75,baseH,j*bw/4],[0,baseH+22,j*bw/4],.3,K.tile);K.rod([0,H-1,0],[0,H+4,0],.4,K.tile);
      }else {
        K.cyl(0,0,r,baseH,H*.22,body,r,32);K.columns(0,0,r*1.5,r*1.5,baseH,H*.2,6);K.dome(0,0,r*1.12,r*1.12,H*.51,H*.32,roof);K.cyl(0,0,r*.16,H*.83,H*.1,body,r*.16,12);K.rod([0,H*.93,0],[0,H,0],.45,K.gold);
        if(white)for(const s of [-1,1])for(const q of [-1,1]){K.cyl(s*bw*.66,q*bd*.66,r*.4,baseH,H*.14,body,r*.4,20);K.dome(s*bw*.66,q*bd*.66,r*.45,r*.45,baseH+H*.14,H*.17,body);}
        if(!white){K.box(0,bd+5,bw*.9,16,0,baseH,body);K.columns(0,bd+6,bw*.86,17,0,baseH,8);K.B.tri([-bw*.5,baseH,bd+15],[bw*.5,baseH,bd+15],[0,baseH+10,bd+15],body);}
      }return K.finish();
    }
    // Renaissance palaces have real courtyards, corner pavilions, mansard roofs and dormers.
    const wing=(x,z,w,d,h)=>{K.box(x,z,w,d,0,h,K.stone);K.windows(x,z,w,d,3,h-6,Math.round(w/5),3);K.taper(x,z,w+1,d+1,w-5,d-5,h,8,K.slate);K.cornice(x,z,w,d,h);for(let j=-Math.floor(w/14);j<=Math.floor(w/14);j++)K.box(x+j*6,z+d*.4,2.3,1,h+1,3,K.white);};
    for(const s of [-1,1]){wing(0,s*(hd-11),hw*2,22,22);wing(s*(hw-11),0,22,hd*2-40,22);for(const q of [-1,1])wing(s*(hw-15),q*(hd-15),30,30,28);}
    if(id==='pa_hdv'){K.box(0,hd-10,20,25,22,15,K.stone);K.roof(0,hd-10,27,32,37,12,K.slate);clock(K,0,hd+2.6,32,2.5);}return K.finish();
  }
  // 主题乐园（v2.2 重做）：按真实布局与占地，体量克制、配色沿用地图的淡彩。局部坐标 x 向东、z 向南（入口在南）。
  // 香港迪士尼：南端入口与火车站 → 美国小镇大街 → 中央广场与城堡（2020 年起为奇妙梦想城堡），东侧明日世界（星际穿梭的白色穹顶），
  // 西侧探险世界（河流与泰山树屋岛）与灰熊山谷（红岩），西南反斗奇兵大本营（2011，橙色 U 形赛道），北侧迷离庄园（2013），外圈小火车；
  // 东京迪士尼（任务设施模型）：有玻璃顶的世界市集通向灰蓝屋顶的灰姑娘城堡，东侧太空山，西侧美国河与汤姆历险岛、巨雷山，外围一圈林带；
  // 海洋公园：图内为海滨乐园（山上乐园在地图南缘之外）——海洋奇观的穹顶、水上乐园湖、熊猫馆、香港老大街与入口，缆车由此向南上山
  function themepark(lm,R){
    const K=new Design(lm,R),N=K.N,B=K.B,w=lm.w,d=lm.d,yr=R.styleYear||(R.game&&R.game.clock.y)||2020;
    const pink=B.mat(N?0x9a8494:0xf3dde6,N,0x8a6a7a),water=B.mat(N?0x2e4a60:0x9fcbe2,false),spire=B.mat(N?0x3e5a9a:0x6f93cf,N,0x2c3f6a),lawn=B.mat(N?0x2f4a3c:0xc3dcb4,false),rock=B.mat(N?0x7a5a50:0xd29a82,N,0x5a3020),orange=B.mat(N?0x9a6a3a:0xf0a860,N,0x804010);
    const fronts=[K.brick,K.red,K.cool,K.stone,pink];
    const cone=(x,z,r,y,h,m)=>K.cyl(x,z,r,y,h,m,r,12,0.25);
    const tower=(x,z,r,h,body,top,th)=>{K.cyl(x,z,r,0,h,body,r,14);cone(x,z,r*1.25,h,th||r*2.4,top);K.rod([x,h+(th||r*2.4),z],[x,h+(th||r*2.4)+3,z],.3,K.gold);};
    const street=(z0,z1,x,gap,n,h)=>{for(let k=0;k<n;k++){const z=z0+(z1-z0)*(k+.5)/n;for(const s of [-1,1]){const xx=x+s*(gap/2+9);K.box(xx,z,16,(z1-z0)/n*.86,0,h+(k%2)*2,fronts[(k+(s>0?2:0))%fronts.length]);K.roof(xx,z,18,(z1-z0)/n*.9,h+(k%2)*2,3.5,K.tile,.3);}}};
    const loop=(rx,rz,y,m)=>{const n=40;for(let j=0;j<n;j++){const a=j/n*Math.PI*2,b=(j+1)/n*Math.PI*2;K.rod([Math.cos(a)*rx,y,Math.sin(a)*rz],[Math.cos(b)*rx,y,Math.sin(b)*rz],.5,m);}};
    const rocks=(x,z,s)=>{for(const [dx,dz,r,h] of [[0,0,22,34],[-18,10,14,24],[16,8,12,20],[6,-14,10,28],[-10,-12,9,18]])K.cyl(x+dx*s,z+dz*s,r*s,0,h*s,rock,r*s*.9,7,r*s*.35);};
    K.box(0,0,w*.94,d*.94,0,.25,lawn);
    if(lm.style==='castle'&&/disney/.test(lm.id)&&/^fac_tk/.test(lm.id)){
      // 东京迪士尼乐园（约 51 公顷）
      const cz=-d*.08;
      for(let j=0;j<36;j++){const a=j/36*Math.PI*2;K.tree(Math.cos(a)*w*.45,Math.sin(a)*d*.44,6);}   // 外围林带
      K.box(0,d*.3,30,d*.3,0,.35,K.paving);street(d*.16,d*.44,0,30,6,11);K.taper(0,d*.3,48,d*.28,30,d*.28,13,6,K.glass);   // 世界市集与玻璃顶
      K.cyl(0,d*.06,48,0,.35,K.paving,48,28);
      K.box(0,cz,70,56,0,8,K.stone);K.box(0,cz,56,42,8,16,K.white);
      for(const a of [-1,1])for(const b of [-1,1])tower(a*30,cz+b*24,6,30,K.white,spire,16);
      K.box(0,cz,26,22,24,14,K.white);tower(0,cz,10,40,K.white,spire,14);for(const a of [-1,1])tower(a*14,cz-6,4.5,40,K.white,spire,12);K.rod([0,54,cz],[0,60,cz],.5,K.gold);
      K.dome(w*.3,-d*.02,42,42,6,24,K.white);K.cyl(w*.3,-d*.02,42,0,6,K.concrete,42,28);for(let j=0;j<10;j++){const a=j/10*Math.PI*2;K.rod([w*.3+Math.cos(a)*42,6,-d*.02+Math.sin(a)*42],[w*.3+Math.cos(a)*30,26,-d*.02+Math.sin(a)*30],.4,K.concrete);}   // 太空山
      K.cyl(-w*.28,-d*.02,w*.14,0,.4,water,d*.2,30);for(let j=0;j<6;j++)K.tree(-w*.28+(j%3-1)*14,-d*.02+((j/3)|0)*16-8,5);   // 美国河与汤姆历险岛
      rocks(-w*.3,d*.2,1.1);rocks(-w*.12,-d*.32,.8);   // 巨雷山、飞溅山
      for(let k=0;k<4;k++){const x=w*(-.12+k*.08),z=-d*.36;K.box(x,z,22,16,0,7,fronts[k%fronts.length]);K.roof(x,z,24,18,7,4,K.tile,.3);}   // 卡通城
      loop(w*.42,d*.4,1,K.dark);
    }else if(lm.style==='castle'&&lm.id==='sh_disney'){
      // 上海迪士尼乐园（约 91 公顷，2016）：奇幻童话城堡（约 60 m，最高的迪士尼城堡）在园区中央，南面米奇大街与奇想花园，
      // 东侧明日世界的创极速光轮波浪形玻璃顶棚，西侧宝藏湾湖面与海盗船、探险岛的咆哮山，北侧梦幻世界与七个小矮人矿山车
      const cz=-d*.04;
      for(let j=0;j<48;j++){const a=j/48*Math.PI*2;K.tree(Math.cos(a)*w*.46,Math.sin(a)*d*.45,6);}   // 外围林带
      K.box(0,d*.31,30,d*.26,0,.35,K.paving);street(d*.19,d*.44,0,30,6,11);   // 米奇大街
      K.cyl(0,d*.1,66,0,.35,K.paving,66,28);K.cyl(0,d*.1,52,.35,.2,lawn,52,28);for(let j=0;j<12;j++){const a=j/12*Math.PI*2;K.tree(Math.cos(a)*58,d*.1+Math.sin(a)*58,5);}   // 奇想花园
      K.box(0,cz,100,76,0,9,K.stone);K.box(0,cz,80,58,9,18,K.white);
      for(const a of [-1,1])for(const b of [-1,1])tower(a*42,cz+b*31,7,32,K.white,spire,18);
      for(const a of [-1,1])tower(a*24,cz+24,5,40,K.white,spire,14);
      K.box(0,cz,40,32,27,18,K.white);tower(0,cz,12,52,K.white,spire,16);for(const a of [-1,1])tower(a*17,cz-9,5.5,46,K.white,K.gold,14);K.rod([0,68,cz],[0,75,cz],.6,K.gold);
      const tx=w*.28,tz=d*.04;K.cyl(tx,tz,44,0,3,K.concrete,44,24);
      for(let j=0;j<16;j++){const x0=tx-64+j*8,x1=x0+8,h0=15+7*Math.sin(j/16*Math.PI*2),h1=15+7*Math.sin((j+1)/16*Math.PI*2);K.B.quad([x0,h0,tz-36],[x1,h1,tz-36],[x1,h1,tz+36],[x0,h0,tz+36],K.glass);}   // 创极速光轮顶棚
      K.cyl(-w*.3,d*.1,w*.14,0,.4,water,d*.17,30);K.box(-w*.3,d*.1,24,8,.4,6,K.wood);for(const s of [-8,4])K.rod([-w*.3+s,6,d*.1],[-w*.3+s,30,d*.1],.6,K.wood);   // 宝藏湾与海盗船
      rocks(-w*.26,-d*.22,1.6);   // 探险岛·咆哮山
      rocks(-w*.04,-d*.34,.9);for(let k=0;k<4;k++){const x=w*(.06+k*.07),z=-d*.34;K.box(x,z,20,16,0,8,fronts[k%fronts.length]);K.roof(x,z,22,18,8,5,K.tile,.35);}   // 梦幻世界与七个小矮人矿山车
      if(yr>=2018){const x=w*.3,z=d*.32;K.box(x,z,60,40,0,10,orange);for(let j=0;j<8;j++)K.box(x-26+j*7.5,z-20,4,4,10,6+(j%3)*3,[K.red,K.cool,K.gold][j%3]);}   // 玩具总动员（2018）
      if(yr>=2023){const x=w*.3,z=-d*.3;K.box(x,z,70,50,0,14,K.stone);K.taper(x,z,70,50,52,34,14,8,K.green);}   // 疯狂动物城（2023）
    }else if(lm.style==='castle'){
      // 香港迪士尼乐园（约 27 公顷）
      const cz=-d*.1,modern=yr>=2020;
      K.box(0,d*.42,60,26,0,9,K.red);K.roof(0,d*.42,64,30,9,5,K.tile,.3);clock(K,0,d*.42+13.2,12,2);   // 入口火车站
      K.box(0,d*.24,28,d*.32,0,.35,K.paving);street(d*.1,d*.38,0,28,5,10);
      K.cyl(0,d*.03,42,0,.35,K.paving,42,28);
      if(modern){   // 奇妙梦想城堡（2020，约 51 m）
        K.box(0,cz,76,58,0,7,K.stone);K.box(0,cz,58,44,7,15,K.white);
        for(const a of [-1,1])for(const b of [-1,1])tower(a*32,cz+b*25,6,28,pink,spire,18);
        K.box(0,cz,30,24,22,14,K.white);tower(0,cz,10,40,K.white,spire,13);for(const a of [-1,1]){tower(a*15,cz-8,5,36,pink,K.gold,12);tower(a*22,cz+6,4,30,K.cool,spire,10);}K.rod([0,53,cz],[0,58,cz],.5,K.gold);
      }else{   // 睡公主城堡（2005–2019，约 25 m）
        K.box(0,cz,52,40,0,5,K.stone);K.box(0,cz,40,30,5,11,pink);
        for(const a of [-1,1])for(const b of [-1,1])tower(a*20,cz+b*15,4.5,18,pink,spire,11);
        tower(0,cz,7,24,pink,spire,11);for(const a of [-1,1])tower(a*9,cz-6,3,22,pink,spire,9);
      }
      K.dome(w*.3,d*.02,34,34,5,20,K.white);K.cyl(w*.3,d*.02,34,0,5,K.concrete,34,28);   // 星际穿梭（明日世界）
      K.cyl(-w*.27,d*.02,w*.13,0,.4,water,d*.17,28);for(let j=0;j<5;j++)K.tree(-w*.27+(j-2)*9,d*.02,6);K.box(-w*.27,d*.02,4,4,0,14,K.wood);   // 探险世界的河与泰山树屋
      if(yr>=2012)rocks(-w*.38,-d*.25,1);   // 灰熊山谷
      if(yr>=2011){const x=-w*.26,z=d*.3;for(let j=0;j<16;j++){const t=j/15,u=(j+1)/15,p=(s)=>[x+(s-.5)*60,4+30*Math.pow(2*s-1,2),z];K.rod(p(t),p(u),1.2,orange);}K.box(x,z,64,6,0,2,orange);}   // 反斗奇兵大本营
      if(yr>=2013){const x=w*.12,z=-d*.36;K.box(x,z,40,28,0,16,K.brick);K.roof(x,z,44,32,16,9,K.slate,.4);tower(x+18,z-10,4,22,K.brick,K.slate,9);}   // 迷离庄园
      K.box(-w*.08,-d*.32,34,18,0,9,K.white);for(let j=-2;j<=2;j++)cone(-w*.08+j*7,-d*.32+9,1.6,9,6,K.gold);   // 小小世界
      loop(w*.44,d*.42,1,K.dark);
    }else{
      // 海洋公园海滨乐园（山上乐园在地图之外）
      K.dome(-w*.22,-d*.05,32,32,6,18,K.glass);K.cyl(-w*.22,-d*.05,32,0,6,K.concrete,32,28);   // 海洋奇观
      K.cyl(w*.08,d*.05,w*.16,0,.4,water,d*.15,28);K.cyl(w*.08,d*.05,2,0,6,K.white,2,8,.4);   // 水上乐园湖与喷泉
      K.box(w*.3,-d*.18,46,30,0,10,K.white);K.roof(w*.3,-d*.18,50,34,10,6,K.green,.3);   // 熊猫馆
      for(let k=0;k<5;k++){const x=-w*.36+k*16,z=d*.28;K.box(x,z,12,14,0,8,fronts[k%fronts.length]);K.roof(x,z,14,16,8,4,K.tile,.4);}   // 香港老大街
      K.box(w*.32,d*.36,60,10,0,9,K.cool);K.box(w*.32,d*.36,66,14,9,1,K.white);   // 入口
      // 缆车：由海滨向南上山（山上乐园在南缘图外），塔架与车厢
      const cx0=-w*.05,cz0=d*.12,dir=[-.05,1];const L=Math.hypot(dir[0],dir[1]);let prev=null;
      for(let j=0;j<6;j++){const x=cx0+dir[0]/L*j*80,z=cz0+dir[1]/L*j*80,h=16+j*7;K.box(x,z,3,3,0,h,K.concrete);const top=[x,h,z];if(prev)K.rod(prev,top,.25,K.dark);prev=top;}
      for(let j=0;j<4;j++){const t=j*1.3+.5,x=cx0+dir[0]/L*t*80,z=cz0+dir[1]/L*t*80,h=16+t*7-4;K.box(x,z,4,4,h,3.5,[K.red,K.gold,K.cool][j%3]);}
      K.box(cx0,cz0-8,22,14,0,7,K.white);   // 缆车站
    }
    return K.finish();
  }
  // 任务设施的示意建筑（v2.2）：没有地标数据的医院、商场、商务区、公园等，体量克制、配色与地图上的地标一致
  function hospital(lm,R){
    const K=new Design(lm,R),w=lm.w,d=lm.d,H=lm.h||34,sign=K.B.mat(K.N?0x8fd0d8:0x3f8a9c,K.N,0x60c0d0);
    K.plaza(w,d);
    K.box(0,d*.2,w*.86,d*.4,0,12,K.stone);K.windows(0,d*.2,w*.86,d*.4,2,8,Math.round(w/9),2);K.cornice(0,d*.2,w*.86,d*.4,12);K.box(0,d*.4+.3,w*.28,1,0,9,K.glass);   // 门诊裙房与玻璃门厅
    K.box(0,-d*.2,w*.74,22,0,H,K.white);K.windows(0,-d*.2,w*.74,22,4,H-8,Math.round(w*.74/6),Math.round(H/4));K.cornice(0,-d*.2,w*.74,22,H);   // 病房板楼
    K.box(-w*.33,0,20,d*.55,0,H*.7,K.white);K.windows(-w*.33,0,20,d*.55,4,H*.7-8,3,Math.round(H*.7/4));
    const hx=w*.2,hz=-d*.2;K.cyl(hx,hz,8.5,H+.6,.4,K.paving,8.5,20);for(const s of [-1,1])K.box(hx+s*2.6,hz,1,6,H+1,.15,K.white);K.box(hx,hz,5,1,H+1,.15,K.white);   // 屋顶直升机坪
    K.box(-w*.2,hz+11.2,2.2,.5,H-9,6,sign);K.box(-w*.2,hz+11.2,6,.5,H-7,2.2,sign);
    for(const s of [-1,1])K.tree(s*w*.42,d*.44,4);
    return K.finish();
  }
  function mall(lm,R){
    const K=new Design(lm,R),w=lm.w,d=lm.d,H=lm.h||28,base=H*.6,sign=K.B.mat(K.N?0xe0a860:0xd5946a,K.N,0xe09040);
    K.plaza(w,d);
    K.box(0,0,w*.88,d*.8,0,base,K.stone);K.windows(0,0,w*.88,d*.8,3,base-6,Math.round(w/9),2);K.cornice(0,0,w*.88,d*.8,base);
    K.box(0,d*.4+.4,w*.56,.7,base-7,4,sign);K.box(0,d*.4+.3,w*.3,1,0,base-9,K.glass);   // 招牌带与入口玻璃幕墙
    K.taper(-w*.12,0,w*.4,d*.3,w*.3,d*.2,base,6,K.glass);   // 中庭天窗
    K.box(w*.24,-d*.12,w*.3,d*.36,base,H*.9,K.glass);K.cornice(w*.24,-d*.12,w*.3,d*.36,base+H*.9);   // 上部办公 / 酒店塔楼
    return K.finish();
  }
  function cluster(lm,R){
    const K=new Design(lm,R),w=lm.w,d=lm.d,H=lm.h||140,g1=facade(K.B,K.N,71,0xb2c6d4),g2=facade(K.B,K.N,73,0xc2ccd4);
    K.plaza(w,d);K.box(0,0,w*.9,d*.85,0,10,K.stone);
    for(const [x,z,tw,td,h,m] of [[-w*.24,-d*.18,w*.3,d*.32,H,g1],[w*.22,-d*.2,w*.28,d*.3,H*.72,g2],[0,d*.24,w*.32,d*.28,H*.5,g1]]){K.box(x,z,tw,td,10,h-10,m);K.cornice(x,z,tw,td,h);K.box(x,z,tw*.7,td*.7,h,4,K.slate);}
    return K.finish();
  }
  function garden(lm,R){
    const K=new Design(lm,R),w=lm.w,d=lm.d,N=K.N,B=K.B,map=R.game&&R.game.mapId,zoo=lm.style==='zoo';
    const lawn=B.mat(N?0x2f4a3c:0xb6d6a8,false),water=B.mat(N?0x2e4a60:0x9fcbe2,false);
    K.box(0,0,w*.94,d*.94,0,.25,lawn);K.cyl(w*.24,d*.12,w*.2,0,.35,water,d*.17,24);
    K.box(0,-d*.05,w*.9,5,0,.3,K.paving);K.box(-w*.08,0,5,d*.9,0,.3,K.paving);
    const px=-w*.3,pz=-d*.24;
    if(zoo){for(const [a,b] of [[-.3,.22],[.05,-.3],[.3,-.28]]){const x=w*a,z=d*b;for(let j=0;j<10;j++){const t=j/10*Math.PI*2,u=(j+1)/10*Math.PI*2;K.rod([x+Math.cos(t)*24,1,z+Math.sin(t)*18],[x+Math.cos(u)*24,1,z+Math.sin(u)*18],.25,K.wood);}K.box(x,z,10,7,0,5,K.wood);K.roof(x,z,13,10,5,3,K.tile,.3);}}
    else if(map==='pa'){for(let j=0;j<8;j++){const a=j/8*Math.PI*2;K.cyl(px+Math.cos(a)*7,pz+Math.sin(a)*7,.4,0,5,K.white,.4,6);}K.cyl(px,pz,8,0,.5,K.stone,8,16);K.dome(px,pz,8.5,8.5,5,4,K.tile);}
    else if(map==='tk'){K.box(px,pz,12,9,.4,4.5,K.wood);K.roof(px,pz,16,13,4.9,3.5,K.slate,.4);K.box(px,pz+14,9,1,0,.6,K.stone);for(const s of [-1,1])K.cyl(px+s*4,pz+16,.45,0,6,K.red,.45,6);K.box(px,pz+16,11,1,5.6,.7,K.red);}
    else {for(let j=0;j<6;j++){const a=j/6*Math.PI*2;K.cyl(px+Math.cos(a)*5,pz+Math.sin(a)*5,.4,.5,4,K.red,.4,6);}K.cyl(px,pz,6.5,0,.5,K.stone,6.5,6);K.octRoof(px,pz,7.5,4.5,4,K.tile,6);}
    for(let j=0;j<12;j++){const a=j/12*Math.PI*2+.2;K.tree(Math.cos(a)*w*.4,Math.sin(a)*d*.38,4+(j%3));}
    return K.finish();
  }
  // 客机（约 A330 / 波音 767 的尺度）：x,z 为机身中点，ang 为机头朝向；机身、后掠主翼、平尾、垂尾与翼下发动机
  function airliner(K,x,z,ang,L,body,tail){
    const ca=Math.cos(ang),sa=Math.sin(ang),P=(u,v,y)=>[x+u*ca-v*sa,y,z+u*sa+v*ca],r=L*.05,y0=r+2.6,span=L*.95,wy=y0-r*.35;
    K.rod(P(-L*.42,0,y0+r*.15),P(L*.4,0,y0),r,body);K.rod(P(L*.4,0,y0),P(L*.5,0,y0-r*.25),r*.62,body);K.rod(P(-L*.42,0,y0+r*.15),P(-L*.5,0,y0+r*.7),r*.45,body);
    for(const s of [-1,1]){
      K.B.quad(P(L*.1,0,wy),P(L*.02,s*r,wy),P(-L*.22,s*span/2,wy+1.2),P(-L*.12,s*span/2,wy+1.2),body);K.B.quad(P(L*.1,0,wy),P(-L*.12,s*span/2,wy+1.2),P(-L*.16,s*span/2,wy+1.2),P(-L*.08,0,wy),body);
      K.B.tri(P(-L*.38,0,y0+r*.5),P(-L*.5,s*L*.17,y0+r*.9),P(-L*.47,0,y0+r*.6),body);
      K.rod(P(L*.02,s*span*.17,wy-r*.75),P(-L*.07,s*span*.17,wy-r*.75),r*.36,K.concrete);
    }
    K.B.quad(P(-L*.34,0,y0+r*.8),P(-L*.47,0,y0+L*.2),P(-L*.52,0,y0+L*.2),P(-L*.48,0,y0+r*.8),tail);
  }
  function airport(lm,R){
    const K=new Design(lm,R),N=K.N,B=K.B,T=lm.T||400,w=lm.w,d=lm.d,rw=lm.rwOff||250,seed=Array.from(lm.id).reduce((s,c)=>s+c.charCodeAt(0),0);
    const apron=B.mat(N?0x3a4552:0xd3dae0,false),mark=B.mat(N?0xb69a4a:0xe2c25a,N,0x806020),body=B.mat(N?0xa8b2be:0xf6f7f9,N,0x2a3038);
    const tails=[B.mat(N?0x8a4a48:0xc8463c,false),B.mat(N?0x3a5a86:0x2f64b0,false),B.mat(N?0x2f6a5a:0x1f8a6a,false),B.mat(N?0x8a6a3a:0xd99a32,false)];
    const zf=-d/2+64;   // 航站楼空侧立面
    K.box(0,8,w,d-16,0,.3,apron);K.box(0,d/2+20,w*1.05,44,0,.3,apron);   // 停机坪与平行滑行道
    K.box(0,d/2+20,w*1.05,1,.3,.05,mark);for(let j=0;j<Math.round(rw/60);j++){const x=-w*.45+j*w*.9/Math.max(1,Math.round(rw/60)-1);K.box(x,d/2+20+(rw-d/2-20)/2,1,rw-d/2-20,0,.3,apron);}   // 联络道
    // 航站楼：长条主楼 + 起伏的大跨屋面 + 陆侧雨棚
    K.box(0,zf-25,T,50,0,15,K.concrete);K.box(0,zf-.6,T*.96,1,1,13,K.glass);K.box(0,zf-56,T*.9,10,6,1.2,K.white);
    const n=24;for(let j=0;j<n;j++){const x0=-T/2+j*T/n,x1=x0+T/n,h0=17+3*Math.sin(j/n*Math.PI*3),h1=17+3*Math.sin((j+1)/n*Math.PI*3);K.B.quad([x0,h0,zf-54],[x1,h1,zf-54],[x1,h1,zf+4],[x0,h0,zf+4],K.white);}
    // 登机廊桥与近机位客机（机头朝航站楼）
    const stands=Math.max(3,Math.floor(T/75));
    for(let j=0;j<stands;j++){
      const x=-T/2+T*(j+.5)/stands;K.box(x,zf+13,3.6,26,4.2,3.4,K.concrete);K.cyl(x,zf+27,3,0,7.6,K.concrete,3,8);
      K.box(x,zf+64,1,60,.3,.04,mark);
      if((j*7+seed)%5!==3)airliner(K,x,zf+62,-Math.PI/2,j%3?58:68,body,tails[(j+seed)%4]);
    }
    // 远机位、滑行与跑道上的客机
    if(d>=250)for(let j=0;j<3;j++){const x=-w*.4+j*w*.13;airliner(K,x,zf+175,-Math.PI/2,52,body,tails[(j+seed+1)%4]);}
    airliner(K,w*.32,d/2+20,0,60,body,tails[(seed+2)%4]);
    airliner(K,-w*.35,rw,Math.PI,64,body,tails[(seed+3)%4]);
    // 塔台、机库
    const tx=-T/2-48,tz=zf-30;K.cyl(tx,tz,4.6,0,42,K.white,4.6,12,3.8);K.cyl(tx,tz,8,42,6,K.glass,8,12,9);K.cyl(tx,tz,9.4,48,1.4,K.slate,9.4,12,7);K.rod([tx,49,tz],[tx,56,tz],.3,K.slate);
    for(const s of [0,1]){const x=T/2+70+s*82,z=-d/2+60;K.box(x,z,72,56,0,14,K.concrete);K.taper(x,z,72,56,72,20,14,8,K.slate);}
    if(N)for(let j=0;j<5;j++){const x=-w*.42+j*w*.21;K.rod([x,0,zf+120],[x,22,zf+120],.35,K.slate);K.box(x,zf+120,3,1.6,21,1,K.lamp);}
    return K.finish();
  }
  // 真实航站楼（v3.1）：按 terminals.js 的构件（主楼、指廊、圆楼、弧形楼、塔台、穹顶）手工建模，画法在 models3d-landmarks.js
  function terminal(lm,R){const K=new Design(lm,R);if(CM.Models3D.buildTerminal)CM.Models3D.buildTerminal(K,lm);return K.finish();}
  // 没有地标数据的铁路客运站（v2.2）：盖在铁路上的两跨站台雨棚 + 一侧的站房；巴黎为石砌立面与芒萨尔屋顶，其余为现代站房
  function station2(lm,R){
    const K=new Design(lm,R),w=lm.w,sd=lm.side||1,map=R.game&&R.game.mapId,cw=20;
    if(lm.tracks){
      for(const v0 of [-cw,0]){const z=v0+cw/2;K.box(0,z,w*.94,cw-2,6.2,.7,K.white);for(let j=0;j<=6;j++){const x=-w*.44+j*w*.88/6;K.rod([x,0,z],[x,6.2,z],.35,K.slate);}K.box(0,z,w*.9,4,0,1.1,K.paving);}
    }
    const hz=lm.tracks?sd*(cw+20):0,hw=lm.tracks?64:w/2,front=hz+sd*14;
    if(map==='pa'){
      K.box(0,hz,hw*2,28,0,15,K.stone);K.windows(0,hz,hw*2,28,3,9,Math.round(hw/5),2);K.taper(0,hz,hw*2+1,29,hw*2-6,23,15,6,K.slate);K.cornice(0,hz,hw*2,28,15);
      archPortal(K,0,front,22,19,4,K.stone,.6);clock(K,0,front+2.2,22,2.2);
    }else{
      K.box(0,hz,hw*2,28,0,12,K.concrete);K.box(0,front-sd*.6,hw*2-16,1,1.5,9,K.glass);K.box(0,hz,hw*2+6,34,12,1.2,K.white);
      K.box(0,hz,32,30,12,6,K.glass);K.box(0,hz,36,34,18,1,K.white);K.box(0,front+sd*6,hw*1.2,10,7,.8,K.white);   // 中央大厅与入口雨棚
    }
    for(const s of [-1,1])K.tree(s*(hw+10),front+sd*12,4);
    return K.finish();
  }
  // 北京地标（v2.4）：按真实形体与尺度建模（米；x 向东、z 向南、y 向上），配色沿用地图的淡彩：宫殿为白石台基、红墙红柱、黄琉璃顶，
  // 天坛为蓝琉璃三重檐，钟楼为灰砖，现代建筑按各自的标志形体（央视大楼的折环、中国尊的「尊」形收腰、鸟巢的交错钢构、水立方的气泡膜、
  // 国家大剧院的椭球壳与中间的玻璃带）。没有在这里出现的北京地标仍按类型生成
  function beijing(lm,R){
    const K=new Design(lm,R),B=K.B,N=K.N,id=lm.id;
    const M=(day,night,glow)=>B.mat(N?night:day,N,glow||0);
    const yellow=M(0xd9a526,0xb08d40,0x7a5410),ver=M(0xa63a30,0x86453c,0x6e2a1c),marble=K.white,green=M(0x2f7b58,0x2c5f4a,0x153a2a),blueG=M(0x2d5aa0,0x2b4f86,0x162c58);
    const grey=M(0x8e9196,0x6c7178,0x2e2a24),beige=M(0xe6dccb,0x9d978c,0x5f5444),gold=M(0xd8aa3a,0xc9a24a,0x7a5a12),steel=M(0xb8bec6,0x7d8692,0x2a3644),dark=K.dark;
    const cone=(x,z,r0,y0,r1,y1,m,n=24,rz0=r0,rz1=r1,rot=0)=>B.loft(K.ring(x,z,r0,rz0,y0,n,rot),K.ring(x,z,Math.max(.05,r1),Math.max(.05,rz1),y1,n,rot),m,true);
    // 宫殿式殿宇：（可选）白石台基、红墙红柱、黄琉璃顶；dbl 为重檐（下檐、上层墙身、上檐）。返回屋脊高度
    const hall=(x,z,w,d,y,h,roofM=yellow,dbl=false,base=0)=>{
      if(base){K.box(x,z,w+base*2,d+base*2,y,1.6,marble);y+=1.6;}
      K.box(x,z,w*.92,d*.84,y,h,ver);K.columns(x,z,w*.96,d*.9,y,h,Math.max(4,Math.min(12,Math.round(w/6))),ver);
      if(dbl){K.roof(x,z,w+6,d+6,y+h,h*.32,roofM,1);K.box(x,z,w*.8,d*.68,y+h+h*.28,h*.36,ver);K.roof(x,z,w+2,d+2,y+h+h*.6,h*.72,roofM,1.4);return y+h*2.32;}
      K.roof(x,z,w+5,d+5,y+h,h*.68,roofM,1.2);return y+h*1.68;
    };
    const terrace=(x,z,w,d,levels,h)=>{for(let j=0;j<levels;j++){const s=1-j*.08;K.box(x,z,w*s,d*s,j*h,h,marble);K.box(x,z,w*s+.6,d*s+.6,(j+1)*h-.15,.3,marble);}return levels*h;};
    const pyramid=(x,z,r,y,h,m)=>K.octRoof(x,z,r,y,h,m,4);
    const facadeGlass=(seed,c)=>facade(B,N,seed,c||0xb6cbd8);
    switch(id){
      case 'bj_tam':{   // 天安门：红色城台（五个券门）上的重檐歇山城楼，前有金水桥与华表
        K.box(0,0,121,41,0,1.2,marble);K.box(0,0,118,38,1.2,11.8,ver);K.box(0,0,119.5,39.5,13,.9,yellow);
        for(let i=-2;i<=2;i++){const w=i?5.4:7,hh=i?7.5:9;K.box(i*16,19.3,w,.7,1.2,hh,dark);K.box(i*16,-19.3,w,.7,1.2,hh,dark);}
        hall(0,0,57,24,13.9,9,yellow,true,4);
        for(let i=-2;i<=2;i++)K.box(i*13,33,i?5:7,12,0,1.2,marble);
        for(const s of [-1,1]){K.cyl(s*30,40,1,0,9.6,marble,1,8);K.box(s*30,40,4,.6,8.2,.5,marble);}
        return K.finish();
      }
      case 'bj_gugong':{   // 故宫：红墙与四角角楼、午门、中轴线上的三大殿（三层汉白玉台基）与后三宫、东西六宫、神武门
        const W=lm.w*.5,D=lm.d*.5;K.box(0,0,W*2-6,D*2-6,0,.3,K.paving);
        for(const s of [-1,1]){K.box(0,s*D,W*2,4,0,10,ver);K.box(s*W,0,4,D*2,0,10,ver);K.box(0,s*D,W*2+1,5,10,.8,yellow);K.box(s*W,0,5,D*2+1,10,.8,yellow);}
        for(const s of [-1,1])for(const q of [-1,1]){const x=s*(W-6),z=q*(D-6);K.box(x,z,14,14,0,10,ver);hall(x,z,10,10,10,5,yellow);K.roof(x,z,16,8,13,5,yellow,1.2);K.roof(x,z,8,16,13,5,yellow,1.2);pyramid(x,z,5,19,4,yellow);}
        // 午门（南）：凹字形城台与五座门楼；神武门（北）
        K.box(0,D-14,126,32,0,13,ver);for(const s of [-1,1]){K.box(s*50,D+22,26,70,0,13,ver);hall(s*50,D+48,16,14,13,6,yellow,true);hall(s*50,D-4,16,14,13,6,yellow,true);}
        hall(0,D-14,60,24,13,9,yellow,true,2);K.box(0,D-14,128,34,13,.6,yellow);
        K.box(0,-D+12,70,24,0,11,ver);hall(0,-D+12,40,16,11,7,yellow,true,1.5);
        // 外朝：太和门、三台、太和殿、中和殿、保和殿
        hall(0,D-170,48,22,0,8,yellow,true,4);
        const tz=D-330,th=terrace(0,tz,130,232,3,2.6);
        hall(0,tz+70,62,34,th,11,yellow,true,2);
        K.box(0,tz+5,22,22,th,8,ver);K.columns(0,tz+5,23,23,th,8,4,ver);pyramid(0,tz+5,17,th+8,9,yellow);K.sphere(0,tz+5,th+17.5,1,1.4,1,gold);
        hall(0,tz-60,48,26,th,10,yellow,true,2);
        // 内廷：乾清门、乾清宫、交泰殿、坤宁宫；东西六宫；御花园
        hall(0,-60,34,14,0,7,yellow,false,2);
        const iz=-150,ih=terrace(0,iz,70,150,1,2.4);hall(0,iz+45,44,22,ih,9,yellow,true,1.5);K.box(0,iz,16,16,ih,6,ver);pyramid(0,iz,12,ih+6,7,yellow);hall(0,iz-45,42,20,ih,8,yellow,true,1.5);
        for(const s of [-1,1])for(let j=0;j<3;j++)for(let i=0;i<2;i++){const x=s*(110+i*48),z=-100-j*55;K.box(x,z,42,44,0,.3,K.paving);hall(x,z-6,26,12,0,6,yellow);}
        for(const s of [-1,1]){hall(s*190,D-210,40,18,0,8,yellow,false,3);hall(s*190,D-280,30,14,0,7,yellow);}
        for(let j=0;j<10;j++)K.tree(((j%5)-2)*30,-D+50+Math.floor(j/5)*24,5);
        return K.finish();
      }
      case 'bj_qnd':{   // 天坛祈年殿：三层圆形汉白玉台基，圆形殿身与三重檐蓝琉璃攒尖顶、鎏金宝顶
        K.cyl(0,0,45,0,1.9,marble,45,48);K.cyl(0,0,38.5,1.9,1.9,marble,38.5,48);K.cyl(0,0,32,3.8,1.9,marble,32,48);
        for(const [r,y] of [[45,1.9],[38.5,3.8],[32,5.7]]){const g=new T.TorusGeometry(r-.4,.25,4,64);B.add(g,marble,0,y+.6,0,1,1,1,Math.PI/2);g.dispose();}
        K.cyl(0,0,16,5.7,8.5,ver,16,32);for(let j=0;j<24;j++){const a=j/24*Math.PI*2;K.cyl(Math.cos(a)*16.6,Math.sin(a)*16.6,.55,5.7,8.5,ver,.55,6);}
        cone(0,0,22,14.2,15,18.6,blueG,32);K.cyl(0,0,13,18.6,3,ver,13,32);cone(0,0,18.5,21.6,11.5,25.2,blueG,32);K.cyl(0,0,10,25.2,3,ver,10,32);
        cone(0,0,14.5,28.2,7,32,blueG,32);cone(0,0,7,32,.6,35.4,blueG,32);K.sphere(0,0,36.6,1.6,2.4,1.6,gold);
        return K.finish();
      }
      case 'bj_gulou':{   // 钟鼓楼：南为红墙鼓楼（重檐歇山），北为灰砖钟楼，相距约 100 m
        K.box(0,40,52,32,0,14,ver);for(let i=-1;i<=1;i++)K.box(i*14,56.2,i?6:7,.6,0,8,dark);hall(0,40,42,22,14,9,K.slate,true,1.5);
        K.box(0,-48,32,32,0,17,grey);for(const s of [-1,1]){K.box(0,-48+s*16.2,7,.6,0,9,dark);K.box(s*16.2,-48,.6,7,0,9,dark);}
        K.box(0,-48,25,25,17,10,grey);K.roof(0,-48,32,32,27,4,K.slate,1);K.box(0,-48,20,20,30,4,grey);K.roof(0,-48,27,27,34,9,K.slate,1.3);
        return K.finish();
      }
      case 'bj_baita':{   // 北海白塔：藏式喇嘛塔——须弥座、覆钵形塔肚（南侧红色眼光门）、十三天相轮、华盖与宝顶
        K.box(0,0,28,28,0,3,marble);K.box(0,0,22,22,3,2.2,marble);K.box(0,0,19,19,5.2,2,marble);
        const prof=[[8.5,7.2],[10.8,9.5],[11.2,12],[10.2,15],[7.6,17.6],[5,18.8]];
        for(let j=1;j<prof.length;j++)B.loft(K.ring(0,0,prof[j-1][0],prof[j-1][0],prof[j-1][1],28),K.ring(0,0,prof[j][0],prof[j][0],prof[j][1],28),marble,j===prof.length-1);
        K.box(0,10.4,4,.8,10.5,5,ver);K.box(0,0,7,7,18.8,2,marble);cone(0,0,4.2,20.8,1.6,30.5,marble,20);
        for(let j=0;j<13;j++){const y=21.2+j*.72,r=4.1-j*.19;const g=new T.TorusGeometry(r,.12,3,24);B.add(g,marble,0,y,0,1,1,1,Math.PI/2);g.dispose();}
        K.cyl(0,0,3.8,30.6,.5,gold,3.8,24);cone(0,0,1.4,31.1,.4,33.5,gold,12);K.sphere(0,0,34.4,.9,1.2,.9,gold);
        return K.finish();
      }
      case 'bj_fxg':{   // 颐和园佛香阁：高台上的八角三层四重檐阁楼，黄琉璃瓦绿剪边
        K.box(0,0,58,58,0,10,K.stone);K.box(0,0,48,48,10,10,K.stone);K.box(0,0,49,49,20,.8,marble);
        const eave=(r0,y0,r1,y1)=>cone(0,0,r0,y0,r1,y1,yellow,8,r0,r1,Math.PI/8);
        K.cyl(0,0,13.5,20.8,8,ver,13.5,8);eave(19,28.8,12,31.6);K.cyl(0,0,12,31.6,6.5,ver,12,8);eave(16.5,38.1,10,40.6);
        K.cyl(0,0,10,40.6,5.5,ver,10,8);eave(14,46.1,8.4,48.4);K.cyl(0,0,8.4,48.4,4.5,ver,8.4,8);eave(12,52.9,.6,59.6);
        for(const y of [28.8,38.1,46.1,52.9])K.cyl(0,0,19-(y-28.8)*.29,y-.2,.3,green,19-(y-28.8)*.29,8);
        K.rod([0,59.6,0],[0,62.4,0],.6,gold);
        return K.finish();
      }
      case 'bj_museum':{   // 国家博物馆：米色石材的长方体，西立面（面向广场）十根方柱的高大柱廊，檐口一圈黄琉璃
        const w=150,d=Math.min(lm.d*.95,190);K.box(0,0,w,d,0,33,beige);K.windows(0,0,w,d,6,24,10,4);K.box(0,0,w+1.6,d+1.6,33,1.6,yellow);K.box(0,0,w+3,d+3,34.6,1.2,beige);
        for(let j=0;j<10;j++){const z=-45+j*10;K.box(-w/2-9,z,3.2,3.2,0,33,beige);}K.box(-w/2-9,0,6,100,33,3,beige);K.box(-w/2-3,0,3,60,0,30,facadeGlass(41,0x9fb3c2));
        K.box(0,0,w+30,d+20,0,.4,K.paving);
        return K.finish();
      }
      case 'bj_bjz':{   // 北京站：中央大厅的平缓拱顶，两侧钟楼（重檐攒尖顶，绿琉璃黄剪边），两端角亭
        K.box(0,0,206,56,0,17,beige);K.windows(0,0,206,56,3,12,20,2);K.box(0,0,208,58,17,1,beige);
        K.box(0,6,64,46,0,22,beige);for(let j=0;j<12;j++){const a=j/12*Math.PI,b=(j+1)/12*Math.PI,p=(t,x)=>[x,22+Math.sin(t)*7,6+Math.cos(t)*23];B.quad(p(a,-32),p(a,32),p(b,32),p(b,-32),K.slate);}
        K.box(0,29.3,40,.6,2,16,facadeGlass(43,0x9fb3c2));
        for(const s of [-1,1]){const x=s*40;K.box(x,22,12,12,0,34,beige);clock(K,x,28.2,30,2.6);pyramid(x,22,10,34,4,green);K.box(x,22,8,8,37,3,beige);pyramid(x,22,8,40,6,green);K.sphere(x,22,46.6,.6,.9,.6,gold);
          K.box(s*96,0,18,24,0,22,beige);pyramid(s*96,0,15,22,7,green);}
        return K.finish();
      }
      case 'bj_west':{   // 北京西站：主楼中央是巨大的「门」形框架，门顶上立着三层重檐攒尖的方亭（绿琉璃），两翼屋顶上有小亭
        const L=Math.min(lm.w*.94,480);K.box(0,0,L,80,0,30,beige);K.windows(0,0,L,80,3,24,40,4);K.box(0,0,L+2,82,30,1.2,beige);
        for(const s of [-1,1]){K.box(s*34,0,26,72,0,58,beige);K.windows(s*34,0,26,72,32,22,3,4);}
        K.box(0,0,94,72,58,10,beige);K.box(0,40.3,42,.6,0,50,dark);K.box(0,-40.3,42,.6,0,50,dark);
        K.box(0,0,40,40,68,8,ver);K.columns(0,0,40,40,68,8,6,ver);pyramid(0,0,32,76,7,green);K.box(0,0,26,26,80,6,ver);pyramid(0,0,24,86,7,green);K.box(0,0,16,16,89,5,ver);pyramid(0,0,15,94,9,green);K.sphere(0,0,104,1,1.6,1,gold);
        for(const x of [-L*.32,-L*.42,L*.32,L*.42]){K.box(x,0,9,9,31,5,ver);pyramid(x,0,8,36,5,green);}
        return K.finish();
      }
      case 'bj_south':{   // 北京南站：椭圆形站房，三层逐级收进的屋面（取意天坛），银灰金属屋面与环形玻璃带
        const rx=Math.min(lm.w*.48,240),rz=Math.min(lm.d*.46,160),roofM=M(0xcfd6dd,0x7d8794,0x2a3644),gl=facadeGlass(47,0x9fc0d6);
        K.cyl(0,0,rx,0,18,gl,rz,64);K.cyl(0,0,rx+6,18,3,roofM,rz+5,64);
        K.cyl(0,0,rx*.68,21,10,gl,rz*.66,56);K.cyl(0,0,rx*.7,31,2.5,roofM,rz*.68,56);
        K.cyl(0,0,rx*.38,33.5,6,gl,rz*.36,48);K.dome(0,0,rx*.4,rz*.38,39.5,5,roofM);
        for(let j=-6;j<=6;j++)K.rod([j*rx*.1,21.2,-rz*.92],[j*rx*.1,21.2,rz*.92],.35,roofM);
        return K.finish();
      }
      case 'bj_tvtower':{   // 中央广播电视塔：方形阶梯基座、圆形塔身，238 m 处的塔楼（旋转餐厅、观光层），白色天线
        for(let j=0;j<4;j++)K.box(0,0,60-j*10,60-j*10,j*5,5,beige);
        K.cyl(0,0,9,20,198,beige,9,24,7);K.cyl(0,0,15,212,6,beige,15,32);K.cyl(0,0,16.5,218,10,facadeGlass(53,0x9fb8c8),16.5,40);K.cyl(0,0,17,228,3,beige,17,40);
        K.cyl(0,0,15,231,8,facadeGlass(53,0x9fb8c8),15,40);K.cyl(0,0,14,239,3,beige,14,40);K.cyl(0,0,7,242,16,beige,7,20,5);
        K.cyl(0,0,3,258,90,steel,3,12,1.6);K.cyl(0,0,1.4,348,57,steel,1.4,8,.3);
        return K.finish();
      }
      case 'bj_wtc3':{   // 国贸三期：切角方塔，向上略收，竖向白色肋，顶部玻璃塔冠与塔尖（330 m）
        const g=facadeGlass(59,0xa7c0d2),oct=(w,y)=>{const c=w*.16,h=w/2;return [[-h+c,y,-h],[h-c,y,-h],[h,y,-h+c],[h,y,h-c],[h-c,y,h],[-h+c,y,h],[-h,y,h-c],[-h,y,-h+c]];};
        K.box(0,0,90,90,0,20,beige);const levels=[[20,70],[150,66],[260,61],[300,52],[318,30]];
        for(let j=1;j<levels.length;j++)B.loft(oct(levels[j-1][1],levels[j-1][0]),oct(levels[j][1],levels[j][0]),g,j===levels.length-1);
        for(const p of oct(70,20))K.rod(p,[p[0]*.87,300,p[2]*.87],.6,K.white);
        K.cyl(0,0,1.2,318,14,steel,1.2,8,.3);
        return K.finish();
      }
      case 'bj_cctv':{   // 中央电视台总部大楼：两座向内倾斜的塔楼由底部裙楼与顶部悬挑的折形体连成环，深色玻璃与斜向网格
        const g=M(0x5e6873,0x3a4652,0x1c2a38),rib=M(0x9aa4ae,0x5a6672,0);
        const rect=(x,z,w,d,y)=>K.rect(x,z,w,d,y);
        K.box(-12,38,124,52,0,40,g);K.box(42,-4,52,96,0,40,g);
        B.loft(rect(-46,38,52,52,40),rect(-31,38,52,52,162),g,false);B.loft(rect(42,-28,52,52,40),rect(42,-13,52,52,162),g,false);
        K.box(-30,-6,52,112,162,72,g);K.box(20,-13,96,52,162,72,g);
        for(let j=0;j<=8;j++){const t=j/8;K.rod([-72+t*0,40+t*120,12],[-72+t*0+15*t,40+t*120,64],.35,rib);}
        for(const [a,b] of [[[-72,40,12],[-57,162,12]],[[-20,40,64],[-5,162,64]],[[16,40,-54],[16,162,-39]],[[68,40,-2],[68,162,13]]])K.rod(a,b,.8,rib);
        for(let j=0;j<6;j++){const y=40+j*20;K.rod([-72+15*(y-40)/122,y,12],[-20+15*(y-40)/122,y+20,64],.3,rib);K.rod([16,y,-54+15*(y-40)/122],[68,y+20,-2+15*(y-40)/122],.3,rib);}
        return K.finish();
      }
      case 'bj_citic':{   // 中信大厦（中国尊）：方形平面、圆角，下部宽、约六成高度处收腰、顶部再放宽，形如古代礼器「尊」（528 m）
        const g=facadeGlass(61,0xaec5d6),sq=(w,y)=>{const h=w/2,c=w*.14,out=[];for(const [sx,sz] of [[1,1],[-1,1],[-1,-1],[1,-1]])for(let k=0;k<=3;k++){const a=(k/3)*Math.PI/2+Math.atan2(sz,sx)-Math.PI/4;out.push([sx*(h-c)+Math.cos(a)*c*.0+Math.cos(a)*c,y,sz*(h-c)+Math.sin(a)*c]);}return out;};
        const wAt=t=>78-62*t+53*t*t;let prev=sq(wAt(0),0);
        for(let j=1;j<=24;j++){const t=j/24,next=sq(wAt(t),t*522);B.loft(prev,next,g,j===24);prev=next;}
        for(const s of [[1,1],[-1,1],[-1,-1],[1,-1]])for(let j=0;j<24;j++){const t0=j/24,t1=(j+1)/24,a=wAt(t0)/2*.86,b=wAt(t1)/2*.86;K.rod([s[0]*a,t0*522,s[1]*a],[s[0]*b,t1*522,s[1]*b],.7,K.white);}
        K.box(0,0,wAt(1)*.7,wAt(1)*.7,522,6,K.white);
        return K.finish();
      }
      case 'bj_nest':{   // 国家体育场（鸟巢）：椭圆马鞍形外壳，交错的钢构件编织成网；内侧红色看台碗，顶部膜结构开口
        const rx=Math.min(lm.w*.5,165),rz=Math.min(lm.d*.5,110),Hh=a=>62+7*Math.cos(2*a);
        const P=(a,t)=>{const f=1-.08*t+.035*Math.sin(Math.PI*t);return [rx*f*Math.cos(a),t*Hh(a),rz*f*Math.sin(a)];};
        const red=M(0xb5463a,0x8a3a32,0xd23a2a),membrane=M(0xd9dde1,0x8d96a1,0);
        for(let k=0;k<28;k++)for(const s of [-1,1])for(let j=0;j<8;j++){const a0=k/28*Math.PI*2+s*.55*j/8,a1=k/28*Math.PI*2+s*.55*(j+1)/8;K.rod(P(a0,j/8),P(a1,(j+1)/8),1.25,steel);}
        let rs=17;const rnd=()=>{rs=(rs*16807)%2147483647;return rs/2147483647;};
        for(let k=0;k<70;k++){const a=rnd()*Math.PI*2,t=rnd()*.8;K.rod(P(a,t),P(a+(rnd()-.5)*.5,t+.15+rnd()*.2),.8,steel);}
        for(let k=0;k<48;k++){const a=k/48*Math.PI*2,b=(k+1)/48*Math.PI*2;K.rod(P(a,1),P(b,1),1.2,steel);K.rod(P(a,0),P(b,0),1.2,steel);}
        const inner=n=>Array.from({length:n},(_,j)=>{const a=j/n*Math.PI*2;return [rx*.66*Math.cos(a),Hh(a)-5,rz*.6*Math.sin(a)];}),top=Array.from({length:48},(_,j)=>P(j/48*Math.PI*2,1));
        const inn=inner(48);for(let j=0;j<48;j++){const k=(j+1)%48;B.quad(top[j],top[k],inn[k],inn[j],membrane);}
        B.loft(K.ring(0,0,rx*.42,rz*.36,2,48),K.ring(0,0,rx*.84,rz*.8,46,48),red,false);
        K.cyl(0,0,rx*.4,.3,.4,K.green,rz*.34,40);
        return K.finish();
      }
      case 'bj_cube':{   // 国家游泳中心（水立方）：方盒子，外墙与屋面是大小不一的蓝色「气泡」膜
        const m=B.mat(N?0x4f86c4:0x9cc9ec,N,0x2f7fe0);
        if(N)m.userData.uDark={value:0};
        m.onBeforeCompile=sh=>{
          sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vCube;varying vec3 nCube;').replace('#include <begin_vertex>','#include <begin_vertex>\nvCube=position;nCube=normal;');
          sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vCube;varying vec3 nCube;\nvec2 h2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return fract(sin(p)*43758.5453);}')
            .replace('#include <color_fragment>','#include <color_fragment>\nvec2 q=(abs(nCube.y)>0.5?vCube.xz:(abs(nCube.x)>0.5?vCube.zy:vCube.xy))/7.0;vec2 i0=floor(q);float best=9.0;for(int dx=-1;dx<=1;dx++)for(int dy=-1;dy<=1;dy++){vec2 c=i0+vec2(dx,dy),o=h2(c);best=min(best,length(q-c-o)-0.28-0.22*o.x);}float fw=fwidth(best)+1e-4,edge=1.0-smoothstep(-fw,fw,abs(best)-0.035);diffuseColor.rgb=mix(diffuseColor.rgb*(0.92+0.12*h2(i0).y),vec3(0.96,0.98,1.0),edge*0.75);');
          if(N)poweredEmission(m,sh,'totalEmissiveRadiance+=vec3(0.15,0.42,0.95)*0.55*(1.0-uDark);');
        };m.customProgramCacheKey=()=> 'cm-bj-cube-'+N;
        K.box(0,0,177,177,0,31,m);K.box(0,0,190,190,0,.4,K.paving);
        return K.finish();
      }
      case 'bj_ncpa':{   // 国家大剧院：半椭球形的钛金属壳（212 × 144 × 46 m），正中一条由前到后的玻璃带，四周一圈水池
        const shell=M(0xc9ced3,0x8d959f,0x2a3440),gl=facadeGlass(67,0x9cb8ca),water=M(0x8fb6cf,0x2c4c68,0x0d2236);
        K.box(0,0,262,196,0,.35,water);K.box(0,0,272,206,0,.25,K.paving);
        K.dome(0,0,106,72,.35,46,shell);
        const P=(u,v)=>{const x=22*u,Rr=Math.sqrt(Math.max(0,1-(x/106)*(x/106)))*1.004;return [x,.35+46*Rr*Math.sin(v),72*Rr*Math.cos(v)];};
        for(let i=0;i<4;i++)for(let j=0;j<18;j++){const u0=-1+i/2,u1=-1+(i+1)/2,v0=j/18*Math.PI,v1=(j+1)/18*Math.PI;B.quad(P(u0,v0),P(u1,v0),P(u1,v1),P(u0,v1),gl);}
        return K.finish();
      }
      case 'bj_expo':{   // 北京展览馆：俄式建筑，中央高台上的鎏金尖塔（顶端红星），两翼柱廊
        K.box(0,0,64,44,0,24,beige);K.columns(0,24,60,4,0,20,10,beige);K.cornice(0,0,64,44,24);
        for(const s of [-1,1]){K.box(s*62,0,62,30,0,17,beige);K.windows(s*62,0,62,30,3,11,10,2);K.cornice(s*62,0,62,30,17);}
        K.box(0,0,22,22,24,10,beige);K.box(0,0,18,18,34,9,beige);K.windows(0,0,18,18,35,6,3,1);cone(0,0,8,43,1.2,74,gold,8,8,1.2,Math.PI/8);
        K.rod([0,74,0],[0,80,0],.4,gold);K.sphere(0,0,82,2.4,2.4,.8,M(0xc8392f,0xd04a3e,0xb02a1a));
        return K.finish();
      }
      case 'bj_csmt':{   // 中华世纪坛：圆形台基上倾斜约 15° 的「乾坤」圆盘与指向天空的晷针
        K.cyl(0,0,56,0,2.5,marble,56,48);K.cyl(0,0,48,2.5,2.5,marble,48,48);K.cyl(0,0,38,5,6,K.stone,38,48);
        const disc=new T.CylinderGeometry(42,42,7,48);B.add(disc,M(0x9a8b74,0x6f6556,0x2a2014),0,16,0,1,1,1,.26,0,0);disc.dispose();
        K.rod([0,18,-8],[0,44,-18],.9,gold);
        return K.finish();
      }
      case 'bj_wjsoho':{   // 望京 SOHO：三座流线形塔楼（200、127、118 m），白色铝板横带与玻璃交替，顶部圆滑收拢
        const g=facadeGlass(71,0xb2c7d6);
        for(const [x,z,rx,rz,H,rot] of [[-14,-12,30,21,200,.6],[30,24,25,17,127,.2],[-30,34,23,16,118,1]]){
          const ring=(t)=>{const f=t<.82?1:Math.sqrt(Math.max(.02,1-Math.pow((t-.82)/.18,2))),out=[];for(let j=0;j<24;j++){const a=j/24*Math.PI*2,ca=Math.cos(rot+t*.3),sa=Math.sin(rot+t*.3),px=Math.cos(a)*rx*f*(1-.12*t),pz=Math.sin(a)*rz*f*(1-.12*t);out.push([x+px*ca-pz*sa,t*H,z+px*sa+pz*ca]);}return out;};
          let prev=ring(0);for(let j=1;j<=16;j++){const next=ring(j/16);B.loft(prev,next,g,j===16);prev=next;}
          for(let j=1;j<14;j++){const r=ring(j/16);for(let k=0;k<24;k++)K.rod(r[k],r[(k+1)%24],.35,K.white);}
        }
        return K.finish();
      }
      case 'bj_jg':{   // 京广中心：扇形平面的弧面塔楼（208 m），弧面朝向东南，顶部逐级收小
        const g=facadeGlass(73,0xb9cad6),fan=(r,y)=>{const out=[[-r*.5,y,-r*.5]];for(let j=0;j<=12;j++){const a=-Math.PI/2+j/12*Math.PI/2;out.push([-r*.5+Math.cos(a+Math.PI/2)*0+Math.sin(j/12*Math.PI/2)*r,y,-r*.5+Math.cos(j/12*Math.PI/2)*r]);}return out;};
        B.loft(fan(62,0),fan(62,182),g);B.loft(fan(62,182),fan(46,196),g);B.loft(fan(46,196),fan(30,208),g);
        return K.finish();
      }
    }
    return null;
  }
  // 伦敦地标（v2.6）：按真实形体与尺度建模（米；x 向东、z 向南、y 向上），配色沿用地图的淡彩。没有在这里出现的伦敦地标仍按类型生成
  function london(lm,R){
    const K=new Design(lm,R),B=K.B,N=K.N,id=lm.id;
    const M=(day,night,glow)=>B.mat(N?night:day,N,glow||0);
    const honey=M(0xd8c79c,0x9d9478,0x6a5a38),portland=M(0xe6e2d6,0xa8aaa6,0x6f6a5c),soot=M(0x8c8a84,0x62666a,0x2e2e2c),lead=M(0x77838c,0x4d5862,0x1e2830),steel=M(0xbfc8d0,0x7f8a96,0x2c3a48),blueS=M(0x6f93ad,0x4d6a82,0x1e3346),brickR=M(0xa55f4a,0x7c5548,0x4a2e22),gold=K.gold;
    const spire=(x,z,w,y,h,m)=>K.taper(x,z,w,w,.3,.3,y,h,m);
    const tiers=(prof,m,n=28)=>{for(let j=0;j+1<prof.length;j++){const a=prof[j],b=prof[j+1];K.cyl(0,0,a[1],a[0],b[0]-a[0],m,a[1],n,Math.max(.05,b[1]));}};
    switch(id){
      case 'ld_bigben':{   // 议会大厦：沿河的长条哥特式建筑；北端伊丽莎白塔（大本钟），南端维多利亚塔，中央尖塔
        K.box(0,0,60,262,0,22,honey);K.roof(0,0,64,266,22,8,lead,.2);
        for(let i=-3;i<=3;i++){K.box(-31,i*36,3,16,0,27,honey);K.box(31,i*36,3,16,0,27,honey);spire(-31,i*36,3,27,6,lead);spire(31,i*36,3,27,6,lead);}
        K.box(0,0,12,12,22,24,honey);K.taper(0,0,12,12,.5,.5,46,36,lead);
        K.box(0,124,23,23,0,86,honey);for(const a of [-1,1])for(const b of [-1,1]){K.box(a*10.5,124+b*10.5,4,4,0,94,honey);spire(a*10.5,124+b*10.5,4,94,8,lead);}
        K.box(0,-134,12,12,0,54,honey);K.box(0,-134,13.4,13.4,54,9,portland);K.box(0,-134,12,12,63,6,honey);K.taper(0,-134,12,12,.3,.3,69,27,lead);
        clock(K,0,-127.3,58.5,3.6);clock(K,0,-140.7,58.5,3.6);
        return K.finish();
      }
      case 'ld_stpauls':{   // 圣保罗大教堂：十字形平面，西立面双塔，高鼓座上的铅灰色穹顶与灯亭
        K.steps(0,0,162,92,3,1);K.box(0,0,150,38,0,28,portland);K.box(0,0,36,76,0,28,portland);K.roof(0,0,150,38,28,7,lead,.1);K.roof(0,0,36,76,28,7,lead,.1);
        for(const s of [-1,1]){K.box(-66,s*17,17,17,0,44,portland);K.cyl(-66,s*17,6.5,44,9,portland);K.dome(-66,s*17,6.5,6.5,53,8,lead);K.rod([-66,61,s*17],[-66,66,s*17],.3,gold);}
        K.cyl(0,0,24,28,6,portland);K.cyl(0,0,20.5,34,18,portland);K.columns(0,0,44,44,34,17,8,portland);K.cyl(0,0,18,52,5,portland);
        K.dome(0,0,17,17,57,17,lead);K.cyl(0,0,3.6,74,12,portland);K.dome(0,0,3.6,3.6,86,3,lead);K.rod([0,89,0],[0,98,0],.4,gold);
        return K.finish();
      }
      case 'ld_tower':{   // 伦敦塔：两重城墙环绕中央的白塔（四角塔楼）
        const wall=(w,d,h,m)=>{for(const s of [-1,1]){K.box(0,s*d/2,w,5,0,h,m);K.box(s*w/2,0,5,d,0,h,m);}for(const a of [-1,1])for(const b of [-1,1])K.cyl(a*w/2,b*d/2,5.5,0,h+3,m,5.5,12);};
        wall(190,190,8,soot);wall(150,150,13,soot);
        K.box(0,0,36,32,0,27,portland);for(const a of [-1,1])for(const b of [-1,1]){K.cyl(a*18,b*16,3.6,0,33,portland,3.6,12);K.dome(a*18,b*16,3.6,3.6,33,4,lead);K.rod([a*18,37,b*16],[a*18,40,b*16],.2,gold);}
        return K.finish();
      }
      case 'ld_towerbridge':{   // 塔桥：两座哥特式桥塔（塔身开门洞，桥面从中间穿过），高处的人行通道，两侧悬索。桥面和引桥沿真实道路生成（Renderer.ownedBridges）；按一半高度建，屏幕上比例正确
        for(const s of [-1,1]){
          for(const z of [-1,1])K.box(s*38,z*11.5,20,3.4,0,24,honey);
          K.box(s*38,0,20,20,9.5,14.5,honey);K.box(s*38,0,24,29,0,3.6,honey);
          for(const a of [-1,1])for(const b of [-1,1]){K.box(s*38+a*9,b*12,4,4,0,27,honey);spire(s*38+a*9,b*12,3,27,4.5,lead);}
          K.roof(s*38,0,22,28,24,6,lead,.6);
        }
        for(const z of [-4,4])K.box(0,z,58,3,21,1.25,blueS);
        for(const s of [-1,1])for(const z of [-11,11]){K.rod([s*30,22,z],[s*128,5.5,z],.55,blueS);for(let i=1;i<=5;i++){const t=i/6,x=s*(30+98*t),y=22-16.5*t;K.rod([x,y,z],[x,5.3,z],.18,blueS);}K.box(s*128,z,4,3,0,6,honey);}
        return K.finish();
      }
      case 'ld_shard':{   // 碎片大厦：向上收成尖的玻璃锥体，顶部裂开
        K.taper(0,0,58,50,14,12,0,240,K.glass);K.taper(0,0,14,12,5,4,240,48,K.glass);
        for(const [s,x0,z0,xt,zt,top] of [[1,29,0,7,0,310],[-1,-29,0,-6,1,298],[1,0,25,1,6,303],[-1,0,-25,-1,-6,294]]){const u=z0?10:0,v=x0?9:0;K.B.tri([x0-u,240*0+.2,z0-v],[x0+u,.2,z0+v],[xt+s*.1,top,zt+s*.1],K.glass);}
        return K.finish();
      }
      case 'ld_gherkin':{   // 圣玛丽斧街 30 号：两头收窄的“小黄瓜”，蓝灰玻璃
        const gk=[[0,24],[20,26.5],[50,28.5],[85,28],[115,25],[140,19.5],[160,12],[173,5],[180,.6]],gr=y=>{for(let j=0;j+1<gk.length;j++){const a=gk[j],b=gk[j+1];if(y<=b[0])return a[1]+(b[1]-a[1])*(y-a[0])/(b[0]-a[0]);}return .6;};tiers(gk,blueS,32);
        for(let j=0;j<6;j++)for(let k=0;k<30;k++){const y=k*6,y1=y+6,a=j/6*Math.PI*2+y/42,b=j/6*Math.PI*2+y1/42;K.rod([Math.cos(a)*(gr(y)+.25),y,Math.sin(a)*(gr(y)+.25)],[Math.cos(b)*(gr(y1)+.25),y1,Math.sin(b)*(gr(y1)+.25)],.9,K.dark);}
        return K.finish();
      }
      case 'ld_walkie':{   // 芬丘奇街 20 号：越往上越宽的“对讲机”
        K.taper(0,0,44,34,50,38,0,50,K.glass);K.taper(0,0,50,38,64,48,50,60,K.glass);K.taper(0,0,64,48,72,54,110,44,K.glass);K.B.loft(K.rect(0,0,72,54,154),[[-36,154,-27],[36,154,-27],[30,160,27],[-30,160,27]],K.glass);
        return K.finish();
      }
      case 'ld_ocs':{   // 加拿大广场一号：不锈钢方塔，金字塔形塔顶
        K.box(0,0,50,50,0,226,steel);K.octRoof(0,0,35.4,226,9,steel,4);K.rod([0,235,0],[0,240,0],.4,K.lamp);
        return K.finish();
      }
      case 'ld_eye':{   // 伦敦眼：巨大的观景轮与单侧 A 形支架
        const r=75,cy=46,n=32,p=(a,rr)=>[Math.cos(a)*rr,cy+Math.sin(a)*rr*.5,0];
        for(let j=0;j<n;j++){const a=j/n*Math.PI*2,b=(j+1)/n*Math.PI*2;K.rod(p(a,r),p(b,r),.55,steel);K.rod(p(a,r-3),p(b,r-3),.3,steel);if(j%2===0)K.rod(p(a,r-3),[0,cy,0],.12,steel);const q=p(a,r+1.5);K.box(q[0],0,4,2.6,q[1]-1.3,2.6,K.cool);}
        for(const s of [-1,1])K.rod([0,cy,0],[-30,0,s*22],.9,steel);K.cyl(0,0,1.6,cy-1,2,steel);K.box(-30,0,6,50,0,1,K.concrete);
        return K.finish();
      }
      case 'ld_bt':{   // 邮政塔：细长圆柱，上部一圈圈天线平台
        K.cyl(0,0,10,0,108,K.concrete,10,24,9);tiers([[108,9],[112,12],[118,12],[122,9],[130,11],[138,11],[142,8],[150,8],[158,6],[166,3],[177,.5]],K.glass,24);
        return K.finish();
      }
      case 'ld_o2':{   // 千禧巨蛋：白色膜结构穹顶，十二根黄色桅杆
        K.dome(0,0,160,160,6,22,K.white);const mast=M(0xe2b632,0xb99a3c,0x6f5610);
        for(let j=0;j<12;j++){const a=j/12*Math.PI*2,x=Math.cos(a),z=Math.sin(a);K.rod([x*102,16,z*102],[x*112,50,z*112],1.1,mast);K.rod([x*112,50,z*112],[x*150,10,z*150],.15,steel);K.rod([x*112,50,z*112],[x*60,26,z*60],.15,steel);}
        return K.finish();
      }
      case 'ld_battersea':{   // 巴特西发电站：巨大的砖砌厂房与四根白色烟囱
        K.box(0,0,160,72,0,40,brickR);K.box(0,0,130,50,40,10,brickR);
        for(const a of [-1,1])for(const b of [-1,1]){K.box(a*62,b*26,14,14,40,8,brickR);K.cyl(a*62,b*26,5.6,48,55,portland,5.6,18,4.6);}
        return K.finish();
      }
      case 'ld_tate':{   // 河岸发电站（泰特现代美术馆）：长条砖砌厂房，正中一根方形高烟囱
        K.box(0,0,198,46,0,30,brickR);K.box(0,0,198,20,30,4,K.glass);K.box(0,0,17,12,30,69,brickR);
        return K.finish();
      }
      case 'ld_stpancras':{   // 圣潘克拉斯车站：红砖哥特式酒店、钟楼与后面的单跨铁路大棚
        K.box(0,-92,226,26,0,24,brickR);K.roof(0,-92,230,30,24,10,lead,.3);
        K.box(-84,-92,14,14,0,62,brickR);K.taper(-84,-92,14,14,.5,.5,62,20,lead);clock(K,-84,-84.8,54,3);
        for(const x of [-30,40,105]){K.box(x,-92,12,12,0,38,brickR);K.taper(x,-92,12,12,.5,.5,38,12,lead);}
        const shed=(z0,z1)=>{const arc=(z)=>Array.from({length:13},(_,j)=>{const a=Math.PI*j/12;return [Math.cos(a)*72,Math.sin(a)*30,z];});B.loft(arc(z0),arc(z1),K.cool);};
        shed(-78,100);
        {const o=K.finish();o.group.rotation.y=-166*Math.PI/180;return o;}   // 酒店在南端，站棚向北，与铁轨同向
      }
    }
    return null;
  }
  function createLandmark(lm,R){
    if(!lm)return null;
    const packed=CM.PackedLandmarks?.create(lm,R);
    if(packed)return packed;
    if(lm.kind==='airport')return airport(lm,R);
    if(lm.kind==='terminal')return terminal(lm,R);
    if(lm.kind==='station2')return station2(lm,R);
    // 专属地标在 models3d-landmarks.js，按当前地图分城（任务设施的示意模型不走这里）
    const source=CM.DATA?.landmarkModels||CM.mapId;
    const cityModel=!lm.fac&&CM.Models3D.cities&&CM.Models3D.cities[source];
    if(cityModel){const m=cityModel(lm,R);if(m)return m;}
    // 合并进本图的旧地图（v3.9 原佛山图并入广州—佛山）：它的专属地标模型同样可用
    if(!lm.fac&&CM.Models3D.cities&&CM.MAP_ALIAS)for(const a in CM.MAP_ALIAS)if(CM.MAP_ALIAS[a]===source&&CM.Models3D.cities[a]){const m=CM.Models3D.cities[a](lm,R);if(m)return m;}
    switch(lm.kind){case 'hospital':return hospital(lm,R);case 'mall':return lm.fac?mall(lm,R):cultural(lm,R);case 'cluster':return cluster(lm,R);case 'garden':return garden(lm,R);}
    if(lm.id==='gzt')return tower(lm,R);
    if(lm.id==='ctf')return finance(lm,R);
    if(lm.id==='gzlib')return library(lm,R);
    if(lm.id==='ifc')return westTower(lm,R);
    if(lm.id==='gdmus')return museum(lm,R);
    if(lm.id==='opera')return opera(lm,R);
    if(lm.id==='tp_arena')return arena(lm,R);
    if(/^hk_(boc|cp|ifc|icc)$/.test(lm.id))return hongkongTower(lm,R);
    if(/^bj_/.test(lm.id)){const m=beijing(lm,R);if(m)return m;}
    if(/^ld_/.test(lm.id)){const m=london(lm,R);if(m)return m;}
    switch(lm.kind){
      case 'themepark':return themepark(lm,R);
      case 'hall':return civicHall(lm,R);
      case 'tower':case 'traditional':case 'temple':case 'pagoda':case 'minaret':return heritage(lm,R);
      case 'campus':return campus(lm,R);
      case 'memorial':case 'colonial':return civicBlock(lm,R);
      case 'skyscraper':return skyscraper(lm,R);
      case 'lattice':case 'tvtower':return observation(lm,R);
      case 'stadium':return arena(lm,R);
      case 'rail':return station(lm,R);
      case 'church':return church(lm,R);
      case 'palace':case 'dome':case 'arch':case 'bund':return classical(lm,R);
      default:return cultural(lm,R);
    }
  }
  CM.Models3D={
    siteVersion,createSite:createLandmark,parts:{Design,facade,clock,archPortal,airliner,Batch,libraryStone,groundGlow,towerLights,designShade},cities:{},
    create(R,it){if(it.it&&it.it.lm&&(it.it.lm.fac||it.it.lm.kind==='airport'||it.it.lm.kind==='terminal'||it.it.lm.kind==='station2'))return createLandmark(it.it.lm,R);return it.k==null?null:createLandmark(CM.DATA.landmarks[it.k],R);}
  };
})(window.CM);
