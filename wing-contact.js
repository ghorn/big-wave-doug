import * as T from './vendor/three.module.min.js';
import {activeBreak} from './breaks.js';
import {createDoug,baySuit,tropicalSite} from './surfer.js';
import {riderIndex} from './lineup.js';
import {poseRider} from './rider-pose.js';
import {poseHandWing,wingStance,wingUpright} from './wing-pose.js';
import {wingChordAngle,wingCloth,wingLuff,wingLuffRadius,wingSpread} from './wing-shape.js';
import {designValue,foilFields} from './design.js';
import {foilFlow,seaSample,seaContactSamples} from './conditions.js';
import {clamp} from './math.js';
import {density,mass,boardMass} from './draft.js';
import {activePress} from './sole.js';
import {inertia} from './dynamics.js';

const V=(...args)=>new T.Vector3(...args);
const {sqrt,sign,max}=Math;
const stanceFor=wingStance();
const defaultYaw=V(0,1,0);

// One CPU-only kinematic rig, never attached to a scene or renderer.
// Current simulation state and the authored arm solve are its only inputs.
let probe,probeKey;
let canopy;
export function tipPose(s,openField=null){
  const site=activeBreak(),index=max(0,riderIndex(s.board?.name));
  const key=site.id+':'+index;
  if(!probe||key!==probeKey){
    probe?.dispose();
    probe=createDoug(T,index,tropicalSite(site),undefined,baySuit(site),true);
    probeKey=key;
  }
  canopy??={wing:new T.Group(),up:V(),correction:new T.Quaternion(),
    spread:wingSpread(),chordAngle:wingChordAngle()};
  const stance=stanceFor(s), hand=s.flagHand||sign(stance.tack)||1;
  const vane=s.flagHeading??Math.atan2(s.apparentVector.z,s.apparentVector.x);
  const scale=sqrt(designValue(s.board?.design,'wing')/foilFields.wing[2]);
  poseRider(s,probe,stance,openField??(s.open?seaSample(s.position.x,s.position.z,s.elapsed,s.weather):null));
  probe.rig.body.position.y+=.022;
  poseHandWing(s,probe.rig,canopy,stance.tack,s.flagFraction,hand,vane,scale,true);
  const {group}=probe;
  group.position.x+=s.position.x;
  group.position.z+=s.position.z;
  group.updateMatrix();
  canopy.wing.updateMatrix();
  return {matrix:new T.Matrix4().multiplyMatrices(group.matrix,canopy.wing.matrix),scale};
}

const stations=[];
function tube(path,radius,lo,hi,steps,part){
  for(let i=0;i<steps;i++){
    const a=lo+(hi-lo)*i/steps,b=lo+(hi-lo)*(i+1)/steps,mid=.5*(a+b);
    stations.push({a:path(a),b:path(b),center:path(mid),radius:radius(mid),part});
  }
}
// Contact uses the luff tube and reinforced tip seam. Their shape and
// radii come from the same canopy as the art, without sampling a mesh.
for(const side of [-1,1]){
  tube(a=>wingLuff(a,side),wingLuffRadius,.66,1,6,'luff');
  tube(b=>wingCloth(1,b+.164*Math.sin(b*Math.PI),side),()=>.013,0,1,5,'tip');
}

function* wetSections({matrix,scale},time,weather){
  const centers=stations.map(line=>line.center.clone().applyMatrix4(matrix));
  const rows=seaContactSamples(centers,time,weather);
  for(let i=0;i<stations.length;i++){
    const line=stations[i],center=centers[i];
    const nx=-rows[5*i+3],nz=-rows[5*i+4];
    // Same operation order as Vector3.normalize, without allocating the
    // normal for the sections this test can reject.
    const ny=1/(sqrt(nx*nx+1+nz*nz)||1);
    const level=rows[5*i+2],depth=(level-center.y)*ny,radius=scale*line.radius;
    if(depth<=-radius)continue;
    const normal=V(nx*ny,ny,nz*ny);
    const start=line.a.clone().applyMatrix4(matrix),end=line.b.clone().applyMatrix4(matrix);
    const axis=end.sub(start),length=axis.length();
    const velocity=V();
    foilFlow(center.x,center.z,time,weather,max(0,level-center.y),velocity);
    yield {center,length,axis:axis.divideScalar(length),radius,part:line.part,
      water:{normal,depth,velocity:velocity.negate()}};
  }
}

