// Identical patch of ocean, changing only the moving drawing origin or
// the velocity of the observer. No rider or input dependency is expected.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {presets,seaSample,seaHeight} from '../conditions.js';
import {swell} from '../swell.js';
import {plunge} from '../plunge.js';
import {section} from '../shape.js';
import {seabirds} from '../spray.js';
import {Scene} from '../vendor/three.module.min.js';

let swells=0,pressure=0,open=0,birds=0,max=0;
const scene=new Scene(),draw=seabirds(scene);
function flock(w){
  draw(w);
  return scene.children[0].geometry.attributes.position.array.slice();
}
for(const b of breaks){
  setBreak(b.index);
  if(b.open){
    for(const {weather} of presets(b))for(const t of [0,1.2,6.8,17.4])
    for(const x of [-2300,-40,0,50,4100])for(const z of [0,-5.5,-525]){
      // The vertical acceleration along a moving trajectory depends on
      // velocity. The surface, normals and water velocity must agree.
      const sample=(vx,vz)=>{
        const {bias,...rest}=seaSample(x,z,t,weather,vx,vz);
        return rest;
      };
      const ref=sample(0,0);
      assert(Math.abs(ref.y-seaHeight(x,z,t,weather))<1e-10);
      for(const [vx,vz] of [[2,1.2],[16,0],[-15,-5]]){
        assert.deepEqual(sample(vx,vz),ref,b.id);open++;
      }
    }
    continue;
  }
  for(const time of [-6.5,-4,-1.3,0,1.5,3,5,7,9,13,17]){
    const wave=swell(time,0),water=plunge(wave);
    for(const u of [-170,-45,-22,-15,-5,0,5,14,22,68,120,185]){
      for(const origin of [-120,-13,16,109]){
        const state=swell(time,origin);
        for(const [filtered,carrier] of [[false,false],[true,false],[false,true]]){
          const ref=section(u,wave,filtered,carrier);
          const cur=section(u-origin,state,filtered,carrier);
          swells++;
          for(const key of Object.keys(ref))if(key!=='x'&&ref[key]!=null){
            const delta=Math.abs(cur[key]-ref[key]);max=Math.max(max,delta);
            assert(delta<1e-8,[b.id,time,u,origin,key,delta].join(' '));
          }
        }
        if(!water)continue;
        const here=plunge(state);
        for(const z of [-8,-4,0,3,6]){
          assert.equal(water.pressure(u,z),here.pressure(u,z));
          assert.deepEqual(water.sample(u,z),here.sample(u,z));
          pressure++;
        }
      }
    }
    const initial=flock({...wave,shoreward:b.shoreward});
    for(const origin of [-120,109]){
      const shifted=flock({...swell(time,origin),shoreward:b.shoreward});
      for(let i=0;i<shifted.length;i++){
        assert(Math.abs(initial[i]-shifted[i]-(i%3===0?origin:0))<.00003);
      }
      birds++;
    }
  }
}
console.log({swells,pressure,open,birds,max});
