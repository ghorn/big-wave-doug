// Opt-in diagnostics. The browser trace holds copies only, one per fixed
// step of the current ride. No controls or state setters, no persistence.
import {section} from './shape.js';
import {activePress} from './sole.js';
import {energy} from './dynamics.js';
/** @param {boolean|number} back Keyboard hold or fractional stick pressure. */
export function sample(s,steer,power,toggle=false,back=false){
  const {position:p,velocity:v}=s;
  // Keep the original local frame for replay. The shore frame uses
  // +X toward viewer right when looking seaward from the beach.
  const hand=s.handedness,r=section(0,s,true);
  return {t:s.elapsed,...(s.swellId!=null?{swellId:s.swellId}:{}),...(s.series?{member:s.series,lastWave:s.lastWave}:{}),stage:s.stage,...(s.inspectFluidBudget?{powerWkg:workChannels(s.fluidBudget??[])}:{}),end:s.end,hand,twist:s.airTwist||0,twistRate:s.twistRate||0,
    deckG:s.deckG,negativeTime:s.negativeTime,footGap:s.footGap,footSpeed:s.footSpeed,replant:s.replant,
    ...s.inspectFootLoads&&s.footLoad&&{footLoad:{...s.footLoad}},
    ...s.tractionLimit!==undefined&&{traction:s.tractionLimit,soleFore:s.soleFore,soleLeft:s.soleLeft,sliding:s.sliding},
    ...s.inspectClearance&&s.clearance&&{clearance:{...s.clearance}},
    ...s.inspectPumpWork&&s.sole&&{sole:{...s.sole}},
    ...s.inspectPumpWork&&s.pumpWork&&{pumpWork:s.pumpWork},
    ...s.inspectGripLoad&&s.gripLoad&&{gripLoad:s.gripLoad},
    body:s.body,bodyboard:s.bodyboard,float:!!s.float,sip:s.sip||0,
    glass:s.glass?Array.from(s.glass):undefined,brake:s.brake||0,lead:s.lead,
    timeOfDay:s.timeOfDay,open:s.open,foil:s.foil,...s.clearSpan&&{clearSpan:true},wing:s.wing,tow:s.tow,
    ...s.wingBlades&&{wingBlades:s.wingBlades},
    rope:s.rope?{...s.rope}:null,
    legExtension:s.legExtension,legRate:s.legRate,legY:s.legY,pumpTrim:s.pumpTrim,
    ...s.inspectRail&&s.railSummary&&{rails:s.railSummary},
    forcesLbf:s.inspectForces&&s.forceSample?Object.fromEntries(Object.entries(s.forceSample).map(([k,p])=>[k,p&&{...p}])):undefined,
    ...(s.open&&s.foil)&&{highFoil:!!s.highFoil,wingCatch:!!s.wingCatch,freeDeck:activePress(s)},
    wingSide:s.wingSide,wingTravel:s.wingTravel,footSide:s.footSide,changeTime:s.changeTime,gripPower:s.gripPower,
    flagHand:s.flagHand,flagHeading:s.flagHeading,flagElevation:s.flagElevation,
    flagFraction:s.flagFraction,rearReach:s.rearReach,handPull:s.handPull,pullRate:s.pullRate,pumpPower:s.pumpPower,
    handForce:s.wingNewtons?.length()||0,
    ...s.wingWater&&{wingWater:{force:s.wingWater.force.toArray(),
      moment:s.wingWater.moment.toArray(),lossW:s.wingWater.loss,
      tipDrops:s.wake?.tip?.length??0,wetAreaM2:s.wingWater.area,depthM:s.wingWater.depth}},
    surfStance:s.surfStance,surfHip:s.surfHip,waistYaw:s.waistYaw,
    leanError:s.leanError,leanRate:s.leanRate,leanTarget:s.leanTarget,leanDemand:s.leanDemand,leanPressure:s.leanPressure,
    cantStick:s.cantStick,cant:s.cant,sweepStick:s.sweepStick,rigShift:s.rigShift,rigRate:s.rigRate,bodyStick:s.bodyStick,
    pitchStick:s.pitchStick,trimBias:s.trimBias,sheeting:s.sheeting,pump:s.pump,foilWet:s.foilWet,foilDepth:s.foilDepth,foilTipCover:s.foilTipCover,foilLift:s.foilLift,foilBank:s.foilBank,
    impact:s.impact?{...s.impact}:null,
    flagged:s.flagged,air:s.apparentVector.toArray(),leeway:s.leeway,foilPitch:s.foilPitch,sections:s.foilSections,
    ...s.trueAir&&{trueAir:s.trueAir.toArray()},
    foilForward:s.foilForward,foilStall:s.foilStall,ventilation:s.ventilation,foilPitchRate:s.foilPitchRate,
    foilMoment:s.foilMoment,pitchMoment:s.pitchMoment,rollMoment:s.rollMoment,solution:s.trimSolution,
    apparent:s.apparent,wingForce:s.wingForce,aoa:s.aoa,releasedAt:s.releasedAt,
    heave:s.heave,exit:s.exit,launch:s.launch,landedAt:s.landedAt,backside:!!s.backside,
    effort:s.effort,gliding:!!s.gliding,downhill:s.downhill,catchNeed:s.catchNeed,run:s.run,
    tailDrag:s.tailDrag||0,limbDrag:s.limbDrag||0,
    power,back,bailHold:s.bailHold||0,trim:s.trim,trimRate:s.trimRate,assist:s.assist,broken:r.broken,fan:s.fan||0,
    toggle,caughtAt:s.caughtAt,wantStand:s.wantStand,armed:s.armed,grab:s.grab,
    win:s.win||null,kneeBend:s.kneeBend||0,outside:s.outside,restTime:s.restTime,flight:!!s.kick,entrySpeed:s.entrySpeed,completedAt:s.completedAt,shoreward:s.shoreward,target:s.target,
    shoreX:hand*p.x,shoreVx:hand*v.x,
    shoreHeading:hand>0?s.turn:-Math.PI-s.turn,shoreYaw:hand*s.angular,rail:hand*s.edge,
    jetImpulse:s.jetImpulse||0,jetWet:s.jetWet||0,jetLoss:s.jetLoss||0,
    keel:s.keel,waterHead:s.head,normalSpeed:s.normalSpeed,rawLoad:s.rawLoad,sheet:s.sheet||0,surge:s.surge?{...s.surge}:null,
    wave:2*r.h,breaking:r.breaking,spillAge:r.spillAge,covered:!!s.covered,
    railRestoring:s.railRestoring||0,railTrim:s.railTrim||0,railLimit:s.railLimit||0,riderMoment:s.riderMoment||0,minDemand:s.minDemand,cause:s.cause?{...s.cause}:null,
    steer,applied:steer*(s.assist??1),forecastG:s.forecastG,coastG:s.coastG,
    speed:s.speed,wet:s.wet,distance:s.distance,a:s.a,turn:s.turn,angular:s.angular,
    railWet:s.railWet||0,finWet:s.finWet||0,edge:s.edge,grip:s.grip,forward:s.forward,fin:s.fin,edgeMoment:s.edgeMoment,plow:s.plow,
    ...(s.hydroFoam!=null&&{hydrostaticVoid:.55*s.hydroFoam}),
    foam:s.foam,eddyU:s.eddyU,eddyV:s.eddyV,plane:s.plane,minimum:s.minimum,load:s.load,
    peakDemand:s.peakDemand,capacity:s.capacity,slip:s.slip,side:s.side,va:s.va,gap:s.gap,
    ...(s.sectional?{sectional:true,waterplane:s.waterplane,rollSupport:s.railRestoring}:{}),
    sink:s.sink,sinkRate:s.sinkRate,freeboard:s.freeboard,buoyancy:s.buoyancy,planing:s.planing,displacement:s.displacement,
    stability:s.stability,rollError:s.rollError,stand:s.stand,pocket:s.pocket,
    x:p.x,y:p.y,z:p.z,vx:v.x,vy:v.y,vz:v.z,
    resultant:s.resultant.toArray(),balance:s.balance.toArray(),railAngle:s.lean,
    energy:energy(p,v,s),work:{...s.work}};
}

