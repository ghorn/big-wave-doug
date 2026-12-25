// One point mass (xyz) and yaw from rail, fin and hull moments. SI units. The wave
// and mean current are prescribed. Board coefficients are game tuning.
import {wasm,begin,end} from './native.js';
import {activeBreak,waveSpeed} from './breaks.js';
import {disturbance} from './eddies.js';
import {Vector3} from './vendor/three.module.min.js';
import {mass,density,g,weightTransfer,physics,riderMode} from './draft.js';
import {smooth,section,runAt,runout,jetTime,jetPacket,jetInverse,jetRun,backScale,rounded,crownTangent,rootBend,backHeight,flatWater} from './shape.js';
import {roller,contactEdge,plunge} from './plunge.js';
import {carryJet} from './detached.js';
import {rearScale,reach} from './rear.js';
import {seaSample} from './conditions.js';
import {swell} from './swell.js';
export {swell};
const {sin,cos,min,max,PI}=Math;
const V=(...args)=>new Vector3(...args);
const gravity=V(0,-g,0);
// Effective yaw inertia divided by rider + board mass, in m².
export const inertia=board=>.31*(board.length||2.3)/3;
const sum=(u,v,k)=>u.clone().addScaledVector(v,k);

// Long-wave envelope of the drawn section. Ignore capillary detail and
// smooth the transition into the breaking region before differentiating.
// geometry retains its centre while surface samples both X neighbors.
// Their scratch records must stay independent for finite differences.
const neighborProbe={},centerProbe={},loadProbe={};
export function surface(x,a,t){
  return surfaceAt(x,a,t,section(0,swell(t,x),true,false,neighborProbe));
}
function surfaceAt(x,a,t,r){
  const b=min(a,PI),bend=max(0,a-PI);
  if(bend&&r.spillAge!=null){
    return V(x,backHeight(bend,r),waveSpeed()*t-runAt(PI,r)-backScale(r)*bend);
  }
  // Round the still-forming crest. The art mesh has a sharp fold where
  // its forward and trailing sheets meet; it cannot be differentiated.
  const lip=r.shape*r.rz-(1-r.shape)*r.width-r.arc;
  // Continue the carrier into the same ballistic jet as the visible
  // surface. Round only its junction with the incoming face. A short
  // vertical tangent keeps the chart regular where the lip changes sign.
  const seam=smooth(bend/rootBend);
  let z=b<0?runout(b,r):
    -runAt(b,r)+(1-seam)*lip*bend/(1+.8*bend)+seam*jetRun(r,bend);
  // Only a folding chart needs the extra vertical tangent. Extending
  // it onto the rounded shoulder used to leave a step down to the
  // rear surface right at the crown.
  const ridge=crownTangent(r,lip);
  const rim=(1-seam)*ridge*(max(0,b-2.5)**2/(2*(PI-2.5))+bend);
  const curlFactor=Math.exp(-((lip/4)**2));
  const curl=.58*bend*bend*(1-(1-seam)*curlFactor);
  let y=b<0?flatWater(z,r):r.h*(1-cos(b)-curl)+rim;
  // Match the two one-sided curvatures at the attached/jet join.
  // This bump holds both position and tangent at the apex, and vanishes
  // through second order well inside the existing ballistic blend.
  const band=rootBend/8;
  if(bend>0&&bend<band&&r.edge>PI){
    const feather=.5*bend*bend*(1-bend/band)**3*smooth((r.edge-PI)/band);
    const span=PI-2.5;
    const attachedY=-r.h+ridge/span;
    const flyingY=-1.16*r.h*(1-curlFactor)-3*ridge*span/rootBend**2;
    y+=feather*(attachedY-flyingY);
    z+=feather*(1.6*lip-2*r.bowl);
  }
  return V(x,y,waveSpeed()*t+z);
}

// Estimate accessible liquid mass under a planing footprint by conserving
// the jet discharge. The aerated outer skin contributes no dense water.
// An attached face is deep. A detached sheet can yield to a wet hull.
export function sheetContact(a,r,length,kg){
  const c=a-PI;
  if(c<=0||r.spillAge!=null)return 1;
  const {liquid}=jetPacket(r,c);
  // A nominal 42 cm beam and half-length wetted patch are approximations.
  // The soft saturation represents added mass rising to the deep-water limit.
  const waterMass=density*.42*.5*length*liquid;
  return 1-smooth(c/.55)*Math.exp(-waterMass/kg);
}

