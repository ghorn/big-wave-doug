// Synthetic tank. Test actual fluxes against a sloping bed with no jet,
// then a one-step disturbance far from the damping sponge.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
const nx=64,nz=49,N=112*nz,n=nx*nz,dx=1.25,dz=.625,dt=.01,g=9.81;
const buf=new Float32Array(wasm.memory.buffer,wasm.water_ptr(),21*N);
const layer=buf.subarray(20*N,20*N+n),old=buf.subarray(8*N,8*N+4*n),grid=buf.subarray(16*N,16*N+4*n);
const mid=(nx/2)*nz+24;
const step=(v,bed=true)=>wasm.water_step(nx,0,dt,dx,dz,1.85,g,v,bed);
const reset=()=>{buf.fill(0);for(let i=0;i<n;i++)layer[i]=1.17+.5*Math.sin(i*.4)+.07*Math.sin(i*1.05)};
let resting=0,volume=0;
for(const flow of [0,2.7,-2.7]){
  reset();
  for(let j=0;j<100;j++){
    step(flow);
    for(const x of grid)resting=Math.max(resting,Math.abs(x));
    old.set(grid);
  }
  reset();
  for(let i=-7;i<=7;i++)for(let j=-7;j<=7;j++)old[4*(mid+i*nz+j)]=.08*Math.cos(.6*i+.85*j);
  const sum=arr=>arr.reduce((total,v,k)=>k%4?total:total+v,0);
  step(flow);
  volume=Math.max(volume,Math.abs(sum(grid)*Math.exp(.48*dt)-sum(old))*dx*dz);
}
assert(resting<1e-10&&volume<2e-7);
function pulse(depth){
  reset();layer.fill(depth);
  old[4*mid]=.001;
  step(0);
  // The HLL symmetric-state bound is sqrt(g*h_max). Recover it from
  // volume exchanged with the single dry-of-perturbation neighbour.
  const c=2*dz*grid[4*(mid+1)]*Math.exp(.48*dt)/(dt*old[4*mid]);
  assert(Math.abs(c-Math.sqrt(g*(depth+.001)))<1e-5);
  return c;
}
console.log({resting,volume,shallow:pulse(.75),deep:pulse(1.85)});
