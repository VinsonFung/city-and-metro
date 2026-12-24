'use strict';
// 广佛场地的五种主楼。水平坐标按场地半宽、半深归一化，高度以主楼限高为 1。
// 与附楼合并成同一批网格，共用经典配色和夜间材质。
(function (api) {
  const {up,step}=api.Mesh,pi=Math.PI,tau=pi*2;
  const stone=0xd6d1c6,alloy=0xc9cfd1,steel=0x839399,slate=0x505e62,glass=0x577281,
    jade=0x728e96,ivory=0xe7dfcb;
  const each=(n,fn)=>{for (let i=0;i<n;i++) fn(i,i/n,(i+1)/n);};
  const seq=(n,fn)=>Array.from({length:n},(_,i)=>fn(i,i/n));
  function frame(b,plot) {
    const {x,y,w,d,angle,base,top}=plot,c=Math.cos(angle),s=Math.sin(angle);
    const W=w*.498,D=d*.498,H=top-base-.04;
    const P=(u,v,z)=>[x+c*u*W-s*v*D,y+s*u*W+c*v*D,base+z*H];
    const box=(u,v,a,e,z,h,tint,roof=tint,skin=0)=>{
      const p=P(u,v,z);
      b.box(p[0],p[1],p[2],2*a*W,2*e*D,(h-z)*H,tint,angle,roof,skin);
    };
    const ring=(a,e,h,n=24,u=0,v=0,phase=0)=>seq(n,(_,t)=>P(u+a*Math.cos(tau*t+phase),v+e*Math.sin(tau*t+phase),h));
    const poly=(points,z)=>points.map(([u,v,h=z])=>P(u,v,h));
    const rod=(a,e,r,tint,n=4,r2=r)=>{
      if (a[2]===0 && e[2]>.12) {
        // 斜柱柱脚与地面水平相切，圆截面不能穿出用地底面。
        const rim=(p,r)=>ring(r/W,r/D,p[2],n,p[0],p[1]);
        b.loft(rim(a,r),rim(e,r2),tint);
      } else b.beam(P(...a),P(...e),r,tint,n,r2);
    };
    const stair=(u,v,a,e,height,n=7)=>each(n,(i,t,r)=>box(u,v-e*t,a,e*(1-t),height*t,height*r,0xb3ae9f,stone));
    const plant=(u,v,a,e,z,h)=>{
      box(u,v,a,e,z,h,steel,alloy);
      each(4,(i,t)=>box(u+a*(-.72+1.92*t),v,a*.18,e*.68,h,h+.002,slate));
    };
    return {P,H,b,box,poly,rod,stair,plant};
  }

  // 田径跑道两端为半圆，足球场居中。看台逐圈上升，挑篷由两侧高点落向端部。
  function bowl({b,P:at,H}) {
    const marking=(x,y,w,d,z,c)=>b.fill([[x-w,y-d],[x+w,y-d],[x+w,y+d],[x-w,y+d]].map(q=>at(...q,z)),c);
    const N=64;
    const loop=(r,section)=>seq(N,(_,t)=>{
      const u=t*tau;
      return at(r*Math.cos(u),r*Math.sin(u),section(u));
    });
    const oval=(rx,ry,z,stretch=.255)=>seq(N,(_,t)=>{
      const ang=t*tau+.5*pi/N;
      return at(Math.cos(ang)*rx,Math.sin(ang)*ry+(ang>pi?-1:1)*stretch,z);
    });
    const field=0x4d8150,white=0xe5e5cc,red=0xad6658;
    b.prism(loop(.966,()=>-.15/H),.15+.016*H,stone,0xafa89a);
    b.fill(oval(.539,.43,.019),red);
    each(8,(_,t)=>{
      const a=.532-t*.09,d=.426-t*.081,h=.024;
      b.fill(oval(a,d,h),0xe0b6a4,[oval(a-.0026,d-.0022,h)]);
    });
    b.fill(oval(.441,.346,.027),field);
    each(14,(i,t)=>marking(0,.744*t-.345,.277,.02665,.029,i%2?0x578955:0x51834e));
    const stripe=(x,y,w,d)=>marking(x,y,w,d,.032,white);
    stripe(0,0,.276,.0012);
    for (const s of [-1,1]) {
      stripe(s*.274,0,.0011,.372);stripe(0,s*.372,.275,.0013);
      for (const [a,e] of [[.162,.121],[.073,.04]]) {
        stripe(0,s*(.372-e),a,.0013);
        for (const u of [-a,a]) stripe(u,s*(.372-e/2),.0012,e/2);
      }
      for (const u of [-.03,.03]) b.beam(at(u,s*.378,.03),at(u,s*.378,.03+2/H),.12,white,4);
      b.beam(at(-.03,s*.378,.03+2/H),at(.03,s*.378,.03+2/H),.13,white,4);
    }
    b.fill(oval(.074,.065,.033,0),white,[oval(.071,.062,.033,0)]);
    const height=t=>.313+.163*Math.cos(t)**2;
    const tier=(t,fn)=>seq(N,(_,u)=>{
      const a=tau*u,c=Math.cos(a),s=Math.sin(a);
      return at((.568+.366*t)*c,(.756+.201*t)*s,fn?.(a)??(.048+height(a)*t));
    });
    let row=tier(0);
    b.walls(tier(0,()=>.014),row,stone);
    const n=13;
    each(n,(k,t,r)=>{
      const high=tier(r);
      const tint=k<4?0xa24f45:k<7?0xd5c8b6:k===7?steel:0x577e91;
      each(N,i=>{
        const j=(i+1)%N;
        const l=row[i],q=row[j],p=high[i],a=high[j];
        const aisle=i%3===0?.17:0;
        if (aisle) b.quad(l,step(l,q,aisle),step(p,a,aisle),p,stone);
        const concourse=k===n-4 && i%4===3;
        b.quad(step(l,q,aisle),q,a,step(p,a,aisle),concourse?slate:tint);
      });
      row=high;
      if (k%3===2) b.walls(row,row.map(p=>up(p,.43)),stone);
    });
    const foot=tier(.89,()=>.01);
    b.walls(foot,row,0x9da8a9,7.12);
    const belt=tier(.985,()=>.17);
    b.walls(belt,belt.map(q=>up(q,1.6)),stone,5.12);
    const crown=row.map(q=>up(q,.9));
    b.walls(row,crown,stone);
    each(N,i=>{
      const j=(i+1)%N,u=tau*i/N;
      if (i%2===0) {
        b.beam(foot[i],crown[i],.69,stone,5);
        const g=at(.99*Math.cos(u),.99*Math.sin(u),.016);
        b.beam(g,step(foot[i],crown[i],.77),.42,stone,4);
      }
      if (Math.abs(Math.cos(u+pi/N))<.42) return;
      const roof=k=>{
        const a=k*tau/N,s=Math.cos(a),v=Math.sin(a);
        const h=height(a)+.137;
        return [at(s*.985,v*.984,h),at(s*.837,v*.895,h+.039),at(s*.683,v*.792,h+.026)];
      };
      const p=roof(i),q=roof(j);
      b.quad(p[0],q[0],q[1],p[1],alloy,6.04);
      b.quad(p[1],q[1],q[2],p[2],0xd6d9d0,6.04);
      b.quad(p[2],q[2],up(q[2],-.88),up(p[2],-.88),ivory,5.5);
      if (i%2===0) {
        b.beam(crown[i],p[0],.36,steel,4);
        b.beam(crown[i],p[2],.37,alloy,4);
      }
    });
    for (const x of [-1,1]) for (const y of [-1,1]) {
      const a=.645*x,e=.749*y,h=.985;
      b.beam(at(a,e,.012),at(a,e,h-.03),.85,alloy,7,.56);
      const point=(u,t)=>at(a+u,e-(t-.94)*y*.5,t);
      b.quad(point(-.069,.896),point(.069,.896),point(.069,h),point(-.069,h),slate);
      each(6,(_,t)=>each(3,(_,r)=>{
        const l=-.064+.131*t,z=.903+.08*r;
        b.quad(at(a+l,e-(z-.94)*y*.5-.004*y,z),at(a+l+.016,e-(z-.94)*y*.5-.004*y,z),
          at(a+l+.016,e-(z+.018-.94)*y*.5-.004*y,z+.018),at(a+l,e-(z+.018-.94)*y*.5-.004*y,z+.018),0xe6e2cf,5.91);
      }));
    }
  }

  // 连续波面由纵向采光带、横向钢肋和挑檐构成，入口层退进至外圈柱列之后。
  function exhibition({b,P,box,rod},spec) {
    const n=spec.bays||5;
    const h=(s,t)=>.743+.132*Math.sin((s-.145)*pi*(spec.waves||4))+.096*Math.cos(pi*t*.91);
    const vertex=(s,t)=>P(s*1.98-.99,t,h(s,t));
    box(0,0,.904,.801,0,.487,glass,steel,7.18);
    for (const sign of [-1,1]) {
      box(0,.816*sign,.919,.035,.259,.285,alloy);
      box(0,.867*sign,.895,.101,.29,.311,steel,stone);
      each(n*5+1,(_,t)=>rod([t*1.8-.87,.87*sign,0],[t*1.91-.915,.946*sign,h(.05+.92*t,.946)-.012],.7,alloy));
    }
    each(n*12,(i,l,r)=>{
      const skylight=i%6===2;
      each(10,(j,t,u)=>{
        const a=t*1.98-.99,d=u*1.98-.99;
        const p=vertex(l,a),q=vertex(r,a),c=vertex(r,d),e=vertex(l,d);
        const clear=skylight && j>0 && j<9;
        b.quad(p,q,c,e,clear?0x698a96:alloy,clear?7.08:6.11);
        if (i%3===0) b.beam(p,e,i%12===0?.57:.32,i%12===0?stone:steel,4);
        if (!i || i===n*12-1) {
          const [a,d]=i?[q,c]:[p,e];
          b.quad(up(a,-1.25),up(d,-1.25),d,a,stone);
        }
      });
      for (const s of [-1,1]) {
        const p=vertex(l,s*.99),q=vertex(r,s*.99);
        b.quad(up(p,-1.5),up(q,-1.5),q,p,alloy);
        const v=vertex(l,s*.803),u=vertex(r,s*.803);
        b.quad(P(l*1.98-.99,s*.803,.486),P(r*1.98-.99,s*.803,.486),u,v,glass,7.09);
      }
    });
    for (const sign of [-1,1]) each(10,(_,t,u)=>{
      const frac=sign===1?.956:.044;
      const edge=k=>vertex(frac,(k-.5)*1.6);
      const p=edge(t),q=edge(u);
      b.quad(P(frac*1.98-.99,(t-.5)*1.6,.48),P(frac*1.98-.99,(u-.5)*1.6,.48),q,p,jade,6.04);
    });
    each(n,(_,t)=>{
      const x=(t+.5/n)*1.8-.9;
      box(x,.869,.437/n,.128,.147,.167,stone,alloy);
      box(x,.816,.345/n,.028,0,.146,jade,alloy,7.59);
    });
  }

  function medical({H,box,plant,rod},spec) {
    const wall=spec.color||0xd8d6cf,s=spec.reverse?-1:1;
    const level=Math.max(3,Math.round(H/3.85)),base=3/level;
    box(0,-.096,.964,.77,0,base,wall,0xbfbeb2,4.26);
    box(0,.69,.49,.051,0,base,glass,alloy,7.49);
    box(.02,.845,.39,.134,4.5/H,4.99/H,steel,alloy);
    for (const u of [-.32,-.11,.11,.32]) rod([u,.934,0],[u,.934,4.65/H],.34,stone);
    box(0,.921,.365,.041,4.98/H,5.14/H,jade);
    for (let i=1;i<=3;i++) box(0,-.09,.976,.79,i/level-.009,i/level+.003,stone);
    const n=spec.split?2:1;
    each(n,(j,t)=>{
      const a=n>1?.393:.752,u=n>1?(t*1.77-.446)*s:-.056*s,v=j?.065:-.217;
      const high=.911-(j?.19:0),floors=Math.max(3,Math.round((high-base)*level));
      box(u,v,a,.352,base,high,wall,0xb3b6ae,1.24+j*.3);
      for (const dir of [-1,1]) {
        for (let i=1;i<=floors;i++) {
          const z=base+(high-base)*i/floors;
          box(u,v+dir*.352,a*.993,.031,z-.46/H,z+.04/H,wall,stone);
        }
        box(u+s*a*.463,v+dir*.353,a*.128,.073,base,high+.011,glass,steel,2.35);
        box(u-s*a*.812,v+dir*.356,a*.094,.127,base,high-.024,wall,alloy,1.81);
      }
      box(u-s*a*.39,v-.053,.29*a,.15,high,high+.066,steel,stone);
      plant(u+s*.312*a,v+.029,.308*a,.128,high,high+.049);
      box(u,v,.993*a,.365,high,high+.009,stone);
    });
    const u=.834*s;
    box(u,-.053,.097,.323,base,.678,glass,alloy,2.17);
    box(u,.024,.115,.21,.668,.696,alloy,wall);
    // 门厅玻璃上方的导向带与顶层机房。为入口和急诊车道留出前场。
    box(-.082,.77,.33,.018,5.23/H,6.35/H,0x47726f,alloy);
    for (const u of [-.71,.74]) {
      box(u,.794,.166,.088,0,.29/H,0xaaa99f);
      box(u,.794,.157,.078,.284/H,.6/H,0x638459);
    }
  }

  // 教学楼保留院系分栋，在主入口增加通廊、百叶外墙和楼梯间。
  function faculty({box,plant,stair,rod},spec) {
    const wall=spec.color||0xcfc4aa;
    stair(0,.826,.246,.155,.059);
    box(0,-.166,.95,.513,0,.893,wall,0xbcb7ae,1.57);
    for (const s of [-1,1]) {
      box(s*.793,-.086,.173,.758,0,.92,wall,stone,1.47);
      box(s*.686,.281,.057,.442,0,.936,jade,steel,2.53);
      plant(.427*s,-.13,.124,.237,.89,.98);
    }
    each(17,(_,t)=>box(-.59+t*1.254,.376,.009,.087,.168,.902,stone));
    box(0,.419,.219,.249,.05,.69,glass,alloy,7.26);
    box(0,.643,.307,.194,.225,.259,steel,ivory);
    for (const u of [-.258,-.108,.108,.258]) rod([u,.768,0],[u,.768,.229],.395,stone);
    box(0,-.149,.183,.377,.884,.999,0xa5a8a0,stone);
  }

  // 黄花岗的纪念堂和烈士陵园的纪念碑共用台基。
  function remembrance(F,{obelisk}) {
    const {b,box,stair,poly}=F,stone=0xccc7b8,granite=0xa19e92,white=0xe3dfd5;
    stair(0,.811,.739,.177,.128,12);
    box(0,-.134,.88,.803,0,.129,granite,stone);
    const step=(y,w,d,r,k,h)=>b.loft(poly([[-w,y-d],[w,y-d],[w,y+d],[-w,y+d]],k),
      poly([[-w*r,y-d*r],[w*r,y-d*r],[w*r,y+d*r],[-w*r,y+d*r]],h),stone,white);
    if(obelisk){
      step(0,.389,.448,.7,.129,.266);step(0,.165,.21,.742,.266,.965);
      box(0,0,.14,.169,.965,.995,granite,stone);
      box(0,.199,.041,.008,.302,.769,0xa77f55);
    }else{
      each(7,(i,t)=>box((i-3)*.243,-.423,.06,.223,.129,.392,granite,stone));
      box(0,-.423,.825,.265,.389,.461,stone,white);
      each(6,(i,t)=>box(0,-.423,.52-t*.438,.157,.461+.048*i,.51+.048*i,stone,white));
      step(-.423,.082,.133,.77,.748,.901);
      F.rod([-.014,-.423,.85],[-.043,-.423,.987],.55,0xa8a997);
      step(.309,.282,.203,.682,.129,.223);
      box(0,.309,.14,.146,.22,.377,granite,stone);
    }
  }

  const forms={bowl,exhibition,medical,faculty,remembrance};
  const supports=site=>!!site.architecture && typeof forms[site.architecture.shape]==='function';
  function build(b,plot,site) {
    const spec=site.architecture;
    forms[spec.shape](frame(b,plot),spec);
  }
  api.Architecture={supports,build};
})(window.CM.NativeMap);
