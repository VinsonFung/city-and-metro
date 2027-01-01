// Construction input regression, using real mouse and touch events on the Canvas.
export async function runNetworkDrawingChecks({E,send,until,close,tap,settle}) {
  await E('CM.newGame({map:"tutorial",mode:"free",seed:20000101});true');
  await until('!CM.isLoading()&&CM.game?.mapId==="tutorial"&&!CM.game.pending',120000);
  await close();
  await E('CM.game.setSpeed(0);CM.Settings.set("gridSnap",false);CM.Settings.set("language","zh-CN");true');
  const uncover=async (x,y)=>E(`(()=>{const R=CM.R,p=R.P(${x},${y},R.trackH('underground')),r=R.cv.getBoundingClientRect();
    const sx=r.left+p.x,sy=r.top+p.y;
    // Chromium adjusts nearby touch hits toward buttons, even if the center is on the map.
    const clear=(x,y)=>[-18,0,18].every(dx=>[-18,0,18].every(dy=>document.elementFromPoint(x+dx,y+dy)===R.cv));
    if(clear(sx,sy))return false;
    for(const y0 of [0.5,0.53,0.56,0.47,0.44,0.59,0.62,0.39,0.34,0.67,0.28,0.73])for(const x0 of [0.5,0.4,0.6,0.28,0.72,0.18,0.82,0.12,0.88]){
      const x=r.left+r.width*x0,y=r.top+r.height*y0;
      if(clear(x,y)){R.panBy(x-sx,y-sy);return true;}
    }
    throw Error('No exposed map area for touch input');
  })()`);
  const clickWorld=async (x,y,{touch=false,modifiers=0,preview=false}={})=>{
    if(touch&&await uncover(x,y))await settle();
    const p=await E('(()=>{const R=CM.R,p=R.P('+x+','+y+',R.trackH("underground")),r=R.cv.getBoundingClientRect();'
      +'const x=r.left+p.x,y=r.top+p.y;if(document.elementFromPoint(x,y)!==R.cv)throw Error("Map gesture is covered at "+x+","+y);return{x,y}})()');
    if(touch){
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
      if (preview) {
        if (await E('CM.ui.mapShell.buildName.offsetWidth')) throw Error('Unexpected instant preview');
        await until('CM.ui.mapShell.buildName.offsetWidth > 0',4000);
      }
      const name=preview && await E('!CM.game.draft && (CM.ui.mapShell.buildName.firstElementChild || CM.ui.mapShell.buildName).textContent');
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      if (preview && await E('CM.ui.mapShell.buildName.offsetWidth')) throw Error('Preview survived release');
      return name;
    }else{
      await send('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',buttons:1,clickCount:1,modifiers});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',buttons:0,clickCount:1,modifiers});
    }
  };
  const fit=async()=>{await settle();await E('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');};
  const checked=[];
  for(const [width,height,touch,language] of [[1100,800,false,'zh-CN'],[390,844,true,'zh-TW'],[568,320,true,'en']]){
    await send('Emulation.setTouchEmulationEnabled',{enabled:touch});
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:touch});
    await E('CM.Settings.set("language",'+JSON.stringify(language)+');true');
    if(!touch){
      const key=async (code,modifiers=0)=>{
        for(const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,code,modifiers,key:code.replace(/^Key/,'')});
      };
      const layer=await E('CM.ui.layer');
      await key('KeyZ');
      if(await E('CM.ui.layer')===layer) throw Error('Previous layer key ignored');
      await key('KeyX');
      if(await E('CM.ui.layer')!==layer) throw Error('Next layer did not restore the initial view');
      await key('KeyF',2);
      await until('CM.ui.searchEl?.contains(document.activeElement)',5000);
      await key('KeyZ');
      if(await E('CM.ui.layer')!==layer) throw Error('Search input leaked to layer shortcuts');
      await E('CM.ui.closeSearch();CM.tools.setTool("line");true');
      await settle();
      await until('document.elementFromPoint(550,400)===CM.R.cv',10000);
      const orbit=await E('CM.R.cam.yaw');
      const drag=(type,x,y)=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,modifiers:1,clickCount:1});
      await drag('mousePressed',550,400);
      await drag('mouseMoved',625,430);
      await drag('mouseReleased',625,430);
      const yaw=await E('CM.R.cam.tyaw');
      if(Math.abs(yaw-orbit)<.1 || await E('!!CM.tools.chain||!!CM.game.draft')) throw Error('Alt-drag while drawing should only orbit');
      await key('End');
      await until('!CM.R.cam.fly',5000);
      if(Math.abs(await E('CM.R.cam.tyaw')-yaw)>.001) throw Error('End changed the heading');
      await key('Home');
      await until('!CM.R.cam.fly && Math.abs(Math.sin(CM.R.cam.yaw))<.01',8000);
      console.log('PASS layer keys, search focus, Alt-drag, End and Home');
    }
    const loc=await E('(()=>{const g=CM.game,c=g.city,M=CM.Metro;g.cancelDraft();CM.ui.closePanel(true);'
      +'for(let y=8.5;y<c.H-6;y++)for(let x=8.5;x<c.W-10;x++){'
      +'if(![x-3,x,x+3].every(u=>M.checkSite(c,u,y,"underground").ok))continue;'
      +'if(![x-3,x-2,x-1,x,x+1,x+2,x+3].every(u=>c.lu[c.cellAt(u,y)]!==CM.LU.WATER))continue;'
      +'const r=g.edit(n=>({start:M.addStation(n,x-3,y,{size:"M",type:"underground"},c)}));'
      +'CM.ui.startDraw(r.start,"new");CM.R.flyTo(x,y,24);return {x,y,start:r.start}}'
      +'throw Error("No legal construction fixture")})()');
    await until('!CM.R.cam.fly');
    await settle();
    if(touch){
      await until('!document.getElementById("mapAim") && !CM.ui.mapShell.buildName.offsetWidth && CM.ui.mapShell.linePlace?.offsetWidth > 0', 4000);
      // Wait for a painted, stable frame after the construction panel changes its height.
      const settings='#mapActions .map-settings';
      await tap(settings);await fit();
      if(!await E('CM.tools.chain==='+JSON.stringify(loc.start)+'&&CM.ui.mapShell.options&&CM.ui.toolopts.querySelector("[data-point=virtual]").getClientRects().length'))
        throw Error('Opening settings did not preserve the line');
      await tap(settings);await fit();
      if(!await E('CM.tools.chain==='+JSON.stringify(loc.start)+'&&!CM.ui.mapShell.options&&!CM.ui.toolopts.querySelector("[data-point=virtual]").getClientRects().length'))
        throw Error('Folding construction settings interrupted the line or left options visible');
      await tap('[data-point=bend]');
      await until('!CM.ui.mapShell.buildName.offsetWidth && !CM.ui.mapShell.linePlace.offsetWidth', 3000);
    }
    await clickWorld(loc.x-1.5,loc.y,touch?{touch}:{modifiers:8});
    if(!await E('CM.tools.bends.length===1&&Object.values(CM.game.draft.net.stations).every(s=>!s.v)')) throw Error('Could not add a bend');
    if(touch){
      await tap('[data-bend-undo]');
      if(!await E('CM.tools.bends.length===0')) throw Error('Touch undo did not remove the pending bend');
      await clickWorld(loc.x-1.5,loc.y,{touch});
      await tap('#mapActions .map-settings');await fit();
      await tap('[data-point=virtual]');await fit();
      await tap('#mapActions .map-settings');await fit();
    }
    await clickWorld(loc.x,loc.y,touch?{touch}:{modifiers:2});
    const before=await E('(()=>{const g=CM.game,T=CM.tools,net=g.draft.net,seg=Object.values(net.segments)[0];return{line:seg?.line,id:T.chain,virtual:net.stations[T.chain]?.v,points:seg?.pts.length,can:g.canConfirm().ok,unfinished:seg&&CM.Metro.lineTopo(net,seg.line).virtualEnd}})()');
    if(!before.virtual||before.can||!before.unfinished||before.points!==1) throw Error('Unfinished line has unexpected geometry '+JSON.stringify({before,viewport:[width,height,language]}));
    if(touch){
      await tap('[data-act="build.finish"]');
      await until('!CM.tools.chain',5000);
      const hint=await E('(()=>{const ui=CM.ui;ui.setTooltip({title:"Platform",lines:["Track ".repeat(24)]},innerWidth/2,innerHeight-12);const r=ui.tip.getBoundingClientRect(),v=ui.viewport();return r.width>0&&r.left>=v.left&&r.right<=v.right&&r.top>=v.top&&r.bottom<=v.bottom})()');
      if(!hint)throw Error('Construction hint outside the viewport');
      await E('CM.ui.openObj("station",'+JSON.stringify(before.id)+');true');
      if(await E('CM.ui.tip.classList.contains("on")'))throw Error('Map hint remained on top of station details');
      await settle();
      await until('!CM.ui.right.getAnimations().some(a=>a.playState==="running")',5000);
      await tap('[data-resume-drawing]');
      await until('CM.tools.chain==='+JSON.stringify(before.id),5000);
    }else{
      await E('CM.tools.endChain();true');
      await clickWorld(loc.x,loc.y);
    }
    if(!await E('CM.tools.lineChoice==='+JSON.stringify(before.line)+'&&CM.tools.chain==='+JSON.stringify(before.id))) throw Error('Continuation did not reuse the same line');
    await clickWorld(loc.x+3,loc.y,{touch});
    const result=await E('(()=>{const g=CM.game,M=CM.Metro,net=g.draft.net,tp=M.lineTopo(net,'+JSON.stringify(before.line)+');return{topo:tp.topo,stations:tp.stations.length,segments:Object.keys(net.segments).length,can:g.canConfirm()}})()');
    if(result.topo!=='path'||result.stations!==2||result.segments!==2||!result.can.ok) throw Error('Line cannot be confirmed '+JSON.stringify(result));
    console.log('PASS drawing, bend undo, virtual node continuation and confirmation', width, height, language);

    await E('CM.game.cancelDraft();CM.ui.closePanel(true);CM.tools.setTool("station");CM.tools.platForm="spanish";CM.R.flyTo('+loc.x+','+loc.y+',64);true');
    await until('!CM.R.cam.fly');
    await settle();
    if(touch&&await uncover(loc.x,loc.y))await settle();
    const screen=await E(`(()=>{const R=CM.R,r=R.cv.getBoundingClientRect(),h=R.trackH('underground');
      const a=R.P(${loc.x},${loc.y},h),b=R.P(${loc.x+0.62},${loc.y},h);
      if(document.elementFromPoint(r.left+a.x,r.top+a.y)!==R.cv)throw Error('Platform fixture is covered');
      return [a,b].map(p=>({x:r.left+p.x,y:r.top+p.y}));})()`);
    const [start,end]=screen;
    if(touch) await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
    else await send('Input.dispatchMouseEvent',{type:'mousePressed',...start,button:'left',buttons:1,clickCount:1});
    await until('CM.tools.ptr?.plat&&performance.now()-CM.tools.ptr.plat.start>=230',5000);
    if(touch){
      await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[end]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',...end,button:'left',buttons:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...end,button:'left',buttons:0,clickCount:1});
    }
    if(!await E('(()=>{const s=Object.values(CM.game.draft?.net.stations||{})[0];return s?.pl==="L"&&s.pf==="spanish"&&s.ax===0&&!s.axAuto&&!CM.tools.platDrag})()'))
      throw Error('Hold and drag did not create an east–west eight-car platform '+JSON.stringify({width,height}));
    if(touch){
      if(!await E('CM.ui.right.classList.contains("closed")'))throw Error('Station details covered the map after placement');
      await E('CM.game.cancelDraft();true');
      await settle();
      const overTool=await E('(()=>{const r=CM.ui.tbtns.station.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()');
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
      await until('CM.tools.ptr?.plat&&performance.now()-CM.tools.ptr.plat.start>=230',5000);
      await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[end]});
      await until('!!CM.tools.platDrag',3000);
      await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[overTool]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      if(!await E('!CM.game.draft&&!CM.tools.platDrag&&!CM.tools.ptr'))throw Error('Releasing over the toolbar placed a station');
      const peer={x: start.x-38,y:start.y};
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...start,id:0}]});
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...start,id:0},{...peer,id:1}]});
      await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...end,id:0},{...peer,id:1}]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      if(!await E('!CM.game.draft&&!CM.tools.platDrag&&!CM.tools.ptr'))throw Error('Pinching in construction mode created a station');
      // Cancelling a long press must clear its label without placing a station.
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
      await until('CM.ui.mapShell.buildName.offsetWidth > 0',4000);
      await send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
      if (!await E('!CM.game.draft && !CM.tools.ptr && !CM.ui.mapShell.buildName.offsetWidth'))
        throw Error('Cancelled preview placed a station or left its label behind');
      // Only a sustained press shows the future station name before release.
      const name=await clickWorld(loc.x,loc.y,{touch,preview:true});
      await settle();
      if(!name || name!==await E('Object.values(CM.game.draft?.net.stations||{})[0]?.name')) throw Error('Touch preview did not match station name');
      if(!await E('Object.keys(CM.game.draft?.net.stations||{}).length===1&&CM.ui.right.classList.contains("closed")'))
        throw Error('Releasing a long press should place one station without opening its details');
      await clickWorld(loc.x,loc.y,{touch});
      await settle();
      if(!await E('CM.ui.topIs(["station"])&&Object.keys(CM.game.draft.net.stations).length===1'))
        throw Error('A second tap should inspect the station instead of placing another');
      await tap('#rightPanel .p-head button:last-child');
      await E('CM.game.cancelDraft();true');
      console.log('PASS touch placement, inspection, toolbar cancellation and folding',width,height);
    }
    checked.push({width,height,language,touch});
    console.log('PASS platform hold and drag, with pinch cancellation on touch', width, height);
  }
  return checked;
}
