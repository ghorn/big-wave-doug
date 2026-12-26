// Match the player's indicated speed in a real paddle launch. Keep
// downhill speed through the water separate from the large GPS reading.
import assert from 'node:assert/strict';
import {setBreak} from '../breaks.js';
import {ride,makeRide} from '../ride.js';
import {energy} from '../dynamics.js';
import {locals} from '../lineup.js';
import {bail} from '../bail.js';

import {setSetup} from '../conditions.js';
setBreak(3);
// Original seven-second observation window begins at Quick start.
setSetup({gear:'surf',launch:'paddle',startOutside:false},true);
function pop(index,mph,channel='speed',lowerAfter=Infinity){
  const s=makeRide(false,locals[index]),e0=energy(s.position,s.velocity,s);
  let tap,work=0,deep=0,low=1,bent=0;
  for(let i=0;i<7*120&&!s.end;i++){
    if(tap==null&&s[channel]*2.23694>=mph){
      assert(!s.caughtAt);
      tap=i;
    }
    ride(s,1/120,0,true,tap===i||i===tap+lowerAfter);
    work+=Object.values(s.work).reduce((a,b)=>a+b,0);
    assert(Math.abs(energy(s.position,s.velocity,s)-e0-work)<1e-6);
    if(i>=tap&&i<tap+180){
      deep=Math.max(deep,s.sink);low=Math.min(low,s.stability);
      bent=Math.max(bent,s.kneeBend||0);
    }
  }
  assert(tap>0);
  console.log(s.board.name,mph,channel,tap,'max draft',deep,'min stability',low,'peak knee flex',bent,'catch',s.caughtAt,s.end);
  return {s,deep,low,bent};
}
for(const index of [3,0,1,2,4])for(const channel of ['speed','downhill']){
  const {s,deep,low,bent}=pop(index,8,channel);
  assert(!s.end&&s.caughtAt>0&&s.stand===1&&s.stability>low);
  assert(deep>.04&&low>0&&low<.95&&bent>.1);
  assert(!s.completedAt);bail(s);assert(!s.win);
}
// Without enough support the same shortboard can still swamp and tip.
// Getting back down restores hand support and allows another catch.
const stuck=pop(2,5),recover=pop(2,5,'speed',40);
assert.equal(stuck.s.end,'balance');
assert(!recover.s.end&&!recover.s.stand&&recover.s.caughtAt&&stuck.deep>recover.deep);
