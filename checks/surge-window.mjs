// Verify a late moving plume and the direction of light independently
// from camera coverage or the color grade.
import assert from 'node:assert/strict';
globalThis.location={search:'?surge=1'};
const {breaks,setBreak}=await import('../breaks.js');
const {selectCrest}=await import('../approach.js');
const {stageWave}=await import('../shape.js');
const {swell}=await import('../swell.js');
const {makePlunge}=await import('../plunge.js');
const {surgeWest}=await import('../surge-window.js');
const {wasm}=await import('../native.js');
const {recordSuffix,setSetup,defaultSetup}=await import('../conditions.js');
function select(id){
 const site=setBreak(breaks.findIndex(x=>x.id===id));
 setSetup(defaultSetup(site),true);
 return site;
}
select('pipeline');
assert(!recordSuffix().includes('surge'));
const site=select('mavericks');
assert(recordSuffix().includes('surge'));
assert(recordSuffix(true).includes('swell-varied_surge'));
selectCrest(site,230);
const time=20.80001, state=swell(time,25);
const {risersA:a,risersB:b,phase}=makePlunge().at(time);
stageWave(wasm.spray_state,state);
const nx=96,ny=28,nz=36;
const packed=new Float32Array(wasm.memory.buffer,wasm.surge_ptr(),4096*7);
const grid=new Uint8Array(wasm.memory.buffer,wasm.surge_grid(),nx*ny*nz*2);
function splat(west){
 for(const [src,amount,start] of [[a,1-phase,true],[b,phase,false]]){
   assert(src.length<=packed.length);
   packed.set(src);wasm.surge_add(src.length/7,amount,west,start);
 }
 return wasm.surge_light(-1,.2,-.3);
}
const anchor=Math.floor(state.travel-state.pocket)-85;
const shifted=surgeWest(anchor,nx,a,b,phase);
const clipped=splat(anchor),retained=splat(shifted);
assert(Number.isInteger(shifted));
assert(retained>clipped&&clipped>0);
assert.equal(surgeWest(anchor,nx,[],[],phase),anchor);
assert.equal(splat(shifted),retained);
// All nonempty density samples, including their full trilinear footprint,
// must survive the fragment shader's march bounds.
const support=new Float32Array(wasm.memory.buffer,wasm.surge_span(),6);
function encloses(){
 let occupied=0;
 for(let q=0;q<nx*ny*nz;q++)if(grid[2*q]){
   const cell=[q%nx,Math.floor(q/nx)%ny,Math.floor(q/(nx*ny))];
   cell.forEach((v,i)=>assert(v-.5>=support[i]&&v+1.5<=support[3+i]));
   occupied++;
 }
 assert(occupied>0);
}
encloses();
wasm.surge_add(0,0,shifted,true);
assert(support[0]>support[3]);
assert.equal(splat(anchor),clipped);
encloses();
assert.equal(splat(shifted),retained);
encloses();
// Measure shadow centroid versus light direction on the rolling plane.
// Include illumination arriving from either shore-normal direction.
const light=new Map();
for(const sx of [-1,1])for(const sz of [-.4,.4]){
 const sy=.24;
 const total=wasm.surge_light(sx,sy,sz);
 assert(Math.abs(total-retained)<1e-7);
 const density=grid.filter((v,i)=>!(i%2));
 // An optical shadow reaches cells outside the water kernels too.
 let front=0,back=0,covered=0;
 for(let k=1;k<nz-1;k++)for(let j=0;j<ny-1;j++)for(let x=1;x<nx-1;x++){
   const q=x+nx*(j+ny*k),tau=255-grid[2*q+1];
   if(!density[q]&&tau>0)covered++;
   front+=k*tau;
   back+=tau;
 }
 assert(covered>0);
 const c=front/back;
 if(sz<0)light.set(sx,c);
 else assert(c<light.get(sx),'reversing the sun should reverse the Z bias of the shadow');
}
console.log({anchor,shifted,clipped,retained});
