import {Quaternion,Vector3} from './vendor/three.module.min.js';
import {smooth} from './math.js';
const V=(...args)=>new Vector3(...args);

// Wrist travel in the rider's forward, outboard and upward directions
// (metres per unit pull). Pose targets, not measured arm kinematics.
export const frontTravel={x:.035,side:.018,up:.017};
export const rearTravel={x:.055,side:.225,up:.180};
// Approximate load at the midpoint of the two grips. This includes the
// rear wrist's longer arc without treating the whole sail as the back hand.
export const gripTravel={
  x:(frontTravel.x+rearTravel.x)/2,
  side:(frontTravel.side+rearTravel.side)/2,
  up:(frontTravel.up+rearTravel.up)/2
};

export function carryCant(s,low,sheet,pull){
  const clearance=s.open?(.052+.144*smooth(Math.abs(s.edge||0)/.48))*pull:0;
  return .53-.11*low+.095*sheet-clearance-(s.cant||0);
}

// The rendered loaded-handle axis starts from the canopy pose and
// partially aligns to the front/back wrist span (gear-art.js:rearPull).
// Recreate that axis with a nominal .53 rad torso yaw; actual deck and
// chest rotations and hand intersection constraints remain unobserved.
export function poweredChord(s,tack,pull){
  const reflected=s.handedness??1,renderTack=tack*reflected;
  const pitch=.21+.022*Math.sin(2*(s.t??0)),yaw=.18*renderTack;
  const base=V(Math.cos(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.sin(yaw)*Math.cos(pitch));
  const side=Math.sign(renderTack)||1;
  const twist=1.04-1.18*renderTack+(s.nominalTorsoYaw??.53);
  const shoulder=V(.418*side*Math.cos(twist),0,-.418*side*Math.sin(twist));
  const wish=V(.035+(rearTravel.x-frontTravel.x)*pull,.131+(rearTravel.up-frontTravel.up)*pull,
    side*(-.065+(rearTravel.side-frontTravel.side)*pull)).add(shoulder).normalize();
  const weight=smooth((Math.abs(renderTack)-.37)/.50);
  const align=new Quaternion().setFromUnitVectors(base,wish);
  base.applyQuaternion(align.slerp(new Quaternion(),1-weight));
  return V(base.x,reflected*base.z,base.y);
}
