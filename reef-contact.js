// Static contact for the optional Ho‘okipa shelf. Test a swept sample of
// the equipment mesh, then apply a bounded point-mass impact response.
import {Matrix4,Quaternion,Vector3} from './vendor/three.module.min.js';
import {beds,bedHeight,grid} from './bathymetry.js';
import {foilBlade,foilMast,frontBlade,tailBlade,fuselage,foilKeel,foilMount,foilBottom} from './foil-geometry.js';
import {designValue,stockDesign} from './design.js';
import {bankAngle} from './contact.js';
import {seaSample} from './conditions.js';
import {g} from './draft.js';
import {impactImpulse} from './impact.js';
const V=(...a)=>new Vector3(...a);
const {PI,asin,cos,sin,floor,ceil,min,max,exp}=Math;
const reef=beds.hookipa;
const designs=new WeakMap();
const axisX=V(1,0,0),axisZ=V(0,0,1);
const skin=.0002; // 0.2 mm separation for exact triangle-edge roundoff.
const friction=.25; // Provisional kinetic friction; no adhesion or rebound.
const memory=.12; // Same short shock timescale as the hull impact observer.
// Upper bound on reef bed elevation using minimum shelf depth, +/-2.5 m
// relief scaled by mean depth and max positive detail of 0.317 m.
const highReef=-1.62;

function makeProbes(design){
  const points=[];
  const depth=designValue(design,'mast')/100;
  const bottom=-foilKeel-depth;
  const area=designValue(design,'frontArea')/10000;
  const span=Math.sqrt(area*designValue(design,'aspect'));
  const slope=(designValue(design,'tailAngle')-stockDesign.tailAngle)*PI/180;
  let artArea=0;
  const chord=t=>foilBlade(frontBlade,0,t,0)[0]-foilBlade(frontBlade,0,t,PI)[0];
  for(let i=0;i<48;i++)artArea+=(chord(i/24-1)+chord((i+1)/24-1))*.5*frontBlade.span/48;
  const spanScale=span/frontBlade.span,chordScale=area/(artArea*spanScale);
  for(const blade of [frontBlade,tailBlade]){
    const part=blade===frontBlade?'front wing':'stabilizer';
    for(let i=0;i<=6;i++)for(const angle of [0,PI,1.25*PI,1.5*PI,1.75*PI]){
      let [x,y,z]=foilBlade(blade,bottom,i/3-1,angle);
      if(blade===frontBlade){
        x=blade.x+(x-blade.x)*chordScale;z*=spanScale;
      }else{
        const dx=x-blade.x,dy=y-bottom;
        x=blade.x+cos(slope)*dx-sin(slope)*dy;
        y=bottom+sin(slope)*dx+cos(slope)*dy;
      }
      points.push({part,p:V(x,y+foilKeel,z)});
    }
  }
  for(const x of [fuselage.aft,(fuselage.aft+fuselage.fore)/2,fuselage.fore]){
    for(const a of [-PI/2,0,PI/2])points.push({part:'fuselage',p:V(x,bottom+foilKeel-fuselage.radius*cos(a),fuselage.radius*sin(a))});
  }
  for(const u of [.5,1])for(const angle of [0,PI/2,PI,1.5*PI]){
    const [x,y,z]=foilMast(u,angle),scaled=foilMount+(y-foilMount)*(bottom-foilMount)/(foilBottom-foilMount);
    points.push({part:'mast',p:V(x,scaled+foilKeel,z)});
  }
  return {points,radius:max(...points.map(k=>k.p.length()))};
}
const stock=makeProbes(undefined);
function contactProbes(design){
  if(!design)return stock;
  let result=designs.get(design);
  if(!result){result=makeProbes(design);designs.set(design,result);}
  return result;
}

// Rebuild the same open-water deck basis and local roll/pitch as display.js.
export function reefPose(s,t){
  return {position:s.position,turn:s.turn,foilWet:s.foilWet,foilPitch:s.foilPitch,
    foilBank:s.foilBank,edge:s.edge,lean:s.lean,stand:s.stand,foil:s.foil,t,weather:s.weather};
}
function rotation(pose){
  const {dx,dz}=seaSample(pose.position.x,pose.position.z,pose.t,pose.weather);
  const up=V(0,-dz,-1).normalize(),n=V(-dx,1,-dz).normalize();
  const f=up.clone().cross(n).multiplyScalar(cos(pose.turn)).addScaledVector(up,sin(pose.turn));
  const side=f.clone().cross(n).normalize();
  n.crossVectors(side,f);
  const q=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(f,n,side));
  const spin=new Quaternion();
  q.multiply(spin.setFromAxisAngle(axisX,-bankAngle(pose,-asin(max(-1,min(1,side.y))))));
  if(pose.foilWet)q.multiply(spin.setFromAxisAngle(axisZ,pose.foilPitch||0));
  return q;
}

