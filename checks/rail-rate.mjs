// Uniform bath and local rigid roll. The water density, hull dimensions
// and pressure calibration are exactly the game's. No scenario input.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {mass,g,physics as P} from '../draft.js';
import {splitSupport,railStations} from '../hull.js';
const b={hull:2},arm=railStations(b)[3],len=2.3;
function calc(d,delta,speed,rate,wet,area,sides=true){
 const r=splitSupport(b,d,delta,arm),h=d+Math.abs(delta);
 wasm.physics_forces(0,0,0,0,len,mass,1,1,1,1,0,0,0,0,0,0,0,0,0,.041,0,r.volume,0,g,1,0,0,8,speed,-2,1,0,0,0,0,-1,.6);
 wasm.physics_step(1,1/360,0,mass,len,0,1,r.deck,r.volume,r.patch,true,r.moment,1,1,g,Math.max(0,d),-d,h-d,
   speed,0,1,0,0,0,0,0,0,0,0,8,speed,-2,0,0,0,area,sides?arm:0,r.volumeArm,r.planeArm,rate,wet);
 const [left,right,center,torque,bound,relative,steady]=P.subarray(81,88);
 return {normal:P[42],left,right,center,torque,bound,relative,steady};
}
let count=0,worst=0,sym=0,worstPower=0;
for(const d of [-.05,-.002,0,.001,.004,.021,.048,.08,.17,.31]){
 for(const delta of [0,.001,.01,.06,.21]){
  for(const rate of [-4,-.7,0,.8,6])for(const speed of [-7,-2,-.1,0,.02,.35,4]){
   for(const wet of [.5,.65,1]){
    const u=calc(d,delta,speed,rate,wet,.25),v=calc(d,-delta,speed,-rate,1-wet,.25);
    count++;
    assert(u.normal>=0&&u.left>=0&&u.right>=0&&u.center>=0);
    assert(Math.abs(u.left+u.right+u.center-u.normal)<1e-12);
    assert(Math.abs(u.torque)<=u.bound+1e-12&&u.bound<=arm*u.normal+1e-12);
    sym=Math.max(sym,Math.abs(v.normal-u.normal),Math.abs(v.torque+u.torque),Math.abs(v.left-u.right));
    assert(u.relative<=1e-10);
    const q=calc(d,delta,0,0,wet,.25);
    const total=u.normal*speed-u.torque*rate;
    const external=q.normal*speed-q.torque*rate;
    worstPower=Math.max(worstPower,Math.abs(total-external-u.relative));
    if(!rate&&!delta&&wet===.5){
      const x=calc(d,delta,speed,rate,wet,.25,false);
      worst=Math.max(worst,Math.abs(x.normal-u.normal));
    }
   }
  }
 }
}
assert(worst<1e-11&&sym<1e-11&&worstPower<1e-10);
const rest=calc(.04,0,0,0,.5,.5),test=calc(.04,0,0,1,.5,.5);
assert(rest.torque===0&&test.torque>0&&test.relative<0);
console.log({count,worst,sym,worstPower,rest,test});
