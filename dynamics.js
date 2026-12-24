// One point mass (xyz) and yaw from rail, fin and hull moments. SI units. The wave
// and mean current are prescribed. Board coefficients are game tuning.
import {wasm,begin,end} from './native.js';
import {activeBreak,waveSpeed} from './breaks.js';
import {loadLimit,overload} from './cause.js';
import {disturbance} from './eddies.js';
import {Vector3} from './vendor/three.module.min.js';
import {mass,density,g,settle,balanceHeight,weightTransfer,physics,riderMode} from './draft.js';
import {trackLoad} from './balance.js';
import {smooth,section,runAt,runout,jetSlope,jetRun,backScale,backHeight,flatWater} from './shape.js';
import {roller,contactEdge} from './plunge.js';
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
  const seam=smooth(bend/.65);
  const z=b<0?runout(b,r):
    -runAt(b,r)+(1-seam)*lip*bend/(1+.8*bend)+seam*jetRun(r,bend);
  const ridge=r.spillAge!=null?0:2.6*Math.exp(-((lip/3.5)**2));
  const rim=(1-seam)*ridge*(max(0,b-2.5)**2/(2*(PI-2.5))+bend);
  const curl=.58*bend*bend*(1-(1-seam)*Math.exp(-((lip/4)**2)));
  return V(x,b<0?flatWater(z,r):r.h*(1-cos(b)-curl)+rim,waveSpeed()*t+z);
}

