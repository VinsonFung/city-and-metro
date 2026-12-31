'use strict';
// 图幅内的地标完全服从其用地。模型优先按主楼定向，以包含所有可见构件的包围盒检验水平和竖向净空。
(function (api) {
  const {rect,batch}=api.Mesh;
  const {box,contains,overlap}=api.Land;

  function frame(site,T) {
    const f=site.feature;
    if (f.site?.main) {
      const [x,y,w,d,a]=f.site.main;
      return {x,y,w,d,angle:a*Math.PI/180,base:f.z[0],top:f.z[1]};
    }
    const ps=site.poly, a=ps[0], b=ps[1], angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
    const c=Math.cos(angle),s=Math.sin(angle);
    const [l,t,r,d]=box(ps.map(p=>[c*p[0]+s*p[1],-s*p[0]+c*p[1]]));
    let x=c*(l+r)/2-s*(t+d)/2, y=s*(l+r)/2+c*(t+d)/2;
    // 凹地的包围盒中心可能不在地块里。取面积最大三角形的重心作为内点。
    if (!contains(ps,[x,y])) {
      let largest=0;
      for (const ids of T.ShapeUtils.triangulateShape(ps.map(p=>new T.Vector2(...p)),[])) {
        const poly=ids.map(i=>ps[i]),area=Math.abs(api.Land.area(poly));
        if (area<=largest) continue;
        largest=area;
        x=poly.reduce((n,p)=>n+p[0],0)/3;y=poly.reduce((n,p)=>n+p[1],0)/3;
      }
    }
    let lo=0,hi=1;
    for (let j=0;j<16;j++) {
      const scale=(lo+hi)*0.5;
      const poly=rect(x,y,(r-l)*scale,(d-t)*scale,angle);
      const fits=poly.every(p=>contains(ps,p)) &&
        ps.every((p,k)=>!overlap(poly,[p,ps[(k+1)%ps.length]],0.45));
      if (fits) lo=scale; else hi=scale;
    }
    const [base,top]=site.feature.z;
    return {x,y,w:(r-l)*lo,d:(d-t)*lo,angle,base,top};
  }
  // 已铺设的地面线路、浅埋段和站口优先占地。沿地块轴线搜索仍可容纳主体的范围。
  // 站口只占一角时尽量不挪动中心。若整块占满，保留地名、需求与铺地，不叠放另一座楼。
  function clearFrame(site,T) {
    const frame0=frame(site,T),{x,y,w,d,angle}=frame0;
    const barriers=site.barriers;
    if (!barriers?.length) return frame0;
    const ca=Math.cos(angle),sa=Math.sin(angle);
    for (let i=0;i<=13;i++) {
      const k=1-i*.05;
      const r=.5*(1-k);
      const shifts=i?[0,-1,1,-.5,.5]:[0];
      for (const u of shifts) for (const v of shifts) {
        const a=x+r*(u*w*ca-v*d*sa),b=y+r*(u*w*sa+v*d*ca);
        const poly=rect(a,b,w*k,d*k,angle);
        if (!barriers.some(o=>overlap(o.poly,poly,o.pad))) {
          return {...frame0,x:a,y:b,w:w*k,d:d*k};
        }
      }
    }
    return null;
  }
  function place(site,lm,models,T,night,year,detail) {
    const f=site.feature;
    const plot=clearFrame(site,T),group=new T.Group();
    if (!plot) return {group,site,occupied:true,tick(){}};
    const {x,y,w,d,angle,base,top}=plot;
    group.position.set(x,base+(f.site?-.14:.08),y);
    group.rotation.y=-angle;
    // 给原有模型提供独立的渲染上下文。不得改写地标数据或其他地图正在显示的模型。
    const model=lm && models?.createSite({...lm,x:0,y:0,rot:0,w,d},{th:{night},nativeSite:true,styleYear:year},detail?1:0);
    if (model) {
      const body=model.group;
      body.position.set(0,0,0);body.scale.set(1,1,1);
      const bounds=new T.Box3().setFromObject(body,true);
      if (bounds.isEmpty()) throw Error('空地标模型 '+f.id);
      const extent=bounds.getSize(new T.Vector3()),mid=bounds.getCenter(new T.Vector3());
      const k=Math.min(w/extent.x,d/extent.z);
      // 普通场地的默认高度只有 20 米。按等比例落地，避免观景轮和雕塑被压扁。
      const vertical=model.packed ? k*2/1.55 : (top-group.position.y)/extent.y;
      if (!(k>0 && vertical>0 && Number.isFinite(k+vertical))) throw Error('地标尺寸异常 '+f.id);
      const fit=new T.Group();
      fit.scale.set(k,vertical,k);
      fit.position.set(-mid.x*k,-bounds.min.y*vertical,-mid.z*k);
      fit.add(body);group.add(fit);
    } else {
      const data=batch(T);
      data.box(0,0,0,w,d,top-base-0.08,0x8ea7b4,0,0xd8dcda);
      group.add(data.mesh(new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true})));
    }
    group.traverse(o=>{if (o.isMesh) {o.userData.nativeSite=site;o.castShadow=o.receiveShadow=true;}});
    return {group,site,plot,model,tick:time=>model?.animate?.({time})};
  }

  // 综合体的主楼和其他建筑各自避让车站。若一个站口占了主楼，仍绘制其他楼群。
  function estate(site,lm,models,T,dark,year,detail) {
    const {main}=site.feature.site;
    // 普通图的主楼允许采用独立模型，站房雨棚和附属建筑仍按地块避让。
    const cm=window.CM;
    const packed=main && lm && !lm.fac && !cm?.DATA?.landmarkModels && cm?.LandmarkPacks?.get(cm.mapId,lm.id);
    const single=main && (packed || !api.Estate.ownsMain(site));
    let primary=single ? place(site,lm,models,T,dark,year,detail) : null;
    if(packed && primary?.model && !primary.model.packed && api.Estate.ownsMain(site)){
      primary.group.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
      primary=null;
    }
    const plot=primary?primary.plot:main?clearFrame(site,T):null;
    const mesh=api.Estate.structures(site,plot,T,dark,!!primary?.model?.packed);
    const group=new T.Group();
    if (primary) group.add(primary.group);
    if (mesh) group.add(mesh);
    return {site,group,plot,mesh,model:primary?.model,tick:primary?.tick||(()=>{})};
  }

  function reserveMetro(R,C,cell) {
    const areas=[];
    if (!C) return areas;
    const point=p=>[p[0]*cell,p[1]*cell];
    for (const cs of C.segs.values()) {
      const pts=cs.g?.pts;
      if (!pts) continue;
      for (let i=1;i<pts.length;i++) {
        // 仅深埋区间可从建筑下通过，明挖段、桥墩及双线宽度均退界。
        if (cs.h ? Math.max(cs.h[i-1],cs.h[i])< -8/cell : cs.seg.type==='underground') continue;
        areas.push({id:cs.seg.id,kind:'metro',poly:[point(pts[i-1]),point(pts[i])],pad:9+Math.abs(cs.shift||0)*12});
      }
    }
    const y=R.game.clock.y;
    CM.Metro.withSegIndex([C.net],()=>{
      for (let i=0;i<C.stations.length;i++) {
        const s=C.stations[i];
        if (s.v) continue;
        const platforms=R.stationModelsOf(C,i,y);
        // 取游戏实际绘制的站台、雨棚和出入口，不把地下长站台整块挖空。
        const rec={rec(q,lo,hi) {
          if (hi>0 && q.length>=3) areas.push({id:s.id,kind:'station',poly:q.map(point),pad:2.5});
        }};
        R.paintStationModels(rec,platforms,false);
      }
    });
    return areas;
  }
  function flatSites(R,ctx,theme,lvl,view) {
    const plots=R._facm?.plots;
    if (!plots) return false;
    const cell=CM.CFG.CELL_M;
    const {Estate:E,Mesh}=api,night=theme.night;
    const bounds=view?.map(x=>x*cell);
    const palette=new Map();
    function color(value) {
      if (typeof value==='string') return value;
      if (palette.has(value)) return palette.get(value);
      const hex=n=>Math.min(255,Math.round(n)).toString(16).padStart(2,'0');
      const rgb=[value>>16,value>>8&255,value&255];
      const fill='#'+rgb.map((v,k)=>hex(night?v*.25+3+k*8:v*.70+71)).join('');
      palette.set(value,fill);return fill;
    }
    function path(ps) {
      ctx.beginPath();ctx.moveTo(ps[0][0],ps[0][1]);
      for (let i=1;i<ps.length;i++) ctx.lineTo(ps[i][0],ps[i][1]);
    }
    function fill(ps,c,pond=false) {
      path(ps);ctx.closePath();ctx.fillStyle=pond?theme.ground.water:color(c);ctx.fill();
    }
    function line(ps,w,c=0xe9ead8) {
      path(ps);ctx.lineWidth=w;ctx.strokeStyle=color(c);ctx.stroke();
    }
    ctx.save();
    ctx.scale(1/cell,1/cell);
    for (const site of plots.list) {
      const f=site.feature;
      if (!f.site || (bounds && !api.Land.intersects(f.bounds,bounds))) continue;
      const {style,main,yards,wings}=f.site;
      fill(site.poly,theme.ground[E.estateTone(f)]);
      if (lvl>=8) {
        const pathColor=theme.road.local;
        for (const gate of site.gates) line(E.approach(gate),3.2,pathColor);
        E.paths(f,site.gates).forEach((ps,i)=>{
          const spur=i>=f.site.trunks;
          if (!spur || lvl>=24) line(ps,E.pathWidth(style,i,f.site.trunks),pathColor);
          if (spur && lvl>=48) fill(Mesh.ring(...ps[0],4.12,10),0xddd3bf);
        });
      }
      for (const r of yards) E.yard(r,fill,line,lvl>=48);
      for (const r of wings) {
        const quad=E.footprint(r);
        if (E.blocked(site,quad)) continue;
        fill(quad,r[6]===1 && E.campus.has(style)?0x567769:E.roofs[r[6]]);
        if (lvl>=32) line([...quad,quad[0]],1.1,0x929c98);
      }
      if (!main) continue;
      if(site.station?.platform) for(const rec of [...site.station.platform.rows,...site.station.platform.links]) {
        const face=E.footprint(rec);
        if (!E.blocked(site,face)) fill(face,0x99a7ac);
      }
      const plot=api.clearFrame(site);
      if (!plot) continue;
      const {x,y,w,d,angle}=plot;
      const p=(u,v)=>[x+w*u*Math.cos(angle)-d*v*Math.sin(angle),y+w*u*Math.sin(angle)+d*v*Math.cos(angle)];
      const oval=(a,b)=>Array.from({length:32},(_,j)=>p(a*Math.cos(j*Math.PI/16),b*Math.sin(j*Math.PI/16)));
      const round=['sports','pagoda','tower','minaret'].includes(style);
      const warm=['ancestral','temple','clock','memorial','arcade','historic','market'].includes(style);
      const quad=round?oval(.49,.49):Mesh.rect(x,y,w,d,angle);
      fill(quad.map(([x,y])=>[x+2.8,y+3.1]),theme.shadow2d);
      fill(quad,warm?0xb57e65:0x8ea9b8);
      line([...quad,quad[0]],1.3,warm?0x955e49:0x647f8c);
      if (style==='sports') {
        fill(oval(.373,.342),0xba7460);fill(oval(.315,.283),0x74a55b);
      } else if (round) fill(oval(.32,.32),0xe8dfcc);
      else if (style==='station'||style==='halls'||style==='expo') {
        const n=Math.max(2,Math.round(w/40));
        for (let i=1;i<n;i++) line([p(i/n-.5,-.445),p(i/n-.5,.445)],3,0xd8dedc);
      } else if (warm || E.campus.has(style)) {
        line([p(-.45,0),p(.45,0)],2.2,warm?0x9e523d:0xbec8cc);
        fill([p(-.12,-.39),p(.12,-.39),p(.12,.41),p(-.12,.41)],warm?0x796658:0x718e98);
      } else fill([p(-.32,-.3),p(.34,-.3),p(.34,.32),p(-.32,.32)],0xb6c4c6);
    }
    ctx.restore();
    return true;
  }
  Object.assign(api,{flatSites,reserveMetro,clearFrame,estate});
})(window.CM.NativeMap);
