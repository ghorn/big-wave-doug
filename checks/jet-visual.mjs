// The launch/impact tape uses the original Quick station.
import {setSetup} from '../conditions.js';
import assert from 'node:assert/strict';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {assistedRail,softRail,forecast} from '../steering.js';
import {rideTape} from '../replay.js';
import {jetPatch,retireJet} from '../jet-feedback.js';
import {feedbackSampleBudget,integratedSlip,makeJetSkin,stageJetVisual} from '../jet-visual.js';
import {plunge} from '../plunge.js';
import {makeFoam} from '../foam.js';
import {period} from '../wave-set.js';
import {sprayState,preparePeel} from '../spray-state.js';
import {seededRandom} from '../random.js';
import {wasm} from '../native.js';

const view=(address,n)=>new Float32Array(wasm.memory.buffer,address,n);
const probe=(u,release,born)=>Array.from(new Float64Array(wasm.memory.buffer,
  wasm.spray_feedback_probe(u,release,born),3));
const norm=v=>Math.hypot(...v);
const near=(a,b,eps=1e-7)=>assert(norm(a.map((x,i)=>x-b[i]))<eps,JSON.stringify({a,b}));
const settings={width:.1,release:.012,capacity:512,lifetime:4,shiftX:.043,shiftT:.00444};
const u=settings.shiftX+.5*settings.width,label=settings.shiftT+.5*settings.release;
const impact=(prior,now,relative)=>{
  const patch=jetPatch(prior,now,settings,1,0,true);
  const stencil=patch.stencil(u,label,2500,{u:.031,release:.004});
  assert.equal(stencil.weights.length,1);
  return patch.commit([{stencil,rate:300,relative,ambient:[0,-4,8]}],1/360);
};
const before=impact(undefined,.2,[-2,1,-1]);
const after=impact(before,.21666666666666,[-1,-2,2]);
const expected=state=>{
  const {p,m}=state.cells.values().next().value;
  return p.map(x=>x/m);
};
const sheet=(state,series)=>({series,jetFeedbackGrid:settings,jetFeedback:state});
assert.equal(stageJetVisual(sheet(after,1),true),1);
near(probe(u,label,.199),[0,0,0]);
near(probe(u,label,.20),expected(before));
near(probe(u,label,.215),expected(before));
near(probe(u,label,.217),expected(after));
near(probe(u+5,label,.217),[0,0,0]);
near(probe(u+.5*settings.width,label,.217),expected(after).map(x=>x/2));
assert.equal(stageJetVisual(sheet(before,1),true),1);
near(probe(u,label,.217),expected(before));
assert.equal(stageJetVisual(sheet(after,2),true),0);
near(probe(u,label,.217),[0,0,0]);
assert.equal(stageJetVisual(sheet(retireJet(after),1),true),0);
near(probe(u,label,.217),[0,0,0]);
let long=after;
for(let j=0;j<144;j++)long=impact(long,.225+j/120,[-1,1,-2]);
assert.equal(long.cells.values().next().value.history.length,128);
assert.equal(after.cells.values().next().value.history.length,2);
const oldHistory=before.cells.values().next().value.history;
const newHistory=after.cells.values().next().value.history;
near(integratedSlip(oldHistory,.199),[0,0,0]);
near(integratedSlip(oldHistory,.22),expected(before).map(x=>x*.02));
near(integratedSlip(newHistory,.240),expected(before).map((x,i)=>x*(.2166666666667-.2)+expected(after)[i]*(.240-.2166666666667)));
const uniforms={};
const skin=makeJetSkin(uniforms);
skin({...sheet(after,1),t:1.199});
assert.equal(uniforms.jetSkinChart.value.z,0);
skin({...sheet(after,1),t:1.240});
const chart=uniforms.jetSkinChart.value;
const i=4*(Math.round((u-chart.x)*chart.z)+64*Math.round((label-chart.y)*chart.w));
near(Array.from(uniforms.jetSkin.value.image.data.slice(i,i+3)),integratedSlip(newHistory,.240));
skin({...sheet(after,2),t:1.24+1/120});
assert.equal(uniforms.jetSkinChart.value.z,0);
const crowded={cells:new Map()};
for(let a=0;a<100;a++){
  const history=Array.from({length:100},(_,i)=>[i/120,i*.01,0,0]);
  crowded.cells.set(a,{series:1,a,b:0,history});
}
assert.equal(stageJetVisual(sheet(crowded,1),true),100);
near(probe(u,label,-.0001),[0,0,0]);
near(probe(u,label,.01),[.01,0,0]);
near(probe(u,label,1),[.99,0,0]);
assert.equal(stageJetVisual(sheet(undefined,1),true),0);
console.log('Temporal interpolation, causal activation and epoch staging',JSON.stringify({
  before:expected(before),after:expected(after),maxHistory:128,originalSnapshotExact:true
}));

