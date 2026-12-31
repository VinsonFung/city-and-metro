'use strict';
// 地铁圈里的官方发言随当前城市存档。只观察已经发布的运营数据，不修改模拟或派发任务。
(function (CM) {
  const C = CM.Circle = {};
  const MAX_THREADS = 48, MAX_OPEN = 8, BASE_TRUST = 60;
  const tr = (zh, en) => CM.I18n?.get() === 'en' ? en : (CM.I18n?.text(zh) ?? zh);
  const clamp = n => Math.max(0, Math.min(100, n));
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const actions = ['thanks', 'explain', 'watch', 'promise', 'share'];
  const states = ['sent', 'better', 'same', 'worse', 'retired'];
  function init(g) {
    const v = g.voices ||= { follow: {}, seen: 0 };
    v.follow ||= {};
    return v.circle ||= { trust: BASE_TRUST, threads: [] };
  }
  const records = g => g.voices?.circle?.threads || [];
  const record = (g, id) => records(g).find(r => r.post.id === id);
  const pending = r => r.status === 'sent' && !!r.metric;
  const trust = g => g.voices?.circle?.trust ?? BASE_TRUST;
  C.restore = function (g) {
    const v = g.voices;
    if (!v || typeof v !== 'object' || Array.isArray(v)) { delete g.voices; return; }
    if (!v.follow || typeof v.follow !== 'object' || Array.isArray(v.follow)) v.follow = {};
    for (const [hd, f] of Object.entries(v.follow)) {
      if (typeof f?.who?.nick !== 'string' || !Array.isArray(f.posts)) delete v.follow[hd];
      else f.posts = f.posts.filter(p => p && typeof p.text === 'string' && Array.isArray(p.tags)).slice(0,12);
    }
    const s = v.circle;
    if (!s || !Array.isArray(s.threads)) { delete v.circle; return; }
    s.trust = Number.isFinite(s.trust) ? clamp(Math.round(s.trust)) : BASE_TRUST;
    const ids = new Set();
    s.threads = s.threads.filter(r => {
      const p = r?.post;
      if (!Number.isFinite(p?.id) || ids.has(p.id) || !Number.isFinite(r.ym) || !Number.isFinite(p.ym) ||
          typeof p.text !== 'string' || !Array.isArray(p.tags) || typeof p.who?.nick !== 'string' ||
          typeof p.who.handle !== 'string' || !actions.includes(r.action) || !states.includes(r.status)) return false;
      ids.add(p.id);
      if (r.metric && (!own(targets,r.metric) || !Number.isFinite(r.base))) { r.status = 'retired'; delete r.metric; }
      return true;
    }).slice(0,MAX_THREADS);
    for (const k of ['current','previous']) {
      if (!Array.isArray(s[k])) delete s[k];
      else s[k] = s[k].filter(e => Array.isArray(e) && typeof e[0] === 'string' && Number.isFinite(e[1])).slice(0,12);
    }
  };

  // 每种议题只比同一口径。不可比的月份不结算，停运、撤站、撤线不算缓解。
  const targets = {
    station: [-1, .08, '缓解车站高峰拥挤', 'ease peak crowding at this station'],
    line: [-1, .08, '降低这条线高峰最挤区间的满载率', 'reduce crowding on the busiest section at peak hours'],
    zone: [1, .08, '扩大这片住区的步行到站覆盖', 'bring more homes here within walking distance of a station'],
    facility: [1, .015, '提高到访者乘地铁的比例', 'raise the share of visitors arriving by metro'],
    fare: [-1, .01, '降低十公里行程的票价', 'lower the fare for a ten-kilometre trip']
  };
  function topicOf(p) {
    const a = p.at || {};
    if (p.kind !== 'bad' && p.kind !== 'idea' || p.meta?.circleEvent) return null;
    if (p.topic === 'crowd') return a.station != null ? 'station' : a.line != null ? 'line' : null;
    if (p.topic === 'cover' && Number.isInteger(a.zone)) return 'zone';
    if (p.topic === 'fac' && a.fac != null && !p.meta?.opening) return 'facility';
    if (p.topic === 'fare') return 'fare';
    return null;
  }
  // undefined = 尚无可用统计；null = 对象不再运营。一次复查最多各扫描一遍。
  function sample(g, p, metric, cache) {
    const m = g.model, net = m?.net, a = p.at || {};
    if (!net || !m.trafficReady() || m.dailyStale) return;
    if (metric === 'station') {
      if (!g.net.stations[a.station]) return null;
      const i = net.C.stations.findIndex(s => s.id === a.station);
      if (i < 0 || !net.C.serviced[i]) return null;
      const sd = m.stDailyWk || m.stDaily;
      if (sd) return CM.Model.stRatio(sd,i,net.C);
    } else if (metric === 'line') {
      if (!g.net.lines[a.line]) return null;
      const rows = cache.lines ||= CM.Tasks.crowdOf(g);
      const row = rows.find(x => x.lid === a.line);
      if (!row || row.noTrain) return null;
      return row.lf;
    } else if (metric === 'zone') {
      if (a.zone < 0 || a.zone >= m.Z || !(m.zPop[a.zone] > 0)) return null;
      return net.acc.zCov[a.zone];
    } else if (metric === 'facility') {
      const f = m.fn?.list.find(x => x.id === a.fac) || CM.DATA._campuses?.get(a.fac);
      if (!f) return null;
      const stats = CM.Tasks.facShareOf(m,f,CM.Tasks.facBasis(f));
      if (stats?.vol > 0) return stats.share;
    } else if (metric === 'fare') return CM.Model.fareAt(g.econ.fare,10);
  }
  function subject(p, metric) {
    return metric + '/' + (p.at?.station ?? p.at?.line ?? p.at?.zone ?? p.at?.fac ?? '');
  }
  function criterion(metric) {
    if (!own(targets,metric)) return '';
    if (metric === 'fare') return tr('十公里票价下降至少 1%。','Cut the 10 km fare by at least 1%.');
    const [sign,min] = targets[metric], pct = min * 100;
    const label = {
      zone:tr('步行覆盖率','Walkable coverage'), facility:tr('地铁到访占比','Metro visitor share'),
      station:tr('高峰负荷','Peak station load'), line:tr('最高满载率','Peak load factor')
    }[metric];
    return label + tr((sign>0?'提高':'降低')+'至少 '+pct+' 个百分点。', (sign>0?' up ':' down ')+pct+' percentage points.');
  }
  function evidence(r) {
    if (!Number.isFinite(r.result) || !own(targets,r.metric)) return '';
    if (r.metric === 'fare') return tr('十公里票价变化 ','10 km fare change ') + ((r.result/r.base-1)*100).toFixed(1)+'%';
    return (r.base*100).toFixed(1)+'% → '+(r.result*100).toFixed(1)+'%';
  }
  const explanations = {
    crowd: ['我们会把站内排队和车厢拥挤分开看，解决办法不太一样。','Queues in the station and crowded trains call for different fixes. We look at both.'],
    xfer: ['换乘不只看两站有多近，还得算上站内绕行和上下楼。','The walk inside the station and changes of level matter as much as the distance between stops.'],
    road: ['我们会对照高峰车流的起终点，看地铁能替大家省下哪段路。','Peak traffic patterns help us see which journeys the metro could shorten.'],
    cover: ['选站址时也得看看从小区出门要绕多远，光看直线距离容易漏掉这些。','We look at the walk from each neighbourhood. A station can look close but take a long detour to reach.'],
    fac: ['我们还得看看大家从哪儿来，出发那一头也得方便坐车。','We also look at where visitors set out from. Getting to the train at that end matters too.'],
    fare: ['票价既关系到每天的通勤开销，也要考虑维持班次的成本。','We weigh the cost of daily commutes against the cost of keeping trains running.'],
    newst: ['新站开了，最想知道的是大家从家门口到站里方不方便。','With the new station open, we’d love to hear about the walk from home.'],
    line: ['我们会对照各段的客流看班次，不能只看全线总人数。','We look at ridership section by section when reviewing the timetable.'],
    mobility: ['我们也关心出站后那一段路。说说你平时怎么走吧。','The last stretch matters too. How do you get there from the station?']
  };
  function wording(p, action, metric) {
    const good = p.kind === 'good', life = p.kind === 'life';
    if (action === 'promise' && own(targets,metric)) {
      const t = targets[metric];
      return tr('我们承诺在接下来三个月内' + t[2] + '，到时请再来看看。', 'We commit to ' + t[3] + ' within three months. Let us know how it goes.');
    }
    if (action === 'thanks') return good ? tr('谢谢你来分享！很高兴听到这里的变化。','Thanks for sharing! It’s good to hear about these changes.') :
      life ? tr('谢谢你和我们分享生活里的这段路。','Thanks for sharing a little of your day with us.') :
      tr('谢谢你把路上的难处说出来，这条反馈我们收到了。','Thanks for telling us what made the trip difficult. We hear you.');
    if (action === 'watch') return tr('我们先记下这件事，接下来几个月一起看看有没有变化。','We’ll keep an eye on this over the next few months. Let’s see what changes.');
    if (action === 'share' && p.topic === 'fare') return tr('大家一般一周坐几趟车？哪些出行最受票价影响？','How often do you ride each week? Which trips are most affected by fares?');
    if (action === 'share' && p.topic === 'fac') return tr('去这里的朋友，路上哪一段最费劲？','Which part of the trip is hardest for people visiting this place?');
    if (action === 'share' && p.topic === 'cover') return tr('住在附近的朋友，平时去哪个方向最多？','If you live nearby, which way do you usually travel?');
    if (action === 'share' && p.kind === 'idea') return tr('也请附近的街坊来聊聊，还有哪些地方可以改进？','What else would residents like to see improved here?');
    if (action === 'share') return life || good ? tr('还有谁也常走这条路？来聊聊各自的感受吧。','Who else takes this route? We’d love to hear your stories.') :
      tr('同路的乘客也说说吧，哪一段最耽误时间？','If you make this trip too, which part takes the longest?');
    if (p.meta?.circleEvent && !p.meta.folkId) return tr('这段时间我们也在看变化前后的出行情况，欢迎再来分享。','We’re comparing journeys before and after this change. We’d love to hear how it goes.');
    if (own(explanations,p.topic)) return tr(...explanations[p.topic]);
    return life ? tr('这些日常小事最能让我们了解大家怎么出门。','Little details like this tell us how people get around.') :
      tr('我们也想听听这趟路和以前相比有哪些变化。','How does this trip compare with the way it used to be?');
  }
  function offer(g,p) {
    if (!p?.who || record(g,p.id) || !Number.isFinite(p.id)) return [];
    const choices = ['thanks','explain','share'];
    const t = topicOf(p), key = subject(p,t);
    if (t && p.ym === g.ym() && !g.jumping && !g.pending) {
      const open = records(g).filter(pending);
      if (open.length < MAX_OPEN && !open.some(r => subject(r.post,r.metric) === key)) {
        const n = sample(g,p,t,{});
        if (Number.isFinite(n) && (t === 'zone' ? n < .15 : t === 'facility' ? n < .08 : t === 'fare' ? n > 0 : n > (t === 'line' ? 1 : .9))) {
          choices.splice(1,0,'watch','promise');
        }
      }
    }
    return choices.map(id => ({id, text: wording(p,id,t), promise:id === 'promise',note:id==='promise'?criterion(t):''}));
  }
  C.options = offer;
  C.send = function (g,p,id) {
    if (!offer(g,p).some(o => o.id === id)) return false;
    const s = init(g), ym = g.ym();
    const {who,topic,kind,text,place,tags,meta,at,pic,likes,reposts,views,ago} = p;
    // 站点改名或拆除不能改写历史对话。
    const post = JSON.parse(JSON.stringify({id:p.id,ym:p.ym,who,topic,kind,text,place,tags,meta,at,pic,likes,reposts,views,ago}));
    const r = {post,ym,action:id,status:'sent',unread:false};
    if (id === 'promise' || id === 'watch') {
      r.metric = topicOf(p);
      r.base = sample(g,p,r.metric,{});
      if (!Number.isFinite(r.base)) return false;
    }
    s.threads.unshift(r);
    if (s.threads.length > MAX_THREADS) {
      let i = s.threads.length - 1;
      while (pending(s.threads[i])) i--;
      s.threads.splice(i,1);
    }
    return true;
  };
  C.tick = function (g) {
    const s = g.voices?.circle;
    if (!s?.threads.length || !g.model?.trafficReady() || g.model.dailyStale) return;
    const ym = g.ym(), cache = {};
    for (const r of s.threads) {
      if (!pending(r) || ym <= r.ym || ym <= r.checked) continue;
      const n = sample(g,r.post,r.metric,cache);
      if (n !== null && !Number.isFinite(n)) continue;
      r.checked = ym;
      const [direction, min] = targets[r.metric], change = direction * (n - r.base);
      const delta = r.metric === 'fare' ? Math.max(.00001,r.base * min) : min;
      if (n === null) r.status = 'retired';
      else if (change >= delta - 1e-8) r.status = 'better';
      else if (ym - r.ym >= 3) r.status = change <= -delta ? 'worse' : 'same';
      else continue;
      if (n !== null) r.result = n;
      r.unread = true;
      if (r.action === 'promise' && r.status !== 'retired') s.trust = clamp(s.trust + (r.status === 'better' ? 4 : -3));
    }
  };
  C.summary = function (g) {
    const rows = records(g);
    let unread=0, active=0, improved=0;
    for (const r of rows) {
      if (r.unread) unread++;
      if (pending(r)) active++;
      if (r.status === 'better') improved++;
    }
    return { trust:trust(g), unread, active, improved, total:rows.length };
  };
  C.read = function (g,id) {
    let changed = false;
    for (const r of records(g)) if (r.unread && (id == null || id === r.post.id)) {
      r.unread = false; changed = true;
    }
    return changed;
  };
  C.localize = function (g,p) {
    if (!p) return null;
    if (p.meta?.circleEvent || p.meta?.folkId != null) return CM.CircleLife.localize(g,p);
    const view = {...p, meta:{...p.meta}};
    if (Array.isArray(view.meta.variants) && p.topic === 'mobility') {
      const [cn,en] = view.meta.variants;
      view.text = (CM.I18n?.text(p.place) || p.place) + tr('站 · '+cn,' · '+en);
    }
    if (Number.isInteger(view.meta.turn)) CM.CircleTalk.decorate(g,view);
    return view;
  };
  C.hasReply = (g,id) => !!record(g,id);
  C.find = (g,id) => C.localize(g,record(g,id)?.post);
  const followUp = (g,r) => r.status === 'sent' ? '' : CM.CircleTalk.reaction(g,r.post,r.action,r.status);
  C.history = g => records(g).map(r => ({
    post:C.localize(g,r.post), text:wording(r.post,r.action,r.metric), status:r.status, ym:r.ym,
    promise:r.action === 'promise', unread:r.unread, feedback:followUp(g,r), note:criterion(r.metric), evidence:evidence(r)
  }));
  const replyCache = new WeakMap();
  function passengers(g,p) {
    const key = (CM.I18n?.get() || '') + '/' + trust(g);
    const cache = replyCache.get(p);
    if (cache && cache.key === key && cache.g === g) return cache.list;
    const list = CM.CircleTalk.replies(g,p);
    replyCache.set(p,{key,g,list});
    return list;
  }
  C.replyCount = function (g,p) {
    const r = record(g,p.id);
    return passengers(g,p).length + (r ? (r.status === 'sent' ? 2 : 3) : 0);
  };
  C.replies = function (g,p) {
    const list = passengers(g,p), r = record(g,p.id);
    if (!r) return list;
    const name = CM.DATA.city || '';
    const official = {nick:tr(name + '地铁',(CM.I18n?.text(name) || name) + ' Metro'), handle:'@metro_official',color:'var(--x-blue)',ch:'',official:true};
    const make = (id,who,ym,text,parentId,to) => ({id,who,ym,text,parentId,to,ago:0,likes:0,official:id===-1,op:id!==-1});
    const thread = [make(-1,official,r.ym,wording(r.post,r.action,r.metric),null,p.who.handle),
      make(-2,p.who,r.ym,CM.CircleTalk.reaction(g,r.post,r.action,'sent'),-1,official.handle)];
    if (r.status !== 'sent') thread.push(make(-3,p.who,r.checked,followUp(g,r),-1,official.handle));
    return thread.concat(list);
  };

  // 热度只取当前可打开的动态，按标签归并，和上一个月同口径的热度比较。
  C.hot = function (g,list) {
    if (!list.length) return [];
    const s = init(g), ym = g.ym(), scores = new Map();
    for (const p of list) {
      const score = (Math.sqrt(p.likes || 0) + 2 * C.replyCount(g,p) + 1) / (1 + Math.max(0,ym-p.ym));
      for (const tag of new Set(p.tags)) if (tag) scores.set(tag,(scores.get(tag) || 0) + score);
    }
    if (s.month !== ym) {
      s.previous = s.month === ym - 1 ? s.current : [];
      s.month = ym;
    }
    const old = new Map((s.previous || []).filter(e => Array.isArray(e) && e.length === 2));
    const top = [...scores].map(([tag,value]) => [tag,Math.round(value*10)]).sort((a,b) => b[1]-a[1]).slice(0,12);
    s.current = top;
    return top.slice(0,6).map(([tag,heat]) => {
      const prior = old.get(tag);
      return {tag,heat,trend:!prior?'new':heat>prior*1.08?'up':heat<prior*.92?'down':'flat'};
    });
  };
})(window.CM);
