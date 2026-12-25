import {Vector3 as V} from './vendor/three.module.min.js';
import {clamp,smooth} from './math.js';
import {poweredChord,carryCant} from './wing-grip.js';

// ± the measured area-weighted span RMS of the rendered 5.4 m² wing.
// Two equal patches preserve the stock area and spanwise second moment.
export const stockSpanArm=.863;

export function bladeMotion(s,nose,across,up,wingArea,yaw){
  const side=s.wingSide<0?-1:1;
  const travel=clamp(s.wingTravel??side,-1,1);
  const low=1-smooth((s.gap||0)/.4);
  const pull=clamp(s.rearReach||0,0,1);
  // Load the two span stations in the authored carry cant. This is
  // intentionally the reduced pose, with no animation clock or IK state.
  const cant=travel*carryCant(s,low,clamp(s.sheeting??.5),pull);
  const scale=Math.sqrt(wingArea/5.4);
  const g=poweredChord(s,travel,pull);
  const chord=nose.clone().multiplyScalar(g.x).addScaledVector(across,g.y).addScaledVector(up,g.z).normalize();
  const r=across.clone().multiplyScalar(Math.cos(cant)).addScaledVector(up,Math.sin(cant));
  r.addScaledVector(chord,-chord.dot(r)).normalize().multiplyScalar(stockSpanArm*scale);
  return {r,delta:new V().crossVectors(up,r).multiplyScalar(yaw)};
}

export function spanLoad(base,velocity,motion,kg,up,solved){
  const {r,delta}=motion;
  if(!delta.lengthSq())return base;
  const plus=solved(velocity.clone().add(delta));
  const minus=solved(velocity.clone().sub(delta));
  const force=plus.wingNewtons.clone().lerp(minus.wingNewtons,.5);
  const couple=new V().crossVectors(r,plus.wingNewtons.clone().sub(minus.wingNewtons)).multiplyScalar(.5/kg);
  const airBudget=base.airBudget&&{
    ...base.airBudget,
    wingWorldTranslationWkg:force.dot(velocity)/kg,
    wingLossWkg:.5*(plus.airBudget.wingLossWkg+minus.airBudget.wingLossWkg),
    wingAmbientWkg:.5*(plus.airBudget.wingAmbientWkg+minus.airBudget.wingAmbientWkg),
    wingStrokeWkg:.5*(plus.airBudget.wingStrokeWkg+minus.airBudget.wingStrokeWkg),
    wingLegWkg:.5*(plus.airBudget.wingLegWkg+minus.airBudget.wingLegWkg),
    // Only the torque about the local yaw axis has a conjugate rate here.
    wingSpanYawNmKg:couple.dot(up),
    wingSpanInflow:2*delta.length(),
    wingSpanForceN:force.distanceTo(base.wingNewtons),
  };
  const wing=base.wing.clone().addScaledVector(base.wingNewtons,-1/kg).addScaledVector(force,1/kg);
  return {...base,wing,wingNewtons:force,wingSpanMoment:couple,
    pumpPower:.5*(plus.pumpPower+minus.pumpPower),
    wingDrag:.5*(plus.wingDrag+minus.wingDrag),...airBudget&&{airBudget}};
}
