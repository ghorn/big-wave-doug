// Independent applied-wrench test. In a spatially uniform air field,
// each applied force must oppose its own relative motion in calm air.
import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {equipment,aero} from '../equipment.js';
import {knot} from '../conditions.js';
import {gripTravel} from '../wing-grip.js';

const f={n:new V(0,1,0),line:new V(1,0,0),up:new V(0,0,-1)};
const base={foil:true,wing:true,stand:1,foam:0,trim:0,sheeting:.63,gripPower:1,
  inspectFluidBudget:true,inspectGripLoad:true,elapsed:0};
const q0={turn:0,t:0};
const p=new V();
const kg=88;
function sample(opts){
  const {omega,forward,cross,wind,angle,rate=0,legRate=0,side=1,flagged=false,
    area=5.4,keel=.4,lift=.4}=opts;
  const s={...base,wingSide:side,wingTravel:side,weather:{wind,angle},
    edge:.2*side,flagged,pullRate:rate,legRate,board:{kg,design:{wing:area}}};
  const vel=new V(forward,lift,-cross);
  const q={...q0,angular:omega};
  const e=equipment(s,q,{water:new V(),contact:1},f,p,vel,keel);
  const {ce,arm}=e.gripProbe;
  // Recover the exact stock-mode evaluations at local application-point
  // velocities through the existing center-flow entry point.
  const sa=new V(-omega*arm,0,-omega*ce);
  const ba=new V(0,0,-omega*ce);
  const sail=aero(s,vel.clone().add(sa),f.line,f.up,f.n,p,0);
  const body=aero(s,vel.clone().add(ba),f.line,f.up,f.n,p,0);
  const bodyForce=body.wing.clone().multiplyScalar(kg).sub(body.wingNewtons);
  const force=sail.wingNewtons.clone().add(bodyForce);
  const u=new V(wind*knot*Math.cos(angle*Math.PI/180),0,wind*knot*Math.sin(angle*Math.PI/180));
  const slide=new V(gripTravel.x,gripTravel.up,-side*gripTravel.side)
    .multiplyScalar(flagged?0:-rate);
  const leg=new V(0,legRate,0);
  const wingV=vel.clone().add(sa).add(slide).add(leg);
  const bodyV=vel.clone().add(ba);
  const wingLoss=e.wingNewtons.dot(u.clone().sub(wingV))/kg;
  const bodyLoss=bodyForce.dot(u.clone().sub(bodyV))/kg;
  const yaw=e.wingNewtons.dot(sa)/kg+bodyForce.dot(ba)/kg;
  const ambient=force.dot(u)/kg;
  const translation=force.dot(vel)/kg;
  const stroke=-e.wingNewtons.dot(slide)/kg;
  const legWork=e.wingNewtons.dot(leg)/kg;
  const budget=e.airBudget;
  const wrenchResidual=Math.abs(ambient-(wingLoss+bodyLoss+translation+yaw-stroke+legWork));
  assert(wingLoss>=-1e-12&&bodyLoss>=-1e-12);
  assert(wrenchResidual<1e-12);
  assert(Math.abs(budget.wingLossWkg-wingLoss)<1e-11);
  assert(Math.abs(budget.bodyLossWkg-bodyLoss)<1e-11);
  assert(Math.abs((budget.sailAppliedYawWkg+budget.bodyAppliedYawWkg)-yaw)<1e-11);
  assert(Math.abs(translation-(budget.wingWorldTranslationWkg+budget.bodyWorldTranslationWkg))<1e-11);
  const predictedPower=budget.wingWorldTranslationWkg+budget.bodyWorldTranslationWkg+
    budget.sailAppliedYawWkg+budget.bodyAppliedYawWkg-budget.wingStrokeWkg+budget.wingLegWkg;
  assert(Math.abs(budget.wingAmbientWkg+budget.bodyAmbientWkg-budget.wingLossWkg-
    budget.bodyLossWkg-predictedPower)<1e-11);
  const forceError=Math.max(force.distanceTo(e.wing.clone().multiplyScalar(kg)),
    sail.wingNewtons.distanceTo(e.wingNewtons));
  assert(forceError<2e-10);
  return {wrenchResidual,forceError,translation,yaw,loss:wingLoss+bodyLoss,predictedPower};
}

const calm=sample({omega:-1,forward:.4,cross:-.3,wind:0,angle:-35,lift:0});
assert(calm.predictedPower<0);
let maxWork=0,maxForce=0,maxMirror=0,count=0;
for(const wind of [0,13,25])for(const forward of [0,.4,5,9])for(const cross of [-.3,-2,2])
  for(const omega of [-1,-.5,0,.5,1])for(const rate of [-2,0,2]){
    const area=forward===9?6.8:5.4,flagged=cross===2,keel=cross===-.3?.08:.5;
    const a={wind,forward,cross,omega,rate,side:1,angle:-35,area,flagged,legRate:.36,keel};
    const u=sample(a),v=sample({...a,cross:-cross,omega:-omega,side:-1,angle:35});
    maxMirror=Math.max(maxMirror,Math.abs(u.loss-v.loss),Math.abs(u.yaw-v.yaw));
    maxWork=Math.max(maxWork,u.wrenchResidual,v.wrenchResidual);
    maxForce=Math.max(maxForce,u.forceError,v.forceError);
    count+=2;
  }
assert(maxMirror<1e-11);
console.log(JSON.stringify({samples:count,calm,maxForce,maxWork,maxMirror}));
