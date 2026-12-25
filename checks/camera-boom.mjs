// Synthetic camera frames. The accompanying browser trace tests the real
// mesh ray. Here the occluder can move independently of the normal boom.
import assert from 'node:assert/strict';
import {Object3D,PerspectiveCamera} from '../vendor/three.module.min.js';
import {clearSight} from '../camera.js';

const chest=new Object3D(),eye=new PerspectiveCamera();
let free=1;
const clear=clearSight(eye,()=>free);
function step(s,d,limit,mode=0) {
  eye.position.set(d,.26,0);
  eye.fov=60;
  free=limit;
  clear(s,mode,1/60,chest);
  return eye.position.x;
}
const run={caughtAt:6};
assert.equal(step(run,10,1),10);
assert(step(run,10,0)>9); // no snap to the minimum in one frame
for(let i=0;i<20;i++)step(run,10,0);
assert.equal(step(run,10,0),2.25);
assert.equal(step(run,6,1),2.25);
run.end='impact';
const handoff=step(run,6,1);
assert(handoff>2.25&&handoff<3);
const tow={tow:true,driver:{}};
assert.equal(step(tow,10,.4),10);
tow.driver=null;
assert(step(tow,10,.4)>9);
for(let i=0;i<20;i++)step(tow,10,.4);
assert.equal(step(tow,10,.4),4);
assert.equal(step(tow,10,.4,4),10);
assert.equal(step({caughtAt:4,wing:true},10,.4),10);
assert.equal(step({caughtAt:4,shoreward:true},10,.4),10);
assert.equal(step({caughtAt:4,open:true},10,.4),10);
assert.equal(step({caughtAt:8},1.5,0),1.5);
console.log('Range, recovery, handoff, tow release and camera mode checks passed');
