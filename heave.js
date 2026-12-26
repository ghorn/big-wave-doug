import {leanPilot} from './rider-balance.js';
import {footStart,freeStep} from './sole.js';
// Finite footprint. Integrate the actual world point and yaw.
// The nearest wave point supplies the water frame, never a position reset.
import {Vector3 as V} from './vendor/three.module.min.js';
import {frame,geometry,sheetVelocity,forces,waterLoad,swell} from './dynamics.js';
import {balanceHeight,g,balanceRoll,physics,riderMode,mass} from './draft.js';
import {layerWeight,layerZ,plunge,contactEdge} from './plunge.js';
import {waveSpeed} from './breaks.js';
import {section,runout,profile,slopeAt,smooth,backScale,shoulderWidth,rounded} from './shape.js';
import {nearby,ARC} from './eddies.js';
import {loadLimit,overload,rideGap} from './cause.js';
import {rearPoint,rearChop,rearScale,reach} from './rear.js';
import {seaHeight} from './conditions.js';
import {bankAngle,deckContact} from './contact.js';
import {sampleImpact,entryParts} from './impact.js';
import {wasm,begin,end} from './native.js';
import {finArea,finPanels,railStations,beamWetFraction,localSupport,splitSupport,waterline,loungeHull,loungeHalfLength} from './hull.js';
import {equilibrium} from './foil.js';
import {finArrayWet,thrusterLayout} from './fin-array.js';
import {equipment,riderAir,recordWindage} from './equipment.js';
import {waterForces} from './force-sample.js';
import {jetLoad,recordJet} from './lip.js';
import {trackLoad} from './balance.js';
import {recordGrip} from './grip-load.js';
import {measureFootLoad} from './foot-load.js';
import {activeBreak} from './breaks.js';
import {reefTransit} from './open-depth.js';
import {reefPose,resolveReef} from './reef-contact.js';
import {beginPumpWork,observePumpStep} from './pump-work.js';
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
  const d=reach(r,z),width=shoulderWidth(r);
  const join=(1-smooth(d/width))*rounded(r);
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
// Scratch between the first probe and the synchronous table lookup below.
// Do not retain it in the live state, a forecast or a replay sample.
const stripDepths=new Float64Array(14);
function footprint(q,f,s,keel=0,backside=s.backside){
  const c=cos(q.turn),v=sin(q.turn);
  const line=f.X.dot(f.line),skew=f.X.dot(f.up),radius=f.A.length();
  const length=s.board.length||2.3,trim=s.trim||0;
  const wave=s.open||backside?null:swell(q.t,q.x,s);
  const bore=wave&&!s.shoreward&&wave.developed>.48&&q.a<1.95?plunge(wave,true):null;
  // The foil trim controller balances its heave at the keel. Its bank
  // can be large enough to tap one corner while the central foil is
  // flying. The strip damper there needs a roll rate and local impact
  // velocities first. Keep its existing seven-probe keel model.
  const rails=s.foil||s.float||s.body||s.bodyboard?null:railStations(s.board);
  const slope=Math.asin(min(1,max(-1,c*f.up.y-v*f.line.y)));
  const bank=rails?bankAngle(s,slope):0;
  const heel=sin(bank),project=cos(bank);
  const array=rails&&s.finArray===true?thrusterLayout(s.board):null;
  const hullSpan=s.float?(abs(c)*loungeHull.half+abs(v)*loungeHull.beam)/abs(line):(abs(3*.135*length*c)+abs(v)*(rails?.[3]||0))/abs(line);
  const span=array?max(hullSpan,(abs(c)*array.extent+abs(v)*array.offset)/abs(line)):hullSpan;
  const field=wave?.developed&&abs(wave.pocket)<34&&q.a>-1.7?
    nearby(q.t,wave.pocket,span+1e-8):null;
  const depths=rails&&s.sectional?stripDepths:null;
  const count=s.float?loungePoints.length:rails?14:7;
  let sum=0,total=0,highest=-Infinity,difference=0,lever=0,wetArea=0,portWet=0,port=0,starboard=0,leftDepth=0;
  function waterAt(along,across,offset){
    const x=along/line,da=(across-x*skew)/radius,a=q.a+da;
    let height;
    if(s.open){
      const y=seaHeight(q.x+x,-8*a,q.t,s.weather);
      height=(y-f.p.y-x*f.X.y-da*f.A.y)*f.n.y;
    }else if(backside){
      height=rearStation(q,x,da).sub(f.p).dot(f.n);
    }else{
      // Board stations crossing the crest see chop above the wave.
      const offshore=!s.float&&a>Math.PI&&backScale(section(x,wave,true))>0;
      height=faceHeight(x,offshore?Math.PI:a,wave,field,bore);
      if(s.series>1&&a<0){
        // Use the outgoing back's ripple right through the chart seam,
        // fading to the approaching trough's pressure probes nearer shore.
        const z=runout(a,section(x,wave,true));
        const chop=rearChop(q.x+x,z-waveSpeed()*s.previousInterval,q.t+s.previousInterval);
        height+=smooth((z-2)/6)*(chop-height);
      }
    }
    // Positive bank lowers the left (+across) rail.
    return height+offset*heel;
  }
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
      rocker=.05*(j/3)**2*(s.board.design?.rockerScale??1);
    }
    const height=waterAt(along,across,offset);
    difference+=weight*height*Math.sign(offset);
    lever+=weight*abs(offset)*project;
    sum+=weight*height;
    total+=weight;
    highest=max(highest,height-rocker);
    if(rails){
      if(depths)depths[i]=height-keel;
      if(i===0)port=height-keel;
      if(i===1)starboard=height-keel;
      const depth=height-rocker-keel;
      if(i%2===0)leftDepth=depth;
      else{
        const stripArea=2*abs(offset)*Math.sqrt(3)*.135*length;
        wetArea+=stripArea*beamWetFraction(leftDepth,depth);
        if(s.railRate){
          // Restrict the parent affine gap to the port half beam,
          // still sampled at the two interior Gauss nodes.
          const shift=.25*(leftDepth-depth),mid=.5*(leftDepth+depth)+Math.sqrt(3)*shift;
          portWet+=.5*stripArea*beamWetFraction(mid+shift,mid-shift);
        }
      }
    }
  }
  const fins=array?finArrayWet(array,(arm,offset)=>
    waterAt(c*arm-v*offset*project,v*arm+c*offset*project,offset)-keel,project):
    rails&&s.splitFins===true?finPanels(s.board,port,starboard,rails[0],project):undefined;
  const finWet=fins?(fins.center+fins.starboard+fins.port)/3:rails?finArea(s.board,port,starboard,rails[0],project):-1;
  const arm=lever/total;
  const local=depths?localSupport(s.board,depths,arm,project):null;
  return {local,port:wetArea>0?min(1,portWet/wetArea):.5,mean:sum/total,highest,wetArea:highest>keel?wetArea:0,finWet,fins,delta:difference/total,arm};
}

