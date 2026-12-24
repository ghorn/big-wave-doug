// Run with node checks/reef-launch.mjs. All coordinates and clearances
// below refer to the game's chart, not navigational or survey data.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {presets,setSetup} from '../conditions.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {crissyLaunch,landAt,gate,northPier,southPier} from '../strait.js';
import {swell} from '../swell.js';
import {runAt,flatWater,section} from '../shape.js';
import {rearHeight,rearChop} from '../rear.js';
import {wasm} from '../native.js';
import {sprayState} from '../spray-state.js';
import {makeFoam} from '../foam.js';
import {plunge} from '../plunge.js';
import {extraRows} from '../crest.js';
import {surface} from '../sea.js';

const site=setBreak(breaks.find(b=>b.id==='crissy').index);
const [x,z]=crissyLaunch;
const ux=northPier[0]-southPier[0],uz=northPier[1]-southPier[1],span=Math.hypot(ux,uz);
const along=((x-gate[0])*ux+(z-gate[1])*uz)/span;
const baySide=((z-gate[1])*ux-(x-gate[0])*uz)/span;
assert(Math.abs(along)<span/4&&baySide>=0&&baySide<100);
assert.equal(landAt(x,z),'');
let launches=0,maxOffset=0;
for(const {weather} of presets(site))for(const rider of locals){
  const fixed=rider.body||rider.bodyboard||rider.float;
  const rigs=fixed?[[rider.body?'body':rider.float?'float':'boogie',rider.body?'swim':'paddle']]:
    [['wing','sail'],['surf','tow'],['foil','tow'],['wing','tow']];
  for(const [gear,launch] of rigs){
    setSetup({gear,launch,weather},true);
    const s=makeRide(false,rider);
    assert.equal(s.gear,gear);assert.equal(s.launchMode,launch);
    assert.equal(s.travel,x);assert.equal(-8*s.a,z);
    const p=s.position;
    // Loaded trim offsets the physical board along the local normal.
    maxOffset=Math.max(maxOffset,Math.hypot(p.x-x,p.z-z));
    assert(maxOffset<1);
    assert.equal(landAt(p.x,p.z),'');
    if(launch==='tow')assert.equal(landAt(s.driver.x,s.driver.z),'');
    for(let i=0;i<120;i++)ride(s,1/120,0,false);
    assert(!s.end&&Number.isFinite(s.speed+s.position.x+s.position.y+s.position.z));
    assert.equal(landAt(s.position.x,s.position.z),'');
    launches++;
  }
}
console.log('Crissy', {launches,along,baySide,maxOffset});

setBreak(breaks.find(b=>b.id==='teahupoo').index);
const shelf=t=>section(0,swell(t,37),true);
const behind=(r,d)=>rearHeight(r,-runAt(Math.PI,r)-d);
const draw=[-6,-2,0,2,4,6,8,30].map(t=>shelf(t).datum);
assert.equal(draw[0],0);
assert(draw[1]>draw[0]&&draw[2]>draw[1]&&draw[3]>draw[2]&&draw[4]>draw[3]);
assert.equal(draw.at(-1),0);
for(const t of [4,6,8]){
  const r=shelf(t);
  const lagoon=flatWater(100,r),upper=behind(r,20),outer=behind(r,32);
  assert.equal(flatWater(0,r),0);
  assert(lagoon>0&&lagoon===r.datum);
  assert(outer>lagoon&&Math.abs(upper-outer)<outer-lagoon);
  assert(Math.abs(behind(r,200)-lagoon)<1e-5);
  console.log('Teahupoʻo', {t,lagoon,upper,outer});
}

// Compare actual Wasm vertex heights with the arbitrary point queries.
// Probe beyond the shell seam so the rear has fully blended into the
// filtered shoulder. Include the detailed chop and the impact field.
const {prepare,region}=makeFoam(),stride=wasm.sea_width(),last=122+extraRows;
const grid=(ptr,size)=>new Float32Array(wasm.memory.buffer,ptr,size*stride*(last+1));
const xyz=grid(wasm.sea_xyz(),3),jet=grid(wasm.sea_jet(),2),field=grid(wasm.sea_field(),4);
let front=0,back=0,worst=0;
for(const t of [-6,-2,0,4,6,8,14,30]){
  const wave=swell(t,37),layers=plunge(wave)?.mesh;
  prepare(wave);sprayState(wave);
  wasm.sea_build(wave.t,wave.developed,0,region.meshPtr,region.offset,
    layers?.a||0,layers?.b||0,layers?.leftA||0,layers?.leftB||0,layers?.nx||0,layers?.f||0);
  for(let i=30;i<stride-30;i+=24){
    const x=xyz[3*i],r=section(x,wave,true);
    for(let j=0;j<=last;j++){
      const k=j*stride+i;
      let y;
      if(jet[2*k]<-8){
        const z=jet[2*k+1];
        y=rearHeight(r,z)+rearChop(r.u,z,t);back++;
      }else if(field[4*k]<0){
        y=surface(x,field[4*k],wave).y;front++;
      }else continue;
      worst=Math.max(worst,Math.abs(xyz[3*k+1]-y));
    }
  }
}
console.log('Mesh vs point query', {front,back,worst});
assert(front>0&&back>0&&worst<1e-4);

// A nonzero datum must not switch to an unrelated roll-off in one
// frame. Sample the same station just before and after the first rise.
const jump=Math.abs(behind(shelf(-5.200001),14)-behind(shelf(-5.199999),14));
console.log('Shelf onset height delta (m)',jump);
assert(jump<1e-4);
