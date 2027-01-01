'use strict';
// 实体几何由深度缓冲渲染。显卡不可用时以同一份图纸绘制各个部件的侧面和顶面。
// 选择楼层时仅保留该层，避免点到下层设施。几何坐标始终使用设计图的米制坐标。
(function(CM) {
  const hits = new WeakMap(), Tau = Math.PI*2;
  const tone = (hex,v) => {
    const n=parseInt(hex.slice(1),16);
    return 'rgb('+[n>>16,n>>8&255,n&255].map(x=>Math.round(v<0?x*(1+v):x+(255-x)*v)).join(',')+')';
  };
  function contains(poly,x,y) {
    let odd=false;
    for(let i=0,j=poly.length-1;i<poly.length;j=i++){
      const a=poly[i], b=poly[j];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])odd=!odd;
    }
    return odd;
  }
  function pick(ctx,x,y,touch=false){
    const list=hits.get(ctx);
    if(list)for(let j=list.length-1;j>=0;j--){
      const q=list[j]; if(contains(q.poly,x,y))return q.badge?{...q.obj,badge:true}:q.obj;
    }
    const solid=CM.StationScene?.pick(ctx,x,y);
    if(solid)return solid;
    // 手指与圆角标签擦边时也可选中，但优先保留实际点到的实体。
    if(touch&&list){
      let nearest=null,best=8;
      for(let j=list.length-1;j>=0&&list[j].badge;j--){
        const q=list[j],[a,,b]=q.poly;
        const d=Math.hypot(Math.max(0,a[0]-x,x-b[0]),Math.max(0,a[1]-y,y-b[1]));
        if(d<best){nearest={...q.obj,badge:true};best=d;}
      }
      return nearest;
    }
    return null;
  }
  function draw(ctx,state){
    const {layout:l,net,w,h,x,y,scale:s,yaw,pitch,selected,level,flow}=state;
    const D=CM.StationDesign, dark=document.documentElement.dataset.theme==='dark',gap=state.spacing||CM.StationCut.gap;
    const focus=state.focus,link=state.link;
    const dim=o=>level==null&&link&&focus&&o&&(
      o.kind==='platform'?!focus.has(l.platforms[o.i]?.lid):o.kind!=='transfer'&&!(o.kind==='facility'&&link.path?.ids.includes(o.i))
    );
    const en=CM.I18n?.get?.()==='en', tr=(cn,english)=>en?english:cn;
    const floor=f=>f===0?tr('地面','G'):D.label(f);
    const sin=Math.sin(yaw), cos=Math.cos(yaw), rise=Math.sin(pitch), flat=Math.cos(pitch);
    const project=(a,b,z)=>[x+(a*cos-b*sin)*s, y+((a*sin+b*cos)*rise-z*flat)*s];
    const active=o=>selected && o && selected.kind===o.kind && selected.i===o.i;
    const visible=f=>level==null||f===level;
    const gpu=!state.cpu&&CM.StationScene?.begin(ctx,state);
    const detailed=gpu?.building,low=gpu?.low??(w<550||h<320||l.platforms.length>4);
    // 与图纸共用实体站台列表。叠侧的两层只有一个选中项，共线只建一次模型。
    const decks=gpu&&!detailed&&gpu.decks||l.platforms.flatMap((p,i)=>D.decks(net,l,p).map(d=>({...d,i})));
    if(detailed)gpu.decks=decks;
    const pit=gpu?gpu.pit:CM.StationCut.cut(state);
    const labels=[], targets=[], polys=[], shades=new Map(),touch=[];
    const pal=D.palette(l,D.color(net,l.platforms[0]?.lid));
    const base=l.style?pal.roof:dark?'#546a83':'#d4e0ec', edge=l.style?pal.trim:dark?'#9cb9ce':'#7a9bb4', deck=l.style?pal.base:dark?'#9cb0c4':'#f0f5fa';
    const ink=dark?'#e1f0ff':'#173957', accent=dark?'#66ecda':'#0a9a87', track=dark?'#172537':'#34495e', gold='#ffc154';
    hits.set(ctx,targets);
    ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
    const poly=(points,col,stroke,weight=1)=>{
      ctx.beginPath();ctx.moveTo(...points[0]);
      for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
      if(points.length>2)ctx.closePath();
      if(col){ctx.fillStyle=col;ctx.fill();}
      if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=weight;ctx.stroke();}
    };
    const dot=(p,r,col)=>{ctx.fillStyle=col;ctx.beginPath();ctx.arc(...p,r,0,Tau);ctx.fill();};
    const at=(q,a,b,z)=>[q.x+q.c*a-q.s*b,q.y+q.s*a+q.c*b,z];
    const axis=(q,ang)=>({x:q.x,y:q.y,s:Math.sin(ang||0),c:Math.cos(ang||0)});
    const badge=(point,name,color,obj,priority,above=1)=>{
      if(dim(obj)||link&&level==null&&obj.kind!=='platform')return;
      labels.push({p:project(...point),name,color,obj,priority:priority+(active(obj)?10:0),above});
    };
    // 使用每层的局部遮挡顺序，柱、梯、轨道等细件只保留朝向观察者的两个立面和顶面。
    const box=(q,a,b,z,hl,hw,d,col,obj,order,alpha=1,important=false,shape)=>{
      if(gpu&&!gpu.building)return;
      if(dim(obj)){
        if(d<.28||shape==='round'||gpu?.car)return;
        col=dark?'#7790ab':'#9ab0c2';alpha=Math.min(alpha,.12);
      }
      if(gpu){gpu.box(q,a,b,z,hl,hw,d,col,obj,order,alpha,important,shape);return;}
      const A=at(q,a,b,z),cx=A[0],cy=A[1],p0=project(cx,cy,z+d);
      const margin=(hl+hw+d)*s+1;
      if(p0[0]<-margin||p0[0]>w+margin||p0[1]<-margin||p0[1]>h+margin)return;
      const u=(q.c*cos-q.s*sin)*s,v=(q.c*sin+q.s*cos)*s;
      const p=(i,j)=>[p0[0]+u*hl*i-v*hw*j,p0[1]+rise*(v*hl*i+u*hw*j)];
      const top=[p(-1,-1),p(1,-1),p(1,1),p(-1,1)];
      const side=(a,b)=>[a,b,[b[0],b[1]+d*flat*s],[a[0],a[1]+d*flat*s]];
      const depth=cx*sin+cy*cos;
      const sides=d*flat*s>.48 ? [side(top[v>0?1:0],top[v>0?2:3]),side(top[u>0?2:1],top[u>0?3:0])] : [];
      polys.push({top,sides,col,obj,alpha,important,order,depth});
    };
    const beam=(a,b,width,col,obj,order,alpha=1,important=true)=>{
      if(gpu&&!gpu.building)return;
      if(dim(obj)){if(width<1)return;alpha=.1;col=dark?'#7990a7':'#98afc6';}
      if(gpu){gpu.beam(a,b,width,col,obj,order,alpha,important);return;}
      const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
      if(len<.02){
        const q=axis({x:a[0],y:a[1]},0);
        box(q,0,0,Math.min(a[2],b[2]),width/2,width/2,Math.abs(a[2]-b[2]),col,obj,order,alpha);
        return;
      }
      const r=width/(2*len),x=dy*r,y=-dx*r;
      const corners=(a,b)=>[project(a[0]+x,a[1]+y,a[2]),project(b[0]+x,b[1]+y,b[2]),
        project(b[0]-x,b[1]-y,b[2]),project(a[0]-x,a[1]-y,a[2])];
      polys.push({top:corners(a,b),sides:[],col,obj,alpha,important,order,depth:0});
    };
    const palette={stairs:'#91a5bb',escalator:'#258f93',lift:'#559ad2',gate:'#49b69a',shop:'#d98a52',hall:'#578ac7',screen:'#87cad9'};
    const hall=axis({x:0,y:0},l.platforms[0]?.angle),hc=(l.displayHall??l.hall)*gap,hr={S:22,M:32,L:44,XL:56}[l.size]||32;
    const center=[0,0,hc];
    // 同层站厅与站台合用楼板。检查旋转后的走行带，避开列车和站端道岔。
    const inTracks=(v,rx,ry)=>CM.RailView.inTracks(decks,l.hall,v,rx,ry);
    const flatHall=l.hall===-1&&inTracks(hall,hr,12.8);
    const corridor=flatHall?.28:1;
    const pair=l.transfers.find(a=>a.kind==='shared');
    const C=state.g?.model?.net?.C, dirs=C?.lineDir?.[C.sIndex?.get(state.sid)];
    const dir=p=>{
      const v=dirs?.get(p.lid);
      return v && v[0]*Math.cos(p.angle)+v[1]*Math.sin(p.angle)<0?-1:1;
    };
    if(!gpu||detailed)CM.StationApproaches.solid(state.paths,visible,beam,box,track,state.city);
    if(state.hub&&(!gpu||detailed))CM.HubView.solid(state.hub,l,{box,beam,visible,gap,low:low||!gpu,level});
    // 同层站厅使用透光板保留下方线路。
    if(visible(l.hall)){
      const ho={kind:'hall',i:0};
      const overlap=decks.some(d=>d.q.floor===l.hall);
      const cutaway=overlap||level==null&&(link||flow||selected?.kind==='platform'||selected?.kind==='facility'&&l.facilities[selected.i]?.floor!==l.hall);
      if(flatHall){
        // B1 共层时在轨底下方衔接，不在列车净空内重复放置站厅柱和栏杆。
        box(hall,0,0,hc-2.24,hr,12.8,1.15,deck,ho,l.hall*10,.38,true);
      }else box(hall,0,0,hc-1.5,hr,12.8,1.5,deck,ho,l.hall*10+1,cutaway?.24:1,true);
      if(detailed&&!flatHall&&!dim(ho)){
        for(let j=-hr+4;j<hr;j+=4)box(hall,j,0,hc,.035,12,.022,edge,ho,0,cutaway?.25:.55);
        for(let j=-8;j<=8;j+=4)box(hall,0,j,hc,hr,.03,.022,edge,ho,0,cutaway?.25:.55);
        for(const side of [-1,1]){
          box(hall,0,side*7,hc,hr,.16,.046,gold,ho,0,cutaway?.3:1);
          box(hall,0,side*10.9,hc+4,hr,.54,.5,edge,ho,0,cutaway?.36:1);
          box(hall,0,side*10.9,hc+4.5,hr,.31,.12,pal.light,ho,0,cutaway?.36:1);
          if(!overlap){
            box(hall,0,side*12.5,hc,hr,.21,4.2,'#8fc5d4',ho,0,.28);
            box(hall,0,side*12.5,hc+3.55,hr,.28,.36,pal.accent,ho,0,cutaway?.32:1);
            for(let j=-hr+5;j<hr;j+=10){
              box(hall,j,side*12.45,hc,.28,.42,4.26,pal.trim,ho,0);
              box(hall,j,side*11.8,hc+3.97,.31,1.2,.28,deck,ho,0);
            }
          }
          for(let j=-hr+1;j<hr;j+=6)box(hall,j,side*12.2,hc,.08,.1,1.18,track,ho,0);
          box(hall,0,side*12.2,hc+1.18,hr,.11,.11,edge,ho,0);
          for(const j of [-.85,-.45,0,.45,.85]){
            box(hall,hr*j,side*10.9,hc,.48,.48,4,edge,ho,0,1,false,'round');
            box(hall,hr*j,side*10.9,hc+2.25,.52,.52,.45,pal.accent,ho,0,1,false,'round');
          }
        }
      }
      if(!flatHall)for(const sd of [-1,1]){
        box(hall,0,sd*12.2,hc,hr,.38,.85,l.style?pal.accent:accent,ho,l.hall*10+2,cutaway?.32:.85);
        if(l.style)box(hall,0,sd*12.2,hc+.85,hr,.38,.15,pal.light,ho,l.hall*10+2.1);
        if(!gpu)for(const k of [-.85,-.45,.45,.85])box(hall,hr*k,sd*10.9,hc,.7,.7,4,edge,ho,l.hall*10+3);
      }
      if(!flatHall||active(ho))badge(at(hall,-hr,0,hc+1),floor(l.hall)+tr(' · 站厅',' · Hall'),accent,ho,2);
    }
    for(const {q:p,i,ly,deck:layerIndex} of decks){
      const f=p.floor;
      if(!visible(f)||(pair&&pair.b===p.lid))continue;
      const height=(p.displayLevel??l.platforms[i].floor)+f-l.platforms[i].floor;
      const q=axis(p,p.angle),color=D.color(net,p.lid)||'#478dc5',z=height*gap+(f===0?.49:0),layer=f*10,shared=pair&&pair.a===p.lid;
      const len=ly.half,aliases=l.coGroups?.find(group=>group[0]===p.lid),reserve=D.reserveLength(p);
      const inner=shared?l.platforms.findIndex(v=>v.lid===pair.b):-1;
      const selectedLine=selected?.kind==='platform'?l.platforms[selected.i]?.lid:null;
      const obj={kind:'platform',i:selectedLine&&(aliases?.includes(selectedLine)||selected.i===inner)?selected.i:i},width=ly.out+2.3;
      const innerObj=inner>=0?{kind:'platform',i:inner}:obj;
      const screen=(!gpu||detailed)&&l.facilities.some(g=>g.floor===f&&g.kind==='screen'&&D.screenFits(net,l.platforms[i],g,l));
      const shade=level==null&&f<0&&selected?.kind==='platform'&&l.platforms[selected.i]?.floor<f;
      box(q,0,0,z-2.3,len,width,1.35,base,obj,layer,1,true);
      if(detailed&&!dim(obj)){
        // 细薄暗色底边和平台基座接触阴影，保留不同材质的分界。
        box(q,0,0,z-2.5,len+.2,width+.18,.24,'#47647d',obj,0);
        if(f<0&&pit&&pit.bottom<z-2.6)box(q,0,.45,pit.bottom+.04,len+1.7,width+1.2,.05,'#426781',obj,0,.28);
        if(f>0){
          const lower=decks.find(d=>d.q.floor===f-1&&d.q.floor>0&&(d.i===i||D.stackMate(l,p)===d.q));
          for(let j=-len+12;j<len;j+=24){
            if(lower){
              // 上层支墩位于下层外缘，不能穿过下方股道。
              for(const side of [-1,1])box(q,j,side*(lower.ly.out+1.4),z-gap,1.1,.75,gap-3.5,edge,obj,0);
            }else box(q,j,0,0,1.6,2.2,z-3.5,edge,obj,0,1,false,'round');
            box(q,j,0,z-3.52,1.8,lower?Math.max(width,lower.ly.out+2.2):width*.84,1.24,base,obj,0);
          }
        }else if(f<0){
          // 侧墙与梁柱留出敞口。楼板只铺至检修带，柱脚从地基支承至本层。
          box(q,0,0,z-3.1,len+1,width+.64,.79,'#546980',obj,0);
          for(const side of [-1,1]){
            box(q,0,side*(width+.18),z-2.35,len,.32,2.35,edge,obj,0);
            box(q,0,side*(width+.18),z,len,.25,4.42,'#a3baca',obj,0,shade?.25:.42);
            box(q,0,side*(width+.18),z+2.8,len,.3,.35,color,obj,0,shade?.29:.96);
            box(q,0,side*(width-.6),z+4.47,len,.96,.55,base,obj,0,shade?.3:1);
            box(q,0,side*(width-1.4),z+4.12,len,.1,.14,pal.light,obj,0);
            const low=pit?.bottom??z-3.1;
            for(let j=-len+2;j<=len;j+=low?18:10){
              box(q,j,side*(width+.18),z-2.3,.29,.44,6.8,pal.trim,obj,0,shade?.55:1);
              const a=at(q,j,side*width,0);
              // 同一平面位置的下穿线路须保持净空。
              const below=decks.some(({q:b,ly})=>{
                if(b.floor>=f)return false;
                const dx=a[0]-b.x,dy=a[1]-b.y,k=Math.cos(b.angle),m=Math.sin(b.angle);
                return Math.abs(dx*k+dy*m)<ly.half+D.trackLength(b)+D.reserveLength(b)+8&&Math.abs(dy*k-dx*m)<ly.out+6;
              });
              if(!below&&low<z-3){
                box(q,j,side*width,low,.63,.64,z-3-low,edge,obj,0);
                box(q,j,side*width,low,1.2,1.12,.7,base,obj,0);
              }
            }
          }
        }
      }
      const sign=shared?D.color(net,pair.b):color, railLen=len+reserve;
      const system=CM.Metro.sysOf(net.lines[p.lid]);
      if(reserve||p.track && p.track!=='normal'){
        const siding=(a,b,x,y,stop)=>{
          const span=(off,w,col,o)=>beam(at(q,a,b+off,z-(o>1?.28:.41)),at(q,x,y+off,z-(o>1?.28:.41)),w,col,obj,layer+o,1,false);
          span(0,3.6,track,.82);
          for(const d of [-.7,.7])span(d,.32,'#baceda',1.86);
          if(stop){
            box(q,x,y,z-.43,.56,1.8,1.45,'#c54432',obj,layer+3);
            box(q,x,y,z+1.02,.56,1.8,.17,'#ffe7a7',obj,layer+3.1);
          }
        };
        if(reserve){
          for(const side of [-1,1]){
            const u=side*(len+reserve*.5),radius=ly.tk+2.1;
            box(q,u,0,z-1.7,reserve/2,radius,.73,base,obj,layer+.3);
            if(f>0)box(q,u,0,0,1.55,1.55,z-1.7,edge,obj,0,1,false,'round');
          }
          CM.RailView?.reserve(ly,len,siding);
        }else CM.RailView?.siding(p,ly,len,siding);
      }
      for(const sd of [-1,1]){
        box(q,0,sd*(width-.3),z-1.5,len,.36,1.2,l.style?pal.accent:color,obj,layer+1);
        if(!ly.tk&&sd===1)continue;
        for(const a of ly.inner&&!reserve?[ly.inner,ly.tk]:[ly.tk]){
          const off=sd*a;
          if(system?.id==='brt'||system?.id==='maglev'){
            const bus=system.id==='brt', w=bus?1.76:CM.Metro.maglevHalfBeam();
            box(q,0,off,z-1.12,railLen,w,.95,bus?'#526072':'#aebbc4',obj,layer+1);
            for(const d of [-1,1])box(q,0,off+d*(w-.09),z-.17,railLen,.08,.05,'#e1e9ec',obj,layer+2);
            continue;
          }
          box(q,0,off,z-1.1,railLen,1.8,.66,track,obj,layer+1);
          if(detailed&&!dim(obj)&&!low)for(let j=-railLen+1;j<railLen;j+=1.5)box(q,j,off,z-.45,.19,1.28,.11,'#667784',obj,0);
          for(const d of [-.7,.7])box(q,0,off+d,z-.34,railLen,.12,.22,'#acc4d6',obj,layer+2);
        }
      }
      for(const [c,hw] of ly.plats){
        box(q,0,c,z-.95,len*.97,hw,1.4,deck,obj,layer+2,1,true);
        if(detailed&&!dim(obj)){
          if(!low)for(let j=-len*.95;j<len*.95;j+=3.6)box(q,j,c,z+.452,.03,hw,.014,edge,obj,0,.55);
          CM.RailView.platformFittings(q,f,c,hw,len,l,(kind,u)=>{
            if(kind==='column'){
              box(q,u,c,z+.45,.37,.37,3.8,edge,obj,0,1,false,'round');
              box(q,u,c,z+2.35,.39,.39,.4,pal.accent,obj,0,1,false,'round');
              box(q,u,c,z+4.17,2.26,.44,.25,pal.trim,obj,0);
              box(q,u,c,z+4.42,2.14,.33,.12,pal.light,obj,0);
            }else if(kind==='bench'){
              box(q,u,c,z+.46,3.5,.74,.25,edge,obj,0);
              for(let k=-2;k<=2;k++)box(q,u+k*1.28,c,z+.71,.55,.67,.44,pal.accent,obj,0);
              box(q,u,c,z+1.1,3.15,.13,.55,pal.accent,obj,0);
            }else{
              for(const j of [-2.6,2.6])box(q,u+j,c,z+.45,.095,.11,3.66,pal.trim,obj,0);
              box(q,u,c,z+2.55,3.06,.15,1.56,'#173c54',obj,0);
              box(q,u,c,z+4.09,3.1,.19,.24,color,obj,0);
              for(const sd of [-1,1]){
                const v=c+.16*sd;
                box(q,u+sd*.92,v,z+3.45,1.13,.04,.14,'#ffffff',obj,0);
                box(q,u+sd*1.18,v,z+3.05,.87,.04,.12,pal.light,obj,0);
                for(const k of [-1,1])
                  beam(at(q,u-sd*1.15,v,z+3.29+k*.45),at(q,u-sd*1.87,v,z+3.29),.19,pal.light,obj,0);
              }
            }
          });
        }
        for(const sd of [-1,1]){
          const inside=ly.edges.some(e=>Math.abs(e-c-sd*hw)<.01);
          if(inside){
            box(q,0,c+sd*(hw-.49),z+.45,len*.94,low?.31:.235,.08,gold,obj,layer+3);
            if(detailed&&!low&&!dim(obj))for(let j=-len*.91;j<len*.91;j+=2.4)
              box(q,j,c+sd*(hw-.5),z+.535,.6,.075,.025,'#ffedb1',obj,layer+3);
          }
          if(inside){
            const col=ly.inner&&Math.abs(c+sd*hw)<ly.tk/2?sign:color;
            if(screen&&detailed)for(let j=-len*.94;j<len*.94;j+=3.1){
              box(q,j,c+sd*(hw-.11),z+.45,.086,.12,1.85,edge,obj,0);
              if(!low)box(q,j+.47,c+sd*(hw-.11),z+1.51,.36,.13,.1,gold,obj,0);
            }
            if(screen)box(q,0,c+sd*(hw-.1),z+.45,len*.94,.1,1.8,'#83c6cf',obj,layer+3,.58);
            const bands=aliases?.length||1;
            for(let k=0;k<bands;k++){
              const half=len*.94/bands;
              box(q,(2*k+1-bands)*half,c+sd*(hw-.11),z+(screen?2.25:.45),half,.13,screen?.22:.09,
                aliases?D.color(net,aliases[k]):col,obj,layer+3);
            }
          }
        }
        if(l.style)for(const sd of [-1,1]){
          box(q,sd*len*.81,c,z+.46,.26,.26,3.65,pal.trim,obj,layer+3);
          box(q,sd*len*.81,c,z+4.1,5.1,.54,.28,pal.light,obj,layer+4);
        }
        if(!gpu)for(const d of [-.77,.77]){
          box(q,len*d,c,z+.46,2.7,.64,1,edge,obj,layer+4);
          box(q,len*d,c,z+1.46,2.7,.64,.23,deck,obj,layer+4);
        }
      }
      // 车体使用弧顶截面，车门、窗框、轮架、车头与空调机组均随轨道一起旋转。
      const train=(off,col,obj,express=false)=>{
        if(gpu&&!detailed||dim(obj))return;
        const line=l.platforms[obj.i];
        if(!line.lid||!net.lines[line.lid])return;
        const span=Math.min(1,ly.E/1.92);
        const heading=p.pf==='stackSide'?(layerIndex?1:-1):Math.sign(off);
        // 按本线站台编组展示，单辆 BRT 不再按地铁长度重复填车。
        const spec=CM.Metro.sysOf(net.lines[line.lid]);
        const limit=(spec?.carsBySize||CM.CFG.metro.carsBySize)[line.pl]||1;
        const n=spec?.carLength?limit:Math.min(limit,Math.max(1,Math.floor(len*1.88/19)));
        const pitch=Math.min(spec?.carLength||19,len*2/n), scaleX=pitch/19;
        const motion=gpu&&CM.StationApproaches.movement(state.paths,layerIndex?{...line,floor:f}:line,q,len,off,obj.i+layerIndex,express);
        for(let j=0;j<n;j++){
          const a=(j-(n-1)/2)*pitch;
          if(motion)gpu.car=motion(a);
          const part=(x,y,h,l,w,d,c,shape)=>box(q,a+x*scaleX,off+y*span,z+h,l*scaleX,w*span,d,c,obj,layer+5+h*.1,1,false,shape);
          if(spec?.id==='brt'){
            part(0,0,.12,9.23,1.52,2.9,'#eef5f9','car');
            part(0,0,.48,9.25,1.54,.54,col);
            part(0,0,1.28,9.28,1.55,1.22,'#233f52');
            part(2,0,3,2,.91,.32,'#b6c3cc','car');
            if(detailed)for(const side of [-1,1]){
              for(const u of [-6.35,-1.3,6.35])part(u,side*1.4,-.15,.56,.2,.81,'#24313b','round');
              for(const u of [-7.95,-3.4,3.1,7.9])part(u,side*1.57,.37,.66,.036,2.2,'#94a4b0');
            }
            if(gpu)gpu.car=null;
            continue;
          }
          part(0,0,.04,9.23,1.52,3.33,'#f2f7fa','car');
          part(0,0,.47,9.24,1.538,.56,col);
          if(j)part(-9.48,0,.32,.25,1.16,2.64,track);
          for(const sign of [-1,1]){
            part(5.45*sign,0,3.36,2.16,.92,.26,'#a8bac8','car');
            part(sign*6,0,-.13,1.49,1.24,.32,track);
            if(detailed&&!low){
              for(let k=-2;k<=2;k++)part(5.45*sign+.64*k,0,3.62,.14,.69,.05,'#758d9f');
              for(const offset of [-8,-3,3,8]){
                part(offset,sign*1.54,.61,.79,.045,2.26,'#cbdbe7');
                part(offset,sign*1.59,1.52,.64,.02,1.03,'#20435c');
                part(offset,sign*1.62,.68,.04,.01,2.12,edge);
              }
              for(const offset of [-6.3,-4.7,-1,1,4.7,6.3])part(offset,1.53*sign,1.4,.71,.023,1.23,'#25445e');
            }else{
              part(0,1.54*sign,1.4,9,.065,1.27,track);
              for(const u of [-6,-2,2,6])part(u,1.6*sign,.54,.67,.03,2.34,'#a1b3bf');
            }
            if((sign===1&&j===n-1)||(sign===-1&&!j)){
              part(sign*9.24,0,1.18,.08,1.32,1.54,'#1a354d');
              part(sign*9.32,0,1.97,.03,1.12,.12,'#49677f');
              for(const d of [-1,1])part(sign*9.27,d*1.02,.72,.05,.23,.18,sign===heading?'#fffaad':'#ff6565');
            }
          }
          if(gpu)gpu.car=null;
        }
      };
      if(aliases?.length>1){
        // 两股道各显示一列，优先展示正在查看的线路，不在相同停靠位叠车。
        const other=selectedLine!==p.lid&&aliases.includes(selectedLine)?selectedLine:aliases[1];
        const drawLine=(lid,off)=>train(off,D.color(net,lid),{kind:'platform',i:l.platforms.findIndex(v=>v.lid===lid)});
        if(p.pf!=='stackSide'||!layerIndex)drawLine(p.lid,ly.tk);
        if(p.pf!=='stackSide'||layerIndex)drawLine(other,-ly.tk);
      }else train(ly.tk*dir(p),color,{kind:'platform',i});
      if(p.track==='passing'&&ly.inner&&CM.Metro.hasPassingService?.(net,state.sid,p.lid))train(-ly.inner*dir(p),color,obj,true);
      if(ly.inner&&inner>=0)train((pair.flip?-1:1)*dir(l.platforms[inner])*ly.inner,sign,innerObj);
      const name=lid=>{
        const full=D.name(net,lid);
        if(w>540&&full.length<14)return full;
        const short=full.match(/^(\d+\s*号线|[a-z]+\s*\d+)/i);
        const max=ly.inner?5:9;
        return short?.[1]||(full.length<=max?full:full.slice(0,max)+'…');
      };
      const limit=low?2:3;
      const route=aliases?aliases.slice(0,limit).map(name).join(' / ')+(aliases.length>limit?' +'+(aliases.length-limit):''):p.lid?name(p.lid):tr('站台','Track');
      const title=floor(f)+(flatHall&&f===l.hall?tr(' · 站厅',' · Hall'):'')+' · '+route+(shared?' / '+name(pair.b):'');
      const pos=link?.focus.has(p.lid)?(link.a===p.lid?-.56:.56):.78;
      badge(at(q,len*pos,0,z+2),title,color,obj,4);
    }
    // 出入口亭、朝向灯带与地下连廊。
    const facade=l.facade, fixed=facade?.style&&facade.style!=='auto';
    const year=state.g?.clock?.y, built=net?.stations?.[state.sid]?.built?.[0];
    const era=year&&CM.Agents?.eraOf(Math.max(built||year,year-40,facade?.renov||0));
    const look=(fixed||!l.style)&&CM.Renderer?.stationFacade?.(facade?.style,era);
    const tint=(rgb,other)=>rgb?'#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join(''):other;
    const roof=tint(look?.roof,l.style&&!fixed?pal.roof:'#e8ecf2');
    const trim=facade?.color||pal.accent,frame=tint(look?.arch||look?.pier,edge);
    const panel=({enamel:'#1c3a7c',neon:'#ff40a0',minimal:'#eef0f2'})[facade?.sign]||trim;
    const pane=tint(look?.glass,'#76bace');
    if(visible(0))l.exits.forEach((p,i)=>{
      const q=axis(p,p.angle??Math.atan2(p.y,p.x)),obj={kind:'exit',i};
      if(visible(l.hall)){
        beam(center,[p.x,p.y,hc+.055],4.4,edge,obj,l.hall*10+.2,corridor);
        beam(at(q,-3,0,hc),at(q,3,0,0),3.9,base,obj,l.hall*10+.4,.83);
      }
      box(q,0,0,-.6,6.4,3.3,.63,edge,obj,5,1,true);
      box(q,0,0,.03,6.36,3.28,.08,base,obj,5);
      for(const sd of [-1,1]){
        box(q,-.6,sd*2.56,0,4.9,.12,3.12,pane,obj,5,.5);
        for(const a of [-5.4,-.2,4.9])box(q,a,sd*2.56,0,.14,.17,3.12,frame,obj,5);
        box(q,-.6,sd*2.56,0,4.9,.18,.55,edge,obj,5);
        box(q,-.1,sd*3.12,3.27,5.74,.08,.33,trim,obj,7);
      }
      for(let j=0;j<10;j++)box(q,5.1-j*.89,0,-j*.19,.45,2.29,.2,base,obj,5);
      box(q,-5.3,0,0,.13,2.52,3.1,'#72acc4',obj,5,.5);
      box(q,5,2.75,0,.27,.27,5.4,edge,obj,7);
      box(q,5,2.75,4.5,.53,.53,1.25,panel,obj,7);
      box(q,-.1,0,3.12,5.74,3.12,.54,roof,obj,6);
      box(q,5.4,0,3.12,.43,3.16,.62,trim,obj,7);
      badge(at(q,0,0,4),String.fromCharCode(65+i),accent,obj,5);
    });
    l.facilities.forEach((p,i)=>{
      if(!visible(p.floor))return;
      const platform=p.kind==='gate'||p.kind==='shop'?null:l.platforms.find(q=>p.kind==='screen'?D.screenFits(net,q,p,l):D.verticalFits(net,l,q,p));
      const obj={kind:'facility',i},q=axis(p,(platform||l.platforms[0])?.angle);
      const f=p.floor,z=f*gap+(platform&&f===0?.97:.48),o=f*10+7,c=palette[p.kind]||edge,n=p.count||1;
      const obstruction=flatHall&&p.floor===l.hall&&(p.kind==='gate'||p.kind==='shop')&&
        (p.kind==='gate'?inTracks(q,1.36,n*.825+.31):inTracks(q,4.5,3));
      const opacity=obstruction?(active(obj)?.56:.28):1;
      const b=platform&&((p.y-platform.y)*q.c-(p.x-platform.x)*q.s);
      const clearance=platform?Math.max(.55,...D.deck(net,l,platform,f===platform.floor?0:1).plats.map(([cy,hw])=>hw-Math.abs(cy-b)-.22)):Infinity;
      if(p.kind==='lift'){
        const to=visible(l.hall)?hc:z,r=CM.RailView.accessSize(p.kind,n,clearance,to-z).half;
        if(visible(l.hall))beam(center,[p.x,p.y,hc],2*r+1,base,obj,l.hall*10+.2,corridor);
        box(q,0,0,Math.min(z,to),2,r,Math.abs(to-z)+3.4,c,obj,o,.5,true);
        for(const a of [-1,1])for(const b of [-1,1])box(q,a*2,b*r,Math.min(z,to),.13,.13,Math.abs(to-z)+3.4,edge,obj,o+1);
        box(q,0,0,z,1.86,r-.16,2.5,deck,obj,o+.1);
        box(q,1.88,0,z,.06,r*.78,2.4,track,obj,o+.2);
        box(q,0,0,Math.max(z,to)+3.4,2.18,r+.18,.4,deck,obj,o+1);
      }else if(p.kind==='stairs'||p.kind==='escalator'){
        const to=visible(l.hall)?hc:z+Math.sign(hc-z)*4.3;
        const {half,steps,run}=CM.RailView.accessSize(p.kind,n,clearance,to-z),wid=2*half;
        if(visible(l.hall)){
          const end=at(q,run,0,to);
          beam(center,end,wid+1.35,base,obj,l.hall*10+.2,corridor);
          box(q,run,0,to-.64,1.15,wid*.5+.38,.65,deck,obj,o);
        }
        beam(at(q,-run,0,z-.12),at(q,run,0,to-.12),wid,c,obj,o,1);
        for(const sd of [-1,1]){
          beam(at(q,-run,wid*.5*sd,z+.99),at(q,run,wid*.5*sd,to+.99),.29,track,obj,o+.4);
          for(let j=0;j<=steps;j+=3)box(q,run*(2*j/steps-1),wid*.5*sd,z+(to-z)*j/steps,.09,.09,1,edge,obj,o+.3);
        }
        for(let j=0;j<steps;j++){
          const a=run*((2*j+1)/steps-1),hh=z+(to-z)*(j+.5)/steps;
          box(q,a,0,hh-.38,run/steps,wid*.47,.42,deck,obj,o+.7);
          box(q,a-run/steps+.04,0,hh+.04,.04,wid*.47,.04,gold,obj,o+.8);
        }
      }else if(p.kind==='gate'){
        for(let k=0;k<=n;k++){
          const y=1.65*(k-n/2);
          box(q,0,y,z-.45,1.35,.29,1.54,edge,obj,o,opacity,true);
          box(q,0,y,z+1.09,1.36,.31,.15,c,obj,o+.1,opacity);
          box(q,.87,y,z+1.24,.28,.24,.06,'#213548',obj,o+.2,opacity);
          if(k)box(q,0,y-.8,z+.07,.09,.5,.71,'#67d9ce',obj,o,.69*opacity);
        }
      }else if(p.kind==='screen'){
        // 屏蔽门已经按整段临轨边建模。此处只保留可操作的控制盒，失效的旧图标红。
        const tint=platform?(active(obj)?accent:edge):'#db574c';
        box(q,0,0,z,platform?.36:9,.23,2.05,tint,obj,o,.88,true);
        box(q,0,0,z+2.05,1.12,.24,.22,platform?gold:tint,obj,o+.2);
        const [x,y]=project(q.x,q.y,z+1),r=Math.max(7,s);
        touch.push({poly:[[x-r,y-r],[x+r,y-r],[x+r,y+r],[x-r,y+r]],obj});
      }else{
        const length=p.kind==='hall'?12:4.5;
        const wid=p.kind==='hall'?8:3;
        box(q,0,0,z-.5,length,wid,3,c,obj,o,.92*opacity,true);
        if(p.kind==='shop')for(const d of [-1,1]){
          box(q,0,d*wid,z+.34,length-.22,.12,1.74,'#31516a',obj,o+.04,opacity);
          box(q,0,d*wid,z+2.1,length,.2,.28,'#ffc575',obj,o+.1,opacity);
        }
        box(q,0,0,z+2.5,length+.25,wid+.25,.42,deck,obj,o+.14,opacity);
      }
      if(p.floor===l.hall&&(Math.abs(p.x*hall.c+p.y*hall.s)>hr||Math.abs(p.y*hall.c-p.x*hall.s)>12.8))beam(center,[p.x,p.y,hc+.035],4,base,obj,o-7,.75);
      else if(p.kind==='hall'&&visible(l.hall)){
        beam(center,[p.x,p.y,hc],4,base,obj,l.hall*10,.8);
        beam([p.x,p.y,hc],[p.x,p.y,z],3.5,edge,obj,o-7,.82);
      }
      if(active(obj))badge([p.x,p.y,z+4],(en?{stairs:'Stairs',escalator:'Escalator',lift:'Lift',gate:'Gate',shop:'Shop',hall:'Concourse',screen:'Platform doors'}:{stairs:'楼梯',escalator:'扶梯',lift:'电梯',gate:'闸机',shop:'商铺',hall:'换乘大厅',screen:'屏蔽门'})[p.kind]+' × '+n,c,obj,3);
    });
    l.transfers.forEach((e,i)=>{
      if(e.kind!=='direct')return;
      const a=l.platforms.find(p=>p.lid===e.a), b=l.platforms.find(p=>p.lid===e.b);
      if(!a||!b||!visible(a.floor)||!visible(b.floor))return;
      const q=[a.x,a.y,gap*a.floor+1],r=[b.x,b.y,gap*b.floor+1];
      beam(q,r,5.5,'#dd8b48',{kind:'transfer',i},Math.min(a.floor,b.floor)*10+8);
    });
    l.decor?.forEach((e,i)=>{
      if(!visible(e.floor))return;
      const obj={kind:'decor',i},q=axis(e,e.angle),z=gap*e.floor+.48;
      CM.RailView?.ornament(e,pal,(x,y,h,hl,hw,d,c,turn)=>{
        const v=turn?at(q,x,y,0):null;
        const a=turn?axis({x:v[0],y:v[1]},(e.angle||0)+turn):q;
        box(a,turn?0:x,turn?0:y,z+h,hl,hw,d,c,obj,e.floor*10+8.2+h*.12,1,active(obj));
      });
      const [px,py]=project(e.x,e.y,z+1.6),r=Math.max(8,1.45*s);
      touch.push({poly:[[px-r,py-r],[px+r,py-r],[px+r,py+r],[px-r,py+r]],obj});
      if(active(obj))badge([e.x,e.y,z+5.5],D.decorName(e.kind),pal.accent,obj,5);
    });
    if(gpu){
      try{gpu.render(ctx,state);}
      catch(err){
        ctx.restore();CM.StationScene.fallback(ctx,err);
        return draw(ctx,{...state,cpu:true});
      }
    }
    let clipped=false;
    if(!gpu&&pit){
      CM.StationCut.canvas(ctx,pit,project);
      ctx.save();ctx.clip();clipped=true;
    }
    polys.sort((a,b)=>a.order-b.order||a.depth-b.depth);
    for(const p of polys){
      if(clipped&&p.order>=0){ctx.restore();clipped=false;}
      const select=active(p.obj)&&p.important;
      ctx.globalAlpha=p.alpha;
      if(p.sides.length){
        let colors=shades.get(p.col);
        if(!colors){colors=[tone(p.col,-.23),tone(p.col,-.36)];shades.set(p.col,colors);}
        poly(p.sides[0],colors[0]);poly(p.sides[1],colors[1]);
      }
      poly(p.top,p.col,select?accent:p.important?'rgba(45,75,114,.28)':null,select?1.9:.7);
      if(p.obj&&!dim(p.obj)){
        for(const side of p.sides)targets.push({poly:side,obj:p.obj});
        targets.push({poly:p.top,obj:p.obj});
      }
    }
    if(clipped)ctx.restore();
    targets.push(...touch.filter(v=>!dim(v.obj)));
    ctx.globalAlpha=1;
    if(flow)state.drawFlow?.(a=>project(a.x,a.y,a.floor*gap+1.8));
    state.drawLink?.();
    // 线路名、楼层与出入口标签使用屏幕尺寸，碰撞时优先保留当前选中模块。
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='600 12px system-ui, sans-serif';
    const taken=[],compact=w<540||h<290;
    const safeTop=flow?Math.min(29,h*.14):3;
    const yMid=y-(Math.min(...decks.map(d=>d.q.floor),l.hall,0)+Math.max(...decks.map(d=>d.q.floor),l.hall,0))*gap*flat*s*.5;
    for(const b of labels.sort((a,b)=>b.priority-a.priority)){
      if(compact&&b.obj.kind==='hall'&&!active(b.obj)&&state.selected?.kind==='platform'&&h<224)continue;
      if(b.p[0]<0||b.p[0]>w||b.p[1]<0||b.p[1]>h)continue;
      const len=Math.min(w*.74,Math.max(23,ctx.measureText(b.name).width+16)),hh=22;
      const u=Math.min(w-len-4,Math.max(4,b.p[0]-len/2));
      const lower=b.p[1]>yMid;
      const options=lower?[24,49,-46,-71]:[-46,-71,24,49];
      for(const dy of options){
        const v=b.p[1]+dy;
        if(v<safeTop||v+hh>h-3||v+hh>h-39&&(u<83||u+len>w-50)||
          state.controls?.some(o=>o.x>=u-14&&o.x<=u+len+14&&o.y>=v-14&&o.y<=v+hh+14)||
          taken.some(a=>a[0]<u+len+2&&u<a[0]+a[2]+2&&a[1]<v+hh+2&&v<a[1]+hh+2))continue;
        taken.push([u,v,len,hh,b]);
        poly([b.p,[u+len/2,v+hh/2]],null,b.color,1.3);dot(b.p,2.6,b.color);
        break;
      }
    }
    // 引线先画，标签最后绘制，避免第三个站口的引线盖住先前的站名。
    for(const [u,v,len,hh,b] of taken){
      ctx.beginPath();
      if(ctx.roundRect)ctx.roundRect(u,v,len,hh,7);else ctx.rect(u,v,len,hh);
      ctx.fillStyle=active(b.obj)?ink:dark?'#18273d':'#ffffff';ctx.fill();
      ctx.strokeStyle=b.color;ctx.lineWidth=1.25;ctx.stroke();
      ctx.fillStyle=active(b.obj)?dark?'#1f3550':'#ffffff':ink;
      ctx.fillText(b.name,u+len/2,v+hh/2+.3,len-9);
      targets.push({poly:[[u,v],[u+len,v],[u+len,v+hh],[u,v+hh]],obj:b.obj,badge:true});
    }
    ctx.restore();
    return !!gpu&&[...gpu.batch.values()].some(b=>b.cars.length);
  }
  CM.StationPreview={draw,pick};
})(window.CM);
