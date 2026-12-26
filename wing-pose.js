import * as T from './vendor/three.module.min.js';
import {clamp as unit,smooth as blend} from './math.js';
import {frontTravel,rearTravel,carryCant} from './wing-grip.js';
import {wingSpan} from './wing-shape.js';
const {PI,sin,cos,sqrt,abs,max,min,sign}=Math;
const V=(...p)=>new T.Vector3(...p);
const X=V(1),Y=V(0,1);

// The solver's positive "across" is the board's left in the wave
// frame. The unreflected deck's +Z is its RIGHT. Only after that sign
// change do we apply the rider/canvas reflection. In the rig, +Z is
// the chest side for right foot forward, -Z for left foot forward.
// The fixed-step rider controller owns the exchange, even on skipped
// frames. The renderer just reflects it into the deck's coordinates.
export function wingStance(){
  return s=>s.wing?{side:s.wingTravel,tack:s.wingTravel*s.handedness,
    feet:s.footSide*s.handedness}:undefined;
}

// Solve a single common bar position within both shoulders' reach, then
// place the wrists and elbows without stretching either arm. The local
// +Y points along each bone and the curled finger contacts are offset
// from the wrist by the dimensions of the existing hand mesh.
export function grip(rig,center,axis,pull,spacing,swap,yaw,only=0,free=0,exchange=false,poseOnly=false){
  const {chest,limbs}=rig;
  // Handle spacing is specified in board metres. The reach solver
  // operates in the rider’s joint space.
  const size=rig.body.scale.x;
  spacing/=size;
  const restTurn=free&&!poseOnly?chest.quaternion.clone().invert():null;
  chest.rotateY(yaw);
  if(restTurn)restTurn.premultiply(chest.quaternion);
  const shoulders=limbs.map(l=>V(l.s*.209,.44,.009).applyQuaternion(chest.quaternion).add(chest.position));
  const plane=pull.clone().addScaledVector(axis,-pull.dot(axis)).normalize();
  const thumb=V().crossVectors(axis,plane);
  const mid=shoulders[0].clone().lerp(shoulders[1],.5);
  center.add(mid);
  const released=s=>s===sign(free)?0:abs(free);
  // Exchange hands in sequence. The incoming hand catches the front
  // handle next to the outgoing one before that hand reaches aft.
  const offsets=limbs.map(({s})=>{
    const aft=exchange?blend((-s*swap-.08)/.92):0;
    const together=exchange?1-blend(abs(swap)):0;
    const x=exchange?spacing*(1-2*aft)+.055*s*together:s*spacing*swap;
    return axis.clone().multiplyScalar(x)
      .addScaledVector(plane,-.075-.07*sin(PI*aft)).addScaledVector(thumb,-.03+.048*s*together);
  });
  // Leave flex in both elbows so a hand changing grip overhead can
  // pass the head without driving the upper arm through it.
  const reach=.485+.079*(1-abs(swap));
  for(let i=0;i<16;i++){
    const j=i%2,d=center.clone().add(offsets[j]).sub(shoulders[j]);
    if(only&&limbs[j].s!==only)continue;
    d.multiplyScalar(1-released(limbs[j].s));
    if(d.length()>reach)center.addScaledVector(d,reach/d.length()-1);
  }
  if(poseOnly)return center.multiplyScalar(size).add(rig.body.position);
  const basis=new T.Matrix4();
  function bone(node,a,b,across){
    const y=b.clone().sub(a).normalize(),z=V().crossVectors(across,y).normalize();
    node.position.copy(a);
    node.quaternion.setFromRotationMatrix(basis.makeBasis(V().crossVectors(y,z),y,z));
  }
  for(const [i,{s,upper,lower,hand}] of limbs.entries()){
    if(only&&s!==only)continue;
    const root=shoulders[i],wrist=center.clone().add(offsets[i]);
    // Release the back hand before swinging the sail downwind.
    const rest=released(s);
    if(rest)wrist.lerp(hand.position.clone().sub(chest.position).applyQuaternion(restTurn).add(chest.position),rest);
    const chord=wrist.clone().sub(root),length=max(.001,chord.length());
    chord.normalize();
    const pole=root.clone().sub(mid).multiplyScalar(4);
    pole.y-=.46;
    pole.addScaledVector(root.clone().sub(rig.head.position),12);
    if(exchange){
      // Keep the trailing elbow low, behind the ribs, so shortening the
      // shoulder-to-grip distance is a curl instead of a raised elbow.
      const rear=blend(-s*swap)*(1-abs(free));
      pole.lerp(V(-1,-.55,.22*swap).normalize().multiplyScalar(5),rear);
    }
    pole.addScaledVector(chord,-pole.dot(chord)).normalize();
    const along=(length*length+.308**2-.266**2)/(2*length);
    const elbow=root.clone().addScaledVector(chord,along)
      .addScaledVector(pole,sqrt(max(0,.308**2-along**2)));
    const lateral=V().crossVectors(chord,pole).multiplyScalar(s);
    bone(upper,root,elbow,lateral);
    bone(lower,elbow,wrist,lateral);
    hand.position.copy(wrist);
    hand.quaternion.slerp(new T.Quaternion().setFromRotationMatrix(basis.makeBasis(axis,plane,thumb)),1-rest);
    hand.children[0].morphTargetInfluences[0]=1-rest;
  }
  return center.multiplyScalar(size).add(rig.body.position);
}

