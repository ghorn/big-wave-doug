// node checks/jet-history.mjs. These are properties of the reduced model,
// not measurements of a real wave. Uses the actual Wasm geometry and sources.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {section,jetTime,jetRun,jetPacket,jetSlope,jetInverse} from '../shape.js';
import {plunge,dx} from '../plunge.js';
import {makeFoam} from '../foam.js';
import {profile} from '../sea.js';
import {wasm} from '../native.js';
import {sprayState} from '../spray-state.js';
import {extraRows} from '../crest.js';

const {PI,abs,max,hypot}=Math;
const stride=wasm.sea_width(),last=122;
const grid=(ptr,size)=>new Float32Array(wasm.memory.buffer,ptr,size*stride*(last+1+extraRows));
const xyz=grid(wasm.sea_xyz(),3),jet=grid(wasm.sea_jet(),2),field=grid(wasm.sea_field(),4);
const cap=grid(wasm.sea_cap(),2),liquid=grid(wasm.sea_liquid(),2);
let shading=0,thinning=0;
let mass=0,momentum=0,geometry=0,age=0,velocity=0,stretch=0,inverse=0,labels=0,impact=0,mesh=0;
for(const site of breaks.filter(b=>!b.open&&!b.shoreward)){
  setBreak(site.index);
  const {prepare,region}=makeFoam();
  let p,count=0,volume=0;
  for(let k=0;k<=500;k++){
    const t=k*.05,wave=swell(t,0),later=swell(t+.1,0);
    const {frame:f,mesh:layers}=plunge(wave);
    // Sum contributions in a frame before grid drainage and diffusion.
    mass=max(mass,abs((p?.aloft||0)+f.incoming-f.returned-f.landing-f.aloft-f.out));
    momentum=max(momentum,abs((p?.airZ||0)+f.inputZ-f.gridZ-f.airZ-f.outZ));
    volume+=f.incoming*dx*.05;
    for(let i=0;i<f.sources.length;i++){
      const x=dx*(f.left+i),r=section(x,wave,false,true),e=r.edge-PI;
      const hit=f.sources[i];
      if(hit){
        assert(hit.rate>=0 && hit.release>(p?.landed[i+f.left-p.left]??-Infinity));
        assert.equal(f.landed[i],hit.release);
        impact++;
      }
      if(e<=.3)continue;
      const c=e*.7,a=jetPacket(r,c),z=jetRun(r,c);
      assert(a.speed>0&&a.stretch>0&&a.liquid>=0);
      assert(abs(a.liquid*max(1,hypot(a.vy,a.stretch))-a.flux)<1e-12);
      inverse=max(inverse,abs(jetInverse(r,z)-c));
      stretch=max(stretch,abs((jetRun(r,c+.00001)-jetRun(r,c-.00001))/.00002-jetSlope(r,c)));
      const q=section(x,later,false,true),next=(a.age+.1)/jetTime(q);
      if(q.edge-PI<=next)continue;
      const b=jetPacket(q,next);
      // The carrier can move. Its free sheet retains the same release
      // conditions at a fixed bank station, even as the crown evolves.
      velocity=max(velocity,abs(a.speed-b.speed),abs(b.vy-a.vy+.981),
        abs(jetRun(q,next)-z-.1*a.speed),abs(a.source-b.source));
      labels++;
    }
    p=f;
    if(k%40)continue;
    prepare(wave);sprayState(wave);
    wasm.sea_build(wave.t,wave.developed,0,region.meshPtr,region.offset,
      layers.a,layers.b,layers.leftA,layers.leftB,layers.nx,layers.f);
    for(let i=2;i<stride-2;i+=5){
      const r=section(xyz[3*i],wave);
      for(let j=last;j>0;j--){
        const key=j*stride+i,a=field[4*key];
        if(a<PI+.001)break;
        const v=profile(a,r,wave,{});
        geometry=max(geometry,abs(v.y-xyz[3*key+1]),abs(v.z-xyz[3*key+2]));
        age=max(age,abs(jet[2*key]-(a-PI)*jetTime(r)));
        assert(cap[2*key+1]>=0&&Number.isFinite(cap[2*key+1]));
        const p=jetPacket(r,a-PI),strain=max(0,1-p.speed/hypot(p.stretch,p.vy));
        shading=max(shading,abs(liquid[2*key]-p.speed));
        thinning=max(thinning,abs(liquid[2*key+1]-strain));
        count++;
      }
    }
  }
  console.log(site.id,{volume,count});
  assert(volume>0&&count>0);
  mesh+=count;
}
console.log({shading,thinning,mass,momentum,geometry,age,velocity,stretch,inverse,labels,impact,mesh});
assert(mass<1e-8&&momentum<1e-8);
assert(geometry<1e-4&&age<1e-5);
assert(velocity<1e-9&&stretch<1e-6&&inverse<1e-8&&labels>1000&&impact>500);
assert(shading<1e-4&&thinning<1e-5);
