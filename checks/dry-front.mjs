// A dry cell has no velocity or advected energy. Challenge both a
// suddenly exposed shelf and the underflow tail of a moving jet.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {dx,dz,depth,HZ} from '../plunge.js';
const nx=24,nz=49,N=112*nz,n=nx*nz;
const b=new Float32Array(wasm.memory.buffer,wasm.water_ptr(),21*N);
function run({flip=false,stale=false,tail=false,orphan=false,jet=false}={}){
  b.fill(0);
  const state=b.subarray(8*N,8*N+4*n),next=b.subarray(16*N,16*N+4*n);
  const bed=b.subarray(20*N);
  const low=2**-149; // least positive f32
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
    const k=i*nz+j,x=flip?nx-1-i:i;
    if(tail){
      bed[k]=low;
      // A physical discharge rounding to zero while its product
      // with velocity rounds to a nonzero f32 carries no water.
      if(orphan&&x===12&&j===24){
        b[12*N+k]=.4*low;
        b[14*N+k]=-.4*low*12/depth;
        assert.equal(b[12*N+k],0);assert(b[14*N+k]<0);
      }
    }else if(jet){
      bed[k]=x<8?.25:j>=24?0:.005;
      const q=2*Math.exp(-.5*(((x-8)/1.2)**2+((j-24)/1.5)**2));
      b[12*N+k]=q;b[13*N+k]=6*q;
      b[14*N+k]=-12*q/depth;b[15*N+k]=10*q/depth;
    }else if(j<24){
      bed[k]=.5;state[k*4]=.08*Math.exp(-((j-23)**2));
    }else if(stale&&x>=8&&x<16&&j<30){
      state.set([7,-17,9],k*4+1);
    }
  }
  const count=jet?30:1,poses=[];
  let min=Infinity,dry=0,peak=0;
  for(let t=0;t<count;t++){
    if(t===2)b.fill(0,12*N,16*N);
    wasm.water_step(nx,0,1/HZ,dx,dz,depth,9.81,2.7,true);
    for(let k=0;k<n;k++){
      const h=bed[k]+next[k*4],u=next[k*4+1],w=next[k*4+2],e=next[k*4+3];
      assert(h>=0&&e>=0&&Number.isFinite(h+u+w+e));
      min=Math.min(min,h);peak=Math.max(peak,Math.hypot(u,w));
      if(!h){
        assert(u===0&&w===0&&e===0,'motion exported without water');
        dry++;
      }
    }
    // Guard the *test* before feeding an invalid state to the next
    // adaptive step. There is no corresponding bound in the solver.
    assert(peak<100,'unbounded test velocity');
    poses.push(next.slice());
    state.set(next);
  }
  return {poses,peak,dry,min};
}
const a=run(),clean=run({stale:true});
assert(a.dry>0);assert.deepEqual(a.poses,clean.poses);
const film=run({tail:true}),residue=run({tail:true,orphan:true});
assert.deepEqual(film.poses,residue.poses);
const jet=run({jet:true}),mirror=run({jet:true,flip:true});
for(let t=0;t<jet.poses.length;t++){
  for(let i=0;i<nx;i++)for(let j=0;j<nz*4;j++){
    const v=jet.poses[t][i*nz*4+j],w=mirror.poses[t][(nx-1-i)*nz*4+j];
    assert(v===(j%4===1?-w:w));
  }
}
assert(jet.dry>0&&jet.min===0&&jet.peak>1);
console.log({dry:jet.dry,min:jet.min,peak:jet.peak,mirrorTicks:jet.poses.length});
