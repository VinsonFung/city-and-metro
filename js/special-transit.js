'use strict';
// 地铁芯 · 特色交通。只读本城制式和已发布的运营结果，不持有上一座城市的引用。
(function (CM) {
  const { U, CFG, Metro: M, Fleet: F, icon } = CM, h = U.h;
  const tr = (cn, en) => CM.I18n?.get() === 'en' ? en : cn;
  const label = () => tr('特色交通', 'Local transit');
  // 选图时当前存档可能仍在另一座城市。仅读所选地图的配置，不切换模拟或加载地形。
  function modes(systems = CFG.systems) {
    if (!systems) return [];
    return systems.list.filter(id => id !== systems.def).map(id => ({ id, ...systems[id] }));
  }
  const levels = () => ({ surface:tr('地面','Surface'), elevated:tr('高架','Elevated'), underground:tr('地下','Underground') });
  const colours = { brt:'#167aaf', tram:'#008a76', lrt:'#a45740', mono:'#3266ae', rapid:'#4962ad', maglev:'#087e88' };
  const colourOf = id => colours[id] || '#236ba7';

  // 老地图可能已把同一制式或同名的招牌写入特色列表，先去重再限制卡片数。
  const legacyTitles = new Set(['地铁与跨座式单轨','沿路架起单轨','轻轨与重型地铁','地铁与轻轨','地铁与市域快轨']);
  function features(map) {
    const cards = CM.Traits?.cards(map) || [], extra = map.features || [], S = map.cfg.systems;
    if (!S) return cards.concat(extra);
    const seen = new Set(S.list.filter(k => k !== S.def).map(k => S[k].name));
    return cards.concat(extra).filter(([, title]) => {
      if (legacyTitles.has(title) || seen.has(title)) return false;
      seen.add(title);
      return true;
    });
  }

  function purpose(s, model) {
    switch (s.id) {
      case 'brt': return tr('沿专用道跨岛，接驳地铁枢纽。','Link island districts to metro hubs by busway.');
      case 'tram': return tr('沿街设站，串联街区和地铁站。','Serve local streets and metro stops.');
      case 'maglev': return tr('高架快行，入地接驳航站楼。','Switch to a tunnel before the airport.');
      case 'rapid': return tr('用大站快车连接中心城区与外围组团。','Link the city centre and outer districts with express trains.');
      case 'mono': return s.types?.includes('underground')
        ? tr('沿山势爬坡转弯，串联山城组团。','Follow hillsides and tight bends between districts.')
        : tr('沿干道架设轨道梁，接驳进城地铁。','Follow main roads to feed city metro lines.');
      case 'lrt': return F.formOf(model).id === 'apm'
        ? tr('用自动化胶轮列车接驳新镇住宅区。','Serve new towns with automated rubber-tyred trains.')
        : s.street != null ? tr('沿街铺轨，方便居民就近换乘。','Bring easy transfers to local streets.')
        : tr('用短编组连接社区与地铁干线。','Connect neighbourhoods to metro lines with short trains.');
      default: return '';
    }
  }

  function preview(map, year) {
    const S = map.cfg.systems;
    if (!S) return null;
    const kind = levels(), start = map.cfg.START.y;
    return modes(S).map(s => {
      const first = Math.max(start, s.from || start), at = Math.max(first, year || start);
      // 两个城市的购车规则可能不同，预览只看本城适用车型，不读现存档的购车排序。
      const model = F.MODELS.find(m => m.sys === s.id && m.maps?.includes(map.id) && m.from <= at && at <= m.to);
      const timing = first > (year ?? start)
        ? tr(first + ' 年可建','Build from ' + first)
        : year == null ? tr('开局可建','From the start') : tr('已开放','Available');
      const name = tr(s.name, names[s.id] || s.name);
      const text = year == null ? purpose(s,model) :
        tr('在地铁芯的「特色交通」查看车型和建设条件。','See Local transit in Metro Core for vehicles and construction options.');
      return h('section', { class:'mt-preview', 'data-mode':s.id },
        h('div', { class:'mt-vehicle','aria-hidden':true }, model
          ? h('span',{html:F.sideSVG(model,colourOf(s.id),168)}) : icon(icons[s.id] || 'route',24)),
        h('div',{class:'mt-caption'},
          h('div',{class:'mt-headline'},h('b',null,name),h('span',null,timing)),
          h('small',null,(s.types || Object.keys(kind)).map(t=>kind[t]).join(' / '),' · ',text)));
    });
  }
  const names = { brt: 'BRT', tram: 'Tram', mono: 'Monorail', lrt: 'Light rail', rapid: 'Regional rail', maglev: 'Maglev' };
  const short = s => tr(s.short || s.name, names[s.id] || s.short || s.name);
  function badge(line) {
    const s = M.sysOf(line);
    return s && s.id !== CFG.systems.def ? h('small', { class: 'mt-badge' }, short(s)) : null;
  }
  const icons = { brt: 'bus', tram: 'tram', lrt: 'train', mono: 'monoBeam', maglev: 'maglevCab', rapid: 'rail' };
  for (const [key, path] of Object.entries({
    monoBeam: 'M9 16H6Q4 16 4 12V6Q4 3 8 3H16Q20 3 20 6V12Q20 16 18 16H15M5 10H19M7 13H8M16 13H17M10 21V16H14V21M7 21H17',
    maglevCab: 'M3 5H9Q13 5 16 8L21 13Q23 16 19 16H3M9 5L13 11H19M3 12H8M3 20H21'
  })) CM.ICON[key] = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';

  // 同一游戏只在完成跨年结算后通知。读档、重绘或更换语言都不补发。
  function opening(g) {
    const S = CFG.systems;
    return S && g.clock.m === 1 && S.list.find(id => id !== S.def && S[id].from === g.clock.y);
  }
  function notify(g, ui) {
    const id = opening(g);
    if (!id || g !== CM.game) return;
    const s = CFG.systems[id], title = '开放建设 · ' + s.name;
    if (g.events.some(e => e.y === g.clock.y && e.m === 1 && e.title === title)) return;
    g.logEvent({ tag: '建设', title, desc: '打开地铁芯的「特色交通」查看建设条件和可用车型。' });
    if (ui.tools?.tool === 'line') ui.renderToolOpts();
    if (!g.jumping) {
      ui.toast(tr(title, names[id] + ' construction unlocked'), 'good', {
        label: label(), fn() { if (CM.game === g) ui.openOpsApp('transit'); }
      });
    }
  }

  // 区分用途与工程参数。实际开放条件、层级和费用都取自绘线工具所用的制式表。
  function use(s, model) {
    switch (s.id) {
      case 'brt': return tr('沿专用道快速连接居住区与地铁枢纽。单车运营，客流增加后可换用大容量车辆。', 'Use dedicated busways to connect homes to metro hubs. Larger buses can carry more riders per trip.');
      case 'tram': return tr('沿街串联街区和景点。顺着既有道路铺设地面段，可减少拆迁。', 'Link neighbourhoods and attractions. Follow existing streets at grade to reduce demolition.');
      case 'mono': return tr('列车跨坐在轨道梁上。较小的转弯半径适合沿起伏地形和弯曲走廊布线。', 'Trains ride on a single beam. Tight curves help the line follow winding corridors.');
      case 'maglev': return tr('长站距和缓弯利于提速。进机场前在高架段末端放置虚拟节点，再选「地下」连接航站楼。','Use long runs and gentle curves. Place a waypoint outside the airport, then choose Underground to reach the terminal.');
      case 'rapid': return tr('用大站距连接市中心和外围组团。中心区密集站点可由地铁接驳。', 'Use widely spaced stops between the centre and outlying districts. Connect to local metro services in town.');
      case 'lrt': return F.formOf(model).id === 'apm'
        ? tr('高架自动化轻轨适合串联新镇住宅区，让居民就近换乘地铁。', 'Elevated automated trains connect residential districts with metro stations.')
        : tr('适合中等客流走廊。用较短的编组深入社区，在骨干线路旁布置换乘站。', 'Short trains suit moderate demand. Bring stops closer to homes and connect to trunk lines.');
      default: return s.tip || '';
    }
  }

  // 车辆沿用本城车型侧视图。轨道梁、街道、桥塔和山脊只在展开介绍时生成。
  function scene(s, model) {
    const high = s.types?.[0] === 'elevated', mono = s.id === 'mono', express = s.id === 'maglev' || s.id === 'rapid';
    const colour = colourOf(s.id);
    const skyline = '<path d="M0 80V53H18V43H34V70H42V33H60V61H82V47H99V70H105V25L119 15V70H134V38H154V59H165V47H180V63H186V24H202V42H220V59H237V33H258V70H280V107H0Z" fill="currentColor" opacity=".13"/>';
    const ridge = '<path d="M0 55Q32 11 62 32T132 27T216 25T280 34V112H0Z" fill="currentColor" opacity=".17"/><path d="M0 28Q43 53 68 48T145 52T220 47T280 23" fill="none" stroke="currentColor" opacity=".28"/>';
    const path = high
      ? '<path d="M0 91H280M0 96H280M44 96L54 105V120M74 96L64 105V120M198 96L208 105V120M228 96L218 105V120" stroke-width="3"/><path d="M0 108H27M82 107H124M112 113H180M238 108H280" opacity=".48"/>'
      : '<path d="M0 91H280M0 96H280M0 112H280" /><path d="M0 104H280" stroke-dasharray="15 12" opacity=".6"/><path d="M25 90V30H67M259 90V30H219M25 51L45 30M259 51L239 30M0 38H280" opacity=".65"/>';
    const detail = s.id === 'brt'
      ? '<path d="M25 91V11H31V91M0 44L25 18M31 18L119 72M31 18L80 74M31 18L55 73M25 18L0 72"/>'
      : express ? '<path d="M22 61H65M4 69H51M14 77H64M211 35L253 21L247 30L230 34L212 44L205 43L215 35L198 31L193 26Z"/>'
      : '<path d="M15 90V77M10 76Q6 67 14 58Q26 68 20 77ZM241 90V73M235 73Q228 63 241 51Q254 65 247 73Z"/>';
    const vehicle = model ? F.sideSVG(model, colour, 168) : '';
    return h('div', { class:'mt-art', 'aria-hidden':true, html:
      '<svg viewBox="0 0 280 120" fill="none"><circle cx="209" cy="32" r="20" fill="#efb149" opacity=".68"/>' +
      (mono ? ridge : '') + skyline + '<g stroke="currentColor" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round">' +
      path + detail + '</g><g transform="translate(39 48) scale(1.2)">' + vehicle + '</g></svg>' });
  }

  function comparison(g, s, year, stock) {
    const base = CFG.systems.def, regular = F.buyList({ mapId:g.mapId, clock:{ y:year } }, 0, base);
    const ceiling = (id, models) => {
      const limit = Math.min(CFG.systems[id].maxKmh || 160, Math.max(80, ...models.map(m => m.kmh)));
      const max = Math.max(0, ...M.speedGrades({ sys:id }).map(v => v.kmh).filter(k => k <= limit));
      return max ? max + ' km/h' : '—';
    };
    const capacity = models => {
      const max = Math.max(0, ...models.map(m => m.cap * Math.max(0, ...F.consistOptions(m))));
      return max ? U.fmtInt(max) : '—';
    };
    const row = (title, a, b) => h('div', { class:'mt-compare-row' }, h('span', null, title), h('b', null, a), h('span', null, b));
    const kind = levels();
    const cells = [row(tr('建设对比', 'Compare'), short(s), tr('普通地铁','Metro')),
      row(tr('最高速度档','Top setting'), ceiling(s.id, stock), ceiling(base, regular)),
      row(tr('单班定员','Max capacity'), capacity(stock), capacity(regular))];
    const factor = (id, t) => U.fmtPct(M.sysTrackK({sys:id}, t), 0) + ' / ' + U.fmtPct(M.sysStationTypeK(CFG.systems[id], t), 0);
    for (const t of s.types || Object.keys(kind)) cells.push(row(kind[t], factor(s.id,t), factor(base,t)));
    const show = stock.map(m => F.shortOf(m));
    return h('div', { class:'mt-details' }, h('div', { class:'mt-about' },
      scene(s, stock[0]), h('p', null, use(s, stock[0])),
      h('div', { class:'mt-models' }, h('b', null, year + tr(' 年可购',' models')), h('span', null, show.join(' · ') || '—'))),
      h('div', { class:'mt-compare' }, cells, h('p', null, tr('按当年可购车型和最长站台比较。各层造价依次为轨道 / 车站，相对同层地铁的基础造价，不含高速附加和拆迁。', 'For the listed year and longest platforms. Track / station base costs relative to metro at the same level, before speed premiums and demolition.'))));
  }

  // 编译时已按交路生成站序和区间长度。按线路计里程、按车站去重，额外交路不再加一遍里程。
  function summary(g, id) {
    const C = g.compiled, lines = new Map(), stations = new Set(), transfers = new Set(), metro = new Set();
    const net = g.net;
    for (const rt of C.routes) {
      const lid = rt.lineId, L = net.lines[lid];
      if (!L) continue;
      const sid = M.sysId(L);
      if (sid === CFG.systems.def) metro.add(lid);
      if (sid !== id) continue;
      let row = lines.get(lid);
      if (!row) {
        row = { lid, L, routes:[], stops:new Set(), km:0, vehicles:[], riders:0, lf:0 };
        lines.set(lid, row);
      }
      row.routes.push(rt);
      for (const k of rt.stIdx) if (C.serviced[k]) { stations.add(k); row.stops.add(k); }
    }
    if (!lines.size) return { rows:[] };
    if (metro.size) for (const k of stations) {
      for (const lid of M.xferLines(C, k)) if (metro.has(lid)) { transfers.add(k); break; }
    }
    for (const t of g.fleet?.trains || []) lines.get(t.line)?.vehicles.push(t);
    const ready = g.model.trafficReady() && !g.model.dailyStale;
    const finance = ready ? CM.Finance.compute(g) : null;
    if (finance?.ready) for (const f of finance.lines) {
      const r = lines.get(f.lid);
      if (r) { r.riders = f.riders; r.balance = f.net; }
    }
    if (ready) for (const c of CM.Tasks.crowdOf(g)) {
      const r = lines.get(c.lid);
      if (r) { r.lf = c.lf; r.noTrain = c.noTrain; }
    }
    let km = 0, peak = 0, vehicles = 0, riders = 0, balance = 0, pending = false, active = 0;
    const rows = M.sortIds([...lines.keys()]).map(lid => lines.get(lid));
    for (const r of rows) {
      for (const seg of M.lineSegs(net, r.lid)) r.km += (C.segs.get(seg.id)?.g.lenM || 0) / 1000;
      for (const k of r.stops) if (transfers.has(k)) { r.transfer = true; break; }
      r.calc = !Number.isFinite(r.balance);
      if (r.calc) pending = true;
      else { riders += r.riders; balance += r.balance; }
      if (g.fleet && !r.vehicles.length) r.noTrain = true;
      if (!r.noTrain) { peak = Math.max(peak, r.lf); active++; }
      km += r.km; vehicles += r.vehicles.length;
    }
    return { rows, km, peak, active, riders, pending, balance, vehicles, stations:stations.size, transfers:transfers.size, hasMetro:metro.size > 0 };
  }

  function advice(g, s, data, r, stock) {
    if (r.calc) return;
    if (r.noTrain) return [5, tr('高峰无车运行，检查配车、速度和站台长度。', 'No peak service. Check the fleet, speed and platform length.'), 'ops'];
    if (r.lf > 1) {
      if (s.id === 'brt') {
        const larger = stock.find(m => r.vehicles.some(t => F.model(t.model).cap < m.cap));
        if (larger) return [4, tr('高峰拥挤，可将小车换成 ', 'Crowded at peak. Upgrade smaller buses to ') + F.shortOf(larger), 'ops'];
      }
      if (s.id === 'mono' || s.id === 'lrt' || s.id === 'tram') {
        const limit = Math.min(...r.routes.map(rt => rt.cars));
        if (r.vehicles.some(t => F.consistOptions(F.model(t.model), limit).some(n => n > t.cars))) {
          return [4, tr('高峰拥挤，沿线站台还能容纳更长的编组。', 'Peak loads are high. Platforms can accommodate longer trains.'), 'ops'];
        }
      }
      return [3, tr('高峰拥挤，检查发车间隔和可用车辆。', 'Check dispatch intervals and available vehicles at peak times.'), 'ops'];
    }
    if (s.id === 'maglev' || s.id === 'rapid') {
      // 以列车从静止加速再制动所需的最短直线距离判断，排除加开交路。
      for (const rt of r.routes) {
        if (rt.svc) continue;
        const distance = (rt.kmh / 3.6) ** 2 / CFG.metro.accel;
        const k = rt.legLenM.findIndex(m => m < distance);
        if (k < 0) continue;
        const a = gName(rt.stIds[k]), b = gName(rt.stIds[(k+1) % rt.stIds.length]);
        if (!a || !b) continue;
        const stretch = a + ' – ' + b + ' · ' + U.fmtNum(rt.legLenM[k] / 1000, 1) + ' km';
        return [2, stretch + (s.id === 'rapid' && !r.L.svcs?.length && r.stops.size > 4
          ? tr('，站距偏短，可比较快车交路。', '. Short spacing. Consider express service.')
          : tr('，站距限制提速，延伸时可拉开站距。', '. Limited room to accelerate. Space new stops farther apart.')), 'info'];
      }
    }
    if (data.hasMetro && !r.transfer && r.stops.size >= 3 && ['brt','lrt','tram','mono'].includes(s.id))
      return [1, tr('尚未接入地铁，可利用同站换乘或增设换乘通道。', 'No metro interchange. Consider sharing a station or adding a passage.'), 'st'];
    function gName(sid) { return g.net.stations[sid]?.name; }
  }

  function operations(g, s, data, stock, api) {
    const wait = tr('计算中','Pending'), metric = (title, value) => h('div', null, h('small', null, title), h('b', null, value));
    const head = h('div', { class:'mt-heading' }, h('b', null, tr('运营概况','Operations')),
      h('small', null, tr('已建线路 · 日均按上车人次统计','Built lines · average daily boardings')));
    const stats = h('div', { class:'mt-grid' },
      metric(tr('运营 / 已建线路','Running / built'), data.pending ? '— / ' + data.rows.length : data.active + ' / ' + data.rows.length), metric(tr('里程','Length'), U.fmtNum(data.km,1) + ' km'),
      metric(tr('车站','Stops'), data.stations), metric(tr('地铁换乘站','Metro links'), data.transfers),
      metric(tr('日均上车','Daily boardings'), data.pending ? wait : U.fmtPeople(data.riders)),
      metric(tr('高峰最高满载率','Peak load'), data.pending ? wait : data.active ? U.fmtPct(data.peak,0) : '—'),
      metric(tr('配属车辆','Assigned fleet'), data.vehicles + (s.id === 'brt' ? tr(' 辆','') : tr(' 列',''))),
      metric(tr('月盈亏估算','Est. net / mo'), data.pending ? wait : api.money(data.balance)));
    const suggestions = [];
    const buttons = data.rows.map(r => {
      const gone = g.draft && !g.draft.net.lines[r.lid];
      const hint = !gone && advice(g, s, data, r, stock);
      if (hint) suggestions.push({ r, hint });
      const load = r.calc ? wait : r.noTrain ? tr('高峰无车','No peak service') : tr('高峰 ','Peak ') + U.fmtPct(r.lf,0);
      return h('div', { class:'mt-line', 'data-lid':r.lid },
        h('button', { class:'mt-open', onclick:() => api.line(r.lid, 'info') },
          api.lb(r.L), h('span', { class:'mt-name' }, h('b', null, r.L.name),
            h('small', null, U.fmtNum(r.km,1) + ' km · ' + r.stops.size + tr(' 站',' stops') + (r.calc ? '' : ' · ' + U.fmtPeople(r.riders) + tr(' 人次/日',' / day')))),
          h('span', { class:'mt-load' + (!r.calc && (r.noTrain || r.lf > 1) ? ' warn' : '') }, load)),
        gone ? h('small', null, tr('草案已移除','Removed in plan')) :
          h('button', { class:'mt-manage', onclick:() => api.line(r.lid,'ops') },
            tr('调度','Manage'), icon('chev',14)));
    });
    const tips = suggestions.sort((a,b) => b.hint[0] - a.hint[0] || b.r.lf - a.r.lf).slice(0,2)
      .map(({r, hint}) => h('button', { class:'mt-hint', onclick:() => api.line(r.lid, hint[2]) },
        api.lb(r.L), h('span', null, h('b', null, r.L.name), ' · ', hint[1]), icon('chev',15)));
    return [h('section', { class:'mc-card mt-stats' }, head, stats),
      tips.length ? h('div', { class:'mt-tips' }, tips) : null, h('section', { class:'mc-card mt-lines' }, buttons)];
  }

  function view(g, s, api) {
    const id = s.id, y = g.clock.y, open = M.sysOpen(id,y), year = open ? y : s.from;
    const stock = F.buyList(open ? g : { mapId:g.mapId, clock:{ y:year } }, 0, id);
    const data = summary(g,id), built = !!data.rows.length;
    const expanded = api.expanded ?? !built;
    const drafts = g.draft ? Object.values(g.draft.net.lines).filter(L => !g.net.lines[L.id] && M.sysId(L) === id) : [];
    const status = open ? tr('已开放','Available') :
      year + tr(' 年开放 · 还需 ',' · Opens in ') + (year-y) + tr(' 年', year-y === 1 ? ' year' : ' years');
    const title = h('div', { class:'mt-title' }, icon(icons[id] || 'route',22),
      h('div', null, h('b', null, tr(s.name, names[id] || s.name)), h('small', { class:open ? 'available' : '' }, status)));
    const toggle = h('button', { class:'mt-toggle', onclick() {
      const show = toggle.getAttribute('aria-expanded') !== 'true';
      api.toggle(show); setGuide(show);
    } });
    function setGuide(show) {
      toggle.setAttribute('aria-expanded', String(show));
      toggle.replaceChildren(show ? tr('收起介绍','Hide guide') : tr('制式介绍','Show guide'), icon('chev',14));
      if (show) header.appendChild(comparison(g,s,year,stock));
      else header.querySelector('.mt-details')?.remove();
    }
    const build = h('button', { class:'btn primary mt-build', disabled:!open, onclick:() => api.build(id) },
      icon(open ? 'plus' : 'lock',16), open ? tr(id === 'brt' ? '规划 BRT 线路' : '规划' + short(s) + '线路', 'Plan ' + short(s)) : tr('暂未开放建设','Locked'));
    const header = h('section', { class:'mc-card mt-intro', 'data-mode':id },
      h('div', { class:'mt-top' }, title, toggle, build));
    setGuide(expanded);
    return h('div', { class:'mt-page' }, header,
      drafts.length ? h('section', { class:'mc-card mt-planned' },
        h('b', null, tr('草案新线 · 未计入运营','Planned · excluded from totals')),
        drafts.map(L => h('button', { onclick:() => api.line(L.id,'st') }, api.lb(L), h('span',null,L.name), icon('chev',16)))) : null,
      built ? operations(g,s,data,stock,api) : null);
  }
  CM.SpecialTransit = { label, modes, badge, opening, notify, view, preview, features, icon: s => icons[s.id] || 'route' };
})(window.CM);
