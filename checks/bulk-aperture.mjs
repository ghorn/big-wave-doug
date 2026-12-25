// A pressure-matched gas contact at a sill has zero initial material
// flux. Only mixture diffusion can transfer gas between these cells.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';

const nz=49,cells=112*nz,nx=26;
const water=new Float32Array(wasm.memory.buffer,wasm.water_ptr(),21*cells);
const air=new Float32Array(wasm.memory.buffer,wasm.water_air_ptr(),3*cells);
const budget=new Float64Array(wasm.memory.buffer,wasm.water_air_budget(),8);
const layer=water.subarray(20*cells),old=water.subarray(8*cells),next=water.subarray(16*cells);
const gasOld=air.subarray(0,cells),gasNext=air.subarray(2*cells);
const dt=.05,dx=1.25,dz=.625,deep=.55,shallow=.2,fraction=.79,g=9.81;
const rise=deep-shallow,wetAboveSill=.06;
const close=(actual,expected,tol)=>assert(Math.abs(actual-expected)<tol,`${actual} differs from ${expected}`);
const results=[];

for(const axis of ['x','z'])for(const sign of [-1,1])for(const wet of [true,false]){
  water.fill(0);air.fill(0);
  const at=(i,j)=>i*nz+j;
  const middle=axis==='x'?12:24;
  const deepH=wet?rise+wetAboveSill:.24;
  const clearH=wet?Math.sqrt(fraction)*wetAboveSill:0;
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
    const pos=axis==='x'?i:j,donor=sign*(pos-middle-(sign<0?1:0))<=0;
    const k=at(i,j),rest=donor?deep:shallow;
    layer[k]=rest;
    old[4*k]=(donor?fraction*deepH:clearH)-rest;
    if(donor&&i>0&&i<nx-1&&j>0&&j<nz-1)gasOld[k]=(1-fraction)*deepH;
  }
  const donor=axis==='x'?at(middle+(sign<0?1:0),24):at(12,middle+(sign<0?1:0));
  const stride=axis==='x'?nz:1,receiver=donor+sign*stride;
  const h=layer[donor]+old[4*donor],G=gasOld[donor],r=G/h;
  const cut=layer[donor]-layer[receiver];
  const rightH=layer[receiver]+old[4*receiver];
  const mixedAperture=Math.max(0,Math.min(h-cut/(1+r),rightH));
  assert(h-cut<0);
  const spacing=axis==='x'?dx:dz;
  const decayedTransfer=(dt/spacing)*(.12/spacing)*mixedAperture*r*Math.exp(-.9*dt);
  wasm.water_step_air(nx,0,dt,dx,dz,1.85,g,0,true);
  close(gasNext[receiver],decayedTransfer,1e-8);
  close(gasNext[donor],G*Math.exp(-.9*dt)-decayedTransfer,1e-8);
  close(next[4*donor+(axis==='x'?1:2)],0,1e-7);
  close(next[4*receiver+(axis==='x'?1:2)],0,1e-7);
  const volumeResidual=dx*dz*(budget[0]+budget[1]+budget[2]-budget[3]-budget[4]-budget[5]-budget[6]-budget[7]);
  close(volumeResidual,0,4e-6);
  results.push({axis,sign,wet,mixedAperture,receivingGasDepth:gasNext[receiver],volumeResidual});
}
console.log('Bulk gas aperture',results);
