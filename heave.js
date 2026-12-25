// Finite footprint. Integrate the actual world point and yaw.
// The nearest wave point supplies the water frame, never a position reset.
import {Vector3 as V} from './vendor/three.module.min.js';
import {frame,geometry,sheetVelocity,forces,waterLoad,swell} from './dynamics.js';
import {balanceHeight,g,balanceRoll,physics,riderMode,mass} from './draft.js';
import {layerWeight,layerZ,plunge,contactEdge} from './plunge.js';
import {section,profile,slopeAt,smooth,backScale} from './shape.js';
import {nearby,ARC} from './eddies.js';
import {loadLimit,overload,rideGap} from './cause.js';
import {rearPoint,rearChop,rearScale,reach} from './rear.js';
import {seaHeight} from './conditions.js';
import {bankAngle,deckContact} from './contact.js';
import {sampleImpact} from './impact.js';
import {wasm,begin,end} from './native.js';
import {railStations,splitSupport,waterline,loungeHull,loungeHalfLength} from './hull.js';
import {equilibrium} from './foil.js';
import {equipment} from './equipment.js';
import {waterForces} from './force-sample.js';
import {trackLoad} from './balance.js';
const {sin,cos,max,min,abs,exp}=Math;
const gravity=new V(0,-g,0);
const plus=(a,b,k)=>a.clone().addScaledVector(b,k);

