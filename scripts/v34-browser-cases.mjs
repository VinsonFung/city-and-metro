// Isolated Chromium with a real WebGL 2 renderer. No player saves.
export async function check3D({evaluate:E,send,until,delay,errors,screenshot}) {
 const map=process.env.CM_TEST_MAP || 'bj';
 const state=()=>E('({paused:!!CM.R.scenePaused,visible:CM.R.v3?.shown,frame:CM.R.frame,notice:document.querySelector(".scene-error")?.innerText,city:CM.game?.mapId,gl:CM.R.v3?.r.info.render.calls,cam:CM.R.cam,first:CM.game?.compiled.stations.slice(0,2).map(s=>[s.name,s.x,s.y]),actors:CM.R.v3?.actors?.counts,tiles:CM.R.tiles?.off})');
 const check=async label=>{
  if(errors.length||!await E('!!CM.game&&!CM.R.scenePaused&&CM.R.is3D()&&CM.R.v3.shown&&CM.R.v3.r.info.render.calls>0')){
   console.log(label,errors.slice(0,2),await state());throw Error('WebGL rendering failed: '+label);
  }
 };
 await until('!document.getElementById("boot")',5000);
 if(map==='bj'){
  await send('Network.enable');
  await send('Network.setBlockedURLs',{urls:['*js/main.js*']});
  await send('Page.reload',{ignoreCache:true});
  await until('!!document.querySelector("#boot button:not([hidden])")',45000);
  if(!await E('document.getElementById("boot").innerText.includes("main.js") && document.getElementById("app").inert && !window.CM?.ui'))throw Error('startup failure did not stop the game');
  await screenshot('retry');
  await send('Network.setBlockedURLs',{urls:[]});
  await E('document.querySelector("#boot button").click();true');
  await until('!!window.CM?.ui&&!!document.querySelector(".start-menu")&&!document.querySelector("#boot")',45000);
  console.log('PASS startup failure and retry');
  if(process.env.CM_TEST_DIST && !await E('Array.from(document.scripts).some(s=>s.src.includes("js/main.js?v="))'))throw Error('Unversioned scripts');
  await E('window.createView=CM.View3D.create; CM.View3D.create=()=>null;true');
 }
 if(map==='gz'){
  await send('Network.enable');
  await send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:5e6,uploadThroughput:5e6});
  await send('Page.reload',{ignoreCache:true});
  await until('!!document.getElementById("boot") && +document.querySelector("#boot [role=progressbar]").ariaValueNow > 8',30000);
  if(!await E('document.getElementById("app").inert && document.querySelector("#boot button").hidden && document.querySelector("#boot .boot-train").getBoundingClientRect().width > 0'))throw Error('Menu unlocked during loading');
  await screenshot('startup');
  await send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await until('!!window.CM?.ui && !document.getElementById("boot")',45000);
  console.log('PASS throttled startup and progress');
 }
 await E('CM.Settings.set("sound",false);CM.Settings.set("autosave",false);CM.newGame({map:'+JSON.stringify(map)+',mode:"challenge",seed:19900101});true');
 await until('CM.R.scenePaused||(!CM.isLoading()&&!!CM.game&&!CM.game.pending)',90000);
 if (map==='bj') {
  await until('!CM.R.scenePaused && !CM.R.cam.view && CM.R.ground.size>0 && !CM.R.stats.lodPreparing',45000);
  if(!await E('CM.Settings.get("mapView")==="3d" && !CM.R.is3D() && !document.querySelector(".scene-error")')) throw Error('No automatic 2D startup fallback');
  await E('CM.View3D.create=createView; CM.ui.toggleView();true');
  await until('CM.R.is3D() && CM.R.v3?.shown && CM.R.cam.t===1',30000);
  console.log('PASS 2D startup without WebGL and manual 3D retry');
 }
 await delay(1000);await check('start');
 await E('CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);CM.ui.toasts.replaceChildren();CM.ui.clearCelebrations();true');
 const frames=async(n=3)=>{const f=await E('CM.R.frame');await until('CM.R.scenePaused||CM.R.frame>='+Number(f+n),45000);await check('frame');};
 await frames();console.log("3D ready",map);await screenshot('3d-'+map);
 if(map==='bj'){
  const pt=await E('(()=>{const b=CM.ui.compass.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2,yaw:CM.R.cam.yaw}})()');
  const touch=(type,x,y)=>send('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y,id:1}]});
  await touch('touchStart',pt.x,pt.y);
  await touch('touchMove',pt.x+22,pt.y+15);
  await touch('touchMove',pt.x+43,pt.y+31);
  await touch('touchEnd');
  await frames(2);
  if(Math.abs(await E('CM.R.cam.yaw')-pt.yaw)<.08)throw Error('touch compass failed '+JSON.stringify(pt));
  console.log('PASS touch compass');
  if(!await E(`(()=>{
    const ui=CM.ui;
    ui.clearToasts();ui.lastActionAt=-Infinity;
    ui.toast('background');ui.toast('queued');
    ui.top.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
    ui.toast('action');
    const ok=ui.toasts.querySelector('.tx')?.textContent==='action' &&
      ui._toastQ[0]?.text==='queued' && ui._noteLog.length===3;
    ui.clearToasts();return ok;
  })()`))throw Error('Player action was hidden behind background notifications');
  console.log('PASS immediate action feedback and message history');
 }
 await send('Emulation.setDeviceMetricsOverride',{width:940,height:550,deviceScaleFactor:1,mobile:false});
 await E('(()=>{const r=CM.R,s=CM.game.compiled.stations.find(s=>s.name==="复兴门")||CM.game.compiled.stations.find(s=>!s.v);if(s){r.cam.cx=s.x;r.cam.cy=s.y}r.cam.zoom=r.cam.tz=94;r.orbitBy(.44,-11);CM.game.setSpeed(1);return true})()');
 await frames(5);await screenshot('city-'+map);
 if(!await E('(()=>{const m=CM.ui.top.querySelector(".cluster.metrics");return m.scrollWidth<=m.clientWidth+1})()'))throw Error('Funds clipped at tablet width');
 await E('CM.game.setSpeed(0);CM.R.setUnder(true);true');await frames(4);await screenshot('under-'+map);
 if(map==='bj'||map==='tk'){
  await E('(()=>{const tr=CM.agents.trains.find(t=>!t.dying&&t.g);if(!tr)throw Error("Missing train");CM.Follow.start(tr);CM.R.cam.tz=CM.R.cam.zoom=175;return true})()');
  await frames(4);
  if(!await E('CM.Follow.active()&&Number.isFinite(CM.R.railFocus.x+CM.R.railFocus.y+CM.R.railFocus.h+CM.R.railFocus.speed)&&CM.R.railFocus.ahead.length>0'))throw Error('Train camera has no 3D target');
  if(!await E(`(()=>{
    const cv=document.createElement('canvas'),r=CM.R;
    cv.width=r.w;cv.height=r.h;
    const ctx=cv.getContext('2d');
    CM.Follow.drawPointer(ctx);
    return ctx.getImageData(0,0,cv.width,cv.height).data.some((n,i)=>i%4===3&&n>0);
  })()`))throw Error('No visible train pointer');
  await screenshot('train-'+map);
  await E('CM.Follow.stop();true');
  if(await E('!!CM.R.railFocus'))throw Error('Train focus not cleared');
  console.log('PASS 3D train follow and exit');
 }
 await E('CM.R.setUnder(false);CM.ui.setLayer("gap");CM.Settings.set("theme","dark");true');await frames(5);
 await E('CM.ui.setLayer("dev");true');await frames(4);
 if(!await E('CM.R.heatLayers.has("dev")'))throw Error('missing development overlay');
 await E('CM.ui.setLayer("none");true');
 if(map==='gz'){
  const sites=await E('Object.keys(CM.DATA.groundSites).filter(id=>CM.R._facm?.plots?.byId.has(id))');
  if(sites.length!==15 || !sites.includes('fac_gz_scau') || sites.includes('fac_gz_sysu_east') || !sites.includes('sm') || sites.includes('pzhz')) throw Error('Unexpected 1990 Guangzhou sites: '+sites);
  if(!await E('Object.values(CM.DATA.groundSites).filter(s=>s.architecture).length===12 && Object.entries(CM.DATA.groundSites).every(([id,s])=>!s.architecture || id==="pzhz" || CM.NativeMap.Architecture.supports(CM.R._facm.plots.byId.get(id)))')) throw Error('Missing Guangzhou architecture');
  console.log('PASS Guangzhou plots, architecture, Shamian island and phased opening of Pazhou');
  await E('CM.R.orbitBy(.25,-13);CM.R.cam.tz=CM.R.cam.zoom=165;true');
  await frames(6);
  if(!await E('CM.R.th.night&&!CM.R.realisticCity'))throw Error('Expected classic night theme');
  await screenshot('night-'+map);
 }
 await E('CM.ui.resetView();true');await frames();
 if(map==='bj'){
  await E('window.beforeLoss=CM.game;window.lostExt=CM.R.v3.r.getContext().getExtension("WEBGL_lose_context");lostExt.loseContext();true');
  await until('!!CM.R.lostCanvas && !CM.R.is3D() && !CM.R.cam.view',10000);
  if(!await E('!CM.R.scenePaused && !document.querySelector(".scene-error") && CM.Settings.get("mapView")==="3d"')) throw Error('Context loss blocked the game');
  const flatFrame=await E('CM.R.frame');
  await until('CM.R.frame>'+flatFrame+' && CM.R.ground.size>0',30000);
  await E('lostExt.restoreContext();true');
  await until('!CM.R.lostCanvas && CM.R.is3D() && CM.R.cam.t===1',30000);
  await frames(3);
  if(!await E('CM.game===beforeLoss && document.querySelectorAll("#map3d").length===1 && CM.R.stats.backend==="WebGL 2" && !document.getElementById("map-gpu") && CM.R.v3.r.getContext().getError()===0')) throw Error('3D recovery replaced the game or duplicated the canvas');
  await E('window.lostExt=CM.R.v3.r.getContext().getExtension("WEBGL_lose_context");lostExt.loseContext();true');
  await until('!!CM.R.lostCanvas',10000);
  await E('CM.Settings.set("mapView","2d");true');
  await delay(350);
  await E('lostExt.restoreContext();true');
  await until('!CM.R.lostCanvas && !!CM.R.v3?.usable()',30000);
  if(!await E('!CM.R.is3D() && !CM.R.cam.view && !CM.R.scenePaused')) throw Error('Restore ignored the chosen 2D view');
  await E('CM.ui.toggleView();true');
  await frames(4); console.log('PASS graphics loss, automatic 2D fallback, 3D recovery and view preference');
 }
 console.log('PASS WebGL map, orbit, trains, underground, layers and theme',map);
}
