'use strict';
// 楼身、裙楼与屋顶全程保留原形状和材质。近景批次仅叠加入口、设备及细部。
(function (api) {
  const roofs=[0xb5b8ae,0xadac9f,0xbabfb9,0xc1bdb3,0xafb8b8,0xbcb4a4];
  const panels=[0x82949b,0x9faead,0x889ea9,0x819196,0xa8aaa5,0x8b9fa3];
  const caps=[...roofs,...panels,0x8d9089,0x726e65,0x946b5b,0x835b50,0x617477,0xd2cabe,0x999489,0xbfc4c2,
    0x706862,0x917467,0x887771,0xa5765e,0xb6b3a5,0xd2cab6,0xb5b5a8,0xbcaa8a,0x918679,0xbab6aa,0xd0c9b7,
    0xc2c6c6,0xc8c7bb,0xc6c0b7,0xc2c8c7];
  function skinMaterial(T) {
    const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,flatShading:true});
    const uniforms={mapNight:{value:0},mapReal:{value:1},estate:{value:0},
      cmTrim:{value:1},cmRoofs:{value:caps.map(hex=>new T.Color(hex))},cmAccent:{value:new T.Vector4(0,0,0,0)}};
    mat.userData.uniforms=uniforms;
    mat.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,uniforms);
      const vary='varying vec3 cmFacade; varying vec3 cmSkinNormal; varying float cmHeight;\n';
      shader.vertexShader=vary+'attribute float skin;\nuniform vec3 cmRoofs['+caps.length+'];\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        #ifdef USE_INSTANCING_COLOR
          vec3 extent=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
          vec3 wall=position*extent;
          cmHeight=wall.y+instanceMatrix[3].y;
          vec2 coord=vec2(abs(normal.x)>.5?wall.z:wall.x,cmHeight);
          float type=floor(instanceColor.r)+floor(instanceColor.g)*.01;
          vColor.rgb=fract(instanceColor.rgb);
          if (skin<-.5) {
            vColor.rgb=cmRoofs[int(floor(instanceColor.b))];
            type=skin< -1.5?-skin:0.;
            coord=wall.xz;
            if (skin< -7.) {type=5.07;vColor.rgb=vec3(.191,.305,.356);}
          } else if (skin>.5) type=0.;
          cmFacade=vec3(coord,type);
          cmSkinNormal=normalMatrix*mat3(instanceMatrix)*(normal/max(extent*extent,vec3(.00001)));
        #else
          cmFacade=vec3(uv,skin);cmSkinNormal=normalMatrix*normal;cmHeight=position.y;
        #endif`);
      shader.fragmentShader=vary+`
        uniform float mapNight;
        uniform float mapReal,estate,cmTrim;
        uniform vec4 cmAccent;
        float cmHash(vec2 p){
          vec3 v=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
          v+=dot(v,v.yzx+19.19);
          return fract((v.x+v.y)*v.z);
        }
        float cmLine(float v,float inset,float blur){return smoothstep(inset-blur,inset+blur,min(v,1.-v));}
      `+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float detailTag=step(30.,cmFacade.z);
        if (detailTag>.5 && cmTrim<1. && fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))>=cmTrim) discard;
        float type=floor(mod(cmFacade.z+.001,16.));
        vec3 roomLight=vec3(0.);
        float cmGlazing=0.;
        vec3 plain=mix(vec3(.872,.905,.957),vec3(.935,.956,.989),step(.6,abs((vec4(cmSkinNormal,0.)*viewMatrix).y)));
        vec3 color=diffuseColor.rgb;
        // 园区保留其标志性砖墙、绿瓦。旧图风格的普通楼房以灰白墙身、灰蓝窗格为主。
        if(mapReal<.5) {
          if(estate>.5) diffuseColor.rgb=mix(plain,color,.59);
          else if(cmHeight<.06) diffuseColor.rgb=cmHeight<-.06?vec3(.835,.876,.814):cmHeight>.025?vec3(1.):vec3(.888,.91,.944);
          else diffuseColor.rgb=mix(plain,vec3(.65,.738,.82),step(.05,color.b-color.r)*.55);
        }
        // 按像素覆盖率淡化细密分缝，远景保留各类屋面和窗格的平均色。
        if(type>4.5){
          float kind=fract(cmFacade.z+.001);
          vec2 uv=cmFacade.xy;
          if(type<5.5){
            roomLight=color*kind*mapNight;
          }else if(type<6.5){
            // 立边咬合金属板、筒瓦和开孔铝板
            bool tiles=kind>.4 && kind<.7;
            vec2 q=uv/(tiles?vec2(.31,.52):kind>.7?vec2(1.28,1.62):vec2(.84,6.));
            vec2 aa=max(fwidth(q)*.55,vec2(.0004));
            float lod=1.-smoothstep(.12,.56,max(aa.x,aa.y));
            float joint=cmLine(fract(q.x),.031,aa.x)*cmLine(fract(q.y),.028,aa.y);
            float relief=tiles?sin(q.x*6.283)*.14:kind>.7?(cmHash(floor(q))-.5)*.2:.03*cos(q.x*6.283);
            diffuseColor.rgb*=1.+(relief-.38*(1.-joint))*lod;
            if(kind>.7){
              vec2 hole=uv/.147;
              float shape=length(fract(hole)-.5);
              float beam=1.-smoothstep(.09,.47,max(fwidth(hole.x),fwidth(hole.y)));
              diffuseColor.rgb*=mix(.96,.65+.35*smoothstep(.16,.32,shape),beam);
            }
          }else if(type<7.5){
            // 门厅通高玻璃与金属竖梃
            vec2 q=uv/vec2(1.66,3.74);
            vec2 aa=max(vec2(.0008),fwidth(q)*.6);
            float lod=1.-smoothstep(.15,.62,max(aa.x,aa.y));
            float clear=cmLine(fract(q.x),.036,aa.x)*cmLine(fract(q.y),.019,aa.y);
            float pane=mix(.91,clear,lod);
            cmGlazing=pane*.83;
            float edge=pow(1.-abs(dot(normalize(vViewPosition),normalize(cmSkinNormal))),3.);
            diffuseColor.rgb=mix(vec3(.52,.57,.58),color*(.82+.23*edge),pane);
            roomLight=mapNight*pane*kind*vec3(.89,.66,.39)*(.67+.28*cmHash(floor(q/vec2(3.,1.))));
          }else if(type>8.5){
            // 金属镀膜玻璃。分格依据米制立面，曲面上的天空高光保持暖色。
            vec2 q=uv/vec2(1.36,3.6);
            vec2 aa=max(fwidth(q)*.61,vec2(.002));
            float fine=1.-smoothstep(.22,.76,max(aa.x,aa.y));
            float seam=cmLine(fract(q.x),.029,aa.x)*cmLine(fract(q.y),.041,aa.y);
            float lateral=pow(1.-abs(dot(normalize(vViewPosition),normalize(cmSkinNormal))),2.);
            diffuseColor.rgb*=.83+.29*lateral+fine*(.13*(cmHash(floor(q))-.4)-.28*(1.-seam));
            cmGlazing=.12+.22*lateral;
            roomLight=mapNight*vec3(.68,.36,.112)*kind*mix(.53,seam*cmHash(floor(q/vec2(2.,1.))),fine);
          }else{
            vec3 uvw=vec3(uv,1.-uv.x-uv.y);
            vec3 q=uvw*6.;
            vec3 aa=max(vec3(.001),fwidth(q)*.65);
            vec3 seam=min(fract(q),1.-fract(q))/aa;
            float e=min(seam.x,min(seam.y,seam.z));
            float joint=(1.-smoothstep(.1,1.08,e))*(1.-smoothstep(.14,.52,max(aa.x,aa.y)));
            if(kind>.5){
              diffuseColor.rgb=mix(color,vec3(.54,.6,.61),joint*.92);
              roomLight=vec3(.358,.244,.123)*mapNight*(1.-joint)*(.75+.2*uv.y);
            }else diffuseColor.rgb*=1.-.32*joint;
          }
        }else
        if(type>0.5){
          float seed=floor(fract(cmFacade.z+0.001)*100.);
          bool glass=type>1.5 && type<2.5;
          bool shop=type>3.5 && type<4.5;
          vec2 span=glass ? vec2(1.68,3.85) : shop ? vec2(3.2,4.2) : type>2.5 ? vec2(4.8,5.2):vec2(3.65,3.1);
          vec2 pos=cmFacade.xy/span;
          vec2 cell=fract(pos),id=floor(pos);
          vec2 aa=max(vec2(.0005),.5*fwidth(pos));
          float detail=1.-smoothstep(.14,.56,max(aa.y,aa.x*.6));
          float group=cmHash(floor(id*vec2(.33,1.))+seed);
          float jitter=cmHash(id+seed);
          float band=glass?.096:shop?.1:type>2.5?.29:.225;
          float clear=cmLine(cell.x,glass?.043:shop?.059:.164,aa.x)*cmLine(cell.y,band,aa.y);
          float total=glass?.76:shop?.71:.36;
          float panes=mix(total,clear,detail);
          cmGlazing=panes*(glass?.72:shop?.38:.19);
          float sky=clamp(abs(normalize(vViewPosition).y)*.85+.3,0.,1.);
          vec3 aspect=mix(vec3(.22,.34,.4),vec3(.61,.8,.91),sky);
          float stripe=sin(cmFacade.y*.036+seed*2.)*.045+sin(cmFacade.x*.039)*.02;
          vec3 coat=diffuseColor.rgb;
          vec3 windowCol=glass ? mix(coat*.82,aspect,.55+stripe):mix(vec3(.225,.302,.344),coat*.47,.34);
          if (shop) windowCol=mix(windowCol,aspect,.32);
          windowCol*=1.+((jitter-.5)*.14+(group-.5)*.18)*detail;
          if (glass) windowCol+=vec3(.09,.13,.16)*pow(1.-abs(dot(normalize(vViewPosition),normalize(cmSkinNormal))),3.);
          float rim=cmLine(cell.y,.05,aa.y);
          vec3 face=mix(coat*(1.-.12*(1.-rim)*detail),windowCol,panes);
          diffuseColor.rgb=mix(coat*(1.-.265*panes),face,mapReal);
          if (mapNight>.5) {
            // 每栋楼的亮灯率、成组办公室与住户分开取样，缩小时保留各自的平均亮度。
            float busy=cmHash(vec2(seed,17.));
            float rate=shop?.61+.29*busy:glass?.23+.36*busy:type>2.5?.06+.1*busy:.21+.34*busy;
            float roll=glass?mix(group,cmHash(vec2(id.y,seed)),.23):shop?group:mix(jitter,group,.18);
            float lit=smoothstep(.915-rate,1.03-rate,roll);
            if(glass) lit=max(lit,.42*step(.75,cmHash(vec2(id.y,seed+18.))));
            float warmth=mix(cmHash(vec2(seed,11.)),cmHash(vec2(seed+id.y,floor(id.x*.45))),detail);
            vec3 amber=mix(vec3(1.,.565,.239),vec3(1.,.844,.603),warmth);
            vec3 cool=mix(vec3(.54,.737,.93),vec3(.985,.934,.819),warmth);
            vec3 lamp=mix(amber,cool,glass?.74:shop?.25:mix(.08,step(.84,group)*.52,detail));
            // 远处无法分辨单窗时只保留楼层之间的明暗起伏，沿同一套窗格连续积分。
            float r=1.-smoothstep(.41,1.16,aa.y);
            float floorLight=mix(.58,cmHash(vec2(seed,floor(id.y*.5))),r);
            float glow=mix(rate*(.37+.57*floorLight),lit*(.42+.46*group),detail);
            float bright=shop?.55:glass?.58:type>2.5?.35:.74;
            // 底层门面和雨篷下的柔光，限制在低处两层以内。
            float foot=1.-smoothstep(1.9,7.5,cmHeight);
            roomLight+=lamp*foot*(shop?.158:glass?.067:.022)*mapReal;
            diffuseColor.rgb*=mix(.91,.78,mapReal);
            roomLight+=lamp*glow*panes*bright;
            if (glass) roomLight+=vec3(.023,.034,.05)*mapReal*panes;
            roomLight+=lamp*glow*(1.-panes)*.042*detail;
          }
        }
        if (estate>.5 && mapReal>.5 && mapNight>.5) {
          // 专属建筑分区照明。只作用在实体表面，遮挡、投影和水中镜像沿用原有深度关系。
          float h=clamp((cmHeight-cmAccent.y)*cmAccent.z,0.,1.);
          float n=abs((vec4(normalize(cmSkinNormal),0.)*viewMatrix).y);
          float wall=1.-smoothstep(.42,.96,n);
          float k=cmFacade.z>=16.?0.:cmAccent.x;
          float crown=smoothstep(.78,.985,h);
          float rise=1.-smoothstep(.0,.36,h);
          float luma=dot(color,vec3(.26,.61,.13));
          vec3 stone=mix(vec3(.94,.583,.283),vec3(.97,.846,.582),cmAccent.w);
          vec3 silver=vec3(.537,.769,.976);
          vec3 wash=stone*(.037+.119*rise+.046*crown);
          if(k<.5){
            // 交通枢纽、大学、医院和商场的檐下泛光与立面反射。
            wash=mix(stone,silver,.33)*(.053+.23*rise+.102*crown);
          } else if(k<1.5) {
            // 限制亮部，保留斜撑、观景层和天线之间的明暗间隔。
            vec3 band=mix(vec3(.174,.364,.51),vec3(.224,.342,.61),smoothstep(.07,.36,h));
            band=mix(band,vec3(.466,.249,.38),smoothstep(.35,.58,h));
            band=mix(band,vec3(.775,.529,.323),smoothstep(.56,.75,h));
            band=mix(band,vec3(.368,.51,.695),smoothstep(.74,.9,h));
            float ribs=.043+.391*smoothstep(.19,.62,luma);
            wash=band*ribs*(.9+.07*sin(h*49.))*(.39+.61*smoothstep(.0,.078,h));
            roomLight*=.55;
          } else if(k<2.5) {
            // 商务塔楼保留深色玻璃，勾出竖向肋、斜网格和顶部灯冠。
            wash=mix(silver,stone,cmAccent.w)*(.037+.14*rise+.44*pow(crown,2.)+.184*smoothstep(.31,.67,luma));
          } else if(k<3.5) {
            // 传统建筑不染蓝。照亮檐口、石阶与门廊，深色瓦面控制在低亮度。
            wash=stone*(.11+.34*rise+.16*crown+.21*wall);
            wash*=.4+.66*smoothstep(.08,.51,luma)+.47*wall;
          } else if(k<4.5) {
            // 场馆白色肋板与曲面屋盖在轮廓处接住反光。
            float shell=smoothstep(.28,.8,h);
            float seam=type==6.?smoothstep(.08,.29,fract(cmFacade.z)):0.;
            wash=mix(silver,stone,.21+.37*cmAccent.w)*(.071+.104*rise+(.36+.19*seam)*shell);
          } else {
            wash=vec3(1.,.514,.163)*(.18+.39*wall+.26*crown);
          }
          roomLight+=wash*(.21+.79*sqrt(max(0.,luma)))*(.58+.42*wall);
        }
      `).replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=roomLight;
      `);
    };
    mat.customProgramCacheKey=()=>'cm-native-city-skin';
    return mat;
  }
  api.skinMaterial = skinMaterial;
})(window.CM.NativeMap);
