import {readAirBudget} from './foil-budget.js';
import {clamp} from './math.js';
// Mounted items are extra forces on the same board, in world coordinates.
// All accelerations are per combined mass. Torque uses the yaw axis at
// the contact patch. Pitch control is an approximation of a rider trimming
// incidence. There is no independent foil-height or heading integrator.
import {Vector3} from './vendor/three.module.min.js';
import {wasm} from './native.js';
import {bladeMotion,spanLoad} from './wing-blades.js';
import {gripTravel} from './wing-grip.js';
import {hydro} from './foil.js';
import {mass,boardMass} from './draft.js';
import {smooth,section,runAt,flatWater} from './shape.js';
import {waveSpeed} from './breaks.js';
import {swell} from './swell.js';
import {knot,seaHeight} from './conditions.js';
import {localAir} from './local-wind.js';
import {designValue,stockDesign} from './design.js';
const {cos,sin,abs,max,exp,PI,hypot,atan2}=Math;
const V=(...a)=>new Vector3(...a);

// Keep hands, feet and canopy authority on one simulation clock. Use
// horizontal crossflow here so a pitching deck cannot initiate a tack.
function transfer(s,dt){
  const a=s.apparentVector,cross=-a.x*sin(s.turn)-a.z*cos(s.turn);
  const active=s.stand>.45&&!s.driver;
  const settled=s.stand>.98&&abs(s.edge)<.29&&abs(s.angular)<.48&&!s.kick&&!s.footGap;
  const trueAir=s.trueAir;
  const course=trueAir?s.turn+atan2(trueAir.z,trueAir.x):s.turn+s.weather.angle*PI/180;
  const speed=trueAir?trueAir.length():s.weather.wind*knot;
  wasm.foil_transfer(dt,course,speed,cross,
    active,s.flagged&&!s.driver,s.wingSide,s.changeTime,s.wingTravel,s.flagFraction,
    s.footSide,s.footTarget,s.footWait,settled,s.gripPower);
  s.wingSide=loadBuffer[0];s.changeTime=loadBuffer[1];s.wingTravel=loadBuffer[2];
  s.flagFraction=loadBuffer[3];s.footSide=loadBuffer[4];s.footTarget=loadBuffer[5];
  s.footWait=loadBuffer[6];s.gripPower=loadBuffer[7];
}

// Rear hand sweeps the wing longitudinally, in board metres. This is
// a user-controlled reach, independent of sending the rail down with the
// feet. Travel and response time are estimates. The hand's realized motion
// drives incidence and its signed work, never a direct heading correction.
function sweep(s,dt){
  if(s.sweepStick===undefined&&!s.rigShift&&!s.rigRate)return;
  const goal=s.wantStand&&!s.driver&&!s.flagged?.24*(s.sweepStick||0)*s.gripPower:0;
  const x=s.rigShift||0,v=s.rigRate||0;
  const k=9,u=x-goal,j=v+k*u,delay=exp(-k*dt);
  s.rigShift=goal+(u+j*dt)*delay;
  s.rigRate=(v-k*j*dt)*delay;
  if(!goal&&abs(s.rigShift)+abs(s.rigRate)<1e-7)s.rigShift=s.rigRate=0;
}

