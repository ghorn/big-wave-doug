// Rebuild a plunging front on the three sites with both compact and
// overhanging wet noses. All measurements use the actual WebGL buffers.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {wasm} from '../native.js';
import {sprayState,prepareSources,preparePeel} from '../spray-state.js';
import {makeFoam} from '../foam.js';
import {plunge} from '../plunge.js';
import {makeRide} from '../ride.js';
import {locals} from '../lineup.js';
import {seededRandom} from '../random.js';
import {setSetup,defaultSetup} from '../conditions.js';

const W=wasm.sea_width();
const grid=(ptr,n)=>new Float32Array(wasm.memory.buffer,ptr,n);
const xyz=grid(wasm.spray_xyz(),22200*3),fx=grid(wasm.spray_fx(),22200*4);
const bank=grid(wasm.spray_plane(),1800*3),sea=grid(wasm.sea_xyz(),3*W*184);
const contacts=new Float64Array(wasm.memory.buffer,wasm.sea_contacts(),5*W);
const seed=new Float64Array(wasm.memory.buffer,wasm.spray_seed(),7*4400);
const rand=seededRandom(82781);
for(let i=0;i<seed.length;i++)seed[i]=rand();
for(const id of ['wedge','mavericks','teahupoo']){
  const site=setBreak(breaks.find(b=>b.id===id).index);
  setSetup({...defaultSetup(site),gear:'surf',launch:'paddle'},true);
  const foam=makeFoam(),{region}=foam;
  const {lead}=makeRide(false,locals.find(x=>x.name==='Uncle Doug'));
  const before=[],after=[];
  let heavy=0,visible=0,missing=0,formerly=0,total=0,late=0,anchored=0;
  let sum=0,drift=0,peak=0,excess=0;
  for(let k=0;k<48;k++){
    const t=11+k/12-lead;
    const x=id==='wedge'?33.354+8*k/12:-swell(t,0).pocket-10;
    const s=swell(t,x),state=plunge(s);
    if(!state)continue;
    const m=state.mesh;
    foam.prepare(s);sprayState(s);prepareSources(state);
    const n=wasm.sea_build(s.t,s.developed,0,region.meshPtr,region.offset,m.a,m.b,m.leftA,m.leftB,m.nx,m.f);
    const count=wasm.spray_splash(n);
    assert(count<=22200&&count>=3*n);
    let b=0;
    for(let i=0;i<n;i++){
      const [x,,z,v,wet]=contacts.subarray(i*5,i*5+5);
      if(Math.abs(x)>25||wet<.25)continue;
      while(b<W-1&&Math.abs(sea[b*3]-x)>.0001)b++;
      assert(Math.abs(sea[b*3]-x)<.0001);
      const rim=3*(128*W+b),foot=rim-3*W;
      before.push(sea[rim+1]-wasm.water_at(x,sea[rim+2]));
      after.push(sea[foot+1]-wasm.water_at(x,sea[foot+2]));
      const end=Math.max(sea[rim+2],sea[foot+2]),extent=end-z;
      const intensity=wet*Math.min(v/18,1),radius=(.61+.43*intensity)*.5;
      if(sea[rim+2]-z>radius)formerly++;
      let dose=0;
      for(let j=0;j<3;j++){
        const p=count-3*(n-i)+j;
        assert.equal(fx[4*p],0);
        const target=z+extent*(j+.5)/3;
        assert(Math.abs(xyz[3*p+2]-target)<1e-5&&Math.abs(xyz[3*p]-x)<1e-5);
        drift=Math.max(drift,Math.abs(xyz[3*p+1]-wasm.water_at(x,target)));
        dose-=fx[4*p+1]*fx[4*p+3];
        if(j===2&&end-xyz[3*p+2]>radius)missing++;
      }
      assert(Math.abs(dose-intensity)<1e-6);
      anchored++;
    }
    preparePeel();
    wasm.spray_curtain(false,region.velocityPtr,region.offset);
    for(let i=0;i<1800;i++){
      const age=.38*((s.t/.38+seed[7*i])%1);
      const length=Math.hypot(bank[3*i],bank[3*i+1],bank[3*i+2]);
      assert(Number.isFinite(length));
      if(i<1000){heavy++;assert.equal(length,0)}
      if(age>.316){late++;assert.equal(length,0)}
      if(length<1e-7)continue;
      // The tail is a strict subset of the head's past flight.
      const bound=Math.min(age,.024+.058*seed[7*i+5]);
      const center=-s.pocket;
      const u=seed[7*i+3]-(s.travel+center)/42;
      const release=42*(u-Math.floor(u))-21+center;
      excess=Math.max(excess,Math.abs(bank[3*i])-Math.abs(xyz[3*i]-release)*bound/age);
      sum+=length;total++;peak=Math.max(peak,length);
      if(fx[4*i+1]>.05)visible++;
    }
  }
  const percentile=(a,q)=>a.sort((a,b)=>a-b)[Math.floor(q*a.length)];
  console.log(id,{anchored,formerly,missing,drift,medianGap:[percentile(before,.5),percentile(after,.5)],
    p95Gap:percentile(after,.95),heavy,late,total,visible,meanLength:sum/total,peak,excess});
  assert(anchored>500&&missing===0&&drift<1e-4);
  assert(percentile(after,.95)<.01&&percentile(before,.5)>.05);
  assert(heavy>1000&&late>1000&&visible>100&&excess<1e-5);
}
