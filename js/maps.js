'use strict';
// 地图：广州（真实地理）与新手教程「青湾」（虚构小城）。
// 各模块在加载时引用同一个 CM.DATA 对象，切换地图时替换它的内容，同时替换 CM.GEO（地理数据源）与网格尺寸、起始日期、人口曲线等参数。
(function (CM) {
  const CFG = CM.CFG, U = CM.U;
  // 随地图切换的配置项：格网、起始日期、人口增长、货币与价格基年、建设与运营成本、票价、财政、城市经济、出行选择与道路参数
  const CFG_KEYS = ['W', 'H', 'ZONE', 'START', 'growth', 'money', 'econBase', 'cost', 'ops', 'fareDefault', 'fareRange', 'economy', 'macro', 'choice', 'road', 'workWeek', 'systems'];   // systems：双制式（v3.6）
  const GZ_CFG = {}; for (const k of CFG_KEYS) GZ_CFG[k] = k === 'START' ? Object.assign({}, CFG.START) : CFG[k];
  // 广州图内人口与岗位按独立版校准；其他地图与青湾使用各自的增长曲线。
  GZ_CFG.growth = Object.assign({}, GZ_CFG.growth, {
    popCurve: [[1990, 4.47e6], [1995, 5.37e6], [2000, 7.31e6], [2005, 9.07e6], [2010, 11.27e6], [2015, 13.36e6], [2020, 15.86e6], [2030, 17.63e6], [2045, 18.77e6], [2070, 19.45e6], [2300, 19.92e6]],
    jobsRatio: [[1990, 0.5], [2000, 0.55], [2010, 0.59], [2020, 0.62], [2030, 0.63]],
  });
  // v3.9 广州与佛山合成一张地图（一图两城，data_gz.js 的 juris）：两城各按自己的人口与岗位曲线增长（广州为上面这条曲线，佛山为原佛山图的曲线），
  // 全图曲线为两城之和，岗位比例按人口加权；交通小区改为 6 格（1.5 km），有人口岗位的陆地小区约 2100 个（以前两图合计约 4600 个 1 km 小区）。
  // 拨款与资金（估算）：两城原来的拨款、开局资金与负债下限之和
  const jurisCurves = function (list) {
    const ys = new Set(); for (const x of list) for (const p of x.pop.concat(x.jobs)) ys.add(p[0]);
    const years = Array.from(ys).sort(function (a, b) { return a - b; }), popYears = Array.from(new Set([].concat.apply([], list.map(function (x) { return x.pop.map(function (p) { return p[0]; }); })))).sort(function (a, b) { return a - b; });
    const pop = popYears.map(function (y) { let s = 0; for (const x of list) s += U.interp(x.pop, y); return [y, Math.round(s / 1e4) * 1e4]; });
    const jobs = years.map(function (y) { let s = 0, j = 0; for (const x of list) { const p = U.interp(x.pop, y); s += p; j += p * U.interp(x.jobs, y); } return [y, +(j / s).toFixed(3)]; });
    return { pop: pop, jobs: jobs };
  };
  const GF = jurisCurves(CM.DATA.juris.list);
  // 交通小区 6 格（1.5 km）：开车的出行按小区间的道路计时，小区越大，从住处到小区路网接入点的那一段少算得越多（格到小区中心平均多约 190 m，两端约 1.5 分钟），
  // 停车与取车附加分钟由 4 提高到 6。校准（实测，2015 年同一套三条线）：1 km 小区的原广州图约 75 万人次/日，本图约 76 万
  const GF_CFG = Object.assign({}, GZ_CFG, {
      systems: { list: ['metro', 'tram'], def: 'metro',
        metro: { name: '地铁', short: '地铁', tip: '高运量骨干线路，可建地下、地面和高架。' },
        tram: { name: '有轨电车', short: '电车', tip: '2012 年起可在广佛两市铺设地面电车或高架段。沿街拆迁少，可在地面平交。',
          from: 2012, carLength: 36, types: ['surface', 'elevated'], carsBySize: { S: 1, M: 1, L: 2, XL: 2 }, carCap: 280, dwell: 20, maxKmh: 60, track: { surface: .32, elevated: .65 }, station: { surface: .2, elevated: .4 }, stationOps: .3, street: .03, stopFoot: .1, level: true, minRK: .25 } },
      W: 330, H: 318, ZONE: 6, choice: Object.assign({}, GZ_CFG.choice, { carAccess: 6 }),
    growth: Object.assign({}, GZ_CFG.growth, { popCurve: GF.pop, jobsRatio: GF.jobs }),
    economy: Object.assign({}, GZ_CFG.economy, { startFunds: 460000, grantBase: [[1990, 23000], [2000, 47000], [2010, 102000], [2020, 162000], [2050, 265000]], debtLimit: -310000 }) });
  // 出行选择参数按「发展阶段对应年份」平移并按本城货币缩放：devOffset 为广州曲线年份减本城年份，money 为本城货币相对广州曲线的倍数
  const shift = function (curve, off, k) { return curve.map(function (p) { return [p[0] - off, p[1] * (k || 1)]; }); };
  CM.deriveChoice = function (off, money) {
    const ch = GZ_CFG.choice;
    return {
      choice: Object.assign({}, ch, { vot: shift(ch.vot, off, money), carCostPerKm: shift(ch.carCostPerKm, off, money), parking: shift(ch.parking, off, money), occupancy: shift(ch.occupancy, off), hoRate: shift(ch.hoRate, off), workerRate: shift(ch.workerRate, off), distDecayHW: shift(ch.distDecayHW, off), distDecayHO: shift(ch.distDecayHO, off),
        purposeShare: { sc: shift(ch.purposeShare.sc, off), md: shift(ch.purposeShare.md, off), lz: shift(ch.purposeShare.lz, off) } }),
      road: Object.assign({}, GZ_CFG.road, { capGrowth: shift(GZ_CFG.road.capGrowth, off) }),
    };
  };
  const MAPS = {
    gz: {
      id: 'gz', name: '广州—佛山', title: '广州—佛山 · 1990', sub: '真实地理 · 1990 年起 · 人民币 · 一图两城',
      desc: '从 1990 年尚无地铁的广州和佛山开始：两座城市在同一张地图上、共用一个资金账户，地铁不设市界。珠江与东平水道等河网、道路与桥梁、街道边界和地标都来自真实地理，两城的片区按历史年份逐步开放，并有参考广州地铁与佛山发展的历史任务。',
      facts: [['范围', '82.5 km × 79.5 km'], ['起始', '1990 年'], ['人口', '约 758 万'], ['货币', '人民币（元）'], ['模式', '经营挑战 / 自由建造']],
      // 第 2 版（v2.1）：向北扩大 16 格到同和、京溪，向南扩大 32 格到市桥与广州南站；
      // 第 3 版（v2.9）：向北扩大 80 格到新白云机场与花都城区，向东扩大 32 格到知识城、永和与新塘西缘，向南扩大 4 格；
      // 第 4 版（v3.5）：向南扩大 76 格到南沙（黄阁、南沙街、东涌、大岗、榄核）与番禺南部，向西扩大 92 格到花都西部（炭步、赤坭、狮岭、秀全），
      // 与佛山图（同时向北扩大 84 格、向东扩大 32 格）合成整块方形，两图各自完整包含本城的区；
      // 第 5 版（v3.9）：与佛山图合成一张地图（一图两城，不再双城互联），258×300 格，交通小区 6 格（1.5 km）。旧存档载入时依次迁移（第 1–4 版的 extent 按 1 km 小区，见 merge）
      modes: ['challenge', 'free'], kind: 'real', mapVersion: 6, scenario: 'gz-1990',
      extent: [{ from: 1, dx: 0, dy: 16, oldW: 120, oldH: 96, newW: 120, newH: 144, note: '地图向北扩大到同和、京溪，向南扩大到市桥与广州南站',
        oldRegionIds: ['bys', 'hls', 'airport', 'oldcity', 'cbd', 'tianhe_w', 'sanyuanli', 'fangcun', 'haizhu_n', 'huangpu', 'changzhou', 'kaifaqu', 'tianhe_e', 'haizhu_s', 'tianhe_n', 'baiyun_n', 'baiyun_w', 'tonghe', 'panyu_n', 'pazhou', 'guanzhou', 'longdong', 'tianhe_ne', 'unicity', 'luogang', 'foshan', 'panyu_e', 'outer'],
        oldLandmarkIds: ['zsjnt', 'zhl', 'cjc', 'gxs', 'lrs', 'hss', 'wxg', 'sssx', 'sm', 'nyw', 'njs', 'lsly', 'hhg', 'yxst', 'hpjx', 'sysu', 'scut', 'jnu', 'thty', 'gzzhan', 'gzdz', 'tcity', 'citic', 'xhyyt', 'gdmsg', 'pzhz', 'bycc', 'gzt', 'ifc', 'opera', 'gdmus', 'gzlib', 'ctf'] },
      { from: 2, dx: 0, dy: 80, oldW: 120, oldH: 144, newW: 152, newH: 228, eventInsert: { index: 12, count: 5 }, note: '地图向北扩大到新白云机场与花都城区，向东扩大到知识城、永和与新塘西缘',
        oldRegionIds: ['bys', 'hls', 'airport', 'oldcity', 'cbd', 'tianhe_w', 'sanyuanli', 'fangcun', 'haizhu_n', 'huangpu', 'changzhou', 'kaifaqu', 'tianhe_e', 'haizhu_s', 'tianhe_n', 'baiyun_n', 'baiyun_w', 'tonghe', 'panyu_n', 'pazhou', 'guanzhou', 'longdong', 'tianhe_ne', 'unicity', 'luogang', 'foshan', 'panyu_e', 'outer'],
        oldLandmarkIds: ['zsjnt', 'zhl', 'cjc', 'gxs', 'lrs', 'hss', 'wxg', 'sssx', 'sm', 'nyw', 'njs', 'lsly', 'hhg', 'yxst', 'hpjx', 'sysu', 'scut', 'jnu', 'thty', 'gzzhan', 'gzdz', 'tcity', 'citic', 'xhyyt', 'gdmsg', 'pzhz', 'bycc', 'gzt', 'ifc', 'opera', 'gdmus', 'gzlib', 'ctf', 'gznz'] },
      { from: 3, dx: 92, dy: 0, oldW: 152, oldH: 228, newW: 244, newH: 304, note: '地图向南扩大到南沙（黄阁、南沙街、东涌、大岗、榄核）与番禺南部，向西扩大到花都西部（炭步、赤坭、狮岭、秀全）',
        oldRegionIds: ['bys', 'hls', 'airport', 'oldcity', 'cbd', 'tianhe_w', 'sanyuanli', 'fangcun', 'haizhu_n', 'huangpu', 'changzhou', 'kaifaqu', 'tianhe_e', 'haizhu_s', 'tianhe_n', 'baiyun_n', 'baiyun_w', 'tonghe', 'panyu_n', 'pazhou', 'guanzhou', 'longdong', 'tianhe_ne', 'unicity', 'luogang', 'foshan', 'panyu_e', 'newair', 'huadu', 'huadong', 'renhe', 'zskc', 'yonghe', 'zengcheng', 'dongguan', 'outer'],
        oldLandmarkIds: ['zsjnt', 'zhl', 'cjc', 'gxs', 'lrs', 'hss', 'wxg', 'sssx', 'sm', 'nyw', 'njs', 'lsly', 'hhg', 'yxst', 'hpjx', 'sysu', 'scut', 'jnu', 'thty', 'gzzhan', 'gzdz', 'tcity', 'citic', 'xhyyt', 'gdmsg', 'pzhz', 'bycc', 'gzt', 'ifc', 'opera', 'gdmus', 'gzlib', 'ctf', 'gznz'] }],
      // 第 5 版合图（v3.9，见 CM.mergeMigration）：原广州图（第 4 版，244×304 格）与原佛山图（第 2 版，188×304 格）合成。
      // 新格坐标 = 原广州格 (x + 14, y − 4) = 原佛山格 (x − 2, y − 4)；旧存档里双城互联的两座城市（或只有其中一座）合成一份
      merge: { from: 4, base: 'gz', note: '广州与佛山合成一张地图（一图两城），地铁不设市界，交通小区改为 1.5 km',
        parts: {
          gz: { dx: 14, dy: -4, oldW: 244, oldH: 304, ver: 4, juris: 'gz', name: '广州',
            events: [[1990, 1, '1990 年的广州'], [1993, 1, '珠江新城开始开发'], [1993, 6, '珠江隧道通车'], [1996, 1, '广州东站建成'], [1997, 1, '广园快速路通车；中信广场落成'], [1999, 1, '华南快速干线通车'], [2000, 1, '番禺撤市设区；内环路通车'], [2003, 1, '琶洲会展中心启用'], [2004, 8, '新白云机场启用，旧机场关闭'], [2010, 11, '广州亚运会；广州塔、西塔与广州大剧院落成'], [2021, 1, '进入模拟发展阶段'], [2010, 1, '广州南站启用'], [2000, 5, '花都撤市设区'], [2010, 6, '中新广州知识城起步区奠基'], [2014, 2, '增城撤市设区'], [2018, 4, '白云机场 T2 航站楼启用'], [2025, 10, '白云机场 T3 航站楼与第五跑道投运'], [2004, 7, '广州获得 2010 年亚运会主办权'], [2013, 6, '广钢白鹤洞基地停产'], [2012, 7, '广州实行中小客车指标调控']] },
          fs: { dx: -2, dy: -4, oldW: 188, oldH: 304, ver: 2, juris: 'fs', name: '佛山',
            extent: [{ from: 1, dx: 0, dy: 84, oldW: 156, oldH: 220, newW: 188, newH: 304, note: '地图向北扩大到三水乐平、芦苞、大塘与南海北部，向东扩大到顺德东缘',
              oldRegionIds: ['xiqiao_s', 'xincheng', 'qiandenghu', 'zumiao', 'shiwan', 'zhangcha', 'guicheng', 'daliang', 'ronggui', 'beijiao', 'dali', 'lecong', 'nanzhuang', 'chencun', 'lunjiao', 'longjiang', 'leliu', 'lishui', 'shishan', 'jiujiang', 'xiqiao', 'xingtan', 'sanshui', 'guangzhou', 'outside', 'outer'],
              oldLandmarkIds: ['fs_zumiao', 'fs_nfgz', 'fs_liangyuan', 'fs_lotus', 'fs_qinghui', 'fs_tanzhou', 'fs_midea', 'fs_guanyin', 'fs_station', 'fs_west', 'fs_shunde'] }],
            events: [[1990, 1, '1990 年的佛山'], [1992, 3, '顺德撤县设市'], [1992, 9, '南海撤县设市'], [2002, 12, '佛山行政区划调整'], [2003, 6, '东平新城开始建设'], [2006, 10, '世纪莲体育中心落成'], [2009, 3, '广佛同城化'], [2010, 11, '史实背景：广佛线首通段开通'], [2011, 1, '广珠城际铁路通车'], [2016, 10, '潭洲国际会展中心启用'], [2017, 12, '佛山西站启用'], [2018, 12, '史实背景：广佛线全线贯通'], [2020, 1, '新冠肺炎疫情'], [2021, 1, '进入模拟发展阶段'], [2021, 12, '史实背景：佛山地铁 2 号线一期开通'], [2022, 12, '史实背景：佛山地铁 3 号线首通段开通'],
              [1992, 6, '容桂家电集群兴起'], [1993, 11, '美的电器上市，北滘家电集群壮大'], [1993, 1, '南庄建筑陶瓷集群兴起'], [1995, 1, '大沥铝型材集群扩张'], [1995, 6, '乐从家具市场成片'], [1996, 1, '张槎针织集群兴起'], [1997, 1, '龙江家具制造集群'], [2004, 6, '狮山汽车零部件集群起步'], [2008, 1, '南庄陶瓷企业开始关停外迁'], [2012, 1, '南庄转向生态与总部经济']] },
        } },
      postMerge: [{ from: 5, dx: 0, dy: 0, oldW: 258, oldH: 300, newW: 330, newH: 318, newRegionIds: ['zengcheng_m', 'longxue', 'shenzhen'],
        note: '地图向东扩大到新塘、永宁、仙村、朱村与中新，向南扩大到横沥、龙穴岛北部与均安' }],
      // 地图选择页：地区、一句话特色、介绍、特色卡、大事年表、难度（1–4）
      region: '中国内地', tagline: '珠江两岸、广佛两城，从第一条线开始', difficulty: 2, tags: ['双城', '无地铁开局', '越江', '一图两城'],
      intro: '1990 年的广州还没有一公里地铁，隔壁的佛山也一样。广州老城的街巷挤满公交与自行车，天河才刚刚起步，珠江新城仍是一片农田；佛山市区挤在祖庙和石湾一带，南海、顺德的专业镇遍地开花。两座城市在同一张地图上、共用一个资金账户，地铁不设市界。你要在老城与天河之间画下第一条线，再跟着两座城市一路向东、向南跨过珠江，把广佛连成一张网。',
      features: [['bridge', '珠江与河网', '珠江和东平水道、潭洲水道把两城切成几块，越江段可以建隧道或桥梁'], ['map', '57 个片区逐年开放', '珠江新城、番禺、大学城、花都、知识城、增城、南沙与佛山新城、千灯湖按真实年份开放，新白云机场在图内'], ['building', '44 处真实地标', '中山纪念堂、广州塔、佛山祖庙、世纪莲按落成年份出现'], ['road', '有轨电车', '2012 年起可在绘线中选择电车，沿街铺轨或架设高架段，接驳广佛两市的地铁站。'], ['factory', '专业镇与多中心', '佛山的家电、家具、陶瓷、铝材各有自己的镇，岗位分散在几个中心']],
      highlights: [[1992, '顺德、南海撤县设市'], [1996, '广州东站建成'], [2004, '新白云机场与大学城启用'], [2010, '亚运会与广佛线开通'], [2017, '佛山西站启用']],
      geo: CM.GEO, data: Object.assign({}, CM.DATA),
      cfg: GF_CFG,
      cam: { cx: 136, cy: 133, zoom: 18 },   // 镜头对准广州老城（v3.9 合图后原广州格坐标 +14、−4）
    },
  };
  // 其他地图（教程与新增城市）由各自的数据文件登记为 CM.MAP_LIST；未写的配置项沿用广州样本
  // 每格 250 m，所有地图的交通小区统一为 4×4 格。
  for (const m of CM.MAP_LIST || []) {
    const cfg = Object.assign({}, GZ_CFG);
    if (m.econ) Object.assign(cfg, CM.deriveChoice(m.econ.devOffset || 0, m.econ.money || 1));
    Object.assign(cfg, m.cfg);
    if (m.carAccess) cfg.choice = Object.assign({}, cfg.choice, { carAccess: m.carAccess });
    // 超大型站（v2.7）：各图的造价与运营费表只写到大型，按大型的倍数补齐（造价约 1.6 倍、运营费约 1.7 倍）。
    // 早期巴黎、伦敦的单价很小，这里保留有效数字而不是小数位，否则会被舍成 0
    { const CS = cfg.cost && cfg.cost.station, OP = cfg.ops && cfg.ops.stationDaily;
      if (CS) for (const t in CS) if (CS[t].XL == null) { const v = CS[t].L * 1.6; CS[t].XL = v >= 100 ? Math.round(v / 100) * 100 : +v.toPrecision(3); }
      if (OP && OP.XL == null) OP.XL = +(OP.L * 1.7).toPrecision(3); }
    // 城市经济：只在真实城市启用；没有专门参数的真实地图使用通用参数（'auto'），教程等虚构地图不启用
    cfg.macro = m.kind === 'real' ? (m.cfg.macro || 'auto') : null;
    m.cfg = cfg;
    MAPS[m.id] = m;
  }
  // 默认命名、地名搜索和坐标对齐使用同一份清理后的地点。
  const normalizePlaceNames = function (m) {
    const corrections = m.data.stationNameCorrections || {};
    const cleanName = function (name, kind) {
      const key = kind + ":" + name;
      if (Object.hasOwn(corrections, key)) return corrections[key];
      if (Object.hasOwn(corrections, name)) return corrections[name];
      const clean = name.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim();
      return /^\p{Nd}+$/u.test(clean) ? null : clean;
    };
    const normalize = function (places, repairs) {
      return places.flatMap(function (p) {
        const [name, x, y, kind] = p, clean = cleanName(name, kind);
        if (clean === name) return [p];
        if (repairs) {
          if (!repairs.has(name)) repairs.set(name, []);
          repairs.get(name).push([name, x, y, kind, clean]);
        }
        if (!clean) return [];
        // 去掉编号或隐形字符后实为同一站时，使用已有的正式站点坐标。
        if (places.some(function (q) { return kind <= 1 && q[0] === clean && q[3] === kind && U.dist(x, y, q[1], q[2]) < 0.6; })) return [];
        return [[clean, x, y, kind]];
      });
    };
    const places = m.data.places || [], labels = new Map(), corrected = normalize(places, labels);
    if (labels.size) {
      m.data.places = corrected;
      m.data.stationNameRepair = { revision: 1, labels: labels };
    }
    if (m.geo.places) m.geo.places = m.geo.places === places ? m.data.places : normalize(m.geo.places);
  };
  for (const id in MAPS) if (MAPS[id].kind === 'real') normalizePlaceNames(MAPS[id]);
  // 地图数据指纹：格网、要素数量与名称表；范围修订提高 mapVersion，原范围内的地形校正由 terrainRevision 识别。
  for (const id in MAPS) {
    const m = MAPS[id], G = m.geo;
    m.mapVersion = m.mapVersion || 1;
    const count = G.count || {};
    m.fp = U.fnv([id, m.cfg.W, m.cfg.H, count.water ?? (G.water || []).length, count.roads ?? (G.roads || []).length, (G.names || []).length, (m.data.regions || []).map(function (r) { return r.id; }).join(',')].join('|'));
  }
  // 位置校正（v2.3 玩家反馈：杭州站位置错位）：部分手填坐标取自国内地图（GCJ-02 坐标系），比 OSM（WGS-84）偏东南 400–600 m。
  // 铁路车站地标与铁路枢纽对齐附近同名火车站。任务可指定设施，普通地名按邻近车站校正。
  // 只按名称精确匹配，与 OSM 已经一致的不变。
  (function () {
    const strip = function (s) { return String(s).replace(/（.*?）/g, '').trim(); };
    for (const id in MAPS) {
      const m = MAPS[id]; if (m.kind !== 'real' || !m.geo || !m.geo.places) continue;
      const byName = [new Map(), new Map()];
      for (const p of m.geo.places) if (p[3] === 0 || p[3] === 1) { const t = byName[p[3]]; if (!t.has(p[0])) t.set(p[0], []); t.get(p[0]).push(p); }
      const near = function (names, type, x, y, r) { let best = null; for (const n of names) for (const p of byName[type].get(n) || []) { const d = U.dist(p[1], p[2], x, y); if (d <= r && (!best || d < best.d)) best = { d: d, x: p[1], y: p[2] }; } return best; };
      const railNames = function (s) { s = strip(s); return [s, s.replace(/火车站$|站$/, ''), s.replace(/站$/, '')]; };
      for (const lm of m.data.landmarks || []) if (lm.kind === 'rail') { const b = near(railNames(lm.name), 1, lm.x, lm.y, 3.2); if (b && b.d > 0.4) { lm.x = b.x; lm.y = b.y; } }
      for (const f of m.data.facilities || []) if (f.at && f.t === 'rail') { const b = near(railNames(f.n), 1, f.at[0], f.at[1], 3.6); if (b && b.d > 0.4) f.at = [b.x, b.y]; }
      // v2.6.1 玩家反馈（任务地点标错）：半径放宽到 3 km，括号里写的地名也算（如「老城（公园前）」）
      const inner = function (s) { const q = /（([^（）·、—]+)）/.exec(String(s)); return q ? [q[1].replace(/一带$/, '')] : []; };
      const anchors = function (list) {
        for (const a of list || []) {
          // 目标为校区、机场或场馆时直接取设施位置，同名地铁站可能在几公里外。
          if (a.facilityId) {
            const f = m.data.facilities.find(f => f.id === a.facilityId);
            const lm = f?.lm && m.data.landmarks.find(l => l.id === f.lm);
            const pos = lm ? [lm.x, lm.y] : f?.at;
            if (!pos) throw new Error(id + ' 缺少任务设施 ' + a.facilityId);
            [a.x, a.y] = pos;
            continue;
          }
          const names = [strip(a.name), strip(a.name).replace(/一带$/, '')].concat(inner(a.name));
          const b = near(names, 0, a.x, a.y, 12) || near(railNames(a.name), 1, a.x, a.y, 12);
          if (b && b.d > 0.4) { a.x = b.x; a.y = b.y; }
        }
      };
      for (const t of (m.data.histTasks || []).concat(m.data.dynTasks || [])) anchors(t.anchors);
      for (const e of m.data.eras || []) for (const t of e.goals || []) anchors(t.anchors);
    }
  })();
  // 城市特色机制（traits.js）：展开成底层字段。广州是开局默认地图，useMap 不会再切换，要同步到当前配置
  for (const id in MAPS) if (CM.Traits) CM.Traits.compile(MAPS[id]);
  // 追加到机制生成的事件之后，保留旧存档已触发的纪事序号。
  for (const { data } of Object.values(MAPS)) {
    if (data.eventsLate) {
      data.events = (data.events || []).concat(data.eventsLate);
      delete data.eventsLate;
    }
  }
  Object.assign(CM.DATA, MAPS.gz.data);
  for (const k of CFG_KEYS) if (k !== 'START') CFG[k] = MAPS.gz.cfg[k];
  // 地图范围扩展的存档迁移（地图版本升级）：spec = { from, dx, dy, oldW, oldH, oldRegionIds, oldLandmarkIds, note }。
  // dx / dy 为新格网中原地图左上角的位置（格，须为交通小区边长 4 的倍数，投影系数不变）。只改解析出的存档副本：
  //  · 城市逐格数据放入新格网对应位置，新增范围标记为待生成（载入时按存档年份生成，见 City.fillNewCells）；
  //  · 区域与地标状态改为按 id 对应（存档没有 id 时用旧版本的 id 列表补上）；
  //  · 车站、轨道控制点、任务锚点平移；片区编号（动态任务与冷却记录）按新格网换算；
  //  · 城市经济在载入后按新增范围的岗位比例调整统计口径（见 game.js），资金、债务、任务、历史记录保持不变。
  // spec 也可以是按版本排列的数组（v2.2：香港第 2 版再向西扩大为第 3 版），旧存档依次迁移；每步的新格网尺寸为 newW / newH，缺省为当前地图尺寸
  CM.extentMigration = function (specs, zone = 4) {
    const ZN = zone, list = (Array.isArray(specs) ? specs : [specs]).slice().sort(function (a, b) { return a.from - b.from; });
    for (const spec of list) {
      const nz = spec.zone || ZN, oz = spec.oldZone || nz;
      if (nz === oz && (spec.dx % nz || spec.dy % nz)) throw new Error('地图扩展偏移须为交通小区边长的倍数');
    }
    return function (p, from) {
      const steps = list.filter(function (s) { return s.from >= from; });
      if (!steps.length || steps[0].from !== from) throw new Error('不支持从第 ' + from + ' 版迁移');
      for (const spec of steps) migrateStep(p, spec, from, spec.zone || ZN);
      return p;
    };
  };
  function migrateStep(p, spec, from0, ZN) {
    const from = spec.from;
    {
      const m = MAPS[CM.mapIdOf(p.meta.map)], W = spec.newW || m.cfg.W, H = spec.newH || m.cfg.H, oW = spec.oldW, oH = spec.oldH, dx = spec.dx, dy = spec.dy;
      if (dx < 0 || dy < 0 || dx + oW > W || dy + oH > H) throw new Error('新旧格网尺寸不匹配');
      const C = p.city;
      // 逐格数据（前一步迁移留下的待生成标记一并平移）
      const keys = ['pop', 'jobs', 'bh', 'taken', 'lu', 'street', 'urbanYear'];
      const prevFill = C.fillNew ? U.unpackTyped(C.fillNew) : null;
      for (const k of keys) {
        const a = U.unpackTyped(C[k]);
        if (a.length !== oW * oH) throw new Error('城市数据尺寸与第 ' + from + ' 版地图不符');
        const b = new a.constructor(W * H);
        for (let j = 0; j < oH; j++) b.set(a.subarray(j * oW, (j + 1) * oW), (j + dy) * W + dx);
        C[k] = U.packTyped(b, C[k].t || (a instanceof Float32Array ? 'f32' : a instanceof Uint16Array ? 'u16' : 'u8'));
      }
      const fill = new Uint8Array(W * H).fill(1);
      for (let j = 0; j < oH; j++) { if (prevFill && prevFill.length === oW * oH) fill.set(prevFill.subarray(j * oW, (j + 1) * oW), (j + dy) * W + dx); else fill.fill(0, (j + dy) * W + dx, (j + dy) * W + dx + oW); }
      C.fillNew = U.packTyped(fill, 'u8');
      if (!prevFill) {
        C.fillYear = p.clock.y;
        C.fillT = p.clock.y + ((p.clock.m || 1) - 1) / 12;
      }
      if (!C.regionIds) C.regionIds = spec.oldRegionIds;
      // 扩图提前开放的片区按存档日期补开，不覆盖玩家已解锁的日期。
      for (const id of spec.earlierOpen || []) {
        const slot = C.regionIds.indexOf(id), area = m.data.regions.find(r => r.id === id);
        if (slot >= 0 && C.regionOpen && !C.regionOpen[slot] && area?.open != null &&
            U.ymIndex(p.clock.y, p.clock.m || 1) >= U.ymIndex(area.open, area.openMonth || 1)) {
          C.regionOpen[slot] = 1;
          if (C.regionOpenDate) C.regionOpenDate[slot] = [area.open, area.openMonth || 1];
        }
      }
      if (!C.landmarkIds) C.landmarkIds = spec.oldLandmarkIds;
      // 扩图新事件排在机制库生成的事件之前时，按旧序号迁移已结算事件和对应的纪事编号。
      if (spec.eventInsert && (spec.eventInsert.beforeRules == null || (p.rulesRevision || 0) < spec.eventInsert.beforeRules)) {
        const { index, count } = spec.eventInsert;
        const shift = function (key) { return Number(key) >= index ? String(Number(key) + count) : key; };
        const eventId = function (id) { return typeof id === 'string' ? id.replace(/^ev-(\d+)$/, function (_, key) { return 'ev-' + shift(key); }) : id; };
        if (p.firedEvents) p.firedEvents = Object.fromEntries(Object.entries(p.firedEvents).map(function ([key, value]) { return [shift(key), value]; }));
        if (p.milestones) {
          if (p.milestones.done) p.milestones.done = Object.fromEntries(Object.entries(p.milestones.done).map(function ([key, value]) { return [eventId(key), value]; }));
          for (const entry of p.milestones.list || []) entry.id = eventId(entry.id);
        }
      }
      // 坐标平移
      // 车站的上次付费选址（site）随坐标一起平移，否则迁移后的微调会被误算为搬迁
      const sh = function (o) { if (o && typeof o.x === 'number') { o.x += dx; o.y += dy; } if (o && Array.isArray(o.site)) o.site = [o.site[0] + dx, o.site[1] + dy]; };
      // 回放里的已拆除设施与现存线网一起迁移，日期和线路归属记录不变。
      for (const net of [p.net, p.netGone]) if (net) {
        for (const id in net.stations) sh(net.stations[id]);
        for (const id in net.segments) { const s = net.segments[id]; if (s.pts) s.pts = s.pts.map(function (q) { return [q[0] + dx, q[1] + dy]; }); }
      }
      const ir = p.impactReport;
      if (ir) for (const k of ['stations', 'hot', 'roads', 'roadsWorse']) for (const o of ir[k] || []) if (o && typeof o.x === 'number' && typeof o.y === 'number') { o.x += dx; o.y += dy; }
      delete p.congRef;
      // 考古调查按格号去重，发现的位置也跟随格网移动。
      if (p.digs) p.digs = Object.fromEntries(Object.entries(p.digs).map(function ([key, value]) {
        const cell = Number(key);
        return [((cell / oW | 0) + dy) * W + cell % oW + dx, value];
      }));
      for (const find of p.finds || []) { find.x += dx; find.yy += dy; }
      // 片区编号
      const oz = spec.oldZone || ZN, oZW = oW / oz, nZW = W / ZN;
      const zmap = function (z) {
        if (!Number.isInteger(z) || z < 0 || z >= oZW * (oH / oz)) return z;
        if (oz === ZN) return ((z / oZW) | 0) * nZW + z % oZW + dx / ZN + dy / ZN * nZW;
        const x = (z % oZW + 0.5) * oz + dx, y = (((z / oZW) | 0) + 0.5) * oz + dy;
        return Math.floor(y / ZN) * nZW + Math.floor(x / ZN);
      };
      const shiftCool = function (key) {
        return key.replace(/^at:(-?[\d.]+),(-?[\d.]+)$/, (s, x, y) => 'at:' + (+x + dx).toFixed(1) + ',' + (+y + dy).toFixed(1));
      };
      migrateZoneRefs(p, zmap, sh, shiftCool);
      // 扩图后图外接驳点已移入图内。已接任务仍指向原址，只有说明随地图更新。
      if (spec.taskNotes) for (const task of p.tasks?.active || []) {
        if (task.kind === 'hist' && Object.hasOwn(spec.taskNotes, task.id)) task.desc = spec.taskNotes[task.id];
      }
      // 旧会场可能被放在原地图边缘。只更新未结算活动的位置，保留派发时的比例和期限。
      if (spec.refreshVenues && spec.from + 1 === m.mapVersion) {
        for (const t of p.tasks?.active || []) {
          if (t.type !== 'eventShare' || typeof t.fac !== 'string') continue;
          const year = Number(t.fac.slice(t.fac.lastIndexOf('-') + 1));
          const v = m.data.venueEvents?.find(v => t.fac === v.id + '-' + year && year >= v.from && year <= (v.to || 2100));
          if (!v) continue;
          const lm = v.lm && m.data.landmarks.find(l => l.id === v.lm);
          const pos = lm ? [lm.x, lm.y] : v.at;
          if (!pos) continue;
          for (const a of t.anchors || []) {
            if (a.name === t.venue || (t.spot && a.x === t.spot.x && a.y === t.spot.y)) [a.x, a.y] = pos;
          }
          t.spot = { x: pos[0], y: pos[1] };
        }
      }
      // 城市经济：载入后按新增范围调整统计口径（连续迁移时原范围随后续步骤平移）
      if (p.macro) { const ar = p.macro.areaRebase; if (ar && ar.oldBox && from > from0) { ar.oldBox[0] += dx; ar.oldBox[1] += dy; } else p.macro.areaRebase = { from: from, oldBox: [dx, dy, oW, oH] }; }
      const prevNote = p.mapUpgrade && from > from0 ? p.mapUpgrade.note : '';
      p.mapUpgrade = { from: from0, to: m.mapVersion, at: [p.clock.y, p.clock.m, p.clock.d], note: (prevNote ? prevNote + '；' : '') + (spec.note || '') };
    }
  }

  // 地图平移与小区细分共用存档里的小区引用。细分不移动格坐标或按坐标记录的冷却。
  function migrateZoneRefs(p, zmap, move = () => {}, shiftCool = key => key) {
    const taskKey = key => key.replace(/^(cong|cov):(\d+)$/, (_, kind, z) => kind + ':' + zmap(+z));
    const fixTask = function (t) {
      if (!t) return;
      if (typeof t.zone === 'number') t.zone = zmap(t.zone);
      if (typeof t.coolKey === 'string') t.coolKey = taskKey(t.coolKey);
      (t.anchors || []).forEach(move);
      move(t.spot);
      (t.parts || []).forEach(fixTask);
    };
    for (const it of p.plan?.items || []) {
      move(it);
      if (it.fac?.at) { const point = { x: it.fac.at[0], y: it.fac.at[1] }; move(point); it.fac.at = [point.x, point.y]; }
      fixTask(it.taskSpec);
    }
    const tasks = p.tasks || {};
    for (const list of [tasks.active, tasks.done, tasks.failed, tasks.offers, tasks.adjusted]) (list || []).forEach(fixTask);
    if (tasks.cool) tasks.cool = Object.fromEntries(Object.entries(tasks.cool).map(([key, until]) => [shiftCool(taskKey(key)), until]));
    const corp = p.corp;
    if (corp) {
      for (const t of [].concat(corp.tenders || [], corp.contracts || [], corp.closed || [])) {
        if (!t) continue;
        move(t.area);
        fixTask(t);
      }
      if (corp.cool) corp.cool = Object.fromEntries(Object.entries(corp.cool).map(([key, until]) => [
        key.replace(/^z:(\d+)$/, (_, z) => 'z:' + zmap(+z)), until,
      ]));
    }
    for (const reader of Object.values(p.voices?.follow || {})) for (const post of reader?.posts || []) {
      if (Number.isInteger(post?.at?.zone)) post.at.zone = zmap(post.at.zone);
    }
    for (const r of p.voices?.circle?.threads || []) {
      const a = r?.post?.at;
      if (Number.isInteger(a?.zone)) a.zone = zmap(a.zone);
    }
    const people = p.folks?.list;
    for (const person of Array.isArray(people) ? people : []) {
      if (!person) continue;
      for (const place of [person.home, person.dest, person.kid?.school]) {
        if (!place) continue;
        move(place);
        if (Number.isInteger(place.z)) place.z = zmap(place.z);
      }
    }
  }

  function zoneMigration(m, specs) {
    return function (p, from) {
      const spec = specs.find(entry => entry.from === from);
      if (!spec) throw new Error('不支持从第 ' + from + ' 版迁移');
      const { W, H, ZONE } = m.cfg, oldZone = spec.oldZone, oldWidth = W / oldZone;
      const oldCount = oldWidth * (H / oldZone), width = W / ZONE;
      const zmap = function (z) {
        if (!Number.isInteger(z) || z < 0 || z >= oldCount) return z;
        const x = (z % oldWidth + 0.5) * oldZone, y = (Math.floor(z / oldWidth) + 0.5) * oldZone;
        return Math.floor(y / ZONE) * width + Math.floor(x / ZONE);
      };
      migrateZoneRefs(p, zmap);
      delete p.congRef;
      p.mapUpgrade = { from, to: m.mapVersion, at: [p.clock.y, p.clock.m, p.clock.d], note: spec.note, zoneOnly: true };
      return p;
    };
  }

  CM.mergeMigration = function (mid, spec) {
    const prior = {};
    for (const id in spec.parts) { const ex = spec.parts[id].extent || (id === mid ? MAPS[mid].extent : null); if (ex) prior[id] = CM.extentMigration(ex, spec.parts[id].zone || 4); }
    const KEYS = ['pop', 'jobs', 'bh', 'taken', 'lu', 'street', 'urbanYear'];
    return function (p, from) {
      const m = MAPS[mid], W = m.cfg.W, H = m.cfg.H, N = W * H, NZ = m.cfg.ZONE || 4;
      // 各城的状态：存档本身（当前城市）与双城互联时附带的另一座城市
      const act = p.meta.map || mid, S = {}, ver = {};
      S[act] = p; ver[act] = from;
      const tw = p.twin && p.twin.state;
      if (tw && tw.meta && tw.city && tw.net && spec.parts[tw.meta.map] && tw.meta.map !== act) { S[tw.meta.map] = tw; ver[tw.meta.map] = tw.meta.mapVersion || 1; }
      delete p.twin;
      for (const id in S) {
        const P = spec.parts[id]; if (!P) throw new Error('不支持合并地图「' + id + '」的存档');
        if (ver[id] > P.ver) throw new Error('存档的「' + P.name + '」地图数据为第 ' + ver[id] + ' 版，无法合并');
        if (ver[id] < P.ver) { if (!prior[id]) throw new Error('不支持从「' + P.name + '」第 ' + ver[id] + ' 版迁移'); prior[id](S[id], ver[id]); }
      }
      const ids = Object.keys(spec.parts), baseId = S[spec.base] ? spec.base : act, others = ids.filter(function (id) { return id !== baseId; });
      // 双城互联时另一座城市的状态停在离开它的那个月（切回去才补算）：落后的月数。落后两年以上的，逐格数据按存档年份重新生成、片区按年份开放；
      // 任务期限按落后的月数顺延（与原来切换城市时的补算一致）
      const ymOf = function (s) { return s && s.clock ? s.clock.y * 12 + ((s.clock.m || 1) - 1) : 0; }, lag = {}, stale = {};
      for (const id in S) { lag[id] = Math.max(0, ymOf(p) - ymOf(S[id])); stale[id] = lag[id] > 24; }
      const sh = function (P) { return function (o) { if (o && typeof o.x === 'number' && typeof o.y === 'number') { o.x += P.dx; o.y += P.dy; } if (o && Array.isArray(o.site)) o.site = [o.site[0] + P.dx, o.site[1] + P.dy]; }; };
      const shPts = function (P, pts) { return pts.map(function (q) { return [q[0] + P.dx, q[1] + P.dy]; }); };
      const cellOf = function (P, c) { const i = c % P.oldW, j = (c / P.oldW) | 0, x = i + P.dx, y = j + P.dy; return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x; };
      // 旧小区（4 格）编号 → 新小区（6 格）编号：按旧小区中心所在的新小区
      const zmapOf = function (P) { const oz = P.zone || 4, oZW = P.oldW / oz, nZW = W / NZ; return function (z) { const cx = (z % oZW) * oz + oz / 2 + P.dx, cy = ((z / oZW) | 0) * oz + oz / 2 + P.dy; return U.clamp((cy / NZ) | 0, 0, H / NZ - 1) * nZW + U.clamp((cx / NZ) | 0, 0, nZW - 1); }; };
      // ---- 城市逐格数据 ----
      const place = function (id) {
        const P = spec.parts[id], C = S[id].city, out = {}, cover = new Uint8Array(N);
        for (const k of KEYS) {
          const a = U.unpackTyped(C[k]); if (a.length !== P.oldW * P.oldH) throw new Error('「' + P.name + '」的城市数据尺寸与旧地图不符');
          const b = new a.constructor(N);
          for (let c = 0; c < a.length; c++) { const q = cellOf(P, c); if (q >= 0) b[q] = a[c]; }
          out[k] = U.packTyped(b, C[k].t);
        }
        for (let c = 0; c < P.oldW * P.oldH; c++) { const q = cellOf(P, c); if (q >= 0) cover[q] = 1; }
        let fill = null;
        if (C.fillNew) { const f = U.unpackTyped(C.fillNew); if (f.length === P.oldW * P.oldH) { fill = new Uint8Array(N); for (let c = 0; c < f.length; c++) { const q = cellOf(P, c); if (q >= 0 && f[c]) fill[q] = 1; } } }
        return { cells: out, cover: U.packTyped(cover, 'u8'), fill: fill ? U.packTyped(fill, 'u8') : null };
      };
      const B = place(baseId), C0 = S[baseId].city, city = { seed: C0.seed };
      for (const k of KEYS) city[k] = B.cells[k];
      city.jMerge = { juris: spec.parts[baseId].juris, cover: B.cover, fill: B.fill, regen: ids.filter(function (id) { return S[id] && stale[id]; }).map(function (id) { return spec.parts[id].juris; }),
        parts: others.map(function (id) { const P = spec.parts[id]; if (!S[id] || stale[id]) return { juris: P.juris, cells: null }; const X = place(id); return { juris: P.juris, cells: X.cells, cover: X.cover, fill: X.fill }; }) };
      city.fillYear = p.clock.y; city.fillT = p.clock.y + ((p.clock.m || 1) - 1) / 12;
      // 片区与地标状态按 id 对应（base 城市在前，同名的「外围地区」取 base 的；过期的城市不取，按存档年份判断）
      city.regionIds = []; city.regionOpen = []; city.regionOpenDate = []; city.landmarkIds = []; city.landmarkOn = [];
      for (const id of [baseId].concat(others)) {
        const c = S[id] && !stale[id] && S[id].city; if (!c) continue;
        const P = spec.parts[id];
        (c.regionIds || P.regions || []).forEach(function (rid, k) { if (city.regionIds.indexOf(rid) >= 0) return; city.regionIds.push(rid); city.regionOpen.push((c.regionOpen || [])[k] || 0); city.regionOpenDate.push((c.regionOpenDate || [])[k] || null); });
        (c.landmarkIds || P.landmarks || []).forEach(function (lid, k) { if (city.landmarkIds.indexOf(lid) >= 0) return; city.landmarkIds.push(lid); city.landmarkOn.push((c.landmarkOn || [])[k] || 0); });
      }
      if (C0.lockRule) city.lockRule = C0.lockRule;

      // ---- 线网：坐标平移；另一座城市重新编号后并入 ----
      const pack = {};
      for (const id in S) {
        const P = spec.parts[id], s = S[id], f = sh(P);
        const net = s.net, gone = s.netGone || null;
        for (const k in net.stations) f(net.stations[k]);
        for (const k in net.segments) { const g = net.segments[k]; if (g.pts) g.pts = shPts(P, g.pts); }
        if (gone) { for (const k in gone.stations || {}) f(gone.stations[k]); for (const k in gone.segments || {}) { const g = gone.segments[k]; if (g && g.pts) g.pts = shPts(P, g.pts); } }
        pack[id] = { net: net, gone: gone };
      }
      const A = pack[act].net; let next = A.nextId || 1;
      const remap = {}, actLines = new Set(Object.keys(A.lines || {}));
      for (const id in pack) {
        if (id === act) continue;
        const o = pack[id], map = Object.create(null);
        const add = function (x) { if (typeof x === 'string' && map[x] == null) map[x] = (/^[a-z]/i.test(x) ? x[0] : 'x') + (next++); };
        for (const k of ['stations', 'segments', 'lines', 'links']) for (const x in o.net[k] || {}) add(x);
        if (o.gone) { for (const x in o.gone.stations || {}) add(x); for (const x in o.gone.lines || {}) add(x); for (const x in o.gone.segments || {}) add(x.split('@')[0]); }
        const r = CM.Metro.remapIds(o, x => map[x]);
        for (const k of ['stations', 'segments', 'lines', 'links']) if (r.net[k]) A[k] = Object.assign(A[k] || {}, r.net[k]);
        if (r.gone) { const G = p.netGone || (p.netGone = { stations: {}, segments: {}, lines: {} }); for (const k of ['stations', 'segments', 'lines']) G[k] = Object.assign(G[k] || {}, r.gone[k] || {}); if (r.gone.links) G.links = (G.links || []).concat(r.gone.links); }
        remap[id] = map;
      }
      A.nextId = next;
      // 跨市线路：同一个 xc 的两半接成一条线路（两侧的市界接口并成一个虚拟节点）；只建了一半的，市界接口前的末端轨道去掉
      const xcInfo = { joined: 0, cut: 0 }, lineMap = Object.create(null);
      (function () {
        const by = {};
        for (const lid in A.lines) { const L = A.lines[lid]; if (L.xc) (by[L.xc] = by[L.xc] || []).push(lid); }
        const segsOf = function (lid) { const out = []; for (const sid in A.segments) if (A.segments[sid].line === lid) out.push(sid); return out; };
        for (const xc in by) {
          const lids = by[xc], keep = lids.filter(function (l) { return actLines.has(l); })[0] || lids[0];   // 保留当前城市一侧的线路编号
          const portals = Object.keys(A.stations).filter(function (sid) { return A.stations[sid].xc === xc; });
          if (lids.length >= 2 && portals.length >= 2) {
            for (const lid of lids) {
              if (lid === keep) continue;
              for (const sid of segsOf(lid)) A.segments[sid].line = keep;
              for (const sid in A.stations) { const st = A.stations[sid]; for (const k of ['lv', 'pd']) if (st[k] && st[k][lid] != null) { if (st[k][keep] == null) st[k][keep] = st[k][lid]; delete st[k][lid]; } }
              delete A.lines[lid]; lineMap[lid] = keep;
            }
            const p0 = A.stations[portals[0]]; let sx = 0, sy = 0;
            for (const pid of portals) { sx += A.stations[pid].x; sy += A.stations[pid].y; }
            p0.x = sx / portals.length; p0.y = sy / portals.length;
            for (const pid of portals.slice(1)) { for (const sid in A.segments) { const g = A.segments[sid]; if (g.a === pid) g.a = portals[0]; if (g.b === pid) g.b = portals[0]; } delete A.stations[pid]; }
            for (const sid in A.segments) { const g = A.segments[sid]; if (g.a === g.b) delete A.segments[sid]; }
            xcInfo.joined++;
          } else {
            // 只有一半：从市界接口往回剪掉虚拟节点之间的末端轨道
            for (;;) {
              const deg = new Map(); for (const sid in A.segments) { const g = A.segments[sid]; if (lids.indexOf(g.line) < 0) continue; deg.set(g.a, (deg.get(g.a) || 0) + 1); deg.set(g.b, (deg.get(g.b) || 0) + 1); }
              let cut = null;
              for (const sid in A.segments) { const g = A.segments[sid]; if (lids.indexOf(g.line) < 0) continue; for (const e of [g.a, g.b]) { const st = A.stations[e]; if (st && st.v && deg.get(e) === 1) cut = sid; } if (cut) break; }
              if (!cut) break;
              delete A.segments[cut]; xcInfo.cut++;
            }
            // 剪完一段轨道都不剩的（只画到市界、还没有车站的一半）：线路去掉，配属的列车回车辆段
            for (const lid of lids) { let any = false; for (const sid in A.segments) if (A.segments[sid].line === lid) { any = true; break; } if (!any && A.lines[lid]) { delete A.lines[lid]; lineMap[lid] = null; } }
          }
          for (const lid of lids) if (A.lines[lid]) delete A.lines[lid].xc;
        }
        for (const sid in A.stations) { const st = A.stations[sid]; if (st.xc) delete st.xc; }
        // 不再连着任何区段的虚拟节点去掉
        const used = new Set(); for (const sid in A.segments) { used.add(A.segments[sid].a); used.add(A.segments[sid].b); }
        for (const sid in A.stations) if (A.stations[sid].v && !used.has(sid)) delete A.stations[sid];
      })();
      p.net = A;
      // ---- 经营：资金、债券与另一座城市待结算的款项合并到同一个账户 ----
      const E = p.econ;
      delete E.cityAccounts;
      for (const id in S) {
        const s = S[id], B2 = s.econ; if (!B2) continue;
        if (id === act && !(s.twinFinance || []).length) continue;
        let funds = id === act ? 0 : (B2.funds || 0), cap = B2.capex || 0;
        for (const f of s.twinFinance || []) {
          if (f.build) { const use = Math.min(f.total || 0, Math.max(0, cap)); cap -= use; funds -= (f.total || 0) - use; }
          else if (f.fare > 0) funds += f.fare;
        }
        E.funds = (E.funds || 0) + funds;
        if (id === act) { E.capex = cap; continue; } E.capex = (E.capex || 0) + Math.max(0, cap); E.built = (E.built || 0) + (B2.built || 0);
        let seq = E.bondSeq || 1; E.bonds = E.bonds || [];
        for (const b of B2.bonds || []) E.bonds.push(Object.assign({}, b, { id: 'B' + (seq++) }));
        E.bondSeq = seq;
        E.bondIssued = E.bondIssued || {}; for (const y in B2.bondIssued || {}) { const a = E.bondIssued[y] || (E.bondIssued[y] = { local: 0, ct: 0 }), b = B2.bondIssued[y] || {}; a.local = (a.local || 0) + (b.local || 0); a.ct = (a.ct || 0) + (b.ct || 0); }
        E.overdue = (E.overdue || 0) + (B2.overdue || 0);
        if (B2.overdueParts) { E.overdueParts = E.overdueParts || {}; for (const k in B2.overdueParts) E.overdueParts[k] = (E.overdueParts[k] || 0) + (B2.overdueParts[k] || 0); }
        E.mods = (E.mods || []).concat(B2.mods || []);
      }
      delete p.twinFinance; delete p.twinXc; delete p.twinDraft;
      // ---- 待执行的拆迁（双城互联时由另一座城市确认、到这座城市才执行的），格号换算到新格网 ----
      const dem = [];
      for (const id in S) for (const dm of S[id].twinDemolish || []) { const q = dm && typeof dm.c === 'number' ? cellOf(spec.parts[id], dm.c) : -1; if (q >= 0) dem.push({ c: q, frac: dm.frac }); }
      delete p.twinDemolish; if (dem.length) p.pendDemolish = dem;
      // ---- 任务、车队、纪事、提前布局与收藏 ----
      const fixState = function (id, s) {
        const P = spec.parts[id], f = sh(P), zmap = zmapOf(P), T = s.tasks || {};
        // 全市覆盖任务（含复合任务的覆盖项）合图后只统计原来这座城市的人口（economy.js Tasks.jurisCoverage）
        const coverageSide = function (t) {
          if (!t) return;
          if (t.type === 'coverage' && !t.juris) t.juris = P.juris || t.account;
          (t.parts || []).forEach(coverageSide);
        };
        for (const list of [T.active, T.done, T.failed, T.offers, T.adjusted]) (list || []).forEach(coverageSide);
        if (lag[id] > 0) for (const t of T.active || []) if (t && t.deadline) { const k = t.deadline[0] * 12 + t.deadline[1] - 1 + lag[id]; t.deadline = [Math.floor(k / 12), k % 12 + 1]; }
        const shiftCool = function (key) { return key.replace(/^at:(-?[\d.]+),(-?[\d.]+)$/, (_, x, y) => 'at:' + (+x + P.dx).toFixed(1) + ',' + (+y + P.dy).toFixed(1)); };
        migrateZoneRefs(s, zmap, f, shiftCool);
        const ir = s.impactReport; if (ir) for (const k of ['stations', 'hot', 'roads', 'roadsWorse']) for (const o of ir[k] || []) f(o);
        if (s.digs) s.digs = Object.fromEntries(Object.entries(s.digs).map(([k,v]) => [cellOf(P, +k), v]).filter(([k]) => k >= 0));
        for (const find of s.finds || []) { find.x += P.dx; find.yy += P.dy; }
        // 已触发的纪事与里程碑：按标题对应到新图的序号（新图里没有的不再保留）
        const evs = (m.data.events || []), idx = function (k) { const e = (P.events || [])[+k]; if (!e) return -1; return evs.findIndex(function (x) { return x.y === e[0] && (x.m || 1) === e[1] && x.title === e[2]; }); };
        const fe = {}; for (const k in s.firedEvents || {}) { const j = idx(k); if (j >= 0) fe[j] = s.firedEvents[k]; } s.firedEvents = fe;
        if (s.milestones) {
          const evId = function (x) { return typeof x === 'string' ? x.replace(/^ev-(\d+)$/, function (s0, k) { const j = idx(k); return j >= 0 ? 'ev-' + j : s0 + '-' + id; }) : x; };
          if (s.milestones.done) s.milestones.done = Object.fromEntries(Object.entries(s.milestones.done).map(function (e) { return [evId(e[0]), e[1]]; }));
          for (const en of s.milestones.list || []) en.id = evId(en.id);
        }
      };
      for (const id in S) fixState(id, S[id]);
      const trails = [];
      for (const id in S) {
        if (id === act) continue;
        const s = S[id], map = remap[id], lm = function (x) { const y = map[x] || x; return y in lineMap ? lineMap[y] : y; };   // null：线路已去掉
        const R = o => CM.Metro.remapIds(o, x => map[x] == null ? null : lm(x) || map[x]);
        // 任务：另一座城市的任务接在后面（引用的车站、线路改用新编号；与城市新项目挂钩的任务不保留）
        const T = p.tasks, T2 = s.tasks || {};
        const keep = function (t) { return !!t; };
        const have = new Set([].concat(T.active || [], T.done || [], T.failed || [], T.offers || []).map(function (t) { return t && t.id; }));
        let ts = (T.seq || 1);
        const pick = function (list) { return R((list || []).filter(keep)).map(function (t) { if (have.has(t.id)) t.id = t.id + '-' + id + (ts++); return t; }); };
        T.active = (T.active || []).concat(pick(T2.active)); T.done = (T.done || []).concat(pick(T2.done)); T.failed = (T.failed || []).concat(pick(T2.failed)); T.offers = (T.offers || []).concat(pick(T2.offers));
        T.seq = Math.max(ts, T2.seq || 1); T.nextDyn = Math.max(T.nextDyn || 0, T2.nextDyn || 0);
        T.issued = Object.assign({}, T2.issued || {}, T.issued || {}); T.cool = Object.assign({}, T2.cool || {}, T.cool || {}); T.adjusted = (T.adjusted || []).concat(T2.adjusted || []);
        if (T2.startYM != null) T.startYM = Math.min(T.startYM != null ? T.startYM : T2.startYM, T2.startYM);
        // 车队：列车配属的线路改用新编号（接成一条的跨市线路归到保留的一半）
        if (s.fleet && Array.isArray(s.fleet.trains)) {
          const F = p.fleet || (p.fleet = { v: 1, ver: 1, seq: 1, trains: [], ops: {}, note: {}, autoAlloc: true });
          for (const t of s.fleet.trains) F.trains.push(Object.assign({}, t, { id: 'T' + (F.seq++), line: t.line ? lm(t.line) : null, svc: null }));
          for (const lid in s.fleet.ops || {}) { const k = lm(lid); if (!F.ops[k]) F.ops[k] = s.fleet.ops[lid]; }
          F.ver = (F.ver || 1) + 1;
        }
        // 纪事、提前布局、收藏
        p.firedEvents = Object.assign({}, s.firedEvents || {}, p.firedEvents || {});
        if (s.milestones && s.milestones.done) {
          p.milestones = p.milestones || { done: {}, list: [] };
          const seen = new Set((p.milestones.list || []).map(e => e.id));
          p.milestones.list = (p.milestones.list || []).concat((s.milestones.list || []).filter(e => !seen.has(e.id)));
          p.milestones.done = Object.assign({}, s.milestones.done, p.milestones.done || {});
        }
        if (s.events) { const known = new Set((p.events || []).map(e => [e.y,e.m,e.title].join('|'))); p.events = (p.events || []).concat(s.events.filter(e => !known.has([e.y,e.m,e.title].join('|')))); }
        if (s.foresight) p.foresight = Object.assign({}, s.foresight, p.foresight || {});
        if (s.favs) {
          const fv = p.favs || (p.favs = { stations: [], lines: [], names: {} });
          fv.stations = (fv.stations || []).concat(R(s.favs.stations || []));
          fv.lines = (fv.lines || []).concat((s.favs.lines || []).map(lm).filter(Boolean));
          const names = Object.fromEntries(Object.entries(s.favs.names || {}).map(([x, name]) => [lm(x) || map[x] || x, name]));
          fv.names = Object.assign(names, fv.names || {});
        }
        if (s.unlockAll) p.unlockAll = true;
        trails.push(spec.parts[id].name);
      }
      // 跨市线路接成一条后，当前城市一侧的车队、收藏也改指保留的一半
      if (Object.keys(lineMap).length) {
        if (p.fleet) for (const t of p.fleet.trains || []) if (t.line && t.line in lineMap) { t.line = lineMap[t.line]; t.svc = null; }
        if (p.favs && p.favs.lines) p.favs.lines = p.favs.lines.map(function (l) { return l in lineMap ? lineMap[l] : l; }).filter(Boolean);
        if (p.fleet && p.fleet.ops) for (const lid in lineMap) delete p.fleet.ops[lid];
      }
      // ---- 其余：平移以外不能换算的记录作废，载入时重新建立 ----
      delete p.congRef; delete p.eraBase; delete p.startBase; delete p.bgBase;
      if (p.macro) { const ar = p.macro.areaRebase; if (ar && ar.oldBox) { const P = spec.parts[act]; ar.oldBox[0] += P.dx; ar.oldBox[1] += P.dy; } else if (spec.parts[act].juris) p.macro.areaRebase = { from: from, juris: spec.parts[act].juris }; }
      p.city = city;
      p.meta.map = mid;
      const prevNote = p.mapUpgrade ? p.mapUpgrade.note : '';
      const what = act === 'gf' ? '网页版早期连续地图的存档已迁入新地图' : trails.length ? '原' + spec.parts[act].name + '与' + trails.join('、') + '两座城市的存档合成一份' : '原' + spec.parts[act].name + '的存档并入新地图，' + others.map(function (id) { return spec.parts[id].name; }).join('、') + '按 ' + p.clock.y + ' 年的城市状态生成';
      p.mapUpgrade = { from: from, to: m.mapVersion, merge: true, at: [p.clock.y, p.clock.m, p.clock.d], xc: xcInfo,
        note: (prevNote ? prevNote + '；' : '') + spec.note + '：' + what + (xcInfo.joined ? '，' + xcInfo.joined + ' 条跨市线路接成一条' : '') };
      return p;
    };
  };
  // 网页旧连续图与旧佛山图仅用于读档。新游戏统一使用广州—佛山的第 5 版地图。
  CM.mapIdOf = id => id === 'fs' || id === 'gf' ? 'gz' : id || 'gz';
  MAPS.gz.merge.parts.gf = { dx: -2, dy: -4, oldW: 260, oldH: 304, ver: 1, name: '广佛旧版连续地图' };
  Object.assign(MAPS.gz.merge.parts.gz, {
    regions: ["bys","hls","airport","oldcity","cbd","tianhe_w","sanyuanli","fangcun","haizhu_n","huangpu","changzhou","kaifaqu","tianhe_e","haizhu_s","tianhe_n","baiyun_n","baiyun_w","tonghe","panyu_n","pazhou","guanzhou","longdong","tianhe_ne","unicity","luogang","foshan","panyu_e","newair","huadu","huadong","renhe","zskc","yonghe","zengcheng","dongguan","nansha","dongchong","huadu_w","zhongshan","jiangmen"], landmarks: ["zsjnt","zhl","cjc","gxs","lrs","hss","wxg","sssx","sm","nyw","njs","lsly","hhg","yxst","hpjx","sysu","scut","jnu","thty","gzzhan","gzdz","tcity","citic","xhyyt","gdmsg","pzhz","bycc","gzt","ifc","opera","gdmus","gzlib","ctf","gznz"],
    events: [[1990,1,"1990 年的广州"],[1993,1,"珠江新城开始开发"],[1993,6,"珠江隧道通车"],[1996,1,"广州东站建成"],[1997,1,"广园快速路通车；中信广场落成"],[1999,1,"华南快速干线通车"],[2000,1,"番禺撤市设区；内环路通车"],[2003,1,"琶洲会展中心启用"],[2004,8,"新白云机场启用，旧机场关闭"],[2010,11,"广州亚运会；广州塔、西塔与广州大剧院落成"],[2021,1,"进入模拟发展阶段"],[2010,1,"广州南站启用"],[2000,5,"花都撤市设区"],[2010,6,"中新广州知识城起步区奠基"],[2014,2,"增城撤市设区"],[2018,4,"白云机场 T2 航站楼启用"],[2025,10,"白云机场 T3 航站楼与第五跑道投运"],[2004,7,"广州获得 2010 年亚运会主办权"],[2013,6,"广钢白鹤洞基地停产"],[2012,7,"广州实行中小客车指标调控"]],
  });
  Object.assign(MAPS.gz.merge.parts.fs, {
    regions: ["xiqiao_s","xincheng","qiandenghu","zumiao","shiwan","zhangcha","guicheng","daliang","ronggui","beijiao","dali","lecong","nanzhuang","chencun","lunjiao","longjiang","leliu","lishui","shishan","jiujiang","xiqiao","xingtan","sanshui_e","sanshui","guangzhou","outside"], landmarks: ["fs_zumiao","fs_nfgz","fs_liangyuan","fs_lotus","fs_qinghui","fs_tanzhou","fs_midea","fs_guanyin","fs_station","fs_west","fs_shunde"],
    events: [[1990,1,"1990 年的佛山"],[1992,3,"顺德撤县设市"],[1992,9,"南海撤县设市"],[2002,12,"佛山行政区划调整"],[2003,6,"东平新城开始建设"],[2006,10,"世纪莲体育中心落成"],[2009,3,"广佛同城化"],[2010,11,"史实背景：广佛线首通段开通"],[2011,1,"广珠城际铁路通车"],[2016,10,"潭洲国际会展中心启用"],[2017,12,"佛山西站启用"],[2018,12,"史实背景：广佛线全线贯通"],[2020,1,"新冠肺炎疫情"],[2021,1,"进入模拟发展阶段"],[2021,12,"史实背景：佛山地铁 2 号线一期开通"],[2022,12,"史实背景：佛山地铁 3 号线首通段开通"],[1992,6,"容桂家电集群兴起"],[1993,11,"美的电器上市，北滘家电集群壮大"],[1993,1,"南庄建筑陶瓷集群兴起"],[1995,1,"大沥铝型材集群扩张"],[1995,6,"乐从家具市场成片"],[1996,1,"张槎针织集群兴起"],[1997,1,"龙江家具制造集群"],[2004,6,"狮山汽车零部件集群起步"],[2008,1,"南庄陶瓷企业开始关停外迁"],[2012,1,"南庄转向生态与总部经济"]],
  });
  Object.assign(MAPS.gz.merge.parts.gf, {
    regions: ["xiqiao_s","xincheng","qiandenghu","zumiao","shiwan","zhangcha","guicheng","daliang","ronggui","beijiao","dali","lecong","nanzhuang","chencun","lunjiao","longjiang","leliu","lishui","shishan","jiujiang","xiqiao","xingtan","sanshui_e","sanshui","outside","bys","hls","airport","oldcity","cbd","tianhe_w","sanyuanli","fangcun","haizhu_n","huangpu","changzhou","kaifaqu","tianhe_e","haizhu_s","tianhe_n","baiyun_n","baiyun_w","tonghe","panyu_n","pazhou","guanzhou","longdong","tianhe_ne","unicity","luogang","panyu_e","newair","huadu","huadong","renhe","zskc","yonghe","zengcheng","dongguan","nansha","dongchong","huadu_w","zhongshan","jiangmen"], landmarks: ["zsjnt","zhl","cjc","gxs","lrs","hss","wxg","sssx","sm","nyw","njs","lsly","hhg","yxst","hpjx","sysu","scut","jnu","thty","gzzhan","gzdz","tcity","citic","xhyyt","gdmsg","pzhz","bycc","gzt","ifc","opera","gdmus","gzlib","ctf","gznz","fs_zumiao","fs_nfgz","fs_liangyuan","fs_lotus","fs_qinghui","fs_tanzhou","fs_midea","fs_guanyin","fs_station","fs_west","fs_shunde"],
    events: [[1990,1,"1990 年的广州"],[1990,1,"1990 年的佛山"],[1992,3,"顺德撤县设市"],[1992,9,"南海撤县设市"],[1993,1,"珠江新城开始开发"],[1993,6,"珠江隧道通车"],[1996,1,"广州东站建成"],[1997,1,"广园快速路通车；中信广场落成"],[1999,1,"华南快速干线通车"],[2000,1,"番禺撤市设区；内环路通车"],[2000,5,"花都撤市设区"],[2002,12,"佛山行政区划调整"],[2003,1,"琶洲会展中心启用"],[2003,6,"东平新城开始建设"],[2004,8,"新白云机场启用，旧机场关闭"],[2006,10,"世纪莲体育中心落成"],[2009,3,"广佛同城化"],[2010,1,"广州南站启用"],[2010,6,"中新广州知识城起步区奠基"],[2010,11,"广州亚运会；广州塔、西塔与广州大剧院落成"],[2010,11,"史实背景：广佛线首通段开通"],[2011,1,"广珠城际铁路通车"],[2014,2,"增城撤市设区"],[2016,10,"潭洲国际会展中心启用"],[2017,12,"佛山西站启用"],[2018,4,"白云机场 T2 航站楼启用"],[2018,12,"史实背景：广佛线全线贯通"],[2020,1,"新冠肺炎疫情"],[2021,1,"进入模拟发展阶段"],[2021,1,"进入模拟发展阶段"],[2021,12,"史实背景：佛山地铁 2 号线一期开通"],[2022,12,"史实背景：佛山地铁 3 号线首通段开通"],[2025,10,"白云机场 T3 航站楼与第五跑道投运"],[2004,7,"广州获得 2010 年亚运会主办权"],[2013,6,"广钢白鹤洞基地停产"],[2012,7,"广州实行中小客车指标调控"],[1992,6,"容桂家电集群兴起"],[1993,11,"美的电器上市，北滘家电集群壮大"],[1993,1,"南庄建筑陶瓷集群兴起"],[1995,1,"大沥铝型材集群扩张"],[1995,6,"乐从家具市场成片"],[1996,1,"张槎针织集群兴起"],[1997,1,"龙江家具制造集群"],[2004,6,"狮山汽车零部件集群起步"],[2008,1,"南庄陶瓷企业开始关停外迁"],[2012,1,"南庄转向生态与总部经济"]],
  });
  MAPS.gz.merge.parts.gz.extent = MAPS.gz.extent;
  delete MAPS.gz.extent;
  const { gf: legacyContinuous, ...legacyCities } = MAPS.gz.merge.parts;
  const migrateCities = CM.mergeMigration('gz', { ...MAPS.gz.merge, parts: legacyCities });
  const migrateContinuous = CM.mergeMigration('gz', { ...MAPS.gz.merge, base: 'gf', parts: { gf: legacyContinuous } });
  for (const step of MAPS.gz.postMerge) {
    step.oldRegionIds = MAPS.gz.data.regions.map(r => r.id).filter(id => !step.newRegionIds.includes(id));
    step.oldLandmarkIds = MAPS.gz.data.landmarks.map(l => l.id);
  }
  const expandGuangfo = CM.extentMigration(MAPS.gz.postMerge, MAPS.gz.cfg.ZONE);
  MAPS.gz.migrate = (payload, from) => payload.meta.map === 'gf' ? migrateContinuous(payload, from)
    : payload.meta.map === 'fs' || from <= MAPS.gz.merge.from ? migrateCities(payload, from) : expandGuangfo(payload, from);
  // 声明了范围扩展（extent）的地图：旧版本存档按扩展规格迁移
  for (const m of Object.values(MAPS)) if (m.extent && !m.migrate) {
    const initialZone = [].concat(m.extent).find(step => step.oldZone)?.oldZone || m.cfg.ZONE;
    m.migrate = CM.extentMigration(m.extent, initialZone);
  }
  for (const m of Object.values(MAPS)) if (m.zoneChange && !m.migrate) m.migrate = zoneMigration(m, m.zoneChange);
  // 杭州、武汉：第 2→3 版只调整了展示（格网、区域编号与玩家线网不变），第 2 版存档按第 3 版继续迁移；
  // v2.2 起第 3→4 版向外扩大（萧山机场、天河机场，见各自的 extent）
  for (const id of ['hz','wh']) {
    const mp=MAPS[id],steps=mp.migrate;
    mp.migrate=function(payload,from){
      if(from<1||from>=mp.mapVersion)throw new Error('不支持的地图数据版本');
      return steps(payload,from===2?3:from);
    };
  }
  CM.MAPS = MAPS;
  // 选择列表由易到难；同难度保留既有城市顺序，新地图按登记顺序接在同档末尾。
  const mapOrder = ['tutorial', 'gz', 'hz', 'hk', 'tp', 'tk'];
  for (const id of Object.keys(MAPS)) if (mapOrder.indexOf(id) < 0) mapOrder.push(id);
  const mapRank = new Map(mapOrder.map(function (id, i) { return [id, i]; }));
  CM.MAP_ORDER = mapOrder.filter(function (id) { return MAPS[id]; }).sort(function (a, b) {
    return (MAPS[a].difficulty || 2) - (MAPS[b].difficulty || 2) || mapRank.get(a) - mapRank.get(b);
  });
  CM.MAP_LIST = CM.MAP_ORDER.slice();
  CM.mapDisplayName = id => MAPS[CM.mapIdOf(id)]?.name || id;
  // ---------------- 地理数据按需载入（v2.7.1 内存） ----------------
  // 主菜单与选城只使用轻量索引和预制图。进入游戏时将几何补回原对象，保留已修正的地名与投影。
  const GEO_HEAVY = ['water', 'roads', 'streets', 'initialBlocks', 'rail', 'parks', 'reserves', 'woods', 'admin'], geoLoads = {}, geoHold = {};
  const GEO_LOAD_TIMEOUT = 60000;
  const isHttp = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
  let geoRetrySerial = 0;
  // 正常请求按资源内容使用固定地址。失败后请求新地址，避免反复命中旧缓存。
  CM.geoAssetPath = function (geo, retry) {
    if (!isHttp) return geo.file;
    const params = new URLSearchParams();
    if (geo.integrity) params.set('v', geo.integrity.slice('sha256-'.length));
    if (retry) params.set('retry', Date.now().toString(36) + '-' + (++geoRetrySerial).toString(36));
    const query = params.toString();
    return query ? geo.file + '?' + query : geo.file;
  };
  CM.geoReady = function (id) { const m = MAPS[id]; return !!(m && m.geo && (!m.geo.file || m.geo.water)); };
  // 地图缓存与玩家档案分开，按产品和内容指纹隔离。缓存不可用时仍可走原来的带校验脚本。
  const geoURLs = new Map();
  const cacheName = 'city-metro-geo-v1-' + CFG.saves.prefix;
  const canCache = isHttp && typeof fetch === 'function' && !!globalThis.crypto?.subtle &&
    typeof AbortController === 'function' && typeof URL.createObjectURL === 'function';
  const maxCached = 4;
  let warm = null;

  async function optionalCache(work) {
    let timer;
    try {
      return await Promise.race([work(), new Promise(resolve => { timer = setTimeout(() => resolve(null), 1500); })]);
    } catch (_) { return null; }
    finally { clearTimeout(timer); }
  }
  async function remember(cache, url, blob) {
    try {
      await cache.put(url, new Response(blob));
      const keys = await cache.keys();
      const target = new URL(url, location.href);
      const obsolete = keys.filter(k => new URL(k.url).pathname === target.pathname && k.url !== target.href);
      const current = keys.filter(k => !obsolete.includes(k));
      await Promise.all(obsolete.concat(current.slice(0, -maxCached)).map(k => cache.delete(k)));
    } catch (_) { /* 低空间、隐私模式或 WebView 限制不会影响读档 */ }
  }
  async function verified(bytes, geo) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return 'sha256-' + btoa(String.fromCharCode(...hash)) === geo.integrity;
  }
  async function downloadGeo(geo, signal, idle) {
    const url = CM.geoAssetPath(geo);
    const cache = await optionalCache(() => caches.open(cacheName));
    if (cache) {
      try {
        const hit = await optionalCache(() => cache.match(url));
        if (hit) {
          const blob = await hit.blob();
          if (await verified(await blob.arrayBuffer(), geo)) return blob;
          await optionalCache(() => cache.delete(url));
        }
      } catch (_) { /* 缓存读取失败时直接联网 */ }
    }
    const response = await fetch(url, { signal, cache: 'force-cache', priority: idle ? 'low' : 'auto' });
    if (!response.ok) throw Error(String(response.status));
    // 下载的字节直接校验，避免 Blob 回读整张地图。
    const bytes = await response.arrayBuffer();
    if (!await verified(bytes, geo)) throw Error('地图校验失败');
    const blob = new Blob([bytes], { type: 'text/javascript' });
    if (cache) {
      const saved = remember(cache, url, blob);
      if (idle) await optionalCache(() => saved);
    }
    return blob;
  }
  // 空闲时最多预取最近存档的一座城市。预取只保存已校验的字节，不执行脚本或启动地块线程。
  CM.prewarmLastMap = function () {
    const net = navigator.connection;
    if (!canCache || document.hidden || navigator.onLine === false || net?.saveData ||
        net?.type === 'cellular' || /^(slow-2g|2g|3g)$/.test(net?.effectiveType) ||
        CM.game || CM.isLoading() || !document.querySelector('.start-menu')) return;
    const last = CM.Save.list()[0];
    const id = last && CM.mapIdOf(last.map);
    const geo = MAPS[id]?.geo;
    if (!geo?.file || geoLoads[id] || CM.geoReady(id) || warm) return;
    const controller = new AbortController();
    const job = warm = { id, controller };
    const timer = setTimeout(() => controller.abort(), 12000);
    job.data = downloadGeo(geo, controller.signal, true).catch(() => null).finally(() => {
      clearTimeout(timer);
      if (warm === job) warm = null;
    });
  };
  CM.geoWorkerPath = function (geo) {
    return geoURLs.get(geo) || CM.geoAssetPath(geo).split('/').pop();
  };
  async function cachedGeo(m) {
    if (!canCache || !m.geo.integrity) return requestGeo(m, false);
    const geo = m.geo;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GEO_LOAD_TIMEOUT);
    try {
      const blob = (warm?.id === m.id && await warm.data) || await downloadGeo(geo, controller.signal, false);
      const url = URL.createObjectURL(blob);
      const full = await requestGeo(m, false, url);
      if (full) { geoURLs.set(geo, url); return full; }
      URL.revokeObjectURL(url);
      // 仅允许同源脚本的宿主仍使用原始资源地址。
      return requestGeo(m, false);
    } catch (_) {
      return null;
    } finally { clearTimeout(timer); }
  }
  function requestGeo(m, retry, url) {
    const stub = m.geo;
    return new Promise(function (resolve) {
      const script = document.createElement('script');
      let settled = false;
      const finish = function (full) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        script.remove();
        resolve(full);
      };
      const timer = setTimeout(function () { finish(null); }, GEO_LOAD_TIMEOUT);
      script.onload = function () {
        const full = CM.GEOS[m.id];
        CM.GEOS[m.id] = stub;   // 超时后的迟到脚本也只恢复原引用，不能替换当前数据。
        const valid = full !== stub && Array.isArray(full?.water) && Array.isArray(full.roads) &&
          (!stub.count || (full.water.length === stub.count.water && full.roads.length === stub.count.roads));
        finish(valid ? full : null);
      };
      script.onerror = function () { finish(null); };
      if (isHttp && stub.integrity) script.integrity = stub.integrity;
      script.src = url || CM.geoAssetPath(stub, retry);
      document.head.appendChild(script);
    });
  }
  CM.loadGeo = function (id) {
    const m = MAPS[id];
    if (warm && warm.id !== id) warm.controller.abort();
    if (m) CM.MapTiles?.load(m);
    if (!m || CM.geoReady(id)) return Promise.resolve(m || null);
    if (!geoLoads[id]) geoLoads[id] = (async function () {
      let full = await cachedGeo(m);
      if (!full) {
        await new Promise(function (resolve) { setTimeout(resolve, 400); });
        full = await requestGeo(m, true);
      }
      if (!full) {
        const error = new Error('地图数据载入失败：' + (m.data.city || id));
        error.code = 'GEO_LOAD'; error.file = m.geo.file;
        throw error;
      }
      for (const key of GEO_HEAVY) m.geo[key] = full[key];
      return m;
    })().finally(function () { delete geoLoads[id]; });
    return geoLoads[id];
  };
  // 载入期间不释放；当前地图与正在进行的进度所在地图始终保留（载入别的存档失败时要切回）
  CM.holdGeo = function (id) {
    geoHold[id] = (geoHold[id] || 0) + 1;
    return CM.loadGeo(id).catch(function (e) { CM.unholdGeo(id); throw e; });
  };
  CM.unholdGeo = function (id) { geoHold[id] = Math.max(0, (geoHold[id] || 0) - 1); CM.releaseGeo(id); };
  CM.releaseGeo = function (id) {
    const m = MAPS[id], G = m && m.geo;
    if (!G || !G.file || id === CM.mapId || geoHold[id] > 0 || CM.game?.mapId === id) return;
    if (geoLoads[id]) return;
    CM.MapTiles?.forget(G);
    const url = geoURLs.get(G);
    if (url) { URL.revokeObjectURL(url); geoURLs.delete(G); }
    for (const k of GEO_HEAVY) delete G[k];
    if (CM.Geo && CM.Geo.forget) CM.Geo.forget(G);   // 已解码的几何同样释放
  };
  // 进入新进度、回到主菜单时释放其余地图（main.js）
  CM.releaseGeos = function () { for (const id in MAPS) CM.releaseGeo(id); };
  CM.mapId = null;
  CM.useMenuMap = function () {
    CM.mapId = null;
    CM.GEO = null;
    CM.Geo.detach();
    setMapData(MAPS.gz);
    CM.Metro?.clearCaches?.();
  };
  function setMapData(m) {
    for (const k of Object.keys(CM.DATA)) delete CM.DATA[k];
    Object.assign(CM.DATA, m.data);
    for (const k of CFG_KEYS) CFG[k] = k === 'START' ? Object.assign({}, m.cfg.START) : m.cfg[k];
  }
  CM.useMap = function (id, preserveMetroCache) {
    const m = MAPS[id] || MAPS.gz;
    if (CM.mapId === m.id && CM.GEO === m.geo) return m;
    if (!CM.geoReady(m.id)) throw new Error('地图数据尚未载入：' + m.name);
    CM.mapId = m.id;
    CM.GEO = m.geo;
    setMapData(m);
    CM.MapTiles?.load(m);
    if (CM.Geo) CM.Geo.init();
    if (!preserveMetroCache && CM.Metro && CM.Metro.clearCaches) CM.Metro.clearCaches();
    return m;
  };
  CM.curMap = function () { return MAPS[CM.mapId] || MAPS.gz; };
  // 货币时期：cfg.money.eras = [{ from: [年, 月], unit, wan, yi, sym, code, div }, …]（div 为每 1 显示单位折合的内部记账单位）。
  // 内部金额（资金、债务、票价、造价、账本）始终使用开局货币记账，不因货币改革改写；显示、票价滑块与图表按当期货币折算
  CM.moneyAt = function (mp, y, m) {
    const base = mp.cfg.money; if (!base || !base.eras) return base;
    let cur = base; const ym = U.ymIndex(y, m || 1);
    for (const e of base.eras) if (ym >= U.ymIndex(e.from[0], e.from[1] || 1)) cur = e;
    if (cur === base) return base;
    return Object.assign({}, base, cur, { eras: base.eras, baseUnit: base.unit });
  };
  CM.applyMoneyEra = function (y, m) {
    const mo = CM.moneyAt(CM.curMap(), y, m), prev = CFG.money;
    CFG.money = mo;
    return !prev || prev.code !== mo.code || (prev.div || 1) !== (mo.div || 1);
  };
  // 票价滑块范围（当前显示货币）：fareRange.scale 时按本城造价指数随年代放大（长时间跨度、物价变化大的地图），再按货币时期折算，步长取整到 1-2-5
  const nice = function (v) { const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
  CM.fareRangeNow = function (g) {
    const R = CFG.fareRange, div = (CFG.money && CFG.money.div) || 1;
    if (!R.scale || !g) return div === 1 ? R : { min: R.min / div, max: R.max / div, step: R.step / div };
    const k = g.econ.costIndex(g.clock.y) / div, step = nice(R.step * k);
    return { min: 0, max: Math.max(step * 4, Math.round(R.max * k / step) * step), step: step };
  };

  // 列表、海报、简报和载入过渡共用预制图，图片损坏也不触发整城下载。
  CM.mapThumb = function (id, theme) {
    return CM.MAP_PREVIEWS?.[id]?.[theme === 'dark' ? 'dark' : 'light'] || null;
  };
  CM.thumbInto = function (img, id, theme) {
    const src = CM.mapThumb(id, theme);
    if (!src) return img;
    img.decoding = 'async';
    img.onerror = function () {
      img.onerror = () => { img.onerror = null; img.style.visibility = 'hidden'; };
      img.src = src + '&retry=1';
    };
    img.src = src;
    return img;
  };
  // 离线模拟测试可预先引入全部城市，在浏览器里没有已载入的真实城市。
  if (CM.geoReady('gz')) CM.useMap('gz');
  else CM.useMenuMap();
})(window.CM);
