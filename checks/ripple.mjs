import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
if(process.argv[2]!=='mean'&&process.argv[2]!=='scatter'){
  for(const field of ['mean','scatter'])execFileSync(process.execPath,[fileURLToPath(import.meta.url),field],{stdio:'inherit'});
  process.exit(0);
}
const mode=process.argv[2];
globalThis.location={search:'?thirdRipple='+mode};
const {setBreak,breaks}=await import('../breaks.js');
const {recordSuffix,setSetup,defaultSetup,presets,seaHeight,seaSample,foilFlow,seaGrid,primarySwell}=await import('../conditions.js');
const {rippleMode}=await import('../ripple-mode.js');
const {wasm}=await import('../native.js');
const {bayDepth,ridges,ridgeDepth}=await import('../open-depth.js');
const third=breaks.find(b=>b.id==='third');
setBreak(third.index);
const w=presets(third)[4].weather;
assert.equal(rippleMode('third',w),mode==='mean'?1:2);
setSetup({...defaultSetup(third),gear:'wing',launch:'sail',weather:w},true);
assert(recordSuffix().includes('ripple-'+mode));
const at=(x,z,t,d,weather=w)=>{
  const f={x:0,y:0,z:0};
  foam=foilFlow(x,z,t,weather,d,f);
  return [-f.x,-f.y,-f.z,foam];
};
let foam=0;
const stats={N:0,maxDerivative:0,maxAccel:0,maxSurface:0,maxBed:0,maxMeshY:0,maxMeshSpill:0,
  maxSlope:0,maxSurfaceWetFraction:0,maxAbsHeight:0,maxSpill:0,spillCount:0,maxOrbital:0};
const zs=[-331,-315.01,-315,-314.999,-314.9999,-314.97,-292,-207,-150.02,-150,-149.98,-100,-42,0,
  11.981,12,12.02,16.3,36.51,64,89.98,90,90.02,115,149.97,150,150.02,225,300,
  314.97,314.9999,315,315.001,316,350];
const h=(x,z)=>bayDepth(z)+ridgeDepth(ridges.third,x,z);
const V=[6.2,-4.8],e=.0001;
const phaseTimes=[-.2,0,.37,.83,1.7,5,13.4,36,110];
const derivative=q=>q.dt+q.dx*V[0]+q.dz*V[1];
for(const x of [-493,-170,-108,-41,0,16,75,112,167,251,561])for(const z of zs)for(const t of phaseTimes){
  const s=seaSample(x,z,t,w,...V);
  const kinematic=at(x,z,t,0);
  const depth=h(x,z),bottom=at(x,z,t,depth+s.y);
  const foil=at(x,z,t,.70);
  const ddx=(seaHeight(x+e,z,t,w)-seaHeight(x-e,z,t,w))/(2*e);
  const ddz=(seaHeight(x,z+e,t,w)-seaHeight(x,z-e,t,w))/(2*e);
  const ddt=(seaHeight(x,z,t+e,w)-seaHeight(x,z,t-e,w))/(2*e);
  const da=(derivative(seaSample(x+V[0]*e,z+V[1]*e,t+e,w))-
    derivative(seaSample(x-V[0]*e,z-V[1]*e,t-e,w)))/(2*e);
  const hx=(h(x+e,z)-h(x-e,z))/(2*e),hz=(h(x,z+e)-h(x,z-e))/(2*e);
  stats.N++;
  stats.maxDerivative=Math.max(stats.maxDerivative,Math.abs(ddx-s.dx),Math.abs(ddz-s.dz),Math.abs(ddt-s.dt));
  stats.maxAccel=Math.max(stats.maxAccel,Math.abs(da-s.bias));
  stats.maxSurface=Math.max(stats.maxSurface,Math.abs(kinematic[0]-s.u),Math.abs(kinematic[2]-s.v),
    Math.abs(kinematic[1]-s.dt-s.u*s.dx-s.v*s.dz),Math.abs(kinematic[3]-s.spill));
  stats.maxBed=Math.max(stats.maxBed,Math.abs(bottom[1]+bottom[0]*hx+bottom[2]*hz));
  stats.maxSlope=Math.max(stats.maxSlope,Math.hypot(s.dx,s.dz));
  stats.maxAbsHeight=Math.max(stats.maxAbsHeight,Math.abs(s.y));
  stats.maxSurfaceWetFraction=Math.max(stats.maxSurfaceWetFraction,Math.abs(s.y)/depth);
  stats.maxSpill=Math.max(stats.maxSpill,s.spill);
  stats.spillCount+=+(s.spill>0);
  stats.maxOrbital=Math.max(stats.maxOrbital,Math.hypot(foil[0]-.5*1852/3600,foil[1],foil[2]));
  assert(depth+s.y>0);
}
const n=wasm.open_init();
const points=new Float32Array(wasm.memory.buffer,wasm.open_positions(),n*n*3);
const slopes=new Float32Array(wasm.memory.buffer,wasm.open_slopes(),n*n*3);
for(const [cx,cz,t] of [[0,0,9],[-110,143,10.2],[37,291,.11],[100,316,30]]){
  seaGrid(cx,cz,t,w);
  for(let i=0;i<n*n;i+=2){
    const [x,y,z]=points.subarray(i*3,i*3+3);
    const q=Math.hypot(x,z)/66;
    const fade=1/(1+Math.fround(q*q));
    const s=seaSample(cx+x,cz+z,t,w);
    stats.maxMeshY=Math.max(stats.maxMeshY,Math.abs(y-s.y*fade));
    stats.maxMeshSpill=Math.max(stats.maxMeshSpill,Math.abs(slopes[i*3+2]-s.spill*fade));
  }
}
console.log(JSON.stringify({mode,...stats},null,2));
assert(stats.maxDerivative<5e-7);
assert(stats.maxAccel<5e-5);
assert(stats.maxSurface<1e-12);
assert(stats.maxBed<1e-7);
assert(stats.maxMeshY<1e-7 && stats.maxMeshSpill<1e-7);
for(const key of ['wind','waves','current','angle','period']){
  assert.equal(rippleMode('third',{...w,[key]:w[key]+.01}),0);
}
assert.equal(rippleMode('crissy',w),0);
const other=breaks.find(b=>b.id==='crissy');
const off=w2=>{
  const a=seaHeight(19,0,.8,w2);
  wasm.open_ripple(0);
  assert.equal(a,seaHeight(19,0,.8,w2));
};
off({...w,wind:w.wind+.01});
setBreak(other.index);
off(presets(other)[0].weather);