// Evaluate the same radial pressure-head rule as foam.js directly from
// the vortex field. This stays independent of the render clock and grid.
function head(count,d,angle,developed){
  return count?wasm.eddy_head(count,d,angle*ARC,developed):0;
}
const p=new V(),base=new V();
// Sample the keel of each longitudinal chamber at three stations.
// Rotate this pressure footprint with the lounger. Shorter outer
// chambers carry less of the integrated contact near rounded corners.
const loungePoints=[];
for(let i=0;i<loungeHull.channels;i++){
  const offset=loungeHull.beam*((2*i+1)/loungeHull.channels-1);
  const half=loungeHalfLength(offset);
  for(const k of [-1,0,1])loungePoints.push([k*half*Math.sqrt(.6),offset,half*(k?5:8)]);
}
// The ripple and carrier probes are both live through the pressure sample.
const faceProbe={},carrierProbe={};
function faceHeight(x,a,wave,field,bore){
  const r=section(x,wave,false,false,faceProbe);
  profile(a,r,wave,p);profile(a,section(x,wave,false,true,carrierProbe),wave,base,true);
  const slope=slopeAt(a,r),phi=max(0,a),d=head(field,r.d,a,wave.developed);
  const rise=bore&&a<1.6?layerWeight(a)*bore.height(r.u,layerZ(a,r)):0;
  return (p.y-base.y+rise+d*cos(phi))*slope.cosine+(p.z-base.z+d*sin(phi))*slope.sine;
}
// Use the same offshore blend as sea.rs. Stations straddling an
// unbroken crest sample its broad curvature, not a falling free jet.
function rearStation(q,x,da){
  const a=q.a+da,z=(Math.PI-a)*rearScale,u=q.x+x;
  const p=rearPoint(u,a,q.t),chop=rearChop(u,z,q.t);
  const wave=swell(q.t,u),r=section(0,wave,true);
  const d=reach(r,z),width=3.4+1.6*r.shelf;
  const join=(1-smooth(d/width))*smooth(backScale(r)/width);
  p.y+=chop;
  if(join>0){
    const span=Math.max(1,backScale(r));
    const y=2*r.h-.5*r.h*(Math.min(0,d)/span)**2+faceHeight(0,Math.PI,wave,null,null);
    p.y+=(y-p.y)*join;
  }
  return p;
}
// Every hull samples the same water frame. Boards have seven weighted
// stations along the rocker. The inflatable samples all five chambers.
function footprint(q,f,s){
  const c=cos(q.turn),v=sin(q.turn);
  const line=f.X.dot(f.line),skew=f.X.dot(f.up),radius=f.A.length();
  const length=s.board.length||2.3,trim=s.trim||0;
  const wave=s.open||s.backside?null:swell(q.t,q.x);
  const bore=wave&&!s.shoreward&&wave.developed>.48&&q.a<1.95?plunge(wave):null;
  // The foil trim controller balances its heave at the keel. Its bank
  // can be large enough to tap one corner while the central foil is
  // flying. The strip damper there needs a roll rate and local impact
  // velocities first. Keep its existing seven-probe keel model.
  const rails=s.foil||s.float||s.body||s.bodyboard?null:railStations(s.board);
  const slope=Math.asin(min(1,max(-1,c*f.up.y-v*f.line.y)));
  const bank=rails?bankAngle(s,slope):0;
  const heel=sin(bank),project=cos(bank);
  const span=s.float?(abs(c)*loungeHull.half+abs(v)*loungeHull.beam)/abs(line):(abs(3*.135*length*c)+abs(v)*(rails?.[3]||0))/abs(line);
  const field=wave?.developed&&abs(wave.pocket)<34&&q.a>-1.7?
    nearby(q.t,wave.pocket,span+1e-8):null;
  const count=s.float?loungePoints.length:rails?14:7;
  let sum=0,total=0,highest=-Infinity,difference=0,lever=0;
  for(let i=0;i<count;i++){
    let along,across,weight,offset=0,rocker=0;
    if(s.float){
      const [arm,offset,w]=loungePoints[i];
      along=c*arm-v*offset;across=v*arm+c*offset;weight=w;
    }else{
      const idx=rails?i>>1:i,j=idx-3,arm=j*.135*length;
      if(rails)offset=(i%2===0?1:-1)*rails[idx];
      along=arm*c-v*offset*project;across=arm*v+c*offset*project;
      weight=(1-.055*j*j)*(1+.17*j*trim);
      rocker=.05*(j/3)**2;
    }
    const x=along/line,da=(across-x*skew)/radius,a=q.a+da;
    let height;
    if(s.open){
      const y=seaHeight(q.x+x,-8*a,q.t,s.weather);
      height=(y-f.p.y-x*f.X.y-da*f.A.y)*f.n.y;
    }else if(s.backside){
      height=rearStation(q,x,da).sub(f.p).dot(f.n);
    }else{
      // Board stations crossing the crest see chop above the wave.
      const offshore=!s.float&&a>Math.PI&&backScale(section(x,wave,true))>0;
      height=faceHeight(x,offshore?Math.PI:a,wave,field,bore);
    }
    // Positive bank lowers the left (+across) rail.
    height+=offset*heel;
    difference+=weight*height*Math.sign(offset);
    lever+=weight*abs(offset)*project;
    sum+=weight*height;
    total+=weight;
    highest=max(highest,height-rocker);
  }
  return {mean:sum/total,highest,delta:difference/total,arm:lever/total};
}

