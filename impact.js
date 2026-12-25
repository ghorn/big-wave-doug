// Observe hull pressure at each heave midpoint. This model decides when a
// rider loses contact with the deck. It never adds another collision force.
import {g} from './draft.js';

// Uncalibrated shock limits. Distinguish a rapid water entry from the same
// impulse spread over a long carve. The integration window approximates how
// long the rider has to absorb the first hit. No immunity for holding on.
const windowSeconds=.12;
export const impactSpeed=5,impactImpulse=3;
// Resolve the 4 mm hull-pressure onset in native physics_step. Only
// refine a closing dry approach and its first compression. The preceding
// clearance sample can be half a step old. A new chart can also supply
// the approach between samples. Budget at most 16 parts for extreme entry.
const wettingDepth=.004;
export function entryParts(s,dt){
  if(s.end||s.forecast)return 1;
  const a=s.approach,hit=s.impact;
  const incoming=a&&a.backside===s.backside&&(a.gap??0)<=2*dt*a.speed;
  const speed=incoming?a.speed:hit&&!hit.done?hit.speed:0;
  return Math.min(16,Math.max(1,Math.ceil(speed*dt/wettingDepth)));
}

export function sampleImpact(s,w,dt){
  if(s.forecast||s.end)return;
  const {gap,normal,vn}=w,t=w.q.t+(s.lead||0);
  if(!normal){
    // Require a closing approach on the same water surface. Crossing from
    // the face onto the offshore chart can change the normal abruptly.
    if(gap>0){
      s.approach={t,speed:-vn,backside:s.backside,gap};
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
      if(speed>0){
        // Board speed along the water at first loaded contact. Normal
        // entry uses the conservative pair of consecutive samples above.
        const v=w.b.relative;
        const glide=Math.hypot(v.dot(w.f.up),v.dot(w.f.line));
        s.impact={t,speed,glide,impulse:0,peak:0};
      }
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
      glide:hit.glide,impulse:hit.impulse,interval:t-hit.t+dt,stand:s.stand});
  }
}
