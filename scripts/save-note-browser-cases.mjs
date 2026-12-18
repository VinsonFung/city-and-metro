// Run test-v27-browser.mjs with CM_SAVE_NOTE_ONLY=1 in a clean browser profile.
import assert from 'node:assert/strict';

export async function checkSaveNote({evaluate, send, until, delay}) {
  const menu = '!!window.CM?.ui && !!document.querySelector(".start-menu")';
  const visible = '!!document.querySelector(".start-save-note")';
  const reload = async () => {
    await evaluate('window.beforeReload=true');
    await send('Page.reload');
    await until('!window.beforeReload && ' + menu);
  };
  assert.ok(await evaluate(visible));
  for (const [width, height, lang] of [
    [1280, 720, 'zh-CN'], [820, 580, 'en'], [390, 844, 'zh-TW'],
    [320, 568, 'en'], [568, 320, 'en'], [844, 390, 'zh-CN']
  ]) {
    await send('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width<900});
    await evaluate(`CM.Settings.set('language','${lang}'); CM.ui.showStart(null,true); true`);
    await delay(300);
    const result = await evaluate(`(() => {
      const note=document.querySelector('.start-save-note'), start=document.querySelector('.start-btn.primary');
      const r=note.getBoundingClientRect(), b=start.getBoundingClientRect();
      const tappable=[start, note.querySelector('input'),note.querySelector('button')].every(e=>{
        const p=e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(p.x+p.width/2,p.y+p.height/2));
      });
      return {text:note.innerText, fits:r.left>=0 && r.right<=innerWidth && r.top>=0 &&
        r.bottom<=innerHeight && b.bottom<=innerHeight && (r.left>=b.right || r.bottom<=b.top),
        tappable, note:r.toJSON(), start:b.toJSON()};
    })()`);
    assert.ok(result.fits && result.tappable, JSON.stringify({width,height,result}));
    assert.match(result.text, lang==='en' ? /Cloud saves/ : lang==='zh-TW' ? /雲存檔/ : /云存档/);
    console.log('PASS save reminder layout',width,height,lang);
  }
  const confirm = () => evaluate('document.querySelector(".start-save-note button").click()');
  const toggle = () => evaluate('document.querySelector(".start-save-note label").click()');
  await confirm();
  assert.ok(!await evaluate(visible));
  await evaluate('CM.ui.showStart(null,true)');
  assert.ok(!await evaluate(visible));
  await reload();
  assert.ok(await evaluate(visible));
  await toggle();
  await toggle();
  await confirm();
  await reload();
  assert.ok(await evaluate(visible));
  await toggle();
  await confirm();
  await reload();
  assert.ok(!await evaluate(visible));
  await evaluate('document.querySelector(".start-btn.primary").click()');
  await until('!!document.querySelector(".ms2-stage")');
  console.log('PASS dismissal, menu return, reload, opt-out, unchecking and opening city selection');
}
