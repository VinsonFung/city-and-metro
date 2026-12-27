'use strict';
// 城市入口、资料管理及采购。只读取现有地图预览和存档索引，列表操作不打开存档。
(function (CM) {
  const U = CM.U, h = U.h, ic = CM.icon;
  const text = (cn, en) => CM.I18n?.get() === 'en' ? en : cn;
  const searchKey = value => CM.I18n?.search(value) || String(value).toLowerCase();
  const theme = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const makeSearch = (name, change) => h('input', {
    type: 'search', placeholder: name, 'aria-label': name, autocomplete: 'off',
    oninput: e => change(e.currentTarget.value.trim().toLowerCase())
  });
  const preview = sl => {
    const id = sl.map || 'gz', key = CM.mapGroup?.(id)?.key || id;
    if (!CM.MAPS[id] || !CM.thumbInto) return ic('clock');
    return h('span', { class: 'ws-thumb' }, CM.thumbInto(h('img', { alt: '', decoding: 'async' }), key, theme()));
  };

  function maps(rail, stage, filters, state, search) {
    const trigger = h('button', { class: 'ws-filter' }, ic('gear', 16));
    const label = h('span');
    trigger.append(label);
    rail.querySelector('.ms2-search').append(trigger);
    const list = rail.querySelector('.ms2-list');
    // 手机收起筛选，不隐藏正在生效的筛选数量。较短的横屏同样保留列表空间。
    const mq = matchMedia('(max-width: 760px), (max-height: 530px)');
    const open = value => {
      filters.hidden = !value;
      trigger.setAttribute('aria-expanded', String(value));
    };
    open(!mq.matches);
    trigger.addEventListener('click', () => open(filters.hidden));
    list.addEventListener('click', e => {
      if (!e.target.closest('.ms2-item')) return;
      if (mq.matches) open(false);
      if (document.activeElement === search) search.blur();
    });
    return { update(count) {
      const n = [state.level, state.era, state.region].filter(s => s !== 'all').length;
      label.textContent = text('筛选', 'Filters') + (n ? ' ' + n : '');
      trigger.classList.toggle('active', !!n);
      filters.querySelectorAll('.fchip').forEach(chip => chip.setAttribute('aria-pressed', String(chip.classList.contains('on'))));
      // 筛选无结果时，阻止从前一座城市的按钮误入游戏。
      stage.inert = !count;
      stage.classList.toggle('ws-unavailable', !count);
      list.classList.toggle('ws-no-match', !count);
    } };
  }

  // 按需建立分类索引。跳转到原始控件，避免生成第二套滑块、监听器和改键状态。
  function settings(card, nav, body, tabs, pages, show) {
    const head = card.querySelector('.card-head');
    const results = h('div', { class: 'ws-results', hidden: true });
    const input = makeSearch(text('搜索设置', 'Search'), query => {
      if (!query) { reset(); return; }
      if (!catalog) catalog = tabs.flatMap(([id, icon, name]) => {
        const rows = pages[id]().filter(Boolean);
        return rows.flatMap((row, index) => {
          const title = row.querySelector('.set-t')?.textContent;
          if (!title) return [];
          const desc = row.querySelector('.set-d')?.textContent || '';
          return [{ id, name, icon, title, index, terms: [name, title, desc].map(searchKey).join(' ') }];
        });
      });
      const words = query.split(/\s+/);
      const matches = catalog.filter(item => words.every(w => item.terms.includes(w)));
      results.replaceChildren(...matches.map(item => h('button', {
        class: 'ws-result', onclick: () => {
          reset();
          show(item.id);
          const target = body.children[item.index];
          if (!target) return;
          target.classList.add('ws-found');
          target.tabIndex = -1;
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: 'center', inline: 'nearest' });
          nav.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }, ic(item.icon, 17), h('small', null, item.name), h('span', null, item.title), ic('chev', 14))));
      if (!matches.length) results.append(h('div', { class: 'note' }, text('没有匹配的设置', 'No settings found')));
      body.hidden = true; results.hidden = false; results.scrollTop = 0;
      CM.I18n?.localize(results);
    });
    let catalog;
    const reset = () => {
      input.value = '';
      body.hidden = false; results.hidden = true; results.replaceChildren();
    };
    input.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') { e.preventDefault(); results.querySelector('button')?.click(); }
      if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); reset(); }
    });
    nav.addEventListener('click', e => {
      const tab = e.target.closest('.set-tab');
      if (tab) { reset(); tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    });
    body.after(results);
    head.lastElementChild.before(h('label', { class: 'ws-search' }, ic('search', 15), input));
  }

  function slot(sl) {
    const d = sl.date || [];
    const date = d.length === 3 ? d.join('.') : '—';
    const saved = new Date(sl.savedAt);
    const time = isNaN(saved) ? '—' : saved.toLocaleString(CM.I18n?.get() || 'zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    return h('div', { class: 'info ws-slot' }, preview(sl),
      h('div', { class: 'ws-slot-meta' },
        h('div', { class: 't', 'data-no-i18n': '' }, sl.label),
        h('div', { class: 'tiny' }, date, ' · ', sl.mode === 'free' ? '自由建造' : '经营挑战',
          Number.isFinite(sl.stations) ? ' · ' + sl.stations + text(' 站', ' stations') : ''),
        h('small', { class: 'muted' }, text('保存于 ', 'Saved '), time)));
  }
  function saves(card, list) {
    card.classList.add('ws-saves');
    const count = h('span', { class: 'ws-count', role: 'status' });
    const input = makeSearch(text('查找进度或存档', 'Search saves'), () => refresh());
    const refresh = () => {
      const groups = list.querySelectorAll('.game-group');
      let found = 0;
      const words = input.value.trim().toLowerCase().split(/\s+/);
      for (const group of groups) {
        const terms = Array.from(group.querySelectorAll('.save-name-title,.ws-slot-meta,.tag,.h > b,.h > span'), el => searchKey(el.textContent)).join(' ');
        const visible = !!group.querySelector('.save-name-editor') || words.every(w => terms.includes(w));
        group.hidden = !visible;
        if (visible) found++;
      }
      count.textContent = !groups.length ? '' : found ? found + ' / ' + groups.length : text('无匹配进度', 'No matches');
    };
    list.before(h('label', { class: 'ws-search' }, ic('search', 15), input, count));
    refresh();
    // 导入、改名、删除都会复用同一个列表，保留当前查询。
    new MutationObserver(refresh).observe(list, { childList: true });
  }

  function train(g, list, selected, cars, state) {
    const F = CM.Fleet;
    const box = h('section', { class: 'ws-train' });
    const toggle = h('button', { class: 'btn sm', onclick: () => { state.open = !state.open; draw(); } });
    const details = h('div', { class: 'ws-compare' });
    const others = list.filter(m => m !== selected);
    if (!others.includes(state.other)) state.other = others[0];
    box.append(h('div', { class: 'ws-model' }, h('b', null, F.nameOf(selected)), others.length ? toggle : null), details);
    const draw = () => {
      toggle.textContent = state.open ? text('收起对比', 'Close') : text('对比车型', 'Compare');
      toggle.setAttribute('aria-expanded', String(state.open));
      details.hidden = !state.open || !others.length;
      if (details.hidden) return;
      const b = state.other;
      const len = Math.min(cars, b.max);
      const field = (label, format) => [h('small', null, label), h('span', null, format(selected)), h('span', null, format(b))];
      const choice = h('select', { 'aria-label': text('对比车型', 'Compare with'), onchange: e => { state.other = others[e.currentTarget.selectedIndex]; draw(); } },
        others.map(m => h('option', { selected: m === b }, F.nameOf(m))));
      details.replaceChildren(
        h('small', null, text('车型', 'Model')), h('b', null, F.shortOf(selected)), choice,
        ...field(text('最高时速', 'Top speed'), m => m.kmh + ' km/h'),
        ...field(text('运营成本', 'Running cost'), m => '×' + m.ops.toFixed(2)),
        ...field(len + text(' 节定员', '-car capacity'), m => U.fmtInt(m.cap * len) + text(' 人', ' pax')),
        ...field(len + text(' 节购价', '-car price'), m => U.fmtMoney(F.price(g, m, len, g.clock.y))));
      CM.I18n?.localize(details);
    };
    draw();
    return box;
  }

  CM.WorkspaceUI = { maps, preview, settings, saves, slot, train };
})(window.CM);
