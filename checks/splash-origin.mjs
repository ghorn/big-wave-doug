// A distant ride should leave the splash-up at the same breaking section.
// Allow for the small change in drawn triangle spacing and chop occlusion.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {wasm} from '../native.js';
import {sprayState,prepareSources} from '../spray-state.js';
import {makeFoam} from '../foam.js';
import {plunge} from '../plunge.js';

const fx=new Float32Array(wasm.memory.buffer,wasm.spray_fx(),22200*4);
for(const id of ['teahupoo','mavericks','wedge']){
  setBreak(breaks.find(b=>b.id===id).index);
  const {prepare,region}=makeFoam(),stats=[];
  for(const advance of [0,30,60,90]){
    let total=0,count=0;
    for(let k=0;k<6;k++){
      const t=6+k*1.5,s=swell(t,advance-swell(t,0).pocket),state=plunge(s),m=state.mesh;
      prepare(s);sprayState(s);prepareSources(state);
      const n=wasm.sea_build(s.t,s.developed,0,region.meshPtr,region.offset,m.a,m.b,m.leftA,m.leftB,m.nx,m.f);
      const size=wasm.spray_splash(n);
      assert(size<=22200);
      for(let i=0;i<size;i++){
        if(fx[i*4]>.04&&fx[i*4+1]>.02&&fx[i*4+2]>.08){
          total+=fx[i*4+1];count++;
        }
      }
    }
    stats.push({advance,count,total});
  }
  console.log(id,stats);
  assert(stats[0].count>1000);
  for(const s of stats){
    assert(Math.abs(s.total/stats[0].total-1)<.01);
    assert(Math.abs(s.count/stats[0].count-1)<.01);
  }
}
