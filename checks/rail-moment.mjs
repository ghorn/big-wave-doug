// A positive normal pressure distribution must have its center inside
// the support stations. Check the true applied load, including heave
// damping, during the rising and falling parts of a bottom turn.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {setSetup} from '../conditions.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {softRail,assistedRail} from '../steering.js';
import {railStations} from '../hull.js';
const cases=[['mavericks','Uncle Doug',-1],['mavericks','Elsa',-1],['wedge','Fabriel',1]];
let failures=0;
for(const [id,rider,sign] of cases){
  setBreak(breaks.find(b=>b.id===id).index);
  setSetup({gear:'surf',launch:'paddle'},true);
  const s=makeRide(false,locals.find(r=>r.name===rider));
  const arm=Math.max(...railStations(s.board));
  let pop,total=0,violations=0,worst=0,compression=0,unloading=0;
  for(let i=0;i<2160&&!s.end&&!s.kick;i++){
    if(pop===undefined&&s.caughtAt)pop=i;
    const steer=i>=pop+168&&i<pop+288?sign*softRail:0;
    ride(s,1/120,assistedRail(s,steer,true),true,i===pop,false);
    if(!s.stand||s.kick)continue;
    const moment=Math.abs(s.railRestoring),bound=arm*s.rawLoad;
    assert(Number.isFinite(moment+bound+s.railLimit));
    assert(moment<=s.railLimit+1e-10);
    if(moment>bound+1e-10)violations++;
    worst=Math.max(worst,moment-bound);
    if(s.railLimit>bound+1e-10)failures++;
    if(moment>1e-6){
      if(s.normalSpeed>0)unloading++;
      if(s.normalSpeed<0)compression++;
    }
    total++;
  }
  assert(unloading&&compression,'Need both directions of loaded heave');
  console.log({id,rider,total,compression,unloading,violations,worst});
  failures+=violations;
}
assert.equal(failures,0,'Pressure moment or trim bound outside the actual loaded footprint');
