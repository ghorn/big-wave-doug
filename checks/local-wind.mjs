// One-process numerical check. No rendering or external services.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {aero} from '../equipment.js';
import {makeRide,ride} from '../ride.js';
import {assistedRail,forecast,softRail} from '../steering.js';
import {defaultSetup,getSetup,presets,primarySwell,seaSample,setSetup,knot} from '../conditions.js';
import {localAir,hasLocalWind} from '../local-wind.js';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {locals} from '../lineup.js';
import {fixedStep as dt,simulationHz} from '../clock.js';
import {energy} from '../dynamics.js';

const rad=Math.PI/180,rider=locals.find(l=>l.name==='Uncle Doug'),scratch=new V();
const close=(a,b,tol=1e-10)=>assert(Math.abs(a-b)<tol,a+' versus '+b);
const flag=state=>{
  state.flagged=true;
  state.pullTime=state.grabPump=state.strokeTime=0;
};
function observeWind(s){
  const {x,z}=s.position;
  const air=localAir(s.weather,x,z,s.elapsed,scratch);
  if(s.trueAir){
    close(s.trueAir.distanceTo(air),0);
    close(s.apparentVector.clone().add(s.velocity).distanceTo(air),0);
  }
  return air.length()/knot;
}

function forceAtMidpoint(){
  const spot=setBreak(breaks.find(b=>b.id==='crissy').index);
  const setup=defaultSetup(spot);
  setSetup({...setup,weather:{...setup.weather,localWind:true}},true);
  const s=makeRide(false,rider);
  assert(hasLocalWind(s.weather)&&s.trueAir,'Weather setup must preserve localWind.');
  const untouched=s.trueAir.clone();
  const point=new V(s.position.x+42,0,s.position.z-36),t=12;
  const air=localAir(s.weather,point.x,point.z,t,scratch);
  const speed=air.length(),angle=Math.atan2(air.z,air.x);
  const v=new V(1,.08,-6),nose=new V(0,0,-1),across=new V(-1,0,0),up=new V(0,1,0);
  const e=aero(s,v,nose,across,up,point,t);
  const reference=aero({...s,trueAir:undefined,weather:{wind:speed/knot,angle:angle/rad}},v,nose,across,up);
  close(e.wing.distanceTo(reference.wing),0);
  close(e.apparent,air.distanceTo(v));
  assert.deepEqual(s.trueAir,untouched);
  const live=s.trueAir.clone();
  forecast(s,.65,false,true,16);
  assert.deepEqual(s.trueAir,live,'Steering forecast mutated committed air.');
}

function maneuver({enabled,direction,calm=false}){
  const site=setBreak(breaks.find(b=>b.id==='third').index);
  const setup=defaultSetup(site),weather={...setup.weather,localWind:enabled};
  if(calm)weather.wind=0;
  setSetup({...setup,weather},true);
  assert.equal(!!getSetup().weather.localWind,enabled);
  const mate={...weather,localWind:!enabled};
  for(let i=0;i<12;i++)assert.deepEqual(seaSample(i*7,12-i,i/4,weather),seaSample(i*7,12-i,i/4,mate));
  const s=makeRide(false,rider),transfers=[];
  assert.equal(!!s.trueAir,enabled&&!calm);
  let airMin=Infinity,airMax=-Infinity,minGap=Infinity,minGrip=1,clear=0,wing=0;
  let coastVMG=0,lastSide=s.wingSide;
  for(let tick=0;tick<2160&&!s.end;tick++){
    const turning=tick>=960&&tick<1320;
    const helm=turning?direction*softRail:0;
    const down=tick<1080||tick>=1120;
    if(tick===1080)flag(s);
    ride(s,dt,assistedRail(s,helm,false,down),false,false,down);
    const air=observeWind(s);
    airMin=Math.min(airMin,air);airMax=Math.max(airMax,air);
    wing+=s.work.wing||0;
    if(s.wingSide!==lastSide){
      lastSide=s.wingSide;
      const a=s.trueAir?Math.atan2(s.trueAir.z,s.trueAir.x):weather.angle*rad;
      transfers.push({t:s.elapsed,kind:Math.cos(s.turn+a)>0?'jibe':'tack'});
    }
    if(tick>=960){
      minGap=Math.min(minGap,s.gap);minGrip=Math.min(minGrip,s.gripPower);
      if(s.gap>.06&&s.foilWet>.25)clear+=dt;
    }
    if(tick>=1320)
      coastVMG-=dt*(s.velocity.x*Math.cos(weather.angle*rad)+s.velocity.z*Math.sin(weather.angle*rad));
  }
  return {t:s.elapsed,end:s.end||null,x:s.position.x,z:s.position.z,speed:s.speed,gap:s.gap,
    wingSide:s.wingSide,flagged:s.flagged,airMin,airMax,clear,minGap,minGrip,wing,transfers,coastVMG};
}

