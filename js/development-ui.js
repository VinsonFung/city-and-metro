'use strict';
// 城市发展沿用右侧详情栈。只把界面展开状态留在此处，所有进度和操作由 Development 管理。
(function (CM) {
  const h = CM.U.h, ic = CM.icon, UI = CM.UI;
  // 使用既有语言切换器处理动态重绘与读档，标签保持短小，窄屏下也能看全。
  if (CM.I18N_EN) Object.assign(CM.I18N_EN, {
    '工作日居民全天乘地铁比例': 'Residents’ metro share on weekdays',
    '周末居民全天乘地铁比例': 'Residents’ metro share on weekends',
    '居民早高峰平均通勤': 'Residents’ average morning commute',
    '请先让地铁服务工作日通勤乘客': 'Serve weekday commuters by metro first',
    '请先让地铁服务本片区的早高峰通勤乘客': 'Serve local morning commuters by metro first',
    '还需增加本片区的早高峰地铁出行占比': 'Increase the local morning metro share',
    '请恢复两条线路运营后再核算': 'Resume both lines to check progress',
    '请恢复相关线路的早高峰运营后再核算': 'Restore morning service on the affected lines',
    '步行 15 分钟能到达运营车站的居民比例': 'Residents within a 15-minute walk of an active station',
    '步行 15 分钟可达地铁的岗位比例': 'Jobs within a 15-minute walk of metro service',
    '同一连通线网内的运营车站': 'Operating stations in one connected network',
    '之间的换乘步行时间': ' transfer walking time', '到发客流的地铁占比': ' metro share of arrivals and departures',
    '全市地铁出行分担率': 'Citywide metro share', '工作日全市居民平均通勤时间': 'Average weekday commute',
    '连续 3 个完整月，运营收入覆盖率达到': 'For three full months, reach a cost recovery ratio of',
    '票价降幅超过 5% 的月份暂不计入': 'Months with fare cuts over 5% do not count',
    '第一座三线换乘枢纽': 'First three-line interchange', '地铁接驳机场': 'Airport connection',
    '首次全年运营盈余': 'First annual operating surplus', '首次城际联通': 'First intercity connection',
    '本市线网已连接相邻城市': 'Your network now connects to a neighboring city',
    '城市发展补助': 'City development grant', '自愿挑战': 'Optional challenges',
    '正在更新交通数据': 'Updating travel data', '正在复核': 'Checking results',
    '请在本轮结算结束后再调整规划': 'Wait for the current update to finish before changing your plan.',
    '原有建设计划 · 可随时移除，不设期限': 'Earlier plan · No deadline. Dismiss at any time.',
    '本局已关闭发展目标': 'Development goals are disabled', '可继续自由建设。运营提醒仍可在待办中查看。': 'Keep building freely. Operational alerts are available in your to-do list.',
    '城市规划': 'Plans', '市民需求': 'Needs', '城市故事': 'Stories', '政府委托': 'Contracts', '发展历程': 'History',
    '选择此规划': 'Start plan', '更换为此规划': 'Switch plan', '更换当前规划？': 'Switch to a new plan?',
    '更换规划': 'Switch plan', '放弃当前规划？': 'Drop the current plan?', '放弃规划': 'Drop plan',
    '追踪目标': 'Track', '取消追踪': 'Untrack', '显示追踪': 'Show tracker', '收起追踪': 'Hide tracker',
    '自动推荐': 'Auto-suggest', '推荐目标': 'Suggested goal', '推荐': 'Suggested',
    '未手动追踪时，推荐一项城市故事或市民需求': 'Suggest a local story or request when no goals are tracked',
    '收起推荐': 'Hide tip', '显示推荐': 'Show tip', '收起推荐，可在城市发展中恢复': 'Show the suggestion again in City Development.',
    '建设专项': 'Construction grant', '仅用于建设和改造': 'For construction and upgrades only',
    '收起追踪，可在城市发展中恢复': 'Hide the tracker. Show it again in City Development.',
    '最多追踪 3 项': 'Track up to 3 goals', '最多追踪 3 项，请先取消一项': 'Untrack a goal first. The limit is three.',
    '查看地图': 'Show on map', '暂不考虑': 'Not now', '暂不考虑这项需求？': 'Set this request aside?',
    '从地图添加区域': 'Add from map', '点选一个开放区域': 'Pick an open district',
    '此处暂无可规划区域': 'No eligible district here',
    '移出列表': 'Remove', '往期目标': 'Earlier goal', '自主规划': 'Your plan', '规划预览': 'Preview',
    '选择区域': 'Select areas', '按区域预览': 'Preview by area', '选择发展方向': 'Choose a focus', '更换发展方向': 'Change focus',
    '可同时选择多个开放区域。定位按钮可查看位置。': 'Choose one or more open areas. Use the location icon to see them on the map.',
    '选一个发展方向，路线和建法由你决定。规划不限期，可随时暂停或更换。': 'Choose a goal and build your own way. No deadlines. Pause or change your plan anytime.',
    '这里暂时没有新目标': 'No new goals here yet', '试试选择其他区域，或等新线路运营后回来看看。': 'Try another area or come back once new lines are in service.',
    '骨干网络': 'Core network', '民生交通': 'Local access', '新城发展': 'New towns', '综合枢纽': 'Major hubs',
    '换乘优化': 'Transfers', '绿色出行': 'Green travel', '稳健经营': 'Finances', '高效通勤': 'Commuting',
    '按自己的节奏改善交通。数据核实后自动记录成效，暂不处理没有惩罚。': 'Improve transit at your own pace. Verified results count automatically. There is no penalty for waiting.',
    '城市故事认可已有建设成果。错过活动不会扣款。': 'Existing service counts. Missing an event has no financial penalty.',
    '暂无开放的章节': 'No open chapters', '新的故事随城市发展展开。已结束的章节可在发展历程中回顾。': 'Stories unfold as your city develops. Revisit past chapters in History.',
    '暂无新的出行需求': 'No new requests', '交通数据稳定后，客流、拥堵和接驳方面的问题会出现在这里。': 'Ridership, congestion and access issues appear here when traffic data settles.',
    '未完成不发奖励，不扣拨款和满意度': 'No reward if missed. Grants and satisfaction are unaffected.',
    '暂无政府委托': 'No contracts available', '在支持政府合同的城市开启经营挑战，即可查看招标条件。': 'Check tender requirements in Challenge mode in a city with government contracts.',
    '查看更早记录': 'Show older records', '查看成果': 'View results', '已关闭发展目标': 'Goals are off',
    '等待第一份记录': 'No records yet', '完成规划、回应需求或达成里程碑后，建设成果会记录在这里。': 'Completed plans, fulfilled requests and milestones will appear here.',
    '建设前': 'Before', '改善后': 'After', '核实中': 'Checking', '已暂停': 'Paused', '关闭发展目标': 'Disable goals'
  });
  const tabs = [
    ['plan', '城市规划', 'map'], ['need', '市民需求', 'people'], ['story', '城市故事', 'book'],
    ['ppp', '政府委托', 'briefcase'], ['history', '发展历程', 'trophy']
  ];
  const kindLabels = { plan: '自主规划', story: '城市故事', need: '市民需求', legacy: '往期目标', milestone: '里程碑', opt: '自愿挑战' };
  const tabOf = t => t.kind === 'legacy' ? 'need' : t.kind === 'opt' ? 'ppp' : t.kind;
  const date = d => d && d.length >= 2 ? d[0] + ' 年 ' + d[1] + ' 月' : '';
  const pct = t => Math.round(CM.U.clamp(Number(t.result && t.result.progress) || 0, 0, 1) * 100);
  const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const memo = new WeakMap();
  function local(g) {
    if (!memo.has(g)) memo.set(g, { areas: [], selecting: false, preview: '', limit: 12, filter: 'all', pins: [] });
    return memo.get(g);
  }
  const button = (text, icon, on, cls, attr) => h('button', Object.assign({ type: 'button', class: cls || 'btn sm', onclick: on }, attr), icon ? ic(icon, 14) : null, text);
  const tip = text => h('div', { class: 'dv-note' }, text);
  const empty = (icon, title, desc) => h('div', { class: 'dv-empty' }, ic(icon, 24), h('b', null, title), tip(desc));
  const head = (title, count) => h('div', { class: 'dv-head' }, h('b', null, title), count != null ? h('small', null, count) : null);
  const validGame = g => !!g && !g.tutorial && !g.noTasks && !CM.DATA.tutorial;
  function refresh(ui, top) {
    if (!ui.topIs(['tasks'])) return;
    ui.renderPage(false);
    if (top) ui.rBody.scrollTop = 0;
  }
  function open(ui, tab, id) {
    ui.taskTab = tab;
    if (tab === 'history' && id != null) local(ui.g()).historyTarget = id;
    ui.openPage('tasks', tab, { root: true });
    ui.rBody.scrollTop = 0;
    if (id == null) return;
    const node = Array.from(ui.rBody.querySelectorAll('[data-dv-id]')).find(el => el.dataset.dvId === String(id));
    if (node) {
      node.scrollIntoView({ block: node.offsetHeight > ui.rBody.clientHeight ? 'start' : 'nearest' });
      node.classList.add('dv-focused');
    }
  }
  // 仅接管下一次点击。切换工具、打开面板和 Esc 都恢复原有选择行为。
  function cancelPick(ui) {
    if(!ui._dvPick)return false;
    ui._dvPick.el.remove();
    ui._dvPick=null;
    return true;
  }
  function startPick(ui,g) {
    cancelPick(ui);
    ui.closePanel(true);
    ui.tools.setTool('select');
    const el=h('div',{class:'dv-hud dv-pick glass'},
      h('b',null,'点选一个开放区域'),button('取消',null,()=>{cancelPick(ui);open(ui,'plan');},'btn sm'));
    ui._dvPick={g,el};
    ui.feed.appendChild(el);
  }
  function pick(ui,g,p) {
    if(!ui._dvPick || ui._dvPick.g!==g)return false;
    const c=g.city.cellAt(p.x,p.y),id=c>=0 && String(g.city.regions[g.city.region[c]]?.id);
    const m=local(g);
    cancelPick(ui);
    if(id && !g.city.cellLocked(c) && CM.Development.regions(g).areas.some(a=>a.id===id)) {
      if(!m.areas.includes(id))m.areas.push(id);
      m.preview='';
    } else ui.toast('此处暂无可规划区域','warn');
    m.selecting=true;
    open(ui,'plan');
    return true;
  }
  function act(ui, g, op, id, areas) {
    if (ui.g() !== g) return;
    const oldPage = ui.rBody.firstChild;
    const result = CM.Development.action(g, op, id, areas);
    if (!result || !result.ok) {
      ui.toast(result && result.message || '当前目标已变化，请重新查看。', 'warn');
      refresh(ui);
      return;
    }
    if (op === 'focus') return;
    const m = local(g);
    if (op === 'select') { m.preview = ''; m.selecting = false; }
    ui.markUnsaved(); ui.scheduleAutosave();
    updateHUD(ui, g);
    // action 通常同步发出 tasksUpdated，避免连做两次全市统计。
    if (ui.rBody.firstChild === oldPage) refresh(ui);
    if (op === 'select') ui.rBody.scrollTop = 0;
  }
  function evidence(t) {
    const r = t.result || {};
    if (r.pending) return r.detail || '正在核实交通数据';
    if (r.detail) return r.detail;
    const unit = r.unit || t.unit || '';
    return Number.isFinite(r.value) ? '当前 ' + (+r.value.toFixed(1)) + unit : '';
  }
  function line(t) {
    const p = pct(t), r = t.result || {};
    return h('div', { class: 'dv-progress' },
      h('div', { class: 'dv-meter', role: 'progressbar', 'aria-label': t.title, 'aria-valuenow': p, 'aria-valuemin': 0, 'aria-valuemax': 100 },
        h('i', { style: { width: p + '%' } })),
      h('b', null, r.pending ? '核实中' : p + '%'));
  }
  function reward(g, t) {
    if (g.econ.mode !== 'challenge') return null;
    const sat = t.kind === 'need';
    if (!(t.reward > 0) && !sat) return null;
    return h('span', { class: 'dv-reward' },
      t.reward > 0 ? [ic('gift', 13), t.specialFund ? h('span', { 'data-tip': '仅用于建设和改造' }, '建设专项') : null, CM.U.fmtMoney(t.reward)] : null,
      sat ? [ic('smile', 13), '满意度 +2（6 个月）'] : null);
  }
  function card(ui, g, v, t, preview) {
    const plan = t.kind === 'plan', tracked = t.tracked || v.tracked.some(x => x.id === t.id);
    const label = preview ? '规划预览' : plan && v.paused ? '已暂停' : kindLabels[t.kind];
    const controls = h('div', { class: 'dv-actions' });
    const go = op => () => act(ui, g, op, t.id);
    if (preview) {
      const ids = local(g).areas.slice();
      const choose = () => act(ui, g, 'select', t.id, ids);
      controls.appendChild(button(v.plan ? '更换为此规划' : '选择此规划', 'check', () => {
        if (v.plan) ui.confirm('更换当前规划？', '将停止记录「' + v.plan.title + '」并改为「' + t.title + '」。现有建设全部保留，不扣款。', '更换规划', choose);
        else choose();
      }, 'btn sm primary', { disabled: !!t.disabled }));
    } else {
      controls.appendChild(button(tracked ? '取消追踪' : '追踪目标', tracked ? 'starOn' : 'star', go(tracked ? 'untrack' : 'track'),
        tracked ? 'btn sm' : 'btn sm primary', { 'aria-pressed': String(!!tracked) }));
      if (t.points && t.points.some(point)) controls.appendChild(button('查看地图', 'locate', go('focus')));
      if (plan) {
        controls.appendChild(button(v.paused ? '继续' : '暂停', v.paused ? 'play' : 'pause', go(v.paused ? 'resume' : 'pause')));
        controls.appendChild(button('放弃', null, () => ui.confirm('放弃当前规划？', '停止记录「' + t.title + '」。已建成的线路和车站都会保留，不扣款。', '放弃规划', go('abandon'), true), 'btn sm ghost'));
      }
      if (t.kind === 'need' || t.kind === 'legacy') {
        controls.appendChild(button('暂不考虑', null, () => ui.confirm('暂不考虑这项需求？', '「' + t.title + '」将移出列表，不影响拨款和满意度。', '移出列表', go('dismiss')), 'btn sm ghost'));
      }
    }
    return h('article', { class: 'dv-card dv-' + t.kind + (tracked && !preview ? ' ws-tracked' : ''), 'data-dv-id': t.id },
      h('div', { class: 'dv-info' }, h('b', null, label), !preview && v.recommended?.id === t.id ? h('b', { class: 'dv-tip' }, '推荐') : null,
        t.deadline ? h('span', null, '至 ' + date(t.deadline)) : null, reward(g, t)),
      h('h3', null, t.title), t.desc ? tip(t.desc) : null,
      t.goal ? h('div', { class: 'dv-goal' }, ic('target', 15), h('span', null, t.goal)) : null,
      !preview && t.result ? line(t) : null, evidence(t) ? tip(evidence(t)) : null,
      controls);
  }
  function plans(ui, g, body, v, m) {
    if (v.plan) body.appendChild(card(ui, g, v, v.plan, false));
    else body.appendChild(tip('选一个发展方向，路线和建法由你决定。规划不限期，可随时暂停或更换。'));
    const selected = v.areas.filter(a => m.areas.includes(a.id));
    const switchArea = id => {
      m.areas = id == null ? [] : m.areas.includes(id) ? m.areas.filter(x => x !== id) : m.areas.concat(id);
      m.preview = '';
      refresh(ui);
    };
    const areaBox = h('section', { class: 'dv-areas' },
      button(null, 'map', () => { m.selecting = !m.selecting; refresh(ui); }, 'dv-toggle', { 'aria-expanded': String(m.selecting) }));
    areaBox.firstChild.append(h('span', null, selected.length ? selected.map(a => a.name).join('、') : '全市'), h('b', null, m.selecting ? '完成' : '选择区域'));
    if (m.selecting) {
      areaBox.appendChild(h('div', { class: 'dv-group' },
        tip('可同时选择多个开放区域。定位按钮可查看位置。'),
        button('从地图添加区域','map',()=>startPick(ui,g),'dv-select dv-add-area'),
        button('全市', 'globe', () => switchArea(null), 'dv-select', { 'aria-pressed': String(!selected.length) }),
        v.areas.map(a => {
          const on = m.areas.includes(a.id);
          return h('div', { class: 'dv-area' },
            button(a.name, on ? 'check' : 'plus', () => switchArea(a.id), 'dv-select', { 'aria-pressed': String(on) }),
            point(a) ? button(null, 'locate', () => {
              const k = g.city.regions.findIndex(r => String(r.id) === a.id);
              if (k >= 0 && g.city.regions[k].bbox) ui.locateRegion(k);
              else ui.locatePoint(a.x, a.y, a.name, 1.5);
            }, 'iconbtn', { 'aria-label': '定位' + a.name, 'data-tip': '定位' + a.name }) : null);
        })));
    }
    body.append(head(v.plan ? '更换发展方向' : '选择发展方向', '按区域预览'), areaBox);
    if (!v.plans.length) {
      body.appendChild(empty('target', '这里暂时没有新目标', '试试选择其他区域，或等新线路运营后回来看看。'));
      return;
    }
    const chosen = v.plans.find(t => t.id === m.preview) || v.plans[0];
    body.appendChild(h('div', { class: 'dv-directions' }, v.plans.map(t => button(t.title, null, () => {
      m.preview = t.id; refresh(ui);
    }, 'dv-select', { 'aria-pressed': String(t === chosen) }))));
    body.appendChild(card(ui, g, v, chosen, true));
  }
  function history(ui, g, body, v, m) {
    const states = { done: '完成', failed: '未完成', withdrawn: '撤销', expired: '已结束' };
    const filters = [['all', '全部'], ['milestone', '里程碑'], ['need', '市民'], ['story', '故事'], ['plan', '规划'], ['opt', '委托'], ['legacy', '往期']];
    // 从时代详情或完成提示跳转时，旧筛选条件和分页不应挡住目标记录。
    const target = m.historyTarget;
    if (target != null) {
      const i = v.history.findIndex(t => t.id === target);
      if (i >= 0 && (m.filter !== 'all' || i >= m.limit)) {
        const kind = v.history[i].kind;
        m.filter = filters.some(([k]) => k === kind) ? kind : 'all';
      }
      m.historyTarget = null;
    }
    const rows = m.filter === 'all' ? v.history : v.history.filter(t => t.kind === m.filter);
    if (target != null) m.limit = Math.max(m.limit, rows.findIndex(t => t.id === target) + 1);
    body.appendChild(h('div', { class: 'dv-filters' }, filters.filter(([k]) => k === 'all' || k === m.filter || v.history.some(t => t.kind === k)).map(([k, l]) =>
      button(l, null, () => { m.filter = k; m.limit = 12; refresh(ui, true); }, 'dv-select', { 'aria-pressed': String(k === m.filter) }))));
    if (!rows.length) body.appendChild(empty('trophy', '等待第一份记录', '完成规划、回应需求或达成里程碑后，建设成果会记录在这里。'));
    for (const t of rows.slice(0, m.limit)) {
      const ok = !t.status || t.status === 'done', r = t.result || {};
      const unit = r.unit || t.unit || '';
      const compare = ok && Number.isFinite(t.baseline) && Number.isFinite(r.value) && !!unit;
      const pair = compare ? h('div', { class: 'dv-comparison' },
        h('div', null, h('small', null, '建设前'), h('b', null, t.baseline + unit)),
        ic('arrowR', 14), h('div', null, h('small', null, '改善后'), h('b', null, r.value + unit))) : null;
      const detail = evidence(t), feedback = t.feedback || r.feedback;
      body.appendChild(h('article', { class: 'dv-event' + (ok ? '' : ' dv-closed'), 'data-dv-id': t.id },
        h('span', { class: 'dv-dot' }, ic(t.kind === 'milestone' ? 'trophy' : ok ? 'check' : 'clock', 14)),
        h('div', { class: 'dv-info' }, h('b', null, date(t.date)), h('span', null, kindLabels[t.kind] || '发展记录'), !ok ? states[t.status] : null),
        h('h3', null, t.title), t.desc && t.desc !== detail ? tip(t.desc) : null, pair,
        detail && !(compare && detail.includes('→')) ? tip(detail) : null,
        feedback ? h('div', { class: 'dv-quote' }, feedback) : null, ok ? reward(g, t) : null,
        t.points?.some(point) ? button('查看地图', 'locate', () => act(ui, g, 'focus', t.id), 'dv-tool') : null));
    }
    if (rows.length > m.limit) body.appendChild(button('查看更早记录', 'calMonth', () => { m.limit += 12; refresh(ui); }));
  }

  UI.prototype.page_tasks = function (id) {
    const ui = this, g = ui.g(), m = local(g);
    const tab = tabs.some(t => t[0] === id) || id === 'todo' ? id : id === 'active' ? 'ppp' : id === 'done' || id === 'failed' ? 'history' : 'plan';
    ui.taskTab = tab;
    const el = h('div', { class: 'tk-page dv-page' }), body = h('div', { class: 'dv-body' });
    const nav = tabId => () => {
      const top = ui.stack[ui.stack.length - 1];
      if (top && top.kind === 'tasks') { top.id = tabId; refresh(ui, true); }
    };
    el.appendChild(h('nav', { class: 'dv-nav', 'aria-label': '城市发展' }, tabs.map(([k, title, icon]) =>
      button(title, icon, nav(k), 'dv-tab', { 'aria-pressed': String(tab === k) }))));
    const enabled = validGame(g), tc = CM.Todo.count(g, ui);
    const v = enabled ? CM.Development.view(g, m.areas, tab) : null;
    const n = v ? v.tracked.length : 0;
    const canShow = n || v?.recommended;
    const visibility = n ? (v.collapsed ? '显示追踪' : '收起追踪') : (v?.collapsed ? '显示推荐' : '收起推荐');
    el.append(h('div', { class: 'dv-line' },
      enabled ? button([h('span', { class: 'switch' + (v.autoRecommend ? ' on' : '') }, h('i')), '自动推荐'], null, () => act(ui, g, 'autoRecommend'), 'dv-tool dv-auto',
        { role: 'switch', 'aria-checked': String(!!v.autoRecommend), 'data-tip': '未手动追踪时，推荐一项城市故事或市民需求' }) :
        h('span', null, g.noTasks ? '已关闭发展目标' : '青湾教程'),
      canShow ? button([visibility, n ? ' ' + n + '/3' : null], v.collapsed ? 'eye' : 'eyeOff', () => act(ui, g, 'collapse'), 'dv-tool', { 'aria-pressed': String(!v.collapsed) }) : null,
      !g.tutorial ? button('待办' + (tc.n ? ' · ' + tc.n : ''), 'tasks', nav('todo'), 'dv-tool' + (tc.urgent ? ' bad' : ''), { 'aria-pressed': String(tab === 'todo') }) : null), body);
    const settled = g.model.settledAt;
    ui.live.push(() => { if (g.model.settled && settled !== g.model.settledAt) refresh(ui); });
    if (tab === 'todo' && !g.tutorial) CM.Todo.render(ui, g, body);
    else if (!enabled) {
      const tutorial = g.tutorial || CM.DATA.tutorial;
      body.appendChild(tutorial ? empty('flag', tabs.find(k => k[0] === tab)?.[1] || '城市发展', {
        plan: '在城市地图中，选择想改善的区域和发展方向。如何建造由你决定。',
        need: '客流稳定后可查看市民的出行难题，定位到地图寻找解决办法。',
        story: '城市有自己的历史背景和发展机会。提前建成的线路也会被认可。',
        ppp: '经营挑战中可以投标政府合同，或主动接受限时挑战。',
        history: '这里会记录你的建设成果和城市里程碑。'
      }[tab]) : empty('map', '本局已关闭发展目标', '可继续自由建设。运营提醒仍可在待办中查看。'));
    } else if (tab === 'plan') plans(ui, g, body, v, m);
    else if (tab === 'need' || tab === 'story') {
      const need = tab === 'need', list = need ? v.needs : v.stories;
      if (!list.length) body.appendChild(need ? empty('people', '暂无新的出行需求', '交通数据稳定后，客流、拥堵和接驳方面的问题会出现在这里。')
        : empty('book', '暂无开放的章节', '新的故事随城市发展展开。已结束的章节可在发展历程中回顾。'));
      else {
        body.appendChild(tip(need ? '按自己的节奏改善交通。数据核实后自动记录成效，暂不处理没有惩罚。' : '城市故事认可已有建设成果。错过活动不会扣款。'));
        const en = CM.I18n?.get() === 'en';
        if (list.length > 1) {
          const order = h('div', { class: 'seg-ctl sm ws-task-order', role: 'group', 'aria-label': en ? 'Sort goals' : '目标排序' });
          for (const [key, name] of [['default', en ? 'Default' : '默认顺序'], ['tracked', en ? 'Tracked first' : '追踪优先'], ['progress', en ? 'Progress' : '完成度']]) {
            const active = (m.order || 'default') === key;
            order.appendChild(button(name, null, () => { m.order = key; refresh(ui); }, active ? 'on' : 'ws-idle', { 'aria-pressed': String(active) }));
          }
          body.appendChild(order);
        }
        const sorted = list.slice();
        if (m.order === 'progress') sorted.sort((a, b) => pct(b) - pct(a));
        if (m.order === 'tracked') {
          const tracked = t => Number(!!t.tracked || v.tracked.some(item => item.id === t.id));
          sorted.sort((a, b) => tracked(b) - tracked(a));
        }
        for (const t of sorted) body.appendChild(card(ui, g, v, t, false));
      }
    } else if (tab === 'ppp') {
      const count = ui.developmentContracts(body);
      if (CM.Corp && CM.Corp.enabled(g)) {
        if (count) body.appendChild(head('政府合同'));
        ui.corpTab(body);
      } else if (!count) body.appendChild(empty('briefcase', '暂无政府委托', '在支持政府合同的城市开启经营挑战，即可查看招标条件。'));
    } else history(ui, g, body, v, m);
    return { title: '城市发展', el };
  };

  // 复用已有的提示栏，跟随界面缩放、沉浸模式、手机安全区和工具栏变化。
  function updateHUD(ui, g) {
    if(ui._dvPick && (ui._dvPick.g!==g || !ui.right.classList.contains('closed') || ui.tools.tool!=='select'))cancelPick(ui);
    const m = local(g), v = validGame(g) ? CM.Development.hud(g) : null;
    // 推荐不占用追踪名额，也不生成常驻地图图钉。建造时让出地图。
    const count = v?.tracked.length || 0, suggestion = !count && v?.recommended;
    if (v) m.pins = v.tracked;
    else if (m.pins.length) m.pins = [];
    const show = !!(count || (suggestion && ui.tools.tool === 'select')) && !ui._dvPick && !v.collapsed && !g.jumping && !g.draft && ui.right.classList.contains('closed') && ui.layer === 'none';
    if (ui._dvGame === g && ui._dvView === v && ui._dvShow === show) return count;
    ui._dvView = v; ui._dvShow = show;
    const items = show ? (suggestion ? [suggestion] : v.tracked) : null;
    const paused = t => t.kind === 'plan' && g.tasks.development?.paused;
    const key = show ? (suggestion ? 'auto:' : 'pin:') + items.map(t => [t.id, t.title, pct(t), !!t.result?.pending, !!paused(t)].join('~')).join('|') : '';
    if (ui._dvGame !== g || ui._dvKey !== key) {
      ui._dvGame = g; ui._dvKey = key;
      if (ui._dvStrip) { ui._dvStrip.remove(); ui._dvStrip = null; }
      if (show) {
        ui._dvStrip = h('aside', { class: 'dv-hud glass', 'aria-label': suggestion ? '推荐目标' : '追踪目标' },
          h('div', null, items.map(t => {
            const b = button(suggestion ? h('small', { class: 'dv-tip' }, '推荐') : null, suggestion ? null : 'flag', () => open(ui, tabOf(t), t.id), 'dv-link', { 'data-tip': t.title });
            b.append(h('span', null, t.title), h('b', null, paused(t) ? '已暂停' : t.result?.pending ? '核实中' : pct(t) + '%'));
            return b;
          })),
          button(null, 'eyeOff', () => act(ui, g, 'collapse'), 'iconbtn', {
            'aria-label': suggestion ? '收起推荐' : '收起追踪', 'data-tip': suggestion ? '收起推荐，可在城市发展中恢复' : '收起追踪，可在城市发展中恢复' }));
        ui.feed.appendChild(ui._dvStrip);
      }
    }
    return count;
  }
  function appendPins(g, out) {
    const m = memo.get(g);
    if (!m) return;
    for (const t of m.pins) for (const p of t.points || []) {
      if(!point(p))continue;
      const target=t.fac&&t.points.length===1&&CM.DATA._facIndex?.get(t.fac);
      const at=target?CM.Fac.accessPoint(target,g.city):p;
      out.push({ x:at.x, y:at.y, r:0, name:p.name||'', title:t.title, itemId:t.id, tab:tabOf(t) });
    }
  }
  function completed(g, t) {
    const ui = CM.ui;
    if (!ui || ui.g() !== g || g.jumping || !validGame(g)) return;
    const amount = t.reward > 0 && g.econ.mode === 'challenge' ? (t.specialFund ? '建设专项 +' : '+') + CM.U.fmtMoney(t.reward) : '';
    const note = [t.title, evidence(t), amount].filter(Boolean).join(' · ');
    ui.toast(note, 'good', { label: '查看成果', fn: () => { if (ui.g() === g) open(ui, 'history', t.id); } });
  }
  function briefing(g) {
    if (!validGame(g)) return [];
    const v = CM.Development.hud(g);
    return v.tracked.length ? v.tracked : v.recommended ? [v.recommended] : [];
  }
  CM.DevelopmentUI = { completed, updateHUD, open, appendPins, briefing, pick, cancelPick };
})(window.CM);
