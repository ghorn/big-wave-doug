import assert from 'node:assert/strict';
import {Object3D,PerspectiveCamera,Vector3} from '../vendor/three.module.min.js';
import {clearSight} from '../camera.js';

// A ray from the torso can stay clear after the lower part of the
// rider becomes obstructed. A steeper ray eventually clears both.
const camera=new PerspectiveCamera(60,1.65);
const chest=new Object3D(),focus=new Vector3(0,.26,0);
const eye=new Vector3(-5,2.26,-2);
const baseline=eye.clone().sub(focus).normalize();
let obstacle='none';
const clearance=(x,y,z,dx,dy,dz)=>{
  if(obstacle==='none')return 1;
  if(obstacle==='lower')return y<0?.22:1;
  return Math.atan2(dy,Math.hypot(dx,dz))>.78?1:.22;
};
const clear=clearSight(camera,clearance);
const state={caughtAt:3,backside:true,elapsed:4,velocity:new Vector3(0,-2,4)};
const dt=1/60;
const tick=(mode=1)=>{
  state.elapsed+=dt;
  camera.position.copy(eye);
  camera.lookAt(.35,.7,.45);
  camera.updateMatrixWorld();
  const original=focus.clone().project(camera);
  const orientation=camera.quaternion.clone();
  clear(state,mode,dt,chest);
  camera.updateMatrixWorld();
  const direction=camera.position.clone().sub(focus).normalize();
  const elevation=baseline.angleTo(direction);
  assert(Math.abs(camera.quaternion.angleTo(orientation)-elevation)<1e-7);
  const observed=focus.clone().project(camera);
  if(camera.fov===60){
    // With no radial correction, orbiting the eye and view together
    // preserves the rider's projected torso even with an off-axis aim.
    assert(Math.hypot(original.x-observed.x,original.y-observed.y)<1e-7);
  }
  assert(camera.position.distanceTo(focus)>=2.25-1e-7);
  return elevation;
};
assert(tick()<1e-7);
obstacle='lower';
let prior=tick();
for(let i=0;i<24;i++){
  const a=tick();
  assert(Math.abs(a-prior)<1.18*dt+1e-7);
  prior=a;
}
assert(prior>.08&&prior<.18);
obstacle='cover';
for(let i=0;i<35;i++){
  const a=tick();
  assert(Math.abs(a-prior)<1.18*dt+1e-7);
  prior=a;
}
assert(prior>.36&&prior<.56);
state.backside=false;state.returnAt=state.elapsed;
for(let i=0;i<10;i++)assert(tick()>.36);
obstacle='none';
for(let i=0;i<72;i++){
  const a=tick();
  assert(Math.abs(a-prior)<1.18*dt+1e-7);
  prior=a;
}
assert(prior<.001);
state.backside=true;
obstacle='cover';
assert(tick(0)<1e-7);
console.log('Chase-only crest orbit, torso framing, rate and return continuity passed');
