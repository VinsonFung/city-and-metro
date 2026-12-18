'use strict';
// 成都 · 2000 场景（v3.8）。地理来自 OpenStreetMap（geo_cd.js，现代数据；Geofabrik 四川省提取包裁出的中心城区，范围约北纬 30.37°–30.88°、东经 103.81°–104.33°），
// 本文件补充 2000 年起的片区开放、人口就业中心、传统中心城区、高新区、金融城与天府新区的分阶段发展、三类产业集群、提前布局、城际铁路、旅游景点、
// 糖酒会、大运会与世运会、历史事件、本地任务与人民币经营参数。坐标单位为格（250 m），用 ll(纬度, 经度) 换算。
// 片区按 OSM 的区县（6 级）与街道、镇（8 级）划分；天府广场与春熙路、东郊工业区、金融城、经开区、东安湖与天府中央商务区用多边形单独划出（范围为近似）。
// 天府国际机场在地图东南方图外，按图外接驳处理。
// 真实性：地铁、铁路、机场、新区、产业项目与大型活动的年份为史实参考（查不到确切月份的写「约」「前后」）；人口就业分布、增长曲线、造价、拨款、票价与客流为估算。
(function (CM) {
  const G = CM.GEOS && CM.GEOS.cd; if (!G) return;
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
  const FHS = ll(30.72901, 104.07693);   // 凤凰山体育公园旁的成都露天音乐公园（OSM 公园中心），大运会与世运会的凤凰山场馆群以此为准

  // 背景交通（corridors 机制）：城际铁路按真实车站分走沿线出行，车站位置取 OSM
  const BG_LINES = [
    { id: 'cd_r_chengguan', kind: 'rail', name: '成灌城际（成都—都江堰方向）', color: '#2f8f6f', speed: 70, head: [[2010.4, 30], [2015, 20]], y0: [2010, 5],
      stops: [rail('成都', 30.7001, 104.0708), rail('安靖', 30.7399, 104.0343), rail('犀浦', 30.7595, 103.9705), rail('红光镇', 30.7743, 103.9418), rail('郫县西', 30.8256, 103.8792), rail('安德', 30.8765, 103.8101)] },
    { id: 'cd_r_chengmianle', kind: 'rail', name: '成绵乐城际（成都东—新津方向）', color: '#c0392b', speed: 90, head: [[2014.95, 40], [2019, 30]], y0: [2014, 12],
      stops: [rail('成都东', 30.6313, 104.1389), rail('成都南', 30.6090, 104.0660), rail('双流机场', 30.5721, 103.9549), rail('双流西', 30.5452, 103.9170), rail('新津', 30.4682, 103.8683)] },
  ];

  const data = {
    // 城市特色（traits.js，规则见《地图设计与城市特色机制.md》）。新条目加在末尾，已触发事件按序号记录
    traits: [
      { use: 'cluster', level: 'heavy', star: true, icon: 'factory', label: '电子信息与汽车制造',
        text: '高新西区的电子信息和龙泉驿经开区的汽车工厂按真实年份兴起，岗位密、增长快，带来大量跨区通勤；工厂旁修通地铁，园区长得更快',
        towns: [
          { region: 'gaoxin_w', y: 2003, m: 8, ind: '电子信息', title: '英特尔落户高新西区', desc: '英特尔签约在成都高新西区建设芯片封装测试工厂，2005 年投产；此后富士康、戴尔等电子企业相继进驻，高新西区成为西部最大的电子信息制造基地之一。' },
          { region: 'jingkai', y: 2011, m: 10, ind: '汽车', title: '一汽-大众成都工厂投产', desc: '龙泉驿经开区的一汽-大众成都工厂投产，沃尔沃、吉利等整车厂和零部件企业随后聚集，经开区成了「汽车城」。' },
        ],
        why: '成都高新区 1991 年成为国家级高新区，高新西区 1998 年起开发；2003 年英特尔签约落户、2010 年富士康投产，电子信息成为成都第一大产业；成都经济技术开发区 2000 年升格为国家级，2010 年代一汽-大众、沃尔沃等整车厂相继投产。' },
      { use: 'cluster', level: 'mid', label: '软件与金融', text: '高新南区的软件和服务外包、金融城的银行与保险总部按年代兴起，岗位集中在写字楼里，客流随之向城南转移',
        towns: [
          { region: 'gaoxin_s', y: 2005, m: 6, ind: '软件与服务外包', title: '天府软件园开园', desc: '高新南区的天府软件园开园，软件开发、游戏与服务外包企业陆续入驻，城南的写字楼一栋接一栋。' },
          { region: 'jinrongcheng', y: 2014, m: 6, ind: '金融', title: '金融机构迁入金融城', desc: '金融城起步区的写字楼陆续交付，银行、保险与证券机构的西部总部和后台中心纷纷迁入。' },
        ],
        why: '天府软件园约 2005 年开园，成都成为国家软件产业基地与服务外包示范城市；成都金融城 2010 年前后开工建设，2010 年代中期起金融机构陆续入驻，2018 年交子公园建成后形成交子公园金融商务区。' },
      { use: 'cluster', level: 'light', label: '空港与国际铁路港', text: '双流机场的航空物流和青白江的国际班列带来物流岗位，增长较慢、岗位较稀，但会改变城北和城西南的通勤方向',
        towns: [
          { region: 'shuangliu', y: 2012, m: 8, ind: '航空物流', title: '双流机场 T2 航站楼启用', desc: '双流国际机场 T2 航站楼启用，航线和货运量快速增长，机场周边的航空物流与配套产业随之扩张。' },
          { region: 'qingbaijiang', y: 2013, m: 4, ind: '国际铁路物流', title: '蓉欧快铁首发', desc: '成都至波兰罗兹的蓉欧快铁从青白江首发，青白江逐步建成国际铁路港，仓储与物流企业聚集。' },
        ],
        why: '双流国际机场 T2 航站楼 2012 年 8 月启用，2019 年旅客吞吐量超过 5500 万人次；2013 年 4 月蓉欧快铁从青白江首发，此后成都国际铁路港成为中欧班列的重要枢纽。' },
      { use: 'newDistrict', star: true, icon: 'building', label: '城南新城与天府新区',
        text: '传统中心城区、高新南区、金融城和天府新区各有不同的发展阶段：人民南路一路向南延伸，城市从围着天府广场的单中心，变成几个相互连接的中心，通勤方向随年代改变',
        why: '2000 年代成都沿人民南路向南建设城南新城与高新南区，2010 年前后金融城开工；2011 年四川省提出建设天府新区，2014 年 10 月国务院批复设立四川天府新区，天府中央商务区与兴隆湖一带成片开发。' },
      { use: 'relocate', existing: true, label: '中优与多中心', span: [2017, 2040],
        why: '2017 年成都提出「东进、南拓、西控、北改、中优」的城市发展战略，中心城区疏解人口和非核心功能，天府新区、东部新区与各区的产业功能区分担就业。' },
      { use: 'foresight', level: 'light', label: '金融城', id: 'cd-jrc', pos: ll(30.5849, 104.0615), ym: [2012, 6], before: 2011, r: 6, region: 'jinrongcheng', title: '金融城起步区开工',
        hit: '金融城起步区的写字楼成片开工，早已通车的{st}站让开发商和金融机构更愿意来这里。', miss: '金融城起步区的写字楼成片开工，这里还没有地铁。',
        why: '成都金融城位于高新南区，2010 年前后起步区开工，2010 年代中期起金融机构陆续迁入；地铁 1 号线在这里设金融城站。' },
      { use: 'foresight', level: 'mid', icon: 'flag', label: '天府新区提前布局', text: '天府新区获批国家级新区前就通地铁，能得到开发商出资，新区长得更快',
        id: 'cd-tf', pos: ll(30.4180, 104.0750), ym: [2014, 10], before: 2013, r: 7, region: 'tianfu_core', title: '天府新区获批国家级新区',
        hit: '国务院批复设立四川天府新区，早已通车的{st}站让天府中央商务区一开始就和主城连在一起。', miss: '国务院批复设立四川天府新区，天府中央商务区这里还没有地铁。',
        why: '2011 年四川省提出建设天府新区，2014 年 10 月国务院批复设立四川天府新区，成为第 11 个国家级新区；天府中央商务区、兴隆湖与西部国际博览城一带成片开发，地铁 1 号线、18 号线相继通到这里。' },
      { use: 'transition', level: 'mid', label: '东郊工业区搬迁', region: 'dongjiao',
        close: { y: 2002, m: 1, title: '东郊工业区开始搬迁', desc: '成都启动东郊工业区结构调整，建设路一带的电子管厂、机械厂和纺织厂陆续迁往龙泉驿、新都和青白江，腾出的土地改作住宅和商业。' },
        renew: { y: 2009, m: 9, title: '东区音乐公园开园', desc: '红光电子管厂旧址改造成音乐公园（2011 年更名东郊记忆），老厂房变成剧场、展馆和创意办公。' },
        replan: [{ year: 2008, region: 'dongjiao', plan: 'mix' }],
        why: '东郊工业区是 1950 年代「一五」时期建设的电子与机械工业基地；2001 年前后成都启动「东调」，东郊老厂陆续外迁，建设路、二仙桥一带改建为住宅与商业区，红光电子管厂旧址改为东郊记忆。' },
      { use: 'transition', level: 'light', label: '金融城开发', region: 'jinrongcheng', renew: { y: 2010, m: 6, title: '金融城规划建设', desc: '高新区在城南规划金融城，农田和城中村开始拆迁，路网先修了起来。' }, replan: [{ year: 2010.5, region: 'jinrongcheng', plan: 'cbd' }],
        why: '金融城所在地原为城南的农田与城中村，2010 年前后规划为金融商务区，写字楼与公寓随后成片建设。' },
      { use: 'megaEvent', level: 'light', star: true, icon: 'stadium', label: '2023 年大运会', text: '获得主办权后拨款增加，东安湖、凤凰山和大运村可以提前布局；赛前发布场馆接驳任务，比赛期间各场馆迎来观众',
        bid: { y: 2019, m: 3, title: '成都获得大运会主办权', desc: '国际大学生体育联合会确认由成都举办第 31 届世界大学生夏季运动会，东安湖、凤凰山体育公园与大运村随之开工。' }, open: [2023, 7],
        foresight: { id: 'cd-dah', level: 'light', at: 'cd_dongan', ym: [2019, 6], before: 2018, r: 6, region: 'dongan', title: '东安湖体育公园开工',
          hit: '大运会主场馆东安湖体育公园开工，早已通车的{st}站让龙泉驿的新场馆一开始就接上了地铁。', miss: '大运会主场馆东安湖体育公园开工，这一带还没有地铁。' },
        why: '成都 2019 年获得第 31 届世界大学生夏季运动会主办权，原定 2021 年举办，因疫情推迟到 2023 年 7 月 28 日至 8 月 8 日；开幕式在龙泉驿的东安湖体育公园主体育场，大运村设在成都大学。' },
      { use: 'investWindow', level: 'mid', label: '西部大开发', on: { y: 2000, m: 1, title: '西部大开发启动', desc: '国家启动西部大开发，基础设施投资向西部倾斜，成都的道路、机场与轨道交通建设随之提速。' }, years: 10,
        why: '1999 年国家提出西部大开发战略，2000 年 1 月国务院成立西部地区开发领导小组，此后十年中央对西部的基础设施投资大幅增加；成都地铁 1 号线 2005 年 12 月开工、2010 年 9 月通车。' },
      { use: 'investWindow', level: 'light', label: '成渝地区双城经济圈', on: { y: 2020, m: 1, title: '成渝地区双城经济圈', desc: '中央提出推动成渝地区双城经济圈建设，成都的轨道交通、天府国际机场与东部新区获得更多投资。' }, years: 8,
        why: '2020 年 1 月中央财经委员会第六次会议提出推动成渝地区双城经济圈建设，同年 4 月成都设立东部新区，2021 年 6 月天府国际机场通航。' },
      { use: 'disaster', level: 'light', label: '2008 年汶川地震', on: { y: 2008, m: 5, title: '汶川特大地震', desc: '5 月 12 日汶川 8.0 级地震，成都市区震感强烈，市民一度在街头避险，周边山区县受灾严重；之后几个月出行和消费明显减少。' },
        why: '2008 年 5 月 12 日汶川 8.0 级地震造成近七万人遇难，成都所辖的都江堰、彭州等地受灾严重，中心城区建筑受损较轻；灾后重建投资随后带动成都经济。' },
      { use: 'tourism', icon: 'camera', label: '熊猫、宽窄巷子与锦里', text: '大熊猫基地、宽窄巷子、锦里、武侯祠、杜甫草堂和春熙路吸引大批游客，游客量随年代起落；地铁接到景点，就有不靠通勤的客流',
        why: '成都大熊猫繁育研究基地 1987 年建立，锦里 2004 年开街，宽窄巷子 2008 年改造后开放；2008 年地震与 2020—2022 年疫情让游客骤减（游客量曲线为估算）。' },
      { use: 'corridors', icon: 'train', label: '成灌与成绵乐城际', text: '2010 年成灌城际通车，2014 年成绵乐城际经成都东、成都南和双流机场开往新津，城际列车和你的地铁抢郫都、双流方向的乘客',
        why: '成灌铁路 2010 年 5 月通车，是汶川地震后重建的城际铁路；成绵乐城际 2014 年 12 月通车，在成都东站、成都南站与双流机场站停靠。' },
      { use: 'portal', label: '天府国际机场', why: '成都天府国际机场 2021 年 6 月通航，在地图东南方图外约 15 km，开通后部分航线从双流机场转场。' },
      { use: 'scenic', label: '青龙湖与白鹭湾湿地', why: '青龙湖湿地公园与白鹭湾湿地公园是环城生态区的一部分，不能开发。' },
      { use: 'finance', flavor: 'cn' },
    ],
    city: '成都', festivals: ['spring', 'lantern', 'midautumn', 'guoqing'],
    riverName: '锦江', hsrYear: 2014,
    stages: [[2005, '西部大开发起步'], [2010, '城南新城与东调'], [2015, '地铁时代与天府新区'], [2020, '国家级新区与多中心']], stageLast: '双城经济圈与大运会',
    // 历史发展阶段（eras.js）：grow 只改变人口与岗位增长的去向（总量仍按人口曲线），relocate 为每月疏解比例，corridors 为片区间通勤与购物去向倍数
    eras: [
      { id: 'cd-e1', from: 2000, name: '西部大开发起步', tag: '史实',
        summary: '史实：2000 年西部大开发启动，成都经济技术开发区升格为国家级；三环路 2002 年通车，人民南路向南延伸，高新南区与城南新城开始建设；2002 年前后东郊工业区开始搬迁。估算：人口和岗位仍集中在天府广场与春熙路一带，新增住宅向城南、城西和城北的三环路沿线铺开，新增岗位多在高新南区、高新西区与经开区。',
        grow: { pop: { wuhou: 1.3, jinniu: 1.3, chenghua: 1.2, gaoxin_s: 1.6, zhonghe: 1.3, shuangliu: 1.2, pidu: 1.2, core: 0.6, qingyang: 0.9 }, jobs: { core: 1.1, gaoxin_s: 2, gaoxin_w: 1.8, jingkai: 1.8, dongjiao: 0.7 } },
        relocate: { pop: { core: 0.0003 } },
        demand: { decayHW: 0.97 }, corridors: [{ a: 'gaoxin_s', b: 'core', f: 1.15 }, { a: 'wuhou', b: 'core', f: 1.05 }],
        goals: [{ id: 'cd-g1', type: 'connect', months: 48, reward: 32000, title: '人民南路延线', desc: '人民南路一路向南修到高新区，沿线的写字楼和住宅越来越多，公交天天挤满。连接磨子桥、倪家桥与桐梓林。', anchors: [sa('磨子桥'), sa('倪家桥'), sa('桐梓林')].filter(Boolean) }] },
      { id: 'cd-e2', from: 2005, name: '城南新城与东调', tag: '史实',
        summary: '史实：2003 年英特尔落户高新西区，2005 年天府软件园开园、地铁 1 号线开工；东郊老厂陆续外迁，2007 年成都成为全国统筹城乡综合配套改革试验区；2008 年汶川地震。估算：城南新城与高新南区的人口岗位快速增长，郫都、温江、双流与新都的近郊城区扩张，中心城区居民向外迁。',
        grow: { pop: { gaoxin_s: 2, zhonghe: 1.8, huayang: 1.8, shuangliu: 1.5, wenjiang: 1.5, pidu: 1.5, xindu: 1.4, longquan: 1.4, dongjiao: 1.3, core: 0.6, qingyang: 0.8, jinjiang: 0.9 }, jobs: { gaoxin_s: 2.2, gaoxin_w: 2.2, jingkai: 1.6, shuangliu: 1.4, core: 1.05, dongjiao: 0.6 } },
        relocate: { pop: { core: 0.0004, qingyang: 0.0002 } },
        demand: { decayHW: 1 }, corridors: [{ a: 'gaoxin_s', b: 'core', f: 1.2 }, { a: 'gaoxin_w', b: 'pidu', f: 1.15 }, { a: 'huayang', b: 'gaoxin_s', f: 1.1 }],
        goals: [{ id: 'cd-g2', type: 'connect', months: 48, reward: 35000, title: '城北商贸', desc: '火车北站、荷花池一带是西南最大的批发市场，人和货每天挤满人民北路。连接人民北路、骡马市与文殊院。', anchors: [sa('人民北路'), sa('骡马市'), sa('文殊院')].filter(Boolean) }] },
      { id: 'cd-e3', from: 2010, name: '地铁时代与天府新区', tag: '史实',
        summary: '史实：2010 年 9 月地铁 1 号线通车（史实背景），2011 年成都东站启用、一汽-大众成都工厂投产，四川省提出建设天府新区；2012 年双流机场 T2 航站楼启用，2013 年环球中心开业、财富全球论坛在成都举行、蓉欧快铁首发；金融城开工。估算：城南、天府新区北部与龙泉驿的人口岗位快速增长，城东随成都东站兴起。',
        grow: { pop: { gaoxin_s: 1.6, huayang: 2, tianfu: 1.8, tianfu_core: 2.5, shuangliu: 1.5, longquan: 1.6, dongjiao: 1.4, pidu: 1.4, wenjiang: 1.4, xindu: 1.4, core: 0.7 }, jobs: { jinrongcheng: 3, gaoxin_s: 1.8, jingkai: 2.2, gaoxin_w: 1.6, shuangliu: 1.5, tianfu_core: 2, core: 1 } },
        relocate: { pop: { core: 0.0003 } },
        demand: { decayHW: 1.04, lz: 1.04 }, corridors: [{ a: 'huayang', b: 'jinrongcheng', f: 1.15 }, { a: 'longquan', b: 'jingkai', f: 1.15 }, { a: 'chenghua', b: 'dongjiao', f: 1.05 }],
        goals: [{ id: 'cd-g3', type: 'connect', months: 48, reward: 40000, title: '东站枢纽', desc: '成都东站启用后，高铁和城际的旅客都要穿过城东进城。连接成都东客站、塔子山公园与牛王庙。', anchors: [sa('成都东客站'), sa('塔子山公园'), sa('牛王庙')].filter(Boolean) }] },
      { id: 'cd-e4', from: 2015, name: '国家级新区与多中心', tag: '史实',
        summary: '史实：2014 年 10 月天府新区获批国家级新区，2015 年起地铁 4、3、10、7 号线相继通车；2016 年成渝城市群规划获批，2017 年成都提出「东进、南拓、西控、北改、中优」，2018 年在天府新区提出公园城市理念，交子公园与兴隆湖一带建成。估算：天府新区、金融城与龙泉驿的岗位快速增长，中心城区继续疏解，城市形成几个相互连接的中心。',
        grow: { pop: { tianfu_core: 2.5, tianfu: 2, huayang: 1.6, longquan: 1.5, dongan: 1.6, xindu: 1.4, pidu: 1.4, wenjiang: 1.4, core: 0.7, jinjiang: 0.9 }, jobs: { jinrongcheng: 2.2, tianfu_core: 2.5, jingkai: 1.6, gaoxin_w: 1.5, gaoxin_s: 1.4, core: 0.95 } },
        relocate: { pop: { core: 0.0004, jinjiang: 0.0002 }, jobs: { core: 0.0002 } },
        demand: { decayHW: 1.08, lz: 1.08, hub: 1.05 }, corridors: [{ a: 'tianfu_core', b: 'jinrongcheng', f: 1.2 }, { a: 'tianfu', b: 'tianfu_core', f: 1.15 }, { a: 'gaoxin_s', b: 'jinrongcheng', f: 1.1 }],
        goals: [{ id: 'cd-g4', type: 'connect', months: 48, reward: 45000, title: '公园城市', desc: '兴隆湖与天府公园一带建起了科学城和写字楼，住户和上班的人越来越多。连接天府公园、兴隆湖与科学城。', anchors: [sa('天府公园'), sa('兴隆湖'), sa('科学城')].filter(Boolean) }] },
      { id: 'cd-e5', from: 2020, name: '双城经济圈与大运会', tag: '史实',
        summary: '史实：2020 年成渝地区双城经济圈建设启动，东部新区设立，年底地铁 6、8、9、17 号线同日通车；2021 年 6 月天府国际机场通航；2022 年夏天限电、9 月全市静默管理；2023 年 7 月至 8 月大运会、2025 年 8 月世运会在成都举行。估算：人口增长放缓，岗位继续向天府新区、金融城和东部方向转移。',
        grow: { pop: { tianfu_core: 1.8, tianfu: 1.6, dongan: 1.6, longquan: 1.4, jianyang: 1.6, core: 0.8 }, jobs: { tianfu_core: 1.8, jinrongcheng: 1.4, jingkai: 1.3, longquan: 1.3, core: 0.95 } },
        relocate: { pop: { core: 0.0003 } },
        demand: { lz: 1.1, hub: 1.08 }, corridors: [{ a: 'longquan', b: 'core', f: 1.1 }, { a: 'tianfu_core', b: 'core', f: 1.1 }],
        goals: [{ id: 'cd-g5', type: 'connect', months: 48, reward: 50000, title: '向东', desc: '东部新区和天府国际机场带动城东发展，龙泉驿往返主城的人越来越多。连接洪河、龙平路与书房。', anchors: [sa('洪河'), sa('龙平路'), sa('书房')].filter(Boolean) }] },
      { id: 'cd-e6', from: 2027, name: '模拟未来', tag: '模拟',
        summary: '模拟：此后的发展按模型推演，不代表真实历史。估算：人口基本稳定，天府新区、金融城与东部方向继续加密，中心城区以商业、旅游和公共服务为主。',
        grow: { pop: { tianfu_core: 1.3, tianfu: 1.2 }, jobs: { tianfu_core: 1.4, jinrongcheng: 1.2 } },
        demand: { lz: 1.1 } },
    ],
    briefing: {
      lead: '2000 年的成都约有六百多万人住在地图范围里，城里还没有地铁，天府广场和春熙路是全城唯一的中心。西部大开发刚刚启动，人民南路正向南延伸，高新区、金融城和天府新区将陆续出现，产业园区一个个兴起，城市会从单中心变成几个相互连接的中心。第一条线修在哪里、怎样跟上城市的扩张，由你来决定。',
      modes: [['metro', '地铁', '尚无地铁。真实的地铁 1 号线 2010 年 9 月通车，本局由你规划，真实线路不会自动出现。'], ['bus', '公交、自行车与私家车', '2000 年的成都以公交和自行车为主，私家车随后迅速增加，二环、三环路越来越堵。'], ['rail', '城际铁路', '2010 年成灌城际、2014 年成绵乐城际通车，和地铁抢郫都、双流方向的乘客。'], ['plane', '机场', '双流国际机场开局就在，2012 年启用 T2 航站楼；2021 年起天府国际机场在图外东南方通航。']],
    },
    airport: null,
    linkRoadYears: true,
    // 机场跑道（OSM）：双流 02L/20R 开局就在，02R/20L 2009 年启用（年份为近似）
    runways: [
      { a: ll(30.5935955, 103.9540329), b: ll(30.5634753, 103.94002), from: 2000 },
      { a: ll(30.5194986, 103.9366783), b: ll(30.5496215, 103.9507008), from: 2009 },
    ],
    regions: [
      // 机场与风景区（真实边界或多边形优先于行政区）
      { id: 'cd_airport', name: '双流国际机场', poly: poly([[30.6000, 103.9300], [30.6000, 103.9680], [30.5400, 103.9680], [30.5120, 103.9520], [30.5120, 103.9280], [30.5450, 103.9250]]), open: null, hub: true, empty: true, lockNote: '民用机场照常运营，用地不开发', note: '成都双流国际机场，2012 年 T2 航站楼启用（史实）；重要交通枢纽：范围内可以地下设站与地下穿越' },
      { id: 'qinglong', name: '青龙湖湿地', geo: { park: '青龙湖湿地公园' }, scenic: true, relief: 0, open: null, note: '龙泉驿与成华交界处的湿地公园，环城生态区的一部分（史实）：地面不能开发' },
      { id: 'bailuwan', name: '白鹭湾湿地', geo: { park: '白鹭湾湿地公园' }, scenic: true, relief: 0, open: null, note: '锦江区南部的湿地公园（史实）：地面不能开发' },
      // 中心与新区（多边形）
      { id: 'core', name: '天府广场与春熙路', poly: poly([[30.6720, 104.0520], [30.6720, 104.0900], [30.6480, 104.0900], [30.6480, 104.0520]]), open: 2000, plan: 'cbd', note: '天府广场、春熙路与盐市口一带，成都的传统商业中心（史实）' },
      { id: 'dongjiao', name: '东郊（建设路与二仙桥）', poly: poly([[30.6900, 104.0950], [30.6900, 104.1500], [30.6450, 104.1500], [30.6450, 104.1050]]), open: 2000, plan: 'ind', note: '1950 年代起的东郊工业区，2001 年前后起老厂外迁，改建为住宅与商业（史实）' },
      { id: 'jinrongcheng', name: '金融城', poly: poly([[30.5950, 104.0450], [30.5950, 104.0850], [30.5700, 104.0850], [30.5700, 104.0450]]), open: 2003, plan: 'res', note: '城南的农田与城中村，2010 年前后起建设金融城，2018 年交子公园建成（史实）' },
      { id: 'dongan', name: '东安湖', poly: poly([[30.6120, 104.2220], [30.6120, 104.2620], [30.5900, 104.2620], [30.5900, 104.2220]]), open: 2003, plan: 'res', note: '龙泉驿的东安湖一带，2019 年起建设大运会主场馆东安湖体育公园（史实）' },
      { id: 'jingkai', name: '经开区', poly: poly([[30.5900, 104.2000], [30.5900, 104.2650], [30.5400, 104.2650], [30.5400, 104.2000]]), open: 2000, plan: 'ind', note: '成都经济技术开发区（龙泉驿），2000 年升格为国家级，汽车产业集聚（史实）' },
      { id: 'tianfu_core', name: '天府中央商务区与兴隆湖', poly: poly([[30.4450, 104.0400], [30.4450, 104.1200], [30.3850, 104.1200], [30.3850, 104.0400]]), open: 2011, plan: 'mix', note: '天府新区的核心，兴隆湖、天府公园、西部国际博览城与科学城所在（史实）' },
      // 街道、镇（OSM 8 级）
      { id: 'gaoxin_s', name: '高新南区', streets: ['桂溪街道', '石羊街道', '芳草街街道', '肖家河街道'], open: 2000, plan: 'mix', note: '人民南路延线两侧的高新南区，天府软件园与写字楼集中（史实）' },
      { id: 'zhonghe', name: '中和', streets: ['中和街道'], open: 2003, plan: 'res' },
      { id: 'gaoxin_w', name: '高新西区', streets: ['合作街道', '西园街道'], open: 2000, plan: 'ind', note: '1998 年起开发的高新西区，电子信息制造业集聚（史实）' },
      { id: 'huayang', name: '华阳', streets: ['华阳街道'], open: 2003, plan: 'res', note: '府河边的老镇，2000 年代起成为城南的居住区（史实）' },
      { id: 'tianfu', name: '天府新区（其余）', streets: ['万安街道', '正兴街道', '兴隆街道', '煎茶街道', '永兴街道', '太平街道', '新兴街道'], open: 2011, plan: 'newtown', note: '2011 年起规划建设的天府新区，2014 年获批国家级新区（史实）' },
      { id: 'tianhui', name: '天回', streets: ['天回镇街道'], open: 2003, plan: 'resind' },
      { id: 'shuangliu', name: '双流城区', streets: ['东升街道', '西航港街道', '黄甲街道', '九江街道', '怡心街道'], open: 2003, plan: 'resind', note: '双流县城与机场周边的航空港经济区（史实）' },
      { id: 'pidu', name: '郫都城区与犀浦', streets: ['郫筒街道', '犀浦街道', '红光街道', '德源街道', '团结街道', '安靖街道'], open: 2003, plan: 'resind', note: '郫县县城与犀浦，西南交大、电子科大等高校迁来（史实）' },
      { id: 'wenjiang', name: '温江城区', streets: ['柳城街道', '涌泉街道', '公平街道', '天府街道', '金马街道', '永宁街道'], open: 2003, plan: 'res', note: '温江城区与大学城（史实）' },
      { id: 'xindu', name: '新都城区', streets: ['新都街道', '大丰街道', '三河街道', '斑竹园街道', '桂湖街道'], open: 2003, plan: 'res', note: '新都城区、宝光寺与桂湖（史实）' },
      { id: 'longquan', name: '龙泉城区与十陵', streets: ['龙泉街道', '大面街道', '十陵街道'], open: 2003, plan: 'res', note: '龙泉驿城区、大面与十陵，大运村所在的成都大学在十陵（史实）' },
      // 区县（OSM 6 级）
      { id: 'jinjiang', name: '锦江', district: ['锦江区'], open: 2000, plan: 'mix', note: '春熙路以东的老城与锦江两岸（史实）' },
      { id: 'qingyang', name: '青羊', district: ['青羊区'], open: 2000, plan: 'oldmix', note: '少城、宽窄巷子、青羊宫与杜甫草堂（史实）' },
      { id: 'jinniu', name: '金牛', district: ['金牛区'], open: 2000, plan: 'mix', note: '火车北站、荷花池批发市场与城北（史实）' },
      { id: 'wuhou', name: '武侯', district: ['武侯区'], open: 2000, plan: 'mix', note: '武侯祠、锦里、四川大学与城西南（史实）' },
      { id: 'chenghua', name: '成华', district: ['成华区'], open: 2000, plan: 'resind', note: '城东与城北，大熊猫基地所在（史实）' },
      { id: 'shuangliu_out', name: '双流其余', district: ['双流区'], open: 2008, plan: 'res' },
      { id: 'pidu_out', name: '郫都其余', district: ['郫都区'], open: 2008, plan: 'res' },
      { id: 'wenjiang_out', name: '温江其余', district: ['温江区'], open: 2008, plan: 'res' },
      { id: 'xindu_out', name: '新都其余', district: ['新都区'], open: 2008, plan: 'res' },
      { id: 'longquan_out', name: '龙泉驿其余', district: ['龙泉驿区'], open: 2008, plan: 'res', note: '东边是龙泉山，洛带古镇所在（史实）' },
      { id: 'qingbaijiang', name: '青白江', district: ['青白江区'], open: 2005, plan: 'resind', note: '城北的老工业区，2013 年起建设国际铁路港（史实）' },
      { id: 'xinjin', name: '新津', district: ['新津区'], open: 2008, plan: 'res' },
      { id: 'chongzhou', name: '崇州东缘', district: ['崇州市'], open: 2008, plan: 'res' },
      { id: 'jianyang', name: '简阳西缘', district: ['简阳市'], open: 2020, plan: 'res', note: '2020 年起属成都东部新区（史实）' },
      { id: 'pengshan', name: '彭山（眉山市）', district: ['彭山区'], open: null, empty: true, passOnly: true, lockNote: '眉山市辖区：可以穿越，不能设站', note: '眉山市彭山区，在成都市界以外（史实）' },
    ],
    defaultRegion: { id: 'outer', name: '成都平原其他地方', open: 2008, plan: 'res', sim: true },
    plans: CM.DATA.plans,
    // 2000 年人口与就业中心（估算，人/km²；r 约为影响半径 km）。地图范围约 640 万人
    centers: [
      at(30.6598, 104.0633, { pop: 26000, jobs: 140000, r: 1.6 }),   // 天府广场
      at(30.6575, 104.0770, { pop: 22000, jobs: 60000, r: 1.0 }),    // 春熙路
      at(30.6720, 104.0550, { pop: 24000, jobs: 20000, r: 1.5 }),    // 骡马市、西大街
      at(30.6950, 104.0720, { pop: 20000, jobs: 25000, r: 1.5 }),    // 火车北站、荷花池
      at(30.6400, 104.0650, { pop: 24000, jobs: 25000, r: 1.5 }),    // 一环路南、盐市口以南
      at(30.6500, 104.1000, { pop: 20000, jobs: 15000, r: 1.5 }),    // 牛市口、东大街
      at(30.6720, 104.1200, { pop: 12000, jobs: 35000, r: 1.8 }),    // 建设路、东郊工业区
      at(30.6900, 104.0350, { pop: 18000, jobs: 8000, r: 2.0 }),     // 抚琴、茶店子
      at(30.6250, 104.0300, { pop: 14000, jobs: 10000, r: 2.0 }),    // 红牌楼、簇桥
      at(30.5830, 104.0620, { pop: 3000, jobs: 15000, r: 1.8 }),     // 高新南区
      at(30.7500, 103.9300, { pop: 1000, jobs: 6000, r: 1.5 }),      // 高新西区
      at(30.5650, 104.2350, { pop: 1500, jobs: 12000, r: 1.6 }),     // 经开区
      at(30.5750, 103.9200, { pop: 8000, jobs: 4000, r: 1.5 }),      // 双流县城
      at(30.6900, 103.8350, { pop: 8000, jobs: 3500, r: 1.4 }),      // 温江城区
      at(30.8100, 103.8900, { pop: 8000, jobs: 3500, r: 1.4 }),      // 郫县县城
      at(30.7600, 103.9720, { pop: 4000, jobs: 2000, r: 1.2 }),      // 犀浦
      at(30.8250, 104.1600, { pop: 9000, jobs: 5000, r: 1.5 }),      // 新都
      at(30.5600, 104.2700, { pop: 8000, jobs: 4000, r: 1.4 }),      // 龙泉驿
      at(30.5000, 104.0500, { pop: 7000, jobs: 2500, r: 1.3 }),      // 华阳
      at(30.8780, 104.2550, { pop: 5000, jobs: 8000, r: 1.5 }),      // 青白江
      at(30.7550, 104.0900, { pop: 2000, jobs: 3000, r: 1.0 }),      // 天回
    ],
    rural: { pop: 300, jobs: 60 },
    // 道路通车年份（史实参考，部分为约数）；没有写的道路随片区开放
    roadYears: { '三环路': 2002, '成渝环线高速': 2013 },
    bridgeYears: {}, bridgeDefaultYear: 2000,
    // 铁路线开通年份（史实参考，部分为约数）：成灌 2010 年 5 月，郫彭支线 2014 年，成渝高铁 2015 年 12 月，西成客专 2017 年 12 月，成雅与成蒲 2018 年 12 月，成贵高铁 2019 年 12 月，成自宜高铁约 2023 年底
    railYears: { '成灌线': 2010.35, '郫彭线': 2014.3, '成渝高速线': 2015.95, '西成客专线': 2017.95, '川藏铁路': 2018.98, '天蒲线': 2018.98, '成贵客专线': 2019.95, '成宜高速线': 2023.95, '沪渝蓉高速线': 2026.9 },
    simRoads: [],
    landmarks: [
      Object.assign(at(30.66469, 104.09211), { id: 'cd_tower', name: '天府熊猫塔（四川广播电视塔）', w: 60, d: 60, year: 2006, kind: 'tvtower', h: 339 }),
      Object.assign(at(30.57141, 104.06036), { id: 'cd_global', name: '新世纪环球中心', w: 500, d: 400, year: 2013, kind: 'hall', h: 100 }),
      Object.assign(at(30.65736, 104.07890), { id: 'cd_ifs', name: 'IFS 国际金融中心', w: 120, d: 100, year: 2014, kind: 'skyscraper', h: 248 }),
      Object.assign(at(30.63408, 104.06534), { id: 'cd_raffles', name: '来福士广场', w: 180, d: 150, year: 2012, kind: 'skyscraper', h: 123 }),
      Object.assign(at(30.64839, 104.04546), { id: 'cd_wuhouci', name: '武侯祠', w: 160, d: 220, rot: 90, year: 1672, kind: 'temple', h: 15 }),
      Object.assign(at(30.64881, 104.04695), { id: 'cd_jinli', name: '锦里', w: 200, d: 60, year: 2004, kind: 'traditional', h: 10 }),
      Object.assign(at(30.66277, 104.02628), { id: 'cd_dufu', name: '杜甫草堂', w: 150, d: 220, rot: 90, year: 1500, kind: 'temple', h: 10 }),
      Object.assign(at(30.66397, 104.04015), { id: 'cd_qingyang', name: '青羊宫', w: 100, d: 200, rot: 90, year: 1667, kind: 'temple', h: 20 }),
      Object.assign(at(30.67777, 104.07021), { id: 'cd_wenshu', name: '文殊院', w: 120, d: 220, rot: 90, year: 1691, kind: 'temple', h: 20 }),
      Object.assign(at(30.66619, 104.05126), { id: 'cd_kuanzhai', name: '宽窄巷子', w: 400, d: 150, year: 2008, kind: 'traditional', h: 10 }),
      Object.assign(at(30.65967, 104.06113), { id: 'cd_museum', name: '成都博物馆', w: 110, d: 90, year: 2016, kind: 'museum', h: 47 }),
      Object.assign(at(30.66319, 104.03170), { id: 'cd_scmuseum', name: '四川博物院', w: 150, d: 120, year: 2009, kind: 'museum', h: 24 }),
      Object.assign(at(30.68432, 104.01041), { id: 'cd_jinsha', name: '金沙遗址博物馆', w: 200, d: 150, year: 2007, kind: 'museum', h: 20 }),
      Object.assign(at(30.63120, 104.13889), { id: 'cd_east', name: '成都东站', w: 400, d: 150, rot: 90, year: 2011, kind: 'rail', h: 35 }),
      Object.assign(at(30.69973, 104.07086), { id: 'cd_north', name: '成都站（火车北站）', w: 260, d: 60, year: 2000, kind: 'rail', h: 25 }),
      Object.assign(at(30.55852, 104.07418), { id: 'cd_cec', name: '世纪城新国际会展中心', w: 500, d: 300, year: 2005, kind: 'expo', h: 25 }),
      Object.assign(at(30.42406, 104.07910), { id: 'cd_wcec', name: '中国西部国际博览城', w: 700, d: 400, year: 2016, kind: 'expo', h: 35 }),
      Object.assign(at(30.59260, 104.24165), { id: 'cd_dongan', name: '东安湖体育公园', w: 320, d: 280, year: 2021, kind: 'stadium', h: 50, shore: true }),
      Object.assign(at(30.63309, 104.06290), { id: 'cd_scgym', name: '四川省体育馆', w: 110, d: 90, year: 2000, kind: 'dome', h: 25 }),
      Object.assign(at(30.66581, 104.06475), { id: 'cd_sports', name: '成都市体育中心', w: 230, d: 180, year: 2000, kind: 'stadium' }),
      Object.assign(at(30.65067, 104.06194), { id: 'cd_jjhotel', name: '锦江宾馆', w: 120, d: 40, year: 1961, kind: 'hotel', h: 55 }),
      Object.assign(at(30.64533, 104.08119), { id: 'cd_hejiang', name: '合江亭', w: 20, d: 20, year: 2000, kind: 'pagoda', h: 14, shore: true }),
      Object.assign(at(30.83434, 104.15800), { id: 'cd_baoguang', name: '宝光寺', w: 150, d: 250, rot: 90, year: 1670, kind: 'temple', h: 30 }),
      Object.assign(at(30.72387, 104.02995), { id: 'cd_happy', name: '成都欢乐谷', w: 600, d: 500, year: 2009, kind: 'themepark' }),
      Object.assign(at(30.63306, 104.08188), { id: 'cd_scu', name: '四川大学（望江校区）', w: 1100, d: 900, year: 2000, kind: 'campus', style: 'classic' }),
      Object.assign(at(30.75316, 103.92829), { id: 'cd_uestc', name: '电子科技大学（清水河校区）', w: 1500, d: 1300, year: 2007, kind: 'campus', style: 'modern' }),
      Object.assign(at(30.76624, 103.98361), { id: 'cd_swjtu', name: '西南交通大学（犀浦校区）', w: 1300, d: 1100, year: 2004, kind: 'campus', style: 'modern' }),
      Object.assign(at(30.65566, 104.18780), { id: 'cd_cdu', name: '成都大学（大运村）', w: 1000, d: 900, year: 2000, kind: 'campus', style: 'modern' }),
    ],
    facilities: [
      // 机场
      { id: 'cd_ctu', n: '成都双流国际机场', t: 'air', at: ll(30.58196, 103.95534), rw: [ll(30.5935955, 103.9540329), ll(30.5634753, 103.94002)],
        pax: [[2000, 0.6], [2005, 1.1], [2010, 1.9], [2012.6, 2.0], [2015, 2.7], [2019, 3.6], [2020.1, 3.6], [2020.25, 1.2], [2021.4, 2.4], [2021.5, 1.8], [2022, 1.2], [2023, 2.0], [2030, 2.2], [2040, 2.4]], note: '成都的老机场，2012 年 8 月 T2 航站楼启用，2021 年天府国际机场通航后部分航线转场（史实）；客流为估算。' },
      { id: 'cd_tfu', n: '天府国际机场（东南接驳）', t: 'air', ext: ['SE', 15], at: ll(30.3950, 104.3100), y0: [2021, 6], pax: [[2021.5, 0.8], [2023, 2.4], [2030, 3.4], [2040, 4]], note: '天府国际机场 2021 年 6 月通航，在地图东南方图外约 15 km。此处为机场高速与机场线方向出图的接驳点。' },
      // 火车站
      { id: 'cd_north_f', n: '成都站（火车北站）', t: 'rail', lm: 'cd_north', pax: [[2000, 5], [2010, 6], [2015, 4], [2019, 5], [2020.1, 5], [2020.25, 1.5], [2023, 5], [2030, 5]], note: '宝成、成渝铁路的老站，城北的交通中心（史实）；客流为估算。' },
      { id: 'cd_east_f', n: '成都东站', t: 'rail', lm: 'cd_east', y0: [2011, 5], pax: [[2011.4, 2], [2015, 6], [2019, 10], [2020.1, 10], [2020.25, 3], [2023, 11], [2030, 12]], note: '2011 年 5 月启用的成都东客站，成渝高铁、西成客专等高铁的主要车站（史实）；客流为估算。' },
      { id: 'cd_south_f', n: '成都南站', t: 'rail', at: stAt('成都南', 30.6090, 104.0660), pax: [[2000, 0.5], [2014.9, 0.8], [2015, 2], [2019, 3], [2020.25, 1], [2023, 3], [2030, 3.2]], note: '成昆铁路上的车站，2014 年起成绵乐城际在此停靠（史实）；客流为估算。' },
      { id: 'cd_west_f', n: '成都西站', t: 'rail', at: stAt('成都西', 30.6879, 103.9775), y0: [2018, 12], pax: [[2019, 0.6], [2023, 0.8], [2030, 1]], note: '2018 年 12 月随成雅、成蒲铁路启用（史实）；客流为估算。' },
      // 大学
      { id: 'cd_scu_f', n: '四川大学（望江校区）', t: 'uni', lm: 'cd_scu', w: 0.04 },
      { id: 'cd_scuhx', n: '四川大学（华西校区）', t: 'uni', at: ll(30.64324, 104.06512), w: 0.02 },
      { id: 'cd_scuja', n: '四川大学（江安校区）', t: 'uni', at: ll(30.56024, 103.99707), y0: [2003, 9], w: 0.04 },
      { id: 'cd_uestc_f', n: '电子科技大学（清水河校区）', t: 'uni', lm: 'cd_uestc', y0: [2007, 9], w: 0.03 },
      { id: 'cd_uestcsh', n: '电子科技大学（沙河校区）', t: 'uni', at: ll(30.67818, 104.09713), w: 0.015 },
      { id: 'cd_swjtu_f', n: '西南交通大学（犀浦校区）', t: 'uni', lm: 'cd_swjtu', y0: [2004, 9], w: 0.03 },
      { id: 'cd_swjtujl', n: '西南交通大学（九里校区）', t: 'uni', at: ll(30.70177, 104.04969), w: 0.02 },
      { id: 'cd_swufe', n: '西南财经大学（柳林校区）', t: 'uni', at: ll(30.68387, 103.81946), y0: [2003, 9], w: 0.02 },
      { id: 'cd_cdut', n: '成都理工大学', t: 'uni', at: ll(30.67748, 104.14441), w: 0.025 },
      { id: 'cd_sicnu', n: '四川师范大学（狮子山校区）', t: 'uni', at: ll(30.61268, 104.12021), w: 0.02 },
      { id: 'cd_cdu_f', n: '成都大学（大运村）', t: 'uni', lm: 'cd_cdu', w: 0.02 },
      { id: 'cd_cdutcm', n: '成都中医药大学（温江校区）', t: 'uni', at: ll(30.68842, 103.81157), y0: [2006, 9], w: 0.015, note: '校区在地图西缘外约 0.5 km，需求点放在图边。' },
      { id: 'cd_xhu', n: '西华大学', t: 'uni', at: ll(30.77974, 103.95286), w: 0.02 },
      { id: 'cd_cuit', n: '成都信息工程大学（航空港校区）', t: 'uni', at: ll(30.58431, 103.98628), w: 0.015 },
      { id: 'cd_swun', n: '西南民族大学（武侯校区）', t: 'uni', at: ll(30.64135, 104.04728), w: 0.012 },
      // 医院
      { id: 'cd_huaxi', n: '四川大学华西医院', t: 'hosp', at: ll(30.64406, 104.05816), w: 0.05 },
      { id: 'cd_scph', n: '四川省人民医院', t: 'hosp', at: ll(30.66534, 104.03633), w: 0.04 },
      { id: 'cd_cd1', n: '成都市第一人民医院', t: 'hosp', at: ll(30.59240, 104.05017), w: 0.02 },
      { id: 'cd_cd3', n: '成都市第三人民医院', t: 'hosp', at: ll(30.67123, 104.06013), w: 0.02 },
      { id: 'cd_cd2', n: '成都市第二人民医院', t: 'hosp', at: ll(30.66289, 104.08482), w: 0.02 },
      { id: 'cd_hx2', n: '四川大学华西第二医院', t: 'hosp', at: ll(30.64167, 104.06300), w: 0.015 },
      // 商业与商务
      { id: 'cd_chunxi', n: '春熙路与太古里', t: 'shop', at: ll(30.65919, 104.07530), tour: true, w: [[2000, 0.04], [2014, 0.045], [2015.3, 0.055], [2020, 0.06]], note: '春熙路步行街，2014—2015 年 IFS 与太古里相继开业（史实）。' },
      { id: 'cd_ifs_f', n: 'IFS 国际金融中心', t: 'shop', lm: 'cd_ifs', y0: [2014, 1], w: 0.015 },
      { id: 'cd_global_f', n: '新世纪环球中心', t: 'shop', lm: 'cd_global', y0: [2013, 7], tour: true, w: 0.02 },
      { id: 'cd_raffles_f', n: '来福士广场', t: 'shop', lm: 'cd_raffles', y0: [2012, 9], w: 0.01 },
      { id: 'cd_mixc', n: '万象城', t: 'shop', at: ll(30.65181, 104.11313), y0: [2012, 9], w: 0.015 },
      { id: 'cd_wanda', n: '金牛万达广场', t: 'shop', at: ll(30.68912, 104.07241), y0: [2010, 12], w: 0.01 },
      { id: 'cd_yanshikou', n: '盐市口商圈', t: 'shop', at: ll(30.65754, 104.06702), w: 0.015 },
      { id: 'cd_capitaland', n: '凯德天府', t: 'shop', at: ll(30.60595, 104.06699), y0: [2010, 6], w: 0.008 },
      { id: 'cd_hehuachi', n: '荷花池批发市场', t: 'shop', at: ll(30.69654, 104.07140), w: 0.015 },
      { id: 'cd_cbd', n: '春熙路—总府路商务区', t: 'cbd', at: ll(30.65736, 104.07890), w: [[2000, 0.03], [2010, 0.035], [2020, 0.035]] },
      { id: 'cd_jrc_cbd', n: '金融城', t: 'cbd', at: ll(30.58483, 104.06348), y0: [2012, 1], w: [[2012, 0.005], [2016, 0.015], [2020, 0.025], [2030, 0.03]], note: '天府国际金融中心与交子公园一带，2010 年代起金融机构陆续入驻（史实）。' },
      { id: 'cd_soft', n: '天府软件园', t: 'cbd', at: ll(30.54554, 104.06712), y0: [2005, 6], w: [[2005.4, 0.004], [2010, 0.012], [2020, 0.018]] },
      { id: 'cd_tf_cbd', n: '天府中央商务区', t: 'cbd', at: ll(30.42983, 104.07570), y0: [2016, 1], w: [[2016, 0.003], [2020, 0.008], [2030, 0.016]] },
      // 景点
      { id: 'cd_panda', n: '成都大熊猫繁育研究基地', t: 'scenic', at: ll(30.74322, 104.13566), tour: true, w: [[2000, 0.008], [2010, 0.012], [2019, 0.02], [2030, 0.022]] },
      { id: 'cd_kuanzhai_f', n: '宽窄巷子', t: 'scenic', lm: 'cd_kuanzhai', y0: [2008, 6], tour: true, w: 0.016 },
      { id: 'cd_jinli_f', n: '锦里', t: 'scenic', lm: 'cd_jinli', y0: [2004, 10], tour: true, w: 0.012 },
      { id: 'cd_wuhouci_f', n: '武侯祠', t: 'scenic', lm: 'cd_wuhouci', tour: true, w: 0.01 },
      { id: 'cd_dufu_f', n: '杜甫草堂', t: 'scenic', lm: 'cd_dufu', tour: true, w: 0.008 },
      { id: 'cd_qingyang_f', n: '青羊宫', t: 'scenic', lm: 'cd_qingyang', tour: true, w: 0.005 },
      { id: 'cd_wenshu_f', n: '文殊院', t: 'scenic', lm: 'cd_wenshu', tour: true, w: 0.006 },
      { id: 'cd_jinsha_f', n: '金沙遗址博物馆', t: 'scenic', lm: 'cd_jinsha', y0: [2007, 4], tour: true, w: 0.006 },
      { id: 'cd_scmuseum_f', n: '四川博物院', t: 'scenic', lm: 'cd_scmuseum', y0: [2009, 5], tour: true, w: 0.005 },
      { id: 'cd_museum_f', n: '成都博物馆', t: 'scenic', lm: 'cd_museum', y0: [2016, 6], tour: true, w: 0.006 },
      { id: 'cd_tower_f', n: '天府熊猫塔', t: 'scenic', lm: 'cd_tower', y0: [2006, 10], tour: true, w: 0.005 },
      { id: 'cd_happy_f', n: '成都欢乐谷', t: 'scenic', lm: 'cd_happy', y0: [2009, 1], w: 0.012 },
      { id: 'cd_dongjiao_f', n: '东郊记忆', t: 'scenic', at: ll(30.67108, 104.12055), y0: [2009, 9], tour: true, w: 0.006 },
      { id: 'cd_hejiang_f', n: '合江亭与九眼桥', t: 'scenic', lm: 'cd_hejiang', tour: true, w: 0.006 },
      { id: 'cd_sansheng', n: '三圣花乡', t: 'scenic', at: ll(30.57808, 104.14776), y0: [2004, 4], tour: true, w: 0.006 },
      { id: 'cd_luodai', n: '洛带古镇', t: 'scenic', at: ll(30.63944, 104.32996), tour: true, w: 0.004, note: '古镇在地图东缘外约 0.4 km，需求点放在图边。' },
      { id: 'cd_baoguang_f', n: '宝光寺', t: 'scenic', lm: 'cd_baoguang', tour: true, w: 0.004 },
      { id: 'cd_zoo', n: '成都动物园', t: 'scenic', at: ll(30.71207, 104.10371), w: 0.006 },
      { id: 'cd_botanic', n: '成都植物园', t: 'scenic', at: ll(30.76683, 104.12715), w: 0.004 },
      { id: 'cd_people', n: '人民公园', t: 'park', at: ll(30.65941, 104.05547), w: 0.008 },
      { id: 'cd_huanhuaxi', n: '浣花溪公园', t: 'park', at: ll(30.66028, 104.02649), y0: [2003, 6], w: 0.005 },
      { id: 'cd_tazishan', n: '塔子山公园', t: 'park', at: ll(30.63684, 104.12179), w: 0.004 },
      { id: 'cd_jiaozi', n: '交子公园', t: 'park', at: ll(30.58506, 104.07068), y0: [2018, 6], w: 0.005 },
      { id: 'cd_tfpark', n: '天府公园与兴隆湖', t: 'park', at: ll(30.43302, 104.07021), y0: [2017, 6], r: 1.2, w: 0.006 },
      // 体育与会展
      { id: 'cd_sports_f', n: '成都市体育中心', t: 'stadium', lm: 'cd_sports', w: 0.008 },
      { id: 'cd_scgym_f', n: '四川省体育馆', t: 'stadium', lm: 'cd_scgym', w: 0.005 },
      { id: 'cd_dongan_f', n: '东安湖体育公园', t: 'stadium', lm: 'cd_dongan', y0: [2021, 6], w: 0.006 },
      { id: 'cd_fhs_f', n: '凤凰山体育公园与露天音乐公园', t: 'venue', at: FHS, y0: [2021, 6], w: 0.006 },
      { id: 'cd_cec_f', n: '世纪城新国际会展中心', t: 'venue', lm: 'cd_cec', y0: [2005, 6], w: 0.01 },
      { id: 'cd_wcec_f', n: '中国西部国际博览城', t: 'venue', lm: 'cd_wcec', y0: [2016, 6], w: 0.012 },
      { id: 'cd_musichall', n: '成都城市音乐厅', t: 'venue', at: ll(30.63860, 104.07689), y0: [2019, 9], w: 0.004 },
      // 中心城区外设施（位置取 OSM）
      { id: 'cd_guose', n: '国色天乡乐园', t: 'scenic', at: ll(30.72568, 103.82659), y0: 2007, tour: true, w: 0.006, note: '温江的主题乐园，2000 年代中期开业（史实，年份为近似）。' },
      { id: 'cd_polar', n: '成都极地海洋公园', t: 'scenic', at: ll(30.49693, 104.07111), y0: 2010, tour: true, w: 0.006, note: '天府新区的海洋主题公园，约 2010 年开业（史实，年份为近似）。' },
    ],
    // 场馆活动（v3.6 通用机制，facility.js 的 Fac.venueEvents）：活动月份场馆出现观众（枢纽方式，从全城前来），考验线路的运力
    venueEvents: [
      { id: 'tangjiu-a', n: '{y} 年春季全国糖酒商品交易会', lm: 'cd_cec', from: 2006, to: 2016, m: 3, visit: 60000, note: '2000 年代起春季糖酒会多在成都举办，主会场在世纪城新国际会展中心（史实，年份为近似）；观众为估算' },
      { id: 'tangjiu-b', n: '{y} 年春季全国糖酒商品交易会', lm: 'cd_wcec', from: 2017, to: 2050, m: 3, skip: [2020, 2022], visit: 80000, note: '2017 年起主会场移到中国西部国际博览城（史实）；2020、2022 年春季未如期举办；观众为估算' },
      { id: 'fisu23-dah', n: '第 31 届世界大学生夏季运动会（东安湖体育公园）', lm: 'cd_dongan', from: 2023, to: 2023, m: 7, months: 2, visit: 60000, note: '开幕式在东安湖体育公园主体育场举行（史实）；观众为估算' },
      { id: 'fisu23-fhs', n: '第 31 届世界大学生夏季运动会（凤凰山体育公园）', at: FHS, from: 2023, to: 2023, m: 7, months: 2, visit: 40000 },
      { id: 'fisu23-cdu', n: '第 31 届世界大学生夏季运动会（大运村与成都大学）', lm: 'cd_cdu', from: 2023, to: 2023, m: 7, months: 2, visit: 20000 },
      { id: 'twg25-dah', n: '第 12 届世界运动会（东安湖体育公园）', lm: 'cd_dongan', from: 2025, to: 2025, m: 8, visit: 30000, note: '2025 年 8 月 7 日至 17 日在成都举行，沿用大运会的部分场馆（场馆分布为近似）；观众为估算' },
      { id: 'twg25-fhs', n: '第 12 届世界运动会（凤凰山体育公园）', at: FHS, from: 2025, to: 2025, m: 8, visit: 20000 },
    ],
    districtLabels: [],
    // 游客量（相对 2000 年）：2008 年地震、2020—2022 年疫情骤减，2023 年大运会后回升
    tourism: [[2000, 1], [2005, 1.4], [2008.3, 1.7], [2008.4, 1], [2009, 1.5], [2013, 2.4], [2019, 3.6], [2020.1, 3.6], [2020.2, 1], [2021, 2.2], [2022.6, 2], [2022.7, 1.2], [2023, 3.4], [2025, 4], [2030, 4.2], [2040, 4.5]],
    bg: { name: '城际铁路', share: [[2000, 0]], speed: [[2000, 40]], wait: [[2000, 20]], maxShare: 0.85, waitCap: 30,
      fares: { rail: [[2010, 6], [2020, 8], [2040, 10]] }, lines: BG_LINES },
    // 纪事（只能在末尾追加：已发生记录按序号保存）
    events: [
      { y: 2000, m: 1, tag: '史实', title: '2000 年的成都', desc: '地图范围约 640 万人（估算）。城里还没有地铁，天府广场和春熙路是全城的中心，公交车和自行车挤满了一环、二环路；人民南路正向南延伸，城南还是大片农田。' },
      { y: 2000, m: 2, tag: '史实', title: '经开区升格为国家级', desc: '成都经济技术开发区升格为国家级开发区，龙泉驿的工业用地向东扩展，此后成为汽车产业的聚集地。' },
      { y: 2002, m: 10, tag: '史实', title: '三环路通车', desc: '全长约 51 km 的三环路全线通车，城市沿三环路向外铺开，城北、城西的新住区一片片建起。' },
      { y: 2005, m: 12, tag: '史实', title: '地铁 1 号线开工', desc: '成都地铁 1 号线一期在人民南路一线开工，城市的轨道交通时代就要到来。本局的线路由你规划，真实线路不会自动出现。' },
      { y: 2007, m: 6, tag: '史实', title: '统筹城乡综合配套改革试验区', desc: '成都与重庆获批全国统筹城乡综合配套改革试验区，近郊的农村土地与人口向城镇集中，郫县、温江、双流的城区扩张加快。' },
      { y: 2010, m: 9, tag: '史实', title: '史实背景：地铁 1 号线通车', desc: '9 月 27 日升仙湖至世纪城的地铁 1 号线通车，是西部第一条地铁之一，沿人民南路和天府大道贯穿南北。' },
      { y: 2011, m: 5, tag: '史实', title: '成都东站启用', desc: '成都东客站启用，成为成渝、西成等高铁的主要车站，城东的建设随之加快。' },
      { y: 2012, m: 9, tag: '史实', title: '史实背景：地铁 2 号线通车', desc: '茶店子客运站至成都行政学院的地铁 2 号线通车，东西向穿过春熙路与牛市口。' },
      { y: 2013, m: 6, tag: '史实', title: '财富全球论坛在成都举行', desc: '世界五百强企业的负责人聚集成都，世纪城一带的会展、酒店与城南的写字楼名声大振。' },
      { y: 2013, m: 7, tag: '史实', title: '环球中心开业', desc: '天府大道旁的新世纪环球中心开业，号称世界上面积最大的单体建筑，商场、酒店与室内海滩吸引大批游客。' },
      { y: 2014, m: 10, tag: '史实', title: '天府新区成为国家级新区', desc: '国务院批复设立四川天府新区，天府中央商务区、兴隆湖与西部国际博览城一带成片开发。' },
      { y: 2015, m: 12, tag: '史实', title: '史实背景：地铁 4 号线通车', desc: '万年场至非遗博览园的地铁 4 号线通车，此后 3 号线、10 号线与 7 号线环线相继通车。' },
      { y: 2017, m: 3, tag: '史实', title: '糖酒会移到西博城', desc: '春季全国糖酒会的主会场移到天府新区的中国西部国际博览城，展会期间几十万客商涌向城南。',
        task: { id: 'cd-ev1', type: 'eventShare', fac: 'tangjiu-b-2018', target: 0.25, rewardMonths: 1, venue: '中国西部国际博览城', title: '糖酒会的客商', desc: '2018 年 3 月中国西部国际博览城举办春季糖酒会，每天有几万名客商往返。让两成五的观众坐地铁前往；博览城附近设站、和城南的酒店连通都有帮助。' } },
      { y: 2017, m: 12, tag: '史实', title: '史实背景：地铁 7 号线环线通车', desc: '沿二环与三环之间运行的地铁 7 号线环线通车，与放射线在十几座车站换乘。' },
      { y: 2018, m: 2, tag: '史实', title: '公园城市', desc: '天府新区提出「公园城市」理念，兴隆湖、天府公园与城市绿道相继建成，城南的新区以公园为中心布局。' },
      { y: 2020, m: 3, tag: '史实', title: '新冠疫情', desc: '疫情期间写字楼、学校和商场关闭，游客几乎消失，地铁客流骤降。', fx: { demand: { hw: 0.6, sc: 0.4, sh: 0.6, lz: 0.4, hub: 0.3, months: 2, fade: 1 } } },
      { y: 2020, m: 4, tag: '史实', title: '东部新区设立', desc: '成都设立东部新区，城市向龙泉山以东拓展，天府国际机场所在的简阳一带成片开发。' },
      { y: 2020, m: 12, tag: '史实', title: '史实背景：四条地铁同日通车', desc: '12 月 18 日地铁 6、8、9、17 号线同日通车，9 号线为成都第一条全自动运行的地铁。' },
      { y: 2021, m: 6, tag: '史实', title: '天府国际机场通航', desc: '天府国际机场通航，成都成为拥有两座国际机场的城市，部分航线从双流机场转场。' },
      { y: 2022, m: 7, tag: '史实', title: '大运会倒计时一年', desc: '推迟的大运会定于 2023 年 7 月开幕，东安湖体育公园将承办开幕式，凤凰山体育公园与大运村也已建成。',
        task: { id: 'cd-ev2', type: 'eventShare', fac: 'fisu23-dah-2023', target: 0.3, rewardMonths: 2, venue: '东安湖体育公园', title: '办好大运会', desc: '2023 年 7 月至 8 月东安湖体育公园承办大运会开幕式和多项比赛，每天有几万名观众。比赛期间让三成的观众坐地铁前往；龙泉驿方向的线路要和主城连通。' } },
      { y: 2022, m: 9, tag: '史实', title: '限电与全市静默', desc: '8 月高温干旱导致限电停产，9 月又因疫情实行全市静默管理，地铁客流一度接近停摆。', fx: { demand: { hw: 0.5, sc: 0.4, sh: 0.5, lz: 0.3, hub: 0.4, months: 1, fade: 1 } } },
      { y: 2023, m: 7, tag: '史实', title: '大运会开幕', desc: '7 月 28 日第 31 届世界大学生夏季运动会在东安湖体育公园开幕，来自一百多个国家和地区的大学生运动员参赛。' },
      { y: 2024, m: 8, tag: '史实', title: '世运会倒计时一年', desc: '2025 年 8 月第 12 届世界运动会将在成都举行，东安湖与凤凰山等场馆将承办多项比赛。',
        task: { id: 'cd-ev3', type: 'eventShare', fac: 'twg25-dah-2025', target: 0.3, rewardMonths: 1, venue: '东安湖体育公园', title: '世运会的观众', desc: '2025 年 8 月东安湖体育公园承办世界运动会的比赛。比赛期间让三成的观众坐地铁前往。' } },
      { y: 2025, m: 8, tag: '史实', title: '世运会开幕', desc: '8 月 7 日第 12 届世界运动会在成都开幕，赛事持续到 8 月 17 日。' },
      { y: 2027, m: 1, tag: '模拟', title: '进入模拟发展阶段', desc: '此后人口、道路和区域变化按模拟规则推演，不代表真实历史。' },
    ],
    // 本地历史主题任务：参考成都的发展需求，不要求复刻真实线路走向（奖励单位按广州口径，乘 rewardScale）
    histTasks: [
      { id: 'cd1', appear: [2000, 1], deadline: [2009, 12], type: 'connect', reward: 50000, title: '南北中轴线', desc: '人民北路、人民中路和人民南路是全城的中轴线，火车北站到火车南站的公交天天挤满。连接火车北站、天府广场与火车南站。', anchors: [sa('火车北站'), sa('天府广场'), sa('火车南站')] },
      { id: 'cd2', appear: [2004, 1], deadline: [2013, 12], type: 'connect', reward: 55000, title: '东西走廊', desc: '城西的茶店子客运站和城东的老厂区之间，蜀都大道一到上下班就堵。连接茶店子客运站、中医大·省医院、春熙路、牛市口与成都东客站。', anchors: [sa('茶店子客运站'), sa('中医大·省医院'), sa('春熙路'), sa('牛市口'), sa('成都东客站')] },
      { id: 'cd3', appear: [2005, 1], deadline: [2012, 12], type: 'connect', reward: 50000, title: '高新南区', desc: '高新南区的写字楼和城南新城的住宅越来越多，进城全靠人民南路。连接火车南站、孵化园、金融城与世纪城。', anchors: [sa('火车南站'), sa('孵化园'), sa('金融城'), sa('世纪城')] },
      { id: 'cd4', appear: [2008, 1], deadline: [2017, 12], type: 'connect', reward: 55000, title: '双流机场', desc: '双流机场的旅客越来越多，去市区只能坐大巴或打车。连接太平园、簇桥与双流机场 2 航站楼。', anchors: [sa('太平园'), sa('簇桥'), sa('双流机场2航站楼')] },
      { id: 'cd5', appear: [2009, 1], deadline: [2016, 12], type: 'connect', reward: 50000, title: '城北与熊猫基地', desc: '城北的住区越来越密，去熊猫基地的游客也挤在公交上。连接驷马桥、动物园与熊猫大道。', anchors: [sa('驷马桥'), sa('动物园'), sa('熊猫大道')] },
      { id: 'cd6', appear: [2010, 1], deadline: [2020, 12], type: 'coverage', target: 0.25, reward: 60000, title: '覆盖主要城区', desc: '步行 15 分钟可到达地铁站的人口不低于全图人口的 25%。' },
      { id: 'cd7', appear: [2011, 1], deadline: [2018, 12], type: 'connect', reward: 55000, title: '天府新区北部', desc: '天府大道两侧的新住区和写字楼向南铺开，华阳到城南的路天天堵车。连接天府五街、华府大道、广州路与西博城。', anchors: [sa('天府五街'), sa('华府大道'), sa('广州路'), sa('西博城')] },
      { id: 'cd8', appear: [2014, 1], deadline: [2021, 12], type: 'connect', reward: 60000, title: '天府中央商务区', desc: '天府新区获批国家级新区，商务区离主城二十多公里，要一条站距大、速度快的线。连接锦城广场、海昌路、天府商务区与天府站。', anchors: [sa('锦城广场'), sa('海昌路'), sa('天府商务区'), sa('天府站')] },
      { id: 'cd9', appear: [2012, 1], deadline: [2019, 12], type: 'connect', reward: 55000, title: '龙泉驿与经开区', desc: '经开区的汽车工厂吸引几万名工人，龙泉驿进城的成渝高速天天堵车。连接十陵、大面铺与龙泉驿。', anchors: [sa('十陵'), sa('大面铺'), sa('龙泉驿')] },
      { id: 'cd10', appear: [2019, 3], deadline: [2023, 6], type: 'connect', reward: 60000, title: '大运会：东安湖与大运村', desc: '大运会的开幕式在东安湖体育公园，运动员住在成都大学的大运村，两地都要和主城连通。连接万年场、成都大学与东安湖体育公园。', anchors: [sa('万年场'), sa('成都大学'), anchor('东安湖体育公园', 30.59260, 104.24165)] },
      { id: 'cd11', appear: [2019, 6], deadline: [2023, 6], type: 'connect', reward: 50000, title: '大运会：凤凰山', desc: '凤凰山体育公园承办大运会的足球等比赛，旁边是露天音乐公园。连接火车北站、李家沱与凤凰山体育公园。', anchors: [sa('火车北站'), sa('李家沱'), anchor('凤凰山体育公园', 30.72901, 104.07693)] },
      { id: 'cd12', appear: [2009, 1], deadline: [2018, 12], type: 'connect', reward: 55000, title: '郫都与高新西区', desc: '高新西区的电子工厂和犀浦的大学城有十几万人，进城要先挤公交到茶店子。连接犀浦、百草路与电子科技大学清水河校区。', anchors: [sa('犀浦'), sa('百草路'), anchor('电子科技大学清水河校区', 30.75316, 103.92829)] },
      { id: 'cd13', appear: [2008, 1], deadline: [2016, 12], type: 'connect', reward: 50000, title: '温江', desc: '温江的大学城和新住区越来越多，光华大道一到早上就堵。连接光华公园、凤溪河与非遗博览园。', anchors: [sa('光华公园'), sa('凤溪河'), sa('非遗博览园')] },
    ].map(function (t) { if (t.anchors) t.anchors = t.anchors.filter(Boolean); return t; }),
    dynTasks: [
      { id: 'cdd1', from: [2003, 1], to: [2016, 12], type: 'connect', months: 36, reward: 35000, title: '新都的通勤', desc: '新都城区的居民每天沿川陕路进城，天回镇一带天天堵车。连接新都、大丰与天回镇。', anchors: [sa('新都'), sa('大丰'), sa('天回镇')] },
      { id: 'cdd2', from: [2005, 1], to: [2018, 12], type: 'connect', months: 36, reward: 35000, title: '华阳', desc: '华阳的新楼盘越盖越多，住户大多在高新南区上班。连接华阳、广都与海昌路。', anchors: [sa('华阳'), sa('广都'), sa('海昌路')] },
      { id: 'cdd3', from: [2012, 1], to: [2024, 12], type: 'connect', months: 36, reward: 40000, title: '金融城与软件园', desc: '金融城和天府软件园之间每天有大批上班族往返，天府大道的公交挤不下。连接金融城东、天府三街与天府五街。', anchors: [sa('金融城东'), sa('天府三街'), sa('天府五街')] },
      { id: 'cdd4', from: [2010, 1], to: [2024, 12], type: 'connect', months: 36, reward: 40000, title: '东郊记忆与建设路', desc: '东郊老厂区改成了住宅和商圈，建设路的夜市和东郊记忆吸引年轻人。连接东郊记忆、二仙桥与杉板桥。', anchors: [sa('东郊记忆'), sa('二仙桥'), sa('杉板桥')] },
    ].map(function (t) { t.anchors = t.anchors.filter(Boolean); return t; }),
    taskNote: '历史主题任务参考成都 2000 年起的发展需求（南北中轴线、东西走廊、高新南区、双流机场、城北、天府新区、龙泉驿、郫都与温江，以及大运会的场馆接驳），不要求照搬真实线位；任务年份为大致的需求出现时间。',
    // 城市难题（可选挑战）
    scenarios: [
      { id: 'cd-sc1', theme: '成都：天府新区', title: '新区核心', type: 'regionCov', from: [2014, 1], to: [2026, 12], months: 72, rewardMonths: 3,
        regions: ['tianfu_core'], areaName: '天府中央商务区与兴隆湖', target: 0.5,
        desc: '天府新区的核心区要建成公园城市的样板，写字楼、住宅和学校围着兴隆湖铺开。让这里一半以上的人步行就能到地铁站。',
        tips: ['兴隆湖是水面，车站放在湖的两岸', '西部国际博览城与天府公园各要有车站', '和主城连接的线路站距可以大一些'] },
      { id: 'cd-sc2', theme: '成都：龙泉驿', title: '一小时到龙泉', type: 'budgetConnect', from: [2008, 1], to: [2020, 12], months: 60, rewardMonths: 3, budgetX: 1.2,
        anchors: [['春熙路', 3], ['十陵', 3], ['龙泉驿', 3]],
        desc: '经开区的汽车工厂越来越多，龙泉驿和主城之间的成渝高速天天堵车。用有限的预算把春熙路和龙泉驿接进同一条线。',
        tips: ['出了三环可以走高架，省钱', '十陵一带的成都大学和成都理工大学有大量学生', '龙泉驿一端放在经开区和老城之间'] },
    ],
    dataNote: [
      ['真实地理', 'hist', '锦江与河渠、道路与快速路、铁路、公园与湿地、区界与地名来自 OpenStreetMap（© OpenStreetMap 贡献者，ODbL；Geofabrik 四川省提取包，2026 年 11 月），为现代数据，按 250 m 网格投影；范围为中心城区的近似，天府国际机场在图外。'],
      ['史实参考', 'hist', '地铁、铁路与机场的开通年份，新区与产业项目，大运会、世运会与糖酒会，历史事件。'],
      ['估算', 'est', '2000 年人口与就业分布、人口增长曲线、机场、车站与场馆活动的客流、出行率、时间价值、造价、拨款、票价、运营费用与地图范围 GDP。'],
      ['模拟', 'sim', '2026 年之后的发展、居民出行选择、道路拥堵、客流与财政结果。真实的成都地铁不会自动出现；城际铁路只模拟图内的出行。'],
      ['', '', '模拟结果不得作为真实成都交通规划预测。'],
    ],
    // 线路配色参考成都地铁
    lineColorsNice: ['#2a66c2', '#f39a1f', '#e4007f', '#2ea84d', '#a0378b', '#9b5b2f', '#67c5ec', '#b5a280', '#e0b74b', '#00578a', '#7fbe26', '#d6232f'],
  };

  data.places = (G.places || []).map(function (p) { return [p[0], p[1], p[2], p[3]]; });
  for (const lm of data.landmarks) lm.real = true;

  (CM.MAP_LIST = CM.MAP_LIST || []).push({
    id: 'cd', name: '成都', title: '成都 · 2000', sub: '真实地理 · 2000 年起 · 人民币',
    desc: '从 2000 年尚无地铁的成都开始：天府广场和春熙路是全城唯一的中心，西部大开发刚刚启动。高新区、金融城和天府新区按真实年份兴起，电子信息、汽车、软件与金融产业一个个聚集，城市从单中心变成几个相互连接的中心；大运会和世运会还要在你的线网上迎来观众。',
    facts: [['范围', '49 km × 57 km'], ['起始', '2000 年'], ['人口', '约 640 万'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
    modes: ['challenge', 'free'], kind: 'real', mapVersion: 1,
    region: '中国内地', tagline: '天府之国，从单中心到多中心', difficulty: 2, tags: ['无地铁开局', '多中心', '产业集群'],
    intro: '2000 年的成都，城里还没有地铁，天府广场和春熙路是全城唯一的中心，公交车和自行车挤满了一环、二环路。西部大开发刚刚启动：人民南路一路向南延伸，高新南区、金融城和天府新区将按真实年份兴起；高新西区的电子信息、龙泉驿的汽车、城南的软件与金融、双流和青白江的物流各有不同的岗位密度和增长速度，带来不断变化的跨区通勤。修得早的地铁会让园区和新区长得更快。汶川地震、天府新区获批、疫情与限电会影响经济、财政和出行；2023 年大运会、2025 年世运会前要把场馆接进线网。',
    features: [['factory', '产业集群', '电子信息、汽车、软件与金融、空港与铁路港物流按真实年份兴起，岗位密度和增长速度各不相同'], ['building', '多中心', '传统中心城区、高新南区、金融城与天府新区各有发展阶段，通勤方向随年代改变'], ['stadium', '大运会与世运会', '赛前发布场馆接驳任务，比赛期间东安湖、凤凰山与大运村迎来观众'], ['train', '城际铁路', '2010 年起成灌、成绵乐城际与地铁竞争郫都、双流方向的乘客']],
    highlights: [[2000, '西部大开发'], [2008, '汶川地震'], [2010, '地铁 1 号线通车（史实背景）'], [2014, '天府新区获批'], [2021, '天府国际机场通航'], [2023, '大运会'], [2025, '世运会']],
    geo: G, data: data,
    econ: { devOffset: -6, money: 1 },   // 出行选择参数：成都 2000 年约对应广州样本 1994 年的发展阶段
    cfg: {
      W: 196, H: 228, START: { y: 2000, m: 1, d: 1, minute: 360 },
      growth: Object.assign({}, CM.CFG.growth, { popCurve: [[2000, 6.4e6], [2005, 7.3e6], [2010, 9.0e6], [2015, 10.8e6], [2020, 13.4e6], [2023, 13.9e6], [2030, 14.8e6], [2050, 16.0e6], [2300, 16.5e6]], histEnd: 2026, jobsRatio: [[2000, 0.5], [2005, 0.51], [2010, 0.53], [2015, 0.54], [2020, 0.55], [2040, 0.56]] }),
      money: { code: 'CNY', unit: '元', wan: '万元', yi: '亿元', sym: '¥' },
      econBase: 2000,
      // 造价（万元，2000 年价格；估算，参考地铁 1 号线一期约 18.5 km、总投资约 75 亿元的量级）：成都平原为砂卵石地层，盾构磨损大；锦江、沙河等河道较窄，越河附加不高
      cost: Object.assign({}, CM.CFG.cost, {
        trackPerKm: { underground: 30000, surface: 6500, elevated: 12000 },
        riverPerKm: { underground: 36000, surface: 20000, elevated: 20000 },
        hillPerKm: 12000, protectedPerKm: 7000,
        station: { underground: { S: 15000, M: 24000, L: 38000 }, elevated: { S: 7500, M: 11500, L: 17000 }, surface: { S: 4500, M: 7500, L: 11000 } },
        demolishPerCell: 36000,
      }),
      ops: Object.assign({}, CM.CFG.ops, { carKmCost: 0.0012, stationDaily: { S: 2, M: 3.4, L: 6 } }),
      fareDefault: { mode: 'flat', flat: 2 }, fareRange: { min: 0, max: 10, step: 0.1, scale: true },
      economy: Object.assign({}, CM.CFG.economy, { startFunds: 360000, grantBase: [[2000, 18000], [2005, 32000], [2010, 70000], [2013, 110000], [2016, 170000], [2020, 210000], [2025, 200000], [2030, 210000], [2050, 260000]], debtLimit: -250000, rewardScale: 1.2 }),
      // 城市经济（macro.js）：2000 年地图范围 GDP 约 1050 亿元（估算：成都全市约 1310 亿元，地图覆盖中心城区与近郊）
      macro: {
        area: '地图范围（中心城区、高新区、天府新区北部与近郊各区）', region: '中国内地',
        gdp0: 10500000, revRatio: [[2000, 0.11], [2010, 0.15], [2020, 0.16], [2040, 0.16]], revElastic: 1.5,
        prod: [[2000, 0.09], [2005, 0.1], [2010, 0.1], [2014, 0.08], [2018, 0.065], [2020, 0.045], [2030, 0.03], [2050, 0.015], [2080, 0.012]],
        infl: 'cn', longRun: { infl: 0.02 }, histEnd: 2026, ref: 'cn',
        struct: { trade: 0.4, fin: 0.45, ind: 0.55, tour: 0.6, prop: 0.6 },
        events: [
          { id: 'wto2001', y: 2001, m: 12, scale: 0.5 },
          { id: 'sars2003', y: 2003, m: 4, scale: 0.2 },
          { id: 'tight2004', y: 2004, m: 4 },
          { id: 'cd_quake2008', y: 2008, m: 5, kind: 'quake', scope: '本地', title: '汶川特大地震', desc: '地震让成都的旅游、消费和部分工业生产一度停顿，灾后重建投资随后带动经济回升。', lv: [-0.01, 0.006, 0.008, 0.004, 0] },
          { id: 'gfc2008', y: 2008, m: 9, scale: 0.4 },
          { id: 'stim2008', y: 2008, m: 11, scale: 1.2, desc: '灾后重建与基建投资叠加，成都的地铁、道路与新城建设提速。' },
          { id: 'cnstock2015', y: 2015, m: 6 },
          { id: 'trade2018', y: 2018, m: 7, scale: 0.5 },
          { id: 'covid2020', y: 2020, m: 1, scale: 1 },
          { id: 'cd_2022', y: 2022, m: 8, kind: 'local', scope: '本地', title: '限电与静默管理', desc: '高温干旱导致限电停产，随后疫情静默管理，工业生产和消费一度停摆。', lv: [-0.012, -0.004, 0] },
          { id: 'prop2021', y: 2021, m: 9 },
        ],
      },
    },
    cam: { cx: 98, cy: 99, zoom: 16 },
  });
})(window.CM);
