// Diagnostic only. Vectors use right-handed [nose, across, deck normal].
// A positive force is the wing load transmitted to the rider's hands.
import {Vector3} from './vendor/three.module.min.js';
import {frontTravel,rearTravel,poweredChord} from './wing-grip.js';

const V=(...args)=>new Vector3(...args);
// Visual nominal centers from gear-art.js. The reach used here omits the
// articulated torso, grip exchanges, and the rendered arm length solve.
const poweredHalf=.248,flagPosition=(.692+.923)/2;
const axial=(v,axis)=>axis.clone().multiplyScalar(v.dot(axis));

/** Transfer a force and moment to two point contacts. No preload or wrist torque. */
export function splitGrip(force,moment,front,rear){
  const span=front.clone().sub(rear),lengthSq=span.lengthSq();
  if(lengthSq<1e-8)return null;
  const axis=span.clone().normalize();
  const residual=axial(moment,axis);
  const difference=moment.clone().cross(span).multiplyScalar(2/lengthSq);
  const frontForce=force.clone().add(difference).multiplyScalar(.5);
  const rearForce=force.clone().sub(difference).multiplyScalar(.5);
  return {axis,span,frontForce,rearForce,residual};
}

function local(v,nose,across,normal){
  return V(v.dot(nose),v.dot(across),v.dot(normal));
}

/** Model the nominal powered handle chord and the existing authored travel. */
export function gripPose(state,scale,legVelocityLocal){
  const side=state.wingSide<0?-1:1;
  const tack=Math.max(-1,Math.min(1,state.wingTravel??side));
  const pull=Math.max(0,Math.min(1,state.rearReach??0));
  const stroke=state.flagged?0:(state.pullRate||0)*(state.gripPower??1);
  const authored=travel=>V(-travel.x,-side*travel.side,-travel.up);
  const front=authored(frontTravel),rear=authored(rearTravel);
  const mean=front.clone().lerp(rear,.5);
  const chord=poweredChord(state,tack,pull);
  // Differentiate the rigid handle pose with respect to the effective
  // native pull. This is separate from the two independent wrist targets.
  const lo=Math.max(0,pull-.001),hi=Math.min(1,pull+.001);
  const chordDelta=poweredChord(state,tack,hi).sub(poweredChord(state,tack,lo))
    .multiplyScalar(2*poweredHalf*scale*stroke/(hi-lo));
  chordDelta.sub(axial(chordDelta,chord));
  const midpoint=V(.37-.48*(1-tack*tack),.49*tack,1.25).addScaledVector(mean,pull);
  const span=chord.clone().multiplyScalar(poweredHalf*scale);
  const frontVelocity=front.multiplyScalar(stroke).add(legVelocityLocal);
  const rearVelocity=rear.multiplyScalar(stroke).add(legVelocityLocal);
  const flagPoint=midpoint.clone().addScaledVector(chord,flagPosition*scale);
  const body=state.stand<=.45;
  const exchange=Math.abs(tack)<.49||(state.flagFraction||0)>.13;
  return {midpoint,flagPoint,front:midpoint.clone().add(span),rear:midpoint.clone().sub(span),
    frontVelocity,rearVelocity,chordDelta,mode:body?'stowed':state.flagged?'flagged':exchange?'exchange':'two'};
}

