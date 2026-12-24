// Opt-in diagnostics. The browser trace holds copies only, one per fixed
// step of the current ride. No controls or state setters, no persistence.
import {section} from './shape.js';
import {energy} from './dynamics.js';
export function sample(s,steer,power,toggle=false,back=false){
  const {elapsed:t,stage,end,speed,wet,distance,a,turn,angular,edge,grip,forward,fin,edgeMoment,plow,foam,eddyU,eddyV,plane,minimum,load,
    peakDemand,capacity,slip,side,va,gap,sink,sinkRate,freeboard,buoyancy,planing,displacement,stability,rollError,stand,pocket,work,position:p,velocity:v}=s;
  // Keep the original local frame for replay. The shore frame uses
  // +X toward viewer right when looking seaward from the beach.
  const hand=s.handedness,r=section(0,s,true);
  return {t,stage,end,hand,twist:s.airTwist||0,twistRate:s.twistRate||0,deckG:s.deckG,negativeTime:s.negativeTime,footGap:s.footGap,footSpeed:s.footSpeed,replant:s.replant,body:s.body,bodyboard:s.bodyboard,float:!!s.float,sip:s.sip||0,glass:s.glass?Array.from(s.glass):undefined,brake:s.brake||0,lead:s.lead,timeOfDay:s.timeOfDay,open:s.open,foil:s.foil,wing:s.wing,tow:s.tow,rope:s.rope?{...s.rope}:null,
    legExtension:s.legExtension,legRate:s.legRate,legY:s.legY,pumpTrim:s.pumpTrim,
    forcesLbf:s.inspectForces&&s.forceSample?Object.fromEntries(Object.entries(s.forceSample).map(([k,p])=>[k,p&&{...p}])):undefined,
    wingSide:s.wingSide,wingTravel:s.wingTravel,footSide:s.footSide,changeTime:s.changeTime,gripPower:s.gripPower,
    flagFraction:s.flagFraction,rearReach:s.rearReach,handPull:s.handPull,pullRate:s.pullRate,pumpPower:s.pumpPower,handForce:s.wingNewtons?.length()||0,
    sheeting:s.sheeting,pump:s.pump,foilWet:s.foilWet,foilDepth:s.foilDepth,foilLift:s.foilLift,foilBank:s.foilBank,
    impact:s.impact?{...s.impact}:null,flagged:s.flagged,air:s.apparentVector.toArray(),leeway:s.leeway,foilPitch:s.foilPitch,sections:s.foilSections,
    foilForward:s.foilForward,foilStall:s.foilStall,ventilation:s.ventilation,foilPitchRate:s.foilPitchRate,
    foilMoment:s.foilMoment,pitchMoment:s.pitchMoment,rollMoment:s.rollMoment,solution:s.trimSolution,
    apparent:s.apparent,wingForce:s.wingForce,aoa:s.aoa,releasedAt:s.releasedAt,heave:s.heave,exit:s.exit,launch:s.launch,landedAt:s.landedAt,backside:!!s.backside,
    effort:s.effort,gliding:!!s.gliding,downhill:s.downhill,catchNeed:s.catchNeed,run:s.run,tailDrag:s.tailDrag||0,limbDrag:s.limbDrag||0,
    power,back,bailHold:s.bailHold||0,trim:s.trim,trimRate:s.trimRate,assist:s.assist,broken:r.broken,fan:s.fan||0,toggle,caughtAt:s.caughtAt,wantStand:s.wantStand,armed:s.armed,grab:s.grab,
    win:s.win||null,kneeBend:s.kneeBend||0,outside:s.outside,restTime:s.restTime,flight:!!s.kick,entrySpeed:s.entrySpeed,completedAt:s.completedAt,shoreward:s.shoreward,target:s.target,shoreX:hand*p.x,shoreVx:hand*v.x,
    shoreHeading:hand>0?turn:-Math.PI-turn,shoreYaw:hand*angular,rail:hand*edge,keel:s.keel,waterHead:s.head,normalSpeed:s.normalSpeed,rawLoad:s.rawLoad,sheet:s.sheet||0,surge:s.surge?{...s.surge}:null,wave:2*r.h,breaking:r.breaking,spillAge:r.spillAge,covered:!!s.covered,riderMoment:s.riderMoment||0,minDemand:s.minDemand,cause:s.cause?{...s.cause}:null,steer,applied:steer*(s.assist??1),forecastG:s.forecastG,coastG:s.coastG,speed,wet,distance,a,turn,angular,edge,grip,forward,fin,edgeMoment,plow,foam,eddyU,eddyV,plane,minimum,load,
    peakDemand,capacity,slip,side,va,gap,sink,sinkRate,freeboard,buoyancy,planing,displacement,stability,rollError,stand,pocket,x:p.x,y:p.y,z:p.z,vx:v.x,vy:v.y,vz:v.z,
    resultant:s.resultant.toArray(),balance:s.balance.toArray(),railAngle:s.lean,
    energy:energy(p,v,s),work:{...work}};
}
