'use strict';
// 复用车站场景的实例批和剖切层。车站设计器与主图地下近景使用同一套站房、站台和通道。
(function(CM){
  const V=CM.HubView={}, H=CM.HubLinks, local=H.local, PI=Math.PI;
  const axes=(o,a)=>({...o,c:Math.cos(a),s:Math.sin(a)});
  const edge='#607e94',glass='#72bccb',gold='#e7a34a',ink='#254766',teal='#108878',base='#dadfe6',brick='#a95740';
  V.bounds=({q,r,roof},push)=>{
    for(const a of [-1,1])for(const b of [-1,1]){
      const v=local(q,q.w*.53*a,q.d*.53*b);
      push(v.x,v.y,Math.max(...q.levels)+1);push(v.x,v.y,Math.min(...q.levels));
    }
    for(const a of q.wings||[])for(const v of corners(a,a.w,a.d)){
      push(v.x,v.y,q.upper+1);push(v.x,v.y,a.floor);
    }
    if(roof&&q.t)for(const a of q.t.parts){
      if(!['pier','tower'].includes(a[0]))continue;
      for(const i of a[0]==='pier'?[1,3]:[1]){
        const u=local(q.origin,a[i],a[i+1]);
        push(u.x,u.y,q.upper+1);
      }
    }
    push(r.mid.x,r.mid.y,r.level);
  };
  function corners(o,w,d){
    return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>local(o,x*w/2,y*d/2));
  }
  const align=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
  // 轨道和站台，只绘制与站房对应的进站段。尽头式站房后侧截断，侧站房沿外墙平行布置。
  function trackway(q,i){
    const cross=q.form==='cross'&&i===1;
    const length=cross?q.d*1.35:q.end?q.w*.66:q.w;
    const center=local(q,q.end?-q.w*.17:0,q.side?q.d*(q.form==='western'?-.18:.18):0);
    const axis=axes(center,q.angle+(cross?(q.site.crossAngle??90)*PI/180:0));
    const depth=cross?q.w*.44:q.d*(q.side?.56:.88),n=cross?4:q.bays;
    return {axis,n,length,step:depth/n,depth};
  }
  V.solid=({q,r,l,built,roof,linkOnly},p,{box,beam,visible,gap,low,level})=>{
    const air=q.form==='air',room=q.room,halo=air?teal:'#2e6eac',trim=built?teal:gold;
    // 总览剖开上盖，半透明楼板让地下地铁站和连廊仍然可见。选层后恢复实体。
    const cut=level==null&&!roof&&gap<13;
    const block=(a,x,y,z,w,d,h,color,alpha=1,shape)=>box(a,x,y,z,w*.5,d*.5,h,color,null,z,cut&&w*d>560&&z>p.hall*gap+1?Math.min(alpha,.24):alpha,false,shape);
    const post=(a,x,y,z,rad,h,col)=>block(a,x,y,z,rad*2,rad*2,h,col,1,'round');
    function rail(f,i){
      if(!visible(f))return;
      const {axis:a,n,step,length:L,depth}=trackway(q,i),z=f*gap;
      block(a,0,0,z-1.5,L,depth,.85,edge);
      for(let j=0;j<n;j++){
        const y=step*(j+.5-n/2),w=Math.max(3,step-10);
        block(a,0,y,z-.45,L-2,w,.5,base);
        for(const sign of [-1,1]){
          block(a,0,y+sign*(w/2-.5),z+.06,L-3,.5,.07,gold);
          const ty=y+sign*(w+4.8)/2;
          block(a,0,ty,z-.63,L,3.5,.15,'#3e5568');
          if(!low)for(const k of [-.78,.78])block(a,0,ty+k,z-.47,L,.13,.18,'#a5b7c6');
        }
        if(!low||j%2===0)for(const x of [-.32,0,.32]){
          post(a,L*x,y,z,.6,5.5,edge);
          block(a,L*x,y,z+5.25,15,w*.82,.28,'#98afbf');
          block(a,L*x,y,z+3.7,1.2,3.6,1.15,ink);
        }
        // 跨线厅到站台的梯段。各站台沿轨落梯，桥式候车厅限定在中间联络桥下。
        if(level==null&&f!==room.floor&&(!q.end||q.form==='grand')&&!q.site.flank){
          const from=f*gap+.2,to=room.floor*gap+.45;
          const dist=Math.min(L*.24,Math.abs(from-to)*1.42);
          const side=j%2?1:-1;
          const run=local(a,side*dist,y),landing=local(a,0,y);
          beam([run.x,run.y,from],[landing.x,landing.y,to],Math.min(w*.8,3.5),ink,null,to);
          block(a,0,y,to-.45,5.2,Math.min(w,4),.52,base);
          block(a,side*dist,y,from,2,Math.min(w,3.8),.22,teal);
        }
        if(q.end)block(a,L/2-1,y,z-.6,1.5,step,1.3,edge);
      }
      if(f>0)for(let i=-1;i<=1;i++)for(const k of [-1,1])
        block(a,L*i*.37,depth*k*.36,level==null?0:z-2,2.3,3.2,level==null?z-1:1.5,edge);
    }
    if(!linkOnly)q.tracks?.forEach(rail);
    function hall(a,f,upper){
      if(!visible(f))return;
      const z=f*gap+.25,w=a.w,d=a.d;
      const round=['disc','oval','western'].includes(q.form)||['round','saucer'].includes(q.style);
      const shape=round?'round':undefined;
      const shell=q.form==='marunouchi'?brick:edge;
      const height=f===q.upper||!air?6.7:5.9;
      const size=round?.74:1, L=w*size,B=d*size;
      // 立体总览中的大跨度楼板沿中央通道剖开，不在地铁站上方叠加多层玻璃。
      const opening=cut&&!round&&w>100&&d>74;
      const slab=(x,y,L,B)=>{
        const color=upper?'#e1e8ec':'#d1e3e5';
        box(a,x,y,z-.78,L/2,B/2,.8,edge,null,z-.8,1,false,shape);
        box(a,x,y,z+.04,L/2-.15,B/2-.15,.15,color,null,z,1,false,shape);
      };
      if(opening){
        for(const sign of [-1,1])slab(w*sign*.34,0,w*.32,d);
        slab(0,-d*.42,w*.36,d*.16);
        // 透视保留中央地板与接驳横廊。接驳口有落脚面，俯视时仍可透过中庭看见地铁。
        box(a,0,d*.08,z-.57,w*.18,d*.42,.72,'#bad9df',null,z,.18);
        const side=q.side&&q.form!=='western'?-1:1;
        block(a,0,side*d*.32,z+.18,w*.38,8,.28,'#d7e4e4',.89);
        block(a,0,side*d*.16,z+.18,7,d*.32,.28,'#d7e4e4',.89);
        for(const j of [-1,1])block(a,0,side*d*.32+j*3.83,z+.47,w*.36,.28,.27,teal);
      }else slab(0,0,w,d);
      block(a,0,0,z+.2,L*.92,Math.min(8,B*.17),.07,'#faf7eb');
      const n=Math.min(low?14:24,Math.max(4,Math.ceil(L/19)));
      for(const side of [-1,1]){
        block(a,0,side*(B*.5-1),z+.1,L-2,1,height,glass,.28);
        block(a,0,side*(B*.5-1),z+height,L,1.8,.48,shell);
        for(let j=0;j<=n;j++){
          const x=(j/n-.5)*(L-3);
          post(a,x,side*(B/2-1),z,.6,height,shell);
          if(!low||j%2===0)post(a,x,side*B*.245,z,.49,height-.25,'#97abb7');
        }
      }
      // 办票岛、行李设备和候车座椅。安检线只作公共区边界。
      for(const k of [-1,1]){
        const x=k*L*(opening?.33:.23);
        if(air&&!upper&&q.levels.length>1){
          block(a,x,-B*.224,z+.3,L*.23,B*.133,.77,'#556b79');
          block(a,x,-B*.224,z+1.08,L*.207,B*.091,.09,'#9caeb9');
          if(!low)for(let j=-2;j<=2;j++)block(a,x+j*2.45,-B*.17,z+1.2,1.2,.75,.58,j%2?gold:ink);
        }else{
          const count=Math.max(2,Math.min(low?8:13,Math.floor(L/18)));
          for(let j=0;j<count;j++){
            const u=x+(j-(count-1)/2)*Math.min(6,L*.29/count);
            block(a,u,-B*.18,z+.26,Math.min(4,L*.23/count),air?B*.16:2.6,1.4,halo);
            block(a,u,-B*.18,z+1.66,Math.min(4,L*.23/count),air?B*.16:2.8,.18,'#f3efe1');
            block(a,u,-B*.16,z+1.95,1.3,.52,.86,ink);
            if(air){
              block(a,u,-B*.106,z+2.69,2.5,1,1.27,j%3===0?gold:ink);
              if(!low)for(let row=0;row<3;row++){
                const y=-B*.095+row*1.6;
                block(a,u,y,z+.2,3.6,.22,.81,edge);
                post(a,u+1.8,y,z+.21,.19,1,ink);
              }
            }
          }
          block(a,x,-B*.14,z+3.9,L*.23,.58,1.6,ink);
        }
        // 站厅内的票务岛、导视板、双排座椅与等候旅客。
        const gates=Math.max(3,Math.min(low?7:12,Math.floor(L/20)));
        for(let j=0;j<gates;j++){
          const u=x+(j-gates*.5)*Math.min(2.4,L*.26/gates);
          block(a,u,-B*.34,z+.2,1.05,3.7,1.45,ink);
          block(a,u,-B*.34,z+1.7,.85,2.2,.14,j%3===0?gold:glass);
        }
        if(!low||L>180){
          const count=low?7:18;
          for(let j=0;j<count;j++){
            const u=x+Math.sin(j*4.6)*L*.101,v=(j*17%11-5)*Math.min(B*.023,2.4);
            block(a,u,v,z+.24,.83,.73,1.35,[ink,gold,brick,teal,edge][j%5]);
            post(a,u,v,z+1.59,.34,.58,'#deb997');
            if(j%3===1)block(a,u+.62,v,z+.23,.41,.63,.86,ink);
          }
        }
        for(const j of [-1,0,1]){
          const u=x+j*Math.min(7,L*.055);
          block(a,u,B*.19,z+.35,Math.min(L*.046,5.6),2,.78,'#7196aa');
          if(!low)block(a,u,B*.19,z+1.1,Math.min(L*.046,5.6),.28,.89,ink);
        }
      }
      if(air||w>155&&B>66){
        // 安检外沿、服务岛、自动售票与大厅两侧的商铺。中庭开口保留地铁视线。
        const interval=Math.min(24,L*.126),desk=Math.min(14,B*.128);
        for(const side of [-1,1]){
          for(let i=0;i<3;i++){
            const x=side*(opening?L*.306+interval*i:interval*(i+.65));
            const y=B*.373;
            block(a,x,y,z+.25,interval*.79,desk,3.7,i%2?'#729bab':'#94b2be');
            block(a,x,y-desk*.54,z+3.26,interval*.78,1.6,1.25,i===1?gold:halo);
            block(a,x,y,z+4.54,interval*.81,desk+1,.46,'#f1f3ef');
            if(!low)for(const k of [-1,0,1])block(a,x+k*interval*.23,y-desk*.516,z+.3,interval*.17,.6,2.7,ink);
          }
          const x=side*(opening?.253:.085)*L;
          block(a,x,B*.123,z+.25,Math.min(L*.098,15),5.2,1.45,halo);
          block(a,x,B*.123,z+1.7,Math.min(L*.098,15),5.2,.29,'#fff5de');
          for(const g of [-1,1])post(a,x+g*3,B*.123,z+1.9,.21,2.7,edge);
          block(a,x,B*.123,z+4.6,8.2,1.2,2.1,ink);
          for(const k of [-1,0,1])block(a,x+k*2,B*.123+.62,z+5.5,1,.18,.59,k===0?gold:'#d7fbff');
          if(!low){
            for(let j=-3;j<=3;j++){
              const y=B*j*.1,x=side*L*.446;
              block(a,x,y,z+.18,5.8,3,.78,'#aec1be');
              for(const k of [-1,1])post(a,x+k*1.34,y,z+.95,1.26,1.68,k<0?'#64997a':'#4d856b');
            }
          }
        }
        for(let j=-3;j<=3;j++){
          if(opening&&Math.abs(j)<2)continue;
          const x=j*L*.115;
          block(a,x,-B*.08,z+.18,Math.min(22,L*.107),2.4,.48,'#b5c7ca');
          for(const k of [-1,1])block(a,x+k*3,-B*.08,z+.68,.48,1,3.9,edge);
          block(a,x,-B*.08,z+4.6,10,1,2.1,ink);
          block(a,x,-B*.08+.57,z+5.4,6,.28,.47,gold);
        }
      }
      if(q.form==='marunouchi'&&visible(0)){
        // 丸之内侧与八重洲侧之间的横向公共通路。
        for(const k of [-1,0,1]){
          const u=k*w*.35;
          block(a,u,q.d*.32,z-.22,16,q.d*.68,.44,base);
          for(const side of [-1,1])block(a,u+side*7,q.d*.32,z,.7,q.d*.68,1.4,glass);
        }
        block(a,0,q.d*.705,z-.25,w*.89,25,.53,base);
        for(let i=-6;i<=6;i++)block(a,i*w*.061,q.d*.705,z+.29,7.6,2.5,2,halo);
      }
      if(q.form==='grand'){
        post(a,0,0,z,6,2,ink);post(a,0,0,z+2,1.4,3,gold);post(a,0,0,z+5,2.2,2.7,'#f6d590');
      }
      if(q.form==='marunouchi'){
        for(const k of [-1,0,1]){
          const x=k*w*.39;
          block(a,x,-B*.42,z,30,16,9,brick);block(a,x,-B*.51,z+.1,11,5,6,ink);
          post(a,x,-B*.42,z+9,11,2,'#465e70');post(a,x,-B*.42,z+11,7,3.5,edge);
          if(!low)for(const j of [-2,-1,0,1,2])block(a,x+j*4,-B*.42-8.3,z+6,1.6,1,2,'#dfdbc9');
        }
      }
      if(!upper&&q.upper!=null&&q.upper!==f&&level==null){
        for(const k of [-1,1]){
          const x=k*L*.39;
          const u=local(a,x,cut?-B*.1:0),v=local(a,x,cut?-B*.31:12);
          beam([u.x,u.y,z+.5],[v.x,v.y,q.upper*gap+.65],4.7,edge,null,z+2);
        }
      }
      if(!roof||air&&!upper&&q.levels.length>1)return;
      const top=z+height;
      if(round){
        for(let i=0;i<5;i++)block(a,0,0,top+i*.98,w*(1-i*.157),d*(1-i*.157),1.12,i===4?glass:base,.93,'round');
      }else{
        const n=low?11:23;
        const profile=q.form==='wing'?'gull':q.style||(['shed','vault','marunouchi'].includes(q.form)?'arch':'wave');
        for(let i=0;i<n;i++){
          const u=(i+.5)/n-.5;
          const rise=profile==='gull'?Math.abs(u)*12:profile==='arch'?7*Math.sqrt(1-4*u*u):profile==='wave'?2+Math.cos(4*u*PI)*1.8:0;
          if(q.form==='atrium'&&Math.abs(u)<.087)continue;
          block(a,0,u*d,top+rise,w+2,d/n+.32,1.1,i%5===2?glass:'#e9eef6',.95);
        }
      }
      if(q.form==='gate'){
        for(const k of [-1,1])block(a,k*26,-B*.46,top,18,16,17,brick);
        block(a,0,-B*.46,top+16,81,22,3,ink);block(a,0,-B*.46,top+19,56,18,3,edge);
      }
    }
    if(!linkOnly){
    // 航站楼采用本图对应年份的主楼和指廊。只在外观模式展开空侧，避免盖住接驳口。
    if(air&&roof&&visible(q.upper)&&q.t){
      const z=q.upper*gap;
      for(const a of q.t.parts){
        if(a[0]==='pier'){
          const u=local(q.origin,a[1],a[2]),v=local(q.origin,a[3],a[4]);
          const A=axes({x:(u.x+v.x)/2,y:(u.y+v.y)/2},align(u,v)),len=Math.hypot(v.x-u.x,v.y-u.y);
          const w=a[5];
          block(A,0,0,z-1.8,len,w,4.7,glass,.65);
          block(A,0,0,z+2.9,len+2,w+1,1.6,base);
          if(!low)for(let x=30;x<len;x+=61)for(const sign of [-1,1]){
            if(!a[7]?.includes(sign<0?'l':'r'))continue;
            block(A,x-len/2,sign*(w*.5+7),z,5,16,3.4,edge);
          }
        }
        if(a[0]==='round'&&a!==q.body&&a[3]<100){
          const b=axes(local(q.origin,a[1],a[2]),q.angle);
          post(b,0,0,z-1.8,a[3],6,glass);post(b,0,0,z+4.2,a[3],1.3,base);
        }
        if(a[0]==='tower'){
          const b=axes(local(q.origin,a[1],a[2]),q.angle);
          post(b,0,0,0,5,a[3],edge);post(b,0,0,a[3],11,7,ink);
        }
      }
    }
    // 弧形楼板、环形中庭和与指廊相接的中央大厅共用分段轴线。
    function wing(a,f){
      if(!visible(f))return;
      const z=f*gap,w=a.w,d=a.d,shape=a.round?'round':undefined;
      block(a,0,0,z-.44,w,d,.78,base,1,shape);
      if(a.round){
        for(let i=0;i<14;i++){
          const b=i*PI/7;
          post(a,Math.cos(b)*w*.33,Math.sin(b)*d*.33,z,1.45,6,edge);
          const u=axes(local(a,Math.cos(b)*w*.245,Math.sin(b)*d*.245),a.angle+b);
          block(u,0,0,z+.34,6,23,1.3,teal);
        }
      }else{
        for(const side of [-1,1]){
          block(a,0,side*(d/2-.6),z+.34,w,.78,5.7,glass,.36);
          block(a,0,side*(d/2-.6),z+6,w,1,.56,edge);
          post(a,-w*.49,side*d*.41,z,.6,6,edge);
        }
        for(const k of [-1,1]){
          block(a,k*w*.22,-d*.21,z+.34,w*.31,2.5,1.5,teal);
          block(a,k*w*.22,-d*.21,z+1.84,w*.31,2.5,.24,base);
          block(a,k*w*.22,d*.31,z+.34,w*.22,1.85,.8,ink);
        }
      }
      if(roof&&f===q.upper)block(a,0,0,z+6.4,w+.6,d,1.15,base,1,shape);
    }
    for(const a of q.wings||[]){
      for(const f of q.levels){
        if(cut&&f>room.floor&&!a.round)continue;
        if(a.round&&f!==0&&!roof)continue;
        wing(a,f);
      }
    }
    if(!q.curved)hall(room,room.floor,false);
    if(q.annex)hall(q.annex,room.floor,false);
    if(air&&!q.curved&&room.floor<0&&q.levels.includes(0)&&!cut)wing(room,0);
    if(air&&!q.curved&&q.upper!==room.floor){
      if(cut){
        const ledge=axes(local(room,0,-room.d*.34),room.angle);
        hall({...ledge,w:room.w,d:room.d*.32},q.upper,true);
      }else hall(room,q.upper,true);
    }
    if(!air&&q.levels.includes(0)&&room.floor!==0&&!q.tracks.includes(0)&&visible(0)){
      block(q,0,0,-.7,q.w*.36,q.d*.96,.8,base);
      for(const k of [-1,1])block(q,k*q.w*.14,0,.1,3,q.d*.83,3,glass,.35);
    }
    if(q.tracks?.[0]<-2)for(let f=-2;f>q.tracks[0];f--)if(visible(f)){
      block(q,0,0,f*gap,q.w*.81,q.d*.78,.59,base);
      for(let i=-6;i<=6;i++)block(q,i*10,0,f*gap+.6,4,9,2.8,edge);
    }
    }
    if(!r)return;
    const z=r.level*gap+.55;
    if(visible(r.level)){
      let start={x:0,y:0};
      for(const stop of [r.mid,r.end]){
        const pos=axes({x:(start.x+stop.x)/2,y:(start.y+stop.y)/2},align(start,stop));
        const len=Math.hypot(stop.x-start.x,stop.y-start.y);
        block(pos,0,0,z-.6,len+.4,7,.66,edge);
        block(pos,0,0,z+.1,len,5.8,.09,'#e2ecee');
        for(const side of [-1,1]){
          block(pos,0,side*3.22,z,len,.39,2.55,glass,.52);
          block(pos,0,side*3.22,z+2.55,len,.42,.21,trim);
          if(l.belt&&len>10){
            block(pos,0,side*1.3,z+.22,len-10,2,.26,ink);
            block(pos,0,side*2.33,z+.5,len-10,.16,.9,trim);
          }
        }
        if(l.level>0&&level==null)for(let i=1;i<len/26;i++)post(pos,i*26-len/2,0,0,1.1,z-.5,edge);
        start=stop;
      }
    }
    for(const [pt,f] of [[{x:0,y:0},p.hall],[r.end,room.floor]]){
      if(!visible(f)&&!visible(r.level))continue;
      const a=axes(pt,align(pt,r.mid));
      const z2=f*gap+.6;
      if(f!==r.level&&level==null){
        const dy=z2-z,run=Math.min(Math.max(7,r.meters*.39),Math.abs(dy)*1.55);
        if(l.kit==='lift'){
          block(a,0,0,Math.min(z,z2),5,5,Math.abs(dy)+3.6,glass,.65);
          block(a,0,0,z2,4.7,4.7,3.3,trim);
        }else{
          beam([a.x,a.y,z2],[a.x+run*a.c,a.y+run*a.s,z],4.7,edge,null,z+1);
          const n=low?9:22;
          for(let j=0;j<n;j++)block(a,(j+.5)*run/n,0,z2-dy*(j+.5)/n,run/n,4.5,.36,j%2?base:'#9fbac6');
          if(l.kit==='escalator')for(const side of [-2.4,0,2.4]){
            const u=local(a,0,side),v=local(a,run,side);
            beam([u.x,u.y,z2+1.3],[v.x,v.y,z+1.3],.38,trim,null,z+2);
          }
        }
      }
      if(visible(f))block(a,0,0,z2-.38,9.4,8.4,.37,base);
      post(a,0,0,visible(f)?z2:z,3.5,.27,trim);
    }
  };


  V.plan=(ctx,{q},tf,level,section,dark)=>{
    const room=q.room,show=f=>level==null||level===f,point=tf.point;
    function fill(o,w,d,f,color,outline){
      const pts=corners(o,w,d).map(p=>point(p,f));
      ctx.beginPath();
      if(section){
        const xs=pts.map(p=>p[0]),left=Math.min(...xs);
        ctx.rect(left,pts[0][1]-9,Math.max(...xs)-left,10);
      }else{
        pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();
      }
      ctx.fillStyle=color;ctx.fill();
      if(outline){ctx.strokeStyle=outline;ctx.stroke();}
    }
    ctx.save();ctx.lineWidth=1.1;
    for(const f of q.levels){
      if(!show(f))continue;
      const i=q.tracks?.indexOf(f)??-1;
      if(i>=0){
        const {axis:a,step,n,length,depth}=trackway(q,i);
        fill(a,length,depth,f,'#57778b43',edge);
        if(!section)for(let k=0;k<n;k++){
          const center={...a,...local(a,0,step*(k+.5-n/2))};
          fill(center,length-2,step*.5,f,dark?'#667892':'#beced8',edge);
        }
      }
      for(const a of q.wings||[])fill(a,a.w,a.d,f,dark?'#28555fca':'#c7e9e9da',teal);
      if(q.annex&&f===room.floor)fill(q.annex,q.annex.w,q.annex.d,f,dark?'#28555fca':'#c7e9e9da',teal);
      if(q.curved)continue;
      if(f===room.floor||f===q.upper||q.form==='air'&&f===0){
        fill(room,room.w,room.d,f,dark?'#28555fca':'#c7e9e9da',teal);
        if(!section)for(const sign of [-1,1]){
          const ctr={...room,...local(room,sign*room.w*.21,-room.d*.15)};
          fill(ctr,room.w*.26,room.d*.1,f,'#549fae');
        }
      }else if(i<0)fill(q,q.w*.45,q.d*.88,f,'#7293a665',edge);
    }
    ctx.restore();
  };
  V.overlay=(ctx,hub,p,tf,level,t,view,hits)=>{
    if(!hub)return;
    const {q,l,r,built}=hub, tint=r.legal?(built?teal:'#b46a21'):'#b9424c',point=tf.point;
    const all=level==null,visible=f=>all||f===level;
    const start={x:0,y:0},end=r.end;
    ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
    if(visible(r.level)){
      const path=[point(start,p.hall),point(start,r.level),point(r.mid,r.level),point(end,r.level),point(end,end.floor)];
      if(!all){path.pop();path.shift();}
      ctx.beginPath();path.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
      ctx.globalAlpha=view==='3d'?.68:1;
      ctx.strokeStyle='#f5ffff';ctx.lineWidth=6;ctx.stroke();
      ctx.strokeStyle=tint;ctx.lineWidth=3.5;if(!built)ctx.setLineDash([7,5]);ctx.stroke();
      ctx.globalAlpha=1;ctx.setLineDash([]);
      if(built&&!CM.Settings?.reducedMotion?.()){
        for(let i=0;i<6;i++){
          const k=((t/4900+i/6)%1)*(path.length-1),j=Math.floor(k),a=path[j],b=path[j+1];
          if(!a||!b)continue;
          ctx.beginPath();ctx.arc(a[0]+(b[0]-a[0])*(k-j),a[1]+(b[1]-a[1])*(k-j),2.4,0,PI*2);
          ctx.fillStyle='#fff';ctx.fill();ctx.lineWidth=1;ctx.stroke();
        }
      }
    }
    if((visible(end.floor)||visible(r.level))&&!hub.roof){
      const floor=visible(end.floor)?end.floor:r.level;
      const ports=q.ports.map(a=>point(a,floor));
      const crowded=ports.some(([x,y],i)=>i&&Math.hypot(x-ports[i-1][0],y-ports[i-1][1])<25);
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 12px system-ui';
      for(const [i,[x,y]] of ports.entries()){
        if(crowded&&i!==l.port)continue;
        ctx.beginPath();ctx.arc(x,y,i===l.port?12:10,0,PI*2);
        ctx.fillStyle=i===l.port?tint:ink;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();
        ctx.fillStyle='#fff';ctx.fillText(String(i+1),x,y);
        hits.push({x,y,port:i});
      }
      const [x,y]=ports[l.port];
      const title=H.name(q), w=Math.min(ctx.measureText(title).width+20,tf.w-24);
      const left=Math.max(12,Math.min(tf.w-w-12,x-w/2)),top=y<62||y>=tf.y&&y<tf.h-58?y+20:y-47;
      ctx.fillStyle=ink;ctx.beginPath();ctx.roundRect(left,top,w,24,7);ctx.fill();
      ctx.fillStyle='#fff';ctx.fillText(title,left+w/2,top+12,w-12);
    }
    ctx.restore();
  };
})(window.CM);