// S(x,a,t) with +a up the face. The moving constraint and its time
// derivative are built in: p=S, v=Sx*vx + Sa*va + St. A directional
// second difference gives all curvature and mixed space/time terms B in
// acceleration = Sx*ax + Sa*aa + B, without a height-field assumption.
// Open water uses the same tangent frame. Its chart is the horizontal
// plane (x, -8a), with analytic derivatives of the resolved swell.
function openFrame(q){
  const {x,a,t,vx=0,va=0,weather}=q;
  const z=-8*a,vz=-8*va;
  const {y,dx,dz,dt,u,v,bias}=seaSample(x,z,t,weather,vx,vz);
  const X=V(1,dx,0),A=V(0,-8*dz,-8),T=V(0,dt,0);
  const n=V(-dx,1,-dz).normalize(),up=A.clone().normalize(),line=V().crossVectors(up,n);
  return {X,A,T,n,line,up,p:V(x,y,z),bias:V(0,bias,0),load:n.y*(g+bias),
    v:V(vx,dt+vx*dx+vz*dz,vz),water:V(u,dt+u*dx+v*dz,v)};
}
// Closest-point iterations need the two tangents only. Complete the
// kinematics once the chart coordinates and local velocity are known.
// The x and time stencils still use their own unrounded wave samples.
export function geometry(q,point=surface){
  if(q.weather)return openFrame(q);
  const {x,a,t}=q,h=.0005;
  const r=point===surface?section(0,swell(t,x),true,false,centerProbe):null;
  const p=r?surfaceAt(x,a,t,r):point(x,a,t);
  const diff=(dx,da,dt)=>point(x+dx,a+da,t+dt).sub(point(x-dx,a-da,t-dt)).multiplyScalar(.5/h);
  const X=diff(h,0,0);
  const A=r?surfaceAt(x,a+h,t,r).sub(surfaceAt(x,a-h,t,r)).multiplyScalar(.5/h):diff(0,h,0);
  const up=A.clone().normalize(),n=V().crossVectors(X,up).normalize();
  const line=V().crossVectors(up,n);
  return {p,X,A,up,line,n};
}
export function sheetVelocity(q,point=surface){
  const {x,a,t}=q,h=.0005;
  return point(x,a,t+h).sub(point(x,a,t-h)).multiplyScalar(.5/h);
}
export function frame(q,point=surface,f){
  // The open-water second derivative depends on the projected velocity.
  if(q.weather)return openFrame(q);
  const {x,a,t,vx,va}=q;
  const {p,X,A,up,line,n}=f||geometry(q,point),T=f?.T||sheetVelocity(q,point);
  const v=sum(T,X,vx).addScaledVector(A,va);
  const e=.0006;
  const bias=point(x+e*vx,a+e*va,t+e).add(point(x-e*vx,a-e*va,t-e))
    .addScaledVector(p,-2).multiplyScalar(1/(e*e));
  const load=n.dot(bias)-n.dot(gravity);
  return {p,X,A,T,up,line,n,v,bias,load};
}

// This is water flow UP the moving section, not an extra force on the
// rider. On the flats it cancels the translation of the swell.
export function flow(q,f){
  if(f.water)return f.water.clone().sub(f.T).dot(f.up);
  const translation=-f.T.dot(f.up);
  const upper=smooth((q.a-2.36)/.45);
  const c=waveSpeed();
  if(activeBreak().shoreward){
    // Shore water is at rest on the flats. Offshore the moving face
    // carries the board toward land even before the paddle strokes.
    const returnFlow=5.1+1.15*upper-1.9*smooth((q.t-2.6)/3);
    // As the face loses height the orbital transport fades. Return to still water on the runout.
    const r=section(0,swell(q.t,q.x),true,false,loadProbe);
    // As the peak pitches, its fast shoreward flow narrows onto the
    // face. Reduce entrainment near the crown and on the back.
    const shoulder=2.7-.52*smooth((q.t-1.15)/2.6);
    const power=smooth((2*r.h-1.1)/12)*(1-smooth((q.a-shoulder)/.88));
    return translation+(returnFlow-translation)*smooth(q.a/1.06)*power;
  }
  const current=c+(translation-c)*(1-smooth(q.a/.55))+.76*max(0,translation-c)*smooth((q.a-1.25)/.9)
    +1.65*upper-2.85*smooth(q.a/1.18)*smooth((q.t-2.1)/3);
  if(q.a<=PI)return current;
  // Advance a material label at one second per second. A/tau is
  // dS/d(age) in the moving frame. The local chart scale is frozen
  // for this sample, so rapid set-height changes remain approximate.
  const r=section(0,swell(q.t,q.x),true,false,loadProbe);
  const projected=f.A.length()/jetTime(r);
  return current+(projected-current)*smooth((q.a-PI)/rootBend);
}

