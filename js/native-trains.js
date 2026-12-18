'use strict';
// 车站大厅、雨棚与站台由楼群模型共用。
(function (api) {
  const {Mesh}=api;
  const concrete=0xadaeaa,edge=0xc9c8bf,steel=0x626b70,glass=0x718e99,roof=0xbec4c3;
  function frame(b,x,y,angle) {
    const c=Math.cos(angle),s=Math.sin(angle);
    const p=(u,v,h)=>[x+u*c-v*s,y+u*s+v*c,h];
    const box=(u,v,z,w,d,h,col,cap=col,style=0)=>{
      const [a,t]=p(u,v,z);b.box(a,t,z,w,d,h,col,angle,cap,style);
    };
    return {p,box};
  }
  // 牌匾、雨棚和门厅共用限界，小站与受站口挤压后的站房也不越出红线。
  function hallSize({w,d,top},{hall,sign}){
    const old=hall==='clock',flower=hall==='canopy';
    const H=Math.min(top*(old?.835:1),old?35:43),K=Math.min(1,H/35,d/60,w/134);
    const front=d*(flower?.218:.391),eave=Math.min(4,d*.08);
    const width=Math.min(w*.326,old?48:68,(sign?.length||4)*H*.34);
    const height=Math.min(H*.183,width*.218);
    return {H,K,front,eave,width,height,old,flower,
      v:flower?d*.439:front+(old?5.87*K:Math.min(1.24,d*.085)),z:H*(old?1.06:flower?.287:.742)};
  }
  // 折板候车厅。外花瓣由柱脚张开至挑檐，屋面的内花瓣与两条采光带交错。
  function canopy(b,p,box,w,d,H){
    const pearl=0xe2e1d9,alloy=0xb7c7c9;
    box(0,0,0,w*.925,d*.412,H*.75,0x456978,glass,7.35);
    for(const side of [1,-1]){
      const point=(t,v,h)=>p(t*w,v*side*d,h*H);
      for(const [count,rise,fall] of [[15,.086,.199],[12,0,.088]]){
        for(let i=0;i<count;i++){
          const leaf=(k,t)=>point((i+.5+k*.5)/count*.94-.47,rise+t*(fall-rise),
            .778+.117*(1-Math.abs(k))+.029*Math.cos(Math.PI*t));
          for(const s of [-1,1]){
            b.quad(leaf(0,0),leaf(s,0),leaf(s,1),leaf(0,1),s<0?pearl:alloy,6.18);
            b.beam(leaf(s,0),leaf(s,1),.17,edge,4);
          }
          const light=(s,t)=>{const a=leaf(s*.258,t);return Mesh.up(a,1.37);};
          b.quad(light(-1,.12),light(1,.12),light(1,.89),light(-1,.89),glass,7.18);
        }
      }
      for(let i=0;i<25;i++){
        const t=(i-12)/25,n=1-Math.abs(2*t)**4;
        const petal=(a,k)=>{
          const flare=Math.sin(a*Math.PI*.5),u=t*.982+k*(.002+.017*flare);
          return point(u,.258+.229*a*a*(.49+.51*n),.047+a*(.762+.112*n)+
            (.067-.084*Math.abs(k))*flare);
        };
        for(let j=0;j<6;j++){
          const a=j/6,c=(j+1)/6;
          for(const s of [-1,1]){
            b.quad(petal(a,0),petal(a,s),petal(c,s),petal(c,0),s<0?pearl:0xc8c8c2,6.23);
            b.beam(petal(a,s),petal(c,s),.128,pearl,4);
          }
          b.beam(petal(a,0),petal(c,0),.14,edge,4);
        }
        b.beam(petal(.49,0),point(t*.94,.172,.804),.51,pearl,5);
        b.beam(point(t*.982,.258,0),petal(.37,0),.68,concrete,7,.43);
        b.beam(point(t*.94,.209,0),point(t*.94,.209,.751),.285,alloy,5);
      }
      for(let j=-1;j<=1;j++)
        box(j*w*.285,side*d*.31,H*.176,w*.281,d*.236,H*.026,steel,pearl,5.33);
    }
  }
  function terminal(b,plot,h) {
    const {x,y,w,d,angle}=plot,{p,box}=frame(b,x,y,angle);
    const size=hallSize(plot,h),{H,K,front,eave,old,flower}=size;
    if (flower) {
      box(0,0,0,w*.99,d*.988,1.1,concrete,edge);
      canopy(b,p,box,w,d,H);
      box(0,d*.424,H*.198,size.width*1.06,d*.024,H*.187,steel,roof);
      return;
    }
    // 正面朝向广场，站场侧的出站层及上跨连廊伸入站房。低翼、柱廊与中央门厅分开。
    const cream=old?0xd3cbb7:0xb8c0c2,panel=old?0xb9b3a1:0x8a969c;
    box(0,0,0,w*.99,d*.988,1.1,concrete,edge);
    const back=-d*.493;
    box(0,back+d*.235,1,w*.965,d*.47,H*.57,panel,0xc0bfb5,1.28);
    for (const side of [-1,1]) {
      const span=w*.241,u=side*w*.362;
      box(u,d*.07,1,span,d*.585,H*.48,cream,0xb6b5aa,old?1.35:2.26);
      for (let j=0;j<3;j++) {
        box(u,d*.368,H*(.12+j*.159),span,1.35,.88,cream);
        box(u+side*(j-1)*span*.22,d*.02,H*.48+1,span*.12,Math.min(d*.28,11),1.6,0x97a2a2,0xa5a9a9);
      }
      for (let k=0;k<10;k++) box(u+(k-4.5)*span*.093,d*.137,H*.48+1.1,span*.008,d*.34,.37,0xcecec6);
    }
    const L=w*.46;
    if (old) {
      for(const j of [-1,0,1])box(j*size.width*.32,front+5*K,H*.673,.41*K,.45*K,H*.411,steel);
      box(0,front+5*K,H*.992,size.width,.48*K,.44,steel);
      box(0,.048*d,1,L,d*.673,H*.67,0xcac1a9,0xbdb9ab,1.54);
      box(0,front,H*.12,L*.956,K,H*.52,0x456571,glass,2.11);
      for(let i=-11;i<=11;i++) box(L*.042*i,front+K,1,1.38*K,3*K,H*.64,0xdcd6c4);
      box(0,front,H*.65,L*1.012,6*K,H*.089,cream);
      box(0,0,H*.67+1,L*1.015,d*.83,1.06,0xb9b5ab,0xceccc1);
      for(let j=-4;j<=4;j++) {
        box(j*L*.107,-d*.072,H*.67+2,3.7*K,d*.40,1.14,steel,glass);
        box(j*L*.107,-d*.072,H*.67+3.15,.28*K,d*.40,.11,edge);
      }
      const z=H*.759,v=front+2.1*K;
      box(0,v,H*.28,21*K,6*K,H*.645,0xc5bfad,0xe5e0ce);
      box(0,v,z+H*.158,24*K,7*K,1.28*K,0xcacabb,0xe4ded1);
      const clock=(u,r,y)=>p(u*K,v+y*K,z+r*K);
      b.beam(clock(0,0,3.04),clock(0,0,3.37),5*K,0x454742,36);
      b.beam(clock(0,0,3.37),clock(0,0,3.54),4.55*K,0xece5d1,36);
      for(let i=0;i<12;i++) {
        const a=i*Math.PI/6,mark=r=>clock(r*Math.sin(a),r*Math.cos(a),3.66);
        b.beam(mark(3.5),mark(4.23),.14*K,0x413e35,4);
      }
      for(const [u,dz] of [[2.1,1.75],[-3.27,1.59]]) b.beam(clock(0,0,3.8),clock(u,dz,3.8),.23*K,0x282c2f,5);
    } else {
      // 曲面幕墙、水平遮阳板与分跨的金属屋面。
      const depth=size.v-front;
      box(0,front-depth*.76,size.z-size.height*.52,size.width*1.08,depth*3.26,size.height*1.04,0xc2cdce,edge);
      const n=28;
      const facade=(i,z,delta=0)=>p((i/n-.5)*L*1.11,front-d*.18*(2*i/n-1)**2+delta,z);
      for(let j=0;j<n;j++) {
        const h0=H*(.83+.085*Math.sin(Math.PI*j/n)),h1=H*(.83+.085*Math.sin(Math.PI*(j+1)/n));
        const q=facade(j,0),r=facade(j+1,0);
        b.quad(q,r,facade(j+1,h1),facade(j,h0),0x577b8b,2.23,j*L/n);
        b.beam(q,facade(j,h0),.56,0xb1c1c6,5);
        for(let z=5;z<h0;z+=5.9)b.beam(facade(j,z,.45),facade(j+1,z,.45),.4,0xb3bcbe,4);
        const base=(i,z)=>p((i/n-.5)*L*1.11,back,z);
        const cap=j%5===2?0x839ea6:j%5===1?0xc6cccc:0xbdc5c5;
        const spans=w>208 && d>=53?8:1;
        const vault=(i,z,t)=>{
          const q=Mesh.step(facade(i,z,eave),base(i,z),t);
          return Mesh.up(q,spans>1?Math.sin(t*Math.PI)*H*.071:0);
        };
        for(let k=0;k<spans;k++){
          const a=k/spans,c=(k+1)/spans;
          const l=vault(j,h0,a),r=vault(j,h0,c);
          b.quad(l,vault(j+1,h1,a),vault(j+1,h1,c),r,cap,j%5===2?7.18:6.21);
          b.beam(l,r,.27,0xe1e2db,5);
          if(spans>1 && (j===0 || j===n-1)){
            const i=j?j+1:0,z=j?h1:h0;
            const bottom=t=>Mesh.step(facade(i,0,eave),base(i,0),t);
            b.quad(vault(i,z,a),vault(i,z,c),bottom(c),bottom(a),glass,7.27);
          }
        }
        b.quad(facade(j,h0-2,eave),facade(j+1,h1-2,eave),facade(j+1,h1,eave),facade(j,h0,eave),edge,5.16);
        b.quad(base(j,0),base(j+1,0),base(j+1,h1),base(j,h0),panel,2.19);
        if (spans===1 && (j===0||j===n-1)) {
          const i=j===0?0:n,z=i?h1:h0;
          b.quad(base(i,0),facade(i,0),facade(i,z),base(i,z),glass,2.24);
        }
      }
    }
    for (let i=-8;i<=8;i++) {
      const u=i*w*.047;
      box(u,d*.422,1,1.12,1.12,6.6,0xacaeaa);
      box(u,d*.422,7.55,w*.045,d*.117,.68,0x868f91,i%3===0?0x879da1:0xc1cacc);
    }
  }

  // 正式图按站侧可用的连续区间合批。站台、雨棚和候车廊共用同一组米制轮廓。
  function platformRows(b,site) {
    const platform=site.station?.platform;
    if (!platform) return;
    for (const row of platform.rows) {
      if (api.Estate.blocked(site,api.Estate.footprint(row))) continue;
      const [x,y,w,d,a]=row,{box}=frame(b,x,y,a*Math.PI/180);
      box(0,0,0,w,d,1.24,0x838788,0xb7b4a6);
      box(0,-d*.37,1.25,w,.48,.04,0xe4be66);
      const n=Math.ceil(w/12);
      for(let i=0;i<n;i++) {
        const u=w*((i+.5)/n-.5);
        box(u,.4,1.24,.58,.64,5.22,steel);
        box(u,.25,6.3,.62,d*.82,.42,steel);
        box(u,0,6.7,w/n,d,.48,0xa6aaab,i%4?0xb5baba:0xc2c7c3);
      }
      box(0,0,7.19,w,.83,.18,0x79878e);
    }
    for (const row of platform.links) {
      if (api.Estate.blocked(site,api.Estate.footprint(row))) continue;
      const [x,y,w,d,a]=row,{box}=frame(b,x,y,a*Math.PI/180);
      box(0,0,1.16,w,d,.5,concrete);
      box(0,0,1.66,w-.6,d,4.85,glass,0xb9c4c4,2.34);
      box(0,0,6.51,w,d,.65,0xa6aeb2,edge);
    }
  }
  api.Rail={terminal,platformRows};
})(window.CM.NativeMap);
