'use strict';
// 设置：主题、界面大小、色盲辅助、地图标注、交通动画、声音与分组音量、自动保存；本地保存并即时生效。
(function (CM) {
  const KEY = 'cm1.settings';
  const DEF = {
    mapView: '3d',    // 本机地图视角，独立于进度与地下视图
    language: 'zh-CN',    // 仅切换显示语言，不改地图、模拟与存档中的原文
    lighting: true,
    stationModels: true,
    immersive: false, // 城市中隐藏界面；键位和触屏按钮均可恢复。
    theme: 'auto',        // light | dark | auto（跟随系统）
    uiScale: 1,           // 界面大小
    labels: 'all',        // 地图标注：all 全部 | stations 仅车站 | none 关闭
    colorBlind: false,    // 色盲辅助配色及非颜色识别提示，只影响显示
    agents: true,         // 车辆、行人与列车动画
    gfx: 'auto', resolution: 'auto', renderStats: false,
    sound: true, volume: 0.6,   // 总开关与总音量
    sfxVol: 0.75, eventVol: 0.65, softSound: false,
    trainVol: 0.7, ambVol: 0.6, // 列车音效、城市环境音（v2.0）
    autosave: true,
    hideSaveNote: false,
    nightFast: true, curveMode: 'smooth',
    grid: false, gridSnap: true,  // 视图工具及设置「游戏」页中的网格吸附
    gridUnit: 'km', scaleBar: true,
    keys: {},             // 自定义物理键位
    recentColors: [],      // 最近使用的自定义线路颜色
    lineTags: false, taskPins: false,
    detail: 'simple',
    seenTips: [],
  };
  let cur = Object.assign({}, DEF);
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) {
      for (const k in DEF) if (s[k] !== undefined) cur[k] = s[k];
      if (s.detail === undefined) cur.detail = 'pro';
      // 旧版的两个标注开关合并为一项
      if (s.labels === undefined && (s.stationLabels === false || s.mapLabels === false)) cur.labels = s.stationLabels === false ? 'none' : 'stations';
    } else {
      const t = localStorage.getItem('cm1.theme'); if (t === 'light' || t === 'dark') cur.theme = t;
      const so = JSON.parse(localStorage.getItem('cm1.sound') || 'null'); if (so) { cur.sound = so.enabled !== false; if (isFinite(so.volume)) cur.volume = so.volume; }
    }
  } catch (e) { /* 存储不可用时使用默认值 */ }
  const resolution = v => ['auto', 'native', '1080p', '1440p', '4k'].includes(v) ? v : 'auto';
  cur.resolution = resolution(cur.resolution);
  if (cur.mapView !== '2d') cur.mapView = '3d';
  // standard 沿用旧版“标准”的存储值。
  const graphics = v => ['auto','eco','standard','high'].includes(v) ? v : 'auto';
  cur.gfx = graphics(cur.gfx);
  cur.renderStats = cur.renderStats === true;
  const volumes = new Set(['volume', 'sfxVol', 'eventVol', 'trainVol', 'ambVol']);
  const cleanVolume = (k, v) => Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : DEF[k];
  for (const k of volumes) cur[k] = cleanVolume(k, cur[k]);
  cur.softSound = cur.softSound === true;
  cur.colorBlind = cur.colorBlind === true;
  cur.immersive = cur.immersive === true;
  if (!['km', 'deg'].includes(cur.gridUnit)) cur.gridUnit = 'km';
  if (!['zh-CN', 'zh-TW', 'en'].includes(cur.language)) cur.language = 'zh-CN';
  const recent = function (v) { return Array.isArray(v) ? v.filter(function (c) { return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c); }).map(function (c) { return c.toLowerCase(); }).filter(function (c, i, a) { return a.indexOf(c) === i; }).slice(0, 8) : []; };
  cur.recentColors = recent(cur.recentColors);
  if (!cur.keys || typeof cur.keys !== 'object' || Array.isArray(cur.keys)) cur.keys = {};
  const subs = [];
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) { /* ignore */ } }
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const mqRM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const mqCompact = window.matchMedia ? window.matchMedia('(max-width: 760px), (max-width: 1024px) and (max-height: 520px) and (pointer: coarse)') : null;

  if (cur.detail !== 'simple' && cur.detail !== 'pro') cur.detail = 'pro';
  if (!Array.isArray(cur.seenTips)) cur.seenTips = [];
  const Settings = {
    DEF: DEF,
    get: function (k) { return cur[k]; },
    // 手机采用更紧凑的基准；设置中保存的大小偏好不改写，几何定位共用实际缩放值。
    scale: function () { const value = Number(cur.uiScale), base = Number.isFinite(value) && value > 0 ? value : 1; return mqCompact && mqCompact.matches ? Math.max(0.75, base * 0.8) : base; },
    all: function () { return Object.assign({}, cur); },
    set: function (k, v) {
      if (volumes.has(k)) v = cleanVolume(k, v);
      if (k === 'softSound') v = v === true;
      if (k === 'language' && !['zh-CN', 'zh-TW', 'en'].includes(v)) v = 'zh-CN';
      if (k === 'resolution') v = resolution(v);
      if (k === 'mapView' && v !== '2d') v = '3d';
      if (k === 'gfx') v = graphics(v);
      if (k === 'colorBlind' || k === 'immersive' || k === 'renderStats') v = v === true;
      if (k === 'recentColors') v = recent(v);
      if (k === 'detail') v = v === 'simple' ? 'simple' : 'pro';
      if (cur[k] === v) return;
      cur[k] = v; save();
      Settings.apply(k);
      for (const f of subs) { try { f(k, v); } catch (e) { console.error(e); } }
    },
    reset: function () {
      cur = Object.assign({}, DEF); save();
      Settings.apply();
      for (const k of Object.keys(DEF)) for (const f of subs) { try { f(k, cur[k]); } catch (e) { console.error(e); } }
    },
    on: function (fn) { subs.push(fn); },
    // 系统“减少动态效果”偏好（不再单独设置）
    reducedMotion: function () { return !!(mqRM && mqRM.matches); },
    resolvedTheme: function () { return cur.theme === 'auto' ? (mq && mq.matches ? 'dark' : 'light') : cur.theme; },
    apply: function (k) {
      const root = document.documentElement;
      if (!k || k === 'detail') root.dataset.detail = cur.detail;
      if (CM.I18n && (!k || k === 'language')) CM.I18n.apply(cur.language);
      if (!k || k === 'theme') { if (CM.setTheme) CM.setTheme(Settings.resolvedTheme()); else root.dataset.theme = Settings.resolvedTheme(); }
      if (CM.R && (!k || k === 'lighting')) { CM.R.clearImages(); CM.R.dropThemeStash(); CM.R.overviewStale = true; }
      if (!k || k === 'uiScale') root.style.setProperty('--uiz', String(Settings.scale()));
      if (!k || k === 'colorBlind') {
        root.dataset.colorBlind = String(cur.colorBlind);
        if (CM.R) { CM.R.heatKey = ''; CM.R.heatLayers.clear(); CM.R._cgBmp = null; CM.R.labelImage = null; }
        if (CM.Stats) CM.Stats.redraw();
        if (CM.NetMap) CM.NetMap.refresh(true);
      }
      if (k === 'theme' && cur.colorBlind && CM.NetMap) CM.NetMap.refresh(true);
      if (CM.Sound && (!k || k === 'sound')) CM.Sound.setEnabled(cur.sound);
      if (CM.Sound && (!k || k === 'volume')) CM.Sound.setVolume(cur.volume);
      if (CM.Sound && (!k || k === 'sfxVol')) CM.Sound.setSfxVolume(cur.sfxVol);
      if (CM.Sound && (!k || k === 'eventVol')) CM.Sound.setEventVolume(cur.eventVol);
      if (CM.Sound && (!k || k === 'softSound')) CM.Sound.setSoft(cur.softSound);
      if (CM.Sound && (!k || k === 'trainVol')) CM.Sound.setTrainVolume(cur.trainVol);
      if (CM.Sound && (!k || k === 'ambVol')) CM.Sound.setAmbVolume(cur.ambVol);
      if (CM.R && (!k || k === 'labels' || k === 'agents')) { CM.R.labelsOn = cur.labels !== 'none'; CM.R.mapLabelsOn = cur.labels === 'all'; CM.R.agentsOn = cur.agents; }
      if (CM.R && (!k || k === 'lineTags')) CM.R.labelImage = null;
      if (!k || k === 'lighting') { root.dataset.lighting = cur.lighting === false ? 'off' : 'on';  }
    },
  };
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (cur.theme === 'auto') Settings.apply('theme'); });
  if (mqCompact && mqCompact.addEventListener) mqCompact.addEventListener('change', function () { Settings.apply('uiScale'); if (CM.ui) { CM.ui.layoutHud(); CM.ui.renderToolbar(); } });
  CM.Settings = Settings;
})(window.CM);
