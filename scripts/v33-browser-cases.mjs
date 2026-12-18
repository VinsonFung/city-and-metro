// Run with CM_V33_ONLY=1 in the browser runner's isolated profile.
import assert from 'node:assert/strict';
export async function runV33Checks({E,send,until,settle,close,tap}) {
  const js = fn => E('(' + fn.toString() + ')()');
  await send('Emulation.setDeviceMetricsOverride', {width: 390,height: 844,deviceScaleFactor:1,mobile:true});
  await until('!!CM.game && !CM.isLoading()', 240000);
  assert.ok(await js(async () => {
    const { R, MapTiles, MAPS } = CM;
    const g = CM.game, v = R.cv, frame = R.frame;
    v.dispatchEvent(new Event('contextlost'));
    R.render(0, CM.ui);
    if (!R.contextLost || R.frame !== frame) return false;
    v.dispatchEvent(new Event('contextrestored'));
    if (R.contextLost || R.game !== g) return false;
    await MapTiles.load(MAPS.gz);
    const index = MapTiles.get(MAPS.gz.geo);
    if (!index?.grids.streets.offsets || !index.preview[3].length) return false;
    const bytes = await (await fetch(MapTiles.sources.gz.file)).arrayBuffer();
    new Uint8Array(bytes)[10] ^= 1;
    try { await MapTiles.decode(MAPS.gz, bytes); return false; } catch (e) { return /校验/.test(e.message); }
  }), 'Static map tiles and restored rendering context');
  console.log('PASS web map index, corrupted tile rejection and canvas restore');
  await E('CM.endGame();CM.Settings.set("language","en");CM.ui.showMapSelect("qd");true');
  await until('document.querySelector(".ms2-item[data-id=qd][aria-selected=true]")');
  assert.ok(await E('document.querySelector(".ms2-ptx h2").textContent.includes("Qingdao")'));
  await E('document.querySelector(".ms2-stage .map-mode.primary").scrollIntoView({block:"center"});true');
  await settle();
  await tap('.ms2-stage .map-mode.primary');
  await until('!CM.isLoading() && CM.game?.mapId === "qd" && !CM.game.pending', 240000);
  await close();
  const scenario = await js(() => {
    const {game:g,DATA:D,Fac,Fleet,Metro:M} = CM;
    const find = id => D.facilities.find(f => f.id===id);
    return [g.clock.y, g.clock.m, !Object.keys(g.net.lines).length, D.histTasks.length,
      Fleet.MODELS.filter(m=>m.maps?.includes('qd')).length, Fac.seasonK(2000), Fac.seasonK(2000+7/12),
      find('qd_tao').y1, find('qd_jd').y0, M.curveKmh(300), M.curveKmh(1000)];
  });
  assert.ok(scenario[3]>0);
  assert.deepEqual(scenario, [2000,1,true,scenario[3],3,0.46,1.98,[2021,8],[2021,8],67,122]);
  console.log('PASS Qingdao selection, seasonal demand, trains, airports and local curve limits');
  const built = await js(() => {
    const {game:g,Metro:M} = CM, c=g.city;
    for (let y=117.5;y<c.H-4;y++) for (let x=71.5;x<c.W-6;x++) {
      const pts=[[x,y],[x+5,y]];
      if (!pts.every(([a,b])=>M.checkSite(c,a,b,'underground').ok)) continue;
      const result=g.edit(net=>{
        const line=M.newLine(net);
        const [a,b]=pts.map(([x,y])=>M.addStation(net,x,y,{size:'M',type:'underground'},c));
        M.addSegment(net,line,a,b,[],'underground');
        return {line,a,b};
      });
      if (!result.error && g.canConfirm().ok && g.confirmDraft().ok) return result;
      g.cancelDraft();
    }
    throw Error('No buildable pair in southern Qingdao');
  });
  await until('!CM.game.pending');
  await E(`window.testLine=${JSON.stringify(built)};true`);
  assert.ok(await js(()=>{
    const g=CM.game,{a,line}=testLine;
    g.edit(net=>CM.Metro.setPlatOffset(net.stations[a],line,.24,0));
    return g.canConfirm().ok && g.confirmDraft().ok;
  }), 'Offset-only edit must be confirmable');
  await until('!CM.game.pending');
  const ym=await E('CM.game.ym()');
  assert.ok(await E('CM.game.startJump(3)'));
  await until('!!CM.game.settlementError || (!CM.game.jumping && !CM.game.pending)',300000);
  assert.equal(await E('CM.game.ym()'),ym+3);
  const funds=await js(async()=>{
    const g=CM.game, saved=await CM.Save.save(g,'manual');
    if (!saved.ok) throw Error(saved.error);
    const data=await CM.Save.load(saved.slotId);
    if (!data.trafficWarm) throw Error('No portable traffic snapshot');
    // JSON removes the non-enumerable local IndexedDB cache, like importing on another device.
    window.storedTraffic = JSON.stringify(g.model.daily);
    const warm = CM.Model.prototype.warmRestoreGen;
    CM.Model.prototype.warmRestoreGen = function* (...args) {
      const hit = yield* warm.apply(this,args);
      window.restoredTraffic = hit;
      CM.Model.prototype.warmRestoreGen = warm;
      return hit;
    };
    CM.endGame(); CM.loadGame(JSON.parse(JSON.stringify(data)));
    return g.econ.funds;
  });
  await until('!CM.isLoading() && CM.game?.mapId==="qd" && !CM.game.pending',240000);
  assert.deepEqual(await E('[CM.game.ym(),CM.game.econ.funds,CM.game.net.stations[testLine.a].po[testLine.line]]'),[ym+3,funds,[.24,0]]);
  assert.ok(await E('window.restoredTraffic && JSON.stringify(CM.game.model.daily)===window.storedTraffic'), 'Read back the same traffic without local cache');
  console.log('PASS Qingdao construction, offset-only edit, quarterly accounts and IndexedDB round-trip');
  await close();
  await E('CM.R.cam.zoom=CM.R.cam.tz=32;CM.R.cam.cx=123;CM.R.cam.cy=151;CM.R.agentsOn=true;CM.game.setSpeed(4);true');
  await settle();
  const traffic=await js(()=>{
    const {game:g,agents:a,R}=CM;
    let cars=0,walkers=0;
    for(let i=0;i<100;i++){
      a.update(.02,g,R);
      cars=Math.max(cars,a.cars.length);
      walkers=Math.max(walkers,a.walkers.length);
      for(const c of a.cars) {
        const p=a.carWorld(c,g.model.road,{});
        if(!Number.isFinite(p.x+p.y))throw Error('Vehicle left its road');
      }
    }
    g.setSpeed(0);
    return {cars,walkers,zoom:R.z};
  });
  assert.ok(traffic.cars>0 && traffic.zoom>=22,JSON.stringify(traffic));
  console.log('PASS moving traffic at street zoom',traffic);
  await E('CM.endGame();CM.Settings.set("language","zh-TW");CM.ui.showMapSelect("qd");true');
  await until('document.querySelector(".ms2-item[data-id=qd][aria-selected=true]")');
  await E('document.querySelector(".free-toggle").scrollIntoView({block:"center"});true');
  await settle(); await tap('.free-toggle');
  await until('document.querySelector(".map-free[open]")');
  await settle();
  assert.equal(await E('document.querySelector(".map-free[open] input").max'),'2026');
  await tap('.map-free[open] .fo-item:nth-child(3) .switch');
  assert.ok(await E('document.querySelector(".map-free[open] .fo-item:nth-child(3) .switch").classList.contains("on")'));
  await tap('.map-free[open] .fo-go');
  await until('!CM.isLoading() && CM.game?.mode==="free" && !CM.game.pending',240000);
  await close();
  assert.ok(await E('CM.game.noTasks && CM.game.serialize().noTasks && !CM.game.tasks.active.length'));
  assert.ok(await E('CM.game.startJump(3)'));
  await until('!!CM.game.settlementError || (!CM.game.jumping && !CM.game.pending)',300000);
  assert.ok(await E('CM.game.clock.m===4 && !CM.game.tasks.active.length'));
  console.log('PASS mobile Free Build, history through 2026 and no tasks on start or after a quarter');
}

