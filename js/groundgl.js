'use strict';
// 显卡矢量地面（v3.1）：三维视图的地面不再是 CPU 先画好的位图块（放大、移动到新区域时先看到拉伸的模糊块，等重绘完才清楚），
// 而是把地面要素一次性交给显卡，每帧按当前镜头直接绘制——任何缩放都清楚，也不用等。分层与 render.js drawGround 的绘制顺序一致：
//   底图（按格的地块颜色 + 平滑的山体，两张数据纹理）→ 林地 → 风景区 → 山体明暗 → 公园与公园边线 → 跑道 → 校园 / 展馆底板
//   → 岸线 → 水面（含尚未填海的旧水面）→ 河道 → 铁路（含隧道连接段）→ 城墙 → 地标与设施平面 → 支路与各级道路（路缘、路面、桥梁、隧道）
//   → 尚未成陆处盖回水面 → 未开放区域（底色与斜线，水面上不画）
// 面状要素（水面、林地、公园、风景区）按「模板计数再着色」画：先把每个环以首点为中心的扇形三角形画进模板缓冲（正面加一、背面减一，得到环绕数），
// 再在环绕数不为零处着色并清零——与 Canvas 的 nonzero 填充完全一致，湖中岛、互相重叠的水面都不需要三角化（复杂岸线三角化易出错）；地标平面等简单多边形直接三角化；线状要素每段一个实例，在屏幕空间按「线宽 = max(实际宽度, 若干像素)」展开成圆头胶囊，抗锯齿由片元着色器算距离完成，
// 远景是固定像素宽、近景是真实路宽，与原位图的线宽规则一致。随年份变化的内容不重建几何：道路通车、铁路开通、支路随街区出现
// 都由小纹理控制显隐（每段带编号，顶点着色器查表）；填海、地标、城墙、跑道等少量要素在变化时重建。
// 半透明的线（隧道、公园边线等）用模板位保证每个像素只画一次，不在接头处叠深；水面着色时留下水面位，未开放区域的斜线据此避开水面。
(function (CM) {
  const U = CM.U, LU = CM.LU;
  const CNT = 0x07, ST = { parkEdge: 0x08, tunnel: 0x10, railDash: 0x20, site: 0x40, water: 0x80 };   // 模板：低三位是面状要素的环绕数计数，其余各位标记
  const parseColor = (function () {
    const cache = new Map();
    return function (s) {
      if (Array.isArray(s)) return [s[0] / 255, s[1] / 255, s[2] / 255, s.length > 3 ? s[3] : 1];
      let c = cache.get(s); if (c) return c;
      let m;
      if ((m = /^#([0-9a-f]{6})$/i.exec(s))) { const v = parseInt(m[1], 16); c = [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 1]; }
      else if ((m = /^#([0-9a-f]{3})$/i.exec(s))) { const h = m[1]; c = [parseInt(h[0] + h[0], 16) / 255, parseInt(h[1] + h[1], 16) / 255, parseInt(h[2] + h[2], 16) / 255, 1]; }
      else if ((m = /^rgba?\(([^)]+)\)$/i.exec(s))) { const p = m[1].split(',').map(function (x) { return parseFloat(x); }); c = [p[0] / 255, p[1] / 255, p[2] / 255, p.length > 3 ? p[3] : 1]; }
      else c = [1, 0, 1, 1];
      cache.set(s, c); return c;
    };
  })();

  // ---------------- 着色器 ----------------
  const POLY_VS = [
    '#ifdef VCOL', 'attribute vec4 vcol; varying vec4 vC; varying vec2 vPlot;', '#endif',
    '#include <fog_pars_vertex>',
    'void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;',
    '#ifdef VCOL', ' vC = vcol; vPlot=position.xz;', '#endif',
    '#include <fog_vertex>', '}'].join('\n');
  const POLY_FS = [
    'uniform vec4 uColor; uniform float uAlpha;',
    '#ifdef VCOL', 'varying vec4 vC;varying vec2 vPlot;uniform float uDetail;uniform sampler2D uGrain;', '#endif',
    '#include <fog_pars_fragment>',
    'void main(){ vec4 c = uColor;',
    '#ifdef VCOL', ' c *= vC;',
    '#ifdef PLOT',
    ' if(uDetail>0.) {',
    '   float grass = smoothstep(.019,.064,c.g-c.r);',
    '   vec3 noise=texture2D(uGrain,vPlot*.36).rgb-.5;',
    '   float tone=dot(noise,vec3(.085,.065,.062));',
    '   c.rgb *= 1.+tone*(.31+.93*grass)-grass*.036;',
    ' }',
    '#endif', '#endif',
    ' c.a *= uAlpha; if (c.a < 0.004) discard; gl_FragColor = c;',
    '#include <fog_fragment>', '}'].join('\n');
  // 水面（v3.3）：与 POLY 相同的单色填充，再叠一层很轻的流动波纹——两组斜向正弦交织，振幅约 ±2% 亮度，波长约 80–130 m；
  // 一个像素覆盖的距离超过波长的约四分之一（镜头拉远）时淡出，不闪烁；「减少动态效果」时静止（uTime 不变）
  const WATER_VS = [
    'varying vec2 vW;',
    '#include <fog_pars_vertex>',
    'void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;',
    '#include <fog_vertex>', '}'].join('\n');
  const WATER_FS = [
    'uniform vec4 uColor; uniform float uAlpha; uniform float uTime; uniform float uRip; varying vec2 vW;',
    '#include <fog_pars_fragment>',
    'void main(){ vec4 c = uColor;',
    ' float px = length(fwidth(vW)), fade = 1.0 - smoothstep(0.025, 0.07, px);',
    ' if (fade > 0.0 && uRip > 0.0) {',
    '  float w1 = sin(dot(vW, vec2(17.0, 9.0)) + uTime * 0.9), w2 = sin(dot(vW, vec2(-7.0, 13.0)) - uTime * 0.7 + 1.7), w3 = sin(dot(vW, vec2(11.5, -9.5)) + uTime * 0.45 + 0.6);',
    '  c.rgb *= 1.0 + (w1 * w2 * 0.6 + w3 * 0.4) * uRip * fade; }',
    ' c.a *= uAlpha; if (c.a < 0.004) discard; gl_FragColor = c;',
    '#include <fog_fragment>', '}'].join('\n');
  // 线段实例：屏幕空间展开成胶囊；线宽（设备像素）= max(uWP × uLW, 实际宽度 / 每像素的世界长度)。vHW 为实际半宽（世界长度），
  // 沿投影线段插值世界到像素的比例。使用中心线端点，胶囊外扩的顶点不参与线宽计算。
  const LINE_VS = [
    'attribute vec2 corner; attribute vec4 iAB; attribute vec3 iX;',
    'uniform vec2 uRes; uniform float uLW; uniform float uTanH; uniform float uNear; uniform float uWW; uniform float uWP;',
    'uniform int uVis; uniform sampler2D uFlags; uniform int uFlagsW;',
    'varying vec2 vSA; varying vec2 vSB; varying float vHW; varying float vS0; varying float vLen; varying vec2 vInvWpp;',
    '#include <fog_pars_vertex>',
    'void main(){',
    ' if (uVis > 0) { int k = int(iX.y + 0.5); vec4 f = texelFetch(uFlags, ivec2(k % uFlagsW, k / uFlagsW), 0); if ((uVis == 1 ? f.a : f.r) < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } }',
    ' vec4 va = modelViewMatrix * vec4(iAB.x, 0.0, iAB.y, 1.0), vb = modelViewMatrix * vec4(iAB.z, 0.0, iAB.w, 1.0);',
    ' bool persp = projectionMatrix[2][3] == -1.0; float first = 0.0, last = 1.0;',
    ' if (persp) { float nz = uNear * 1.02, za = -va.z, zb = -vb.z;',
    '  if (za < nz && zb < nz) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }',
    '  if (za < nz) { first = (nz - za) / (zb - za); va = mix(va, vb, first); }',
    '  else if (zb < nz) { last = (nz - za) / (zb - za); vb = mix(va, vb, last); } }',
    ' vec4 ca = projectionMatrix * va, cb = projectionMatrix * vb;',
    ' vec2 sa = (ca.xy / ca.w * 0.5 + 0.5) * uRes, sb = (cb.xy / cb.w * 0.5 + 0.5) * uRes;',
    ' vec2 d = sb - sa; float L = length(d); vec2 t = L > 1e-4 ? d / L : vec2(1.0, 0.0); vec2 n = vec2(-t.y, t.x);',
    ' float wa = persp ? 2.0 * ca.w * uTanH / uRes.y : 2.0 / (projectionMatrix[1][1] * uRes.y), wb = persp ? 2.0 * cb.w * uTanH / uRes.y : wa;',
    ' float ww = iX.z < 0.0 ? uWW * (-iX.z) : max(uWW, iX.z), pw = uWP * uLW * 0.5;',
    ' float ha = max(pw, ww * 0.5 / wa), hb = max(pw, ww * 0.5 / wb), hw = min(max(ha, hb), max(uRes.x, uRes.y) * 2.0) + 1.0;',
    ' bool atB = corner.x > 0.0; vec4 c = atB ? cb : ca; vec2 sp = (atB ? sb : sa) + (t * corner.x + n * corner.y) * hw;',
    ' gl_Position = vec4((sp / uRes * 2.0 - 1.0) * c.w, c.z, c.w);',
    ' float fullLen = length(iAB.zw - iAB.xy);',
    ' vSA = sa; vSB = sb; vHW = ww * 0.5; vS0 = iX.x + first * fullLen; vLen = (last - first) * fullLen; vInvWpp = vec2(1.0 / wa, 1.0 / wb);',
    ' vec4 mvPosition = atB ? vb : va;',
    '#include <fog_vertex>', '}'].join('\n');
  const LINE_FS = [
    'uniform vec4 uColor; uniform float uAlpha; uniform vec4 uDash; uniform vec2 uFade; uniform float uButt; uniform float uPPC; uniform float uWP; uniform float uLW;',
    'uniform float uRoad; uniform float uDetail; uniform float uNight; uniform sampler2D uGrain;',
    'varying vec2 vSA; varying vec2 vSB; varying float vHW; varying float vS0; varying float vLen; varying vec2 vInvWpp;',
    '#include <fog_pars_fragment>',
    'void main(){',
    ' vec2 p = gl_FragCoord.xy, ab = vSB - vSA; float L2 = dot(ab, ab), h = L2 > 1e-6 ? dot(p - vSA, ab) / L2 : 0.0;',
    ' if (uButt > 0.5 && (h < 0.0 || h > 1.0)) discard;',
    ' float hc = clamp(h, 0.0, 1.0), d = length(p - vSA - ab * hc);',
    ' float invWpp = mix(vInvWpp.x, vInvWpp.y, hc);',
    ' float hw = max(uWP * uLW * 0.5, vHW * invWpp);',
    ' float a = clamp(hw + 0.5 - d, 0.0, 1.0); if (hw < 0.5) a *= hw * 2.0;',
    ' float ppc = uPPC * invWpp;',   // 每格像素（按原位图级别的口径）
    ' if (uFade.y > 0.0) a *= smoothstep(uFade.x, uFade.y, ppc);',
    ' if (uDash.w > 0.5 && ppc >= uDash.z) { float s = vS0 + vLen * hc * vInvWpp.y / invWpp; if (mod(s, uDash.x + uDash.y) > uDash.x) discard; }',
    ' a *= uColor.a * uAlpha; if (a < 0.004) discard;',
    ' vec3 col = uColor.rgb;',
    ' if (uDetail > 0.0 && uRoad < 0.0) a *= 0.29 * (1.0 - smoothstep(0.01,0.71,d/max(hw,0.5)));',
    ' gl_FragColor = vec4(col, a);',
    '#include <fog_fragment>', '}'].join('\n');
  // 道路占地在水平面内展开。道路两侧的顶点共用折点的斜切线，再交给相机投影。
  // iSeam.xy 是首尾斜率的一半，zw 存两端到路口的剩余距离，负号表示有同向续段。
  const PAVE_VS = `
    attribute vec2 corner;
    attribute vec4 iAB, iSeam;
    attribute vec3 iX;
    uniform int uVis, uFlagsW;
    uniform sampler2D uFlags;
    uniform float uLW, uTanH, uNear, uWW, uWP, uRim, uPass, uDeck, uDetail;
    uniform vec2 uRes, uCast;
    varying vec4 vSurf, vMet, vPorts;
    varying vec3 vGround;
    #include <fog_pars_vertex>
    void main(){
      int k=int(iX.y+.5);
      vec4 flag=texelFetch(uFlags,ivec2(k%uFlagsW,k/uFlagsW),0);
      if((uVis==1 ? flag.a : flag.r)<.5 || (uVis==2 && flag.a>.5)){
        gl_Position=vec4(2.,2.,2.,1.);return;
      }
      bool end=corner.x>0.;
      vec2 p=end ? iAB.zw : iAB.xy, t=iAB.zw-iAB.xy;
      float len=max(.000001,length(t));
      t/=len;
      vec2 n=vec2(-t.y,t.x);
      vec4 v=modelViewMatrix*vec4(p.x,0.,p.y,1.);
      float px=projectionMatrix[2][3]==-1. ? 2.*max(uNear,-v.z)*uTanH/uRes.y : 2./(projectionMatrix[1][1]*uRes.y);
      float h=max(.5*uWP*uLW*px,.5*uWW*iX.z);
      float rim=max(uRim,.43*uLW*px);
      float occlusion=(uDeck>.5 && uDetail>0.) ? .035*smoothstep(16.,90.,1./px) : 0.;
      float w=h+((uPass==0. || uDeck>.5)?rim:0.)+occlusion;
      float side=corner.y*(w+min(.013,px*1.45));
      float slope=2.*(end ? iSeam.y : iSeam.x);
      float along=clamp(slope*side,-len*.47,len*.47);
      // 只留少量搭接余量。路端为平口，衔接处不会多出横向封边。
      float port=end ? iSeam.w : iSeam.z;
      if(port>=0. && port<.00001)along+=corner.x*min(h*.22+px*.3,len*.2);
      else along+=corner.x*min(px*.05,len*.025);
      vec2 q=p+side*n+along*t;
      float pos=(end?len:0.)+along;
      vec2 gap=abs(iSeam.zw)*.25+vec2(pos,len-pos);
      vPorts=vec4(uVis==2?floor(flag.gb*255.+.5):vec2(0.),step(vec2(0.),-iSeam.zw-vec2(.00001)));

      vGround=vec3(q,dot(normalize(n+slope*t),normalize(uCast)));
      vSurf=vec4(side,h,iX.x+pos,rim);
      vMet=vec4(gap,px,iX.z);
      vec4 mvPosition=modelViewMatrix*vec4(q.x,0.,q.y,1.);
      gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
    }`;
  const LOCAL_ROAD_FADE = 14;
  const PAVE_FS = `
    uniform vec4 uColor, uMedian, uRail;
    uniform float uAlpha, uNight, uRoad, uPass, uDeck, uPPC, uDetail;
    uniform sampler2D uGrain;
    varying vec4 vSurf, vMet, vPorts;
    varying vec3 vGround;
    #include <fog_pars_fragment>
    float band(float d,float w,float px){
      return (1.-smoothstep(max(0.,w-px*.48),w+px*.58,abs(d)))*min(1.,2.*w/px);
    }
    void main(){
      float dist=abs(vSurf.x), h=vSurf.y, along=vSurf.z, rim=vSurf.w;
      float px=max(.00001,fwidth(vSurf.x)), ppc=uPPC/vMet.z;
      float inside=h-dist;
      vec2 gaps=vMet.xy+vPorts.zw*.25;
      float endDist=min(gaps.x,gaps.y);
      float show=smoothstep(2.2,6.0,h/px);
      float a=uAlpha*uColor.a;
      vec3 col=uColor.rgb;
      if(uRoad<.5)a*=smoothstep(${LOCAL_ROAD_FADE}.,20.,ppc);
      float throat=smoothstep(.005,.074,endDist);
      float crossing=0.;
      if(uDetail>0. && show>0. && (vPorts.x+vPorts.y)>.5){
        for(int i=0;i<2;i++){
          float code=vPorts[i],s=vMet[i];
          if(code>127.){
            if((code>=192.)==(vSurf.x>0.)){
              float merge=mod(code,64.)*.004;
              throat*=smoothstep(merge-.019,merge+.036,s);
            }
          }else if(code>.5){
            float setback=code*.001+.012;
            throat*=smoothstep(setback+.008,setback+.027,s);
            crossing=max(crossing,1.-smoothstep(.0048,.0075,abs(s-setback)));
          }
        }
      }
      float lit=sign(vSurf.x)*vGround.z;
      float edge=inside+((uPass==0. || uDeck>.5)?rim:0.);
      float cover=smoothstep(-.56,.56,edge/px);
      // 每层桥的阴影、护栏和行车面一起绘制，上层的侧影也能落在下层桥面上。
      float shade=0.;
      if(uDeck>.5 && uDetail>0.){
        float sideShadow=.019*max(lit,0.)+.002;
        float shadowBand=1.-smoothstep(sideShadow-.005,sideShadow+.011,-edge);
        float contact=1.-smoothstep(0.,.0065,-edge);
        shade=(shadowBand*.34+contact*.29)*mix(1.,.56,uNight)*throat*smoothstep(23.,115.,ppc);
      }
      float mask=cover+(1.-cover)*shade;
      a*=mask;
      if(a<.004)discard;
      if(uDetail>0. && show>0.){
        float outer=dist/max(.0001,h);
        float vis=show*uDetail;
        if(uPass==0.){
          // 侧石、排水槽。紧贴路面，背光侧略暗。
          float x=clamp(-inside/rim,0.,1.);
          float lip=.83+.22*smoothstep(.06,.32,x)-.19*smoothstep(.65,.95,x)-.074*lit;
          col*=mix(1.,lip,vis);
        }else{
          vec3 grit=texture2D(uGrain,vGround.xy*1.47).rgb;
          float sand=texture2D(uGrain,vGround.xy*5.7).b;
          bool single=vMet.w<.86;
          bool ramp=uRoad>.5 && uRoad<1.5;
          bool express=uRoad>3.5;
          float lanes=ramp ? 1. : express ? (single?3.:6.) : uRoad>2.5 ? (single?2.:4.) : (single?1.:2.);
          float track=abs(fract((vSurf.x/h+1.)*.5*lanes)-.5);
          float wheel=1.-smoothstep(.01,.17,abs(track-.216));
          float light=(grit.g-.5)*.105+(grit.b-.5)*.082+(sand-.5)*.125;
          float gutter=1.-smoothstep(.0005,.004,inside);
          col*=1.+vis*(light-.045*wheel-.025-.058*smoothstep(.76,1.,outer)-.16*gutter*throat);
          if(uRoad>.5){
            float ink=max(.00042,min(.00092,.26*px));
            float laneWidth=1.80*h/lanes;
            float t=abs(fract((vSurf.x/h/1.8+.5)*lanes+.5)-.5);
            float divider=band(t*laneWidth,ink,px);
            float dash=1.-smoothstep(.146,.212,abs(fract(along/(express?.058:.038))-.5));
            float border=band(inside-min(.0029,.13*h),ink,px);
            float center=(!single&&!ramp)?band(dist,ink*1.13,px):0.;
            float dashLines=lanes<1.5?0.:divider*dash*(1.-smoothstep(.72,.89,outer));
            float paint=max(border*(ramp?.69:.54),dashLines*.86);
            vec3 white=mix(vec3(.93,.927,.88),vec3(.91,.83,.64),uNight);
            vec3 yellow=mix(vec3(.97,.81,.43),vec3(.99,.67,.24),uNight);
            col=mix(col,white,paint*vis*throat);
            col=mix(col,yellow,center*vis*.62*throat);
            if(crossing>0.){
              float stripe=abs(fract(vSurf.x/.0046+.5)-.5);
              float zebra=(1.-smoothstep(.12,.33,stripe))*smoothstep(220.,480.,ppc);
              col=mix(col,white,zebra*vis*crossing*.8*smoothstep(.001,.004,inside));
            }
          }
        }
      }else if(uPass>0. && uRoad>3.5 && vMet.w>.86 && uDetail==0.){
        col=mix(col,uMedian.rgb,uMedian.a*band(dist,.55*px,px)*smoothstep(30.,40.,ppc));
      }
      if(uDeck>.5){
        vec3 rail=uRail.rgb;
        float lip=1.-smoothstep(-.48,.48,inside/px);
        if(uDetail>0.) {
          float x=clamp(-inside/rim,0.,1.);
          float top=1.-smoothstep(.15,.39,abs(x-.41));
          rail*=mix(.84,.52+top*.6-.14*lit,show);
          lip*=throat;
          col*=1.-show*throat*(.13+.086*lit)*(1.-smoothstep(.0002,.0055,inside));
        }
        col=mix(col,rail,lip);
        col=mix(vec3(.07,.086,.113),col,cover/max(mask,.001));
      }
      gl_FragColor=vec4(col,a);
      #include <fog_fragment>
    }`;
  // 底图：按格的地块颜色（最近点取样，格子边缘清楚）+ 山体（线性取样，边缘柔和）。全图方块是单位方块按地图尺寸缩放，本地坐标即纹理坐标
  const BASE_VS = ['varying vec2 vUv; uniform vec2 uSize;', '#include <fog_pars_vertex>',
    'void main(){ vUv = position.xz; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;', '#include <fog_vertex>', '}'].join('\n');
  // 林地、自然保护区与公园由原模板界定，在同一张小纹理上取不同尺度的林冠和草甸。
  const GREEN_FS = [
    'uniform vec4 uColor; uniform float uAlpha; uniform sampler2D uGrain; uniform float uDetail; varying vec2 vW;',
    '#include <fog_pars_fragment>',
    'void main(){ vec4 c = uColor;',
    ' if (uDetail > 0.0) {',
    '   vec3 m = texture2D(uGrain, vW * 0.24).rgb;',
    '   float canopy = texture2D(uGrain, vec2(vW.y,-vW.x) * 0.48).g;',
    '   float shade = 0.124*(m.r-0.5) + uDetail*(0.108*(canopy-0.5)+0.077*(m.b-0.5));',
    '   c.rgb *= 1.0 + shade; c.r += 0.046*(m.g-0.5);',
    ' }',
    ' c.a *= uAlpha; if (c.a < 0.004) discard; gl_FragColor = c;',
    '#include <fog_fragment>', '}'].join('\n');
  const BASE_FS = ['uniform sampler2D uGrain; uniform float uDetail; uniform vec2 uSize; uniform sampler2D uCells; uniform sampler2D uHill; uniform float uAlpha; uniform float uHillOn; varying vec2 vUv;', '#include <fog_pars_fragment>',
    'void main(){ vec4 cell = texture2D(uCells, vUv); vec3 c = cell.rgb; float green = 1.0 - cell.a;',
    ' if (uHillOn > 0.5) { vec4 h = texture2D(uHill, vUv); c = mix(c, h.rgb, h.a); green = max(green, h.a); }',
    ' if (uDetail > 0.0) {',
    '   vec2 p = vUv*uSize; vec3 m = texture2D(uGrain, p*0.18).rgb;',
    '   vec2 f = p*37.; vec2 fw = max(fwidth(f),vec2(.001));',
    '   vec2 joints = (1.-smoothstep(vec2(0.),fw+.035,abs(fract(f+.5)-.5)))*(1.-smoothstep(vec2(.15),vec2(.46),fw));',
    '   float paved = (1.-green)*(.021*max(joints.x,joints.y)+.055*(texture2D(uGrain,p*.78).b-.5));',
    '   c *= 1.0 + (0.06+green*0.094)*(m.r-0.5) + uDetail*(0.067+0.025*green)*(m.g + m.b - 1.0) - paved;',
    ' }',
    ' gl_FragColor = vec4(c, uAlpha);', '#include <fog_fragment>', '}'].join('\n');
  // 未开放区域：平滑掩膜 × （底色 + 斜线）；斜线为 x + y = 0.6n 的细线，宽 max(1 像素, 0.04 格)
  const LOCK_FS = ['uniform sampler2D uLock; uniform vec4 uFill; uniform vec4 uHatch; uniform float uAlpha; uniform vec2 uSize; varying vec2 vUv;', '#include <fog_pars_fragment>',
    'void main(){ float m = texture(uLock, vUv).r; if (m < 0.004) discard;',
    ' vec2 w = vUv * uSize; float px = length(fwidth(w)) * 0.7071;',
    ' float f = abs(fract((w.x + w.y) / 0.6 + 0.5) - 0.5) * 0.6 * 0.7071, hw = max(px, 0.04) * 0.5;',
    ' float ha = (1.0 - smoothstep(hw - px * 0.5, hw + px * 0.5, f)) * uHatch.a, fa = uFill.a;',
    ' float oa = ha + fa * (1.0 - ha); vec3 rgb = oa > 0.0 ? (uHatch.rgb * ha + uFill.rgb * fa * (1.0 - ha)) / oa : uFill.rgb;',
    ' gl_FragColor = vec4(rgb, oa * m * uAlpha);', '#include <fog_fragment>', '}'].join('\n');

  // ---------------- 几何构建 ----------------
  function ringArea(p) { let a = 0; for (let k = 0, n = p.length; k < n; k += 2) { const m = (k + 2) % n; a += p[k] * p[m + 1] - p[m] * p[k + 1]; } return a / 2; }
  function inRing(p, x, y) {
    let c = false;
    for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2) { const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
    return c;
  }
  // 面：位置 (x, 0, y)、可选的顶点颜色、三角形索引
  function PolyBuf(vcol) { this.pos = []; this.idx = []; this.col = vcol ? [] : null; this.n = 0; }
  PolyBuf.prototype.ring = function (contour, holes, rgba) {
    const T = window.THREE, toV = function (p) { const o = []; for (let k = 0; k + 1 < p.length; k += 2) o.push(new T.Vector2(p[k], p[k + 1])); return o; };
    const c = toV(contour), hs = holes.map(toV);
    if (c.length < 3) return;
    let faces;
    try { faces = T.ShapeUtils.triangulateShape(c, hs); } catch (e) { return; }
    const base = this.n, all = c.concat.apply(c, hs);
    for (const v of all) { this.pos.push(v.x, 0, v.y); if (this.col) this.col.push(rgba[0], rgba[1], rgba[2], rgba[3]); }
    this.n += all.length;
    for (const f of faces) this.idx.push(base + f[0], base + f[1], base + f[2]);
  };
  PolyBuf.prototype.feature = function (f, rgba) {
    const outers = [], holes = [];
    for (const r of f.rings) (r.outer ? outers : holes).push(r.p);
    const groups = outers.map(function (p) { return { p: p, h: [], a: Math.abs(ringArea(p)) }; });
    for (const h of holes) {
      let best = null; for (const g of groups) if ((!best || g.a < best.a) && inRing(g.p, h[0], h[1])) best = g;
      if (best) best.h.push(h);
    }
    for (const g of groups) this.ring(g.p, g.h, rgba);
  };
  PolyBuf.prototype.quad = function (pts, rgba) {   // 凸多边形扇形三角化（地标平面、底板）
    if (pts.length < 3) return;
    const base = this.n;
    for (const p of pts) { this.pos.push(p[0], 0, p[1]); if (this.col) this.col.push(rgba[0], rgba[1], rgba[2], rgba[3]); }
    this.n += pts.length;
    for (let k = 1; k + 1 < pts.length; k++) this.idx.push(base, base + k, base + k + 1);
  };
  PolyBuf.prototype.geometry = function () {
    const T = window.THREE, g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(this.pos), 3));
    if (this.col) g.setAttribute('vcol', new T.BufferAttribute(new Uint8Array(this.col.map(function (v) { return Math.round(v * 255); })), 4, true));
    g.setIndex(this.n > 65535 ? new T.BufferAttribute(new Uint32Array(this.idx), 1) : new T.BufferAttribute(new Uint16Array(this.idx), 1));
    return g;
  };
  // 面（模板计数用）：每个环以首点为中心的扇形三角形
  function FanBuf() { this.pos = []; this.idx = []; this.n = 0; }
  FanBuf.prototype.ring = function (p) { const n = p.length >> 1; if (n < 3) return; const b = this.n; for (let k = 0; k < n; k++) this.pos.push(p[2 * k], 0, p[2 * k + 1]); this.n += n; for (let k = 1; k + 1 < n; k++) this.idx.push(b, b + k, b + k + 1); };
  FanBuf.prototype.feature = function (f) { for (const r of f.rings) this.ring(r.p); };
  FanBuf.prototype.geometry = PolyBuf.prototype.geometry;
  // 完整要素（含内环）沿地图分行写入同一份扇形索引。只保留分区的索引范围和真实边界，
  // 跨区河湖不切开；三个模板阶段始终使用同一组范围，避免孔洞、重叠水面和边缘接缝。
  function groundPolygons(feats, filter, tiled) {
    const buf = new FanBuf(), bins = new Map(), span = 24;
    for (const f of feats || []) {
      if (filter && !filter(f)) continue;
      const b = f.bbox;
      if (!tiled || !b) { buf.feature(f); continue; }
      const col = Math.floor((b[0] + b[2]) / (2 * span)), row = Math.floor((b[1] + b[3]) / (2 * span));
      const id = row * 4096 + ((row & 1) ? -col : col);
      let bin = bins.get(id);
      if (!bin) bins.set(id, bin = { id, features: [] });
      bin.features.push(f);
    }
    const tiles = [];
    if (buf.n) tiles.push({ start: 0, end: buf.idx.length }); // 缺边界数据时保留
    for (const bin of Array.from(bins.values()).sort((a,b) => a.id - b.id)) {
      const start = buf.idx.length;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const f of bin.features) {
        buf.feature(f);
        const b = f.bbox;
        x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]);
        x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
      }
      if (buf.idx.length > start) tiles.push({ start, end: buf.idx.length, x0, y0, x1, y1 });
    }
    if (!buf.n) return null;
    const geo = buf.geometry();
    if (tiles.length > 1 && buf.idx.length > 6000) {
      indexPolygons(tiles);
      geo.groundTiles = tiles;
      geo.addGroup(0, buf.idx.length, 0);
    }
    return geo;
  }
  // 每六个连续面块记录一次联合包围盒。只跳过整段都在视锥外的区域，
  // 不重排扇形索引。跨区水面按完整范围入索引，缺边界的要素始终保留。
  function indexPolygons(tiles) {
    if (tiles.length < 12) return;
    for (let i = 0; i < tiles.length;) {
      const tile = tiles[i++];
      if (tile.x0 == null) continue;
      const span = tile.span = { x0:tile.x0, y0:tile.y0, x1:tile.x1, y1:tile.y1 };
      const end = Math.min(i + 5, tiles.length);
      while (i < end && tiles[i].x0 != null) extendBounds(span, tiles[i++]);
      span.next = i;
    }
  }
  function extendBounds(a, b) {
    a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0);
    a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1);
  }
  // 地面位于 y=0。取每个平面朝内最远的角做保守检测；留出像素宽道路和边界误差。
  function inGroundView(planes, b, pad) {
    for (let i = 0; i < 6; i++) {
      const p = planes[i], x = p.normal.x, z = p.normal.z;
      if (x * (x > 0 ? b.x1 : b.x0) + z * (z > 0 ? b.y1 : b.y0) + p.constant < -pad) return false;
    }
    return true;
  }
  // 同一扇形缓冲的连续可见区间合并提交。相邻区间间隔很小时，一并画掉比增加三次绘制更省。
  function selectPolygons(geo, planes) {
    const groups = geo.groups;
    let count = 0, prev = null;
    const tiles = geo.groundTiles;
    for (let i = 0; i < tiles.length;) {
      const tile = tiles[i++];
      if (planes && tile.span && !inGroundView(planes, tile.span, .01)) { i = tile.span.next; continue; }
      if (planes && tile.x0 != null && !inGroundView(planes, tile, .01)) continue;
      if (prev && tile.start - prev.start - prev.count <= 1200) {
        prev.count = tile.end - prev.start;
        continue;
      }
      prev = groups[count] || (groups[count] = { start: 0, count: 0, materialIndex: 0 });
      prev.start = tile.start;
      prev.count = tile.end - tile.start;
      count++;
    }
    groups.length = count;
  }
  // 线：每段 (ax, ay, bx, by) + (起点沿线距离, 编号, 实际宽度)
  function LineBuf() { this.ab = []; this.x = []; }
  LineBuf.prototype.poly = function (p, key, w, closed) {
    const n = p.length >> 1; if (n < 2) return;
    let s = 0;
    const m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % n, ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
      const L = Math.hypot(bx - ax, by - ay); if (L < 1e-5) continue;
      this.ab.push(ax, ay, bx, by); this.x.push(s, key || 0, w || 0); s += L;
    }
  };
  LineBuf.prototype.seg = function (ax, ay, bx, by, key, w, s0) { this.ab.push(ax, ay, bx, by); this.x.push(s0 || 0, key || 0, w || 0); };
  // 道路的路缘、路面、桥下阴影共用实例。每段增加四个 16 位数，不为路面生成独立三维模型。
  LineBuf.prototype.pave = function(p,k,scale,first,last,city) {
    if(!this.seams)this.seams=[];
    let total=0;
    const end=p.length-2, head=Number.isFinite(first),tail=Number.isFinite(last);
    if(!tail)for(let i=0;i<end;i+=2)total+=Math.hypot(p[i+2]-p[i],p[i+3]-p[i+1]);
    let m0=head?first:0,s=0;
    for(let i=0;i<end;i+=2) {
      const x=p[i],y=p[i+1],u=p[i+2],v=p[i+3],dx=u-x,dy=v-y,L=Math.hypot(dx,dy);
      if(L<1e-5)continue;
      let m1=tail?last:0;
      if(i+2<end){
        const a=p[i+4]-u,b=p[i+5]-v,den=L*Math.hypot(a,b)+dx*a+dy*b;
        m1=den>1e-8 ? Math.max(-1.6,Math.min(1.6,(a*dy-b*dx)/den)) : 0;
      }
      const id=city?city.cellAt((x+u)*.5,(y+v)*.5):k;
      if(id>=0){
        this.seg(x,y,u,v,id,scale,s);
        this.seams.push(m0*16383,m1*16383,
          (head?-1:1)*Math.min(32767,(head?1:0)+s*131068),
          (tail?-1:1)*Math.min(32767,(tail?1:0)+Math.max(0,total-s-L)*131068));
      }
      m0=-m1;s+=L;
    }
  };
  LineBuf.prototype.count = function () { return this.x.length / 3; };
  // 分块（v3.2 性能）：按线段中点切成 size×size 格的块，每块一份几何并带包围球，画面外的块由渲染器跳过（视锥裁剪）。
  // 以前一个图层是一整张全图网格，巴黎这类道路多的地图每帧要处理约 350 万个三角形，不论镜头看多大一块。
  // 结果缓存在本缓冲上：同一缓冲的衬边与路面两层共用这几份几何（显存减半）
  LineBuf.prototype.tiles = function (size) {
    if (this._tiles) return this._tiles;
    const T = window.THREE, by = new Map(), ab = this.ab, x = this.x, n = this.count();
    for (let i = 0; i < n; i++) {
      const ax = ab[4 * i], ay = ab[4 * i + 1], bx = ab[4 * i + 2], by2 = ab[4 * i + 3], k = Math.floor((ax + bx) / 2 / size) + ',' + Math.floor((ay + by2) / 2 / size);
      let t = by.get(k); if (!t) by.set(k, t = { cell:k, ab: [], x: [], x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
      if(this.seams) {
        if(!t.seams)t.seams=[];
        t.seams.push(this.seams[4*i],this.seams[4*i+1],this.seams[4*i+2],this.seams[4*i+3]);
      }
      t.ab.push(ax, ay, bx, by2); t.x.push(x[3 * i], x[3 * i + 1], x[3 * i + 2]);
      t.x0 = Math.min(t.x0, ax, bx); t.y0 = Math.min(t.y0, ay, by2); t.x1 = Math.max(t.x1, ax, bx); t.y1 = Math.max(t.y1, ay, by2);
    }
    this._tiles = Array.from(by.values()).map(function (t) {
      const b = new LineBuf(); b.ab = t.ab; b.x = t.x;b.seams=t.seams; const g = b.geometry();
      g.groundTile = { cell:t.cell, x0:t.x0, y0:t.y0, x1:t.x1, y1:t.y1 };
      g.boundingSphere = new T.Sphere(new T.Vector3((t.x0 + t.x1) / 2, 0, (t.y0 + t.y1) / 2), Math.hypot(t.x1 - t.x0, t.y1 - t.y0) / 2 + 1);   // 线宽按屏幕像素，留 1 格余量
      return g;
    });
    return this._tiles;
  };
  LineBuf.prototype.geometry = function () {
    const T = window.THREE, g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(12), 3));
    g.setAttribute('corner', new T.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iAB', new T.InstancedBufferAttribute(new Float32Array(this.ab), 4));
    g.setAttribute('iX', new T.InstancedBufferAttribute(new Float32Array(this.x), 3));
    if(this.seams)g.setAttribute('iSeam',new T.InstancedBufferAttribute(new Int16Array(this.seams),4,true));
    g.instanceCount = this.count();
    return g;
  };
  // 记录 Canvas 2D 调用的平面图（地标、设施平面用 render.js 的 drawLandmark2D 原样画）：填充三角化、描边转成固定世界宽度的细条，按调用顺序叠放
  function FlatRec(buf) { this.buf = buf; this.m = [1, 0, 0, 1, 0, 0]; this.stack = []; this.path = []; this.cur = null; this.fillStyle = '#000'; this.strokeStyle = '#000'; this.lineWidth = 0.01; this.globalAlpha = 1; this.lineCap = 'butt'; this.lineJoin = 'miter'; }
  FlatRec.prototype.save = function () { this.stack.push([this.m.slice(), this.fillStyle, this.strokeStyle, this.lineWidth, this.globalAlpha]); };
  FlatRec.prototype.restore = function () { const s = this.stack.pop(); if (!s) return; this.m = s[0]; this.fillStyle = s[1]; this.strokeStyle = s[2]; this.lineWidth = s[3]; this.globalAlpha = s[4]; };
  FlatRec.prototype.translate = function (x, y) { const m = this.m; m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; };
  FlatRec.prototype.rotate = function (a) { const m = this.m, c = Math.cos(a), s = Math.sin(a), a0 = m[0], b0 = m[1], c0 = m[2], d0 = m[3]; m[0] = a0 * c + c0 * s; m[1] = b0 * c + d0 * s; m[2] = -a0 * s + c0 * c; m[3] = -b0 * s + d0 * c; };
  FlatRec.prototype.scale = function (x, y) { const m = this.m; m[0] *= x; m[1] *= x; m[2] *= y; m[3] *= y; };
  FlatRec.prototype.tp = function (x, y) { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; };
  FlatRec.prototype.beginPath = function () { this.path = []; this.cur = null; };
  FlatRec.prototype.moveTo = function (x, y) { this.cur = [this.tp(x, y)]; this.path.push(this.cur); };
  FlatRec.prototype.lineTo = function (x, y) { if (!this.cur) this.moveTo(x, y); else this.cur.push(this.tp(x, y)); };
  FlatRec.prototype.closePath = function () { if (this.cur) this.cur.closed = true; };
  FlatRec.prototype.rect = function (x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); };
  FlatRec.prototype.arc = function (x, y, r, a0, a1) { const n = 16; for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; this.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } };
  FlatRec.prototype.ellipse = function (x, y, rx, ry) { const n = 20; for (let k = 0; k <= n; k++) { const a = k / n * Math.PI * 2; this.lineTo(x + Math.cos(a) * rx, y + Math.sin(a) * ry); } };
  FlatRec.prototype.col = function (s) { const c = parseColor(s); return [c[0], c[1], c[2], c[3] * this.globalAlpha]; };
  FlatRec.prototype.fill = function () {
    const c = this.col(this.fillStyle);
    for (const sp of this.path) { if (sp.length < 3) continue; const flat = []; for (const p of sp) flat.push(p[0], p[1]); this.buf.ring(flat, [], c); }
  };
  FlatRec.prototype.fillRect = function (x, y, w, h) { const c = this.col(this.fillStyle); this.buf.quad([this.tp(x, y), this.tp(x + w, y), this.tp(x + w, y + h), this.tp(x, y + h)], c); };
  FlatRec.prototype.stroke = function () {
    const c = this.col(this.strokeStyle), hw = Math.max(0.004, this.lineWidth * Math.hypot(this.m[0], this.m[1])) / 2;
    for (const sp of this.path) {
      const n = sp.length, m = sp.closed ? n : n - 1;
      for (let i = 0; i < m; i++) {
        const a = sp[i], b = sp[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-6) continue;
        const nx = -dy / L * hw, ny = dx / L * hw, ex = dx / L * hw, ey = dy / L * hw;
        this.buf.quad([[a[0] - ex + nx, a[1] - ey + ny], [b[0] + ex + nx, b[1] + ey + ny], [b[0] + ex - nx, b[1] + ey - ny], [a[0] - ex - nx, a[1] - ey - ny]], c);
      }
    }
  };
  FlatRec.prototype.setLineDash = function () {};
  FlatRec.prototype.fillText = FlatRec.prototype.strokeText = function () {};

  // ---------------- 地面对象 ----------------
  function GroundGL(V) {
    const T = window.THREE;
    this.V = V; this.T = T; this.ok = true;
    this.group = new T.Group(); this.group.name = 'groundGL';
    V.gGround.add(this.group);
    this.S = { uTime: { value: 0 }, uRip: { value: 0 }, uAlpha: { value: 1 }, uRes: { value: new T.Vector2(1, 1) }, uLW: { value: 1.3 }, uTanH: { value: 1 }, uNear: { value: 0.05 }, uPPC: { value: 1 } };
    this.S.uCast={value:new T.Vector2(1,.75)};
    this.S.uGrain = { value: null }; this.S.uDetail = { value: 0 }; this.S.uNight = { value: 0 };
    this.layers = new Map(); this.city = null; this.sig = {}; this.groundVersion = 0;
    this.unit = new T.BufferGeometry();
    this.unit.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]), 3));
    this.unit.setIndex([0, 2, 1, 0, 3, 2]);
  }
  GroundGL.prototype.mat = function (kind, opt) {
    const T = this.T, S = this.S, o = opt || {};
    const fogU = T.UniformsUtils.clone(T.UniformsLib.fog);
    let u, vs, fs;
    if (kind === 'line') {
      u = Object.assign(fogU, { uAlpha: S.uAlpha, uRes: S.uRes, uLW: S.uLW, uTanH: S.uTanH, uNear: S.uNear, uPPC: S.uPPC,
        uColor: { value: new T.Vector4(1, 1, 1, 1) }, uWW: { value: o.ww || 0 }, uWP: { value: o.wp || 0 }, uDash: { value: new T.Vector4(0, 0, 0, 0) }, uFade: { value: new T.Vector2(0, 0) },
        uButt: { value: o.butt ? 1 : 0 }, uVis: { value: o.vis || 0 }, uFlags: { value: null }, uFlagsW: { value: 1 } });
      u.uRoad = { value: o.road || 0 }; u.uNight = S.uNight;
      if(o.road!=null) {
        u.uPass={value:o.pass};u.uDeck={value:o.deck?1:0};
        u.uRim={value:CM.RoadPlan.rim(o.road,o.deck)};u.uCast=S.uCast;
        u.uMedian={value:new T.Vector4()};u.uRail={value:new T.Vector4()};
        vs=PAVE_VS;fs=PAVE_FS;
      } else {vs=LINE_VS;fs=LINE_FS;}
    } else if (kind === 'poly') { u = Object.assign(fogU, { uAlpha: S.uAlpha, uColor: { value: new T.Vector4(1, 1, 1, 1) } }); vs = POLY_VS; fs = POLY_FS; }
    else if (kind === 'green' || kind === 'water') {
      u = Object.assign(fogU, { uAlpha: S.uAlpha, uTime: S.uTime, uRip: S.uRip, uColor: { value: new T.Vector4(1, 1, 1, 1) } });
      vs = WATER_VS; fs = kind === 'water' ? WATER_FS : GREEN_FS;
    }
    else if (kind === 'base') { u = Object.assign(fogU, { uAlpha: S.uAlpha, uSize: { value: new T.Vector2(1, 1) }, uCells: { value: null }, uHill: { value: null }, uHillOn: { value: 0 } }); vs = BASE_VS; fs = BASE_FS; }
    else if (kind === 'lock') { u = Object.assign(fogU, { uAlpha: S.uAlpha, uSize: { value: new T.Vector2(1, 1) }, uLock: { value: null }, uFill: { value: new T.Vector4() }, uHatch: { value: new T.Vector4() } }); vs = BASE_VS; fs = LOCK_FS; }
    u.uDetail = S.uDetail; u.uGrain = S.uGrain;
    const m = new T.ShaderMaterial({ uniforms: u, vertexShader: vs, fragmentShader: fs, fog: true, transparent: false, depthTest: kind === 'base', depthWrite: kind === 'base', side: T.DoubleSide });
    if (kind === 'poly' && o.vcol) m.defines = o.stWrite===ST.site ? {VCOL:1,PLOT:1} : {VCOL:1};
    { m.blending = T.CustomBlending; m.blendSrc = T.SrcAlphaFactor; m.blendDst = T.OneMinusSrcAlphaFactor; m.blendSrcAlpha = T.OneFactor; m.blendDstAlpha = T.OneMinusSrcAlphaFactor; }
    if (o.stWrite) { m.stencilWrite = true; m.stencilRef = o.stWrite; m.stencilWriteMask = o.stWrite; m.stencilFuncMask = o.stWrite; m.stencilFunc = o.once ? T.NotEqualStencilFunc : T.AlwaysStencilFunc; m.stencilZPass = T.ReplaceStencilOp; m.stencilFail = T.KeepStencilOp; m.stencilZFail = T.ReplaceStencilOp; }
    if (o.stOnly) { m.stencilWrite = true; m.stencilRef = o.stOnly; m.stencilFuncMask = o.stOnly; m.stencilWriteMask = 0; m.stencilFunc = T.EqualStencilFunc; m.stencilZPass = T.KeepStencilOp; m.stencilFail = T.KeepStencilOp; m.stencilZFail = T.KeepStencilOp; }
    if (o.stAvoid) { m.stencilWrite = true; m.stencilRef = 0; m.stencilFuncMask = o.stAvoid; m.stencilWriteMask = 0; m.stencilFunc = T.EqualStencilFunc; m.stencilZPass = T.KeepStencilOp; }
    m.customProgramCacheKey = function () { return 'cm-ground-' + kind + (o.channel ? '-channel' : o.vcol ? '-v' : ''); };
    return m;
  };
  // 一个图层：名称、绘制顺序、几何、材质（同名再次设置时替换几何、保留材质）
  GroundGL.prototype.layer = function (name, order, geo, mat) {
    let L = this.layers.get(name);
    if (L) { if (L.mesh.geometry !== geo) { const og = L.mesh.geometry; L.mesh.geometry = geo; let shared = false; this.layers.forEach(function (o) { if (o.mesh.geometry === og) shared = true; }); if (!shared) og.dispose(); } return L; }
    const T = this.T, mesh = new T.Mesh(geo, geo.groundTiles ? [mat] : mat);
    mesh.renderOrder = order; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    L = { name: name, mesh: mesh, mat: mat }; this.layers.set(name, L); this.group.add(mesh); this.layerVer = (this.layerVer || 0) + 1;
    return L;
  };
  GroundGL.prototype.drop = function (name) {
    if (this.layers.get(name)?.opt?.road != null) this.roadIndex = null;
    for (const n of [name, name + '#a', name + '#b']) { const L = this.layers.get(n); if (!L) continue; for (const m of L.parts || [L.mesh]) { this.group.remove(m); m.geometry.dispose(); } L.mat.dispose(); this.layers.delete(n); }   // 分块的线状图层逐块释放（共用的几何重复释放无害）
  };
  // 面状要素：模板计数（正面、背面两遍，不写颜色）+ 着色一遍（环绕数不为零处，同时把计数清零；水面另留下水面位）
  GroundGL.prototype.fill = function (name, order, geo, opt) {
    if (!geo) { this.drop(name); return null; }
    const T = this.T, o = opt || {}, old = this.layers.get(name);
    const count = (side, op) => { const m = this.mat('poly'); m.colorWrite = false; m.side = side; m.stencilWrite = true; m.stencilFunc = T.AlwaysStencilFunc; m.stencilRef = 0; m.stencilFuncMask = 0xff; m.stencilWriteMask = CNT; m.stencilFail = T.KeepStencilOp; m.stencilZFail = op; m.stencilZPass = op; return m; };
    const ga = this.layer(name + '#a', order - 0.02, geo, old ? this.layers.get(name + '#a').mat : count(T.FrontSide, T.IncrementWrapStencilOp));
    this.layer(name + '#b', order - 0.01, geo, old ? this.layers.get(name + '#b').mat : count(T.BackSide, T.DecrementWrapStencilOp));
    let cover = old ? old.mat : null;
    if (!cover) {
      cover = this.mat(o.water ? 'water' : o.green ? 'green' : 'poly'); cover.stencilWrite = true; cover.stencilFunc = T.NotEqualStencilFunc; cover.stencilFuncMask = CNT;
      cover.stencilRef = o.water ? ST.water : 0; cover.stencilWriteMask = o.water ? (CNT | ST.water) : CNT;
      cover.stencilZPass = cover.stencilZFail = o.water ? T.ReplaceStencilOp : T.ZeroStencilOp; cover.stencilFail = T.KeepStencilOp;
    }
    const L = this.layer(name, order, ga.mesh.geometry, cover);
    return L;
  };
  GroundGL.prototype.clear = function () { this.fpClear(); for (const k of Array.from(this.layers.keys())) this.drop(k); for (const t of ['cellTex', 'hillTex', 'lockTex', 'roadTex', 'railTex']) if (this[t]) { this[t].dispose(); this[t] = null; } this.cellData = null; this.sig = {}; };
  GroundGL.prototype.dispose = function () { this.group.removeFromParent(); this.clear(); if (this.S.uGrain.value) this.S.uGrain.value.dispose(); this.unit.dispose(); };
  GroundGL.prototype.dataTex = function (data, w, h, linear) {
    const T = this.T, t = new T.DataTexture(data, w, h, T.RGBAFormat, T.UnsignedByteType);
    t.minFilter = t.magFilter = linear ? T.LinearFilter : T.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.colorSpace = T.NoColorSpace;
    t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.needsUpdate = true; return t;
  };
  const v4 = function (u, rgba) { u.value.set(rgba[0], rgba[1], rgba[2], rgba[3]); };
  // 线状图层（v3.2 性能）：按 48×48 格分块的多个网格共用一份材质，开启视锥裁剪；块较大，全图视角时绘制调用不会暴增
  const LINE_TILE = 48;
  const lineLayer = function (self, name, order, buf, opt) {
    if (!buf.count()) { self.drop(name); return null; }
    const old = self.layers.get(name), mat = old ? old.mat : self.mat('line', opt), T = self.T;
    if (opt.road != null || old?.opt?.road != null) self.roadIndex = null;
    if (old) { for (const m of old.parts || [old.mesh]) { self.group.remove(m); m.geometry.dispose(); } }
    const parts = buf.tiles(LINE_TILE).map(function (g) { const m = new T.Mesh(g, mat); m.renderOrder = order; m.frustumCulled = true; m.matrixAutoUpdate = false; m.updateMatrix(); self.group.add(m); return m; });
    const L = { name: name, mesh: parts[0], parts: parts, mat: mat, opt: opt };
    self.layers.set(name, L); self.layerVer = (self.layerVer || 0) + 1;
    return L;
  };

  // ---------------- 静态几何（每座城市一次） ----------------
  GroundGL.prototype.buildStatic = function (R) {
    const g = R.game, city = g.city, Geo = CM.Geo, W = city.W, H = city.H, t0 = performance.now();
    this.clear(); this.city = city; this.W = W; this.H = H;
    // 底图
    const base = this.layer('base', -100, this.unit, this.mat('base'));
    base.mesh.scale.set(W, 1, H); base.mesh.updateMatrix(); base.mat.uniforms.uSize.value.set(W, H);
    // 面状要素
    const polys = (feats, filter) => groundPolygons(feats, filter, true);
    const sandAt = function (f) { const i = Math.floor((f.bbox[0] + f.bbox[2]) / 2), j = Math.floor((f.bbox[1] + f.bbox[3]) / 2); return i >= 0 && j >= 0 && i < W && j < H && !!city.regions[city.region[j * W + i]].sand; };
    this.fill('woods', -99, polys(Geo.view('woods')), { green: true });   // 画面用去台阶的副本（Geo.view，v3.4）
    this.fill('reserveHill', -98, polys(Geo.view('reserves'), function (f) { return !sandAt(f); }), { green: true });
    this.fill('reserveSand', -97.5, polys(Geo.view('reserves'), sandAt));
    this.fill('parks', -96, polys(Geo.view('parks')), { green: true });
    { const b = new LineBuf(); for (const f of Geo.view('parks')) for (const r of f.rings) b.poly(r.p, 0, 0, true); lineLayer(this, 'parkEdge', -95, b, { wp: 1.2, stWrite: ST.parkEdge, once: true }); }
    // 岸线（跳过数据按范围裁剪留下的直边，与 bankPath 相同）与水面
    { const b = new LineBuf();
      for (const f of Geo.view('water')) for (const r of f.rings) {
        const q = r.p, n = q.length / 2; let s = 0;
        for (let k = 1; k <= n; k++) {
          const i = k % n, x = q[2 * i], y = q[2 * i + 1], px = q[2 * (k - 1)], py = q[2 * (k - 1) + 1];
          if ((x === px && (Math.abs(y - py) > 0.3 || x === Math.round(x))) || (y === py && (Math.abs(x - px) > 0.3 || y === Math.round(y)))) continue;
          b.seg(px, py, x, y, 0, 0, s); s += Math.hypot(x - px, y - py);
        }
      }
      lineLayer(this, 'bank', -90, b, { ww: 0.05, wp: 2.4 });
      this.shoreBuf = b; }
    this.fill('water', -88, polys(Geo.view('water')), { water: true });
    // 浅水带（v3.3）：贴着岸线、只画在水面上的一条很浅的亮色带（约 25 m），水岸交界多一层过渡；镜头拉远时淡出。
    // 排在旧水面（未填海）之前，填海前的海面上不会露出未来的岸线
    if (this.shoreBuf) { lineLayer(this, 'shore', -87.6, this.shoreBuf, { ww: 0.2, wp: 3, stOnly: ST.water, fade: [14, 26] }); this.shoreBuf = null; }
    { const b = new LineBuf(); for (const l of Geo.waterLines || []) b.poly(l.p, 0, l.w, false); lineLayer(this, 'waterLine', -89.5, b, { wp: 1.5, stWrite: ST.water, channel:true }); }
    // 铁路与隧道连接段（编号 = 在各自数组里的序号，开通与否查表）
    { const b = new LineBuf(), rail = Geo.rail || []; for (let k = 0; k < rail.length; k++) { const r = rail[k]; if (!(r.flags & 2)) b.poly(r.p, k, 0, false); }
      lineLayer(this, 'railCase', -85, b, { ww: 0.05, wp: 2.6, vis: 2 }); lineLayer(this, 'railCore', -84, b, { ww: 0.025, wp: 1.2, vis: 2 }); }
    { const J = Geo.railJoins ? Geo.railJoins() : [], bs = new LineBuf(), bd = new LineBuf(), off = (Geo.rail || []).length;
      for (let k = 0; k < J.length; k++) (J[k].dash ? bd : bs).poly(J[k].p, off + k, 0, false);
      lineLayer(this, 'joinDash', -83.5, bd, { ww: 0.04, wp: 2, vis: 2, stWrite: ST.railDash, once: true });
      lineLayer(this, 'joinCase', -83.4, bs, { ww: 0.05, wp: 2.6, vis: 2 }); lineLayer(this, 'joinCore', -83.3, bs, { ww: 0.025, wp: 1.2, vis: 2 }); }
    // 道路：按等级、桥梁、匝道、隧道分组（编号 = 道路组序号，通车与否查表）；支路按所在格是否已有街道查表
    { const by = { 2: new LineBuf(), 3: new LineBuf(), 4: new LineBuf(), link: new LineBuf(), tun: new LineBuf(), b1: new LineBuf(), b2: new LineBuf(), b3: new LineBuf(), b4: new LineBuf() };
      // 显示编号按路段（v4.1：同一条路里孤立的碎段、未通车桥梁两头的断头引道可以单独隐去），填海拆段按（路段, 片区）另编
      const pairs = this.roadPairs = [], pairIdx = new Map(), nW = (city.roadWays || []).length;
      const keyOf = function (wi, k) { if (k === -1) return wi; const key = wi * 4096 + k + 2; let id = pairIdx.get(key); if (id === undefined) { id = nW + pairs.length; pairs.push([wi, k]); pairIdx.set(key, id); } return id; };
      const plan = CM.RoadPlan.geometry(city),cuts=CM.RoadPlan.partitions(city);
      const {cuts:junction,decks}=CM.RoadPlan.endCuts(city);
      function pavement(w,wi) {
        if (plan.duplicate.has(wi)) return;
        const gr=city.roadGroups[w.g], f=gr.flags, kind=f&4 ? 1 : gr.cls;
        if(f&2){by.tun.poly(w.p,wi,-CM.RoadPlan.scale(w.one,f),false);return;}
        const buf=f&1 ? by['b'+kind] : f&4 ? by.link : by[kind];
        if (!buf) return;
        const weight=CM.RoadPlan.scale(w.one,f),pieces=cuts.get(wi);
        if (!pieces) buf.pave(w.p,wi,weight,junction[2*wi],junction[2*wi+1]);
        else for(const part of pieces)buf.pave(part.p,keyOf(wi,part.zone),weight);
      }
      plan.ways.forEach((w,wi)=>{
        const f=city.roadGroups[w.g].flags;
        if(!(f&1) || (f&2))pavement(w,wi);
      });
      for(const i of decks)pavement(plan.ways[i],i);
      const st=new LineBuf();
      for(const s of Geo.streets||[])st.pave(s.p,0,1,NaN,NaN,city);
      const road=(name,buf,rank,cls,wp,deck=false)=>{
        const opt={road:cls,wp,deck,vis:cls?2:1,ww:CM.RoadPlan.width(cls,cls===1?4:0)};
        if(cls===0)opt.stAvoid=ST.water|ST.site;
        if(!deck)lineLayer(this,name+'Case',-76+rank,buf,{...opt,pass:0});
        lineLayer(this,name+'Core',(deck?-64.55:-69)+rank*(deck ? .04 : 1),buf,{...opt,pass:1});
      };
      road('st',st,0,0,1.1);
      for(const [rank,cls,wp] of [[1,2,1.7],[2,3,2.3],[3,1,1.4],[4,4,3]]) {
        const name=cls===1?'link':'r'+cls;
        road(name,cls===1?by.link:by[cls],rank,cls,wp);
        road('b'+cls,by['b'+cls],rank,cls,wp,true);
      }
      lineLayer(this, 'tunnel', -64, by.tun, { ww: 0.05, wp: 1.6, vis: 2, stWrite: ST.tunnel, once: true }); }
    // 未开放区域
    const lk = this.layer('lock', -60, this.unit, this.mat('lock', { stAvoid: ST.water })); lk.mesh.scale.set(W, 1, H); lk.mesh.updateMatrix(); lk.mat.uniforms.uSize.value.set(W, H); lk.mesh.visible = false;
    this.buildMs = Math.round(performance.now() - t0);
  };

  // ---------------- 随时间变化的部分 ----------------
  // 地块颜色（按格）与支路可见标记（a 通道）：城市版本变化时重算，最多每 0.4 秒一次
  GroundGL.prototype.syncCells = function (R, force) {
    const city = R.game.city, TH = this.surface, G = TH.ground, W = this.W, H = this.H, now = performance.now();
    if (!force && this.sig.cellVer === city.version) return;
    if (!force && this.sig.cellAt && now - this.sig.cellAt < 400) return;
    this.sig.cellVer = city.version; this.sig.cellAt = now;
    this.groundVersion++;
    const data = this.cellData || (this.cellData = new Uint8Array(W * H * 4)), col = function (s) { const c = parseColor(s); return [Math.round(c[0] * 255), Math.round(c[1] * 255), Math.round(c[2] * 255)]; };
    const farm = G.farm.map(col), airport = col(G.airport), urban = {}; for (const k in G.urban) urban[k] = col(G.urban[k]);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i, L = city.lu[c];
      const st = city.street[c] && L !== LU.PARK;
      let v;
      if (L === LU.WATER || L === LU.HILL) v = farm[0];
      else if (L === LU.AIRPORT) v = airport;
      else if (st) v = urban[L] || urban[0];
      else v = farm[Math.floor(U.hash2(i >> 1, j >> 1, 3) * 3)];
      const o = c * 4; data[o] = v[0]; data[o + 1] = v[1]; data[o + 2] = v[2]; data[o + 3] = st ? 255 : 0;
    }
    if (!this.cellTex) this.cellTex = this.dataTex(data, W, H, false); else this.cellTex.needsUpdate = true;
    const base = this.layers.get('base'); base.mat.uniforms.uCells.value = this.cellTex;
    for (const n of ['stCase', 'stCore']) { const L = this.layers.get(n); if (L) { L.mat.uniforms.uFlags.value = this.cellTex; L.mat.uniforms.uFlagsW.value = W; } }
  };
  // 山体（3×3 加权平均的覆盖度、平滑噪声的深浅，沙漠片区用沙色），与 drawGround 相同；按主题重算
  GroundGL.prototype.syncHill = function (R) {
    const city = R.game.city, TH = this.surface, G = TH.ground, W = this.W, H = this.H;
    if (this.sig.hill === this.surfaceKey && this.sig.hillVer === city.terrainVer) return;
    this.sig.hill = this.surfaceKey; this.sig.hillVer = city.terrainVer;
    this.groundVersion++;
    const shades = G.hill.map(function (h) { return U.hex2rgb(h); }), sandS = (G.sand || G.hill).map(function (h) { return U.hex2rgb(h); });
    const isHill = function (i, j) { return city.lu[U.clamp(j, 0, H - 1) * W + U.clamp(i, 0, W - 1)] === LU.HILL ? 1 : 0; };
    const data = new Uint8Array(W * H * 4); let any = false;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += isHill(i + dx, j + dy) * (dx && dy ? 0.5 : 1);
      // 山体外的格也写入山体颜色（透明度为 0）：线性取样时边缘只淡出透明度，不混进黑色（v3.1 修复：山脚一圈灰黑色「阴影」）
      const cover = (s + isHill(i, j) * 2) / 9;
      const sh = city.regions[city.region[j * W + i]].sand ? sandS : shades;
      const t = U.noise2(i * 0.18, j * 0.18, 5) * 2, k = Math.min(1, Math.floor(t)), f = t - k, a = sh[k], b = sh[k + 1], o = (j * W + i) * 4;
      data[o] = a[0] + (b[0] - a[0]) * f; data[o + 1] = a[1] + (b[1] - a[1]) * f; data[o + 2] = a[2] + (b[2] - a[2]) * f;
      if (cover < 0.3) continue;
      data[o + 3] = Math.round(255 * U.clamp((cover - 0.3) / 0.45, 0, 1)); any = true;
    }
    if (this.hillTex) this.hillTex.dispose();
    this.hillTex = this.dataTex(data, W, H, true);
    const base = this.layers.get('base'); base.mat.uniforms.uHill.value = this.hillTex; base.mat.uniforms.uHillOn.value = any ? 1 : 0;
  };
  // 道路通车（按组）与铁路开通（按段）的显示表
  GroundGL.prototype.flagTex = function (name, n, fill) {
    const FW = 1024, FH = Math.max(1, Math.ceil(n / FW)), data = new Uint8Array(FW * FH * 4);
    for (let k = 0; k < n; k++) data[k * 4] = fill(k) ? 255 : 0;
    if (this[name] && this[name].image.height === FH) { this[name].image.data.set(data); this[name].needsUpdate = true; }
    else { if (this[name]) this[name].dispose(); this[name] = this.dataTex(data, FW, FH, false); }
    return this[name];
  };
  GroundGL.prototype.syncFlags = function (R) {
    const g = R.game, city = g.city, Geo = CM.Geo;
    const rv = city.roadVersion + ':' + city.terrainVer + ':' + Math.floor((city.version || 0) / 12);   // 填海成陆时也要刷新（填海土地上的路段）；城区每发展约一年再查一次孤立碎段
    if (this.sig.road !== rv) {
      this.sig.road = rv;
      this.groundVersion++;
      const ways = city.roadWays || [], nW = ways.length, pairs = this.roadPairs || [], R0 = CM.DATA.reclaim || [], visible = CM.RoadPlan.visible(city);
      const on = wi => visible[wi];
      const tex = this.flagTex('roadTex', nW + pairs.length, function (k) { if (k < nW) return on(k); const pr = pairs[k - nW]; return pr[1] >= 0 && on(pr[0]) && !!R0[pr[1]] && R0[pr[1]].year <= city.terrainYear; });   // pr[1] = −2：水面上的路段，不画
      CM.RoadPlan.markings(city,tex.image.data);
      for(const L of this.layers.values()) if(L.opt?.vis===2 && (L.opt.road!=null || L.name==='tunnel')) {
        L.mat.uniforms.uFlags.value=tex;L.mat.uniforms.uFlagsW.value=1024;
      }
    }
    const rk = g.clock.y + ':' + city.geoVer + ':' + city.lockVer + ':' + city.roadVersion;
    if (this.sig.rail !== rk) {
      this.sig.rail = rk;
      this.groundVersion++;
      const rail = Geo.rail || [], J = Geo.railJoins ? Geo.railJoins() : [], n = rail.length + J.length, y = g.clock.y + ((g.clock.m || 1) - 1) / 12;
      const tex = this.flagTex('railTex', n, function (k) { return CM.City.railActiveAt(k < rail.length ? rail[k] : J[k - rail.length], y); });
      for (const nm of ['railCase', 'railCore', 'joinDash', 'joinCase', 'joinCore']) { const L = this.layers.get(nm); if (L) { L.mat.uniforms.uFlags.value = tex; L.mat.uniforms.uFlagsW.value = 1024; } }
    }
  };
  // 填海：尚未成陆的旧水面（岸线描旧海岸一侧），以及盖在道路上方的同一片水面
  GroundGL.prototype.syncReclaim = function (R) {
    const city = R.game.city;
    if (this.sig.reclaim === city.terrainVer) return;
    this.sig.reclaim = city.terrainVer;
    this.groundVersion++;
    const feats = city.reclaimWater ? city.reclaimWater() : [], b = new FanBuf(), e = new LineBuf();
    for (const f of feats) { b.feature(f); const q = f.edge; if (q) for (let k = 0; k + 3 < q.length; k += 4) e.seg(q[k], q[k + 1], q[k + 2], q[k + 3], 0, 0, 0); }
    if (b.n) { const geo = b.geometry(); this.fill('reclaim', -87, geo, { water: true }); this.fill('reclaimTop', -62, geo.clone(), { water: true }); }
    else { this.drop('reclaim'); this.drop('reclaimTop'); }
    lineLayer(this, 'reclaimEdge', -89, e, { ww: 0.05, wp: 2.4 });
  };
  // 跑道、城墙（按年份）、校园展馆底板与地标设施平面（按开放的地标、设施与主题）
  GroundGL.prototype.syncSites = function (R) {
    const g = R.game, city = g.city, D = CM.DATA, TH = this.surface, G = TH.ground, CMM = CM.CFG.CELL_M;
    const yr = g.clock.y + ((g.clock.m || 1) - 1) / 12, fm = R._facm && R._facm.city === city ? R._facm : null;
    let on = ''; for (let k = 0; k < city.landmarkOn.length; k++) on += city.landmarkOn[k] ? '1' : '0';
    const key = this.surfaceKey + ':' + Math.floor(yr * 12) + ':' + city.terrainVer + ':' + (fm ? fm.key : '') + ':' + (R.styleYear || 0) + ':' + on;
    if (this.sig.sites === key) return;
    this.sig.sites = key;
    this.groundVersion++;
    // 跑道：机场停机坪宽 0.55 格、跑道 0.24–0.26 格、中线 0.3 格一段的虚线，平头
    const apron = new LineBuf(), run = new LineBuf(), mid = new LineBuf();
    let rw = D.airport && D.airport.runway;
    const rx = D.airport && D.airport.runwayExt, rxr = rx && (D.reclaim || []).find(function (r) { return r.id === rx.reclaim; });
    if (rw && rxr && rxr.year > city.terrainYear) rw = [rw[0], rx.end];
    const hasAirport = city.lu.indexOf(LU.AIRPORT) >= 0, ab = city.airportBox;
    if (rw && hasAirport) { apron.seg(rw[0][0], rw[0][1], rw[1][0], rw[1][1], 0, 0.55); run.seg(rw[0][0], rw[0][1], rw[1][0], rw[1][1], 0, 0.26); mid.seg(rw[0][0], rw[0][1], rw[1][0], rw[1][1], 0, 0.02); }
    else if (ab && hasAirport) { const cx = (ab[0] + ab[2]) / 2, len = (ab[3] - ab[1]) * 0.78, y0 = (ab[1] + ab[3]) / 2 - len / 2; run.seg(cx, y0, cx, y0 + len, 0, 0.24); mid.seg(cx, y0 + 0.2, cx, y0 + len - 0.2, 0, 0.02); }
    const taxi = new LineBuf();   // 滑行道（runways 里写 taxi 的条目，v3.3）：停机坪色、无中线，可跨水（滑行道桥，如澳门机场跑道岛与氹仔之间）
    for (const r of D.runways || []) {
      if (r.taxi) { if (yr >= r.from) taxi.seg(r.a[0], r.a[1], r.b[0], r.b[1], 0, r.w || 0.22); continue; }
      if (yr < r.from || city.waterAt((r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2)) continue;
      apron.seg(r.a[0], r.a[1], r.b[0], r.b[1], 0, 0.55); run.seg(r.a[0], r.a[1], r.b[0], r.b[1], 0, 0.24); mid.seg(r.a[0], r.a[1], r.b[0], r.b[1], 0, 0.02);
    }
    for(const [x,y,x1,y1,w] of fm?.airside||[])apron.seg(x,y,x1,y1,0,w);
    const L1 = lineLayer(this, 'apron', -94, apron, { butt: 1 }), L2 = lineLayer(this, 'runway', -93, run, { butt: 1 }), L3 = lineLayer(this, 'runMid', -92, mid, { wp: 1, butt: 1 });
    if (L1) v4(L1.mat.uniforms.uColor, parseColor(G.apron)); if (L2) v4(L2.mat.uniforms.uColor, parseColor(G.runway));
    if (L3) { v4(L3.mat.uniforms.uColor, parseColor('#f4f4f0')); L3.mat.uniforms.uDash.value.set(0.3, 0.3, 0, 1); }
    const L4 = lineLayer(this, 'taxiway', -83.6, taxi, { butt: 1 }); if (L4) v4(L4.mat.uniforms.uColor, parseColor(G.apron));   // 画在岸线与水边线之后，桥面不被压住
    // 城墙
    const wc = new LineBuf(), cw = new LineBuf();   // cw：混凝土隔离墙（v3.9，kind 'concrete'，y1 拆除年份）
    for (const w of D.walls || []) { if ((w.year && yr < w.year) || (w.y1 && yr >= w.y1)) continue; const buf = w.kind === 'concrete' ? cw : wc; for (const L of w.lines) { const f = []; for (const p of L) f.push(p[0], p[1]); buf.poly(f, 0, 0, false); } }
    const W1 = lineLayer(this, 'wallCase', -80, wc, { ww: 0.09, wp: 4.2 }), W2 = lineLayer(this, 'wallCore', -79, wc, { ww: 0.055, wp: 2.6 });
    if (W1) v4(W1.mat.uniforms.uColor, parseColor(TH.night ? '#3f3a33' : '#8f8573')); if (W2) v4(W2.mat.uniforms.uColor, parseColor(TH.night ? '#6a6252' : '#cfc4ad'));
    const W3 = lineLayer(this, 'cwallCase', -80, cw, { ww: 0.05, wp: 3.2 }), W4 = lineLayer(this, 'cwallCore', -79, cw, { ww: 0.03, wp: 1.9 });
    if (W3) v4(W3.mat.uniforms.uColor, parseColor(TH.night ? '#3a3d42' : '#7d8188')); if (W4) v4(W4.mat.uniforms.uColor, parseColor(TH.night ? '#7a7e84' : '#e6e6e2'));
    // 国界（v3.6，D.borders）：与平面图相同的衬底与紫色虚线
    const bc = new LineBuf();
    for (const b of D.borders || []) { const f = []; for (const p of b.ring) f.push(p[0], p[1]); bc.poly(f, 0, 0, true); }
    const B1 = lineLayer(this, 'borderCase', -78.6, bc, { ww: 0.05, wp: 3.6 }), B2 = lineLayer(this, 'borderCore', -78.5, bc, { ww: 0.022, wp: 1.5 });
    if (B1) v4(B1.mat.uniforms.uColor, parseColor(TH.night ? 'rgba(24,20,34,0.6)' : 'rgba(255,255,255,0.8)'));
    if (B2) { v4(B2.mat.uniforms.uColor, parseColor(TH.night ? '#b89ce0' : '#6d3fa2')); B2.mat.uniforms.uDash.value.set(0.14, 0.08, 0, 1); }
    // 校园和地标的完整分区先于水面与道路。
    const under = new PolyBuf(true), rec0 = new FlatRec(under);
    const plots=fm?.plots;
    // 站场与校园占地在同一布局下保持不变。日历翻月、航站楼分期只更新对应的图层。
    if (this.sig.plotData!==plots || this.sig.plotStyle!==this.surfaceKey) {
      const base=new PolyBuf(true);
      if (plots) CM.NativeMap.flatSites(R,new FlatRec(base),TH,64);
      if (base.n) {
        const old=this.layers.get('siteGround');
        this.layer('siteGround',-91.1,base.geometry(),old?old.mat:this.mat('poly',{vcol:true,stWrite:ST.site}));
      } else this.drop('siteGround');
      this.sig.plotData=plots;this.sig.plotStyle=this.surfaceKey;
    }
    for (let k = 0; k < D.landmarks.length; k++) {
      const lm = D.landmarks[k]; if (!city.landmarkOn[k] || plots?.byId.has(lm.id) || !['campus', 'expo', 'conference'].includes(lm.kind)) continue;
      rec0.save(); rec0.translate(lm.x, lm.y); rec0.rotate((lm.rot || 0) * Math.PI / 180);
      rec0.fillStyle = lm.kind === 'campus' ? TH.ground.campus : TH.ground.civic;
      rec0.fillRect(-lm.w * .47 / CMM, -lm.d * .47 / CMM, lm.w * .94 / CMM, lm.d * .94 / CMM); rec0.restore();
    }
    if (fm) for (const it of fm.list) {
      const lm = it.lm; if (plots?.byId.has(lm.id) || !['campus', 'expo'].includes(lm.kind)) continue;
      rec0.fillStyle = lm.kind === 'campus' ? TH.ground.campus : TH.ground.civic;
      rec0.fillRect(lm.x - lm.w * .47 / CMM, lm.y - lm.d * .47 / CMM, lm.w * .94 / CMM, lm.d * .94 / CMM);
    }
    if (under.n) { const old = this.layers.get('underlay'); this.layer('underlay', -91, under.geometry(), old ? old.mat : this.mat('poly', { vcol: true })); } else this.drop('underlay');
    // 地标与设施的平面（render.js drawLandmark2D 原样记录）
    const plan = new PolyBuf(true), rec = new FlatRec(plan);
    for (let k = 0; k < D.landmarks.length; k++) if (city.landmarkOn[k] && !plots?.byId.has(D.landmarks[k].id)) { try { R.drawLandmark2D(rec, D.landmarks[k], 64); } catch (e) { /* 个别平面画法用到记录器不支持的调用：跳过该平面 */ } }
    if (fm) { for (const it of fm.airs) { try { R.drawLandmark2D(rec, it.lm, 64); } catch (e) { /* 同上 */ } } for (const it of fm.list) { if(plots?.byId.has(it.lm.id)) continue; try { R.drawLandmark2D(rec, it.lm, 64); } catch (e) { /* 同上 */ } } }
    if (plan.n) { const old = this.layers.get('plans'); this.layer('plans', -78, plan.geometry(), old ? old.mat : this.mat('poly', { vcol: true })); } else this.drop('plans');
  };
  // 未开放区域掩膜（3×3 加权平均后线性放大，与 drawGround 相同）
  GroundGL.prototype.syncLock = function (R) {
    const city = R.game.city, LK = city.lockState(), W = this.W, H = this.H, L = this.layers.get('lock');
    if (this.sig.lock === LK && this.sig.lockTheme === R.themeName) return;
    this.sig.lock = LK; this.sig.lockTheme = R.themeName;
    this.groundVersion++;
    const locked = function (i, j) { const c = U.clamp(j, 0, H - 1) * W + U.clamp(i, 0, W - 1); if (LK.over) return LK.over[c]; if (city.landFrac[c] >= 0.5) return LK.mask[c]; const f = LK.info[city.lockRegion(c)]; return f.n && !f.b ? 1 : 0; };
    const data = new Uint8Array(W * H * 4); let any = false;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      let s = locked(i, j) * 2; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += locked(i + dx, j + dy) * (dx && dy ? 0.5 : 1);
      const cover = s / 9; if (cover < 0.3) continue;
      data[(j * W + i) * 4] = Math.round(255 * U.clamp((cover - 0.3) / 0.45, 0, 1)); any = true;
    }
    if (this.lockTex) this.lockTex.dispose();
    this.lockTex = this.dataTex(data, W, H, true);
    L.mat.uniforms.uLock.value = this.lockTex; L.mesh.visible = any;
    v4(L.mat.uniforms.uFill, parseColor(R.th.lockFill)); v4(L.mat.uniforms.uHatch, parseColor(R.th.lockHatch));
  };
  // 主题颜色（线与单色面）
  GroundGL.prototype.syncColors = function (R) {
    const ck = this.surfaceKey + ':' + this.layerVer;
    if (this.sig.colors === ck) return;
    this.sig.colors = ck;
    this.groundVersion++;
    const TH = this.surface, G = TH.ground, RD = TH.road, set = (n, c, alpha) => { const L = this.layers.get(n); if (!L) return; const v = parseColor(c); v4(L.mat.uniforms.uColor, alpha == null ? v : [v[0], v[1], v[2], v[3] * alpha]); };
    set('woods', G.wood); set('reserveHill', G.hill[0], 0.85); set('reserveSand', (G.sand || G.hill)[0], 0.85); set('parks', G.park); set('parkEdge', G.parkEdge);
    if (this.S.uDetail.value) set('shore', TH.night ? '#295363' : '#70958a');
    else { const w = parseColor(G.water), k = TH.night ? 0.07 : 0.14; set('shore', [Math.round((w[0] + (1 - w[0]) * k) * 255), Math.round((w[1] + (1 - w[1]) * k) * 255), Math.round((w[2] + (1 - w[2]) * k) * 255), 1]); }
    set('bank', G.bank); set('reclaimEdge', G.bank); set('water', G.water); set('reclaim', G.water); set('reclaimTop', G.water); set('waterLine', G.water);
    set('railCase', RD.railCase); set('railCore', RD.rail); set('joinCase', RD.railCase); set('joinCore', RD.rail); set('joinDash', RD.railCase, 0.55);
    set('stCase', RD.localCase); set('r2Case', RD.collCase); set('r3Case', RD.artCase); set('linkCase', RD.expCase); set('r4Case', RD.expCase);
    set('b1Core',RD.exp); set('b2Core',RD.coll); set('b3Core',RD.art); set('b4Core',RD.exp);
    for(const name of ['b1Core','b2Core','b3Core','b4Core']){
      const L=this.layers.get(name);
      if(L)v4(L.mat.uniforms.uRail,parseColor(RD.bridgeCase));
    }
    set('stCore', RD.local); set('r2Core', RD.coll); set('r3Core', RD.art); set('linkCore', RD.exp); set('r4Core', RD.exp); set('tunnel', RD.tunnel);
    const shore=this.layers.get('shore');
    if(shore)shore.mat.uniforms.uRoad.value=-1;
    for(const name of ['r4Core','b4Core']){
      const L=this.layers.get(name);
      if(L)v4(L.mat.uniforms.uMedian,parseColor(RD.expLine));
    }
    const dash = (n, on, off, minPPC) => { const L = this.layers.get(n); if (L) L.mat.uniforms.uDash.value.set(on, off, minPPC, 1); };
    dash('railCore', 0.06, 0.06, 32); dash('joinCore', 0.06, 0.06, 32); dash('joinDash', 0.16, 0.12, 0); dash('tunnel', 0.12, 0.08, 0);
    this.layers.forEach(function (L) { if (L.opt && L.opt.fade) L.mat.uniforms.uFade.value.set(L.opt.fade[0], L.opt.fade[1]); });
    const pe = this.layers.get('parkEdge'); if (pe) pe.mat.uniforms.uFade.value.set(13, 18);
  };

  // ---------------- 2D 建筑轮廓与公园树（平面图近景，原先画在地面块里） ----------------
  // 按 16×16 格分块生成：建筑顶面（按楼宇配色）、向东南的投影、细描边，公园与林地格里的树点；只在 2D 近景显示（三维视图有真实建筑）。
  // 城市变化（dirty 格）、风貌年代、主题与光照变化时相关分块过期；每帧生成分块有时间上限，近处先生成
  GroundGL.prototype.markCells = function (cells, W) {
    if (!this.fp) return;
    const fp = this.fp, FPC = this.fpSpan;
    cells.forEach(function (c) { const i = c % W, j = (c / W) | 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const e = fp.get(Math.floor((i + di * 0.4) / FPC) + ':' + Math.floor((j + dj * 0.4) / FPC)); if (e) e.stale = true; } });
  };
  GroundGL.prototype.fpBuild = function (R, ci, cj) {
    const city = R.game.city, W = city.W, H = city.H;
    const FPC = this.fpSpan, sh = new PolyBuf(false), top = new PolyBuf(true), edge = new LineBuf(), tree = new PolyBuf(false);
    const i0 = ci * FPC, j0 = cj * FPC, i1 = Math.min(W, i0 + FPC), j1 = Math.min(H, j0 + FPC);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const c = j * W + i;
      if (!R.isLmCenter(c)) {
        const bl = R.cellBuildings(c);
        if (bl) for (let k = 0; k < bl.length; k++) {
          // 顺街转动的楼（v3.2）：四个角按朝向转动，投影取楼与投影的凸包
          const b = bl[k], q = CM.Renderer.bldCorners(b, i, j);
          const L = Math.min(0.32, 0.004 + b[4] * 0.0026);
          const hull = CM.Renderer.convexHull(q.concat(q.map(p => [p[0] + L * 0.8, p[1] + L * 0.6])));
          sh.ring(hull.flat(), [], null);
          const col = R.bldTopColor(c, b[8], b), rgba = [col[0] / 255, col[1] / 255, col[2] / 255, 1];
          top.quad(q, rgba);
          edge.poly([q[0][0], q[0][1], q[1][0], q[1][1], q[2][0], q[2][1], q[3][0], q[3][1]], 0, 0, true);
        }
      }
      const Lu = city.lu[c];
      if ((Lu !== LU.PARK && Lu !== LU.HILL && city.wood[c] < 0.5)) continue;
      for (let k = 0; k < 4; k++) {
        const x = i + 0.12 + U.hash2(c, k, 61) * 0.76, y = j + 0.12 + U.hash2(c, k, 62) * 0.76;
        if (city.waterAt(x, y) || city.bmask[Math.floor(y * city.BS) * city.BW + Math.floor(x * city.BS)] >= 2) continue;
        const o = []; for (let q = 0; q < 8; q++) { const a = q / 8 * Math.PI * 2; o.push([x + Math.cos(a) * 0.06, y + Math.sin(a) * 0.06]); }
        tree.quad(o, null);
      }
    }
    const T = this.T, g = new T.Group(); g.renderOrder = 0;
    const add = (buf, order, mat) => { if (!buf.n && !(buf.count && buf.count())) return; const geo = buf.geometry(), m = new T.Mesh(geo, mat); m.renderOrder = order; m.frustumCulled = false; m.matrixAutoUpdate = false; g.add(m); };
    add(sh, -86.6, this.fpMat.sh); add(top, -86.5, this.fpMat.top); if (edge.count()) add(edge, -86.4, this.fpMat.edge); add(tree, -86.3, this.fpMat.tree);
    return g;
  };
  GroundGL.prototype.syncFootprints = function (R, on, view) {
    if (!this.fp) { this.fp = new Map(); this.fpGroup = new this.T.Group(); this.group.add(this.fpGroup); this.fpMat = { sh: this.mat('poly'), top: this.mat('poly', { vcol: true }), edge: this.mat('line', { wp: 1 }), tree: this.mat('poly') }; }
    const FPC=this.fpSpan=16;
    const city = R.game.city, key = R.themeName + ':' + (R.styleEpoch || 0);
    if (this.fpKey !== key) { this.fpKey = key; this.fp.forEach(function (e) { e.stale = true; }); { const TH = R.surfaceTheme(); v4(this.fpMat.sh.uniforms.uColor, parseColor(TH.shadow2d)); v4(this.fpMat.edge.uniforms.uColor, parseColor(TH.bldStroke)); v4(this.fpMat.tree.uniforms.uColor, parseColor(TH.parkTree)); } }
    this.fpGroup.visible = !!on;
    this.fpMat.sh.visible = CM.Settings.get('lighting') !== false;
    if (!on) return 0;
    const W = city.W, H = city.H, ci0 = Math.max(0, Math.floor(view.x0 / FPC)), ci1 = Math.min(Math.ceil(W / FPC) - 1, Math.floor(view.x1 / FPC)), cj0 = Math.max(0, Math.floor(view.y0 / FPC)), cj1 = Math.min(Math.ceil(H / FPC) - 1, Math.floor(view.y1 / FPC));
    const cx = (view.x0 + view.x1) / 2, cy = (view.y0 + view.y1) / 2, todo = [], frame = R.frame;
    this.fp.forEach(function (e) { e.g.visible = false; });
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      const k = ci + ':' + cj, e = this.fp.get(k);
      if (e) { e.g.visible = true; e.used = frame; }
      if (!e || e.stale) todo.push({ k: k, ci: ci, cj: cj, d: Math.abs((ci + 0.5) * FPC - cx) + Math.abs((cj + 0.5) * FPC - cy) });
    }
    todo.sort(function (a, b) { return a.d - b.d; });
    const t0 = performance.now(); let n = 0;
    for (const q of todo) {
      if (n && performance.now() - t0 > 6) break;
      const old = this.fp.get(q.k), g = this.fpBuild(R, q.ci, q.cj); n++;
      if (old) this.fpDispose(old);
      this.fpGroup.add(g); this.fp.set(q.k, { g: g, used: frame, stale: false });
    }
    if (this.fp.size > 260) { const list = Array.from(this.fp.entries()).filter(function (x) { return x[1].used < frame; }).sort(function (a, b) { return a[1].used - b[1].used; }); for (let i = 0; i < list.length && this.fp.size > 200; i++) { this.fpDispose(list[i][1]); this.fp.delete(list[i][0]); } }
    return todo.length - n;
  };
  GroundGL.prototype.fpDispose = function (e) { this.fpGroup.remove(e.g); e.g.children.forEach(function (m) { m.geometry.dispose(); }); };
  GroundGL.prototype.fpClear = function () {
    if (!this.fp) return;
    this.fp.forEach((e) => this.fpDispose(e));
    this.fpGroup.removeFromParent();
    for (const mat of Object.values(this.fpMat)) mat.dispose();
    this.fp = this.fpGroup = this.fpMat = this.fpKey = null;
  };

  // 只在相应的通车或街区纹理变化后检查。共用几何的路缘和路面只查一次，
  // 立体道路的临时遮挡仍由着色器处理，切换视角时不会漏画。
  function tileHasLines(geo, flags, channel) {
    const tile = geo.groundTile;
    if (tile.texId !== flags.id || tile.flagsVersion !== flags.version) {
      const keys = geo.attributes.iX.array, data = flags.image.data;
      tile.texId = flags.id; tile.flagsVersion = flags.version;
      tile.open = false;
      for (let i = 1; i < keys.length; i += 3) {
        if (data[keys[i] * 4 + channel] >= 128) { tile.open = true; break; }
      }
    }
    return tile.open;
  }
  // 各等级道路使用同一套格网。按格汇总真实范围（包括跨格桥梁），
  // 只保留现有几何的引用；同一路面的两遍描画共用一次可见性判断。
  function indexRoads(layers) {
    const bins = new Map(), shared = new Map();
    for (const layer of layers.values()) {
      if (layer.opt?.road == null) continue;
      for (const mesh of layer.parts) {
        const geo = mesh.geometry, b = geo.groundTile;
        const prior = shared.get(geo);
        if (prior) { prior.edge = mesh; continue; }
        let bin = bins.get(b.cell);
        if (!bin) {
          bin = { x0:b.x0, y0:b.y0, x1:b.x1, y1:b.y1, roads:[], active:true };
          bins.set(b.cell, bin);
        } else extendBounds(bin, b);
        const road = { mesh, edge:null, local:layer.opt.road === 0, uniforms:layer.mat.uniforms };
        bin.roads.push(road);
        shared.set(geo, road);
      }
    }
    return Array.from(bins.values());
  }
  // 与原逐块判断相同。最远端的线宽留白覆盖路缘、桥影和斜接外扩。
  function roadInView(planes, b, dx, dy, dz, near, k) {
    const far = dz + dx * (dx < 0 ? b.x0 : b.x1) + dy * (dy < 0 ? b.y0 : b.y1);
    return inGroundView(planes, b, .4 + 10 * Math.max(near, far) / k);
  }
  GroundGL.prototype.selectGround = function () {
    const V = this.V, S = this.S, cam = V.camera;
    // 2D 用另一台正交相机，切回平面时撤销上一次透视裁剪。
    const planes = this.group.parent === V.gGround && cam.isPerspectiveCamera && V.frustum?.planes;
    if (!planes && !this.clipped) return;
    this.clipped = !!planes;
    const eye = cam.matrixWorldInverse.elements, k = S.uRes.value.y / (2 * S.uTanH.value);
    const dx = -eye[2], dy = -eye[10], dz = -eye[14], limit = k * S.uPPC.value * 1.001;
    const bins = this.roadIndex || (this.roadIndex = indexRoads(this.layers));
    for (const bin of bins) {
      const active = !planes || roadInView(planes, bin, dx, dy, dz, cam.near, k);
      if (!active && !bin.active) continue;
      bin.active = active;
      for (const road of bin.roads) {
        let visible = active;
        if (visible && planes) {
          const geo = road.mesh.geometry, b = geo.groundTile;
          const near = dz + dx * (dx < 0 ? b.x1 : b.x0) + dy * (dy < 0 ? b.y1 : b.y0);
          const flags = road.uniforms.uFlags.value;
          visible = !(road.local && near * LOCAL_ROAD_FADE > limit) &&
            roadInView(planes, b, dx, dy, dz, cam.near, k) &&
            (!flags || tileHasLines(geo, flags, road.local ? 3 : 0));
        }
        road.mesh.visible = visible;
        if (road.edge) road.edge.visible = visible;
      }
    }
    for (const layer of this.layers.values()) {
      const g = layer.mesh.geometry;
      if (g.groundTiles) {
        if (layer.name.endsWith('#a')) selectPolygons(g, planes);
        continue;
      }
      const opt = layer.opt;
      if (!opt || !layer.parts || opt.road != null) continue;
      const u = layer.mat.uniforms, fade = u.uFade.value.x, flags = opt.vis && u.uFlags.value;
      if (!flags && !fade) continue;
      for (const m of layer.parts) {
        if (!planes) { m.visible = true; continue; }
        const geo = m.geometry, b = geo.groundTile;
        const near = dz + dx * (dx < 0 ? b.x1 : b.x0) + dy * (dy < 0 ? b.y1 : b.y0);
        m.visible = !(fade && near * fade > limit) && (!flags || tileHasLines(geo, flags, opt.vis === 1 ? 3 : 0));
      }
    }
  };

  // ---------------- 每帧 ----------------
  GroundGL.prototype.sync = function (R, alpha) {
    const city = R.game.city;
    if (this.city !== city) this.buildStatic(R);
    this.surface = R.th; this.surfaceKey = R.themeName;
    this.S.uNight.value = R.th.night ? 1 : 0;
    const L=this.V.sunDir;
    if(L && L[1]>.01)this.S.uCast.value.set(-L[0]/L[1],-L[2]/L[1]);
    this.syncCells(R, this.sig.cellTheme !== this.surfaceKey); this.sig.cellTheme = this.surfaceKey;
    this.syncHill(R); this.syncFlags(R); this.syncReclaim(R); this.syncSites(R); this.syncLock(R); this.syncColors(R);
    // 每帧的公共参数：设备像素分辨率、线宽系数、每格像素的口径（与原位图级别一致：按不超过 1.5 的像素比计）
    const V = this.V, pr = V.pr || 1, cam = V.camera;
    const sz = V.r.getDrawingBufferSize(this.S.uRes.value); sz.set(Math.max(1, sz.x), Math.max(1, sz.y));
    this.S.uLW.value = 1.1 * Math.min(pr, 1.5);
    this.S.uTanH.value = Math.tan(cam.fov * Math.PI / 360);
    this.S.uNear.value = cam.near;
    this.S.uPPC.value = Math.min(pr, 1.5) / pr;
    this.S.uAlpha.value = alpha;
    this.selectGround();
    // 水面波纹（v3.3）：白天约 ±2%、夜里约 ±3% 亮度；减少动态效果时停在一帧
    this.S.uRip.value = R.th && R.th.night ? 0.03 : 0.02;
    if (!(CM.Settings && CM.Settings.reducedMotion && CM.Settings.reducedMotion())) this.S.uTime.value = (R.time || 0) % 6283.2;
    this.group.visible = true;
  };
  GroundGL.prototype.lines = function (name, order, buf, opt) { return lineLayer(this, name, order, buf, opt); };
  // 供其他地图（铁路接管小地图）复用的构件：几何缓冲、颜色解析
  GroundGL.kit = { FanBuf: FanBuf, LineBuf: LineBuf, PolyBuf: PolyBuf, parseColor: parseColor, v4: v4 };
  CM.GroundGL = GroundGL;
})(window.CM);
