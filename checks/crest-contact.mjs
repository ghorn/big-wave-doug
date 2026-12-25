// Local load limits plus a real, no-override shoulder crossing. The
// input fixture exercises the join. It never awards or commands a slide.
import assert from 'node:assert/strict';
import {physics as P,g} from '../draft.js';
import {wasm} from '../native.js';
import {finArea,splitSupport,railStations} from '../hull.js';
import {breaks,setBreak} from '../breaks.js';
import {locals} from '../lineup.js';
import {ride,makeRide} from '../ride.js';
import {softRail,assistedRail} from '../steering.js';
import {energy,geometry,frame,sampleWater,swell} from '../dynamics.js';
import {section,runAt,rounded} from '../shape.js';
import {rearPoint,rearScale} from '../rear.js';

for(const board of locals.slice(0,5)){
  const arm=railStations(board)[0];
  let prev=0;
  for(let i=-225;i<=30;i++){
    const left=i*.001,right=left+.025;
    const f=finArea(board,left,right,arm,1);
    assert(Math.abs(f-finArea(board,right,left,arm,1))<1e-12);
    assert(f>=prev-1e-12&&f<=1&&f>=0);
    if(i===-225)assert.equal(f,0);
    // A thruster's outer fin may be outboard of both probes. Test
    // full immersion with a level plane, separately from heel.
    if(i>=0)assert.equal(finArea(board,left,left,arm,1),1);
    prev=f;
  }
}
function probe(contact,area,wet=1,vn=-2,d=.02,slip=8,omega=0){
  const row=splitSupport({hull:3},d,0,.14);
  wasm.physics_forces(0,0,0,0,3,88,1,1,1,1,0,0,0,0,0,0,0,0,0,.086-d,0,row.volume,0,g,
    contact,0,omega,6,0,-slip,1,0,0,0,0,-1,wet);
  wasm.physics_step(1,1/360,0,88,3,0,1,row.deck,row.volume,row.patch,true,row.moment,1,contact,g,
    Math.max(0,d),-d,0,vn,0,1,0,0,0,0,0,0,0,0,6,vn,-slip,0,omega,omega,area);
  return {normal:P[42],yaw:P[47],z:P[46],fin:P[19],plow:P[20],touch:P[43],work:P[61]+P[64]};
}
const vanishing=probe(1e-10,1),dry=probe(0,1);
assert(vanishing.normal<.002&&Math.abs(vanishing.z)+Math.abs(vanishing.yaw)<1e-6);
assert(!dry.normal&&!dry.z&&!dry.yaw);
const corner=probe(1,.001,1,-2,.0005),broad=probe(1,1,1,-2,.0005);
assert(corner.normal<broad.normal&&corner.normal>=0);
for(const sign of [-1,1]){
  const fin=probe(1,0,.5,0,-.03,sign*8,sign*.8),bare=probe(1,0,0,0,-.03,sign*8,sign*.8);
  assert(!fin.touch&&!fin.normal&&fin.yaw*sign>0&&fin.z*sign>0&&fin.work<0);
  assert(!bare.touch&&!bare.normal&&!bare.z&&!bare.yaw&&!bare.work);
}
console.log({vanishing,corner,broad});

setBreak(breaks.find(b=>b.id==='wedge').index);
const s=makeRide(false,locals[3]);
let crossed=false,maxResidual=0;
for(let i=0;i<1710&&!s.end;i++){
  const first=i>=863&&i<983,second=i>=1380&&i<1445,counter=i>=1445&&i<1505;
  const up=!counter,down=first||second||counter;
  const steer=assistedRail(s,(first||second?1:counter?-1:0)*softRail*s.handedness,up,down);
  const before=energy(s.position,s.velocity,s),back=s.backside;
  ride(s,1/120,steer,up,i===618,down);
  maxResidual=Math.max(maxResidual,Math.abs(energy(s.position,s.velocity,s)-before-Object.values(s.work).reduce((a,b)=>a+b,0)));
  if(!back&&s.backside&&!s.kick){
    const r=section(0,swell(s.elapsed-s.lead,s.travel),true);
    assert(rounded(r)===1&&r.edge===Math.PI);
    const q={x:s.travel,t:s.elapsed-s.lead,a:Math.PI,vx:0,va:0};
    const rear={...q,a:Math.PI+runAt(Math.PI,r)/rearScale};
    const f=frame(q),b=frame(rear,rearPoint);
    const frontFlow=sampleWater({...s,backside:false},q,f).water;
    const backFlow=sampleWater(s,rear,b).water;
    const gap=geometry(q).p.distanceTo(geometry(rear,rearPoint).p);
    const jump=frontFlow.distanceTo(backFlow);
    console.log({crossing:s.elapsed,gap,jump});
    assert(gap<1e-6&&jump<.01);
    crossed=true;
  }
}
assert(crossed&&maxResidual<1e-6);
console.log({maxResidual});
