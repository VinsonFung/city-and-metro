// Isolated browser scenario: enter Chengdu from the city picker and exercise the web save path.
export async function runChengduChecks({E, send, until, settle, close, tap}) {
  const expect = (ok, message, details) => {
    if (!ok) throw Error(message + (details ? ' ' + JSON.stringify(details) : ''));
  };
  const js = fn => E('(' + fn.toString() + ')()');
  await send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await E('CM.endGame();CM.Settings.set("language","en");CM.ui.showMapSelect("cd");true');
  await until('document.querySelector(".ms2-item[data-id=cd][aria-selected=true]")');
  expect(await E('document.querySelector(".ms2-ptx h2").textContent.includes("Chengdu")'), 'Chengdu title is not localized');
  await E('document.querySelector(".ms2-stage .map-mode.primary").scrollIntoView({block:"center"});true');
  await settle();
  await tap('.ms2-stage .map-mode.primary');
  await until('!CM.isLoading() && CM.game?.mapId === "cd" && !CM.game.pending', 180000);
  await close();
  const start = await js(() => {
    const {game: g, CFG, DATA, Fac, BgNet, Fleet, TerminalActive, TERMINALS, I18n} = CM;
    g.setSpeed(0);
    const airport = Fac.byId('cd_tfu'), portal = airport && Fac.portal(airport);
    const t2 = TERMINALS.cd.cd_ctu.find(t => t.id === 't2');
    const [chengguan, chengmianle] = BgNet.lines();
    const venue = Fac.byId('fisu23-dah-2023');
    const models = Fleet.MODELS.filter(model => model.maps?.includes('cd'));
    const tianfu = g.city.regions.findIndex(r => r.id === 'tianfu_core');
    return {
      version: CFG.GAME_VERSION, size: [g.city.W, g.city.H], start: [g.clock.y, g.clock.m],
      difficulty: CM.MAPS.cd.difficulty, mode: g.mode, funds: g.econ.funds, population: g.city.totals().pop,
      noLines: !Object.keys(g.net.lines).length,
      district: tianfu >= 0 && !g.city.regionOpen[tianfu] && DATA.clusters.length === 6,
      terminals: !TerminalActive(t2, 2012 + 6/12) && TerminalActive(t2, 2012 + 7/12),
      portal: portal && airport.ext.dir === 'SE' && (portal.ex === g.city.W || portal.ey === g.city.H) &&
        !Fac.active(airport, 2021 + 4/12, g.city) && Fac.active(airport, 2021 + 5/12, g.city),
      rail: !BgNet.active(chengguan, 2010 + 3/12) && BgNet.active(chengguan, 2010 + 4/12) &&
        !BgNet.active(chengmianle, 2014 + 10/12) && BgNet.active(chengmianle, 2014 + 11/12),
      events: venue?.open === 2023.5 && Fac.byId('twg25-dah-2025') && DATA.events.some(e => e.task?.fac === venue.id),
      trains: models.length === 4 && !models.some(m => Fleet.available('cd', 2000).includes(m)) &&
        models.every(m => Fleet.available('cd', 2019).includes(m)),
      english: !/[\u3400-\u9fff]/.test(I18n.text(DATA.histTasks[0].title)),
    };
  });
  expect(start.version === '3.2.0' && start.size.join() === '196,228' && start.start.join() === '2000,1' &&
    start.difficulty === 2 && start.mode === 'challenge' && start.funds > 0 && start.population > 6e6 && start.noLines &&
    start.district && start.terminals && start.portal && start.rail && start.events && start.trains && start.english,
  'Chengdu start or historical data does not match the scenario', start);
  console.log('PASS Chengdu mobile selection, local trains, development, airport links, intercity rail and venue schedules');

  const built = await js(() => {
    const {game: g, Metro: M} = CM;
    const c = g.city;
    for (let y = 72.5; y <= 118; y++) for (let x = 76.5; x <= 118; x++) {
      const points = [[x,y], [x+4,y]];
      if (!points.every(([a,b]) => M.checkSite(c, a, b, 'underground').ok)) continue;
      const result = g.edit(net => {
        const line = M.newLine(net);
        const [a,b] = points.map(([x,y]) => M.addStation(net, x, y, {size: 'M', type: 'underground'}, c));
        M.addSegment(net, line, a, b, [], 'underground');
        return {line,a,b};
      });
      if (!result.error && g.canConfirm().ok) {
        if (!g.confirmDraft().ok) throw Error('Could not confirm Chengdu fixture line');
        return result;
      }
      g.cancelDraft();
    }
    throw Error('No buildable pair in central Chengdu');
  });
  await until('!CM.game.pending');
  const ym = await E('CM.game.ym()');
  expect(await E('CM.game.startJump(3)'), 'Chengdu quarter did not start');
  await until('!!CM.game.settlementError || (!CM.game.jumping && !CM.game.pending)', 300000);
  const settled = await js(() => {
    const g = CM.game, rows = g.econ.ledger.slice(-3);
    return {ym:g.ym(), funds:g.econ.funds, error:g.settlementError?.message,
      grants:rows.length === 3 && rows.every(r => r.closed && r.grant > 0)};
  });
  expect(!settled.error && settled.ym === ym + 3 && settled.grants, 'Chengdu quarterly settlement failed', settled);
  await js(async () => {
    const saved = await CM.Save.save(CM.game, 'manual');
    if (!saved.ok) throw Error(saved.error);
    const data = await CM.Save.load(saved.slotId);
    CM.endGame();
    CM.loadGame(data);
  });
  await until('!CM.isLoading() && CM.game?.mapId === "cd" && !CM.game.pending', 180000);
  expect(await E(`CM.game.ym()===${settled.ym} && CM.game.econ.funds===${settled.funds}
    && !!CM.game.net.lines[${JSON.stringify(built.line)}] && !!CM.game.net.stations[${JSON.stringify(built.a)}]
    && !!CM.game.net.stations[${JSON.stringify(built.b)}]`), 'Chengdu reopened with a different time, balance or network');
  console.log('PASS Chengdu builds a line, settles three months with grants, and restores the network and funds from browser storage');
}
