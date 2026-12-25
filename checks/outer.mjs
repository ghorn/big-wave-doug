import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {makeRide,ride} from '../ride.js';
import {recordSuffix,getSetup,setSetup,defaultSetup} from '../conditions.js';
import {locals} from '../lineup.js';
import {softRail,assistedRail} from '../steering.js';
import {fixedStep as dt} from '../clock.js';

const fabriel=locals.find(r=>r.name==='Fabriel');
for(const spot of ['pipeline','swamis','blacks','nazare']){
 const site=setBreak(breaks.find(b=>b.id===spot).index);
 const stock=defaultSetup(site);
 setSetup(stock,true);
 assert(!getSetup().startOutside);
 const solo=makeRide(false,fabriel);
 setSetup({...stock,sets:true},true);
 const normal=makeRide(false,fabriel),suffix=recordSuffix();
 assert.equal(normal.lead,solo.lead);
 setSetup({...stock,sets:true,startOutside:true},true);
 const s=makeRide(false,fabriel);
 if(spot==='nazare'){
   // Keep the paddle preference while towing. It cannot change a tow start.
   assert(getSetup().startOutside&&!getSetup().sets&&!getSetup().varied);
   assert.deepEqual(s.position,normal.position);
   assert.equal(recordSuffix(),suffix);
   assert.equal(s.lead,normal.lead);
   continue;
 }
 assert.notEqual(recordSuffix(),suffix);
 assert(s.lead>normal.lead&&s.position.z<normal.position.z);
 for(const varied of [true,false]){
   setSetup({...stock,sets:true,startOutside:true,varied},true);
   const pipe=spot==='pipeline',swami=spot==='swamis';
   const idle=makeRide(false,fabriel),first=makeRide(false,fabriel);
   const [start,stop,pop]=pipe?[1.7,2.7,.38]:swami?[1.2,2.3,.08]:[.45,1.3,.30];
   for(let i=0;i<(pipe?54:36)/dt;i++){
     if(!swami||i<25/dt)ride(idle,dt,0,false);
     assert(!idle.caughtAt&&!idle.lastWave?.caught&&!idle.end);
     if(first.completedAt)continue;
     const t=first.caughtAt?first.elapsed-first.caughtAt:-1;
     const up=!swami||i>=5/dt;
     const steer=t>=start&&t<stop?site.hand*softRail:0;
     ride(first,dt,assistedRail(first,steer,up,false),up,t>=pop&&!first.stand,false);
     assert(!first.end);
   }
   assert(idle.series>=(pipe?4:swami?2:3));
   console.log(spot,{varied,idle:idle.series,first:first.caughtAt,split:first.completedAt,member:first.series});
   assert(first.series===1&&first.completedAt&&first.stand>.9);
 }
}

// The tutorial deliberately waits five seconds. A new player responding
// then should still have a real first wave, not a free passive catch.
setBreak(breaks.find(b=>b.id==='pipeline').index);
setSetup({sets:true,startOutside:true,varied:true,gear:'surf',launch:'paddle'},true);
for(const name of ['Fabriel','Elsa','Old Fat Laird']){
 const s=makeRide(false,locals.find(r=>r.name===name));
 for(let i=0;i<30/dt&&!s.completedAt&&!s.end;i++){
   const up=i>=5/dt,t=s.caughtAt?s.elapsed-s.caughtAt:-1;
   ride(s,dt,assistedRail(s,t>=1.7&&t<2.7?softRail:0,up),up,t>=.38&&!s.stand);
 }
 console.log(name,'after cue',s.caughtAt-5,s.completedAt);
 assert(s.series===1&&s.caughtAt>5&&s.completedAt&&s.stand>.9&&!s.end);
}

for(const site of breaks.filter(b=>b.open)){
 setBreak(site.index);
 setSetup({...defaultSetup(site),sets:true,startOutside:true},true);
 assert(!getSetup().startOutside&&!getSetup().sets);
}
