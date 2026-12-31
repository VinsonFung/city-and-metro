'use strict';
// 普通地图设施补充表。按设施编号匹配，独立版原生场地、机场分期及口岸沿用各自的接驳规则。
// 校区为教学区近似中心（WGS84），权重是游戏内估算。保留原设施的总曲线、启用时间和旧编号。
// 小谷围与制图项目 delta-land.mjs 一致。已单列的西交利物浦、上海视觉艺术学院等不重复添加。
(function(CM){
  const Fac=CM.Fac, D=CM.DATA;
  const campuses={
    gz_unicity:[
      ['gz_sysu_east','中山大学（东校园）',23.06714,113.38334,15,'Sun Yat-sen University (East Campus)'],
      ['gz_gdufs_south','广东外语外贸大学（大学城校区）',23.06805,113.39131,11,'Guangdong University of Foreign Studies (South Campus)'],
      ['gz_gzucm','广州中医药大学（大学城校区）',23.06140,113.40094,8,'Guangzhou University of Chinese Medicine (University Town)'],
      ['gz_gdpu','广东药科大学（大学城校区）',23.05799,113.40388,8,'Guangdong Pharmaceutical University (University Town)'],
      ['gz_scut_city','华南理工大学（大学城校区）',23.04996,113.40189,10,'South China University of Technology (University Town)'],
      ['gz_gdut_city','广东工业大学（大学城校区）',23.04190,113.39241,17,'Guangdong University of Technology (University Town)'],
      ['gz_gafa','广州美术学院（大学城校区）',23.04247,113.37618,5,'Guangzhou Academy of Fine Arts (University Town)'],
      ['gz_gzhu','广州大学（大学城校区）',23.04329,113.36493,13,'Guangzhou University (University Town)'],
      ['gz_scnu_city','华南师范大学（大学城校区）',23.05368,113.37498,9,'South China Normal University (University Town)'],
      ['gz_xhcm','星海音乐学院（大学城校区）',23.06012,113.37614,4,'Xinghai Conservatory of Music (University Town)']
    ],
    sh_sjuc:[
      ['sh_sues_sj','上海工程技术大学（松江校区）',31.0593,121.1980,18,'Shanghai University of Engineering Science (Songjiang)'],
      ['sh_dhu_sj','东华大学（松江校区）',31.0543,121.2096,23,'Donghua University (Songjiang)'],
      ['sh_sisu_sj','上海外国语大学（松江校区）',31.0521,121.2178,14,'Shanghai International Studies University (Songjiang)'],
      ['sh_suibe_sj','上海对外经贸大学（松江校区）',31.0541,121.2042,15,'Shanghai University of International Business and Economics (Songjiang)'],
      ['sh_ecupl_sj','华东政法大学（松江校区）',31.0561,121.1877,19,'East China University of Political Science and Law (Songjiang)'],
      ['sh_sit_sj','上海立信会计金融学院（松江校区）',31.0517,121.1939,11,'Shanghai Lixin University (Songjiang)']
    ],
    hz_xiasha:[
      ['hz_hdu','杭州电子科技大学（下沙校区）',30.3173,120.3353,21,'Hangzhou Dianzi University (Xiasha)'],
      ['hz_zstu','浙江理工大学（下沙校区）',30.3157,120.3448,18,'Zhejiang Sci-Tech University (Xiasha)'],
      ['hz_cuz','浙江传媒学院（钱塘校区）',30.3230,120.3352,11,'Communication University of Zhejiang (Qiantang)'],
      ['hz_cjlu','中国计量大学（下沙校区）',30.3190,120.3548,16,'China Jiliang University (Xiasha)'],
      ['hz_zjsu','浙江工商大学（下沙校区）',30.3105,120.3781,18,'Zhejiang Gongshang University (Xiasha)'],
      ['hz_zufe','浙江财经大学（下沙校区）',30.3222,120.3803,16,'Zhejiang University of Finance and Economics (Xiasha)']
    ],
    hz_binjiang:[
      ['hz_zcmu_bj','浙江中医药大学（滨文校区）',30.1777,120.1435,44,'Zhejiang Chinese Medical University (Binwen)'],
      ['hz_zjpc_bj','浙江警察学院（滨江校区）',30.1770,120.1561,24,'Zhejiang Police College (Binjiang)'],
      ['hz_zjtu_bj','浙江机电职业技术大学（滨江校区）',30.1739,120.1496,32,'Zhejiang Mechanical and Electrical University (Binjiang)']
    ],
    cq_dxc:[
      ['cq_cqu_hx','重庆大学（虎溪校区）',29.5968,106.2986,33,'Chongqing University (Huxi)'],
      ['cq_scfa_hx','四川美术学院（虎溪校区）',29.6041,106.2876,14,'Sichuan Fine Arts Institute (Huxi)'],
      ['cq_cqnu_dxc','重庆师范大学（大学城校区）',29.6147,106.3007,25,'Chongqing Normal University (University Town)'],
      ['cq_cqmu_jy','重庆医科大学（缙云校区）',29.5973,106.3084,19,'Chongqing Medical University (Jinyun)'],
      ['cq_cqps_dxc','重庆警察学院（大学城校区）',29.6161,106.3128,9,'Chongqing Police College (University Town)']
    ],
    bj_shahe_u:[
      ['bj_buaa_sh','北京航空航天大学（沙河校区）',40.1556,116.2620,35,'Beihang University (Shahe)'],
      ['bj_bupt_sh','北京邮电大学（沙河校区）',40.1591,116.2813,26,'Beijing University of Posts and Telecommunications (Shahe)'],
      ['bj_cufe_sh','中央财经大学（沙河校区）',40.1618,116.2901,27,'Central University of Finance and Economics (Shahe)'],
      ['bj_cfau_sh','外交学院（沙河校区）',40.1704,116.2735,12,'China Foreign Affairs University (Shahe)']
    ],
    sz_unicity:[
      ['sz_hit_sz','哈尔滨工业大学（深圳）',22.5913,113.9655,40,'Harbin Institute of Technology, Shenzhen'],
      ['sz_thu_sz','清华大学深圳国际研究生院',22.5942,113.9720,31,'Tsinghua Shenzhen International Graduate School'],
      ['sz_pku_sz','北京大学深圳研究生院',22.5954,113.9768,29,'Peking University Shenzhen Graduate School']
    ],
    tj_hhjy:[
      ['tj_nku_jn','南开大学（津南校区）',38.9880,117.3380,50,'Nankai University (Jinnan)'],
      ['tj_tju_by','天津大学（北洋园校区）',38.9952,117.3091,50,'Tianjin University (Beiyangyuan)']
    ],
    su_dushu:[
      ['su_suda_ds','苏州大学（独墅湖）',31.27181,120.72757,60,'Soochow University (Dushu Lake)'],
      ['su_ruc_sz','中国人民大学（苏州校区）',31.2790,120.7355,21,'Renmin University of China (Suzhou)'],
      ['su_ustc_sz','中国科学技术大学苏州研究院',31.2655,120.7261,19,'USTC Suzhou Institute']
    ]
  };
  // 入口指引坐标（纬度、经度、名称）。指向游戏路网的街侧、登山口或接驳广场，不代表精确闸机。
  const locations={
    'life-hz-wk-q1278762':[[30.26522,120.14689,'北山街接驳点']],
    'life-tp-q14579154':[[24.9328,121.5425,'新店接驳点']],
    bj_trt:[[39.8737,116.37231,'西侧入口']],
    sg_sentosa:[[1.2645,103.817,'港湾接驳点']],
    sg_rws:[[1.2645,103.82,'港湾接驳点']],
    sg_imbiah:[[1.2645,103.819,'港湾接驳点']],
    mi_crandon_f:[[25.70015,-80.1618,'南侧入口']],
    mz_opera_f:[[22.2832,113.5738,'海岸接驳点']],
    gz_scau:[[23.15573,113.34630,'西南门']],
    gz_bys:[[23.1584,113.2944,'南门'],[23.1839,113.2780,'西门'],[23.2127,113.2921,'北门']],
    fs_xiqiao:[[22.9505,112.9700,'北门'],[22.9100,112.9758,'南门']],
    gz_yxpark:[[23.1396,113.2550,'西侧入口'],[23.1376,113.2633,'南侧入口']],
    gz_zoo:[[23.1479,113.2999,'北门'],[23.1339,113.3011,'南门']],
    gz_lianhuashan:[[22.9886,113.4915,'山脚入口']],
    'life-gz-wk-q5946290':[[23.1835,113.3537,'园区入口']],
    bj_gugong:[[39.9118,116.3907,'午门'],[39.9216,116.3908,'神武门']],
    bj_tiantan:[[39.8827,116.4130,'东门'],[39.8811,116.3941,'西门'],[39.8724,116.4056,'南门']],
    bj_yhy:[[39.9982,116.2705,'东宫门'],[40.0023,116.2634,'北宫门'],[39.9925,116.2707,'新建宫门']],
    'life-bj-wk-q943688':[[39.9919,116.1892,'东门']],
    hz_lingyin:[[30.2450,120.1023,'灵隐入口'],[30.24713,120.0897,'西侧接驳点']],
    hz_leifeng:[[30.23582,120.15209,'南山路接驳点']],
    hz_liuhe:[[30.1970,120.1298,'之江路入口']],
    hz_chaoshan:[[30.4517,120.2171,'北侧入口'],[30.4431,120.2268,'东侧入口']],
    hz_zoo:[[30.20869,120.14169,'南侧接驳点']],
    hz_westlake:[[30.2574,120.1597,'湖滨'],[30.2454,120.1596,'南侧入口']],
    sh_sheshan:[[31.0994,121.1817,'山脚入口'],[31.0963,121.1911,'东侧入口']],
    sh_chenshan:[[31.0695,121.1820,'南侧入口']],
    su_lingyan:[[31.2531,120.5019,'山脚入口']],
    su_tianping:[[31.2864,120.5016,'南门']],
    sz_fairy:[[22.5690,114.1645,'南门'],[22.5810,114.1505,'西侧入口']],
    sz_lotus:[[22.5471,114.0558,'南门'],[22.5545,114.0484,'西门']],
    nj_zsl:[[32.0507,118.8500,'南侧接驳点'],[32.0393,118.8471,'下马坊接驳点']],
    nj_mxl:[[32.0488,118.8330,'苜蓿园接驳点'],[32.0640,118.8217,'西侧入口']],
    nj_qxs:[[32.1574,118.9472,'山脚入口']],
    nj_niushou:[[31.9087,118.7532,'东侧入口'],[31.9075,118.7231,'西侧入口']],
    cq_yks:[[29.5372,106.5954,'山脚接驳点']],
    cq_jinyun_f:[[29.8361,106.4344,'山脚接驳点']],
    cq_hongyan:[[29.5850,106.4359,'白公馆入口'],[29.5967,106.4391,'渣滓洞入口']],
    wh_donghu:[[30.5680,114.3625,'听涛入口'],[30.5505,114.4082,'磨山入口']],
    hk_peak:[[22.2776,114.1591,'山顶缆车站'],[22.2701,114.1500,'山顶广场']],
    hk_buddha:[[22.2905,113.9380,'东涌接驳点'],[22.2564,113.9045,'昂坪接驳点']],
    tp_yms:[[25.1513,121.5471,'阳明山接驳点'],[25.125,121.5326,'山脚接驳点']],
    qd_taiqing:[[36.1170,120.5982,'大河东接驳点'],[36.1363,120.6645,'景区入口']],
    se_tower_f:[[37.5562,126.9846,'山脚缆车站']],
    se_namsan_f:[[37.5562,126.9846,'山脚缆车站'],[37.5529,127.0003,'东侧入口']],
    'life-se-q707067':[[37.6585,126.9471,'西侧入口'],[37.6554,127.0123,'东侧入口']],
    rm_musei:[[41.9077,12.4537,'博物馆入口']],
    to_islands_f:[[43.6408,-79.3759,'轮渡码头']],
    to_centreville:[[43.6408,-79.3759,'轮渡码头']],
    la_observatory_f:[[34.1016,-118.2915,'山脚接驳点'],[34.1178,-118.3000,'登山口']],
    la_griffith_f:[[34.1200,-118.2949,'南侧入口'],[34.149,-118.284,'东侧入口']],
    ny_central_f:[[40.7681,-73.9817,'西南入口'],[40.7825,-73.9590,'东侧入口'],[40.797,-73.9514,'北侧入口']],
    ld_hyde:[[51.5030,-.1524,'东南入口'],[51.5130,-.1586,'东北入口'],[51.5116,-.1750,'西侧入口']]
  };
  if(CM.I18N_EN)Object.assign(CM.I18N_EN,{
    '接驳点':'Access point','校区入口':'Campus entrance','外围接驳点':'Perimeter access','当前没有开放的接驳点':'No access point is open yet.',
    '西南门':'Southwest gate','西门':'West gate','东门':'East gate','北门':'North gate','南门':'South gate','西侧入口':'West entrance','东侧入口':'East entrance',
    '南侧入口':'South entrance','北侧入口':'North entrance','西南入口':'Southwest entrance','东北入口':'Northeast entrance','东南入口':'Southeast entrance',
    '南侧接驳点':'South access','西侧接驳点':'West access','山脚入口':'Trail entrance','山脚接驳点':'Foothill access','山脚缆车站':'Lower cable car',
    '山顶广场':'Peak plaza','山顶缆车站':'Upper cable car','景区入口':'Visitor entrance','海岸接驳点':'Coastal access','港湾接驳点':'Harbour access',
    '园区入口':'Park entrance','博物馆入口':'Museum entrance','登山口':'Trailhead','轮渡码头':'Ferry terminal','湖滨':'Lakeside',
    '北宫门':'North Palace Gate','东宫门':'East Palace Gate','新建宫门':'New Palace Gate','午门':'Meridian Gate','神武门':'Gate of Divine Prowess',
    '下马坊接驳点':'Xiamafang access','东涌接驳点':'Tung Chung access','之江路入口':'Zhijiang Road entrance','北山街接驳点':'Beishan Street access',
    '南山路接驳点':'Nanshan Road access','听涛入口':'Tingtao entrance','大河东接驳点':'Dahedong access','新店接驳点':'Xindian access',
    '昂坪接驳点':'Ngong Ping access','渣滓洞入口':'Zhazidong entrance','灵隐入口':'Lingyin entrance','白公馆入口':'Baigongguan entrance',
    '磨山入口':'Moshan entrance','苜蓿园接驳点':'Muxuyuan access','阳明山接驳点':'Yangmingshan access','白云山风景区':'Baiyun Mountain'
  });
  const xy=(lat,lon)=>{
    const p=CM.GEO.proj;
    return {x:(lon-p.lon0)*p.kx,y:(p.lat0-lat)*p.ky};
  };
  if(CM.I18N_EN_MAP)for(const [id,rows] of Object.entries(campuses)){
    const names=CM.I18N_EN_MAP[id.split('_')[0]]||={};
    for(const [,n,,,,en] of rows)names[n]=en;
  }
  const siteNames={gz_bys:'白云山风景区'};
  // 保持旧编号作为只读汇总。用原始记录下标生成匿名编号，不因前面的大学城展开而变号。
  Fac.expandSites=function(records,append){
    records.forEach((s,i)=>{
      const rows=!D.nativeDesign&&campuses[s.id];
      if(!rows){const name=!D.nativeDesign&&siteNames[s.id];append(name?{...s,n:name,label:name}:s,i);return;}
      const weight=rows.reduce((total,row)=>total+row[4],0);
      for(const [id,n,lat,lon,w] of rows){
        const p=xy(lat,lon),share=w/weight;
        append({...s,id,n,label:n,at:[p.x,p.y],lm:s.lm && D.landmarks.some(l=>l.id===s.lm&&l.name===n)?s.lm:null,
          y0:s.y0??D.landmarks.find(l=>l.id===s.lm)?.year,groupId:s.id,groupName:s.n,ratio:share,
          r:Math.min(1.45,.8+share),w:s.w.map(([y,v])=>[y,v*share]),note:'',
          src:{pos:'位置：公开地图参考',year:'年份：启用年代估算'}},i);
      }
    });
  };
  Fac.indexSites=function(out){
    const index=new Map(),groups=new Map();
    for(const f of out){
      index.set(f.id,f);
      if(!f.groupId)continue;
      let g=groups.get(f.groupId);
      if(!g)groups.set(f.groupId,g={id:f.groupId,name:f.groupName,t:f.t,T:f.T,p:f.p,work:f.work,members:[],x:0,y:0,open:Infinity,close:f.close});
      g.members.push(f); g.x+=f.x*f.ratio;g.y+=f.y*f.ratio;g.open=Math.min(g.open,f.open);
    }
    for(const g of groups.values()){
      g.r=Math.max(...g.members.map(f=>Math.hypot(f.x-g.x,f.y-g.y)+f.r));
      index.set(g.id,g);
    }
    D._facIndex=index;D._campuses=groups;
  };
  // 固定入口仅作接驳，模型、用地和目的地不跟随入口移动。普通图用道路端点，原生地图保留原有步行网络。
  const cache=new WeakMap();
  function dry(city,x,y){
    const c=city.cellAt(x,y);
    return c>=0&&!city.waterAt(x,y)&&city.waterDistAt(x,y)>=.05&&!city.cellLocked(c)&&!city.regions[city.region[c]].scenic
      &&!city.regions[city.region[c]].passOnly&&!CM.Metro.protectedLm(city,c,x,y)&&!city.borderAt?.(x,y);
  }
  function sameSide(city,f,x,y){
    return !CM.Juris?.sideRules?.(city.terrainYear)||CM.Juris.at(city,x,y)===CM.Juris.at(city,f.x,f.y);
  }
  // 对与保护区重叠的场地，只在可建设一侧找入口。首选指定的道路，路网稀疏时退到同岸近处可建空地。
  function resolve(city,f,base,points){
    const scale=CM.CFG.CELL_M, w=city.walk, found=[], used=new Set();
    for(const p of points){
      const limit=p.fixed?4.6:base.scenic?12:Math.max(3,base.radius+2.1);
      const radius=p.fixed?0:base.radius;
      let best=null,score=Infinity;
      const nearWater=!!city.waterAt(p.x,p.y);
      for(let j=Math.max(0,Math.floor(p.y-limit));j<=Math.min(city.H,Math.ceil(p.y+limit));j++)
        for(let i=Math.max(0,Math.floor(p.x-limit));i<=Math.min(city.W,Math.ceil(p.x+limit));i++){
          const v=j*city.VW+i;
          if(!w.deg[v]||used.has(v))continue;
          const x=city.vx[v],y=city.vy[v],d=Math.hypot(x-p.x,y-p.y);
          const rank=Math.abs(d-radius)+d*.12+(w.deg[v]<2?.28:0);
          if(d>limit||rank>=score||!dry(city,x,y)||!sameSide(city,f,x,y))continue;
          if(nearWater ? d>1.6 : city.crossesRiver(p.x,p.y,x,y))continue;
          if(found.some(a=>Math.hypot(x-a.x,y-a.y)<1))continue;
          if(!CM.Metro.checkSite(city,x,y,'underground').ok)continue;
          // 站口所在格能接入这个路口，保证定位、任务与客流使用同一端点。
          if(Math.abs(Math.floor(x)-i+.5)>.5||Math.abs(Math.floor(y)-j+.5)>.5)continue;
          best={v,x,y,name:p.name,walk:Math.round(35+Math.min(160,Math.max(0,d-radius)*scale*.35))};
          score=rank;
        }
      if(best){found.push(best);used.add(best.v);continue;}
      // 指定入口没有街道时仍保留近距步行。每个接驳点只走一种路径。
      score=Infinity;
      const R=p.fixed?2.4:base.scenic?12:base.radius+2;
      for(let j=Math.max(0,Math.floor(p.y-R));j<Math.min(city.H,p.y+R);j++)
        for(let i=Math.max(0,Math.floor(p.x-R));i<Math.min(city.W,p.x+R);i++){
          const x=i+.5,y=j+.5,d=Math.hypot(x-p.x,y-p.y);
          if(d>R||d>=score||!dry(city,x,y)||!sameSide(city,f,x,y))continue;
          if(nearWater?d>1.6:city.crossesRiver(p.x,p.y,x,y))continue;
          if(!CM.Metro.checkSite(city,x,y,'underground').ok)continue;
          best={v:-1,x,y,name:p.name,walk:55};score=d;
        }
      if(best&&!found.some(g=>Math.hypot(g.x-best.x,g.y-best.y)<1))found.push(best);
    }
    return found;
  }
  // 在航站楼分期变化时丢弃前一期的临时接驳点。
  Fac.updateTerminalYear=function(f,year){
    const saved=cache.get(f);
    if(saved&&saved.year!==year){saved.list=null;saved.year=year;}
  };
  Fac.entries=function(f,city){
    if(!f||f.ext||f.gen||f.members||!city?.walk?.deg||!city.vx||city.walk.samples||city.nativePhase!=null||(D.fictional&&!f.trainingEntry))return null;
    const saved=cache.get(f);
    if(saved&&saved.roads===city.roadVersion&&saved.geo===city.geoVer&&saved.graph===city.walk&&saved.lock===city.lockVer&&saved.all===city.unlockAll&&saved.terrain===city.terrainVer)return saved.list;
    const c=city.cellAt(f.x,f.y),spec=locations[f.id],lm=f.lmK>=0?D.landmarks[f.lmK]:null;
    if(c<0)return null;
    const scenic=!!city.regions[city.region[c]].scenic,protectedSite=!!CM.Metro.protectedLm(city,c,f.x,f.y);
    const radius=lm?Math.max(.5,Math.min(lm.w||250,lm.d||250)*.5/CM.CFG.CELL_M):Math.min(f.r,2);
    const base={scenic,radius};
    let list=null;
    if(f.t!=='air'&&(f.trainingEntry||spec||scenic||protectedSite||f.groupId||f.t==='scenic'||f.t==='park'||city.cellLocked(c)||
       ((f.t==='coach'||f.t==='rail'||f.t==='civic'||f.t==='port')&&!city.street?.[c]))){
      const points=spec?spec.map(([lat,lon,name])=>({...xy(lat,lon),name,fixed:true})):
        [{x:f.x,y:f.y,name:f.t==='uni'?'校区入口':scenic?'外围接驳点':'接驳点'}];
      list=resolve(city,f,base,points);
    }
    cache.set(f,{graph:city.walk,roads:city.roadVersion,geo:city.geoVer,lock:city.lockVer,terrain:city.terrainVer,all:city.unlockAll,list});
    return list;
  };
  Fac.streetEntries=function(f,city,gates,terminals){
    const saved=cache.get(f);
    if(!saved)return null;
    // 先用场地已有的四向步行候选，按路程挑选可建设的路口。多航站楼机场保留各期航站楼路网。
    if(gates.size&&f.t==='air')return null;
    const cap=f.r>=1.75?3:f.r>=1.1?2:1;
    const list=[];
    for(const [v,walk] of [...gates].sort((a,b)=>a[1]-b[1])){
      const x=city.vx[v],y=city.vy[v],i=v%city.VW,j=(v/city.VW)|0;
      if(!dry(city,x,y)||!sameSide(city,f,x,y)||!CM.Metro.checkSite(city,x,y,'underground').ok||
         Math.abs(Math.floor(x)-i+.5)>.5||Math.abs(Math.floor(y)-j+.5)>.5)continue;
      if(list.some(p=>Math.hypot(p.x-x,p.y-y)<.85))continue;
      const name=cap===1?(f.t==='uni'?'校区入口':'接驳点'):
        Math.abs(x-f.x)>Math.abs(y-f.y)?(x<f.x?'西侧入口':'东侧入口'):(y<f.y?'北侧入口':'南侧入口');
      list.push({v,x,y,walk,name});
      if(list.length===cap)break;
    }
    if(list.length)return saved.list=list;
    if(terminals.length){
      const points=terminals.slice(0,3).map(p=>({...p,name:p.t.name,fixed:true}));
      const around=resolve(city,f,{scenic:false,radius:0},points);
      if(around.length)return saved.list=around;
    }
    return Fac.fallbackEntries(f,city);
  };
  Fac.fallbackEntries=function(f,city){
    const saved=cache.get(f);
    if(!saved)return null;
    if(!saved.list)saved.list=resolve(city,f,{scenic:false,radius:Math.min(2,f.r)},[{x:f.x,y:f.y,name:f.t==='uni'?'校区入口':'接驳点'}]);
    return saved.list;
  };
  Fac.accessPoint=function(f,city){
    if(f?.members&&D._campuses?.has(f.id)){
      for(const member of f.members){
        const point=Fac.entries(member,city)?.[0];
        if(point)return point;
      }
    }
    return Fac.entries(f,city)?.[0]||f;
  };
  Fac.entryMap=function(list){
    const map=new Map();
    for(const p of list)if(p.v>=0)map.set(p.v,p.walk);
    return map;
  };
  // 仅为缺少道路的接驳点建立稀疏索引。每个站口只检查附近的候选点。
  const bucket=4,stride=65536;
  Fac.shortIndex=function(pointsBySite){
    const bins=new Map(),range=550/CM.CFG.CELL_M;
    for(let k=0;k<pointsBySite.length;k++){
      const points=pointsBySite[k];
      if(!points)continue;
      for(const p of points)if(p.v<0){
        for(let y=Math.floor((p.y-range)/bucket);y<=Math.floor((p.y+range)/bucket);y++)
          for(let x=Math.floor((p.x-range)/bucket);x<=Math.floor((p.x+range)/bucket);x++){
            const key=y*stride+x;
            let list=bins.get(key);
            if(!list)bins.set(key,list=[]);
            if(list[list.length-1]!==k)list.push(k);
          }
      }
    }
    return bins;
  };
  Fac.shortSites=(index,x,y)=>index.get(Math.floor(y/bucket)*stride+Math.floor(x/bucket));
  Fac.entryWalk=function(city,points,x,y,unlinkedOnly){
    let best=Infinity;
    const scale=CM.CFG.CELL_M;
    for(let j=0;j<points.length;j++){
      const p=points[j];
      if(unlinkedOnly&&p.v>=0)continue;
      const dx=x-p.x,dy=y-p.y;
      if(Math.abs(dx)>550/scale||Math.abs(dy)>550/scale)continue;
      const d=Math.sqrt(dx*dx+dy*dy)*scale;
      if(d>(p.v<0?550:180)||d*1.35+p.walk>CM.CFG.walk.maxAccessM||city.crossesRiver(x,y,p.x,p.y))continue;
      let ok=true;
      for(let i=0;i<=6;i++){
        const c=city.cellAt(x+(p.x-x)*i/6,y+(p.y-y)*i/6);
        if(c<0||CM.Metro.protectedLm(city,c)||city.regions[city.region[c]].scenic){ok=false;break;}
      }
      if(ok)best=Math.min(best,p.walk+1.35*d);
    }
    return best<Infinity?best:-1;
  };
})(window.CM);