export function floatStart(s,f){
  const q={x:s.travel,t:s.elapsed-(s.lead||0),turn:s.turn,a:s.a};
  s.head=footprint(q,f,s).mean;s.keel=s.head-s.sink;
  s.position=plus(s.position,f.n,s.keel);
  s.rawLoad=s.load;s.normalSpeed=0;
}
function sample(s,q,pos,velocity,dt,finish){
  const surface=s.backside?rearPoint:undefined;
  let f=geometry(q,surface),delta=pos.clone().sub(f.p);
  for(let i=0;i<3;i++){
    const dx=delta.dot(f.line)/f.X.dot(f.line);
    const da=(delta.dot(f.up)-dx*f.X.dot(f.up))/f.A.length();
    if(abs(dx)+abs(da)<.0000003)break;
    q.x+=dx;q.a+=da;
    f=geometry(q,surface);delta=pos.clone().sub(f.p);
  }
  // An overturning crest and the lower face can both lie under a
  // point in the air. A projection seeded on the ceiling alone would
  // follow it through touchdown. Test the lower sheet independently
  // and use the nearer upward-facing projection on descent.
  if(!s.open&&!s.shoreward&&!s.backside&&q.a>Math.PI/2&&velocity.y<0&&
     f.n.y<.25&&delta.dot(f.n)>.15){
    const lower={...q,x:pos.x,a:0};
    let bottom=geometry(lower),distance=pos.clone().sub(bottom.p);
    for(let i=0;i<4;i++){
      const dx=distance.dot(bottom.line)/bottom.X.dot(bottom.line);
      const da=(distance.dot(bottom.up)-dx*bottom.X.dot(bottom.up))/bottom.A.length();
      lower.x+=dx;lower.a+=da;
      bottom=geometry(lower);distance=pos.clone().sub(bottom.p);
    }
    if(bottom.n.y>0&&distance.lengthSq()<delta.lengthSq()&&distance.dot(bottom.n)>0){
      q.x=lower.x;q.a=lower.a;f=bottom;delta=distance;
    }
  }
  f.T??=sheetVelocity(q,surface);
  const rel=velocity.clone().sub(f.T);
  q.vx=rel.dot(f.line)/f.X.dot(f.line);
  q.va=(rel.dot(f.up)-q.vx*f.X.dot(f.up))/f.A.length();
  f=frame(q,surface,f);
  const keel=delta.dot(f.n),vn=rel.dot(f.n);
  const b=forces(s,q,f,undefined,true);
  // Projection can run past the last water in an overturning sheet.
  // Its mathematical continuation has no volume to displace.
  const levels=footprint(q,f,s),h=levels.mean,d=b.contact?h-keel:0;
  const wet=levels.highest>keel&&b.contact>0;
  const depth=max(0,d);
  const row=levels.arm?splitSupport(s.board,d,levels.delta,levels.arm):waterline(s.board,depth);
  const wg=wet?waterLoad(q,f,b.catchNeed,surface):0;
  // No hull contact is needed for foil, wind or tow-line forces.
  const e=s.foil||s.driver?equipment(s,q,b,f,pos,velocity,keel-h):null;
  const p=s.position,v=s.velocity,n=f.n,external=e?.force;
  const start=begin();
  wasm.physics_step(+finish,dt,riderMode(s),s.board.kg||mass,s.board.length||2.3,s.foam,s.stand,
    row.deck,row.volume,row.patch,!!levels.arm,row.moment,wg,b.contact,f.load,depth,keel,levels.highest,vn,
    n.x,n.y,n.z,external?.x??0,(external?.y??0)+(s.legY||0),external?.z??0,e?.moment??0,
    p.x,p.y,p.z,v.x,v.y,v.z,s.turn,s.angular,q.angular);
  end('physics.step',start);
  if(!finish)return;
  const line={line:row,buoyancy:physics[39],planing:physics[40],righting:physics[41]};
  return {b,f,q,e,h,keel,vn,d,line,arm:levels.arm,normal:physics[42],touch:physics[43],
    force:new V().fromArray(physics,44),alpha:physics[47],gap:physics[66]};
}

