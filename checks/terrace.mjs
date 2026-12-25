// The cross-shore scale is set by a nominal slope only. Test the base
// separately from the unresolved local rock detail and channel term.
import assert from 'node:assert/strict';
import {swamiGrade,beds,bedHeight} from '../bathymetry.js';
import {breaks} from '../breaks.js';
import {approach} from '../approach.js';
const eq=(a,b)=>assert(Math.abs(a-b)<1e-8);
eq(swamiGrade(0),4.52);
eq(swamiGrade(-40)-swamiGrade(40),80*18/775);
let lo=Infinity,hi=-Infinity;
for(let z=-300;z<=300;z+=.5){
  const delta=swamiGrade(z+.5)-swamiGrade(z);
  assert(delta>=-9/775-1e-12&&delta<=1e-12);
  for(let x=-90;x<=280;x+=4.5){
    const d=-bedHeight(beds.swamis,x,z);
    assert(d>0&&Number.isFinite(d));lo=Math.min(lo,d);hi=Math.max(hi,d);
  }
}
for(const z of [1.96-.4,1.96+.4,7.6-.4,7.6+.4]){
  const d=(4.52-z)*775/18;
  // Exact through a quadratic on each side of the join.
  const slope=h=>(-3*swamiGrade(d)+4*swamiGrade(d+h)-swamiGrade(d+2*h))/(2*h);
  eq(slope(.001),slope(-.001));
}
const site=breaks.find(s=>s.id==='swamis');
const a=approach(site);assert(a.every(Number.isFinite));
eq(a[360],0);eq(a[361],1);
console.log({lo,hi,sampleZero:swamiGrade(0),slope:(swamiGrade(-40)-swamiGrade(40))/80});
