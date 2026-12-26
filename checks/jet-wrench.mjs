// Resolve the same pressure patches once with a free board and once with
// hull pressure already owning its support. Adding the deck must not give
// the rider a fraction of its force. Only the common limiter can change.
import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {swell} from '../swell.js';
import {jetLoad,jetStrip,slices} from '../lip.js';
import {section,runAt} from '../shape.js';
import {contactEdge} from '../plunge.js';
import {mass,g,boardMass} from '../draft.js';
import {measureFootLoad} from '../foot-load.js';
import {deckContact} from '../contact.js';
import {locals} from '../lineup.js';

const near=(x,y)=>assert(Math.abs(x-y)<1e-8,x+' vs '+y);
const check=(a,b)=>near(a.distanceTo(b),0);
const up=new V(0,1,0),v=new V(7,2,0);
const s={board:locals[3],stand:1,turn:.65,angular:2,balance:up,jetFeedbackEnabled:false};
let mixed=0,distinct=0;
for(const id of ['wedge','blacks','pipeline']){
  setBreak(breaks.find(site=>site.id===id).index);
  const prior=mixed;
  for(const t of [7,10,13]){
    const x=-swell(t,0).pocket-1,w=swell(t,x);
    const r=section(0,w,true),edge=contactEdge(r,w);
    if(!(edge>Math.PI))continue;
    const strip=jetStrip(r,edge).slice();
    for(let j=2;j<slices;j+=2){
      const i=8*j;
      const p=new V(x,2*r.h+strip[i],waveSpeed()*t-runAt(Math.PI,r)+strip[i+1]);
      const sample=(dt,supported)=>jetLoad(s,t,p,v,up,dt,supported);
      const body=sample(0,true),both=sample(0,false);
      if(!body||!both||both.rate<=body.rate)continue;
      mixed++;
      check(body.bodyForce,body.force);
      check(both.bodyForce,body.force);
      check(both.bodyMoment,body.bodyMoment);
      // The stationary water has no X drift. With an upright rider,
      // every body patch has the same X slip. Its Z moment follows
      // from the rate-weighted height, even with variable Y/Z slip.
      near(body.bodyMoment.z,-body.point.y*body.force.x);
      near(body.bodyMoment.y,0);
      const average=both.force.clone().multiplyScalar(body.rate/both.rate);
      if(average.distanceTo(body.force)>1e-5)distinct++;
      const step=sample(1/120,false);
      const factor=step.force.length()/both.force.length();
      assert(factor>0&&factor<1);
      check(step.bodyForce,body.force.clone().multiplyScalar(factor));
      check(step.bodyMoment,body.bodyMoment.clone().multiplyScalar(factor));
    }
  }
  assert(mixed>prior,id+' needs an immersed fixture');
}
assert(distinct>0,'exercise different relative velocities');

// Under zero net jet force, rider down and deck up still require extra
// foot pressure. A horizontal push at different heights transfers load.
const state={elapsed:0,stand:1,wantStand:true,board:{kg:mass},trim:0,balance:up};
const f={line:new V(1,0,0),up:new V(0,0,-1),n:up};
const w={q:{turn:0,angular:0,t:0},f,force:new V(),jet:{force:new V(),bodyForce:new V(.6,-1,0),bodyMoment:new V()}};
const kg=mass-boardMass(state),weight=g*kg+mass;
deckContact(state,w,f.up,1/120);
near(state.deckG,weight/(g*kg));
for(const height of [.32,1.17]){
  w.jet.bodyMoment.z=-height*.6;
  measureFootLoad(state,w,f.up,new V(0,-g,0),0,1/120);
  near(state.footLoad.normal,weight);
  near(state.footLoad.shear,.6*mass);
  near(state.footLoad.requestedFore,(-.075*g*kg+.6*mass*height)/weight);
}
console.log({mixed,distinct,weight,deckG:state.deckG});