function integrate(s,start,dt){
  // Each call returns the integrated world coordinates in slots 48..58.
  // The JS chart is just the next nearest-surface projection's seed.
  const h=.5*dt;
  const a={...start};
  sample(s,a,s.position,s.velocity,dt,false);
  const mid={weather:a.weather,x:a.x+h*a.vx,a:a.a+h*a.va,t:a.t+h,
    vx:a.vx,va:a.va,turn:physics[57],angular:physics[58]};
  const w=sample(s,mid,new V().fromArray(physics,48),new V().fromArray(physics,51),dt,true);
  const {q,f,b,line,normal,touch,e}=w;
  // The deck coordinate includes the reaction to a moving rider. Keep
  // balance and contact referenced to the combined external acceleration.
  if(s.legY)w.force.y-=s.legY;
  if(s.inspectForces&&!s.forecast)s.forceSample=waterForces(s,w,physics);
  const next={weather:a.weather,x:q.x+h*q.vx,a:q.a+h*q.va,t:a.t+dt,
    vx:a.vx,va:a.va,turn:physics[57],angular:physics[58]};
  s.position=new V().fromArray(physics,48);s.velocity=new V().fromArray(physics,51);
  s.keel=physics[65];s.head=w.h;s.normalSpeed=w.vn;
  s.sink=max(0,w.d);s.sinkRate=-w.vn;s.gap=w.gap;
  // The tangent of the extrapolated curl can shrink or reverse
  // beyond its end. Use clearance to the finite rim in world metres.
  // On an unbroken crest the next point belongs to the offshore
  // chart. That seam between two surfaces has no free edge.
  s.pastEdge=b.contact||b.edge<=Math.PI+.035?0:s.position.distanceTo(geometry({...q,x:s.position.x,a:b.edge}).p);
  s.gap=max(s.gap,s.pastEdge);
  s.displacement=line.line.volume;s.freeboard=s.thickness-s.sink;
  s.planing=line.planing;s.buoyancy=line.buoyancy;
  // Use the signed pressure moment in the bank controller. Do not add
  // a second hydrostatic torque for the swimmer's own buoyancy.
  const row=line.line;
  // Use the actual nonnegative normal impulse. The pressure solver's
  // steady lift excludes entry damping and may be large during unloading
  // even when there is little remaining contact force. Assume the damper
  // shares the steady pressure centroid. A damping-only impact with no
  // resolved pressure distribution acts at the center.
  const steady=line.buoyancy+line.planing,share=steady>0?normal/steady:0;
  const hullLift=physics[76]*share,planeLift=line.planing*share;
  s.railLimit=w.arm*(hullLift+planeLift);
  s.railRestoring=row.planeArm===undefined?0:
    hullLift*row.volumeArm+planeLift*row.planeArm;
  s.turn=next.turn;s.angular=next.angular;
  s.grip=touch*b.grip;s.forward=b.forward;s.fin=touch*b.fin;s.edgeMoment=touch*b.edgeMoment;s.plow=touch*b.plow;
  s.eddyU=b.eddy.u;s.eddyV=b.eddy.v;
  s.wakeRadius=f.A.length();s.wakeLine=f.X.dot(f.line);s.wakeSkew=f.X.dot(f.up);
  if(e){
    s.foilWet=e.foilWet;s.foilDepth=e.foilDepth;s.foilBank=e.bank||0;s.aoa=e.aoa||0;
    s.foilLift=e.lift||0;s.wingSide=e.wingSide??s.wingSide;
    s.wingForce=e.wing.length();s.apparent=e.apparent||0;s.rope=e.rope;
    if(s.wing){s.wingNewtons=e.wingNewtons;s.pumpPower=e.pumpPower||0}
    s.fin+=e.fin||0;
    if(s.foil){
      s.airNose=e.nose;s.airAcross=e.across;
      const rate=s.foilPitchRate||0;
      s.foilPitchRate=rate+e.accel*dt;
      s.foilAttitude=(s.foilAttitude??e.slope)+.5*dt*(rate+s.foilPitchRate);
      s.foilPitch=s.foilAttitude-e.slope;
      s.ventilation=(s.ventilation||0)+dt*e.airRate;
      s.foilForward=e.forward;s.foilStall=e.stall;
      s.foilSections=e.sections;s.leeway=e.leeway;
      s.foilMoment=e.foilMoment;s.pitchMoment=e.pitchMoment;s.rollMoment=e.roll;
      s.trimSolution=equilibrium(e,f.n,w.force,gravity,s,dt);
    }
  }
  s.rawLoad=max(0,normal+(e?e.foil.dot(f.n):0));s.load+=(s.rawLoad-s.load)*(1-exp(-dt/.11));
  s.peakDemand=max(s.peakDemand,s.load);s.minDemand=min(s.minDemand??Infinity,f.load);
  s.capacity=touch*b.lift.capacity;s.required=b.lift.required;
  s.plane=touch*b.lift.ratio;s.minimum=b.lift.minimum;
  s.limbDrag=touch*b.limbDrag;s.tailDrag=touch*(b.tailDrag||0);
  s.wet=b.wet;s.slip=b.slip;const across=f.up.clone().multiplyScalar(cos(q.turn)).addScaledVector(f.line,-sin(q.turn));
  s.side=w.force.dot(across)-gravity.dot(across);
  s.downhill=b.downhill;s.catchNeed=b.catchNeed;s.inverted=f.n.y<0;
  // Only the part of the rider still supported through the legs
  // demands a standing stance. The actual water force stays unchanged.
  sampleImpact(s,w,dt);
  deckContact(s,w,across,dt);
  const legLoad=s.load*s.stand;
  if(legLoad>loadLimit*g&&!s.end){
    s.cause=overload(false,q.t+(s.lead||0),legLoad);
    s.end='overload';
  }
  if(touch||e?.foilWet){
    const steadied=e&&e.lift>0?{...line,planing:line.planing+e.lift}:line;
    balanceRoll(s,dt,steadied);
    // Use the actual partial contact forces on a grazing hull. Filter
    // the support through the legs, retaining external hand loads.
    const applied=plus(w.force,f.n,-normal-(e?e.foil.dot(f.n):0));
    trackLoad(s,f.n,applied,gravity,dt,s.foil?s.trimSolution.axis:null);
    s.riderMoment=balanceHeight*(s.balance.dot(across)*s.load-s.balance.dot(f.n)*s.resultant.dot(across));
  }else{s.riderMoment=0;s.resultant.set(0,0,0)}
  // Net work of the actual step forces (impulses at mean velocity).
  // The normal term includes the work of the moving water and heave.
  const work=s.work;
  work.support+=physics[59];work.rail+=physics[60];work.slip+=physics[61];
  work.thrust+=physics[62];work.drag+=physics[63];work.yaw+=physics[64];
  if(e){
    const avg=new V().fromArray(physics,54);
    if(s.legY)work.legs=(work.legs||0)+s.legY*avg.y*dt;
    work.foil=(work.foil||0)+avg.dot(e.foil)*dt;
    work.wing=(work.wing||0)+avg.dot(e.wing)*dt;
    work.tow=(work.tow||0)+avg.dot(e.towForce)*dt;
  }
  return next;
}
export function move(s,dt){
  let q={x:s.travel,a:s.a,t:s.elapsed-(s.lead||0),vx:s.vx,va:s.va,turn:s.turn,angular:s.angular};
  if(s.open)q.weather=s.weather;
  s.peakDemand=0;s.minDemand=null;
  s.work={support:0,rail:0,slip:0,thrust:0,drag:0,yaw:0};
  const n=Math.ceil(360*dt);
  for(let k=0;k<n;k++)q=integrate(s,q,dt/n);
  if(s.pastEdge>rideGap){
    // Report clearance to the physical rim when free of the sheet. The
    // unbounded normal projection becomes ill-conditioned here. Preserve
    // position and momentum for the handoff to the loose board and body.
    q.x=s.position.x;
    const wave=swell(q.t,q.x);
    q.a=contactEdge(section(0,wave,true),wave);
    const rim=frame(q),offset=s.position.clone().sub(rim.p);
    s.gap=offset.length();
    s.keel=offset.dot(rim.n);
    s.normalSpeed=s.velocity.clone().sub(rim.T).dot(rim.n);
  }
  return q;
}
