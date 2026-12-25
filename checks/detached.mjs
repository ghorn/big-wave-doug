// Emergent release and re-entry. Keep separate from the grid budgets:
// the prescribed incident carrier is external to both control volumes.
import assert from 'node:assert/strict';
import {land} from '../detached.js';
import {makePlunge,dx,HZ} from '../plunge.js';
import {swell} from '../swell.js';
import {breaks,setBreak} from '../breaks.js';
import {section,jetTime} from '../shape.js';
import {wasm} from '../native.js';
import {sprayState} from '../spray-state.js';
const dt=1/HZ,{PI,abs,max}=Math;
const eq=(x,y,e=1e-10)=>assert(abs(x-y)<e,x+' vs '+y);
// Represent a segment by its center, half range and linear velocity.
// Remove a wet interval, checking the first two velocity moments.
for(const dir of [-1,1])for(const frac of [.01,.33,.5,.92,1]){
  const p={label:6,length:.05,rate:3,v:-2,w:4,dv:.4,dw:-.9,y:0,z:0,dy:0,dz:1};
  let added=0;
  const kinetic=p=>.5*p.rate*(p.v*p.v+p.w*p.w+(p.dv*p.dv+p.dw*p.dw)/3);
  const e0=kinetic(p);
  land(p,0,z=>dir*z+2*frac-1,(z,q,v,w,e)=>{
    eq(z,dir*(1-frac)); eq(q,3*frac);added++;
    eq(v,2-.4*z);eq(w,4-.9*z);eq(e,.5*q*(v*v+(.4**2+.9**2)*frac**2/3));
  });
  eq(added,1);eq(p.rate,3*(1-frac));
  const z=dir*(1-frac);
  eq(p.w*p.rate+3*frac*(4-.9*z),12);
  const loss=1.5*frac*((2-.4*z)**2+(.4**2+.9**2)*frac**2/3);
  eq(kinetic(p)+loss+1.5*frac*(4-.9*z)**2,e0);
  if(frac<1){eq(p.z,-frac*dir);eq(p.length,.05*(1-frac));eq(p.label,6+.025*frac*dir)}
}
const W=wasm.sea_width(),buf=wasm.memory.buffer;
const xs=new Float32Array(buf,wasm.sea_xyz(),3*W);
const tip=new Float32Array(buf,wasm.sea_field()+4*4*W*122,4*W);
const metrics={count:0,cut:0,native:0,stations:0,maxError:0,peakInstances:0,contacts:0};
for(const id of ['jaws','wedge','swamis']){
  setBreak(breaks.find(s=>s.id===id).index);
  const at=makePlunge(false,1,true).at;
  let previous,loose=0,landed=0,air=0,escape=0,largest=0;
  for(let k=0;k<=16*HZ;k++){
    const t=k*dt,water=at(t),a=water.frame;
    const residual=(x)=>{metrics.maxError=max(metrics.maxError,abs(x));eq(x,0,1e-8)};
    if(previous){
      residual(previous.inFlight+a.released-a.recycled-a.lost-a.inFlight);
      residual(previous.aloft+a.incoming-a.out-a.landing-a.returned-a.aloft);
      residual(previous.airZ+a.inputZ-a.gridZ-a.outZ-a.airZ);
    }
    previous=a;
    loose+=a.released;landed+=a.recycled;escape+=a.lost;air=a.inFlight;
    let v=0;
    for(let j=0;j<a.veil.length;j+=7){
      const amount=a.veil[j+3];
      assert(amount>0);
      v+=amount;
    }
    eq(v,a.inFlight*dx*dt,1e-8);
    if(a.veil.length&&k%4===0){
      const [x,y,z]=a.veil;
      const r=section(x,swell(t,0),true),m={};
      assert(water.intercept(x,z-r.rz-r.shift,y-.3,.6,m)>0);
      assert(Number.isFinite(m.v+m.w));
      metrics.contacts++;
    }
    metrics.peakInstances=max(metrics.peakInstances,(a.veil.length+water.veilB.length)/7);
    if(!a.veil.length)continue;
    for(let i=1;i<a.retired.length-1;i++){
      const r=section((i+a.left)*dx,swell(t,0),false,true);
      if(r.edge<=PI)continue;
      const bounded=water.attached(r);
      assert(bounded>=PI&&bounded<=r.edge);
      assert(t-(bounded-PI)*jetTime(r)>=a.retired[i]-1e-10);
      if(bounded<r.edge-1e-7)metrics.cut++;
      metrics.stations++;
    }
    if(k%6)continue;
    // Re-stage the actual vertex buffer between solver frames. The
    // bathymetric surface can intercept before this cap, never beyond.
    const time=t+.39*dt;
    const s=swell(time,-swell(time,0).pocket-11),mid=at(time),m=mid.mesh;
    sprayState(s);
    wasm.sea_build(s.t,s.developed,false,0,0,m.a,m.b,m.leftA,m.leftB,m.nx,m.f,0,0,0,0,m.detached);
    for(let i=0;i<W;i++){
      const r=section(xs[i*3],s);
      if(r.edge<=PI)continue;
      const expected=mid.attached(r),actual=tip[i*4];
      if(expected<r.edge-.001)metrics.native++;
      largest=max(largest,actual-expected);
      metrics.count++;
    }
  }
  console.log(id,{loose:loose*dx*dt,landed:landed*dx*dt,largest});
  eq(loose,landed+air+escape,1e-7);
  assert(loose>0&&landed>0&&largest<.00005);
  const a=at(8.45).frame;
  at(.25);
  const b=at(8.45).frame;
  assert.deepEqual(b.veil,a.veil);assert.deepEqual(b.grid,a.grid);
  assert.deepEqual(b.retired,a.retired);
  const zero=makePlunge(false,0,true).at(10).frame;
  const quiet=makePlunge(false,0,false).at(10).frame;
  assert(!zero.incoming&&!zero.veil.length&&zero.grid.every(x=>abs(x)<1e-12));
  assert.deepEqual(zero.grid,quiet.grid);
  const preview=makePlunge(true,1,true).at(.1).frame;
  assert(preview.grid.every(Number.isFinite)&&preview.veil.every(Number.isFinite));
}
console.log(metrics);
assert(metrics.native>20&&metrics.cut>20&&metrics.contacts>10&&metrics.peakInstances<8192);
