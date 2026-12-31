'use strict';
// 地铁圈使用已经结算的市民故事和运营数据。这里不请求路线、不启动客流求解。
(function (CM) {
  const L = CM.CircleLife = {};
  const hash = s => {
    let h = 2166136261;
    for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  const POST = 0x100000000;
  const tr = s => CM.I18n?.text(s) ?? s;
  const english = () => CM.I18n?.get() === 'en';
  const people = g => Array.isArray(g.folks?.list) ? g.folks.list : [];
  const byId = (g, id) => people(g).find(c => c.id === id);
  // 极少数旧档有两人抽到同一个昵称编号。保留首人的旧账号。
  L.handleOf = (g,c) => {
    if (!c) return '';
    const hd = c.handle || '@life_' + c.id;
    const first = people(g).find(a => a.handle === hd);
    return first && first.id !== c.id ? hd + '_' + c.id : hd;
  };
  const resident = (g,hd) => typeof hd === 'string' && hd.startsWith('@life_') ?
    people(g).find(c => L.handleOf(g,c) === hd) : null;
  L.idOf = (g,hd) => resident(g,hd)?.id ?? null;
  L.profile = (g,hd) => {
    const c = resident(g,hd);
    if (!c) return '';
    const role = c.kind === 'retiree' ? (english()?'Retired':'退休') : c.role;
    const trip = [c.home?.name, c.dest?.name].filter(Boolean).map(tr).join(' → ');
    return [tr(role),trip].filter(Boolean).join(' · ');
  };
  function citizen(g,c) {
    return {handle:L.handleOf(g,c),nick:c.nick,ch:c.nick.charAt(0),color:c.color};
  }
  function card(key,who,ym,kind,topic,tags,place,at,meta,weight=0) {
    const seed = hash(key), likes = 3 + seed % 21 + Math.round(Math.sqrt(Math.max(0,weight)));
    return {id:POST+seed,who,ym,kind,topic,tags,place,at,meta,w:weight,likes,
      replies:0,reposts:Math.floor(likes/7),views:likes*(10+seed%19),ago:1+seed%24};
  }
  // 存原始事件而非已经翻译的句子，保留发帖当时的地名与身份。
  const diary = {
    school:[
      ['去{b}的路都走熟了，今天才发现巷子口有棵好大的树。','I know the way to {b} by heart. How did I miss that huge tree on the corner?'],
      ['放学一路和同学聊，走到{a}了，话还没说完。','We talked all the way home from school and still had more to say when we got to {a}.'],
      ['跟同学约好明早在{b}附近碰头。谁迟到谁背书包！','Meeting a friend near {b} tomorrow. Last one there carries both our bags!']
    ],
    night:[
      ['从{b}下夜班回来，{a}的早饭摊刚好开张。','On my way back from the night shift at {b}, the breakfast stalls in {a} were just opening.'],
      ['大家去上班，我往{a}走。值完夜班最喜欢这一小段清静。','Everyone heads to work as I head back to {a}. My favourite quiet moment after a night shift.']
    ],
    retiree:[
      ['去{b}转了一圈，碰上老邻居，索性多走了一程。','Ran into an old neighbour near {b}. We went on a longer walk together.'],
      ['没赶时间，慢慢从{a}出门，连路边的花都数了一遍。','Left {a} in no hurry today. Stopped to count the flowers along the road.']
    ],
    walk:[
      ['走去{b}的路上，遇到一只猫。回头它还跟着我。','A cat tagged along on my walk to {b}. I turned round and it was still there.'],
      ['从{a}走到{b}，熟到哪段路有树荫我都记得。','I know every patch of shade on the walk from {a} to {b}.']
    ],
    metro:[
      ['今天坐{l}去{b}，忽然想知道沿途哪一站最值得下车走走？','Took {l} to {b} today. Which stop along the way is worth exploring?'],
      ['去{b}的路上又在{l}遇见那个熟面孔。今天终于打了个招呼。','Saw a familiar face on {l} on my way to {b}. Finally said hello today.'],
      ['上了{l}就开始看书，去{b}这趟刚好够读完一章。','Opened my book on {l}. The ride to {b} was just long enough to finish a chapter.']
    ],
    street:[
      ['路过{a}的时候闻到面包香，一早就惦记着回来的路了。','Smelled fresh bread in {a} this morning. Already looking forward to the way home.'],
      ['住在{a}这么久，今天第一次从巷子另一头绕回家。','All this time living in {a}, and today was my first walk home from the other end of the lane.'],
      ['你们经过{b}会在哪儿吃饭？想换一家试试。','Where do you eat near {b}? I feel like trying somewhere new.'],
      ['刚走到{a}才想起忘带伞。还好邻居愿意跟我撑一把。','Got to {a} before I realised I’d forgotten my umbrella. A neighbour shared theirs.'],
      ['早上没睡醒，跟着人群一拐弯，差点走错去{b}的路。','Followed the crowd round a corner this morning and nearly took the wrong way to {b}.'],
      ['{a}的街坊跟我打招呼，问我怎么今天不赶时间。原来平时走得那么急。','A neighbour in {a} asked why I wasn’t in a hurry today. Do I usually walk that fast?']
    ]
  };
  function format(pair,data) {
    const template = pair[english() ? 1 : 0];
    return tr(template.replace(/\{(\w+)\}/g,(_,k)=>tr(String(data[k] ?? ''))));
  }
  function daily(g,c,previous) {
    const ym = g.ym(), seed = hash(c.id + ':' + ym + ':' + g.seed);
    const cur = c.cur?.ym === ym && c.netV === g.netVersion && c.cur.lines?.every(id=>g.net.lines[id]) ? c.cur : null;
    let family = 'street';
    if (seed%3) {
      if (cur?.mode === 'metro' && cur.labels?.[0]) family = 'metro';
      else if (c.kind === 'nurse') family = 'night';
      else if (c.kind === 'student' || c.kind === 'teen') family = 'school';
      else if (c.kind === 'retiree') family = 'retiree';
      else if (cur?.mode === 'walk') family = 'walk';
    }
    const a = c.home.name, b = c.dest.name;
    const meta = {circleEvent:'daily',folkId:c.id,family,index:(seed>>>6)%diary[family].length,a,b};
    // 读档后线网版本号从零开始计数。已发过的通勤日常仍引用发帖时的线路名。
    if (previous && Object.hasOwn(diary,previous.family) && Number.isInteger(previous.index) &&
        diary[previous.family][previous.index] && (previous.family!=='metro'||typeof previous.l==='string')) {
      family = meta.family = previous.family;
      meta.index = previous.index;
      if (family==='metro') meta.l = previous.l;
    } else if (family === 'metro') meta.l = cur.labels[0];
    const p = card('diary:'+c.id+':'+ym+':'+family,citizen(g,c),ym,'life','city',['市民故事',a],a,null,meta);
    return L.localize(g,p);
  }
  function story(g,c,r) {
    const meta = {circleEvent:r.kind,folkId:c.id,story:r.text};
    if (r.meta?.busChange) meta.busChange = r.meta.busChange;
    const tags = r.tone === 'life' ? ['市民故事'] : ['通勤','市民故事'];
    const p = card('story:'+c.id+':'+r.id+':'+r.ym,citizen(g,c),r.ym,r.tone,'city',tags,'',null,meta);
    return L.localize(g,p);
  }
  function recent(g,hd) {
    const log = g.folks?.log;
    if (!Array.isArray(log)) return [];
    const result = [], oldest = hd ? 0 : g.ym();
    for (let i=log.length-1;i>=0 && result.length<12;i--) {
      const r = log[i];
      if (!r || typeof r.text !== 'string' || r.ym>g.ym()) continue;
      if (r.ym<oldest) break;
      const c = byId(g,r.fid);
      if (c && (!hd || hd===L.handleOf(g,c))) result.push(story(g,c,r));
    }
    return result;
  }
  function diaries(g) {
    const list = people(g).filter(c=>c.home?.name && c.dest?.name);
    if (!list.length) return [];
    const offset = (hash(g.seed)+2*g.ym())%list.length;
    // 首次进故事页会集中补记人物介绍；不因此撤掉本月原来可见的生活帖。
    const intros = new Set();
    const log = g.folks.log;
    for (let i=(log?.length||0)-1;i>=0&&log[i].ym===g.ym();i--) if (log[i].kind==='intro') intros.add(log[i].fid);
    const out = [], life = g.voices?.life;
    const prior=life?.ym===g.ym() && Array.isArray(life.diaries) ? life.diaries.slice(0,2) : [];
    for (let i=0;i<list.length && out.length<2;i++) {
      const c = list[(i+offset)%list.length];
      if (c.lastPost===g.ym() && !intros.has(c.id)) continue;
      const post=daily(g,c,prior.find(m=>m?.folkId===c.id));
      if (out.some(p=>p.meta.family===post.meta.family && p.meta.index===post.meta.index)) {
        post.meta.index = (post.meta.index+1)%diary[post.meta.family].length;
        post.text=L.localize(g,post).text;
      }
      out.push(post);
    }
    if (life?.ym===g.ym() && (!prior.length || out.some((p,i)=>prior[i]?.folkId!==p.meta.folkId))) {
      life.diaries=out.map(({meta:{folkId,family,index,l}})=>({folkId,family,index,...(l?{l}:{})}));
    }
    return out;
  }
  L.postsOf = (g,hd) => {
    const c = resident(g,hd);
    if (!c) return [];
    const posts = recent(g,hd);
    const today = diaries(g).find(p=>p.meta.folkId===c.id);
    if (today) posts.unshift(today);
    if (!posts.length && c.home?.name && c.dest?.name) posts.push(daily(g,c));
    return posts.slice(0,12);
  };
  L.postOf = (g,hd) => L.postsOf(g,hd)[0] || null;
  L.find = (g,id) => {
    if (!Number.isSafeInteger(id) || id<POST) return null;
    for (const c of people(g)) {
      const hit = L.postsOf(g,L.handleOf(g,c)).find(p=>p.id===id);
      if (hit) return hit;
    }
    return null;
  };
  // 只描述两次已发布结果间的确切变化。客流未改善时不替乘客断言“已经不挤了”。
  const report = (topic,tag,zh,en,kind='good') => ({topic,tag,phrase:[zh,en],kind});
  const reports = {
    newLine: report('line','线路','今天总算坐上{l}了。我打算先在{s}下车，走走平常没去过的那几条街。','Finally rode {l}! I’m getting off at {s} to explore some unfamiliar streets.'),
    takeover: report('line','运营','旧铁路也接进来了。{l}经过{s}这段，小时候我就坐过。','That railway is part of our network now! I remember riding through {s} as a child.'),
    extension: report('line','线路','以前{l}坐到{a}就得下车。今天没下，一路坐到了{b}。','I used to have to get off {l} at {a}. Today I stayed on all the way to {b}.'),
    shorter: report('line','线路','{l}现在比以前少停了几站。最近要出门的，先看一眼停站表吧。','{l} serves fewer stops now. Check the stop list before you head out.','idea'),
    moreTrains: report('line','发车间隔','早上赶{l}，以前大概 {a} 分钟来一趟，现在差不多 {b} 分钟了。错过一班没那么慌。','On my morning trip on {l} the gap between trains is down from about {a} minutes to {b}. Missing one feels less stressful.'),
    lessTrains: report('line','发车间隔','早上{l}两趟车之间现在大概要等 {b} 分钟，以前是 {a} 分钟。明天得早点出门。','Trains on {l} are now about {b} minutes apart in the morning, up from {a}. I’ll leave earlier tomorrow.','bad'),
    longer: report('line','列车编组','{l}的车比以前长了。以前站在车尾的位置，现在往后还有车厢！','Longer trains on {l}! Where the last car used to stop there’s now more train behind me.'),
    fareUp: report('fare','票价','算了算，同样坐十公里，车钱比原来高了。每天来回两趟，得把这笔钱也留出来。','Ten kilometres costs more than it used to. I’ll have to budget for both trips every day.','bad'),
    fareDown: report('fare','票价','刚算了一下，同样坐十公里，车钱比之前少了。常坐的人应该也发现了吧？','I did the sums. The same ten-kilometre trip costs less now. Have other regulars noticed?'),
    shared: report('xfer','同台换乘','在{s}站，{a}和{b}有些方向能同台换车了。先看清往哪边走，别跟着人群上楼。','At {s} you can change between {a} and {b} on the same platform in some directions. Check the signs before following everyone upstairs.'),
    direct: report('xfer','换乘','在{s}站换{a}和{b}，现在可以走直连通道了。下次走这条试试。','There’s now a direct passage between {a} and {b} at {s}. I’ll try it next time.'),
    hall: report('newst','站厅','{s}站的站厅比以前大了。下班约人见面，又得重新找个碰头的地方了。','The concourse at {s} is bigger now. Time to pick a new meeting spot after work.'),
    shops: report('newst','车站','{s}站里多了铺子。你们赶车的时候会进去逛，还是回家路上再看？','More shops at {s}. Do you browse before catching a train or on your way home?'),
    entrance: report('newst','车站','{s}站多了出入口，今天特地换了个口出来。原来这边是这条街！','More entrances at {s}. I tried a new one today and finally worked out where that street leads.'),
    lift: report('newst','车站','{s}站多了电梯。下回带家人出门，想从这边走。','More lifts at {s}. I’ll try that way next time I’m out with the family.'),
    gates: report('newst','站厅','{s}站加了闸机。明天想换一排走走，看早上队伍会不会短一点。','They added gates at {s}. I’ll try another row tomorrow to see if the morning queue is shorter.'),
    renovation: report('newst','车站','刚在{s}站下车，差点没认出来，站里的布置换了。','Almost didn’t recognise {s} when I stepped off the train. The station has a new look.','life'),
    event: report('fac','设施','这月{a}在{b}办，约了几个人一起去。到时候散场，大家准备怎么回家？','A few of us are going to {a} at {b} this month. How’s everyone getting home afterwards?','life'),
    project: report('fac','城市发展','{a}这月启用了。以前路过总想知道里面什么样，终于有机会去看看。','{a} opened this month. I’ve always wondered what it looks like inside. Time to visit!','life')
  };
  L.localize = (g,p) => {
    const m = p?.meta;
    if (!m?.circleEvent) return p;
    const pair = m.circleEvent==='daily' ? diary[m.family]?.[m.index] : reports[m.circleEvent]?.phrase;
    const story = m.busChange && CM.Folks?.busStory?.(m.busChange);
    const text = typeof m.story==='string' ? tr(story || m.story) : Array.isArray(pair) ? format(pair,m) : p.text;
    return {...p,text};
  };
  const limits = {station:1024,line:192};
  const snapshots = new WeakMap();
  // 只存标识和规模，不复制线路几何、客流表、站内图或乘客行程。
  function station(C,i) {
    const s=C.stations[i], d=s.design, f=C.stationFlow?.[i], look=d||s.finish;
    const size=1+['S','M','L','XL'].indexOf(s.size);
    const active = lid => C.stationLines[i]?.has(lid);
    const pair=s.xp?.length===2 && s.xp.every(active) ? s.xp.slice().sort().join(':') : '';
    const row=[s.id,size];
    if (!look && !pair) return row;
    const counts={shop:0,lift:0,gate:0};
    for (const a of f?.fac || d?.facilities || []) {
      if (a.cap!==0 && Object.hasOwn(counts,a.kind)) counts[a.kind]+=a.count;
    }
    const link=d?.transfers?.find(t=>t.kind==='direct'&&active(t.a)&&active(t.b));
    const style=look?.style;
    const decor=style || look?.decor?.length ? hash([style?.theme,style?.light,style?.accent,...(look.decor||[]).map(t=>t.kind)].join(':')) : 0;
    row.push(f?.doors?.length ?? d?.exits?.length ?? 0,counts.gate,counts.shop,counts.lift,pair,
      link?[link.a,link.b].sort().join(':'):'',decor);
    return row;
  }
  function snapshot(g,previous) {
    const m=g.model, net=m.net, C=net.C, am=m.resultsFor('wd').per[0];
    const plan=m.fleetOf?.(net), lines=new Map(), stations=previous || [];
    const complex = new Set();
    for (const rt of C.routes) {
      if (rt.svc) { complex.add(rt.lineId); continue; }
      if (rt.stIds.length<2) continue;
      const r=rt.id, line=rt.lineId, freq=am.freq[r];
      if (lines.has(line)) { complex.add(line); continue; }
      if (lines.size>=limits.line) break;
      // 多交路分支、双向环线不把两向频率混成某一班车的发车间隔。
      const stops=rt.stIds;
      const gap=freq>0 ? Math.round(60/freq*10) : 0;
      if (rt.loop) complex.add(line);
      const cars=plan?.[r]?.cars ?? rt.cars;
      lines.set(line,[line,stops.length,stops[0],stops[stops.length-1],gap,Number.isInteger(cars)?cars:0]);
    }
    for(const line of complex)if(lines.has(line))lines.get(line).push(1);
    if (!previous) for (let i=0;i<C.stations.length && stations.length<limits.station;i++) {
      if (C.serviced[i]) stations.push(station(C,i));
    }
    const fare=CM.Tasks?.fareLevel(g.econ?.fare);
    return {line:[...lines.values()], station:stations, fare:Number.isFinite(fare)?fare:null};
  }
  function stationNews(g,old,row) {
    const s=g.net.stations[row[0]]?.name;
    if (!s) return;
    for (const [index,type] of [[6,'shared'],[7,'direct']]) {
      if (!row[index] || old[index]===row[index]) continue;
      const [a,b]=row[index].split(':').map(id=>g.net.lines[id]?.name);
      if (a&&b) return {circleEvent:type,s,a,b};
    }
    if (row[1]>old[1]) return {circleEvent:'hall',s};
    if (row[4]>(old[4]||0)) return {circleEvent:'shops',s};
    // 普通站没有显式设施数据，首次设计按编辑器自动布局的默认数量作参照。
    if (row[2]>(old[2]||[0,2,2,4,6][old[1]])) return {circleEvent:'entrance',s};
    if (row[3]>(old[3]||[0,2,4,8,16][old[1]])) return {circleEvent:'gates',s};
    if (old[2]&&row[5]>old[5]) return {circleEvent:'lift',s};
    if (row[8]&&old[8]!==row[8]) return {circleEvent:'renovation',s};
  }
  function lineNews(g,old,row) {
    const line=g.net.lines[row[0]], l=line?.name;
    if (!l || !row[4] && !old) return;
    if (!old) {
      const s=g.net.stations[row[2]]?.name;
      if (s) return {circleEvent:line.tk?'takeover':'newLine',l,s};
      return;
    }
    if (old[6]||row[6]) return;
    if (old[1]<row[1] && row[4]) {
      const stops=g.model.net.C.routes.find(r=>r.lineId===line.id&&!r.svc)?.stIds;
      for (const [from,to] of [[old[2],row[2]],[old[3],row[3]]]) {
        if (from===row[2] || from===row[3] || !stops?.includes(from)) continue;
        const a=g.net.stations[from]?.name,b=g.net.stations[to]?.name;
        if (a && b) return {circleEvent:'extension',l,a,b};
      }
    }
    if (old[1]>row[1] && row[4]) return {circleEvent:'shorter',l};
    if (!old[4] || !row[4] || old[2]!==row[2] || old[3]!==row[3]) return;
    if (old[5] && row[5]>old[5]) return {circleEvent:'longer',l};
    if (Math.abs(old[4]-row[4])>=Math.max(5,old[4]*.2)) {
      return {circleEvent:old[4]>row[4]?'moreTrains':'lessTrains',l,a:old[4]/10,b:row[4]/10};
    }
  }
  function changes(g,base,next) {
    const news=[], kinds=new Set(), changes=[];
    for (const kind of ['station','line']) {
      if (base[kind]===next[kind]) continue;
      const prior = new Map(base[kind].slice(0,limits[kind]).filter(Array.isArray).map(row=>[row[0],row]));
      for (const row of next[kind]) {
        const id=row[0], old=prior.get(id);
        if (old && old.length===row.length && old.every((v,i)=>v===row[i])) continue;
        const meta=kind==='station' ? old&&stationNews(g,old,row) : lineNews(g,old,row);
        if (!meta) continue;
        if (changes.length<24) changes.push([kind,id,old||null]);
        if (kinds.has(meta.circleEvent)) continue;
        kinds.add(meta.circleEvent);
        news.push({at:{[kind]:id},meta});
      }
    }
    if (base.fare!=null && next.fare!=null && Math.abs(base.fare-next.fare)>1e-6 && g.model.daily?.metro>0)
      news.unshift({at:null,meta:{circleEvent:base.fare<next.fare?'fareUp':'fareDown'}});
    return {items:news.slice(0,6),changes};
  }
  function restoreBase(last) {
    const base={station:last.station,line:last.line,fare:last.startFare??last.fare};
    if (!Array.isArray(last.changes)) return base;
    // 同月读档时只还原有反馈的少量旧行。下一月直接采用已保存的月底状态。
    for (const kind of ['station','line']) {
      const changes=last.changes.slice(0,24).filter(c=>c?.[0]===kind);
      if (!changes.length) continue;
      const prior=new Map(base[kind].slice(0,limits[kind]).filter(Array.isArray).map(row=>[row[0],row]));
      for (const [,id,row] of changes) {
        if (row===null) prior.delete(id);
        else if (Array.isArray(row)) prior.set(id,row);
      }
      base[kind]=[...prior.values()];
    }
    return base;
  }
  function monitor(g) {
    const m=g.model;
    if (!m?.net?.C || !m.trafficReady()) return [];
    const ym=g.ym(),cache=snapshots.get(g);
    const key=[ym,g.netVersion,g.fleet?.ver,CM.Model.fareKey(g.econ.fare)].join('/');
    if (cache?.key===key && cache.net===m.net) return cache.items;
    const v=g.voices ||= {follow:{},seen:0};
    const last=v.life;
    const next=snapshot(g,cache?.C===m.net.C && cache.netVersion===g.netVersion ? cache.next.station : null);
    // 同月有多次改动时始终与本月首次改动前比较；撤回改动后相应反馈也撤回。
    const valid=last?.v===1 && Array.isArray(last.line)&&Array.isArray(last.station)&&last.ym<=ym;
    const base = !valid ? next : last.ym!==ym ? last : cache?.ym===ym ? cache.base : restoreBase(last);
    const diff=changes(g,base,next);
    v.life={v:1,ym,...next,startFare:base.fare,changes:diff.changes};
    if (valid && last.ym===ym && Array.isArray(last.diaries)) v.life.diaries=last.diaries.slice(0,2);
    snapshots.set(g,{key,net:m.net,C:m.net.C,netVersion:g.netVersion,ym,base,next,items:diff.items});
    return diff.items;
  }
  function openings(g) {
    const out=[];
    for (const item of g.plan?.items || []) {
      const ev=item.k==='event' && item.status==='on';
      if (!ev && !(item.k==='proj' && item.status==='open')) continue;
      const date=ev?item.start:item.open;
      if (!date || CM.U.ymIndex(...date)!==g.ym() || !item.fac || !item.name || (ev&&!item.vname)) continue;
      const fac=g.model.fn?.list?.find(f=>f.id===item.fac.id);
      if (!fac || g.city.buildArea && !g.city.inBuildArea(fac.x,fac.y) || !CM.Tasks?.facServable?.(g.city,fac,g.model.fn)) continue;
      out.push({at:{fac:fac.id},meta:{circleEvent:ev?'event':'project',a:item.name,b:item.vname}});
      if (out.length===2) break;
    }
    return out;
  }
  function dispatch(g,{at,meta}) {
    const {topic,tag,kind}=reports[meta.circleEvent];
    const key=topic+':'+(at?.line||at?.station||at?.fac||'fare');
    const n=hash(key), place=meta.l||meta.s||meta.a||'';
    const nick=({line:'通勤族',newst:'老街坊',xfer:'换乘达人',fare:'精打细算的上班族',fac:'本地市民'})[topic];
    const who={nick,handle:'@local_'+n,ch:nick[0],color:['#2e86ab','#7a5195','#16a085','#c0392b'][n%4]};
    const tags=[tag]; if (place && place!==tag) tags.push(place);
    const s=at?.station&&g.model.net.C.sIndex.get(at.station);
    const sd=g.model.stDailyWk||g.model.stDaily, weight=sd && s!=null ? (sd.inn[s]||0)+(sd.out[s]||0) : 0;
    return L.localize(g,card(key+':'+g.ym()+':'+JSON.stringify(meta),who,g.ym(),kind,topic,tags,place,at,meta,weight));
  }
  L.tick = g => {
    if (!g || g.tutorial) return;
    const items=monitor(g);
    const f = g.voices?.follow;
    if (f && Object.keys(f).length) {
      if (people(g).some(c=>f[L.handleOf(g,c)])) CM.Voices?.archive?.(g,[...diaries(g),...recent(g)]);
      if (items.length) CM.Voices?.archive?.(g,items.map(item=>dispatch(g,item)));
    }
    return items;
  };
  L.append = (g,list) => {
    if (g.tutorial) return list;
    const updates=L.tick(g);
    const storyLog = recent(g);
    const stories = storyLog.filter(p=>p.meta.circleEvent!=='intro');
    const life = diaries(g);
    if (!stories.length && !life.length) life.push(...storyLog.slice(0,2));
    const items = [...openings(g),...updates];
    const posts = [];
    for (const item of items) {
      const p=dispatch(g,item);
      if (posts.some(q=>q.meta.circleEvent===p.meta.circleEvent)) continue;
      if (p.topic==='fac' && list.some(q=>q.at?.fac===p.at.fac)) continue;
      posts.push(p);
      if (posts.length===3) break;
    }
    for (const [k,p] of [...posts,...stories,...life].entries()) {
      if (!list.some(q=>p.id===q.id)) list.splice(1+4*k,0,p);
    }
    return list;
  };
})(window.CM);
