// Same incoming motion in still and translating water. Internal posture
// forces should neither accelerate the rider's center nor add angular momentum.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {prepareBail} from '../bail-brace.js';
import {bodyWater} from '../body-water.js';
import {fixedStep as dt} from '../clock.js';

const V=(...args)=>new T.Vector3(...args);
function momentum(d){
  const linear=V(),angular=V(),r=V();
  for(const p of d.particles){
    linear.addScaledVector(p.v,p.mass);
    angular.addScaledVector(r.subVectors(p.p,d.center).cross(p.v),p.mass);
  }
  return {linear,angular};
}
function settle(speed,eligible,current=V()){
  const rider=createDoug(T,2),{rig}=rider;
  rider.update({t:4,stand:.82,brace:.6,crouch:.55});
  rig.group.position.y=.06;
  const v=V(speed,0,0),spin=V(.2,.3,-.4);
  const d=makeDoll(T,rig,v.clone().add(current),spin);
  const brace=prepareBail(d,v,spin,.82,V(1,0,0),eligible);
  const hydro=bodyWater(d),normal=V(0,1,0);
  const initial={center:d.center.toArray(),velocity:d.velocity.toArray(),spin:momentum(d).angular.toArray()};
  const at=p=>({depth:-p.y,normal,velocity:current,foam:0});
  let residual=0,meanReach=0;
  const axis=V(),r=V(),hands=d.chains.filter(c=>!c.leg).map(c=>c.end);
  for(let i=0;i<60;i++){
    const pre=momentum(d);
    brace.brace(dt,current,at(d.center));
    const post=momentum(d);
    residual=Math.max(residual,pre.linear.distanceTo(post.linear),pre.angular.distanceTo(post.angular));
    hydro.prepare();
    d.step(dt,(p,t)=>hydro.load(p,at(p.p),t));
    hydro.finish(dt);
    axis.subVectors(d.skull.p,d.hip.p).normalize();
    for(const p of hands)meanReach+=r.subVectors(p.p,d.skull.p).dot(axis)/120;
  }
  assert(residual<1e-9);
  return {initial,guard:brace.guard,meanReach,residual,control:brace.control,entry:hydro.entry?.kind};
}
const dive=settle(2.2,false),easy=settle(2.2,true);
assert.deepEqual(easy.initial,dive.initial);
assert(easy.guard>.5 && easy.control===1);
assert(easy.meanReach<.75*dive.meanReach);
const moving=settle(2.2,true,V(5,0,-2));
assert(Math.abs(moving.meanReach-easy.meanReach)<1e-7);
assert(Math.abs(moving.guard-easy.guard)<1e-12);
assert.deepEqual(settle(12,true),settle(12,false));
console.log({neutralReach:dive.meanReach,guardedReach:easy.meanReach,guard:easy.guard,residual:easy.residual});
