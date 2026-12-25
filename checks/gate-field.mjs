// Gate diffraction. Test the complete public sampler, including edges,
// flat conditions, current extremes, transverse motion and reentry.
import {gateSolve,gateSize} from '../gate-field.js';
import {spectrum,knot} from '../conditions.js';
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {seaSample,seaHeight,foilFlow,primarySwell,presets,seaGrid} from '../conditions.js';
import {wasm} from '../native.js';
const {abs,max}=Math;

const at=(x,z,t,w,d)=>{
 const v={x:0,y:0,z:0};
 foilFlow(x,z,t,w,d,v);return {u:-v.x,w:-v.y,v:-v.z};
};
let maxNorm=0,maxAccel=0,maxSlope=0,maxHeight=0,maxBed=0,maxDispersion=0,stations=0;
wasm.open_init();
const N=115*115;
const points=new Float32Array(wasm.memory.buffer,wasm.open_positions(),N*3);
for(const b of breaks.filter(b=>b.id==='crissy')){
 setBreak(b.index);
 for(const {weather:weather} of [...presets(b),...[-4,4].flatMap(current=>[4,15].map(period=>({weather:{wind:40,current,waves:4,angle:90,period}})))]){
  const w={...weather,gateField:true};
  const t0=seaSample(-2389,-1140,3.2,weather);
  const t1=seaSample(-2389,-1140,3.2,w);
  if(w.waves===0)assert.deepEqual(t1,t0);
  else {
   assert(Math.abs(t1.y-t0.y)+Math.abs(t1.v-t0.v)>.001);
   const q=gateSolve(spectrum(w)[5],w.current*knot,new Float32Array(gateSize));
   assert(q&&Math.abs(q.error)<1e-8&&q.exit>=0&&q.absorbed>=0&&q.broken>=0);
   console.log(w.current,w.waves,t1.y-t0.y,q.exit/q.enter,q.error,q.peak);
  }
  for(const x of [-6000,-5205.001,-5205,-4902,-3147,-2466,-2389,-1840,-900,-435.001,-435,-420,0])for(const z of [-2985,-1840,-1270,-1140,-395,0,585])for(const t of [1,13.4]){
   const vx=6.2,vz=-4.8,e=.0002,T=.00005;
   const s=seaSample(x,z,t,w,vx,vz),p=primarySwell(w,x,z);
   const X=seaHeight(x+e,z,t,w),X0=seaHeight(x-e,z,t,w);
   const Z=seaHeight(x,z+e,t,w),Z0=seaHeight(x,z-e,t,w);
   const Y=seaHeight(x,z,t+T,w),Y0=seaHeight(x,z,t-T,w);
   const ahead=seaSample(x+vx*T,z+vz*T,t+T,w),behind=seaSample(x-vx*T,z-vz*T,t-T,w);
   const deriv=q=>q.dt+q.dx*vx+q.dz*vz;
   maxAccel=max(maxAccel,abs((deriv(ahead)-deriv(behind))/(2*T)-s.bias));
   maxSlope=max(maxSlope,abs((Y-Y0)/(2*T)-s.dt),abs((X-X0)/(2*e)-s.dx),abs((Z-Z0)/(2*e)-s.dz));
   const f=at(x,z,t,w,0);
   maxNorm=max(maxNorm,abs(f.w-s.dt-s.u*s.dx-s.v*s.dz),abs(f.u-s.u),abs(f.v-s.v));
   const bed=at(x,z,t,w,p.column+s.y);
   const h=(x,z)=>primarySwell(w,x,z).column;
   maxBed=max(maxBed,abs(bed.w+(bed.u*(h(x+e,z)-h(x-e,z))+bed.v*(h(x,z+e)-h(x,z-e)))/(2*e)));
   const k=Math.hypot(p.kx,p.kz);
   maxDispersion=max(maxDispersion,abs(1-9.81*k*Math.tanh(k*p.depth)/p.omega**2));
   assert(p.column+s.y>0);stations++;
  }
  for(const t of [0,9]){
   seaGrid(-2389,-1140,t,w);
   maxHeight=max(maxHeight,abs(points[(N-1)*1.5+1]-seaHeight(-2389,-1140,t,w)));
  }
  assert.deepEqual(seaSample(-2389,-1140,3.2,weather),t0);
 }
}
console.log('Gate field', {stations,maxNorm,maxSlope,maxAccel,maxBed,maxHeight,maxDispersion});
assert(maxNorm<1e-11&&maxSlope<1e-6&&maxAccel<5e-5&&maxBed<1e-6&&maxHeight<5e-7&&maxDispersion<.005);
