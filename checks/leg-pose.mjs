// Replay the two ends of the pump at the same pose and water phase.
// In a browser, include the actual canopy and its two-handed grip solver.
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {poseRider} from '../display.js';
import {makeRide} from '../ride.js';
import {setBreak} from '../breaks.js';
import {wingStance,gearArt} from '../gear-art.js';
import {locals} from '../lineup.js';

const check=(ok,why)=>{if(!ok)throw Error(why)};
const gear=globalThis.document?gearArt(new T.Scene()):null,stanceFor=wingStance();
const results=[];
setBreak(8);
for(const [i,rider] of locals.entries()){
  if(rider.body||rider.float||rider.bodyboard)continue;
  const s=makeRide(false,rider),avatar=createDoug(T,i),{rig}=avatar;
  Object.assign(s,{stand:1,foil:true,turn:Math.PI/2,trim:0,flagFraction:0});
  s.weather.waves=0;
  s.balance.set(0,1,0);
  function sample(extension){
    s.legExtension=extension;
    s.rearReach=(extension+.15)/.225;
    const stance=stanceFor(s);
    poseRider(s,avatar,stance);
    gear?.update(s,avatar,stance);
    const wing=rig.group.getObjectByName('Hand wing');
    const legs=rig.limbs.map(({s:side,thigh,shin,foot,upper,lower,hand})=>{
      const thighAxis=shin.position.clone().sub(thigh.position),shinAxis=foot.position.clone().sub(shin.position);
      check(Math.abs(thighAxis.length()-.445)<1e-7&&Math.abs(shinAxis.length()-.430)<1e-7,'Leg length changed');
      if(gear&&s.wing&&(!s.flagFraction||side===stance.tack)){
        check(Math.abs(upper.position.distanceTo(lower.position)-.308)<1e-7&&
          Math.abs(lower.position.distanceTo(hand.position)-.266)<1e-7,'Arm length changed');
        const grip=new T.Vector3(s.flagFraction?.808:.248*side*stance.tack,0,0).applyQuaternion(wing.quaternion).add(wing.position);
        const palm=new T.Vector3(0,.075,.03).applyQuaternion(hand.quaternion).add(hand.position)
          .multiplyScalar(rig.body.scale.x).add(rig.body.position);
        check(palm.distanceTo(grip)<1e-6,'Hand left the handle');
      }
      return {angle:thighAxis.angleTo(shinAxis),foot:foot.position.clone(),toe:foot.quaternion.clone()};
    });
    return {y:rig.pelvis.position.y*rig.body.scale.x,legs};
  }
  for(const [tack,flag] of [[0,0],[-1,0],[-1,1],[1,0],[1,1]]){
    s.flagFraction=flag;
    s.wing=!!tack;s.wingTravel=s.footSide=tack;
    // In an unbanked pose with both feet in reach, the requested travel
    // should be exact and independent of the separate trim signal.
    const unbanked=(legExtension,trim)=>{
      avatar.update({legExtension,trim,crouch:.54,stance:stanceFor(s)});
      return rig.pelvis.position.y*rig.body.scale.x;
    };
    check(Math.abs(unbanked(.075,1)-unbanked(-.15,-1)-.225)<1e-7,'Leg stroke applied more than once');
    const bent=sample(-.15),rest=sample(0),extended=sample(.075);
    check(bent.y<rest.y&&rest.y<extended.y,'Hips must follow the stroke');
    for(const [j,leg] of rest.legs.entries()){
      check(bent.legs[j].angle>leg.angle&&extended.legs[j].angle<leg.angle,'Knee flex direction');
      for(const pose of [bent,extended]){
        check(pose.legs[j].foot.equals(leg.foot)&&pose.legs[j].toe.equals(leg.toe),'Foot moved on deck');
      }
    }
    results.push({rider:rider.name,tack,flag,travel:extended.y-bent.y});
  }
  s.wing=s.foil=false;
  const plain=sample(0),ignored=sample(-.15);
  check(plain.y===ignored.y,'Ordinary surf used a foil stroke');
}
const travel=results.map(r=>r.travel);
console.log(results.length,'foil stance cases, hip travel (m)',Math.min(...travel),Math.max(...travel),
  gear?'including wing handle contacts':'joint checks only');
