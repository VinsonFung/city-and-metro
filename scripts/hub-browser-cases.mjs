// Run with CM_HUB_ONLY=1 in the isolated browser harness.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';

export async function checkHub({evaluate:E,send,until,toy=false,errors}){
  const wait=ms=>new Promise(done=>setTimeout(done,ms));
  const run=f=>E('('+f.toString()+')()');
  const size=async(width,height,mobile=true)=>{
    await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    if(toy){
      const orientation=width>height?'landscape':'portrait';
      const safeArea=!mobile?{top:0,left:0,right:0,bottom:0}:width>height?{top:0,left:35,right:35,bottom:18}:{top:45,left:0,right:0,bottom:32};
      await E('window.setToyInsets('+JSON.stringify({orientation,safeArea})+');true');
    }
    await until('innerWidth==='+width+'&&innerHeight==='+height,8000);
    await wait(750);
  };
  const shot=async name=>{
    if(!process.env.CM_HUB_SHOTS)return;
    const {data}=await send('Page.captureScreenshot',{format:'png'});
    await writeFile(path.join(process.env.CM_HUB_SHOTS,(toy?'toy':'web')+'-'+name+'.png'),Buffer.from(data,'base64'));
  };
  const action=async(id,touch=false)=>{
    const [x,y]=await E('('+function(id){
      const el=document.querySelector('#station-studio [data-st="'+id+'"]');
      if(!el||el.disabled)throw Error('Unavailable '+id+' '+document.querySelector('#station-studio')?.innerText.slice(-250));
      el.scrollIntoView({block:'center',behavior:'instant'});
      const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('Blocked '+id+' '+[x,y,innerWidth,innerHeight]);
      return [x,y];
    }.toString()+')('+JSON.stringify(id)+')');
    if(touch){
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await wait(60);
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      await send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
      for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
    }
    await wait(250);
  };
  try {
    await until("!document.querySelector('#boot')");
    await E("CM.Settings.set('autosave',false);CM.Settings.set('sound',false);CM.Settings.set('mapView','3d');CM.newGame({map:'bj',mode:'free',seed:19900101});true");
    await until('CM.R.scenePaused||(!CM.isLoading()&&!!CM.game&&!CM.game.pending)',140000);
    if(errors.length)throw Error(errors.join('\n'));
    const info=await run(()=>{
      const g=CM.game,u=CM.ui,M=CM.Metro,R=CM.R;
      g.setSpeed(0);u.closeScreen();u.closePanel(true);u.clearCelebrations();
      const f=CM.Fac.byId('bj_bjz'),type='underground',H=CM.HubLinks;
      let spot;
      for(let radius=1;radius<3&&!spot;radius+=.25)for(let i=0;i<16;i++){
        const x=f.x+radius*Math.cos(i*Math.PI/8),y=f.y+radius*Math.sin(i*Math.PI/8);
        if(M.checkSite(g.city,x,y,type).ok&&M.checkSite(g.city,x+5,y,type).ok&&H.near(g.city,{x,y},g.year()).some(q=>q.id===f.id)){
          spot={x,y};break;
        }
      }
      if(!spot)throw Error('No legal station');
      const {x,y}=spot;
      const edit=g.edit(n=>{
        const add=(dx)=>M.addStation(n,x+dx,y,{type,size:'M'},g.city);
        const sid=window.testHub=add(0),l=M.newLine(n);
        M.addSegment(n,l,sid,add(5),[],type);
      });
      if(edit?.error)throw Error(edit.error);
      R.cam.cx=x;R.cam.cy=y;R.cam.tween=null;R.cam.tz=R.cam.zoom=135;
      const fm=R.syncFacModels(),districts=fm.districts;
      if(!districts?.byCell.size || !districts?.byId.size)throw Error('Missing districts');
      u.openObj('station',testHub,'build');
      u.right.querySelector('.station-studio-entry').click();
      return {districts:districts.byCell.size,airside:fm.airside.length,history:g.draft.undo.length};
    });
    console.log('Beijing',info);
    await until('!!document.querySelector("[data-st=tab-hub]")',10000);
    await size(390,844);
    await action('tab-hub',true);
    await shot('portrait');
    await action('hub-3d',true);
    await wait(400);await shot('interior');
    await size(844,390);await shot('landscape');
    await action('hub-belt',true);
    await action('hub-floor-null',true);
    await size(390,844);
    await action('hub-add',true);
    assert(await E('!!document.querySelector("[data-st=unlink-0]")'));
    await shot('mobile-added');
    await action('undo',true);
    await until('!!document.querySelector("[data-st=hub-add]")',4000);
    await action('redo',true);
    await until('!!document.querySelector("[data-st=unlink-0]")',4000);
    await size(1360,800,false);
    await action('undo');
    await until('!!document.querySelector("[data-st=hub-add]")',4000);
    await shot('desktop');
    await action('redo');
    assert(await E('!!document.querySelector("[data-st=unlink-0]")'));
    await shot('connected');
    await action('apply');
    await until('!CM.StationStudio.active()',8000);
    const result=await run(()=>{
      const g=CM.game,s=g.draft.net.stations[testHub];
      const data={link:s.design?.hubs?.[0],history:g.draft.undo.length};
      if(!data.link)throw Error('No hub saved to draft');
      const out=g.confirmDraft();
      if(!out.ok)throw Error('Confirm: '+out.reason+' '+JSON.stringify(g.draft?.eval?.conflicts)?.slice(0,350));
      CM.R.setUnder(true);
      return data;
    });
    console.log('Connected',result);
    assert.equal(result.history,info.history+1);
    assert.equal(result.link.id,'bj_bjz');
    await until("CM.R.scenePaused||CM.R.v3?.metro?.hubParts?.get('link:'+testHub+':bj_bjz:')?.meshes?.some(m=>m.visible)",30000);
    assert(!await E('!!CM.R.scenePaused'));
    await shot('under');
    await run(()=>{
      const g=CM.game;
      const r=CM.R;
      if (!r.is3D()||!r.v3.shown)throw Error('3D unavailable');
      if(g.net.stations[testHub].design.hubs[0].id!=='bj_bjz')throw Error('Lost link');
      CM.ui.setLayer('fac');
    });
    await wait(600);
    assert(await E('!!CM.R._facAreas?.length'));
    await shot('area');
    const pick=()=>run(()=>{
      const R=CM.R,m=CM.CFG.CELL_M;
      for(const a of R._facAreas||[])for(const p of a.polys){
        const x=p.reduce((sum,q)=>sum+q[0],0)/p.length/m;
        const y=p.reduce((sum,q)=>sum+q[1],0)/p.length/m;
        if(R.pickFacility(-500,-500,x,y)===a.id)return a.id;
      }
      return null;
    });
    assert(await pick(),'3D facility area');
    await E("CM.R.setUnder(false);CM.R.setMapView('2d');true");
    await until("!CM.R.is3D()&&!!CM.R._facAreas?.length",10000);
    await wait(500);
    assert(await pick(),'2D facility area');
    await shot('2d');
    assert.deepEqual(errors,[]);
    console.log('PASS hub UI, 3D, construction');
  } catch(e){
    console.error(errors.slice(-4),await E('({loading:CM.isLoading(),view:CM.R.cam.view,paused:CM.R.scenePaused,layer:CM.R.layer,under:CM.R.cam.under,zoom:CM.R.cam.zoom,keys:[...(CM.R.v3?.metro?.hubParts?.keys()||[])].slice(-5),text:document.body.innerText.slice(-420)})').catch(()=>null));
    await shot('failed').catch(()=>{});
    throw e;
  }
}
