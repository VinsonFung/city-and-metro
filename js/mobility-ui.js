'use strict';
// 客流分析只读已结算的模型。选择、动画和相机状态都不随存档保存。
(function (CM) {
  const { U, CFG, Accessibility: AX } = CM, h = U.h, ic = CM.icon;
  const labels = {
    '本站有接驳服务，但目前没有进出站客流。可检查能否方便到达周边乘客常去的地方。':'This station has feeder access but no passengers yet. Check how easily it connects to nearby residents’ destinations.',
    '橙色虚线为接驳，彩色实线为乘车，灰线为驾车':'Orange dashes show feeder legs, solid colors show metro rides, and gray shows driving.',
    '虚线为步行路线':'Dashed walking route', '虚线为骑行路线':'Dashed cycling route', '灰线为公交路线':'Gray bus route',
    '骑行':'Bike', '起点附近没有可步行或接驳到达的运营车站':'No operating station is reachable on foot or by a feeder from the starting point.',
    '终点附近没有可步行或接驳到达的运营车站':'No operating station is reachable on foot or by a feeder near the destination.',
    '可以拖动、滚轮缩放地图。结果按本月的交通模型计算：进出站接驳、候车、乘车和换乘，并与驾车、公交、骑行、步行对比。':'Pan or zoom the map. This month’s model compares metro access, waiting, riding and transfer time with driving, taking a bus, cycling and walking.',
    '客流':'Riders', '职住结构':'Mix', '居住':'Homes', '就业':'Jobs', '通勤方向':'Commutes',
    '住宅 → 工作地点':'Home → workplace', '接驳范围':'Feeders', '短途步行不计入潜力。深色表示更多出行有机会改乘地铁。':'Darker areas have more trips that could switch to metro. Short walks are excluded.',
    '工作日主要通勤方向，越粗人数越多。底色为早高峰通勤时间。':'Major weekday commutes. Thicker lines carry more workers. Shading shows morning commute time.',
    '按片区估算。打开车站的客流页，可查看该站接驳范围。':'Estimates by zone. Open Riders at any station to see its catchment.',
    '地铁潜力':'Potential', '全部出发':'Departures', '可改乘地铁的出行':'Potential metro trips',
    '出发量越多，颜色越深。':'Darker areas generate more trips.',
    '附近有多种接驳时，显示最近接驳站的主要方式。':'Where several modes are available, the main mode to the nearest feeder station is shown.',
    '步行可达':'Walkable', '骑行接驳':'Bike', '公交接驳':'Bus', '驾车接驳':'Car',
    '非地铁':'Other modes', '统计步行、骑行、公交、驾车、背景交通与地铁出行。':'Includes walking, cycling, bus, car, background transport and metro trips.',
    '周平均日，含步行、骑行、公交、驾车、铁路和渡轮等出行。':'An average day, including walking, cycling, bus, car, rail and ferry trips.',
    '接驳':'Feeders', '出行方式':'Travel modes'
  };
  if (CM.I18N_EN) Object.assign(CM.I18N_EN, labels);
  const L = (cn, en) => CM.I18n?.get() === 'en' ? en : cn;
  const fmt = n => U.fmtPeople(Math.round(Math.max(0, Number(n) || 0)));
  const ratio = x => x>0 && x<.005 ? '<1%' : U.fmtPct(U.clamp(x,0,1),0);
  const color = (i, c) => AX.category(i, c);
  const modes = ['步行', '骑行', '公交', '驾车', '铁路与渡轮', '地铁'];
  const modeNames = ['Walk', 'Bike', 'Bus', 'Car', 'Rail & ferry', 'Metro'];
  const dyes = ['#20936e', '#287fc8', '#9962c7', '#ce7429', '#76859a', '#d54e74'];
  const modeKey = ['walk','bike','bus','drive'];
  const dayTypes = () => [['wd', L('工作日', 'Weekday')], ['we', L('周末', 'Weekend')]];
  const state = new WeakMap(), commuteCache = new WeakMap();
  const heading = (title, sub) => h('div', {class:'mob-heading'}, h('strong', null, title), sub && h('small', null, sub));
  const note = text => h('div', {class:'mob-note'}, text);
  const btn = (name, click, active, icon) => h('button', {class:'mob-btn' + (active ? ' on' : ''), type:'button', 'aria-pressed':active == null ? null : String(!!active), onclick:click}, icon ? ic(icon, 14) : null, name);
  const tabs = (options, selected, set) => h('div', {class:'mob-tabs'}, options.map(([key, name]) => btn(name, () => set(key), key === selected)));
  const stat = (title, value) => h('div', {class:'mob-stat'}, h('span', null, title), h('b', null, value));
  const reason = key => ({
    closed:L('本站尚未开通运营服务。','This station has no operating service yet.'),
    empty:L('周边需求较少，可留意片区后续发展。','Nearby demand is limited. Check back as this area grows.'),
    access:L('接驳不足，可在客流来源密集处补设站点。','Access is limited. Check for clusters of origins that need a closer stop.'),
    network:L('前往主要目的地不够方便，可考虑直达或减少换乘。','Major destinations are hard to reach. A direct service or fewer transfers may help.'),
    frequency:L('候车较久或车厢拥挤，可查看班次和运力。','Long waits or crowded trains. Check frequency and capacity.'),
    growing:L('客流仍在培育，乘客正逐渐熟悉新服务。','Ridership is growing as passengers discover the new service.'),
    ok:L('目前运行良好。','Service is working well.')
  })[key];
  function distribution(title, values, purpose) {
    const rows = Array.from(values || [], x => Math.max(0, Number(x) || 0)), total = rows.reduce((a, b) => a+b, 0);
    if (!(total > 0)) return null;
    const items = rows.map((n, i) => {
      const k = CFG.trips.keys[i];
      return {share:n / total, name:purpose ? CFG.trips.name[k] : L(modes[i], modeNames[i]), hue:color(i, purpose ? CFG.trips.color[k] : dyes[i])};
    }).filter(x => x.share > 0);
    return h('div', {class:'mob-dist'}, heading(title),
      h('div', {class:'mob-strip', 'aria-hidden':'true'}, items.map(x => h('i',{style:{background:x.hue, width:x.share*100+'%'}}))),
      h('div', {class:'mob-keys'}, items.map(x => h('div',null, h('i',{style:{background:x.hue}}), h('span',null,x.name), h('b',null,ratio(x.share))))));
  }
  function wait(ui, node, render) {
    const m = ui.g().model;
    const ready = () => m.trafficReady() && !m.dailyStale && !!m.stDaily;
    let before = ready(), ref = m.stDaily;
    const update = () => {
      node.replaceChildren();
      if (before) render(); else node.append(note(L('客流更新中，结算后会自动显示。','Updating travel estimates…')));
    };
    update();
    ui.live.push(() => {
      if (before !== ready() || ref !== m.stDaily) { before = ready(); ref = m.stDaily; update(); }
    });
  }
  function zone(ui, z) {
    const g = ui.g(), node = h('div', {class:'mob-box'});
    let dt = 'wd';
    const layer = (id, key, value) => () => {
      const o = ui.R.layerOpt;
      o[key] = value;
      if (id === 'gap') o.gapDt = dt;
      ui.setLayer(id);
    };
    function paint() {
      const d = CM.Mobility.zone(g, z, dt);
      node.replaceChildren(heading(L('从这里出发','Trips starting here'), L('人次 / 日','Trips / day')),
        tabs(dayTypes(), dt, x => {dt=x; paint();}),
        h('div', {class:'mob-stats'}, stat(L('总出行','All trips'),fmt(d.trips)),stat(L('地铁','Metro'),fmt(d.metro)),stat(L('可改乘','Potential'),fmt(d.gap))),
        distribution(L('出行方式', 'Travel modes'), [...(d.mode || []),d.metro]) || note(d.trips>0?L('出行方式统计中。','Updating mode split…'):L('这里还没有出行记录。','No trips recorded here yet.')),
        note(L('可改乘量为估算值，已排除短途步行。','Potential is an estimate and excludes short walks.')),
        h('div',{class:'mob-tabs'},btn(L('地铁潜力','Potential'),layer('gap','gapView','potential')),btn(L('职住结构','Homes & jobs'),layer('jobs','jobsView','mix')),btn(L('通勤方向','Commutes'),layer('flow','flow','commute'))));
    }
    wait(ui,node,paint);
    return node;
  }
  function walkCells(g, id) {
    const a = g.model.net.acc, k = g.model.net.C.sIndex.get(id), w = g.city.W, out = [];
    if (!a?.cellWalk || !a.cellStation || k === undefined) return out;
    for (let c=0;c<a.cellWalk.length;c++) if (a.cellStation[c] === k && a.cellWalk[c] <= CFG.walk.maxAccessM)
      out.push({x:c%w+.5,y:Math.floor(c/w)+.5,mode:'walk',km:a.cellWalk[c]/1000});
    return out;
  }
  // 同一行政区可能跨越多格，附上格内代表位置附近的地名，仍按原分区计数。
  function placeName(rows,p) {
    const label=p.name || L('片区','Zone');
    if (rows.filter(q=>q.name===p.name).length===1 && p.name) return label;
    let nearest=null,distance=Infinity;
    for (const [name,x,y] of CM.DATA.places || []) {
      const d=(x-p.x)**2+(y-p.y)**2;
      if (d<distance) {distance=d;nearest=name;}
    }
    const grid=String.fromCharCode(65+Math.min(7,Math.floor(p.x*8/CFG.W)))+(1+Math.min(7,Math.floor(p.y*8/CFG.H)));
    return h('span',null,h('span',null,label.replace(/（.*?）$/,'')),' · ',h('span',null,distance<81 ? nearest : grid));
  }
  function fit(ui, s, points) {
    let l=s.x, t=s.y, r=l, b=t;
    for (const p of points) {l=Math.min(l,p.x);t=Math.min(t,p.y);r=Math.max(r,p.x);b=Math.max(b,p.y);}
    // 竖屏时详情从底部弹出，取剩下的地图中心，并反投影到当前视角。
    const R=ui.R, vp=ui.mapViewport(), panel=ui.right.getBoundingClientRect();
    if (panel.left<R.w*.3 && panel.top>vp.y0+50) vp.y1=Math.min(vp.y1,panel.top-10);
    const cx=(vp.x0+vp.x1)*.5, cy=(vp.y0+vp.y1)*.5;
    const zoom=U.clamp(Math.min((vp.x1-vp.x0)*.78/(r-l+4),(vp.y1-vp.y0)*.76/(b-t+4)),5,28);
    const p=R.unproject(cx,cy,0);
    R.flyTo((l+r)*.5+(R.cam.cx-p.x)*R.z/zoom,(t+b)*.5+(R.cam.cy-p.y)*R.z/zoom,zoom);
  }
  function station(ui,id) {
    const g = ui.g(), s = g.net.stations[id], root = h('div',{class:'mob-root'});
    let v = state.get(g);
    if (!v || v.id!==id) { v = {id,dt:'avg',tab:'from',rank:-1,filter:'all'}; state.set(g,v); }
    const key = g.model.net?.C.sIndex.get(id);
    v.rows = [];
    if (key === undefined || !g.model.net.C.serviced[key]) {
      root.append(note(reason('closed'))); return root;
    }
    const set = (prop,zoom) => x => {v[prop]=x;v.rank=-1;paint();if (zoom && v.rows.length) fit(ui,s,v.rows);};
    function catchment(box) {
      const a = v.access;
      v.rows = v.filter==='all' ? a : a.filter(p => p.mode===v.filter);
      box.append(tabs([['all',L('全部','All')],...modeKey.map((key,i) => [key,L(modes[i],modeNames[i])])],v.filter,set('filter',true)));
      if (!v.rows.length) box.append(note(L('未找到符合条件的接驳范围。','No catchment for this mode.')));
      else {
        box.append(h('div',{class:'mob-keys'}, modeKey.map((key,i)=>{
          const rows = v.rows.filter(p=>p.mode===key);
          if (!rows.length) return null;
          return h('div',null,h('i',{style:{background:color(i,dyes[i])}}),h('span',null,L(modes[i],modeNames[i])), h('b',null, U.fmtNum(Math.max(...rows.map(p=>p.km)),1)+' km'));
        })));
      }
      box.append(note(L('数字为最远接驳距离。色块为步行 15 分钟内最近车站是本站的区域，圆点为其他接驳片区中心。','Maximum distance by mode. Blocks show where this is the nearest station within a 15-minute walk. Dots mark other feeder zones.')));
    }
    function paint() {
      const d = CM.Mobility.station(g,id,v.dt), access = v.tab==='access', data = d[v.tab] || [];
      v.daily = g.model.stDaily;
      v.rows = [];
      const box = h('div',{class:'mob-box'},heading(L('本站进站乘客','Passengers boarding here'),
        btn(L('地图全览','Fit map'),()=>{v.rank=-1;paint();fit(ui,s,v.rows);},null,'locate')),
        tabs([['from',L('来源','Origins')],['to',L('去向','Destinations')],['access',L('接驳范围','Catchment')]],v.tab,set('tab',true)));
      if (access) {
        if (v.netVersion !== g.netVersion || v.roadVersion!==g.city.roadVersion || v.month!==g.ym() || !v.access) {
          v.netVersion = g.netVersion; v.roadVersion = g.city.roadVersion; v.month=g.ym();
          v.access = walkCells(g,id).concat(CM.Mobility.access(g,id));
        }
        catchment(box);
      } else if (!data.length || !(d.inn > 0)) box.append(note(d.inn>0?L('暂未统计到片区流向，可先查看接驳范围。','Zone flows unavailable. Check the catchment instead.'):L('暂无进站客流，可查看接驳范围。','No boardings yet. Check the catchment instead.')));
      else {
        v.rows = data.filter(p => p.count>0).slice(0,6);
        if (v.rank>=v.rows.length) v.rank=-1;
        const hue = color(v.tab==='from'?0:1,v.tab==='from'?'#148b77':'#3874d3');
        box.append(note(v.tab==='from'?L('上车前从哪里出发？按片区估算，点选查看流向。','Where did they start? Select an estimated origin.') : L('下车后要去哪里？按片区估算，点选查看流向。','Where do they end up? Select an estimated destination.')));
        box.append(h('div',{class:'mob-list',style:{'--mob-hue':hue}},v.rows.map((p,i)=>h('button',{type:'button',class:'mob-rank'+(i===v.rank?' on':''),'aria-pressed':String(v.rank===i),onclick:()=>{
          v.rank=v.rank===i?-1:i;paint();fit(ui,s,v.rank===-1?v.rows:[p]);
        }},h('b',null,i+1),h('span',null,placeName(v.rows,p)),h('strong',null,p.count<.5?'<1':fmt(p.count)),h('small',null,ratio(p.count/d.inn))))));
      }
      const metrics = h('div',{class:'mob-box'}, heading(L('日均客流','Daily ridership'),L('人次 / 日','Trips / day')),
        h('div',{class:'mob-stats'},stat(L('进站','Entries'),fmt(d.inn)),stat(L('出站','Exits'),fmt(d.out)),stat(L('换乘','Transfers'),fmt(d.xfer))));
      const potential = h('div',{class:'mob-box'},heading(L('预计进站潜力','Potential entries'),fmt(d.potential)+' '+L('人次 / 日','trips / day')),
        note(L('按现有线路成熟后、全程节省 5 分钟估算，含当前进站客流。','Estimate includes current entries and assumes mature service on existing lines with five minutes saved per trip.')));
      if (Number.isFinite(d.adoption)) potential.append(heading(L('客流成熟度','Service adoption'),U.fmtPct(d.adoption,0)));
      if (reason(d.reason)) potential.append(h('div',{class:'mob-tip'},ic('info',15),h('span',null,reason(d.reason))));
      root.replaceChildren(tabs([['avg',L('周平均','Daily avg.')],...dayTypes()],v.dt,set('dt')),metrics,box,potential);
      if (d.inn>0) {
        const dist = h('div',{class:'mob-box'});
        for (const el of [distribution(L('到站方式','Access mode'),d.mode),distribution(L('出行目的','Trip purpose'),d.purpose,true)]) if (el) dist.append(el);
        if (dist.children.length) root.append(dist);
      }
    }
    wait(ui,root,paint);
    return root;
  }

  // 用同一套地图投影画流向，缩放、旋转或切换 3D 时指向仍落在对应片区。
  function arc(ctx,R,a,b,hue,weight,phase,motion) {
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
    if (!(len>12 && len<1e5)) return;
    const bend=Math.min(65,len*.17)/len, x=(a.x+b.x)*.5+dy*bend,y=(a.y+b.y)*.5-dx*bend;
    if (Math.max(a.x,b.x,x)<-12||Math.min(a.x,b.x,x)>R.w+12||Math.max(a.y,b.y,y)<-12||Math.min(a.y,b.y,y)>R.h+12) return;
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.quadraticCurveTo(x,y,b.x,b.y);
    ctx.lineWidth=weight+2;ctx.strokeStyle='rgba(255,255,255,.72)';ctx.stroke();
    ctx.lineWidth=weight;ctx.strokeStyle=hue;ctx.stroke();
    const t=motion ? .13+.72*((R.time*.31+phase)%1) : .64, s=1-t;
    const u=s*s*a.x+2*t*s*x+t*t*b.x,v=s*s*a.y+2*t*s*y+t*t*b.y;
    ctx.save();ctx.translate(u,v);ctx.rotate(Math.atan2(s*(y-a.y)+t*(b.y-y),s*(x-a.x)+t*(b.x-x)));
    ctx.beginPath();ctx.moveTo(6,0);ctx.lineTo(-5,-5);ctx.lineTo(-3,0);ctx.lineTo(-5,5);ctx.closePath();
    ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();ctx.fillStyle=hue;ctx.fill();ctx.restore();
  }
  function commute(ctx,R) {
    const g=R.game, m=g.model;
    if (!m.trafficReady() || m.dailyStale) return;
    let d=commuteCache.get(g);
    if (!d || d.daily!==m.daily || d.version!==m.version) {
      d = {daily:m.daily,version:m.version,rows:CM.Mobility.commute(g)};
      commuteCache.set(g,d);
    }
    const hue=AX.color('#275caf'),motion=!CM.Settings.reducedMotion();
    let shown=0;
    ctx.save();ctx.lineJoin='round';ctx.globalAlpha=.86;
    for(const p of d.rows) {
      const a=R.P(p.x,p.y), b=R.P(p.tx,p.ty);
      if (Math.max(a.x,b.x)<0||Math.min(a.x,b.x)>R.w||Math.max(a.y,b.y)<0||Math.min(a.y,b.y)>R.h||Math.hypot(b.x-a.x,b.y-a.y)<20) continue;
      arc(ctx,R,a,b,hue,1+3*Math.sqrt(p.count/Math.max(1,d.rows[0].count)),shown*.27,motion);
      if (++shown>=(R.w<650?10:20)) break;
    }
    ctx.restore();
  }
  function draw(ui,ctx,R) {
    const g=R.game, v=state.get(g);
    if (!v || !v.rows.length || ui._tab?.station!=='mobility' || !ui.topIs(['station']) || ui.stack[ui.stack.length-1].id!==v.id ||
        ui.right.classList.contains('closed') || v.daily!==g.model.stDaily || g.model.dailyStale) return;
    const s=g.net.stations[v.id];
    if (!s) return;
    const a=R.P(s.x,s.y),motion=!CM.Settings.reducedMotion();
    ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
    if (v.tab==='access') {
      const cols=dyes.map((c,i)=>color(i,c));
      for(const p of v.rows) {
        const b=R.P(p.x,p.y),k=modeKey.indexOf(p.mode);
        if (k<0 || b.x<-150 || b.x>R.w+150 || b.y<-150 || b.y>R.h+150) continue;
        ctx.fillStyle=cols[k];ctx.beginPath();
        if (k===0) {
          const u=R.P(p.x-.5,p.y-.5), t=R.P(p.x+.5,p.y-.5), w=R.P(p.x+.5,p.y+.5), q=R.P(p.x-.5,p.y+.5);
          ctx.moveTo(u.x,u.y);ctx.lineTo(t.x,t.y);ctx.lineTo(w.x,w.y);ctx.lineTo(q.x,q.y);ctx.closePath();ctx.globalAlpha=.36;
        } else {
          ctx.arc(b.x,b.y,4.5,0,Math.PI*2);ctx.lineWidth=2.5;ctx.strokeStyle='#fff';ctx.globalAlpha=.93;ctx.stroke();
        }
        ctx.fill();
      }
    } else {
      const src=v.tab==='from', hue=color(src?0:1,src?'#148b77':'#3874d3');
      for(let i=v.rows.length-1;i>=0;i--) {
        if (v.rank>=0 && v.rank!==i) continue;
        const p=v.rows[i], b=R.P(p.x,p.y);
        arc(ctx,R,src?b:a,src?a:b,hue,1.3+3*Math.sqrt(p.count/Math.max(1,v.rows[0].count)),i*.26,motion);
        if (b.x<-12||b.x>R.w+12||b.y<-12||b.y>R.h+12) continue;
        ctx.beginPath();ctx.arc(b.x,b.y,10,0,Math.PI*2);ctx.fillStyle=hue;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();
        ctx.font='bold 12px sans-serif';ctx.fillStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(i+1,b.x,b.y+.5);
      }
    }
    ctx.restore();
  }
  // 仅在构建覆盖热力贴图时计算一次接驳方式。
  function feederModes(model,acc) {
    const data=new Uint8Array(model.Z);
    if (!acc?.feeders) return data;
    acc.feeders.forEach((rows,z)=>{
      let best;
      for (const x of rows || []) if (!best || x.km<best.km) best=x;
      if (best) data[z]=best.bike>=best.bus && best.bike>=best.car?1:best.bus>=best.car?2:3;
    });
    return data;
  }
  function feedback(g,post) {
    const m=g.model, sd=m.stDaily,C=m.net?.C;
    if (!C || !sd || m.dailyStale || !m.trafficReady()) return;
    const choices = C.stations.map((s,i)=>({s,i,n:sd.inn[i]})).filter(x=>C.serviced[x.i] && x.n>=1).sort((a,b)=>b.n-a.n);
    if (!choices.length) return;
    const s=choices[(g.clock.y*12+g.clock.m)%Math.min(choices.length,8)].s,d=CM.Mobility.station(g,s.id);
    const msg=({
      access:L('到车站还有好一段路，能让我们换乘更方便些吗？','It’s quite a trek to the station. Could we get better connections?'),
      network:L('站就在附近，可去常去的地方还得绕路，想少换乘几次。','The station is close, but my usual trips still involve a detour. Fewer transfers would help.'),
      frequency:L('等车和挤车都耽误时间，能不能多开几班？','Waiting and crowded trains really slow us down. Could we get more trains?'),
      growing:L('最近开始试着坐地铁出门了，还在熟悉线路。','Just started taking the metro. Still learning the routes!')
    })[d.reason];
    const k=d.mode.indexOf(Math.max(...d.mode)),part=d.mode[k]/Math.max(1,d.inn);
    const how=[L('步行','foot'),L('骑车','bike'),L('坐公交','bus'),L('开车','car')][k];
    if (!msg && !(part>0)) return;
    const line=msg || L('我每天'+how+'到站，和我一样的乘客大约占了 '+U.fmtPct(part,0)+'。','I get to the station by '+how+'. About '+U.fmtPct(part,0)+' of us do the same.');
    post(msg && d.reason!=='growing'?'idea':'good','mobility',s.name+L('站 · ',' · ')+line,d.inn,{station:s.id,mobility:true},[L('客流','Ridership')],s.name,null,null,{inn:d.inn,reason:d.reason});
  }
  function navigation(shares) {
    const values=['walk','bike','bus','car','background','metro'].map(k=>shares[k]);
    return distribution(L('预计出行比例','Estimated mode split'),values) || note(L('暂无出行记录。','No trips yet.'));
  }
  CM.MobilityUI={station,zone,commute,draw,feederModes,feedback,navigation};
})(window.CM);
