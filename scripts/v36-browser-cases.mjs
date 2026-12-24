// CM_V36_ONLY=1 uses an isolated mobile profile and local test saves.
import assert from 'node:assert/strict';

export async function checkCities({evaluate:E, until}) {
  await E('CM.Settings.set("autosave",false);CM.Settings.set("sound",false);CM.Settings.set("language","en");true');
  for (const [id,title,width,height,version] of [
    ['bj','Beijing',276,396,5], ['sh','Shanghai',384,300,6], ['tp','Taipei',248,172,4],
    ['ny','New York',228,276,4], ['pa','Paris',244,176,5], ['sy','Sydney',244,180,3]
  ]) {
    const loaded='!CM.isLoading() && CM.game?.mapId==="'+id+'" && !CM.game.pending';
    await E('CM.ui.showMapSelect("'+id+'");true');
    await until('document.querySelector(".ms2-poster img")?.naturalWidth>0');
    const heading=await E('document.querySelector(".ms2-ptx h2").textContent');
    assert.ok(heading.includes(title),heading);
    const calls=await E('window.toyRelationCalls || 0');
    await E('document.querySelector(".ms2-stage .map-mode.primary").click();true');
    if (await E('!!window.toy')) await until('(window.toyRelationCalls || 0)>'+calls);
    await until(loaded,240000);
    await E('CM.ui.closeScreen();CM.ui.closePanel(true);CM.game.setSpeed(0);true');
    await until('CM.R.frame>0 && !CM.R.scenePaused && (CM.R.v3?.shown || CM.R.ground.size>0)');
    assert.deepEqual(await E('[CM.game.city.W,CM.game.city.H,CM.game.serialize().meta.mapVersion]'),[width,height,version]);
    if (await E('!!window.toy')) assert.ok(await E('CM.game.toyChallenge && CM.game.mode==="challenge"'));
    if (id==='bj' || id==='ny') {
      const before=await E('CM.game.ym()');
      const funds=await E('('+ (async () => {
        const g=CM.game, result=await CM.Save.save(g,'manual');
        if(!result.ok) throw Error(result.error);
        const data=await CM.Save.load(result.slotId);
        CM.endGame();
        CM.loadGame(data);
        return g.econ.funds;
      }).toString()+')()');
      await until(loaded,240000);
      assert.deepEqual(await E('[CM.game.ym(),CM.game.econ.funds,CM.game.city.W,CM.game.city.H]'),[before,funds,width,height]);
    }
    await E('CM.endGame();true');
    console.log('PASS',title,width,height,'map version',version);
  }
}
