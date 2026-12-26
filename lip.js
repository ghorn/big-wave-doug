// A sample of the free jet in its moving crown frame. Positions and speeds
// are SI. The return shell and this cut use the same emitted labels in Rust.
// Consume synchronously. No display state, frame history or camera queries.
import {Vector3} from './vendor/three.module.min.js';
import {wasm} from './native.js';
import {section,runAt,smooth,jetPacket,jetTime,crownTangent,rootSpeed} from './shape.js';
import {railStations,loungeHull} from './hull.js';
import {inertia} from './dynamics.js';
import {swell} from './swell.js';
import {waveSpeed} from './breaks.js';
import {contactEdge,canLand,plunge} from './plunge.js';
import {carryJet} from './detached.js';
import {density,mass} from './draft.js';
import {footprint,jetPatch,jetTrial as enabled} from './jet-feedback.js';
const {min,max,PI,hypot}=Math;
import {enableStrike,beginStrike,commitStrike} from './detached-contact.js';
export const slices=20;
const row=new Float64Array(wasm.memory.buffer,wasm.jet_strip_ptr(),8*(slices+1));
export function jetStrip(r,edge){
  // A cut through the airborne sheet does not change its physical
  // capacity. Only a landing can replace the free rim with a contact
  // edge. Keep the queried interval for the sampling coordinates.
  const extent=canLand(r)?edge:r.edge;
  const n=wasm.jet_strip(r.u,r.clock,r.h,r.supply,r.rz,r.jet,r.wedge,r.slab,r.breaking,r.shape,extent,crownTangent(r),edge);
  if(n!==slices)throw Error('Incompatible jet sampling');
  return row;
}

// The inner and outer skins share an elevation correction at a given
// label. The packet stores its original reference thickness and impulse.
// Recompute perpendicular width and liquid depth in the bent root so
// the liquid volume per second of emission is unchanged.
export function bendSection(r,c,packet,ny,nz){
  const dv=rootSpeed(r,c);
  const slope=dv/packet.stretch;
  const z=nz-slope*ny;
  const stretch=hypot(ny,z);
  return {ny:ny/stretch,nz:z/stretch,dv,stretch,shear:slope};
}

// Integrate the volume of a sphere against the strip, locally approximated
// by parallel planes. The cubic is the exact unit-radius spherical cap
// fraction. Dilution by entrained air preserves liquid per unit area.
// Resolve along the normal to the material labels (stretch, vy), which
// need not be perpendicular to the water velocity.
export function exposure(strip,y,z,radius,r=null,edge=PI){
  let best=Infinity,j=0,u=0;
  for(let k=0;k<8*slices;k+=8){
    const dy=strip[k+8]-strip[k],dz=strip[k+9]-strip[k+1];
    const a=y-strip[k],b=z-strip[k+1],len=dy*dy+dz*dz;
    if(!len)continue;
    const l=max(0,min(1,(a*dy+b*dz)/len));
    const distance=(a-dy*l)**2+(b-dz*l)**2;
    if(distance<best){best=distance;j=k;u=l}
  }
  if(!Number.isFinite(best))return null;
  const read=i=>strip[j+i]+u*(strip[j+i+8]-strip[j+i]);
  let water=read(4),width=read(5),vy=read(2);
  if(!(water>0&&width>0))return null;
  const n=hypot(read(6),read(7)),stripFraction=(j/8+u)/slices;
  let ny=read(6)/n,nz=read(7)/n;
  const c=(edge-PI)*stripFraction;
  if(r&&c<.65){
    const bend=bendSection(r,c,jetPacket(r,c),ny,nz);
    vy+=bend.dv;
    water/=bend.stretch;
    // A unit-determinant shear stretches the tangent and contracts
    // perpendicular depth reciprocally, leaving the void fraction intact.
    width/=bend.stretch;
    ny=bend.ny;nz=bend.nz;
  }
  const dy=y-read(0),dz=z-read(1),along=dz*ny-dy*nz;
  let normal=dy*ny+dz*nz,weight=1;
  if(!j&&!u)weight=smooth(.5+.5*along/radius);
  if(j===8*(slices-1)&&u===1&&along>0){
    // Round the end in the same plane as the mesh's semicircular nose.
    normal=.5*width+hypot(normal-.5*width,along);
  }
  const volume=smooth(.5+.5*normal/radius)-smooth(.5+.5*(normal-width)/radius);
  if(volume<=0||!weight)return null;
  return {fraction:weight*volume*min(1,water/width),water,width,vy,vz:read(3),ny,nz,stripFraction};
}

