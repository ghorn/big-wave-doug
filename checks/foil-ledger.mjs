// Extra moving-mass ledger. Run with one native substep per outer tick
// so ordinary trapezoidal products exactly include the translational work.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {setSetup} from '../conditions.js';
import {energy} from '../dynamics.js';
import {boardMass,g,mass} from '../draft.js';
import {releaseTow} from '../equipment.js';

setBreak(breaks.find(s=>s.id==='crissy').index);
function run(hz,pattern){
  setSetup({gear:'foil',launch:'tow',weather:{wind:0,waves:0,current:0,angle:0,period:6}},true);
  const s=makeRide(false,locals.find(l=>l.name==='Elsa'));
  releaseTow(s);
  const dt=1/hz,mu=1-boardMass(s)/(s.board.kg||mass),speed=5;
  s.turn=Math.PI/2;s.velocity.set(0,0,-speed);
  s.position.y=s.keel=.4;s.sink=0;
  s.foilPitch=s.foilAttitude=.18*16/(speed*speed)-.035;
  const inertia=.68;
  const energyTotal=()=>energy(s.position,s.velocity,s)+mu*((s.legRate||0)*s.velocity.y+
   .5*(s.legRate||0)**2+g*(s.legExtension||0))+.5*inertia*(s.foilPitchRate||0)**2;
  const before=energyTotal();
  let actuator=0,positive=0,external=0,assist=0,unloaded=0,residual=0;
  for(let i=0;i<3*hz;i++){
    const k=i%(hz*.75);
    const v=s.velocity.y,r=s.legRate||0,p=s.foilPitchRate||0;
    const active=pattern==='cycle'&&i<2.25*hz;
    ride(s,dt,0,active&&k===0||i===0&&pattern==='one',false,active&&k===.375*hz);
    assert(!s.end);
    // Legs supply force to the moving rider, equal and opposite on
    // the board. Only the extension velocity counts as relative work.
    const work=mu*((s.velocity.y-v)+(s.legRate-r)+g*dt)*.5*(s.legRate+r);
    actuator+=work; positive+=Math.max(0,work);
    // If the skeleton continues its stroke off the deck the game omits
    // reaction. Account for that defect explicitly, never as fluid thrust.
    unloaded+=mu*(s.legRate-r)*.5*(v+s.velocity.y)+(s.work.legs||0);
    const arc=dt*.5*(p+s.foilPitchRate);
    const pitch=s.pitchMoment*arc;
    assist+=inertia*(s.foilPitchRate-p)*.5*(p+s.foilPitchRate)-pitch;
    external+=pitch+Object.entries(s.work).reduce((sum,[k,x])=>sum+(k==='legs'?0:x),0);
    residual=Math.max(residual,Math.abs(energyTotal()-before-actuator-assist-external-unloaded));
  }
  const delta=energyTotal()-before;
  console.log({hz,pattern,delta,positive,actuator,assist,external,unloaded,residual});
  assert(residual<1e-7);
  if(pattern==='coast')assert(delta<0);
}
for(const hz of [360,720]) for(const p of ['coast','one','cycle'])run(hz,p);
