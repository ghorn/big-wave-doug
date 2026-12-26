// The launch/impact tape uses the original Quick station.
import {setSetup} from '../conditions.js';
import assert from 'node:assert/strict';
import {jetPatch,footprint,retireJet} from '../jet-feedback.js';
import {breaks,setBreak} from '../breaks.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {assistedRail,softRail,forecast} from '../steering.js';
import {energy} from '../dynamics.js';
import {jetLoad} from '../lip.js';
import {Vector3} from '../vendor/three.module.min.js';
import {rideTape} from '../replay.js';
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const plus=(a,b)=>a.map((x,i)=>x+b[i]);
const minus=(a,b)=>a.map((x,i)=>x-b[i]);
const norm=a=>Math.hypot(...a);
const close=(a,b,eps=1e-9)=>assert(Math.abs(a-b)<eps,`${a} vs ${b}`);
const flux=2600; // kg/(s m). A deliberately simple uniform material strip.
const mass=88;
const support={u:.21,release:.025};
const grid={width:.10,release:.012,capacity:512,lifetime:4};
const fine={...grid,width:grid.width/2,release:grid.release/2};
const shifted={...grid,shiftX:grid.width*.43,shiftT:grid.release*.37};
const fineShifted={...fine,shiftX:fine.width*.43,shiftT:fine.release*.37};
function totalWater(state){
  let p=state.exported;
  for(const cell of state.cells.values())p=plus(p,cell.p);
  return p;
}
function slab(shift,grid){
  const ambient=plus([0,-4,7],shift);
  let v=plus([-.2,0,0],shift),state,worst=0,power=0;
  const init=v;
  for(let i=0;i<200;i++){
    const t=i/360,dt=1/360,patch=jetPatch(state,t,grid);
    const j=[[-.03,.011,90],[.07,.017,110]];
    const loads=j.map(([u,t,rate])=>{
      const stencil=patch.stencil(u,t,flux,support);
      const relative=minus(plus(stencil.velocity,ambient),v);
      return {stencil,relative,rate,ambient};
    });
    const damping=loads.reduce((a,x)=>a+x.rate*(1/mass+x.stencil.inverseMass),0);
    const gain=dt/(1+dt*damping);
    const before=JSON.stringify(state&&[...state.cells.entries()]);
    const next=patch.commit(loads,gain);
    assert.equal(JSON.stringify(state&&[...state.cells.entries()]),before);
    const u=plus(v,next.impulse.map(x=>x/mass));
    const solid=.5*mass*(dot(u,u)-dot(v,v));
    const water=next.ambientWork+next.perturbationWork;
    power+=solid+water;
    assert(solid+water<=1e-9);
    close(norm(plus(totalWater(next),next.riderTotal)),0);
    worst=Math.max(worst,norm(plus(next.impulse,next.reaction)));
    v=u;
    state=next;
  }
  // Labels pass out of the local flight envelope. The exported ledger
  // retains counter-momentum but may not re-enter later packets.
  const clean=jetPatch(state,5,grid).commit([],0);
  assert.equal(clean.cells.size,0);
  close(norm(plus(totalWater(clean),state.riderTotal)),0);
  const changed=jetPatch(state,.6,grid).stencil(-.03,.011,flux,support);
  const far=jetPatch(state,.6,grid).stencil(3,.011,flux,support);
  assert(norm(changed.velocity)>.1);
  assert.equal(norm(far.velocity),0);
  return {v:minus(v,init),power,worst,near:changed.velocity,far:far.velocity,state};
}
const a=slab([0,0,0]),b=slab([4,-2,3]);
close(norm(minus(a.v,b.v)),0);
close(a.power,b.power,1e-8);
for(const cells of [grid,shifted,fine,fineShifted]){
  const test=slab([0,0,0],cells),check=slab([4,-2,3],cells);
  close(norm(minus(test.v,check.v)),0);
  close(test.power,check.power,1e-8);
  console.log('uniform sheet',JSON.stringify({grid:cells,...test,state:undefined}));
}
const tiny={width:.4,release:.06,capacity:3,lifetime:1};
let short;
for(let i=0;i<22;i++){
  const p=jetPatch(short,i*.018,tiny);
  const stencil=p.stencil(i*.53,.011,flux,support);
  short=p.commit([{stencil,rate:80,relative:[1,1,2],ambient:[0,-4,2]}],.003);
  assert(short.cells.size<=tiny.capacity);
  close(norm(plus(totalWater(short),short.riderTotal)),0);
}
assert(norm(short.exported)>0);
console.log('capacity',short.cells.size,'exported impulse',short.exported);
// Exact normalizer, clipped support, bounded physical extent and an epoch
// reuse probe. The actual set-handoff test is in set-isolation.mjs.
const ellipsoid={nose:{x:1,y:0,z:0},across:{x:0,y:0,z:1},normal:{x:0,y:1,z:0},
  halfLength:.22,halfBeam:.29};
