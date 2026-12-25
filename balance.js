import {Quaternion} from './vendor/three.module.min.js';

// Take the short arc in world space. Blending raw vectors could make the
// lean direction flip when equal and opposite loads cancel each other.
function turnToward(axis,goal,response){
  const arc=new Quaternion().setFromUnitVectors(axis,goal);
  axis.applyQuaternion(new Quaternion().slerp(arc,response)).normalize();
}

// The body balances opposite apparent gravity, g - a_board. Force vectors
// here are accelerations (m/s²). The solver already includes the acceleration
// that bends the trajectory, so adding v²/r again would double-count it.
export function trackLoad(s,normal,forceWithoutSupport,gravity,dt,axis){
  const resultant=s.resultant.copy(forceWithoutSupport).sub(gravity).addScaledVector(normal,s.load);
  // Hold the last loaded pose in flight or near weightlessness.
  if(resultant.lengthSq()<.25)return;
  // Two stages give the rider time to shift their weight, easing both
  // into and out of a carve. These animation times are tuned by feel.
  const response=1-Math.exp(-dt/.068);
  const goal=axis??resultant.clone().normalize();
  s.loadDirection??=s.balance.clone();
  turnToward(s.loadDirection,goal,response);
  const offset=s.balance.angleTo(s.loadDirection);
  turnToward(s.balance,s.loadDirection,Math.min(response,4.8*dt/Math.max(.0001,offset)));
  s.loadAngle??=s.lean;
  s.loadAngle+=response*(Math.atan2(s.side,s.load)-s.loadAngle);
  s.lean+=response*(s.loadAngle-s.lean);
}

// Convert into the same nose/up/toes basis used by the skeleton. The
// reflection for the goofy stance is separate from the deck rotation.
export function deckAxis(group,world){
  const axis=world.clone().applyQuaternion(group.quaternion.clone().invert());
  axis.z*=group.scale.z;
  return limitDeckLean(axis);
}

export function limitDeckLean(axis){
  const radial=Math.hypot(axis.x,axis.z);
  if(radial<1e-7)return axis.set(0,1,0);
  // Limit extreme tilts relative to the deck, particularly under the lip.
  const angle=Math.min(Math.atan2(radial,axis.y),Math.PI/3);
  const scale=Math.sin(angle)/radial;
  axis.set(axis.x*scale,Math.cos(angle),axis.z*scale);
  // The wide stance limits motion along the nose-tail axis before
  // either leg runs out of reach. Keep the lateral bank unchanged.
  if(Math.abs(axis.x)>.5){
    const yz=Math.sqrt(.75)/Math.hypot(axis.y,axis.z);
    axis.set(.5*Math.sign(axis.x),axis.y*yz,axis.z*yz);
  }
  return axis;
}

// Same approximate body masses and landmarks as the wipeout rig. Use
// board-local joint positions before the goofy reflection.
export function riderCenter({pelvis,chest,head,limbs}){
  const sum=chest.position.clone().set(0,.255,.02).applyQuaternion(chest.quaternion)
    .add(chest.position).multiplyScalar(12);
  sum.addScaledVector(pelvis.position,14).addScaledVector(head.position,5);
  for(const l of limbs){
    sum.addScaledVector(l.thigh.position,5).addScaledVector(l.shin.position,5)
      .addScaledVector(l.foot.position,2.8).addScaledVector(l.upper.position,6)
      .addScaledVector(l.lower.position,2.1).addScaledVector(l.hand.position,1.15);
  }
  return sum.multiplyScalar(1/(14+12+5+2*(5+5+2.8+6+2.1+1.15)));
}
