'use strict';
// 考古文物模型（v3.0 玩家建议：发现的文物要有模型能直观看到）：按发现种类程序化生成一件文物，放在展台的玻璃罩里，
// 「考古快讯」卡片里慢慢转动、可以拖动旋转；城市特色页的发现列表用同一个渲染器生成缩略图，点开再转动查看。
// 造型与配色只由种类和发现编号决定（同一件文物每次看到的样子一样），不读城市。WebGL 不可用时退回插画
(function (CM) {
  const A = {};
  CM.Artifact = A;
  const T3 = function () { return window.THREE; };
  // 稳定随机数（发现编号 → 0..1 序列）
  const rng = function (seed) { let s = parseInt(CM.U.fnv(String(seed)), 16) >>> 0 || 1; return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
  const pick = function (r, arr) { return arr[Math.floor(r() * arr.length) % arr.length]; };
  const mat = function (c, rough, metal) { const T = T3(); return new T.MeshStandardMaterial({ color: c, roughness: rough == null ? 0.8 : rough, metalness: metal || 0, flatShading: false }); };
  const lathe = function (prof, seg) { const T = T3(); return new T.LatheGeometry(prof.map(function (p) { return new T.Vector2(p[0], p[1]); }), seg || 40); };
  const mesh = function (geo, m, x, y, z) { const T = T3(), o = new T.Mesh(geo, m); o.position.set(x || 0, y || 0, z || 0); o.castShadow = true; return o; };
  // 种类 → 造型（高约 1，底面在 y = 0）
  const BUILD = {
    // 陶罐与散落的钱币
    '陶器与钱币窖藏': function (r, G) {
      const T = T3(), clay = pick(r, [0xb5653a, 0xa65a33, 0x8fb3a0, 0x9a7b5a]), w = 0.9 + r() * 0.25;
      const prof = [[0, 0], [0.18 * w, 0], [0.22 * w, 0.04], [0.36 * w, 0.28], [0.4 * w, 0.46], [0.34 * w, 0.66], [0.18 * w, 0.8], [0.15 * w, 0.86], [0.19 * w, 0.92], [0.17 * w, 0.95], [0.12 * w, 0.9], [0, 0.88]];
      const jar = mesh(lathe(prof), mat(clay, 0.85)); G.add(jar);
      if (r() < 0.6) { const band = mesh(new T.TorusGeometry(0.395 * w, 0.012, 8, 48), mat(0x3a2a20, 0.9), 0, 0.46, 0); band.rotation.x = Math.PI / 2; G.add(band); }
      const coin = mat(0x6f8f5a, 0.55, 0.6), n = 5 + Math.floor(r() * 5);
      for (let i = 0; i < n; i++) { const a = r() * Math.PI * 2, d = 0.42 + r() * 0.22, c = mesh(new T.CylinderGeometry(0.075, 0.075, 0.014, 20), coin, Math.cos(a) * d, 0.007 + (i % 3) * 0.012, Math.sin(a) * d); c.rotation.set((r() - 0.5) * 0.4, r() * 3, (r() - 0.5) * 0.4); G.add(c); }
    },
    // 墓葬：带盖的陶罐、玉璧与铜镜
    '古代墓葬': function (r, G) {
      const T = T3();
      const prof = [[0, 0], [0.16, 0], [0.26, 0.12], [0.3, 0.32], [0.27, 0.52], [0.2, 0.6], [0.21, 0.63], [0, 0.63]];
      const urn = mesh(lathe(prof), mat(pick(r, [0x8a8f86, 0xb7a58a, 0x6e7f73]), 0.7), -0.18, 0, 0); G.add(urn);
      const lid = mesh(lathe([[0, 0.63], [0.22, 0.63], [0.16, 0.7], [0.05, 0.74], [0.06, 0.8], [0, 0.82]]), mat(0x6f6a60, 0.75), -0.18, 0, 0); G.add(lid);
      const bi = mesh(new T.TorusGeometry(0.15, 0.075, 12, 40), mat(pick(r, [0x7fb69a, 0x9cc2a2, 0xc9d3b0]), 0.35, 0.05), 0.3, 0.03, 0.12); bi.scale.set(1, 1, 0.3); bi.rotation.x = Math.PI / 2; G.add(bi);
      const mirror = mesh(new T.CylinderGeometry(0.13, 0.13, 0.018, 36), mat(0x7d8b62, 0.45, 0.7), 0.26, 0.18, -0.16); mirror.rotation.set(-1.1, 0.3, 0); G.add(mirror);
      G.add(mesh(new T.CylinderGeometry(0.035, 0.035, 0.03, 16), mat(0x5d6b45, 0.5, 0.7), 0.26 + 0.0, 0.2, -0.15));
    },
    // 建筑基址：柱础、残柱与瓦当
    '古代建筑基址': function (r, G) {
      const T = T3(), stone = mat(pick(r, [0xc9bfae, 0xb9b2a4, 0xd4c7ae]), 0.95);
      G.add(mesh(new T.BoxGeometry(0.7, 0.14, 0.7), stone, 0, 0.07, 0));
      G.add(mesh(lathe([[0, 0.14], [0.3, 0.14], [0.32, 0.17], [0.27, 0.24], [0.22, 0.26], [0, 0.26]], 36), stone));
      const col = mesh(new T.CylinderGeometry(0.17, 0.19, 0.42 + r() * 0.2, 28), mat(pick(r, [0x8a3b2e, 0x9b5d3a, 0xc2b49a]), 0.9), 0, 0.26 + 0.25, 0); G.add(col);
      const tile = mesh(new T.CylinderGeometry(0.14, 0.14, 0.05, 28), mat(0x6f6f6a, 0.9), 0.42, 0.16, 0.3); tile.rotation.set(-0.9, 0.4, 0); G.add(tile);
      const rim = mesh(new T.TorusGeometry(0.11, 0.015, 6, 28), mat(0x55554f, 0.9), 0.42, 0.18, 0.32); rim.rotation.set(-0.9 + Math.PI / 2, 0.4, 0); G.add(rim);
    },
    // 水渠：两节套接的陶水管与石砌槽
    '古代水渠遗迹': function (r, G) {
      const T = T3(), clay = mat(pick(r, [0xa9643c, 0xb87a4a, 0x9c5a38]), 0.85);
      const pipe = function (x, z, rot) { const g = new T.Group(); const p = mesh(lathe([[0.1, 0], [0.13, 0], [0.12, 0.4], [0.15, 0.42], [0.15, 0.5], [0.12, 0.5], [0.09, 0.42], [0.08, 0]], 28), clay); p.material.side = T.DoubleSide; g.add(p); g.rotation.z = Math.PI / 2; g.rotation.y = rot; g.position.set(x, 0.14, z); return g; };
      G.add(pipe(-0.3, 0.05, 0.1)); G.add(pipe(0.12, 0.08, 0.1));
      const st = mat(0xa8a092, 0.95);
      G.add(mesh(new T.BoxGeometry(0.9, 0.08, 0.32), st, 0, 0.04, -0.32)); G.add(mesh(new T.BoxGeometry(0.9, 0.16, 0.06), st, 0, 0.12, -0.46)); G.add(mesh(new T.BoxGeometry(0.9, 0.16, 0.06), st, 0, 0.12, -0.18));
    },
    // 城墙与城门：错缝叠放的城砖，其中一块带铭文
    '城墙与城门基础': function (r, G) {
      const T = T3(), grey = pick(r, [0x9a958c, 0x8c8a84, 0xa39a8a]), m1 = mat(grey, 0.95), m2 = mat(0x7a756c, 0.95);
      const L = 0.42, Hh = 0.11, D = 0.2;
      for (let row = 0; row < 5; row++) for (let i = 0; i < 2; i++) {
        const off = row % 2 ? L / 2 : 0, x = -0.21 + i * (L + 0.01) - off + (r() - 0.5) * 0.02;
        if (row === 4 && i === 1) continue;
        G.add(mesh(new T.BoxGeometry(L, Hh, D), (row + i) % 3 ? m1 : m2, x, Hh / 2 + row * (Hh + 0.008), (r() - 0.5) * 0.02));
      }
      const ins = mesh(new T.BoxGeometry(L, Hh, D), mat(0x6b665e, 0.9), 0.35, Hh / 2, 0.36); ins.rotation.y = 0.5; G.add(ins);
      for (let k = 0; k < 3; k++) G.add(mesh(new T.BoxGeometry(0.05, 0.012, 0.012), mat(0x3d3a35, 0.9), 0.35 + Math.cos(0.5) * (k - 1) * 0.09, Hh + 0.004, 0.36 - Math.sin(0.5) * (k - 1) * 0.09 + 0.0));
    },
    // 石刻与雕像残件：残缺的头像与刻字石块
    '石刻与雕像残件': function (r, G) {
      const T = T3(), stone = mat(pick(r, [0xd8d0c0, 0xcbbfa8, 0xb8b3a8]), 0.9);
      G.add(mesh(new T.BoxGeometry(0.42, 0.14, 0.36), mat(0x7b746a, 0.95), 0, 0.07, 0));
      const neck = mesh(new T.CylinderGeometry(0.09, 0.12, 0.16, 20), stone, 0, 0.22, 0); G.add(neck);
      const head = mesh(new T.SphereGeometry(0.2, 28, 22), stone, 0, 0.48, 0); head.scale.set(0.82, 1.05, 0.9); G.add(head);
      const nose = mesh(new T.BoxGeometry(0.05, 0.08, 0.07), stone, 0, 0.47, 0.18); nose.rotation.x = -0.2; G.add(nose);
      if (r() < 0.7) { const hair = mesh(new T.SphereGeometry(0.205, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.2), mat(0xa79f8f, 0.95), 0, 0.5, -0.01); hair.scale.set(0.84, 0.9, 0.92); G.add(hair); }
      for (const sx of [-1, 1]) { const ear = mesh(new T.SphereGeometry(0.045, 12, 10), stone, sx * 0.165, 0.47, 0); ear.scale.set(0.5, 1, 0.8); G.add(ear); }
      const slab = mesh(new T.BoxGeometry(0.34, 0.24, 0.08), stone, 0.42, 0.12, 0.18); slab.rotation.y = -0.6; G.add(slab);
      for (let k = 0; k < 3; k++) { const l = mesh(new T.BoxGeometry(0.22, 0.015, 0.01), mat(0x5a554d, 0.9), 0.42 + Math.sin(0.6) * 0.045, 0.18 - k * 0.05, 0.18 + Math.cos(0.6) * 0.045); l.rotation.y = -0.6; G.add(l); }
    },
  };
  A.kinds = Object.keys(BUILD);
  // 展台场景：深色石台、玻璃罩、柔和的顶光与轮廓光
  const sceneFor = function (kind, seed) {
    const T = T3(), sc = new T.Scene(), r = rng(seed + ':' + kind), G = new T.Group();
    (BUILD[kind] || BUILD['陶器与钱币窖藏'])(r, G);
    const box = new T.Box3().setFromObject(G), size = box.getSize(new T.Vector3()), c = box.getCenter(new T.Vector3()), k = 1 / Math.max(size.x, size.y * 0.95, size.z, 0.6);
    G.position.set(-c.x * k, 0.12, -c.z * k); G.scale.setScalar(k);
    const turn = new T.Group(); turn.add(G);
    const plinth = new T.Mesh(new T.CylinderGeometry(0.78, 0.82, 0.12, 48), new T.MeshStandardMaterial({ color: 0x3a3631, roughness: 0.6 })); plinth.position.y = 0.06; turn.add(plinth);
    const glass = new T.Mesh(new T.CylinderGeometry(0.76, 0.76, 1.25, 48, 1, true), new T.MeshStandardMaterial({ color: 0xcfe6ff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.1, side: T.DoubleSide, depthWrite: false })); glass.position.y = 0.12 + 0.625; turn.add(glass);
    sc.add(turn);
    sc.add(new T.HemisphereLight(0xfff6e8, 0x40382e, 0.9));
    const key = new T.DirectionalLight(0xffffff, 1.6); key.position.set(1.6, 2.6, 1.8); sc.add(key);
    const rim = new T.DirectionalLight(0xbcd4ff, 0.7); rim.position.set(-2, 1.2, -1.6); sc.add(rim);
    const cam = new T.PerspectiveCamera(32, 1, 0.1, 20); cam.position.set(0, 1.1, 2.45); cam.lookAt(0, 0.52, 0);
    return { sc: sc, cam: cam, turn: turn };
  };
  const dispose = function (sc) { sc.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); };
  A.ok = function () { if (A._ok != null) return A._ok; try { const c = document.createElement('canvas'); A._ok = !!(T3() && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { A._ok = false; } return A._ok; };
  // 缩略图：共用一个离屏渲染器，按种类与编号缓存
  const thumbs = new Map(); let shared = null;
  A.thumb = function (kind, seed, px) {
    if (!A.ok()) return null;
    const key = kind + '|' + seed + '|' + (px || 120); if (thumbs.has(key)) return thumbs.get(key);
    try {
      const T = T3(), n = px || 120;
      if (!shared) { shared = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); shared.setPixelRatio(1); }
      shared.setSize(n * 2, n * 2, false);
      const S = sceneFor(kind, seed); S.turn.rotation.y = 0.6; S.cam.aspect = 1; S.cam.updateProjectionMatrix();
      shared.setClearColor(0x000000, 0); shared.render(S.sc, S.cam);
      const url = shared.domElement.toDataURL('image/png'); dispose(S.sc);
      thumbs.set(key, url); return url;
    } catch (e) { console.error(e); A._ok = false; return null; }
  };
  // 可转动的展示：自己的画布，慢慢旋转，拖动改变角度；画布离开页面后自动停止并释放
  A.mount = function (host, kind, seed) {
    if (!A.ok()) return false;
    let cv, ren, S;
    try {
      const T = T3(); cv = document.createElement('canvas'); cv.className = 'art3d';
      ren = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true }); ren.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); ren.setClearColor(0x000000, 0);
      S = sceneFor(kind, seed);
      let ang = 0.6, drag = null, moved = false, last = performance.now(), dead = false;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      cv.addEventListener('pointerdown', function (e) { moved = false; drag = { x: e.clientX, a: ang }; cv.setPointerCapture(e.pointerId); e.stopPropagation(); });
      cv.addEventListener('pointermove', function (e) {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 4) moved = true;
        ang = drag.a + dx * 0.012;
      });
      cv.addEventListener('click', function (e) { if (moved) e.stopPropagation(); });
      cv.addEventListener('lostpointercapture', function () { drag = null; });
      const frame = function (now) {
        if (dead) return;
        if (!cv.isConnected) { dead = true; dispose(S.sc); ren.dispose(); ren.forceContextLoss?.(); return; }
        const w = cv.clientWidth || 160, hh = cv.clientHeight || 120;
        const resize = cv.width !== Math.floor(w * ren.getPixelRatio()) || cv.height !== Math.floor(hh * ren.getPixelRatio());
        if (resize) { ren.setSize(w, hh, false); S.cam.aspect = w / hh; S.cam.updateProjectionMatrix(); }
        if (!drag && !reduce) ang += (now - last) / 1000 * 0.5;
        last = now;
        if (resize || S.turn.rotation.y !== ang) { S.turn.rotation.y = ang; ren.render(S.sc, S.cam); }
        requestAnimationFrame(frame);
      };
      host.appendChild(cv);
      requestAnimationFrame(frame);
      return true;
    } catch (e) {
      if (cv && cv.parentNode === host) cv.remove();
      if (S) dispose(S.sc);
      if (ren) ren.dispose();
      console.error(e);
      return false;
    }
  };
})(window.CM);
