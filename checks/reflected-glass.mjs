// The returning jet can cross the lens long before the main pocket.
// Exercise the real rider transmission pass without requiring a GPU.
// Two angles from the same wave must agree on the physical return.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {setBreak,breaks} from '../breaks.js';
import {swell} from '../swell.js';
import {transmissionView} from '../transmission.js';

setBreak(breaks.find(b=>b.id==='wedge').index);
const scene=new T.Scene(),rig={group:new T.Group()};
scene.add(rig.group);
const uniforms={glassStrength:{},glassImage:{},glassMatrix:{value:new T.Matrix4()},glassEye:{value:new T.Vector3()}};
const sea={uniforms,prepareDepth(){}};
const eye=new T.PerspectiveCamera(60,1.8,.1,300);
let pass=0,alpha=1,target=null,buffer=null;
const renderer={
  getClearAlpha:()=>alpha,setClearAlpha:v=>alpha=v,
  getRenderTarget:()=>target,setRenderTarget:t=>target=t,
  render:(root,camera)=>{
    assert.equal(root,scene);
    assert.equal(alpha,0);
    assert(camera.layers.test(rig.group.layers));
    assert(target?.isWebGLRenderTarget);
    if(buffer)assert.equal(target,buffer);
    buffer=target;
    pass++;
  }
};
const draw=transmissionView(renderer,scene,sea);
function check(observation,range,enabled){
  eye.position.set(range,2,1);
  eye.lookAt(0,.48,0);
  const last=pass;
  draw(eye,rig,{stand:1,...observation});
  assert.equal(pass-last,+enabled);
  assert.equal(uniforms.glassStrength.value,+enabled);
  assert.equal(alpha,1);assert.equal(target,null);
}
const crossing=swell(9.22,88.3);
assert(crossing.pocket>25&&crossing.cross);
check(crossing,3,true);
check(crossing,-5,true);
check({...crossing,cross:false},3,false);
check(swell(7,142),3,false);
check(swell(9,70),3,true);
check({...crossing,open:true},3,false);
console.log('Two reflected views and main pocket covered, irrelevant views skipped. Render target reused.');
