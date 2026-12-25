import assert from 'node:assert/strict';
import {Vector3} from '../vendor/three.module.min.js';
import {bodyWater as corrected} from '../body-water.js';

const V=(...a)=>new Vector3(...a);
const loads=(bodyWater, hz, reverse, sameSample)=>{
  // Fix the pose independently of the load order. A clear diver then has
  // either tied hand/foot/chest immersion or a separated leading hand.
  const points=[];
  const point=(x,y,z)=>{
    const a={id:points.length,p:V(x,y,z),v:V(0,-3,0),mass:1,radius:.07,wet:0,hit:0};
    points.push(a);
    return a;
  };
  const hip=point(0,0,0),ribs=point(0,-.16,0),skull=point(0,-.42,0);
  const shoulder=point(.13,-.16,0),elbow=point(.22,-.31,0),hand=point(.17,-.59,0);
  const knee=point(.25,.05,0),foot=point(-.1,-.46,0);
  const chains=[{root:hip,mid:knee,end:foot,leg:true},{root:shoulder,mid:elbow,end:hand,leg:false}];
  const d={hip,ribs,skull,particles:points,chains,lost:[],velocity:V(0,-3,0),mass:points.length,scale:1};
  const hydro=bodyWater(d), dt=1/hz;
  const order=reverse?[...points].reverse():points;
  function step(wet){
    hydro.prepare(0);
    for(const a of order)hydro.load(a,{normal:V(0,1,0),depth:wet.includes(a)?.02:-.3,velocity:V(),foam:0},dt);
    hydro.finish(dt);
  }
  step([]);
  if(sameSample)step([ribs,hand,foot]);
  else{
    for(let i=0;i<Math.ceil(.115*hz);i++)step([hand]);
    step([ribs,hand,foot]);
  }
  return {entry:hydro.entry,velocity:points.map(a=>a.v.toArray())};
};
for(const hz of [120,240,480]){
  for(const simultaneous of [true,false]){
    const a=loads(corrected,hz,false,simultaneous);
    const b=loads(corrected,hz,true,simultaneous);
    assert.deepEqual(a.velocity,b.velocity);
    assert.deepEqual(a.entry,b.entry);
    assert.equal(a.entry.kind,simultaneous?'pike':'dive');
    assert.equal(a.entry.age,a.entry.foot);
    if(simultaneous)assert.equal(a.entry.hand,a.entry.foot);
    else assert(a.entry.hand+.08<a.entry.foot);
    console.log(hz,a.entry.kind,a.entry.hand,a.entry.foot);
  }
}
