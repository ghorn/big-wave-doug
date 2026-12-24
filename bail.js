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

// Resolve the push in the actual deck frame, including the leveled
// board in flight. The normal push accelerates some entrained water
// as well as the board. In air the two impulses are equal and opposite.
export function separate(cause,doll,board,stance,reach=0){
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
  const reaction=normal.clone().multiplyScalar(-push*waterMass/effective);
  const recoil=impulse.clone().negate().sub(reaction);
  // Feet push slightly aft of center, hands forward. Use the same
  // point for both bodies to conserve angular momentum on a free kick.
  const contact=board.position.clone().add(board.float?deck(.06,.08,.37*side):deck(
    .29*(1-feet)-feet*(.08+.23*(1-support)),.035,.016*side));
  // A coordinated standing dive pushes more through the trailing
  // foot. Move pressure between the real ankle stations, never add
  // torque in free flight. The same lever acts on sea and board.
  if(feet*support*reach>0){
    const nose=deck(1,0,0);
    const ankles=doll.chains.filter(c=>c.leg).map(c=>nose.dot(c.end.p)-nose.dot(board.position));
    const heel=Math.min(...ankles),toe=Math.max(...ankles);
    const bias=(.75*heel+.25*toe)-(nose.dot(contact)-nose.dot(board.position));
    contact.addScaledVector(nose,bias*feet*support*reach);
  }
  doll.impulseAt(impulse,contact);
  board.impulseAt(recoil,contact);
  return {rider:impulse.toArray(),board:recoil.toArray(),water:reaction.toArray(),
    at:contact.toArray(),riderMass:doll.mass,boardMass:board.mass};
}
