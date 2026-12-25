// Exercise the actual startup path, the filtered heave carrier and the visible
// section on both sides of the conditional Nazaré group.
import assert from 'node:assert/strict';
const {breaks,setBreak,waveSpeed}=await import('../breaks.js');
const {swell}=await import('../swell.js');
const {wasm}=await import('../native.js');
const site=breaks.find(b=>b.id==='nazare');
setBreak(site.index);
const original=globalThis.location;
globalThis.location={search:'?canyon'};
const {section,profile,backScale}=await import('../shape.js');
const {approach}=await import('../approach.js');
globalThis.location=original;
const {abs,max,min,PI}=Math;
const pin=(x,t,origin=0)=>section(x-origin,swell(t,origin),true);
const first=pin(60,6);
const data=approach(site);
const bank=new Float64Array(wasm.memory.buffer,wasm.approach_ptr(site.index),data.length);
assert.deepEqual(data,bank);
const other=breaks.find(b=>b.id==='jaws');
let tests=0,minRate=Infinity,maxGradient=0,centerPeak=0;
const sides=new Set(),edges=[];
for(let k=-56;k<=132;k+=2){
  const t=k/4,s=swell(t,0);
  let prior=null;
  for(let x=-365;x<=365;x+=2){
    const a=section(x,s,true),b=pin(x,t,73);
    for(const key of ['h','width','breaking','arc','shift','shape','spillAge']){
      assert(abs(a[key]-b[key])<1e-10,key+' '+x+' '+t);
    }
    assert(a.h>0&&a.edge===PI&&backScale(a)>0);
    if(a.breaking>.5)sides.add(Math.sign(x));
    if(t<0)assert(!a.breaking);
    // Runout is rational in angle. Maximum dz/da occurs at a=-sqrt(3)/2
    // when the base is above 8 and the shift has not yet tapered to zero.
    const flat=a.shape*a.rz+(1-a.shape)*a.width+a.arc;
    const rate=8-(flat-8)/8-.14*max(0,a.shift);
    assert(rate>0,'flat folds at '+x+' '+t);
    minRate=min(minRate,rate);
    if(prior)maxGradient=max(maxGradient,abs(prior.h-a.h));
    prior=a;
    tests++;
  }
  centerPeak=max(centerPeak,2*pin(0,t).h);
}
assert(sides.has(-1)&&sides.has(1));
assert(abs(centerPeak-site.meters)<.1);
assert(maxGradient<.5);
for(const x of [-357,357])for(const t of [0,6,14]){
  const p=pin(x-.001,t),q=pin(x+.001,t);
  for(const f of ['shift','width','shape','h'])
    assert(abs(p[f]-q[f])<.001, f+' seam');
}
for(const x of [-150,-60,0,60,150]){
  const q=pin(x,6);
  const w=swell(6,0);
  const crest=profile(PI,q,w,{},true);
  assert(abs(crest.y-2*q.h)<1e-10);
  edges.push([x,crest.y,crest.z,q.shift]);
}
assert(edges[1][3]>0&&edges[3][3]<0);
assert(edges[1][1]>edges[0][1]&&edges[3][1]>edges[4][1]);
setBreak(other.index);
const jaws=pin(20,6);
wasm.canyon_incident(0);
assert.deepEqual(pin(20,6),jaws);
setBreak(site.index);
const reference=pin(60,6);
assert(first.h>reference.h);
wasm.canyon_incident(waveSpeed(site));
assert.deepEqual(pin(60,6),first);
console.log({tests,minRate,maxGradient,centerPeak,edges});