// A blunt projected area intercepts moving water at rho * A * |du|.
// Use the dynamic-pressure law with assumed Cd=1. Velocity exchange is
// mass weighted so a single step cannot accelerate past the stream.
// This is a one-way load on a small rider in a prescribed large wave.
export function exchange(hit,v,c,area){
  const x=hit.vx===undefined?-v.x:hit.vx-v.x,y=hit.vy-v.y,z=c+hit.vz-v.z;
  const rate=.5*density*area*hit.fraction*hypot(x,y,z);
  return {rate,x,y,z};
}
const vertical=new Vector3(0,1,0);
const station={};
export function jetLoad(s,t,p,v,n,dt,boardSupported,f=null,turn=s.turn,angular=s.angular){
  if(s.open||s.shoreward)return null;
  const wave=swell(t,p.x,s);
  if(!wave.developed)return null;
  const c=waveSpeed(),z0=p.z-c*t;
  const axis=s.stand&&!s.kick?s.balance??vertical:n;
  let last=NaN;
  const kg=s.board.kg||mass;
  const L=s.board.length||2.3,I=inertia(s.board);
  let torque=0,rotary=0,waterMobility=0;
  let feedback;
  const responsive=s.jetFeedbackEnabled??enabled;
  const mayStrike=enableStrike&&!boardSupported&&!s.body;
  let detached;
  const direct=()=>detached===undefined
    ?(detached=mayStrike?beginStrike(s,wave,p.x,p.y,z0):null):detached;
  const detachedCells=mayStrike?new Map():null;
  const detachedTaps=mayStrike?[]:null;
  let rate=0,ax=0,ay=0,az=0,px=0,py=0,pz=0,wet=0,loss=0;
  let mx=0,my=0,mz=0;
  // A detached parcel is a distinct material owner. Experiment on a
  // free board probe only where the existing attached sample is empty.
  function detachedPatch(x,y,z,radius,area,nose,arm,offsetY,offsetZ){
    if(!nose||!mayStrike)return;
    const sheet=direct();
    if(!sheet)return;
    const lever=new Vector3().crossVectors(n,nose).multiplyScalar(arm);
    const velocity=v.clone().addScaledVector(lever,angular);
    const hit=sheet.probe({x:p.x+x,y,z,radius,area,deck:true,
      normal:n.toArray(),lever:lever.toArray(),v:velocity.toArray()});
    if(!hit?.tags.length)return;
    for(const cell of hit.tags){
      const rx=cell.v[0]-velocity.x,ry=cell.v[1]-velocity.y,rz=cell.v[2]-velocity.z;
      const relative=hypot(rx,ry,rz);
      if(!relative)continue;
      const incidence=Math.abs(rx*n.x+ry*n.y+rz*n.z)/relative;
      const planform=area*(.1+.9*incidence);
      const m=.5*density*planform*cell.frac*relative;
      const values=detachedCells.get(cell.key)??{cell,r:0,p:[0,0,0]};
      values.r+=m;
      detachedCells.set(cell.key,values);
      detachedTaps.push({key:cell.key,relative:[rx,ry,rz],rate:m,lever:lever.toArray()});
      rate+=m;torque+=m*(lever.x*rx+lever.y*ry+lever.z*rz);
      rotary+=m*lever.lengthSq()/I;
      ax+=m*rx;ay+=m*ry;az+=m*rz;
      px+=m*x;py+=m*offsetY;pz+=m*offsetZ;
      loss+=m*relative*relative;
      wet+=planform*cell.frac;
    }
  }
  // Reduced body quadrature. Approximate shoulder, trunk, legs and deck
  // projected areas in m². The rig and camera never drive the forces.
  function patch(height,radius,area,arm=0,nose=null,halfBeam=0){
    const x=nose?arm*nose.x:axis.x*height;
    const offsetY=nose?arm*nose.y:axis.y*height;
    const offsetZ=nose?arm*nose.z:axis.z*height;
    const y=p.y+offsetY,z=z0+offsetZ;
    if(x!==last){
      section(x,wave,true,false,station);
      if(carryJet&&station.edge>PI)station.edge=plunge(wave,true).attached(station);
      last=x;
    }
    const r=station;
    if(r.edge<=PI||!r.breaking){
      detachedPatch(x,y,z,radius,area,nose,arm,offsetY,offsetZ);
      return;
    }
    const dy=y-2*r.h,dz=z+runAt(PI,r);
    if(dz < -radius||dy < -.58*r.h*(r.edge-PI)**2-radius){
      detachedPatch(x,y,z,radius,area,nose,arm,offsetY,offsetZ);
      return;
    }
    const edge=contactEdge(r,wave,true);
    if(edge<=PI){
      detachedPatch(x,y,z,radius,area,nose,arm,offsetY,offsetZ);
      return;
    }
    const hit=exposure(jetStrip(r,edge),dy,dz,radius,r,edge);
    if(!hit){
      detachedPatch(x,y,z,radius,area,nose,arm,offsetY,offsetZ);
      return;
    }
    let stencil,ambient;
    if(responsive){
      const parcel=jetPacket(r,(edge-PI)*hit.stripFraction,edge);
      if(parcel.flux>0){
        const deck=nose?{nose,across:new Vector3().crossVectors(n,nose).normalize(),normal:n,
          halfLength:L/14,halfBeam}:null;
        const support=footprint(parcel,radius,deck);
        const epoch=s.lead||0;
        const visual=s.jetVisualHistory??enabled;
        feedback??={patch:jetPatch(s.jetFeedback,t+(s.lead||0),s.jetFeedbackGrid,s.series,epoch,visual),patches:[]};
        const weights=feedback.patch.stencil(r.u,r.clock-parcel.age,density*parcel.flux,{
          ...support,first:r.clock-(edge-PI)*jetTime(r),last:r.clock});
        if(weights.weights.length){
          stencil=weights;
          ambient=[0,hit.vy,c+hit.vz];
          hit.vx=stencil.velocity[0];
          hit.vy+=stencil.velocity[1];
          hit.vz+=stencil.velocity[2];
        }
      }
    }
    // A deck presents its planform broadside and the rail edge-on.
    let lever=null,velocity=v;
    if(nose){
      lever=new Vector3().crossVectors(n,nose).multiplyScalar(arm);
      velocity=v.clone().addScaledVector(lever,angular);
      const ux=hit.vx===undefined?-velocity.x:hit.vx-velocity.x,uy=hit.vy-velocity.y,uz=c+hit.vz-velocity.z;
      const incidence=Math.abs(ux*n.x+uy*n.y+uz*n.z)/max(.001,hypot(ux,uy,uz));
      area*=.1+.9*incidence;
    }
    const load=exchange(hit,velocity,c,area),m=load.rate;
    if(stencil){
      feedback.patches.push({stencil,rate:m,relative:[load.x,load.y,load.z],ambient});
      waterMobility+=m*stencil.inverseMass;
    }
    rate+=m;
    if(lever){
      torque+=m*(lever.x*load.x+lever.y*load.y+lever.z*load.z);
      rotary+=m*lever.lengthSq()/I;
    }else{
      // Moment of direct rider pressure about the board reference point,
      // for the two-foot inverse load estimate.
      mx+=m*(offsetY*load.z-offsetZ*load.y);
      my+=m*(offsetZ*load.x-x*load.z);
      mz+=m*(x*load.y-offsetY*load.x);
    }
    ax+=m*load.x;ay+=m*load.y;az+=m*load.z;
    px+=m*x;py+=m*offsetY;pz+=m*offsetZ;
    loss+=m*(load.x**2+load.y**2+load.z**2);
    wet+=area*hit.fraction;
  }
  const stand=s.stand,scale=Math.cbrt(kg/mass);
  const feet=s.footGap||0;
  patch(feet+scale*(.26+1.13*stand),.14*scale,.055*scale**2);
  patch(feet+scale*(.18+.77*stand),.23*scale,.20*scale**2);
  patch(feet+scale*(.12+.34*stand),.19*scale,.14*scale**2);
  // Body and board can see different relative currents, even of
  // opposite signs. Keep the vector sum before adding any deck loads.
  const riderX=ax,riderY=ay,riderZ=az;
  // Pressure under the deck belongs to the hull solver on the upper
  // chart. Never apply a second load for that same supported contact.
  if(!s.body&&!boardSupported){
    const co=Math.cos(turn),si=Math.sin(turn);
    const nose=f?f.line.clone().multiplyScalar(co).addScaledVector(f.up,si):new Vector3(co,0,-si);
    const widths=s.float?null:railStations(s.board);
    for(let j=-3;j<=3;j++){
      const half=widths?widths[j+3]*Math.sqrt(3):loungeHull.beam;
      patch(0,.115,2*half*L/7,j*.135*L,nose,half);
    }
  }
  if(!rate)return null;
  // Include rotational mobility of each patch in a common upper bound
  // on the inverse effective mass. Limits angular as well as linear
  // overshoot for an off-centre hit. Angular work is booked in work.yaw.
  // Include the trace bound of the donor masses in the common limiter.
  // The node weights interpolate velocity and distribute the conjugate
  // impulse. With a static ambient field the pair step is passive.
  let detachedMobility=0;
  if(detachedCells)for(const {cell,r} of detachedCells.values()){
    detachedMobility=max(detachedMobility,r/cell.mass);
  }
  const k=1/(kg+dt*(rate+rotary+kg*(waterMobility+detachedMobility)));
  if(feedback)feedback.gain=k*kg*dt;
  const detachedLoad=detachedTaps?.length?{t,gain:k*kg*dt,cells:detachedCells,taps:detachedTaps}:null;
  return {...feedback&&{feedback},...detachedLoad&&{detachedLoad},moment:k*torque,speed:Math.sqrt(loss/rate),force:new Vector3(ax*k,ay*k,az*k),point:new Vector3(px,py,pz).multiplyScalar(1/rate),
    // Same impulse limiter and combined mass as force. bodyMoment
    // is also per combined mass and only used for load diagnostics.
    wet,rate,loss:k*loss,bodyForce:new Vector3(riderX*k,riderY*k,riderZ*k),
    bodyMoment:new Vector3(mx*k,my*k,mz*k)};
}
export function recordJet(s,load,avg,dt,avgYaw=0){
  if(!load)return;
  // Only the final midpoint load commits. A forecast receives its own
  // immutable successor instead of mutating the live ride's label cells.
  const detachedImpulse=load.detachedLoad?commitStrike(s,load.detachedLoad):[0,0,0];
  if(load.feedback){
    const {patch,patches,gain}=load.feedback;
    const kg=s.board.kg||mass;
    const riderWork=(avg.dot(load.force)+avgYaw*load.moment)*dt*kg;
    const riderWorkTotal=(s.jetFeedback?.riderWorkTotal??0)+riderWork;
    const resolved=patch.commit(patches,gain);
    const {x,y,z}=load.force,[ix,iy,iz]=resolved.impulse;
    const mismatch=hypot(x*kg*dt-ix-detachedImpulse[0],y*kg*dt-iy-detachedImpulse[1],
      z*kg*dt-iz-detachedImpulse[2]);
    const maxSourceResidual=max(s.jetFeedback?.maxSourceResidual??0,mismatch);
    s.jetFeedback={...resolved,riderWork,riderWorkTotal,maxSourceResidual};
  }
  const delta=load.force.length()*dt;
  s.jetImpulse+=delta;
  s.jetWet=max(s.jetWet,load.wet);
  s.jetLoss+=load.loss*dt;
  s.work.jet=(s.work.jet||0)+avg.dot(load.force)*dt;
  s.jetOffset=load.point;
  s.jetForce=load.force;
  s.jetSpeed=load.speed;
}


// Keep the last half second of impacts even across skipped render frames.
// This history is read-only to the renderer and is never used by physics.
export function queueSpray(s){
  if(!s.jetImpulse||s.forecast)return;
  const queue=s.jetSpray??=[];
  const direction=s.jetForce.clone().normalize();
  const relative=direction.clone().multiplyScalar(-s.jetSpeed);
  queue.push({t:s.elapsed,position:s.position.clone().add(s.jetOffset),direction,relative,
    current:s.velocity.clone().sub(relative),impulse:s.jetImpulse*(s.board.kg||mass)});
  while(queue[0].t<s.elapsed-.5)queue.shift();
}
