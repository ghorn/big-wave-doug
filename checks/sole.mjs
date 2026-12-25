import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {soleStep} from '../sole.js';
import {setBreak,breaks} from '../breaks.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {setSetup,defaultSetup,presets} from '../conditions.js';
import {releaseTow} from '../equipment.js';
import {energy} from '../dynamics.js';
import {fixedStep as dt} from '../clock.js';
import {g} from '../draft.js';
import {rideTape} from '../replay.js';

function near(a,b,eps=1e-10){assert(Math.abs(a-b)<eps,a+' vs '+b)}
const y=new V(0,1,0);
// First zero matters. The unconstrained parabola would have its sole
// *above* the deck at both ends of this step.
const v=new V(2,-3,1),a=new V(0,4,0);
const r=soleStep(y,1,v,a,2);
near(r.until,.5);near(r.impulse.y,1);near(r.gap,4.5);near(r.hold,0);
near(r.travel.x,1);near(r.vel.y,6);
const up=soleStep(y,0,y,new V(0,-4,0),1);
near(up.until,.5);near(up.hold,.5);near(up.gap,0);
const flying=soleStep(y,0,new V(),a,.3);
near(flying.impulse.length(),0);near(flying.vel.y,1.2);near(flying.gap,.18);
const elsa=locals.find(l=>l.name==='Elsa');
const crissy=setBreak(breaks.find(s=>s.id==='crissy').index);
setSetup({...defaultSetup(crissy),gear:'foil',launch:'tow',
  weather:{wind:0,waves:0,current:0,angle:0,period:6}},true);
for(const vy of [-2,2]){
  const s=makeRide(false,elsa);
  releaseTow(s);
  Object.assign(s,{freeFeet:true,keel:1.8,footGap:.1,legExtension:.05,legRate:.4,inspectPumpWork:true});
  s.velocity.set(0,vy,0);s.position.y=s.keel;
  const u=s.legRate;
  ride(s,dt,0,false);
  near(s.velocity.y,vy-g*dt);
  near(s.footDrift.y+s.velocity.y+s.legRate,vy+u-g*dt);
  near(s.position.y,1.8+vy*dt-.5*g*dt*dt);
  near(s.sole.normalImpulse,0);near(s.sole.free,dt);
  near(s.pumpWork.leg.signed,0);near(s.pumpWork.deckLeg,0);near(s.work.legs||0,0);near(s.pumpWork.omittedLegReaction,0);
}
const third=setBreak(breaks.find(s=>s.id==='third').index);
setSetup({...defaultSetup(third),weather:presets(third)[2].weather},true);
const snapshot=s=>[s.position.toArray(),s.velocity.toArray(),s.footGap,s.footDrift?.toArray(),s.legRate,s.sole,s.pumpWork];
const tape=rideTape(16),s=makeRide(false,elsa),log=[];
s.freeFeet=s.inspectPumpWork=true;
tape.reset(s);
let maxGap=0,loss=0,free=0,plants=0,drift=0,maxError=0,residual=0;
for(let i=0;i<12/dt;i++){
  if(i===7/dt)s.flagged=true;
  const power=i>4/dt&&i%90===0;
  tape.record(s,0,power,false,false,false);
  const e0=energy(s.position,s.velocity,s);
  ride(s,dt,0,power);
  tape.commit(s);
  const audit=s.sole;
  assert(!s.end&&s.velocity.length()<30&&s.footGap>=0);
  assert(audit.normalImpulse>=0&&audit.loss>=0);
  assert(audit.maxMomentumError<1e-8&&audit.maxPositionError<1e-9&&audit.maxWorkError<1e-7);
  near(s.pumpWork.leg.signed*(s.board.kg||88),audit.legWork+audit.impactWork,1e-7);
  const work=Object.values(s.work).reduce((p,t)=>p+t,0);
  residual=Math.max(residual,Math.abs(energy(s.position,s.velocity,s)-e0-work));
  maxGap=Math.max(maxGap,audit.maxGap);maxError=Math.max(maxError,audit.maxWorkError);
  drift=Math.max(drift,audit.maxDrift);
  free+=audit.free;plants+=audit.landings;loss+=audit.loss;
  log.push(snapshot(s));
}
assert(free>0&&maxGap>0&&plants>0&&loss>0&&residual<1e-6);
const index=log.findIndex(frame=>frame[2]>0);
assert(index>0);
for(const tick of [index+1,index+4,index,1440,853,220,1113])assert.deepEqual(snapshot(tape.seek(tick).state),log[tick-1]);
console.log({free,maxGap,plants,loss,drift,maxError,residual});
