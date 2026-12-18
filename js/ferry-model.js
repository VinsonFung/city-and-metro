'use strict';
// 交通船模型，以米为单位，+X 为船首、+Z 为右舷。按材质合并零件，让同型船共用实例批次。
(function (CM) {
  const T = window.THREE;
  if (!T) return;
  function build(fast, close) {
    const parts = new Map();
    function tri(key,a,b,c) {
      if (!parts.has(key)) parts.set(key,[]);
      parts.get(key).push(...a,...b,...c);
    }
    function quad(k,a,b,c,d) { tri(k,a,b,c);tri(k,a,c,d); }
    // 水线剖面由船尾绕右舷至船首，再沿左舷返回。吃水线以下收窄，舷缘外飘。
    function section(shape,y,sx=1,sz=1,x=0,z=0) {
      const side=shape.map(([u,v,rise])=>[x+u*sx,y+(rise||0),z+v*sz]);
      return side.concat(side.slice().reverse().map(p=>[p[0],p[1],2*z-p[2]]));
    }
    function loft(k,lo,hi,cap=true) {
      for (let i=0;i<lo.length;i++) {
        const j=(i+1)%lo.length;
        quad(k,lo[i],lo[j],hi[j],hi[i]);
        if (cap && i>0 && j) { tri(k,hi[0],hi[i],hi[j]);tri(k,lo[0],lo[j],lo[i]); }
      }
    }
    function cabin(k,x,y,z,l,h,w,r=0,slant=0) {
      const a=l/2,b=w/2,q=Math.min(r,a*.9,b*.9);
      const shape=q?[[-a,b-q],[-a+q,b],[a-q,b],[a,b-q]]:[[-a,b],[a,b]];
      loft(k,section(shape,y,1,1,x,z),section(shape,y+h,1,1,x+slant,z));
    }
    function rod(k,a,b,r) {
      const u=new T.Vector3(...a),v=new T.Vector3(...b),axis=v.clone().sub(u).normalize();
      const x=new T.Vector3(0,Math.abs(axis.y)>.9?0:1,Math.abs(axis.y)>.9?1:0).cross(axis).normalize().multiplyScalar(r);
      const z=axis.clone().cross(x), ring=p=>[x,z,x.clone().negate(),z.clone().negate()].map(d=>p.clone().add(d).toArray());
      loft(k,ring(u),ring(v));
    }
    function rails(points,h) {
      points.forEach(([x,y,z],i)=>{
        const p=points[(i+1)%points.length];
        rod('ivory',[x,y,z],[x,y+h,z],.057);
        for(const f of [.46,1]) rod(f===1?'wood':'ivory',[x,y+h*f,z],[p[0],p[1]+h*f,p[2]],.055);
      });
    }
    const keel=fast?[[-14,1.02],[-10,1.24],[5,1.26],[9,1.1],[12,.8],[14,.42],[15,.08]]:
      [[-14.9,.14],[-14.3,1.56],[-12.6,3.08],[-10,4.05],[-6,4.47],[6,4.47],[10,4.05],[12.6,3.08],[14.3,1.56],[14.9,.14]];
    for(const z of (fast?[-3.06,3.06]:[0])) {
      const level=(y,s,w)=>section(keel,y,s,w,0,z);
      loft('base',level(-.55,.87,.72),level(.5,.96,.91));
      loft('stripe',level(.5,.96,.91),level(1.68,1,1));
      loft('base',level(1.66,1,1.015),level(1.91,1,1.015));
    }
    const deck=fast?[[-14.15,3.85],[-13.3,4.42],[8,4.42],[11.9,4.05],[13.4,3.58]]:keel;
    loft('ivory',section(deck,fast?1.36:1.9),section(deck,2.12));
    loft('wood',section(deck,2.12,.99,.975),section(deck,2.19,.99,.975));
    if (close) rails(section(deck,2.19,.985,.96),.99);

    // 连续腰线、分格舷窗、带窗框的前后驾驶室与悬挑遮阳篷。
    const cx=fast?-1.3:0, len=fast?22.7:20.3;
    cabin('ivory',cx,2.19,0,len,.81,7.08,.72);
    cabin('glass',cx,3,0,len,1.48,7,.74,fast?-.9:0);
    cabin('ivory',cx,4.48,0,len+.78,.28,7.72,.84);
    cabin('stripe',cx,4.76,0,len+.84,.19,7.8,.8);
    cabin('wood',cx,4.95,0,len+.6,.09,7.52,.78);
    if (close) {
      for (const s of [-1,1]) {
        for (let i=-6;i<=6;i++) {
          const x=cx+i*(len-2)/12;
          cabin('ivory',x,2.96,s*3.51,.14,1.56,.13,0,fast?-.9:0);
        }
        for (let i=-2;i<=2;i++) {
          const x=cx+s*len/2;
          cabin('ivory',x,3,i*1.34,.12,1.48,.104,0,fast?-.9:0);
        }
        for(const end of [-1,1]) {
          const x=cx+end*(len*.5-3.22);
          cabin('stripe',x,2.19,s*3.58,1.12,2.28,.13);
          cabin('glass',x,3,s*3.66,.74,1.12,.06);
          cabin('base',x,1.12,s*4.4,.46,1.18,.32,.09);
        }
      }
    }
    const topX=fast?3.95:0, topL=fast?8.72:16.8;
    cabin('ivory',topX,5.04,0,topL,.8,5.93,.74);
    cabin('bridge',topX,5.84,0,topL,1.26,5.89,.82,fast?.43:0);
    cabin('ivory',topX+(fast?.2:0),7.1,0,topL+1.6,.27,6.7,.88);
    cabin('trim',topX+(fast?.2:0),7.37,0,topL+1.1,.13,6.28,.82);
    if (close) {
      const r=len/2+.1;
      rails(section([[-r,2.85],[-r+.8,3.65],[-r*.5,3.65],[0,3.65],[r*.5,3.65],[r-.8,3.65],[r,2.85]],5.04,1,1,cx),.94);
      for (const s of [-1,1]) {
        const m=fast?5:11;
        for(let i=0;i<=m;i++) {
          const x=topX+(i/m-.5)*(topL-1.5);
          cabin('ivory',x,5.83,2.96*s,.136,1.29,.12,0,fast?.43:0);
        }
        for(let i=-2;i<=2;i++) cabin('ivory',topX+s*topL/2,5.83,i*1.02,.14,1.3,.115,0,fast?.43:0);
        for (const x of [-5.6,5.6]) {
          // 挂在上层围栏外的救生圈
          for (let i=0;i<12;i++) {
            const p=t=>[x+.38*Math.cos(t*Math.PI/6),5.62+.38*Math.sin(t*Math.PI/6),s*3.76];
            rod(i%3?'orange':'ivory',p(i),p(i+1),.136);
          }
        }
        for (let i=-1;i<=1;i++) cabin('base',topX+i*1.32,7.51,s*1.35,.96,.07,.55,.11);
        if (fast) for(let i=0;i<5;i++) {
          const x=-10.3+i*1.46;
          cabin('trim',x,5.1,s*1.86,.62,.37,2.28,.14);
          cabin('stripe',x-.25,5.42,s*1.86,.16,.54,2.28);
        }
      }
    }
    // 传统双向渡轮的中置烟囱，快速双体船的双排气筒。
    for (const s of (fast?[-1,1]:[0])) {
      const x=fast?-1.75:-1.3,y=fast?5.04:7.5,z=s*1.78,w=fast?1:1.46;
      cabin('stripe',x,y,z,2.06,1.55,w,.34,-.44);
      cabin('orange',x-.44,y+1.55,z,2.06,.26,w,.34);
      cabin('base',x-.45,y+1.81,z,2.14,.35,w+.08,.32);
      if (close) cabin('base',x-.42,y+2.16,z,1.36,.14,w*.67,.25);
    }
    const mast=fast?3.3:3.6;
    cabin('ivory',mast,7.5,0,.5,2.73,.36,.08,-.32);
    cabin('base',mast-.33,10.23,0,.14,1.19,.14);
    cabin('ivory',mast-.25,9.52,0,.39,.21,3.24);
    cabin('trim',mast-.2,10.08,0,.54,.27,1.67,.13);
    if (close) {
      for (const s of [-1,1]) {
        rod('ivory',[mast,7.5,s*1.36],[mast-.26,9.54,0],.062);
        cabin(s===1?'green':'red',topX+topL*.36,7.38,s*3.03,.43,.24,.31,.08);
      }
      cabin('lamp',mast-.33,11.42,0,.21,.22,.21,.05);
    }
    // 浪花在水面上沿左右舷展开，越靠近船尾越宽，远端分成碎沫。
    for (const s of [-1,1]) {
      const band=(x1,z1,x2,z2,w1,w2) => {
        const p=(x,z)=>[x,.026,z*s], a=p(x1,z1),b=p(x1,z1+w1),c=p(x2,z2+w2),d=p(x2,z2);
        if(s>0)quad('wake',a,d,c,b);else quad('wake',a,b,c,d);
      };
      // 船侧涌浪汇入船尾的两道弧形波峰，间有碎沫；速度为零时不生成。
      band(14,fast?3.3:1.55,8,4.55,.05,.68);
      band(8,4.55,-6,4.58,.68,.34);
      for(let j=0;j<12;j++) {
        const x=-6-j*3, z=j=>4.58+.32*j+.028*j*j;
        const w=.45+.38*Math.sin(j*1.73+s)+.5*(1-j/12);
        band(x,z(j),x-3,z(j+1),w,j===11?.03:w*.74);
        if (close && j%2) band(x+1,z(j)+1.35,x-2,z(j+1)+1.43,.28,.02);
      }
      for(let j=0;j<(close?16:5);j++) {
        const x=-12.8-j*1.48,z=1.06+Math.sin(j*3.46+s)*.84+j*.19;
        band(x,z,x-3.85,z+.57,1.25-j*.071,.08);
        if(close)band(x-.5,z+.64,x-2.1,z+1.44,.45,.04);
      }
    }
    if (!close) for (const s of [-1,1]) {
      for (let j=-2;j<=2;j++) cabin('ivory',cx+j*3.65,3,s*3.52,.31,1.48,.15,0,fast ? -.9 : 0);
      for (let j=-1;j<=1;j++) cabin('ivory',topX+j*topL*.29,5.84,s*2.96,.31,1.26,.15);
    }
    const result=[];
    for (const [name,data] of parts) {
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(data,3));
      geo.computeVertexNormals();geo.computeBoundingSphere();result.push({name,geo});
    }
    return result;
  }

  const colors={base:0x1e3443,ivory:0xfff9e8,wood:0xbf9465,trim:0xd7e0db,orange:0xf27632,
    glass:0x34617b,bridge:0x21465b,green:0x1fe690,red:0xff4034,lamp:0xffedb4,wake:0xe1faff};
  const shapes=new Map();
  CM.drawFerry=function(A,R,b,e,fast,night) {
    const pixels=A.pixelsPerMetre(R,e.x,e.y,e.z)*e.wide, close=pixels>2.25;
    const key='ferry-'+(fast?'cat-':'port-')+(close?'near-':'far-');
    if(!shapes.has(key))shapes.set(key,build(fast,close));
    const tint=b.color && /^#[0-9a-f]{6}$/i.test(b.color) && b.color!=='#f4f1e8'?parseInt(b.color.slice(1),16):(fast?0x1475ae:0x16735c);
    const water=e.y, alpha=e.fade, motion=b.moving && b.wait <= 0;
    const phase=b.s*CM.CFG.CELL_M*.34;
    for (const {name,geo} of shapes.get(key)) {
      const wake=name==='wake',lit=night && ['glass','bridge','red','green','lamp'].includes(name);
      if(wake && !motion)continue;
      const col=name==='stripe'?tint:lit && name==='glass'?0xffdc91:lit && name==='bridge'?0x94bccc:colors[name];
      e.fade=alpha*(wake ? (night ? .22 : .59) : 1);
      e.y=water+(wake?0:Math.sin(phase)*.10*e.s*e.tall);
      const trail=wake ? 1+.048*Math.sin(phase) : 1;
      A.part(key+name+(lit?'-lit':''),e,0,0,0,trail,1,1,col,geo,wake||lit?A.light:A.body,wake?0:Math.sin(phase*.75)*.008);
    }
  };
})(window.CM);
