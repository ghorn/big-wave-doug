// The result should distinguish a glancing strike from a direct hit even
// when both meet the same release thresholds. Rotate the water frame too.
import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {entryParts,impactSpeed,impactImpulse,sampleImpact} from '../impact.js';
import {explain} from '../cause.js';
import {g} from '../draft.js';

const dt=1/360;
function landing(speed,glide,roll,turn){
  const n=new V(0,Math.cos(roll),Math.sin(roll));
  const line=new V(1,0,0),up=line.clone().cross(n);
  const relative=line.clone().multiplyScalar(glide*Math.cos(turn)).addScaledVector(up,glide*Math.sin(turn));
  const s={backside:false},q={t:0};
  const w={q,f:{n,line,up},b:{relative},gap:.003,normal:0,vn:-speed};
  sampleImpact(s,w,dt);
  const parts=entryParts(s,dt);
  assert(speed*dt/parts<=.004);
  w.normal=g*n.y+300;
  w.gap=-.001;
  for(let i=1;i<=8*parts&&!s.end;i++){
    q.t=i*dt/parts;
    sampleImpact(s,w,dt/parts);
  }
  return s;
}
for(const roll of [0,1.15]){
  for(const [glide,angle] of [[0,90],[8,45],[8*Math.sqrt(3),30]]){
    const s=landing(8,glide,roll,2.7);
    assert.equal(s.end,'impact');
    assert(Math.abs(s.cause.glide-glide)<1e-10);
    assert(s.cause.impulse>=impactImpulse&&s.cause.impulse<=impactImpulse+300*dt/entryParts({impact:{speed:8}},dt));
    assert(explain(s).metric.includes(angle+'° to surface'));
    assert.equal(entryParts(s,dt),1);
    console.log(explain(s).metric);
  }
}
assert(!landing(impactSpeed-.01,9,0,0).end);
for(const gap of [.12,1])assert.equal(entryParts({approach:{gap,speed:8}},dt),1);
assert.equal(entryParts({impact:{speed:9,done:true}},dt),1);
assert.equal(entryParts({approach:{backside:true,speed:8},backside:false},dt),1);
assert.equal(entryParts({approach:{speed:80}},dt),16);
