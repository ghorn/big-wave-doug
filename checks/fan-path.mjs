// Compare airborne splash centres with the independently queried historical
// landing sources, excluding fragments already fading into the wash.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {section} from '../shape.js';
import {plunge,launch} from '../plunge.js';
import {makeFoam} from '../foam.js';
import {wasm} from '../native.js';
import {sprayState,prepareSources} from '../spray-state.js';
const xyz=new Float32Array(wasm.memory.buffer,wasm.spray_xyz(),22200*3);
const fx=new Float32Array(wasm.memory.buffer,wasm.spray_fx(),22200*4);
for(const site of breaks.filter(b=>['teahupoo','wedge','mavericks'].includes(b.id))){
  setBreak(site.index);
  const {prepare,region}=makeFoam();
  let packets=0,anchors=0,missing=0,worst=0,total=0,previous=-Infinity;
  for(let k=12;k<=24;k++){
    const t=k*.5,wave=swell(t,-swell(t,0).pocket-5),water=plunge(wave),layers=water.mesh;
    prepare(wave);sprayState(wave);prepareSources(water);
    const n=wasm.sea_build(wave.t,wave.developed,0,region.meshPtr,region.offset,
      layers.a,layers.b,layers.leftA,layers.leftB,layers.nx,layers.f);
    const phase=wasm.spray_whitewater();
    assert(Number.isFinite(phase)&&phase>previous);
    previous=phase;
    const count=wasm.spray_splash(n);
    assert(count<=22200);
    for(let i=0;i<count;i++){
      const x=xyz[3*i],y=xyz[3*i+1],z=xyz[3*i+2],age=fx[4*i],opacity=fx[4*i+1],clear=fx[4*i+2];
      assert(Number.isFinite(x+y+z+age+opacity+clear)&&opacity>=0&&opacity<=1);
      if(age===0){anchors++;continue}
      if(opacity<.02||age<.04||clear<.08)continue;
      const h=water.source(wave.travel+x,age);
      if(!h){missing++;continue}
      const r=section(x,wave),inward=z<r.rz+r.shift+h.z;
      const {v,w}=launch(h,inward);
      let best=Infinity;
      for(const l of (inward&&h.back>.10?[.86,1,1.14]:[1])){
        best=Math.min(best,Math.hypot(y-(h.y+age*(l*v-4.905*age)),z-(r.rz+r.shift+h.z+age*l*w)));
      }
      packets++;worst=Math.max(worst,best);total+=best;
    }
  }
  console.log(site.id,{packets,anchors,missing,mean:total/packets,worst});
  assert(packets>1000&&worst<1e-5&&missing===0);
}