// Effective gravity for displacement is the pressure gradient of the
// moving water. Follow a parcel along the same sheet as the board.
// Changes to the parcel's coordinate speed are tangent, so they vanish
// in the normal projection. Flat, unaccelerated water gives exactly 1 g.
export function waterLoad(q,f,stream=flow(q,f),point=surface){
  if(f.water){
    const b=seaSample(q.x,-8*q.a,q.t,q.weather,f.water.x,f.water.z).bias;
    return max(0,f.n.y*(g+b)/g);
  }
  const {x,a,t}=q,h=.0006,da=h*stream/f.A.length();
  const acceleration=point(x,a+da,t+h).add(point(x,a-da,t-h))
    .addScaledVector(f.p,-2).multiplyScalar(1/(h*h));
  return max(0,f.n.dot(acceleration.sub(gravity))/g);
}

export function support(speed,length,load,side,foam,contact,kg=mass){
  wasm.physics_lift(speed,length,load,side,foam,contact,kg);
  return readLift();
}
function readLift(){
  return {required:physics[34],capacity:physics[35],ratio:physics[36],minimum:physics[37]};
}

// Test tanks may prescribe a uniform stream, bypassing the eddy field.
// Shared by the hull and the surface-flow inspector. A water probe
// must not evaluate rider loads or write the WASM force buffer.
// The inspector sees the field at a point. The hull also averages small
// eddies over its footprint and estimates the finite available mass.
export function sampleWater(s,q,f,uniform,point=false){
  let stream=uniform??(s.backside?-f.T.dot(f.up):flow(q,f));
  const {T,line,up}=f;
  const wave=s.open?null:swell(q.t,q.x,s);
  const eddy=uniform!=null||s.backside||s.open?{u:0,v:0}:disturbance(q.t,wave.pocket,q.a,point?0:s.board.length||2.3,wave.developed);
  // A plunging roller entrains water shoreward and sheds lateral
  // eddies. The turbulence and aeration use the same moving boundary
  // as the visible front. This velocity affects forces through slip.
  if(s.shoreward&&s.foam>0&&uniform==null){
    const X=q.x,phase=q.t+.12*q.a;
    eddy.u+=s.foam*(1.65*sin(.58*X+3.1*phase)+.82*sin(1.34*X-4.72*phase));
    eddy.v-=s.foam*(5.3+1.52*sin(.66*X+5.28*phase));
  }
  const r=s.open?null:section(0,wave,true,false,loadProbe);
  if(carryJet&&r&&r.spillAge==null&&r.edge>PI)r.edge=plunge(wave,true).attached(r);
  if(!s.open&&!s.backside&&!s.shoreward&&uniform==null){
    // Positive Z moves toward shore. The tangent basis points uphill.
    const bore=roller(wave,q.a,r);
    eddy.u+=bore.u;
    eddy.v-=bore.w;
  }
  const board=s.board,length=point?0:board.length||2.3;
  const edge=s.open||s.backside?Infinity:q.a>3.65?contactEdge(r,wave,true):r.edge;
  let contact=1;
  if(!s.open&&!s.shoreward){
    const drift=2.85*smooth((q.t-2.1)/3)-1.65;
    if(s.backside){
      const d=reach(r,(PI-q.a)*rearScale),along=max(0,-d);
      const flight=jetInverse(r,along);
      // Currents are in world metres/sec. The unbroken crown
      // carries the face drift offshore over its curvature scale.
      // The pitched jet accelerates on the *projecting* side. Do not
      // advect the whole offshore shoulder with the falling sheet.
      if(uniform==null){
        const span=backScale(r);
        if(r.edge<=PI){
          if(span>0)stream+=drift*rounded(r)*Math.exp(-max(0,d)/span)*up.z;
        }else{
          // The casting lip has a negative backScale and no rounded
          // drift. Bring the launch point toward the phase speed as
          // the root opens. Fade that inflow offshore over the root
          // run. The width is a closure, not a measured shear length.
          const exposed=smooth((r.edge-PI)/rootBend);
          const width=jetRun(r,rootBend);
          const c=waveSpeed();
          const launch=c*exposed*smooth(1-max(0,d)/max(.001,width));
          // Project onto the outer carrier. It already supplies the
          // normal motion. Beyond the blend, the water retains both
          // components of the parcel's velocity along the tangent.
          const free=smooth(flight/rootBend);
          const parcel=jetPacket(r,flight);
          stream+=up.z*launch+free*(up.z*(c+parcel.speed-launch)+up.y*parcel.vy);
        }
      }
      if(!point)contact=sheetContact(PI+flight,r,length,board.kg||mass);
    }else{
      // At the rounded crown both coordinate systems see the same
      // shoreward flow. Remove the chart's changing horizontal speed
      // before adding the orbital drift used by the rear surface.
      if(uniform==null&&q.a>2.5){
        const w=smooth((q.a-2.5)/(PI-2.5))*rounded(r);
        stream+=w*(-T.dot(up)+drift*up.z-stream);
        eddy.u*=1-w;eddy.v*=1-w;
      }
      if(point){
        contact=+(q.a<=edge);
      }else{
        // A continuous shoulder has no free edge. Only a projected sheet
        // loses wetted area as the nose sweeps past its physical end.
        const throwLength=jetRun(r,r.edge-PI);
        const patch=.39*length;
        const fraction=min(1,max(0,(edge-q.a)*f.A.length()/patch));
        // When the radius at the crown is smaller than a loaded
        // half-patch, the keel bridges it even before the lip throws.
        const radius=max(0,backScale(r))**2/max(.01,r.h);
        const exposed=1-smooth(radius/patch)*(1-smooth(throwLength/patch));
        contact=sheetContact(q.a,r,length,board.kg||mass)*(1-exposed*(1-fraction));
      }
    }
  }
  const water=f.water??sum(T,up,stream+eddy.v).addScaledVector(line,eddy.u);
  return {water,eddy,stream,edge,contact};
}

