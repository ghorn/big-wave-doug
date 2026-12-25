// A single deep sinusoid split between two coherent terms must keep
// its original Stokes harmonic. Two opposite trains must cancel on
// destructive interference. Test both limits in the actual Wasm sampler.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {ray,sumBand,count,stride,wavenumber} from '../shoaling.js';

const h=113,omega=2*Math.PI/5,k=wavenumber(omega,h);
const profile={step:36,start:-128*36,depth:()=>h,max:h,alongX:true};
const terms=new Float64Array(wasm.memory.buffer,wasm.open_spectrum(),9*8);
const rays=new Float64Array(wasm.memory.buffer,wasm.open_rays(),9*count*stride);
function train(a,phase){
  const c={kx:k,kz:0,omega,a,phase,w:omega,x:1,z:0};
  return {...c,table:ray(c,profile,0)};
}
function stage(a,b){
  const entries=[a,b,...Array.from({length:4},()=>train(0,0))];
  for(const [i,j] of [[0,1],[0,2],[1,2]])entries.push(sumBand(entries[i],entries[j],profile.step));
  entries.forEach((c,i)=>{
    terms.set([c.a,c.kx,c.kz,c.x,c.z,c.omega,c.w,c.phase],8*i);
    rays.set(c.table,stride*count*i);
  });
  wasm.open_weather(1,true,profile.start,profile.step,0);
  return Array.from({length:128},(_,i)=>wasm.open_height(i-64,12000,i*.027));
}
const one=stage(train(.8,0),train(0,0));
const split=stage(train(.3,0),train(.5,0));
const opposed=stage(train(.4,0),train(.4,Math.PI));
const error=Math.max(...one.map((q,i)=>Math.abs(split[i]-q)));
const cancelled=Math.max(...opposed.map(Math.abs));
console.log('Crissy deep co-propagating sum bands',{error,cancelled});
assert(error<1e-11&&cancelled<1e-11);
