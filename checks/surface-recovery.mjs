// The head aim is an internal neck adjustment. It must not move the
// whole body or create net spin in the absence of water loads.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {prepareBail} from '../bail-brace.js';
import {fixedStep as dt} from '../clock.js';

const V=(...a)=>new T.Vector3(...a);
function model(surface){
  const {rig,update}=createDoug(T,2);
  update({t:4,stand:.82,brace:.6,crouch:.55});
  const speed=V(1.2,.06,0),spin=V(.1,.1,-.12);
  const d=makeDoll(T,rig,speed,spin);
  const h=prepareBail(d,speed,spin,.82,V(1,0,0),true);
  const axis=V().subVectors(d.skull.p,d.hip.p).normalize();
  // Turn a supported starting pose almost horizontal, a common
  // geometry when the final part of a slow spill approaches the air.
  const pitch=new T.Quaternion().setFromUnitVectors(axis,V(1,.15,.0).normalize());
  for(const a of d.particles)a.p.sub(d.center).applyQuaternion(pitch).add(d.center);
  for(const a of d.particles)a.wet=1;
  let maximumError=0;
  function momentum(){
    const p=V(),l=V();
    for(const a of d.particles){
      p.addScaledVector(a.v,a.mass);
      l.addScaledVector(V().subVectors(a.p,d.center).cross(a.v),a.mass);
    }
    return [p,l];
  }
  for(let i=0;i<60;i++){
    const before=momentum();
    h.brace(dt,V(),{depth:.25,normal:V(0,1,0)},0,surface);
    const after=momentum();
    maximumError=Math.max(maximumError,...before.map((v,j)=>v.distanceTo(after[j])));
    d.step(dt,()=>{});
  }
  assert.ok(maximumError<1e-9);
  return {maximumError,recovery:h.recovery,headRelativeY:d.skull.p.y-d.ribs.p.y};
}
const ordinary=model(0),cue=model(.85);
assert.equal(ordinary.recovery,0);
assert(cue.recovery>.50);
assert(cue.headRelativeY>ordinary.headRelativeY);
console.log({ordinary,cue});
