'use strict';
// 城市故事按剧本引用原有片区与设施 ID，扩图和重制时由当前地图解析位置。
// 年份只控制履历开放。每章独立，错过一次活动或暂时不建设某处不会卡住后续章节。
(function (CM) {
  const translate = (cn, en) => {
    if (CM.I18N_EN && !CM.I18N_EN[cn]) CM.I18N_EN[cn] = en;
    return cn;
  };
  // 片区间空格表示不同服务区，+ 表示可以选其一。例如 a+b c 的两侧各有车站即可。
  function chapter(from, metric, area, target, title, desc, titleEn, descEn) {
    return { from, metric, area, target, title: translate(title, titleEn), desc: translate(desc, descEn) };
  }
  // 仅新增章节限制首次领取的开局年代。已经发布的章节可跨阶段继续建设。
  const addition = (...args) => ({ ...chapter(...args), extra: true });
  // 附篇沿用原场馆的到访量，不增设虚拟人流。闭幕月份必须在场馆真实有效期内。
  function event(y, m, fac, title, desc, titleEn, descEn) {
    return { ...chapter(y - 1, 'event', fac, 4, title, desc, titleEn, descEn), deadline: [y, m] };
  }
  const book = {
    gz: [
      chapter(1990, 'link', 'oldcity+tianhe_w haizhu_n+fangcun', 2, '珠江两岸的早茶', '河南的街坊过江上班，河北的食客反向寻味。两岸的码头都能换成轨道出行。', 'Morning tea across the Pearl', 'Residents commute north while diners head south. Give both riverbanks a rail alternative to the ferry.'),
      chapter(1993, 'jobs', 'cbd tianhe_w tianhe_e', 14, '天河向东', '体育中心以东，写字楼开始沿街生长。让上班族出了车站就能走进办公区。', 'Tianhe grows east', 'Offices are spreading east of the sports centre. Bring the growing job market within walking distance of rail.'),
      chapter(2004, 'hubs', 'zumiao guicheng qiandenghu shiwan', 2, '陶都与金融街', '禅城老街和南海新商圈各有来客。让乘客在佛山也能换乘，不必全挤向广州。', 'Kilns and commerce', 'Let riders change trains in Foshan’s historic and emerging centres without detouring through Guangzhou.'),
      event(2010, 11, 'gz_aoti', '羊城亚运', '亚运比赛走进奥体中心，赛事散场时也要方便乘车。', 'Asian Games in Guangzhou', 'Help crowds leave the Olympic Sports Centre after the competitions.'),
      addition(2011, 'jobs', 'pazhou luogang', 13, '展馆和实验室', '琶洲的展馆刚开门，科学城的通勤车已经坐满。让更多岗位靠近车站。', 'Exhibitions and laboratories', 'Science City commuters are already on the move when the Pazhou halls open. Bring more jobs within walking distance of a station.'),
    ],
    hz: [
      chapter(2000, 'visit', 'hz_westlake', 4, '湖滨散步', '西湖边的游人和湖滨商圈的顾客都想少走一段拥挤的路。试试从景区外围接驳。', 'A walk by West Lake', 'Shoppers and visitors share the crowded lakeshore. Try serving the lake from its outer streets.'),
      chapter(2001, 'link', 'qjxc+jianggan+chengzhan binjiang+xiaoshan', 2, '钱塘潮起', '江北是老商街，江南是高新区，跨江位置由你来选。', 'Across the Qiantang', 'Connect the northern shopping districts with the growing south bank at a crossing of your choice.'),
      chapter(2011, 'jobs', 'xihuwest weilai', 10, '城西创新走廊', '研发企业进驻城西，让新岗位也有地铁可乘。', 'Innovation in the west', 'Serve the jobs created by research firms in western Hangzhou.'),
      event(2023, 10, 'hz_olympic', '大莲花的夜晚', '杭州亚运会闭幕，接送观众的压力集中到了奥体中心。', 'A night at the Lotus', 'The closing ceremony brings crowds to Hangzhou Olympic Sports Centre.'),
    ],
    hk: [
      chapter(1970, 'link', 'ytm+ssp+klc+kt central+wanchai+eastern', 2, '渡轮以外', '码头上排起长队。往返九龙和港岛的街坊希望多一种过海方式。', 'Beyond the ferry', 'Give Kowloon and Hong Kong Island another way across Victoria Harbour.'),
      chapter(1976, 'homes', 'st tw kwt tm', 10, '新市镇亮灯', '山谷和海边的新屋邨陆续入伙，居民希望步行到站。', 'Lights in the new towns', 'New estates are filling up on the coast and in the valleys. Bring their residents within walking distance of rail.'),
      addition(1990, 'link', 'tko+yl ytm+central+wanchai', 2, '新屋邨的早班', '将军澳和元朗的住户得赶早到尖沙咀或港岛上班。任选一处新市镇接上就业区。', 'An early shift from the estates', 'Give early risers in Tseung Kwan O or Yuen Long a rail connection to the jobs of Tsim Sha Tsui or Hong Kong Island.'),
      chapter(1998, 'visit', 'hk_cklair', 4, '启德最后一班机', '航班迁往赤鱲角，旅客和轮班职工要重新安排沿途接驳。', 'The last flight at Kai Tak', 'Flights have moved to Chek Lap Kok. Travellers and shift workers need new connections.'),
    ],
    tk: [
      chapter(1950, 'hubs', 'core fukutoshin shitamachi', 2, '电车与地下铁', '国铁和私铁送来大批通勤者。让他们在不同街区都能换线。', 'Trains meet the subway', 'Give suburban arrivals a choice of districts to change lines in.'),
      chapter(1968, 'jobs', 'yodobashi fukutoshin', 24, '净水场变副都心', '淀桥净水场的土地迎来高层办公楼。让新宿的岗位靠近车站。', 'From waterworks to towers', 'Offices are rising on the old Yodobashi waterworks. Bring Shinjuku jobs close to rail.'),
      chapter(1990, 'share', 'koto rinkai', 5, '向东京湾出发', '临海副都心逐步开放，湾岸居民的日常出行也需要轨道交通。', 'Out to Tokyo Bay', 'New waterfront districts are opening. Win over residents on their everyday journeys.'),
      event(1964, 10, 'tk_ns', '国立竞技场的秋天', '东京奥运会迎来各地观众，用地铁分担国立竞技场的交通。', 'Autumn at the National Stadium', 'Help Olympic spectators reach the National Stadium by metro.'),
      addition(2005, 'homes', 'core koto rinkai', 16, '住回都心', '都心和湾岸的高层住宅亮起了灯。让回到市区安家的居民就近上车。', 'Moving back to central Tokyo', 'New towers are lighting up downtown and along the bay. Give returning residents a short walk to a station.'),
    ],
    tp: [
      chapter(1990, 'jobs', 'zhongzheng oldtown xinyi', 13, '商圈向东', '老城的商店和信义的写字楼同时招工，新旧商业区都需要车站。', 'Trade moves east', 'Old shops and new Xinyi offices are hiring. Make more jobs accessible by rail.'),
      chapter(1994, 'link', 'oldtown+zhongzheng+daan banqiao+zhongyong+sanchong', 2, '桥头的车阵', '过桥车流排到住家门口，让河两侧的居民坐捷运往来。', 'Queues at the bridges', 'Give residents on both sides of the river an alternative to the bridge traffic.'),
      chapter(1999, 'visit', 'tp_banqiao', 5, '新板特区', '铁路与商办在板桥交会，试着让旅客就近转乘捷运。', 'New Banqiao', 'Trains and offices converge at Banqiao. Help travellers transfer to the metro.'),
      addition(2011, 'homes', 'linkou tamsui sanxia', 9, '新北的新住户', '林口、淡水和三峡迎来一批新住户。让更多家庭在住家附近就能搭上捷运。', 'New homes in New Taipei', 'Households are moving into Linkou, Tamsui and Sanxia. Bring the MRT within walking distance of their homes.'),
    ],
    pa: [
      chapter(1900, 'homes', 'faubourgs nord sud', 9, '街区里的地铁', '工人在城郊之间穿行，住宅街也需要方便进入的地铁。', 'A local Métro', 'Workers travel between neighbourhoods and the outskirts. Bring rail to residential streets.'),
      chapter(1910, 'link', 'centre+grandsbd rivegauche+sud faubourgs+nordind', 3, '塞纳河上的桥', '左岸、右岸和东部工人区各有客流，哪一处换乘由你决定。', 'Bridges on the Seine', 'Link the Left Bank, Right Bank and working districts. Choose where riders will change trains.'),
      chapter(1958, 'jobs', 'defense nordouest', 16, '凯旋门以西', '拉德芳斯接过一部分中心区的办公需求，通勤方向变了。', 'West of the Arc', 'La Défense is taking on office demand from central Paris. Commuters are changing direction.'),
      event(1937, 11, 'pa_expo1937', '塞纳河畔的世博会', '展馆分布在河岸，散场时别让观众都挤向公路。', 'An exposition by the Seine', 'Help exhibition visitors leave the riverbank without crowding the roads.'),
      addition(2000, 'hubs', 'boucle nordind estproche sudproche', 2, '近郊换车', '在塞纳河湾安家、去北郊上班的乘客越来越多。让近郊的车站也能承担换乘。', 'Changing in the suburbs', 'More residents of the Seine loop work in the northern suburbs. Offer them a choice of suburban interchanges.'),
    ],
    wh: [
      chapter(2000, 'link', 'hankou+jiangan+qiaokou wuchang+hongshan+qingshan', 2, '长江两岸', '汉口商埠和武昌高校之间靠桥梁与轮渡往返。让两岸居民有一条能坐地铁走完的路。', 'Two banks of the Yangtze', 'Give the trading districts of Hankou and campuses of Wuchang a rail connection across the river.'),
      chapter(2004, 'hubs', 'hanyang hankou wuchang jiangan hongshan zhuankou', 2, '三镇分流', '汉阳的工厂与住宅区带来了新的换乘客流，让三镇中的几处街区共同承担换乘。', 'Sharing the load', 'New factories and homes in Hanyang add transfer demand. Spread interchange options across the districts.'),
      chapter(2010, 'jobs', 'guanggu', 12, '上班去光谷', '东湖高新区的企业越来越多。绕湖或从地下穿行，都能把车站送到岗位附近。', 'To Optics Valley', 'Employers are arriving in the East Lake technology district. Run around the lake or under it to serve the new jobs.'),
      event(2019, 10, 'wh_sports', '军运会散场', '武汉体育中心迎来军运会观众。加密行车和改善换乘都可能改变他们的选择。', 'After the Military Games', 'Better connections and frequency can draw more Wuhan Sports Centre spectators to rail.'),
    ],
    sh: [
      chapter(1990, 'homes', 'huangpu jingan xuhui changning', 10, '里弄里的第一班车', '浦西的居民每天穿过横街窄巷。让更多人能从家门口步行乘车。', 'First trains in the lanes', 'Bring more Puxi homes within a short walk of a station.'),
      chapter(1993, 'link', 'huangpu+hongkou+xuhui+yangpu lujiazui+pdriver+jinqiao', 2, '浦东的天际线', '陆家嘴和沿江厂区吸引新的工作机会。浦江两岸需要一条通勤通道。', 'Pudong’s new skyline', 'New jobs are drawing workers across the Huangpu. Give commuters a rail crossing.'),
      addition(2000, 'homes', 'dachang xinzhuang beicai', 11, '外环边的新家', '从里弄搬到大场、莘庄或北蔡后，街坊们每天上班要早起一截。让新家也能步行到站。', 'Homes by the Outer Ring', 'Families moving from the lanes to Dachang, Xinzhuang and Beicai face earlier starts. Give them a short walk to the train.'),
      chapter(2013, 'frontier', '', 1, '市界另一边', '嘉定、青浦与苏州方向的往来增多，地铁可以从你选择的市界位置接出去。', 'Across the city line', 'Extend rail towards Suzhou at a point of your choice along the shared boundary.'),
      event(2010, 10, 'sh_expo2010', '浦江世博', '沿江的旧厂房已经让位于世博园。闭幕月，看看有多少游客愿意乘地铁来。', 'Expo on the Huangpu', 'The old industrial waterfront has become an Expo site. See how many visitors arrive by rail in its closing month.'),
    ],
    bj: [
      chapter(1990, 'jobs', 'zgc cbd haidian chaoyang', 12, '环线之外', '接手既有铁路后，新的办公楼和科技企业正在向老城外聚集。', 'Beyond the ring', 'You have inherited a working network. The next wave of offices and technology firms is moving beyond the old city.'),
      chapter(1999, 'share', 'changping wangjing', 4, '北城的早高峰', '回龙观、天通苑和望京迎来新居民，给他们一个开车以外的选择。', 'A northern rush hour', 'Give residents of the new northern neighbourhoods an alternative to driving.'),
      chapter(2015, 'homes', 'tongzhou', 8, '副中心的新家', '副中心建设带来搬迁和安家需求，通州的住宅也需要轨道服务。', 'A home in the new centre', 'As Tongzhou grows into a new centre, more households need rail access.'),
      event(2008, 8, 'bj_nest', '鸟巢之夜', '国家体育场承担奥运会开闭幕式。让观众离开赛场时能坐上地铁。', 'A night at the Nest', 'The National Stadium hosts the Olympic ceremonies. Give its crowds a rail option.'),
    ],
    ld: [
      chapter(1860, 'jobs', 'citylondon westend', 12, '马车堵住了街口', '伦敦城与西区工作的人挤在狭窄街道上，地下还有空间。', 'Carriages at a standstill', 'Workers in the City and West End crowd narrow streets. There is still room below.'),
      chapter(1880, 'homes', 'metroland ealing barnet', 7, '铁路带来的郊居生活', '西北郊的新住户想在花园和工作之间轻松往返。', 'A home in Metro-land', 'Bring rail within walking distance of new homes in the north-western suburbs.'),
      addition(1921, 'link', 'barkingdag+redbridge eastend+citylondon', 2, '搬到东郊以后', '新住宅沿着东郊铺开，老邻居还在东区或伦敦城上班。给他们一条回城的路。', 'Moving out east', 'New homes are spreading east while many residents still work in the East End or the City. Connect the estates to their workplaces.'),
      chapter(1981, 'link', 'citylondon+eastend isledogs+royaldocks+surreydocks+wapping', 2, '码头再生', '仓库逐渐变成办公室，让老码头回到伦敦的通勤网络。', 'Docklands reborn', 'Warehouses are giving way to offices. Reconnect the docks to the commuter network.'),
      event(1951, 8, 'ld_fest', '南岸的英国节', '战后南岸的展览吸引游客，铁路可以分担河畔的压力。', 'Festival on the South Bank', 'Carry visitors to the post-war exhibition by the river.'),
    ],
    sz: [
      chapter(2000, 'jobs', 'luohu huaqiang futian keji', 12, '特区的东西走廊', '罗湖商贸、华强北电子市场和南山科技企业各有上下班高峰。', 'The east–west corridor', 'Markets in Luohu and Huaqiangbei and Nanshan’s technology firms each bring their own rush hour.'),
      chapter(2004, 'homes', 'buji bantian minzhi xinan', 9, '关外安家', '布吉、坂田、民治和新安的住房增长很快，让居民步行就能坐上地铁。', 'Homes beyond the old boundary', 'Housing is growing fast outside the old special zone. Make the train a short walk from home.'),
      chapter(2011, 'visit', 'sz_north', 5, '从深圳北出发', '高铁改变了抵达深圳的方向。让旅客能用地铁完成市内一段。', 'Arriving at Shenzhen North', 'High-speed trains bring arrivals from a new direction. Help them continue across the city by metro.'),
      addition(2015, 'link', 'baoanc+xixiang qianhai+houhai', 2, '湾边的通勤路', '前海与后海的写字楼陆续落成，让从宝安来上班的人坐地铁到海湾。', 'A commute to the bay', 'Offices are opening in Qianhai and Houhai. Give workers in Bao’an a rail connection to the bay.'),
    ],
    sg: [
      chapter(1980, 'homes', 'toapayoh amk queenstown bishan', 10, '组屋楼下', '住宅区的食阁、学校与巴士站已经相连。让居民步行就能进入地铁。', 'Below the housing blocks', 'Bring rail within walking distance of the estates, alongside local schools and bus stops.'),
      chapter(1995, 'hubs', 'jurong_e woodlands tampines bishan', 2, '区域中心', '裕廊、兀兰和淡滨尼承担更多市区功能，让居民能在中心区以外转乘。', 'Regional centres', 'Let riders change trains closer to the new regional centres instead of going downtown.'),
      chapter(2005, 'jobs', 'marina_bay marina_centre cbd', 18, '海湾的新岸线', '滨海湾的填海地转为办公区，新的工作岗位需要通勤线路。', 'A new shore', 'The reclaimed land at Marina Bay is becoming an office district. Serve the new jobs.'),
    ],
    ny: [
      chapter(1900, 'link', 'lowerman+civic+les+eastvillage bkdowntown+bkheights+williamsburg+navyyard', 2, '东河对岸', '轮渡和大桥把布鲁克林带到曼哈顿门前，轨道交通还能走得更远。', 'Across the East River', 'Ferries and bridges link Brooklyn to Manhattan. Carry riders further on rails.'),
      chapter(1913, 'hubs', 'midtown midsouth mideast lowerman harlem', 2, '快慢车之间', '高架与地下铁路穿过曼哈顿，乘客希望在不止一处街区换车。', 'Local meets express', 'Give Manhattan riders a choice of districts to change between services.'),
      addition(1929, 'homes', 'jackson foresthills ozone', 12, '皇后区的公寓门口', '曼哈顿的工地安静了下来，皇后区的住宅街依旧忙碌。让更多住户走出公寓就能去搭车。', 'Outside the Queens walk-ups', 'Construction in Manhattan has gone quiet, but residential streets in Queens are busy. Put more homes within walking distance of rail.'),
      chapter(1980, 'jobs', 'bpc lowerman civic', 20, '下城向水边生长', '炮台公园城的填海工程改变了下城的边界，看看新岸线附近还有多少岗位能步行到站。', 'Downtown reaches the water', 'Battery Park City has changed the waterfront. Serve the growing downtown job market.'),
      event(1965, 10, 'ny_fair64', '法拉盛草原的世界', '世博会最后一个月，让参观者能搭乘地铁抵达展场。', 'The world in Flushing Meadows', 'Bring visitors to the World’s Fair by rail in its closing month.'),
    ],
    sy: [
      chapter(2000, 'link', 'cbd+barangaroo+pyrmont northsydney+neutralbay', 2, '港湾两端', '轮渡、桥梁和隧道各有客流，为北岸和市中心再添一种出行方式。', 'Two sides of the harbour', 'Add a rail alternative to ferries, bridges and tunnels between the North Shore and the city.'),
      chapter(2005, 'jobs', 'parramatta macquarie chatswood', 10, '向西与向北', '帕拉马塔、麦考瑞和查茨伍德吸引上班族，通勤有了新的目的地。', 'West and north', 'Jobs in Parramatta, Macquarie and Chatswood are drawing commuters away from the CBD.'),
      chapter(2015, 'visit', 'sy_barangaroo_f', 5, '旧码头重开', '巴兰加鲁的码头用地转向商办，为滨水办公区安排地铁接驳。', 'A new working waterfront', 'Help workers reach new offices on the former Barangaroo wharves.'),
    ],
    ca: [
      chapter(1980, 'homes', 'shubra sahel sharabiya', 10, '窄巷里的通勤', '北部居民区的街道承受着密集车流，步行可达的车站可以分担压力。', 'Commuting through narrow streets', 'Give densely populated northern neighbourhoods an alternative to crowded streets.'),
      chapter(1985, 'link', 'downtown+garden+abdin+bulaq giza+dokki+mohandessin+agouza', 2, '尼罗河上的灯火', '大学、商店与住家分布在河的两岸，过桥车队越来越长。', 'Lights on the Nile', 'Connect homes, universities and shops on opposite banks of the Nile.'),
      addition(1996, 'homes', 'faisal haram', 11, '金字塔大街的邻里', '费萨尔和哈拉姆的街巷挤满了新住户。让更多邻居能从家步行到站。', 'Neighbours on Pyramid Road', 'The lanes of Faisal and Haram are filling with new residents. Bring their homes within walking distance of rail.'),
      chapter(2008, 'jobs', 'nasr nasr_e', 9, '向沙漠生长', '企业迁往东部的新城区，地铁能否赶上岗位外迁的脚步？', 'Into the desert', 'As employers move east, bring new jobs within reach of rail.'),
    ],
    sp: [
      chapter(1970, 'visit', 'sp_luz_f', 4, '卢斯的列车', '在老火车站下车后，旅客还得穿过拥挤的中心区。', 'Trains at Luz', 'Rail travellers need a way through the crowded centre after arriving at Luz.'),
      chapter(1985, 'jobs', 'paulista faria berrini', 14, '商务轴南移', '新的办公楼沿法里亚利马和贝里尼生长，通勤不再只去老城。', 'Business moves south', 'Serve growing employment along the Faria Lima and Berrini office corridors.'),
      chapter(1995, 'share', 'stamaro campolimpo vandrade', 4, '南城客流', '让南部城区的居民在日常出行中也愿意选择地铁。', 'Riders in the south', 'Win over residents of the southern districts on their daily journeys.'),
      addition(2000, 'link', 'itaquera+tatuape itaim+berrini+pinheiros', 2, '从东区到河畔', '写字楼沿皮涅鲁斯河拔地而起，东区居民的上班路线也在改变。让两边能坐车往来。', 'From the east to the river', 'New offices along the Pinheiros are reshaping commutes. Give the eastern districts a rail connection to the riverfront.'),
    ],
    nj: [
      chapter(2000, 'homes', 'xinjiekou fuzimiao gulou_n', 14, '城墙里的街巷', '老城道路不宽，避开城墙和古迹，为街坊留出步行到站的机会。', 'Within the walls', 'Serve the historic centre’s residents while respecting its walls and monuments.'),
      chapter(2005, 'jobs', 'hexi hexi_cbd hexi_n', 12, '河西新城', '河西的商务楼陆续建成，沿江多了一条上下班的走廊。', 'Hexi rises', 'Reach the new riverside job corridor in Hexi.'),
      chapter(2012, 'link', 'qiaobei+jiangpu+jiangbei_xq xiaguan+gulou_n+hexi_n+hexi', 2, '长江北岸', '桥北和江浦的居民要到江南办事，自选一处跨江。', 'North of the Yangtze', 'Give residents of Qiaobei and Jiangpu a route across the river.'),
      event(2014, 8, 'nj_olympic', '青奥之城', '青奥会在南京举行，观众需要前往河西的奥体中心。', 'Youth Olympic City', 'Bring Youth Olympic spectators to the sports centre in Hexi.'),
    ],
    mi: [
      chapter(1980, 'jobs', 'downtown brickell coralgables', 12, '海湾办公区', '市中心和布里克尔的办公楼吸引车流，靠近岗位的车站能省去找车位的时间。', 'Offices by the bay', 'Serve downtown and Brickell offices so workers can skip the search for parking.'),
      chapter(1985, 'link', 'downtown+brickell southbeach+mbeach', 2, '海滩与大陆', '度假区的游客和酒店员工共用跨海公路，给两侧多一种选择。', 'Mainland to beach', 'Offer visitors and hotel workers an alternative to the causeways.'),
      chapter(1995, 'visit', 'mi_port', 4, '邮轮出港', '开船前的集中抵达给港区带来压力，改善邮轮码头接驳。', 'Before the cruise sails', 'Offer a rail connection for passengers arriving at the cruise terminals.'),
      addition(2002, 'homes', 'brickell downtown doral', 14, '办公楼旁的新公寓', '布里克尔和市中心开始住进更多家庭，多拉也在长大。让公寓住户步行就能到站。', 'Apartments beside the offices', 'Families are moving into Brickell and downtown as Doral grows. Give apartment residents a short walk to rail.'),
    ],
    se: [
      chapter(1970, 'homes', 'jongno junggu seodaemun yongsan', 10, '老城山脚', '钟路到龙山之间，沿山脚生活的街坊需要近在身边的车站。', 'At the foot of the hills', 'Bring stations to the neighbourhoods between Jongno and Yongsan.'),
      chapter(1975, 'link', 'yongsan+seongdong+mapo gangnam+teheran+seocho+yeouido', 2, '汉江南北', '江南的新街区和汝矣岛的办公楼带来新的渡江客流。', 'Across the Han', 'Link older districts with growing employment in Gangnam and Yeouido.'),
      chapter(1990, 'share', 'ilsan bundang', 4, '第一代新城', '一山和盆唐迎来大批住户，改善他们日常出行的轨道选择。', 'The first new towns', 'Attract new households in Ilsan and Bundang to rail.'),
      event(1988, 10, 'se_olympic_f', '蚕室的圣火', '奥运会落幕，主体育场周围的观众需要有序离开。', 'The flame at Jamsil', 'Help spectators disperse as the Olympics close.'),
      addition(2005, 'jobs', 'sangam pangyo', 12, '写字楼里的新邻居', '上岩与板桥开始吸引新企业，让去这两处园区上班的人下车后少走一点。', 'New office neighbours', 'Companies are moving into Sangam and Pangyo. Shorten the walk from the station to work.'),
    ],
    mz: [
      chapter(1990, 'homes', 'macau_n santoantonio se saolazaro', 15, '半岛的窄街', '街道狭窄，短距离也容易堵车。让更多半岛居民能走到车站。', 'Narrow peninsula streets', 'Give peninsula residents a short walk to rail on their crowded streets.'),
      chapter(2000, 'jobs', 'taipa cotai', 12, '路氹的夜班', '填海区陆续开出酒店和娱乐场，大量服务岗位需要接驳。', 'Night shifts in Cotai', 'Bring rail close to jobs at hotels and entertainment venues on reclaimed land.'),
      chapter(2012, 'visit', 'mz_zhstation_f', 4, '拱北换车', '城际列车来到珠海站，口岸周边多了一批换乘旅客。', 'Changing at Gongbei', 'Connect intercity arrivals at Zhuhai Station to the local network.'),
    ],
    ist: [
      chapter(1980, 'jobs', 'tarihi beyoglu sisli', 11, '金角湾的市集', '老城市场和北岸商街生意兴旺，为店员和顾客改善步行接驳。', 'Markets of the Golden Horn', 'Serve workers in the old markets and shopping streets north of the inlet.'),
      chapter(1990, 'share', 'levent maslak besiktas', 4, '北上的电梯', '办公塔楼沿商务轴向北延伸，周边居民的出行也在增加。', 'Towers to the north', 'Win local riders as the office corridor stretches further north.'),
      chapter(2000, 'link', 'tarihi+beyoglu+besiktas+fatih uskudar+kadikoy', 2, '穿越博斯普鲁斯', '海峡两岸的轮渡十分繁忙，给横跨欧亚的乘客多一种选择。', 'Across the Bosphorus', 'Offer a rail alternative to ferries between Europe and Asia.'),
      addition(2014, 'homes', 'basaksehir arnavutkoy', 9, '机场以南的新家', '西北部的新住区正在扩张。让巴沙克谢希尔和阿尔纳武特柯伊的居民步行到站。', 'Homes south of the airport', 'Housing is spreading across the northwest. Bring rail within walking distance of homes in Başakşehir and Arnavutköy.'),
    ],
    la: [
      chapter(1990, 'jobs', 'downtown hollywood centurycity', 12, '片场与写字楼', '从市中心到好莱坞和世纪城，影视从业者散落在多个就业区。', 'Studios and offices', 'Serve film and office jobs spread across downtown, Hollywood and Century City.'),
      chapter(2000, 'share', 'southla watts crenshaw', 4, '南区的一天', '让南部社区的居民在上班、购物和探亲时更愿意坐车。', 'A day in South LA', 'Win over southern neighbourhoods for work, shopping and family trips.'),
      chapter(2010, 'hubs', 'downtown westlake midwil hollywood culver', 2, '高速公路之外', '沿线乘客要去的方向不同，在多个街区安排换乘。', 'Beyond the freeways', 'Offer transfers in several districts for passengers heading in different directions.'),
      event(2028, 8, 'oly28-coliseum-2028', '纪念体育场再聚首', '奥运比赛汇集全城观众，改善纪念体育场周边接驳。', 'Back to the Coliseum', 'Help Olympic crowds reach the Memorial Coliseum.'),
    ],
    rm: [
      chapter(1950, 'homes', 'centro prati parioli', 11, '古迹旁的车站', '老街的上下班需求并不比新区少，在遗迹保护限制下寻找合适的站址。', 'Stations among ruins', 'Bring rail to historic neighbourhoods while respecting the archaeological constraints.'),
      chapter(1960, 'jobs', 'eur ostiense laurentino', 12, '向南的办公楼', 'EUR 的商办功能逐渐完善，老城南面的就业吸引力越来越强。', 'Offices to the south', 'Bring the growing job market around EUR closer to rail.'),
      chapter(1975, 'visit', 'rm_fco', 4, '海风里的航班', '菲乌米奇诺沿海机场成为重要门户，进城的旅客需要可靠接驳。', 'Flights by the sea', 'Offer a rail connection for arrivals at Fiumicino Airport.'),
      event(1960, 9, 'rm_olimpico_f', '台伯河畔的奥运会', '奥林匹克体育场观众集中散场，看看轨道交通能分担多少客流。', 'Games by the Tiber', 'Carry part of the departing crowd at the Olympic Stadium.'),
      addition(2012, 'visit', 'rm_tiburtina_f', 4, '蒂布尔蒂纳的换乘客', '高铁新站迎来长途旅客，帮他们换乘地铁走完在罗马的下一段。', 'Changing at Tiburtina', 'Give passengers stepping off high-speed trains at Tiburtina a metro connection for the rest of their journey.'),
    ],
    tj: [
      chapter(1990, 'jobs', 'heping xiaobailou hexi', 12, '海河边上班', '沿海河的商贸区吸纳了不少就业，方便通勤能让中心区少一些车流。', 'Work along the Hai River', 'Offer rail access to jobs in the riverside commercial districts.'),
      chapter(1995, 'homes', 'tanggu teda dagu', 9, '滨海的生活圈', '港区工人和开发区职工在滨海安家，短途出行同样重要。', 'Living in Binhai', 'Port and development-zone workers are settling in Binhai. Make local trips easier.'),
      chapter(2003, 'link', 'heping+hedong+hexi+hebei tanggu+teda+dagu+yujiapu', 2, '津滨双城', '市区与滨海新区各自发展，给长距离往来的乘客一条铁路选择。', 'Tianjin to Binhai', 'Give passengers a through rail network between the two urban centres.'),
      addition(2017, 'visit', 'tj_library_f', 4, '滨海借书日', '滨海文化中心的读者想带着一摞书坐地铁回家。让图书馆的入口更容易到达。', 'Library day in Binhai', 'Readers leave Binhai Cultural Centre with armfuls of books. Help them reach the metro from the library entrance.'),
    ],
    to: [
      chapter(1950, 'homes', 'midtown northtoronto stclair annex', 11, '央街电车满了', '向南进城的电车经常满载，让沿线居民改乘轨道交通。', 'Crowded Yonge streetcars', 'Bring rail to residents waiting for packed downtown streetcars.'),
      chapter(1960, 'jobs', 'nycentre sccentre downtown', 13, '多中心的城市', '北约克和士嘉堡开始分担市中心的职能，办公室也在搬家。', 'More than one downtown', 'Reach the offices emerging in North York and Scarborough alongside downtown.'),
      addition(1976, 'link', 'agincourt+malvern+ny_east nycentre+sccentre', 2, '向副中心上班', '士嘉堡与北约克的许多家庭在家附近找到了工作。接通住宅区和一处副中心。', 'Working closer to home', 'Families in Scarborough and North York are finding work closer to home. Connect a neighbourhood to one of the emerging centres.'),
      chapter(1990, 'share', 'railwaylands harbourfront liberty', 5, '湖滨重生', '旧铁路用地上盖起新住宅，争取让湖滨居民通勤购物都愿意坐地铁。', 'A new waterfront', 'Win rail passengers among residents of redeveloped rail lands and the harbourfront.'),
      event(2015, 7, 'pa15-rc-2015', '泛美运动会', '比赛期间市中心场馆迎来各地观众，地铁可以分担人流。', 'Pan Am Games', 'Help the downtown venue handle visiting spectators.'),
    ],
    cd: [
      chapter(2000, 'homes', 'jinjiang qingyang wuhou jinniu chenghua', 9, '老街新线路', '茶馆和菜市散布在街巷中，老城区的居民希望方便到站。', 'New lines, old streets', 'Give residents near the old markets and teahouses a short walk to rail.'),
      chapter(2005, 'jobs', 'gaoxin_s jinrongcheng zhonghe', 13, '一路向南', '软件园和金融城吸引年轻人，城南的工作岗位需要新的通勤线路。', 'Heading south', 'Serve software and finance jobs in the south.'),
      chapter(2011, 'hubs', 'core chenghua gaoxin_s jinrongcheng tianfu_core', 2, '城南与老城', '天府新区开建，给各个方向的乘客提供分散的换乘选择。', 'Old city and new south', 'As Tianfu New Area grows, give riders interchange options in multiple districts.'),
      event(2023, 8, 'fisu23-dah-2023', '青春相约东安湖', '大学生运动会来到东安湖，运动场和市区之间多了观众客流。', 'University Games at Dong’an Lake', 'Serve spectators travelling to Dong’an Lake during the games.'),
    ],
    qd: [
      chapter(2000, 'jobs', 'laocheng xianggang taidong', 11, '老港与新商圈', '东部新区带来新工作，老港附近的商贸依然繁忙。', 'Old port and new shops', 'Reach jobs in both the historic centre and the newer eastern shopping districts.'),
      chapter(2011, 'link', 'laocheng+shibei+sifang+taidong+licun+hongdao huangdao_kfq+huangdao_old+xuejiadao+lingshanwei', 2, '胶州湾两岸', '公路让两岸更近，跨湾还是绕湾修轨道由你决定。', 'Two shores of Jiaozhou Bay', 'Connect the shores by rail. Go across the bay or around it.'),
      chapter(2015, 'visit', 'qd_cruise_f', 4, '老港区的船票', '邮轮带来的旅客想从港口前往城市各处。', 'Tickets at the old port', 'Help cruise passengers continue from the port to the city.'),
      event(2008, 8, 'sail08-2008', '风帆驶向浮山湾', '奥帆赛把观众带到海边，海滨道路需要分流。', 'Olympic sailing', 'Give spectators an alternative to crowded waterfront roads.'),
    ],
    xa: [
      chapter(2000, 'homes', 'old south west east', 10, '穿过城门', '明城墙内外居民往来频繁，沿用既有街巷安排步行接驳。', 'Through the gates', 'Give residents inside and outside the old walls a walkable rail connection.'),
      chapter(2006, 'jobs', 'tech silicon aero', 10, '城南的研发楼', '高新和航天产业增加工作机会，改善研发人员上下班的最后一段路。', 'Labs in the south', 'Bring rail to the technology and aerospace job districts.'),
      chapter(2011, 'link', 'san+west+tech+wy+fd xycore+xys+xywest+fx', 2, '沣水两岸', '新城在两地之间生长，让西安与咸阳的客流可以换乘往来。', 'Growth along the Feng', 'Connect Xi’an and Xianyang through their growing neighbourhoods.'),
      event(2021, 9, 'xa-games-2021', '全运会到长安', '比赛散场时，奥体场馆周围的道路需要地铁分流。', 'National Games in Chang’an', 'Give crowds leaving the sports complex a rail option.'),
    ],
    sto: [
      chapter(1950, 'link', 'norrmalm+vasastan+ostermalm sodermalm+gamlastan', 2, '岛与岛之间', '桥上的电车拥挤起来，让乘客坐轨道交通穿行于水道之间。', 'Between islands', 'Offer an alternative to crowded streetcars on the bridges.'),
      chapter(1962, 'jobs', 'vallingby farsta skarholmen', 12, '工作、住宅与中心', '卫星城除了住房还有工作和商业，让居民可以就近乘车。', 'Work, homes and centres', 'Bring rail near the jobs created in the ABC satellite towns.'),
      chapter(1970, 'homes', 'husby tensta rinkeby kista', 13, '百万住宅计划', '大规模住宅陆续建成，让西北新社区可以步行到站。', 'Million Programme', 'Give the new north-western housing estates walkable access to rail.'),
      event(1958, 6, 'wc58-1958', '足球之夏', '世界杯观众涌入球场，给他们一条不必开车的路。', 'A summer of football', 'Help World Cup crowds reach the stadium by train.'),
      addition(1990, 'jobs', 'kista solna', 15, '希斯塔的门禁卡', '希斯塔和索尔纳的办公楼迎来更多新面孔，让他们下车后步行就能打卡。', 'Badges at Kista', 'New recruits in Kista and Solna want a short walk between the train and the office door.'),
    ],
    cq: [
      chapter(2000, 'link', 'yuzhong+yuzhong_w guanyinqiao+jiangbeizui+nanping+danzishi', 2, '山城过江', '半岛两边的索道和桥梁各担一部分交通，轨道线路可以从任一侧过江。', 'A mountain city crossing', 'Cross either river to supplement the peninsula’s bridges and cableways.'),
      chapter(2003, 'homes', 'shapingba daxuecheng xiyong', 9, '山那边的大学城', '沙坪坝和大学城隔山相望，校区附近的新居民希望走路就能搭车。', 'A university town beyond the ridge', 'Bring rail to neighbourhoods on both sides of the ridge near the campuses.'),
      chapter(2010, 'hubs', 'yangjiaping guanyinqiao nanping shapingba yuzhong beibu', 2, '组团之间', '组团被山脊和江水分隔，在不同组团提供换乘，减少进出半岛的绕行。', 'Between urban clusters', 'Distribute interchanges among clusters divided by rivers and ridges.'),
    ],
    ber: [
      chapter(1950, 'jobs', 'citywest moabit mitte alex', 21, '重建中的双中心', '接管既有铁路后，看看还有哪些老城岗位离车站太远。', 'Two centres rebuilding', 'Check which inner-city jobs lie beyond the inherited network.'),
      chapter(1976, 'homes', 'gropiusstadt mv marzahn hellersdorf', 11, '两侧的新住宅', '大型住宅区相继建成，边界两侧都需要短距离的步行接驳。', 'Housing on either side', 'Bring stations within walking distance of homes in the new estates.'),
      chapter(1990, 'link', 'citywest+tiergarten+kreuzberg+charlottenburg mitte+alex+friedrichshain+prenzlauer', 2, '重逢的街道', '城市分隔走向终结，让东西两边的居民重新坐车往来。', 'Streets reunited', 'As the division ends, reconnect neighbourhoods in the east and west.'),
      event(2006, 7, 'wc06-2006', '决赛的看台', '世界杯观众汇集在奥林匹克体育场，安排好他们返程的交通。', 'Seats at the final', 'Help World Cup visitors return from the Olympic Stadium.'),
    ],
    xm: [
      chapter(2000, 'homes', 'old siming', 10, '骑楼下等车', '中山路的店铺刚开门，赶早班的街坊已在骑楼下等车。让他们从家走到地铁站。', 'Under the arcades', 'As the shops open on Zhongshan Road, neighbours wait under the arcades for the early bus. Bring the metro within walking distance of home.'),
      chapter(2008, 'link', 'old+siming+huli+east+wuyuan jimei+haicang+xiangan', 2, '下班往哪一岸', '住在岛外的人进岛上班，岛内也有人到对岸的园区报到。选一处跨海，让两头的乘客都能搭上地铁。', 'Home across the bay', 'Some commuters come to the island for work. Others head out to mainland business parks. Choose a crossing that serves riders both ways.'),
      chapter(2015, 'visit', 'xm_dongdu', 4, '船票上写着东渡', '白天去鼓浪屿的游客多从东渡上船。让拖着行李的旅客下了地铁就能走到码头。', 'Tickets from Dongdu', 'Most daytime visitors to Gulangyu now board at Dongdu. Give travellers with luggage a short walk from the metro to the ferry.'),
      event(2017, 9, 'xm-brics-2017', '会场的早班', '金砖国家领导人厦门会晤期间，工作人员要赶在会议开始前到达会场。', 'An early start at the summit', 'Help staff reach the venue before the first meetings of the BRICS summit in Xiamen.'),
    ],
    su: [
      chapter(2000, 'homes', 'gucheng gusu', 12, '古城新生', '护城河内要保护街巷与园林，河外的车站也能惠及走得过去的街坊。', 'A living old town', 'Preserve old lanes and gardens. Stations outside the moat also count if residents can walk to them.'),
      chapter(2004, 'jobs', 'sipw sipe dushu snd', 12, '金鸡湖的两班车', '园区、新区和独墅湖都有新的岗位，通勤目的地不再集中于古城。', 'Commuters at Jinji Lake', 'Serve new employment around the industrial park, the new district and Dushu Lake.'),
      chapter(2013, 'frontier', '', 1, '花桥之外', '昆山和上海的通勤往来增加。沿市界自由选址，让两地旅客能换乘。', 'Beyond Huaqiao', 'Choose your own connection along the boundary for travellers between Kunshan and Shanghai.'),
    ],
  };

  const month = a => CM.U.ymIndex(a[0], a[1]);
  const baseMap = g => CM.MAPS[g.mapId]?.panoramaOf || g.mapId;
  const activeBook = g => g && !g.noTasks && !g.tutorial ? book[baseMap(g)] || [] : [];
  const chapterId = (g, s) => 'story-' + baseMap(g) + '-' + s.metric + '-' + (s.deadline?.[0] || s.from);
  // 旧卡和历史记录按原有稳定 ID 匹配剧本。不从玩家第一次看到卡片的年份反推时期。
  function yearOf(g, card) {
    return card.from ?? activeBook(g).find(s => chapterId(g, s) === card.id)?.from;
  }
  const targetOf = id => CM.Fac.taskTarget ? CM.Fac.taskTarget(id) : CM.Fac.byId(id);
  const brief = name => name.replace(/（.*?）/g, '').trim() || name;
  const english = name => CM.I18N_EN_MAP?.[CM.mapId]?.[name] || CM.I18n?.name(name) || name;
  const t = CM.Tasks;
  function due(g, ym = g.ym()) {
    return activeBook(g).some(s => s.deadline && month(s.deadline) === ym);
  }

  // 地图上只标可达地块，不把水面、通道专用地或未解锁飞地当作设站建议。
  function pointIn(g, r) {
    if (!r?.cells.length) return null;
    const c = g.city;
    let best = null, distance = Infinity;
    for (const k of r.cells) {
      const x = k % c.W + .5, y = Math.floor(k / c.W) + .5;
      const d = (x - r.x) ** 2 + (y - r.y) ** 2;
      if (d >= distance || !t.goalPointOpen(c,{x,y}) || !CM.Metro.checkSite(c, x, y, 'underground').ok) continue;
      if (c.walk?.access && !c.walk.access(x, y).length) continue;
      best = { x, y, name: brief(r.name) };
      distance = d;
    }
    if (!best && r.sites.length) {
      const s = g.compiled.stations[r.sites[0]];
      best = { x:s.x, y:s.y, name:brief(r.name) };
    }
    return best;
  }
  function frontierPoint(g) {
    const link = CM.CityLink;
    if (!link?.enabled(g)) return null;
    const station = link.nodes(g.city, g.compiled, g.year())[0];
    if (station) return { x:station.x, y:station.y, name:station.name };
    // 仅用市界作为视图定位。此处非判定圆，别处的接驳享受同等待遇。
    const city = g.city, path = link.boundary();
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], steps = Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.y - b.y)));
      for (let u = 0; u < steps; u++) {
        const x = a.x + (b.x - a.x) * u / steps, y = a.y + (b.y - a.y) * u / steps;
        if (x < 0 || x >= city.W || y < 0 || y >= city.H) continue;
        for (let j = Math.floor(y) - 3; j <= y + 3; j++) for (let k = Math.floor(x) - 3; k <= x + 3; k++) {
          const sx = k + .5, sy = j + .5;
          const k0 = city.cellAt(sx, sy);
          if (k0 < 0 || !t.goalPointOpen(city,{x:sx,y:sy})) continue;
          if ((sx - x) ** 2 + (sy - y) ** 2 <= 9 && CM.Metro.checkSite(city, sx, sy, 'underground').ok)
            return { x:sx, y:sy, name:'市界任意可接驳处' };
        }
      }
    }
    return null;
  }

  function makeCard(g, s, id) {
    const { metric, target, title, desc } = s;
    const rewardMonths = metric === 'frontier' ? 2.5 : metric === 'homes' || metric === 'jobs' || metric === 'share' ? 1.5 : 2;
    const card = { id, kind:'story', from:s.from, metric, title, desc, target, unit:'%', points:[],
      specialFund:!s.deadline, rewardMonths:s.deadline ? 1 : rewardMonths };
    if (metric === 'frontier') {
      const p = frontierPoint(g);
      if (!p) return null;
      card.points = [p];
      card.unit = '处';
      card.goal = translate('在共有市界任选一处接驳并开通列车，另一城市无需开档。', 'Start train service at any crossing on the shared boundary. No second save is needed.');
      return card;
    }
    if (metric === 'visit' || metric === 'event') {
      const f = targetOf(s.area);
      if (!f || (f.close != null && g.year() >= f.close)) return null;
      if (s.deadline && (month(s.deadline) < Math.round(f.open * 12) ||
          (f.close != null && month(s.deadline) >= Math.round(f.close * 12)))) return null;
      const gate = t.goalAccess(g, f);
      if (!gate) return null;
      card.fac = f.id;
      card.points.push({x:gate.x,y:gate.y,name:f.name});
      card.basis = 'avg';
      if (s.deadline) {
        card.deadline = s.deadline.slice();
      }
      const when = s.deadline ? '闭幕月' : '日均';
      const flow = f.T.hub ? '到发' : '到访';
      card.goal = translate(f.name + ' · ' + when + flow + '客流的地铁占比达到 ' + target + '%。',
        english(f.name) + ' · Reach a ' + target + '% metro share of ' + (f.T.hub ? 'arrivals and departures' : 'arrivals') +
        (s.deadline ? ' in the closing month.' : ' on an average day.'));
      return card;
    }
    const snap = CM.Development.snapshot(g);
    const byId = snap.byId || new Map(snap.rows.filter(Boolean).map(r => [r.id, r]));
    const candidates = s.area.split(' ').map(str => str.split('+').flatMap(key => {
      const r = byId.get(key);
      if (!r || !(metric === 'homes' || metric === 'share' ? r.pop : metric === 'jobs' ? r.jobs : r.pop + r.jobs)) return [];
      const p = pointIn(g, r);
      return p ? [{ key, p }] : [];
    }));
    if (metric === 'hubs' ? candidates.filter(v => v.length).length < target : candidates.some(v => !v.length)) return null;
    // 提示、地图标记和结算使用同一批可用片区，解锁时再补入备选。
    const groups = candidates.filter(v => v.length).map(v => v.map(o => o.key));
    card.groups = groups;
    card.regions = groups.flat();
    card.points = candidates.flat().map(o => o.p);
    const names = groups.map(group => group.filter(k => byId.has(k)).map(k => brief(byId.get(k).name)));
    const area = names.flat().join('、'), areasEn = names.flat().map(english).join(', ');
    if (metric === 'link') {
      card.unit = '组';
      card.goal = translate(names.map(n => '〔' + n.join('或') + '〕').join(' ↔ ') + '，每组任选一处接入同一运营网络，可换乘。',
        names.map(n => '[' + n.map(english).join(' or ') + ']').join(' ↔ ') + '. Connect one district from each group. Transfers count.');
    } else if (metric === 'hubs') {
      card.unit = '个片区';
      card.goal = translate(area + '中任选 ' + target + ' 个片区，各有独立换乘站。同一通道两端只算一次。',
        areasEn + ' · Provide separate interchanges in any ' + target + ' districts. A shared passage counts once.');
    } else if (metric === 'share') {
      card.basis = 'wd';
      card.goal = translate(area + '的居民工作日出行地铁占比达到 ' + target + '%。',
        areasEn + ' · Reach a ' + target + '% metro share of weekday journeys by local residents.');
    } else {
      const jobs = metric === 'jobs';
      card.goal = translate(area + '合计至少 ' + target + '% 的' + (jobs ? '岗位' : '居民') + '可在 15 分钟内步行到运营车站。',
        areasEn + ' · Put ' + target + '% of ' + (jobs ? 'jobs' : 'residents') + ' within a 15-minute walk of a working station.');
    }
    return card;
  }

  // 重建地图相关字段，保留原卡的接取时间、目标值与奖励。
  function refresh(g, card) {
    const s = activeBook(g).find(item => chapterId(g, item) === card.id);
    if (!s) return card.points?.every(p => t.goalPointOpen(g.city, p)) ?? true;
    if (g.clock.y < s.from) return false;
    const current = makeCard(g, {...s, target:card.target ?? s.target}, card.id);
    if (!current) return false;
    card.points = current.points;
    card.goal = current.goal;
    card.desc = current.desc;
    if (current.groups) {
      card.groups = current.groups;
      card.regions = current.regions;
    }
    return true;
  }

  function list(g, state = {}) {
    const history = new Set((state.deferred || []).map(item => item.id));
    for (const item of state.history || []) if (item.kind === 'story' || !item.kind) history.add(item.id);
    const issued = new Map((state.stories || []).map(x => [x.id,x]));
    const result = [];
    for (const s of activeBook(g)) {
      if (g.clock.y < s.from || (s.deadline && g.ym() > month(s.deadline))) continue;
      const id = chapterId(g, s);
      if (s.extra && state.storyStartYear > s.from && !issued.has(id) &&
          CM.Eras?.list().some(e => e.from > s.from && e.from <= state.storyStartYear)) continue;
      if (history.has(id)) continue;
      const card = issued.get(id) || makeCard(g, s, id);
      if (card) result.push(card);
    }
    return result;
  }

  function result(card, raw, extras) {
    const value = Math.floor(raw * 10 + 1e-8) / 10;
    const progress = Math.min(1, Math.max(0, value / card.target));
    const unit = card.unit;
    return { value, unit, target:card.target, progress, done:progress >= 1,
      detail:value + unit + ' / ' + card.target + unit, ...extras };
  }
  const invalid = card => result(card, 0, { invalid:true, detail:translate('服务对象已经变化', 'The destination has changed') });
  const pending = card => result(card, 0, { pending:true, detail:translate('正在更新交通数据', 'Updating travel data') });
  function traffic(g, card) {
    const model = g.model, end = card.deadline && month(card.deadline);
    if (end && g.ym() > end) return result(card, 0, { expired:true, detail:translate('活动已结束', 'Event closed') });
    if (end && g.ym() < end) return result(card, 0, { detail:translate('闭幕月核实客流，错过不影响拨款', 'Ridership is checked in the closing month. No penalty for missing it.') });
    if (!model.trafficReady() || model.dailyStale || (model.lagWe && card.basis !== 'wd')) return pending(card);
    let share;
    if (card.fac) {
      const f = targetOf(card.fac);
      if (!f || (f.close != null && g.year() >= f.close)) return invalid(card);
      if (t.facState(f,g) !== 'on') return pending(card);
      const stats = t.facShareOf(model, f, card.basis);
      if (!(stats?.vol > 0)) return pending(card);
      share = stats.share;
    } else {
      share = t.partValue({ type:'regionShare', regions:card.regions },g);
    }
    if (!Number.isFinite(share)) return pending(card);
    const sample = result(card, share * 100);
    if ((sample.done || end) && !model.reviewComplete(card.basis)) {
      sample.pending = true;
      sample.review = card.basis;
      sample.done = false;
      sample.detail += translate(' · 正在核实', ' · Verifying');
    }
    return sample;
  }

  // 站外通道可能连接不同片区。按枢纽与片区一对一分配，避免一条通道的两头重复记功。
  function hubCount(C, rows, comp, transfers) {
    const parent = new Map();
    function root(i) {
      while (parent.has(i)) i = parent.get(i);
      return i;
    }
    for (const link of C.links || []) {
      if (!comp.serviced[link.a] || !comp.serviced[link.b]) continue;
      const a = root(link.a), b = root(link.b);
      if (a !== b) parent.set(a, b);
    }
    const hubs = rows.map(r => new Set(r.sites.filter(i => transfers[i].size >= 2).map(root)));
    const taken = new Map();
    function match(area, seen) {
      for (const i of hubs[area]) {
        if (seen.has(i)) continue;
        seen.add(i);
        if (!taken.has(i) || match(taken.get(i), seen)) {
          taken.set(i, area);
          return true;
        }
      }
      return false;
    }
    hubs.forEach((_, k) => match(k, new Set()));
    return taken.size;
  }
  function evaluate(g, card) {
    if (card.basis) return traffic(g, card);
    if (card.metric === 'frontier') return result(card, +CM.CityLink.connected(g));
    const snap = CM.Development.snapshot(g);
    const { rows, comp, C, acc, transfers } = snap;
    const byId = snap.byId || new Map(rows.filter(Boolean).map(r => [r.id, r]));
    const chosen = (card.regions || []).map(key => byId.get(key)).filter(Boolean);
    if (!chosen.length) return invalid(card);
    if (card.metric === 'link') {
      // 相同网络的连通分量必须覆盖全部组，同一侧的多座车站最多算一组。
      const hits = new Map();
      let best = 0;
      card.groups.forEach((keys, group) => {
        for (const id of keys) for (const i of byId.get(id)?.sites || []) {
          const root = comp.find(i);
          if (!hits.has(root)) hits.set(root, new Set());
          const set = hits.get(root);
          set.add(group);
          best = Math.max(best, set.size);
        }
      });
      return result(card, best);
    }
    if (card.metric === 'hubs') return result(card, hubCount(C, chosen, comp, transfers));
    if (card.metric !== 'homes' && card.metric !== 'jobs') return invalid(card);
    if (!acc?.cellWalk) return pending(card);
    let total = 0, covered = 0;
    for (const r of chosen) {
      total += card.metric === 'homes' ? r.pop : r.jobs;
      covered += card.metric === 'homes' ? r.homes : r.work;
    }
    return total > 0 ? result(card, 100 * covered / total) : pending(card);
  }
  // 只读取已发布的卡片和实绩。活动跨阶段时延续到闭幕，空档保留最近一项旧故事。
  function forEra(g, era) {
    const state = g.tasks?.development;
    if (!state || !era || g.noTasks || g.tutorial) return [];
    const current = [], past = [];
    let carried;
    for (const t of state.stories) {
      const y = yearOf(g, t) ?? t.issuedAt?.[0];
      if (y >= era.from || t.deadline?.[0] >= era.from) current.push(t);
      else if (y > (carried?.year ?? -Infinity)) carried = { year:y, card:t };
    }
    for (const t of state.history) {
      if (t.kind !== 'story' || t.status === 'withdrawn') continue;
      if (yearOf(g, t) >= era.from || t.date?.[0] >= era.from) past.push(t);
    }
    if (!current.length && carried) current.push(carried.card);
    // 复用城市故事页的结算口径及同一次快照，避免在时代页计算规划、成就和历史全表。
    const visible = current.length ? CM.Development.view(g, [], 'story').stories : [];
    const rows = current.map(t => visible.find(x => x.id === t.id)).filter(Boolean);
    return rows.concat(past.reverse()).slice(0, 3);
  }
  CM.DevelopmentStories = { refresh, list, evaluate, due, yearOf, forEra };
})(window.CM);
