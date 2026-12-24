// The renderer owns Three.js vectors. The native solver works in the
// instantaneous board frame. Copy results before the next solver call.
import {density,g,mass,balanceHeight,tailShare} from './draft.js';
import {wasm,begin,end} from './native.js';
const out=new Float64Array(wasm.memory.buffer,wasm.foil_ptr(),32);
function shape(index){
  wasm.foil_shape(index);
  const [area,span,chord,camber,cd0,cm,stall]=out;
  return {area,span,chord,camber,cd0,cm,stall};
}
export const sections={front:shape(0),tail:shape(1),mast:shape(2)};
const polarAt=i=>({alpha:out[i],cl:out[i+1],cd:out[i+2],cm:out[i+3]});
export function polar(section,angle,aspect=section.span**2/section.area){
  wasm.foil_polar(section.camber,section.cd0,section.cm,section.stall,angle,aspect);
  return polarAt(0);
}
const a1=sections.front.area*polar(sections.front,.1-sections.front.camber).cl*10;
const a2=sections.tail.area*polar(sections.tail,.1).cl*10;
export function hydro(s,q,b,f,velocity,keel,nose,across,rig){
  const start=begin(),n=f.n,v=velocity.clone().sub(b.water);
  wasm.foil_hydro(.5*density/(s.board?.kg||mass),v.dot(nose),v.dot(across),v.dot(n),q.angular,
    rig.wing.dot(across),s.edge,s.trim,s.stand,keel,b.contact*(1-.56*s.foam),g*n.y,
    rig.wing.dot(n),rig.towForce.dot(n),g,tailShare(s.trim*s.stand)/tailShare(0),a1,a2);
  const foil=nose.clone().multiplyScalar(out[0]).addScaledVector(across,out[1]).addScaledVector(n,out[2]);
  const sections={main:polarAt(12),stabilizer:polarAt(16),mast:polarAt(20)};
  end('physics.hydrofoil',start);
  return {foil,center:out[3],foilWet:out[4],fin:out[5],lift:out[2],bank:out[6],pitch:out[7],
    aoa:sections.main.alpha,foilDepth:out[8],foilMoment:out[9],roll:out[10],pitchMoment:out[11],sections,leeway:out[24]};
}
export function equilibrium(e,n,force,gravity){
  const f=force.clone().sub(gravity);
  wasm.foil_balance(f.dot(n),e.pitchMoment,e.roll,balanceHeight,f.dot(e.nose),f.dot(e.across));
  const [fore,lateral,rollError,pitchError]=out;
  const axis=n.clone().multiplyScalar(balanceHeight).addScaledVector(e.nose,fore).addScaledVector(e.across,lateral);
  return {axis:axis.normalize(),fore,lateral,rollError,pitchError};
}