/** Decompose the stock wrench; reconstruct equivalent grip loads, never apply them. */
export function gripSample(s,e,normal,speed,yawRate,dt){
  const {kg,ce,arm,wingArea,reportedRoll,reportedPitch,spanYaw=0}=e.gripProbe;
  const toLocal=v=>local(v,e.nose,e.across,normal);
  const sail=toLocal(e.wingNewtons);
  const total=toLocal(e.wing).multiplyScalar(kg);
  const body=total.clone().sub(sail);
  const sailMoment=V(ce+(s.rigShift||0),arm,1.25).cross(sail);
  sailMoment.z+=kg*spanYaw;
  const bodyMoment=V(ce,0,1.25).cross(body);
  const water=e.wingWater?toLocal(e.wingWater.force):null;
  const waterMoment=e.wingWater?toLocal(e.wingWater.moment):null;
  const physicalMoment=sailMoment.clone().add(bodyMoment);
  if(waterMoment)physicalMoment.add(waterMoment);
  // Pitch is the existing model's convention, opposite a positive
  // physical right-hand torque about the across-board axis.
  const appliedMoment=V(reportedRoll,-reportedPitch,e.moment-e.foilMoment).multiplyScalar(kg);
  const legVelocityLocal=toLocal(V(0,(s.legRate||0)*s.stand,0));
  const pose=gripPose(s,Math.sqrt(wingArea/5.4),legVelocityLocal);
  const fwd=toLocal(speed);
  const atMid=sailMoment.clone().sub(pose.midpoint.clone().cross(sail));
  const mean=pose.frontVelocity.clone().lerp(pose.rearVelocity,.5);
  const stockStrokeW=e.pumpPower||0;
  const slideW=sail.dot(mean.clone().sub(legVelocityLocal));
  const worldTranslationW=sail.dot(fwd);
  const bodyTranslationW=body.dot(fwd);
  const legW=sail.dot(legVelocityLocal);
  let pointPowerW=null,rotationW=null,chordRateMS=null;
  let frontN=null,rearN=null,flagN=null,unresolvedNm=null,forceResidualN=null,momentResidualNm=null;
  let rotationResidualW=null,tangentialSplit=null,frontRelativeW=null,rearRelativeW=null;
  if(pose.mode==='two'){
    const grips=splitGrip(sail,atMid,pose.front,pose.rear);
    const diff=pose.frontVelocity.clone().sub(pose.rearVelocity);
    chordRateMS=diff.dot(grips.axis);
    const rigidDiff=pose.chordDelta;
    const half=rigidDiff.clone().multiplyScalar(.5);
    const frontVelocity=fwd.clone().add(mean).add(half),rearVelocity=fwd.clone().add(mean).sub(half);
    const omega=grips.span.clone().cross(rigidDiff).multiplyScalar(1/grips.span.lengthSq());
    frontN=grips.frontForce.toArray();rearN=grips.rearForce.toArray();unresolvedNm=grips.residual.toArray();
    forceResidualN=grips.frontForce.clone().add(grips.rearForce).distanceTo(sail);
    const rebuilt=pose.front.clone().sub(pose.midpoint).cross(grips.frontForce)
      .add(pose.rear.clone().sub(pose.midpoint).cross(grips.rearForce));
    momentResidualNm=rebuilt.add(grips.residual).distanceTo(atMid);
    pointPowerW=grips.frontForce.dot(frontVelocity)+grips.rearForce.dot(rearVelocity);
    frontRelativeW=grips.frontForce.dot(frontVelocity.sub(fwd));
    rearRelativeW=grips.rearForce.dot(rearVelocity.sub(fwd));
    rotationW=atMid.dot(omega);
    rotationResidualW=pointPowerW-worldTranslationW+stockStrokeW-legW-rotationW;
    tangentialSplit=[grips.frontForce.dot(grips.axis),grips.rearForce.dot(grips.axis)];
  }else if(pose.mode==='flagged'){
    flagN=sail.toArray();
    unresolvedNm=sailMoment.clone().sub(pose.flagPoint.clone().cross(sail)).toArray();
    pointPowerW=worldTranslationW+legW;
  }
  return {
    mode:pose.mode,sailN:sail.toArray(),bodyN:body.toArray(),sailMomentNm:sailMoment.toArray(),
    bodyMomentNm:bodyMoment.toArray(),sailMomentAtMidpointNm:atMid.toArray(),
    appliedMomentNm:appliedMoment.toArray(),appliedYawW:appliedMoment.z*yawRate,
    sailAppliedYawW:sailMoment.z*yawRate,bodyAppliedYawW:bodyMoment.z*yawRate,
    ...water&&{waterN:water.toArray(),waterMomentNm:waterMoment.toArray(),
      waterTranslationW:water.dot(fwd),waterAppliedYawW:waterMoment.z*yawRate},
    momentClosureNm:physicalMoment.distanceTo(appliedMoment),forceResidualN,momentResidualNm,
    midpointM:pose.midpoint.toArray(),frontM:pose.front.toArray(),rearM:pose.rear.toArray(),
    flagM:pose.flagPoint.toArray(),frontN,rearN,flagN,unresolvedNm,tangentialSplit,chordRateMS,
    worldTranslationW,bodyTranslationW,stockStrokeW,legAtWingW:legW,
    strokeClosureW:slideW+stockStrokeW,rotationW,pointPowerW,frontRelativeW,rearRelativeW,rotationResidualW,dt,
  };
}

export function recordGrip(s,e,normal,velocity,yawRate,dt){
  if(!e.gripProbe)return;
  const last=gripSample(s,e,normal,velocity,yawRate,dt),prior=s.gripLoad;
  const work=prior?.workJ??{sailTranslation:0,bodyTranslation:0,stroke:0,legAtWing:0,rotationProbe:0,pointProbe:0,sailYaw:0,bodyYaw:0};
  work.sailTranslation+=last.worldTranslationW*dt;
  work.bodyTranslation+=last.bodyTranslationW*dt;
  work.stroke+=last.stockStrokeW*dt;
  work.legAtWing+=last.legAtWingW*dt;
  work.rotationProbe+=(last.rotationW??0)*dt;
  work.pointProbe+=(last.pointPowerW??0)*dt;
  work.sailYaw+=last.sailAppliedYawW*dt;
  work.bodyYaw+=last.bodyAppliedYawW*dt;
  if(last.waterN){
    work.waterTranslation=(work.waterTranslation||0)+last.waterTranslationW*dt;
    work.waterYaw=(work.waterYaw||0)+last.waterAppliedYawW*dt;
  }
  s.gripLoad={last,workJ:work,samples:(prior?.samples??0)+1};
}
