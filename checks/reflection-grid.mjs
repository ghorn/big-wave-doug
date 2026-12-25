// Moving mesh through the opposing fronts of The Wedge. A cell must not
// connect a landed jet directly to a crown with no intermediate samples.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {plunge} from '../plunge.js';
import {makeFoam} from '../foam.js';
import {sprayState} from '../spray-state.js';
import {wasm} from '../native.js';

setBreak(breaks.find(b=>b.id==='wedge').index);
const stride=wasm.sea_width(),tip=122*stride;
const angles=new Float32Array(wasm.memory.buffer,wasm.sea_field(),4*(tip+stride));
const xyz=new Float32Array(wasm.memory.buffer,wasm.sea_xyz(),3*(tip+stride));
const {prepare,region}=makeFoam();
let maxEdge=0,skips=0,resolved=0;
for(let k=-48;k<=60;k++){
  const w=swell(9.925+k/30,91.18793591312857+12*k/30);
  const {mesh:m}=plunge(w);
  prepare(w);
  sprayState(w);
  wasm.sea_build(w.t,w.developed,0,region.meshPtr,region.offset,
    m.a,m.b,m.leftA,m.leftB,m.nx,m.f);
  let landed=false,free=false;
  for(let i=0;i<stride-1;i++){
    assert(xyz[3*i+3]>xyz[3*i]);
    if(Math.abs(xyz[3*i])>16)continue;
    const n=3*(tip+i);
    maxEdge=Math.max(maxEdge,Math.hypot(xyz[n]-xyz[n+3],xyz[n+1]-xyz[n+4],xyz[n+2]-xyz[n+5]));
    const a=angles[4*(tip+i)]-Math.PI,b=angles[4*(tip+i+1)]-Math.PI;
    // Jet fall is 0.58 h a². Detect transitions spanning almost the
    // entire 2 h drop, independent of frame number and column index.
    const drop=v=>.29*v*v;
    if(Math.min(drop(a),drop(b))<.01)free=true;
    if(Math.max(drop(a),drop(b))>.9)landed=true;
    if(Math.min(drop(a),drop(b))<.01&&Math.max(drop(a),drop(b))>.9)skips++;
  }
  if(landed&&free)resolved++;
}
console.log('Frames with both states, skipped transitions, maximum tip edge (m)',resolved,skips,maxEdge);
assert(resolved>0&&skips===0&&Number.isFinite(maxEdge));
