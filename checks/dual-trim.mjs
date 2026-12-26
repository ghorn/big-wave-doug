// Exercise the ordinary rider, forecast and replay paths on a quiet reach.
import assert from 'node:assert/strict';
import {rideTape} from '../replay.js';
import {ride,makeRide} from '../ride.js';
import {locals} from '../lineup.js';
import {breaks,setBreak} from '../breaks.js';
import {presets,defaultSetup,setSetup} from '../conditions.js';
import {assistedRail} from '../steering.js';
import {fixedStep,simulationHz} from '../clock.js';

const site=setBreak(breaks.find(b=>b.id==='third').index);
setSetup({...defaultSetup(site),weather:presets(site)[1].weather},true);
const state=s=>[s.position.toArray(),s.velocity.toArray(),s.turn,s.foilPitch,s.foilDepth,s.trim,s.trimBias,s.sheeting,s.legExtension,s.pitchStick];
const run=axis=>{
 const s=makeRide(false,locals[3]),tape=rideTape(10),log=[state(s)];
 tape.reset(s);
 let after;
 for(let k=0;k<12*simulationHz;k++){
   const t=k*fixedStep;
   const steering=t>9&&t<10?.35:0,back=t>9?.45:false;
   s.pitchStick=t>=6&&t<8?axis:t>9&&t<9.5?-.5:0;
   tape.record(s,steering,false,false,back,false);
   ride(s,fixedStep,assistedRail(s,steering,false,back),false,false,back);
   tape.commit(s);
   assert(!s.end);
   log.push(state(s));
   if(k===8*simulationHz-1)after=s.foilDepth;
 }
 for(const k of [1319,1101,950,728,1010,1439])assert.deepEqual(state(tape.seek(k).state),log[k]);
 return after;
};
const [lower,level,rise]=[.75,0,-.75].map(run);
console.log('Third Avenue Flat, 2s control, foil depth in m',{lower,level,rise});
assert(lower>level&&level>rise);
