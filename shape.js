import {smooth} from './math.js';
export {smooth};
// Travelling wave coordinates. A bank of cross sections links a broad unbroken
// swell to an overturning lip. This is a prescribed shape, not a fluid solver.
import {prepareApproach} from './approach.js';
import {wasm} from './native.js';
import {activeBreak} from './breaks.js';
const {sin,cos,min,max,PI}=Math;
// Zero first and second derivatives at the start and end of shoaling.
const fade=x=>(x=min(1,max(0,x)),x*x*x*(10+x*(6*x-15)));
// Signed distance from a wave section to the incoming reflected peak.
export const reflectionX=s=>132-s.travel-4.5*(s.t-1);
// Both native kernels take this wave state in the same ABI order.
// Only shape_section consumes the three trailing probe arguments.
/** @param {typeof wasm.shape_section} kernel */
export function stageWave(kernel,s,x=0,filtered=false,carrier=false){
  const b=activeBreak();
  prepareApproach(b);
  kernel(b.index,b.width,b.rz,b.bank,b.bowl,b.pocket,b.focus??0,b.fade??0,
    s.stage==='preview',s.t,s.travel,s.pocket,s.height,.5*b.meters,s.developed,x,filtered,carrier);
  return b;
}
// The renderer consumes native sections directly. Physics probes use the
// same equations but an independent clock, including for future samples.
// Pass a dedicated scratch object only when the caller consumes it before
// its next probe. Other callers can retain their snapshots indefinitely.
const row=new Float64Array(wasm.memory.buffer,wasm.shape_probe(),22);
export function section(x,s,filtered=false,carrier=false,out={}){
  const b=stageWave(wasm.shape_section,s,x,filtered,carrier);
  out.u=row[0];out.x=row[1];out.d=row[2];out.strength=row[3];
  out.shape=row[4];out.breaking=row[5];out.datum=row[6];out.shelf=row[7];
  out.jet=row[8];out.broken=row[9];out.spillAge=b.shoreward?row[10]:undefined;out.h=row[11];
  out.rz=row[12];out.edge=row[13];out.slab=row[14];out.cross=row[15];
  out.shift=row[16];out.width=row[17];out.bowl=row[18];out.arc=row[19];
  out.supply=row[20];out.clock=row[21];out.wedge=b.id==='wedge';
  return out;
}

// Aeration starts near the advancing front. Farther back, use the
// same finite bore as the rendered surface. The lip contribution fades
// over the last ten metres before the 35 m decay in shape.rs.
export function boreFraction(r,developed){
  const lip=smooth((1.1-r.d)/8)*smooth((r.d+35)/10)*developed;
  return max(r.broken,lip)*r.strength;
}

// Teahupoʻo has a deep drawdown under a broad, high offshore shelf.
// Use the trough as the common vertical datum. Return to sea level on
// the lagoon side and let a secondary shoulder travel up the face.
const reefRun=wasm.reef_run();
export const flatWater=(z,r)=>r.datum?r.datum*fade(z/reefRun):0;
export const stepSlope=(a,r)=>r.shelf?-.59*r.shelf*(sin(2*a)*sin(3*a)+3*sin(a)**2*cos(3*a)):0;
// Horizontal displacement from the trough. The second harmonic sets
// the face steepness. The squared sine moves the ledge up/down the face.
export function runAt(a,r){
  const f=sin(a);
  return r.shape*r.rz*f+(1-r.shape)*r.width*a+f*(r.arc*cos(a)+r.bowl*f)-(r.shelf?.59*r.shelf*f*f*sin(3*a):0);
}
export function runout(a,r){
  const base=r.shape*r.rz+(1-r.shape)*r.width+r.arc;
  return -8*a+(8-base)*a/(1+4*a*a);
}
// Invert the flat-water chart for the leading edge of the bore.
export function flatAngle(metres,r){
  let a=-metres/8;
  for(let i=0;i<5;i++)a=min(0,a+(runout(a,r)-metres)/slopeAt(a,r).radius);
  return a;
}

// Unlike a pitching lip, an unbroken shoulder has water beyond
// its crown. Continue over a rounded back with matching slope and
// vertical curvature. The skin, camera and board use this profile.
export function backScale(r){
  return (1-r.shape)*r.width+r.arc-r.rz*r.shape;
}
// Match the rendered shoulder blend behind a crest. The derivative
// regularizer at a folding chart is unnecessary on the rounded side.
export const shoulderWidth=r=>3.4+1.6*r.shelf;
export const rounded=r=>smooth(backScale(r)/shoulderWidth(r));
// A positive vertical derivative keeps the chart regular where the
// horizontal derivative passes through zero. Match Column in sea.rs.
export const crownTangent=(r,lip=-backScale(r))=>r.spillAge!=null?0:
  2.6*(1-rounded(r))*Math.exp(-((lip/3.5)**2));
