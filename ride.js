import {recordWingSplash} from './wing-splash.js';
import {stepWingContact} from './wing-contact.js';
import {surfStanceActive,updateSurfHip} from './surf-stance.js';
import {cadence,hasSets,outerStart} from './arrival.js';
import {nextInSet} from './wave-set.js';
import {maxBank} from './contact.js';
import {clearFootLoad} from './foot-load.js';
import {clamp,damp} from './math.js';
export {clamp,damp,mix} from './math.js';
import {legDrive} from './leg-drive.js';
import {airTurn,startWindup,endWindup} from './air-turn.js';
import {stepContact} from './contact.js';
import {landAt,crissyLaunch} from './strait.js';
const modelOptions=new URLSearchParams(globalThis.location?.search);
import {highFlight,catchesTips,feetOverride} from './conditions.js';
const spanYaw=modelOptions.get('wingSpan')==='yaw';
const resolvedFins=modelOptions.get('finArray')==='1';
// Player controls, catch and ride state. World motion is integrated in heave.js.
// Metres, seconds, radians. Coefficients are chosen for play, not calibrated.
import {swimPosture} from './swimmer.js';
import {steadyDrink} from './refreshment.js';
import {activeBreak,courseLength,waveSpeed} from './breaks.js';
import {towStart,controls,hitch,releaseTow,aero,riderAir,recordWindage} from './equipment.js';
import {prepareBed,sectional,riderWind,airVelocity,fixedRig,getSetup,seaHeight} from './conditions.js';
import {hasLocalWind,localAir} from './local-wind.js';
import {Vector3} from './vendor/three.module.min.js';
import {captureCause,rideGap} from './cause.js';
import {smooth,covered,section,runout,slopeAt,jetRun,flatAngle,boreFraction} from './shape.js';
import {reach,rearA,rearHeight,rearScale} from './rear.js';
import {bulkWater,roller,impactDepth,baseAngle,contactEdge} from './plunge.js';
import {aeration as spillFoam} from './spill.js';
import {waterline,tunedBoard} from './hull.js';
import {activeDesign} from './design.js';
import {trim,rollInertia,g,density,mass} from './draft.js';
import {frame,flow,swell,inertia,support,waterLoad,forces} from './dynamics.js';
import {airForces} from './force-sample.js';
import {floatStart,move as heaveMove,receivingApproach} from './heave.js';
import {jetLoad,recordJet,queueSpray} from './lip.js';
import {newWake,track} from './wake.js';
const {sin,cos,min,max,exp}=Math;
// Launch coordinates, not minimum hold times. The approaching set is
// lower here. Starting farther shoreward lets the crest catch up to a
// stationary paddler. Paddling changes which slope they intercept.
const clearSpan=modelOptions.has('clearSpan');
const sideFlow=modelOptions.has('railRate');
const approaches={
  blacks:[.67,5.7],swamis:[1.10,4.35],pipeline:[.96,6.1],wedge:[.72,6.1],
  mavericks:[1.62,5.95],teahupoo:[.81,5.9],nazare:[1.85,6.5],jaws:[1.525,5.5]
};
function paddleStart(site,board,setup,gear){
  // The prone boards need their own launch depth on the long swell.
  // Only set initial coordinates. Strokes and hull support decide the catch.
  if(site.shoreward&&(board.float||board.bodyboard)){
    return {a:board.float?1.95:2.08,lead:board.float?6.5:11,speed:1.45,turn:-Math.PI/2};
  }
  const quick=approaches[site.id];
  const outer=gear==='surf'&&(setup.startOutside||setup.startApproach)&&outerStart(site,setup.sets);
  // Keep Quick's face coordinate for Early. At Mavericks the midpoint
  // puts a coasting board well onto the steepening face. Start one
  // eighth of the authored interval earlier there, before it steepens.
  let [a,lead]=outer||quick;
  if(outer&&setup.startApproach){
    a=quick[0];
    lead=(quick[1]+outer[1])/2;
    if(site.id==='mavericks')lead+=(outer[1]-quick[1])/8;
  }
  // The bulky lounge sets up 2.65 m farther inside. At this
  // unpitched launch the surface advances site.width metres per radian.
  const offset=board.body?.19:board.bodyboard?.07:board.float?2.65/site.width:0;
  return {a:a-offset,lead,speed:1.45,turn:site.shoreward?-Math.PI/2:-1.10};
}
export function makeRide(preview=false,board={turn:1,drag:1,paddle:1},launchState=null) {
  const body=!!board.body,bodyboard=!!board.bodyboard,float=!!board.float;
  const site=activeBreak(),fixed=fixedRig(board),setup=getSetup(site,!fixed);
  const {weather,time:timeOfDay}=setup;
  prepareBed(site,weather);
  const {gear,launch}=fixed??setup;
  const open=!!site.open,foil=gear==='foil'||gear==='wing',wing=gear==='wing',tow=launch==='tow';
  const design=activeDesign(gear,setup.design);
  if(foil)board={...board,hull:4,length:1.95,...(design?{design}:{})};
  else if(design)board=tunedBoard(board,design);
  const legacy=!!launchState?.legacy;
  const startPlan=preview||legacy?null:launchState??(tow?towStart(site,foil):
    open||wing?null:paddleStart(site,board,setup,gear));
  // Keep the chart origin at East Beach. Move only the launch, so tides,
  // wave phase, land, the tow, and GPS all use the same world coordinates.
  const gate=site.id==='crissy'&&!launchState&&!preview;
  const lead=startPlan?.lead||0,x0=gate?crissyLaunch[0]:startPlan?.x||0;
  const a=gate?-crissyLaunch[1]/8:startPlan?.a??(open?0:preview ? .92 : (site.entry??2.26)-(body?.39:0)),thickness=waterline(board,0).deck;
  const series=hasSets(site)&&!preview&&launch==='paddle'&&gear==='surf'&&setup.sets?1:0;
  const s={series,sectional:sectional&&gear==='surf',railRate:sideFlow&&gear==='surf',varied:!!setup.varied,board,body,bodyboard,float,neighbors:setup.neighbors,splitFins:gear==='surf',finArray:resolvedFins&&gear==='surf',sip:0,brake:0,lead,legacy,timeOfDay,heave:true,wantStand:preview&&!body,armed:false,grab:0,backside:false,
    deckG:0,negativeTime:0,negativePeak:0,footGap:0,footSpeed:0,replant:0,replantRate:0,
    restTime:0,outside:false,completedAt:0,launch:0,landedAt:0,airTime:0,
    handedness:site.hand,shoreward:!!site.shoreward,target:courseLength(),t:1,travel:x0,elapsed:0,distance:0,pocket:preview?5.65:9,a,va:0,
    height:preview?site.meters:7.3,developed:+preview,speed:preview?13.1:1.35,
    maxSpeed:0,wake:newWake(),trim:0,trimRate:0,
    lean:0,turn:site.shoreward?-Math.PI/2:preview?0:-1.08,angular:0,risk:0,barrel:0,
    // How much can the deck carry before water reaches the rider?
    reserve:max(0,waterline(board,thickness).volume*density/(board.kg||mass)-1),
    sink:0,sinkRate:0,displacement:0,buoyancy:0,planing:0,thickness,freeboard:thickness,
    rollError:0,rollRate:0,stability:1,gap:0,plane:1,minimum:0,foam:0,wipe:0,end:'',cause:null,stand:+preview,effort:0,stroke:0,run:0,closing:0,catchNeed:4,wash:+preview,
    stage:preview?'preview':'paddle',caughtAt:0,entry:0,turnAt:0,catchX:0,edge:0,edgeRate:0,hand:0,forward:0,grip:0,fin:0,slip:0,edgeMoment:0,plow:0};
  // The original URL experiments still select their own friction,
  // including the perfectly rough limit. Menu grip uses the 0.9 trial
  // from the finite-deck sweep, an illustrative value only.
  if(open&&foil){
    if(highFlight(setup))s.highFoil=true;
    if(!preview&&wing&&catchesTips(setup))s.wingCatch=true;
    if(!preview&&!feetOverride&&setup.freeDeck){s.freeFeet=true;s.soleGrip=.9}
  }
  Object.assign(s,{open,gear,...spanYaw&&wing&&{wingBlades:'yaw'},...clearSpan&&open&&foil&&{clearSpan:true},launchMode:launch,foil,wing,tow,weather,sheeting:wing?.29:0,pump:0,wingSide:1,flagged:false,
    apparentVector:new Vector3(),
    foilWet:0,foilLift:0,foilBank:0,rope:null,driver:null});
  if(open){
    // Sail north alongside the main span. Crissy uses east +X, south +Z.
    s.turn=site.id==='crissy'&&!tow?Math.PI/2:-Math.PI/2;s.height=weather.waves;
    s.position=new Vector3();s.velocity=new Vector3(0,0,preview?-8*sin(s.turn):0);
    s.developed=0;s.pocket=50;s.lean=0;
  }
  if(!preview){
    if(fixed&&open){s.stage='ride';s.speed=0}
    if(!body&&launch!=='paddle'){
      s.speed=open?(tow?2:0):tow?5.4:2.55;
      s.stand=1;s.wantStand=true;s.stage=open?'ride':'drop';
      s.entry=a;
      if(!open&&tow&&!s.shoreward)s.turn=-1.16;
    }
    if(startPlan){
      s.speed=startPlan.speed;s.turn=startPlan.turn;
    }
    const q={x:x0,a,t:-lead,vx:s.speed*cos(s.turn),va:0,weather:open?weather:null};
    const f=frame(q);
    q.va=(flow(q,f)+s.speed*sin(s.turn)-q.vx*f.X.dot(f.up))/f.A.length();
    if(open){
      q.vx=f.water.x;q.va=-(s.speed+f.water.z)/8;
    }
    const start=frame(q);
    Object.assign(s,swell(-lead,x0),{vx:q.vx,va:q.va,velocity:start.v,position:start.p,
      balance:f.n.clone(),resultant:f.n.clone().multiplyScalar(start.load),
      downhill:-s.speed*sin(s.turn),forward:s.speed,wet:s.speed,load:start.load,work:{}});
    // Start at the floating trim for this paddler, without a splash.
    const lift=fixed?forces(s,q,start).lift:support(s.speed,s.board.length||2.3,start.load,0,0,1,board.kg);
    trim(s,start.load,lift,waterLoad(q,start));
    floatStart(s,start);
    s.speed=s.velocity.length();
    s.launchZ=s.catchZ=s.position.z;
    if(tow)hitch(s);
  }
  if(fixed){s.stand=0;s.wantStand=false}
  if(preview&&float){
    // The title pose has no heave integration. Use the lounge’s actual
    // loaded waterline in still water as the pose's reference depth.
    trim(s,g,{capacity:0,required:g});
    s.keel=-s.sink;
    if(open)s.position.y=seaHeight(0,0,0,weather)+s.keel;
  }
  if(riderWind(gear))s.riderWind=riderWind(gear);
  if((wing||s.riderWind==='body'||s.riderWind==='pose')&&weather.wind>0&&hasLocalWind(weather,site.id))s.trueAir=new Vector3();
  if(wing){
    updateWind(s);
    const a=s.trueAir?Math.atan2(s.trueAir.z,s.trueAir.x):weather.angle*Math.PI/180;
    const side=Math.sign(-sin(s.turn+a))||s.handedness;
    Object.assign(s,{wingSide:side,wingTravel:side,footSide:side,footTarget:side,
      gripPower:1,flagFraction:0,changeTime:0,footWait:0,grabPump:0});
    featherWing(s,0);
  }
  if(s.series)cadence(s,site.id);
  return s;
}
// Rewinding creates a fresh ride object. Keep the chosen hand and
// the vane response on the same fixed clock as the tack and foot swap.
function featherWing(s,dt){
  // The visible wing and optional tube contact share this pose. A pressure-loaded middle panel would
  // carry the force along its normal and point its chord upwind in
  // the perpendicular plane. The two projected targets weaken with
  // the lift fraction. They vanish at pure drag. Use the hand's
  // response scale. A wet-wing forecast advances private target vectors.
  if(s.open&&(!s.forecast||s.wingCatch)){
    const axis=s.aimTarget??=new Vector3(),normal=s.loadTarget??=new Vector3();
    const k=1-Math.exp(-10*dt);
    if(s.wingNewtons?.lengthSq()&&!s.flagged&&s.stand>.45){
      const pull=s.wingNewtons.clone().normalize();
      const target=s.apparentVector.clone().normalize().negate().projectOnPlane(pull);
      axis.lerp(target,k);
      normal.lerp(pull.multiplyScalar(target.length()),k);
    }else{
      axis.multiplyScalar(1-k);
      normal.multiplyScalar(1-k);
    }
  }
  const {x,y,z}=s.apparentVector;
  const horizontal=Math.hypot(x,z);
  const heading=Math.atan2(z,x),angle=Math.atan2(y,horizontal);
  if(!s.flagFraction||s.flagHeading==null){
    s.flagHand=0;
    s.flagHeading=heading;
    s.flagElevation=angle;
    return;
  }
  // Capture a single wrist only when letting go with the other hand.
  if(!s.flagHand)s.flagHand=Math.sign(s.wingTravel*s.handedness)||1;
  // The wing follows slowly close to wind speed. Let vertical wind
  // change elevation without forcing yaw through a horizontal lull.
  const error=heading-s.flagHeading;
  const blend=v=>1-Math.exp(-Math.min(11,2*v)*dt);
  s.flagHeading+=Math.atan2(sin(error),cos(error))*blend(horizontal);
  s.flagElevation+=(angle-s.flagElevation)*blend(Math.hypot(horizontal,y));
}
function updateWind(s,elapsed=s.elapsed){
  if(s.trueAir){
    const {x,z}=s.position;
    s.apparentVector.copy(localAir(s.weather,x,z,elapsed,s.trueAir));
  }else airVelocity(s.weather,s.apparentVector);
  if(s.velocity)s.apparentVector.sub(s.velocity);
  s.apparent=s.apparentVector.length();
}
// Linearized roll about the feet. The hips steer toward a bank and damp
// the motion. A fraction of the unbalanced rider moment reaches the deck.
// All torques and inertia are divided by the combined mass.
export function transferWeight(s,steer,dt){
  const spring=steer?58:83.52;
  const damping=2*Math.sqrt(spring*rollInertia);
  // A rider can counter steady rail pressure by shifting the
  // center of effort under the feet. Follow the measured moment
  // with the low-frequency lag of the same ankle spring, c/k.
  // Sudden pressure asymmetry still rolls the deck. Never hold
  // a support moment through flight or unload a dry side.
  const moment=s.railRestoring||0;
  const prior=s.railTrim||0;
  const bound=s.railLimit||0;
  const trim=moment+(prior-moment)*Math.exp(-dt*spring/damping);
  s.railTrim=s.gap||!s.stand?0:clamp(trim,-bound,bound);
  const drive=spring*maxBank*(steer*s.stand-s.edge)+s.railTrim*s.stand;
  const reaction=s.gap ? 0 : .07*s.stand*s.grip*(s.riderMoment||0);
  const manual=(s.bodyStick!==undefined||s.sweepStick!==undefined)&&s.deckG>0&&!s.footGap;
  const leanMoment=manual?(s.leanMoment||0):0;
  s.edgeRate+=dt*((drive+reaction-moment+leanMoment)/maxBank-damping*s.edgeRate)/rollInertia;
  s.edge=clamp(s.edge+dt*s.edgeRate,-1,1);
  if(Math.abs(s.edge)===1&&s.edgeRate*s.edge>0)s.edgeRate=0;
}
// A tap requests a posture immediately, even when there is no wave
// under the board. It cannot award a catch or add a vertical impulse.
// Only the historical comparison fixture retains its queued pop-up.
function changeStance(s,up){
  s.wantStand=up;
  if(s.legacy&&s.stage==='paddle'){s.armed=up;return}
  s.restTime=0;s.restAt=null;
  if(up){
    s.stage='drop';s.cause=null;
  }else{
    s.stage='down';
  }
}
function posture(s,dt,steer,power,toggle,back,feet){
  if(s.body||s.bodyboard||s.float)return swimPosture(s,dt,steer,power,back);
  if(toggle)changeStance(s,!s.wantStand);
  if(s.stage==='down'){
    s.stand=max(0,s.stand-dt/.43);
    if(!s.stand){
      s.stage=riding(s)?'prone':'paddle';s.kneeBend=s.rollError=s.rollRate=0;s.stability=1;
    }
  }else if(s.stage==='drop'||s.stage==='ride')s.stand=min(1,s.stand+dt/.73);
  const prone=s.stage==='paddle'||s.stage==='prone';
  const holding=s.stage==='down'||(!s.stand&&(s.kick||s.gap>.035||
    (s.landedAt&&s.elapsed-s.landedAt<.45)));
  s.grab=clamp(s.grab+(holding?dt/.2:-dt/.4));
  if(prone){
    const stroke=power&&!holding;
    s.effort=damp(s.effort,+stroke,stroke?6.2:10,dt);
    s.stroke+=dt*(1.65+4.23*s.effort)*s.effort;
    s.hand=damp(s.hand,holding?0:steer,8,dt);
  }else{
    s.hand=0;s.effort=damp(s.effort,0,6,dt);
  }
  updateSurfHip(s,dt,feet?.hip);
  if(s.stage==='paddle')return;
  transferWeight(s,s.wantStand&&!s.kick?steer:0,dt);
  // Fore-aft weight shift, a critically damped response. Back takes
  // priority when a paddler keeps Up held through a bottom turn.
  // With both hands on the wing, the hand force and its moment
  // determine the lean. Sheeting is independent of tail pressure.
  let pressure=s.wing?(s.flagged&&!back?+power:0):back?-1:+power;
  if(s.wing&&s.pitchStick!==undefined){
    // Experimental independent foot control. A fast shift initiates
    // pitch. A slower, bounded bias remembers sustained pressure, then
    // washes out toward normal flying trim. No position or lift override.
    const axis=s.pitchStick;
    const ready=s.wantStand&&!s.kick&&!s.driver&&!s.footGap;
    const bias=ready?(s.trimBias||0):0;
    const response=1-exp(-dt/(axis ? .85 : 3.5));
    s.trimBias=ready?bias+(axis-bias)*response:0;
    pressure=.58*axis+.42*s.trimBias;
  }else if(s.trimBias)s.trimBias=0;
  if(feet)pressure=feet.trim;
  const target=s.wantStand&&!s.kick?pressure*s.stand:0;
  const rate=22,u=s.trim-target,j=s.trimRate+rate*u,decay=exp(-rate*dt);
  s.trim=target+(u+j*dt)*decay;
  if(s.riderWind==='pose'||s.riderWind==='poseStill'){
    const loose=s.kick||s.rope||!s.wantStand;
    const tuck=loose?0:Math.max(0,s.trim)*(1-Math.min(1,Math.abs(s.edge)))*s.stand;
    s.airTuck=damp(s.airTuck||0,tuck,6,dt);
  }
  s.trimRate=(s.trimRate-rate*j*dt)*decay;
}

