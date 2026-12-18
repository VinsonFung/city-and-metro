import assert from 'node:assert/strict';

export async function checkGestures({evaluate:E,send,until}) {
  // The host can consume the entire end of a gesture before the map receives it.
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`{
    const drop=e=>{if(window.dropLift===true || (window.dropLift==='pointer' && e.type.indexOf('touch')!==0))e.stopImmediatePropagation()};
    for(const k of ['pointerup','pointercancel','lostpointercapture','touchend','touchcancel'])window.addEventListener(k,drop,true);
    window.gestureFixture=true;
  }`});
  await send('Page.reload',{ignoreCache:true});
  await until("window.gestureFixture && !!window.CM?.ui && !!document.querySelector('.start-menu') && !document.getElementById('boot')");
  await E("CM.Settings.set('sound',false);CM.Settings.set('autosave',false);CM.newGame({map:'tutorial',mode:'free',tutorial:true,seed:20000101});true");
  await until("!!CM.game && !CM.isLoading() && CM.game.model.trafficReady()");
  await E("CM.Tutorial.detach();CM.game.setSpeed(0);CM.ui.closePanel(true);CM.ui.closeScreen();CM.ui.toasts.replaceChildren();CM.ui.clearCelebrations();CM.tools.setTool('select');true");
  await until("!CM.ui.blocking() && CM.R.is3D() && !CM.R.cam.fly && CM.R.frame>1");
  const canvas = 'CM.R.cv', touch = (type,...touchPoints)=>send('Input.dispatchTouchEvent',{type,touchPoints});
  const a={x:135,y:405,id:0}, b={x:244,y:410,id:1};
  const tapElement=async selector=>{
    const p=await E(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}),r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('Control covered');return {x,y,id:0}})()`);
    await touch('touchStart',p);
    await touch('touchEnd');
  };
  const state=()=>E("({tool:CM.tools.tool,contacts:CM.tools.touches.size,ptr:CM.tools.ptr?.id,multi:CM.tools.multiTouch,pinch:!!CM.tools.pinch,cx:CM.R.cam.cx,cy:CM.R.cam.cy,tz:CM.R.cam.tz,blocked:CM.ui.blocking(),draft:!!CM.game.draft})");
  const pan=async label=>{
    const before=await state();
    await touch('touchStart',a);
    await touch('touchMove',{...a,x:a.x+32});
    await touch('touchMove',{...a,x:a.x+64});
    await touch('touchEnd');
    const after=await state();
    assert.ok(Math.hypot(after.cx-before.cx,after.cy-before.cy)>.1 && !after.ptr && !after.contacts && !after.multi && !after.pinch,label+' '+JSON.stringify({before,after}));
    console.log('PASS',label);
  };
  await until("document.elementFromPoint(135,405)==="+canvas+" && document.elementFromPoint(244,410)==="+canvas);
  await pan('normal single-finger drag');
  await E('window.dropLift=true');
  await touch('touchStart',a);
  await touch('touchStart',a,b);
  await touch('touchMove',a,{...b,x:b.x+24});
  await touch('touchEnd');
  await E('window.dropLift=false');
  assert.equal((await state()).contacts,2);
  await tapElement('#toolbar [data-act="tool.station"]');
  await until("CM.tools.tool==='station'",3000);
  await tapElement('#toolbar [data-act="tool.select"]');
  await until("CM.tools.tool==='select'",3000);
  await pan('new drag after interrupted pinch and responsive toolbar');
  await E('window.dropLift=true');
  await touch('touchStart',a);
  await touch('touchEnd');
  await E('window.dropLift=false');
  assert.equal((await state()).contacts,1);
  await pan('drag immediately after missing pointerup without switching tools');

  await E("window.dropLift='pointer'");
  await touch('touchStart',a);
  await touch('touchEnd');
  await E('window.dropLift=false');
  await until('!CM.tools.ptr && !CM.tools.touches.size',3000);
  await pan('touchend alone releases the active gesture');

  await touch('touchStart',a);
  await touch('touchCancel');
  await pan('native cancel releases drag');
  await touch('touchStart',a);
  await E("CM.ui.openStats();CM.Stats.close();true");
  assert.equal((await state()).contacts,0);
  await touch('touchEnd');
  await pan('interrupted by statistics panel');

  for(const event of ['blur','pagehide','orientationchange']){
    await touch('touchStart',a);
    await touch('touchStart',a,b);
    await E("window.dispatchEvent(new Event("+JSON.stringify(event)+"));true");
    assert.equal((await state()).contacts,0);
    await touch('touchEnd');
    await E('window.dispatchEvent(new Event("pageshow"));window.dispatchEvent(new Event("focus"));true');
    await pan('interrupted by '+event);
  }
  if(await E('!!window.setToyInsets')){
    await touch('touchStart',a);
    await E('setToyInsets({orientation:"landscape",immersive:true});true');
    assert.equal((await state()).contacts,0);
    await touch('touchEnd');
    await E('setToyInsets({orientation:"portrait",immersive:false});true');
    await pan('Toy orientation change');
  }
  await E("CM.tools.setTool('station');true");
  const multi=await E(`(()=>{
    const r=CM.R, tools=CM.tools;
    const point=(type,id,x)=>r.cv.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',isPrimary:id===8,clientX:x,clientY:405,bubbles:true}));
    point('pointerdown',8,142);
    point('pointerdown',9,240);
    const zoom=r.cam.tz;
    point('pointermove',9,275);
    point('pointerup',8,142);
    const start=r.cam.cx;
    point('pointermove',9,205);
    point('pointerup',9,205);
    return {zoomed:r.cam.tz>zoom,pan:Math.abs(r.cam.cx-start)>.1,clean:!tools.ptr&&!tools.multiTouch&&!tools.touches.size&&!CM.game.draft};
  })()`);
  assert.deepEqual(multi,{zoomed:true,pan:true,clean:true});
  console.log('PASS pinch to one-finger pan without placing a station');

  await E(`(()=>{
    const g=CM.game,R=CM.R,M=CM.Metro,center=R.unproject(195,422,0);
    const {id}=g.edit(n=>({id:M.addStation(n,center.x,center.y,{size:'M',type:'underground'},g.city)}));
    CM.tools.setTool('edit');
    CM.ui.select({kind:'station',id},true);
    R.flyTo(center.x,center.y,32);
    window.stationFixture={id,net:JSON.stringify(g.draft.net),undo:g.draft.undo.length};
    return true;
  })()`);
  await until('!CM.R.cam.fly',10000);
  const handle=await E(`(()=>{
    const s=CM.game.draft.net.stations[stationFixture.id],R=CM.R;
    const p=R.P(s.x,s.y,R.trackH(s.type));
    if(!CM.tools.pickHandle(p.x,p.y,true)||document.elementFromPoint(p.x,p.y)!==R.cv)throw Error('Station handle unavailable');
    return {x:p.x,y:p.y,id:0};
  })()`);
  await touch('touchStart',handle);
  for(const dx of [20,40,60])await touch('touchMove',{...handle,x:handle.x+dx});
  assert.ok(await E('!!CM.game.draft.liveSnap && JSON.stringify(CM.game.draft.net)!==stationFixture.net'),'Station must actually move before interruption');
  await E("window.dispatchEvent(new Event('orientationchange'));true");
  await touch('touchEnd');
  assert.ok(await E('!CM.game.draft.liveSnap && JSON.stringify(CM.game.draft.net)===stationFixture.net && CM.game.draft.undo.length===stationFixture.undo'),'Interrupted drag changed the original draft');
  await pan('interrupted station drag preserves draft and undo history');
}
