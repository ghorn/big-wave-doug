// Fast ledger check through the ordinary 120 Hz ride, including a
// released foil, a powered wing and a prescribed detached-leg witness.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {setSetup,defaultSetup} from '../conditions.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {fixedStep as dt} from '../clock.js';
import {releaseTow} from '../equipment.js';
import {boardMass,mass} from '../draft.js';
import {rideTape} from '../replay.js';

const site=setBreak(breaks.find(s=>s.id==='crissy').index);
const elsa=locals.find(s=>s.name==='Elsa');
const makeFoil=inspect=>{
  setSetup({...defaultSetup(site),gear:'foil',launch:'tow',
    weather:{wind:0,waves:0,current:0,angle:0,period:6}},true);
  const s=makeRide(false,elsa);
  releaseTow(s);
  s.turn=Math.PI/2;
  s.velocity.set(0,0,-5);
  s.position.y=s.keel=.4;
  s.foilPitch=s.foilAttitude=.18*16/25-.035;
  s.inspectPumpWork=inspect;
  return s;
};
const digest=s=>[s.position.toArray(),s.velocity.toArray(),s.elapsed,s.foilAttitude,
  s.foilPitchRate,s.legExtension,s.legRate,s.foilWet,s.end,s.work];
function check(s){
  const p=s.pumpWork,d=p.pitchServo;
  assert(d.dampingAtSample<=1e-12);
  assert(d.powerClosure<1e-10&&d.momentClosure<1e-12);
  assert(Math.abs(p.pitch.signed-(d.trim.signed+d.damping.signed+d.pumpBias.signed+d.constraint))<1e-12);
  assert(Math.abs(p.pitchFluid-d.water-d.air-d.tow)<1e-12);
  assert(Math.abs(p.airIdentityResidual)<1e-10);
}
const on=makeFoil(true),off=makeFoil(false);
let commanded=0;
for(let i=0;i<270;i++){
  for(const s of [on,off])ride(s,dt,0,i%90===0,false,i%90===45);
  assert.deepEqual(digest(on),digest(off));
  assert(!on.end);
  assert.equal(on.pumpWork.airAmbient,0);
  check(on);
  commanded+=on.pumpWork.pitchServo.pumpBias.positive;
}
assert(commanded>0);

const detached=[];
for(const vy of [-2,2]){
  const s=makeFoil(true);
  s.position.y=s.keel=1.8;
  s.velocity.set(0,vy,0);
  s.footGap=.10;
  s.legExtension=.05;
  s.legRate=.4;
  const initial=s.legRate;
  ride(s,dt,0,false);
  check(s);
  const p=s.pumpWork,kg=s.board.kg||mass;
  const expected=(1-boardMass(s)/kg)*(s.legRate-initial)*.5*(vy+s.velocity.y);
  assert.equal(p.deckLeg,0);
  assert(Math.abs(p.omittedLegReaction-expected)<1e-12);
  detached.push(p.omittedLegReaction*kg);
}
assert(detached[0]>0&&detached[1]<0);
setSetup(defaultSetup(site),true);
const wing=makeRide(false,elsa),tape=rideTape(3),history=[];
wing.inspectPumpWork=true;
tape.reset(wing);
for(let i=0;i<324;i++){
  const pull=i%90===0;
  tape.record(wing,0,false,false,pull,false);
  ride(wing,dt,0,false,false,pull);
  tape.commit(wing);
  check(wing);
  history.push(wing.pumpWork);
}
for(const i of [15,82,109,203,301]){
  const {state,tick}=tape.seek(i);
  assert.deepEqual(state.pumpWork,history[tick-1]);
}
console.log(JSON.stringify({verifiedTicks:270,positiveDirectPitchWorkJkg:commanded,detachedJ:detached,wingReplaySeeks:5}));