// The game still assists release from a steep, rising line. Check that
// the free parabola actually clears the offshore shoulder at its apex.
// The score and distance never enter this decision.
function canKickOut(s,r){
  // Test the path, not the nose direction. A board coming up the
  // face sideways can carry momentum over the crest. Starting a
  // grab must not switch off a trajectory that is already free.
  if(s.shoreward||s.backside||(!s.caughtAt&&!s.wing&&!s.tow)||s.body||s.va<=0||
    s.a<Math.PI/2||s.a>=Math.PI||s.velocity.y<=0)return false;
  const slope=slopeAt(s.a,r).cosine;
  if(slope>.28||slope<-.52)return false;
  const rise=s.velocity.y/g,t=s.elapsed-s.lead+rise;
  const top=section(0,swell(t,s.position.x+s.velocity.x*rise),true);
  const z=s.position.z+s.velocity.z*rise-waveSpeed()*t;
  return reach(top,z)>0&&s.position.y+.5*s.velocity.y*rise>max(2*top.h+.4,rearHeight(top,z)+.06);
}
function switchToBack(s){
  // Change the contact chart without changing world position or velocity.
  s.backAt=s.elapsed;s.backside=true;s.a=rearA(s.position.z,s.elapsed-s.lead);
  s.travel=s.position.x;s.vx=s.velocity.x;s.va=(waveSpeed()-s.velocity.z)/rearScale;
  s.pastEdge=0;
}
// A rider can turn shoreward again. The back chart stops at the
// crown on an unbroken swell or the toe of the overturning sheet.
// Give the same world point and velocity to the forward chart.
function returnFromBack(s,r,dt){
  const t=s.elapsed-s.lead,x=s.position.x;
  const z=s.position.z-waveSpeed()*t,run=-reach(r,z);
  if(run<=0)return;
  const edge=contactEdge(r,s)-Math.PI;
  const above=run<=jetRun(r,edge);
  // Two sheets may overlap in XZ. An unloading board separating from
  // the top can approach the lower water before it passes the rim.
  const separating=!s.rawLoad&&s.normalSpeed>0&&s.velocity.y<0;
  if(above&&!separating)return;
  let a=z>=0?flatAngle(z,r):baseAngle(z,r);
  if(!above&&edge<=.035&&s.position.y>r.h)a=Math.PI-.015;
  const surface=frame({x,t,a,vx:s.velocity.x,va:0});
  const keel=s.position.clone().sub(surface.p).dot(surface.n);
  const closing=separating?receivingApproach(s,surface,a,keel,dt):null;
  if(above&&closing===null)return;
  // Preserve the clear approach on the receiving sheet even if the
  // first pressure sample after the switch is already wet.
  if(closing>0&&!s.forecast){
    s.approach={t:s.elapsed,speed:closing,backside:false};
    s.impact=null;
  }
  s.backside=false;s.returnAt=s.elapsed;
  s.travel=x;s.vx=s.velocity.x;s.va=0;s.a=a;
  s.keel=keel;s.gap=max(0,keel);
  s.pastEdge=0;
}
function riseFree(s,dt){
  if(s.inspectFootLoads&&!s.forecast)clearFootLoad(s);
  const {position:p,velocity:v}=s;
  s.work={};
  if(s.inspectForces&&!s.forecast)s.forceSample={};
  const normal=new Vector3(0,1,0);
  const jet=jetLoad(s,s.elapsed-s.lead,p,v,normal,dt,false);
  let wing;
  if(s.wing){
    const up=normal,nose=new Vector3(cos(s.turn),0,-sin(s.turn));
    const across=up.clone().cross(nose);
    const e=aero(s,v,nose,across,up);
    if(s.inspectForces&&!s.forecast)s.forceSample.wing=airForces(e);
    if(e.airBudget)(s.fluidBudget??=[]).push({dt,water:undefined,air:e.airBudget});
    const {wingSide,apparent,wingNewtons,pumpPower}=e;
    wing=e.wing;
    s.wingNewtons=wingNewtons;s.pumpPower=pumpPower;
    s.wingForce=wing.length();s.wingSide=wingSide;s.apparent=apparent;
  }
  const air=s.riderWind?riderAir(s,p,v,s.elapsed):null;
  if(air?.budget)(s.fluidBudget??=[]).push({dt,water:undefined,air:air.budget});
  if(wing||jet||air){
    const a=wing?wing.clone():new Vector3();
    if(jet)a.add(jet.force);
    if(air)a.add(air.load);
    stepContact(s,dt,a.y,(wing?.y||air?.load.y||0)+(jet?.bodyForce.y??0),s.elapsed+dt);
    a.y-=g;
    const avg=v.clone().addScaledVector(a,.5*dt);
    if(wing)s.work.wing=dt*avg.dot(wing);
    if(air)recordWindage(s,air,avg,dt);
    recordJet(s,jet,avg,dt,jet?s.angular+.5*dt*jet.moment/inertia(s.board):0);
    p.addScaledVector(avg,dt);v.addScaledVector(a,dt);
  }else{
    stepContact(s,dt,0,0,s.elapsed+dt);
    p.addScaledVector(v,dt);p.y-=.5*g*dt*dt;v.y-=g*dt;
  }
  s.foilLift=s.foilWet=s.foilBank=s.tailDrag=s.limbDrag=0;
  s.turn+=dt*s.angular;
  if(jet?.moment){
    const change=dt*jet.moment/inertia(s.board);
    s.work.yaw=dt*jet.moment*(s.angular+.5*change);
    s.turn+=.5*dt*change;
    s.angular+=change;
  }
  s.finWet=s.railWet=0;s.grip=s.fin=s.edgeMoment=s.plow=s.side=0;
  s.rawLoad=s.load=s.peakDemand=s.capacity=s.plane=s.sink=s.sinkRate=s.displacement=0;
  s.minDemand=null;s.normalSpeed=s.head=0;
  s.planing=s.buoyancy=0;s.freeboard=s.thickness;s.resultant.set(0,0,0);
  s.railLimit=s.railRestoring=s.railTrim=0;
  s.riderMoment=s.wash=0;
  s.gap=max(0,p.y-s.kick.y);s.keel=s.gap;
  return {x:p.x,a:s.a,va:0,vx:v.x};
}