/** @param {{port:number, center:number, starboard:number, advance:number, offset?:number,
 * portShift?:number, centerShift?:number, starboardShift?:number}} [fins] */
export function forces(s,q,f,uniform=undefined,compact=false,finWet=-1,fins){
  const {water,eddy,stream,edge,contact}=sampleWater(s,q,f,uniform);
  const {v,line,up,load}=f;
  const prone=s.stage==='paddle'||s.stage==='prone', board=s.board;
  const length=board.length||2.3;
  const relative=v.clone().sub(water);
  const heading=q.turn??s.turn,omega=q.angular??s.angular;
  const start=begin(),finScale=board.fins?.factor??1;
  wasm.physics_forces(riderMode(s),+prone,+!!s.legacy,weightTransfer(s),length,board.kg||mass,
    board.turn,board.drag,board.paddle,s.stand,s.edge,s.trim||0,s.effort,s.stroke,s.hand,s.grab,
    s.brake||0,s.foam,s.reserve||0,s.freeboard,s.buoyancy,s.displacement,s.sheet||0,load,contact,
    heading,omega,relative.x,relative.y,relative.z,line.x,line.y,line.z,up.x,up.y,up.z,finWet*finScale,
    fins?.advance??0, (fins?.port??0)*finScale, (fins?.center??0)*finScale, (fins?.starboard??0)*finScale,
    fins?.offset??0,fins?.portShift??0,fins?.centerShift??0,fins?.starboardShift??0);
  end('physics.forces',start);
  // The heave solver consumes force vectors in place. The diagnostic and
  // constrained paths need their own copies across successive samples.
  const b={water,relative,eddy,edge,contact,catchNeed:stream,lift:readLift(),wet:physics[15],
    forward:physics[16],slip:physics[17],grip:physics[18],fin:physics[19],plow:physics[20],
    skid:physics[21],tail:physics[22],edgeMoment:physics[23],twist:physics[24],pull:physics[25],
    alpha:physics[26],side:physics[27],hull:physics[28],induced:physics[29],foam:physics[30],
    immersion:physics[31],limbDrag:physics[32],tailDrag:physics[33],downhill:physics[38]};
  if(!compact){
    b.rail=V().fromArray(physics,0);b.lateralDrag=V().fromArray(physics,3);
    b.thrust=V().fromArray(physics,6);b.drag=V().fromArray(physics,9);
    b.force=V().fromArray(physics,12);
  }
  return b;
}

export const energy=(p,v,s)=>g*p.y+.5*v.lengthSq()+(s ? .5*inertia(s.board)*s.angular**2+(s.twistEnergy||0) : 0);
