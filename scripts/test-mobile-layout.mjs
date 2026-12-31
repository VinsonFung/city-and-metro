// Real Chromium hit-testing in an isolated profile; never opens player storage.
import os from 'node:os';import {fileURLToPath} from 'node:url';import fs from 'node:fs/promises';import path from 'node:path';import http from 'node:http';import {spawn} from 'node:child_process';
const candidates=[process.env.CM_BROWSER,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);let browser;for(const p of candidates){try{await fs.access(p);browser=p;break;}catch{}}if(!browser)throw Error('No Chromium browser found. Set CM_BROWSER to its executable path.');
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url))),tempRoot=os.tmpdir(),task=await fs.mkdtemp(path.join(tempRoot,'city-metro-mobile-')),profile=path.join(task,'profile');await fs.mkdir(profile);const output=process.env.CM_MOBILE_OUTPUT&&path.resolve(process.env.CM_MOBILE_OUTPUT);if(output)await fs.mkdir(output,{recursive:true});
const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!f.startsWith(root+path.sep))throw Error('outside');const b=await fs.readFile(f);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.json':'application/json'})[path.extname(f)]||'application/octet-stream');res.end(b);}catch{res.writeHead(404);res.end();}});await new Promise((r,j)=>server.once('error',j).listen(0,'127.0.0.1',r));
const edge=spawn(browser,['--headless=new','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile],{windowsHide:true,stdio:'ignore'}),delay=ms=>new Promise(r=>setTimeout(r,ms));let ws,send;
try{let port;for(let i=0;i<100;i++){try{port=Number((await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{}await delay(100);}if(!port)throw Error('No debug port');const target=await(await fetch('http://127.0.0.1:'+port+'/json/new?'+encodeURIComponent('http://127.0.0.1:'+server.address().port+'/'),{method:'PUT'})).json();ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});let seq=0;const waiting=new Map(),errors=[];
ws.onclose=()=>{for(const w of waiting.values()){clearTimeout(w.timer);w.bad(Error('Browser closed'));}waiting.clear();};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const w=waiting.get(m.id);if(w){clearTimeout(w.timer);waiting.delete(m.id);m.error?w.bad(Error(JSON.stringify(m.error))):w.ok(m.result);}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);else if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(m.params.args.map(a=>a.description||a.value).join(' '));};
send=(method,params={})=>new Promise((ok,bad)=>{const id=++seq,timer=setTimeout(()=>{waiting.delete(id);bad(Error('CDP timeout '+method));},90000);waiting.set(id,{ok,bad,timer});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async exp=>{const r=await send('Runtime.evaluate',{expression:exp,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
const until=async(exp,ms=120000)=>{const start=Date.now();while(Date.now()-start<ms){if(await evaluate(exp))return;await delay(150);}throw Error('Wait '+exp+' '+errors.join('\n'));};
const screenshot=async(name)=>{if(output)await fs.writeFile(path.join(output,name+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));};
await send('Runtime.enable');await send('Page.enable');await send('Emulation.setFocusEmulationEnabled',{enabled:true});await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await send('Emulation.setTouchEmulationEnabled',{enabled:true});await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await until('!!window.CM?.ui&&!!document.querySelector(".start-menu")');await evaluate('CM.Settings.set("autosave",false);CM.Settings.set("sound",false);CM.newGame({map:"bj",mode:"challenge",seed:19900101});true');await until('!CM.isLoading()&&!!CM.game&&!CM.game.pending');await evaluate('CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);CM.ui.toasts.replaceChildren();CM.ui.clearCelebrations();true');
await runMobileChecks({evaluate,send,until,screenshot,delay,task,fs,path});if(output)await fs.copyFile(path.join(task,'report.json'),path.join(output,'report.json'));
if(errors.length)throw Error('Browser errors:\n'+[...new Set(errors)].join('\n'));console.log('PASS isolated Edge browser checks');
}catch(error){if(output&&send){try{const shot=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(output,'failure.png'),Buffer.from(shot.data,'base64'));}catch{}}throw error;}finally{if(send)await Promise.race([send('Browser.close').catch(()=>{}),delay(1500)]);if(ws)ws.close();edge.kill();server.closeAllConnections();await new Promise(r=>server.close(r));if(path.dirname(task)!==tempRoot||!path.basename(task).startsWith('city-metro-mobile-')||(await fs.lstat(task)).isSymbolicLink())throw Error('Refusing to clean an unexpected profile path');await fs.rm(task,{recursive:true,force:true,maxRetries:6,retryDelay:100});}

async function runMobileChecks({evaluate:E,send,screenshot,delay,task,fs,path,until}){
 const inputOnly=!!(process.env.CM_MOBILE_INPUT_ONLY||process.env.CM_MOBILE_PATCH_ONLY),report={scope:process.env.CM_MOBILE_PATCH_ONLY?'patch and input':inputOnly?'input':process.env.CM_MOBILE_FAST?'panels and input':'all',groups:[],states:0,hits:0};
 await E('(()=>{const s=document.createElement("style");s.id="mobile-test-motion";s.textContent="*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}";document.head.appendChild(s);return true})()');
 await E(`window.mobileAudit=function(selector,required){const ui=CM.ui,v=ui.viewport(),out={hits:0,bad:[]},rname=e=>e.getAttribute('data-act')||e.getAttribute('aria-label')||e.getAttribute('data-tip')||e.textContent.trim().slice(0,30);for(const e of document.querySelectorAll(selector)){if(e.disabled)continue;let visible=true;for(let p=e;p;p=p.parentElement){const s=getComputedStyle(p);if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)===0){visible=false;break;}}const r=e.getBoundingClientRect(),must=e.matches(required||':not(*)');if(!visible||!r.width||!r.height){if(must)out.bad.push({name:rname(e),reason:'hidden'});continue;}let a={left:Math.max(r.left,v.left),top:Math.max(r.top,v.top),right:Math.min(r.right,v.right),bottom:Math.min(r.bottom,v.bottom)};const modal=e.closest('dialog:modal');for(let p=e.parentElement;p&&p!==modal?.parentElement;p=p.parentElement){const s=getComputedStyle(p),b=p.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(s.overflowX)){a.left=Math.max(a.left,b.left);a.right=Math.min(a.right,b.right);}if(/auto|scroll|hidden|clip/.test(s.overflowY)){a.top=Math.max(a.top,b.top);a.bottom=Math.min(a.bottom,b.bottom);}}if(a.right-a.left<8||a.bottom-a.top<8){if(must)out.bad.push({name:rname(e),reason:'outside',r:[r.x,r.y,r.width,r.height]});continue;}if(must&&(a.right-a.left<r.width-1||a.bottom-a.top<r.height-1))out.bad.push({name:rname(e),reason:'clipped',r:[r.x,r.y,r.width,r.height],a});const n=document.elementFromPoint((a.left+a.right)/2,(a.top+a.bottom)/2);out.hits++;if(n!==e&&!e.contains(n))out.bad.push({name:rname(e),reason:'covered',point:[(a.left+a.right)/2,(a.top+a.bottom)/2],a,by:n?.closest('button,aside,nav,#layerPanel')?.outerHTML.slice(0,150)||n?.tagName,r:[r.x,r.y,r.width,r.height]});}if(selector.includes('#coach')){const c=document.getElementById('coach'),t=document.getElementById('coachTip');if(c&&t&&getComputedStyle(t).visibility!=='hidden'&&getComputedStyle(t).display!=='none'){const a=c.getBoundingClientRect(),b=t.getBoundingClientRect();if(a.width&&b.width&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)out.bad.push({name:'tutorial hint',reason:'covers tutorial card'});}}if(selector.includes('#hudTop')){const x=ui.pills.money.v,r=x.getBoundingClientRect(),m=ui.top.querySelector('.metrics').getBoundingClientRect();if(r.width&&(x.scrollWidth>x.clientWidth+1||r.right>m.right+1||r.left<m.left-1))out.bad.push({name:'funds text',reason:'clipped',width:x.clientWidth,needed:x.scrollWidth});}if(selector.includes('#hudTop')){const sb=ui.scaleBar;if(sb&&sb.offsetWidth&&getComputedStyle(sb).opacity!=='0'&&getComputedStyle(sb).visibility!=='hidden'){const a=sb.getBoundingClientRect();for(const b of document.querySelectorAll('#toolbar,.br-dock,#hudTop,#rightPanel,#coach,#legendCard,#dock')){const st=getComputedStyle(b);if(st.display==='none'||st.visibility==='hidden'||st.opacity==='0')continue;const r=b.getBoundingClientRect();if(r.width&&r.height&&a.left<r.right-1&&a.right>r.left+1&&a.top<r.bottom-1&&a.bottom>r.top+1)out.bad.push({name:'scale bar',reason:'overlaps '+b.id});}}}return out};true`);
 const audit=async(label,sel='#hudTop button,#toolbar button,.br-dock button,#dock button',must='#toolbar button,.br-dock button')=>{let r=await E('mobileAudit('+JSON.stringify(sel)+','+JSON.stringify(must)+')');if(r.bad.length){await delay(350);r=await E('mobileAudit('+JSON.stringify(sel)+','+JSON.stringify(must)+')');}report.states++;report.hits+=r.hits;if(r.bad.length){await screenshot('failure');throw Error(label+' '+JSON.stringify(r.bad));}};
 const tap=async(exp)=>{const p=await E('(()=>{const r=('+exp+').getBoundingClientRect();const p={x:r.x+r.width/2,y:r.y+r.height/2},n=document.elementFromPoint(p.x,p.y);if(!r.width||!r.height||!(n===('+exp+')||('+exp+').contains(n)))throw Error("Touch target covered: "+('+JSON.stringify(exp)+')+" by "+n?.outerHTML.slice(0,160));return p})()');await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await delay(80);};
 const wait=async()=>{await send('Page.bringToFront');await E('CM.ui.layoutHud();CM.ui.measureLayout();true');await delay(180);await E('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))');};
 const sizes=[[320,568],[360,740],[375,667],[390,844],[430,932],[568,320],[667,375],[844,390]],langs=['zh-CN','zh-TW','en'];
 if(process.env.CM_MOBILE_TUTORIAL_ONLY){
  report.scope='tutorial';
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await E('document.getElementById("mobile-test-motion").remove();true');
  return checkTutorial();
 }
 await runBuildOptionsChecks({E,send,tap,wait,audit,delay});
 if(process.env.CM_MOBILE_GESTURES_ONLY){await runGestureChecks({E,send,tap,wait,audit,delay,until});await fs.writeFile(path.join(task,'report.json'),JSON.stringify(report));return;}
 await runGestureChecks({E,send,tap,wait,audit,delay,until});
 await runNewsChecks({E,send,tap,wait,audit,screenshot,langs});
 if(!process.env.CM_MOBILE_FAST&&!inputOnly)for(const lang of langs)for(const scale of [.9,1,1.15]){
  for(const[w,h]of sizes){await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:true});await E('CM.Settings.set("language",'+JSON.stringify(lang)+');CM.Settings.set("uiScale",'+scale+');CM.ui.closePanel(true);CM.ui.tools.setTool("select");CM.ui.toasts.replaceChildren();true');await wait();await audit([lang,scale,w,h,'base'].join('/'));report.groups.push({lang,scale,w,h});
   if (scale===1 && h>w && w>=360) {
    const hud=await E(`(()=>{
     const u=CM.ui,date=u.pills.date.v,era=u.top.querySelector('.erachip .v'),speed=u.top.querySelector('.speed');
     const fits=e=>!e||e.scrollWidth<=e.clientWidth+1 && e.scrollHeight<=e.clientHeight+1;
     const row=e=>e.getBoundingClientRect().top;
     return {height:u.top.getBoundingClientRect().height,oneRow:Math.abs(row(date)-row(speed))<15,
       labels:fits(date)&&fits(era),tap:u.toolbar.querySelector('.tbtn').getBoundingClientRect().height};
    })()`);
    if(!hud.oneRow || hud.height>100 || !hud.labels || hud.tap<43.5)throw Error('Mobile time and build controls '+lang+'/'+w+' '+JSON.stringify(hud));
   }
   if(lang==='zh-CN'&&scale===1&&w===390)await screenshot('after-390');
  }
  console.log('PASS base HUD',lang,scale);
 }
 // Real draft and construction options must leave navigation and confirmation reachable.
 await E('window.layoutStation=Object.keys(CM.game.net.stations)[0];CM.game.edit(n=>{const s=n.stations[layoutStation];s.size=s.size==="L"?"M":"L"});true');
 if(!inputOnly)for(const lang of langs)for(const scale of [1,1.15])for(const[w,h]of sizes){
  await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:true});await E('CM.Settings.set("language",'+JSON.stringify(lang)+');CM.Settings.set("uiScale",'+scale+');CM.ui.closePanel(true);CM.ui.toasts.replaceChildren();CM.ui.tools.setTool("line");true');await wait();await audit([lang,scale,w,h,'draft'].join('/'),'#hudTop button,#toolbar button,.br-dock button,#draftbar button,#toolopts button','#toolbar button,.br-dock button,#draftbar button');
  await E('CM.ui.openPage("station",layoutStation,{root:true});true');await wait();await audit([lang,scale,w,h,'station drawer'].join('/'),'#toolbar button,#draftbar button,#rightPanel .p-head button','#toolbar button,#draftbar button,#rightPanel .p-head button:last-child');
  await E('CM.ui.closePanel(true);CM.ui.toggleLayerPanel(true);true');await wait();await audit([lang,scale,w,h,'layers'].join('/'),'#toolbar button,#draftbar button,#layerPanel button','#toolbar button,#draftbar button');await E('CM.ui.layerPanel.scrollTop=CM.ui.layerPanel.scrollHeight;true');await audit('layer tools at bottom','#layerPanel button');await E('CM.ui.toggleLayerPanel(false);true');
 }
 if(!inputOnly)console.log('PASS draft, details and layers');
 await E('CM.game.cancelDraft();CM.ui.tools.setTool("select");CM.ui.closePanel(true);true');
 // Overload reminders open the task inbox, where all actions remain reachable.
 if(!inputOnly){
  await E('window.originalOpsScan=CM.OpsAlerts.scan;window.layoutAlert={key:"s:layout",kind:"station",id:layoutStation,level:"bad",title:"车站持续过载",sub:"高峰负荷超过设计容量，需要升级或分流"};CM.OpsAlerts.scan=()=>[layoutAlert];CM.game.opsNote={streak:{"s:layout":2},snooze:{},lastPop:0,ym:CM.game.ym()};true');
  for(const lang of langs)for(const[w,h]of[[320,568],[390,844],[568,320],[844,390]]){
   await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:true});
   await E('CM.Settings.set("language",'+JSON.stringify(lang)+');CM.Settings.set("uiScale",1.15);CM.ui.toasts.replaceChildren();CM.ui.showOpsPop(layoutAlert);true');
   await wait();await audit([lang,w,h,'overload reminder'].join('/'),'#toolbar button,.br-dock button,.toast-act','#toolbar button,.br-dock button');
   await tap('document.querySelector(".toast-act")');
   if(!await E('CM.ui.taskTab==="todo"&&!!document.querySelector(".td-item.lv-urgent .td-acts button")'))throw Error('Overload did not open the task inbox');
   await wait();await audit('overload inbox actions','.td-acts button');
   await E('CM.ui.closePanel(true);true');
  }
  await E('CM.OpsAlerts.scan=window.originalOpsScan;delete window.originalOpsScan;delete window.layoutAlert;delete CM.game.opsNote;CM.ui._todoCnt=null;true');
  console.log('PASS overload reminder and task inbox actions');
 }
 await send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:1,mobile:true});await E('CM.Settings.set("language","en");CM.Settings.set("uiScale",1.15);for(const[k,v]of Object.entries({"--safe-top":"24px","--safe-bottom":"24px","--safe-left":"18px","--safe-right":"18px"}))document.documentElement.style.setProperty(k,v);true');await wait();await audit('safe area with enlarged UI');await screenshot('after-safe-area');
 await E('for(const k of ["--safe-top","--safe-bottom","--safe-left","--safe-right"])document.documentElement.style.removeProperty(k);CM.Settings.set("uiScale",1);true');
 // App switches and immersive restore are real pointer targets.
 await wait();for(const t of ['edit','demolish','select']){await tap('CM.ui.tbtns.'+t);if(!await E('CM.ui.tools.tool==='+JSON.stringify(t)))throw Error('Native touch did not select '+t);}for(const type of ['opsDock','satDock']){await tap('CM.ui.'+type);await delay(100);const app=type==='opsDock'?'opsApp':'voApp';if(!await E('!!CM.ui.'+app))throw Error('App did not open: '+app);if(app==="opsApp"){await E('(()=>{const app=CM.ui.opsApp.el;window.modalButtons=Array.from(app.querySelectorAll("button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href],[tabindex]")).filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden");modalButtons.at(-1).focus();return true})()');await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab"});if(!await E('document.activeElement===modalButtons[0]'))throw Error("App Tab escaped into map controls");}await E('CM.ui.'+app+'.close(null,true);true');}
 await E('CM.ui.openPage("station",layoutStation,{root:true});CM.ui.rTitle.click();true');await send('Emulation.setDeviceMetricsOverride',{width:375,height:400,deviceScaleFactor:1,mobile:true});await wait();await audit('name editing with reduced viewport','#rightPanel .p-head button,#rightPanel input');if(await E('!!CM.ui.brDock.offsetHeight'))throw Error('App dock covers keyboard editing');await E('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));CM.ui.closePanel(true);true');await send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:1,mobile:true});await wait();
 await E('const tr=CM.agents.trains.find(t=>!t.dying&&t.g);if(!tr)throw Error("No train to follow");CM.Follow.start(tr);true');
 for (const [width,height] of [[375,667],[568,320],[320,568]]) {
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  await wait();await delay(300);
  await audit('following controls '+width,'#followCard button','#followCard .fc-acts .fc-ib');
  if(await E('!!(CM.ui.brDock.offsetHeight||CM.ui.dock.offsetHeight)'))throw Error('Map controls cover train card');
  const track=await E('(()=>{const card=document.querySelector("#followCard"),stops=[...card.querySelectorAll(".fp-st")],x=parseFloat(card.querySelector(".fp-train")?.style.left);return {n:stops.length,x,overflow:card.scrollWidth>card.clientWidth+1,here:!!card.querySelector(".fp-st.here,.fp-st.next")}})()');
  if(track.n<2||track.n>9||!(track.x>=0&&track.x<=100)||track.overflow||!track.here)throw Error('Train display '+width+JSON.stringify(track));
 }
 await tap('document.querySelector("#followCard [aria-pressed]")');await wait();
 if(await E('document.querySelector("#followCard [aria-pressed]").getAttribute("aria-pressed")!=="false"'))throw Error('Automatic underground toggle');
 if(await E('CM.agents.trains.filter(t=>!t.dying&&t.g?.rt.lineId===tr.g.rt.lineId).length>1')){
  await tap('document.querySelectorAll("#followCard .fc-ib")[1]');await wait();
  if(await E('!CM.R.follow||CM.R.follow===tr||CM.R.follow.g.rt.lineId!==tr.g.rt.lineId'))throw Error('Cycle to next train');
  await tap('document.querySelectorAll("#followCard .fc-ib")[0]');await wait();
  if(!await E('CM.R.follow===tr'))throw Error('Cycle to previous train');
 }
 await tap('document.querySelector("#followCard .fc-acts button:last-child")');await wait();
 await tap('document.querySelector("#followCard .fc-restore")');await wait();
 await tap('document.querySelector("#followCard .fc-acts button:first-child")');await wait();
 if(await E('CM.Follow.active()||!!document.getElementById("followCard")'))throw Error('Exit follow failed');
 if(!await E('CM.ui.brDock.offsetHeight>0&&CM.ui.dock.offsetHeight>0'))throw Error('Map controls missing after exiting train follow');
 await send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:1,mobile:true});
 for(const view of ['line','station']){
  await E('CM.ui.openOpsApp("'+view+'s", Object.keys(CM.game.net.'+view+'s)[0]);true');await wait();
  const n=await E('document.querySelectorAll(".mc-dh .iconbtn[aria-label][data-tip]").length');
  if(n<(view==='line'?2:1))throw Error('Missing management actions '+view+' '+n);
  await audit('management actions '+view,'.mc-dh .iconbtn','.mc-dh .iconbtn');
  await E('CM.ui.opsApp.close(null,true);true');await wait();
 }
 await E('CM.ui.toggleImmersive(true);true');await wait();await audit('immersive restore','#immExit','#immExit');
 if(await E('!!(CM.ui.brDock.offsetHeight||CM.ui.dock.offsetHeight)'))throw Error('Footer visible in immersive mode');
 if(!await E('CM.ui.immHintEl.getBoundingClientRect().top>=CM.ui.immExit.getBoundingClientRect().bottom&&CM.ui.immExit.lastElementChild.scrollWidth<=CM.ui.immExit.lastElementChild.clientWidth+1'))throw Error('Immersive hint overlaps or clips restore button');
 await tap('CM.ui.immExit');await wait();await audit('restored HUD');
 console.log('PASS train follow, unobstructed controls, immersive mode and touch restore');

 // Native input with the game's normal animation preference.
 await E('document.getElementById("mobile-test-motion").remove();CM.Settings.set("language","zh-CN");CM.ui.closePanel(true);true');await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await wait();await delay(500);
 for(const t of ['edit','demolish','select']){await tap('CM.ui.tbtns.'+t);if(!await E('CM.ui.tools.tool==='+JSON.stringify(t)))throw Error('Animated touch failed: '+t);}await tap('CM.ui.opsDock');await until('!!CM.ui.opsApp&&!CM.ui.opsApp.el.getAnimations().some(a=>a.playState==="running")');await delay(150);await tap('document.querySelector(".mc-exit")');await delay(350);if(await E('!!CM.ui.opsApp'))throw Error('Native app exit failed');await until('!document.querySelector(\".mc-app\")&&Number(getComputedStyle(CM.ui.opsDock).opacity)>.99',5000);await audit('normal animation HUD');
 // 地铁芯会将提示移入自身窗口。退出时 HUD 的推荐目标不能从时间栏上方滑过。
 for(const [width,height] of [[390,844],[844,390]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await wait();
  const exitOverlap=await E(`(async()=>{
    const u=CM.ui,frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    u.openOpsApp('lines'); await frame(); await frame();
    u.opsApp.close(null,true);
    for(let i=0;i<5;i++){
      await frame();
      const chip=document.querySelector('#feed .dv-hud');
      if(!chip||!chip.getClientRects().length)continue;
      for(const b of u.top.querySelectorAll('button:not([disabled])')){
        const r=b.getBoundingClientRect();
        if(!r.width||!r.height)continue;
        if(chip.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))return b.dataset.act||b.textContent||'HUD';
      }
    }
    return null;
  })()`);
  if(exitOverlap)throw Error('Development goal covered '+exitOverlap+' on app exit '+width);
 }
 console.log('PASS normal animation HUD and immediate Metro Core exit without overlapping time controls');
 if(!process.env.CM_MOBILE_INPUT_ONLY)await runPatchChecks({E,send,tap,wait,audit,until,delay,screenshot,report});
 await checkTutorial();
 async function checkTutorial(){
 // Check the real opening card, then the collapsed and expanded controls in both orientations.
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await E('CM.newGame({map:"tutorial",mode:"free",tutorial:true,seed:20000101});true');await until('!CM.isLoading()&&CM.game?.tutorial');await until('!!document.querySelector("#screen:not(.hidden) .qw-start .qw-story .primary")');await E('document.querySelector(".qw-start .qw-story .primary").scrollIntoView({block:"center"});true');await delay(200);await tap('document.querySelector(".qw-start .qw-story .primary")');await until('CM.ui.screen.classList.contains("hidden")');await E('CM.ui.toasts.replaceChildren();true');
 for(const lang of ['zh-CN','en'])for(const[w,h]of[[320,568],[375,667],[568,320]]){await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:true});await E('CM.Settings.set("language",'+JSON.stringify(lang)+');CM.Settings.set("uiScale",1.15);true');await wait();await audit('tutorial '+lang+'/'+w+'/'+h,'#hudTop button,#toolbar button,.br-dock button,#coach button','#toolbar button,.br-dock button');await E('(()=>{const c=document.getElementById("coach");if(c)c.scrollTop=c.scrollHeight;return true})()');await audit('tutorial actions','#coach button','#coach .qw-actionline button');
 await delay(360);await until('!CM.R.cam.fly');
 const banks=await E('[[19.6,25.4],[18.4,15.4]].map(([x,y])=>{const p=CM.R.P(x,y,0,{});return [p.x,p.y,document.elementFromPoint(p.x,p.y)===CM.R.cv]})');
 if(!banks.every(p=>p[2]))throw Error('Tutorial marker covered '+w+'x'+h+' '+JSON.stringify(banks));
 if(lang==='en')await screenshot('after-tutorial-'+w);}
 await runDisplayTutorialChecks({E,send,tap,wait,audit,until:expr=>until(expr,8000),delay});
 await E('CM.Tutorial.detach();CM.ui.closePanel(true);CM.Settings.set("uiScale",1);true');await send('Emulation.setTouchEmulationEnabled',{enabled:false});await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});await wait();await audit('desktop HUD preserved');report.nativeTouch=true;report.animationSmoke=!process.env.CM_MOBILE_TUTORIAL_ONLY;
 report.missing=await E('CM.I18n.missing()');if(report.missing.length)throw Error('Untranslated interface text: '+JSON.stringify(report.missing));
 await fs.writeFile(path.join(task,'report.json'),JSON.stringify(report,null,2));console.log('PASS mobile layout',JSON.stringify({groups:report.groups.length,states:report.states,hits:report.hits}));
 }
}

