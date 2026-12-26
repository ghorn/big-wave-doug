// Open-water experiment. Translate rider and hull independently when
// following the commanded leg motion would require deck tension. The
// perfectly rough limit remains an option alongside explicit test friction.
// This is still a moving-plane approximation. Rotations share one inertia.
import {Vector3 as V} from './vendor/three.module.min.js';
import {boardMass,mass,physics,g} from './draft.js';
import {bankAngle,recordDemand} from './contact.js';
import {slide,slideOn} from './contact-slip.js';
import {footPrint} from './deck-space.js';
const options=new URLSearchParams(globalThis.location?.search);
const enabled=options.has('freeFeet');
const rawGrip=options.get('soleGrip');
const traction=rawGrip?.trim()&&Number.isFinite(+rawGrip)&&+rawGrip>=0?+rawGrip:Infinity;
export const activePress=s=>(s.freeFeet??enabled)&&s.foil&&s.open;
const {min,max,abs,sqrt,sin,cos,asin,exp}=Math;
const scale=(v,c)=>v.clone().multiplyScalar(c);
const vertical=new V(0,1,0);
export function footStart(s,dt){
  if(!activePress(s))return;
  const kg=s.board.kg||mass,b=boardMass(s)/kg;
  const audit=s.inspectPumpWork&&!s.forecast?{
    free:0,releases:0,landings:0,maxGap:0,maxDrift:0,planeTravel:0,minDemand:Infinity,
    normalImpulse:0,impactImpulse:0,shearImpulse:0,landingShear:0,loss:0,legWork:0,
    externalWork:0,impactWork:0,maxMomentumError:0,rotWork:0,absRotWork:0,maxWorkError:0,maxPositionError:0,slideLoss:0,slips:0,excess:0,impactRequest:0,weakestLanding:null
  }:null;
  if(audit)s.sole=audit;
  return {grip:s.soleGrip??traction,ratio:1/b,b,kg,rate:(s.legRate||0)-dt*(s.legAccel||0),hAccel:s.legAccel||0,
    monitor:false,split:false,deckLeg:0,audit,step:null,mid:null};
}

// Local relative velocity u = rider - board - h' up. Impulses are per
// reduced mass. Finite traction can leave a residual slide. At the
// perfectly rough limit the strike removes all relative velocity.
export function soleStep(n,gap,u,a,dt,grip=Infinity){
  const an=n.dot(a),vn=u.dot(n);
  let hit=Infinity;
  if(gap<=0&&vn<=0)hit=0;
  else{
    const d=vn*vn-2*an*gap;
    if(d>=0){
      const root=sqrt(d);
      if(vn<0)hit=2*gap/(-vn+root);
      else if(an<0)hit=(vn+root)/(-an);
    }
  }
  const until=min(hit,dt);
  const travel=scale(u,until).addScaledVector(a,.5*until*until);
  const vel=u.clone().addScaledVector(a,until);
  const impulse=new V();
  if(hit>dt)return {gap:max(0,gap+travel.dot(n)),travel,vel,impulse,until,hold:0};
  if(Number.isFinite(grip))return slide(n,vel,a,travel,an,until,dt,grip);
  // If acceleration points away from the deck, re-open immediately.
  impulse.copy(vel).negate();
  const hold=an<0?dt-hit:0;
  const after=dt-hit-hold;
  vel.copy(a).multiplyScalar(after);
  travel.addScaledVector(vel,.5*after);
  return {gap:.5*max(0,an)*after*after,travel,vel,impulse,until,hold};
}