// The height field is piecewise planar. Crossings of x, z and x+z grid
// lines split a straight vertex sweep exactly at all triangle boundaries.
export function sweepVertex(a,b,site=reef){
  const gridTimes=[1];
  for(const [start,end] of [[a.x,b.x],[a.z,b.z],[a.x+a.z,b.x+b.z]]){
    const p=start*grid,q=end*grid;
    for(let k=floor(min(p,q))+1;k<ceil(max(p,q));k++)gridTimes.push((k-p)/(q-p));
  }
  gridTimes.sort((u,v)=>u-v);
  const displacement=b.clone().sub(a),point=a.clone();
  let before=a.y-bedHeight(site,a.x,a.z),past=0;
  const startedInside=before<0;
  for(const time of gridTimes){
    if(time===past)continue;
    point.copy(a).addScaledVector(displacement,time);
    const clear=point.y-bedHeight(site,point.x,point.z);
    if(clear<0&&clear<before){
      const t=before>0?past+(time-past)*before/(before-clear):past;
      const hit=a.clone().addScaledVector(displacement,t);
      // Sample just inside the impacted facet when the hit lies on an edge.
      const face=a.clone().addScaledVector(displacement,min(time,t+1e-7)),normal=V();
      bedHeight(site,face.x,face.z,normal);
      if(startedInside)hit.y=bedHeight(site,hit.x,hit.z);
      return {t,hit,normal,startedInside};
    }
    before=clear;past=time;
  }
}

// This is a zero-restitution point-mass impulse. It cannot increase
// kinetic energy, and the tangential reduction is bounded by |J_n| times mu.
export function groundImpulse(velocity,normal){
  const into=max(0,-velocity.dot(normal));
  const before=.5*velocity.lengthSq();
  velocity.addScaledVector(normal,into);
  const slide=velocity.length();
  if(into>0&&slide>0)velocity.multiplyScalar(max(0,1-friction*into/slide));
  return {normalImpulse:into,loss:max(0,before-.5*velocity.lengthSq())};
}

export function reefClearance(s,time,site=reef){
  const {points}=contactProbes(s.board.design);
  const pose=reefPose(s,time),q=rotation(pose),point=V();
  return min(...points.map(({p})=>{
    point.copy(p).applyQuaternion(q).add(pose.position);
    return point.y-bedHeight(site,point.x,point.z);
  }));
}

export function resolveReef(s,start,endTime,dt,site=reef){
  const stop=reefPose(s,endTime);
  const {points,radius}=contactProbes(s.board.design);
  if(site===reef&&min(start.position.y,stop.position.y)-radius>highReef)return;
  const from=rotation(start),to=rotation(stop);
  const a=V(),b=V();
  let collision,penetration=0;
  for(const {p,part} of points){
    a.copy(p).applyQuaternion(from).add(start.position);
    b.copy(p).applyQuaternion(to).add(stop.position);
    penetration=max(penetration,bedHeight(site,b.x,b.z)-b.y);
    const hit=sweepVertex(a,b,site);
    if(hit&&(!collision||hit.t<collision.t)){
      collision={...hit,part,closing:max(0,a.sub(b).dot(hit.normal)/dt)};
    }
  }
  if(!collision&&!penetration)return;
  const contact=collision?groundImpulse(s.velocity,collision.normal):{loss:0,normalImpulse:0};
  // Keep the sampled pose above the static triangles. Account for this
  // positional correction separately from physical energy dissipation.
  const lift=penetration>0?penetration+skin:0;
  s.position.y+=lift;
  s.work.reef=(s.work.reef||0)-contact.loss;
  s.work.reefProjection=(s.work.reefProjection||0)+g*lift;
  if(!collision||contact.normalImpulse===0)return;
  const time=endTime-(1-collision.t)*dt;
  const last=s.reefLast??time;
  s.reefShock=(s.reefShock||0)*exp(-(time-last)/memory)+contact.normalImpulse;
  s.reefLast=time;
  if(s.reefShock>=impactImpulse&&!s.end){
    s.end='grounding';
    s.cause=Object.freeze({kind:'grounding',t:time,value:collision.closing,unit:'m/s',
      impulse:s.reefShock,part:collision.part,point:collision.hit.toArray(),loss:contact.loss});
  }
}