// For replay inspection and ?trace&work. Keep a single power summary per tick
// in the bounded trace instead of retaining the three raw substep arrays.
// Values are W/kg. Point power here includes the yaw/pitch lever velocity.
// The intrinsic section moment is tracked separately.
export function workChannels(samples){
  let time=0,elapsed=0;
  const water={profile:0,induced:0,separated:0,freeSurface:0,residual:0,ambient:0,point:0,rotation:0,relative:0};
  const air={};
  for(const step of samples){
    if(step.water){
      time+=step.dt;
      for(const r of step.water){
        for(const key of ['profile','induced','separated','freeSurface'])water[key]+=step.dt*r[key];
        water.residual+=step.dt*(r.residualAxial+r.residualLateral+r.residualNormal);
        water.ambient+=step.dt*r.ambientWkg;
        water.relative+=step.dt*r.relativeWkg;
        water.point+=step.dt*r.worldPointWkg;
        water.rotation+=step.dt*r.intrinsicPitchWkg;
      }
    }
    if(step.air){
      elapsed+=step.dt;
      for(const key of Object.keys(step.air))air[key]=(air[key]??0)+step.dt*step.air[key];
    }
  }
  if(time)for(const key of Object.keys(water))water[key]/=time;
  if(elapsed)for(const key of Object.keys(air))air[key]/=elapsed;
  return {water:time?water:null,air:elapsed?air:null};
}
