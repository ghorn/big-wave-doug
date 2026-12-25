import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {wasm} from '../native.js';
import {swell} from '../swell.js';
import {W,H,makeFoam} from '../foam.js';
import {slopeVariance} from '../surface-light.js';
setBreak(breaks.find(b=>b.id==='teahupoo').index);
// Inject a uniform unit pulse into the submerged tracer with all
// sources off and compare to the analytic two-reservoir solution.
const map=makeFoam(),r=map.prepare(swell(0,0));
r.plume.fill(1);
const N=W*H,base=wasm.foam_ptr(),memory=wasm.memory.buffer;
const active=(r.meshPtr-base)/(N*16)-1;
const dest=1-active,peakTime=Math.log(2/.625)/(2-.625);
const field=new Float32Array(memory,base+(dest+1)*N*16,4*N);
let peak=0,tPeak=0;
for(let j=1;j<=240;j++){
  const t=j/60;
  wasm.foam_step(dest,0,0,0,0,0,t,false,0,0,0,0);
  const F=field[4*(N/2+W/2)+2],expected=2*(Math.exp(-.625*t)-Math.exp(-2*t))/(2-.625);
  assert(Math.abs(F-expected)<1e-6);
  if(F>peak){peak=F;tPeak=t}
}
assert(Math.abs(tPeak-peakTime)<1/60);
function replay(hz){
  const s=swell(4,10),m=makeFoam();
  for(let i=0;i<=hz;i++){
    Object.assign(s,swell(4+i/hz,10+15*i/hz));
    m.prepare(s);
  }
  const sum=m.region.plume.reduce((x,y)=>x+y,0);
  assert(sum>0);
  return {sum,data:Buffer.from(m.region.pixels)};
}
const a=replay(30);
for(const hz of [60,120]){
  const b=replay(hz);
  assert.equal(a.sum,b.sum);
  assert(a.data.equals(b.data));
}
const tile=new Uint8Array(4*16*16);
for(let j=0;j<256;j++)tile[4*j]=tile[4*j+1]=128+(j%2?64:-64);
const v=slopeVariance(tile,16);
assert(v[0]===0&&v.slice(1).every(x=>Math.abs(x-(64/255)**2)<1e-8));
console.log({peak,tPeak,peakTime,submerged:a.sum,matchedRates:[30,60,120],lostVariance:v[1]});
