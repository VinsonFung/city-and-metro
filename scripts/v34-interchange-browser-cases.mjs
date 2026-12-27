// Runs on an isolated browser profile with autosave disabled.
export async function checkInterchange({evaluate:E, send, until, screenshot, errors}) {
  const run = f => E('(' + f.toString() + ')()');
  await E("CM.Settings.set('autosave',false); CM.Settings.set('sound',false); CM.newGame({map:'bj',mode:'free',seed:19900101}); true");
  await until('!CM.isLoading() && !!CM.game && !CM.game.pending',100000);
  await E("CM.game.setSpeed(0); CM.ui.closeScreen(); CM.ui.closePanel(true); CM.ui.clearCelebrations(); true");
  async function frames(n=2) {
    const stop = await E('CM.R.frame+'+n);
    await until('CM.R.frame>='+stop+'||CM.R.scenePaused',35000);
    if (errors.length || await E('CM.R.scenePaused')) throw Error(errors.join('\n')||'scene paused');
  }
  // Force a real WebGPU adapter in the isolated software renderer only when requested.
  if (process.env.CM_GPU_TEST) {
    await run(async()=>{
      const gpu = navigator.gpu;
      const adapter = await gpu?.requestAdapter({forceFallbackAdapter:true}) || await gpu?.requestAdapter();
      if (!adapter) throw Error('Test WebGPU adapter not available');
      CM.Settings.set('renderer','webgl');
      gpu.requestAdapter = async()=>({requestDevice:()=>adapter.requestDevice()});
    });
    await frames();
    await E("CM.Settings.set('renderer','auto');true");
    await until('CM.R.v3.gpu?.frames>0||CM.R.v3.gpu?.closed',30000);
    if (!await E('CM.R.v3.gpu.ready')) throw Error('WebGPU failed before first frame');
  }
  await send('Runtime.evaluate',{expression:'CM.Settings.set("sound",true);CM.Sound.setEnabled(true);CM.Sound.play("place");true',userGesture:true});
  await until('!!CM.Sound.ctx()',8000);
  await run(()=>{
    if (!CM.Sound.cue('doorOpen','train',0) || !CM.Sound.cue('doorClose','train',0)) throw Error('Missing door sounds');
    for (const fast of [false,true]) for (const moving of [false,true]) for (const pixels of [1,3]) {
      const names=[];
      const actor={pixelsPerMetre:()=>pixels,part:(name,e,x,y,z,u,v,w,color,geometry)=>{
        if(!geometry?.attributes?.position?.count||!Number.isFinite(e.y+e.fade+color))throw Error('Bad ferry part '+name);
        names.push(name);
      }};
      CM.drawFerry(actor,CM.R,{s:3,wait:0,moving},{wide:1,s:1/250,tall:1,y:0,fade:1},fast,true);
      if (!names.length || names.some(k=>k.endsWith('wake'))!==moving) throw Error('Unexpected wake '+names);
    }
    CM.R.cam.tz = CM.R.cam.zoom = 94;
    CM.game.setSpeed(1);
  });
  await frames(4);
  await E('CM.game.setSpeed(0); CM.Settings.set("sound",false);true');
  if (process.env.CM_GPU_TEST) {
    await until('CM.R.v3.gpu?.instanceCount>0',20000);
    console.log('PASS WebGPU dynamic instances',await E('CM.R.v3.gpu.instanceCount'));
  }
  console.log('PASS ferry meshes, running clock and train audio');
  // Two synthetic finds, confined to this isolated game. The collection should keep a single live canvas.
  await run(async()=>{
    const {game,DATA,Stats,ui}=CM, old=game.finds, rules=DATA.archaeo;
    try {
      DATA.archaeo={level:'light'};
      game.finds=['陶器与钱币窖藏','石刻与雕像残件'].map((kind,id)=>({kind,id,site:'考古',y:1990,m:1,fee:20}));
      Stats.open(ui,'traits');
      const buttons=ui.statsEl.querySelectorAll('button.tr-artifact');
      if(buttons.length!==2)throw Error('Missing 3D artifact thumbnails');
      for(const b of buttons) {
        b.click();
        await new Promise(requestAnimationFrame);
        if(!b.querySelector('canvas')||ui.statsEl.querySelectorAll('.art3d').length!==1)throw Error('Artifact activation');
      }
      buttons[1].click();
      if(ui.statsEl.querySelector('.art3d'))throw Error('Artifact did not collapse');
      buttons[0].click();
    } finally {
      Stats.close(); game.finds=old;
      if(rules) DATA.archaeo=rules; else delete DATA.archaeo;
    }
    if(ui.statsEl.querySelector('.art3d'))throw Error('Live artifact after panel closed');
  });
  console.log('PASS interactive artifact collection and cleanup');
  await send('Emulation.setDeviceMetricsOverride',{width:1920,height:960,deviceScaleFactor:1,mobile:false});
  await frames();
  const wide=await run(()=>{
    const u=CM.ui;
    return [u.timeOptions.jump.inline, u.timeOptions.speed.inline,u.top.scrollWidth,u.top.clientWidth];
  });
  if (!wide[0]||!wide[1]||wide[2]>wide[3]+1) throw Error('Wide toolbar '+JSON.stringify(wide));
  await screenshot('wide');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await frames();
  const state=await run(()=>{
    const u=CM.ui, g=CM.game, M=CM.Metro, R=CM.R;
    if (u.timeOptions.jump.inline||u.timeOptions.speed.inline) throw Error('Time options did not collapse');
    const drop=CM.UI.dropdown({items:[['x','X'],['y','Y'],['z','Z']],value:'y'});
    document.body.appendChild(drop);drop.click();
    const key=k=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
    if (document.activeElement.innerText!=='Y') throw Error('Selection');
    key('Home'); if(document.activeElement.innerText!=='X') throw Error('Home');
    key('End');key('Enter');
    if(drop.value!=='z'||document.activeElement!==drop||document.querySelector('.dd-pop')) throw Error('Menu focus');
    drop.remove();
    const x=R.cam.cx, y=R.cam.cy, type='surface';
    let id;
    const edit=g.edit(n=>{
      const add=(dx,dy)=>M.addStation(n,x+dx,y+dy,{type,size:'M'},g.city);
      id=add(0,0);
      for(const dy of [-1,1]){
        const l=M.newLine(n);
        M.addSegment(n,l,add(-6,-dy),id,[],type);
        M.addSegment(n,l,id,add(6,dy),[],type);
        M.setPlatformDir(n,id,l,0);
      }
    });
    if(edit.error)throw Error(edit.error);
    window.testHub=id;
    R.cam.tz=R.cam.zoom=120;
    u.openObj('station',id,'build');
    const entry=u.right.querySelector('.station-studio-entry');
    if(!entry||u.right.querySelector('.pair-options,.size-card,.plat-levels .seg-ctl'))throw Error('Expected a single station designer');
    entry.click();
    return {id,history:g.draft.undo.length};
  });
  await until('CM.StationStudio.active()&&!!document.querySelector("#station-studio [data-st=tab-transfer]")',6000);
  await run(()=>{
    const action=id=>{
      const b=document.querySelector('#station-studio [data-st="'+id+'"]');
      if(!b||b.disabled)throw Error('Station designer action unavailable: '+id+' '+document.querySelector('#station-studio').innerText.slice(-400));
      b.click();
    };
    action('tab-transfer');
    action('transfer-shared');
    const paired=()=>document.querySelector('#station-studio [data-st=transfer-shared]')?.getAttribute('aria-pressed')==='true';
    if(!paired()||CM.game.draft.net.stations[testHub].xp)throw Error('Pair preview changed the draft');
    action('undo');
    if(paired())throw Error('Undo left the platforms paired');
    action('redo');
    if(!paired())throw Error('Redo failed to pair the platforms');
    action('apply');
  });
  await until('!CM.StationStudio.active()&&!!CM.game.draft.net.stations[testHub].xp',6000);
  if(await E('CM.game.draft.undo.length')!==state.history+1)throw Error('Pairing must be exactly one draft edit');
  await frames();
  const result=await run(()=>{
    const s=CM.game.draft.net.stations[testHub], R=CM.R, r=CM.ui.right;
    const h=R._platHits.find(x=>x.id===testHub);
    if(!h||R.pickStation(h.x,h.y)!==testHub)throw Error('Interchange picking');
    const btn=r.querySelector('.station-summary-block .sec-h');
    if(!btn||!CM.StationDesign.plan(CM.game.draft.net,testHub).transfers.some(t=>t.kind==='shared'))throw Error('Missing shared layout or station details');
    if(btn.getAttribute('aria-expanded')!=='true')btn.click();
    if(r.querySelectorAll('.station-summary .plat-row').length!==2)throw Error('Expected a pair of platform rows');
    btn.scrollIntoView({block:'center'});
    return {xp:s.xp,width:r.clientWidth,scroll:r.scrollWidth,button:btn.innerText};
  });
  if(result.xp?.length!==2||result.scroll>result.width+2) throw Error(JSON.stringify(result));
  await screenshot('paired');
  // Long names and the live, expanded summary must still fit after rotation.
  await E("CM.game.edit(n=>n.stations[testHub].xp.forEach((id,i)=>{n.lines[id].name='AirportLink'+i}));true");
  for(const [width,height] of [[320,568],[667,320],[390,844]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await frames();
    const metrics=await run(async()=>{
      const r=CM.ui.right, b=r.querySelector('.station-studio-entry'),more=r.querySelector('.station-summary-block .sec-h');
      if(!more||!b)throw Error('Missing compact station details');
      if(more.getAttribute('aria-expanded')!=='true')more.click();
      const d=r.querySelector('.station-summary details');
      if(!r.querySelector('.station-summary').textContent.includes('双岛同台换乘'))throw Error('Missing transfer times');
      if(d)d.open=true;
      b.scrollIntoView({block:'center',behavior:'instant'});
      await new Promise(resolve=>setTimeout(resolve,380));
      const rect=b.getBoundingClientRect(), at=document.elementFromPoint(rect.x+rect.width*.5,rect.y+rect.height*.5);
      const body=r.querySelector('.station-summary-block .sec-b');
      return {width:r.clientWidth,overflow:r.scrollWidth-r.clientWidth,inner:CM.ui.rBody.scrollWidth-CM.ui.rBody.clientWidth,
        hidden:body.scrollHeight-body.clientHeight,hit:b.contains(at),height:rect.height};
    });
    await screenshot('paired-'+width);
    if(!metrics.hit||metrics.height<40||metrics.overflow>2||metrics.inner>2||metrics.hidden>2)throw Error('Compact layout '+width+' '+JSON.stringify(metrics));
  }

  // A short screen should expose the design shortcut without horizontal scrolling.
  await E("CM.ui.closePanel(true);CM.ui.tools.setTool('select');CM.ui.select({kind:'station',id:testHub},true);true");
  await frames();
  await run(()=>{
    const btn=document.querySelector('#objBar [aria-label="设计车站"]');
    if(!btn)throw Error('Missing station shortcut');
    const r=btn.getBoundingClientRect(),v=CM.ui.viewport();
    if(!r.width||r.left<v.left-1||r.right>v.right+1)throw Error('Design action is outside the visible toolbar');
    btn.click();
  });
  await until('CM.StationStudio.active()',6000);
  await E('document.querySelector("#station-studio [data-st=back]").click();true');
  await until('!CM.StationStudio.active()',6000);
  if(!await E("!!CM.game.draft.net.stations[testHub]?.xp"))throw Error('Closing the designer lost a draft');
  await E('CM.ui.closePanel(true);CM.NetMap.open(CM.ui);true');
  await run(()=>{
    const b=[...document.querySelectorAll('#netmap button')].find(b=>b.textContent.includes('含草案'));
    b.click();
    const hub=document.querySelector('#netmap .nm-platforms[data-st="'+testHub+'"]');
    if(!hub||hub.querySelectorAll('path').length!==4)throw Error('Missing paired colour bands');
    if(document.querySelector('#netmap .nm-walk path, #netmap .nm-walk-p'))throw Error('Unexpected passage or legend on geographic map');
  });
  await screenshot('network-paired');
  console.log('PASS responsive controls, dropdown, manual pairing, picking, geographic map',result);
  if(process.env.CM_GPU_TEST) {
    if(!await E('CM.R.v3.gpu.ready&&CM.R.v3.gpu.frames>1'))throw Error('WebGPU draw failed');
    await E('CM.NetMap.close(); CM.R.v3.gpu.device.destroy();true');
    await until('CM.R.v3.gpu?.closed && !document.getElementById("map-gpu")',10000);
    await frames();
    if(!await E('CM.R.v3.cv.style.display!=="none" && !CM.R.scenePaused'))throw Error('Lost device did not fall back to WebGL');
    console.log('PASS WebGPU device loss');
  }
  await E("CM.NetMap.close(); CM.Settings.set('renderer','webgl'); true");
  await frames();
  if(!await E('!CM.R.v3.gpu && CM.R.v3.cv.style.display!=="none"'))throw Error('WebGL fallback');
  console.log('PASS renderer selection and WebGL fallback',process.env.CM_GPU_TEST?'after WebGPU':'');
}
