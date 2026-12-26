import assert from 'node:assert/strict';
import {prints,printBag} from '../doug-prints.js';
const keys=Object.keys(prints).sort();
for(const saved of [null,42,[],['bad'],['woodie','woodie'],['baja',false]]){
  for(const rng of [()=>0,()=>.99999,Math.random]){
    let q=printBag(saved,rng),p;
    for(let i=0;i<25;i++){
      const round=[];
      for(const key of keys){
        assert.notEqual(q.peek(),p);
        p=q.peek();assert.equal(q.take(),p);
        const next=q.peek();
        q=printBag(q.save(),rng);
        assert.equal(q.peek(),next,key);
        round.push(p);
      }
      assert.deepEqual(round.sort(),keys);
    }
  }
}
