// Hydrostatic and planing patch invariants, independent of any ride script.
import assert from 'node:assert/strict';
import {waterline,railStations,splitSupport} from '../hull.js';
let n=0;
for(const hull of [0,1,2,3,4,6,7]){
  const b={hull},arms=railStations(b);
  assert.equal(arms.length,7);
  assert(arms.every(a=>a>0&&a<.25));
  const a=arms.reduce((v,u)=>v+u)/7;
  for(let j=-30;j<=200;j++){
    const d=j*.001,flat=waterline(b,d),even=splitSupport(b,d,0,a);
    assert.equal(even.volume,flat.volume);
    assert.equal(even.planeArm,0);
    assert.equal(even.volumeArm,0);
    assert(Math.abs(even.patch-flat.patch*Math.max(0,d)/(.012+Math.max(0,d)))<1e-12);
    for(const delta of [.001,.02,.12]){
      const p=splitSupport(b,d,delta,a),q=splitSupport(b,d,-delta,a);
      assert.equal(p.volume,q.volume);
      assert.equal(p.patch,q.patch);
      for(const key of ['planeArm','volumeArm']){
        assert(p[key]+q[key]===0&&p[key]>=0&&p[key]<=a+1e-12);
        if(d-delta<=0&&d+delta>.01)assert(Math.abs(p[key]-a)<1e-12);
      }
      n++;
    }
  }
}
console.log(n,'mirrored strip loads, dry side and flat displacement checks passed');
