'use strict';
// 网页版仅使用共享的三维几何工具。
window.CM.NativeMap = {};
// 原生图幅共享的静态几何。输入为 [东、南、标高]，交给 Three.js 时统一换轴。
(function (api) {
  const up=(p,h)=>[p[0],p[1],p[2]+h];
  const step=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
  function rect(x,y,w,d,angle=0,z=0) {
    const c=Math.cos(angle),s=Math.sin(angle),a=c*w,b=s*d,h=s*w,k=c*d;
    return [[x+(-a+b)/2,y+(-h-k)/2,z],[x+(a+b)/2,y+(h-k)/2,z],
      [x+(a-b)/2,y+(h+k)/2,z],[x+(-a-b)/2,y+(-h+k)/2,z]];
  }
  function ring(x,y,r,n=16,z=0,phase=0,ry=r) {
    const out=[];
    for (let i=0;i<n;i++) {
      const a=phase+i*2*Math.PI/n;
      out.push([x+r*Math.cos(a),y+ry*Math.sin(a),z]);
    }
    return out;
  }

  // 同一批三角形在构造期间分段写入定长数组，提交给显卡时只拷贝有效范围。
  // 只回收明确提交完的临时页，三种格式合计最多约 2.1 MiB，不持有地图或 Three.js 资源。
  const capacity=3072,pools=[[],[],[]];
  function vertexStream(T,facades=false,paving=false) {
    const pool=pools[facades?1:paving?2:0],pages=[];
    let block,count=0,i=capacity;
    function page() {
      return pool.pop()||{
        position:new Float32Array(capacity*3),color:new Uint8Array(capacity*3),
        uv:facades?new Float32Array(capacity*2):null,skin:facades?new Float32Array(capacity):null,
        paving:paving?new Uint8Array(capacity):null
      };
    }
    function write(x,z,y,tint,kind=0,u=0,v=0) {
      if (i===capacity) {block=page();pages.push(block);i=0;}
      const j=i*3,xyz=block.position,rgb=block.color;
      xyz[j]=x;xyz[j+1]=z;xyz[j+2]=y;
      rgb[j]=tint[0];rgb[j+1]=tint[1];rgb[j+2]=tint[2];
      if (facades) {
        block.uv[i*2]=u;block.uv[i*2+1]=v;block.skin[i]=kind;
      } else if (paving) block.paving[i]=kind;
      i++;count++;
    }
    function geometry(recycle=false) {
      const g=new T.BufferGeometry();
      function attr(name,size,Type,normalized=false) {
        const data=new Type(count*size);
        let pos=0;
        for (const part of pages) {
          const src=part[name];
          data.set(src.length<=data.length-pos?src:src.subarray(0,data.length-pos),pos);
          pos+=src.length;
        }
        g.setAttribute(name,new T.BufferAttribute(data,size,normalized));
      }
      attr('position',3,Float32Array);attr('color',3,Uint8Array,true);
      if (facades) {attr('uv',2,Float32Array);attr('skin',1,Float32Array);}
      else if (paving) attr('paving',1,Uint8Array);
      if (recycle) {
        for (const part of pages) if (pool.length<12) pool.push(part);
        pages.length=0;block=null;i=capacity;count=0;
      }
      g.computeVertexNormals();g.computeBoundingSphere();
      return g;
    }
    return {write,geometry,get triangles(){return count/3;}};
  }

  // 建筑立面用米制 UV 和样式编号。其它图层只保留位置、法线和压缩色值。
  function batch(T,x=0,y=0,facades=false,paving=false) {
    const stream=vertexStream(T,facades,paving),palette=new Map();
    function vertex(p,color,u,v,style) {
      let c=palette.get(color);
      if (!c) {
        c=new T.Color(color).toArray().map(v=>Math.round(v*255));
        palette.set(color,c);
      }
      stream.write(p[0]-x,p[2],p[1]-y,c,style,u,v);
    }
    function tri(a,b,c,tint,style=0) {
      // 三角幕墙沿重心坐标画分格，接缝与每块石材的实际边缘一致。
      vertex(a,tint,0,0,style);vertex(b,tint,1,0,style);vertex(c,tint,0,1,style);
    }
    function quad(a,b,c,d,tint,style=0,u=0,v=0) {
      if (style && facades) {
        const w=Math.hypot(b[0]-a[0],b[1]-a[1]);
        const h=style>=6?Math.hypot(c[0]-b[0],c[1]-b[1],c[2]-b[2]):c[2]-b[2];
        vertex(a,tint,u,v,style);vertex(b,tint,u+w,v,style);vertex(c,tint,u+w,v+h,style);
        vertex(a,tint,u,v,style);vertex(c,tint,u+w,v+h,style);vertex(d,tint,u,v+h,style);
      } else { tri(a,b,c,tint);tri(a,c,d,tint); }
    }
    function fill(poly,tint,holes=[]) {
      if (poly.length<3) return;
      if (poly.length===4 && !holes.length) {
        const signs=poly.map((p,i)=>{
          const q=poly[(i+1)%4],r=poly[(i+2)%4];
          return Math.sign((q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]));
        });
        if (signs.every(a=>a===signs[0])) { quad(...poly,tint);return; }
      }
      const points=poly.concat(...holes);
      const path=ps=>ps.map(p=>new T.Vector2(p[0],p[1]));
      for (const [i,j,k] of T.ShapeUtils.triangulateShape(path(poly),holes.map(path))) tri(points[i],points[j],points[k],tint);
    }
    function walls(bottom,top,tint,style=0) {
      let u=0;
      for (let i=0;i<bottom.length;i++) {
        const j=(i+1)%bottom.length;
        quad(bottom[i],bottom[j],top[j],top[i],tint,style,u,bottom[i][2]);
        if (style) u+=Math.hypot(bottom[j][0]-bottom[i][0],bottom[j][1]-bottom[i][1]);
      }
    }
    function loft(bottom,top,tint,roof=tint,style=0) {
      walls(bottom,top,tint,style);
      if (roof!=null) fill(top,roof);
    }
    function prism(base,h,tint,roof=tint,style=0) {
      loft(base,base.map(p=>up(p,h)),tint,roof,style);
    }
    function box(px,py,pz,w,d,h,tint,angle=0,roof=tint,style=0) {
      prism(rect(px,py,w,d,angle,pz),h,tint,roof,style);
    }
    function beam(a,b,r,tint,sides=5,rEnd=r) {
      const v=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
      const u=new T.Vector3(Math.abs(v.z)>0.9?1:0,0,Math.abs(v.z)>0.9?0:1).cross(v).normalize();
      const w=v.clone().cross(u);
      const bottom=[],top=[];
      for (let i=0;i<sides;i++) {
        const t=i*2*Math.PI/sides;
        const d=u.clone().multiplyScalar(Math.cos(t)).addScaledVector(w,Math.sin(t));
        bottom.push([a[0]+d.x*r,a[1]+d.y*r,a[2]+d.z*r]);
        top.push([b[0]+d.x*rEnd,b[1]+d.y*rEnd,b[2]+d.z*rEnd]);
      }
      walls(bottom,top,tint);
      for (let i=1;i+1<sides;i++) {
        tri(bottom[0],bottom[i],bottom[i+1],tint);tri(top[0],top[i+1],top[i],tint);
      }
    }
    const geometry=stream.geometry;
    function mesh(mat,recycle=false) {
      const m=new T.Mesh(geometry(recycle),mat);
      m.position.set(x,0,y);
      m.receiveShadow=true;
      return m;
    }
    return {tri,quad,fill,walls,loft,prism,box,beam,geometry,mesh,get triangles(){return stream.triangles;}};
  }
  function disposeTree(group) {
    const geometries=new Set(),materials=new Set();
    group.removeFromParent();
    group.traverse(m=>{
      if (m.geometry) geometries.add(m.geometry);
      if (m.material) materials.add(m.material);
      if (m.isInstancedMesh) m.dispose();
    });
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    group.clear();
  }
  api.Mesh={up,step,rect,ring,batch,vertexStream,disposeTree};
})(window.CM.NativeMap);
