// Anchor an isolated visible tracer by release station and birth time.
// Use actual rise and peel histories independently of the renderer.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {section,profile,jetPacket} from '../shape.js';
import * as staging from '../spray-state.js';
import {wasm} from '../native.js';
const {abs,max,PI,exp}=Math;
const seeds=new Float64Array(wasm.memory.buffer,wasm.spray_seed(),7*4400);
const xyz=new Float32Array(wasm.memory.buffer,wasm.spray_xyz(),3*4400);
const fx=new Float32Array(wasm.memory.buffer,wasm.spray_fx(),4*4400);
const fract=x=>x-Math.floor(x);
let worst=0,count=0,free=0,grid=0;
for(const b of breaks.filter(b=>!b.open&&!b.shoreward)){
  setBreak(b.index);
  let total=0,peak=0,previous=0,n=0;
  for(const time of [4,5,6,7,8,9,10,11]){
    const s=swell(time,-swell(time,0).pocket);
    staging.sprayState(s);
    if(staging.preparePeel)staging.preparePeel(s);
    const targets=[];
    for(const age of [.125,.25,.38,.56,.625,.71,.80]){
      const launch=swell(time-age,s.travel);
      previous=max(previous,abs(launch.pocket-s.pocket-age*11.6*s.developed));
      for(let d=-10;d<=10;d+=2){
        const x=d-launch.pocket;
        const i=1621+targets.length*3;
        const clock=1.11+.1*.62;
        seeds.set([fract((x+s.travel+26)/52),.5,.1,fract((age-s.t)*clock),.35,.5,.5],i*7);
        const r=section(x,launch),a=r.edge-.075*.5;
        const pos=profile(a,r,launch,{});
        const flight=(1-exp(-.64*age))/.64;
        const jet=a>PI?jetPacket(r,a-PI):null;
        const z=pos.z+((jet?.speed||0)+.4+2.9*.35)*flight+.31*.5-.14;
        targets.push({i,z,age,jet});
      }
    }
    wasm.spray_rim(0,false);
    for(const {i,z,age,jet} of targets){
      if(fx[4*i+1]<.01)continue;
      const error=abs(xyz[3*i+2]-z);
      if(Number.isInteger(32*age))grid=max(grid,error);
      peak=max(peak,error);total+=error;n++;
      if(jet)free++;
    }
  }
  console.log(b.id,{n,previous,peak,mean:total/n});
  worst=max(worst,peak);count+=n;
}
console.log({count,free,worst,grid});
assert(count>1500&&free>100&&grid<1e-5&&worst<.01);
