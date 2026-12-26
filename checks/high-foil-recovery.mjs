// Ordinary controls for a flat-water high-foil turn and a Big ebb encounter.
// The maneuver uses accepted player steps and the ordinary steering guard.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,presets,setSetup} from '../conditions.js';
import {fixedStep,simulationHz} from '../clock.js';
import {locals} from '../lineup.js';
import {makeRide,onFoil,ride} from '../ride.js';
import {assistedRail,softRail} from '../steering.js';

const third=setBreak(breaks.find(site=>site.id==='third').index);
const elsa=locals.find(character=>character.name==='Elsa');
const flatWeather={waves:0,current:0,wind:23,period:6};
const signedTurn=(from,to)=>Math.atan2(Math.sin(to-from),Math.cos(to-from));

function fly(kind,{ramp=0,ease=false}={}){
  const flat=kind==='flat';
  const {weather:base}=presets(third)[flat?0:2];
  setSetup({...defaultSetup(third),gear:'wing',launch:'sail',
    weather:flat?{...base,...flatWeather}:base},true);
  const s=makeRide(false,elsa);
  s.highFoil=true;
  const steps=Math.round((flat?10:16.1)*simulationHz);
  let initialTurn=s.turn;
  const outcome={minTip:Infinity,peakAir:0,minDryDeck:Infinity,zeroGapSeconds:0,commandIntegral:0,
    turnDeg:0,speed:0,terminal:null};
  const prehistory=[];
  for(let i=0;i<steps&&!s.end;i++){
    const t=i*fixedStep;
    // A ramp gains half its rise time at full amplitude, so the integral
    // of requested rail agrees with the step to within one input sample.
    const command=flat&&t>=7.5&&t<9.5+.5*ramp
      ?-.85*softRail*(ramp?Math.min(1,(t-7.5)/ramp):1):0;
    const power=ease&&(flat?t>=7.05&&t<7.75:t>=13.75&&t<14.40);
    const back=!flat&&!power;
    s.pitchStick=0;
    const rail=assistedRail(s,command,power,back);
    ride(s,fixedStep,rail,power,false,back);
    const next=(i+1)*fixedStep;
    if(Math.abs(next-7.5)<fixedStep*.1)initialTurn=s.turn;
    if(next<=(flat?7.5:13.75)+1e-10){
      prehistory.push([s.position.x,s.position.y,s.position.z,s.speed,s.foilPitch,s.turn,s.ventilation]);
    }
    if(next<(flat?7.5:13.60))continue;
    assert(Number.isFinite(s.foilTipCover),'Record accepted three-station tip cover in the ride state.');
    outcome.minTip=Math.min(outcome.minTip,s.foilTipCover);
    outcome.peakAir=Math.max(outcome.peakAir,s.ventilation);
    if(onFoil(s))outcome.minDryDeck=Math.min(outcome.minDryDeck,s.deckG);
    if(s.gap===0)outcome.zeroGapSeconds+=fixedStep;
    outcome.commandIntegral+=command*fixedStep;
  }
  outcome.turnDeg=signedTurn(initialTurn,s.turn)*180/Math.PI;
  outcome.speed=s.foilForward;
  outcome.terminal=s.end||null;
  return {outcome,prehistory};
}

const step=fly('flat');
const ramp=fly('flat',{ramp:.70});
assert.deepEqual(ramp.prehistory,step.prehistory,'The turn controls must start from identical dynamics.');
assert(Math.abs(step.outcome.commandIntegral-ramp.outcome.commandIntegral)<=.85*softRail*fixedStep);
assert(Math.abs(step.outcome.turnDeg-ramp.outcome.turnDeg)<2,'Compare roughly the same completed turn.');
assert(step.outcome.minTip<-.04&&step.outcome.peakAir>.75,'Abrupt high turn must exercise an appreciable breach.');
assert(ramp.outcome.minTip>step.outcome.minTip+.035);
assert(ramp.outcome.peakAir<step.outcome.peakAir-.18);
assert(ramp.outcome.minDryDeck>step.outcome.minDryDeck+.10);
assert.equal(step.outcome.terminal,null,'A ventilating foil can keep the rider supported.');
assert.equal(ramp.outcome.terminal,null);

const sheeted=fly('swell');
const eased=fly('swell',{ease:true});
assert.deepEqual(eased.prehistory,sheeted.prehistory,'Before the input change, the swell encounters must match.');
assert(sheeted.outcome.minTip<0&&sheeted.outcome.peakAir>.25);
assert(eased.outcome.minTip>.045&&eased.outcome.peakAir<.025);
assert.equal(eased.outcome.terminal,null);

// Ease prevents the swell breach in this input window. Applying it before
// the flat negative-rail turn instead deepens the observed tip breach.
// Keep that result visible without making the adverse example a pass gate.
const flatEase=fly('flat',{ease:true});
console.log(JSON.stringify({hz:simulationHz,step:step.outcome,ramp:ramp.outcome,
  sheeted:sheeted.outcome,eased:eased.outcome,flatEase:flatEase.outcome},null,2));
