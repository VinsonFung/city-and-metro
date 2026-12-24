'use strict';
// 青岛 · 2000 场景（西海岸扩图）。地理来自 OpenStreetMap（geo_qd.js，现代数据；Geofabrik 中国与山东提取包，范围约北纬 35.86°–36.41°、东经 119.946°–120.681°，
// 海岸线由 Overpass 补充），本文件补充 2000 年起的片区开放、东西两岸的通勤格局（胶州湾大桥与海底隧道 2011 年通车前后的跨湾出行）、港口的扩建与转型、
// 临港产业集群、流亭机场迁往胶东、奥帆赛、世园会与啤酒节、旅游淡旺季、历史事件、本地任务与人民币经营参数。坐标单位为格（250 m），用 ll(纬度, 经度) 换算。
// 片区按 OSM 的区市（6 级）与街道、镇（8 级）划分；老港区、前湾港、中德生态园与两座机场用多边形单独划出（范围为近似）。
// 第 2 版向西、南、东分别扩 8、12、1 km，原图向右平移 32 格。
// 真实性：大桥、隧道、铁路、机场、港口、新区、产业项目与大型活动的年份为史实参考（查不到确切月份的写「约」「前后」）；人口就业分布、增长曲线、跨湾出行比例、造价、拨款、票价与客流为估算。
(function (CM) {
  const G = CM.GEOS && CM.GEOS.qd; if (!G) return;
  const P = G.proj, ll = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  const poly = function (pts) { return pts.map(function (p) { return ll(p[0], p[1]); }); };
  const at = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const anchor = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r || 3 }; };
  // 车站位置以 OSM 为准：地铁站（0 类）与铁路车站（1 类）分开查
  const ST0 = {}, ST1 = {};
  for (const p of G.places || []) { if (p[3] === 0 && !ST0[p[0]]) ST0[p[0]] = p; if (p[3] === 1 && !ST1[p[0]]) ST1[p[0]] = p; }
  const sa = function (name, r) { const p = ST0[name] || ST1[name]; return p ? { name: name, x: p[1], y: p[2], r: r || 3 } : null; };
  const rail = function (name, lat, lon) { const p = ST1[name] || ST0[name]; if (p) return [name, p[1], p[2]]; const q = ll(lat, lon); return [name, q[0], q[1]]; };
  const stAt = function (name, lat, lon) { const p = ST1[name] || ST0[name]; return p ? [p[1], p[2]] : ll(lat, lon); };
  const AOFAN = ll(36.05570, 120.39114);        // 奥帆中心陆上场地，客流、赛事与任务共用。地标保留在南侧奥帆博物馆
  const BEER_LS = ll(36.09523, 120.45916);      // 原国际啤酒城（香港东路与海尔路交叉口东北侧）
  const BEER_SJ = ll(36.10408, 120.46542);      // 2012 年迁到崂山世纪广场
  const BEER_XHA = ll(35.95462, 120.23512);     // 金沙滩啤酒城（OSM 西海岸新区啤酒广场）

  // 东西两岸（片区编号）：西岸是黄岛（西海岸），北岸是红岛、上马、棘洪滩与胶州，其余为东岸的老市区、李沧、崂山、城阳与即墨
  const WEST = ['huangdao_kfq', 'huangdao_old', 'xuejiadao', 'hongshiya', 'lingzhushan', 'lingshanwei', 'wangtai', 'qianwan', 'zhongde', 'jiaonan', 'tieshan'];
  const NORTH = ['hongdao', 'shangma', 'jihongtan', 'jiaozhou', 'jz_core', 'jz_north', 'yanghe'];
  const EAST = ['laocheng', 'badaguan', 'xianggang', 'taidong', 'shibei', 'sifang', 'dagang', 'licun', 'cangkou', 'shiyuan', 'jinjialing', 'jjl_fin', 'zhonghan', 'laoshan_v',
    'chengyang', 'liuting', 'airport', 'jimo', 'jimo_out', 'lanke'];
  // 跨湾走廊倍数（eras.js 的 corridors，作用于通勤与购物的去向，两向相同）：we 西岸与东岸、wn 西岸与北岸、ww 西岸内部（含片区自身）
  const bay = function (we, wn, ww) {
    const out = [];
    for (const a of WEST) { for (const b of EAST) out.push({ a: a, b: b, f: we }); for (const b of NORTH) out.push({ a: a, b: b, f: wn }); }
    for (let i = 0; i < WEST.length; i++) for (let j = i; j < WEST.length; j++) out.push({ a: WEST[i], b: WEST[j], f: ww });
    return out;
  };

  // 背景交通（corridors 机制）：青岛—黄岛轮渡按 OSM 航线行驶；城际铁路按真实车站分走沿线出行，车站位置取 OSM
  const QDF = ['青岛轮渡站', ll(36.06725, 120.29651)[0], ll(36.06725, 120.29651)[1]], HDF = ['黄岛轮渡站', ll(36.04694, 120.22813)[0], ll(36.04694, 120.22813)[1]];   // 码头取 OSM 候船楼位置
  const FERRY_PTS = [[36.06725, 120.29651], [36.06776, 120.29549], [36.06762, 120.29362], [36.06758, 120.29156], [36.06746, 120.28928], [36.06727, 120.28683], [36.06578, 120.28317], [36.06442, 120.27934], [36.06163, 120.27537],
    [36.05740, 120.27073], [36.05407, 120.26507], [36.04907, 120.25786], [36.04440, 120.25112], [36.04032, 120.24535], [36.03917, 120.24272], [36.03915, 120.24043], [36.04002, 120.23722],
    [36.04201, 120.23278], [36.04375, 120.22951], [36.04454, 120.22860], [36.04569, 120.22831], [36.04694, 120.22813]].map(function (p) { return ll(p[0], p[1]); });
  const BG_LINES = [
    { id: 'qd_f_huangdao', kind: 'ferry', name: '轮渡：青岛—黄岛', color: '#2f8fbf', speed: 18, head: [[2000, 12], [2011.45, 12], [2011.55, 20], [2016, 30], [2030, 30]], stops: [QDF, HDF], pts: FERRY_PTS },
    { id: 'qd_r_qingrong', kind: 'rail', name: '青荣城际（青岛—即墨方向）', color: '#c0392b', speed: 100, head: [[2014.95, 60], [2019, 40]], y0: [2014, 12],
      stops: [rail('青岛', 36.06310, 120.30745), rail('青岛北', 36.16924, 120.36806), rail('即墨北', 36.4040, 120.3890)] },
  ];

  const data = {
    // 城市特色（traits.js，规则见《地图设计与城市特色机制.md》）。新条目加在末尾，已触发事件按序号记录
    traits: [
      { use: 'corridors', star: true, icon: 'ferry', label: '跨湾通道与轮渡',
        text: '2000 年东西两岸只靠环湾公路和轮渡联系，跨湾通勤很少；2011 年胶州湾大桥和海底隧道通车，跨湾出行明显增加，但两岸仍各有自己的通勤圈。轮渡与城际铁路按线路分走客流',
        why: '胶州湾把青岛分成东岸的老市区和西岸的黄岛：1995 年通车的胶州湾高速公路绕湾而行，青岛—黄岛轮渡航程约 7 km；2011 年 6 月 30 日胶州湾大桥与胶州湾海底隧道同日通车，两岸的车程从一个多小时缩短到半小时左右，轮渡客流随之下降。' },
      { use: 'cluster', level: 'heavy', star: true, icon: 'factory', label: '港口与临港产业',
        text: '青岛港从老港区向前湾扩建，集装箱、原油和炼化工业在西岸兴起，岗位密、增长快；高速列车制造在城阳北部聚集。码头和工厂旁修通地铁，园区长得更快',
        towns: [
          { region: 'qianwan', y: 2004, m: 1, ind: '集装箱港口与物流', title: '集装箱作业移到前湾', desc: '青岛港的集装箱作业从老港区陆续移到黄岛的前湾港区，前湾的码头一个接一个建成，物流与报关企业跟着聚集。' },
          { region: 'huangdao_old', y: 2008, m: 5, ind: '原油码头与炼化', title: '大炼油项目投产', desc: '黄岛的千万吨级炼油项目投产，旁边的原油码头与储运基地扩建，石化岗位随之增加。' },
          { region: 'jihongtan', y: 2008, m: 6, ind: '高速列车制造', title: '高速列车在城阳下线', desc: '城阳棘洪滩的轨道交通装备基地开始批量制造高速动车组，配套企业一家家迁来，城阳北部成了「动车小镇」。' },
        ],
        why: '青岛前湾集装箱码头 2000 年前后起分期建设，集装箱作业约 2004 年起从大港移到前湾；2008 年前后黄岛的大炼油项目投产；中车四方（原南车四方）约 2007—2008 年起在城阳棘洪滩建设高速列车生产基地。年份部分为近似。' },
      { use: 'cluster', level: 'light', label: '中德生态园与蓝色硅谷', text: '西岸的中德生态园和即墨的蓝色硅谷按年份兴起，岗位较稀、增长较慢，但会把通勤引向城市边缘',
        towns: [
          { region: 'zhongde', y: 2011, m: 6, ind: '中德合作产业园', title: '中德生态园起步', desc: '中国和德国合作建设的中德生态园在黄岛北部起步，海尔等企业的工厂陆续建成。' },
          { region: 'lanke', y: 2012, m: 10, ind: '海洋科研', title: '蓝色硅谷核心区建设', desc: '即墨鳌山卫一带规划为蓝色硅谷核心区，海洋科研机构与高校的校区陆续迁来。' },
        ],
        why: '中德生态园 2010 年中德两国签署备忘录、2011 年前后起步建设；青岛蓝色硅谷核心区 2012 年前后设立，此后海洋科学与技术国家实验室、山东大学青岛校区等相继建成。年份为近似。' },
      { use: 'tourism', star: true, icon: 'camera', label: '海滨旅游与淡旺季',
        text: '栈桥、八大关、海水浴场、啤酒博物馆和崂山吸引大批游客，夏天是旺季、冬天是淡季，景点和海边线路的客流随月份起落',
        why: '青岛是北方的海滨避暑城市，游客高度集中在 7、8 月的海水浴场季和 8 月的国际啤酒节，冬季游客明显减少；2003 年非典与 2020—2022 年疫情让游客骤减（淡旺季倍数与游客量曲线为估算）。' },
      { use: 'newDistrict', icon: 'building', label: '东部新区、北部与西海岸', text: '老城的中山路、东部新区的香港中路、李村、金家岭和西海岸各有不同的发展阶段，城市从沿着胶济铁路的带状老城，变成环湾的几个相互连接的中心',
        why: '1994 年青岛市政府东迁到香港中路，东部新区随之兴起；2000 年代城阳、李沧和黄岛开发区快速扩张，2011 年跨海通道通车后西海岸与东岸连成一体，2014 年西海岸新区获批国家级新区，同年金家岭成为财富管理金融综合改革试验区。' },
      { use: 'relocate', existing: true, label: '老城外迁', span: [2000, 2016],
        why: '政府机关与商务功能 1990 年代起东移，中山路一带的老城人口逐年减少，商业中心从中山路转到香港中路与台东。' },
      { use: 'transition', level: 'mid', label: '老港区转型邮轮母港', region: 'dagang',
        close: { y: 2013, m: 1, title: '大港货运开始外迁', desc: '青岛港的散货与杂货作业陆续从老港区迁往前湾和董家口，大港的码头工人越来越少。' },
        renew: { y: 2015, m: 5, title: '邮轮母港开港', desc: '老港区的 6 号码头改建为青岛邮轮母港，第一艘邮轮从这里出发；旧仓库和码头开始改作商务、文化和住宅。' },
        replan: [{ year: 2016, region: 'dagang', plan: 'mix' }],
        why: '大港是 1898 年起建设的青岛老港区；集装箱作业 2000 年代移到前湾，散货 2010 年代迁往董家口；2015 年 5 月青岛邮轮母港在老港区开港，老港区规划为邮轮母港城。年份部分为近似。' },
      { use: 'transition', level: 'light', label: '沧口老工业区搬迁', region: 'cangkou',
        close: { y: 2015, m: 12, title: '青钢与碱业搬迁', desc: '李沧沧口一带的钢铁厂与碱厂停产外迁，几千名工人随厂迁走，大片老厂区空了出来。' },
        renew: { y: 2018, m: 6, title: '老工业区改造', desc: '沧口老厂区的旧址改建为住宅、商业和遗址公园，楼山一带开始成片开发。' },
        replan: [{ year: 2017, region: 'cangkou', plan: 'mix' }],
        why: '青岛钢铁厂与青岛碱业等老企业 2015—2016 年前后从李沧沧口迁往董家口与平度，旧厂区改建为住宅、商业与青钢遗址公园。年份为近似。' },
      { use: 'hubMove', label: '流亭机场迁往胶东', why: '2021 年 8 月 12 日胶东国际机场启用，流亭机场同日关闭，民航航班全部转场；流亭机场的旧址规划改建为新的城区。' },
      { use: 'megaEvent', level: 'light', icon: 'stadium', label: '2008 年奥运会帆船比赛', text: '获得主办权后拨款增加；赛前发布奥帆中心的接驳任务，比赛期间浮山湾迎来观众',
        bid: { y: 2001, m: 7, title: '青岛将承办奥运会帆船比赛', desc: '北京获得 2008 年奥运会主办权，帆船比赛由青岛承办，浮山湾畔的北海船厂旧址将改建为奥帆中心。' }, open: [2008, 8],
        why: '2001 年 7 月北京获得 2008 年奥运会主办权，奥运会与残奥会的帆船比赛在青岛浮山湾举行，奥帆中心由北海船厂旧址改建，2006 年起举办测试赛。' },
      { use: 'foresight', level: 'mid', icon: 'flag', label: '西海岸新区提前布局', text: '西海岸新区获批国家级新区前就通地铁，能得到开发商出资，新区长得更快',
        id: 'qd-xha', pos: ll(35.9780, 120.1800), ym: [2014, 6], before: 2013, r: 7, region: 'huangdao_kfq', title: '西海岸新区获批国家级新区',
        hit: '国务院批复设立青岛西海岸新区，早已通车的{st}站让黄岛开发区一开始就和跨海线路连在一起。', miss: '国务院批复设立青岛西海岸新区，黄岛开发区这里还没有地铁。',
        why: '2014 年 6 月国务院批复设立青岛西海岸新区，成为第 9 个国家级新区，范围包括原黄岛区与胶南市；长江路一带是新区的商务中心。' },
      { use: 'foresight', level: 'light', label: '金家岭金融区', id: 'qd-jjl', pos: ll(36.11321, 120.44740), ym: [2014, 2], before: 2013, r: 6, region: 'jjl_fin', title: '金家岭财富管理改革试验区获批',
        hit: '青岛获批财富管理金融综合改革试验区，金家岭的写字楼一栋接一栋，早已通车的{st}站让金融机构更愿意来这里。', miss: '青岛获批财富管理金融综合改革试验区，金家岭这里还没有地铁。',
        why: '2014 年 2 月青岛获批全国首个以财富管理为主题的金融综合改革试验区，金家岭金融区是核心区。' },
      { use: 'investWindow', level: 'light', label: '蓝色经济区', on: { y: 2011, m: 1, title: '山东半岛蓝色经济区获批', desc: '国务院批复山东半岛蓝色经济区发展规划，青岛的港口、海洋产业与城市轨道交通建设随之提速。' }, years: 8,
        why: '2011 年 1 月国务院批复《山东半岛蓝色经济区发展规划》，青岛是核心城市；同年地铁 3 号线全面施工。' },
      { use: 'crossing', label: '胶州湾海底隧道', why: '胶州湾湾口宽约 3 km，跨海隧道要在海底的花岗岩里开挖，每公里造价远高于陆地；青岛地铁 8 号线北段 2020 年底通车，从海底穿过胶州湾北部，1 号线 2021 年底全线通车，在团岛和薛家岛之间从海底穿过湾口。' },
      { use: 'scenic', label: '崂山、浮山与太平山', why: '崂山风景名胜区、浮山森林公园与太平山中央公园是山地和城市绿心，不能开发。' },
      { use: 'conserve', level: 'light', icon: 'building', label: '老城与八大关', regions: ['laocheng', 'badaguan'], guards: ['qd_church', 'qd_governor', 'qd_huashilou'],
        why: '青岛 1994 年列为国家历史文化名城；中山路一带是德占时期规划的老城，八大关是 1930 年代的别墅区，天主教堂、总督府旧址与八大关近代建筑都是全国重点文物保护单位。' },
      { use: 'finance', flavor: 'cn' },
    ],
    city: '青岛', festivals: ['spring', 'lantern', 'midautumn', 'guoqing'],   // 节日装饰（只是画面，见 festivals.js）
    riverName: '胶州湾', seaName: '黄海', hsrYear: 2008,
    // 胶州湾湾口以内叫胶州湾，湾外叫黄海
    seaZones: [{ name: '胶州湾', poly: poly([[36.3100, 120.1400], [36.3100, 120.3300], [36.2200, 120.3900], [36.1300, 120.3600], [36.0650, 120.3050], [36.0460, 120.2860], [36.0300, 120.2620], [36.0550, 120.2000], [36.1200, 120.1300], [36.2200, 120.1100]]) }],
    stages: [[2006, '环湾时代'], [2013, '奥帆赛与前湾港'], [2018, '跨海通道与西海岸新区']], stageLast: '地铁成网与胶东机场',
    // 历史发展阶段（eras.js）：grow 只改变人口与岗位增长的去向（总量仍按人口曲线），relocate 为每月疏解比例，corridors 为片区间通勤与购物去向倍数。
    // 跨湾倍数在「跨海通道」阶段（2013 年起，前后各 1.5 年过渡，从 2011 年中大桥通车时开始上升）明显提高
    eras: [
      { id: 'qd-e1', from: 2000, name: '环湾时代', tag: '史实',
        summary: '史实：1994 年市政府东迁后，香港中路一带的东部新区成为新的商务中心；中山路与台东是老商业中心，四方、沧口是沿胶济铁路的老工业区。东西两岸靠绕湾的胶州湾高速公路和青岛—黄岛轮渡联系，黄岛开发区自成一体。估算：跨湾的通勤和购物只有同等距离的三成左右，新增住宅向浮山后、李村和城阳铺开，新增岗位多在香港中路、崂山高科园与黄岛开发区。',
        grow: { pop: { shibei: 1.4, xianggang: 1.3, licun: 1.2, jinjialing: 1.3, zhonghan: 1.3, chengyang: 1.4, liuting: 1.2, huangdao_kfq: 1.5, xuejiadao: 1.2, laocheng: 0.6, taidong: 0.85, sifang: 0.9 },
          jobs: { xianggang: 1.6, zhonghan: 1.5, huangdao_kfq: 1.6, qianwan: 1.8, chengyang: 1.3, laocheng: 0.8, sifang: 0.9, dagang: 0.9 } },
        relocate: { pop: { laocheng: 0.0003 } },
        demand: { decayHW: 0.96 }, corridors: bay(0.3, 0.55, 1.2).concat([{ a: 'xianggang', b: 'laocheng', f: 1.1 }, { a: 'shibei', b: 'xianggang', f: 1.1 }]),
        goals: [{ id: 'qd-g1', type: 'connect', months: 48, reward: 32000, title: '台东商圈', desc: '台东的威海路步行街和夜市是市北的商业中心，周末公交挤得上不去。连接利津路、台东与镇江路。', anchors: [sa('利津路'), sa('台东'), sa('镇江路')].filter(Boolean) }] },
      { id: 'qd-e2', from: 2006, name: '奥帆赛与前湾港', tag: '史实',
        summary: '史实：2008 年 8 月奥运会帆船比赛在浮山湾举行，奥帆中心、五四广场一带焕然一新；前湾港的集装箱码头不断扩建，2008 年黄岛的大炼油项目投产、前湾保税港区获批；胶济客运专线 2008 年底通车。估算：东部新区、李村和城阳的人口岗位继续增长，黄岛开发区与前湾港区的岗位快速增加，老城继续外迁；两岸的往来仍以绕湾公路和轮渡为主。',
        grow: { pop: { xianggang: 1.3, licun: 1.4, shiyuan: 1.3, jinjialing: 1.5, chengyang: 1.5, liuting: 1.3, hongdao: 1.3, huangdao_kfq: 1.6, xuejiadao: 1.4, jimo: 1.3, laocheng: 0.6, sifang: 0.85 },
          jobs: { xianggang: 1.4, jinjialing: 1.4, qianwan: 2.2, huangdao_old: 1.8, huangdao_kfq: 1.8, jihongtan: 1.8, chengyang: 1.4, laocheng: 0.75, sifang: 0.8 } },
        relocate: { pop: { laocheng: 0.0003, sifang: 0.0001 } },
        demand: { decayHW: 1 }, corridors: bay(0.32, 0.58, 1.2).concat([{ a: 'licun', b: 'xianggang', f: 1.1 }, { a: 'chengyang', b: 'licun', f: 1.1 }]),
        goals: [{ id: 'qd-g2', type: 'connect', months: 48, reward: 35000, title: '前湾港的码头工人', desc: '前湾港区的码头和保税仓库有上万名工人，每天从黄岛的老城区坐班车上班。连接黄岛、马家楼与前湾港。', anchors: [sa('黄岛'), sa('马家楼'), sa('前湾港')].filter(Boolean) }] },
      { id: 'qd-e3', from: 2013, name: '跨海通道与西海岸新区', tag: '史实',
        summary: '史实：2011 年 6 月胶州湾大桥与海底隧道同日通车，同年山东半岛蓝色经济区获批；2014 年 2 月金家岭金融区获批改革试验区，4 月至 10 月李沧举办世园会，6 月西海岸新区获批，12 月青岛北站与青荣城际启用；2015 年 5 月邮轮母港开港，地铁 3 号线 2015 年底起通车（史实背景）。估算：两岸的跨湾通勤从三成升到六成左右，黄岛与东岸连成一体但各自仍有通勤圈；金家岭、李沧与红岛的岗位快速增长。',
        grow: { pop: { jinjialing: 1.6, licun: 1.4, shiyuan: 1.5, hongdao: 1.8, chengyang: 1.4, huangdao_kfq: 1.6, xuejiadao: 1.6, lingshanwei: 1.4, jimo: 1.3, lanke: 1.5, laocheng: 0.7 },
          jobs: { jjl_fin: 2.6, jinjialing: 1.8, licun: 1.4, hongdao: 1.8, huangdao_kfq: 1.6, zhongde: 1.6, lanke: 1.5, xianggang: 1.1, laocheng: 0.8, cangkou: 0.8 } },
        relocate: { pop: { laocheng: 0.0002 } },
        demand: { decayHW: 1.05, lz: 1.04 }, corridors: bay(0.6, 0.8, 1.15).concat([{ a: 'jjl_fin', b: 'xianggang', f: 1.15 }, { a: 'hongdao', b: 'licun', f: 1.1 }]),
        goals: [{ id: 'qd-g3', type: 'connect', months: 48, reward: 40000, title: '青岛北站', desc: '青岛北站启用后，高铁和城际的旅客都要从李沧西边进城。连接青岛北站、安顺路与胜利桥。', anchors: [sa('青岛北站'), sa('安顺路'), sa('胜利桥')].filter(Boolean) }] },
      { id: 'qd-e4', from: 2018, name: '地铁成网与胶东机场', tag: '史实',
        summary: '史实：2018 年 6 月上合组织峰会在青岛举行，年底济青高铁与青连铁路通车；2020 年底地铁 8 号线北段经海底隧道接通红岛，2021 年 8 月胶东国际机场启用、流亭机场关闭，年底地铁 1 号线全线通车；2020—2022 年疫情。估算：人口增长放缓，岗位继续向金家岭、红岛与西海岸转移；跨湾通勤继续增加。',
        grow: { pop: { hongdao: 1.6, jinjialing: 1.3, huangdao_kfq: 1.4, xuejiadao: 1.4, lingshanwei: 1.4, jiaonan: 1.5, jz_core: 1.2, jiaozhou: 1.4, airport: 1.6, laocheng: 0.8 },
          jobs: { hongdao: 1.6, jjl_fin: 1.8, jinjialing: 1.4, huangdao_kfq: 1.3, jiaonan: 1.4, tieshan: 1.2, jiaozhou: 1.4, dagang: 1.3, airport: 1.6, laocheng: 0.9 } },
        relocate: { pop: { laocheng: 0.0002 } },
        demand: { decayHW: 1.08, lz: 1.08, hub: 1.05 }, corridors: bay(0.7, 0.85, 1.1).concat([{ a: 'hongdao', b: 'licun', f: 1.1 }, { a: 'jiaozhou', b: 'hongdao', f: 1.1 }]),
        goals: [{ id: 'qd-g4', type: 'connect', months: 48, reward: 45000, title: '红岛', desc: '红岛的高新区建起了会展中心和住区，上班的人越来越多。连接红岛火车站、健康中心与健身中心。', anchors: [sa('红岛火车站'), sa('健康中心'), sa('健身中心')].filter(Boolean) }] },
      { id: 'qd-e5', from: 2027, name: '模拟未来', tag: '模拟',
        summary: '模拟：此后的发展按模型推演，不代表真实历史。估算：人口缓慢增长，红岛、西海岸与胶东机场一带继续加密，跨湾通勤稳定在同等距离的七成左右。',
        grow: { pop: { hongdao: 1.3, huangdao_kfq: 1.2, jiaozhou: 1.2 }, jobs: { hongdao: 1.3, jjl_fin: 1.3, jiaozhou: 1.2 } },
        demand: { lz: 1.1 }, corridors: bay(0.72, 0.85, 1.1) },
    ],
    briefing: {
      lead: '2000 年的青岛约有三百九十五万人住在地图范围里，城里还没有地铁。胶州湾把城市分成两半：东岸是老城、东部新区和沿胶济铁路的老工业区，西岸沿前湾港、黄岛开发区和灵山湾一路延伸到胶南。两岸之间只有绕湾的高速公路和轮渡。2011 年大桥和海底隧道会改变两岸的往来，港口、新区和大型活动会一次次改变客流。第一条线修在哪里、要不要提前跨海，由你来决定。',
      modes: [['metro', '地铁', '尚无地铁。真实的地铁 3 号线 2015 年底起通车，本局由你规划，真实线路不会自动出现。'], ['bus', '公交与私家车', '2000 年的青岛以公交为主，老城的坡道多、道路窄，私家车随后迅速增加。'], ['ferry', '轮渡', '青岛—黄岛轮渡开局就在，2011 年大桥和隧道通车后客流下降、班次减少。'], ['rail', '城际铁路', '2014 年青荣城际通车，从青岛站经青岛北站开往即墨，和地铁抢北部的乘客。'], ['plane', '机场', '流亭机场开局就在，2021 年 8 月迁往胶州的胶东国际机场。']],
    },
    // 流亭机场：2021 年 8 月关闭（closeYear + 7/12 即 8 月），跑道取 OSM 两端的停止道
    airport: { name: '流亭机场', closeYear: 2021, buildable: 'underground', runway: [ll(36.2510, 120.3793), ll(36.2811, 120.3698)] },
    linkRoadYears: true,
    // 胶东国际机场的两条跑道（OSM），2021 年 8 月启用
    runways: [
      { a: ll(36.3812736, 120.0932078), b: ll(36.3503187, 120.1053798), from: 2021.6 },
      { a: ll(36.3710085, 120.0717213), b: ll(36.3400792, 120.0838331), from: 2021.6 },
    ],
    // 接缝两侧共用街镇边界。下方两小块多边形保留原图边缘零星陆格在合并飞地后的归属。
    seam: [32, 0, 228, 196],
    facPopRef: 6.5e6,
    buildArea: { core: 'laocheng', links: { jihongtan: ['hongdao'], jiaozhou: ['shangma'] } },
    regions: [
      // 机场与风景区（真实边界或多边形优先于行政区）
      { id: 'airport', name: '流亭机场（机场片区）', poly: poly([[36.2840, 120.3650], [36.2840, 120.3745], [36.2760, 120.3790], [36.2640, 120.3855], [36.2500, 120.3855], [36.2480, 120.3800], [36.2480, 120.3740], [36.2600, 120.3690]]), open: 2022, plan: 'mix', note: '1982 年起的青岛民用机场，2021 年 8 月胶东国际机场启用后关闭，旧址规划为新城区（史实）；机场运营期间范围内也可以地下设站与地下穿越' },
      { id: 'jdair', name: '胶东国际机场', poly: poly([[36.3880, 120.0880], [36.3880, 120.1020], [36.3500, 120.1140], [36.3330, 120.0880], [36.3330, 120.0700], [36.3700, 120.0620]]), open: null, hub: true, empty: true, lockNote: '民用机场用地，不开发', note: '2021 年 8 月 12 日启用的胶东国际机场（史实）；重要交通枢纽：范围内可以地下设站与地下穿越' },
      { id: 'laoshan', name: '崂山风景名胜区', geo: { reserve: '崂山风景名胜区' }, poly: [[259, 120], [260, 120], [260, 121], [259, 121]], scenic: true, relief: 1132, open: null, note: '崂山主峰巨峰海拔约 1132 m，道教名山（史实）：地面不能开发' },
      { id: 'fushan', name: '浮山森林公园', geo: { reserve: '浮山森林公园' }, scenic: true, relief: 384, open: null, note: '市南、市北与崂山之间的浮山，城市绿心（史实）：地面不能开发' },
      { id: 'taipingshan', name: '太平山中央公园', geo: { reserve: '太平山中央公园' }, scenic: true, relief: 150, open: null, note: '太平山与中山公园一带，电视塔所在（史实）：地面不能开发' },
      // 港口与产业园（多边形）
      { id: 'dagang', name: '老港区（大港）', poly: poly([[36.0880, 120.3080], [36.0880, 120.3330], [36.0740, 120.3330], [36.0740, 120.3080]]), open: 2000, plan: 'port', note: '1898 年起建设的青岛老港区，2015 年起转型为邮轮母港（史实）' },
      { id: 'qianwan', name: '前湾港区', poly: poly([[36.0330, 120.1750], [36.0330, 120.2150], [36.0150, 120.2450], [35.9950, 120.2450], [35.9850, 120.2000], [35.9900, 120.1700], [36.0200, 120.1650]]), open: 2000, plan: 'port', note: '黄岛的前湾港区，2000 年代起成为青岛港的集装箱与原油码头（史实）' },
      { id: 'zhongde', name: '中德生态园', poly: poly([[36.0900, 120.0450], [36.0900, 120.1000], [36.0450, 120.1000], [36.0450, 120.0450]]), open: 2010, plan: 'newtown', note: '2010 年起中德两国合作建设的生态园区（史实）' },
      { id: 'jjl_fin', name: '金家岭金融区', poly: poly([[36.1200, 120.4380], [36.1200, 120.4620], [36.0980, 120.4620], [36.0980, 120.4380]]), open: 2000, plan: 'mix', note: '中韩与金家岭两个街道之间的金融区，2014 年 2 月起建设财富管理金融综合改革试验区核心区（史实）' },
      // 街道、镇（OSM 8 级）
      { id: 'laocheng', name: '老城（中山路）', streets: ['中山路街道', '江苏路街道', '云南路街道', '八大峡街道', '即墨路街道', '辽宁路街道'], open: 2000, plan: 'oldmix', note: '德占时期规划的老城，中山路、劈柴院、天主教堂与栈桥（史实）' },
      { id: 'badaguan', name: '八大关与汇泉湾', streets: ['八大关街道'], open: 2000, plan: 'res', note: '1930 年代的别墅区与第一海水浴场（史实）' },
      { id: 'xianggang', name: '东部新区（香港中路）', streets: ['湛山街道', '八大湖街道', '金门路街道', '金湖路街道', '香港中路街道', '珠海路街道'], open: 2000, plan: 'mix', note: '1994 年市政府东迁后兴起的东部新区，五四广场与香港中路商务区（史实）' },
      { id: 'taidong', name: '台东与大港', streets: ['台东街道', '登州路街道', '延安路街道', '镇江路街道', '大港街道', '海伦路街道', '阜新路街道'], open: 2000, plan: 'mix', note: '市北的老商业中心台东与啤酒厂（史实）' },
      { id: 'shibei', name: '市北东部（浮山后）', streets: ['宁夏路街道', '敦化路街道', '辽源路街道', '合肥路街道', '浮山新区街道', '双山街道'], open: 2000, plan: 'res', note: '1990 年代起成片建设的浮山后等新住区（史实）' },
      { id: 'sifang', name: '四方', streets: ['四方街道', '兴隆路街道', '湖岛街道', '水清沟街道', '洛阳路街道', '开平路街道', '河西街道'], open: 2000, plan: 'resind', note: '沿胶济铁路的老工业区，四方机厂所在（史实）' },
      { id: 'licun', name: '李村', streets: ['李村街道', '虎山路街道', '浮山路街道', '振华路街道'], open: 2000, plan: 'mix', note: '李沧的商业中心，李村大集所在（史实）' },
      { id: 'cangkou', name: '沧口与楼山', streets: ['沧口街道', '兴华路街道', '兴城路街道', '楼山街道', '湘潭路街道'], open: 2000, plan: 'ind', note: '青岛钢铁厂、碱厂与纺织厂所在的老工业区，2015 年前后老厂外迁（史实）' },
      { id: 'shiyuan', name: '世园与九水', streets: ['世园街道', '九水街道'], open: 2003, plan: 'res', note: '李沧东部的百果山一带，2014 年世园会会址（史实）' },
      { id: 'jinjialing', name: '金家岭', streets: ['金家岭街道'], open: 2000, plan: 'mix', note: '崂山区的中心，2014 年起建设金家岭金融区（史实）' },
      { id: 'zhonghan', name: '中韩（崂山高科园）', streets: ['中韩街道'], open: 2000, plan: 'resind', note: '海尔总部与崂山高科技工业园（史实）' },
      { id: 'laoshan_v', name: '崂山山间与沿海', streets: ['沙子口街道', '北宅街道', '王哥庄街道'], open: 2005, plan: 'res', note: '崂山脚下的渔村与茶园（史实）' },
      { id: 'chengyang', name: '城阳', streets: ['城阳街道', '夏庄街道', '惜福镇街道'], open: 2000, plan: 'res', note: '1994 年设区的城阳城区（史实）' },
      { id: 'liuting', name: '流亭', streets: ['流亭街道'], open: 2000, plan: 'resind', note: '流亭机场周边（史实）' },
      { id: 'jihongtan', name: '棘洪滩', streets: ['棘洪滩街道'], open: 2003, plan: 'ind', note: '高速列车制造基地所在（史实）' },
      { id: 'hongdao', name: '红岛与河套（高新区）', streets: ['红岛街道', '河套街道'], open: 2006, plan: 'newtown', note: '胶州湾北岸的渔村与盐田，2000 年代后期起建设青岛高新区（史实）' },
      { id: 'shangma', name: '上马', streets: ['上马街道'], open: 2008, plan: 'res' },
      { id: 'jimo', name: '即墨城区', streets: ['通济街道', '环秀街道', '潮海街道'], open: 2000, plan: 'mix', note: '即墨老城与城区（史实）' },
      { id: 'jimo_out', name: '即墨其余', streets: ['大信街道', '龙泉街道', '龙山街道', '蓝村街道'], open: 2008, plan: 'res' },
      { id: 'lanke', name: '蓝色硅谷（鳌山卫与温泉）', streets: ['鳌山卫街道', '温泉街道'], open: 2010, plan: 'newtown', note: '2012 年前后起建设的蓝色硅谷核心区（史实）' },
      { id: 'jiaozhou', name: '胶州东部', streets: ['胶东街道', '阜安街道', '三里河街道', '九龙街道', '胶莱街道', '李哥庄镇'], open: 2005, plan: 'res', note: '胶州城区东部与胶东国际机场一带（史实）' },
      { id: 'huangdao_kfq', name: '黄岛开发区', streets: ['长江路街道', '辛安街道'], open: 2000, plan: 'mix', note: '1984 年设立的青岛经济技术开发区，2014 年起属西海岸新区（史实）' },
      { id: 'huangdao_old', name: '黄岛老城与油港', streets: ['黄岛街道'], open: 2000, plan: 'resind', note: '黄岛轮渡、原油码头与炼化基地所在（史实）' },
      { id: 'xuejiadao', name: '薛家岛', streets: ['薛家岛街道'], open: 2003, plan: 'res', note: '凤凰岛旅游度假区与金沙滩（史实）' },
      { id: 'hongshiya', name: '红石崖', streets: ['红石崖街道'], open: 2005, plan: 'ind' },
      { id: 'lingzhushan', name: '灵珠山', streets: ['灵珠山街道'], poly: [[32, 192], [39, 192], [39, 196], [32, 196]], open: 2008, plan: 'res', note: '小珠山脚下的大学城（史实）' },
      { id: 'lingshanwei', name: '灵山卫', streets: ['灵山卫街道'], open: 2008, plan: 'res' },
      { id: 'wangtai', name: '王台', streets: ['王台街道'], open: 2008, plan: 'res' },
      // 西海岸与胶州（第 2 版）
      { id: 'tangdao', name: '唐岛湾国家湿地公园', geo: { reserve: '唐岛湾国家湿地公园' }, scenic: true, relief: 0, open: null },
      { id: 'zhushan', name: '珠山国家森林公园', geo: { reserve: '珠山国家森林公园' }, scenic: true, relief: 724, open: null },
      { id: 'jz_core', name: '胶州老城', streets: ['中云街道'], open: 2000, plan: 'mix' },
      { id: 'jz_north', name: '胶北与胶西', streets: ['胶北街道', '胶西街道'], open: 2008, plan: 'resind' },
      { id: 'yanghe', name: '洋河', streets: ['洋河镇'], open: 2008, plan: 'res' },
      { id: 'jiaonan', name: '胶南城区与隐珠', streets: ['珠海街道', '隐珠街道'], open: 2005, plan: 'mix' },
      { id: 'tieshan', name: '胶南北部与铁山', streets: ['胶南街道', '铁山街道', '宝山镇'], open: 2010, plan: 'resind' },
    ],
    defaultRegion: { id: 'outer', name: '胶州湾周边其他地方', open: 2008, plan: 'res', sim: true },
    plans: CM.DATA.plans,
    // 2000 年人口与就业中心（估算，人/km²；r 约为影响半径 km）。地图范围约 395 万人
    centers: [
      at(36.0680, 120.3170, { pop: 30000, jobs: 70000, r: 1.2 }),   // 中山路、老城
      at(36.0830, 120.3500, { pop: 32000, jobs: 40000, r: 1.3 }),   // 台东
      at(36.0700, 120.3400, { pop: 26000, jobs: 20000, r: 1.2 }),   // 观象山、大学路
      at(36.1050, 120.3450, { pop: 22000, jobs: 35000, r: 1.5 }),   // 四方、海云庵
      at(36.0640, 120.3850, { pop: 15000, jobs: 45000, r: 1.5 }),   // 香港中路、五四广场
      at(36.0750, 120.3750, { pop: 26000, jobs: 15000, r: 1.5 }),   // 江西路、宁夏路
      at(36.0560, 120.3450, { pop: 8000, jobs: 8000, r: 1.0 }),     // 八大关、汇泉
      at(36.1000, 120.4000, { pop: 14000, jobs: 6000, r: 1.6 }),    // 浮山后、辽阳路
      at(36.1600, 120.4200, { pop: 18000, jobs: 20000, r: 1.5 }),   // 李村
      at(36.1880, 120.3850, { pop: 14000, jobs: 18000, r: 1.5 }),   // 沧口
      at(36.2150, 120.3800, { pop: 6000, jobs: 10000, r: 1.2 }),    // 楼山、青钢
      at(36.1370, 120.4200, { pop: 4000, jobs: 18000, r: 1.5 }),    // 崂山高科园、海尔
      at(36.3050, 120.3950, { pop: 9000, jobs: 6000, r: 1.4 }),     // 城阳
      at(36.2650, 120.4000, { pop: 5000, jobs: 5000, r: 1.0 }),     // 流亭
      at(35.9800, 120.1800, { pop: 8000, jobs: 12000, r: 1.6 }),    // 黄岛开发区
      at(36.0450, 120.2200, { pop: 7000, jobs: 9000, r: 1.2 }),     // 黄岛老城、轮渡
      at(35.9950, 120.2500, { pop: 3000, jobs: 2000, r: 1.0 }),     // 薛家岛
      at(36.3900, 120.4500, { pop: 9000, jobs: 5000, r: 1.4 }),     // 即墨
      at(36.2800, 120.0500, { pop: 4000, jobs: 3000, r: 1.2 }),     // 胶州东部
      at(36.2100, 120.2600, { pop: 2000, jobs: 1000, r: 1.0 }),     // 红岛
      at(36.2890, 119.9990, { pop: 9500, jobs: 18000, r: 1.75 }),   // 胶州老城
      at(36.0720, 120.0030, { pop: 3000, jobs: 4500, r: 1.0 }),    // 王台
      at(35.9539, 120.1820, { pop: 5000, jobs: 8500, r: 1.25 }),   // 长江路与井冈山路
      at(35.9250, 120.1350, { pop: 3500, jobs: 4500, r: 1.2 }),    // 灵山卫
      at(35.8910, 120.0310, { pop: 4500, jobs: 7000, r: 1.3 }),    // 隐珠
      at(35.8820, 119.9960, { pop: 8000, jobs: 13000, r: 1.55 }),   // 胶南老城
    ],
    rural: { pop: 300, jobs: 60, out: { box: [32, 0, 228, 196], k: 0.55 } },
    growOut: { box: [32, 0, 228, 196], pop: 0.8, jobs: 0.9 },
    // 道路通车年份（史实参考，部分为约数）：胶州湾大桥、海底隧道与大桥的接线 2011 年 6 月 30 日通车（青兰高速在图内的路段就是大桥及其接线）；胶东机场高速随新机场启用。
    // 「青岛胶州湾」「跨海大桥」为前缀，匹配隧道、大桥与高架接线的各个路段；北岸的济青高速（青银高速，1993 年）与绕湾的胶州湾高速（青新高速，1995 年）开局就在；没有写的道路随片区开放
    roadYears: { '胶州湾大桥': 2011.5, '青岛胶州湾': 2011.5, '跨海大桥': 2011.5, '青兰高速': 2011.5, '红岛连接线': 2011.5, '青岛新机场高速': 2021.55, '青银高速': 2000, '青新高速': 2000 },
    bridgeYears: {}, bridgeDefaultYear: 2000,
    // 铁路线开通年份（史实参考，部分为约数）：胶济客专 2008 年 12 月，青荣城际 2014 年 12 月，济青高铁与青连铁路 2018 年 12 月
    railYears: { '胶新线': 2003.97, '胶新疏解线': 2003.97, '胶济客专线': 2008.97, '青荣城际线': 2014.99, '胶荣联络线': 2014.99, '济青高速线': 2018.98, '青盐线': 2018.98, '红岛动走': 2018.98, '红岛发车线': 2018.98, '疃村联络线': 2018.98, '胶州北直通线': 2018.98, '胶州北联络线': 2018.98 },
    simRoads: [],
    landmarks: [
      Object.assign(at(36.05996, 120.31487), { id: 'qd_zhanqiao', name: '栈桥与回澜阁', w: 40, d: 440, year: 1931, kind: 'pagoda', h: 14, shore: true }),   // 锚点为 OSM 栈桥中段，回澜阁在南端
      Object.assign(at(36.06799, 120.31560), { id: 'qd_church', name: '圣弥爱尔大教堂（天主教堂）', w: 40, d: 70, year: 1934, kind: 'church', h: 56 }),
      Object.assign(at(36.06510, 120.32311), { id: 'qd_jiangsu', name: '江苏路基督教堂', w: 30, d: 50, year: 1910, kind: 'church', h: 39 }),
      Object.assign(at(36.06462, 120.31943), { id: 'qd_governor', name: '德国总督府旧址', w: 80, d: 40, year: 1906, kind: 'colonial', h: 22 }),
      Object.assign(at(36.04999, 120.34840), { id: 'qd_huashilou', name: '花石楼', w: 20, d: 20, year: 1932, kind: 'colonial', h: 20, shore: true }),
      Object.assign(at(36.05330, 120.31876), { id: 'qd_lighthouse', name: '小青岛灯塔', w: 8, d: 8, year: 1900, kind: 'tower', h: 16, shore: true }),
      Object.assign(at(36.06147, 120.32224), { id: 'qd_tianhou', name: '天后宫', w: 60, d: 80, rot: 90, year: 1467, kind: 'temple', h: 10 }),
      Object.assign(at(36.06438, 120.35936), { id: 'qd_zhanshan', name: '湛山寺', w: 80, d: 160, rot: 90, year: 1945, kind: 'temple', h: 20 }),
      Object.assign(at(36.06886, 120.35025), { id: 'qd_tvtower', name: '青岛电视塔', w: 40, d: 40, year: 1994, kind: 'tvtower', h: 232 }),
      Object.assign(at(36.06121, 120.38015), { id: 'qd_maywind', name: '五月的风', w: 30, d: 30, year: 1997, kind: 'tower', h: 30, shore: true }),
      Object.assign(at(36.05277, 120.38937), { id: 'qd_aofan', name: '奥帆中心', w: 300, d: 200, year: 2008, kind: 'expo', h: 20, shore: true }),
      Object.assign(at(36.05649, 120.36456), { id: 'qd_haitian', name: '海天中心', w: 70, d: 70, year: 2021, kind: 'skyscraper', h: 369 }),
      Object.assign(at(36.07897, 120.34198), { id: 'qd_beer', name: '青岛啤酒博物馆（啤酒厂）', w: 140, d: 100, year: 1903, kind: 'colonial', h: 20 }),
      Object.assign(at(36.06310, 120.30745), { id: 'qd_station', name: '青岛站', w: 160, d: 60, year: 1901, kind: 'rail', h: 30 }),
      Object.assign(at(36.16924, 120.36806), { id: 'qd_north', name: '青岛北站', w: 400, d: 180, rot: 90, year: 2014, kind: 'rail', h: 40 }),
      Object.assign(at(36.08494, 120.31259), { id: 'qd_cruise', name: '青岛邮轮母港客运中心', w: 200, d: 80, year: 2015, kind: 'hall', h: 20, shore: true }),
      Object.assign(at(36.05805, 120.34330), { id: 'qd_tiantai', name: '天泰体育场', w: 190, d: 150, year: 1933, kind: 'stadium' }),
      Object.assign(at(36.10319, 120.44032), { id: 'qd_sports', name: '青岛体育中心（国信体育场）', w: 260, d: 220, year: 2000, kind: 'stadium' }),
      Object.assign(at(36.10445, 120.46791), { id: 'qd_expoctr', name: '青岛国际会展中心', w: 400, d: 200, year: 2000, kind: 'expo', h: 25 }),
      Object.assign(at(36.09867, 120.46933), { id: 'qd_theatre', name: '青岛大剧院', w: 180, d: 120, year: 2010, kind: 'hall', h: 30 }),
      Object.assign(at(36.06862, 120.43752), { id: 'qd_polar', name: '青岛极地海洋公园', w: 300, d: 250, year: 2006, kind: 'themepark', shore: true }),
      Object.assign(at(36.19993, 120.49142), { id: 'qd_expo14', name: '青岛世界园艺博览园', w: 1200, d: 900, year: 2014, kind: 'garden' }),
      Object.assign(at(36.06376, 120.33242), { id: 'qd_ouc', name: '中国海洋大学（鱼山校区）', w: 600, d: 500, year: 2000, kind: 'campus', style: 'classic' }),
    ],
    facilities: [
      // 机场
      { id: 'qd_tao', n: '青岛流亭国际机场', t: 'air', at: ll(36.26545, 120.38186), rw: [ll(36.2510, 120.3793), ll(36.2811, 120.3698)], y1: [2021, 8],
        pax: [[2000, 0.4], [2005, 0.7], [2010, 1.1], [2015, 1.6], [2019, 2.0], [2020.1, 2.0], [2020.25, 0.6], [2021, 1.6], [2021.6, 1.5]], note: '1982 年起的民用机场，2021 年 8 月 12 日航班全部转场到胶东国际机场后关闭（史实）；客流为估算。' },
      { id: 'qd_jd', n: '青岛胶东国际机场', t: 'air', at: ll(36.36245, 120.08794), rw: [ll(36.3812736, 120.0932078), ll(36.3503187, 120.1053798)], y0: [2021, 8],
        pax: [[2021.6, 1.4], [2022, 1.0], [2023, 1.8], [2030, 2.4], [2040, 2.8]], note: '2021 年 8 月 12 日启用，在胶州东部，离老市区约 40 km（史实）；客流为估算。' },
      // 火车站与邮轮码头（轮渡码头的客流由轮渡背景线承担）
      { id: 'qd_station_f', n: '青岛站', t: 'rail', lm: 'qd_station', pax: [[2000, 2.2], [2008.6, 2.6], [2014.9, 3.2], [2015, 2.6], [2019, 3], [2020.1, 3], [2020.25, 1], [2023, 3], [2030, 3.2]], note: '1901 年建成的胶济铁路起点站，2008 年奥运前改建（史实）；客流为估算。' },
      { id: 'qd_north_f', n: '青岛北站', t: 'rail', lm: 'qd_north', y0: [2014, 12], pax: [[2014.95, 1], [2019, 3.5], [2020.1, 3.5], [2020.25, 1.2], [2023, 4], [2030, 4.5]], note: '2014 年 12 月启用，青荣城际、济青高铁与青连铁路的主要车站（史实）；客流为估算。' },
      { id: 'qd_hongdao_f', n: '红岛站', t: 'rail', at: stAt('红岛', 36.24607, 120.18643), y0: [2018, 12], pax: [[2019, 0.4], [2023, 0.6], [2030, 0.8]], note: '2018 年 12 月随济青高铁启用（史实）；客流为估算。' },
      { id: 'qd_jimo_f', n: '即墨北站', t: 'rail', at: stAt('即墨北', 36.4040, 120.3890), y0: [2014, 12], pax: [[2015, 0.3], [2023, 0.5], [2030, 0.6]], note: '2014 年 12 月随青荣城际启用（史实）；客流为估算。' },
      { id: 'qd_jzn_f', n: '胶州北站', t: 'rail', at: stAt('胶州北', 36.39597, 120.05044), y0: [2018, 12], pax: [[2019, 0.3], [2023, 0.5], [2030, 0.6]], note: '2018 年 12 月随济青高铁启用（史实，年份为近似）；客流为估算。' },
      { id: 'qd_cruise_f', n: '青岛邮轮母港', t: 'port', lm: 'qd_cruise', y0: [2015, 5], pax: [[2015.4, 0.05], [2019, 0.12], [2020.2, 0], [2023.5, 0.05], [2030, 0.12]], note: '2015 年 5 月在老港区 6 号码头开港（史实）；客流为估算。' },
      // 大学
      { id: 'qd_ouc_f', n: '中国海洋大学（鱼山校区）', t: 'uni', lm: 'qd_ouc', w: 0.02 },
      { id: 'qd_ouc_ls', n: '中国海洋大学（崂山校区）', t: 'uni', at: ll(36.16126, 120.49475), y0: [2006, 9], w: 0.03, note: '约 2006 年起启用（史实，年份为近似）。' },
      { id: 'qd_qdu', n: '青岛大学', t: 'uni', at: ll(36.07168, 120.41703), w: 0.03 },
      { id: 'qd_qust', n: '青岛科技大学（崂山校区）', t: 'uni', at: ll(36.12092, 120.47426), w: 0.025 },
      { id: 'qd_qut', n: '青岛理工大学（市北校区）', t: 'uni', at: ll(36.09986, 120.36575), w: 0.015 },
      { id: 'qd_sdust', n: '山东科技大学（青岛校区）', t: 'uni', at: ll(36.00153, 120.11545), y0: [2004, 9], w: 0.03, note: '约 2004 年起主校区迁到黄岛（史实，年份为近似）。' },
      // 医院
      { id: 'qd_central', n: '青岛市中心医院', t: 'hosp', at: ll(36.13953, 120.37182), w: 0.02 },
      { id: 'qd_qdfy_e', n: '青岛大学附属医院（崂山院区）', t: 'hosp', at: ll(36.10109, 120.44920), w: 0.03 },
      { id: 'qd_qdfy_w', n: '青岛大学附属医院（西海岸院区）', t: 'hosp', at: ll(35.98723, 120.15130), w: 0.02 },
      // 商业与商务
      { id: 'qd_taidong', n: '台东商业步行街', t: 'shop', at: ll(36.08243, 120.35091), w: 0.03, note: '威海路步行街与台东夜市（史实）。' },
      { id: 'qd_zhongshan', n: '中山路与劈柴院', t: 'shop', at: ll(36.07128, 120.31311), tour: true, w: [[2000, 0.025], [2010, 0.02], [2020, 0.02]], note: '青岛最早的商业街，2000 年代后随商业中心东移而衰落（史实）。' },
      { id: 'qd_licun_s', n: '李村商圈', t: 'shop', at: ll(36.15901, 120.41819), w: 0.02 },
      { id: 'qd_hisense', n: '海信广场', t: 'shop', at: ll(36.06002, 120.39103), y0: [2008, 1], w: 0.01, note: '约 2008 年开业（史实，年份为近似）。' },
      { id: 'qd_mixc', n: '万象城', t: 'shop', at: ll(36.06712, 120.37280), y0: [2015, 4], w: 0.015 },
      { id: 'qd_xg_cbd', n: '香港中路商务区', t: 'cbd', at: ll(36.06547, 120.39121), w: [[2000, 0.02], [2010, 0.03], [2020, 0.035]] },
      { id: 'qd_jjl_cbd', n: '金家岭金融区', t: 'cbd', at: ll(36.11321, 120.44740), y0: [2014, 2], w: [[2014.1, 0.004], [2020, 0.015], [2030, 0.025]], note: '2014 年 2 月起建设的财富管理金融综合改革试验区核心区（史实）。' },
      // 景点
      { id: 'qd_zhanqiao_f', n: '栈桥', t: 'scenic', lm: 'qd_zhanqiao', tour: true, w: 0.016 },
      { id: 'qd_badaguan', n: '八大关', t: 'scenic', at: ll(36.05343, 120.34583), tour: true, w: 0.012 },
      { id: 'qd_beach1', n: '第一海水浴场', t: 'scenic', at: ll(36.05688, 120.33611), tour: true, w: 0.012 },
      { id: 'qd_church_f', n: '天主教堂', t: 'scenic', lm: 'qd_church', tour: true, w: 0.006 },
      { id: 'qd_lighthouse_f', n: '小青岛', t: 'scenic', lm: 'qd_lighthouse', tour: true, w: 0.004 },
      { id: 'qd_beer_f', n: '青岛啤酒博物馆', t: 'scenic', lm: 'qd_beer', y0: [2003, 8], tour: true, w: 0.008, note: '2003 年 8 月在老啤酒厂开馆（史实）。' },
      { id: 'qd_maywind_f', n: '五四广场与五月的风', t: 'scenic', lm: 'qd_maywind', tour: true, w: 0.012 },
      { id: 'qd_aofan_f', n: '奥帆中心', t: 'scenic', at: AOFAN, noModel: true, y0: [2008, 9], tour: true, w: 0.01 },
      { id: 'qd_polar_f', n: '青岛极地海洋公园', t: 'scenic', lm: 'qd_polar', y0: [2006, 7], tour: true, w: 0.01 },
      { id: 'qd_aquarium', n: '青岛海底世界', t: 'scenic', at: ll(36.05682, 120.33043), tour: true, w: 0.006 },
      { id: 'qd_shilaoren', n: '石老人海水浴场', t: 'scenic', at: ll(36.09122, 120.46450), tour: true, w: 0.008 },
      { id: 'qd_xinhao', n: '信号山公园', t: 'scenic', at: ll(36.06639, 120.32656), tour: true, w: 0.003 },
      { id: 'qd_tvtower_f', n: '青岛电视塔', t: 'scenic', lm: 'qd_tvtower', tour: true, w: 0.004 },
      { id: 'qd_tianhou_f', n: '天后宫', t: 'scenic', lm: 'qd_tianhou', tour: true, w: 0.003 },
      { id: 'qd_beijiushui', n: '崂山北九水', t: 'scenic', at: ll(36.24028, 120.56880), tour: true, w: 0.005 },
      { id: 'qd_yangkou', n: '崂山仰口', t: 'scenic', at: ll(36.23800, 120.66195), tour: true, w: 0.004 },
      { id: 'qd_expo14_f', n: '青岛世界园艺博览园', t: 'scenic', lm: 'qd_expo14', y0: [2014, 4], tour: true, w: 0.005 },
      // 公园
      { id: 'qd_zhongshan_p', n: '中山公园', t: 'park', at: ll(36.06615, 120.34836), w: 0.008 },
      { id: 'qd_licun_p', n: '李村公园', t: 'park', at: ll(36.16828, 120.41742), w: 0.004 },
      { id: 'qd_cy_p', n: '城阳世纪公园', t: 'park', at: ll(36.28498, 120.38832), w: 0.004 },
      // 体育与会展
      { id: 'qd_tiantai_f', n: '天泰体育场', t: 'stadium', lm: 'qd_tiantai', w: 0.006 },
      { id: 'qd_sports_f', n: '青岛体育中心', t: 'stadium', lm: 'qd_sports', w: 0.006 },
      { id: 'qd_expoctr_f', n: '青岛国际会展中心', t: 'venue', lm: 'qd_expoctr', w: 0.01 },
      { id: 'qd_theatre_f', n: '青岛大剧院', t: 'venue', lm: 'qd_theatre', w: 0.004 },
      // v4.1 补充的中心城区外设施（位置取 OSM）
      { id: 'qd_jimo', n: '即墨古城', t: 'scenic', at: ll(36.38817, 120.46291), y0: 2016, tour: true, w: 0.004, note: '按明清格局重建的古城，约 2016 年开放（史实，年份为近似）。' },
      { id: 'qd_fantawild', n: '方特梦幻王国', t: 'scenic', at: ll(36.20778, 120.27446), y0: 2014, tour: true, w: 0.006, note: '城阳红岛的主题乐园，约 2014 年开业（史实，年份为近似）。' },
      // 西海岸、胶州与崂山东麓。金沙滩取浴场边界内靠陆地一侧，旧设施顺序保持不变
      { id: 'qd_jz_f', n: '胶州站', t: 'rail', at: stAt('胶州', 36.2979, 119.9939), pax: [[2000, 0.25], [2010, 0.35], [2019, 0.25], [2030, 0.3]] },
      { id: 'qd_west_f', n: '青岛西站', t: 'rail', at: stAt('青岛西', 35.90268, 119.94985), y0: [2018, 12], pax: [[2018.95, 0.3], [2020, 0.5], [2020.25, 0.2], [2023, 0.7], [2030, 1]] },
      { id: 'qd_jz_p', n: '胶州公园', t: 'park', at: ll(36.29061, 120.01486), w: 0.004 },
      { id: 'qd_jgs', n: '井冈山路商圈', t: 'shop', at: stAt('井冈山路', 35.9539, 120.1822), w: [[2000, 0.005], [2014, 0.015], [2020, 0.018]] },
      { id: 'qd_upc', n: '中国石油大学（华东）唐岛湾校区', t: 'uni', at: ll(35.94276, 120.17081), y0: [2004, 8], w: 0.025 },
      { id: 'qd_golden', n: '金沙滩海水浴场', t: 'scenic', at: ll(35.96347, 120.24824), tour: true, noModel: true, w: 0.012 },
      { id: 'qd_movie', n: '东方影都', t: 'scenic', at: ll(35.91102, 120.10543), y0: 2018, tour: true, w: 0.008 },
      { id: 'qd_xiaoyu', n: '小鱼山公园', t: 'scenic', at: ll(36.05872, 120.33132), tour: true, w: 0.002 },
      { id: 'qd_taiqing', n: '太清宫', t: 'scenic', at: ll(36.14026, 120.67167), tour: true, w: 0.006 },
    ],
    // 场馆活动（v3.6 通用机制，facility.js 的 Fac.venueEvents）：活动月份场馆出现观众（枢纽方式，从全城前来），考验线路的运力
    venueEvents: [
      { id: 'sail08', n: '北京奥运会帆船比赛（奥帆中心）', at: AOFAN, from: 2008, to: 2008, m: 8, visit: 40000, note: '2008 年 8 月 9 日至 21 日奥运会帆船比赛、9 月残奥会帆船比赛在浮山湾举行（史实）；观众为估算' },
      { id: 'beer-a', n: '{y} 年青岛国际啤酒节（崂山国际啤酒城）', at: BEER_LS, from: 2000, to: 2011, m: 8, visit: [[2000, 50000], [2010, 70000], [2014, 70000]], note: '每年 8 月举办，2000 年代的主会场在崂山区的国际啤酒城（史实）；观众为估算' },
      { id: 'beer-a', n: '{y} 年青岛国际啤酒节（崂山世纪广场）', at: BEER_SJ, from: 2012, to: 2014, m: 8, visit: 70000, note: '2012 年起在崂山世纪广场举办，观众人数为估算' },
      { id: 'beer-b', n: '{y} 年青岛国际啤酒节（西海岸金沙滩啤酒城）', at: BEER_XHA, from: 2015, to: 2050, m: 8, visit: [[2015, 70000], [2019, 90000], [2020, 20000], [2021, 30000], [2022, 30000], [2023, 90000], [2050, 100000]], note: '约 2015 年起主会场移到西海岸的金沙滩啤酒城（史实，年份为近似），2020—2022 年疫情期间规模缩小；观众为估算' },
      { id: 'expo14', n: '2014 青岛世界园艺博览会', lm: 'qd_expo14', from: 2014, to: 2014, m: 5, months: 6, visit: 60000, note: '2014 年 4 月 25 日至 10 月 25 日在李沧百果山举办（史实）；观众为估算' },
    ],
    districtLabels: [],
    // 游客量（相对 2000 年）：2003 年非典、2020—2022 年疫情骤减，2008 年奥帆赛与 2014 年世园会前后增长较快
    tourism: [[2000, 1], [2003.2, 1.2], [2003.3, 0.6], [2004, 1.2], [2008, 1.8], [2010, 2.1], [2014, 2.8], [2019, 3.6], [2020.1, 3.6], [2020.2, 1], [2021, 2], [2022.2, 1.8], [2022.3, 1.2], [2023, 3.4], [2030, 4], [2040, 4.3]],
    // 旅游淡旺季（v3.8，Fac.seasonK）：12 个月的游客倍数，全年平均为 1；7、8 月海水浴场和啤酒节最旺，冬天最淡（估算）
    tourSeason: [0.46, 0.6, 0.6, 0.86, 1.06, 1.16, 1.78, 1.98, 1.22, 1.18, 0.6, 0.5],
    bg: { name: '轮渡与城际铁路', share: [[2000, 0]], speed: [[2000, 40]], wait: [[2000, 15]], maxShare: 0.85, waitCap: 30,
      // 轮渡与城际铁路平均每次的票价（估算，当年元）
      fares: { ferry: [[2000, 6], [2010, 7], [2020, 8], [2040, 10]], rail: [[2014, 8], [2020, 10], [2040, 12]] }, lines: BG_LINES },
    // 代表性的渡轮（三维画面）：航线取 OSM 渡轮航线，端点贴岸
    bgViz: { ferries: [{ name: '轮渡（青岛—黄岛）', piers: ['青岛轮渡站', '黄岛轮渡站'], n: 3, color: '#f4f1e8', pts: FERRY_PTS }] },
    // 纪事（只能在末尾追加：已发生记录按序号保存）
    events: [
      { y: 2000, m: 1, tag: '史实', title: '2000 年的青岛', desc: '地图范围约 395 万人（估算）。城里还没有地铁，老城的中山路和台东是传统的商业中心，香港中路一带的东部新区正在长高；胶州湾西岸的黄岛开发区要坐轮渡或绕湾一个多小时才能到。' },
      { y: 2003, m: 8, tag: '史实', title: '啤酒博物馆开馆', desc: '登州路的青岛啤酒老厂房改建为啤酒博物馆，成为外地游客必到的景点。' },
      { y: 2006, m: 8, tag: '史实', title: '奥帆赛测试赛', desc: '奥帆中心建成并举办第一次测试赛，浮山湾的帆船越来越多，五四广场一带成了城市的新名片。' },
      { y: 2007, m: 8, tag: '史实', title: '奥帆赛倒计时一年', desc: '2008 年 8 月奥运会帆船比赛将在浮山湾举行，奥帆中心与五四广场一带每天都会有几万名观众。',
        task: { id: 'qd-ev1', type: 'eventShare', fac: 'sail08-2008', target: 0.3, rewardMonths: 1, venue: '奥帆中心', title: '奥帆赛的观众', desc: '2008 年 8 月奥运会帆船比赛在浮山湾举行，每天有几万名观众前往奥帆中心。比赛期间让三成的观众坐地铁前往；五四广场一带设站、和老城与火车站连通都有帮助。' } },
      { y: 2008, m: 8, tag: '史实', title: '奥运会帆船比赛', desc: '8 月 9 日奥运会帆船比赛在浮山湾开赛，来自六十多个国家和地区的帆船运动员参赛。' },
      { y: 2008, m: 12, tag: '史实', title: '胶济客运专线通车', desc: '济南到青岛的胶济客运专线通车，动车两个多小时就到省城，青岛站的旅客越来越多。' },
      { y: 2009, m: 7, tag: '史实', title: '啤酒节的人潮', desc: '每年 8 月的国际啤酒节在崂山的国际啤酒城举办，十几天里有几百万人次入园，香港东路一到晚上就堵车。',
        task: { id: 'qd-ev2', type: 'eventShare', fac: 'beer-a-2010', target: 0.15, rewardMonths: 1, venue: '国际啤酒城', title: '啤酒节的观众', desc: '2010 年 8 月国际啤酒节在崂山的国际啤酒城举办。连接香港东路和海尔路交会处与东部新区，让一成五的观众坐地铁前往。' } },
      { y: 2011, m: 6, tag: '史实', title: '胶州湾大桥与海底隧道通车', desc: '6 月 30 日胶州湾大桥与胶州湾海底隧道同日通车，两岸的车程从一个多小时缩短到半小时左右，黄岛到东岸上班的人一下子多了起来，轮渡的乘客随之减少。' },
      { y: 2013, m: 4, tag: '史实', title: '世园会倒计时一年', desc: '2014 年 4 月至 10 月世界园艺博览会将在李沧的百果山举办，预计半年里有上千万人次参观。',
        task: { id: 'qd-ev3', type: 'eventShare', fac: 'expo14-2014', target: 0.25, rewardMonths: 2, venue: '世园会', title: '世园会的游客', desc: '2014 年 5 月至 10 月世园会每天有几万名游客。会期内让两成五的游客坐地铁前往；李村方向的线路要通到百果山一带。' } },
      { y: 2014, m: 4, tag: '史实', title: '世园会开幕', desc: '4 月 25 日青岛世界园艺博览会在李沧的百果山开幕，会期持续到 10 月 25 日。' },
      { y: 2014, m: 12, tag: '史实', title: '青岛北站与青荣城际启用', desc: '青岛北站启用，青荣城际同日通车，从青岛北站坐城际列车半小时就到即墨。' },
      { y: 2015, m: 12, tag: '史实', title: '史实背景：地铁 3 号线通车', desc: '青岛北站至双山的地铁 3 号线北段通车，青岛进入地铁时代；2016 年 12 月 3 号线全线贯通到青岛站。' },
      { y: 2016, m: 8, tag: '史实', title: '啤酒节在西海岸', desc: '国际啤酒节的主会场移到西海岸的金沙滩啤酒城，东岸的游客要过海去喝啤酒。',
        task: { id: 'qd-ev4', type: 'eventShare', fac: 'beer-b-2017', target: 0.15, rewardMonths: 1, venue: '金沙滩啤酒城', title: '过海去啤酒节', desc: '2017 年 8 月国际啤酒节在西海岸的金沙滩啤酒城举办，不少观众从东岸过海前往。啤酒节期间让一成五的观众坐地铁前往；跨海的线路和薛家岛一带的车站都有帮助。' } },
      { y: 2017, m: 12, tag: '史实', title: '史实背景：地铁 2 号线通车', desc: '芝泉路至李村公园的地铁 2 号线一期通车，沿东部新区和崂山的海边穿过香港中路。' },
      { y: 2018, m: 6, tag: '史实', title: '上合组织峰会', desc: '上海合作组织峰会在青岛国际会议中心举行，浮山湾一带的夜景灯光让游客蜂拥而至。' },
      { y: 2018, m: 12, tag: '史实', title: '济青高铁与青连铁路通车', desc: '济南到青岛的高速铁路与青岛到连云港的铁路同日通车，红岛站和胶州北站启用。' },
      { y: 2020, m: 2, tag: '史实', title: '新冠疫情', desc: '疫情期间写字楼、学校和商场关闭，游客几乎消失，地铁客流骤降。', fx: { demand: { hw: 0.6, sc: 0.4, sh: 0.6, lz: 0.4, hub: 0.3, months: 2, fade: 1 } } },
      { y: 2020, m: 12, tag: '史实', title: '史实背景：地铁 8 号线北段通车', desc: '胶东机场至青岛北站的地铁 8 号线北段通车，从海底隧道穿过胶州湾北部。' },
      { y: 2021, m: 8, tag: '史实', title: '胶东国际机场启用', desc: '8 月 12 日胶东国际机场启用，流亭机场同日关闭，几十年的老机场留给了城阳和李沧。' },
      { y: 2021, m: 12, tag: '史实', title: '史实背景：地铁 1 号线全线通车', desc: '地铁 1 号线全线通车，在团岛和薛家岛之间从海底穿过胶州湾湾口，东西两岸第一次有了直通的地铁。' },
      { y: 2022, m: 4, tag: '史实', title: '疫情防控', desc: '本地疫情反复，学校停课、商场关闭，地铁客流再次下降。', fx: { demand: { hw: 0.75, sc: 0.6, sh: 0.7, lz: 0.5, hub: 0.6, months: 1, fade: 1 } } },
      { y: 2027, m: 1, tag: '模拟', title: '进入模拟发展阶段', desc: '此后人口、道路和区域变化按模拟规则推演，不代表真实历史。' },
    ],
    // 本地历史主题任务：参考青岛的发展需求，不要求复刻真实线路走向（奖励单位按广州口径，乘 rewardScale）
    histTasks: [
      { id: 'qd1', appear: [2000, 1], deadline: [2009, 12], type: 'connect', reward: 50000, title: '老城与东部新区', desc: '市政府东迁后，老城的中山路和东部新区的香港中路之间每天有大批上班族往返，沿海的公交天天挤满。连接青岛站、汇泉广场与五四广场。', anchors: [sa('青岛站'), sa('汇泉广场'), sa('五四广场')] },
      { id: 'qd2', appear: [2003, 1], deadline: [2012, 12], type: 'connect', reward: 50000, title: '台东到李村', desc: '台东和李村是东岸南北两头的商业中心，中间夹着四方的老厂区，重庆路一到上下班就堵。连接台东、海泊桥与李村。', anchors: [sa('台东'), sa('海泊桥'), sa('李村')] },
      { id: 'qd3', appear: [2001, 7], deadline: [2008, 7], type: 'connect', reward: 50000, title: '奥帆中心', desc: '奥运会帆船比赛将在浮山湾举行，五四广场旁的奥帆中心要和城市连通。连接江西路、五四广场与奥帆中心。', anchors: [sa('江西路'), sa('五四广场'), { name: '奥帆中心', x: AOFAN[0], y: AOFAN[1], r: 3 }] },
      { id: 'qd4', appear: [2005, 1], deadline: [2015, 12], type: 'connect', reward: 55000, title: '流亭机场', desc: '流亭机场的旅客越来越多，去市区只能坐大巴或打车。连接李村、永平路与流亭。', anchors: [sa('李村'), sa('永平路'), sa('流亭')] },
      { id: 'qd5', appear: [2008, 1], deadline: [2016, 12], type: 'connect', reward: 50000, title: '东部海岸', desc: '东部新区一路向东铺到崂山，麦岛和石老人一带的住宅和海水浴场挤满了人。连接五四广场、麦岛与石老人浴场。', anchors: [sa('五四广场'), sa('麦岛'), sa('石老人浴场')] },
      { id: 'qd6', appear: [2010, 1], deadline: [2020, 12], type: 'coverage', target: 0.21, reward: 60000, title: '覆盖主要城区', desc: '步行 15 分钟可到达地铁站的人口不低于全图人口的 21%。' },
      { id: 'qd7', appear: [2011, 7], deadline: [2021, 12], type: 'connect', reward: 70000, title: '跨海地铁', desc: '大桥和隧道通车后，两岸的往来越来越多，但隧道一到早晚就堵。用一条地铁从海底穿过湾口，把老城和薛家岛连起来。连接青岛站、团岛与凤凰岛。', anchors: [sa('青岛站'), sa('团岛'), sa('凤凰岛')] },
      { id: 'qd8', appear: [2010, 1], deadline: [2014, 3], type: 'connect', reward: 50000, title: '世园会', desc: '2014 年的世园会在李沧东部的百果山举办，半年里有上千万人次参观。连接李村、下王埠与世博园。', anchors: [sa('李村'), sa('下王埠'), sa('世博园')] },
      { id: 'qd9', appear: [2012, 1], deadline: [2020, 12], type: 'connect', reward: 60000, title: '红岛高新区', desc: '胶州湾北岸的红岛建起了高新区，从李沧绕城阳过去要一个小时。连接青岛北站、大洋与红岛科技馆。', anchors: [sa('青岛北站'), sa('大洋'), sa('红岛科技馆')] },
      { id: 'qd10', appear: [2014, 6], deadline: [2022, 12], type: 'connect', reward: 55000, title: '西海岸新区', desc: '西海岸新区获批后，黄岛开发区南北拉长，从前湾港到长江路的公交天天挤满。连接抓马山、港头与嘉陵江西路。', anchors: [sa('抓马山'), sa('港头'), sa('嘉陵江西路')] },
      { id: 'qd11', appear: [2016, 1], deadline: [2021, 7], type: 'connect', reward: 60000, title: '胶东机场', desc: '新机场建在胶州，离老市区四十公里，要一条站距大、速度快的线。连接青岛北站、红岛火车站与胶东机场。', anchors: [sa('青岛北站'), sa('红岛火车站'), sa('胶东机场')] },
      { id: 'qd12', appear: [2012, 10], deadline: [2020, 12], type: 'connect', reward: 55000, title: '蓝色硅谷', desc: '即墨鳌山卫的蓝色硅谷迁来了海洋科研机构和大学校区，从崂山过去只有一条山路。连接苗岭路、浦里与鳌山卫。', anchors: [sa('苗岭路'), sa('浦里'), sa('鳌山卫')] },
      { id: 'qd13', appear: [2014, 6], deadline: [2024, 12], type: 'connect', reward: 65000, title: '沿灵山湾到胶南', desc: '沿海的新住区逐渐连成一片。连接井冈山路、灵山湾与双珠路，让胶南居民能坐地铁去黄岛开发区上班。', anchors: [sa('井冈山路'), sa('灵山湾'), sa('双珠路')] },
      { id: 'qd14', appear: [2018, 12], deadline: [2026, 12], type: 'connect', reward: 45000, title: '青岛西站接驳', desc: '青连铁路通车，西海岸有了新的铁路枢纽。连接隐珠、凤凰山路与青岛西站。', anchors: [sa('隐珠'), sa('凤凰山路'), anchor('青岛西站', 35.90268, 119.94985)] },
    ].map(function (t) { if (t.anchors) t.anchors = t.anchors.filter(Boolean); return t; }),
    dynTasks: [
      { id: 'qdd1', from: [2003, 1], to: [2016, 12], type: 'connect', months: 36, reward: 35000, title: '城阳到李沧', desc: '城阳的新住区越盖越多，住户大多在李沧和市区上班，308 国道天天堵车。连接正阳中路、流亭与仙家寨。', anchors: [sa('正阳中路'), sa('流亭'), sa('仙家寨')] },
      { id: 'qdd2', from: [2008, 1], to: [2020, 12], type: 'connect', months: 36, reward: 35000, title: '即墨进城', desc: '即墨城区的居民进城上班要先到城阳换车。连接环秀、东城与东郭庄。', anchors: [sa('环秀'), sa('东城'), sa('东郭庄')] },
      { id: 'qdd3', from: [2010, 1], to: [2024, 12], type: 'connect', months: 36, reward: 40000, title: '金家岭与高校', desc: '金家岭的写字楼和崂山的大学之间每天有大批上班族和学生往返。连接海安路、苗岭路与青岛科大。', anchors: [sa('海安路'), sa('苗岭路'), sa('青岛科大')] },
      { id: 'qdd4', from: [2008, 1], to: [2022, 12], type: 'connect', months: 36, reward: 35000, title: '薛家岛', desc: '薛家岛的凤凰岛度假区和新住区越来越热闹，进黄岛开发区只能坐公交。连接凤凰岛、山里与南北屯。', anchors: [sa('凤凰岛'), sa('山里'), sa('南北屯')] },
    ].map(function (t) { t.anchors = t.anchors.filter(Boolean); return t; }),
    taskNote: '历史主题任务参考青岛 2000 年起的发展需求（老城与东部新区、台东到李村、流亭机场、东部海岸、跨海地铁、红岛、西海岸新区、胶南、青岛西站、胶东机场与蓝色硅谷，以及奥帆赛、世园会和啤酒节的场馆接驳），不要求照搬真实线位；任务年份为大致的需求出现时间。',
    // 城市难题（可选挑战）
    scenarios: [
      { id: 'qd-sc1', theme: '青岛：跨海', title: '湾口两岸', type: 'budgetConnect', from: [2011, 7], to: [2026, 12], months: 72, rewardMonths: 3, budgetX: 1.3,
        anchors: [['中山路', 3], ['团岛', 3], ['凤凰岛', 3]],
        desc: '大桥和隧道通车后，两岸的往来越来越多。用有限的预算把老城和薛家岛接进同一条线，湾口的海底段最贵。',
        tips: ['海底段尽量走湾口最窄的地方', '团岛一侧的车站放在岸边', '薛家岛一侧可以先到凤凰岛，再向黄岛延伸'] },
      { id: 'qd-sc2', theme: '青岛：金家岭', title: '金融区', type: 'regionCov', from: [2014, 1], to: [2026, 12], months: 72, rewardMonths: 3,
        regions: ['jjl_fin'], areaName: '金家岭金融区', target: 0.5,
        desc: '金家岭金融区的写字楼一栋接一栋，银行、证券和财富管理机构陆续迁来。让这里一半以上的人步行就能到地铁站。',
        tips: ['金融区南北约两公里半，一座车站不够', '东边紧挨着会展中心与大剧院，可以顺路连上', '和香港中路连接的线路站距可以大一些'] },
    ],
    dataNote: [
      ['真实地理', 'hist', '胶州湾与海岸线、河流、道路与快速路、铁路、公园与风景区、区界与地名来自 OpenStreetMap（© OpenStreetMap 贡献者，ODbL；Geofabrik 中国与山东提取包、Overpass 海岸线，2026 年），按 250 m 网格投影，涵盖胶州湾两岸、胶州城区、金沙滩、灵山湾、胶南城区与崂山太清宫。'],
      ['史实参考', 'hist', '胶州湾大桥与海底隧道、铁路与机场的开通年份，港口扩建、新区与产业项目，奥帆赛、世园会与啤酒节，历史事件。'],
      ['估算', 'est', '2000 年人口与就业分布、人口增长曲线、两岸的跨湾出行比例、旅游淡旺季、机场、车站与场馆活动的客流、出行率、时间价值、造价、拨款、票价、运营费用与地图范围 GDP。'],
      ['模拟', 'sim', '2026 年之后的发展、居民出行选择、道路拥堵、客流与财政结果。真实的青岛地铁不会自动出现；轮渡与城际铁路只模拟图内的出行。'],
      ['', '', '模拟结果不得作为真实青岛交通规划预测。'],
    ],
    // 线路配色参考青岛地铁
    lineColorsNice: ['#f4b400', '#e60012', '#0098d8', '#7ac143', '#a6559d', '#00a0a6', '#e5007f', '#c4302b', '#8b5a2b', '#5c6bc0', '#2fa84f', '#f08300'],
  };

  data.places = (G.places || []).map(function (p) { return [p[0], p[1], p[2], p[3]]; });
  for (const lm of data.landmarks) lm.real = true;

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'qd', name: '青岛', title: '青岛 · 2000', sub: '真实地理 · 2000 年起 · 人民币',
    desc: '从 2000 年尚无地铁的青岛开始：胶州湾把城市分成两半，东西两岸只靠绕湾公路和轮渡联系。2011 年大桥和海底隧道通车，跨湾通勤随之增加；老城、东部新区、李村、金家岭、红岛与西海岸按年代兴起，港口从老港区扩到前湾、再转型为邮轮母港。夏天的海滨旺季、奥帆赛、世园会和啤酒节会一次次考验你的线网。',
    facts: [['范围', '66 km × 61 km'], ['起始', '2000 年'], ['人口', '约 395 万'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'], kind: 'real', mapVersion: 2,
    extent: [{ from: 1, zone: 4, dx: 32, dy: 0, oldW: 228, oldH: 196, newW: 264, newH: 244, refreshVenues: true,
      note: '地图扩至胶州城区、金沙滩、灵山湾、胶南城区和青岛西站，东侧纳入崂山太清宫',
      oldRegionIds: ['airport', 'jdair', 'laoshan', 'fushan', 'taipingshan', 'dagang', 'qianwan', 'zhongde', 'jjl_fin', 'laocheng', 'badaguan', 'xianggang', 'taidong', 'shibei', 'sifang', 'licun', 'cangkou', 'shiyuan', 'jinjialing', 'zhonghan', 'laoshan_v', 'chengyang', 'liuting', 'jihongtan', 'hongdao', 'shangma', 'jimo', 'jimo_out', 'lanke', 'jiaozhou', 'huangdao_kfq', 'huangdao_old', 'xuejiadao', 'hongshiya', 'lingzhushan', 'lingshanwei', 'wangtai', 'outer'],
      oldLandmarkIds: ['qd_zhanqiao', 'qd_church', 'qd_jiangsu', 'qd_governor', 'qd_huashilou', 'qd_lighthouse', 'qd_tianhou', 'qd_zhanshan', 'qd_tvtower', 'qd_maywind', 'qd_aofan', 'qd_haitian', 'qd_beer', 'qd_station', 'qd_north', 'qd_cruise', 'qd_tiantai', 'qd_sports', 'qd_expoctr', 'qd_theatre', 'qd_polar', 'qd_expo14', 'qd_ouc'] }],
    region: '中国内地', tagline: '一湾两岸，从轮渡到海底隧道', difficulty: 3, tags: ['无地铁开局', '跨海', '港口城市'],
    intro: '2000 年的青岛，城里还没有地铁。胶州湾把城市分成两半：东岸是德占时期的老城、1994 年市政府东迁后兴起的东部新区和沿胶济铁路的老工业区，西岸是黄岛开发区和正在扩建的前湾港，两岸之间只有绕湾的高速公路和轮渡，跨湾通勤很少。2011 年胶州湾大桥和海底隧道通车后，两岸的往来明显增加，但各自仍有自己的通勤圈。港口从老港区扩到前湾，再把老港区改成邮轮母港，带动黄岛的炼化、城阳的高速列车和红岛的高新区；夏天的海水浴场和 8 月的啤酒节让游客成倍增加，冬天又冷清下来。奥帆赛、世园会和啤酒节前要把场馆接进线网，2021 年流亭机场还要搬到胶州。',
    features: [['ferry', '跨湾通道', '2000 年两岸只靠绕湾公路和轮渡，2011 年大桥和海底隧道通车后跨湾通勤明显增加，两岸仍各有通勤圈'], ['factory', '港口与临港产业', '集装箱移到前湾、老港区改作邮轮母港，炼化、高速列车与高新区按真实年份兴起'], ['camera', '海滨旅游淡旺季', '7、8 月海水浴场和啤酒节最旺，冬天最淡，景点客流随月份起落'], ['stadium', '奥帆赛、世园会与啤酒节', '赛前发布场馆接驳任务，活动期间奥帆中心、百果山和啤酒城迎来观众']],
    highlights: [[2000, '环湾时代'], [2008, '奥运会帆船比赛'], [2011, '胶州湾大桥与海底隧道通车'], [2014, '世园会、西海岸新区与青岛北站'], [2015, '邮轮母港开港'], [2021, '胶东国际机场启用']],
    geo: G, data: data,
    econ: { devOffset: -5, money: 1 },   // 出行选择参数：青岛 2000 年约对应广州样本 1995 年的发展阶段
    cfg: {
      W: 264, H: 244, ZONE: 4, START: { y: 2000, m: 1, d: 1, minute: 360 },
      growth: Object.assign({}, CM.CFG.growth, { popCurve: [[2000, 3.95e6], [2005, 4.5e6], [2010, 5.39e6], [2015, 6.37e6], [2020, 7.43e6], [2023, 7.62e6], [2030, 8.03e6], [2050, 8.5e6], [2300, 8.75e6]], histEnd: 2026, jobsRatio: [[2000, 0.531], [2005, 0.54], [2010, 0.544], [2015, 0.553], [2020, 0.562], [2040, 0.573]] }),
      money: { code: 'CNY', unit: '元', wan: '万元', yi: '亿元', sym: '¥' },
      econBase: 2000,
      // 造价（万元，2000 年价格；估算，参考地铁 3 号线约 25 km、总投资约 140 亿元的量级）：青岛地下多为花岗岩，钻爆与盾构并用；
      // 胶州湾的跨海段要在海底岩层里开挖，越海附加远高于越河
      cost: Object.assign({}, CM.CFG.cost, {
        trackPerKm: { underground: 28000, surface: 6000, elevated: 11500 },
        riverPerKm: { underground: 70000, surface: 26000, elevated: 32000 },
        hillPerKm: 10000, protectedPerKm: 7000,
        station: { underground: { S: 15000, M: 24000, L: 38000 }, elevated: { S: 7500, M: 11500, L: 17000 }, surface: { S: 4500, M: 7500, L: 11000 } },
        demolishPerCell: 34000,
      }),
      ops: Object.assign({}, CM.CFG.ops, { carKmCost: 0.0012, stationDaily: { S: 2, M: 3.4, L: 6 } }),
      fareDefault: { mode: 'flat', flat: 2 }, fareRange: { min: 0, max: 10, step: 0.1, scale: true },
      economy: Object.assign({}, CM.CFG.economy, { startFunds: 250000, grantBase: [[2000, 12000], [2005, 20000], [2010, 42000], [2013, 70000], [2016, 100000], [2020, 125000], [2025, 115000], [2030, 120000], [2050, 150000]], debtLimit: -180000, rewardScale: 1.1 }),
      // 城市经济（macro.js）：2000 年地图范围 GDP 约 870 亿元（估算：青岛全市约 1150 亿元，地图覆盖市区与即墨、胶州的一部分）
      macro: {
        area: '地图范围（市南、市北、李沧、崂山、城阳与西海岸、即墨、胶州的部分区域）', region: '中国内地',
        gdp0: 8700000, revRatio: [[2000, 0.11], [2010, 0.15], [2020, 0.16], [2040, 0.16]], revElastic: 1.5,
        prod: [[2000, 0.09], [2005, 0.1], [2010, 0.09], [2014, 0.075], [2018, 0.06], [2020, 0.04], [2030, 0.03], [2050, 0.015], [2080, 0.012]],
        infl: 'cn', longRun: { infl: 0.02 }, histEnd: 2026, ref: 'cn',
        struct: { trade: 0.55, fin: 0.35, ind: 0.6, tour: 0.65, prop: 0.6 },
        events: [
          { id: 'wto2001', y: 2001, m: 12, scale: 0.6 },
          { id: 'sars2003', y: 2003, m: 4, scale: 0.2 },
          { id: 'tight2004', y: 2004, m: 4 },
          { id: 'gfc2008', y: 2008, m: 9, scale: 0.5 },
          { id: 'stim2008', y: 2008, m: 11, scale: 1, desc: '基建投资加码，青岛的跨海通道、地铁与新区建设提速。' },
          { id: 'cnstock2015', y: 2015, m: 6 },
          { id: 'trade2018', y: 2018, m: 7, scale: 0.6 },
          { id: 'covid2020', y: 2020, m: 1, scale: 1 },
          { id: 'prop2021', y: 2021, m: 9 },
          { id: 'cn2022', y: 2022, m: 4 },
        ],
      },
    },
    cam: { cx: 142, cy: 120, zoom: 14 },
  });
})(window.CM);
