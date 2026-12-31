'use strict';
// 模型与平面共用米制图纸。Three 坐标为 (东, 高, 南)，不改变大地图的颜色、相机或显卡上下文。
(function(CM){
  const sessions=new WeakMap();
  class Scene {
    constructor(T,ctx){
      this.T=T;
      const canvas=document.createElement('canvas');
      const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true,powerPreference:'low-power'});
      if(!gl)throw Error('WebGL2 unavailable');
      const r=this.renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true});
      r.outputColorSpace=T.LinearSRGBColorSpace;
      r.setClearColor(0,0);r.autoClear=false;
      this.camera=new T.OrthographicCamera(-1,1,1,-1,1,10000);
      this.scene=new T.Scene();
      this.town=new T.Scene();
      this.sun=new T.DirectionalLight(0xfff2dc,1.22);
      this.sun.position.set(-196,352,-172);
      this.scene.add(new T.HemisphereLight(0xf7fbff,0xb5cde2,2.18),this.sun);
      this.town.add(new T.HemisphereLight(0xffffff,0xd4ddea,1.88),this.sun.clone());
      const size=ctx.canvas.width<960?1024:2048;
      r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;r.shadowMap.autoUpdate=false;
      this.sun.castShadow=true;
      const shadow=this.sun.shadow;
      shadow.mapSize.set(size,size);shadow.normalBias=.08;shadow.bias=-.00032;
      Object.assign(shadow.camera,{near:1,far:960,left:-158,right:158,bottom:-158,top:158});
      shadow.camera.updateProjectionMatrix();
      this.matrix=new T.Matrix4();this.color=new T.Color();
      this.ray=new T.Raycaster();
      this.batch=new Map();
      const body=new T.BoxGeometry(1,1,1);
      // 车顶弧面、车身倒角与圆形立柱用独立的截面，避免靠贴片模拟轮廓。
      const shape=new T.Shape();
      shape.moveTo(-.5,-.44);shape.lineTo(-.5,.32);
      shape.quadraticCurveTo(-.5,.50,-.28,.50);shape.lineTo(.28,.50);
      shape.quadraticCurveTo(.5,.50,.5,.32);shape.lineTo(.5,-.44);
      shape.lineTo(.43,-.5);shape.lineTo(-.43,-.5);shape.closePath();
      const car=new T.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false,curveSegments:5});
      car.translate(0,0,-.5);car.rotateY(Math.PI/2);
      this.geom={block:body,car,round:new T.CylinderGeometry(.5,.5,1,12)};
      this.lost=()=>{this.failed=true;ctx.canvas.dispatchEvent(new Event('stationlost'));};
      canvas.addEventListener('webglcontextlost',this.lost);
    }
    begin(state){
      const {layout,revision,level,selected,editing,city}=state;
      // 只有跨过缩放阈值才重新生成座椅、枕木、门窗等细节。
      const threshold=state.w<560||state.h<320||layout.platforms.length>4?4:2.15;
      this.low=state.scale<threshold*(this.low?1.1:.9);
      const reveal=state.separation>0;
      const spacing=state.spacing||CM.StationCut.gap;
      const side=reveal?Math.round(state.yaw*10):0;
      const key=[revision,state.hub?.key,level,selected?.kind,selected?.i,document.documentElement.dataset.theme,!!city,
        state.link?.a,state.link?.b,state.link?.index,state.flow,this.low,spacing,side].join('|');
      this.building=editing||this.lastEdit||this.key!==key||layout!==this.layout||city!==this.city;
      this.lastEdit=editing;
      if(!this.building)return this;
      this.layout=layout;this.key=key;this.selected=selected;this.city=city;
      for(const b of this.batch.values()){b.mesh.count=0;b.ids.length=0;b.cars.length=0;}
      this.car=null;
      const section=[revision,state.baseline,level,!!city,spacing,side,document.documentElement.dataset.theme].join('|');
      const rebuild=section!==this.section||this.groundDrag||editing;
      this.section=section;this.groundDrag=editing;
      if(rebuild){
        this.ground?.dispose();this.ground=null;
        this.pit=CM.StationCut.cut(state);
        if(city)this.ground=CM.StationCut.surface(this.T,this.scene,this.pit);
      }
      if(city){
        if(this.pit)CM.StationCut.walls(this,this.pit,layout);
        // 保留原建筑足迹。按到剖口、地面设施和高架的净距限制高度，
        // 旋转时不需要重建街区，也不让相邻高楼遮住可以直接拖动的部件。
        const D=CM.StationDesign;
        const spans=layout.platforms.filter(q=>q.floor>=0&&D.coHost(layout,q)===q).map(q=>({
          q,ly:state.shape(q),extra:D.reserveLength(q),c:Math.cos(q.angle),s:Math.sin(q.angle)
        }));
        this.background=true;
        for(const v of city.buildings){
          const radius=Math.hypot(v.rx,v.ry);
          let clearance=this.pit?this.pit.clearance(v.x,v.y)-radius:Infinity;
          for(const e of layout.exits)clearance=Math.min(clearance,Math.hypot(v.x-e.x,v.y-e.y)-radius-7);
          for(const {q,ly,c,s,extra} of spans){
            const dx=v.x-q.x,dy=v.y-q.y;
            const along=Math.max(0,Math.abs(dx*c+dy*s)-ly.half-extra-9);
            const across=Math.max(0,Math.abs(dy*c-dx*s)-ly.out-4);
            clearance=Math.min(clearance,Math.hypot(along,across)-radius);
          }
          const height=Math.min(v.height,clearance*.37);
          if(height<1.5)continue;
          this.box(v,0,0,0,v.rx,v.ry,height,v.tint,null,0);
          if(height>10)this.box(v,0,0,height,v.rx+.24,v.ry+.24,.75,city.roof,null,0);
        }
        this.background=false;
      }
      return this;
    }
    add(type,col,obj,alpha,important){
      const T=this.T;
      const opacity=alpha>=.95?1:alpha<.2?.105:alpha<.4?.29:alpha<.73?.5:.79;
      const key=type+opacity+(this.background?'bg':this.car?'train':'');
      let b=this.batch.get(key);
      if(!b||b.mesh.count>=b.mesh.instanceMatrix.count){
        const parent=this.background?this.town:this.scene;
        const material=b?.mesh.material||new T.MeshLambertMaterial({transparent:opacity<1,opacity,depthWrite:opacity===1});
        const mesh=new T.InstancedMesh(this.geom[type],material,b?2*b.mesh.count:type==='block'?256:64);
        mesh.frustumCulled=false;mesh.count=0;
        mesh.castShadow=!this.background&&!this.car&&opacity===1;
        mesh.receiveShadow=!this.background;
        const ids=b?.ids||[];
        if(b){
          const old=b.mesh;
          mesh.count=old.count;mesh.instanceMatrix.array.set(old.instanceMatrix.array);
          mesh.setColorAt(0,this.color);mesh.instanceColor.array.set(old.instanceColor.array);
          parent.remove(old);old.dispose();
        }
        parent.add(mesh);
        this.batch.set(key,b={mesh,ids,background:this.background,cars:b?.cars||[]});
      }
      const n=b.mesh.count++,value=parseInt(col.slice(1),16);
      this.color.setRGB((value>>16&255)/255,(value>>8&255)/255,(value&255)/255);
      if(important&&obj&&this.selected?.kind===obj.kind&&this.selected.i===obj.i){
        this.color.g+=.09;this.color.b+=.08;
      }
      b.mesh.setMatrixAt(n,this.matrix);b.mesh.setColorAt(n,this.color);
      b.ids.push(obj);
      if(this.car){
        const prev=b.cars[b.cars.length-1];
        if(!prev||prev.motion!==this.car)b.cars.push({motion:this.car,from:n*16});
      }
    }
    box(q,a,b,z,hl,hw,d,col,obj,order,alpha=1,important=false,type='block'){
      if(!(hl>0&&hw>0&&d>0))return;
      this.matrix.set(2*hl*q.c,0,-2*hw*q.s,q.x+a*q.c-b*q.s,
        0,d,0,z+d/2,2*hl*q.s,0,2*hw*q.c,q.y+a*q.s+b*q.c,0,0,0,1);
      this.add(type,col,obj,alpha,important);
    }
    beam(a,b,w,col,obj,order,alpha=1,important=true){
      const x=b[0]-a[0],y=b[1]-a[1],h=b[2]-a[2],r=Math.hypot(x,y),L=Math.hypot(r,h);
      if(L<.01)return;
      const c=r?x/r:1,s=r?y/r:0,d=r?Math.min(.58,w*.56):w;
      this.matrix.set(x,-c*h*d/L,-s*w,a[0]+x/2, h,r*d/L,0,a[2]+h/2-r*d/(2*L),
        y,-s*h*d/L,c*w,a[1]+y/2, 0,0,0,1);
      this.add('block',col,obj,alpha,important);
    }
    // 列车独立批次。每节车只算一次曲线切向，匀速接近、制动、停稳、发车时不重建车站或阴影。
    moveCars(b,time){
      const m=b.mesh.instanceMatrix,src=m.array;
      if(this.building)b.rest=src.slice(0,b.mesh.count*16);
      const base=b.rest;
      let changed=false;
      for(let j=0;j<b.cars.length;j++){
        const item=b.cars[j],pose=item.motion(time);
        if(item.pose===pose)continue;
        const end=b.cars[j+1]?.from??base.length;
        if(!item.pose&&pose)src.set(base.subarray(item.from,end),item.from);
        item.pose=pose;changed=true;
        if(!pose){src.fill(0,item.from,end);continue;}
        const {c,s,x,y,z}=pose;
        for(let k=item.from;k<end;k+=16){
          for(let u=k;u<k+16;u+=4){
            src[u]=c*base[u]-s*base[u+2];
            src[u+2]=s*base[u]+c*base[u+2];
          }
          src[k+12]+=x;src[k+13]=base[k+13]+z;src[k+14]+=y;
        }
      }
      if(changed){m.needsUpdate=true;b.mesh.boundingSphere=null;}
    }
    render(ctx,state){
      const {x,y,w,h,scale:s,yaw,pitch}=state;
      const r=this.renderer,cam=this.camera,gl=r.getContext();
      if(this.failed||gl.isContextLost())throw Error('station context lost');
      // 限制临时颜色、深度、抗锯齿缓冲总面积，超宽屏不按窗口分配。
      const k=Math.min(ctx.canvas.width/w,Math.sqrt(2300000/(w*h)),4096/w,4096/h);
      const W=Math.round(w*k),H=Math.round(h*k);
      if(W!==r.domElement.width||H!==r.domElement.height)r.setSize(W,H,false);
      Object.assign(cam,{left:-x/s,right:(w-x)/s,top:y/s,bottom:(y-h)/s});
      cam.position.set(Math.sin(yaw)*Math.cos(pitch)*4500,Math.sin(pitch)*4500,Math.cos(yaw)*Math.cos(pitch)*4500);
      cam.lookAt(0,0,0);cam.updateProjectionMatrix();cam.updateMatrixWorld();
      this.w=w;this.h=h;
      if(this.building)for(const {mesh} of this.batch.values()){
        mesh.visible=!!mesh.count;mesh.boundingSphere=null;
        if(mesh.visible){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true;}
      }
      this.start??=state.t;
      const time=CM.Settings?.reducedMotion?.()?null:state.t-this.start;
      for(const b of this.batch.values())if(b.cars.length)this.moveCars(b,time);
      r.clear();
      // 保留地表与楼群深度。埋在土层中的连廊和区间只在开挖范围内可见。
      if(state.city&&state.city.buildings.length)r.render(this.town,cam);
      if(this.building)r.shadowMap.needsUpdate=true;
      r.render(this.scene,cam);
      ctx.drawImage(r.domElement,0,0,w,h);
    }
    pick(x,y){
      if(!this.w||this.failed)return null;
      this.ray.setFromCamera({x:2*x/this.w-1,y:1-2*y/this.h},this.camera);
      const soil=this.ground?this.ray.intersectObject(this.ground.mask,false)[0]:null;
      let closest=soil?.distance??Infinity,item=null;
      for(const {mesh,ids} of this.batch.values()){
        if(!mesh.visible||mesh.material.opacity<.2)continue;
        for(const h of this.ray.intersectObject(mesh,false)){
          const obj=ids[h.instanceId];
          if(h.distance<closest){closest=h.distance;item=obj;break;}
        }
      }
      return item;
    }
    dispose(){
      this.renderer.domElement.removeEventListener('webglcontextlost',this.lost);
      this.ground?.dispose();
      for(const {mesh} of this.batch.values()){mesh.material.dispose();mesh.dispose();}
      for(const g of Object.values(this.geom))g.dispose();
      this.sun.shadow.dispose();
      this.renderer.dispose();this.renderer.forceContextLoss();
    }
  }
  function release(ctx){
    const instance=sessions.get(ctx);
    sessions.delete(ctx);instance?.dispose();
  }
  function fallback(ctx,e){
    console.warn('Station model using canvas renderer',e);
    release(ctx);sessions.set(ctx,null);
  }
  CM.StationScene={
    begin(ctx,state){
      if(!window.THREE)return null;
      try{
        if(!sessions.has(ctx))sessions.set(ctx,new Scene(window.THREE,ctx));
        return sessions.get(ctx)?.begin(state);
      }catch(e){fallback(ctx,e);}
    },
    pick:(ctx,x,y)=>sessions.get(ctx)?.pick(x,y),
    release,fallback
  };
})(window.CM);
