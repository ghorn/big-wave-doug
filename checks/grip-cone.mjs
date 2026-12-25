// Independent contact impulse and work checks. All velocities are in
// the local extension frame. Impulses are per unit reduced mass.
import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {soleStep} from '../sole.js';
import {slideOn} from '../contact-slip.js';
import {deckMargin,footPrint} from '../deck-space.js';
const n=new V(0,1,0),A=new V(0,-10,0);
const near=(x,y)=>assert(Math.abs(x-y)<1e-10,x+' vs '+y);
const plane=(v,n)=>v.clone().addScaledVector(n,-v.dot(n));
let count=0,residual=0,excess=0;
function check(s,n,u,a,dt,mu){
 const f=s.friction;
 const j=s.impulse.clone().add(f?.driven??new V());
 const vn=s.impulse.dot(n),loss=f?f.hitLoss+f.slideLoss:0;
 const limit=(J)=>mu*J.dot(n);
 excess=Math.max(excess,plane(s.impulse,n).length()-limit(s.impulse));
 if(f){
   excess=Math.max(excess,f.shear-limit(f.driven));
   assert(f.hitLoss>=-1e-12&&f.slideLoss>=-1e-12&&f.driven.dot(n)>=-1e-12);
 }
 const work=.5*(s.vel.lengthSq()-u.lengthSq())-a.dot(s.travel);
 residual=Math.max(residual,Math.abs(work+loss-(s.rotWork||0)));
 near(s.vel.clone().sub(u).addScaledVector(a,-dt).sub(j).length(),0);
 assert(vn>=-1e-11&&s.gap>=0);
 count++;
}
// A 2 m/s strike with 3 m/s shear and coefficient 0.5 leaves 2 m/s.
// Under 10 m/s² of pressure that slide stops 0.4 m later.
const foot=new V(3,-2,0),flat=new V();
const strike=soleStep(n,.2,foot,flat,.1,.5);
near(strike.impulse.x,-1);near(strike.impulse.y,2);
near(strike.vel.x,2);near(strike.travel.x,.3);
const after=slideOn(n,strike.vel,A,.8,.5);
near(after.travel.x,.4);near(after.vel.length(),0);
near(after.friction.slideLoss,2);near(after.friction.hit,0);
near(soleStep(n,0,foot,A,.01,0).vel.x,3);
near(soleStep(n,0,foot,A,.01,2).vel.x,0);
// Flight ignores lateral friction, even at high lateral velocity.
near(soleStep(n,1,foot,A,.05,3).vel.x,3);
for(const mu of [0,.3,.6,.9,2]){
 for(const gap of [0,.0002,.08,.25])for(const v of [-2,0,1])for(const x of [-3,0,.2,1.5]){
   for(const ay of [-10,-1,0,5])for(const ax of [-7,0,6])for(const dt of [.0003,.008,.17,.8]){
     const u=new V(x,v,x*.3),a=new V(ax,ay,ax*.8);
     check(soleStep(n,gap,u,a,dt,mu),n,u,a,dt,mu);
     if(!gap){
       const r=new V(Math.sin(v*.015),Math.cos(v*.015),0);
       u.y=0;
       check(slideOn(r,u,a,dt,mu),r,u,a,dt,mu);
     }
   }
 }
}
assert(excess<1e-10&&residual<1e-10);
near(deckMargin(0,.37),0);assert(deckMargin(.98,0)<0);
for(const hand of [1,-1]){
 const q={wing:true,handedness:hand,footSide:1};
 assert.equal(footPrint(q).held,2);
 assert.equal(footPrint(q,0,.5).held,0);
 assert.equal(footPrint(q,0,-.5).held,0);
 assert.equal(footPrint(q,.9).held,1);
 assert.equal(footPrint(q,1.5).held,0);
}
console.log({count,residual,excess});