function crissyLoop(enabled,input,deepFlight=false,course=null){
  const site=setBreak(breaks.find(b=>b.id==='crissy').index);
  const setup=defaultSetup(site);
  const preset=presets(site).find(p=>p.id==='downwind');
  setSetup({...setup,deepFlight,weather:{...preset.weather,localWind:enabled}},true);
  const s=makeRide(false,rider),a=s.weather.angle*rad;
  assert.equal(!!s.trueAir,enabled);
  const downwind=(dx,dz)=>dx*Math.cos(a)+dz*Math.sin(a);
  const {reach,entry,ease,glide,carve,up,turnLead,returnDirection}=input;
  const stages=[
    [reach,0,false,true],[entry,-1,false,true],[ease,0,true,false],
    [glide,0,false,false],[turnLead,returnDirection,false,false],
    [(course===null?carve:8)-turnLead,returnDirection,false,true],[up,0,false,true]
  ];
  let flagAt,upAt,best=null,streak=null,maxLedgerResidual=0,downHeld=false;
  let turnTime=0,exit=null;
  let carveLowGap=0,upwindLowGap=0;
  for(const [stage,[seconds,dir,upHeld,down]] of stages.entries()){
    if(s.end)break;
    if(stage===3){
      flag(s);
      s.backHeld=downHeld;
      flagAt=s.position.clone();
    }
    if(stage===6)upAt=s.position.clone();
    if(down&&!downHeld)s.pullTime=.19;
    downHeld=down;
    const e0=energy(s.position,s.velocity,s);
    let work=0;
    for(let tick=0;tick<Math.round(seconds*simulationHz)&&!s.end;tick++){
      const prior=s.position.clone(),helm=dir*softRail;
      ride(s,dt,assistedRail(s,helm,upHeld,down),upHeld,false,down);
      work+=Object.values(s.work).reduce((sum,value)=>sum+value,0);
      observeWind(s);
      if(stage===5&&s.gap<=.06)carveLowGap+=dt;
      if(stage===6&&s.gap<=.06)upwindLowGap+=dt;
      if(stage===5){
        turnTime+=dt;
        const angle=Math.atan2(s.velocity.z,s.velocity.x)-a;
        const heading=returnDirection*Math.atan2(-Math.sin(angle),Math.cos(angle))/rad;
        if(course!==null&&heading>=course){exit=heading;break}
      }
      if(stage!==3)continue;
      const {x,z}=s.position,w=primarySwell(s.weather,x,z);
      const phase=x*w.kx+z*w.kz-s.elapsed*w.w+w.phase;
      const cycle=Math.floor(phase/(2*Math.PI));
      const sea=seaSample(x,z,s.elapsed,s.weather);
      if(!s.flagged||s.gap<=.06||s.foilWet<=.25||
        s.velocity.x*w.x+s.velocity.z*w.z<=4||Math.sin(phase)<=0||sea.dx*w.x+sea.dz*w.z>=0){
        streak=null;
        continue;
      }
      if(streak?.cycle!==cycle)streak={cycle,ticks:0,lateral:0,foilWork:0,airWork:0};
      streak.ticks++;
      streak.lateral+=(x-prior.x)*w.z-(z-prior.z)*w.x;
      streak.foilWork+=s.work.foil;
      streak.airWork+=s.work.wing;
      if(!best||streak.ticks>=best.ticks)best={...streak};
    }
    maxLedgerResidual=Math.max(maxLedgerResidual,Math.abs(energy(s.position,s.velocity,s)-e0-work));
  }
  const {x,z}=s.position,dist=p=>p?-downwind(x-p.x,z-p.z):null;
  assert(maxLedgerResidual<1e-7);
  return {turnTime,exit,bestFace:(best?.ticks??0)/simulationHz,lateral:best?.lateral??0,
    foilWork:best?.foilWork??0,airWork:best?.airWork??0,
    returned:dist(upAt),recovery:dist(flagAt),end:s.end||null,
    lastVMG:-downwind(s.velocity.x,s.velocity.z),carveLowGap,upwindLowGap,maxLedgerResidual};
}

const main={reach:10,entry:1.05,ease:4.75,glide:7.5,turnLead:.25,carve:3.4,up:22,returnDirection:1};
const cases=[
  ['primary',main],['faster right return',{...main,glide:5.5,carve:4.2,returnDirection:-1}],
  ['later flag',{...main,ease:5}]
];
forceAtMidpoint();
const calmOff=maneuver({enabled:false,direction:-1,calm:true});
const calmOn=maneuver({enabled:true,direction:-1,calm:true});
assert.deepEqual(calmOn,calmOff,'Calm optional mode must follow the uniform ride.');
const third=[];
for(const direction of [-1,1])for(const enabled of [false,true])
  third.push({direction,enabled,...maneuver({direction,enabled})});
const crissy=[];
for(const enabled of [false,true])for(const [name,input] of cases)
  crissy.push({enabled,name,...crissyLoop(enabled,input,true)});
// Keep the original timed Deep run and assertion. Also report the
// unmodified timed commands on High. Change only the turn release for
// the cross-height comparisons, at the same course through each turn.
const timed=crissyLoop(false,main);
const courses=[];
for(const enabled of [false,true])for(const [name,input] of cases.slice(0,2)){
  for(const target of [120,130,140]){
    const deep=crissyLoop(enabled,input,true,target),high=crissyLoop(enabled,input,false,target);
    courses.push({enabled,name,target,deep,high});
  }
}
for(const {deep,high,target} of courses)for(const pass of [deep,high]){
  assert(!pass.end&&pass.exit>=target&&pass.returned>0,'complete the turn and climb back upwind');
  assert(pass.bestFace>0,'must catch a face flagged before the return');
}
assert(timed.bestFace>7,'sustained flagged face under the new default');
assert(crissy[0].bestFace>7&&crissy[0].returned>90);
assert(third.some(row=>row.enabled&&row.airMax-row.airMin>0.1));
assert(crissy.some((row,i)=>row.enabled&&Math.abs(row.foilWork-crissy[i-3].foilWork)>.1));
console.log(JSON.stringify({calmUnchanged:true,third,crissy,highTimed:timed,courses},null,2));
