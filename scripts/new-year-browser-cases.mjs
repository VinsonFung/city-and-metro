import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';

export async function checkNewYear({evaluate:E,send,until,toy=false}){
  const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
  const size=async(width,height,mobile=true,deviceScaleFactor=1)=>{
    await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile});
    if (toy) {
      const orientation = width > height ? 'landscape' : 'portrait';
      const safeArea = !mobile || (height < 350 && width < 600) ? {top:0,left:0,right:0,bottom:0} :
        width > height ? {top:0,left:35,right:35,bottom:18} : {top:45,left:0,right:0,bottom:32};
      await E('window.setToyInsets('+JSON.stringify({orientation,safeArea})+'); true');
    }
    await until('innerWidth==='+width+' && innerHeight==='+height+' && document.getElementById("screen").clientWidth==='+width,8000);
    await E('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    await wait(300);
  };
  const snap=async name=>{
    const {data}=await send('Page.captureScreenshot',{format:'png'});
    await writeFile(path.join(process.env.CM_YEAR_SHOTS,(toy?'toy':'web')+'-'+name+'.png'),Buffer.from(data,'base64'));
  };
  const motion = value => send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value}]});
  const theme = async next=>{
    await E('CM.Settings.set("theme","'+next+'");true');
    await until('document.documentElement.dataset.theme==="'+next+'"');
    await wait(840);
  };
  // Only the isolated browser's no-argument Date constructor uses a simulated wall clock.
  const clock = async (calendar,event='focus') => E('('+ (function(at,event){
    const Real=window.testCalendarDate || (window.testCalendarDate=Date);
    const delta=new Real(...at).getTime()-Real.now();
    window.Date=class extends Real{constructor(...args){super(...(args.length?args:[Real.now()+delta]));}};
    if(event) (event==='visibilitychange'?document:window).dispatchEvent(new Event(event));
    return true;
  }).toString()+')('+JSON.stringify(calendar)+','+JSON.stringify(event)+')');
  await until('!document.getElementById("boot") && !!document.querySelector("#screen.start .start-wrap")');
  await E('CM.Settings.set("sound",false);true');
  const yearIs = year => E('('+ (function(y) {
    const q = s => document.querySelector('#screen.start .start-wrap '+s);
    return y ? q('.ny-prev')?.textContent===String(y-1) && q('.ny-next')?.textContent===String(y)
      && q('.start-motto b')?.textContent===y+'，元旦快乐！'
      && q('.start-motto')?.textContent.endsWith('新一年的第一班地铁，等你发车。')
      && !q('.title-deco') : !!q('.title-deco') && !q('.ny-route')
      && q('.start-motto')?.textContent==='规划地铁、改变出行、塑造城市。';
  }).toString()+')('+year+')');
  await clock([2026,11,31,10]);
  assert.ok(await yearIs(0));
  await E('window.initialMenu=document.querySelector(".start-menu");window.initialBg=document.getElementById("menubg");true');
  await clock([2026,11,31,23,59,59,400]);
  await until('!!document.querySelector(".ny-route")',5000);
  assert.ok(await yearIs(2027));
  assert.ok(await E('!document.querySelector(".ny-depart")'), 'Reduced motion should show the final stop');
  await clock([2027,0,1,23,59,59,400]);
  await until('!document.querySelector(".ny-route")',5000);
  assert.ok(await yearIs(0));
  await clock([2028,0,1,12],'visibilitychange');
  assert.ok(await yearIs(2028));
  assert.ok(await E('initialMenu===document.querySelector(".start-menu") && initialBg===document.getElementById("menubg")'));
  await clock([2028,1,1],'pageshow');
  assert.ok(await yearIs(0));
  console.log('PASS local midnight on Jan 1 and 2, resume, 2028 and normal menu');

  // A real startup with a simulated local date, including the loading overlay.
  await motion('no-preference');
  const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+ (function(){
    const Real=window.testCalendarDate=Date;
    const delta=new Real(2027,0,1,10).getTime()-Real.now();
    window.Date=class extends Real{constructor(...args){super(...(args.length?args:[Real.now()+delta]));}};
    window.trainRuns=0;
    document.addEventListener('animationstart',e=>{if(e.animationName==='nyTrain')window.trainRuns++;});
  }).toString()+')()'});
  await E('window.oldDocument=true');
  await send('Page.reload');
  const ready='!window.oldDocument && !!window.CM?.ui && !!document.querySelector(".ny-route") && !document.getElementById("boot")';
  try { await until(ready,30000); } catch(e) {
    if(!/Inspected target navigated|Execution context was destroyed/.test(e.message))throw e;
    await until(ready,30000);
  }
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier});
  await until('window.trainRuns===1',10000);
  assert.ok(await yearIs(2027));
  await until('!document.querySelector(".ny-depart")',12000);
  assert.ok(await E('getComputedStyle(document.querySelector(".ny-train")).transform==="none"'));
  await motion('reduce');
  await theme('light');
  console.log('PASS January 1 startup and a single train arrival');

  const audit = async (tag,allowScroll) => {
    const report=await E('('+ (function(allowScroll,toy){
      const screen=document.getElementById('screen');
      const menu=screen.querySelector('.start-wrap');
      const pane=screen.querySelector('.start-main');
      if (!menu?.dataset.newYear) return ['missing theme'];
      const errors=[];
      const targets=['.ws-brand','.ny-route','.start-motto','.start-learn','.start-btn.primary',
        '.start-save-note button','.start-corner button','.start-toy','.toy-mode-hint:not(.hidden-el)','.toy-player','.toy-rank-open:not(.hidden-el)'];
      for(const key of targets){
        const node=screen.querySelector(key);
        if(!node)continue;
        if(allowScroll)node.scrollIntoView({block:'nearest',behavior:'instant'});
        const r=node.getBoundingClientRect();
        const inside=pane?.clientHeight && pane.contains(node)?pane.getBoundingClientRect():{top:0,bottom:innerHeight};
        const issue=r.width<1 || r.left< -1 || r.right>innerWidth+1 || r.top<inside.top-1 || r.bottom>inside.bottom+1;
        if(issue)errors.push([key,'bounds',...[r.x,r.y,r.width,r.bottom,inside.top,inside.bottom].map(Math.round)]);
        if (node.matches('button:not([disabled]),a')&&!node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))errors.push([key,'tap']);
      }
      screen.scrollTop=0;
      if(pane)pane.scrollTop=0;
      if(screen.scrollWidth>screen.clientWidth+1|| (pane?.clientWidth && pane.scrollWidth>pane.clientWidth+1))errors.push('horizontal overflow');
      if(toy && !screen.querySelector('.toy-mode-hint:not(.hidden-el)'))errors.push('missing container mode');
      return errors;
    }).toString()+')('+allowScroll+','+toy+')');
    assert.deepEqual(report,[],tag+' '+JSON.stringify(report));
  };
  const sizes=[[390,844],[320,568],[568,320],[667,375],[844,390],[820,580],[768,1024],[1024,600],[1280,800]];
  for(const [w,h] of sizes){
    await size(w,h,w<1000);
    await audit('note '+w+'x'+h,true);
  }
  assert.ok(await E('!!document.querySelector(".save-note-actions button")'));
  await E('document.querySelector(".save-note-actions button").click();document.activeElement.blur();true');
  for(const [w,h] of sizes){
    await size(w,h,w<1000);
    await audit('menu '+w+'x'+h,false);
  }
  console.log('PASS',sizes.length,'viewports with and without save reminder');

  await E('CM.ui.showSettings();true');
  await clock([2027,0,2,0,1]);
  assert.ok(await E('!CM.ui.screen.classList.contains("start")'));
  await E('CM.ui.showStart(null,true);true');
  assert.ok(await yearIs(0));
  await clock([2027,0,1,16]);
  for(const lang of ['en','zh-TW','zh-CN']){
    await E('CM.Settings.set("language","'+lang+'"); CM.ui.showStart(null,true); true');
    const greeting=await E('document.querySelector(".start-motto").textContent');
    assert.match(greeting,lang==='en'? /Happy New Year, 2027!The first train/ : lang==='zh-TW'? /元旦快樂/ : /元旦快乐/);
    await size(390,844);
    await audit(lang,true);
  }
  await motion('no-preference');
  await E('CM.ui.showStart(null,true);true');
  assert.equal(await E('!!document.querySelector(".ny-depart")'),false);
  assert.equal(await E('window.trainRuns'),1);
  console.log('PASS language, settings, no replay');

  if (process.env.CM_YEAR_SHOTS) {
    await size(1440,900,false);
    await theme('light');await snap('desktop-light');
    await theme('dark');await snap('desktop-dark');
    await size(390,844,true,2);await snap('mobile-dark');
    await theme('light');await snap('mobile-light');
    await size(844,390,true,2);await snap('landscape-light');
    await theme('dark');await snap('landscape-dark');
    await clock([2028,0,1,11],'visibilitychange');
    await until('!document.querySelector(".ny-depart")',10000);
    assert.ok(await yearIs(2028));
    await size(390,844,true,2);await snap('2028');
  }
  if(toy){
    // The launch film covers the title. Even with membership, the departure is visible once.
    await motion('no-preference');
    await size(390,844);
    await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+ (function(){
      const Real=Date, epoch=new Real(2027,0,1,10).getTime();
      window.Date=class extends Real{constructor(...args){super(...(args.length?args:[epoch+performance.now()]));}};
      const mock=window.toy, supports=mock.isSupport;
      mock.isSupport=async k=>k==='getChargeUnlock'||supports(k);
      mock.getChargeUnlock=async()=>({status:'ok',data:{unlocked:true}});
      window.trainRuns=0;
      document.addEventListener('animationstart',e=>{if(e.animationName==='nyTrain')window.trainRuns++;});
    }).toString()+')()'});
    await E('window.oldDocument=true');
    await send('Page.reload');
    await wait(450);
    await until('!window.oldDocument && !!document.getElementById("intro") && !!document.querySelector(".ny-train")',20000);
    assert.ok(await E('getComputedStyle(document.querySelector(".ny-train")).animationPlayState==="paused" && !window.trainRuns'));
    await until('!document.getElementById("intro") && window.trainRuns===1',14000);
    await until('!document.querySelector(".ny-depart")',10000);
    assert.ok(await yearIs(2027));
    console.log('PASS member intro finishes before the first train departs');
  }
}
