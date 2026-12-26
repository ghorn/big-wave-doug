import {surfStanceActive} from './surf-stance.js';
import {fixedStep,simulationHz} from './clock.js';
// A rider requests rail pressure. The load guard can reduce that effort,
// never reverse it. Predict the same moving surface and leg response as play.
import {ride} from './ride.js';
import {loadLimit} from './cause.js';
import {g} from './draft.js';

export const softRail=.65;
const interval=1/12,margin=.20,steps=Math.round(.6*simulationHz);

// Successive 0.6 s predictions overlap by 62 ticks. Reuse only the
// full-pressure path while the live state still matches that path. A
// change of rig, posture, input or trajectory invalidates that prediction.
const predictions=new WeakMap();
function wingSnapshot(s){
  const {aimTarget,loadTarget,balance}=s;
  // Match the independent rig and canopy state before sharing a forecast.
  // The forecast owns its target vectors.
  return [
    s.leanRate,s.leanError,s.leanTarget,s.leanMoment,
    s.soleFore,s.soleLeft,s.sliding,s.footDrift?.x,s.footDrift?.y,s.footDrift?.z,
    s.t,s.stand,s.edge,s.lean,s.trim,s.kneeBend,s.stability,s.replant,s.footGap,
    s.foilWet,s.foilBank,s.foilPitch,s.foilPitchRate,s.foilAttitude,s.gap,
    s.legExtension,s.legRate,s.wingTravel,s.footSide,s.flagFraction,s.flagHand,
    s.flagHeading,s.flagElevation,s.gripPower,s.sheeting,s.rearReach,s.handPull,
    s.wingCatchCd,s.bailHold,s.waistYaw,s.armSweep,s.airTwist,s.releasedAt,
    s.velocity.x,s.velocity.y,s.velocity.z,balance.x,balance.y,balance.z,
    aimTarget?.x,aimTarget?.y,aimTarget?.z,loadTarget?.x,loadTarget?.y,loadTarget?.z,
  ];
}
function sameWing(p,s){
  if(!s.wingCatch)return !p.wing;
  const w=wingSnapshot(s);
  return p.wing?.length===w.length&&p.wing.every((x,i)=>x===w[i]);
}
const snapshot=s=>({time:s.elapsed,x:s.position.x,y:s.position.y,z:s.position.z,
  cantStick:s.cantStick,cant:s.cant,bodyStick:s.bodyStick,sweepStick:s.sweepStick,rigShift:s.rigShift,rigRate:s.rigRate,
  surfStance:s.surfStance,surfHip:s.surfHip,twist:s.airTwist,twistRate:s.twistRate,
  pitchStick:s.pitchStick,trimBias:s.trimBias,yaw:s.turn,load:s.load,rope:!!s.rope,stand:s.wantStand,flag:s.flagged,pull:s.pullTime,
  peak:s.peakDemand*s.stand/g,jetFeedback:s.jetFeedback,detachedState:s.detachedState,series:s.series,
  ...s.wingCatch&&{wing:wingSnapshot(s)}});
