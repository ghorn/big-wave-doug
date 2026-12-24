// Local vortex particles on the unrolled wave. d is metres ahead of
// the breaking point, y is distance up and around the section (7 m/rad).
// The large wave is prescribed. Only the small eddies interact here.
import {wasm,begin,end} from './native.js';
export const HZ=20, ARC=7, PEEL=11.6;
export const current=wasm.current;
const output=new Float32Array(wasm.memory.buffer,wasm.eddy_ptr(0),2048*8);
const sample=new Float32Array(wasm.memory.buffer,wasm.eddy_ptr(1),output.length);
const drift=new Float64Array(wasm.memory.buffer,wasm.eddy_ptr(2),2);

// Cache the deterministic flow, never a rider trajectory. Interpolate
// positions before sampling, so turbulence is independent of render FPS.
// A long-running title screen keeps only the most recent 90 seconds.
let snapshot,first=0;
const history=[];
export function particles(time){
  const u=Math.max(0,time)*HZ,k=Math.floor(u);
  if(k<first){
    first=0;history.length=0;
  }
  while(k>=first+history.length){
    const start=begin(),n=wasm.eddy_step(first+history.length);
    history.push(output.slice(0,n*8));
    end('water.vortices',start);
    if(history.length>90*HZ){history.shift();first++}
  }
  return {a:history[k-first],f:u-k};
}

function load(a){
  if(snapshot!==a){sample.set(a);snapshot=a}
}
export function nearby(time,center,half){
  const {a,f}=particles(time);
  load(a);
  return wasm.eddy_near(a.length/8,f,center,half);
}
export function disturbance(time,d,angle,length,developed){
  if(!developed||d< -36||d>32||angle*ARC< -14)return {u:0,v:0};
  const {a,f}=particles(time);
  load(a);
  wasm.eddy_drift(a.length/8,f,d,angle*ARC,length,developed);
  return {u:drift[0],v:drift[1]};
}
