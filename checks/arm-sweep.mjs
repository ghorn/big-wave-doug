// Isolate the internal yaw exchange from external water and air moments.
// Exercise the production pose path on both stances, using real joints.
import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {poseRider} from '../display.js';
import {makeRide} from '../ride.js';
import {setBreak} from '../breaks.js';
import {locals} from '../lineup.js';
import {airTurn,yawShares} from '../air-turn.js';
import {energy} from '../dynamics.js';

setBreak(8);
const dt=1/120,up=new T.Vector3(0,1,0);
let maxResidual=0,minMotion=Infinity,peakMotion=0,total=0;
for(const [i,rider] of locals.entries()){
  if(rider.body||rider.float||rider.bodyboard)continue;
  const avatar=createDoug(T,i);
  for(const handedness of [-1,1]){
    const s=makeRide(false,rider);
    Object.assign(s,{stand:1,wantStand:true,wing:false,foil:false,foilWet:false,rope:null,
      airTime:.15,footGap:0,turn:0,angular:.73,rawLoad:0,balance:null,handedness});
    const {deck,chest,arms}=yawShares(s);
    const base=energy(s.position,s.velocity,s);
    let work=0;
    for(let n=0;n<360;n++){
      const before=s.turn;
      s.work={};
      airTurn(s,n<36?1:n<96?-1:0,dt);
      work+=s.work.twist||0;
      const board=(s.turn-before)/dt,torso=board-s.twistRate,palms=torso-s.armSweepRate;
      maxResidual=Math.max(maxResidual,Math.abs(deck*board+chest*torso+arms*palms));
      assert.equal(s.angular,.73);
      assert(Math.abs(energy(s.position,s.velocity,s)-base-work)<1e-9);
      assert(Math.abs(s.armSweep)<.9&&Math.abs(s.airTwist)<.85);
      if(n!==35&&n!==95)continue;
      const sign=n===35?1:-1;
      assert(sign*s.armSweep>.6&&sign*s.turn>0);
      poseRider({...s,armSweep:0},avatar);
      const rest=avatar.rig.limbs.map(({hand,foot,upper})=>({
        reach:hand.position.clone().sub(upper.position),sole:foot.position.clone()}));
      poseRider(s,avatar);
      avatar.rig.limbs.forEach(({upper,lower,hand,foot},j)=>{
        assert(foot.position.equals(rest[j].sole));
        assert(Math.abs(upper.position.distanceTo(lower.position)-.308)<1e-7);
        assert(Math.abs(lower.position.distanceTo(hand.position)-.266)<1e-7);
        const actual=hand.position.clone().sub(upper.position);
        const motion=actual.distanceTo(rest[j].reach);
        minMotion=Math.min(minMotion,motion);
        peakMotion=Math.max(peakMotion,motion);
        assert(actual.distanceTo(rest[j].reach.applyAxisAngle(up,s.armSweep*handedness))<1e-7);
        total++;
      });
    }
    assert(Math.abs(s.armSweep)<1e-6);
    s.rawLoad=1;
    for(let n=0;n<240;n++)airTurn(s,1,dt);
    assert.equal(s.armSweep,0);
    assert.equal(s.airTwist,0);
    assert.equal(s.twistEnergy,0);
    for(const field of ['wing','rope','foilWet','body','bodyboard','float']){
      const blocked={...s,rawLoad:0,[field]:true};
      airTurn(blocked,1,dt);
      assert.equal(blocked.turn,s.turn);
      assert.equal(blocked.armSweep,0);
    }
  }
}
assert(maxResidual<1e-12&&minMotion>.13);
console.log({wrists:total,minMotion,peakMotion,maxResidual});
