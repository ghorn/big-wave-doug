// Full articulated rider in a flat, effectively bottomless pool. Isolate
// water entry from surf, the leash and board. Prepare the dive posture with
// the active joint solver, then rotate that same pose for matched entries.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {makeDoll} from '../ragdoll.js';
import {prepareBail} from '../bail-brace.js';
import {bodyWater} from '../body-water.js';

const V=(...a)=>new T.Vector3(...a),dt=1/120;
const rider=createDoug(T,3);
rider.update({stand:0,t:2,effort:0});
function pool({speed=0,down=3,pitch=0,current=V(),duration=2}){
  const doll=makeDoll(T,rider.rig,V(),V());
  // Hold a stationary streamline free of external forces. Rotate every
  // particle by one rigid transform, preserving all actual joint reaches.
  const warmup=prepareBail(doll,V(),V(),0,V(1,0,0));
  for(let i=0;i<96;i++){
    warmup.brace(dt);
    doll.step(dt,()=>{});
  }
  const {skull,hip,shoulders,particles,velocity,center}=doll;
  const x=V().subVectors(skull.p,hip.p).normalize();
  const z=V().subVectors(shoulders[1].p,shoulders[0].p).projectOnPlane(x).normalize();
  const y=V().crossVectors(z,x);
  const align=new T.Matrix4().makeBasis(x,y,z).transpose();
  const rotation=new T.Matrix4().makeRotationZ(pitch*Math.PI/180).multiply(align);
  const direction=V(1,0,0).applyAxisAngle(V(0,0,1),pitch*Math.PI/180);
  const relative=V(speed,-down,0);
  velocity.copy(relative).add(current);
  for(const a of particles){
    a.p.sub(center).applyMatrix4(rotation);
    a.v.copy(velocity);
  }
  center.set(0,.01-Math.min(...particles.map(a=>a.p.y-a.radius)),0);
  for(const a of particles)a.p.add(center);
  const brace=prepareBail(doll,relative,V(),0,direction);
  let emitted=0;
  const hydro=bodyWater(doll,(point,normal,flow,relative,impulse)=>{
    assert.ok(Math.abs(point.y)<1e-8&&Number.isFinite(impulse)&&impulse>=0);
    emitted++;
  });
  const water={normal:V(0,1,0),foam:0,velocity:current};
  const load=(a,t)=>{water.depth=-a.p.y;hydro.load(a,water,t)};
  let minY=center.y,maxWet=0,maxVy=-Infinity,peakSlam=0,contact=false,air=0,clearance=-Infinity;
  let speedAtHalf=0,depthByHalf=0,dry=0,arcs=0;
  const trace=[];
  for(let i=1;i<=duration/dt;i++){
    brace.brace(dt,current);
    hydro.prepare();
    doll.step(dt,load,()=>-100);
    hydro.finish(dt);
    const wet=particles.reduce((s,a)=>s+a.wet*a.mass,0)/doll.mass;
    assert.ok(Math.abs(wet-hydro.wet)<1e-10);
    // Independent visual check. Six consecutive 120 Hz samples with
    // every segment clear by its own radius make a dry arc. This counts
    // all departures, including any following deep submersion.
    const gap=Math.min(...particles.map(a=>a.p.y-a.radius));
    const q=velocity.clone().sub(current);
    peakSlam=Math.max(peakSlam,...particles.map(a=>a.slam||0));
    minY=Math.min(minY,center.y);
    if(wet>0)contact=true;
    if(contact){
      clearance=Math.max(clearance,gap);
      maxVy=Math.max(maxVy,q.y);
      if(gap>0){
        air+=dt;
        dry++;
        if(dry===6)arcs++;
      }else dry=0;
    }
    if(i===60)speedAtHalf=q.length();
    if(i<=60)depthByHalf=Math.max(depthByHalf,-center.y);
    maxWet=Math.max(maxWet,wet);
    trace.push([center.x-current.x*i*dt,center.y,center.z-current.z*i*dt,q.x,q.y,q.z,wet,brace.control,gap]);
    assert.ok(trace.at(-1).every(Number.isFinite));
  }
  assert.ok(contact&&emitted>0,'Each pool entry must produce contact and spray');
  const row={speed,down,pitch,speedAtHalf,depthByHalf,minY,maxWet,peakSlam,maxVy,air,
    clearance,slammed:brace.slammed,skips:hydro.skips,arcs,endX:velocity.x-current.x};
  return {row,trace,xSpeedAtHalf:trace[59][3],entry:hydro.entry};
}

const dive=pool({pitch:-90,down:10}),flop=pool({pitch:0,down:10});
const fast=pool({speed:15,pitch:5}),slow=pool({speed:3,pitch:5});
const drift=pool({speed:15,pitch:5,current:V(4,0,-6)});
const rows=[dive,flop,fast,slow,drift];
if(process.env.POOL_SWEEP)for(const down of [3,5,7])for(const speed of [6,9,12,15,18,21,27])rows.push(pool({speed,pitch:5,duration:5,down}));
console.table(rows.map(({row})=>Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='number'?+v.toFixed(3):v]))));
console.log('Entries',dive.entry?.kind,flop.entry?.kind,fast.entry?.kind);
const error=Math.max(...fast.trace.flatMap((s,i)=>s.map((v,j)=>Math.abs(v-drift.trace[i][j]))));
console.log('Current translation max difference',error);

// Relational checks avoid treating the model's coefficients as calibration.
assert.equal(dive.entry.kind,'dive');
assert.equal(flop.entry.kind,'flat');
assert.ok(!dive.row.slammed&&flop.row.slammed);
assert.ok(dive.row.peakSlam<flop.row.peakSlam);
assert.ok(dive.row.speedAtHalf>flop.row.speedAtHalf);
assert.ok(dive.row.depthByHalf>flop.row.depthByHalf);
assert.ok(fast.row.skips>0&&fast.row.arcs>0&&fast.row.clearance>0&&fast.row.maxVy>0);
assert.ok(fast.row.maxWet<slow.row.maxWet);
for(const trial of [dive,flop,slow]){
  assert.equal(trial.row.arcs,0);
  assert.equal(trial.row.skips,0);
}
assert.ok(error<1e-7,'A uniform current must only translate the trajectory');
assert.equal(drift.row.skips,fast.row.skips);
assert.equal(fast.row.skips,fast.row.arcs,'Grazing skip count must match fully clear arcs');
assert.ok(fast.row.endX<fast.xSpeedAtHalf&&fast.xSpeedAtHalf<fast.row.speed,
  'The body must lose forward momentum to pressure and spray while skipping');
for(const {row} of rows)assert.ok(row.skips<=row.arcs,
  'Every counted skip requires a real dry arc in the pool');
