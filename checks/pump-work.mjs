import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {setSetup,defaultSetup} from '../conditions.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {releaseTow} from '../equipment.js';
import {g,mass,boardMass} from '../draft.js';
import {fixedStep as dt} from '../clock.js';
import {rideTape} from '../replay.js';
import {sample} from '../trace.js';

const site=setBreak(breaks.find(s=>s.id==='crissy').index);
const elsa=locals.find(l=>l.name==='Elsa');
function fixture(vy){
  setSetup({...defaultSetup(site),gear:'foil',launch:'tow',
    weather:{wind:0,waves:0,current:0,angle:0,period:6}},true);
  const s=makeRide(false,elsa);
  releaseTow(s);
  // The board and rider are separately airborne. Keep a known residual
  // rider-extension velocity so the missing board impulse is measurable.
  s.position.y=1.8;
  s.keel=1.8;
  s.velocity.set(0,vy,0);
  s.footGap=.10;
  s.legExtension=.05;
  s.legRate=.4;
  s.inspectPumpWork=true;
  const initialRate=s.legRate;
  ride(s,dt,0,false);
  const {omittedLegReaction,samples,seconds,unloadedSeconds,deckLeg,leg,pitch,
    movingMassDelta,pitchEnergyDelta,pitchFluid}=s.pumpWork;
  const expected=(1-boardMass(s)/(s.board.kg||mass))*(s.legRate-initialRate)*.5*(vy+s.velocity.y);
  assert.equal(samples,3);
  assert.equal(seconds,unloadedSeconds);
  assert.equal(deckLeg,0);
  assert.ok(Math.abs(omittedLegReaction-expected)<1e-12);
  assert.ok(Math.abs(movingMassDelta-leg.signed-omittedLegReaction)<1e-12);
  assert.ok(Math.abs(pitchEnergyDelta-pitchFluid-pitch.signed)<1e-12);
  return {verticalBefore:vy,verticalAfter:s.velocity.y,elapsed:s.elapsed,
    omittedJ:omittedLegReaction*(s.board.kg||mass),g:-(s.velocity.y-vy)/dt/g};
}
const descent=fixture(-2),ascent=fixture(2);
assert(descent.omittedJ>0&&ascent.omittedJ<0);
console.log(JSON.stringify({syntheticDetached: [descent,ascent]}));

setSetup(defaultSetup(site),true);
const s=makeRide(false,elsa),tape=rideTape(4),actual=[];
s.inspectPumpWork=true;
tape.reset(s);
for(let i=0;i<360;i++){
  const pull=i===0||i%90===0;
  tape.record(s,0,false,false,pull,false);
  ride(s,dt,0,false,false,pull);
  tape.commit(s);
  const row=sample(s,0,false,false,pull);
  assert(row.pumpWork.samples===3);
  actual.push({pumpWork:row.pumpWork,position:s.position.toArray(),velocity:s.velocity.toArray()});
}
for(const tick of [11,80,122,199,361,235,17]){
  const seek=tape.seek(tick),b=seek.state;
  assert.deepEqual({pumpWork:b.pumpWork,position:b.position.toArray(),velocity:b.velocity.toArray()},actual[seek.tick-1]);
}
console.log('Seven replay seeks reproduced bounded pump diagnostics and trajectory.');
