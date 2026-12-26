import {Vector3 as V} from './vendor/three.module.min.js';
import {balanceHeight,boardMass,g,mass} from './draft.js';
import {footPrint} from './deck-space.js';
import {bankAngle} from './contact.js';
import {clamp} from './math.js';
import {limitDeckLean} from './balance.js';

// Center locations from the standing ankle targets. Both soles have an
// illustrative lateral support half-width; port/starboard are board-side
// pressure totals, independent of which anatomical foot leads.
export const surfFeet=Object.freeze({rear:-.532,front:.318,halfWidth:.12});
export const wingFeet=Object.freeze({rear:-.424,front:.233,halfWidth:.12});
const minReaction=.01;

export function clearFootLoad(s,t=s.elapsed,reason='unloaded'){
  Object.assign(s.footLoad??={},{
    t,reason,supported:false,limited:false,normal:0,weight:0,
    front:0,rear:0,port:0,starboard:0,frontPort:0,frontStarboard:0,rearPort:0,rearStarboard:0,
    foreCenter:null,sideCenter:null,requestedFore:null,requestedSide:null,
    rollResidual:0,pitchResidual:0,yawResidual:0,shear:0,normalDemand:0,deckNormal:0
  });
  return s.footLoad;
}

// Resolve a requested wrench into four nonnegative normal reactions.
// Use the feasible center of pressure nearest the requested point on
// the rectangular stance. The four-way split is the separable solution.
export function splitFootLoad(force,moment,feet,out){
  const normal=force.y;
  out.normalDemand=normal;
  if(!Number.isFinite(normal)||normal<=minReaction)return out;

  const x=moment.z/normal,z=-moment.x/normal;
  const fore=clamp(x,feet.rear,feet.front),side=clamp(z,-feet.halfWidth,feet.halfWidth);
  const forward=(fore-feet.rear)/(feet.front-feet.rear);
  const outside=(side+feet.halfWidth)/(2*feet.halfWidth);
  const front=normal*forward,rear=normal-front;
  return Object.assign(out,{
    reason:null,supported:true,limited:fore!==x||side!==z,normal,
    front,rear,port:normal*(1-outside),starboard:normal*outside,
    frontPort:front*(1-outside),frontStarboard:front*outside,
    rearPort:rear*(1-outside),rearStarboard:rear*outside,
    foreCenter:fore,sideCenter:side,requestedFore:x,requestedSide:z,
    rollResidual:moment.x+side*normal,pitchResidual:moment.z-fore*normal,
    yawResidual:moment.y,shear:Math.hypot(force.x,force.z)
  });
}

// Standing rider inverse dynamics in the deck's nose / up / starboard
// axes. 'effective' is acceleration minus gravity at the board origin.
// Hdot uses an illustrative uniform ellipsoid for the rider about CoM.
export function riderWrench({kg,com,effective,omega,alpha,hand,grip,atCenter}){
  const X=.18,Y=.74,Z=.22;
  const inertia=new V(Y*Y+Z*Z,X*X+Z*Z,X*X+Y*Y).multiplyScalar(kg/5);
  const acceleration=effective.clone().add(new V().crossVectors(alpha,com))
    .add(new V().crossVectors(omega,new V().crossVectors(omega,com)));
  const total=acceleration.multiplyScalar(kg);
  const spin=alpha.clone().multiply(inertia)
    .add(new V().crossVectors(omega,omega.clone().multiply(inertia)));
  return {
    force:total.clone().sub(hand).sub(atCenter),
    moment:spin.add(new V().crossVectors(com,total.sub(atCenter)))
      .sub(new V().crossVectors(grip,hand))
  };
}

export function measureFootLoad(s,{q,f,e,force,jet,air},across,gravity,yawAccel,dt){
  const out=clearFootLoad(s,q.t+(s.lead||0));
  if(!s.wantStand||s.stand<.98||s.body||s.bodyboard||s.float){
    out.reason='not standing';return;
  }
  if(s.footGap||s.kick||s.end||s.deckG<=0)return;
  // This two-foot inverse estimate assumes a fixed stance. The actual
  // impulses remain available under the sole trace through slip.
  if(s.tractionLimit!==undefined&&(s.sliding||footPrint(s).held<2)){
    out.reason=s.sliding?'sliding':'one foot';return;
  }
  if(s.wing&&Math.abs(s.footSide??1)<.98){
    out.reason='stepping';return;
  }
  const total=s.board.kg||mass,deckMass=boardMass(s),kg=total-deckMass;
  const fore=f.line.clone().multiplyScalar(Math.cos(q.turn)).addScaledVector(f.up,Math.sin(q.turn));
  const bank=bankAngle(s,Math.asin(clamp(across.y,-1,1)));
  const normal=f.n.clone().multiplyScalar(Math.cos(bank)).addScaledVector(across,Math.sin(bank));
  const right=new V().crossVectors(fore,normal);
  const pitch=s.foilWet?e.pitch:0;
  const nose=fore.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(normal,Math.sin(pitch));
  const up=normal.multiplyScalar(Math.cos(pitch)).addScaledVector(fore,-Math.sin(pitch));
  const inDeck=v=>new V(v.dot(nose),v.dot(up),v.dot(right));

  const pitchAccel=s.foilWet?e.accel:0;
  const pitchRate=s.foilWet?(q.foilPitchRate??((s.foilPitchRate||0)-.5*dt*pitchAccel)):0;
  const omega=inDeck(f.n.clone().multiplyScalar(q.angular).addScaledVector(right,pitchRate));
  const alpha=inDeck(f.n.clone().multiplyScalar(yawAccel).addScaledVector(right,pitchAccel));
  const specific=force.clone().sub(gravity);
  // The heave integrator has already removed the leg reaction from
  // its combined acceleration. Give the rider the other mass share
  // of the relative extension acceleration.
  specific.y-=(s.legY||0)*deckMass/kg;

  const axis=limitDeckLean(inDeck(s.balance));
  const height=clamp(balanceHeight-.29*s.stand*(s.kneeBend||0)+(s.legExtension||0)+(s.surfHip||0),.4,.95);
  const com=axis.multiplyScalar(height);
  com.x+=-.075+.13*s.trim;
  const hand=new V();
  const atCenter=new V();
  if(e){
    if(e.wingNewtons)hand.copy(e.wingNewtons);
    atCenter.copy(e.wing).multiplyScalar(total).sub(hand);
    hand.addScaledVector(e.towForce,total);
  }
  if(air)atCenter.addScaledVector(air.load,total);
  const grip=new V(.16,1.25,s.wing?-.38*(s.wingTravel||0):0);
  const wrench=riderWrench({kg,com,effective:inDeck(specific),omega,alpha,hand:inDeck(hand),grip,atCenter:inDeck(atCenter)});
  // The water may load the shoulders, legs, or both at once. The
  // equivalent force and moment are about the deck origin, not the COM.
  if(jet){
    wrench.force.addScaledVector(inDeck(jet.bodyForce),-total);
    wrench.moment.addScaledVector(inDeck(jet.bodyMoment),-total);
  }
  if(e?.wingWater){
    wrench.force.sub(inDeck(e.wingWater.force));
    wrench.moment.sub(inDeck(e.wingWater.moment));
  }
  splitFootLoad(wrench.force,wrench.moment,s.wing?wingFeet:surfFeet,out);
  out.weight=out.normal/(kg*g);
  out.deckNormal=kg*g*Math.max(0,s.deckG);
}