// For an isolated rider-plus-deck work audit, include gravity in the
// external accelerations. Split continuous actuator work from the impact
// against a moving leg target, and record the inelastic loss separately.
function observe(s,p,n,u,a,accel,rider,out,dt){
  const {b,kg,rate,hAccel,audit:r}=p;
  const mu=1-b,m=kg*b*mu;
  const {until,hold,travel,impulse,vel}=out;
  const hit=impulse.dot(n);
  const f=out.friction;
  const driven=f?.driven??scale(a,-hold);
  const press=driven.dot(n);
  const hitWork=m*impulse.y*(rate+hAccel*until);
  const legWork=m*(f?driven.y*rate+hAccel*f.firstMomentY:driven.y*(rate+hAccel*(until+.5*hold)));
  const loss=f?m*(f.hitLoss+f.slideLoss):.5*m*impulse.lengthSq();
  const d=travel.clone().addScaledVector(vertical,(rate+.5*hAccel*dt)*dt);
  const dx=new V().fromArray(physics,48).sub(s.position);
  const v0=s.velocity,v1=new V().fromArray(physics,51);
  const w0=v0.clone().add(u).addScaledVector(vertical,rate);
  const w1=v1.clone().add(vel).addScaledVector(vertical,rate+hAccel*dt);
  const cm=scale(v0,b).addScaledVector(w0,mu);
  const dv=scale(v1,b).addScaledVector(w1,mu).sub(cm).addScaledVector(accel,-dt);
  const error=dx.clone().addScaledVector(d,mu).addScaledVector(cm,-dt).addScaledVector(accel,-.5*dt*dt);
  const kinetic=.5*kg*(b*(v1.lengthSq()-v0.lengthSq())+mu*(w1.lengthSq()-w0.lengthSq()));
  const external=kg*(accel.dot(dx)+mu*rider.dot(d));
  r.externalWork+=external;
  r.maxMomentumError=max(r.maxMomentumError,kg*dv.length());
  r.maxPositionError=max(r.maxPositionError,error.length());
  const rot=m*(out.rotWork||0);
  r.rotWork+=rot;r.absRotWork+=abs(rot);
  r.maxWorkError=max(r.maxWorkError,abs(kinetic-external-hitWork-legWork-rot+loss));
  r.free+=dt-hold;
  r.landings+=+(hit>0);
  r.releases+=+(!s.footGap&&out.gap>0);
  r.maxGap=max(r.maxGap,out.gap);
  r.maxDrift=max(r.maxDrift,vel.length());
  r.planeTravel+=travel.clone().addScaledVector(n,-travel.dot(n)).length();
  r.minDemand=min(r.minDemand,-m*a.dot(n));
  r.normalImpulse+=m*(press+hit);
  r.impactImpulse+=m*hit;
  r.landingShear+=m*impulse.clone().addScaledVector(n,-hit).length();
  r.shearImpulse+=m*(f?.shear??driven.clone().addScaledVector(n,-press).length());
  if(f){
    r.excess=max(r.excess,m*(f.resistance-p.grip*f.hit),m*(f.shear-p.grip*press));
    r.slideLoss+=m*f.slideLoss;
    if(f.hit>0){
      r.impactRequest+=m*f.speed;
      r.slips+=+(f.resistance<f.speed);
      r.weakestLanding=min(r.weakestLanding??2,r.placement.held);
    }
  }
  r.loss+=loss;r.impactWork+=hitWork;r.legWork+=legWork;
  const moving=.5*mu*(w1.lengthSq()-v1.lengthSq()-w0.lengthSq()+v0.lengthSq())+mu*g*d.y;
  p.step={moving,deckLeg:p.deckLeg,leg:(hitWork+legWork)/kg,free:dt-hold,vertical:m*(impulse.y+driven.y)/dt};
}

