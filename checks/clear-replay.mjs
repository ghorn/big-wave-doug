import assert from 'node:assert/strict';
import {rideTape} from '../replay.js';
import {ride,makeRide} from '../ride.js';
import {locals} from '../lineup.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,presets,setSetup} from '../conditions.js';
import {assistedRail,forecast,softRail} from '../steering.js';
import {fixedStep} from '../clock.js';

const site=setBreak(breaks.find(x=>x.id==='third').index);
setSetup({...defaultSetup(site),gear:'wing',launch:'sail',weather:presets(site)[2].weather},true);
const s=makeRide(false,locals.find(x=>x.name==='Uncle Doug'));
s.clearSpan=true;
const tape=rideTape(12);
tape.reset(s);
const digest=r=>JSON.stringify([r.clearSpan,r.elapsed,r.position,r.velocity,r.turn,r.angular,r.foilLift,
  r.foilWet,r.foilDepth,r.ventilation,r.pitchMoment,r.end,r.work]);
const keys=i=>[i>840&&i<1500?softRail:0,false,false,!(i>1600&&i<1760),false];
const samples=[digest(s)];
for(let i=0;i<32*120&&!s.end;i++){
  const [c,p,t,b,q]=keys(i);
  tape.record(s,c,p,t,b,q);
  ride(s,fixedStep,assistedRail(s,c,p,b),p,t,b);
  tape.commit(s);
  samples.push(digest(s));
}
const end=tape.last;
let seeks=0;
for(let k=end;k>=tape.first;k-=17){
  assert.equal(digest(tape.seek(k).state),samples[k]);
  seeks++;
}
const branch=end-600, fork=tape.cut(branch);
const before=digest(fork);
forecast(fork,softRail,false,true,72);
assert.equal(digest(fork),before);
for(let i=branch;i<end;i++){
  const [c,p,t,b,q]=keys(i);
  tape.record(fork,c,p,t,b,q);
  ride(fork,fixedStep,assistedRail(fork,c,p,b),p,t,b);
  tape.commit(fork);
  assert.equal(digest(fork),samples[i+1]);
}
assert.equal(digest(s),samples[end]);
console.log({seeks,continued:end-branch,isolatedForecast:true,optionSurvivesCheckpoint:fork.clearSpan===true});
