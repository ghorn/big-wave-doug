import assert from 'node:assert/strict';
import {Quaternion,Vector3} from '../vendor/three.module.min.js';
import {releaseVelocity} from '../fall.js';

const V=(...x)=>new Vector3(...x);
const orientation=new Quaternion().setFromAxisAngle(V(1,0,0),Math.PI/3);
const base=V(4,-1,2);
const deckRelative=V(0,-1.6,0).applyQuaternion(orientation);
const drift=V(-.3,.4,.2);
const initial={velocity:base,foil:false,legRate:0,footGap:0,footSpeed:0,footDrift:null};
const cases=[
  ['planted surf',{},base],
  ['planted surf ignores unrelated leg-rate field',{legRate:.8},base],
  ['surf gap in deck orientation',{footGap:.1,footSpeed:-1.6},base.clone().add(deckRelative)],
  ['planted foil extension',{foil:true,legRate:.4},base.clone().add(V(0,.4,0))],
  ['planted foil flexion',{foil:true,legRate:-.3},base.clone().add(V(0,-.3,0))],
  ['quiet foil',{foil:true},base],
  ['foil gap, no explicit drift',{foil:true,footGap:.1,footSpeed:-1.6,legRate:.4},base.clone().add(deckRelative).add(V(0,.4,0))],
  ['foil explicit free-foot drift',{foil:true,freeFeet:true,footGap:.1,footSpeed:-1.6,footDrift:drift,legRate:.4},base.clone().add(drift).add(V(0,.4,0))],
  ['foil explicit slide at zero gap',{foil:true,freeFeet:true,footDrift:drift,legRate:-.3},base.clone().add(drift).add(V(0,-.3,0))],
];
for(const [label,offset,expected] of cases){
  const state={...initial,...offset};
  const snapshot=JSON.stringify([state,orientation]);
  const result=releaseVelocity(state,orientation);
  assert.ok(result.distanceTo(expected)<1e-12,label);
  assert.equal(JSON.stringify([state,orientation]),snapshot,`${label} mutates the ride or pose`);
}
console.log(`${cases.length} release velocity controls preserve world/deck components and inputs.`);
