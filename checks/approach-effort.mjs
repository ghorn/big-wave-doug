import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,setSetup} from '../conditions.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {fixedStep as dt,simulationHz as hz} from '../clock.js';

const site=breaks.find(b=>b.id==='mavericks');
setBreak(site.index);
setSetup({...defaultSetup(site),gear:'surf',launch:'paddle',startApproach:true},true);
const timings=[];
let missed=0;
for(const rider of locals.filter(r=>!r.body&&!r.bodyboard&&!r.float)){
  for(const start of [0,2,5]){
    for(const duration of [2,Infinity]){
      const s=makeRide(false,rider);
      for(let i=0;i<hz*24&&!s.end&&!s.caughtAt;i++)
        ride(s,dt,0,i>=hz*start&&i<hz*(start+duration));
      if(duration===2){
        assert(!s.caughtAt&&s.end==='late',rider.name+' short paddle at '+start);
        missed++;
      }else{
        assert(s.caughtAt>0&&!s.end,rider.name+' sustained paddle at '+start);
        timings.push(s.elapsed);
      }
    }
  }
}
assert.equal(timings.length,15);
console.log(missed,'short misses and',timings.length,'sustained catches. Wall-clock times',timings);
