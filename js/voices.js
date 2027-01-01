'use strict';
// 乘客之声（v2.3）：右下角的满意度入口与乘客反馈。每条反馈都来自模拟数据——片区的地铁步行覆盖、新开车站、
// 站外换乘的步行距离与天地换乘、车站与区间的高峰拥挤、票价负担、道路拥堵、重要设施的接驳与最近一次建设的效果——
// 按受影响的人数排序。同一月份、同一线网生成的内容固定（措辞按对象与月份选取：同一位市民每月换个说法，关注后能看到新动态），不是随机抽取
(function (CM) {
  const U = CM.U, CFG = CM.CFG, h = U.h, ic = function (n, s) { return CM.icon(n, s); };
  const pick = function (arr, seed) { return arr[Math.abs(seed | 0) % arr.length]; };
  const hash = function (s) { let x = 2166136261; for (const c of String(s)) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return x >>> 0; };
  const short = function (s) { return String(s || '').replace(/（.*?）/g, '').replace(/一带$/, ''); };
  // 发帖人：按话题与地点生成固定的昵称与头像颜色
  const ROLE = {
    cover: ['打工人', '早起通勤族', '带娃的妈妈', '退休阿姨', '老街坊', '夜班护士', '外卖小哥'],
    newst: ['新住户', '上班族', '大学生', '老街坊', '通勤小王'],
    xfer: ['换乘达人', '通勤族', '拖箱子的旅客', '腿脚不便的阿伯'],
    crowd: ['早高峰幸存者', '挤地铁的上班族', '学生党', '沙丁鱼本鱼', '实习生'],
    fare: ['精打细算的上班族', '学生党', '退休阿姨', '刚毕业的'],
    road: ['开车上班的', '公交司机', '出租车师傅', '骑车通勤族'],
    fac: ['带老人看病的', '周末逛街的', '来旅游的', '看球的球迷'],
    line: ['通勤族', '上班族', '线路粉丝'],
    city: ['本地市民', '老街坊', '城市观察员'],
  };
  const AVA = ['#e4572e', '#2e86ab', '#7a5195', '#16a085', '#f18f01', '#c0392b', '#3b8ea5', '#8e44ad', '#2f9e44', '#d35400'];
  const HANDLE = { cover: 'home', newst: 'newbie', xfer: 'transfer', crowd: 'rushhour', fare: 'budget', road: 'driver', fac: 'weekend', line: 'commuter', city: 'citizen' };
  // 按年代的叫法（v3.7 玩家反馈：1900 年的地铁圈里出现外卖小哥很出戏）：[早于该年, 当时的叫法]，依次取第一个符合的；folks.js 共用
  const ERA_ROLE = {
    '外卖小哥': [[1990, '送货伙计'], [2010, '快递员']],
    '打工人': [[1950, '做工的'], [2015, '上班的']],
    '沙丁鱼本鱼': [[2010, '挤车的']],
    '学生党': [[2005, '学生']],
    '实习生': [[1950, '学徒']],
    '早高峰幸存者': [[2005, '挤早车的']],
    '开车上班的': [[1910, '赶马车的']],
    '出租车师傅': [[1910, '马车夫']],
    '公交司机': [[1910, '公共马车车夫']],
    '骑车通勤族': [[1890, '走路上工的']],
    '拖箱子的旅客': [[1970, '提行李的旅客']],
    '周末遛娃的': [[2010, '周末带孩子的']],
  };
  const eraRole = function (w, y) { const L = ERA_ROLE[w]; if (L && y) for (const e of L) if (y < e[0]) return e[1]; return w; };
  // 带年代的说法：字符串任何年代都可用；{ t, a（从该年起）, b（早于该年）} 只在对应年代出现。curY 为生成时的游戏年份
  let curY = 2020;
  const okEra = function (e) { return typeof e === 'string' || ((!e.a || curY >= e.a) && (!e.b || curY < e.b)); };
  const txt = function (e) { return typeof e === 'string' ? e : e.t; };
  const eraList = function (arr) { const L = arr.filter(okEra).map(txt); return L.length ? L : arr.map(txt); };
  const pickEra = function (arr, seed) { return pick(eraList(arr), seed); };
  const author = function (topic, place, seed, role) { const nick = (place ? short(place) : '') + eraRole(role || pick(ROLE[topic] || ROLE.city, seed), curY); return { nick: nick, color: AVA[seed % AVA.length], ch: nick.charAt(0), handle: '@' + (HANDLE[topic] || 'rider') + '_' + (1000 + seed % 9000) }; };
  // 设施类反馈的发帖人按设施类型（医院、商圈、景点、球场、大学…）
  const FAC_ROLE = { industry:'分班工人',tech:'园区上班族',school:'接孩子的家长',culture:'看展的市民',theme:'来游玩的游客',civic:'办事的市民',market:'赶早市的',coach:'坐巴士的乘客', hosp: '带老人看病的', shop: '周末逛街的', cbd: '写字楼上班族', scenic: '来旅游的', park: '周末遛娃的', stadium: '看球的球迷', venue: '看展的', uni: '大学生' };
  // 反馈措辞（v3.0 玩家建议「要有活人感」）：每个话题四到六种说法，带上接孩子、加班、下雨天、拖行李这些日常细节；按对象与月份稳定选取
  // 带年代的说法（v3.7）：手机、刷剧、导航、打卡、共享单车、电动车、私家车、闸机这些只在相应年代以后出现，早年换成当时的说法
  const SAY = {
    cover: ['{p}住了这么多人，最近的地铁站还要走二十多分钟，什么时候能修到我们这儿？', '每天从{p}出门先挤公交再换地铁，单程一个多小时。', '{p}这边连个地铁站都没有，下雨天出门太难了。',
      '送完孩子再去赶公交，{p}的早上永远在跑。地铁要是能修过来，至少能省半小时。', '搬到{p}三年了，朋友问坐地铁怎么来，我都不知道怎么回答。',
      { a: 1910, t: '加班到十点，从地铁站回{p}还得打车，一个月光打车就花不少。' }, { b: 1910, t: '加班到十点，从地铁站回{p}还得雇马车，一个月光车钱就花不少。' }],
    newst: ['我家附近终于有地铁了！{s}站开通，出门走几分钟就到。', '{s}站开通后上班少走好远，早上能多睡二十分钟。', '第一次从{s}站坐地铁，车站很新，人也不多。',
      { a: 1950, t: '带我妈去{s}站转了一圈，她说以后去医院不用再等我开车送了。' }, { b: 1950, t: '带我妈去{s}站转了一圈，她说以后去医院不用再走那么远了。' },
      { a: 2015, t: '{s}站开通第一天就去打卡了，出口正对着菜市场，太方便了。' }, { b: 2015, t: '{s}站开通第一天就去坐了一趟，出口正对着菜市场，太方便了。' },
      '以前去市区要倒两趟公交，现在从{s}站一坐就到，周末终于愿意出门了。'],
    xfer: ['在{s}换乘到{t}要出站走 {m} 米再进站，太绕了。', '{s}和{t}要是能在一个站里换乘就好了，现在要走 {m} 米。',
      { a: 1970, t: '拖着行李箱从{s}走到{t}，{m} 米走了快十分钟，下次还是打车吧。' }, { b: 1970, t: '提着行李从{s}走到{t}，{m} 米走了快十分钟，下次还是雇车吧。' },
      '每天在{s}出站换{t}，夏天走一趟一身汗。'],
    level: ['在{s}站换乘要上下好几层，每次多走两三分钟。', '{s}站换乘的楼梯太长了，提着东西很累。', '{s}站换乘一会儿上一会儿下，第一次来的人肯定会迷路。'],
    crowd: ['早高峰{s}站排队进站排到了出口外面。', { a: 1965, t: '{s}站早上人太多了，闸机前挤成一团。' }, { b: 1965, t: '{s}站早上人太多了，检票口前挤成一团。' },
      '八点在{s}站等车，前面排了三层人，眼睁睁看着车开走。', { a: 2000, t: '{s}站的早高峰，手机都掏不出来。' }, { b: 2000, t: '{s}站的早高峰，报纸都打不开。' }],
    linecrowd: ['{l}早高峰太挤了，在{s}站等了两趟才挤上去。', '{l}从{s}到{t}这段车厢里转身都难，能不能加车？',
      '{l}每天早上从{s}挤到{t}，包都挤变形了。', { a: 2015, t: '又是被{l}挤成照片的一天。{s}到{t}这段，求多开几趟车。' }, { b: 2015, t: '又是在{l}上挤成沙丁鱼的一天。{s}到{t}这段，求多开几趟车。' }],
    linegood: ['{l}准点又快，从{s}坐到{t}很省心。', { a: 1950, t: '每天坐{l}通勤，比以前开车稳定多了。' }, { b: 1950, t: '每天坐{l}通勤，比以前挤电车稳定多了。' },
      '{l}越坐越喜欢，{s}到{t}从来没迟到过。', { a: 2012, t: '下班坐{l}还能有个座，刷两集剧就到家了。' }, { b: 2012, t: '下班坐{l}还能有个座，看几页报纸就到家了。' }],
    fare: ['票价有点贵，每天来回要 {f}。', '地铁是方便，可每月光车费就要不少钱。', '每天来回 {f}，一个月算下来比午饭还贵。',
      { a: 2005, t: '能不能出个月票？天天来回 {f}，学生党有点吃不消。' }, { b: 2005, t: '能不能出个月票？天天来回 {f}，学生有点吃不消。' }],
    road: ['{r}早高峰堵得动不了，要是有地铁就好了。', '每天在{r}上堵半小时，羡慕住在地铁边的同事。',
      { a: 2008, t: '{r}又堵成停车场了，导航说还要四十分钟。' }, { a: 1930, b: 2008, t: '{r}又堵成停车场了，半天挪不了几米。' }, { b: 1930, t: '{r}上的马车、电车挤成一团，半天挪不了几米。' },
      { a: 1950, t: '开车走{r}上班，一路刹车踩到脚酸。' }, { b: 1950, t: '每天走{r}上班，人和车挤在一起，走走停停。' }],
    roadok: ['{r}最近好像没那么堵了，地铁分走了不少人。', { a: 1925, t: '今天走{r}居然一路绿灯，是不是大家都去坐地铁了？' }],
    fac: [{ a: 1910, t: '去{x}还得打车或转好几趟公交，附近没有地铁站。' }, { b: 1910, t: '去{x}还得雇马车或转好几趟公共马车，附近没有地铁站。' },
      '{x}离最近的地铁站太远了，希望能修过去。', '每次去{x}都要提前一小时出门，路上全靠公交。'],
    // 设施旁边已有车站（v2.9 玩家反馈：龙翔桥站走 5 分钟就到湖滨商圈，乘客却抱怨接驳要走很远）：问题在到访者住的地方
    facnear: [{ a: 1910, t: '{x}门口就有{s}站，可我住的地方附近没有地铁，去一趟还得先打车。' }, { b: 1910, t: '{x}门口就有{s}站，可我住的地方附近没有地铁，去一趟还得先走好远。' },
      '去{x}坐地铁倒是方便，就是从我家到地铁站太远。'],
    impact: ['新线开通后，地铁出行多了 {d}，身边越来越多人改坐地铁。', '新线开通以后上班终于不用堵在路上了。',
      { a: 1950, t: '新线开通后我把车卖了，每天坐地铁看看书也挺好。' }, { b: 1950, t: '新线开通后再也不用挤电车了，每天坐地铁看看报也挺好。' }],
    satlow: ['地铁修得太慢了，城市都长这么大了。', '希望地铁规划多听听乘客的声音。', '说真的，这几年地铁的进步没赶上城市的变化。'],
    sathigh: ['这几年坐地铁越来越方便了，给地铁点个赞。', { a: 1950, t: '地铁越修越好，出门基本不用开车了。' }, { b: 1950, t: '地铁越修越好，出门基本都靠它了。' }, '外地朋友来玩都说这里地铁方便，挺自豪的。'],
  };
  // 同一话题的多条反馈依次换用不同说法（只在当前年代可用的说法里轮换）
  let used = {};
  const say = function (arr, seed) { const k = txt(arr[0]), L = eraList(arr); used[k] = used[k] == null ? seed % L.length : used[k] + 1; return L[used[k] % L.length]; };
  // 金额（当地货币）：10 以上取整，1 以上一位小数，更小的两位小数
  const money = function (v) { const a = Math.abs(v); return (a >= 10 ? String(Math.round(v)) : a >= 1 ? v.toFixed(1) : v.toFixed(2)) + ' ' + CFG.money.unit; };
  const fill = function (t, v) { return t.replace(/\{(\w)\}/g, function (m, k) { return v[k] != null ? v[k] : ''; }); };
  const Voices = { cache: null };
  // 生成本月的反馈（周平均日、工作日早高峰等已发布结果）；kind：bad 吐槽 / good 点赞 / idea 建议
  Voices.generate = function (g) {
    const m = g.model; if (!m.trafficReady() || !m.net) return [];
    if (CM.Folks && !g.jumping && g === CM.game && !g.folks) CM.Folks.ensure(g);
    if (!g.pending && !g.jumping && !g.settlementError) CM.Circle.tick(g);
    const key = [CM.I18n?.get(), g.folks?.seq, CM.Model.fareKey(g.econ.fare), g.ym()].join(':') + ':' + g.netVersion + ':' + (g.fleet?.ver||0) + ':' + (g.urbanState?.last||0) + ':' + (g.impactReport && g.impactReport.version || 0) +
      (g.city.buildArea ? ':' + g.city.lockVer + ':' + g.city.terrainVer + ':' + !!g.city.unlockAll : '');
    if (Voices.cache && Voices.cache.g === g && Voices.cache.key === key) return Voices.cache.list;
    const out = [], C = m.net.C, acc = m.net.acc, ym = g.ym(), sd = m.stDailyWk || m.stDaily;
    used = {}; curY = g.clock.y;
    // 回复里用到的小工具：片区最近的运营车站、车站的线路、道路的早高峰拥堵指数
    const nearSt = function (z) { const cells = m.zoneCells[z] || []; let x = 0, y = 0; for (const c of cells) { x += c % g.city.W + 0.5; y += Math.floor(c / g.city.W) + 0.5; } if (!cells.length) return null; x /= cells.length; y /= cells.length; let best = null, bd = 1e9; C.stations.forEach(function (s, k) { if (!C.serviced[k]) return; const dd = U.dist(s.x, s.y, x, y); if (dd < bd) { bd = dd; best = s.name; } }); return best ? { name: best, km: bd * CFG.CELL_M / 1000 } : null; };
    const lineNames = function (i) { return Array.from(C.stationLines[i] || []).map(function (l) { return g.net.lines[l] ? g.net.lines[l].name : ''; }).filter(Boolean); };
    const roadCi = function (name) { const Pw = m.resultsFor('wd').per[0]; let num = 0, den = 0; for (const L of m.road.links) { if (L.name !== name) continue; for (let k = 0; k < 2; k++) { const a = 2 * L.id + k, v = Pw.arcVol[a]; num += v * L.lenM * Pw.arcTime[a] / m.road.arcT0[a]; den += v * L.lenM; } } return den > 0 ? num / den : 1; };
    // dd：可附的随手涂鸦（话题与图上的文字），约四成动态带图，按动态固定
    // meta：回复里引用的模拟数据（客流、负荷、步行距离等），见 Voices.replies
    // 发帖人的身份按话题与地点（道路、线路、设施）固定：同一片区、同一座车站的市民每月都是同一个人，可以关注（v2.3）
    const post = function (kind, topic, text, people, at, tags, place, role, dd, meta) {
      const target = at?.station ?? at?.zone ?? at?.fac ?? at?.line ?? at?.road ?? place;
      const seed = hash([ym, topic, target, meta?.t, meta?.ok, tags[0] === '城际'].join('|')), likes = Math.max(3, Math.round(Math.sqrt(Math.max(0, people)) * 1.6 + seed % 17));
      const who = author(topic, place, hash(topic + '|' + (place || (at && (at.road || at.line || at.fac)) || '') + '|' + (role || '')), role);
      out.push({ id: seed, ym: ym, kind: kind, topic: topic, text: text, at: at || null, tags: tags, place: place || '', who: who, w: people, dd: dd || null, meta: meta || {},
        likes: likes, reposts: Math.round(likes * (0.12 + (seed % 7) / 40)), views: likes * (14 + seed % 23), ago: 1 + seed % 26 });
    };
    // 片区覆盖：人口多但步行 15 分钟内没有车站
    const gaps = [];
    for (let z = 0; z < m.Z; z++) if (m.zPop[z] > 6000 && (acc.zCov[z] || 0) < 0.15 &&
      (!g.city.buildArea || CM.Tasks.zoneSite(g, z))) gaps.push(z);
    gaps.sort(function (a, b) { return m.zPop[b] - m.zPop[a]; });
    for (const z of gaps.slice(0, 3)) { const p = g.zoneName(z).replace(/（.*?）/, '').replace(/一带$/, ''); post('bad', 'cover', fill(say(SAY.cover, z + ym), { p: p }), m.zPop[z], { zone: z }, ['覆盖'], p, null, ['cover'], { p: p, pop: m.zPop[z], near: nearSt(z) }); }
    // 新开车站（近 6 个月）
    const fresh = [];
    C.stations.forEach(function (s, i) { const st = g.net.stations[s.id]; if (st && st.built && ym - U.ymIndex(st.built[0], st.built[1]) <= 6 && C.serviced[i]) fresh.push(i); });
    fresh.sort(function (a, b) { return (sd ? sd.inn[b] : 0) - (sd ? sd.inn[a] : 0); });
    if (CM.DATA.cityLink?.frontier) {
      const stop = fresh.map(i => C.stations[i]).find(s => CM.CityLink.valid(g.city,s));
      if (stop) post('good', 'newst', stop.name + '站可以接驳去' + CM.DATA.cityLink.name + '了，跨城上班又多了个选择！', 4000, { station: stop.id }, ['城际'], stop.name);
    }
    for (const i of fresh.slice(0, 3)) { const s = C.stations[i]; post('good', 'newst', fill(say(SAY.newst, hash(s.id) + ym), { s: s.name }), sd ? sd.inn[i] : 2000, { station: s.id }, ['新站'], s.name, null, ['newst', { s: s.name }], { s: s.name, flow: sd ? sd.inn[i] + sd.out[i] : 0, lines: lineNames(i) }); }
    // 自建换乘通道与口岸等较长的步行换乘
    const xs = acc.transfers.filter(function (t) { return t.a < t.b && t.m > 250; }).sort(function (a, b) { return b.m - a.m; });
    for (const t of xs.slice(0, 2)) { const a = C.stations[t.a], b = C.stations[t.b], passage = t.link != null, flow = passage ? sd?.link?.[t.link] || 0 : sd ? sd.xfer[t.a] + sd.xfer[t.b] : 1000; if (!flow) continue; post(hash(a.id) % 3 ? 'bad' : 'idea', 'xfer', fill(passage ? '{s}到{t}的换乘通道约 {m} 米，走完还要等下一班车。' : say(SAY.xfer, hash(a.id + b.id) + ym), { s: a.name, t: b.name, m: Math.round(t.m) }), flow + 800, { station: a.id }, ['换乘'], a.name, null, ['xfer', { s: a.name, t: b.name, m: Math.round(t.m) }], { s: a.name, t: b.name, m: Math.round(t.m), xf: flow, passage }); }
    // 天地换乘（不同层站台）
    C.stations.forEach(function (s, i) { const lv = C.stLevels && C.stLevels[i]; if (lv && lv.length > 1 && sd && sd.xfer[i] > 3000 && out.filter(function (p) { return p.topic === 'xfer'; }).length < 3) post('bad', 'xfer', fill(say(SAY.level, hash(s.id) + ym), { s: s.name }), sd.xfer[i], { station: s.id }, ['换乘'], s.name, null, ['level'], { s: s.name, xf: sd.xfer[i], levels: true }); });
    // 车站高峰拥挤
    if (sd) {
      const crowd = [];
      C.stations.forEach(function (s, i) { const r = CM.Model.stRatio(sd, i, C); if (r > 0.9) crowd.push([i, r]); });
      crowd.sort(function (a, b) { return b[1] - a[1]; });
      for (const c of crowd.slice(0, 2)) { const s = C.stations[c[0]], wk = CM.Model.stBottleneck(sd,c[0],C)?.worst; post('bad', 'crowd', fill(say(SAY.crowd, hash(s.id) + ym), { s: s.name }), sd.inn[c[0]] + sd.out[c[0]], { station: s.id }, ['拥挤'], s.name, null, ['crowd', { s: s.name }], { s: s.name, peak: wk ? wk.peak : sd.peak[c[0]], cap: wk ? wk.cap : CFG.metro.stationCap[s.size], size: s.size }); }
    }
    // 线路：最挤的区段与表现好的线路
    const lc = CM.Tasks ? CM.Tasks.crowdOf(g) : [], ls = CM.Tasks ? CM.Tasks.lineStats(g) : new Map();
    for (const x of lc) {
      const L = g.net.lines[x.lid], a = C.stations[x.a], b = C.stations[x.b]; if (!L || !a || !b) continue;
      const riders = (ls.get(x.lid) || {}).riders || 0;
      if (x.lf > 1) post('bad', 'crowd', fill(say(SAY.linecrowd, hash(x.lid) + ym), { l: L.name, s: a.name, t: b.name }), riders, { line: x.lid }, ['拥挤', L.name], '', null, ['crowd', { s: a.name }], { l: L.name, s: a.name, t: b.name, lf: x.lf, riders: riders });
      else if (x.lf < 0.75 && riders > 20000 && out.filter(function (p) { return p.topic === 'line'; }).length < 2) post('good', 'line', fill(say(SAY.linegood, hash(x.lid) + ym), { l: L.name, s: a.name, t: b.name }), riders / 2, { line: x.lid }, [L.name], '', null, ['line', { l: L.name }], { l: L.name, riders: riders, lf: x.lf });
    }
    // 票价负担（与满意度同一公式）
    const sf = g.econ.satFactors, d = m.daily || {};
    const fv = sf ? (sf.factors.find(function (f) { return /票价负担/.test(f.label); }) || {}).v || 0 : 0;
    if (fv < -1.5 && d.metro > 0 && d.avgFare > 0 && U.cur(d.avgFare * 2) >= 0.1) { const f2 = money(U.cur(d.avgFare * 2)); post('bad', 'fare', fill(say(SAY.fare, ym), { f: f2 }), d.metro * 0.3, null, ['票价'], '', null, ['fare', { f: f2 }], { fu: money(U.cur(d.avgFare)) }); }
    // 道路拥堵：工作日早高峰最拥堵的主要道路（按拥堵车公里）
    const road = m.road, P = m.resultsFor('wd').per[0], byName = new Map();
    for (const L of road.links) { if (!L.name || L.cls < 3) continue;
      if (g.city.buildArea && !L.pts?.some(p => g.city.inBuildArea(p[0], p[1]))) continue;
      for (let k = 0; k < 2; k++) { const a = 2 * L.id + k, x = P.arcTime[a] / road.arcT0[a]; if (x < 1.35) continue; byName.set(L.name, (byName.get(L.name) || 0) + P.arcVol[a] * L.lenM / 1000 * (x - 1)); } }
    Array.from(byName.entries()).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 2).forEach(function (e) { const name = g.city.roadNames[e[0]]; if (name) post('bad', 'road', fill(say(SAY.road, hash(name) + ym), { r: name }), e[1] * 2, { road: name }, ['堵车'], '', null, ['road', { r: name }], { r: name, ci: roadCi(e[0]) }); });
    const ir = g.impactReport;
    if (ir && ir.status === 'done' && ym - U.ymIndex(ir.at[0], ir.at[1]) <= 3) {
      if (ir.roads && ir.roads.length) post('good', 'road', fill(txt(SAY.roadok[0]), { r: ir.roads[0].name }), 6000, { road: ir.roads[0].name }, ['堵车'], '', null, ['roadok'], { r: ir.roads[0].name, ok: true });
      const ds = (ir.draft.metroShare - ir.base.metroShare) * 100;
      if (ds > 0.2) post('good', 'line', fill(say(SAY.impact, ym), { d: U.fmtNum(ds, 1) + ' 个百分点' }), ir.draft.metro - ir.base.metro, null, ['新线'], '', null, ['impact'], { share: ir.draft.metroShare, add: ir.draft.metro - ir.base.metro });
    }
    // 重要设施：到访量大但乘地铁比例很低
    if (m.fn && CM.Tasks) {
      // 只向可建设、可接驳的地区征集意见，开业消息只在当月出现一次。
      const opening=g.clock?.m===1 && m.fn.list.find(f=>f.life && f.open===curY && CM.Tasks.facServable(g.city,f,m.fn));
      if(opening){
        const stats=CM.Tasks.facShareOf(m,opening,CM.Tasks.facBasis(opening));
        post('idea','fac',opening.name+' · 新启用'+(opening.peak?' · '+opening.peak:''),Math.max(1,stats?.vol||1),{fac:opening.id},['新设施'],'',FAC_ROLE[opening.t],null,{opening:true,x:opening.name});
      }
      const fs = [];
      for (const f of m.fn.list) { if (f===opening || f.T.hub) continue; const gate=CM.Fac.accessPoint?.(f,g.city)||f; const r = CM.Tasks.facShareOf(m, f, CM.Tasks.facBasis(f)); if (r && r.vol > 4000 && r.share < 0.08 &&
        (!g.city.buildArea || g.city.inBuildArea(gate.x,gate.y)) && CM.Tasks.facServable(g.city, f, m.fn)) fs.push([f, r.vol, r.share]); }
      fs.sort(function (a, b) { return b[1] - a[1]; });
      // 设施步行 10 分钟内已有运营车站时，不说「附近没有地铁站」，改说到访者住处离地铁远
      const acc = m.net.acc, C2 = m.net.C;
      for (const x of fs.slice(0, 2)) {
        const k2 = m.fn.list.indexOf(x[0]);
        const nearby = acc && k2 >= 0 && acc.NZ === m.fn.NZ ? acc.zl[m.Z + k2] : null;
        const basis = CM.Tasks.facBasis(x[0]);
        const periods = m.resultsFor(basis === 'we' ? 'we' : 'wd')?.per || [];
        const nb = nearby?.find(o => o.w <= 10 && (C2.stationRoutes?.[o.s] || []).some(r =>
          periods.some(p => p && CM.Model.boardFreq(p, m.net, r) > 0)));
        const ns = nb && C2.stations[nb.s];
        if (ns) post('idea', 'fac', fill(say(SAY.facnear, hash(x[0].id) + ym), { x: x[0].name, s: ns.name }), x[1], { fac: x[0].id }, ['覆盖'], '', FAC_ROLE[x[0].t], ['fac', { x: short(x[0].name) }], { x: short(x[0].name), vol: x[1], share: x[2], s: ns.name, w: Math.max(1, Math.round(nb.w)) });
        else post('idea', 'fac', fill(say(SAY.fac, hash(x[0].id) + ym), { x: x[0].name }), x[1], { fac: x[0].id }, ['接驳'], '', FAC_ROLE[x[0].t], ['fac', { x: short(x[0].name) }], { x: short(x[0].name), vol: x[1], share: x[2] });
      }
    }
    // 总体口碑
    if (g.econ.sat >= 75) post('good', 'city', pickEra(SAY.sathigh, ym), 5000, null, ['点赞'], CM.DATA.city, null, ['line', {}], { sat: g.econ.sat, share: d.metroShare || 0 });
    else if (g.econ.sat < 45) post('bad', 'city', pickEra(SAY.satlow, ym), 5000, null, ['建议'], CM.DATA.city, null, null, { sat: g.econ.sat, share: d.metroShare || 0 });
    out.sort(function (a, b) { return b.likes - a.likes; });
    const list = out.slice(0, 14);
    for(const t of g.urbanState?.updates||[]){
      const st=g.net.stations[t.id];
      if(!st||t.ym!==ym||!CM.Urban?.station(g,t.id)?.active)continue;
      post('good','city',t.text,t.vol,{station:t.id},['城市发展'],st.name,null,null,{urban:true});
      list.splice(2,0,out.pop());if(list.length>14)list.pop();
      break;
    }
    if (CM.MobilityUI && CM.Mobility) {
      const before = out.length;
      CM.MobilityUI.feedback(g,post);
      if (out.length > before) { list.splice(2,0,out.pop()); if (list.length>14) list.pop(); }
    }
    if(CM.DevelopmentNeeds) CM.DevelopmentNeeds.posts(g,list);
    // 配图：按动态固定约三成带图，同一种涂鸦只出现一次；靠前的几条里至少一条带图
    const usedPic = new Set();
    for (const p of list) if (p.dd && p.id % 10 < 4 && !usedPic.has(p.dd[0])) { p.pic = p.dd; usedPic.add(p.dd[0]); }
    if (!list.slice(0, 4).some(function (p) { return p.pic; })) { const f = list.slice(0, 4).find(function (p) { return p.dd; }); if (f) f.pic = f.dd; }
    CM.CircleLife.append(g,list);
    const story=g.tutorial && CM.Tutorial?.citizen?.(g);
    if(story){
      post(story.positive?'good':'idea','city',story.message,0,story.line?{line:story.line}:null,['青湾'],'南岸','小林',null,{t:story.positive?'qw-open':'qw-intro'});
      const item=out.pop();
      Object.assign(item.who,{nick:'南岸小林',ch:'林',handle:'@qingwan_lin'});
      item.ago=0;list.unshift(item);
    }
    const round = new Map();
    for (const p of list) CM.CircleTalk.decorate(g,p,round);
    archive(g, list);
    CM.Circle.hot(g,list);
    Voices.cache = { g: g, key: key, list: list };
    return list;
  };
  // 关注市民（v2.3）：关注后，他们每月的新动态存进存档（每人最多 12 条），在「关注」里随时回看；随存档保存
  const ARCH = 12;
  const BIO = { cover: '住在{p}，盼着地铁修到家门口', newst: '常在{p}站进出', xfer: '每天在{p}站换乘', crowd: '每天早高峰挤地铁', fare: '精打细算过日子', road: '每天在路上通勤', fac: '常去{p}', line: '每天坐地铁通勤', city: '关心城市发展的{p}市民' };
  const bioOf = function (p) { return fill(BIO[p.topic] || BIO.city, { p: short(p.place) || (p.meta && (p.meta.x || p.meta.r || p.meta.l)) || '' }).replace(/^住在，|^常去$/, ''); };
  const keep = function (p) { return { id: p.id, ym: p.ym, kind: p.kind, topic: p.topic, text: p.text, tags: p.tags, at: p.at, place: p.place, meta: p.meta, pic: p.pic || null, likes: p.likes, reposts: p.reposts, views: p.views, ago: p.ago }; };
  const archive = function (g, list) {
    const F = Voices.follows(g);
    for (const p of list) { const f = F[p.who.handle]; if (!f || f.posts.some(function (q) { return q.id === p.id; })) continue; f.posts.unshift(keep(p)); if (f.posts.length > ARCH) f.posts.length = ARCH; }
  };
  Voices.archive = archive;
  Voices.bioOf = bioOf;
  Voices.follows = function (g) { return (g && g.voices && g.voices.follow) || {}; };
  Voices.isFollowed = function (g, hd) { return !!Voices.follows(g)[hd]; };
  Voices.setFollow = function (g, p, on) {
    const V = g.voices || (g.voices = { follow: {}, seen: 0 }), hd = p.who.handle;
    V.follow ||= {};
    if (!on) { delete V.follow[hd]; return false; }
    if (!V.follow[hd]) { V.follow[hd] = { who: { nick: p.who.nick, color: p.who.color, ch: p.who.ch, handle: hd }, bio: bioOf(p), since: g.ym(), posts: [] }; archive(g, Voices.generate(g)); if (Number.isFinite(p.id)) archive(g,[p]); }
    return true;
  };
  // 某位市民的动态：本月的加上关注后存下的，新的在前
  Voices.postsOf = function (g, hd) {
    const f = Voices.follows(g)[hd], arch = f ? f.posts : [];
    // 旧版的相同动态保留首次发布时间。
    const out = Voices.generate(g).filter(function (p) { return p.who.handle === hd; }).map(function (p) { const q = arch.find(function (x) { return x.id === p.id; }); return q && q.ym < p.ym ? Object.assign({}, p, { ym: q.ym, ago: q.ago }) : p; });
    for (const q of arch) if (!out.some(p => p.id === q.id)) out.push(CM.Circle.localize(g,{who:f.who,...q}));
    if (CM.CircleLife.idOf(g,hd) != null) for (const p of CM.CircleLife.postsOf(g,hd)) if (!out.some(q => q.id === p.id)) out.push(p);
    out.sort((a,b) => (b.ym || 0) - (a.ym || 0) || a.ago - b.ago);
    return out.slice(0,ARCH);
  };
  // 关注的人在上次打开「关注」之后发的新动态数（关注当月已有的动态不算）
  Voices.newCount = function (g) {
    const F = Voices.follows(g), seen = (g.voices && g.voices.seen) || 0; let n = 0;
    for (const k in F) for (const q of F[k].posts) if (q.ym > Math.max(seen, F[k].since)) n++;
    return n;
  };
  Voices.badCount = function (g) { return Voices.generate(g).filter(function (p) { return p.kind === 'bad'; }).length; };
  // 官方发言和乘客讨论共用一个帖子，回复顺序和列表计数保持一致。
  Voices.replies = (g,p) => CM.Circle.replies(g,p);
  Voices.eraRole = eraRole;   // folks.js 的固定市民用同一套年代叫法
  CM.Voices = Voices;

  // ======================== 「地铁圈」App：乘客、市民与运营方 ========================
  // 点右下角满意度入口，窗口从入口处放大打开（像打开手机 App）；按 Esc、点「回到城市」或窗口外收回入口。
  // 左栏导航、乘客动态与运营方记录、右栏搜索与本月热榜。移动端共用五个底栏入口。
  const SVG = function (d, cls) { return '<svg viewBox="0 0 24 24" class="' + (cls || 'vx-i') + '" aria-hidden="true">' + d + '</svg>'; };
  const XI = {
    reply: SVG('<path d="M4.5 5.5h15v10h-9l-4 3.5v-3.5h-2z"/>'),
    repost: SVG('<path d="M4 9l3-3 3 3"/><path d="M7 6v9a2 2 0 0 0 2 2h6"/><path d="M20 15l-3 3-3-3"/><path d="M17 18V9a2 2 0 0 0-2-2H9"/>'),
    like: SVG('<path d="M12 19.5s-7.5-4.6-7.5-10A4 4 0 0 1 12 7a4 4 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z"/>'),
    views: SVG('<path d="M5 19v-7M10 19V6M15 19v-9M20 19v-4"/>'),
    verified: SVG('<path class="vb" d="M12 2.5l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 21.5l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z"/><path class="ck" d="M8.3 12.2l2.5 2.5 4.9-5"/>', 'vx-ver'),
  };
  const sfx = function (n) { if (CM.Sound) CM.Sound.play(n); };
  const num = function (n) { n = Math.round(n); return n >= 1e4 ? U.fmtPeople(n) : String(n); };
  const clean = function (s) { return String(s || '').replace(/（.*?）/g, ''); };
  CM.UI.prototype.openVoicesApp = function (view) {
    const g = this.g(); if (!g) return;
    if (this.voApp) { if (view) this.voApp.show(view); else this.voApp.close(); return; }
    const self = this, st = { f: this._voF || 'all', q: '', topic: '', view: view || 'feed' }, I18 = function (el) { if (CM.I18n) CM.I18n.localize(el); return el; };
    const sessions = this._voSessions || (this._voSessions = new WeakMap());
    if (!sessions.has(g)) sessions.set(g, { liked:new Set(), shared:new Set() });
    const { liked, shared } = sessions.get(g);
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 英文界面：头像上的字取翻译后名字的首字母（单个汉字没法翻译）；分句之间补空格
    const isEnglish = function () { return CM.I18n && CM.I18n.get() === 'en'; };
    const topicText = function (tag) { return CM.I18n ? CM.I18n.text(tag) : tag; };
    const tr = (zh, en) => isEnglish() ? en : topicText(zh);
    const kindName = k => ({bad: '吐槽', good: '点赞', idea: '建议', life: tr('日常', 'Life')})[k] || '动态';
    const operator = () => topicText(CM.DATA.city) + tr('地铁', ' Metro');
    const savedChange = function () { g.touch(); self.markUnsaved(); self.scheduleAutosave(); };
    const citizen = hd => {
      const id = CM.CircleLife.idOf(g, hd);
      return id != null ? CM.Folks.byId(g, id) : null;
    };
    const bio = p => CM.CircleLife.profile(g, p.who.handle) || CM.CircleTalk.persona(g, p) || CM.Voices.bioOf(p);
    const AV = function (who) {
      const c = citizen(who.handle); if (c) return AVF(c);
      const glyph = isEnglish() ? (CM.I18n.text(who.nick).match(/[A-Za-z]/)?.[0] || '·').toUpperCase() : topicText(who.ch);
      return h('span', { 'data-no-i18n': '' }, glyph);
    };
    let closing = false, list = [], sheet = null;
    const back = h('div', { class: 'vx-back', onclick: function () { close(); } });
    const app = h('div', { class: 'vx-app', role: 'dialog', 'aria-modal': 'true', 'aria-label': '地铁圈 · 乘客之声', tabindex: '-1' });
    const search = h('input', { type: 'search', class: 'vx-q', placeholder: '搜索动态、地点或 #话题', 'aria-label': '搜索动态', autocomplete: 'off' });
    // 探索页也能从故事、导航等子页进入。搜索时不能把原子页直接替换成动态列表。
    search.addEventListener('input', function () {
      st.topic = ''; st.q = search.value.trim();
      if (st.view === 'feed') { drawFeed(); tl.scrollTop = 0; }
    });
    const submitQuery = () => {
      st.topic = ''; st.q = search.value.trim(); st.f = self._voF = 'all'; search.blur();
      setView('feed');
    };
    search.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault(); e.stopPropagation(); submitQuery();
      }
    });
    const tl = h('main', { class: 'vx-tl' }), head = h('div', { class: 'vx-head' }), feed = h('div', { class: 'vx-feed' }), side = h('aside', { class: 'vx-side' });
    tl.append(head, feed);
    // 关闭 App 后再执行（定位、打开详情），地图不被窗口挡住
    const then = function (fn) { return function () { close(fn); }; };
    const setQ = function (tag) { st.topic = tag; st.q = search.value = topicText(tag); st.f = self._voF = 'all'; setView('feed'); };
    // 视图：feed 时间线、following 关注的市民、sat 居民满意度（原指标详情页，融入 App），以及从中打开的 post 帖子与评论区、user 市民主页；
    // 打开帖子或主页时记下来处，左上角的返回箭头回到原来的视图和滚动位置
    st.root = st.view; st.hist = [];
    const show = function (s, top) {
      if (sheet) dismissSheet();
      st.view = s.view; st.post = s.post ?? null; st.user = s.user ?? null;
      navs.home.classList.toggle('on', st.root === 'feed'); navs.fol.classList.toggle('on', st.root === 'following'); navs.sat.classList.toggle('on', st.root === 'sat');
      navs.story.classList.toggle('on', st.root === 'stories'); navs.route.classList.toggle('on', st.root === 'nav');
      navs.mine.classList.toggle('on', st.root === 'mine');
      toggleSide(false); draw(); tl.scrollTop = top || 0;
      rail.querySelector('.vx-nav.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    const setView = function (v) { st.root = v; st.hist = []; show({ view: v }); };
    const open = function (s) { st.hist.push({ view: st.view, post: st.post, user: st.user, top: tl.scrollTop }); if (st.hist.length > 20) st.hist.shift(); show(s); };
    const goBack = function () { const s = st.hist.pop(); if (s) show(s, s.top); else setView(st.root === 'sat' ? 'feed' : st.root); };
    const openPost = function (p) { open({ view: 'post', post: p.id }); };
    const openUser = function (hd) { if (st.view === 'user' && st.user === hd) return; open({ view: 'user', user: hd }); };
    const backBtn = function () { return h('button', { class: 'vx-backbtn', 'aria-label': '返回', onclick: goBack }, ic('arrowL', 18)); };
    const ymText = function (ym) { return Math.floor(ym / 12) + '年' + (ym % 12 + 1) + '月'; };
    const when = function (p) { return p.ym && p.ym < g.ym() ? ymText(p.ym) : p.ago ? tr(p.ago + '天前',p.ago + 'd ago') : tr('刚刚','Just now'); };
    // data-v 和 .vx-exit 供教程定位。横竖屏复用同一组按钮，切换方向不丢失阅读位置。
    const nav = function (icon, label, fn, on) { return h('button', { class: 'vx-nav' + (on ? ' on' : ''), 'data-v': icon, 'aria-label':label, onclick: fn }, ic(icon, 22), h('span', {class:'vx-full'}, label), h('span', {class:'vx-short'})); };
    const navs = {
      home: nav('home', '首页', function () { setQ(''); }, st.view === 'feed'),
      fol: nav('people', '关注的人', function () { setView('following'); }, st.view === 'following'),
      story: nav('book', '市民故事', function () { setView('stories'); }, st.view === 'stories'),
      route: nav('route', '导航', function () { setView('nav'); }, st.view === 'nav'),
      sat: nav('smile', '满意度', function () { setView('sat'); }, st.view === 'sat'),
      mine: nav('metro', tr('我的回复', 'My replies'), function () { setView('mine'); }, st.view === 'mine'),
    };
    const explore = h('button', { class: 'vx-nav vx-explore vx-mobile-explore', 'aria-label': '探索', 'aria-expanded':'false', onclick: () => toggleSide(!app.classList.contains('side-open')) }, ic('search', 20),ic('close',20));
    const toggleSide = on => {
      app.classList.toggle('side-open', on);
      explore.setAttribute('aria-expanded', String(on));
      if (on) side.scrollTop = 0;
      else if (document.activeElement === search) search.blur();
    };
    const navLabels = () => {
      const names = {home:['首页','Home'],fol:['关注','Following'],route:['导航','Routes'],story:['市民','People'],mine:['我的','Me']};
      for (const name of Object.keys(names)) navs[name].querySelector('.vx-short').textContent = tr(...names[name]);
      const label = tr('我的回复','My replies');
      navs.mine.querySelector('.vx-full').textContent = label;
      navs.mine.setAttribute('aria-label', label);
    };
    // 「关注」上的蓝色角标：关注的市民在上次查看之后发的新动态数；「市民故事」上的角标：上次查看之后的新故事
    const folBadge = h('i', { class: 'vx-badge' }); navs.fol.appendChild(folBadge);
    const storyBadge = h('i', { class: 'vx-badge' }); navs.story.appendChild(storyBadge);
    const replyBadge = h('i', { class: 'vx-badge' }); navs.mine.appendChild(replyBadge);
    const updBadge = function () {
      const n = CM.Voices.newCount(g); folBadge.textContent = n > 9 ? '9+' : (n ? String(n) : ''); folBadge.style.display = n ? '' : 'none';
      const s = CM.Folks && st.view !== 'stories' ? CM.Folks.newCount(g) : 0; storyBadge.textContent = s > 9 ? '9+' : (s ? String(s) : ''); storyBadge.style.display = s ? '' : 'none';
      const u = CM.Circle.summary(g).unread;
      replyBadge.textContent = u > 9 ? '9+' : String(u); replyBadge.style.display = u ? '' : 'none';
    };
    const rail = h('nav', { class: 'vx-rail' },
      h('div', { class: 'vx-logo' }, h('span', { class: 'vx-mark' }, ic('metro', 20)), h('b', null, '地铁圈')),
      navs.home, navs.fol, navs.route, navs.story, navs.sat, navs.mine, explore,
      h('span', { class: 'grow' }),
      h('button', { class: 'vx-exit', 'aria-label': '回到城市', onclick: function () { close(); } }, ic('map', 19), h('span', null, '回到城市')));
    app.append(rail, tl, side);
    const locateFn = function (at) {
      if (!at) return null;
      return then(function () {
        if (at.mobility && g.net.stations[at.station]) {
          const s = g.net.stations[at.station];
          self.openObj('station',at.station,'mobility'); self.flyTo(s.x,s.y,Math.max(self.R.cam.zoom,22)); return;
        }
        if(at.development && CM.DevelopmentNeeds?.focus(g,at.development))return;
        if (at.station) { const s = g.net.stations[at.station]; if (s) { self.select({ kind: 'station', id: at.station }); self.flyTo(s.x, s.y, Math.max(self.R.cam.zoom, 22)); } }
        else if (at.zone != null) self.locateZone(at.zone);
        else if (at.line) self.openPage('line', at.line);
        else if (at.fac) { const f = CM.Fac.byId(at.fac); if (f) { self.select({ kind: 'facility', id: f.id }); self.locateFacility(f); } }
        else if (at.road) { self.R.layerOpt.cong = 'am'; self.setLayer('cong'); }
      });
    };
    const act = function (cls, icon, n, label, onclick) { return h('button', { class: 'vx-act ' + cls, 'aria-label': label, 'data-silent': '1', onclick: onclick }, h('span', { class: 'vx-ib', html: icon }), h('span', { class: 'vx-n' }, n)); };
    // 关注按钮（X 式：未关注为实心「关注」，已关注为描边「已关注」、悬停显示「取消关注」）；同一位市民的按钮一起更新
    const paintFollow = function (b) { const on = CM.Voices.isFollowed(g, b.dataset.hd); b.classList.toggle('on', on); b.replaceChildren(h('span', { class: 'f-a' }, on ? '已关注' : '关注'), on ? h('span', { class: 'f-b' }, '取消关注') : ''); I18(b); };
    const followBtn = function (p) {
      const b = h('button', { class: 'vx-follow', 'data-hd': p.who.handle, 'data-silent': '1', onclick: function (e) {
        e.stopPropagation();
        const on = !CM.Voices.isFollowed(g, p.who.handle); sfx(on ? 'follow' : 'tap'); CM.Voices.setFollow(g, p, on); savedChange();
        app.querySelectorAll('.vx-follow').forEach(function (x) { if (x.dataset.hd === p.who.handle) paintFollow(x); });
        updBadge();
      } });
      paintFollow(b); return b;
    };
    // 推荐关注的市民：本月发过动态、还没关注的人，按获赞多少
    const recs = function (k) {
      const by = new Map();
      for (const p of list) { if (CM.Voices.isFollowed(g, p.who.handle)) continue; const o = by.get(p.who.handle); if (o) o.likes += p.likes; else by.set(p.who.handle, { p: p, likes: p.likes }); }
      return Array.from(by.values()).sort(function (a, b) { return b.likes - a.likes; }).slice(0, k || 3).map(function (o) { return o.p; });
    };
    const accRow = function (p) {
      return h('div', { class: 'vx-acc clickable', onclick: function (e) { if (!e.target.closest('button')) openUser(p.who.handle); } },
        h('span', { class: 'vx-ava sm', style: { background: p.who.color } }, AV(p.who)),
        h('div', { class: 'vx-nm' }, h('b', null, p.who.nick), h('span', { class: 'vx-hd' }, p.who.handle), h('small', null, bio(p))), followBtn(p));
    };
    // 已回帖保留当时的情境。旧档无关注记录时仍可从「我的回复」回看原帖。
    const findPost = function (id) {
      const p = CM.Circle.find(g, id) || list.find(x => x.id === id);
      if (p) return p;
      for (const f of Object.values(CM.Voices.follows(g))) {
        const q = f.posts.find(x => x.id === id);
        if (q) return CM.Circle.localize(g, { who: f.who, ...q });
      }
      return CM.CircleLife.find(g,id);
    };
    const toggle = function (set, p, el, base) { if (set.has(p.id)) set.delete(p.id); else set.add(p.id); const on = set.has(p.id); sfx(on ? (set === liked ? 'like' : 'repost') : 'tap'); el.classList.toggle('on', on); const value = num(base + Number(on)); el.querySelector('.vx-n').textContent = value; const total = el.closest('.vx-main')?.querySelector(set === liked ? '.vx-like-total' : '.vx-rp-total'); if (total) total.textContent = value; if (on) el.classList.add('pop'); setTimeout(function () { el.classList.remove('pop'); }, 400); };
    // 置顶区只显示真实月度数据，完整评分组成从这里打开。
    const pulse = function () {
      const sat = g.econ.sat, hist = g.history;
      const prev = hist.length > 1 ? hist[hist.length-2].sat : null;
      const delta = prev == null ? 0 : sat - prev;
      const trend = Math.abs(delta) < .05 ? null : h('small', {class:delta > 0 ? 'good' : 'bad'}, (delta > 0 ? '↑ ' : '↓ ') + U.fmtNum(Math.abs(delta),1));
      const summary = CM.Circle.summary(g);
      return h('div', {class:'vx-pulse'},
        h('button', {class:'vx-pulse-sat', onclick:() => setView('sat')}, ic(sat >= 60 ? 'smile' : sat >= 40 ? 'meh' : 'frown', 18),
          h('span', null, tr('满意度','Satisfaction')), h('b', null, Math.round(sat)), trend),
        h('button', {class:'vx-pulse-mine', onclick:() => setView('mine')}, h('span', {class:'vx-vb',html:XI.verified}),
          h('span', null, summary.unread ? tr('新反馈','New replies') : tr('公众信任','Trust')),
          h('b', null, summary.unread || Math.round(summary.trust)), ic('chev',12)));
    };
    const postEl = function (p, isNew) {
      const like = act('like' + (liked.has(p.id) ? ' on' : ''), XI.like, num(p.likes + (liked.has(p.id) ? 1 : 0)), '点赞', function () { toggle(liked, p, like, p.likes); });
      const rp = act('rp' + (shared.has(p.id) ? ' on' : ''), XI.repost, num(p.reposts + (shared.has(p.id) ? 1 : 0)), '转发', function () { toggle(shared, p, rp, p.reposts); });
      const loc = locateFn(p.at);
      const user = function () { openUser(p.who.handle); };
      return h('article', { class: 'vx-post k-' + p.kind + ' clickable' + (isNew ? ' new' : ''), onclick: function (e) { if (!e.target.closest('button')) openPost(p); } },
        h('button', { class: 'vx-ava', style: { background: p.who.color }, 'aria-label': '查看主页', onclick: user }, AV(p.who)),
        h('div', { class: 'vx-body' },
          h('div', { class: 'vx-who' }, h('button', { class: 'vx-nick', onclick: user }, p.who.nick), CM.Voices.isFollowed(g, p.who.handle) ? h('span', { class: 'vx-fol', 'data-tip': '已关注' }, ic('people', 12)) : null, h('span', { class: 'vx-hd' }, when(p)), isNew ? h('span', { class: 'vx-newtag' }, '新') : null, h('span', { class: 'grow' }), CM.Circle.hasReply(g,p.id) ? h('span', {class:'vx-replied'}, ic('check',12),tr('已回复','Replied')) : h('span', { class: 'vx-kind' }, kindName(p.kind))),
          h('p', { class: 'vx-text' }, p.text + ' ', p.tags.map(function (t) { return h('button', { class: 'vx-tag', onclick: function () { setQ('#' + t); } }, '#' + t); })),
          p.pic && CM.Sketch && CM.Sketch.doodle ? h('div', { class: 'vx-media', html: CM.Sketch.doodle(p.pic[0], p.id, p.pic[1]) }) : null,
          h('div', { class: 'vx-acts' },
            h('button', { class: 'vx-act rep', 'aria-label': '查看回复', 'data-silent': '1', onclick: function () { openPost(p); } }, h('span', { class: 'vx-ib', html: XI.reply }), h('span', { class: 'vx-n' }, num(CM.Circle.replyCount(g,p)))),
            rp, like,
            h('span', { class: 'vx-act vx-views' }, h('span', { class: 'vx-ib', html: XI.views }), h('span', { class: 'vx-n' }, num(p.views))),
            loc ? h('button', { class: 'vx-loc', onclick: loc }, ic('locate', 14), p.at.line ? '看线路' : (p.at.road ? '拥堵图层' : '定位')) : null)));
    };
    const match = function (p) {
      if (st.f !== 'all' && p.kind !== st.f) return false;
      if (!st.q) return true;
      if (st.topic) return p.tags.includes(st.topic.slice(1));
      const q = st.q.toLowerCase();
      if (q.startsWith('#')) return p.tags.some(function (tag) {
        return q === ('#' + tag).toLowerCase() || q === topicText('#' + tag).toLowerCase();
      });
      return [p.text, p.who.nick, p.place, ...p.tags].some(function (value) {
        const haystack = CM.I18n ? CM.I18n.search(value || '') : String(value || '').toLowerCase();
        return haystack.includes(q);
      });
    };
    const drawFeed = function () {
      const shown = list.filter(match), nodes = [];
      if (st.f === 'all' && !st.q) nodes.push(pulse());
      if (st.q) nodes.push(h('div', { class: 'vx-qbar' }, ic('search', 14), h('span', { class: 'grow' }, '「' + st.q + '」的动态 · ' + shown.length + ' 条'), h('button', { class: 'vx-tag', onclick: function () { setQ(''); } }, '清除')));
      for (const p of shown) nodes.push(postEl(p));
      if (!list.length) nodes.push(h('div', { class: 'vx-empty' }, ic('people', 28), h('b', null, '乘客还没有说什么'), h('span', null, g.model.trafficReady() ? '修好第一条线后，乘客会在这里聊他们的出行。' : '交通数据正在更新，稍后再来看看。')));
      else if (!shown.length) nodes.push(h('div', { class: 'vx-empty' }, ic('search', 26), h('b', null, '没有相关动态'), h('span', null, '换个关键词或话题看看。')));
      else nodes.push(h('div', { class: 'vx-end' }, '动态由本月的模拟数据生成：片区的地铁步行覆盖、新开车站、换乘步行距离、车站与列车的高峰拥挤、票价负担、道路拥堵与设施接驳；点赞数大致反映受影响的人数。'));
      feed.replaceChildren.apply(feed, nodes);
      I18(feed);
    };
    // 居民满意度视图（原「指标详情 · 居民满意度」）：分数与变化、构成因素（上月）、变化趋势、统计口径，以及被吐槽最多的方面
    const satView = function () {
      const sat = g.econ.sat, hist = g.history, prev = hist.length > 1 ? hist[hist.length - 2].sat : null, sf = g.econ.satFactors, sk = sat >= 60 ? 'smile' : (sat >= 40 ? 'meh' : 'frown');
      head.replaceChildren(h('div', { class: 'vx-ht' }, h('button', { class: 'vx-backbtn', 'aria-label': '返回首页', onclick: function () { setView('feed'); } }, ic('arrowL', 18)),
        h('b', null, '居民满意度'), h('small', null, CM.DATA.city + ' · ' + g.clock.y + '年' + g.clock.m + '月')));
      const nodes = [];
      nodes.push(h('div', { class: 'vx-sv-hero ' + sk },
        h('span', { class: 'vx-face' }, ic(sk, 30)),
        h('div', { class: 'grow' },
          h('div', { class: 'vx-sv-num' }, h('b', null, String(Math.round(sat))), h('span', null, '/ 100'),
            prev != null && Math.abs(sat - prev) >= 0.05 ? h('em', { class: sat >= prev ? 'good' : 'bad' }, (sat >= prev ? '▲ ' : '▼ ') + U.fmtNum(Math.abs(sat - prev), 1) + ' 较上月') : null),
          h('small', null, (sf ? '目标值 ' + Math.round(sf.target) + ' · ' : '') + '每月向目标值靠近 25%' + (g.econ.mode === 'challenge' ? ' · 影响每月政府拨款' : ' · 自由建造中仅供参考')))));
      if (sf) {
        const mx = Math.max(1, ...sf.factors.map(function (f) { return Math.abs(f.v); }));
        nodes.push(h('section', { class: 'vx-sv-sec' }, h('h4', null, '构成因素（上月）'),
          h('div', { class: 'vx-f base' }, h('span', null, '基准'), h('i'), h('b', null, '+' + sf.base)),
          sf.factors.map(function (f) { return h('div', { class: 'vx-f ' + (Math.abs(f.v) < 0.05 ? 'zero' : (f.v > 0 ? 'good' : 'bad')) }, h('span', null, f.label), h('i', null, h('em', { style: { width: (Math.abs(f.v) / mx * 100).toFixed(0) + '%' } })), h('b', null, U.fmtSigned(f.v, 1))); }),
          h('div', { class: 'vx-f total' }, h('span', null, '目标值'), h('i'), h('b', null, String(Math.round(sf.target))))));
      }
      if (hist.length > 1) {
        const arr = hist.slice(-120);
        nodes.push(h('section', { class: 'vx-sv-sec' }, h('h4', null, '变化趋势', h('small', null, '近 ' + arr.length + ' 个月')),
          self.spark(arr.map(function (r) { return r.sat; }), { color: '#1e6fd9', labels: [arr[0].y + '年' + arr[0].m + '月', '', arr[arr.length - 1].y + '年' + arr[arr.length - 1].m + '月'] })));
      }
      const bad = list.filter(function (p) { return p.kind === 'bad'; }).slice(0, 3);
      if (bad.length) nodes.push(h('section', { class: 'vx-sv-sec' }, h('h4', null, '乘客最常吐槽'), bad.map(function (p) {
        return h('button', { class: 'vx-sv-q', onclick: function () { setQ('#' + p.tags[0]); } }, h('span', { class: 'vx-ava sm', style: { background: p.who.color } }, AV(p.who)), h('span', { class: 'grow' }, p.text), h('small', null, '♥ ' + num(p.likes)));
      })));
      nodes.push(h('section', { class: 'vx-sv-sec' }, h('h4', null, '统计口径'), h('p', { class: 'vx-sv-note' }, '综合交通服务、票价与任务结果的满意度评分（0–100）。每月更新，每月向目标值靠近 25%；影响政府拨款系数（经营挑战）。')));
      feed.replaceChildren.apply(feed, nodes);
      I18(head); I18(feed);
    };
    // 只画真实线路/行程上的点。旧帖不拿今天的线路当作当年的配图。
    const journeyCard = p => {
      if (p.ym !== g.ym() || !J.ready(g)) return null;
      const paths = [], stops = [];
      let caption = '', detail = '';
      const c = citizen(p.who.handle);
      if (c) {
        const plan = FK.plan(g,c), ch = plan?.ok && FK.choose(c,plan,g.clock.y);
        if (!ch) return null;
        const route = tripRoute(plan,ch.mode);
        for (const leg of route.legs) {
          if (!leg.pts?.length) continue;
          paths.push({pts:leg.pts, color:leg.color || c.color, dashed:leg.k === 'walk'});
        }
        if (!paths.length) return null;
        stops.push([c.home.x,c.home.y],[c.dest.x,c.dest.y]);
        caption = c.home.name + ' → ' + c.dest.name;
        detail = (ch.mode === 'bus' ? tr('公交示意','Bus estimate') : topicText(J.modeName[ch.mode])) + ' · ' + fmtM(ch.min) + tr(' 分钟',' min');
      } else {
        const C = g.model.net?.C, lineId = p.at?.line, sid = p.at?.station;
        if (!C || (lineId == null && sid == null)) return null;
        const index = C.sIndex.get(sid);
        const service = C.routes.find(r => lineId != null ? r.lineId === lineId : index != null && r.stIdx.includes(index));
        if (!service?.pts?.length || service.stIdx.length < 2) return null;
        const stations = Array.from(service.stIdx, i => C.stations[i]);
        const step = Math.max(1,Math.ceil(stations.length / 32));
        for (let i=0; i<stations.length; i++) {
          const s = stations[i];
          if (s.id === sid || i === stations.length-1 || i % step === 0) stops.push([s.x,s.y,s.id === sid]);
        }
        paths.push({pts:service.pts,color:service.color});
        caption = stations[0].name + ' → ' + stations.at(-1).name;
        detail = service.label;
      }
      let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
      for (const path of paths) for (const [a,b] of path.pts) {
        if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
        x = Math.min(x,a); y = Math.min(y,b); right = Math.max(right,a); bottom = Math.max(bottom,b);
      }
      const dx = right - x, dy = bottom - y;
      if (!(dx + dy)) return null;
      const scale = Math.min(312/dx,80/dy), tx = a => +(170+(a-x-dx/2)*scale).toFixed(1), ty = b => +(52+(b-y-dy/2)*scale).toFixed(1);
      const svg = (name,attrs) => {
        const s = document.createElementNS('http://www.w3.org/2000/svg',name);
        for (const k in attrs) s.setAttribute(k,attrs[k]);
        return s;
      };
      const img = svg('svg', {viewBox:'0 0 340 104','aria-hidden':'true'});
      for (const line of paths) {
        const step = Math.max(1,Math.ceil(line.pts.length/600));
        const coords = line.pts.filter((p,i) => i%step === 0 || i === line.pts.length-1).map(p => tx(p[0])+','+ty(p[1])).join(' ');
        const color = /^#[0-9a-f]{3,8}$/i.test(line.color) ? line.color : 'var(--accent)';
        img.append(svg('polyline',{points:coords,fill:'none',stroke:color,'stroke-width':line.dashed?2.5:4,'stroke-linejoin':'round','stroke-linecap':'round','stroke-dasharray':line.dashed?'3 5':'none'}));
      }
      for (const [a,b,highlight] of stops) img.append(svg('circle',{cx:tx(a),cy:ty(b),r:highlight?5:c?4:2.5,stroke:highlight?'var(--accent)':'var(--text)',fill:'var(--surface-solid)','stroke-width':highlight?3:1.4}));
      return h('figure',{class:'vx-route-card'},h('figcaption',null,ic(c?'route':'metro',15),h('b',null,detail),h('small',null,tr('本月路线示意','Route this month'))),img,h('div',null,caption));
    };
    const dismissSheet = () => {
      if (!sheet) return;
      const {overlay,owner} = sheet; sheet = null;
      overlay.remove();
      for (const el of [rail,tl,side]) el.inert = false;
      owner?.focus({preventScroll:true});
    };
    const openChoices = (p,owner) => {
      if (sheet || closing) return;
      const choices = CM.Circle.options(g,p);
      if (!choices.length) { draw(); return; }
      let selected = null;
      const cancel = h('button',{class:'vx-cancel','aria-label':tr('取消回复','Cancel reply'),onclick:dismissSheet}, ic('close',19));
      const note = h('span',{'aria-live':'polite'});
      const send = h('button',{class:'vx-send',disabled:true,onclick:() => {
        if (!sheet || !selected || send.disabled) return;
        send.disabled = true;
        const current = findPost(p.id);
        if (CM.game !== g || !current || !CM.Circle.send(g,current,selected.id)) {
          dismissSheet(); draw(); self.toast(tr('乘客动态已更新，请重新选择。','This post has changed. Choose a reply again.'),'info'); return;
        }
        savedChange(); dismissSheet(); sfx('follow'); draw();
        const official = feed.querySelector('.official-r');
        if (official) {
          official.focus({preventScroll:true});
          feed.querySelector('.vx-sent').scrollIntoView({block:'start',behavior:reduce?'instant':'smooth'});
        }
      }}, tr('发送回复','Send reply'));
      const hint = () => {
        note.textContent = selected?.promise
          ? [selected.note,tr('结果影响信任。','Results affect trust.')].filter(Boolean).join(' ')
          : tr('仅本局可见。只有承诺会影响信任。','Only in this save. Only commitments affect trust.');
        note.classList.toggle('commit', !!selected?.promise);
        send.textContent = selected?.promise ? tr('确认承诺','Commit') : tr('发送回复','Send reply');
      };
      hint();
      const buttons = choices.map(option => {
        const b = h('button',{class:'vx-choice','data-choice':option.id,'aria-pressed':'false',onclick:() => {
          selected = option; send.disabled = false;
          for (const item of buttons) item.setAttribute('aria-pressed',String(item === b));
          hint();
        }}, h('span',{class:'vx-choice-mark'},ic('check',13)),h('span',null,
          option.promise ? h('b',null,tr('承诺','Commitment')) : null,option.text));
        return b;
      });
      const title = tr('回复乘客','Reply to passenger');
      const panel = h('section',{class:'vx-sheet',role:'dialog','aria-modal':'true','aria-label':title},
        h('header',null,h('span',{class:'vx-ava sm'},ic('metro',17)),h('div',{class:'vx-nm'},h('b',null,operator(),h('span',{class:'vx-vb',html:XI.verified})),h('small',null,tr('回复 ','Reply to '),p.who.nick)),cancel),
        h('div',{class:'vx-choices'},h('blockquote',null,p.text),buttons),
        h('footer',null,note,send));
      const overlay = h('div',{class:'vx-reply-overlay',onclick:e=>{if(e.target===overlay)dismissSheet();}},panel);
      sheet = {overlay,owner};
      for (const el of [rail,tl,side]) el.inert = true;
      app.append(overlay); cancel.focus({preventScroll:true});
    };
    // 同一楼下的回应保持上下文。窄屏只缩进两级，更深的对话用被回复者的名字标注。
    const conversation = (p,replies) => {
      const map = new Map(replies.map(r => [r.id,r]));
      return replies.map(r => {
        const parent = map.get(r.parentId), depth = parent ? map.has(parent.parentId) ? 2 : 1 : 0;
        const click = r.official ? () => setView('mine') : (r.op || citizen(r.who.handle)) ? () => openUser(r.who.handle) : null;
        const stamp = r.ym ? ymText(r.ym) : p.ym && p.ym < g.ym() ? ymText(p.ym) : r.ago ? when(r) : tr('刚刚','Just now');
        return h('article', { class:'vx-post vx-reply vx-depth-' + depth + (r.official ? ' official-r' : ''),tabindex:r.official?'-1':null },
          h(click?'button':'span', { class:'vx-ava', style:{background:r.who.color}, 'aria-label':click?r.who.nick:null,onclick:click }, r.official ? ic('metro', 18) : AV(r.who)),
          h('div', { class:'vx-body' },
            h('div',{class:'vx-who'},h('b',null,r.who.nick),r.official ? h('span',{class:'vx-vb',html:XI.verified}) : null,
              r.op ? h('span',{class:'vx-optag'},'作者') : null,h('span',{class:'vx-hd'},stamp)),
            parent || r.to && r.to!==p.who.handle ? h('div',{class:'vx-to'},tr('回复 ','To '),h('span',null,parent?.who.nick || r.to)) : null,
            h('p',{class:'vx-text'},r.text),r.likes ? h('span',{class:'vx-like-count',html:XI.like},num(r.likes)) : null));
      });
    };
    // 打开原帖后才清除该楼的回访提醒。
    const threadView = function () {
      const p = findPost(st.post);
      head.replaceChildren(h('div', { class: 'vx-ht' }, backBtn(), h('b', null, '帖子')));
      if (!p) { feed.replaceChildren(h('div', { class: 'vx-empty' }, ic('search', 26), h('b', null, '这条动态已经不在了'), h('span', null, '动态按月更新，换个话题看看。'))); I18(head); I18(feed); return; }
      const like = act('like' + (liked.has(p.id) ? ' on' : ''), XI.like, num(p.likes + (liked.has(p.id) ? 1 : 0)), '点赞', function () { toggle(liked, p, like, p.likes); });
      const rp = act('rp' + (shared.has(p.id) ? ' on' : ''), XI.repost, num(p.reposts + (shared.has(p.id) ? 1 : 0)), '转发', function () { toggle(shared, p, rp, p.reposts); });
      if (CM.Circle.read(g,p.id)) savedChange();
      const loc = locateFn(p.at), reps = CM.Voices.replies(g,p), answered = reps.some(r=>r.official);
      const quick = tr('回复乘客','Reply to passenger');
      const reply = e => openChoices(p,e.currentTarget);
      const main = h('article', { class: 'vx-main k-' + p.kind },
        h('div', { class: 'vx-who big' }, h('button', { class: 'vx-ava', style: { background: p.who.color }, 'aria-label': '查看主页', onclick: function () { openUser(p.who.handle); } }, AV(p.who)), h('div', { class: 'vx-nm' }, h('button', { class: 'vx-nick', onclick: function () { openUser(p.who.handle); } }, p.who.nick), h('span', { class: 'vx-hd' }, p.who.handle)), h('span', { class: 'grow' }), h('span', { class: 'vx-kind' }, kindName(p.kind)), followBtn(p)),
        h('p', { class: 'vx-text big' }, p.text + ' ', p.tags.map(function (t) { return h('button', { class: 'vx-tag', onclick: function () { setQ('#' + t); } }, '#' + t); })),
        journeyCard(p) || (p.pic && CM.Sketch && CM.Sketch.doodle ? h('div', { class: 'vx-media', html: CM.Sketch.doodle(p.pic[0], p.id, p.pic[1]) }) : null),
        h('div', { class: 'vx-time' }, when(p), ' · ', h('b', null, num(p.views)), tr(' 查看',' views')),
        h('div', { class: 'vx-stats' }, h('span', null, h('b',{class:'vx-rp-total'}, num(p.reposts + Number(shared.has(p.id)))), tr(' 转发',' Reposts')), h('span', null, h('b',{class:'vx-like-total'},num(p.likes + Number(liked.has(p.id)))), tr(' 喜欢',' Likes')), h('span', null, h('b', null, num(reps.length)), tr(' 回复',' Replies'))),
        h('div', { class: 'vx-acts big' }, !answered ? h('button', { class: 'vx-act rep', 'aria-label':quick, onclick:reply }, h('span', { class: 'vx-ib', html: XI.reply })) : null, rp, like, loc ? h('button', { class: 'vx-loc', onclick: loc }, ic('locate', 14), p.at.line ? '看线路' : (p.at.road ? '拥堵图层' : '在地图上定位')) : null));
      const compose = answered ? h('div',{class:'vx-sent',role:'status'},
        ic('check',16),tr('你已回复','Reply sent'),h('button',{class:'vx-tag',onclick:()=>setView('mine')},tr('我的回复','My replies'),ic('chev',13)))
        : h('button',{class:'vx-compose','aria-haspopup':'dialog',onclick:reply},
          h('span',{class:'vx-ava sm'},ic('metro',17)),
          h('span',{class:'vx-nm'},h('b',null,operator(),h('span',{class:'vx-vb',html:XI.verified})),h('small',null,tr('回复仅在本局可见','Visible in this save only'))),
          h('strong',null,quick,ic('chev',13)));
      feed.replaceChildren(main, compose, ...conversation(p,reps));
      I18(head); I18(feed);
    };
    // 市民主页：头像与简介、关注按钮、获赞与常聊的话题，下面是他的动态（本月的加上关注后存下的）
    const userView = function () {
      const hd = st.user, ps = CM.Voices.postsOf(g, hd).slice(), f = CM.Voices.follows(g)[hd], c = citizen(hd);
      if (!ps.length && c) {
        const recent = CM.CircleLife.postOf(g,hd);
        if (recent) ps.push(recent);
      }
      if (!ps.length) for (const r of CM.Circle.history(g)) if (r.post.who.handle === hd) ps.push(r.post);
      const who = ps[0]?.who || f?.who;
      head.replaceChildren(h('div', { class: 'vx-ht' }, backBtn(), h('div', { class: 'vx-nm' }, h('b', null, who ? who.nick : hd), h('small', null, ps.length + ' 条动态'))));
      if (!who) { feed.replaceChildren(h('div', { class: 'vx-empty' }, ic('people', 28), h('b', null, '这位市民这个月没有发动态'), h('span', null, '动态按月更新，下个月再来看看。'))); I18(head); I18(feed); return; }
      const p0 = ps[0] || { who: who, topic: 'city', place: '' }, likes = ps.reduce(function (a, p) { return a + p.likes; }, 0), tags = [];
      for (const p of ps) for (const tg of p.tags) if (tags.indexOf(tg) < 0) tags.push(tg);
      const prof = h('section', { class: 'vx-prof' },
        h('div', { class: 'vx-banner', style: { '--c': who.color } }),
        h('div', { class: 'vx-prow' }, h('span', { class: 'vx-ava xl', style: { background: who.color } }, AV(who)), h('span', { class: 'grow' }), followBtn(p0)),
        h('b', { class: 'vx-pn' }, who.nick), h('div', { class: 'vx-hd' }, hd),
        h('p', { class: 'vx-bio' }, bio(p0)),
        c ? h('button', {class:'vx-folk-link',onclick:() => openFolk(c.id)}, ic('book',16),tr('查看市民故事与通勤路线','Story and commute'),ic('chev',13)) : null,
        h('div', { class: 'vx-pmeta' }, ic('calMonth', 14), h('span', null, f ? '关注于 ' + ymText(f.since) : ps.length + ' 条动态'), h('span', null, h('b', null, num(likes)), ' 获赞')),
        tags.length ? h('div', { class: 'vx-ptags' }, h('span', null, '常聊'), tags.slice(0, 5).map(function (tg) { return h('button', { class: 'vx-tag', onclick: function () { setQ('#' + tg); } }, '#' + tg); })) : null);
      const nodes = [prof, h('div', { class: 'vx-tabs vx-ptabs' }, h('span', { class: 'vx-tab on' }, h('span', null, '动态')))];
      for (const p of ps) nodes.push(postEl(p));
      if (!ps.length) nodes.push(h('div', { class: 'vx-empty' }, h('b', null, '这个月还没有发动态'), h('span', null, '关注后，他们以后的动态会出现在「关注的人」里。')));
      nodes.push(h('div', { class: 'vx-end' }, f ? '已关注：这位市民每月的新动态会保存下来（最多 12 条），取消关注会删除这些记录。' : '关注后，这位市民每月的新动态会保存下来，在「关注的人」里随时回看。'));
      feed.replaceChildren.apply(feed, nodes);
      I18(head); I18(feed);
    };
    // 关注：关注的市民（点头像进主页，有新动态的带蓝点）与他们的动态时间线；还没关注时给出推荐
    const followingView = function () {
      const F = CM.Voices.follows(g), hds = Object.keys(F), seen = (g.voices && g.voices.seen) || 0;
      head.replaceChildren(h('div', { class: 'vx-ht' }, h('b', null, '关注的人'), h('small', null, hds.length ? hds.length + ' 位市民' : '还没有关注的人')));
      const nodes = [];
      if (!hds.length) {
        nodes.push(h('div', { class: 'vx-empty' }, ic('people', 28), h('b', null, '关注你在意的市民'), h('span', null, '点动态里的头像或「关注」。关注后，他们每月的新动态都会出现在这里，方便跟进同一片区、同一座车站的变化。')));
        const r = recs(5); if (r.length) nodes.push(h('section', { class: 'vx-sv-sec vx-recs' }, h('h4', null, '推荐关注的市民'), r.map(accRow)));
      } else {
        const isNew = function (p) { return p.ym > Math.max(seen, F[p.who.handle].since); };
        const all = []; for (const hd of hds) for (const p of CM.Voices.postsOf(g, hd)) all.push(p);
        all.sort(function (a, b) { return (b.ym || 0) - (a.ym || 0) || a.ago - b.ago; });
        nodes.push(h('div', { class: 'vx-fchips' }, hds.map(function (hd) {
          const w = F[hd].who, fresh = all.some(function (p) { return p.who.handle === hd && isNew(p); });
          return h('button', { class: 'vx-fchip', onclick: function () { openUser(hd); } }, h('span', { class: 'vx-ava', style: { background: w.color } }, AV(w), fresh ? h('i', { class: 'vx-dot' }) : null), h('span', null, w.nick));
        })));
        for (const p of all) nodes.push(postEl(p, isNew(p)));
        if (!all.length) nodes.push(h('div', { class: 'vx-empty' }, h('b', null, '关注的市民这个月还没有发动态'), h('span', null, '他们的生活有变化时（新站开通、换乘、拥挤…）会再来说说。')));
        nodes.push(h('div', { class: 'vx-end' }, '每位市民最多保存 12 条动态，随存档保存；取消关注会删除这些记录。'));
        if (g.voices && g.voices.seen !== g.ym()) { g.voices.seen = g.ym(); savedChange(); }
      }
      feed.replaceChildren.apply(feed, nodes);
      I18(head); I18(feed);
    };
    // ---------------- 市民故事与导航（v3.4） ----------------
    const J = CM.Journey, FK = CM.Folks;
    const WALK = SVG('<circle cx="13.5" cy="4.6" r="1.7"/><path d="M10.6 21l1.7-6-2.2-2.4.9-4.4 3.3 2.5 2.6.4"/><path d="M12.3 15l2.7 2.3.9 3.7"/><path d="M11 8.6l-3.2 1.7-.9 3.3"/>');
    const BIKE = SVG('<circle cx="5.5" cy="16" r="4"/><circle cx="18.5" cy="16" r="4"/><path d="M5.5 16l4-8 4 8h-8m4-8h7l-3 8m5 0-3-11h-3M7 6h3"/>');
    const modeIcon = function (mode, s) { return mode === 'bike' ? h('span',{class:'fk-walk',html:BIKE}) : mode === 'walk' ? h('span', { class: 'fk-walk', html: WALK }) : ic(mode === 'metro' ? 'metro' : mode === 'bus' ? 'bus' : 'car', s || 16); };
    const fmtM = function (v) { return J.fmtMin(v); };
    // 标记上的字：中文用「家 / 工 / 学 / 医 / 去 / 起 / 终」，英文界面用字母（单字没法翻译）
    const PIN = { home: ['家', 'H'], work: ['工', 'W'], school: ['学', 'S'], hosp: ['医', '+'], go: ['去', 'G'], a: ['起', 'A'], b: ['终', 'B'] };
    const pinCh = function (k) { return PIN[k][isEnglish() ? 1 : 0]; };
    const pinHome = function (c) { return { x: c.home.x, y: c.home.y, ch: pinCh('home'), color: '#2f9e44', label: c.home.name }; };
    const pinDest = function (c, to) { const d = to || c.dest; return { x: d.x, y: d.y, ch: pinCh(d.type === 'school' || d.type === 'primary' || d.type === 'uni' ? 'school' : (d.type === 'hosp' ? 'hosp' : (c.kind === 'retiree' ? 'go' : 'work'))), color: '#1e6fd9', label: d.name }; };
    const AVF = function (c) { return h('span', { class: 'fk-face-w', 'data-no-i18n': '', html: FK.avatar(c) }); };   // 代码生成的插画头像（folks.js）
    // 选中方式的路线：地铁用各段，开车 / 公交用道路路线，步行用一条直线
    const tripRoute = function (P, mode) {
      if (mode === 'metro' && P.metro) return { legs: P.metro.legs };
      if (mode==='bike') return {legs:[{k:'bike',pts:P.bike?.pts || [[P.from.x,P.from.y],[P.to.x,P.to.y]]}]};
      if ((mode === 'car' || mode === 'bus') && P.car && P.car.pts) return { legs: [{ k: 'car', pts: P.car.pts }] };
      return { legs: [{ k: 'walk', pts: [[P.from.x, P.from.y], [P.to.x, P.to.y]] }] };
    };
    const legBar = function (m) {
      return h('div', { class: 'nv-bar' }, m.legs.map(function (L) { return h('i', { class: 'k-' + L.k, style: { flexGrow: String(Math.max(0.35, L.min)), background: L.k === 'ride' ? L.color : null } }); }));
    };
    const savingRow=m=>m.localSaving>=.1?h('div',{class:'nv-saving'},
      isEnglish()?'About '+U.fmtNum(m.localSaving,1)+' min faster than the all-stops service':
      '较全程慢车预计节省 '+U.fmtNum(m.localSaving,1)+' 分钟'):null;
    const legRow = function (L) {
      let icon, title, sub;
      if (L.k === 'walk') { icon = h('span', { class: 'fk-walk', html: WALK }); title = L.to ? '步行到' + L.to + '站' : '步行到终点'; sub = Math.round(L.m) + ' 米';
        if (L.inside) {
          title = isEnglish() ? (L.exit ? 'Walk to exit' : 'Walk to platform') : (L.exit ? '出站步行' : '进站步行');
          sub = L.st + (isEnglish() ? ' station' : '站');
        } else if (L.door) sub += ' · ' + (isEnglish() ? (L.to?'Entrance ':'Exit ') + L.door : L.door + ' 口');
      }
      else if (L.k === 'feed') {
        const mode = L.mode === 'drive' ? 'car' : L.mode, name = J.modeName[mode];
        icon = modeIcon(mode,15);
        title = isEnglish() ? CM.I18n.text(name) + (L.to ? ' to ' + CM.I18n.text(L.to) : ' from ' + CM.I18n.text(L.from)) : (L.to ? name + '到' + L.to + '站' : '从' + L.from + '站' + name + '到终点');
        sub = (isEnglish()?'Feeder · ':'接驳 · ') + U.fmtNum(L.m/1000,1) + ' km';
      }
      else if (L.k === 'delay') { icon = ic('clock', 15); title = L.label; sub = L.st + ' · ' + '排队'; }
      else if (L.relay && L.k==='xfer') {
        icon=ic('route',15);
        title=isEnglish()?'At '+L.st+(L.fast?' · Change to express':' · Change to local'):
          L.st+(L.st.endsWith('站')?'':'站')+' · '+(L.fast?'换快车':'换慢车');
        sub=L.split?tr('同方向 · 跨站台接续','Same direction · Change platform'):
          L.passing?tr('双岛四线 · 同台接续','Passing tracks · Same platform'):tr('同方向 · 同台接续','Same direction · Same platform');
      }
      else if(L.relay && L.k==='wait'){icon=ic('clock',15);title=tr('预计候车','Estimated wait');sub=L.label;}
      else if (L.k === 'wait') { icon = ic('clock', 15); title = '在' + L.st + '站候车'; sub = L.label; }
      else if (L.k === 'ride') { icon = ic('metro', 15); title = '乘坐 ' + L.label; sub = L.from + ' → ' + L.to + ' · ' + L.stops + ' 站'; }
      else { icon = ic('route', 15); title = L.inSt ? '在' + L.st + '站换乘' : L.passage ? '从' + L.st + '站经换乘通道到' + L.to + '站' : '从' + L.st + '站步行到' + L.to + '站换乘'; sub = L.inSt ? (L.label || '站内通道') : Math.round(L.m || 0) + ' 米'; }
      return h('div', { class: 'nv-leg k-' + L.k, style: L.color ? { '--c': L.color } : null }, h('span', { class: 'nv-li' }, icon), h('div', { class: 'nv-lt' }, h('b', null, title), h('small', null, sub)), h('span', { class: 'nv-lm' }, (L.k === 'xfer' || L.k === 'delay' || L.inside || L.relay ? U.fmtNum(L.min, 1) : fmtM(L.min)) + ' 分钟'));
    };
    // 公交按同一批出行的平均换乘次数估计，不虚构站序或班次。
    const busChanges = n => n < .25 ? tr('多为直达','Usually direct') :
      n < .75 ? tr('可能需换乘','May need a transfer') :
      n < 1.2 ? tr('预计换乘 1 次','About 1 transfer') : tr('预计换乘 1–2 次','1–2 transfers likely');
    const busBreakdown = bus => {
      // 累计取整再求差，保证各项与显示的总分钟数相加一致。
      let total = 0;
      const parts = [
        [tr('步行','Walk'),bus.walk],
        [tr('候车','Wait'),bus.wait],
        [tr('乘车','Ride'),bus.ride],
        [tr('换乘步行','Transfer walk'),bus.xfer]
      ];
      return h('div', { class: 'nv-bus-times' }, parts.map(([name,time]) => {
        const before = Math.round(total);
        total += time;
        const min = Math.round(total) - before;
        return min > 0 ? h('span', null, name + ' ', h('b', null, String(min)), tr(' 分钟',' min')) : null;
      }));
    };
    // 导航中各种出行方式的预计用时。
    const optList = function (P) {
      const rows = [];
      const opt = function (mode, min, sub, off) {
        const best = !off && P.best === mode;
        return h('div', { class: 'nv-opt' + (mode === 'bus' ? ' nv-bus' : '') + (best ? ' best' : '') + (off ? ' off' : '') }, h('span', { class: 'nv-oi' }, modeIcon(mode, 17)),
          h('div', { class: 'nv-ot' }, h('b', null, J.modeName[mode]), h('small', null, sub)),
          h('div', { class: 'nv-om' }, off ? h('b', null, '—') : [h('b', null, fmtM(min)), h('small', null, '分钟')]),
          best ? h('em', null, '最快') : null,
          mode === 'bus' ? busBreakdown(P.bus) : null);
      };
      const m = P.metro;
      rows.push(opt('metro', m ? m.min : null, m ? ((m.xfers > 0 ? '换乘 ' + m.xfers + ' 次' : '直达') + ' · 票价约 ' + money(U.cur(m.fare))) : (P.why || '暂时无法乘坐'), !m));
      if (P.bus) rows.push(opt('bus', P.bus.min, busChanges(P.bus.xfers), false));
      if (P.car) rows.push(opt('car', P.car.min, '含停车取车 ' + Math.round(P.car.park) + ' 分钟 · 油费停车约 ' + money(U.cur(P.car.cost)), false));
      if (P.bike) rows.push(opt('bike', P.bike.min, U.fmtNum(P.bike.km ?? P.km, 1) + ' km', false));
      rows.push(opt('walk', P.walk.min, U.fmtNum(P.walk.km ?? P.km * 1.3, 1) + ' km', P.walk.min > 90));
      return h('div', { class: 'nv-opts' }, rows);
    };
    const openFolk = function (id) { open({ view: 'folk', user: id }); };
    // 一条市民故事：头像、名字与月份，正文，有通勤变化时附一枚「通勤 58 → 23 分钟」的标签；点任意处进他的主页
    const TONE = { good: '好消息', bad: '吐槽' };
    const storyEl = function (p, isNew) {
      const c = FK.byId(g, p.fid); if (!c) return null;
      const m = p.meta || {}, dl = m.a != null && m.b != null && Math.abs(m.a - m.b) >= 1;
      return h('article', { class: 'fk-st t-' + p.tone + (isNew ? ' new' : ''), onclick: function () { openFolk(c.id); } },
        h('span', { class: 'fk-st-ava', style: { background: c.color } }, AVF(c)),
        h('div', { class: 'fk-st-body' },
          h('div', { class: 'fk-st-who' }, h('b', null, c.nick), h('span', null, ymText(p.ym)), isNew ? h('i', { class: 'fk-new' }, '新') : null, h('span', { class: 'grow' }), TONE[p.tone] ? h('em', null, TONE[p.tone]) : null),
          h('p', null, FK.busStory(m.busChange) || p.text),
          dl ? h('div', { class: 'fk-chg ' + (m.b < m.a ? 'good' : 'bad') }, h('span', null, '通勤'), h('s', null, fmtM(m.a)), ic('arrowR', 11), h('b', null, fmtM(m.b) + ' 分钟'), m.mode ? h('small', null, J.modeName[m.mode]) : null) : null));
    };
    // 顶部的一排市民：头像外环是他现在的通勤方式（地铁蓝、公交绿、开车褐、步行橙），角标是单程分钟
    const castItem = function (c) {
      const cur = c.cur;
      return h('button', { class: 'fk-who', onclick: function () { openFolk(c.id); }, 'data-tip': c.home.name + ' → ' + c.dest.name },
        h('span', { class: 'fk-ring m-' + (cur ? cur.mode : 'none') }, h('span', { class: 'fk-ava', style: { background: c.color } }, AVF(c)), cur ? h('i', null, fmtM(cur.min) + '′') : null),
        h('b', null, c.role), h('small', null, c.home.name));
    };
    const storiesView = function () {
      const old = g.folks, seq = old && old.seq;
      const S = FK ? FK.sync(g) : null;
      head.replaceChildren(h('div', { class: 'vx-ht' }, h('b', null, '市民故事'), h('small', null, S ? S.list.length + ' 位市民 · ' + CM.DATA.city : CM.DATA.city)));
      const nodes = [];
      if (!S) nodes.push(h('div', { class: 'vx-empty' }, ic('book', 28), h('b', null, '还没有市民故事'), h('span', null, '城市的交通数据准备好后，这里会出现几位住在城市不同角落的市民。')));
      else {
        const seen = S.seen;
        nodes.push(h('section', { class: 'fk-castbox' },
          h('div', { class: 'fk-cast' }, S.list.map(castItem)),
          h('div', { class: 'fk-legend' }, ['metro', 'bus', 'car', 'bike', 'walk'].map(function (k) { return h('span', { class: 'm-' + k }, h('i'), J.modeName[k]); }), h('span', { class: 'grow' }), h('small', null, '点头像，看他每天怎么走'))));
        const ps = FK.posts(g);
        let yr = null;
        for (const p of ps.slice(0, 80)) {
          const y = Math.floor(p.ym / 12);
          if (y !== yr) { yr = y; nodes.push(h('div', { class: 'fk-year' }, h('span', null, String(y)))); }
          const el = storyEl(p, p.ym > seen); if (el) nodes.push(el);
        }
        if (!ps.length) nodes.push(h('div', { class: 'vx-empty' }, h('b', null, '交通数据正在更新'), h('span', null, '稍后再来看看他们每天怎么出门。')));
        nodes.push(h('div', { class: 'vx-end' }, '市民故事由模拟数据生成：每位市民的通勤按交通模型的结果计算（步行、候车、乘车、换乘，以及开车与公交），只读取、不影响客流与满意度。线网变化让通勤明显变快变慢、家门口开了新站或天天挤车时，他们会发动态；几年里也会搬家、换工作、孩子上学。'));
        FK.markSeen(g);
        if (S !== old || S.seq !== seq || S.seen !== seen) savedChange();
      }
      feed.replaceChildren.apply(feed, nodes);
      I18(head); I18(feed);
    };
    // 多种方式并排对比：他选的那种高亮，最快的加一个小标，坐不了、开不了的画成灰色
    const cmpRow = function (P, chosen, noCar, fast) {
      const it = function (mode, min, off, note) {
        return h('div', { class: 'fk-cmp-i' + (chosen === mode ? ' on' : '') + (off ? ' off' : '') }, h('span', { class: 'fk-cmp-ic m-' + mode }, modeIcon(mode, 15)), h('small', null, J.modeName[mode]),
          h('b', null, off ? '—' : fmtM(min)), h('em', null, note || (off ? '' : (fast === mode ? '最快' : '分钟'))));
      };
      return h('div', { class: 'fk-cmp' }, it('metro', P.metro && P.metro.min, !P.metro, !P.metro ? '坐不了' : null), it('bus', P.bus && P.bus.min, !P.bus), it('car', P.car && P.car.min, noCar || !P.car, noCar ? '没有车' : null), P.bike ? it('bike', P.bike.min, false) : null, it('walk', P.walk.min, P.walk.min > 90, P.walk.min > 90 ? '太远' : null));
    };
    // 他没选最快的那种时说明原因（与 folks.js choose 的取舍一致：地铁准点略偏好，开车要找车位、付油费，30 分钟以内能走到宁可走路）
    const whyNotFastest = function (chosen, fast) {
      if (!fast || fast === chosen) return '';
      if (fast === 'walk') return '走路虽然最快，但要走半个小时以上，他嫌累，不走。';
      if (fast === 'car') return '开车快一点，但要找车位、付油费和停车费，快不了多少时他不开车。';
      if (chosen === 'walk') return '路程不远，走路不用等车、不花钱，快不了几分钟时他宁可走路。';
      if (chosen === 'metro') return '地铁准点，只慢一点点时他还是坐地铁。';
      return '';
    };
    // 地铁各段的分钟：彩色分段条 + 图例
    const segLegend = function (m) {
      const parts = [['walk', '步行', m.walk], ['feed', '接驳', m.feed], ['wait', '候车', m.wait], ['delay', '换乘额外耗时', m.delay], ['ride', '乘车', m.ride], ['xfer', '换乘', m.xfer]].filter(function (x) { return x[2] >= (x[0] === 'delay' || x[0] === 'xfer' ? 0.05 : 0.5); });
      const r0 = m.legs.find(function (L) { return L.k === 'ride'; });
      return h('div', { class: 'fk-segs' }, legBar(m), h('div', { class: 'fk-segl' }, parts.map(function (x) { return h('span', { class: 'k-' + x[0] }, h('i', x[0] === 'ride' && r0 ? { style: { background: r0.color } } : null), h('span', null, x[1]), ' ' + (x[0] === 'xfer' || x[0] === 'delay' ? U.fmtNum(x[2], 1) : fmtM(x[2]))); }), h('span', { class: 'grow' }), h('small', null, '分钟')));
    };
    // 市民主页：他是谁、住哪、去哪；每天的路（路线条、地图、各段分钟、换乘步骤与多种方式对比）、孩子上学、历年通勤时间与他的动态
    const folkView = function () {
      const c = FK && FK.byId(g, st.user), ym = g.ym();
      const socialHandle = c && CM.CircleLife.handleOf(g,c);
      head.replaceChildren(h('div', { class: 'vx-ht' }, backBtn(), h('div', { class: 'vx-nm' }, h('b', null, c ? c.nick : '市民'), h('small', null, c ? c.role : ''))));
      if (!c) { feed.replaceChildren(h('div', { class: 'vx-empty' }, h('b', null, '找不到这位市民'))); I18(head); I18(feed); return; }
      const nodes = [];
      nodes.push(h('section', { class: 'vx-prof fk-prof' },
        h('div', { class: 'vx-banner', style: { '--c': c.color } }),
        h('div', { class: 'vx-prow' }, h('span', { class: 'vx-ava xl', style: { background: c.color } }, AVF(c)), h('span', { class: 'grow' }),
          socialHandle ? h('button', {class:'vx-folk-link vx-social-link',onclick:() => openUser(socialHandle)}, ic('people',15),tr('地铁圈主页','View posts'),ic('chev',12)) : null),
        h('b', { class: 'vx-pn' }, c.nick), h('div', { class: 'vx-hd' }, socialHandle || c.handle),
        h('p', { class: 'vx-bio' }, '住在' + c.home.name + '，' + (c.kind === 'retiree' ? '常去' + c.dest.name : '在' + c.dest.name + FK.purpose(c)) + '。'),
        h('div', { class: 'fk-tags' }, h('span', null, c.role + ' · ' + FK.age(c, ym) + ' 岁'), h('span', null, FK.hasCar(c, g.clock.y) ? '家里有车' : '家里没有车'), h('span', null, ymText(c.since) + ' 起'))));
      // 「每天的路」与「换一种走法」用同一份现算的结果（v3.9 玩家反馈：地铁明明更快，他却坐公交——以前选法取自上次结算）
      const P = FK.plan(g, c), ch = P.ok && FK.choose(c, P, g.clock.y);
      const sec = h('section', { class: 'fk-sec' }, h('h4', null, '每天的路', h('small', null, J.PER[FK.perOf(c)][0] + ' · 单程')));
      if (ch) {
        const mode = ch.mode, route = tripRoute(P, mode), pd = pinDest(c), pins = [pinHome(c), pd];
        sec.appendChild(h('div', { class: 'fk-rib m-' + mode },
          h('div', { class: 'fk-rib-end' }, h('i', { class: 'fk-pin home', 'data-no-i18n': '' }, pinCh('home')), h('span', null, c.home.name)),
          h('div', { class: 'fk-rib-mid' }, h('span', { class: 'fk-rib-tag' }, modeIcon(mode, 14), h('b', null, fmtM(ch.min)), h('small', null, '分钟'))),
          h('div', { class: 'fk-rib-end r' }, h('span', null, c.dest.name), h('i', { class: 'fk-pin dest', 'data-no-i18n': '' }, pd.ch))));
        if (mode === 'metro') sec.appendChild(h('div', { class: 'fk-lines' }, P.metro.legs.filter(l => l.k === 'ride').map((l, i) => [i ? ic('chev', 11) : null, h('span', null, l.label)])));
        const mv = activeMap = J.mapView(g, { cls: 'fk-map' }); mv.setPins(pins); mv.setRoute(route, { color: c.color });
        sec.appendChild(mv.el);
        sec.appendChild(h('div', { class: 'fk-mapbar' }, h('small', null, mode === 'bus' ? tr('公交走向示意','Approximate bus route') : '小点沿路线移动：他每天就这样走'), h('span', { class: 'grow' }),
          h('button', { class: 'btn sm', onclick: then(function () { J.showOnMap(self, route, pins, c.nick); }) }, ic('locate', 13), '在城市地图上看')));
        if (mode === 'metro' && P.metro) { sec.appendChild(segLegend(P.metro)); sec.appendChild(h('div', { class: 'nv-legs' }, savingRow(P.metro), P.metro.legs.map(legRow))); }
        if (mode === 'bus' && P.bus) {
          sec.appendChild(h('h5', null, busChanges(P.bus.xfers)));
          sec.appendChild(busBreakdown(P.bus));
        }
        sec.appendChild(h('h5', null, '换一种走法'));
        const noCar = !FK.hasCar(c, g.clock.y), fast = noCar ? J.fastest(P, true) : P.best;
        sec.appendChild(cmpRow(P, mode, noCar, fast));
        const why = whyNotFastest(mode, fast);
        if (why) sec.appendChild(h('p', { class: 'fk-note' }, why));
        if (!P.metro && P.why) sec.appendChild(h('p', { class: 'fk-note' }, '坐地铁：' + P.why));
      } else sec.appendChild(h('div', { class: 'vx-empty' }, h('span', null, '交通数据正在更新，稍后再来看看。')));
      nodes.push(sec);
      if (c.kid && c.kid.trip && c.kid.school) nodes.push(h('section', { class: 'fk-sec' }, h('h4', null, '孩子上学'),
        h('div', { class: 'fk-rib sm m-' + c.kid.trip.mode }, h('div', { class: 'fk-rib-end' }, h('i', { class: 'fk-pin home', 'data-no-i18n': '' }, pinCh('home')), h('span', null, c.home.name)),
          h('div', { class: 'fk-rib-mid' }, h('span', { class: 'fk-rib-tag' }, modeIcon(c.kid.trip.mode, 13), h('b', null, fmtM(c.kid.trip.min)), h('small', null, '分钟'))),
          h('div', { class: 'fk-rib-end r' }, h('span', null, c.kid.school.name), h('i', { class: 'fk-pin dest', 'data-no-i18n': '' }, pinCh('school'))))));
      // 历年通勤时间
      if (c.hist.length) {
        const ser = []; let k = 0; const y0 = c.hist[0][0];
        // 超过 60 年的历史等距抽样，起点和本月都保留。
        const span = Math.max(0, ym - y0), samples = Math.min(span, 719);
        for (let i = 0; i <= samples; i++) {
          const t = samples ? y0 + Math.round(i * span / samples) : ym;
          while (k + 1 < c.hist.length && c.hist[k + 1][0] <= t) k++;
          ser.push(c.hist[k][1]);
        }
        if (ser.length < 2) ser.push(ser[0]);
        const evs = c.hist.filter(function (x) { return x[3]; });
        const EVN = { move: '搬家', job: '换工作', kid: '孩子上学', kid2: '孩子升学', grad: '毕业工作', uni: '上大学', retire: '退休', routine: '换了去处' };
        const first = ser[0], last = ser[ser.length - 1];
        nodes.push(h('section', { class: 'fk-sec' }, h('h4', null, '通勤时间', h('small', null, ymText(y0) + ' 至今')),
          h('div', { class: 'fk-trend' }, h('div', null, h('small', null, Math.floor(y0 / 12) + ''), h('b', null, first + ' 分钟')), ic('arrowR', 14), h('div', null, h('small', null, g.clock.y + ''), h('b', { class: last < first ? 'good' : (last > first ? 'bad' : '') }, last + ' 分钟'))),
          self.spark(ser, { color: c.color }),
          evs.length ? h('div', { class: 'fk-evs' }, evs.slice(-8).map(function (x) { return h('span', null, h('b', null, String(Math.floor(x[0] / 12))), EVN[x[3]] || ''); })) : null));
      }
      const ps = FK.posts(g, c.id);
      nodes.push(h('div', { class: 'fk-year' }, h('span', null, '他的动态 · ' + ps.length)));
      for (const p of ps) { const el = storyEl(p, false); if (el) nodes.push(el); }
      feed.replaceChildren.apply(feed, nodes);
      I18(head); I18(feed);
    };
    // 导航：在小地图上点起点和终点，列出居民会怎么走（时段可选），可在城市地图上看路线
    const navName = function (x, y) {
      const C = g.model.net && g.model.net.C; let sb = null, sd = 1e9;
      if (C) C.stations.forEach(function (s, k) { if (!C.serviced[k]) return; const d = U.dist(x, y, s.x, s.y); if (d < sd) { sd = d; sb = s.name; } });
      if (sb && sd < 1.6) return (/站$/.test(sb) ? sb : sb + '站') + '附近';
      let best = null, bd = 1e9; for (const p of CM.DATA.places || []) { const d = U.dist(x, y, p[1], p[2]); if (d < bd) { bd = d; best = p[0]; } }
      if (best && bd < 6) return best + '附近';
      const rg = g.city.regionAt ? g.city.regionAt(x, y) : null; return rg ? rg.name.replace(/（.*）/, '') : '地图上的一点';
    };
    // 导航搜索（v3.4 玩家反馈）：车站、设施与地名，按名称（英文界面也认译名）查找；选中后设为当前要选的起点或终点
    const navIndex = function (N) {
      const key = [g.netVersion, g.rev, g.city.terrainVer, g.ym(), CM.I18n?.get(), g.city.lockVer, !!g.city.unlockAll].join(':');
      if (N.idx && N.idx.key === key) return N.idx.list;
      const list = [], seen = new Map(), S = CM.I18n && CM.I18n.search ? CM.I18n.search : function (s) { return String(s).toLowerCase(); };
      // 同名、相距 1.5 km 以内的车站、设施与地名只留一条（按车站、设施、地名的顺序取先到的）
      const add = function (name, x, y, kind) { if (!name || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= g.city.W || y >= g.city.H) return; const l = seen.get(name); if (l && l.some(function (q) { return Math.hypot(q.x - x, q.y - y) < 6; })) return; const it = { name: name, x: x, y: y, kind: kind, key: S(name).normalize('NFC') }; if (l) l.push(it); else seen.set(name, [it]); list.push(it); };
      for (const id in g.net.stations) { const s = g.net.stations[id]; if (!CM.Metro.isVirt(s)) add(s.name, s.x, s.y, 'st'); }
      for (const f of CM.Fac ? CM.Fac.list(g.city) : []) if (!f.ext && f.t !== 'event' && (!(f.life||f.gen||f.groupId) || CM.Fac.active(f,g.year(),g.city))){
        const p=CM.Fac.accessPoint?.(f,g.city)||f;
        add(f.label || f.name,p.x,p.y,'fac');
      }
      if(CM.DATA._campuses)for(const group of CM.DATA._campuses.values()){
        const first=group.members.find(m=>CM.Fac.active(m,g.year(),g.city)&&CM.Fac.entries(m,g.city)?.length);
        if(first){const p=CM.Fac.accessPoint(first,g.city);add(group.name,p.x,p.y,'fac');}
      }   // 临时的活动设施（场馆活动、大型活动）不进搜索
      for (const p of CM.DATA.places || []) add(p[0], p[1], p[2], 'pl');
      N.idx = { key: key, list: list }; return list;
    };
    const stName = function (it) { return it.kind === 'st' && !/站$/.test(it.name) ? it.name + '站' : it.name; };
    const navFind = function (N, q) {
      q = String(q || '').normalize('NFC').trim().toLowerCase(); if (!q) return [];
      const ord = { st: 0, fac: 1, pl: 2 }, out = [];
      for (const it of navIndex(N)) { const i = it.key.indexOf(q); if (i >= 0) out.push({ it: it, sc: (i === 0 ? 0 : 10) + ord[it.kind] + it.name.length * 0.01 }); }
      out.sort(function (a, b) { return a.sc - b.sc; });
      return out.slice(0, 8).map(function (o) { return o.it; });
    };
    let activeMap = null;
    const closeMap = function () { if (activeMap) { activeMap.destroy(); activeMap = null; } };
    const navView = function () {
      const N = self._nav && self._nav.g === g ? self._nav : (self._nav = { g: g, a: null, b: null, per: 0, next: 'a', view: {} });
      head.replaceChildren(h('div', { class: 'vx-ht' }, h('b', null, '导航'), h('small', null, '搜索或在地图上点两个地方，看居民会怎么走')));
      const nodes = [], res = h('div', { class: 'nv-res' });
      const pins = function () { const out = []; if (N.a) out.push({ x: N.a.x, y: N.a.y, ch: pinCh('a'), color: '#2f9e44', label: N.a.name }); if (N.b) out.push({ x: N.b.x, y: N.b.y, ch: pinCh('b'), color: '#e03131', label: N.b.name }); return out; };
      // 选点、切换时段和月度刷新复用画布，不让底图闪回空白。
      if (activeMap && !activeMap.el.classList.contains('nv-map')) closeMap();
      const chip = function (k) {
        const p = N[k];
        return h('button', { class: 'nv-pt' + (N.next === k ? ' on' : '') + (p ? '' : ' empty'), onclick: function () { N.next = k; navView(); } },
          h('span', { class: 'nv-dot k-' + k, 'data-no-i18n': '' }, pinCh(k)), h('span', { class: 'grow' }, p ? p.name : (k === 'a' ? '点地图选择起点' : '点地图选择终点')));
      };
      const bar = h('div', { class: 'nv-top' }, chip('a'),
        h('button', { class: 'btn sm ghost nv-swap', 'aria-label': '交换起终点', onclick: function () { [N.a, N.b] = [N.b, N.a]; if (!N.a || !N.b) N.next = N.a ? 'b' : 'a'; navView(); } }, ic('route', 14)),
        chip('b'),
        h('button', { class: 'btn sm ghost', onclick: function () { N.a = N.b = null; N.next = 'a'; navView(); } }, '清除'));
      // 搜索框：输入时只更新下拉列表（不重画整页，输入框不丢焦点）；回车选第一项，上下键移动
      const KIND = { st: ['train', '车站'], fac: ['building', '设施'], pl: ['locate', '地名'] };
      const sIn = h('input', { class: 'nv-sin', type: 'search', placeholder: N.next === 'a' ? '搜索起点：车站、地名、设施' : '搜索终点：车站、地名、设施', 'aria-label': '搜索车站、地名、设施', autocomplete: 'off', spellcheck: 'false' });
      const sList = h('div', { class: 'nv-slist', role: 'listbox' });
      let hits = [], hi = 0;
      const choose = function (it) {
        if (!it) return;
        const other = N.next === 'a' ? 'b' : 'a'; N[N.next] = { x: it.x, y: it.y, name: stName(it) };
        if (!N[other]) { N.next = other; N.centerPending = { x: it.x, y: it.y }; } else N.fitPending = true;
        sfx('tap'); navView();
      };
      const showHits = function () {
        hits = navFind(N, sIn.value); hi = Math.min(hi, Math.max(0, hits.length - 1));
        if (!sIn.value.trim()) { sList.replaceChildren(); sList.classList.remove('on'); return; }
        sList.replaceChildren.apply(sList, hits.length ? hits.map(function (it, i) {
          return h('button', { class: 'nv-sopt' + (i === hi ? ' on' : ''), role: 'option', onpointerdown: function (e) { if (e.pointerType === 'mouse') e.preventDefault(); }, onclick: function () { choose(it); } },
            h('span', { class: 'nv-sk k-' + it.kind }, ic(KIND[it.kind][0], 13)), h('span', { class: 'grow' }, stName(it)), h('small', null, KIND[it.kind][1]));
        }) : [h('div', { class: 'nv-snone' }, '没有找到相符的车站、地名或设施')]);
        sList.classList.add('on'); I18(sList);
      };
      sIn.addEventListener('input', function () { hi = 0; showHits(); });
      sIn.addEventListener('keydown', function (e) {
        if (e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) { hi = (hi + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; showHits(); sList.children[hi]?.scrollIntoView({block:'nearest'}); } }
        else if (e.key === 'Enter') { e.preventDefault(); choose(hits[hi]); }
        else if (e.key === 'Escape') { if (sIn.value) { e.stopPropagation(); sIn.value = ''; showHits(); } }
        e.stopPropagation();   // 输入时不触发游戏快捷键
      });
      sIn.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== sIn) sList.classList.remove('on'); }, 120); });
      sIn.addEventListener('focus', function () { if (sIn.value.trim()) showHits(); });
      const sBox = h('div', { class: 'nv-search' }, h('span', { class: 'nv-sicon' }, ic('search', 14)), sIn, sList);
      const pers = h('div', { class: 'seg-ctl sm nv-per' }, J.PER.map(function (p) { return h('button', { class: N.per === p[1] ? 'on' : '', onclick: function () { N.per = p[1]; navView(); } }, p[0]); }));
      const mv = activeMap || (activeMap = J.mapView(g, { cls: 'nv-map', state: N.view, onPick: function (pt) {
        pt.name = navName(pt.x, pt.y); const other = N.next === 'a' ? 'b' : 'a'; N[N.next] = pt;
        if (!N[other]) N.next = other; else N.fitPending = true;
        sfx('tap'); navView();
      } }));
      mv.setHint(N.a && N.b ? null : (N.next === 'a' ? '点地图选择起点' : '点地图选择终点'));
      mv.setRoute(null);
      mv.setPins(pins());
      if (N.centerPending) { const c = N.centerPending; N.centerPending = null; requestAnimationFrame(function () { mv.center(c.x, c.y, Math.max((N.view && N.view.s) || 0, 6), true); }); }
      nodes.push(h('section', { class: 'nv-panel' }, sBox, bar, mv.el, h('div', { class: 'nv-sub' }, pers, h('small', { class: 'muted' }, '工作日 · 按本月交通模型'))));
      if (N.a && N.b) {
        const P = J.plan(g, N.a, N.b, { per: N.per, geom: true });
        if(g.tutorial)CM.Tutorial?.tripResult?.(g,P);
        if (!P.ok && P.why) res.appendChild(h('div', { class: 'vx-empty' }, h('b', null, P.why)));
        else {
          const best = P.best;
          res.appendChild(h('div', { class: 'nv-head' }, h('b', null, '居民会怎么走'), h('small', null, '直线 ' + U.fmtNum(P.km, 1) + ' km')));
          if (P.modeShares && CM.MobilityUI) res.appendChild(CM.MobilityUI.navigation(P.modeShares));
          else if (P.share != null) res.appendChild(h('p', { class: 'nv-share' }, isEnglish() ? 'About '+U.fmtPct(P.share, 0)+' of trips between these places use the metro.' : '这两个地方之间，约 ' + U.fmtPct(P.share, 0) + ' 的人会坐地铁。'));
          res.appendChild(optList(P));
          if (P.metro) {
            res.appendChild(h('div', { class: 'nv-head' }, h('b', null, '地铁路线'), h('small', null, isEnglish() ? [['Walk',P.metro.walk],['Feeder',P.metro.feed],['Wait',P.metro.wait],['Ride',P.metro.ride],['Transfer',P.metro.xfer],['Delay',P.metro.delay]].filter(x=>x[1]>=.05).map(x=>x[0]+' '+U.fmtNum(x[1],1)).join(' · ')+' min' : '步行 ' + fmtM(P.metro.walk) + (P.metro.feed > 0 ? ' · 接驳 ' + fmtM(P.metro.feed) : '') + ' · 候车 ' + fmtM(P.metro.wait) + ' · 乘车 ' + fmtM(P.metro.ride) + (P.metro.xfer > 0.05 ? ' · 换乘 ' + U.fmtNum(P.metro.xfer, 1) : '') + (P.metro.delay >= 0.05 ? ' · 换乘额外耗时 ' + U.fmtNum(P.metro.delay, 1) : '') + ' 分钟')));
            res.appendChild(legBar(P.metro));
            res.appendChild(h('div', { class: 'nv-legs' }, savingRow(P.metro), P.metro.legs.map(legRow)));
          }
          const route = tripRoute(P, P.metro ? 'metro' : (best || 'walk'));
          if (P.car && P.car.pts && P.metro) route.car = P.car;
          mv.setRoute(Object.assign({ showCar: !!P.metro }, route, { car: P.car }));
          if (N.fitPending) { N.fitPending = false; requestAnimationFrame(function () { mv.fit(true, true); }); }
          res.appendChild(h('div', { class: 'fk-mapbar' }, h('small', { class: 'muted' }, P.metro ? (P.metro.feed > 0 ? '橙色虚线为接驳，彩色实线为乘车，灰线为驾车' : '彩色线是地铁路线，灰线是开车路线') : (best==='walk' ? '虚线为步行路线' : best==='bike' ? '虚线为骑行路线' : best==='bus' ? tr('公交走向示意','Approximate bus route') : '灰线是开车路线')), h('span', { class: 'grow' }),
            h('button', { class: 'btn sm', onclick: then(function () { J.showOnMap(self, route, pins(), N.a.name + ' → ' + N.b.name); }) }, ic('locate', 13), '在城市地图上看')));
        }
      } else res.appendChild(h('div', { class: 'vx-empty nv-tip' }, ic('route', 26), h('b', null, N.a ? '再点一下选择终点' : '先点一下选择起点'), h('span', null, '可拖动地图，用双指或滚轮缩放。结果按本月的交通模型计算：进出站接驳、候车、乘车和换乘，并与驾车、公交、骑行、步行对比。')));
      nodes.push(res);
      feed.replaceChildren.apply(feed, nodes);
      I18(head); I18(feed);
    };
    const mineView = function () {
      const details = CM.Circle.summary(g), rows = CM.Circle.history(g);
      const statuses = {
        sent:tr('已回复','Sent'), better:tr('已改善','Improved'), same:tr('变化不大','Little change'),
        worse:tr('有待改善','Worse'), retired:tr('已结束','Closed')
      };
      head.replaceChildren(h('div',{class:'vx-ht'},h('b',null,tr('我的回复','My replies')),
        details.unread ? h('button',{class:'vx-tag vx-read',onclick:() => {
          if (CM.Circle.read(g)) savedChange();
          draw();
        }},tr('全部已读','Mark all read')) : null));
      const stats = [
        [tr('已回复','Replies'),details.total],[tr('跟进中','Tracking'),details.active],[tr('已改善','Improved'),details.improved]
      ];
      const hero = h('section',{class:'vx-account'},
        h('div',{class:'vx-identity'},h('span',{class:'vx-ava'},ic('metro',22)),
          h('div',{class:'vx-nm'},h('b',null,operator(),h('span',{class:'vx-vb',html:XI.verified})),h('small',null,'@metro_official')),
          h('div',{class:'vx-trust'},h('strong',null,Math.round(details.trust)),tr('公众信任','Public trust'))),
        h('div',{class:'vx-account-stats'},stats.map(([label,value])=>h('div',null,h('b',null,value),label))),
        h('p',null,tr('承诺会在三个月内回访，改善情况会影响公众信任。未回复不扣分。','Commitments are reviewed within three months. Results affect trust. Skipping a reply has no penalty.')));
      const logs = rows.map(row => {
        const p = row.post;
        return h('button',{class:'vx-log' + (row.unread ? ' unread' : ''),onclick:()=>openPost(p)},
          h('span',{class:'vx-log-head'},h('span',{class:'vx-ava sm',style:{background:p.who.color}},AV(p.who)),
            h('b',null,p.who.nick),h('small',null,ymText(row.ym)),
            h('span',{class:'vx-state '+row.status},row.promise && row.status==='sent'?tr('已承诺','Committed'):statuses[row.status])),
          h('span',{class:'vx-quote'},p.text),
          h('span',{class:'vx-our-reply'},h('span',{class:'vx-vb',html:XI.verified}),row.text),
          row.note || row.evidence ? h('span',{class:'vx-evidence'},[row.note,row.evidence].filter(Boolean).join(' ')) : null,
          row.feedback ? h('span',{class:'vx-response'},ic('arrowR',14),h('span',null,h('b',null,tr('回访','Update')),row.feedback)) : null);
      });
      if (!rows.length) logs.push(h('div',{class:'vx-empty'},ic('people',28),
        h('b',null,tr('你的第一条回复','Your first reply')),
        h('span',null,tr('从首页打开一条动态，代表地铁公司回复乘客。','Open a post to respond as the operator.')),
        h('button',{class:'vx-folk-link',onclick:()=>setQ('')},tr('看看乘客在聊什么','Browse posts'),ic('chev',13))));
      feed.replaceChildren(hero,...logs);
      I18(head); I18(feed);
    };
    // 从当前月确有记录的变化中选取代表性帖子；同一类地点只占一行。
    const recap = posts => {
      const changes = new Map();
      for (const p of posts) {
        if (p.ym !== g.ym() || !p.meta || p.id === st.post) continue;
        const m = p.meta;
        const label = m.urban ? tr('街区成长','Neighbourhoods') :
          m.folkId ? m.circleEvent !== 'daily' && m.circleEvent !== 'intro' && tr('市民故事','Citizen story') :
          m.circleEvent || m.opening ? (p.at?.fac ? tr('城市活动','City life') : tr('运营变化','Service change')) :
          p.topic === 'newst' && tr('新站见闻','New station');
        if (label && !changes.has(label)) changes.set(label,p);
        if (changes.size === 3) break;
      }
      if (!changes.size) return null;
      return h('section',{class:'vx-card vx-recap'},h('h4',null,ic('calMonth',16),tr('本月回顾','This month')),
        [...changes].map(([label,p]) => h('button',{onclick:()=>openPost(p)},
          h('b',null,label),h('span',null,p.text),ic('chev',14))));
    };
    const trendCard = hot => {
      if (!hot.length) return null;
      const arrows = {new:tr('新','New'),up:'↑',flat:'·',down:'↓'};
      const labels = {new:tr('新上榜','New'),up:tr('升温','Rising'),flat:tr('持平','Steady'),down:tr('降温','Cooling')};
      return h('section',{class:'vx-card vx-hot'},h('h4',null,ic('trend',17),tr('城市热榜','Trending'),h('small',null,tr('本月热度','Monthly heat'))),
        hot.map(({tag,heat,trend},i) => h('button',{class:'vx-trend',onclick:() => setQ('#'+tag)},
          h('span',{class:'vx-rank'},i+1),h('b',null,'#'+topicText(tag)),
          h('em',{class:trend,'aria-label':labels[trend]},arrows[trend]), h('small',null,num(heat)))));
    };
    const draw = function () {
      if (st.view !== 'nav') closeMap();
      if (st.topic) st.q = search.value = topicText(st.topic);
      list = CM.Voices.generate(g);
      navLabels(); app.dataset.view = st.view;
      const counts = { all: list.length, bad: 0, good: 0, idea: 0, life:0 }; for (const p of list) counts[p.kind]++;
      if (st.view === 'feed') head.replaceChildren(
        h('div', { class: 'vx-ht' }, h('b', null, '首页'), h('small', null, CM.DATA.city + ' · ' + g.clock.y + '年' + g.clock.m + '月')),
        h('div', { class: 'vx-tabs', role: 'tablist' }, [['all',tr('推荐','Feed')], ['life',tr('日常','Life')], ['bad',tr('吐槽','Issues')], ['good',tr('点赞','Praise')], ['idea',tr('建议','Ideas')]].map(function (c) {
          return h('button', { class: 'vx-tab' + (st.f === c[0] ? ' on' : ''), role: 'tab', 'aria-selected': st.f === c[0] ? 'true' : 'false', 'data-silent': '1', onclick: function () { sfx('tab'); st.f = self._voF = c[0]; draw(); tl.scrollTop = 0; } }, h('span', null, c[1], h('small', null, String(counts[c[0]]))));
        })));
      // 右栏：搜索、满意度构成、热议话题
      const sat = g.econ.sat, sk = sat >= 60 ? 'smile' : (sat >= 40 ? 'meh' : 'frown'), sf = g.econ.satFactors;
      const fs = sf ? sf.factors.slice().sort(function (a, b) { return Math.abs(b.v) - Math.abs(a.v); }).slice(0, 5) : [], fmx = Math.max(1, ...fs.map(function (f) { return Math.abs(f.v); }));
      const hot = CM.Circle.hot(g,list);
      // 原生 replaceChildren 会把空值转成文字，先过滤隐藏的可选卡片。
      side.replaceChildren.apply(side, [
        h('div', { class: 'vx-search' }, ic('search', 16), search, h('button', { class: 'ws-find-feed', 'aria-label': '搜索动态', onclick: submitQuery }, ic('chev', 16))),
        trendCard(hot), recap(list),
        st.view === 'sat' ? null : h('section', { class: 'vx-card vx-sat ' + sk },
          h('h4', null, '居民满意度'),
          h('div', { class: 'vx-score' }, h('span', { class: 'vx-face' }, ic(sk, 24)), h('b', null, String(Math.round(sat))), h('span', null, '/ 100' + (sf ? ' · 目标 ' + Math.round(sf.target) : ''))),
          fs.length ? h('div', { class: 'vx-fs' }, fs.map(function (f) { return h('div', { class: 'vx-f ' + (Math.abs(f.v) < 0.05 ? 'zero' : (f.v > 0 ? 'good' : 'bad')) }, h('span', null, clean(f.label)), h('i', null, h('em', { style: { width: (Math.abs(f.v) / fmx * 100).toFixed(0) + '%' } })), h('b', null, (f.v >= 0 ? '+' : '') + U.fmtNum(f.v, 1))); })) : null,
          st.view === 'sat' ? null : h('button', { class: 'vx-more', onclick: function () { setView('sat'); } }, '查看满意度构成', ic('chev', 13))),
        // 推荐关注的市民（关注页还没有关注的人时，推荐放在时间线里）
        (function () { const r = st.view === 'following' && !Object.keys(CM.Voices.follows(g)).length ? [] : recs(3); return r.length ? h('section', { class: 'vx-card vx-who2' }, h('h4', null, '推荐关注的市民'), r.map(accRow), st.root === 'following' ? null : h('button', { class: 'vx-more', onclick: function () { setView('following'); } }, '查看关注的人', ic('chev', 13))) : null; })(),
        h('div', { class: 'vx-foot' }, '地铁圈 · ' + (g.econ.mode === 'challenge' ? '满意度影响每月拨款' : '满意度仅供参考'))].filter(Boolean));
      I18(head); I18(side);
      if (st.view === 'mine') mineView(); else if (st.view === 'sat') satView(); else if (st.view === 'post') threadView(); else if (st.view === 'user') userView(); else if (st.view === 'following') followingView();
      else if (st.view === 'stories') storiesView(); else if (st.view === 'folk') folkView(); else if (st.view === 'nav') navView(); else drawFeed();
      updBadge();
      self.voSeen = { g: g, n: CM.Voices.badCount(g), key: CM.Voices.cache && CM.Voices.cache.key };
      self.updateSatDock(g);
    };
    // 打开 / 收回动画：窗口在入口按钮与居中位置之间缩放（入口隐藏时原地淡入淡出）
    const flyFrom = function () {
      const d = self.satDock; if (!d || d.classList.contains('hidden')) return null;
      const f = d.getBoundingClientRect(), t = app.getBoundingClientRect(); if (!f.width || !t.width) return null;
      return 'translate(' + (f.left + f.width / 2 - t.left - t.width / 2).toFixed(1) + 'px,' + (f.top + f.height / 2 - t.top - t.height / 2).toFixed(1) + 'px) scale(' + (f.width / t.width).toFixed(3) + ',' + (f.height / t.height).toFixed(3) + ')';
    };
    const escape = () => {
      if (sheet) dismissSheet();
      else if (app.classList.contains('side-open')) toggleSide(false);
      else if (st.hist.length) goBack();
      else close();
    };
    const key = function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape' && e.target.matches?.('.nv-sin') && e.target.value) return;
      const root = sheet?.overlay || app;
      if (self.appKey) { self.appKey(e,root,escape); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); escape(); }
      if (e.key !== 'Tab') return;
      const items = Array.from(root.querySelectorAll('button:not([disabled]),input:not([disabled])')).filter(x => x.getClientRects().length);
      const first = items[0], last = items.at(-1), focus = document.activeElement;
      if (!first) return;
      if (focus === (e.shiftKey ? first : last) || !root.contains(focus)) {
        e.preventDefault(); (e.shiftKey ? last : first).focus();
      }
    };
    const close = function (after, instant) {
      if (closing) return; closing = true;
      dismissSheet(); closeMap();
      document.removeEventListener('keydown', key, true);
      if (self.voApp === api) self.voApp = null;
      if (self.satDock) self.satDock.classList.remove('vx-on');
      if (!instant) sfx('socialClose');
      const done = function () { back.remove(); app.remove(); if (after) after(); };
      if (instant || reduce || !app.animate) { done(); return; }
      const fr = flyFrom();
      back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
      app.animate(fr ? [{ transform: 'none', opacity: 1, borderRadius: '22px' }, { transform: fr, opacity: 0.15, borderRadius: '60px' }] : [{ transform: 'none', opacity: 1 }, { transform: 'scale(.94)', opacity: 0 }], { duration: 300, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }).onfinish = done;
    };
    const api = { close: close, refresh: function () { if (CM.game !== g) { close(null, true); return; } dismissSheet(); draw(); }, show: function (v) { setView(v); }, el: app };
    this.voApp = api;
    sfx('socialOpen');
    document.getElementById('app').append(back, app);
    if (this.satDock) this.satDock.classList.add('vx-on');
    draw();
    document.addEventListener('keydown', key, true);
    if (!reduce && app.animate) {
      const fr = flyFrom();
      back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
      app.animate(fr ? [{ transform: fr, opacity: 0.3, borderRadius: '60px' }, { transform: 'none', opacity: 1, borderRadius: '22px' }] : [{ transform: 'scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: 'cubic-bezier(.16,1,.3,1)' });
      for (const el of [rail, tl, side]) el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: 460 });
    }
    app.focus({ preventScroll: true });
  };
  // 右下角入口：满意度表情与分数；有新的吐槽时显示小红点
  CM.UI.prototype.updateSatDock = function (g) {
    const b = this.satDock; if (!b || !g) return;
    const sat = g.econ.sat, sk = sat >= 60 ? 'smile' : (sat >= 40 ? 'meh' : 'frown');
    if (b._sk !== sk) { b._sk = sk; b.className = 'sat-dock ' + sk + (b.classList.contains('hidden') ? ' hidden' : ''); b.querySelector('.sd-face').replaceChildren(ic(sk, 20)); }
    const v = Math.round(sat) + '';
    b.setAttribute('aria-label', (CM.I18n ? CM.I18n.text('满意度') : '满意度') + ' ' + v + ' · ' + (CM.I18n ? CM.I18n.text('乘客满意度与乘客之声') : '乘客满意度与乘客之声'));
    if (b._v !== v) { b._v = v; b.querySelector('.sd-v').textContent = v; }
    if ((!CM.Voices.cache || CM.Voices.cache.g !== g) && !g.jumping && g.model.trafficReady()) { try { CM.Voices.generate(g); } catch (e) { console.error(e); } }
    const C = CM.Voices.cache, unseen =C && C.g === g && (!this.voSeen || this.voSeen.g !== g || this.voSeen.key !== C.key) ? C.list.filter(function (p) { return p.kind === 'bad'; }).length : 0;
    const notify = unseen + (g.voices?.circle?.threads?.some(r => r.unread) ? 1 : 0);
    const dot = b.querySelector('.sd-dot'); dot.textContent = notify ? String(notify) : ''; dot.style.display = notify ? '' : 'none';
  };
})(window.CM);
