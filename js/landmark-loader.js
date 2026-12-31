'use strict';
// 仅为本次开局或读档载入一座城市的预制地标。缩略图、存档和模拟线程都不用它。
(function (CM) {
  let active = null, pending = null;

  function clear() {
    if (pending) pending.finish(false);
    active = null;
  }
  function register(id, version, records) {
    const job = pending;
    if (!job || id !== job.source || version !== job.version || !records || typeof records !== 'object') return;
    // 同图在取消后重新开局时，也不能接收上一次请求的回调。
    if (document.currentScript && document.currentScript !== job.script) return;
    job.records = records;
  }
  function get(id, landmark) {
    if (!active || active.id !== id || !Object.prototype.hasOwnProperty.call(active.records, landmark)) return null;
    const rec = active.records[landmark];
    if (active.source !== id && !rec?.siteShape) return null;
    return rec ?? null;
  }
  function load(id) {
    if (active && active.id === id) return Promise.resolve(true);
    if (pending && pending.id === id) return pending.promise;
    clear();
    const source = CM.MAPS?.[id]?.panoramaOf || id;
    const file = CM.landmarkFiles?.[source];
    if (!Array.isArray(file) || typeof document === 'undefined' || !document.head) return Promise.resolve(false);
    const [path, version] = file;
    let settle;
    const promise = new Promise(resolve => { settle = resolve; });
    const job = pending = { id, source, version, promise, finish };
    function finish(ok) {
      if (pending !== job) return;
      pending = null;
      if (job.timer != null) clearTimeout(job.timer);
      const script = job.script;
      if (script) {
        script.onload = script.onerror = null;
        script.remove?.();
      }
      if (ok && job.records) active = { id, source, records: job.records };
      settle(!!active);
    }
    try {
      // 经典脚本既支持 file:// 直接打开，也不需要 WebView 额外的文件或网络权限。
      const script = job.script = document.createElement('script');
      script.async = true;
      script.fetchPriority = 'low';
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      script.src = path + '?v=' + encodeURIComponent(version);
      job.timer = setTimeout(() => finish(false), 20000);
      document.head.appendChild(script);
    } catch (_) { finish(false); }
    return promise;
  }
  // 城市与地标并行准备，揭开加载界面前只短暂等待。弱网下仍可使用原有建模逻辑。
  function whenReady(id, enter) {
    if (!pending || pending.id !== id) { enter(); return; }
    function resume() {
      if (!enter) return;
      clearTimeout(timer);
      const start = enter;
      enter = null;
      start();
    }
    const timer = setTimeout(resume, 120);
    pending.promise.then(resume);
  }
  function restore(previous, id) {
    if (!previous || previous.id !== id) return load(id);
    clear();
    active = previous;
  }
  CM.LandmarkPacks = { register, get, load, clear, whenReady, snapshot: () => active, restore, loading: id => pending?.id === id };
})(window.CM);
