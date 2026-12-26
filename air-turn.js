// A standing rider can move the board under the shoulders in free flight.
// Use the game's existing yaw inertia, split in proportion to estimates
// for the outstretched upper body, lower body, and board. No steering
// force, impulse or external yaw moment is added. SI units, radians.
import {g,mass,boardMass} from './draft.js';
import {inertia} from './dynamics.js';

// Fractions of the common yaw inertia. Keep the original standing rider
// estimate, splitting off both arms (10% of rider mass). The arm swing
// couples at approximately r_hip * r_shoulder for rotation at the shoulder.
// Fixed effective radii in metres, not measured inertias or full-body IK.
export function yawShares(s){
  const deck=boardMass(s),body=(s.board.kg||mass)-deck;
  const upper=.62*body*.31**2;
  const lower=.38*body*.29**2+deck*s.board.length**2/12;
  const arms=.10*body*.47*.35;
  const total=lower+upper;
  return {deck:lower/total,chest:(upper-arms)/total,arms:arms/total};
}

export function airTurn(s,steer,dt){
  // The hull and both feet must be free of the water but still coupled.
  // The wing, tow line and submerged foil have their own moments.
  const free=(s.kick||s.airTime>.08)&&!s.rawLoad&&!s.foilWet&&!s.wing&&!s.rope
    &&!s.body&&!s.bodyboard&&!s.float;
  const rate=s.twistRate||0,angle=s.airTwist||0;
  const sweep=s.armSweep||0,speed=s.armSweepRate||0;
  if(!free){
    if(angle||rate||sweep||speed){
      // Contact couples the yaw rates again. The lean/rail model handles
      // the resulting deck angle. Relax the shoulders over planted feet.
      s.twistRate=s.armSweepRate=0;
      s.armSweep=Math.abs(sweep)<1e-5?0:sweep*Math.exp(-7*dt);
      s.airTwist=Math.abs(angle)<1e-5?0:angle*Math.exp(-7*dt);
      if(s.twistEnergy)s.work.twist=-s.twistEnergy;
      s.twistEnergy=0;
    }
    return;
  }
  const drive=s.wantStand&&s.stand&&s.footGap<=0?steer*s.stand:0;
  if(!drive&&!rate&&!speed&&Math.abs(sweep)<1e-7)return;
  const {deck,chest,arms}=yawShares(s);
  // The hands lead, then settle as the torso follows. Under sustained
  // input the total counter-rotation still has the old reach. On release
  // arrest the waist and bring the arms back, giving some yaw back too.
  const demand=Math.tanh(2.1*drive);
  const reach=.74*demand;
  const target=drive ? .98*demand-arms/(arms+chest)*reach : angle;
  const next=rate+dt*(100*(target-angle)-20*rate);
  const swing=speed+dt*(169*(reach-sweep)-17*speed);
  s.twistRate=Math.abs(next)<1e-7?0:next;
  s.armSweepRate=Math.abs(swing)<1e-7?0:swing;
  s.airTwist=angle+dt*s.twistRate;
  s.armSweep=sweep+dt*s.armSweepRate;
  // s.angular is the common spin. Solve for the three internal rates
  // with exactly zero net angular momentum about that moving frame.
  const boardYaw=(chest+arms)*s.twistRate+arms*s.armSweepRate;
  const chestYaw=boardYaw-s.twistRate;
  const armYaw=chestYaw-s.armSweepRate;
  s.turn+=boardYaw*dt;
  const energy=.5*inertia(s.board)*(deck*boardYaw**2+chest*chestYaw**2+arms*armYaw**2);
  s.work.twist=energy-(s.twistEnergy||0);
  s.twistEnergy=energy;
}

// In the optional Twist trial, the feet can transmit a yaw couple while
// loaded. Internal motion changes the rotation seen by the hull and fins.
// Keep the common angular momentum separate from those relative rates.
export function startWindup(s,dt){
  const stance=s.surfStance;
  if(!stance?.twist||s.kick||s.gap||s.footGap||s.driver||s.rope||
    !s.wantStand||s.stand<.9||!(s.deckG>0)||s.gear!=='surf')return null;
  const {deck,chest,arms}=yawShares(s);
  const upper=chest+arms,J=inertia(s.board);
  const angle=s.airTwist||0,rate=s.twistRate||0;
  // Upper body turns toward the rear thumb. Wind up in advance, then
  // unwind into the carve. Holding a posture cannot sustain a yaw rate.
  const target=-.68*stance.rearRail*s.handedness;
  // Equal opposite shear forces at the planted soles, 85 cm apart.
  // Assume mu=.6 and share lateral demand in proportion to foot load.
  // The fractional shares are a pressure request, not measured forces.
  const load=g*s.deckG;
  const spare=Math.sqrt(Math.max(0,(.60*load)**2-(s.side||0)**2));
  const limit=.85*Math.min(stance.front,stance.rear)*spare;
  const d=limit/(J*deck*upper);
  // Shear limits the active windup. Internal damping between torso and
  // hips persists when there is no grip left to drive harder. Clipping
  // the damping too would let a loaded rail spin the waist indefinitely.
  const a=Math.max(-d,Math.min(d,100*(target-angle)))-20*rate;
  const next=rate+a*dt;
  // Midpoint velocity of the deck relative to the shared spin. Use it
  // inside the contact solve, so the fins can oppose the rotation too.
  const relative=upper*(rate+next)*.5;
  s.twistRate=next;
  s.airTwist=angle+relative*dt/upper;
  s.armSweep=s.armSweepRate=0;
  s.waistYaw=relative;
  const shared=s.angular;
  s.angular+=relative;
  return {shared,relative,energy:.5*J*deck*upper*next*next};
}
export function endWindup(s,w){
  // The applied impulse is already in s.angular. Undo only the internal
  // velocity offset. The rider also works against the external torque
  // through the relative angle. Account for that work once.
  s.angular-=w.relative;
  s.work.twist=w.energy-(s.twistEnergy||0)-inertia(s.board)*(s.angular-w.shared)*w.relative;
  s.twistEnergy=w.energy;
}
