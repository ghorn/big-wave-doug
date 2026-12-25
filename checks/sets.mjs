// A measured handoff and exact replay through two ordinary keyboard routes.
// No respawn, recentering, phase seek, player steering or catch injection.
import assert from 'node:assert/strict';
import {rideTape} from '../replay.js';
import {ride,makeRide} from '../ride.js';
import {locals} from '../lineup.js';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {defaultSetup,setSetup,recordSuffix} from '../conditions.js';
import {assistedRail,softRail} from '../steering.js';
import {fixedStep as dt} from '../clock.js';
import {section,runout} from '../shape.js';
import {period} from '../wave-set.js';
const site=setBreak(breaks.find(b=>b.id==='swamis').index);
const rider=locals.find(x=>x.name==='Uncle Doug');
const config={...defaultSetup(site),gear:'surf',launch:'paddle'};
setSetup(config,true);
assert.equal(makeRide(false,rider).series,0);
const solo=recordSuffix();
setSetup({...config,sets:true},true);
assert.notEqual(recordSuffix(),solo);
const take=(s)=>{
 const w=s.wake,p=w.history[(w.i+w.history.length-1)%w.history.length];
 return JSON.stringify([s.series,s.t,s.elapsed,s.a,s.position,s.velocity,s.load,s.keel,s.turn,s.stand,
   s.caughtAt,s.distance,s.longestWave,s.setDistance,s.completedAt,s.lastWave,w.i,w.count,p]);
};
for(const route of ['idle','skip','double']){
 const s=makeRide(false,rider),tape=rideTape(),states=new Map(),catches=[];
 tape.reset(s);
 let handoff=0,dv=0,err=0,old;
 const step=i=>{
   const two=route==='double',skip=route==='skip';
   const up=two||skip&&i>=840,tap=two?[714,1168,2808].includes(i):skip&&i===2958;
   const left=two?i>=1937&&i<2206:skip&&i>=1860&&i<2160;
   const right=two?i>=801&&i<1065||i>=2288&&i<2316||i>=2970&&i<3110:
        skip&&(i>=840&&i<1200||i>=3096&&i<3222);
   const back=two?i>=2970&&i<3060:skip&&i>=3096&&i<3192;
   const steer=(+left-+right)*(s.stand?softRail:1);
   tape.record(s,steer,up,tap,back,false);
   ride(s,dt,assistedRail(s,steer,up,back),up,tap,back);
   tape.commit(s);
 };
 const end=route==='idle'?2200:route==='skip'?5160:5040;
 for(let i=0;i<end;i++){
   const before=s.series,caught=s.caughtAt;
   const v=s.velocity.clone(),p=s.position.clone();
   const w=s.wake,point=w.history[(w.i+383)%384];
   step(i);
   if(s.caughtAt&&!caught)catches.push(s.caughtAt);
   if(s.series!==before){
      assert.equal(s.series,2);handoff=i+1;old=s.lastWave;
      dv=s.velocity.distanceTo(v);err=s.position.clone().sub(p).addScaledVector(v,-dt).length();
      const z=s.position.z-waveSpeed()*(s.elapsed-s.lead);
      assert(Math.abs(z-runout(s.a,section(0,s,true)))<1e-6);
      assert(old.tail<.006&&dv<.25&&err<.005);
      assert(w.count>180&&point.rear);
      const q=w.history[(w.i+382)%384];
      assert(!q.rear&&Math.abs(q.t-point.t+period)<1e-8);
   }
   if(i>=1590&&i<2130)states.set(i+1,take(s));
   assert(!s.end);
 }
 assert(handoff&&s.series===2);
 if(route==='idle')assert(!s.caughtAt&&!s.stand);
 if(route==='skip'){assert.equal(catches.length,1);assert(s.completedAt>catches[0]&&s.distance>=175)}
 if(route==='double'){
   assert.equal(catches.length,2);
   assert(catches[0]<old.t&&old.t<catches[1]&&s.stand>.99);
   assert(s.longestWave>10&&s.distance>50);
 }
 let seen=0;
 for(let i=handoff-60;i<=handoff+60;i++){
   assert.equal(take(tape.seek(i).state),states.get(i),route+' tick '+i);
   seen++;
 }
 console.log({route,handoff:old.t,dv,err,catches,distance:s.distance,split:s.completedAt,seen});
}
