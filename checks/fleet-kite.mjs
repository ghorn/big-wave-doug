import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createFleetKite,fleetKiteModel,placeFleetKite} from '../fleet-kite.js';
import {windFleet,reachPath} from '../wind-fleet.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup} from '../conditions.js';

const rad=Math.PI/180,V=(...a)=>new T.Vector3(...a);
const scene=new T.Scene(),rig=createFleetKite(scene),body=new T.Mesh();
const hand=[V(.06,1.33,.24),V(.44,1.33,.24)];
let maxLengthError=0,maxAttachmentError=0,maxLineDifference=0,maxMotion=0;
let minDownwind=Infinity,maxDownwind=-Infinity,minHeight=Infinity,maxHeight=-Infinity;
const mirror=[];
for(const wind of [-2.7,-1,0,.4,2.8])for(const side of [-1,1]){
  for(let style=0;style<4;style++){
    const model={barEnds:hand,canopy:fleetKiteModel(style)};
    const down=V(Math.cos(wind),0,Math.sin(wind)),cross=V(-down.z,0,down.x);
    const sample=(phase,step)=>placeFleetKite(rig,body,model,{side,style,phase:phase+step},wind,.75,0);
    for(let phase=-.71;phase<44;phase+=.31){
      body.position.set(117.8,-.18,78.2);
      body.scale.z=side;
      body.rotation.set(.06,-wind+side*Math.PI/2,-.08,'YZX');
      sample(phase,0);
      const midpoint=hand[0].clone().lerp(hand[1],.5).applyMatrix4(body.matrix);
      const tether=rig.canopy.position.clone().sub(midpoint);
      const downwind=tether.dot(down),lead=tether.dot(cross)*(-side);
      assert(downwind>15&&lead>6);
      assert(tether.y>5&&tether.y<16);
      const roll=Math.asin(Math.abs(rig.span.y)/Math.cos(Math.asin(rig.axis.y)))/rad;
      assert(roll>65&&roll<86);
      assert(model.canopy.tips.every(p=>p.z< -1.5));
      const ends=rig.lines,sizes=[];
      for(let i=0;i<2;i++){
        const anchor=V().fromBufferAttribute(ends,i*2);
        const tip=V().fromBufferAttribute(ends,i*2+1);
        const expectedTip=model.canopy.tips[i].clone().applyQuaternion(rig.canopy.quaternion).add(rig.canopy.position);
        const error=Math.max(tip.distanceTo(expectedTip),Math.min(...hand.map(h=>anchor.distanceTo(h.clone().applyMatrix4(body.matrix)))));
        maxAttachmentError=Math.max(maxAttachmentError,error);
        sizes.push(anchor.distanceTo(tip));
      }
      const expected=23+style*.9,lengthError=Math.abs(Math.hypot(...sizes)/Math.SQRT2-expected);
      maxLengthError=Math.max(maxLengthError,lengthError);
      maxLineDifference=Math.max(maxLineDifference,Math.abs(sizes[0]-sizes[1]));
      const prior=rig.canopy.position.clone();
      sample(phase,.069);
      maxMotion=Math.max(maxMotion,prior.distanceTo(rig.canopy.position));
      minDownwind=Math.min(minDownwind,downwind);maxDownwind=Math.max(maxDownwind,downwind);
      minHeight=Math.min(minHeight,tether.y);maxHeight=Math.max(maxHeight,tether.y);
      if(phase<0)mirror.push([wind,side,style,downwind,tether.y,lead,phase]);
    }
  }
}
assert(maxLengthError<2e-5&&maxAttachmentError<2e-5&&maxLineDifference<.24);
assert(maxMotion>.02&&maxMotion<.26);
for(const [wind,side,style,down,y,lead,phase] of mirror){
  const matching=mirror.find(x=>x[0]===wind&&x[1]===-side&&x[2]===style&&x[6]===phase);
  assert(Math.hypot(down-matching[3],y-matching[4],lead-matching[5])<.02);
}

setBreak(breaks.find(b=>b.id==='third').index);
const weather=defaultSetup().weather;
const harbor=new T.Scene(),update=windFleet(harbor);
const anchor={elapsed:7,weather,position:V()};
update(anchor,'third',.65);
const pool=harbor.children.filter(x=>x.name==='Traffic kite canopy');
assert(pool.length>0&&pool.every(x=>x.visible));
update({...anchor,weather:{...weather,wind:0}},'third',.65);
assert(pool.every(x=>!x.visible));
assert(harbor.children.filter(x=>x.name==='Traffic kite lines').every(x=>!x.visible));
const path=reachPath(1,0,123,weather);
assert.deepEqual(path,reachPath(1,0,123,weather));
console.log(JSON.stringify({maxLengthError,maxAttachmentError,maxLineDifference,maxMotionPerTenthSecond:maxMotion,
  downwind:[minDownwind,maxDownwind],height:[minHeight,maxHeight],pool:pool.length,pairedFrames:mirror.length},null,2));
