import assert from 'node:assert/strict';
import {frameHistory} from '../fps-meter.js';

const rates=h=>{const v=[];h.visit((time,fps)=>v.push([time,fps]));return v;};
const history=frameHistory();
for(const hz of [30,60,120,144,240]){
  history.reset();
  for(let i=0;i<=hz*9;i++)history.record(i*1000/hz);
  const rows=rates(history);
  assert(rows.length>40&&rows.length<=51);
  assert(rows.every(([t,fps])=>Math.abs(fps-hz)<1e-7&&t+1e-7>=rows.at(-1)[0]-5000));
}
history.reset();
assert.equal(history.record(0),false);
assert.equal(history.record(0),false);
assert.equal(history.record(250),true);
assert.deepEqual(rates(history),[[250,4]],'active hitch was discarded');
assert.equal(history.record(5250),true);
assert.deepEqual(rates(history),[]);
assert.equal(history.record(5260),false);
assert.equal(history.record(5350),true);
assert.deepEqual(rates(history),[[5350,20]]);
history.reset();
assert.deepEqual(rates(history),[]);
console.log('Frame rate detects 30–240 Hz, keeps 5 s, preserves active hitches, clears clock gaps.');
