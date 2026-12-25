// The reflected crest used to assign the age of a fully developed
// fold as soon as a new overhang opened. Probe in the beach frame and
// move the drawing origin independently, including predictive requests.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {swell} from '../swell.js';
import {section,jetTime} from '../shape.js';
import {wasm} from '../native.js';

const site=setBreak(breaks.find(b=>b.id==='wedge').index);
function flight(x,t,offset=0){
  const r=section(x-offset,swell(t,offset));
  return (r.edge-Math.PI)*jetTime(r);
}
const aged=flight(91.32,10),early=flight(91.32,9.85);
assert(aged>early&&early>0);
let spatial=0,opening=0,positive=0;
const previous=[];
for(let k=0;k<=120;k++){
  const t=9+k/120;
  let prev;
  for(let i=0;i<=165;i++){
    const x=88+i*.02,a=flight(x,t);
    if(i)spatial=Math.max(spatial,Math.abs(a-prev)/.02);
    if(k)opening=Math.max(opening,(a-previous[i])*120);
    if(a>0)positive++;
    prev=previous[i]=a;
  }
}
console.log({aged,early,spatial,opening,positive});
assert(aged-early<=.15+1e-5);
assert(opening<=1+1e-4);
assert(spatial<=1/4.5+1e-4);
const trail=[3,6,8.3,9,9.9,10.146,10.5,11.73,14.9,26].map(t=>[t,flight(91.1,t)]);
// A fresh table pointer invalidates dependent histories even when its
// data is identical. No mutable clock can leak between replays.
wasm.approach_ptr(site.index);
for(const [t,a] of trail.reverse()){
  assert.equal(flight(91.1,t),a);
  assert(Math.abs(flight(91.1,t,80)-a)<1e-11);
}
