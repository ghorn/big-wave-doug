// The renderer owns Three.js vectors. The native solver works in the
// instantaneous board frame. Copy results before the next solver call.
import {foilFlow,seaHeight} from './conditions.js';
import {geometry,sheetVelocity,sampleWater} from './dynamics.js';
import {rearPoint} from './rear.js';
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
  const start=begin(),n=f.n,bank=s.foilBank||0;
  const slope=Math.asin(Math.min(1,Math.max(-1,nose.y)));
  // Retain pitch relative to the horizon when the water underneath
  // changes angle. The section calculation uses the local water frame.
  const attitude=(s.foilAttitude??slope)-slope;
  const shift=-.1*s.trim*s.stand,cos=Math.cos(bank),sin=Math.sin(bank);
  const depth=.85*cos-keel;
  // For the location probe only, use the last solved bank and the
  // center of the wetted mast. Loads and rotational velocity use this
  // step's bank and iterate to the mast pressure center in Rust.
  function station(relative,x,arm){
    if(!f.X||!f.p){ // synthetic uniform tank
      relative.sub(b.water);
      return b.contact*(1-.56*s.foam);
    }
    const offset=nose.clone().multiplyScalar(x).addScaledVector(across,-arm*sin);
    if(s.open){
      const p=offset.add(f.p).addScaledVector(n,keel-arm*cos+x*Math.sin(attitude));
      const h=Math.max(0,seaHeight(p.x,p.z,q.t,s.weather)-p.y);
      return b.contact*(1-.56*foilFlow(p.x,p.z,q.t,s.weather,h,relative));
    }
    // Surf has a parametrized, possibly overturning sheet. Follow its
    // local chart for each foil, including current and bore motion.
    // Treat the short water column as vertically mixed. No deep-water
    // exponential decay across a detached lip or foamy roller.
    const dx=offset.dot(f.line)/f.X.dot(f.line);
    const da=(offset.dot(f.up)-dx*f.X.dot(f.up))/f.A.length();
    const u={x:q.x+dx,a:q.a+da,t:q.t};
    const point=s.backside?rearPoint:undefined;
    const patch=geometry(u,point);
    const flow=sampleWater(s,u,{...patch,T:sheetVelocity(u,point)});
    relative.sub(flow.water);
    return flow.contact*(1-.56*s.foam);
  }
  const v=velocity.clone(),tail=velocity.clone(),mast=velocity.clone();
  const wet=station(v,shift+.02,.85);
  const aftWet=station(tail,shift-.755,.85);
  const mastWet=station(mast,shift-.299,.85-.5*Math.max(0,Math.min(.85,depth/cos)));
  tail.sub(v);mast.sub(v);
  const forward=v.dot(nose),k=.5*density/(s.board?.kg||mass);
  wasm.foil_hydro(k,forward,v.dot(across),v.dot(n),q.angular,
    rig.wing.dot(across),s.edge,s.trim,s.stand,keel,wet,g*n.y,
    rig.wing.dot(n),rig.towForce.dot(n),g,tailShare(s.trim*s.stand)/tailShare(0),a1,a2,attitude,s.foilPitchRate||0,s.ventilation||0,s.trimSolution?.pitchError||0,Math.atan2(across.y,n.y),s.pumpTrim||0,
    tail.dot(nose),tail.dot(across),tail.dot(n),aftWet,
    mast.dot(nose),mast.dot(across),mast.dot(n),mastWet);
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
