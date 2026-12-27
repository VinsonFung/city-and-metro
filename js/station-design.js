'use strict';
// 设计图采用站心相对米制坐标。只有玩家保存设计时才写入 design，普通站沿用原规则。
(function(CM) {
  const D=CM.StationDesign={}, M=CM.Metro, CFG=CM.CFG;
  const sizes=['S','M','L','XL'], forms=['island','side','spanish'], levels=[-4,-3,-2,0,1,2,3];
  const kinds=['stairs','escalator','lift','gate','shop','screen','hall'];
  const fixed=x=>Math.round(x*1000)/1000;
  const wrap=(v,m)=>((v%m)+m)%m;
  const roundAngle=(a,period=Math.PI)=>{const v=Math.round(wrap(a,period)*1e4)/1e4;return v>=period?0:v;};
  const copy=M.clone;
  const pos=(p,along,across=0)=>({
    x:fixed(p.x+Math.cos(p.angle)*along-Math.sin(p.angle)*across),
    y:fixed(p.y+Math.sin(p.angle)*along+Math.cos(p.angle)*across)
  });
  D.label=f=>f===0?'地面':f<0?'B'+(-f):'L'+f;
  D.type=f=>f<0?'underground':f>0?'elevated':'surface';
  D.platform=(st,lid)=>lid!=null && st?.design?.platforms?.find?.(p=>p?.lid===lid) || null;
  D.width=(st,lid)=>D.platform(st,lid)?.width;
  D.flip=(st,lid)=>!!(lid && st?.xp?.[1]===lid && st.design?.transfers?.some(t=>t.kind==='shared' && t.flip));
  D.name=(net,lid)=>net?.lines?.[lid]?.name || '预留站台';
  D.color=(net,lid)=>net?.lines?.[lid]?.color || '#74859a';
  // 配线跟随线路，装修跟随车站。旧设计省略全部可选字段，普通站不增加运营成本。
  const tr=(cn,en)=>CM.I18n?.get?.()==='en'?en:cn;
  const tracks=['normal','passing','tail','pocket'];
  const trackNames=[['普通双线','Double track'],['双岛四线越行','Passing tracks'],['站后折返','Tail tracks'],['站中折返','Pocket track']];
  const palettes={
    classic:['#c3ccd6','#788897','#586b80'],
    porcelain:['#f3f3ec','#d3e4ee','#638597'],
    timber:['#dfc19b','#9f6344','#704834'],
    industrial:['#8e9cad','#465260','#273747'],
    garden:['#c7d9bb','#548c70','#325c51']
  };
  const accents={line:null,jade:'#109788',blue:'#297cca',amber:'#de8a19',rose:'#ce526f'};
  const lights={auto:'#fff5d6',warm:'#ffca83',cool:'#bce6ff'};
  const ornaments={
    bench:['长椅','Bench',.00045],plant:['花箱','Planter',.00035],clock:['站钟','Clock',.0008],
    sign:['导向牌','Sign',.0005],art:['雕塑','Sculpture',.0025],lamp:['立灯','Lamp',.00055]
  };
  const own=(o,k)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(o,k);
  const styleFields={theme:palettes,light:lights,accent:accents};
  const defaultStyle={theme:'classic',light:'auto',accent:'line'};
  D.style=plan=>{
    const style={...defaultStyle};
    for(const k in styleFields)if(own(styleFields[k],plan?.style?.[k]))style[k]=plan.style[k];
    return style;
  };
  D.palette=(plan,lineColor)=>{
    const {theme,light,accent}=D.style(plan);
    const [base,roof,trim]=palettes[theme];
    return {base,roof,trim,accent:accents[accent]||(/^#[\da-f]{6}$/i.test(lineColor)?lineColor:'#327db2'),light:lights[light]};
  };
  D.decorName=k=>own(ornaments,k)?tr(ornaments[k][0],ornaments[k][1]):tr('装饰','Decoration');
  D.track=(st,lid)=>D.platform(st,lid)?.track||'normal';
  D.turnSeconds=k=>k==='tail'?90:k==='pocket'?105:CFG.metro.turnaround;
  D.trackLength=q=>q?.track==='passing'?62:q?.track==='tail'||q?.track==='pocket'?
    (q.track==='tail'?130:110)+40*Math.max(0,M.PL_LIST.indexOf(q.pl)):0;
  const extension=(q,angle)=>q.track==='tail'||q.track==='pocket'?{track:q.track,end:(q.end===-1?-1:1)*(Math.cos(angle-q.angle)<0?-1:1)}:q.track==='passing'?{track:q.track}:{};
  const trackAllowed=(net,lid)=>!lid||!['mono','apm','cable','ferry'].includes(M.sysId(net.lines[lid]));
  D.trackInfo=function(net,sid,q){
    const k=q.track??'normal',idx=tracks.indexOf(k);
    const name=idx<0?'—':tr(...trackNames[idx]);
    const error=idx<0?tr('无效配线','Invalid track layout'):idx>0&&!trackAllowed(net,q.lid)?tr('该线路制式不支持这类配线','Incompatible rail system'):'';
    const serving=!!(q.lid&&net.lines[q.lid]&&!error);
    if(idx<1||error)return {name,active:!error,hint:error||tr('沿用常规停站和折返时间','Standard dwell and turn time'),error,seconds:CFG.metro.turnaround};
    if(k==='passing'){
      const active=serving&&!!M.hasPassingService?.(net,sid,q.lid);
      return {name,error,active,seconds:(M.sysOf(net.lines[q.lid])?.dwell??CFG.metro.dwell)*.8,
        hint:active?tr('快车开行时走内侧正线，停靠列车走外侧，中途停站缩短 20%。','Express trains use the center tracks. Local dwell is 20% shorter.'):
        tr('预留越行线。开行跳过本站的快车后，中途停站时间缩短 20%。','Reserved. Skip this stop on an express service to reduce local dwell by 20%.')};
    }
    const active=serving&&!!M.hasTurningService?.(net,sid,q.lid),seconds=D.turnSeconds(k);
    return {name,error,active,seconds,hint:active?tr('在本站始发终到的列车折返用时 '+seconds+' 秒。','Trains terminating here turn in '+seconds+' s.'):
      tr('预留折返线。成为线路或区间车端点后，折返用时 '+seconds+' 秒。','Reserved. Services ending here will turn in '+seconds+' s.')};
  };
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function finishIssue(p,floors){
    if(p.style!==undefined){
      if(!p.style||typeof p.style!=='object'||Array.isArray(p.style))return tr('装修方案无效','Invalid station style');
      for(const k in styleFields)if(p.style[k]!==undefined&&!own(styleFields[k],p.style[k]))return tr('请检查主题、灯光和点缀色','Check the theme, lighting and accent');
    }
    if(p.decor===undefined)return '';
    if(!Array.isArray(p.decor)||p.decor.length>24)return tr('每座车站最多布置 24 件装饰','Up to 24 decorations per station');
    for(const d of p.decor){
      if(!d||!own(ornaments,d.kind)||!Number.isInteger(d.floor)||d.floor< -4||d.floor>3||
         !Number.isFinite(d.x)||!Number.isFinite(d.y)||Math.hypot(d.x,d.y)>300.01||!Number.isFinite(d.angle??0))
        return tr('装饰须放在站心 300 米以内的有效楼层','Place decorations on a valid floor within 300 m');
      if(floors&&!floors.has(d.floor))return D.label(d.floor)+tr(' 没有站台或站厅，请移动装饰',' has no platform or hall. Move the decorations.');
    }
    return '';
  }
  function finishFields(p){
    const out={},style=D.style(p);
    if(!same(style,defaultStyle))out.style=style;
    if(p?.decor?.length)out.decor=p.decor.map(d=>({kind:d.kind,x:fixed(d.x),y:fixed(d.y),floor:d.floor,angle:roundAngle(d.angle||0,2*Math.PI)}));
    return out;
  }
  function onlyStructure(p){
    const {style,decor,...rest}=p;return rest;
  }
  function setFinish(st,p){
    const f=finishFields(p);
    if(f.style||f.decor)st.finish=f;else delete st.finish;
  }
  function anchorDecor(p){
    if(!p.decor?.length)return;
    const floors=new Set([0,p.hall,...p.platforms.map(q=>q.floor)]);
    for(const d of p.decor)if(!floors.has(d.floor))d.floor=p.hall;
  }
  D.finishSummary=function(p){
    const theme=D.style(p).theme;
    const names={classic:['经典','Classic'],porcelain:['瓷白','Porcelain'],timber:['暖木','Timber'],industrial:['工业','Industrial'],garden:['花园','Garden']};
    return tr(...names[theme])+' · '+(p?.decor?.length||0)+tr(' 件装饰',' decorations');
  };
  D.summary=function(s){
    const p=s.design, name='「'+s.name+'」';
    if(!p)return name+tr('车站装修 · ','Station finish · ')+D.finishSummary(s.finish);
    const list=p.platforms.filter(q=>q.track&&q.track!=='normal').map(q=>tr(...trackNames[tracks.indexOf(q.track)]));
    return name+tr('车站结构','Station design')+' · '+p.exits.length+tr(' 个出入口',' exits')+' · '+p.facilities.length+tr(' 组设施',' fixtures')+
      (list.length?' · '+list.join('、'):'')+(p.style||p.decor?' · '+D.finishSummary(p):'');
  };
  D.issueAt=function(city,st){
    if(st.design)return verifyShape(st.design)||D.siteIssue(city,st,st.design);
    if(!st.finish)return '';
    return finishIssue(st.finish)||D.siteIssue(city,st,{exits:[],platforms:[],decor:st.finish.decor});
  };
  // 两侧的地面摆件按世界坐标平移，非地面楼层随合并后的站厅、站台校正。
  D.mergeFinish=function(A,B,merged){
    const to=merged||copy(B.finish||{}),src=A.design||A.finish;
    if(!to.style&&src?.style)to.style=copy(src.style);
    for(const d of src?.decor||[]){
      if(to.decor?.length>=24)break;
      const x=fixed(d.x+(A.x-B.x)*CFG.CELL_M),y=fixed(d.y+(A.y-B.y)*CFG.CELL_M);
      if(Math.hypot(x,y)<=300)(to.decor||=[]).push({...d,x,y});
    }
    if(merged){anchorDecor(merged);delete B.finish;}
    else setFinish(B,to);
  };
  const floorOf=(type,tier=0)=>type==='underground'?-2-Math.min(tier,2):type==='elevated'?1+Math.min(tier,2):0;
  const hallOf=floor=>floor<0?-1:0;
  const formWidth=pf=>pf==='side'?11:pf==='spanish'?14:9;
  D.changeForm=function(q,pf,st){
    if(!st?.design&&q.width===formWidth(q.pf))q.width=formWidth(pf);
    q.pf=pf;
  };
  D.isAuto=(net,sid,lid)=>{
    const s=net.stations[sid];
    return lid?s.pd?.[lid]==null:s.ax==null||!!s.axAuto;
  };
  // 尝试解除方向锁时只用本站副本计算切线，不修改草案。
  D.autoAngle=function(net,sid,q){
    if(!q.lid)return 0;
    const st=copy(net.stations[sid]), stations=Object.create(net.stations);
    stations[sid]=st;
    const trial={...net,stations};
    M.setPlatformDir(trial,sid,q.lid,null);
    M.setPlatOffset(st,q.lid,q.x/CFG.CELL_M,q.y/CFG.CELL_M);
    return roundAngle(M.platformDir(trial,sid,q.lid)??0);
  };
  const empty=(size,hall)=>({v:1,size,hall,platforms:[],exits:[],facilities:[],transfers:[]});
  const platformAt=(net,s,lid,tiers,base)=>{
    const type=M.platType(s,lid),off=s.po?.[lid] || [0,0],pf=base?.pf || M.platForm(s);
    const floor=base && D.type(base.floor)===type ? base.floor : floorOf(type,tiers?.[type]?.get(lid)||0);
    const angle=roundAngle(lid?(M.platformDir(net,s.id,lid)??0):s.ax||0);
    return {lid,floor,pl:base?.pl||M.platLen(s),pf,width:base?.width||formWidth(pf),
      x:lid?fixed(off[0]*CFG.CELL_M):base?.x||0,y:lid?fixed(off[1]*CFG.CELL_M):base?.y||0,angle,...extension(base||{},angle)};
  };
  function addFacility(plan,kind,floor,p,count=1,dir='both'){
    while(count>0 && plan.facilities.length<32){
      const f={kind,x:p.x,y:p.y,floor,dir,count:Math.min(count,8)};
      if(Math.hypot(f.x,f.y)>350)Object.assign(f,{x:0,y:0});
      plan.facilities.push(f);count-=8;p={x:p.x-12,y:p.y};
    }
  }
  function addStairs(plan,p,net){
    const k=sizes.indexOf(plan.size), n=[1,2,3,6][k];
    const {plats,half}=D.deck(net,plan,p);
    const span=Math.min(28,half-14);
    for(const [lateral] of plats){
      const count=Math.ceil(n/plats.length);
      addFacility(plan,'stairs',p.floor,pos(p,-span,lateral),count);
      addFacility(plan,'escalator',p.floor,pos(p,span,lateral),count);
      addFacility(plan,'lift',p.floor,pos(p,0,lateral),1);
    }
  }
  function rotateGates(plan,before,after){
    if(after.lid!==plan.platforms[0].lid||before.angle===after.angle)return;
    for(const f of plan.facilities)if(f.kind==='gate'&&!f.pinned){
      const v=f.count===8?5:8;
      for(const sign of [-1,1]){
        const initial=pos({x:0,y:0,angle:before.angle},19*sign,-v*sign);
        if(Math.hypot(f.x-initial.x,f.y-initial.y)<.01){
          Object.assign(f,pos({x:0,y:0,angle:after.angle},19*sign,-v*sign));
          break;
        }
      }
    }
  }
  // 自动生成的整组楼梯随站台分开或合并。玩家移动过的组保留原位置。
  D.alignAccess=function(plan,before,after,net){
    rotateGates(plan,before,after);
    if(before.floor===plan.hall||plan.platforms.filter(q=>q.floor===before.floor).length!==1)return;
    const generated=q=>{const tmp={...plan,facilities:[]};addStairs(tmp,q,net);return tmp.facilities;};
    const original=generated(before),next=generated(after);
    if(same(original,next)||plan.facilities.length+next.length-original.length>32)return;
    const matched=new Set();
    for(const f of original){
      const m=plan.facilities.find(t=>!t.pinned&&!matched.has(t)&&f.kind===t.kind&&f.floor===t.floor&&f.dir===t.dir&&f.count===t.count&&Math.hypot(f.x-t.x,f.y-t.y)<.01);
      if(!m)return;
      matched.add(m);
    }
    const index=plan.facilities.findIndex(f=>matched.has(f));
    plan.facilities=plan.facilities.filter(f=>!matched.has(f));plan.facilities.splice(index,0,...next);
  };
  // 先为每层保留一条双向通路，避免复杂枢纽耗尽总组数。
  function ensureAccess(plan,preserve=false){
    const missing=[...new Set(plan.platforms.map(p=>p.floor))].filter(floor=>floor!==plan.hall&&
      !plan.facilities.some(f=>f.floor===floor&&['stairs','lift','escalator'].includes(f.kind)));
    for(const floor of missing){
      const p=plan.platforms.find(q=>q.floor===floor);
      if(plan.facilities.length<32)addStairs(plan,p);
      else if(!preserve){
        const at=plan.facilities.map((f,i,all)=>f.kind==='shop'||f.kind==='screen'||f.kind==='hall'||
          all.some((g,j)=>i!==j&&f.floor===g.floor&& (f.kind==='gate'?g.kind==='gate':g.kind==='stairs'||g.kind==='lift'||(g.kind==='escalator'&&g.dir==='both')))).lastIndexOf(true);
        if(at>=0){plan.facilities.splice(at,1);addStairs(plan,p);}
      }
    }
  }
  D.connectHall=plan=>{
    plan.facilities=plan.facilities.filter(f=>f.pinned||(!vertical(f.kind)&&f.kind!=='screen')||
      plan.platforms.some(q=>q.floor===f.floor)&&(!vertical(f.kind)||f.floor!==plan.hall));
    ensureAccess(plan,true);
  };
  D.followHall=function(plan,initial,st,old){
    if(st.design||plan.hall!==initial.hall&&plan.hall!==hallOf(old))return;
    const hall=plan.platforms.some(q=>D.type(q.floor)===st.type)?initial.hall:hallOf(plan.platforms[0].floor);
    if(plan.hall===hall)return;
    plan.hall=hall;
    for(const f of plan.facilities)if(f.kind==='gate'||f.kind==='shop')f.floor=hall;
    anchorDecor(plan);
    D.connectHall(plan);
  };
  // 站厅和站台在同层时，无须搭乘垂直交通。
  D.auto=function(source,city,st,net){
    const plan=copy(source), a=plan.platforms[0];
    plan.facilities=[];plan.exits=[];
    const k=sizes.indexOf(plan.size);
    const gate={x:0,y:0,angle:a.angle};
    const gates=[2,4,8,16][k];
    addFacility(plan,'gate',plan.hall,pos(gate,-19,k===3?5:8),gates/2);
    addFacility(plan,'gate',plan.hall,pos(gate,19,k===3?-5:-8),gates/2);
    // 大型枢纽先给每座实体站台预留双向通路，再按余量轮流补电梯和扶梯。
    const access={...plan,facilities:[]},groups=[];
    for(const q of plan.platforms)if(q.floor!==plan.hall&&!plan.transfers.some(t=>t.kind==='shared'&&t.b===q.lid)){
      access.facilities=[];addStairs(access,q,net);
      groups.push(...access.facilities);
    }
    if(groups.length>29)groups.sort((a,b)=>['stairs','lift','escalator'].indexOf(a.kind)-['stairs','lift','escalator'].indexOf(b.kind));
    plan.facilities.push(...groups.slice(0,29));
    ensureAccess(plan);
    const n=[2,2,4,6][k],span={S:52,M:70,L:90}[a.pl];
    for(let i=0;i<n;i++){
      const sign=i%2===1?1:-1;
      let point=pos(gate,i>=4?0:span*sign,(i<2?1:-1)*sign*(i>=4?65:24));
      // 仅在新建与主动自动布置时就近取岸边可用点。手工定位的站口始终原样保留。
      if(city&&st){
        const clear=q=>!D.siteIssue(city,st,{exits:[q],platforms:[]})&&plan.exits.every(v=>Math.hypot(v.x-q.x,v.y-q.y)>8);
        if(!clear(point)){
          const a=Math.atan2(point.y,point.x), r=Math.hypot(point.x,point.y);
          let best=null, score=Infinity;
          for(const k of [1,.7,.4,.18]){
            for(let j=0;j<16;j++){
              const phi=a+j*Math.PI/8, x=fixed(k*r*Math.cos(phi)),y=fixed(k*r*Math.sin(phi));
              const d=Math.hypot(point.x-x,point.y-y);
              if(d<score&&clear({x,y})){score=d;best={x,y};}
            }
          }
          if(best)point=best;
        }
      }
      plan.exits.push({...point,angle:roundAngle(Math.atan2(point.y,point.x),Math.PI*2)});
    }
    return D.repair(net,plan,city,st);
  };
  function align(p,q){
    q.floor=p.floor;q.angle=p.angle;q.x=p.x;q.y=p.y;q.width=p.width;
    p.pf=q.pf='island';
    for(const item of [p,q]){delete item.track;delete item.end;delete item.autoAngle;}
  }
  function syncPair(plan,s) {
    const prev=plan.transfers.find(t=>t.kind==='shared');
    if(!s.xp){if(prev)plan.transfers=plan.transfers.filter(t=>t!==prev);return;}
    const [a,b]=s.xp, p=plan.platforms.find(x=>x.lid===a),q=plan.platforms.find(x=>x.lid===b);
    if(!p||!q)return;
    align(p,q);
    if(!s.design)p.width=q.width=formWidth('island');
    if(prev?.a===a && prev.b===b)return;
    plan.transfers=plan.transfers.filter(t=>t.kind!=='shared' && !(s.xp.includes(t.a)&&s.xp.includes(t.b)));
    plan.transfers.push({a,b,kind:'shared',flip:false});
  }
  // 选择车站时用自动分层和原线形还原现状。读图不会开草案或更改线路。
  D.plan=function(net,sid,city) {
    const s=net.stations[sid];
    return M.withSegIndex([net],()=>{
      const ids=M.stationLines(net,sid); if(!ids.length)ids.push('');
      const p=s.design ? copy(s.design) : empty(s.size,hallOf(floorOf(s.type)));
      const tiers=s.design?null:M.depthTiers(net);
      p.platforms=ids.map(lid=>platformAt(net,s,lid,tiers,D.platform(s,lid)));
      p.size=s.size;syncPair(p,s);
      // 线网级深度允许近平行线路同层，本站实体还需检查完整的站台占地。
      if(!s.design){
        const taken=[];
        for(const q of p.platforms){
          if(s.xp?.[1]===q.lid)continue;
          const ly=D.deck(net,p,q),b=box(q,ly.half,ly.out);
          const free=f=>!taken.some(o=>o.o.floor===f&&overlaps(o,b));
          if(!free(q.floor))q.floor=[-2,-3,-4,1,2,3,0].find(f=>D.type(f)===D.type(q.floor)&&free(f))??q.floor;
          taken.push(b);
        }
        syncPair(p,s);
      }
      if(!s.design&&s.finish&&!finishIssue(s.finish))Object.assign(p,finishFields(s.finish));
      anchorDecor(p);
      return s.design?p:D.auto(p,city,s,net);
    });
  };
  D.template=function(source,key,city,st,net) {
    const p=copy(source), [a,b]=p.platforms;
    p.transfers=[];
    for(const q of p.platforms){delete q.track;delete q.end;delete q.autoAngle;}
    if(forms.includes(key)){
      for(const item of p.platforms){item.pf=key;item.width=formWidth(key);}
    }else if(b && ['shared','parallel','stack','cross','hub'].includes(key)){
      const floors=[-2,-3,-4,1,2,3,0].filter(f=>f!==a.floor);
      for(let i=1;i<p.platforms.length;i++) {
        const q=p.platforms[i],isParallel=(key==='parallel'||key==='shared')&&i===1;
        const allowed=net&&q.lid?M.sysTypes(net.lines[q.lid]):null;
        const used=p.platforms.slice(0,i).map(o=>o.floor);
        const available=floors.filter(f=>!allowed||allowed.includes(D.type(f)));
        q.floor=isParallel?a.floor:available.find(f=>!used.includes(f))??q.floor;
        const offset=key==='parallel'&&i===1?Math.max(32,D.deck(net,p,a).out+D.deck(net,p,q).out+4):0;
        Object.assign(q,pos(a,0,offset));
        if(Math.hypot(q.x,q.y)>300){q.x=0;q.y=0;}
        q.angle=roundAngle(a.angle+(key==='cross'||key==='hub' ? (i%2)*Math.PI/2:0));
      }
      if(key==='shared')align(a,b);
      if(key==='hub' && sizes.indexOf(p.size)<2)p.size='L';
      p.transfers.push({a:a.lid,b:b.lid,kind:key==='shared'?'shared':key==='hub'?'hall':'direct',flip:false});
    }
    p.hall=hallOf(a.floor);
    anchorDecor(p);
    const result=D.auto(p,city,st,net);
    if(key==='hub'){
      addFacility(result,'hall',p.hall,pos({x:0,y:0,angle:a.angle},0,22));
      return D.repair(net,result,city,st);
    }
    return result;
  };
  // 蓝图只按站台顺序映射，不带源城的车站、线路编号或绝对坐标。
  D.adapt=function(current,saved){
    const p=copy(saved), byLine=new Map();
    const items=current.platforms.map((cur,i)=>{
      const old=p.platforms[i];
      if(!old)return copy(cur);
      byLine.set(old.lid,cur.lid);
      return {...old,lid:cur.lid};
    });
    p.platforms=items;
    anchorDecor(p);
    p.transfers=p.transfers.filter(t=>byLine.has(t.a)&&byLine.has(t.b)).map(t=>({...t,a:byLine.get(t.a),b:byLine.get(t.b)}));
    const floors=new Set(items.map(x=>x.floor));
    p.facilities=p.facilities.filter(f=>['gate','shop','hall'].includes(f.kind)||floors.has(f.floor));
    ensureAccess(p);
    return p;
  };
  // 与轨道模型一致的局部米制坐标，校验与预览都不依赖当前相机。
  const vertical=k=>k==='stairs'||k==='lift'||k==='escalator';
  const xy=(p,q)=>{
    const c=Math.cos(p.angle||0),s=Math.sin(p.angle||0),x=q.x-p.x,y=q.y-p.y;
    return [c*x+s*y,c*y-s*x];
  };
  const closeTo=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
  const limit=(x,m)=>Math.min(m,Math.max(-m,x));
  const hallAxis=p=>({x:0,y:0,angle:p.platforms[0].angle});
  const hallRadius=p=>({S:22,M:32,L:44,XL:56})[p.size];
  D.deck=function(net,plan,q){
    const pair=plan?.transfers?.find(t=>t.kind==='shared'&&(t.a===q.lid||t.b===q.lid));
    const line=net?.lines?.[q.lid],sys=line&&M.sysId(line);
    const form=sys==='apm'?CM.Fleet?.FORM?.apm:line&&CM.Fleet?.sysForm?.(line);
    const layout=M.platLayout(pair||q.track==='passing'?'shared':q.pf,form?.id,form?.tc,q.floor<0,q.width);
    const key=pair?M.platPhysicalLen({size:plan.size,design:plan,xp:[pair.a,pair.b]},q.lid):plan?.size==='XL'&&q.pl==='L'?'XL':q.pl;
    return {...layout,half:(M.PLAT_HALF[key]||.36)*CFG.CELL_M*layout.k};
  };
  const run=(p,f)=>f.kind==='lift'?2:f.kind==='screen'?9:Math.min(14,Math.ceil(Math.abs((p.hall-f.floor)*10-.48)/.48)*.41);
  function lanes(net,p){
    return p.platforms.flatMap((q,i)=>{
      if(p.transfers.some(t=>t.kind==='shared'&&t.b===q.lid))return [];
      const ly=D.deck(net,p,q);
      return ly.plats.map(([offset,half])=>({q,i,ly,offset,half}));
    });
  }
  function onLane(p,l,f){
    if(l.q.floor!==f.floor)return false;
    const [u,v]=xy(l.q,f);
    return Math.abs(u)+run(p,f)<=l.ly.half+.05&&Math.abs(v-l.offset)<=Math.max(.45,l.half-1)+.05;
  }
  D.verticalFits=function(net,p,q,f){
    if(!vertical(f.kind)||f.floor!==q.floor||f.floor===p.hall)return false;
    const ly=D.deck(net,p,q);
    return ly.plats.some(([offset,half])=>onLane(p,{q,ly,offset,half},f));
  };
  D.screenFits=function(net,q,f,p){
    if(f.kind!=='screen'||f.floor!==q.floor)return false;
    const ly=D.deck(net,p,q),[u,v]=xy(q,f);
    return Math.abs(u)+9<=ly.half+.05&&ly.edges.some(e=>Math.abs(v-e)<.2);
  };
  // 用旋转后的四条分离轴判断占地，避免把相邻的斜站台误判为重叠。
  function box(o,a,b,angle=o.angle||0){
    const c=Math.cos(angle),s=Math.sin(angle);
    return {o,a,b,c,s};
  }
  function overlaps(x,y){
    const dx=y.o.x-x.o.x,dy=y.o.y-x.o.y;
    const c=Math.abs(x.c*y.c+x.s*y.s),s=Math.abs(x.c*y.s-x.s*y.c);
    return Math.abs(dx*x.c+dy*x.s)<x.a+c*y.a+s*y.b-.01&&Math.abs(dy*x.c-dx*x.s)<x.b+s*y.a+c*y.b-.01&&
      Math.abs(dx*y.c+dy*y.s)<y.a+c*x.a+s*x.b-.01&&Math.abs(dy*y.c-dx*y.s)<y.b+s*x.a+c*x.b-.01;
  }
  const doorBox=e=>box(e,6.4,3.3);
  const overlapsExit=(e,list)=>list.some(g=>g!==e&&overlaps(doorBox(e),doorBox(g)));
  function footprint(p,f,ls){
    const a=p.platforms[0].angle;
    if(f.kind==='gate')return box(f,1.36,.825*f.count+.31,a);
    if(f.kind==='shop')return box(f,4.5,3,a);
    if(f.kind==='hall')return box(f,12,8,a);
    const lane=ls.find(l=>onLane(p,l,f)),q=lane?.q||p.platforms.find(q=>q.floor===f.floor)||p.platforms[0];
    const width=f.kind==='lift'?f.count+1:f.kind==='screen'?.48:f.count*.75+.4;
    return box(f,run(p,f),Math.min(width,lane?.half||width),q.angle);
  }
  function badFixture(net,p,f,ls,placed){
    if(f.kind==='screen'){
      if(!p.platforms.some(q=>D.screenFits(net,q,f,p)))return tr('屏蔽门需靠站台临轨边缘','Place doors along the track edge');
    }else if(vertical(f.kind)){
      if(f.floor===p.hall)return tr('同层无需楼梯，请改至其他站台层','Choose a platform on a different floor');
      if(!ls.some(l=>onLane(p,l,f)))return tr('楼梯或电梯需落在站台内','Move access onto a platform');
    }else if(f.kind==='gate'||f.kind==='shop'){
      const [u,v]=xy(hallAxis(p),f),shop=f.kind==='shop';
      if(f.floor!==p.hall||Math.abs(u)>hallRadius(p)-(shop?4.5:1.36)+.05||Math.abs(v)>(shop?18:12.5-.825*f.count)+.05)
        return tr('请靠近站厅布置闸机和商铺','Move gates and shops to the hall');
    }else if(f.kind==='hall'&&!p.platforms.some(q=>q.floor===f.floor)&&f.floor!==p.hall)
      return tr('换乘厅需要连接站厅或站台层','Place the concourse on a served floor');
    const b=footprint(p,f,ls);
    if(placed.some(g=>f!==g&&g.floor===f.floor&&overlaps(b,footprint(p,g,ls))))return tr('设施重叠，请移开','Fixtures overlap');
    return '';
  }
  const accessible=(p,l,fs)=>fs.reduce((m,f)=>vertical(f.kind)&&onLane(p,l,f)?
    m|(f.kind!=='escalator'?3:f.dir==='up'?1:f.dir==='down'?2:3):m,0)===3;
  D.placement=function(net,p){
    const ls=lanes(net,p),ids=new Set(),decks=[];
    for(const {q,i,ly} of ls){
      if(ids.has(i))continue;
      ids.add(i);
      const b=box(q,ly.half,ly.out);
      if(decks.some(d=>d.o.floor===q.floor&&overlaps(d,b)))return {kind:'platform',i,overlap:true,error:tr('同层站台相交，请错层或移开','Overlapping platforms. Move or change floors.')};
      decks.push(b);
    }
    for(const [i,e] of p.exits.entries())if(overlapsExit(e,p.exits.slice(0,i)))
      return {kind:'exit',i,error:String.fromCharCode(65+i)+tr(' 口与其他站口重叠',' overlaps another exit')};
    for(const [i,f] of p.facilities.entries()){
      const error=badFixture(net,p,f,ls,p.facilities.slice(0,i));
      if(error)return {kind:'facility',i,error:D.label(f.floor)+' · '+(i+1)+' '+error};
    }
    for(const l of ls)if(l.q.floor!==p.hall&&!accessible(p,l,p.facilities))
      return {kind:'platform',i:l.i,error:D.label(l.q.floor)+tr(' 站台缺少双向通路',' needs two-way access')};
    return null;
  };
  // 拖动只吸附近处。远处的错误保留，让玩家看到落点并决定是否采用建议。
  function fittingSpots(p,f,ls,search){
    const choices=[],add=(q,u,v)=>choices.push({...pos(q,u,v),floor:q.floor??p.hall});
    const shifts=search?[0,-6,6,-14,14,-24,24,-36,36,-50,50,-65,65]:[0];
    if(f.kind==='screen'||vertical(f.kind)){
      const screen=f.kind==='screen',seen=new Set();
      for(const l of ls){
        if((l.q.floor!==f.floor&&(!search||f.floor!==p.hall))||(!screen&&l.q.floor===p.hall))continue;
        if(screen&&seen.has(l.i))continue;
        seen.add(l.i);
        const r=l.ly.half-run(p,{...f,floor:l.q.floor}),u=limit(xy(l.q,f)[0],r);
        for(const v of screen?l.ly.edges:[l.offset])for(const shift of shifts)add(l.q,limit(u+shift,r),v);
      }
    }else{
      const q=hallAxis(p),[x,y]=xy(q,f),a=hallRadius(p)-(f.kind==='gate'?1.36:4.5),b=f.kind==='gate'?12.5-.825*f.count:f.kind==='shop'?12.5:25;
      for(const u of shifts)for(const v of search?[0,-6,6,-12,12,-22,22]:[0])add(q,limit(x+u,a),limit(y+v,b));
    }
    return choices.sort((a,b)=>closeTo(a,f)-closeTo(b,f));
  }
  D.snapFixture=function(net,p,f){
    if(!f||(!vertical(f.kind)&&f.kind!=='screen'))return;
    const spot=fittingSpots(p,f,lanes(net,p),false)[0];
    if(spot&&closeTo(spot,f)<=12)Object.assign(f,spot);
  };
  // 固定标记只属于当前设计会话及本地蓝图，正式站由 canonical 清理编辑状态。
  D.repair=function(net,source,city,st){
    const p=copy(source),ls=lanes(net,p);
    const exits=p.exits.filter(e=>e.pinned),placed=p.facilities.filter(f=>f.pinned);
    const validExit=q=>Math.hypot(q.x,q.y)<=300&&!overlapsExit(q,exits)&&
      (!city||!st||!D.siteIssue(city,st,{exits:[q],platforms:[]})&&(!city.walk||!CM.StationFlow?.seedDoors||CM.StationFlow.seedDoors(city,st,{exits:[q],hall:p.hall})[0].connected));
    for(const e of p.exits)if(!e.pinned){
      if(!validExit(e)){
        outer:for(const r of [12,18,26,40,60,90,130,185,250,300])for(let j=0;j<20;j++){
          const point=pos({...e,angle:j*Math.PI/10},r);
          if(validExit({...e,...point})){Object.assign(e,point);break outer;}
        }
      }
      exits.push(e);
    }
    const fit=f=>{
      if(badFixture(net,p,f,ls,placed)){
        const best=fittingSpots(p,f,ls,true).find(point=>{
          const q={...f,...point};
          return Math.hypot(q.x,q.y)<=350&&!badFixture(net,p,q,ls,placed);
        });
        if(!best)return false;
        Object.assign(f,best);
      }
      placed.push(f);return true;
    };
    for(const f of p.facilities)if(!f.pinned)fit(f);
    if(!p.facilities.some(f=>f.kind==='gate')&&p.facilities.length<32){
      const gate={...pos(hallAxis(p),-19,7),kind:'gate',floor:p.hall,count:2,dir:'both'};
      if(fit(gate))p.facilities.push(gate);
    }
    for(const l of ls)if(l.q.floor!==p.hall&&!accessible(p,l,placed)&&p.facilities.length<32){
      const f={kind:'stairs',floor:l.q.floor,...pos(l.q,-20,l.offset),count:1,dir:'both'};
      if(fit(f))p.facilities.push(f);
    }
    return p;
  };
  D.keepPins=function(net,source,replacement,city,st){
    const p=copy(replacement);
    for(const k of ['exits','facilities']){
      const pins=source[k].filter(f=>f.pinned);
      if(!pins.length)continue;
      const rest=p[k].slice();
      for(const f of pins){
        let best=-1;
        rest.forEach((g,j)=>{
          if(f.kind===g.kind&&f.floor===g.floor&&(best<0||closeTo(f,g)<closeTo(f,rest[best])))best=j;
        });
        if(best>=0)rest.splice(best,1);
      }
      for(const pin of pins)rest.splice(source[k].indexOf(pin),0,copy(pin));
      if(rest.length>(k==='exits'?8:32))throw Error(tr('固定后没有足够空间，请减少设施','Too many pinned items'));
      p[k]=rest;
    }
    return D.repair(net,p,city,st);
  };
  D.recommend=function(net,p){
    const [a,b]=p.platforms;
    if(!b)return {key:a.pf,reason:tr('保留现有站台和配线，重新布置未固定项','Keep platform and tracks. Replace unpinned items.')};
    if(p.platforms.length>2)return {key:'hub',reason:tr('多线汇集，建议分层换乘','Separate the lines across floors')};
    const diff=Math.abs(Math.sin(a.angle-b.angle));
    const offset=Math.abs(xy(a,b)[1]);
    if(diff>.55)return {key:'cross',reason:tr('进站方向交叉，建议错层换乘','Crossing lines on different levels')};
    if(diff<.16&&offset<20&&closeTo(a,b)<=30&&D.type(a.floor)===D.type(b.floor)&&M.sysId(net.lines[a.lid])===M.sysId(net.lines[b.lid])&&[a,b].every(q=>!q.track||q.track==='normal'))
      return {key:'shared',reason:tr('走向与制式相近，可对齐为同台换乘','Align nearby parallel tracks for a shared island')};
    if(a.floor!==b.floor)return {key:'stack',reason:tr('两线接近平行，分层布置','Parallel tracks on different levels')};
    return {key:'parallel',reason:tr('同层并行，可并排布置','Place parallel platforms side by side')};
  };
  function verifyShape(p) {
    const point=(q,max)=>q && Number.isFinite(q.x) && Number.isFinite(q.y) && Math.hypot(q.x,q.y)<=max+.01;
    const hall=f=>Number.isInteger(f)&&f>=-3&&f<=2;
    if(!p||p.v!==1||!sizes.includes(p.size)||!hall(p.hall))return '请选择有效的站厅规模和楼层';
    if(!Array.isArray(p.platforms)||!p.platforms.length||p.platforms.length>128)return '未找到有效站台';
    const lines=new Set(), floors=new Set();
    for(const q of p.platforms){
      if(!point(q,300)||!Number.isFinite(q.angle))return '站台中心须在站心 300 米以内';
      if(typeof q.lid!=='string'||lines.has(q.lid)||!levels.includes(q.floor))return '站台线路或楼层无效';
      if(!sizes.slice(0,3).includes(q.pl)||!forms.includes(q.pf)||!Number.isFinite(q.width)||q.width<6||q.width>20)return '请检查站台长度、形式和宽度';
      if(!tracks.includes(q.track??'normal')||(q.end!==undefined&&q.end!==-1&&q.end!==1))return tr('请检查配线及方向','Invalid track layout or end');
      if(q.track==='passing'&&q.pf!=='island')return tr('双岛四线越行需选用岛式站台','Passing tracks require island platforms');
      lines.add(q.lid);floors.add(q.floor);
    }
    const finishBad=finishIssue(p,new Set([0,p.hall,...floors]));if(finishBad)return finishBad;
    if(!Array.isArray(p.exits)||p.exits.length<1||p.exits.length>8)return '保留 1–8 个出入口';
    for(const e of p.exits)if(!point(e,300)||(e.angle!=null&&!Number.isFinite(e.angle)))return '出入口须在站心 300 米以内';
    if(!Array.isArray(p.facilities)||p.facilities.length>32)return '设施最多 32 组';
    let gates=0;
    const paths=new Map();
    for(const f of p.facilities){
      if(!point(f,350))return '设施须在站心 350 米以内';
      if(!kinds.includes(f.kind)||!Number.isInteger(f.count)||f.count<1||f.count>8||!['up','down','both'].includes(f.dir??'both'))return '请检查设施类型、方向和数量';
      if(f.kind==='gate'||f.kind==='shop'){
        if(f.floor!==p.hall)return '请将闸机和商铺放在站厅层';
        if(f.kind==='gate')gates+=f.count;
      }else if(f.kind==='hall'){
        if(!hall(f.floor))return '换乘大厅需要在 B3 至 L2 之间';
      }else{
        if(!floors.has(f.floor))return D.label(f.floor)+' 没有站台，请移走该层设施';
        if(f.kind!=='screen'){
          const dirs=f.kind!=='escalator'?3:f.dir==='up'?1:f.dir==='down'?2:3;
          paths.set(f.floor,(paths.get(f.floor)||0)|dirs);
        }
      }
    }
    if(!gates)return '请在站厅布置至少一组闸机';
    for(const floor of floors)if(floor!==p.hall&&paths.get(floor)!==3)return D.label(floor)+' 需要双向连接站厅，请补充楼梯、电梯或上下行扶梯';
    if(!Array.isArray(p.transfers)||p.transfers.length>lines.size*(lines.size-1)/2)return '换乘关系数量不正确';
    const seen=new Set();let shared=false;
    for(const t of p.transfers){
      if(!t||!lines.has(t.a)||!lines.has(t.b)||t.a===t.b||!['auto','direct','hall','shared'].includes(t.kind))return '换乘关系与本站线路不符';
      const pair=JSON.stringify([t.a,t.b].sort());
      if(seen.has(pair))return '同一对线路只能设置一种换乘方式';
      seen.add(pair);
      if(t.kind==='shared'&&p.platforms.some(q=>(q.lid===t.a||q.lid===t.b)&&q.track&&q.track!=='normal'))return tr('请先解除同台配对，或恢复普通双线','Remove the shared pair or restore double track');
      if(t.kind==='shared'){if(shared)return '一座车站目前只能设置一对双岛同台';shared=true;}
    }
    return '';
  }
  D.verifyShape=verifyShape;
  D.siteIssue=function(city,st,plan,doors){
    if(!city?.cellAt)return '';
    const J=CM.Juris, border=J?.rules?.()&&!J.open(),side=border?J.at(city,st.x,st.y):-1;
    function issue(p,exit){
      const x=st.x+p.x/CFG.CELL_M,y=st.y+p.y/CFG.CELL_M;
      const c=city.cellAt(x,y);
      if(c<0)return '超出地图边界';
      if(city.borderAt?.(x,y))return '位于禁建区内';
      if(city.cellLocked?.(c) && c!==city.cellAt(st.x,st.y))return '位于尚未开放的区域';
      if(exit && (city.waterDistAt?.(x,y)<.01||city.lu?.[c]===CM.LU?.WATER&& !city.waterDistAt))return '位于水面，请拖到岸边';
      if(border && side>=0){
        const to=J.at(city,x,y);
        if(to>=0&&to!==side)return '跨越口岸边界';
      }
      return '';
    }
    for(const d of plan.decor||[]){
      const reason=issue(d,d.floor===0);
      if(reason)return D.decorName(d.kind)+reason;
    }
    for(const [i,e] of plan.exits.entries()){
      const reason=issue(e,true);
      if(reason)return String.fromCharCode(65+i)+' 口'+reason;
    }
    if(plan.platforms.length && city.walk && CM.StationFlow?.seedDoors &&
       !(doors||CM.StationFlow.seedDoors(city,st,plan)).some(door=>door.connected))return '请将至少一个出入口移到可步行的道路附近';
    for(const p of plan.platforms)if(p.x||p.y){
      const reason=issue(p,false);
      if(reason)return '站台'+reason;
    }
    return '';
  };
  // 外部绘线、拆线、拖动和站台合并都以实际线路为准，保留仍有效的设施和方向。
  D.rename=function(plan,rename) {
    for(const p of plan.platforms)p.lid=rename(p.lid);
    for(const t of plan.transfers){t.a=rename(t.a);t.b=rename(t.b);}
  };
  // 合站保留目标站厅。被并入一侧的出入口按地面坐标平移，保留可用的站台和站内通路。
  D.merge=function(net,A,B){
    const p=D.plan(net,B.id), src=D.plan(net,A.id);
    const move=q=>({...q,x:fixed(q.x+(A.x-B.x)*CFG.CELL_M),y:fixed(q.y+(A.y-B.y)*CFG.CELL_M)});
    const old=new Set(p.platforms.map(q=>q.lid));
    const added=src.platforms.filter(q=>q.lid&&!old.has(q.lid));
    if(added.length)p.platforms=p.platforms.filter(q=>q.lid).concat(added);
    if(!B.design&&A.design&&!p.platforms[0]?.lid&&!src.platforms[0]?.lid){
      const q=move(src.platforms[0]);
      if(Math.hypot(q.x,q.y)>300){q.x=0;q.y=0;}
      p.platforms=[q];
      B.ax=q.angle;delete B.axAuto;B.type=D.type(q.floor);
    }
    if(A.design){
      if(!B.design){
        p.hall=src.hall;
        p.facilities=p.facilities.filter(f=>!['gate','shop','hall'].includes(f.kind));
        p.exits=[];
      }
      for(const e of src.exits.map(move)){
        if(Math.hypot(e.x,e.y)<=300 && p.exits.length<8 && !p.exits.some(o=>Math.hypot(o.x-e.x,o.y-e.y)<2))p.exits.push(e);
      }
      if(!p.exits.length)p.exits=D.auto(p).exits;
      const floors=new Set(p.platforms.map(q=>q.floor));
      for(const f of src.facilities.map(move)){
        if(['gate','shop'].includes(f.kind))f.floor=p.hall;
        else if(f.kind!=='hall'&&!floors.has(f.floor))continue;
        if(Math.hypot(f.x,f.y)>350){f.x=0;f.y=0;}
        if(p.facilities.length<32)p.facilities.push(f);
      }
      if(!p.facilities.some(f=>f.kind==='gate')){p.facilities.pop();addFacility(p,'gate',p.hall,{x:0,y:0},2);}
    }
    if(!A.finish&&!B.finish)D.mergeFinish(A,B,p);
    for(const t of src.transfers){
      if(t.kind==='shared' && (B.xp||old.has(t.a)||old.has(t.b)))continue;
      if(!old.has(t.a)||!old.has(t.b))p.transfers.push(t);
    }
    // 预留站台让位给已通车线路时，旧层可能被整个替换。
    // 在进入结构校验前清掉无主设施，否则会误删整份合并设计。
    const used=new Set(p.platforms.map(q=>q.floor));
    p.facilities=p.facilities.filter(f=>['gate','shop','hall'].includes(f.kind)||used.has(f.floor));
    anchorDecor(p);
    ensureAccess(p);
    return p;
  };
  D.reconcile=function(net,s){
    const p=s.design;
    if(!p){
      if(s.finish){
        if(s.v||s.portal||finishIssue(s.finish))delete s.finish;
        else if(s.finish.decor?.length){
          const floors=new Set([0,hallOf(floorOf(s.type))]);
          for(const type of [s.type,...Object.values(s.lv||{})])for(let i=0;i<3;i++)floors.add(floorOf(type,i));
          for(const d of s.finish.decor)if(!floors.has(d.floor))d.floor=hallOf(floorOf(s.type));
        }
      }
      return;
    }
    // 未知的外观扩展不能令已有的站台、站厅和换乘关系丢失。
    if(Array.isArray(p.platforms)){
      for(const q of p.platforms)if(q&&typeof q==='object'){
        if(!tracks.includes(q.track)||q.track==='passing'&&q.pf!=='island')delete q.track;
        if((q.track!=='tail'&&q.track!=='pocket')||q.end!==-1&&q.end!==1)delete q.end;
      }
      if(finishIssue({style:p.style}))delete p.style;
      if(finishIssue({decor:p.decor}))delete p.decor;
      else if(p.decor?.length&&p.platforms.every(Boolean))anchorDecor(p);
    }
    if(s.v||s.portal||verifyShape(p)){delete s.design;return;}
    const ids=M.stationLines(net,s.id);
    if(!ids.length)ids.push('');
    const originalFirst=p.platforms[0].lid;
    if(originalFirst && originalFirst!==ids[0] && p.platforms.some(q=>q.lid===ids[0])){
      const next=p.platforms.find(q=>q.lid===ids[0]);
      s.pl=next.pl;s.pf=next.pf;
    }
    const byId=new Map(p.platforms.map(x=>[x.lid,x]));
    const transferred=byId.get('') || (ids[0]===''?p.platforms[0]:null);
    p.size=s.size;
    p.platforms=ids.map((lid,i)=>{
      const existing=byId.get(lid) || (i===0?transferred:null);
      if(i===0 && existing && existing.lid!==lid){
        if(lid&&!s.po?.[lid])M.setPlatOffset(s,lid,existing.x/CFG.CELL_M,existing.y/CFG.CELL_M);
        if(!lid){s.ax=existing.angle;delete s.axAuto;}
      }
      const q=platformAt(net,s,lid,null,existing);
      // 快捷改站台形式、长度时，主站台的默认规格由旧建设工具维护。
      if(!i){q.pl=M.platLen(s);if(!M.isShared(s,lid))q.pf=M.platForm(s);}
      if(q.track&&(!trackAllowed(net,q.lid)||M.isShared(s,lid)||(q.track==='passing'&&q.pf!=='island'))){delete q.track;delete q.end;}
      return q;
    });
    anchorDecor(p);
    p.transfers=p.transfers.filter(t=>ids.includes(t.a)&&ids.includes(t.b));
    syncPair(p,s);
    const floors=new Set(p.platforms.map(q=>q.floor));
    p.facilities=p.facilities.filter(f=>['gate','shop','hall'].includes(f.kind)||floors.has(f.floor));
    ensureAccess(p);
  };
  // 上屏前只保留设计器规定的字段。角度和偏移采用与地图相同的精度。
  function canonical(input,ids){
    const p=empty(input.size,input.hall);
    for(const lid of ids) {
      const q=input.platforms.find(q=>q.lid===lid),{floor,pl,pf,width,x,y,angle}=q;
      p.platforms.push({lid,floor,pl,pf,width:fixed(width),x:fixed(x),y:fixed(y),angle:roundAngle(angle),...extension(q,roundAngle(angle)),...(q.autoAngle===true?{autoAngle:true}:{})});
    }
    p.facilities=input.facilities.map(f=>({kind:f.kind,x:fixed(f.x),y:fixed(f.y),floor:f.floor,dir:f.dir||'both',count:f.count}));
    p.exits=input.exits.map(e=>({x:fixed(e.x),y:fixed(e.y),angle:roundAngle(e.angle||0,Math.PI*2)}));
    p.transfers=input.transfers.filter(t=>t.kind!=='auto').map(t=>({a:t.a,b:t.b,kind:t.kind,flip:t.kind==='shared'&&!!t.flip}));
    return Object.assign(p,finishFields(input));
  }
  function install(net,s,p){
    const main=p.platforms[0];
    delete s.finish;s.design=p;s.size=p.size;
    if(!p.platforms.some(q=>D.type(q.floor)===s.type))s.type=D.type(main.floor);
    if(main.pl===M.defPl(p.size))delete s.pl;else s.pl=main.pl;
    if(main.pf===M.defPf(s.type))delete s.pf;else s.pf=main.pf;
    delete s.lv;delete s.xp;
    for(const q of p.platforms){
      const type=D.type(q.floor);
      const automatic=q.autoAngle;delete q.autoAngle;
      if(!q.lid){
        if(automatic){q.angle=0;s.ax=0;s.axAuto=1;}
        else if(roundAngle(s.ax||0)!==q.angle){s.ax=q.angle;delete s.axAuto;}
        continue;
      }
      if(type!==s.type)(s.lv||={})[q.lid]=type;
      const old=M.platformDir(net,s.id,q.lid);
      M.setPlatOffset(s,q.lid,q.x/CFG.CELL_M,q.y/CFG.CELL_M);
      const offset=s.po?.[q.lid];
      q.x=fixed((offset?.[0]||0)*CFG.CELL_M);q.y=fixed((offset?.[1]||0)*CFG.CELL_M);
      if(automatic){
        M.setPlatformDir(net,s.id,q.lid,null);
        q.angle=roundAngle(M.platformDir(net,s.id,q.lid)??0);
      }else if(old==null||Math.abs(Math.sin(q.angle-old))>.0001 || Math.abs(Math.sin(q.angle-(M.platformDir(net,s.id,q.lid)??0)))>.0001)M.setPlatformDir(net,s.id,q.lid,q.angle);
    }
    const pair=p.transfers.find(t=>t.kind==='shared');
    if(pair){
      const [a,b]=[pair.a,pair.b],u=D.platform(s,a),v=D.platform(s,b);
      if(u.floor!==v.floor)return '双岛同台要求两条线在同一楼层';
      const result=M.setShared(net,s.id,[a,b]);
      if(result?.error)return result.error;
      align(u,v);
      if(M.isShared(s,main.lid))s.pf='island';
    }
    return '';
  }
  // 普通站只改原有基础属性时，设计器生成的站口和楼梯仅供预览。
  // 位置、宽度、线路独立参数、非默认层级等需要设计图表达的项目仍完整保留。
  function isBasic(p,original,st,net){
    const first=p.platforms[0], defaultType=p.platforms.some(q=>D.type(q.floor)===st.type)?st.type:D.type(first.floor);
    if(!same(p.exits,original.exits)||p.transfers.some(t=>t.kind!=='shared'||t.flip))return false;
    const pair=p.transfers[0];
    if(p.hall!==hallOf(floorOf(defaultType)))return false;
    for(let i=0;i<p.platforms.length;i++){
      const a=p.platforms[i],b=original.platforms[i];
      const paired=pair?.b===a.lid;
      if(a.track||(!paired&&(a.x!==b.x||a.y!==b.y))||a.width!==formWidth(a.pf))return false;
      if(!paired&&a.floor!==b.floor&&(D.type(a.floor)===D.type(b.floor)||a.floor!==floorOf(D.type(a.floor))))return false;
      if(a.pl!==first.pl||a.pf!==first.pf)return false;
    }
    if(same(p.facilities,original.facilities)||same(p.facilities,D.auto(p,null,null,net).facilities))return true;
    const moved=copy(original);
    rotateGates(moved,original.platforms[0],first);
    moved.hall=p.hall;
    for(const f of moved.facilities){
      if(f.kind==='gate'){f.floor=p.hall;continue;}
      const i=original.platforms.findIndex(q=>q.floor===f.floor);
      if(i>=0&&!p.platforms.some(q=>q.floor===f.floor))f.floor=p.platforms[i].floor;
    }
    if(same(p.facilities,moved.facilities))return true;
    // 同层地面站改成分层时，编辑器会为新楼层补一组双向楼梯。
    for(const q of p.platforms)if(q.floor!==p.hall&&!moved.facilities.some(f=>f.floor===q.floor&&f.kind==='stairs'))
      moved.facilities.push({kind:'stairs',x:q.x,y:q.y,floor:q.floor,dir:'both',count:1});
    if(same(p.facilities,moved.facilities))return true;
    // 兼容改变站台形式和方向后自动对齐的垂直设施，手放设施任一位置改变则进入完整设计。
    for(const size of new Set([p.size,original.size])){
      const auto={...p,size,facilities:copy(moved.facilities.filter(f=>f.kind==='gate'))};
      ensureAccess(auto);
      if(same(p.facilities,auto.facilities))return true;
    }
    return false;
  }
  // 主站厅、主站台和新增建设方式按原有计价。只累加定制部分，差额按组件计算，拆减不返现。
  const rates={gate:.001,stairs:.0018,escalator:.003,lift:.004,shop:.0035,screen:.006,hall:.045};
  function parts(st) {
    const result=new Map(),p=st?.design;
    const look=p||st?.finish;
    if(!look)return result;
    const add=(k,v)=>result.set(k,(result.get(k)||0)+v);
    const style=D.style(look);
    if(style.theme!=='classic')add('theme:'+style.theme,.008);
    if(style.light!=='auto')add('light:'+style.light,.002);
    if(style.accent!=='line')add('accent:'+style.accent,.001);
    for(const d of look.decor||[])add('decor:'+d.kind,ornaments[d.kind][2]);
    if(!p)return result;
    add('hall-floor',Math.abs(p.hall-hallOf(floorOf(st.type)))*.023);
    for(const [i,exit] of p.exits.entries())add('exit'+i,.004+.00007*Math.hypot(exit.x,exit.y));
    for(const f of p.facilities)add(f.kind+':'+f.floor,rates[f.kind]*f.count);
    for(const [i,q] of p.platforms.entries()){
      const key='platform'+q.lid;
      if(q.track&&q.track!=='normal')add(key+':'+q.track,({passing:.32,tail:.21,pocket:.155})[q.track]*(.8+.2*sizes.indexOf(q.pl)));
      add(key+':level',.06*Math.max(0,Math.abs(q.floor)-(q.floor<0?2:1)));
      add(key+':width',.006*Math.max(0,q.width-8));
      if(i)add(key+':length',.032*sizes.indexOf(q.pl)+(q.pf==='spanish'?.10:0));
    }
    for(const t of p.transfers)if(t.kind==='direct'){
      const a=D.platform(st,t.a),b=D.platform(st,t.b);
      if(a&&b)add('direct'+[t.a,t.b].sort().join(':'),.015+.00015*Math.hypot(a.x-b.x,a.y-b.y)+.01*Math.abs(a.floor-b.floor));
    }
    return result;
  }
  function increase(st,old){
    const baseline=parts(old);let k=0;
    for(const [key,v] of parts(st))k+=Math.max(0,v-(baseline.get(key)||0));
    return k;
  }
  D.changed=(a,b)=>!!(a?.design||b?.design||a?.finish||b?.finish)&&(!same(a?.design,b?.design)||!same(a?.finish,b?.finish));
  D.cost=function(st,old,y){
    if(!st||!D.changed(st,old))return 0;
    let extra=increase(st,old);
    // 站台朝向按半圈存储，跨过零度时配线仍在原端，无须重新修建。
    if(old?.design&&st.design)for(const q of st.design.platforms){
      if(q.track!=='tail'&&q.track!=='pocket')continue;
      const prev=D.platform(old,q.lid);
      if(prev?.track===q.track&&Math.cos(q.angle-prev.angle)*(q.end||1)*(prev.end||1)<0)extra+=.02;
    }
    const decor=(st.design||st.finish)?.decor,prev=(old?.design||old?.finish)?.decor;
    if(prev?.length&&!same(prev,decor))extra+=.00025;
    if(old?.design && st.design && (JSON.stringify(st.design.exits)!==JSON.stringify(old.design.exits)||JSON.stringify(st.design.facilities)!==JSON.stringify(old.design.facilities)||JSON.stringify(st.design.transfers)!==JSON.stringify(old.design.transfers)))extra+=.003;
    return extra*M.stationCost(st.type,'M',y)*(old?CFG.cost.upgradeFactor:1);
  };
  D.upkeep=st=>(st?.design||st?.finish)?increase(st,null)*CFG.ops.stationDaily.M*.65:0;
  D.shop=function(st){
    let units=0;
    for(const f of st?.design?.facilities||[])if(f.kind==='shop')units+=f.count;
    return units?Math.min(.65,.18*Math.sqrt(units)):0;
  };
  // 同一草案反复打开设计器时与正式站分别比较，避免把草案内移动、改型多次计费。
  function estimate(g,s,old,net){
    const year=g.clock.y, built=g.net.stations[s.id],cityK=CM.Juris?.costAt?.(g.city,s.x,s.y,year)??1;
    const mult=CFG.cost.upgradeFactor, lvf=CFG.metro.levelFactor||.6;
    const before=new Set(built?[built.type,...Object.values(built.lv||{})]:[]);
    const pl0=M.platLen(built), pf0=M.platForm(built);
    const total=st=>{
      const current=st===s?net:(g.draft?.net||g.net);
      const stationK=cityK*M.sysStationK(current,st.id);
      const pl=M.platLen(st),pf=M.platForm(st),type=st.type;
      const layers=new Set([type,...Object.values(st.lv||{})]);
      const cost=(t,z=st.size,l=pl)=>M.stationCost(t,z,year,l);
      const delta=t=>{
        let v=0;
        if(sizes.indexOf(st.size)>sizes.indexOf(built.size))v+=cost(t,st.size,pl0)-cost(t,built.size,pl0);
        if(sizes.indexOf(pl)>sizes.indexOf(pl0))v+=cost(t)-cost(t,st.size,pl0);
        return v*mult;
      };
      let v=D.cost(st,built,year);
      if(!built||!before.has(type))v+=M.stationCostOf(st,type,year);
      else if(type===built.type){
        v+=delta(type);
        if(pf!==pf0)v+=cost(type)*(.1+Math.max(0,M.pfCostK(pf,type)-M.pfCostK(pf0,type)))*mult;
        else if(st.xp&&JSON.stringify(st.xp)!==JSON.stringify(built.xp))v+=cost(type)*.1*mult;
      }
      v*=stationK;
      for(const t of layers)if(t!==type){
        let k=stationK;
        if(M.sysStationTypeK){
          const lines=M.stationLines(current,st.id).filter(lid=>M.platType(st,lid)===t);
          if(lines.length)k=cityK*Math.max(...lines.map(lid=>M.sysStationTypeK(M.sysOf(current.lines[lid]),t)));
        }
        v+=k*lvf*(!before.has(t)?M.stationCost(t,st.size,year):type===built.type?delta(t):0);
      }
      return v;
    };
    return Math.max(0,total(s)-total(old));
  }
  D.check=function(g,sid,source,initial){
    const net=g.draft?.net||g.net,st=net.stations[sid];
    const issue=error=>({error,cost:0,plan:source});
    if(!st||st.v||st.portal)return issue('该站不能使用结构设计器');
    if(g.jumping||g.pending||g.draft?.liveSnap)return issue('请等待结算或拖动结束');
    const start=initial||D.plan(net,sid,g.city);
    if(!st.design&&Array.isArray(source?.transfers)&&source.transfers.some(t=>t?.kind==='shared')&&!same(start.transfers,source.transfers)&&
      same(source.facilities,start.facilities)&&Array.isArray(source.platforms)&&source.platforms.every(Boolean)){
      const tmp={...source,facilities:source.facilities.filter(f=>!vertical(f.kind)||source.platforms.some(q=>q.floor===f.floor))};
      if(!verifyShape(tmp))source={...tmp,facilities:D.auto(tmp,null,null,net).facilities};
    }
    const bad=verifyShape(source);
    if(bad)return {...issue(bad),repairable:/双向连接|至少一组闸机/.test(bad)};
    const ids=M.stationLines(net,sid);
    if(!ids.length)ids.push('');
    if(ids.length!==source.platforms.length||ids.some(lid=>!source.platforms.some(q=>q.lid===lid)))return issue('本站线路已经变化，请重新打开设计器');
    if(!M.sizeList(g.clock.y,st.size).includes(source.size))return issue('超大型站厅尚未解锁');
    const p=canonical(source,ids);
    for(const q of p.platforms)if(q.lid){
      if(q.track&&!trackAllowed(net,q.lid))return issue(D.trackInfo(net,sid,q).error);
      const allowed=M.sysTypes(net.lines[q.lid]);
      if(allowed&&!allowed.includes(D.type(q.floor)))return issue(D.name(net,q.lid)+' 不支持该站台楼层');
    }
    const s=copy(st), trial={...net,stations:{...net.stations,[sid]:s}};
    const result=(flags={},warn='')=>({plan:p,station:s,unchanged:stationFields.every(k=>same(st[k],s[k])),error:'',cost:estimate(g,s,st,trial),warn,...flags});
    // 仅做外观调整时，沿用普通站原有步行、换乘和编组规则，不触发设施自动改造。
    if(!st.design){
      const original=canonical(start,ids);
      if(same(p.facilities,original.facilities)&&same(p.transfers,original.transfers)&&!source.facilities.some(f=>f.pinned)){
        for(const [i,q] of p.platforms.entries()){
          const prev=original.platforms[i];
          if(prev.floor===q.floor&&!same(q,prev))D.alignAccess(p,prev,q,net);
        }
      }
      if(same(onlyStructure(p),onlyStructure(original))){
        setFinish(s,p);
        const error=D.issueAt(g.city,s);
        if(error)return issue(error);
        return result({finishOnly:true});
      }
      if(isBasic(p,original,st,net)){
        if(!same(p.platforms,original.platforms)&&!p.transfers.length&&!original.transfers.length){
          const clash=D.placement(net,p);
          if(clash?.overlap)return {...issue(clash.error),placement:clash};
        }
        const problem=M.withSegIndex([trial],()=>install(trial,s,p));
        if(problem)return issue(problem);
        delete s.design;setFinish(s,p);
        const error=D.issueAt(g.city,s);
        if(error)return issue(error);
        return result({basicOnly:true});
      }
    }
    // 旧站原样读回和装修不触发新规改建。仅对提交的新布局做逐座通行校验。
    const baseline=st.design&&canonical(start,ids);
    const edited=!baseline||!same(onlyStructure(p),onlyStructure(baseline));
    const doors=g.city?.walk ? CM.StationFlow?.seedDoors?.(g.city,s,p):null;
    const problem=M.withSegIndex([trial],()=>install(trial,s,p)) || D.siteIssue(g.city,s,p,doors);
    if(problem)return {...issue(problem),repairable:/口|步行/.test(problem)};
    const placement=D.placement(net,p);
    if(placement&&edited)return {...issue(placement.error),placement,repairable:!placement.overlap};
    const disconnected=doors?.filter(d=>!d.connected);
    const access=disconnected?.length?disconnected.map(d=>d.name).join('、')+' 口未连接步行道路，建议调整位置':'';
    return result({placement,repairable:!!(access||placement)},[placement?.error,access].filter(Boolean).join(' · '));
  };
  const stationFields=['size','type','pl','pf','ax','axAuto','lv','pd','po','xp','design','finish'];
  D.apply=function(g,sid,source){
    const check=D.check(g,sid,source);
    if(check.error)return check;
    if(check.unchanged)return check;
    const result=g.edit(net=>{
      const st=net.stations[sid];
      if(!st)return {error:'找不到车站，请重新打开设计器'};
      // 将刚校验过的本站字段一次写入，避免重算方向时丢失“自动走向”或将预览设施落地。
      const updated=copy(check.station);
      for(const key of stationFields){
        if(key in updated)st[key]=updated[key];else delete st[key];
      }
    });
    return result?.error?result:check;
  };
})(window.CM);
