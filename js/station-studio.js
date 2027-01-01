'use strict';
// 车站设计器只操作独立方案。造价、校核和新旧存档的拼接均由 StationDesign 负责。
(function(CM) {
  const U=CM.U,M=CM.Metro,h=U.h,ic=CM.icon;
  const tiers=[-4,-3,-2,-1,0,1,2,3], halls=[-3,-2,-1,0,1,2];
  const tr=(cn,en)=>CM.I18n?.get()==='en'?en:cn, num=n=>Math.round(n||0).toLocaleString(), mins=x=>(+x||0).toFixed(1)+' min';
  const copy=v=>JSON.parse(JSON.stringify(v)), same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(n,lo));
  const PI=Math.PI, TAU=2*PI, GAP=CM.StationCut.gap, HOME=.82, mod=(n,b)=>(n%b+b)%b;
  const cls=(name,...children)=>h('div',{class:'sts-'+name},...children);
  const text=(str,tag='span')=>h(tag,null,str);
  const btn=(id,title,act,icon='',css='',tiny=false)=>h('button',{type:'button',class:'sts-button '+css,
    'data-st':id,title,'aria-label':title,onclick:act},icon&&ic(icon,17),tiny?null:h('span',{class:'sts-btn-label'},title));
  function toggle(id,label,value,fn,icon='',css=''){
    const b=btn(id,label,fn,icon,(value?'is-on ':'')+css);
    b.setAttribute('aria-pressed',String(value));return b;
  }
  function disabled(button,test){button.disabled=!!test;return button;}
  function hint(s,warn=false){return cls('hint'+(warn?' is-warning':''),s);}
  const code=i=>String.fromCharCode(65+i);
  const types=()=>({
    stairs:[tr('楼梯','Stairs'),'≋','#57799a'],escalator:[tr('扶梯','Escalator'),'↗','#218778'],
    lift:[tr('电梯','Lift'),'↕','#6853ba'],gate:[tr('闸机','Gates'),'▥','#2167a5'],
    hall:[tr('换乘厅','Concourse'),'H','#217580'],shop:[tr('商铺','Shop'),'¥','#b3751a'],screen:[tr('屏蔽门','Platform doors'),'Ⅱ','#425689']
  });
  const perHour=()=>tr(' 人次/时',' p/h');
  const trip=d=>d?.total??d?.min;
  const seconds=v=>Number.isFinite(v)?Math.round(v*60)+tr(' 秒',' s'):'—';
  const ratio=v=>Math.round((v||0)*100)+'%';
  const change=(title,a,b,format,rising=false)=>{
    const old=Number.isFinite(a)?format(a):'—',now=Number.isFinite(b)?format(b):'—';
    const sign=old===now||!Number.isFinite(a+b)?'':(b>a)===rising?'good':'bad';
    return cls('compare',text(title),text(old),h('b',{class:sign},now));
  };
  const comparison=label=>cls('compare sts-label',text(label),text(tr('原方案','Before')),text(tr('现方案','After')));
  const effects=()=>({
    gate:[tr('加快进出站','Raises entry and exit capacity'),tr('不能缓解站内换乘拥堵','Does not relieve transfers')],
    stairs:[tr('双向通行，维护便宜','Low upkeep, both directions'),tr('跨层比扶梯慢','Slower than escalators')],
    escalator:[tr('跨层快，通行量大','Fast, high-capacity access'),tr('单向时不能服务反向乘客','One-way excludes reverse traffic')],
    lift:[tr('站厅至站台无障碍通行','Step-free platform access'),tr('容量较小，需要候梯','Low capacity and waiting time')],
    hall:[tr('分担换乘客流','Provides extra transfer capacity'),tr('建造较贵，绕路会增加耗时','Costly and detours take time')],
    shop:[tr('增加商业租金','Earns commercial rent'),tr('离通行设施不足 16 米会挤占容量','Can obstruct facilities within 16 m')],
    screen:[tr('覆盖站台承载力 +5%','Served platform capacity +5%'),tr('同一站台不叠加，另有维护费','No stacking, adds upkeep')]
  });
  const names=()=>({
    platform:[tr('站台','Layout'),'train'],hall:[tr('站厅','Hall'),'building'],transfer:[tr('换乘','Link'),'merge'],
    exit:[tr('站口','Exit'),'pin'],hub:[tr('枢纽','Hubs'),'building'],facility:[tr('设施','Items'),'gear'],blueprint:[tr('蓝图','Plans'),'book']
  });
  const finishes=()=>({
    theme:{classic:tr('经典','Classic'),porcelain:tr('瓷白','Ivory'),timber:tr('暖木','Timber'),industrial:tr('工业','Steel'),garden:tr('花园','Garden')},
    accent:{line:tr('线路色','Line'),jade:tr('青绿','Jade'),blue:tr('海蓝','Blue'),amber:tr('琥珀','Amber'),rose:tr('玫红','Rose')},
    light:{auto:tr('自动','Auto'),warm:tr('暖白','Warm'),cool:tr('冷白','Cool')}
  });
  const ornaments={bench:'station',plant:'tree',clock:'clock',sign:'lineTag',art:'sparkle',lamp:'sun'};
  const platformFloors=p=>[...new Set(p.platforms.flatMap(CM.StationDesign.platformFloors))];
  const decorFloors=p=>[...new Set([p.hall,...platformFloors(p),0])];
  const coGroup=(p,q)=>p.coGroups?.find(g=>g.includes(q.lid));
  const isReserve=q=>['mixed','twin','triple'].includes(q.pf);
  const specialForm=q=>isReserve(q)||q.pf==='stackSide'||q.pf==='stackIsland';
  const levelOf=(q,f)=>f!=null&&q.pf==='stackSide'&&CM.StationDesign.platformFloors(q).includes(f)?f:q.floor;
  const isTurn=q=>q.track==='tail'||q.track==='pocket';
  const endOf=q=>q.end===-1?-1:1;
  function heading(q,d){
    const i=mod(Math.round(q.angle*4/PI)+(d<0?4:0),8);
    return tr(['东','东南','南','西南','西','西北','北','东北'][i]+'端',['E','SE','S','SW','W','NW','N','NE'][i]+' end');
  }
  // 转过半周时只翻转局部端位，不把折返线瞬移到车站另一端。
  function rotate(q,angle){
    const next=mod(angle,PI);
    if(isTurn(q)&&Math.cos(next-q.angle)<0)q.end=-endOf(q);
    q.angle=next;delete q.autoAngle;
  }
  function rotateAuto(D,net,sid,item){
    const a=D.autoAngle(net,sid,item);
    if(Number.isFinite(a))rotate(item,a);
    item.autoAngle=true;
  }
  const shelf=k=>k==='decor'?'decor':k==='facility'?'facilities':k+'s';
  const tabOf=k=>k==='track'?'platform':k==='decor'?'facility':k;
  const icons={
    normal:'M3 8H49M3 16H49',
    passing:'M3 9H49M3 15H49M6 9L14 3H38L46 9M6 15L14 21H38L46 15',
    tail:'M3 7H46M3 17H46M19 7L33 17M19 17L33 7M46 4V10M46 14V20',
    pocket:'M3 8H13L20 4H49M3 16H13L20 20H49M9 8L17 12H40M9 16L17 12M40 9V15'
  };
  function railIcon(k){
    return h('span',{class:'sts-layout-icon','aria-hidden':'true',html:'<svg viewBox="0 0 52 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>'});
  }
  // 站台为实心横条，轨道为细线，叠式以分隔线标明独立楼层。
  const formNames=()=>({
    island:tr('岛式','Island'),side:tr('侧式','Side'),spanish:tr('一岛两侧','Spanish'),mixed:tr('一岛一侧','Mixed'),
    twin:tr('双岛式','Twin'),triple:tr('双岛三线','Twin · 3'),stackSide:tr('叠侧式','Split'),stackIsland:tr('叠岛式','Stacked')
  });
  const formSymbols={
    island:'-#-',side:'#--#',spanish:'#-#-#',mixed:'-#--#',twin:'-#--#-',triple:'-#-#-',
    stackSide:'#-|-#',stackIsland:'-#-|-#-'
  };
  function formIcon(key){
    const rows=formSymbols[key],step=32/rows.length;
    const art=Array.from(rows,(type,i)=>{
      const y=2+(i+.5)*step;
      if(type==='#')return '<rect x="6" y="'+(y-step*.42)+'" width="52" height="'+step*.84+'" rx="1.6" fill="currentColor"/><path d="M10 '+y+'h44" stroke="white" stroke-dasharray="3 3" opacity=".76"/>';
      if(type==='|')return '<path d="M0 '+y+'H64" stroke="currentColor" stroke-dasharray="3 3" opacity=".45"/>';
      return '<path d="M1 '+(y-1.1)+'h62m0 2.2H1" stroke="currentColor" stroke-width=".95" opacity=".82"/>';
    }).join('');
    return h('span',{class:'sts-form-icon','aria-hidden':'true',html:'<svg viewBox="0 0 64 36">'+art+'</svg>'});
  }
  const modes=()=>({plan:[tr('平面','Plan'),'view2d'],section:[tr('剖面','Side'),'layers'],'3d':['3D','view3d']});
  const periods=()=>({am:tr('早高峰','AM'),pm:tr('晚高峰','PM'),day:tr('平峰','Day'),night:tr('夜间','Night'),weekend:tr('周末','Weekend')});
  const C={in:'#2786dd',out:'#17a972',xfer:'#f09232',heavy:'#ef4b4f'};
  function norm(p,r=300){
    const d=Math.hypot(p.x,p.y);
    if(d>r){p.x=Math.trunc(p.x*r/d);p.y=Math.trunc(p.y*r/d);}
    return p;
  }
  function countCars(net,p){return (M.sysOf?.(net.lines[p.lid])?.carsBySize||CM.CFG.metro.carsBySize)[p.pl];}
  function availability(p){return [...new Set([0,p.hall,...platformFloors(p),...p.facilities.map(x=>x.floor)])].sort((a,b)=>b-a);}
  const pick=(kind,i)=>({kind,i});
  const at=(p,s)=>s&&p[shelf(s.kind)]?.[s.i];
  const samePair=(p,a,b)=>(p.a===a&&p.b===b)||(p.a===b&&p.b===a);
  const stationPart=k=>!['shop','hall','gate'].includes(k);
  // 垂直设施只连接有高差的楼层，同层仍可添加屏蔽门。
  const fixtureFloors=(p,k)=>platformFloors(p).filter(f=>k==='screen'||f!==p.hall);
  const floorName=(D,f)=>f==null?tr('全部','All'):f===0?tr('地面','G'):D.label(f);
  function stroke(ctx,points,color,weight,dash){
    ctx.beginPath();for(const [x,y] of points)ctx.lineTo(x,y);
    if(dash)ctx.setLineDash(dash);
    ctx.strokeStyle=color;ctx.lineWidth=weight;ctx.stroke();
    if(dash)ctx.setLineDash([]);
  }
  function rect(ctx,x,y,w,h,r,fill,line,lw=1){
    ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(x,y,w,h,Math.max(0,Math.min(w/2,h/2,r)));else ctx.rect(x,y,w,h);
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(line){ctx.strokeStyle=line;ctx.lineWidth=lw;ctx.stroke();}
  }
  function dot(ctx,x,y,r,fill,line,lw=1){
    ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fillStyle=fill;ctx.fill();
    if(line){ctx.strokeStyle=line;ctx.lineWidth=lw;ctx.stroke();}
  }
  function label(ctx,s,x,y,color,size=12,weight=650){
    ctx.font=weight+' '+size+'px "Microsoft YaHei",system-ui,sans-serif';ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(s,x,y);
  }
  // 在站台的局部坐标中绘制接轨区，剖面图仅显示纵向范围。
  function drawApproach(ctx,a,ly,L,tk,s,section,tint,edge,ink){
    if(isReserve(a)){
      const extra=CM.StationDesign.reserveLength(a);
      for(const end of [-1,1])for(const side of [-1,1]){
        const y=side*ly.tk*tk;
        stroke(ctx,[[L*end,y],[(L+extra*s)*end,y]],tint,clamp(tk*1.8,1.4,6));
      }
      CM.RailView.reserve(ly,ly.half,(a,b,c,d)=>stroke(ctx,[[a*s,b*tk],[c*s,d*tk]],ink,clamp(tk*1.65,1.2,5)));
      return;
    }
    const length=CM.StationDesign.trackLength(a)*s;
    if(!length)return;
    const sep=ly.tk*tk, gap=(ly.inner||0)*tk;
    const weight=clamp(tk*1.65,1.35,5);
    function path(points,c=tint){stroke(ctx,points,c,weight);}
    const approach=(sign,offset)=>{
      ctx.save();ctx.scale(sign,1);
      const x=L+length,start=L+1,branch=L+length*.2;
      const cap=y=>stroke(ctx,[[x,y-3],[x,y+3]],ink,2.4);
      if(section){
        stroke(ctx,[[start,0],[x,0]],edge,5);stroke(ctx,[[start,0],[x,0]],tint,2);
        if(!offset)cap(0);
      }else if(offset){
        for(const side of [-1,1]){
          const y=gap*side;
          path([[L,y],[x,y]],ink);
          const joint=[];
          for(let j=0;j<=12;j++){
            const t=j/12;
            joint.push([L+length*t,side*(sep+(gap-sep)*t*t*(3-2*t))]);
          }
          path(joint);
        }
      }else if(a.track==='tail'){
        const cut=L+Math.min(36*s,Math.max(17,length*.32)),b=L+length*.025;
        for(const side of [-1,1]){
          const y=sep*side;
          path([[L,y],[x,y]]);path([[b,y],[cut,-y]]);cap(y);
        }
      }else{
        const outer=Math.max(4.8*s,sep,5);
        for(const side of [-1,1]){
          const y=side*outer;
          path([[L,side*sep],[branch,y],[x,y]],ink);
          path([[L,side*sep],[branch,0]]);
        }
        path([[branch,0],[x,0]]);cap(0);
      }
      ctx.restore();
    };
    if(a.track==='passing')for(const sign of [1,-1])approach(sign,true);
    else approach(endOf(a),false);
  }
  function decorGlyph(ctx,d,x,y,active,section,pal,ink,ground,detail){
    if(!detail&&!active){dot(ctx,x,y,3,pal.accent,'#fff',.8);return;}
    ctx.save();ctx.translate(x,y);
    if(!section)ctx.rotate(d.angle||0);
    const edge=active?'#da8a12':pal.accent;
    dot(ctx,0,0,active?11:9,ground,edge,active?2.5:1.3);
    if(d.kind==='clock'){
      dot(ctx,0,0,5,ground,ink,1.4);stroke(ctx,[[0,-3],[0,0],[2,2]],ink,1.45);
    }else if(d.kind==='bench'){
      rect(ctx,-6,-4,12,8,2,pal.base,ink,1.3);stroke(ctx,[[-5,-1],[5,-1]],ink,1.2);
      for(const a of [-4,4])stroke(ctx,[[a,4],[a,6]],ink,1.7);
    }else if(d.kind==='sign'){
      stroke(ctx,[[-5,0],[5,0]],ink,2);stroke(ctx,[[2,-3],[5,0],[2,3]],ink,2);
    }else if(d.kind==='plant'){
      for(const [a,b] of [[-2.8,1],[2.8,1],[0,-2.5]])dot(ctx,a,b,3.4,'#409c72',ground,.85);
      stroke(ctx,[[0,0],[0,5]],ink,1.4);
    }else if(d.kind==='art'){
      stroke(ctx,[[0,-5],[4,0],[0,4],[-4,0],[0,-5]],ink,1.6);stroke(ctx,[[-4,6],[4,6]],ink,1.6);
    }else{
      dot(ctx,0,-2,3.8,pal.light,ink,1.25);stroke(ctx,[[0,2],[0,6]],ink,1.45);
    }
    if(active&&!section){
      stroke(ctx,[[12,0],[29,0]],edge,1.6);dot(ctx,32,0,5,edge,'#fff',1.4);
    }
    ctx.restore();
  }
  const storageKey='city-metro.station-plans.v1';
  function readLibrary(){
    try{
      const list=JSON.parse(localStorage.getItem(storageKey)||'[]');
      return Array.isArray(list)?list.filter(b=>typeof b?.name==='string'&&b.name.length<=48&&b.plan?.v===1&&['platforms','facilities','transfers','exits'].every(k=>Array.isArray(b.plan[k])&&b.plan[k].length<=64&&b.plan[k].every(v=>v&&typeof v==='object'))&&b.plan.platforms.length>0).slice(0,16):[];
    }catch{return [];}
  }
  class Studio {
    constructor(ui,sid,tab){
      const g=this.g=ui.g(),D=this.D=CM.StationDesign;
      this.ui=ui;this.net=g.draft?.net||g.net;this.sid=sid;this.st=this.net.stations[sid];
      this.plan=D.plan(this.net,sid,g.city);this.plan.facade=D.facade(this.st);this.initial=copy(this.plan);
      this.hubSites=CM.HubLinks.near(g.city,this.st,CM.HubLinks.year(g));
      const hub=this.hubSites.find(q=>this.plan.hubs?.some(l=>CM.HubLinks.key(l)===CM.HubLinks.key(q)))||this.hubSites[0];
      this.hubKey=hub&&CM.HubLinks.key(hub);
      this.speed=g.speed;this.focus=document.activeElement;
      this.tab='platform';this.selected=pick('platform',0);
      this.startTab=tab;this.lastTab='platform';this.expanded=new Set();this.pageScroll=new Map();
      this.view='plan';this.flow=false;this.period='am';this.level=null;this.zoom=1;this.tx=0;this.ty=0;this.yaw=-.45;this.pitch=.65;
      this.undo=[];this.redo=[];this.touches=new Map();this.cleanup=[];this.library=readLibrary();
      this.oldReports={};this.raf=0;this.pair=0;this.platform=0;
      this.spread=0;this.original=false;this.travelIndex=null;this.reversePair=false;
      this.homeAngle();
      this.root=h('div',{id:'station-studio',role:'dialog','aria-modal':'true','aria-label':tr('设计车站','Station design'),tabindex:-1});
      this.canvas=h('canvas',{id:'station-canvas','aria-label':tr('车站结构预览。拖空白处平移，双击聚焦，拖动端点转向','Station layout. Drag the background to pan. Double tap to zoom in. Drag the ends to rotate.')});
      this.ctx=this.canvas.getContext('2d');this.build();
    }
    open(){
      const {g,ui}=this;
      ui.tools?.keys?.clear();ui.setTooltip?.(null);
      if(this.speed>0)ui.setSpeed(0);
      ui.openScreen(this.root,()=>this.back(),'station-screen');
      this.readRoads();
      this.showMap=true;
      this.district=new CM.StationContext(this.g,this.st,this.roads);
      this.approaches=new CM.StationApproaches(this.net,this.sid,this.g.city);
      this.install();
      this.measure();
      if(this.startTab==='decor'){
        this.expanded.add('facade');this.sheet=2;this.switchTab('decor');
        if(this.root.matches('.stacked,.landscape')){
          const section=this.body.querySelector('[data-st="facade"]');
          this.body.scrollTop+=section.getBoundingClientRect().top-this.body.getBoundingClientRect().top-4;
        }
      }else if(this.startTab&&this.startTab!=='platform'&&Object.prototype.hasOwnProperty.call(names(),this.startTab))this.switchTab(this.startTab);
      else this.refresh(true);
      this.root.focus({preventScroll:true});
    }
    close(submitted=false,detached=false){
      if(this.dead)return;
      this.dead=true;this.cleanup.forEach(fn=>fn());this.cleanup.length=0;
      clearTimeout(this.noticeTimer);cancelAnimationFrame(this.raf);
      CM.StationScene?.release(this.ctx);this.district?.release();
      this.touches.clear();this.canvas.width=this.canvas.height=1;
      const {ui,g}=this;
      if(!detached)ui.closeScreen();
      this.root.remove();
      if(current===this)current=null;
      if(ui.g()!==g)return;
      if(this.speed>0&&!g.econ.failed&&!g.pending&&!g.jumping&&!g.settlementError&&!detached)ui.setSpeed(this.speed);
      if(detached)return;
      if(this.libraryChanged){ui._toKey=null;ui.renderToolOpts?.();}
      ui.refreshObjectPage?.();
      if(this.focus?.isConnected)this.focus.focus({preventScroll:true});
      if(submitted)ui.toast(tr('设计已加入建设草案','Station added to draft'),'good');
    }
    back(){
      if(this.original){this.comparePlan(false);return;}
      if(this.modal){this.dismiss();return;}
      if(this.drag){this.interrupt();return;}
      if(this.place){this.place=null;this.tip.className='sts-tip';this.refresh();return;}
      if(this.root.classList.contains('sts-collapsed')){this.collapse.click();return;}
      if(this.preview?.unchanged||same(this.initial,this.plan)){this.close();return;}
      this.ask(tr('离开设计器？','Leave designer?'),tr('这次改动尚未保存，已保存的蓝图会保留。','Unsaved edits will be lost. Your saved blueprints will remain.'),tr('放弃改动','Discard'),()=>this.close(),true);
    }
    apply(){
      if(this.drag||this.modal||this.original||this.applyBtn.disabled)return;
      if(this.preview.error){this.notify(this.preview.error,true);return;}
      if(this.ui.g()!==this.g||this.g.pending||this.g.jumping||this.g.draft?.liveSnap)return this.notify(tr('请等待当前操作完成','Wait for the current action to finish'),true);
      try{
        const out=this.D.apply(this.g,this.sid,copy(this.plan),{instantFinish:true});
        if(out?.error)return this.notify(out.error,true);
        if(out?.instant){
          this.ui.refreshStationLayers('decor');
          this.close();
          this.ui.toast(tr('车站装修已保存','Station appearance saved'),'good');
          return;
        }
      }catch(e){return this.notify(e.message,true);}
      if(this.g.tutorial)CM.Tutorial?.studio?.(this,true);
      this.close(true);
    }
    build(){
      const undo=this.undoBtn=btn('undo',tr('撤销','Undo'),()=>this.step(false),'undo','icon',true);
      const redo=this.redoBtn=btn('redo',tr('重做','Redo'),()=>this.step(true),'redo','icon',true);
      const back=btn('back',tr('返回','Back'),()=>this.back(),'back','icon',true);
      this.title=h('strong',{title:this.st.name,'data-no-i18n':true},this.st.name);
      this.money=cls('estimate');this.applyBtn=btn('apply',tr('加入草案','Apply'),()=>this.apply(),'check','primary');
      this.applyText=this.applyBtn.querySelector('.sts-btn-label');
      const head=cls('head',back,cls('title',this.title,text(tr('车站设计','Station design'),'small')),
        cls('history',undo,redo),this.money,this.applyBtn);
      this.views=cls('views');
      this.mapToggle=btn('map',tr('周边地图','City map'),()=>{
        this.showMap=!this.showMap;
        this.mapToggle.setAttribute('aria-pressed',String(this.showMap));this.draw();
      },'map','icon',true);
      this.zoomCtl=cls('tools',this.mapToggle,btn('zoom-out',tr('缩小','Zoom out'),()=>this.zoomAt(.82),'minus','icon',true),
        btn('center',tr('显示全站','Fit station'),()=>{this.fit();this.draw();},'locate','icon',true),
        btn('zoom-in',tr('放大','Zoom in'),()=>this.zoomAt(1.22),'plus','icon',true));
      this.viewFlow=btn('tab-flow',tr('客流','Flow'),()=>this.switchTab(this.tab==='flow'?this.lastTab:'flow'),'flow','flow');
      this.collapse=btn('collapse',tr('全屏预览','Full preview'),()=>{
        this.interrupt();
        const full=this.root.classList.toggle('sts-collapsed');
        this.updateCollapse();
        if(!full)this.focusProperties();
        this.animate(this.deck,[{opacity:.7},{opacity:1}]);
      },'expand','icon',true);
      this.split=btn('spread',tr('分层展开','Separate floors'),()=>{
        this.interrupt();this.spread=this.spread&&this.level==null?0:1;this.level=null;
        this.refresh();this.frameStation();
      },'layers','split');
      this.compare=btn('original',tr('查看原方案','View original'),()=>this.comparePlan(!this.original),'eye','compare');
      this.splitLabel=this.split.querySelector('.sts-btn-label');
      this.compareLabel=this.compare.querySelector('.sts-btn-label');
      this.legend=cls('legend');this.levels=cls('levels');this.tip=cls('tip');this.tip.setAttribute('role','status');
      this.levels.setAttribute('aria-label',tr('显示楼层','Visible floors'));
      this.stage=cls('stage',this.canvas,this.legend,this.tip);
      this.foot=cls('foot',this.levels,this.zoomCtl);
      this.deck=cls('deck',cls('viewbar',this.views,this.split,this.compare,this.viewFlow,this.collapse),this.stage,this.foot);
      this.tabs=cls('tabs');this.status=cls('status');this.status.setAttribute('aria-live','polite');
      this.sheet=1;
      this.grip=btn('sheet','',()=>this.setSheet(this.sheet===1?0:1),'','sts-grip',true);
      this.grip.append(h('i',{'aria-hidden':'true'}),this.selection=text('','b'),this.detail=text('','small'),ic('chev',16));
      this.body=cls('body');this.body.id='station-properties';
      this.grip.setAttribute('aria-controls',this.body.id);
      this.impact=cls('impact');this.impact.hidden=true;
      this.sheetHead=cls('sheet-head',this.grip);
      this.panel=cls('panel',this.sheetHead,this.tabs,this.status,this.body,this.impact);
      this.baseline=cls('baseline');
      this.baseline.tabIndex=0;
      this.baseline.setAttribute('role','region');
      this.baseline.setAttribute('aria-label',tr('原方案','Original'));
      this.baseline.hidden=true;
      this.work=cls('work',this.deck,this.panel,this.baseline);
      head.append(cls('readonly',ic('eye',16),tr('原方案 · 只读','Original · Read only')));
      this.root.append(head,this.work);
      for(const [id,[title,icon]] of Object.entries(modes()))this.views.append(btn('view-'+id,title,()=>{
        if(this.view===id)return;
        this.changeView(id);
      },icon));
      for(const [id,[title,icon]] of Object.entries(names())){
        if(id==='hub'&&!this.hubSites.length&&!this.plan.hubs?.length)continue;
        if(id==='transfer'&&this.plan.platforms.filter(q=>q.lid).length<2)continue;
        this.tabs.append(btn('tab-'+id,title,()=>this.switchTab(id),icon));
      }
      this.tabs.style.setProperty('--count',this.tabs.childElementCount);
      this.views.setAttribute('aria-label',tr('预览视角','Preview'));
      this.tabs.setAttribute('aria-label',tr('车站设计','Station design'));
      this.tabs.setAttribute('role','group');
      this.views.setAttribute('role','group');
    }
    // 改建前只参与显示。共用相机，禁止点选、放置及提交，不把历史图纸覆盖到正在编辑的方案。
    comparePlan(on){
      if(on&&(this.place||this.compare.disabled))return;
      this.interrupt();this.original=on;this.lastTap=this.transition=this.bounds=null;
      if(on){
        this.editLevel=this.level;this.editScroll=this.body.scrollTop;
        if(!availability(this.initial).includes(this.level))this.level=null;
      }else this.level=this.editLevel;
      this.root.classList.toggle('original',on);
      this.panel.inert=this.tabs.inert=on;
      this.panel.hidden=on;this.baseline.hidden=!on;
      this.tip.className='sts-tip';this.refresh();
      if(on)this.showBaseline();
      else this.body.scrollTop=this.editScroll;
      this.animate(this.canvas,[{opacity:.62},{opacity:1}],145);
    }
    // 只读摘要只取进入设计器时的图纸与对应客流，不创建带编辑回调的控件。
    showBaseline(){
      const p=this.initial,r=this.before,level=f=>floorName(this.D,f);
      const row=(name,value)=>cls('fact',text(name),text(value,'b'));
      const facts=[];
      if(this.link){
        const {lines,path,common}=this.link;
        facts.push(row(lines.map(q=>this.lineName(q.lid)).join(' → '),
          common?tr('共用站台','Shared platform'):path?path.label+' · '+seconds(trip(path)):'—'));
      }
      if(this.flow&&r)facts.push(row(periods()[this.period],tr('进站 ','In ')+num(r.in)+tr(' · 出站 ',' · Out ')+num(r.out)+perHour()));
      const facade=this.D.facadeName('style',p.facade?.style);
      const decor=row(tr('装修','Decor'),facade+' · '+this.D.finishSummary(p));
      const hall=row(tr('主站厅','Concourse'),level(p.hall)+' · '+p.size);
      const exits=row(tr('出入口','Exits'),p.exits.length);
      const facilities=row(tr('运营设施','Equipment'),p.facilities.length+tr(' 组',' sets'));
      const rows={hall,exit:exits,facility:facilities,decor};
      if(rows[this.tab])facts.push(rows[this.tab]);
      const names=formNames();
      const priority=this.link?.lines||[p.platforms[this.platform]];
      for(const q of [...priority,...p.platforms.filter(q=>!priority.includes(q))]){
        const shared=p.transfers.some(t=>t.kind==='shared'&&(t.a===q.lid||t.b===q.lid));
        const form=shared?tr('双岛同台','Cross-platform'):names[q.pf];
        const track=q.track&&q.track!=='normal'?this.D.trackInfo(this.net,this.sid,q).name:null;
        const label=[this.D.platformFloors(q).map(level).join('/'),form,track,q.width+' m',M.sysId(this.net.lines[q.lid])==='brt'?tr('单辆停靠','Single bus'):countCars(this.net,q)+tr(' 节',' cars')];
        facts.push(cls('fact sts-platform-fact',this.swatch(q.lid),text(this.lineName(q.lid)),text(label.filter(Boolean).join(' · '),'b')));
      }
      for(const [key,node] of Object.entries(rows))if(key!==this.tab)facts.push(node);
      this.baseline.replaceChildren(...facts);this.baseline.scrollTop=0;
    }
    changeView(id){
      this.interrupt();this.lastTap=this.transition=null;this.place=null;
      const anchored=this.tx||this.ty||this.zoom!==1;
      const old=this.transform(this.shown||this),a=this.focusCenter();
      const [x,y]=old.point(a);
      this.view=id;this.shown=null;this.tip.className='sts-tip';
      if(id==='3d'&&this.tab==='exit')this.level=0;
      this.zoom=Math.min(this.zoom,id==='section'?7:18);
      if(id==='3d'&&this.homeYaw==null)this.homeAngle();
      this.refresh();
      if(this.tab==='transfer')this.frameStation();
      else if(anchored&&this.w&&this.h){
        const [u,v]=this.transform().point(a);
        const pad=Math.min(48,this.h*.22,this.w*.22);
        this.tx+=clamp(x,pad,this.w-pad)-u;
        this.ty+=clamp(y,pad,this.h-pad)-v;
      }
      this.animate(this.canvas,[{opacity:.56},{opacity:1}],165);
    }
    focusCenter(){
      const p=this.original?this.initial:this.plan,s=this.selected;
      const link=this.link;
      if(link){
        const [x,y]=link.lines;
        return {x:(x.x+y.x)/2,y:(x.y+y.y)/2,floor:(x.floor+y.floor)/2};
      }
      if(s?.kind==='hall')return {x:0,y:0,floor:p.hall};
      const q=at(p,s);
      if(q)return {...q,floor:levelOf(q,this.level)??0};
      const {cx:x,cy:y}=this.extents();
      return {x,y,floor:this.level??0};
    }
    frameStation(){
      if(!this.w||!this.h)return;
      this.bounds=null;this.tx=this.ty=0;this.zoom=1;
      const p=this.original?this.initial:this.plan,link=this.link;
      if(link&&this.level==null&&this.view!=='section'){
        const tf=this.transform(),center=this.focusCenter();
        const [x,y]=tf.point(center);
        let rx=24,ry=22;
        for(const q of link.lines){
          const span=this.D.deck(this.net,p,q).half*.94;
          for(const sign of [-1,1]){
            const [u,v]=tf.point({...q,x:q.x+sign*Math.cos(q.angle)*span,y:q.y+sign*Math.sin(q.angle)*span});
            rx=Math.max(rx,Math.abs(u-x));ry=Math.max(ry,Math.abs(v-y));
          }
        }
        const k=clamp(Math.min((this.w-48)/(2*rx),(this.h-56)/(2*ry)),.78,1.72);
        this.zoom=k;
        const [u,v]=this.transform().point(center);
        this.tx=this.w/2-u;this.ty=this.h/2-v;
      }
      this.draw();
    }
    // 竖屏保留当前对象摘要。向上拖动可展开大面板，向下拖动只保留工具页签。
    setSheet(size){
      if(this.modal||this.drag||!this.root.classList.contains('stacked'))return;
      this.sheet=clamp(size,0,2);
      this.updateCollapse();
      if(this.sheet)this.focusProperties();
      this.scrollCue(true);
      this.animate(this.panel,[{transform:'translateY(9px)',opacity:.78},{transform:'none',opacity:1}]);
    }
    focusProperties(){
      if(this.selected?.kind==='decor')this.focusDecor();
      else if(this.selected?.kind==='facility')this.focusItem();
    }
    selectionLabel(){
      const s=this.selected,a=at(this.plan,s),level=f=>floorName(this.D,f);
      if(this.flow){
        const q=this.report?.facilities?.[this.report.bottleneckId];
        return [q?types()[q.kind][0]+' '+ratio(q.ratio):tr('客流预览','Flow preview'),periods()[this.period]];
      }
      if(this.link)return [this.link.lines.map(q=>this.lineName(q.lid)).join(' → '),this.link.path?this.link.path.label+' · '+seconds(trip(this.link.path)):
        this.link.common?tr('共用站台','Shared platform'):tr('检查换乘连接','Check connection')];
      if(this.place)return [tr('点图放置','Tap to place'),level(this.place.floor)];
      if(a){
        const angle=mod(Math.round((a.angle||0)*180/PI),s.kind==='platform'?180:360)+'°';
        if(s.kind==='platform')return [this.lineName(a.lid),this.D.platformFloors(a).map(level).join('/')+' · '+a.width+' m · '+angle];
        if(s.kind==='exit'){
          const exit=this.report?.exits?.[s.i];
          const detail=exit?.direct?CM.Fac.accessLabel(exit.direct,true):
            exit&&!exit.connected?tr('未接入道路或设施','No road or facility'):Math.round(Math.hypot(a.x,a.y))+' m · '+angle;
          return [code(s.i)+tr(' 号口',' exit'),detail];
        }
        if(s.kind==='facility'){
          const f=this.report?.facilities?.[s.i];
          const tail=f?.cap?ratio(f.ratio)+' · '+seconds(f.queue):effects()[a.kind][0];
          return [types()[a.kind][0]+' × '+a.count,level(a.floor)+' · '+tail];
        }
        if(s.kind==='decor')return [this.D.decorName(a.kind),level(a.floor)+' · '+angle];
      }
      if(s?.kind==='hall')return [tr('主站厅','Main hall'),level(this.plan.hall)+' · '+this.plan.size];
      if(this.tab==='decor')return [tr('车站装修','Decor'),this.D.facadeName('style',this.plan.facade.style)];
      return [names()[tabOf(this.tab)]?.[0]||'',this.level==null?'':level(this.level)];
    }
    updateCollapse(){
      this.split.hidden=this.view!=='3d'||this.hubLevels(this.original?this.initial:this.plan).length<2;
      this.split.setAttribute('aria-pressed',String(!!this.spread&&this.level==null));
      this.splitLabel.textContent=this.spread&&this.level==null?tr('合拢','Fold'):tr('分层','Split');
      this.split.title=this.spread&&this.level==null?tr('恢复实际层高','Use actual heights'):tr('分层展开','Separate floors');
      this.split.setAttribute('aria-label',this.split.title);
      this.compare.setAttribute('aria-pressed',String(this.original));
      this.compareLabel.textContent=this.original?tr('返回设计','Resume'):tr('原方案','Before');
      this.compare.title=this.original?tr('返回当前设计','Resume design'):tr('查看改建前的车站','View original station');
      this.compare.setAttribute('aria-label',this.compare.title);
      const hidden=this.root.classList.contains('sts-collapsed');
      // 全屏也须保留放置提示、取消和校验入口。
      if(hidden&&this.status.parentNode!==this.deck)this.deck.append(this.status);
      else if(!hidden&&this.status.parentNode!==this.panel)this.panel.insertBefore(this.status,this.body);
      this.collapse.classList.toggle('is-on',hidden);
      this.collapse.title=hidden?tr('退出全屏预览','Exit full preview'):tr('全屏预览','Full preview');
      this.collapse.setAttribute('aria-label',this.collapse.title);
      this.collapse.setAttribute('aria-expanded',String(!hidden));
      this.root.dataset.sheet=this.sheet;
      // 竖屏把线路与配线放到抽屉标题行，八种站台形式无需滚动即可选择。
      if(this.platformRow){
        if(this.sheet&&this.root.classList.contains('stacked')){
          if(this.platformRow.parentNode!==this.sheetHead)this.sheetHead.prepend(this.platformRow);
        }else if(this.platformRow.parentNode!==this.body)this.body.prepend(this.platformRow);
      }
      if(!this.original&&this.root.classList.contains('stacked')){
        const [title,detail]=this.selectionLabel();
        this.selection.textContent=title;
        this.detail.textContent=this.impact.hidden||this.place||this.flow||this.selected?.kind==='exit'?detail:
          this.platformRow?this.impact.dataset.change:this.impact.title||detail;
        this.detail.title=this.impact.hidden?detail:this.impact.title;
        this.grip.title=this.sheet===0?tr('展开属性','Show properties'):this.sheet===1?tr('收起属性 · 上滑展开更多','Hide properties · Swipe up for more'):tr('恢复面板高度','Restore panel height');
        this.grip.setAttribute('aria-label',[title,this.detail.textContent,this.grip.title].join(' '));
        this.grip.setAttribute('aria-expanded',String(this.sheet!==0));
      }
      this.resize();
    }
    switchTab(tab){
      if(tab==='transfer'&&!this.tabs.querySelector('[data-st=tab-transfer]'))tab='platform';
      if(tab==='flow'&&this.tab!=='flow'){this.lastTab=this.tab;this.lastLevel=this.level;}
      this.interrupt();
      const old=this.tab;
      this.lastTap=null;
      this.pageScroll.set(old,this.body.scrollTop);
      this.place=null;this.tab=tab;this.flow=tab==='flow';
      if(this.sheet===0)this.sheet=1;
      if(this.tip)this.tip.className='sts-tip';
      if(tab==='platform'||tab==='track')this.selected=pick('platform',this.platform);
      if(tab==='hall')this.selected=pick('hall',0);
      if(['exit','facility','decor'].includes(tab))this.selected=pick(tab,this.selected?.kind===tab?this.selected.i:this.remembered?.[tab]||0);
      if(['flow','blueprint','transfer','hub'].includes(tab))this.selected=null;
      if(this.root.classList.contains('sts-collapsed'))this.root.classList.remove('sts-collapsed');
      if(tab==='transfer'){this.travelIndex=null;this.reversePair=false;}
      if(tab==='hub'||old==='hub')this.fit();
      this.level=old==='flow'&&tab===this.lastTab?this.lastLevel??null:this.view==='3d'&&tab==='exit'?0:null;this.refresh();
      if(tab==='transfer')this.frameStation();
      this.body.scrollTop=old==='flow'&&tab===this.lastTab?(this.pageScroll.get(tab)||0):0;
      this.animate(this.body,[{opacity:.56,transform:'translateY(5px)'},{opacity:1,transform:'none'}]);
    }
    animate(el,frames,ms=175){
      if(!el?.animate||CM.Settings?.reducedMotion?.()||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
      el.animate(frames,{duration:ms,easing:'cubic-bezier(.2,.75,.25,1)'});
    }
    focusItem(){
      const target=this.body.querySelector('[data-st="item"]')?.closest('.sts-group');
      if(target&&target.getBoundingClientRect().bottom>this.body.getBoundingClientRect().bottom)
        this.body.scrollTop+=target.getBoundingClientRect().top-this.body.getBoundingClientRect().top-6;
    }
    disclosure(id,label,summary,render){
      const open=this.expanded.has(id);
      const b=btn(id,label,()=>{
        const top=b.getBoundingClientRect().top-this.body.getBoundingClientRect().top;
        if(open)this.expanded.delete(id);else this.expanded.add(id);
        this.refresh();
        const next=this.body.querySelector('[data-st="'+id+'"]');
        if(!next)return;
        this.body.scrollTop+=next.getBoundingClientRect().top-this.body.getBoundingClientRect().top-(open?top:4);
        if(!open)this.animate(next.nextElementSibling,[{opacity:.2,transform:'translateY(-5px)'},{opacity:1,transform:'none'}]);
      },'','disclose');
      b.append(text(summary,'small'),ic('chev',16));b.setAttribute('aria-expanded',String(open));
      this.body.append(b);
      if(open)render();
    }
    notify(message,bad=false){
      const visible=this.tip.classList.contains('show');
      this.tip.textContent=message;this.tip.className='sts-tip show'+(bad?' bad':'');if(!visible)this.animate(this.tip,[{opacity:0},{opacity:1}]);
      clearTimeout(this.noticeTimer);this.noticeTimer=setTimeout(()=>{this.tip.className='sts-tip';},bad?4400:2300);
    }
    ask(title,detail,ok,action,danger=false,input=null){
      if(this.modal)return;
      this.previous=document.activeElement;
      const cancel=btn('cancel',tr('取消','Cancel'),()=>this.dismiss());
      const yes=btn('confirm',ok,()=>{if(input&&!input.value.trim()){input.focus();return;}this.dismiss();action(input?.value.trim());},'',danger?'danger':'primary');
      const box=cls('box',text(title,'strong'),text(detail,'p'),input,cls('row',cancel,yes));
      this.modal=cls('overlay',box);this.root.append(this.modal);
      this.modal.setAttribute('role','dialog');this.modal.setAttribute('aria-modal','true');this.modal.setAttribute('aria-label',title);
      this.animate(box,[{opacity:.3,transform:'scale(.97) translateY(4px)'},{opacity:1,transform:'none'}]);
      this.work.inert=this.root.firstElementChild.inert=true;
      this.modal.addEventListener('click',e=>{if(e.target===this.modal)this.dismiss();});
      if(input)input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)yes.click();});
      (input||cancel).focus({preventScroll:true});input?.select?.();
    }
    dismiss(){
      this.modal?.remove();this.modal=null;
      this.work.inert=this.root.firstElementChild.inert=false;
      if(this.previous?.isConnected)this.previous.focus({preventScroll:true});
    }
    // 默认模板沿用蓝图库的内容标识。删除一份副本不应取消另一份相同蓝图的默认状态。
    templateToggle(b,i){
      const T=this.D.templates,item=T?.item(b);
      if(!item)return null;
      const {id,type}=item,active=T.defaultId(type)===id;
      const label=({underground:tr('地下','Underground'),surface:tr('地面','Surface'),elevated:tr('高架','Elevated')})[type];
      const node=toggle('default-'+i,active?tr('已默认','Default'):tr('设默认','Set default'),active,()=>{
        if(!T.setDefault(type,active?'':id))return this.notify(tr('默认模板未能保存','Cannot save default'),true);
        this.libraryChanged=true;this.refresh();
        this.notify(label+' · '+(active?tr('已取消默认模板','Default cleared'):tr('新建站默认使用这份蓝图','Default for new stations')));
      },'','template-default');
      node.title=label+' · '+(active?tr('取消默认建站模板','Clear default for new stations'):tr('设为默认建站模板','Use for new stations'));
      node.setAttribute('aria-label',node.title);
      return node;
    }
    saveLibrary(items){
      try{
        const T=this.D.templates;
        const removed=T?this.library.filter(b=>!items.includes(b)).map(b=>T.item(b)).filter(b=>b&&T.defaultId(b.type)===b.id):[];
        localStorage.setItem(storageKey,JSON.stringify(items));
        this.library=items;this.libraryChanged=true;T?.invalidate();
        for(const {id,type} of removed){
          if(!items.some(b=>T.item(b)?.id===id))T.setDefault(type,'');
        }
        this.refresh();return true;
      }
      catch(e){this.notify(tr('本机空间不足或存储不可用，蓝图未保存','Storage unavailable. Blueprint was not saved.'),true);return false;}
    }
    save(){
      if(this.preview.error)return this.notify(this.preview.error,true);
      if(this.library.length>=16)return this.notify(tr('最多保存 16 份蓝图，请先删除一份','Delete a blueprint to make room for another.'),true);
      const name=h('input',{type:'text',maxlength:28,value:(this.st.name+' · '+(this.library.length+1)).slice(0,28),'aria-label':tr('蓝图名称','Blueprint name')});
      this.ask(tr('保存蓝图','Save blueprint'),tr('保存在此设备上，可以应用到其他城市。','Available to other cities on this device.'),tr('保存','Save'),value=>{
        const plan=copy(this.plan);delete plan.coGroups;delete plan.hubs; // 共线关系由套用时的本站线路决定。
        if(plan.facade)delete plan.facade.renov; // 翻新日期不跨站复制。
        if(this.saveLibrary([{name:value,plan},...this.library]))this.notify(tr('蓝图已保存','Blueprint saved'));
      },false,name);
    }
    state(){
      return {plan:copy(this.plan),selected:this.selected&&{...this.selected},platform:this.platform};
    }
    step(redo){
      if(this.original)return;
      const [from,to]=redo?[this.redo,this.undo]:[this.undo,this.redo];if(!from.length)return;
      this.interrupt();
      to.push(this.state());Object.assign(this,from.pop());
      this.bounds=null;this.level=null;this.place=this.transition=null;this.refresh(true);
      if(this.tab==='transfer')this.frameStation();
      this.animate(redo?this.redoBtn:this.undoBtn,[{transform:'scale(.85)'},{transform:'scale(1)'}]);
      if(this.h>150)this.notify(redo?tr('已重做','Redone'):tr('已撤销','Undone'));
    }
    edit(fn){
      this.place=null;
      const prev=this.state();
      try{const p=fn(this.plan);if(p?.platforms)this.plan=p;}
      catch(e){Object.assign(this,prev);this.refresh();this.notify(e.message,true);return;}
      this.commit(prev);
    }
    commit(prev){
      const from=prev.plan,to=this.plan;
      const platformsChanged=!same(from.platforms,to.platforms),hallChanged=from.hall!==to.hall;
      // 改站厅到 B1 也可能变为平层站，须和改站台层一样校正自动闸机。
      if(!this.loadingPlan&&(platformsChanged||hallChanged))this.D.syncChanged(to,from,this.net);
      const sel=this.selected;
      if(!this.loadingPlan&&sel?.kind==='facility'&&to.facilities.length>=from.facilities.length){
        const f=to.facilities[sel.i],old=from.facilities[sel.i];
        if(f&&(!old||f.x!==old.x||f.y!==old.y||f.floor!==old.floor)){
          this.D.snapFixture(this.net,to,f,!old);
        }
      }
      const transfersChanged=!same(from.transfers,to.transfers);
      if(platformsChanged&&!hallChanged&&!transfersChanged&&from.size===to.size&&same(from.facilities,to.facilities)){
        for(let i=0;i<to.platforms.length;i++){
          const a=from.platforms[i],b=to.platforms[i];
          if(a&&a.lid===b.lid&&a.floor===b.floor&&!same(a,b))this.D.alignAccess(to,a,b,this.net);
        }
      }
      if(!this.loadingPlan&&(platformsChanged||hallChanged||transfersChanged)){
        const pair=q=>q.transfers.find(t=>t.kind==='shared');
        if(!same(pair(from),pair(to))&&!this.st.design&&!from.facilities.some(f=>f.pinned)&&
          same(from.facilities,this.D.auto(from,null,null,this.net).facilities)){
          to.facilities=this.D.auto(to,null,null,this.net).facilities;
        }
        if(hallChanged||from.platforms.some((a,i)=>a.floor!==to.platforms[i]?.floor))
          this.D.connectHall(to,this.net);
      }
      if(!same(prev.plan,this.plan)){
        if(!this.manualMove)this.animatePlan(from);
        this.undo.push(prev);if(this.undo.length>120)this.undo.shift();
        this.redo.length=0;
      }
      if(!this.tx&&!this.ty&&this.zoom===1&&!this.manualMove)this.bounds=null;
      this.refresh(true);
      if(transfersChanged&&this.tab==='transfer')this.frameStation();
    }
    animatePlan(from){
      this.transition=null;
      if(CM.Settings?.reducedMotion?.()||this.loadingPlan||from.platforms.length!==this.plan.platforms.length)return;
      if(!same(from.platforms,this.plan.platforms)||from.hall!==this.plan.hall||!same(from.transfers,this.plan.transfers)){
        this.transition={from,start:performance.now()};
      }
    }
    scrollCue(measure=false){
      const el=this.body;
      if(measure&&this.tab==='platform'&&el.clientHeight){
        // 首屏不足一行时，提示和下组控件留到滚动区。手指滚动中不改变排版。
        const next=el.querySelector('.sts-form-group + *');
        if(next){
          const top=next.getBoundingClientRect().top-el.getBoundingClientRect().top+el.scrollTop-(parseFloat(next.style.marginBlockStart)||0);
          const remaining=el.clientHeight-top;
          next.style.marginBlockStart=remaining>0&&remaining<next.offsetHeight+5?Math.ceil(remaining)+'px':'';
        }
      }
      this.panel.classList.toggle('below',el.scrollHeight-el.clientHeight-el.scrollTop>6);
    }
    floorCue(reveal=false){
      const el=this.levels;
      const current=reveal&&el.querySelector('[aria-pressed=true]');
      if(current){
        const r=current.getBoundingClientRect(),box=el.getBoundingClientRect();
        if(r.x<box.x)el.scrollLeft+=r.x-box.x;
        else if(r.right>box.right)el.scrollLeft+=r.right-box.right;
        if(r.top<box.top)el.scrollTop+=r.top-box.top;
        else if(r.bottom>box.bottom)el.scrollTop+=r.bottom-box.bottom;
      }
      el.classList.toggle('more-left',el.scrollLeft>2);
      el.classList.toggle('more-right',el.scrollWidth-el.clientWidth-el.scrollLeft>2);
    }
    measure(){
      const v=this.ui.viewport?.()||{left:0,top:0,right:innerWidth,bottom:innerHeight},w=Math.floor(v.right-v.left),h=Math.floor(v.bottom-v.top);
      const key=[v.top,v.left,w,h].join();
      if(this.viewportKey===key)return;
      this.viewportKey=key;
      const wide=w>h*1.16&&h<590&&w>=460;
      Object.assign(this.root.style,{top:v.top+'px',left:v.left+'px',width:w+'px',height:h+'px'});
      this.root.classList.toggle('landscape',wide);
      this.root.classList.toggle('stacked',w<830&&!wide);
      this.root.classList.toggle('mini',w<370||h<410);
      this.root.classList.toggle('narrow',w<366);
      this.root.classList.toggle('short',h<304);
      this.root.classList.toggle('short-sheet',!wide&&w<830&&h<493);
      this.root.classList.toggle('tight-deck',wide&&w<640);
      const desktop=!wide&&w>=830;
      const redraw=this.desktop!=null&&this.desktop!==desktop;
      this.desktop=desktop;
      if(desktop&&this.tabs.parentNode!==this.work){
        this.work.append(this.tabs);this.deck.insertBefore(this.levels,this.stage);
      }else if(!desktop&&this.tabs.parentNode!==this.panel){
        this.panel.insertBefore(this.tabs,this.body);
        if(this.status.parentNode===this.panel)this.panel.insertBefore(this.tabs,this.status);
        this.foot.prepend(this.levels);
      }
      if(this.preview&&(redraw||this.place&&this.returnSheet==null&&this.root.classList.contains('stacked')))this.refresh();
      if(this.link)this.frameStation();
      this.root.classList.toggle('english',CM.I18n?.get()==='en');
      this.updateCollapse();
    }
    refresh(changed=false){
      if(this.dead)return;
      const p=this.plan;
      const shownHub=this.hubState(this.original?this.initial:p);
      if(shownHub?.key!==this.hub?.key)this.bounds=null;
      this.hub=shownHub;
      this.platform=clamp(this.platform,0,p.platforms.length-1);
      if(this.selected&&!['hall'].includes(this.selected.kind)&&!at(p,this.selected))this.selected=null;
      if(this.level!=null&&!this.hubLevels(this.original?this.initial:p).includes(this.level))this.level=null;
      this.flow=this.tab==='flow';
      this.foot.dataset.tip=this.original?tr('拖动平移 · 双击聚焦','Drag to pan · Double-click to zoom'):this.place?tr('点按或拖动放置，Esc 取消','Tap or drag to place · Esc cancels'):
        this.view==='3d'?tr('左键平移 · 右键旋转 · 双击聚焦','Drag to pan · Right-drag to orbit · Double-click to focus'):
        this.view==='section'?tr('选中站台后上下拖动换层','Select a platform and drag vertically to move it'):
        tr('点选后拖动 · 拖空白处平移 · 双击聚焦','Select then drag · Drag background to pan · Double-click to focus');
      if(this.selected?.kind){(this.remembered??={})[this.selected.kind]=this.selected.i;}
      const pos=this.body.scrollTop, focus=this.root.contains(document.activeElement)&&document.activeElement.dataset.st;
      this.canvas.title=this.view==='3d'?tr('左键拖空白处平移，右键或 Alt + 左键拖动旋转、俯仰，双击聚焦','Left-drag empty space to pan. Right-drag or Alt-drag to orbit and tilt. Double-click to zoom.'):tr('拖动平移，双击聚焦','Drag to pan, double-click to zoom');
      this.mapToggle.hidden=this.view==='section'||!!this.hub;this.mapToggle.setAttribute('aria-pressed',String(this.showMap));
      this.root.dataset.view=this.view;this.root.dataset.tab=this.tab;
      if(changed||!this.preview){
        this.revision=(this.revision||0)+1;
        this.modified=!same(this.initial,p);
        this.preview=this.D.check(this.g,this.sid,copy(p),this.initial);
        this.report=null;this.before=null;
      }
      if(!this.report&&(!this.preview.finishOnly&&this.modified||['flow','exit','facility','transfer','hub'].includes(this.tab)))this.readReport();
      const visiblePlan=this.original?this.initial:p;
      this.link=this.resolveLink(visiblePlan,this.original?this.before:this.report);
      const {error,warn,cost}=this.preview;
      const oldCost=this.money.textContent,oldDisabled=this.applyBtn.disabled;
      this.undoBtn.disabled=this.original||!this.undo.length;this.redoBtn.disabled=this.original||!this.redo.length;
      this.compactCompare(error);
      const cosmetic=this.preview.finishOnly&&(!this.preview.unchanged||this.tab==='decor');
      const instant=cosmetic&&!this.g.draft;
      const action=instant?tr('保存装修','Save'):tr('加入草案','Apply');
      if(this.applyText.textContent!==action){
        this.applyText.textContent=this.applyBtn.title=action;
        this.applyBtn.setAttribute('aria-label',action);
      }
      this.applyBtn.disabled=this.original||!!this.preview.unchanged||!!this.place||!!error||!this.modified;
      this.money.replaceChildren(text(cosmetic?tr('装修','Decor'):tr('预计增量','Estimate'),'small'),
        text(error?'—':cosmetic?tr('免费','Free'):(cost>0&&this.modified?'+':'')+U.fmtMoney(this.modified?cost||0:0,1),'b'));
      this.money.title=cosmetic?tr('装修免费，不增加维护费','No construction or maintenance costs for decor'):
        tr('不含区间改线及配车，以建设草案为准','Excludes track and train costs. See construction draft for total.');
      if(changed&&oldCost&&this.money.textContent!==oldCost)this.animate(this.money,[{opacity:.6,transform:'translateY(3px)'},{opacity:1,transform:'none'}],210);
      if(oldDisabled&&!this.applyBtn.disabled)this.animate(this.applyBtn,[{transform:'scale(.94)'},{transform:'scale(1.035)'},{transform:'scale(1)'}],240);
      const placing=this.place;
      const object=placing&&!placing.move?(placing.decor?this.D.decorName(placing.kind):placing.kind==='exit'?tr('站口','Exit'):types()[placing.kind][0]):'';
      if(!placing)this.hover=null;
      if(placing&&this.returnSheet==null&&this.root.classList.contains('stacked')){
        this.returnSheet=this.sheet;this.sheet=0;
      }else if(!placing&&this.returnSheet!=null){
        this.sheet=Math.min(this.returnSheet,1);this.returnSheet=null;
      }
      const prompt=(object?floorName(this.D,placing.floor)+' · '+object+' · ':'')+tr('点按或拖动放置','Tap or drag to place');
      const issue=this.original?'':this.place?prompt:error||warn;
      this.status.hidden=!issue;
      this.status.classList.toggle('is-error',!!error&&!this.place&&!this.original);
      this.status.classList.toggle('is-place',!!this.place);
      this.root.classList.toggle('placing',!!this.place);
      this.status.replaceChildren();
      if(issue)this.status.append(ic(this.place?'pin':'warn'),text(issue));
      if(issue&&!this.original&&!this.place&&this.preview.repairable)this.status.append(btn('repair',tr('修正','Fix'),()=>this.repair(),'sparkle','compact'));
      if(this.place)this.status.append(btn('cancel-place',tr('取消','Cancel'),()=>{this.place=null;this.tip.className='sts-tip';this.refresh();},'','compact'));
      for(const b of this.views.children)b.setAttribute('aria-pressed',String(b.dataset.st==='view-'+this.view));
      for(const b of this.tabs.children)b.setAttribute('aria-pressed',String(b.dataset.st==='tab-'+tabOf(this.tab)));
      this.viewFlow.setAttribute('aria-pressed',String(this.flow));
      this.tabs.classList.toggle('inactive',this.flow);
      const active=[...this.tabs.children].findIndex(b=>b.getAttribute('aria-pressed')==='true');
      if(active>=0)this.tabs.style.setProperty('--active',active);
      this.views.style.setProperty('--active',['plan','section','3d'].indexOf(this.view));
      const left=this.levels.scrollLeft;
      this.levels.replaceChildren(...[null,...this.hubLevels(visiblePlan)].map(f=>toggle('level-'+(f??'all'),floorName(this.D,f),this.level===f,()=>{
        this.level=f;this.lastTap=null;if(f!=null)this.spread=0;
        if(this.hubRoof&&this.tab==='hub'){this.hubRoof=false;this.bounds=null;}
        if(this.place&&f!=null){
          if(this.place.decor&&decorFloors(p).includes(f))this.place.floor=this.decorLevel=f;
          else if(!this.place.move&&!this.place.decor&&this.place.kind!=='exit'&&stationPart(this.place.kind)&&fixtureFloors(p,this.place.kind).includes(f))this.place.floor=f;
          else if(this.place.floor!==f)this.place=null;
        }
        this.refresh();
      })));
      this.levels.scrollLeft=left;
      this.floorCue(true);
      this.legend.hidden=!this.flow;
      if(this.flow)this.legend.replaceChildren(...[['in',tr('进站','In')],['out',tr('出站','Out')],['xfer',tr('换乘','Link')],['heavy',tr('拥堵','Busy')]].map(([key,name])=>h('span',{style:{'--key':C[key]}},name)),text(periods()[this.period],'b'));
      this.platformRow?.remove();this.platformRow=null;
      this.body.replaceChildren();
      if(!this.original)this['show'+this.tab](p);
      this.body.scrollTop=pos;
      if(focus&&!this.modal&&document.activeElement===document.body){
        const el=[...this.root.querySelectorAll('button[data-st],select[data-st]')].find(b=>b.dataset.st===focus&&!b.disabled);
        (el||this.root).focus({preventScroll:true});
      }
      this.updateCollapse();this.scrollCue(true);this.draw();
      if(this.g.tutorial)CM.Tutorial?.studio?.(this);
    }
    compactCompare(error){
      const a=this.before,b=this.report;
      this.compare.disabled=!this.original&&(this.place!=null||!this.modified);
      this.viewFlow.disabled=this.original;
      this.impact.replaceChildren();this.impact.title='';
      this.impact.hidden=true;
      delete this.detail.dataset.diff;
      if(this.original||error||!a||!b||this.flow||this.place)return;
      // 在窄屏抽屉的标题上立即提示方向耗时变化，查看详情时仍显示分钟内的秒数。
      if(this.link?.path){
        const from=trip(this.link.before?.directions?.[this.link.index]),to=trip(this.link.path);
        if(Number.isFinite(from+to)&&seconds(from)!==seconds(to)){
          const title=tr('换乘','Transfer'),val=seconds(from)+' → '+seconds(to);
          this.impact.title=title+' '+val;
          this.detail.dataset.diff=to<from?'good':'bad';
          this.impact.append(text(title),text(seconds(from)),text('→'),h('b',{class:this.detail.dataset.diff},seconds(to)));
          this.impact.hidden=false;
          return;
        }
      }
      const key=this.tab==='transfer'?'xferCap':this.tab==='exit'||this.tab==='hall'?'gateCap':
        this.tab==='facility'?({hall:'xferCap',screen:'platCap'}[at(this.plan,this.selected)?.kind]||'gateCap'):'platCap';
      const labels={gateCap:tr('进出站能力','Access'),platCap:tr('站台能力','Platform'),xferCap:tr('换乘能力','Transfer')};
      const candidates=this.tab==='facility'||this.tab==='transfer'?[key]:[...new Set([key,'platCap','gateCap','xferCap'])];
      const keys=candidates.filter(k=>Number.isFinite(a[k]+b[k])&&a[k]!==b[k]);
      if(!keys.length)return;
      const k=keys[0],unit=tr(' 人/时',' p/h');
      const val=num(a[k])+' → '+num(b[k]);
      this.detail.dataset.diff=a[k]<b[k]?'good':'bad';
      this.impact.title=labels[k]+' '+val+unit;
      this.impact.dataset.change=labels[k]+' '+(b[k]>a[k]?'+':'−')+num(Math.abs(b[k]-a[k]));
      this.impact.append(text(labels[k]),text(num(a[k])),text('→'),h('b',{class:a[k]<b[k]?'good':'bad'},num(b[k])+unit));
      this.impact.hidden=false;
    }
    readReport(){
      const forecast=CM.StationFlow?.preview;
      this.report=null;this.before=null;
      if(!forecast)return;
      try{
        this.before=this.oldReports[this.period]??(this.oldReports[this.period]=forecast(this.g,this.sid,this.initial,this.period));
        this.report=this.preview.finishOnly||!this.modified?this.before:forecast(this.g,this.sid,this.plan,this.period);
      }catch(e){if(!this.preview.error)console.warn(tr('客流预览暂不可用','Flow preview unavailable'),e);}
    }
    group(label,...kids){this.body.append(cls('group',label&&cls('label',label),...kids));}
    choices(id,items,current,set){
      return cls('options',...items.map(([key,title])=>toggle(id+'-'+key,title,current===key,()=>{if(key!==current)set(key);})));
    }
    choose(id,title,items,key,select){
      const el=h('select',{'data-st':id,'aria-label':title},
        ...items.map(([code,title],i)=>h('option',{value:i,selected:code===key},title)));
      el.addEventListener('change',()=>select(items[+el.value][0]));
      return el;
    }
    adjust(id,title,n,min,max,step,suffix,set,wrap=false){
      const change=k=>set(wrap?mod(n+step*k,max):clamp(n+step*k,min,max));
      return cls('adjust',text(title),disabled(btn(id+'-minus',title+' −',()=>change(-1),'minus','icon',true),!wrap&&n<=min),
        text(n+suffix,'b'),disabled(btn(id+'-plus',title+' +',()=>change(1),'plus','icon',true),!wrap&&n>=max));
    }
    alignStreet(obj,exit=false){
      const angle=this.district?.bearing(obj,exit);
      if(angle==null)return;
      return btn('align-street',exit?tr('朝向道路','Face street'):tr('沿道路布置','Align to street'),()=>this.edit(()=>{
        if(exit)obj.angle=mod(angle,TAU);
        else{rotate(obj,angle);this.linked(obj,this.plan);}
      }),'map','soft');
    }
    location(obj){
      const d=Math.round(Math.hypot(obj.x,obj.y));
      return cls('location',text(tr('距站心 ','From center ')+d+' m'),btn('move',tr('地图定位','Place'),()=>{
        if(this.view==='section')this.changeView('plan');
        this.level=null;
        const kind=tabOf(this.tab)==='platform'?'platform':this.tab;
        this.selected=pick(kind,this.plan[shelf(kind)].indexOf(obj));
        if(kind==='decor')this.level=obj.floor;
        this.place={move:true,floor:obj.floor||0};
        if(this.view==='3d'&&kind==='exit')this.level=0;this.refresh();
      },'pin','compact'),btn('reset-xy',tr('归中','Center'),()=>this.edit(p=>{obj.x=obj.y=0;this.linked(obj,p);}),null,'compact'));
    }
    platformLevels(item){
      const pair=this.plan.transfers.find(t=>t.kind==='shared'&&(item.lid===t.a||item.lid===t.b));
      const ids=pair?[pair.a,pair.b]:coGroup(this.plan,item)||[item.lid];
      const restrictions=ids.filter(Boolean).map(lid=>M.sysTypes(this.net.lines[lid])).filter(Boolean);
      const stacked=item.pf==='stackSide'||item.pf==='stackIsland';
      return tiers.filter(f=>f===item.floor||(!stacked||f!==0)&&restrictions.every(r=>r.includes(this.D.type(f))));
    }
    moveFloor(p,item,floor){
      if(item.floor===floor)return;
      const old=item.floor;item.floor=floor;
      this.linked(item,p);
      this.moveDecor(p,old,floor);
      if(this.level!==null)this.level=floor;
      if(specialForm(item))return;
      if(!platformFloors(p).includes(old)){
        for(const f of p.facilities)if(!f.pinned&&stationPart(f.kind)&&f.floor===old)f.floor=floor;
      }
      // 由 connectHall 统一重建缺少的出入通路，避免换回原楼层时只剩单部楼梯。
      this.D.followHall(p,this.initial,this.st,old);
    }
    linked(item,p){
      if(item.lid==null)return;
      const pair=p.transfers.find(t=>t.kind==='shared'&&(t.a===item.lid||t.b===item.lid));
      if(!pair){
        if(item.autoAngle)rotateAuto(this.D,this.net,this.sid,item);
        if(item.pf==='stackIsland')this.D.syncStack(p,item);
        if(coGroup(p,item))this.D.syncCo(p,item);
        return;
      }
      delete item.autoAngle;
      const other=p.platforms.find(t=>t.lid===(pair.a===item.lid?pair.b:pair.a));
      if(other)delete other.autoAngle;
      if(other)Object.assign(other,{x:item.x,y:item.y,floor:item.floor,angle:item.angle,width:item.width});
    }
    lineName(id){return id?this.D.name(this.net,id):tr('预留站台','Future line');}
    lineColor(id){return id?this.D.color(this.net,id):'#5385ac';}
    subTabs(current,items){
      this.body.append(cls('subtabs',...items.map(([id,label,icon])=>
        toggle('tab-'+(id===tabOf(id)?id+'-base':id),label,id===current,()=>this.switchTab(id),icon))));
    }
    platformTools(p){
      if(this.tab==='track')this.body.append(btn('tab-platform-base',tr('返回站台','Platforms'),()=>this.switchTab('platform'),'back','rail-back'));
      const a=p.platforms[this.platform],list=p.platforms.map((f,i)=>[i,this.lineName(f.lid)+' · '+this.D.platformFloors(f).map(k=>floorName(this.D,k)).join('/')]);
      const shared=p.transfers.some(t=>t.kind==='shared'&&(t.a===a.lid||t.b===a.lid));
      const choose=i=>{this.selected=pick('platform',i);this.platform=i;this.level=null;this.refresh();this.frameStation();};
      const line=list.length>1?this.choose('line',tr('线路','Line'),list,this.platform,choose):text(list[0][1],'b');
      const track=shared?tr('同台','Shared'):specialForm(a)?formNames()[a.pf]:this.D.trackInfo(this.net,this.sid,a).name;
      const open=btn('tab-track',tr('配线','Tracks'),()=>this.switchTab('track'),'rail','link');
      open.append(ic('chev',13));
      const group=coGroup(p,a);
      const rail=list.length>1&&list.length<=6&&!this.root.classList.contains('stacked')&&!this.root.classList.contains('landscape');
      if(rail){
        this.group(tr('车站结构','Station structure'),cls('lines',...p.platforms.map((q,i)=>{
          const b=toggle('line-'+i,this.lineName(q.lid),i===this.platform,()=>choose(i));
          b.prepend(this.swatch(q.lid));b.append(text(this.D.platformFloors(q).map(f=>floorName(this.D,f)).join('/'),'small'));return b;
        })));
      }
      const row=cls('row sts-line',rail?text(formNames()[a.pf],'b'):this.swatch(a.lid),rail?null:line,
        this.tab==='track'||list.length===1||rail?text(track,'small'):null,this.tab==='track'?null:group?text(tr('共线','Shared'),'b'):open);
      if(this.tab==='platform')this.platformRow=row;
      this.body.append(row);
      const notice=group&&hint(tr('共用站台，调整将同步到','Shared platform. Changes also apply to ')+group.filter(l=>l!==a.lid).map(l=>this.lineName(l)).join(tr('、',', ')));
      if(notice&&this.tab==='track')this.body.append(notice);
      return {a,shared,notice};
    }
    showtrack(p){
      const {a,shared}=this.platformTools(p);
      if(coGroup(p,a)){
        this.body.append(hint(tr('共线区间沿用同一组轨道，不单独设置配线。','Shared platforms use the same tracks.')));
        return;
      }
      if(shared){
        this.group('',hint(tr('这组站台已用于双岛同台。先解除同台配对，才能改建特殊配线。','This platform is shared. Unpair it before changing its tracks.')),
          btn('unpair',tr('调整换乘方式','Edit pairing'),()=>{
            const pair=p.transfers.find(t=>t.kind==='shared');
            this.selectPair(p,pair.a,pair.b);
          },'merge','soft'));
        return;
      }
      if(specialForm(a)){
        this.group('',hint(tr('当前站型自带配线。改成岛式后，可另设越行或折返线。','This layout has fixed tracks. Use an island to add passing or turnback tracks.')),
          btn('regular-form',tr('改用岛式','Use island'),()=>this.setForm(p,a,'island'),'station','soft'));
        return;
      }
      const value=a.track||'normal', D=this.D, current=D.trackInfo(this.net,this.sid,a);
      let reason='';
      const options=Object.keys(icons).map(k=>{
        const info=D.trackInfo(this.net,this.sid,{...a,track:k});
        const b=toggle('track-'+k,info.name,k===value,()=>{
          if(k===value)return;
          this.edit(()=>{
            if(k==='normal')delete a.track;else a.track=k;
            if(k==='passing')this.D.changeForm(a,'island',this.st);
            if(isTurn(a))a.end=endOf(a);else delete a.end;
            this.level=null;
          });
          this.fit();this.draw();
          if(k!=='normal'&&this.h>=185){
            const preview=D.trackInfo(this.net,this.sid,a);
            this.notify((preview.active?tr('建设后启用','In service'):tr('预留配线','Reserved'))+' · '+(k==='passing'?tr('中途停站 −20%','Dwell −20%'):tr('折返 ','Turn ')+preview.seconds+' s'));
          }
        });
        b.prepend(railIcon(k));
        if(info.error){reason=info.error;b.title=reason;b.disabled=true;}
        return b;
      });
      this.body.append(cls('tracks',...options));
      if(reason)this.body.append(hint(reason,true));
      if(isTurn(a)){
        this.group(tr('折返线位置','Turnback end'),this.choices('end',[-1,1].map(d=>[d,heading(a,d)]),endOf(a),d=>this.edit(()=>{a.end=d;})));
      }
      if(value!=='normal'){
        const length=D.trackLength(a);
        this.body.append(cls('row',h('b',{class:current.active?'sts-live':'sts-reserve'},current.active?tr('建设后启用','In service'):tr('预留配线','Reserved')),
          text((a.track==='passing'?tr('两端各延伸 ','Each end +'):tr('延伸 ','Extension +'))+length+' m','small')));
      }
      if(current.hint)this.body.append(hint(current.hint));
      if(value==='passing')this.body.append(hint(tr('越行线采用双岛四线布局。更换站型会取消越行。','Passing uses two islands. Changing the layout removes passing tracks.')));

    }
    pairs(p){
      return p.platforms.flatMap((x,i)=>p.platforms.slice(i+1).filter(y=>x.lid&&y.lid).map(y=>[x,y]));
    }
    resolveLink(p,r){
      if(this.tab!=='transfer')return null;
      const lines=this.pairs(p)[this.pair];
      if(!lines)return null;
      if(this.reversePair)lines.reverse();
      const [a,b]=lines.map(q=>q.lid);
      const paired=p.transfers.some(t=>t.kind==='shared'&&samePair(t,a,b));
      const common=coGroup(p,lines[0])?.includes(b);
      const get=report=>report?.transfers?.find(d=>d.a===a&&d.b===b);
      const data=!common&&get(r);
      const paths=data?.directions||[];
      const index=this.travelIndex!=null&&paths[this.travelIndex]?this.travelIndex:Math.max(0,paths.findIndex(q=>q.shared));
      const focus=new Set([a,b]);
      for(const group of p.coGroups||[])if(group.some(k=>focus.has(k)))group.forEach(k=>focus.add(k));
      for(const t of p.transfers)if(t.kind==='shared'&&(focus.has(t.a)||focus.has(t.b))){focus.add(t.a);focus.add(t.b);}
      return {a,b,lines,paired,common,focus,data,index,path:paths[index],before:get(this.before)};
    }
    selectPair(p,a,b){
      this.pair=Math.max(0,this.pairs(p).findIndex(([x,y])=>samePair({a:x.lid,b:y.lid},a,b)));
      this.switchTab('transfer');
    }
    setForm(p,a,pf,mate){
      this.edit(()=>{
        const track=a.track||mate?.track;
        if(mate)this.D.applyStack(p,a,mate,this.net);
        else{
          this.D.changeForm(a,pf,this.st,p,this.net);
          if(a.track==='passing'&&pf!=='island')delete a.track;
        }
        if(track&&track!=='normal'&&!a.track)this.notify(tr('已按新站型调整配线，可撤销','Track layout updated. Undo to restore.'));
        // 同轴多层结构在剖面中立即可见，避免全层平面图中上层盖住下层。
        if((pf==='stackSide'||mate)&&this.view==='plan'&&this.level==null){
          this.view='section';this.shown=null;this.fit();
        }
        if(this.level!=null)this.level=a.floor;
      });
    }
    formPicker(p,a,notice){
      const D=this.D,others=p.platforms.filter(q=>q!==a&&q.lid);
      const mate=D.stackMate(p,a);
      const eligible=mate?[]:others.filter(q=>!D.stackIssue(p,a,q,this.net));
      const selectStack=()=>{
        if(eligible.length===1)return this.setForm(p,a,'stackIsland',eligible[0]);
        const title=tr('选择另一条线路','Choose another line');
        const field=this.choose('stack-with',title,eligible.map((q,i)=>[i,this.lineName(q.lid)+' · '+D.label(q.floor)]),0,()=>{});
        this.ask(title,tr('两线站台将上下对齐，每层各一座岛台。','Align one island per line on adjacent floors.'),tr('叠放','Stack'),
          i=>this.setForm(p,a,'stackIsland',eligible[+i]),false,field);
      };
      const buttons=Object.entries(formNames()).map(([pf,name])=>{
        const stack=pf==='stackIsland';
        const reason=D.formIssue(this.net,a,pf)||(stack&&!eligible.length&&!mate?
          (others.length===1?D.stackIssue(p,a,others[0],this.net):tr('叠岛式需要两条独立线路','Stacked islands need two independent lines')):'');
        const b=toggle('form-'+pf,name,pf===a.pf,()=>{
          if(a.pf===pf)return;
          if(reason)return this.notify(reason,true);
          if(stack)selectStack();else this.setForm(p,a,pf);
        });
        if(reason&&pf!==a.pf){
          b.setAttribute('aria-disabled','true');b.title=reason;b.setAttribute('aria-label',name+' · '+reason);
        }
        b.prepend(formIcon(pf));return b;
      });
      const title=tr('站台形式','Layout'),grid=cls('forms',...buttons);
      grid.setAttribute('role','group');grid.setAttribute('aria-label',title);
      this.body.append(cls('group sts-form-group',cls('label',title),grid));
      if(notice)this.body.append(notice);
      if(mate){
        this.body.append(cls('row sts-stack',text(this.lineName(mate.lid)+' · '+D.label(mate.floor),'b'),
          btn('stack-swap',tr('交换上下层','Swap floors'),()=>this.setForm(p,a,'stackIsland',mate),'layers','soft')),
          hint(tr('两层对齐可能改变接入轨道，改线费用见建设草案。','Aligning the two levels may reroute tracks. See the draft for track costs.')));
      }else if(a.pf==='stackSide'){
        this.body.append(hint(D.platformFloors(a).map(D.label).join(' / ')+tr(' · 上下行各用一层',' · One direction per floor')));
      }else if(isReserve(a)){
        this.body.append(hint(a.pf==='twin'?tr('外侧停靠，中间两轨预留。','Trains stop on the outer tracks. Two inner tracks are reserved.'):
          tr('外侧停靠，中间一轨预留。','Trains stop on the outer tracks. The center track is reserved.')));
      }
    }
    showplatform(p){
      const {a,shared,notice}=this.platformTools(p);
      if(shared)this.group(tr('双岛四线','Cross-platform'),btn('show-shared',tr('更改同台配对','Edit pairing'),()=>{
        const pair=p.transfers.find(t=>t.kind==='shared');this.selectPair(p,pair.a,pair.b);
      },'merge','soft'));
      else this.formPicker(p,a,notice);
      if(a.track==='passing')this.body.append(hint(tr('改用其他站台形式会取消越行。','Changing the layout removes passing tracks.')));
      const capacity=M.sysOf(this.net.lines[a.lid])?.carsBySize||CM.CFG.metro.carsBySize;
      const sizes=M.PL_LIST.filter((pl,i,list)=>!i||capacity[pl]!==capacity[list[i-1]]).map(pl=>[pl,capacity[pl]+tr(' 节',' cars')]);
      const shown=sizes.find(([pl])=>capacity[pl]===capacity[a.pl])?.[0]||a.pl;
      this.body.append(cls('inline',text(tr('最长编组','Cars'),'b'),sizes.length===1?text(tr('单辆停靠','Single bus')):
        this.choices('length',sizes,shown,v=>this.edit(()=>{a.pl=v;}))));
      const levels=this.platformLevels(a);
      const floors=this.choices('floor',levels.map(f=>[f,floorName(this.D,f)]),a.floor,v=>this.edit(()=>this.moveFloor(p,a,v)));
      if(levels.length===8)floors.classList.add('sts-all-floors');
      this.group(tr('站台层','Level'),floors);
      if(this.D.platformFloors(a).includes(p.hall))
        this.body.append(hint(floorName(this.D,p.hall)+tr(' · 与站厅同层，无需另设楼梯。',' · Direct access to the hall. No stairs needed.')));
      const angle=mod(Math.round(a.angle*180/PI),180);
      this.disclosure('advanced',tr('宽度与位置','Width & position'),a.width+' m · '+angle+'°',()=>{
        const base=this.initial.platforms.find(x=>x.lid===a.lid);
        const auto=a.autoAngle||(!shared&&this.D.isAuto(this.net,this.sid,a.lid)&&a.angle===base?.angle&&a.x===base?.x&&a.y===base?.y);
        this.group('',this.adjust('width',tr('站台宽度','Width'),a.width,6,20,1,' m',v=>this.edit(()=>{a.width=v;this.linked(a,p);})),
          this.adjust('angle',tr('站台走向','Angle'),angle,0,180,5,'°',v=>this.edit(()=>{rotate(a,v*PI/180);this.linked(a,p);}),true),
          !shared?disabled(btn('auto-angle',auto?tr('自动走向','Auto aligned'):tr('恢复自动走向','Auto-align tracks'),()=>this.edit(()=>rotateAuto(this.D,this.net,this.sid,a)),'rail','soft'),auto):null,
          this.alignStreet(a),this.location(a));
        this.body.append(hint(tr('拖站台移动，两端转向，剖面上下拖动换层。拖空白处平移。3D 中右键拖动旋转和俯仰，触屏双指旋转缩放，拖动指南针调视角。','Drag platforms to move, ends to turn, or up and down in Side view to change floors. Drag empty space to pan. In 3D, right-drag to orbit and tilt. On touchscreens, twist or pinch, or drag the compass.')));
      });
    }
    showhall(p){
      const titles={S:tr('小','S'),M:tr('中','M'),L:tr('大','L'),XL:tr('超大','XL')};
      this.group(tr('主站厅规模','Concourse size'),this.choices('size',M.sizeList(this.g.clock.y,p.size).map(f=>[f,titles[f]]),p.size,v=>this.edit(()=>{p.size=v;})));
      this.group(tr('主站厅楼层','Concourse floor'),this.choices('hall-floor',halls.map(f=>[f,floorName(this.D,f)]),p.hall,v=>this.edit(()=>{
        const old=p.hall;p.hall=v;this.moveDecor(p,old,v);for(const f of p.facilities)if(['gate','shop'].includes(f.kind))f.floor=v;
        this.D.connectHall(p,this.net);
        if(this.level!=null)this.level=v;
      })));
      this.body.append(btn('hall-facility',tr('布置闸机、商铺与换乘厅','Gates, shops & concourses'),()=>this.switchTab('facility'),'gear','soft'));
      this.group(tr('楼层分布','Floors'),...availability(p).map(f=>{
        const names=p.platforms.filter(a=>this.D.platformFloors(a).includes(f)).map(a=>this.lineName(a.lid));
        if(f===0)names.push(tr('地面出入口','Street exits'));
        if(f===p.hall)names.push(tr('主站厅','Main hall'));
        if(p.facilities.some(a=>a.kind==='hall'&&a.floor===f))names.push(tr('换乘厅','Transfer hall'));
        return cls('row',text(this.D.label(f),'b'),text(names.join(' · ')));
      }));
    }
    // 与每日运营账目一致，显示车站本体的月运营费。跨站通道的分摊额不因站内改建改变。
    stationPrices(){
      if(this.prices)return this.prices;
      const {clock,econ,city}=this.g,year=clock.y,s=this.st,J=CM.Juris;
      const j=this.g.compiled?.stJ?.[this.g.compiled.sIndex.get(this.sid)]??J?.at(city,s.x,s.y)??-1;
      const month=econ.opsIndex(year)*30.4*(j>=0?J.opsK(j,year):1)*M.sysStationOpsK(this.net,this.sid);
      const build=M.sysStationK(this.net,this.sid)*(J?.costAt(city,s.x,s.y,year)??1)*(M.realStation(this.g.net,this.sid)?CM.CFG.cost.upgradeFactor:1);
      return this.prices={month,build,initial:M.stationOpsBase(s,this.net)*month};
    }
    monthlyCost(){
      if(this.preview.error||!this.preview.station)return null;
      const {month,initial}=this.stationPrices(),cost=M.stationOpsBase(this.preview.station,this.net)*month;
      const fmt=v=>{
        const mo=CM.CFG.money;
        if(v/(mo?.div||1)>=10000||CM.I18n?.get()==='en')return U.fmtMoney(v,2);
        return (v/(mo?.div||1)).toFixed(2)+' '+(mo?.wan||'万元');
      };
      return change(tr('月站务费','Station / mo'),initial,cost,fmt);
    }
    periodPicker(){
      const options=periods();
      if(!this.inspectNight)delete options.night;
      return this.choices('period',Object.entries(options),this.period,v=>{
        this.period=v;
        // 切时段只重算本次客流预估，不重复做整站施工与碰撞检查。
        this.readReport();this.refresh();
      });
    }
    showtransfer(p){
      const pairs=this.pairs(p);
      if(!pairs.length){
        this.group(tr('站内换乘','Transfer'),hint(tr('再接入一条线路，就能设计这座车站的换乘方式和方向。','Connect a second line to configure transfers.')));
        this.body.append(btn('show-cross',tr('查看车站模板','Templates'),()=>this.switchTab('blueprint'),'book'));
        return;
      }
      this.pair=clamp(this.pair,0,pairs.length-1);
      const [x,y]=pairs[this.pair],a=x.lid,b=y.lid;
      const info=p.transfers.find(t=>samePair(t,a,b)),kind=info?.kind||'auto';
      const link=this.link;
      const pairName=([x,y])=>this.lineName(x.lid)+' ↔ '+this.lineName(y.lid);
      const selector=pairs.length===1?text(pairName(pairs[0]),'b'):this.choose('pair',tr('换乘线路','Lines'),pairs.map((v,i)=>[i,pairName(v)]),this.pair,i=>{
        this.pair=i;this.travelIndex=null;this.reversePair=false;this.level=null;this.refresh();this.frameStation();
      });
      this.body.append(cls('row sts-link-lines',this.swatch(x.lid),selector,this.swatch(y.lid)));
      this.body.append(hint([x,y].map(q=>this.D.platformFloors(q).map(f=>floorName(this.D,f)).join('/')).join(' ↔ ')+
        tr(' · 水平间距 ',' · Horizontal ')+Math.round(Math.hypot(x.x-y.x,x.y-y.y))+' m'));
      if(coGroup(p,x)?.includes(y.lid)){
        this.group(tr('换乘方式','Connection'),text(tr('自动 · 共用站台','Auto · Shared platform'),'b'),
          hint(tr('两条线路共用一组站台，无需另建换乘设施。','Both lines use the same platform. No separate connection is needed.')));
        return;
      }
      this.group('',this.choices('transfer',[['auto',tr('自动','Auto')],['hall',tr('站厅','Via hall')],['direct',tr('直连','Direct')],['shared',tr('同台','Shared')]],kind,v=>this.edit(()=>{
        this.travelIndex=null;
        if(v==='shared'&&[x,y].some(q=>q.track&&q.track!=='normal')){this.notify(tr('请先在「站台 → 配线」恢复普通双线','Restore double track on each line first'),true);return;}
        p.transfers=p.transfers.filter(t=>!samePair(t,a,b)&&(v!=='shared'||t.kind!=='shared'));
        if(v!=='auto')p.transfers.push({a,b,kind:v,flip:false});
        if(kind==='shared'&&v!=='shared'){
          const prev=this.initial.platforms.find(q=>q.lid===b);
          if(prev&&!this.initial.transfers.some(t=>t.kind==='shared'&&samePair(t,a,b))){
            Object.assign(y,copy(prev));
          }else{
            const floors=this.platformLevels(y).filter(f=>f!==x.floor&&this.D.type(f)===this.D.type(x.floor)&&!platformFloors(p).includes(f));
            if(floors.length)this.moveFloor(p,y,floors.sort((a,b)=>Math.abs(a-x.floor)-Math.abs(b-x.floor))[0]);
            else{y.x=x.x-36*Math.sin(x.angle);y.y=x.y+36*Math.cos(x.angle);norm(y);}
          }
        }
        if(v==='shared'){
          Object.assign(y,{x:x.x,y:x.y,angle:x.angle,width:x.width});
          this.moveFloor(p,y,x.floor);
          this.D.changeForm(x,'island',this.st);this.D.changeForm(y,'island',this.st);this.linked(x,p);
        }
      })));
      const incompatible=[x,y].find(q=>q.track&&q.track!=='normal');
      if(coGroup(p,x)||coGroup(p,y)){
        this.body.querySelector('[data-st=transfer-shared]').disabled=true;
        this.body.append(hint(tr('共线已使用同一组轨道，不能另建双岛同台。','Shared tracks already use the same platform and cannot be paired.')));
      }else if([x,y].some(specialForm)){
        const q=[x,y].find(specialForm);
        this.body.querySelector('[data-st=transfer-shared]').disabled=true;
        this.group('',hint(tr('先将两线改成常规站型，即可设置双岛同台。','Use standard layouts on both lines to pair platforms.')),
          btn('show-form',this.lineName(q.lid)+' · '+tr('调整站型','Edit layout'),()=>this.select(pick('platform',p.platforms.indexOf(q))),'station','soft'));
      }else if(incompatible){
        this.body.querySelector('[data-st=transfer-shared]').disabled=true;
        this.group('',hint(tr('双岛同台需要两线均为普通双线。','Both lines need standard double track.'),true),btn('show-track',this.lineName(incompatible.lid)+' · '+tr('调整配线','Edit tracks'),()=>{this.platform=p.platforms.indexOf(incompatible);this.switchTab('track');},'rail','soft'));
      }
      if(kind==='shared'){
        this.group(tr('双岛四轨 · 方向配对','Cross-platform directions'),
          this.choices('direction',[[false,tr('同向配对','Same')],[true,tr('反向配对','Reverse')]],!!info.flip,v=>this.edit(()=>{info.flip=v;this.travelIndex=null;})),
          hint(tr('同台会对齐两线位置、走向与层位，替换已有的同台组合。','Platforms align automatically. Replaces any previous pairing.')));
      }
      if(!link?.data||!link.before||this.preview.error)return;
      const {data,before,path}=link;
      const direction=btn('reverse-path',tr('切换换乘方向','Reverse transfer'),()=>{
        this.reversePair=!this.reversePair;this.travelIndex=null;this.level=null;this.refresh();this.frameStation();
      },'undo','link');
      this.group('',cls('row sts-line',text(this.lineName(link.a)+' → '+this.lineName(link.b),'b'),direction));
      if(!path)return;
      const prev=before.directions[link.index];
      this.group('',this.periodPicker());
      this.disclosure('paths',path.dirA+' → '+path.dirB,seconds(trip(path)),()=>this.group(tr('按列车方向查看','Select train directions'),...data.directions.map((d,i)=>{
        const b=toggle('path-'+i,d.dirA+' → '+d.dirB,i===link.index,()=>{
          this.travelIndex=i;this.level=null;this.refresh();this.frameStation();
        },'','sts-pair');
        if(d.shared)b.append(text(tr('同台','Shared'),'small'));
        b.append(text(seconds(trip(d)),'b'));return b;
      })));
      this.group('',comparison(path.label),
        change(tr('换乘用时','Transfer'),trip(prev),trip(path),seconds),
        change(tr('步行','Walk'),prev?.min,path.min,seconds),
        change(tr('排队与绕行','Delay'),prev?.queue,path.queue,seconds),
        change(tr('通行量上限','Capacity'),prev?.capacity,path.capacity,num,true),
        change(tr('瓶颈负荷','Peak load'),prev?.ratio,path.ratio,ratio),
        this.pressureButton(path),
        change(tr('全站换乘能力','Station cap.'),this.before.xferCap,this.report.xferCap,num,true),
        this.monthlyCost(),
        hint((this.report.simulated?tr('模拟客流。','Sample demand. '):'')+
          tr('用时不含候车。容量按人次/时计，多个方向共用。','Excludes train wait. Capacity in p/h is shared across directions.')));
    }
    // 定位只切换编辑对象和相机，无需重建草案。
    zoomTo(kind,i){
      const target=at(this.plan,pick(kind,i));
      if(!target)return;
      this.root.classList.remove('sts-collapsed');
      this.level=kind==='exit'?0:target.floor;
      this.select(pick(kind,i));
      if(kind==='facility'){
        const target=this.body.querySelector('.sts-effect');
        if(target&&target.getBoundingClientRect().bottom>this.body.getBoundingClientRect().bottom){
          this.body.scrollTop+=target.getBoundingClientRect().top-this.body.getBoundingClientRect().top-5;
        }
      }
      if(this.sheet===0)this.setSheet(1);
      this.zoom=Math.max(this.zoom,1.65);
      const [x,y]=this.transform().point(target,this.level);
      this.tx+=this.w/2-x;this.ty+=this.h/2-y;
      this.draw();
    }
    pressureButton(path=null){
      const r=this.report;
      if(!r)return null;
      const id=path?path.bottleneckId:r.bottleneckId;
      const f=r.facilities?.[id];
      if(f&&f.ratio>=.8){
        const title=floorName(this.D,f.floor)+' · '+types()[f.kind][0]+' '+(id+1)+' · '+ratio(f.ratio);
        return btn('locate-bottleneck',tr('定位 ','Locate ')+title,()=>this.zoomTo('facility',id),'locate','pressure');
      }
      if(path)return null;
      if(!r.bottleneck)return null;
      const {gateRatio:g,platRatio:p,xferRatio:x}=r;
      let title,show;
      if(p>=Math.max(g,x)){
        title=tr('检查站台','Inspect platforms');
        show=()=>this.switchTab('platform');
      }else if(x>=g&&r.transfers.length){
        const busy=r.transfers.reduce((a,b)=>a.ratio>b.ratio?a:b);
        title=tr('查看换乘路径','Inspect transfers');
        show=()=>{
          this.selectPair(this.plan,busy.a,busy.b);
          if(this.link&&this.link.a!==busy.a)this.reversePair=true;
          this.travelIndex=busy.directions.reduce((k,o,j)=>o.ratio>busy.directions[k].ratio?j:k,0);
          this.refresh();this.frameStation();
        };
      }else{
        const doors=r.exits||[],i=doors.reduce((k,d,j)=>d.ratio>(doors[k]?.ratio||0)?j:k,-1);
        if(i>=0&&doors[i].ratio>=.8){
          title=tr('定位站口 ','Locate exit ')+code(i);
          show=()=>this.zoomTo('exit',i);
        }else{
          title=tr('检查进出站设施','Inspect access');
          show=()=>this.switchTab('facility');
        }
      }
      return btn('locate-bottleneck',title,show,'locate','pressure');
    }
    swatch(lid){return h('i',{class:'sts-swatch',style:{background:this.lineColor(lid)}});}
    pin(f){
      return toggle('pin-item',f.pinned?tr('已固定 · 自动布置保留','Pinned during auto-place'):tr('自动布置时保留','Keep during auto-place'),!!f.pinned,()=>this.edit(()=>{
        if(f.pinned)delete f.pinned;else f.pinned=true;
      }),'pin','compact');
    }
    repair(){
      const next=this.D.repair(this.net,this.plan,this.g.city,this.st);
      if(same(next,this.plan)){
        const pos=this.preview.placement;
        if(pos){this.select(pick(pos.kind,pos.i));this.level=at(this.plan,pos)?.floor??0;this.refresh();}
        return this.notify(tr('请手动调整，或先取消固定','Adjust manually or unpin items first'),true);
      }
      this.edit(()=>next);
      this.notify(this.preview.error||tr('已调整，可撤销','Adjusted. Undo available.'),!!this.preview.error);
    }
    auto(){
      return btn('auto',tr('自动布置','Auto-place'),()=>{
        const run=()=>this.loadPlan(this.D.auto(this.plan,this.g.city,this.st,this.net));
        if(this.st.design||!same(this.plan.exits,this.initial.exits)||!same(this.plan.facilities,this.initial.facilities))
          this.ask(tr('重新布置站口和设施？','Rearrange exits and fixtures?'),tr('保留固定项、站台和装饰。未固定的站口与设施会重新生成，可撤销。','Replaces unpinned exits and fixtures. Platforms and decor stay. You can undo this.'),tr('重新布置','Rearrange'),run);
        else run();
      },'sparkle','soft');
    }
    addButton(kind){
      const exit=kind==='exit',title=exit?tr('添加站口','New exit'):types()[kind][0];
      const floors=!exit&&stationPart(kind)?fixtureFloors(this.plan,kind):null;
      return disabled(btn('add-'+kind,title,()=>{
        const current=this.plan.platforms[this.platform].floor;
        const floor=exit?0:!floors?this.plan.hall:floors.includes(this.level)?this.level:floors.includes(current)?current:floors[0];
        if(this.view==='section')this.changeView('plan');
        this.place=this.place?.kind===kind?null:{kind,floor};
        if(this.place&&this.level!==null)this.level=floor;
        this.refresh();
      },'plus',this.place?.kind===kind?'soft':''),exit?this.plan.exits.length>=8:this.plan.facilities.length>=32||floors?.length===0);
    }
    remove(kind,index){
      this.edit(p=>{
        const a=p[shelf(kind)];
        a.splice(index,1);if(kind==='decor'&&!a.length)delete p.decor;this.selected=a.length?pick(kind,clamp(index,0,a.length-1)):null;
      });
    }
    hubState(p){
      if(this.tab!=='hub'||!this.hubSites.length)return null;
      const H=CM.HubLinks,q=this.hubSites.find(a=>H.key(a)===this.hubKey)||this.hubSites[0];
      if(!q)return null;
      const built=p.hubs?.find(l=>H.key(l)===H.key(q));
      if(this.original&&!built)return null;
      const l=built||this.hubProposal||H.propose(q,p);
      return {q,l,r:H.route(q,p,l),built:!!built,roof:!!this.hubRoof,key:JSON.stringify([H.key(q),l,!!built,!!this.hubRoof])};
    }
    hubLevels(p){
      const a=availability(p),h=this.hub;
      return h?[...new Set([...a,...h.q.levels,h.r.level])].sort((a,b)=>b-a):a;
    }
    hubFocus(q){
      // 大机场单层查看时以公共厅为中心，保留全景按钮随时返回全站。
      this.shown=null;
      const tf=this.transform(),a=q.room;
      const [x,y]=tf.point(a,a.floor);
      this.zoom=clamp(Math.min(4.2,tf.w/Math.min(220,a.w+22))/tf.scale,1,7);
      this.tx=(tf.w/2-x)*this.zoom;
      this.ty=(tf.h/2-y)*this.zoom;
      this.draw();
    }
    setHub(patch){
      const h=this.hub;
      if(!h||this.original)return;
      const l={...h.l,...patch};
      l.meters=Math.round(CM.HubLinks.route(h.q,this.plan,l).meters);
      l.climb=Math.abs(h.q.room.floor-l.level);
      this.level=null;this.hubRoof=false;this.bounds=null;
      if(l.meters<=20)l.belt=false;
      if(!h.built){this.hubProposal=l;this.refresh();return;}
      this.edit(()=>Object.assign(h.l,l));
    }
    showhub(p){
      const H=CM.HubLinks,all=p.hubs||[],sites=this.hubSites;
      const remove=l=>this.edit(()=>{
        p.hubs=all.filter(a=>a!==l);if(!p.hubs.length)delete p.hubs;
        this.hubProposal=null;this.bounds=null;
      });
      const choose=key=>{
        this.hubKey=key;this.hubProposal=null;this.hubRoof=false;this.level=null;this.fit();this.refresh();
      };
      const title=tr('站城一体化','Hub connections')+' · '+all.length+'/4';
      this.group(title,...all.map(l=>{
        const q=sites.find(a=>H.key(a)===H.key(l));
        const f=CM.Fac.byId(l.id),site=CM.HubSites[this.g.city.mapId]?.[l.id];
        const old=f&&site?(CM.I18n.get()==='en'?site.name:f.name):tr('原枢纽','Previous hub');
        const active=q&&H.route(q,p,l).legal;
        const name=(q?H.name(q):old)+(active?'':' · '+tr('暂停使用','Inactive'));
        return cls('row sts-hub-link',disabled(toggle('linked-'+all.indexOf(l),name,!!q&&H.key(q)===this.hubKey,()=>choose(H.key(l))),!q),
          btn('unlink-'+all.indexOf(l),tr('拆除连接','Remove link'),()=>remove(l),'trash','icon subtle',true));
      }));
      const h=this.hub;
      if(!h){this.body.append(hint(tr('附近暂无可接入的公共大厅。已停用的通道不再接送旅客。','No public hall in range. Inactive links carry no passengers.')));return;}
      const {q,l,r,built}=h;
      const list=sites.map(a=>[H.key(a),H.name(a)+' · '+Math.round(a.best.d)+' m']);
      const target=q.form==='air'?tr('航站楼公共区','Terminal landside'):tr('火车站公共厅','Railway concourse');
      this.group(target,this.choose('hub-site',tr('选择枢纽','Choose hub'),list,H.key(q),choose),
        cls('row',btn('hub-3d',tr('查看内部','View interior'),()=>{this.hubRoof=false;this.level=q.room.floor;this.spread=0;this.fit();this.changeView('3d');
            this.hubFocus(q);},'building','soft'),
          toggle('hub-roof',tr('屋顶','Roof'),this.hubRoof,()=>{this.hubRoof=!this.hubRoof;this.level=null;this.spread=0;this.fit();this.changeView('3d');})));
      const level=f=>floorName(this.D,f);
      const decks=[[null,tr('全景','Overview')],[q.room.floor,q.form==='air'&&q.room.floor>=0&&q.upper!==q.room.floor?tr('到达大厅','Arrivals'):tr('公共厅','Hall')]];
      if(q.form==='air'&&q.room.floor<0&&q.levels.includes(0))decks.push([0,tr('到达大厅','Arrivals')]);
      if(q.form==='air'&&q.upper!==q.room.floor)decks.push([q.upper,tr('出发','Departures')]);
      if(q.tracks)for(const floor of q.tracks)if(floor!==q.room.floor)decks.push([floor,tr('铁路 ','Rail ')+level(floor)]);
      this.body.append(this.choices('hub-floor',decks,this.hubRoof?'roof':this.level===null&&this.zoom>1?'detail':this.level,f=>{
        this.level=f;this.hubRoof=false;this.fit();this.refresh();
        if(this.view==='3d'&&f!=null&&q.form==='air')this.hubFocus(q);
      }));
      this.group(tr('接驳口','Entrance')+' · '+level(r.end.floor),this.choices('hub-port',q.ports.map(a=>[a.i,(a.i+1)+' · '+Math.round(a.d)+' m']),l.port,v=>this.setHub({port:v})));
      const modes=[[-1,tr('地下通道','Tunnel')]];
      if(q.form!=='air'&&q.room.floor>=0&&p.hall>=0)modes.push([1,tr('连廊天桥','Skybridge')]);
      this.group(tr('通道走向','Route'),this.choices('hub-level',modes,l.level,level=>this.setHub({level})),
        this.choices('hub-bend',[[-1,tr('左绕','Left')],[0,tr('直连','Direct')],[1,tr('右绕','Right')]],l.bend,bend=>this.setHub({bend})));
      if(r.rise)this.group(tr('换层设施','Vertical access'),this.choices('hub-kit',['stairs','escalator','lift'].map(k=>[k,types()[k][0]]),l.kit,kit=>this.setHub({kit})));
      if(r.meters>20||l.belt)this.body.append(toggle('hub-belt',tr('双向自动步道','Two-way moving walks'),l.belt,()=>this.setHub({belt:!l.belt})));
      this.group([p.hall,l.level,r.end.floor].filter((f,i,a)=>!i||a[i-1]!==f).map(level).join(' → '),
        cls('row',text(num(r.meters)+' m','b'),text(mins(r.minutes),'b'),text(num(r.cap)+tr(' 人/时',' p/h'))),
        hint(!r.legal?tr('请选择有效楼层，通道最长 900 米。','Choose an available level and stay within 900 m.'):
          tr('预计步行时间和设计通行量。旅客会在室内和街道路线中选更快的一条。','Estimated time and design capacity. Passengers take the faster indoor or street route.'),!r.legal));
      if(!built)this.body.append(disabled(btn('hub-add',all.length>=4?tr('已达连接上限','Link limit reached'):tr('接入站厅','Connect to hall'),()=>{
        this.level=null;this.hubRoof=false;this.fit();
        this.edit(()=>{(p.hubs??=[]).push({...l,meters:Math.round(r.meters),climb:Math.abs(r.end.floor-r.level)});this.hubProposal=null;});
      },'plus','primary'),!r.legal||all.length>=4));
      else{
        const flow=this.report?.indoor?.find(d=>d.indoor===H.key(l));
        if(flow)this.body.append(this.periodPicker(),hint(periods()[this.period]+tr(' · 预估进站 ',' · Est. in ')+num(flow.in)+tr(' / 出站 ',' / out ')+num(flow.out)+perHour(),flow.ratio>1));
      }
      this.body.append(hint(tr('点图中编号切换接驳口。橙色为预览，绿色为方案内连接。分层可查看公共厅、站台或出发层。','Pick a numbered entrance. Amber previews a route. Green shows a planned link. Select a floor to look inside.')));
    }
    showexit(p){
      if(this.hubSites.length||p.hubs?.length)this.body.append(btn('hub-open',tr('连接机场或火车站','Connect to airport or rail'),()=>this.switchTab('hub'),'building','soft'));
      this.group(tr('地面出入口','Street access')+' · '+p.exits.length+'/8',cls('row',this.addButton('exit'),this.auto()));
      const i=clamp(this.selected?.kind==='exit'?this.selected.i:0,0,p.exits.length-1),f=p.exits[i];
      if(!f)return;
      this.group('',this.choices('exit',p.exits.map((_,j)=>[j,code(j)]),i,j=>this.select(pick('exit',j))));
      const r=this.report?.exits?.[i];
      const degrees=mod(Math.round((f.angle??Math.atan2(f.y,f.x))*180/PI),360);
      if(r){
        const road=r.near?.length;
        if(road||!r.direct)this.body.append(hint(road?tr('已连接步行道路 · 至站厅 ','Street access · Hall ')+mins(r.walk):
          tr('请靠近步行道路或开放的设施入口','Move closer to a street or an open entrance'),!r.connected));
        if(r.direct)this.body.append(hint(code(i)+tr(' 口已连接 ',' · ')+CM.Fac.accessLabel(r.direct)));
      }
      if(r?.connected&&r.in!=null)this.body.append(hint(periods()[this.period]+' · '+tr('进站 ','In ')+num(r.in)+tr(' / 出站 ',' / Out ')+num(r.out)+tr(' 人次/时',' p/h')));
      this.group('',this.adjust('exit-angle',tr('站口朝向','Heading'),degrees,0,360,15,'°',v=>this.edit(()=>{f.angle=v*PI/180;}),true),this.alignStreet(f,true),this.location(f),this.pin(f),
        disabled(btn('remove-exit',tr('删除站口','Remove exit'),()=>this.remove('exit',i),'trash','subtle'),p.exits.length<=1));
      this.body.append(hint(tr('拖动站口移动，拖动圆柄转向。最远可离站心 300 米。','Drag exits to move them. Turn with the round handle. Stay within 300 m.')));
    }
    fittingTools(){
      this.subTabs(this.tab,[['facility',tr('运营设施','Equipment'),'gear'],['decor',tr('车站装修','Decor'),'palette']]);
    }
    moveDecor(p,old,floor){
      if(old!==0&&!decorFloors(p).includes(old))for(const d of p.decor||[])if(d.floor===old)d.floor=floor;
    }
    showFacade(p){
      const D=this.D,look=p.facade,year=this.g.clock.y;
      const set=patch=>this.edit(()=>{Object.assign(look,patch);});
      const lines=p.platforms.map(q=>this.net.lines[q.lid]).filter(Boolean);
      const station={...this.st,size:p.size,type:this.preview.station?.type||this.st.type};
      const era=CM.Agents.eraOf(Math.max(this.st.built?.[0]||year,year-40,look.renov||0));
      const actual=look.style==='auto'?({early:'heritage',future:'tech'}[era]||'modern'):look.style;
      const artwork=this.ui.stationArt(station,lines,{...look,style:actual});
      const district=this.g.city.regionAt?.(station.x,station.y)?.plan;
      const suggested=({oldmix:'heritage',cbd:'modern',newtown:'modern',campus:'garden',ind:'industrial',resind:'industrial'})[district];
      const opts=key=>D.facadeOptions[key].map(([v])=>[v,D.facadeName(key,v)]);
      const headline=tr('建筑风格','Building')+(suggested?tr(' · 推荐',' · Suggested ')+D.facadeName('style',suggested):'');
      this.group(headline,h('div',{class:'sts-facade-preview',html:artwork}),
        this.choices('exterior',opts('style'),look.style,style=>set({style})));
      const line=tr('线路色','Line color'),tiles=[null,...CM.UI.DECOR_COLORS].map((color,i)=>{
        const b=toggle('facade-color-'+i,color||line,color===look.color,()=>set({color}));
        b.replaceChildren(h('i',{'aria-hidden':'true',style:{background:color||this.lineColor(p.platforms[0].lid)}},color?null:tr('线','L')));
        return b;
      });
      this.group(tr('建筑主题色','Exterior color')+' · '+(look.color||line),cls('facade-colors',...tiles));
      const select=(k,title)=>cls('facade-option',text(title),this.choose('facade-'+k,title,opts(k),look[k],v=>set({[k]:v})));
      this.group('',select('art',tr('公共艺术','Public art')),select('sign',tr('标识风格','Signs')));
      const renew=btn('renovate',tr('翻新至 ','Renew to ')+year+tr(' 年',''),()=>set({style:'auto',renov:year}),'sparkle');
      const reset=btn('reset-facade',tr('恢复建筑默认','Reset exterior'),()=>set(D.facade()),'undo');
      this.body.append(cls('facade-actions',disabled(renew,look.style==='auto'&&era===CM.Agents.eraOf(year)),
        disabled(reset,look.style==='auto'&&!look.color&&look.art==='none'&&look.sign==='std')));
    }
    showdecor(p){
      this.fittingTools();
      const D=this.D,style=D.style(p),names=finishes(),items=p.decor||[];
      this.disclosure('facade',tr('建筑与标识','Exterior & signs'),D.facadeName('style',p.facade.style),()=>this.showFacade(p));
      const chooseStyle=(key,title)=>{
        const colors=Object.entries(names[key]).map(([k,name])=>{
          const btn=toggle(key+'-'+k,name,k===style[key],()=>this.edit(()=>{
            const v={...style,[key]:k};
            if(same(v,D.style(null)))delete p.style;else p.style=v;
          }));
          const pal=D.palette({style:{...style,[key]:k}},this.lineColor(p.platforms[0].lid));
          const fill=key==='theme'?'linear-gradient(135deg,'+pal.base+' 52%,'+pal.roof+' 52% 79%,'+pal.trim+' 79%)':pal[key];
          btn.prepend(h('i',{style:{background:fill},'aria-hidden':'true'}));
          return btn;
        });
        this.group(title,cls('finishes '+key,...colors));
      };
      chooseStyle('theme',tr('站内材质','Interior finishes'));
      chooseStyle('accent',tr('导向色','Wayfinding'));
      chooseStyle('light',tr('灯光','Lighting'));
      const floors=decorFloors(p);
      const decorLabel=f=>f===p.hall?tr('站厅','Hall')+' '+floorName(D,f):f===0?tr('地面','Ground'):floorName(D,f);
      const target=this.place?.decor?this.place.floor:floors.includes(this.level)?this.level:floors.includes(this.decorLevel)?this.decorLevel:p.hall;
      const shelf=Object.keys(ornaments).map(kind=>{
        const active=this.place?.decor&&this.place.kind===kind;
        return disabled(toggle('add-'+kind,D.decorName(kind),active,()=>{
          if(this.view==='section')this.changeView('plan');
          this.level=target;this.decorLevel=target;
          this.place=active?null:{kind,decor:true,floor:target};
          this.refresh();
        },ornaments[kind]),items.length>=24);
      });
      this.group(tr('摆件','Objects')+' · '+items.length+'/24',this.choices('place-floor',floors.map(f=>[f,decorLabel(f)]),target,v=>{
        this.level=this.decorLevel=v;if(this.place?.decor)this.place.floor=v;else this.place=null;this.refresh();
      }),cls('ornaments',...shelf));
      if(items.length){
        const i=clamp(this.selected?.kind==='decor'?this.selected.i:0,0,items.length-1),f=items[i];
        const list=items.map((v,j)=>[j,(j+1)+'. '+D.decorName(v.kind)+' · '+decorLabel(v.floor)]);
        const selector=this.choose('decor-item',tr('选择摆件','Select object'),list,i,j=>this.select(pick('decor',j)));
        const remove=btn('remove-decor',tr('移除摆件','Remove object'),()=>this.remove('decor',i),'trash','icon subtle',true);
        this.group(tr('编辑摆件','Edit object'),cls('row',selector,remove),this.choices('decor-floor',floors.map(n=>[n,decorLabel(n)]),f.floor,v=>this.edit(()=>{
          f.floor=v;this.decorLevel=this.level=v;this.selected=pick('decor',i);
        })),this.adjust('decor-angle',tr('摆件朝向','Heading'),mod(Math.round((f.angle||0)*180/PI),360),0,360,15,'°',v=>this.edit(()=>{
          this.selected=pick('decor',i);f.angle=v*PI/180;
        }),true),this.location(f));
      }
      this.body.append(hint(tr('可在平面或 3D 预览中放置、拖动摆件。装修免费，不影响客流。','Tap to place objects and drag to move them. Decor is free and does not affect ridership.')));
    }
    focusDecor(){
      const node=this.body.querySelector('[data-st="decor-item"]')?.closest('.sts-group');
      if(node)this.body.scrollTop+=node.getBoundingClientRect().top-this.body.getBoundingClientRect().top-8;
    }
    fixtureEffect(f,r){
      const [benefit,cost]=effects()[f.kind];
      const block=cls('effect',cls('plus',text('+','b'),text(benefit)),cls('minus',text('−','b'),text(cost)));
      if(f.kind==='lift'&&r?.accessible===false)block.append(hint(tr('还未连通站台和站厅','Not yet connected to the concourse'),true));
      if(r?.obstruction>0)block.append(hint((f.kind==='shop'?tr('附近通道损失最多 ','Nearby capacity loss up to '):tr('商铺影响通行能力 −','Shop obstruction −'))+ratio(r.obstruction),true));
      if(r?.cap)block.append(hint((this.report.simulated?tr('模拟 · ','Sample · '):'')+periods()[this.period]+' · '+num(r.flow)+' / '+num(r.cap)+perHour()+
        (r.queue>0?' · '+tr('排队 ','Queue ')+seconds(r.queue):''),r.ratio>=1));
      const rate=this.D.facilityRate?.(f.kind);
      if(rate){
        const st=this.preview.station||this.st;
        const {build,month}=this.stationPrices();
        const price=rate*M.stationCost(st.type,'M',this.g.clock.y)*build;
        const operating=rate*CM.CFG.ops.stationDaily.M*.65*month;
        block.append(hint(tr('每组约 ','Per group ~')+U.fmtMoney(price,1)+tr(' · 每月维护 ',' · Monthly ')+U.fmtMoney(operating,1)));
      }
      return block;
    }
    showfacility(p){
      this.fittingTools();
      const kinds=types();
      this.group(tr('点选后在图中放置','Choose and place')+' · '+p.facilities.length+'/32',cls('palette',...Object.keys(kinds).map(k=>this.addButton(k)),this.auto()));
      if(!fixtureFloors(p,'stairs').length)this.body.append(hint(tr('站台与站厅同层，无需楼梯、扶梯或电梯。','All platforms are on the concourse level. No stairs, escalators or lifts are needed.')));
      if(!p.facilities.length)return;
      const i=clamp(this.selected?.kind==='facility'?this.selected.i:0,0,p.facilities.length-1),f=p.facilities[i],r=this.report?.facilities?.[i];
      const items=p.facilities.map((v,j)=>[j,(j+1)+'. '+kinds[v.kind][0]+' · '+this.D.label(v.floor)+' × '+v.count]);
      this.group('',this.choose('item',tr('设施','Fixture'),items,i,j=>this.select(pick('facility',j))),
        this.adjust('count',tr('组数','Groups'),f.count,1,8,1,'',v=>this.edit(()=>{f.count=v;})));
      this.body.append(this.fixtureEffect(f,r));
      const floors=f.kind==='hall'?[...new Set([p.hall,...platformFloors(p).filter(v=>halls.includes(v))])]:stationPart(f.kind)?fixtureFloors(p,f.kind):[p.hall];
      if(floors.length&&(floors.length>1||!floors.includes(f.floor)))this.group(tr('设施楼层','Location'),this.choices('item-floor',floors.map(v=>[v,floorName(this.D,v)]),f.floor,v=>this.edit(()=>{f.floor=v;if(this.level!=null)this.level=v;})));
      if(f.kind==='escalator')this.group(tr('扶梯运行方向','Escalator direction'),this.choices('dir',[['both',tr('双向','Both')],['up',tr('上行','Up')],['down',tr('下行','Down')]],f.dir,v=>this.edit(()=>{f.dir=v;})));

      this.group('',this.location(f),this.pin(f),btn('remove-facility',tr('删除设施','Remove'),()=>this.remove('facility',i),'trash','subtle'));
    }
    showflow(){
      const r=this.report,b=this.before;
      this.group('',this.periodPicker());
      if(!r||!b){this.body.append(hint(tr('请先检查方案连接','Check station connections.')));return;}
      this.group(r.simulated?tr('模拟客流 · 人次/时','Example demand · p/h'):tr('客流预览 · 人次/时','Expected flow · p/h'),
        cls('metrics',...['in','out','xfer'].map((k,i)=>h('div',{style:{'--key':C[k]}},text([tr('进站','In'),tr('出站','Out'),tr('换乘','Transfer')][i]),text(num(r[k]),'b')))));
      this.group(tr('高负荷环节','Bottlenecks'),...['gate','xfer','plat'].map((k,i)=>{
        const v=r[k+'Ratio']||0;
        return cls('meter',text([tr('进出站','Gates'),tr('换乘','Transfer'),tr('站台','Platform')][i]),h('i',null,h('i',{style:{width:clamp(v*100,0,100)+'%',background:v>1?C.heavy:v>.8?C.xfer:C.out}})),text(Math.round(v*100)+'%','b'));
      }),r.bottleneck?hint(r.bottleneck,true):null,this.pressureButton());
      const links=r.transfers?.length;
      this.group('',comparison(tr('对比','Compare')),
        links?change(tr('换乘含排队','Transfer'),b.xferTime,r.xferTime,seconds):null,
        links?change(tr('换乘延误','Transfer delay'),b.xferQueue,r.xferQueue,seconds):null,
        links?change(tr('换乘能力','Transfer cap.'),b.xferCap,r.xferCap,num,true):null,
        change(tr('进站步行','Access'),b.ingress,r.ingress,seconds),
        change(tr('出站步行','Egress'),b.egress,r.egress,seconds),
        change(tr('最长排队','Longest queue'),b.queue,r.queue,seconds),
        change(tr('进出站能力','Gate cap.'),b.gateCap,r.gateCap,num,true),
        change(tr('站台能力','Platform cap.'),b.platCap,r.platCap,num,true),
        this.monthlyCost());
      if(r.exits?.some(e=>e.in!=null))this.group(tr('站口分布 · 人次/时','Exit demand · p/h'),
        cls('compare',text(tr('站口','Exit')),text(tr('进站','In')),text(tr('出站','Out'))),
        ...r.exits.map((e,i)=>cls('compare',text(code(i),'b'),text(num(e.in)),text(num(e.out)))));
      this.body.append(hint(tr('站口分布根据周边用地和时段估算。动画表示分流与排队趋势。','Estimated from nearby land use and time of day. Animation shows routing and queue trends.')));
    }
    loadPlan(p){
      this.interrupt();
      if(p!==this.initial){
        try{p=this.D.keepPins(this.net,this.plan,p,this.g.city,this.st);}
        catch(e){return this.notify(e.message,true);}
        if([...this.plan.facilities,...this.plan.exits].some(f=>f.pinned)&&(this.D.verifyShape(p)||this.D.placement(this.net,p)))
          return this.notify(tr('固定项与方案冲突，请先取消固定','Unpin conflicting items first'),true);
      }
      this.level=null;this.place=null;this.loadingPlan=true;
      try{this.edit(()=>{
        this.platform=0;
        const kind=['exit','facility'].includes(this.tab)?this.tab:'platform';
        this.selected=pick(kind,clamp(this.selected?.kind===kind?this.selected.i:0,0,p[shelf(kind)].length-1));
        if(kind==='exit'&&this.view==='3d')this.level=0;
        return copy(p);
      });}
      finally{this.loadingPlan=false;}
      this.fit();this.draw();
      this.notify(same(this.plan,this.initial)?tr('已恢复原样','Original restored'):tr('已套用，可撤销','Applied. Undo available.'));
    }
    showblueprint(p){
      const templates={island:tr('一岛两线','Island'),side:tr('两侧两线','Side'),spanish:tr('一岛两侧','Spanish'),cross:tr('十字换乘','Cross'),parallel:tr('平行换乘','Parallel'),stack:tr('上下叠式','Stacked'),shared:tr('双岛同台','Paired'),hub:tr('综合枢纽','Hub')};
      const physical=p.platforms.filter(q=>this.D.coHost(p,q)===q);
      const single=physical.length<2,suggest=this.D.recommend(this.net,p);
      const apply=k=>this.loadPlan(this.D.template(p,k,this.g.city,this.st,this.net));
      const recommend=()=>single?this.loadPlan(this.D.auto(p,this.g.city,this.st,this.net)):apply(suggest.key);
      this.group('',btn('recommended',tr('推荐 · ','Suggested · ')+(templates[suggest.key]||formNames()[suggest.key]||tr('原有结构','Current layout')),recommend,'sparkle','soft'),hint(suggest.reason));
      this.group(tr('预设结构','Templates'),cls('templates'+(single?' single':''),...Object.entries(templates).slice(0,single?3:8).map(([k,title],i)=>
        disabled(btn('template-'+k,title,()=>apply(k),i<3?'station':i===7?'building':'merge'),k==='shared'&&physical.slice(0,2).some(q=>coGroup(p,q))))),
        single?null:hint(tr('换乘预设会重排站台。','Interchange presets reposition platforms.')));
      this.group('',cls('row',this.auto(),disabled(btn('restore',tr('恢复原样','Restore'),()=>this.loadPlan(this.initial),'undo'),same(this.initial,p))));
      this.group(tr('我的蓝图','Blueprints')+' · '+this.library.length+'/16',
        btn('save',tr('保存当前设计','Save current design'),()=>this.save(),'save','soft'),
        this.D.templates?hint(tr('单站台蓝图可按地下、地面、高架分别设为默认建站模板。','Single-platform plans can be defaults for each construction type.')):null,
        ...this.library.map((b,i)=>{
          const use=btn('use-'+i,b.name,()=>{
            try{
              const plan=this.D.adapt(p,b.plan,this.net);
              const error=this.D.verifyShape?.(plan);
              if(error)return this.notify(error,true);
              this.loadPlan(plan);
            }catch{return this.notify(tr('蓝图不适用于本站','Incompatible blueprint'),true);}
          },'folder','library');
          use.setAttribute('data-no-i18n','');
          const item=this.D.templates?.item(b);
          if(item)use.prepend(text(floorName(this.D,item.plan.platforms[0].floor),'small'));
          return cls('row sts-library-row',use,this.templateToggle(b,i),btn('delete-'+i,tr('删除蓝图','Delete'),()=>this.ask(tr('删除这份蓝图？','Delete blueprint?'),b.name,tr('删除','Delete'),()=>this.saveLibrary(this.library.filter(v=>v!==b)),true),'trash','icon subtle',true));
        }));
      this.body.append(hint(tr('按本站线路顺序套用，站名和线路不变。预设会重排配线、站口和设施，可随时撤销。','Mapped by line order. Templates reset tracks, exits and fixtures. Undo to restore.')));
    }
    readRoads(){
      const {x,y}=this.st,c=this.g.city,geo=CM.Geo,roads=this.roads=[],dim=CM.CFG.CELL_M;
      const query=bk=>geo.query(bk,x-3,y-3,x+3,y+3);
      function add(p,w,name){if(!p?.length)return;const pts=[];for(let i=0;i<p.length;i+=2)pts.push([(p[i]-x)*dim,(p[i+1]-y)*dim]);roads.push({pts,w,name});}
      if(geo?.streetBk&&geo.streets)for(const i of query(geo.streetBk))add(geo.streets[i]?.p,5);
      if(c.roadWayBk&&c.roadsBuilt&&CM.RoadPlan){
        const on=CM.RoadPlan.visible(c),ways=CM.RoadPlan.geometry(c).ways;
        for(const i of query(c.roadWayBk)){
          if(!on[i])continue;
          const w=ways[i],group=w&&c.roadGroups[w.g];if(!group||(group.flags&2))continue;
          add(w.p,group.cls>3?16:9,group.name);
        }
      }
    }
    select(s){
      if(!s)return;
      if(this.sheet===0&&this.flow)this.sheet=1;
      if(s.kind==='transfer'){
        const t=this.plan.transfers[s.i];if(t)this.selectPair(this.plan,t.a,t.b);return;
      }
      const changed=this.selected?.kind!==s.kind||this.selected.i!==s.i;
      this.selected=s;
      if(s.kind==='platform')this.platform=s.i;
      if(s.kind!==this.tab&&!(s.kind==='platform'&&this.tab==='track')){this.body.scrollTop=0;this.tab=s.kind;}
      else if(changed&&s.kind==='platform')this.body.scrollTop=0;
      this.place=null;
      const f=s.kind==='platform'?levelOf(at(this.plan,s),this.level):at(this.plan,s)?.floor??(s.kind==='hall'?this.plan.hall:0);
      if(this.level!=null&&f!==this.level)this.level=null;
      if(s.kind==='decor'){this.level=this.decorLevel=f;this.flow=false;}
      if(this.view==='3d'&&s.kind==='exit')this.level=0;
      if(this.w&&this.h){
        const [x,y]=this.transform().point(at(this.plan,s)||{x:0,y:0},f);
        const pad=s.kind==='exit'||s.kind==='decor'?54:12;
        if(x<pad||x>this.w-pad||y<pad||y>this.h-pad){
          this.tx+=this.w/2-x;this.ty+=this.h/2-y;
        }
      }
      this.refresh();this.focusProperties();
      if(changed)this.animate(this.sheet===0?this.grip:this.body,[{opacity:.62},{opacity:1}],155);
    }
    homeAngle(){
      const axis=this.tab==='hub'?this.hubSites.find(q=>CM.HubLinks.key(q)===this.hubKey)?.room.angle:null;
      this.homeYaw=mod(-.34-(axis??this.plan.platforms[0].angle??0)+PI/2,PI)-PI/2;
      this.yaw=this.homeYaw;this.pitch=this.tab==='hub'?.57:HOME;
    }
    fit(){
      this.tx=this.ty=0;this.zoom=1;this.bounds=null;this.homeAngle();
    }
    advance(t){
      const keys=['zoom','tx','ty','yaw','pitch','spread'];
      const instant=!this.shown||this.shown.view!==this.view||CM.Settings?.reducedMotion?.();
      const a=instant?1:1-Math.exp(-clamp(t-(this.motionTime||t-16),4,36)/(this.touches.size?29:83));
      this.motionTime=t;
      const v=this.shown||={view:this.view};v.view=this.view;
      let more=false;
      for(const k of keys){
        const d=k==='yaw'?mod(this[k]-v[k]+PI,TAU)-PI:this[k]-v[k];
        if(instant||Math.abs(d)<((k==='tx'||k==='ty')?.16:k==='spread'?.007:.00036))v[k]=this[k];
        else{v[k]+=a*d;more=true;}
      }
      return more;
    }
    plane(q,tf,z=0){
      const u=(q.x-tf.x)/tf.scale,v=(q.y-tf.y)/tf.scale;
      if(this.view!=='3d')return [u,v];
      const d=(v+z*Math.cos(tf.pitch))/Math.sin(tf.pitch),c=Math.cos(tf.yaw),s=Math.sin(tf.yaw);
      return [c*u+s*d,-s*u+c*d];
    }
    shape(p){
      return this.D.deck(this.net,this.plan,p);
    }
    extents(){
      if(this.bounds)return this.bounds;
      let R=84,minX=-16,maxX=16,minY=-16,maxY=16;
      // 用图纸实际轮廓适配长折返线，避免把整座车站缩成围绕站心的圆。
      const points=[];
      const push=(x,y,floor)=>{
        points.push([x,y,GAP*floor]);
        R=Math.max(R,Math.hypot(x,y));
        minX=Math.min(x,minX);maxX=Math.max(x,maxX);minY=Math.min(y,minY);maxY=Math.max(y,maxY);
      };
      const layout=this.original?this.initial:this.plan;
      for(const source of layout.platforms)for(const {q:p,ly} of this.D.decks(this.net,layout,source)){
        const extra=this.D.reserveLength(p)||this.D.trackLength(p);
        for(const sign of [1,-1]){
          const l=sign*(ly.half+6+(isReserve(p)||p.track==='passing'||endOf(p)===sign?extra:0));
          for(const y of [-ly.out,ly.out])push(p.x+l*Math.cos(p.angle)-y*Math.sin(p.angle),p.y+l*Math.sin(p.angle)+y*Math.cos(p.angle),p.floor);
        }
      }
      for(const f of [...layout.exits,...layout.facilities,...(layout.decor||[])])push(f.x,f.y,f.floor||0);
      if(this.hub)CM.HubView.bounds(this.hub,push);
      const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
      return this.bounds={X:Math.max(80,(maxX-minX)/2),Y:Math.max(45,(maxY-minY)/2),R,cx,cy,points};
    }
    transform(pose=this){
      const w=this.w,h=this.h,over=this.flow?28:0,{X,Y,R,cx,cy}=this.extents(),levels=this.hubLevels(this.original?this.initial:this.plan);
      const separation=this.view==='3d'&&this.level==null?Math.round((pose.spread||0)*48)/48:0,spacing=GAP+separation*23;
      const hi=Math.max(...levels),lo=Math.min(...levels),middle=(hi+lo)/2;
      const margin=this.approaches?.adj.has(this.sid)?24:0;
      let base=Math.min((w-58)/(2*(X+margin)),(h-over-58)/(2*(Y+(Y>X?margin:0))));
      if(this.view==='section')base=(w-94)/(2*R);
      let pivotX=0,pivotY=0;
      if(this.view==='3d'){
        const c=Math.cos(pose.yaw),s=Math.sin(pose.yaw),rise=Math.sin(pose.pitch),flat=Math.cos(pose.pitch);
        pivotX=cx*c-cy*s;pivotY=(cx*s+cy*c)*rise-middle*spacing*flat;
        // 旋转时保持比例，以初始角度计算适配尺寸。
        const ca=Math.cos(this.homeYaw),sa=Math.sin(this.homeYaw);
        let rx=42,ry=22;
        for(const [x,y,z] of this.bounds.points){
          rx=Math.max(rx,Math.abs((x-cx)*ca-(y-cy)*sa));
          ry=Math.max(ry,Math.abs(((x-cx)*sa+(y-cy)*ca)*Math.sin(HOME)-(z/GAP-middle)*spacing*Math.cos(HOME)));
        }
        const padding=lo<0?5-lo*GAP*.43:0;
        base=Math.min((w-26)/(2*rx+padding*2+12+margin*1.35),(h-over-20)/(2*ry+padding*1.3+14+margin*.4));
      }
      const scale=Math.max(.08,base)*pose.zoom;
      const gap=clamp((h-over-48)/(hi-lo+1),16,98)*Math.sqrt(pose.zoom);
      const centerX=w/2+pose.tx+(this.view==='section'?14:this.view==='plan'?-cx*scale:-pivotX*scale);
      const centerY=(h+over)/2+pose.ty+(this.view==='section'?middle*gap:this.view==='3d'?-pivotY*scale:-cy*scale);
      const angle=this.hub?Math.atan2(this.hub.r.end.y,this.hub.r.end.x):((this.original?this.initial:this.plan).platforms[this.platform]?.angle||0);
      const {yaw,pitch}=pose,c=Math.cos(yaw),sn=Math.sin(yaw);
      const project=(x,y,z=0)=>this.view==='3d'?
        [centerX+(x*c-y*sn)*scale,centerY+((x*sn+y*c)*Math.sin(pitch)-z*Math.cos(pitch))*scale]:
        [centerX+x*scale,centerY+y*scale];
      const point=(a,floor=a.floor||0)=>this.view==='section'?
        [centerX+(a.x*Math.cos(angle)+a.y*Math.sin(angle))*scale,centerY-floor*gap]:
        project(a.x,a.y,floor*spacing);
      return {x:centerX,y:centerY,scale,w,h,point,gap,lo,hi,project,yaw,pitch,spacing,separation};
    }
    zoomAt(k,x=this.w/2,y=this.h/2,turn=0){
      const old=this.transform();
      this.zoom=clamp(this.zoom*k,.35,this.view==='section'?7:18);
      if(this.view!=='3d')turn=0;
      this.yaw+=turn;
      const next=this.transform(),mult=next.scale/old.scale;
      if(turn){
        // 两指转动时，以楼层中面上的双指中点为锚。投影纵向须还原俯角压缩。
        const z=(old.hi+old.lo)*old.spacing/2*Math.cos(this.pitch);
        const dx=x-old.x,dy=(y-old.y+z*old.scale)/Math.sin(this.pitch),c=Math.cos(turn),s=Math.sin(turn);
        this.tx+=x-next.x-(dx*c-dy*s)*mult;
        this.ty+=y-next.y+z*next.scale-(dx*s+dy*c)*mult*Math.sin(this.pitch);
      }else{
        this.tx+=x-next.x-(x-old.x)*mult;
        this.ty+=y-next.y-(y-old.y)*(this.view==='section'?Math.sqrt(mult):mult);
      }
      this.draw();
    }
    resize(){
      const w=this.stage.clientWidth,h=this.stage.clientHeight;
      if(w<60||h<40||this.dead)return;
      const dpr=Math.min(devicePixelRatio||1,2);
      if(w!==this.w||h!==this.h||dpr!==this.dpr){
        this.w=w;this.h=h;this.dpr=dpr;
        this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);
        this.ctx.setTransform(dpr,0,0,dpr,0,0);this.draw();
      }
    }
    draw(loop=false){
      if(!loop)this.dirty=true;
      if(this.dead||!this.w||this.raf||document.hidden)return;
      this.raf=requestAnimationFrame(t=>{
        this.raf=0;if(this.dead||document.hidden)return;
        if(!this.root.isConnected||this.ui.g()!==this.g)return this.close(false,true);
        const live=()=>!CM.Settings?.reducedMotion?.()&&(this.flow||this.hub?.built||this.view==='3d'&&this.movingTrains||this.link?.path&&this.level==null&&!this.original);
        const moving=this.advance(t),settle=this.moving;this.moving=moving;
        if(this.transition||this.dirty||moving||settle||!live()||!this.lastPaint||t-this.lastPaint>31||this.touches.size){
          this.dirty=false;this.paint(t);this.lastPaint=t;
        }
        if(moving||this.transition||live())this.draw(true);
      });
    }
    // 相机、分层和楼层过渡只影响投影，实际标高、校验和计价都使用编辑完成的图纸。
    presentation(t){
      const cur=this.original?this.initial:this.plan,move=this.transition;
      if(move){
        const f=clamp((t-move.start)/300,0,1);
        if(f>=1||CM.Settings?.reducedMotion?.())this.transition=null;
        else{
          const a=1-(1-f)**3,from=move.from;
          const mix=(v,w)=>v+(w-v)*a;
          const platforms=cur.platforms.map((q,i)=>{
            const b=from.platforms[i];
            if(b.lid!==q.lid)return q;
            return {...q,x:mix(b.x,q.x),y:mix(b.y,q.y),angle:q.angle+(mod(b.angle-q.angle+PI/2,PI)-PI/2)*(1-a),
              displayLevel:mix(b.floor,q.floor),width:mix(b.width,q.width)};
          });
          return {...cur,platforms,displayHall:mix(from.hall,cur.hall)};
        }
      }
      return cur;
    }
    paint(t){
      const ctx=this.ctx,tf=this.transform(this.shown||this),p=this.presentation(t),{point,w,h,scale:s}=tf;
      const link=this.link;
      const selection=this.original?null:this.selected;
      const forecast=this.original?this.before:this.report;
      const selectedLine=selection?.kind==='platform'?p.platforms[selection.i]:null;
      const focus=link?.focus||(selectedLine?new Set(coGroup(p,selectedLine)||[selectedLine.lid]):null);
      if(focus)for(const pair of p.transfers)if(pair.kind==='shared'&&(focus.has(pair.a)||focus.has(pair.b))){focus.add(pair.a);focus.add(pair.b);}
      tf.focus=focus;tf.link=link;
      ctx.clearRect(0,0,w,h);ctx.lineJoin=ctx.lineCap='round';ctx.save();
      const pal=this.D.palette(p,this.lineColor(p.platforms[0].lid));
      const dark=document.documentElement.dataset.theme==='dark',ink=dark?'#dfebf5':'#26425e',edge=dark?'#849cb1':'#9cb5cc';
      this.hits=[];const badges=[];
      this.hubHits=[];
      const hubOverlay=()=>CM.HubView.overlay(ctx,this.hub,p,tf,this.level,t,this.view,this.hubHits);
      const city=this.showMap&&!this.hub&&this.view!=='section'?this.district:null;
      city?.paint(ctx,tf,this.view==='3d');
      const paths=this.view==='section'?[]:this.approaches.read(p,q=>this.D.deck(this.net,p,q),tf.spacing);
      if(this.view==='plan')CM.StationApproaches.plan(ctx,tf,paths,this.level,selection,dark);
      if(this.view==='3d'&&CM.StationPreview){
        const overlay=[];
        this.controls(ctx,tf,dark,overlay);
        this.movingTrains=CM.StationPreview.draw(ctx,{hub:this.hub,layout:p,net:this.net,sid:this.sid,g:this.g,selected:selection,level:this.level,flow:this.flow,period:this.period,drawFlow:this.flow&&forecast&&!this.drag?.before?project=>this.drawFlow(ctx,t,project,forecast):null,...tf,t,city,paths,shape:q=>this.D.deck(this.net,p,q),drawLink:link?()=>this.trace(ctx,tf,t):null,controls:this.hits,revision:this.revision,baseline:this.original,editing:!!this.drag?.before||!!this.transition});
        for(const draw of overlay)draw();hubOverlay();
        this.markPressure(ctx,tf,t,forecast);
        this.markIssue(ctx,tf);
        ctx.restore();return;
      }
      const section=this.view==='section';
      const hit=(kind,i,x,y,rx,ry=rx,angle=0,handle=0)=>this.hits.push({kind,i,x,y,rx,ry,angle,handle});
      const is=(k,i)=>selection?.kind===k&&selection.i===i;
      const shown=f=>this.level===null||this.level===f;
      const shared=a=>p.transfers.find(t=>t.kind==='shared'&&(a.lid===t.a||a.lid===t.b));
      const [hx,hy]=point({x:0,y:0},p.displayHall??p.hall),sameLevel=platformFloors(p).includes(p.hall);
      if(section){
        for(let f=tf.hi;f>=tf.lo;f--){
          const y=tf.y-f*tf.gap;
          if(f===0)rect(ctx,0,y+2,w,h,0,dark?'#9eaabb0d':'#aabba817');
          stroke(ctx,[[36,y],[w,y]],edge,f===0?1.7:.7,f===0?null:[5,5]);
          // 狭小剖面会避让轨道隐藏长标注，把同层站厅保留在左侧刻度上。
          const hall=f===p.hall&&sameLevel&&shown(f)&&tf.gap>=20&&y>=11&&y<h-11;
          label(ctx,floorName(this.D,f),20,hall?y-5:y,ink,10);
          if(hall)label(ctx,tr('站厅','Hall'),20,y+6,dark?'#97dfd8':'#156e73',10);
        }
      }else{
        const context=this.tab==='exit'||this.place?.kind==='exit'||this.level===0;
        if(context){
          ctx.beginPath();ctx.arc(tf.x,tf.y,300*s,0,TAU);ctx.setLineDash([5,5]);ctx.strokeStyle=edge;ctx.lineWidth=1;ctx.stroke();ctx.setLineDash([]);
        }
        const step=chooseStep(s),grid=step*s;
        ctx.fillStyle=edge;ctx.globalAlpha=city?.18:.42;
        for(let x=mod(tf.x,grid);x<w;x+=grid)for(let y=mod(tf.y,grid);y<h;y+=grid)ctx.fillRect(x,y,1.4,1.4);ctx.globalAlpha=1;
        stroke(ctx,[[tf.x,0],[tf.x,h]],edge,.7,[4,6]);stroke(ctx,[[0,tf.y],[w,tf.y]],edge,.7,[4,6]);
      }
      if(this.hub)CM.HubView.plan(ctx,this.hub,tf,this.level,section,dark);
      const muted=!!link||this.tab==='platform'||this.tab==='track';
      if(shown(p.hall)){
        const k=({S:44,M:64,L:88,XL:112}[p.size]||64)*s,l=section?7:12.8*s;
        const angle=section?0:p.platforms[0].angle;
        ctx.save();if(muted&&!section)ctx.globalAlpha=.38;ctx.translate(hx,hy);ctx.rotate(angle);
        rect(ctx,-k/2,-l,k,2*l,4,p.style?pal.roof+'c4':dark?'#358fb0ad':'#b0dcdfc5',p.style?pal.trim:'#218584',1.5);
        if(k>52)for(const d of [-1,1])for(const j of [-.4,-.2,.2,.4])dot(ctx,j*k,d*l*.82,clamp(s,.9,3),ink);
        ctx.restore();hit('hall',0,hx,hy,k/2,Math.max(9,l),angle);
        if(!sameLevel&&(section||this.tab==='hall'||this.level===p.hall))label(ctx,tr('站厅','Hall'),hx,hy-(section?16:l+10),ink,11);
      }
      if(section&&shown(p.hall)){
        for(const f of p.facilities)if(f.floor!==p.hall&&shown(f.floor)&&['stairs','lift','escalator'].includes(f.kind)){
          const a=point(f),b=point(f,p.hall);
          if(f.kind!=='lift')b[0]+=Math.sign(a[1]-b[1])*12;
          const elevator=f.kind==='lift',color=elevator?'#8375c5':f.kind==='escalator'?'#239e93':edge;
          stroke(ctx,[a,b],dark?'#24384c':'#f9fcff',8);
          stroke(ctx,[a,b],color,5);
          if(!elevator)stroke(ctx,[a,b],dark?'#dbfbff':'#fff',2,[1,4]);
          else rect(ctx,a[0]-4,(a[1]+b[1])/2-5,8,10,2,color,'#fff');
        }
      }
      if(shown(0)&&shown(p.hall))for(const e of p.exits){
        const u=point(e,0);
        stroke(ctx,section?[[hx,hy],[u[0],hy],u]:[[hx,hy],u],edge,2,[4,4]);
      }
      for(const a of p.transfers){
        const first=p.platforms.find(v=>v.lid===a.a),second=p.platforms.find(v=>v.lid===a.b);
        if(a.kind==='direct'&&first&&second&&shown(first.floor)&&shown(second.floor))stroke(ctx,[point(first),point(second)],edge,4,[4,4]);
      }
      const chosen=selectedLine;
      const rank=q=>focus?.has(q.lid)?2:0;
      const order=p.platforms.map((a,i)=>i).sort((a,b)=>rank(p.platforms[a])-rank(p.platforms[b])||p.platforms[a].floor-p.platforms[b].floor);
      for(const index of order)for(const {q:a,ly,deck} of this.D.decks(this.net,p,p.platforms[index])){
        const pair=shared(a),group=coGroup(p,a);
        if(!shown(a.floor)||pair&&pair.b===a.lid)continue;
        if(deck&&!section&&this.level==null)continue;
        const i=group?.includes(chosen?.lid)?this.selected.i:index;
        const floor=a.displayLevel==null?a.floor:a.displayLevel+a.floor-p.platforms[index].floor;
        const [x,y]=point(a,floor),L=ly.half*s,angle=section?0:a.angle;
        const relevant=!focus||focus.has(a.lid);
        const tint=this.lineColor(p.platforms[i].lid),active=is('platform',i)||(pair&&is('platform',p.platforms.findIndex(q=>q.lid===pair.b)));
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        if(!relevant)ctx.globalAlpha=section?.53:.29;
        const tall=section?clamp(tf.gap*.31,12,26):Math.max(16,(ly.out+1.9)*2*s);
        const tk=tall/((ly.out+1.9)*2);
        ctx.shadowColor=active?'rgba(30,110,205,.26)':'rgba(18,36,59,.17)';ctx.shadowBlur=active?12:5;ctx.shadowOffsetY=2;
        if(active)rect(ctx,-L-4,-tall/2-4,2*L+8,tall+8,7,null,tint,1);
        rect(ctx,-L-1,-tall/2-1,2*L+2,tall+2,4,dark?'#223852':'#ffffff',active||link&&relevant?tint:edge,active?1.6:1);
        ctx.shadowBlur=ctx.shadowOffsetY=0;ctx.shadowColor='transparent';
        drawApproach(ctx,a,ly,L,tk,s,section,tint,edge,ink);
        for(const side of (a.pf==='stackSide'?[deck?1:-1]:[-1,1])){
          for(const offset of (ly.inner&&!isReserve(a)?[ly.tk,ly.inner]:[ly.tk])){
            const inner=offset===ly.inner,dir=side*(inner&&pair?.flip?-1:1),track=offset*tk*side;
            const color=inner?pair?this.lineColor(pair.b):ink:tint;
            const lineWidth=clamp(tk*1.55,1.6,5);
            if(!section&&tk>=1.05){
              stroke(ctx,[[-L,track],[L,track]],dark?'#14283e':'#e3ecf4',Math.max(3,tk*2.66));
              for(const d of [-1,1])stroke(ctx,[[-L,track+d*.88*tk],[L,track+d*.88*tk]],ink,clamp(tk*.15,.5,1.5));
            }
            stroke(ctx,[[-L,track],[L,track]],color,lineWidth);
            if(!section&&tk>3.5&&L>24){
              for(let j=-L+2;j<L;j+=Math.max(4,tk*1.5))stroke(ctx,[[j,track-tk],[j,track+tk]],ink,.6);
            }
            if(!section&&tall>26&&L>24){
              for(const p of [-.62,.62]){
                const dx=p*L;
                stroke(ctx,[[dx-dir*3,track-2.2],[dx+dir*2,track],[dx-dir*3,track+2.2]],'#fff',1.6);
              }
            }
          }
        }
        for(const [c,r] of ly.plats){
          const half=tk*r;
          rect(ctx,-L+3,c*tk-half,Math.max(1,2*L-6),half*2,2,p.style?pal.base:dark?'#54718d':'#dce6ed');
          if(half>3&&L>13)for(const sd of [-1,1]){
            const lyY=c*tk+sd*(half-1.7);
            stroke(ctx,[[-L+6,lyY],[L-6,lyY]],dark?'#ffcd75':'#d29e3e',1,[4,2]);
          }
          if(p.style&&half>2&&L>6){
            const beam=clamp(half*.4,1.5,5);
            stroke(ctx,[[-L+5,c*tk],[L-5,c*tk]],pal.light,beam);
            if(half>5)stroke(ctx,[[-L+5,c*tk+half*.55],[L-5,c*tk+half*.55]],pal.accent,clamp(beam*.5,1,3));
          }
          for(const edge of [-1,1]){
            const k=c+edge*r;
            if(!ly.edges.some(v=>Math.abs(v-k)<.01))continue;
            const inside=ly.inner&&Math.abs(k)<ly.tk/2;
            stroke(ctx,[[-L+4,k*tk],[L-4,k*tk]],inside&&pair?this.lineColor(pair.b):tint,clamp(tk*.45,.7,2.3));
          }
        }
        hit('platform',i,x,y,L,Math.max(tall/2,10),angle);
        if(this.tab==='track'&&active&&!section&&isTurn(a)){
          const d=endOf(a),z=L+this.D.trackLength(a)*s;
          const offset=(d*Math.max(12,z-20));
          ctx.save();ctx.translate(offset,-tall*.5-12);ctx.rotate(-angle);
          if(!this.flow&&y+offset*Math.sin(angle)-(tall*.5+12)*Math.cos(angle)>12&&y+offset*Math.sin(angle)-(tall*.5+12)*Math.cos(angle)<h-12){
            const title=heading(a,d),r=ctx.measureText(title).width*.5+8;
            rect(ctx,-r,-9,r*2,18,8,tint);label(ctx,title,0,0,'#fff',10);
          }
          ctx.restore();
        }
        ctx.restore();
        const atHall=a.floor===p.hall;
        if((link?relevant:active||section||p.platforms.length<=3)&&!['facility','exit','flow','blueprint','decor'].includes(this.tab)&&(this.tab!=='hall'||atHall)){
          const content=group?group.map(l=>this.lineName(l)).join(' / '):this.lineName(a.lid)+(pair?' / '+this.lineName(pair.b):''),short=content.length>16?content.slice(0,15)+'…':content;
          const tx=x+(section?0:Math.sin(angle)*Math.min(80,tall/2+50));
          const ty=y-(section?tall/2+10:Math.cos(angle)*(tall/2+17));
          const name=(!section&&this.level==null?this.D.platformFloors(a):[a.floor]).map(f=>floorName(this.D,f)).join('/')+(atHall?tr(' · 站厅',' · Hall'):'')+'  '+short;
          ctx.font='650 11px "Microsoft YaHei",system-ui,sans-serif';const tw=Math.min(w-14,ctx.measureText(name).width+12);
          badges.push({tx,ty,tw,name,col:active||link?tint:edge,active,i,x,y,angle,L});
        }
      }
      if(this.flow&&forecast&&!this.drag?.before)this.drawFlow(ctx,t,point,forecast);
      const kinds=types();
      const places=this.tab!=='decor'&&(this.tab==='facility'||this.level!==null||this.tab==='hall'||section||this.tab==='flow');
      // 总览先给选中设施、拥堵点和站口留位。小点保留点选能力，不挪动设施的真实位置。
      const reserved=shown(0)&&!link?p.exits.map(e=>point(e,0)):[];
      const fixtures=p.facilities.map((f,i)=>({f,i,active:is('facility',i),hot:this.flow&&forecast?.facilities?.[i]?.ratio>=1}))
        .filter(o=>shown(o.f.floor)&&(!link||link.path?.ids.includes(o.i))).sort((a,b)=>Number(b.active)-Number(a.active)||Number(b.hot)-Number(a.hot));
      for(const m of fixtures){
        const [x,y]=point(m.f);
        m.x=x;m.y=y;
        m.full=m.active||places&&!reserved.some(([u,v])=>Math.abs(u-x)<22&&Math.abs(v-y)<22);
        if(m.full)reserved.push([x,y]);
      }
      for(const {f,i,x,y,active,hot,full} of fixtures.reverse()){
        const [name,glyph,color]=kinds[f.kind],tint=hot?C.heavy:color;
        if(!full){
          if(muted&&!section&&!link&&this.level==null)continue;
          dot(ctx,x,y,hot?4:3,tint,'white',.9);
          hit('facility',i,x,y,6);continue;
        }
        rect(ctx,x-9,y-9,18,18,5,tint,active?'#ffc541':'white',active?2.5:1);
        label(ctx,glyph,x,y,'white',12);
        if(active&&this.tab==='facility'&&!this.drag?.before){
          const ax=clamp(x,43,w-43),ay=y<45?y+30:y-30;
          if(!reserved.some(([u,v])=>Math.abs(u-ax)<51&&Math.abs(v-ay)<21)){
            rect(ctx,ax-40,ay-10,80,20,6,dark?'#203348ef':'#ffffffef',edge,.8);
            label(ctx,name+' × '+f.count,ax,ay,ink,11);
          }
        }
        hit('facility',i,x,y,13);
      }
      p.exits.forEach((e,i)=>{
        if(!shown(0)||link&&this.level==null)return;
        const [x,y]=point(e,0),active=is('exit',i),angle=e.angle??Math.atan2(e.y,e.x);
        const bad=forecast?.exits?.[i]?.connected===false,fill=bad?C.heavy:dark?'#317d88':'#156e73';
        if(!section)stroke(ctx,[[x+Math.cos(angle)*10,y+Math.sin(angle)*10],[x+Math.cos(angle)*18,y+Math.sin(angle)*18]],fill,3);
        dot(ctx,x,y,active?12:10,fill,active?'#ffc541':'white',active?3:1.5);
        label(ctx,code(i),x,y,'white');hit('exit',i,x,y,14);
      });
      const selected=selection?.kind==='decor'?selection.i:-1,decor=link?[]:p.decor||[];
      for(let i=0;i<decor.length+(selected>=0?1:0);i++){
        if(i===selected)continue;
        const index=i===decor.length?selected:i;
        const d=decor[index];if(!d||!shown(d.floor))continue;
        const [x,y]=point(d),on=index===selected,detail=this.tab==='decor'||this.level!=null&&this.tab!=='facility';
        decorGlyph(ctx,d,x,y,on,section,pal,ink,dark?'#253e58':'#fff',detail);
        hit('decor',index,x,y,detail||on?13:6);
        if(on&&!section)hit('decor',index,x+Math.cos(d.angle||0)*32,y+Math.sin(d.angle||0)*32,10,10,0,1);
      }
      if(link)this.trace(ctx,tf,t);
      if(!section)this.controls(ctx,tf,dark);
      hubOverlay();
      const obstacles=this.hits.filter(o=>o.kind!=='hall');
      for(const {tx,ty,tw,name,col,i,x,y,angle,L} of badges.reverse()){
        const tries=section?[[-60,-3],[60,-3],[0,-3],[-88,-3],[88,-3],[0,37]]:[[0,0],[0,-22],[0,22],[-55,0],[55,0],[0,-44],[0,44],[-65,-24],[65,24]];
        if(link||section)for(const sign of [-1,1])for(const side of [-1,1])for(const k of [.64,.88,1.15]){
          tries.push([x+Math.cos(angle)*L*k*side-Math.sin(angle)*sign*36-tx,y+Math.sin(angle)*L*k*side+Math.cos(angle)*sign*(section?25:36)-ty]);
        }
        if(!link&&(tx<-32||tx>w+32||ty<-12||ty>h+12))continue;
        for(const [ox,oy] of tries){
          const cx=clamp(tx+ox,tw/2+6,w-tw/2-6),cy=clamp(ty+oy,this.flow?44:13,h-12);
          if(obstacles.some(o=>{
            const dx=cx-o.x,dy=cy-o.y;
            if(!o.angle)return Math.abs(dx)<tw/2+o.rx+2&&Math.abs(dy)<(o.kind==='platform'&&!o.badge?10:11)+o.ry;
            const c=Math.cos(o.angle),s=Math.sin(o.angle),u=Math.abs(c),v=Math.abs(s);
            return Math.abs(dx)<tw/2+o.rx*u+o.ry*v&&Math.abs(dy)<10+o.rx*v+o.ry*u&&
              Math.abs(dx*c+dy*s)<o.rx+tw/2*u+10*v&&Math.abs(dy*c-dx*s)<o.ry+tw/2*v+10*u;
          }))continue;
          rect(ctx,cx-tw/2,cy-9,tw,18,5,dark?'#163147e5':'#fffffff2',col,.8);
          ctx.font='650 11px Microsoft YaHei,system-ui,sans-serif';ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(name,cx,cy,tw-8);
          const badge={kind:'platform',i,x:cx,y:cy,rx:tw/2,ry:10,angle:0,badge:true};
          this.hits.push(badge);obstacles.push(badge);break;
        }
      }
      this.markPressure(ctx,tf,t,forecast);
      this.markIssue(ctx,tf);
      ctx.restore();
    }
    // 仅吸附同类/同层物件与站心。小比例尺限制距离，放大后按屏幕像素细调。
    alignDrag(item,drag,tf,free){
      const kind=drag.item.kind,axes=[],others=this.plan[shelf(kind)];
      const delta=clamp(6/tf.scale,.5,5);
      const pair=kind==='platform'&&this.plan.transfers.find(t=>t.kind==='shared'&&(t.a===item.lid||t.b===item.lid));
      const group=kind==='platform'?coGroup(this.plan,item):null;
      const mate=kind==='platform'?this.D.stackMate(this.plan,item):null;
      const refs=others.filter(b=>b!==item&&b!==mate&&!group?.includes(b.lid)&&(kind==='platform'||b.floor===item.floor)&&!(pair&&(pair.a===b.lid||pair.b===b.lid)));
      refs.push({x:0,y:0});
      if(!free)for(const key of ['x','y']){
        let best=delta,ref=null;
        for(const other of refs){
          const d=Math.abs(item[key]-other[key]);
          if(d<best){ref=other;best=d;}
        }
        if(ref){item[key]=ref[key];axes.push([key,ref[key]]);}
      }
      norm(item,kind==='facility'?350:300);
      drag.guides=[];
      if(kind==='facility'){
        this.D.snapFixture(this.net,this.plan,item);
        if(['screen','stairs','lift','escalator'].includes(item.kind)){
          // 站台可能有任意角度，辅助线跟随实际吸附的边或岛面，不误画成水平线。
          let near=null,dist=Infinity;
          for(const source of this.plan.platforms)for(const {q:p,ly:shape} of this.D.decks(this.net,this.plan,source))if(p.floor===item.floor){
            const c=Math.cos(p.angle),s=Math.sin(p.angle),dx=item.x-p.x,dy=item.y-p.y;
            const lat=dy*c-dx*s;
            const rails=item.kind==='screen'?shape.edges:shape.plats.map(q=>q[0]);
            const d=Math.min(...rails.map(q=>Math.abs(q-lat)));
            if(d<dist&&d<.95&&Math.abs(dx*c+dy*s)<shape.half){dist=d;near=p;}
          }
          if(near){drag.guides.push(near.angle);return;}
        }
      }
      for(const [key,n] of axes)if(item[key]===n)drag.guides.push(key==='x'?PI/2:0);
    }
    // 控柄坐标与模型共用投影，触摸命中范围独立于模型比例。
    controls(ctx,tf,dark,overlay){
      const paint=fn=>overlay?overlay.push(fn):fn();
      const {w,h,yaw,scale:s,project}=tf,three=this.view==='3d';
      const ink=dark?'#e5f3ff':'#203b55',paper=dark?'#1b2e43ef':'#ffffffef';
      const step=chooseStep(s),grid=step*s;
      paint(()=>{
      if(grid<w*.36&&h>=105){
        rect(ctx,8,h-33,grid+16,27,8,paper);
        stroke(ctx,[[16,h-15],[16,h-12],[16+grid,h-12],[16+grid,h-15]],ink,1.4);
        label(ctx,step+' m',16+grid/2,h-22,ink,10);
      }
      if(h>=110){
        const a=three?Math.atan2(Math.sin(yaw),Math.cos(yaw)*Math.sin(tf.pitch)):0;
        ctx.save();ctx.translate(w-24,h-25);
        dot(ctx,0,0,18,paper,three?(this.drag?.orbit?'#108e90':'#80a3bb'):null,1.2);
        ctx.rotate(a);
        for(const d of [-1,1]){
          ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-5,4*d);ctx.lineTo(0,-13*d);ctx.lineTo(5,4*d);
          ctx.fillStyle=d>0?'#eb545d':'#8ea6bf';ctx.fill();
        }
        ctx.restore();label(ctx,'N',w-24,h-48,ink,10);
      }
      });
      if(!this.selected||this.original||this.flow||this.place||this.transition)return;
      const {kind,i}=this.selected,p=at(this.plan,this.selected);
      if(!p||!['platform','exit','decor','facility'].includes(kind))return;
      const floor=levelOf(p,this.level)??0,z=floor*tf.spacing;
      if(this.level!==null&&floor!==this.level)return;
      const platform=kind==='platform',exit=kind==='exit';
      const color=platform?this.lineColor(p.lid):'#14887f';
      const a=p.angle??(exit?Math.atan2(p.y,p.x):0),c=Math.cos(a),sn=Math.sin(a);
      const pt=(u,v)=>project(p.x+u*c-v*sn,p.y+u*sn+v*c,z);
      const [x,y]=pt(0,0);
      const handle=(u,v,id,icon,tail)=>{
        if(u<10||u>w-10||v<10||v>h-10)return;
        paint(()=>{
          if(tail)stroke(ctx,[tail,[u,v]],color,1.8,[4,2]);
          dot(ctx,u,v,10.5,paper,color,1.7);
          label(ctx,icon,u,v-.3,color,14);
        });
        this.hits.push({kind,i,x:u,y:v,angle:0,rx:13,ry:13,handle:id});
      };
      if(platform){
        const ly=this.shape(p),r=ly.half,b=ly.out+2.3;
        if(three)paint(()=>stroke(ctx,[pt(-r,-b),pt(r,-b),pt(r,b),pt(-r,b),pt(-r,-b)],color,1.3));
        if(this.tab==='platform'){
          for(const d of [-1,1]){
            const end=pt(d*r,0);
            if(Math.hypot(end[0]-x,end[1]-y)<=28)continue;
            // 避开站端道岔。圆柄用短引线连接站台外缘，拖动仍以站心为轴。
            if(!three&&isReserve(p)){
              const v=-d*Math.max(b+15/s,23/s),off=pt(d*r,v);
              if(off[0]>12&&off[0]<w-12&&off[1]>12&&off[1]<h-12){
                handle(...off,d,'↻',pt(d*r,-d*b));continue;
              }
            }
            handle(...end,d,'↻');
          }
        }
      }else if(exit||kind==='decor'&&three){
        const [u,v]=pt(1,0),len=Math.hypot(u-x,v-y);
        const r=Math.max(39/len,exit?10:5);
        const [ax,ay]=pt(r,0);
        if(ax>=12&&ax<=w-12&&ay>=12&&ay<=h-12)handle(ax,ay,1,'↻',pt(13/len,0));
        else handle(...pt(-r,0),-1,'↻',pt(-13/len,0));
      }
      if(three&&this.tab===kind){
        // 中心控柄仍可移动被上一层顶板局部遮住的选中物件。
        handle(x,y,'move','✥');
      }
      const drag=this.drag;
      if(!drag?.before)return;
      if(drag.guides?.length)paint(()=>{
        const distance=3*Math.hypot(w,h)/s;
        for(const angle of drag.guides){
          const dx=distance*Math.cos(angle),dy=distance*Math.sin(angle);
          const ends=[project(p.x-dx,p.y-dy,z),project(p.x+dx,p.y+dy,z)];
          stroke(ctx,ends,paper,2.6,[6,4]);stroke(ctx,ends,color,1.4,[6,4]);
        }
        dot(ctx,x,y,4,color,paper,1.5);
      });
      const title=drag.item.handle&&drag.item.handle!=='move'?Math.round(mod(a,platform?PI:TAU)*180/PI)+'°':
        Math.round(Math.hypot(p.x,p.y))+' m · '+floorName(this.D,floor);
      const u=clamp(drag.tip.x,53,w-53),v=clamp(drag.tip.y<56?drag.tip.y+37:drag.tip.y-36,14,h-14);
      paint(()=>{rect(ctx,u-47,v-12,94,24,8,paper,color,1);label(ctx,title,u,v,ink,12);});
    }
    // 以与换乘计时同源的方向路径描线。竖井在俯视图投影为单点，使用环形换层符号。
    trace(ctx,tf,t){
      const link=tf.link,d=link.path;
      if(!d?.points?.length||this.level!==null)return;
      const pts=d.points.map(q=>tf.point(q)),[a,b]=link.lines;
      const tint=this.lineColor(a.lid),end=this.lineColor(b.lid);
      const dark=document.documentElement.dataset.theme==='dark',rim=dark?'#132536':'#fff';
      const ink=d.ratio>=1?C.heavy:dark?'#ffc763':'#b25409';
      ctx.save();
      let distance=0;
      const phase=CM.Settings?.reducedMotion?.()?0:t*.045*clamp((d.min||1)/(trip(d)||1),.22,1);
      const arrow=(x,y,angle)=>{
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        const v=[[-3.5,-4],[1,0],[-3.5,4]];
        stroke(ctx,v,rim,4.6);stroke(ctx,v,ink,2.4);ctx.restore();
      };
      for(let i=1;i<pts.length;i++){
        const [x,y]=pts[i-1],[u,v]=pts[i],len=Math.hypot(u-x,v-y);
        if(len<.5)continue;
        stroke(ctx,[[x,y],[u,v]],rim,7);
        stroke(ctx,[[x,y],[u,v]],ink,3.8);
        for(let f=mod(phase-distance,26);f<len;f+=26)arrow(x+(u-x)*f/len,y+(v-y)*f/len,Math.atan2(v-y,u-x));
        distance+=len;
      }
      if(distance<22){
        const [x,y]=pts[0],r=16;
        const vertical=d.points.some(q=>q.floor!==d.points[0].floor);
        if(vertical||distance<2){
          const a=phase/r;
          dot(ctx,x,y,r,ink,rim,2);
          const dz=d.points.at(-1).floor-d.points[0].floor;
          label(ctx,dz===0?(vertical?'↕':'↔'):dz<0?'↓':'↑',x,y,rim,17);
          dot(ctx,x+r*Math.cos(a),y+r*Math.sin(a),3,rim,ink,1.6);
        }else if(distance>0){
          const [u,v]=pts.at(-1);
          arrow((x+u)/2,(y+v)/2,Math.atan2(v-y,u-x));
        }
      }
      if(distance>=22){
        dot(ctx,...pts[0],4,tint,rim,1.8);dot(ctx,...pts.at(-1),4,end,rim,1.8);
      }
      if(d.ratio>=.8&&d.bottleneckId>=0){
        const q=(this.original?this.initial:this.plan).facilities[d.bottleneckId];
        if(q)this.drawHotspot(ctx,tf,q,d.ratio,t);
      }
      if(link.paired&&this.view!=='section'){
        // 用线路色标出内外轨的配对。朝向取自两条线在本站的实际切向。
        const plan=this.original?this.initial:this.plan;
        const first=plan.transfers.find(k=>k.kind==='shared'&&samePair(k,link.a,link.b));
        const q=plan.platforms.find(p=>p.lid===first.a),s=Math.sin(q.angle),c=Math.cos(q.angle);
        const ly=this.D.deck(this.net,plan,q);
        for(const [i,p] of link.lines.entries()){
          // 需要过站厅时，出发和到达的股道位于不同的岛，分别取各自方向的边。
          const path=link.data.directions.find(o=>o.shared&&(i?o.db===d.db:o.da===d.da));
          if(!path?.points?.length)continue;
          const side=Math.sign((path.points[0].y-q.y)*c-(path.points[0].x-q.x)*s)||1;
          const offset=(first.a===p.lid?ly.tk:ly.inner)*side;
          const dir=side*(first.flip&&first.b===p.lid?-1:1);
          const pt=u=>tf.point({x:q.x+u*c-s*offset,y:q.y+u*s+c*offset,floor:q.floor});
          const v=pt(-dir*ly.half*.46),w=pt(dir*ly.half*.46);
          const color=i?end:tint;
          stroke(ctx,[v,w],rim,5);stroke(ctx,[v,w],color,3);
          ctx.save();ctx.translate(...w);ctx.rotate(Math.atan2(w[1]-v[1],w[0]-v[0]));
          stroke(ctx,[[-6,-4],[0,0],[-6,4]],rim,5);stroke(ctx,[[-6,-4],[0,0],[-6,4]],color,3);ctx.restore();
        }
      }
      ctx.restore();
    }
    ghostPoint(v,tf){
      const p=this.place,a=p.move?at(this.plan,this.selected):null;
      const floor=a?.floor??p.floor??0;
      const [u,w]=this.plane(v,tf,floor*tf.spacing);
      return {x:2*Math.round(u/2),y:2*Math.round(w/2),floor};
    }
    drawGhost(ctx,tf){
      const q=this.ghostPoint(this.hover,tf),place=this.place;
      const kind=place.move?this.selected?.kind:place.decor?'decor':place.kind==='exit'?'exit':'facility';
      if(!kind)return;
      const p=copy(this.plan),items=p[shelf(kind)];
      const item=place.move?items?.[this.selected.i]:{kind:place.kind,count:1,dir:'both',angle:0};
      if(!item)return;
      Object.assign(item,q);
      if(!place.move)(p[shelf(kind)]??=[]).push(item);
      if(kind==='facility')this.D.snapFixture(this.net,p,item,!place.move);
      if(kind==='platform')this.linked(item,p);
      const bad=Math.hypot(q.x,q.y)>(kind==='facility'?350:300)?tr('超出车站范围','Out of range'):
        this.D.siteIssue(this.g.city,this.st,{exits:p.exits,decor:p.decor,platforms:[]})||this.D.placement(this.net,p)?.error;
      const [x,y]=tf.point(item,q.floor),color=bad?C.heavy:'#078776';
      const glyph=kind==='facility'?types()[item.kind][1]:kind==='exit'?code(place.move?this.selected.i:p.exits.length-1):'✥';
      ctx.save();ctx.globalAlpha=.77;
      if(kind==='platform'){
        const {half,out}=this.D.deck(this.net,p,item),c=Math.cos(item.angle),s=Math.sin(item.angle);
        const pt=(u,v)=>tf.point({x:item.x+c*u-s*v,y:item.y+s*u+c*v,floor:item.floor});
        const outline=[pt(-half,out),pt(half,out),pt(half,-out),pt(-half,-out),pt(-half,out)];
        stroke(ctx,outline,color,2,[6,3]);ctx.fillStyle=color;ctx.globalAlpha=.18;ctx.fill();ctx.globalAlpha=.77;
      }
      dot(ctx,x,y,14,color,'white',2);label(ctx,glyph,x,y,'white',14);
      ctx.globalAlpha=1;
      const u=clamp(x,44,tf.w-44),v=clamp(y<65?y+47:y-47,18,tf.h-18);
      stroke(ctx,[[u,v],[x,y]],color,1.4,[3,3]);
      const name=bad||floorName(this.D,q.floor)+' · '+Math.round(Math.hypot(item.x,item.y))+' m';
      ctx.font='600 11px system-ui';const rw=Math.min(tf.w-10,ctx.measureText(name).width+18);
      const cx=clamp(u,rw/2+4,tf.w-rw/2-4);
      rect(ctx,cx-rw/2,v-12,rw,24,9,color);ctx.fillStyle='white';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(name,cx,v,rw-9);ctx.restore();
    }
    markIssue(ctx,tf){
      if(this.original)return;
      if(this.place&&this.hover){this.drawGhost(ctx,tf);return;}
      const drag=this.drag?.before;
      const target=drag?this.D.placement(this.net,this.plan):this.preview?.placement;
      const item=target&&at(this.plan,target);
      if(!item||this.level!==null&&(item.floor??0)!==this.level)return;
      const [x,y]=tf.point(item,item.floor??0);
      ctx.save();
      dot(ctx,x,y,18,'#fc34432b','#fff',4);
      dot(ctx,x,y,18,'transparent',C.heavy,2.6);
      ctx.restore();
    }
    drawHotspot(ctx,tf,fixture,load,t){
      const [x,y]=tf.point(fixture);
      const k=CM.Settings?.reducedMotion?.()?0:Math.sin(t*.005);
      const col=load>=1?C.heavy:C.xfer;
      dot(ctx,x,y,13+1.8*k,'transparent','#fff',4);
      dot(ctx,x,y,13+1.8*k,'transparent',col,2.5);
    }
    markPressure(ctx,tf,t,report){
      if(!this.flow||!report||this.drag)return;
      const q=report.facilities[report.bottleneckId];
      if(!q||q.ratio<.8||this.level!=null&&this.level!==q.floor)return;
      this.drawHotspot(ctx,tf,q,q.ratio,t);
      const [x,y]=tf.point(q);
      this.hits.push({kind:'facility',i:report.bottleneckId,x,y,rx:14,ry:14,angle:0,badge:true});
    }
    drawFlow(ctx,t,point,report){
      const motion=CM.Settings?.reducedMotion?.()?0:t;
      const budget=CM.frameBudget,cap=budget?.small?36:budget?.touch?48:64;
      const paths=report.animation||report.paths||[],counts=CM.StationFlow.animationCounts(report,cap);
      const radius=this.w<550||this.h<300?2.25:2.9;
      const cache=this.flowDistances??=new WeakMap();
      for(let j=0;j<paths.length;j++){
        const path=paths[j],nodes=path.points;
        if(!(path.flow>0)||nodes.length<2)continue;
        // 按图纸上的实际距离推进，缩放、旋转、展开楼层时仅改变投影，保留每位乘客的位置。
        let lens=cache.get(path);
        if(!lens){
          lens=[0];
          for(let i=1;i<nodes.length;i++){
            const a=nodes[i-1],b=nodes[i];
            lens.push(lens[i-1]+Math.hypot(a.x-b.x,a.y-b.y,(a.floor-b.floor)*GAP));
          }
          cache.set(path,lens);
        }
        const total=lens[lens.length-1];if(!total)continue;
        const pts=nodes.map(v=>point(v,v.floor)),color=path.ratio>=1?C.heavy:C[path.kind];
        const shown=i=>this.level===null||nodes[i-1].floor===this.level&&nodes[i].floor===this.level;
        ctx.globalAlpha=clamp(path.flow/2600,.085,.53);
        if(this.level===null)stroke(ctx,pts,color,2.6);
        else for(let i=1;i<pts.length;i++)if(shown(i))stroke(ctx,[pts[i-1],pts[i]],color,2.6);
        ctx.globalAlpha=1;
        const n=counts[j];if(!n)continue;
        // 等候者放慢脚步聚到瓶颈前，不另外增加人数。
        const end=lens[path.queueIndex]??0,start=Math.max(lens[path.queueIndex-1]||0,end-Math.min(18,3*n));
        const pause=path.queue>0&&end>start?total*clamp(path.queue*.2,0,1.2):0;
        const phase=mod((j+1)*.618+motion*.00021/(1+pause/total),1);
        for(let i=0;i<n;i++){
          const elapsed=mod(i/n+phase,1)*(total+pause);
          const d=elapsed<=start?elapsed:elapsed>=end+pause?elapsed-pause:start+(elapsed-start)*(end-start)/(end+pause-start);
          let k=1;while(k<pts.length-1&&lens[k]<=d)k++;
          if(!shown(k))continue;
          const v=(d-lens[k-1])/(lens[k]-lens[k-1]||1),a=pts[k-1],b=pts[k];
          const tint=pause&&d>=start&&d<end?C.heavy:color;
          dot(ctx,a[0]+(b[0]-a[0])*v,a[1]+(b[1]-a[1])*v,radius,tint,'#fff',.7);
        }
      }
    }
    install(){
      const on=(el,k,fn,opts)=>{el?.addEventListener(k,fn,opts);this.cleanup.push(()=>el?.removeEventListener(k,fn,opts));};
      const cv=this.canvas;
      on(this.body,'scroll',()=>this.scrollCue(),{passive:true});
      on(this.levels,'scroll',()=>this.floorCue(),{passive:true});
      let swipe=null;
      const finishGrip=()=>{
        swipe=null;this.grip.style.removeProperty('--offset');
      };
      on(this.grip,'pointerdown',e=>{
        if(e.button!==0||!e.isPrimary||this.drag||this.modal)return;
        this.grip.swiped=false;
        swipe={id:e.pointerId,y:e.clientY};
        try{this.grip.setPointerCapture(e.pointerId);}catch{}
      });
      on(this.grip,'pointermove',e=>{
        if(swipe?.id!==e.pointerId)return;
        this.grip.style.setProperty('--offset',clamp((e.clientY-swipe.y)*.2,-6,6)+'px');
      });
      on(this.grip,'pointerup',e=>{
        if(swipe?.id!==e.pointerId)return;
        const dy=e.clientY-swipe.y;finishGrip();
        if(Math.abs(dy)<15)return;
        this.grip.swiped=true;
        this.setSheet(this.sheet-Math.sign(dy));
      });
      for(const k of ['pointercancel','lostpointercapture'])on(this.grip,k,finishGrip);
      on(window,'blur',finishGrip);
      on(this.grip,'click',e=>{
        if(this.grip.swiped&&e.detail>0){e.stopImmediatePropagation();this.grip.swiped=false;}
      },true);
      // 宿主可能在转屏后一两帧才更新安全区。合并同帧变更，稳定后停止测量。
      let frame=0,extra=0;
      const update=()=>{
        frame=0;if(this.dead)return;
        this.measure();this.resize();this.draw();
        if(extra-->0)frame=requestAnimationFrame(update);
      };
      const resize=()=>{extra=2;if(!frame)frame=requestAnimationFrame(update);};
      this.cleanup.push(()=>cancelAnimationFrame(frame));
      on(window,'resize',resize);on(window.visualViewport,'resize',resize);on(window.visualViewport,'scroll',resize);
      const safe=new MutationObserver(resize);
      safe.observe(document.documentElement,{attributes:true,attributeFilter:['style','class','data-theme']});
      this.cleanup.push(()=>safe.disconnect());
      if(typeof ResizeObserver!=='undefined'){
        const ro=new ResizeObserver(entries=>{
          if(entries.some(e=>e.target===this.ui.viewportProbe))resize();
          else this.resize();
          if(entries.some(e=>e.target===this.levels))this.floorCue(true);
          this.scrollCue(true);
        });
        ro.observe(this.stage);ro.observe(this.body);ro.observe(this.levels);
        if(this.ui.viewportProbe)ro.observe(this.ui.viewportProbe,{box:'border-box'});
        this.cleanup.push(()=>ro.disconnect());
      }
      const guard=new MutationObserver(()=>{
        if(!this.root.isConnected||this.ui.screen.classList.contains('hidden'))this.close(false,true);
      });
      guard.observe(this.ui.screen,{attributes:true,attributeFilter:['class'],childList:true});this.cleanup.push(()=>guard.disconnect());
      on(cv,'stationlost',()=>this.draw());
      on(cv,'wheel',e=>{
        e.preventDefault();if(this.drag||this.modal)return;
        const unit=e.deltaMode===1?16:e.deltaMode===2?this.h:1,p=this.pos(e);
        this.zoomAt(Math.exp(-clamp(e.deltaY*unit,-220,220)*.002),p.x,p.y);
      },{passive:false});
      on(cv,'pointerdown',e=>this.down(e));on(cv,'pointermove',e=>this.move(e));on(cv,'pointerup',e=>this.up(e));
      for(const k of ['pointercancel','lostpointercapture'])on(cv,k,e=>{if(this.touches.has(e.pointerId))this.interrupt();});
      // 部分宿主转屏时不发送 pointercancel，不让旧指针继续修改新图纸。
      on(window,'resize',()=>{if(this.drag)this.interrupt();});
      on(cv,'pointerleave',e=>{
        if(this.touches.has(e.pointerId)&&!cv.hasPointerCapture?.(e.pointerId))this.interrupt();
        if(!this.touches.size){this.hover=null;this.draw();}
      });
      on(cv,'contextmenu',e=>e.preventDefault());
      on(window,'blur',()=>this.interrupt());on(document,'visibilitychange',()=>{if(document.hidden)this.interrupt();else this.draw();});
      on(this.root,'keydown',e=>{
        e.stopPropagation();if(e.isComposing||e.keyCode===229)return;
        if(e.key==='Escape'){
          e.preventDefault();if(e.repeat)return;
          if(!this.original&&!this.modal&&!this.place&&!this.drag&&this.selected){this.selected=null;this.refresh();}
          else this.back();
          return;
        }
        if(!this.modal&&(e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();if(!this.applyBtn.disabled&&!e.repeat)this.apply();return;}
        if(e.key==='Tab'){
          const nav=[...(this.modal||this.root).querySelectorAll('button:not(:disabled),input,select,.sts-baseline')].filter(b=>b.offsetWidth&&b.offsetHeight&&!b.closest('[inert]'));
          const i=nav.indexOf(document.activeElement);
          if(i<0||(!e.shiftKey&&i===nav.length-1)||e.shiftKey&&i===0){e.preventDefault();nav[e.shiftKey?nav.length-1:0]?.focus();}
          return;
        }
        if(this.modal||e.target.matches('input,select,textarea'))return;
        if(e.ctrlKey||e.metaKey){
          const key=e.key.toLowerCase();
          if(key==='z'||key==='y'){e.preventDefault();this.step(e.shiftKey||key==='y');}
        }
      });
      on(this.root,'keyup',e=>e.stopPropagation());
      on(this.root,'click',e=>{
        const key=e.target.closest?.('button[data-st]')?.dataset.st;
        if(!key||this.dead)return;
        requestAnimationFrame(()=>{
          if(this.dead)return;
          const el=this.root.querySelector('button[data-st="'+key+'"]');
          if(el?.getAttribute('aria-pressed')==='true'&&!el.closest('.sts-tabs,.sts-views'))
            this.animate(el,[{transform:'scale(.95)'},{transform:'scale(1.02)'},{transform:'scale(1)'}],175);
        });
      },true);
      // 部分 WebView 在画布手势后丢失首个原生 click。只接管按钮上的单指轻触。
      let press=null;
      const cancelled=()=>{press=null;};
      const still=t=>press&&t&&t.identifier===press.id&&Math.hypot(t.clientX-press.x,t.clientY-press.y)<10;
      on(this.root,'touchstart',e=>{
        const b=e.target.closest?.('button[data-st]'),t=e.touches[0];
        press=e.touches.length===1&&b&&!b.disabled&&!b.closest('[inert]')?{b,id:t.identifier,x:t.clientX,y:t.clientY}:null;
      },{passive:true});
      on(this.root,'touchmove',e=>{if(e.touches.length!==1||!still(e.touches[0]))cancelled();},{passive:true});
      on(this.root,'touchcancel',cancelled,{passive:true});on(window,'blur',cancelled);
      on(this.root,'touchend',e=>{
        const t=e.changedTouches[0],b=press?.b;
        const ok=still(t)&&!e.touches.length&&b.isConnected&&!b.disabled&&b.contains(document.elementFromPoint(t.clientX,t.clientY));
        cancelled();
        if(!e.cancelable||!e.target.closest?.('button[data-st]'))return;
        e.preventDefault();
        if(ok)b.click();
      },{passive:false});
      on(this.root,'pointermove',e=>e.stopPropagation());
      on(this.root,'pointerup',e=>e.stopPropagation());
      on(this.root,'pointerdown',()=>{if(!this.root.contains(document.activeElement))this.root.focus({preventScroll:true});});
    }
    pos(e){const box=this.canvas.getBoundingClientRect();return {x:(e.clientX-box.left)*this.w/box.width,y:(e.clientY-box.top)*this.h/box.height};}
    pick(p,touch=false){
      const hits=[];
      for(const k of this.hits||[]){
        const dx=p.x-k.x,dy=p.y-k.y;
        const x=dx*Math.cos(k.angle)+dy*Math.sin(k.angle),y=-dx*Math.sin(k.angle)+dy*Math.cos(k.angle);
        const pad=touch&&!k.badge?(k.handle?8:5):0;
        if(Math.abs(x)<=k.rx+pad&&Math.abs(y)<=k.ry+pad)hits.push(k);
      }
      // 设施图标在站台上方，点图标切换工具，拖动其余区域仍可调整已选站台。
      const dist=k=>Math.hypot(p.x-k.x,p.y-k.y);
      hits.reverse();
      const priority=hits.find(h=>h.handle)||hits.find(h=>h.badge);
      if(priority)return priority;
      if(this.view==='3d')return CM.StationPreview?.pick?.(this.ctx,p.x,p.y,touch)||null;
      const options=hits.filter(h=>h.kind===this.tab);
      const icon=hits.filter(h=>['facility','exit','decor'].includes(h.kind)&&dist(h)<=h.rx+(touch?4:0))
        .sort((a,b)=>dist(a)-dist(b))[0];
      if(icon)return icon;
      if(this.tab==='platform')return options.find(h=>this.selected?.i===h.i)||options[0]||hits[0]||null;
      return options.sort((a,b)=>dist(a)-dist(b))[0]||hits[0]||null;
    }
    pinch(){
      const [p,q]=this.touches.values();
      return {x:(p.x+q.x)/2,y:(p.y+q.y)/2,d:Math.max(8,Math.hypot(p.x-q.x,p.y-q.y)),a:Math.atan2(q.y-p.y,q.x-p.x)};
    }
    down(e){
      if(this.modal||e.button>2||!this.w||!this.h)return;
      if(e.isPrimary&&this.touches.size)this.interrupt();
      if(!this.touches.size&&this.shown?.view===this.view){
        const {zoom,tx,ty,yaw,pitch}=this.shown;
        Object.assign(this,{zoom,tx,ty,yaw,pitch});
      }
      e.preventDefault();const p=this.pos(e);this.touches.set(e.pointerId,p);
      try{this.canvas.setPointerCapture(e.pointerId);}catch{}
      if(this.touches.size>1){
        this.restoreDrag();this.hover=null;this.lastTap=null;this.draw();
        this.drag={pinch:this.pinch()};return;
      }
      // 与主地图一致，左键 / 单指拖空白处平移，右键或 Alt+左键旋转。指南针给触控设备保留俯仰操作。
      const compass=this.view==='3d'&&this.h>=110&&Math.hypot(p.x-this.w+24,p.y-this.h+25)<21;
      const orbit=this.view==='3d'&&(e.button===2||e.button===0&&(e.altKey||compass));
      const pan=orbit||e.shiftKey||e.button!==0,item=this.original||this.place||pan||this.hub?null:this.pick(p,e.pointerType==='touch');
      const current=item&&this.selected?.kind===item.kind&&this.selected.i===item.i;
      const active=current&&!this.transition&&!item.badge&&item.kind===this.tab&&
        (this.view==='section'?['platform','decor'].includes(item.kind):['platform','exit','facility','decor'].includes(item.kind));
      this.drag={start:p,tx:this.tx,ty:this.ty,yaw:this.yaw,pitch:this.pitch,pan,item,active,orbit,compass:compass&&e.button===0};
      if(this.place&&!pan){this.hover=p;this.draw();}
    }
    move(e){
      const old=this.touches.get(e.pointerId),drag=this.drag;
      if(!old||!drag){
        if(this.place&&!drag&&e.pointerType==='mouse'){this.hover=this.pos(e);this.draw();}
        return;
      }
      const v=this.pos(e);this.touches.set(e.pointerId,v);
      if(drag.pinch){
        const q=this.pinch(),b=drag.pinch;drag.pinch=q;
        const turn=mod(q.a-b.a+PI,TAU)-PI;
        this.tx+=q.x-b.x;this.ty+=q.y-b.y;
        this.zoomAt(q.d/b.d,q.x,q.y,Math.abs(turn)<.65&&Math.min(b.d,q.d)>18?turn:0);return;
      }
      const dx=v.x-drag.start.x,dy=v.y-drag.start.y;
      if(this.place&&!drag.pan){
        // 点按原位落点，手指拖放时逐渐将准星抬到指尖上方。
        const lift=e.pointerType==='touch'?clamp(Math.hypot(dx,dy)-7,0,32):0;
        this.hover={x:v.x,y:v.y-Math.min(lift,Math.max(0,v.y-16))};this.draw();return;
      }
      if(!drag.moved&&Math.hypot(dx,dy)<(e.pointerType==='touch'?7:3))return;
      drag.moved=true;this.lastTap=null;
      if(drag.orbit){
        // 剖视时避免近侧地面遮住正在编辑的整座地下站。
        const low=this.showMap&&this.level!==0&&this.extents().points.some(q=>q[2]<0)?.65:.36;
        this.yaw=drag.yaw-dx*.0065;this.pitch=clamp(drag.pitch+dy*.28*PI/180,low,1.48);
      }else if(drag.active){
        const tf=this.transform(),a=drag.item,item=at(this.plan,a);
        if(!item)return;
        if(!drag.before){
          drag.before=this.state();this.selected=pick(a.kind,a.i);
          if(a.kind==='platform')this.platform=a.i;
        }
        drag.tip=v;
        const origin=at(drag.before.plan,a),z=(levelOf(origin,this.level)||0)*tf.spacing;
        const [u,w]=this.plane(v,tf,z),[u0,w0]=this.plane(drag.start,tf,z);
        if(this.view==='section'){
          const desired=origin.floor-dy/tf.gap;
          drag.floor=(a.kind==='decor'?decorFloors(this.plan):this.platformLevels(item)).reduce((best,f)=>Math.abs(f-desired)<Math.abs(best-desired)?f:best,origin.floor);
          this.notify(tr('松开移至 ','Release to move to ')+floorName(this.D,drag.floor));
        }else if(a.handle&&a.handle!=='move'){
          let target=Math.atan2(w-item.y,u-item.x);
          if(this.view==='plan'&&a.kind==='platform'&&isReserve(item))
            target+=origin.angle-Math.atan2(w0-origin.y,u0-origin.x);
          let angle=e.altKey?target:Math.round(target/(PI/36))*PI/36;
          if(!e.altKey&&a.kind==='platform'){
            let best=PI/70;
            for(const b of this.plan.platforms){
              if(b===item)continue;
              const delta=mod(target-b.angle+PI/4,PI/2)-PI/4;
              if(Math.abs(delta)<best){best=Math.abs(delta);angle=target-delta;}
            }
          }
          drag.guides=[angle];
          if(a.kind==='decor'||a.kind==='exit')item.angle=mod(angle+(a.handle===-1?PI:0),TAU);
          else {rotate(item,angle);this.linked(item,this.plan);}
        }else{
          const snap=e.altKey?.1:tf.scale>=3?.5:1;
          item.x=Math.round((origin.x+u-u0)/snap)*snap;item.y=Math.round((origin.y+w-w0)/snap)*snap;
          this.alignDrag(item,drag,tf,e.altKey);this.linked(item,this.plan);
        }
      }else{this.tx=drag.tx+dx;this.ty=drag.ty+dy;}
      this.draw();
    }
    up(e){
      const last=this.touches.get(e.pointerId);
      if(!last)return;
      const v=this.pos(e),drag=this.drag;
      // WebView 合并移动事件时，以抬手为准。跨过拖动阈值后不再触发放置或选择。
      if(last.x!==v.x||last.y!==v.y)this.move(e);
      this.touches.delete(e.pointerId);
      if(!drag)return;
      if(drag.pinch){
        if(this.touches.size>1)drag.pinch=this.pinch();
        else if(this.touches.size===1){
          // 抬起一指后剩余手指只平移，绝不将缩放的末端当成落点。
          this.drag={start:this.touches.values().next().value,tx:this.tx,ty:this.ty,pan:true,moved:true};
        }else this.drag=null;
        return;
      }
      this.drag=null;
      if(!drag.moved){
        const target=this.hover||v;
        this.hover=null;this.draw();
        if(drag.compass){this.yaw=0;this.pitch=HOME;this.draw();return;}
        if(drag.pan||v.x<0||v.x>this.w||v.y<0||v.y>this.h)return;
        const port=this.hub&&this.hubHits?.find(a=>Math.hypot(a.x-v.x,a.y-v.y)<15);
        if(port){this.setHub({port:port.port});return;}
        if(this.place){this.lastTap=null;this.put(target);}
        else{
          const prev=this.lastTap,now=performance.now();
          if(prev&&now-prev.time<340&&Math.hypot(prev.x-v.x,prev.y-v.y)<19&&this.view===prev.view){
            this.lastTap=null;
            if(this.zoom>=12)this.fit();
            else{
              this.zoomAt(2.25,v.x,v.y);
              this.tx+=this.w/2-v.x;this.ty+=this.h/2-v.y;
            }
            this.draw();return;
          }
          this.lastTap={...v,time:now,view:this.view};
          if(drag.item?.kind==='facility'&&this.flow)this.zoomTo('facility',drag.item.i);
          else if(drag.item)this.select(pick(drag.item.kind,drag.item.i));
          else if(!this.original&&this.selected){this.selected=null;this.refresh();}
        }
      }else if(drag.before){
        if(drag.floor!=null){
          if(drag.item.kind==='decor'){at(this.plan,drag.item).floor=drag.floor;this.decorLevel=drag.floor;if(this.level!=null)this.level=drag.floor;}
          else this.moveFloor(this.plan,at(this.plan,drag.item),drag.floor);
        }
        this.manualMove=drag.floor==null;
        this.commit(drag.before);this.manualMove=false;
        if(drag.floor!=null)this.notify(floorName(this.D,drag.floor));
        if(e.pointerType==='touch'&&this.sheet===2)this.setSheet(1);
      }
    }
    put(q){
      const tf=this.transform(this.shown||this),place=this.place,p=this.plan;
      const a=place.move?at(p,this.selected):null,kind=place.kind,exit=place.move?this.selected?.kind==='exit':kind==='exit';
      const {x,y}=this.ghostPoint(q,tf);
      if(place.move&&!a){this.place=null;this.refresh();return;}
      if(Math.hypot(x,y)>(exit||a?.lid!=null||place.decor||this.selected?.kind==='decor'&&place.move?300:350)){this.notify(tr('超出车站范围，请靠近站心','Too far from station center'),true);return;}
      this.place=null;
      this.edit(()=>{
        if(a){Object.assign(a,{x,y});this.linked(a,p);return;}
        if(place.decor){
          (p.decor||=[]).push({kind,x,y,floor:place.floor,angle:0});
          this.selected=pick('decor',p.decor.length-1);this.tab='decor';this.level=this.decorLevel=place.floor;
        }else if(exit){
          p.exits.push({x,y,angle:mod(Math.atan2(y,x),TAU)});
          this.selected=pick('exit',p.exits.length-1);this.tab='exit';
        }else if(kind){
          const floor=place.floor??(stationPart(kind)?p.platforms[this.platform].floor:p.hall);
          p.facilities.push({kind,x,y,floor,dir:'both',count:1});
          this.selected=pick('facility',p.facilities.length-1);this.tab='facility';this.body.scrollTop=0;
        }
      });
      if(this.tab==='decor')this.focusDecor();
      else if(this.tab==='facility')this.focusItem?.();
      if(this.h>=176&&!this.preview.error)this.notify(tr('已放置，可以继续拖动','Placed. Drag to adjust.'));
    }
    restoreDrag(){
      if(!this.drag?.before)return;
      Object.assign(this,this.drag.before);this.drag.before=null;
      this.tip.className='sts-tip';
      // 临时图纸已替换。刷新控件以解除对旧站台、设施的引用，避免随后点按失效。
      this.refresh();
    }
    interrupt(){
      this.restoreDrag();this.drag=null;this.hover=null;
      const ids=[...this.touches.keys()];this.touches.clear();
      for(const id of ids)try{if(this.canvas.hasPointerCapture?.(id))this.canvas.releasePointerCapture(id);}catch{}
      this.draw();
    }
  }
  function chooseStep(s){for(const v of [2,5,10,20,50,100,200])if(v*s>=22)return v;return 250;}
  let current=null;
  CM.StationStudio={
    active:()=>!!current,
    open(ui,sid,tab='platform',point=null){
      const g=ui.g(),st=(g?.draft?.net||g?.net)?.stations?.[sid];
      if(!st||st.v||st.portal||current)return;
      if(g.jumping||g.pending||g.draft?.liveSnap){ui.toast(tr('请等待结算或拖动结束','Finish the current action first'),'info');return;}
      try{
        current=new Studio(ui,sid,tab);
        // 拥挤诊断使用已发布的工作日时段。草案若已更改布局，避免定位到重排后的其他设施。
        const locate=point && point.kind===tab && (tab==='facility'||tab==='exit') && !CM.StationDesign.changed(st,g.net.stations[sid]);
        if(locate){
          current.period=['am','day','pm','night'][point.p]||'am';
          current.inspectNight=current.period==='night';
        }
        current.open();
        if(locate)current.zoomTo(tab,point.index);
      }
      catch(e){current?.close();console.error(e);ui.toast(tr('车站设计器无法打开','Unable to open designer'),'bad');}
    }
  };
})(window.CM);
