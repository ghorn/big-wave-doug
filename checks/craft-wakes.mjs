// Node-only wake geometry checks. The shader and visual fit are reviewed separately.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {profiles,skiRunout,wakePoint,wakeRoom,craftWakes,patrolPath} from '../craft-wake.js';
import {reachPath,windFleet} from '../wind-fleet.js';
import {lineup} from '../traffic.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup} from '../conditions.js';
import {towCourse,releaseTow} from '../equipment.js';

const close=(a,b,e=1e-7)=>assert(Math.abs(a-b)<e,JSON.stringify({a,b,e}));
const straight=(t,speed=13)=>({x:speed*t,z:0,dx:1,dz:0,speed});
const age=5,time=10;
const lead=wakePoint(straight(time-age),age,1,profiles.rescue);
const tail=wakePoint(straight(time-age),age,-1,profiles.rescue);
close(lead.x,tail.x);
close(lead.z,-tail.z);
const tan=(lead.z-.72*profiles.rescue.beam)/(straight(time).x-profiles.rescue.stern-lead.x);
close(tan,1/Math.sqrt(8));
const wedgeDegrees=Math.atan(tan)*180/Math.PI;
const slow=wakePoint(straight(5,5),1,0,profiles.rescue);
const fast=wakePoint(straight(5,13),1,0,profiles.rescue);
assert(fast.half>slow.half&&fast.alpha>slow.alpha);
assert(wakePoint(straight(5,0),1,0,profiles.rescue).alpha===0);
assert(wakePoint(straight(5,13),9,0,profiles.rescue).half>fast.half);
assert(wakePoint(straight(5,13),9,0,profiles.rescue).alpha<fast.alpha);
assert(wakePoint(straight(5,13),profiles.rescue.life,0,profiles.rescue).alpha===0);
// A whole track translated with the water has the same shape.
const current=.95;
const moving=wakePoint(straight(time-age,13+current),age,1,profiles.rescue,current);
close(moving.x-lead.x,current*time);close(moving.z,lead.z);

const exiting={x:23,z:11,dx:.55,dz:Math.sqrt(1-.55**2),speed:12};
const event=skiRunout(exiting,0);
close(event.x,exiting.x);close(event.z,exiting.z);close(event.dx,exiting.dx);close(event.dz,exiting.dz);
for(const t of [0,.3,1.36,2.4,3.4]){
  const h=1e-5,a=skiRunout(exiting,t-h),b=skiRunout(exiting,t+h),p=skiRunout(exiting,t);
  close((b.x-a.x)/(2*h),p.dx*exiting.speed,5e-5);
  close((b.z-a.z)/(2*h),p.dz*exiting.speed,5e-5);
  close(Math.hypot(p.dx,p.dz),1);
}
const turning=skiRunout(exiting,1);
const outer=wakePoint(turning,2,-1,profiles.rescue),inner=wakePoint(turning,2,1,profiles.rescue);
assert(turning.turnRate>0&&outer.alpha>inner.alpha&&outer.half>inner.half);
const oldLeft=wakePoint(skiRunout(exiting,-.3),3.4,1,profiles.rescue);
const wrong=wakePoint({x:oldLeft.x,z:oldLeft.z,dx:-1,dz:0,speed:12},3.4,1,profiles.rescue);
assert(Math.hypot(oldLeft.x-wrong.x,oldLeft.z-wrong.z)>10);
const mock={driver:{x:-27,z:29,vx:3.6,vz:5.6,ax:11.2,az:3,duration:3.8,length:14},
  elapsed:4.6,position:new T.Vector3(8,3,14),velocity:new T.Vector3(14,0,8),rope:{}};
const approach=towCourse(mock,2);
releaseTow(mock);
assert.equal(mock.driver,null);
assert.equal(mock.rope,null);
assert.deepEqual(towCourse(mock,2,mock.towExit.wakeDriver),approach);

