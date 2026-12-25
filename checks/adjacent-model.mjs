import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {takeHz,takeKeys,takes} from '../adjacent-takes.js';

import {defaultSetup,setSetup} from '../conditions.js';
import {ride,makeRide} from '../ride.js';
import {locals} from '../lineup.js';
import {fixedStep} from '../clock.js';

assert(takeHz===30&&Object.keys(takes).length>=2);
const checks=[];
const stand=12+takeKeys.indexOf('stand'), effort=12+takeKeys.indexOf('effort');
for(const site of breaks){
  if(site.open){assert(!takes[site.id]);continue}
  const track=takes[site.id];
  if(!track)continue;
  const {frames,plan}=track;
  assert(plan.x>=24);
  assert(Math.abs(frames[0][7]-plan.x)<.025);
  assert(track.standing>=2&&track.travel>=9);
  assert(frames.some(row=>row.at(-2)===1&&row.at(-1)===1));
  const catches=frames.findIndex(row=>row.at(-1)===1), pops=frames.findIndex(row=>row[stand]>=.94);
  assert(catches>0&&pops>catches);
  assert(Math.abs(catches/takeHz-plan.lead-track.caughtAt)<=1/takeHz);
  assert(Math.abs(pops/takeHz-plan.lead-track.standingAt)<=1/takeHz);
  assert(frames.slice(0,catches).some(p=>p[effort]>.8));
  let minX=Infinity,maxSpeed=0;
  for(let j=0;j<frames.length;j++){
    const frame=frames[j];
    assert(frame.length===14+takeKeys.length&&frame.every(Number.isFinite));
    assert(Math.abs(Math.hypot(...frame.slice(3,7))-1)<.00015);
    minX=Math.min(minX,frame[7]);
    if(j){
      const a=frames[j-1];
      maxSpeed=Math.max(maxSpeed,takeHz*Math.hypot(frame[7]-a[7],frame[8]-a[8]));
      assert(Math.hypot(frame[0]-a[0],frame[1]-a[1],frame[2]-a[2])*takeHz<70);
    }
  }
  assert(minX>=23.9&&maxSpeed<38);

  // Pair a normal launch from the centre with a real pop-up and rail
  // hold. Measure the ungated horizontal separation at common phase.
  setBreak(site.index);
  setSetup({...defaultSetup(site),gear:'surf',launch:'paddle'},true);
  const player=makeRide(false,locals[3]);
  let minimumGap=Infinity;
  for(let i=0;i<16/fixedStep&&!player.end;i++){
    const phase=player.t-1,f=(phase+plan.lead)*takeHz,k=Math.floor(f);
    if(k>=0&&k<frames.length-1){
      const a=frames[k],b=frames[k+1],w=f-k;
      minimumGap=Math.min(minimumGap,Math.hypot(
        a[7]+w*(b[7]-a[7])-player.position.x,
        a[8]+w*(b[8]-a[8])-player.position.z));
    }
    const pop=player.caughtAt&&player.elapsed-player.caughtAt>=.2&&!player.wantStand;
    ride(player,fixedStep,player.stand&&player.turn<-.3?.65*site.hand:0,!player.caughtAt,!!pop);
  }
  checks.push({site:site.id,startsX:plan.x,minimumX:+minX.toFixed(2),
    playerGap:+minimumGap.toFixed(2),phaseCatch:+track.caughtAt.toFixed(2),standingSeconds:+track.standing.toFixed(2),
    peakPlanarSpeed:+maxSpeed.toFixed(2),exit:track.exit??'sample window'});
}
console.table(checks);