// Desired wrists in deck coordinates, relative to their own shoulders.
// Solve the rigid strut between them, keeping the front wrist as anchor.
// The remaining distance error goes to the back hand, not arm stretch.
function rearPull(rig,twist,side,stroke){
  const shoulders=V(.418*side,0,0).applyAxisAngle(Y,twist).applyQuaternion(rig.chest.quaternion);
  const front=V(.165-frontTravel.x*stroke,.224-frontTravel.up*stroke,side*(.377-frontTravel.side*stroke));
  const rear=V(.130-rearTravel.x*stroke,.093-rearTravel.up*stroke,side*(.442-rearTravel.side*stroke));
  const axis=front.clone().sub(rear).add(shoulders).normalize();
  const span=shoulders.clone().add(front);
  return {anchor:front.addScaledVector(shoulders,.5),axis,span};
}

const wingNeutral=new T.Quaternion();
function trimBar(s,rig,cloth,pump,twist,weight){
  const {group}=rig,{wing}=cloth;
  // One equal-weight rotation step for chord and normal alignment.
  // Both targets are expressed in the deck frame before taking the
  // cross products (the goofy frame is reflected). A complete snap to
  // the force normal would sweep the tips underwater on a low reach.
  const inv=group.quaternion.clone().invert();
  const target=s.aimTarget.clone().applyQuaternion(inv).multiply(group.scale);
  const load=s.loadTarget.clone().applyQuaternion(inv).multiply(group.scale);
  const c=cos(cloth.chordAngle),z=sin(cloth.chordAngle);
  const chord=V(c,z,0).applyQuaternion(wing.quaternion);
  const panelNormal=V(-z,c,0).applyQuaternion(wing.quaternion);
  const turn=chord.cross(target).add(panelNormal.cross(load)).multiplyScalar(.5);
  const angle=turn.length()*weight*blend((s.stand-.45)/.49);
  if(angle>0){
    // Turn the shoulders around their own vertical axis with the
    // boom. The grip targets follow that turn so the back arm can
    // still flex on the pull. The residual tilt stays in the wrists.
    const before=X.clone().applyQuaternion(wing.quaternion);
    const bodyYaw=Y.clone().applyQuaternion(rig.chest.quaternion);
    turn.normalize();
    const yaw=turn.dot(bodyYaw)*angle;
    const rotate=new T.Quaternion().setFromAxisAngle(bodyYaw,yaw);
    twist+=yaw;
    pump.span.applyQuaternion(rotate);
    pump.anchor.applyQuaternion(rotate);
    before.applyQuaternion(rotate);
    wing.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(turn,angle));
    // Keep the front hand anchored. The opposite wrist lies on a
    // sphere around it, with radius equal to the handle spacing.
    // Therefore its extension is monotone in the angle between
    // the bar and the line from the back shoulder to the front grip.
    const u=pump.span.clone().normalize();
    const next=X.clone().applyQuaternion(wing.quaternion);
    const limit=before.dot(u);
    const dot=next.dot(u);
    if(dot<limit&&dot>-.999999){
      const goal=next.clone().addScaledVector(u,-dot).normalize()
        .multiplyScalar(sqrt(max(0,1-limit*limit))).addScaledVector(u,limit);
      const correct=new T.Quaternion().setFromUnitVectors(next,goal);
      wing.quaternion.premultiply(correct.slerp(wingNeutral,1-weight));
    }
  }
  return twist;
}

export const wingUpright=s=>blend((s.stand-.45)/.49);

