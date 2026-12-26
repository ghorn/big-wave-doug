import {mass} from '../draft.js';
import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {wetTubeWidth,dragContacts} from '../wing-contact.js';
import {makeRide,ride} from '../ride.js';
import {assistedRail,forecast,softRail} from '../steering.js';
import {fixedStep} from '../clock.js';
import {rideTape} from '../replay.js';
import {setSetup,defaultSetup,seaHeight,seaContactSamples,seaSample} from '../conditions.js';
import {breaks,setBreak} from '../breaks.js';
import {locals} from '../lineup.js';
import {tipCapacity} from '../wing-splash.js';
import {energy} from '../dynamics.js';

const close=(a,b,tol=1e-10)=>assert(Math.abs(a-b)<tol,`${a} vs ${b}`);
function manufactured(){
  const axis=new V(1,0,0),n=new V(0,1,0),f=new V(0,0,1),radius=.04;
  close(wetTubeWidth(radius,-radius,n,axis,f),0);
  close(wetTubeWidth(radius,0,n,axis,f),radius);
  close(wetTubeWidth(radius,radius,n,axis,f),2*radius);
  close(wetTubeWidth(radius,0,n,axis,n),2*radius);
  const dt=fixedStep,velocity=new V(0,0,7),center=new V(.20,1,0);
  const now=[{center,radius,axis,length:.30}];
  const materialVelocity=()=>velocity.clone();
  const sample=(depth,flow=new V())=>()=>({normal:n,depth,velocity:flow});
  assert.equal(dragContacts(now,new V(),88,18,dt,sample(-radius),materialVelocity),null);
  assert.equal(dragContacts(now,new V(),88,18,dt,sample(.02,velocity),materialVelocity),null);
  const p=dragContacts(now,new V(),88,18,dt,sample(.02),materialVelocity);
  close(p.area,.30*.06);
  close(p.force.x,0);
  close(p.force.y,0);
  const moment=center.clone().cross(p.force);
  close(moment.distanceTo(p.moment),0);
  const work=p.force.dot(velocity)*dt+
    .5*dt*dt*(p.force.lengthSq()/88+p.moment.y**2/18);
  assert(work<0&&p.force.dot(velocity)<0);
  close(p.loss,-p.force.dot(velocity));
  close(wetTubeWidth(radius,-radius+1e-7,n,axis,f),1e-7);
  return {width:p.area/.30,force:p.force.toArray(),moment:p.moment.toArray(),scale:p.scale,work};
}

