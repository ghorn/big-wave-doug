// Galilean control and articulated recovery in a still, bottomless tank.
// The one-second exposure checks only the score-independent game model.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {prepareBail} from '../bail-brace.js';
import {bodyWater} from '../body-water.js';
import {observeAscent} from '../airway-probe.js';
import {smooth} from '../shape.js';
import {fixedStep} from '../clock.js';

const V=(...p)=>new T.Vector3(...p);
function run(dt,pitch,current=V()){
  const rider=createDoug(T,3);
  rider.update({stand:0,t:2,effort:0});
  const d=makeDoll(T,rider.rig,V(),V());
  const warm=prepareBail(d,V(),V(),0,V(1,0,0));
  for(let i=0;i<96;i++){warm.brace(fixedStep);d.step(fixedStep,()=>{})}
  const long=V().subVectors(d.skull.p,d.hip.p).normalize();
  const side=V().subVectors(d.shoulders[1].p,d.shoulders[0].p).projectOnPlane(long).normalize();
  const rotation=new T.Matrix4().makeRotationZ(pitch*Math.PI/180)
    .multiply(new T.Matrix4().makeBasis(long,V().crossVectors(side,long),side).transpose());
  const {center,velocity}=d;
  for(const a of d.particles){
    a.p.sub(center).applyMatrix4(rotation);
    a.p.y-=2;
    a.v.copy(current);
    a.wet=1;
  }
  center.set(0,-2,0);
  velocity.copy(current);
  const b=prepareBail(d,V(),V(),0,V(1,0,0).applyAxisAngle(V(0,0,1),pitch*Math.PI/180));
  const hydro=bodyWater(d),w={normal:V(0,1,0),velocity:current,depth:0,foam:0,outside:true};
  const at=p=>{w.depth=-p.y;return w;};
  const mouth=observeAscent(d,at);
  const momentum=()=>{
    const p=V(),l=V();
    for(const a of d.particles){
      p.addScaledVector(a.v,a.mass);
      l.addScaledVector(a.p.clone().sub(center).cross(a.v),a.mass);
    }
    return [p,l];
  };
  const heights=[];
  let streak=0,longest=0,error=0,faceError=0,phase=0;
  for(let i=1;i<=Math.round(15/dt);i++){
    const effort=i*dt<1.2?0:smooth((2.5-velocity.distanceTo(current))/1.8)*smooth((hydro.wet-.20)/.45);
    const face=smooth((.27-at(d.ribs.p).depth)/.24)*effort;
    const pre=momentum();
    b.brace(dt,current,at(center),0,face,effort);
    const post=momentum();
    error=Math.max(error,pre[0].distanceTo(post[0]),pre[1].distanceTo(post[1]));
    phase=Math.max(phase,b.stagger);
    assert(b.stagger>=0&&b.stagger<=.5);
    hydro.prepare(b.control);d.step(dt,a=>hydro.load(a,at(a.p),dt));hydro.finish(dt);
    const m=mouth();
    if(!(i%120)){
      const lip=V(),nose=V(),head=rider.rig.head;
      d.facePoints(lip,nose);d.draw();head.updateWorldMatrix(true,false);
      faceError=Math.max(faceError,lip.distanceTo(head.localToWorld(V(.001,-.063,.090))),
        nose.distanceTo(head.localToWorld(V(0,-.038,.099))));
    }
    assert(m.openDepth>=Math.max(m.lipDepth,m.noseDepth));
    heights.push(m.openDepth);
    const above=i*dt>=1.2&&hydro.wet>.2&&m.openDepth<-.02&&!b.slammed;
    streak=above?streak+dt:0;
    longest=Math.max(longest,streak);
  }
  assert(error<1e-9&&faceError<1e-10);
  assert(phase>0&&longest>=1);
  return {longest,error,faceError,phase,heights};
}
for(const pitch of [-35,0,90]){
  const {heights,...metrics}=run(fixedStep,pitch);
  const fine=run(fixedStep*.5,pitch),shift=run(fixedStep,pitch,V(4,0,-6));
  const drift=Math.max(...heights.map((y,i)=>Math.abs(y-shift.heights[i])));
  console.log({pitch,...metrics,fine:fine.longest,drift});
  assert(drift<1e-6);
}
