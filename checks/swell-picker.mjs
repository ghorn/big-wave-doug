import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,getSetup,setSetup,recordSuffix} from '../conditions.js';
import {fixedSwellId,swellDraw} from '../swell-selection.js';
import {seededRandom} from '../random.js';
import {swellCount} from '../cross-swell.js';
import {selectCrest,selectedCrest} from '../approach.js';
import {makeRide} from '../ride.js';
import {locals} from '../lineup.js';
import {section} from '../shape.js';

const mav=breaks.find(site=>site.id==='mavericks'),wedge=breaks.find(site=>site.id==='wedge');
const param=value=>fixedSwellId(new URLSearchParams({swellId:value}));
assert.equal(param('0'),0);
assert.equal(param('4095'),4095);
for(const invalid of ['', ' ', '-1', '4096', '1e1', '4.5', '+1', 'Infinity'])
  assert.equal(param(invalid),null);

let calls=0;
const zero=swellDraw(null,()=>{calls++;return 0;});
assert.equal(zero(mav,true,true),null);
assert.equal(zero(wedge,true),null);
assert.equal(zero(mav,false),null);
assert.equal(calls,0);
assert.equal(zero(mav,true),0);
assert.equal(zero(mav,false,true),null);
assert.equal(zero(mav,true),1);
assert.equal(zero(mav,true),0);
assert.equal(calls,3);
const fixed=swellDraw(0,()=>{assert.fail('a fixed crest must not draw');});
assert.equal(fixed(mav,false),0);
assert.equal(fixed(mav,true),0);
assert.equal(fixed(mav,true,true),null);
assert.equal(fixed(wedge,true),null);

const runs=()=>{const draw=swellDraw(null,seededRandom(170440));
  return Array.from({length:40},()=>draw(mav,true));};
const sequence=runs();
assert.deepEqual(sequence,runs());
for(const [i,id] of sequence.entries()){
  assert(id>=0&&id<swellCount);
  if(i)assert.notEqual(id,sequence[i-1]);
}

setBreak(mav.index);
assert.equal(getSetup().varySwell,false);
assert.equal(recordSuffix(),'.surf_paddle_outer','the longer default has independent records');
setSetup({...defaultSetup(mav),startOutside:false});
assert.equal(recordSuffix(),'');
setSetup({...defaultSetup(mav),varySwell:true});
assert.equal(getSetup().varySwell,true);
assert.equal(recordSuffix(),'','a draft preference must not label the stock ocean');
const varied=recordSuffix(true);
assert.match(varied,/swell-varied/);
assert.equal(recordSuffix(true),varied);
setSetup({...getSetup(),gear:'boogie',launch:'paddle',varySwell:false});
assert.equal(getSetup(mav,true).varySwell,false,'fixed rider changes retain the site preference');
setSetup({...defaultSetup(mav),varySwell:false});

const probe=()=>{const s=makeRide(false,locals.find(local=>local.name==='Fabriel'));
  return [-180,-92,0,31,126].map(x=>{const {h,d,clock,shift}=section(x,s);return [h,d,clock,shift]});};
const stock=probe();
selectCrest(mav,0);
assert.equal(selectedCrest(mav),0);
const low=probe();
selectCrest(mav,4095);
const high=probe();
assert.notDeepEqual(low,high);
assert.notDeepEqual(low,stock);
selectCrest(mav,0);
assert.deepEqual(probe(),low);
selectCrest(mav,null);
assert.deepEqual(probe(),stock,'return to the exact standard profile');
setBreak(wedge.index);
setSetup({...defaultSetup(wedge),varySwell:true},true);
assert.equal(getSetup().varySwell,undefined);
assert.equal(recordSuffix(true),'');
console.log('Swell draws, settings, record isolation, and restored stock profile pass.');
