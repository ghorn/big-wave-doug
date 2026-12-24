// Effort acts on the diver’s posture. The shoulder/hip
// cage reacts against each limb, so no net thrust or spin is applied.
// Effort bounds and overload response are game estimates.
import {Vector3} from './vendor/three.module.min.js';
import {g} from './draft.js';
const V=()=>new Vector3();
const {min,max}=Math;

export function prepareBail(doll,release,spin,feet,nose){
  const {hip,ribs,skull,shoulders,cage,chains,scale}=doll;
  // Authority to push from the trailing foot only. Even with no purchase
  // on the deck, the rider will still try to put both hands overhead.
  const height=1.7*scale,speed2=max(0,release.dot(nose))**2;
  const spin2=spin.lengthSq()*height/g;
  const drive=speed2/(speed2+g*height);
  const effort=feet*(drive/(1+spin2*spin2))**2;
  const along=V(),initialWater=V().subVectors(doll.velocity,release);
  const mass=cage.reduce((s,p)=>s+p.mass,0);
  const center=V(),r=V(),reaction=V(),moment=V(),force=V(),aim=V();
  const up=V(),across=V(),swing=V(),turn=V();
  const core=[...cage,skull];
  let control=1,reserve=1;
  function brace(dt,water=initialWater){
    if(doll.lost.length)control=reserve=0;
    if(control<.001){control=0;return}
    center.set(0,0,0);
    for(const a of cage)center.addScaledVector(a.p,a.mass/mass);
    const [left,right]=shoulders;
    across.subVectors(right.p,left.p).normalize();
    up.lerpVectors(left.p,right.p,.5).sub(hip.p);
    // Transverse angular speed from the change in torso direction.
    // Ignore yaw around the diver's own long axis.
    turn.lerpVectors(left.v,right.v,.5).sub(hip.v);
    swing.crossVectors(up,turn).divideScalar(max(.001,up.lengthSq()));
    up.normalize();

    // A wet core can still hold a dive. Only a violent broadside entry,
    // hard bottom strike or high centrifugal load can overwhelm the pose.
    // Use mass-weighted normal speed squared over the core, not hand slap.
    let entry=0,bottom=0;
    for(const a of core){
      entry+=a.mass*(a.slam||0)**2;
      bottom=max(bottom,a.hit);
    }
    entry/=mass+skull.mass;
    // Express loads relative to a fall through one body length and the
    // acceleration at the ends of a tumbling body. Water yields more
    // than the bottom. Keep the worst overload for this short fall.
    const load=max(entry/(2*g*height),bottom**2/(g*height),swing.lengthSq()*height/(8*g));
    const excess=min(1,max(0,load-1));
    reserve=min(reserve,1-excess*excess*(3-2*excess));
    control+=(reserve-control)*(1-Math.exp(-dt*40));

    // Follow motion through the local water, softening the directional
    // cue near rest. Keep the head between the arms and the legs trailing.
    along.subVectors(doll.velocity,water);
    along.divideScalar(Math.sqrt(1+along.lengthSq()));
    moment.set(0,0,0);reaction.set(0,0,0);
    function guide(p,root,span,rate,limit){
      // Damp relative to the moving torso so a rigid rotation does not
      // fight the joint damper. The cage takes the opposite impulse.
      force.subVectors(root.p,p.p).addScaledVector(aim,span*scale)
        .multiplyScalar(rate*rate).addScaledVector(root.v,1.6*rate).addScaledVector(p.v,-1.6*rate)
        .addScaledVector(turn.crossVectors(swing,aim),span*scale*1.6*rate)
        .clampLength(0,limit*scale).multiplyScalar(dt*p.mass*control);
      p.v.addScaledVector(force,p.w);
      reaction.sub(force);
      moment.sub(r.subVectors(p.p,center).cross(force));
    }
    aim.copy(up).addScaledVector(along,.12).normalize();
    guide(skull,ribs,.38,14,24);
    for(const {root,mid,end,leg,side,a,b} of chains){
      aim.copy(up).multiplyScalar(leg?-1:1).addScaledVector(across,-side.s*(leg?.05:.25))
        .addScaledVector(along,leg?-.14:.36).normalize();
      guide(mid,root,a,leg?15:23,leg?34:72);
      guide(end,root,a+b,leg?15:23,leg?45:92);
    }
    doll.distribute(cage,center,mass,reaction,moment);
  }
  return {brace,effort,get control(){return control},get slammed(){return reserve<.5}};
}
