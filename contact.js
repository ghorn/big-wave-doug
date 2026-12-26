import {wasm} from './native.js';
import {mass,physics,g,boardMass} from './draft.js';

export const grace=1;
// Left bank in the solver's nose / left / up convention. The art rig
// uses +Z right and rotates in the opposite sense. Both use the same
// bank and foil incidence, including tilted and inverted sections.
export const maxBank=.14;
export function bankAngle(s,slope){
  if(s.foilWet)return s.foilBank;
  // A board banks relative to the local tangent. The rider's filtered
  // lean and the slope are not additional rotations of its pressure patch.
  if(!s.foil&&!s.body&&!s.float&&!s.bodyboard)return maxBank*(s.edge||0)*s.stand;
  return .22*slope+maxBank*(s.edge||0)*s.stand+.11*(s.lean||0);
}

// Measure signed apparent weight through the deck, independently of
// hull-to-water clearance, requested curvature and filtered overload.
export function stepContact(s,dt,normalAccel,handAccel,t){
  if(s.body||s.end)return;
  const kg=s.board.kg||mass;
  wasm.deck_contact(dt,normalAccel,handAccel,boardMass(s)/kg,
    s.negativeTime,s.footGap,s.footSpeed,s.replant,s.replantRate);
  s.footGap=physics[72];s.footSpeed=physics[73];
  s.replant=physics[74];s.replantRate=physics[75];
  recordDemand(s,physics[70],physics[71],t);
}

export function recordDemand(s,demand,time,t){
  s.deckG=demand;s.negativeTime=time;
  s.negativePeak=s.negativeTime?Math.min(s.negativePeak,s.deckG):0;
  if(s.negativeTime+1e-10>=grace){
    s.end='separated';
    s.cause=Object.freeze({kind:'separated',t,value:s.negativeTime,unit:'s',
      limit:grace,minimum:s.negativePeak,gap:s.footGap});
  }
}

export function deckContact(s,w,across,dt){
  if(s.body||s.end)return;
  const {q,f,e,force}=w;
  const bank=bankAngle(s,Math.asin(Math.max(-1,Math.min(1,across.y))));
  const pitch=s.foilWet?e.pitch:0;
  const x=-Math.sin(pitch),y=Math.sin(bank)*Math.cos(pitch),z=Math.cos(bank)*Math.cos(pitch);
  const dot=v=>z*f.n.dot(v)+y*across.dot(v)+(x?x*e.nose.dot(v):0);
  const up=z*f.n.y+y*across.y+(x?x*e.nose.y:0);
  const onBody=(w.air?dot(w.air.load):0)+(e?dot(e.wing)+dot(e.towForce):0)+(w.jet?dot(w.jet.bodyForce):0)+(e?.wingWaterAccel?dot(e.wingWaterAccel):0);
  stepContact(s,dt,dot(force)+g*up,onBody,q.t+(s.lead||0)+dt*.5);
}