// Estimate accessible liquid mass under a planing footprint by conserving
// the jet discharge. The aerated outer skin contributes no dense water.
// An attached face is deep. A detached sheet can yield to a wet hull.
export function sheetContact(a,r,length,kg){
  const c=a-PI;
  if(c<=0||r.spillAge!=null)return 1;
  const fall=Math.sqrt(1.16*r.h/g);
  const speed=Math.hypot(1.16*r.h*c,jetRun(r,1))/fall;
  const flux=(.165+.055*r.slab+.085*r.cross)*Math.sqrt(r.h/5)*r.breaking*Math.sqrt(4*g*r.h);
  const liquid=flux/Math.max(1,speed);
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
  return c+(translation-c)*(1-smooth(q.a/.55))+.76*max(0,translation-c)*smooth((q.a-1.25)/.9)
    +1.65*upper-2.85*smooth(q.a/1.18)*smooth((q.t-2.1)/3);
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
export function sampleWater(s,q,f,uniform){
  let stream=uniform??(s.backside?-f.T.dot(f.up):flow(q,f));
  const {T,line,up}=f;
  const wave=s.open?null:swell(q.t,q.x);
  const eddy=uniform!=null||s.backside||s.open?{u:0,v:0}:disturbance(q.t,wave.pocket,q.a,s.board.length||2.3,wave.developed);
  // A plunging roller entrains water shoreward and sheds lateral
  // eddies. The turbulence and aeration use the same moving boundary
  // as the visible front. This velocity affects forces through slip.
  if(s.shoreward&&s.foam>0&&uniform==null){
    const X=q.x,phase=q.t+.12*q.a;
    eddy.u+=s.foam*(1.65*sin(.58*X+3.1*phase)+.82*sin(1.34*X-4.72*phase));
    eddy.v-=s.foam*(5.3+1.52*sin(.66*X+5.28*phase));
  }
  const r=s.open?null:section(0,wave,true,false,loadProbe);
  if(!s.open&&!s.backside&&!s.shoreward&&uniform==null){
    // Positive Z moves toward shore. The tangent basis points uphill.
    const bore=roller(wave,q.a,r);
    eddy.u+=bore.u;
    eddy.v-=bore.w;
  }
  const board=s.board,length=board.length||2.3;
  const edge=s.open||s.backside?Infinity:q.a>3.65?contactEdge(r,wave):r.edge;
  let contact=1;
  if(!s.open&&!s.shoreward){
    const throwLength=jetRun(r,r.edge-PI);
    if(s.backside){
      const d=reach(r,(PI-q.a)*rearScale),along=max(0,-d);
      const flight=along/jetSlope(r);
      // Currents are in world metres/sec. The unbroken crown
      // carries the face drift offshore over its curvature scale.
      // The pitched jet accelerates on the *projecting* side. Do not
      // advect the whole offshore shoulder with the falling sheet.
      if(uniform==null){
        const drift=2.85*smooth((q.t-2.1)/3)-1.65;
        const span=max(0,backScale(r));
        const root=drift*smooth(span/length)*Math.exp(-max(0,d)/max(length,span));
        const jet=waveSpeed()+jetSlope(r)/Math.sqrt(1.16*r.h/g);
        const entrain=smooth(along/(.39*length))*smooth(throwLength/(.39*length));
        stream+=f.up.z*(root+(jet-root)*entrain);
      }
      contact=sheetContact(PI+flight,r,length,board.kg||mass);
    }else{
      // A continuous shoulder has no free edge. Only a projected sheet
      // loses wetted area as the nose sweeps past its physical end.
      const patch=.39*length;
      const fraction=min(1,max(0,(edge-q.a)*f.A.length()/patch));
      // When the radius at the crown is smaller than a loaded
      // half-patch, the keel bridges it even before the lip throws.
      const radius=max(0,backScale(r))**2/max(.01,r.h);
      const exposed=1-smooth(radius/patch)*(1-smooth(throwLength/patch));
      contact=sheetContact(q.a,r,length,board.kg||mass)*(1-exposed*(1-fraction));
    }
  }
  const water=f.water??sum(T,up,stream+eddy.v).addScaledVector(line,eddy.u);
  return {water,eddy,stream,edge,contact};
}

export function forces(s,q,f,uniform,compact=false){
  const {water,eddy,stream,edge,contact}=sampleWater(s,q,f,uniform);
  const {v,line,up,load}=f;
  const prone=s.stage==='paddle'||s.stage==='prone', board=s.board;
  const length=board.length||2.3;
  const relative=v.clone().sub(water);
  const heading=q.turn??s.turn,omega=q.angular??s.angular;
  const start=begin();
  wasm.physics_forces(riderMode(s),+prone,+!!s.legacy,weightTransfer(s),length,board.kg||mass,
    board.turn,board.drag,board.paddle,s.stand,s.edge,s.trim||0,s.effort,s.stroke,s.hand,s.grab,
    s.brake||0,s.foam,s.reserve||0,s.freeboard,s.buoyancy,s.displacement,s.sheet||0,load,contact,
    heading,omega,relative.x,relative.y,relative.z,line.x,line.y,line.z,up.x,up.y,up.z);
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

// Solve the two tangent equations of Newton's law. For positive load,
// (a_world - force) = load*n. A negative load initiates free flight.
export function rates(q,f,force){
  const b=force.clone().sub(f.bias);
  const ax=b.dot(f.line)/f.X.dot(f.line);
  return {x:q.vx,a:q.va,t:1,vx:ax,va:(b.dot(f.up)-f.X.dot(f.up)*ax)/f.A.length()};
}
function advance(q,d,h,omega,alpha){
  const yaw=q.turn===undefined?{}:{turn:q.turn+h*omega,angular:q.angular+h*alpha};
  return {...yaw,x:q.x+h*d.x,a:q.a+h*d.a,t:q.t+h,vx:q.vx+h*d.vx,va:q.va+h*d.va};
}
export function step(q,dt,loads,point=surface){
  const f=frame(q,point);
  const start=loads(q,f);
  const mid=advance(q,rates(q,f,start.force),dt/2,q.angular,start.alpha);
  const m=frame(mid,point),terms=loads(mid,m);
  const next=advance(q,rates(mid,m,terms.force),dt,mid.angular,terms.alpha);
  return {next,f,m,terms,mid};
}
export const energy=(p,v,s)=>g*p.y+.5*v.lengthSq()+(s ? .5*inertia(s.board)*s.angular**2+(s.twistEnergy||0) : 0);

// Ballistic motion when water would have to pull the board. Track the
// nearby foot of the normal for re-entry, including on the overhang.
function flight(s,q,dt){
  const p=sum(s.position,s.velocity,dt).addScaledVector(gravity,.5*dt*dt);
  const v=sum(s.velocity,gravity,dt);
  const next={...q,turn:q.turn+dt*q.angular,x:p.x,a:q.a+q.va*dt,t:q.t+dt,vx:v.x};
  let hit;
  for(let k=0;k<3;k++){
    hit=frame(next);
    const delta=p.clone().sub(hit.p);
    next.x+=delta.dot(hit.line)/hit.X.dot(hit.line);
    next.a+=delta.dot(hit.up)/hit.A.length();
  }
  hit=frame(next);
  const rel=v.clone().sub(hit.T);
  next.vx=rel.dot(hit.line)/hit.X.dot(hit.line);
  next.va=(rel.dot(hit.up)-next.vx*hit.X.dot(hit.up))/hit.A.length();
  const wave=swell(next.t,next.x),r=section(0,wave,true);
  const edge=next.a>3.65?contactEdge(r,wave):r.edge;
  s.gap=!s.shoreward&&next.a>edge?p.distanceTo(surface(next.x,edge,next.t)):max(0,p.clone().sub(hit.p).dot(hit.n));
  s.position=s.gap?p:hit.p;
  s.velocity=s.gap?v:frame(next).v;
  s.turn=next.turn;s.riderMoment=0;s.grip=0;s.fin=0;s.edgeMoment=0;s.plow=0;s.load=0;s.capacity=0;s.side=0;s.eddyU=s.eddyV=0;s.resultant.set(0,0,0);
  s.buoyancy=s.planing=s.displacement=s.sinkRate=s.sink=0;
  s.freeboard=s.thickness;
  // Inelastic landing removes the relative normal component. The moving
  // sheet can supply work in the ground frame. Track projection separately.
  const impulse=s.gap?0:-rel.dot(hit.n);
  s.work={impact:impulse*(v.dot(hit.n)+.5*impulse),projection:g*(s.position.y-p.y)};
  return next;
}
function advanceBoard(s,q,dt){
  if(s.gap>0||s.end)return flight(s,q,dt);
  const {next,f,m,mid,terms:b}=step(q,dt,(q,f)=>forces(s,q,f));
  s.peakDemand=max(s.peakDemand,f.load,m.load);
  s.minDemand=min(s.minDemand??Infinity,f.load,m.load);
  if(f.load<0||m.load<0||!b.contact)return flight(s,q,dt);
  // High normal acceleration can knock the rider off even when sufficient
  // planing pressure is available. Game balance limit, not injury data.
  if(m.load>loadLimit*g||f.load>loadLimit*g){
    s.cause=overload(s.stage==='paddle',f.load>loadLimit*g?q.t:mid.t,max(f.load,m.load));
    s.end=s.stage==='paddle'?'late':'overload';
    return flight(s,q,dt);
  }
  const n=frame(next);
  s.position=n.p;s.velocity=n.v;
  s.turn=next.turn;s.angular=next.angular;
  s.grip=b.grip;s.forward=b.forward;s.fin=b.fin;s.edgeMoment=b.edgeMoment;s.plow=b.plow;
  s.eddyU=b.eddy.u;s.eddyV=b.eddy.v;
  s.wakeRadius=m.A.length();s.wakeLine=m.X.dot(m.line);s.wakeSkew=m.X.dot(m.up);
  s.load=m.load;s.capacity=b.lift.capacity;s.required=b.lift.required;
  s.plane=b.lift.ratio;s.minimum=b.lift.minimum;
  s.wet=b.wet;s.slip=b.slip;s.side=b.side+b.fin+b.plow;
  s.downhill=b.downhill;s.catchNeed=b.catchNeed;
  s.inverted=m.n.y<0;
  settle(s,dt,waterLoad(mid,m,b.catchNeed),b.contact);
  trackLoad(s,m.n,b.force,gravity,dt);
  // Moment of apparent gravity about the board's long axis. Use the
  // lagging rider mass axis, measured from the foot support. Leaning
  // farther across the deck than the load line presses the near rail.
  const across=m.up.clone().multiplyScalar(cos(mid.turn)).addScaledVector(m.line,-sin(mid.turn));
  s.riderMoment=balanceHeight*(s.balance.dot(across)*s.load-s.balance.dot(m.n)*s.resultant.dot(across));
  // Work includes yaw. The fore rail has zero power at its own contact
  // point: rail·relative + edgeMoment*omega = 0. Dissipation at each
  // aft contact is force times the local slip there, including rotation.
  const diss=b.wet*dt;
  s.work={support:m.load*m.n.dot(m.v)*dt,water:b.water.dot(b.rail.clone().add(b.lateralDrag).add(b.drag))*dt,
    plow:b.plow*b.skid*dt,fin:b.fin*b.tail*dt,yaw:b.twist*mid.angular*dt,paddleMoment:b.pull*mid.angular*dt,
    thrust:b.thrust.dot(m.v)*dt,drag:-b.hull*diss,induced:-b.induced*diss,foam:-b.foam*diss,immersion:-b.immersion*diss};
  return next;
}

// The turning lip has tighter radii than the riding face. Resolve it with
// shorter internal steps while keeping input and rendering at the same rate.
export function move(s,dt){
  let q={x:s.travel,a:s.a,t:s.elapsed,vx:s.vx,va:s.va,turn:s.turn,angular:s.angular};
  s.peakDemand=0;s.minDemand=null;
  const count=s.shoreward?4:q.a>2.92?8:q.a>2.48||Math.abs(q.va)>1.6?3:1;
  if(count===1)return advanceBoard(s,q,dt);
  const total={};
  for(let i=0;i<count;i++){
    q=advanceBoard(s,q,dt/count);
    for(const k in s.work)total[k]=(total[k]||0)+s.work[k];
  }
  s.work=total;
  return q;
}
