// The five columns are a reduced near-dry stress witness. The
// imposed transport was overdrawing a 3.35 micrometre liquid film.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {breaks,setBreak} from '../breaks.js';
import {makePlunge,HZ,dx,dz} from '../plunge.js';
const N=112*49,nx=8,nz=49,M=nx*nz;
const w=new Float32Array(wasm.memory.buffer,wasm.water_ptr(),21*N);
const gas=new Float32Array(wasm.memory.buffer,wasm.water_air_ptr(),3*N);
const old=w.subarray(8*N),out=w.subarray(16*N),rest=w.subarray(20*N);
const mirrored=[];
for(const flow of [5,-5])for(const kind of [0,1]){
 w.fill(0);gas.fill(0);rest.fill(.20);
 const idx=3*nz+24;
 for(const [i,j,B,h,u,v,G] of [[-1,0,.654585,-.56623244,11.45,5.105,.01588],[0,-1,.2902628,-.2887141,4.575,1.794,.000379],[0,0,.0164053,-.01640195,9.39,1.254,.0000007],[0,1,.0191008,.009561,-.364,9.033,.000605],[1,0,.387011,-.3870105,-8.538,-2.539,.0000001]]){
  const k=idx+i*nz+j*Math.sign(flow);
  rest[k]=B;old[4*k]=h;old[4*k+1]=u;old[4*k+2]=v*Math.sign(flow);gas[k]=G;
 }
 const fn=kind?wasm.water_step_air:wasm.water_step;
 const dt=.0125;
 {
   fn(nx,0,dt,1.25,.625,1.85,9.81,flow,true);
   for(let k=0;k<M;k++)assert(rest[k]+out[4*k]>=0);
   if(flow>0)mirrored.push(rest[idx]+out[4*idx]);
   else assert(Math.abs(rest[idx]+out[4*idx]-mirrored[kind])<1e-7);
 }
}
// Same pressure on either side of a density contact. HLLC must not
// diffuse the dense-water jump into an impulse. Sample before venting
// and diffusion can produce a pressure gradient on the following step.
w.fill(0);gas.fill(0);rest.fill(1);
const k0=4*nz+24;
const clear=.9;
for(let k=0;k<M;k++){
  const scale=(k%nz)<24?1:1.21;
  const water=clear/Math.sqrt(scale);
  old[4*k]=water-1;
  gas[k]=(scale-1)*water;
}
wasm.water_step_air(nx,0,.005,dx,dz,1.85,9.81,0,true);
for(const i of [k0-1,k0]){
  assert(Math.abs(out[4*i+2])<1e-7);
  const fade=1-.005*11*(1-(.6**2)*(3-2*.6));
  assert(Math.abs(out[4*i]-old[4*i]*fade*Math.exp(-.005*.48))<1e-7);
}

for(const id of ['teahupoo','wedge','jaws']){
  setBreak(breaks.find(site=>site.id===id).index);
  const mixed=makePlunge(false,1,false,1/HZ,true);
  const control=makePlunge(false,1,false,1/HZ,true,0);
  let diff=0,ratio=0,residual=0,peak=0,t=0;
  for(let tick=0;tick<330;tick++){
    const time=(tick+.01)/HZ,{frame}=mixed.at(time),zero=control.at(time).frame;
    const {mixed:m,grid}=frame;
    if(!m.audit)continue;
    const {budget:a,gasPower,mixingPower}=m.audit;
    assert(gasPower<=.10000001*mixingPower);
    const net=a[0]+a[1]+a[2]-a[3]-a[4]-a[5]-a[7];
    residual=Math.max(residual,Math.abs(net-a[6])*dx*dz);
    if(a[6]>peak){peak=a[6];t=time}
    for(let k=0;k<m.gas.length;k++){
      const G=m.gas[k],L=m.liquid[k];
      assert(G>=0&&L>=0&&zero.mixed.gas[k]===0);
      ratio=Math.max(ratio,G>0?G/(L+G):0);
      diff=Math.max(diff,Math.abs(grid[k*4]-zero.grid[k*4]));
    }
  }
  assert(peak>0&&ratio<=.230001&&residual<1e-5&&diff>0);
  const back=mixed.at(t),fresh=makePlunge(false,1,false,1/HZ,true).at(t);
  assert.deepEqual(back.frame.grid,fresh.frame.grid);
  assert.deepEqual(back.frame.mixed.gas,fresh.frame.mixed.gas);
  console.log(id,{peakGasM3:peak*dx*dz,ratio,residual,diff});
}
