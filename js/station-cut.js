'use strict';
// 地面为 z=0。用地下结构的实际轮廓开挖，地表、剖壁、站体、周边建筑共享深度。
(function(CM){
  const gap=10;
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function hull(points){
    points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const half=list=>{
      const h=[];
      for(const p of list){
        while(h.length>1&&cross(h[h.length-2],h[h.length-1],p)<=.0001)h.pop();
        h.push(p);
      }
      return h.slice(0,-1);
    };
    return half(points).concat(half(points.reverse()));
  }
  // 逐边裁去落入另一站体内的区段。仅拼接外露边，十字换乘站的四角还能保留街道。
  function outline(parts){
    const segments=[];
    for(const [i,p] of parts.entries()){
      const others=parts.filter(o=>p!==o&&p.r>o.l&&p.l<o.r&&p.t<o.b&&p.b>o.t);
      for(const [a,b] of p.edges){
        let visible=[[0,1]];
        const dx=b[0]-a[0],dy=b[1]-a[1];
        for(const q of others){
          let lo=0,hi=1;
          for(const [u,v] of q.edges){
            const h=cross(u,v,a),d=cross(u,v,b)-h;
            if(Math.abs(d)<1e-7){
              // 共线且同向时只保留先到的一条，反向时内墙两面都去掉。
              if(h< -1e-7||Math.abs(h)<1e-7&&i<q.id&&dx*(v[0]-u[0])+dy*(v[1]-u[1])>0){hi=0;break;}
            }else if(d>0)lo=Math.max(lo,-h/d);
            else hi=Math.min(hi,-h/d);
            if(lo>=hi)break;
          }
          if(hi<=lo)continue;
          const next=[];
          for(const [l,r] of visible){
            if(lo>l)next.push([l,Math.min(lo,r)]);
            if(hi<r)next.push([Math.max(hi,l),r]);
          }
          visible=next;
          if(!visible.length)break;
        }
        const at=t=>[a[0]+t*dx,a[1]+t*dy];
        for(const [l,r] of visible)if(r-l>1e-8)segments.push([at(l),at(r)]);
      }
    }
    const rings=[];
    while(segments.length){
      const [start,end]=segments.pop(),ring=[start];
      let q=end;
      const near=p=>Math.abs(q[0]-p[0])+Math.abs(q[1]-p[1])<.0001;
      while(!near(start)){
        ring.push(q);
        const next=segments.findIndex(s=>near(s[0]));
        if(next<0)return [hull(parts.flatMap(o=>o.loop))]; // 极小的浮点缝隙
        q=segments.splice(next,1)[0][1];
      }
      if(ring.length>=3)rings.push(ring);
    }
    return rings;
  }
  // 站口位于地表。其连廊穿入土层，不能把地面开口一直延伸到所有站口。
  function cut(state){
    if(!state.city||state.level===0)return null;
    const p=state.layout,parts=[],D=CM.StationDesign;
    let bottom=0;
    const footprint=(q,f,length,width,offset=0,ends=[])=>{
      if(f>=0||state.level!=null&&f!==state.level)return;
      bottom=Math.min(bottom,f*gap-4.8);
      const a=q.angle||0,c=Math.cos(a),s=Math.sin(a),m=3-f*gap*1.04,points=[];
      for(const d of [-1,1])for(const e of [-1,1]){
        const u=d*length+offset,v=e*width;
        ends.push([q.x+u*c-v*s,q.y+u*s+v*c]);
      }
      for(const [x,y] of ends){
        for(let j=0;j<12;j++){
          const t=j*Math.PI/6;
          points.push([x+m*Math.cos(t),y+m*Math.sin(t)]);
        }
      }
      const loop=hull(points),xs=loop.map(a=>a[0]),ys=loop.map(a=>a[1]);
      parts.push({id:parts.length,loop,edges:loop.map((a,i)=>[a,loop[(i+1)%loop.length]]),
        l:Math.min(...xs),r:Math.max(...xs),t:Math.min(...ys),b:Math.max(...ys)});
    };
    for(const q of p.platforms){
      const ly=state.shape(q),extra=D.trackLength(q),both=q.track==='passing';
      const ends=[];
      for(const path of state.paths)if(path.lid===q.lid){
        const v=path.nodes[Math.min(7,path.nodes.length-1)];
        for(const sd of [-1,1])ends.push([v.x+sd*v.nx*(v.off+3),v.y+sd*v.ny*(v.off+3)]);
      }
      footprint(q,q.floor,ly.half+(both?extra:extra*.5)+3,ly.out+2.6,both?0:extra*.5*(q.end===-1?-1:1),ends);
    }
    footprint({x:0,y:0,angle:p.platforms[0].angle},p.hall,{S:22,M:32,L:44,XL:56}[p.size]||32,13);
    function clearance(x,y){
      let best=Infinity;
      for(const o of parts){
        let d=-Infinity;
        for(const [a,b] of o.edges){
          const dx=b[0]-a[0],dy=b[1]-a[1];
          d=Math.max(d,((x-a[0])*dy-(y-a[1])*dx)/Math.hypot(dx,dy));
          if(d>=best)break;
        }
        best=Math.min(best,d);
      }
      return best;
    }
    for(const q of [...p.facilities,...(p.decor||[])]){
      if(q.floor<0&&clearance(q.x,q.y)>q.floor*gap*.9-4)footprint(q,q.floor,5,5);
    }
    if(!parts.length)return null;
    const rings=outline(parts),depth=-bottom;
    const edges=rings.flatMap(rim=>rim.map((a,i)=>{
      const b=rim[(i+1)%rim.length],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
      return {a,b,len,x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,c:dx/len,s:dy/len};
    }));
    const inside=(x,y,r=0)=>clearance(x,y)<=r;
    return {edges,rings,inside,clearance,depth,bottom};
  }
  function surface(T,scene,pit){
    // 深度面外部显示底图。开口以内使用具有实际厚度的岩土壁和垫层，近侧地面遮挡地下通道。
    const frame=new T.Shape();
    frame.moveTo(-1900,-1900);frame.lineTo(1900,-1900);frame.lineTo(1900,1900);frame.lineTo(-1900,1900);frame.closePath();
    const add=(geo,mat,y)=>{
      const mesh=new T.Mesh(geo,mat);mesh.rotation.x=-Math.PI/2;mesh.position.y=y;
      mesh.renderOrder=-10;mesh.receiveShadow=true;
      scene.add(mesh);return mesh;
    };
    const parts=[];
    if(pit){
      const dark=document.documentElement.dataset.theme==='dark';
      for(const ring of pit.rings){
        const face=new T.Shape();
        for(const [i,[x,y]] of ring.entries())i?face.lineTo(x,-y):face.moveTo(x,-y);
        face.closePath();
        const area=ring.reduce((a,p,i)=>a+cross([0,0],p,ring[(i+1)%ring.length]),0);
        if(area<0){
          parts.push(add(new T.ShapeGeometry(face),new T.MeshBasicMaterial({side:T.DoubleSide,colorWrite:false}),-.04));
          continue;
        }
        frame.holes.push(face);
        const floor=new T.MeshLambertMaterial({color:0xffffff,side:T.DoubleSide});
        const v=dark?.29:.49;floor.color.setRGB(v*.86,v*.93,v);
        parts.push(add(new T.ShapeGeometry(face),floor,pit.bottom));
      }
    }
    const mask=add(new T.ShapeGeometry(frame),new T.MeshBasicMaterial({side:T.DoubleSide,colorWrite:false}),-.04);
    mask.renderOrder=-20;
    parts.push(mask);
    return {mask,dispose(){for(const m of parts){scene.remove(m);m.geometry.dispose();m.material.dispose();}}};
  }
  function walls(scene,pit,layout){
    const {bottom,edges}=pit;
    for(const q of edges){
      const band=(z,h,r,c)=>scene.box(q,0,0,z,q.len/2+.09,r,h,c,null,0);
      band(bottom,-bottom,.28,'#997e6b');
      band(-1.1,1.16,.49,'#566978');
      band(-2.6,1.5,.34,'#c6ac8b');
      band(-4.4,1.8,.31,'#b89a7a');
      band(-6,.64,.35,'#816c5e');
      band(-9.8,3.8,.32,'#ab8d73');
      band(bottom,-bottom-10,.31,'#776d69');
      for(let i=-10;i>bottom;i-=5)band(i,.34,.4,'#bdab93');
      band(bottom,1,.68,'#47566a');
      // 支护桩、地表压顶与反光条。
      for(let j=-q.len/2;j<q.len/2-.5;j+=9){
        scene.box(q,j,0,bottom,.24,.72,-bottom-.2,'#78818a',null,0);
        scene.box(q,j,0,.06,1,.49,.08,'#e3b567',null,0);
      }
    }
    for(const e of layout.exits){
      if(!pit.inside(e.x,e.y,4))continue;
      // 位于开口上的地面站口保留到最近地表边缘的一段路面，托住出入口亭。
      let nearest=null,distance=Infinity;
      for(const k of edges){
        const u=Math.min(k.len,Math.max(0,(e.x-k.a[0])*k.c+(e.y-k.a[1])*k.s));
        const dx=k.a[0]+u*k.c-e.x,dy=k.a[1]+u*k.s-e.y,d=Math.hypot(dx,dy);
        if(d<distance){distance=d;nearest={dx,dy};}
      }
      if(distance>.01){
        const q={x:e.x,y:e.y,c:nearest.dx/distance,s:nearest.dy/distance};
        scene.box(q,distance/2,0,-.86,distance/2+4.2,5.5,.78,'#adbcc6',null,0);
      }
    }
  }
  // 无 WebGL 时仍显示同一地下剖口，并裁去地面下方伸入土层的几何。
  function canvas(ctx,pit,project){
    const path=(z,color)=>{
      ctx.beginPath();
      for(const ring of pit.rings){
        ring.forEach(([x,y],i)=>i?ctx.lineTo(...project(x,y,z)):ctx.moveTo(...project(x,y,z)));
        ctx.closePath();
      }
      if(color){ctx.fillStyle=color;ctx.fill();}
    };
    path(0,'#6d6866');ctx.save();ctx.clip();path(pit.bottom,'#5c6670');
    for(const [j,b] of [[0,-1.2],[-1.2,-4.5],[-4.5,-9.8],[-9.8,pit.bottom]]){
      for(const {a:u,b:v} of pit.edges){
        const p=project(...u,j),q=project(...v,j);
        if(q[0]<=p[0])continue;
        ctx.beginPath();ctx.moveTo(...p);ctx.lineTo(...q);ctx.lineTo(...project(...v,b));ctx.lineTo(...project(...u,b));ctx.closePath();
        ctx.fillStyle=j===0?'#495865':j>-4?'#b99c7e':j>-9?'#947968':'#766866';ctx.fill();
      }
    }
    ctx.restore();path(0);ctx.strokeStyle='#536572';ctx.lineWidth=1;ctx.stroke();
  }
  CM.StationCut={gap,cut,surface,walls,canvas};
})(window.CM);