setBreak(breaks.find(b=>b.id==='wedge').index);
setSetup({gear:'surf',launch:'paddle',startOutside:false},true);
const dt=1/120,rider=locals.find(r=>r.name==='Uncle Doug');
const control=makeRide(false,rider),visual=makeRide(false,rider);
for(const s of [control,visual])s.jetFeedbackEnabled=true;
visual.jetVisualHistory=true;
const tape=rideTape(4),live=new Map();
tape.reset(visual);
const rand=seededRandom(82781);
const pool=new Float64Array(wasm.memory.buffer,wasm.spray_seed(),4400*7);
for(let i=0;i<pool.length;i++)pool[i]=rand();
const xyz=view(wasm.spray_xyz(),22200*3),fx=view(wasm.spray_fx(),22200*4);
const {prepare,region}=makeFoam();
let measured;
// --prior-turn runs the old collision attempt with the same assertions.
// That line now clears the reflected lip before the hard landing.
const oldTurn=process.argv.includes('--prior-turn');
// Move the turn earlier to make real contact again. Sample the same
// eight offsets and four replay snapshots relative to the encounter.
const sample=tick=>oldTurn?tick:tick-100;
const wind=.69,frames=[1908,1914,1920,1932,1944,1956,1980,2016].map(sample),output=[];
function stage(s){
  const state=plunge(s), mesh=state.mesh;
  prepare(s);
  sprayState(s);
  wasm.sea_build(s.t,s.developed,false,region.meshPtr,region.offset,
    mesh.a,mesh.b,mesh.leftA,mesh.leftB,mesh.nx,mesh.f,s.series??0,period,waveSpeed());
  preparePeel();
}
const snapshot=(kind,s,enabled)=>{
  stageJetVisual(s,enabled);
  const n=kind==='rim'?4400:1800;
  if(kind==='rim')wasm.spray_rim(wind,false);
  else wasm.spray_curtain(false,region.velocityPtr,region.offset);
  return {n,xyz:xyz.slice(0,n*3),fx:fx.slice(0,n*4)};
};
function diff(a,b){
  assert.equal(a.n,b.n);
  let moved=0,visible=0,fadeChanged=0,max=0,maxVisible=0,opticalSame=0;
  const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let i=0;i<a.n;i++){
    const old=a.xyz.subarray(3*i,3*i+3),next=b.xyz.subarray(3*i,3*i+3);
    const d=Math.hypot(...next.map((x,j)=>x-old[j]));
    const y=a.fx[4*i+1],z=b.fx[4*i+1];
    for(const j of [0,2,3])assert.equal(a.fx[4*i+j],b.fx[4*i+j]);
    if(y!==z)fadeChanged++;
    else opticalSame++;
    if(!d)continue;
    moved++;
    max=Math.max(max,d);
    if(Math.max(y,z)<.01)continue;
    visible++;
    maxVisible=Math.max(maxVisible,d);
    for(let j=0;j<3;j++){
      bounds[j]=Math.min(bounds[j],old[j],next[j]);
      bounds[j+3]=Math.max(bounds[j+3],old[j],next[j]);
    }
  }
  return {n:a.n,moved,visible,fadeChanged,max,maxVisible,bounds:visible?bounds:null,opticalSame};
}
const coordinates=s=>[s.position.toArray(),s.velocity.toArray(),s.a,s.turn,s.angular,s.stage,s.distance,s.end,
  s.jetImpulse,s.jetWet,s.jetLoss,Object.values(s.work)];