function physicalState(s){
  return [s.position.toArray(),s.velocity.toArray(),s.turn,s.angular,s.gap,s.foilPitch,
    s.foilBank,s.foilForward,s.deckG,s.footGap,s.flagged,s.end,
    s.aimTarget?.toArray(),s.loadTarget?.toArray()];
}
// A diagonal rear-thumb stroke in Assist. This drives the ordinary
// actuator, never the animated joint or an artificial downward impulse.
const elsa=locals.find(r=>r.name==='Elsa');
const site=setBreak(breaks.find(b=>b.id==='crissy').index);
const indices=[12,143,672,689,697,714,731,763,795,965];
function lap(deepFlight,tipDrag,flag=false){
  setSetup({...defaultSetup(site),deepFlight,tipDrag},true);
  const s=makeRide(false,elsa),tape=rideTape(10),samples=new Map();
  assert.equal(!!s.wingCatch,tipDrag);
  assert.equal(!!s.highFoil,!deepFlight);
  s.inspectGripLoad=true;
  tape.reset(s);
  let count=0,peak=0,loss=0,peakDrops=0,maxError=0,maxGripError=0,first=null,last=null;
  const state=s=>[physicalState(s),s.wingWater,s.wake.tip];
  for(let i=0;i<1080&&!s.end;i++){
    const back=flag&&i>=715?false:.78125;
    s.cantStick=i>=480&&i<840&&back?-1:0;
    s.pitchStick=0;
    if(flag&&i===715){
      s.flagged=true;s.pullTime=s.grabPump=s.strokeTime=0;s.backHeld=false;
    }
    if(i===714&&tipDrag){
      const prior=structuredClone(state(s));
      assert(Number.isFinite(forecast(s,.13,false,back,12)));
      assert.deepEqual(structuredClone(state(s)),prior);
    }
    const before=energy(s.position,s.velocity,s);
    tape.record(s,0,false,false,back,false);
    ride(s,fixedStep,assistedRail(s,0,false,back),false,false,back);
    tape.commit(s);
    const delta=energy(s.position,s.velocity,s)-before;
    maxError=Math.max(maxError,Math.abs(delta-Object.values(s.work).reduce((sum,x)=>sum+x,0)));
    if(indices.includes(i+1))samples.set(i+1,state(s));
    const wet=s.wingWater;
    if(!wet)continue;
    assert(tipDrag&&wet.scale>0&&wet.scale<=1&&wet.area>0);
    let consumed=0;
    const F=new V(),M=new V();
    for(const r of wet.receipts){
      assert(r.force.dot(r.relative)<0);
      consumed-=wet.scale*r.force.dot(r.relative);
      F.addScaledVector(r.force,wet.scale);
      M.addScaledVector(r.arm.clone().cross(r.force),wet.scale);
    }
    close(F.distanceTo(wet.force),0);close(M.distanceTo(wet.moment),0);
    close(consumed,wet.loss);
    const {last:g,workJ:work}=s.gripLoad;
    maxGripError=Math.max(maxGripError,g.momentClosureNm);
    close(work.waterTranslation,(s.work.wingWater||0)*(s.board.kg||mass),1e-8);
    close(Math.hypot(...g.waterN),F.length());
    close(Math.hypot(...g.waterMomentNm),M.length());
    peak=Math.max(peak,F.length());
    first??=s.elapsed;last=s.elapsed;count++;
    loss+=fixedStep*wet.loss;
    peakDrops=Math.max(peakDrops,s.wake.tip?.length??0);
  }
  assert(!s.end&&s.gap>0&&!s.wingWater);
  assert(maxError<1e-7);
  assert(peakDrops<=tipCapacity);
  for(const d of s.wake.tip??[])close(d.y,seaHeight(d.x,d.z,d.t,s.weather)+.02);
  for(const [tick,expected] of samples)
    assert.deepEqual(state(tape.seek(tick).state),expected,'wet replay tick '+tick);
  assert(maxGripError<1e-8);
  return {maxGripError,peak,count,first,last,loss,maxError,peakDrops,samples};
}
const width=manufactured();
const dry=lap(false,false),high=lap(false,true),deep=lap(true,true),saved=lap(false,true,true);
assert(!dry.peakDrops&&!dry.count&&high.peakDrops&&high.loss&&deep.loss);
assert.deepEqual(dry.samples.get(672)[0],high.samples.get(672)[0]);
assert.notDeepEqual(dry.samples.get(731)[0],high.samples.get(731)[0]);
assert.deepEqual(high.samples.get(714),saved.samples.get(714));
assert(saved.loss<high.loss&&saved.count<high.count);
const centers=Array.from({length:22},(_,i)=>new V(i-100,0,2*i));
const weather=defaultSetup(site).weather;
for(const t of [0,5.7,13.8]){
  const grid=seaContactSamples(centers,t,weather);
  centers.forEach(({x,z},i)=>{
    const {y,dx,dz}=seaSample(x,z,t,weather);
    assert.deepEqual([...grid.subarray(i*5+2,i*5+5)],[y,dx,dz]);
  });
}
console.log(JSON.stringify({width,dry,high,deep,saved,exactSeeks:indices.length*4},(k,v)=>k==='samples'?undefined:v));

// Compare the *same* four-axis turn with and without the wet rig and
// sliding sole. A lateral slip must come from the deck solution.
function turn(tipDrag,freeDeck,release=false){
  setSetup({...defaultSetup(site),tipDrag,freeDeck},true);
  const s=makeRide(false,elsa);
  const tape=rideTape(12);
  const snapshots=new Map();
  const key=s=>[...physicalState(s),s.soleFore,s.soleLeft,s.footDrift?.toArray(),s.cause];
  let wet=0,slip=0,peak=0;
  tape.reset(s);
  for(let i=0;i<1200&&!s.end;i++){
    const carve=i>=624&&i<804;
    if(release&&i===824){
      s.flagged=true;s.pullTime=s.grabPump=s.strokeTime=0;s.backHeld=false;
    }
    const back=s.flagged?false:.78125;
    s.cantStick=i>=480&&i<840&&back?-1:0;
    s.pitchStick=carve?-.625:0;
    const steer=carve?softRail:0;
    tape.record(s,steer,false,false,back,false);
    ride(s,fixedStep,assistedRail(s,steer,false,back),false,false,back);
    tape.commit(s);
    if(s.wingWater){
      wet++;
      peak=Math.max(peak,s.wingWater.force.length());
    }
    slip=Math.max(slip,Math.hypot(s.soleFore||0,s.soleLeft||0));
    if((i>=798&&i<870&&i%7===0)||s.end)snapshots.set(i+1,key(s));
  }
  for(const [i,value] of snapshots)assert.deepEqual(key(tape.seek(i).state),value,'slide replay '+i);
  return {wet,peak,slip,end:s.end,kind:s.cause?.kind,elapsed:s.elapsed};
}
const control=turn(false,true),planted=turn(true,false),held=turn(true,true),flagged=turn(true,true,true);
console.log(JSON.stringify({control,planted,held,flagged}));
assert(!control.wet&&!control.end&&planted.wet&&!planted.end);
assert(held.wet&&held.slip>control.slip&&held.kind==='missedDeck');
assert(flagged.wet&&flagged.slip<held.slip&&!flagged.end);
