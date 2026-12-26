// Two-thumb experiments. This is a perturbation around the supported
// standing trim, not a second set of external forces on the whole rider.
// Existing wing loads, slope, foil, heave and longitudinal pilot still
// determine the supported axes. The player supplies the lateral bias.
import {balanceHeight,g,boardMass,mass} from './draft.js';
import {clamp} from './math.js';
const halfWidth=.12;

export function leanPilot(s,e,n,gravity,dt){
  if(s.bodyStick===undefined && s.sweepStick===undefined){
    if(s.leanMode)reset(s);
    return;
  }
  if(s.kick||!s.wantStand||s.stand<.9||s.driver||s.stage==='down'){reset(s);return}
  s.leanMode=true;
  // A banked turn requires body lean into the acceleration. Work in
  // world horizontal acceleration projected across the local tangent.
  // Air/tow moments and the steady wind-counterlean remain assisted.
  const share=1-Math.exp(-dt/.19);
  const a=s.legSide+gravity.dot(e.across);
  const requested=s.bodyStick??s.edge/.65;
  const goal=Math.tan(.78*.65*requested)*balanceHeight;
  const load=Math.max(0,s.legSupport);
  const demanded=clamp(balanceHeight*a/Math.max(g,load),-.88,.88);
  s.leanDemand=demanded;
  const target=clamp(.5*(goal-demanded),-halfWidth,halfWidth);
  s.leanTarget=(s.leanTarget||0)*(1-share)+target*share;
  // Linear inverted pendulum relative to supported trim. An ankle
  // correction moves the pressure center within a half sole. A quick
  // mistake is recoverable until momentum carries the rider too far.
  const x=s.leanError||0,v=s.leanRate||0;
  const h=balanceHeight+(s.legExtension||0)-.29*(s.kneeBend||0);
  // Rider and board use different normal-load normalizations.
  const compression=s.footGap||Math.abs(s.footSide??1)<.98||s.end?0:g*Math.max(0,s.deckG||0);
  const w=Math.sqrt(compression/h);
  const p=w?clamp(x+(x-s.leanTarget)+2*v/w,-halfWidth,halfWidth):0;
  const accel=compression*(x-p)/h;
  s.leanPressure=p;
  const total=s.board.kg||mass;
  s.leanMoment=p*compression*(1-boardMass(s)/total);
  s.leanRate=v+dt*accel;
  s.leanError=x+dt*(v+.5*accel*dt);
  const t=s.trimSolution;
  t.axis.copy(n).multiplyScalar(balanceHeight).addScaledVector(e.nose,t.fore)
    .addScaledVector(e.across,clamp(t.lateral+s.leanError,-.88,.88)).normalize();
}
function reset(s){
  s.leanMode=false;
  s.leanError=s.leanRate=s.leanPressure=s.leanDemand=s.leanTarget=s.leanMoment=0;
}