const catchRun=s=>.11*(s.board.length||2.3);
const catchContact=s=>!s.gap||s.foilLift>0;
function catchSupport(s){
  // A wet foil and a planing hull can share takeoff support.
  // A submerged rail displaces water even before the board is fully
  // planing. Credit hull buoyancy only, excluding the prone rider.
  const hydrostatic=s.legacy?0:min(.42,s.displacement*density/(s.board.kg||mass));
  return s.body?(s.planing+s.buoyancy)/g+.2:s.plane+hydrostatic+(s.foil?max(0,s.foilLift)/g:0);
}

// The bar previews the current wave. A weak swell can pass under the
// board and then lift it again. Re-evaluate its load when that happens.
export function catchProgress(s){
  if(s.stage!=='paddle'||s.end||s.open||s.tow||s.wing||s.outside||s.backside||s.kick||s.a>=Math.PI)return null;
  if(!catchContact(s))return 0;
  const speed=clamp(s.downhill/max(.1,s.catchNeed));
  const gain=clamp(s.run/catchRun(s));
  return min(.45*speed*speed+.55*gain,clamp(catchSupport(s)));
}

function catchWave(s,dt){
  s.closing=s.downhill-s.catchNeed;
  s.run=max(0,s.run+s.closing*dt);
  if(s.run>catchRun(s)&&s.closing>0&&catchSupport(s)>=1&&catchContact(s)){
    s.caughtAt=s.elapsed;s.catchX=s.travel;s.catchZ=s.position.z;s.entry=s.a;
    if(s.body||s.bodyboard||s.float)s.stage='ride';
    else if(s.stage==='paddle')s.stage=s.wantStand?'drop':'prone';
    s.armed=false;
  }
}
function water(s,dt){
  const local=section(0,s,true);
  s.surge=roller(s,s.a,local);
  s.sheet=impactDepth(s,local);
  s.splash=damp(s.splash||0,s.sheet,6,dt);
  const residual=boreFraction(local,s.developed)*smooth((s.a+1.1)/1.4);
  const aeration=s.backside||s.kick?0:s.shoreward?spillFoam(local,s.a,s.t):
    residual+(1-residual)*.37*s.surge.air;
  s.foam=damp(s.foam,aeration,3,dt);
  if(bulkWater&&!s.shoreward){
    const front=!s.backside&&!s.kick;
    const lower=front?(1-residual)*.37*(s.surge.lowerAir||0):0;
    s.lowerFoam=damp(s.lowerFoam||0,lower,3,dt);
    // Only hydrostatic pressure changes here. Retain turbulent penalties
    // in the planing, fin and drag models. The legacy pressure law reads
    // 1 - 0.55 * foam at the surface. Use the greater of unresolved
    // aeration and the actual local gas fraction, never charge both.
    s.hydroFoam=Math.max(s.foam-s.lowerFoam,front?(s.surge.voidFraction||0)/.55:0);
  }
}