export function controls(s,dt,power,back){
  if(!s.wing)return;
  // A tap commands one loaded pull. A hold leaves the wing sheeted
  // until release. Let a short recovery limit the next stroke length.
  // A fractional stick hold trims only. The touch handler queues a
  // full stroke separately so a small adjustment never fires a pump.
  const fresh=(back===true&&!s.backHeld)||s.pullTime>0;
  s.pullTime=0;s.backHeld=back;
  const available=s.wantStand&&!s.driver;
  if(fresh&&available&&s.flagged)s.flagged=false;
  transfer(s,dt);
  sweep(s,dt);
  // Assumed range relative to the neutral carry angle. Keep the fore/aft
  // reach and cant mutually independent, with a smooth return on release.
  if(s.cantStick!==undefined||s.cant){
    const command=s.wantStand&&!s.driver&&!s.flagged?(s.cantStick||0)*s.gripPower:0;
    const target=command*(command<0?.18:.30);
    s.cant=target+((s.cant||0)-target)*exp(-dt/.16);
    if(!target&&abs(s.cant)<1e-7)s.cant=0;
  }
  // Buffer one tap through the reach for the rear handle. Holding ↓
  // while flagging is not a fresh stroke. Ease, flag or sit to cancel.
  if(!available||power||s.flagged)s.grabPump=0;
  else s.grabPump=fresh?1.45:max(0,s.grabPump-dt);
  const ready=available&&s.stand>.4&&!s.flagged&&s.flagFraction<.16&&s.gripPower>.17;
  const live=ready&&!power;
  const partial=ready&&((back>0&&back<1)||(power>0&&power<1));
  if(live&&s.grabPump>0){s.strokeTime=.305;s.grabPump=0}
  if(partial)s.strokeTime=0; // a drag overrides the brief tap buffer
  const pull=live&&(back||s.strokeTime>0);
  s.strokeTime=live?max(0,(s.strokeTime||0)-dt):0;
  // The exact critically damped update preserves both position and
  // velocity across input reversals. No repeated kicks while held.
  const amount=partial?+back:1;
  const q=s.handPull||0,v=s.handSpeed||0,t=pull?s.gripPower*amount:0,k=10;
  const j=v+k*(q-t),decay=exp(-k*dt);
  s.handPull=t+(q-t+j*dt)*decay;
  s.handSpeed=(v-k*j*dt)*decay;
  // Neutral holds the rear handle partly in. A pump from there has
  // less travel than one from full reach. Settling into a steady trim
  // adds no stroke velocity or artificial pump work.
  // Spawn already trimmed at neutral. Reaching for the handle from
  // rest would create a phantom first stroke in still air.
  const start=s.trimSheet??(live?.63:.29);
  const priorReach=s.rearReach;
  // The rear hand trims the sheet separately. Keep tension in the wing
  // during a short forward reach. Ease deliberately to unload it fully.
  // Hold a comfortable reach between strokes. Let the back arm
  // extend during repeated pulls to preserve their useful travel.
  // At full grip, neutral trim is .29+.34. Start the fractional
  // rear-hand stroke there, otherwise a small pull would first slacken
  // the sail toward .29. Both ends use the existing damping and loads.
  const rest=partial ? (.29+.34)*(1-Number(power)) : live ? .29+(pull?max(start-.29,0):.34)*(1-s.handPull)**2 : 0;
  s.trimSheet=rest+(start-rest)*exp(-8*dt);
  s.rearReach=clamp((s.trimSheet-.29)/.71,0,1);
  s.rearReach+=s.handPull*(1-s.rearReach);
  // Differentiate the actual controller pose once per tick. Include
  // the extension on the return stroke and the slower trim component.
  s.pullRate=s.flagged||s.driver||s.stand<.4||priorReach==null?0:(s.rearReach-priorReach)/dt;
  s.pump=max(0,s.pullRate)/(k/Math.E);
  const target=t,w=pull?12:live?3.4:12;
  const b=(s.sheetBend||0)-target,u=s.sheetSpeed||0,c=u+w*b,r=exp(-w*dt);
  s.sheetBend=clamp(target+(b+c*dt)*r,0,1);
  s.sheetSpeed=(u-w*c*dt)*r;
  if(s.sheetBend===0||s.sheetBend===1)s.sheetSpeed=0;
  s.sheeting=s.gripPower*(s.trimSheet+(1-s.trimSheet)*(.64*s.sheetBend+.36*s.handPull));
}

const loadBuffer=new Float64Array(wasm.memory.buffer,wasm.foil_ptr(),32),probeAir=V();
function windAt(s,pos,time){
  const w=s.weather;
  // Midpoint air and velocity belong to the same force sample. Keep the
  // committed true and apparent readings intact for grip, cloth and HUD.
  const air=s.trueAir&&localAir(w,pos.x,pos.z,time,probeAir);
  const angle=air?atan2(air.z,air.x):w.angle*PI/180;
  const speed=air?air.length():w.wind*knot;
  return {angle,speed};
}

