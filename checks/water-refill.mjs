// A co-deposited water pulse receives signed momentum once. Clear
// reference water that refills an anomaly carries zero perturbation.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';

const nz=49,N=112*nz,nx=26,n=nx*nz,dt=.05,dx=1.25,dz=.625,g=9.81,depth=1.85;
const water=new Float32Array(wasm.memory.buffer,wasm.water_ptr(),21*N);
const air=new Float32Array(wasm.memory.buffer,wasm.water_air_ptr(),3*N);
const k=12*nz+24,cell=4*k;
const results=[];

for(const bulk of [false,true])for(const rest of [0,.055,.75,1.85])for(const sign of [-1,1]){
  water.fill(0);air.fill(0);
  for(let j=0;j<n;j++){
    water[20*N+j]=rest;
    water[8*N+4*j]=-water[20*N+j];
  }
  const waterArrival=.0001,airArrival=.14*waterArrival,speed=4.5,turbulence=2.1;
  water[12*N+k]=waterArrival/dt;
  water[14*N+k]=sign*speed*water[12*N+k]/depth;
  water[15*N+k]=turbulence*water[12*N+k]/depth;
  air[N+k]=airArrival/dt;

  if(bulk)wasm.water_step_air(nx,0,dt,dx,dz,depth,g,0,true);
  else wasm.water_step(nx,0,dt,dx,dz,depth,g,0,true);
  const receivedDepth=dt*water[12*N+k],ref=water[20*N+k];
  const liquid=ref+water[16*N+cell];
  const retention=Math.min(1,liquid/receivedDepth);
  const momentum=liquid*water[16*N+cell+2];
  const tracer=liquid*water[16*N+cell+3];
  const predicted=dt*depth*water[14*N+k]*Math.exp(-.76*dt)*retention;
  const predictedTracer=dt*depth*water[15*N+k]*Math.exp(-.98*dt)*retention;

  assert(Math.abs(liquid-(ref+(receivedDepth-ref)*Math.exp(-.48*dt)))<2e-7);
  assert(Math.abs(momentum-predicted)<1e-8,`reference ${rest}: ${momentum} versus ${predicted}`);
  assert(Math.abs(tracer-predictedTracer)<1e-8);
  if(bulk)assert(Math.abs(air[2*N+k]-airArrival*Math.exp(-.9*dt)*retention)<1e-8);
  results.push({bulk,rest,sign,liquid,momentum,tracer});
}
console.log('Clear + mixed refill, signed controls',results.length);
