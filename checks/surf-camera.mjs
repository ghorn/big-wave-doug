// Verify camera bearings against the wave and the rider's actual motion.
// Run without a GPU. Reuse the rendered board position through the crest.
// The launch/impact tape uses the original Quick station.
import {setSetup} from '../conditions.js';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3,Group} from '../vendor/three.module.min.js';
import {setBreak} from '../breaks.js';
import {ride,makeRide} from '../ride.js';
import {poseRider} from '../display.js';
import {ridingCamera} from '../camera.js';
import {locals} from '../lineup.js';
import {assistedRail,softRail} from '../steering.js';

setBreak(3);
setSetup({gear:'surf',launch:'paddle',startOutside:false},true);
const dt=1/120,stub={group:new Group(),update(){}};
const camera=new PerspectiveCamera(65,1.8),direction=new Vector3();
const follow=ridingCamera(camera),s=makeRide(false,locals[3]);
let peakFov=0,peakPan=0,prevFov;
for(let n=0;n<2200&&!s.end;n++){
  const back=n>=863&&n<983,turn=back||s.distance>=62&&!s.win;
  const power=s.distance<62;
  ride(s,dt,assistedRail(s,turn?softRail:0,power,back),power,n===618,back);
  const p=poseRider(s,stub);
  follow(s,1,dt,p);
  const next=camera.getWorldDirection(new Vector3());
  if(prevFov!==undefined){
    peakFov=Math.max(peakFov,Math.abs(camera.fov-prevFov));
    peakPan=Math.max(peakPan,next.angleTo(direction)*180/Math.PI);
  }
  direction.copy(next);prevFov=camera.fov;
}
assert(s.win?.kind==='launch'&&s.end==='impact');
assert(peakFov<1&&peakPan<1,'abrupt lens change during kickout');
console.log('Wedge max degrees/tick', {peakFov,peakPan});

function frame(mode,vz,turn){
  const state={...makeRide(false,locals[3]),developed:1,pocket:60,turn,a:.1,
    stand:1,wantStand:true,stage:'ride',velocity:new Vector3(8,0,vz)};
  follow(state,mode,dt,new Vector3());
  const d=camera.getWorldDirection(new Vector3());
  return {yaw:Math.atan2(-d.z,d.x),y:camera.position.y};
}
const line=frame(1,0,0),down=frame(1,8,0),up=frame(1,-8,0);
assert(down.yaw<line.yaw&&up.yaw>line.yaw);
assert(down.yaw>-Math.PI/4&&up.yaw<Math.PI/4);
assert(Math.abs(down.yaw-frame(1,8,Math.PI).yaw)<1e-8,'board spin moved the lens');
assert(frame(3,0,0).y<line.y&&frame(4,0,0).y>10);
console.log('Wedge travel blend, spin independence, waterline and aerial camera heights OK');
