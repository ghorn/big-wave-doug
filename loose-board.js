// Rigid, free-floating board. Integrate in the same frame as the ragdoll.
// Inertia and forces are per kg. The shape is symmetric about the stringer.
import {Vector3,Quaternion} from './vendor/three.module.min.js';
import {drag,immersed} from './wash.js';
import {g,density,boardMass} from './draft.js';
import {loungeHull,loungeHalfLength,waterline} from './hull.js';
const V=(...a)=>new Vector3(...a);
const {min,max,exp}=Math;
export function looseBoard(rig,velocity,spin,doll){
  const {half,beam,thickness}=rig.hull;
  const mass=boardMass(rig),tetherLength=rig.float?0:rig.bodyboard?1.15:2.75;
  const position=rig.group.position.clone(),rotation=rig.group.quaternion.clone();
  const omega=spin.clone(),v=velocity.clone();
  const stations=rig.float?Array.from({length:3*loungeHull.channels},(_,j)=>{
    const z=beam*((2*Math.floor(j/3)+1)/loungeHull.channels-1);
    return V((j%3-1)*loungeHalfLength(z)*2/3,0,z);
  }):[V(),V(half*.76,rig.bodyboard?.009:.035),V(-half*.76,rig.bodyboard?.004:.027),V(0,0,beam*.8),V(0,0,-beam*.8)];
  const I=V(beam**2*.32,(half**2+beam**2)*.29,half**2*.29);
  if(rig.float)I.set(beam**2/3,(beam**2+half**2)/3,half**2/3);
  // For a detached foil board, distribute a share of the board mass
  // down the mast. The keel, submerged tips and tail all tumble together.
  const blades=rig.hull.foil?[V(-.08,-.955,-.39),V(-.08,-.955,.39),V(-.77,-.91,0),V(-.32,-.48,0)]:[];
  for(const {x,y,z} of blades)I.addScaledVector(V(y*y+z*z,x*x+z*z,x*x+y*y),.075);
  const inverse=new Quaternion(),arc=new Quaternion();
  const rollAxis=V(1,0,0),yawAxis=V(0,1,0);
  // With fixed world angular momentum L, split the rotational energy
  // into |L|²/(2 Iz) and the body X and Y corrections. Each part is
  // a pure rotation. The small Y correction straddles the faster roll.
  // This avoids feeding pitch/yaw energy into roll in a long tumble.
  function bodyTurn(axis,angleScale){
    const component=moment.dot(u.copy(axis).applyQuaternion(rotation));
    rotation.multiply(arc.setFromAxisAngle(axis,component*angleScale));
  }
  const r=V(),p=V(),u=V(),dv=V(),moment=V(),normal=V(),arm=V(),pull=V();
  const tail=V(),ankle=doll.ankle;
  const plug=()=>tail.set(-.91*half,rig.bodyboard?.029:.035,0).applyQuaternion(rotation).add(position);
  function impulseAt(impulse,at){
    v.addScaledVector(impulse,1/mass);
    const dv=moment.subVectors(at,position).cross(impulse).multiplyScalar(1/mass);
    omega.add(dv.applyQuaternion(inverse.copy(rotation).invert()).divide(I).applyQuaternion(rotation));
  }
  // Keep the pre-impulse sample. Sampling separation again after the
  // board moves would pair different geometry with this force.
  let leashLength=0,tension=0;
  function step(dt,at,floor){
    const impulse=V(),torque=V();
    function add(delta,lever){
      impulse.add(delta);
      torque.add(moment.crossVectors(lever,delta));
    }
    inverse.copy(rotation).invert();
    normal.set(0,1,0).applyQuaternion(rotation);
    for(const station of stations){
      r.copy(station).applyQuaternion(rotation);
      p.copy(position).add(r);
      const water=at(p);
      const wet=immersed(water.depth,.52*thickness)*(water.liquid??1);
      const mixture=water.mixture;
      u.crossVectors(omega,r).add(v);
      dv.copy(u);
      drag(dv,water.velocity,wet*(mixture??1),1.25,dt);
      dv.sub(u);
      const approach=water.velocity.dot(water.normal)-u.dot(water.normal);
      const slap=max(0,approach)*Math.abs(normal.dot(water.normal));
      dv.addScaledVector(water.normal,wet*(mixture??1)*dt*min(62,slap*slap*2.1));
      // Integrate the local wetted cross-section under the empty raft.
      // Limit large impulses on deep re-entry like the loose board.
      const lift=rig.float?min(7.5,density*waterline(rig,water.depth+loungeHull.radius).volume/mass):wet*7.5;
      dv.y+=dt*lift*g*(mixture??(1-.48*water.foam));
      const penetration=floor(p.x,p.z)+(rig.bodyboard||rig.float?thickness/2:.04)-p.y;
      if(penetration>0)dv.y+=dt*max(0,740*penetration-30*u.y);
      add(dv.multiplyScalar(1/stations.length),r);
    }
    for(const station of blades){
      r.copy(station).applyQuaternion(rotation);
      p.copy(position).add(r);
      const water=at(p);
      u.crossVectors(omega,r).add(v);
      dv.copy(u);
      const liquid=water.mixture===undefined?1:(water.liquid??1)*water.mixture;
      drag(dv,water.velocity,immersed(water.depth,.045)*liquid,1.45,dt);
      dv.sub(u);
      const penetration=floor(p.x,p.z)+.025-p.y;
      if(penetration>0)dv.y+=dt*max(0,740*penetration-30*u.y);
      add(dv.multiplyScalar(.075),r);
    }
    // Soft, unilateral deck contact. The unweighted board can slide
    // beneath the rider or roll free. Share each impulse with the body.
    for(const a of doll.particles){
      arm.subVectors(a.p,position).applyQuaternion(inverse);
      if(rig.float){
        if(Math.abs(arm.z)>beam||Math.abs(arm.x)>loungeHalfLength(arm.z))continue;
      }else if(Math.abs(arm.x)>half||Math.abs(arm.z)>beam*(1-(rig.bodyboard?.17:.53)*(arm.x/half)**2))continue;
      const reach=a.radius+.5*thickness;
      if(Math.abs(arm.y)>=reach)continue;
      r.subVectors(a.p,position);
      u.crossVectors(omega,r).add(v).sub(a.v);
      const sign=arm.y>=0?1:-1;
      const press=dt*max(0,260*(reach-Math.abs(arm.y))+9*sign*u.dot(normal));
      dv.copy(normal).multiplyScalar(-sign*press*a.mass/(mass+a.mass));
      add(dv,r);a.v.addScaledVector(dv,-mass/a.mass);
    }
    const length=pull.subVectors(ankle.p,plug()).length();
    leashLength=tetherLength?length:0;
    tension=0;
    if(tetherLength&&length>tetherLength){
      pull.multiplyScalar(1/length);r.subVectors(tail,position);
      const opening=u.crossVectors(omega,r).add(v).sub(ankle.v).dot(pull);
      tension=max(0,105*(length-tetherLength)-14*opening);
      dv.copy(pull).multiplyScalar(tension*dt/mass);
      add(dv,r);ankle.v.addScaledVector(dv,-mass/ankle.mass);
    }
    v.add(impulse);v.y-=g*dt;
    position.addScaledVector(v,dt);
    // World angular momentum, integrated in the principal axes.
    moment.copy(omega).applyQuaternion(inverse).multiply(I).applyQuaternion(rotation).add(torque);
    const yaw=.5*dt*(1/I.y-1/I.z);
    bodyTurn(yawAxis,yaw);
    bodyTurn(rollAxis,dt*(1/I.x-1/I.z));
    bodyTurn(yawAxis,yaw);
    rotation.premultiply(arc.setFromAxisAngle(u.copy(moment).normalize(),moment.length()*dt/I.z)).normalize();
    omega.copy(moment).applyQuaternion(inverse.copy(rotation).invert()).divide(I).applyQuaternion(rotation).multiplyScalar(exp(-.035*dt));
  }
  return {position,rotation,v,omega,mass,tetherLength,get leashLength(){return leashLength},get tension(){return tension},float:rig.float,impulseAt,step,plug};
}
