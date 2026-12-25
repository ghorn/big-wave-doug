// Isolated linear theory controls, moving-surface consistency and a
// representative bound-harmonic test. Run with node checks/open-depth.mjs.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {seaSample,seaHeight,foilFlow,primarySwell,presets,seaGrid} from '../conditions.js';
import {wasm} from '../native.js';
import {wavenumber,ray,stride,count} from '../shoaling.js';
import {beds} from '../bathymetry.js';
const {PI,abs,max}=Math;
const near=(x,y,e=1e-9)=>assert(abs(x-y)<e,`${x} differs from ${y} by ${abs(x-y)}`);
const at=(x,z,t,w,d)=>{
 const v={x:0,y:0,z:0};
 foilFlow(x,z,t,w,d,v);return {u:-v.x,w:-v.y,v:-v.z};
};
let maxNorm=0,maxAccel=0,maxSlope=0,maxHeight=0,maxBed=0,maxDispersion=0,stations=0;
wasm.open_init();
const N=115*115;
const points=new Float32Array(wasm.memory.buffer,wasm.open_positions(),N*3);
for(const b of breaks.filter(b=>b.open)){
 setBreak(b.index);
 for(const {weather:w} of [...presets(b),...[-4,4].flatMap(current=>[4,15].map(period=>({weather:{wind:40,current,waves:4,angle:90,period}})))]){
  for(const x of [-6000,-2466,-456,0,6000])for(const z of [-100,0,35,51,72,102])for(const t of [1,13.4]){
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
   seaGrid(-2070,31,t,w);
   maxHeight=max(maxHeight,abs(points[(N-1)*1.5+1]-seaHeight(-2070,31,t,w)));
  }
 }
}
console.log('Open water', {stations,maxNorm,maxSlope,maxAccel,maxBed,maxHeight,maxDispersion});
assert(maxNorm<1e-11&&maxSlope<1e-6&&maxAccel<5e-5&&maxBed<1e-6&&maxHeight<5e-7&&maxDispersion<.005);
assert(beds.crissy.profile(-2466,-1270)>111);
// Constant depth, no current. Isolate one train in the Rust stage after the
// public API tests above. Small amplitudes approach the exact Airy factors.
const terms=new Float64Array(wasm.memory.buffer,wasm.open_spectrum(),6*8);
const rays=new Float64Array(wasm.memory.buffer,wasm.open_rays(),6*count*stride);
const result=new Float64Array(wasm.memory.buffer,wasm.open_result(),12);
for(const [P,h,lambda] of [[5,13,37.99],[11.65,13,123.08],[11.65,60,202],[4,5,22.20],[8,8.5,66.52]]){
 const omega=2*PI/P,k=wavenumber(omega,h),a=1e-7;
 near(2*PI/k,lambda,.011);
 const b=Math.tanh(k*h),z=.6;
 const step=1,start=-128;
 const c={kx:k,kz:0,omega,a};
 const table=ray(c,{step,start,depth:()=>h,max:h,alongX:false},0);
 for(let i=0;i<5;i++){
  terms.set([i?0:a,k,0,1,0,omega,omega,0],8*i);
  rays.set(i?ray({...c,a:0},{step,start,depth:()=>h,max:h,alongX:false},0):table,i*count*stride);
 }
 wasm.open_weather(1,false,start,step,0);
 wasm.open_flow(0,0,0,z,0);
 const horizontal=result[8]/(a*omega),R=Math.cosh(k*(h-z))/Math.sinh(k*h);
 near(horizontal,R,1e-6);
 wasm.open_flow(PI*.5/k,0,0,z,0);
 near(result[9]/(a*omega),Math.sinh(k*(h-z))/Math.sinh(k*h),1e-6);
 console.log('Airy',P,h,'lambda',2*PI/k,'horizontal relative to deep water',horizontal/Math.exp(-z*omega*omega/9.81));
}
// Second-order surface crest and trough on a moderately deep, flat bed.
const P=5,h=13,k=wavenumber(2*PI/P,h),A=.4,b=Math.tanh(k*h);
const B=k*A*A*(3-b*b)/(4*b*b*b);
const r=ray({kx:k,kz:0,omega:2*PI/P,a:A},{step:1,start:-128,depth:()=>h,max:h,alongX:false},0);
near(r[1],A);near(r[2],B);
