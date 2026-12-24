// Observe hull pressure at each heave midpoint. This model decides when a
// rider loses contact with the deck. It never adds another collision force.
import {g} from './draft.js';

// Uncalibrated shock limits. Distinguish a rapid water entry from the same
// impulse spread over a long carve. The integration window approximates how
// long the rider has to absorb the first hit. No immunity for holding on.
const windowSeconds=.12;
export const impactSpeed=5,impactImpulse=3;
export function sampleImpact(s,w,dt){
  if(s.forecast||s.end)return;
  const {gap,normal,vn}=w,t=w.q.t+(s.lead||0);
  if(!normal){
    // Require a closing approach on the same water surface. Crossing from
    // the face onto the offshore chart can change the normal abruptly.
    if(gap>0){
      s.approach={t,speed:-vn,backside:s.backside};
      s.impact=null;
    }
    return;
  }
  if(s.approach){
    const prior=s.approach;
    s.approach=null;
    if(s.backside===prior.backside&&t-prior.t<.025){
      // A single discontinuous frame must not invent a large closing speed.
      const speed=Math.min(prior.speed,-vn);
      if(speed>0)s.impact={t,speed,impulse:0,peak:0};
    }
  }
  const hit=s.impact;
  if(!hit||hit.done)return;
  if(t-hit.t>windowSeconds||vn>=0){
    hit.done=true;
    return;
  }
  // Integrate support in excess of static weight only during compression.
  // This is the hull's specific impulse (N s/kg), not a single peak g
  // sample, wing force, or total world velocity including tangential glide.
  hit.impulse+=dt*Math.max(0,normal-g*Math.max(0,w.f.n.y));
  hit.peak=Math.max(hit.peak,normal/g);
  if(hit.speed>=impactSpeed&&hit.impulse>=impactImpulse){
    s.end='impact';
    s.cause=Object.freeze({kind:'impact',t,value:hit.speed,limit:impactSpeed,unit:'m/s',
      impulse:hit.impulse,interval:t-hit.t+dt,stand:s.stand});
  }
}