export const rootBend=.65;
export function rootHeight(a,r) {
  if(a<=2.5||a>=PI+rootBend)return 0;
  const b=min(PI,a)-2.5,bend=max(0,a-PI);
  return (1-smooth(bend/rootBend))*crownTangent(r)*(b*b/(2*(PI-2.5))+bend);
}
// Partial derivative with respect to emission age. The evolving wave
// height and launch origin are held fixed, as in the free jet model.
export function rootSpeed(r,c) {
  if(c>=rootBend)return 0;
  const u=c/rootBend;
  return crownTangent(r)*(1-smooth(u)-6*u*(1-u)*((PI-2.5)/2+c)/rootBend)/jetTime(r);
}
// Nazaré's back broadens toward the unpitched swell. Widen the height
// envelope instead of changing the horizontal tangent at the crown.
// The tuned roll-off alters height only at fourth order in delta,
// so the first two vertical derivatives agree with the front there.
const backRatio=r=>(backScale(r)/(r.width+r.arc))**2;
const backWeight=delta=>1/(1+.5*delta*delta);
export function backHeight(delta,r){
  const m=backRatio(r),w=m+(1-m)*backWeight(delta);
  return 2*r.h*Math.exp(-.25*delta*delta*w);
}
// The material label of this element is (u,clock−age). Its velocity
// follows its own release. Its thickness uses the spacing of adjacent
// material labels, which differs from speed when the throw varies.
export const jetTime=r=>Math.sqrt(1.16*r.h/9.81);
const packet=new Float64Array(wasm.memory.buffer,wasm.jet_packet(0,0,1,1,1,false,0,0),4);
function probe(r,age){
  wasm.jet_packet(r.u,r.clock,r.supply,r.rz,r.jet,r.wedge,r.slab,age);
}
export function jetRun(r,c){
  if(!c)return 0;
  const age=c*jetTime(r);
  probe(r,age);
  return age*packet[0];
}
export function jetLabelStretch(r,c){
  probe(r,c*jetTime(r));
  return packet[1];
}
export function jetSlope(r,c=0){
  const tau=jetTime(r);
  probe(r,c*tau);
  return tau*packet[1];
}
// Solve the exposed rear chart's z for a flight label. Only valid on
// the attached ribbon up to the physical nose.
export function jetInverse(r,run){
  if(run<=0)return 0;
  const tau=jetTime(r);
  let c=run/jetSlope(r);
  if(c>1.8){
    probe(r,2.22*tau);
    if(run>2.22*tau*packet[0])return 2.22+(run/tau-2.22*packet[0])/max(.5,packet[1]);
    c=min(c,2.22);
  }
  for(let i=0;i<4;i++){
    probe(r,c*tau);
    c-=(c*packet[0]-run/tau)/max(.5,packet[1]);
  }
  return c;
}
export function jetPacket(r,c,edge=r.edge){
  const age=c*jetTime(r);
  probe(r,age);
  const [speed,stretch,vy,source]=packet;
  // The prescribed carrier offers a flux per metre. Only the volume
  // within the geometric shell is available to contact and feedback.
  // Unformed liquid stays with that carrier, outside the bore ledger.
  const offered=source*r.breaking,spacing=max(1,Math.hypot(vy,stretch));
  const width=wasm.jet_capacity(r.u,r.clock,r.h,r.supply,r.rz,r.jet,r.wedge,r.slab,r.breaking,r.shape,edge,c);
  const liquid=min(width,offered/spacing);
  const flux=min(offered,width*spacing);
  return {age,speed,stretch,vy,source,flux,liquid,unformed:offered-flux};
}
export function slopeAt(a,r) {
  if(a<=0){
    const base=r.shape*r.rz+(1-r.shape)*r.width+r.arc;
    const len=8+(base-8)*(1-4*a*a)/(1+4*a*a)**2;
    const q=min(1,runout(a,r)/reefRun),slope=r.datum?30*r.datum/reefRun*q*q*(1-q)**2:0;
    const scale=Math.hypot(1,slope);
    return {sine:-slope/scale,cosine:1/scale,radius:len*scale,
      curvature:r.datum?60*r.datum/reefRun**2*q*(1-q)*(1-2*q)/scale**3:0};
  }
  if(a>PI&&r.spillAge!=null){
    const delta=a-PI,z=backScale(r),y=backHeight(delta,r);
    // Differentiate the same variable-width Gaussian used for heave.
    const m=backRatio(r),w=backWeight(delta),f=m+(1-m)*w*w;
    const dy=-.5*delta*y*f,radius=Math.hypot(z,dy);
    const ddy=y*(.25*delta*delta*f*f-.5*f+2*(1-m)*(1-w)*w*w);
    return {sine:dy/radius,cosine:z/radius,radius,curvature:z*ddy/radius**3};
  }
  if(a>PI){
    // Same falling sheet as profile(). Here +a travels back out and down.
    const c=a-PI, dy=-1.16*r.h*c, q=-jetSlope(r,c);
    const dq=(jetSlope(r,c-.0001)-jetSlope(r,c+.0001))/.0002;
    const radius=max(.1,Math.hypot(dy,q));
    return {sine:dy/radius,cosine:q/radius,radius,curvature:(q*(-1.16*r.h)-dy*dq)/radius**3};
  }
  const y=r.h*sin(a);
  const z=r.rz*cos(a)*r.shape+(1-r.shape)*r.width+r.arc*cos(2*a)+r.bowl*sin(2*a)+stepSlope(a,r);
  const radius=max(.1,Math.hypot(y,z));
  const bench=r.shelf?.59*r.shelf*((2*cos(2*a)-9*sin(a)**2)*sin(3*a)+6*sin(2*a)*cos(3*a)):0;
  return {sine:y/radius,cosine:z/radius,radius,curvature:r.h*(z*cos(a)+sin(a)*(bench+r.rz*r.shape*sin(a)+2*r.arc*sin(2*a)-2*r.bowl*cos(2*a)))/radius**3};
}

