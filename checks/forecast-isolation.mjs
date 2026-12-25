// Predictions may simulate as many contacts as needed without changing
// the committed rider, its diagnostics or the objects the renderer sees.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,setSetup} from '../conditions.js';
import {fixedStep as dt} from '../clock.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {forecast,softRail} from '../steering.js';

function verify(id,gear,launch,up,down){
  const site=setBreak(breaks.find(b=>b.id===id).index);
  const setup=defaultSetup(site);
  setSetup({...setup,gear,launch,weather:{...setup.weather,localWind:gear==='wing'}},true);
  const s=makeRide(false,locals.find(r=>r.name==='Uncle Doug'));
  for(let i=0;i<40&&!s.end;i++)ride(s,dt,0,up,false,down);
  assert(!s.end&&s.stand>.9,'forecast fixture must reach a live standing state');
  if(gear==='wing'){
    assert(s.trueAir,'local-wind forecast fixture');
    assert(s.aimTarget?.lengthSq()>0&&s.loadTarget?.lengthSq()>0,'wing targets must be active');
  }else{
    assert(s.rope&&s.wake.count>0,'tow and wake must be active');
  }
  const before=structuredClone(s);
  assert(Number.isFinite(forecast(s,softRail,up,down,36)));
  assert.deepEqual(structuredClone(s),before,`${id} forecast changed committed ride state`);
}

verify('wedge','surf','tow',true,false);
verify('third','wing','sail',false,true);
console.log('Surf tow and wing forecasts preserve all committed state');