const meshScene=new T.Scene(),draw=craftWakes(meshScene,1,'Test craft wake');
const mesh=meshScene.getObjectByName('Test craft wake');
const position=mesh.geometry.attributes.position;
const gain=mesh.geometry.attributes.wakeGain;
const height=(x,z)=>.17*Math.sin((x+2*z)*.14);
function submit(view,stop=Infinity,t=10,room=null){
  draw.add(straight,t,(x,z)=>height(x+view.x,z+view.z),view,profiles.rescue,{to:stop,room});
  return draw.draw();
}
const zero={x:0,z:0},shift={x:43,z:-17};
// Repeat the coarse prototype budget at its actual sampling resolution.
draw.add(straight,10,height,zero,{...profiles.rescue,step:.64,soft:false});
const coarse=draw.draw();
assert(coarse.triangles>0&&coarse.probes<=19*6);
// In the rescue-only high detail pass, at most 33 stations × 3 strips
// × 3 height probes. Preserve the original 432-probe render budget even
// including the separate 42 short-spray samples.
const steady=submit(zero);
assert(steady.triangles>0&&steady.probes<=33*3*3);
assert(steady.probes+42<432);
const cap=mesh.geometry.attributes.wakeCaps;
for(let i=0;i<steady.vertices;i++)assert(cap.getX(i)>=0&&cap.getY(i)>=0);
assert.equal(cap.getX(0),0);
assert.equal(cap.getY(steady.vertices-1),0);
const before=position.array.slice(0,3*steady.vertices);
const strengths=gain.array.slice(0,4*steady.vertices);
assert.deepEqual(steady,submit(shift));
for(let k=0;k<before.length;k+=3){
  close(before[k]-position.array[k],shift.x,2e-5);
  close(before[k+1]-position.array[k+1],0);
  close(before[k+2]-position.array[k+2],shift.z,2e-5);
}
assert.deepEqual(gain.array.slice(0,4*steady.vertices),strengths);
const coast=submit(zero,8,12);
assert(coast.triangles>0&&coast.triangles<steady.triangles,'Wake should persist after emission ceases');
assert.equal(submit(zero,8,19).triangles,0);
assert.equal(mesh.visible,false);
const guarded=submit(zero,Infinity,10,()=>0);
assert.equal(guarded.triangles,0);
assert.equal(guarded.probes,0);
const line=[{x:90,z:-6},{x:90,z:6}];
const cut=submit(zero,Infinity,10,(x,z)=>wakeRoom(x,z,line,4));
assert(cut.triangles>0&&cut.triangles<steady.triangles);
for(let i=0;i<cut.vertices;i++)assert(wakeRoom(position.getX(i),position.getZ(i),line,4)>0);

const boundaryCount=300;
for(const site of breaks.filter(b=>!b.open)){
  for(let seed=0;seed<boundaryCount;seed++)for(const tow of [true,false]){
    for(const craft of lineup(site.id,seed,tow).filter(p=>p.kind==='ski')){
      const before=patrolPath(craft,4,0),after=patrolPath(craft,4,20);
      assert(Math.abs(before.x)>=24&&Math.abs(after.x)>=Math.abs(before.x));
    }
  }
}
setBreak(breaks.find(b=>b.id==='third').index);
const weather=defaultSetup().weather;
const sample=reachPath(2,3,17,weather);
const prior=reachPath(2,3,16.9999,weather),next=reachPath(2,3,17.0001,weather);
close(Math.hypot(next.x-prior.x,next.z-prior.z)/.0002,sample.speed,1e-7);
const harbor=new T.Scene(),fleet=windFleet(harbor);
fleet({elapsed:7,weather,position:new T.Vector3()},'third',.65);
const harborWake=harbor.getObjectByName('Wind fleet trails');
assert(harborWake.visible&&harborWake.geometry.drawRange.count>0);
const tracks=harbor.children.filter(o=>o.name==='Wind fleet trails');
assert.equal(tracks.length,1);
fleet({elapsed:7,weather:{...weather,wind:0},position:new T.Vector3()},'third',.65);
assert.equal(harborWake.visible,false);
console.log(JSON.stringify({kelvinDegrees:wedgeDegrees,steady,coast,cut,
  testedPatrolSeedPairs:8*boundaryCount*2,openWakeBatched:true},null,2));
