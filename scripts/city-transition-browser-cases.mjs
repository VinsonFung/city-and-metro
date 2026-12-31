// CM_CITY_TRANSITION_ONLY=1. Exercise the real screen transitions with motion enabled.
import assert from 'node:assert/strict';

export async function checkCityTransition({ evaluate: E, send, until }) {
  const motion = value => send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value}]});
  const run = fn => E('(' + fn.toString() + ')()');
  await motion('no-preference');
  await until('!CM.Trans.reduced()');
  await E('CM.Settings.set("sound",false);CM.newGame({map:"bj",mode:"challenge",seed:19900101});true');
  await until('CM.game && !CM.isLoading() && CM.ui.isSaved() && !CM.ui.saving && !!document.querySelector(".brief-screen .brief-acts")', 180000);
  await until('getComputedStyle(CM.ui.screen).opacity==="1"');

  // The card must be detached synchronously, before any transition frame can paint.
  const sample = await run(async () => {
    const ui = CM.ui, sc = ui.screen, card = sc.querySelector('.brief');
    sc.querySelector('.brief-acts .primary').focus();
    sc.querySelector('.brief-acts .primary').click();
    const removed = () => !card.isConnected && !sc.querySelector('.brief') && !sc.matches('.brief-screen');
    const live = ui._cityTransition === 'enter' && !!ui._cityIris;
    const goneAtClick = removed();
    await new Promise(resolve => setTimeout(resolve, 350));
    const during = !!ui._cityIris && removed();
    const target = CM.R.cv;
    target.dispatchEvent(new WheelEvent('wheel', {bubbles:true, cancelable:true, deltaY:1}));
    const frames = [removed()];
    for (let i = 0; i < 4; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      frames.push(removed());
    }
    return {live, goneAtClick, during, frames, hidden:sc.classList.contains('hidden') && getComputedStyle(sc).opacity === '0', mask:sc.style.maskImage,
      stopped:!ui._cityIris && !ui._cityTransition && !CM.R.cam.tween};
  });
  console.log('Interrupted entry', JSON.stringify(sample));
  assert.ok(sample.live && sample.goneAtClick && sample.during && sample.hidden && sample.stopped && !sample.mask);
  assert.ok(sample.frames.every(Boolean), 'Briefing flashed on interrupt');

  // Replay the briefing, use the second action and interrupt before the first paint.
  assert.ok(await run(() => {
    const ui = CM.ui, sc = ui.screen;
    ui.showBriefing(() => {});
    const card = sc.querySelector('.brief');
    sc.querySelector('.brief-acts .btn:not(.primary)').click();
    if (card.isConnected || sc.querySelector('.brief') || !ui._cityIris) return false;
    sc.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    const ok = !ui._cityTransition && !ui._cityIris && ui.stack.at(-1)?.kind === 'tasks'
      && getComputedStyle(sc).opacity === '0' && !sc.style.transition;
    ui.closePanel(true);
    return ok;
  }), 'Escape should preserve the chosen city development action');

  // Leave during another entry and skip the exit with a touch. No old frame may hide the menu.
  assert.ok(await run(() => {
    const ui = CM.ui;
    ui.showBriefing(() => {});
    const card = ui.screen.querySelector('.brief');
    card.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',code:'Escape',bubbles:true,cancelable:true}));
    if (card.isConnected || ui.screen.querySelector('.brief') || !ui._cityIris) return false;
    ui.backToMenu();
    const exiting = ui._cityTransition === 'exit' && getComputedStyle(ui.screen).opacity === '0';
    document.body.dispatchEvent(new Event('touchstart',{bubbles:true,cancelable:true}));
    return exiting && !ui._cityIris && !ui._cityTransition && !CM.game
      && !document.getElementById('app').inert && ui.screen.matches('.start.calm.city-skip');
  }), 'Skip exit during entry');
  await until('getComputedStyle(CM.ui.screen).opacity==="1"',15000);
  assert.ok(await E('CM.ui.screen.matches(".start.calm") && !document.querySelector("#screen .brief")'));
  console.log('PASS entry, planning action, immediate return and touch skip');

  await send('Emulation.setDeviceMetricsOverride', {width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await E('(async()=>{const data=await CM.Save.load(CM.Save.latest().slotId);CM.loadGame(data);return true})()');
  await until('!!CM.game && !CM.isLoading() && !CM.ui._cityTransition',180000);
  assert.ok(await E('!CM.ui._cityIris && !CM.ui.screen.style.maskImage && getComputedStyle(CM.ui.screen).opacity==="0" && !CM.ui.blocking() && !document.querySelector("#screen .brief")'));
  // A replacement screen must survive cancellation of a still-running camera movement.
  assert.ok(await run(() => {
    const ui = CM.ui;
    ui.showBriefing(() => {});
    ui.screen.querySelector('.brief-acts .primary').click();
    ui.showBriefing();
    const newer = ui.screen.querySelector('.brief');
    newer.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true}));
    const ok = !ui._cityTransition && !ui._cityIris && newer.isConnected && ui.screen.matches('.brief-screen');
    ui.escape();
    return ok && !newer.isConnected && !ui._cityTransition;
  }), 'Do not dismiss the new screen');
  await motion('reduce');
  await until('CM.Trans.reduced()');
  assert.ok(await run(() => {
    const ui = CM.ui;
    ui.showBriefing(() => {});
    ui.screen.querySelector('.brief-acts .primary').click();
    return !ui.screen.querySelector('.brief') && !ui._cityTransition && !ui._cityIris && !ui.blocking() && getComputedStyle(ui.screen).opacity === '0';
  }));
  console.log('PASS normal save reload and reduced motion');
}
