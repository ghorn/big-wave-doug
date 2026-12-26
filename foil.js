// The renderer owns Three.js vectors. The native solver works in the
// instantaneous board frame. Copy results before the next solver call.
import {spectrum,foilFlow,seaHeight} from './conditions.js';
import {geometry,sheetVelocity,sampleWater} from './dynamics.js';
import {rearPoint} from './rear.js';
import {density,g,mass,balanceHeight,tailShare} from './draft.js';
import {wasm,begin,end} from './native.js';
import {readPitchBudget,readWaterBudget} from './foil-budget.js';
import {openFoilTipDepth} from './foil-tip.js';
import {designValue,stockDesign} from './design.js';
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
// Reference lift slopes drive the inverse-lift attitude request. The
// maximum supported lift sets the displayed stall speed and leg authority.
function liftProfile(front,setting){
  const a1=front.area*polar(front,.1-front.camber).cl*10;
  const a2=sections.tail.area*polar(sections.tail,.1).cl*10;
  let peak=0;
  for(let i=0;i<=300;i++){
    const a=i*Math.PI/1800;
    peak=Math.max(peak,front.area*polar(front,a).cl+
      sections.tail.area*polar(sections.tail,a-setting).cl);
  }
  return {a1,a2,peak};
}
function clearSolver(front,mast,setting){
  /** @type {typeof wasm.foil_hydro} */
  const solve=(...args)=>wasm.foil_hydro_clear_span(...args,front.area,front.span,front.chord,mast,setting);
  return solve;
}
const stock={...liftProfile(sections.front,.026),mast:.85,span:sections.front.span,solve:wasm.foil_hydro,
  clear:clearSolver(sections.front,.85,.026)};
// Design objects are immutable. Share the prepared polar and geometry
// between the committed rider, forecasts and replay checkpoints.
const profiles=new WeakMap();
function customProfile(design){
  let profile=profiles.get(design);
  if(profile)return profile;
  const frontArea=designValue(design,'frontArea'),aspect=designValue(design,'aspect');
  const tailAngle=designValue(design,'tailAngle'),mast=designValue(design,'mast')/100;
  const stockFront=frontArea===stockDesign.frontArea&&aspect===stockDesign.aspect;
  if(stockFront&&tailAngle===stockDesign.tailAngle&&mast===stock.mast){
    profiles.set(design,stock);
    return stock;
  }
  const area=frontArea/10000,span=Math.sqrt(area*aspect);
  const front=stockFront?sections.front:{...sections.front,area,span,
    chord:sections.front.chord*((area/span)/(sections.front.area/sections.front.span))};
  const setting=tailAngle===stockDesign.tailAngle ? .026 : -tailAngle*Math.PI/180;
  /** @type {typeof wasm.foil_hydro} */
  const solve=(...args)=>wasm.foil_hydro_custom(...args,front.area,front.span,front.chord,mast,setting);
  profile={...liftProfile(front,setting),mast,span:front.span,solve,clear:clearSolver(front,mast,setting)};
  profiles.set(design,profile);
  return profile;
}
// The pitch servo lags by 18/115 s at low frequencies. The assisted
// heave controller has 16/s² stiffness, giving a 1/4 s response scale.
// Estimate how much sea height can depart from the current tangent
// over their combined lag at the board's *encounter* frequencies.
// For a cos(k·x - wt + phase), the remainder has coefficients cos(u)-1
// and sin(u)-u. Assume independent incident phases. Bound harmonics
// have no independent offshore amplitude. Two RMS is a provisional
// rider margin, not a confidence guarantee or a local depth sample.
export function coverMargin(terms,velocity){
  const horizon=18/115+1/4;
  let variance=0;
  for(const term of terms){
    if(!term.a)continue;
    const u=(term.w-term.kx*velocity.x-term.kz*velocity.z)*horizon;
    const even=Math.cos(u)-1,odd=Math.sin(u)-u;
    variance+=.5*term.a*term.a*(even*even+odd*odd);
  }
  return 2*Math.sqrt(variance);
}

