// A standing rider can move the board under the shoulders in free flight.
// Use the game's existing yaw inertia, split in proportion to estimates
// for the outstretched upper body, lower body, and board. No steering
// force, impulse or external yaw moment is added. SI units, radians.
import {mass,boardMass} from './draft.js';
import {inertia} from './dynamics.js';

export function airTurn(s,steer,dt){
  // The hull and both feet must be free of the water but still coupled.
  // The wing, tow line and submerged foil have their own moments.
  const free=(s.kick||s.airTime>.08)&&!s.rawLoad&&!s.foilWet&&!s.wing&&!s.rope;
  const rate=s.twistRate||0,angle=s.airTwist||0;
  if(!free){
    if(angle||rate){
      // Contact couples the yaw rates again. The lean/rail model handles
      // the resulting deck angle. Relax the shoulders over planted feet.
      s.twistRate=0;
      s.airTwist=Math.abs(angle)<1e-5?0:angle*Math.exp(-7*dt);
      if(s.twistEnergy)s.work.twist=-s.twistEnergy;
      s.twistEnergy=0;
    }
    return;
  }
  const drive=s.wantStand&&s.stand&&s.footGap<=0?steer*s.stand:0;
  if(!drive&&!rate)return;
  // Critically damped relative rotation with a finite range of motion.
  // On release, brake the motion where it is. Repeated taps can't spin
  // the deck indefinitely. Strength, reach and radii are game estimates.
  const response=10;
  const target=drive?.98*Math.tanh(2.1*drive):angle;
  const next=rate+dt*(response*response*(target-angle)-2*response*rate);
  const deck=boardMass(s),body=(s.board.kg||mass)-deck;
  const upper=.62*body*.31**2;
  const lower=.38*body*.29**2+deck*s.board.length**2/12;
  const fraction=upper/(lower+upper);
  // s.angular remains the inertia-weighted spin. The lower body gains
  // fraction*d and the upper loses (1-fraction)*d in the same interval.
  const d=dt*next;
  s.turn+=fraction*d;
  s.airTwist=angle+d;
  s.twistRate=Math.abs(next)<1e-7?0:next;
  const energy=.5*inertia(s.board)*fraction*(1-fraction)*s.twistRate**2;
  s.work.twist=energy-(s.twistEnergy||0);
  s.twistEnergy=energy;
}
