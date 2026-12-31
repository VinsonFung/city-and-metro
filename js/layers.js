'use strict';
// 左下角单页面板。一次只看一张图。
(function (CM) {
  const P=CM.UI.prototype, list=CM.UI.LAYERS, h=CM.U.h, icon=CM.icon, S=CM.Settings;
  const root=document.documentElement, en=()=>CM.I18n?.get()==='en', t=(a,b)=>en()?b:a;
  const byId=new Map(list.map(l=>[l.id,l]));
  byId.set('forecast',CM.UI.DRAFT_LAYER);
  if(CM.I18N_EN)CM.I18N_EN['建设预测']='Plan comparison';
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
  // 保持原来的图标顺序、教程定位和读屏名称。
  const quickRows=[
    ['城市','City','pop','jobs','fac','dev'],
    ['交通','Transport','cong','flow','mshare','bgt'],
    ['地铁','Metro','cover','station','gap','tod']
  ];
  function layerButton(ui,id){
    const l=byId.get(id),label=name(id);
    const b=h('button',{type:'button',class:'lp-btn','data-layer':id,'aria-label':label,'data-tip':en()?label:label+' · '+l.desc,
      style:{'--lc':l.color},onclick:()=>{ui.setLayer(ui.layer===id?'none':id);ui.toggleLayerPanel(false);}},icon(l.icon));
    ui.dockBtns[id]=mark(b,ui.layer===id);return b;
  }
  const nativeToggle=P.toggleLayerPanel, nativeChoose=P.setLayer, nativeLegend=P.legend;
  const nativeDock=P.renderDock, nativeTick=P.tick, nativeHUD=P.showHUD, nativeAttach=P.attachGame;
  P.toggleLayerPanel=function(open){
    nativeToggle.call(this,open);
    root.classList.toggle('cm-layers-open',this.layerPanelOpen());
    if(this.layerPanelOpen()){
      this.placeLayerPanel();
      requestAnimationFrame(()=>{if(this.layerPanelOpen())this.placeLayerPanel();});
    }
  };
  P.renderLayerPanel=function(){
    const ui=this,p=ui.layerPanel;
    ui.dockBtns={};
    const parts=[],row=(c,e)=>h('div',{class:'lp-row',role:'group','aria-label':t(c,e)});
    function add(r){if(parts.length)parts.push(h('i',{class:'lp-sep'}));parts.push(r);}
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
    p.dataset.tab='quick';
    p.replaceChildren(...parts);p.scrollTop=0;ui.placeLayerPanel();
    const step=ui.g()?.tutorial?.stepId;
    if(step==='flow'||step==='look'||step==='gapview')ui.dockBtns[step==='flow'?'station':'gap'].scrollIntoView({block:'nearest'});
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
    const box=id==='forecast'?h('div',{class:'legend'}):nativeLegend.call(this,id);
    const pos=this._lyPoint;
    if(id==='forecast'){forecast(this,box);if(!this.g().draft)return box;}
    if(pos||id==='forecast'){
      const data=pos?CM.Analysis.inspect(this.R,pos.x,pos.y):CM.Analysis.summary(this.R);
      if(data&&(pos||id==='forecast'||!data.rows?.length)){
        const panel=details(data);
        if(pos)panel.append(btn('reset',t('清除选点','Clear point'),()=>{this._lyPoint=null;change(this,{origin:null});}));
        box.append(panel);
      }
    }
    if(id!=='forecast')return box;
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
    return [ui.layer,g.ym(),d?.ver,d?.pred?.state,g.model?.dailyStale,g.model?.dayType,g.model?.cycles,ui.layer==='flow'?Math.floor(g.clock.minute/5):''].join('/');
  }
  P.renderDock=function(keepFocus){
    const card=this.legendCard,o=this.R.layerOpt;
    const focus=card.contains(document.activeElement)?document.activeElement.dataset.ly:null;
    const body=card.querySelector('.lc-body'),scroll=card.dataset.layer===this.layer?body?.scrollTop:0;
    o.colorblind=!!S.get('colorBlind');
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
  P.setLayer=function(id, day){
    if(id==='commute')id='flow';
    if(!byId.has(id)||(id==='forecast'&&!this.g()?.draft))id='none';
    if(this.layer!==id){
      this._lyPoint=null;this._lyFold=compact(this);
    }
    nativeChoose.call(this,id,day);
  };
  P.mapAnalysisTap=function(sx,sy){
    const id=this.layer,R=this.R,g=this.g();
    if(!g||!CM.Analysis||id!=='flow'||this.layerPanelOpen()||this.blocking())return false;
    if(R.pickStation(sx,sy)||R.pickSegment(sx,sy))return false;
    const q=R.unproject(sx,sy);
    if(!(q.x>=0&&q.y>=0&&q.x<g.city.W&&q.y<g.city.H))return false;
    const o=R.layerOpt,prev=o.origin;
    o.origin=q;
    if(!CM.Analysis.inspect(R,q.x,q.y)){o.origin=prev;return false;}
    this._lyPoint=q;this._lyFold=false;change(this,{});
    this.legendCard.querySelector('.lc-body').scrollTop=0;
    return true;
  };
  P.attachGame=function(g){
    this._lyPoint=null;this._lyFold=compact(this);
    Object.assign(this.R.layerOpt,{origin:null,gapDt:'wd',forecastMetric:'cover',forecastView:'split',split:.5});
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
    if(l.id==='forecast'&&!g.draft){this.setLayer('none');return result;}
    if(compact(this)&&!this._lyFold&&((this.tools?.tool!=='select'&&this._lyTool!==this.tools?.tool)||!this.right.classList.contains('closed')&&this.right.dataset.stage!=='0'))fold(this,true);
    this._lyTool=this.tools?.tool;
    if(this._lyFold||this.blocking())return result;
    if((l.id==='forecast'||l.id==='flow')&&(this._lyKey!==liveKey(this)||g.compiled!==this._lySource)
      &&!card.matches(':active')&&!card.querySelector('select:focus'))this.renderDock();
    return result;
  };
})(window.CM);
