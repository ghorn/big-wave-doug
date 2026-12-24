import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {locals} from '../lineup.js';
import {makeDoll} from '../ragdoll.js';

// Drive the actual solver through hard bottom contacts, including upside
// down. Repeat with warm-water meshes and interleave protected riders with
// other riders so a stale Wasm chain layout cannot silently bypass the guard.
const protectedRiders=new Set(['Savannah','Eleanor','Elsa']);
const V=(...xyz)=>new T.Vector3(...xyz);
let trials=0,protectedTrials=0;
for(const tropical of [false,true])for(const inverted of [false,true]){
  const riders=locals.map(({name},i)=>{
    const rider=createDoug(T,i,tropical),{rig}=rider;
    assert.equal(rig.group.name,name);
    rider.update({t:2,stand:1});
    rig.group.position.y=2;
    rig.group.rotation.z=inverted?Math.PI:0;
    const doll=makeDoll(T,rig,V(2,-12,0),V());
    const {hip,ribs,skull,cage,particles,chains}=doll;
    const sockets=chains.map(c=>c.root);
    const core=[hip,ribs,skull,...cage];
    const intact=protectedRiders.has(name);
    function tick(){
      doll.step(1/120,(p,dt)=>p.v.y-=9.81*dt,()=>0);
      doll.draw();
      assert.ok(doll.lost.every(l=>l.part==='arm'||l.part==='leg'),name);
      assert.equal(particles.length,15+doll.lost.length,name);
      for(const p of core)assert.equal(particles[p.id],p);
      // Check the rendered neck and pelvis as well as the breakaway log.
      assert.ok(rig.pelvis.position.distanceTo(rig.chest.position)<1e-6,name);
      const neck=V(0,.495,.008).applyQuaternion(rig.chest.quaternion).add(rig.chest.position);
      assert.ok(neck.distanceTo(rig.head.position)<.23,name);
      if(!intact)return;
      assert.equal(doll.lost.length,0,name);
      for(const [i,c] of chains.entries()){
        assert.equal(c.root,sockets[i]);
        assert.ok(!c.loose,name);
        const shoulder=V(c.side.s*.209,.44,.009).applyQuaternion(rig.chest.quaternion).add(rig.chest.position);
        const hip=V(c.side.s*.096).applyQuaternion(rig.pelvis.quaternion).add(rig.pelvis.position);
        assert.ok(c.leg?c.side.thigh.position.distanceTo(hip)<1e-6:c.side.upper.position.distanceTo(shoulder)<1e-6,name);
      }
    }
    function verify(){
      assert.ok(doll.peakHit>10,name+' should still register a hard bottom impact');
      if(intact)protectedTrials++;
      else assert.deepEqual([...new Set(doll.lost.map(l=>l.part))].sort(),['arm','leg'],name);
      trials++;
    }
    return {tick,verify};
  });
  for(let k=0;k<120;k++)for(const rider of riders)rider.tick();
  for(const rider of riders)rider.verify();
}
console.log(trials+' hard impacts, '+protectedTrials+' protected. All head and torso attachments intact.');
