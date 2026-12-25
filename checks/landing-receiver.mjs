// The waterfall and its receiving surface overlap at Black's.
// Reproduce two hard entries. The first reaches the receiving water
// before leaving the upper chart. In the second a fin touches first.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {locals} from '../lineup.js';
import {defaultSetup,setSetup} from '../conditions.js';
import {makeRide,ride} from '../ride.js';
import {softRail,assistedRail} from '../steering.js';
import {fixedStep as dt} from '../clock.js';
import {impactSpeed,impactImpulse} from '../impact.js';
const site=setBreak(breaks.find(b=>b.id==='blacks').index);
setSetup({...defaultSetup(site),gear:'surf',launch:'paddle'},true);
for(const [start,stop] of [[1260,1290],[1280,1297]]){
  const s=makeRide(false,locals.find(b=>b.name==='Uncle Doug'));
  let transfer,firstLoad,wasRear=false;
  for(let i=0;i<1900&&!s.end;i++){
    const up=!(i>=start&&i<stop||i>=1508&&i<1566);
    const down=i>=1566&&i<1588;
    const left=i>=75&&i<99||i>=902&&i<1117||down;
    const direction=left?1:up?0:-1;
    ride(s,dt,assistedRail(s,direction*(s.stand?softRail:1),up,down),up,i===518,down);
    if(wasRear&&!s.backside){
      transfer={time:s.elapsed,separation:s.keel,approach:s.approach};
      assert(!s.rawLoad&&s.keel>0);
    }
    wasRear=s.backside;
    if(transfer&&s.rawLoad&&!firstLoad)firstLoad=s.elapsed;
  }
  assert(transfer&&transfer.time<firstLoad);
  assert.equal(s.cause.kind,'impact');
  assert(s.cause.value>=impactSpeed&&s.cause.impulse>=impactImpulse);
  assert(s.cause.t>=transfer.time);
  console.log({start,transfer,firstLoad,cause:s.cause});
}
