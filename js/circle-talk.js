'use strict';
// 地铁圈里的乘客。只读帖子在发布时留下的资料，不在看旧帖时重新查询今天的客流。
(function (CM) {
  const hash = value => {
    let x = 2166136261;
    for (const c of String(value)) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
    return x >>> 0;
  };
  const year = (g, p) => Number.isFinite(p.ym) && p.ym >= 12000 ? Math.floor(p.ym / 12) : g?.clock?.y || 2000;
  const english = () => CM.I18n?.get() === 'en';
  const local = s => CM.I18n?.text?.(s) ?? s;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const phrase = pair => english() ? pair[1] : local(pair[0]);
  const voiceId = p => hash(p.who?.handle || p.who?.nick || p.id);
  const postId = p => hash([p.who?.handle, p.id, p.ym, p.topic].join('|'));

  // 同一账号的习惯不随月份或语言改变。职业沿用原来的账号身份，生活经历由市民故事负责。
  const traits = [
    [/孩子|带娃|家长|妈妈|遛娃/, ['带着孩子出门，总会先看看哪条路好走。', 'With kids in tow, I look for the easiest walk.']],
    [/大学生|学生|上学/, ['上课怕迟到，放学就爱绕远路。', 'Always rushing to class. I take the scenic route home.']],
    [/阿伯|老人|退休|阿姨/, ['走得慢，出门喜欢沿途歇一歇。', 'I walk slowly and enjoy a few stops along the way.']],
    [/街坊|本地市民/, ['爱认老街，也爱看街坊们搬回来。', 'I know the old streets and like seeing familiar faces return.']],
    [/住户|新来/, ['刚住到这边，还在摸索近路。', 'Still finding shortcuts in my new neighborhood.']],
    [/护士|值班|分班/, ['赶早班，也走夜路，最在意等车的时间。', 'I travel at odd hours. The wait matters to me.']],
    [/司机|师傅|车夫|开车|骑车|赶马车/, ['认路靠街角的小店，最怕路上耽搁。', 'I navigate by corner shops and hate getting held up.']],
    [/快递|送货|外卖/, ['走街串巷，最擅长找近路。', 'Always out on deliveries, always looking for shortcuts.']],
    [/爱好者|线路粉丝|换乘达人|观察员/, ['随身带着小本子，喜欢记下沿途的站名。', 'I keep a notebook of stops along the way.']],
    [/精打细算/, ['一笔笔记下车费，能省就省。', 'I keep track of every fare. Small savings add up.']],
    [/游客|旅客|旅游|游玩/, ['到一个地方，喜欢先坐车逛一圈。', 'I like to get my bearings with a ride around town.']],
    [/看展|球迷|逛街|赶早市/, ['爱凑热闹，散场时偏爱慢慢走。', 'I love a crowd but let the rush die down before heading home.']],
    [/通勤|上班|早起|做工|打工|实习|学徒|高峰|挤车|沙丁鱼/, ['每天都在赶时间。路上省下的时间，留给早饭。', 'A commuter who would rather spend those extra minutes on breakfast.']]
  ];
  const habits = [
    ['出门爱问路，也乐意给人带路。', 'Happy to ask for directions or show you the way.'],
    ['爱往新地方跑，常常坐到终点才下车。', 'I enjoy riding to the end of the line to see what’s there.'],
    ['喜欢逛小店，回程经常大包小包。', 'I love small shops. I usually head home with full bags.'],
    ['路上哪怕多走几步，也想少换一次车。', 'I’ll gladly walk a little farther to avoid a transfer.']
  ];
  const voices = [
    ['喜欢刨根问底', 'Curious'], ['有话直说', 'Straight talker'],
    ['爱开玩笑', 'Jokester'], ['留心小事', 'Observant']
  ];
  function persona(g, p) {
    const id = voiceId(p), nick = p.who?.nick || '';
    const bio = traits.find(([match]) => match.test(nick))?.[1] || habits[(id >>> 8) % habits.length];
    return phrase(voices[id % voices.length]) + ' · ' + phrase(bio);
  }

  function subject(p) {
    const m = p.meta || {};
    if (m.circleEvent === 'crowd' && m.folkId != null) return 'train';
    if (m.circleEvent) return m.circleEvent;
    if (m.folkId != null) return 'daily';
    if (p.at?.development) return p.kind === 'good' ? 'result' : 'plan';
    if (m.urban) return 'urban';
    if (m.opening) return 'opening';
    switch (p.topic) {
      case 'crowd': return m.l ? 'train' : 'crowd';
      case 'xfer': return m.levels ? 'levels' : 'xfer';
      case 'fac': return m.s ? 'near' : 'fac';
      case 'road': return m.ok ? 'clear' : 'road';
      case 'newst': return !m.s || p.tags?.includes('城际') ? 'border' : 'newst';
      case 'line': return m.l ? 'line' : 'impact';
      case 'mobility': return ({ access:'access', network:'network', frequency:'train', growing:'first' })[m.reason] || 'daily';
      case 'city': return p.kind === 'good' ? 'praise' : 'plan';
      default: return p.topic;
    }
  }

  // 描述已知的事实，不能从一个新站或一个负荷值推断具体误点时间、出口位置或丢了几班车。
  // 每个话题先按问路、直说、幽默、观察这四种口气选句。同一轮遇到相同口气时轮换。
  const posts = {
    cover: [
      ['住在{p}的街坊，你们平时都怎么去坐地铁？我光是走到站就有点吃不消。', 'Neighbors in {p}, how do you get to the metro? Just reaching a station is a hike for me.'],
      ['要是能在{p}这边设个站就好了。出门最发愁的总是头一段。','I wish we had a stop in {p}. Getting to the train is the hardest part.'],
      ['朋友问坐地铁怎么来{p}。我想了想，先嘱咐他穿双好走的鞋。', 'A friend asked how to get to {p} by metro. My first tip was to wear good walking shoes.'],
      ['从{p}走到地铁站，空着手还行，提着东西就想找个地方歇一歇。', 'Walking from {p} to the metro is one thing. With bags, I need a rest on the way.']
    ],
    newst: [
      ['第一次从{s}站出发，想随便坐坐。往哪边走有好逛的地方？', 'First ride from {s}. Which way should I go for a good wander?'],
      ['{s}站开了！以后跟朋友约在这儿，谁都能找着。', '{s} is open! Now I have an easy place to meet friends.'],
      ['{s}站开通，今天终于轮到我给别人指路了。', 'Now that {s} is open, I finally get to give directions.'],
      ['今天坐车，听见报到{s}站，才有了家门口通地铁的实感。', 'Hearing the name {s} on the train today made the new station feel real.']
    ],
    xfer: [
      ['从{s}换到{t}，通道要走 {m} 米。带着行李走，有没有省力点的办法？','It’s a {m} m walk from {s} to {t}. Any tips for doing it with luggage?'],
      ['从{s}到{t}，换一次车要走 {m} 米。真想抄个近路。','That {m} m transfer from {s} to {t} makes me wish for a shortcut.'],
      ['从{s}走到{t}，{m} 米的通道，聊完早饭吃什么，还能接着商量午饭。','The {m} m walk from {s} to {t} gives us time to plan breakfast and lunch.'],
      ['{s}到{t}这 {m} 米，去的时候倒还好，回来拎着东西就显得长了。','Those {m} m from {s} to {t} feel a lot longer on the way back with bags.']
    ],
    levels: [
      ['第一次在{s}站换车，得换楼层。你们是怎么记住方向的？','My first transfer at {s} meant changing levels. How do you remember which way to go?'],
      ['{s}站换车还得上下楼，带着行李真费劲。','Changing levels at {s} is tough with luggage.'],
      ['{s}站换乘，腿比我先记住了哪条线在哪层。','My legs learned the levels at {s} before I did.'],
      ['在{s}站赶时间，一碰上要换楼层，脚步就不由自主地快起来。','When I’m in a hurry at {s}, I find myself speeding up as soon as I need to change levels.']
    ],
    crowd: [
      ['{s}站早上这么挤，有人试过稍微晚点出门吗？', 'Mornings at {s} are packed. Has anyone tried leaving a little later?'],
      ['早上赶到{s}站，看见人堆就发愁。', 'My heart sinks when I see the morning crowd at {s}.'],
      ['在{s}站赶早高峰，跟朋友说好碰头，找人可比找车难多了。', 'Tried meeting a friend at {s} in the morning rush. Easier to find the train than my friend.'],
      ['早上走到{s}站那段路还挺自在，一进站就得跟着人流挪。', 'The morning walk to {s} is lovely. Once inside I’m shuffling along with the crowd.']
    ],
    train: [
      ['{l}从{s}到{t}这段太挤了，早上能不能多开几趟？','Could we get more morning trains on {l}? It’s packed from {s} to {t}.'],
      ['每天早上坐{l}，最怕从{s}到{t}这一段，人挤人。','I dread the morning crush on {l} between {s} and {t}.'],
      ['{l}从{s}到{t}，想转个身还得先跟周围的人打个招呼。','On {l} from {s} to {t}, even turning around takes some negotiation.'],
      ['{l}早上从{s}到{t}太挤，路上想看的书一直收在包里。','The book I bring for the morning ride on {l} stays in my bag. Too cramped from {s} to {t}.']
    ],
    road: [
      ['早上走{r}，一路走走停停。附近还有哪条路好走？','It’s stop and go on {r} in the morning. Any better ways through?'],
      ['早上赶时间，最怕在{r}上堵住。','Getting stuck on {r} is the last thing I need in the morning.'],
      ['{r}早上堵成这样，路边那几家店招我都快背下来了。','I’ve spent so long stuck on {r} in the mornings I could recite the shop signs.'],
      ['{r}到了早上就挪不动。每次路过都得多留点时间。','Traffic crawls on {r} in the mornings. I leave extra time to get through.']
    ],
    clear: [
      ['{r}最近走起来顺了，你们也有这感觉吗？','Anyone else finding {r} easier to get through lately?'],
      ['{r}这阵子没那么堵了，出门心里踏实多了。','Less traffic on {r} lately. One less thing to worry about.']
    ]
  };

  function fill(pair, m) {
    const text = phrase(pair);
    let valid = true;
    const result = text.replace(/\{(\w+)\}/g, (_, key) => {
      const v = m[key];
      if (v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) valid = false;
      const name = local(String(v));
      return english() && /[\u3400-\u9fff]/.test(name) && CM.I18n?.name ? CM.I18n.name(String(v)) : name;
    });
    return valid ? result : '';
  }
  function decorate(g, p, round) {
    if (!p || Object.isFrozen(p)) return p;
    const m = p.meta || {}, key = subject(p);
    const templates = (round || Number.isInteger(m.turn)) && !m.circleEvent && m.folkId == null && !p.at?.development && !m.urban &&
      !m.opening && p.topic !== 'mobility' && own(posts, key) ? posts[key] : null;
    // 不能把全局信任或新乘客的发言反写进历史记录。只在生成当月动态时拍一次快照。
    let turn = m.turn;
    if (!Number.isInteger(turn)) {
      const month = Number.isFinite(p.ym) ? p.ym : 0;
      // 同一住户更常用符合自己说话习惯的句式，偶尔换个角度讲同一件事。
      const id = voiceId(p), cycle = (id + month) >>> 0;
      const used = round?.get(key) || new Set();
      let n = (id + [0, 1, 0, 2, 0, 3][cycle % 6]) % 4;
      if (used.size < 4) {
        while (used.has(n)) n = (n + 1) % 4;
      }
      used.add(n);
      round?.set(key, used);
      turn = n;
      if (round) {
        if (!round.has(moodKey)) round.set(moodKey, CM.Circle?.summary?.(g)?.trust ?? 60);
        const trust = round.get(moodKey);
        const mood = trust >= 70 ? 1 : trust < 50 ? -1 : 0;
        p.meta = { ...m, turn, mood };
        // 同一页最多一位乘客主动提及这家公司的信誉。
        if (mood && m.folkId == null && (p.kind === 'idea' || p.kind === 'bad') && !round.has(trustKey) && postId(p) % 3 === 0) {
          p.meta.trustAside = true;
          round.set(trustKey, true);
        }
      }
    }
    if (templates) {
      const text = fill(templates[Math.abs(turn) % templates.length], m);
      if (text) p.text = text;
    }
    return p;
  }

  // 每条讨论是一组能接上话的发言。前两句来自不同乘客，第三句留给楼主。
  // 偶尔只出现前两句；独立补充的观点另起一层，不能随意打散问答。
  const chat = {
    cover: [
      [['我比你还怕下雨天。鞋湿了，坐一路都难受。','Rain is the worst. Wet shoes the whole way.'],
       ['我干脆在单位放了一双。','I keep a spare pair at work.'],
       ['好主意，明天带上。','Good idea. I’ll pack a pair.']],
      [['你们想把站设在哪儿？','Where would you put a station?'],
       ['要我说，离住家近点。少过一条街都好。','Close to home. Even one less street to cross helps.'],
       ['我也这么想，来回都能省脚力。','Same here. It would save a walk both ways.']],
      [['走路我倒不怕，我怕的是回去还得提着一堆菜。','Walking is fine until I’m carrying the groceries home.'],
       ['我也是，买着买着就忘了还得自己拎回去。','I always forget I have to carry it all back.'],
       ['说的就是我，上次还买了个瓜。','That’s me. I even bought a melon last time.']],
      [['要是暂时修不过来，先想想怎么接到最近的站呢？','If the train can’t reach us yet, how about a link to the nearest stop?'],
       ['能接上也行，可别让我把省下的时间都用来等车了。','That could work, if the wait doesn’t eat up the time it saves.'],
       ['对，换车那会儿最没底。','Exactly. I never know how long to allow for a connection.']]
    ],
    newst: [
      [['我每到一个新站都想把周围几条街走一遍。','Whenever a stop opens I want to explore every street around it.'],
       ['然后从另一头出来，发现回到了原地。','And somehow you end up right where you started.'],
       ['哈哈，至少下回认路了。','At least I’ll know my way next time!']],
      [['新站开了，家里人来找我总算能说清楚路了。','It’s finally easy to give my family directions.'],
       ['记得说清楚在哪边等，上回我俩隔着一条街干等。','Say which side to meet on. We once waited across the street from each other.'],
       ['那我干脆进站接人。','I’ll meet them inside then.']],
      [['谁还记得这儿以前什么样？','Does anyone remember this place before the station?'],
       ['我记路全靠街边小铺，往后又多了个记号。','I get around by remembering shops. Now I’ve got another landmark.'],
       ['过些年，说不定真想不起原来的样子了。','In a few years I might forget how it used to look.']]
    ],
    border: [
      [['我关心的是，跨城来回能不能赶上晚饭？','What I want to know is whether I can get home for dinner.'],
       ['先把换车的工夫也算进去，别只看坐车那一段。','Allow time for transfers too, not just the ride.'],
       ['打算先挑个休息日，来回走一趟。','I’ll try the round trip on a day off.']],
      [['这样住两边的朋友就有地方碰头了。','Now friends from both sides have a place to meet.'],
       ['下回就挑交界那站，谁也别嫌远。','Meet at the border stop. Fair for everyone.']]
    ],
    xfer: [
      [['去的时候还好，回程看见通道就想歇一会儿。','It’s fine on the way out. Coming back I want a rest just looking at that passage.'],
       ['能找个地方坐坐就好了。','A seat along the way would help.'],
       ['尤其带着长辈的时候，走一段就得缓缓。','Especially with older family along. It’s good to take breaks.']],
      [['有人跟我一样，宁可绕路也想少换一次车吗？','Anyone else happy to take the long way round to skip a transfer?'],
       ['我正相反。要是能早点到，走几步倒没关系。','The opposite for me. I’ll walk if it gets me there sooner.'],
       ['空手我也愿意走，行李多的时候就算了。','I’m fine walking empty-handed. With luggage, less so.']],
      [['两边的站台能挪近点就好了。','I wish the platforms were closer.'],
       ['小心挪近了反而得上下楼，腿一样累。','They might end up on different levels though. Just as tiring.'],
       ['要是能走到对面就上车，多省事。','Imagine just walking across to the next train.']]
    ],
    levels: [
      [['头回换车我只顾跟着人走，差点走反。','First time I changed here I followed the crowd and nearly went the wrong way.'],
       ['看清方向再走，跟着人走最容易绕远。','Check your direction first. Crowds lead you on detours.'],
       ['看来多停一会儿反倒快。','A quick pause might actually save time.']],
      [['手里一边拎一个包，上下楼真的费劲。','Changing levels is hard with a bag in each hand.'],
       ['所以我宁可在车上多坐会儿，少换一回。','That’s why I’d rather ride longer than switch again.']]
    ],
    crowd: [
      [['我试过早点走。起得来是一回事，天天起得来是另一回事。','I tried leaving earlier. Getting up once is one thing. Every day is another.'],
       ['早饭都挪到单位吃了。','I’ve taken to eating breakfast at work.'],
       ['我连早饭都想前一天晚上吃了。','At this rate I’ll have breakfast the night before.']],
      [['是进站那头挤，还是换车那头挤？','Is the crush on the way in or where people change trains?'],
       ['这得分开看，我就不在这里换车。','Worth separating the two. I don’t even change here.'],
       ['我最怕的还是两拨人迎面碰上。','The worst is when the two crowds meet head on.']],
      [['早上人多，约在站里见真不容易。','It’s so hard to meet anyone in a station at rush hour.'],
       ['我跟朋友说，谁先到谁就站着别动。','My rule is whoever gets there first stays put.'],
       ['说好了，两个人都以为自己先到。','Watch us both think we got there first.']],
      [['挤的时候真想多开几个口。','Wish there were more ways in when it’s crowded.'],
       ['先看看里面走不走得动吧，别把队伍挪了个地方。','Only if people can move inside. Otherwise the queue just moves.'],
       ['对，我也想一路走得顺些。','Exactly. I’d like the whole walk to be easier.']]
    ],
    train: [
      [['多开几班和把车加长，你们选哪个？','Longer trains or more trains?'],
       ['多开几班。赶不上这趟也不用急。','More trains. Less pressure if I miss one.'],
       ['我也选多开几班。','I’d take more trains too.']],
      [['我就希望上车能有地方放包。','All I want is room for my bag.'],
       ['我就希望有地方放脚。','I’d settle for room for my feet.'],
       ['好吧，我的要求看来有点高。','Fair. Maybe I’m asking too much.']],
      [['我想错开早高峰，偏偏上工的钟点又改不了。','I’d skip the rush if I could change when work starts.'],
       ['也是。大伙儿都赶着同一个点出门。','Right. We’re all due in at the same time.'],
       ['能晚一点出门我肯定愿意。','I’d happily leave later if I could.']],
      [['要有别的线能分走点人就好了。','Another line could take some of the crowd.'],
       ['说实话，要是能直达，我多站几站也行。','Honestly I’d stand a few more stops for a direct ride.'],
       ['能少换一次车，确实省心。','One less transfer does make things easier.']]
    ],
    line: [
      [['坐车能腾出手翻几页书，我就知足了。','If there’s room to turn a page, I’m happy.'],
       ['当心看入迷了坐过站。','Just don’t get lost in the book and miss your stop.'],
       ['我每次快到站都不敢翻下一页。','I won’t start a new page near my stop.']],
      [['你们喜欢坐哪一段？','Which stretch is your favorite?'],
       ['快到家那一段。','The bit right before home.'],
       ['这个答案我服气。','Hard to beat that.']]
    ],
    fare: [
      [['偶尔坐一次还行，每天来回就得算算了。','An occasional trip is fine. Twice a day adds up.'],
       ['想要张常坐常省的票。','I’d love a discount for regular riders.'],
       ['对，算一算一个月能差不少。','Yes, it could make quite a difference over a month.']],
      [['近一点的地方，我宁愿早起走过去。','For short trips I’d rather get up early and walk.'],
       ['天好的时候行，赶上下雨还是得掏钱。','In fine weather, sure. In the rain I’ll pay for the ride.'],
       ['最难省的就是这笔。','That’s the one expense I can’t seem to cut.']],
      [['要是能少花点时间，贵一点我也认了。','I’ll pay a bit more if it saves time.'],
       ['天天都坐的话，我还是得看价钱。','As a daily rider I still have to watch the cost.'],
       ['我也是，车钱得从饭钱里省。','Same. It comes out of my lunch money.']]
    ],
    road: [
      [['绕远能快点吗？','Would a detour be quicker?'],
       ['我就怕绕了一圈，最后还得回到这条路。','Knowing my luck I’d end up back on the same road.'],
       ['我也在琢磨换条路走。','I’m thinking of trying another route too.']],
      [['堵在路上最怕有人问我什么时候到。','The worst part of being stuck is being asked when I’ll arrive.'],
       ['我只答一句，已经出门了。','My only answer is “I’ve left home.”'],
       ['我家里人一听这话就知道不用等我吃饭了。','My family takes that as a sign to start dinner without me.']]
    ],
    clear: [
      [['但愿早晚都能这样。','Hope it stays like that morning and evening.'],
       ['我想再走几回看看。','I’m going to try it a few more times.']]
    ],
    near: [
      [['到那边下车就近了，可得先想办法坐上车呀。','It’s handy at the other end, if you can get on a train to begin with.'],
       ['说到底还是得看从家怎么到站。','It comes down to getting there from home.'],
       ['对，最费事的就是出门这一段。','Exactly. Getting to that first station is the hard part.']],
      [['有人也从我家这头走吗？想一起琢磨个走法。','Anyone else coming from my end of town? I’m trying to work out a route.'],
       ['把到站的时间也算上，光看车上那一段可不行。','Include the walk to the station, not just the train ride.']]
    ],
    fac: [
      [['带家里人去的话，我最在乎下车还有多远。','With family along, what matters is the walk at the other end.'],
       ['我常常头一天先走一遍，省得大家跟我一起绕。','I try it the day before so I don’t take everyone on a detour.'],
       ['这个办法好，顺便探探路。','Good idea. A little scouting trip.']],
      [['回来的时候更累，要是出来就能坐车多好。','The way back is harder. Wish I could catch a ride right outside.'],
       ['去的时候还有劲说说笑笑，回程就只想赶紧坐下。','All smiles on the way out. On the way back I just want a seat.']]
    ],
    opening: [
      [['有谁打算去看看？我想找个人一起认认路。','Anyone thinking of going? I could use some company finding the way.'],
       ['不如约在大家都认得的地方，再一起过去。','Meet somewhere familiar and head over together.']],
      [['刚开始总免不了热闹几天。','New places do draw a crowd.'],
       ['我倒想趁热闹去转转。','That’s exactly when I’d like to go.']]
    ],
    urban: [
      [['路上多些熟面孔就好了。以前买菜，走两步就能碰到个认识的。','I miss seeing familiar faces on the way to the market.'],
       ['从前的街坊也是从不认识到认识的呀。','Those old neighbors were strangers once too.'],
       ['说得也是，下回碰上新邻居我先打招呼。','You’re right. I’ll say hello next time.']],
      [['人多了，开家早点铺子怎么样？','With more people nearby, what about opening a breakfast shop?'],
       ['记得留点吃的给起得晚的人。','Save some for those who sleep in.'],
       ['开在去车站的路上，我第一个去。','Put it on the way to the station and I’ll be there.']]
    ],
    plan: [
      [['想请画线路的人也跟我们走一遍。','I’d like the planners to make the trip with us.'],
       ['最好挑大家一起出门的时辰。','Ideally when everyone’s heading out.'],
       ['对，还有回来的路也别漏了。','And don’t forget the way back.']],
      [['提个小愿望，带着孩子也走得动。','My one wish is a trip I can manage with the kids.'],
       ['同意，路熟的人走起来快，第一次来的就难说了。','Agreed. A trip you know by heart can be tricky for a newcomer.']]
    ],
    result: [
      [['当初提这件事的人看到了吗？','Hope whoever first brought this up sees the news.'],
       ['还想听听常走这条路的人怎么说。','I’d like to hear from the people who make this trip every day.']]
    ],
    daily: [
      [['我也爱听这些零碎的小事。','I love these little stories.'],
       ['比起风景，我常记得的是一路碰上的人。','The people I meet often stay with me longer than the scenery.'],
       ['有人聊几句，路也显得短了。','A little company makes the trip fly by.']],
      [['下次出门我也留心看看，一路上都有什么。','I’m going to pay more attention on my next trip.'],
       ['同一条路，换个时辰走就不一样。','Even a familiar street feels different at another hour.']],
      [['这让我想起以前每天跟同学一块儿回家。','That reminds me of going home with friends after school.'],
       ['明明已经到了，还要在路口站着聊半天。','We’d get there and stay on the corner talking for ages.'],
       ['我也干过这事。','I’ve done that too.']]
    ],
    intro: [
      [['第一次走这条路就这么走，还是试了好几种走法？','Did you find this route right away, or try a few first?'],
       ['我到现在还在琢磨自己的路。','I’m still figuring mine out.'],
       ['有别的走法也教教我。','If you find another way, let me know.']]
    ],
    move: [
      [['祝乔迁顺利！新家附近先熟悉哪条路？','Happy moving day! Which route are you learning first?'],
       ['要是我，先找买菜的地方。','I’d find a market first.'],
       ['有道理，饭总是要吃的。','Good point. I’ve got to eat.']],
      [['搬家以后，最容易走着走着回了老地方。','After moving I kept heading to my old place out of habit.'],
       ['脑子记住了，脚还没记住。','Your head knew. Your feet didn’t.']]
    ],
    job: [
      [['新地方上工顺利！认路最费心了。','Good luck at the new job! Finding the way is always the tricky bit.'],
       ['头一天宁可早一点到。','I always leave extra time on the first day.'],
       ['等我走熟了，再来聊聊。','I’ll report back once I know the way.']]
    ],
    grad: [
      [['毕业快乐！第一份工的路，我到现在还记得。','Congratulations! I still remember the trip to my first job.'],
       ['我记得最清楚的是第一回领工钱回家的路。','I remember the ride home on my first payday.'],
       ['已经开始盼那天了。','Looking forward to that day already.']]
    ],
    uni: [
      [['恭喜！头几天记得在附近转转。','Congratulations! Make time to explore around campus.'],
       ['顺手把吃饭的地方也记下来。','Make a note of where to eat too.'],
       ['这个我不会忘。','That I won’t forget.']]
    ],
    kid: [
      [['陪孩子走一遍放学的路，才知道他们一路能问多少问题。','Walk home with a child and see how many questions fit into one trip.'],
       ['我家的还要数一数路上有几棵树。','Mine counts every tree on the way.'],
       ['孩子眼里的路，跟我们看到的真不一样。','They see a whole different street.']]
    ],
    retire: [
      [['终于不用赶时间了，恭喜！','No more racing the clock. Congratulations!'],
       ['退休头一阵，我还天天醒得比以前早。','When I retired I woke up earlier than ever.'],
       ['早醒也好，正好出去散散步。','A good excuse for an early walk.']]
    ],
    better: [
      [['省下来的工夫，你打算怎么用？','What are you doing with the time you saved?'],
       ['换我就坐下来好好吃顿早饭。','I’d sit down for a proper breakfast.'],
       ['我先试试慢慢走，不用赶。','I’m going to start by walking a little slower.']],
      [['偶尔省点时间不觉得，天天走就很可观了。','A few minutes here and there really add up on a daily trip.'],
       ['能从容一点，心情也好。','Just not having to rush lifts my mood.']]
    ],
    worse: [
      [['路上耽搁了，回家连歇一会儿的时间都少了。','A longer journey leaves so little time to unwind.'],
       ['有人试过换个走法吗？','Has anyone tried another route?'],
       ['我也想听听，还有没有更快的路。','I’d love to hear of a quicker way too.']]
    ],
    first: [
      [['第一次坐的时候，我连回去的方向都要先认一遍。','On my first ride I worked out the way back before setting off.'],
       ['我家里人第一次坐，干脆拉上我陪着。','My family took me along on their first ride.'],
       ['等我熟了，也能带人走了。','Once I know it, I can show someone else.']]
    ],
    moreTrains: [
      [['加车了？我过两天挑最忙的时候试试。','More trains? I’ll try it at the busiest hour.'],
       ['我就想知道以后错过一班还得等多久。','I want to see how long the wait is if I miss one.'],
       ['有空回来讲讲。','Tell us how it goes.']],
      [['盼的是早上能松快一点。','I’m hoping for a little more room in the morning.'],
       ['晚点回家的人也盼着呢。','So are those of us who get home late.']]
    ],
    lessTrains: [
      [['那我赶车可得多留些时间了。','I’ll have to allow a little extra time then.'],
       ['我倒想先看看平常坐的那班还在不在。','I want to check my usual train first.']]
    ],
    newLine: [
      [['要不约个日子，从头坐到尾？','Anyone up for riding the whole line?'],
       ['去的时候一口气坐完，回来挑几个站下车逛逛。','Ride straight through, then explore a few stops on the way back.'],
       ['行，带点吃的就出发。','Sounds good. I’ll pack a snack.']],
      [['第一件事，看看能不能少换一次车。','First thing I’m checking is whether I can skip a transfer.'],
       ['我先看看能不能去朋友家。','I’m seeing if I can get to a friend’s place.']]
    ],
    extension: [
      [['原来的终点，往后也成了过路站。','The old end of the line is just another stop now.'],
       ['怕是还有人习惯叫它终点。','I bet some of us will still call it the terminus.'],
       ['我恐怕还得叫错几回。','I’ll probably get it wrong a few times.']]
    ],
    longer: [
      [['车厢多了，我想往车头那边走走看。','More carriages! I’ll try the front next time.'],
       ['我反而喜欢坐最后一节。','I always go for the very last one.']]
    ],
    fareUp: [
      [['来回都要算进去，得重新盘算盘算。','I’ll have to redo my sums for the round trip.'],
       ['我打算近的地方就走走。','I might start walking the shorter trips.']]
    ],
    fareDown: [
      [['常坐的人这回能省点了。','A little saving for the regulars.'],
       ['盼着能省出一顿早饭钱。','Here’s hoping it adds up to breakfast.']]
    ],
    shops: [
      [['你们赶车路上会停下来买东西吗？','Do you stop to shop on the way to a train?'],
       ['赶车不敢，回来的时候倒是愿意逛逛。','Not when I’m rushing. I’d browse on the way home.'],
       ['我怕逛着逛着忘了时间。','I could easily lose track of time.']]
    ],
    shared: [
      [['想带着大箱子去试一回，这种换法最省力。','I want to try this with luggage. So much easier to change across the platform.'],
       ['还得先看清是不是自己坐的那两趟车。','Check that it works for your two trains first.'],
       ['有道理，方向得先对上。','Good point. Got to check the direction.']]
    ],
    entrance: [
      [['从我家走哪边进站近？明早换条路看看。','Which way in is closest to home? I’ll try a different route tomorrow.'],
       ['回头也说说从哪边出来方便。','Let us know which way out is easiest too.']]
    ],
    hall: [
      [['下次换车我得仔细认认路。','I’ll have to look around next time I change here.'],
       ['我想知道最忙的时候走起来怎么样。','I’m curious what it’s like to walk through at rush hour.']]
    ],
    direct: [
      [['换车终于有条直通的路了。拖着行李也想来试试。','A direct passage at last. I’d like to try that with luggage.'],
       ['我关心的是早上两边的人一起走，会不会挤。','I wonder how it’ll work when people are going both ways in the morning.']]
    ],
    lift: [
      [['这回跟家里老人出门，能少爬些楼梯了。','That should save my older relatives a few stairs.'],
       ['推着小车的人也能省不少力气。','That’ll help anyone pushing a buggy too.']]
    ],
    takeover: [
      [['老铁路换了人来管，不知道还有多少老面孔。','New people running the railway. I wonder how many familiar faces are still around.'],
       ['我还记得头一回坐这条铁路，光顾着看窗外。','I spent my first ride on this railway looking out the window.'],
       ['哪天找张老照片给大家看看就好了。','I’d love to see some old photos.']]
    ],
    event: [
      [['去的时候不着急，我更担心散场大家一道往外走。','Getting there should be fine. I’m more worried about everyone leaving at once.'],
       ['所以我总是找个地方歇一会儿，等人少些再走。','That’s why I sit down somewhere and wait for the crowds to pass.']]
    ],
    shorter: [
      [['站少了，我得再看看自己平常走的那一段。','Fewer stops. I’d better check my usual stretch of the line.'],
       ['尤其要留意平常在哪儿换车。','Especially where you usually change trains.']]
    ],
    network: [
      [['我最想少换一次车，绕一点也行。','I’d take a detour to avoid one transfer.'],
       ['那我跟你相反，能早点到就愿意多换一次。','Other way around for me. I’ll change again if it gets me there sooner.']]
    ],
    praise: [
      [['碰到朋友来玩，终于能带他们坐车四处转转了。','I can finally show visiting friends around by train.'],
       ['你会先带他们去哪儿？','Where do you take them first?'],
       ['先去吃点东西，吃饱了再慢慢逛。','Food first, exploring later.']]
    ]
  };
  const similar = {
    station:'newst', moveNear:'move', nurseJob:'job', courierJob:'job', courierJobOld:'job',
    kid2:'kid', uniIn:'uni', metro:'first', impact:'first', routine:'daily',
    gates:'hall', renovation:'hall', access:'cover', project:'opening'
  };
  // 日常帖没有线路指标。跟着具体那件小事接话，避免给分享生活的人讲规划。
  const diaryThreads = {
    school:[
      [['明天能不能猜猜那棵树有多大年纪？','Any guesses how old that tree is?'],['找个老街坊问问，说不定小时候就见过它。','Ask a neighbor who grew up there. They might remember it.']],
      [['以前我跟同学也这样，到了家门口才想起还有一件事没说。','My friends and I always remembered one more thing just as we reached home.'],['然后为了把话说完，又送对方回去。','So you walk the other person back to finish the story.'],['再这么走下去，晚饭都要凉了。','At this rate dinner will be cold.']],
      [['那我一定提前到。','I’d get there early for sure.'],['万一人家比你还早呢？','What if they beat you to it?'],['那就当练练力气。','I’ll call it exercise then.']]
    ],
    night:[
      [['值完夜班，能赶上一口热的就好。','Nothing like a hot breakfast after a night shift.'],['辛苦了，吃完早点休息。','Get some rest after you eat.']],
      [['迎着上工的人往回走，滋味肯定不一样。','It must feel strange heading home against the morning rush.'],['夜里还在忙的人，早上总算能歇歇。','At least the night shift can finally rest.']]
    ],
    retiree:[
      [['遇到老邻居，聊起来就舍不得分开。','It’s hard to stop talking when you run into an old neighbor.'],['陈年旧事记得比昨天吃了什么还清楚。','I remember old stories better than yesterday’s lunch.']],
      [['花数清楚了吗？','Did you get a final count?'],['下回再走，怕是又开了几朵。','There’ll be new ones by the next walk.'],['那就再数一回。','I’ll count again then.']]
    ],
    walk:[
      [['猫是不是认得你了？','Maybe the cat knows you?'],['明天换条路走，看它还跟不跟。','Try another street tomorrow and see if it follows.'],['万一它也在等我呢。','What if it’s waiting for me?']],
      [['这样的路就该画下来，夏天照着走。','You should draw a map of the shady route for summer.'],['回程的树荫可不一定还在那一边。','The shade might switch sides on the way back.']]
    ],
    metro:[
      [['我喜欢挑个站名好听的地方下车。','I get off wherever I like the sound of the name.'],['我看哪儿有人拎着好吃的上车。','I watch for passengers getting on with good food.'],['这个选法我喜欢。','I like that approach.']],
      [['每天坐同一趟车，先认得脸，再认得人。','You know the faces long before you know the people on a regular train.'],['下回就能聊上几句了。','Next time you can have a chat.']],
      [['没看完那章的时候，下车会不会舍不得？','What if the chapter’s not finished when it’s time to get off?'],['我会在站外找地方坐下看完。','I find a seat outside and finish reading.']]
    ],
    street:[
      [['闻见面包香，哪还等得到回程。','Fresh bread? I couldn’t wait for the ride back.'],['我一定当场买两份。','I’d buy two on the spot.']],
      [['换个方向走，熟悉的街看起来也不一样。','Even familiar streets look different from the other end.'],['我有回差点没认出自家门口。','I nearly missed my own door once.']],
      [['我找吃饭的地方就看哪家街坊多。','I eat where the locals go.'],['挑个不忙的时候去，能跟店家聊两句。','Go off peak so you can chat with the owner.']],
      [['这样的邻居真好。','What a lovely neighbor.'],['两个人一把伞，记得都往中间靠靠。','Two under one umbrella. Stick close together!']],
      [['困的时候，脚比脑子先拐弯。','Sleepy feet turn corners before the brain catches up.'],['我倒是睡醒了也会跟错人。','I could follow the wrong person even wide awake.']],
      [['街坊连你的脚步都认得了。','Your neighbors even know your footsteps.'],['走慢一点，说不定还能碰到别的熟人。','Slow down a little and you might run into more friends.']]
    ]
  };
  const moodKey = Symbol('circleMood'), trustKey = Symbol('trustAside');
  const names = [
    ['慢慢走', 'Unhurried'], ['末班客', 'Last Train'], ['巷口小店', 'Corner Shop'],
    ['早起赶路', 'Early Start'], ['看车的人', 'Train Watcher'], ['走街串巷', 'Side Streets'],
    ['旧街新邻', 'New Neighbor'], ['红围巾', 'Red Scarf'], ['手绘地图', 'Map Sketcher'],
    ['晚归人', 'Night Owl'], ['多坐一站', 'One More Stop'], ['爱抄近路', 'Shortcut Hunter'],
    ['带本书上车', 'Riding Reader'], ['街角等你', 'Meet at the Corner'], ['旧车票', 'Old Ticket'],
    ['不赶时间', 'No Rush'], ['长椅读报', 'Morning Paper'], ['山茶花', 'Camellia'],
    ['路过的阿和', 'Passing By'], ['街市常客', 'Market Regular'], ['小满', 'Xiaoman'],
    ['看风景的', 'Window Seat'], ['数着站走', 'Counting Stops'], ['橘子汽水', 'Orange Soda']
  ];
  const colors = ['#a85d32','#237470','#4571a5','#725899','#8e5474','#4d7851','#48638d','#9a5f57'];
  function neighbor(i) {
    const nick = phrase(names[i]);
    return { nick, handle:'@street_' + (100 + i), ch:nick.charAt(0), color:colors[i % colors.length] };
  }
  // 补充另一位路人的视角，只有发帖时已有的资料才可引用。措辞取决于当时的年代。
  function aside(g, p, key, seed) {
    const m = p.meta || {}, y = year(g, p);
    if (m.trustAside)
      return m.mood > 0 ? [
        ['觉得这事值得跟他们说一声，说不定真能有回音。','Worth telling them. We might actually hear back.'],
        ['希望这次也能听到乘客的意见。','I hope they’ll listen to riders this time too.'],
        ['大伙把走的路说清楚点，给他们做个参考。','Let’s tell them the routes we take so they can use that.']
      ][(seed >>> 5) % 3] : [
        ['先别急着说要改，我想看看最后改成什么样。','I’ll be convinced when I see what actually changes.'],
        ['要我说，等下回路过再看，先别抱太大希望。','I’d wait and see next time we pass through. Not getting my hopes up.'],
        ['能有点看得见的变化，胜过说一大堆话。','I’d take one visible change over a speech.']
      ][(seed >>> 5) % 3];
    switch (key) {
      case 'cover': return m.near?.name && Number.isFinite(m.near.km) && m.near.km > 0 ?
        ['有人试过从这边走到{station}站吗？哪条街好走？','Has anyone walked to {station} from here? Which street would you take?'] :
        ['我最希望下雨天能少走点路。','I just want a shorter walk on rainy days.'];
      case 'newst': return m.lines?.length > 1 ? ['有人在这儿换过车吗？想听听怎么走。','Has anyone changed here yet? How did you find the way?'] :
        y >= 2010 ? ['我打算去拍张照，等过几年再来拍一张。','I’ll take a photo now and another in a few years.'] :
        ['想留张车票，记住这个日子。','I’d keep a ticket to remember the day.'];
      case 'near': return ['从{s}站过去不难，难在从哪儿上车。','Getting there from {s} is fine. It’s reaching a train in the first place.'];
      case 'train': return y >= 2015 ?
        ['早高峰能腾出手把手机揣回兜里，都算我赢。','If I can get my phone back in my pocket at rush hour, I call that a win.'] :
        ['人一多，我连胳膊都抬不起来。','When it’s that packed I can barely lift my arms.'];
      case 'crowd': return y >= 1965 ?
        ['我想看看闸机那边还有没有地方能让人走快点。','I wonder if there’s room for a quicker way past the gates.'] :
        ['我想看看检票口一带能不能再宽敞些。','I wonder if there could be more room at the ticket check.'];
      case 'xfer': case 'levels': return ['想带家里老人去一趟，也在打听哪条路省力。','I’m taking an older relative soon. Looking for the easiest way too.'];
      case 'road': return y < 1910 ?
        ['我赶马车路过，最怕碰上大家一道出门。','Driving a carriage through there is hardest when everyone sets out together.'] :
        ['我最怕刚绕开一处，下一条街又走不动了。','I hate dodging a jam only to get stuck on the next street.'];
      case 'fare': return ['带一家人出去，来回车钱得算好几份。','When the family goes out I’m paying for several round trips.'];
      case 'line': case 'first': return ['坐车我最喜欢靠窗，能看看外面就更好了。','I love a window seat, especially if there’s a view.'];
      case 'urban': case 'plan': case 'result': return ['过些时候还想回来看看这里的变化。','I’d like to come back in a while to see how things change.'];
      default: return null;
    }
  }
  function replies(g, p) {
    const raw = subject(p), key = own(similar,raw) ? similar[raw] : raw;
    const m = p.meta || {};
    const diary = m.circleEvent === 'daily' && Number.isInteger(m.index) && own(diaryThreads,m.family) && diaryThreads[m.family][m.index];
    const branches = diary ? [diary] : own(chat,key) ? chat[key] : chat.daily;
    const seed = postId(p), turn = p.meta?.turn;
    const slot = Number.isInteger(turn) && !p.meta?.circleEvent ? Math.abs(turn) +
      (Number.isFinite(p.ym) ? Math.floor(Math.abs(p.ym) / 2) : 0) : seed;
    const lines = branches[slot % branches.length];
    const out = [], used = new Set([p.who?.handle]), ids = new Set();
    const age = Math.max(0, Math.trunc(p.ago) || 0), likes = Math.max(0, Math.trunc(p.likes) || 0);
    function add(pair, parent, op) {
      if (!pair) return;
      const text = fill(pair,{...p.meta,station:p.meta?.near?.name});
      if (!text || out.some(r => r.text === text)) return;
      let id = hash(seed + ':' + out.length) || 1;
      while (ids.has(id)) id++;
      ids.add(id);
      let who = op && p.who;
      if (!who) {
        let i = hash('rider' + id) % names.length;
        while (used.has('@street_' + (100 + i))) i = (i + 1) % names.length;
        who = neighbor(i);
        used.add(who.handle);
      }
      const ago = Math.max(0, (parent?.ago ?? age) - id % 3);
      out.push({ id, who, text, ago, likes: Math.round(Math.sqrt(likes) * (.2 + id % 9 / 10)),
        official:false, op:!!(op && p.who), to:parent?.who?.handle || null, parentId:parent?.id ?? null });
    }
    add(lines[0], null, false);
    add(lines[1], out[0], false);
    if (lines[2] && p.who && seed % 4 !== 0) add(lines[2], out[1], true);
    if (p.meta?.trustAside || seed % 5 < 2 || likes >= 110) add(aside(g,p,key,seed), null, false);
    // 讨论热度较高时会有第二拨人参与。避免把同一来回改头换面再发一次。
    if (branches.length > 1 && likes >= 50 && ((seed >>> 4) % 5 < (likes >= 300 ? 2 : 1))) {
      const next = branches[(slot + 1) % branches.length];
      add(next[0], null, false);
      add(next[1], out[out.length-1], false);
    }
    return out;
  }
  // 跟进只说该项指标的变化。比如到访者的地铁比例提高，不能推断发帖人家门口建了站。
  const outcomes = {
    train:[
      ['最挤那一段总算松动了些，盼着能保持。','The worst stretch is a little less packed. Hope it lasts.'],
      ['还是会挤，我暂时还得给赶车多留点时间。','Still crowded. I’ll keep leaving extra time.'],
      ['上回说的那条线，现在高峰反而更挤了。','That line is even more crowded at peak times now.']
    ],
    crowd:[
      ['回来报个信，高峰时站里确实没那么挤了。','Checking back in. The station really is less crowded at peak times.'],
      ['又走了几回，赶上人多的时候还是老样子。','I’ve been through a few more times. Still much the same at rush hour.'],
      ['又来这儿说一句，站里比上回还挤。','Following up. The station is even busier than last time.']
    ],
    cover:[
      ['这片又有些街坊能走着去坐车了，替他们高兴。','More neighbors can walk to the train now. Happy for them.'],
      ['问了问街坊，能走到站的人家还是差不多。','I asked around. About as many homes are within walking distance as before.'],
      ['怎么能走到站的人家还少了？能再看看我们这儿吗？','Fewer homes within walking distance now? Could you take another look?']
    ],
    fac:[
      ['现在来这儿的人里，坐地铁的确实多了些。','Looks like a bigger share of visitors take the metro now.'],
      ['打听了一圈，来这儿坐地铁的比例没怎么变。','I asked around. About the same share of visitors still take the metro.'],
      ['来这里的人里，愿意坐地铁的那一份反倒小了。','Looks like a smaller share of visitors take the train now.']
    ],
    fare:[
      ['特意去看了看，坐十公里真能少花点了。','I checked. A ten-kilometre ride really does cost less now.'],
      ['拿十公里这趟路算了一下，车钱还是差不多。','I checked a ten-kilometre trip. The fare is much the same.'],
      ['一样坐十公里，怎么比原来还贵了？','How is the same ten-kilometre ride more expensive now?']
    ],
    other:[
      ['有起色了，过阵子我还会再来看。','Things look better. I’ll check in again.'],
      ['还没看出多大差别。','I’m not seeing much difference yet.'],
      ['这回反而更不方便了，能再看看吗？','It’s actually harder now. Could you take another look?']
    ]
  };
  const answers = {
    promise:[
      ['那我记下了，到时候咱们再来这条下面聊。','I’ll remember that. Let’s meet back here to compare notes.'],
      ['好，等有了变化，我还回来告诉大家。','All right. I’ll come back and tell everyone what changes.'],
      ['我可记性好，到时候要来问的。','I’ve got a good memory. I’ll be back to ask.'],
      ['那就说定了，我也留心看看。','It’s a deal. I’ll keep an eye on it too.']
    ],
    watch:[
      ['好，我路过时也多留意。','All right, I’ll pay closer attention too.'],
      ['那我先照旧走，有变化再来说。','I’ll stick with my usual route and check back if anything changes.'],
      ['有了消息别忘了我们呀。','Remember to keep us posted!'],
      ['这样也好，过阵子回来对照着看。','Makes sense. We can compare notes in a while.']
    ],
    thanks:[
      ['多谢听我唠叨，常走这段路才知道。','Thanks for listening. It’s something you notice making the trip often.'],
      ['看到就好，盼着能有点用。','Glad you saw it. I hope it helps.'],
      ['本来只是念叨两句，没想到真有人回。','I was just thinking aloud. Didn’t expect a reply!'],
      ['还真收到回音了，谢谢。','I’m glad to hear back. Thanks.']
    ],
    grateful:[
      ['下回有新鲜事，我还来讲。','I’ll come back with more stories.'],
      ['有人愿意听，我就愿意讲。','Happy to tell the story if someone wants to listen.'],
      ['原来你们也在看呀！','Oh, you’re reading along too!'],
      ['谢谢，有人记得这些小事真好。','Thanks. It’s nice having someone notice the little things.']
    ],
    explain:[
      ['那我再仔细看看，回头来补充。','I’ll take a closer look and report back.'],
      ['懂了，我之前只顾着自己走的这一段。','I see. I was only thinking of my part of the journey.'],
      ['这下长见识了，我还真没往这方面想。','Well, I learned something. I hadn’t thought of that.'],
      ['谢谢，下次出门我也留心一下。','Thanks. I’ll pay attention next time I go out.']
    ],
    share:[
      ['还有人也走这条路吗？我也想听听。','Anyone else making this trip? I’d like to hear too.'],
      ['走法不同，感受应该也不一样吧。','I wonder how much it depends on the route.'],
      ['看来得把我那些同路人也叫来聊聊。','I’ll have to get my fellow riders in on this.'],
      ['我平常就这么走，想听听其他人的走法。','This is my usual route. I’d like to hear how others do it.']
    ]
  };
  const details = {
    crowd:['我说的就是站里人多那一段。','It’s the crowd inside the station that bothers me.'],
    train:['我最怕的是早上挤在车厢里那段。','For me it’s the morning crush on the train.'],
    cover:['我这趟路，光从家走到车站就够费劲。','For me it’s the long walk from home to the train.'],
    near:['我这边最难的是从家里到车站。','The hardest bit is getting from my house to the train.'],
    xfer:['换乘那段路，带着东西尤其难走。','It’s the transfer walk, especially when I’m carrying things.'],
    levels:['换车要上下楼，这一段最麻烦。','It’s the change of levels that gets me.'],
    road:['对我来说是早上堵在路上的工夫。','It’s the time I spend stuck in morning traffic.'],
    fare:['等车我倒不急，天天来回的开销才是我在意的。','I can wait for a train. It’s the cost of the daily round trip that matters to me.']
  };
  function reaction(g,p,action,status) {
    const key = subject(p), tone = voiceId(p) % 4, mood = p.meta?.mood;
    if (status === 'retired') return phrase(['原来的情况已经变了，前后的事没法放在一起比了。','Things have changed too much for a fair comparison.']);
    const result = ['better','same','worse'].indexOf(status);
    if (result >= 0) {
      const target = key === 'near' ? 'fac' : key;
      const text = (own(outcomes,target) ? outcomes[target] : outcomes.other)[result];
      if (action !== 'promise') return phrase(text);
      if (!result) return phrase(text) + phrase([' 谢谢你们说到做到。',' Thanks for following through.']);
      return phrase(text) + phrase(tone % 2 ? [' 说好的事别忘了呀。',' Please don’t forget what you promised.'] :
        [' 之前说的办法还算数吗？',' Does that promise still stand?']);
    }
    if (action === 'promise' && mood < 0) return phrase(['我先听着，等有变化了再说。','I’ll reserve judgment until I see a change.']);
    if (action === 'promise' && mood > 0) return phrase(['你们这样说，我心里就踏实多了。','That’s reassuring to hear.']);
    if ((action === 'share' || action === 'explain') && own(details,key) && (action === 'share' || tone % 2))
      return phrase(details[key]);
    const group = action === 'thanks' && (p.kind === 'good' || p.kind === 'life') ? 'grateful' : action;
    const choices = own(answers,group) ? answers[group] : answers.thanks;
    return phrase(choices[(tone + (postId(p) % 2)) % choices.length]);
  }
  CM.CircleTalk = { persona, decorate, replies, reaction };
})(window.CM);