const snapshots=[1913,1928,1932,1980].map(sample);
for(let i=0;i<2020;i++){
  const turn=oldTurn ? i>=863&&i<983 : i>=837&&i<960;
  for(const s of [control,visual]){
    const steer=turn*s.handedness*(s.stand?softRail:1);
    if(s===visual)tape.record(s,steer,true,i===618,turn,false);
    ride(s,dt,assistedRail(s,steer,true,turn),true,i===618,turn);
    if(s===visual)tape.commit(s);
  }
  assert.deepEqual(coordinates(control),coordinates(visual));
  if(!oldTurn)assert(!control.end,'fixture must stay active through the comparison');
  if(snapshots.includes(i+1))live.set(i+1,structuredClone(visual.jetFeedback));
  if(!frames.includes(i+1))continue;
  stage(visual);
  const cells=stageJetVisual(visual,true);
  const history=Array.from(visual.jetFeedback?.cells.values()??[]).reduce((n,c)=>n+(c.history?.length??0),0);
  const rim=diff(snapshot('rim',visual,false),snapshot('rim',visual,true));
  const curtain=diff(snapshot('curtain',visual,false),snapshot('curtain',visual,true));
  if(i+1===sample(1980))measured={...visual};
  const logged={frame:i+1,t:visual.elapsed,cells,history,rim,curtain};
  output.push(logged);
  console.log('Wedge',JSON.stringify(logged));
}
assert.equal(output[0].rim.moved+output[0].curtain.moved,0);
assert(output.some(frame=>frame.rim.visible>0));
assert(output.some(frame=>frame.curtain.visible>0));
for(const [tick,state] of live){
  const replay=tape.seek(tick).state;
  assert.deepEqual(replay.jetFeedback,state);
  assert(Number.isFinite(forecast(replay,softRail,true,false,12)));
  assert.deepEqual(replay.jetFeedback,state);
}
console.log('Comparison',JSON.stringify({exactPhysicsTicks:2020,exactVisualReplaySamples:live.size,
  renderedDropletCounts:[4400,1800]}));

if(process.argv.includes('--profile')){
  // CPU-only batches at a fixed, real contact-response frame. The staging
  // cost uses new identities with identical data to bypass the pointer cache.
  stage(measured);
  const point=()=>{wasm.spray_rim(wind,false);wasm.spray_curtain(false,region.velocityPtr,region.offset);};
  const timed=(n,fn)=>{
    const t=performance.now();
    for(let i=0;i<n;i++)fn(i);
    return (performance.now()-t)*1000/n;
  };
  const skinUniforms={},update=makeJetSkin(skinUniforms);
  const pack=()=>stageJetVisual({...measured,jetFeedback:{...measured.jetFeedback}},true);
  const packSkin=()=>update({...measured,jetFeedback:{...measured.jetFeedback}});
  stageJetVisual(measured,false);
  timed(10,point);
  const cases=[];
  for(const enable of [false,true,true,false]){
    stageJetVisual(measured,enable);
    cases.push({enable,nativePairUs:timed(20,point)});
  }
  timed(20,pack);timed(20,packSkin);
  console.log('CPU profiling',JSON.stringify({cases,nativeStageUs:timed(100,pack),
    opticalPackUs:timed(100,packSkin),nativeBytes:feedbackSampleBudget*16+512*16,opticalBytes:64*64*16}));
}