// Check actual browser encoders without sending files to the system download folder.
export async function runMediaChecks({E,until,settle,close,tap}) {
  await close();
  await E('CM.game.clock.m=6;window.outputs=[];CM.U.downloadBlob=(blob,name)=>outputs.push({blob,name});CM.ui.openNetMap();true');
  await settle();
  await tap('.nm-export');
  await until('outputs.length>0',30000);
  const png=await E('(async()=>{const b=await createImageBitmap(outputs[0].blob);return [b.width,b.height]})()');
  if(!png.every(n=>n>300))throw Error('Invalid network poster');
  console.log('PASS network PNG',png);
  await tap('.nm-replay');
  await until('!!CM.NetReplay.info()');
  await E('CM.NetReplay.exportVideo();true');
  await until('!CM.NetReplay.exporting()',420000);
  if(!await E('outputs.length>1'))throw Error('No video: '+await E('CM.ui.toasts.innerText'));
  const meta=await E('new Promise((r,j)=>{const v=document.createElement("video");v.onloadeddata=()=>{r([v.videoWidth,v.videoHeight,v.duration]);URL.revokeObjectURL(v.src)};v.onerror=()=>j(Error("video decode failed"));v.src=URL.createObjectURL(outputs[1].blob)})');
  if(meta[0]!==1920||meta[1]!==1080||meta[2]<29)throw Error('Invalid video '+meta);
  console.log('PASS decoded MP4',meta);
}
