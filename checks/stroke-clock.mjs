// Integrate a step in requested effort on a held pose. No free-flight
// trajectory or joint solver is involved in this actuator check.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {prepareBail} from '../bail-brace.js';
const V=(...x)=>new T.Vector3(...x);
const rider=createDoug(T,3);
rider.update({stand:0,t:2,effort:0});
let count=0;
for(const hz of [120,240,960,3840])for(const effort of [0,.001,.006,.02,.1,1]){
  const d=makeDoll(T,rider.rig,V(),V());
  const b=prepareBail(d,V(),V(),0,V(1,0,0));
  for(let i=1;i<=hz;i++){
    for(const a of d.particles)a.v.set(0,0,0);
    const t=i/hz;
    b.brace(1/hz,V(),undefined,0,0,t<=.5?effort:0);
    const amount=effort*(1-Math.exp(-7*Math.min(t,.5)))*Math.exp(-7*Math.max(0,t-.5));
    assert.ok(Math.abs(b.stroke-(amount<.002?0:amount))<1e-12,'stroke integration at '+hz+' Hz and '+effort+' effort');
    count++;
  }
}
console.log(count,'held-pose sculling response samples match the first-order actuator.');
