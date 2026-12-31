'use strict';
// 仅经典图。站房主要结构、沿轨方位角、可见段长宽、代表性站台带数、相对原锚点的东/南偏移（米）。
// 站区轮廓及轨向参考 OpenFreeMap © OpenMapTiles，数据 © OpenStreetMap contributors (ODbL)。
// https://www.openstreetmap.org/copyright · 仅修正公共建筑几何，保留原客流点与存档设施编号。
// 地标为锚点，站台范围截在公共厅周边，避免大型编组场占满整个设计器。
// 站房平面、参考楼层与地标锚点配套使用。部分公开导览依据如下。
// 东京 https://www.jreast.co.jp/estation/stations/1039.html
// 柏林 https://www.bahnhof.de/downloads/station-plans/1071.pdf
// 曼谷 https://www.thailand.go.th/public/guide-book-detail/001_01_114
// 伦敦 https://www.networkrail.co.uk/rail-travel/our-stations/london-kings-cross/london-kings-cross-station-map/
// 纽约 https://m.grandcentralterminal.com/terminal-map/
// 悉尼 https://transportnsw.info/sites/default/files/document/2023/06/CEN_APXP_SMP_WCAG_20230602.pdf
// 国内枢纽 https://www.nra.gov.cn/ztzl/hy/gcjs2023/sljj/201504/t20150413_344189.shtml
// 羽田 https://www.tokyo-haneda.com/site_resource/floor/pdf/floor__pdf_floor_map_t3_en.pdf
(function(CM){
  const sites=CM.HubSites=Object.create(null);
  function city(map,rail,air){
    const rows=sites[map]=Object.create(null);
    for(const [id,name,form,deg,w,d,bays,east=0,south=0] of rail)
      rows[map+'_'+id]={name,form,deg,w,d,bays,east,south};
    for(const [id,name,airport=id,deg=0,w=180,d=66] of air)
      rows[map+'_'+id]={name,airport,deg,w,d};
  }
  // side 侧式站房，span 跨线候车，under 高架轨道下设厅，deep 地下，end 尽端，cross 十字分层。
  city('gz',[
    ['rail','Guangzhou','side',-152,260,128,4,-10,30],['east','Guangzhou East','span',21,228,146,4,18,-56],
    ['south','Guangzhou South','viaduct',56,340,296,8,0,5]
  ],[['air','Old Baiyun'],['newair','Guangzhou Baiyun']]);
  city('bj',[
    ['bjz','Beijing','side',-1,242,160,5,0,-18],['west','Beijing West','gate',0,260,190,6,4,14],['south','Beijing South','oval',-42,340,284,7,28,-8]
  ],[['pek','Beijing Capital'],['pkx','Beijing Daxing']]);
  city('sh',[
    ['station','Shanghai','span',25,252,148,5,0,0],['south','Shanghai South','disc',-39,276,276,5,0,0],
    ['hqstation','Shanghai Hongqiao','viaduct',87,334,328,8]
  ],[['hqair','Shanghai Hongqiao'],['pvgair','Shanghai Pudong']]);
  city('hz',[
    ['station','Hangzhou','side',-60,202,114,4,12,8],['east','Hangzhou East','viaduct',54,328,280,8,14,-8],
    ['west','Hangzhou West','atrium',-4,300,236,6,-10,48]
  ],[['xsair','Hangzhou Xiaoshan']]);
  city('sz',[
    ['luohu','Shenzhen','end',81,225,135,4,-8,0],['north','Shenzhen North','span',48,295,235,7,18,-19],
    ['futian','Futian','deep',-91,320,128,4,12,0]
  ],[['t12','Shenzhen Bao’an','baoan'],['t3','Shenzhen Bao’an','baoan']]);
  city('nj',[
    ['station','Nanjing','span',-151,239,136,5,-4,-10],['south','Nanjing South','viaduct',-29,338,310,8,5,8]
  ],[['lukou','Nanjing Lukou']]);
  city('wh',[
    ['hankou','Hankou','side',161,254,154,5,0,7],['wuchang','Wuchang','span',124,226,136,4,-4,0],
    ['station','Wuhan','wing',74,293,244,6]
  ],[['tianhe','Wuhan Tianhe']]);
  city('cd',[
    ['north_f','Chengdu','side',-179,237,122,4,0,56],['east_f','Chengdu East','viaduct',112,304,274,7,8,2],
    ['south_f','Chengdu South','under',1,184,99,3,0,6]
  ],[['ctu','Chengdu Shuangliu']]);
  city('cq',[
    ['station','Chongqing','end',-8,194,107,3],['north','Chongqing North','span',3,299,256,7,0,8],
    ['west','Chongqing West','viaduct',95,310,288,8,4,0]
  ],[['ckg1','Chongqing Jiangbei','ckg'],['ckg','Chongqing Jiangbei'],['ckg3','Chongqing Jiangbei','ckg']]);
  city('tj',[
    ['station_f','Tianjin','span',25,258,158,5],['west_f','Tianjin West','vault',-1,301,242,7,-14,10],
    ['south_f','Tianjin South','under',96,174,85,3,29,3]
  ],[['tsn','Tianjin Binhai']]);
  city('qd',[
    ['station_f','Qingdao','end',90,225,105,4,9,-73],['north_f','Qingdao North','span',85,254,199,6,102,0],
    ['west_f','Qingdao West','under',131,180,98,3,-10,-11]
  ],[['tao','Qingdao Liuting'],['jd','Qingdao Jiaodong']]);
  city('su',[
    ['station','Suzhou','span',167,237,142,5],['north','Suzhou North','under',32,208,94,3],
    ['ks_south','Kunshan South','under',26,186,104,4]
  ],[['sfair','Sunan Shuofang','sfair',-70,278,87]]);
  city('xm',[
    ['z','Xiamen','span',-39.5,193,132,4],['n','Xiamen North','viaduct',-26.5,295,228,7]
  ],[['gaoqi','Xiamen Gaoqi'],['gaoqi4','Xiamen Gaoqi','gaoqi'],['xiang','Xiamen Xiang’an']]);
  city('hk',[
    ['tst_rail','Tsim Sha Tsui','end',93,147,76,2],['hhs','Hung Hom','span',96,218,149,5,12,-7],
    ['wkl','Hong Kong West Kowloon','westKowloon',78,283,221,6,14,-48]
  ],[['kaitak','Kai Tak'],['cklair','Hong Kong International']]);
  city('mz',[
    ['zhstation_f','Zhuhai','raisedEnd',1,184,124,4,34,14],['zhnorth','Zhuhai North','under',85,137,62,2]
  ],[['mfm','Macau International'],['zuh','Zhuhai Jinwan']]);
  city('tp',[
    ['station','Taipei Main','deep',11,217,143,4,0,5],['banqiao','Banqiao','deep',-42,183,119,3,21,25],
    ['nangang_rail','Nangang','deep',-10,204,111,3,-14,4]
  ],[['tpe','Taiwan Taoyuan'],['tsa','Taipei Songshan']]);
  city('tk',[
    ['tst','Tokyo','marunouchi',-74,335,186,7,-10,-5],['shinjuku_rail','Shinjuku','bridge',82,321,179,6,56,-8],
    ['shinagawa','Shinagawa','bridge',91,257,184,6,36,0]
  ],[['haneda','Tokyo Haneda']]);
  city('se',[
    ['seoulst_f','Seoul','span',91,212,144,5,-65,8],['yongsan_f','Yongsan','span',138,201,163,5,-35,-15],
    ['cheongnyangni_f','Cheongnyangni','bridge',-59,182,141,4,24,12]
  ],[['gimpo','Gimpo International']]);
  city('sg',[
    ['tprail','Tanjong Pagar','end',0,132,65,2,-30,4],['wtrain','Woodlands Train Checkpoint','side',111,115,55,1]
  ],[['changi','Singapore Changi'],['t4','Singapore Changi','changi'],['payalebar','Paya Lebar','payalebar',-18,161,52]]);
  city('ld',[
    ['kx','King’s Cross','western',92,231,164,5,-23,-6],['stp','St Pancras','raisedEnd',66,315,153,5,-92,-165],
    ['pad','Paddington','shed',49,212,132,5,-20,3]
  ],[['lhr','Heathrow'],['lcy','London City']]);
  city('pa',[
    ['nord','Gare du Nord','shed',108,244,192,6,16,-28],['est','Gare de l’Est','end',111,212,180,6,18,-60],
    ['lyon','Gare de Lyon','shed',-140,232,179,6,9,23]
  ],[['cdg','Paris Charles de Gaulle'],['orly','Paris Orly']]);
  city('ny',[
    ['gct_f','Grand Central Terminal','grand',119,201,146,6,5,-15],['penn','Penn Station','deep',29,227,179,6],
    ['jamaica','Jamaica','bridge',-21,166,113,4]
  ],[['jfk','John F. Kennedy'],['lga','LaGuardia']]);
  city('mi',[
    ['amtrak','Miami Amtrak','end',89,118,62,2,-24,0],['central','MiamiCentral','raisedEnd',88,235,75,3,-26,-16]
  ],[['mia','Miami International']]);
  city('sy',[
    ['central_f','Sydney Central','end',-57,248,205,7,22,43],['townhall_st','Town Hall','deep',96,155,68,2,75,9],
    ['parramatta_f','Parramatta','under',26.5,149,65,2]
  ],[['ksa','Sydney Airport'],['wsi','Western Sydney']]);
  // 航站区的分层以地面为 0。只标注客流相关楼层，跳过机房等无公共通行的夹层。
  const airportLevels={
    'tk_haneda:t3':[1,2], 'wh_tianhe:t3':[1,3],
    'bj_pek:t3c':[1,3], 'gz_newair:t2':[1,3], 'bj_pkx:pkx':[-1,3],
    'hk_cklair:t1':[0,2], 'hk_cklair:t2':[0,2]
  };
  // 主楼短轴的负向为陆侧。没有显式机位面，或主楼转过 90° 时按指廊和道路核对。
  const negativeSide='sh_pvgair:t2 hz_xsair:t3 wh_tianhe:t3 gz_newair:t3 cq_ckg:t2 qd_jd:t1 hk_cklair:t1 sg_changi:t2 sg_t4:t4 tk_haneda:t1 sz_t3:t3 pa_cdg:t2e sy_ksa:t2 mi_mia:t';
  const excluded='hk_cklair:nsc hk_cklair:mfc hk_cklair:t2c bj_pek:t3d bj_pek:t3e sh_pvgair:s sz_t3:s ld_lhr:t5c pa_cdg:t2l pa_cdg:t2m sg_changi:jewel tj_tsn:t2p';
  const site=id=>sites[id.split('_')[0]][id];
  for(const [key,floors] of Object.entries(airportLevels)){
    const [id,t]=key.split(':');(site(id).decks??={})[t]=floors;
  }
  for(const key of negativeSide.split(' ')){
    const [id,t]=key.split(':');(site(id).negative??=[]).push(t);
  }
  for(const key of excluded.split(' ')){
    const [id,t]=key.split(':');(site(id).exclude??=[]).push(t);
  }
  for(const [id,year,old] of [['sh_south',2006.5,'side'],['bj_south',2008.58,'side'],['hz_east',2013.5,'side'],['tp_station',1989.67,'side'],['ld_kx',2012.2,'shed']])
    Object.assign(site(id),{year,old});
  // 陆侧坐标只在设施投影时覆盖，不改共享底图。
  site('gz_newair').terminalPose={t1:{lat:23.388901,lon:113.297822,rot:14},t2:{lat:23.400548,lon:113.300993,rot:14}};
  site('hz_xsair').terminalPose={t4:{lat:30.235556,lon:120.426511,rot:-27.5}};
  site('sz_futian').lower=-3;
  site('hk_wkl').lower=-4;
})(window.CM);