// Orthographic mesh silhouettes fitted in the rider's fore, tall and
// lateral directions. The diagonal stores squared area (m⁴). Interpolate
// area, keeping Cd = 1 as an explicit, uncalibrated pose-trial assumption.
function projectedArea(s,relative,speed,f,turn){
  const fore=f?f.line.clone().multiplyScalar(cos(turn)).addScaledVector(f.up,sin(turn)):V(cos(turn),0,-sin(turn));
  const axis=s.balance?.lengthSq()>1e-10?s.balance.clone().normalize():V(0,1,0);
  const side=V().crossVectors(fore,axis);
  const vertical=clamp((relative.dot(axis)/speed)**2,0,1);
  // At a degenerate projected heading average both horizontal directions.
  const lateral=side.lengthSq()>1e-10?
    clamp((relative.dot(side.normalize())/speed)**2,0,1-vertical):(1-vertical)/2;
  const area=d=>Math.sqrt(d[0]*(1-vertical-lateral)+d[1]*vertical+d[2]*lateral);
  const {airShape,tuckShape=airShape}=s.board;
  const base=area(airShape);
  return base+clamp(s.airTuck||0,0,1)*(area(tuckShape)-base);
}

// Standing rider at the combined center in plan view, no direct yaw arm.
// Wing gear already includes body resistance, even while flagged.
export function riderAir(s,pos,velocity,time,drift=null,f=null,turn=s.turn){
  if(!s.riderWind||s.wing||s.stand<=0)return null;
  const kg=s.board?.kg||mass;
  const {angle,speed}=s.riderWind==='still'||s.riderWind==='poseStill'?{angle:0,speed:0}:windAt(s,pos,time);
  const trueAir=V(speed*cos(angle),0,speed*sin(angle));
  const relative=trueAir.clone().sub(velocity);
  if(drift)relative.sub(drift);
  const relativeSpeed=relative.length();
  const trial=s.riderWind==='pose'||s.riderWind==='poseStill';
  const dragArea=trial&&s.board?.airShape&&relativeSpeed>0?
    projectedArea(s,relative,relativeSpeed,f,turn):.38;
  const load=relative.clone().multiplyScalar(wasm.body_resistance(relativeSpeed,s.stand,kg,dragArea));
  const budget=s.inspectFluidBudget&&!s.forecast?{
    wingWorldTranslationWkg:0,wingLossWkg:0,wingAmbientWkg:0,wingStrokeWkg:0,wingLegWkg:0,
    bodyWorldTranslationWkg:load.dot(velocity),bodyLossWkg:load.dot(relative),
    bodyAmbientWkg:load.dot(trueAir),bodyDriftWkg:drift?load.dot(drift):0
  }:undefined;
  return {load,budget,body:load.clone().multiplyScalar(kg/(kg-boardMass(s))),trueAir,relative};
}

// Wind work on the translating mass. Relative dissipation and ambient
// work are separate diagnostics and must not be counted a second time.
export function recordWindage(s,air,avg,dt){
  const work=air.load.dot(avg)*dt;
  s.work.windage=(s.work.windage||0)+work;
  if(s.inspectWindage&&!s.forecast){
    const a=s.airAudit??={time:0,loss:0,ambient:0,translation:0,peak:0};
    a.time+=dt;a.loss+=air.load.dot(air.relative)*dt;
    a.ambient+=air.load.dot(air.trueAir)*dt;
    a.translation+=work;a.peak=max(a.peak,air.load.length());
  }
}

export function aero(s,velocity,nose,across,up,pos=s.position,time=s.elapsed){
  return airForce(s,velocity,nose,across,up,windAt(s,pos,time));
}