export function poseHandWing(s,rig,cloth,tack,flag,hand,vane,size,poseOnly=false){
  const {wing}=cloth;
  const sheet=unit(s.sheeting??.5),pull=unit(s.rearReach??s.handPull??0);
  const {group}=rig;
  const change=blend(flag/.32);
  const swap=max(-1,min(1,tack/.49))*(1-change)+change*hand;
  // Feather the canopy overhead as the hands change sides in a gybe.
  const held=s.rope?1:s.releasedAt?1-blend((s.elapsed-s.releasedAt)/.46):0;
  const pitch=(1-held)*.21+.10*held+.022*sin(2*s.t);
  const yaw=tack*(1-held)*.18;
  // Carry the wing higher until the hull lifts clear. The arms also
  // counter some of the deck bank. This is pose, not a tip collision.
  const low=1-blend((s.gap||0)/.4);
  const level=!s.open&&s.foilWet?.92*s.foilBank*group.scale.z:0;
  const roll=level+tack*((1-held)*carryCant(s,low,sheet,pull)+.155*held);
  const spacing=.248*size;
  wing.scale.set(size,size,size*cloth.spread);
  wing.rotation.set(roll,yaw,pitch,'YZX');
  if(s.open){
    // The hands can level the canopy independently of the foil. Express
    // world up in the reflected deck coordinates, then compensate the
    // actual heel and pitch together, before computing the grips. Leave
    // a little deck motion and limit the arms' correction to 30 degrees.
    const {up,correction}=cloth;
    up.copy(Y).applyQuaternion(correction.copy(group.quaternion).invert()).multiply(group.scale);
    correction.setFromUnitVectors(Y,up);
    const tilt=2*Math.acos(min(1,correction.w));
    correction.slerp(wingNeutral,1-min(.91,(PI/6)/max(tilt,1e-6)));
    wing.quaternion.premultiply(correction);
  }
  let twist=(1-held)*(1.04-1.18*tack*(1-change)-.46*change*hand)+.88*held;
  const weight=blend((abs(tack)-.37)/.50)*(1-change)*(1-held);
  const pump=weight&&rearPull(rig,twist,sign(tack),pull);
  if(pump){
    const from=X.clone().applyQuaternion(wing.quaternion);
    const align=new T.Quaternion().setFromUnitVectors(from,pump.axis);
    wing.quaternion.premultiply(align.slerp(wingNeutral,1-weight));
  }
  if(pump&&s.aimTarget)twist=trimBar(s,rig,cloth,pump,twist,weight);
  const feather=blend((flag-.13)/.87);
  if(feather){
    // In one hand the canopy streams out leech first. Build its
    // orientation from world up and air, including the goofy reflection.
    const inv=group.quaternion.clone().invert();
    const local=v=>v.applyQuaternion(inv).multiply(group.scale);
    const nose=local(V(-cos(vane),0,-sin(vane))),up=local(Y.clone());
    const frame=new T.Matrix4().makeBasis(nose,up,V().crossVectors(nose,up));
    wing.quaternion.slerp(new T.Quaternion().setFromRotationMatrix(frame),feather);
    // Align the actual middle cloth chord with the lagged apparent
    // wind, including rider heave. The bar is offset from this chord.
    wing.rotateZ(-feather*(cloth.chordAngle+(s.flagElevation||0)));
  }
  const axis=X.clone().applyQuaternion(wing.quaternion),normal=Y.clone().applyQuaternion(wing.quaternion);
  const overhead=1-tack*tack;
  const reach=V(.37-.48*overhead,.55+.23*overhead-.21*tack*tack,tack*.49);
  if(pump){
    // Subtract the grip location and wrist offsets used by grip().
    pump.anchor.addScaledVector(axis,-spacing).addScaledVector(normal,.075)
      .addScaledVector(V().crossVectors(axis,normal),.03);
    reach.lerp(pump.anchor,weight);
  }
  const upright=wingUpright(s);
  const beside=V(-.12,-.197-min(.45,s.keel||0),tack*(2.19+wingSpan*(size*cloth.spread-1)));
  if(s.rope){
    // Flag the wing overhead in the free hand, the other holds the
    // tow bar. On release lower the wing into the loaded position.
    const point=grip(rig,V(.03,.536,.34*tack),axis,normal,0,1,0,-sign(tack)||-1,0,false,poseOnly);
    wing.position.copy(point).addScaledVector(axis,-spacing);
  }else if(upright){
    reach.lerp(V(-.218,.536,.34*tack),held);
    reach.lerp(V(0,.014,0).addScaledVector(axis,-.57*size),feather);
    reach.y+=.32*sin(PI*feather);
    reach.x+=(s.rigShift||0)/rig.body.scale.x;
    // The base torso already has about .53 rad of yaw. Bring the
    // sternum and shoulder line around with the handles, then let the
    // free arm relax when flagging instead of twisting behind the back.
    const point=grip(rig,reach,axis,normal,spacing*(1-feather),swap,twist,0,change*hand,true,poseOnly);
    point.addScaledVector(axis,-.808*feather*size);
    wing.position.lerpVectors(beside,point,upright);
  }else wing.position.copy(beside);
  if(upright<1)wing.quaternion.slerp(new T.Quaternion(),1-upright);
  return upright;
}
