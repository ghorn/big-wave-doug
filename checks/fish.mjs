import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import * as T from '../vendor/three.module.min.js';
import {createSchools,fishHabitat,makeFish} from '../fish.js';
import {makeReef} from '../reef.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,setSetup} from '../conditions.js';
import {wash} from '../wash.js';
import {makeRide} from '../ride.js';
import {locals} from '../lineup.js';

const eye={x:0,y:-2,z:0},elsewhere={x:100,y:-2,z:100};
const flat=()=>-5, water=(x,y,z)=>({depth:-y,foam:0});
const calm=()=>({x:0,z:0}),ebb=()=>({x:1,z:0});
const flatten=schools=>schools.flatMap(s=>s.fish);
const average=(a,key)=>a.reduce((sum,f)=>sum+f[key],0)/a.length;
const simulate=(hz,seconds,rider,flow,bed=flat,sample=water)=>{
  const shoal=createSchools('third');
  let next;
  for(let i=0;i<=seconds*hz;i++)next=shoal.advance(i/hz,eye,rider,sample,bed,flow);
  return next;
};
const steady=flatten(simulate(10,2,elsewhere,calm));
const frequent=flatten(simulate(60,2,elsewhere,calm));
assert.deepEqual(steady,frequent,'Fish must step deterministically across draw rates.');
assert(steady.length>=8&&steady.length<=16);
const drift=flatten(simulate(10,2,elsewhere,ebb));
const driftX=average(drift,'x')-average(steady,'x');
assert(driftX>.4,'A current must shift the shoal in the flow direction.');

const seed=flatten(simulate(10,0,elsewhere,calm));
const near=seed[0];
const body={x:near.x-.35,y:near.y,z:near.z};
const without=flatten(simulate(10,1,elsewhere,calm)),evading=flatten(simulate(10,1,body,calm));
const gap=f=>Math.hypot(f.x-body.x,f.y-body.y,f.z-body.z);
const evadeWithout=gap(without[0]),evadeWith=gap(evading[0]);
assert(evadeWith>evadeWithout+.25,'The affected fish must move away from the rider.');

const uneven=(x,z)=>-3-.9*Math.cos(x*.45)-.4*Math.sin(z*.51);
const mixed=(x,y,z)=>({depth:.2*Math.sin(x*.75)-y,foam:.1+.1*Math.sin(z)});
const reefFish=flatten(simulate(10,5,elsewhere,ebb,uneven,mixed));
assert(reefFish.some(f=>f.valid));
for(const f of reefFish)if(f.valid){
  assert(f.y>uneven(f.x,f.z)+.36);
  assert(mixed(f.x,f.y,f.z).depth>=.33);
}
assert.equal(fishHabitat('wedge'),null);
let probes=0;
const miss=()=>{probes++;return {depth:-1}};
assert.equal(createSchools('wedge').advance(3,eye,body,miss,flat,calm).length,0);
assert.equal(probes,0);
assert.equal(createSchools('crissy').advance(1,eye,body,miss,flat,calm).length,0);

// Test the actual batched mesh and camera gate without opening a browser.
const scene=new T.Scene(),draw=makeFish(T,scene);
const anchor=simulate(10,1,elsewhere,calm);
draw.draw(anchor,eye,0,0,1,0,{haze:.2,mist:[.09,.27,.32]});
const mesh=scene.getObjectByName('Underwater shoals');
assert(mesh.visible);
assert(mesh.geometry.instanceCount>0&&mesh.geometry.instanceCount<=16);
assert.equal(scene.children.length,1);
assert.equal(mesh.geometry.index.count/3,39);
const first=mesh.geometry.attributes.at;
const x=first.getX(0),z=first.getZ(0);
draw.draw(anchor,eye,15,-27,1,0,{haze:.2,mist:[.09,.27,.32]});
assert(Math.abs(first.getX(0)-(x-15))<1e-5&&Math.abs(first.getZ(0)-(z+27))<1e-5);
draw.hide();
assert(!mesh.visible);

const reef=makeReef(T);
const site=setBreak(breaks.find(s=>s.id==='third').index);
const setup=defaultSetup(site),camera=new T.PerspectiveCamera();
reef.locate(site.id,0,0);
const wetProbe=p=>({depth:-p.y,foam:0,velocity:new T.Vector3(.2,0,0)});
camera.position.set(0,.3,0);
reef.updateFish(site.id,0,camera,new T.Vector3(3,-3,0),0,wetProbe,{open:true,weather:setup.weather,elapsed:0});
assert(!reef.scene.getObjectByName('Underwater shoals'),'A dry camera must allocate no school mesh.');
camera.position.y=-1.6;
reef.updateFish(site.id,.3,camera,new T.Vector3(3,-3,0),0,wetProbe,{open:true,weather:setup.weather,elapsed:0});
const real=reef.scene.getObjectByName('Underwater shoals');
assert(real?.visible);
camera.position.y=.3;
reef.updateFish(site.id,.4,camera,new T.Vector3(3,-3,0),0,wetProbe,{open:true,weather:setup.weather,elapsed:0});
assert(!real.visible);

const t=performance.now();
const n=20;
for(let i=0;i<n;i++)simulate(10,5,elsewhere,ebb,uneven,mixed);
const msPerSchoolTick=(performance.now()-t)/(n*50);
setSetup(setup,true);
const ride=makeRide(false,locals.find(r=>r.name==='Uncle Doug'));
const washout=wash(ride),focus=new T.Vector3(4,-3,5);
reef.locate(site.id,ride.position.x,ride.position.z);
camera.position.y=-2.8;
const start=performance.now();
let visibleTicks=0;
for(let i=0;i<300;i++){
  const age=i/60;
  washout.update(age,focus);
  reef.updateFish(site.id,age,camera,focus,0,washout.at,washout.wave);
  if(reef.scene.getObjectByName('Underwater shoals')?.visible)visibleTicks++;
}
const msPerOpenDraw=(performance.now()-start)/300;
assert(visibleTicks>0,'Actual Third Avenue flow and bed must admit shoals.');
console.log(JSON.stringify({fixedDrawRateMatch:true,driftX,evadeWithout,evadeWith,shoal:steady.length,
  trianglesPerFish:mesh.geometry.index.count/3,dryGate:true,floatingOrigin:true,
  msPerSchoolTick,msPerOpenDraw,visibleTicks},null,2));
