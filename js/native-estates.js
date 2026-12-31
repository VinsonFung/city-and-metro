'use strict';
// 用地、主楼、分栋、院落和园路分开描述。平面图与三维视图共用轮廓，
// 同一条路的长度与连接点还用于步行接驳。坐标与净空均使用图幅内的米。
(function (api) {
  const {rect,ring,batch}=api.Mesh;
  const {hash,overlap}=api.Land;
  const angle=d=>d*Math.PI/180;
  const footprint=([x,y,w,d,a],z=0)=>rect(x,y,w,d,angle(a),z);
  const campus=new Set(['academy','botanic','clock','college']);
  const paved=new Set(['square','avenue','retail','station','office','expo','halls','clinic','market','library']);
  const special=new Set([...campus,'arcade','market','halls','clinic']);
  const ownsMain=site=>!!site.station || special.has(site.feature.site.style) || !!api.Architecture?.supports(site);
  const blocked=(site,poly)=>site.barriers?.some(o=>overlap(o.poly,poly,o.pad+.3));
  const raise=(p,z)=>[p[0],p[1],z];

  function local(r) {
    const [x,y,w,d,a]=r,c=Math.cos(angle(a)),s=Math.sin(angle(a));
    return (u,v,z=0)=>[x+u*w*c-v*d*s,y+v*d*c+u*w*s,z];
  }
  function oval(r,pad=0) {
    const p=local(r),ps=[],w=r[2],d=r[3],l=(w-d)/2,R=d/2-pad;
    for (const sign of [1,-1]) for (let j=0;j<=16;j++) {
      const a=Math.PI*(j/16-.5);
      ps.push(p(sign*(l+R*Math.cos(a))/w,sign*R*Math.sin(a)/d));
    }
    return ps;
  }
  function pond(r) {
    const p=local(r),ps=[],phase=r[0]*.02;
    for (let i=0;i<40;i++) {
      const a=i*Math.PI/20,d=.42+.032*Math.sin(3*a+phase)+.041*Math.cos(5*a)+.008*Math.sin(11*a);
      ps.push(p(d*Math.cos(a),d*Math.sin(a)));
    }
    return ps;
  }
  // 院落先占地，再画球场、跑道、水榭和湖岸。细线在远景平面图中可省略。
  function yard(r,fill,line,detail=true) {
    const [x,y,w,d,a,type]=r;
    const p=local(r),ground=footprint(r);
    if (type===4) {
      const ps=pond(r);
      fill(ps,0x529099,true);
      if (detail) line([...ps,ps[0]],1.55,0x829567);
      return;
    }
    if (type===1) {
      fill(oval(r),0xba7460);
      fill(oval(r,10),0x75a765);
      if (!detail) return;
      for (let i=1;i<5;i++) {
        const ps=oval(r,i*1.94);
        line([...ps,ps[0]],.32,0xe6c7ac);
      }
      const u=Math.min(.312,53/w),v=Math.min(.30,34/d);
      line([p(-u,-v),p(u,-v),p(u,v),p(-u,v),p(-u,-v)],.56);
      line([p(0,-v),p(0,v)],.46);
      const c=ring(x,y,Math.min(9,d/11),20);
      line([...c,c[0]],.48);
      for (const k of [-1,1]) line([p(k*u,-v*.58),p(k*u*.715,-v*.58),p(k*u*.715,v*.58),p(k*u,v*.58)],.48);
      return;
    }
    fill(ground,[0xc9c5b7,0,0x6b9588,0xbfc6ba][type]);
    if (type===3) {
      fill(rect(x,y,w*.88,d*.81,angle(a)),0x67b4c0);
      if (detail) for (let i=-3;i<=3;i++) line([p(-.44,i*.10),p(.44,i*.10)],.39,0xc2dfdf);
    } else if (type===2) {
      const n=Math.max(1,Math.round(w/27)),m=Math.max(1,Math.round(d/17));
      for (let i=0;i<n;i++) for (let j=0;j<m;j++) {
        const o=(u,v)=>p((i+u)/n-.5,(j+v)/m-.5);
        const court=[o(.055,.09),o(.945,.09),o(.945,.91),o(.055,.91)];
        fill(court,0xbc805e);
        if (detail) {
          line([...court,court[0]],.38);
          line([o(.5,.09),o(.5,.91)],.38);
        }
      }
    }
  }

  const approach=(gate,toStreet=false)=>[gate.p,...gate.via||[],toStreet?gate.q:gate.stop];
  // 场地可能早于周边道路开放。道路未接通时不铺路、不点灯，也不生成路上的行人。
  const paths=(f,gates)=>gates?.length?f.site.paths:[];

  // 普通视图按场地用途取日夜主题色，避免对写实材质二次调色。
  const shops=new Set(['retail','market','arcade','avenue','office']);
  function estateTone(f) {
    const {style}=f.site;
    if (campus.has(style)) return 'campus';
    if (shops.has(style)) return 'retail';
    if (f.kind==='park'||['garden','forest','orchard','wetland','hill','themepark'].includes(style)) return 'park';
    return 'civic';
  }
  const pathWidth=(style,i,trunks)=>i>=trunks?3.6:i===0?(
    style==='square'||style==='avenue'?12:campus.has(style)?11.5:
    ['forest','orchard','wetland','hill'].includes(style)?4.4:8.5):paved.has(style)||campus.has(style)?6:4.2;
  const palettes=[
    null,[0xb68771,0xa46c59,0xc6896a],[0xd4c2a9,0xe2d8bc,0xd7cbb8],
    [0xabbdc1,0xb0c0c9,0xc0c9c5],[0xe0d4bf,0xd4baa9,0xdbcdbe],
    [0x819da5,0xa5b7b6,0x86a3ab],[0xb9c7cb,0xb4c1c3,0xd1d2c9],
    [0x936852,0xa8765b,0x986448],[0xf1ede6,0xdfdfd6,0xd4d9db],[0xded2bc,0xeee4d4,0xd3c4ae]
  ];
  const roofs=[0,0x994e3d,0xbfbeb2,0xc5cbca,0xb9bbb4,0x7d939e,0xcbd1d0,0x526d66,0xe5e4da,0x81594b];
  function wing(b,r,mode='',estate='') {
    const [x,y,w,d,deg,top,type]=r;
    const h=top-.09,rot=angle(deg),p=local(r),seed=hash(x+'/'+y),wall=palettes[type][seed%3];
    const roof=roofs[type],cream=0xe3dcca,trim=0x767f7a,glass=0x86a3ae;
    function block(u,v,width,depth,z,high,tint,cap=tint,style=0) {
      const [a,c]=p(u,v);
      b.box(a,c,z,w*width,d*depth,high,tint,rot,cap,style?style+(seed%77+1)*.01:0);
    }
    function hip(u,v,du,dv,z,rise,tint) {
      const [x,y]=p(u,v);
      const a=rect(x,y,w*du,d*dv,rot,z);
      const q=Math.max(.12,1-d*dv/(w*du));
      const crown=rect(x,y,w*du*q,.6,rot,z+rise);
      b.loft(a,crown,tint,tint);
    }
    if (type===7) {
      // 开敞亭廊只在柱网和屋顶落笔。
      block(0,0,.92,.94,-.20,.81,0xbdb7a8);
      const n=Math.max(2,Math.round(w/6));
      for (let i=0;i<n;i++) for (const v of [-.33,.33]) {
        block(-.36+.72*i/(n-1),v,.7/w,.7/d,.59,h*.62,wall);
      }
      hip(0,0,1,1,h*.61,h*.39,roof);
      return;
    }
    if (type===6) {
      // 展馆、风雨球场采用连续拱形屋盖。大跨馆按条带分跨。
      const n=mode==='halls'?Math.max(2,Math.round(w/68)):1;
      block(0,0,.97,.97,-.23,h*.70+.23,glass,trim,2);
      for (let i=0;i<n;i++) {
        const u=(i+.5)/n-.5;
        block(u,0,.95/n,.98,h*.70,h*.045,cream);
        let prev;
        for (let j=0;j<=12;j++) {
          const v=(j/12-.5)/n,z=h*(.745+.255*Math.sin(Math.PI*j/12));
          const a=p(u+v,-.5,z),c=p(u+v,.5,z);
          if (prev) {
            b.quad(prev[0],a,c,prev[1],j===6||j===7?0x849da8:j%2?roof:0xd6d8d2);
            for (const [k,q] of [a,c].entries()) b.quad(prev[k],q,raise(q,h*.745),raise(prev[k],h*.745),wall);
          }
          prev=[a,c];
        }
      }
      for (const sign of [-1,1]) block(0,sign*.483,.99,.029,h*.31,.78,cream);
      return;
    }
    // 旧城券廊、联排商行、坡瓦公馆与转角塔楼分别组合，临街侧留柱廊。
    if (type===9) {
      const hall=mode==='market',form=mode==='arcade'?4:hall?2:seed%5;
      const cornice=0xe7dfce,stone=0xc9bca6,slate=0x647778;
      const cover=[0xa76f50,slate,0xbcae97,0x8f6754,0x658884][form];
      const H=h*[.81,.72,.91,.77,.68][form];
      const n=Math.min(20,Math.max(4,Math.round(w/5.9)));
      block(0,-.073,.964,.75,-.23,H+.23,wall,cover,1);
      block(0,.38,.969,.16,-.22,1.05,stone);
      block(0,-.004,.997,.961,H-.45,.5,cornice,cover);
      for (let j=0;j<n;j++) block((j/(n-1)-.5)*.91,.403,Math.min(.045,1.02/w),1.05/d,.57,H-.85,cornice);
      for (let j=1;j<Math.round(H/4.2);j++) block(0,.356,.956,.186,j*4.2-.2,.49,cornice,stone);
      if (form===2) {
        for (const side of [-1,1]) {
          block(0,side*.464,.99,.025,H+.05,h-H-.05,wall,cornice);
          block(side*.478,0,.028,.923,H+.05,h-H-.05,wall,cornice);
        }
        for (const k of [-1,0,1]) {
          block(k*.29,-.02,.203,.72,H+.04,(h-H)*.52,stone,0x7a8f97);
        }
      } else if (form===0 || form===3) {
        // 临街小楼往往共墙，各自起脊。
        const m=form===0?1:Math.max(2,Math.round(w/21));
        for (let j=0;j<m;j++) {
          const u=(j+.5)/m-.5;
          hip(u,0,.987/m,.955,H,h-H,form===3&&j%2?0xa86d58:cover);
          if (form===3) {
            block(u,.436,.42/m,.094,H-.38,(h-H)*.63,cornice);
            b.tri(p(u-.29/m,.486,H+(h-H)*.48),p(u+.29/m,.486,H+(h-H)*.48),p(u,.486,h),wall);
          }
        }
      } else {
        const level=H+(h-H)*(form===4?.32:.93);
        const [a,c]=p(0,0);
        b.loft(rect(a,c,w*.98,d*.943,rot,H),rect(a,c,w*.85,d*.64,rot,level),cover,form===4?0x996650:slate);
        if (form===1) {
          const m=Math.max(2,Math.round(w/12));
          for (let j=0;j<m;j++) block(((j+.5)/m-.5)*.86,.358,Math.min(.1,3.2/w),.145,H,(h-H)*.7,cornice,slate,1);
        } else {
          const u=mode?0:seed%2?.318:-.318,v=.203;
          const [x,y]=p(u,v),R=Math.min(w*.146,d*.216);
          const z=level+(h-level)*.45,dome=t=>ring(x,y,R*Math.cos(t),14,z+(h-z)*Math.sin(t));
          b.prism(ring(x,y,R*.97,14,H-.34),z-H+.34,wall,cornice,1);
          b.prism(ring(x,y,R*1.065,14,z-.35),.38,cornice);
          for (let j=0;j<5;j++) b.loft(dome(j*.305),dome((j+1)*.305),cover,j===4?cover:null);
        }
      }
      return;
    }
    if (type===1 || mode==='academy' || mode==='botanic') {
      const clock=mode==='clock',major=!!mode,academic=major || campus.has(estate);
      const tower=clock || mode==='academy';
      const H=h*(clock?.458:tower?.54:major?.63:.72);
      const tile=academic ? [0x506d61,0x466757,0x597665,0x556b66][seed%4] : roof;
      const brick=major?(clock?0xa55543:0xad644f):wall,stone=0xd8c59f;
      const ends=tower || w>=67 && ((seed%3)!==0 || academic);
      const portal=clock?.181:tower?.234:.256;
      // 侧翼在走廊两端突出，中间门厅内凹，屋脊沿各座朝向分开。
      block(0,-.035,.948,.735,-.24,H+.24,brick,brick,1);
      block(0,.377,.96,.175,-.2,.96,0xbab6a9);
      block(0,.009,.976,.907,H-.46,.51,stone);
      const count=Math.max(5,Math.round(w/6));
      for (let j=0;j<count;j++) {
        const u=(j/(count-1)-.5)*.874;
        if (tower && Math.abs(u)<portal*.53 || ends && Math.abs(u)>.306) continue;
        block(u,.405,Math.min(.036,1.06/w),Math.min(.078,1.18/d),0,H-.28,cream);
      }
      block(0,.366,.93,.114,H*.44,.52,cream);
      hip(0,-.01,.996,.923,H,h*(tower?.13:ends?.213:.28),tile);
      if (ends) for (const side of [-1,1]) {
        const u=side*.39,high=H+h*.063;
        block(u,0,.187,.946,-.23,high+.23,brick,cream,1);
        block(u,0,.211,.972,high-.35,.4,stone);
        hip(u,0,.219,1,high,h*(tower?.17:.217),tile);
      }
      if (tower) {
        const face=.439;
        block(0,.08,portal,.714,-.21,h*.824+.21,brick,cream,1);
        block(0,.418,portal*.85,.068,H*.13,H*.56,cream,cream,1);
        for (let j=0;j<4;j++) block((j/3-.5)*portal*.82,.466,.012,.035,.03,H*.79,stone);
        block(0,.414,portal*1.1,.156,H*.8,.47,stone);
        block(0,.079,portal+.02,.745,h*.804,h*.024,cream);
        hip(0,.069,portal+.066,.815,h*.828,h*.172,tile);
        if (clock) {
          const z=h*.687,R=Math.min(3.2,w*.062,h*.094);
          // 钟面平行于正立面，塔身从两侧瓦屋顶之上露出。
          block(0,.421,portal*.94,.042,h*.546,h*.256,brick);
          const a=p(0,face,z),q=p(0,face+.009,z);
          b.beam(a,q,R*1.1,0x514f43,24);
          b.beam(q,p(0,face+.012,z),R,0xf1e5ca,24);
          const c=p(0,face+.018,z);
          b.beam(c,p(.60*R/w,face+.018,z+.27*R),.16,0x323b39);
          b.beam(c,p(0,face+.018,z-.82*R),.16,0x323b39);
        }
      } else if (w>35) {
        block(0,.368,.20,.132,0,H*.91,brick,cream,1);
        block(0,.419,.263,.148,H*.49,.48,stone);
        hip(0,.388,.272,.204,H*.91,h*.165,tile);
      }
      return;
    }
    if (type===8) {
      block(0,0,.99,.97,-.22,h*.23+.22,wall,0xabb5b8,4);
      block(-.12,-.1,.65,.55,h*.23,h*.69,wall,0xd1d6d8,1);
      block(.24,.12,.35,.53,h*.23,h*.77,wall,0xb8bdb9,2);
      for (let j=1;j<6;j++) block(-.12,-.1,.67,.576,h*(.23+j*.109),.61,cream);
      block(-.24,.19,.1,.05,h*.23,h*.713,glass,trim,2);
      block(.23,.44,.19,.12,3.95,.54,0x7895a3);
      return;
    }
    const slab=type===4,lab=type===3||type===5,large=!!mode;
    const cap=lab?0x8fa4ac:0xc7c8be,mainHeight=h*(large?.84:.91);
    block(0,0,.973,.91,-.24,mainHeight+.24,wall,cap,slab?1:lab?2:3);
    block(0,0,1,.945,mainHeight-.53,.6,cream,roof);
    block(-.12,-.06,.35,.29,mainHeight,h-mainHeight,trim,0xb4b6b3);
    block(.248,.118,.22,.30,mainHeight,(h-mainHeight)*.72,0xb3b6b3,0xd1d3c8);
    if (slab) {
      for (let j=1;j<Math.floor(h/3.1);j++) {
        block(0,.46,.89,.06,j*3.1,.28,cream);
      }
    } else if (large) {
      const n=mode==='academy'?11:7;
      for (let j=0;j<n;j++) block((j/(n-1)-.5)*.91,.46,.012,.054,0,mainHeight,cream);
      block(0,.389,.30,.206,0,mainHeight*.74,lab?cream:glass,cream,2);
      block(0,.40,.47,.20,mainHeight*.28,.8,0xd2d0c8);
    } else {
      block(.24,.437,.15,.11,0,mainHeight*.93,glass,roof,2);
    }
  }

  function structures(site,plot,T,dark,externalMain=false) {
    const f=site.feature,{style,wings}=f.site;
    const [l,t,r,b]=f.bounds;
    const data=batch(T,(l+r)/2,(t+b)/2,true);
    for (const w of wings) {
      const poly=footprint(w);
      if (blocked(site,poly)) continue;
      wing(data,w,'',style);
    }

    if (plot && site.station) {
      if (!externalMain) api.Rail.terminal(data,plot,site.station);
      if(site.station.platform) api.Rail.platformRows(data,site);
    }
    else if (plot && !externalMain && api.Architecture?.supports(site)) api.Architecture.build(data,plot,site);
    else if (plot && !externalMain && special.has(style)) {
      const {x,y,w,d,angle,top}=plot;
      const type={clock:1,academy:2,botanic:2,college:3,arcade:9,market:9,halls:6,clinic:8}[style];
      wing(data,[x,y,w,d,angle*180/Math.PI,top,type],style);
    }
    if (data.triangles) {
      const material=api.skinMaterial(T);
      material.userData.uniforms.mapNight.value=+dark;
      material.userData.uniforms.mapReal.value=0;
      material.userData.uniforms.estate.value=1;
      const base=plot?.base||0;
      material.userData.uniforms.cmAccent.value.set(0,base,1/Math.max(1,(plot?.top||f.z[1])-base),(hash(f.id)%101)/100);
      const mesh=data.mesh(material,true);
      mesh.castShadow=true;mesh.userData.nativeSite=site;
      return mesh;
    }
  }
  api.Estate={ownsMain,approach,paths,structures,footprint,blocked,yard,campus,estateTone,pathWidth,roofs};
})(window.CM.NativeMap);
