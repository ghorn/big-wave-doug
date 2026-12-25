import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {riderWrench,splitFootLoad,surfFeet,clearFootLoad,measureFootLoad} from '../foot-load.js';
import {balanceHeight,g,mass,boardMass} from '../draft.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,presets,setSetup} from '../conditions.js';
import {makeRide,ride} from '../ride.js';
import {assistedRail,forecast,softRail} from '../steering.js';
import {sample} from '../trace.js';
import {locals} from '../lineup.js';
import {fixedStep as dt,simulationHz as hz} from '../clock.js';

const rad=Math.PI/180,kg=mass-boardMass({}),weight=kg*g,center=.5*(surfFeet.front+surfFeet.rear);
const Y=new V(0,1,0);
const close=(a,b,eps=1e-9)=>assert(Math.abs(a-b)<eps,a+' versus '+b);
const out=()=>clearFootLoad({elapsed:0});
const split=(wrench)=>splitFootLoad(wrench.force,wrench.moment,surfFeet,out());
const fixture=(com,effective,omega=new V(),alpha=new V(),hand=new V(),grip=new V())=>
  riderWrench({kg,com,effective,omega,alpha,hand,grip,atCenter:new V()});

function mechanics(){
  const staticLoad=split(fixture(new V(center,.72,0),new V(0,g,0)));
  close(staticLoad.normal,weight);close(staticLoad.front,.5*weight);close(staticLoad.port,.5*weight);
  const pitchAlpha=1.5,h=.72;
  const pitching=fixture(new V(0,h,0),new V(0,g,0),new V(),new V(0,0,pitchAlpha));
  const inertia=kg*(.18**2+.74**2)/5;
  close(pitching.moment.z,(inertia+kg*h*h)*pitchAlpha);

  const unleaned=split(fixture(new V(center,.65,0),new V(0,g,.9)));
  const opposite=split(fixture(new V(center,.65,0),new V(0,g,-.9)));
  close(unleaned.sideCenter,-.65*.9/g);
  close(unleaned.port,opposite.starboard);
  close(unleaned.front,opposite.front);
  assert(unleaned.port>unleaned.starboard);

  const gravity=new V(0,-g,0),target=new V(0,g,2.1);
  const lean=target.clone().normalize(),com=lean.clone().multiplyScalar(balanceHeight);
  com.x+=center;
  const omega=new V(0,.82,0);
  const board=target.clone().add(gravity).sub(new V().crossVectors(omega,new V().crossVectors(omega,com)));
  for(let deg=0;deg<360;deg++){
    const turn=deg*rad;
    const rotate=v=>v.clone().applyAxisAngle(Y,turn);
    const state={elapsed:0,stand:1,wantStand:true,board:{kg:mass},footGap:0,deckG:1,edge:0,
      trim:(center+.075)/.13,balance:rotate(lean)};
    measureFootLoad(state,{q:{turn,t:0,angular:.82},f:{line:new V(1,0,0),up:new V(0,0,-1),n:Y},
      force:rotate(board)},rotate(new V(0,0,-1)),gravity,0,dt);
    const local=state.footLoad;
    close(local.sideCenter,0);close(local.front,.5*weight);close(local.port,.5*weight);
    assert(!local.limited);
  }

  const limits=split(fixture(new V(.6,.72,.4),new V(0,g,0)));
  assert(limits.limited);
  close(limits.foreCenter,surfFeet.front);close(limits.sideCenter,surfFeet.halfWidth);
  close(limits.rollResidual,-(.4-surfFeet.halfWidth)*weight);
  close(limits.pitchResidual,(.6-surfFeet.front)*weight);
  close(limits.frontStarboard,weight);
  const airborne=split(fixture(new V(center,.72,0),new V()));
  const unload=split(fixture(new V(center,.72,0),new V(0,g,0),new V(),new V(),new V(0,weight/4,0),new V(.16,1.25,0)));
  assert(!airborne.supported&&airborne.normal===0);
  close(unload.normal,.75*weight);
  return {weight,staticFront:staticLoad.front,unleanedPort:unleaned.port,unleanedStarboard:unleaned.starboard,
    unleanedCenter:unleaned.sideCenter,leanedPort:.5*weight,pitchingMoment:pitching.moment.z,
    pitchInertia:inertia,limitedRoll:limits.rollResidual,limitedPitch:limits.pitchResidual,airborne:airborne.normal,
    handUnloaded:unload.normal};
}

