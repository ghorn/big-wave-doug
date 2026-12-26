import {surgeActive} from './surge-option.js';
import {clamp} from './math.js';
import {fixedStep,simulationHz} from './clock.js';
// Title demo. The pilot can pull a rail, trim, paddle, pop up or
// release the tow. Every tick advances the same board as a player.
import {makeRide,ride} from './ride.js';
import {activeBreak} from './breaks.js';
import {softRail} from './steering.js';
import {releaseTow} from './equipment.js';
const {sin,cos,atan2,PI}=Math;

function rail(s,target){
  // Aim ahead, easing the rail as the existing turn carries us onto course.
  const err=target-s.turn;
  return s.handedness*clamp(1.45*atan2(sin(err),cos(err))-.42*s.angular,-softRail,softRail);
}

export function autopilot(s,dt){
  // Let go near the end of the tow ramp or when about to
  // outrun the bottom of a smaller wave.
  const surf=s.gear==='surf'&&!s.open&&!s.shoreward;
  if(s.rope){
    const drop=!s.open&&s.elapsed>=3&&s.a+s.va<.95;
    if(drop||s.elapsed+1e-6>=(surf?3.6:5))releaseTow(s);
  }
  let toggle=!!s.caughtAt&&!s.wantStand&&!s.body&&!s.bodyboard&&!s.float;
  if(s.open&&s.wing&&!s.rope){
    // When there's too little wind to support a heavy rider, get
    // down and paddle. Try standing again if we get moving.
    toggle=s.wantStand?s.stability<.63&&s.wet<3:!s.stand&&s.wet>3.2;
  }
  let steer=0,back=s.wing&&s.wantStand;
  if(!s.rope&&(s.open||s.caughtAt||s.tow||s.wing)){
    if(s.open){
      // Sail a beam reach with gentle S turns. Choose the nearer tack.
      const wind=s.wing?s.weather.angle*PI/180:0;
      const tack=cos(wind)>=0?-PI/2:PI/2;
      steer=rail(s,tack-wind+.18*sin(s.elapsed*.79));
    }else{
      // Alternate a higher line with a drop for speed. The face angle a
      // measures how far we are up the wave, va its rate of change.
      const drop=surf&&s.stage==='drop'&&s.a>.68;
      const target=drop?-.3:.95+.32*sin(s.elapsed*1.1);
      const line=-.35+clamp((target-s.a-.35*s.va)*.8,-1.12,.88);
      steer=rail(s,line);
      if(surf){
        // Load the tail on the shoulder. Watch how quickly the lip
        // gains on the rider so we can drive before it catches up.
        const closing=((s.lastPocket??s.pocket)-s.pocket)/dt;
        back=s.pocket-1.8*closing>7;
        s.lastPocket=s.pocket;
      }
    }
  }
  // Continuous pressure, capped at the same rail authority as a
  // player. The optional player load forecast is not a force.
  const coast=(s.body||s.bodyboard||s.float)&&(s.caughtAt||s.open&&s.elapsed%5>3);
  ride(s,dt,steer,!back&&!coast,toggle,back);
}

// Only cache the opening frame of the current setup. A loop resumes
// live integration with independent vectors, heave state and wake history.
let last;
function copy(value){
  if(!value||typeof value!=='object')return value;
  if(value.isVector3)return value.clone();
  // Copy just the viewed range, even if the backing buffer is shared.
  if(value instanceof DataView)return new DataView(value.buffer.slice(value.byteOffset,value.byteOffset+value.byteLength));
  if(ArrayBuffer.isView(value)&&'slice' in value&&typeof value.slice==='function')return value.slice();
  if(Array.isArray(value))return value.map(copy);
  const out={};
  for(const key in value)out[key]=copy(value[key]);
  return out;
}
function ready(s){
  if(s.rope)return false;
  if(s.open)return s.elapsed>=3;
  if(s.tow){
    if(s.handleLost&&s.a>3)return true;
    return s.elapsed>=5.7&&s.a>0&&s.a<2.25;
  }
  if(s.wing)return s.elapsed>=2;
  return s.caughtAt&&s.elapsed>=s.caughtAt+1.12;
}
export function makePilotRide(rider){
  let s=makeRide(false,rider);
  const key=JSON.stringify([activeBreak().id,s.board,s.gear,s.launchMode,s.weather,s.timeOfDay,surgeActive(activeBreak())]);
  if(last?.key===key)return copy(last.frame);
  for(let i=0;i<10*simulationHz&&!s.end&&!ready(s);i++)autopilot(s,fixedStep);
  // In hostile conditions a demo can fail before the camera cuts in.
  // Show that launch from its start, never cache a terminal frame.
  if(shouldReset(s))s=makeRide(false,rider);
  s.title=true;
  s.titleStart=s.elapsed;
  last={key,frame:copy(s)};
  return s;
}
export function shouldReset(s){
  if(s.end||s.backside||s.stability<.28)return true;
  const age=s.elapsed-(s.titleStart??s.elapsed);
  if(s.open)return age>60||(age>4&&!s.wing&&s.tow&&s.wet<3);
  return age>18||s.foam>.51||s.outside&&age>5;
}
