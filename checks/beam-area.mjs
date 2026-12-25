// Independent midpoint quadrature of the current 4 mm hull ramp
// for affine immersion. Near-dry, banked, mirrored and fully wet cases.
import assert from 'node:assert/strict';
import {beamWetFraction} from '../hull.js';
let worst=0,old=0,count=0;
const smooth=h=>h<=0?0:h>=.004?1:(h/.004)**2*(3-2*h/.004);
for(const h of [-.32,-.1,-.029,-.004,-.0001,0,.00001,.0008,.002,.0038,.004,.004001,.032,.11,.32]){
  for(const a of [0,1e-18,1e-9,.0001,.00075,.002,.004,.013,.04,.08,.20,.34]){
    const l=h-a/Math.sqrt(3),r=h+a/Math.sqrt(3),p=beamWetFraction(l,r);
    let dense=0;
    const n=16384;
    for(let j=0;j<n;j++)dense+=smooth(h+a*(2*(j+.5)/n-1))/n;
    assert(p>=0&&p<=1&&p===beamWetFraction(r,l));
    worst=Math.max(worst,Math.abs(p-dense));
    old=Math.max(old,Math.abs(.5*(smooth(l)+smooth(r))-dense));
    count++;
  }
}
console.log({count,old,worst});
assert(worst<1e-6&&old>.05);
