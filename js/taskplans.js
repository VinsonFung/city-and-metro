'use strict';
// 保留旧档挑战的条件和文案。新开局的城市故事由 development-stories.js 提供。
(function (CM) {
  // 常规任务按地图原有的连通、覆盖或运营目标结算。这里保留必须绕行的走廊和自选城市难题。
  const crossing = (minM, label) => ({ kind: 'net', type: 'cross', target: 1, minM, label });
  const hub = at => ({ kind: 'net', type: 'hub', at, lines: 2 });
  CM.TaskPlans = {
    gz: { 'gz-sc2': { parts: [crossing(100, '跨水轨道')] } },
    hz: { 'hz-sc1': { parts: [{ kind: 'net', type: 'noStation', regions: ['westlake'], areaName: '西湖风景名胜区' }] } },
    hk: { 'hk-sc1': { parts: [crossing(200, '过海轨道')] } },
    wh: { 'wh-sc1': { parts: [crossing(200, '过江轨道')] } },
    tp: {
      tpd4: { avoid: ['台北车站', 6] },
      'tp-sc1': { parts: [hub('台北车站')], desc: '建成四座换乘站，其中一座设在台北车站一带。' },
      'tp-sc2': { parts: [crossing(100, '过河轨道')] },
    },
    pa: { pa13: { avoid: ['沙特莱', 10] }, pad5: { avoid: ['沙特莱', 10] } },
    sh: {
      sh9: { avoid: ['陆家嘴', 6] },
      'sh-sc1': { parts: [crossing(150, '过江轨道')] },
    },
    bj: {
      'bj-sc2': {
        base: 'loop', baseProps: { at: '王府井', label: '王府井', minKm: 20, minRadials: 2 },
        parts: [{ kind: 'net', type: 'xferHub', target: 5 }],
        desc: '用一条至少 20 km 的环线围住王府井，衔接两条从环内通往环外的放射线。全网建成五座换乘站。',
      },
    },
    ld: { 'ld-sc2': { parts: [{ kind: 'net', type: 'typeKm', seg: ['elevated', 'surface'], target: 2 }] } },
    tk: { 'tk-sc2': { avoid: ['东京站', 8], parts: [hub('新宿')] } },
  };
  for (const { id, panoramaOf } of Object.values(CM.MAPS)) {
    if (panoramaOf && CM.TaskPlans[panoramaOf]) CM.TaskPlans[id] = CM.TaskPlans[panoramaOf];
  }

  // 说明中不承诺未参与判定的用时、车速、车辆规格或线路形状。
  CM.TaskText = {
    ld05: ['伦敦环城走廊', '把贝克街、利物浦街、塔丘、威斯敏斯特和肯辛顿高街接入同一张网，暂时不用闭合成环。'],
    'tj-sc1': ['津滨双城', '在预算内经中山门串起天津站和泰达，为中心城区与滨海新区提供轨道交通。'],
    'cd-sc2': ['东进龙泉', '按预算把龙泉驿接入成都线网，为东部社区提供通勤选择。'],
  };
})(window.CM);