// Count only time fully down and clear. Brief chop is allowed on a
// floating board, but no airborne portion of a kick-out can count.
// Tow and wing starts are already riding at t=0. Only paddle launches
// have a catch time, measured from the actual transition.
const riding=s=>(s.body||s.bodyboard||s.float)&&s.open||s.tow||s.wing||s.caughtAt>0;
export const restSeconds=3;
// Short, unloaded ripples do not count as flying. Use one definition
// for the HUD and the Wedge exit, including unassisted heave launches.
export const onFoil=s=>s.foil&&s.gap>.015&&s.foilWet>.05;
export const airborne=s=>!!s.kick||s.airTime>.08&&!onFoil(s);
function rideOut(s,r){
  if(s.open)return;
  const off=s.backside?reach(r,s.position.z-waveSpeed()*(s.elapsed-s.lead))>.6:
    s.a>Math.PI+.07||
    s.a<0&&runout(s.a,r)>3.5&&s.foam<.14;
  const approaching=s.series&&!riding(s)&&!s.backside&&s.a<0&&s.elapsed<s.lead;
  s.outside=!approaching&&!!((off||r.strength<1&&2*r.h<1.65)&&!s.kick&&!s.covered);
  if(!riding(s)&&s.outside){
    if(s.armed)s.armed=s.wantStand=false;
    s.missedAt??=s.elapsed;
  }
  const down=!s.stand&&!s.wantStand&&s.gap<.06&&s.outside;
  if(!down)s.restAt=null;
  else s.restAt??=s.elapsed;
  s.restTime=down?s.elapsed-s.restAt:0;
  // Only wait outside while the incoming wave is still offshore.
  // If a long flight skips that crest, retain the ordinary settled exit.
  if(s.restTime+1e-9<restSeconds||s.series&&s.backside&&
     s.position.z-waveSpeed()*(s.elapsed-s.lead-s.nextInterval)>=0)return;
  s.restTime=restSeconds;
  if(!riding(s)){
    s.end='late';s.cause=captureCause(s);
  }else{
    s.end='rest';
    s.cause??={kind:'rest',t:s.elapsed,value:s.restTime,unit:'s'};
  }
}