async function runNewsChecks({E,send,tap,wait,audit,screenshot,langs}) {
  const close = '.card.news > .card-head button';
  const previous = '.news-list > .sec:nth-child(2) .sec-h';
  for (const lang of langs) for (const [width,height] of [[320,568],[568,320]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await E('CM.Settings.set("language",'+JSON.stringify(lang)+');CM.Settings.set("uiScale",1.15);delete CM.ui.open["news-"+CM.NEWS[1].v];CM.ui.showNews();true');
    await wait();
    const notice = await E(`(() => {
      const card = document.querySelector('.card.news');
      const latest = card.querySelector('.news-list > .sec');
      const version = CM.NEWS[0];
      const items = [...latest.querySelectorAll('li')];
      const label = latest.querySelector('.news-t');
      return {
        date: latest.querySelector('.news-d').textContent,
        expectedDate: version.date,
        visibleTitle: label.scrollWidth <= label.clientWidth + 1,
        horizontalFit: card.scrollWidth <= card.clientWidth + 1,
        translated: items.length === 6 && items.every((item, i) => item.textContent === CM.I18n.text(version.items[i]))
      };
    })()`);
    if (notice.date !== notice.expectedDate || !notice.visibleTitle || !notice.horizontalFit || !notice.translated) {
      throw Error('Release notes '+lang+'/'+width+' '+JSON.stringify(notice));
    }
    await audit('news open '+lang+'/'+width,close,close);
    await E('document.querySelector('+JSON.stringify(previous)+').scrollIntoView({block:"center"});true');
    await wait();
    await audit('news history '+lang+'/'+width,close+','+previous,close+','+previous);
    await tap('document.querySelector('+JSON.stringify(previous)+')');
    if (!await E('document.querySelector('+JSON.stringify(previous)+').closest(".sec").classList.contains("open")')) {
      throw Error('Previous release notes did not expand');
    }
    if (lang === 'en') await screenshot('news-'+width);
    await tap('document.querySelector('+JSON.stringify(close)+')');
  }
  console.log('PASS release notes date, three languages, scrolling, expansion and close in portrait and landscape');
}

async function runPatchChecks({E,send,tap,wait,audit,until,delay,screenshot,report}) {
  for(const lang of ['zh-CN','zh-TW','en']) for(const [width,height] of [[320,568],[375,667],[568,320]]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await E('CM.Settings.set("language",'+JSON.stringify(lang)+');CM.Settings.set("uiScale",1.15);CM.ui.closePanel(true);CM.ui.showTrainShop(null,null,"车辆段",8);true');
    await wait();
    await audit('patch shop '+lang+'/'+width,'#screen button',':not(*)');
    await E('document.querySelector(".fo-qty").scrollIntoView({block:"center"});true');
    await delay(150);
    await audit('patch quantity '+lang+'/'+width,'#screen .fo-buy button,#screen .fo-qty','#screen .fo-qty');
    if(lang==='en'&&width===320)await screenshot('patch-quantity-320');
    await E('document.querySelector("#screen .modal-actions .primary").scrollIntoView({block:"center"});true');
    await audit('patch purchase action','#screen .modal-actions button','#screen .modal-actions button');
    await tap('document.querySelector("#screen .modal-actions button")');
    // On a busy renderer the browser can dispatch the purchase dialog's click after touchend.
    await until('CM.ui.screen.classList.contains("hidden")',5000);
    await E('CM.ui.showFleetAlloc();true');await wait();
    await until('!CM.ui.screen.getAnimations({subtree:true}).some(a=>a.playState==="running"&&Number.isFinite(a.effect.getTiming().iterations))',8000);
    await E('document.querySelector("#screen .modal-actions").scrollIntoView({block:"center"});true');
    await audit('patch allocation '+lang+'/'+width,'#screen button','#screen .modal-actions button');
    await E('CM.ui.closeScreen();CM.ui.openOpsApp("fare");true');await wait();
    await until('!CM.ui.right.getAnimations({subtree:true}).some(a=>a.playState==="running"&&Number.isFinite(a.effect.getTiming().iterations))');
    await E('window.patchFareSwitch=Array.from(document.querySelectorAll(".mc-app [role=switch]")).find(b=>b.getAttribute("aria-label")===CM.I18n.text("随物价自动调价"));if(!patchFareSwitch)throw Error("Missing fare switch");patchFareSwitch.scrollIntoView({block:"center"});true');
    await wait();
    // Traffic publication can redraw an open finance page; scroll the current control after its layout settles.
    await E('window.patchFareSwitch=document.querySelector(".mc-app [role=switch]");patchFareSwitch.scrollIntoView({block:"center"});true');
    await delay(150);await audit('patch fare switch '+lang+'/'+width,'.mc-app button[role=switch]','.mc-app button[role=switch]');
    const previous=await E('!!CM.game.econ.fareAuto');
    await tap('patchFareSwitch');if(await E('!!CM.game.econ.fareAuto')===previous)throw Error('Fare indexing touch did not change preference');
    await tap('patchFareSwitch');
    await E('CM.ui.opsApp.close(null,true);CM.ui.closePanel(true);CM.ui.toasts.replaceChildren();true');await wait();
    // Wait for the same dock fade-in as the normal app exit before checking real hit targets.
    await until('!document.querySelector(".mc-app")&&Number(getComputedStyle(CM.ui.opsDock).opacity)>.99',5000);
    await audit('patch restored map '+lang+'/'+width);
    await E('CM.ui.tools.setTool("line");true');await wait();
    await audit('patch construction labels '+lang+'/'+width,'#hudTop button,#toolbar button,.br-dock button,#toolopts button');
    await E('CM.ui.tools.setTool("select");true');
  }
  console.log('PASS patch train/finance controls in three languages and portrait/landscape');

  // Purchase, allocate and partially sell through the real dialogs and native touch/typing.
  await send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:1,mobile:true});
  await E('CM.Settings.set("language","en");CM.Settings.set("uiScale",1);window.patchBefore={funds:CM.game.econ.funds,capex:CM.game.econ.capex,ids:CM.game.fleet.trains.map(t=>t.id)};CM.ui.showTrainShop(null,null,"车辆段",8);true');await wait();
  await E('document.querySelector(".fo-buy .seg-ctl button").scrollIntoView({block:"center"});true');
  await tap('document.querySelector(".fo-buy .seg-ctl button")');
  await E('const q=document.querySelector(".fo-qty");q.scrollIntoView({block:"center"});q.focus();q.select();true');
  await send('Input.insertText',{text:'7'});
  await E('document.querySelector(".fo-qty").blur();document.querySelector("#screen .modal-actions .primary").scrollIntoView({block:"center"});true');
  await tap('document.querySelector("#screen .modal-actions .primary")');
  await E('CM.ui.closeScreen();window.patchBought=CM.game.fleet.trains.filter(t=>!patchBefore.ids.includes(t.id));if(patchBought.length!==7)throw Error("Typed purchase quantity was not used");const expected=CM.Fleet.price(CM.game,CM.Fleet.model(patchBought[0].model),patchBought[0].cars,CM.game.clock.y)*7;const grant=Math.min(expected,Math.max(0,patchBefore.capex));if(Math.abs(patchBefore.funds-CM.game.econ.funds-(expected-grant))>.00001||Math.abs(patchBefore.capex-CM.game.econ.capex-grant)>.00001)throw Error("Purchase charge does not match quantity "+JSON.stringify({expected,grant,cash:patchBefore.funds-CM.game.econ.funds,capital:patchBefore.capex-CM.game.econ.capex}));window.patchPlan=CM.Fleet.allocPlan(CM.game);CM.ui.showFleetAlloc();true');
  await wait();
  if(await E('patchPlan.moved>0')) {
    await E('document.querySelector("#screen .modal-actions .primary").scrollIntoView({block:"center"});true');
    await tap('document.querySelector("#screen .modal-actions .primary")');
    if(await E('patchBought.filter(t=>t.line).length')!==await E('patchPlan.moved'))throw Error('Allocation confirmation did not apply the preview');
  } else await E('CM.ui.closeScreen();true');
  await E('window.patchSellValue=patchBought.slice(0,2).reduce((v,t)=>v+CM.Fleet.residual(CM.game,t),0);window.patchSaleFunds=CM.game.econ.funds;CM.ui.showTrainSell({m:CM.Fleet.model(patchBought[0].model),cars:patchBought[0].cars,ids:patchBought.map(t=>t.id)},()=>{});true');await wait();
  await E('(()=>{const q=document.querySelector(".fo-qty");q.focus();q.select();return true})()');await send('Input.insertText',{text:'2'});
  await E('document.querySelector(".fo-qty").blur();document.querySelector("#screen .modal-actions .primary").scrollIntoView({block:"center"});true');await tap('document.querySelector("#screen .modal-actions .primary")');
  await E('if(patchBought.filter(t=>CM.game.fleet.trains.some(x=>x.id===t.id)).length!==5)throw Error("Partial sale sold the wrong quantity");if(Math.abs(CM.game.econ.funds-patchSaleFunds-patchSellValue)>.00001)throw Error("Residual sale cash is inconsistent");CM.game.fleet.autoAlloc=true;CM.game.econ.setFareAuto(true,CM.game.clock.y);window.patchSavedFunds=CM.game.econ.funds;true');
  await E('(async()=>{const r=await CM.Save.save(CM.game,"manual",{label:"v2.5.1 browser regression"});if(!r.ok)throw Error(r.error);if(CM.Save.slotInfo(r.slotId).store!=="idb")throw Error("Browser save did not use IndexedDB");const payload=await CM.Save.load(r.slotId);if(!payload.fleet.autoAlloc||!payload.econ.fareAuto)throw Error("New preferences missing from save");CM.loadGame(payload);return true})()');
  await until('!CM.isLoading()&&!!CM.game?.fleet?.autoAlloc');
  await E('CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);if(!CM.game.econ.fareAuto||CM.game.econ.funds!==patchSavedFunds)throw Error("Preferences or funds changed after reload");true');
  report.patchStorage=true;console.log('PASS native quantity purchase/allocation/partial sale and real IndexedDB reload');

  // A scale bar must represent the actual ground distance after both UI and camera transforms.
  for(const view of [52,76])for(const unit of ['km','deg']) {
    await E('CM.Settings.set("uiScale",1.15);CM.Settings.set("grid",true);CM.Settings.set("gridUnit",'+JSON.stringify(unit)+');CM.R.cam.tpitch='+view+';true');
    await until('Math.abs(CM.R.cam.pitch-'+view+')<.1');await wait();
    const check=await E('(()=>{const R=CM.R,b=CM.ui.scaleBar,r=b.querySelector(".sb-b").getBoundingClientRect(),s=b.querySelector(".sb-t").textContent,n=parseFloat(s)*(s.includes("km")?1000:1),a=R.unproject(R.w/2-r.width/2,R.h/2,0),c=R.unproject(R.w/2+r.width/2,R.h/2,0);return{label:n,distance:Math.hypot(a.x-c.x,a.y-c.y)*CM.CFG.CELL_M,geo:CM.Grid.isGeo()}})()');
    if(Math.abs(check.distance-check.label)>check.label*.04)throw Error('Scale bar distance is inaccurate: '+JSON.stringify(check));
    if(check.geo!==(unit==='deg'))throw Error('Grid units were not applied');
    await audit('scale '+view+'/'+unit);
  }
  await E('CM.Settings.set("grid",false);CM.Settings.set("gridUnit","km");CM.Settings.set("uiScale",1);true');
  for(const view of [52,76]) {
    await E('CM.R.cam.tpitch='+view+';(()=>{const a=CM.R.hubModels(CM.game.city,CM.game.year()).find(x=>x.lm.kind==="terminal"&&x.id.startsWith("hbj_pek_"));if(!a)throw Error("Beijing airport terminal missing");CM.R.flyTo(a.x,a.y,64);return true})()');
    await until('!CM.R.cam.fly&&Math.abs(CM.R.cam.pitch-'+view+')<.1');await delay(1000);
    await screenshot('patch-airport-'+view);
  }
  report.patchScale=true;console.log('PASS physical scale in both 3D pitches/grid units and Beijing terminal previews');
}

