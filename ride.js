import {legDrive} from './leg-drive.js';
import {airTurn} from './air-turn.js';
import {stepContact} from './contact.js';
import {landAt,crissyLaunch} from './strait.js';
// Player controls, catch and ride state. Translation is solved in dynamics.js.
// Metres, seconds, radians. Coefficients are chosen for play, not calibrated.
import {swimPosture} from './swimmer.js';
import {steadyDrink} from './refreshment.js';
import {activeBreak,courseLength,waveSpeed} from './breaks.js';
import {towStart,controls,hitch,releaseTow,aero} from './equipment.js';
import {knot,getSetup,seaHeight} from './conditions.js';
import {Vector3} from './vendor/three.module.min.js';
import {captureCause,rideGap} from './cause.js';
import {smooth,covered,section,runout,slopeAt,jetRun,flatAngle,boreFraction} from './shape.js';
import {reach,rearA,rearHeight,rearScale} from './rear.js';
import {roller,impactDepth,baseAngle,contactEdge} from './plunge.js';
import {aeration as spillFoam} from './spill.js';
import {waterline} from './hull.js';
import {trim,rollInertia,g,density,mass} from './draft.js';
import {frame,flow,swell,support,waterLoad,forces} from './dynamics.js';
import {airForces} from './force-sample.js';
import {floatStart,move as heaveMove} from './heave.js';
import {newWake,track} from './wake.js';
const {sin,cos,min,max,exp}=Math;
export const clamp=(v,a=0,b=1)=>min(b,max(a,v));
export const mix=(a,b,v)=>a+(b-a)*v;
export const damp=(v,target,k,dt)=>mix(v,target,1-exp(-k*dt));
// Launch coordinates, not minimum hold times. The approaching set is
// lower here. Starting farther shoreward lets the crest catch up to a
// stationary paddler. Paddling changes which slope they intercept.
const approaches={
  blacks:[.67,5.7],swamis:[.70,4.35],pipeline:[.96,6.1],wedge:[.72,6.1],
  mavericks:[1.62,5.95],teahupoo:[.81,5.9],nazare:[1.85,6.5],jaws:[1.525,5.5]
};
function paddleStart(site,board){
  // The prone boards need their own launch depth on the long swell.
  // Only set initial coordinates. Strokes and hull support decide the catch.
  if(site.shoreward&&(board.float||board.bodyboard)){
    return {a:board.float?1.95:2.08,lead:board.float?6.5:11,speed:1.45,turn:-Math.PI/2};
  }
  const [a,lead]=approaches[site.id];
  // The bulky lounge sets up 2.65 m farther inside. At this
  // unpitched launch the surface advances site.width metres per radian.
  const offset=board.body?.19:board.bodyboard?.07:board.float?2.65/site.width:0;
  return {a:a-offset,lead,speed:1.45,turn:site.shoreward?-Math.PI/2:-1.10};
}
export function makeRide(preview=false,board={turn:1,drag:1,paddle:1},launchState=null) {
  const body=!!board.body,bodyboard=!!board.bodyboard,float=!!board.float;
  const fixed=body||bodyboard||float,setup=getSetup(activeBreak(),!fixed);
  const {weather,time:timeOfDay}=setup;
  const gear=body?'body':bodyboard?'boogie':float?'float':setup.gear,launch=body?'swim':bodyboard||float?'paddle':setup.launch;
  const open=!!activeBreak().open,foil=gear==='foil'||gear==='wing',wing=gear==='wing',tow=launch==='tow';
  if(foil)board={...board,hull:4,length:1.95};
  const site=activeBreak(),legacy=!!launchState?.legacy;
  const startPlan=preview||legacy?null:launchState??(tow?towStart(site,foil):open||wing?null:paddleStart(site,board));
  // Keep the chart origin at East Beach. Move only the launch, so tides,
  // wave phase, land, the tow, and GPS all use the same world coordinates.
  const gate=site.id==='crissy'&&!launchState&&!preview;
  const lead=startPlan?.lead||0,x0=gate?crissyLaunch[0]:startPlan?.x||0;
  const a=gate?-crissyLaunch[1]/8:startPlan?.a??(open?0:preview ? .92 : (site.entry??2.26)-(body?.39:0)),thickness=waterline(board,0).deck;
  const s={board,body,bodyboard,float,sip:0,brake:0,lead,legacy,timeOfDay,heave:true,wantStand:preview&&!body,armed:false,grab:0,backside:false,
    deckG:0,negativeTime:0,negativePeak:0,footGap:0,footSpeed:0,replant:0,replantRate:0,
    restTime:0,outside:false,completedAt:0,launch:0,landedAt:0,airTime:0,
    handedness:activeBreak().hand,shoreward:!!activeBreak().shoreward,target:courseLength(),t:1,travel:x0,elapsed:0,distance:0,pocket:preview?5.65:9,a,va:0,
    height:preview?activeBreak().meters:7.3,developed:+preview,speed:preview?13.1:1.35,
    maxSpeed:0,...newWake(a,preview),trim:0,trimRate:0,
    lean:0,turn:activeBreak().shoreward?-Math.PI/2:preview?0:-1.08,angular:0,risk:0,barrel:0,
    // How much can the deck carry before water reaches the rider?
    reserve:max(0,waterline(board,thickness).volume*density/(board.kg||mass)-1),
    sink:0,sinkRate:0,displacement:0,buoyancy:0,planing:0,thickness,freeboard:thickness,
    rollError:0,rollRate:0,stability:1,gap:0,plane:1,minimum:0,foam:0,wipe:0,end:'',cause:null,message:'',stand:+preview,effort:0,stroke:0,run:0,closing:0,catchNeed:4,wash:+preview,
    stage:preview?'preview':'paddle',caughtAt:0,lowest:a,entry:0,turnAt:0,catchX:0,edge:0,edgeRate:0,hand:0,forward:0,grip:0,fin:0,slip:0,edgeMoment:0,plow:0};
  Object.assign(s,{open,gear,launchMode:launch,foil,wing,tow,weather,sheeting:wing?.29:0,pump:0,wingSide:1,flagged:false,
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
  if(wing){
    updateWind(s);
    const side=Math.sign(-sin(s.turn+weather.angle*Math.PI/180))||s.handedness;
    Object.assign(s,{wingSide:side,wingTravel:side,footSide:side,footTarget:side,
      gripPower:1,flagFraction:0,changeTime:0,footWait:0,grabPump:0});
  }
  return s;
}
function updateWind(s){
  const a=s.weather.angle*Math.PI/180,w=s.weather.wind*knot;
  s.apparentVector.set(w*cos(a),0,w*sin(a));
  if(s.velocity)s.apparentVector.sub(s.velocity);
  s.apparent=s.apparentVector.length();
}
export function preview(s,dt){
  s.t+=dt;
  if(s.float)s.sip=clamp((cos((s.t-2)*1.15)-.66)*5);
  if(s.open){
    s.elapsed+=dt;s.position.z+=6*dt;
    s.gap=s.foil?.41:0;
    s.keel=s.float?-s.sink:s.gap;
    s.position.y=seaHeight(0,s.position.z,s.elapsed,s.weather)+s.keel;
    s.velocity.z=6;s.edge=.18*sin(s.t);s.foilBank=.5*s.edge;
    if(s.wing)updateWind(s);
    return;
  }
  s.travel+=dt*1.54;
  s.pocket=5.35+.84*sin(s.t*.42);
  s.a=.92+.064*sin(s.t*.81);s.va=.052*cos(s.t*.81);
  s.lean=.12+.15*sin(s.t*1.94);
  track(s,dt*1.54,dt);
}
// Linearized roll about the feet. The hips steer toward a bank and damp
// the motion. A fraction of the unbalanced rider moment reaches the deck.
// All torques and inertia are divided by the combined mass.
export function transferWeight(s,steer,dt){
  const maxBank=.14, spring=steer?58:83.52;
  const damping=2*Math.sqrt(spring*rollInertia);
  const drive=spring*maxBank*(steer*s.stand-s.edge);
  const reaction=s.gap ? 0 : .07*s.stand*s.grip*(s.riderMoment||0);
  s.edgeRate+=dt*((drive+reaction)/maxBank-damping*s.edgeRate)/rollInertia;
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
function posture(s,dt,steer,power,toggle,back){
  if(s.body||s.bodyboard||s.float)return swimPosture(s,dt,steer,power,back,clamp,damp);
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
  if(s.stage==='paddle')return;
  transferWeight(s,s.wantStand&&!s.kick?steer:0,dt);
  // Fore-aft weight shift, a critically damped response. Back takes
  // priority when a paddler keeps Up held through a bottom turn.
  // With both hands on the wing, the hand force and its moment
  // determine the lean. Sheeting is independent of tail pressure.
  const pressure=s.wing?(s.flagged&&!back?+power:0):back?-1:+power;
  const target=s.wantStand&&!s.kick?pressure*s.stand:0;
  const rate=22,u=s.trim-target,j=s.trimRate+rate*u,decay=exp(-rate*dt);
  s.trim=target+(u+j*dt)*decay;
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
function returnFromBack(s,r){
  const z=s.position.z-waveSpeed()*(s.elapsed-s.lead),run=-reach(r,z);
  if(run<=0)return;
  const edge=contactEdge(r,s)-Math.PI;
  if(run<=jetRun(r,edge))return;
  s.backside=false;s.returnAt=s.elapsed;
  s.travel=s.position.x;
  s.vx=s.velocity.x;
  s.va=0;
  s.a=z>=0?flatAngle(z,r):baseAngle(z,r);
  // The upper, unbroken face joins smoothly at the peak. The open
  // barrel instead needs the lower landing surface under the rider.
  if(edge<=.035&&s.position.y>r.h)s.a=Math.PI-.015;
  const surface=frame({x:s.travel,t:s.elapsed-s.lead,a:s.a,vx:s.vx,va:0});
  s.keel=s.position.clone().sub(surface.p).dot(surface.n);
  s.gap=max(0,s.keel);
  s.pastEdge=0;
}
function riseFree(s,dt){
  const {position:p,velocity:v}=s;
  s.work={};
  if(s.inspectForces&&!s.forecast)s.forceSample={};
  if(s.wing){
    const up=new Vector3(0,1,0),nose=new Vector3(cos(s.turn),0,-sin(s.turn));
    const across=up.clone().cross(nose);
    const e=aero(s,v,nose,across,up);
    if(s.inspectForces&&!s.forecast)s.forceSample.wing=airForces(e);
    const {wing,wingSide,apparent,wingNewtons,pumpPower}=e;
    s.wingNewtons=wingNewtons;s.pumpPower=pumpPower;
    const avg=v.clone().addScaledVector(wing,.5*dt);avg.y-=.5*g*dt;
    s.wingForce=wing.length();s.wingSide=wingSide;s.apparent=apparent;
    s.work.wing=dt*avg.dot(wing);
    stepContact(s,dt,wing.y,wing.y,s.elapsed+dt);
    p.addScaledVector(avg,dt);v.addScaledVector(wing,dt);v.y-=g*dt;
  }else{
    stepContact(s,dt,0,0,s.elapsed+dt);
    p.addScaledVector(v,dt);p.y-=.5*g*dt*dt;v.y-=g*dt;
  }
  s.foilLift=s.foilWet=s.foilBank=s.tailDrag=s.limbDrag=0;
  s.turn+=dt*s.angular;s.grip=s.fin=s.edgeMoment=s.plow=s.side=0;
  s.rawLoad=s.load=s.peakDemand=s.capacity=s.plane=s.sink=s.sinkRate=s.displacement=0;
  s.minDemand=null;s.normalSpeed=s.head=0;
  s.planing=s.buoyancy=0;s.freeboard=s.thickness;s.resultant.set(0,0,0);
  s.riderMoment=s.wash=0;
  s.gap=max(0,p.y-s.kick.y);s.keel=s.gap;
  return {x:p.x,a:s.a,va:0,vx:v.x};
}

function catchWave(s,dt,power){
  s.closing=s.downhill-s.catchNeed;
  s.run=max(0,s.run+s.closing*dt);
  s.message=s.armed?'Ready to stand':power?'Paddling…':'Hold ↑ to paddle';
  if(!s.armed&&s.closing>0&&s.run>0)s.message=s.legacy?'Space to stand':'Building speed…';
  if(sin(s.turn)>sin(-.86))s.message=arrow('Point down the face',cos(s.turn)<0?s.handedness:-s.handedness);
  // A wet foil and a planing hull can share takeoff support.
  if(s.float||s.bodyboard)s.message=power?'Kicking…':'Hold ↑ to kick';
  if(s.body)s.message=power?'Swimming · Release ↑ to glide':'Hold ↑ to swim';
  if(s.wantStand&&!s.armed)s.message=s.stand<1?'Popping up':'Standing early · Space to get down';
  if(s.stage==='down')s.message='Getting down';
  // A submerged rail displaces water even before the board is fully
  // planing. Credit hull buoyancy only, excluding the prone rider.
  const hydrostatic=s.legacy?0:min(.42,s.displacement*density/(s.board.kg||mass));
  const supported=s.body?(s.planing+s.buoyancy)/g+.2:s.plane+hydrostatic+(s.foil?max(0,s.foilLift)/g:0);
  if(s.run>.11*(s.board.length||2.3)&&s.closing>0&&supported>=1&&(!s.gap||s.foilLift>0)){
    s.caughtAt=s.elapsed;s.catchX=s.travel;s.catchZ=s.position.z;s.entry=s.a;
    if(s.body||s.bodyboard||s.float)s.stage='ride';
    else if(s.stage==='paddle')s.stage=s.wantStand?'drop':'prone';
    s.armed=false;
    s.message=s.body||s.bodyboard||s.float?guidance(s,0,power):s.wantStand?'Drop in':'Space to stand';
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
function rideOut(s,r,dt){
  if(s.open)return;
  const off=s.backside?reach(r,s.position.z-waveSpeed()*(s.elapsed-s.lead))>.6:
    s.a>Math.PI+.07||
    s.a<0&&runout(s.a,r)>3.5&&s.foam<.14;
  s.outside=!!((off||r.strength<1&&2*r.h<1.65)&&!s.kick&&!s.covered);
  if(!riding(s)&&s.outside){
    if(s.armed)s.armed=s.wantStand=false;
    s.missedAt??=s.elapsed;
  }
  const down=!s.stand&&!s.wantStand&&s.gap<.06&&s.outside;
  if(!down)s.restAt=null;
  else s.restAt??=s.elapsed;
  s.restTime=down?s.elapsed-s.restAt:0;
  if(s.restTime+1e-9<restSeconds)return;
  s.restTime=restSeconds;
  if(!riding(s)){
    s.end='late';s.cause=captureCause(s);
  }else{
    s.end='rest';
    s.cause??={kind:'rest',t:s.elapsed,value:s.restTime,unit:'s'};
  }
}

export function ride(s,dt,steer,power,toggle=false,back=false){
  if(s.end)return;
  steer*=s.handedness;
  posture(s,dt,steer,power,toggle,back);
  controls(s,dt,power,back);
  if(s.foil)legDrive(s,dt,power,back);
  if(s.driver&&(!s.wantStand||s.kick))releaseTow(s);
  if(!s.open)water(s,dt);
  const x=s.position.x;
  // Live contact, skips and re-entry always integrate all three axes.
  const rising=s.kick&&!s.backside;
  const previousV=s.float&&!s.forecast?s.velocity.clone():null;
  const q=rising?riseFree(s,dt):heaveMove(s,dt);
  if(previousV)steadyDrink(s,dt,previousV);
  if(s.wing)updateWind(s);
  s.elapsed+=dt;Object.assign(s,swell(s.elapsed-s.lead,q.x));
  s.a=q.a;s.va=q.va;s.vx=q.vx;
  s.airTime=s.gap?s.airTime+dt:0;
  airTurn(s,steer,dt);
  s.speed=s.velocity.length();s.maxSpeed=max(s.maxSpeed,s.speed);s.lowest=min(s.lowest,s.a);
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
  if(s.backside&&!s.kick)returnFromBack(s,r);
  if(s.rope&&(s.rope.ahead<=0||s.rope.extension>4)){
    s.handleLost=s.rope.ahead<=0?'Passed the ski':'Lost grip';
    releaseTow(s);
  }
  if(!s.forecast&&!s.open)track(s,s.position.x-x,dt);
  if(!s.end&&!riding(s)&&!s.backside&&s.a<Math.PI)catchWave(s,dt,power);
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
  if(!s.end)rideOut(s,r,dt);
  if(!s.end&&(riding(s)||s.outside||s.backside))s.message=guidance(s,steer,power);
}

const arrow=(text,direction)=>direction>0?'← '+text:text+' →';
function guidance(s,steer,power){
  if(s.negativeTime>.35)return 'Losing contact · '+s.negativeTime.toFixed(1)+' s';
  if(s.float){
    if(s.outside)return riding(s)?'Floating clear':'Missed wave';
    if(s.brake>.5)return 'Dragging feet';
    return s.open&&!power?'Hold ↑ to kick':'← → Steer · ↓ Brake';
  }
  if(s.bodyboard){
    if(s.outside)return riding(s)?'Riding clear':'Missed wave';
    return s.hug?'Rails held · ↑ Kick':'Release ↑ to grip the rails';
  }
  if(s.body){
    if(s.outside)return riding(s)?'Swimming clear':'Missed wave';
    return s.gliding?'Gliding · ↑ Swim':'Swimming · Release ↑ to glide';
  }
  if(s.kick)return s.wantStand?'Space to grab the board':'Hold on!';
  if(s.stage==='down')return 'Getting down';
  if(s.restTime)return riding(s)?'Riding out · '+Math.ceil(restSeconds-s.restTime)+' s':'Missed wave · Stay prone';
  if(!riding(s)&&s.outside)return s.wantStand?'Swell passed · Space to get down':'Missed wave · Stay prone';
  if(s.rope&&!s.legacy)return s.driver&&s.elapsed<s.driver.duration?'Building speed · Space releases':'Space to release the line';
  if(s.rope)return s.elapsed<1.6?'Towed in · Space to release':s.rope.tension<5?'Slack line · Space to release':'Space to release the line';
  if(s.handleLost&&s.elapsed-s.releasedAt<1.3)return s.handleLost+' · Line released';
  if(s.wing&&s.wantStand&&s.flagged)return 'Wing flagged · ↑ Leg pump · ↓ Grab';
  if(s.foil&&!s.wing&&s.wantStand&&s.stand===1&&s.elapsed-(s.releasedAt||s.caughtAt||0)<4)return 'Tap ↑ to pump · Alternate ↑ ↓ for more';
  if(s.open&&s.wantStand){
    if(s.wing){
      if(!s.weather.wind)return 'No wind · Change conditions in the spot menu';
      if(s.elapsed<1.8&&s.sheeting<.91)return '↓ Sheet in · E Ease · ↑ Flag';
      const a=s.weather.angle*Math.PI/180;
      if(cos(a+s.turn)>.68&&s.gap>.06)return 'Downwind · ↑ to flag';
      if(s.wet<3.8&&s.sheeting<.69)return 'Sheet in or pump ↓ for lift';
    }
    if(s.foil&&s.foilDepth<.13)return 'Tip near surface';
    if(!s.wing&&s.elapsed-s.releasedAt<1.5)return 'Line released';
    return '';
  }
  if(s.backside||s.outside)return s.wantStand?(s.stability<.7?'Losing balance · Space to get down':'Space to get down'):'Clear of the wave';
  if(!s.wantStand)return riding(s)?'Space to stand':'Hold ↑ to paddle';
  const back=cos(s.turn)<0,along=s.handedness;
  const across=along>0?'left':'right',other=along>0?'right':'left';
  const down=back?along:-along,rail=down>0?'left':'right';
  if(activeBreak().id==='wedge'&&s.stage==='ride'&&s.distance>52)return 'Hold left to kick out';
  if(s.pastEdge>.008)return arrow('Peeling off · Turn '+rail,down);
  if(s.airTime>.08&&!s.foilWet)return '';
  if(s.stability<.75)return s.a>.2?arrow('Drop for speed',down):'Losing balance';
  if(s.shoreward){
    if(s.stage==='drop')return 'Point down the face';
    if(s.elapsed-s.turnAt<1.9)return 'Hold either rail to angle out';
    if(s.foam>.08)return 'Whitewater · steer clear';
    if(s.a<0||s.a>Math.PI)return '';
    return '';
  }
  if(s.stage==='drop'&&s.a>0){
    if(!s.legacy){
      if(s.tow&&sin(s.turn)>-.74)return 'Trim along the face';
      // At the start of the longer drop the shoulder can already be
      // inside the cue angle with very little speed to put on the rail.
      if(s.a>.69&&s.wet<10.45)return 'Drop in';
    }
    if(steer<0&&back)return 'Carving '+other;
    return s.a<activeBreak().cue||sin(s.turn)>sin(-.92)?arrow('Hold '+across+' to carve',along):'Drop in';
  }
  if(!s.gap&&s.slip*cos(s.turn)<-2&&s.grip<.48&&s.a>.3)return 'Sliding · Tap '+(back?other:across)+' to stay across';
  if(s.elapsed-s.turnAt<.68&&steer>0)return 'Ease off the '+across+' rail';
  if(s.foilLift>0&&s.gap)return '';
  if(s.plane<1.3&&s.a>.44)return arrow('Turn '+rail+' for speed',down);
  if(s.plane<1.3||s.a<-.28)return arrow('Return to the face',-down);
  if(s.a>1.75&&s.va>.3)return arrow('Turn '+rail+' to drop',down);
  if(s.foam>.08||(s.pocket<2.65&&s.a>-.2))return 'Lean forward for speed';
  return '';
}
