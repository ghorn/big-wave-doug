import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {equipment,aero} from '../equipment.js';
import {bladeMotion,stockSpanArm} from '../wing-blades.js';
import {knot} from '../conditions.js';
import {gripTravel} from '../wing-grip.js';

const f={n:new V(0,1,0),line:new V(1,0,0),up:new V(0,0,-1)};
const rig={water:new V(),contact:1};
const p=new V(),kg=88;
const norm=v=>Math.hypot(...v);
const near=(a,b,e=1e-10)=>assert(Math.abs(a-b)<e,`${a} vs ${b}`);
const stock={foil:true,wing:true,open:true,stand:1,foam:0,trim:0,sheeting:.63,gripPower:1,
  inspectFluidBudget:true,inspectGripLoad:true,elapsed:0,rearReach:.6};
function sample({mode,yaw,forward,cross,wind,angle,rate=0,leg=0,side=1,flagged=false,area=5.4,roll=0}){
  const s={...stock,wingBlades:mode,handedness:side,wingSide:side,wingTravel:side,weather:{wind,angle},edge:.2*side,
    flagged,pullRate:rate,legRate:leg,gap:.25,board:{kg,design:{wing:area}}};
  const frame={...f,up:f.up.clone().applyAxisAngle(f.line,roll),n:f.n.clone().applyAxisAngle(f.line,roll)};
  const vel=frame.line.clone().multiplyScalar(forward).addScaledVector(frame.up,cross);
  const q={turn:0,t:0,angular:yaw};
  const e=equipment(s,q,rig,frame,p,vel,.25);
  const b=equipment({...s,wingBlades:undefined},q,rig,frame,p,vel,.25);
  if(!yaw||flagged)assert.deepEqual(e,b);
  const F=e.wingNewtons,B=e.wing.clone().multiplyScalar(kg).sub(F);
  const ambient=new V(Math.cos(angle*Math.PI/180),0,Math.sin(angle*Math.PI/180)).multiplyScalar(knot*wind);
  const {ce,arm}=e.gripProbe;
  const yawVel=frame.up.clone().multiplyScalar(yaw*ce).addScaledVector(frame.line,-yaw*arm);
  const bodyVel=vel.clone().addScaledVector(frame.up,yaw*ce);
  const center=vel.clone().add(yawVel);
  const pull=frame.line.clone().multiplyScalar(gripTravel.x).addScaledVector(frame.up,side*gripTravel.side)
    .addScaledVector(frame.n,gripTravel.up).multiplyScalar(flagged?0:rate);
  const legV=new V(0,leg,0);
  let motion={delta:new V(),r:new V()};
  if(e.wingSpanMoment)motion=bladeMotion(s,frame.line,frame.up,frame.n,area,yaw);
  const d=motion.delta,r=motion.r;
  const left=aero(s,center.clone().add(d),frame.line,frame.up,frame.n,p,0).wingNewtons.multiplyScalar(.5);
  const right=aero(s,center.clone().sub(d),frame.line,frame.up,frame.n,p,0).wingNewtons.multiplyScalar(.5);
  const pair=left.clone().add(right);
  const torque=r.clone().cross(left.clone().sub(right));
  near(pair.distanceTo(F),0);
  if(e.wingSpanMoment){
    near(r.length(),stockSpanArm*Math.sqrt(area/5.4));
    near(torque.distanceTo(e.wingSpanMoment.clone().multiplyScalar(kg)),0);
    near(e.gripProbe.spanYaw??0,torque.dot(frame.n)/kg);
  }
  // A stationary distribution should never generate an intrinsic couple.
  if(!d.lengthSq())near(torque.length(),0);
  const air=ambient.clone().sub(center).add(pull).sub(legV);
  const wingLoss=left.dot(air.clone().sub(d))+right.dot(air.clone().add(d));
  const bodyLoss=B.dot(ambient.clone().sub(bodyVel));
  const translation=B.clone().add(F).dot(vel);
  const yawWork=F.dot(yawVel)+B.dot(bodyVel.clone().sub(vel))+torque.dot(frame.n)*yaw;
  const legWork=F.dot(legV);
  const strokeWork=F.dot(pull);
  const atmospheric=F.clone().add(B).dot(ambient);
  const power=translation+yawWork+legWork-strokeWork;
  near(atmospheric-power-wingLoss-bodyLoss,0,2e-10);
  near(e.pumpPower,strokeWork,2e-10);
  near(e.airBudget.wingLossWkg,wingLoss/kg);
  near(e.airBudget.bodyLossWkg,bodyLoss/kg);
  near((e.airBudget.sailAppliedYawWkg+e.airBudget.bodyAppliedYawWkg)*kg,yawWork);
  assert(wingLoss>=-1e-11&&bodyLoss>=-1e-11);
  if(!wind&&!rate&&!leg)assert(power<=1e-11);
  assert(F.length()<=5.25*kg+1e-8);
  return {power,loss:wingLoss+bodyLoss,force:F.toArray(),moment:torque.toArray(),forceChange:F.distanceTo(b.wingNewtons),
    pairClosure:Math.abs(atmospheric-power-wingLoss-bodyLoss)};
}

const stats={samples:0,maxClosure:0,maxChangedN:0,maxMomentNm:0,maxPassivePower:-Infinity,mirrorError:0};
const mode='yaw';
for(const wind of [0,13,23])for(const forward of [0,.4,5,9])for(const cross of [-.3,-2,2])
for(const yaw of [-1,-.5,0,.5,1])for(const rate of [-2,0,2]){
  const flagged=cross===2,area=forward===9?6.8:5.4,leg=rate===0?0:.36;
  const opt={mode,wind,forward,cross,yaw,rate,side:1,angle:-35,area,flagged,leg};
  const a=sample(opt),b=sample({...opt,cross:-cross,yaw:-yaw,side:-1,angle:35});
  for(const r of [a,b]){
    stats.samples++;
    stats.maxClosure=Math.max(stats.maxClosure,r.pairClosure);
    stats.maxChangedN=Math.max(stats.maxChangedN,r.forceChange);
    stats.maxMomentNm=Math.max(stats.maxMomentNm,norm(r.moment));
    if(!wind&&!rate&&!leg)stats.maxPassivePower=Math.max(stats.maxPassivePower,r.power);
  }
  // Mirror both tack and handedness. This keeps the authored torso
  // orientation and wrist exchange in the same local pose.
  near(a.loss,b.loss,1e-9);
  near(a.power,b.power,1e-9);
  near(norm([a.force[0]-b.force[0],a.force[1]-b.force[1],a.force[2]+b.force[2]]),0,1e-9);
  stats.mirrorError=Math.max(stats.mirrorError,Math.abs(a.loss-b.loss));
}
const calm=sample({mode:'yaw',yaw:-1,forward:.4,cross:-.3,wind:0,angle:-35});
const pureYaw=sample({mode:'yaw',yaw:1,forward:0,cross:0,wind:0,angle:0});
assert(calm.power<0&&pureYaw.power<0);
const tilted=sample({mode:'yaw',yaw:.9,forward:9,cross:.3,wind:23,angle:-43,rate:-1,leg:.8,area:4.3,roll:.22});
console.log(JSON.stringify({stats,calm,pureYaw,tilted},null,2));
