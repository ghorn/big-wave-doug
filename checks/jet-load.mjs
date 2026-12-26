// The finite jet is sampled in the physical frame. Test actual mesh
// thicknesses plus limiting cases where the overlap integral is known.
// The launch/impact tape uses the original Quick station.
import {setSetup} from '../conditions.js';
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {section,jetPacket,jetRun} from '../shape.js';
import {jetStrip,slices,exposure,exchange} from '../lip.js';
import {makeFoam} from '../foam.js';
import {plunge} from '../plunge.js';
import {wasm} from '../native.js';
import {sprayState} from '../spray-state.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {assistedRail,softRail} from '../steering.js';
import {energy} from '../dynamics.js';
const {abs,PI,max}=Math;
const test=new Float64Array(8*(slices+1));
for(const liquid of [.015,.06,.125,.24]){
  for(const depth of [.24,.6,1.2]){
    for(let k=0;k<=slices;k++)test.set([0,k/4,0,4,liquid,depth,1,0],k*8);
    // Pass a finite patch normally through the full thickness. The
    // integrated exposure must be liquid thickness regardless of froth.
    let sum=0;
    for(let i=-200;i<=1400;i++)sum+=(exposure(test,.001*i,2,.2)?.fraction||0)*.001;
    assert(abs(sum-liquid)<1e-10);
    assert(!exposure(test,.12,-1,.2)&&!exposure(test,.12,7,.2));
    const h=exposure(test,.12,2,.2);
    assert.equal(exchange(h,{x:0,y:0,z:9},5,.1).rate,0);
    const force=exchange(h,{x:3,y:-4,z:12},5,.1);
    assert(force.rate>0&&force.x<0&&force.y>0&&force.z<0);
  }
}
let pairs=0,worst=0;
const width=wasm.sea_width();
const field=new Float32Array(wasm.memory.buffer,wasm.sea_field(),width*184*4);
const xyz=new Float32Array(wasm.memory.buffer,wasm.sea_xyz(),width*184*3);
const cap=new Float32Array(wasm.memory.buffer,wasm.sea_cap(),width*184*2);
for(const site of breaks.filter(b=>['teahupoo','wedge','mavericks'].includes(b.id))){
  setBreak(site.index);
  const {prepare,region}=makeFoam();
  const before=pairs;
  for(let k=4;k<=12;k++){
    const wave=swell(k,-swell(k,0).pocket),m=plunge(wave).mesh;
    prepare(wave);sprayState(wave);
    wasm.sea_build(wave.t,wave.developed,0,region.meshPtr,region.offset,m.a,m.b,m.leftA,m.leftB,m.nx,m.f);
    for(let i=0;i<width;i+=5){
      const edge=field[4*(122*width+i)];
      if(edge<PI+.1)continue;
      const r=section(xyz[i*3],wave),strip=jetStrip(r,edge);
      for(let j=0;j<=slices;j++){
        const idx=i+(128+slices-j)*width;
        worst=max(worst,abs(strip[8*j+5]-cap[idx*2+1]));
        const c=(edge-PI)*j/slices,p=jetPacket(r,c);
        assert(abs(strip[8*j+1]-jetRun(r,c))<1e-9&&abs(strip[8*j+4]-p.liquid)<1e-9);
        assert(strip[8*j+5]>=0);
        pairs++;
      }
    }
  }
  assert(pairs>before);
}
console.log({pairs,worst});
assert(worst<1e-5);
// One real collision, one clear exit on the same start. No target
// velocity or crash reason. Mechanical work must include the moving jet.
setBreak(breaks.find(b=>b.id==='wedge').index);
setSetup({gear:'surf',launch:'paddle',startOutside:false},true);
// --prior-turn runs the old collision attempt with the same assertions.
// That line now clears the reflected lip before the hard landing.
const oldTurn=process.argv.includes('--prior-turn');
// Shorten just the collision turn to intersect the jet while airborne.
for(const clear of [false,true]){
  const s=makeRide(false,locals[3]);
  let impulse=0,loss=0,first=0,last=0,residual=0;
  for(let i=0;i<2300&&!s.end;i++){
    const climb=clear&&s.distance>=62;
    const turn=clear||oldTurn ? i>=863&&i<983 : i>=838&&i<943;
    const dir=turn||climb&&!s.win?1:0;
    const before=energy(s.position,s.velocity,s);
    ride(s,1/120,assistedRail(s,dir*s.handedness*(s.stand?softRail:1),!climb,turn),!climb,i===618,turn);
    if(!s.jetImpulse)continue;
    assert(s.jetLoss>0&&s.jetWet>0&&s.gap>0);
    first||=s.elapsed;last=s.elapsed;impulse+=s.jetImpulse;loss+=s.jetLoss;
    const work=Object.values(s.work).reduce((a,b)=>a+b,0);
    residual=max(residual,abs(energy(s.position,s.velocity,s)-before-work));
  }
  console.log({clear,first,last,impulse,loss,residual,win:s.win,distance:s.distance,cause:s.cause});
  assert(s.completedAt&&residual<1e-6);
  if(clear)assert(!impulse&&s.win?.kind==='launch');
  else assert(impulse>0&&first<last&&!s.win);
}
