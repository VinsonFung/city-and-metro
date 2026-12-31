'use strict';
// 只解开当前视野首次用到的地标。CPU 与 GPU 的几何归 View3D 管理，换图只保留当前城市的压缩数据。
(function (CM,T) {
  if (!T || !CM.Models3D) return;
  const {Batch, facade, libraryStone, groundGlow, towerLights} = CM.Models3D.parts;
  const rejected = new WeakSet();

  // 硬边由三角面导数计算。不同墙色共用一次绘制，日夜共用同一套位置和索引。
  function walls(night) {
    const m = new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true,flatShading:true});
    if (night) m.userData.uDark={value:0};
    m.customProgramCacheKey=()=>night?'cm-landmark-wall-night-1':'cm-landmark-wall-1';
    m.onBeforeCompile=sh=>{
      sh.vertexShader=sh.vertexShader.replace('#include <color_vertex>',[
        '#include <color_vertex>',
        'vColor.rgb *= mix(.90,1.,smoothstep(0.,5.,position.y));'
      ].join('\n'));
      if(!night)return;
      sh.uniforms.uDark=m.userData.uDark;
      sh.vertexShader='attribute vec3 aGlow;\nvarying vec3 vGlow;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvGlow=aGlow*.6*mix(1.2,.8,clamp(position.y/45.,0.,1.));');
      sh.fragmentShader='varying vec3 vGlow;\nuniform float uDark;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\nfloat roof=smoothstep(.45,.93,abs((vec4(normal,0.)*viewMatrix).y));\ndiffuseColor.rgb*=mix(.97,.58,roof);\ntotalEmissiveRadiance+=vGlow*(1.-uDark)*mix(.94,.18,roof);');
    };
    return m;
  }
  function unpack(group,night,clock,batch) {
    const [type,counts,palette,size,payload]=group;
    const body=type==='body'||type==='night';
    const n=counts.reduce((a,b)=>a+b,0);
    if (!Number.isInteger(n)||n<3||n>65535||!Number.isInteger(size)||size<=0||size>300000||size%3||
        counts.length!==palette.length||(!body&&counts.length!==1)) throw Error('模型分组无效');
    const data=atob(payload),p=new Float32Array(n*3),idx=new Uint16Array(size);
    const normals=body?null:new Int8Array(n*3);
    let offset=0;
    function delta(){
      let a=0,shift=0,b;
      do{
        if(offset===data.length||shift>14)throw Error('模型数据缺失');
        b=data.charCodeAt(offset++);a|=(b&127)<<shift;shift+=7;
      }while(b&128);
      return (a>>>1)^-(a&1);
    }
    let x=0,y=0,z=0;
    for(let i=0;i<p.length;i+=3){
      p[i]=(x+=delta())*.02;p[i+1]=(y+=delta())*.02;p[i+2]=(z+=delta())*.02;
      if(normals){
        normals[i]=data.charCodeAt(offset++);normals[i+1]=data.charCodeAt(offset++);normals[i+2]=data.charCodeAt(offset++);
      }
    }
    let at=0;
    for(let i=0;i<size;i++){
      at+=delta();
      if(at<0||at>=n)throw Error('模型越界');
      idx[i]=at;
    }
    if(offset!==data.length)throw Error('地标格式不匹配');
    if(!batch){
      const colors=new Uint8Array(p.length);
      let base=0;
      for(let j=0;j<counts.length;j++){
        const c=palette[j][0],end=base+counts[j]*3;
        for(;base<end;base+=3){
          colors[base]=c>>>16;colors[base+1]=c>>>8;colors[base+2]=c;
        }
      }
      return {p,idx,colors,type};
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.BufferAttribute(p,3));g.setIndex(new T.BufferAttribute(idx,1));
    let mat;
    if(body){
      const rgb=new Uint8Array(n*3),glow=night?new Uint8Array(n*3):null;
      let base=0;
      for(let j=0;j<counts.length;j++){
        const c=palette[j][night?1:0],e=palette[j][2],end=base+3*counts[j];
        for(;base<end;base+=3){
          rgb[base]=c>>>16;rgb[base+1]=c>>>8;rgb[base+2]=c;
          if(glow){glow[base]=e>>>16;glow[base+1]=e>>>8;glow[base+2]=e;}
        }
      }
      g.setAttribute('color',new T.BufferAttribute(rgb,3,true));
      if(glow)g.setAttribute('aGlow',new T.BufferAttribute(glow,3,true));
      mat=walls(night);
    }else{
      g.setAttribute('normal',new T.BufferAttribute(normals,3,true));
      const [day,dark,,kind,seed,windows]=palette[0];
      if(kind==='glass')mat=facade(batch,night,seed,day,!!windows);
      else if(kind==='library')mat=libraryStone(batch,night);
      else if(kind==='led'){
        mat=batch.mat(night?dark:day,false);
        if(night)towerLights(mat,clock);
      }else throw Error('未知地标材质');
    }
    g.computeBoundingSphere();
    const mesh=new T.Mesh(g,mat);
    mesh.matrixAutoUpdate=false;
    mesh.castShadow=true;
    return mesh;
  }

  function create(lm,R){
    if(lm.fac||lm.stands||CM.DATA?.landmarkModels||!CM.LandmarkPacks)return null;
    const rec=CM.LandmarkPacks.get(CM.mapId,lm.id);
    if(!rec||typeof rec!=='object'||rejected.has(rec))return null;
    const night=!!R.th.night,group=new T.Group(),ownedMaterials=[],clock={value:0};
    try{
      let animated=false;
      const batch=new Batch();
      for(const part of rec.groups){
        if(part[0]==='night'&&!night)continue;
        if(part[0]==='led')animated=true;
        const mesh=unpack(part,night,clock,batch);
        group.add(mesh);ownedMaterials.push(mesh.material);
      }
      if(!ownedMaterials.length||!Number.isFinite(rec.rot))throw Error('空地标');
      if(night&&rec.glow&&!R.nativeSite)group.add(groundGlow(lm));
      group.position.set(lm.x,0,lm.y);
      group.rotation.y=R.nativeSite ? (rec.plotRot??rec.rot) : rec.rot;
      const cell=CM.CFG.CELL_M;
      group.scale.set(1/cell,2/cell,1/cell);
      group.userData.packed=lm.id;
      const model={group,ownedMaterials,kind:rec.kind,packed:true,custom:true,design:2};
      if(animated){
        model.lightTime=clock;
        model.animate=r=>{clock.value=r.time*(CM.Settings?.reducedMotion?.() ? .25 : 1);};
      }
      return model;
    }catch(error){
      for(const child of group.children)child.geometry.dispose();
      for(const material of ownedMaterials)material.dispose();
      rejected.add(rec);
      console.warn('地标改用本地生成',lm.id,error);
      return null;
    }
  }
  // 重制图直接把同一份米制顶点交给当前地块的批次，沿用其避让和照明规则。
  function unpackSite(rec){
    if(!rec?.siteShape||rejected.has(rec))return null;
    try{
      return rec.groups.filter(part=>part[0]!=='night').map(part=>unpack(part,false,null,null));
    }catch(error){
      rejected.add(rec);
      console.warn('地块改用原生建筑',error);
      return null;
    }
  }
  CM.PackedLandmarks={create,unpackSite};
})(window.CM,window.THREE);
