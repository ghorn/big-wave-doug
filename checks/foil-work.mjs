// Independent work check in spatially uniform translating water. This
// checks the local load law, not full ride energy or any field speeds.
import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {equipment,aero} from '../equipment.js';
import {legDrive} from '../leg-drive.js';
import {gripTravel} from '../wing-grip.js';
import {knot} from '../conditions.js';
import {wasm} from '../native.js';
const out=new Float64Array(wasm.memory.buffer,wasm.foil_ptr(),32);
const f={line:new V(1,0,0),up:new V(0,0,-1),n:new V(0,1,0)};
function tank(v,water,angular,rate,edge=0,trim=0,keel=.37){
  const s={stand:1,foil:true,edge,trim,foam:0,foilPitchRate:rate,foilAttitude:0};
  return equipment(s,{turn:0,angular},{water,contact:1},f,new V(),v,keel);
}
const near=(a,b,eps=1e-10)=>assert(Math.abs(a-b)<eps,a+' vs '+b);
for(const rate of [-1,0,1]){
  const e=tank(new V(6,0,0),new V(),0,rate);
  near(out[27],6+.85*rate);
  near(out[28]-out[29],.775*rate);
  near(e.sections.stabilizer.alpha,-.026-Math.atan2(-.755*rate,6+.85*rate));
  near(e.sections.main.alpha,-Math.atan2(.02*rate,6+.85*rate));
  console.log('Pitch rate',rate,'rad/s · inflow difference °',
    (e.sections.stabilizer.alpha+.026-e.sections.main.alpha)*180/Math.PI);
}
let residual=0;
for(let i=0;i<4096;i++){
  const v=new V(7+12*Math.sin(i),2*Math.cos(i*4),4*Math.cos(i*.1));
  const current=new V(Math.cos(i),.23,.76);
  const yaw=2.8*Math.cos(i*.07),pitch=2.3*Math.sin(i*.11);
  const args=[yaw,pitch,Math.sin(i*.41),Math.cos(i),.34+.52*Math.sin(i*.23)];
  const q=tank(v,new V(),...args);
  const e=tank(v.clone().add(current),current,...args);
  near(e.foil.distanceTo(q.foil),0);
  near(e.foilMoment,q.foilMoment);
  const drag=out[30],couple=out[31];
  const power=e.foil.dot(v)+e.foilMoment*yaw+(e.pitchMoment-couple)*pitch;
  assert(drag>=0);
  residual=Math.max(residual,Math.abs(power+drag));
}
console.log('4096 samples · max drag work error W/kg',residual);
assert(residual<1e-9);
for(const side of [-1,1])for(const rate of [-2,0,2])for(const legRate of [-1,0,1]){
  const s={stand:1,weather:{angle:-90*side,wind:23},wingSide:side,gripPower:1,sheeting:.8,pullRate:rate,legRate};
  const v=new V(4,0,0);
  const pull=new V(gripTravel.x,gripTravel.up,-side*gripTravel.side).multiplyScalar(rate);
  const air=new V(-4,-legRate,-side*23*knot).add(pull);
  const e=aero(s,v,f.line,f.up,f.n);
  near(e.apparent,air.length());
  near(e.pumpPower,e.wingNewtons.dot(pull));
  near(e.wingDrag,e.wingNewtons.dot(air)/air.length());
  assert(e.wingDrag>0);
  const loose=aero({...s,flagged:true},v,f.line,f.up,f.n);
  near(loose.pumpPower,0);
  near(loose.apparent,air.sub(pull).length());
}
const rider={stand:1,wantStand:true,board:{kg:80}};
legDrive(rider,1/120,1,0);
rider.footGap=.025;
for(let i=0;i<15;i++){
  legDrive(rider,1/120,0,0);
  assert.equal(rider.legY,0);
  assert.equal(rider.pumpTrim,0);
}
rider.footGap=0;
legDrive(rider,1/120,0,0);
assert(rider.footPress>0&&rider.pumpTrim>0);
console.log('Wing travel, hand work, flag and unloaded stroke pass');
