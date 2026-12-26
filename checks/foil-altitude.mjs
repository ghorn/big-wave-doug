import assert from 'node:assert/strict';
import {foilHeight} from '../foil-altitude.js';
const read=(gap,foilTipCover,sink=0,kick=false)=>
  foilHeight({gap,foilTipCover,sink,kick,thickness:.1});
assert.equal(read(0,null),null);
assert.equal(foilHeight({pastEdge:.03,thickness:.15,foilTipCover:.4,gap:.2,sink:0}),null);
assert.equal(read(.7,.1,0,true),null);
assert.equal(read(0,.9,.2).fraction,-1);
assert.equal(read(0,.9,.05).fraction,-.5);
assert.equal(read(0,.9,.05).cm,-5);
assert.ok(read(0,.8,0).fraction===0);
assert.deepEqual(read(.3,.3),{fraction:.5,cm:30,breach:false});
assert.ok(read(.3,.16).fraction>read(.3,.3).fraction);
assert.deepEqual(read(.6,-.05),{fraction:1,cm:60,breach:true});
assert.deepEqual(read(0,-.04,.04),{fraction:-.04/.1,cm:-4,breach:true});
for(const mast of [.55,.72,.94]){
  let last=-Infinity;
  for(let i=-10;i<=100;i++){
    const v=read(Math.max(0,mast*i/100),mast*(1-i/100),Math.max(0,-i/100));
    assert.ok(v.fraction>last);
    last=v.fraction;
  }
  assert.equal(last,1);
}
console.log('Three mast lengths, draft to breach, bank, simultaneous contact, missing samples and free flight passed.');
