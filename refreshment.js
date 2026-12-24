// Simulation-time, one-way arm response. Replays own their state, the
// Wasm call only borrows the scratch space for this one fixed step.
import {wasm} from './native.js';
import {Vector3} from './vendor/three.module.min.js';
const scratch=new Float64Array(wasm.memory.buffer,wasm.drink_ptr(),12);
export function steadyDrink(s,dt,before){
  const pose=s.glass??=new Float64Array([0,1,0,0,0,0,0,0,0,0,0,0]);
  const v=s.velocity;
  scratch.set(pose);
  wasm.drink_step(dt,(v.x-before.x)/dt,(v.y-before.y)/dt,(v.z-before.z)/dt);
  pose.set(scratch);
}
export function drinkPose(s,group){
  if(!s.glass)return;
  const inverse=group.quaternion.clone().invert();
  const local=i=>{
    const a=new Vector3().fromArray(s.glass,i).applyQuaternion(inverse);
    a.z*=group.scale.z;
    return a;
  };
  const up=local(0);
  // Limit the wrist's reach as the lounger goes over the lip.
  const radius=Math.hypot(up.x,up.z);
  if(up.y<.82&&radius>1e-7)up.set(.57236*up.x/radius,.82,.57236*up.z/radius).normalize();
  return {up,offset:local(6)};
}