const parcel={vy:-5,stretch:4};
const upright=footprint(parcel,.115,ellipsoid);
close(upright.u,.22);
close(upright.release,Math.hypot(.29*4,.115*5)/41);
for(const setting of [grid,shifted,fine,fineShifted]) {
  const first=jetPatch(null,.011,setting,1,0);
  const stencil=first.stencil(.019,.011,flux,{...support,first:.001,last:.031});
  close(stencil.weights.reduce((sum,w)=>sum+w.w,0),1);
  assert(stencil.weights.length>4);
  const state=first.commit([{stencil,rate:80,relative:[1,1,2],ambient:[0,-4,2]}],.003);
  assert(norm(jetPatch(state,.02,setting,1).stencil(.019,.011,flux,{...support,first:.001,last:.031}).velocity)>0);
  assert.equal(norm(jetPatch(state,15.02,setting,2,15).stencil(.019,.011,flux,support).velocity),0);
  assert.equal(norm(jetPatch(state,.02,setting,2,0).stencil(.019,.011,flux,support).velocity),0);
  const retired=retireJet(state);
  assert.equal(retired.cells.size,0);
  close(norm(plus(totalWater(retired),retired.riderTotal)),0);
  assert(state.cells.size>0);
}
// In a uniform sheet, ∫(3/4R · (1 − (x/R)²))² dx = 3/(5R).
// The product kernel therefore has a known infinite-resolution donor mass.
const limit=.36/(support.u*support.release*flux);
const massCheck=[];
for(const [name,setting] of [
  ['nominal',grid],['shifted',shifted],['half',fine],['half shifted',fineShifted],
  ['quarter',{...fine,width:fine.width/2,release:fine.release/2}],
]){
  const value=jetPatch(undefined,0,setting).stencil(-.031,.011,flux,support).inverseMass;
  assert(value<limit);
  massCheck.push({name,value,error:(limit-value)/limit});
}
assert(massCheck[4].value>massCheck[2].value&&massCheck[2].value>massCheck[0].value);
console.log('constant physical donor footprint',JSON.stringify({limit,tests:massCheck}));

