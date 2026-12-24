// Small normal excursion about the moving contact surface, in SI units.
// Positive draft is keel depth. Forces are per combined board + rider mass.
import {waterline} from './hull.js';
import {wasm} from './native.js';
// One scratch view shared by the force and midpoint calls. Each result is
// consumed before sampling another point, including in steering forecasts.
export const physics=new Float64Array(wasm.memory.buffer,wasm.physics_ptr(),80);
export const boardMass=s=>s.float?3:s.bodyboard?1.5:6.8;
export const riderMode=s=>s.body?1:s.bodyboard?2:s.float?3:0;
const {max,abs,sqrt}=Math;
export const mass=88,density=1025,g=9.81,balanceHeight=.76,rollInertia=.58;
// Effective fraction of pressure on the rear foot for a given trim.
// Both the rail and the foil use the same assumed weight transfer.
export const tailShare=trim=>.58-.14*trim;

export function supportAt(s,depth,load,lift,waterG,contact){
  const line=waterline(s.board,depth);
  wasm.physics_pressure(riderMode(s),s.board.kg||mass,s.foam,s.stand,depth,
    line.deck,line.volume,line.patch,line.moment,waterG,contact,load,lift.capacity,lift.required);
  return {line,buoyancy:physics[39],planing:physics[40],righting:physics[41]};
}

function record(s,b){
  s.buoyancy=b.buoyancy;s.planing=b.planing;
  s.displacement=b.line.volume;s.freeboard=b.line.deck-s.sink;
}

// Initialize a new rider or a test fixture at its loaded waterline.
export function trim(s,load,lift,waterG=1,contact=1){
  let lo=0,hi=.9;
  for(let i=0;i<20;i++){
    s.sink=(lo+hi)/2;
    const b=supportAt(s,s.sink,load,lift,waterG,contact);
    if(b.buoyancy+b.planing<load)lo=s.sink;
    else hi=s.sink;
  }
  s.sinkRate=0;
  record(s,supportAt(s,s.sink,load,lift,waterG,contact));
}

export function settle(s,dt,waterG,contact){
  const prev=supportAt(s,s.sink,s.load,s,waterG,contact);
  const support=prev.buoyancy+prev.planing;
  // Approximate critical damping from the secant stiffness of the
  // wetted hull. Treat damping implicitly at the fast end of the range.
  const damping=2*sqrt(support/max(.001,s.sink))+6*abs(s.sinkRate);
  s.sinkRate=(s.sinkRate+dt*(s.load-support))/(1+dt*damping);
  s.sink=max(0,s.sink+dt*s.sinkRate);
  if(!s.sink)s.sinkRate=0;
  const b=supportAt(s,s.sink,s.load,s,waterG,contact);
  record(s,b);

  balanceRoll(s,dt,b);
}
// Transfer from hands to feet peaks midway through the pop-up.
// The same motion is harder to steady in displacement than on plane.
export function weightTransfer(s){
  return s.stage==='drop'?4*s.stand*(1-s.stand):0;
}
export function balanceRoll(s,dt,b){
  // Small-angle balance error envelope about the intended lean. Idealized
  // roll stiffness from the waterplane, plus assumed active righting from
  // planing and the rider. Weak support lets small disturbances grow.
  if(!s.stand||s.stage==='down')return;
  wasm.physics_roll(dt,s.rollRate,s.rollError,s.reserve||0,s.freeboard,b.righting,
    weightTransfer(s),s.load,b.planing,s.wet,s.slip||0,s.foam,s.sheet||0,s.plane,
    s.foilLift||0,s.side,b.line.radius,balanceHeight,rollInertia);
  s.rollRate=physics[67];s.rollError=physics[68];s.stability=physics[69];
}
