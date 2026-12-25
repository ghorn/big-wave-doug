import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,setSetup} from '../conditions.js';
import {makeRide,catchProgress,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {density,mass} from '../draft.js';
const set={stage:'paddle',run:1,downhill:8,catchNeed:3,plane:.36,displacement:0,board:{length:2.4}};
assert.equal(catchProgress(set),.36);
assert.equal(catchProgress({...set,plane:1}),1);
assert.equal(catchProgress({...set,gap:.1}),0);
for(const prop of ['backside','kick','end','outside','wing','tow','open'])
 assert.equal(catchProgress({...set,[prop]:true}),null);
assert.equal(catchProgress({...set,stage:'prone'}),null);
let passes=0,loaded=0,limited=0;
for(const site of breaks.filter(b=>!b.open)){
 setBreak(site.index);
 setSetup({...defaultSetup(site),gear:'surf',launch:'paddle',sets:false,varied:false},true);
 for(const delay of [0,5]){
  const s=makeRide(false,locals.find(l=>l.name==='Fabriel'));
  for(let i=0;i<24*120&&!s.end&&!s.caughtAt;i++){
   const bar=catchProgress(s);
   if(s.outside||s.backside||s.kick)assert.equal(bar,null);
   if(bar!==null){
    const support=s.plane+Math.min(.42,s.displacement*density/(s.board.kg||mass));
    assert(Number.isFinite(bar)&&bar>=0&&bar<=1&&bar<=Math.max(support,0));
    if(support<1&&bar===support)limited++;
    loaded++;
   }
   ride(s,1/120,0,i>=delay*120,false,false);
  }
  if(s.caughtAt){
    assert.equal(catchProgress(s),null);
    passes++;
  }
 }
}
assert(limited>0&&loaded>0&&passes>0);
console.log({loaded,limited,passes});
