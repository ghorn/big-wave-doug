// Effort acts on the diver’s posture. The shoulder/hip
// cage reacts against each limb, so no net thrust or spin is applied.
// Effort bounds and overload response are game estimates.
import {Vector3} from './vendor/three.module.min.js';
import {approach,flightTime} from './bail.js';
import {smooth} from './shape.js';
import {g} from './draft.js';
const V=()=>new Vector3();
const {min,max}=Math;

export function prepareBail(doll,release,spin,feet,nose,balanceLoss=false){
  const {hip,ribs,skull,shoulders,cage,chains,scale}=doll;
  // Coordination estimate for the deck push. Even with no purchase
  // the rider will still try to put both hands overhead.
  const height=1.7*scale,speed2=max(0,release.dot(nose))**2;
  const spin2=spin.lengthSq()*height/g;
  const drive=speed2/(speed2+g*height);
  const effort=feet*(drive/(1+spin2*spin2))**2;
  const along=V(),initialWater=V().subVectors(doll.velocity,release);
  const mass=cage.reduce((s,p)=>s+p.mass,0);
  const center=V(),r=V(),reaction=V(),moment=V(),force=V(),aim=V();
  const up=V(),across=V(),swing=V(),turn=V(),strokeAim=V(),strokeAxis=V();
  const core=[...cage,skull];
  let control=1,reserve=1;
  const axis=V(),forward=V(),normal=V().set(0,1,0),guardAim=V();
  let recovery=0,driveEnvelope=0,stroke=0,strokePhase=0,stagger=0;
  const wide=V();
  let fold=0,sweep=0,planned=false,entered=false,swingTime=0,wind=0,course=0,guard=0,guardBlend=0;
  // Predict only how much posture adjustment to attempt. Estimate the
  // pitch available from the *actual* release impulse and pose, about the
  // transverse axis. A tilted moving plane is a short-range forecast.
  function plan(water,local){
    const h=approach(doll,local,normal);
    const v=along.subVectors(doll.velocity,water),rise=v.dot(normal);
    const time=flightTime(rise,h,normal);
    // A close, slow loss of balance is a step into water with bent
    // elbows. Use the available entry energy in the water
    // frame to blend toward a long protective reach on harder falls.
    const entryEnergy2=v.lengthSq()+spin.lengthSq()*(.5*scale)**2+2*g*h;
    guard=guardBlend=balanceLoss?1-smooth((entryEnergy2/(g*height)-1.2)/1.2):0;
    forward.copy(v).addScaledVector(normal,-rise);
    if(forward.lengthSq()<1)forward.copy(nose);
    // If the torso already leans far off the board, pitch about the
    // chest rather than trying to fold sideways across the hips.
    r.copy(up).addScaledVector(normal,-up.dot(normal));
    forward.normalize().lerp(r.normalize(),smooth((1-up.dot(normal))/.55));
    axis.crossVectors(normal,forward).normalize();
    let inertia=0,L=0;
    for(const a of doll.particles){
      r.subVectors(a.p,doll.center).cross(axis);
      inertia+=a.mass*r.lengthSq();
      L-=a.mass*r.dot(a.v);
    }
    const omega=L/max(doll.mass*(.48*scale)**2,inertia);
    // A folded hip brings the feet forward and up, rotating the chest
    // in the opposite direction. Extend when the release already has
    // enough pitch. Do not try a late tuck right before contact.
    const tilt=Math.asin(min(1,max(-1,up.dot(normal))));
    fold=.70*feet*smooth((time-.12)/.28)*smooth((tilt+.44-omega*time)/.8);
    sweep=feet*smooth((time-.18)/.28);
    swingTime=max(0,time-.42);
    course=smooth((time-.65)/.45)*feet;
  }
  function brace(dt,water=initialWater,local=undefined,steer=0,surface=0,swim=0){
    if(doll.lost.length)control=reserve=0;
    if(control<.001){
      control=driveEnvelope=stroke=0;
      for(const {end} of chains)end.palm=null;
      return;
    }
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
    if(!planned){plan(water,local);planned=true}
    if(ribs.wet>.04||skull.wet>.04)entered=true;
    // Briefly protect close to the face on entry, then let the usual
    // extended underwater brace recover as the wave moves the rider.
    if(entered)guardBlend*=Math.exp(-dt*20);
    let tuck=0;
    if(entered)fold*=Math.exp(-dt*7);
    else if(course&&local){
      // A tightening leash or yaw can spoil the initial prediction.
      // Aim the late fold in the current pitch plane. Tuck if the
      // projected rotation falls short, extend if already pitching.
      const h=approach(doll,local,normal);
      const t=flightTime(along.subVectors(doll.velocity,water).dot(normal),h,normal);
      r.crossVectors(normal,up);
      const lean=r.length();
      if(lean>.15)axis.lerp(r.normalize(),1-Math.exp(-10*dt)).normalize();
      const tilt=Math.asin(min(1,max(-1,up.dot(normal))));
      const wanted=.73*smooth((tilt+.63-swing.dot(axis)*min(.45,t))/.80);
      // Gather the knees only when falling short of the entry angle.
      // Open out into the reach as the water approaches.
      tuck=course*smooth((.93-t)/.38)*smooth((t-.15)/.24)*wanted;
      fold+=(wanted-fold)*course*(1-Math.exp(-8*dt))*smooth((.9-t)/.38);
    }
    forward.crossVectors(axis,up).normalize();
    // Separate the arms on recovery, then reach together. Their angular
    // impulse goes back into the torso via the same guide as the legs.
    // Counter a twisting launch with opposite sweeps of the wrists.
    // Recover the arms before entry. As with the tuck, any rotation
    // comes from moving mass against the torso, never a free torque.
    swingTime=max(0,swingTime-dt);
    const yaw=spin.dot(normal);
    const demand=entered?0:Math.tanh(steer+.48*yaw)*smooth(swingTime/.28);
    wind+=(demand-wind)*(1-Math.exp(-12*dt));
    const arc=sweep;
    sweep*=Math.exp(-dt*9);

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
    // Lift the face toward air once the torso actually reaches the
    // surface. The neck stays within its existing joint limits and the
    // impulse reacts into the cage, with no whole-body lift or turn.
    recovery+=(surface*reserve-recovery)*(1-Math.exp(-5*dt));
    aim.copy(up).addScaledVector(along,.12);
    aim.y+=.52*recovery;
    aim.normalize();
    guide(skull,ribs,.38,14,24);
    // Threshold the visible action only. Erasing the filter's state at
    // every small increment prevented weak efforts or short integration
    // steps from ever starting a stroke.
    driveEnvelope+=(swim*reserve-driveEnvelope)*(-Math.expm1(-7*dt));
    stroke=driveEnvelope<.002?0:driveEnvelope;
    // Start with both hands overhead. As the head nears the surface
    // the recovery hand can break clear and unload both arms at once.
    // Widen the sweep and trail one wrist by up to half a cycle instead.
    // The vertical projection of the torso sets how much of that tread
    // the posture allows. Keep a symmetric pull while still inverted.
    // Reach, time per stroke and delay rate are estimates. This changes
    // joint targets only. The water at each hand determines purchase.
    if(!stroke)strokePhase=stagger=0;
    else{
      strokePhase=(strokePhase+dt/(.95-.46*stagger))%1;
      const depth=local?.depth===undefined?Infinity:local.depth-(skull.p.y-doll.center.y);
      const near=smooth((.55-depth/scale)/.44);
      stagger+=min(.48*dt,max(-.48*dt,.5*near*stroke*max(0,up.y)-stagger));
      strokeAxis.set(0,1,0).addScaledVector(up,.42).normalize();
    }
    for(const {root,mid,end,leg,side,a,b} of chains){
      if(leg){
        // Blend the forward fold with a more compact knee bend. Keeping
        // the same target through the transition avoids a second kick.
        const bend=fold*(1-tuck),active=min(1,(bend+tuck)*3);
        turn.crossVectors(across,up).multiplyScalar(doll.mirror);
        aim.copy(up).negate().addScaledVector(across,-side.s*.05)
          .addScaledVector(along,-.14).normalize()
          .multiplyScalar(1-1.35*bend-tuck).addScaledVector(forward,bend)
          .addScaledVector(turn,tuck).addScaledVector(up,.32*tuck)
          .addScaledVector(across,side.s*(.35*tuck+.22*bend)).normalize();
        guide(mid,root,a,15+5*active,34+24*active);
        aim.addScaledVector(up,-1.15*tuck-.64*bend).normalize();
        guide(end,root,(a+b)*(1-.61*tuck-.34*bend),15+3*active,45+25*active);
      }else{
        // Put the wrists just beyond the head, entering at the
        // angle of travel. In water, small hand angles into the
        // oncoming flow load the arms against an incipient tumble.
        aim.copy(up).addScaledVector(across,-.36*side.s)
          .addScaledVector(forward,fold*.95+arc).addScaledVector(across,side.s*arc*2);
        if(!entered){
          aim.addScaledVector(normal,-.33*feet-.54*course*fold);
          aim.addScaledVector(turn.crossVectors(normal,across),-side.s*wind)
             .addScaledVector(across,side.s*Math.abs(wind));
        }
        else aim.lerp(along,.25).addScaledVector(across,-.07*side.s);
        aim.normalize();
        if(guardBlend){
          // Keep the elbows out for support and the wrists near the
          // face. Shortening the reach bends the joint without adding
          // any torque to the rider as a whole.
          guardAim.copy(up).multiplyScalar(.72).addScaledVector(across,.48*side.s)
            .addScaledVector(forward,.45).normalize();
          aim.lerp(guardAim,guardBlend).normalize();
        }
        const reach=1-.35*guardBlend,rate=1-.20*guardBlend;
        end.palm=null;
        if(stroke>0){
          const wrist=strokePhase-(side.s<0?stagger:0);
          const cycle=wrist<0?wrist+1:wrist;
          const pull=cycle<.52;
          const phase=pull?cycle/.52:(1-cycle)/.48;
          const sweepAngle=1.45*smooth(phase);
          strokeAim.copy(up).multiplyScalar(Math.cos(sweepAngle))
            .addScaledVector(strokeAxis,-Math.sin(sweepAngle))
            .addScaledVector(across,side.s*(.20+.58*Math.sin(Math.PI*phase))).normalize();
          if(stagger){
            const angle=sweepAngle-.42;
            wide.crossVectors(across,up).multiplyScalar(doll.mirror).normalize()
              .multiplyScalar(.5).addScaledVector(across,side.s*Math.cos(angle))
              .addScaledVector(strokeAxis,-Math.sin(angle)).normalize();
            strokeAim.copy(wide.lerp(strokeAim,1-2*stagger)).normalize();
          }
          aim.lerp(strokeAim,stroke).normalize();
          // Hold broadside through the pull and feather the recovery.
          // Extra pressure must come from actual hand velocity in water.
          if(pull){
            end.palm=strokeAxis;
            end.palmFraction=stroke*Math.sin(Math.PI*phase);
          }
        }
        guide(mid,root,a,rate*(entered?31:23),rate*(entered?135:72));
        guide(end,root,(a+b)*reach,rate*(entered?34:23),rate*(entered?168:92));
      }
    }
    doll.distribute(cage,center,mass,reaction,moment);
  }
  return {brace,effort,get guard(){return guard},get recovery(){return recovery},get stroke(){return stroke},get stagger(){return stagger},get fold(){return fold},get control(){return control},get slammed(){return reserve<.5}};
}
