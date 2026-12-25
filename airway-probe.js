// A geometric exposure measurement for fall traces. The water probe
// reuses its result, so copy the values before sampling the second point.
// Spray, breathing and a swimmer’s medical condition are outside the model.
import {Vector3} from './vendor/three.module.min.js';
export function observeAscent(doll,at){
  const mouth=new Vector3(),nose=new Vector3();
  return function sample(){
    doll.facePoints(mouth,nose);
    const {depth:lipDepth,geometricDepth:lipGeom=lipDepth,outside:lipOutside}=at(mouth);
    const {depth:noseDepth,geometricDepth:noseGeom=noseDepth,outside:noseOutside}=at(nose);
    const {depth:headDepth}=at(doll.skull.p);
    return {lipDepth,noseDepth,headDepth,openDepth:Math.max(lipDepth,lipGeom,noseDepth,noseGeom),
      openOutside:lipOutside&&noseOutside};
  };
}