// Passive exchange with coupled deck yaw and directly opposed reactions.
// Keep ambient, geometry, force lever and material footprint frozen here.
function rotatingDeck(shift){
  const ambient=plus([.7,-5,7],shift), inertia=25, dt=1/360;
  const plan=[{u:-.065,t:.011,rate:110,lever:[.2,.3,-.8]},
    {u:.05,t:.017,rate:85,lever:[-.4,.1,.6]}];
  let v=plus([1,0,1],shift),yaw=.7,state,work=0,worst=-Infinity;
  for(let i=0;i<200;i++){
    const patch=jetPatch(state,i*dt,grid);
    const contacts=plan.map(hit=>{
      const stencil=patch.stencil(hit.u,hit.t,flux,support);
      const solid=plus(v,hit.lever.map(x=>x*yaw));
      return {...hit,stencil,ambient,relative:minus(plus(ambient,stencil.velocity),solid)};
    });
    const mobility=contacts.reduce((sum,hit)=>sum+hit.rate*
      (1/mass+dot(hit.lever,hit.lever)/inertia+hit.stencil.inverseMass),0);
    const gain=dt/(1+dt*mobility);
    const next=patch.commit(contacts,gain);
    const torque=contacts.reduce((sum,hit)=>sum+gain*hit.rate*dot(hit.lever,hit.relative),0);
    const u=plus(v,next.impulse.map(x=>x/mass)),spin=yaw+torque/inertia;
    const riderWork=.5*mass*(dot(u,u)-dot(v,v))+.5*inertia*(spin*spin-yaw*yaw);
    const pairWork=riderWork+next.ambientWork+next.perturbationWork;
    assert(pairWork<=1e-9);
    close(norm(plus(totalWater(next),next.riderTotal)),0);
    work+=pairWork;
    worst=Math.max(worst,pairWork);
    v=u;yaw=spin;state=next;
  }
  return {v:minus(v,shift),yaw,work,worst};
}
const still=rotatingDeck([0,0,0]),moving=rotatingDeck([4,-2,3]);
close(norm(minus(still.v,moving.v)),0);
close(still.yaw,moving.yaw);
close(still.work,moving.work,1e-8);
console.log('passive jet exchange with yaw',JSON.stringify(still));
// --prior-turn runs the old collision attempt with the same assertions.
// That line now clears the reflected lip before the hard landing.
const oldTurn=process.argv.includes('--prior-turn');
// Catch the opposing jet 28 ticks earlier. The launch control keeps
// its original line, and the same input is used for every feedback grid.
const frames=[];
function ran(clear,enabled,grid){
  setBreak(breaks.find(b=>b.id==='wedge').index);
  setSetup({gear:'surf',launch:'paddle',startOutside:false},true);
  const s=makeRide(false,locals[3]);
  s.jetFeedbackEnabled=enabled;
  if(grid)s.jetFeedbackGrid=grid;
  const path=[];
  const tape=enabled&&!clear&&!grid?rideTape(4):null;
  tape?.reset(s);
  const normal=new Vector3(0,1,0);
  let impulse=0,loss=0,first=0,last=0,residual=0,cellPeak=0,maxDelta=0,nearResidual=0;
  let checked=false,prior,forceChecks=0,peakPositiveWork=0,oldWork=0,responseSample=null;
  for(let i=0;i<2300&&!s.end;i++){
    const climb=clear&&s.distance>=62;
    const turn=clear||oldTurn ? i>=863&&i<983 : i>=835&&i<955;
    const dir=turn||climb&&!s.win?1:0;
    const before=energy(s.position,s.velocity,s),command=dir*s.handedness*(s.stand?softRail:1);
    tape?.record(s,command,!climb,i===618,turn,false);
    ride(s,1/120,assistedRail(s,command,!climb,turn),!climb,i===618,turn);
    tape?.commit(s);
    path.push([s.position.toArray(),s.velocity.toArray(),s.turn,s.angular,s.distance,s.end]);
    const work=Object.values(s.work).reduce((a,b)=>a+b,0);
    const workError=Math.abs(energy(s.position,s.velocity,s)-before-work);
    residual=Math.max(residual,workError);
    if(!s.jetImpulse)continue;
    first||=s.elapsed;last=s.elapsed;impulse+=s.jetImpulse;loss+=s.jetLoss;
    if(!enabled)continue;
    const cells=s.jetFeedback;
    assert(cells);
    const args=[s.elapsed-s.lead,s.position,s.velocity,normal,1/120,!!s.railWet];
    const memory=jetLoad(s,...args);
    const single=jetLoad({...s,jetFeedback:undefined},...args);
    if(memory&&single){
      const change=single.force.length()-memory.force.length();
      if(!responseSample||Math.abs(change)>Math.abs(responseSample.change)){
        responseSample={t:s.elapsed,change,rate:[single.rate,memory.rate],
          wet:[single.wet,memory.wet],force:[single.force.length(),memory.force.length()]};
      }
    }
    cellPeak=Math.max(cellPeak,cells.cells.size);
    for(const {m,p} of cells.cells.values())maxDelta=Math.max(maxDelta,norm(p)/m);
    nearResidual=Math.max(nearResidual,norm(plus(totalWater(cells),cells.riderTotal)));
    const pair=cells.riderWorkTotal+cells.ambientTotal+cells.perturbationTotal;
    peakPositiveWork=Math.max(peakPositiveWork,pair-oldWork);
    oldWork=pair;
    if(!checked){
      const data=JSON.stringify([...cells.cells.entries()]);
      assert(Number.isFinite(forecast(s,softRail,false,false,12)));
      assert.equal(s.jetFeedback,cells);
      assert.equal(JSON.stringify([...cells.cells.entries()]),data);
      checked=true;
    }
    if(prior!==cells)forceChecks++;
    prior=cells;
  }
  const state=s.jetFeedback;
  if(tape){
    assert(responseSample&&responseSample.change>0);
    const over=Math.round(last*120);
    assert(over>tape.first+12);
    const record=tape.seek(over);
    assert(record.state.jetFeedback?.cells.size>0);
    const sequence=tape.seek(over-11);
    assert.deepEqual(tape.seek(over,sequence).state.jetFeedback,record.state.jetFeedback);
    for(let i=over-8;i<=over+10;i+=3){
      const replayed=tape.seek(i).state;
      const actual=[replayed.position.toArray(),replayed.velocity.toArray(),replayed.turn,replayed.angular,
        replayed.distance,replayed.end];
      assert.deepEqual(actual,path[i-1]);
    }
  }
  const report={clear,enabled,grid,impulse,loss,first,last,residual,cellPeak,maxDelta,nearResidual,forceChecks,
    pairWork:oldWork,peakPositiveWork,responseSample,maxSourceResidual:state?.maxSourceResidual,riderWork:state?.riderWorkTotal,ambientWork:state?.ambientTotal,
    perturbationWork:state?.perturbationTotal,riderImpulse:state?.riderTotal,waterMomentum:state&&totalWater(state),
    win:s.win,end:s.end,distance:s.distance,cause:s.cause};
  console.log('Wedge',JSON.stringify(report));
  assert(s.completedAt&&residual<1e-6);
  assert(nearResidual<1e-8);
  assert(!state||state.maxSourceResidual<1e-10);
  if(clear)assert(!impulse&&!state&&s.win?.kind==='launch');
  else assert(impulse>0&&first<last&&!s.win);
  frames.push(path);
}
ran(false,false);
ran(false,true);
ran(true,false);
ran(true,true);
assert.deepEqual(frames[2],frames[3]);
const i=frames[0].findIndex((row,i)=>JSON.stringify(row)!==JSON.stringify(frames[1][i]));
assert(i>600&&i<frames[0].length-1);
console.log('first different trajectory tick',i+1);
for(const setting of [shifted,fine,fineShifted])ran(false,true,setting);
