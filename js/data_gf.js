'use strict';
// 广州—佛山（1990）：沿共同投影合并广州与独立版佛山的本地地图数据。
(function (CM) {
  const G = CM.GEOS && CM.GEOS.gf; if (!G) return;
  const P = G.proj, ll = function (lat, lon) { return [+((lon - P.lon0) * P.kx).toFixed(2), +((P.lat0 - lat) * P.ky).toFixed(2)]; };
  // 本文件直接写出的格坐标（锚点 A、人口中心、车站地标、设施位置、镜头）以第 1 版格网（北界 23.2421°N）为准；
  // v3.5 地图向北扩大 84 格（第 2 版），载入时统一加上 OY（地理数据未扩大时为 0）。按经纬度写的（ll、L、box）不受影响
  const OY = Math.round((P.lat0 - 23.242088036) * P.ky);
  const g1 = function (x, y) { return [x, y + OY]; };
  const xy = function (x, y, o) { return Object.assign({ x: x, y: y + OY }, o); };
  const L = function (lat, lon, o) { const p = ll(lat, lon); return Object.assign({ x: p[0], y: p[1] }, o); };
  const anchor = function (name, x, y, r) { return { name: name, x: x, y: y, r: r }; };
  const box = function (s, w, n, e) { const a = ll(n, w), b = ll(s, e); return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; };

  // 佛山新城（东平新城）核心区：东平水道以南、世纪莲与新城东一带（近似范围）
  const xincheng = box(22.952, 113.098, 22.985, 113.158);
  // 千灯湖（广东金融高新技术服务区）：桂城北部千灯湖公园两侧（近似范围）
  const qiandenghu = box(23.042, 113.133, 23.075, 113.160);

  // 常用锚点（OSM 地铁站与火车站位置）
  const A = {
    fsz: [63.82, 84.15], zm: [69.77, 94.12], pjbl: [74.33, 93.88], ca: [78.4, 93.88], gc: [81.81, 92.1], qdh: [87.53, 81.77], jrgx: [88.76, 76.82],
    jhy: [68.29, 102.98], lans: [67.66, 113.16], sjl: [71.14, 121.45], xcd: [81.35, 124.3], zc: [51.7, 101.2], sw: [57.86, 103.56], nz: [26.6, 113.55],
    xz: [37.58, 70.75], lc: [45.05, 76.45], dxc: [37.04, 44.03], bazl: [34.34, 54.51], bjgy: [110.74, 136.97], md: [116.83, 135.39], tz: [91.31, 128.78],
    cc: [120.94, 120.2], dlzl: [127.57, 177.17], sdz: [136.52, 160.96], sdrm: [123.12, 164.62], lj: [111.69, 159.11], rg: [140, 209], lec: [64, 131],
    dl: [74, 57], hq: [105.4, 58.8], ys: [96.5, 68.7],
  };
  const an = function (name, k, r) { return anchor(name, A[k][0], A[k][1] + OY, r || 3); };

  // 早期 OSM 数据把站台牌、数字编号和方向指示也标为地铁站。仅保留其原名与位置供旧档修复。
  const stationNameRepairs = new Map();
  const redundantNames = new Set(['桂城站', '五羊邨站']);
  const platformLabel = /^(?:[0-9０-９]+(?:号?站台.*)?|备用站台|尚未开通|佛山西站（建设中）)$|方向$/;
  const places = (G.places || []).filter(function (p) {
    if (p[3] !== 0) return true;
    if (!platformLabel.test(p[0])) return !redundantNames.has(p[0]);
    if (!stationNameRepairs.has(p[0])) stationNameRepairs.set(p[0], []);
    stationNameRepairs.get(p[0]).push(p);
    return false;
  });
  G.places = places;

  const data = {
    // 城市特色（traits.js，规则见《地图设计与城市特色机制.md》）。新条目加在末尾，已触发事件按序号记录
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
      { use: 'crossing', icon: 'bridge', label: '河涌水网', text: '东平水道、潭洲水道、顺德水道把城区切成几块，跨水道的隧道和桥要另加造价',
        why: '佛山地处珠江三角洲河网区，北江、西江的支流东平水道、潭洲水道、顺德水道和大量河涌穿城而过，禅城与顺德之间、顺德各镇之间都要跨河。' },
      { use: 'foresight', level: 'mid', icon: 'building', label: '佛山新城提前布局', text: '新城核心区成片开发前就通地铁，能得到开发商出资，片区也长得更快',
        id: 'fs-xc', at: 'fs_lotus', ym: [2011, 6], before: 2010, r: 8, region: 'xincheng', title: '佛山新城核心区成片开发',
        hit: '东平新城更名佛山新城，核心区写字楼和住宅成片动工，早已通车的{st}站成了开发商最看重的条件。', miss: '东平新城更名佛山新城，核心区写字楼一栋栋动工，这里还没有地铁。',
        why: '2003 年前后佛山开始规划东平新城，2006 年世纪莲体育中心落成；2011 年前后更名佛山新城，此后核心区写字楼和住宅成片建设。' },
      { use: 'foresight', level: 'light', label: '千灯湖提前布局', id: 'fs-qdh', pos: g1(86.5, 80), ym: [2007, 7], before: 2006, r: 7, region: 'qiandenghu', title: '广东金融高新技术服务区设立',
        hit: '广东金融高新技术服务区在千灯湖设立，早已通车的{st}站让金融机构的后台中心纷纷选址这里。', miss: '广东金融高新技术服务区在千灯湖设立，写字楼越建越多，这里还没有地铁。',
        why: '2007 年前后广东省在南海千灯湖一带设立广东金融高新技术服务区，此后金融后台与服务外包企业集聚。' },
      { use: 'guard', level: 'light', label: '祖庙与古建', guards: ['fs_zumiao', 'fs_nfgz', 'fs_liangyuan', 'fs_qinghui'],
        why: '佛山祖庙、南风古灶、梁园都是全国重点文物保护单位，顺德清晖园是岭南名园，周边的地铁要走地下并小心施工。' },
      { use: 'transition', level: 'light', label: '南庄陶瓷外迁', region: 'nanzhuang',
        close: { y: 2008, m: 1, title: '南庄陶瓷企业开始关停外迁', desc: '佛山推动陶瓷产业转移，南庄一批高能耗的瓷砖厂关停或迁往粤北、粤西，镇里的岗位一度减少。' },
        renew: { y: 2012, m: 1, title: '南庄转向生态与总部经济', desc: '腾出的厂房用地改作陶瓷总部、展贸和住宅，绿岛湖一带开始新的开发。' }, replan: [{ year: 2012, region: 'nanzhuang', plan: 'mix' }],
        why: '2007 年起佛山推动陶瓷产业转移和升级，南庄等地大量陶瓷生产线关停外迁，旧厂区转为总部、展贸和住宅开发。' },
      { use: 'newDistrict', label: '佛山新城与千灯湖', why: '2003 年前后起建设东平新城（佛山新城），2007 年前后在千灯湖设立金融高新技术服务区。' },
      { use: 'scenic', label: '西樵山', why: '西樵山是国家级风景名胜区，山上不能开发，线路要绕行或从地下穿过。' },
      { use: 'finance', flavor: 'cn' },
    ],
    eras: [
      { id: 'fs-e1', from: 1990, name: '专业镇时期', tag: '史实',
        summary: '史实：佛山市区（祖庙、石湾）与南海、顺德两县各自发展，乡镇企业遍地开花，家电、家具、陶瓷、铝材各有自己的专业镇；1992 年顺德、南海撤县设市。估算：岗位分散在禅城、桂城、大良和各专业镇，通勤距离短，跨镇出行不多。',
        grow: { pop: { zumiao: 0.9, guicheng: 1.3, ronggui: 1.3, beijiao: 1.3, dali: 1.2, lecong: 1.2 }, jobs: { ronggui: 1.4, beijiao: 1.4, nanzhuang: 1.3, dali: 1.3, lecong: 1.2, zhangcha: 1.2, zumiao: 0.9 } },
        demand: { decayHW: 0.8 }, corridors: [{ a: 'zumiao', b: 'guicheng', f: 1.1 }, { a: 'daliang', b: 'ronggui', f: 1.1 }],
        goals: [{ id: 'fs-g1', type: 'connect', months: 48, reward: 25000, title: '禅桂相连', desc: '佛山市区和南海县城桂城只隔一条佛山水道，两地往来越来越多。用地铁连接祖庙、朝安与桂城。', anchors: [an('祖庙', 'zm'), an('朝安', 'ca'), an('桂城', 'gc')] }] },
      { id: 'fs-e2', from: 2002, name: '撤市设区与新城', tag: '史实',
        summary: '史实：2002 年 12 月佛山行政区划调整，设禅城、南海、顺德、三水、高明五区；东平新城开始规划，2006 年世纪莲体育中心落成，2007 年前后千灯湖设立金融高新技术服务区。估算：新城与千灯湖成为新的办公中心，禅城与顺德之间的往来增加。',
        grow: { pop: { xincheng: 1.6, guicheng: 1.4, lecong: 1.3, chencun: 1.3, beijiao: 1.2, zumiao: 0.8 }, jobs: { qiandenghu: 1.8, xincheng: 1.5, beijiao: 1.4, shishan: 1.5, zumiao: 0.9 } },
        demand: { decayHW: 0.9 },
        corridors: [{ a: 'zumiao', b: 'xincheng', f: 1.15 }, { a: 'guicheng', b: 'qiandenghu', f: 1.15 }, { a: 'xincheng', b: 'beijiao', f: 1.1 }],
        goals: [{ id: 'fs-g2', type: 'connect', months: 48, reward: 30000, title: '老城到新城', desc: '东平新城正在长起来，禅城老城的居民和企业开始往南搬。用地铁连接祖庙、季华园与世纪莲。', anchors: [an('祖庙', 'zm'), an('季华园', 'jhy'), an('世纪莲', 'sjl')] }] },
      { id: 'fs-e3', from: 2009, name: '广佛同城', tag: '史实',
        summary: '史实：2009 年广佛两市签署同城化合作协议，2010 年 11 月广佛线首通段开通（史实背景，不会自动建成），2011 年广珠城际通车、顺德有了城际站。估算：千灯湖、桂城与广州芳村之间的通勤快速增长，佛山新城开始成片开发。',
        grow: { pop: { guicheng: 1.3, qiandenghu: 1.4, xincheng: 1.5, dali: 1.2, lishui: 1.2, zumiao: 0.7 }, jobs: { qiandenghu: 1.8, xincheng: 1.8, beijiao: 1.3, shishan: 1.4, zumiao: 0.85 } },
        relocate: { pop: { zumiao: 0.0003 } },
        demand: { sh: 1.05, decayHW: 1.0, hub: 1.05 },
        corridors: [{ a: 'qiandenghu', b: 'guicheng', f: 1.2 }, { a: 'xincheng', b: 'zumiao', f: 1.15 }, { a: 'daliang', b: 'beijiao', f: 1.1 }],
        goals: [{ id: 'fs-g3', type: 'connect', months: 48, reward: 35000, title: '千灯湖与新城', desc: '千灯湖和佛山新城是佛山的两个新中心，商务往来频繁。用地铁连接千灯湖、桂城与新城东。', anchors: [an('千灯湖', 'qdh'), an('桂城', 'gc'), an('新城东', 'xcd')] }] },
      { id: 'fs-e4', from: 2016, name: '轨道成网时期', tag: '史实',
        summary: '史实：2016 年潭洲国际会展中心启用，2017 年 12 月佛山西站启用，2018 年广佛线全线贯通（史实背景）；专业镇转向智能制造与总部经济。估算：狮山、北滘和佛山新城的岗位继续增长，长距离的跨镇通勤明显增加。',
        grow: { pop: { shishan: 1.3, xincheng: 1.3, beijiao: 1.3, lishui: 1.2, chencun: 1.2, zumiao: 0.7 }, jobs: { shishan: 1.5, beijiao: 1.4, xincheng: 1.4, zumiao: 0.85 } },
        demand: { lz: 1.06, decayHW: 1.1 },
        corridors: [{ a: 'shishan', b: 'zumiao', f: 1.15 }, { a: 'beijiao', b: 'xincheng', f: 1.15 }, { a: 'daliang', b: 'xincheng', f: 1.1 }],
        goals: [{ id: 'fs-g4', type: 'connect', months: 48, reward: 35000, title: '顺德进新城', desc: '大良、伦教和北滘的居民越来越多地到佛山新城上班。用地铁连接大良钟楼、伦教与新城东。', anchors: [an('大良钟楼', 'dlzl'), an('伦教', 'lj'), an('新城东', 'xcd')] }] },
      { id: 'fs-e5', from: 2021, name: '模拟未来', tag: '模拟',
        summary: '模拟：此后的发展按模型推演，不代表真实历史。估算：佛山新城、狮山与北滘继续成长，禅城老城保持稳定。',
        grow: { pop: { xincheng: 1.3, shishan: 1.3, beijiao: 1.2, lishui: 1.2, zumiao: 0.75 }, jobs: { xincheng: 1.3, shishan: 1.3, beijiao: 1.2, qiandenghu: 1.2, zumiao: 0.85 } },
        demand: { lz: 1.08, decayHW: 1.12 }, corridors: [{ a: 'shishan', b: 'guicheng', f: 1.1 }] },
    ],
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
      // v3.5 地图向北扩大 84 格（与广州图合成整块方形）：三水东部的镇街在图内连成一片，改为可以建设；三水城区（西南街道）仍在图外
      { id: 'sanshui_e', name: '三水东部（乐平·云东海·芦苞·大塘）', streets: ['乐平镇', '云东海街道', '芦苞镇', '大塘镇'], open: 2003, plan: 'resind', pop: 4.5e6, note: '1993 年三水撤县设市，2002 年 12 月改设佛山市三水区（史实）' },
      { id: 'sanshui', name: '三水（本图以外）', district: ['三水区'], open: null, empty: true, passOnly: true, lockNote: '佛山市三水区，不在本图开放范围：线路可以穿过，不能设站' },
      // poly：与广州图逐格对齐后两图都划给自己的三格（桂城、陈村与番禺交界），归广州。v3.5 起两图各自完整包含本城的区（广州图向西扩到花都西部、
      // 本图向东扩到顺德东缘），图内的广州领土全部由广州图模拟
      { id: 'guangzhou', name: '广州', district: ['荔湾区', '越秀区', '海珠区', '白云区', '番禺区', '天河区', '南沙区', '花都区', '黄埔区'], poly: [[g1(128, 87), g1(129, 87), g1(129, 88), g1(128, 88)], [g1(129, 107), g1(130, 107), g1(130, 108), g1(129, 108)], [g1(133, 125), g1(134, 125), g1(134, 126), g1(133, 126)]], open: null, empty: true, passOnly: true, lockNote: '广州市（同一存档）：画面里直接建设，镜头移过去自动切换到广州' },
      // foreign（v3.5）：既不属于佛山也不属于广州的邻近城市，广佛市界不在这里画
      { id: 'outside', name: '江门·中山（市外）', district: ['鹤山市', '蓬江区'], streets: ['东凤镇', '黄圃镇'], open: null, empty: true, passOnly: true, foreign: true, lockNote: '邻近城市，不属于佛山的建设范围：线路可以穿过，不能设站' },
    ],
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
      // v3.5 向北扩大：三水东部与南海北部的镇（1990 年估算，位置取 OSM 镇街地名）
      L(23.2695, 113.0166, { pop: 3000, jobs: 2000, r: 0.8 }),   // 乐平
      L(23.2588, 113.1277, { pop: 2500, jobs: 2000, r: 0.8 }),   // 和顺（里水北）
    ],
    // 快速路与铁路通车年份（名称前缀匹配；1990 年已有的道路按所在片区开放年份出现）。年份为史实参考，查不到确切日期的取近似年份
    roadYears: { '佛山一环': 2006, '广明高速': 2010, '佛山二环': 2008 },
    // 线路名与 OSM 一致，与广州图的 railYears 同一口径（广州图内也有的线路年份相同）
    railYears: { '广珠城际线': 2011, '广肇城际线': 2016, '贵广客专线': 2014, '南广线': 2014, '广湛高速线': 2027, '广珠线': 2012, '南沙港线': 2021, '京广高速线': 2009, '广深港高速线': 2011,
      '荔南联络线': 2009, '江荔联络线': 2018, '广州东环城际线': 2024, '广惠城际线': 2017, '广清城际线': 2020, '花广联络线': 2020, '广南联络线': 2010 },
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
      { id: 'fs_fosu_jw', n: '佛山大学（江湾）', t: 'uni', at: ll(23.02303, 113.09435), w: 0.012, note: '原佛山科学技术学院，2024 年更名佛山大学。' },
      { id: 'fs_fosu_xx', n: '佛山大学（仙溪）', t: 'uni', at: g1(46.55, 41.61), y0: 2010, w: 0.015 },
      { id: 'fs_scnu_nh', n: '华南师范大学南海校区', t: 'uni', at: ll(23.14906, 113.02364), y0: 2004, w: 0.012 },
      { id: 'fs_h1', n: '佛山市第一人民医院', t: 'hosp', at: ll(23.00891, 113.11918), w: 0.05 },
      { id: 'fs_htcm', n: '佛山市中医院', t: 'hosp', at: ll(23.0386, 113.10459), w: 0.035 },
      { id: 'fs_hsd', n: '顺德区人民医院', t: 'hosp', at: g1(123.12, 164.62), w: 0.03 },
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
    // 纪事（只能在末尾追加：已发生记录按序号保存）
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
      { y: 2017, m: 12, tag: '史实', title: '佛山西站启用', desc: '狮山的佛山西站投入使用，贵广、南广高铁的列车在这里停靠。', task: { id: 'fs-e1', type: 'facShare', fac: 'fs_west', target: 0.15, months: 36, rewardMonths: 1, title: '西站旅客坐地铁', desc: '佛山西站在狮山启用，离禅城老城有十几公里。让到发旅客坐地铁接驳的比例达到 15%。' } },
      { y: 2018, m: 12, tag: '史实', title: '史实背景：广佛线全线贯通', desc: '广佛线新城东至沥滘全线贯通，佛山新城与广州海珠直接相连。' },
      { y: 2020, m: 1, tag: '史实', title: '新冠肺炎疫情', desc: '春节前后城市出行大幅减少，工厂延迟开工，之后逐步恢复。', fx: { demand: { hw: 0.6, sc: 0.3, sh: 0.6, md: 0.8, lz: 0.4, hub: 0.3, months: 2, fade: 1 }, sat: { v: -1, months: 4 } } },
      { y: 2021, m: 1, tag: '模拟', title: '进入模拟发展阶段', desc: '此后人口、道路和区域变化按模拟规则推演，不代表真实历史。' },
      { y: 2021, m: 12, tag: '史实', title: '史实背景：佛山地铁 2 号线一期开通', desc: '南庄至广州南站的 2 号线一期开通。' },
      { y: 2022, m: 12, tag: '史实', title: '史实背景：佛山地铁 3 号线首通段开通', desc: '贯穿禅城、佛山新城与顺德的 3 号线首通段开通。' },
    ],
    // 本地历史主题任务：参考佛山的发展需求，不要求复刻真实线路走向（奖励单位：万元，1990 年价格）
    histTasks: [
      { id: 'fs1', appear: [1990, 6], deadline: [1999, 12], type: 'connect', reward: 60000, title: '禅城第一线', desc: '连接佛山站、祖庙与季华园，为佛山老城修第一条地铁。祖庙周围只能走地下，要选好走向。', anchors: [an('佛山站', 'fsz'), an('祖庙', 'zm'), an('季华园', 'jhy')] },
      { id: 'fs2', appear: [1994, 1], deadline: [2004, 12], type: 'connect', reward: 70000, title: '禅桂一线', desc: '禅城和桂城之间的往来越来越多。连接祖庙、朝安、桂城与千灯湖。', anchors: [an('祖庙', 'zm'), an('朝安', 'ca'), an('桂城', 'gc'), an('千灯湖', 'qdh')] },
      { id: 'fs3', appear: [2003, 6], deadline: [2010, 12], type: 'connect', reward: 80000, title: '佛山新城', desc: '东平新城开始建设，世纪莲体育中心也要落成。连接季华园、澜石与世纪莲，地铁要跨过东平水道。', anchors: [an('季华园', 'jhy'), an('澜石', 'lans'), an('世纪莲', 'sjl')] },
      { id: 'fs4', appear: [2004, 1], deadline: [2012, 12], type: 'connect', reward: 80000, title: '北滘家电城', desc: '北滘的家电企业雇了几十万工人，和佛山新城之间往来频繁。连接新城东、潭洲会展一带与北滘。', anchors: [an('新城东', 'xcd'), an('潭洲会展', 'tz', 4), an('北滘', 'bjgy')] },
      { id: 'fs5', appear: [2005, 1], deadline: [2014, 12], type: 'connect', reward: 80000, title: '顺德城区', desc: '大良和容桂连成一片，是顺德人口最多的地方。连接大良钟楼、顺德人民医院一带与容桂。', anchors: [an('大良钟楼', 'dlzl'), an('顺德人民医院', 'sdrm'), an('容桂', 'rg', 4)] },
      { id: 'fs6', appear: [2008, 1], deadline: [2016, 12], type: 'connect', reward: 80000, title: '南海大学城与狮山', desc: '狮山的大学城和工业园离禅城很远。连接南海大学城、博爱中路与罗村。', anchors: [an('南海大学城', 'dxc'), an('博爱中路', 'bazl'), an('罗村', 'lc')] },
      { id: 'fs7', appear: [2012, 1], deadline: [2017, 12], type: 'connect', reward: 70000, title: '佛山西站接驳', desc: '佛山西站将在 2017 年 12 月启用。启用前连接佛山西站、罗村与佛山站。', anchors: [an('佛山西站', 'xz'), an('罗村', 'lc'), an('佛山站', 'fsz')] },
      { id: 'fs8', appear: [2012, 1], deadline: [2020, 12], type: 'coverage', target: 0.18, reward: 80000, title: '地铁覆盖近两成人口', desc: '2020 年底前，步行 15 分钟可到达地铁站的人口不低于全市人口的 18%。佛山的人口分散在各镇，只靠一两条线做不到。' },
    ],
    dynTasks: [
      { id: 'fsd1', from: [1996, 1], to: [2008, 12], type: 'connect', months: 36, reward: 30000, title: '乐从家具城', desc: '乐从的家具市场每天吸引大批采购商。连接乐从、世纪莲与季华园。', anchors: [an('乐从', 'lec', 4), an('世纪莲', 'sjl'), an('季华园', 'jhy')] },
      { id: 'fsd2', from: [1998, 1], to: [2012, 12], type: 'connect', months: 36, reward: 30000, title: '大沥进城', desc: '大沥的铝材厂和黄岐的大型住宅区离桂城很近。连接大沥、盐步与桂城。', anchors: [an('大沥', 'dl', 4), an('盐步', 'ys'), an('桂城', 'gc')] },
      { id: 'fsd3', from: [2004, 1], to: [2016, 12], type: 'connect', months: 36, reward: 32000, title: '张槎与石湾', desc: '张槎的针织厂和石湾的陶瓷厂工人多住在老城。连接张槎、石湾与祖庙。', anchors: [an('张槎', 'zc'), an('石湾', 'sw'), an('祖庙', 'zm')] },
      { id: 'fsd4', from: [2010, 1], to: [2022, 12], type: 'connect', months: 36, reward: 35000, title: '容桂家电城通勤', desc: '容桂的家电厂吸引大批工人。连接容桂、大良钟楼与顺德站。', anchors: [an('容桂', 'rg', 4), an('大良钟楼', 'dlzl'), an('顺德站', 'sdz')] },
    ],
    // 城市策略难题（可选挑战）
    scenarios: [
      { id: 'fs-sc1', theme: '佛山：专业镇与多中心', title: '用有限预算串起三个中心', type: 'budgetConnect', from: [2004, 1], to: [2016, 12], months: 72, rewardMonths: 4, budgetX: 1.25,
        anchors: [['祖庙', 3], ['千灯湖', 3], ['北滘公园', 4]],
        desc: '佛山没有单一的市中心，禅城、桂城和顺德的专业镇各有就业中心，中间还隔着几条水道。用有限预算把祖庙、千灯湖和北滘连进同一张网。',
        tips: ['先连人最多的两个中心，第三个用支线或换乘接上', '跨东平水道、潭洲水道时选最窄的江面', '各镇之间的空地可以考虑高架'] },
      { id: 'fs-sc2', theme: '佛山：佛山新城', title: '把地铁修进新城', type: 'regionCov', from: [2008, 1], to: [2020, 12], months: 60, rewardMonths: 3,
        regions: ['xincheng'], areaName: '佛山新城', target: 0.5,
        desc: '佛山新城从一片农田长成行政、商务和居住中心。让新城一半的人步行就能到地铁站。',
        tips: ['世纪莲和新城东一带人最密，先在这里设站', '一条南北向的线路能串起新城的大部分小区', '和禅城方向的线路换乘，比单独修长线便宜'] },
    ],
    stationNameRepair: { revision: 1, labels: stationNameRepairs },
  };
  // 位置校正：与 OSM 地铁站同名的设施与任务锚点，改用车站位置（相距 3 km 以内时）
  const ST = {}; for (const p of places) if (p[3] === 0 && !ST[p[0]]) ST[p[0]] = p;
  const nearSt = function (name, x, y) { const p = ST[name.replace(/（.*?）/g, '')]; return p && Math.hypot(p[1] - x, p[2] - y) < 12 ? p : null; };
  for (const t of data.histTasks.concat(data.dynTasks)) for (const a of t.anchors || []) { const p = nearSt(a.name, a.x, a.y); if (p) { a.x = p[1]; a.y = p[2]; } }
  // v3.5 地图向北、向东扩大：全图人口曲线按新增范围的份额抬高（约 8%–12%），提前开放的人口门槛同比放大（新片区的门槛也按扩图前的口径填写），
  for (const rg of data.regions) if (rg.pop) rg.pop = Math.round(rg.pop * 1.09 / 1e4) * 1e4;


  const gz = CM.makeGuangzhouData(G), U = CM.U, cfg = CM.CFG;
  const home = new Set(['zumiao', 'shiwan', 'zhangcha', 'guicheng', 'daliang', 'ronggui']);
  const west = data.regions.filter(r => r.id !== 'guangzhou');
  for (const r of west) { r.account = 'fs'; if (home.has(r.id)) r.island = true; }
  // Each city contributes its own region names and timed openings. Their
  // placeholder descriptions of the other city give way to the real districts.
  const regions = west.concat(gz.regions.filter(r => r.id !== 'foshan'));
  const localTasks = (list, account) => (list || []).map(t => ({ ...t, account }));
  const localEvents = (list, account) => list.map(e => e.task ? { ...e, task: { ...e.task, account } } : e);
  const events = localEvents(gz.events, 'gz').concat(localEvents(data.events, 'fs')).sort((a, b) => a.y - b.y || a.m - b.m);
  const eraStarts = [...new Set(gz.eras.concat(data.eras).map(e => e.from))].sort((a, b) => a - b);
  const eraAt = (list, y) => list.filter(e => e.from <= y).at(-1) || list[0];
  const eras = eraStarts.map(from => {
    const a = eraAt(gz.eras, from), b = eraAt(data.eras, from);
    const grow = { pop: { ...a.grow?.pop, ...b.grow?.pop }, jobs: { ...a.grow?.jobs, ...b.grow?.jobs } };
    const relocate = { pop: { ...a.relocate?.pop, ...b.relocate?.pop }, jobs: { ...a.relocate?.jobs, ...b.relocate?.jobs } };
    const corridors = (a.corridors || []).concat(b.corridors || []);
    if (from >= 2009) corridors.push({ a: 'guicheng', b: 'fangcun', f: 1.2 }, { a: 'chencun', b: 'panyu_n', f: 1.15 });
    return { ...a, id: 'gf-era-' + from, from, grow, relocate, summary: a.summary + '\n\n' + b.summary,
      corridors, goals: localTasks(a.goals, 'gz').concat(localTasks(b.goals, 'fs')) };
  });
  // Population, jobs and budgets cover both cities and are computed once on
  // the common grid. Rail lines run across the city boundary as ordinary lines.
  const gzPop = [[1990,4.47e6],[1995,5.37e6],[2000,7.3e6],[2005,9.08e6],[2010,11.25e6],[2015,13.32e6],[2020,15.86e6],[2030,17.63e6],[2045,18.77e6],[2070,19.45e6],[2300,19.92e6]];
  const fsPop = [[1990,2.68e6],[1995,3.36e6],[2000,4.5e6],[2005,5.25e6],[2010,6.04e6],[2015,6.84e6],[2020,8.03e6],[2030,8.79e6],[2045,9.33e6],[2070,9.65e6],[2300,9.87e6]];
  const fsJobs = [[1990,.52],[2000,.58],[2010,.6],[2040,.6]];
  const gzJobs = [[1990,.5],[2000,.55],[2010,.59],[2020,.62],[2030,.63]];
  const fsGrant = [[1990,8000],[2000,15000],[2010,32000],[2020,52000],[2050,85000]];
  const popCurve = gzPop.map(([y, p], i) => [y, p + fsPop[i][1]]);
  // Thresholds from the individual maps were measured against their own populations.
  const fromFoshan = new Set(west);
  for (const region of regions) if (region.pop && region.open != null) {
    const local = fromFoshan.has(region) ? fsPop : gzPop, year = region.open;
    region.pop = Math.round(region.pop * U.interp(popCurve, year) / U.interp(local, year));
  }
  const jobsRatio = popCurve.map(([y, p], i) => [y, (gzPop[i][1] * U.interp(gzJobs, y) + fsPop[i][1] * U.interp(fsJobs, y)) / p]);
  const grantYears = [...new Set(cfg.economy.grantBase.concat(fsGrant).map(([y]) => y))].sort((a,b)=>a-b);
  const economy = { ...cfg.economy, startFunds: cfg.economy.startFunds + 160000, debtLimit: cfg.economy.debtLimit - 110000,
    grantBase: grantYears.map(y => [y, U.interp(cfg.economy.grantBase,y) + U.interp(fsGrant,y)]) };
  const plan = {
    ...gz, city: '广州-佛山', eras, regions, events,
    guangfo: { funds: { gz: cfg.economy.startFunds, fs: 160000 }, grants: { gz: cfg.economy.grantBase, fs: fsGrant } }, defaultRegion: { ...gz.defaultRegion, pop: (gz.defaultRegion.pop || 0) * 1.5 },
    traits: gz.traits.concat(data.traits.filter(t => t.use !== 'finance')),
    places, stationNameRepair: data.stationNameRepair,
    centers: gz.centers.concat(data.centers), landmarks: gz.landmarks.concat(data.landmarks), facilities: gz.facilities.concat(data.facilities),
    districtLabels: gz.districtLabels.concat(data.districtLabels),
    roadYears: { ...gz.roadYears, ...data.roadYears }, railYears: { ...gz.railYears, ...data.railYears },
    histTasks: localTasks(gz.histTasks, 'gz').concat(localTasks(data.histTasks, 'fs')),
    dynTasks: localTasks(data.dynTasks, 'fs').concat(localTasks(gz.dynTasks, 'gz')),
    scenarios: gz.scenarios.concat(data.scenarios), taskNote: '历史任务覆盖广州与佛山。线路可以连续跨市，接驳两地住区、产业镇和铁路枢纽。',
    briefing: { ...gz.briefing, lead: '1990 年的广州和佛山还没有地铁。把两座城市的中心、产业镇和铁路枢纽接进同一张线网。' },
    dataNote: [
      ['真实地理', 'hist', '珠江、东平水道和顺德水道等水系、道路、铁路、行政区与地名采用 OpenStreetMap 的现代数据，按 250 m 格网对齐。'],
      ['史实参考', 'hist', '两地的历史事件、机场和火车站启用、佛山专业镇兴起、佛山新城和珠江新城开发，以史实为参考。'],
      ['估算', 'est', '人口和岗位分布、客流、造价、拨款与票价为估算。'],
      ['模拟', 'sim', '广州与佛山共用一张线网和日期，两市分别获得拨款、支付建设和运营成本。'],
    ],
  };
  const mp = {
    id: 'gf', name: plan.city, title: '广州-佛山 · 1990', sub: '真实地理 · 1990 年起 · 人民币',
    desc: '在同一张地图规划广州和佛山。连起珠江两岸、禅桂老城和顺德产业镇，让广佛之间的列车直达。',
    facts: [['范围','65 km × 76 km'],['起始','1990 年'],['人口','约 715 万'],['货币','人民币（元）'],['模式','经营挑战 / 自由建造']],
    modes: ['challenge','free'], kind: 'real', mapVersion: 1, scenario: 'gf-1990',
    region: '中国内地', tagline: '珠江两岸与佛山专业镇，一张线网', difficulty: 3, tags: ['无地铁开局','跨市线路','多中心'],
    intro: '从广州的老城与天河、佛山的祖庙和桂城出发。千灯湖、佛山新城、广州南站和佛山西站按历史年份启用，逐步用地铁连起工作与生活。',
    features: [['bridge','跨市线路','在同一张线网上从广州直接修到佛山'],['factory','专业镇与多中心','容桂和北滘的家电、乐从和龙江的家具、石湾和南庄的陶瓷各有自己的就业中心'],['train','佛山西站与城际铁路','2011 年广珠城际在顺德设站，2017 年佛山西站在狮山启用']],
    highlights: [[1992,'顺德、南海撤县设市'],[1993,'珠江新城开始规划'],[2006,'世纪莲体育中心落成'],[2010,'广佛线开通'],[2017,'佛山西站启用']],
    data: plan, geo: G,
    cfg: {
      W: 260, H: 304, ZONE: 4, START: { y:1990,m:1,d:1,minute:360 },
      growth: { ...cfg.growth, popCurve, jobsRatio }, economy,
      macro: { ...cfg.macro, gdp0: cfg.macro.gdp0 + 960000, area: '广佛地图范围' },
    },
    cam: { cx: 127, cy: 174, zoom: 15 },
  };
  (CM.MAP_LIST = CM.MAP_LIST || []).push(mp);
})(window.CM);