export function floatStart(s,f){
  const q={x:s.travel,t:s.elapsed-(s.lead||0),turn:s.turn,a:s.a};
  s.head=footprint(q,f,s).mean;s.keel=s.head-s.sink;
  s.position=plus(s.position,f.n,s.keel);
  s.rawLoad=s.load;s.normalSpeed=0;
}
// Receiving water can reach a falling board under the lip before
// the last valid point on the upper chart. Use the same rails and
// rocker as heave, evaluating the front chart without changing state.
export function receivingApproach(s,f,a,keel,dt){
  const vn=s.velocity.clone().sub(f.T).dot(f.n);
  if(vn>=0||f.n.y<=0)return null;
  const q={x:s.position.x,t:s.elapsed-s.lead,a,turn:s.turn};
  const patch=footprint(q,f,s,keel,false);
  const clearance=keel-patch.highest;
  // First-order swept clearance. The full heave step still decides
  // contact, pressure, impulse and whether there is a hard landing.
  // A fin can enter first and exert drag even on a clear hull.
  if(clearance+vn*dt>0&&!(patch.finWet>0))return null;
  return clearance>0?-vn:0;
}

function sample(s,q,pos,velocity,dt,finish,press){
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
  const levels=footprint(q,f,s,keel);
  const b=forces(s,q,f,undefined,true,levels.finWet,levels.fins);
  // Projection can run past the last water in an overturning sheet.
  // Its mathematical continuation has no volume to displace.
  const h=levels.mean,d=b.contact?h-keel:0;
  const wet=levels.highest>keel&&b.contact>0;
  const depth=max(0,d);
  const row=levels.arm?splitSupport(s.board,d,levels.delta,levels.arm):waterline(s.board,depth);
  // Hydrostatic support depends on the actual displaced volume.
  // Keep the dynamic patch and its calibrated onset law independent.
  const local=levels.local;
  if(local){
    row.volume=local.volume;row.volumeArm=local.volumeArm;row.moment=local.moment;
  }
  const wg=wet?waterLoad(q,f,b.catchNeed,surface):0;
  // No hull contact is needed for foil, wind or tow-line forces.
  const e=s.foil||s.driver?equipment(s,q,b,f,pos,velocity,keel-h,press&&(finish?press.mid:s.footDrift)):null;
  const air=s.riderWind?riderAir(s,pos,velocity,q.t+(s.lead||0),press&&(finish?press.mid:s.footDrift),f,q.turn):null;
  const p=s.position,v=s.velocity,n=f.n,external=air?(e?air.load.clone().add(e.force):air.load):e?.force;
  const jet=jetLoad(s,q.t,pos,velocity,n,dt,wet,f,q.turn,q.angular);
  const start=begin();
  wasm.physics_step(+finish,dt,riderMode(s),s.board.kg||mass,s.board.length||2.3,s.hydroFoam??s.foam,s.stand,
    row.deck,row.volume,row.patch,!!levels.arm,row.moment,wg,b.contact,f.load,depth,keel,levels.highest,vn,
    n.x,n.y,n.z,(external?.x??0)+(jet?.force.x??0),(external?.y??0)+(s.legY||0)+(jet?.force.y??0),
    (external?.z??0)+(jet?.force.z??0),(e?.moment??0)+(jet?.moment??0),
    p.x,p.y,p.z,v.x,v.y,v.z,s.turn,s.angular,q.angular,levels.wetArea,
    s.railRate?levels.arm:0,row.volumeArm??0,row.planeArm??0,s.bankRate||0,levels.port,local?.waterplane??-1);
  end('physics.step',start);
  if(press)freeStep(s,press,q,f,e,jet,finish?dt:.5*dt,finish,air);
  if(!finish){
    if(e?.foilAir)q.foilAirStart=e.foilAir;
    if(s.foil&&e){
      q.foilPitchAccel=e.accel;
      q.foilStartAttitude=s.foilAttitude??e.slope;
    }
    return;
  }
  const line={line:row,buoyancy:physics[39],planing:physics[40],righting:physics[41]};
  return {b,f,q,e,jet,air,h,keel,vn,d,line,waterplane:local?.waterplane,
    ...s.inspectFinReceipt&&!s.forecast&&{finReceipt:{fins:levels.fins,hullClearance:keel-levels.highest}},
    ...s.open&&s.foil&&s.inspectClearance&&!s.forecast&&{hullClearance:keel-levels.highest},arm:levels.arm,wetArea:levels.wetArea,finWet:levels.finWet,normal:physics[42],touch:physics[43],
    force:new V().fromArray(physics,44),alpha:physics[47],gap:physics[66]};
}

