import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {makeRide,ride} from '../ride.js';
import {recordSuffix,getSetup,setSetup,defaultSetup} from '../conditions.js';
import {locals} from '../lineup.js';
import {softRail,assistedRail} from '../steering.js';
import {fixedStep as dt,simulationHz as hz} from '../clock.js';
import {g} from '../draft.js';

// Time commands relative to actual takeoff. Never force a catch or exit.
// Normalized launches must not share personal bests across starts.
const turns={
  blacks:[36,54,156],swamis:[10,144,276],pipeline:[46,204,324],
  mavericks:[14,186,318],wedge:[10,168,288],teahupoo:[10,168,318],
  jaws:[12,177,297],nazare:[24,252,330]
};
for(const site of breaks.filter(site=>!site.open)){
 setBreak(site.index);
 const start={...defaultSetup(site),gear:'surf',launch:'paddle'};
 const person=name=>locals.find(r=>r.name===name);
 const wedge=site.id==='wedge',local=person(wedge?'Uncle Doug':'Fabriel');
 setSetup(start,true);
 const stock=makeRide(false,local),key=recordSuffix();
 setSetup({...start,startOutside:true},true);
 const single=makeRide(false,local),alt=recordSuffix();
 assert(!single.series&&!getSetup().sets);
 assert(turns[site.id]);
 assert(single.lead>stock.lead&&single.position.z<stock.position.z&&alt!==key);
 setSetup({...start,startOutside:true,sets:true,varied:true},true);
 if(getSetup().sets)assert.notEqual(recordSuffix(),alt);
 else assert.equal(recordSuffix(),alt);
 setSetup({...start,launch:'tow'},true);
 const tow=makeRide(false,local),towKey=recordSuffix();
 setSetup({...start,launch:'tow',startOutside:true},true);
 assert.equal(recordSuffix(),towKey);assert.deepEqual(makeRide(false,local).position,tow.position);
 setSetup({...start,startOutside:true},true);
 // Drifting and one second of Up should both leave a miss, never a wipe.
 for(const span of [0,hz]){
   const s=makeRide(false,local);
   for(let i=0;i<50*hz&&!s.end;i++){
     ride(s,dt,0,i>=5*hz&&i<5*hz+span);
     assert(!s.caughtAt&&!s.inverted&&!s.wipe);
   }
   assert.equal(s.end,'late');
 }
 const [pop,on,off]=turns[site.id];
 let catchTick=-1,before=null,after=0,continuous=0;
 const s=single;
 for(let i=0;i<36*hz&&!s.end;i++){
   const age=catchTick<0?-1:i-catchTick;
   const exit=wedge&&age>=744&&age<852;
   const settle=wedge&&i===2460;
   const up=i>=5*hz&&(!wedge||i<2460&&!exit);
   const turn=(age>=on&&age<off)||exit?site.hand*softRail:0;
   ride(s,dt,assistedRail(s,turn,up,false),up,age===pop||settle,false);
   if(catchTick<0&&s.caughtAt)catchTick=i+1;
   const support=s.stand>=.94&&s.rawLoad>.2*g&&s.railWet>.02&&s.gap<.055&&!s.kick&&!s.inverted;
   if(!s.completedAt)continuous=support?continuous+dt:0;
   else{
     if(before===null){assert(support);before=continuous;}
     if(support)after+=dt;
     if(!wedge&&after>1)break;
   }
 }
 console.log(site.id,{catch:s.caughtAt,split:s.completedAt,before,after,end:s.end,win:s.win?.kind});
 assert(s.caughtAt>5&&s.completedAt>s.caughtAt&&before>0&&after>1&&!s.inverted&&!s.wipe);
 if(wedge)assert(s.win?.kind==='launch'&&s.end==='rest');
 else assert(!s.end);
}
