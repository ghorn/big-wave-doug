// Fixed slices of the same interface used by rider/board contact.
// Do not fill a barrel with liquid merely because there is a lid.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {columnWindow,span,spacing,waterWindow} from '../water-window.js';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {wash} from '../wash.js';
import {swell} from '../swell.js';
import {section,runAt} from '../shape.js';
import {entryAir,bubbleCloud} from '../entry-air.js';
import {defaultSetup,setSetup,seaSample} from '../conditions.js';
import {makeRide} from '../ride.js';
import {locals} from '../lineup.js';

const synthetic=[[10,0],[0,0],[0,3],[3,3],[3,4],[0,4],[0,6],[3,6],[3,8],[-4,8]];
let dry=0;
columnWindow(synthetic.map(([z,y])=>({y,z})),-2,.5,16,(j,h,t)=>{
  const z=-2+.5*j;
  if(z<0)assert.deepEqual([h,t],[8,0]);
  else if(z<3){assert.deepEqual([h,t],[0,3]);dry++}
  else assert.deepEqual([h,t],[0,0]);
});
assert.equal(dry,6);
const window=waterWindow(T),grid=window.map.image.data,decode=T.DataUtils.fromHalfFloat;
let probes=0,roof=0,largest=0,active=0,depthError=0,gas=0;
for(const site of breaks){
  setBreak(site.index);
  if(site.open){
    const setup=defaultSetup(site);setSetup(setup,true);
    const rider=makeRide(false,locals.find(r=>r.name==='Uncle Doug'));
    const field=wash(rider),focus={x:2,y:-3,z:-5};
    field.update(1,focus);
    window.update(field,focus,0);
    const X=rider.position.x+window.origin.x,Z=rider.position.z+window.origin.y;
    for(let x=0;x<span;x++)for(let z=0;z<span;z++){
      const i=4*(x+span*z);
      assert.equal(decode(grid[i+3]),0);
      const {y}=seaSample(X+x*spacing,Z+z*spacing,field.wave.elapsed,rider.weather);
      assert(Math.abs(decode(grid[i])-y)<.005);
    }
    continue;
  }
  const t0=3,x0=-7.5;
  const field=wash({...swell(t0,x0),elapsed:t0,shoreward:site.shoreward});
  let count=0;
  for(const time of [4,6,8,11,15])for(const away of [-30,0,45]){
    const t=time-t0,sea=swell(time,0),x=-sea.pocket+away;
    const r=section(x,sea),shift=waveSpeed()*t;
    const xFocus=x-x0,zFocus=r.rz-runAt(Math.PI,r)+r.shift;
    const p={x:xFocus,y:1,z:zFocus+shift};
    field.update(t,p);
    const snap=()=>{const a=field.at(p);return [a.depth,a.foam,...a.normal.toArray(),...a.velocity.toArray()]};
    const before=snap();
    window.update(field,{x:xFocus,z:zFocus},shift);
    assert.deepEqual(before,snap());
    for(let i=0;i<grid.length;i+=4){
      const values=Array.from(grid.subarray(i,i+4),decode);
      assert(values.every(Number.isFinite));
      const thickness=values[3];
      assert(thickness>=0);largest=Math.max(largest,thickness);
      if(thickness>.005){count++;roof++}
      if(window.froth.image.data[i/4])gas++;
    }
    // At fixed x columns the first vertical crossing should be an
    // actual geometric surface, before the separate roller is added.
    for(let j=0;j<span;j+=2){
      const i=span*j+(span>>1),y=decode(grid[4*i]);
      const w=field.at({x:window.origin.x+spacing*(span>>1),y,z:window.origin.y+shift+j*spacing});
      if(w.depth>w.geometricDepth+1e-8)active++;
      assert(Number.isFinite(w.geometricDepth));
      depthError=Math.max(depthError,Math.abs(w.geometricDepth));probes++;
    }
  }
  console.log(site.id,'lid samples',count);
}
console.log({probes,active,depthError,roof,largest,gas});
assert(probes>100&&roof>20&&gas>40&&largest>.3);
assert(depthError<.023);

// Entry slip decays. Air follows currents even after a lateral exit,
// leaves through a free surface, and is never emitted on an upstroke.
const V=(...v)=>new T.Vector3(...v);
const p=V(0,-.5,1),flow=V(.7,0,-.2),n=V(0,1,0);
const still=p=>({depth:-p.y,velocity:flow}),floor=()=>-6;
const air=entryAir();
air.emit(p,n,flow,V(0,1,0),99,.1);
assert.equal(air.active.length,0);
air.emit(p,n,flow,V(1,-2,0),18,.1);
assert.equal(air.active.length,1);
const scene=new T.Scene(),cloud=bubbleCloud(scene,air),a=air.active[0];
const start=a.p.clone(),slip=a.slip.clone();
for(let i=0;i<120;i++)air.step(1/120,still,floor);
const wanted=start.add(flow).addScaledVector(slip,.14*(1-Math.exp(-1/.14))).addScaledVector(n,.20);
assert(a.p.distanceTo(wanted)<1e-10);
cloud.draw(V(0,0,3));
assert.equal(scene.children[0].geometry.drawRange.count,24);
for(let i=0;i<360;i++)air.step(1/120,still,floor);
cloud.draw(V());
assert.equal(air.active.length,0);assert(!scene.children[0].visible);
cloud.clear();assert.equal(scene.children.length,0);
air.emit(V(0,0,0),n,flow,V(0,-.1,0),1000,.1);
for(let i=0;i<90;i++)air.step(1/120,still,floor);
assert.equal(air.active.length,0);
console.log('Entry parcels drift, vent and dispose');
