'use strict';
// 车站设计器只操作独立方案。造价、校核和新旧存档的拼接均由 StationDesign 负责。
(function(CM) {
  const U=CM.U,M=CM.Metro,h=U.h,ic=CM.icon;
  const tiers=[-4,-3,-2,0,1,2,3], halls=[-3,-2,-1,0,1,2];
  const tr=(cn,en)=>CM.I18n?.get()==='en'?en:cn, num=n=>Math.round(n||0).toLocaleString(), mins=x=>(+x||0).toFixed(1)+' min';
  const copy=v=>JSON.parse(JSON.stringify(v)), same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(n,lo)), sign=n=>n>0?'+'+n:String(n);
  const PI=Math.PI, TAU=2*PI, GAP=CM.StationCut.gap, HOME=.82, mod=(n,b)=>(n%b+b)%b;
  const cls=(name,...children)=>h('div',{class:'sts-'+name},...children);
  const text=(str,tag='span')=>h(tag,null,str);
  const btn=(id,title,act,icon='',css='',tiny=false)=>h('button',{type:'button',class:'sts-button '+css,
    'data-st':id,title,'aria-label':title,onclick:act},icon&&ic(icon,17),tiny?null:text(title));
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
  const names=()=>({
    platform:[tr('站台','Layout'),'train'],hall:[tr('站厅','Hall'),'building'],transfer:[tr('换乘','Link'),'merge'],
    exit:[tr('站口','Exit'),'pin'],facility:[tr('设施','Items'),'gear'],blueprint:[tr('蓝图','Plans'),'book']
  });
  const finishes=()=>({
    theme:{classic:tr('经典','Classic'),porcelain:tr('瓷白','Ivory'),timber:tr('暖木','Timber'),industrial:tr('工业','Steel'),garden:tr('花园','Garden')},
    accent:{line:tr('线路色','Line'),jade:tr('青绿','Jade'),blue:tr('海蓝','Blue'),amber:tr('琥珀','Amber'),rose:tr('玫红','Rose')},
    light:{auto:tr('自动','Auto'),warm:tr('暖白','Warm'),cool:tr('冷白','Cool')}
  });
  const ornaments={bench:'station',plant:'tree',clock:'clock',sign:'lineTag',art:'sparkle',lamp:'sun'};
  const decorFloors=p=>[...new Set([p.hall,...p.platforms.map(a=>a.floor),0])];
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
  // 同一套符号表示站台面和两条轨道，避免玩家靠试建辨别岛式、侧式。
  function formIcon(key){
    const deck=y=>'<rect x="9" y="'+y+'" width="46" height="5" rx="2.5" fill="currentColor"/>';
    const track=y=>'<path d="M2 '+y+'H62" stroke="currentColor" stroke-width="1.6" opacity=".66"/>';
    const art=key==='island'?deck(11)+track(5)+track(22):key==='side'?deck(1)+track(10)+track(17)+deck(21):deck(0)+track(8)+deck(11)+track(19)+deck(22);
    return h('span',{class:'sts-form-icon','aria-hidden':'true',html:'<svg viewBox="0 0 64 27">'+art+'</svg>'});
  }
  const modes=()=>({plan:[tr('平面','Plan'),'view2d'],section:[tr('剖面','Side'),'layers'],'3d':['3D','view3d']});
  const periods=()=>({am:tr('早高峰','AM'),pm:tr('晚高峰','PM'),day:tr('平峰','Day'),weekend:tr('周末','Weekend')});
  const C={in:'#2786dd',out:'#17a972',xfer:'#f09232',heavy:'#ef4b4f'};
  function norm(p,r=300){
    const d=Math.hypot(p.x,p.y);
    if(d>r){p.x=Math.trunc(p.x*r/d);p.y=Math.trunc(p.y*r/d);}
    return p;
  }
  function countCars(net,p){return (M.sysOf?.(net.lines[p.lid])?.carsBySize||CM.CFG.metro.carsBySize)[p.pl];}
  function availability(p){return [...new Set([0,p.hall,...p.platforms.map(x=>x.floor),...p.facilities.map(x=>x.floor)])].sort((a,b)=>b-a);}
  const pick=(kind,i)=>({kind,i});
  const at=(p,s)=>s&&p[shelf(s.kind)]?.[s.i];
  const samePair=(p,a,b)=>(p.a===a&&p.b===b)||(p.a===b&&p.b===a);
  const stationPart=k=>!['shop','hall','gate'].includes(k);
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
      this.plan=D.plan(this.net,sid,g.city);this.initial=copy(this.plan);
      this.speed=g.speed;this.focus=document.activeElement;
      this.tab='platform';this.selected=pick('platform',0);
      this.startTab=tab;this.lastTab='platform';this.expanded=new Set();this.pageScroll=new Map();
      this.view='plan';this.flow=false;this.period='am';this.level=null;this.zoom=1;this.tx=0;this.ty=0;this.yaw=-.45;this.pitch=.65;
      this.undo=[];this.redo=[];this.touches=new Map();this.cleanup=[];this.library=readLibrary();
      this.inputs={};this.oldReports={};this.raf=0;this.pair=0;this.platform=0;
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
      if(this.startTab&&this.startTab!=='platform'&&Object.prototype.hasOwnProperty.call(names(),this.startTab))this.switchTab(this.startTab);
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
      ui.refreshObjectPage?.();
      if(this.focus?.isConnected)this.focus.focus({preventScroll:true});
      if(submitted)ui.toast(tr('设计已加入建设草案','Station added to draft'),'good');
    }
    back(){
      if(this.modal){this.dismiss();return;}
      if(this.drag){this.interrupt();return;}
      if(this.place){this.place=null;this.tip.className='sts-tip';this.refresh();return;}
      if(this.root.classList.contains('sts-collapsed')){this.collapse.click();return;}
      if(this.preview?.unchanged||same(this.initial,this.plan)){this.close();return;}
      this.ask(tr('离开设计器？','Leave designer?'),tr('这次改动尚未加入草案，已保存的蓝图会保留。','Unsaved edits will be lost. Your saved blueprints will remain.'),tr('放弃改动','Discard'),()=>this.close(),true);
    }
    apply(){
      if(this.drag||this.modal||this.applyBtn.disabled)return;
      if(this.preview.error){this.notify(this.preview.error,true);return;}
      if(this.ui.g()!==this.g||this.g.pending||this.g.jumping||this.g.draft?.liveSnap)return this.notify(tr('请等待当前操作完成','Wait for the current action to finish'),true);
      try{
        const out=this.D.apply(this.g,this.sid,copy(this.plan));
        if(out?.error)return this.notify(out.error,true);
      }catch(e){return this.notify(e.message,true);}
      this.close(true);
    }
    build(){
      const undo=this.undoBtn=btn('undo',tr('撤销','Undo'),()=>this.step(false),'undo','icon',true);
      const redo=this.redoBtn=btn('redo',tr('重做','Redo'),()=>this.step(true),'redo','icon',true);
      const back=btn('back',tr('返回','Back'),()=>this.back(),'back','icon',true);
      this.title=h('strong',{title:this.st.name,'data-no-i18n':true},this.st.name);
      this.money=cls('estimate');this.applyBtn=btn('apply',tr('加入草案','Apply'),()=>this.apply(),'check','primary');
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
      this.legend=cls('legend');this.levels=cls('levels');this.tip=cls('tip');this.tip.setAttribute('role','status');
      this.stage=cls('stage',this.canvas,this.legend,this.tip);
      this.deck=cls('deck',cls('viewbar',this.views,this.viewFlow,this.collapse),this.stage,cls('foot',this.levels,this.zoomCtl));
      this.tabs=cls('tabs');this.status=cls('status');this.status.setAttribute('aria-live','polite');
      this.sheet=1;
      this.grip=btn('sheet','',()=>this.setSheet(this.sheet===1?0:1),'','sts-grip',true);
      this.grip.append(h('i',{'aria-hidden':'true'}),this.selection=text('','b'),this.detail=text('','small'),ic('chev',16));
      this.body=cls('body');this.body.id='station-properties';
      this.grip.setAttribute('aria-controls',this.body.id);
      this.panel=cls('panel',this.grip,this.tabs,this.status,this.body);
      this.root.append(head,cls('work',this.deck,this.panel));
      for(const [id,[title,icon]] of Object.entries(modes()))this.views.append(btn('view-'+id,title,()=>{
        if(this.view===id)return;
        this.interrupt();this.shown=null;this.view=id;this.place=null;this.level=id==='3d'&&this.tab==='exit'?0:this.level;this.tip.className='sts-tip';this.fit();this.refresh();this.animate(this.canvas,[{opacity:.55},{opacity:1}],155);
      },icon));
      for(const [id,[title,icon]] of Object.entries(names())){
        if(id==='transfer'&&this.plan.platforms.filter(q=>q.lid).length<2)continue;
        this.tabs.append(btn('tab-'+id,title,()=>this.switchTab(id),icon));
      }
      this.tabs.style.setProperty('--count',this.tabs.childElementCount);
      this.views.setAttribute('aria-label',tr('预览视角','Preview'));
      this.tabs.setAttribute('aria-label',tr('车站设计','Station design'));
      this.tabs.setAttribute('role','group');
      this.views.setAttribute('role','group');
    }
    // 竖屏保留当前对象摘要。向上拖动可展开大面板，向下拖动只保留工具页签。
    setSheet(size){
      if(this.modal||this.drag||!this.root.classList.contains('stacked'))return;
      this.sheet=clamp(size,0,2);
      this.updateCollapse();
      if(this.sheet)this.focusProperties();
      this.scrollCue();
      this.animate(this.panel,[{transform:'translateY(9px)',opacity:.78},{transform:'none',opacity:1}]);
    }
    focusProperties(){
      if(this.selected?.kind==='decor')this.focusDecor();
      else if(this.selected?.kind==='facility')this.focusItem();
    }
    selectionLabel(){
      const s=this.selected,a=at(this.plan,s),level=f=>floorName(this.D,f);
      if(this.flow)return [tr('客流预览','Flow preview'),periods()[this.period]];
      if(this.place)return [tr('点图放置','Tap to place'),level(this.place.floor)];
      if(a){
        const angle=mod(Math.round((a.angle||0)*180/PI),s.kind==='platform'?180:360)+'°';
        if(s.kind==='platform')return [this.lineName(a.lid),level(a.floor)+' · '+a.width+' m · '+angle];
        if(s.kind==='exit')return [code(s.i)+tr(' 号口',' exit'),Math.round(Math.hypot(a.x,a.y))+' m · '+angle];
        if(s.kind==='facility')return [types()[a.kind][0]+' × '+a.count,level(a.floor)];
        if(s.kind==='decor')return [this.D.decorName(a.kind),level(a.floor)+' · '+angle];
      }
      if(s?.kind==='hall')return [tr('主站厅','Main hall'),level(this.plan.hall)+' · '+this.plan.size];
      return [names()[tabOf(this.tab)]?.[0]||'',this.level==null?'':level(this.level)];
    }
    updateCollapse(){
      const hidden=this.root.classList.contains('sts-collapsed');
      // 全屏也须保留放置提示、取消和校验入口。
      if(hidden&&this.status.parentNode!==this.deck)this.deck.append(this.status);
      else if(!hidden&&this.status.parentNode!==this.panel)this.panel.insertBefore(this.status,this.body);
      this.collapse.classList.toggle('is-on',hidden);
      this.collapse.title=hidden?tr('退出全屏预览','Exit full preview'):tr('全屏预览','Full preview');
      this.collapse.setAttribute('aria-label',this.collapse.title);
      this.collapse.setAttribute('aria-expanded',String(!hidden));
      this.root.dataset.sheet=this.sheet;
      if(this.root.classList.contains('stacked')){
        const [title,detail]=this.selectionLabel();
        this.selection.textContent=title;this.detail.textContent=detail;
        this.grip.title=this.sheet===0?tr('展开属性','Show properties'):this.sheet===1?tr('收起属性 · 上滑展开更多','Hide properties · Swipe up for more'):tr('恢复面板高度','Restore panel height');
        this.grip.setAttribute('aria-label',[title,detail,this.grip.title].join(' '));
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
      if(['flow','blueprint','transfer'].includes(tab))this.selected=null;
      if(this.root.classList.contains('sts-collapsed'))this.root.classList.remove('sts-collapsed');
      this.level=old==='flow'&&tab===this.lastTab?this.lastLevel??null:this.view==='3d'&&tab==='exit'?0:null;this.refresh();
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
      this.deck.inert=this.panel.inert=this.root.firstElementChild.inert=true;
      this.modal.addEventListener('click',e=>{if(e.target===this.modal)this.dismiss();});
      if(input)input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)yes.click();});
      (input||cancel).focus({preventScroll:true});input?.select();
    }
    dismiss(){
      this.modal?.remove();this.modal=null;
      this.deck.inert=this.panel.inert=this.root.firstElementChild.inert=false;
      if(this.previous?.isConnected)this.previous.focus({preventScroll:true});
    }
    saveLibrary(items){
      try{localStorage.setItem(storageKey,JSON.stringify(items));this.library=items;this.refresh();return true;}
      catch(e){this.notify(tr('本机空间不足或存储不可用，蓝图未保存','Storage unavailable. Blueprint was not saved.'),true);return false;}
    }
    save(){
      if(this.preview.error)return this.notify(this.preview.error,true);
      if(this.library.length>=16)return this.notify(tr('最多保存 16 份蓝图，请先删除一份','Delete a blueprint to make room for another.'),true);
      const name=h('input',{type:'text',maxlength:28,value:(this.st.name+' · '+(this.library.length+1)).slice(0,28),'aria-label':tr('蓝图名称','Blueprint name')});
      this.ask(tr('保存蓝图','Save blueprint'),tr('保存在此设备上，可以应用到其他城市。','Available to other cities on this device.'),tr('保存','Save'),value=>{
        if(this.saveLibrary([{name:value,plan:copy(this.plan)},...this.library]))this.notify(tr('蓝图已保存','Blueprint saved'));
      },false,name);
    }
    state(){
      return {plan:copy(this.plan),selected:this.selected&&{...this.selected},platform:this.platform};
    }
    step(redo){
      const [from,to]=redo?[this.redo,this.undo]:[this.undo,this.redo];if(!from.length)return;
      this.interrupt();
      to.push(this.state());Object.assign(this,from.pop());this.bounds=null;this.level=null;this.place=null;this.refresh(true);
      this.animate(redo?this.redoBtn:this.undoBtn,[{transform:'scale(.85)'},{transform:'scale(1)'}]);
      if(this.h>150)this.notify(redo?tr('已重做','Redone'):tr('已撤销','Undone'));
    }
    edit(fn){
      this.place=null;
      const prev=this.state();
      try{const p=fn(this.plan);if(p?.platforms)this.plan=p;}
      catch(e){Object.assign(this,prev);this.notify(e.message,true);return;}
      this.commit(prev);
    }
    commit(prev){
      const from=prev.plan,to=this.plan;
      const sel=this.selected;
      if(!this.loadingPlan&&sel?.kind==='facility'&&to.facilities.length>=from.facilities.length){
        const f=to.facilities[sel.i],old=from.facilities[sel.i];
        if(f&&(!old||f.x!==old.x||f.y!==old.y||f.floor!==old.floor)){
          this.D.snapFixture(this.net,to,f);
          // 点放新设施时优先寻找附近空位，拖动已有设施则让玩家决定是否修正。
          if(!old&&stationPart(f.kind)){
            const spot=this.D.repair(this.net,to,this.g.city,this.st).facilities[sel.i];
            if(spot&&spot.floor===f.floor&&Math.hypot(spot.x-f.x,spot.y-f.y)<=16)Object.assign(f,spot);
          }
        }
      }
      if(from.size===to.size&&from.hall===to.hall&&same(from.facilities,to.facilities)&&same(from.transfers,to.transfers)){
        for(let i=0;i<to.platforms.length;i++){
          const a=from.platforms[i],b=to.platforms[i];
          if(a&&a.lid===b.lid&&a.floor===b.floor&&!same(a,b))this.D.alignAccess(to,a,b,this.net);
        }
      }
      if(!this.loadingPlan&&(!same(from.platforms,to.platforms)||from.hall!==to.hall||!same(from.transfers,to.transfers))){
        const pair=q=>q.transfers.find(t=>t.kind==='shared');
        if(!same(pair(from),pair(to))&&!this.st.design&&!from.facilities.some(f=>f.pinned)&&
          same(from.facilities,this.D.auto(from,null,null,this.net).facilities)){
          to.facilities=this.D.auto(to,null,null,this.net).facilities;
        }
        if(from.hall!==to.hall||from.platforms.some((a,i)=>a.floor!==to.platforms[i]?.floor))
          this.D.connectHall(to);
      }
      if(!same(prev.plan,this.plan)){
        this.undo.push(prev);if(this.undo.length>120)this.undo.shift();
        this.redo.length=0;
      }
      if(!this.tx&&!this.ty&&this.zoom===1&&!this.manualMove)this.bounds=null;
      this.refresh(true);
    }
    scrollCue(){
      const el=this.body;
      this.panel.classList.toggle('below',el.scrollHeight-el.clientHeight-el.scrollTop>6);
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
      this.root.classList.toggle('tight-deck',wide&&w<594);
      this.root.classList.toggle('english',CM.I18n?.get()==='en');
      this.updateCollapse();
    }
    refresh(changed=false){
      if(this.dead)return;
      const p=this.plan;
      this.platform=clamp(this.platform,0,p.platforms.length-1);
      if(this.selected&&!['hall'].includes(this.selected.kind)&&!at(p,this.selected))this.selected=null;
      if(this.level!=null&&!availability(p).includes(this.level))this.level=null;
      this.flow=this.tab==='flow';
      if(this.selected?.kind){(this.remembered??={})[this.selected.kind]=this.selected.i;}
      const pos=this.body.scrollTop, focus=this.root.contains(document.activeElement)&&document.activeElement.dataset.st;
      this.canvas.title=this.view==='3d'?tr('左键拖空白处平移，右键或 Alt + 左键拖动旋转、俯仰，双击聚焦','Left-drag empty space to pan. Right-drag or Alt-drag to orbit and tilt. Double-click to zoom.'):tr('拖动平移，双击聚焦','Drag to pan, double-click to zoom');
      this.mapToggle.hidden=this.view==='section';this.mapToggle.setAttribute('aria-pressed',String(this.showMap));
      this.root.dataset.view=this.view;this.root.dataset.tab=this.tab;
      if(changed||!this.preview){
        this.revision=(this.revision||0)+1;
        this.preview=this.D.check(this.g,this.sid,copy(p),this.initial);
        this.report=null;this.before=null;
      }
      if(!this.report&&['flow','exit','facility','transfer'].includes(this.tab))this.readReport();
      const {error,warn,cost}=this.preview;
      const oldCost=this.money.textContent,oldDisabled=this.applyBtn.disabled;
      this.undoBtn.disabled=!this.undo.length;this.redoBtn.disabled=!this.redo.length;
      this.applyBtn.disabled=!!this.preview.unchanged||!!this.place||!!error||same(this.initial,p);
      this.money.replaceChildren(text(tr('预计增量','Estimate'),'small'),text(error?'—':(cost>0&&!same(this.initial,p)?'+':'')+U.fmtMoney(same(this.initial,p)?0:cost||0,1),'b'));
      this.money.title=tr('不含区间改线及配车，以建设草案为准','Excludes track and train costs. See construction draft for total.');
      if(changed&&oldCost&&this.money.textContent!==oldCost)this.animate(this.money,[{opacity:.6,transform:'translateY(3px)'},{opacity:1,transform:'none'}],210);
      if(oldDisabled&&!this.applyBtn.disabled)this.animate(this.applyBtn,[{transform:'scale(.94)'},{transform:'scale(1.035)'},{transform:'scale(1)'}],240);
      const placing=this.place;
      const object=placing&&!placing.move?(placing.decor?this.D.decorName(placing.kind):placing.kind==='exit'?tr('站口','Exit'):types()[placing.kind][0]):'';
      const prompt=object?floorName(this.D,placing.floor)+' · '+object+' · '+tr('点图放置','Tap to place'):tr('点按预览选择位置','Tap preview to place');
      const issue=this.place?prompt:error||warn;
      this.status.hidden=!issue;
      this.status.classList.toggle('is-error',!!error&&!this.place);
      this.status.classList.toggle('is-place',!!this.place);
      this.root.classList.toggle('placing',!!this.place);
      if(issue)this.status.replaceChildren(ic(this.place?'pin':'warn'),text(issue));
      if(issue&&!this.place&&this.preview.repairable)this.status.append(btn('repair',tr('修正','Fix'),()=>this.repair(),'sparkle','compact'));
      if(this.place)this.status.append(btn('cancel-place',tr('取消','Cancel'),()=>{this.place=null;this.tip.className='sts-tip';this.refresh();},'close','icon',true));
      for(const b of this.views.children)b.setAttribute('aria-pressed',String(b.dataset.st==='view-'+this.view));
      for(const b of this.tabs.children)b.setAttribute('aria-pressed',String(b.dataset.st==='tab-'+tabOf(this.tab)));
      this.viewFlow.setAttribute('aria-pressed',String(this.flow));
      this.tabs.classList.toggle('inactive',this.flow);
      const active=[...this.tabs.children].findIndex(b=>b.getAttribute('aria-pressed')==='true');
      if(active>=0)this.tabs.style.setProperty('--active',active);
      this.views.style.setProperty('--active',['plan','section','3d'].indexOf(this.view));
      const left=this.levels.scrollLeft;
      this.levels.replaceChildren(...[null,...availability(p)].map(f=>toggle('level-'+(f??'all'),floorName(this.D,f),this.level===f,()=>{
        this.level=f;this.lastTap=null;if(this.place&&f!=null){
          if(this.place.decor&&decorFloors(p).includes(f))this.place.floor=this.decorLevel=f;
          else if(!this.place.move&&!this.place.decor&&this.place.kind!=='exit'&&stationPart(this.place.kind)&&p.platforms.some(q=>q.floor===f))this.place.floor=f;
          else if(this.place.floor!==f)this.place=null;
        }
        this.refresh();
      })));
      this.levels.scrollLeft=left;
      const current=this.levels.querySelector('[aria-pressed=true]');
      if(current){
        const r=current.getBoundingClientRect(),box=this.levels.getBoundingClientRect();
        if(r.x<box.x)this.levels.scrollLeft+=r.x-box.x;
        else if(r.right>box.right)this.levels.scrollLeft+=r.right-box.right;
      }
      this.legend.hidden=!this.flow;
      if(this.flow)this.legend.replaceChildren(...[['in',tr('进站','In')],['out',tr('出站','Out')],['xfer',tr('换乘','Link')],['heavy',tr('拥堵','Busy')]].map(([key,name])=>h('span',{style:{'--key':C[key]}},name)),text(periods()[this.period],'b'));
      this.body.replaceChildren();
      this['show'+this.tab](p);
      this.body.scrollTop=pos;
      if(focus&&!this.modal&&document.activeElement===document.body){
        const el=[...this.root.querySelectorAll('button[data-st],select[data-st]')].find(b=>b.dataset.st===focus&&!b.disabled);
        (el||this.root).focus({preventScroll:true});
      }
      this.updateCollapse();this.scrollCue();this.draw();
    }
    readReport(){
      const forecast=CM.StationFlow?.preview;
      this.report=null;this.before=null;
      if(!forecast)return;
      try{
        this.before=this.oldReports[this.period]??(this.oldReports[this.period]=forecast(this.g,this.sid,this.initial,this.period));
        this.report=forecast(this.g,this.sid,this.plan,this.period);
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
        if(this.view==='section')this.view='plan';this.level=null;
        const kind=tabOf(this.tab)==='platform'?'platform':this.tab;
        this.selected=pick(kind,this.plan[shelf(kind)].indexOf(obj));
        if(kind==='decor')this.level=obj.floor;
        this.place={move:true,floor:obj.floor||0};
        if(this.view==='3d'&&kind==='exit')this.level=0;this.refresh();
      },'pin','compact'),btn('reset-xy',tr('归中','Center'),()=>this.edit(p=>{obj.x=obj.y=0;this.linked(obj,p);}),null,'compact'));
    }
    platformLevels(item){
      const pair=this.plan.transfers.find(t=>t.kind==='shared'&&(item.lid===t.a||item.lid===t.b));
      const ids=pair?[pair.a,pair.b]:[item.lid];
      const restrictions=ids.filter(Boolean).map(lid=>M.sysTypes(this.net.lines[lid])).filter(Boolean);
      return tiers.filter(f=>f===item.floor||restrictions.every(r=>r.includes(this.D.type(f))));
    }
    moveFloor(p,item,floor){
      if(item.floor===floor)return;
      const old=item.floor;item.floor=floor;
      this.linked(item,p);
      this.moveDecor(p,old,floor);
      if(!p.platforms.some(a=>a.floor===old)){
        for(const f of p.facilities)if(!f.pinned&&stationPart(f.kind)&&f.floor===old)f.floor=floor;
      }
      // 由 connectHall 统一重建缺少的出入通路，避免换回原楼层时只剩单部楼梯。
      this.D.followHall(p,this.initial,this.st,old);
      if(this.level!==null)this.level=floor;
    }
    linked(item,p){
      if(item.lid==null)return;
      const pair=p.transfers.find(t=>t.kind==='shared'&&(t.a===item.lid||t.b===item.lid));
      if(!pair){
        if(item.autoAngle)rotateAuto(this.D,this.net,this.sid,item);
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
      const a=p.platforms[this.platform],list=p.platforms.map((f,i)=>[i,this.lineName(f.lid)+' · '+this.D.label(f.floor)]);
      const shared=p.transfers.some(t=>t.kind==='shared'&&(t.a===a.lid||t.b===a.lid));
      const line=list.length>1?this.choose('line',tr('线路','Line'),list,this.platform,i=>{this.platform=i;this.selected=pick('platform',i);this.level=null;this.refresh();}):text(list[0][1],'b');
      const track=shared?tr('同台','Shared'):this.D.trackInfo(this.net,this.sid,a).name;
      const open=btn('tab-track',tr('配线','Tracks'),()=>this.switchTab('track'),'rail','link');
      open.append(ic('chev',13));
      this.body.append(cls('row sts-line',h('i',{class:'sts-swatch',style:{background:this.lineColor(a.lid)}}),line,
        this.tab==='track'||list.length===1?text(track,'small'):null,this.tab==='track'?null:open));
      return {a,shared};
    }
    showtrack(p){
      const {a,shared}=this.platformTools(p);
      if(shared){
        this.group('',hint(tr('这组站台已用于双岛同台。先解除同台配对，才能改建特殊配线。','This platform is shared. Unpair it before changing its tracks.')),
          btn('unpair',tr('调整换乘方式','Edit pairing'),()=>{
            const pair=p.transfers.find(t=>t.kind==='shared');
            this.selectPair(p,pair.a,pair.b);
          },'merge','soft'));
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
      if(value==='passing')this.body.append(hint(tr('越行线采用双岛四线布局。改为侧式或一岛两侧会恢复普通双线。','The passing layout has two islands. Choosing side or Spanish platforms restores double track.')));

    }
    selectPair(p,a,b){
      const pairs=p.platforms.flatMap((x,i)=>p.platforms.slice(i+1).map(y=>({a:x.lid,b:y.lid})));
      this.pair=Math.max(0,pairs.findIndex(t=>samePair(t,a,b)));
      this.switchTab('transfer');
    }
    showplatform(p){
      const {a,shared}=this.platformTools(p);
      if(shared)this.group(tr('双岛四线','Cross-platform'),btn('show-shared',tr('更改同台配对','Edit pairing'),()=>{
        const pair=p.transfers.find(t=>t.kind==='shared');this.selectPair(p,pair.a,pair.b);
      },'merge','soft'));
      else{
        const forms=[['island',tr('岛式','Island')],['side',tr('侧式','Side')],['spanish',tr('一岛两侧','Spanish')]];
        const buttons=forms.map(([pf,name])=>{
          const b=toggle('form-'+pf,name,pf===a.pf,()=>{
            if(a.pf===pf)return;
            this.edit(()=>{
              this.D.changeForm(a,pf,this.st);
              if(a.track==='passing'&&pf!=='island'){delete a.track;this.notify(tr('已恢复普通双线','Double track restored'));}
            });
          });
          b.prepend(formIcon(pf));return b;
        });
        this.group(tr('站台形式','Layout'),cls('forms',...buttons));
      }
      if(a.track==='passing')this.body.append(hint(tr('改用其他站台形式会取消越行。','Changing the layout removes passing tracks.')));
      const sizes=['S','M','L'].map(pl=>[pl,countCars(this.net,{...a,pl})+tr(' 节',' cars')]);
      this.body.append(cls('inline',text(tr('最长编组','Cars'),'b'),this.choices('length',sizes,a.pl,v=>this.edit(()=>{a.pl=v;}))));
      const levels=this.platformLevels(a);
      this.group(tr('站台层','Level'),this.choices('floor',levels.map(f=>[f,floorName(this.D,f)]),a.floor,v=>this.edit(()=>this.moveFloor(p,a,v))));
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
      this.group(tr('主站厅楼层','Concourse floor'),this.choices('hall-floor',halls.map(f=>[f,this.D.label(f)]),p.hall,v=>this.edit(()=>{
        const old=p.hall;p.hall=v;this.moveDecor(p,old,v);for(const f of p.facilities)if(['gate','shop'].includes(f.kind))f.floor=v;
        this.D.connectHall(p);
        if(this.level!=null)this.level=v;
      })));
      this.body.append(btn('hall-facility',tr('布置闸机、商铺与换乘厅','Gates, shops & concourses'),()=>this.switchTab('facility'),'gear','soft'));
      this.group(tr('楼层分布','Floors'),...availability(p).map(f=>{
        const names=p.platforms.filter(a=>a.floor===f).map(a=>this.lineName(a.lid));
        if(f===0)names.push(tr('地面出入口','Street exits'));
        if(f===p.hall)names.push(tr('主站厅','Main hall'));
        if(p.facilities.some(a=>a.kind==='hall'&&a.floor===f))names.push(tr('换乘厅','Transfer hall'));
        return cls('row',text(this.D.label(f),'b'),text(names.join(' · ')));
      }));
    }
    showtransfer(p){
      const pairs=[];
      p.platforms.forEach((a,i)=>p.platforms.slice(i+1).forEach(b=>{if(a.lid&&b.lid)pairs.push([a,b]);}));
      if(!pairs.length){
        this.group(tr('站内换乘','Transfer'),hint(tr('再接入一条线路，就能设计这座车站的换乘方式和方向。','Connect a second line to configure transfers.')));
        this.body.append(btn('show-cross',tr('查看车站模板','Templates'),()=>this.switchTab('blueprint'),'book'));
        return;
      }
      this.pair=clamp(this.pair,0,pairs.length-1);
      const [x,y]=pairs[this.pair],a=x.lid,b=y.lid;
      const info=p.transfers.find(t=>samePair(t,a,b)),kind=info?.kind||'auto';
      const data=this.report?.transfers?.find(t=>samePair(t,a,b));
      const pairName=([x,y])=>this.lineName(x.lid)+' ↔ '+this.lineName(y.lid);
      this.group(tr('换乘线路','Lines'),pairs.length===1?text(pairName(pairs[0]),'b'):this.choose('pair',tr('换乘线路','Lines'),pairs.map((v,i)=>[i,pairName(v)]),this.pair,i=>{this.pair=i;this.refresh();}),
        hint(this.D.label(x.floor)+' / '+this.D.label(y.floor)+' · '+tr('站台间距 ','Distance ')+Math.round(Math.hypot(x.x-y.x,x.y-y.y))+' m'));
      this.group(tr('换乘方式','Connection'),this.choices('transfer',[['auto',tr('自动','Auto')],['hall',tr('站厅','Via hall')],['direct',tr('直连','Direct')],['shared',tr('同台','Shared')]],kind,v=>this.edit(()=>{
        if(v==='shared'&&[x,y].some(q=>q.track&&q.track!=='normal')){this.notify(tr('请先在「站台 → 配线」恢复普通双线','Restore double track on each line first'),true);return;}
        p.transfers=p.transfers.filter(t=>!samePair(t,a,b)&&(v!=='shared'||t.kind!=='shared'));
        if(v!=='auto')p.transfers.push({a,b,kind:v,flip:false});
        if(kind==='shared'&&v!=='shared'){
          const prev=this.initial.platforms.find(q=>q.lid===b);
          if(prev&&!this.initial.transfers.some(t=>t.kind==='shared'&&samePair(t,a,b))){
            Object.assign(y,copy(prev));
          }else{
            const floors=this.platformLevels(y).filter(f=>f!==x.floor&&this.D.type(f)===this.D.type(x.floor)&&!p.platforms.some(q=>q.floor===f));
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
      if(incompatible){
        this.body.querySelector('[data-st=transfer-shared]').disabled=true;
        this.group('',hint(tr('双岛同台需要两线均为普通双线。','Both lines need standard double track.'),true),btn('show-track',this.lineName(incompatible.lid)+' · '+tr('调整配线','Edit tracks'),()=>{this.platform=p.platforms.indexOf(incompatible);this.switchTab('track');},'rail','soft'));
      }
      if(kind==='shared'){
        this.group(tr('双岛四轨 · 方向配对','Cross-platform directions'),
          this.choices('direction',[[false,tr('同向配对','Same')],[true,tr('反向配对','Reverse')]],!!info.flip,v=>this.edit(()=>{info.flip=v;})),
          hint(tr('同台会对齐两线位置、走向与层位，替换已有的同台组合。','Platforms align automatically. Replaces any previous pairing.')));
      }
      if(!data)return;
      this.disclosure('paths',data.label||tr('换乘耗时','Transfer time'),mins(data.min),()=>this.group('',...(data.directions||[]).map(d=>
        cls('pair',text([d.dirA||['+','−'][d.da],d.dirB||['+','−'][d.db]].join(' → ')),
          d.shared&&text(tr('同台','Shared'),'small'),text(mins(d.min),'b')))));
    }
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
      return disabled(btn('add-'+kind,title,()=>{
        const isPlatform=!exit&&stationPart(kind);
        const floor=exit?0:isPlatform&&this.plan.platforms.some(q=>q.floor===this.level)?this.level:isPlatform?this.plan.platforms[this.platform].floor:this.plan.hall;
        if(this.view==='section')this.view='plan';this.place=this.place?.kind===kind?null:{kind,floor};
        if(this.place&&this.level!==null)this.level=floor;
        this.refresh();

      },'plus',this.place?.kind===kind?'soft':''),exit?this.plan.exits.length>=8:this.plan.facilities.length>=32);
    }
    remove(kind,index){
      this.edit(p=>{
        const a=p[shelf(kind)];
        a.splice(index,1);if(kind==='decor'&&!a.length)delete p.decor;this.selected=a.length?pick(kind,clamp(index,0,a.length-1)):null;
      });
    }
    showexit(p){
      this.group(tr('地面出入口','Street access')+' · '+p.exits.length+'/8',cls('row',this.addButton('exit'),this.auto()));
      const i=clamp(this.selected?.kind==='exit'?this.selected.i:0,0,p.exits.length-1),f=p.exits[i];
      if(!f)return;
      this.group('',this.choices('exit',p.exits.map((_,j)=>[j,code(j)]),i,j=>this.select(pick('exit',j))));
      const r=this.report?.exits?.[i];
      const degrees=mod(Math.round((f.angle??Math.atan2(f.y,f.x))*180/PI),360);
      if(r)this.body.append(hint(r.connected?tr('接入步行路网 · 至站厅 ','Walk to hall ')+mins(r.walk):tr('附近没有可到达的步行道路','No nearby walkable route'),!r.connected));
      if(r?.connected&&r.in!=null)this.body.append(hint(periods()[this.period]+' · '+tr('进站 ','In ')+num(r.in)+tr(' / 出站 ',' / Out ')+num(r.out)+tr(' 人次/时',' p/h')));
      this.group('',this.adjust('exit-angle',tr('站口朝向','Heading'),degrees,0,360,15,'°',v=>this.edit(()=>{f.angle=v*PI/180;}),true),this.alignStreet(f,true),this.location(f),this.pin(f),
        disabled(btn('remove-exit',tr('删除站口','Remove exit'),()=>this.remove('exit',i),'trash','subtle'),p.exits.length<=1));
      this.body.append(hint(tr('拖动站口移动，拖动圆柄转向。最远可离站心 300 米。','Drag exits to move them. Turn with the round handle. Stay within 300 m.')));
    }
    fittingTools(){
      this.subTabs(this.tab,[['facility',tr('运营设施','Equipment'),'gear'],['decor',tr('车站装饰','Decor'),'palette']]);
    }
    moveDecor(p,old,floor){
      if(old!==0&&!decorFloors(p).includes(old))for(const d of p.decor||[])if(d.floor===old)d.floor=floor;
    }
    showdecor(p){
      this.fittingTools();
      const D=this.D,style=D.style(p),names=finishes(),items=p.decor||[];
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
      chooseStyle('theme',tr('车站风格','Finishes'));
      chooseStyle('accent',tr('导向色','Wayfinding'));
      chooseStyle('light',tr('灯光','Lighting'));
      if(this.preview.finishOnly&&!same(this.initial,p))this.body.append(hint(tr('只改外观，保留现有站台和运营。','Finishes only. Existing platforms and service are unchanged.')));
      const floors=decorFloors(p);
      const decorLabel=f=>f===p.hall?tr('站厅','Hall')+' '+floorName(D,f):f===0?tr('地面','Ground'):floorName(D,f);
      const target=this.place?.decor?this.place.floor:floors.includes(this.level)?this.level:floors.includes(this.decorLevel)?this.decorLevel:p.hall;
      const shelf=Object.keys(ornaments).map(kind=>{
        const active=this.place?.decor&&this.place.kind===kind;
        return disabled(toggle('add-'+kind,D.decorName(kind),active,()=>{
          if(this.view==='section')this.view='plan';this.level=target;this.decorLevel=target;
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
      this.body.append(hint(tr('点选摆件后在平面或 3D 预览放置，拖动可调整位置。装饰产生建造和维护费用，不影响客流。','Choose an object and tap the plan or 3D view. Drag to move. Decor costs money to build and maintain, with no effect on ridership.')));
    }
    focusDecor(){
      const node=this.body.querySelector('[data-st="decor-item"]')?.closest('.sts-group');
      if(node)this.body.scrollTop+=node.getBoundingClientRect().top-this.body.getBoundingClientRect().top-8;
    }
    showfacility(p){
      this.fittingTools();
      const kinds=types();
      this.group(tr('点选后在图中放置','Choose and place')+' · '+p.facilities.length+'/32',cls('palette',...Object.keys(kinds).map(k=>this.addButton(k)),this.auto()));
      if(!p.facilities.length)return;
      const i=clamp(this.selected?.kind==='facility'?this.selected.i:0,0,p.facilities.length-1),f=p.facilities[i],r=this.report?.facilities?.[i];
      const items=p.facilities.map((v,j)=>[j,(j+1)+'. '+kinds[v.kind][0]+' · '+this.D.label(v.floor)+' × '+v.count]);
      this.group('',this.choose('item',tr('设施','Fixture'),items,i,j=>this.select(pick('facility',j))),
        this.adjust('count',tr('组数','Groups'),f.count,1,8,1,'',v=>this.edit(()=>{f.count=v;})));
      const floors=f.kind==='hall'?[...new Set([p.hall,...p.platforms.map(a=>a.floor).filter(v=>halls.includes(v))])]:stationPart(f.kind)?[...new Set(p.platforms.map(a=>a.floor))]:[p.hall];
      if(floors.length>1)this.group(tr('设施楼层','Location'),this.choices('item-floor',floors.map(v=>[v,this.D.label(v)]),f.floor,v=>this.edit(()=>{f.floor=v;if(this.level!=null)this.level=v;})));
      if(f.kind==='escalator')this.group(tr('扶梯运行方向','Escalator direction'),this.choices('dir',[['both',tr('双向','Both')],['up',tr('上行','Up')],['down',tr('下行','Down')]],f.dir,v=>this.edit(()=>{f.dir=v;})));
      if(r?.cap)this.body.append(hint(tr('流量 / 通行能力 ','Flow / capacity ')+num(r.flow)+' / '+num(r.cap)+tr(' 人次/时',' p/h'),r.ratio>=1));
      this.group('',this.location(f),this.pin(f),btn('remove-facility',tr('删除设施','Remove'),()=>this.remove('facility',i),'trash','subtle'));
    }
    showflow(){
      const r=this.report,b=this.before;
      this.group('',this.choices('period',Object.entries(periods()),this.period,v=>{this.period=v;this.flow=true;this.refresh(true);}));
      if(!r||!b){this.body.append(hint(tr('请先检查方案连接','Check station connections.')));return;}
      this.group(r.simulated?tr('模拟客流 · 人次/时','Example demand · p/h'):tr('客流预览 · 人次/时','Expected flow · p/h'),
        cls('metrics',...['in','out','xfer'].map((k,i)=>h('div',{style:{'--key':C[k]}},text([tr('进站','In'),tr('出站','Out'),tr('换乘','Transfer')][i]),text(num(r[k]),'b')))));
      this.group(tr('高负荷环节','Bottlenecks'),...['gate','xfer','plat'].map((k,i)=>{
        const v=r[k+'Ratio']||0;
        return cls('meter',text([tr('进出站','Gates'),tr('换乘','Transfer'),tr('站台','Platform')][i]),h('i',null,h('i',{style:{width:clamp(v*100,0,100)+'%',background:v>1?C.heavy:v>.8?C.xfer:C.out}})),text(Math.round(v*100)+'%','b'));
      }),r.bottleneck?hint(r.bottleneck,Math.max(r.gateRatio,r.xferRatio,r.platRatio)>1):null);
      this.group('',cls('compare',text(tr('对比','Compare')),text(tr('原方案','Before')),text(tr('现方案','After'))),
        ...[['ingress',tr('进站步行','Access')],['egress',tr('出站步行','Egress')],['queue',tr('最长排队','Queue')],
          ['gateCap',tr('进出站能力','Gate cap.')],['platCap',tr('站台能力','Platform cap.')],['xferCap',tr('换乘能力','Transfer cap.')]].map(([k,title],i)=>{
            const display=i<3?mins:num,better=(r[k]-b[k])*(i<3?-1:1);
            return cls('compare',text(title),text(display(b[k])),h('b',{class:better>0?'good':better<0?'bad':''},display(r[k])));
          }));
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
      const suggest=this.D.recommend(this.net,p);
      const apply=k=>this.loadPlan(this.D.template(p,k,this.g.city,this.st,this.net));
      const recommend=()=>p.platforms.length===1?this.loadPlan(this.D.auto(p,this.g.city,this.st,this.net)):apply(suggest.key);
      this.group('',btn('recommended',tr('推荐 · ','Suggested · ')+templates[suggest.key],recommend,'sparkle','soft'),hint(suggest.reason));
      this.group(tr('预设结构','Templates'),cls('templates'+(p.platforms.length<2?' single':''),...Object.entries(templates).slice(0,p.platforms.length<2?3:8).map(([k,title],i)=>
        disabled(btn('template-'+k,title,()=>apply(k),i<3?'station':i===7?'building':'merge'),i>2&&p.platforms.length<2))),
        p.platforms.length<2?null:hint(tr('换乘预设会重排站台。','Interchange presets reposition platforms.')));
      this.group('',cls('row',this.auto(),disabled(btn('restore',tr('恢复原样','Restore'),()=>this.loadPlan(this.initial),'undo'),same(this.initial,p))));
      this.group(tr('我的蓝图','Blueprints')+' · '+this.library.length+'/16',
        btn('save',tr('保存当前设计','Save current design'),()=>this.save(),'save','soft'),
        ...this.library.map((b,i)=>{
          const use=btn('use-'+i,b.name,()=>{
            try{
              const plan=this.D.adapt(p,b.plan);
              const error=this.D.verifyShape?.(plan);
              if(error)return this.notify(error,true);
              this.loadPlan(plan);
            }catch{return this.notify(tr('蓝图不适用于本站','Incompatible blueprint'),true);}
          },'folder','library');
          use.setAttribute('data-no-i18n','');
          return cls('row',use,btn('delete-'+i,tr('删除蓝图','Delete'),()=>this.ask(tr('删除这份蓝图？','Delete blueprint?'),b.name,tr('删除','Delete'),()=>this.saveLibrary(this.library.filter(v=>v!==b)),true),'trash','icon subtle',true));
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
      if(s.kind==='transfer'){
        const t=this.plan.transfers[s.i];if(t)this.selectPair(this.plan,t.a,t.b);return;
      }
      const changed=this.selected?.kind!==s.kind||this.selected.i!==s.i;
      this.selected=s;
      if(s.kind==='platform')this.platform=s.i;
      if(s.kind!==this.tab&&!(s.kind==='platform'&&this.tab==='track')){this.body.scrollTop=0;this.tab=s.kind;}
      else if(changed&&s.kind==='platform')this.body.scrollTop=0;
      this.place=null;
      const f=at(this.plan,s)?.floor??(s.kind==='hall'?this.plan.hall:0);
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
    fit(){
      this.tx=this.ty=0;this.zoom=1;
      this.homeYaw=mod(-.34-(this.plan.platforms[0].angle||0)+PI/2,PI)-PI/2;
      this.yaw=this.homeYaw;this.pitch=HOME;this.bounds=null;
    }
    // 相机与编辑分离。用帧间隔衰减，松手后向目标收敛，抓取时以屏幕上所见为准。
    advance(t){
      const keys=['zoom','tx','ty','yaw','pitch'];
      const instant=!this.shown||this.shown.view!==this.view||CM.Settings?.reducedMotion?.();
      const a=instant?1:1-Math.exp(-clamp(t-(this.motionTime||t-16),4,36)/(this.touches.size?29:83));
      this.motionTime=t;
      const v=this.shown||={view:this.view};v.view=this.view;
      let more=false;
      for(const k of keys){
        const d=k==='yaw'?mod(this[k]-v[k]+PI,TAU)-PI:this[k]-v[k];
        if(instant||Math.abs(d)<((k==='tx'||k==='ty')?.16:.00036))v[k]=this[k];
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
      for(const p of this.plan.platforms){
        const ly=this.shape(p), extra=this.D.trackLength(p);
        for(const sign of [1,-1]){
          const l=sign*(ly.half+6+(p.track==='passing'||endOf(p)===sign?extra:0));
          for(const y of [-ly.out,ly.out])push(p.x+l*Math.cos(p.angle)-y*Math.sin(p.angle),p.y+l*Math.sin(p.angle)+y*Math.cos(p.angle),p.floor);
        }
      }
      for(const f of [...this.plan.exits,...this.plan.facilities,...(this.plan.decor||[])])push(f.x,f.y,f.floor||0);
      const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
      return this.bounds={X:Math.max(80,(maxX-minX)/2),Y:Math.max(45,(maxY-minY)/2),R,cx,cy,points};
    }
    transform(pose=this){
      const w=this.w,h=this.h,over=this.flow?28:0,{X,Y,R,cx,cy}=this.extents(),levels=availability(this.plan);
      const hi=Math.max(...levels),lo=Math.min(...levels),middle=(hi+lo)/2;
      const margin=this.approaches?.adj.has(this.sid)?24:0;
      let base=Math.min((w-58)/(2*(X+margin)),(h-over-58)/(2*(Y+(Y>X?margin:0))));
      if(this.view==='section')base=(w-94)/(2*R);
      let pivotX=0,pivotY=0;
      if(this.view==='3d'){
        const c=Math.cos(pose.yaw),s=Math.sin(pose.yaw),rise=Math.sin(pose.pitch),flat=Math.cos(pose.pitch);
        pivotX=cx*c-cy*s;pivotY=(cx*s+cy*c)*rise-middle*GAP*flat;
        // 旋转时保持比例，以初始角度计算适配尺寸。
        const ca=Math.cos(this.homeYaw),sa=Math.sin(this.homeYaw);
        let rx=42,ry=22;
        for(const [x,y,z] of this.bounds.points){
          rx=Math.max(rx,Math.abs((x-cx)*ca-(y-cy)*sa));
          ry=Math.max(ry,Math.abs(((x-cx)*sa+(y-cy)*ca)*Math.sin(HOME)-(z-middle*GAP)*Math.cos(HOME)));
        }
        const padding=lo<0?10-lo*GAP:0;
        base=Math.min((w-26)/(2*rx+padding*2+12+margin*1.6),(h-over-20)/(2*ry+padding*1.45+14+margin*.4));
      }
      const scale=Math.max(.08,base)*pose.zoom;
      const gap=clamp((h-over-28)/(hi-lo+1),20,64)*Math.sqrt(pose.zoom);
      const centerX=w/2+pose.tx+(this.view==='section'?14:this.view==='plan'?-cx*scale:-pivotX*scale);
      const centerY=(h+over)/2+pose.ty+(this.view==='section'?middle*gap:this.view==='3d'?-pivotY*scale:-cy*scale);
      const angle=this.plan.platforms[this.platform]?.angle||0;
      const {yaw,pitch}=pose,c=Math.cos(yaw),sn=Math.sin(yaw);
      const project=(x,y,z=0)=>this.view==='3d'?
        [centerX+(x*c-y*sn)*scale,centerY+((x*sn+y*c)*Math.sin(pitch)-z*Math.cos(pitch))*scale]:
        [centerX+x*scale,centerY+y*scale];
      const point=(a,floor=a.floor||0)=>this.view==='section'?
        [centerX+(a.x*Math.cos(angle)+a.y*Math.sin(angle))*scale,centerY-floor*gap]:
        project(a.x,a.y,floor*GAP);
      return {x:centerX,y:centerY,scale,w,h,point,gap,lo,hi,project,yaw,pitch};
    }
    zoomAt(k,x=this.w/2,y=this.h/2,turn=0){
      const old=this.transform();
      this.zoom=clamp(this.zoom*k,.35,this.view==='section'?7:18);
      if(this.view!=='3d')turn=0;
      this.yaw+=turn;
      const next=this.transform(),mult=next.scale/old.scale;
      if(turn){
        // 两指转动时，以楼层中面上的双指中点为锚。投影纵向须还原俯角压缩。
        const z=(old.hi+old.lo)*GAP/2*Math.cos(this.pitch);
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
    draw(){
      if(this.dead||!this.w||this.raf||document.hidden)return;
      this.raf=requestAnimationFrame(t=>{
        this.raf=0;if(this.dead||document.hidden)return;
        if(!this.root.isConnected||this.ui.g()!==this.g)return this.close(false,true);
        const animate=(this.flow||this.view==='3d'&&this.movingTrains)&&!CM.Settings?.reducedMotion?.();
        const moving=this.advance(t),settle=this.moving;this.moving=moving;
        if(moving||settle||!animate||!this.lastPaint||t-this.lastPaint>31||this.touches.size){
          this.paint(t);this.lastPaint=t;
        }
        if(moving||!CM.Settings?.reducedMotion?.()&&(this.flow||this.view==='3d'&&this.movingTrains))this.draw();
      });
    }
    paint(t){
      const ctx=this.ctx,tf=this.transform(this.shown||this),p=this.plan,{point,w,h,scale:s}=tf;
      ctx.clearRect(0,0,w,h);ctx.lineJoin=ctx.lineCap='round';ctx.save();
      const pal=this.D.palette(p,this.lineColor(p.platforms[0].lid));
      const dark=document.documentElement.dataset.theme==='dark',ink=dark?'#dfebf5':'#26425e',edge=dark?'#849cb1':'#9cb5cc';
      this.hits=[];const badges=[];
      const city=this.showMap&&this.view!=='section'?this.district:null;
      city?.paint(ctx,tf,this.view==='3d');
      const paths=this.view==='section'?[]:this.approaches.read(p,q=>this.shape(q));
      if(this.view==='plan')CM.StationApproaches.plan(ctx,tf,paths,this.level,this.selected,dark);
      if(this.view==='3d'&&CM.StationPreview){
        const overlay=[];
        this.controls(ctx,tf,dark,overlay);
        this.movingTrains=CM.StationPreview.draw(ctx,{layout:p,net:this.net,sid:this.sid,g:this.g,selected:this.selected,level:this.level,flow:this.flow,period:this.period,report:this.report,...tf,t,city,paths,shape:q=>this.shape(q),controls:this.hits,revision:this.revision,editing:!!this.drag?.before});
        for(const draw of overlay)draw();
        this.markIssue(ctx,tf);
        ctx.restore();return;
      }
      const section=this.view==='section';
      const hit=(kind,i,x,y,rx,ry=rx,angle=0,handle=0)=>this.hits.push({kind,i,x,y,rx,ry,angle,handle});
      const is=(k,i)=>this.selected?.kind===k&&this.selected.i===i;
      const shown=f=>this.level===null||this.level===f;
      const shared=a=>p.transfers.find(t=>t.kind==='shared'&&(a.lid===t.a||a.lid===t.b));
      if(section){
        for(let f=tf.hi;f>=tf.lo;f--){
          const y=tf.y-f*tf.gap;
          if(f===0)rect(ctx,0,y+2,w,h,0,dark?'#9eaabb0d':'#aabba817');
          stroke(ctx,[[36,y],[w,y]],edge,f===0?1.7:.7,f===0?null:[5,5]);
          label(ctx,floorName(this.D,f),20,y,ink,10);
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
      const [hx,hy]=point({x:0,y:0},p.hall);
      if(shown(p.hall)){
        const k=({S:44,M:64,L:88,XL:112}[p.size]||64)*s,l=section?7:12.8*s;
        const angle=section?0:p.platforms[0].angle;
        ctx.save();ctx.translate(hx,hy);ctx.rotate(angle);
        rect(ctx,-k/2,-l,k,2*l,4,p.style?pal.roof+'c4':dark?'#358fb0ad':'#b0dcdfc5',p.style?pal.trim:'#218584',1.5);
        if(k>52)for(const d of [-1,1])for(const j of [-.4,-.2,.2,.4])dot(ctx,j*k,d*l*.82,clamp(s,.9,3),ink);
        ctx.restore();hit('hall',0,hx,hy,k/2,Math.max(9,l),angle);
        if(section||this.tab==='hall'||this.level===p.hall)label(ctx,tr('站厅','Hall'),hx,hy-(section?16:l+10),ink,11);
      }
      if(section&&shown(p.hall)){
        for(const f of p.facilities)if(shown(f.floor)&&['stairs','lift','escalator'].includes(f.kind)){
          const a=point(f),b=point(f,p.hall);
          if(f.kind!=='lift')b[0]+=Math.sign(a[1]-b[1])*12;
          stroke(ctx,[a,b],edge,4);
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
      const order=p.platforms.map((a,i)=>i).sort((a,b)=>Number(is('platform',a))-Number(is('platform',b)));
      for(const i of order){
        const a=p.platforms[i],pair=shared(a);
        if(!shown(a.floor)||pair&&pair.b===a.lid)continue;
        const ly=this.shape(a),[x,y]=point(a),L=ly.half*s,angle=section?0:a.angle;
        const tint=this.lineColor(a.lid),active=is('platform',i)||(pair&&is('platform',p.platforms.findIndex(q=>q.lid===pair.b)));
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        const tall=section?13:Math.max(15,(ly.out+1.9)*2*s);
        const tk=tall/((ly.out+1.9)*2);
        ctx.shadowColor='rgba(18,36,59,.23)';ctx.shadowBlur=7;ctx.shadowOffsetY=3;
        rect(ctx,-L-1,-tall/2-1,2*L+2,tall+2,4,dark?'#223852':'#ffffff',active?tint:edge,active?2:1);
        ctx.shadowBlur=ctx.shadowOffsetY=0;ctx.shadowColor='transparent';
        drawApproach(ctx,a,ly,L,tk,s,section,tint,edge,ink);
        for(const side of [-1,1]){
          for(const offset of (ly.inner?[ly.tk,ly.inner]:[ly.tk])){
            const inner=offset===ly.inner,dir=side*(inner&&pair?.flip?-1:1),track=offset*tk*side;
            const color=inner?pair?this.lineColor(pair.b):ink:tint;
            const lineWidth=clamp(tk*1.8,1.4,6);
            stroke(ctx,[[-L,track],[L,track]],color,lineWidth);
            if(!section&&tk>2.3&&L>24){
              for(const d of [-1,1])stroke(ctx,[[-L,track+d*.69*tk],[L,track+d*.69*tk]],ink,clamp(tk*.17,.6,2));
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
          rect(ctx,-L+3,c*tk-half,Math.max(1,2*L-6),half*2,2,p.style?pal.base:dark?'#456485':'#d4e1ed');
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
        if((active||section||p.platforms.length<=3)&&!['facility','exit','flow','hall','blueprint','decor'].includes(this.tab)){
          const content=this.lineName(a.lid)+(pair?' / '+this.lineName(pair.b):''),short=content.length>16?content.slice(0,15)+'…':content;
          const tx=x+(section?0:Math.sin(angle)*Math.min(80,tall/2+50));
          const ty=y-(section?15:Math.cos(angle)*(tall/2+17));
          const name=this.D.label(a.floor)+'  '+short;
          ctx.font='650 11px "Microsoft YaHei",system-ui,sans-serif';const tw=Math.min(w-14,ctx.measureText(name).width+12);
          badges.push({tx,ty,tw,name,col:active?tint:edge,active,i});
        }
      }
      if(this.flow&&this.report&&!this.drag?.before)this.drawFlow(ctx,t,point);
      const kinds=types();
      const places=this.tab!=='decor'&&(this.tab==='facility'||this.level!==null||this.tab==='hall'||section||this.tab==='flow');
      // 总览先给选中设施、拥堵点和站口留位。小点保留点选能力，不挪动设施的真实位置。
      const reserved=shown(0)?p.exits.map(e=>point(e,0)):[];
      const fixtures=p.facilities.map((f,i)=>({f,i,active:is('facility',i),hot:this.flow&&this.report?.facilities?.[i]?.ratio>=1}))
        .filter(o=>shown(o.f.floor)).sort((a,b)=>Number(b.active)-Number(a.active)||Number(b.hot)-Number(a.hot));
      for(const m of fixtures){
        const [x,y]=point(m.f);
        m.x=x;m.y=y;
        m.full=m.active||places&&!reserved.some(([u,v])=>Math.abs(u-x)<22&&Math.abs(v-y)<22);
        if(m.full)reserved.push([x,y]);
      }
      for(const {f,i,x,y,active,hot,full} of fixtures.reverse()){
        const [name,glyph,color]=kinds[f.kind],tint=hot?C.heavy:color;
        if(!full){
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
        if(!shown(0))return;
        const [x,y]=point(e,0),active=is('exit',i),angle=e.angle??Math.atan2(e.y,e.x);
        const bad=this.report?.exits?.[i]?.connected===false,fill=bad?C.heavy:dark?'#317d88':'#156e73';
        if(!section)stroke(ctx,[[x+Math.cos(angle)*10,y+Math.sin(angle)*10],[x+Math.cos(angle)*18,y+Math.sin(angle)*18]],fill,3);
        dot(ctx,x,y,active?12:10,fill,active?'#ffc541':'white',active?3:1.5);
        label(ctx,code(i),x,y,'white');hit('exit',i,x,y,14);
      });
      const selected=this.selected?.kind==='decor'?this.selected.i:-1,decor=p.decor||[];
      for(let i=0;i<decor.length+(selected>=0?1:0);i++){
        if(i===selected)continue;
        const index=i===decor.length?selected:i;
        const d=decor[index];if(!d||!shown(d.floor))continue;
        const [x,y]=point(d),on=index===selected,detail=this.tab==='decor'||this.level!=null&&this.tab!=='facility';
        decorGlyph(ctx,d,x,y,on,section,pal,ink,dark?'#253e58':'#fff',detail);
        hit('decor',index,x,y,detail||on?13:6);
        if(on&&!section)hit('decor',index,x+Math.cos(d.angle||0)*32,y+Math.sin(d.angle||0)*32,10,10,0,1);
      }
      if(!section)this.controls(ctx,tf,dark);
      const obstacles=this.hits.filter(o=>o.kind!=='hall');
      for(const {tx,ty,tw,name,col,i} of badges.reverse()){
        const tries=section?[[-60,-5],[60,-5],[0,-5],[-88,-5],[88,-5],[0,37]]:[[0,0],[0,-22],[0,22],[-55,0],[55,0],[0,-44],[0,44],[-65,-24],[65,24]];
        if(tx<-32||tx>w+32||ty<-12||ty>h+12)continue;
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
      this.markIssue(ctx,tf);
      ctx.restore();
    }
    // 仅吸附同类/同层物件与站心。小比例尺限制距离，放大后按屏幕像素细调。
    alignDrag(item,drag,tf,free){
      const kind=drag.item.kind,axes=[],others=this.plan[shelf(kind)];
      const delta=clamp(6/tf.scale,.5,5);
      const pair=kind==='platform'&&this.plan.transfers.find(t=>t.kind==='shared'&&(t.a===item.lid||t.b===item.lid));
      const refs=others.filter(b=>b!==item&&(kind==='platform'||b.floor===item.floor)&&!(pair&&(pair.a===b.lid||pair.b===b.lid)));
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
          for(const p of this.plan.platforms)if(p.floor===item.floor){
            const c=Math.cos(p.angle),s=Math.sin(p.angle),dx=item.x-p.x,dy=item.y-p.y;
            const shape=this.shape(p),lat=dy*c-dx*s;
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
      if(!this.selected||this.flow||this.place)return;
      const {kind,i}=this.selected,p=at(this.plan,this.selected);
      if(!p||!['platform','exit','decor','facility'].includes(kind))return;
      const floor=p.floor??0,z=floor*GAP;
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
            if(Math.hypot(end[0]-x,end[1]-y)>28)handle(...end,d,'↻');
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
        Math.round(p.x)+' , '+Math.round(p.y)+' m';
      const u=clamp(drag.tip.x,53,w-53),v=clamp(drag.tip.y<56?drag.tip.y+37:drag.tip.y-36,14,h-14);
      paint(()=>{rect(ctx,u-47,v-12,94,24,8,paper,color,1);label(ctx,title,u,v,ink,12);});
    }
    markIssue(ctx,tf){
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
    drawFlow(ctx,t,point){
      const motion=CM.Settings?.reducedMotion?.()?0:t;
      let trace=0;
      for(const path of this.report.animation||this.report.paths||[]){
        if(!path.flow||path.points.length<2)continue;
        const pts=path.points.map(v=>point(v,v.floor)),lens=[0];
        for(let i=1;i<pts.length;i++)lens.push(lens[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
        const total=lens[lens.length-1];if(total<1)continue;
        const color=path.ratio>=1?C.heavy:C[path.kind];
        const shown=j=>this.level===null||path.points[j-1].floor===this.level&&path.points[j].floor===this.level;
        ctx.globalAlpha=clamp(path.flow/2600,.085,.53);
        if(this.level===null)stroke(ctx,pts,color,2.6);
        else for(let j=1;j<pts.length;j++)if(shown(j))stroke(ctx,[pts[j-1],pts[j]],color,2.6);
        ctx.globalAlpha=1;
        const n=clamp(Math.ceil(path.flow/500),1,16),phase=++trace*.618;
        const end=lens[path.queueIndex]??0,start=Math.max(0,end-4*n);
        const pause=path.queue&&end>start?total*clamp(path.queue*.2,0,1.2):0;
        for(let i=0;i<n;i++){
          const progress=mod(i/n+phase+motion*.00021/(1+pause/total),1);
          if(n===1&&progress>Math.max(.12,path.flow/500))continue;
          const elapsed=progress*(total+pause);
          const d=elapsed<=start?elapsed:elapsed>=end+pause?elapsed-pause:start+(elapsed-start)*(end-start)/(end+pause-start);
          let k=1;while(k<pts.length-1&&lens[k]<d)k++;
          if(!shown(k))continue;
          const v=(d-lens[k-1])/(lens[k]-lens[k-1]||1),a=pts[k-1],b=pts[k];
          dot(ctx,a[0]+(b[0]-a[0])*v,a[1]+(b[1]-a[1])*v,3,color,'#fff',.7);
        }
      }
    }
    install(){
      const on=(el,k,fn,opts)=>{el?.addEventListener(k,fn,opts);this.cleanup.push(()=>el?.removeEventListener(k,fn,opts));};
      const cv=this.canvas;
      on(this.body,'scroll',()=>this.scrollCue(),{passive:true});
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
          this.scrollCue();
        });
        ro.observe(this.stage);ro.observe(this.body);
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
      on(cv,'pointerleave',e=>{if(this.touches.has(e.pointerId)&&!cv.hasPointerCapture?.(e.pointerId))this.interrupt();});
      on(cv,'contextmenu',e=>e.preventDefault());
      on(window,'blur',()=>this.interrupt());on(document,'visibilitychange',()=>{if(document.hidden)this.interrupt();else this.draw();});
      on(this.root,'keydown',e=>{
        e.stopPropagation();if(e.isComposing||e.keyCode===229)return;
        if(e.key==='Escape'){e.preventDefault();if(!e.repeat)this.back();return;}
        if(!this.modal&&(e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();if(!this.applyBtn.disabled&&!e.repeat)this.apply();return;}
        if(e.key==='Tab'){
          const nav=[...(this.modal||this.root).querySelectorAll('button:not(:disabled),input,select')].filter(b=>b.offsetWidth&&b.offsetHeight);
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
        const pad=touch&&!k.badge?4:0;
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
      if(!this.touches.size&&this.shown?.view===this.view)Object.assign(this,this.shown);
      e.preventDefault();const p=this.pos(e);this.touches.set(e.pointerId,p);
      try{this.canvas.setPointerCapture(e.pointerId);}catch{}
      if(this.touches.size>1){
        this.restoreDrag();this.lastTap=null;
        this.drag={pinch:this.pinch()};return;
      }
      // 与主地图一致，左键 / 单指拖空白处平移，右键或 Alt+左键旋转。指南针给触控设备保留俯仰操作。
      const compass=this.view==='3d'&&this.h>=110&&Math.hypot(p.x-this.w+24,p.y-this.h+25)<21;
      const orbit=this.view==='3d'&&(e.button===2||e.button===0&&(e.altKey||compass));
      const pan=orbit||e.shiftKey||e.button!==0,item=this.place||pan?null:this.pick(p,e.pointerType==='touch');
      const current=item&&this.selected?.kind===item.kind&&this.selected.i===item.i;
      const active=item&&!item.badge&&item.kind===this.tab&&(this.view!=='3d'||current)&&
        (this.view==='section'?['platform','decor'].includes(item.kind):['platform','exit','facility','decor'].includes(item.kind));
      this.drag={start:p,tx:this.tx,ty:this.ty,yaw:this.yaw,pitch:this.pitch,pan,item,active,orbit,compass:compass&&e.button===0};
    }
    move(e){
      const old=this.touches.get(e.pointerId),drag=this.drag;
      if(!old||!drag)return;
      const v=this.pos(e);this.touches.set(e.pointerId,v);
      if(drag.pinch){
        const q=this.pinch(),b=drag.pinch;drag.pinch=q;
        const turn=mod(q.a-b.a+PI,TAU)-PI;
        this.tx+=q.x-b.x;this.ty+=q.y-b.y;
        this.zoomAt(q.d/b.d,q.x,q.y,Math.abs(turn)<.65&&Math.min(b.d,q.d)>18?turn:0);return;
      }
      const dx=v.x-drag.start.x,dy=v.y-drag.start.y;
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
        const origin=at(drag.before.plan,a),z=(origin.floor||0)*GAP;
        const [u,w]=this.plane(v,tf,z),[u0,w0]=this.plane(drag.start,tf,z);
        if(this.view==='section'){
          const desired=origin.floor-dy/tf.gap;
          drag.floor=(a.kind==='decor'?decorFloors(this.plan):this.platformLevels(item)).reduce((best,f)=>Math.abs(f-desired)<Math.abs(best-desired)?f:best,origin.floor);
          this.notify(tr('松开移至 ','Release to move to ')+floorName(this.D,drag.floor));
        }else if(a.handle&&a.handle!=='move'){
          const target=Math.atan2(w-item.y,u-item.x);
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
        if(drag.compass){this.yaw=0;this.pitch=HOME;this.draw();return;}
        if(drag.pan||v.x<0||v.x>this.w||v.y<0||v.y>this.h)return;
        if(this.place){this.lastTap=null;this.put(v);}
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
          if(drag.item)this.select(pick(drag.item.kind,drag.item.i));
        }
      }else if(drag.before){
        if(drag.floor!=null){
          if(drag.item.kind==='decor'){at(this.plan,drag.item).floor=drag.floor;this.decorLevel=drag.floor;if(this.level!=null)this.level=drag.floor;}
          else this.moveFloor(this.plan,at(this.plan,drag.item),drag.floor);
        }
        this.manualMove=drag.floor==null;
        this.commit(drag.before);this.manualMove=false;
        if(drag.floor!=null)this.notify(floorName(this.D,drag.floor));
      }
    }
    put(q){
      const tf=this.transform(),place=this.place,p=this.plan;
      const a=place.move?at(p,this.selected):null,kind=place.kind,exit=place.move?this.selected?.kind==='exit':kind==='exit';
      const [u,v]=this.plane(q,tf,(a?.floor??place.floor??0)*GAP),x=2*Math.round(u/2),y=2*Math.round(v/2);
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
      if(this.h>=176)this.notify(tr('已放置，可以继续拖动','Placed. Drag to adjust.'));
    }
    restoreDrag(){
      if(!this.drag?.before)return;
      Object.assign(this,this.drag.before);this.drag.before=null;
      this.tip.className='sts-tip';
      // 临时图纸已替换。刷新控件以解除对旧站台、设施的引用，避免随后点按失效。
      this.refresh();
    }
    interrupt(){
      this.restoreDrag();this.drag=null;
      const ids=[...this.touches.keys()];this.touches.clear();
      for(const id of ids)try{if(this.canvas.hasPointerCapture?.(id))this.canvas.releasePointerCapture(id);}catch{}
      this.draw();
    }
  }
  function chooseStep(s){for(const v of [2,5,10,20,50,100,200])if(v*s>=22)return v;return 250;}
  let current=null;
  CM.StationStudio={
    active:()=>!!current,
    open(ui,sid,tab='platform'){
      const g=ui.g(),st=(g?.draft?.net||g?.net)?.stations?.[sid];
      if(!st||st.v||st.portal||current)return;
      if(g.jumping||g.pending||g.draft?.liveSnap){ui.toast(tr('请等待结算或拖动结束','Finish the current action first'),'info');return;}
      try{current=new Studio(ui,sid,tab);current.open();}
      catch(e){current?.close();console.error(e);ui.toast(tr('车站设计器无法打开','Unable to open designer'),'bad');}
    }
  };
})(window.CM);
