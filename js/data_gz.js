'use strict';
// 广州场景数据。坐标单位为"格"（250 m），原点在地图左上角（东经 113.20°、北纬 23.215°）。
// 河流、道路、铁路、公园、行政区界与地名来自 OpenStreetMap（见 geo_gz.js）；
// 本文件补充游戏规则：区域开放年份、道路通车年份、地标、人口中心、历史事件与任务。人口与就业为估算，2020 年之后为模拟。
window.CM.makeGuangzhouData = function (GEO) {
  // 以真实地名定位（OSM 地名表），找不到时用备用坐标
  const PL = {};
  for (const p of (GEO && GEO.places) || []) PL[p[0]] = p;
  const GP = (GEO && GEO.proj) || { lon0: 113.2, lat0: 23.215, kx: 409.6, ky: 443 };
  // 本文件中直接写出的格坐标（地标、模拟规划道路、少数锚点与备用坐标）以扩大前的格网（北界 23.215°N）为准；
  // v2.1 地图向北扩大 16 格，载入时统一加上 OY（地理数据未扩大时为 0）
  const OY = Math.round((GP.lat0 - 23.215) * GP.ky);
  // v3.5 地图向西扩大 92 格到花都西部（原点西移），直接写出的格坐标统一加上 OX（地理数据未扩大时为 0）
  const OX = Math.round((113.2 - GP.lon0) * GP.kx);
  const at = function (name, fx, fy, dx, dy) { const p = PL[name]; return { x: (p ? p[1] : fx + OX) + (dx || 0), y: (p ? p[2] : fy + OY) + (dy || 0) }; };
  const anchor = function (label, place, r, fx, fy) { return Object.assign({ name: label, r: r }, at(place, fx, fy)); };
  const ll = function (lat, lon) { return [+((lon - GP.lon0) * GP.kx).toFixed(2), +((GP.lat0 - lat) * GP.ky).toFixed(2)]; };
  const pa = function (name, fx, fy) { const p = at(name, fx, fy); return [p.x, p.y]; };

  const OLD_YUEXIU = ['东山街道', '人民街道', '光塔街道', '六榕街道', '农林街道', '北京街道', '华乐街道', '大东街道', '大塘街道', '建设街道', '梅花村街道', '洪桥街道', '流花街道', '珠光街道', '登峰街道', '白云街道', '矿泉街道', '黄花岗街道'];
  const OLD_LIWAN = ['沙面街道', '多宝街道', '龙津街道', '金花街道', '彩虹街道', '西村街道', '华林街道', '岭南街道', '逢源街道', '昌华街道', '南源街道', '站前街道', '桥中街道'];

  const data = {
    // 城市特色（traits.js，规则见《地图设计与城市特色机制.md》）。新条目加在末尾，已触发事件按序号记录
    traits: [
      { use: 'foresight', level: 'mid', star: true, icon: 'building', label: '珠江新城提前布局', text: '金融中心动工前就通地铁，能得到开发商出资，片区也长得更快',
        id: 'gz-zjxc', at: 'ifc', ym: [2005, 12], before: 2003, r: 7, region: 'cbd', title: '广州国际金融中心动工',
        hit: '珠江新城的第一座超高层动工，早已通车的{st}站成了开发商最看重的条件。写字楼和剧院沿着地铁一路铺开。',
        miss: '珠江新城的第一座超高层动工，这里还没有地铁。岗位很快就要来了，你得赶工把线路修到这里。',
        why: '珠江新城 1993 年开始规划，进入 2000 年代后核心区才集中建设，广州国际金融中心 2005 年动工。' },
      { use: 'megaEvent', level: 'mid', star: true, icon: 'flag', label: '2010 亚运会', text: '获得主办权后拨款增加，六年内要把地铁修到亚运场馆和广州塔',
        bid: { y: 2004, m: 7, title: '广州获得 2010 年亚运会主办权', desc: '亚奥理事会在多哈确定广州为 2010 年亚运会主办城市，全市的交通建设开始提速。' }, open: [2010, 11],
        why: '2004 年 7 月 1 日，亚奥理事会确定广州主办 2010 年亚运会；亚运前广州地铁进入集中开通期。' },
      { use: 'guard', level: 'mid', label: '老城古建', guards: ['zsjnt', 'cjc', 'gxs', 'sm'], why: '中山纪念堂、陈家祠、光孝寺和沙面建筑群都是全国重点文物保护单位，老城的地铁要在附近小心绕行。' },
      { use: 'transition', level: 'light', label: '芳村：广钢外迁', region: 'fangcun',
        close: { y: 2013, m: 6, title: '广钢白鹤洞基地停产', desc: '2013 年前后，白鹤洞的广州钢铁基地停产外迁，周边开始转向住宅和商业开发。' }, replan: [{ year: 2014, region: 'fangcun', plan: 'mix' }],
        why: '广钢白鹤洞基地 2010 年代初停产外迁，旧厂区改作城市开发用地。' },
      { use: 'carLimit', level: 'light', label: '2012 年牌照调控', on: { y: 2012, m: 7, title: '广州实行中小客车指标调控', desc: '7 月起，广州新增中小客车要通过摇号或竞价取得指标。' }, why: '广州自 2012 年 7 月起实行中小客车总量调控。' },
      { use: 'crossing', label: '珠江', why: '珠江把老城与海珠分开，越江段的造价明显更高。' },
      { use: 'scenic', label: '白云山', why: '白云山风景区与火炉山森林公园不能开发。' },
      { use: 'hubMove', label: '旧白云机场', why: '2004 年 8 月新白云机场启用，旧机场关闭后改建白云新城。' },
      { use: 'finance', flavor: 'cn' },
    ],
    city: '广州',

    // 发展阶段：[截止年份（不含）, 名称]；史料截止年份（CFG.growth.histEnd）前的最后阶段为 stageLast
    stages: [[1997, '起步期（无地铁时代）'], [2005, '扩张期'], [2011, '亚运建设期']], stageLast: '网络化时期',
    // 历史发展阶段（v2.2，eras.js）：summary 中「史实」为可查证的史实，「估算」为模型设定的发展倾向；grow 为片区人口 / 就业增长权重倍数（只改变增长去向，
    // 不改变人口与岗位总量），relocate 为每月疏解比例，corridors 为片区间通勤与购物去向倍数，demand 为出行强度与距离倍数，goals 为阶段目标（本城任务）
    eras: (function () {
      const pt = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r || 3 }; };
      const OLD = pt('老城（公园前）', 23.1296, 113.2648), THW = pt('天河（体育西路）', 23.1350, 113.3210), ZJ = pt('珠江新城（花城大道）', 23.1190, 113.3240),
        HZG = pt('海珠广场', 23.1190, 113.2700), JNX = pt('江南西', 23.1010, 113.2710), PY = pt('番禺（市桥）', 22.9440, 113.3560, 4), DS = pt('大石', 23.0040, 113.3080),
        PZ = pt('琶洲', 23.1030, 113.3640), KXC = pt('科学城', 23.1660, 113.4420, 5), GZS = pt('广州南站', 22.9890, 113.2690);
      return [
        { id: 'gz-e1', from: 1990, name: '起步期（无地铁时代）', tag: '史实',
          summary: '史实：城市集中在越秀、荔湾、东山与海珠北部，1987 年六运会带动天河体育中心一带成为新区；出行以公交与自行车为主，尚无地铁。估算：就业开始向天河西扩散，老城人口增长放缓。',
          grow: { pop: { oldcity: 0.8, tianhe_w: 1.6, haizhu_n: 1.2, sanyuanli: 1.2, fangcun: 1.1 }, jobs: { oldcity: 1.0, tianhe_w: 1.8, huangpu: 1.3, kaifaqu: 1.4 } },
          demand: { decayHW: 0.9 }, corridors: [{ a: 'oldcity', b: 'tianhe_w', f: 1.15 }],
          goals: [{ id: 'gz-g1', type: 'connect', months: 48, reward: 40000, title: '老城与天河', desc: '新区在天河体育中心一带形成，老城到天河的公交十分拥挤。用地铁连接公园前与体育西路一带。', anchors: [OLD, THW] }] },
        { id: 'gz-e2', from: 1997, name: '扩张期', tag: '史实',
          summary: '史实：珠江新城 1993 年起规划开发，广州东站 1996 年建成，2000 年番禺撤市设区。估算：岗位继续向天河集中，海珠中南部、天河东与天河北成为主要的新增居住地，跨江通勤增加。',
          grow: { pop: { haizhu_s: 1.4, tianhe_e: 1.4, tianhe_n: 1.3, oldcity: 0.7 }, jobs: { tianhe_w: 1.8, cbd: 1.6, tianhe_e: 1.3, oldcity: 0.8 } },
          relocate: { jobs: { oldcity: 0.0006 } },
          corridors: [{ a: 'oldcity', b: 'tianhe_w', f: 1.2 }, { a: 'haizhu_n', b: 'oldcity', f: 1.12 }, { a: 'haizhu_s', b: 'tianhe_w', f: 1.12 }],
          goals: [{ id: 'gz-g2', type: 'connect', months: 48, reward: 40000, title: '跨江通勤', desc: '海珠的居民每天过江到老城与天河上班。用地铁连接海珠广场、江南西与公园前一带。', anchors: [HZG, JNX, OLD] }] },
        { id: 'gz-e3', from: 2005, name: '亚运建设期', tag: '史实',
          summary: '史实：2004 年新白云机场启用、大学城投入使用，2010 年 1 月广州南站启用、11 月举办亚运会，珠江新城中轴线成形。估算：中央商务区快速成长，番禺北部成为大型居住区，老城开始疏解。',
          grow: { pop: { panyu_n: 1.6, panyu_e: 1.3, haizhu_s: 1.3, baiyun_n: 1.3, tonghe: 1.2, huadu: 1.3, huadong: 1.3, oldcity: 0.6 }, jobs: { cbd: 2.4, tianhe_w: 1.4, pazhou: 1.6, unicity: 1.5, luogang: 1.5, huadong: 1.4, oldcity: 0.8 } },
          relocate: { jobs: { oldcity: 0.001 }, pop: { oldcity: 0.0005 } },
          demand: { sc: 1.08, decayHW: 1.1, hub: 1.1 },
          corridors: [{ a: 'cbd', b: 'panyu_n', f: 1.25 }, { a: 'cbd', b: 'oldcity', f: 1.2 }, { a: 'unicity', b: 'tianhe_w', f: 1.2 }],
          goals: [{ id: 'gz-g3', type: 'connect', months: 48, reward: 45000, title: '新旧中心联系', desc: '珠江新城成为新的中央商务区，与老城之间的商务往来频繁。用地铁连接公园前与珠江新城。', anchors: [OLD, ZJ] },
            { id: 'gz-g4', type: 'connect', months: 48, reward: 45000, title: '番禺北上通勤', desc: '番禺北部的大型社区每天有大量居民到天河上班。用地铁连接市桥、大石与珠江新城。', anchors: [PY, DS, ZJ] }] },
        { id: 'gz-e4', from: 2011, name: '网络化时期', tag: '史实',
          summary: '史实：亚运会后广州南站与高铁带动番禺发展，琶洲会展片区与科学城持续成长。估算：就业从珠江新城向琶洲、科学城等副中心扩散，外围居住区的长距离通勤增加。',
          grow: { pop: { panyu_n: 1.4, baiyun_n: 1.3, longdong: 1.2, tianhe_ne: 1.2, huangpu: 1.2, huadu: 1.3, renhe: 1.2, zskc: 1.5, oldcity: 0.6 }, jobs: { cbd: 1.6, pazhou: 2.0, luogang: 1.8, panyu_n: 1.3, zskc: 1.6, yonghe: 1.3, oldcity: 0.8 } },
          relocate: { jobs: { oldcity: 0.0008 } },
          demand: { sh: 1.05, lz: 1.08, decayHW: 1.15 },
          corridors: [{ a: 'cbd', b: 'panyu_n', f: 1.3 }, { a: 'pazhou', b: 'cbd', f: 1.2 }, { a: 'luogang', b: 'tianhe_w', f: 1.2 }, { a: 'oldcity', b: 'baiyun_n', f: 1.1 }],
          goals: [{ id: 'gz-g5', type: 'connect', months: 48, reward: 45000, title: '琶洲与珠江新城', desc: '琶洲成为会展与互联网企业聚集地，与珠江新城之间通勤频繁。用地铁连接琶洲与珠江新城。', anchors: [PZ, ZJ] },
            { id: 'gz-g6', type: 'connect', months: 48, reward: 50000, title: '科学城通勤', desc: '科学城的岗位快速增长，但距离中心较远。用地铁连接科学城与天河。', anchors: [KXC, THW] },
            { id: 'gz-g7', type: 'connect', months: 36, reward: 40000, title: '南站枢纽接驳', desc: '高铁旅客从广州南站进入市区。用地铁连接广州南站与珠江新城。', anchors: [GZS, ZJ] }] },
        { id: 'gz-e5', from: 2021, name: '模拟未来', tag: '模拟',
          summary: '模拟：此后的发展按模型推演，不代表真实历史。估算：就业继续向科学城、番禺与琶洲等副中心扩散，老城保持稳定。',
          grow: { pop: { panyu_e: 1.4, foshan: 1.3, baiyun_w: 1.2, zskc: 1.4, oldcity: 0.7 }, jobs: { luogang: 1.5, panyu_n: 1.4, pazhou: 1.3, cbd: 1.2, zskc: 1.4, oldcity: 0.7 } },
          relocate: { jobs: { oldcity: 0.0005 } },
          demand: { lz: 1.1, decayHW: 1.15 },
          corridors: [{ a: 'cbd', b: 'luogang', f: 1.2 }, { a: 'panyu_n', b: 'cbd', f: 1.3 }] },
      ];
    })(),
    // 开局简报：开局时这座城市的交通格局（新开存档时显示）
    briefing: {
      lead: '1990 年的广州还没有地铁。城市集中在珠江北岸的老城与刚刚起步的天河，公交与自行车是主要的出行方式，过江依靠几座大桥和轮渡。',
      modes: [['metro', '地铁', '尚无地铁，你将规划这座城市的第一条线路。'], ['bus', '公交与自行车', '公交线路拥挤，自行车是通勤主力，高峰时老城道路拥堵。'], ['bridge', '过江', '珠江上只有海珠桥、人民桥、广州大桥等少数桥梁与轮渡，珠江隧道 1993 年才通车。'], ['rail', '铁路', '广州站与天河站承担对外铁路交通。列车本身不参与模拟，但火车站会产生市内接驳出行，地面铁路会阻隔步行。']],
    },
    // 数据来源与真实性说明（日期页）：[标签, 样式, 说明]
    dataNote: [
      ['真实地理', 'hist', '珠江水系与湖泊、道路与桥梁、铁路、公园与山林、行政区（街道）边界、地名与地标场地均来自 OpenStreetMap（© OpenStreetMap 贡献者，ODbL），按 250 m 网格投影。'],
      ['史实参考', 'hist', '主要道路与桥梁的通车年份、地标落成年份、区域开发年份、历史参考任务（参考广州地铁各线开通年份）。未列出年份的道路随所在区域开放出现。'],
      ['估算', 'est', '1990 年人口与就业分布、1990–2020 年人口增长曲线、出行率、时间价值、汽车拥有水平、造价与运营费用。'],
      ['模拟', 'sim', '2020 年之后的人口增长、新道路与区域开发、居民出行选择、道路拥堵、客流与财政结果。'],
      ['', '', '本游戏仅模拟汽车与地铁等已约定内容，不包含完整现实交通系统，模拟结果不得作为真实广州交通规划预测。'],
    ],
    taskNote: '历史参考任务参考广州地铁的实际发展时间，但不要求按真实线路走向建设，只需满足目标描述。',
    // 城市策略难题（v2.3，可选挑战）：针对本城地理与年代的规划取舍；锚点为 [地名, 半径（格）]，预算 = 直线地下线粗估 × budgetX
    scenarios: [
      { id: 'gz-sc1', theme: '广州：老城与天河双中心', title: '用有限预算串起老城与天河', type: 'budgetConnect', from: [1992, 1], to: [2005, 12], months: 60, rewardMonths: 3, budgetX: 1.15,
        anchors: [['公园前', 3], ['体育西路', 3]],
        desc: '老城与天河之间是全城最繁忙的走廊，两头街巷狭窄、建筑密集，拆迁和地下施工都贵。预算只比一条笔直的地下线多一点，要在走向、站数和形式之间取舍。',
        tips: ['走向尽量直，少绕行就少花钱', '站点只放在客流最大的地方，少而精', '天河东侧的空地可以考虑高架'] },
      { id: 'gz-sc2', theme: '广州：珠江与番禺新区', title: '过江进番禺', type: 'budgetConnect', from: [2000, 1], to: [2014, 12], months: 60, rewardMonths: 3, budgetX: 1.25,
        anchors: [['客村', 3], ['市桥', 4]],
        desc: '番禺是广州最大的居住新区，与市区之间隔着珠江的几条水道，每过一次江都要多花一笔。怎么过江、过几次，决定了这条线贵不贵。',
        tips: ['先找出最窄的江面', '过江可以用桥（高架），通常比隧道便宜', '番禺人少的路段先少设站，以后再插站'] },
    ],
    // 旧白云机场（v2.2 补齐）：机场路与白云大道南之间、三元里以北到黄石路一带；3380 m 跑道按北偏东走向近似（OSM 已无旧机场数据，位置为近似）
    airport: { name: '旧白云机场', closeYear: 2004, buildable: 'underground', runway: [ll(23.1680, 113.2610), ll(23.1975, 113.2735)] },
    // 新白云机场跑道（v2.9，OSM 坐标）：东西两条 2004 年 8 月启用；第三跑道（东侧）2015 年 2 月、第四跑道（西侧）2025 年 1 月、第五跑道 2025 年 10 月启用（史实）
    runways: [
      { a: ll(23.4084555, 113.2919923), b: ll(23.3768913, 113.2834873), from: 2004.6 },
      { a: ll(23.4089500, 113.3143241), b: ll(23.3756648, 113.3053576), from: 2004.6 },
      { a: ll(23.4028373, 113.3167330), b: ll(23.3694573, 113.3077131), from: 2015.1 },
      { a: ll(23.3806484, 113.2752764), b: ll(23.4105235, 113.2833445), from: 2025.05 },
      { a: ll(23.3547931, 113.3192126), b: ll(23.3864914, 113.3277609), from: 2025.8 },
    ],

    // 区域：按街道（OSM 行政区界）组合；district 为街道缺失时按所属区归入。open 为参考开放年份（null 表示不开放建设）
    regions: [
      { id: 'bys', name: '白云山风景区', geo: { reserve: '白云山风景名胜区' }, open: null, scenic: true, relief: 380 },   // relief：三维山体的最高高度（米），0 为平地
      { id: 'hls', name: '火炉山森林公园', geo: { park: '火炉山森林公园' }, open: null, scenic: true, relief: 320 },
      { id: 'airport', name: '旧白云机场（白云新城）', poly: [[[23.2040, 113.2555], [23.2040, 113.2790], [23.1985, 113.2805], [23.1813, 113.2730], [23.1727, 113.2690], [23.1640, 113.2662], [23.1640, 113.2575], [23.1700, 113.2550], [23.1890, 113.2553]].map(function (p) { return ll(p[0], p[1]); })], streets: ['云城街道'], open: 2004, plan: 'newtown', pop: 8.95e6, note: '2004 年新白云机场启用后旧机场关闭（史实）；机场运营期间范围内也可以地下设站与地下穿越（v2.2）' },
      { id: 'oldcity', name: '老城区（越秀·荔湾·东山）', streets: OLD_YUEXIU.concat(OLD_LIWAN), district: ['越秀区'], open: 1990, plan: 'oldmix' },
      { id: 'cbd', name: '珠江新城', streets: ['冼村街道', '猎德街道'], open: 1993, plan: 'cbd', pop: 4.75e6, note: '1993 年起规划开发（史实）' },
      { id: 'tianhe_w', name: '天河西（体育中心·石牌·沙河）', streets: ['天河南街道', '林和街道', '石牌街道', '沙河街道'], open: 1990, plan: 'mix', growK: [1.2, 1] },
      { id: 'sanyuanli', name: '白云南（三元里·新市）', streets: ['三元里街道', '棠景街道', '新市街道', '景泰街道', '同德街道'], open: 1990, plan: 'res', growK: [1.3, 1] },
      { id: 'fangcun', name: '芳村', streets: ['石围塘街道', '东漖街道', '茶滘街道', '海龙街道', '中南街道', '东沙街道', '白鹤洞街道', '冲口街道', '花地街道'], district: ['荔湾区'], open: 1990, plan: 'resind' },
      { id: 'haizhu_n', name: '海珠北（河南）', streets: ['南华西街道', '海幢街道', '滨江街道', '素社街道', '江南中街道', '沙园街道', '龙凤街道', '昌岗街道', '新港街道', '南石头街道', '凤阳街道', '江海街道', '赤岗街道'], open: 1990, plan: 'res' },
      { id: 'huangpu', name: '黄埔（鱼珠·大沙地）', streets: ['黄埔街道', '鱼珠街道', '红山街道', '文冲街道', '大沙街道', '穗东街道'], district: ['黄埔区'], open: 1995, plan: 'port' },
      { id: 'changzhou', name: '长洲岛', streets: ['长洲街道'], open: 1995, plan: 'res' },
      { id: 'kaifaqu', name: '广州开发区（西区）', streets: ['夏港街道', '云埔街道'], open: 1995, plan: 'ind' },
      { id: 'tianhe_e', name: '天河东（员村·车陂·东圃）', streets: ['员村街道', '天园街道', '车陂街道', '前进街道', '黄村街道'], district: ['天河区'], open: 1993, plan: 'mix', growK: [1.3, 1], pop: 4.75e6 },
      { id: 'haizhu_s', name: '海珠中南部', streets: ['瑞宝街道', '南洲街道', '华洲街道'], district: ['海珠区'], open: 1995, plan: 'res', pop: 4.95e6 },
      { id: 'tianhe_n', name: '天河北（沙东·五山·长兴）', streets: ['兴华街道', '沙东街道', '五山街道', '长兴街道'], open: 1995, plan: 'res', growK: [1.3, 1], pop: 4.95e6 },
      { id: 'baiyun_n', name: '白云北（黄石·永平·嘉禾）', streets: ['黄石街道', '永平街道', '松洲街道', '鹤龙街道', '嘉禾街道'], district: ['白云区'], open: 2000, plan: 'res', growK: [1.2, 1], pop: 6.25e6 },
      { id: 'baiyun_w', name: '白云西（石井·金沙）', streets: ['石井街道', '金沙街道', '石门街道', '白云湖街道'], open: 2000, plan: 'resind', pop: 6.25e6 },
      { id: 'tonghe', name: '同和·京溪', streets: ['同和街道', '京溪街道'], open: 2000, plan: 'res', pop: 6.65e6 },
      { id: 'panyu_n', name: '番禺（洛溪·大石·市桥）', streets: ['洛浦街道', '大石街道', '钟村街道', '石壁街道', '南村镇'], district: ['番禺区'], open: 2000, plan: 'res', growK: [0.55, 1], pop: 6.25e6, note: '2000 年番禺撤市设区（史实）' },
      { id: 'pazhou', name: '琶洲', streets: ['琶洲街道'], open: 2003, plan: 'expo', pop: 8.0e6, note: '2003 年琶洲会展中心启用（史实）' },
      { id: 'guanzhou', name: '官洲·生物岛', streets: ['官洲街道'], open: 2003, plan: 'mix', pop: 7.75e6 },
      { id: 'longdong', name: '龙洞·元岗', streets: ['龙洞街道', '元岗街道'], open: 2003, plan: 'res', growK: [1.5, 1], pop: 7.75e6 },
      { id: 'tianhe_ne', name: '天河东北（棠下·珠村·新塘）', streets: ['棠下街道', '凤凰街道', '新塘街道', '珠吉街道'], open: 2003, plan: 'mix', growK: [1.8, 1.2], pop: 7.75e6 },
      { id: 'unicity', name: '广州大学城（小谷围岛）', streets: ['小谷围街道'], open: 2004, plan: 'campus', pop: 8.85e6, note: '2004 年大学城启用（史实）' },
      { id: 'luogang', name: '萝岗·科学城', streets: ['联和街道', '萝岗街道', '长岭街道'], open: 2005, plan: 'ind', pop: 8.45e6 },
      { id: 'foshan', name: '佛山（南海·顺德·禅城·三水）', streets: ['大沥镇', '桂城街道', '里水镇', '陈村镇'], district: ['南海区', '顺德区', '禅城区', '三水区'], open: null, empty: true, passOnly: true, lockNote: '佛山市（同一存档）：画面里直接建设，镜头移过去自动切换到佛山', note: '2010 年广佛线开通，广佛同城（史实）' },
      { id: 'panyu_e', name: '番禺东（新造·化龙）', streets: ['新造镇', '化龙镇', '石楼镇', '石碁镇'], open: 2010, plan: 'res', growK: [0.7, 1], pop: 9.95e6 },
      // v2.9 地图向北、向东扩大：新片区只用完全落在新增范围内的街道；跨接缝的太和、江高、龙归、大源等仍按白云区归入白云北，原有范围内每一格的归属不变
      { id: 'newair', name: '新白云机场', poly: [[23.4317, 113.2690], [23.4317, 113.3230], [23.3930, 113.3330], [23.3500, 113.3250], [23.3500, 113.3050], [23.3700, 113.2780], [23.3760, 113.2690]].map(function (p) { return ll(p[0], p[1]); }), open: null, hub: true, empty: true, lockNote: '民用机场照常运营，用地不开发', note: '2004 年 8 月启用（史实）；重要交通枢纽：范围内可以地下设站与地下穿越' },
      { id: 'huadu', name: '花都城区（新华·新雅·花城）', streets: ['新华街道', '新雅街道', '花城街道'], open: 2000, plan: 'mix', growK: [2.2, 1.5], pop: 6.55e6, note: '2000 年花都撤市设区（史实）' },
      { id: 'huadong', name: '花东·花山（空港）', streets: ['花东镇', '花山镇'], open: 2004, plan: 'resind', growK: [1.5, 1], pop: 7.8e6, note: '2004 年新白云机场启用，周边建设空港经济区（史实）' },
      { id: 'renhe', name: '人和·钟落潭', streets: ['人和镇', '钟落潭镇'], open: 2005, plan: 'res', pop: 8.1e6 },
      { id: 'zskc', name: '中新广州知识城', streets: ['九佛街道', '龙湖街道'], open: 2010, plan: 'newtown', pop: 9.95e6, note: '2010 年 6 月知识城起步区奠基（史实）' },
      { id: 'yonghe', name: '永和·新龙', streets: ['永和街道', '新龙镇'], open: 2000, plan: 'ind', pop: 6.55e6 },
      { id: 'zengcheng', name: '增城西（新塘·永宁）', streets: ['新塘镇', '永宁街道', '中新镇'], open: 2014, plan: 'resind', growK: [3, 2], pop: 11.3e6, note: '2014 年增城撤市设区（史实）' },
      { id: 'dongguan', name: '东莞（麻涌·沙田）', streets: ['麻涌镇', '沙田镇'], open: null, empty: true, passOnly: true, foreign: true, lockNote: '东莞市，不在本图开放范围：线路可以穿过，不能设站' },
      // 广州图向南扩大 76 格、向西扩大 92 格，新增南沙北部、番禺南部与花都西部。
      // 沙湾、桥南仍按番禺区归入番禺，石楼、石碁仍归番禺东
      { id: 'nansha', name: '南沙（黄阁·南沙街·横沥）', streets: ['南沙街道', '黄阁镇', '横沥镇', '珠江街道', '港湾街道'], open: 2005, plan: 'newtown', pop: 8.9e6, note: '1993 年设南沙经济技术开发区，2005 年 4 月设南沙区，2012 年国务院批复南沙新区（史实）' },
      { id: 'dongchong', name: '东涌·大岗·榄核', streets: ['东涌镇', '大岗镇', '榄核镇'], open: 2012, plan: 'res', pop: 11.0e6, note: '原属番禺，2012 年划归南沙区（史实）' },
      { id: 'huadu_w', name: '花都西部（炭步·赤坭·狮岭·秀全）', streets: ['炭步镇', '赤坭镇', '狮岭镇', '秀全街道'], open: 2000, plan: 'resind', pop: 6.55e6, note: '2000 年花都撤市设区（史实）；狮岭的皮具、炭步与赤坭的工业园是花都西部的就业中心' },
      { id: 'zhongshan', name: '中山（黄圃·东凤）', streets: ['黄圃镇', '东凤镇'], open: null, empty: true, passOnly: true, foreign: true, lockNote: '中山市，不在本图开放范围：线路可以穿过，不能设站' },
      { id: 'jiangmen', name: '江门（鹤山·蓬江）', district: ['鹤山市', '蓬江区'], open: null, empty: true, passOnly: true, foreign: true, lockNote: '江门市，不在本图开放范围：线路可以穿过，不能设站' },
    ],
    defaultRegion: { id: 'outer', name: '外围地区', open: 2015, plan: 'res', pop: 12.25e6 },
    // 片区设施（商业中心、区域医院、文体公园）出现门槛的人口基准：保持扩图前 2020 年的全图人口，原有片区不因 v2.9 扩图推迟出现（见 facility.js）；
    // v3.1 平衡抬高人口曲线后按 2020 年的比例（约 1.28 倍）同步放大，片区设施出现的时机不变
    facPopRef: 11.7e6,

    plans: {
      oldmix: { RES: 0.5, MIX: 0.35, COM: 0.1, INST: 0.05 },
      cbd: { COM: 0.7, MIX: 0.2, RES: 0.1 },
      mix: { RES: 0.45, MIX: 0.25, COM: 0.1, INST: 0.12, IND: 0.08 },
      res: { RES: 0.7, MIX: 0.15, COM: 0.05, INST: 0.05, IND: 0.05 },
      resind: { RES: 0.45, IND: 0.35, MIX: 0.1, COM: 0.05, INST: 0.05 },
      port: { IND: 0.45, RES: 0.35, MIX: 0.15, COM: 0.05 },
      ind: { IND: 0.6, RES: 0.25, MIX: 0.1, COM: 0.05 },
      campus: { INST: 0.6, RES: 0.25, MIX: 0.1, COM: 0.05 },
      expo: { COM: 0.45, MIX: 0.25, RES: 0.3 },
      newtown: { RES: 0.45, MIX: 0.3, COM: 0.2, INST: 0.05 },
    },

    // 1990 年人口与就业中心（估算，人/km²），以真实地名定位
    centers: [
      Object.assign(at('北京路', 26.6, 41.4), { pop: 52000, jobs: 48000, r: 3.0 }),
      Object.assign(at('陈家祠', 17.0, 38.2, 1.5, 2.5), { pop: 46000, jobs: 16000, r: 2.4 }),
      Object.assign(at('东山口', 36.9, 39.2), { pop: 30000, jobs: 16000, r: 2.2 }),
      Object.assign(at('流花', 21.2, 32.2, 0, -2.5), { pop: 22000, jobs: 24000, r: 1.4 }),
      Object.assign(at('江南西', 28.1, 51.0), { pop: 36000, jobs: 13000, r: 2.8 }),
      Object.assign(at('客村', 44.4, 52.3), { pop: 12000, jobs: 8000, r: 1.8 }),
      Object.assign(at('体育西路', 47.6, 36.0), { pop: 10000, jobs: 14000, r: 2.0 }),
      Object.assign(at('石牌桥', 51.8, 35.1), { pop: 13000, jobs: 9000, r: 1.8 }),
      Object.assign(at('三元里', 22.3, 23.8), { pop: 12000, jobs: 5000, r: 2.0 }),
      Object.assign(at('芳村', 13.2, 51.6), { pop: 12000, jobs: 9000, r: 2.2 }),
      Object.assign(at('鱼珠', 92.9, 49.7, 4, -1), { pop: 9000, jobs: 11000, r: 2.4 }),
      { x: 110.6 + OX, y: 51.0 + OY, pop: 3000, jobs: 9000, r: 2.4 },
      Object.assign(at('员村', 64.8, 43.1), { pop: 6000, jobs: 9000, r: 1.5 }),
      { x: 38.3 + OX, y: 27.6 + OY, pop: 9000, jobs: 4000, r: 1.5 },
      Object.assign(at('中大', 36.0, 53.3), { pop: 9000, jobs: 7000, r: 1.2 }),
      Object.assign(at('长洲', 91.5, 60.5), { pop: 3000, jobs: 1500, r: 1.0 }),
      // v2.1 扩大范围：番禺县城市桥、钟村与白云北部嘉禾一带（1990 年估算）
      Object.assign((function () { const p = ll(22.945, 113.365); return { x: p[0], y: p[1] }; })(), { pop: 16000, jobs: 9000, r: 1.4 }),   // 市桥
      Object.assign((function () { const p = ll(22.990, 113.310); return { x: p[0], y: p[1] }; })(), { pop: 5000, jobs: 3000, r: 1.4 }),    // 钟村、大石南
      Object.assign((function () { const p = ll(23.240, 113.285); return { x: p[0], y: p[1] }; })(), { pop: 4000, jobs: 2500, r: 1.6 }),    // 嘉禾、均禾
      // v2.9 扩大范围：花县县城与白云北部、黄埔北部的镇（1990 年估算）
      Object.assign((function () { const p = ll(23.392, 113.214); return { x: p[0], y: p[1] }; })(), { pop: 14000, jobs: 8000, r: 1.5 }),   // 花县县城（新华）
      Object.assign((function () { const p = ll(23.2933, 113.2293); return { x: p[0], y: p[1] }; })(), { pop: 5000, jobs: 3000, r: 1.0 }),  // 江高
      Object.assign((function () { const p = ll(23.2948, 113.3503); return { x: p[0], y: p[1] }; })(), { pop: 4000, jobs: 2000, r: 1.0 }),  // 太和
      Object.assign((function () { const p = ll(23.3371, 113.2930); return { x: p[0], y: p[1] }; })(), { pop: 4000, jobs: 2000, r: 0.9 }),  // 人和
      Object.assign((function () { const p = ll(23.3877, 113.3990); return { x: p[0], y: p[1] }; })(), { pop: 3000, jobs: 1500, r: 0.9 }),  // 钟落潭
      Object.assign((function () { const p = ll(23.3512, 113.3630); return { x: p[0], y: p[1] }; })(), { pop: 2500, jobs: 1200, r: 0.7 }),  // 竹料
      Object.assign((function () { const p = ll(23.2800, 113.3145); return { x: p[0], y: p[1] }; })(), { pop: 3000, jobs: 1500, r: 0.8 }),  // 龙归
      Object.assign((function () { const p = ll(23.1950, 113.5605); return { x: p[0], y: p[1] }; })(), { pop: 2000, jobs: 2500, r: 0.9 }),  // 永和
      Object.assign((function () { const p = ll(23.2822, 113.5682); return { x: p[0], y: p[1] }; })(), { pop: 2000, jobs: 1000, r: 0.8 }),  // 镇龙
      // v3.5 向南扩大：番禺南部与南沙的镇（1990 年估算，位置取 OSM 镇街地名）
      Object.assign((function () { const p = ll(22.9109, 113.3409); return { x: p[0], y: p[1] }; })(), { pop: 5000, jobs: 3000, r: 0.9 }),  // 沙湾
      Object.assign((function () { const p = ll(22.8866, 113.4494); return { x: p[0], y: p[1] }; })(), { pop: 3500, jobs: 2000, r: 0.9 }),  // 东涌
      Object.assign((function () { const p = ll(22.8076, 113.3932); return { x: p[0], y: p[1] }; })(), { pop: 3000, jobs: 1800, r: 0.8 }),  // 大岗
      Object.assign((function () { const p = ll(22.8414, 113.3376); return { x: p[0], y: p[1] }; })(), { pop: 2500, jobs: 1200, r: 0.8 }),  // 榄核
      Object.assign((function () { const p = ll(22.8243, 113.5101); return { x: p[0], y: p[1] }; })(), { pop: 2500, jobs: 2000, r: 0.8 }),  // 黄阁
      Object.assign((function () { const p = ll(22.8026, 113.5615); return { x: p[0], y: p[1] }; })(), { pop: 2500, jobs: 2000, r: 0.8 }),  // 南沙街
      // v3.5 向西扩大：花都西部的镇（1990 年估算）
      Object.assign((function () { const p = ll(23.3354, 113.1155); return { x: p[0], y: p[1] }; })(), { pop: 3000, jobs: 1500, r: 0.8 }),  // 炭步
      Object.assign((function () { const p = ll(23.3872, 113.0783); return { x: p[0], y: p[1] }; })(), { pop: 2500, jobs: 1500, r: 0.8 }),  // 赤坭
    ],
    rural: { pop: 700, jobs: 120 },

    // 道路通车年份（参考）：按名称匹配 OSM 道路；未列出的道路随所在区域开放（老城区视为 1990 年前已有）
    // 铁路通车年份（线路名或前缀 → 年份，或 [通车, 停运]）：开局后才通车或停运的线路，按公开通车时间整理
    railYears: { '广州东环城际线': 2024, '广惠城际线': 2017, '京广高速线': 2009, '荔南联络线': 2009, '贵广客专线': 2014, '南广线': 2014, '江荔联络线': 2018, '广珠城际线': 2011, '广清城际线': 2020, '花广联络线': 2020, '广肇城际线': 2016, '广深港高速线': 2011, '广南联络线': 2010, '广湛高速线': 2027,
      '南沙港线': 2021, '广州地铁18号线': 2021, '广州地铁22号线': 2022, '穗深城际线': 2019 },   // v3.5：南沙港铁路 2021 年 6 月通车；18、22 号线在 OSM 里标作普通铁路，2021 年 9 月、2022 年 3 月开通；穗深城际 2019 年 12 月通车
    roadYears: {
      '内环路': 2000, '广园快速路': 1997, '华南快速干线': 1999, '华南快速路': 1999, '新光快速路': 2006, '南沙港快速路': 2004, '广州大道': 1990,
      '广州环城高速公路': 1999, '北二环高速公路': 2002, '广深高速公路': 1997, '广佛高速公路': 1989, '机场高速公路': 2002, '广州机场高速公路': 2002,
      '东风路': 1990, '环市路': 1990, '中山大道': 1990, '黄埔大道': 1990, '天河北路': 1993, '天河路': 1990, '新港路': 1990, '科韵路': 2000, '临江大道': 2010,
      '花城大道': 2003, '金穗路': 2000, '冼村路': 1998, '猎德大道': 2008, '华夏路': 2003, '珠江大道': 2004, '江海大道': 2006, '海珠涌隧道': 2010,
      '黄埔大道东': 1993, '开创大道': 1999, '开发大道': 1995, '广汕公路': 1990, '增槎路': 1990, '白云大道': 2006, '云城东路': 2006, '云城西路': 2006, '齐富路': 2006,
      '龙洞路': 2003, '金沙洲大桥': 2005, '芳村大道': 1990, '花地大道': 2000, '鹤洞路': 1998, '东晓南路': 1995, '南洲路': 1998, '新滘路': 1998, '艺苑路': 1998,
      '大学城外环西路': 2004, '大学城外环东路': 2004, '大学城中环西路': 2004, '大学城中环东路': 2004, '番禺大道': 2001, '迎宾路': 1995, '兴南大道': 2006,
      '南沙港快速': 2004, '莞佛高速': 2019,   // v3.5 向南扩大：OSM 里南沙港快速路写作「南沙港快速」；莞佛高速的南沙大桥（原虎门二桥）2019 年 4 月通车
    },
    // 桥梁与隧道通车年份（名称包含即匹配）；未列出的跨江桥梁默认 2000 年
    bridgeYears: {
      '海珠桥': 1933, '人民桥': 1967, '珠江大桥': 1960, '广州大桥': 1985, '海印桥': 1988, '洛溪大桥': 1988, '江湾大桥': 1998, '解放大桥': 1998, '鹤洞大桥': 1998,
      '华南大桥': 1998, '丫髻沙大桥': 2000, '琶洲大桥': 2006, '猎德大桥': 2009, '新光大桥': 2006, '黄埔大桥': 2008, '珠江隧道': 1993, '洲头咀隧道': 2015,
      '生物岛隧道': 2011, '大学城隧道': 2004, '东圃大桥': 1998, '番禺大桥': 1998, '鹤洞': 1998, '新造大桥': 2004, '仑头—生物岛大桥': 2011, '仑头大桥': 2011,
      '金沙洲大桥': 2005, '同德围': 2016, '海心桥': 2021, '车陂隧道': 2018, '沥滘大桥': 2013, '东沙大桥': 2005, '广州环城高速': 1999,
    },
    bridgeDefaultYear: 2000,
    // 模拟规划道路（未来）
    simRoads: [
      { n: '海珠湾隧道（模拟规划）', c: 3, y: 2027, p: [[58, 43], [58.5, 52]] },
      { n: '番禺中部快线（模拟规划）', c: 4, y: 2032, p: [[14, 84], [45.6, 84], [70, 84], [110, 84]] },
    ],

    // 历史建筑与重要地标（受保护，不得拆除）。x,y 为场地中心（格），w/d 为场地宽与深（米），rot 为朝向（度），h 为高度（米）
    // 代表性的渡轮航线：两端都是地图上标注的码头（v2.9）
    bgViz: { ferries: [
      // 端点按经纬度写（v2.9 地图向北扩大后格坐标会变）
      { name: '珠江轮渡（天字码头—中大）', piers: ['天字码头', '中大码头'], n: 2, color: '#f4f1e8', pts: [ll(23.117483, 113.270190), ll(23.106084, 113.297705)] },
      { name: '珠江轮渡（西堤—洲头咀）', piers: ['西堤码头', '洲头咀码头'], n: 2, color: '#f4f1e8', pts: [ll(23.110146, 113.248120), ll(23.100688, 113.243262)] },
    ] },
    landmarks: [
      { id: 'zsjnt', name: '中山纪念堂', x: 24.30, y: 35.15, w: 300, d: 270, year: 1931, kind: 'hall' },
      { id: 'zhl', name: '镇海楼', x: 24.69, y: 32.96, w: 70, d: 50, year: 1380, kind: 'tower' },
      { id: 'cjc', name: '陈家祠', x: 16.44, y: 37.73, w: 127, d: 123, year: 1894, kind: 'traditional' },
      { id: 'gxs', name: '光孝寺', x: 21.09, y: 36.76, w: 230, d: 280, year: 400, kind: 'temple' },
      { id: 'lrs', name: '六榕寺花塔', x: 22.34, y: 37.40, w: 170, d: 105, year: 537, kind: 'pagoda' },
      { id: 'hss', name: '怀圣寺光塔', x: 21.98, y: 39.50, w: 86, d: 54, year: 627, kind: 'minaret' },
      { id: 'wxg', name: '五仙观', x: 22.30, y: 40.60, w: 80, d: 60, year: 1377, kind: 'temple' },
      { id: 'sssx', name: '石室圣心大教堂', x: 22.42, y: 43.24, w: 120, d: 100, rot: -12, year: 1888, kind: 'church' },
      { id: 'sm', name: '沙面建筑群', x: 16.45, y: 47.05, w: 880, d: 300, rot: -3, year: 1861, kind: 'colonial' },
      { id: 'nyw', name: '南越王墓', x: 22.81, y: 32.93, w: 172, d: 124, year: 1983, kind: 'museum' },
      { id: 'njs', name: '农民运动讲习所旧址', x: 29.13, y: 37.55, w: 157, d: 60, year: 1926, kind: 'traditional' },
      { id: 'lsly', name: '广州起义烈士陵园', x: 33.05, y: 36.95, w: 640, d: 390, rot: -19, year: 1957, kind: 'memorial' },
      { id: 'hhg', name: '黄花岗七十二烈士墓', x: 36.65, y: 32.27, w: 520, d: 390, year: 1912, kind: 'memorial' },
      { id: 'yxst', name: '越秀山体育场', x: 24.87, y: 33.58, w: 240, d: 160, year: 1950, kind: 'stadium' },
      { id: 'hpjx', name: '黄埔军校旧址', x: 89.95, y: 55.93, w: 260, d: 195, rot: -15, year: 1924, kind: 'colonial' },
      { id: 'sysu', name: '中山大学康乐园', x: 37.99, y: 51.20, w: 1700, d: 1100, rot: -24, year: 1952, kind: 'campus' },
      { id: 'scut', name: '华南理工大学', x: 56.73, y: 24.45, w: 2500, d: 1300, rot: 71, year: 1952, kind: 'campus' },
      { id: 'jnu', name: '暨南大学', x: 58.45, y: 36.06, w: 1250, d: 860, rot: 64, year: 1958, kind: 'campus' },
      { id: 'thty', name: '天河体育中心', x: 49.03, y: 33.21, w: 960, d: 880, year: 1987, kind: 'stadium' },
      { id: 'gzzhan', name: '广州火车站', x: 21.0, y: 27.9, w: 720, d: 330, year: 1974, kind: 'rail' },
      { id: 'gzdz', name: '广州东站', x: 48.76, y: 27.38, w: 330, d: 240, year: 1996, kind: 'rail' },
      { id: 'tcity', name: '天河城', x: 47.98, y: 35.46, w: 216, d: 176, rot: -8, year: 1996, kind: 'mall' },
      { id: 'citic', name: '中信广场', x: 48.89, y: 31.12, w: 230, d: 230, rot: 0, year: 1997, kind: 'skyscraper', h: 391, style: 'citic' },
      { id: 'xhyyt', name: '星海音乐厅', x: 41.06, y: 46.30, w: 122, d: 92, rot: -30, year: 1998, kind: 'concert' },
      { id: 'gdmsg', name: '广东美术馆', x: 41.73, y: 46.22, w: 130, d: 98, rot: -46, year: 1997, kind: 'gallery' },
      { id: 'pzhz', name: '琶洲会展中心', x: 63.5, y: 49.15, w: 1500, d: 480, rot: 3, year: 2003, kind: 'expo' },
      { id: 'bycc', name: '白云国际会议中心', x: 30.49, y: 10.73, w: 400, d: 250, rot: -60, year: 2006, kind: 'conference' },
      { id: 'gzt', name: '广州塔', x: 48.80, y: 46.95, w: 120, d: 100, year: 2010, kind: 'tvtower', h: 600 },
      { id: 'ifc', name: '广州国际金融中心', x: 48.28, y: 41.98, w: 70, d: 66, year: 2010, kind: 'skyscraper', h: 440, style: 'west' },
      { id: 'opera', name: '广州大剧院', x: 47.97, y: 43.01, w: 194, d: 150, rot: -16, year: 2010, kind: 'opera' },
      { id: 'gdmus', name: '广东省博物馆', x: 49.73, y: 43.23, w: 147, d: 147, year: 2010, kind: 'box' },
      { id: 'gzlib', name: '广州图书馆', x: 49.40, y: 42.58, w: 145, d: 87, year: 2013, kind: 'library' },
      { id: 'ctf', name: '周大福金融中心', x: 49.40, y: 41.99, w: 78, d: 70, year: 2016, kind: 'skyscraper', h: 530, style: 'east' },
      // v2.1 扩大范围新增：按经纬度换算（已是当前格网），先扣掉 OX、OY，下面与其他地标一起统一加回（v3.5 修正：以前只扣了 OY，西扩后被多推东 92 格）
      Object.assign((function () { const p = ll(22.9886, 113.2694); return { x: p[0] - OX, y: p[1] - OY }; })(), { id: 'gznz', name: '广州南站', w: 700, d: 460, rot: 90, year: 2010, kind: 'rail' }),
    ],

    // 重要设施（v1.9，见 facility.js）：位置按真实地理（近似）、启用/停用年份为史实参考；规模均为估算——
    // 枢纽 pax 为市内接驳出行（汽车 + 地铁，到达与离开合计，万人次/日），其他 w 为占全市同类出行吸引的比例。
    // 长隆等地图范围外的设施不模拟；新白云机场 v2.9 起在图内（地图向北扩大到花都）。
    facilities: [
      { id: 'gz_rail', n: '广州火车站', t: 'rail', lm: 'gzzhan', pax: [[1974, 4], [1990, 7], [1996, 9], [2005, 11], [2010, 12], [2016, 9], [2030, 8]] },
      { id: 'gz_east', n: '广州东站', t: 'rail', lm: 'gzdz', pax: [[1996, 2.5], [2000, 4], [2008, 6], [2015, 7], [2030, 7]] },
      { id: 'gz_air', n: '旧白云机场', t: 'air', at: ll(23.182, 113.266), y1: [2004, 8], pax: [[1990, 1.3], [1995, 2.5], [2000, 2.8], [2003, 3.6], [2004, 4]], note: '2004 年 8 月新白云机场启用，旧机场关闭。' },
      // 新白云机场（v2.9 地图向北扩大后位于图内）：需求点设在 T1、T2 航站楼之间；pax 为市内接驳出行（估算）
      { id: 'gz_newair', n: '新白云机场', label: '广州白云国际机场', t: 'air', at: ll(23.3920, 113.2990), rw: [ll(23.4084555, 113.2919923), ll(23.3768913, 113.2834873)], y0: [2004, 8], pax: [[2004.6, 3], [2010, 5], [2019, 8], [2030, 9]], note: '2004 年 8 月启用，2018 年 4 月 T2 航站楼启用，2025 年 10 月 T3 航站楼与第五跑道投运（史实）；需求点设在 T1、T2 航站楼之间。' },
      { id: 'gz_south', n: '广州南站', t: 'rail', lm: 'gznz', y0: [2010, 1], pax: [[2010, 3], [2012, 6], [2015, 9], [2019, 12], [2030, 14]], note: '2009 年底武广高铁开通，2010 年 1 月广州南站启用；之后广深港、贵广、南广高铁相继接入。' },
      { id: 'gz_sysu', n: '中山大学（南校区）', t: 'uni', lm: 'sysu', w: 0.025 },
      { id: 'gz_scut', n: '华南理工大学', t: 'uni', lm: 'scut', w: 0.018 },
      { id: 'gz_jnu', n: '暨南大学', t: 'uni', lm: 'jnu', w: 0.015 },
      { id: 'gz_scnu', n: '华南师范大学', t: 'uni', at: ll(23.141, 113.347), w: 0.012 },
      { id: 'gz_unicity', n: '广州大学城', t: 'uni', at: ll(23.05341, 113.38832), r: 2.5, y0: [2004, 9], w: [[2004.7, 0.03], [2008, 0.05]] },
      { id: 'gz_zsy', n: '中山大学附属第一医院', t: 'hosp', at: ll(23.1285, 113.2875), w: 0.05 },
      { id: 'gz_gdph', n: '广东省人民医院', t: 'hosp', at: ll(23.12711, 113.28167), w: 0.045 },
      { id: 'gz_nfh', n: '南方医院', t: 'hosp', at: ll(23.19070, 113.32350), w: 0.035 },
      { id: 'gz_zss', n: '中山大学附属第三医院', t: 'hosp', at: ll(23.13654, 113.33571), w: 0.03 },
      { id: 'gz_gzfph', n: '广州市第一人民医院', t: 'hosp', at: ll(23.13389, 113.25114), w: 0.035 },
      { id: 'gz_gzmu1', n: '广州医科大学附属第一医院', t: 'hosp', at: ll(23.11538, 113.25688), w: 0.025 },
      { id: 'gz_gdtcm', n: '广东省中医院', t: 'hosp', at: ll(23.12097, 113.25130), w: 0.025 },
      // 商圈与商务区（v3.1 平衡：广州是商贸城市，以前合计只有约 0.16 与 0.04，是一线城市里最低的；按北京、上海、深圳的量级调高，
      // 天河路商圈是全国客流最大的商圈之一，珠江新城为全市第一商务区）
      { id: 'gz_bjl', n: '北京路商圈', t: 'shop', at: pa('北京路', 26.6, 41.4), w: [[1990, 0.06], [2010, 0.05]] },
      { id: 'gz_sxj', n: '上下九步行街', t: 'shop', at: ll(23.11767, 113.24273), w: 0.035 },
      { id: 'gz_thl', n: '天河路商圈', t: 'shop', at: pa('体育西路', 47.6, 36.0), r: 1.4, w: [[1990, 0.006], [1996, 0.04], [2005, 0.08], [2015, 0.1]] },
      { id: 'gz_hsd', n: '环市东商圈', t: 'shop', at: ll(23.14065, 113.28264), w: [[1990, 0.02], [2000, 0.03]] },
      { id: 'gz_jnx', n: '江南西商圈', t: 'shop', at: pa('江南西', 28.1, 51.0), w: [[1990, 0.015], [2000, 0.03]] },
      { id: 'gz_zjxc', n: '珠江新城商务区', t: 'cbd', at: pa('珠江新城', 48.9, 40.5), y0: 1993, w: [[1993, 0.001], [2000, 0.008], [2005, 0.02], [2010, 0.05], [2020, 0.08]] },
      { id: 'gz_thb', n: '天河北商务区', t: 'cbd', at: ll(23.145, 113.322), w: [[1990, 0.006], [1997, 0.025], [2010, 0.03]] },
      { id: 'gz_bys', n: '白云山风景区（南门·麓湖）', t: 'scenic', at: ll(23.155, 113.295), r: 1.5, w: 0.035 },
      { id: 'gz_yxpark', n: '越秀公园', t: 'park', at: pa('越秀公园', 23, 32.1), r: 1.2, w: 0.025 },
      { id: 'gz_zoo', n: '广州动物园', t: 'scenic', at: ll(23.14291, 113.30003), w: 0.018 },
      { id: 'gz_cjc', n: '陈家祠', t: 'scenic', lm: 'cjc', w: 0.008 },
      { id: 'gz_sm', n: '沙面', t: 'scenic', lm: 'sm', w: 0.008 },
      { id: 'gz_zsjnt', n: '中山纪念堂', t: 'scenic', lm: 'zsjnt', w: 0.006 },
      { id: 'gz_lsly', n: '广州起义烈士陵园', t: 'park', lm: 'lsly', w: 0.006 },
      { id: 'gz_hpjx', n: '黄埔军校旧址', t: 'scenic', lm: 'hpjx', w: 0.004 },
      { id: 'gz_tower', n: '广州塔', t: 'scenic', lm: 'gzt', w: 0.025 },
      { id: 'gz_hcgc', n: '花城广场·海心沙', t: 'park', at: ll(23.12253, 113.31898), y0: [2010, 11], w: 0.015 },
      { id: 'gz_zjpark', n: '珠江公园', t: 'park', at: ll(23.12253, 113.33383), y0: 2000, w: 0.008 },
      { id: 'gz_thpark', n: '天河公园', t: 'park', at: pa('天河公园', 64.5, 38.7), y0: 1995, w: 0.01 },
      { id: 'gz_hzsd', n: '海珠湿地', t: 'park', at: ll(23.08022, 113.33357), r: 1.5, y0: 2012, w: 0.012 },
      { id: 'gz_thty', n: '天河体育中心', t: 'stadium', lm: 'thty', w: 0.02 },
      { id: 'gz_yxst', n: '越秀山体育场', t: 'stadium', lm: 'yxst', w: 0.006 },
      { id: 'gz_gzg', n: '广州体育馆', t: 'stadium', at: ll(23.1845, 113.2720), y0: 2001, w: 0.006 },   // v2.3 位置校正：白云大道南、白云山西麓（原坐标偏南约 1.5 km）
      { id: 'gz_aoti', n: '广东奥林匹克体育中心', t: 'stadium', at: ll(23.14247, 113.40603), y0: [2001, 11], w: 0.008 },
      { id: 'gz_liuhua', n: '流花展馆（广交会）', t: 'venue', at: ll(23.144, 113.258), y0: 1974, y1: [2009, 1], w: 0.012, note: '2008 年起广交会全部移至琶洲。' },
      { id: 'gz_pzhz', n: '琶洲会展中心', t: 'venue', lm: 'pzhz', w: 0.02 },
    ],

    // 区名（标注位置按所属街道计算）
    districtLabels: [
      ['越秀', ['人民街道', '光塔街道', '北京街道', '洪桥街道', '流花街道', '六榕街道']], ['东山', ['东山街道', '农林街道', '梅花村街道', '黄花岗街道', '大东街道']],
      ['荔湾', OLD_LIWAN], ['海珠', ['瑞宝街道', '南洲街道', '凤阳街道', '江海街道']], ['天河', ['天河南街道', '林和街道', '石牌街道', '员村街道', '天园街道']],
      ['白云', ['三元里街道', '棠景街道', '景泰街道', '同德街道', '黄石街道']], ['黄埔', ['黄埔街道', '鱼珠街道', '红山街道', '文冲街道', '大沙街道']],
      ['芳村', ['石围塘街道', '东漖街道', '茶滘街道', '海龙街道', '花地街道', '冲口街道']], ['番禺', ['大石街道', '钟村街道', '南村镇', '石壁街道']],
      ['萝岗', ['萝岗街道', '联和街道']], ['大学城', ['小谷围街道']],
    ],

    // 城市发展事件（tag：史实 / 估算 / 模拟）
    events: [
      { y: 1990, m: 1, tag: '史实', title: '1990 年的广州', desc: '城市集中在越秀、荔湾、东山及海珠北部，尚无地铁。' },
      { y: 1993, m: 1, tag: '史实', title: '珠江新城开始开发', desc: '天河南部规划新的中央商务区。', fx: { grow: { region: 'cbd', jobs: 1.5, years: 6 } } },
      { y: 1993, m: 6, tag: '史实', title: '珠江隧道通车', desc: '黄沙与芳村之间增加越江通道。' },
      { y: 1996, m: 1, tag: '史实', title: '广州东站建成', desc: '天河北部形成新的铁路枢纽。', task: { id: 'gz-e1', type: 'facShare', fac: 'gz_east', target: 0.15, months: 60, rewardMonths: 1, title: '广州东站接驳', desc: '广州东站建成，广深线的列车改在天河进出。让到发旅客坐地铁接驳的比例达到 15%。' } },
      { y: 1997, m: 1, tag: '史实', title: '广园快速路通车；中信广场落成', desc: '城北东西向快速通道建成，天河北出现当时华南最高的建筑。' },
      { y: 1999, m: 1, tag: '史实', title: '华南快速干线通车', desc: '城市东部南北向快速通道建成。' },
      { y: 2000, m: 1, tag: '史实', title: '番禺撤市设区；内环路通车', desc: '城市向南拓展。', fx: { grow: { region: 'panyu_n', pop: 1.4, years: 5 } } },
      { y: 2003, m: 1, tag: '史实', title: '琶洲会展中心启用', desc: '海珠东部形成会展片区。', fx: { grow: { region: 'pazhou', jobs: 1.5, years: 5 } } },
      { y: 2004, m: 8, tag: '史实', title: '新白云机场启用，旧机场关闭', desc: '旧机场地块转为白云新城；大学城同年启用。', fx: { grow: { region: 'unicity', pop: 1.6, jobs: 1.3, years: 4 } }, task: { id: 'gz-e2', type: 'facShare', fac: 'gz_newair', target: 0.06, months: 72, rewardMonths: 1.2, title: '新机场的进城路', desc: '新白云机场在北郊启用，离老城三十多公里，旅客只能坐大巴进城。让坐地铁往返机场的旅客达到 6%。' } },
      { y: 2010, m: 11, tag: '史实', title: '广州亚运会；广州塔、西塔与广州大剧院落成', desc: '珠江新城中轴线成形，城市进入大型赛事与新地标时期。', fx: { demand: { lz: 1.25, hub: 1.15, months: 1 }, sat: { v: 2, months: 6 } } },
      { y: 2021, m: 1, tag: '模拟', title: '进入模拟发展阶段', desc: '此后人口、道路和区域变化按模拟规则推演，不代表真实历史。' },
      // v2.2 新增（追加在末尾，保持已有事件的序号与存档一致）
      { y: 2010, m: 1, tag: '史实', title: '广州南站启用', desc: '武广高铁的广州终点站在番禺北部启用，带动周边居住与商务开发。', fx: { grow: { region: 'panyu_n', pop: 1.2, jobs: 1.3, years: 6 } } },
      // v2.9 地图向北、向东扩大（追加在末尾）
      { y: 2000, m: 5, tag: '史实', title: '花都撤市设区', desc: '花都市改为广州市花都区，花都城区与白云北部的联系更加紧密。' },
      { y: 2010, m: 6, tag: '史实', title: '中新广州知识城起步区奠基', desc: '黄埔北部的九龙一带开始建设知识城，产业与人口逐步向这里集中。', fx: { grow: { region: 'zskc', pop: 1.2, jobs: 1.4, years: 6 } } },
      { y: 2014, m: 2, tag: '史实', title: '增城撤市设区', desc: '增城市改为广州市增城区，新塘一带与黄埔、天河的联系更加紧密。', task: { id: 'gz-e3', type: 'regionCov', regions: ['zengcheng'], areaName: '新塘·永宁', target: 0.2, months: 72, gate: 'reach', rewardMonths: 1.2, title: '新塘进城', desc: '增城撤市设区，新塘和永宁成了广州的新城区，居民进城要换几趟车。让这一带两成的居民步行就能到地铁站。' } },
      { y: 2018, m: 4, tag: '史实', title: '白云机场 T2 航站楼启用', desc: '白云机场的旅客吞吐能力大幅提升，往返机场的出行随之增加。' },
      { y: 2025, m: 10, tag: '史实', title: '白云机场 T3 航站楼与第五跑道投运', desc: '白云机场进入五条跑道、三座航站楼同时运行的时期。' },
    ],

    // 历史参考任务（锚点按真实地名定位）
    histTasks: [
      {
        id: 'h1', appear: [1990, 3], deadline: [1997, 12], type: 'connect', reward: 200000,
        title: '参考 1 号线（1997 年开通）',
        desc: '建设连接芳村、老城区与天河的东西向线路。三处各需有车站，并在同一地铁网络中连通。',
        anchors: [anchor('芳村（花地湾一带）', '花地湾', 5, 11.8, 55.5), anchor('老城区（公园前一带）', '公园前', 4, 24.1, 38.5), anchor('天河（体育西路一带）', '体育西路', 4, 47.6, 36.0)],
      },
      {
        id: 'h2', appear: [1995, 1], deadline: [2003, 12], type: 'connect', reward: 200000,
        title: '参考 2 号线（2002–2003 年开通）',
        desc: '建设连接广州火车站、老城中心与海珠的南北向越江线路。',
        anchors: [{ name: '广州火车站一带', x: 21.0 + OX, y: 28.6 + OY, r: 4 }, anchor('海珠广场一带', '海珠广场', 4, 24.7, 43.2), anchor('海珠（江南西—昌岗一带）', '江南西', 5, 28.1, 51.0)],
      },
      {
        id: 'h3', appear: [1998, 1], deadline: [2006, 12], type: 'connect', reward: 250000,
        title: '参考 3 号线（2005–2006 年开通）',
        desc: '连接天河体育西路、海珠客村与番禺北部。番禺北部预计 2000 年开放建设。',
        anchors: [anchor('天河（体育西路一带）', '体育西路', 4, 47.6, 36.0), anchor('海珠（客村一带）', '客村', 4, 44.4, 52.3), anchor('番禺北（大石—厦滘一带）', '厦滘', 8, 47.2, 77.3)],
      },
      {
        id: 'h4', appear: [2003, 1], deadline: [2005, 12], type: 'connect', reward: 150000,
        title: '参考 4 号线：大学城通地铁（2005 年）',
        desc: '大学城预计 2004 年开放。建设连接大学城与天河东部或琶洲的线路。',
        anchors: [anchor('大学城', '大学城北', 8, 73.9, 68.6), anchor('天河东部或琶洲', '琶洲', 10, 66.5, 50.4)],
      },
      {
        id: 'h5', appear: [2005, 1], deadline: [2010, 11], type: 'coverage', target: 0.3, reward: 300000,   // v2.9 地图扩大到花都与白云北部后按人口比例由 35% 换算，难度不变
        title: '2010 年亚运会：地铁覆盖',
        desc: '亚运会前，步行 15 分钟可到达地铁站的人口占全市人口不低于 30%。',
      },
      {
        id: 'h6', appear: [2005, 1], deadline: [2010, 12], type: 'connect', reward: 250000,
        title: '参考 5 号线（2009 年开通）',
        desc: '连接广州火车站、珠江新城与黄埔的东西向骨干线路。',
        anchors: [{ name: '广州火车站一带', x: 21.0 + OX, y: 28.6 + OY, r: 4 }, anchor('珠江新城', '珠江新城', 4, 48.9, 40.5), anchor('黄埔（鱼珠—大沙地一带）', '大沙地', 8, 98.6, 48.3)],
      },
      {
        id: 'h7', appear: [2008, 1], deadline: [2010, 12], type: 'connect', reward: 100000,
        title: '广州塔通地铁（2010 年）',
        desc: '广州塔落成前后，在其 600 m 范围内设站并接入地铁网络。',
        anchors: [{ name: '广州塔', x: 48.80 + OX, y: 46.95 + OY, r: 2.4 }],
      },
    ],

    // 线路颜色按广州地铁现行配色（第 N 条线路用 N 号线的颜色）：1 黄、2 蓝、3 橙、4 绿、5 红、6 紫红、7 浅绿、8 青、9 薄荷绿、
    // 13 橄榄、14 棕红、18 深蓝、21 深紫、22 橙红（色值为近似）；其余编号的颜色为自拟，与已有线路区分
    lineColorsNice: ['#f3d03e', '#00629b', '#eca154', '#00843d', '#c5003e', '#80225f', '#97d700', '#008c95', '#71cc98', '#5b9bd5', '#d17fb5', '#6e5ba8',
      '#8e8c13', '#81312f', '#d9822b', '#4fa0a6', '#b36a9e', '#0047ba', '#9c8b6e', '#2c9f7a', '#201747', '#cd5a13'],
  };
  // 地名：OSM 地铁站、火车站与街区名（车站命名参考）
  data.places = ((GEO && GEO.places) || []).map(function (p) { return [p[0], p[1], p[2], p[3]]; });
  // 直接写出格坐标的地标与模拟规划道路：换算到扩大后的格网（见 OY）
  if (OX || OY) {
    for (const lm of data.landmarks) { lm.x += OX; lm.y += OY; }
    for (const sr of data.simRoads) sr.p = sr.p.map(function (q) { return [q[0] + OX, q[1] + OY]; });
  }
  // v3.5 地图向南扩大到南沙、向西扩大到花都西部：全图人口曲线按新增范围的份额抬高（约 7%–13%），提前开放的人口门槛同比放大，原有片区的开放时机不变
  // （南沙、东涌·大岗·榄核与花都西部的门槛也按扩图前的口径填写）
  for (const rg of data.regions.concat([data.defaultRegion])) if (rg.pop) rg.pop = Math.round(rg.pop * 1.09 / 1e4) * 1e4;

  return data;
};
(function (CM) {
  CM.DATA = CM.makeGuangzhouData(CM.GEO);
  // 城市经济（macro.js）：地图范围 GDP、生产率趋势、价格、地方财政、产业结构与历史经济事件。
  // gdp0 为开局年地图范围 GDP（万元，估算：1990 年广州全市 GDP 约 320 亿元，地图覆盖其主要城区与番禺北部，约 262 亿元；v2.9 加上花都城区与白云、黄埔北部后按全图岗位增加的比例（约 7%）上调，v3.5 加上南沙、番禺南部与花都西部后再上调约 4%，人均产出不变）；
  // prod 为扣除就业增长后的劳动生产率实际增速（模型校准值）；revRatio 为地方财政可支配收入占 GDP 比重（估算）；
  // struct 为外贸、金融、工业、旅游消费、房地产的暴露程度（0–1，决定各类事件的影响强弱）。
  CM.CFG.macro = {
    area: '地图范围（老城区、天河、海珠、白云、芳村、黄埔、番禺、南沙与花都等）', region: '中国内地',
    gdp0: 2910000, revRatio: [[1990, 0.2], [1994, 0.15], [2003, 0.17], [2010, 0.2], [2020, 0.18], [2040, 0.17]], revElastic: 1.5,
    prod: [[1990, 0.03], [1991, 0.09], [1993, 0.11], [1997, 0.09], [2000, 0.085], [2005, 0.09], [2008, 0.08], [2011, 0.07], [2015, 0.055], [2019, 0.045], [2025, 0.035], [2035, 0.022], [2050, 0.015], [2080, 0.012]],
    infl: 'cn', longRun: { infl: 0.02 }, histEnd: 2020, ref: 'cn',
    struct: { trade: 0.65, fin: 0.3, ind: 0.55, tour: 0.45, prop: 0.45 },
    events: [
      { id: 'nanxun1992', y: 1992, m: 1, desc: '改革开放全面提速，外资与民间投资大量涌入珠三角，广州进入新一轮高速增长。' },
      { id: 'tight1993', y: 1993, m: 6 },
      { id: 'asia1997', y: 1997, m: 7, scale: 0.5, desc: '周边国家与地区货币大幅贬值，广州的出口与外资增速放缓；人民币汇率保持稳定，冲击小于东南亚与香港。' },
      { id: 'wto2001', y: 2001, m: 12 },
      { id: 'sars2003', y: 2003, m: 2, desc: '疫情最早在广东出现，春季的旅游、餐饮与商贸活动明显减少，疫情结束后较快恢复。', fx: { demand: { sh: 0.85, lz: 0.75, hub: 0.7, months: 3, fade: 0.25 } } },
      { id: 'gfc2008', y: 2008, m: 9, scale: 0.8 },
      { id: 'stim2008', y: 2008, m: 11 },
      { id: 'cnstock2015', y: 2015, m: 6 },
      { id: 'trade2018', y: 2018, m: 7 },
      { id: 'covid2020', y: 2020, m: 1, fx: { demand: { sc: 0.7, sh: 0.8, lz: 0.6, hub: 0.5, months: 3, fade: 1 } } },
    ],
  };
})(window.CM);
