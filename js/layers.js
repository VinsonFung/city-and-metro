'use strict';
// 左下角小面板。一次只看一张图，更多图层沿用同一个窗口。
(function (CM) {
  const P=CM.UI.prototype, list=CM.UI.LAYERS, h=CM.U.h, icon=CM.icon, S=CM.Settings;
  const root=document.documentElement, en=()=>CM.I18n?.get()==='en', t=(a,b)=>en()?b:a;
  const extra=[
    ['land','土地用途','Land use','building','#987444','住宅、商业、工业和公共用地'],
    ['build','建设条件','Site conditions','hammer','#b55330','按建设方式查看地形与限制'],
    ['mode','交通方式','Travel modes','bus','#167c97','各片区的主要出行方式和占比'],
    ['reach','通勤可达性','Travel time','timer','#118c79','从选定位置出发的通勤范围'],
    ['section','区间客流','Section load','pulse','#c43e4c','各区间的客流和运力负荷'],
    ['transfer','换乘分析','Transfers','merge','#7754c4','换乘压力和衔接情况'],
    ['forecast','建设预测','Plan comparison','expand','#1476c9','对照现状与建设草案'],
    ['profit','线路经营','Line finances','wallet','#127d5b','线路的估算月收支']
  ];
  for(const [id,name,english,ico,color,desc] of extra){
    list.push({id,name,icon:ico,color,desc,custom:true});
    if(CM.I18N_EN)CM.I18N_EN[name]=english;
  }
  const byId=new Map(list.map(l=>[l.id,l]));
  // 保留简体原文给本地化模块。繁体界面打开的图层切到英文时也能重新翻译。
  const name=id=>byId.get(id)?.name||'';
  const btn=(cls,label,fn,...kids)=>h('button',{type:'button',class:'ly-'+cls,'aria-label':label,onclick:fn},kids.length?kids:label);
  const note=text=>h('div',{class:'ly-note'},text);
  function mark(b,on){b.classList.toggle('on',!!on); b.setAttribute('aria-pressed',String(!!on)); return b;}
  function change(ui,patch){
    Object.assign(ui.R.layerOpt,patch);
    ui.R.heatKey='';
    ui.renderDock(true);
  }
  const compact=ui=>!!ui.compact?.()||root.classList.contains('map-compact');
  // 保留常用图标和教程定位，第二页用短名称，完整名称供提示和读屏使用。
  const quickRows=[
    ['城市','City','pop','jobs','fac','dev'],
    ['交通','Transport','cong','flow','mshare','bgt'],
    ['地铁','Metro','cover','station','gap','tod']
  ];
  const moreRows=[['用地','Land','land','建设','Sites','build'],['出行','Trips','mode','通勤','Time','reach'],
    ['区间','Loads','section','换乘','Links','transfer'],['预测','Plans','forecast','收支','Profit','profit']];
  function layerButton(ui,id,short){
    const l=byId.get(id),label=name(id);
    const b=h('button',{type:'button',class:'lp-btn','data-layer':id,'aria-label':label,'data-tip':en()?label:label+' · '+l.desc,
      style:{'--lc':l.color},onclick:()=>{ui.setLayer(ui.layer===id?'none':id);ui.toggleLayerPanel(false);}},icon(l.icon,short?17:undefined),short||null);
    ui.dockBtns[id]=mark(b,ui.layer===id);return b;
  }
  const nativeToggle=P.toggleLayerPanel, nativeChoose=P.setLayer, nativeLegend=P.legend;
  const nativeDock=P.renderDock, nativeTick=P.tick, nativeHUD=P.showHUD, nativeAttach=P.attachGame;
  P.toggleLayerPanel=function(open){
    if(!this.layerPanelOpen())this._lyMore=false;
    nativeToggle.call(this,open);
    root.classList.toggle('cm-layers-open',this.layerPanelOpen());
    if(this.layerPanelOpen()){
      this.placeLayerPanel();
      requestAnimationFrame(()=>{if(this.layerPanelOpen())this.placeLayerPanel();});
    }
  };
  P.renderLayerPanel=function(){
    const ui=this,p=ui.layerPanel,more=!!ui._lyMore;
    ui.dockBtns={};
    const parts=[],row=(c,e)=>h('div',{class:'lp-row',role:'group','aria-label':t(c,e)});
    function add(r){if(parts.length)parts.push(h('i',{class:'lp-sep'}));parts.push(r);}
    if(more){
      for(const [c,e,id,c2,e2,id2] of moreRows){
        const group=h('div',{class:'lp-row'});
        group.append(layerButton(ui,id,t(c,e)),layerButton(ui,id2,t(c2,e2)));add(group);
      }
    }else{
      for(const [c,e,...ids] of quickRows){
        const group=row(c,e);
        for(const id of ids)group.append(layerButton(ui,id));
        add(group);
      }
      const extra=row('小工具','Tools'),T=ui.tools;
      const opt=(ico,label,on,fn,act)=>extra.append(h('button',{type:'button',class:'lp-btn opt'+(on?' on':''),role:'switch',
        'aria-checked':String(!!on),'data-act':act,'aria-label':label,'data-tip':label,
        onclick:()=>{fn();if(ui.layerPanelOpen())ui.renderLayerPanel();}},icon(ico)));
      opt('graticule',t('网格','Grid'),CM.Grid.on(),()=>ui.toggleGrid(),'view.grid');
      opt('ruler',t('测距','Measure'),T?.tool==='measure',()=>{T.setTool(T.tool==='measure'?'select':'measure');ui.toggleLayerPanel(false);},'tool.measure');
      opt('lineTag',t('线路标注','Line labels'),S.get('lineTags'),()=>S.set('lineTags',!S.get('lineTags')));
      opt('flag',t('发展标记','Goal pins'),S.get('taskPins'),()=>S.set('taskPins',!S.get('taskPins')));
      add(extra);
    }
    const label=more?t('返回','Back'):t('更多图层','More layers');
    const next=btn('more',label,()=>{
      const keyboard=p.matches(':focus-within')&&next.matches(':focus-visible');
      ui._lyMore=!more;ui.renderLayerPanel();
      if(keyboard)p.querySelector('.lp-btn').focus({preventScroll:true});
    },more&&icon('back',13),label,!more&&icon('arrowR',13));
    p.dataset.tab='quick';p.classList.toggle('lp-more',more);
    p.replaceChildren(...parts,next);p.scrollTop=0;ui.placeLayerPanel();
    const step=ui.g()?.tutorial?.stepId;
    if(!more&&(step==='flow'||step==='look'||step==='gapview'))ui.dockBtns[step==='flow'?'station':'gap'].scrollIntoView({block:'nearest'});
  }
  P.placeLayerPanel=function(){
    const p=this.layerPanel;if(!this.layerPanelOpen())return;
    const v=this.viewport?.()||{top:0,left:0,right:innerWidth,bottom:innerHeight};
    const small=compact(this),z=parseFloat(getComputedStyle(p).zoom)||1;
    const low=Math.max(v.top+6,this.top.getBoundingClientRect().bottom+6);
    let bottom=Math.min(v.bottom-6,this.toolbar.getBoundingClientRect().top-7);
    if(this.bstack?.offsetHeight&&!this.bstack.classList.contains('hidden'))bottom=Math.min(bottom,this.bstack.getBoundingClientRect().top-5);
    if(bottom-low<118)bottom=Math.min(v.bottom-6,this.toolbar.getBoundingClientRect().top-7);
    const space=Math.max(86,bottom-low);
    const anchor=this.layerBtn.getBoundingClientRect(),x=Math.max(v.left+7,anchor.right+9);
    const w=Math.min((small?198:175)*z,v.right-x-5),left=Math.min(x,v.right-w-5);
    Object.assign(p.style,{width:w/z+'px',maxHeight:space/z+'px',left:left/z+'px',bottom:'auto',right:'auto'});
    // 下缘靠近工具栏，旋屏时无需依赖上一帧面板高度。
    if(small||anchor.top+p.offsetHeight*z>=bottom){p.style.top='auto';p.style.bottom=(innerHeight-bottom)/z+'px';}
    else p.style.top=Math.max(low,anchor.top)/z+'px';
  };
  // 点地图收起面板时截断这一次按下，避免顺手误放车站或折点。
  window.addEventListener('pointerdown',e=>{
    const ui=CM.ui;
    if(ui?.layerPanelOpen?.()&&e.target===ui.R.cv){ui.toggleLayerPanel(false);e.stopImmediatePropagation();e.preventDefault();}
  },true);
  window.addEventListener('resize',()=>{const ui=CM.ui;if(ui?.layerPanelOpen())ui.placeLayerPanel();});
  CM.I18n?.on?.(()=>{const ui=CM.ui;if(ui?.layerPanelOpen())ui.renderLayerPanel();});
  function forecast(ui,box){
    const g=ui.g(),o=ui.R.layerOpt,d=g.draft;
    if(!d){box.append(note(t('先建站或绘线，保留草案即可查看预测。','Start a draft to preview changes.')));return;}
    const el=h('select',{'aria-label':t('预测内容','Forecast'),'data-ly':'forecastMetric',
      onchange:()=>change(ui,{forecastMetric:el.value})},
      [['cover','步行覆盖','Coverage'],['flow','车站客流','Ridership'],['load','区间客流','Load'],
       ['cong','道路拥堵','Traffic'],['growth','发展潜力','Growth']].map(([v,c,e])=>h('option',{value:v},t(c,e))));
    el.value=o.forecastMetric||'cover';
    box.append(h('label',{class:'ly-select'},t('查看','Show'),el),note(t('左边是现在，右边是建成后。','Current on the left, planned on the right.')));
    if(!['cong','flow','load'].includes(o.forecastMetric))return;
    const state=d.pred?.state,blocked=g.draftEval().conflicts.length>0;
    if(blocked)box.append(note(t('先处理草案中的建设冲突。','Resolve construction conflicts first.')));
    else if(state==='running')box.append(note(t('正在计算建设预测…','Calculating forecast…')));
    else if(state==='same')box.append(note(t('草案未改变运营线网，预计客流不变。','No change to active service.')));
    else if(state!=='done'){
      if(d.pred?.msg||d.pred?.reason)box.append(note(d.pred.msg||d.pred.reason));
      box.append(btn('save',t('计算建设预测','Run forecast'),()=>{if(g.draft===d){
        if(g.pending||g.jumping||g.model.refreshing||g._settlementTrafficNeedsRebuild)return ui.toast(t('交通数据正在更新，稍后再试','Traffic is updating. Please try again.'),'info');
        if(!g.draftEval().conflicts.length&&d.pred?.state!=='running')g.requestPrediction();ui.renderDock();
      }}));
    }
  }
  function details(data){
    if(!data)return null;
    if(typeof data==='string')return note(data);
    const block=h('div',{class:'ly-stats'});
    if(data.title)block.append(h('b',null,data.title));
    for(const [k,v] of data.rows||[])block.append(h('div',null,h('span',null,k),h('strong',null,String(v))));
    if(data.note)block.append(note(data.note));
    return block;
  }
  P.legend=function(id){
    const l=byId.get(id);
    const box=l.custom?h('div',{class:'legend'}):nativeLegend.call(this,id);
    const pos=this._lyPoint;
    if(id==='forecast'){forecast(this,box);if(!this.g().draft)return box;}
    if(pos||id==='forecast'||['section','transfer','profit'].includes(id)){
      const data=pos?CM.Analysis.inspect(this.R,pos.x,pos.y):CM.Analysis.summary(this.R);
      if(data&&(pos||id==='forecast'||!data.rows?.length)){
        const panel=details(data);
        if(pos)panel.append(btn('reset',t('清除选点','Clear point'),()=>{this._lyPoint=null;change(this,{origin:null});}));
        box.append(panel);
      }
    }
    if(!l.custom)return box;
    const data=CM.Analysis.legend(this.R);
    if(data){
      const key=h('div',{class:'ly-key'});
      data.labels.forEach((label,i)=>key.append(h('div',{class:'li'},h('span',{class:'dot',style:{background:data.colors[i]}}),label)));
      box.append(key);
      if(data.note)box.append(note(data.note));
    }
    return box;
  };

  function fold(ui,shut) {
    ui._lyFold=shut;
    const card=ui.legendCard,el=card.querySelector('.ly-fold');
    card.classList.toggle('ly-closed',shut);
    root.classList.toggle('cm-legend-expanded',!shut&&ui.layer!=='none');
    if(el){
      el.setAttribute('aria-expanded',String(!shut));
      el.setAttribute('aria-label',(shut?t('展开图例','Expand key'):t('收起图例','Collapse key'))+' · '+name(ui.layer));
    }
    ui.placeFeed?.();ui.queueLayout?.();
  }
  function liveKey(ui){
    const g=ui.g(),d=g?.draft;
    if(!g)return '';
    return [ui.layer,g.ym(),d?.ver,d?.pred?.state,g.model?.dailyStale,g.model?.dayType,g.model?.cycles,['flow','section','transfer'].includes(ui.layer)?Math.floor(g.clock.minute/5):''].join('/');
  }
  P.renderDock=function(keepFocus){
    const card=this.legendCard,o=this.R.layerOpt;
    const focus=card.contains(document.activeElement)?document.activeElement.dataset.ly:null;
    const body=card.querySelector('.lc-body'),scroll=card.dataset.layer===this.layer?body?.scrollTop:0;
    o.colorblind=!!S.get('colorBlind');
    if(this.layer==='build')o.segType=this.tools?.buildType||'underground';
    nativeDock.call(this,keepFocus);
    const open=this.layer!=='none'&&!!this.g();
    root.classList.toggle('cm-layer-active',open);
    if(!open){root.classList.remove('cm-legend-expanded');return;}
    card.dataset.layer=this.layer;
    const head=card.querySelector('.lc-head'),badge=head.querySelector('.lc-badge'),close=head.querySelector('.iconbtn');
    const colors=Array.from(card.querySelectorAll('.li .dot,.li .swatch')).map(n=>n.style.backgroundColor||n.style.borderColor).filter(Boolean);
    const grad=card.querySelector('.legend .bar')?.style.background||(colors.length>1?'linear-gradient(to right,'+colors.join(',')+')':byId.get(this.layer).color);
    const foldBtn=btn('fold',name(this.layer),()=>{
      const closed=!this._lyFold;
      fold(this,closed);
      if(!closed)this.renderDock();
    },badge,h('span',{class:'ly-label'},h('b',null,name(this.layer)),h('i',{style:{background:grad}})),
      icon('chev',15));
    close.setAttribute('aria-label',t('关闭图层','Clear layers'));
    head.replaceChildren(foldBtn,close);
    this._lyKey=liveKey(this);this._lySource=this.g().compiled;
    fold(this,this._lyFold??compact(this));
    card.querySelector('.lc-body').scrollTop=scroll||0;
    if(focus)Array.from(card.querySelectorAll('[data-ly]')).find(el=>el.dataset.ly===focus)?.focus({preventScroll:true});
  };
  P.setLayer=function(id){
    if(id==='commute')id='flow';
    if(!byId.has(id))id='none';
    const o=this.R.layerOpt;
    if(this.layer!==id){
      this._lyPoint=null;this._lyFold=compact(this);
      o.origin=null;
    }
    nativeChoose.call(this,id);
  };
  P.mapAnalysisTap=function(sx,sy){
    const id=this.layer,R=this.R,g=this.g();
    if(!g||!CM.Analysis||(!byId.get(id)?.custom&&id!=='flow')||id==='forecast'||this.layerPanelOpen()||this.blocking())return false;
    if(!['reach','transfer','section','profit'].includes(id)&&(R.pickStation(sx,sy)||R.pickSegment(sx,sy)))return false;
    const q=R.unproject(sx,sy);
    if(!(q.x>=0&&q.y>=0&&q.x<g.city.W&&q.y<g.city.H))return false;
    const o=R.layerOpt,prev=o.origin;
    if(['reach','flow','transfer'].includes(id))o.origin=q;
    if(!CM.Analysis.inspect(R,q.x,q.y)){o.origin=prev;return false;}
    this._lyPoint=q;this._lyFold=false;change(this,{});
    this.legendCard.querySelector('.lc-body').scrollTop=0;
    return true;
  };
  P.attachGame=function(g){
    this._lyPoint=null;this._lyFold=compact(this);
    Object.assign(this.R.layerOpt,{origin:null,segType:'underground',forecastMetric:'cover',forecastView:'split',split:.5});
    nativeAttach.call(this,g);
  };
  P.showHUD=function(on){
    if(!on){
      root.classList.remove('cm-layers-open','cm-layer-active','cm-legend-expanded');
      if(this.layerPanelOpen())this.toggleLayerPanel(false);
    }
    return nativeHUD.call(this,on);
  };
  P.tick=function(dt,force){
    const result=nativeTick.call(this,dt,force);
    const g=this.g(),l=byId.get(this.layer);
    if(!g||!l||this.layerPanelOpen()||this.legendCard.classList.contains('hidden'))return result;
    const ts=performance.now();
    if(!force&&ts-(this._lyRefresh||0)<500)return result;
    this._lyRefresh=ts;
    const card=this.legendCard;
    if(l.id==='build'&&this.tools?.buildType&&this.R.layerOpt.segType!==this.tools.buildType){
      this.R.layerOpt.segType=this.tools.buildType;this.R.heatKey='';
    }
    if(compact(this)&&!this._lyFold&&((this.tools?.tool!=='select'&&this._lyTool!==this.tools?.tool)||!this.right.classList.contains('closed')&&this.right.dataset.stage!=='0'))fold(this,true);
    this._lyTool=this.tools?.tool;
    if(this._lyFold||this.blocking())return result;
    if((l.custom||l.id==='flow')&&(this._lyKey!==liveKey(this)||g.compiled!==this._lySource)
      &&!card.matches(':active')&&!card.querySelector('select:focus'))this.renderDock();
    return result;
  };
})(window.CM);
