// The Wedge 6 mph balance-loss report and a matched player-initiated
// recovery. Hold Up from launch, without steering or an artificial catch.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {setSetup} from '../conditions.js';
import {fixedStep as dt} from '../clock.js';
import {makeRide,ride} from '../ride.js';
import {energy} from '../dynamics.js';
import {locals} from '../lineup.js';

setBreak(breaks.find(b=>b.id==='wedge').index);
setSetup({gear:'surf',launch:'paddle'},true);
const board=locals.find(l=>l.name==='Fabriel');
function replay(mph,lowerAfter){
  const s=makeRide(false,board),e0=energy(s.position,s.velocity,s);
  let tap=null,lower=null,prone=null,work=0,deep=0;
  for(let i=0;i<7/dt&&!s.end;i++){
    if(tap==null&&s.speed*3600/1609.344>=mph){
      assert.equal(s.caughtAt,0);
      tap=i;
    }
    if(lowerAfter!=null&&tap!=null&&i===tap+Math.round(lowerAfter/dt))lower=i;
    ride(s,dt,0,true,i===tap||i===lower);
    work+=Object.values(s.work).reduce((a,b)=>a+b,0);
    assert(Math.abs(energy(s.position,s.velocity,s)-e0-work)<1e-6);
    deep=Math.max(deep,s.sink);
    if(lower!=null&&s.stand===0)prone??=i;
  }
  assert(tap!=null);
  return {s,tap,lower,prone,deep};
}

const unsupported=replay(6),recovered=replay(6,.75),natural=replay(8);
assert.equal(unsupported.s.end,'balance');
assert.equal(unsupported.s.caughtAt,0);
assert.equal(recovered.tap,unsupported.tap);
assert(recovered.prone!=null&&(recovered.prone-recovered.lower)*dt<.46);
assert.equal(recovered.s.end,'');
assert.equal(recovered.s.stand,0);
assert(recovered.s.caughtAt>recovered.prone*dt);
assert.equal(natural.s.end,'');
assert.equal(natural.s.stand,1);
assert(natural.s.caughtAt>0);
console.log({unsupportedDraft:unsupported.deep,recoveredCatch:recovered.s.caughtAt,naturalCatch:natural.s.caughtAt});
