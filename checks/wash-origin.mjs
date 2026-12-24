// The board can keep falling into the lip while the rider washes away.
// Moving the ragdoll must leave the water at the board unchanged.
import assert from 'node:assert/strict';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {section,runAt} from '../shape.js';
import {swell} from '../swell.js';
import {wash} from '../wash.js';

let probes=0;
for(const site of breaks.filter(b=>!b.open)){
  setBreak(site.index);
  const start=3,origin=-7.5;
  const water=wash({...swell(start,origin),elapsed:start,shoreward:site.shoreward});
  for(const time of [4,6,8,11]){
    const age=time-start,field=swell(time,0);
    for(const d of [-15,-5,0,5,15,25]){
      const x=d-field.pocket,r=section(x,field);
      const points=[.2,.9,1.5,2.1,2.65,3.1].map(a=>({
        x:x-origin,y:r.h*(1-Math.cos(a)),z:r.rz-runAt(a,r)+r.shift+waveSpeed()*age
      }));
      function sample(offset){
        water.update(age,{x:x-origin+offset});
        assert.equal(water.wave.travel,origin+(x-origin+offset));
        return points.map(p=>{
          // Snapshot the shared scratch vectors before the next probe.
          const w=water.at(p);
          return [w.depth,w.angle,w.foam,...w.velocity.toArray(),...w.normal.toArray()];
        });
      }
      const reference=sample(0);
      assert(reference.flat().every(Number.isFinite));
      for(const offset of [-8,-1.2,1.2,8]){
        assert.deepEqual(sample(offset),reference,`${site.id} time=${time} x=${x} offset=${offset}`);
        probes+=points.length;
      }
    }
  }
}
console.log(`Water contact unchanged across ${probes} wipeout probes`);
