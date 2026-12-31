import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// 对照完整的包围盒遍历。使用游戏自己的相机、视锥和 Three.js，无存档、无图形设备。
const load = file => readFileSync(new URL('../js/' + file, import.meta.url), 'utf8');
const CM = {U:{smooth:x=>x*x*(3-2*x),clamp:(v,a,b)=>Math.min(b,Math.max(a,v))},CFG:{}};
const env = vm.createContext({CM,console});
env.window = env;
env.self = env;
vm.runInContext(load('vendor/three/three.min.js'),env);
vm.runInContext(load('view3d.js'),env);
const T = env.THREE, v = Object.create(CM.View3D.prototype);
Object.assign(v, {camera:new T.PerspectiveCamera(35,1,.1,500),pv:new T.Matrix4(),pvi:new T.Matrix4(),
  frustum:new T.Frustum(),box:new T.Box3(),p3:[],p3i:[]});
let seed=347, tests=0, original=0, filtered=0;
const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
const intersects=T.Frustum.prototype.intersectsBox;
v.frustum.intersectsBox=function(b){filtered++;return intersects.call(this,b);};
for(const [w,h] of [[390,844],[1600,900],[844,390],[2560,1440]]) {
  for(let k=0;k<300;k++) {
    const W=k%3===0?248:407, H=k%3===0?172:319;
    const cam={cx:random()*(W+4)-2,cy:random()*(H+4)-2,pitch:12+78*random(),yaw:k%6?random()*12:k*Math.PI/2,
      zoom:5*Math.pow(130,random()),under:random()};
    v.setupCamera({w,h,cam,railFocus:k%5?null:{h:random()-.5},underDepth:1},k%4?1:random());
    const expected=[];
    for(let j=0;j*16<H;j++)for(let i=0;i*16<W;i++){
      v.box.min.set(i*16-.5,-.1,j*16-.5);
      v.box.max.set(Math.min(W,i*16+16)+.5,4,Math.min(H,j*16+16)+.5);
      original++;
      if(intersects.call(v.frustum,v.box))expected.push(i,j);
    }
    const got=v.visibleBlocks(W,H);
    assert.deepEqual([...got],expected);
    const before=filtered;
    assert.equal(v.visibleBlocks(W,H),got);
    assert.equal(filtered,before);
    tests++;
  }
}
assert.ok(filtered < original*.6);
console.log('PASS',tests,'views, matching visible blocks, box tests',original,'->',filtered);
