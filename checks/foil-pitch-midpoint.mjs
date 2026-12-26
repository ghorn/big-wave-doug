import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {makeRide,ride,onFoil} from '../ride.js';
import {locals} from '../lineup.js';
import {setSetup,presets} from '../conditions.js';
import {equipment,releaseTow} from '../equipment.js';
import {Vector3} from '../vendor/three.module.min.js';
import {rideTape} from '../replay.js';
import {fixedStep as dt,simulationHz as hz} from '../clock.js';
import {loadLimit} from '../cause.js';
import {g} from '../draft.js';

// The accepted force sample receives both predicted angular coordinates.
// An equivalent directly prescribed state must give the identical loads
// and evaluate rotor-section velocities at the same sampled rate.
const V=(...values)=>new Vector3(...values);
const frame={n:V(0,1,0),line:V(1,0,0),up:V(0,0,-1)};
const base={open:true,foil:true,stand:1,edge:0,foam:0,trim:0,
  ventilation:.02,foilAttitude:.02,foilPitchRate:-.1,inspectPumpWork:true};
const q={turn:0,angular:0};
const load=(s,q)=>equipment(s,q,{water:V(),contact:1},frame,V(),V(6.5,-.5,0),.36);
const predicted={foilAttitude:-.11,foilPitchRate:1.2};
const explicit=load({...base,...predicted},q);
const midpoint=load(base,{...q,...predicted});
const old=load(base,q);
assert.deepEqual(midpoint.force.toArray(),explicit.force.toArray());
assert.deepEqual(midpoint.pitchBudget,explicit.pitchBudget);
assert.equal(midpoint.pitchBudget.sampledRate,predicted.foilPitchRate);
assert.notEqual(midpoint.accel,old.accel);
assert.notDeepEqual(midpoint.force.toArray(),old.force.toArray());
assert.equal(base.foilAttitude,.02);
assert.equal(base.foilPitchRate,-.1);

const site=breaks.find(b=>b.id==='third');
setBreak(site.index);
setSetup({gear:'foil',launch:'tow',weather:presets(site).find(p=>p.name==='Glass').weather},true);
const rider=locals.find(r=>r.name==='Elsa');
function approach(speed,drop,height,pitch){
  const s=makeRide(false,rider);
  releaseTow(s);
  s.turn=Math.PI/2;
  s.velocity.set(0,-drop,-speed);
  s.position.y=s.keel=s.gap=height;
  s.sink=0;
  s.foilPitch=s.foilAttitude=pitch;
  s.foilPitchRate=0;
  return s;
}
const s=approach(6.5,1.25,.065,-.12);
const tape=rideTape(3);
tape.reset(s);
const tracks=[];
let contact=null,refly=null;
for(let k=0;k<2*hz;k++){
  const up=k>=.05*hz&&k<.27*hz;
  tape.record(s,0,up,false,false,false);
  ride(s,dt,0,up);
  tape.commit(s);
  assert(!s.end);
  if(!s.gap&&s.rawLoad>0)contact??=k+1;
  if(contact!==null&&onFoil(s))refly??=k+1;
  tracks.push([s.foilAttitude,s.foilPitchRate,s.ventilation,...s.velocity.toArray(),...s.position.toArray()]);
}
assert(contact!==null&&refly>contact);
for(const k of [contact,refly,71,151,203]){
  const {state}=tape.seek(k);
  assert.deepEqual([state.foilAttitude,state.foilPitchRate,state.ventilation,
    ...state.velocity.toArray(),...state.position.toArray()],tracks[k-1]);
}
const hard=approach(9,7.5,.048,-.24);
for(let k=0;k<hz&&!hard.end;k++)ride(hard,dt,0,false);
assert.equal(hard.end,'overload');
assert(hard.load*hard.stand>loadLimit*g);
console.log({contact:contact/hz,refly:refly/hz,hard:hard.cause,exactReplaySeeks:5});
