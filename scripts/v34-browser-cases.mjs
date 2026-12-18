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
  await E('(()=>{const create=CM.View3D.create;try{CM.View3D.create=()=>null;CM.newGame({map:"bj"})}finally{CM.View3D.create=create}return true})()');
  if(!await E('!CM.game&&CM.R.scenePaused&&document.querySelector(".scene-error[open]")?.innerText.includes("WebGL 2")'))throw Error('Missing unsupported browser notice');
  await E('document.querySelector(".scene-error button").click();true');
  if(!await E('!CM.R.scenePaused&&!CM.game&&!document.querySelector(".scene-error")'))throw Error('Cannot return to menu after WebGL startup failure');
  console.log('PASS unavailable WebGL and return to menu');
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
  await E('CM.R.orbitBy(.25,-13);CM.R.cam.tz=CM.R.cam.zoom=165;true');
  await frames(6);
  if(!await E('CM.R.th.night&&!CM.R.realisticCity'))throw Error('Expected classic night theme');
  await screenshot('night-'+map);
 }
 await E('CM.ui.resetView();true');await frames();
 if(map==='bj'){
  await E('window.lostExt=CM.R.v3.r.getContext().getExtension("WEBGL_lose_context");lostExt.loseContext();true');
  await until('CM.R.scenePaused&&!!document.querySelector(".scene-error[open]")',10000);
  await E('document.querySelector(".scene-error button").click();true');
  await until('!document.querySelector(".scene-error")',5000);
  await delay(350);
  await E('lostExt.restoreContext();true');
  await until('!CM.R.scenePaused&&!!CM.R.v3',20000);
  await E('CM.ui.closeScreen();true');
  await frames(3); console.log('PASS graphics loss, backup access and restore');
 }
 console.log('PASS WebGL map, orbit, trains, underground, layers and theme',map);
}