// The camera and ride still need arbitrary point queries. Keep the chart
// in sync with Column::point in native/src/sea.rs and the mesh parity test.
export function rimAt(u,t){
  return .082*sin(3.6*u+t*5.5)+.155*sin(1.33*u+t*2.73)+.036*sin(7.52*u-t*3.9);
}
export function profile(a,r,s,out,carrier=false,rimWave) {
  const {x,u,h,rz,shift}=r;
  let z,y;
  if(a<0) {
    z=rz+runout(a,r);
    let v=z+s.t*4;
    // The Atlantic runout has lower short chop. The heave pressure
    // samples and the visible water use this same tuned amplitude.
    y=flatWater(z-rz,r)+(.13*sin(z*1.04+.32*u+s.t*2)+.15*sin(v*.73+.18*u)+.052*sin(2*z-.65*u+s.t*3)+.055*cos(u*1.4-z*1.4))*smooth(-a*.85)*(r.spillAge!=null ? .62 : 1);
  } else {
    const curl=max(0,a-PI),theta=min(a,PI);
    z=rz-runAt(theta,r)+jetRun(r,curl);
    y=h*(1-cos(theta)-.58*curl*curl);
    if(curl&&r.spillAge!=null){
      z=rz-runAt(PI,r)-backScale(r)*curl;
      y=backHeight(curl,r);
    }
  }
  if(carrier){
    out.x=x;out.y=a<0?flatWater(z-rz,r):y;out.z=z+shift*(a<0?max(0,1+a*.14):1);
    return out;
  }
  // Keep the nominal wave height above independent of crest curvature.
  // All detailed surface probes follow the same rise as the native mesh.
  y+=rootHeight(a,r);
  // The short waves fade to zero on the outer flats.
  if(a<=-.96){
    out.x=x;out.y=y;out.z=z+shift*max(0,1+a*.14);
    return out;
  }
  // Short crossing gravity waves in a mean-flow frame. Each wave's
  // intrinsic frequency is sqrt(g |k|). Orient the offset along the face.
  const k=smooth((a+.96)/1.75),m=smooth((a-2.12)/1.86)*s.developed;
  const t=s.t,b=7*a-1.6*t;
  const chop=.049*sin(.84*u+1.31*b-3.91*t)+.027*sin(-1.95*u+.85*b-4.57*t)
    +.014*sin(2.94*u-1.65*b-5.75*t)+.035*sin(-.57*u-.56*b-2.8*t);
  const rim=m*(rimWave??rimAt(u,t));
  const phi=r.spillAge!=null?min(PI,max(0,a)):max(0,a);
  out.x=x;
  out.z=z+shift*(a<0?max(0,1+a*.14):1)+chop*k*sin(phi)+rim;
  out.y=y+chop*k*cos(phi)+rim*.68;
  return out;
}

// A curling sheet must reach out over the board, with headroom at the
// crown. In particular an unpitched spilling section has no tube.
export function covered(s){
  if(s.a<=0||s.a>=PI||(s.gap&&!s.foilWet))return false;
  const r=section(0,s,true),fall=r.edge-PI;
  const reach=runAt(s.a,r)-runAt(PI,r)+jetRun(r,fall);
  return fall>.08&&reach>0&&r.h*(1+cos(s.a))>1.45+s.gap;
}
