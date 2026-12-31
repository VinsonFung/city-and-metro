'use strict';
// 三维视图：Three.js（WebGL 2）渲染真正的三维城市——地面（沿用 2D 地面分块作纹理，按与相机的距离分级）、
// 建筑、树木、山体、地标 / 大桥 / 车站机场模型与夜景灯光；分析图层的位图铺在地面上。
// 地铁线路及交通模型参与深度测试；车站标记、标注与建设工具沿用上层画布，
// 规划界面、拾取与建设逻辑完全不变。WebGL 2 故障先回到平面视图，平面视图也无法绘制才暂停。
// 资源按预算分帧生成、按最近使用淘汰并显式释放（geometry / texture dispose），换图、换主题、上下文恢复时整体重建，长时间运行不累积。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const LEVELS = [8, 16, 32, 64, 128, 256], CHUNK_PX = 512, BCH = 16, FOV = 35;
  const MAX_TILES = 110, MAX_CHUNKS = 220, MAX_MODELS = 160, MAX_UPLOADS = 4;
  const HEIGHT_SCALE = 0.5;   // 抵消几何生成器的两倍高度单位，使模型、线路与交通投影一致。
  function reducedMotion() { return !!(CM.Settings && CM.Settings.reducedMotion()); }
  // 经典地图沿用主菜单广州背景的西北光向与日夜色温。
  const SUN = [-0.53, 1, -0.4].map(v => v / Math.hypot(0.53, 1, 0.4));
  // 立面着色器片段（注入 Lambert 材质）：fac = (沿墙米数, 离地米数, 风格 + 种子)，窗格尺寸与 render.js 的 FAC_CELL 一致。
  // 风格：1 砖石 / 传统低层（方窗）、2 板楼（每层通长窗带）、3 面砖塔楼（竖向玻璃条）、4 玻璃幕墙（细竖梃与横档）、5 奥斯曼式（高窗）；
  // 风格 +8 为商业楼（底层为通透的店面）。窗格边缘按像素抗锯齿，小于约 2–4 像素时平滑淡成均匀色调（不闪烁、不出摩尔纹）。
  // 分析图层按 uTerr 压平山体（fac.z = -1）及山上树木（-2），fac.x 记录原始地形高度。
  function FACADE(sh) {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 fac;\nvarying vec3 vFac;\nuniform float uTerr;\nuniform vec2 uEvSize;\nvarying vec2 vEvUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFac = fac;\nif (fac.z < -0.5) transformed.y -= fac.x * (1.0 - uTerr);')
      // 事件遮罩（v3.7，eventfx.js）的纹理坐标：世界 xz 即格坐标
      .replace('#include <project_vertex>', 'vec4 evP = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nevP = instanceMatrix * evP;\n#endif\nvEvUv = (modelMatrix * evP).xz / uEvSize;\n#include <project_vertex>');
    sh.fragmentShader = sh.fragmentShader
      // 山体面（fac.z = -1）按平地受光，不出现坡向明暗反差（v3.1 玩家反馈）；树与建筑照常
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (vFac.z < -0.5 && vFac.z > -1.5) normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);')
      .replace('#include <common>', [
        '#include <common>', 'uniform float uNight;', 'varying vec3 vFac;', 'uniform sampler2D uEvTex;', 'uniform float uEvOn;', 'varying vec2 vEvUv;',
        'float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float fBox(float x, float a, float b, float w) { return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0); }'].join('\n'))
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        // 插值后的种子必须量化回写入的离散值，否则微小浮点误差经哈希放大会让同一扇窗出现噪点。
        'float fSt = floor(vFac.z + 0.01), fSeed = floor((vFac.z - fSt)*256.0+0.5)/256.0, fCom = step(7.5, fSt), fWin = 0.0, fDet = 0.0, fLitP = 0.0, fAvg = 0.0, fShop = 0.0; vec2 fId = vec2(0.0);',
        'fSt -= 8.0 * fCom;',
        'if (fSt > 0.5) {',
        '  vec2 cell = fSt > 3.5 && fSt < 4.5 ? vec2(8.0, 6.4) : fSt > 1.5 && fSt < 2.5 ? vec2(12.0, 5.6) : fSt > 4.5 ? vec2(10.0, 6.4) : vec2(11.0, 6.4);',
        '  vec2 g = vFac.xy / cell, f = fract(g), fw = max(fwidth(g), vec2(1e-4)); fId = floor(g);',
        '  fDet = 1.0 - smoothstep(0.25, 0.5, fSt > 1.5 && fSt < 2.5 ? fw.y : fSt > 2.5 && fSt < 3.5 ? fw.x : max(fw.x, fw.y));',
        '  if (fSt < 1.5) { fWin = fBox(f.x, 0.26, 0.74, fw.x) * fBox(f.y, 0.24, 0.76, fw.y); fAvg = 0.25; fLitP = 0.45; }',
        '  else if (fSt < 2.5) { fWin = fBox(f.y, 0.3, 0.74, fw.y) * fBox(f.x, 0.05, 1.2, fw.x); fAvg = 0.42; fLitP = 0.55; }',
        '  else if (fSt < 3.5) { fWin = fBox(f.x, 0.34, 0.66, fw.x) * fBox(f.y, 0.1, 1.2, fw.y); fAvg = 0.29; fLitP = 0.58; }',
        '  else if (fSt < 4.5) { fWin = fBox(f.x, 0.07, 1.2, fw.x) * fBox(f.y, 0.1, 1.2, fw.y); fAvg = 0.84; fLitP = 0.68; }',
        '  else { fWin = fBox(f.x, 0.3, 0.7, fw.x) * fBox(f.y, 0.14, 0.84, fw.y); fAvg = 0.25; fLitP = 0.34; }',
        '  if (fCom > 0.5 && vFac.y < cell.y) { fShop = 1.0; fWin = fBox(f.x, 0.06, 0.94, fw.x) * fBox(f.y, 0.1, 0.72, fw.y); fAvg = 0.55; fLitP = 0.85; }',
        '  float w = mix(fAvg, fWin, fDet);',
        // 玻璃幕墙：浅色竖梃与横档、略带天光的蓝色玻璃，各楼色调略有差异；其余风格的窗为略深的蓝灰色
        '  if (fSt > 3.5 && fSt < 4.5 && fShop < 0.5) diffuseColor.rgb *= mix(vec3(1.02), uNight > 0.5 ? vec3(0.82, 0.86, 0.9) : vec3(0.94, 0.965, 0.985), w) * (0.97 + 0.06 * fSeed);',
        '  else diffuseColor.rgb *= mix(vec3(1.0), uNight > 0.5 ? vec3(0.5, 0.56, 0.68) : vec3(0.7, 0.77, 0.88), w * 0.8);',
        // 墙根（v3.3）：离地约 6 m 内略暗（最多一成），楼与地面的交界多一层过渡
        '  diffuseColor.rgb *= mix(0.9, 1.0, smoothstep(0.0, 6.0, vFac.y));',
        '}',
        // 事件（v3.7）：受灾、战争破坏范围内的楼宇（山火连同树木与山坡）偏灰褐，随重建淡去
        'vec4 fEv = vec4(0.0);',
        'if (uEvOn > 0.5 && vEvUv.x > 0.0 && vEvUv.y > 0.0 && vEvUv.x < 1.0 && vEvUv.y < 1.0) fEv = texture2D(uEvTex, vEvUv);',
        // 只去饱和、略偏暖灰，不压暗（v3.7 用户反馈：深色太重影响观感）
        'if (fEv.b > 0.004) { float fGl = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(fGl) * vec3(0.96, 0.93, 0.9), fEv.b * 0.75); }'].join('\n'))
      .replace('#include <emissivemap_fragment>', [
        '#include <emissivemap_fragment>',
        // 夜景：每扇窗按种子随机亮灯（住宅多为暖光、写字楼约一半冷白光，亮度各不相同），店面大多亮着；远处淡成均匀的微光
        'if (fSt > 0.5 && uNight > 0.5) {',
        '  vec2 lightGroup=floor(fId*0.5);float on = step(fHash(lightGroup + vec2(fSeed * 113.0, fSeed * 71.0 + fShop * 17.0)), fLitP) * fWin;',
        '  float cool = step(fSt > 3.5 && fSt < 4.5 ? 0.6 : 0.9, fHash(vec2(floor(fId.y*0.3),fSeed * 37.0)));',
        '  vec3 wc = mix(vec3(1.0, 0.79, 0.52), vec3(0.84, 0.92, 1.0), cool) * (0.85 + 0.2 * fHash(lightGroup + fSeed));',
        '  if (fShop > 0.5) wc = vec3(1.05, 0.9, 0.66);',
        '  totalEmissiveRadiance += wc * on * fDet * 0.72 + vec3(0.9, 0.8, 0.64) * (1.0 - fDet) * fLitP * fAvg * 0.34;',
        '}',
        // 停电、灯火管制（v3.7）：范围内的窗户不亮灯
        'totalEmissiveRadiance *= 1.0 - fEv.a;'].join('\n'));
  }

  // 触屏沿用原交通模型的采样档位。高密度屏在普通档按原像素密度绘制，
  // 高画质和低密度屏在设备内存允许时请求原生多重采样，避免全屏后处理。
  function useSamples() {
    if (!window.matchMedia('(pointer: coarse)').matches) return true;
    const quality = CM.Settings.get('gfx');
    return !CM.frameBudget?.small && quality !== 'eco' &&
      (quality === 'high' || window.devicePixelRatio < 1.5);
  }
  function View3D(R, restoredCanvas) {
    const THREE = window.THREE;
    this.ok = false; this.lost = false; this.R = R;
    if (!THREE) return;
    this.T = THREE;
    const cv = restoredCanvas || document.createElement('canvas');
    if (!restoredCanvas) {
      cv.id = 'map3d'; cv.setAttribute('aria-hidden', 'true');
      R.cv.parentNode.insertBefore(cv, R.cv);
    }
    this.cv = cv;
    let r;
    this.samplesRequested = useSamples();
    try { r = new THREE.WebGLRenderer({ canvas: cv, antialias: this.samplesRequested, alpha: false, powerPreference: 'high-performance', stencil: true }); }
    catch (e) { console.warn('三维视图不可用（WebGL 2）：', e && e.message); cv.remove(); return; }
    const gl = r.getContext();
    if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) { r.dispose(); cv.remove(); return; }
    THREE.ColorManagement.enabled = false;   // 颜色按画布原样显示（与 2D 地图同色），不做线性空间换算
    r.debug.checkShaderErrors = false;       // 发行版不逐个读取着色器日志（读取会强制同步等待编译，切换视图时造成长帧）
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.sortObjects = true;
    this.maxSide = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    // 统计完整一帧，包含主场景及地下场景。
    r.info.autoReset = false;
    this.r = r; this.aniso = Math.min(8, r.capabilities.getMaxAnisotropy());
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 2000); this.camera.rotation.order = 'YXZ';
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xb8c2cc, 0.8); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 0.95); this.sun.position.set(0.62, 1, 0.3); this.scene.add(this.sun);
    this.fog = new THREE.Fog(0xeaf1f7, 100, 400); this.scene.fog = this.fog;
    // 柔和阴影（像 2D 那样淡淡的一层）：阳光投影，地面上只有一张透明的「阴影接收面」（ShadowMaterial），
    // 经典模式只在地面接收阴影，写实模式楼体也接收邻楼投影；阴影范围随相机移动，只覆盖视野附近
    // 阴影贴图只在镜头、分块或模型变化时重画（静止画面不重复计算）
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.01;
    this.sunTarget = new THREE.Object3D(); this.scene.add(this.sunTarget); this.sun.target = this.sunTarget;
    this.geoVer = 0; this.shKey = ''; this.shU = { value: new THREE.Vector3(0, 0, 1) };
    this.gGround = new THREE.Group(); this.gOver = new THREE.Group(); this.gBld = new THREE.Group(); this.gModel = new THREE.Group(); this.gNight = new THREE.Group();
    this.gBld.add(this.gModel); this.gBld.add(this.gNight);
    this.scene.add(this.gGround, this.gOver, this.gBld);
    this.gTracks = new THREE.Group(); this.scene.add(this.gTracks);
    // 共享材质
    this.matBld = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });   // 双面：录制的模型面朝向不一
    // 建筑立面：按年代风格在立面上画出窗格（白天略深的玻璃、夜里随机亮起的暖色窗光），远处自动淡成均匀色调，不增加任何三角形
    this.uNight = { value: 0 }; this.uTerr = { value: 1 };
    // 事件遮罩（v3.7，eventfx.js）：按格的 RGBA 贴图，立面着色器取 B（楼宇变灰）与 A（窗灯熄灭）；没有事件时 uEvOn 为 0，不采样
    this.uEvBlank = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat); this.uEvBlank.needsUpdate = true;
    this.uEv = { tex: { value: this.uEvBlank }, on: { value: 0 }, size: { value: new THREE.Vector2(1, 1) } };
    this.matFac = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    this.matFac.onBeforeCompile = (sh) => { sh.uniforms.uNight = this.uNight; sh.uniforms.uTerr = this.uTerr; sh.uniforms.uEvTex = this.uEv.tex; sh.uniforms.uEvOn = this.uEv.on; sh.uniforms.uEvSize = this.uEv.size; FACADE(sh); };
    this.matFac.customProgramCacheKey = function () { return 'cm-facade-11'; };
    // 阴影深度：建筑照常投影；山体（fac.z = -1）与山上的树（-2）不投影（v3.1 玩家反馈：山体在地面上投下大片阴影）。
    // 这些面的顶点挪到同一点，三角形退化后不进阴影贴图
    this.matFacDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    this.matFacDepth.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 fac;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (fac.z < -0.5) transformed = vec3(0.0, -1.0e5, 0.0);');
    };
    this.matFacDepth.customProgramCacheKey = function () { return 'cm-facade-depth-3'; };
    // 水面遮罩已有明确的几何高度；斜率深度偏移会把它推到轨面前方。
    this.matUnlit = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.matWin = new THREE.MeshBasicMaterial({ color: 0xb8b8b8, vertexColors: true, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.sight = new CM.RailView.Sight(THREE);
    for (const m of [this.matBld, this.matFac, this.matWin, this.matUnlit]) this.sight.patch(m);
    this.matGlowLine = new THREE.LineBasicMaterial({ color: 0xb8b8b8, vertexColors: true, transparent: true, blending: THREE.NormalBlending, depthWrite: false, fog: false });
    this.matGlowMesh = new THREE.MeshBasicMaterial({ color: 0xb8b8b8, vertexColors: true, transparent: true, blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.matLine = new THREE.LineBasicMaterial({ vertexColors: true });
    this.dotTex = this.makeDotTexture();
    this.matGlowPts = new THREE.PointsMaterial({ size: 1, color: 0xb8b8b8, vertexColors: true, map: this.dotTex, transparent: true, blending: THREE.NormalBlending, depthWrite: false, sizeAttenuation: true, fog: false });
    // 单位方块（x、z 0..1，按需缩放）；纹理不翻转（flipY = false），v = 0 对应图像第一行（北）
    this.groundGeo = new THREE.BufferGeometry();
    this.groundGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]), 3));
    this.groundGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    this.groundGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));   // 阴影接收面的法线偏移要用
    this.groundGeo.setIndex([0, 1, 2, 0, 2, 3]); this.groundGeo.computeBoundingSphere();
    // 地面阴影：透明的接收面，阴影色偏蓝灰；离阴影范围边缘越近越淡（不出现一条硬边界）
    this.shadowMat = new THREE.ShadowMaterial({ color: 0x2c4466, opacity: 0.2, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 });
    this.shadowMat.onBeforeCompile = (sh) => {
      sh.uniforms.uShC = this.shU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vShW;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvShW = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uShC;\nvarying vec2 vShW;')
        .replace('#include <tonemapping_fragment>', 'gl_FragColor.a *= 1.0 - smoothstep(0.6, 0.92, length(vShW - uShC.xy) / uShC.z);\n#include <tonemapping_fragment>');
    };
    this.shadowMat.customProgramCacheKey = function () { return 'cm-shadow-1'; };
    this.shadowCatcher = new THREE.Mesh(this.groundGeo, this.shadowMat); this.shadowCatcher.receiveShadow = true; this.shadowCatcher.renderOrder = 0;
    this.shadowCatcher.frustumCulled = false; this.shadowCatcher.position.y = 0.0015; this.shadowCatcher.visible = false;
    this.gGround.add(this.shadowCatcher);
    // 状态
    this.tiles = new Map(); this.texOf = new Map(); this.chunks = new Map(); this.models = new Map(); this.overlays = new Map();
    this.pv = new THREE.Matrix4(); this.pvi = new THREE.Matrix4(); this.frustum = new THREE.Frustum(); this.box = new THREE.Box3();
    this.tmpV = new THREE.Vector3(); this.p3 = new Float64Array(16); this.p3i = new Float64Array(16);
    this.city = null; this.theme = null; this.epoch = null; this.frameNo = 0; this.uploads = 0;
    this.stats = { tiles: 0, chunks: 0, models: 0, tris: 0, calls: 0 };
    // 在原上下文失效期间解除 Three.js 的资源监听和缓存。等恢复后再清理
    // 会把旧的缓冲区和 VAO 交给新上下文，触发 INVALID_OPERATION。
    cv.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      if (R.v3 !== this) return;
      this.lost = true;
      R.lostCanvas = cv;
      cv.addEventListener('webglcontextrestored', () => {
        if (R.lostCanvas !== cv) return;
        // App 在后台回收显存后，等前台再上传贴图。保留丢失标记，避免重复创建。
        R.restore3D = () => {
          if (R.lostCanvas !== cv || document.hidden || R.contextLost) return;
          R.lostCanvas = R.restore3D = null;
          R.v3 = View3D.create(R, cv);
          if (!R.v3) { cv.remove(); return; }
          if (R.game && !R.scenePaused && CM.Settings.get('mapView') === '3d') CM.ui.applyMapView();
        };
        R.restore3D();
      }, { once: true });
      R.fail3D(null, true);
    }, { once: true });
    this.ok = true;
  }
  View3D.create = function (R, restoredCanvas) {
    try { const v = new View3D(R, restoredCanvas); return v.ok ? v : null; }
    catch (e) { console.warn('三维视图初始化失败', e); document.getElementById('map3d')?.remove(); return null; }
  };
  View3D.prototype.usable = function () { return this.ok && !this.lost; };
  // 默认帧缓冲的采样属性只能在创建时决定。仅在设置跨越采样档时替换画布，
  // 保留当前地图、相机和旧上下文，直到新画布初始化成功。
  View3D.prototype.refreshSamples = function () {
    const R = this.R;
    if (R.v3 !== this || !this.usable() || this.samplesRequested === useSamples()) return;
    this.cv.removeAttribute('id');
    const next = View3D.create(R);
    if (!next) { this.cv.id = 'map3d'; return; }
    R.v3 = next;
    next.show(!!this.shown);
    this.dispose();
    this.r.forceContextLoss?.();
    R.warm(800);
  };

  // ---------------- 相机 ----------------
  // t：2D → 3D 过渡（0 为正俯视、建筑压平；1 为完整三维）。俯仰与旋转随 t 从正北俯视平滑过渡；
  // 相机距离由缩放（目标点处每格像素）换算，保持与 2D 地图同一比例
  View3D.prototype.setupCamera = function (R, t) {
    const c = R.cam, W = R.w, H = R.h, cam = this.camera;
    // 指针事件和渲染循环可能在同一帧请求完全相同的变换。跟车有额外的高度偏移，始终重新计算。
    const prev = this.lastCamera;
    if (!R.railFocus && prev && R.p3 && R.p3 === this.p3 && prev.t === t && prev.w === W && prev.h === H &&
        prev.x === c.cx && prev.y === c.cy && prev.z === c.zoom && prev.yaw === c.yaw && prev.pitch === c.pitch) return;
    const pitch = (90 - (90 - c.pitch) * t) * Math.PI / 180, yaw = (c.yaw - Math.round(c.yaw / (2 * Math.PI)) * 2 * Math.PI) * t;
    const fr = FOV * Math.PI / 180, d = H / (2 * c.zoom * Math.tan(fr / 2));
    this.dist = d; this.pitchR = pitch; this.yawR = yaw;
    const asp = W / Math.max(1, H), near = Math.max(0.02, d * 0.04), far = d * 7 + 260;
    if (cam.aspect !== asp || Math.abs(cam.near - near) > near * 0.05 || Math.abs(cam.far - far) > far * 0.05) { cam.aspect = asp; cam.near = near; cam.far = far; cam.updateProjectionMatrix(); }
    cam.position.set(c.cx + Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, c.cy + Math.cos(yaw) * Math.cos(pitch) * d);
    const focus = R.railFocus, close = U.smooth(U.clamp((c.zoom - 120) / 300, 0, 1));
    if (focus) cam.position.y += close * focus.h * (focus.h < 0 ? U.smooth(c.under) * R.underDepth : 1) * t * HEIGHT_SCALE;
    cam.rotation.set(-pitch, yaw, 0, 'YXZ');
    cam.updateMatrixWorld(true);
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.pvi.copy(this.pv).invert();
    this.frustum.setFromProjectionMatrix(this.pv);
    const a = this.pv.elements, b = this.pvi.elements;
    for (let i = 0; i < 16; i++) { this.p3[i] = a[i]; this.p3i[i] = b[i]; }
    R.p3 = this.p3; R.p3i = this.p3i; R.hw3 = W / 2; R.hh3 = H / 2; R.h3 = t * HEIGHT_SCALE; R.camPos3 = cam.position;
    R.M = [1, 0, 0, 1]; R.det = 1; R.z = c.zoom; R.hs = c.zoom * t;
    R.ox = W / 2 - c.cx * c.zoom; R.oy = H / 2 - c.cy * c.zoom;
    R.projKey = yaw.toFixed(4) + ':' + pitch.toFixed(4) + ':' + c.cx.toFixed(4) + ':' + c.cy.toFixed(4) + ':' + c.zoom.toFixed(4) + ':' + W + 'x' + H;
    if (focus) this.lastCamera = null;
    else {
      const a = prev || (this.lastCamera = {});
      a.t = t; a.w = W; a.h = H; a.x = c.cx; a.y = c.cy; a.z = c.zoom; a.yaw = c.yaw; a.pitch = c.pitch;
    }
  };

  // ---------------- 每帧 ----------------
  // queue：渲染器的缓存队列（地面块 'g' 与三维分块 'b3' 共用时间预算）
  View3D.prototype.frame = function (R, queue, info) {
    const THREE = this.T, g = R.game, city = g.city, TH = R.th;
    this.frameNo++; this.uploads = 0;
    if (this.city !== city) {
      // drawMetro 已在本帧登记新区段。换城时仅保留本帧刚生成的绘制命令。
      this.resetAll(this.trackFrame === R.frame && this.trackCompiled === R.drawnC); this.city = city;
    }
    this._mapId = g.mapId;
    if (this.theme !== R.themeName) { this.theme = R.themeName; this.applyTheme(TH); this.markAllStale(); }
    if (this.epoch !== R.styleEpoch) { this.epoch = R.styleEpoch; this.markAllStale(); }
    // 画布尺寸与像素比（掉帧时降低内部分辨率，地图越大越先保流畅）
    const tier0 = R.detail ? R.detail.tier : 0, now = performance.now();
    if (this.prTier == null) this.prTier = tier0;
    // 手机首轮加载不参与降档。移动期间持续过载才加快降档，长手势中也允许稳定恢复。
    const touch = CM.frameBudget?.touch, moving = R.interacting || CM.frameBudget?.active;
    const lower = tier0 > this.prTier, busy = this.blockSlow >= 6 || R.detail?.ema > 18;
    if (tier0 === this.prTier || (touch && R.warmUntil)) this.prWant = null;
    else if (this.prWant !== tier0) { this.prWant = tier0; this.prSince = now; }
    else if (now - this.prSince > (touch && lower && busy ? 1100 : touch && moving && !lower ? 3600 : 2500)) this.prTier = tier0;
    const tier = this.prTier;
    this.r.info.reset();
    R.core.resize(this, R, tier, false);
    this.sight.update(this, R);
    const under = info.under, t = R.tEase;
    // 雾：远处融入背景，近处清楚
    const bg = U.mixc(TH.fog || TH.bg, TH.bgUnder, under);
    this.scene.background = this.bgColor || (this.bgColor = new THREE.Color());
    this.bgColor.setRGB(bg[0] / 255, bg[1] / 255, bg[2] / 255);
    this.fog.color.copy(this.bgColor);
    const d = this.dist, tilt = Math.cos(this.pitchR);
    this.fog.near = d * (1.2 + 1.4 * (1 - tilt)); this.fog.far = d * (3.2 + 5 * (1 - tilt));
    // 地面、建筑、模型
    this.stats.groundPasses = this.stats.groundCalls = this.stats.groundTriangles = 0;
    const groundA = 1 - 0.68 * under;
    // 地面绘制前同步本帧图层，关闭分析视图时不残留上一帧的颜色。
    let ovOn = false;
    this.overlays.forEach((o) => { o.mesh.visible = o.used === R.frame; if (o.mesh.visible && o.mesh.material.opacity > 0.05) ovOn = true; });
    this.updateGround(R, queue, groundA);
    const bA = info.bAlpha;
    this.gBld.visible = bA > 0.02;
    this.gBld.scale.y = Math.max(0.001, t * HEIGHT_SCALE);
    this.setFade(this.matBld, bA); this.setFade(this.matFac, bA); this.setFade(this.matWin, bA);
    // 分析图层等地面位图：本帧（渲染器帧号）未登记的隐藏；显示时山体平滑压平，不遮住图层
    const tT = ovOn ? 0 : 1, dt = Math.min(0.1, Math.max(0, (R.time - (this.lastT == null ? R.time : this.lastT))));
    this.lastT = R.time;
    this.uTerr.value += (tT - this.uTerr.value) * (reducedMotion() ? 1 : 1 - Math.exp(-dt * 6));
    if (Math.abs(this.uTerr.value - tT) < 0.002) this.uTerr.value = tT;
    if (this.gBld.visible) { this.updateChunks(R, queue); this.updateModels(R, bA); }
    else { this.modelsPending = 0; this.modelsAt = R.frame; this.job = null; this.chunkJobs?.clear(); }
    const surface = this.ggl && !ovOn && g.mapId !== 'tutorial' && R.layer === 'none' && !(R.layerFade > .01) && under < .05;
    const streets = surface && city.roadWays && t > .86 && bA > .92 && R.cam.zoom > (this.neighborhoods?.group.visible ? 110 : 128);
    if (streets && !this.neighborhoods && CM.Neighborhoods) this.neighborhoods = new CM.Neighborhoods(this);
    this.neighborhoods?.update(R, streets);
    this.gNight.visible = !!TH.night && this.gBld.visible;
    this.matWin.visible = !!TH.night;
    this.updateCranes(R, !!TH.night);
    if (!this.actors && CM.Actors3D) this.actors = new CM.Actors3D(this);
    if (!this.metro && CM.Metro3D) this.metro = new CM.Metro3D(this);
    if (this.metro) this.metro.update(R, info);
    this.updateTracks(R);
    if (this.actors) this.actors.update(R, info);
    this.updateSun(R, under, tier, t);
    if (this.fest === undefined && CM.Festivals && CM.Festivals.Fest3D) { try { this.fest = new CM.Festivals.Fest3D(this); } catch (e) { console.error('节日装饰初始化失败：', e); this.fest = null; } }   // 节日装饰（v3.4，只是画面）
    if (this.fest) { try { this.fest.update(R, info); } catch (e) { console.error('节日装饰出错：', e); this.fest.dispose(); this.fest = null; } }
    if (this.evfx === undefined && CM.EventFx && CM.EventFx.Fx3D) { try { this.evfx = new CM.EventFx.Fx3D(this); } catch (e) { console.error('事件画面初始化失败：', e); this.evfx = null; } }   // 灾害、战争与工程事故（v3.7，只是画面）
    if (this.evfx) { try { this.evfx.update(R, info); } catch (e) { console.error('事件画面出错：', e); this.evfx.dispose(); this.evfx = null; } }
    if (this.flights === undefined && CM.Flights3D) { try { this.flights = new CM.Flights3D(this); } catch (e) { console.error('机场航班初始化失败：', e); this.flights = null; } }   // 机场航班（v3.4，只是画面）
    if (this.flights) { try { this.flights.update(R, info); } catch (e) { console.error('机场航班出错：', e); this.flights.dispose(); this.flights = null; } }
    // 地上车辆与建筑共用深度，透视地面时地下列车与地下站台单独共用深度。
    this.r.render(this.scene, this.camera);
    if (this.actors) this.actors.renderUnderground();
    if (!this.variantsWarm && this.frameNo > 90 && !R.interacting && !CM.frameBudget?.active && !this.job) this.warmVariants();
    const inf = this.r.info;
    this.stats.tris = inf.render.triangles; this.stats.calls = inf.render.calls; this.stats.tiles = this.tiles.size; this.stats.chunks = this.chunks.size; this.stats.models = this.models.size;
    this.stats.geometries = inf.memory.geometries; this.stats.textures = inf.memory.textures;
  };
  // 透明变体预编译（v2.3）：地面与建筑在地下视图、分析图层下会淡化成半透明，three.js 为透明材质另编一套着色器，
  // 第一次切换时同步编译造成 0.5–1.5 秒长帧。三维画面稳定后，把场景里的不透明材质临时设为透明、交给后台并行编译，再立即恢复
  View3D.prototype.warmVariants = function () {
    this.variantsWarm = true;
    if (!this.r.compile) return;
    const mats = new Set();
    this.scene.traverse(function (o) { const m = o.material; if (!m) return; for (const x of Array.isArray(m) ? m : [m]) if (x && !x.transparent && !x.isShaderMaterial && !x.isShadowMaterial) mats.add(x); });
    if (!mats.size) return;
    for (const m of mats) { m.transparent = true; m.needsUpdate = true; }
    // 只提交编译。相机移动后模型可能已回收，不能让异步定时器继续轮询已释放的材质。
    try { this.r.compile(this.scene, this.camera); } catch (e) { /* 首次使用时再编译 */ }
    finally { for (const m of mats) { m.transparent = false; m.needsUpdate = true; } }
  };
  View3D.prototype.setFade = function (m, a) {
    const tr = a < 0.995;
    if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
    m.opacity = a; m.depthWrite = !tr || a > 0.6;
  };

  // 线路按当前真实区段合并为两次绘制。着色器保持地图符号的可读线宽，深度使用轨面的实际投影，
  // 因而线路在建筑后方会被遮挡；车站图标与编辑高亮仍作为交互标记显示在上层。
  // sig：线网与外观的签名。没变时沿用上次的轨道，返回 false；变了返回 true，调用方接着用 queueTrack 登记全部区段
  View3D.prototype.beginTracks = function (R, C, sig) {
    this.trackFrame = R.frame;
    if (this.trackCompiled === C && this.trackSig === sig && this.trackCommands) return false;
    this.trackSig = sig; this.trackCompiled = C;
    if (!this.trackCommands) this.trackCommands = [];
    this.trackCommands.length = 0;
    this.trackBundles = new Map();
    return true;
  };
  // rel（v3.9 制式线型）：相对本线彩带的宽度倍数——市域快轨的深色边 > 1（不加地面 / 地下纹样），单轨空心双线的淡色内芯 < 1；推近收窄到桥面时按同样比例
  View3D.prototype.queueTrack = function (R, cs, col, alpha, width, rel) {
    const command = { cs, col, alpha, width: width / R.lineWidthPx(), rel: rel || 1 };
    if (cs.coHost) {
      // 同一座桥、同一条隧道在远景也只占一条色带。选线时仅保留被强调的线路色。
      const key = cs.coHost+'|'+command.rel, saved=this.trackBundles.get(key);
      if (saved) {
        if (alpha > saved.alpha) { saved.colors.length=0; saved.alpha=alpha; }
        if (alpha === saved.alpha && !saved.colors.includes(col)) saved.colors.push(col);
        return;
      }
      command.cs=this.trackCompiled.segs.get(cs.coHost);
      command.colors=[col];
      this.trackBundles.set(key,command);
    }
    this.trackCommands.push(command);
  };
  View3D.prototype.clearTracks = function () {
    this.gTracks.clear();
    if (this.trackGeometry) this.trackGeometry.dispose();
    if (this.trackPiers) this.trackPiers.geometry.dispose();
    this.trackGeometry = null; this.trackPiers = null; this.trackKey = ''; this.trackC = null;
  };
  View3D.prototype.updateTracks = function (R) {
    const T = this.T, commands = this.trackFrame === R.frame ? this.trackCommands : null;
    this.gTracks.visible = !!(commands && commands.length);
    // 还未接线的独立地下站也需要绘制地下场景。
    this.trackUnderground=!!this.actors && U.smooth(R.cam.under)>.01 && (this.gTracks.visible || !!this.metro?.undergroundVisible);
    if (!this.gTracks.visible) return;
    const parent=this.trackUnderground?this.actors.underScene():this.scene;if(this.gTracks.parent!==parent)parent.add(this.gTracks);
    this.gTracks.scale.y = R.h3;
    if (!this.trackMaterials) {
      const vertexShader = [
        'attribute vec3 other; attribute vec4 routeColor; attribute float side; attribute float routeWidth; attribute float routeType; attribute float along; attribute float routeShift; attribute float routeRel;',
        'uniform vec2 resolution; uniform float lineWidth; uniform float casing;uniform float caseExtra;uniform float undergroundDepth;uniform float uStruct;uniform float uCapR;uniform float uDeckW;',
        'varying vec4 vColor; varying float vType; varying float vAlong; varying float vSide; varying float vFlat;',
        'void main(){vec3 point=position,adjacent=other;point.y=(point.y<0.0?point.y*undergroundDepth:point.y)+0.005;adjacent.y=(adjacent.y<0.0?adjacent.y*undergroundDepth:adjacent.y)+0.005;vec4 p=projectionMatrix*modelViewMatrix*vec4(point,1.0);vec4 q=projectionMatrix*modelViewMatrix*vec4(adjacent,1.0);',
        // 在轨面平面内扩宽，再投影；直接挪 clip.xy 会使宽线边缘与地面深度相交，形成河面上的尖刺与缺口。
        'vec2 tangent=other.xz-position.xz;float len=length(tangent);vec2 n=len>0.00001?vec2(-tangent.y,tangent.x)/len:vec2(0.0,1.0);',
        'vec4 dn=projectionMatrix*modelViewMatrix*vec4(n.x,0.0,n.y,0.0);',
        'vec2 dp=(dn.xy*p.w-p.xy*dn.w)/max(p.w*p.w,0.000001)*resolution*0.5;',
        // 推近时按实体桥面或隧道宽度收窄。多条运营彩带同时回到这组轨道上。
        'float detail=uStruct*(routeType>0.5?1.0:smoothstep(0.0,0.75,undergroundDepth));',
        'float radius=min(mix(0.15,uCapR,detail),(lineWidth*routeWidth+casing*caseExtra)*0.5/max(length(dp),0.0001))*routeRel;',
        // 仅独立平行轨道保留横移。
        'float shift=clamp(routeShift*(lineWidth*routeWidth+1.2)/max(length(dp),0.0001),-0.3,0.3);',
        'shift=mix(shift,routeShift*uDeckW,detail);',
        'p=projectionMatrix*modelViewMatrix*vec4(point+vec3(n.x,0.0,n.y)*(side*radius+shift),1.0);',
        'gl_Position=p;vColor=routeColor;vType=routeType;vAlong=along;vSide=side;vFlat=routeRel>1.01?1.0:0.0;}'
      ].join('\n');
      const fragmentShader = [
        'uniform float uClose;uniform float undergroundDepth;uniform float casing;uniform float styleId;uniform vec3 caseColor;uniform vec3 raisedColor;uniform float uStruct;uniform float uRaisedA;varying vec4 vColor;varying float vType;varying float vAlong;varying float vSide;varying float vFlat;',
        // 线路风格 styleId：0 标准；1 晴空（全线白边，线路色提亮；高架白色中线，地面白色短线）；2 水墨（外廓改为线路色晕染，线路偏墨，地面为长虚线）
        'void main(){vec3 c=vColor.rgb;float a=vColor.a,on=step(0.5,fract(vAlong*18.0));',
        'if(casing>0.5){if(styleId>1.5)a*=0.34*(1.0-abs(vSide)*0.75);else if(styleId>0.5)c=caseColor;else{if(vType<0.5)discard;c=vType>1.5?raisedColor:caseColor;}}',
        'else if(vFlat>0.5){}',   // 市域快轨的深色边（v3.9）：纯色，不加纹样
        'else if(styleId>1.5){c=mix(c,caseColor,0.28);if(vType>0.5&&vType<1.5)a*=on;}',
        'else if(styleId>0.5){vec3 w=vec3(1.0);c=mix(c,w,0.2);if(vType>1.5){if(abs(vSide)<0.26)c=w;}else if(vType>0.5&&abs(vSide)<0.4&&on>0.5)c=w;}',
        'else if(vType<1.5){c=mix(c,vec3(1.0),on*(vType<0.5?0.25:0.5));}',
        // 推近后桥面、道床本身就是轮廓：地面与高架线的衬边淡出，彩带略透出下面的轨道
        'if(vType>0.5)a*=casing>0.5?1.0-uStruct:mix(1.0,uRaisedA,uStruct);',
        'a*=1.0-uClose*(vType>0.5?1.0:smoothstep(0.0,0.75,undergroundDepth));',
        'gl_FragColor=vec4(c,a);}'
      ].join('\n');
      this.trackMaterials = [1, 0].map(casing => new T.ShaderMaterial({
        uniforms: { resolution: { value: new T.Vector2() }, lineWidth: { value: 3 }, undergroundDepth:{value:0}, casing: { value: casing }, caseExtra: { value: 2.5 }, styleId: { value: 0 }, caseColor: { value: new T.Color() }, raisedColor: { value: new T.Color() }, uStruct: { value: 0 }, uCapR: { value: 3.2 / CFG.CELL_M }, uDeckW: { value: 11 / CFG.CELL_M }, uRaisedA: { value: 0.62 }, uClose: { value: 0 } },
        vertexShader: vertexShader, fragmentShader: fragmentShader, transparent: true, depthTest: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true
      }));
    }
    const LS = 'standard', struct = !!(this.metro && this.metro.on), sF = struct ? this.metro.factor(R) : 0;
    // 地下近景用真实钢轨取代示意色带。只改着色器权重，拖动与缩放不重建线网。
    const ready = struct && R.drawnC === R.game.compiled && !R.layerFade && !this.metro.pendingTiles && !this.metro.growMesh;
    const close = ready ? Math.max(U.smooth(U.clamp((R.cam.zoom - 160) / 240, 0, 1)) * .94, (R.underFocus || 0) * .98) : 0;
    for (const mat of this.trackMaterials) {
      mat.uniforms.uStruct.value = sF;
      mat.uniforms.styleId.value = LS === 'sky' ? 1 : LS === 'ink' ? 2 : 0; mat.uniforms.caseExtra.value = LS === 'sky' ? 3 : LS === 'ink' ? 9 : 2.5;
      mat.uniforms.resolution.value.set(R.w, R.h); mat.uniforms.lineWidth.value = R.lineWidthPx();
      mat.uniforms.undergroundDepth.value=U.smooth(R.cam.under)*R.underDepth;
      mat.uniforms.uClose.value = close;
      mat.uniforms.caseColor.value.set(LS === 'sky' ? '#ffffff' : LS === 'ink' ? (R.th.night ? '#ece6d8' : '#2b2a28') : (R.th.night ? '#1c2636' : '#ffffff')); mat.uniforms.raisedColor.value.set(R.th.pier);
    }
    const key = this.trackSig + (struct ? '|S' : '');   // 地铁实体模型开着时桥墩由 metro3d.js 画，这里不再加细柱
    if (this.trackC === this.trackCompiled && this.trackKey === key) return;
    this.clearTracks(); this.trackC = this.trackCompiled; this.trackKey = key;
    const pos = [], other = [], colors = [], sides = [], widths = [], types = [], along = [], shifts = [], rels = [], indices = [], pp = [], pc = [];
    const color = new T.Color(), pierColor = new T.Color(R.th.pier);
    const box = (x, z, h) => {
      const r = 0.007, y = h - 0.008, corners = [[x-r,0,z-r],[x+r,0,z-r],[x+r,0,z+r],[x-r,0,z+r],[x-r,y,z-r],[x+r,y,z-r],[x+r,y,z+r],[x-r,y,z+r]];
      for (const tri of [[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7],[4,5,6],[4,6,7]]) for (const i of tri) { pp.push(...corners[i]); pc.push(pierColor.r,pierColor.g,pierColor.b); }
    };
    for (const command of commands) {
      const cs = command.cs, pts = (cs.railG || cs.g).pts, heights=cs.railH || cs.h, type = cs.seg.type === 'underground' ? 0 : cs.seg.type === 'surface' ? 1 : 2;
      color.set(command.colors?.[0] ?? command.col); let distance = 0, nextPier = 0.16;
      const bands = command.colors?.length || 1, lengthAll = (cs.railG || cs.g).lenC;
      const bandLength = bands>1 ? lengthAll/(bands*Math.max(1,Math.round(lengthAll/bands/1.25))) : 0;
      const tangent = (i, sign) => {const p=pts[i],a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],al=Math.hypot(p[0]-a[0],p[1]-a[1])||1,bl=Math.hypot(b[0]-p[0],b[1]-p[1])||1;let x=(p[0]-a[0])/al+(b[0]-p[0])/bl,z=(p[1]-a[1])/al+(b[1]-p[1])/bl;const n=Math.hypot(x,z)||1;return [p[0]+x/n*sign,p[1]+z/n*sign];};
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i+1], length = Math.hypot(b[0]-a[0],b[1]-a[1]);
        if (length < 1e-7) continue;
        if (bandLength) color.set(command.colors[Math.floor((distance + length*.5)/bandLength)%bands]);
        const ta=tangent(i,1),tb=tangent(i+1,-1);
        const h0 = heights[i], h1 = heights[i+1], base = pos.length / 3;
        // 末端顶点的法线由反向切线求得，共线错开量随之取反
        for (const [p,q,h,qh,side,d,sh] of [[a,ta,h0,h1,-1,distance,1],[a,ta,h0,h1,1,distance,1],[b,tb,h1,h0,1,distance+length,-1],[b,tb,h1,h0,-1,distance+length,-1]]) {
          pos.push(p[0],h,p[1]); other.push(q[0],qh,q[1]); sides.push(side); widths.push(command.width); types.push(type); along.push(d); shifts.push(cs.coHost ? 0 : (cs.shift || 0) * sh); rels.push(command.rel || 1);
          colors.push(color.r,color.g,color.b,command.alpha);
        }
        indices.push(base,base+1,base+2,base+1,base+3,base+2);
        if (type === 2 && !struct && command.rel===1) while (nextPier < distance + length) {
          const u = (nextPier-distance)/length, h = h0+(h1-h0)*u;
          if (h > 0.025) box(a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,h);
          nextPier += 0.32;
        }
        distance += length;
      }
    }
    const geo = this.trackGeometry = new T.BufferGeometry();
    for (const [name,array,size] of [['position',pos,3],['other',other,3],['routeColor',colors,4],['side',sides,1],['routeWidth',widths,1],['routeType',types,1],['along',along,1],['routeShift',shifts,1],['routeRel',rels,1]]) geo.setAttribute(name,new T.Float32BufferAttribute(array,size));
    geo.setIndex(indices); geo.computeBoundingSphere();
    this.trackMaterials.forEach((mat,i) => { const mesh = new T.Mesh(geo,mat); mesh.renderOrder = i+2; this.gTracks.add(mesh); });
    if (pp.length) {
      const g = new T.BufferGeometry(); g.setAttribute('position',new T.Float32BufferAttribute(pp,3)); g.setAttribute('color',new T.Float32BufferAttribute(pc,3));
      this.trackPiers = new T.Mesh(g,this.matBld); this.gTracks.add(this.trackPiers);
    }
  };
  // 2D 地图的地面（v3.1）：只画显卡矢量地面（含 2D 近景的建筑轮廓与公园树），正交相机正俯视，与平面图的变换完全一致；
  // 地铁、标注、车辆等仍由上层的 2D 画布绘制。返回尚未生成的建筑分块数
  View3D.prototype.frameGround = function (R, alpha, under, fp, view) {
    this.neighborhoods?.hide();
    const THREE = this.T, g = R.game, city = g.city, TH = R.th;
    this.frameNo++;
    if (this.city !== city) { this.resetAll(); this.city = city; }
    if (this.theme !== R.themeName) { this.theme = R.themeName; this.applyTheme(TH); this.markAllStale(); }
    this.r.info.reset();
    R.core.resize(this, R, R.detail.tier, true);
    if (!this.scene2) { this.scene2 = new THREE.Scene(); this.cam2 = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 400); this.cam2.rotation.set(-Math.PI / 2, 0, 0); this.bg2 = new THREE.Color(); this.scene2.background = this.bg2; }
    if (!this.ggl) this.ggl = new CM.GroundGL(this);
    if (this.ggl.group.parent !== this.scene2) this.scene2.add(this.ggl.group);
    const bg = U.mixc(TH.fog || TH.bg, TH.bgUnder, under); this.bg2.setRGB(bg[0] / 255, bg[1] / 255, bg[2] / 255);
    // 2D 变换：屏幕 = 世界 × z + (ox, oy)；正交相机覆盖同一范围
    const z = R.z, cx = (R.w / 2 - R.ox) / z, cy = (R.h / 2 - R.oy) / z, hw = R.w / 2 / z, hh = R.h / 2 / z, c2 = this.cam2;
    c2.left = -hw; c2.right = hw; c2.top = hh; c2.bottom = -hh; c2.updateProjectionMatrix();
    c2.position.set(cx, 200, cy); c2.updateMatrixWorld(true);
    this.ggl.sync(R, alpha);
    const left = this.ggl.syncFootprints(R, fp, view);
    this.r.render(this.scene2, c2);
    return left;
  };
  View3D.prototype.show = function (on) {
    if (this.shown === on) return;
    this.shown = on;
    if (!on) this.neighborhoods?.hide();
    this.cv.style.display = on ? 'block' : 'none';
  };
  // 光照（Three r155 起为物理单位：漫反射要乘 π 才与配色同亮）。像 2D 那样明亮柔和：以略偏冷的天光为主、略偏暖的阳光为辅，
  // 顶面约 1.04、向阳立面约 0.87–0.93、背阴立面约 0.78（2D 为 1.07 / 0.82–0.93），地面只有一层淡淡的蓝灰色阴影；
  // 夜间：偏蓝的天光与弱月光（背阴面不压成黑色），亮窗、店面、霓虹与泛光另由发光材质表现，夜里不投阴影
  // 白天 / 夜晚只随浅色 / 深色主题，不随游戏内时间变化
  View3D.prototype.applyTheme = function (TH) {
    const night = !!TH.night, PI = Math.PI;
    this.sunDir = SUN;
    this.hemi.color.set(night ? 0xaabfe2 : 0xf2f6ff); this.hemi.groundColor.set(night ? 0x5c6880 : 0xe4e8ee); this.hemi.intensity = (night ? 0.94 : 0.74) * PI;
    this.sun.color.set(night ? 0xc4d4f4 : 0xfff0d8); this.sun.intensity = (night ? 0.3 : 0.42) * PI;
    this.uNight.value = night ? 1 : 0;
    this.shadowOn = true;
    this.shadowAlpha = night ? 0.14 : 0.24;
    this.shKey = '';
  };
  // 阳光与阴影：阴影范围（正交投影）随镜头中心与距离移动，大小按 √2 档变化，中心按阴影贴图的纹素对齐（平移时阴影边缘不闪动）；
  // 缩得很远、地下视图、性能降档时不画阴影
  View3D.prototype.updateSun = function (R, under, tier, t) {
    const c = R.cam, fade = CM.Settings.get('lighting') !== false && this.shadowOn && tier < 2 ? U.clamp((c.zoom - 9) / 9, 0, 1) * U.clamp(1 - under * 2, 0, 1) * U.clamp(t * 2 - 1, 0, 1) * this.uTerr.value : 0;
    const on = fade > 0.01 && this.gBld.visible;
    this.shadowCatcher.visible = on;
    this.sun.shadow.intensity = 1;
    if (!on) { const L = this.sunDir || SUN; this.sunTarget.position.set(0, 0, 0); this.sun.position.set(L[0] * 50, L[1] * 50, L[2] * 50); this.shKey = ''; return; }   // 不画阴影时光向仍一致
    this.shadowMat.opacity = (this.shadowAlpha || 0.2) * fade;
    this.shadowCatcher.scale.set(CFG.W, 1, CFG.H);
    // 两个距离阈值避免频繁分配阴影贴图。
    if (c.zoom > 34) this.nearShadow = true;
    else if (c.zoom < 25) this.nearShadow = false;
    const shSize = this.nearShadow && tier === 0 ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== shSize) { this.sun.shadow.mapSize.set(shSize, shSize); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } this.shKey = ''; }
    const scam = this.sun.shadow.camera, Rr = Math.pow(2, Math.ceil(Math.log2(Math.max(3, this.dist * 1.25)) * 2) / 2);
    // 光源坐标系（与阴影相机 lookAt 相同）：z = 阳光方向，x = up × z，y = z × x
    const L = this.sunDir || SUN, hl = Math.hypot(L[0], L[2]), xa = [L[2] / hl, 0, -L[0] / hl], ya = [L[1] * xa[2] - L[2] * xa[1], L[2] * xa[0] - L[0] * xa[2], L[0] * xa[1] - L[1] * xa[0]];
    const tex = 2 * Rr / this.sun.shadow.mapSize.x, tx = c.cx, tz = c.cy;
    const u = tx * xa[0] + tz * xa[2], v = tx * ya[0] + tz * ya[2], du = Math.round(u / tex) * tex - u, dv = Math.round(v / tex) * tex - v;
    const px = tx + xa[0] * du + ya[0] * dv, py = xa[1] * du + ya[1] * dv, pz = tz + xa[2] * du + ya[2] * dv, D = Rr + 15;
    this.sun.shadow.normalBias = .01;
    this.sun.shadow.bias = -.0006;
    const key = px.toFixed(5) + ':' + pz.toFixed(5) + ':' + Rr + ':' + this.gBld.scale.y.toFixed(3) + ':' + this.uTerr.value.toFixed(3) + ':' + this.geoVer;
    if (key === this.shKey) return;
    // 镜头移动时（v2.5 性能）阴影贴图降频重画（每帧重画等于把全部建筑多画一遍）：期间沿用上一张贴图及其范围，停下后立刻精确更新
    const now = performance.now();
    if (this.shKey && R.interacting && now - (this.shAt || 0) < 600) return;
    this.shAt = now; this.shKey = key;
    if (scam.right !== Rr) { scam.left = -Rr; scam.right = Rr; scam.top = Rr; scam.bottom = -Rr; scam.near = 0.5; scam.far = Rr * 2.4 + 30; scam.updateProjectionMatrix(); }
    this.sunTarget.position.set(px, py, pz); this.sun.position.set(px + L[0] * D, py + L[1] * D, pz + L[2] * D);
    this.shU.value.set(px, pz, Rr);
    this.r.shadowMap.needsUpdate = true;
  };

  View3D.prototype.disableGroundGL = function (err) {
    console.error('显卡地面出错，改用地面块：', err);
    this.useGL = false;
    const ground = this.ggl;
    this.ggl = null;
    if (ground) {
      try { ground.dispose(); } catch (e) { console.error('释放显卡地面失败：', e); }
    }
  };
  // ---------------- 地面：矢量渲染失败时用地面分块作纹理 ----------------
  View3D.prototype.updateGround = function (R, queue, alpha) {
    // 显卡矢量地面（v3.1，groundgl.js）：任何缩放都清楚、不用等地面块重绘；出错时退回下面的地面块
    if (this.useGL !== false && CM.GroundGL) {
      try {
        if (!this.ggl) this.ggl = new CM.GroundGL(this);
        if (this.ggl.group.parent !== this.gGround) this.gGround.add(this.ggl.group);
        this.ggl.sync(R, alpha);
        this.ggl.syncFootprints(R, false);
        this.tiles.forEach(function (tl) { tl.mesh.visible = false; });
        if (this.ov) this.ov.visible = false;
        return;
      } catch (e) { this.disableGroundGL(e); }
    }
    if (this.ov) this.ov.visible = true;
    const THREE = this.T, cam = this.camera.position, W = CFG.W, H = CFG.H, fr = FOV * Math.PI / 180;
    const pxAt1 = (R.h / 2) / Math.tan(fr / 2) * Math.min(R.dpr, 1.5);   // 距离 1 处每单位的像素
    const tier = R.detail ? R.detail.tier : 0, maxLvl = tier >= 2 ? 32 : tier === 1 ? 64 : 256;
    const leaves = [], box = this.box, fru = this.frustum, splits=this.groundSplits||(this.groundSplits=new Map()),usedSplits=new Set();
    const visit = (lvl, ci, cj) => {
      const C = CHUNK_PX / lvl, x0 = ci * C, y0 = cj * C;
      if (x0 >= W || y0 >= H) return;
      box.min.set(x0, -0.6, y0); box.max.set(Math.min(W, x0 + C), 0.6, Math.min(H, y0 + C));
      if (!fru.intersectsBox(box)) return;
      const nx = U.clamp(cam.x, x0, x0 + C), nz = U.clamp(cam.z, y0, y0 + C), dd = Math.hypot(nx - cam.x, cam.y, nz - cam.z);
      const want = pxAt1 / Math.max(0.01, dd);
      const splitKey=lvl+':'+ci+':'+cj;usedSplits.add(splitKey);
      const split=lvl<maxLvl&&want>lvl*(splits.get(splitKey)?0.9:1.2);splits.set(splitKey,split);
      if (split) { for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) visit(lvl * 2, ci * 2 + a, cj * 2 + b); }
      else leaves.push({ lvl: lvl, ci: ci, cj: cj, d: dd });
    };
    const C0 = CHUNK_PX / LEVELS[0];
    for (let cj = 0; cj * C0 < H; cj++) for (let ci = 0; ci * C0 < W; ci++) {
      visit(LEVELS[0], ci, cj);
      const key=LEVELS[0]+':'+ci+':'+cj;
      if(!R.ground.has(key)&&leaves.some(l=>l.ci*CHUNK_PX/l.lvl<(ci+1)*C0&&(l.ci+1)*CHUNK_PX/l.lvl>ci*C0&&l.cj*CHUNK_PX/l.lvl<(cj+1)*C0&&(l.cj+1)*CHUNK_PX/l.lvl>cj*C0))queue.push({kind:'g',key,lvl:LEVELS[0],ci,cj,d:-2});
    }
    if(splits.size>4096)for(const key of splits.keys())if(!usedSplits.has(key))splits.delete(key);
    // 基底：整图概览（远处与尚未生成的块）
    if (R.overview) {
      if (!this.ov) {
        this.ovMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
        this.ov = new THREE.Mesh(this.groundGeo, this.ovMat); this.ov.renderOrder = -2; this.ov.position.set(0, -0.004, 0);
        this.gGround.add(this.ov);
      }
      if (this.ovSrc !== R.overview || this.ovAt !== R.overviewAt) {
        this.ovSrc = R.overview; this.ovAt = R.overviewAt;
        if (this.ovTex && this.ovTex.image !== R.overview) { this.ovTex.dispose(); this.ovTex = null; }
        if (!this.ovTex) { this.ovTex = this.canvasTex(R.overview); this.ovMat.map = this.ovTex; this.ovMat.needsUpdate = true; }
        else this.ovTex.needsUpdate = true;
      }
      this.ov.scale.set(W, 1, H);
      this.setFade(this.ovMat, alpha);
    }
    const used = new Set();
    for (const lf of leaves) {
      const key = lf.lvl + ':' + lf.ci + ':' + lf.cj;
      let e = R.ground.get(key);
      if (!e || e.stale) queue.push({ kind: 'g', key: key, lvl: lf.lvl, ci: lf.ci, cj: lf.cj, d: lf.d * 0.5 });
      // 显示：本级（含过期的旧图）→ 逐级退到更粗的块（取其中对应的一角）
      let src = e, L = lf.lvl, ci = lf.ci, cj = lf.cj;
      while ((!src || !this.texReady(src)) && L > LEVELS[0]) { L /= 2; ci = Math.floor(ci / 2); cj = Math.floor(cj / 2); src = R.ground.get(L + ':' + ci + ':' + cj); }
      if (!src || !this.texReady(src)) continue;
      src.used = R.frame;
      const tex = this.texFor(src);
      used.add(key);
      let tl = this.tiles.get(key);
      if (!tl) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(8), 2));
        geo.setIndex([0, 1, 2, 0, 2, 3]);
        // 地面块位于 y=0、总览位于 y=-0.004，已有几何层次。
        // 负的斜率深度偏移会随视角/缩放盖住地面上方的整条线路。
        const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = -1; mesh.frustumCulled = false;
        tl = { mesh: mesh, src: null, srcKey: '' };
        this.tiles.set(key, tl); this.gGround.add(mesh);
      }
      tl.used = this.frameNo;
      const srcKey = src.key;
      if (tl.src !== src || tl.srcKey !== srcKey) {
        tl.src = src; tl.srcKey = srcKey;
        const C = CHUNK_PX / lf.lvl, x0 = lf.ci * C, y0 = lf.cj * C, x1 = Math.min(CFG.W, x0 + C), y1 = Math.min(CFG.H, y0 + C);
        const SC = CHUNK_PX / src.lvl, k = src.key.split(':'), sx0 = +k[1] * SC - 1 / src.lvl, sy0 = +k[2] * SC - 1 / src.lvl, sw = SC + 2 / src.lvl;
        const p = tl.mesh.geometry.attributes.position.array, uv = tl.mesh.geometry.attributes.uv.array;
        const xs = [x0, x1, x1, x0], ys = [y0, y0, y1, y1];
        for (let i = 0; i < 4; i++) { p[i * 3] = xs[i]; p[i * 3 + 1] = 0; p[i * 3 + 2] = ys[i]; uv[i * 2] = (xs[i] - sx0) / sw; uv[i * 2 + 1] = (ys[i] - sy0) / sw; }
        tl.mesh.geometry.attributes.position.needsUpdate = true; tl.mesh.geometry.attributes.uv.needsUpdate = true;
        tl.mesh.geometry.computeBoundingSphere();
        tl.mesh.material.map = tex; tl.mesh.material.needsUpdate = true;
      }
      this.setFade(tl.mesh.material, alpha);
      tl.mesh.visible = true;
    }
    this.tiles.forEach((tl, key) => {
      if (used.has(key)) return;
      tl.mesh.visible = false;
      if (this.frameNo - (tl.used || 0) > 120) { this.gGround.remove(tl.mesh); tl.mesh.geometry.dispose(); this.releaseMat(tl.mesh.material); this.tiles.delete(key); }
    });
    this.pruneTextures(R);
  };
  View3D.prototype.canvasTex = function (cv) {
    const THREE = this.T, tex = new THREE.CanvasTexture(cv);
    tex.flipY = false; tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = this.aniso;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = true;
    return tex;
  };
  // 纹理按地面块缓存；每帧新上传的数量有上限，避免一次上传过多造成卡顿
  View3D.prototype.texReady = function (e) { const t = this.texOf.get(e); return !!t || this.uploads < MAX_UPLOADS; };
  View3D.prototype.texFor = function (e) {
    let t = this.texOf.get(e);
    if (!t) { t = { tex: this.canvasTex(e.cv), used: 0 }; this.texOf.set(e, t); this.uploads++; }
    t.used = this.frameNo;
    return t.tex;
  };
  View3D.prototype.pruneTextures = function (R) {
    const live = new Set(); R.ground.forEach(function (e) { live.add(e); });
    const list = [];
    this.texOf.forEach((t, e) => { if (!live.has(e) || e.cv.width <= 1) { t.tex.dispose(); this.texOf.delete(e); } else list.push([e, t]); });
    if (list.length > MAX_TILES) {
      list.sort(function (a, b) { return a[1].used - b[1].used; });
      for (let i = 0; i < list.length - MAX_TILES; i++) { if (list[i][1].used >= this.frameNo - 1) break; list[i][1].tex.dispose(); this.texOf.delete(list[i][0]); }
    }
    // 引用了已释放纹理的地面块：下一帧重新挑选纹理
    this.tiles.forEach((tl) => { if (tl.src && !this.texOf.has(tl.src)) { tl.src = null; tl.srcKey = ''; tl.mesh.material.map = null; tl.mesh.visible = false; } });
  };

  // ---------------- 地面位图（分析图层、拥堵、景区范围、区域高亮） ----------------
  // 位图的世界范围 (x0, y0, w, h)；ver 变化时重新上传
  View3D.prototype.overlay = function (id, cv, x0, y0, w, h, alpha, ver, order) {
    if (!this.usable()) return;
    const THREE = this.T;
    let o = this.overlays.get(id);
    if (!o) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 - (order || 0) });
      const mesh = new THREE.Mesh(this.groundGeo, mat); mesh.renderOrder = 1 + (order || 0);
      o = { mesh: mesh, cv: null, ver: null, tex: null };
      this.overlays.set(id, o); this.gOver.add(mesh);
    }
    if (o.cv !== cv) { if (o.tex) o.tex.dispose(); o.tex = this.canvasTex(cv); o.tex.generateMipmaps = false; o.tex.minFilter = THREE.LinearFilter; o.mesh.material.map = o.tex; o.mesh.material.needsUpdate = true; o.cv = cv; o.ver = ver; }
    else if (o.ver !== ver) { o.tex.needsUpdate = true; o.ver = ver; }
    o.mesh.position.set(x0, 0.002 * (1 + (order || 0)), y0); o.mesh.scale.set(w, 1, h);
    o.mesh.material.opacity = alpha;
    o.used = this.R.frame;
  };

  // ---------------- 建筑、树木、山体：按 16×16 格分块，近景完整、远景简化 ----------------
  // 以每行街区的最大高度和左右边距求视锥内可能的列，最后仍用原来的包围盒复核。
  // 投影不变时仅复用几何筛选结果，楼栋变化、细节级别和贴图更新照常处理。
  View3D.prototype.visibleBlocks = function (W, H) {
    const box = this.box, fru = this.frustum, saved = this.blockView;
    if (saved && saved.w === W && saved.h === H && saved.pv.equals(this.pv)) return saved.ids;
    const ids = saved ? saved.ids : []; ids.length = 0;
    const view = this.blockView = { w:W, h:H, ids, pv:saved ? saved.pv.copy(this.pv) : this.pv.clone() };
    const cols = Math.ceil(W / BCH);
    for (let j = 0; j * BCH < H; j++) {
      const near = j * BCH - .5, far = Math.min(H, (j + 1) * BCH) + .5;
      let first = 0, last = cols - 1;
      for (const plane of fru.planes) {
        const {x,y,z} = plane.normal;
        const rest = plane.constant + y * (y > 0 ? 4 : -.1) + z * (z > 0 ? far : near);
        if (x > 1e-9) first = Math.max(first, Math.ceil((-rest / x - .500001) / BCH) - 1);
        else if (x < -1e-9) last = Math.min(last, Math.floor((-rest / x + .500001) / BCH));
        else if (rest + Math.abs(x) * (W + 1) < -1e-8) { last = -1; break; }
        if (first > last) break;
      }
      for (let i = first; i <= last; i++) {
        box.min.set(i * BCH - .5, -.1, near);
        box.max.set(Math.min(W, (i + 1) * BCH) + .5, 4, far);
        if (fru.intersectsBox(box)) ids.push(i,j);
      }
    }
    return view.ids;
  };
  // 连续失帧才暂时省略远处的小件。按原始投影选择细节级别，停止操作后逐步补回。
  View3D.prototype.buildingLoad = function (R) {
    const dt = Math.min(.1, R.dt || 1 / 60);
    const slow = (!R.pacedFrame && dt > 1 / 45) || R.lastFrameMs > 1000 / 60;
    const score = this.blockSlow || 0;
    this.blockSlow = R.interacting && !R.warmUntil ? U.clamp(score + (slow ? 2 : -1), 0, 16) : 0;
    if (R.warmUntil) this.blockLoad = 0;
    else if (this.blockSlow >= 6) this.blockLoad = 1;
    else if (!this.blockSlow) this.blockLoad = Math.max(0, (this.blockLoad || 0) - dt / .18);
    return this.blockLoad || 0;
  };
  View3D.prototype.updateChunks = function (R, queue) {
    const cam = this.camera.position, W = CFG.W, H = CFG.H, fr = FOV * Math.PI / 180, c = R.cam;
    const pxAt1 = (R.h / 2) / Math.tan(fr / 2), blocks = this.visibleBlocks(W, H);
    // 全局路网或水域变化会改变退界条件。正在取样的街区不能混用两个版本的地理数据。
    const city = R.game.city;
    if (this.chunkRoad !== city.roadVersion || this.chunkTerrain !== city.terrainVer) {
      this.chunkRoad = city.roadVersion; this.chunkTerrain = city.terrainVer;
      this.job = null; this.chunkJobs?.clear();
    }
    const want = this.wantBlocks || (this.wantBlocks = new Set());
    want.clear();
    const lods = this.chunkLods || (this.chunkLods = new Map());
    const load = this.buildingLoad(R), focus = Math.min(R.w, R.h) * .22 / c.zoom;
    let trimmed = 0;
    for (let i = 0; i < blocks.length; i += 2) {
      const ci = blocks[i], cj = blocks[i + 1], x0 = ci * BCH, y0 = cj * BCH;
      const nx = U.clamp(cam.x, x0, x0 + BCH), nz = U.clamp(cam.z, y0, y0 + BCH), dd = Math.hypot(nx - cam.x, cam.y, nz - cam.z);
      const px = pxAt1 / Math.max(.01, dd);
      const cell = ci + ':' + cj, last = lods.get(cell);
      // 先按原有滞回区间定档。临时减负不能改写缩放历史，否则松手后会卡在低细节。
      const lod = px >= (last === 0 ? 11 : 15) ? 0 : px >= (last === 2 ? 1.9 : 1.3) ? 1 : 2;
      lods.set(cell, lod);
      if (lod === 2 && !R.hillChunk(ci, cj, BCH)) continue;
      const dx = Math.max(0, Math.abs(c.cx - x0 - BCH / 2) - BCH / 2);
      const dy = Math.max(0, Math.abs(c.cy - y0 - BCH / 2) - BCH / 2);
      const center = Math.sqrt(dx * dx + dy * dy);
      const key = lod + ':' + cell, full = this.chunks.get(key);
      const distant = load && center > focus && px < (full?.trimmed ? 34 : 30) * load;
      // 远处新露出的街区在忙帧中只做一份简版，已有完整楼群直接复用，避免反复换模。
      const preview = distant && lod === 0 && !full && this.job?.key !== key && !this.chunkJobs?.has(key);
      const target = preview ? '1:' + cell : key;
      want.add(target);
      const ch = preview ? this.chunks.get(target) : full;
      let show = ch;
      if (!show) {
        show = lod === 1 ? this.chunks.get('0:' + cell) || this.chunks.get('2:' + cell)
          : this.chunks.get('1:' + cell);
      }
      if (show) {
        show.used = this.frameNo;
        const trim = !!(distant && show.extras && !this.matFac.transparent);
        if (trim !== show.trimmed) {
          show.mesh.geometry.setDrawRange(0, trim ? show.bodyCount : Infinity);
          show.trimmed = trim;
        }
        if (trim) trimmed++;
      }
      // 缩放来回越过阈值时先用现成详图。视距拉远、连续慢帧或停稳后再补简版。
      if (!ch && lod === 1 && R.interacting && !R.warmUntil && !load && px >= 8 &&
          show?.key.startsWith('0:') && !show.stale && this.job?.key !== target && !this.chunkJobs?.has(target)) continue;
      if (!ch || ch.stale) {
        // 每处一次只排一个任务。优先补视口中心和空白区域，再换仍有缓存兜底的模型。
        const priority = center + dd * .28 + (show?.mesh ? 36 : 0) + (lod === 2 ? 30 : 0);
        const active = this.chunkJobs?.get(target);
        queue.push({ kind:'b3', key:target, lod:preview ? 1 : lod, ci, cj,
          d:active?.data ? -.9 + Math.min(.09,priority*.0001) : this.job?.key === target || active?.gen ? -.8 : priority });
      }
    }
    if (this.stats.trimmedBlocks && !trimmed) this.geoVer++;
    this.stats.trimmedBlocks = trimmed;
    // 跟车方向上最多预建一个不可见的街区。可见任务到来或换向时立刻让出预算。
    if (R.railFocus && !queue.some(q => q.kind === 'b3') && R.cam.zoom >= 80) {
      for (const p of R.railFocus.ahead) {
        const ci = Math.floor(p.x / BCH), cj = Math.floor(p.y / BCH);
        if (ci < 0 || cj < 0 || ci * BCH >= W || cj * BCH >= H) continue;
        const key = '0:' + ci + ':' + cj;
        if (want.has(key) || this.chunks.has(key)) continue;
        want.add(key);
        queue.push({ kind:'b3', key, ci, cj, lod:0, ahead:true, d:1e5 });
        break;
      }
    }
    // 拖动/飞行时只向前预取一块。可见任务优先，沿用原有工作线程与上传预算。
    const prev=this.pan;
    this.pan={x:c.cx,y:c.cy};
    const budget = CM.frameBudget;
    if(!load && !R.railFocus && prev && this.prTier<2 && c.zoom>=40 && !queue.length && !budget?.workerPressure) {
      const dx=(c.fly?.tx??c.cx)-prev.x,dy=(c.fly?.ty??c.cy)-prev.y,len=Math.hypot(dx,dy);
      if(len>.015) {
        // 倾斜视角中第一次探测仍可能落在画内，沿运动方向找到紧邻视口的一块即可。
        const lead=Math.max(R.w,R.h)*.58/c.zoom+BCH*.55;
        for(let n=0;n<3;n++) {
          const d=(lead+n*BCH*.75)/len;
          const ci=Math.floor((c.cx+dx*d)/BCH), cj=Math.floor((c.cy+dy*d)/BCH);
          if(ci<0 || cj<0 || ci*BCH>=W || cj*BCH>=H) break;
          const key='0:'+ci+':'+cj;
          if(want.has(key)) continue;
          if(!this.chunks.has(key)) {
            want.add(key);
            queue.push({kind:'b3',key,ci,cj,lod:0,ahead:true,d:1e5});
          }
          break;
        }
      }
    }
    // 停下后允许已开始的预取用余量完成。可见任务出现或方向改变，立即让出队列。
    const aheadOK = !load && this.prTier < 2 && c.zoom >= 40 && !budget?.workerPressure;
    if (aheadOK && this.job?.ahead && !queue.length && !want.has(this.job.key)) {
      want.add(this.job.key); queue.push(this.job.ahead);
    }
    if (this.job && !want.has(this.job.key)) this.job = null;
    const spareBytes = (budget?.small ? 32 : budget?.touch ? 64 : 128) * 1024 * 1024;
    const parkedBytes = this.retainChunks(want, queue, aheadOK, spareBytes / 8);
    this.stats.chunkUploadBytes = 0;
    const cold = this.coldBlocks || (this.coldBlocks = []);
    let bytes = parkedBytes;
    this.chunks.forEach((ch, key) => {
      const on = ch.used === this.frameNo;
      if (ch.mesh && ch.mesh.visible !== on) { ch.mesh.visible = on; this.geoVer++; }
      if (!on && !want.has(key)) { bytes += ch.bytes; cold.push(ch); }
    });
    // 显示中的模型不参与淘汰。限制离屏分块占用的数组和相应显存，密集市中心按字节优先。
    if (bytes > spareBytes || (this.chunks.size > MAX_CHUNKS && cold.length > 16)) {
      cold.sort((a,b) => a.used - b.used);
      let removed = 0;
      for (const ch of cold) {
        if ((this.chunks.size <= MAX_CHUNKS * .9 || cold.length - removed <= 12) && bytes <= spareBytes * .9) break;
        bytes -= ch.bytes;
        removed++;
        this.dropChunk(ch.key);
      }
    }
    cold.length = 0;
  };
  // 未发出的快照离屏即放弃。已发出的任务无需重排，保留同一对象便于原路折返时接收。
  // 待用的结果占离屏总预算的一部分。地图、主题、年代和施工失效仍由原路径统一删除。
  View3D.prototype.retainChunks = function (want, queue, aheadOK, limit) {
    if (!this.chunkJobs?.size) return 0;
    const now = performance.now();
    const waiting = this.awayChunks || (this.awayChunks = []);
    let bytes = 0;
    for (const [key,job] of this.chunkJobs) {
      if (want.has(key)) { job.away = 0; continue; }
      if (aheadOK && job.ahead && !queue.length && !job.away) {
        want.add(key); queue.push(job.ahead); continue;
      }
      if (job.gen) { this.chunkJobs.delete(key); continue; }
      if (!job.away) job.away = now + 1500;
      if (!job.data) continue; // 在途数量不超过线程槽数
      if (now >= job.away || job.bytes > limit) this.chunkJobs.delete(key);
      else { bytes += job.bytes; waiting.push(job); }
    }
    // 超额时先淘汰最早离开的街区，避免快速折返时只剩下最远处的结果。
    if (bytes > limit || waiting.length > 4) {
      waiting.sort((a,b) => b.away - a.away);
      while (bytes > limit || waiting.length > 4) {
        const oldest = waiting.pop();
        this.chunkJobs.delete(oldest.key);
        bytes -= oldest.bytes;
      }
    }
    waiting.length = 0;
    return bytes;
  };
  function chunkBytes(data) {
    return data.pos.byteLength + data.col.byteLength + data.fac.byteLength +
      data.idx.byteLength + (data.finish?.byteLength || 0);
  }
  // 工作线程只生成数组，Three 对象和显存仍在主线程按原预算提交。
  // 失效只删除对应任务。槽位在收到上一条回复之前不会复用，快速移动也不积压消息。
  View3D.prototype.stopChunkWorkers = function (failed) {
    if (this.chunkSlots) for (const slot of this.chunkSlots) {
      slot.busy = null;
      try { slot.worker.terminate(); } catch (e) { /* 已终止 */ }
    }
    this.chunkSlots = null; this.chunkSaturated = -1;
    this.chunkJobs?.clear();
    this.chunkDisabled = !!failed;
    // 瞬时内存紧张或长时间切后台后允许再试一次。持续不支持 Worker 时保留分帧路径。
    this.chunkRetryAt = failed && !this.chunkRetried ? performance.now() + 15000 : Infinity;
    if (!failed) this.chunkRetried = false;
  };
  View3D.prototype.chunkSlot = function (R) {
    if (!this.chunkSlots) { this.chunkSlots = []; this.chunkJobs = new Map(); }
    const free = this.chunkSlots.find(s => !s.busy);
    if (free) return free;
    const nav = globalThis.navigator, budget = CM.frameBudget;
    const mobile = budget?.small || budget?.touch || nav?.maxTouchPoints > 0 || nav?.deviceMemory <= 4;
    if (this.chunkSlots.length >= (!mobile && nav?.hardwareConcurrency >= 8 ? 2 : 1)) return null;
    const url = URL.createObjectURL(new Blob([R.chunkWorkerSource()], { type:'text/javascript' }));
    let worker;
    try { worker = new Worker(url); } finally { URL.revokeObjectURL(url); }
    const slot = {worker, busy:null};
    this.chunkSlots.push(slot);
    worker.onmessage = ({data:m}) => {
      const task = slot.busy;
      if (!task || m.id !== task.id) return;
      slot.busy = null;
      if (this.chunkJobs?.get(task.key) !== task) return;
      const data = m.data, n = data?.pos?.length;
      if (!ArrayBuffer.isView(data?.pos) || n % 3 || data.col?.length !== n || data.fac?.length !== n ||
          !ArrayBuffer.isView(data.idx) || data.idx.length % 3) {
        this.stopChunkWorkers(true); return;
      }
      task.data = data;
      task.bytes = chunkBytes(data);
    };
    worker.onerror = worker.onmessageerror = e => {
      e.preventDefault?.();
      if (this.chunkSlots?.includes(slot)) this.stopChunkWorkers(true);
    };
    return slot;
  };
  View3D.prototype.prepareChunk = function (R, q, deadline, limit) {
    const jobs = this.chunkJobs;
    if (this.chunkSaturated === this.frameNo && !jobs?.has(q.key)) return null;
    let job = jobs?.get(q.key);
    if (job?.data) {
      // 尚未安装的网格留在原请求内。若本帧还没有提交，超大块也能独占一次预算。
      if (this.uploadBytes && this.uploadBytes + job.bytes > limit) return null;
      jobs.delete(q.key);
      return job.data;
    }
    const now = performance.now();
    if (this.chunkSlots?.some(s => s.busy && now - s.started > 10000)) {
      this.stopChunkWorkers(true);
      return;
    }
    if (job && !job.gen) return null;
    if (!job && this.chunkSlots && jobs.size >= this.chunkSlots.length + 1) {
      // 离屏结果不能占用可见街区的队列名额。
      let active = 0;
      for (const task of jobs.values()) if (!task.away) active++;
      if (active >= this.chunkSlots.length + 1) return null;
    }
    const slot = this.chunkSlot(R);
    if (!slot) { this.chunkSaturated = this.frameNo; return null; }
    if (!job) {
      this.chunkSerial = (this.chunkSerial || 0) + 1;
      job = { key:q.key, id:this.chunkSerial, ahead:q.ahead ? q : null, gen:R.chunkSnapshotGen(q.ci, q.cj, BCH, q.lod) };
      this.chunkJobs.set(q.key, job);
    }
    let step;
    do step = job.gen.next(); while (!step.done && performance.now() < deadline);
    if (!step.done) return false;
    job.gen = null;
    const {msg,transfer} = step.value;
    msg.id = job.id;
    slot.started = performance.now();
    slot.busy = job;
    slot.worker.postMessage(msg,transfer);
    return null;
  };
  // 网格上传在首次可见绘制时发生。按本帧上传量及待提交字节分批安装，单个大块始终能前进。
  View3D.prototype.runJob = function (R, q, deadline) {
    const THREE = this.T;
    if (this.uploadFrame !== this.frameNo) { this.uploadFrame = this.frameNo; this.uploadBytes = 0; }
    const budget = CM.frameBudget;
    const moving = (R.interacting || budget?.active) && !R.warmUntil;
    const cap = (budget?.small ? 384 : budget?.touch ? 512 : 1024) * 1024;
    const limit = !moving ? Infinity :
      (this.stats.chunkUploadBytes >= cap || budget?.workerPressure >= 2 ? cap / 2 : cap);
    if (this.uploadBytes >= limit) return null;
    let data;
    if (this.chunkDisabled && !this.job && performance.now() >= this.chunkRetryAt) {
      this.chunkDisabled = false; this.chunkRetried = true;
    }
    if (!this.job && !this.chunkDisabled && R.game.city.nativePhase == null && !R.game.city._nativeCoast &&
        typeof Worker === 'function' && typeof Blob === 'function' && typeof globalThis.URL?.createObjectURL === 'function') {
      try {
        data = this.prepareChunk(R, q, deadline, limit);
        if (data === null || data === false) return data;
      } catch (e) { this.stopChunkWorkers(true); }
    }
    if (!data) {
      if (!this.job) this.job = { key: q.key, ahead: q.ahead ? q : null, gen: R.bld3dChunkGen(q.ci, q.cj, BCH, q.lod) };
      if (this.job.key !== q.key) return false;
      data = this.job.data;
      if (!data) {
        do { const st = this.job.gen.next(); if (st.done) { data = st.value; break; } } while (performance.now() < deadline);
        if (!data) return false;
      }
      if (this.uploadBytes && this.uploadBytes + chunkBytes(data) > limit) {
        this.job.data = data;
        return null;
      }
      this.job = null;
    }
    const old = this.chunks.get(q.key);
    const bytes = chunkBytes(data);
    const ch = { key:q.key, used:this.frameNo, stale:false, mesh:null, bytes,
      bodyCount:data.bodyCount, extras:data.idx.length > data.bodyCount, trimmed:false };
    if (data.idx.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(data.pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(data.col, 3, true));
      geo.setAttribute('fac', new THREE.BufferAttribute(data.fac, 3));
      geo.setIndex(new THREE.BufferAttribute(data.idx, 1));
      const sphere = data.sphere;
      if (sphere?.length === 4 && sphere.every(Number.isFinite) && sphere[3] >= 0) {
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3]);
      } else geo.computeBoundingSphere();
      // 静态属性成组上传。按 position 首次进入显存的帧记账，离屏预取时不会误扣实际上传量。
      geo.attributes.position.onUpload(() => { this.stats.chunkUploadBytes += bytes; });
      ch.mesh = new THREE.Mesh(geo, this.matFac);
      ch.mesh.castShadow = true; ch.mesh.customDepthMaterial = this.matFacDepth; ch.mesh.visible = false;
      this.gBld.add(ch.mesh);
      this.uploadBytes += bytes;
    }
    if (old) this.disposeChunk(old);
    this.chunks.set(q.key, ch);
    return true;
  };
  View3D.prototype.disposeChunk = function (ch) {
    if (ch.mesh) {
      this.gBld.remove(ch.mesh);
      ch.mesh.geometry.dispose();
      if (ch.mesh.visible) this.geoVer++;
    }
  };
  View3D.prototype.dropChunk = function (key) { const ch = this.chunks.get(key); if (ch) { this.disposeChunk(ch); this.chunks.delete(key); } };
  // 城市局部变化：所在分块标为过期（旧网格继续显示，后台重建）
  View3D.prototype.markCells = function (cells, W) {
    if (this.ggl) this.ggl.markCells(cells, W);
    this.neighborhoods?.markCells(cells instanceof Set ? cells : new Set(cells), W);
    if (!this.chunks.size && !this.job && !this.chunkJobs?.size) return;
    // 同一批格子常在同一街区，每个受影响的块只处理一次。无关街区更新不打断当前分帧任务。
    const blocks = new Set();
    for (const c of cells) {
      const i = c % W, j = (c / W) | 0;
      const x1 = Math.floor((i + .5) / BCH), y1 = Math.floor((j + .5) / BCH);
      for (let y = Math.floor((j - .5) / BCH); y <= y1; y++)
        for (let x = Math.floor((i - .5) / BCH); x <= x1; x++) blocks.add(':' + x + ':' + y);
    }
    for (const id of blocks) for (let lod = 0; lod < 3; lod++) {
      const key = lod + id, ch = this.chunks.get(key);
      if (ch) ch.stale = true;
      if (this.job?.key === key) this.job = null;
      this.chunkJobs?.delete(key);
    }
  };
  View3D.prototype.markAllStale = function () {
    this.chunkJobs?.clear();
    this.job = null;
    this.chunks.forEach(function (ch) { ch.stale = true; });
    this.models.forEach((m, k) => this.dropModel(k));
  };

  // ---------------- 地标、地标桥、车站与机场：由程序造型生成三维网格 ----------------
  // 桥面和桥下遮住平面道路的补水面也使用当前底图配色。材质共用，只更新对应顶点。
  function tintBridge(bridge, surface) {
    if (bridge.surface === surface) return;
    const paint = (attr, start, end, hex) => {
      const rgb = U.hex2rgb(hex);
      for (let i = start; i < end; i += 3) {
        attr.array[i] = rgb[0]; attr.array[i+1] = rgb[1]; attr.array[i+2] = rgb[2];
      }
      attr.needsUpdate = true;
    };
    paint(bridge.deck, bridge.start, bridge.end, surface.road[bridge.road]);
    if (bridge.water) paint(bridge.water, 0, bridge.water.array.length, surface.ground.water);
    bridge.surface = surface;
  }
  View3D.prototype.updateModels = function (R, alpha) {
    const surface = R.th;
    const THREE = this.T, g = R.game, city = g.city, D = CM.DATA, used = new Set(), cam = this.camera.position;
    const fr = FOV * Math.PI / 180, pxAt1 = (R.h / 2) / Math.tan(fr / 2);
    const items = [];
    for (let k = 0; k < D.landmarks.length; k++) if (city.landmarkOn[k]) { const lm = D.landmarks[k]; items.push({ key: 'L' + k, x: lm.x, y: lm.y, r: Math.hypot(lm.w || 100, lm.d || 100) / CFG.CELL_M, k: k }); }
    for (const it of R.extraModels()) items.push({ key: 'X' + it.id, x: it.x, y: it.y, r: it.bbox ? Math.hypot(it.bbox[2] - it.bbox[0], it.bbox[3] - it.bbox[1]) : it.lm ? Math.hypot(it.lm.w, it.lm.d) / CFG.CELL_M / 2 + 0.3 : 2, it: it });
    // 建模节奏（v2.4 返回主菜单卡顿）：画面在动时每帧最多新建 1 个（复杂地标一个就要 8–16 ms），
    // 旧画面快照遮挡期间（R.warm）可多建几个；画面内还没建好的个数记入 modelsPending，转场等它们建完再揭开
    const warm = !!(R.warmUntil && performance.now() < R.warmUntil);
    const maxB = warm && !R.interacting ? 4 : 1;
    const deadline = performance.now() + R.core.allowance(20, 0);
    let built = 0, pending = 0;
    for (const it of items) {
      const sphere = this.sphere || (this.sphere = new THREE.Sphere());
      const lm = it.k != null ? D.landmarks[it.k] : (it.it && it.it.fac ? it.it.lm : null), modelHeight = lm ? (lm.h || 60) / CFG.CELL_M : 1;
      it.plot=R._facm?.plots?.byId.get((lm||it.it?.lm)?.id);
      if(it.plot){const [l,t,r,b]=it.plot.feature.bounds;it.x=(l+r)/2/CFG.CELL_M;it.y=(t+b)/2/CFG.CELL_M;it.r=Math.hypot(r-l,b-t)/2/CFG.CELL_M;}
      sphere.center.set(it.x, modelHeight / 2, it.y); sphere.radius = Math.hypot(it.r, modelHeight / 2) + 0.5;
      if (!this.frustum.intersectsSphere(sphere)) continue;
      const dd = Math.hypot(it.x - cam.x, cam.y, it.y - cam.z), px = pxAt1 / Math.max(0.01, dd);
      if (px * (it.r + 0.5) < 6) continue;   // 太远太小
      used.add(it.key);
      let m = this.models.get(it.key);
      // 只有在弱网超时后临时生成的地标需要重试，每帧仍遵守原有建模预算。
      if(m?.waitingPack && !CM.LandmarkPacks.loading(CM.mapId)){
        if(!CM.LandmarkPacks.get(CM.mapId,m.waitingPack))m.waitingPack=null;
        else if(built<maxB && (!built || performance.now()<deadline)){this.dropModel(it.key);m=null;}
      }
      if(m && (it.plot!==m.plot || it.plot && m.night!==!!R.th.night)){this.dropModel(it.key);m=null;}
      if(m&&lm&&CM.Models3D&&m.siteVersion!=null&&m.siteVersion!==CM.Models3D.siteVersion(R,lm)&&built<2){this.dropModel(it.key);m=null;}
      // 填海等地形变化会重新提取桥段；同一 ID 不能继续复用旧桥的几何。
      if (m && it.it && (it.it.pts || it.it.fac || it.it.lm?.kind==='terminal') && m.source!==it.it) {
        // 换月时设施列表可能换了对象。同一航站楼保持几何，仅位置或构件实际变化时重建。
        const prev=m.source?.lm, next=it.it.lm;
        if (prev && next?.kind==='terminal' && prev.id===next.id && prev.parts===next.parts &&
            prev.x===next.x && prev.y===next.y && prev.rot===next.rot && prev.stands===next.stands) m.source=it.it;
        else { this.dropModel(it.key); m=null; }
      }
      // 单个地标不可拆分，允许首个可见地标推进，超出部分从其余任务扣除。
      if (!m && built < maxB && (!built || performance.now() < deadline)) {
        const start = performance.now();
        m = this.buildModel(R, it);
        if(m && lm && !lm.fac && !m.packed && CM.LandmarkPacks?.loading(CM.mapId))m.waitingPack=lm.id;
        R.core.charge(start);
        built++;
      }
      if (!m) { pending++; continue; }
      if (m.bridgeColors) tintBridge(m.bridgeColors, surface);
      if (m.compiling) {
        for (const mat of m.compiling) {
          const program=this.r.properties.get(mat)?.currentProgram;
          if (!program?.isReady || program.isReady()) m.compiling.delete(mat);
        }
        if (m.compiling.size) { pending++;continue; }
        m.compiling=null;
      }
      for (const mat of m.ownedMaterials || []) this.setFade(mat, alpha);
      m.used = this.frameNo;
      if (!m.group.visible) { m.group.visible = true; this.geoVer++; }
      if (m.lift) { const y = m.lift * this.uTerr.value; if (m.group.position.y !== y) { m.group.position.y = y; this.geoVer++; } }   // 山上的地标随地形抬高（压平山体时一起下降）
      if (m.animate) m.animate(R);
      if (m.sparkle) this.sparkle(m, R);
      if (this.evfx) this.evfx.applyDark(m, it, this);   // 停电、灯火管制（v3.7）：地标与车站的窗光、泛光和灯带一起熄灭
    }
    this.modelsPending = pending; this.modelsAt = R.frame;
    this.models.forEach((m, k) => {
      if (used.has(k)) return;
      if (m.group.visible) { m.group.visible = false; this.geoVer++; }
      if (this.models.size > MAX_MODELS && this.frameNo - m.used > 300) this.dropModel(k);
    });
  };
  View3D.prototype.buildModel = function (R, it) {
    const THREE = this.T, night = !!R.th.night;
    const detailed = it.plot ? CM.GroundSites.model(R,it,this) : CM.Models3D && CM.Models3D.create(R, it, this);
    if (detailed) {
      detailed.group.traverse(o => {
        if (!o.isMesh || !o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m.isMeshLambertMaterial || (m.isMeshBasicMaterial && !m.transparent)) this.sight.patch(m);
        }
      });
      detailed.used=this.frameNo;detailed.source=it.it;detailed.group.name=it.key;
      if((it.k!=null||(it.it&&it.it.fac))&&R.terrainAt){detailed.lift=R.terrainAt(it.x,it.y);detailed.group.position.y=detailed.lift*this.uTerr.value;}
      this.gModel.add(detailed.group);this.models.set(it.key,detailed);this.compileModel(detailed);this.geoVer++;return detailed;
    }
    const rec = it.it ? R.model3dExtra(it.it, night) : R.model3dLandmark(it.k, night);
    const group = new THREE.Group(), m = { group: group, used: this.frameNo, source: it.it };
    const add = (o) => { group.add(o); };
    if (rec.idx.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(rec.pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(rec.col, 3, true));
      if (rec.deck) m.bridgeColors = { ...rec.deck, deck: geo.getAttribute('color') };
      geo.setIndex(new THREE.BufferAttribute(rec.idx, 1));
      let mat = this.matBld;
      if (rec.flood) {
        // 泛光：低矮的古建、教堂、宫殿由地面投光灯向上照（下亮上渐暗），高塔为塔身自带的灯光（上部略亮）
        const top = Math.max(0.2, rec.top || 0.4), fl = { value: new THREE.Vector2(top, top > 1.2 ? 1 : 0) };
        mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, emissive: new THREE.Color(rec.flood), emissiveIntensity: 0.16 });
        mat.onBeforeCompile = function (sh) {
          sh.uniforms.uFl = fl;
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFlY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlY = position.y;');
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 uFl;\nvarying float vFlY;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat flT = clamp(vFlY / uFl.x, 0.0, 1.0);\ntotalEmissiveRadiance *= uFl.y > 0.5 ? mix(0.75, 1.15, flT) : mix(1.3, 0.5, flT);');
        };
        mat.customProgramCacheKey = function () { return 'cm-flood-1'; };
        this.sight.patch(mat);
        m.ownMat = mat;
      }
      const o = new THREE.Mesh(geo, mat); o.castShadow = true; add(o);
    }
    if (rec.lpos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(rec.lpos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(rec.lcol, 3, true));
      add(new THREE.LineSegments(geo, this.matLine));
    }
    if (rec.uidx.length) {   // 不受光照的面（桥下盖住地面道路的水面）
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(rec.upos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(rec.ucol, 3, true));
      if (m.bridgeColors) m.bridgeColors.water = geo.getAttribute('color');
      geo.setIndex(new THREE.BufferAttribute(rec.uidx, 1));
      const o = new THREE.Mesh(geo, this.matUnlit); o.renderOrder = 0; add(o);
    }
    if (night && rec.widx && rec.widx.length) {   // 地标、车站的亮窗
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(rec.wpos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(rec.wcol, 3, true));
      geo.setIndex(new THREE.BufferAttribute(rec.widx, 1));
      add(new THREE.Mesh(geo, this.matWin));
    }
    // 夜间灯光：灯带（加亮线）、灯点（发光点）、亮面
    if (night && rec.glow) {
      const gl = rec.glow;
      if (gl.lpos.length) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(gl.lpos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(gl.lcol, 3, true)); const o = new THREE.LineSegments(geo, this.matGlowLine); o.renderOrder = 5; add(o); }
      if (gl.idx.length) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(gl.pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(gl.col, 3, true)); geo.setIndex(new THREE.BufferAttribute(gl.idx, 1)); const o = new THREE.Mesh(geo, this.matGlowMesh); o.renderOrder = 5; add(o); }
      if (gl.ppos.length) {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(gl.ppos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(gl.pcol, 3, true));
        const mat = this.matGlowPts.clone(); mat.size = gl.psize || 0.06; m.ownPts = mat;
        const o = new THREE.Points(geo, mat); o.renderOrder = 6; add(o);
      }
    }
    if (night && rec.sparkle) { m.sparkle = { top: rec.top, cx: rec.cx, cy: rec.cy, w: rec.halfW || 0.2 }; }
    group.traverse(function (o) { o.frustumCulled = true; });
    if (it.k != null && R.terrainAt) { m.lift = R.terrainAt(it.x, it.y); group.position.y = m.lift * this.uTerr.value; }
    this.gModel.add(group);
    this.models.set(it.key, m);
    this.compileModel(m);
    this.geoVer++;
    return m;
  };
  // 新模型的着色器在后台并行编译（v2.4）：编译完成前先不显示，第一次出现某类地标时不再整帧卡住；程序已有缓存时下一帧就显示
  View3D.prototype.compileModel = function (m) {
    if (!this.r.compile || !this.r.properties?.get) return;
    m.group.visible=false;
    // 当前 Three.js 的 compile 返回已提交的材质集合，只在模型还可见时随帧检查。
    try {
      const mats=this.r.compile(m.group,this.camera,this.scene);
      m.compiling=mats?.size && mats.delete ? mats : null;
    } catch (e) { m.compiling=null; }
  };
  // 工地塔吊（与 2D 同一数据）：塔身、吊臂（缓慢转动）、配重臂与驾驶室为细长方块，吊钩钢索为细线；夜间塔顶与臂端亮红色航空障碍灯。
  // 每帧改写一份预分配的几何（最多 40 座），不新建对象
  const CR_MAX = 60, CR_BOX = 5;   // 与 render.js craneList 的上限一致（v3.7 加了灾后重建的塔吊）
  View3D.prototype.updateCranes = function (R, night) {
    const THREE = this.T, list = R.cam.zoom >= 14 && R.agentsOn && this.gBld.visible ? R.craneList(R.view) : [];
    if (!this.crane) {
      if (!list.length) return;
      const nb = CR_MAX * CR_BOX, geo = new THREE.BufferGeometry(), idx = new Uint32Array(nb * 36);
      const F = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0];
      for (let b = 0; b < nb; b++) for (let k = 0; k < 36; k++) idx[b * 36 + k] = b * 8 + F[k];
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nb * 24), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(nb * 24), 3, true).setUsage(THREE.DynamicDrawUsage));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const mesh = new THREE.Mesh(geo, this.matBld); mesh.frustumCulled = false; mesh.castShadow = true;
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CR_MAX * 6), 3).setUsage(THREE.DynamicDrawUsage));
      const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x5a6070 })); lines.frustumCulled = false;
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CR_MAX * 6), 3).setUsage(THREE.DynamicDrawUsage));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.05, color: 0xff3b30, map: this.dotTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); pts.frustumCulled = false;
      this.gBld.add(mesh, lines, pts);
      this.crane = { mesh: mesh, lines: lines, pts: pts };
    }
    const cr = this.crane, n = list.length;
    cr.mesh.visible = cr.lines.visible = n > 0; cr.pts.visible = n > 0 && night;
    if (!n) return;
    const P = cr.mesh.geometry.attributes.position.array, C = cr.mesh.geometry.attributes.color.array, Lp = cr.lines.geometry.attributes.position.array, Pp = cr.pts.geometry.attributes.position.array;
    const yel = night ? [160, 122, 42] : [226, 167, 46], cab = night ? [120, 126, 140] : [236, 238, 242], w = Math.max(0.005, 0.9 / R.cam.zoom);
    let b = 0;
    // 长方块：沿水平方向 (ux, uz) 从 s0 到 s1，半宽 hw，高 y0..y1
    const box = function (x, z, ux, uz, s0, s1, hw, y0, y1, cl) {
      const vx = -uz * hw, vz = ux * hw, o = b * 24, ax = x + ux * s0, az = z + uz * s0, bx = x + ux * s1, bz = z + uz * s1;
      const cs = [[ax - vx, az - vz], [bx - vx, bz - vz], [bx + vx, bz + vz], [ax + vx, az + vz]];
      for (let q = 0; q < 4; q++) { P[o + q * 3] = cs[q][0]; P[o + q * 3 + 1] = y0; P[o + q * 3 + 2] = cs[q][1]; P[o + 12 + q * 3] = cs[q][0]; P[o + 12 + q * 3 + 1] = y1; P[o + 12 + q * 3 + 2] = cs[q][1]; }
      for (let q = 0; q < 8; q++) { C[o + q * 3] = cl[0]; C[o + q * 3 + 1] = cl[1]; C[o + q * 3 + 2] = cl[2]; }
      b++;
    };
    for (let i = 0; i < n; i++) {
      const k = list[i], ux = Math.cos(k.a), uz = Math.sin(k.a), h = k.h * (0.3 + 0.7 * k.fade), jl = 0.2, cl = 0.07;
      box(k.x, k.y, 1, 0, -w, w, w, 0, h, yel);                          // 塔身
      box(k.x, k.y, ux, uz, -cl, jl, w * 0.8, h, h + w * 1.6, yel);      // 吊臂与配重臂
      box(k.x, k.y, ux, uz, -cl, -cl + 0.025, w * 1.4, h - w * 2.5, h, cab);   // 配重
      box(k.x, k.y, ux, uz, w, w + 0.012, w * 1.3, h - w * 2.2, h - w * 0.2, cab);   // 驾驶室
      const hx = k.x + ux * jl * k.hook, hz = k.y + uz * jl * k.hook;
      const hoist = h * (reducedMotion() ? .65 : .65 + .136 * Math.sin((CM.agents?.vt || 0) * .006 + k.c));
      if(R.cam.zoom>62)box(hx,hz,ux,uz,-.009,.009,.006,hoist-.014,hoist,cab);
      Lp[i * 6] = hx; Lp[i * 6 + 1] = h; Lp[i * 6 + 2] = hz; Lp[i * 6 + 3] = hx; Lp[i * 6 + 4] = hoist; Lp[i * 6 + 5] = hz;
      Pp[i * 6] = k.x; Pp[i * 6 + 1] = h + w * 2; Pp[i * 6 + 2] = k.y; Pp[i * 6 + 3] = k.x + ux * jl; Pp[i * 6 + 4] = h + w; Pp[i * 6 + 5] = k.y + uz * jl;
    }
    const ga = cr.mesh.geometry.attributes;
    ga.position.needsUpdate = true; ga.color.needsUpdate = true; cr.mesh.geometry.setDrawRange(0, b * 36);
    cr.lines.geometry.attributes.position.needsUpdate = true; cr.lines.geometry.setDrawRange(0, n * 2);
    cr.pts.geometry.attributes.position.needsUpdate = true; cr.pts.geometry.setDrawRange(0, n * 2);
    cr.lines.material.color.set(night ? 0xc8c8c8 : 0x5a6070);
    if (this.frameNo % 15 === 0) this.geoVer++;   // 吊臂缓慢转动：阴影每隔一段时间更新一次
  };
  // 埃菲尔铁塔的闪灯：塔身上随机的白色亮点（每 24 秒闪 4 秒）
  View3D.prototype.sparkle = function (m, R) {
    const THREE = this.T, on = R.time % 24 < 4;
    if (!m.spPts) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(46 * 3), 3));
      const mat = new THREE.PointsMaterial({ size: 0.05, color: 0xffffff, map: this.dotTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      m.spPts = new THREE.Points(geo, mat); m.spPts.frustumCulled = false; m.group.add(m.spPts);
    }
    m.spPts.visible = on;
    if (!on) return;
    const s = m.sparkle, a = m.spPts.geometry.attributes.position.array, tk = Math.floor(R.time * 10);
    for (let q = 0; q < 46; q++) {
      const f = U.hash2(q, tk, 3), off = (U.hash2(q, tk, 5) - 0.5) * 2 * s.w * Math.pow(1 - f, 1.6), ang = U.hash2(q, tk, 7) * Math.PI * 2;
      a[q * 3] = s.cx + Math.cos(ang) * off; a[q * 3 + 1] = f * s.top; a[q * 3 + 2] = s.cy + Math.sin(ang) * off;
    }
    m.spPts.geometry.attributes.position.needsUpdate = true;
  };
  View3D.prototype.dropModel = function (k) {
    const m = this.models.get(k); if (!m) return;
    this.gModel.remove(m.group);
    const sprites = []; m.group.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.isSprite && o.material) sprites.push(o.material); });
    for (const mat of sprites) this.releaseMat(mat);
    this.releaseMat(m.ownMat); this.releaseMat(m.ownPts);
    if (m.ownedMaterials) m.ownedMaterials.forEach(mat => this.releaseMat(mat));
    if (m.spPts) this.releaseMat(m.spPts.material);
    this.models.delete(k);
    this.geoVer++;
  };
  View3D.prototype.makeDotTexture = function () {
    const THREE = this.T, c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.beginPath(); x.arc(32, 32, 14, 0, Math.PI * 2); x.fill();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.NoColorSpace;
    return tex;
  };

  // 着色器程序保留（v2.4）：释放的材质如果是某个着色器程序的最后一个使用者，three.js 会连程序一起删除，换城市、回主菜单后
  // 又从头同步编译（切换后数秒里接连出现数百毫秒的长帧）。每个程序留一份材质不释放，程序就留在缓存里，下一座城市直接复用
  View3D.prototype.releaseMat = function (mat) {
    if (!mat) return;
    const p = this.r.properties.get(mat).currentProgram, keep = this.keptMats || (this.keptMats = new Map());
    if (p && p.cacheKey && !keep.has(p.cacheKey)) { keep.set(p.cacheKey, mat); return; }
    mat.dispose();
  };

  // ---------------- 整体释放 / 重建 ----------------
  View3D.prototype.resetAll = function (keepTracks = false) {
    // 阴影目标由灯光持有，场景清空或释放渲染器并不会回收它。
    const shadow=this.sun?.shadow;
    if (shadow?.map || shadow?.mapPass) {
      shadow.dispose();
      shadow.map=shadow.mapPass=null;
    }
    this.shKey='';
    this.prTier = this.prWant = null;
    this.theme=null; // 跨图且主题相同时也要重取该图的环境光。
    this.gGround.visible=true;
    this.clearTracks();
    if (!keepTracks) {
      this.trackFrame = -1; this.trackUnderground = false;
      this.trackCompiled = this.trackCommands = this.trackBundles = this.trackSig = null;
    }
    if (this.metro) this.metro.reset();
    this.neighborhoods?.dispose(); this.neighborhoods = null; this.stats.walks = null;
    this.nearShadow = false;
    this.groundSplits=null;this.chunkLods=null;this.pan=null;this.blockView=null;
    this.wantBlocks=null;this.coldBlocks=null;this.blockSlow=this.blockLoad=this.stats.trimmedBlocks=0;
    if (this.ggl) { this.ggl.dispose(); this.ggl = null; }
    if (this.actors) this.actors.resetCity();
    // 这些效果持有本城网格、跑道和节庆布置。回菜单或换城时释放，下一次进入三维再按需创建。
    for (const key of ['fest', 'evfx', 'flights']) {
      if (this[key]) { this[key].dispose(); this[key] = undefined; }
    }
    this.job = null;
    this.stopChunkWorkers(false);
    this.tiles.forEach((tl) => { this.gGround.remove(tl.mesh); tl.mesh.geometry.dispose(); this.releaseMat(tl.mesh.material); });
    this.tiles.clear();
    this.texOf.forEach(function (t) { t.tex.dispose(); }); this.texOf.clear();
    this.chunks.forEach((ch) => this.disposeChunk(ch)); this.chunks.clear();
    this.models.forEach((m, k) => this.dropModel(k));
    this.overlays.forEach((o) => { this.gOver.remove(o.mesh); this.releaseMat(o.mesh.material); if (o.tex) o.tex.dispose(); }); this.overlays.clear();
    if (this.ovTex) { this.ovTex.dispose(); this.ovTex = null; } this.ovSrc = null;
    if (this.ov) { this.gGround.remove(this.ov); this.releaseMat(this.ovMat); this.ov = null; }
  };
  View3D.prototype.dispose = function (keepCanvas) {
    this.resetAll();
    if (this.metro) this.metro.dispose();
    if(this.actors)this.actors.dispose();
    this.uEvBlank.dispose(); this.matFacDepth.dispose();
    for (const m of [this.matBld, this.matFac, this.matUnlit, this.matWin, this.matGlowLine, this.matGlowMesh, this.matLine, this.matGlowPts, this.shadowMat]) m.dispose();
    if (this.trackMaterials) this.trackMaterials.forEach(m => m.dispose());
    if (this.crane) for (const o of [this.crane.mesh, this.crane.lines, this.crane.pts]) { o.geometry.dispose(); if (o.material !== this.matBld) o.material.dispose(); }
    if (this.keptMats) { this.keptMats.forEach(function (m) { m.dispose(); }); this.keptMats.clear(); }
    this.dotTex.dispose(); this.groundGeo.dispose(); this.r.dispose();
    if (!keepCanvas) this.cv.remove();
    this.ok = false;
  };
  CM.View3D = View3D;
})(window.CM);