/** @param {boolean|number} back Keyboard hold or fractional stick pressure. */
export function ride(s,dt,steer,power,toggle=false,back=false){
  if(s.inspectFluidBudget&&!s.forecast)s.fluidBudget=[];
  if((s.inspectClearance||s.clearance)&&!s.forecast)s.clearance=null;
  if(s.inspectGripLoad&&!s.forecast)s.gripLoad=null;
  if(s.end)return;
  steer*=s.handedness;
  if(s.wingCatch){
    stepWingContact(s,dt);
    if(s.wingWater)recordWingSplash(s,dt);
  }
  const oldBank=maxBank*s.edge*s.stand;
  posture(s,dt,steer,power,toggle,back,surfStanceActive(s)?s.surfStance:null);
  if(s.railRate)s.bankRate=(maxBank*s.edge*s.stand-oldBank)/dt;
  controls(s,dt,power,back);
  const pumpRate=s.foil&&s.inspectPumpWork&&!s.forecast?s.legRate||0:null;
  if(pumpRate!==null)s.pumpWork=null;
  if(s.foil)legDrive(s,dt,power,back);

  if(s.driver&&(!s.wantStand||s.kick))releaseTow(s);
  if(!s.open)water(s,dt);
  // Live contact, skips and re-entry always integrate all three axes.
  const rising=s.kick&&!s.backside;
  const previousV=s.float&&!s.forecast?s.velocity.clone():null;
  s.jetImpulse=s.jetWet=s.jetLoss=0;
  if(rising&&s.foil)s.foilTipCover=null;
  const windup=s.surfStance?.twist?startWindup(s,dt):null;
  const q=rising?riseFree(s,dt):heaveMove(s,dt,pumpRate);
  if(windup)endWindup(s,windup);
  else if(s.waistYaw)s.waistYaw=0;
  if(previousV)steadyDrink(s,dt,previousV);
  if(s.wing){updateWind(s,s.elapsed+dt);featherWing(s,dt)}
  s.elapsed+=dt;Object.assign(s,swell(s.elapsed-s.lead,q.x));
  queueSpray(s);
  s.a=q.a;s.va=q.va;s.vx=q.vx;
  s.airTime=s.gap?s.airTime+dt:0;
  if(!windup)airTurn(s,steer,dt);
  s.speed=s.velocity.length();s.maxSpeed=max(s.maxSpeed,s.speed);
  const r=section(0,s,true);
  if(s.open){
    s.height=s.weather.waves;
  }else if(rising&&s.velocity.y<=0){
    switchToBack(s);
    s.gap=s.keel=max(0,s.position.y-rearHeight(r,s.position.z-waveSpeed()*(s.elapsed-s.lead)));
  }else if(s.kick&&s.backside&&s.rawLoad>0){
    s.landedAt=s.elapsed;s.entrySpeed=-s.normalSpeed;
    s.kick=null;s.exit='kickout';
  }else if(!s.shoreward&&!s.backside&&!s.kick&&s.a>=Math.PI&&s.va>0&&r.edge<=Math.PI+.035){
    switchToBack(s);
  }
  if(s.backside&&!s.kick)returnFromBack(s,r,dt);
  if(s.rope&&(s.rope.ahead<=0||s.rope.extension>4)){
    s.handleLost=s.rope.ahead<=0?'Passed the ski':'Lost grip';
    releaseTow(s);
  }
  if(!s.forecast&&!s.open)track(s,dt);
  if(!s.end&&!riding(s)&&!s.backside&&s.a<Math.PI)catchWave(s,dt);
  // A standing surfer has to balance even when the swell has not
  // been caught. A prone paddler on a missed wave still floats clear.
  if(!riding(s)&&s.stand&&!s.stability&&!s.end&&s.stage!=='down'){
    s.end='balance';s.cause=captureCause(s);
  }
  if(riding(s)){
    if((s.body||s.bodyboard||s.float)&&!s.end){
      // The swimmer loses the line when breaking water holds the head
      // under. Integrate exposure, allowing brief ducking and recovery.
      const immersed=clamp((s.sink-(s.bodyboard?.18:s.float?s.thickness:.25))/.09)*s.foam;
      s.rolled=max(0,(s.rolled||0)+dt*(immersed-.35*(1-immersed)));
      if(s.rolled>.55){
        s.end='caught';
        s.cause={kind:'tumbled',t:s.elapsed,value:s.sink,unit:'m'};
      }
    }
    // Coasting offshore after the crest passes is no longer progress
    // along the wave. Keep the line already earned before kicking out.
    if(!s.open&&!s.backside&&!s.backAt&&s.a<=Math.PI)s.distance=max(0,s.shoreward?s.position.z-s.catchZ:s.travel-s.catchX);
    if(!s.open&&!s.completedAt&&s.distance>=s.target)s.completedAt=s.elapsed;
    if(!s.end&&!s.kick&&s.pastEdge>rideGap)s.end='lip';
    if(!s.end&&!s.kick&&s.stand&&s.stage!=='down'&&!s.stability){
      if(s.inverted)s.end='lip';
      else if(s.foam>.18||s.splash>.005)s.end='caught';
      else s.end='balance';
    }else if(s.stage==='drop'&&s.stand>=.94&&(s.open||s.backside||
        (s.shoreward?s.a<activeBreak().cue:sin(s.turn)>sin(-.4)))){
      s.stage='ride';s.turnAt=s.elapsed;
    }
    if(!s.open&&!s.end&&canKickOut(s,r)){
      s.launch=s.elapsed;
      s.kick={...swell(s.elapsed-s.lead,s.travel),elapsed:s.elapsed,lead:s.lead,a:s.a,y:s.position.y,z:s.position.z,
        turn:s.turn,rise:s.velocity.y/g,offset:s.keel};
    }
    if(s.end==='caught'&&s.cross&&s.completedAt){
      s.exit='closeout';s.cause={kind:'closeout',t:s.elapsed,value:2*r.h,unit:'m',foam:s.foam,sheet:s.sheet};
    }
    if(s.end&&!s.cause)s.cause=captureCause(s);
  }
  // Lock the exit when a launched board actually clears the offshore
  // surface. A predicted kick, passing the split or flying inside the
  // barrel alone is insufficient. Re-entry still runs at full physics.
  // A board can also ride over a low crown in contact, then leave
  // the water as the back falls away. There is no kick assist there.
  if(s.cross&&s.completedAt&&!s.win&&(s.kick||s.backside&&airborne(s)&&!s.rawLoad)){
    const z=s.position.z-waveSpeed()*(s.elapsed-s.lead);
    const clearance=s.position.y-rearHeight(r,z);
    if(reach(r,z)>0&&clearance>0)s.win={kind:'launch',t:s.elapsed,clearance};
  }
  s.wash=s.kick?0:clamp((s.wet-2)/7)*(.24+.76*s.stand);
  s.covered=!s.open&&!s.backside&&!s.kick&&covered(s);
  if(s.covered&&s.stage==='ride')s.barrel+=dt;
  s.risk=clamp(max(s.foam,1-s.stability));
  if(!s.end&&s.open&&activeBreak().id==='crissy'){
    const place=landAt(s.position.x,s.position.z);
    // End a run at a solid shoreline or pier. Open sea has no limit.
    if(place){s.end='land';s.cause={kind:'land',place,t:s.elapsed,value:s.speed}}
  }
  if(!s.end)rideOut(s,r);
  if(s.series)nextInSet(s,r);
}
