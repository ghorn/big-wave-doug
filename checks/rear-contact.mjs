// A swimmer sees the back of a single overturning wave on resurfacing.
// Compare rendered vertices with wash.js contact cuts, in world coordinates.
// The camera does not own the cut spacing, phase, or vertical datum.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {swell} from '../swell.js';
import {section,runAt} from '../shape.js';
import {sprayState} from '../spray-state.js';
import {rearHeight,rearChop} from '../rear.js';
import {spacing} from '../water-window.js';

const width=wasm.sea_width(),rows=184,start=149;
const xyz=new Float32Array(wasm.memory.buffer,wasm.sea_xyz(),rows*width*3);
let matched=0,peak=0;
for(const site of breaks.filter(b=>!b.open)){
  setBreak(site.index);
  for(const [travel,t,member] of [[22.17,9.7,0],[64.52,16.9,0],[-18.09,22.1,0],[25,14,2]]){
    const field=swell(t,0),wave=swell(t,travel),period=member?16:0;
    sprayState(wave);
    const args=[wave.t,wave.developed,site.shoreward,0,0,0,0,0,0,0,0,member,period,waveSpeed(),period,false];
    wasm.sea_build(...args,0);
    const initial=xyz.slice();
    wasm.sea_build(...args,spacing);
    if(member||site.shoreward){
      assert.deepEqual(xyz,initial,'seams and spilling waves keep their own row layout');
      continue;
    }
    assert.deepEqual(xyz.subarray(0,3*width*start),initial.subarray(0,3*width*start),'front and shell');
    for(let i=0;i<width;i++){
      const x=xyz[3*i],k=(x+travel)/spacing,n=Math.floor(k),f=k-n;
      for(let j=start;j<rows;j++){
        const p=3*(i+j*width);
        assert(Number.isFinite(xyz[p+1])&&xyz[p+2]<=xyz[p+2-3*width],'no rear folds');
      }
      if(Math.abs(x)>3.9)continue;
      // Outside the crown transition, the contact cut is the filtered
      // shoulder plus chop evaluated on the detailed crest's station.
      for(let j=5;j<=wasm.rear_rows();j++){
        function sample(index){
          const u=index*spacing,r=section(u,field),rear=section(u,field,true);
          const z=-runAt(Math.PI,r)-wasm.rear_station(j);
          return [rearHeight(rear,z)+rearChop(r.u,z,t),r.rz+r.shift+z];
        }
        const l=sample(n),r=sample(n+1);
        for(let d=0;d<2;d++){
          const expected=l[d]+f*(r[d]-l[d]);
          const err=Math.abs(xyz[3*(i+width*(start+j-1))+1+d]-expected);
          assert(err<1e-4,site.id+' station '+j+' residual '+err+' m');
          peak=Math.max(peak,err);
        }
        matched++;
      }
    }
  }
}
assert(matched>0);
console.log({matched,peak});