// Project the wet portion of a circular section into the crossflow
// silhouette. depth is positive into water, not the tip's total plunge.
export function wetTubeWidth(radius,depth,normal,axis,flowDirection){
  const q=normal.clone().addScaledVector(axis,-normal.dot(axis));
  const reach=q.length()*radius;
  if(depth<=-reach)return 0;
  if(depth>=reach)return 2*radius;
  const ratio=depth/reach;
  const span=V().crossVectors(axis,flowDirection).normalize();
  const dot=clamp(q.normalize().dot(span),-1,1);
  const chord=sqrt((1-ratio*ratio)*(1-dot*dot));
  const positive=dot<=ratio?1:ratio*dot+chord;
  const negative=-dot<=ratio?1:-ratio*dot+chord;
  return radius*max(0,positive+negative);
}

export function dragContacts(parts,position,kg,yawInertia,dt,sample,velocityAt,cD=1,yawAxis=defaultYaw){
  let loss=0,area=0,depth=0,relativePeak=0,wetCount=0;
  const force=V(),moment=V();
  const receipts=[];
  function add(p,F,velocity,relative,wetArea,depthAt,normalSpeed){
    const arm=p.center.clone().sub(position);
    wetCount++;
    area+=wetArea;
    depth=max(depth,depthAt);
    relativePeak=max(relativePeak,normalSpeed);
    force.add(F);
    moment.add(arm.clone().cross(F));
    loss-=F.dot(relative);
    receipts.push({force:F,arm,velocity,relative,part:p.part,depth:depthAt,wetArea});
  }
  for(const p of parts){
    const water=p.water??sample(p.center,p.radius);
    if(!water)continue;
    const velocity=velocityAt(p.center);
    const relative=velocity.clone().sub(water.velocity);
    const crossFlow=relative.clone().addScaledVector(p.axis,-relative.dot(p.axis));
    const speed=crossFlow.length();
    if(!speed)continue;
    const flowDirection=crossFlow.multiplyScalar(1/speed);
    const wetArea=p.length*wetTubeWidth(p.radius,water.depth,water.normal,p.axis,flowDirection);
    if(!wetArea)continue;
    // Section crossflow drag. One point force and its actual lever arm.
    const F=flowDirection.multiplyScalar(-.5*density*cD*wetArea*speed*speed);
    add(p,F,velocity,relative,wetArea,water.depth+p.radius,speed);
  }
  if(!wetCount)return null;
  // Integrate one bounded drag impulse. This dissipates relative motion
  // in the degrees this solver actually advances (translation and yaw).
  const angular=moment.dot(yawAxis);
  const quadratic=force.lengthSq()/kg+angular*angular/yawInertia;
  const scale=loss>0?1/(1+dt*quadratic/loss):0;
  return {force:force.multiplyScalar(scale),moment:moment.multiplyScalar(scale),scale,
    loss:scale*loss,area,depth,relativePeak,wetCount,receipts};
}

export function stepWingContact(s,dt){
  s.wingWater=null;
  if(!s.open||!s.wing||s.driver||s.kick||!s.wantStand||wingUpright(s)<1||s.end){
    return;
  }
  const deck=seaSample(s.position.x,s.position.z,s.elapsed,s.weather);
  const parts=wetSections(tipPose(s,deck),s.elapsed,s.weather);
  const yawAxis=V(-deck.dx,1,-deck.dz).normalize();
  const kg=s.board.kg||mass;
  // The authored canopy has no angular momentum of its own. Use the
  // resolved rider/board motion rather than differentiating a kinematic
  // arm or bank correction that can move the art without doing work.
  const spin=yawAxis.clone().multiplyScalar(s.angular);
  const fore=V(Math.cos(s.turn),0,-Math.sin(s.turn));
  // The contact's material point follows modeled leg extension and the
  // free rider drift. That drift excludes the separate extension rate.
  const leg=V(0,(s.legRate||0)*s.stand,0);
  const freeFeet=activePress(s);
  const drift=freeFeet?s.footDrift:null;
  const handBase=s.velocity.clone().add(leg);
  if(drift)handBase.add(drift);
  const movingMass=freeFeet?kg-boardMass(s):kg;
  const materialVelocity=p=>handBase.clone()
    .add(V().crossVectors(spin,p.clone().sub(s.position)))
    .addScaledVector(fore,s.rigRate||0);
  s.wingWater=dragContacts(parts,s.position,movingMass,kg*inertia(s.board),dt,
    null,materialVelocity,s.wingCatchCd??1,yawAxis);
}