export function hydro(s,q,b,f,velocity,keel,nose,across,rig,resolveWing=undefined){
  const start=begin(),n=f.n,bank=s.foilBank||0;
  const design=s.board?.design;
  const profile=design&&typeof design==='object'?customProfile(design):stock;
  const {mast:mastHeight,a1,a2,peak,span}=profile;
  const solve=s.open&&s.clearSpan===true?profile.clear:profile.solve;
  const slope=Math.asin(Math.min(1,Math.max(-1,nose.y)));
  // Retain pitch relative to the horizon when the water underneath
  // changes angle. The section calculation uses the local water frame.
  const attitude=(q.foilAttitude??s.foilAttitude??slope)-slope;
  const pitchRate=q.foilPitchRate??s.foilPitchRate??0;
  const shift=-.1*s.trim*s.stand,cos=Math.cos(bank),sin=Math.sin(bank);
  const mastX=shift-.299,depth=mastHeight*cos-keel-mastX*Math.sin(attitude);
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
  const wet=station(v,shift+.02,mastHeight);
  const aftWet=station(tail,shift-.755,mastHeight);
  const mastWet=station(mast,mastX,mastHeight-.5*Math.max(0,Math.min(mastHeight,depth/cos)));
  tail.sub(v);mast.sub(v);
  const forward=v.dot(nose),k=.5*density/(s.board?.kg||mass);
  const inspect=s.inspectFluidBudget&&!s.forecast;
  const pitchProbe=s.inspectPumpWork&&!s.forecast;
  const inspectNative=inspect||pitchProbe;
  const air=q.foilAir??(s.ventilation||0);
  const reserve=s.highFoil&&s.open&&q.weather?coverMargin(spectrum(q.weather),velocity):Infinity;
  const evaluate=(centerOnly=false)=>solve(k,forward,v.dot(across),v.dot(n),q.angular,
    rig.wing.dot(across),s.edge,s.trim,s.stand,keel,wet,g*n.y,
    rig.wing.dot(n),rig.towForce.dot(n),g,tailShare(s.trim*s.stand)/tailShare(0),a1,a2,attitude,pitchRate,air,s.trimSolution?.pitchError||0,Math.atan2(across.y,n.y),s.pumpTrim||0,
    tail.dot(nose),tail.dot(across),tail.dot(n),aftWet,
    mast.dot(nose),mast.dot(across),mast.dot(n),mastWet,centerOnly,reserve);
  // Resolve the old control-model pressure arms from its center-flow
  // load before applying yaw transport. Both passes share the same water.
  if(resolveWing){
    evaluate(true);
    resolveWing(out[3],forward);
  }
  if(inspectNative)wasm.foil_budget_enable(true);
  evaluate();
  if(inspectNative)wasm.foil_budget_enable(false);
  const support=Math.max(0,g-rig.wing.y-rig.towForce.y);
  const stall=Math.sqrt(support/(k*peak*Math.max(.2,Math.cos(out[6])*n.y+Math.sin(out[6])*across.y)));
  const foil=nose.clone().multiplyScalar(out[0]).addScaledVector(across,out[1]).addScaledVector(n,out[2]);
  const sections={main:polarAt(12),stabilizer:polarAt(16),mast:polarAt(20)};
  // The current bank and chord depth come from this solve, rather than
  // the previous bank used to seed the center-flow station locations.
  let airRate=out[26],frontCover;
  if(s.open&&q.weather&&f.p&&out[27]>0){
    frontCover=openFoilTipDepth(f,nose,across,q.t,s.weather,out[6],shift+.02,out[8],span,mastHeight);
    airRate=wasm.foil_air_rate(frontCover,out[27],air);
  }
  end('physics.hydrofoil',start);
  const foilAir={
    tip:frontCover??(out[8]-.5*span*Math.abs(Math.sin(out[6]))),forward:out[27]
  };
  return {foilAir,...s.inspectClearance&&!s.forecast&&{frontCover},...pitchProbe&&{pitchBudget:{...readPitchBudget(),sampledRate:pitchRate}},...inspect&&{waterBudget:readWaterBudget(velocity,nose,across,n,out[6],
    q.angular,pitchRate)},foil,foilRelative:v,forward,stall,slope,accel:out[25],airRate,center:out[3],foilWet:out[4],fin:out[5],lift:out[2],bank:out[6],pitch:out[7],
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