const site=setBreak(breaks.find(s=>s.id==='third').index);
const rider=locals.find(l=>l.name==='Uncle Doug');
function setup(index){
  setSetup({...defaultSetup(site),weather:presets(site)[index].weather},true);
  return makeRide(false,rider);
}
function snapshot(s){
  const {position,velocity,turn,angular,end,wingSide,gap,footGap,deckG,work,load}=s;
  return JSON.stringify({position:position.toArray(),velocity:velocity.toArray(),turn,angular,end,
    wingSide,gap,footGap,deckG,work,load});
}
function live(pattern,enabled){
  const s=setup(pattern==='low'||pattern==='airborne'?3:0);
  if(pattern==='airborne'){
    s.wing=false;s.foil=false;s.position.y=3;s.gap=3;s.velocity.set(0,0,0);
  }
  const seconds=pattern==='low'?3:pattern==='airborne'?.25:18;
  s.inspectFootLoads=enabled;
  const states=[],observed=[];
  for(let i=0;i<seconds*hz&&!s.end;i++){
    const dir=pattern==='left'?1:pattern==='right'?-1:0;
    const rail=i>=960&&i<1320?dir*softRail:0;
    const power=pattern==='left'||pattern==='right';
    ride(s,dt,assistedRail(s,rail,false,power),false,false,power);
    states.push(snapshot(s));
    if(!enabled)continue;
    const f=s.footLoad;
    assert(f&&Object.values(f).every(x=>typeof x!=='number'||Number.isFinite(x)));
    close(f.front+f.rear,f.normal);close(f.port+f.starboard,f.normal);
    close(f.frontPort+f.frontStarboard+f.rearPort+f.rearStarboard,f.normal);
    assert([f.frontPort,f.frontStarboard,f.rearPort,f.rearStarboard].every(n=>n>=0));
    observed.push({...f,clearance:s.gap,angle:s.turn,deckG:s.deckG});
  }
  assert(!s.end);
  if(enabled&&pattern==='left'){
    const before={...s.footLoad};
    forecast(s,.5,false,true,16);
    assert.deepEqual(s.footLoad,before,'Forecast must not alter committed foot readings.');
    const trace=sample(s,0,false,false,true);
    assert.notEqual(trace.footLoad,s.footLoad);
    assert.deepEqual(trace.footLoad,s.footLoad);
  }
  return {states,observed};
}
const result={mechanics:mechanics(),rides:[]};
for(const pattern of ['low','airborne','left','right']){
  const plain=live(pattern,false),probe=live(pattern,true);
  assert.deepEqual(plain.states,probe.states,'Diagnostics modified the actual ride.');
  const values=probe.observed,available=values.filter(f=>f.supported);
  const supportedOnFoil=available.filter(f=>f.clearance>.06).length;
  const greatest=(list,key)=>list.reduce((peak,x)=>Math.max(peak,Math.abs(x[key])),0);
  if(pattern==='airborne')assert.equal(available.length,0);
  else assert(available.length>0);
  if(pattern==='left'||pattern==='right')assert(supportedOnFoil>100);
  const unavailable=values.filter(f=>!f.supported).reduce((counts,f)=>{
    counts[f.reason]=(counts[f.reason]||0)+1;
    return counts;
  },{});
  const headingSpan=(Math.max(...values.map(f=>f.angle))-Math.min(...values.map(f=>f.angle)))/rad;
  result.rides.push({pattern,ticks:values.length,planted:available.length,supportedOnFoil,headingSpan,unavailable,
    peakNormal:greatest(available,'normal'),peakComparison:greatest(available,'deckNormal'),
    peakRollResidual:greatest(available,'rollResidual'),peakPitchResidual:greatest(available,'pitchResidual'),
    limited:available.filter(f=>f.limited).length,finish:values.at(-1)});
}
console.log(JSON.stringify(result,null,2));