function airForce(s,velocity,nose,across,up,{angle,speed},yaw=0,fore=0,lateral=0,
  inspect=(s.inspectFluidBudget||s.inspectPumpWork)&&!s.forecast){
  velocity.toArray(loadBuffer,0);nose.toArray(loadBuffer,3);
  across.toArray(loadBuffer,6);up.toArray(loadBuffer,9);
  const kg=s.board?.kg||mass;
  const wingArea=s.board?.design?designValue(s.board.design,'wing'):stockDesign.wing;
  if(inspect)wasm.foil_budget_enable(true);
  if(s.rigShift||s.rigRate||s.cant)
    wasm.foil_aero_control(angle,speed,kg,s.stand,
      !!s.flagged,s.pullRate||0,s.sheeting,s.wingSide,s.gripPower,
      gripTravel.x,gripTravel.side,gripTravel.up,s.legRate||0,yaw,fore,lateral,wingArea,s.rigShift||0,s.rigRate||0,s.cant||0);
  else if(wingArea===stockDesign.wing)
    wasm.foil_aero(angle,speed,kg,s.stand,
      !!s.flagged,s.pullRate||0,s.sheeting,s.wingSide,s.gripPower,
      gripTravel.x,gripTravel.side,gripTravel.up,s.legRate||0,yaw,fore,lateral);
  else
    wasm.foil_aero_custom(angle,speed,kg,s.stand,
      !!s.flagged,s.pullRate||0,s.sheeting,s.wingSide,s.gripPower,
      gripTravel.x,gripTravel.side,gripTravel.up,s.legRate||0,yaw,fore,lateral,wingArea);
  if(inspect)wasm.foil_budget_enable(false);
  return {...inspect&&{airBudget:readAirBudget()},wing:V().fromArray(loadBuffer),wingSide:loadBuffer[3]||s.wingSide,apparent:loadBuffer[4],
    wingNewtons:V().fromArray(loadBuffer,5),pumpPower:loadBuffer[8],wingDrag:loadBuffer[9]};
}

// A tow approaches from the outside shoulder. The run-up clock gives
// the ski time to establish a line before the crest starts to pitch.
export function towStart(site,foil=false){
  if(site.open)return {a:0,speed:2,turn:-PI/2,x:0,lead:0};
  if(site.shoreward)return {a:3.03,speed:3.3,turn:-.9,x:-39,lead:4};
  // Start lower on the Jaws shoulder with a foil. The high launch
  // let the ski run away from a board still climbing the shoulder.
  return {a:site.id==='jaws'?(foil?2.15:2.46):2.58,speed:3.3,turn:-.96,x:-58,lead:4};
}

// The skier accelerates along a fixed world course. Integrate a smooth
// speed ramp analytically. The rider can swing to either side of the
// wake without moving the ski. Positive Z points toward the beach.
export function towCourse(s,t=s.elapsed,d=s.driver){
  if(!d.duration){
    const travel=d.speed*t-d.ramp*(1-exp(-t));
    return {x:d.x+travel*d.dx,z:d.z+travel*d.dz,dx:d.dx,dz:d.dz,speed:d.speed-d.ramp*exp(-t)};
  }
  const u=clamp(t/d.duration,0,1);
  const gain=d.duration*u**3*(1-.5*u)+max(0,t-d.duration);
  const x=d.x+d.vx*t+d.ax*gain,z=d.z+d.vz*t+d.az*gain;
  const vx=d.vx+d.ax*smooth(u),vz=d.vz+d.az*smooth(u),speed=hypot(vx,vz);
  return {x,z,dx:vx/speed,dz:vz/speed,speed};
}
function driver(s,t,course=towCourse(s,t)){
  const {x,z}=course;
  if(s.open)return V(x,seaHeight(x,z,t,s.weather),z);
  const clock=t-(s.lead||0);
  const r=section(0,swell(clock,x),true),run=waveSpeed()*clock-z;
  if(run<=0)return V(x,flatWater(-run,r),z);
  let lo=0,hi=PI;
  for(let i=0;i<(s.driver.duration?20:12);i++){
    const a=(lo+hi)*.5;
    if(runAt(a,r)<run)lo=a;else hi=a;
  }
  return V(x,r.h*(1-cos((lo+hi)*.5)),z);
}
export function hitch(s){
  const {x,z}=s.position;
  if(s.legacy||s.lead==null){
    const d=s.open?0:s.shoreward?.22:.54;
    const dx=sin(d),dz=cos(d),lead=s.open?12:14;
    s.driver={x:x+dx*lead,z:z+dz*lead,dx,dz,
      speed:s.open?10.4:waveSpeed()+6.1,ramp:s.open?6.8:4.8};
  }else{
    const start=s.open?[0,3.6]:s.shoreward?[3.7,9]:[3.6,5.6];
    const finish=s.open?[0,10.4]:s.shoreward?[8,18.5]:[14.8,8.6];
    const [vx,vz]=start;
    const length=s.open?12:16;
    const angle=s.open?0:s.shoreward?.34:1.03;
    s.driver={x:x+length*sin(angle),z:z+length*cos(angle),
      vx,vz,ax:finish[0]-vx,az:finish[1]-vz,duration:s.open?4.4:3.8};
  }
  const offset=driver(s,0).sub(s.position);
  s.driver.length=offset.length()-.18;
  s.rope={...offset,tension:0};
}
export function releaseTow(s){
  if(!s.rope)return;
  if(s.driver&&!s.forecast)s.towExit={...towCourse(s),length:s.driver.length,p:s.position.clone(),v:s.velocity.clone(),
    // Keep the analytical approach available to the wake on replay seek.
    wakeDriver:{...s.driver}};
  s.rope=null;s.releasedAt=s.elapsed;s.driver=null;
}
// A unilateral spring and damper with finite grip. Project the velocity
// difference along the line, including the ski's climb over the swell.
function towLoad(s,q,pos,velocity){
  const d=s.driver,t=q.t+(s.lead||0),course=towCourse(s,t);
  const delta=driver(s,t,course).sub(pos);
  const length=delta.length(),line=delta.clone().normalize();
  const {dx,dz,speed}=course;
  const vy=d.duration?(driver(s,t+.01).y-driver(s,t-.01).y)/.02:0;
  const rate=speed*(line.x*dx+line.z*dz)+line.y*vy-velocity.dot(line);
  const tension=length>d.length?clamp(620*(length-d.length)+166*rate,0,670):0;
  return {rope:{...delta,tension,extension:length-d.length,ahead:delta.x*dx+delta.z*dz},towForce:line.multiplyScalar(tension/(s.board?.kg||mass))};
}

