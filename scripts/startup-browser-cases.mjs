// Run with CM_STARTUP_ONLY=1 in an isolated browser profile.
import assert from 'node:assert/strict';
export async function checkStartup({ evaluate: E, send, until }) {
  const ready = '!!window.CM?.ui && !!document.querySelector(".start-menu") && !document.querySelector("#boot")';
  await until(ready);
  const count = await E('CM.MAP_LIST.length');
  assert.ok(await E("CM.MAP_LIST.includes('xm') && CM.MAP_LIST.includes('gz') && CM.MAP_LIST.includes('tk')"));
  const run = fn => E('(' + fn.toString() + ')()');
  const stats = () => run(() => {
    const all = performance.getEntriesByType('resource').filter(e => e.name.startsWith(location.origin + '/'));
    const paths = all.map(e => new URL(e.name).pathname);
    const previews = paths.filter(p => p.includes('/img/previews/'));
    const geo = paths.filter(p => /\/(geo_\w+\.js|blocks_\w+\.bin)$/.test(p));
    const scripts = paths.filter(p => p.endsWith('.js'));
    return { count: all.length, bytes: all.reduce((n,e)=>n+e.encodedBodySize,0), previews: new Set(previews).size,
      duplicates: scripts.length-new Set(scripts).size, geo, resident: CM.MAP_ORDER.filter(CM.geoReady),
      theme: document.documentElement.dataset.theme, wrongTheme: previews.filter(p=>!p.endsWith('-'+document.documentElement.dataset.theme+'.webp')) };
  });
  await until("performance.getEntriesByType('resource').filter(e=>e.name.includes('/img/previews/')).length>="+count);
  const initial = await stats();
  console.log('Startup',initial);
  assert.equal(initial.previews,count);
  assert.deepEqual(initial.wrongTheme,[]);
  assert.equal(initial.duplicates,0);
  assert.deepEqual(initial.geo,[]);
  assert.deepEqual(initial.resident,['tutorial']);
  await run(()=>{CM.ui.showMapSelect('gz');return true});
  await until("document.querySelectorAll('.ms2-thumb img').length==="+count+" && [...document.querySelectorAll('.ms2-thumb img,.ms2-poster img')].every(i=>i.complete&&i.naturalWidth>0)");
  const opposite=initial.theme==='light'?'dark':'light';
  await E("CM.Settings.set('theme', '"+opposite+"');CM.ui.showMapSelect('tk');true");
  await until("document.querySelectorAll('.ms2-thumb img').length==="+count+" && [...document.querySelectorAll('.ms2-thumb img,.ms2-poster img')].every(i=>i.naturalWidth>0&&i.src.includes('-"+opposite+".webp'))");
  assert.deepEqual((await stats()).geo,[]);
  console.log('PASS '+(count*2)+' previews without fetching geometry or binary tiles');
  await run(()=>{CM.ui.showStart();CM.Settings.set('autosave',false);CM.Settings.set('sound',false);return true});
  await send('Network.enable');
  await run(async()=>{
    const p=CM.loadGeo('gz');
    if(p!==CM.loadGeo('gz')) throw Error('Duplicate fetch');
    await p;
    if(!CM.geoReady('gz')||CM.GEO||CM.mapId||CM.MAPS.gz.geo!==CM.GEOS.gz) throw Error('Loading changed the active map');
    CM.releaseGeo('gz');
    return true;
  });
  const cacheExpr = "caches.open('city-metro-geo-v1-'+CM.CFG.saves.prefix)";
  const has = id => cacheExpr+".then(c=>c.match(CM.geoAssetPath(CM.MAPS."+id+".geo))).then(Boolean)";
  await until(has('gz'),6000);
  await send('Network.setBlockedURLs',{urls:['*geo_gz.js*']});
  await E("CM.newGame({map:'gz',mode:'free',seed:19900101});true");
  await until("CM.game?.mapId==='gz'&&!CM.isLoading()&&CM.game.model.trafficReady()",180000);
  await until("CM.R.v3?.shown&&CM.R.v3.stats.calls>0");
  await E("CM.game.setSpeed(0);CM.ui.closeScreen();CM.ui.closePanel(true);true");
  assert.ok(await E("CM.Geo.src===CM.MAPS.gz.geo&&CM.Geo.roads.length===CM.MAPS.gz.geo.count.roads"));
  await E("CM.endGame();CM.ui.showStart();true");
  assert.ok(await E("!CM.mapId&&!CM.GEO&&!CM.Geo.ready&&!CM.geoReady('gz')"));
  console.log('PASS offline cached Guangzhou opening with WebGL, release to menu');
  await send('Network.setBlockedURLs',{urls:[]});
  await send('Network.clearBrowserCache');
  await E(cacheExpr+".then(c=>c.put(CM.geoAssetPath(CM.MAPS.gz.geo),new Response('window.staleGeoExecuted=true')))");
  await E("CM.loadGeo('gz').then(()=>true)");
  assert.ok(await E("CM.geoReady('gz')&&!window.staleGeoExecuted"));
  await E("CM.releaseGeo('gz');true");
  await E("window.savedList=CM.Save.list;CM.Save.list=()=>[{map:'qd'}];CM.prewarmLastMap();CM.Save.list=savedList;true");
  await until(has('qd'),6000);
  assert.ok(await E("!CM.geoReady('qd')&&!CM.game&&!CM.mapId"));
  await send('Network.setBlockedURLs',{urls:['*geo_qd.js*']});
  await E("CM.loadGeo('qd').then(()=>true)");
  assert.ok(await E("CM.geoReady('qd')"));
  await send('Network.setBlockedURLs',{urls:[]});
  await E("CM.releaseGeo('qd');true");
  console.log('PASS corrupted cache recovery and most recent save prefetch without activation');
  const test = await run(async()=>{
    const original = Object.getOwnPropertyDescriptor(window,'caches');
    Object.defineProperty(window,'caches',{configurable:true,get(){throw Error('Storage unavailable')}});
    try {
      await CM.loadGeo('sh');
      return CM.geoReady('sh');
    } finally {
      CM.releaseGeo('sh');
      if(original)Object.defineProperty(window,'caches',original);else delete window.caches;
    }
  });
  assert.ok(test);
  console.log('PASS WebView without cache access');
  await send('Network.setBlockedURLs',{urls:['*js/main.js*']});
  await send('Page.reload',{ignoreCache:true});
  await until("!!document.querySelector('#boot button:not([hidden])')",45000);
  assert.ok(await E("document.getElementById('app').inert && !window.CM?.ui && document.getElementById('boot').innerText.includes('main.js')"));
  await send('Network.setBlockedURLs',{urls:['*img/previews/*']});
  await E("document.querySelector('#boot button').click();true");
  await until(ready);
  assert.deepEqual((await stats()).geo,[]);
  console.log('PASS missing script retry and nonblocking image fallback');
}
