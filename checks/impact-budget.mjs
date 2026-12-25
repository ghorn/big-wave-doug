// Run with node checks/impact-budget.mjs. Each substep is checked against
// an independent finite-volume budget for the displacement about the carrier.
// The prescribed base wave is external. This is not an ocean mass ledger.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {swell} from '../swell.js';
import {breaks,setBreak} from '../breaks.js';
import {dx,dz,HZ,depth,makePlunge} from '../plunge.js';
const nz=49,N=112*nz,dt=1/HZ,g=9.81,area=dx*dz;
const buf=new Float32Array(wasm.memory.buffer,wasm.water_ptr(),21*N);
const bed=buf.subarray(20*N),src=buf.subarray(12*N,13*N);
const old=buf.subarray(8*N,12*N),out=buf.subarray(16*N,20*N);
const {abs,max,min,sqrt,exp}=Math;
function ramp(t){return t>=1?1:t*t*(3-2*t)}
// Signed HLL flux through the outside faces, using wave speed bounds
// directly, independently of the solver's left and right mass weights.
function boundary(a,k,l,axis,f){
  const base=min(bed[k],bed[l]);
  const h=max(0,base+a[4*k]),r=max(0,base+a[4*l]);
  if(!h&&!r)return 0;
  if(h+r<base)f*=f>0?h/(base-r):r/(base-h);
  const u=(h?a[4*k+axis]:0)-f,v=(r?a[4*l+axis]:0)-f;
  const sl=min(0,u-sqrt(g*h),v-sqrt(g*r)),sr=max(0,u+sqrt(g*h),v+sqrt(g*r));
  return (sr*h*u-sl*r*v+sl*sr*(r-h))/(sr-sl)+f*base;
}
function audit(nx,flow){
  const n=nx*nz,stats={cells:0,steps:0,maxCfl:0,minDepth:Infinity,peak:0,
    input:0,boundary:0,sponge:0,drain:0,shift:0,remap:0,residual:0,maxError:0};
  const state=new Float32Array(4*n),post=new Float32Array(4*n);
  function check(before,after,d){
    let source=0,volume=0,loss=0,sponge=0,remap=0,flux=0,cx=0,cz=0,scale=0;
    for(let i=1;i<nx-1;i++){
      const start=i*nz,edge=ramp(min(i,nx-1-i)/5);
      flux+=dx*(boundary(before,start,start+1,2,flow)-boundary(before,start+nz-2,start+nz-1,2,flow));
      for(let j=1;j<nz-1;j++){
        const k=start+j,p=4*k;
        const prev=before[p],eta=after[p],z=bed[k];
        const fade=1-11*d*(1-edge*ramp(min(j,nz-1-j)/6));
        const raw=eta*exp(.48*d)/fade;
        const h=z+raw,c=sqrt(g*max(0,z+prev));
        cx=max(cx,abs(before[p+1])+c);
        cz=max(cz,abs(before[p+2]-flow)+c);
        stats.minDepth=min(stats.minDepth,z+eta,h);
        stats.peak=max(stats.peak,Math.hypot(after[p+1],after[p+2]));
        if(!Number.isFinite(after[p+3])||z+eta<0||h< -2e-7*max(z,abs(eta)))throw Error('Invalid cell '+k+' '+h);
        source+=src[k]*d;
        remap+=max(0,-(z+prev));
        volume+=eta-prev;
        scale+=abs(raw);
        loss+=raw*(1-exp(-.48*d));
        sponge+=raw*exp(-.48*d)*(1-fade);
      }
    }
    for(let j=1;j<nz-1;j++)flux+=dz*(boundary(before,j,j+nz,1,0)-boundary(before,n-2*nz+j,n-nz+j,1,0));
    const err=(volume+loss+sponge-source-remap)*area-d*flux;
    // Binary32 storage rounds each exported anomaly. Account for relative
    // error in those values plus cancellation in the double precision sums.
    assert(abs(err)<area*(1.3e-7*scale+1e-9), 'volume mismatch '+err);
    stats.maxError=max(stats.maxError,abs(err));stats.residual+=err;
    stats.maxCfl=max(stats.maxCfl,d*(cx/dx+cz/dz));stats.steps++;stats.cells+=(nx-2)*(nz-2);
    stats.input+=source*area;stats.boundary+=d*flux;stats.sponge+=sponge*area;
    stats.drain+=loss*area;stats.remap+=remap*area;
  }
  return {stats,step(prev,shift=0){
    // The moving window discards complete columns at its trailing edge.
    state.fill(0);
    for(let i=1;i<nx-1;i++){
      const j=i-shift;
      if(j>0&&j<nx-1)state.set(prev.subarray(4*i*nz,4*(i+1)*nz),4*j*nz);
      else for(let p=i*nz;p<(i+1)*nz;p++)stats.shift-=area*prev[4*p];
    }
    // Replay each deposit, not just the old velocity. Gravity-wave
    // speed is largest at full injected depth. Compare the material
    // speeds before and after the source-only momentum balance.
    const P=buf.subarray(13*N,14*N),D=buf.subarray(14*N,15*N);
    let cx=0,cz=0;
    for(let k=0;k<n;k++){
      const h=max(0,bed[k]+state[4*k]),u=h?state[4*k+1]:0,w=h?state[4*k+2]:0;
      const active=k>=nz&&k<n-nz&&k%nz>0&&k%nz<nz-1;
      const added=active?src[k]*dt:0,total=h+added,c=sqrt(g*total);
      let vx=u,vz=w;
      if(active&&total>0){
        const du=dt*(P[k-nz]-P[k+nz])/(2*dx),dw=dt*(P[k-1]-P[k+1])/(2*dz);
        vx=(u+du)*h/total;
        vz=((w+dw)*h+(added?D[k]*dt*depth:0))/total;
      }
      cx=max(cx,c+max(abs(u),abs(vx)));
      cz=max(cz,c+max(abs(w-flow),abs(vz-flow)));
    }
    const m=max(1,Math.ceil(dt*(cx/dx+cz/dz)/.81));
    // Wasm retains the final two substeps. For longer sequences replay
    // each substep and require agreement with the original final field.
    if(m===1)check(state,out,dt);
    else if(m===2){check(state,old,dt/2);check(old,out,dt/2)}
    else{
      post.set(out.subarray(0,4*n));
      for(let i=0;i<m;i++){
        old.set(state);
        wasm.water_step(nx,0,dt/m,dx,dz,depth,g,flow,true);
        check(state,out,dt/m);state.set(out.subarray(0,4*n));
      }
      assert.deepEqual(post,state);
    }
  }};
}
let runs=0,peak=0,minDepth=Infinity,maxError=0;
for(const sill of [0,.7])for(const low of [.05,.005,.001,0])for(const flow of [0,2.7,-2.7]){
  const nx=36,n=nx*nz,{stats,step}=audit(nx,flow),state=new Float32Array(4*n);
  buf.fill(0);
  for(let k=0;k<n;k++){
    const i=Math.floor(k/nz),j=k%nz;
    const rest=low+(sill?(j>24?sill:0):.7*max(0,(j-18)/30)**2);
    bed[k]=rest;
    if(j>24&&j<31&&i>=12&&i<26){state[4*k]=-.45*rest;state[4*k+2]=-.42}
    if(abs(j-29)<2&&abs(i-16)<4)src[k]=.16;
  }
  for(let t=0;t<160;t++){
    if(t===10)src.fill(0);
    old.set(state);
    wasm.water_step(nx,0,dt,dx,dz,depth,g,flow,true);
    step(state);state.set(out.subarray(0,4*n));
  }
  assert(stats.minDepth>=-1e-9&&stats.peak<sqrt(2*g*.75)&&stats.remap===0);
  assert(abs(stats.input-1.3125)<1e-6);
  runs++;peak=max(peak,stats.peak);minDepth=min(minDepth,stats.minDepth);maxError=max(maxError,stats.maxError);
  console.log('tank',sill,low,flow,JSON.stringify(stats));
}
console.log({runs,peak,minDepth,maxError});
// A receding carrier can leave the former trough below the new bed.
// Keep the remap visible in the budget, separate from transported water.
{
  const nx=16,{stats,step}=audit(nx,0);
  buf.fill(0);bed.fill(.005);
  const state=new Float32Array(nx*nz*4);
  state[4*(8*nz+20)]=-.012;
  old.set(state);
  wasm.water_step(nx,0,dt,dx,dz,depth,g,0,true);step(state);
  assert(abs(stats.remap-.007*area)<1e-9&&stats.minDepth>=0);
  console.log('receding',JSON.stringify(stats));
}
if(process.argv.includes('--breaks')){
  for(const b of breaks.filter(b=>!b.open&&!b.shoreward)){
    setBreak(b.index);
    const nx=b.id==='wedge'?112:64;
    const model=makePlunge(),{stats,step}=audit(nx,2.7);
    // at() integrates one frame ahead. Capture the exact native input
    // arrays before the next integration overwrites them.
    for(let i=0;i<620;i++){
      const prev=model.at((i+.25)*dt).frame;
      // Frame history preserves the old left edge. Reconstruct the next
      // one from the same label, without stepping the solver again.
      const wave=swell((i+1)*dt,0);
      const left=Math.floor((wave.travel-wave.pocket-45)/dx);
      if(wave.developed>=.48)step(prev.grid,left-prev.left);
    }
    // Account for horizontal re-indexing and the entire 31 s run
    // independently of summing the individual substep discrepancies.
    let final=0;
    for(let k=0;k<nx*nz;k++)final+=area*out[4*k];
    const net=stats.input+stats.remap+stats.shift+stats.boundary-stats.drain-stats.sponge;
    assert(abs(final-net-stats.residual)<1e-8);
    console.log('break',b.id,JSON.stringify({...stats,final}));
    assert(stats.input>0&&stats.minDepth>0&&stats.remap===0);
  }
}
