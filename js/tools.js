'use strict';
// 地图交互与建设工具：选择、建站、绘线、修改、拆除；平移缩放与快捷键
(function (CM) {
  const AX = CM.Accessibility;
  const U = CM.U, CFG = CM.CFG, M = CM.Metro;
  const sfx = function (n) { if (CM.Sound) CM.Sound.play(n); };

  function Tools(R, ui) {
    this.R = R; this.ui = ui;
    this.tool = 'select';
    this.buildType = 'underground'; this.stationSize = 'M'; this.platLen = 'M'; this.platForm = null;
    this.stationMode = 'station'; this.linkFrom = null; this.linkWidth = 'std';   // 建站工具：建车站或修换乘通道（v3.7）
    this.lineChoice = 'new';
    this.newLineColor = null; this.newLineSpeed = null; this.newLineSys = null;   // newLineSys：新线路的制式（v3.6，CFG.systems）
    this.curveMode = CM.Settings.get('curveMode') === 'pass' ? 'pass' : 'smooth';   // 绘线线形（v2.1）
    this.chain = null; this.bends = []; this.pointMode = '';
    this.cursor = null; this.hover = null; this.hint = null; this.meas = { pts: [], done: false };
    this.ptr = null; this.drag = null;
    this.touches = new Map(); this.touchSerial = 0; this.pinch = null; this.multiTouch = false;
    this.keys = new Set();
    this.bind();
  }
  CM.Tools = Tools;

  Tools.prototype.game = function () { return CM.game; };
  // 结束绘线时同时退出转弯点模式，不能让已隐藏的按键继续改变下一次落点。
  Tools.prototype.resetChain = function () {
    this.ui.closeLinePicker?.();
    this.chain = null; this.bends = []; this.lineLock = false; this.pointMode = '';
    this.platDir = null; this.lineChoice = 'new';
  };
  // 工具实例跨局复用。丢弃与旧地图、旧指针有关的状态，保留建造偏好与模板。
  Tools.prototype.resetForGame = function () {
    if (this.ptr?.plat) clearTimeout(this.ptr.plat.timer);
    if (this.ui.mapShell?.buildName) this.ui.mapShell.buildName.hidden = true;
    this.resetTouches(); this.keys.clear(); this.keyMods = {}; this.mouse = null;
    this.resetChain(); this.tool = 'select';
    this.stationMode = 'station'; this.linkFrom = null; this.linkWidth = 'std';
    this.platForm = this.trackFloor = this.platOpts = this.platDrag = this.boxSel = null;
    this.drag = this.ptr = this.cursor = this.hover = this.hint = this.snapPt = this.portalHover = null;
    this.newLineColor = this.newLineSpeed = this.newLineSys = this.lastSeg = null;
    this._pvName = this.planEstimate = null;
    this.meas = { pts: [], done: false };
    this.ui.setTooltip(null);
  };
  Tools.prototype.setTool = function (t) {
    if (this.tool === t) return;
    this.cancelDrag();
    this.resetChain();
    this.tool = t;
    this.hint = this.hover = this.snapPt = this.lastSeg = this.linkFrom = null;
    this.meas = { pts: [], done: false };
    if (t !== 'station') this.stationMode = 'station';
    this.ui.setTooltip(null);
    this.ui.onToolChange(t);
  };
  // 中断未完成的拖动：恢复拖动前草案，不留下阻塞保存的 liveSnap。
  Tools.prototype.cancelDrag = function () {
    const g = this.game(), active = !!this.drag || !!this.platDrag || !!(g && g.draft && g.draft.liveSnap);
    if (this.ptr?.plat) { clearTimeout(this.ptr.plat.timer); this.ui.setTooltip(null); }
    if (this.platDrag) this.ui.setTooltip(null);
    if (this.ui.mapShell?.buildName) this.ui.mapShell.buildName.hidden = true;
    this.drag = null; this.platDrag = null; this.ptr = null; this.boxSel = null;
    if (g && g.draft && g.draft.liveSnap) g.endLive(false);
    return active;
  };
  Tools.prototype.net = function () { const g = this.game(); return g.draft ? g.draft.net : g.net; };
  // 草案变化（编辑、撤销、重做、放弃、确认）后校正工具状态，避免引用已不存在的车站或线路
  Tools.prototype.syncDraft = function (reason) {
    const game = this.game(); if (!game) return;
    const net = this.net();
    // 在面板渲染前同步历史快照。lineClick 在首次起线前也会调用此方法。
    const reset = reason === 'history' || reason === 'closed';
    if (reset || (this.chain && !net.stations[this.chain])) this.resetChain();
    if (reset || (this.linkFrom && !net.stations[this.linkFrom])) this.linkFrom = null;
    if (reset || (this.lastSeg && !net.segments[this.lastSeg])) this.lastSeg = null;
    if (this.ui.linePicker && this.ui.linePicker.sid !== this.chain) this.ui.closeLinePicker();
    if (this.lineChoice !== 'new' && !net.lines[this.lineChoice]) this.lineChoice = 'new';
  };

  // ---------------- 事件绑定 ----------------
  Tools.prototype.bind = function () {
    const cv = this.R.cv, self = this;
    // WebView 切出手势时可能没有抬起、取消或丢失捕获通知。新一轮首指落下时，
    // 上一轮触点一定已结束。真实的第二、第三指仍交给 touchDown 处理。
    window.addEventListener('pointerdown', function (e) {
      const points = self.touches;
      // 触控笔、鼠标也可能留下未结束的拖动。复用触点编号时旧记录同样已失效。
      const fresh = e.pointerType === 'touch' ? e.isPrimary || points.has(e.pointerId) || !points.size
        : e.target === cv && !points.size;
      if (fresh && (points.size || self.ptr || self.drag || self.platDrag)) self.cancelGesture();
    }, true);
    cv.addEventListener('pointerdown', function (e) { if (self.touchDown(e)) return; self.onDown(e); });
    window.addEventListener('pointermove', function (e) { if (self.touchMove(e)) return; self.onMove(e); });
    window.addEventListener('pointerup', function (e) { if (self.touchUp(e)) return; self.onUp(e); }, true);
    const cancelPointer = function (e) {
      self.touchUp(e);
      if (self.ptr && self.ptr.id === e.pointerId) self.cancelDrag();
    };
    window.addEventListener('pointercancel', cancelPointer, true);
    cv.addEventListener('lostpointercapture', cancelPointer);
    // 部分宿主只送达触摸事件。等本轮 pointerup 完成，避免把正常抬手当成取消。
    const touchEnded = function (e) {
      const count = e.touches.length, serial = self.touchSerial;
      if (self.touches.size <= count) return;
      // 最后一指或捏合中的某一指丢失了 pointerup。延迟回调不能误清下一次触摸。
      setTimeout(() => {
        if (self.touchSerial === serial && self.touches.size > count) self.cancelGesture();
      }, 0);
    };
    for (const name of ['touchend', 'touchcancel']) window.addEventListener(name, touchEnded, { capture: true, passive: true });
    // 建设由 pointerup 完成。横屏落站后草案栏会移到指尖下方，阻止浏览器再补发一次点击。
    cv.addEventListener('touchend', function (e) {
      if (!e.cancelable || e.touches.length) return;
      const pt = e.changedTouches[0];
      if (pt && document.elementFromPoint(pt.clientX, pt.clientY) !== cv) e.preventDefault();
    }, { passive: false });
    cv.addEventListener('wheel', function (e) { e.preventDefault(); if (!self.game()) return; const k = e.deltaMode === 1 ? 40 : 1; self.R.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * k * 0.0016)); }, { passive: false });
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    cv.addEventListener('dblclick', function (e) { self.onDbl(e); });
    const previewPointInput = function (e) {
      const cur = self.cursor;
      if (self.tool !== 'line' || !cur || self.cursorOut || self.ptr || !self.game() || self.ui.blocking()) return;
      if (!/^(Control|Meta|Shift|Alt)$/.test(e.key) || e.repeat) return;
      const point = self.pointInput(e);
      self.updateHover(cur.sx, cur.sy, point === 'virtual', point === 'bend');
    };
    window.addEventListener('keydown', function (e) { self.onKey(e); previewPointInput(e); });
    window.addEventListener('keyup', function (e) {
      self.keys.delete(e.code);
      self.keyMods = { ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, shift: e.shiftKey };
      previewPointInput(e);
    });
    const interrupt = function () { self.keys.clear(); self.keyMods = {}; self.cancelGesture(); };
    for (const name of ['blur', 'pagehide', 'pageshow', 'orientationchange']) window.addEventListener(name, interrupt);
    for (const name of ['visibilitychange', 'freeze', 'resume']) document.addEventListener(name, interrupt);
  };
  // 双指操作期间只跟踪地图上的触点。替换任一触点时，以新触点的位置重新计算起始距离。
  const touchPair = function (points) {
    const [a, b] = points.entries(), p = a[1], q = b[1];
    return { a: a[0], b: b[0], angle: Math.atan2(q.y - p.y, q.x - p.x), d: Math.hypot(p.x - q.x, p.y - q.y) || 1, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  };
  Tools.prototype.resetTouches = function () {
    if (this.multiTouch) this.lastPinchEnd = performance.now();
    this.touches.clear(); this.pinch = null; this.multiTouch = false;
  };
  // 仅回滚被打断的那一次拖动。普通 cancelDrag 在切换延长工具或开始双指缩放时需要保留触点。
  Tools.prototype.cancelGesture = function () {
    this.resetTouches();
    this.cancelDrag();
    this.hover = this.cursor = this.snapPt = this.hint = this.portalHover = null;
    this.ui.setTooltip(null);
  };
  Tools.prototype.touchDown = function (e) {
    if (e.pointerType !== 'touch') return false;
    if (!this.game() || this.ui.blocking(true)) return true;
    const points = this.touches;
    this.touchSerial++;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (points.size < 2) return false;
    this.capturePointer(e.pointerId);
    if (points.size === 2) {
      this.cancelDrag();
      this.ui.setTooltip(null);
      this.multiTouch = true;
      this.pinch = touchPair(points);
      if (CM.Follow && CM.Follow.active()) CM.Follow.stop();
    }
    return true;
  };
  Tools.prototype.touchMove = function (e) {
    const points = this.touches;
    if (e.pointerType !== 'touch') return false;
    const prev = points.get(e.pointerId);
    if (!prev) return true;
    if (this.ui.blocking(true)) { this.cancelGesture(); return true; }
    // 捏合后只剩一指时可以继续平移，但直到全部抬手都不响应建站、点选或拖动手柄。
    if (this.multiTouch && points.size === 1) {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      if (!prev.pan && Math.hypot(dx, dy) <= 10) return true;
      points.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: true });
      this.R.panBy(dx, dy, e.clientX, e.clientY);
      return true;
    }
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = this.pinch;
    // 同一帧内两指可能先后各送来多次坐标。只记录最后的位置，避免用一新一旧两个点转动镜头。
    if (p && (e.pointerId === p.a || e.pointerId === p.b)) p.dirty = true;
    return this.multiTouch;
  };
  Tools.prototype.flushPinch = function () {
    const p = this.pinch, points = this.touches;
    if (!p?.dirty || points.size < 2) return;
    if (!this.game() || this.ui.blocking(true)) { this.cancelGesture(); return; }
    const next = this.pinch = touchPair(points);
    const delta = next.angle - p.angle;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    // 两个触点交叉或几乎重合时，仅保留平移，避免除以接近零的距离。
    const gap = Math.min(next.d, p.d);
    this.R.pinchAt(p, next, gap > 12 ? next.d / p.d : 1, gap > 24 && Math.abs(turn) < .75 ? turn : 0);
  };
  Tools.prototype.touchUp = function (e) {
    const points = this.touches;
    if (e.pointerType !== 'touch' && !points.has(e.pointerId)) return false;
    // 两帧之间结束的正常捏合须应用最后一次移动。系统中断直接丢弃，换指后重新取基准。
    if (e.type === 'pointerup' && this.pinch?.dirty && (e.pointerId === this.pinch.a || e.pointerId === this.pinch.b)) this.flushPinch();
    if (!points.delete(e.pointerId)) return true;
    const multiple = this.multiTouch;
    if (!points.size) this.resetTouches();
    else if (points.size < 2) this.pinch = null;
    else if (this.pinch && (e.pointerId === this.pinch.a || e.pointerId === this.pinch.b)) this.pinch = touchPair(points);
    return multiple;
  };
  Tools.prototype.capturePointer = function (id) {
    try { this.R.cv.setPointerCapture(id); } catch (err) { /* 指针已结束。 */ }
  };
  Tools.prototype.startExtension = function (p) {
    this.ui.startDraw(p.extend.station, p.extend.line, false);
    p.extending = this.tool === 'line' && this.chain === p.extend.station;
  };
  Tools.prototype.pointInput = function (e) {
    if (this.tool !== 'line') return '';
    if (e.ctrlKey || e.metaKey || e.altKey) return 'virtual';
    if (e.shiftKey) return 'bend';
    return this.pointMode;
  };
  // 抓住地图手柄后固定当前视野，避免镜头还在向定位目标移动。
  Tools.prototype.stopCameraMotion = function () {
    const cam = this.R.cam;
    cam.fly = null; cam.anchor = null; cam.tween = null; cam.tz = cam.zoom;
    cam.tyaw = cam.yaw; cam.tpitch = cam.pitch;
  };
  function movedEnough(p, e) {
    return Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > (e.pointerType === 'touch' ? 10 : 4);
  }
  Tools.prototype.onDown = function (e) {
    const g = this.game(); if (!g || this.ui.blocking(true)) return;
    if (this.ptr) return;
    this.capturePointer(e.pointerId);
    this.ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, button: e.button, moved: false, t: performance.now() };
    this.ptr.settling = !!g.pending;
    if (e.button === 1) { this.ptr.pan = true; e.preventDefault(); return; }
    if (this.R.is3D() && (e.button === 2 || (e.button === 0 && e.altKey))) { this.ptr.orbit = true; return; }
    if (g.pending) return;
    if (e.button === 0 && e.shiftKey && this.tool === 'demolish' && !g.jumping) { this.ptr.box = true; return; }   // 拆除工具：Shift + 拖动框选
    // 延长手柄：进入绘线，拖到目标位置松开即连线（只点击则从该端点开始逐站绘制）
    const point = this.pointInput(e);
    const touch = e.pointerType === 'touch';
    const ext = e.button === 0 && !point ? this.pickExtend(e.clientX, e.clientY, touch) : null;
    if (ext) { this.stopCameraMotion(); this.ptr.extend = ext; return; }
    if (e.button === 0 && (this.tool === 'edit' || this.tool === 'line') && !g.jumping && !point) {
      const h = this.pickHandle(e.clientX, e.clientY, touch);
      if (h && (!e.shiftKey || h.kind === 'plat') && (this.tool === 'edit' || h.kind === 'bend' || h.kind === 'mid')) {
        this.stopCameraMotion();
        if (h.kind === 'ppos' || h.kind === 'plen') { h.startX = e.clientX; h.startY = e.clientY; }
        this.drag = h; this.drag.changed = false; g.beginLive(); this.ptr.handle = true;
      }
    }
    const p = this.ptr, sx = p.sx, sy = p.sy;
    if (touch && (this.tool === 'line' || this.tool === 'station')) {
      this.cursor = this.hover = this.snapPt = this.portalHover = null;
      this.ui.setTooltip(null);
    }
    const canDraw = this.tool === 'line' || (this.tool === 'station' && this.stationMode !== 'link');
    if (e.button === 0 && canDraw && !this.drag && !g.jumping && !point && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
        !this.R.pickStation(sx, sy) && !this.R.pickSegment(sx, sy) && !this.portalPick(sx, sy)) {
      const hold = p.plat = { start: performance.now(), downAt: touch ? e.timeStamp : undefined };
      if (touch && this.ui.mapShell) return; // 触屏长按只显示站名，仍可继续拖出站台。
      hold.timer = setTimeout(() => {
        if (this.ptr !== p || p.moved || p.settling || this.ui.blocking()) return;
        this.ui.setTooltip({ title: '拖出站台', lines: [platformSizeHint(platformSizes(this.tool === 'line' ? this.drawSysLine() : null))] }, sx, sy);
      }, PLAT_HOLD);
    }
  };
  Tools.prototype.onMove = function (e) {
    const g = this.game(); if (!g || (this.ptr && this.ptr.id !== e.pointerId)) return;
    if (this.ui.blocking(true)) { if (this.ptr) this.cancelDrag(); return; }
    const R = this.R;
    this.mouse = { x: e.clientX, y: e.clientY };
    if (this.ptr && g.pending) {
      if (this.drag || this.platDrag || this.ptr.extend || this.ptr.box) { this.cancelDrag(); return; }
      this.ptr.settling = true;
      if (this.ptr.plat) { clearTimeout(this.ptr.plat.timer); this.ptr.plat = null; }
    }
    if (this.ptr) {
      const dx = e.clientX - this.ptr.x, dy = e.clientY - this.ptr.y;
      if (!this.ptr.moved && movedEnough(this.ptr, e)) this.ptr.moved = true;
      if (this.ptr.moved && this.ptr.plat) {
        const hold = this.ptr.plat;
        clearTimeout(hold.timer);
        this.ptr.plat = null;
        this.ui.setTooltip(null);
        // 低帧率时事件可能积压，触屏按原始手势时长判断，避免快速拖图误建站台。
        const first = e.getCoalescedEvents?.().find(ev => movedEnough(this.ptr, ev)) || e;
        const elapsed = first.timeStamp >= hold.downAt ? first.timeStamp - hold.downAt : performance.now() - hold.start;
        if (elapsed >= PLAT_HOLD) this.platStart(this.ptr.sx, this.ptr.sy);
      }
      if (this.platDrag) { this.platDragTo(e.clientX, e.clientY, e.altKey); return; }
      if (this.drag) { if (this.ptr.moved) this.dragTo(e.clientX, e.clientY, e.shiftKey); }
      else if (this.ptr.box) { if (this.ptr.moved) { this.boxSel = this.boxHits(this.ptr.sx, this.ptr.sy, e.clientX, e.clientY); this.hover = null; this.ui.setTooltip(null); this.ptr.x = e.clientX; this.ptr.y = e.clientY; return; } }
      else if (this.ptr.extend && this.ptr.moved && !this.ptr.extending) {
        const p = this.ptr;
        this.startExtension(p);
        this.ptr = p;   // 切到绘线工具时会清理前一个工具的指针状态。
      }
      else if (this.ptr.extend) { /* 拖动延长手柄时只更新绘线预览。 */ }
      else if (this.ptr.orbit) { if (this.ptr.moved) R.orbitBy(-dx * 0.0065, dy * 0.28); }
      else if (this.ptr.moved || this.ptr.pan) { if (CM.Follow && CM.Follow.active()) CM.Follow.stop(); R.panBy(dx, dy, e.clientX, e.clientY); this.ptr.pan = true; }
      this.ptr.x = e.clientX; this.ptr.y = e.clientY;
      if (this.ptr.orbit && this.ptr.moved) { this.cursor = null; this.hover = null; this.ui.setTooltip(null); return; }
    }
    if (g.pending || this.ptr?.settling || (e.pointerType === 'touch' && this.ptr &&
        (this.ptr.pan || (!this.ptr.extending && (this.tool === 'line' || this.tool === 'station') && this.ui.mapShell)))) {
      this.hover = this.cursor = null; this.ui.setTooltip(null); return;
    }
    if (e.target !== R.cv && !this.ptr) { this.cursorOut = true; this.hover = null; this.ui.setTooltip(null); return; }
    const point = this.pointInput(e);
    this.updateHover(e.clientX, e.clientY, this.tool === 'line' ? point === 'virtual' : e.shiftKey || e.altKey, point === 'bend');
    if (e.pointerType === 'touch') this.ui.setTooltip(null);   // 触屏没有悬停：拖动地图时不显示提示
  };
  Tools.prototype.onUp = function (e) {
    const g = this.game(), p = this.ptr;
    if (!p || p.id !== e.pointerId) return;
    if (this.ui.mapShell?.buildName) this.ui.mapShell.buildName.hidden = true;
    if (!g || this.ui.blocking(true)) { this.cancelDrag(); return; }
    // 月结中的手势只移动镜头或查看车站。即使松手时已经结算完毕，也不能提交操作。
    if (g.pending || g.jumping || p.settling) {
      this.cancelDrag(); this.ui.setTooltip(null);
      if (!this.ui.blocking(true) && this.tool === 'select' && p.button === 0 && !p.moved && !p.extend && !p.handle && Math.hypot(e.clientX-p.sx,e.clientY-p.sy)<6) {
        const id = this.R.pickStation(e.clientX,e.clientY);
        if (id && this.net().stations[id]) this.ui.select({kind:'station', id});
      }
      return;
    }
    // 触屏可能合并最后几次移动，只在 pointerup 给出最终落点。
    if (!p.moved && movedEnough(p, e) && (this.drag || (e.pointerType === 'touch' && !p.extend &&
        (this.tool === 'station' || this.tool === 'line')))) p.moved = true;
    // 捕获指针后，拖到工具栏上松手仍会收到地图的 pointerup。放弃本次拖动，避免在按钮下落站或改线。
    if (e.pointerType === 'touch' && p.moved && (this.platDrag || this.drag || p.extending) &&
        document.elementFromPoint(e.clientX, e.clientY) !== this.R.cv) {
      this.cancelDrag();
      this.hover = null; this.cursor = null;
      return;
    }
    if (p.plat) { clearTimeout(p.plat.timer); this.ui.setTooltip(null); }
    this.ptr = null;
    if (this.platDrag) { this.platDragTo(e.clientX, e.clientY, e.altKey); this.platFinish(); return; }
    if (this.drag) {
      if (p.moved && (p.x !== e.clientX || p.y !== e.clientY)) this.dragTo(e.clientX, e.clientY, e.shiftKey);
      const drag = this.drag, ch = drag.changed && p.moved;
      this.drag = null; this.snapPt = null; g.endLive(ch);
      if (ch) { sfx('place'); if (drag.kind === 'station') this.offerMerge(drag.id); }
      if (ch || this.tool !== 'line') return;   // 绘线工具里只是点了一下控制点（没拖动）：照常当作绘线点击
    }
    if (p.extend) {
      if (!p.extending) this.startExtension(p);
      if (p.moved && p.extending) this.onClick(e.clientX, e.clientY, false, false, false, e.pointerType === 'touch');
      return;
    }
    if (p.box && p.moved) { const b = this.boxSel; this.boxSel = null; if (b && (b.stations.length || b.segs.length)) this.ui.addMulti(b.stations, b.segs); return; }
    if (p.pan && p.moved) return;
    if (p.orbit && p.moved) return;   // 拖动旋转结束，不当作点击
    if (p.button === 2) { this.onRight(e); return; }
    // 选择工具下点击行驶中的列车：进入跟随模式（车站优先）
    if (p.button === 0 && !p.moved && this.tool === 'select' && CM.Follow && !this.R.pickStation(e.clientX, e.clientY)) { const tr = CM.Follow.pick(e.clientX, e.clientY); if (tr) { CM.Follow.start(tr); return; } }
    if (p.button === 0 && !p.moved) {
      const point = this.pointInput(e);
      this.onClick(e.clientX, e.clientY, this.tool === 'line' ? point === 'virtual' : e.shiftKey || e.altKey, e.ctrlKey || e.metaKey || e.shiftKey, point === 'bend', e.pointerType === 'touch');
    }
  };

  // ---------------- 拖动建站（v3.9 玩家建议） ----------------
  // 建站、绘线工具里在空地按住片刻（PLAT_HOLD）再拖动：从按下处朝拖动方向拉出站台，长度按列车节数取 4 / 6 / 8 节。
  // 不同线路只在同一座车站（同一个点）换乘：拖出的站台落在已有车站最小站距（100 m）内时就接到这座车站，按拖出的走向定本线在这里的站台方向；
  // 与已有线路相差 15° 以内取平行、75°–105° 取垂直（十字换乘），按住 Alt 不对齐。不等就拖仍是平移地图
  const PLAT_HOLD = 220;
  Tools.prototype.touchPreviewReady = function () {
    const p = this.ptr;
    return !!(p && this.touches.has(p.id) && !p.pan && !p.extend && !p.handle && !p.settling &&
      (this.platDrag?.c || (!p.moved && performance.now() - p.t >= PLAT_HOLD)));
  };
  function platformSizes(line) { return M.sysOf(line)?.carsBySize || CFG.metro.carsBySize; }
  function platformSizeHint(cars) { if (cars.S === cars.L) return '拖动调整站台方向，单辆停靠。'; return '沿站台方向拖动改长度（' + Array.from(new Set([cars.S, cars.M, cars.L])).join(' / ') + ' 节）'; }
  Tools.prototype.platNear = function (x, y) {
    const net = this.net(); let best = null, bd = CFG.metro.minSpacingM / CFG.CELL_M;
    for (const id in net.stations) { const s = net.stations[id]; if (M.isVirt(s)) continue; const d = U.dist(s.x, s.y, x, y); if (d < bd) { bd = d; best = id; } }
    return best;
  };
  // 最近道路的走向（弧度）：1.5 格内已通车的道路，主干道优先；没有时为 null
  Tools.prototype.roadDir = function (x, y) {
    const city = this.game().city; if (!city.roadWays || !city.roadWayBk || !CM.Geo) return null;
    let best = null, bd = 1.5;
    for (const k of CM.Geo.query(city.roadWayBk, x - 1.5, y - 1.5, x + 1.5, y + 1.5)) {
      const w = city.roadWays[k], gr = city.roadGroups && city.roadGroups[w.g], p = w.p;
      if (city.roadsBuilt && !city.roadsBuilt[w.g]) continue;
      const bonus = gr && gr.cls >= 3 ? 0.4 : 0;
      for (let q = 0; q + 3 < p.length; q += 2) {
        const ax = p[q], ay = p[q + 1], dx = p[q + 2] - ax, dy = p[q + 3] - ay, l2 = dx * dx + dy * dy; if (l2 < 1e-9) continue;
        const t = U.clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1), d = Math.hypot(ax + dx * t - x, ay + dy * t - y) - bonus;
        if (d < bd) { bd = d; best = Math.atan2(dy, dx); }
      }
    }
    return best;
  };
  Tools.prototype.platStart = function (sx, sy) {
    let w = this.world(sx, sy, this.buildH());
    const sp = this.snapAt(w); if (sp) w = { x: sp.x, y: sp.y };
    this.platDrag = { x0: w.x, y0: w.y, c: null };
    this.hover = null;
  };
  function platformDirs(net, station) {
    const dirs = [];
    for (const lid of M.stationLines(net, station.id)) {
      const angle = M.platformDir(net, station.id, lid);
      if (angle != null) dirs.push([lid, angle]);
    }
    return dirs;
  }
  // 点选接线和拖出站台共用换乘预估。与运营计算一样，跨制式不能同台，站台错开需额外步行。
  function transferPreview(lines, net, station, lid, line, type, angle, dirs) {
    const v = [Math.cos(angle), Math.sin(angle)];
    let parallel = false;
    for (const [other, a] of dirs) {
      const L = net.lines[other];
      if (!L || other === lid) continue;
      const k = M.xferKindOf(type, v, M.platType(station, other), [Math.cos(a), Math.sin(a)], M.sysId(line) === M.sysId(L));
      const transfer = M.xferSep(k, M.platSepM(station, lid, other));
      lines.push('与 ' + L.name + '：' + transfer.label + '，约 ' + U.fmtNum(transfer.min, 1) + ' 分钟');
      if (transfer.kind === 'same' && M.canAlignPlatforms(angle - a, M.platSepM(station, lid, other))) parallel = true;
    }
    if (parallel && !station.xp && !station.portal) lines.push(CM.I18n?.get?.()==='en'?'After connecting, choose Shared in Design station.':'接线后可在「设计车站」中设置双岛同台换乘。');
  }
  Tools.prototype.platDragTo = function (sx, sy, free) {
    const d = this.platDrag, net = this.net(), g = this.game(), cell = CFG.CELL_M, deg = Math.PI / 180;
    const w = this.world(sx, sy, this.buildH()), vx = w.x - d.x0, vy = w.y - d.y0, L = Math.hypot(vx, vy);
    let a = L > 1e-6 ? Math.atan2(vy, vx) : (d.a || 0);
    const Ls = this.tool === 'line' ? this.drawSysLine() : null, CB = platformSizes(Ls);
    const carLength = M.carLength(Ls), pl = M.platformLength(CB, L * cell / carLength), cars = CB[pl], half = cars * carLength / (2 * cell);
    let cx = d.x0 + Math.cos(a) * half, cy = d.y0 + Math.sin(a) * half;
    const snapSt = this.platNear(cx, cy), S = snapSt && net.stations[snapSt], dirs = S ? platformDirs(net, S) : [];
    if (S) {
      // 接到这座车站：站台以车站为中心；走向与已有线路对齐成同台或十字
      if (!free) for (const e of dirs) {
        let diff = ((a - e[1]) % Math.PI + Math.PI) % Math.PI; if (diff > Math.PI / 2) diff -= Math.PI;
        if (Math.abs(diff) < 15 * deg) { a -= diff; break; }
        if (Math.abs(Math.abs(diff) - Math.PI / 2) < 15 * deg) { a = a - diff + (diff > 0 ? 1 : -1) * Math.PI / 2; break; }
      }
      cx = S.x; cy = S.y;
    }
    const cross = !S && this.tool === 'line' && this.intercityPlan({ x: cx, y: cy });
    const chk = cross ? { ok: !cross.error, msg: cross.error } : S ? { ok: true } : M.checkSite(g.city, cx, cy, this.buildType, this.siteOpt());
    Object.assign(d, { c: { x: cx, y: cy }, a: a, pl: pl, cars: cars, half: half, snapSt: snapSt || null, ok: chk.ok });
    if (cross) {
      this.hint = { title: '建设跨城连接', lines: [cross.error || '松开后确认市界接驳位置'], bad: !chk.ok };
      this.ui.setTooltip(this.hint, sx, sy); return;
    }
    const lines = [], head = Math.round(((a / deg) % 180 + 180) % 180);
    if (S && this.tool !== 'line') lines.push('这里已有车站（车站最小间距 ' + CFG.metro.minSpacingM + ' m），松开选中这座车站');
    else if (S) {
      lines.push('本线站台走向 ' + head + '°');
      transferPreview(lines, net, S, this.lineChoice, Ls, this.buildType, a, dirs);
      lines.push(free ? '松开 Alt 自动对齐' : '按住 Alt 不对齐');
    } else {
      lines.push(cars + ' 节站台 · 约 ' + cars * carLength + ' m · 走向 ' + head + '°');
      if (!chk.ok) lines.push(chk.msg);
      lines.push('拖到已有车站上：接到这座车站换乘');
    }
    this.hint = { title: S ? (this.tool === 'line' ? '接到「' + S.name + '」' : '「' + S.name + '」') : '新车站的站台', lines: lines, bad: !chk.ok };
    this.ui.setTooltip(this.hint, sx, sy);
  };
  // 手机连续建站时只高亮新站。再次点站仍可查看详情，教程保留原本的引导流程。
  Tools.prototype.selectNewStation = function (id) {
    const ui = this.ui, compact = ui.compact();
    if (compact && ui.topIs(['station', 'line', 'road', 'zone', 'facility'])) ui.closePanel(true);
    ui.select({ kind: 'station', id: id }, compact);
  };
  Tools.prototype.platFinish = function () {
    const d = this.platDrag; this.platDrag = null; this.ui.setTooltip(null);
    if (!d || !d.c) return;
    const ui = this.ui, w = { x: d.c.x, y: d.c.y };
    if (d.snapSt) {
      if (this.tool !== 'line') { ui.select({ kind: 'station', id: d.snapSt }); return; }
      this.platDir = { sid: d.snapSt, a: d.a };   // 接线时作为本线在这座车站的站台方向（见 lineClick）
      const wasDrawing = !!this.chain;
      this.lineClick(w, d.snapSt, null, false, false);
      if (wasDrawing) this.platDir = null;
      return;
    }
    if (this.tool !== 'line') {
      const chk = this.siteCheck(w);
      if (!chk.ok) { ui.toast('不能在此建站：' + chk.msg, 'bad'); return; }
    }
    this.platOpts = { pl: d.pl, ax: d.a };
    try {
      if (this.tool === 'line') this.lineClick(w, null, null, false, false);
      else {
        const id = this.placeStation(w, this.stationOpts(w));
        if (!id) return;
        sfx(this.sysSfx('place')); this.R.addFx('ripple', w.x, w.y, { type: this.buildType });
        this.selectNewStation(id);
      }
    } finally { this.platOpts = null; }
  };
  Tools.prototype.drawPlatDrag = function (ctx, R, net) {
    const d = this.platDrag; if (!d || !d.c) return;
    const S = d.snapSt && net.stations[d.snapSt];
    if (S && this.tool !== 'line') return;
    const hb = this.buildH(), ux = Math.cos(d.a), uy = Math.sin(d.a);
    const half = S ? platformSizes(this.drawSysLine())[M.platLen(S)] * M.carLength(this.drawSysLine()) / (2 * CFG.CELL_M) : d.half;
    const p0 = R.P(d.c.x - ux * half, d.c.y - uy * half, hb), p1 = R.P(d.c.x + ux * half, d.c.y + uy * half, hb);
    const col = !d.ok ? '#d63031' : this.tool === 'line' ? (net.lines[this.lineChoice] ? AX.line(net.lines[this.lineChoice]) : this.nextLineColor()) : '#1e88e5', w = Math.max(8, R.lineWidthPx() * 2);
    ctx.save(); ctx.lineCap = 'butt';
    if (S) { const q = R.P(S.x, S.y, hb), r = 16 + 2 * Math.sin(performance.now() / 180); ctx.strokeStyle = 'rgba(46,160,96,0.95)'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = w + 4; ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    if (!S) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p0.x, p0.y, 3, 0, Math.PI * 2); ctx.fill(); }
    tag(ctx, p1.x + (p1.x - p0.x) * 0.12, p1.y + (p1.y - p0.y) * 0.12 - 14, S ? '接到「' + S.name + '」' : d.cars + ' 节', d.ok ? 'rgba(40,60,90,0.88)' : 'rgba(214,48,49,0.92)');
    ctx.restore();
  };
  // ---------------- 悬停与提示 ----------------
  // h：投影到该高度的水平面（v2.3）；建站与绘线按所选建设方式的高度，三维视图下落点都在光标正下方
  Tools.prototype.world = function (sx, sy, h) { return this.R.unproject(sx, sy, h); };
  // 轨道层只在当前建设方式下有效。切换制式或进出存档时不沿用另一种轨道层。
  Object.defineProperty(Tools.prototype, 'buildType', {
    get() { return this._buildType; },
    set(type) {
      if (type !== this._buildType) this.trackFloor = null;
      this._buildType = type;
    }
  });
  const stationH = (R, st, lid) => R.stationH ? R.stationH(st, lid) : R.trackH(M.platType(st, lid));
  const segmentH = (R, sg, t) => R.segmentH ? R.segmentH(sg, t) : R.trackH(sg.type, sg.floor);
  const floorOf = type => type === 'underground' ? -2 : type === 'elevated' ? 1 : 0;
  const projectH = (R, h) => h < 0 ? h * U.smooth(R.cam.under) * R.underDepth : h;

  // 建站和绘线预览只读取本地蓝图，不在鼠标移动时创建临时车站或编译线网。
  Tools.prototype.stationPlan = function () {
    const catalog = CM.StationDesign?.templates, item = catalog?.selected(this);
    if (!item) return null;
    const year = this.game()?.clock.y;
    const line = this.tool === 'line' ? this.drawSysLine() : null;
    return catalog.issue(item, year, line) ? null : item.plan;
  };
  // 同一编组容量只显示一个档位。新站取最短适用站台，保留玩家原来的地铁长度和已建站台。
  Tools.prototype.buildPl = function () {
    const cb = this.tool === 'line' && M.sysOf(this.drawSysLine())?.carsBySize;
    return cb ? M.platformLength(cb, cb[this.platLen]) : this.platLen;
  };
  Tools.prototype.estimateStation = function () {
    const year = this.game().clock.y, type = this.buildType, plan = this.stationPlan();
    const main = plan?.platforms[0], size = plan?.size || this.stationSize;
    const pl = this.platOpts?.pl || main?.pl || this.buildPl();
    const pf = main?.pf || this.platForm;
    const k = this.tool === 'line' ? M.sysStationTypeK(M.sysOf(this.drawSysLine()),type) : 1;
    const base = M.stationCost(type, size, year, pl, pf) * k;
    if (!plan) return base;
    const c = this.planEstimate;
    if (!c || c.plan !== plan || c.year !== year || c.type !== type) {
      const extra = CM.StationDesign.cost({type, size, design:plan}, null, year);
      this.planEstimate = {plan, year, type, extra};
    }
    return base + this.planEstimate.extra * k;
  };
  // 新站与模板在同一个编辑步骤内提交，手动拉出的站台优先保留长度和朝向。
  Tools.prototype.applyBuildPlan = function (net, sid) {
    const t = CM.StationDesign?.templates, st = net.stations[sid];
    if (!t || !st || st.v || st.portal || st.intercity) return;
    const item = t.selected(this);
    if (!item) return;
    const g = this.game();
    const issue = t.issue(item, g.clock.y, this.tool === 'line' ? this.drawSysLine() : null);
    const error = issue || t.applyNew(g, net, sid, item, !!this.platOpts).error;
    if (error) this.ui.toast((CM.I18n?.get() === 'en' ? 'Standard station used · ' : '已用普通站 · ') + error, 'info');
  };
  Tools.prototype.placeStation = function (w, opts, seg) {
    const g = this.game();
    const result = g.edit(net => {
      const r = seg ? M.splitSegment(net, seg, w.x, w.y, opts, g.city)
        : {station:M.addStation(net, w.x, w.y, opts, g.city)};
      if (r.station && !r.error) this.applyBuildPlan(net, r.station);
      return r;
    });
    if (result.error) this.ui.toast(result.error, 'bad');
    return result.station;
  };

  Tools.prototype.buildH = function () {
    if (this.tool !== 'line' && this.tool !== 'station') return 0;
    const floor = (this.tool === 'line' && this.trackFloor) || this.stationPlan()?.platforms[0]?.floor;
    return this.R.trackH(this.buildType, floor);
  };
  Tools.prototype.previewFloor = function (st, lid, type, tiers) {
    if (st?.v) return null;
    if (!st) return this.stationPlan()?.platforms[0]?.floor ?? floorOf(type);
    // 未接线的预留站台有自己的楼层。新接入既有站时按当前正在绘制的制式单独设站台。
    const p = st.design?.platforms;
    if (p?.length === 1 && !p[0].lid) return p[0].floor;
    if (st.type !== type && !st.lv?.[lid] && !p?.some(q => q.lid === lid)) return floorOf(type);
    return M.platformFloor ? M.platformFloor(tiers, st, lid) : floorOf(M.platType(st, lid));
  };
  Tools.prototype.previewProfile = function (pv, a, b, virt) {
    const g = this.game(), d = g.draft;
    const tiers = (d && d.compVer === d.ver ? d.compiled : g.compiled)?.tiers;
    const host = pv.host, type = host ? host.type : this.buildType, lid = host ? host.line : this.lineChoice;
    const start = pv.approach && !a.v ? M.platformFloor(tiers, a, lid) : this.previewFloor(a, lid, type, tiers);
    const end = virt ? null : this.previewFloor(b, lid, type, tiers);
    const manual = host ? M.segFloor(host) : this.trackFloor;
    return M.floorProfile(pv.geo, start, type, end, manual || 0, !!a.v, virt || !!b?.v, M.sysGrade(this.drawSysLine()), pv.approach);
  };
  // 经纬网格吸附：建站、绘线（含 Ctrl 虚拟节点）与修改工具拖动时，新落点取最近的网格交叉点；点击已有车站、在轨道上插站不吸附
  Tools.prototype.snapAt = function (w) {
    if (!CM.Grid || (this.tool !== 'station' && this.tool !== 'line' && this.tool !== 'edit')) return null;
    return CM.Grid.snap(this.R, w.x, w.y);
  };
  Tools.prototype.snapWanted = function (st, seg, mod) { return !st && (!seg || (mod && this.tool === 'line')) && (this.tool === 'station' || this.tool === 'line'); };
  // 吸附后的落点：交叉点上已有车站时改为选中 / 连接该站（转弯点除外），不在同一位置重复建站
  Tools.prototype.snapPick = function (w, mod) {
    const sp = this.snapAt(w);
    if (!sp) return null;
    if (!mod) {
      // 直接按当前（草案）网络判断，不依赖上一帧的车站屏幕位置缓存
      const R = this.R, q = R.P(sp.x, sp.y, this.buildH()), net = this.net();
      let best = null, bd = 10;
      for (const id in net.stations) { const s = net.stations[id], p = R.P(s.x, s.y, stationH(R, s)), d = Math.hypot(p.x - q.x, p.y - q.y); if (d < bd) { bd = d; best = id; } }
      if (!best) best = R.pickStation(q.x, q.y);
      if (best) return { st: best };
    }
    return { sp: sp };
  };
  // 地图外设施的接驳口（v2.1）：建站 / 绘线工具靠近地图边缘线上的接驳口（地图外侧也可以），或指向地图外的提示卡时，
  // 落点自动吸附到接驳口；该处已有接驳口车站时改为选中 / 连接那座车站。返回 { f, x, y, sid }
  Tools.prototype.portalPick = function (sx, sy, pickedStation) {
    if (this.tool !== 'station' && this.tool !== 'line') return null;
    const R = this.R, list = R._portals || [], net = this.net(), game = this.game(), yr = game.year();
    let best = null, bd = Math.max(30, Math.min(48, R.z * 1.2));
    for (const p of list) {
      const gate = p.f.ext.gate;
      if (gate && !CM.Fac.active(p.f, yr, game.city)) continue;
      let d = Math.hypot(sx - p.sx, sy - p.sy);
      const c = p.card;
      const onCard = c && sx >= c.x && sx <= c.x + c.w && sy >= c.y && sy <= c.y + c.h;
      if (gate) {
        // 口岸卡片在可建区域上，卡片外的地图点击仍可用来绘制相邻路段。
        if (!onCard && d > (pickedStation ? 7 : 18)) continue;
        if (onCard) d = -1;
      } else {
        if (pickedStation) continue;
        if (c) d = Math.min(d, Math.hypot(Math.max(c.x - sx, 0, sx - c.x - c.w), Math.max(c.y - sy, 0, sy - c.y - c.h)) + 2);
      }
      // 口岸卡片重叠时，命中最后绘制、显示在最上面的那张卡片。
      if (d < bd || d === -1) { bd = d; best = p; }
    }
    if (!best) return null;
    const P = CM.Fac.portal(best.f);
    const link = best.f.ext.gate ? CM.Fac.extLink(best.f, game) : null;
    let sid = link && CM.Fac.isPortalStation(net.stations[link.st.id], best.f) ? link.st.id : null;
    if (!sid) {
      let nearest = Infinity;
      for (const id in net.stations) {
        const s = net.stations[id];
        if (!CM.Fac.isPortalStation(s, best.f)) continue;
        const d = U.dist(s.x, s.y, P.x, P.y);
        if (d < nearest) { nearest = d; sid = id; }
      }
    }
    return { f: best.f, x: P.x, y: P.y, sid: sid };
  };
  // 选址检查（接驳口不受限制）
  Tools.prototype.siteCheck = function (w) {
    if (w.portal) return { ok: true };
    const chk = M.checkSite(this.game().city, w.x, w.y, this.buildType, this.siteOpt());
    if (chk.airport && this.tool === 'line' && M.sysId(this.drawSysLine()) === 'maglev') {
      chk.msg = M.airportGuidewayHint(chk.airport);
      chk.tunnel = true;
    }
    return chk;
  };
  Tools.prototype.stationOpts = function (w) {
    const o = { size: this.stationSize, type: this.buildType, pl: this.buildPl(), pf: this.platForm };
    if (w?.portal) o.portal = w.portal;
    else if (this.platOpts) Object.assign(o, this.platOpts);
    else if (w) { o.ax = this.roadDir(w.x, w.y) ?? 0; o.axAuto = true; }
    return o;
  };
  Tools.prototype.updateHover = function (sx, sy, mod, bend) {
    const g = this.game(), R = this.R;
    let w = this.world(sx, sy, this.buildH());
    this.cursor = { sx: sx, sy: sy, x: w.x, y: w.y, mod: mod, bend: bend }; this.cursorOut = false;
    this.snapPt = null;
    const pp = !mod && !bend ? this.portalPick(sx, sy, R.pickStation(sx, sy)) : null;
    if (pp) {
      this.hover = pp.sid ? { kind: 'station', id: pp.sid } : null;
      this.portalHover = pp.f.id;
      if (!pp.sid) { this.cursor.x = pp.x; this.cursor.y = pp.y; }
      const nm = CM.Fac.shortName(pp.f), lk = CM.Fac.extLink(pp.f, g);
      const sname = pp.sid ? this.net().stations[pp.sid].name : '';
      const tip = pp.sid ? { title: this.tool === 'line' ? (this.chain ? '连接到「' + sname + '」' : '从「' + sname + '」开始') : '接驳口车站「' + sname + '」', lines: [pp.f.ext.gate ? nm + CM.Fac.extText(pp.f) : '在地图边缘接通' + nm] }
        : pp.f.ext.gate ? { title: '接通「' + nm + '」', lines: [CM.Fac.extText(pp.f) + '，点击在接驳口' + (this.tool === 'line' && this.chain ? '建站并连线' : '建站'), CM.DATA.cityLink ? '接通后过境旅客可以乘地铁，还能切换到对岸、看到对岸的线网' : '接通后过境旅客可以乘地铁'] }
        : { title: '在地图边缘接通「' + nm + '」', lines: [CM.Fac.extText(pp.f) + '，点击在接驳口' + (this.tool === 'line' && this.chain ? '建站并连线' : '建站'), '接驳口车站直接服务' + nm + '的全部接驳出行，不受区域开放限制', lk && !lk.portal ? '（附近的「' + lk.st.name + '」已在步行范围内接通）' : null].filter(Boolean) };
      this.hint = tip; this.ui.setTooltip(tip, sx, sy);
      R.cv.style.cursor = 'var(--cur-pointer)';
      return;
    }
    this.portalHover = null;
    const ext = this.ptr || mod || bend ? null : this.pickExtend(sx, sy);
    if (ext) {
      const net0 = this.net();
      this.hover = null;
      this.hint = { title: '延长 ' + net0.lines[ext.line].name, lines: ['拖到目标位置松开：新建车站并连线', '点击：从「' + net0.stations[ext.station].name + '」开始逐站绘制'] };
      this.ui.setTooltip(this.hint, sx, sy);
      R.cv.style.cursor = 'var(--cur-grab)';
      return;
    }
    // 修改工具：站台方向手柄的说明
    const ph = this.tool === 'edit' && !this.ptr ? this.pickHandle(sx, sy) : null;
    if (ph && ph.kind === 'plat') {
      const L = this.net().lines[ph.line];
      this.hover = null;
      this.hint = { title: '旋转' + (L ? ' ' + L.name + ' ' : '') + '站台方向', lines: ['拖动旋转（按 5° 吸附，按住 Shift 自由旋转）', ph.line == null ? (ph.set ? '还没接线：第一条接入的线路沿这个方向进站' : '还没接线：站台先沿最近的道路摆，拖动后第一条接入的线路沿新方向进站') : ph.set ? '双击恢复自动方向' : '当前为自动方向：随相邻轨道取顺直方向', '确认建设前都可以调整，进入草案'] };
      this.ui.setTooltip(this.hint, sx, sy); R.cv.style.cursor = 'var(--cur-grab)';
      return;
    }
    if (ph && ph.kind === 'ppos') {
      const L = this.net().lines[ph.line];
      this.hover = null;
      this.hint = { title: '移动' + (L ? ' ' + L.name + ' ' : '') + '站台位置', lines: [ph.set ? '站台离车站约 ' + ph.sepM + ' m，换乘多走这段距离' : '本线站台在车站点上', '拖动把本线站台挪到顺路的地方（离车站最远 ' + (CFG.metro.platOffsetMaxM || 300) + ' m），双击回到车站点', '现实中同一座换乘站的各线站台可以相隔很远'] };
      this.ui.setTooltip(this.hint, sx, sy); R.cv.style.cursor = 'var(--cur-grab)';
      return;
    }
    if (ph && ph.kind === 'plen') {
      this.hover = null;
      this.hint = { title: '站台长度：' + ph.cars + ' 节', lines: [platformSizeHint(ph.sizes), '加长按站台部分的差价计费，缩短不退款'] };
      this.ui.setTooltip(this.hint, sx, sy); R.cv.style.cursor = 'var(--cur-grab)';
      return;
    }
    let st = bend ? null : R.pickStation(sx, sy);
    let seg = st || bend ? null : R.pickSegment(sx, sy);
    if (this.snapWanted(st, seg, mod || bend)) {
      const r = this.snapPick(w, mod || bend);
      if (r && r.st) { st = r.st; seg = null; }
      else if (r) { this.snapPt = r.sp; w = { x: r.sp.x, y: r.sp.y }; this.cursor.x = r.sp.x; this.cursor.y = r.sp.y; }
    }
    this.hover = st ? { kind: 'station', id: st } : (seg ? { kind: 'seg', id: seg } : null);
    let tip = null;
    const net = this.net();
    if (this.tool === 'select' || this.tool === 'edit' || this.tool === 'demolish') {
      // 选择工具下列车优先于它压着的轨道（与点击一致；v2.4：以前悬停列车只显示轨道，看不到车上人数）
      const train = this.tool === 'select' && !st && CM.Follow ? CM.Follow.pick(sx, sy) : null;
      if (train) tip = CM.Follow.describe(train);
      else if (st && net.stations[st]) {
        const s = net.stations[st];
        if (s.v) { tip = { title: '虚拟节点', lines: ['不停车的线路控制点：两侧的区段可以用不同的建设方式', this.tool === 'edit' ? '拖动移动节点' : this.tool === 'demolish' ? '点击拆除：两侧区段合并，节点处变成转弯点' : '点击查看两侧区段'] }; if (this.tool === 'demolish') this.demolishTip(tip, { kind: 'station', id: st }); }
        else tip = { title: s.name, lines: [CFG.metro.sizeName[s.size] + '站厅 · ' + M.platCars(net, st) + ' 节站台 · ' + (s.lv ? M.levelsText(M.stationLevels(net, st)) + '（天地换乘）' : CFG.metro.typeName[s.type] + '车站')] };
        if (!s.v && this.tool === 'select') tip.lines.push('双击可直接改站名');
        if (!s.v && this.tool === 'demolish') this.demolishTip(tip, { kind: 'station', id: st });
      } else if (seg && net.segments[seg]) {
        const sg = net.segments[seg], ln = net.lines[sg.line];
        tip = { title: (ln && ln.name ? ln.name + ' · ' : '') + net.stations[sg.a].name + '—' + net.stations[sg.b].name, lines: [CFG.metro.typeName[sg.type] + '轨道'] };
        if (this.tool === 'demolish') this.demolishTip(tip, { kind: 'seg', id: seg });
        if (this.tool === 'edit') tip.lines.push('点击选中后可拖动控制点调整线形');
      } else if (this.tool === 'select') {
        const L = R.pickRoad(sx, sy, w);
        if (L && L.cls >= 2 && (L.name || L.cls >= 3)) {
          const W = g.model.weights(g.clock.minute);
          const r0 = g.model.arcVolAt(2 * L.id, W) / g.model.cap(2 * L.id), r1 = g.model.arcVolAt(2 * L.id + 1, W) / g.model.cap(2 * L.id);
          tip = { title: g.city.roadNames[L.name] || ['', '支路', '次干道', '主干道', '快速路'][L.cls] || '道路', lines: ['当前饱和度（流量/通行能力）：' + U.fmtPct(Math.max(r0, r1), 0), '点击查看道路详情'] };
        }
      }
    } else if (this.tool === 'station') {
      if (seg) tip = { title: '在轨道上插入车站', lines: ['新车站将成为该线路的一站'] };
      else if (!st) { const chk = M.checkSite(g.city, w.x, w.y, this.buildType, this.siteOpt()); tip = chk.ok ? null : (this.lockTip(w, true) || { title: '不能在此建站', lines: [chk.msg], bad: true }); }
    } else if (this.tool === 'line') {
      tip = this.linePreviewTip(w, st, seg, mod, bend);
    } else if (this.tool === 'measure') {
      if (st && net.stations[st]) { this.cursor.x = net.stations[st].x; this.cursor.y = net.stations[st].y; }   // 靠近车站时吸附
      tip = this.measureTip();
    }
    if (this.tool === 'select' && !st) { const pin = R.pickTaskPin(sx, sy); if (pin) tip = { title: pin.title, lines: [pin.name, '点击查看城市发展'].filter(Boolean) }; }
    if (!tip && !st && !seg && this.tool === 'select') tip = CM.CityLink.hoverTip(g, w.x, w.y) || this.lockTip(w);
    this.hint = tip;
    this.ui.setTooltip(tip, sx, sy);
    R.cv.style.cursor = 'var(--cur-' + (this.ptr && this.ptr.pan ? 'grabbing' : (st || seg ? 'pointer' : (this.tool === 'select' ? 'default' : 'crosshair'))) + ')';   // 游戏配色的指针（v2.4，见 style.css 的 --cur-*）
  };
  // 悬停在未开放区域（v2.2）：区域名称、预计开放（或尚待连通）的年份、这部分的面积、人口提前开放的门槛与区域说明；
  // building 为建站工具（说明开放前不能建设）
  Tools.prototype.lockTip = function (w, building) {
    const g = this.game(), city = g && g.city, c = city ? city.cellAt(w.x, w.y) : -1;
    if (c < 0 || city.landFrac[c] < 0.5 || !city.cellLocked(c)) return null;
    const k = city.lockRegion(c), rg = city.regions[k], f = city.lockState().info[k], yr = city.lockState().year[c];
    const lines = [city.lockText(c) + ' · 未开放部分约 ' + U.fmtNum(f.n * CFG.CELL_M * CFG.CELL_M / 1e6, 0) + ' km²'];
    if (yr && rg.pop && !city.regionOpen[k]) lines.push('城市人口达到约 ' + U.fmtPeople(rg.pop) + '时可能提前开放');
    if (rg.note) lines.push(rg.note.length > 64 ? rg.note.slice(0, 62) + '…' : rg.note);
    lines.push(building ? '开放前不能建站或铺设轨道，可推进时间等待开放' : (yr ? '开放后可以建站与铺设轨道' : '该区域不开放建设'));
    return { title: '🔒 ' + rg.name, lines: lines, bad: !!building };
  };
  // ---------------- 测距 ----------------
  // 依次点击量距离：总长、步行与乘车时间、按约 1 km 站距的车站数和建设费（按所选建设方式粗略估算，实际以草案为准）
  Tools.prototype.clearMeasure = function () { this.meas = { pts: [], done: false }; this.ui.renderToolOpts(); };
  Tools.prototype.measureInfo = function (pts) {
    const g = this.game(), city = g.city, y = g.clock.y, line = this.drawSysLine(), spec = M.sysOf(line), kmh = M.lineKmh(line);
    const byCity = CM.Juris?.on();
    let len = 0, water = 0, weightedLen = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], d = U.dist(a[0], a[1], b[0], b[1]), n = Math.max(1, Math.ceil(d / 0.5));
      len += d;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t;
        if (city.waterDistAt(x, py) < 0) water += d / n;
        if (byCity) weightedLen += CM.Juris.costAt(city, x, py, y) * d / n;
      }
    }
    const lenM = len * CFG.CELL_M, waterM = water * CFG.CELL_M, stations = lenM >= CFG.metro.minSpacingM ? Math.max(2, Math.round(lenM / 1000) + 1) : 0;
    const cost = stations ? (M.trackCost({ lenM: lenM, waterM: waterM, hillM: 0, protM: 0 }, this.buildType, y, M.sysTrackK(line, this.buildType)) + lenM / 1000 * CFG.cost.trackPerKm[this.buildType] * M.speedGrade(line).track * M.costIndex(y) + stations * M.stationCost(this.buildType, this.stationSize, y, this.buildPl()) * M.sysStationTypeK(spec, this.buildType)) * (byCity && len > 0 ? weightedLen / len : 1) : 0;
    return { lenM: lenM, waterM: waterM, stations: stations, cost: cost, kmh: kmh, walk: lenM / CFG.walk.mPerMin, ride: lenM / 1000 / kmh * 60 * 1.1 + Math.max(0, stations - 2) * (spec?.dwell || CFG.metro.dwell || 30) / 60 };
  };
  Tools.prototype.measureTip = function () {
    const m = this.meas, cur = this.cursor, pts = m.done || !cur ? m.pts : m.pts.concat([[cur.x, cur.y]]);
    if (pts.length < 2) return { title: '点击放置测距起点', lines: ['靠近车站时自动吸附到车站'] };
    const I = this.measureInfo(pts), lines = ['步行约 ' + U.fmtNum(I.walk, 0) + ' 分钟'];
    if (I.stations) lines.push('地铁约 ' + U.fmtNum(I.ride, 1) + ' 分钟（' + I.kmh + ' km/h，含停站）', '按约 1 km 站距可设 ' + I.stations + ' 座车站', CFG.metro.typeName[this.buildType] + '建设费约 ' + U.fmtMoney(I.cost) + (I.waterM > 50 ? '（含跨水 ' + U.fmtKm(I.waterM) + '）' : ''));
    return { title: '总长 ' + U.fmtKm(I.lenM), lines: lines };
  };
  Tools.prototype.drawMeasure = function (ctx, R) {
    const m = this.meas, cur = this.cursor, pts = m.done || !cur || this.cursorOut ? m.pts : m.pts.concat([[cur.x, cur.y]]);
    if (!pts.length) return;
    const q = pts.map(function (p) { return R.P(p[0], p[1], 0); }), fixed = m.pts.length;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const path = function (from, to) { ctx.beginPath(); for (let i = from; i <= to; i++) { if (i > from) ctx.lineTo(q[i].x, q[i].y); else ctx.moveTo(q[i].x, q[i].y); } ctx.stroke(); };
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 5.5; path(0, q.length - 1);
    ctx.strokeStyle = '#1e73d8'; ctx.lineWidth = 2.6; path(0, fixed - 1);
    if (fixed && q.length > fixed) { ctx.setLineDash([7, 5]); path(fixed - 1, q.length - 1); ctx.setLineDash([]); }
    let sum = 0;
    for (let i = 0; i < q.length; i++) {
      if (i) sum += U.dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1e73d8'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(q[i].x, q[i].y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (i) tag(ctx, q[i].x, q[i].y - 18, U.fmtKm(sum * CFG.CELL_M), 'rgba(30,115,216,0.94)');
    }
    ctx.restore();
  };
  // 框选结果：框内的车站；两端都在框内的轨道，以及穿过框而两端都在框外的轨道（一端在框内的轨道随车站按拆站规则处理）
  Tools.prototype.boxHits = function (ax, ay, bx, by) {
    const R = this.R, net = this.net(), x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
    const stations = [], segs = [], inBox = new Set();
    const crosses = function (arr) {
      for (let i = 0; i + 3 < arr.length; i += 2) {
        let t0 = 0, t1 = 1, ok = true;
        const px = arr[i], py = arr[i + 1], dx = arr[i + 2] - px, dy = arr[i + 3] - py;
        for (const c of [[-dx, px - x0], [dx, x1 - px], [-dy, py - y0], [dy, y1 - py]]) {
          if (c[0] === 0) { if (c[1] < 0) ok = false; continue; }
          const r = c[1] / c[0];
          if (c[0] < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
        }
        if (ok && t0 <= t1) return true;
      }
      return false;
    };
    for (const id in net.stations) {
      const s = net.stations[id], q = R.P(s.x, s.y, stationH(R, s));
      if (q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1) { stations.push(id); inBox.add(id); }
    }
    for (const id in net.segments) {
      const sg = net.segments[id], a = inBox.has(sg.a), b = inBox.has(sg.b), arr = R.segPx && R.segPx.get(id);
      if (a && b) segs.push(id);
      else if (!a && !b && arr && crosses(arr)) segs.push(id);
    }
    return { x0: x0, y0: y0, x1: x1, y1: y1, stations: stations, segs: segs };
  };
  // 拆除预览说明：实际网络变化（地图上同步高亮）
  Tools.prototype.demolishTip = function (tip, t) {
    const mu = this.ui.multi;
    if (mu) {
      const on = (t.kind === 'station' ? mu.stations : mu.segs).has(t.id), n = mu.stations.size + mu.segs.size;
      tip.lines.push(on ? '点击：拆除已选的 ' + n + ' 项' : '点击：取消多选', on ? 'Ctrl+点击：移出多选' : 'Ctrl+点击：加入多选');
      tip.bad = on;
      return;
    }
    const imp = this.ui.demolishImpact(t);
    tip.title = '拆除 ' + tip.title;
    if (imp && imp.lines.length) { for (const l of imp.lines.slice(0, 6)) tip.lines.push('· ' + l); if (imp.lines.length > 6) tip.lines.push('· 另有 ' + (imp.lines.length - 6) + ' 项变化'); }
    else tip.lines.push('· 不影响其他线路与车站');
    tip.lines.push('点击：拆除（进入草案，可撤销；确认前不生效）', 'Ctrl+点击多选 · Shift+拖动框选');
    tip.bad = true;
  };
  // 选中线路时，在线路端点显示延长手柄（选择 / 修改工具）
  Tools.prototype.extendHandles = function () {
    const g = this.game(), R = this.R, lid = this.ui.highlightLine;
    if (!g || g.jumping || !lid || (this.tool !== 'select' && this.tool !== 'edit')) return [];
    const net = this.net(), line = net.lines[lid];
    if (!line) return [];
    const tp = M.lineTopo(net, lid);
    if (tp.manual || (tp.topo !== 'path' && tp.topo !== 'branch')) return [];
    const out = [];
    for (const sid of tp.leaves) {
      const s = net.stations[sid], e = tp.adj.get(sid)[0];
      const p = M.adjCtrl(net, e.seg, sid);
      let dx = s.x - p[0], dy = s.y - p[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const sh = stationH(R, s), q = R.P(s.x, s.y, sh), q2 = R.P(s.x + dx, s.y + dy, sh);
      let ux = q2.x - q.x, uy = q2.y - q.y; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      out.push({ kind: 'extend', station: sid, line: lid, color: AX.line(line), ox: q.x, oy: q.y, sx: q.x + ux * 28, sy: q.y + uy * 28 });
    }
    return out;
  };
  Tools.prototype.pickExtend = function (sx, sy, touch) {
    let best = null, bd = touch ? 18 : 13;
    for (const hd of this.extendHandles()) { const d = Math.hypot(hd.sx - sx, hd.sy - sy); if (d < bd) { bd = d; best = hd; } }
    return best;
  };
  // 起点决定线路：线路端点站 → 延长该线路；其余（空地、中间站、轨道上新建的换乘站）→ 新线路。
  // 返回将使用的线路 id（'new' 为新线路）；端点同时属于多条线路时优先保留当前所选
  // 以该站为端点、可以延长的线路（普通线与支线的叶端点）
  Tools.prototype.endLines = function (sid, net = this.net()) {
    if (!sid || !net.stations[sid]) return [];
    return M.stationLines(net, sid).filter(function (lid) {
      const tp = M.lineTopo(net, lid);
      return (tp.topo === 'path' || tp.topo === 'branch' || tp.virtualEnd) && tp.adj?.get(sid)?.length === 1;
    });
  };
  // 端点同时属于多条线路时：优先当前选中（高亮）的线路，其次上次绘制的线路；仍有歧义时由玩家在弹出的选择框中确认
  Tools.prototype.lineForStart = function (sid) {
    const ends = this.endLines(sid);
    if (!ends.length) return 'new';
    const hl = this.ui.highlightLine;
    if (hl && ends.indexOf(hl) >= 0) return hl;
    return ends.indexOf(this.lineChoice) >= 0 ? this.lineChoice : ends[0];
  };
  Tools.prototype.lineName = function (lid) {
    const net = this.net();
    if (lid !== 'new' && net.lines[lid]) return net.lines[lid].name;
    const used = new Set(Object.values(net.lines).map(function (l) { return l.num; }));
    let n = 1; while (used.has(n)) n++;
    return n + ' 号线（新）';
  };
  Tools.prototype.nextLineColor = function (raw) {
    const net = this.net(), used = new Set(Object.values(net.lines).map(function (l) { return l.num; }));
    let n = 1; while (used.has(n)) n++;
    const cols = CM.DATA.lineColorsNice, color = this.newLineColor || cols[(n - 1) % cols.length];
    return raw ? color : AX.line({ num: n, color: color });
  };
  // 当前绘制线路允许的最小转弯半径（米）：延长既有线路按该线的运行速度，新线路按选定的运行速度
  Tools.prototype.drawMinRadius = function () {
    const L = this.chain && this.net().lines[this.lineChoice];
    return L ? M.minRadius(L) : M.minRadius({ speed: this.newLineSpeed, sys: this.newLineSys });
  };
  // 正在画的线路（v3.6 制式）：延长时为该线，新线为选定的制式；制式限定了建设方式时（如新加坡的胶轮轻轨只能高架）把当前方式改成允许的
  Tools.prototype.drawSysLine = function () {
    const L = this.chain && this.net()?.lines[this.lineChoice];
    return L || { sys: this.newLineSys && M.sysOpen(this.newLineSys, this.game()?.clock.y) ? this.newLineSys : null, speed: this.newLineSpeed };
  };
  // 建设音效按所画线路车辆的型式（v3.6）：有轨电车、轻轨、胶轮车各一套（sound.js 的 place_* / lay_*），lid 为已建好的线路
  Tools.prototype.sysSfx = function (base, lid) {
    const F = CM.Fleet, g = this.game(); if (!F || !F.formForLine || !g) return base;
    const net = this.net(), L = lid && net.lines[lid] ? net.lines[lid] : this.drawSysLine();
    return base + F.sfxOf(F.formForLine(g, lid && net.lines[lid] ? lid : null, L, F.lineForms(g)));
  };
  // 工具栏与地铁芯共用。明确选择制式后从既有端点起笔也新建线路。
  Tools.prototype.chooseSystem = function (id) {
    if (this.tool !== 'line' || !M.sysOpen(id, this.game().clock.y)) return;
    this.newLineSys = id;
    this.newLineSpeed = M.lineKmh({ sys:id });
    this.lineChoice = 'new'; this.lineLock = true; this.trackFloor = null;
    const preferred = CFG.systems[id].types?.[0];
    if (preferred) this.buildType = preferred;
    this.fitSysType();
  };
  Tools.prototype.fitSysType = function () { if (this.tool !== 'line') return; const AT = M.sysTypes(this.drawSysLine()); if (AT && AT.indexOf(this.buildType) < 0) this.buildType = AT[0]; };
  // 选址的附加条件：沿街铺设的有轨电车站可以建在历史城区的街道上
  Tools.prototype.siteOpt = function () { return this.tool === 'line' && this.buildType === 'surface' && M.sysStreet(this.drawSysLine()) != null ? { street: true } : undefined; };
  // 放下车站前预览站名（v2.5 玩家反馈）：与放下时的取名规则相同（M.addStation、M.splitSegment）；按位置与线网版本缓存
  Tools.prototype.previewName = function (x, y, segId = this.hover?.kind === 'seg' ? this.hover.id : null, portal = this.portalHover) {
    const g = this.game(), net = this.net(), seg = segId && net.segments[segId];
    const key = [x, y, segId, portal, CM.I18n?.get?.(), g.draft ? 'd' + g.draft.ver : 'n' + g.netVersion, g.rev, g.city.terrainYear].join('|');
    if (this._pvName?.key===key && this._pvName.fn===g.model?.fn && this._pvName.type===this.buildType) return this._pvName.name;
    let name = '',access=null;
    const f = portal && CM.Fac ? CM.Fac.byId(portal) : null;
    if (f) {
      const used = new Set(Object.values(net.stations).map(function (s) { return s.name; }));
      // addStation 在写入接驳名之前已经分配了普通站名。
      name = CM.Fac.shortName(f);
      if (used.has(name) || M.suggestName(net, x, y, g.city) === name) name += '接驳';
    } else {
      let px = x, py = y;
      if (seg) {
        // 与 splitSegment 一样，共轨插站投影到编号最小的实体轨道。
        let rail = seg;
        for (const { id } of M.coTrackSegs(net, seg)) if (M.idNum(id) < M.idNum(rail.id)) rail = net.segments[id];
        const pts = M.segGeom(net, rail, g.city).pts;
        U.distToPoly(x, y, pts);
        const i = U._i, t = U._t;
        if (pts[i + 1]) {
          px = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t;
          py = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
        }
      }
      name = M.suggestName(net, px, py, g.city);
      const hit=CM.Fac?.doorAccess?.(g.city,{x:px,y:py,type:seg?.type||this.buildType},px,py,true);
      if(hit)access=(CM.I18n?.get?.()==='en'?'Access · ':'可接驳 ')+CM.Fac.accessLabel(hit,true);
    }
    this._pvName = {key,name,access,fn:g.model?.fn,type:this.buildType};
    return name;
  };
  Tools.prototype.buildNameAt = function (sx, sy, world, platform) {
    let { w, st, seg } = platform ? { w: platform.c, st: platform.snapSt } : this.pickTarget(sx, sy, false, false, world);
    if (this.tool === 'line') {
      const cross = this.intercityPlan(w, st, seg, false, false);
      if (cross?.error) return { bad: true };
      if (cross) { w = cross.site; st = cross.existing?.id; }
    }
    if (st) return { name: this.net().stations[st]?.name, st };
    if (!seg && !w.intercity) {
      const chk = this.siteCheck(w);
      if (!chk.ok) return { bad: true, tunnel: chk.tunnel };
    }
    const name=this.previewName(w.x,w.y,seg||null,w.portal||null);
    return {name,access:this._pvName?.access};
  };
  Tools.prototype.drawNameTag = function (ctx, R, x, y, h, bad) {
    const name = this.previewName(x, y); if (!name) return;
    const q=R.P(x,y,h),access=!bad&&this._pvName?.access;
    const w=tag(ctx,q.x,q.y+22,name,bad?'rgba(214,48,49,0.92)':'rgba(31,42,58,0.88)');
    let left=q.x-w/2,right=q.x+w/2,top=q.y+7,bottom=q.y+37;
    if(access){
      const width=ctx.measureText(access).width+14;
      const ax=Math.max(width/2+6,Math.min(R.w-width/2-6,q.x)),ay=q.y+62>R.h?q.y-25:q.y+47;
      tag(ctx,ax,ay,access,'rgba(19,102,88,0.95)');
      left=Math.min(left,ax-width/2);right=Math.max(right,ax+width/2);
      top=Math.min(top,ay-14);bottom=Math.max(bottom,ay+14);
    }
    this.tagRect={x0:left-4,y0:top,x1:right+4,y1:bottom};
  };
  Tools.prototype.intercityPlan = function (w, st, seg, mod, bend) {
    if (!CM.DATA.cityLink?.frontier || st || seg || mod || bend || w.intercity || w.portal) return null;
    const net = this.net();
    return CM.CityLink.plan(this.game(), net, net.stations[this.chain], this.bends, w, this.buildType, this.siteOpt(), Math.max(0.18, Math.min(1.2, 12 / (this.R.z || 12))));
  };
  Tools.prototype.linePreviewTip = function (w, st, seg, mod, bend) {
    const cross = this.intercityPlan(w, st, seg, mod, bend);
    if (cross) return { title: '建设跨城连接', lines: [cross.error || ('点击在市界接驳' + CM.DATA.cityLink.name + (cross.linked ? '，已对准邻城接驳点' : ''))] };
    if (bend) return this.chain ? { title: '添加转弯点', lines: ['点击放置转弯点，再连接下一站或虚拟节点'] } : { title: '请先选择或放置起点车站，再添加转弯点', lines: [] };
    const g = this.game(), net = this.net();
    if (!this.chain) {
      if (mod && !st) return { title: seg ? '在轨道上插入虚拟节点' : '先选起点车站，再按住 Ctrl 点击放置虚拟节点', lines: [] };
      if (st) {
        const ends = this.endLines(st);
        if (ends.length >= 2) return { title: '「' + net.stations[st].name + '」是 ' + ends.length + ' 条线路的端点', lines: [ends.map(function (l) { return net.lines[l].name; }).join('、'), '点击后选择要延长的线路（也可以改为新线路）'] };
        const lid = this.lineForStart(st);
        return { title: (lid === 'new' ? '从「' + net.stations[st].name + '」开始新线路' : '延长 ' + net.lines[lid].name), lines: [lid === 'new' ? (M.stationLines(net, st).length ? '与已有线路在此换乘' : '依次点击车站或空地连线') : '从端点「' + net.stations[st].name + '」继续绘制', 'Shift+点击添加转弯点 · Ctrl+点击放置虚拟节点 · 右键结束'] };
      }
      if (seg) return { title: '在轨道上新建换乘站并开始新线路', lines: [] };
      const chk = this.siteCheck(w);
      if (!chk.ok) return { title: '不能在此建站', lines: [chk.msg], bad: true };
      const stationSize = this.stationPlan()?.size || this.stationSize;
      const c0 = g.city.cellAt(w.x, w.y), first = ['点击线路端点车站则延长该线路', '按住片刻再拖动：拖出站台走向和长度'];
      if (c0 >= 0 && g.city.regions[g.city.region[c0]].scenic) first.push(this.envNote(0, M.envStationFee(this.buildType, stationSize, g.clock.y)));
      { const hf = M.heritageStationFee(g.city, w.x, w.y, this.buildType, stationSize, g.clock.y); if (hf > 0) first.push((g.city.heritage[g.city.cellAt(w.x, w.y)] === 2 ? '古建保护范围：车站加收保护费约 ' : '历史城区：车站加收保护费约 ') + U.fmtMoney(hf)); }
      return { title: '点击放置第一座车站（新线路）', lines: first };
    }
    const A = net.stations[this.chain];
    if (!A) return null;
    let end = [w.x, w.y], newSt = true;
    if (st) { end = [net.stations[st].x, net.stations[st].y]; newSt = false; }
    const pv = this.previewGeom(end, st || null, mod && !st);
    const geo = pv.geo;
    const Ls = this.drawSysLine(), stationSize = this.stationPlan()?.size || this.stationSize;   // 双制式（v3.6）：预览造价按所画线路的制式折算
    let cost = pv.host ? 0 : M.trackCost(geo, this.buildType, g.clock.y, M.sysTrackK(Ls, this.buildType));
    const premium = M.speedGrade(Ls).track;
    if (!pv.host && premium) cost += geo.lenM / 1000 * CFG.cost.trackPerKm[this.buildType] * premium * M.costIndex(g.clock.y);
    if (newSt && !mod && !seg) cost += this.estimateStation() * (CM.Juris?.costAt(g.city, end[0], end[1], g.clock.y) ?? 1);   // 车站倍数可按建设方式分别写
    // 风景区环境保护费（v2.2）：与施工方案同一算法计入预览造价，并单独列出
    const endC = g.city.cellAt(end[0], end[1]);
    const envT = pv.host ? 0 : M.envTrackFee(geo, this.buildType, g.clock.y);
    const envS = newSt && !mod && !seg && endC >= 0 && g.city.regions[g.city.region[endC]].scenic ? M.envStationFee(this.buildType, stationSize, g.clock.y) : 0;
    const herS = newSt && !mod && !seg ? M.heritageStationFee(g.city, end[0], end[1], this.buildType, stationSize, g.clock.y) : 0;
    cost += envT + envS + herS;
    const lines = pv.host ? ['沿用 ' + (net.lines[pv.host.line] ? net.lines[pv.host.line].name : '') + ' 的既有轨道（共线运营），不另收建设费', '需要单独建轨道时，先 Ctrl+点击放一个虚拟节点']
      : ['长度 ' + U.fmtKm(geo.lenM) + (geo.waterM > 1 ? '，' + (this.buildType === 'underground' ? '越江隧道 ' : '跨江桥梁 ') + U.fmtKm(geo.waterM) : '') + ' · 约 ' + U.fmtMoney(cost)];
    let bad = false;
    if (mod && !st) lines.unshift('虚拟节点：不停车、不上下客，只收轨道费；下一段可以换一种建设方式（如穿过保护区的一段改为地下）');
    const ty = pv.host ? pv.host.type : this.buildType;
    if (st && st !== this.chain && !net.stations[st].v && !pv.host && geo.pts.length > 1) {
      const s = net.stations[st], p = geo.pts[geo.pts.length - 2], q = geo.pts[geo.pts.length - 1];
      const angle = s.ax != null && !s.axAuto ? s.ax : Math.atan2(q[1] - p[1], q[0] - p[0]);
      transferPreview(lines, net, s, this.lineChoice, Ls, ty, angle, platformDirs(net, s));
    }
    if (geo.hillM > 1 && ty !== 'underground') { lines.push('经过山地风景区：仅可地下穿越'); bad = true; }
    if (!pv.host && (geo.herM > 1 || geo.guardM > 1)) { if (ty !== 'underground') { lines.push((geo.herHit && geo.herHit[3] === 2 ? '经过「' : '经过历史城区「') + (geo.herHit ? geo.herHit[2] : '') + '」：只能走地下'); bad = true; } else lines.push((geo.herHit && geo.herHit[3] === 2 ? '穿过「' : '穿过历史城区「') + (geo.herHit ? geo.herHit[2] : '') + '」' + U.fmtKm((geo.herM || 0) + (geo.guardM || 0)) + '：隧道要避开古建基础，造价已提高'); }
    if (envT + envS > 0) lines.push(this.envNote(envT ? geo.hillM : 0, envT + envS, envS > 0));
    if (geo.protM > 1 && ty !== 'underground') { lines.push('穿越受保护建筑：' + geo.protNames.join('、')); bad = true; }
    const toPortal = CM.Fac.isPortalStation(A) || (st && CM.Fac.isPortalStation(net.stations[st]));   // 接驳口区段可穿过尚未开放的区域
    const lockedHit = geo.locked.filter(function (l) { return !toPortal || l.open == null; });
    if (lockedHit.length) { lines.push('经过未开放区域：' + lockedHit[0].name); bad = true; }
    const minRdraw = this.drawMinRadius(); if (isFinite(geo.minRadiusM) && geo.minRadiusM < minRdraw) { lines.push('弯道过急：半径约 ' + Math.round(geo.minRadiusM) + ' m（最小 ' + minRdraw + ' m），可在中途 Ctrl+点击放虚拟节点放缓弯道'); bad = true; }
    const turnMax = this.curveMode === 'smooth' ? CFG.metro.maxTurnArcDeg : CFG.metro.maxTurnAtStationDeg;
    if (!M.isVirt(A) && pv.turn > turnMax) { lines.push('在「' + A.name + '」处转向约 ' + Math.round(pv.turn) + '°（最大 ' + turnMax + '°）'); bad = true; }
    const site = newSt && !mod && !st && !seg ? this.siteCheck(w) : null;
    if (site && !site.ok) { lines.push(site.msg); bad = true; }
    if (!pv.host && !site?.tunnel && ty !== 'underground' && geo.airM > 1 && M.sysId(Ls) === 'maglev') {
      lines.unshift(M.airportGuidewayHint(geo.airHit?.[2])); bad = true;
    }
    if (newSt && !mod && !st && !seg && !bad) lines.push('按住片刻再拖动：拖出站台走向和长度');
    return { title: st ? '连接到「' + net.stations[st].name + '」' : (seg ? (mod ? '连接并在该轨道上插入虚拟节点' : '连接并在该轨道上新建换乘站') : (mod ? '放置虚拟节点并连接' : '新建车站并连接')), lines: lines, bad: bad };
  };
  // 预览：与正式建设相同的线形规则（站台直线段、与既有线路切线连续）
  // stId：目标为既有车站时，两站之间已有其他线路的轨道且未加转弯点，则沿用该轨道（共线运营）
  Tools.prototype.coHostFor = function (stId) {
    if (!stId || this.bends.length || !this.chain) return null;
    const net = this.net(), lid = this.lineChoice !== 'new' && net.lines[this.lineChoice] ? this.lineChoice : '__new';
    return M.coHost(net, this.chain, stId, lid, this.drawSysLine());
  };
  // 风景区环境保护费的预览说明：hillM 为景区内轨道长度（米），withStation 为含景区站
  Tools.prototype.envNote = function (hillM, fee, withStation) {
    const C = CFG.cost, parts = [];
    if (hillM > 1) parts.push('景区内轨道 ' + U.fmtKm(hillM) + ' 按单价的 ' + U.fmtPct(C.envTrack || 0, 0));
    if (withStation || !(hillM > 1)) parts.push('景区站按车站造价的 ' + U.fmtPct(C.envStation || 0, 0));
    return '含风景区环境保护费约 ' + U.fmtMoney(fee) + '（' + parts.join('，') + '）';
  };
  Tools.prototype.previewGeom = function (end, stId, virt) {
    const g = this.game(), net = this.net();
    const A = net.stations[this.chain];
    const lid = this.lineChoice !== 'new' && net.lines[this.lineChoice] ? this.lineChoice : '__new';
    const stations = Object.create(net.stations);
    const plan = virt || stId ? null : this.stationPlan();
    stations.__end = { id: '__end', x: end[0], y: end[1], type: this.buildType, size: plan?.size || this.stationSize,
      pl: this.platOpts?.pl || plan?.platforms[0].pl || this.buildPl(), name: '', v: virt ? 1 : 0 };
    const proxy = { stations: stations, segments: net.segments, lines: net.lines };
    const host = this.coHostFor(stId);
    // 已建车站接新区段时站台方向保持不变，预览与确认后的线形一致（见 lineClick）。在副本上设定，不改草案
    if (!host) for (const sid of [this.chain, stId]) if (sid && net.stations[sid]) { stations[sid] = Object.assign({}, net.stations[sid]); M.lockPlatform(proxy, g.net, sid, lid); }
    const hp = host ? (host.pts || []).map(function (p) { return [p[0], p[1]]; }) : null;
    const seg = { id: '__tmp', line: lid, a: this.chain, b: '__end', pts: host ? (host.a === this.chain ? hp : hp.reverse()) : this.bends, type: host ? host.type : this.buildType, curve: host ? host.curve : (this.curveMode === 'smooth' ? 'arc' : undefined) };
    const ctrl = M.segControl(proxy, seg);
    const geo = M.geomFromControl(ctrl, seg.type, g.city);
    // 车站处转角
    let turn = 0;
    const own = M.adjCtrl(proxy, seg, this.chain);
    let dx = own[0] - A.x, dy = own[1] - A.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    let best = 180, any = false, approach = null;
    for (const id in net.segments) {
      const o = net.segments[id];
      if (o.line !== lid || (o.a !== this.chain && o.b !== this.chain)) continue;
      approach = any ? null : o;
      const p = M.adjCtrl(net, o, this.chain);
      let ox = p[0] - A.x, oy = p[1] - A.y; const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy /= ol;
      best = Math.min(best, 180 - Math.acos(U.clamp(dx * ox + dy * oy, -1, 1)) * 180 / Math.PI); any = true;
    }
    if (any) turn = best;
    return { geo, turn, host, approach };
  };

  // 换乘通道：先后选择两座车站，符合距离限制的通道进入草案
  Tools.prototype.startLink = function (sid, width) {
    this.setTool('station'); this.stationMode = 'link'; this.linkFrom = sid || null; if (width) this.linkWidth = width;
    this.ui.renderToolOpts();
    if (sid) this.ui.toast('再点另一座车站，修换乘通道', 'info');
  };
  Tools.prototype.linkClick = function (st) {
    const g = this.game(), ui = this.ui, net = this.net();
    if (!st || !net.stations[st] || M.isVirt(net.stations[st])) {
      if (this.linkFrom) { this.linkFrom = null; ui.renderToolOpts(); } else ui.toast('点一座车站，开始修换乘通道', 'info');
      return;
    }
    if (!this.linkFrom || this.linkFrom === st || !net.stations[this.linkFrom]) { this.linkFrom = st; sfx('soft'); ui.renderToolOpts(); ui.toast('再点另一座车站', 'info'); return; }
    const a = this.linkFrom, w = this.linkWidth;
    const r = g.edit(function (n) { return M.addLink(n, a, st, w); });
    if (r && r.error) { ui.toast('不能修换乘通道：' + r.error, 'bad'); return; }
    this.linkFrom = null; sfx('place'); ui.renderToolOpts(); ui.select({ kind: 'station', id: st });
  };

  // 悬停以外的触屏预览与实际点击共用命中顺序，查询本身不创建草案。
  Tools.prototype.pickTarget = function (sx, sy, mod, bend, w) {
    const R = this.R;
    const building = this.tool === 'line' || this.tool === 'station';
    let st = bend ? null : building ? R.pickBuildStation(sx, sy) : R.pickStation(sx, sy);
    let seg = st || bend ? null : R.pickSegment(sx, sy);
    if (seg && !this.net().segments[seg]) seg = null;
    // 地图外设施的接驳口：吸附到接驳口（已有接驳口车站时连接该站）
    const portal = !mod && !bend ? this.portalPick(sx, sy, st) : null;
    if (portal) {
      seg = null; st = portal.sid;
      if (!st) w = { x: portal.x, y: portal.y, portal: portal.f.id };
    }
    if (!w.portal && this.snapWanted(st, seg, mod || bend)) {
      const r = this.snapPick(w, mod || bend);
      if (r && r.st) { st = r.st; seg = null; }
      else if (r) w = { x: r.sp.x, y: r.sp.y };
    }
    return { w, st, seg };
  };
  // ---------------- 点击 ----------------
  Tools.prototype.onClick = function (sx, sy, mod, multiKey, bend, touch = false) {
    const g = this.game(), R = this.R;
    if (!g || g.pending || g.jumping) return;
    let w = this.world(sx, sy, this.buildH());
    if (this.ui._dvPick && CM.DevelopmentUI.pick(this.ui, g, w)) return;
    const target = this.pickTarget(sx, sy, mod, bend, w);
    w = target.w;
    const { st, seg } = target;
    const ui = this.ui;
    // 多选：Ctrl / Shift + 点击车站或轨道（选择、修改工具）
    if (multiKey && (st || seg) && (this.tool === 'select' || this.tool === 'edit' || this.tool === 'demolish')) { ui.toggleMulti(st ? 'station' : 'seg', st || seg); if (!touch) this.updateHover(sx, sy, mod); return; }
    switch (this.tool) {
      case 'measure': {
        const m = this.meas, s = st && this.net().stations[st];
        if (m.done) { m.pts = []; m.done = false; }
        m.pts.push(s ? [s.x, s.y] : [w.x, w.y]);
        sfx('soft'); ui.renderToolOpts();
        break;
      }
      case 'select': {
        if (!st) { const pin = R.pickTaskPin(sx, sy); if (pin) { CM.DevelopmentUI.open(ui, pin.tab || 'ppp', pin.itemId); break; } }
        // 设施图层中优先选中设施圆点；其余情况下道路优先，其次是重要设施的场地（v1.9），再次是片区
        const facLayer = this.ui.layer === 'fac' || this.ui.layer === 'gap';
        const fid0 = !st && !seg && facLayer ? R.pickFacility(sx, sy, w.x, w.y) : null;
        if (st) ui.select({ kind: 'station', id: st });
        else if (seg) {
          // 触摸没有先行的鼠标悬停。快捷条应跟随本次落点，长区间的中点可能在屏幕外。
          if (touch) this.cursor = R.is3D() ? this.world(sx, sy, segmentH(R, this.net().segments[seg], .5)) : w;
          ui.select({ kind: 'seg', id: seg });
        } else if (fid0) ui.select({ kind: 'facility', id: fid0 });
        else {
          const L = R.pickRoad(sx, sy, w, touch);
          const fid = L && L.cls >= 2 ? R.pickFacilityLabel(sx,sy,true) : R.pickFacility(sx, sy, w.x, w.y);
          if (!fid && L && L.cls >= 2) {
            ui.select({ kind: 'road', id: L.id });
            this.hover = this.hint = null;
            ui.setTooltip(null);
            return;   // 已打开详情，避免重绘悬停提示遮住面板
          }
          if (fid) ui.select({ kind: 'facility', id: fid });
          else {
            const c = g.city.cellAt(w.x, w.y);
            if (CM.CityLink.at(g, w.x, w.y)) CM.CityLink.offer(ui);   // 已接通时点对岸城市的范围进入对岸
            else if (c >= 0 && this.ui.layer !== 'none') ui.select({ kind: 'zone', id: g.city.zoneOf(c) });
            else ui.select(null);
          }
        }
        break;
      }
      case 'station': {
        if (this.stationMode === 'link') { this.linkClick(st); break; }   // 换乘通道（v3.7）
        if (st) { ui.select({ kind: 'station', id: st }); break; }
        if (seg) {
          const id = this.placeStation(w, this.stationOpts(), seg);
          if (id) this.selectNewStation(id);
          break;
        }
        const chk = this.siteCheck(w);
        if (!chk.ok) { ui.toast('不能在此建站：' + chk.msg, 'bad'); break; }
        const id = this.placeStation(w, this.stationOpts(w));
        if (!id) break;
        sfx('place');
        this.R.addFx('ripple', w.x, w.y, { type: this.buildType });
        this.selectNewStation(id);
        break;
      }
      case 'line': this.lineClick(w, st, seg, mod, bend); break;
      case 'edit': {
        const handlesOnly = ui.compact();
        if (st) ui.select({ kind: 'station', id: st }, handlesOnly && !this.net().stations[st]?.v);
        else if (seg) ui.select({ kind: 'seg', id: seg }, handlesOnly);
        else ui.select(null);
        break;
      }
      case 'demolish': {
        const net = this.net();
        // 已有多选：点击已选对象拆除全部，点击别处只取消多选，不会误拆
        if (ui.multi) { if (multiKey) break; if ((st && ui.multi.stations.has(st)) || (seg && ui.multi.segs.has(seg))) ui.demolishMulti(); else ui.clearMulti(); break; }
        if (multiKey) break;
        if (st) {
          const s = net.stations[st];
          this.R.addFx('dust', s.x, s.y);
          ui.demolish({ kind: 'station', id: st });
        } else if (seg) {
          const gp = M.segGeom(net, net.segments[seg], g.city).pts;
          for (let k = 0; k < gp.length; k += Math.max(1, Math.floor(gp.length / 5))) this.R.addFx('dust', gp[k][0], gp[k][1], { small: true });
          ui.demolish({ kind: 'seg', id: seg });
        }
        break;
      }
    }
    // 触摸抬手后没有悬停目标。清除落点预览和悬浮提示，保留绘线起点、冲突和撤销历史。
    if (touch && (this.tool === 'line' || this.tool === 'station' ||
        ((st || seg) && (this.tool === 'select' || this.tool === 'edit')))) {
      this.cursor = this.hover = this.snapPt = this.hint = this.portalHover = null;
      this.cursorOut = true;
      ui.setTooltip(null);
      return;
    }
    this.updateHover(sx, sy, mod, bend);
  };
  Tools.prototype.lineClick = function (w, st, seg, mod, bend) {
    const g = this.game(), ui = this.ui, self = this;
    this.fitSysType();   // 制式限定建设方式（v3.6）
    this.syncDraft();
    const cross = this.intercityPlan(w, st, seg, mod, bend);
    if (cross) {
      if (cross.error) { ui.toast(cross.error, 'info'); return; }
      const name = CM.DATA.cityLink.name, chain = this.chain, platform = this.platOpts;
      ui.confirm('建设跨城连接', (cross.linked ? '已对准' + name + '的接驳点。' : '') +
        (cross.existing ? '沿用接驳站「' + cross.existing.name + '」。' : '在市界本侧设接驳站，按普通车站和实际轨道计费。') +
        '确认建设并开通后可承接往返' + name + '的客流。两城独立运营。', '加入草案', function () {
        if (self.game() !== g || self.chain !== chain || !CM.CityLink.enabled(g)) return;
        self.bends = self.bends.slice(0, cross.n);
        const prior = self.platOpts;
        try { self.platOpts = platform; self.lineClick(cross.site, cross.existing?.id || null, null, false, false); }
        finally { self.platOpts = prior; }
      }, false, 'bridge');
      return;
    }
    const opts = this.stationOpts(w);
    if (w.intercity) opts.intercity = w.intercity;
    // 线路选择框打开时直接在地图上继续点击：按当前（默认）选择继续绘制
    if (ui.linePicker && !mod) ui.closeLinePicker();
    if (bend) {
      if (!this.chain) { ui.toast('请先选择或放置起点车站，再添加转弯点', 'info'); return; }
      this.bends.push([w.x, w.y]);
      ui.renderToolOpts();
      sfx('soft');
      return;
    }
    // Ctrl+点击空地放置虚拟节点并连过去；
    // 还没有起点时 Ctrl+点击已有轨道，在轨道上插入虚拟节点（之后可以把两侧的一段单独改为地下、地面或高架）
    const virt = !!mod && !(st && !M.isVirt(this.net().stations[st]));
    if (mod && !this.chain && !st) {
      if (seg) { const r = g.edit(function (net) { return M.splitSegment(net, seg, w.x, w.y, { virtual: true }, g.city); }); if (r && r.station) { sfx('soft'); ui.toast('已在轨道上插入虚拟节点：选中两侧的一段，可以单独改为地下、地面或高架', 'info'); } return; }
      ui.toast('先选起点车站，再按住 Ctrl 点击放置虚拟节点；按住 Ctrl 点击已有轨道可以在轨道上插入虚拟节点', 'info');
      return;
    }
    if (!this.chain) {
      if (st) {
        // 起点自动决定线路；在工具条上明确选过、且经过该站的线路（如绘制支线）则保留
        const keep = this.lineLock && (this.lineChoice === 'new' || M.stationLines(this.net(), st).indexOf(this.lineChoice) >= 0);
        if (!keep) this.lineChoice = this.lineForStart(st);
        this.chain = st; this.bends = []; sfx('soft');
        ui.renderToolOpts();
        // 两条及以上线路在此站结束：弹出选择框，让玩家确认延长哪一条（默认项已预选，可直接继续点击）
        const ends = this.endLines(st);
        if (!keep && ends.length >= 2) ui.showLinePicker(st, ends);
        return;
      }
      if (seg) {
        const id = this.placeStation(w, opts, seg);
        if (id) { this.chain = id; this.bends = []; if (!this.lineLock) this.lineChoice = 'new'; ui.renderToolOpts(); }
        return;
      }
      const chk = this.siteCheck(w);
      if (!chk.ok) { ui.toast('不能在此建站：' + chk.msg, 'bad'); return; }
      const id = this.placeStation(w, opts);
      if (!id) return;
      sfx(this.sysSfx('place'));
      this.R.addFx('ripple', w.x, w.y, { type: this.buildType });
      this.chain = id; this.bends = []; this.lineChoice = 'new';
      ui.renderToolOpts();
      return;
    }
    // 再次点击当前端点：结束本次绘线
    if (st && st === this.chain) { this.endChain(); return; }
    // 已有起点：连接
    const from = this.chain, bends = this.bends.slice();
    let target = st;
    if (!st && !seg && !virt) {
      const chk = this.siteCheck(w);
      if (!chk.ok) { ui.toast('不能在此建站：' + chk.msg, 'bad'); return; }
    }
    const r = g.edit(function (net) {
      let lid = self.lineChoice;
      const created = lid === 'new' || !net.lines[lid];
      if (created) { lid = M.newLine(net); if (self.newLineColor) net.lines[lid].color = self.newLineColor; if (self.newLineSpeed && self.newLineSpeed !== 80) net.lines[lid].speed = self.newLineSpeed; if (self.newLineSys && CFG.systems && CFG.systems[self.newLineSys] && self.newLineSys !== CFG.systems.def && M.sysOpen(self.newLineSys, g.clock.y)) net.lines[lid].sys = self.newLineSys; }
      let to = st;
      if (!to && seg) { const sp = M.splitSegment(net, seg, w.x, w.y, virt ? { virtual: true } : opts, g.city); to = sp.station; }
      if (!to) to = M.addStation(net, w.x, w.y, virt ? { virtual: true, type: self.buildType } : opts, g.city);
      if (to === from) return { error: '不能连接到同一车站' };
      // 共线运营：两站之间已有其他线路的轨道且没有加转弯点时，沿用该轨道的线形与建设方式
      const host = st && !bends.length ? M.coHost(net, from, to, lid) : null;
      const hp = host ? (host.pts || []).map(function (p) { return [p[0], p[1]]; }) : null;
      const segType = host ? host.type : self.buildType;
      const served = [from, to].map(function (sid) { return M.stationLines(net, sid).indexOf(lid) >= 0; });
      const res = M.addSegment(net, lid, from, to, host ? (host.a === from ? hp : hp.reverse()) : bends, segType, host ? host.floor : self.trackFloor);
      if (res.error) return res;
      // 各线站台位置（v4.1）：共线运营沿用对方线路在两端的站台；新线从一座已有其他线路的换乘站继续往前画时，
      // 本线站台放到前后两段顺路经过的地方（车站点投影到前后控制点的连线上，300 m 以内），不再为了穿过车站点绕出 S 弯
      if (host) [from, to].forEach(function (sid, i) { if (!served[i]) M.joinPlatform(net.stations[sid],lid,host.line); });
      else if (!M.isShared(net.stations[from], lid)) self.autoPlatOffset(net, g.net, from, lid, res.id);
      // 平滑模式的新区段用圆弧线形（v2.6.1）；共线运营沿用既有轨道的线形。已建车站的站台方向保持不变，既有线路不会被带歪
      const newCurve = host ? host.curve : (self.curveMode === 'smooth' ? 'arc' : undefined);
      if (newCurve) net.segments[res.id].curve = newCurve;
      if (!host) [from, to].forEach(function (sid, i) {
        const station = net.stations[sid], direction = self.platDir;
        if (M.isVirt(station)) return;
        if (!served[i] && direction?.sid === sid) M.setPlatformDir(net, sid, lid, direction.a);
        else if (!served[i] && station.ax != null && !station.axAuto) M.setPlatformDir(net, sid, lid, station.ax);
        else M.lockPlatform(net, g.net, sid, lid);
      });
      // 天地换乘：本线首次接入一座建设方式不同的既有车站时，为本线单独设站台层（如地下站增设高架站台）；虚拟节点没有站台
      [from, to].forEach(function (sid, i) { const s0 = net.stations[sid]; if (!host && !served[i] && s0 && !s0.v && s0.type !== segType && !(s0.design?.platforms?.length === 1 && !s0.design.platforms[0].lid)) { s0.lv = Object.assign({}, s0.lv || {}); s0.lv[lid] = segType; } });
      M.normalizeLevels(net);
      const catalog = CM.StationDesign?.templates;
      let alignmentWarning;
      if (catalog && !host) {
        alignmentWarning = catalog.follow(g, net, from).error;
        if (!st && !virt) self.applyBuildPlan(net, to);
        else if (st) alignmentWarning = catalog.follow(g, net, to).error || alignmentWarning;
      }
      const levels = [from, to].filter(function (sid) { const s0 = net.stations[sid]; return s0 && s0.lv && s0.lv[lid]; }).map(function (sid) { const s0 = net.stations[sid]; return '「' + s0.name + '」增设' + CFG.metro.typeName[s0.lv[lid]] + '站台，与' + CFG.metro.typeName[s0.type] + '站台天地换乘'; });
      return { lid: lid, to: to, created: created, host: host && net.lines[host.line] ? net.lines[host.line].name : null, levels: levels, alignmentWarning };
    });
    this.platDir = null;
    if (r.error) { ui.toast(r.error, 'bad'); return; }
    if (r.host) ui.toast('与 ' + r.host + ' 共线运营：沿用既有轨道，免建设费', 'info');
    if (r.alignmentWarning) ui.toast((CM.I18n?.get() === 'en' ? 'Check station alignment · ' : '请检查车站朝向 · ') + r.alignmentWarning, 'info');
    if (r.levels) for (const t of r.levels) ui.toast(t, 'info');   // 各线路站台层可在车站详情中调整
    if (r.created) this.newLineColor = null;
    sfx(this.sysSfx('lay', r.lid));
    {
      const net0 = this.net(), sg0 = M.findSeg(net0, r.lid, from, r.to), ln0 = net0.lines[r.lid];
      if (sg0 && ln0) {
        const geo = M.segGeom(net0, sg0, g.city);
        if (!r.host && sg0.type !== 'underground' && geo.airM > 1 && M.sysId(ln0) === 'maglev')
          ui.toast(M.airportGuidewayHint(geo.airHit?.[2]), 'bad');
        this.R.addFx('trace', 0, 0, { pts: geo.pts, color: AX.line(ln0), dur: 0.7, type: sg0.type });
      }
      this.lastSeg = sg0 ? sg0.id : null;   // 刚画好的这一段：绘线工具里显示控制点，可直接拖动调弯
      const ts = net0.stations[r.to]; if (ts && !st) this.R.addFx('ripple', ts.x, ts.y, { color: ln0 ? AX.line(ln0) : null, type: ts.type });
    }
    this.lineChoice = r.lid; target = r.to;
    this.chain = target; this.bends = [];
    const net = this.net();
    const tp = M.lineTopo(net, r.lid);
    if (tp.topo === 'loop' || (tp.joined && tp.adj.get(target).length > 2)) {
      const en = CM.I18n?.get?.() === 'en';
      const note = tp.joined ? (en ? 'Branches rejoin. Trains turn back at both ends.' : '支线已汇合，两条交路在两端折返')
        : (en ? 'Loop closed. For return service, use Edit → Turnbacks.' : '已形成环线，可在「编辑 → 折返设置」改为两路折返');
      ui.toast(net.lines[r.lid].name + ' · ' + note, 'good');
      this.resetChain();
    }
    ui.renderToolOpts();
  };
  // 结束本次绘线（草案保留）；下次起点重新自动选择线路
  Tools.prototype.autoPlatOffset = function (net, off, sid, lid, segId) {
    const S = net.stations[sid]; if (!S || M.isVirt(S)) return;
    if (!M.stationLines(net, sid).some(function (l) { return l !== lid; })) return;   // 只有本线的车站：车站点就是站台
    if (off.stations[sid] && M.stationLines(off, sid).indexOf(lid) >= 0) return;    // 已建成的站台不挪
    const mine = []; for (const id in net.segments) { const s = net.segments[id]; if (s.line === lid && (s.a === sid || s.b === sid)) mine.push(s); }
    const segNew = net.segments[segId]; if (mine.length !== 2 || !segNew) return;
    const segOld = mine[0] === segNew ? mine[1] : mine[0];
    // 从共线站分岔时锁定原站位，不能按支线投影把共用站台拖走。
    if (M.coTrackSegs(net,segOld).length) return;
    if (S.po && S.po[lid]) { delete S.po[lid]; if (!Object.keys(S.po).length) delete S.po; }   // 先按车站点取两侧控制点
    const p = M.adjCtrl(net, segOld, sid), q = M.adjCtrl(net, segNew, sid), vx = q[0] - p[0], vy = q[1] - p[1], L2 = vx * vx + vy * vy; if (L2 < 1e-6) return;
    const tt = ((S.x - p[0]) * vx + (S.y - p[1]) * vy) / L2; if (tt < 0.1 || tt > 0.9) return;
    const ox = p[0] + vx * tt - S.x, oy = p[1] + vy * tt - S.y;
    if (Math.hypot(ox, oy) <= M.platOffMax()) M.setPlatOffset(S, lid, ox, oy);
  };
  Tools.prototype.endChain = function (silent) {
    if (!this.chain && !this.bends.length) { this.ui.closeLinePicker?.(); this.platDir = null; return false; }
    this.resetChain();
    if (!silent) this.ui.toast('已结束本次绘线，草案保留', 'info');
    this.ui.renderToolOpts();
    return true;
  };
  Tools.prototype.undoBend = function () {
    if (!this.bends.length) return false;
    this.bends.pop();
    this.ui.renderToolOpts();
    return true;
  };
  Tools.prototype.onRight = function (e) {
    if (this.tool === 'line') this.endChain();
    else if (this.tool === 'demolish') { if (this.ui.multi) this.ui.clearMulti(); }
    else if (this.tool === 'measure') { const m = this.meas; if (m.pts.length >= 2 && !m.done) m.done = true; else this.clearMeasure(); this.updateHover(e.clientX, e.clientY, false); }
    // 选择工具：右键车站或线路弹出快捷操作菜单（v2.1 第二轮）
    else if (this.tool === 'select' && e && CM.Quick) CM.Quick.context(e.clientX, e.clientY);
  };
  Tools.prototype.onDbl = function (e) {
    const g = this.game();
    if (!g || g.pending || g.jumping) return;
    // 选择工具下双击车站：打开车站详情并直接编辑站名
    if (this.tool === 'select') {
      const st = this.R.pickStation(e.clientX, e.clientY);
      if (!st) return;
      const ui = this.ui; ui.select({ kind: 'station', id: st });
      requestAnimationFrame(function () { if (ui.rTitle && ui.rTitle.onclick) ui.rTitle.onclick(); });
      return;
    }
    if (this.tool !== 'edit') return;
    const h = this.pickHandle(e.clientX, e.clientY);
    if (h && h.kind === 'plat' && h.line == null) return;
    if (h && h.kind === 'ppos') { g.edit(function (net) { M.setPlatOffset(net.stations[h.id], h.line, 0, 0); }); this.ui.toast('本线站台已回到车站点', 'info'); return; }
    if (h && h.kind === 'plat') { g.edit(function (net) { M.setPlatformDir(net, h.id, h.line, null); }); this.ui.toast('已恢复自动站台方向（随相邻轨道取顺直方向）', 'info'); return; }
    if (h && h.kind === 'bend') {
      g.edit(function (net) { const s = net.segments[h.seg], co = M.coTrackSegs(net, s); s.pts.splice(h.k, 1); M.syncCoTrack(net, s, co); });
    }
  };

  // ---------------- 修改工具：控制点 ----------------
  Tools.prototype.handles = function () {
    const g = this.game(), sel = this.ui.selection, R = this.R;
    const out = [];
    // 绘线工具（v2.3）：刚画好的那一段也显示控制点，直接拖动调弯，不必切换到修改工具
    const lineMode = !!g && this.tool === 'line' && !!this.lastSeg;
    if (!g || (this.tool !== 'edit' && !lineMode) || (!sel && !lineMode)) return out;
    const net = this.net();
    const addSeg = function (sid) {
      const s = net.segments[sid]; if (!s) return;
      const ctrl = M.userControl(net, s), length = U.cumLen(ctrl), total = length[length.length - 1] || 1;   // 控制点画在线路本身的高度上（高架线在 3D 中位于桥面）
      for (let k = 0; k < (s.pts || []).length; k++) { const hh = segmentH(R, s, length[k+1] / total), p = R.P(s.pts[k][0], s.pts[k][1], hh); out.push({ kind: 'bend', seg: sid, k: k, sx: p.x, sy: p.y, h: hh }); }
      for (let k = 0; k + 1 < ctrl.length; k++) {
        const mx = (ctrl[k][0] + ctrl[k + 1][0]) / 2, my = (ctrl[k][1] + ctrl[k + 1][1]) / 2;
        const hh = segmentH(R, s, (length[k]+length[k+1])/(2*total)), p = R.P(mx, my, hh); out.push({ kind: 'mid', seg: sid, k: k, sx: p.x, sy: p.y, h: hh });
      }
    };
    if (lineMode) { if (net.segments[this.lastSeg]) addSeg(this.lastSeg); return out; }
    if (sel.kind === 'seg') addSeg(sel.id);
    if (sel.kind === 'station' && net.stations[sel.id]) {
      const s = net.stations[sel.id], sh = stationH(R, s), p = R.P(s.x, s.y, sh);
      out.push({ kind: 'station', id: sel.id, sx: p.x, sy: p.y, h: sh });
      for (const id in net.segments) { const sg = net.segments[id]; if (sg.a === sel.id || sg.b === sel.id) addSeg(id); }
      // 把站台手柄沿投影后的站台轴错开。先放长度方块，再给每条线放旋转圆点和位置菱形。
      const lids = M.stationLines(net, sel.id), multi = lids.length >= 2 && !M.isVirt(s);
      const place = function (handle, base, ux, uy, dist) {
        // 步长大于避让半径，一个已有手柄最多挡住两个候选位置。
        let sx = base.x + ux * dist, sy = base.y + uy * dist;
        for (let i = 0; i < out.length * 2 && out.some(h => Math.hypot(h.sx - sx, h.sy - sy) < 23); i++) {
          sx += ux * 24; sy += uy * 24;
        }
        out.push(Object.assign(handle, { sx, sy, id: sel.id }));
      };
      if (!M.isVirt(s) && !s.portal) {
        const lid = lids[0], a = lid ? M.platformDir(net, sel.id, lid) : (s.ax ?? 0);
        if (a != null) {
          const cars = M.platCars(net, sel.id, lid), half = M.platHalf(net, sel.id, lid);
          const q = R.P(s.x - Math.cos(a) * half, s.y - Math.sin(a) * half, sh);
          const len = Math.hypot(q.x - p.x, q.y - p.y);
          const ux = len ? (q.x - p.x) / len : -1, uy = len ? (q.y - p.y) / len : 0;
          const sizes = platformSizes(net.lines[lid]);
          if (sizes.S !== sizes.L) place({ kind: 'plen', line:lid, ox: p.x, oy: p.y, h: sh, cars, sizes,
            ux, uy, pxPerCar: Math.max(10, len / cars) }, p, ux, uy, Math.max(26, len));
        }
      }
      // 未接线车站可调整首条线路的进站方向。换乘站每条线路都有单独的方向和位置。
      for (const lid of lids.length ? lids : [null]) {
        const a = lid == null ? s.ax : M.platformDir(net, sel.id, lid);
        if (a == null) continue;
        const P0 = M.platPt(s, lid), ph = stationH(R, s, lid), pp = R.P(P0[0], P0[1], ph);
        const q = R.P(P0[0] + Math.cos(a) * 0.2, P0[1] + Math.sin(a) * 0.2, ph);
        const len = Math.hypot(q.x - pp.x, q.y - pp.y);
        const ux = len ? (q.x - pp.x) / len : 1, uy = len ? (q.y - pp.y) / len : 0;
        const color = net.lines[lid] ? AX.line(net.lines[lid]) : '#8a93a3';
        place({ kind: 'plat', line: lid, set: lid == null ? !s.axAuto : s.pd?.[lid] != null,
          color, ox: pp.x, oy: pp.y, h: ph }, pp, ux, uy, 38);
        if (multi) {
          const moved = !!s.po?.[lid];
          place({ kind: 'ppos', line: lid, set: moved, color, ox: p.x, oy: p.y, h: ph,
            px: pp.x, py: pp.y, sepM: Math.round(Math.hypot(P0[0] - s.x, P0[1] - s.y) * CFG.CELL_M) },
            pp, -ux, -uy, moved ? 0 : 26);
        }
      }
    }
    return out;
  };
  Tools.prototype.pickHandle = function (sx, sy, touch) {
    let best = null, bd = touch && this.tool === 'edit' ? 18 : 13;   // 控制点的点选范围比画出来的大一些（v2.6.1）
    for (const h of this.handles()) { const d = Math.hypot(h.sx - sx, h.sy - sy); if (d < bd) { bd = d; best = h; } }
    if (!best) { const st = this.R.pickStation(sx, sy); if (st && this.ui.selection && this.ui.selection.kind === 'station' && this.ui.selection.id === st) { const so = this.net().stations[st]; best = { kind: 'station', id: st, h: so ? stationH(this.R, so) : 0 }; } }
    return best ? Object.assign({}, best) : null;
  };
  // 移动车站后与另一座车站几乎重叠（约 110 m 内）时，询问是否合并为换乘站（v3.1 玩家建议）；不合并则保留移动结果（站距冲突照常提示）
  Tools.prototype.mergeTarget = function (id) {
    const g = this.game(), net = g && g.draft ? g.draft.net : null, s = net && net.stations[id]; if (!s) return null;
    // 合并范围（v4.1）：站台可以离车站点一段距离，300 m 以内都可以并成一座换乘站，被并入车站的线路站台留在原处
    let best = null, bd = M.platOffMax() + 10 / CFG.CELL_M;
    for (const o in net.stations) { if (o === id || !M.canMerge(net, id, o)) continue; const t = net.stations[o], d = Math.hypot(t.x - s.x, t.y - s.y); if (d < bd) { bd = d; best = o; } }
    return best;
  };
  Tools.prototype.offerMerge = function (id) {
    const g = this.game(), ui = this.ui, into = this.mergeTarget(id); if (!into) return;
    const net = g.draft.net, A = net.stations[id], B = net.stations[into];
    const la = M.stationLines(net, id).map(function (l) { return net.lines[l] ? net.lines[l].name : ''; }).filter(Boolean), lb = M.stationLines(net, into).map(function (l) { return net.lines[l] ? net.lines[l].name : ''; }).filter(Boolean);
    const all = Array.from(new Set(lb.concat(la)));
    const h = U.h, msg = h('span', null, '「' + A.name + '」移到了「' + B.name + '」旁边。', '合并后两站成为同一座换乘站，沿用「' + B.name + '」的站名。', all.length > 1 ? all.join('、') + ' 在此换乘。' : '', '合并进入建设草案，可以撤销。');
    ui.confirm('合并为换乘站？', msg, '合并为换乘站', function () {
      const r = g.edit(function (n) { return M.mergeStations(n, id, into); });
      if (r && r.error) { ui.toast(r.error, 'bad'); return; }
      sfx('place'); ui.select({ kind: 'station', id: into }); ui.toast('已合并为换乘站「' + B.name + '」', 'good');
    }, false, 'route');
  };
  Tools.prototype.dragTo = function (sx, sy, shiftKey) {
    const g = this.game(), d = this.drag;
    // 位置手柄可能在站台之外，按相对位移还原站台的实际位置。
    if (d.kind === 'ppos') { sx += d.px - d.startX; sy += d.py - d.startY; }
    let w = this.world(sx, sy, d.h || 0);
    const sp = d.kind === 'plen' ? null : this.snapAt(w); this.snapPt = sp;
    if (sp) w = { x: sp.x, y: sp.y };
    const shift = !!shiftKey;
    g.liveEdit(function (net) {
      if (d.kind === 'station') { const s = net.stations[d.id]; if (s) { s.x = w.x; s.y = w.y; } return; }
      if (d.kind === 'ppos') {
        const s = net.stations[d.id];
        if (s) {
          if (M.isShared(s, d.line)) delete s.xp;
          const lines=d.coPlatforms ||= M.coPlatformGroups(net,s.id).find(g=>g.includes(d.line)) || [d.line];
          for (const lid of lines) M.setPlatOffset(s, lid, w.x - s.x, w.y - s.y);
        }
        return;
      }
      if (d.kind === 'plat') {
        const s = net.stations[d.id]; if (!s) return;
        const P0 = d.line != null ? M.platPt(s, d.line) : [s.x, s.y];
        let a = Math.atan2(w.y - P0[1], w.x - P0[0]);
        if (!shift) a = Math.round(a / (Math.PI / 36)) * (Math.PI / 36);
        if (M.isShared(s, d.line)) delete s.xp;
        if (d.line != null) {
          const lines=d.coPlatforms ||= M.coPlatformGroups(net,s.id).find(g=>g.includes(d.line)) || [d.line];
          for (const lid of lines) M.setPlatformDir(net,d.id,lid,a);
        }
        else { s.ax = (a % Math.PI + Math.PI) % Math.PI; delete s.axAuto; }
        return;
      }
      if (d.kind === 'plen') {
        const s = net.stations[d.id]; if (!s) return;
        // 按下时的节数为基准。低缩放下保留足够的拖动距离，向站心拖始终缩短。
        const delta = (sx - d.startX) * d.ux + (sy - d.startY) * d.uy;
        const pl = M.platformLength(d.sizes, d.cars + delta / d.pxPerCar);
        if (d.sizes[pl] !== d.sizes[M.platLen(s,d.line)]) M.setPlatLen(s, pl,d.line,net);
        return;
      }
      const s = net.segments[d.seg]; if (!s) return;
      if (!d.co) d.co = M.coTrackSegs(net, s);   // 共线轨道：拖动前记下共用这段轨道的线路，随后一起调整
      if (d.kind === 'bend') { if (s.pts[d.k]) s.pts[d.k] = [w.x, w.y]; }
      else if (d.kind === 'mid') { s.pts = s.pts || []; s.pts.splice(d.k, 0, [w.x, w.y]); d.kind = 'bend'; }
      M.syncCoTrack(net, s, d.co);
    });
    d.changed = true;
  };

  // ---------------- 键盘 ----------------
  Tools.prototype.onKey = function (e) {
    if(CM.StationStudio?.active?.())return;
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
    if (e.key === 'Escape' && e.repeat) { e.preventDefault(); return; }
    const g = this.game();
    const t = e.target, tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) {
      this.keys.clear(); this.keyMods = {};
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // 文本框内 Esc 只取消编辑（移出焦点）；滑块、复选框、下拉框等控件上的 Esc 按全局关闭处理
      const textual = tag === 'TEXTAREA' || t.isContentEditable || (tag === 'INPUT' && /^(text|search|number|email|password|url|tel)$/i.test(t.type || 'text'));
      t.blur();
      if (textual) { e.preventDefault(); return; }
    }
    if (!g || this.ui.blocking()) {
      this.keys.clear(); this.keyMods = {};
      if (e.key === 'Escape') { e.preventDefault(); this.ui.escape(); }
      return;
    }
    const esc = e.key === 'Escape';
    if (esc) {
      e.preventDefault();
      this.keys.clear(); this.keyMods = {};
      this.escape();
      return;
    }
    if (this.ui.dropdown || this.ui.searchEl || this.ui.opsApp || this.ui.voApp) { this.keys.clear(); this.keyMods = {}; return; }
    // 拆除工具已有多选：Enter 或 Delete 拆除所选
    if (this.tool === 'demolish' && this.ui.multi && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && (e.code === 'Delete' || (/^(Numpad)?Enter$/.test(e.code) && tag !== 'BUTTON'))) { e.preventDefault(); this.ui.demolishMulti(); return; }
    // 线路选择框打开时：数字键选择对应线路，Esc 关闭（保留当前选择）
    if (this.ui.linePicker && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const dm = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || '');
      if (dm && this.ui.linePicker.pick(+dm[1] - 1)) { e.preventDefault(); return; }
    }
    // 其余按键按「设置 → 键位」中的配置执行（keys.js）
    if (e.code) this.keys.add(e.code);
    this.keyMods = { ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, shift: e.shiftKey };
    const act = CM.Keys.match(e);
    if (!act) return;
    // 连续镜头操作由 tick 处理，按下时就阻止浏览器滚动页面。
    if (/^cam\.(?:up|down|left|right|rotL|rotR|tiltUp|tiltDown)$/.test(act) || (e.repeat && !/^cam\.zoom(In|Out)$/.test(act))) { e.preventDefault(); return; }
    const ui = this.ui, R = this.R;
    if (document.body.classList.contains('cinema') && /^(?:tool\.|build\.|ui\.(?:search|tasks|help|stats)$)/.test(act)) ui.toggleImmersive(false);
    switch (act) {
      case 'pause': ui.togglePause(); break;
      case 'speed1': ui.setSpeed(1); break;
      case 'speed2': ui.setSpeed(2); break;
      case 'speed3': ui.setSpeed(3); break;
      case 'speed4': ui.setSpeed(4); break;
      case 'jumpMonth': ui.jump(1); break;
      case 'jumpQuarter': ui.jump(3); break;
      case 'jumpYear': ui.jump(12); break;
      case 'tool.select': this.setTool('select'); break;
      case 'tool.station': this.setTool('station'); break;
      case 'tool.line': this.setTool('line'); break;
      case 'tool.edit': this.setTool('edit'); break;
      case 'tool.demolish': this.setTool('demolish'); break;
      case 'tool.measure': this.setTool(this.tool === 'measure' ? 'select' : 'measure'); break;
      case 'build.finish': if (this.tool === 'line') this.endChain(); else return; break;
      case 'build.back':
        if (this.tool === 'line' && this.undoBend()) break;
        if (!g.draft) return;
        ui.undo();
        break;
      case 'build.undo': ui.undo(); break;
      case 'build.redo': ui.redo(); break;
      case 'build.confirm': if (g.draft) ui.confirmDraft(); break;
      case 'cam.zoomIn': R.zoomAt(R.w / 2, R.h / 2, 1.3); break;
      case 'cam.zoomOut': R.zoomAt(R.w / 2, R.h / 2, 1 / 1.3); break;
      case 'cam.fit': R.fitAllSmooth(); break;
      case 'cam.reset': ui.resetView(); break;
      case 'view.toggle': ui.toggleView(); break;
      case 'view.under': ui.toggleUnder(); break;
      case 'view.netmap': ui.openNetMap(); break;
      case 'view.layer': ui.cycleLayer(1); break;
      case 'view.layerPrev': ui.cycleLayer(-1); break;
      case 'ui.help': ui.openPage('help', null, { root: true }); break;
      case 'ui.settings': this.keys.clear(); ui.showSettings(); break;
      case 'view.grid': ui.toggleGrid(); break;
      case 'view.gridSnap': ui.toggleGridSnap(); break;
      case 'ui.search': this.keys.clear(); ui.openSearch(); break;
      case 'ui.tasks': ui.openTop('tasks'); break;
      case 'ui.stats': ui.openStats(); break;
      case 'ui.save': ui.quickSave(); break;
      case 'ui.theme': ui.toggleTheme(); break;
      case 'ui.sound': ui.toggleSound(); break;
      case 'ui.hideUI': ui.toggleImmersive(); break;
      default: return;
    }
    e.preventDefault();
  };
  Tools.prototype.escape = function () {
    if (this.ui._dvPick && CM.DevelopmentUI.cancelPick(this.ui)) return;
    const ui = this.ui, g = this.game();
    // 1. 快捷气泡、右键菜单、下拉菜单、线路选择框
    if (CM.Quick && CM.Quick.busy()) { CM.Quick.close(); return; }
    if (ui.dropdown) { ui.closeMenu(); return; }
    if (ui.linePicker) { ui.closeLinePicker(); return; }
    if (Object.values(ui.timeOptions).some(function (opt) { return !opt.menu.classList.contains('off'); })) { ui.closeTimeOptions(); return; }
    // 2. 正在进行的操作：拖动控制点或框选、本次绘线、拆除多选、测距的点
    if (this.drag || this.platDrag || this.ptr?.plat || this.boxSel || (g && g.draft && g.draft.liveSnap)) { this.cancelDrag(); return; }
    if (this.tool === 'station' && this.stationMode === 'link' && this.linkFrom) { this.linkFrom = null; ui.renderToolOpts(); return; }
    if (this.tool === 'line' && (this.chain || this.bends.length)) { this.endChain(); return; }
    if (this.tool === 'demolish' && ui.multi) { ui.clearMulti(); return; }
    if (this.tool === 'measure' && this.meas.pts.length) { this.clearMeasure(); return; }
    // 3. 图层面板与搜索
    if (ui.layerPanelOpen()) { ui.toggleLayerPanel(false); return; }
    if (ui.searchEl) { ui.closeSearch(); return; }
    // 4. 退出建设工具（回到选择）
    if (this.tool !== 'select') { this.setTool('select'); return; }
    // 5. 跟随、高亮、右侧面板与选中、分析图层
    if (CM.Follow && CM.Follow.active()) { CM.Follow.stop(); return; }
    if (this.R.hl) { this.R.setHighlight(null); return; }
    if (ui.stack.length && !ui.right.classList.contains('closed')) { ui.closePanel(); return; }
    if (ui.multi) { ui.clearMulti(); return; }
    if (ui.selection) { ui.select(null); return; }
    if (ui.layer !== 'none') { ui.setLayer('none'); return; }
    // 6. 都没有了：暂停并打开菜单
    ui.setSpeed(0);
    this.keys.clear(); this.keyMods = {};
    ui.setTooltip(null);
    ui.showMenu(ui.hbtns.menu);
  };
  // 每帧：键盘平移
  Tools.prototype.tick = function (dt) {
    if (this.pinch?.dirty) this.flushPinch();
    const K = this.keys; if (!K.size || !this.game()) return;
    const focus = document.activeElement;
    if (this.ui.blocking() || this.ui.opsApp || this.ui.voApp || this.ui.dropdown || this.ui.searchEl || this.ui._keyCap || (focus && (/^(INPUT|TEXTAREA|SELECT)$/.test(focus.tagName) || focus.isContentEditable))) { this.keys.clear(); this.keyMods = {}; return; }
    const sp = 600 * dt, KS = CM.Keys;
    let dx = 0, dy = 0;
    if (KS.held('cam.left', K, this.keyMods)) dx += sp;
    if (KS.held('cam.right', K, this.keyMods)) dx -= sp;
    if (KS.held('cam.up', K, this.keyMods)) dy += sp;
    if (KS.held('cam.down', K, this.keyMods)) dy -= sp;
    if (this.R.is3D()) {
      if (KS.held('cam.rotL', K, this.keyMods)) this.R.rotateBy(1.4 * dt);
      if (KS.held('cam.rotR', K, this.keyMods)) this.R.rotateBy(-1.4 * dt);
      if (KS.held('cam.tiltUp', K, this.keyMods)) this.R.tiltBy(-40 * dt);
      if (KS.held('cam.tiltDown', K, this.keyMods)) this.R.tiltBy(40 * dt);
    }
    if (dx || dy) { if (CM.Follow && CM.Follow.active()) CM.Follow.stop(); this.R.panBy(dx, dy); }
  };

  // ---------------- 覆盖层绘制 ----------------
  // 悬停在未开放区域上（v2.2）：沿区域边界画缓慢流动的虚线与淡淡的光晕，指示这片区域的范围
  Tools.prototype.drawLockHover = function (ctx, R, now) {
    const cur = this.cursor, g = this.game();
    if (!cur || this.cursorOut || this.ptr || this.drag || !g || !g.city.scenicHost) return;
    const city = g.city, c = city.cellAt(cur.x, cur.y);
    if (c < 0 || city.waterAt(cur.x, cur.y)) return;
    const k = city.cellLocked(c) ? city.lockRegion(c) : -1;
    if (k < 0) return;
    const lines = R.lockOutline(k); if (!lines) return;
    const path = new Path2D();
    for (const p of lines) for (let i = 0; i < p.length; i++) { const q = R.P(p[i][0], p[i][1], 0); if (i) path.lineTo(q.x, q.y); else path.moveTo(q.x, q.y); }
    const ink = R.th.lockInk || '#7a889e', t = now / 1000, a = 0.75 + 0.25 * Math.sin(t * 2.4);
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.globalAlpha = 0.22 * a; ctx.strokeStyle = ink; ctx.lineWidth = 7; ctx.stroke(path);
    ctx.globalAlpha = 0.9 * a; ctx.lineWidth = 2; ctx.setLineDash([9, 7]); ctx.lineDashOffset = -(t * 28) % 16; ctx.stroke(path);
    ctx.restore();
  };
  // 冲突的定位与调整建议（M.conflictGuide），按草案版本缓存；拖动中只做快速版（不试算）
  Tools.prototype.guideFor = function (c) {
    const g = this.game(), d = g && g.draft; if (!d) return null;
    const quick = !!this.drag;
    if (!this._gd || this._gd.ver !== d.ver || this._gd.quick !== quick) this._gd = { ver: d.ver, quick: quick, m: new Map() };
    const k = c.type + ':' + c.ref + ':' + (c.ref2 || '');
    if (!this._gd.m.has(k)) { let r = null; try { r = M.conflictGuide(d.net, c, g.city, quick); } catch (e) { console.error(e); } this._gd.m.set(k, r); }
    return this._gd.m.get(k);
  };
  // h：线路高度（R.trackH），与线路本身的绘制一致
  const polyPath = function (ctx, R, pts, h) { ctx.beginPath(); pts.forEach(function (p, i) { const q = R.P(p[0], p[1], h || 0); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); };
  const tag = function (ctx, x, y, text, bg) {
    ctx.font = CM.MAP_TYPE.place; const w = ctx.measureText(text).width + 14;   // 与地图标注同一种字（v2.4，以前是系统默认字体）
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 11, w, 22, 11); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 0.5);
    return w;
  };
  const arrowTo = function (ctx, R, a, b, col, h) {
    const p = R.P(a[0], a[1], h || 0), q = R.P(b[0], b[1], h || 0), ang = Math.atan2(q.y - p.y, q.x - p.x), L = Math.hypot(q.x - p.x, q.y - p.y);
    if (L < 4) return;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x - Math.cos(ang) * 8, q.y - Math.sin(ang) * 8); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - Math.cos(ang - 0.45) * 13, q.y - Math.sin(ang - 0.45) * 13); ctx.lineTo(q.x - Math.cos(ang + 0.45) * 13, q.y - Math.sin(ang + 0.45) * 13); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(q.x, q.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  };
  // 转弯圆：以最急处为切点，红色虚线为当前半径、绿色虚线为最小允许半径（只画切点附近的一段弧）
  const turnCircles = function (ctx, R, ci, h) {
    const at = ci.at, ux = ci.c[0] - at[0], uy = ci.c[1] - at[1], ul = Math.hypot(ux, uy) || 1, a0 = Math.atan2(at[1] - ci.c[1], at[0] - ci.c[0]);
    const arc = function (cx, cy, r, col, span) {
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash([5, 5]); ctx.beginPath();
      for (let k = 0; k <= 32; k++) { const a = a0 + (k / 32 - 0.5) * span, q = R.P(cx + Math.cos(a) * r, cy + Math.sin(a) * r, h || 0); if (k) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
      ctx.stroke(); ctx.setLineDash([]);
    };
    arc(ci.c[0], ci.c[1], ci.r, 'rgba(214,48,49,0.9)', Math.min(2.4, 0.9 / Math.max(0.05, ci.r)));
    const nc = [at[0] + ux / ul * ci.need, at[1] + uy / ul * ci.need];
    arc(nc[0], nc[1], ci.need, 'rgba(32,160,90,0.95)', Math.min(2.4, 0.9 / Math.max(0.05, ci.need)));
    const q = R.P(at[0], at[1], h || 0);
    tag(ctx, q.x, q.y - 26, '半径约 ' + Math.round(ci.r * CFG.CELL_M) + ' m · 需 ≥ ' + Math.round(ci.need * CFG.CELL_M) + ' m', 'rgba(214,48,49,0.92)');
  };
  Tools.prototype.conflictH = function (c) { const net = this.net(), R = this.R, o = c.kind === 'seg' ? net.segments[c.ref] : net.stations[c.ref]; return o ? (c.kind === 'seg' ? segmentH(R, o) : stationH(R, o)) : 0; };
  Tools.prototype.drawGuide = function (ctx, R, c, gd, full, pulse) {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const hh = this.conflictH(c);
    for (const run of gd.stretch || []) {
      polyPath(ctx, R, run, hh);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = R.lineWidthPx() + 9; ctx.stroke();
      ctx.strokeStyle = 'rgba(214,48,49,' + (0.75 + 0.25 * pulse) + ')'; ctx.lineWidth = R.lineWidthPx() + 5; ctx.stroke();
    }
    if (gd.rays) for (const r of gd.rays) { ctx.strokeStyle = 'rgba(232,130,30,0.95)'; ctx.lineWidth = 3; ctx.setLineDash([4, 4]); polyPath(ctx, R, r, hh); ctx.stroke(); ctx.setLineDash([]); }
    if (full && gd.circle) turnCircles(ctx, R, gd.circle, hh);
    if (gd.arrow) {
      arrowTo(ctx, R, gd.arrow.from, gd.arrow.to, 'rgba(32,160,90,0.95)', hh);
      if (full) { const q = R.P(gd.arrow.to[0], gd.arrow.to[1], hh); tag(ctx, q.x, q.y + 22, '移动约 ' + gd.arrow.m + ' m', 'rgba(32,160,90,0.95)'); }
    }
    ctx.restore();
  };
  Tools.prototype.drawLiveCurve = function (ctx, R, net) {
    const g = this.game(), d = this.drag, C = g.draftCompiled(); if (!C) return;
    const ids = [];
    if (d.seg) ids.push(d.seg);
    if (d.kind === 'station') for (const id in net.segments) { const s = net.segments[id]; if (s.a === d.id || s.b === d.id) ids.push(id); }
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const id of ids) {
      const cs = C.segs.get(id); if (!cs) continue;
      const L = net.lines[cs.seg.line], col = L ? AX.line(L) : '#1e88e5', hh = segmentH(R, cs.seg);
      polyPath(ctx, R, cs.g.pts, hh);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = R.lineWidthPx() + 7; ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = R.lineWidthPx() + 2; ctx.stroke();
      const minR = M.minRadius(L), ts = M.tightStretch(cs.g, minR), adopted = !!cs.seg.tk;
      const tightColor = adopted ? 'rgba(176,102,20,0.95)' : 'rgba(214,48,49,0.95)';
      for (const run of ts.stretch) { polyPath(ctx, R, run, hh); ctx.strokeStyle = tightColor; ctx.lineWidth = R.lineWidthPx() + 3; ctx.stroke(); }
      if (isFinite(cs.g.minRadiusM) && cs.g.minRxy && cs.g.minRadiusM < M.warnRadius(L) * 1.5) {
        const bad = cs.g.minRadiusM < minR, q = R.P(cs.g.minRxy[0], cs.g.minRxy[1], hh);
        const slow = cs.g.minRadiusM < M.fullSpeedRadius(L);
        const radius = Math.round(cs.g.minRadiusM);
        const label = bad && !adopted ? '弯道过急 ' + radius + ' m < ' + minR + ' m'
          : slow ? '半径 ' + radius + ' m · 限速约 ' + M.curveKmh(radius) + ' km/h' : '最小半径 ' + radius + ' m ✓';
        tag(ctx, q.x, q.y - 22, label, bad ? tightColor : slow ? 'rgba(176,102,20,0.95)' : 'rgba(32,160,90,0.92)');
        if (bad && ts.circle) turnCircles(ctx, R, ts.circle, hh);
      }
    }
    ctx.restore();
  };
  Tools.prototype.drawOverlay = function (ctx, R) {
    this.tagPrev = this.tagRect; this.tagRect = null;
    const g = this.game(); if (!g) return;
    const net = this.net();
    if (this.tool === 'measure') this.drawMeasure(ctx, R);
    const cur = this.cursor;
    this.drawLockHover(ctx, R, performance.now());
    // 拖动车站到另一座车站旁：目标车站外画一圈并提示松开可合并为换乘站
    if (this.drag && this.drag.kind === 'station') {
      const tg = this.mergeTarget(this.drag.id), ts = tg && net.stations[tg];
      if (ts) {
        const p = R.P(ts.x, ts.y, stationH(R, ts)), r = 16 + 2 * Math.sin(performance.now() / 180);
        ctx.save(); ctx.strokeStyle = 'rgba(46,160,96,0.95)'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        const txt = CM.I18n && CM.I18n.text ? CM.I18n.text('松开可合并为换乘站') : '松开可合并为换乘站';
        ctx.font = '600 12px system-ui, sans-serif'; const w = ctx.measureText(txt).width + 16;
        ctx.fillStyle = 'rgba(46,160,96,0.95)'; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(p.x - w / 2, p.y - r - 30, w, 22, 11); else ctx.rect(p.x - w / 2, p.y - r - 30, w, 22); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, p.x, p.y - r - 19); ctx.restore();
      }
    }
    // 网格吸附：缩放后间隔会变，按当前鼠标位置重新取交叉点，并画出淡色十字
    if (cur && !this.drag && !this.portalHover && this.snapWanted(this.hover && this.hover.kind === 'station', this.hover && this.hover.kind === 'seg', cur.mod || cur.bend)) {
      const r = this.snapPick(this.world(cur.sx, cur.sy, this.buildH()), cur.mod || cur.bend), sp = r && r.sp;
      this.snapPt = sp || null; if (sp) { cur.x = sp.x; cur.y = sp.y; }
    }
    if (this.snapPt && CM.Grid && CM.Grid.snapOn() && (this.drag || this.tool === 'station' || this.tool === 'line')) CM.Grid.drawSnapMark(ctx, R, this.snapPt);
    // 绘线预览
    if (this.platDrag) {
      this.drawPlatDrag(ctx, R, net);
      const d = this.platDrag, A = this.tool === 'line' && this.chain && net.stations[this.chain];
      if (A && d.c) {
        const start = M.platPt(A, this.lineChoice), hb = this.buildH();
        const p = R.P(start[0], start[1], stationH(R, A, this.lineChoice));
        ctx.save();
        ctx.strokeStyle = net.lines[this.lineChoice] ? AX.line(net.lines[this.lineChoice]) : this.nextLineColor();
        ctx.lineWidth = R.lineWidthPx(); ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.moveTo(p.x, p.y);
        for (const bend of this.bends) { const q = R.P(bend[0], bend[1], hb); ctx.lineTo(q.x, q.y); }
        const q = R.P(d.c.x, d.c.y, hb);
        ctx.lineTo(q.x, q.y); ctx.stroke(); ctx.restore();
      }
    }
    if (this.tool === 'line' && this.chain && net.stations[this.chain] && cur && !this.platDrag) {
      const st = this.hover && this.hover.kind === 'station' ? net.stations[this.hover.id] : null;
      const end = st ? [st.x, st.y] : [cur.x, cur.y];
      const pv0 = this.previewGeom(end, st ? st.id : null, cur.mod && !st), geo = pv0.geo, hb = pv0.host ? segmentH(R, pv0.host) : this.buildH();
      const profile = (R.p3 || R.hs) && M.floorProfile ? this.previewProfile(pv0, net.stations[this.chain], st, cur.mod && !st) : null;
      const lid = this.lineChoice;
      const col = net.lines[lid] ? AX.line(net.lines[lid]) : this.nextLineColor();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = R.lineWidthPx() + 3;
      ctx.beginPath(); geo.pts.forEach(function (p, i) { const q = R.P(p[0], p[1], profile ? projectH(R, profile[i]) : hb); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); ctx.stroke();
      ctx.strokeStyle = this.hint && this.hint.bad ? AX.color('#d63031') : col; ctx.lineWidth = R.lineWidthPx(); ctx.setLineDash([8, 6]); ctx.lineDashOffset = -R.time * 20;
      ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
      // 预览线形中弯道过急的部分直接标红（v2.3），与确认建设时的检查一致
      for (const run of M.tightStretch(geo, this.drawMinRadius()).stretch) { polyPath(ctx, R, run, hb); ctx.strokeStyle = 'rgba(214,48,49,0.95)'; ctx.lineWidth = R.lineWidthPx() + 2; ctx.stroke(); }
      for (const b of this.bends) { const q = R.P(b[0], b[1], hb); ctx.fillStyle = '#fff'; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      if (!st) { const q = R.P(end[0], end[1], profile ? projectH(R, profile[profile.length-1]) : hb); ctx.strokeStyle = this.hint && this.hint.bad ? AX.color('#d63031') : col; ctx.lineWidth = 2.5; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); if (cur.mod) { ctx.moveTo(q.x, q.y - 6); ctx.lineTo(q.x + 6, q.y); ctx.lineTo(q.x, q.y + 6); ctx.lineTo(q.x - 6, q.y); ctx.closePath(); } else ctx.arc(q.x, q.y, cur.bend ? 4 : 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); if (!cur.mod && !cur.bend) this.drawNameTag(ctx, R, end[0], end[1], hb, this.hint && this.hint.bad); }   // Ctrl：虚拟节点画成菱形
    }
    if (this.tool === 'line' && !this.chain && cur?.mod && this.hover?.kind === 'seg' && !this.drag && !this.platDrag) {
      const seg = net.segments[this.hover.id];
      if (seg) {
        const q = R.P(cur.x, cur.y, segmentH(R, seg));
        ctx.beginPath(); ctx.moveTo(q.x, q.y - 6); ctx.lineTo(q.x + 6, q.y); ctx.lineTo(q.x, q.y + 6); ctx.lineTo(q.x - 6, q.y); ctx.closePath();
        ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = this.nextLineColor(); ctx.lineWidth = 2; ctx.stroke();
      }
    }
    // 绘线的第一座车站：还没有起点时，光标处即将放下的车站
    if (this.tool === 'line' && !this.chain && cur && !cur.bend && !cur.mod && !this.drag && !this.platDrag && !(this.hover && this.hover.kind === 'station')) {
      const hb = this.buildH(), q = R.P(cur.x, cur.y, hb), ok = this.portalHover || (this.hover && this.hover.kind === 'seg') ? true : M.checkSite(g.city, cur.x, cur.y, this.buildType, this.siteOpt()).ok;
      ctx.strokeStyle = ok ? this.nextLineColor() : '#d63031'; ctx.lineWidth = 2; ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.arc(q.x, q.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      this.drawNameTag(ctx, R, cur.x, cur.y, hb, !ok);
    }
    // 换乘通道（v3.7）：从起点车站到光标（或指向的车站）的虚线预览、长度与造价；两站之间已有通道时为红色
    if (this.tool === 'station' && this.stationMode === 'link') {
      const A = this.linkFrom && net.stations[this.linkFrom];
      if (A && cur) {
        const hs = this.hover && this.hover.kind === 'station' && this.hover.id !== A.id ? net.stations[this.hover.id] : null, end = hs ? [hs.x, hs.y] : [cur.x, cur.y];
        const len = U.dist(A.x, A.y, end[0], end[1]) * CFG.CELL_M, bad = !!(hs && M.linkBetween(net, A.id, hs.id));
        const pa = R.P(A.x, A.y, stationH(R, A)), pb = R.P(end[0], end[1], hs ? stationH(R, hs) : stationH(R, A));
        ctx.save(); ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
        ctx.strokeStyle = bad ? '#d63031' : '#5f6f86'; ctx.lineWidth = 4; ctx.setLineDash([7, 5]); ctx.lineDashOffset = -R.time * 20; ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke(); ctx.setLineDash([]);
        const g0 = this.game(), cost = hs && !bad ? M.linkQuote(net, { a: A.id, b: hs.id, w: this.linkWidth }, g0.city, g0.clock.y).total : 0;
        const txt = bad ? '已有通道' : Math.round(len) + ' m · 约 ' + Math.max(1, Math.round(M.linkMinutes(len, this.linkWidth, hs && A.type !== hs.type))) + ' 分钟' + (cost ? ' · ' + U.fmtMoney(cost) : '');
        ctx.font = '600 12px system-ui, sans-serif'; const w = ctx.measureText(txt).width + 14, mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2;
        ctx.fillStyle = bad ? 'rgba(214,48,49,0.95)' : 'rgba(40,52,70,0.9)'; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(mx - w / 2, my - 22, w, 20, 10); else ctx.rect(mx - w / 2, my - 22, w, 20); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, mx, my - 12); ctx.restore();
      }
      if (A) { const q = R.P(A.x, A.y, stationH(R, A)); ctx.save(); ctx.strokeStyle = 'rgba(30,136,229,0.95)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(q.x, q.y, 13, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
    }
    // 建站工具指向轨道：在轨道上插入车站
    if (this.tool === 'station' && this.stationMode !== 'link' && cur && this.hover && this.hover.kind === 'seg') this.drawNameTag(ctx, R, cur.x, cur.y, this.buildH(), false);
    // 建站预览
    if (this.tool === 'station' && this.stationMode !== 'link' && cur && !this.hover && !this.platDrag) {
      const q = R.P(cur.x, cur.y, this.buildH());
      const ok = this.portalHover ? true : M.checkSite(g.city, cur.x, cur.y, this.buildType, this.siteOpt()).ok;
      this.drawNameTag(ctx, R, cur.x, cur.y, this.buildH(), !ok);
      ctx.strokeStyle = ok ? '#1e88e5' : '#d63031'; ctx.lineWidth = 2; ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.arc(q.x, q.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (!ok) { ctx.beginPath(); ctx.moveTo(q.x - 4, q.y - 4); ctx.lineTo(q.x + 4, q.y + 4); ctx.moveTo(q.x + 4, q.y - 4); ctx.lineTo(q.x - 4, q.y + 4); ctx.stroke(); }
      // 步行覆盖半径示意（直线 15 分钟）
      const r = CFG.walk.maxAccessM / CFG.CELL_M;
      ctx.strokeStyle = 'rgba(30,136,229,0.35)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = 0; k <= 48; k++) { const a = k / 48 * Math.PI * 2; const p = R.P(cur.x + Math.cos(a) * r, cur.y + Math.sin(a) * r, 0); if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
      ctx.stroke(); ctx.setLineDash([]);
    }
    // 拆除预览：红色 = 将拆除；绿色虚线 = 轨道直连保留；灰色 = 失去服务的车站；橙色 = 不再换乘
    const mu0 = this.ui.multi;
    if (this.tool === 'demolish' && (this.hover || mu0)) {
      const tg = mu0 ? { kind: 'many', stations: Array.from(mu0.stations), segs: Array.from(mu0.segs) } : this.hover;
      const imp = this.ui.demolishImpact(tg);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (imp) for (const id of imp.removed) if (R.segPx && R.segPx.get(id)) { ctx.strokeStyle = 'rgba(214,48,49,0.7)'; ctx.lineWidth = R.lineWidthPx() + 6; R.strokeArr(ctx, R.segPx.get(id)); }
      for (const sid of mu0 ? tg.stations : (tg.kind === 'station' ? [tg.id] : [])) { const s = net.stations[sid]; if (s) { const q = R.P(s.x, s.y, stationH(R, s)); ctx.strokeStyle = 'rgba(214,48,49,0.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(q.x, q.y, 12, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(q.x - 6, q.y - 6); ctx.lineTo(q.x + 6, q.y + 6); ctx.moveTo(q.x + 6, q.y - 6); ctx.lineTo(q.x - 6, q.y + 6); ctx.stroke(); } }
      if (imp) {
        for (const id of imp.added) {
          const sg = imp.after.segments[id], ln = imp.after.lines[sg.line];
          const pts = M.segGeom(imp.after, sg, g.city).pts;
          const ah = segmentH(R, sg); ctx.beginPath(); pts.forEach(function (p, i) { const q = R.P(p[0], p[1], ah); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
          ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = R.lineWidthPx() + 3; ctx.stroke();
          ctx.strokeStyle = ln ? AX.line(ln) : AX.color('#2e9d57'); ctx.lineWidth = R.lineWidthPx(); ctx.setLineDash([7, 5]); ctx.stroke(); ctx.setLineDash([]);
        }
        const ring = function (sid, col) { const s = imp.after.stations[sid]; if (!s) return; const q = R.P(s.x, s.y, stationH(R, s)); ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(q.x, q.y, 11, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); };
        for (const sid of imp.lost) ring(sid, 'rgba(110,118,130,0.95)');
        for (const sid of imp.lostXfer) ring(sid, 'rgba(232,130,30,0.95)');
      }
    }
    // 框选范围：框内将选中的车站与轨道同时高亮
    if (this.boxSel) {
      const b = this.boxSel, n = b.stations.length + b.segs.length;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(214,48,49,0.55)'; ctx.lineWidth = R.lineWidthPx() + 5;
      for (const id of b.segs) if (R.segPx && R.segPx.get(id)) R.strokeArr(ctx, R.segPx.get(id));
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(214,48,49,0.95)';
      for (const sid of b.stations) { const s = net.stations[sid]; if (!s) continue; const q = R.P(s.x, s.y, stationH(R, s)); ctx.beginPath(); ctx.arc(q.x, q.y, 12, 0, Math.PI * 2); ctx.stroke(); }
      ctx.fillStyle = 'rgba(214,48,49,0.1)'; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); ctx.setLineDash([]);
      if (n) tag(ctx, (b.x0 + b.x1) / 2, Math.max(16, b.y0 - 16), '选中 ' + n + ' 项', 'rgba(214,48,49,0.92)');
    }
    // 多选高亮（拆除工具的多选已在上面按拆除预览标红）
    const mu = this.tool === 'demolish' ? null : this.ui.multi;
    if (mu) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      mu.segs.forEach(function (id) { if (R.segPx && R.segPx.get(id)) { ctx.strokeStyle = 'rgba(30,136,229,0.45)'; ctx.lineWidth = R.lineWidthPx() + 9; R.strokeArr(ctx, R.segPx.get(id)); } });
      mu.stations.forEach(function (sid) {
        const s = net.stations[sid]; if (!s) return;
        const q = R.P(s.x, s.y, stationH(R, s));
        ctx.fillStyle = 'rgba(30,136,229,0.18)'; ctx.strokeStyle = '#1e88e5'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(q.x, q.y, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
    }
    // 延长手柄
    for (const hd of this.extendHandles()) {
      ctx.strokeStyle = hd.color; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(hd.ox, hd.oy); ctx.lineTo(hd.sx, hd.sy); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hd.sx, hd.sy, 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = hd.color; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(hd.sx - 4.5, hd.sy); ctx.lineTo(hd.sx + 4.5, hd.sy); ctx.moveTo(hd.sx, hd.sy - 4.5); ctx.lineTo(hd.sx, hd.sy + 4.5); ctx.lineWidth = 2.2; ctx.stroke();
    }
    // 修改工具控制点（绘线工具中为刚画好的那一段）
    if (this.tool === 'edit' || this.tool === 'line') {
      const handles = this.handles(), labels = [];
      // 先画引线和标注，避免线条或标签盖住可拖动的手柄。
      for (const h of handles) {
        if (h.kind !== 'plat' && h.kind !== 'plen' && !(h.kind === 'ppos' && h.set)) continue;
        ctx.strokeStyle = h.color || '#1e88e5'; ctx.lineWidth = 2; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(h.ox, h.oy); ctx.lineTo(h.sx, h.sy); ctx.stroke(); ctx.setLineDash([]);
        if (h.kind === 'plat') continue;
        const label = h.kind === 'plen' ? h.cars + ' 节' : h.sepM + ' m';
        ctx.font = CM.MAP_TYPE.place;
        const hw = ctx.measureText(label).width / 2 + 16;
        const spots = [[0, -21], [0, 21], [hw, 0], [-hw, 0]];
        for (const [dx, dy] of spots) {
          const x = h.sx + dx, y = h.sy + dy;
          if (handles.some(o => Math.abs(o.sx - x) < hw && Math.abs(o.sy - y) < 20)) continue;
          if (labels.some(o => Math.abs(o.x - x) < hw + o.hw - 14 && Math.abs(o.y - y) < 24)) continue;
          labels.push({ x, y, hw, label });
          break;
        }
      }
      for (const o of labels) tag(ctx, o.x, o.y, o.label, 'rgba(40,60,90,0.82)');
      for (const h of handles) {
        if (h.kind === 'plat') {
          ctx.strokeStyle = h.color; ctx.lineWidth = 2;
          ctx.fillStyle = h.set ? h.color : '#fff'; ctx.beginPath(); ctx.arc(h.sx, h.sy, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = h.set ? '#fff' : h.color; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(h.sx, h.sy, 3.6, -Math.PI * 0.9, Math.PI * 0.4); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(h.sx + 3.6 * Math.cos(Math.PI * 0.4) - 2.2, h.sy + 3.6 * Math.sin(Math.PI * 0.4)); ctx.lineTo(h.sx + 3.6 * Math.cos(Math.PI * 0.4), h.sy + 3.6 * Math.sin(Math.PI * 0.4)); ctx.lineTo(h.sx + 3.6 * Math.cos(Math.PI * 0.4), h.sy + 3.6 * Math.sin(Math.PI * 0.4) - 2.2); ctx.stroke();
          continue;
        }
        if (h.kind === 'ppos') {   // 站台位置手柄（v4.1）：线路色菱形；挪开后从车站连一条虚线，旁边写距离
          ctx.strokeStyle = h.color; ctx.lineWidth = 2;
          ctx.fillStyle = h.set ? h.color : '#fff'; ctx.beginPath(); ctx.moveTo(h.sx, h.sy - 7); ctx.lineTo(h.sx + 7, h.sy); ctx.lineTo(h.sx, h.sy + 7); ctx.lineTo(h.sx - 7, h.sy); ctx.closePath(); ctx.fill(); ctx.stroke();
          continue;
        }
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1e88e5'; ctx.lineWidth = 2;
        ctx.beginPath();
        if (h.kind === 'plen') ctx.rect(h.sx - 6, h.sy - 6, 12, 12);
        else if (h.kind === 'mid') { ctx.moveTo(h.sx, h.sy - 6); ctx.lineTo(h.sx + 6, h.sy); ctx.lineTo(h.sx, h.sy + 6); ctx.lineTo(h.sx - 6, h.sy); ctx.closePath(); }
        else if (h.kind === 'bend') ctx.arc(h.sx, h.sy, 6, 0, Math.PI * 2);
        else continue;
        ctx.fill(); ctx.stroke();
      }
      // 圆弧线形：在弯道上标出半径（v2.6.1），拖动时由实时线形显示最小半径
      if (!this.drag) {
        const sel = this.ui.selection, ids = [];
        if (this.tool === 'line' && this.lastSeg) ids.push(this.lastSeg);
        else if (sel && sel.kind === 'seg') ids.push(sel.id);
        else if (sel && sel.kind === 'station') for (const id in net.segments) { const s = net.segments[id]; if (s.a === sel.id || s.b === sel.id) ids.push(id); }
        for (const id of ids) {
          const s = net.segments[id]; if (!s || s.curve !== 'arc') continue;
          const gm = M.segGeom(net, s, g.city), minR = M.minRadius(net.lines[s.line]), hh = segmentH(R, s);
          for (const a of gm.arcs || []) { const rm = a.r * CFG.CELL_M; if (rm > 5000) continue; const q = R.P(a.x, a.y, hh); tag(ctx, q.x, q.y - 16, 'R ' + (Math.round(rm / 10) * 10), rm < minR ? 'rgba(214,48,49,0.92)' : 'rgba(40,60,90,0.82)'); }
        }
      }
    }
    // 拖动控制点或车站时：实时画出松手后的最终线形（与建设检查同一套几何），弯道过急的部分标红，并在最急处标出半径
    if (this.drag && g.draft && this.drag.kind !== 'plat' && this.drag.kind !== 'plen') this.drawLiveCurve(ctx, R, net);
    // 冲突：高亮涉及的轨道/车站，并在准确位置放置编号图钉（与面板列表编号一致）
    if (g.draft) {
      const ev = g.draftEval();
      if (ev && ev.conflicts.length) {
        const hov = this.ui.hoverConflict;
        const pulse = 0.5 + 0.5 * Math.sin(R.time * 5);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const c of ev.conflicts) {
          const on = hov === c.n, gd = this.guideFor(c);
          if (c.kind === 'seg' && R.segPx && R.segPx.get(c.ref)) {
            ctx.strokeStyle = 'rgba(214,48,49,' + (gd && gd.stretch && gd.stretch.length ? (on ? 0.25 : 0.14) : (on ? 0.55 : 0.28 + 0.12 * pulse)) + ')';
            ctx.lineWidth = R.lineWidthPx() + (on ? 12 : 8);
            R.strokeArr(ctx, R.segPx.get(c.ref));
          }
          // 具体出问题的那一段（v2.3）：加粗、闪动的红色；建议的移动方向与距离；弯道的当前 / 所需转弯圆
          if (gd) this.drawGuide(ctx, R, c, gd, on || ev.conflicts.length <= 2, pulse);
          if (c.kind === 'station' && net.stations[c.ref]) {
            const s = net.stations[c.ref], q = R.P(s.x, s.y, stationH(R, s));
            ctx.strokeStyle = 'rgba(214,48,49,0.85)'; ctx.lineWidth = on ? 4 : 2.5;
            ctx.beginPath(); ctx.arc(q.x, q.y, 11 + pulse * 3, 0, Math.PI * 2); ctx.stroke();
          }
        }
        for (const c of ev.conflicts) {
          const q = R.P(c.x, c.y, this.conflictH(c)), on = hov === c.n;
          const s = on ? 1.25 : 1, r = 10 * s;
          const tipY = q.y, cy = tipY - 16 * s;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
          ctx.fillStyle = '#e03131';
          ctx.beginPath(); ctx.moveTo(q.x, tipY); ctx.lineTo(q.x - r * 0.62, cy + r * 0.5); ctx.arc(q.x, cy, r, Math.PI * 0.82, Math.PI * 0.18, false); ctx.closePath(); ctx.fill();
          ctx.restore();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q.x, cy, r, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.font = '700 ' + Math.round(11 * s) + 'px ' + CM.MAP_TYPE.font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(c.n), q.x, cy + 0.5);
          ctx.fillStyle = 'rgba(224,49,49,' + (0.25 + 0.25 * pulse) + ')'; ctx.beginPath(); ctx.ellipse(q.x, tipY, 6 + pulse * 4, 3 + pulse * 2, 0, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  };
})(window.CM);
