// CM_V35_ONLY=1 runs the mobile city selection and save flow in an isolated browser.
import assert from 'node:assert/strict';

export async function checkCities({evaluate:E, until}) {
  await E('CM.Settings.set("autosave",false);CM.Settings.set("sound",false);CM.Settings.set("language","en");true');
  for (const [id, title, year, width, height, models] of [
    ['se','Seoul',1970,252,160,4], ['su','Suzhou',2000,200,224,2], ['qd','Qingdao',2000,264,244,3]
  ]) {
    const loaded='!CM.isLoading() && CM.game?.mapId==="'+id+'" && !CM.game.pending';
    await E('CM.ui.showMapSelect("'+id+'");true');
    if (id==='se') {
      await E('document.querySelector(".fchip[data-v=韩国]").click();true');
      assert.deepEqual(await E('Array.from(document.querySelectorAll(".ms2-item:not(.hidden-el)"),n=>n.dataset.id)'),['se']);
    }
    await until('document.querySelector(".ms2-poster img")?.naturalWidth>0');
    const heading=await E('document.querySelector(".ms2-ptx h2").textContent');
    assert.ok(heading.includes(title),heading);
    await E('document.querySelector(".ms2-stage .map-mode.primary").click();true');
    await until(loaded,240000);
    await E('CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);true');
    await until('CM.R.frame>0 && !CM.R.scenePaused && (CM.R.v3?.shown || CM.R.ground.size>0)');
    assert.deepEqual(await E('[CM.game.clock.y,CM.game.city.W,CM.game.city.H,CM.Fleet.MODELS.filter(m=>m.maps?.includes(CM.mapId)).length]'),[year,width,height,models]);
    if (id==='se') {
      assert.deepEqual(await E('[CM.CFG.money.code,CM.Corp.flavor(CM.game).from,CM.DATA.facilities.find(f=>f.id==="se_icn").ext]'),['KRW',1999,['W',18]]);
      assert.deepEqual(await E('[1970,1980,1988].map(y=>CM.TERMINALS.se.se_gimpo.filter(t=>CM.TerminalActive(t,y)).map(t=>t.id))'),[['old'],['d'],['d','i']]);
    } else if (id==='su') {
      assert.ok(await E('CM.Fac.seasonK(2000+9/12)>CM.Fac.seasonK(2000)'));
      assert.ok(await E('('+ (() => {
        const {city}=CM.game;
        for(let y=80;y<108;y++) for(let x=70;x<102;x++) {
          const cell=y*city.W+x;
          if(city.regions[city.region[cell]]?.id!=='gucheng') continue;
          if(CM.R.cellBuildings(cell)?.some(b=>b[10] && b[4]<=24)) return true;
        }
        return false;
      }).toString()+')()'),'Suzhou historic buildings and height cap');
    } else {
      assert.deepEqual(await E('CM.DATA.histTasks.filter(t=>["qd13","qd14"].includes(t.id)).map(t=>t.anchors.length)'),[3,3]);
      assert.ok(await E('CM.DATA.facilities.find(f=>f.id==="qd_west_f").at[0]<32 && CM.DATA.facilities.find(f=>f.id==="qd_taiqing").at[0]>260'));
    }
    const before=await E('CM.game.ym()');
    assert.ok(await E('CM.game.startJump(3)'));
    await until('!!CM.game.settlementError || (!CM.game.jumping && !CM.game.pending)',300000);
    assert.equal(await E('CM.game.ym()'),before+3);
    const funds=await E('('+ (async () => {
      const g=CM.game, result=await CM.Save.save(g,'manual');
      if(!result.ok) throw Error(result.error);
      const data=await CM.Save.load(result.slotId);
      CM.endGame();
      CM.loadGame(data);
      return g.econ.funds;
    }).toString()+')()');
    await until(loaded,240000);
    assert.deepEqual(await E('[CM.game.ym(),CM.game.econ.funds]'),[before+3,funds]);
    await E('CM.endGame();true');
    console.log('PASS',title,'selection, rendering, quarter and IndexedDB save/load');
  }
}
