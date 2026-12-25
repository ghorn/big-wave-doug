import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {releaseMixture,releaseGasPath,bubbleSlip,bubbleDiffusivity} from '../release-mixture.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {bodyWater} from '../body-water.js';
import {looseBoard} from '../loose-board.js';
import {g} from '../draft.js';
const V=(...a)=>new T.Vector3(...a);
const assertNear=(a,b,tol)=>assert(Math.abs(a-b)<tol,`${a} vs ${b}`);
const surfaceGas=.23;
assert.equal(releaseMixture(0,1,0,0),1);
assert.equal(releaseMixture(0,.60,1,0),1,'Resolved foam already accounts for this void');
assert.equal(releaseMixture(0,0,1,1),1,'No liquid can carry no unresolved gas load');
assertNear(releaseMixture(0,.9,1,0)*.9,1-surfaceGas,1e-14);
assertNear(releaseMixture(8,1,0,.4),1-.23*.4,1e-14,'Bounded height-local bore remains');
assertNear(releaseMixture(30,1,1,0),1,1e-8);
for (const d of [.02,.4,1.5,6.0]){
  const a=x=>1-releaseMixture(x,1,1,0);
  const h=1e-5,gradient=(a(d+h)-a(d-h))/(2*h);
  assertNear(bubbleDiffusivity*gradient+bubbleSlip*a(d),0,1e-10);
}
const pool=createDoug(T,3).rig,dt=1e-8;
function body(rho,liquid){
  const d=makeDoll(T,pool,V(),V());
  const w={depth:1,foam:.80,liquid,mixture:rho,normal:V(0,1,0),velocity:V()};
  const hydro=bodyWater(d);
  hydro.prepare(0);
  for(const a of d.particles){
    a.wet=liquid;
    hydro.load(a,w,dt);
  }
  const ya=d.particles.reduce((m,a)=>m+a.mass*a.v.y,0)/(d.mass*dt);
  assertNear(ya,g*(1.035*rho*liquid-1),1e-6);
  return ya;
}
function board(rho,liquid){
  const p=V(0,-5,0);
  const b=looseBoard(pool,V(2,0,0),V(),{particles:[],ankle:{p:p.clone(),v:V()}});
  b.position.copy(p);
  b.step(dt,()=>({depth:5,foam:.80,liquid,mixture:rho,normal:V(0,1,0),velocity:V()}),()=>-100);
  const d=1.25*(2+.55)*liquid*rho*dt;
  assertNear(b.v.x,2/(1+d),1e-12);
  assertNear(b.v.y/dt,g*(7.5*rho*liquid-1),1e-6);
  return [b.v.y/dt,(b.v.x-2)/dt];
}
const stub=p=>({geometricDepth:-p.y,liquid:1,mixture:releaseMixture(-p.y,1,1,0)});
const trueColumn=.23*(1-Math.exp(-.58*2))/.58;
const optical=releaseGasPath(V(),V(0,-2,0),stub,V(),8);
assertNear(optical,trueColumn,.001);
const acrossGap=releaseGasPath(V(0,2,0),V(0,-2,0),stub,V(),16);
assertNear(acrossGap,optical,1e-14,'No gas-column contribution from the dry part');
const dummyLip=p=>({geometricDepth:1,liquid:.6,mixture:releaseMixture(1,.6,1,0)});
assert.equal(releaseGasPath(V(),V(0,-2,0),dummyLip,V()),0,'Do not charge lip void twice');
console.log(JSON.stringify({checks:'pass',clear:{body:body(1,1),board:board(1,1)},
  bubbly:{body:body(.77,1),board:board(.77,1)},sheet:{body:body(1,.6),board:board(1,.6)},
  gasPath:optical,analyticalGasPath:trueColumn},null,2));
