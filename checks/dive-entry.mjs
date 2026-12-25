// Production skeleton, push, joint stops, gravity and water. Isolate
// voluntary exits from leash torque, breaking water, bathymetry and spray.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {looseBoard} from '../loose-board.js';
import {separate} from '../bail.js';
import {prepareBail} from '../bail-brace.js';
import {bodyWater} from '../body-water.js';
import {fixedStep as dt} from '../clock.js';

const V=(...args)=>new T.Vector3(...args);
function momentum(d){
  const p=V(),l=V();
  for(const a of d.particles){
    p.addScaledVector(a.v,a.mass);
    l.addScaledVector(V().subVectors(a.p,d.center).cross(a.v),a.mass);
  }
  return {p,l};
}
const water={velocity:V(),normal:V(0,1,0),depth:0,foam:0};
function at(point){water.depth=-point.y;return water}
function test(height,vy,steer=0){
  const rider=createDoug(T,3),{rig}=rider;
  rider.update({t:5,crouch:.36,stand:1});
  rig.group.position.y=height;
  const v=V(12,vy,0),w=V(),d=makeDoll(T,rig,v,w),board=looseBoard(rig,v,w,d);
  const brace=prepareBail(d,v,w,1,V(1,0,0)),hydro=bodyWater(d);
  const push=separate({feet:1,support:height===0?1:0},d,board,rig.group.scale.z,brace.effort,at(d.center));
  assert(V().fromArray(push.board).add(V().fromArray(push.water)).add(V().fromArray(push.rider)).length()<1e-9);
  const hands=d.chains.filter(c=>!c.leg).map(c=>c.end);
  const feet=d.chains.filter(c=>c.leg).map(c=>c.end);
  const axis=()=>V().subVectors(d.skull.p,d.hip.p).normalize();
  let dry=false,hand=Infinity,foot=Infinity,angle=0,reach=Infinity,glide=null,err=0;
  const mark={},initial=momentum(d);
  for(let i=0;i<3/dt;i++){
    const a=momentum(d);
    brace.brace(dt,water.velocity,at(d.center),i<30?steer:0);
    const b=momentum(d);
    err=Math.max(err,a.p.distanceTo(b.p),a.l.distanceTo(b.l));
    hydro.prepare();
    d.step(dt,(p,t)=>hydro.load(p,at(p.p),t));
    hydro.finish(dt);
    if(i===25){
      mark.hand=hands[0].p.clone();
      mark.center=d.center.clone();
      if(height>=1)mark.drift=initial.l.distanceTo(momentum(d).l);
    }
    if(d.particles.every(p=>p.wet<=.04))dry=true;
    if(dry&&hands.some(p=>p.wet>.04))hand=Math.min(hand,i*dt);
    if(dry&&feet.some(p=>p.wet>.04))foot=Math.min(foot,i*dt);
    if(!hydro.entry)continue;
    const after=i*dt-hydro.entry.age;
    if(after>.2){
      const current=axis();
      glide??=current;
      angle=Math.max(angle,glide.angleTo(current));
      for(const p of hands)reach=Math.min(reach,V().subVectors(p.p,d.skull.p).dot(current));
    }
    if(after>1.1)break;
  }
  const {kind}=hydro.entry;
  console.log({height,vy,steer,hand,foot,kind,reach,angle,err,drift:mark.drift});
  assert(err<1e-9);
  return {kind,hand,foot,reach,angle,mark,slammed:brace.slammed};
}
const short=test(.3,-2),fold=test(1,0);
assert(short.foot<short.hand&&short.kind==='feet');
assert(Math.abs(fold.hand-fold.foot)<.08&&fold.kind==='pike');
for(const clean of [test(0,0),test(2,2),test(3,4)]){
  assert(clean.hand<clean.foot&&clean.kind==='dive'&&!clean.slammed);
  assert(clean.reach>.12&&clean.angle<Math.PI/6,'Hold the reach and glide after entry');
}
const {mark:l}=test(2,2,-1),{mark:r}=test(2,2,1);
assert(l.hand.distanceTo(r.hand)>.12);
assert(l.center.distanceTo(r.center)<1e-9);
assert(l.drift<.01&&r.drift<.01);
