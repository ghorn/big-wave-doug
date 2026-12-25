import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {equipment} from '../equipment.js';
import {Vector3} from '../vendor/three.module.min.js';

const ease=x=>{const y=Math.max(0,Math.min(1,x));return y*y*(3-2*y)};
for(const tip of [-.20,-.010,.020,.055,.30])for(const speed of [0,.8,2,7]){
  const goal=ease((.055-tip)/.12)*ease(speed/3);
  for(const air of [0,.02,.4,.95,1]){
    const rate=goal>air?13:3.5;
    assert.ok(Math.abs(wasm.foil_air_rate(tip,speed,air)-rate*(goal-air))<1e-13);
    assert.equal(wasm.foil_air_step(tip,speed,air,0),air);
    for(const dt of [1/1440,1/360,.25,16]){
      const x=wasm.foil_air_step(tip,speed,air,dt);
      const error=x-(goal+(air-goal)*Math.exp(-rate*dt));
      assert.ok(Math.abs(error)<1e-14);
      assert.ok(x>=Math.min(air,goal)-1e-15&&x<=Math.max(air,goal)+1e-15);
      const mid=wasm.foil_air_step(tip,speed,air,.5*dt);
      assert.ok(Math.abs(x-wasm.foil_air_step(tip,speed,mid,.5*dt))<1e-14);
    }
  }
}
function wave(t){return .045+.110*Math.sin(2*Math.PI*t/1.25)}
function integrate(hz,predict){
  const dt=1/hz,speed=7;
  let a=0,load=0;
  for(let i=0;i<5*hz;i++){
    const t=i*dt,mid=wave(t+.5*dt);
    const sample=predict?wasm.foil_air_step(wave(t),speed,a,.5*dt):a;
    load+=(1-.68*sample)*dt;
    a=wasm.foil_air_step(mid,speed,a,dt);
  }
  return load;
}
const reference=integrate(23040,true),coarse=Math.abs(integrate(360,true)-reference),
  fine=Math.abs(integrate(720,true)-reference),lag=Math.abs(integrate(360,false)-reference);
assert.ok(fine<.35*coarse&&coarse<.1*lag&&coarse<1e-4);

// At the same force sample, the predicted air state reaches front pressure
// and leaves the mast evaluation identical. The test uses a fixed plane.
const V=(...x)=>new Vector3(...x);
const frame={n:V(0,1,0),line:V(1,0,0),up:V(0,0,-1)};
const state={open:true,foil:true,stand:1,edge:.05,foam:0,trim:0,
  ventilation:.2,foilAttitude:.06,inspectFluidBudget:true};
const q={turn:0,angular:0};
const probe=(q)=>equipment(state,q,{water:V(),contact:1},frame,V(),V(7,0,-.25),.72);
const before=probe(q),midAir=wasm.foil_air_step(before.foilAir.tip,before.foilAir.forward,state.ventilation,1/720);
const after=probe({...q,foilAir:midAir});
const ratio=(1-.68*midAir)/(1-.68*state.ventilation);
assert.notEqual(midAir,state.ventilation);
assert.deepEqual(before.waterBudget[0],after.waterBudget[0]);
for(const [i,x] of before.waterBudget[1].force.entries())
  assert.ok(Math.abs(after.waterBudget[1].force[i]-x*ratio)<1e-11);
assert.equal(state.ventilation,.2);
console.log({coarse,fine,lag,midAir});
