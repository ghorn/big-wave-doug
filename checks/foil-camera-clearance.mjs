import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from '../vendor/three.module.min.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,setSetup,seaHeight} from '../conditions.js';
import {makeRide} from '../ride.js';
import {locals} from '../lineup.js';
import {ridingCamera} from '../camera.js';

const make=(id,gear,launch)=>{
  const site=setBreak(breaks.find(b=>b.id===id).index);
  setSetup({...defaultSetup(site),gear,launch},true);
  return makeRide(false,locals[3]);
};
const dt=1/120;
const camera=new PerspectiveCamera(60,1.65),point=new Vector3();
function aim(s,mode,waterAt){
  const frame=ridingCamera(camera,waterAt);
  frame(s,mode,dt,point);
  camera.updateMatrixWorld();
  assert(camera.position.toArray().every(Number.isFinite));
  const board=point.clone().project(camera);
  assert(Math.abs(board.x)<1&&Math.abs(board.y)<1);
}
function sightline(s,last){
  const eye=camera.position;
  for(let i=2;i<=last;i++){
    const u=i/last;
    const crest=seaHeight(s.position.x+eye.x*u,s.position.z+eye.z*u,s.elapsed,s.weather);
    const line=point.y+(eye.y-point.y)*u;
    assert(line>=crest+.34*u-1e-8,`wave above the deck ray at ${u}`);
  }
}
for(const [id,gear,launch,last] of [['crissy','wing','sail',4],['third','foil','tow',3]]){
  const s=make(id,gear,launch);
  for(const aspect of [.61,1.68]){
    camera.aspect=aspect;
    for(const time of [0,1.8,4.6,9.4])for(const height of [.0,.30,.65]){
      s.elapsed=time;
      s.turn=.25*time;
      point.set(0,seaHeight(s.position.x,s.position.z,time,s.weather)+height,0);
      for(let mode=0;mode<=last;mode++){
        aim(s,mode);
        sightline(s,mode===last?12:10);
      }
    }
  }
}

const s=make('jaws','foil','tow');
Object.assign(s,{stage:'ride',stand:1,caughtAt:4,rope:null,driver:null,releasedAt:0,elapsed:10,a:.35,pocket:30});
point.set(0,1,1);
aim(s,1,()=>0);
const low=camera.position.y;
aim(s,1,()=>6);
assert(camera.position.y>low,'a rising receiver should suppress extra lowering');
aim(s,4,()=>6);
assert(camera.position.y>point.y+10,'foil retains distinct aerial');
console.log('Open-water deck-ray clearance on 216 frames and foil receiver guard pass.');
