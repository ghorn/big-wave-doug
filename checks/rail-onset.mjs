// The mean strip depth and deepest rocker sample can straddle the
// first contact. Keep the incoming normal/fin geometry fixed and vary
// only the latter's signed waterline clearance.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {physics,g,mass} from '../draft.js';
import {finArea,railStations,splitSupport} from '../hull.js';
import {lbf,waterForces} from '../force-sample.js';
import {Vector3 as V} from '../vendor/three.module.min.js';

const len=2.3,board={hull:2},centerDepth=.018;
const arm=railStations(board)[3],row=splitSupport(board,centerDepth,.018,arm);
function pressure(depth,vn){
  const u=Math.max(0,Math.min(1,depth/.004)),wetArea=.045*u*u*(3-2*u);
  // The fin remains wet throughout, including at exact rail clearance.
  wasm.physics_forces(0,0,0,0,len,mass,1,1,1,1,0,0,0,0,0,0,0,0,0,.066,0,row.volume,0,
    g,1,0,0,8,vn,-2,1,0,0,0,0,-1,.6);
  wasm.physics_step(1,1/120,0,mass,len,0,1,row.deck,row.volume,row.patch,true,row.moment,
    1,1,g,centerDepth,-centerDepth,depth-centerDepth,vn,0,1,0,0,0,0,0,0,0,0,8,vn,-2,0,0,0,wetArea);
  return {normal:physics[42],touch:physics[43],fin:physics[19]};
}
for(const velocity of [-2,0,1]){
  const dry=pressure(0,velocity);
  const first=pressure(.000001,velocity);
  const deeper=pressure(.002,velocity);
  const loaded=pressure(.004,velocity);
  assert.equal(dry.normal,0);
  assert(first.normal>=0&&first.normal<1e-4);
  assert(deeper.normal>=first.normal);
  assert(loaded.normal>=deeper.normal);
  assert.equal(loaded.touch,1);
  assert(dry.fin!==0);
  assert.equal(dry.fin,loaded.fin);
}
// Per-fin clipping from the real plans remains monotone as the waterline
// rises. A bank trades port and starboard without changing total wet area.
for(const hull of [0,2,3,7]){
  const board={hull},arm=railStations(board)[0],q=Math.cos(.14);
  let prior=0;
  for(let i=-260;i<=90;i++){
    const d=i/1000;
    const p=finArea(board,d+.017,d-.017,arm,q);
    const mirror=finArea(board,d-.017,d+.017,arm,q);
    assert(p>=prior-1e-12&&p<=1+1e-12);
    assert(Math.abs(p-mirror)<1e-12);
    prior=p;
  }
  assert.equal(prior,1);
}
// Signed force display must subtract the buoyancy that was applied,
// including the half-engaged split hull's 0.5 activation.
const state={board:{kg:88}};
const sample={f:{n:new V(0,1,0)},b:{relative:new V(8,0,0)},line:{buoyancy:4},
  normal:5,touch:.5,arm,vn:0};
const force=waterForces(state,sample,new Float64Array(81));
assert.equal(force.hull.lift,lbf(3*88));
console.log('Continuous split-hull reaction with a submerged fin and monotone fin clipping.');
