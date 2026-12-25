import assert from 'node:assert/strict';
import {endingBeat,verdictText} from '../verdict.js';

assert.deepEqual(['bail','closeout','lip','impact','balance'].map(verdictText),
  ['Bailed','Crushed','Crushed','Slammed','Wiped out']);
for(const reduced of [false,true]){
  for(const contact of [0,1.5]){
    const beat=endingBeat(reduced);
    // No grace period can turn an airborne or resurfaced rider into a title.
    beat.observe(6,5,contact,0,false);
    beat.observe(6,.2,contact,0,true);
    beat.observe(6,5,contact,-3,true);
    beat.observe(contact?2:3,.96,contact,0,true);
    assert.equal(beat.rate,1);
    assert.equal(beat.strength,0);
    assert.equal(beat.age,-1);
    beat.observe(7,4,contact,-.1,true);
    assert.equal(beat.age,0);
    beat.observe(7.3,4.3,contact,0,true);
    assert.equal(beat.strength,1);
    assert(Math.abs(beat.rate-(reduced?1:.43))<1e-8);
    beat.observe(8.25,5.25,contact,0,true);
    assert.equal(beat.strength,0);
    assert.equal(beat.rate,1);
    beat.observe(11,4,contact,0,true);
    assert(beat.age>1);
  }
}
console.log('Immersion, delayed bottom and no-bottom cues, full-speed accessible timing and single-use title passed.');
