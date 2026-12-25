// At separation each kilogram in the ride must be in the rider or board.
// Synthetic forced releases cover even the prone-only rigs with no bail key.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {locals} from '../lineup.js';
import {breaks,setBreak} from '../breaks.js';
import {setSetup} from '../conditions.js';
import {beds,bedHeight} from '../bathymetry.js';
import {makeRide} from '../ride.js';
import {poseRider} from '../display.js';
import {wipeout} from '../fall.js';
import {createDoug,tropicalSite} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {bodyWater} from '../body-water.js';
import {g} from '../draft.js';

const site=breaks.find(b=>b.id==='mavericks');
setBreak(site.index);
const V=(...a)=>new T.Vector3(...a);
const near=(actual,expected,epsilon=1e-9)=>assert(Math.abs(actual-expected)<epsilon,actual+' vs '+expected);
const totals=[88,116.8,88,88,88,180*.45359237,23,70];
const decks=[6.8,6.8,6.8,6.8,6.8,0,1.5,3];
assert.equal(locals.length,totals.length);
let n=0;
for(const [index,board] of locals.entries()){
  for(const gear of index<5?['surf','foil']:['surf']){
    setSetup({gear,launch:'paddle'},true);
    const s=makeRide(false,board);
    assert.equal(!!s.foil,gear==='foil');
    s.end='balance';
    s.velocity.set(6,1,-2);s.angular=.73;
    const doug=createDoug(T,index,tropicalSite(site));
    poseRider(s,doug);
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1.5,.06,100);
    scene.add(doug.group);doug.group.updateWorldMatrix(true,true);
    const bed=beds[site.id];
    const reef={scene:new T.Scene(),locate(){return bed},floor(x,z){return bedHeight(bed,x,z)}};
    const trace=[];
    const fall=wipeout({reef,camera,scene,doug},s,0,trace,true);
    const a=trace[0];
    near(a.age,0);near(a.deckKg,decks[index]);near(a.riderKg+a.deckKg,totals[index]);
    const impulse=V(...a.velocity).multiplyScalar(a.riderKg).addScaledVector(s.velocity,-totals[index]);
    if(a.deckKg)impulse.addScaledVector(V(...a.boardV),a.deckKg);
    near(impulse.length(),0);
    fall.clear();
    n++;
  }
}
// Match water-frame force, independent of assigned rider mass at fixed
// geometry. Buoyant reserve remains a fraction of the rider's weight.
function submerged(kg,speed){
  const rider=createDoug(T,3);
  rider.update({stand:0,t:2,effort:0});
  const d=makeDoll(T,rider.rig,V(speed,0,0),V(),kg);
  const hydro=bodyWater(d),dt=1e-7,force=V();
  const water={normal:V(0,1,0),velocity:V(),depth:3,foam:0};
  near(d.particles.reduce((sum,a)=>sum+a.mass,0),kg);
  for(const a of d.particles){near(a.w*a.mass,1);a.wet=1}
  hydro.prepare(0);
  for(const a of d.particles){
    const prev=a.v.clone();
    hydro.load(a,water,dt);
    force.addScaledVector(a.v.clone().sub(prev),a.mass/dt);
  }
  return force;
}
for(const kg of [75.1,81.2])near(submerged(kg,0).y,.035*kg*g,1e-5);
const drag=submerged(81.2,4).x;
assert(drag<0);near(drag,submerged(75.1,4).x,1e-4);
console.log(n,'release masses and non-push momenta close. Fixed geometry drag',drag,'N');
