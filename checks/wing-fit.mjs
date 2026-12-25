// Two body goals on the water. After a loaded hand exchange, the
// center of the cloth should usually see flow from luff to leech.
// On a pumping reach the rear hand should travel more than the front.
// Measure the actual rigid mesh and shoulder-relative wrist paths.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,presets,setSetup} from '../conditions.js';
import {fixedStep} from '../clock.js';
import {assistedRail,softRail} from '../steering.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {createDoug} from '../surfer.js';
import {poseRider} from '../display.js';
import {gearArt} from '../gear-art.js';

// Only texture drawing is stubbed in Node.
const nop=()=>{},ctx=new Proxy({createLinearGradient:()=>({addColorStop:nop})},{get:(t,k)=>t[k]??nop});
globalThis.Path2D=class {};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const vec=()=>new T.Vector3();
function centerPanel(wing){
  const {position}=wing.children[0].geometry.attributes;
  const points=[];
  for(let i=0;i<position.count;i++)if(Math.abs(position.getZ(i))<1e-6)points.push(vec().fromBufferAttribute(position,i));
  assert(points.length>1);
  points.sort((a,b)=>b.x-a.x);
  return [points[0],points.at(-1)];
}
for(const jibe of [true,false]){
  const site=setBreak(breaks.find(b=>b.id===(jibe?'third':'crissy')).index);
  const choices=presets(site),weather=(jibe?choices[0]:choices.find(p=>p.id==='downwind')).weather;
  setSetup({...defaultSetup(site),weather,gear:'wing',launch:'sail'},true);
  const i=locals.findIndex(v=>v.name==='Uncle Doug'),s=makeRide(false,locals[i]);
  const avatar=createDoug(T,i),scene=new T.Scene(),gear=gearArt(scene);
  scene.add(avatar.group);
  let panel,prev,front=0,rear=0,n=0,reverse=0;
  const initial=s.wingSide;
  for(let k=0;k<(jibe?1920:1560);k++){
    if(jibe&&k===1080){s.flagged=true;s.pullTime=s.grabPump=s.strokeTime=0;s.backHeld=false}
    const steer=jibe&&k>=960&&k<1320?softRail:0;
    const back=jibe?k<1080||k>=1120:k<960||k%90<20;
    if(back&&!s.backHeld)s.pullTime=.19;
    ride(s,fixedStep,assistedRail(s,steer,false,back),false,false,back);
    if(k<956||k%2===0)continue;
    const stance=gear.prepare(s);
    poseRider(s,avatar,stance);
    gear.update(s,avatar,stance);
    scene.updateMatrixWorld(true);
    const wing=scene.getObjectByName('Hand wing');
    panel??=centerPanel(wing);
    const [nose,tail]=panel.map(p=>p.clone().applyMatrix4(wing.matrixWorld));
    const point=nose.clone().lerp(tail,.25).add(vec().set(s.position.x,0,s.position.z));
    const reach=avatar.rig.limbs.map(l=>l.hand.getWorldPosition(vec()).sub(l.upper.getWorldPosition(vec())));
    const settled=s.stand===1&&Math.abs(stance.tack)>=.87&&!s.flagFraction;
    if(settled&&prev?.settled&&(jibe?s.wingSide!==initial:s.pullRate>.3)){
      const air=s.apparentVector.clone().add(s.velocity).sub(point.clone().sub(prev.point).divideScalar(2*fixedStep));
      if(air.dot(tail.sub(nose))<0)reverse++;
      const j=stance.tack>0?0:1;
      rear+=reach[j].distanceTo(prev.reach[j]);
      front+=reach[1-j].distanceTo(prev.reach[1-j]);
      n++;
    }
    prev={reach,point,settled};
  }
  console.log({jibe,n,reverse,front,rear});
  assert(!s.end&&n>0);
  if(jibe)assert(reverse<n/2,'Dominant leech-first flow through loaded center');
  else assert(rear>front,'Front arm took over the power stroke');
}
