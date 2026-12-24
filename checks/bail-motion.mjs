import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {separate} from '../bail.js';
import {prepareBail} from '../bail-brace.js';
import {looseBoard} from '../loose-board.js';
import assert from 'node:assert/strict';

// Isolate the push and active joint torques from the wake, leash, and
// terrain. Test gravity-only flight, ignoring contact until explicitly wet.
const dt=1/120,vec=()=>new T.Vector3();
function momentum(doll){
  const linear=vec(),angular=vec();
  for(const p of doll.particles){
    linear.addScaledVector(p.v,p.mass);
    angular.addScaledVector(vec().subVectors(p.p,doll.center).cross(p.v),p.mass);
  }
  return {linear,angular};
}
function launch(speed,support=1,spin=0,enabled=true){
  const rider=createDoug(T,3),{rig}=rider;
  rider.update({t:5,crouch:.36,stand:1});
  const v=vec().set(speed,support?0:5,0),w=vec().set(0,0,-spin);
  const doll=makeDoll(T,rig,v,w),board=looseBoard(rig,v,w,doll);
  const brace=prepareBail(doll,v,w,1,vec().set(1,0,0));
  const push=separate({feet:1,support},doll,board,-1,enabled?brace.effort:0);
  assert.ok(vec().fromArray(push.rider).add(vec().fromArray(push.board)).add(vec().fromArray(push.water)).length()<1e-9);
  let prev,angle=0,error=0,reach,entry;
  for(let i=0;i<=(support?72:144);i++){
    const axis=vec().subVectors(doll.skull.p,doll.hip.p).normalize();
    const heading=Math.atan2(axis.y,axis.x);
    if(i)angle+=Math.atan2(Math.sin(heading-prev),Math.cos(heading-prev));
    prev=heading;
    const hand=doll.chains.find(c=>!c.leg).end;
    if(i===48)reach=vec().subVectors(hand.p,doll.skull.p).dot(axis);
    if(i===72)entry=hand.p.y-doll.skull.p.y;
    const pre=momentum(doll);
    if(enabled)brace.brace(dt);
    const post=momentum(doll);
    error=Math.max(error,pre.linear.distanceTo(post.linear),pre.angular.distanceTo(post.angular));
    doll.step(dt,(p,t)=>p.v.y-=9.81*t);
  }
  assert.ok(error<1e-9,'Joint impulses must conserve linear and angular momentum');

  return {speed,spin,support,pressure:enabled?brace.effort:0,control:enabled?brace.control:0,reach,entry,angle,error};
}
const prior=launch(12,1,0,false),dive=launch(12),slow=launch(1);
const flight=launch(12,0),tumble=launch(12,0,4);
console.table([prior,dive,slow,flight,tumble]);
assert.ok(dive.reach>.25&&dive.entry<0&&prior.reach<0);
assert.ok(slow.pressure<.01&&slow.reach>.25&&slow.control===1);
assert.ok(tumble.pressure<.02&&Math.abs(tumble.angle)>4&&Math.abs(flight.angle)<2);
assert.equal(launch(-12).pressure,0);

// Prepare prone and standing releases with no voluntary push. A mixed
// constant current tests whether posture is independent of ground speed.
// Isolate the muscle response to a synthetic water or bottom signal.
function immersed({feet=1,speed=4,water=vec(),spin=0,slam=0,hit=0,hand=0}={}){
  const rider=createDoug(T,3),{rig}=rider;
  rider.update({t:5,crouch:.36,stand:feet});
  const flow=vec().set(speed,0,0),w=vec().set(0,0,-spin);
  const doll=makeDoll(T,rig,flow.clone().add(water),w);
  const brace=prepareBail(doll,flow,w,feet,vec().set(1,0,0));
  const hands=doll.chains.filter(c=>!c.leg).map(c=>c.end);
  for(const p of doll.particles)p.wet=1;
  let error=0;
  for(let i=0;i<90;i++){
    for(const p of doll.particles)p.slam=(hands.includes(p)?hand:slam)*Math.exp(-i*dt/.06);
    if(i===0)doll.skull.hit=hit;
    const pre=momentum(doll);
    brace.brace(dt,water);
    const post=momentum(doll);
    error=Math.max(error,pre.linear.distanceTo(post.linear),pre.angular.distanceTo(post.angular));
    doll.step(dt,(p,t)=>p.v.lerp(water,1-Math.exp(-t)));
  }
  const axis=vec().subVectors(doll.skull.p,doll.hip.p).normalize();
  const reach=Math.min(...hands.map(p=>vec().subVectors(p.p,doll.skull.p).dot(axis)));
  assert.ok(error<1e-9,'Submerged joint impulses must conserve linear and angular momentum');
  return {feet,speed,slam,hit,hand,spin,reach,control:brace.control,slammed:brace.slammed,error};
}
const glide=immersed(),current=immersed({water:vec().set(8,2,-3)});
const soft=[glide,current,immersed({speed:0,feet:0}),immersed({speed:-2,feet:0}),immersed({hand:13}),immersed({slam:4})];
const hard=[immersed({slam:9}),immersed({hit:7}),immersed({spin:11})];
console.table([...soft,...hard]);
assert.ok(Math.abs(glide.reach-current.reach)<1e-8,'Ground velocity must not alter reach');
for(const trial of soft)assert.ok(!trial.slammed&&trial.control===1&&trial.reach>.15);
for(const trial of hard)assert.ok(trial.slammed&&trial.control<.001);
