// The aligned drag branch used to subtract a vector from itself. A wrist
// perturbation then vanished in *one step*, at any timestep. With no contact
// switch, the relative speed must vary continuously as dt approaches zero.
import assert from 'node:assert/strict';
import {Vector3} from '../vendor/three.module.min.js';
import {bodyWater} from '../body-water.js';
const V=(...x)=>new Vector3(...x);
function response(dt,current,spin){
  // A straight, downward streamline in uniform water. Measure an internal
  // transverse mode of the paired wrists with exactly zero net impulse.
  const particles=[];
  const wet=(x,y,z)=>{
    const a={id:particles.length,p:V(x,y,z),v:V(0,-4,0).add(current),mass:5,wet:1,radius:.09,slam:0};
    particles.push(a);
    return a;
  };
  const hip=wet(0,0,0),ribs=wet(0,-.32,0),skull=wet(0,-.62,0),chains=[];
  for(const side of [-1,1]){
    const root=wet(.18*side,-.42,0),mid=wet(.14*side,-.71,0),end=wet(.09*side,-1,0);
    end.v.z+=side*spin;
    chains.push({root,mid,end,leg:false});
    chains.push({root:hip,mid:wet(.16*side,.4,0),end:wet(.16*side,.85,0),leg:true});
  }
  const water=bodyWater({hip,skull,ribs,particles,chains,lost:[],scale:1,mass:particles.length*5,velocity:V(0,-4,0).add(current)});
  water.prepare();
  const sample={normal:V(0,1,0),velocity:current,foam:0,depth:4};
  for(const a of particles)water.load(a,sample,dt);
  water.finish(dt);
  const d=chains[2].end.v.clone().sub(chains[0].end.v);
  return d.z/(2*spin);
}
for(const speed of [.15,1.2]){
  const ratio=dt=>response(dt,V(),speed);
  const finite=ratio(1/120),half=ratio(1/240),small=ratio(1e-6);
  console.log({speed,finite,half,small});
  assert.ok(finite>0&&finite<half&&half<small&&small<1,'Glide damps local motion over time');
  assert.ok(1-small<.0001,'Continuous incremental wet force as dt shrinks');
  assert.ok(Math.abs(finite-response(1/120,V(5,0,-7),speed))<1e-12,'Water frame');
}
