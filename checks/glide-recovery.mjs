// Controlled palm loads act on the wrist points. Only external forces
// should change the linear and angular momentum of the swimmer.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {prepareBail} from '../bail-brace.js';
import {fixedStep as dt} from '../clock.js';
import {bodyWater} from '../body-water.js';
import {g} from '../draft.js';
const V=(...a)=>new T.Vector3(...a);
function momentum(d){
  const p=V(),l=V();
  for(const a of d.particles){
    p.addScaledVector(a.v,a.mass);
    l.addScaledVector(a.p.clone().sub(d.center).cross(a.v),a.mass);
  }
  return [p,l];
}
function dive(current=V(),pitch=-25,scull=true){
  const rider=createDoug(T,3);
  rider.update({stand:0,t:2,effort:0});
  const d=makeDoll(T,rider.rig,V(),V());
  const warm=prepareBail(d,V(),V(),0,V(1,0,0));
  for(let i=0;i<96;i++){warm.brace(dt);d.step(dt,()=>{})}
  const {particles,skull,shoulders,hip,center,velocity}=d;
  const x=V().subVectors(skull.p,hip.p).normalize();
  const z=V().subVectors(shoulders[1].p,shoulders[0].p).projectOnPlane(x).normalize();
  const basis=new T.Matrix4().makeBasis(x,V().crossVectors(z,x),z).transpose();
  for(const a of particles){a.p.sub(center).applyMatrix4(basis);a.v.setScalar(0);a.wet=1}
  center.setScalar(0);velocity.setScalar(0);
  const hydrostatic=bodyWater(d);
  hydrostatic.prepare(0);
  const n=V(0,1,0);
  const epsilon=1e-7;
  for(const a of particles)hydrostatic.load(a,{depth:2,velocity:V(),normal:n,foam:0},epsilon);
  const [P,L]=momentum(d);
  const offset=L.z/(1.035*g*d.mass*epsilon);
  assert(Math.abs(P.y/(g*d.mass*epsilon)-.035)<1e-6,'Full immersion preserves displaced volume');
  assert(offset>0&&offset<.015,'Small positive moment toward the chest');
  const axis=V(0,0,1),angle=pitch*Math.PI/180;
  const v=V(7,-3,0);
  velocity.copy(v).add(current);
  for(const a of particles){
    a.p.applyAxisAngle(axis,angle);a.v.copy(velocity);a.wet=0;
  }
  center.y=.01-Math.min(...particles.map(a=>a.p.y-a.radius));
  for(const a of particles)a.p.add(center);
  const b=prepareBail(d,v,V(),0,V(1,0,0).applyAxisAngle(axis,angle));
  const h=bodyWater(d),w={velocity:current,normal:n,depth:0,foam:0};
  const smooth=x=>{x=T.MathUtils.clamp(x,0,1);return x*x*(3-2*x)};
  let min=0,span=0,clear=0,err=0,strokes=0,wetPalm=false;
  const rows=[];
  for(let i=1;i<=960;++i){
    const q=velocity.distanceTo(current);
    const effort=scull&&h.entry?.kind==='dive'&&i*dt>h.entry.age+1.15?
      smooth((h.wet-.20)/.45)*smooth((2.5-q)/1.8):0;
    const pre=momentum(d);
    w.depth=-center.y;
    b.brace(dt,current,w,0,0,effort);
    const post=momentum(d);
    err=Math.max(err,pre[0].distanceTo(post[0]),pre[1].distanceTo(post[1]));
    const pulling=particles.some(a=>a.palm&&a.wet>.5);
    if(pulling&&!wetPalm)strokes++;
    wetPalm=pulling;
    h.prepare(b.control);
    d.step(dt,(a,t)=>{w.depth=-a.p.y;h.load(a,w,t)});
    h.finish(dt);
    const up=V().subVectors(skull.p,hip.p).normalize().y;
    span=skull.p.y>.04&&up>-.2&&h.wet>.20&&i*dt>1.5?span+dt:0;
    clear=Math.max(clear,span);
    min=Math.min(min,center.y);
    rows.push([...center.clone().addScaledVector(current,-i*dt).toArray(),up]);
  }
  assert(err<1e-9);
  return {min,clear,err,strokes,offset,rows};
}
const {rows,...wet}=dive();
const drift=dive(V(4,0,-6));
const shift=Math.max(...rows.flatMap((r,i)=>r.map((x,j)=>Math.abs(x-drift.rows[i][j]))));
console.log(wet,{shift});
assert(shift<1e-7);
assert(wet.min<-.5&&wet.clear>=.2&&wet.strokes>=2);
assert.equal(dive(V(),-25,false).strokes,0);