// Use accepted force midpoints, including subdivisions on leg release.
function recordClearance(s,w){
  const previous=s.clearance;
  const t=w.q.t+(s.lead||0);
  const dt=previous?t-previous.t:0;
  const hull=w.hullClearance,front=w.e?.frontCover??null;
  s.clearance={t,hullM:hull,frontCoverM:front,rateDt:dt||null,
    hullRateMps:dt>0?(hull-previous.hullM)/dt:null,
    frontCoverRateMps:dt>0&&front!==null&&previous.frontCoverM!==null?
      (front-previous.frontCoverM)/dt:null};
}

function divide(s,q,dt,sampleFeet,pump,press){
  // In free flight hull and foil damping act on board mass alone.
  // Preserve dt / effective mass, including when only the predicted
  // midpoint requires release. The rejected step has no committed state.
  const n=Math.ceil(press.ratio);
  for(let i=0;i<n;i++)q=integrate(s,q,dt/n,sampleFeet&&i===n-1,pump,press,false);
  return q;
}
function integrate(s,start,dt,sampleFeet,pump,press,monitor=true){
  if(press){
    press.monitor=monitor;
    press.split=false;
    if(monitor&&s.footGap)return divide(s,start,dt,sampleFeet,pump,press);
  }
  // Each call returns the integrated world coordinates in slots 48..58.
  // The JS chart is just the next nearest-surface projection's seed.
  const h=.5*dt;
  const a={...start,foilAirStart:undefined,foilPitchAccel:undefined};
  sample(s,a,s.position,s.velocity,dt,false,press);
  if(press?.split)return divide(s,start,dt,sampleFeet,pump,press);
  const air=s.ventilation||0,airStart=a.foilAirStart;
  // Predict pitch at the force midpoint. The pose and rate only commit
  // after the trial step passes the sole/contact checks.
  const rate=s.foilPitchRate||0,pitchAccel=a.foilPitchAccel;
  const mid={weather:a.weather,x:a.x+h*a.vx,a:a.a+h*a.va,t:a.t+h,
    vx:a.vx,va:a.va,turn:physics[57],angular:physics[58],
    ...airStart&&{foilAir:wasm.foil_air_step(airStart.tip,airStart.forward,air,h)},
    ...pitchAccel!==undefined&&{foilStartAttitude:a.foilStartAttitude,
      foilPitchRate:rate+h*pitchAccel,foilAttitude:a.foilStartAttitude+h*(rate+.5*h*pitchAccel)}};

  const w=sample(s,mid,new V().fromArray(physics,48),new V().fromArray(physics,51),dt,true,press);
  if(press?.split)return divide(s,start,dt,sampleFeet,pump,press);
  const {q,f,b,line,normal,touch,e}=w;
  if(w.hullClearance!==undefined)recordClearance(s,w);
  // The deck coordinate includes the reaction to a moving rider. Keep
  // balance and contact referenced to the combined external acceleration.
  if(s.legY)w.force.y-=s.legY;
  if(s.inspectForces&&!s.forecast)s.forceSample=waterForces(s,w,physics);
  if(w.finReceipt&&typeof s.inspectFinReceipt==='function'){
    const vector=i=>Array.from(physics.subarray(i,i+3));
    s.inspectFinReceipt({...w.finReceipt,dt,t:q.t,normal,touch,finWet:w.finWet,
      fin:vector(77),finLat:b.fin,slip:b.slip,forward:b.forward,contact:b.contact,panels:vector(81),finAlpha:physics[80],net:vector(44),
      netAlpha:physics[47],v0:s.velocity.toArray(),v1:vector(51),omega0:s.angular,
      omega1:physics[58],avg:vector(54),relative:b.relative.toArray(),
      midYaw:q.angular,heading:q.turn,trim:s.trim*s.stand,normalAxis:f.n.toArray(),
      angularWork:physics[64],lateralWork:physics[61],
      sources:[physics[59],physics[60],physics[62],physics[63]],
      external:!!(w.jet||w.air||e||s.legY)});
  }
  if(s.inspectFluidBudget&&(w.e?.waterBudget||w.e?.airBudget||w.air?.budget))
    (s.fluidBudget??=[]).push({dt,water:w.e?.waterBudget,air:w.e?.airBudget??w.air?.budget});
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
  s.railWet=b.contact?w.wetArea:0;
  if(s.sectional)s.waterplane=w.waterplane??0;
  s.displacement=line.line.volume;s.freeboard=s.thickness-s.sink;
  s.planing=line.planing;s.buoyancy=line.buoyancy;
  // Use the signed pressure moment in the bank controller. Do not add
  // a second hydrostatic torque for the swimmer's own buoyancy.
  const row=line.line;
  // The baseline partitions the actual nonnegative normal impulse. The pressure solver's
  // steady lift excludes entry damping and may be large during unloading
  // even when there is little remaining contact force. Assume the damper
  // shares the steady pressure centroid. A damping-only impact with no
  // resolved pressure distribution acts at the center.
  const steady=line.buoyancy+line.planing,share=steady>0?normal/steady:0;
  const hullLift=physics[76]*share,planeLift=line.planing*share;
  s.railLimit=w.arm*(hullLift+planeLift);
  s.railRestoring=row.planeArm===undefined?0:
    hullLift*row.volumeArm+planeLift*row.planeArm;
  // The split-rate trial resolves a nonnegative impact at each rail instead.
  if(s.railRate&&w.arm){
    s.railRestoring=physics[84];s.railLimit=physics[85];
    if(s.inspectRail&&!s.forecast){
      const r={time:q.t,depth:w.d,port:physics[81],starboard:physics[82],center:physics[83],
        dampingPower:physics[86],steadyMoment:physics[87],arm:w.arm,normal,vn:w.vn,wet:w.wetArea,
        moment:s.railRestoring,limit:s.railLimit,rate:s.bankRate||0};
      s.railSummary=r;
      if(typeof s.inspectRail==='function')s.inspectRail(r);
    }
  }
  s.turn=next.turn;s.angular=next.angular;
  const pitchBefore=pump?s.foilPitchRate||0:0;
  s.grip=touch*b.grip;s.forward=b.forward;
  s.finWet=b.contact?max(0,w.finWet):0;
  s.fin=(w.finWet<0?touch:1)*b.fin;s.edgeMoment=touch*b.edgeMoment;s.plow=touch*b.plow;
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
      s.foilAttitude=(s.foilAttitude??q.foilStartAttitude??e.slope)+.5*dt*(rate+s.foilPitchRate);
      s.foilPitch=s.foilAttitude-e.slope;
      // Commit from the previously accepted value. The midpoint estimate
      // was used only for force and trim sampling.
      s.foilTipCover=e.foilAir.tip;
      s.ventilation=wasm.foil_air_step(e.foilAir.tip,e.foilAir.forward,air,dt);
      s.foilForward=e.forward;s.foilStall=e.stall;
      s.foilSections=e.sections;s.leeway=e.leeway;
      s.foilMoment=e.foilMoment;s.pitchMoment=e.pitchMoment;s.rollMoment=e.roll;
      s.trimSolution=equilibrium(e,f.n,w.air?w.force.clone().sub(w.air.body):w.force,gravity,s,dt);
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
  if(!press)deckContact(s,w,across,dt);
  if(s.wing&&s.foil&&e)leanPilot(s,e,f.n,gravity,dt);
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
    if(w.air)applied.sub(w.air.body);
    trackLoad(s,f.n,applied,gravity,dt,s.foil?s.trimSolution.axis:null);
    s.riderMoment=balanceHeight*(s.balance.dot(across)*s.load-s.balance.dot(f.n)*s.resultant.dot(across));
  }else{s.riderMoment=0;s.resultant.set(0,0,0)}
  if(sampleFeet)measureFootLoad(s,w,across,gravity,physics[47],dt);
  // Net work of the actual step forces (impulses at mean velocity).
  // The normal term includes the work of the moving water and heave.
  const work=s.work;
  work.support+=physics[59];work.rail+=physics[60];work.slip+=physics[61];
  work.thrust+=physics[62];work.drag+=physics[63];work.yaw+=physics[64];
  if(w.air)recordWindage(s,w.air,new V().fromArray(physics,54),dt);
  if(w.jet)recordJet(s,w.jet,new V().fromArray(physics,54),dt,.5*(start.angular+s.angular));
  if(e){
    const avg=new V().fromArray(physics,54);
    if(s.legY)work.legs=(work.legs||0)+(press?press.deckLeg:s.legY*avg.y*dt);
    work.foil=(work.foil||0)+avg.dot(e.foil)*dt;
    work.wing=(work.wing||0)+avg.dot(e.wing)*dt;
    if(e.wingWaterAccel)work.wingWater=(work.wingWater||0)+avg.dot(e.wingWaterAccel)*dt;
    if(e.gripProbe)recordGrip(s,e,f.n,avg,.5*(start.angular+s.angular),dt);
    work.tow=(work.tow||0)+avg.dot(e.towForce)*dt;
  }
  if(pump&&e)observePumpStep(pump,s,e,pitchBefore,dt,press?.step);
  return next;
}
export function move(s,dt,initialLegRate=null){
  if(s.foil)s.foilTipCover=null;
  let q={x:s.travel,a:s.a,t:s.elapsed-(s.lead||0),vx:s.vx,va:s.va,turn:s.turn,angular:s.angular};
  if(s.open)q.weather=s.weather;
  s.peakDemand=0;s.minDemand=null;
  s.work={support:0,rail:0,slip:0,thrust:0,drag:0,yaw:0};
  const press=footStart(s,dt);
  const n=Math.ceil(360*dt);
  const feet=s.inspectFootLoads&&!s.forecast;
  const pump=initialLegRate===null?null:beginPumpWork(s,dt,initialLegRate);
  const solidReef=reefTransit&&s.open&&s.foil&&activeBreak().id==='hookipa';
  for(let k=0;k<n;k++){
    const start=solidReef?reefPose(s,q.t):null;
    // The optional free-foot solver already subdivides for sole contact.
    const parts=press?1:entryParts(s,dt/n);
    for(let j=0;j<parts;j++)q=integrate(s,q,dt/n/parts,feet&&k===n-1&&j===parts-1,pump,press);
    if(start)resolveReef(s,start,q.t,dt/n);
    if(s.end==='grounding')break;
  }
  if(pump)pump.out.airMidpointResidual=(s.work.wing||0)-pump.out.wingTranslation-pump.out.bodyTranslation;
  if(s.pastEdge>rideGap){
    // Report clearance to the physical rim when free of the sheet. The
    // unbounded normal projection becomes ill-conditioned here. Preserve
    // position and momentum for the handoff to the loose board and body.
    q.x=s.position.x;
    const wave=swell(q.t,q.x,s);
    q.a=contactEdge(section(0,wave,true),wave);
    const rim=frame(q),offset=s.position.clone().sub(rim.p);
    s.gap=offset.length();
    s.keel=offset.dot(rim.n);
    s.normalSpeed=s.velocity.clone().sub(rim.T).dot(rim.n);
  }
  return q;
}
