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
      ['sh_dhu_sj','东华大学（松江校区）',31.057013,121.211007,23,'Donghua University (Songjiang)'],
      ['sh_sisu_sj','上海外国语大学（松江校区）',31.0521,121.2178,14,'Shanghai International Studies University (Songjiang)'],
      ['sh_suibe_sj','上海对外经贸大学（松江校区）',31.048167,121.212918,15,'Shanghai University of International Business and Economics (Songjiang)'],
      ['sh_ecupl_sj','华东政法大学（松江校区）',31.0561,121.1877,19,'East China University of Political Science and Law (Songjiang)'],
      ['sh_sit_sj','上海立信会计金融学院（松江校区）',31.04847,121.193445,11,'Shanghai Lixin University (Songjiang)']
    ],
    hz_xiasha:[
      ['hz_hdu','杭州电子科技大学（下沙校区）',30.3173,120.3353,21,'Hangzhou Dianzi University (Xiasha)'],
      ['hz_zstu','浙江理工大学（下沙校区）',30.3157,120.3448,18,'Zhejiang Sci-Tech University (Xiasha)'],
      ['hz_cuz','浙江传媒学院（钱塘校区）',30.3230,120.3352,11,'Communication University of Zhejiang (Qiantang)'],
      ['hz_cjlu','中国计量大学（下沙校区）',30.322288,120.358277,16,'China Jiliang University (Xiasha)'],
      ['hz_zjsu','浙江工商大学（下沙校区）',30.3105,120.3781,18,'Zhejiang Gongshang University (Xiasha)'],
      ['hz_zufe','浙江财经大学（下沙校区）',30.323141,120.391072,16,'Zhejiang University of Finance and Economics (Xiasha)']
    ],
    hz_binjiang:[
      ['hz_zcmu_bj','浙江中医药大学（滨文校区）',30.1777,120.1435,44,'Zhejiang Chinese Medical University (Binwen)'],
      ['hz_zjpc_bj','浙江警察学院（滨江校区）',30.173442,120.14618,24,'Zhejiang Police College (Binjiang)'],
      ['hz_zjtu_bj','浙江机电职业技术大学（滨江校区）',30.177861,120.14797,32,'Zhejiang Mechanical and Electrical University (Binjiang)']
    ],
    cq_dxc:[
      ['cq_cqu_hx','重庆大学（虎溪校区）',29.5968,106.2986,33,'Chongqing University (Huxi)'],
      ['cq_scfa_hx','四川美术学院（虎溪校区）',29.605703,106.293538,14,'Sichuan Fine Arts Institute (Huxi)'],
      ['cq_cqnu_dxc','重庆师范大学（大学城校区）',29.6147,106.3007,25,'Chongqing Normal University (University Town)'],
      ['cq_cqmu_jy','重庆医科大学（缙云校区）',29.625734,106.298776,19,'Chongqing Medical University (Jinyun)'],
      ['cq_cqps_dxc','重庆警察学院（大学城校区）',29.628094,106.315488,9,'Chongqing Police College (University Town)']
    ],
    bj_shahe_u:[
      ['bj_buaa_sh','北京航空航天大学（沙河校区）',40.1556,116.2620,35,'Beihang University (Shahe)'],
      ['bj_bupt_sh','北京邮电大学（沙河校区）',40.156078,116.283333,26,'Beijing University of Posts and Telecommunications (Shahe)'],
      ['bj_cufe_sh','中央财经大学（沙河校区）',40.170429,116.277394,27,'Central University of Finance and Economics (Shahe)'],
      ['bj_cfau_sh','外交学院（沙河校区）',40.152617,116.27469,12,'China Foreign Affairs University (Shahe)']
    ],
    sz_unicity:[
      ['sz_hit_sz','哈尔滨工业大学（深圳）',22.5913,113.9655,40,'Harbin Institute of Technology, Shenzhen'],
      ['sz_thu_sz','清华大学深圳国际研究生院',22.593866,113.965334,31,'Tsinghua Shenzhen International Graduate School'],
      ['sz_pku_sz','北京大学深圳研究生院',22.595346,113.97216,29,'Peking University Shenzhen Graduate School']
    ],
    tj_hhjy:[
      ['tj_nku_jn','南开大学（津南校区）',38.9880,117.3380,50,'Nankai University (Jinnan)'],
      ['tj_tju_by','天津大学（北洋园校区）',38.9952,117.3091,50,'Tianjin University (Beiyangyuan)']
    ],
    su_dushu:[
      ['su_suda_ds','苏州大学（独墅湖）',31.27181,120.72757,60,'Soochow University (Dushu Lake)'],
      ['su_ruc_sz','中国人民大学（苏州校区）',31.279197,120.728694,21,'Renmin University of China (Suzhou)'],
      ['su_ustc_sz','中国科学技术大学苏州研究院',31.27884,120.723805,19,'USTC Suzhou Institute']
    ]
  };
  // WGS84 纬度、经度、名称。公开地图上的门址、缆车站或渡口，不随路网吸附。
  // 隔着护城河或国界的入口，第四项指定门外接驳道路，只用于建站与步行。
  const locations={
    'life-hz-wk-q1278762':[[30.26522,120.14689,'北山街接驳点']],
    'life-tp-q14579154':[[24.95808,121.53763,'新店接驳点']],
    bj_trt:[[39.87364,116.37184,'西侧入口']],
    sg_sentosa:[[1.2651,103.82233,'港湾接驳点']],
    sg_rws:[[1.2651,103.82233,'港湾接驳点']],
    sg_imbiah:[[1.2651,103.82233,'港湾接驳点']],
    mi_crandon_f:[[25.705931,-80.156577,'南侧入口']],
    mz_opera_f:[[22.2832,113.5738,'海岸接驳点']],
    gz_scau:[[23.15573,113.3463,'西南门']],
    gz_bys:[[23.162887,113.29124,'南门'],[23.199165,113.281614,'西门'],[23.219092,113.305958,'北门']],
    fs_xiqiao:[[22.94415,112.98287,'北门'],[22.911246,112.970613,'南门']],
    gz_yxpark:[[23.13924,113.2572,'西门'],[23.13694,113.25892,'南1门']],
    gz_zoo:[[23.14632,113.297943,'北门'],[23.13737,113.30094,'南门']],
    gz_lianhuashan:[[22.98098,113.497,'西门']],
    'life-gz-wk-q5946290':[[23.1918,113.3563,'正门'],[23.18027,113.35369,'西门']],
    bj_gugong:[[39.91218,116.39099,'午门'],[39.9209,116.39054,'神武门',[39.92165,116.39079]]],
    bj_tiantan:[[39.88251,116.4139,'东门'],[39.8796,116.39423,'西门'],[39.87318,116.40705,'南门']],
    bj_yhy:[[39.996636,116.275086,'东宫门'],[40.00111,116.26799,'北宫门'],[39.989677,116.274192,'新建宫门']],
    'life-bj-wk-q943688':[[39.9899,116.1905,'东门']],
    hz_lingyin:[[30.24228,120.10521,'灵隐入口'],[30.24713,120.0897,'西侧接驳点']],
    hz_leifeng:[[30.23232,120.14529,'景区入口']],
    hz_liuhe:[[30.19841,120.12766,'东门']],
    hz_chaoshan:[[30.44683,120.21436,'北园入口'],[30.44354,120.21471,'东小门']],
    hz_zoo:[[30.21566,120.13072,'正门']],
    hz_westlake:[[30.2574,120.1597,'湖滨'],[30.2454,120.1596,'南侧入口']],
    sh_sheshan:[[31.09681,121.18092,'环山路入口'],[31.09205,121.19554,'东侧入口']],
    sh_chenshan:[[31.07305,121.17728,'1 号门']],
    su_lingyan:[[31.25865,120.49846,'西门']],
    su_tianping:[[31.28671,120.50041,'游客中心']],
    sz_fairy:[[22.57143,114.16357,'南门']],
    sz_lotus:[[22.551676,114.050663,'南门'],[22.55391,114.045309,'西门']],
    nj_zsl:[[32.05814,118.8466,'西南门'],[32.03973,118.84329,'下马坊接驳点']],
    nj_mxl:[[32.04237,118.83019,'苜蓿园接驳点'],[32.04491,118.83097,'3 号门'],[32.0495,118.83771,'5 号门']],
    nj_qxs:[[32.15219,118.9449,'西侧入口'],[32.14789,118.96003,'南门售票处']],
    nj_niushou:[[31.91242,118.75251,'东门'],[31.91108,118.72635,'西门']],
    cq_yks:[[29.54952,106.59037,'山脚接驳点']],
    cq_jinyun_f:[[29.8295,106.415,'山脚接驳点']],
    cq_hongyan:[[29.57921,106.42807,'白公馆入口'],[29.58423,106.43155,'渣滓洞入口']],
    wh_donghu:[[30.564601,114.366933,'听涛入口'],[30.547752,114.401488,'磨山入口']],
    hk_peak:[[22.2776,114.15896,'山脚缆车站'],[22.27112,114.15014,'山顶缆车站']],
    hk_buddha:[[22.28998,113.93855,'东涌接驳点'],[22.25636,113.90143,'昂坪接驳点']],
    tp_yms:[[25.1513,121.5471,'阳明山接驳点'],[25.125,121.5326,'山脚接驳点']],
    qd_taiqing:[[36.1312,120.58142,'大河东接驳点'],[36.1363,120.6645,'景区入口']],
    se_tower_f:[[37.55666,126.9841,'山脚缆车站']],
    se_namsan_f:[[37.55666,126.9841,'山脚缆车站'],[37.5529,127.0003,'东侧入口']],
    'life-se-q707067':[[37.65514,126.94943,'西侧入口'],[37.66108,127.00679,'东侧入口']],
    rm_musei:[[41.90674,12.4535,'博物馆入口',[41.90682,12.45345]]],
    to_islands_f:[[43.64028,-79.37528,'轮渡码头']],
    to_centreville:[[43.64028,-79.37528,'轮渡码头']],
    la_observatory_f:[[34.0983,-118.2917,'山脚接驳点'],[34.11325,-118.3075,'登山口']],
    la_griffith_f:[[34.12052,-118.2962,'南侧入口'],[34.149,-118.284,'东侧入口']],
    ny_central_f:[[40.768578,-73.981314,'西南入口'],[40.784103,-73.958611,'东侧入口'],[40.798215,-73.95248,'北侧入口']],
    ld_hyde:[[51.5041,-0.15241,'东南入口'],[51.51265,-0.15855,'东北入口'],[51.51189,-0.17229,'西侧入口']],
    'life-sz-q11153009':[[22.53589,113.99896,'南门']],
    mz_chimelong_f:[[22.10612,113.53585,'接驳点']],
    gz_sysu_east:[[23.073673,113.386129,'北门'],[23.064647,113.382527,'西南门']],
    gz_gdufs_south:[[23.064975,113.3922,'西门']],
    gz_scut_city:[[23.056419,113.401636,'北门']],
    gz_gdut_city:[[23.03593,113.391257,'南门']],
    gz_scnu_city:[[23.055625,113.370971,'西门']],
    gz_xhcm:[[23.059347,113.376731,'东南入口']],
    gz_clwild:[[23.010856,113.307858,'北门'],[23.00123,113.315785,'南门']],
    gz_clhappy:[[22.999566,113.321091,'南门'],[23.005516,113.327033,'北门']]
  };
  if(CM.I18N_EN)Object.assign(CM.I18N_EN,{
    '接驳点':'Access point','校区入口':'Campus entrance','外围接驳点':'Perimeter access','当前没有开放的接驳点':'No access point is open yet.',
    '正门':'Main gate','1 号门':'Gate 1','3 号门':'Gate 3','5 号门':'Gate 5','南1门':'South Gate 1',
    '环山路入口':'Huanshan Road entrance','北园入口':'North Garden entrance','东小门':'East side gate','游客中心':'Visitor center',
    '西南门':'Southwest gate','西门':'West gate','东门':'East gate','北门':'North gate','南门':'South gate','西侧入口':'West entrance','东侧入口':'East entrance',
    '南侧入口':'South entrance','北侧入口':'North entrance','西南入口':'Southwest entrance','东北入口':'Northeast entrance','东南入口':'Southeast entrance',
    '南侧接驳点':'South access','西侧接驳点':'West access','山脚入口':'Trail entrance','山脚接驳点':'Foothill access','山脚缆车站':'Lower cable car',
    '南门售票处':'South gate ticket office','山顶缆车站':'Upper cable car','景区入口':'Visitor entrance','海岸接驳点':'Coastal access','港湾接驳点':'Harbour access',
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
  // 普通地图的地标保护格可能覆盖相邻街块。场内步行与建站一致，按实际建筑轮廓判定。
  function protectedAt(city,c,x,y,local){
    if(!CM.Metro.protectedLm(city,c,x,y))return false;
    return !local||city.nativePhase!=null||!city.inLandmarkSite||city.inLandmarkSite(city.protectedId[c]-1,x,y);
  }
  function dry(city,x,y,allowScenic=false,local=false){
    const c=city.cellAt(x,y);
    return c>=0&&!city.waterAt(x,y)&&(city.waterDistAt(x,y)>=.05||local&&city.narrowWaterAt?.(x,y))&&!city.cellLocked(c)&&(allowScenic||!city.regions[city.region[c]].scenic)
      &&!city.regions[city.region[c]].passOnly&&!protectedAt(city,c,x,y,local)&&!city.borderAt?.(x,y);
  }
  function sameSide(city,f,x,y){
    return !CM.Juris?.sideRules?.(city.terrainYear)||CM.Juris.at(city,x,y)===CM.Juris.at(city,f.x,f.y);
  }
  // 门标不吸附路口。只在重建接驳缓存时寻找同岸可建点，沿用已开放景区地下站的选址规则。
  function fixedEntrance(city,f,p){
    const {gate,x:gx,y:gy,name}=p, scale=CM.CFG.CELL_M;
    if(city.cellAt(gate.x,gate.y)<0||city.waterAt(gate.x,gate.y))return null;
    const c=city.cellAt(gx,gy);
    if(c<0||city.waterAt(gx,gy)||city.cellLocked(c))return null;
    const limit=city.regions[city.region[c]].scenic?750:550;
    for(let d=0;d<=limit;d+=d<100?10:25){
      const steps=d?16:1;
      for(let i=0;i<steps;i++){
        const a=i*Math.PI*2/steps,x=gx+d/scale*Math.cos(a),y=gy+d/scale*Math.sin(a);
        if(!dry(city,x,y,true)||!sameSide(city,f,x,y)||city.crossesRiver(gx,gy,x,y)||
           !CM.Metro.checkSite(city,x,y,'underground').ok)continue;
        const scenic=!!city.regions[city.region[city.cellAt(x,y)]].scenic;
        // 从站址到门址的距离也记入步行，禁止把移到山脚的站址算成已经抵达大门。
        const walk=Math.round(55+1.35*scale*Math.hypot(gate.x-x,gate.y-y));
        if(walk<=CM.CFG.walk.maxAccessM)return {v:-1,x,y,gate,name,scenic,walk,
          scenicEntry:scenic||f.t==='scenic'||f.t==='park'};
      }
    }
    return null;
  }
  // 门前可短距步行，同时保留通往街道的路径。两个入口共用路口时只取最短路径。
  function connectStreet(city,f,entry){
    const range=550/CM.CFG.CELL_M, {x,y}=entry, points=[entry];
    for(let j=Math.max(0,Math.floor(y-range));j<=Math.min(city.H,Math.ceil(y+range));j++)
      for(let i=Math.max(0,Math.floor(x-range));i<=Math.min(city.W,Math.ceil(x+range));i++){
        const v=j*city.VW+i;
        if(!city.walk.deg[v])continue;
        const u=city.vx[v],b=city.vy[v];
        if(!dry(city,u,b)||!sameSide(city,f,u,b))continue;
        const walk=Fac.entryWalk(city,points,u,b);
        if(walk>=0&&walk<(entry.roadWalk??Infinity)){
          entry.roadV=v;entry.roadWalk=Math.round(walk);
        }
      }
  }
  function resolve(city,f,base,points){
    const scale=CM.CFG.CELL_M, w=city.walk, found=[], used=new Set();
    for(const p of points){
      if(p.gate){
        const entry=fixedEntrance(city,f,p);
        if(entry){
          if(!entry.scenic)connectStreet(city,f,entry);
          found.push(entry);
        }
        continue;
      }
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
    if(f?.venueSite&&city){
      const host=D._facIndex?.get(f.venueSite);
      if(host&&host!==f&&!host.members&&Fac.active(host,city.clockY??city.terrainYear,city))return Fac.entries(host,city);
    }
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
      const points=spec?spec.map(([lat,lon,name,street])=>{
        const gate=xy(lat,lon);
        return {...(street?xy(...street):gate),gate,name};
      }):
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
  // 区域解锁和航站楼换期可能改变入口顺序。固定门按门址匹配，普通路口按接驳位置匹配。
  Fac.entryIndex=function(points,door){
    if(!points?.length||!door)return -1;
    const p=door.gate||door;
    for(let i=0;i<points.length;i++){
      const entry=points[i],q=entry.gate||entry;
      if(entry===door||(door.name===entry.name&&p.x===q.x&&p.y===q.y))return i;
    }
    return -1;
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
    for(const p of list){
      const v=p.roadV??p.v,walk=p.roadWalk??p.walk;
      if(v>=0&&walk<(map.get(v)??Infinity))map.set(v,walk);
    }
    return map;
  };
  // 为门前步行和缺少道路的接驳点建立稀疏索引。每个站口只检查附近的候选点。
  // 单独索引场内步行，不移动大门、不增加目的地，也不把场地当成公共道路。
  // 机场、口岸、封闭场地和景区保护区继续使用原有的专用入口。
  const bucket=4,stride=65536;
  const rangeM=p=>p.local||p.scenic?200:p.v<0?550:180;
  Fac.shortEntries=function(city,f,points,year){
    if(f.ext||f.intercity||f.t==='event'||city.nativePhase!=null||city.walk?.samples)return points;
    if(f.t==='air'){
      const doors=Fac.terminals(f,year,true).map(({x,y,t})=>({x,y,name:t.name,v:-1,walk:55}));
      return doors.length?doors.concat(points||[]):points;
    }
    if((!points?.length&&!f.gen)||!city.walk?.deg||!city.vx||D.tutorial)return points;
    const {x,y}=CM.facilityPoint(f);
    if(!dry(city,x,y,false,true)||!sameSide(city,f,x,y))return points;
    // 不覆盖已有短途接驳，固定门即使在远处也依然可用。优先从正式入口进站。
    if(points?.some(p=>p.v<0&&!p.scenic&&Math.hypot(p.x-x,p.y-y)*CM.CFG.CELL_M<=300&&p.walk<=300&&
       oneWalk(city,p,x,y)>=0))return points;
    const local={x,y,v:-1,local:true,walk:120,name:''};
    return points?[...points,local]:[local];
  };
  Fac.shortIndex=function(pointsBySite,hosts){
    const bins=new Map();
    for(let k=0;k<pointsBySite.length;k++){
      const points=pointsBySite[k];
      if(!points||hosts?.has(k))continue;
      for(const p of points){
        const range=rangeM(p)/CM.CFG.CELL_M;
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
  // 只允许短途进出设施，不把门口连成可供其他人穿越的步行道路。
  function clearPath(city,x,y,tx,ty,scenic,local=false){
    if(city.crossesRiver(x,y,tx,ty))return false;
    const borders=CM.Juris?.sideRules?.(city.clockY??city.terrainYear);
    const side=borders?CM.Juris.at(city,x,y):-1;
    for(let i=0;i<=6;i++){
      const u=x+(tx-x)*i/6,v=y+(ty-y)*i/6,c=city.cellAt(u,v);
      if(c<0||city.cellLocked(c)||city.regions[city.region[c]].passOnly||
         (!scenic&&city.regions[city.region[c]].scenic)||protectedAt(city,c,u,v,local)||
         city.borderAt?.(u,v)||city.waterAt(u,v)||(borders&&CM.Juris.at(city,u,v)!==side))return false;
    }
    return true;
  }
  function oneWalk(city,p,x,y){
    const scale=CM.CFG.CELL_M,dx=x-p.x,dy=y-p.y;
    if(Math.abs(dx)>550/scale||Math.abs(dy)>550/scale)return -1;
    const d=Math.sqrt(dx*dx+dy*dy)*scale,walk=p.walk+1.35*d;
    if(d>rangeM(p)+1e-6||walk>CM.CFG.walk.maxAccessM)return -1;
    if(p.local && d>0 && city.railCross?.([[x,y],[p.x,p.y]])?.surf.length)return -1;
    // 200 米只放宽穿过景区边缘的门前短途，普通街道和外围接驳沿用原范围。
    return clearPath(city,x,y,p.x,p.y,(p.scenicEntry||p.scenic)&&d<=200.000001,p.local)?walk:-1;
  }
  Fac.entryWalk=function(city,points,x,y,unlinkedOnly){
    let best=Infinity;
    for(const p of points){
      if(unlinkedOnly&&p.v>=0)continue;
      const walk=oneWalk(city,p,x,y);
      if(walk>=0&&walk<best)best=walk;
    }
    return best===Infinity?-1:best;
  };

  // 正式运营、建设预览与站口校验共用设施索引。加载旧档时，线网可能先于需求编译。
  const published=new WeakMap(),scenicCache=new WeakMap();
  Fac.publishEntries=function(city,fn,year){
    if(!city||!fn)return;
    published.set(city,{list:fn.list,points:fn.shortEntries,index:fn.shortIndex,year,walk:city.walk,
      lock:city.lockVer,all:city.unlockAll,terrain:city.terrainVer,geo:city.geoVer,road:city.roadVersion,plan:city.planFacVer});
  };
  Fac.doorTable=function(city){
    if(!city?.walk?.deg?.length||!city.vx||city.nativePhase!=null||city.walk.samples||
       city.mapId&&city.mapId!==CM.mapId||!city.waterAt||!city.crossesRiver)return null;
    const prior=published.get(city),year=city.clockY??city.terrainYear??CM.CFG.START.y;
    if(prior&&prior.walk===city.walk&&prior.lock===city.lockVer&&prior.all===city.unlockAll&&
       prior.terrain===city.terrainVer&&prior.geo===city.geoVer&&prior.road===city.roadVersion&&
       prior.plan===city.planFacVer&&prior.year===year)return prior;
    const list=Fac.list(city).filter(f=>!f.ext&&f.t!=='event'&&Fac.active(f,year,city));
    const points=list.map(f=>{
      Fac.walkGates(f,city,year);
      return Fac.shortEntries(city,f,Fac.entries(f,city),year);
    });
    Fac.publishEntries(city,{list,shortEntries:points,shortIndex:Fac.shortIndex(points)},year);
    return published.get(city);
  };
  Fac.scenicHost=function(city,st,table){
    if(st.type!=='underground'||city.nativePhase!=null)return null;
    const c=city.cellAt(st.x,st.y);
    if(c<0||!city.regions?.[city.region?.[c]]?.scenic||city.cellLocked(c))return null;
    table??=published.get(city);
    const prev=scenicCache.get(st);
    if(prev&&prev.city===city&&prev.x===st.x&&prev.y===st.y&&prev.table===table&&prev.year===city.clockY)return prev.host;
    const gate=CM.Metro.scenicGate(city,st.x,st.y);
    const host=gate&&Fac.byId(gate.id);
    scenicCache.set(st,{city,table,x:st.x,y:st.y,year:city.clockY,host});
    return host;
  };
  Fac.scenicWalk=function(city,f,x,y){
    const d=Math.hypot(x-f.x,y-f.y);
    return d<=2.4&&clearPath(city,x,y,f.x,f.y,true,true)?Math.max(55,d*CM.CFG.CELL_M*1.35):-1;
  };
  Fac.doorAccess=function(city,st,x,y,includeStreet=false){
    const t=Fac.doorTable(city);
    if(!t)return null;
    const nearby=Fac.shortSites(t.index,x,y),scale=CM.CFG.CELL_M;
    let best=null;
    if(nearby)for(const k of nearby){
      const f=t.list[k];
      if(f.ext||f.intercity||f.t==='event'||!sameSide(city,f,x,y))continue;
      for(const p of t.points[k]){
        if(p.v>=0&&!includeStreet)continue;
        const walk=oneWalk(city,p,x,y);
        if(walk<0||best&&best.walk<=walk)continue;
        const gate=p.gate||p;
        best={id:f.id,name:f.name,entry:p.name||'',walk,meters:Math.round(scale*Math.hypot(gate.x-x,gate.y-y))};
      }
    }
    if(best)return best;
    const f=Fac.scenicHost(city,st,t);
    if(!f||!Fac.entries(f,city)?.length)return null;
    const walk=Fac.scenicWalk(city,f,x,y);
    return walk<0?null:{id:f.id,name:f.name,entry:'',walk,meters:Math.round(scale*Math.hypot(f.x-x,f.y-y))};
  };
  Fac.accessLabel=function(hit,compact=false){
    const en=CM.I18n?.get?.()==='en',text=v=>CM.I18n?.text?.(v)||v;
    let name=text(hit.name),entry=hit.entry&&text(hit.entry);
    if(entry&&!['接驳点','外围接驳点','校区入口'].includes(hit.entry))name+=' · '+entry;
    if(compact&&name.length>(en?20:12))name=name.slice(0,en?19:11)+'…';
    return name+' '+hit.meters+' m';
  };
})(window.CM);
