// One explicit Coulomb coefficient supplied by the experiment. No data
// were available to identify a static/kinetic pair for this deck. Velocities
// and impulse per reduced mass use the local moving sole frame.
import {Vector3 as V} from './vendor/three.module.min.js';
const {max,min,sqrt}=Math;
const scale=(v,x)=>v.clone().multiplyScalar(x);
const plane=(v,n)=>v.clone().addScaledVector(n,-v.dot(n));

// Sole reaches the board at 'until' with relative velocity v. Integrate
// the instantaneous impact first and any remaining loaded time separately.
export function slide(n,v,a,travel,an,until,dt,mu,loaded=false){
  const hit=loaded?0:max(0,-v.dot(n)),tangent=plane(v,n),speed=tangent.length();
  const resistance=min(speed,mu*hit);
  const impulse=scale(n,hit);
  if(speed)impulse.addScaledVector(tangent,-resistance/speed);
  const hitLoss=.5*hit*hit+resistance*(speed-.5*resistance);
  let vel=speed>resistance?scale(tangent,1-resistance/speed):new V();
  const driven=new V();
  let slideLoss=0,shear=0,firstMomentY=0;
  const rest=dt-until,hold=an<0?rest:0;
  if(!hold){
    // A glancing strike can open again immediately, with residual slip.
    travel.addScaledVector(vel,rest).addScaledVector(a,.5*rest*rest);
    vel.addScaledVector(a,rest);
  }else{
    const at=plane(a,n),limit=-an*mu,acc=at.length(),start=vel.length();
    // A loaded foot can arrest completely only if the cone can then
    // balance the applied acceleration. First time |v+at*t| <= limit*t.
    let stop=Infinity;
    if(acc<=limit){
      if(!start)stop=0;
      else{
        const d=vel.dot(at),r=(limit-acc)*(limit+acc);
        const root=sqrt(d*d+r*start*start);
        if(d<0)stop=start*start/(root-d);
        else if(r>0)stop=(root+d)/r;
      }
    }
    function push(end,span,elapsed){
      const dv=end.clone().sub(vel).addScaledVector(a,-span);
      const mean=vel.clone().add(end).multiplyScalar(.5);
      travel.addScaledVector(mean,span);
      slideLoss-=mean.dot(dv);
      shear+=plane(dv,n).length();
      driven.add(dv);
      firstMomentY+=dv.y*(elapsed+.5*span);
      vel=end;
    }
    if(stop<=hold){
      if(stop>0)push(new V(),stop,until);
      if(stop<hold)push(new V(),hold-stop,until+stop);
    }else{
      // Midpoint friction opposes mean slide. Limit the impulse so
      // its work cannot be positive, including at a reversal.
      const mid=vel.clone().addScaledVector(at,.5*hold);
      const drag=min(limit*hold,2*mid.length());
      push(vel.clone().addScaledVector(at,hold).addScaledVector(mid.normalize(),-drag),hold,until);
    }
  }
  return {gap:.5*max(0,an)*rest*rest,vel,travel,impulse,until,hold,rotWork:0,
    friction:{hitLoss,slideLoss,driven,firstMomentY,shear,resistance,hit,speed}};
}

// Continued slide. The previous velocity is tangent to the previous
// plane. Rotation of that plane changes the required normal force by
// n' · v. Sample that term over this step, rather than treating every
// sub-millimetre correction as a new collision. Keep inertial velocity,
// travel and the corresponding signed normal work in the ledger.
export function slideOn(n,v,a,dt,mu){
  const vn=n.dot(v),normal=a.dot(n)+vn/dt;
  if(normal>=0){
    return {gap:.5*normal*dt*dt,vel:v.clone().addScaledVector(a,dt),
      travel:scale(v,dt).addScaledVector(a,.5*dt*dt),impulse:new V(),until:dt,hold:0,rotWork:0};
  }
  const out=slide(n,plane(v,n),a.clone().addScaledVector(n,vn/dt),new V(),normal,0,dt,mu,true);
  out.travel.addScaledVector(n,.5*dt*vn);
  out.rotWork=-.5*vn*normal*dt;
  return out;
}
