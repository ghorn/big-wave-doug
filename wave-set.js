// Trial train of successive swells. Everything is in the same physical
// world as the first wave. Only the local sheet chart follows the next wave.
import {cadence,incidentPeriod} from './arrival.js';
import {waveSpeed,activeBreak} from './breaks.js';
import {section,flatAngle,slopeAt} from './shape.js';
import {swell} from './swell.js';
import {retireJet} from './jet-feedback.js';
import {reach,rearHeight,rearScale} from './rear.js';
export const period=incidentPeriod.swamis;
// Keep the last three seconds of wet wake in shore coordinates. A saved
// replay checkpoint may still hold these samples in the old chart.
function rebaseWake(w,row,spacing,interval){
  const n=w.history.length;
  let count=0;
  for(;count<w.count;count++){
    const i=(w.i+n-1-count)%n,p=w.history[i];
    if(!p.rear)break;
    const z=spacing+(Math.PI-p.a)*rearScale;
    if(z<0)break;
    const a=flatAngle(z,row);
    w.history[i]={...p,t:p.t-interval,a,rear:false,radius:slopeAt(a,row).radius};
  }
  w.count=count;
}
export function nextInSet(s,r){
  if(!s.series||!s.backside||s.kick||s.end)return;
  const t=s.elapsed-s.lead,c=waveSpeed(),z=s.position.z-c*t;
  const interval=s.nextInterval,clear=z+c*interval,d=reach(r,z);
  if(d<15||clear>10||clear<0)return;
  const tail=rearHeight(r,z);
  if(tail>.006)return;
  const wave=swell(t-interval,s.position.x),row=section(0,wave,true);
  // Change charts where both profiles have flat tails. Store last result
  // in the session. Split times remain elapsed since session start.
  s.setDistance=(s.setDistance||0)+s.distance;
  s.longestWave=Math.max(s.longestWave||0,s.distance);
  s.lastWave={t:s.elapsed,caught:s.caughtAt,distance:s.distance,split:s.completedAt,d,clear,tail};
  if(s.jetFeedback?.cells.size)s.jetFeedback=retireJet(s.jetFeedback);
  s.outside=false;s.series++;
  s.lead+=interval;
  cadence(s,activeBreak().id);
  Object.assign(s,wave);
  s.backside=false;
  s.travel=s.position.x;s.vx=s.velocity.x;
  s.a=flatAngle(clear,row);
  s.va=(c-s.velocity.z)/slopeAt(s.a,row).radius;
  s.caughtAt=0;s.run=0;s.returnAt=s.elapsed;s.backAt=0;s.missedAt=null;s.restAt=null;
  s.distance=0;s.completedAt=0;s.launch=0;s.restTime=0;s.exit='';
  if(s.stage==='prone')s.stage='paddle';
  if(!s.forecast)rebaseWake(s.wake,row,c*interval,interval);
}