import {makeRide,ride} from '../ride.js';
import {rideTape} from '../replay.js';
import {locals} from '../lineup.js';
import {setBreak,breaks} from '../breaks.js';
import {setSetup,defaultSetup,presets} from '../conditions.js';
import {explain} from '../cause.js';
import {energy} from '../dynamics.js';
import {fixedStep as dt} from '../clock.js';
const site=setBreak(breaks.find(b=>b.id==='third').index);
const elsa=locals.find(r=>r.name==='Elsa');
const state=s=>[s.position.toArray(),s.velocity.toArray(),s.footDrift?.toArray(),s.soleFore,s.soleLeft,s.sole];
for(const i of [0,2]){
  setSetup({...defaultSetup(site),weather:presets(site)[i].weather},true);
  const s=makeRide(false,elsa),tape=rideTape(16),snapshots=[];
  s.freeFeet=s.inspectPumpWork=true;
  s.soleGrip=.9;
  tape.reset(s);
  let slips=0,shear=0,loss=0;
  for(let j=0;j<15/dt&&!s.end;j++){
    const flag=j===840;
    if(flag)s.flagged=true;
    const power=j>480&&j%90===0;
    tape.record(s,0,power,false,false,false);
    const before=energy(s.position,s.velocity,s);
    ride(s,dt,0,power);
    const r=s.sole;
    assert(r.maxMomentumError<1e-8&&r.maxWorkError<1e-7&&r.excess<1e-9);
    assert(Math.abs(energy(s.position,s.velocity,s)-before-Object.values(s.work).reduce((a,b)=>a+b,0))<1e-7);
    slips+=r.slips;shear+=r.landingShear;loss+=r.slideLoss;
    assert(r.landingShear<=s.soleGrip*r.impactImpulse+1e-9);
    tape.commit(s);
    snapshots.push(state(s));
  }
  assert(loss>0);
  if(!i){
    assert(!s.end&&slips>0&&shear>0&&s.sole.placement.held===2);
    const k=snapshots.findIndex(r=>r[5].slips>0);
    assert(k>0);
    for(const tick of [k,k+1,k+13,1532,741,1240])assert.deepEqual(state(tape.seek(tick).state),snapshots[tick-1]);
  }else{
    assert.equal(s.cause?.kind,'missedDeck');
    assert(!s.cause.placement.held);
    console.log(explain(s));
  }
  console.log({preset:i,end:s.end,elapsed:s.elapsed,slips,shear,loss});
}

// With short equipment in strong wind, a slip can run out of deck while
// the soles are still rising. The coupled step must hand off even though
// it never found a downward plane crossing. No clamping the displacement.
{
 const bay=setBreak(breaks.find(b=>b.id==='crissy').index);
 setSetup({...defaultSetup(bay),gear:'wing',
   design:{mast:60,aspect:5,frontArea:850,tailAngle:1,wing:3.5},
   weather:{...presets(bay)[2].weather,wind:40,waves:4,current:-4}},true);
 const s=makeRide(false,locals.find(r=>r.name==='Uncle Doug'));
 s.freeFeet=s.inspectPumpWork=true;
 s.soleGrip=.9;
 let start,clear=false;
 for(let i=0;i<15/dt&&!s.end;i++){
   const t=i/120;
   start=footPrint(s);
   assert(start.right.margin>=0||start.left.margin>=0);
   ride(s,dt,t>5&&t<8?-.85:t>10&&t<13?.85:0,false,false,t>6&&t<8);
   const end=footPrint(s);
   clear=end.left.margin<0&&end.right.margin<0;
   if(clear)assert.equal(s.cause?.kind,'missedDeck');
 }
 assert(clear&&s.cause.airborne&&!s.cause.landing&&s.footGap>0&&s.footSpeed>0);
 assert(s.footDrift.length()>0&&s.sole.impactImpulse===0&&s.sole.normalImpulse===0);
 assert.equal(s.end,'separated');
 console.log({elapsed:s.elapsed,drift:s.soleLeft,gap:s.footGap,speed:s.footDrift.length(),...explain(s)});
}
