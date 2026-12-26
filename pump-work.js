// Observation only. All work is per unit combined board+rider mass (J/kg).
// Use signed and positive channels separately since lowering a load is
// negative mechanical work, and does not refund all muscle effort.
import {boardMass,g,mass} from './draft.js';

function channel(){
  return {signed:0,positive:0,peakPositiveWkg:0};
}
function add(out,work,dt){
  out.signed+=work;
  out.positive+=Math.max(0,work);
  out.peakPositiveWkg=Math.max(out.peakPositiveWkg,work/dt);
}

export function beginPumpWork(s,dt,initialLegRate){
  const out=s.pumpWork={
    samples:0,seconds:0,unloadedSeconds:0,
    leg:channel(),pitch:channel(),hand:channel(),legAtWing:channel(),
    pitchServo:{trim:channel(),damping:channel(),pumpBias:channel(),stance:channel(),
      water:0,air:0,tow:0,constraint:0,dampingAtSample:0,momentClosure:0,powerClosure:0,
      maxTargetShift:0},
    reconstructedLegForceN:0,pitchActuatorMomentNm:0,wingForceN:0,
    movingMassDelta:0,pitchEnergyDelta:0,omittedLegReaction:0,
    pitchFluid:0,deckLeg:0,wingTranslation:0,bodyTranslation:0,
    airAmbient:0,airLoss:0,airYaw:0,airMidpointResidual:0,airIdentityResidual:0
  };
  const kg=s.board.kg||mass;
  return {out,kg,mu:1-boardMass(s)/kg,rate:initialLegRate,
    legAccel:((s.legRate||0)-initialLegRate)/dt,previousY:s.velocity.y};
}

// The two point-mass correction to energy based on deck position and
// velocity alone is mu * (V_y*hDot + .5*hDot^2 + g*h). Across each native
// substep both prescribed leg rates are known. Trapezoidal products close
// the finite change, even when the prior outer tick's legs had no contact.
export function observePumpStep(probe,s,e,pitchBefore,dt,sole=null){
  const {out,kg,mu,legAccel,rate,previousY}=probe;
  const finalY=s.velocity.y,finalRate=rate+legAccel*dt;
  const meanY=.5*(previousY+finalY),meanRate=.5*(rate+finalRate);
  if(sole){
    add(out.leg,sole.leg,dt);
    out.reconstructedLegForceN=Math.max(out.reconstructedLegForceN,Math.abs(sole.vertical));
    out.unloadedSeconds+=sole.free;
    out.movingMassDelta+=sole.moving;
    out.deckLeg+=sole.deckLeg;
  }else{
    const riderForcePerTotal=mu*((finalY-previousY)/dt+legAccel+g);
    const deckLeg=(s.legY||0)*meanY*dt;

    add(out.leg,riderForcePerTotal*meanRate*dt,dt);
    out.reconstructedLegForceN=Math.max(out.reconstructedLegForceN,Math.abs(riderForcePerTotal*kg));
    out.deckLeg+=deckLeg;
    out.movingMassDelta+=mu*(finalY*finalRate-previousY*rate+
      .5*(finalRate**2-rate**2)+g*meanRate*dt);
    // A separated character can continue moving its legs. The stock board
    // then omits the equal and opposite term. Report the discrepancy as a
    // kinematic bookkeeping defect, not as actuator, water or wind work.
    out.omittedLegReaction+=mu*(finalRate-rate)*meanY+deckLeg;
    if(!s.legY&&legAccel)out.unloadedSeconds+=dt;
  }

  // Pitch is a separate effective inertia. The native servo reports
  // angular acceleration (not muscle torque). Inferred actuator work is
  // the residual after subtracting estimated foil, wing and tow moments.
  const pitchAfter=s.foilPitchRate||0,meanPitch=.5*(pitchBefore+pitchAfter);
  const pitchImpulse=.68*(pitchAfter-pitchBefore);
  const pitchFluid=e.pitchMoment*dt;
  add(out.pitch,(pitchImpulse-pitchFluid)*meanPitch,dt);
  out.pitchActuatorMomentNm=Math.max(out.pitchActuatorMomentNm,Math.abs(pitchImpulse-pitchFluid)*kg/dt);
  out.pitchEnergyDelta+=.5*.68*(pitchAfter**2-pitchBefore**2);
  out.pitchFluid+=pitchFluid*meanPitch;
  if(e.pitchBudget){
    const p=e.pitchBudget,d=out.pitchServo;
    const gain=.68*dt;
    for(const key of ['trim','damping','pumpBias','stance'])add(d[key],gain*p[key]*meanPitch,dt);
    d.dampingAtSample+=gain*p.damping*p.sampledRate;
    d.water+=(p.waterMoment+(p.waterWingMoment||0))*dt*meanPitch;
    d.air+=p.airMoment*dt*meanPitch;
    d.tow+=p.towMoment*dt*meanPitch;
    // Cached stance feedback is only part of the reaction needed for
    // the prescribed pitch equation. Record the difference explicitly.
    d.constraint+=(gain*p.stance-pitchFluid)*meanPitch;
    const accel=p.trim+p.damping+p.pumpBias+p.stance;
    d.momentClosure=Math.max(d.momentClosure,Math.abs(p.waterMoment+p.airMoment+p.towMoment+(p.waterWingMoment||0)-e.pitchMoment));
    d.powerClosure=Math.max(d.powerClosure,Math.abs(gain*accel-pitchImpulse)*Math.abs(meanPitch)/dt);
    d.maxTargetShift=Math.max(d.maxTargetShift,Math.abs(p.target-p.baseTarget));
  }

  if(e.airBudget){
    const {wingWorldTranslationWkg,wingLossWkg,wingAmbientWkg,wingStrokeWkg,wingLegWkg,
      bodyWorldTranslationWkg,bodyLossWkg,bodyAmbientWkg,sailAppliedYawWkg=0,bodyAppliedYawWkg=0}=e.airBudget;
    const airYaw=sailAppliedYawWkg+bodyAppliedYawWkg;
    add(out.hand,wingStrokeWkg*dt,dt);
    add(out.legAtWing,-wingLegWkg*dt,dt);
    out.wingForceN=Math.max(out.wingForceN,e.wingNewtons.length());
    out.airAmbient+=(wingAmbientWkg+bodyAmbientWkg)*dt;
    out.airLoss+=(wingLossWkg+bodyLossWkg)*dt;
    out.airYaw+=airYaw*dt;
    out.wingTranslation+=wingWorldTranslationWkg*dt;
    out.bodyTranslation+=bodyWorldTranslationWkg*dt;
    // Unlike momentum work in heave, the air sample uses the predicted
    // midpoint, not the average realized velocity. Record both ledgers.
    out.airIdentityResidual+=(wingWorldTranslationWkg+bodyWorldTranslationWkg+airYaw-
      wingAmbientWkg-bodyAmbientWkg+wingLossWkg+bodyLossWkg-wingStrokeWkg+wingLegWkg)*dt;
  }
  out.samples++;
  out.seconds+=dt;
  probe.previousY=finalY;
  probe.rate=finalRate;
}
