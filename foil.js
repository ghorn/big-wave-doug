// The renderer owns Three.js vectors. The native solver works in the
// instantaneous board frame. Copy results before the next solver call.
import {foilFlow} from './conditions.js';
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
// Reference maximum lift area, derived once from the two 360° section
// polars. Also scales leg travel continuously, never a takeoff or fall condition.
const peakLiftArea=(()=>{
  let peak=0;
  for(let i=0;i<=300;i++){
    const a=i*Math.PI/1800;
    peak=Math.max(peak,sections.front.area*polar(sections.front,a).cl+
      sections.tail.area*polar(sections.tail,a-.026).cl);
  }
  return peak;
})();
export function hydro(s,q,b,f,velocity,keel,nose,across,rig){
  const start=begin(),n=f.n,v=velocity.clone();
  const depth=Math.max(0,.85*Math.cos(s.foilBank||0)-keel);
  const air=s.open?foilFlow(q.x,-8*q.a,q.t,s.weather,depth,v):s.foam;
  if(!s.open)v.sub(b.water);
  const forward=v.dot(nose),k=.5*density/(s.board?.kg||mass);
  const slope=Math.asin(Math.min(1,Math.max(-1,nose.y)));
  // Retain pitch relative to the horizon when the water underneath
  // changes angle. The section calculation uses the local water frame.
  const attitude=(s.foilAttitude??slope)-slope;
  wasm.foil_hydro(k,forward,v.dot(across),v.dot(n),q.angular,
    rig.wing.dot(across),s.edge,s.trim,s.stand,keel,b.contact*(1-.56*air),g*n.y,
    rig.wing.dot(n),rig.towForce.dot(n),g,tailShare(s.trim*s.stand)/tailShare(0),a1,a2,attitude,s.foilPitchRate||0,s.ventilation||0,s.trimSolution?.pitchError||0,Math.atan2(across.y,n.y),s.pumpTrim||0);
  const support=Math.max(0,g-rig.wing.y-rig.towForce.y);
  const stall=Math.sqrt(support/(k*peakLiftArea*Math.max(.2,Math.cos(out[6])*n.y+Math.sin(out[6])*across.y)));
  const foil=nose.clone().multiplyScalar(out[0]).addScaledVector(across,out[1]).addScaledVector(n,out[2]);
  const sections={main:polarAt(12),stabilizer:polarAt(16),mast:polarAt(20)};
  end('physics.hydrofoil',start);
  return {foil,foilRelative:v,forward,stall,slope,accel:out[25],airRate:out[26],center:out[3],foilWet:out[4],fin:out[5],lift:out[2],bank:out[6],pitch:out[7],
    aoa:sections.main.alpha,foilDepth:out[8],foilMoment:out[9],roll:out[10],pitchMoment:out[11],sections,leeway:out[24]};
}
export function equilibrium(e,n,force,gravity,s,dt){
  const f=force.clone().sub(gravity);
  wasm.foil_balance(f.dot(n),e.pitchMoment,e.roll,balanceHeight,f.dot(e.nose),f.dot(e.across));
  const rollError=out[2],pitchError=out[3];
  // Balance the impulse over a stance response time. Taking a ratio of
  // instantaneous moments to near-zero normal force on each unloaded
  // crest used to demand a full body shift before the load returned.
  // The residual torques above are still instantaneous for integration.
  const blend=1-Math.exp(-dt/.19);
  const avg=(name,x)=>s?(s[name]=(s[name]??x)*(1-blend)+blend*x):x;
  wasm.foil_balance(avg('legSupport',f.dot(n)),avg('legPitch',e.pitchMoment),
    avg('legRoll',e.roll),balanceHeight,avg('legFore',f.dot(e.nose)),avg('legSide',f.dot(e.across)));
  const [fore,lateral]=out;
  const axis=n.clone().multiplyScalar(balanceHeight).addScaledVector(e.nose,fore).addScaledVector(e.across,lateral);
  return {axis:axis.normalize(),fore,lateral,rollError,pitchError};
}
