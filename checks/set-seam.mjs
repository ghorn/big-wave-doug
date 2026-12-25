// Bare native mesh across a replayed handoff. No renderer or camera involved.
import assert from 'node:assert/strict';
import {arrival,incidentPeriod} from '../arrival.js';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {swell} from '../swell.js';
import {section} from '../shape.js';
import {makeFoam} from '../foam.js';
import {sprayState} from '../spray-state.js';
import {wasm} from '../native.js';
import {extraRows} from '../crest.js';

const rows=123+extraRows,W=wasm.sea_width();
const values=new Float32Array(wasm.memory.buffer,wasm.sea_xyz(),rows*W*3);
const {region}=makeFoam();
const mix=(a,b,u)=>a*(1-u)+b*u;

function meshColumn(t,x,member,spacing,c,previous){
  const s=swell(t,x),r=section(0,s,true);
  sprayState(s);
  // Clear pressure-layer inputs so the comparison measures only the
  // mesh treatment of the outgoing and approaching train geometry.
  wasm.sea_build(s.t,s.developed,0,region.meshPtr,0,0,0,0,0,0,0,member,spacing,c,previous);
  let b=1;
  while(values[b*3]<0&&b<W-1)b++;
  const a=b-1,u=-values[3*a]/(values[3*b]-values[3*a]);
  assert(u>=0&&u<=1);
  const translate=c*t-r.rz-r.shift;
  const profile=[];
  for(let j=0;j<rows;j++){
    const k=(j*W+a)*3;
    profile.push([mix(values[k+2],values[k+5],u)+translate,mix(values[k+1],values[k+4],u)]);
  }
  // The front and the rear must retain their order over the
  // handoff, even if their spacing changes between members.
  for(let j=1;j<rows;j++){
    if(j<=39||j>=rows-35)assert(profile[j-1][0]>profile[j][0]);
  }
  return profile;
}

function atZ(column,z){
  let hit=-Infinity,count=0;
  for(let j=1;j<column.length;j++){
    const [a,v]=column[j-1],[b,w]=column[j];
    if(Math.min(a,b)>z||Math.max(a,b)<z||a===b)continue;
    const y=mix(v,w,(z-a)/(b-a));
    hit=Math.max(hit,y);
    count++;
  }
  return {y:hit,count};
}


// Replayed handoffs, then alternate intervals across earlier/later phases.
// Coordinates are time relative to the incoming wave, rider travel and
// clear water ahead of its trough, all in the same shore frame.
const field=[
 ['blacks',-5.7167,-4,9.97],['blacks',-8,3,9.97],['pipeline',-4.79167,-.7,9.985],
 ['blacks',-7.25,12.85,9.99],['blacks',-12.2,-.81,9.955]
];
for(const site of ['blacks','pipeline','swamis']){
  for(const time of [-12,-6,-2])for(const x of [-18,4,32])field.push([site,time,x,9.94]);
}
let samples=0,max=0,sum=0;
for(const [id,t,x,clear] of field){
  const site=setBreak(breaks.find(b=>b.id===id).index),c=waveSpeed(site);
  const at=n=>arrival(incidentPeriod[id],n,true);
  for(const n of [0,1,3,8]){
    const gap=n?at(n)-at(n-1):incidentPeriod[id];
    const before=meshColumn(t+gap,x,n||1,gap,c,n>1?at(n-1)-at(n-2):gap);
    const after=meshColumn(t,x,(n||1)+1,n?at(n+1)-at(n):gap,c,gap);
    for(let j=-8;j<=8;j++){
      const z=t*c+clear+j*.25,p=atZ(before,z),q=atZ(after,z);
      const delta=Math.abs(p.y-q.y);
      assert(p.count===1&&q.count===1,'overlapping geometry near the rider');
      max=Math.max(max,delta);sum+=delta*delta;samples++;
    }
  }
}
console.log({samples,max,rms:Math.sqrt(sum/samples)});
// No more than one cm in the 4 m around the rider.
assert(max<.01);