async function runBuildOptionsChecks({E,send,tap,wait,audit,delay}) {
 const opts='CM.ui.toolopts', finish='#toolopts [data-act="build.finish"]';
 const settings='#mapActions .map-settings',essentials='#toolbar button,#draftbar button,'+settings+','+finish;
 const toggle=async()=>{await tap('document.querySelector('+JSON.stringify(settings)+')');await wait()};
 await E(`(()=>{
  const g=CM.game,ui=CM.ui,t=ui.tools,id=Object.keys(g.net.stations)[0];
  CM.Settings.set("language","en");CM.Settings.set("uiScale",1.15);CM.Settings.set("grid",true);
  g.edit(n=>{const s=n.stations[id];s.size=s.size==="L"?"M":"L";});
  t.setTool("line");t.chain=id;t.lineChoice="new";ui.renderToolOpts();
  ui.openPage("station",id,{root:true});ui.toasts.replaceChildren();return true;
 })()`);
 for(const [width,height,mobile] of [[1000,650,false],[320,568,true],[896,428,true],[568,250,true]]){
  await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});await wait();
  await E('CM.ui.openPage("station",Object.keys(CM.game.net.stations)[0],{root:true});true');await wait();
  const exit='#rightPanel .p-head button:last-child';
  await audit('details with draft '+width,exit+',#draftbar button',exit+',#draftbar button');
  await tap('document.querySelector('+JSON.stringify(exit)+')');await wait();
  await audit('drawing actions '+width,essentials,essentials);
  await toggle();
  if(!await E('CM.ui.mapShell.options&&CM.ui.tools.chain'))throw Error('Lost drawing state');
  const size=await E(`(()=>{
   const e=${opts},r=e.getBoundingClientRect(),toolbar=CM.ui.toolbar.getBoundingClientRect(),draft=CM.ui.draftbar.getBoundingClientRect();
   const rows=Math.max(...Array.from(e.children).filter(n=>n.offsetWidth).map(n=>n.getBoundingClientRect().top))-e.firstElementChild.getBoundingClientRect().top;
   const cost=CM.ui.draftbar.querySelector('.cost'),amount=cost.getBoundingClientRect();
   const amountFits=cost.scrollWidth<=cost.clientWidth+1&&amount.left>=draft.left&&amount.right<=draft.right;
   return {amountFits,width:e.clientWidth,height:r.height,extraWidth:e.scrollWidth-e.clientWidth,extraHeight:e.scrollHeight-e.clientHeight,rowSpan:rows,
    overlap:draft.bottom>r.top+1&&draft.top<r.bottom-1&&draft.left<r.right-1&&draft.right>r.left+1,toolbarGap:toolbar.top-r.bottom,
    hud:[...CM.ui.top.children].map(x=>[x.className,x.getBoundingClientRect().height]),hudBottom:CM.ui.top.getBoundingClientRect().bottom,
    optsTop:r.top,draft:[draft.top,draft.height],panel:[CM.ui.right.getBoundingClientRect().top,CM.ui.right.getBoundingClientRect().bottom]};
  })()`);
  if(!size.amountFits||!size.width||size.height<34||size.extraWidth>1||size.overlap||size.toolbarGap<4||(!mobile&&size.extraHeight>1)||size.rowSpan<20)throw Error('Construction toolbar layout '+width+'×'+height+' '+JSON.stringify(size));
  await audit('open construction options '+width+'×'+height+' '+JSON.stringify(size),'#hudTop button,'+essentials,essentials);
  for(const selector of ['#toolopts [data-point=virtual]','#toolopts [data-act="view.gridSnap"]']){
   await E(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"nearest"});true`);
   await audit('lower construction option '+width+'×'+height,selector,selector);
  }
  await E(`${opts}.scrollTop=0;true`);
  if(mobile&&size.extraHeight>8){
   const point=await E(`(()=>{const r=${opts}.getBoundingClientRect();return{x:r.left+r.width/2,y:r.bottom-10,id:41}})()`);
   await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
   for(let i=1;i<=5;i++)await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,y:point.y-i*16}]});
   await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await delay(280);
   if(!await E(`${opts}.scrollTop>8`))throw Error('Construction options did not scroll by touch');
   const snap='document.querySelector("#toolopts [data-act=\'view.gridSnap\']")';
   await E(`${snap}.scrollIntoView({block:"nearest"});true`);await tap(snap);
   if(!await E(`${opts}.scrollTop>8`))throw Error('Updating a construction option reset its scroll position');
   await E(`${opts}.scrollTop=0;true`);
  }
  await toggle();
  if(!await E('!CM.ui.mapShell.options&&!!CM.ui.tools.chain'))throw Error('Closing options interrupted drawing');
 }
 await tap(`document.querySelector(${JSON.stringify(finish)})`);
 if(await E('!!CM.ui.tools.chain'))throw Error('Finishing from the wrapped toolbar did not end the drawing chain');
 await E('CM.game.cancelDraft();CM.ui.closePanel(true);CM.ui.tools.setTool("select");CM.Settings.set("grid",false);CM.Settings.set("gridSnap",false);CM.ui.toasts.replaceChildren();true');
 console.log('PASS wrapped construction options, draft and toolbar hit targets, short landscape details and touch scrolling');
}

async function runGestureChecks({E,send,tap,wait,audit,delay,until}) {
 const touch=(type,touchPoints)=>send('Input.dispatchTouchEvent',{type,touchPoints});
 await E('CM.ui.closePanel(true);CM.Settings.set("language","en");CM.Settings.set("uiScale",1.15);true');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await wait();
 await runSharedInteractionChecks({E,send,tap,wait,audit,delay,until});
 // A second pointer cancelled over an interface control must not cancel the map's own drag.
 await E('window.mapCancel=CM.ui.tools.cancelDrag;window.cancellations=0;CM.ui.tools.cancelDrag=function(){cancellations++;return mapCancel.call(this)};true');
 await touch('touchStart',[{x:170,y:420,id:11}]);
 await E('CM.ui.opsDock.dispatchEvent(new PointerEvent("pointercancel",{pointerId:77,pointerType:"touch",bubbles:true}));if(cancellations)throw Error("Unrelated touch cancelled map drag");true');
 await touch('touchMove',[{x:190,y:435,id:11}]);await touch('touchEnd',[]);
 await E('CM.ui.tools.cancelDrag=mapCancel;true');
 // Tapping an extension handle can switch the active tool during the pointer event.
 await E('CM.ui.tools.setTool("select");CM.ui.highlightLine=Object.keys(CM.game.net.lines)[0];const T=CM.ui.tools, first=T.extendHandles()[0],s=CM.game.net.stations[first.station];CM.ui.flyTo(s.x,s.y,24);true');
 await until('!CM.R.cam.fly&&!CM.R.cam.tween',45000);
 const handle=await E('(()=>{const h=CM.ui.tools.extendHandles()[0],el=document.elementFromPoint(h.sx,h.sy);if(el!==CM.R.cv)throw Error("Extension test handle is covered "+JSON.stringify([h.sx,h.sy,el?.outerHTML.slice(0,150)]));return {x:h.sx,y:h.sy,id:11}})()');
 await touch('touchStart',[handle]);await touch('touchEnd',[]);
 await E('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
 if(!await E('CM.ui.tools.tool==="line"&&!!CM.ui.tools.chain'))throw Error('Extension tap lost its start station');
 await audit('finish drawing is reachable','#toolopts [data-act="build.finish"]','#toolopts [data-act="build.finish"]');
 await tap('document.querySelector(\'[data-act="build.finish"]\')');
 if(await E('!!CM.ui.tools.chain'))throw Error('Finish did not end the drawing chain');
 await E('CM.ui.tools.setTool("station");window.touchBefore=JSON.stringify(CM.game.draft);window.startZoom=CM.R.cam.tz;true');
 await touch('touchStart',[{x:130,y:360,id:11}]);
 await touch('touchStart',[{x:130,y:360,id:11},{x:250,y:440,id:12}]);
 await touch('touchMove',[{x:90,y:350,id:11},{x:275,y:450,id:12}]);
 await touch('touchEnd',[{x:275,y:450,id:12}]);
 await touch('touchMove',[{x:295,y:465,id:12}]);await touch('touchEnd',[]);
 await delay(180);
 if(!await E('CM.R.cam.tz>startZoom&&JSON.stringify(CM.game.draft)===touchBefore&&!CM.ui.tools.ptr'))throw Error('Pinch did not zoom cleanly in station mode');
 await E('CM.ui.tools.setTool("select");CM.ui.highlightLine=null;CM.ui.toasts.replaceChildren();true');
 // With three touch points, swapping the leading finger must not introduce a zoom jump.
 await E('CM.ui.openNetMap();true');await wait();
 await E('window.nmBefore=document.querySelector(".nm-canvas .nm-svg").getAttribute("viewBox");true');
 await touch('touchStart',[{x:130,y:405,id:11}]);
 await touch('touchStart',[{x:130,y:405,id:11},{x:240,y:405,id:12}]);
 await touch('touchMove',[{x:105,y:405,id:11},{x:265,y:405,id:12}]);
 await delay(440);
 const nmWidth=await E('Number(document.querySelector(".nm-canvas .nm-svg").getAttribute("viewBox").split(" ")[2])');
 const before=await E('Number(nmBefore.split(" ")[2])');if(!(nmWidth<before))throw Error('Diagram pinch did not zoom in');
 await touch('touchStart',[{x:105,y:405,id:11},{x:265,y:405,id:12},{x:260,y:640,id:13}]);
 await touch('touchEnd',[{x:265,y:405,id:12},{x:260,y:640,id:13}]);
 await touch('touchMove',[{x:265,y:405,id:12},{x:261,y:640,id:13}]);
 await touch('touchEnd',[]);await delay(480);
 const after=await E('Number(document.querySelector(".nm-canvas .nm-svg").getAttribute("viewBox").split(" ")[2])');
 if(Math.abs(after/nmWidth-1)>.04)throw Error('Changing the active fingers caused diagram zoom to jump: '+nmWidth+' → '+after);
 await E('CM.NetMap.close();CM.ui.openOpsApp("stations");true');await wait();
 await E('window.opsInput=document.querySelector(".mc-q");opsInput.focus();opsInput.value="test";opsInput.dispatchEvent(new Event("input",{bubbles:true}));CM.ui.opsApp.refresh();if(document.activeElement!==opsInput||!opsInput.isConnected)throw Error("Metro Core refresh replaced the active search field");opsInput.blur();true');
 await E('CM.ui.opsApp.go("stations",Object.keys(CM.game.net.stations)[0]);window.nameInput=document.querySelector(".mc-name");nameInput.focus();CM.ui.opsApp.refresh();if(document.activeElement!==nameInput||!nameInput.isConnected)throw Error("Metro Core refresh replaced the active name field");nameInput.blur();true');
 await delay(120);
 await E('(()=>{const g=CM.game,id=CM.ui.opsApp.state().id,n=g.opsNote||(g.opsNote={});if(!n.trend)n.trend={s:{},l:{}};n.trend.s[id]=[[g.ym()-1,1200,35],[g.ym(),1800,53]];CM.ui.opsApp.refresh();document.querySelector(".mc-plot").scrollIntoView({block:"center"});return true})()');
 await wait();
 const plot=await E('(()=>{const p=document.querySelector(".mc-plot").getBoundingClientRect(),content=document.querySelector(".mc-content");window.chartScroll=content.scrollTop;return{x:p.x+p.width/2,y:p.y+p.height/2,id:11}})()');
 await touch('touchStart',[plot]);
 for(let i=1;i<=5;i++)await touch('touchMove',[{...plot,y:plot.y+i*16}]);
 await touch('touchEnd',[]);await delay(260);
 const nextScroll=await E('(()=>{const c=document.querySelector(".mc-content"),p=document.querySelector(".mc-plot");return {before:chartScroll,after:c.scrollTop,max:c.scrollHeight-c.clientHeight,onPlot:p.contains(document.elementFromPoint('+plot.x+','+plot.y+')),action:getComputedStyle(p).touchAction};})()');
 if(nextScroll.after>=nextScroll.before-25)throw Error('Dragging over a chart blocked vertical scrolling '+JSON.stringify(nextScroll));
 await send('Emulation.setDeviceMetricsOverride',{width:568,height:240,deviceScaleFactor:1,mobile:true});await wait();
 await runFinanceChecks({E,send,tap,wait,audit,until,delay});
 await send('Emulation.setDeviceMetricsOverride',{width:568,height:240,deviceScaleFactor:1,mobile:true});await wait();
 await audit('Metro Core exit in short landscape','.mc-exit','.mc-exit');
 await tap('document.querySelector(".mc-exit")');
 await E('(()=>{const t=CM.ui.tools,g=CM.game;t.setTool("line");t.chain=Object.keys(g.net.stations)[0];const lines=Object.keys(g.net.lines);t.lineChoice=lines[1];CM.ui.renderToolOpts();CM.ui.showLinePicker(t.chain,lines);return true})()');await wait();
 const lineChoice='.line-picker .lp-sub + .lp-opt';
 await audit('first extension choice visible in short landscape',lineChoice,lineChoice);
 await tap('document.querySelector('+JSON.stringify(lineChoice)+')');
 if(!await E('CM.ui.tools.lineChoice===Object.keys(CM.game.net.lines)[0]&&CM.ui.tools.lineLock&&!CM.ui.linePicker')) throw Error('Touch could not select a line to extend');
 await E('CM.ui.tools.endChain(true);CM.ui.tools.setTool("select");true');
 await E('CM.ui.showHUD(false);CM.ui.showMapSelect("bj");true');await wait();
 const picker='.ms2-actbar .free-toggle';
 await E('document.querySelector(".ms2-actbar .free-toggle").scrollIntoView({block:"nearest"});true');
 await audit('map actions in short landscape',picker,picker);
 await tap('document.querySelector(".ms2-actbar .free-toggle")');
 const options = '.map-free[open] button,.map-free[open] input';
 await audit('free build in short landscape',options,options);
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 if (await E('!!document.querySelector(".map-free[open]")')) throw Error('Free-build modal did not close on Escape');
 await tap('document.querySelector(".ms2-actbar .free-toggle")');
 await E('document.documentElement.style.setProperty("--safe-left","20px");document.documentElement.style.setProperty("--safe-bottom","10px");true');
 await send('Emulation.setPageScaleFactor',{pageScaleFactor:1.5});await wait();
 if(!await E('(()=>{const r=document.querySelector(".map-free").getBoundingClientRect(),v=CM.ui.viewport();return r.left>=v.left-1&&r.right<=v.right+1&&r.top>=v.top-1&&r.bottom<=v.bottom+1})()')) throw Error('Free-build dialog extends outside the zoomed safe viewport');
 await E('const d=document.querySelector(".map-free");d.scrollTop=d.scrollHeight;true');
 await audit('free build action after zoom and scroll','.map-free .fo-go','.map-free .fo-go');
 await E('CM.ui.closeScreen();true');
 if(await E('!!document.querySelector("dialog:modal")')) throw Error('Hiding the screen left the free-build dialog blocking touch');
 await send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
 await E('document.documentElement.style.removeProperty("--safe-left");document.documentElement.style.removeProperty("--safe-bottom");CM.ui.showMapSelect("bj");true');await wait();
 await send('Emulation.setDeviceMetricsOverride',{width:320,height:568,deviceScaleFactor:1,mobile:true});await wait();
 await tap('document.querySelector(".ms2-search .ws-filter")');await wait();
 if(!await E('document.querySelector(".ms2-filters").offsetHeight>0&&document.querySelector(".ms2-frow:last-child .fchips").offsetWidth>0'))throw Error('Year filters failed to open');
 if(!await E('Array.from(document.querySelectorAll(".ms2-frow:last-child .fchip:not([data-v=all])")).every(b=>b.textContent.trim()===b.dataset.v+"s")')) throw Error('Map era filters were not translated');
 await E('document.querySelector(".ms2-frow:last-child .fchips").scrollLeft=0;true');
 const chips=await E('(()=>{const e=document.querySelector(".ms2-frow:last-child .fchips"),r=e.getBoundingClientRect();return{x:r.right-24,y:r.y+r.height/2}})()');
 await touch('touchStart',[{...chips,id:11}]);
 for(let i=1;i<=5;i++)await touch('touchMove',[{x:chips.x-i*23,y:chips.y,id:11}]);
 await touch('touchEnd',[]);await delay(320);
 if(!await E('document.querySelector(".ms2-frow:last-child .fchips").scrollLeft>30&&CM.ui._mapFilter.era==="all"'))throw Error('Swiping the year filters did not reveal options or filtered the list accidentally');
 await E('CM.ui.closeScreen();CM.ui.showHUD(true);CM.ui.closePanel(true);CM.ui.toasts.replaceChildren();true');
 console.log('PASS native map and diagram gestures, Metro Core search, short landscape actions and filter swipe');
}

async function runFinanceChecks({E,send,tap,wait,audit,until,delay}) {
 const X='document.querySelector(".mc-fin-table")';
 await send('Emulation.setDeviceMetricsOverride',{width:320,height:568,deviceScaleFactor:1,mobile:true});await wait();
 await until('CM.Finance.compute(CM.game).lines.length>0');
 await E('CM.ui.toasts.replaceChildren();CM.ui.opsApp.go("finance");true');await wait();
 if(await E('Array.from(document.querySelectorAll(".mc-kpi b,.mc-kpi span")).some(e=>e.scrollWidth>e.clientWidth+1)')) throw Error('Finance cards crop their values or descriptions on a narrow screen');
 await E(X+'.scrollIntoView({block:"start"});true');
 const point=await E('(()=>{const r='+X+'.getBoundingClientRect();return{x:r.right-24,y:r.top+70,id:11}})()');
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
 for(let i=1;i<=6;i++) await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...point,x:point.x-i*32}]});
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await delay(250);
 if(await E(X+'.scrollLeft')<30) throw Error('Finance table did not scroll horizontally by touch');
 for(const tab of ['lines','stations']) {
  if(tab==='stations') {
   const target='document.querySelector(".mc-tools [role=tab]:last-child")';
   await E(target+'.scrollIntoView({block:"center",inline:"end"});true');await wait();await tap(target);
  }
  const head=X+'.querySelector("th.on")';
  await E(head+'.scrollIntoView({block:"center",inline:"center"});true');await wait();
  const left=await E(X+'.scrollLeft');
  if(left<30) throw Error('Finance test did not reach the right-hand table columns');
  await tap(head);
  if(await E(head+'.getAttribute("aria-sort")')!=='descending') throw Error('Finance table did not reverse '+tab+' sort');
  if(Math.abs(await E(X+'.scrollLeft')-left)>2) throw Error('Finance sort lost the horizontal scroll position');
  await E('CM.ui.opsApp.refresh();true');
  if(Math.abs(await E(X+'.scrollLeft')-left)>2) throw Error('Finance refresh lost the horizontal scroll position');
 }
 const tod=X+'.querySelector("[data-fin-tod]")';
 await E(tod+'.scrollIntoView({block:"center",inline:"end"});true');await wait();
 await tap(tod);
 const close='#mc-fin-tod .mc-card-h button';
 await wait();await audit('commercial editor appears after opening',close,close);
 if(await E('(()=>{const e=document.querySelector("#mc-fin-tod");return e.scrollWidth>e.clientWidth+1})()')) throw Error('Commercial development editor crops its content');
 const develop='#mc-fin-tod .tod-lv .primary';
 await E('document.querySelector('+JSON.stringify(develop)+').scrollIntoView({block:"center"});true');await wait();
 await audit('commercial development action',develop,develop);
 await E('document.querySelector('+JSON.stringify(close)+').scrollIntoView({block:"center"});true');await wait();
 await tap('document.querySelector('+JSON.stringify(close)+')');
 if(await E('!!document.querySelector("#mc-fin-tod") || document.activeElement!=='+tod)) throw Error('Closing commercial details did not return to the station');
 console.log('PASS finance sort, horizontal swipe, complete amounts and mobile commercial development');
}

async function runSharedInteractionChecks({E,send,tap,wait,audit,delay,until}) {
 const press=async(key,code,vk)=>{
  await send('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:vk});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk});
 };
 await E('CM.ui.closePanel(true);CM.ui.setLayer("none");CM.ui.select(null);CM.game.setSpeed(1);true');
 await press('b','KeyB',66);
 if(!await E('CM.ui.tools.tool==="line"')) throw Error('New default drawing shortcut did not select the tool');
 await E('(()=>{const tools=CM.ui.tools;tools.chain=Object.keys(CM.game.net.stations)[0];tools.bends=[];CM.ui.renderToolOpts();return true})()');
 await press('Escape','Escape',27);
 if(!await E('CM.ui.tools.tool==="line"&&!CM.ui.tools.chain&&CM.game.speed===1&&!CM.ui.dropdown')) throw Error('First Escape should end the chain and leave simulation running');
 await press('Escape','Escape',27);
 if(!await E('CM.ui.tools.tool==="select"&&CM.game.speed===1&&!CM.ui.dropdown')) throw Error('Second Escape should leave the tool without opening the menu');
 await press('Escape','Escape',27);
 if(!await E('!!CM.ui.dropdown&&CM.game.speed===0')) throw Error('The menu should pause only after the tools have closed');
 await E('CM.ui.closeMenu();true');

 // Use two temporary draft stations to exercise the normal touch drag and merge confirmation.
 await E('(()=>{const g=CM.game,R=CM.R,M=CM.Metro,T=CM.ui.tools,center=R.unproject(190,390,0);window.mergeFixture=g.edit(n=>({a:M.addStation(n,center.x-2,center.y,{size:"M",type:"underground"},g.city),b:M.addStation(n,center.x+2,center.y,{size:"L",type:"underground"},g.city)}));T.setTool("edit");CM.ui.select({kind:"station",id:mergeFixture.a},true);R.flyTo(center.x,center.y,24);return true})()');
 await until('!CM.R.cam.fly',10000);await wait();
 const points=await E('(()=>{const n=CM.game.draft.net.stations,R=CM.R;const points=[mergeFixture.a,mergeFixture.b].map(id=>R.P(n[id].x,n[id].y,R.trackH(n[id].type)));if(!CM.ui.tools.pickHandle(points[0].x,points[0].y)||document.elementFromPoint(points[0].x,points[0].y)!==R.cv)throw Error("Draft station handle is covered: "+JSON.stringify({p:points[0],hit:document.elementFromPoint(points[0].x,points[0].y)?.id,tools:CM.ui.tools.handles().length}));return points})()');
 const [from,to]=points;
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:from.x,y:from.y,id:37}]});
 for(let i=1;i<=5;i++) await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:from.x+(to.x-from.x)*i/5,y:to.y,id:37}]});
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait();
 const mergeButton='#screen:not(.hidden) .modal-actions .primary';
 if(!await E('document.querySelector("#screen:not(.hidden) .card-head")?.textContent.toLowerCase().includes("interchange")')) throw Error('Moving into another station did not offer a merge');
 await E('document.querySelector('+JSON.stringify(mergeButton)+').scrollIntoView({block:"center"});true');
 await audit('touch merge confirmation',mergeButton,mergeButton);
 await tap('document.querySelector('+JSON.stringify(mergeButton)+')');
 if(!await E('!CM.game.draft.net.stations[mergeFixture.a]&&CM.game.draft.net.stations[mergeFixture.b].size==="L"&&!CM.game.net.stations[mergeFixture.b]')) throw Error('Merge was not confined to the draft');
 await E('CM.game.cancelDraft();CM.ui.closePanel(true);CM.ui.tools.setTool("select");CM.ui.toasts.replaceChildren();true');

 // The line strip uses the same pointer handling as the map filters.
 await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 await E('CM.ui.openNetMap();true');await wait();
 await E('(()=>{const strip=document.querySelector(".nm-chips");window.stripClicks=0;for(let i=0;i<12;i++){const b=document.createElement("button");b.className="nm-chip";b.textContent="Test line "+i;b.addEventListener("click",()=>stripClicks++);strip.append(b)}return true})()');
 await E('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
 const start=await E('(()=>{const s=document.querySelector(".nm-chips"),r=s.getBoundingClientRect(),x=r.left+Math.min(170,r.width-20),y=r.top+14;window.stripEvents=[];for(const type of ["pointerdown","pointermove","pointerup","lostpointercapture","click"])s.addEventListener(type,e=>stripEvents.push([e.type,e.pointerType,e.buttons,e.clientX,e.target.className,s.scrollLeft,s.scrollWidth,s.clientWidth]));if(s.scrollWidth<=s.clientWidth||!s.contains(document.elementFromPoint(x,y)))throw Error("Line strip fixture not reachable: "+JSON.stringify([s.clientWidth,s.scrollWidth,x,y,document.elementFromPoint(x,y)?.className]));return {x,y}})()');
 await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...start});
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'none',buttons:1,x:start.x-90,y:start.y});
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:start.x-90,y:start.y});
 const stripResult=await E('({left:document.querySelector(".nm-chips").scrollLeft,clicks:stripClicks,events:stripEvents})');
 if(stripResult.left<=30||stripResult.clicks) throw Error('Dragging the line strip did not scroll cleanly '+JSON.stringify(stripResult));
 await E('CM.NetMap.close();true');
 await send('Emulation.setTouchEmulationEnabled',{enabled:true});
 await wait();

 console.log('PASS Escape layers, touch station merge and draggable line strip');
}

async function runDisplayTutorialChecks({E,send,tap,wait,audit,until,delay}) {
 await send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:1,mobile:true});
 await E('CM.Settings.set("language","zh-CN");CM.Settings.set("uiScale",1);true');
 // Exercise current step IDs and migrate old checkpoints.
 const resume=async (id,current=id)=>{
  await E('CM.Tutorial.detach();CM.ui.setLayer("none");CM.game.tutorial={briefed:true,stepId:'+JSON.stringify(id)+',auto:false,done:[]};CM.Tutorial.attach(CM.ui,CM.game);true');
  await wait();
  if(!await E('CM.game.tutorial.stepId==='+JSON.stringify(current)+'&&!!document.getElementById("coach")'))throw Error('Tutorial resume '+id);
 };
 for(const id of ['look','pop']){
  await resume(id,'look');
  await until('!CM.ui.layerPanelOpen()&&!CM.ui.blocking()&&CM.ui.layerBtn.classList.contains("qw-glow")');
  await tap('CM.ui.layerBtn');
  await until('CM.ui.layerPanelOpen()&&!!CM.ui.dockBtns.gap');
  await wait();
  await E('CM.ui.dockBtns.gap.scrollIntoView({block:"center"});true');await wait();
  await tap('CM.ui.dockBtns.gap');
  await until('CM.ui.layer==="gap"&&CM.game.tutorial.done.includes("look")');
 }
 await resume('journey','voices');
 await tap('CM.ui.satDock');await wait();
 await until('!!document.querySelector(".vx-post.clickable .vx-act.rep.qw-glow")');
 await E('document.querySelector(".vx-post.clickable .vx-act.rep.qw-glow").scrollIntoView({block:"center"});true');await wait();
 await tap('document.querySelector(".vx-post.clickable .vx-act.rep.qw-glow")');await wait();
 await until('!!document.querySelector(".vx-nav[data-v=route].qw-glow")');
 await tap('document.querySelector(".vx-nav[data-v=route]")');await wait();
 await until('!!document.querySelector(".nv-map.qw-glow")');
 for(const fx of [.37,.64]){
  const point=await E('(()=>{const r=document.querySelector(".nv-map").getBoundingClientRect();return {x:r.left+r.width*'+fx+',y:r.top+r.height*0.45}})()');
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await delay(350);
 }
 await until('!!document.querySelector(".nv-per button.qw-glow")');
 await tap('document.querySelector(".nv-per button.qw-glow")');await wait();
 await until('!!document.querySelector(".nv-swap.qw-glow")');
 await tap('document.querySelector(".nv-swap.qw-glow")');await wait();
 await until('CM.game.tutorial.done.includes("voices")&&!!document.querySelector(".qw-inline .qw-go")');
 await tap('document.querySelector(".vx-exit")');await wait();
 await resume('adv-fare','fare');
 await E('CM.Tutorial.detach();CM.ui.showSettings("display");true');await wait();
 await E('document.querySelector("[data-setting=resolution]").scrollIntoView({block:"center"});true');await wait();
 await audit('resolution options','[data-setting=resolution] button','[data-setting=resolution] button');
 await tap('document.querySelector("[data-setting=resolution] button:nth-child(3)")');
 await E('document.querySelector("[data-setting=renderStats]").scrollIntoView({block:"center"});true');await wait();
 await tap('document.querySelector("[data-setting=renderStats]")');
 await E('CM.ui.closeScreen();CM.Settings.set("scaleBar",false);true');await wait();
 await until('CM.R.cv.height===1920&&CM.R.cv.width===1079&&CM.ui.renderMeter.offsetWidth>0&&CM.ui.renderMeter.textContent.includes("P95")');
 await E('CM.Settings.set("resolution","invalid");CM.Settings.set("renderStats",false);CM.Settings.set("scaleBar",true);true');
 await until('CM.Settings.get("resolution")==="auto"&&!CM.ui.renderMeter.offsetWidth');
 await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1.5,mobile:false});
 await wait();
 for(const [mode,w,h] of [['native',1920,1080],['1440p',2560,1440],['4k',3840,2160]]){
  await E('CM.Settings.set("resolution",'+JSON.stringify(mode)+');true');
  await until('CM.R.cv.width==='+w+'&&CM.R.cv.height==='+h+'&&CM.R.stats.width==='+w);
  if(!await E('CM.R.w===1280&&CM.R.h===720&&CM.R.cv.getBoundingClientRect().width===1280'))throw Error('Map viewport resized by '+mode);
 }
 await E('CM.Settings.set("resolution","auto");true');
 console.log('PASS train display, management actions, tutorial navigation and render settings');
}
