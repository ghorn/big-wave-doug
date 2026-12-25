// A weak attempt must not tow the surfer over the lip. A delayed,
// sustained attempt can still take the first member and stand with support.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {makeRide,ride} from '../ride.js';
import {recordSuffix,setSetup,defaultSetup} from '../conditions.js';
import {locals} from '../lineup.js';
import {softRail,assistedRail} from '../steering.js';
import {fixedStep as dt,simulationHz as hz} from '../clock.js';
import {g} from '../draft.js';

const site=setBreak(breaks.find(b=>b.id==='blacks').index);
const base={...defaultSetup(site),sets:true,startOutside:true};
for(const varied of [false,true]){
 setSetup({...base,varied},true);
 assert(recordSuffix().includes('offshore'));
 for(const name of ['Fabriel','Old Fat Laird']){
   const rider=locals.find(r=>r.name===name);
   const idle=makeRide(false,rider),pulse=makeRide(false,rider),s=makeRide(false,rider);
   let loaded=0;
   for(let i=0;i<hz*34;i++){
     const after=i>=5.5*hz;
     ride(idle,dt,0,false);ride(pulse,dt,0,after&&i<6.25*hz);
     for(const w of [idle,pulse])assert(!w.end&&!w.lastWave?.caught&&!w.caughtAt);
     if(s.completedAt)continue;
     const t=s.caughtAt?s.elapsed-s.caughtAt:-1;
     const turn=t>=1.8&&t<2.8;
     ride(s,dt,assistedRail(s,turn?site.hand*softRail:0,after),after,t>=.5&&!s.stand);
     if(s.stand>.94&&s.rawLoad>.2*g&&s.railWet>.02&&s.gap<.055&&!s.kick&&!s.inverted)loaded+=dt;
     assert(!s.end);
   }
   console.log({varied,name,idle:idle.series,weak:pulse.series,seconds:s.caughtAt-5.5,loaded,split:s.completedAt});
   assert(idle.series>=2&&pulse.series>=2);
   assert(s.series===1&&s.caughtAt>9.5&&s.caughtAt<=12.5&&s.completedAt&&s.stand>.94&&loaded>=1);
 }
}
