import {simulationHz} from './clock.js';
// Voluntary separation only. Continue to give an accidental wipeout the
// incoming rider and board velocity without any extra launch energy.
import {Vector3} from './vendor/three.module.min.js';
import {smooth} from './shape.js';
import {g} from './draft.js';

export const holdTicks=Math.round(.4*simulationHz);

export function bail(s){
  if(s.end||s.float||s.body||s.bodyboard)return;
  const feet=smooth((s.stand-.25)/.65);
  // An airborne board can recoil but supplies no water reaction. Use
  // filtered support to avoid giving a brief impact a giant spring.
  const supported=!s.kick&&s.rawLoad>0;
  const support=supported?smooth(s.load/g):0;
  const action=feet<.5?'push':supported?'jump':'kick';
  s.cause=Object.freeze({kind:'bail',action,t:s.elapsed,feet,support});
  // This is a voluntary exit from a clear deck or free flight. A
  // swallowed board or a failed hold during a wipeout cannot score.
  if(s.cross&&s.completedAt&&!s.win&&!s.covered&&!s.sheet&&
    (s.outside||s.kick||action==='jump'&&s.freeboard>0)){
    s.win={kind:'bail',t:s.elapsed};
  }
  s.end='bail';
}

// Local tangent forecast for posture only. The nearest surface normal
// stops being predictive several metres above a moving, pitching crest.
// Blend toward gravity up for longer falls. Distances in metres.
export function approach(doll,water,out){
  const h=Math.max(0,-(water?.depth??-doll.center.y));
  const near=1/(1+(h/(1.7*doll.scale))**2);
  out.set(0,1,0);
  if(water)out.lerp(water.normal,near).normalize();
  return h;
}
export function flightTime(rise,h,normal){
  const gravity=g*Math.max(.15,normal.y);
  return (rise+Math.sqrt(rise*rise+2*gravity*h))/gravity;
}
// Resolve the push in the actual deck frame. Only the normal push
// entrains water. In air the two impulses are equal and opposite.
// Pressure samples, grip, reach and effort are model assumptions.
export function separate(cause,doll,board,stance,reach=0,water=null){
  const {feet,support}=cause;
  const deck=(x,y,z)=>new Vector3(x,y,z).applyQuaternion(board.rotation);
  const normal=deck(0,1,0);
  const side=stance<0?-1:1;
  const away=deck(.28+.72*feet,0,side*(1-.68*feet)).normalize();
  const waterMass=125*support;
  const effective=board.mass+waterMass;
  // Tuned work budgets in joules, from a small hand shove to a
  // two-legged spring. The lighter deck takes most of a free kick.
  const ratio=board.mass<2?doll.mass/75.1:1;
  const work=(8+feet*(20+205*support))*ratio;
  const push=Math.sqrt(2*work/(1/doll.mass+1/effective));
  const sweep=(10+feet*(10-5*support))*ratio;
  const impulse=normal.clone().multiplyScalar(push).addScaledVector(away,-sweep);
  // Feet push slightly aft of center, hands forward. Use the same
  // point for both bodies to conserve angular momentum on a free kick.
  const contact=board.position.clone().add(board.float?deck(.06,.08,.37*side):deck(
    .29*(1-feet)-feet*(.08+.23*(1-support)),.035,.016*side));
  if(feet>.5){
    // Select a takeoff pressure between the ankles. On a banked board
    // pushing purely along its normal can roll an upright rider sideways.
    // Seek the angular impulse to point down the approach path. The kick
    // is limited by purchase, limb reach and the translation work budget.
    const heading=deck(1,0,0),v=doll.velocity.clone();
    if(water)v.sub(water.velocity);
    const local=new Vector3(),h=approach(doll,water,local);
    const rise=v.dot(local)+push/doll.mass*normal.dot(local);
    const t=flightTime(rise,h,local);
    const to=v.addScaledVector(normal,push/doll.mass);
    to.y-=g*t;
    const up=doll.skull.p.clone().sub(doll.hip.p).normalize();
    // Straight diver's estimated transverse radius of gyration.
    const I=doll.mass*(.52+.035*reach)**2*doll.scale**2;
    const wanted=up.clone().cross(to).normalize().multiplyScalar(
      I*Math.min(3.2,up.angleTo(to)/Math.max(.25,t)));
    const r=new Vector3(),L=new Vector3();
    for(const a of doll.particles)L.addScaledVector(r.subVectors(a.p,doll.center).cross(a.v),a.mass);
    // Do not spend the push trying to stop spin about the diver's spine.
    wanted.sub(L).addScaledVector(up,L.dot(up));
    // A tumbling rider cannot deliberately arrest the incoming spin.
    const authority=(.84+.16*reach)/(1+(board.omega.lengthSq()*1.7*doll.scale/g)**2);
    const baseJ=impulse.clone(),baseAt=contact.clone();
    const ankles=doll.chains.filter(c=>c.leg).map(c=>heading.dot(c.end.p)-heading.dot(board.position));
    const arm=heading.clone(),j=new Vector3(),tan=new Vector3(),at=new Vector3();
    const budget=work+.5*sweep*sweep*(1/doll.mass+1/board.mass);
    let best=Infinity;
    for(let i=0;i<=10;i++){
      const x=ankles[0]+(ankles[1]-ankles[0])*i/10;
      at.copy(board.position).addScaledVector(heading,x).addScaledVector(normal,.035);
      arm.subVectors(at,doll.center);
      // r × J = ΔL (only the component perpendicular to r is feasible).
      // Add compression along the leg. Sample from light to full extension.
      const d2=Math.max(.01,arm.lengthSq());
      for(let k=1;k<=5;k++){
        j.crossVectors(wanted,arm).divideScalar(d2).addScaledVector(arm,-push*k/(5*Math.sqrt(d2)));
        const n=j.dot(normal);
        if(n<=0)continue;
        tan.copy(j).addScaledVector(normal,-n).clampLength(0,n*.95);
        j.copy(tan).addScaledVector(normal,n);
        const energy=.5*(j.lengthSq()/doll.mass+n*n/effective+tan.lengthSq()/board.mass);
        if(energy>budget)j.multiplyScalar(Math.sqrt(budget/energy));
        const cost=r.crossVectors(arm,j).sub(wanted).lengthSq()+.025*(push-j.dot(normal))**2;
        if(cost<best){best=cost;impulse.copy(j);contact.copy(at)}
      }
    }
    impulse.lerp(baseJ,1-authority);
    contact.lerp(baseAt,1-authority);
  }
  const reaction=normal.clone().multiplyScalar(-impulse.dot(normal)*waterMass/effective);
  const recoil=impulse.clone().negate().sub(reaction);
  doll.impulseAt(impulse,contact);
  board.impulseAt(recoil,contact);
  return {rider:impulse.toArray(),board:recoil.toArray(),water:reaction.toArray(),
    at:contact.toArray(),riderMass:doll.mass,boardMass:board.mass};
}