function matches(p,s){
  return p.time===s.elapsed&&p.x===s.position.x&&p.y===s.position.y&&p.z===s.position.z&&
    p.cantStick===s.cantStick&&p.cant===s.cant&&p.bodyStick===s.bodyStick&&p.sweepStick===s.sweepStick&&p.rigShift===s.rigShift&&p.rigRate===s.rigRate&&
    p.surfStance===s.surfStance&&p.surfHip===s.surfHip&&p.twist===s.airTwist&&p.twistRate===s.twistRate&&
    p.pitchStick===s.pitchStick&&p.trimBias===s.trimBias&&p.yaw===s.turn&&p.load===s.load&&p.rope===!!s.rope&&p.stand===s.wantStand&&
    p.flag===s.flagged&&p.pull===s.pullTime&&p.jetFeedback===s.jetFeedback&&p.detachedState===s.detachedState&&p.series===s.series&&sameWing(p,s);
}
function copyRide(s){
  return {...s,forecast:true,position:s.position.clone(),velocity:s.velocity.clone(),
    apparentVector:s.apparentVector.clone(),impact:s.impact?{...s.impact}:null,
    ...s.trueAir&&{trueAir:s.trueAir.clone()},
    balance:s.balance.clone(),resultant:s.resultant.clone(),loadDirection:s.loadDirection?.clone(),
    ...s.wingCatch&&{aimTarget:s.aimTarget?.clone(),loadTarget:s.loadTarget?.clone()}};
}
export function forecast(s,pressure,forward,back,steps,reuse=false,stanceFallback=null){
  let prior=reuse&&predictions.get(s);
  if(prior&&(pressure!==prior.pressure||forward!==prior.forward||back!==prior.back||prior.stanceFallback!==stanceFallback))prior=null;
  const start=prior?prior.path.findIndex(p=>matches(p,s)):-1;
  const probe=start<0?copyRide(s):prior.probe;
  const path=start<0?[]:prior.path.slice(start+1);
  let peak=0;
  for(const p of path)peak=Math.max(peak,p.peak);
  for(let k=path.length;k<steps&&!probe.end&&!probe.kick;k++){
    const demand=stanceFallback!==null&&!surfStanceActive(probe)?stanceFallback:pressure;
    ride(probe,fixedStep,demand,forward,false,back);
    if(reuse)path.push(snapshot(probe));
    peak=Math.max(peak,probe.peakDemand*probe.stand/g);
  }
  if(reuse)predictions.set(s,{pressure,forward,back,path,probe,stanceFallback});
  return peak;
}

/** @param {boolean|number} back Keyboard hold or fractional stick pressure. */
export function assistedRail(s,command,forward,back=false){
  const stanceFallback=surfStanceActive(s)?command:null;
  if(stanceFallback!==null)command=softRail*s.surfStance.rail;
  if(!command||!s.stand||s.stage==='down'||s.kick||s.backside){
    predictions.delete(s);
    s.assist=1;s.request=0;s.forecastG=s.coastG=null;
    return command;
  }
  const changed=s.surfStance!==s.lastSurfStance||s.sweepStick!==s.lastSweepStick||s.cantStick!==s.lastCantStick||s.bodyStick!==s.lastBodyStick||s.pitchStick!==s.lastPitchStick||command!==s.request||back!==s.lastBack||forward!==s.lastForward||
    s.flagged!==s.lastFlag||!!s.rope!==s.lastRope;
  if(s.surfStance||s.lastSurfStance)s.lastSurfStance=s.surfStance;
  s.lastCantStick=s.cantStick;s.lastSweepStick=s.sweepStick;s.lastBodyStick=s.bodyStick;
  s.lastPitchStick=s.pitchStick;
  s.lastFlag=s.flagged;s.lastRope=!!s.rope;
  s.lastBack=back;s.lastForward=forward;
  if(!(command*s.request>0)){
    s.assist=1;
  }
  if(changed||s.elapsed+1e-8>=s.recheck){
    // Compare the strongest feasible pressure first. Peak load is not
    // monotone in rail pressure, especially at a moving crest. Only
    // intervene when actually reducing pressure can improve the outcome.
    const held=s.forecastG=forecast(s,command,forward,back,steps,true,stanceFallback);
    let target=1,best=held;
    s.coastG=null;
    if(held>loadLimit-margin){
      for(const level of [.75,.50,.25,0]){
        const test=forecast(s,command*level,forward,back,steps,false,stanceFallback);
        if(!level)s.coastG=test;
        if(test<best){
          best=test;
          target=level;
          if(best<=loadLimit-margin)break;
        }
      }
    }
    s.assist=Math.min(target,s.assist+.16);
    if(s.assist<1)predictions.delete(s);
    s.request=command;s.recheck=s.elapsed+interval;
  }
  return command*s.assist;
}