export function equipment(s,q,b,f,pos,velocity,keel,drift=null){
  const carrier=drift?velocity.clone().add(drift):velocity;
  const nose=f.line.clone().multiplyScalar(cos(q.turn)).addScaledVector(f.up,sin(q.turn));
  const across=f.up.clone().multiplyScalar(cos(q.turn)).addScaledVector(f.line,-sin(q.turn));
  // The base loads are always present, even when the foil or wing is stowed.
  // Optional readings only exist when their solver ran on this sample.
  const wind=s.wing&&!s.driver?windAt(s,pos,q.t+(s.lead||0)):null;
  const yaw=q.angular||0;
  const turning=wind&&yaw!==0;
  const inspect=(s.inspectFluidBudget||s.inspectPumpWork)&&!s.forecast;
  /** @type {Partial<ReturnType<typeof aero>> & {wing:Vector3}} */
  const air=wind?airForce(s,carrier,nose,across,f.n,wind,0,0,0,inspect&&!turning):{wing:V()};
  const base={nose,across,force:V(),moment:0,side:0,foil:V(),foilMoment:0,foilWet:0,roll:0,pitchMoment:0,
    ...air,
    ...(s.wingWater&&{wingWater:s.wingWater,wingWaterAccel:s.wingWater.force.clone().divideScalar(s.board?.kg||mass)}),
    ...s.driver?towLoad(s,q,pos,carrier):{rope:null,towForce:V()}};
  /** @type {typeof base & Partial<ReturnType<typeof hydro>> & {wingSpanMoment?:Vector3,gripProbe?:{kg:number,ce:number,arm:number,wingArea:number,reportedRoll:number,reportedPitch:number,spanYaw?:number}}} */
  const e=base;
  const kg=s.board?.kg||mass;
  // Frame positions relative to the contact reference. Freeze the
  // predicted arms for both inflow and force moments within this sample.
  const manual=s.sweepStick!==undefined;
  const foreArm=center=>clamp(center??-.299,-.35,.28)+(manual?0:.15*s.edge*(s.wingTravel??1));
  const reachArm=forward=>{
    if(manual||!e.wingNewtons||s.flagged)return 0;
    const axial=e.wingNewtons.dot(nose)/kg;
    const hull=(1-smooth((keel+.02)/.16))*(1-smooth(max(0,forward)/4));
    return -.62*s.edge*hull*Math.tanh(axial/.12);
  };
  let ce,gripArm;
  const resolveWing=(center,forward)=>{
    ce=foreArm(center);
    gripArm=reachArm(forward);
    const load=airForce(s,carrier,nose,across,f.n,wind,yaw,ce,gripArm,inspect);
    if(s.wingBlades==='yaw'&&!s.flagged&&s.stand>0){
      const area=s.board?.design?designValue(s.board.design,'wing'):stockDesign.wing;
      const motion=bladeMotion(s,nose,across,f.n,area,yaw);
      Object.assign(e,spanLoad(load,carrier,motion,kg,f.n,
        v=>airForce(s,v,nose,across,f.n,wind,yaw,ce,gripArm,inspect)));
    }else Object.assign(e,load);
  };
  if(s.foil)Object.assign(e,hydro(s,q,b,f,velocity,keel,nose,across,e,turning?resolveWing:undefined));
  else if(turning)resolveWing(undefined,velocity.dot(nose));
  ce??=foreArm(e.center);
  gripArm??=reachArm(e.forward??velocity.dot(nose));
  e.force.copy(e.foil).add(e.wing).add(e.towForce);
  const gripProbe=s.inspectGripLoad&&!s.forecast&&e.wingNewtons;
  const foilRoll=e.roll,foilPitch=e.pitchMoment;
  e.moment=e.foilMoment+.24*e.towForce.dot(across)+ce*e.wing.dot(across);
  const spanYaw=e.wingSpanMoment?.dot(f.n)??0;
  if(e.wingSpanMoment)e.moment+=spanYaw;
  // Shift only the sail force. The rider's separate drag does not move.
  const shift=s.rigShift||0;
  const sweepYaw=shift&&e.wingNewtons?shift*e.wingNewtons.dot(across)/kg:0;
  const sweepPitch=shift&&e.wingNewtons?shift*e.wingNewtons.dot(f.n)/kg:0;
  e.moment+=sweepYaw;
  let reachYaw=0;
  if(e.wingNewtons&&!s.flagged){
    const axial=e.wingNewtons.dot(nose)/kg;
    reachYaw=-gripArm*axial;
    e.moment+=reachYaw;
    e.roll+=gripArm*e.wingNewtons.dot(f.n)/kg;
  }
  if(e.airBudget){
    // Inspect the applied moment separately from the air-station work.
    // It is already included in the native yaw work ledger.
    const sailSide=(e.wingNewtons?.dot(across)??0)/(s.board?.kg||mass);
    const sailYaw=ce*sailSide+reachYaw+spanYaw+sweepYaw;
    const bodyYaw=ce*(e.wing.dot(across)-sailSide);
    Object.assign(e.airBudget,{sailYawNmKg:sailYaw,bodyYawNmKg:bodyYaw,
      sailAppliedYawWkg:sailYaw*yaw,bodyAppliedYawWkg:bodyYaw*yaw});
  }
  e.roll-=1.25*e.wing.dot(across)+.89*e.towForce.dot(across);
  const airPitch=ce*e.wing.dot(f.n)-1.25*e.wing.dot(nose)+sweepPitch;
  const towNormal=.24*e.towForce.dot(f.n),towAxial=.89*e.towForce.dot(nose);
  e.pitchMoment+=airPitch+towNormal-towAxial;
  let waterWingMoment=0;
  if(e.wingWater){
    const moment=e.wingWater.moment;
    e.force.add(e.wingWaterAccel);
    e.moment+=moment.dot(f.n)/kg;
    e.roll+=moment.dot(nose)/kg;
    waterWingMoment=-moment.dot(across)/kg;
    e.pitchMoment+=waterWingMoment;
  }
  if(e.pitchBudget)Object.assign(e.pitchBudget,{waterMoment:foilPitch,airMoment:airPitch,
    towMoment:towNormal-towAxial,...e.wingWater&&{waterWingMoment}});
  if(gripProbe){
    e.gripProbe={kg:s.board?.kg||mass,ce,arm:gripArm,
      reportedRoll:e.roll-foilRoll,reportedPitch:e.pitchMoment-foilPitch,...spanYaw&&{spanYaw},
      wingArea:s.board?.design?designValue(s.board.design,'wing'):stockDesign.wing};
  }
  e.side=e.force.dot(across);
  return e;
}
