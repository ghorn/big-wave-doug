import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {lbf,splitForce,airForces,waterForces} from '../force-sample.js';
import {aero} from '../equipment.js';
const eq=(a,b)=>assert(Math.abs(a-b)<1e-7,a+' != '+b);
eq(lbf(4.4482216152605),1);
const n=new V(0,1,0),nose=new V(1,0,0),across=new V(0,0,-1);
const rotated=splitForce(new V(-10,-100,7),new V(2,0,0),n);
eq(rotated.drag,lbf(10));eq(rotated.lift,lbf(-100));
// A thrust vector (slots 6-8) should not hide a resistive load.
const slots=new Float64Array(80);
slots[3]=-2;slots[6]=100;slots[9]=-4;
const w={f:{n},b:{relative:new V(2,0,0)},e:null,vn:0,touch:.5,normal:9,line:{buoyancy:4}};
const s={board:{kg:80}};
const {hull}=waterForces(s,w,slots);
eq(hull.lift,lbf(400));eq(hull.drag,lbf(240));
for(const flagged of [false,true])for(const rate of [-1.3,0,1.5]){
  Object.assign(s,{weather:{angle:-90,wind:23},stand:1,flagged,pullRate:rate,sheeting:.9,wingSide:1,gripPower:.95});
  const e=aero(s,new V(4,0,-1),nose,across,n),a=airForces(e);
  eq(Math.hypot(a.lift,a.drag),lbf(e.wingNewtons.length()));
  assert(a.drag>0);
  if(flagged)assert(a.lift<1e-5);
  else assert(a.lift>a.drag);
}
console.log('Signed axes, gravity-independent buoyancy removal, thrust separation and six wing projections passed');
