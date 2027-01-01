'use strict';
// 广州—佛山场景数据（v3.9 合图）：原广州图与佛山图合成一张地图，一图两城（juris.js，地铁不设市界、共用一个资金账户、两城各按自己的人口曲线增长）。
// 坐标单位为"格"（250 m），原点在地图左上角。河流、道路、铁路、公园、行政区界与地名来自 OpenStreetMap（见 geo_gz.js）；
// 本文件补充游戏规则：区域开放年份、道路通车年份、地标、人口中心、历史事件与任务。人口与就业为估算，2020 年之后为模拟。
// 佛山部分来自原佛山图（v3.2 起，data_fs.js），片区写 juris: 'fs'；原佛山图的格坐标换算到本图（见 FX、FY），奖励与设施吸引按合图的规模换算
(function (CM) {
  // 早期 OSM 数据把站台牌、数字编号和方向指示也标为地铁站（原佛山图的清理规则，合图后全图适用）。仅保留其原名与位置供旧档修复
  const stationNameRepairs = new Map();
  const redundantNames = new Set(['桂城站', '五羊邨站']);
  const platformLabel = /^(?:[0-9０-９]+(?:号?站台.*)?|备用站台|尚未开通|佛山西站（建设中）)$|方向$/;
  if (CM.GEO && CM.GEO.places) CM.GEO.places = CM.GEO.places.filter(function (p) {
    if (p[3] !== 0) return true;
    if (!platformLabel.test(p[0])) return !redundantNames.has(p[0]);
    if (!stationNameRepairs.has(p[0])) stationNameRepairs.set(p[0], []);
    stationNameRepairs.get(p[0]).push(p);
    return false;
  });
  // 以真实地名定位（OSM 地名表），找不到时用备用坐标
  const PL = {};
  for (const p of (CM.GEO && CM.GEO.places) || []) PL[p[0]] = p;
  const GP = (CM.GEO && CM.GEO.proj) || { lon0: 113.2, lat0: 23.215, kx: 409.6, ky: 443 };
  // 本文件中直接写出的广州格坐标（地标、模拟规划道路、少数锚点与备用坐标）以扩大前的格网（北界 23.215°N、西界 113.20°E）为准，
  // 载入时统一加上 OX、OY（按地理数据的原点算：v2.1 起向北、v3.5 起向西扩大，v3.9 与佛山合图）
  const OY = Math.round((GP.lat0 - 23.215) * GP.ky);
  const OX = Math.round((113.2 - GP.lon0) * GP.kx);
  const at = function (name, fx, fy, dx, dy) { const p = PL[name]; return { x: (p ? p[1] : fx + OX) + (dx || 0), y: (p ? p[2] : fy + OY) + (dy || 0) }; };
  const anchor = function (label, place, r, fx, fy) { return Object.assign({ name: label, r: r }, at(place, fx, fy)); };
  const ll = function (lat, lon) { return [+((lon - GP.lon0) * GP.kx).toFixed(2), +((GP.lat0 - lat) * GP.ky).toFixed(2)]; };
  const pa = function (name, fx, fy) { const p = at(name, fx, fy); return [p.x, p.y]; };

  const OLD_YUEXIU = ['东山街道', '人民街道', '光塔街道', '六榕街道', '农林街道', '北京街道', '华乐街道', '大东街道', '大塘街道', '建设街道', '梅花村街道', '洪桥街道', '流花街道', '珠光街道', '登峰街道', '白云街道', '矿泉街道', '黄花岗街道'];
  const OLD_LIWAN = ['沙面街道', '多宝街道', '龙津街道', '金花街道', '彩虹街道', '西村街道', '华林街道', '岭南街道', '逢源街道', '昌华街道', '南源街道', '站前街道', '桥中街道'];

  // ---------------- 佛山部分（原佛山图，v3.2） ----------------
  // 原佛山图直接写出的格坐标（锚点 A、人口中心、车站地标、设施位置）以原佛山图第 1 版格网（北界 23.2421°N、西界 112.9363°E）为准，加上 FX、FY 换算到本图；
  // 按经纬度写的（ll、L、box）不受影响
  const FX = Math.round((112.936328125 - GP.lon0) * GP.kx), FY = Math.round((GP.lat0 - 23.242088036) * GP.ky);
  const g1 = function (x, y) { return [x + FX, y + FY]; };
  const xy = function (x, y, o) { return Object.assign({ x: x + FX, y: y + FY }, o); };
  const L = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const box = function (s, w, n, e) { const a = ll(n, w), b = ll(s, e); return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; };
  // 合图后两城共用一个资金账户、一张拨款表（两城之和）：原佛山图的任务奖励按它的奖励系数（0.55）换算，按月拨款计的奖励按佛山约占合计拨款的比例换算
  const FR = 0.55, FM = 0.4;
  const rw = function (v) { return Math.round(v * FR / 100) * 100; };
  const rm = function (v) { return Math.round(v * FM * 10) / 10; };
  const FS = (function () {
    // 佛山新城（东平新城）核心区：东平水道以南、世纪莲与新城东一带（近似范围）
    const xincheng = box(22.952, 113.098, 22.985, 113.158);
    // 千灯湖（广东金融高新技术服务区）：桂城北部千灯湖公园两侧（近似范围）
    const qiandenghu = box(23.042, 113.133, 23.075, 113.160);
    // 常用锚点（OSM 地铁站与火车站位置，原佛山图第 1 版格网）
    const A = {
      fsz: [63.82, 84.15], zm: [69.77, 94.12], pjbl: [74.33, 93.88], ca: [78.4, 93.88], gc: [81.81, 92.1], qdh: [87.53, 81.77], jrgx: [88.76, 76.82],
      jhy: [68.29, 102.98], lans: [67.66, 113.16], sjl: [71.14, 121.45], xcd: [81.35, 124.3], zc: [51.7, 101.2], sw: [57.86, 103.56], nz: [26.6, 113.55],
      xz: [37.58, 70.75], lc: [45.05, 76.45], dxc: [37.04, 44.03], bazl: [34.34, 54.51], bjgy: [110.74, 136.97], md: [116.83, 135.39], tz: [91.31, 128.78],
      cc: [120.94, 120.2], dlzl: [127.57, 177.17], sdz: [136.52, 160.96], sdrm: [123.12, 164.62], lj: [111.69, 159.11], rg: [140, 209], lec: [64, 131],
      dl: [74, 57], hq: [105.4, 58.8], ys: [96.5, 68.7],
    };
    const an = function (name, k, r) { return { name: name, x: A[k][0] + FX, y: A[k][1] + FY, r: r || 3 }; };
    return {
      traits: [
        { use: 'cluster', level: 'mid', star: true, icon: 'factory', label: '专业镇与多中心',
          text: '家电、家具、陶瓷、铝材各有自己的镇，岗位分散在几个中心；镇内上班的人多，把几个镇中心连成网的线路才有大客流',
          towns: [
            { region: 'ronggui', y: 1992, m: 6, ind: '家电', title: '容桂家电集群兴起', desc: '容桂的冰箱、空调和微波炉工厂迅速扩张，家电配套企业在镇里连成一片，外来务工人员大量涌入。' },
            { region: 'beijiao', y: 1993, m: 11, ind: '家电', title: '美的电器上市，北滘家电集群壮大', desc: '北滘的美的电器在深圳证券交易所上市，是最早上市的乡镇企业之一；空调、小家电和配套厂沿着公路铺开。' },
            { region: 'nanzhuang', y: 1993, m: 1, ind: '建筑陶瓷', title: '南庄建筑陶瓷集群兴起', desc: '南庄的瓷砖厂一家接一家建起，佛山成为全国最大的建筑陶瓷产地之一。' },
            { region: 'dali', y: 1995, m: 1, ind: '铝型材', title: '大沥铝型材集群扩张', desc: '大沥的铝型材厂和有色金属市场快速扩张，前后被称为「中国铝材第一镇」。' },
            { region: 'lecong', y: 1995, m: 6, ind: '家具商贸', title: '乐从家具市场成片', desc: '325 国道两旁的家具商场连成十几公里的长街，乐从前后成为全国最大的家具集散地之一。' },
            { region: 'zhangcha', y: 1996, m: 1, ind: '针织', title: '张槎针织集群兴起', desc: '张槎的针织布厂与染整厂聚集，成为全国重要的针织面料产地。' },
            { region: 'longjiang', y: 1997, m: 1, ind: '家具制造', title: '龙江家具制造集群', desc: '龙江的家具厂与家具材料市场成片，和乐从的商场一起组成产销一条龙。' },
            { region: 'shishan', y: 2004, m: 6, ind: '汽车零部件', title: '狮山汽车零部件集群起步', desc: '狮山引入汽车变速箱等零部件企业，此后整车与配套企业陆续落户，狮山成为新的工业中心。' },
          ],
          why: '佛山以「一镇一品」的专业镇经济闻名：容桂、北滘的家电，乐从、龙江的家具，石湾、南庄的陶瓷，大沥的铝型材，张槎的针织，狮山的汽车零部件。城市因此没有单一的中心，禅城、桂城、大良和各镇各有就业中心。' },
        { use: 'foresight', level: 'mid', icon: 'building', label: '佛山新城提前布局', text: '新城核心区成片开发前就通地铁，能得到开发商出资，片区也长得更快',
          id: 'fs-xc', at: 'fs_lotus', ym: [2011, 6], before: 2010, r: 8, region: 'xincheng', title: '佛山新城核心区成片开发',
          hit: '东平新城更名佛山新城，核心区写字楼和住宅成片动工，早已通车的{st}站成了开发商最看重的条件。', miss: '东平新城更名佛山新城，核心区写字楼一栋栋动工，这里还没有地铁。',
          why: '2003 年前后佛山开始规划东平新城，2006 年世纪莲体育中心落成；2011 年前后更名佛山新城，此后核心区写字楼和住宅成片建设。' },
        { use: 'foresight', level: 'light', label: '千灯湖提前布局', id: 'fs-qdh', pos: g1(86.5, 80), ym: [2007, 7], before: 2006, r: 7, region: 'qiandenghu', title: '广东金融高新技术服务区设立',
          hit: '广东金融高新技术服务区在千灯湖设立，早已通车的{st}站让金融机构的后台中心纷纷选址这里。', miss: '广东金融高新技术服务区在千灯湖设立，写字楼越建越多，这里还没有地铁。',
          why: '2007 年前后广东省在南海千灯湖一带设立广东金融高新技术服务区，此后金融后台与服务外包企业集聚。' },
        { use: 'transition', level: 'light', label: '南庄陶瓷外迁', region: 'nanzhuang',
          close: { y: 2008, m: 1, title: '南庄陶瓷企业开始关停外迁', desc: '佛山推动陶瓷产业转移，南庄一批高能耗的瓷砖厂关停或迁往粤北、粤西，镇里的岗位一度减少。' },
          renew: { y: 2012, m: 1, title: '南庄转向生态与总部经济', desc: '腾出的厂房用地改作陶瓷总部、展贸和住宅，绿岛湖一带开始新的开发。' }, replan: [{ year: 2012, region: 'nanzhuang', plan: 'mix' }],
          why: '2007 年起佛山推动陶瓷产业转移和升级，南庄等地大量陶瓷生产线关停外迁，旧厂区转为总部、展贸和住宅开发。' },
        { use: 'newDistrict', label: '佛山新城与千灯湖', why: '2003 年前后起建设东平新城（佛山新城），2007 年前后在千灯湖设立金融高新技术服务区。' },
      ],
      // 原佛山图的发展阶段：并进广州的阶段（见下方 blendEras），片区增长倾向与走廊按时间重叠加权
      eras: [
        { from: 1990, grow: { pop: { zumiao: 0.9, guicheng: 1.3, ronggui: 1.3, beijiao: 1.3, dali: 1.2, lecong: 1.2 }, jobs: { ronggui: 1.4, beijiao: 1.4, nanzhuang: 1.3, dali: 1.3, lecong: 1.2, zhangcha: 1.2, zumiao: 0.9 } },
          corridors: [{ a: 'zumiao', b: 'guicheng', f: 1.1 }, { a: 'daliang', b: 'ronggui', f: 1.1 }],
          goals: [{ id: 'fs-g1', type: 'connect', months: 48, reward: rw(25000), title: '禅桂相连', desc: '佛山市区和南海县城桂城只隔一条佛山水道，两地往来越来越多。用地铁连接祖庙、朝安与桂城。', anchors: [an('祖庙', 'zm'), an('朝安', 'ca'), an('桂城', 'gc')] }] },
        { from: 2002, grow: { pop: { xincheng: 1.6, guicheng: 1.4, lecong: 1.3, chencun: 1.3, beijiao: 1.2, zumiao: 0.8 }, jobs: { qiandenghu: 1.8, xincheng: 1.5, beijiao: 1.4, shishan: 1.5, zumiao: 0.9 } },
          corridors: [{ a: 'zumiao', b: 'xincheng', f: 1.15 }, { a: 'guicheng', b: 'qiandenghu', f: 1.15 }, { a: 'xincheng', b: 'beijiao', f: 1.1 }],
          goals: [{ id: 'fs-g2', type: 'connect', months: 48, reward: rw(30000), title: '老城到新城', desc: '东平新城正在长起来，禅城老城的居民和企业开始往南搬。用地铁连接祖庙、季华园与世纪莲。', anchors: [an('祖庙', 'zm'), an('季华园', 'jhy'), an('世纪莲', 'sjl')] }] },
        { from: 2009, grow: { pop: { guicheng: 1.3, qiandenghu: 1.4, xincheng: 1.5, dali: 1.2, lishui: 1.2, zumiao: 0.7 }, jobs: { qiandenghu: 1.8, xincheng: 1.8, beijiao: 1.3, shishan: 1.4, zumiao: 0.85 } },
          relocate: { pop: { zumiao: 0.0003 } },
          corridors: [{ a: 'qiandenghu', b: 'guicheng', f: 1.2 }, { a: 'xincheng', b: 'zumiao', f: 1.15 }, { a: 'daliang', b: 'beijiao', f: 1.1 }, { a: 'guicheng', b: 'fangcun', f: 1.15 }],
          goals: [{ id: 'fs-g3', type: 'connect', months: 48, reward: rw(35000), title: '千灯湖与新城', desc: '千灯湖和佛山新城是佛山的两个新中心，商务往来频繁。用地铁连接千灯湖、桂城与新城东。', anchors: [an('千灯湖', 'qdh'), an('桂城', 'gc'), an('新城东', 'xcd')] }] },
        { from: 2016, grow: { pop: { shishan: 1.3, xincheng: 1.3, beijiao: 1.3, lishui: 1.2, chencun: 1.2, zumiao: 0.7 }, jobs: { shishan: 1.5, beijiao: 1.4, xincheng: 1.4, zumiao: 0.85 } },
          corridors: [{ a: 'shishan', b: 'zumiao', f: 1.15 }, { a: 'beijiao', b: 'xincheng', f: 1.15 }, { a: 'daliang', b: 'xincheng', f: 1.1 }],
          goals: [{ id: 'fs-g4', type: 'connect', months: 48, reward: rw(35000), title: '顺德进新城', desc: '大良、伦教和北滘的居民越来越多地到佛山新城上班。用地铁连接大良钟楼、伦教与新城东。', anchors: [an('大良钟楼', 'dlzl'), an('伦教', 'lj'), an('新城东', 'xcd')] }] },
        { from: 2021, grow: { pop: { xincheng: 1.3, shishan: 1.3, beijiao: 1.2, lishui: 1.2, zumiao: 0.75 }, jobs: { xincheng: 1.3, shishan: 1.3, beijiao: 1.2, qiandenghu: 1.2, zumiao: 0.85 } },
          corridors: [{ a: 'shishan', b: 'guicheng', f: 1.1 }] },
      ],
      // 片区（juris: 'fs'）：按镇街划分；pop 为提前开放的人口门槛（佛山的人口，见 game.js），facPopRef 为片区设施出现门槛的人口基准（原佛山图的值）
      regions: [
        { id: 'xiqiao_s', name: '西樵山风景区', geo: { park: '西樵山风景名胜区' }, open: null, scenic: true, relief: 340, note: '国家级风景名胜区，山顶有南海观音' },
        { id: 'xincheng', name: '佛山新城（东平）', poly: xincheng, open: 2003, plan: 'newtown', pop: 4.5e6, note: '2003 年前后起规划东平新城，2011 年前后更名佛山新城（史实）' },
        { id: 'qiandenghu', name: '千灯湖（金融高新区）', poly: qiandenghu, open: 2004, plan: 'cbd', pop: 4.7e6, note: '2007 年前后设立广东金融高新技术服务区（史实）' },
        { id: 'zumiao', name: '祖庙（禅城老城）', streets: ['祖庙街道'], open: 1990, plan: 'oldmix' },
        { id: 'shiwan', name: '石湾（陶都）', streets: ['石湾镇街道'], open: 1990, plan: 'resind' },
        { id: 'zhangcha', name: '张槎（针织）', streets: ['张槎街道'], open: 1990, plan: 'resind' },
        { id: 'guicheng', name: '桂城（南海城区）', streets: ['桂城街道'], open: 1990, plan: 'mix' },
        { id: 'daliang', name: '大良（顺德城区）', streets: ['大良街道'], open: 1990, plan: 'oldmix' },
        { id: 'ronggui', name: '容桂（家电）', streets: ['容桂街道'], open: 1990, plan: 'resind' },
        { id: 'beijiao', name: '北滘（家电）', streets: ['北滘镇'], open: 1992, plan: 'ind', pop: 2.6e6, note: '1992 年顺德撤县设市（史实）' },
        { id: 'dali', name: '大沥·黄岐（铝材）', streets: ['大沥镇'], open: 1992, plan: 'resind', pop: 2.6e6, note: '1992 年南海撤县设市（史实）' },
        { id: 'lecong', name: '乐从（家具）', streets: ['乐从镇'], open: 1993, plan: 'resind', pop: 2.75e6 },
        { id: 'nanzhuang', name: '南庄（陶瓷）', streets: ['南庄镇'], open: 1995, plan: 'ind', pop: 3.0e6 },
        { id: 'chencun', name: '陈村（花卉）', streets: ['陈村镇'], open: 1995, plan: 'res', pop: 3.0e6 },
        { id: 'lunjiao', name: '伦教（木工机械）', streets: ['伦教街道'], open: 1995, plan: 'resind', pop: 3.0e6 },
        { id: 'longjiang', name: '龙江（家具）', streets: ['龙江镇'], open: 1998, plan: 'resind', pop: 3.6e6 },
        { id: 'leliu', name: '勒流', streets: ['勒流街道'], open: 2000, plan: 'resind', pop: 4.1e6 },
        { id: 'lishui', name: '里水', streets: ['里水镇'], open: 2000, plan: 'res', pop: 4.1e6 },
        { id: 'shishan', name: '狮山（汽车·大学城）', streets: ['狮山镇'], open: 2000, plan: 'ind', pop: 4.1e6, note: '2003 年前后起建设南海大学城与软件科技园（史实）' },
        { id: 'jiujiang', name: '九江', streets: ['九江镇'], open: 2003, plan: 'res', pop: 4.5e6 },
        { id: 'xiqiao', name: '西樵·丹灶', streets: ['西樵镇', '丹灶镇'], open: 2005, plan: 'res', pop: 4.8e6 },
        { id: 'xingtan', name: '杏坛·均安', streets: ['杏坛镇', '均安镇'], open: 2005, plan: 'res', pop: 4.8e6 },
        { id: 'sanshui_e', name: '三水东部（乐平·云东海·芦苞·大塘）', streets: ['乐平镇', '云东海街道', '芦苞镇', '大塘镇'], open: 2003, plan: 'resind', pop: 4.5e6, note: '1993 年三水撤县设市，2002 年 12 月改设佛山市三水区（史实）' },
        { id: 'sanshui', name: '三水（本图以外）', district: ['三水区'], open: null, empty: true, passOnly: true, lockNote: '佛山市三水区，不在本图开放范围：线路可以穿过，不能设站' },
      ].map(function (r) { return Object.assign(r, { juris: 'fs', facPopRef: 7.4e6 }); }),
      // 1990 年人口与就业中心（估算，人/km²；r 约为影响半径 km）
      centers: [
        xy(70, 92, { pop: 28000, jobs: 30000, r: 1.3 }),     // 祖庙（佛山市区）
        xy(58, 103, { pop: 14000, jobs: 16000, r: 1.1 }),    // 石湾
        xy(54, 95, { pop: 8000, jobs: 10000, r: 1.0 }),      // 张槎
        xy(83, 90, { pop: 9000, jobs: 7000, r: 1.2 }),       // 桂城
        xy(127.5, 177, { pop: 15000, jobs: 14000, r: 1.2 }), // 大良
        xy(140, 209, { pop: 10000, jobs: 13000, r: 1.3 }),   // 容桂
        xy(112, 137, { pop: 5000, jobs: 9000, r: 1.0 }),     // 北滘
        xy(64, 131, { pop: 4000, jobs: 5000, r: 1.0 }),      // 乐从
        xy(74, 57, { pop: 6000, jobs: 8000, r: 1.1 }),       // 大沥
        xy(105, 59, { pop: 6000, jobs: 4000, r: 0.9 }),      // 黄岐
        xy(121, 120, { pop: 4000, jobs: 3500, r: 0.9 }),     // 陈村
        xy(112, 159, { pop: 5000, jobs: 6000, r: 0.9 }),     // 伦教
        xy(54, 164, { pop: 4000, jobs: 4500, r: 0.9 }),      // 龙江
        xy(80, 172.7, { pop: 3500, jobs: 3500, r: 0.9 }),    // 勒流
        xy(30, 54, { pop: 3000, jobs: 3000, r: 0.9 }),       // 狮山
        xy(91, 18, { pop: 3500, jobs: 3000, r: 0.9 }),       // 里水
        xy(21, 181, { pop: 4000, jobs: 3000, r: 0.9 }),      // 九江
        xy(86, 199, { pop: 3000, jobs: 2000, r: 0.9 }),      // 杏坛
        xy(19, 133, { pop: 3000, jobs: 2500, r: 0.9 }),      // 西樵
        xy(40, 120, { pop: 3000, jobs: 4000, r: 0.9 }),      // 南庄
        L(23.2695, 113.0166, { pop: 3000, jobs: 2000, r: 0.8 }),   // 乐平
        L(23.2588, 113.1277, { pop: 2500, jobs: 2000, r: 0.8 }),   // 和顺（里水北）
      ],
      roadYears: { '佛山一环': 2006, '广明高速': 2010, '佛山二环': 2008 },
      landmarks: [
        L(23.03162, 113.10783, { id: 'fs_zumiao', name: '佛山祖庙', w: 100, d: 180, year: 1372, kind: 'temple', h: 16 }),
        L(23.00753, 113.07383, { id: 'fs_nfgz', name: '南风古灶', w: 60, d: 26, year: 1506, kind: 'traditional', h: 7 }),
        L(23.04068, 113.10767, { id: 'fs_liangyuan', name: '梁园', w: 130, d: 100, year: 1820, kind: 'traditional', h: 9 }),
        L(22.96795, 113.10947, { id: 'fs_lotus', name: '世纪莲体育中心', w: 310, d: 310, year: 2006, kind: 'stadium', h: 52 }),
        L(22.83842, 113.24978, { id: 'fs_qinghui', name: '清晖园', w: 150, d: 120, year: 1800, kind: 'traditional', h: 10 }),
        L(22.95370, 113.16187, { id: 'fs_tanzhou', name: '广东潭洲国际会展中心', w: 640, d: 240, year: 2016, kind: 'expo', h: 30 }),
        L(22.93761, 113.21463, { id: 'fs_midea', name: '美的总部大楼', w: 70, d: 50, year: 2010, kind: 'skyscraper', h: 130 }),
        L(22.92969, 112.97203, { id: 'fs_guanyin', name: '南海观音（西樵山）', w: 40, d: 40, year: 1998, kind: 'statue', h: 62 }),
        // 车站长边与 OSM 铁轨走向一致（rot：长边自正东顺时针，按站旁铁轨实测）
        xy(63.81, 84.75, { id: 'fs_station', name: '佛山站', w: 220, d: 60, rot: 13, year: 1903, kind: 'rail', h: 18 }),
        xy(37.69, 70.91, { id: 'fs_west', name: '佛山西站', w: 420, d: 240, rot: 168, year: 2017, kind: 'rail', h: 32 }),
        xy(137.23, 161.43, { id: 'fs_shunde', name: '顺德站', w: 160, d: 60, rot: 68, year: 2011, kind: 'rail', h: 20 }),
      ],
      // 重要设施（见 facility.js）：位置按 OSM，启用 / 停用年份为史实参考；规模均为估算。枢纽 pax：市内接驳出行（汽车 + 地铁，万人次/日）
      facilities: [
        { id: 'fs_station', n: '佛山站', t: 'rail', lm: 'fs_station', pax: [[1990, 0.4], [2000, 0.6], [2010, 0.8], [2019, 0.9], [2030, 0.9]] },
        { id: 'fs_west', n: '佛山西站', t: 'rail', lm: 'fs_west', y0: [2017, 12], pax: [[2017.95, 0.5], [2019, 1.1], [2030, 1.8]], note: '2017 年 12 月启用，贵广、南广高铁与广佛肇城际在此停靠。' },
        { id: 'fs_shunde', n: '顺德站', t: 'rail', lm: 'fs_shunde', y0: [2011, 1], pax: [[2011, 0.15], [2019, 0.4], [2030, 0.5]], note: '2011 年 1 月广珠城际铁路通车。' },
        { id: 'fs_beijiao_r', n: '北滘站', t: 'rail', at: g1(132.01, 143.57), y0: [2011, 1], pax: [[2011, 0.08], [2019, 0.2]] },
        { id: 'fs_fosu_jw', n: '佛山大学（江湾）', t: 'uni', at: ll(23.025857, 113.092571), w: 0.012, note: '原佛山科学技术学院，2024 年更名佛山大学。' },
        { id: 'fs_fosu_xx', n: '佛山大学（仙溪）', t: 'uni', at: ll(23.143046, 113.048175), y0: 2010, w: 0.015 },
        { id: 'fs_scnu_nh', n: '华南师范大学南海校区', t: 'uni', at: ll(23.14906, 113.02364), y0: 2004, w: 0.012 },
        { id: 'fs_h1', n: '佛山市第一人民医院', t: 'hosp', at: ll(23.00891, 113.11918), w: 0.05 },
        { id: 'fs_htcm', n: '佛山市中医院', t: 'hosp', at: ll(23.0386, 113.10459), w: 0.035 },
        { id: 'fs_hsd', n: '顺德区人民医院', t: 'hosp', at: ll(22.871637, 113.238706), w: 0.03 },
        { id: 'fs_zmsq', n: '祖庙商圈（东方广场）', t: 'shop', at: ll(23.04087, 113.11503), w: 0.04 },
        { id: 'fs_lntd', n: '岭南天地', t: 'shop', at: ll(23.03239, 113.11092), y0: 2012, p: { sh: 0.5, lz: 0.5 }, w: 0.015 },
        { id: 'fs_hyc', n: '千灯湖环宇城', t: 'shop', at: ll(23.04614, 113.15151), y0: 2017, w: 0.015 },
        { id: 'fs_wanda', n: '南海万达广场', t: 'shop', at: ll(23.06768, 113.14976), y0: 2014, w: 0.015 },
        { id: 'fs_dlsq', n: '大良商圈（清晖路）', t: 'shop', at: g1(127.57, 177.17), w: 0.025 },
        { id: 'fs_jrgx', n: '广东金融高新区（千灯湖）', t: 'cbd', at: g1(86.5, 80), y0: 2007, w: [[2007, 0.004], [2020, 0.02]] },
        { id: 'fs_xccbd', n: '佛山新城中心区', t: 'cbd', at: g1(78, 122), y0: 2008, w: [[2008, 0.003], [2020, 0.015]] },
        { id: 'fs_mideahq', n: '美的总部（北滘）', t: 'cbd', lm: 'fs_midea', y0: 2010, w: 0.012 },
        { id: 'fs_zumiao', n: '佛山祖庙', t: 'scenic', lm: 'fs_zumiao', w: 0.02 },
        { id: 'fs_nfgz', n: '南风古灶', t: 'scenic', lm: 'fs_nfgz', w: 0.01 },
        { id: 'fs_liangyuan', n: '梁园', t: 'scenic', lm: 'fs_liangyuan', w: 0.006 },
        { id: 'fs_qinghui', n: '清晖园', t: 'scenic', lm: 'fs_qinghui', w: 0.012 },
        { id: 'fs_xiqiao', n: '西樵山', t: 'scenic', lm: 'fs_guanyin', w: 0.015 },
        { id: 'fs_qdhpark', n: '千灯湖公园', t: 'park', at: ll(23.05396, 113.1417), y0: 2004, w: 0.008 },
        { id: 'fs_zsgy', n: '中山公园', t: 'park', at: ll(23.04767, 113.11056), w: 0.006 },
        { id: 'fs_yayi', n: '亚洲艺术公园', t: 'park', at: ll(23.00575, 113.12818), y0: 2002, w: 0.006 },
        { id: 'fs_sfs', n: '顺峰山公园', t: 'park', at: ll(22.83069, 113.27132), w: 0.006 },
        { id: 'fs_lotus', n: '世纪莲体育中心', t: 'stadium', lm: 'fs_lotus', y0: 2006, w: [[2006, 0.008], [2006.75, 0.008], [2006.8, 0.02], [2006.9, 0.008]], note: '2006 年广东省第十二届运动会主会场。' },
        { id: 'fs_sdty', n: '顺德体育中心', t: 'stadium', at: ll(22.84121, 113.24336), w: 0.005 },
        { id: 'fs_fsty', n: '佛山体育馆', t: 'stadium', at: ll(23.02574, 113.10637), w: 0.004 },
        { id: 'fs_tanzhou', n: '广东潭洲国际会展中心', t: 'venue', lm: 'fs_tanzhou', y0: 2016, w: 0.01 },
      ],
      districtLabels: [['禅城', ['祖庙街道', '石湾镇街道', '张槎街道']], ['南海', ['桂城街道', '大沥镇', '狮山镇']], ['顺德', ['大良街道', '容桂街道', '北滘镇', '乐从镇']]],
      // 纪事（接在广州的纪事之后；原佛山图的「新冠肺炎疫情」与「进入模拟发展阶段」两条与全图的同类记录重复，不再单列）
      events: [
        { y: 1990, m: 1, tag: '史实', title: '1990 年的佛山', desc: '佛山市区集中在祖庙、石湾一带，南海、顺德还是县，乡镇企业遍地开花；没有地铁，出行依靠公交、自行车和摩托车。' },
        { y: 1992, m: 3, tag: '史实', title: '顺德撤县设市', desc: '顺德县改为顺德市（县级），大良、容桂和北滘的工业继续扩张。' },
        { y: 1992, m: 9, tag: '史实', title: '南海撤县设市', desc: '南海县改为南海市（县级），桂城成为市政府所在地。', fx: { grow: { region: 'guicheng', pop: 1.2, jobs: 1.2, years: 5 } } },
        { y: 2002, m: 12, tag: '史实', title: '佛山行政区划调整', desc: '佛山设禅城、南海、顺德、三水、高明五区，原城区与石湾等合并为禅城区，南海、顺德由县级市改为区。' },
        { y: 2003, m: 6, tag: '史实', title: '东平新城开始建设', desc: '佛山在东平水道以南规划建设新城，行政、体育和文化设施陆续选址这里。', fx: { grow: { region: 'xincheng', pop: 1.4, jobs: 1.4, years: 8 } } },
        { y: 2006, m: 10, tag: '史实', title: '世纪莲体育中心落成', desc: '形如莲花的世纪莲体育中心在东平新城落成，承办广东省第十二届运动会。', fx: { demand: { lz: 1.1, months: 1 } } },
        { y: 2009, m: 3, tag: '史实', title: '广佛同城化', desc: '广州、佛山两市签署同城化合作协议，交通、产业和公共服务开始对接。' },
        { y: 2010, m: 11, tag: '史实', title: '史实背景：广佛线首通段开通', desc: '魁奇路至西塱的广佛线开通，是全国第一条跨城市地铁。本局的地铁由你规划，真实线路不会自动出现。' },
        { y: 2011, m: 1, tag: '史实', title: '广珠城际铁路通车', desc: '广州至珠海的城际铁路通车，顺德、北滘等站让顺德有了城际铁路。' },
        { y: 2016, m: 10, tag: '史实', title: '潭洲国际会展中心启用', desc: '北滘潭洲水道旁的会展中心启用，成为佛山制造业的展会中心。' },
        { y: 2017, m: 12, tag: '史实', title: '佛山西站启用', desc: '狮山的佛山西站投入使用，贵广、南广高铁的列车在这里停靠。', task: { id: 'fs-e1', type: 'facShare', fac: 'fs_west', target: 0.15, months: 36, rewardMonths: rm(1), title: '西站旅客坐地铁', desc: '佛山西站在狮山启用，离禅城老城有十几公里。让到发旅客坐地铁接驳的比例达到 15%。' } },
        { y: 2018, m: 12, tag: '史实', title: '史实背景：广佛线全线贯通', desc: '广佛线新城东至沥滘全线贯通，佛山新城与广州海珠直接相连。' },
        { y: 2021, m: 12, tag: '史实', title: '史实背景：佛山地铁 2 号线一期开通', desc: '南庄至广州南站的 2 号线一期开通。' },
        { y: 2022, m: 12, tag: '史实', title: '史实背景：佛山地铁 3 号线首通段开通', desc: '贯穿禅城、佛山新城与顺德的 3 号线首通段开通。' },
      ],
      // 本地历史主题任务：参考佛山的发展需求，不要求复刻真实线路走向（奖励单位：万元，1990 年价格）
      histTasks: [
        { id: 'fs1', appear: [1990, 6], deadline: [1999, 12], type: 'connect', reward: rw(60000), title: '禅城第一线', desc: '连接佛山站、祖庙与季华园，为佛山老城修第一条地铁。祖庙周围只能走地下，要选好走向。', anchors: [an('佛山站', 'fsz'), an('祖庙', 'zm'), an('季华园', 'jhy')] },
        { id: 'fs2', appear: [1994, 1], deadline: [2004, 12], type: 'connect', reward: rw(70000), title: '禅桂一线', desc: '禅城和桂城之间的往来越来越多。连接祖庙、朝安、桂城与千灯湖。', anchors: [an('祖庙', 'zm'), an('朝安', 'ca'), an('桂城', 'gc'), an('千灯湖', 'qdh')] },
        { id: 'fs3', appear: [2003, 6], deadline: [2010, 12], type: 'connect', reward: rw(80000), title: '佛山新城', desc: '东平新城开始建设，世纪莲体育中心也要落成。连接季华园、澜石与世纪莲，地铁要跨过东平水道。', anchors: [an('季华园', 'jhy'), an('澜石', 'lans'), an('世纪莲', 'sjl')] },
        { id: 'fs4', appear: [2004, 1], deadline: [2012, 12], type: 'connect', reward: rw(80000), title: '北滘家电城', desc: '北滘的家电企业雇了几十万工人，和佛山新城之间往来频繁。连接新城东、潭洲会展一带与北滘。', anchors: [an('新城东', 'xcd'), an('潭洲会展', 'tz', 4), an('北滘', 'bjgy')] },
        { id: 'fs5', appear: [2005, 1], deadline: [2014, 12], type: 'connect', reward: rw(80000), title: '顺德城区', desc: '大良和容桂连成一片，是顺德人口最多的地方。连接大良钟楼、顺德人民医院一带与容桂。', anchors: [an('大良钟楼', 'dlzl'), an('顺德人民医院', 'sdrm'), an('容桂', 'rg', 4)] },
        { id: 'fs6', appear: [2008, 1], deadline: [2016, 12], type: 'connect', reward: rw(80000), title: '南海大学城与狮山', desc: '狮山的大学城和工业园离禅城很远。连接南海大学城、博爱中路与罗村。', anchors: [an('南海大学城', 'dxc'), an('博爱中路', 'bazl'), an('罗村', 'lc')] },
        { id: 'fs7', appear: [2012, 1], deadline: [2017, 12], type: 'connect', reward: rw(70000), title: '佛山西站接驳', desc: '佛山西站将在 2017 年 12 月启用。启用前连接佛山西站、罗村与佛山站。', anchors: [an('佛山西站', 'xz'), an('罗村', 'lc'), an('佛山站', 'fsz')] },
        { id: 'fs8', appear: [2012, 1], deadline: [2020, 12], type: 'coverage', target: 0.18, juris: 'fs', reward: rw(80000), title: '地铁覆盖近两成人口', desc: '2020 年底前，步行 15 分钟可到达地铁站的人口不低于佛山全市人口的 18%（广州的人口不计入）。佛山的人口分散在各镇，只靠一两条线做不到。' },
      ],
      dynTasks: [
        { id: 'fsd1', from: [1996, 1], to: [2008, 12], type: 'connect', months: 36, reward: rw(30000), title: '乐从家具城', desc: '乐从的家具市场每天吸引大批采购商。连接乐从、世纪莲与季华园。', anchors: [an('乐从', 'lec', 4), an('世纪莲', 'sjl'), an('季华园', 'jhy')] },
        { id: 'fsd2', from: [1998, 1], to: [2012, 12], type: 'connect', months: 36, reward: rw(30000), title: '大沥进城', desc: '大沥的铝材厂和黄岐的大型住宅区离桂城很近。连接大沥、盐步与桂城。', anchors: [an('大沥', 'dl', 4), an('盐步', 'ys'), an('桂城', 'gc')] },
        { id: 'fsd3', from: [2004, 1], to: [2016, 12], type: 'connect', months: 36, reward: rw(32000), title: '张槎与石湾', desc: '张槎的针织厂和石湾的陶瓷厂工人多住在老城。连接张槎、石湾与祖庙。', anchors: [an('张槎', 'zc'), an('石湾', 'sw'), an('祖庙', 'zm')] },
        { id: 'fsd4', from: [2010, 1], to: [2022, 12], type: 'connect', months: 36, reward: rw(35000), title: '容桂家电城通勤', desc: '容桂的家电厂吸引大批工人。连接容桂、大良钟楼与顺德站。', anchors: [an('容桂', 'rg', 4), an('大良钟楼', 'dlzl'), an('顺德站', 'sdz')] },
      ],
      // 城市策略难题（可选挑战）
      scenarios: [
        { id: 'fs-sc1', theme: '佛山：专业镇与多中心', title: '用有限预算串起三个中心', type: 'budgetConnect', from: [2004, 1], to: [2016, 12], months: 72, rewardMonths: rm(4), budgetX: 1.25,
          anchors: [['祖庙', 3], ['千灯湖', 3], ['北滘公园', 4]],
          desc: '佛山没有单一的市中心，禅城、桂城和顺德的专业镇各有就业中心，中间还隔着几条水道。用有限预算把祖庙、千灯湖和北滘连进同一张网。',
          tips: ['先连人最多的两个中心，第三个用支线或换乘接上', '跨东平水道、潭洲水道时选最窄的江面', '各镇之间的空地可以考虑高架'] },
        { id: 'fs-sc2', theme: '佛山：佛山新城', title: '把地铁修进新城', type: 'regionCov', from: [2008, 1], to: [2020, 12], months: 60, rewardMonths: rm(3),
          regions: ['xincheng'], areaName: '佛山新城', target: 0.5,
          desc: '佛山新城从一片农田长成行政、商务和居住中心。让新城一半的人步行就能到地铁站。',
          tips: ['世纪莲和新城东一带人最密，先在这里设站', '一条南北向的线路能串起新城的大部分小区', '和禅城方向的线路换乘，比单独修长线便宜'] },
      ],
    };
  })();
  // 原佛山图任务锚点的位置校正：与 OSM 地铁站同名的锚点改用车站位置（相距 3 km 以内时）
  (function () {
    const ST = {}; for (const p of (CM.GEO && CM.GEO.places) || []) if (p[3] === 0 && !ST[p[0]]) ST[p[0]] = p;
    const nearSt = function (name, x, y) { const p = ST[name.replace(/（.*?）/g, '')]; return p && Math.hypot(p[1] - x, p[2] - y) < 12 ? p : null; };
    for (const t of FS.histTasks.concat(FS.dynTasks)) for (const a of t.anchors || []) { const p = nearSt(a.name, a.x, a.y); if (p) { a.x = p[1]; a.y = p[2]; } }
  })();

  CM.DATA = {
    // 城市特色（traits.js，规则见《地图设计与城市特色机制.md》）。新条目加在末尾，已触发事件按序号记录（广州的条目在前，原佛山图的条目接在后面）
    traits: [
      { use: 'foresight', level: 'mid', star: true, icon: 'building', label: '珠江新城提前布局', text: '金融中心动工前就通地铁，能得到开发商出资，片区也长得更快',
        id: 'gz-zjxc', at: 'ifc', ym: [2005, 12], before: 2003, r: 7, region: 'cbd', title: '广州国际金融中心动工',
        hit: '珠江新城的第一座超高层动工，早已通车的{st}站成了开发商最看重的条件。写字楼和剧院沿着地铁一路铺开。',
        miss: '珠江新城的第一座超高层动工，这里还没有地铁。岗位很快就要来了，你得赶工把线路修到这里。',
        why: '珠江新城 1993 年开始规划，进入 2000 年代后核心区才集中建设，广州国际金融中心 2005 年动工。' },
      { use: 'megaEvent', level: 'mid', star: true, icon: 'flag', label: '2010 亚运会', text: '获得主办权后拨款增加，六年内要把地铁修到亚运场馆和广州塔',
        bid: { y: 2004, m: 7, title: '广州获得 2010 年亚运会主办权', desc: '亚奥理事会在多哈确定广州为 2010 年亚运会主办城市，全市的交通建设开始提速。' }, open: [2010, 11],
        why: '2004 年 7 月 1 日，亚奥理事会确定广州主办 2010 年亚运会；亚运前广州地铁进入集中开通期。' },
      { use: 'guard', level: 'mid', label: '老城古建与祖庙', guards: ['zsjnt', 'cjc', 'gxs', 'sm', 'fs_zumiao', 'fs_nfgz', 'fs_liangyuan', 'fs_qinghui'],
        why: '中山纪念堂、陈家祠、光孝寺、沙面建筑群与佛山祖庙、南风古灶、梁园都是全国重点文物保护单位，顺德清晖园是岭南名园，附近的地铁要走地下并小心施工。' },
      { use: 'transition', level: 'light', label: '芳村：广钢外迁', region: 'fangcun',
        close: { y: 2013, m: 6, title: '广钢白鹤洞基地停产', desc: '2013 年前后，白鹤洞的广州钢铁基地停产外迁，周边开始转向住宅和商业开发。' }, replan: [{ year: 2014, region: 'fangcun', plan: 'mix' }],
        why: '广钢白鹤洞基地 2010 年代初停产外迁，旧厂区改作城市开发用地。' },
      { use: 'carLimit', level: 'light', label: '2012 年牌照调控', on: { y: 2012, m: 7, title: '广州实行中小客车指标调控', desc: '7 月起，广州新增中小客车要通过摇号或竞价取得指标。' }, why: '广州自 2012 年 7 月起实行中小客车总量调控。' },
      { use: 'crossing', label: '珠江与河网', why: '珠江把广州老城与海珠分开；东平水道、潭洲水道、顺德水道和大量河涌穿过佛山，越江、跨河段的造价明显更高。' },
      { use: 'scenic', label: '白云山与西樵山', why: '白云山风景区、火炉山森林公园与西樵山国家级风景名胜区不能开发，线路要绕行或从地下穿过。' },
      { use: 'hubMove', label: '旧白云机场', why: '2004 年 8 月新白云机场启用，旧机场关闭后改建白云新城。' },
      { use: 'finance', flavor: 'cn' },
    ].concat(FS.traits, [
      { use: 'dualCity', icon: 'bridge', label: '广佛一图两城', text: '广州和佛山在同一张地图上，共用一个资金账户；地铁不设市界，线路可以从广州直接修到佛山、列车直通',
        why: '广州与佛山陆地相连，2009 年两市签署同城化协议，2010 年开通的广佛线是全国第一条跨城市地铁；两城每天有上百万人次往来。' },
    ]),
    city: '广州—佛山', festivals: ['spring', 'lantern', 'midautumn', 'guoqing'], // 一图两城（juris.js）：片区写 juris: 'fs' 的属于佛山，其余属于广州；地铁不设市界（open），两城各按自己的人口与岗位曲线增长（pop / jobs）。
    // 人口曲线：广州为原广州图的曲线（v3.1 按普查口径抬高、v3.2 扣掉佛山地带、v3.5 计入南沙与花都西部），佛山为原佛山图的曲线（禅城、南海、顺德与三水东部）；
    // bridgeYear：名称表里没有的跨江桥梁的默认通车年份（佛山的河涌桥 1990 年已在，广州的按 2000 年）
    juris: {
      open: true,
      list: [
        // v4.0 地图向东、向南扩大（第 6 版）：曲线为扩图前曲线 ÷（1 − 新增范围的人口份额），岗位比例按新增范围的岗位份额同步换算，原有范围的人口与岗位与扩图前一致。
        // 份额按开局生成与增长模型实测（广州：1990 年 7.5%、2000 年 4.6%、2010 年 4.0%、2020 年 5.8%、2030 年 6.5%，之后按 2030 年；
        // 佛山（均安、杏坛南缘）：2.5%、1.8%、1.5%、1.4%、1.4%）。扩图前的曲线见 PRE6，片区提前开放的人口门槛按同一时刻的比例放大（见 openK）
        { id: 'gz', name: '广州', sys: '广州地铁', cost: 1, ops: 1, fare: 1, generic: true,
          pop: [[1990, 4.83e6], [1995, 5.71e6], [2000, 7.66e6], [2005, 9.48e6], [2010, 11.74e6], [2015, 14.05e6], [2020, 16.83e6], [2030, 18.85e6], [2045, 20.07e6], [2070, 20.8e6], [2300, 21.3e6]],
          jobs: [[1990, 0.479], [2000, 0.535], [2010, 0.579], [2020, 0.61], [2030, 0.619]] },
        { id: 'fs', name: '佛山', sys: '佛山地铁', cost: 1, ops: 1, fare: 1, generic: true, bridgeYear: 1990,
          pop: [[1990, 2.75e6], [1995, 3.43e6], [2000, 4.58e6], [2005, 5.34e6], [2010, 6.13e6], [2015, 6.94e6], [2020, 8.14e6], [2030, 8.91e6], [2045, 9.46e6], [2070, 9.78e6], [2300, 10.01e6]],
          jobs: [[1990, 0.515], [2000, 0.582], [2010, 0.603], [2020, 0.603], [2040, 0.603]] },
      ],
      def: 'gz',
      // 跨城出行相对同城的去向倍数（估算）：1990 年代两地之间只有广佛公路与少数大桥，2009 年同城化后往来明显增加。
      // 校准（实测）：2015 年广佛之间约 165 万人次/日，与原双城互联的跨市客流模型（约 149 万）和公开报道的量级相当
      cross: [[1990, 0.2], [2000, 0.28], [2009, 0.36], [2015, 0.4], [2020, 0.43], [2040, 0.48]],
      hubCross: 1,
    },

    // 发展阶段：[截止年份（不含）, 名称]；史料截止年份（CFG.growth.histEnd）前的最后阶段为 stageLast
    stages: [[1997, '起步期（无地铁时代）'], [2005, '扩张期'], [2011, '亚运建设期']], stageLast: '网络化时期',
    // 历史发展阶段（v2.2，eras.js）：summary 中「史实」为可查证的史实，「估算」为模型设定的发展倾向；grow 为片区人口 / 就业增长权重倍数（只改变增长去向，
    // 不改变人口与岗位总量），relocate 为每月疏解比例，corridors 为片区间通勤与购物去向倍数，demand 为出行强度与距离倍数，goals 为阶段目标（本城任务）。
    // 合图（v3.9）：阶段按广州的划分，原佛山图各阶段的片区增长倾向、疏解与走廊按与本阶段重叠的年数加权并入，佛山的阶段目标保留原来的发布时间
    eras: (function () {
      const pt = function (name, lat, lon, r) { const p = ll(lat, lon); return { name: name, x: p[0], y: p[1], r: r || 3 }; };
      const OLD = pt('老城（公园前）', 23.1296, 113.2648), THW = pt('天河（体育西路）', 23.1350, 113.3210), ZJ = pt('珠江新城（花城大道）', 23.1190, 113.3240),
        HZG = pt('海珠广场', 23.1190, 113.2700), JNX = pt('江南西', 23.1010, 113.2710), PY = pt('番禺（市桥）', 22.9440, 113.3560, 4), DS = pt('大石', 23.0040, 113.3080),
        PZ = pt('琶洲', 23.1030, 113.3640), KXC = pt('科学城', 23.1660, 113.4420, 5), GZS = pt('广州南站', 22.9890, 113.2690);
      const E = [
        { id: 'gz-e1', from: 1990, name: '起步期（无地铁时代）', tag: '史实',
          summary: '史实：城市集中在越秀、荔湾、东山与海珠北部，1987 年六运会带动天河体育中心一带成为新区；出行以公交与自行车为主，尚无地铁。佛山市区（祖庙、石湾）与南海、顺德两县各自发展，1992 年顺德、南海撤县设市，家电、家具、陶瓷、铝材各有自己的专业镇。估算：就业开始向天河西扩散，老城人口增长放缓；佛山的岗位分散在禅城、桂城、大良和各专业镇，跨镇出行不多。',
          grow: { pop: { oldcity: 0.8, tianhe_w: 1.6, haizhu_n: 1.2, sanyuanli: 1.2, fangcun: 1.1 }, jobs: { oldcity: 1.0, tianhe_w: 1.8, huangpu: 1.3, kaifaqu: 1.4 } },
          demand: { decayHW: 0.9 }, corridors: [{ a: 'oldcity', b: 'tianhe_w', f: 1.15 }],
          goals: [{ id: 'gz-g1', type: 'connect', months: 48, reward: 40000, title: '老城与天河', desc: '新区在天河体育中心一带形成，老城到天河的公交十分拥挤。用地铁连接公园前与体育西路一带。', anchors: [OLD, THW] }] },
        { id: 'gz-e2', from: 1997, name: '扩张期', tag: '史实',
          summary: '史实：珠江新城 1993 年起规划开发，广州东站 1996 年建成，2000 年番禺撤市设区；2002 年底佛山设禅城、南海、顺德、三水、高明五区，东平新城开始规划。估算：岗位继续向天河集中，海珠中南部、天河东与天河北成为主要的新增居住地，跨江通勤增加；佛山的专业镇继续扩张，禅城与顺德之间的往来增加。',
          grow: { pop: { haizhu_s: 1.4, tianhe_e: 1.4, tianhe_n: 1.3, oldcity: 0.7 }, jobs: { tianhe_w: 1.8, cbd: 1.6, tianhe_e: 1.3, oldcity: 0.8 } },
          relocate: { jobs: { oldcity: 0.0006 } },
          corridors: [{ a: 'oldcity', b: 'tianhe_w', f: 1.2 }, { a: 'haizhu_n', b: 'oldcity', f: 1.12 }, { a: 'haizhu_s', b: 'tianhe_w', f: 1.12 }],
          goals: [{ id: 'gz-g2', type: 'connect', months: 48, reward: 40000, title: '跨江通勤', desc: '海珠的居民每天过江到老城与天河上班。用地铁连接海珠广场、江南西与公园前一带。', anchors: [HZG, JNX, OLD] }] },
        { id: 'gz-e3', from: 2005, name: '亚运建设期', tag: '史实',
          summary: '史实：2004 年新白云机场启用、大学城投入使用，2010 年 1 月广州南站启用、11 月举办亚运会，珠江新城中轴线成形；2006 年世纪莲体育中心落成，2007 年前后千灯湖设立金融高新技术服务区，2009 年广佛签署同城化协议。估算：中央商务区快速成长，番禺北部成为大型居住区，老城开始疏解；桂城、千灯湖与芳村之间的通勤快速增长。',
          grow: { pop: { panyu_n: 1.6, panyu_e: 1.3, haizhu_s: 1.3, baiyun_n: 1.3, tonghe: 1.2, huadu: 1.3, huadong: 1.3, oldcity: 0.6 }, jobs: { cbd: 2.4, tianhe_w: 1.4, pazhou: 1.6, unicity: 1.5, luogang: 1.5, huadong: 1.4, oldcity: 0.8 } },
          relocate: { jobs: { oldcity: 0.001 }, pop: { oldcity: 0.0005 } },
          demand: { sc: 1.08, decayHW: 1.1, hub: 1.1 },
          corridors: [{ a: 'cbd', b: 'panyu_n', f: 1.25 }, { a: 'cbd', b: 'oldcity', f: 1.2 }, { a: 'unicity', b: 'tianhe_w', f: 1.2 }],
          goals: [{ id: 'gz-g3', type: 'connect', months: 48, reward: 45000, title: '新旧中心联系', desc: '珠江新城成为新的中央商务区，与老城之间的商务往来频繁。用地铁连接公园前与珠江新城。', anchors: [OLD, ZJ] },
            { id: 'gz-g4', type: 'connect', months: 48, reward: 45000, title: '番禺北上通勤', desc: '番禺北部的大型社区每天有大量居民到天河上班。用地铁连接市桥、大石与珠江新城。', anchors: [PY, DS, ZJ] }] },
        { id: 'gz-e4', from: 2011, name: '网络化时期', tag: '史实',
          summary: '史实：亚运会后广州南站与高铁带动番禺发展，琶洲会展片区与科学城持续成长；佛山新城成片开发，2016 年潭洲会展中心、2017 年佛山西站启用。估算：就业从珠江新城向琶洲、科学城等副中心扩散，外围居住区的长距离通勤增加；佛山的专业镇转向智能制造，狮山、北滘的岗位继续增长。',
          grow: { pop: { panyu_n: 1.4, baiyun_n: 1.3, longdong: 1.2, tianhe_ne: 1.2, huangpu: 1.2, huadu: 1.3, renhe: 1.2, zskc: 1.5, oldcity: 0.6 }, jobs: { cbd: 1.6, pazhou: 2.0, luogang: 1.8, panyu_n: 1.3, zskc: 1.6, yonghe: 1.3, oldcity: 0.8 } },
          relocate: { jobs: { oldcity: 0.0008 } },
          demand: { sh: 1.05, lz: 1.08, decayHW: 1.15 },
          corridors: [{ a: 'cbd', b: 'panyu_n', f: 1.3 }, { a: 'pazhou', b: 'cbd', f: 1.2 }, { a: 'luogang', b: 'tianhe_w', f: 1.2 }, { a: 'oldcity', b: 'baiyun_n', f: 1.1 }],
          goals: [{ id: 'gz-g5', type: 'connect', months: 48, reward: 45000, title: '琶洲与珠江新城', desc: '琶洲成为会展与互联网企业聚集地，与珠江新城之间通勤频繁。用地铁连接琶洲与珠江新城。', anchors: [PZ, ZJ] },
            { id: 'gz-g6', type: 'connect', months: 48, reward: 50000, title: '科学城通勤', desc: '科学城的岗位快速增长，但距离中心较远。用地铁连接科学城与天河。', anchors: [KXC, THW] },
            { id: 'gz-g7', type: 'connect', months: 36, reward: 40000, title: '南站枢纽接驳', desc: '高铁旅客从广州南站进入市区。用地铁连接广州南站与珠江新城。', anchors: [GZS, ZJ] }] },
        { id: 'gz-e5', from: 2027, name: '模拟未来', tag: '模拟',
          summary: '模拟：此后的发展按模型推演，不代表真实历史。估算：就业继续向科学城、番禺与琶洲等副中心扩散，老城保持稳定；佛山新城、狮山与北滘继续成长，禅城老城保持稳定。',
          grow: { pop: { panyu_e: 1.4, baiyun_w: 1.2, zskc: 1.4, oldcity: 0.7 }, jobs: { luogang: 1.5, panyu_n: 1.4, pazhou: 1.3, cbd: 1.2, zskc: 1.4, oldcity: 0.7 } },
          relocate: { jobs: { oldcity: 0.0005 } },
          demand: { lz: 1.1, decayHW: 1.15 },
          corridors: [{ a: 'cbd', b: 'luogang', f: 1.2 }, { a: 'panyu_n', b: 'cbd', f: 1.3 }] },
      ];
      // 原佛山图的阶段并入：片区倾向按重叠年数加权的几何平均，疏解按重叠比例，走廊按重叠比例取幂；阶段目标放进其开始年份所在的阶段，发布时间不变
      E.forEach(function (e, k) {
        const a = e.from, b = k + 1 < E.length ? E[k + 1].from : a + 15;
        const w = FS.eras.map(function (f, i) { const fb = i + 1 < FS.eras.length ? FS.eras[i + 1].from : 2300; return Math.max(0, Math.min(b, fb) - Math.max(a, f.from)) / (b - a); });
        for (const key of ['pop', 'jobs']) {
          const acc = {}; FS.eras.forEach(function (f, i) { if (!w[i]) return; const m = (f.grow && f.grow[key]) || {}; for (const id in m) acc[id] = (acc[id] || 0) + w[i] * Math.log(m[id]); });
          e.grow[key] = Object.assign({}, e.grow[key]); for (const id in acc) e.grow[key][id] = +Math.exp(acc[id]).toFixed(3);
        }
        FS.eras.forEach(function (f, i) {
          if (!w[i]) return;
          for (const key in f.relocate || {}) { e.relocate = e.relocate || {}; e.relocate[key] = Object.assign({}, e.relocate[key]); for (const id in f.relocate[key]) e.relocate[key][id] = +((e.relocate[key][id] || 0) + w[i] * f.relocate[key][id]).toFixed(6); }
          e.corridors = (e.corridors || []).concat((f.corridors || []).map(function (c) { return { a: c.a, b: c.b, f: +Math.pow(c.f, w[i]).toFixed(3) }; }));
        });
      });
      FS.eras.forEach(function (f, i) {
        let k = 0; while (k + 1 < E.length && E[k + 1].from <= f.from) k++;
        const to = i + 1 < FS.eras.length ? FS.eras[i + 1].from : null;
        for (const gl of f.goals || []) E[k].goals = (E[k].goals || []).concat([Object.assign({}, gl, to ? { from: f.from, to: to } : { from: f.from })]);
      });
      return E;
    })(),
    // 开局简报：开局时这座城市的交通格局（新开存档时显示）
    briefing: {
      lead: '1990 年的广州和佛山都还没有地铁。广州集中在珠江北岸的老城与刚刚起步的天河；佛山市区挤在祖庙和石湾一带，南海、顺德还是两个县，专业镇遍地开花。两座城市在同一张地图上，共用一个资金账户。',
      modes: [['metro', '地铁', '两座城市都还没有地铁。真实的广州地铁 1997 年、广佛线 2010 年才开通，本局由你规划，真实线路不会自动出现。'], ['bus', '公交、自行车与摩托车', '广州的公交线路拥挤，自行车是通勤主力；佛山镇与镇之间靠公路和中巴，摩托车是很多人通勤的工具。'],
        ['bridge', '过江', '珠江上只有海珠桥、人民桥、广州大桥等少数桥梁与轮渡，珠江隧道 1993 年才通车；佛山的东平水道、潭洲水道、顺德水道把城区切开。'], ['rail', '铁路', '广州站、天河站与佛山站承担对外铁路交通。列车本身不参与模拟，但火车站会产生市内接驳出行，地面铁路会阻隔步行。'],
        ['map', '广佛两城', '广州和佛山在同一张地图上，地铁不设市界：线路可以从广州直接修到佛山、列车直通，两城的造价、运营费和票价相同。两城各按自己的人口增长，跨城出行比同城少，广佛同城化后逐步增加。']],
    },
    // 数据来源与真实性说明（日期页）：[标签, 样式, 说明]
    dataNote: [
      ['真实地理', 'hist', '珠江水系与东平水道等河网、湖泊、道路与桥梁、铁路、公园与山林、行政区（街道、镇）边界、地名与地标场地均来自 OpenStreetMap（© OpenStreetMap 贡献者，ODbL），按 250 m 网格投影。'],
      ['史实参考', 'hist', '主要道路与桥梁的通车年份、地标落成年份、区域开发年份、撤县设市与设区、佛山新城与金融高新区建设、专业镇产业的兴起、历史参考任务（参考广州地铁与广佛线的发展时间）。未列出年份的道路随所在区域开放出现。'],
      ['估算', 'est', '1990 年人口与就业分布、两城 1990–2020 年的人口增长曲线、广佛之间的跨城出行比例、出行率、时间价值、汽车拥有水平、造价与运营费用。'],
      ['模拟', 'sim', '2020 年之后的人口增长、新道路与区域开发、居民出行选择、道路拥堵、客流与财政结果；真实的广州地铁、佛山地铁与广佛线不会自动出现。'],
      ['', '', '本游戏仅模拟汽车与地铁等已约定内容，不包含完整现实交通系统，模拟结果不得作为真实广州、佛山交通规划预测。'],
    ],
    taskNote: '历史参考任务参考广州地铁与佛山 1990 年起的发展需求，不要求按真实线路走向建设，只需满足目标描述。',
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
    ].concat(FS.scenarios),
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

    // 区域：按街道（OSM 行政区界）组合；district 为街道缺失时按所属区归入。open 为参考开放年份（null 表示不开放建设）。
    // 广州的片区在前，佛山的片区（juris: 'fs'）接在后面；两城以外的东莞、中山、江门写 foreign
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
      { id: 'panyu_e', name: '番禺东（新造·化龙）', streets: ['新造镇', '化龙镇', '石楼镇', '石碁镇'], open: 2010, plan: 'res', growK: [1.4, 1], pop: 9.95e6 },   // v4.1：番禺东增长由 0.7 提高到 1.4（2020 普查番禺区 266 万，此前本图约 176 万）
      // v2.9 地图向北、向东扩大：新片区只用完全落在新增范围内的街道；跨接缝的太和、江高、龙归、大源等仍按白云区归入白云北，原有范围内每一格的归属不变
      { id: 'newair', name: '新白云机场', poly: [[23.4317, 113.2690], [23.4317, 113.3230], [23.3930, 113.3330], [23.3500, 113.3250], [23.3500, 113.3050], [23.3700, 113.2780], [23.3760, 113.2690]].map(function (p) { return ll(p[0], p[1]); }), open: null, hub: true, empty: true, lockNote: '民用机场照常运营，用地不开发', note: '2004 年 8 月启用（史实）；重要交通枢纽：范围内可以地下设站与地下穿越' },
      { id: 'huadu', name: '花都城区（新华·新雅·花城）', streets: ['新华街道', '新雅街道', '花城街道'], open: 2000, plan: 'mix', growK: [2.2, 1.5], pop: 6.55e6, note: '2000 年花都撤市设区（史实）' },
      { id: 'huadong', name: '花东·花山（空港）', streets: ['花东镇', '花山镇'], open: 2004, plan: 'resind', growK: [1.5, 1], pop: 7.8e6, note: '2004 年新白云机场启用，周边建设空港经济区（史实）' },
      { id: 'renhe', name: '人和·钟落潭', streets: ['人和镇', '钟落潭镇'], open: 2005, plan: 'res', pop: 8.1e6 },
      { id: 'zskc', name: '中新广州知识城', streets: ['九佛街道', '龙湖街道'], open: 2010, plan: 'newtown', growK: [0.6, 1], pop: 9.95e6, note: '2010 年 6 月知识城起步区奠基（史实）' },
      { id: 'yonghe', name: '永和·新龙', streets: ['永和街道', '新龙镇'], open: 2000, plan: 'ind', pop: 6.55e6 },
      { id: 'zengcheng', name: '增城西（新塘·永宁）', streets: ['新塘镇', '永宁街道', '中新镇'], open: 2014, plan: 'resind', growK: [3, 2], pop: 11.3e6, note: '2014 年增城撤市设区（史实）' },
      // foreign（v3.5）：既不属于广州也不属于佛山的邻近城市，广佛市界不在这里画
      // v4.0 地图向东扩大：东莞的中堂、万江、厚街、虎门等镇街一并写进来（这些镇街在原范围内没有格，原有范围的归属不变）
      { id: 'dongguan', name: '东莞（麻涌·中堂·虎门）', streets: ['麻涌镇', '沙田镇', '中堂镇', '望牛墩镇', '洪梅镇', '道滘镇', '高埗镇', '石碣镇', '万江街道', '南城街道', '莞城街道', '东城街道', '厚街镇', '虎门镇', '长安镇'], open: null, empty: true, passOnly: true, foreign: true, lockNote: '东莞市，不在本图开放范围：线路可以穿过，不能设站' },
      // v3.5 地图向南扩大 76 格、向西扩大 92 格：南沙北部、番禺南部与花都西部。沙湾、桥南仍按番禺区归入番禺，石楼、石碁仍归番禺东
      { id: 'nansha', name: '南沙（黄阁·南沙街·横沥）', streets: ['南沙街道', '黄阁镇', '横沥镇', '珠江街道', '港湾街道'], open: 2005, plan: 'newtown', growK: [0.5, 1], pop: 8.9e6, note: '1993 年设南沙经济技术开发区，2005 年 4 月设南沙区，2012 年国务院批复南沙新区（史实）' },
      { id: 'dongchong', name: '东涌·大岗·榄核', streets: ['东涌镇', '大岗镇', '榄核镇'], open: 2012, plan: 'res', pop: 11.0e6, note: '原属番禺，2012 年划归南沙区（史实）' },
      { id: 'huadu_w', name: '花都西部（炭步·赤坭·狮岭·秀全）', streets: ['炭步镇', '赤坭镇', '狮岭镇', '秀全街道'], open: 2000, plan: 'resind', pop: 6.55e6, note: '2000 年花都撤市设区（史实）；狮岭的皮具、炭步与赤坭的工业园是花都西部的就业中心' },
      { id: 'zhongshan', name: '中山（黄圃·东凤·南头）', streets: ['黄圃镇', '东凤镇', '南头镇', '三角镇', '小榄镇'], open: null, empty: true, passOnly: true, foreign: true, lockNote: '中山市，不在本图开放范围：线路可以穿过，不能设站' },   // v4.0 向南扩大：补南头、三角、小榄（原范围内没有格）
      { id: 'jiangmen', name: '江门（鹤山·蓬江）', district: ['鹤山市', '蓬江区'], open: null, empty: true, passOnly: true, foreign: true, lockNote: '江门市，不在本图开放范围：线路可以穿过，不能设站' },
    ].concat(FS.regions, [
      // v4.0 地图向东扩大 72 格、向南扩大 18 格（第 6 版）：新片区追加在末尾（原有片区的编号不变），只用完全落在新增范围内的镇街；
      // 跨接缝的新塘、永宁、中新仍归增城西，横沥、珠江街、港湾仍归南沙，均安、杏坛仍归杏坛·均安，从化太平仍归外围地区
      { id: 'zengcheng_m', name: '增城中部（宁西·朱村·仙村）', streets: ['宁西街道', '朱村街道', '仙村镇', '石滩镇', '小楼镇', '荔湖街道', '荔城街道'], open: 2014, plan: 'resind', growK: [2, 1.5], pop: 11.3e6,
        note: '2014 年增城撤市设区（史实）；宁西一带为增城经济技术开发区，朱村一带规划为广州东部交通枢纽' },
      { id: 'longxue', name: '龙穴岛（南沙港区）', streets: ['龙穴街道'], open: 2005, plan: 'port', pop: 8.9e6, note: '2004 年南沙港区一期投产，2005 年 4 月设南沙区（史实）' },
      { id: 'shenzhen', name: '深圳（宝安）', district: ['宝安区'], open: null, empty: true, passOnly: true, foreign: true, lockNote: '深圳市，不在本图开放范围：线路可以穿过，不能设站' },
    ]),
    defaultRegion: { id: 'outer', name: '外围地区', open: 2015, plan: 'res', pop: 12.25e6 },
    // 片区设施（商业中心、区域医院、文体公园）出现门槛的人口基准：保持扩图前 2020 年的全图人口，原有片区不因 v2.9 扩图推迟出现（见 facility.js）；
    // v3.1 平衡抬高人口曲线后按 2020 年的比例（约 1.28 倍）同步放大，片区设施出现的时机不变。佛山的片区写自己的基准（原佛山图的值）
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
      // v4.0 向东、向南扩大：增城西部与中部、南沙横沥、顺德均安的镇（1990 年估算，位置取 OSM 镇街地名）；新塘是当时增城最大的镇，牛仔服装作坊遍布
      Object.assign((function () { const p = ll(23.1222, 113.6150); return { x: p[0], y: p[1] }; })(), { pop: 6000, jobs: 6000, r: 1.3 }),  // 新塘
      Object.assign((function () { const p = ll(23.1807, 113.5889); return { x: p[0], y: p[1] }; })(), { pop: 1500, jobs: 1500, r: 0.8 }),  // 永宁
      Object.assign((function () { const p = ll(23.1846, 113.7100); return { x: p[0], y: p[1] }; })(), { pop: 2000, jobs: 1200, r: 0.8 }),  // 仙村
      Object.assign((function () { const p = ll(23.2757, 113.6948); return { x: p[0], y: p[1] }; })(), { pop: 2000, jobs: 1000, r: 0.8 }),  // 朱村
      Object.assign((function () { const p = ll(23.2915, 113.6160); return { x: p[0], y: p[1] }; })(), { pop: 2500, jobs: 1200, r: 0.8 }),  // 中新
      Object.assign((function () { const p = ll(22.7346, 113.4810); return { x: p[0], y: p[1] }; })(), { pop: 1500, jobs: 800, r: 0.7 }),   // 横沥
      Object.assign((function () { const p = ll(22.7175, 113.1394); return { x: p[0], y: p[1] }; })(), { pop: 3000, jobs: 2500, r: 0.8 }),  // 均安
    ].concat(FS.centers),
    rural: { pop: 700, jobs: 120 },

    // 道路通车年份（参考）：按名称匹配 OSM 道路；未列出的道路随所在区域开放（老城区视为 1990 年前已有）
    // 铁路通车年份（线路名或前缀 → 年份，或 [通车, 停运]）：开局后才通车或停运的线路，按公开通车时间整理
    railYears: { '广州东环城际线': 2024, '广惠城际线': 2017, '京广高速线': 2009, '荔南联络线': 2009, '贵广客专线': 2014, '南广线': 2014, '江荔联络线': 2018, '广珠城际线': 2011, '广清城际线': 2020, '花广联络线': 2020, '广肇城际线': 2016, '广深港高速线': 2011, '广南联络线': 2010, '广湛高速线': 2027,
      '南沙港线': 2021, '广州地铁18号线': 2021, '广州地铁22号线': 2022, '穗深城际线': 2019, '广珠线': 2012,
      '甬广高速线': 2023, '新塘联络线': 2019, '东莞西联络线': 2026 },   // v4.0 向东扩大：广汕高铁（OSM 写作甬广高速线）2023 年 9 月通车；新塘联络线随穗深城际 2019 年 12 月开通；东莞西联络线按 OSM 的 2026 年 7 月   // v3.5：南沙港铁路 2021 年 6 月通车；18、22 号线在 OSM 里标作普通铁路，2021 年 9 月、2022 年 3 月开通；穗深城际 2019 年 12 月通车；广珠铁路取原佛山图的年份
    roadYears: Object.assign({
      '内环路': 2000, '广园快速路': 1997, '华南快速干线': 1999, '华南快速路': 1999, '新光快速路': 2006, '南沙港快速路': 2004, '广州大道': 1990,
      '广州环城高速公路': 1999, '北二环高速公路': 2002, '广深高速公路': 1997, '广佛高速公路': 1989, '机场高速公路': 2002, '广州机场高速公路': 2002,
      '东风路': 1990, '环市路': 1990, '中山大道': 1990, '黄埔大道': 1990, '天河北路': 1993, '天河路': 1990, '新港路': 1990, '科韵路': 2000, '临江大道': 2010,
      '花城大道': 2003, '金穗路': 2000, '冼村路': 1998, '猎德大道': 2008, '华夏路': 2003, '珠江大道': 2004, '江海大道': 2006, '海珠涌隧道': 2010,
      '黄埔大道东': 1993, '开创大道': 1999, '开发大道': 1995, '广汕公路': 1990, '增槎路': 1990, '白云大道': 2006, '云城东路': 2006, '云城西路': 2006, '齐富路': 2006,
      '龙洞路': 2003, '金沙洲大桥': 2005, '芳村大道': 1990, '花地大道': 2000, '鹤洞路': 1998, '东晓南路': 1995, '南洲路': 1998, '新滘路': 1998, '艺苑路': 1998,
      '大学城外环西路': 2004, '大学城外环东路': 2004, '大学城中环西路': 2004, '大学城中环东路': 2004, '番禺大道': 2001, '迎宾路': 1995, '兴南大道': 2006,
      '南沙港快速': 2004, '莞佛高速': 2019,   // v3.5 向南扩大：OSM 里南沙港快速路写作「南沙港快速」；莞佛高速的南沙大桥（原虎门二桥）2019 年 4 月通车
    }, FS.roadYears),
    // 桥梁与隧道通车年份（名称包含即匹配）；未列出的跨江桥梁默认 2000 年（佛山按 juris 的 bridgeYear，1990 年）
    bridgeYears: {
      '海珠桥': 1933, '人民桥': 1967, '珠江大桥': 1960, '广州大桥': 1985, '海印桥': 1988, '洛溪大桥': 1988, '江湾大桥': 1998, '解放大桥': 1998, '鹤洞大桥': 1998,
      '华南大桥': 1998, '丫髻沙大桥': 2000, '琶洲大桥': 2006, '猎德大桥': 2009, '新光大桥': 2006, '黄埔大桥': 2008, '珠江隧道': 1993, '洲头咀隧道': 2015,
      '生物岛隧道': 2011, '大学城隧道': 2004, '东圃大桥': 1998, '番禺大桥': 1998, '鹤洞': 1998, '新造大桥': 2004, '仑头—生物岛大桥': 2011, '仑头大桥': 2011,
      '金沙洲大桥': 2005, '同德围': 2016, '海心桥': 2021, '车陂隧道': 2018, '沥滘大桥': 2013, '东沙大桥': 2005, '广州环城高速': 1999,
      '虎门大桥': 1997, '南沙大桥': 2019,   // v4.0 向东扩大：虎门大桥 1997 年 6 月通车，南沙大桥（原虎门二桥）2019 年 4 月通车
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
      // 沙面岛中心在陆地上，但所在网格以水面为主，按岸边地标启用。
      { id: 'sm', name: '沙面建筑群', x: 16.45, y: 47.05, w: 880, d: 300, rot: -3, year: 1861, kind: 'colonial', shore: true },
      { id: 'nyw', name: '南越王墓', x: 22.81, y: 32.93, w: 172, d: 124, year: 1983, kind: 'museum' },
      { id: 'njs', name: '农民运动讲习所旧址', x: 29.13, y: 37.55, w: 157, d: 60, year: 1926, kind: 'traditional' },
      { id: 'lsly', name: '广州起义烈士陵园', x: 33.05, y: 36.95, w: 640, d: 390, rot: -19, year: 1957, kind: 'memorial' },
      { id: 'hhg', name: '黄花岗七十二烈士墓', x: 36.65, y: 32.27, w: 520, d: 390, year: 1912, kind: 'memorial' },
      { id: 'yxst', name: '越秀山体育场', x: 24.87, y: 33.58, w: 240, d: 160, year: 1950, kind: 'stadium' },
      { id: 'hpjx', name: '黄埔军校旧址', x: 89.95, y: 55.93, w: 260, d: 195, rot: -15, year: 1924, kind: 'colonial', shore: true },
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
    // 枢纽 pax 为市内接驳出行（汽车 + 地铁，到达与离开合计，万人次/日），其他 w 为占全市同类出行吸引的比例（合图后按本城约占全图的份额换算，见下方）。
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
      { id: 'gz_zsy', n: '中山大学附属第一医院', t: 'hosp', at: ll(23.12932, 113.28619), w: 0.05 },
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
      // 中心城区外设施（位置取 OSM）
      { id: 'gz_clwild', n: '长隆野生动物世界', t: 'scenic', at: ll(23.00546, 113.31022), y0: [1997, 12], w: 0.008, note: '1997 年底开业（史实，前身为香江野生动物世界）。' },
      { id: 'gz_clhappy', n: '长隆欢乐世界', t: 'scenic', at: ll(23.00265, 113.32414), y0: [2006, 4], w: 0.01, note: '2006 年 4 月开业（史实）。' },
      { id: 'gz_lianhuashan', n: '莲花山旅游区', t: 'scenic', at: ll(22.99054, 113.49704), w: 0.004 },
      { id: 'gz_shawan', n: '沙湾古镇', t: 'scenic', at: ll(22.90469, 113.33170), w: 0.003 },
      { id: 'gz_baomo', n: '宝墨园', t: 'scenic', at: ll(22.89715, 113.28896), w: 0.003 },
      { id: 'gz_yuyin', n: '余荫山房', t: 'scenic', at: ll(23.01398, 113.38977), w: 0.002 },
      { id: 'gz_nstianhou', n: '南沙天后宫', t: 'scenic', at: ll(22.76001, 113.61570), w: 0.003 },
      { id: 'gz_hpport', n: '黄埔古港', t: 'scenic', at: ll(23.08774, 113.38563), w: 0.002 },
      { id: 'gz_shiqiao', n: '市桥商圈', t: 'shop', at: ll(22.95200, 113.35631), w: 0.02 },
    ],

    // 区名（标注位置按所属街道计算）
    districtLabels: [
      ['越秀', ['人民街道', '光塔街道', '北京街道', '洪桥街道', '流花街道', '六榕街道']], ['东山', ['东山街道', '农林街道', '梅花村街道', '黄花岗街道', '大东街道']],
      ['荔湾', OLD_LIWAN], ['海珠', ['瑞宝街道', '南洲街道', '凤阳街道', '江海街道']], ['天河', ['天河南街道', '林和街道', '石牌街道', '员村街道', '天园街道']],
      ['白云', ['三元里街道', '棠景街道', '景泰街道', '同德街道', '黄石街道']], ['黄埔', ['黄埔街道', '鱼珠街道', '红山街道', '文冲街道', '大沙街道']],
      ['芳村', ['石围塘街道', '东漖街道', '茶滘街道', '海龙街道', '花地街道', '冲口街道']], ['番禺', ['大石街道', '钟村街道', '南村镇', '石壁街道']],
      ['萝岗', ['萝岗街道', '联和街道']], ['大学城', ['小谷围街道']],
      ['增城', ['新塘镇', '永宁街道', '宁西街道', '仙村镇', '朱村街道']],   // v4.0 向东扩大
    ].concat(FS.districtLabels),

    // 城市发展事件（tag：史实 / 估算 / 模拟）。只能在末尾追加（已发生记录按序号保存）：广州的纪事在前，原佛山图的纪事接在后面（v3.9）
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
      { y: 2027, m: 1, tag: '模拟', title: '进入模拟发展阶段', desc: '此后人口、道路和区域变化按模拟规则推演，不代表真实历史。' },
      // v2.2 新增（追加在末尾，保持已有事件的序号与存档一致）
      { y: 2010, m: 1, tag: '史实', title: '广州南站启用', desc: '武广高铁的广州终点站在番禺北部启用，带动周边居住与商务开发。', fx: { grow: { region: 'panyu_n', pop: 1.2, jobs: 1.3, years: 6 } } },
      // v2.9 地图向北、向东扩大（追加在末尾）
      { y: 2000, m: 5, tag: '史实', title: '花都撤市设区', desc: '花都市改为广州市花都区，花都城区与白云北部的联系更加紧密。' },
      { y: 2010, m: 6, tag: '史实', title: '中新广州知识城起步区奠基', desc: '黄埔北部的九龙一带开始建设知识城，产业与人口逐步向这里集中。', fx: { grow: { region: 'zskc', pop: 1.2, jobs: 1.4, years: 6 } } },
      { y: 2014, m: 2, tag: '史实', title: '增城撤市设区', desc: '增城市改为广州市增城区，新塘一带与黄埔、天河的联系更加紧密。', task: { id: 'gz-e3', type: 'regionCov', regions: ['zengcheng'], areaName: '新塘·永宁', target: 0.2, months: 72, gate: 'reach', rewardMonths: 1.2, title: '新塘进城', desc: '增城撤市设区，新塘和永宁成了广州的新城区，居民进城要换几趟车。让这一带两成的居民步行就能到地铁站。' } },
      { y: 2018, m: 4, tag: '史实', title: '白云机场 T2 航站楼启用', desc: '白云机场的旅客吞吐能力大幅提升，往返机场的出行随之增加。' },
      { y: 2025, m: 10, tag: '史实', title: '白云机场 T3 航站楼与第五跑道投运', desc: '白云机场进入五条跑道、三座航站楼同时运行的时期。' },
    ].concat(FS.events),
    // v4.1 补充的 2021—2026 年纪事（史料统一到 2026 年）：载入时排在机制库生成的事件之后（maps.js），旧存档已触发事件的序号不变
    eventsLate: [
      { y: 2021, m: 5, tag: '史实', title: '疫情防控', desc: '荔湾等地出现本地疫情，部分街道封控、全民核酸检测，地铁客流一度下降。', fx: { demand: { hw: 0.8, sc: 0.7, sh: 0.75, lz: 0.6, hub: 0.7, months: 1, fade: 1 } } },
      { y: 2021, m: 9, tag: '史实', title: '史实背景：18 号线首通段开通', desc: '9 月 28 日，冼村至万顷沙的 18 号线首通段开通，最高时速 160 公里，从珠江新城到南沙约半小时。' },
      { y: 2022, m: 11, tag: '史实', title: '疫情防控', desc: '海珠等区疫情扩散，多区临时封控、停课停业，地铁客流骤降；月底起逐步解封。', fx: { demand: { hw: 0.55, sc: 0.4, sh: 0.55, lz: 0.4, hub: 0.5, months: 1, fade: 1 } } },
      { y: 2023, m: 12, tag: '史实', title: '广州白云站启用', desc: '棠溪的广州白云站启用，京广线的普速列车陆续由广州站转到这里。' },
      { y: 2024, m: 12, tag: '史实', title: '史实背景：11 号线环线开通', desc: '12 月 28 日，环绕中心城区的 11 号线开通，与多条线路换乘。' },
      { y: 2025, m: 11, tag: '史实', title: '第十五届全运会', desc: '粤港澳三地合办的第十五届全运会在广州开幕，各赛区迎来大客流。' },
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
        id: 'h5', appear: [2005, 1], deadline: [2010, 11], type: 'coverage', target: 0.29, reward: 300000, juris: 'gz',   // v2.9 地图扩大到花都与白云北部后按人口比例由 35% 换算，难度不变；v3.9 合图后只统计广州的人口（juris）；v4.0 东扩后按 2010 年约 4% 的新增人口由 30% 换算
        title: '2010 年亚运会：地铁覆盖',
        desc: '亚运会前，步行 15 分钟可到达地铁站的人口占广州全市人口不低于 29%（佛山的人口不计入）。',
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
    ].concat(FS.histTasks, [
      // v4.0 地图向东扩大到新塘、仙村（追加在末尾）
      {
        id: 'h8', appear: [2012, 1], deadline: [2017, 12], type: 'connect', reward: 200000,
        title: '参考 13 号线：地铁到新塘（2017 年开通）',
        desc: '连接黄埔鱼珠与增城新塘的东西向线路。增城西部预计 2014 年开放建设。',
        anchors: [anchor('黄埔（鱼珠一带）', '鱼珠', 5, 92.9, 49.7), anchor('增城新塘', '新塘', 6, 163.4, 35.6)],
      },
    ]),
    dynTasks: FS.dynTasks,

    // 线路颜色按广州地铁现行配色（第 N 条线路用 N 号线的颜色）：1 黄、2 蓝、3 橙、4 绿、5 红、6 紫红、7 浅绿、8 青、9 薄荷绿、
    // 13 橄榄、14 棕红、18 深蓝、21 深紫、22 橙红（色值为近似）；其余编号的颜色为自拟，与已有线路区分
    lineColorsNice: ['#f3d03e', '#00629b', '#eca154', '#00843d', '#c5003e', '#80225f', '#97d700', '#008c95', '#71cc98', '#5b9bd5', '#d17fb5', '#6e5ba8',
      '#8e8c13', '#81312f', '#d9822b', '#4fa0a6', '#b36a9e', '#0047ba', '#9c8b6e', '#2c9f7a', '#201747', '#cd5a13'],
    stationNameRepair: { revision: 1, labels: stationNameRepairs },
  };
  // 地名：OSM 地铁站、火车站与街区名（车站命名参考）
  CM.DATA.places = ((CM.GEO && CM.GEO.places) || []).map(function (p) { return [p[0], p[1], p[2], p[3]]; });
  // v4.0 扩图（第 6 版）：片区提前开放的人口门槛（pop，与所属城市的图内人口比较）按扩图前后的曲线在同一时刻的比例放大，开放时机与扩图前一致
  (function () {
    const PRE6 = {
      gz: [[1990, 4.47e6], [1995, 5.37e6], [2000, 7.31e6], [2005, 9.07e6], [2010, 11.27e6], [2015, 13.36e6], [2020, 15.86e6], [2030, 17.63e6], [2045, 18.77e6], [2070, 19.45e6], [2300, 19.92e6]],
      fs: [[1990, 2.68e6], [1995, 3.36e6], [2000, 4.5e6], [2005, 5.25e6], [2010, 6.04e6], [2015, 6.84e6], [2020, 8.03e6], [2030, 8.79e6], [2045, 9.33e6], [2070, 9.65e6], [2300, 9.87e6]],
    };
    const cur = {}; for (const j of CM.DATA.juris.list) cur[j.id] = j.pop;
    const yearAt = function (c, v) { if (v <= c[0][1]) return c[0][0]; for (let i = 1; i < c.length; i++) if (c[i][1] >= v) { const a = c[i - 1], b = c[i]; return a[0] + (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1]); } return c[c.length - 1][0]; };
    const openK = function (v, id) { const pre = PRE6[id]; if (!pre || !cur[id] || !(v > 0)) return v; const y = yearAt(pre, v); return Math.round(v * CM.U.interp(cur[id], y) / CM.U.interp(pre, y) / 1e4) * 1e4; };
    for (const r of CM.DATA.regions) if (r.pop) r.pop = openK(r.pop, r.juris || 'gz');
    const dr = CM.DATA.defaultRegion; if (dr && dr.pop) dr.pop = openK(dr.pop, 'gz');
  })();
  // 直接写出广州格坐标的地标与模拟规划道路：换算到当前格网（见 OX、OY）；佛山的地标已按本图格坐标写出，接在后面
  if (OX || OY) {
    for (const lm of CM.DATA.landmarks) { lm.x += OX; lm.y += OY; }
    for (const sr of CM.DATA.simRoads) sr.p = sr.p.map(function (q) { return [q[0] + OX, q[1] + OY]; });
  }
  CM.DATA.landmarks = CM.DATA.landmarks.concat(FS.landmarks);
  // 广佛正式图的重点院区。坐标为全图米，沿用珠江片区的手绘边界与建筑意向，进场时再按正式图岸线与道路退让。
  CM.DATA.groundSites = {
    // 华农五山与小谷围十校。每校一片连续院区，楼群与运动场按比例概括，接驳独立计算。
    // © OpenStreetMap contributors (ODbL)，关系 12384400、13900183、13970366–13970368、13970405–13970409、17909943。
    fac_gz_scau: {"style":"botanic","ring":[[41283,29283],[41351,29348],[41443,29363],[41463,29409],[41461,29560],[41520,29565],[41569,29610],[41719,29623],[41759,29667],[42027,29634],[42074,29663],[42336,29709],[42496,29654],[42655,29272],[42678,29136],[42671,29035],[42638,28940],[42550,28852],[42533,28779],[42454,28786],[42423,28760],[42420,28719],[42449,28682],[42426,28613],[42426,28518],[42392,28458],[42253,28394],[41849,28328],[41699,28290],[41532,28220],[41527,28273],[41595,28488],[41571,28569],[41496,28628],[41459,28632],[41366,28597],[41222,28432],[41169,28384],[41110,28361],[41076,28424],[41024,28456],[40943,28468],[40938,28485],[41088,28487],[41214,28669],[41255,28909],[41245,29154]],"main":[41676,29286,122,42,0],"wings":[[42325,29636,109,38,0,16,1],[42073,29338,105,38,-90,23,3],[41631,28343,109,32,21,19,3],[41490,29003,109,38,1,19,3],[42432,29617,85,38,1,16,2],[42191,28724,87,38,-90,23,2],[42037,28426,109,36,0,23,3],[42157,29621,109,38,1,19,1],[41942,29449,94,38,-1,23,1],[42260,28622,109,38,0,19,2],[41135,28415,70,29,-4,19,2],[41536,28838,60,38,-90,19,1],[42458,28818,109,38,5,13,3],[41670,29075,109,38,78,16,3],[42346,28916,109,38,0,19,1],[42079,28533,57,35,0,13,2],[42296,28528,49,33,0,13,1],[42362,28530,49,33,0,13,3],[42162,28532,49,33,0,19,3],[42224,28531,49,33,0,23,1],[41486,29110,73,38,2,13,1],[41644,28511,58,27,2,23,1],[41813,29218,55,38,89,23,1],[41565,29417,52,13,-1,19,3],[42167,29516,87,38,-1,23,2],[42197,29419,36,31,14,13,1],[42396,28654,93,38,54,19,2],[41954,29368,84,13,0,19,1],[41701,28996,44,27,-12,16,3],[41851,29151,55,38,89,19,2],[41411,28838,58,15,0,16,2],[41284,28711,32,15,-9,23,3],[41974,29234,39,12,-3,13,1],[41487,29208,32,32,30,13,1],[42084,28484,68,18,0,13,3],[41914,29565,51,16,-1,23,2],[41721,28542,43,18,0,23,1],[42195,28935,73,10,0,19,1],[41381,28693,89,38,-90,19,1],[41872,28784,68,10,-31,13,1],[41591,29460,45,23,-1,23,3],[42068,29477,76,38,89,16,2],[42153,29415,37,17,14,13,1],[42147,29442,37,17,20,16,1]],"yards":[[41882,28465,176,93,-90,1],[42247,28479,29,15,-90,2],[42210,28479,29,15,-90,2],[42060,28880,30,14,76,2]]},
    fac_gz_gdufs_south: {"style":"college","ring":[[45880,40137],[45996,40231],[46108,40166],[46198,40061],[46208,40021],[46324,39848],[46432,39786],[46511,39715],[46639,39480],[46468,39318],[46334,39130],[46265,38829],[46203,38723],[46123,38644],[45933,38965],[45880,39130],[45878,39314],[45899,39399],[45942,39442],[45923,39514],[45989,39814],[45969,39918]],"main":[46068,39295,122,61,52],"wings":[[46113,39141,103,38,-37,19,1],[46082,38825,96,38,6,23,2],[46086,39669,80,38,51,23,1],[46291,39210,61,25,-36,16,2],[46030,39847,78,38,0,16,3],[46146,40057,76,38,1,23,2],[46016,40122,76,38,1,19,3],[46116,39976,71,38,0,13,2],[46137,39911,71,38,0,13,3],[46066,40057,75,38,1,23,3],[46031,39902,77,38,17,16,2],[46407,39621,105,38,48,13,1],[46234,39559,84,9,1,16,3],[46525,39535,96,38,1,13,3],[46211,39814,48,13,0,16,1],[46142,39828,58,10,0,19,3],[46161,38926,109,32,78,23,2],[46244,39127,93,38,-90,23,1],[46171,39783,66,38,-37,19,2],[46142,39862,58,11,0,13,1],[46225,39851,66,15,0,13,1],[46132,39455,106,36,14,16,1],[46211,39937,109,38,-54,13,1]],"yards":[[46225,38909,134,80,76,1],[45934,39206,134,80,-90,1],[45912,39347,28,15,-90,2],[45894,39316,28,15,-90,2]]},
    fac_gz_sysu_east: {"style":"college","ring":[[44799,39458],[45069,39754],[45114,39774],[45132,39822],[45458,40169],[45708,40104],[45695,39836],[45573,39840],[45539,39815],[45508,39515],[45476,39462],[45508,39418],[45597,39393],[45854,39386],[45837,39192],[45864,39039],[46078,38614],[45968,38562],[45812,38544],[45676,38571],[45627,38593],[45597,38639],[45547,38642],[45225,38861],[45090,38980],[44979,39126]],"main":[45492,38964,66,56,0],"wings":[[45830,38705,102,38,-90,19,2],[45252,39844,109,38,-43,23,2],[45588,39319,94,38,-90,19,2],[45407,39298,79,38,0,16,1],[45720,38700,85,38,0,19,1],[45320,39653,87,25,-44,10,2],[45709,39275,109,27,-90,13,1],[45464,39804,109,38,-20,13,3],[45491,39922,104,38,85,13,1],[44941,39468,88,32,-1,19,2],[45280,39252,72,38,51,10,2],[44944,39367,92,34,2,19,3],[45935,38792,65,38,-60,16,2],[44923,39419,87,23,0,19,1],[45124,39388,103,28,5,19,3],[45954,38665,70,38,-30,10,2],[45709,38904,82,18,0,16,2],[45177,39347,103,28,5,19,3],[45705,38990,74,18,0,16,3],[45213,39305,70,28,8,19,3],[45709,38947,82,18,0,16,3],[45391,39614,34,32,85,10,1],[45705,39033,73,18,0,16,1],[45105,39181,92,38,49,19,2],[45053,39221,97,38,46,19,2],[45076,39109,83,38,0,19,3],[45714,38861,91,18,0,16,3],[45768,38609,30,29,0,10,3],[45220,39753,64,35,-43,19,2],[45478,39135,42,38,-90,10,2],[45354,39209,109,27,13,19,3],[45399,39174,109,27,13,19,1],[45221,39039,73,38,57,10,3],[45331,38946,94,38,6,10,2]],"yards":[[45777,39275,132,83,-90,1],[45280,39454,132,81,-90,1],[45441,39385,28,15,-90,2],[45478,39353,28,15,-90,2]]},
    fac_gz_xhcm: {"style":"college","ring":[[44228,39983],[44186,40034],[44388,40282],[44468,40352],[44578,40393],[44574,40557],[44716,40557],[44805,40403],[44678,40267],[44633,40251],[44612,40196],[44342,39908],[44297,39927],[44267,39981]],"main":[44537,40164,58,53,-42],"wings":[[44373,39987,109,38,46,16,1],[44699,40358,70,14,0,23,2],[44249,40034,99,19,0,19,2],[44684,40549,64,14,0,23,1],[44725,40475,64,14,0,23,1],[44674,40309,58,30,0,33,3],[44287,40082,82,24,-2,19,1],[44336,40173,59,38,51,13,3]],"yards":[[44612,40450,72,50,-90,1]]},
    fac_gz_scnu_city: {"style":"college","ring":[[43897,40252],[43779,40351],[43658,40491],[43667,40507],[43997,40653],[44070,40734],[44095,40825],[44062,41158],[44086,41319],[44182,41305],[44323,41236],[44409,41161],[44508,41033],[44545,41034],[44577,41059],[44721,41067],[44915,41023],[45070,41016],[45149,40968],[45070,40854],[44961,40888],[44873,40894],[44669,40823],[44556,40821],[44531,40793],[44536,40717],[44579,40687],[44816,40679],[44981,40718],[45031,40707],[45022,40635],[44812,40412],[44781,40456],[44721,40560],[44716,40563],[44574,40563],[44570,40561],[44533,40561],[44507,40516],[44513,40402],[44395,40330],[44160,40050],[44002,40166],[43981,40235]],"main":[44430,40876,122,61,-49],"wings":[[44099,40153,101,38,-46,10,1],[44744,40899,67,38,0,13,3],[44222,40197,101,38,75,13,3],[44211,40664,109,18,0,19,3],[44146,40280,61,38,0,10,1],[44159,40162,95,38,-67,10,1],[44215,40700,109,16,0,19,1],[44222,40735,108,15,0,19,1],[45000,40919,60,18,0,23,3],[44230,40764,92,12,0,19,2],[44756,40971,66,17,0,23,3],[44897,40606,59,18,0,23,1],[44921,40989,66,38,0,23,3],[44999,40990,66,38,0,23,1],[44329,40587,109,38,51,19,2],[44388,40488,109,25,-89,10,1],[44834,40991,66,38,0,23,2],[44298,41053,109,38,-11,19,2],[44149,40590,40,16,-90,23,2],[44806,40906,27,26,0,35,3],[44898,40918,27,26,0,35,2],[44942,40915,27,26,0,35,1],[44850,40918,27,26,0,35,2],[44838,40492,53,24,0,23,2],[44866,40526,59,24,0,23,1],[44897,40560,59,24,0,23,3],[44341,40685,46,21,50,19,1],[44287,40619,45,38,50,13,1],[44211,40300,57,23,34,19,2]],"yards":[[44459,40489,133,81,-89,1],[44648,40978,127,81,-90,1],[44745,41039,28,15,-90,2],[44625,40841,28,15,-90,2]]},
    fac_gz_gzhu: {"style":"college","ring":[[42929,41762],[42969,42424],[42984,42440],[43406,42401],[43886,42411],[44282,42460],[44309,42445],[44311,42247],[44290,42204],[44300,42127],[44261,41988],[44186,41865],[44059,41743],[43766,41554],[43750,41498],[43408,41272],[43376,41281],[43280,41438],[43163,41578]],"main":[43390,42017,122,61,0],"wings":[[43532,41541,109,38,-90,10,3],[43964,41815,66,38,-49,10,1],[43725,41801,67,38,48,10,3],[43600,41956,109,38,63,13,3],[43657,41907,69,38,73,13,2],[43282,42267,109,38,-90,23,2],[43488,42266,109,38,-82,19,3],[43670,41739,61,16,48,23,3],[43770,41754,63,38,47,23,1],[43618,41776,29,28,45,35,2],[43820,41708,62,38,48,23,2],[44162,42046,71,38,-90,13,1],[43614,41514,45,26,0,35,2],[43321,41514,109,28,-90,10,2],[43889,42307,35,34,-80,10,1],[43937,42052,58,11,8,23,1],[44081,42236,46,29,6,35,2],[44140,42243,47,29,6,35,2],[43710,41707,63,38,48,23,2],[43635,41583,87,38,0,35,2],[44093,42068,51,11,6,23,2],[44006,42060,51,11,6,23,3],[43761,41662,63,38,48,23,2],[43331,41732,62,9,-90,23,2],[43390,41674,34,16,0,10,3],[43454,42083,66,38,0,16,2],[43033,41808,24,17,-68,16,2],[44006,42111,58,38,6,23,3],[43930,42103,58,38,6,23,3],[43775,41942,64,38,24,23,2],[44096,42019,51,38,3,23,1],[43741,42079,64,38,8,23,3],[43753,42010,64,38,14,23,3],[43812,41873,64,38,33,23,3],[43900,41767,64,38,40,23,3],[43855,41818,64,38,40,23,3],[43947,42003,54,38,12,23,1],[44161,42128,54,38,6,23,1],[44088,42120,54,38,6,23,1],[43144,41746,34,12,-52,13,3],[43854,41968,59,30,26,16,2],[43884,41909,63,38,33,23,3],[43832,42024,64,38,15,23,3],[43820,42092,64,38,7,23,2]],"yards":[[43394,41514,131,82,-90,1],[44217,42331,132,79,-86,1],[43389,41736,98,84,0,1],[44057,42016,43,19,-86,2]]},
    fac_gz_gafa: {"style":"college","ring":[[44419,41976],[44486,42217],[44450,42493],[44858,42599],[44871,42585],[44880,42362],[44870,42254],[44854,42205],[44816,42180],[44808,42119],[44727,42022],[44689,41946],[44574,41896],[44504,41842],[44500,41901]],"main":[44601,42072,80,27,0],"wings":[[44633,42025,109,23,0,19,1],[44813,42541,56,38,-90,19,1],[44710,42333,109,21,0,23,2],[44661,42434,109,21,0,23,3],[44662,42384,109,21,0,19,2],[44505,42152,49,38,0,16,3],[44738,42114,78,38,0,13,3],[44601,42168,80,22,0,16,1],[44808,42317,47,38,-90,16,3],[44646,41981,80,15,0,23,3],[44725,42062,32,17,0,23,1]],"yards":[[44539,42383,130,77,-90,1],[44507,42040,64,62,89,2],[44663,42115,39,30,0,2],[44665,42061,39,30,0,2]]},
    fac_gz_gdut_city: {"style":"college","ring":[[44711,41815],[44750,41970],[44894,42133],[44930,42326],[45130,42293],[45551,42383],[45609,42419],[45636,42499],[45620,42643],[45565,42839],[45574,42854],[45886,42882],[46170,42846],[46413,42728],[46752,42498],[46246,41947],[46183,41927],[46164,41860],[45888,41571],[45766,41558],[45639,41505],[45573,41658],[45549,41965],[45512,42004],[45266,42003],[45234,41978],[45245,41812],[45302,41636],[45290,41620],[45183,41615],[44975,41658],[44885,41642],[44794,41603],[44736,41693]],"main":[45931,42364,83,61,0],"wings":[[45672,42126,106,38,-90,19,1],[45337,42081,109,38,-90,10,2],[45629,41739,109,24,0,23,3],[46132,42023,79,38,0,26,1],[45629,41788,109,22,0,23,1],[45632,41692,109,23,0,23,1],[45642,41867,92,38,0,10,3],[46247,42037,102,26,0,13,1],[45640,41645,105,24,0,29,1],[46041,41834,100,23,0,23,3],[46041,41882,100,23,0,23,3],[45928,41834,94,23,0,23,1],[45928,41786,94,23,0,23,1],[45929,41929,94,23,0,23,1],[45928,41882,94,23,0,23,1],[45928,41739,94,23,0,23,2],[46228,41989,62,27,-1,16,3],[46198,42730,62,38,1,13,3],[45712,41589,52,26,0,35,2],[46028,41786,75,23,0,23,2],[46020,42033,109,33,0,26,1],[46121,42188,41,26,-90,10,2],[45474,42130,109,12,-90,10,2],[45842,41684,36,33,-90,10,2],[46136,42121,25,22,0,10,1],[46105,42121,25,22,0,10,3],[46093,42697,109,16,-90,10,3],[45045,41918,33,12,0,10,3]],"yards":[[45032,42200,176,98,3,1],[45720,42526,131,81,-90,1],[45535,42129,133,79,-90,1],[44994,41761,79,43,-90,2]]},
    fac_gz_scut_city: {"style":"college","ring":[[46390,40778],[46428,40867],[46438,40951],[46381,41163],[46626,41425],[46683,41439],[46706,41511],[47167,41989],[47369,41670],[47381,41614],[47431,41588],[47547,41460],[47318,41331],[47270,41266],[47247,41178],[47275,41055],[47385,40919],[47458,40785],[47497,40654],[47505,40563],[47377,40545],[47147,40563],[47142,40651],[47096,40682],[46925,40677],[46898,40644],[46900,40592],[46884,40585]],"main":[46967,41379,122,61,-58],"wings":[[46587,40898,74,38,1,16,2],[46612,40821,109,38,1,16,2],[47425,41509,105,38,-58,19,3],[47304,41715,109,38,-58,23,1],[46480,40901,66,38,-89,16,2],[46843,40626,77,38,-17,16,2],[46572,41110,75,38,1,19,2],[46778,40807,93,38,-64,16,1],[46451,41112,95,38,1,23,2],[46702,40755,62,38,1,16,2],[47126,41340,68,38,0,19,3],[46573,41203,59,38,1,13,2],[46603,41265,59,38,1,13,2],[46698,41144,82,38,-81,19,3],[47274,40606,81,29,-12,35,2],[47038,40987,84,38,-1,16,3],[47424,40600,68,38,2,35,2],[46522,40751,89,38,-22,16,2],[46619,40712,89,38,-22,23,2],[47277,41398,60,38,0,23,2],[47341,41440,60,38,0,16,3],[47214,41354,60,38,0,13,3],[46716,40684,80,38,-21,13,2],[47106,40966,34,31,89,13,2],[46451,40809,97,38,68,13,2],[47340,40859,53,36,10,23,3],[46529,41043,109,27,0,13,2],[46535,40971,109,38,3,19,2],[47116,41522,29,27,32,19,1],[47184,41562,29,27,32,19,1],[47172,41429,29,27,32,16,3],[47239,41470,29,27,32,16,3],[47135,41632,60,38,0,23,1],[47069,41589,60,38,0,19,3],[47205,41673,60,38,0,19,1],[46674,41321,28,21,1,23,2],[46654,41380,28,21,1,19,2],[46693,41264,28,21,1,16,2],[46637,41196,28,21,1,16,2],[46666,41230,28,21,1,13,2],[47403,40827,45,35,47,19,1],[47320,41511,48,38,31,23,2],[46533,41289,108,38,46,19,2],[47134,41148,22,22,-90,19,2]],"yards":[[46827,41506,135,80,78,1],[46693,41012,135,80,-82,1],[46880,40977,91,83,0,2],[46794,41367,98,85,78,2]]},
    fac_gz_gzucm: {"style":"college","ring":[[46053,40534],[46141,40606],[46175,40565],[46275,40547],[46362,40441],[46511,40410],[46606,40328],[46678,40326],[46809,40415],[46881,40387],[46910,40319],[46954,40314],[46987,40341],[47486,40154],[47517,40115],[47574,40107],[47591,40067],[47240,39766],[47168,39744],[47090,39706],[47060,39670],[46852,39582],[46553,39985],[46552,40051],[46497,40085],[46382,40264],[46277,40351],[46051,40471],[46040,40497]],"main":[47087,40017,122,61,-67],"wings":[[47282,39869,85,38,23,23,2],[47204,40154,109,38,-37,19,2],[46902,40144,90,38,34,19,2],[46978,40045,89,38,24,23,3],[46757,39859,109,20,0,13,1],[46306,40363,55,31,-27,16,3],[46800,39773,79,20,1,16,3],[46754,39816,72,18,0,19,3],[47346,40166,75,38,-14,13,3],[46568,40249,57,38,63,13,1],[46718,39933,87,38,1,23,3],[46978,39751,88,38,23,16,3],[47250,39990,78,38,-90,13,1],[46730,40015,58,38,1,16,1],[46948,39882,109,38,-66,19,2],[46535,40123,24,21,-24,19,1],[46575,40152,24,21,-24,23,1],[46615,40182,24,21,-24,16,2],[46145,40481,81,38,63,19,2],[46289,40452,69,38,-27,16,3],[47024,40183,42,27,28,23,1],[46247,40402,43,38,63,16,1],[46209,40448,81,38,63,16,3],[46249,40510,39,17,-29,23,3],[46510,40185,78,38,64,23,2],[46495,40287,44,38,-25,19,2],[46359,40335,44,38,-25,19,1],[46666,40203,24,21,-24,16,2],[46618,40256,24,21,-24,19,1],[47148,39829,71,38,23,16,2],[46543,40324,49,20,-27,23,3],[46422,40305,90,38,61,23,1],[46907,39827,66,38,1,19,2]],"yards":[[47436,40061,127,80,-90,1],[46753,40304,127,80,36,1],[46511,40376,86,31,-27,2],[46815,40164,50,44,-54,2]]},
    fac_gz_gdpu: {"style":"college","ring":[[46292,40672],[46550,40529],[46847,40431],[46891,40459],[46947,40461],[46988,40520],[47504,40506],[48027,40636],[48044,40624],[48076,40449],[48028,40373],[47639,40104],[47545,40169],[46973,40385],[46935,40415],[46879,40397],[46859,40402],[46811,40421],[46806,40420],[46676,40332],[46608,40334],[46512,40416],[46366,40446],[46278,40553],[46171,40579],[46161,40591],[46151,40622],[46245,40675]],"main":[47626,40490,122,61,11],"wings":[[46419,40557,56,38,-27,13,1],[47923,40495,109,29,-76,19,3],[47714,40267,68,38,0,16,1],[47514,40231,109,38,0,16,2],[46721,40417,79,38,35,19,1],[48011,40461,67,38,14,13,3],[47792,40296,66,38,0,13,3],[47862,40346,67,38,1,13,3],[47396,40258,73,26,1,19,1],[47599,40339,93,38,53,19,3],[46478,40528,41,31,-27,19,1],[46586,40418,64,38,-25,13,2],[47626,40212,59,18,1,19,2],[46620,40472,41,37,-27,13,3],[46522,40507,39,32,-27,16,3],[46345,40527,66,38,-28,13,2],[46363,40591,58,38,-28,19,3],[46300,40626,58,38,-28,19,2],[46573,40484,38,35,-27,16,1],[47979,40580,69,38,15,23,3]],"yards":[[47272,40374,135,80,-90,1],[47030,40499,74,32,0,2],[47344,40425,71,32,-90,2],[46519,40438,65,30,-27,2]]},
    sysu: {"style":"clock","ring":[[35485,35650],[35635,35590],[35750,35580],[35840,35460],[35870,35380],[36030,35355],[36090,35160],[36165,35120],[36525,35160],[36640,35280],[36760,35320],[36805,35470],[36760,35670],[36690,35785],[36625,35965],[36335,36140],[36135,36330],[35880,36384],[35615,36320],[35625,36205],[35460,36165],[35400,35980],[35425,35830]],"main":[36152,35652,87,42,-6],"wings":[[35974,36103,85,47,193,25,1],[35812,36008,75,38,10,17,1],[36380,35712,58,31,-4,24,3],[35868,35900,86,37,12,17,1],[35860,35527,65,29,-6,18,1],[35965,35630,76,33,11,16,1],[36425,35285,140,77,4,24,6],[36475,35635,52,26,-10,14,1],[36160,36088,86,25,5,16,2],[36015,36280,68,25,11,14,1],[35570,36095,110,26,6,21,4],[35909,36269,48,17,-80,17,1],[35924,36009,45,25,-42,11,1],[35980,35872,83,18,-77,20,1],[36035,35941,71,16,-77,11,3],[36059,35852,71,16,-77,11,3],[36028,35705,69,21,-78,20,3],[36045,35618,69,21,-78,20,3],[36071,35479,67,17,-79,23,1],[36088,35393,67,17,-79,23,1],[36100,35306,67,17,-79,23,1],[36119,35221,67,17,-79,23,1],[35613,35657,52,24,6,23,2],[35513,35735,65,23,96,20,4],[35552,35737,65,23,96,20,4],[35592,35743,65,23,96,20,4],[35631,35747,65,23,96,20,4],[35671,35750,65,23,96,20,4],[35769,35680,77,17,16,23,3],[35917,35712,59,19,101,20,4],[35958,35720,59,19,101,20,4],[36120,35743,76,27,-5,20,4],[36225,35737,76,27,-5,20,4],[36114,35821,51,21,85,20,4],[36155,35816,51,21,85,20,4],[36196,35813,51,21,85,20,4],[36237,35807,51,21,85,20,4],[36395,35781,65,22,-9,14,1],[36487,35767,65,22,-9,14,1],[36623,35643,80,27,-25,11,1],[36653,35699,54,18,-25,20,1],[35694,36242,62,20,76,20,4],[35727,36233,62,20,76,20,4],[35761,36225,62,20,76,20,4],[35794,36216,62,20,76,20,4],[35861,36199,50,24,12,20,4],[36011,36228,68,26,3,14,3],[36408,35977,48,17,-25,17,2],[36469,35947,48,17,-25,17,2],[36547,35835,48,21,-73,20,4],[36600,35877,61,28,-73,17,1],[36505,35546,72,20,-90,20,4],[36566,35549,80,22,-90,11,1],[36511,35374,47,19,37,20,4],[36539,35337,47,19,37,20,4],[36567,35300,47,19,37,20,4],[35768,35779,70,22,61,20,4],[35783,35895,52,18,99,20,1],[35719,35863,62,18,189,20,4],[35710,35903,62,18,189,20,4],[35685,36066,62,18,189,20,4],[35854,35639,65,27,-75,17,1],[35971,35545,62,21,15,20,4],[36001,35432,50,25,124,20,4],[36156,35464,49,22,64,20,4],[36201,35445,49,22,64,20,4],[36293,35442,76,16,-11,23,1],[36389,35422,76,16,-11,23,1],[36321,35490,61,19,-11,14,1],[36407,35472,61,19,-11,14,1],[36618,35387,62,25,-2,17,1],[36603,35445,63,19,-2,17,1],[36218,35959,62,21,94,20,4],[36268,35963,62,21,94,20,4],[36172,36052,79,22,4,11,2],[36265,35882,59,25,-19,20,4],[36230,35646,71,24,-99,20,2],[36215,35546,71,24,-99,20,2],[36239,35308,76,22,-80,11,2],[36253,35210,76,22,-80,11,2],[36283,35360,47,26,-80,17,1],[36301,35293,47,26,-80,17,1],[36310,35225,47,26,-80,17,1],[36326,35547,44,28,-128,17,2],[35850,36130,47,19,18,11,1],[35950,35865,83,18,-77,20,1],[36053,35386,67,17,-79,23,1],[35505,35816,65,23,96,20,4],[35544,35819,65,23,96,20,4],[35583,35826,65,23,96,20,4],[35623,35829,65,23,96,20,4],[35662,35834,65,23,96,20,4],[36493,35803,65,22,-9,14,1],[36171,35382,49,22,64,20,4],[36382,35388,76,16,-11,23,1]],"yards":[[35590,35955,175,105,10,1],[36430,35880,138,88,-8,1],[36645,35550,85,45,-10,3],[36400,35560,55,30,-8,2],[36134,35890,90,65,-5,0]]},
    scut: {"style":"academy","ring":[[40025,29895],[40140,29780],[40210,29710],[40305,29650],[40398,29690],[40630,29565],[40792,29465],[40792,29320],[40610,29310],[40590,29435],[40365,29506],[40225,29370],[40220,29120],[40395,28930],[40605,28875],[40695,28720],[40706,28505],[40565,28348],[40340,28310],[40220,28135],[40290,28035],[40595,28060],[40734,28200],[40890,28500],[41080,28500],[41200,28675],[41240,28910],[41230,29155],[41270,29330],[41408,29455],[41425,29680],[41018,29975],[40816,30120],[40540,30145],[40436,30040],[40250,30130],[40025,30035]],"main":[41005,29030,142,54,-4],"wings":[[41106,29610,50,42,-4,31,3],[41101,28966,54,27,-8,19,1],[40877,29117,58,27,-16,16,1],[40960,28745,121,43,2,24,2],[40936,29834,64,24,-4,30,2],[40658,29154,127,28,-5,26,2],[40455,29312,118,48,11,26,6],[40785,29946,112,28,5,37,3],[40308,29848,74,34,-27,15,1],[40335,30025,62,23,-10,24,4],[41130,29139,78,23,-13,23,1],[40849,29679,66,27,-93,17,2],[40844,29592,66,27,-93,17,2],[40907,29703,48,18,-93,11,2],[40972,29413,63,20,-57,20,2],[41130,29028,48,24,-99,20,3],[41193,29005,71,21,-99,23,3],[41084,28809,52,25,-102,20,3],[41068,28737,52,25,-102,20,3],[40981,28665,55,16,-152,11,2],[41057,28643,50,19,-152,17,3],[40993,28609,50,19,-152,17,3],[40830,28568,48,28,-134,14,2],[40741,28452,50,21,-125,23,3],[40695,28385,50,21,-125,23,3],[40647,28319,50,21,-125,23,3],[40800,28416,56,21,-125,23,3],[40756,28358,56,21,-125,23,3],[40714,28299,56,21,-125,23,3],[40529,28228,80,24,170,17,2],[40323,29206,61,17,3,20,2],[40401,29213,61,17,3,20,2],[40507,29143,55,23,104,20,4],[40558,29153,55,23,104,20,4],[40790,29191,54,19,-10,23,3],[40858,29178,54,19,-10,23,3],[40926,29164,54,19,-10,23,3],[41021,29224,46,20,0,11,3],[40688,28890,52,25,12,11,3],[40667,28945,45,19,12,20,3],[40827,28967,79,17,45,23,2],[40779,29000,76,24,45,20,2],[40455,29241,61,21,-61,20,4],[40781,28857,83,22,-48,20,2],[40963,28807,81,18,12,11,2],[40887,28857,44,22,12,20,2],[40947,28872,44,22,12,20,2],[40419,29437,67,22,8,23,2],[40538,29365,66,25,-74,14,2],[40146,29988,68,17,-10,14,2],[40233,29974,68,17,-10,14,2],[40342,29920,50,22,6,20,4],[40331,29974,51,21,6,11,2],[40487,29862,80,25,-40,20,4],[40655,29790,80,27,-11,20,4],[40764,29768,80,27,-11,20,4],[40660,29860,58,25,-11,11,3],[40747,29845,58,25,-11,11,3],[40833,29828,58,25,-11,11,3],[40944,29746,57,19,-7,20,3],[41019,29736,57,19,-7,20,3],[41166,29698,65,22,-14,11,3],[41245,29679,65,22,-14,11,3],[41324,29659,65,22,-14,11,3],[41225,29750,80,16,-14,17,3],[40435,29777,52,25,-143,23,2],[40515,29775,85,19,-143,14,3],[40499,29698,55,16,-33,20,3],[40592,29666,65,23,-26,20,4],[41076,29397,51,25,-22,20,4],[40946,29513,65,24,-22,17,3],[41026,29478,65,24,-22,17,3],[41195,29391,57,18,0,20,4],[41147,29449,52,22,0,11,2],[41219,29451,52,22,0,11,2],[41038,29329,61,17,-10,17,3],[41123,29318,61,17,-10,17,3],[41219,29276,63,18,-90,20,4],[40216,29853,42,26,-106,23,3],[40471,29984,60,19,66,20,3],[40528,30027,42,22,8,14,3],[40584,30033,42,22,8,14,3],[40603,30099,59,20,8,17,3],[40712,30030,57,23,-13,17,2],[40782,30011,57,23,-13,17,2],[40853,29993,57,23,-13,17,2],[41043,28818,52,25,-102,20,3],[41183,28728,59,26,-102,23,2],[40558,29282,56,17,14,20,2],[40698,28845,52,25,12,11,3],[40747,29031,76,24,45,20,2],[40756,29722,80,27,-11,20,4],[40410,29810,52,25,-143,23,2],[40172,29865,42,26,-106,23,3],[40505,29969,60,19,66,20,3],[40590,29991,42,22,8,14,3]],"yards":[[40535,28146,176,63,12,4],[40549,29016,149,94,98,1],[41085,29273,170,49,-5,4],[40869,29290,149,70,-8,4],[41004,29083,90,25,-4,0],[40996,29594,154,100,-4,1],[40633,29707,70,45,-28,2],[41031,28926,88,35,-2,0],[41205,29519,125,73,-8,2]]},
    jnu: {"style":"college","ring":[[40719,31520],[40845,31505],[41115,31550],[41313,31596],[41405,31670],[41355,31864],[41400,32320],[41434,32583],[41335,32629],[41090,32605],[40815,32586],[40625,32564],[40613,32205],[40561,32092],[40525,31795],[40560,31640]],"main":[41092,32023,147,68,-2],"wings":[[40706,32139,78,29,-3,35,2],[40710,32374,83,27,-6,27,4],[41089,32433,130,25,-1,22,2],[41248,31654,117,28,6,39,3],[41346,32505,105,63,8,44,8],[40681,31643,73,30,0,21,1],[40908,32230,64,27,-5,29,2],[40979,32520,83,26,-91,14,2],[40979,32419,83,26,-91,14,2],[41041,32491,66,17,-91,23,2],[40966,32267,75,22,-93,11,2],[41041,32283,42,26,-93,11,3],[41034,32225,42,26,-93,11,3],[40955,32052,74,26,-97,11,3],[40998,31874,49,19,-91,11,3],[41000,31793,49,19,-91,11,3],[40922,31632,68,27,-99,11,3],[40988,31636,68,21,-99,23,2],[40710,32189,71,24,-7,11,2],[41077,32102,51,17,-6,17,3],[41155,32092,51,17,-6,17,3],[41064,32162,49,18,-6,23,2],[41134,32155,49,18,-6,23,2],[41295,32119,85,24,-27,20,4],[40595,31785,60,17,89,20,4],[40637,31784,60,17,89,20,4],[40678,31784,60,17,89,20,4],[40719,31781,60,17,89,20,4],[40804,31686,53,20,83,20,4],[40855,31680,53,20,83,20,4],[40936,31770,62,21,83,20,4],[41029,31658,57,18,83,20,4],[41069,31655,57,18,83,20,4],[41109,31649,57,18,83,20,4],[41327,31668,66,22,99,20,4],[41190,31747,57,22,99,20,4],[41226,31750,57,22,99,20,4],[41261,31758,57,22,99,20,4],[41297,31762,57,22,99,20,4],[40827,32080,47,17,179,20,4],[40824,32129,47,17,179,20,4],[40755,32041,64,20,89,20,4],[40834,32246,58,22,174,20,4],[40835,32297,58,22,174,20,4],[40840,32347,58,22,174,20,4],[40760,32273,76,18,84,23,3],[40886,32444,47,27,-30,11,3],[41148,32282,58,22,-9,17,2],[41119,32354,81,18,-9,20,4],[41328,32286,48,24,104,20,4],[41274,32368,67,23,104,20,4],[41327,32382,67,23,104,20,4],[41170,31633,47,20,94,23,3],[41203,31832,69,23,73,14,3],[41279,32262,59,18,178,20,4],[40869,31896,54,24,-5,14,3],[41081,31951,64,23,-2,11,3],[41274,31846,67,17,82,20,4],[40768,32509,59,19,96,17,2],[40937,32521,83,26,-91,14,2],[41085,32281,42,26,-93,11,3],[41078,32222,42,26,-93,11,3],[40596,31863,60,17,89,20,4],[40637,31862,60,17,89,20,4],[40679,31860,60,17,89,20,4],[40720,31861,60,17,89,20,4],[40796,31617,53,20,83,20,4],[40846,31612,53,20,83,20,4],[41020,31586,57,18,83,20,4],[40912,32289,58,22,174,20,4],[40914,32339,58,22,174,20,4],[40722,32277,76,18,84,23,3],[41141,32241,58,22,-9,17,2]],"yards":[[41088,31815,178,95,86,1],[41283,31990,93,67,-9,4],[41317,32214,87,52,-4,3],[40866,32018,76,57,-10,2],[40844,31778,106,59,-3,0]],"architecture":{"shape":"faculty","color":14666677}},
    fac_gz_scnu: {"style":"college","ring":[[40725,31440],[40718,31375],[40873,31060],[40926,30707],[41260,30724],[41550,30698],[41818,30685],[42132,30722],[42041,31002],[41958,31122],[41824,31295],[41545,31501],[41212,31452],[40964,31425]],"main":[41437,31218,119,52,-5],"wings":[[41326,31360,68,40,-1,21,2],[41151,31252,85,25,0,29,2],[41458,30818,129,25,-3,20,4],[41458,30884,129,25,-3,22,4],[41813,30761,113,29,2,23,4],[41810,30825,120,28,2,23,4],[41972,30834,80,46,0,25,3],[41084,31121,95,33,1,36,3],[40943,31184,59,25,-13,23,2],[41431,31135,53,26,-4,11,3],[41512,31126,53,26,-4,11,3],[41624,31121,44,16,-7,14,3],[41701,31114,44,16,-7,14,3],[41828,31084,65,19,-17,14,3],[41822,31146,47,20,-17,17,2],[41891,31125,47,20,-17,17,2],[41222,31385,73,25,-85,23,3],[41237,31110,65,22,-89,14,2],[41215,31004,51,23,-11,20,4],[41209,30955,51,23,-11,20,4],[41198,30906,51,23,-11,20,4],[41289,30971,52,23,-101,14,2],[41256,30773,52,23,-101,14,2],[41676,30783,79,19,96,14,2],[41668,30886,79,19,96,14,2],[41596,30759,59,19,186,20,4],[41593,30806,59,19,186,20,4],[41586,30853,59,19,186,20,4],[41582,30900,59,19,186,20,4],[41630,31044,58,23,110,14,3],[41564,31027,77,27,110,14,2],[41560,31375,48,27,94,11,2],[41558,31438,48,27,94,11,2],[41012,31021,61,24,-4,14,3],[41091,31019,61,24,-4,14,3],[41114,31080,56,24,-4,20,2],[41382,30982,71,24,-12,20,4],[41483,30959,71,24,-12,20,4],[41750,30985,84,18,-1,20,2],[41914,30935,56,19,7,20,2],[41992,30948,56,19,7,20,2],[41918,31000,79,23,7,14,2],[40966,31316,69,21,-74,17,2],[41042,31366,61,19,16,20,4],[40936,31016,44,23,-86,14,3],[40936,30957,44,23,-86,14,3],[40943,30899,44,23,-86,14,3],[40945,30841,44,23,-86,14,3],[40951,30783,44,23,-86,14,3],[41029,30754,52,23,4,20,4],[41061,31273,48,22,93,14,2],[41231,31252,51,24,79,20,4],[41101,31378,65,19,79,20,4],[41138,31369,65,19,79,20,4],[41176,31364,65,19,79,20,4],[41430,31344,64,26,8,11,2],[41621,31352,68,27,-7,17,3],[40934,31144,59,25,-13,23,2],[41817,31049,65,19,-17,14,3],[41833,31182,47,20,-17,17,2],[41197,31109,65,22,-89,14,2],[41713,30787,79,19,96,14,2],[41704,30890,79,19,96,14,2],[41520,30751,59,19,186,20,4],[41671,31059,58,23,110,14,3],[41750,31018,84,18,-1,20,2],[41918,30901,56,19,7,20,2],[41997,30912,56,19,7,20,2],[40932,31306,69,21,-74,17,2],[41098,30758,52,23,4,20,4],[41424,31388,64,26,8,11,2]],"yards":[[41099,30891,200,118,86,1],[41417,31070,181,78,-6,0],[41679,31228,132,92,-7,1],[41318,30844,71,42,-4,2]],"architecture":{"shape":"faculty","color":12025962}},
    thty: {"style":"sports","ring":[[38407,30936],[38723,30922],[38903,30918],[38939,31022],[39056,31021],[39074,31310],[39049,31738],[38985,31752],[38435,31718],[38423,31648],[38423,31420]],"main":[38712,31275,250,280,-3],"wings":[[38528,31566,148,122,0,36,6],[38960,31088,113,73,0,29,6],[38824,31674,94,47,3,25,3],[38474,31354,66,24,0,22,2]],"yards":[[38527,31011,152,117,-4,1],[38819,31003,102,69,1,2],[38969,31507,123,85,89,3],[38982,31257,110,62,1,2],[38472,31254,128,59,88,2]],"architecture":{"shape":"bowl"}},
    pzhz: {"style":"expo","ring":[[41957,35064],[42479,35071],[42602,35085],[42586,35309],[42590,35550],[42462,35572],[41960,35541],[41938,35395]],"main":[42254,35330,542,229,1],"wings":[[42075,35108,160,50,2,20,6],[42219,35121,102,62,1,34,3],[42473,35100,168,30,3,19,2]],"yards":[[42402,35142,127,41,-1,4],[42134,35520,271,19,3,0]],"architecture":{"shape":"exhibition","bays":5,"waves":4}},
    sm: {"style":"arcade","ring":[[30098,34551],[30126,34540],[30162,34540],[30162,34606],[30207,34609],[30210,34541],[30875,34565],[30875,34636],[30915,34639],[30925,34569],[30979,34575],[30993,34635],[30976,34737],[30887,34808],[30636,34805],[30560,34837],[30348,34826],[30139,34743],[30063,34672]],"main":[30549,34726,95,46,2],"wings":[[30248,34583,46,38,1,17,9],[30297,34589,36,45,1,22,9],[30359,34583,33,38,1,14,9],[30399,34587,28,41,1,17,9],[30456,34591,64,44,2,17,9],[30580,34598,107,42,2,18,9],[30731,34604,90,47,2,22,9],[30837,34607,42,52,2,20,1],[30949,34612,30,46,2,14,9],[30147,34713,60,28,21,15,9],[30244,34713,43,42,2,15,9],[30290,34718,27,55,2,19,9],[30363,34719,36,41,2,14,9],[30427,34728,69,52,3,23,9],[30630,34728,40,57,2,16,9],[30697,34718,40,45,1,20,9],[30757,34726,47,55,1,17,9],[30850,34728,69,46,2,16,1],[30934,34722,50,32,-12,14,9],[30409,34794,65,25,1,15,9]],"yards":[[30542,34807,60,30,0,0],[30132,34632,35,43,0,0]]},
    hhg: {"style":"memorial","ring":[[35459,30996],[35505,30892],[35570,30823],[35676,30844],[35762,30811],[35800,30830],[35831,30961],[35828,31056],[35612,31267],[35537,31190],[35538,31126]],"main":[35672,31029,137,97,-39],"wings":[[35745,30937,41,33,-15,11,7],[35563,31150,25,20,4,12,7]],"yards":[[35606,30960,66,53,-23,4],[35632,31149,49,22,-42,0]],"architecture":{"shape":"remembrance"}},
    lsly: {"style":"memorial","ring":[[34503,32004],[34752,32044],[35000,32041],[34945,32458],[34820,32429],[34749,32348],[34657,32350],[34532,32413],[34431,32405],[34482,32111]],"main":[34633,32185,156,105,10],"wings":[[34746,32184,29,63,19,16,1],[34532,32140,23,19,-10,12,7],[34851,32353,34,21,-31,9,7]],"yards":[[34904,32222,181,40,99,4],[34608,32294,107,21,-15,0]],"architecture":{"shape":"remembrance","obelisk":true}},
    fac_gz_zss: {"style":"clinic","ring":[[40292,31698],[40428,31638],[40496,31721],[40518,31841],[40462,31960],[40289,31926],[40245,31829]],"main":[40370,31795,123,61,-16],"wings":[[40440,31716,69,28,-13,36,8],[40390,31911,62,22,2,27,3]],"yards":[],"architecture":{"shape":"medical","split":true,"reverse":true}},
    fac_gz_gzfph: {"style":"clinic","ring":[[31584,31881],[31731,31888],[31793,31914],[31819,31991],[31599,31978]],"main":[31672,31938,110,46,5],"wings":[[31782,31949,25,32,-5,26,8]],"yards":[],"architecture":{"shape":"medical","color":14538952}},
    fac_gz_gdph: {"style":"clinic","ring":[[34897,32577],[35051,32615],[35022,32794],[34921,32793],[34853,32727],[34848,32667]],"main":[34937,32676,112,63,12],"wings":[[34954,32736,65,20,7,30,8]],"yards":[],"architecture":{"shape":"medical","reverse":true}},
    fac_gz_gdtcm: {"style":"clinic","ring":[[31794,33190],[31875,33200],[31911,33448],[31741,33468],[31740,33389]],"main":[31830,33324,82,76,-8],"wings":[[31838,33227,64,23,6,34,8],[31821,33418,89,36,-6,48,3]],"yards":[],"architecture":{"shape":"medical","color":13811102}},
    fac_gz_zsy: {"style":"clinic","ring":[[35108,32312],[35293,32262],[35411,32343],[35521,32382],[35581,32501],[35492,32693],[35349,32658],[35070,32555]],"main":[35326,32489,221,84,17],"wings":[[35156,32473,38,30,12,49,8],[35335,32564,84,21,18,36,8],[35280,32382,87,21,18,62,3],[35496,32514,24,20,15,45,8]],"yards":[[35455,32565,59,31,-66,0]],"architecture":{"shape":"medical","split":true}},
    fac_gz_gzmu1: {"style":"clinic","ring":[[32069,34013],[32352,33886],[32403,33996],[32113,34119]],"main":[32260,34000,111,42,-24],"wings":[[32160,34034,48,34,-25,37,8],[32337,33969,32,44,-23,30,3]],"yards":[],"architecture":{"shape":"medical","reverse":true,"color":12832976}},
  };
  // 设施吸引按本城约占全图的份额换算（合图前各占本城同类出行的比例）：广州约 0.65、佛山约 0.35（两城人口之比，1990–2020 年实测约 62%–66%）
  const scaleW = function (list, k) { for (const f of list) if (f.w != null) f.w = typeof f.w === 'number' ? +(f.w * k).toFixed(5) : f.w.map(function (p) { return [p[0], +(p[1] * k).toFixed(5)]; }); return list; };
  scaleW(CM.DATA.facilities, 0.65);
  CM.DATA.facilities = CM.DATA.facilities.concat(scaleW(FS.facilities, 0.35));
  // 华农在五山，独立于 2004 年开学的大学城。合图权重参照相邻高校与华农原生场地。
  CM.DATA.facilities.push({ id: 'gz_scau', n: '华南农业大学', t: 'uni', at: ll(23.15824, 113.34819), w: 0.009, classicOnly: true });
  // v3.5 广州、佛山两图扩大：全图人口曲线按新增范围的份额抬高（约 7%–13%），提前开放的人口门槛同比放大，原有片区的开放时机不变
  // （南沙、东涌·大岗·榄核、花都西部与三水东部的门槛也按扩图前的口径填写）；两城的门槛各按本城的人口比较（见 game.js）
  for (const rg of CM.DATA.regions.concat([CM.DATA.defaultRegion])) if (rg.pop) rg.pop = Math.round(rg.pop * 1.09 / 1e4) * 1e4;

  // 城市经济（macro.js）：地图范围 GDP、生产率趋势、价格、地方财政、产业结构与历史经济事件。
  // gdp0 为开局年地图范围 GDP（万元，估算）：广州部分约 291 亿元（1990 年广州全市 GDP 约 320 亿元，地图覆盖主要城区、番禺、南沙与花都等，
  // 按扩图时全图岗位增加的比例上调，人均产出不变），佛山部分约 96 亿元（禅城、南海、顺德与三水东部），合计约 387 亿元；
  // prod 为扣除就业增长后的劳动生产率实际增速（模型校准值）；revRatio 为地方财政可支配收入占 GDP 比重（估算，两城按 GDP 加权）；
  // struct 为外贸、金融、工业、旅游消费、房地产的暴露程度（0–1，决定各类事件的影响强弱，两城按 GDP 加权）。
  CM.CFG.macro = {
    area: '地图范围（广州的老城区、天河、海珠、白云、黄埔、番禺、南沙、花都与增城西部等，佛山的禅城、南海、顺德与三水东部）', region: '中国内地',
    gdp0: 3870000, revRatio: [[1990, 0.19], [1994, 0.14], [2003, 0.16], [2010, 0.19], [2020, 0.17], [2040, 0.16]], revElastic: 1.5,
    prod: [[1990, 0.03], [1991, 0.09], [1993, 0.11], [1997, 0.09], [2000, 0.085], [2005, 0.09], [2008, 0.08], [2011, 0.07], [2015, 0.055], [2019, 0.045], [2025, 0.035], [2035, 0.022], [2050, 0.015], [2080, 0.012]],
    infl: 'cn', longRun: { infl: 0.02 }, histEnd: 2026, ref: 'cn',
    struct: { trade: 0.65, fin: 0.26, ind: 0.62, tour: 0.39, prop: 0.45 },
    events: [
      { id: 'nanxun1992', y: 1992, m: 1, desc: '改革开放全面提速，外资与民间投资大量涌入珠三角，广州进入新一轮高速增长，佛山的乡镇企业遍地开花。' },
      { id: 'tight1993', y: 1993, m: 6 },
      { id: 'asia1997', y: 1997, m: 7, scale: 0.5, desc: '周边国家与地区货币大幅贬值，广州的出口与外资增速放缓；人民币汇率保持稳定，冲击小于东南亚与香港。' },
      { id: 'wto2001', y: 2001, m: 12 },
      { id: 'sars2003', y: 2003, m: 2, desc: '疫情最早在广东出现，春季的旅游、餐饮与商贸活动明显减少，疫情结束后较快恢复。', fx: { demand: { sh: 0.85, lz: 0.75, hub: 0.7, months: 3, fade: 0.25 } } },
      { id: 'gfc2008', y: 2008, m: 9, scale: 0.85, desc: '外需骤降，以出口为主的佛山家电、家具和陶瓷企业订单大减，一批小厂停产；广州的外贸与制造业同样受到冲击。' },
      { id: 'stim2008', y: 2008, m: 11 },
      { id: 'cnstock2015', y: 2015, m: 6 },
      { id: 'trade2018', y: 2018, m: 7 },
      { id: 'covid2020', y: 2020, m: 1, fx: { demand: { sc: 0.7, sh: 0.8, lz: 0.6, hub: 0.5, months: 3, fade: 1 } } },
      { id: 'prop2021', y: 2021, m: 9 },
      { id: 'cn2022', y: 2022, m: 4 },
    ],
  };
})(window.CM);
