'use strict';
// 街坊与空间退界。所有占地使用米制多边形，不把旋转的建筑近似成轴对齐矩形。
(function (api) {
  const EPS=1e-7,CELL=80;
  const cross=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
  function hash(str) {
    let h=2166136261;
    for (let i=0;i<str.length;i++) h=Math.imul(h^str.charCodeAt(i),16777619);
    return (h^(h>>>16))>>>0;
  }
  function random(seed) {
    let n=hash(String(seed));
    return function () {
      n=(n+0x6d2b79f5)|0;
      let x=Math.imul(n^(n>>>15),1|n);
      x^=x+Math.imul(x^(x>>>7),61|x);
      return ((x^(x>>>14))>>>0)/4294967296;
    };
  }
  function box(poly,pad=0) {
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for (const p of poly) {
      x0=Math.min(x0,p[0]);y0=Math.min(y0,p[1]);
      x1=Math.max(x1,p[0]);y1=Math.max(y1,p[1]);
    }
    return [x0-pad,y0-pad,x1+pad,y1+pad];
  }
  function intersects(a,b) {
    return a[0]<=b[2] && b[0]<=a[2] && a[1]<=b[3] && b[1]<=a[3];
  }
  function area(p) {
    let sum=0;
    for (let i=1;i<p.length-1;i++) sum+=cross(p[0],p[i],p[i+1]);
    return sum*0.5;
  }
  function contains(poly,p) {
    let yes=false;
    for (let i=0,j=poly.length-1;i<poly.length;j=i++) {
      const a=poly[j], b=poly[i];
      if ((a[1]>p[1])!==(b[1]>p[1]) &&
          p[0]<a[0]+(p[1]-a[1])*(b[0]-a[0])/(b[1]-a[1])) yes=!yes;
    }
    return yes;
  }
  function dist2(p,a,b) {
    const dx=b[0]-a[0],dy=b[1]-a[1],x=p[0]-a[0],y=p[1]-a[1];
    const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy||1)));
    return (x-t*dx)**2+(y-t*dy)**2;
  }
  function near(poly,p,r) {
    const l=p[0]-r,t=p[1]-r,q=p[0]+r,b=p[1]+r;
    for (let i=0,j=poly.length-1;i<poly.length;j=i++) {
      const a=poly[j],c=poly[i];
      if (a[0]<l&&c[0]<l||a[0]>q&&c[0]>q||a[1]<t&&c[1]<t||a[1]>b&&c[1]>b) continue;
      if (dist2(p,a,c)<r*r) return true;
    }
    return false;
  }
  function overlap(a,b,pad=0) {
    // 单点退界只需检查包含关系和到边界的最短距离。避免将一个点当作首尾相同的线段反复计算。
    if (a.length===1) return contains(b,a[0]) || near(b,a[0],Math.max(Math.sqrt(EPS),Math.abs(pad)));
    if (b.length===1) return contains(a,b[0]) || near(a,b[0],Math.max(Math.sqrt(EPS),Math.abs(pad)));
    if (contains(a,b[0]) || contains(b,a[0])) return true;
    const rr=Math.max(EPS,pad*pad);
    for (let i=0,k=a.length-1;i<a.length;k=i++) {
      const u=a[k],v=a[i];
      const margin=Math.abs(pad)+.001,left=(u[0]<v[0]?u[0]:v[0])-margin,right=(u[0]>v[0]?u[0]:v[0])+margin;
      const top=(u[1]<v[1]?u[1]:v[1])-margin,bottom=(u[1]>v[1]?u[1]:v[1])+margin;
      for (let j=0,l=b.length-1;j<b.length;l=j++) {
        const p=b[l],q=b[j];
        if (p[0]<left&&q[0]<left||p[0]>right&&q[0]>right||
          p[1]<top&&q[1]<top||p[1]>bottom&&q[1]>bottom) continue;
        if ((cross(u,v,p)*cross(u,v,q)<0 && cross(p,q,u)*cross(p,q,v)<0) ||
          dist2(u,p,q)<rr || dist2(v,p,q)<rr || dist2(p,u,v)<rr || dist2(q,u,v)<rr) return true;
      }
    }
    return false;
  }
  function space() {
    const items=[],cols=new Map();
    let serial=0;
    const readers=[];
    function defer(map,load) {
      const ready=new Set(),span=map.tile;
      readers.push(bounds=>{
        const l=Math.floor(bounds[0]/span),r=Math.floor(bounds[2]/span);
        const t=Math.floor(bounds[1]/span),b=Math.floor(bounds[3]/span);
        for (let y=t;y<=b;y++) for (let x=l;x<=r;x++) {
          const k=x+65536*y;
          if (ready.has(k)) continue;
          ready.add(k);
          // 包括相邻瓦片伸来的急弯切口和退让带。长桥和跨片水体由调用方去重。
          load([x*span-96,y*span-96,(x+1)*span+96,(y+1)*span+96]);
        }
      });
    }
    function reserve(id,kind,poly,pad=0) {
      const bounds=box(poly,pad);
      const l=Math.floor(bounds[0]/CELL),t=Math.floor(bounds[1]/CELL),r=Math.floor(bounds[2]/CELL),b=Math.floor(bounds[3]/CELL);
      const it={id,kind,poly,pad,bounds,seen:0};
      items.push(it);
      // 曲折河岸等大面不能占满整个外接矩形的桶。只有边界附近或内部的桶才可能命中。
      const fine=poly.length>8 && (r-l+1)*(b-t+1)>160;
      for (let x=l;x<=r;x++) for (let y=t;y<=b;y++) {
        if (fine) {
          const p=[(x+.5)*CELL,(y+.5)*CELL];
          if (!contains(poly,p) && !near(poly,p,CELL*Math.SQRT1_2+pad+.01)) continue;
        }
        const key=x+y*65536;
        let bucket=cols.get(key);
        if (!bucket) cols.set(key,bucket=[]);
        bucket.push(it);
      }
      return it;
    }
    function nearby(bounds) {
      for (const fn of readers) fn(bounds);
      const l=Math.floor(bounds[0]/CELL),t=Math.floor(bounds[1]/CELL),r=Math.floor(bounds[2]/CELL),b=Math.floor(bounds[3]/CELL);
      const result=[],token=++serial;
      for (let x=l;x<=r;x++) for (let y=t;y<=b;y++) {
        const list=cols.get(x+y*65536);
        if (!list) continue;
        for (const it of list) if (it.seen!==token && intersects(bounds,it.bounds)) {
          it.seen=token;result.push(it);
        }
      }
      return result;
    }
    function hit(poly,pad=0,ignore=null,all=null,clearance=null) {
      const bounds=box(poly,pad);
      for (const fn of readers) fn(bounds);
      const l=Math.floor(bounds[0]/CELL),t=Math.floor(bounds[1]/CELL),r=Math.floor(bounds[2]/CELL),b=Math.floor(bounds[3]/CELL);
      const token=++serial;
      for (let x=l;x<=r;x++) for (let y=t;y<=b;y++) {
        const list=cols.get(x+y*65536);
        if (!list) continue;
        for (const it of list) {
          if (it.seen===token || !intersects(bounds,it.bounds)) continue;
          it.seen=token;
          if (ignore && ignore(it)) continue;
          if (!overlap(poly,it.poly,pad+(clearance?clearance(it):it.pad))) continue;
          if (!all) return it;
          all.push(it);
        }
      }
      return null;
    }
    function matches(poly,pad=0) {const out=[];hit(poly,pad,null,out);return out;}
    // 退场的楼栋或步道从索引和所有相交桶同时移除，静态道路、园区和水岸保留。
    function forget(ids,match) {
      if (!ids.size) return;
      // 同一条路可能经过许多桶。只在总表判断一次，负标记与正常查询的递增序号分离。
      let keep=0,dirty=ids.size*8<cols.size?new Set():null;
      for (const it of items) {
        if (!ids.has(it.id) || (match && !match(it))) {
          items[keep++]=it;
          continue;
        }
        it.seen=-1;
        if (dirty) {
          const b=it.bounds,l=Math.floor(b[0]/CELL),t=Math.floor(b[1]/CELL);
          const r=Math.floor(b[2]/CELL),bottom=Math.floor(b[3]/CELL);
          // 大面和批量回收直接过滤现有桶，避免按大外接矩形再建索引。
          if (dirty.size+(r-l+1)*(bottom-t+1)>cols.size/2) dirty=null;
          else for (let y=t;y<=bottom;y++) for (let x=l;x<=r;x++) dirty.add(x+y*65536);
        }
      }
      if (keep===items.length) return;
      items.length=keep;
      function clean(list,key) {
        if (!list) return;
        let n=0;
        for (let j=0;j<list.length;j++) if (list[j].seen!==-1) list[n++]=list[j];
        if (!n) cols.delete(key);
        else if (n!==list.length) list.length=n;
      }
      if (dirty) for (const key of dirty) clean(cols.get(key),key);
      else cols.forEach(clean);
    }
    return {items,reserve,hit,matches,nearby,forget,defer};
  }

  api.Land={box,area,contains,near,intersects,overlap,space,hash,random};
})(window.CM.NativeMap);