export function freeStep(s,p,q,f,e,jet,dt,finish,air=null){
  const tilt=asin(max(-1,min(1,e.across.y)));
  const bank=e.foilWet?e.bank:bankAngle({edge:s.edge,stand:s.stand,lean:s.lean},tilt);
  const pitch=e.foilWet?e.pitch:0;
  const n=scale(f.n,cos(bank)*cos(pitch)).addScaledVector(e.across,sin(bank)*cos(pitch)).addScaledVector(e.nose,-sin(pitch));
  const {b,hAccel}=p,mu=1-b;
  const accel=new V().fromArray(physics,44);accel.y-=s.legY||0;
  const rider=e.wing.clone().add(e.towForce);
  if(e.wingWaterAccel)rider.add(e.wingWaterAccel);
  if(air)rider.add(air.load);
  if(jet)rider.add(jet.bodyForce);
  rider.divideScalar(mu);rider.y-=g;
  const a=rider.clone().sub(accel).divideScalar(b).addScaledVector(vertical,-hAccel);
  const u=s.footDrift||scale(n,s.footSpeed||0);
  const demand=-b*a.dot(n);
  const grip=p.grip;
  const finite=Number.isFinite(grip);
  const cone=finite&&a.lengthSq()>(1+grip*grip)*(demand/b)**2;
  if(p.monitor&&(demand<0||s.footGap||u.lengthSq()||cone)){
    p.split=true;
    return;
  }
  let out=s.sliding&&finite?slideOn(n,u,a,dt,grip):soleStep(n,s.footGap||0,u,a,dt,grip);
  if((finite&&(finish||s.cause?.kind==='missedDeck'||out.friction?.hit>0))||finish&&p.audit){
    const left=scale(e.across,cos(bank)).addScaledVector(f.n,-sin(bank));
    const front=scale(e.nose,cos(pitch)).addScaledVector(f.n,sin(pitch)*cos(bank)).addScaledVector(e.across,sin(pitch)*sin(bank));
    // Work in deck coordinates. Use the pre-impact path at the
    // instant of a new contact to avoid stopping a foot past the rail.
    const prior=s.cause?.kind==='missedDeck';
    const hit=out.friction?.hit>0;
    const tryAt=hit?out.until:0;
    const arrival=hit?scale(u,tryAt).addScaledVector(a,.5*tryAt*tryAt):null;
    const here=finite&&arrival?footPrint(s,arrival.dot(front),arrival.dot(left)):null;
    if(finite&&(prior||here?.held===0)){
      const travel=scale(u,dt).addScaledVector(a,.5*dt*dt);
      out={vel:u.clone().addScaledVector(a,dt),gap:max(0,s.footGap+travel.dot(n)),travel,
        impulse:new V(),until:dt,hold:0};
    }
    if(finish){
      if(finite)s.tractionLimit=grip;
      s.soleFore=(s.soleFore||0)+out.travel.dot(front);
      s.soleLeft=(s.soleLeft||0)+out.travel.dot(left);
      const placement=footPrint(s);
      if(p.audit)p.audit.placement=here??placement;
      // The coupled stance model is valid over the deck footprint only.
      // In flight count both ankle projections (even the raised foot during
      // a stance switch). If both clear the board, hand off to the loose
      // bodies now. No invisible extension of the deck to fall back onto.
      const clear=out.gap>0&&placement.right.margin<0&&placement.left.margin<0;
      if(finite&&!s.end&&(here?.held===0||clear||!out.gap&&!placement.held)){
        s.end='separated';
        s.cause={kind:'missedDeck',t:q.t+(s.lead||0)-.5*dt+(here?.held===0?tryAt:dt),
          placement:here?.held===0?here:placement,landing:here?.held===0,airborne:clear&&here?.held!==0};
      }
    }
  }
  // Native integration already applies the combined external acceleration
  // and the constrained leg reaction. Convert to the actual deck state by
  // removing the rider share of *extra* relative displacement and velocity.
  const dv=u.clone().sub(out.vel).multiplyScalar(mu);
  const dp=scale(u,dt).sub(out.travel).multiplyScalar(mu);
  if(finish){
    // Preserve the original force ledger at its native mean velocity.
    // Include the exact change in the deck energy coordinate separately.
    const v=new V().fromArray(physics,51);
    const nominal=(s.legY||0)*physics[55]*dt;
    // A held interval ends at dt. Integrate the prescribed leg term
    // only there, leaving flight and the strike in the separation term.
    p.deckLeg=out.hold===dt?nominal:(s.legY||0)*out.hold*(v.y+dv.y-.5*out.hold*(accel.y+(s.legY||0)));
    if(out.hold!==dt||dv.lengthSq()||dp.lengthSq())
      s.work.separation=(s.work.separation||0)+(nominal-p.deckLeg)+v.dot(dv)+.5*dv.lengthSq()+g*dp.y;
  }
  physics[48]+=dp.x;physics[49]+=dp.y;physics[50]+=dp.z;
  physics[51]+=dv.x;physics[52]+=dv.y;physics[53]+=dv.z;
  if(!finish){p.mid=out.vel;return}
  if(p.audit)observe(s,p,n,u,a,accel,rider,out,dt);
  p.rate+=hAccel*dt;
  s.footDrift=out.gap>0||finite&&out.vel.lengthSq()>0?out.vel:null;
  if(finite)s.sliding=out.gap===0&&out.vel.lengthSq()>0;
  s.footGap=out.gap;s.footSpeed=out.vel.dot(n);
  if(s.cause?.kind!=='missedDeck')recordDemand(s,demand/g,demand < -1e-8?s.negativeTime+dt:0,q.t+(s.lead||0)+dt*.5);
  const k=13,d=exp(-k*dt),rate=s.replantRate+min(3.6,out.impulse.dot(n)),j=rate+k*s.replant;
  s.replant=(s.replant+dt*j)*d;s.replantRate=(rate-dt*k*j)*d;
}
