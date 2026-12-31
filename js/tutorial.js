'use strict';
// 青湾的第一条地铁。引导只读取当前工具与线网，建设全部通过游戏原有的草案和确认流程。
(function (CM) {
  const { U, Metro: M } = CM, h = U.h;
  // 语言切换会先翻译现有 DOM。保留相同的整句译文，避免将提示拆成地名及数字。
  const t = (zh, en) => {
    if(CM.I18N_EN&&zh.length>1&&CM.I18N_EN[zh]===undefined)CM.I18N_EN[zh]=en;
    return CM.I18n?.get()==='en'?en:zh;
  };
  if(CM.I18N_EN)Object.assign(CM.I18N_EN,{
    '练习草案和教程进度会一起保存。':'The practice plan and tutorial progress will be saved together.',
    '点设施选择接驳入口，再点「在附近建站」。选靠近居民来路、步行方便的一侧。':'Choose an entrance, then tap Build nearby. Pick the side that is easy to reach on foot.',
    '青湾的第一条地铁':'Qingwan’s first metro','南岸小林':'Lin · South Bank','虚构小城 · 五章十二步':'Fictional town · 12 steps',
    '帮南岸小林坐地铁去上班':'Help Lin commute to Old Town',
    '小林每天过江上班。帮他修通第一条地铁，再看哪里客流大，为医院找接驳点，修出能换乘的第二条线。':'Help Lin cross the river. Check demand after opening, find the hospital entrance and connect a second line.',
    '五章十二步':'12 steps in 5 chapters','从找需求、建站到调度、换乘与出行验证':'Plan, build, check service, connect lines and test a trip',
    '亲眼看变化':'See the impact','比较开通前后的客流、分担率和通勤时间':'Compare riders, mode share and commute time',
    '站位由你选，草案可撤销':'Choose your own sites and undo edits','八节实操选修':'Eight workshops',
    '车站设计、站内设施、换乘路径、扩网、列车、城市、票价和乘客':'Station design, equipment, transfers, extensions, trains, growth, fares and riders',
    '帮小林过江上班，再把两条线连起来。五章十二步，八节实操选修可随时重练。':'Get Lin to work and connect two lines in 12 steps. Replay eight workshops at any time.',
    '五章十二步 · 八节选修 · 不限资金':'12 steps · 8 workshops · Unlimited funds','青湾教程与选修课':'Tutorial and short lessons',
    '从通车到运营':'After opening','选择入口后点「在附近建站」，最后确认站位。多个入口共用同一批到访需求。':'Select an entrance, tap Build nearby and confirm a site. The entrances share visitor demand.',
    '打开地铁芯的列车运营页，可以比较发车间隔和客流。端点站可继续延长线路。':'Compare headways and demand in Operations. Extend your line from either terminal.',
    '在建设页打开车站设计。新线绘制到已有车站时，可以在这里换乘。':'Design platforms on the Build tab. Draw to an existing stop to create a transfer.',
    '车站的建设页可打开车站设计，调整站台形式、层位、出入口和换乘路径。':'Open station design under Build to adjust platforms, levels, entrances and transfer paths.',
    '用地铁芯查看发车间隔、自动购车和车型优先级。交路可让部分列车服务客流更大的区段。':'Inspect headways, automatic purchase and train priorities. Short turns let more trains serve busy sections.',
    '用城市发展图层看人口、岗位和地铁带动，结合道路拥堵决定下一条线。':'Use population, jobs, growth and congestion to plan the next line.',
    '从满意度打开地铁圈，读乘客动态。在导航中选两点，比较步行、候车和换乘时间。':'Open the rider feed via Satisfaction. Choose two places in Routes to compare walking, waiting and transfers.'
  });
  const ic = (name, size = 16) => CM.icon(name, size);
  const snd = name => CM.Sound?.play(name);
  const reduced = () => CM.Settings.reducedMotion();
  const step = (id, icon, zh, en, hint, why) => ({ id, icon, title: () => t(zh,en), note: () => t(hint,why) });
  const main = [
    step('move','map','认识青湾','Explore Qingwan','南岸住着很多上班族，过了青江就是老城。沿河看看两岸的位置。','Many people live on the South Bank and work across the river in Old Town.'),
    step('look','lyGap','找到出行需求','Find demand','颜色深表示出发人次多。住宅区是起点，老城的工作岗位吸引人们过江。','Dark areas have more departures. Connect homes to jobs across the river.'),
    step('station','station','在南岸建站','Build a station','尽量靠近住宅和路口，让人少走路。位置不合适可以撤销，站台朝向以后也能改。','Stay close to homes and streets. You can undo a stop or change its orientation later.'),
    step('line','route','把地铁修到老城','Cross the river','从南岸站画到滨江，再到钟楼一带。虚线只作参考，想直达、绕行或反向画都可以。','Try South Bank, Riverside, then Bell Tower. You can skip Riverside or start at either end.'),
    step('confirm','hammer','检查建设草案','Check the plan','点草案查看造价和效果预测。预测只是参考，确认前可以撤销，不收建设费。青湾不限资金。','Open the plan to review costs and predicted demand. Edits are free until you confirm. Qingwan has unlimited funds.'),
    step('run','play','开出第一班车','Start service','新线会自动配车。启动时间后观察列车和车站，比较开通前后的出行变化。','Your line starts with trains assigned. Start the clock to watch service and compare travel before and after.'),
    step('ridership','people','哪座站最忙','Station demand','切到车站客流，打开一座运营站的客流页。进站和出站对应不同方向，换乘人数也会占用站内空间。','Switch to Station traffic and inspect a served stop. Entries, exits and transfers all use station space.'),
    step('dispatch','train','检查早高峰配车','Check peak trains','地铁芯的线路管理里，断面客流告诉你哪段车最挤。列车运营会列出配属和高峰需要，智能调度只能使用已有列车。','Line loads show the busiest section. Compare assigned and required trains in Operations. Auto dispatch uses only assigned trains.'),
    step('access','lyFac','找到医院入口','Hospital access','医院里有病房、门诊和道路。乘客要从开放的入口步行到站。选一个入口，看看街道在哪一侧。','Patients walk from an open entrance. Choose a hospital gate and look for the street serving it.'),
    step('branch','route','新线接入老线','Link two lines','从空地起一条新线，途中点中跨江线上的车站。相交的轨道不会自动换乘。虚线指向医院一带，也可另选走向。','Start a new line off the first one, then tap an existing stop. Crossing tracks alone do not create a transfer. The hospital is a suggested destination.'),
    step('inspectHub','layers','走一遍换乘站','Inside the station','选换乘站，点建设，再点设计车站。看剖面找到站台和站厅，切回平面检查站口。这里先观察，选修课再动手改站。','Open the transfer station under Build. Inspect the platforms and concourse in section, then find the street exits in plan view. Redesign it later in a workshop.'),
    step('journeyCheck','smile','试走上班路线','Test the commute','去地铁圈的导航查南岸到老城。看步行、候车与乘车分别花多久。若没有合适的地铁方案，先检查两端的接驳。','Plan a trip between the two banks in Routes. Check walking, waiting and travel time. If the metro is missing, check access at both ends.')
  ];
  const extra = [
    step('design','hammer','车站设计','Station design','先看剖面，再换一种站台形式或调整站台层。岛式两侧共用一个站台，侧式把两个方向分开。回到平面检查站口，比较早晚客流和原方案，最后把修改加入草案。','Inspect a section and change a platform layout or floor. Island platforms serve both directions, side platforms separate them. Check exits and peak flow, compare the original, then apply the draft.'),
    step('equipment','gear','站内设施','Equipment','在客流页看进出站、换乘和站台的负荷。到设施页选择闸机、楼梯或扶梯，试改一组，再看同一时段的能力和排队时间。换了设备也可能仍有别的瓶颈。','Inspect access, transfer and platform loads. Adjust a gate, stair or escalator group, then compare capacity and queuing for the same period. Another bottleneck may remain.'),
    step('xfer','merge','优化换乘路径','Transfer paths','先让两条线在同一座站换乘。进入车站设计的换乘页，切换方向，比较站厅与直连。方向步行时间和所有方向的平均值可能不同。只做比较也能完成。','Use two lines at one station. Reverse the transfer and compare a hall route with a direct route. One direction can differ from the average. No rebuild is required.'),
    step('expand','route','延伸与覆盖','Extend coverage','先用地铁覆盖看站外步行范围。沿端点向未覆盖街区加一座站，确认后再看覆盖变化。仅移动站台或添加转弯点不算扩网。','Check walking coverage, extend a terminal into an unserved block and check coverage again after construction. A bend is not an extension.'),
    step('fleet','train','诊断运力','Fleet diagnosis','在同一条线比较断面客流和列车运营。高峰缺车要先查可用车和站台长度。再去列车管理看车队，判断加车能解决什么问题。','Compare loads and operations on the same line. Check usable trains and platform length, inspect your fleet and decide whether adding trains helps.'),
    step('city','trend','选下一片街区','Plan for growth','从住宅与就业找通勤方向，对照道路拥堵和城市发展。最后选一座车站，在发展页查站区现状。开放土地和可达岗位都会影响带动效果。','Compare homes and jobs, congestion and growth. Inspect a station’s Growth tab. Development depends on available land and job access.'),
    step('fare','ticket','票价试算','Fare experiment','从资金看日常收支，到地铁芯拖动票价滑块，看票价阶梯和预估。点还原即可，实际调价会影响客流和满意度。','Review finances. Move a fare slider, compare the fare ladder and forecast, then reset. Applying a fare can affect riders and satisfaction.'),
    step('voices','smile','追踪乘客行程','Compare a trip','打开一条乘客动态，进导航选两点。保持起终点不变，切换时段，对照候车和在途时间。再交换起终点，看看返程。','Open a rider post, then plan a trip. Keep the same endpoints, switch periods, and then swap the endpoints to check the return journey.')
  ];
  const lessons = [...main,...extra], ids = lessons.map(a=>a.id);
  const chapters=[0,2,5,8,10];
  const chapter = n => [t('认识城市','Explore'),t('修建地铁','Build'),t('开通与调度','Operate'),t('接驳与换乘','Connect'),t('检验出行','Test a trip')][chapters.filter(i=>i<=n).length-1];
  const isCourse=()=>idx>=main.length;
  const drawing=()=>['line','expand','branch','xfer'].includes(active()?.id);
  const onMap=()=>idx>=0&&(idx<=2||drawing());
  const workshops=['design','equipment','xfer','inspectHub'];
  const needsLine=()=>idx>=6&&!['voices','fare'].includes(active()?.id);
  // 保存稳定的步骤名。旧版六步已通关的存档可以直接补学新章节。
  const firstMissing=()=>main.findIndex(a=>!p.done.includes(a.id));
  const courseNames=()=>[
    t('站台、站口和高峰','Layout and exits'),t('组数与通行能力','Capacity'),t('反向与直连','Compare paths'),t('延长线与步行圈','Walk radius'),
    t('断面、配车与间隔','Peak service'),t('用地和可达岗位','Land and jobs'),t('估算后还原','Preview and reset'),t('分时与往返','Return trip')
  ];
  const old = ['intro','move','pop','station','line','confirm','run','inspect','river','xfer','layers','follow','netmap','money','done'];
  const rename = { pop:'look',river:'line',result:'run',goal:'fleet',app:'fleet',inspect:'city',flow:'city',layers:'city',
    'adv-cong':'city','adv-fac':'city',gapview:'city',tasks:'city',journey:'voices','adv-fare':'fare',money:'fare',follow:'expand',netmap:'expand' };
  const titles = () => t('青湾的第一条地铁','Qingwan’s first metro');
  const startText = () => t('每天从南岸去老城上班，刚到青江大桥就堵住了。要是有地铁就好了。','I get stuck on Qingjiang Bridge on my way to Old Town every morning. I wish we had a metro.');
  const answer = mode => mode==='faster'
    ? t('今天坐地铁过江了。早高峰不用在桥头排队，还能多睡几分钟！','I took the metro today. No queue at the bridge, and a few more minutes in bed!')
    : mode==='riders' ? t('南岸终于能坐地铁去老城了。明天我想换个入口试试，看看能不能少走点路。','We can take the metro across the river! Tomorrow I’ll try a different entrance to cut the walk.')
    : t('两岸通车了！我正查从家门口到车站怎么走最方便。','The line is open! I’m checking the best way to walk to the station.');
  function migrate(p) {
    if (!Array.isArray(p.done)) p.done=[];
    if (!Array.isArray(p.skipped)) p.skipped=[];
    if (p.qw===1) return;
    const sid=p.stepId||old[p.step||0]||'intro';
    const done=new Set(p.done.filter(id=>ids.includes(id)));
    if (p.done.includes('look') || ['station','line','confirm','run','result'].includes(sid)) done.add('move');
    if (p.done.includes('journey')) done.add('voices');
    if (p.done.includes('adv-fare')) done.add('fare');
    if (p.carried===undefined) p.carried=p.done.slice();
    p.stepId=rename[sid]||sid;
    if (p.complete || sid==='done' || extra.some(s=>s.id===p.stepId)) {
      p.complete=true;
      if (sid==='done'||p.cardSeen||p.done.includes('run')) main.slice(0,6).forEach(s=>done.add(s.id));
    }
    if(sid==='result'&&p.done.includes('run')) p.stepId='run';
    if(p.stepId==='done')p.complete=true;
    p.done=[...done];p.qw=1;
  }
  let ui,g,p,el,idx=-1,ctx={},mini=false,marked,inline,stamp='',nextCheck=0,dirty=false,review=false;
  let activeAt=0,doneAt=0,scene=null,controller=false,lastButtons=[],padTime=0,modal=null;
  const live = () => !!el && CM.game===g;
  const small = () => !!ui.compact?.()||document.documentElement.classList.contains('map-compact')||innerWidth<740||innerHeight<510;
  const active = () => lessons[idx];
  const net = () => g.draft?.net||g.net;
  const stations = n => Object.values(n.stations).filter(s=>!s.v);
  const place = label => { const a=CM.DATA.places.find(x=>x[0]===label); return {x:a[1],y:a[2]}; };
  const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const region = s => g.city.regionAt(s.x,s.y)?.id;
  const south = s => !s.v && (region(s)==='nanan'||region(s)==='tech');
  const north = s => !s.v && (region(s)==='oldtown'||['钟楼','府前','青年路'].some(n=>dist(s,place(n))<=3));
  const connects = stops => stops.some(south)&&stops.some(north);
  const best = (a,pt) => a.reduce((x,s)=>!x||dist(s,pt)<dist(x,pt)?s:x,null);
  const home = n => best(stations(n).filter(south),place('南岸'));
  const route = () => g.compiled.routes.find(r=>connects(r.stIds.map(id=>g.net.stations[id]).filter(Boolean)));
  function draftLine(n) {
    for(const lid of Object.keys(n.lines)){
      const topo=M.lineTopo(n,lid);
      if(topo.topo!=='invalid'&&topo.routes.some(r=>connects(r.st.map(id=>n.stations[id]).filter(Boolean))))return lid;
    }
    return null;
  }
  function snapshot(n) {
    return M.withSegIndex([n],()=>{
      const line=draftLine(n),stops=stations(n),lines=new Map();
      for(const s of stops)if(!s.portal)lines.set(s.id,M.stationLines(n,s.id));
      const served=stops.filter(s=>lines.get(s.id)?.length);
      const hub=served.find(s=>lines.get(s.id).length>1&&(!line||lines.get(s.id).includes(line)))?.id;
      let xfer=hub;
      if(!hub)for(const {a,b} of Object.values(n.links||{})){
        const la=lines.get(a)||[],lb=lines.get(b)||[];
        if((!line||la.includes(line)||lb.includes(line))&&la.some(i=>lb.some(j=>j!==i))){xfer=la.includes(line)?a:b;break;}
      }
      // 原端点和新增实体站必须相邻，允许两站之间有虚拟转弯节点。
      const extended=active().id==='expand'&&p.extensionEnds.some(([id,lid])=>
        n.lines[lid]&&M.lineTopo(n,lid).routes.some(r=>{
          const real=r.st.filter(k=>n.stations[k]&&!n.stations[k].v),i=real.indexOf(id);
          return i>=0&&[real[i-1],real[i+1]].some(k=>k!=null&&!p.extensionStops.includes(k));
        }));
      return {s:home(n),line,count:Object.keys(n.segments).length,hub,xfer,served,extended};
    });
  }
  function network() {
    const n=net(), v=g.draft?.ver??-1;
    if (ctx.net!==n||ctx.ver!==v||ctx.nv!==g.netVersion||ctx.comp!==g.compiled) {
      if(ctx.net&&ctx.issue){ctx.issue=null;dirty=true;}
      ctx.net=n;ctx.ver=v;ctx.nv=g.netVersion;ctx.comp=g.compiled;
      ctx.map=snapshot(n);ctx.built=g.draft?snapshot(g.net):ctx.map;
      ctx.route=route();ctx.map.closed=!!g.draft&&!!g.draftEval()?.conflicts.length;
    }
    return ctx.map;
  }
  function save() {
    if(!g||CM.game!==g)return;
    g.touch();ui.markUnsaved();ui.scheduleAutosave();
  }
  function setDone(id) {
    if(!p.done.includes(id))p.done.push(id);
    p.skipped=p.skipped.filter(k=>k!==id);
  }
  function rollBack(n) {
    if(n<2||n>5)return n;
    if(route())return 5;
    if(n>=3&&!home(net())&&!draftLine(net()))return 2;
    if(n>=4&&!draftLine(net()))return 3;
    if(n===5)return 4;
    return n;
  }
  // 仅青湾教学保存练习草案。复原到未确认状态，撤销一次可以回到已建设的线网。
  function canPractice(game) {
    return game?.mapId==='tutorial'&&game.tutorial?.qw===1&&!game.tutorial.dismissed&&!!game.draft&&!game.draft.liveSnap;
  }
  function pack(game) {
    if(!canPractice(game))return game.tutorial?{...game.tutorial}:null;
    const result={...game.tutorial};
    if(game.draftEval()?.changed)result.practice=M.clone(game.draft.net);
    return result;
  }
  function restorePractice() {
    const n=p.practice;delete p.practice;
    if(!n||g.draft||g.mapId!=='tutorial')return;
    try {
      if(!n.stations||!n.lines||!n.segments||!Number.isSafeInteger(n.nextId)||n.nextId<1||M.validate(n))throw Error();
      for(const [id,s] of Object.entries(n.stations))
        if(s.id!==id||!Number.isFinite(s.x)||!Number.isFinite(s.y)||g.city.cellAt(s.x,s.y)<0)throw Error();
      for(const [id,s] of Object.entries(n.segments))
        if(s.id!==id||!Array.isArray(s.pts)||s.pts.some(a=>!Number.isFinite(a?.[0])||!Number.isFinite(a?.[1])))throw Error();
      if(Object.entries(n.lines).some(([id,l])=>l.id!==id)||Object.values(n.links||{}).some(l=>!n.stations[l.a]||!n.stations[l.b]))throw Error();
      const copy=M.clone(n);
      M.evaluate(copy,g.net,g.city,g.clock.y);
      const edit=g.edit(d=>{for(const key of Object.keys(d))delete d[key];Object.assign(d,copy);});
      if(edit?.error)throw Error(edit.error);
    }catch{
      if(g.draft)g.cancelDraft();
      ui.toast(t('练习草案无法恢复，已保留建成线路。','Could not restore the practice plan. Built lines are safe.'),'info');
    }
  }
  const sample = d => d&&[d.metro,d.metroShare,d.commute].every(Number.isFinite)?
    {metro:d.metro,metroShare:d.metroShare,commute:d.commute}:null;
  function results() {
    const r=g.impactReport,ready=r?.status==='done'&&r.version===g.opsVersion;
    const after=ready?sample(r.draft):!g.model.dailyStale&&g.model.trafficReady()?sample(g.model.daily):null;
    const before=ready?sample(r.base):sample(p.before);
    return {before,after,mode: !after||after.metro<1?'open':before&&before.commute-after.commute>=.05?'faster':'riders'};
  }
  function citizen(game) {
    const a=game.tutorial;
    if(!a?.qw||game.mapId!=='tutorial'||a.dismissed&&!a.outcome||game.ym()-a.postMonth>2)return null;
    const r=a.outcome;
    if(r&&!game.compiled.routes.some(x=>x.lineId===r.line))return null;
    if(!r&&a.complete&&game.compiled.routes.length)return {message:answer('open'),positive:true};
    return {message:r?answer(r.mode):startText(),positive:!!r,line:r?.line};
  }

  // 推荐位置随玩家先画的线路移动。避开水面、已有站和保护地块。
  function legal(x,y,n=net(),type='underground'){
    for(const id in n.stations)if(dist(n.stations[id],{x,y})<1.12)return false;
    return M.checkSite(g.city,x,y,type).ok;
  }
  function nearby(pt,n=net(),filter=()=>true,type='underground'){
    for(let k=0;k<=8;k++)for(let i=0;i<(k?12:1);i++){
      const a=i*Math.PI/6,r=k*.42,q={x:pt.x+Math.cos(a)*r,y:pt.y+Math.sin(a)*r};
      if(filter(q)&&legal(q.x,q.y,n,type))return q;
    }
    return null;
  }
  function extension(n) {
    const rt=ctx.route||g.compiled.routes[0];
    if(!rt)return null;
    const a=rt.stIds.map(id=>n.stations[id]).filter(Boolean);
    if(a.length<2)return null;
    for(const list of [a,a.slice().reverse()]){
      const s=list.at(-1),b=list.at(-2),len=dist(s,b);
      if(len<.1)continue;
      const goal=nearby({x:s.x+4.4*(s.x-b.x)/len,y:s.y+4.4*(s.y-b.y)/len},n);
      if(goal)return {s,goal,lid:rt.lineId};
    }
    return null;
  }
  function interchange(n) {
    const rt=ctx.route||g.compiled.routes[0];
    if(!rt)return null;
    const f=CM.Fac?.byId('qw_hosp'),door=f&&CM.Fac.entries?.(f,g.city)?.[p.gate||0];
    const dest=door||place('青年路');
    const stops=rt.stIds.map(id=>n.stations[id]).filter(s=>s&&!s.v);
    if(!stops.length)return null;
    // 优先接到离医院入口最近的老线站，替代方案仍通过原有几何冲突校验。
    const s=best(stops.filter(x=>north(x)&&dist(x,dest)>1.35),dest)||stops[Math.floor(stops.length/2)];
    const a=nearby(dest,n,q=>dist(q,s)>1.45)||nearby({x:s.x+5.2,y:s.y+.3},n);
    if(!a)return null;
    return {s,a};
  }
  function guidePoints(){
    const n=net(), m=network(), chain=n.stations[ui.tools.chain];
    const key=[idx,ctx.ver,ctx.nv,ui.tools.chain,ui.tools.lineChoice,ui.tools.buildType].join('|');
    if(ctx.ptsKey===key)return ctx.pts;
    const a=m.s||nearby(place('南岸'),n,south)||place('南岸');
    const c=best(stations(n).filter(north).filter(s=>dist(s,place('钟楼'))<3),place('钟楼'))||
      nearby(place('钟楼'),n,north)||place('钟楼');
    const b=best(stations(n).filter(s=>dist(s,place('滨江'))<1.75),place('滨江'))||nearby(place('滨江'),n)||place('滨江');
    let pts=[a,b,c],next=a;
    if(idx===3){
      const list=Object.values(n.lines).map(l=>M.lineTopo(n,l.id).stations.map(id=>n.stations[id]).filter(s=>s&&!s.v));
      const partial=list.find(row=>row.some(south)&&!row.some(north));
      if(chain){
        const row=list.find(row=>row.some(s=>s.id===chain.id)&&row.some(south));
        if(row){next=c;pts=[chain,c];}
        else if(!south(chain)){next=a;pts=[chain,a];}
        else if(dist(chain,b)<2.5){next=c;pts=[chain,c];}
        else {next=b;pts=[chain,b,c];}
      }else if(partial){next=best(partial,c);pts=[a,next,c];}
    }else if(active()?.id==='expand'){
      const x=extension(n);if(x){pts=[x.s,x.goal];next=chain?x.goal:x.s;}
    }else if(['xfer','branch'].includes(active()?.id)){
      const x=interchange(n);if(x){pts=[chain||x.a,x.s];next=chain?x.s:x.a;}
    }
    ctx.ptsKey=key;
    return ctx.pts={pts,next};
  }
  const BTN=(cls,label,fn,icon)=>h('button',{class:'qw-'+cls,type:'button',onclick:fn,'aria-label':label},icon?ic(icon):null,h('span',null,label));
  const glyph=(name,label,fn)=>h('button',{class:'qw-glyph',type:'button',onclick:fn,'aria-label':label,'data-tip':label},ic(name,16));
  function unmark(){
    marked?.classList.remove('qw-glow');
    marked=null;
  }
  function mark(button){
    if(marked===button&&(!button||button.classList.contains('qw-glow')))return;
    unmark();marked=button;
    if(!marked?.isConnected)return;
    marked.classList.add('qw-glow');
    if(marked.closest('.mc-content,.mc-rail,.vx-rail,#layerPanel,.mc-tabs,.mc-table,.vx-tl'))marked.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  }
  const visible=b=>!!b&&b.isConnected&&b.getClientRects().length&&!b.closest('.hidden,[hidden]');
  const isAim=()=>ui.tools.tool==='station'&&ui.mapShell?.aim&&!ui.mapShell.aim.hidden;
  const idle=()=>!ui.tools.ptr&&!ui.tools.drag&&!ui.tools.platDrag&&!g.draft?.liveSnap&&!ui.tools.touches?.size;
  function position(){
    if(!el||el.hidden||idx<0)return;
    const v=ui.viewport?.()||{left:0,right:innerWidth,top:0,bottom:innerHeight};
    const hud=ui.top.getBoundingClientRect(),bottom=Math.min(ui.toolbar.getBoundingClientRect().top,visible(ui.bstack)?ui.bstack.getBoundingClientRect().top:innerHeight);
    const lo=Math.max(v.top+5,hud.bottom+6),wide=(v.right-v.left)>610;
    const right=visible(ui.right)&&!ui.right.classList.contains('closed')?ui.right.getBoundingClientRect():null;
    const side=right&&right.left>innerWidth*.28?right.left:v.right;
    // 竖屏关闭车站面板时左侧工具栏会晚一帧恢复，给它预留固定位置，避免下一步按钮横跳。
    const portrait=innerHeight>=innerWidth&&document.documentElement.classList.contains('map-compact');
    const dx=portrait?v.left+59:visible(ui.dock)?ui.dock.getBoundingClientRect().right+6:v.left+8;
    const x=(wide||dx<v.left+88)?dx:v.left+6;
    // 短横屏的建站准星固定在屏幕中轴，保留整圈手指操作空间。
    const aimLimit=isAim()&&ui.mapShell.y<lo+118?ui.mapShell.x-x-28:Infinity;
    const short=small()&&innerWidth>innerHeight&&innerHeight<470;
    const width=Math.min(mini?155:small()?(wide?250:short?232:326):330,side-x-7,Math.max(167,aimLimit));
    const room=(right&&right.left<=innerWidth*.28?Math.min(right.top,bottom):bottom)-lo-7;
    if(room<(mini?40:70)||width<(mini?90:167)){if(!el.style.visibility)el.style.visibility='hidden';return;}
    const pos=[x,lo,width,room,small(),innerHeight].join('|');
    if(ctx.position===pos&&!el.style.visibility)return;
    ctx.position=pos;
    el.style.visibility='';
    el.style.setProperty('--qw-x',Math.round(x)+'px');
    el.style.setProperty('--qw-y',Math.round(lo)+'px');
    el.style.setProperty('--qw-w',Math.round(width)+'px');
    el.style.setProperty('--qw-h',Math.round(room)+'px');
    el.classList.toggle('qw-compact',small()||room<188);
    el.classList.toggle('qw-low',room<99||innerHeight<460);
    const hh=el.offsetHeight;
    if(ctx.h!==hh){ctx.h=hh;document.documentElement.style.setProperty('--coach-h',hh+'px');}
  }
  // 取景和缩放共用同一块可点击区域。短横屏优先使用说明卡右侧，窄竖屏使用卡片下方。
  function guideBounds(){
    const R=ui.R,map=ui.mapViewport(),block=el.getBoundingClientRect();
    if(!el.hidden&&!mini&&block.width&&el.style.visibility!=='hidden'){
      if(map.x1-block.right>Math.min(188,R.w*.38)&&R.w>R.h)
        map.x0=Math.max(map.x0,block.right+6);
      else map.y0=Math.max(map.y0,block.bottom+6);
    }
    if(map.x1-map.x0<96){map.x0=R.w*.15;map.x1=R.w*.92;}
    if(small()){
      if(drawing())map.y1=Math.min(map.y1,R.h-(R.h<480?135:188));
      if(visible(ui.brDock)){
        const dock=ui.brDock.getBoundingClientRect();
        if(dock.left<(map.x0+map.x1)/2+68){
          if(dock.left-map.x0>=142)map.x1=Math.min(map.x1,dock.left-8);
          else if(dock.top-map.y0>92)map.y1=Math.min(map.y1,dock.top-8);
        }
      }
    }
    return map;
  }
  function frame(point,zoom,aim=false,dur=.55,map=guideBounds()) {
    if(!point||!live()||!idle())return;
    const R=ui.R,c=R.cam;
    const x=aim&&isAim()?ui.mapShell.x:(map.x0+map.x1)*.5;
    const y=aim&&isAim()?ui.mapShell.y:(map.y0+map.y1)*.5;
    R.flyTo(point.x,point.y,zoom,reduced()?.01:dur);
    if(c.fly){c.fly.screen={x,y,h:aim&&isAim()?ui.tools.buildH():0};c.fly.tutorial=true;}
  }
  function locate(){
    if(!live())return;
    const s=active()?.id;
    if(!s)return;
    if(ui.layerPanelOpen())ui.toggleLayerPanel(false);
    if(ui.stack.length)ui.closePanel(true);
    const {pts,next}=guidePoints();
    if(s==='station')frame(next,34,true);
    else if(drawing())overview(pts);
    else if(s==='access')frame(place('青年路'),36);
    else if(workshops.includes(s)&&targetStation())frame(targetStation(),36);
    else if(s==='city')frame(place('青年路'),32);
    else if(s==='look'||s==='move'||s==='voices')overview(pts);
    else {const st=stations(net());if(st.length)overview(st);else overview(pts);}
  }
  function overview(pts){
    const xs=pts.map(s=>s.x),ys=pts.map(s=>s.y);
    const x=Math.min(...xs),y=Math.min(...ys),dx=Math.max(...xs)-x,dy=Math.max(...ys)-y;
    const vp=guideBounds(),width=vp.x1-vp.x0,height=vp.y1-vp.y0;
    frame({x:x+dx/2,y:y+dy/2},U.clamp(Math.min(width/(dx+6),height/(dy+5)),7,32),false,.55,vp);
  }
  function draw(c,R){
    if(!live()||R!==ui.R||el.hidden||doneAt||review||mini||ui.blocking()||CM.Follow?.active()||!ctx.pts)return;
    const s=active()?.id;
    if(!onMap()||ctx.map?.closed||s==='expand'&&!ctx.cover)return;
    const {pts,next}=ctx.pts;
    if((s==='xfer'&&ctx.map.hub)||(s==='branch'&&ctx.map.xfer)||(s==='expand'&&ctx.map.extended)||s==='line'&&ctx.map.line&&!(ui.tools.chain&&dist(net().stations[ui.tools.chain]||{},place('钟楼'))>3.3))return;
    const list=s==='station'?[next]:pts;
    const now=R.time||0,soft=reduced(),pulse=soft?.4:.5+.5*Math.sin(now*3.1);
    const xy=list.map(a=>R.P(a.x,a.y,0,{}));
    c.save();c.lineJoin='round';c.lineCap='round';
    if(xy.length>1){
      c.beginPath();xy.forEach((v,i)=>i?c.lineTo(v.x,v.y):c.moveTo(v.x,v.y));
      c.strokeStyle='rgba(255,255,255,.82)';c.lineWidth=5;c.stroke();
      c.strokeStyle='rgba(20,116,196,.84)';c.lineWidth=3;c.setLineDash([8,7]);c.lineDashOffset=soft?0:-now*13;c.stroke();c.setLineDash([]);
    }
    xy.forEach((v,i)=>{
      const a=list[i],hot=next===a,activePoint=hot&&idx>=2;
      const rad=activePoint?16+3*pulse:8;
      if((idx<2&&i!==1)||s==='station'){
        c.beginPath();c.arc(v.x,v.y,Math.max(20,Math.min(80,2*R.z)),0,2*Math.PI);
        c.fillStyle=i===0?'rgba(23,152,141,.16)':'rgba(226,140,51,.17)';c.fill();
        c.setLineDash([4,5]);c.lineWidth=1.6;c.strokeStyle=i===0?'#0b9086':'#ce721b';c.stroke();c.setLineDash([]);
      }
      c.beginPath();c.arc(v.x,v.y,rad,0,Math.PI*2);
      c.lineWidth=5;c.strokeStyle='rgba(255,255,255,.92)';c.stroke();
      c.lineWidth=2.5;c.strokeStyle=activePoint?'#0a927f':'#2366ad';c.stroke();
      if(!a.id){c.fillStyle=activePoint?'rgba(20,176,140,.2)':'rgba(44,134,222,.2)';c.fill();}
      if(idx<2||activePoint&&!isAim()){
        const title=idx<2?[t('南岸 · 住宅','Homes'),t('滨江','Riverside'),t('老城 · 工作','Jobs')][i]:
          s==='station'?t('建议站位','Suggested stop'):a.id?t('点这座站','Select stop'):t('建议站位','Suggested stop');
        c.font='600 12px system-ui';c.textBaseline='middle';c.textAlign='center';
        const w=c.measureText(title).width+18,l=v.x+w+22<R.w?v.x+rad+6:v.x-w-rad-6;
        c.fillStyle='rgba(15,47,79,.93)';c.beginPath();
        if(c.roundRect)c.roundRect(l,v.y-11,w,22,9);else c.rect(l,v.y-11,w,22);
        c.fill();c.fillStyle='#fff';c.fillText(title,l+w/2,v.y);
      }
    });
    if(scene){
      const v=R.P(scene.x,scene.y,0,{});
      c.beginPath();c.arc(v.x,v.y,28+4*pulse,0,2*Math.PI);c.lineWidth=4;c.strokeStyle='#ee9f36';c.stroke();
    }
    c.restore();
  }

  // 演示先在副本上试建。禁止删除玩家线路、绕过冲突校验或代替玩家确认建设。
  function plan(id) {
    network();
    if(!idle()||g.jumping||g.pending)return;
    const n=M.clone(net());
    if(ctx.map.closed){ui.showConflicts();return;}
    let added=false;
    function stop(pt){
      if(!pt)return null;
      if(pt.id)return n.stations[pt.id];
      if(!legal(pt.x,pt.y,n))return null;
      const sid=M.addStation(n,pt.x,pt.y,{type:'underground',size:'M'},g.city);
      added=true;return n.stations[sid];
    }
    function join(lid,a,b){
      if(!a||!b||M.addSegment(n,lid,a.id,b.id,[],'underground').error)return false;
      added=true;return true;
    }
    function add(){
      if(id==='expand'){
        const x=extension(n);return x&&join(x.lid,x.s,stop(x.goal));
      }
      if(id==='xfer'||id==='branch'){
        const x=interchange(n);if(!x)return false;
        const l=M.newLine(n);
        return join(l,stop(x.a),x.s);
      }
      const a=home(n)||stop(nearby(place('南岸'),n,south));
      if(!a)return false;
      if(id==='station')return true;
      const goal=place('钟楼');
      let c=best(stations(n).filter(s=>north(s)&&dist(s,goal)<1.9),goal);
      // 若已经画到北岸，沿现有端点接到老城，尽量保留玩家的选择。
      for(const lid of M.stationLines(n,a.id)){
        const ends=M.lineTopo(n,lid).stations.map(k=>n.stations[k]).filter(s=>s&&s.id!==a.id&&!s.v);
        const end=best(ends,goal);
        if(end&&dist(end,goal)<7)return join(lid,end,c||stop(nearby(goal,n,north)));
      }
      const lid=M.newLine(n);
      const mid=place('滨江');
      const b=best(stations(n).filter(s=>s!==a&&s!==c&&dist(s,mid)<1.7),mid)||stop(nearby(mid,n));
      c=c||stop(nearby(goal,n,north));
      return b?join(lid,a,b)&&join(lid,b,c):join(lid,a,c);
    }
    if(!add()||!added||M.validate(n)||M.evaluate(n,g.net,g.city,g.clock.y).conflicts.length){
      ctx.issue=t('原草案已保留。试着撤销上次操作，再沿虚线接到另一岸。','Your plan is unchanged. Undo the last edit or extend toward the other bank.');
      ui.toast(ctx.issue,'info');dirty=true;locate();return;
    }
    ui.tools.setTool('select');
    const res=g.edit(d=>Object.assign(d,n));
    if(res?.error){ui.toast(res.error,'bad');return;}
    network();ui.tools.syncDraft();ui.renderToolbar();
    const places=stations(n);overview(places);
    if(!reduced())places.slice(-3).forEach((s,i)=>ui.R.addFx('ripple',s.x,s.y,{type:s.type,delay:.25*i}));
    ctx.issue=null;dirty=true;
  }
  const act = (text,button,doIt,tag) => ({text,button,doIt,tag});
  const pass = (text) => ({text,ok:true});
  const ops = sel=>ui.opsApp?.el.querySelector(sel);
  const voice = sel=>ui.voApp?.el.querySelector(sel);
  const layer = (id,title)=>act(ui.layerPanelOpen()?title:t('打开「图层」','Open Layers'),ui.layerPanelOpen()?ui.dockBtns[id]:ui.layerBtn,
    ()=>{ui.setLayer(id);ui.toggleLayerPanel(false);});
  const placeLine=()=>act(t('选底部的「绘线」','Select Draw line'),ui.tbtns.line,()=>ui.tools.setTool('line'));
  function confirmation() {
    const T=ui.tools;
    if(T.chain)return act(t('点「完成」结束绘线','Tap Finish to end the line'),ui.toolopts.querySelector('[data-act="build.finish"]'),()=>T.endChain());
    if(ctx.map.closed)return act(t('点红色冲突，查看修正方法','Check the red conflict notice'),ui.draftbar.querySelector('.cfbadge'),()=>ui.showConflicts());
    const btn=ui.draftbar.querySelector('.btn.primary');
    if(!g.draft)return act(t('请先把两岸接在同一条线上','Connect both banks on one line'),null,()=>go(3));
    const pred=g.draft.pred;
    let message=t('看草案造价，点「确认建设」','Check the cost, then confirm');
    if(pred?.state==='done'&&Number.isFinite(pred.result?.draft?.metro))message=t('预计日客流 ','Est. daily riders ')+U.fmtPeople(pred.result.draft.metro)+t('，确认建设',' · Confirm');
    if(btn?.disabled)message=g.canConfirm().reason||message;
    return act(message,btn,()=>{
      if(!ui.topIs(['build']))ui.openPage('build',null,{root:true});
      else ui.closePanel(true);
    },'confirm');
  }
  function service() {
    const rt=ctx.route;
    if(!rt)return act(t('先确认连接两岸的线路','Confirm the crossing first'),null,()=>go(rollBack(5)));
    if(g.fleet&&!g.fleet.trains.some(train=>train.line===rt.lineId)){
      ctx.running=0;delete p.startedLine;
      return act(t('这条线还没配车，去地铁芯检查','Assign a train before departure'),ui.opsDock,()=>ui.openOpsApp('lines',rt.lineId),'trains');
    }
    if(!ctx.running&&g.speed<=0)return act(t('点 ▶ 启动时间，看第一班车','Press ▶ to start service'),ui.tbtns.pause,()=>ui.setSpeed(1));
    if(!ctx.running){
      ctx.running=performance.now();p.startedLine=rt.lineId;save();
    }
    const elapsed=performance.now()-ctx.running;
    if(!ctx.followTried&&elapsed<3500&&!reduced()&&CM.Settings.get('agents')!==false&&idle()&&!ui.blocking()&&!CM.Follow?.active()&&!ui.stack.length&&!g.draft){
      const train=CM.agents?.trains?.find(a=>!a.dying&&a.g?.rt?.lineId===rt.lineId);
      if(train){ctx.followTried=true;ctx.autoTrain=train;CM.Follow.start(train);ctx.followAt=performance.now();}
    }
    if(ctx.autoTrain&&(!CM.Follow?.active()||ui.R.follow!==ctx.autoTrain))ctx.autoTrain=null;
    if(ctx.autoTrain&&performance.now()-ctx.followAt<2400)return act(t('第一班列车出发了','The first train is away'),null,()=>conclude());
    stopFollow();
    if(elapsed>(reduced()?420:ctx.followTried?1100:2500)&&!ui.blocking()&&!g.draft&&idle()&&!CM.Follow?.active())return pass(t('两岸通车了','The banks are connected'));
    return act(t('观察乘客上车，也可以先看成果','Watch service or view results'),null,()=>conclude(),'report');
  }
  function action() {
    const s=active().id,T=ui.tools,m=network(),n=net(),o=ui.opsApp?.state();
    const next=onMap()?guidePoints().next:null;
    if(idx>=2&&idx<5&&ctx.route&&!g.draft)return pass(t('跨江线路已开通','Your line is running'));
    if(s==='move'){
      if(ctx.moved||m.s||m.line)return pass(t('南岸和老城隔江相望','Old Town is across the river'));
      if(scene)return act(scene.name,null,()=>tourStop(true));
      return act(controller?t('用左摇杆平移，A 继续','Pan with the left stick · A to continue'):small()?t('拖动地图，双指缩放看两岸','Drag or pinch to explore'):t('拖动地图或滚动滚轮看两岸','Drag the map or scroll to zoom'),null,()=>{overview(ctx.pts.pts);ctx.moved=true;});
    }
    if(s==='look')return ui.layer==='gap'||m.line?pass(t('颜色越深，出发的人次越多','Darker areas have more departures')):layer('gap',t('选「地铁服务缺口」','Choose Service gaps'));
    if(s==='station'){
      if(m.s)return pass(t('南岸有站了，下一步连接老城','South Bank stop planned'));
      if(T.tool!=='station'||T.stationMode!=='station')return act(t('点底部的「建站」','Choose Build station'),ui.tbtns.station,()=>{T.stationMode='station';T.setTool('station');ui.renderToolOpts();});
      if(isAim()){
        const w=T.world(ui.mapShell.x,ui.mapShell.y,T.buildH()),check=T.siteCheck(w);
        if(!ctx.aimed&&!ui.R.cam.fly&&idle()){ctx.aimed=true;frame(next,34,true);}
        if(!check.ok)return act(check.msg+t('，点定位换到岸边',' · locate a safe site'),null,locate);
        if(!south(w)&&!ui.R.cam.fly)return act(t('准星还没到南岸，点定位','Move the crosshair to South Bank'),null,locate);
        return act(t('准星对准南岸，点「在此建站」','Aim at South Bank and tap Place here'),ui.mapShell.place,()=>plan('station'));
      }
      return act(t('点南岸光圈，在住宅附近建站','Click the South Bank marker'),null,()=>plan('station'));
    }
    if(s==='line'){
      if(m.line&&!m.closed&&!T.chain)return pass(t('两岸已经连成一条线','Your plan connects both banks'));
      if(m.line&&T.chain&&n.stations[T.chain]&&north(n.stations[T.chain])&&dist(n.stations[T.chain],place('钟楼'))>3.3)
        return act(t('可再点钟楼设站，或点「完成」','Add Bell Tower or tap Finish'),ui.toolopts.querySelector('[data-act="build.finish"]'),()=>T.endChain());
      if(m.line||m.closed)return confirmation();
      if(!m.s&&!T.chain)return act(t('先补一座南岸站','Add a South Bank stop first'),ui.tbtns.station,()=>go(2));
      if(T.tool!=='line')return placeLine();
      if(T.pointMode)return act(t('关闭转弯点模式，继续设站','Turn off bend mode to add stops'),ui.toolopts.querySelector('[data-point="bend"]'),()=>{T.pointMode='';ui.renderToolOpts();});
      const text=!T.chain?t('点高亮车站作为起点','Tap the highlighted starting stop'):
        south(next)?t('过江，接到南岸居民区','Connect to South Bank'):
        dist(next,place('滨江'))<1.7?t('过江，在滨江点一下设站','Tap Riverside across the river'):t('在钟楼一带点一下，连到老城','Tap near Bell Tower in Old Town');
      return act(text,null,()=>plan('line'));
    }
    if(s==='confirm')return ctx.route?pass(t('线路已建成','Line built')):!m.line?act(t('先连通南岸与老城','Connect both banks first'),null,()=>go(rollBack(4))):confirmation();
    if(s==='run')return service();
    return practiceAction(s,T,m,o);
  }

  const viewTask=(text,fn,button=null,tag='open')=>act(text,button,fn,tag);
  const topPage=kind=>ui.topIs([kind])&&ui.stack.at(-1);
  const selectedStop=()=>ctx.built.served.find(st=>st.id===topPage('station')?.id);
  function targetStation(){
    const s=active().id, list=ctx.built.served;
    if(s==='xfer'||s==='inspectHub')return g.net.stations[ctx.built.hub||ctx.built.xfer]||list[0];
    if(s==='ridership')return busiest();
    return selectedStop()||list.find(st=>M.stationLines(g.net,st.id).length===1)||list[0];
  }
  // 使用已结算的工作日数据。不在教程里再跑一次交通模拟。
  function busiest(){
    const model=g.model,sd=!model.dailyStale&&(model.stDailyWk||model.stDaily),C=model.net?.C||g.compiled;
    const volume=st=>{const k=C.sIndex.get(st.id);return sd&&k!=null?sd.inn[k]+sd.out[k]+sd.xfer[k]:0;};
    return ctx.built.served.reduce((a,b)=>!a||volume(b)>volume(a)?b:a,null);
  }
  function stationPage(tab,caption){
    const st=selectedStop(),target=targetStation();
    if(!st&&target)return viewTask(t('选一座已通车的车站','Choose a served station'),()=>{
      frame(target,34);ui.openObj('station',target.id,'info');
    });
    const pick=ui.rBody?.querySelectorAll('.urban-tabs button')?.[{build:1,mobility:2,urban:3}[tab]];
    return viewTask(caption,()=>ui.openObj('station',target.id,tab),pick);
  }
  function construction(s,T,m){
    const grow=s==='expand',linked=x=>grow?x.extended:s==='branch'?x.xfer:x.hub;
    if(grow&&!ctx.cover){
      if(ui.layer!=='cover')return layer('cover',t('先选「地铁覆盖」找空白处','Check the coverage gaps'));
      ctx.cover=true;
    }
    if(linked(ctx.built)){
      if(grow){
        if(!ctx.opened){ctx.opened=true;if(ui.layer==='cover')ui.setLayer('none');}
        return ui.layer==='cover'?pass(t('比较新站周围扩大的步行圈','Check the new walking radius')):
          layer('cover',t('再选「地铁覆盖」看延长效果','Check coverage after opening'));
      }
      if(s==='xfer')return stationPractice(s);
      return pass(t('两条线路已连通，可以换乘了','Transfers are now available'));
    }
    if(linked(m)||m.closed)return confirmation();
    if(T.tool!=='line')return placeLine();
    if(T.pointMode)return act(t('关闭转弯点，继续设站','Turn off bend mode'),ui.toolopts.querySelector('[data-point="bend"]'),()=>{T.pointMode='';ui.renderToolOpts();});
    if(T.chain&&!grow&&T.lineChoice===m.line)return act(t('先结束原线，从空地起一条新线','Finish this line. Start a new one on empty land.'),ui.toolopts.querySelector('[data-act="build.finish"]'),()=>T.endChain());
    return act(grow?T.chain?t('在终点外点空地延长线路','Tap beyond the terminal'):t('点高亮的终点站继续绘线','Start from a terminal'):
      T.chain?t('点中原线车站，别只穿过轨道','Tap the old stop, not just its tracks'):t('从空地起一条新线，接到原站','Start on empty land near the marker'),null,()=>plan(s));
  }
  function linePractice(s,o){
    const advanced=s==='fleet',line=o?.view==='line'&&g.net.lines[o.id];
    if(ctx.inspected&&!advanced)return pass(t('已核对配车，缺车时先调入闲车','Check for spare trains before buying'));
    if(advanced&&ctx.inspected){
      if(!o)return viewTask(t('去列车管理看车型和购车顺序','Inspect purchase order in Fleet'),()=>ui.openOpsApp('fleet'),ui.opsDock);
      if(o.view!=='fleet')return act(t('打开「列车管理」查可用车型','Open Fleet to inspect trains'),ops('[data-v="fleet"]'));
      const order=ops('.fo-priority');
      if(order&&!order.open&&!ctx.priority)return act(t('展开「购车优先级」看车型顺序','Expand purchase priorities'),order.querySelector('summary'));
      ctx.priority=true;
      return challenge('reserve',t('高峰缺车，先查什么？','Short at peak. Check what first?'),
        [t('只看售价','Price alone'),t('闲车、速度和编组','Spares, speed and length')],1,
        t('先调合适的闲车，再按优先级购车','Use compatible spares before buying'),t('便宜的车可能跑不够快，或停不进站','Cheap trains may be slow or too long'));
    }
    if(!o)return act(t('点「地铁芯」进入线路管理','Open Lines in the metro app'),ui.opsDock,()=>ui.openOpsApp('lines'),'open');
    if(!line){
      if(o.view==='lines')return viewTask(t('选一条运营线路','Select a running line'),()=>ui.opsApp.go('lines',ctx.route?.lineId||g.compiled.routes[0].lineId),
        [...ui.opsApp.el.querySelectorAll('.mc-table tr[data-lid]')].find(b=>g.net.lines[b.dataset.lid]));
      return act(t('点「线路管理」','Choose Lines'),ops('.mc-nav[data-v="lines"]'));
    }
    if(ctx.lid!==o.id){ctx.lid=o.id;ctx.loads=false;}
    if(o.tab==='info')ctx.loads=true;
    if(!ctx.loads)return act(t('先看「断面客流」找到最挤的一段','Inspect section loads first'),ops('[data-t="info"]'));
    if(o.tab!=='ops')return act(t('再看「列车运营」的间隔与配车','Open Operations to compare trains'),ops('[data-t="ops"]'));
    const key=[o.id,g.opsVersion,g.model.dailyStale,g.ym(),g.fleet?.trains.length].join('|');
    if(ctx.fleetKey!==key){
      ctx.fleetKey=key;
      const info=g.fleet&&CM.Fleet?.lineInfo(g,o.id)||[],a=g.fleet&&CM.Fleet?.trainsOf(g,o.id)?.length||0;
      const b=info.reduce((sum,r)=>sum+r.peakNeed,0),f=info.find(r=>r.per[0]?.f>0)?.per[0].f;
      ctx.peak=!g.model.dailyStale&&f?t('配属 ','Assigned ')+a+t(' 列，高峰需要 ',' · peak need ')+b+t(' 列','')+' · '+t('早高峰首个交路约 ','First AM service ~')+U.fmtNum(60/f,1)+t(' 分钟一班',' min'):
        t('对照配属与高峰需要，留意间隔','Compare assigned and required trains');
    }
    return viewTask(ctx.peak,()=>{ctx.inspected=true;dirty=true;refresh();},ops('.fo-sum'),'checked');
  }
  function challenge(key,question,options,answer,reason,hint){
    if(ctx[key])return pass(reason);
    const task=act(ctx.retry===key?hint:question,null,null,'question');
    task.choices=options.map((label,i)=>BTN('go',label,()=>{
      if(!live()||!task.choices[i].isConnected||doneAt)return;
      if(i===answer){ctx[key]=true;ctx.retry=null;}else ctx.retry=key;
      dirty=true;refresh();if(ui.opsApp||ui.voApp)appTip();
    }));
    return task;
  }
  function farePractice(o){
    if(topPage('finance'))ctx.finance=true;
    if(!ctx.finance)return act(t('先看资金里的收支，找到运营成本','Read operating costs in Finance'),ui.metricEl?.('money'),()=>ui.openPage('finance','ov',{root:true}),'finance');
    if(!o)return act(t('进地铁芯试算票价，不用应用','Preview fares without applying'),ui.opsDock,()=>{ui.closePanel(true);ui.openOpsApp('fare');},'fare');
    if(o.view!=='fare')return act(t('选择「票价管理」','Open Fares'),ops('[data-v="fare"]'));
    const reset=ops('.fe-actions .ghost'),slider=[...ui.opsApp.el.querySelectorAll('.fare-ed input[type=range]')].find(visible);
    if(reset&&!reset.disabled){
      ctx.tested=true;
      return act(t('对照新旧票价，点「还原」','Compare the preview, then reset'),reset,()=>reset.click(),'reset');
    }
    if(!ctx.tested)return act(t('拖动票价滑块，查看预估，不点应用','Move a slider to preview fares'),slider,()=>{
      if(slider){if(+slider.value<+slider.max)slider.stepUp();else slider.stepDown();slider.dispatchEvent(new Event('input',{bubbles:true}));}
    },'try');
    return challenge('cost',t('提高票价，票款一定会增加吗？','Will a fare rise always raise revenue?'),
      [t('不一定','Not always'),t('一定','Yes')],0,t('涨价可能让部分乘客改乘其他交通','Higher fares may drive riders away'),t('别忘了乘客也能换别的出行方式','Riders can choose other modes'));
  }
  // 导航刚算出的行程只读一次。用对应方向的接驳、候车和换乘时间给出建议。
  function tripResult(game,result){
    if(!live()||game!==g||!['journeyCheck','voices'].includes(active()?.id)||review)return;
    const m=result.metro;
    ctx.lastTrip={a:result.from,b:result.to,per:result.per,ok:result.ok};
    if(!result.ok)return;
    if(!m){
      ctx.tripNote=t('没有地铁方案，先查两端步行接驳和线路连通。','No metro route. Check access at both ends and the line connection.');
      return;
    }
    const duration=v=>U.fmtNum(v,1)+t(' 分钟',' min');
    const parts=[
      [(m.walk||0)+(m.feed||0),t('接驳','Access'),t('检查站口和步行路线','Check exits and walking routes')],
      [m.wait||0,t('候车','Waiting'),t('对照发车间隔','Check headways')],
      [(m.xfer||0)+(m.delay||0),t('换乘','Transfers'),t('比较站内路径','Compare transfer paths')]
    ];
    const [v,label,advice]=parts.sort((a,b)=>b[0]-a[0])[0];
    ctx.tripNote=t('地铁全程 ','Metro ')+duration(m.min)+' · '+(v>.05?label+' '+duration(v)+' · '+advice:t('乘车 ','Ride ')+duration(m.ride));
  }
  function tripPractice(s){
    const deep=s==='voices',v=ui.voApp?.el.dataset.view;
    if(ctx.trip&&(!deep||ctx.returned))return pass(ctx.tripNote||t('比较步行、候车和乘车时间','Compare walking, waiting and riding.'));
    if(!v)return viewTask(t('点满意度，打开地铁圈','Open the rider feed via Satisfaction'),()=>ui.openVoicesApp('feed'),ui.satDock);
    if(v==='post')ctx.feed=true;
    if(deep&&!ctx.feed){
      if(v!=='feed')return act(t('去首页找一条乘客动态','Go to the feed'),voice('[data-v="home"]'));
      const post=voice('.vx-post.clickable');
      if(post)return act(t('点开任意一条乘客动态','Open a rider post'),post.querySelector('.vx-act.rep')||post);
      return viewTask(t('暂时没有动态，先查路线','No posts here. Try a trip.'),()=>{ctx.feed=true;ui.voApp.show('nav');});
    }
    if(v!=='nav')return act(t('点「导航」查通勤路线','Select Routes'),voice('[data-v="route"]'));
    const N=ui._nav,A=N?.a,B=N?.b;
    const demo=()=>{
      if(!ui._nav)return;
      const point=n=>({...place(n),name:t(n,n==='南岸'?'South Bank':'Bell Tower')});
      Object.assign(ui._nav,{a:point('南岸'),b:point('钟楼'),next:'a',per:0,fitPending:true});ui.voApp.refresh();
    };
    const hit=ctx.lastTrip;
    const valid=A&&B&&dist(A,B)>.1&&hit?.a===A&&hit.b===B&&hit.per===N.per&&hit.ok;
    if(A&&B&&hit&&!hit.ok)return act(t('路线未算好，稍后再试或用示范','Route unavailable. Try again or use Demo'),null,demo,'demo');
    if(!valid||!deep&&!(south(A)&&north(B)||south(B)&&north(A)))
      return act(deep?t('选两个不同地点，或用示范','Choose two places or use Demo'):t('选南岸和老城两点，或用示范','Choose opposite banks or use Demo'),voice('.nv-map'),demo,'demo');
    if(!deep){ctx.trip=true;p.tripNote=ctx.tripNote;p.tripLanguage=CM.I18n?.get();return tripPractice(s);}
    const pair=[A.x,A.y,B.x,B.y].join('|'),inverse=[B.x,B.y,A.x,A.y].join('|');
    if(ctx.pair!==pair){
      if(ctx.pair===inverse&&ctx.trip){ctx.returned=true;return tripPractice(s);}
      ctx.pair=pair;ctx.period=N.per;ctx.trip=false;
    }
    if(N.per!==ctx.period)ctx.trip=true;
    if(!ctx.trip)return act(t('地点不变，切换时段看候车变化','Keep both points and change period'),voice('.nv-per button:not(.on)'));
    return act(t('点交换起终点，查看返程','Swap the endpoints for the return trip'),voice('.nv-swap'));
  }
  function stationPractice(s) {
    const target=targetStation(),top=topPage('station');
    if(!target)return viewTask(t('先修一座接上线网的站','Build a served station first'),()=>go(rollBack(5)));
    if(s==='inspectHub'&&!ctx.built.xfer)return viewTask(t('先把两条线接起来','Connect two lines first'),()=>go(ids.indexOf('branch')));
    if(ctx.studied&&ctx.station&&g.net.stations[ctx.station]){
      if(s==='inspectHub')return pass(t('已看过剖面和出入口，可在选修里改建','Section and exits inspected'));
      if(s==='xfer')return pass(t('换乘看方向，也要看层差和距离','Check direction, levels and distance'));
      if(ctx.signature&&designKey(net().stations[ctx.station])===ctx.signature)
        return pass(g.draft?t('已加入草案。可撤销或确认建设','In draft. Undo or confirm when ready'):t('改建已确认','Rebuild confirmed'));
    }
    if(!top||target.id!==top.id)return viewTask(s==='xfer'||s==='inspectHub'?t('选中换乘站，点「建设」','Open Build at the interchange'):t('选一座运营站，打开「建设」','Choose a station and open Build'),()=>{
      frame(target,36);ui.openObj('station',target.id,'build');
    });
    const entry=ui.rBody?.querySelector('.station-studio-entry');
    if(!entry)return stationPage('build',t('点「建设」找车站设计','Select Build for station design'));
    return viewTask(t('点「设计车站」进入预览','Tap Design station'),()=>entry.click(),entry,'studio');
  }
  const designKey=st=>st&&U.fnv(JSON.stringify([st.design,st.pf,st.lv,st.pl,st.size,st.type]));
  // 仅在设计器刷新时检查练习。复用校验和客流预览，不在地图帧循环里重新推演。
  function studio(d,submitted=false) {
    if(!live()||review||mini||doneAt||g!==d.g||!workshops.includes(active()?.id))return;
    const id=active().id,hub=id==='xfer'||id==='inspectHub';
    if(!g.net.stations[d.sid]||hub&&d.sid!==(ctx.built.hub||ctx.built.xfer))return;
    if(ctx.studioRoot!==d.root){
      ctx.studioRoot=d.root;ctx.stages={};ctx.studioFocus=null;
      const strip=h('div',{class:'qw-studio',role:'status'},h('b'),h('span'));
      d.root.classList.add('qw-teaching');
      d.root.insertBefore(strip,d.work);ctx.strip=strip;
    }
    const check=ctx.stages,el=ctx.strip,one=k=>d.root.querySelector('[data-st="'+k+'"]');
    const show=(i,total,msg,k)=>{
      const target=one(k);
      if(ctx.studioFocus!==target){
        ctx.studioFocus?.classList.remove('qw-glow');
        if(target){
          target.classList.add('qw-glow');
          if(d.body.contains(target)||d.tabs.contains(target)){
            // 换页和折叠动画也要恢复滚动位置，等面板本次布局完成后再对齐目标。
            requestAnimationFrame(()=>{
              if(!target.isConnected||ctx.studioFocus!==target||d.dead||d.drag)return;
              const box=d.body.contains(target)?d.body:d.tabs;
              const a=target.getBoundingClientRect(),b=box.getBoundingClientRect();
              if(a.height&&(a.top<b.top||a.bottom>b.bottom))box.scrollTop+=a.top-b.top-(b.height-a.height)/2;
              if(a.width&&(a.left<b.left||a.right>b.right))box.scrollLeft+=a.left-b.left-(b.width-a.width)/2;
            });
          }
        }
        ctx.studioFocus=target;
      }
      const step=i+' / '+total;
      if(el.firstChild.textContent!==step)el.firstChild.textContent=step;
      if(el.lastChild.textContent!==msg)el.lastChild.textContent=msg;
    };
    const finish=()=>{
      ctx.studied=true;ctx.station=d.sid;dirty=true;
      if(submitted)ctx.signature=designKey(net().stations[d.sid]);
      recordProgress();
    };
    if(submitted){if(check.ready)finish();return;}
    const total=id==='inspectHub'?3:id==='xfer'?4:id==='equipment'?5:7;
    const say=(n,msg,k)=>{check.stage=n;show(n,total,msg,k);};
    const tab=d.tab,plan=d.plan,initial=d.initial;
    const changed=(a,b)=>JSON.stringify(a)!==JSON.stringify(b);
    if(d.original){
      if(check.compareReady)check.original=true;
      return say(total-1,t('正在看原方案。再点一次回到修改后。','Original shown. Tap again to see your edits.'),'original');
    }
    if(d.place)return say(check.stage||1,t('点预览图放置，或返回取消放置。','Tap to place, or go back to cancel placement.'),'');
    if(d.root.classList.contains('sts-collapsed'))return say(check.stage||1,t('展开编辑栏继续练习。','Restore the editing panel.'),'collapse');
    if(d.preview.error&&d.undo.length)return say(check.stage||1,t('方案有冲突。先修正或撤销，再继续。','Fix the issue or undo your last edit.'),one('repair')?'repair':'undo');
    const exit=tab==='exit',section=d.view==='section',flow=tab==='flow';
    if(id==='inspectHub'){
      if(section)check.section=true;
      if(!check.section)return say(1,t('点剖面。看站厅在站台上方还是下方。','Open Side. Locate the concourse and platforms.'),'view-section');
      if(d.view!=='plan')return say(2,t('切回平面，看看道路在哪一侧。','Return to Plan to find nearby streets.'),'view-plan');
      if(!exit)return say(2,t('打开站口，查看步行道路连接。','Open Exit to check street access.'),'tab-exit');
      finish();return say(3,t('沿街出口更方便。点返回，去试走路线。','Check the street connection. Go back to test a trip.'),'back');
    }
    if(id==='xfer'){
      if(ctx.studied)return say(4,t('已对比。可撤销后返回，或保留改动。','Compared. Undo and go back, or keep your changes.'),d.undo.length?'undo':'back');
      if(tab!=='transfer')return say(1,t('打开换乘，选要比较的两条线。','Open Link and select two lines.'),'tab-transfer');
      if(d.link?.common||!one('transfer-direct')){
        if(!section)return say(2,t('共用站台无需额外通道。切到剖面检查层位。','Shared tracks need no link. Check the levels in Side.'),'view-section');
        finish();return say(4,t('共用站台无需另建通道。返回继续。','Shared platform checked. Go back.'),'back');
      }
      const pair=[d.link?.a,d.link?.b].sort().join('|');
      if(pair!==check.pair){ctx.stages.pair=pair;delete check.reversed;delete check.hall;delete check.direct;}
      if(d.reversePair||!one('reverse-path'))check.reversed=true;
      if(!check.reversed)return say(1,t('点切换方向，比较两侧换乘路径。','Reverse direction and compare the paths.'),'reverse-path');
      const picked=k=>one(k)?.getAttribute('aria-pressed')==='true';
      if(picked('transfer-hall'))check.hall=true;
      if(picked('transfer-direct'))check.direct=true;
      if(!check.hall)return say(2,t('试选站厅，记下平均换乘时间。','Try Via hall. Note the mean walk.'),'transfer-hall');
      if(!check.direct)return say(3,t('试选直连。观察需走多远、跨几层。','Try Direct. Check walking distance and levels.'),'transfer-direct');
      finish();return say(4,t('对比完成。可撤销后返回，也可加入草案。','Compared. Undo and return, or apply your draft.'),d.undo.length?'undo':'back');
    }
    check.ready=false;
    if(id==='design'){
      if(section)check.section=true;
      if(!check.section)return say(1,t('点剖面。找到站台和站厅所在的楼层。','Select Side to see platform and hall levels.'),'view-section');
      const platform=plan.platforms.some((a,i)=>{const b=initial.platforms[i];return !b||a.pf!==b.pf||a.floor!==b.floor||a.width!==b.width;});
      if(!platform){
        if(tab!=='platform')return say(2,t('回到站台页，试试其他站型。','Open Layout to try another platform.'),'tab-platform');
        const pf=plan.platforms[d.platform].pf==='side'?'form-island':'form-side';
        const form=one(pf);
        if(form&&form.getAttribute('aria-disabled')!=='true')return say(2,t('换一种站台形式或层位，观察轨道位置。','Change layout or level. Watch the tracks.'),pf);
        return say(2,t('展开宽度与位置，试调站台宽度。','Open Width & position. Change width.'),one('width-plus')?(one('width-plus').disabled?'width-minus':'width-plus'):'advanced');
      }
      if(d.view==='section')return say(3,t('切回平面，准备调整临街站口。','Switch to Plan to edit street exits.'),'view-plan');
      const doors=plan.exits.some((a,i)=>{const b=initial.exits[i];return !b||a.angle!==b.angle||a.x!==b.x||a.y!==b.y;});
      if(!doors){
        if(!exit)return say(3,t('打开站口，找一处靠近道路的出口。','Open Exit. Find the street-facing side.'),'tab-exit');
        return say(3,t('拖动站口或调朝向，留意道路连接。','Move an exit or adjust its heading.'),plan.exits.length?'exit-angle-plus':'add-exit');
      }
      if(!flow)return say(4,t('打开客流，观察站台负荷和进站步行。','Open Flow. Check load and access time.'),'tab-flow');
      if(d.period==='am')check.morning=true;
      if(!check.morning)return say(4,t('选早高峰，看进站和出站人数。','Select AM and compare entries and exits.'),'period-am');
      if(d.period!=='pm')return say(5,t('切到晚高峰，比较进出站方向。','Switch to PM and compare flows.'),'period-pm');
      check.compareReady=true;
      if(!check.original)return say(6,t('点原方案，对照站台和站口位置。','View original to compare layout and exits.'),'original');
    }else{
      if(!check.load){
        if(!flow)return say(1,t('打开客流，看看哪里负荷最高。','Open Flow. Find the highest load.'),'tab-flow');
        check.load=true;check.period=d.period;
      }
      const relevant=f=>['gate','stairs','escalator','lift'].includes(f.kind);
      const groups=p=>p.facilities.filter(relevant).map(f=>[f.kind,f.count]);
      if(!changed(groups(plan),groups(initial))){
        if(tab!=='facility')return say(2,t('打开设施，找闸机或连接站台的楼梯。','Open Items. Find gates or stairs.'),'tab-facility');
        const item=plan.facilities[d.selected?.i||0];
        if(!item)return say(2,t('选择闸机，在站厅放置一组。','Choose gates and place them in the hall.'),'add-gate');
        if(!relevant(item))return say(2,t('在设施列表选闸机、楼梯、扶梯或电梯。','Pick gates, stairs, escalators or lifts.'),'item');
        return say(2,t('试调一组，留意下方流量与通行能力。','Adjust the group count. Check flow vs capacity.'),item.count<8?'count-plus':'count-minus');
      }
      if(!flow)return say(3,t('回到客流，看排队和通行能力有何变化。','Return to Flow and compare queue and capacity.'),'tab-flow');
      if(d.period!==check.period)return say(3,t('选回刚才的时段再作比较。','Select the same period to compare.'),'period-'+check.period);
      check.compareReady=true;
      if(!check.original)return say(4,t('切到原方案，比较设施布置与改动。','View the original equipment layout.'),'original');
    }
    check.ready=!d.applyBtn.disabled;
    if(!check.ready)return say(total,t('检查提示，保留一处有效改动。','Check warnings and make a valid change.'),'undo');
    const r=d.report,b=d.before,metric=id==='design'?'ingress':'queue';
    const diff=Number.isFinite(b?.[metric]+r?.[metric])?(id==='design'?t('进站 ','Access '):t('排队 ','Queue '))+U.fmtNum(b[metric],1)+' → '+U.fmtNum(r[metric],1)+' min · ':'';
    say(total,diff+t('点加入草案，还可撤销。','Apply to draft. Undo is available.'),'apply');
  }
  function practiceAction(s,T,m,o){
    if(needsLine()&&(!ctx.built.served.length||!ctx.route&&!isCourse()))
      return viewTask(t('先确认一条跨江线','Open a crossing first'),()=>go(rollBack(5)));
    if(s==='ridership'||s==='city'){
      const city=s==='city',st=selectedStop(),page=city?'urban':'mobility';
      if(city){
        if(ui.layer==='jobs')ctx.jobs=true;
        if(ctx.jobs&&ui.layer==='cong')ctx.road=true;
        if(ctx.road&&ui.layer==='dev')ctx.growth=true;
        if(!ctx.jobs)return layer('jobs',t('看「住宅与就业」的分布','Choose Homes and jobs'));
        if(!ctx.road)return layer('cong',t('对照「道路拥堵」找瓶颈','Compare congestion'));
        if(!ctx.growth)return layer('dev',t('选「城市发展」找潜力街区','Look for growth potential'));
      }else{
        if(ui.layer==='station')ctx.flow=true;
        if(!ctx.flow)return layer('station',t('打开「车站客流」找忙碌的站','Choose Station traffic'));
      }
      if(!st||ui._tab?.station!==page)return stationPage(page,city?t('点「发展」查站区潜力','Open Growth'):t('点「客流」查进站和出站','Open Traffic'));
      if(city)return challenge('growthAnswer',t('想带动站区发展，优先关注什么？','What helps a station area grow?'),
        [t('可达岗位和可开发土地','Jobs and land'),t('线路编号','Line number')],0,t('岗位要通达，还得有地可开发','Access and available land matter'),t('看看附近可开发空间和岗位','Consider available land and jobs'));
      return pass(t('进出站看接驳，换乘看站内通行','Check access and transfers separately'));
    }
    if(s==='dispatch'||s==='fleet')return linePractice(s,o);
    if(s==='access'){
      const f=CM.Fac.byId('qw_hosp'),gates=f&&CM.Fac.entries?.(f,g.city);
      if(ui.layer==='fac')ctx.facLayer=true;
      if(!ctx.facLayer)return layer('fac',t('打开「设施出行需求」找医院','Choose Facility demand'));
      const page=topPage('facility');
      if(page?.id==='qw_hosp'){
        if(!gates?.length)return pass(t('从临街一侧为医院安排接驳','Plan access from the street'));
        const picked=CM.Fac.entryIndex(gates,page.entrance);
        if(picked>=0){
          p.gate=picked;ctx.gatePicked=true;
        }else return act(t('点一个入口，观察它临近哪条街','Select an entrance to see the street'),ui.rBody.querySelector('.facility-gate'));
      }
      if(ctx.gatePicked)return pass(t('已选入口，接下来用第二条线接驳','Entrance selected. Connect a new line.'));
      return viewTask(t('查看青湾市人民医院的接驳点','Inspect the hospital entrance'),()=>{
        ui.openPage('facility','qw_hosp',{root:true});ui.locateFacility(f);
      },null,'entry');
    }
    if(['branch','expand','xfer'].includes(s))return construction(s,T,m);
    if(workshops.includes(s))return stationPractice(s);
    if(s==='fare')return farePractice(o);
    return tripPractice(s);
  }

  // 只记录小型进度字段。未提交的设计器预览、模拟对象和 DOM 不进入玩家存档。
  const progressKeys=['flow','jobs','road','growth','finance','tested','feed','trip','inspected','lid','loads','priority','reserve','cover','opened',
    'facLayer','gatePicked','period','pair','returned','cost','growthAnswer','studied','station','signature'];
  function recordProgress(){
    if(!live()||review||idx<6)return;
    const data={};
    for(const key of progressKeys)if(['string','number','boolean'].includes(typeof ctx[key]))data[key]=ctx[key];
    if(JSON.stringify(p.progress)===JSON.stringify(data))return;
    p.progress=data;p.lessons[active().id]=data;
    save();
  }
  function initPractice(resume){
    const id=active().id;
    if(!p.lessons||typeof p.lessons!=='object'||Array.isArray(p.lessons))p.lessons={};
    const replay=!review&&!resume&&ctx.earned;
    const prev=p.course===id?p.progress:p.lessons[id];
    p.progress=replay?{}:prev||{};
    p.course=id;
    if(!review)p.lessons[id]=p.progress;
    for(const k of progressKeys)if(Object.hasOwn(p.progress,k))ctx[k]=p.progress[k];
    if(id==='expand'&&(replay||!Array.isArray(p.extensionEnds)||!Array.isArray(p.extensionStops))){
      p.extensionStops=stations(g.net).map(st=>st.id);
      p.extensionEnds=g.compiled.routes.flatMap(r=>[r.stIds[0],r.stIds.at(-1)].map(sid=>[sid,r.lineId]));
      ctx.opened=false;
    }
  }
  function stopFollow(){
    if(!ctx.autoTrain)return;
    if(ui.R.follow===ctx.autoTrain)CM.Follow.stop();
    ctx.autoTrain=null;
  }
  function tourStop(finish){
    if(!scene)return;
    scene=null;ctx.moved=true;dirty=true;
    if(finish)overview(ctx.pts.pts);
    else if(ui.R.cam.fly?.tutorial)ui.R.cam.fly=null;
  }
  function tour(now) {
    if(!scene||idx!==0||ui.blocking())return;
    const k=Math.floor((now-ctx.tour)/1700);
    if(k===ctx.clip)return;
    if(k>=3){tourStop(true);return;}
    const clips=[{...place('南岸'),name:t('南岸 · 小林住在这里','South Bank · Lin’s home')},
      {x:19,y:22.2,name:t('青江大桥 · 早高峰的过江路','Qingjiang Bridge · morning rush')},
      {...place('钟楼'),name:t('老城 · 小林在这里上班','Old Town · Lin’s office')}];
    scene=clips[k];ctx.clip=k;frame(scene,Math.min(48,Math.max(27,innerHeight/15)),false,1);
    dirty=true;
  }
  function go(n,back=false,resume=false) {
    if(!live()||!lessons[n])return;
    stopFollow();scene=null;unmark();clearInline();
    idx=n;ctx={earned:p.done.includes(lessons[n].id)};review=back;doneAt=0;activeAt=performance.now();dirty=true;mini=false;
    p.stepId=active().id;p.step=n+1;p.dismissed=false;p.review=back;
    if(n>=6)initPractice(resume);
    if(!resume){
      if(ui.layerPanelOpen())ui.toggleLayerPanel(false);
      if(ui.stack.length)ui.closePanel(true);
      if(ui.layer!=='none'&&ui.layer!=='gap'&&idx<3||idx>=3&&ui.layer!=='none')ui.setLayer('none');
      if(idx>=5&&idle()&&ui.tools.tool!=='select')ui.tools.setTool('select');
    }
    if(!review&&n===5&&p.startedLine&&p.startedLine===route()?.lineId)ctx.running=performance.now();
    if(n===0&&!resume&&!review&&!reduced()){
      scene={...place('南岸'),name:t('看一看两岸','Explore the river')};ctx.tour=performance.now();
    }
    if(resume&&n===0&&p.done.includes('move'))ctx.moved=true;
    if(!resume)save();
    if(n>=3&&n<=5)ctx.hadStation=!!home(net());
    refresh();
    if(!review&&!scene&&!resume&&(onMap()||active().id==='access')&&!ui.tools.chain)locate();
    if(resume&&!review&&onMap()&&n!==2)ctx.refit=performance.now()+250;
  }
  function finishStep(){
    if(doneAt)return;
    setDone(active().id);doneAt=performance.now();dirty=true;
    if(!review)snd('good');
    save();
  }
  function next(skip=false) {
    if(!live()||idx<0)return;
    const id=active().id;
    if(skip&&!p.done.includes(id)&&!p.skipped.includes(id)){p.skipped.push(id);save();}
    if(isCourse()){if(ui.stack.length)ui.closePanel(true);idx=-1;p.stepId='courses';save();courses();return;}
    if(idx===main.length-1||idx>=6&&!review&&!p.graduated&&firstMissing()<0){graduation();return;}
    if(idx===5&&!skip){
      if(review&&p.outcome){certificate();return;}
      if(!review&&ctx.route&&ctx.running){conclude();return;}
    }
    const n=idx+1;
    if(!review&&!skip&&idx<4&&route()&&!g.draft){
      for(let j=n;j<5;j++)setDone(main[j].id);
      go(5);return;
    }
    if(idx===2&&!skip&&draftLine(net())&&!ui.tools.chain&&!ctx.map.closed&&!review){setDone('line');go(4);return;}
    go(n,review&&p.done.includes(main[n].id));
  }
  function completeText(){
    return isCourse()?t('返回选修','Lessons'):idx===5?t('看成果','Results'):idx===main.length-1?t('回顾','Recap'):t('下一步','Next');
  }
  const cardButton=(cls,label,fn,icon)=>BTN('action '+cls,label,fn,icon);
  function bar() {
    const k=isCourse()?idx-main.length:idx;
    return h('div',{class:'qw-rail','aria-hidden':'true'},(isCourse()?extra:main).map((a,i)=>h('i',{class:i===k&&!doneAt?'now':p.done.includes(a.id)?'done':''})));
  }
  function refresh(){
    if(!live()||idx<0)return;
    network();
    const cur=review?pass(active().note()):doneAt&&idx>=6&&!drawing()&&!['design','equipment'].includes(active().id)?ctx.task:action();
    if(doneAt&&!review&&!cur.ok&&([2,3,4].includes(idx)||drawing()||['design','equipment'].includes(active().id))){
      doneAt=0;dirty=true;
      if(!ctx.earned)p.done=p.done.filter(k=>k!==active().id);
      save();
    }
    if(!mini&&!review&&!cur.ok&&!doneAt)mark(cur.button);else unmark();
    if(cur.ok&&!doneAt&&!review)finishStep();
    const key=[idx,cur.text,cur.tag,!!ui.opsApp,!!ui.voApp,ui.topIs(['build']),!!doneAt,mini,review,!!ctx.offered,ctx.issue,controller,small(),CM.I18n?.get(),Math.round(g.draft?.eval?.total||0)].join('|');
    if(!dirty&&key===stamp){ctx.task=cur;return;}
    dirty=false;stamp=key;ctx.task=cur;ctx.position=null;
    const title=active().title(),n=isCourse()?(idx-main.length+1)+' / '+extra.length:(idx+1)+' / '+main.length;
    const ready=doneAt||review;
    const text=ctx.issue||(review&&small()?t('点问号查看操作要领','Open help for details'):cur.text);
    el.hidden=false;el.dataset.lesson=active().id;
    el.classList.toggle('qw-mini',mini);el.classList.toggle('qw-done',!!doneAt);
    if(mini){
      el.replaceChildren(BTN('unfold',title,()=>{mini=false;dirty=true;refresh();},'expand'));
      position();return;
    }
    const header=h('div',{class:'qw-head'},
      h('span',{class:'qw-number'},doneAt?ic('check',15):n),
      h('div',{class:'qw-heading'},h('div',{class:'qw-chapter'},review?t('回看','Review'):!isCourse()?chapter(idx):t('选修课','Practice')),h('strong',null,title)),
      glyph('tasks',t('教程目录','Contents'),directory),
      glyph('minus',t('收起','Collapse'),()=>{mini=true;dirty=true;refresh();}));
    const helpBtn=glyph('help',t('提示与演示','Hints and help'),help);
    const pin=glyph('target',t('定位目标','Locate'),locate);
    const row=h('div',{class:'qw-actionline'},h('div',{class:'qw-copy',role:'status'},text),
      ready?BTN('next',completeText(),()=>next()):scene?BTN('next',t('略过','Skip'),()=>tourStop(true)):
      cur.tag==='confirm'?BTN('go',ui.topIs(['build'])?t('返回','Back'):t('预测','Preview'),cur.doIt):
      ['finance','fare','trains'].includes(cur.tag)?BTN('go',t('查看','View'),cur.doIt):
        cur.choices?null:control(cur)||pin,helpBtn);
    el.replaceChildren(header,bar(),row);
    if(!ready&&cur.choices&&!ui.opsApp&&!ui.voApp)el.append(control(cur));
    if(!ready&&!scene){
      const explain=idx===4&&g.draft?.eval?t('造价 ','Cost ')+U.fmtMoney(g.draft.eval.total)+t(' · 青湾资金不限',' · Unlimited funds'):active().note();
      el.append(h('div',{class:'qw-detail'},explain));
      if(ctx.offered)el.append(BTN('stuck',t('需要提示？看看怎么做','Need a hint?'),help,'help'));
    }
    position();ui.queueLayout?.();
  }
  // 全屏车务与乘客应用中将引导嵌到内容开头，避免悬浮卡挡住表格或小地图。
  function clearInline(){
    if(inline){inline.remove();inline=null;}
  }
  function control(a){
    if(a.choices)return h('div',{class:'qw-answers'},...a.choices);
    if(!a.doIt)return null;
    const label=({checked:()=>t('已核对','Checked'),reset:()=>t('还原','Reset'),demo:()=>t('示范','Demo'),
      try:()=>t('试算','Try'),studio:()=>t('设计','Design'),report:()=>t('成果','Results'),
      entry:()=>t('定位','Locate'),open:()=>t('前往','Open')})[a.tag];
    return label?BTN('next',label(),a.doIt):null;
  }
  // 窄屏里把提示放进对应面板，不盖住地图、滑块、选项卡或原来的返回键。
  function panelTip(){
    const host=ui.rBody,task=ctx.task;
    if(!host||!ui.stack.length||mini||review||!task||!small()){clearInline();return;}
    const fare=active().id==='fare'&&topPage('finance')&&task.tag==='fare',
      building=topPage('build')&&task.tag==='confirm',
      station=topPage('station')&&['ridership','city',...workshops].includes(active().id),
      gate=topPage('facility')&&active().id==='access';
    if(!fare&&!building&&!station&&!gate){clearInline();return;}
    const key=[idx,task.text,task.tag,!!doneAt].join('|');
    if(inline?.parentNode===host&&inline.dataset.key===key)return;
    clearInline();
    inline=h('div',{class:'qw-inline','data-key':key},ic(doneAt?'check':active().icon),
      h('span',null,building?t('对比预测，返回草案再确认。','Review the forecast, then return.'):task.text),
      doneAt?BTN('next',completeText(),()=>next()):fare?BTN('next',t('看票价','Fares'),task.doIt):
        building?BTN('next',t('返回草案','Back'),task.doIt):control(task));
    host.prepend(inline);
    if(task.choices||doneAt)host.scrollTop=0;
  }
  function appTip(){
    const app=ui.opsApp||ui.voApp;
    if(!app||idx<6||mini||review){clearInline();return;}
    const host=app.el.querySelector(ui.opsApp?'.mc-content':'.vx-feed');
    if(!host)return;
    const a=ctx.task, end=!!doneAt, text=a.text;
    const key=[idx,text,end,a.tag].join('|');
    if(inline?.isConnected&&inline.dataset.key===key)return;
    clearInline();
    inline=h('div',{class:'qw-inline','data-key':key},ic(end?'check':'help'),h('span',null,text),end?null:control(a));
    inline.append(BTN('go',end?completeText():t('回到城市','Back'),()=>app.close(end?()=>{if(live())next();}:null)));
    if(ui.opsApp){
      host.before(inline);
      if(a.button&&host.contains(a.button))a.button.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    }else host.prepend(inline);
    if(end||a.choices||a.tag==='checked')(ui.voApp?app.el.querySelector('.vx-tl'):host).scrollTop=0;
  }
  function dialog(body,title,subtitle,escape,cls=''){
    if(!live())return;
    unmark();scene=null;el.hidden=true;
    const back=()=>{close();escape?.();};
    const box=h('div',{class:'card qw-dialog '+cls,role:'dialog','aria-label':title},
      h('header',null,h('div',{class:'qw-heading'},h('div',{class:'qw-kicker'},subtitle),h('h2',null,title)),
        glyph('close',t('关闭','Close'),back)),body);
    modal=box;
    ui.openScreen(box,back);
  }
  function close(){
    if(!live())return;
    if(modal?.isConnected)ui.closeScreen();
    modal=null;dirty=true;activeAt=performance.now();
    if(el&&idx>=0)el.hidden=false;
  }
  function say(message) {
    return h('div',{class:'qw-post'},h('span',{class:'qw-avatar','data-no-i18n':true},t('林','L')),
      h('div',null,h('b',null,t('南岸小林','Lin · South Bank')),h('small',null,t('地铁圈','Metro Feed')),h('p',null,message)));
  }
  function start(){
    if(!live()||ui.blocking())return;
    const b=()=>{p.briefed=true;go(0);};
    dialog(h('div',{class:'qw-story'},
      h('div',{class:'qw-sketch',html:CM.Sketch.draw('mission')}),
      say(startText()),h('p',{class:'qw-goal'},ic('target'),t('先让小林坐上过江地铁，再查高峰、接驳医院、修一座换乘站。','Open a river crossing, check peak service, connect the hospital and build an interchange.')),
      h('div',{class:'qw-actions'},cardButton('muted',t('自由建设','Free build'),()=>{close();leave();}),
        cardButton('primary',t('开始规划','Get started'),()=>{close();b();},'route'))),
      titles(),t('青湾 · 5 章 12 步 · 可分次完成','Qingwan · 12 steps · Resume anytime'),b,'qw-start');
  }
  function leave(){
    if(!live())return;
    const host=ui;
    Tutorial.detach(true);
    host.toast(t('可以自由建设了。新手指南可继续教程。','Build freely. Resume in the beginner guide.'),'info');
  }
  function directory(){
    const list=h('div',{class:'qw-list'});
    main.forEach((s,i)=>{
      if(chapters.includes(i))list.append(h('div',{class:'qw-section'},chapter(i)));
      const done=p.done.includes(s.id),reason=done?t('已完成','Done'):p.skipped.includes(s.id)?t('已跳过','Skipped'):idx===i?t('当前','Now'):'';
      list.append(h('button',{class:'qw-row'+(idx===i?' on':''),'data-index':i,onclick:()=>{close();go(i,done);}},
        h('span',{class:'qw-no'},done?ic('check',15):String(i+1)),h('b',null,s.title()),h('small',null,reason)));
    });
    const auto=p.auto!==false;
    list.append(h('div',{class:'qw-switch'},h('span',null,t('完成后自动下一步','Auto-advance')),
      h('button',{class:'switch'+(auto?' on':''),role:'switch','aria-label':t('自动下一步','Auto-advance'),'aria-checked':String(auto),onclick:()=>{p.auto=!auto;save();directory();}},h('i'))));
    const acts=h('div',{class:'qw-actions'},
      cardButton('muted',t('退出教程','Exit'),()=>{close();leave();}),
      cardButton('muted',t('选修课','Lessons'),()=>{close();courses();},'book'));
    if(p.outcome)acts.append(cardButton('primary',t('通车纪念','Results'),()=>{close();certificate();}));
    else if(idx>=0)acts.append(cardButton('primary',t('继续','Resume'),()=>close()));
    if(p.graduated)acts.append(cardButton('primary',t('主线回顾','Recap'),()=>{close();graduation();}));
    list.append(acts);dialog(list,t('教程目录','Contents'),titles(),()=>{
      if(idx>=0)return;
      if(p.outcome)certificate();else if(p.complete)courses();else go(0);
    });
  }
  function help(){
    if(!live()||idx<0)return;
    const s=active(),a=ctx.task;
    const how=h('div',{class:'qw-list'},h('div',{class:'qw-call'},ic(s.icon),h('b',null,review?s.title():a.text)),
      h('p',null,s.note()));
    if(idx===2||idx===3)how.append(h('p',null,small()?t('拖地图移动准星。绘线时直接点车站或空地，画错可点撤销。','Move the map under the crosshair. When drawing, tap a stop or open land. Undo mistakes.'):
      t('点击放站，按住拖动可调朝向。右键结束绘线，撤销可退回上次修改。','Click to place a stop or drag for orientation. Right-click to finish. Undo reverses the last edit.')));
    if(idx===4||idx===5)how.append(h('p',null,t('施工前可查看草案预测。实际分担率和通勤时间要等交通数据更新。','Inspect the forecast before building. Actual numbers appear when traffic updates.')));
    if(controller)how.append(h('p',null,t('左摇杆移动，扳机缩放。A 演示或继续，X 定位，Y 提示，B 返回。','Stick to move, triggers to zoom. A assists or continues. X locates, Y helps, B goes back.')));
    if(!doneAt&&!review&&!a.choices){
      const assist=()=>{
        close();
        if(idx===4&&!ctx.map.closed&&ctx.map.line&&!ui.tools.chain&&g.canConfirm().ok){ui.confirmDraft();return;}
        if(idx===2&&!ctx.map.s&&!ctx.map.closed){plan('station');return;}
        if(idx===3&&!ctx.map.line&&!ctx.map.closed){plan('line');return;}
        if(drawing()&&idx>=6&&!ctx.map.closed&&!ui.tools.chain&&!g.draft&&ctx.built.count&&
          (s.id==='expand'?ctx.cover&&!ctx.built.extended:s.id==='xfer'?!ctx.built.hub:!ctx.built.xfer)){plan(s.id);return;}
        if(a.doIt)a.doIt();else a.button?.click();
      };
      const build=idx===4&&ctx.map.line&&!ctx.map.closed&&g.canConfirm().ok;
      how.append(cardButton('primary qw-assist',build?t('确认当前草案并建设','Confirm and build this plan'):t('帮我完成这一步','Help me do this step'),assist,'play'));
      if(idx===2||drawing())how.append(h('small',null,t('演示放入草案，可撤销。由你确认建设。','Demo edits stay in the plan until you confirm.')));
    }
    how.append(h('div',{class:'qw-actions'},cardButton('muted',t('跳过','Skip'),()=>{close();next(true);}),
      cardButton('muted',t('定位目标','Locate'),()=>{close();locate();},'target'),cardButton('',t('我来试试','Try it'),close)));
    dialog(how,s.title(),!isCourse()?chapter(idx):t('选修课','Practice'));
  }
  function courses(){
    if(!live())return;
    stopFollow();unmark();clearInline();
    const body=h('div',{class:'qw-list'},h('p',null,t('在自己的线网上练习。建设会先加入草案，确认后才施工。','Practice on your network. Draft edits wait for your confirmation.')));
    const choices=h('div',{class:'qw-choices'}),labels=courseNames();
    extra.forEach((s,i)=>{
      const done=p.done.includes(s.id),need=!g.compiled.routes.length&&!['fare','voices'].includes(s.id);
      choices.append(h('button',{class:'qw-choice','data-course':s.id,onclick:()=>{close();go(i+main.length);}},
        ic(done?'check':s.icon,20),h('span',null,h('b',null,s.title()),h('small',null,need?t('先建一条线','Build a line first'):labels[i]))));
    });
    const k=firstMissing();
    body.append(choices,h('div',{class:'qw-actions'},
      cardButton('muted',t('教程目录','Contents'),()=>{close();directory();}),
      cardButton('muted',t('留在青湾','Free build'),()=>{close();leave();}),
      k>=0?cardButton('primary',t('继续主线','Resume'),()=>{close();go(k,false,true);}):cardButton('primary',t('选城市','Cities'),toCity)));
    if(p.complete&&idx<0&&p.stepId!=='courses'){p.stepId='courses';save();}
    dialog(body,t('实操选修','Workshops'),titles(),()=>{if(idx<0){if(p.outcome)certificate();else leave();}});
  }
  function graduation(){
    if(!live())return;
    if(ui.stack.length)ui.closePanel(true);
    const left=firstMissing(),finished=left<0;
    if(finished&&!p.graduated){p.graduated=true;p.complete=true;snd('fanfare');}
    p.stepId='recap';p.review=false;idx=-1;clearInline();unmark();save();
    const list=h('div',{class:'qw-list'});
    const facts=h('div',{class:'qw-stats'});
    const routes=new Set(g.compiled.routes.map(r=>r.lineId)),stops=new Set(g.compiled.routes.flatMap(r=>r.stIds));
    const hubs=M.withSegIndex([g.net],()=>[...stops].filter(id=>M.stationLines(g.net,id).length>1));
    for(const [label,value] of [[t('已完成主线','Completed'),main.length-main.filter(a=>!p.done.includes(a.id)).length+' / '+main.length],
      [t('运营线路','Operating lines'),routes.size],[t('运营车站','Served stations'),stops.size],[t('多线车站','Multi-line stops'),hubs.length]])
      facts.append(h('div',null,h('span',null,label),h('b',null,String(value))));
    list.append(facts,p.tripNote&&p.tripLanguage===CM.I18n?.get()?h('p',{class:'qw-post'},p.tripNote):null,h('p',null,t('以后遇到乘客说慢，先看导航。步行久就查站口，等车久就查间隔，换乘久就看站内路径。','When a trip feels slow, check Routes. Long walks point to exits, long waits to service, and slow transfers to station layout.')),
      cardButton('primary',finished?t('开始我的第一座城市','Choose a city'):t('继续未完成的步骤','Resume unfinished steps'),finished?toCity:()=>{close();go(left,false,true);},finished?'map':'play'),
      h('div',{class:'qw-actions'},cardButton('muted',t('留在青湾','Free build'),()=>{close();leave();}),
        cardButton('',t('练习车站设计','Station design'),()=>{close();go(ids.indexOf('design'));},'hammer'),
        cardButton('',t('全部选修','Workshops'),()=>{close();courses();},'book')));
    dialog(list,finished?t('青湾线网初成','Qingwan connected'):t('青湾学习记录','Your progress'),titles(),leave,'qw-recap');
  }
  function toCity(){
    const host=ui;close();
    host.backToMenu(()=>host.showMapSelect('gz'));
  }
  function conclude(){
    if(!live()||!ctx.route||!ctx.running||modal?.isConnected)return;
    stopFollow();
    const r=ctx.route;
    const stops=new Set(M.lineTopo(g.net,r.lineId).stations.filter(id=>!g.net.stations[id]?.v));
    const len=M.lineSegs(g.net,r.lineId).reduce((n,s)=>n+M.segGeom(g.net,s,g.city).lenM,0);
    const d=results();
    p.outcome={...d,line:r.lineId,stops:stops.size,km:len/1000,version:g.netVersion};
    if(!d.after)p.outcome.plan=U.fnv(JSON.stringify(g.net));
    p.postMonth=g.ym();p.stepId='done';p.cardSeen=true;
    setDone('run');save();snd('good');
    if(CM.Voices)CM.Voices.cache=null;
    certificate();
  }
  function updateStats(){
    if(!p?.outcome||!modal?.isConnected||!modal.classList.contains('qw-award'))return;
    const o=p.outcome,box=modal.querySelector('.qw-stats');if(!box)return;
    if(!o.after&&g.netVersion===o.version){
      const d=results();
      if(d.after){Object.assign(o,d);save();if(CM.Voices)CM.Voices.cache=null;}
    }
    const a=o.before,b=o.after,changed=!b&&g.netVersion!==o.version;
    const ready=b?'yes':changed?'outdated':'no';
    if(box.dataset.ready===ready)return;
    box.dataset.ready=ready;
    const row=(name,key,fmt)=>h('div',null,h('span',null,name),h('b',null,b?(a?fmt(a[key])+' → ':'')+fmt(b[key]):'…'));
    box.replaceChildren(row(t('日均地铁客流','Daily metro trips'),'metro',v=>U.fmtPeople(v)),
      row(t('地铁分担率','Metro share'),'metroShare',v=>U.fmtPct(v,1)),
      row(t('平均通勤','Commute'),'commute',v=>U.fmtNum(v,1)+t(' 分钟',' min')));
    modal.querySelector('.qw-post p').textContent=answer(o.mode);
    modal.querySelector('.qw-stat-note').textContent=b?t('全市日均数据 · 开通前后','Citywide average · before and after'):changed?t('线网已改变，首日数据未保留。','The network changed before data was ready.'):t('交通数据更新中，可继续游戏。','Updating traffic. You can continue.');
  }
  function certificate(){
    const o=p.outcome;
    if(!o){courses();return;}
    idx=-1;unmark();p.stepId='done';p.review=false;
    const k=main.findIndex((a,i)=>i>=6&&!p.done.includes(a.id));
    const body=h('div',{class:'qw-list'},h('div',{class:'qw-ribbon'},ic('train',22),
      h('strong',null,o.stops+t(' 座车站',' stops')+'  ·  '+U.fmtNum(o.km,2)+' km')),
      h('div',{class:'qw-stats'}),h('small',{class:'qw-stat-note'}),say(answer(o.mode)),
      k<0?cardButton('primary',t('回顾线网','Network recap'),()=>{close();graduation();},'map'):
        cardButton('primary',k===6?t('继续 · 查客流和配车','Next · Check service'):t('继续主线','Resume'),()=>{close();go(k);},'play'),
      h('div',{class:'qw-actions'},cardButton('muted',t('留在青湾自由建设','Build in Qingwan'),()=>{close();leave();}),
        cardButton('',t('继续学习选修课','Short lessons'),()=>{close();courses();},'book')));
    dialog(body,t('青湾地铁正式开通','Qingwan metro is open!'),t('首线通车 · 第三章','First line · Chapter 3'),leave,'qw-award');
    updateStats();
  }

  function pointer(ev){
    if(!live())return;
    if(controller){controller=false;dirty=true;}
    if(ev.target!==ui.R.cv)return;
    activeAt=performance.now();ctx.issue=null;ctx.offered=false;ctx.refit=0;
    if(idx===0){
      if(scene)tourStop(false);
      if(ev.type==='wheel')ctx.moved=true;
      else ctx.pointer={x:ev.clientX,y:ev.clientY};
    }
  }
  function drag(ev){
    if(ctx.pointer&&idx===0&&Math.hypot(ctx.pointer.x-ev.clientX,ctx.pointer.y-ev.clientY)>8){
      ctx.moved=true;ctx.pointer=null;
    }
  }
  const release=()=>{ctx.pointer=null;};
  function resized(){
    if(!el)return;
    ctx.aimed=false;dirty=true;
    if(!mini&&!review&&onMap()&&idx!==2)ctx.refit=performance.now()+145;
  }
  function listen(on) {
    const fn=on?'addEventListener':'removeEventListener';
    for(const [name,f] of [['pointerdown',pointer],['wheel',pointer],['pointermove',drag],['pointerup',release],['pointercancel',release],['resize',resized]])
      window[fn](name,f,{capture:true,passive:true});
  }
  // 只在教程显示时轮询标准手柄。A 选中当前控件，确认建设仍需明确聚焦确认键。
  function pad(now) {
    if(now<padTime||typeof navigator.getGamepads!=='function'||document.hidden)return;
    padTime=now+(controller?50:150);
    let gp;try{gp=Array.from(navigator.getGamepads()).find(x=>x?.mapping==='standard');}catch{return;}
    if(!gp){controller=false;lastButtons=[];return;}
    const b=gp.buttons.map(x=>x.pressed),hit=i=>b[i]&&!lastButtons[i];
    if(!b.some(Boolean)&&!gp.axes.some(x=>Math.abs(x)>.25)){lastButtons=b;return;}
    if(!controller){dirty=true;controller=true;ui.toast(t('A 继续或演示 · X 定位 · Y 提示 · B 返回','A continue or assist · X locate · Y help · B back'),'info');}
    const host=modal?.isConnected?modal:ui.opsApp?.el||ui.voApp?.el;
    if(host){
      const buttons=[...host.querySelectorAll('button:not([disabled])')].filter(visible),pos=buttons.indexOf(document.activeElement);
      if(hit(1)){if(host===modal)host.querySelector('.qw-glyph')?.click();else (ui.opsApp||ui.voApp)?.close();}
      else if(hit(0)&&pos>=0)buttons[pos].click();
      else if(pos<0||[12,13,14,15].some(hit))buttons[(Math.max(0,pos)+(pos<0?0:hit(12)||hit(14)?-1:1)+buttons.length)%buttons.length]?.focus();
    }else if(!ui.blocking()&&idx>=0){
      if(hit(3))help();
      else if(hit(2))locate();
      else if(hit(1))directory();
      else if(hit(0)){
        if(review||doneAt)next();
        else if(idx===4&&ctx.map.line&&!ui.tools.chain)help();
        else if(ctx.task?.doIt)ctx.task.doIt();
        else ctx.task?.button?.click();
      }else if(!scene){
        const c=ui.R.cam;
        if(Math.max(Math.abs(gp.axes[0]),Math.abs(gp.axes[1]))>.25){
          c.fly=null;c.cx+=gp.axes[0]*11/c.zoom;c.cy+=gp.axes[1]*11/c.zoom;ui.R.clampCam();if(idx===0)ctx.moved=true;
        }
        if(b[6]||b[7])c.tz=U.clamp(c.tz*(b[7]?1.08:.93),9,110);
      }
    }
    lastButtons=b;
  }
  function tick(dt) {
    if(!live())return;
    const now=performance.now();
    if(!p.complete)p.playSec=(p.playSec||0)+(dt||0);
    pad(now);
    if(!live()||now<nextCheck)return;
    nextCheck=now+140;
    if(ctx.studioRoot&&!ctx.studioRoot.isConnected){
      delete ctx.studioRoot;delete ctx.studioFocus;delete ctx.strip;delete ctx.stages;
    }
    if(modal&&!modal.isConnected){modal=null;dirty=true;}
    if(modal){
      if(p.outcome)updateStats();
      return;
    }
    if(idx<0){
      if(ui.blocking()||CM.isLoading?.()||ui._cityTransition)return;
      if(!p.briefed)start();
      else if(p.stepId==='recap')graduation();
      else if(p.stepId==='courses')courses();
      else if(p.stepId==='done'&&p.outcome)certificate();
      else go(rollBack(Math.max(0,ids.indexOf(p.stepId))),false,true);
      return;
    }
    const app=ui.opsApp||ui.voApp;
    if(ui.blocking()&&!app||ui.mapShell?.options||ui.mapShell?.page||ui.searchEl||ui.dropdown||ui.linePicker){
      unmark();el.hidden=true;activeAt=now;if(doneAt)doneAt=now;return;
    }
    tour(now);
    if(!idle()||scene||app||ui.layerPanelOpen()||mini){activeAt=now;if(doneAt)doneAt=now;}
    if(!doneAt&&!review&&now-activeAt>22000&&!ctx.offered&&idle()){
      ctx.offered=true;dirty=true;
    }
    if(ctx.refit&&now>ctx.refit&&!scene&&idle()&&!ui.stack.length&&!app&&!ui.layerPanelOpen()){
      ctx.refit=0;
      if(!doneAt&&!mini){position();guidePoints();overview(ctx.pts.pts);}
    }
    if(idx===3&&!review&&ui.tools.tool==='line'&&!ctx.drawing&&idle()){
      ctx.drawing=true;
      if(!ui.tools.chain&&!ctx.map.line){guidePoints();overview(ctx.pts.pts);}
    }
    if(!review&&idx>=3&&idx<=5&&ctx.map&&idle()){
      const m=network();
      if(!m.s&&ctx.hadStation&&!ui.tools.chain&&!ctx.route){go(2);return;}
      if(m.s)ctx.hadStation=true;
      if(idx>=4&&!ctx.route&&!m.line&&!ui.tools.chain&&!p.skipped.includes('line')){go(m.s?3:2);return;}
      if(idx===5&&!ctx.route&&m.line&&!p.skipped.includes('confirm')){go(4);return;}
    }
    refresh();
    if(!live()||idx<0||modal)return;
    recordProgress();
    el.hidden=!!(app||ui.layerPanelOpen()||ui.mapShell?.page||CM.Follow?.active());
    if(app){appTip();if(doneAt)doneAt=now;return;}
    panelTip();
    if(!el.hidden)position();
    if(doneAt&&!mini&&!review&&idle()&&!ui.layerPanelOpen()){
      if(idx===5&&p.auto!==false&&!ui.blocking()&&!g.draft){conclude();return;}
      if(!isCourse()&&idx!==5&&(idx<6||!ui.stack.length)&&p.auto!==false&&now-doneAt>(idx===1?1800:idx<5?980:2600))next();
    }
  }
  const Tutorial={
    pack,canPractice,citizen,draw,studio,tripResult,active:()=>!!el,tick,
    // 面板、回看和收起状态下没有地图动画。仍按正常节奏处理输入和保存。
    needsFrame:()=>!!el&&!el.hidden&&!mini&&!review&&!doneAt&&!reduced()&&onMap(),
    refreshKeys(){dirty=true;},
    note(text,kind){
      if(!live()||kind!=='bad'||idx<2||idx>5&&!drawing())return;
      ctx.issue=String(text);ctx.offered=true;activeAt=performance.now();dirty=true;
    },
    onImpact(){
      if(!live()||p.dismissed)return false;
      if(p.outcome&&!p.outcome.after&&p.outcome.version===g.netVersion){
        Object.assign(p.outcome,results());save();updateStats();if(CM.Voices)CM.Voices.cache=null;
        return true;
      }
      return !p.complete&&idx>=0&&idx<6&&!!route();
    },
    guide(u,game){
      if(!game?.tutorial||game!==CM.game)return;
      u.closePanel(true);
      if(!live())Tutorial.attach(u,game,true);
      if(!live())return;
      if(!p.briefed){p.briefed=true;go(0);}
      else if(idx<0&&!p.complete&&ids.includes(p.stepId))go(rollBack(ids.indexOf(p.stepId)),false,true);
      directory();
    },
    attach(u,game,reopen=false){
      Tutorial.detach();
      if(!game?.tutorial||game.mapId!=='tutorial')return;
      ui=u;g=game;p=g.tutorial;
      const alreadyFinished=p.complete&&p.curriculum!==2&&(p.qw!==1||!p.stepId||['done','courses'].includes(p.stepId));
      migrate(p);p.curriculum=2;
      restorePractice();
      // netVersion 是运行期计数，读档会重置。只有原始线网才能补全首日结果。
      if(p.outcome&&!p.outcome.after&&p.outcome.plan){
        p.outcome.version=U.fnv(JSON.stringify(g.net))===p.outcome.plan?g.netVersion:-1;
      }
      if(alreadyFinished)p.dismissed=true;
      if(!reopen&&(p.dismissed||p.complete&&p.stepId==='done'&&!p.outcome)){ui=g=p=null;return;}
      p.dismissed=false;
      if(!p.before&&!route())p.before=sample(g.model.daily);
      if(!Number.isFinite(p.postMonth))p.postMonth=g.ym();
      if(!p.stepId||p.stepId==='intro'){p.stepId='intro';p.briefed=false;}
      else p.briefed=true;
      el=h('aside',{id:'coach',class:'hud glass qw-coach','aria-label':titles()});
      el.hidden=true;idx=-1;dirty=true;nextCheck=0;stamp='';
      document.getElementById('app').appendChild(el);
      document.body.classList.add('has-coach');ui.placeFeed?.();ui.queueLayout?.();listen(true);
      if(!reopen&&p.briefed&&ids.includes(p.stepId)){
        const i=ids.indexOf(p.stepId), back=!!p.review&&i<main.length;
        const n=back?i:rollBack(i);
        if(n!==ids.indexOf(p.stepId))p.done=p.done.filter(k=>ids.indexOf(k)<n||ids.indexOf(k)>5);
        go(n,back,true);
      }
    },
    detach(quit){
      if(!ui)return;
      if(quit&&p){p.dismissed=true;save();}
      listen(false);unmark();stopFollow();clearInline();
      if(modal?.isConnected&&ui.screen.contains(modal))ui.closeScreen();
      if(ui.R?.cam.fly?.tutorial)ui.R.cam.fly=null;
      el?.remove();el=modal=scene=null;ctx={};idx=-1;lastButtons=[];controller=false;
      document.body.classList.remove('has-coach');
      document.documentElement.style.removeProperty('--coach-h');ui.placeFeed?.();ui.queueLayout?.();
      p=g=ui=null;
    }
  };
  CM.Tutorial=Tutorial;
})(window.CM);
