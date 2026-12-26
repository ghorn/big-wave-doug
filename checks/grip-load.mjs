import assert from 'node:assert/strict';
import {Vector3} from '../vendor/three.module.min.js';
import {splitGrip,gripPose} from '../grip-load.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,setSetup} from '../conditions.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {softRail,assistedRail} from '../steering.js';
import {fixedStep as dt,simulationHz as hz} from '../clock.js';
import {rideTape} from '../replay.js';
import {sample} from '../trace.js';

const V=(...a)=>new Vector3(...a);
const tolerance=1e-8;
function near(actual,reference){
  assert(Math.abs(actual-reference)<tolerance,`${actual} != ${reference}`);
}
const front=V(.248,0,0),rear=V(-.248,0,0),force=V(120,-80,43),moment=V(17,20,-32);
const solved=splitGrip(force,moment,front,rear);
near(solved.frontForce.clone().add(solved.rearForce).distanceTo(force),0);
const torques=front.clone().cross(solved.frontForce).add(rear.clone().cross(solved.rearForce)).add(solved.residual);
near(torques.distanceTo(moment),0);
assert.deepEqual(solved.residual.toArray(),[17,0,0]);
near(solved.frontForce.dot(solved.axis),60);
near(solved.rearForce.dot(solved.axis),60);
assert.equal(splitGrip(force,moment,front,front),null);
const mirror=v=>V(v.x,-v.y,v.z);
const parity=splitGrip(mirror(force),mirror(moment).negate(),mirror(front),mirror(rear));
near(parity.frontForce.distanceTo(mirror(solved.frontForce)),0);
near(parity.rearForce.distanceTo(mirror(solved.rearForce)),0);

const pose=gripPose({stand:1,wingSide:1,wingTravel:1,rearReach:0},Math.sqrt(6.8/5.4),V());
near(pose.front.distanceTo(pose.rear),.496*Math.sqrt(6.8/5.4));
assert.equal(gripPose({stand:1,wingTravel:0},1,V()).mode,'exchange');
assert.equal(gripPose({stand:1,flagged:true,wingTravel:1},1,V()).mode,'flagged');
assert.equal(gripPose({stand:.4},1,V()).mode,'stowed');

const referenceRoot=process.argv[2]?new URL(process.argv[2],import.meta.url):null;
const reference=referenceRoot?await Promise.all(['breaks','conditions','lineup','ride','steering'].map(
  name=>import(new URL(name+'.js',referenceRoot)))):null;
const ref=reference?Object.assign({},...reference):null;
const local={breaks,setBreak,defaultSetup,setSetup,locals,makeRide,ride,softRail,assistedRail};
function init(g,id,custom){
  const site=g.setBreak(g.breaks.find(b=>b.id===id).index);
  const setup={...g.defaultSetup(site),gear:'wing',launch:'sail'};
  if(custom)setup.design={wing:6.8};
  g.setSetup(setup,true);
  const s=g.makeRide(false,g.locals.find(r=>r.name==='Uncle Doug'));
  return s;
}
const stable=s=>[s.position.toArray(),s.velocity.toArray(),s.elapsed,s.turn,s.angular,s.stage,s.end,s.foilPitch,
  s.foilWet,s.wingSide,s.wingTravel,s.gripPower,s.legExtension,s.gap,s.work,s.cause,s.impact,s.fluidBudget];
function command(i,s,tack){
  const flag=tack?1080:850;
  s.bailHold=0;
  if(i===flag||!tack&&i===1030){
    s.flagged=!s.flagged;
    s.grabPump=s.strokeTime=s.pullTime=0;s.backHeld=false;
  }
  const down=tack?i<1080||i>=1120:i<220||i%90<9;
  const steer=tack&&i>=960&&i<1320?-softRail:0;
  return [steer,false,false,down,false];
}
function step(g,s,inputs){
  const [steer,power,toggle,back]=inputs;
  g.ride(s,dt,g.assistedRail(s,steer,power,back),power,toggle,back);
}
const results=[];
for(const [id,tack,custom] of [['third',true,false],['crissy',false,false],['third',false,true]]){
  const a=init(ref??local,id,custom),b=init(local,id,custom);
  a.inspectFluidBudget=b.inspectFluidBudget=true;
  b.inspectGripLoad=true;
  const tape=rideTape(20);tape.reset(b);
  const witnesses=new Map();
  const counts={two:0,flagged:0,exchange:0,stowed:0},total={};
  const peak={frontN:0,rearN:0,flagN:0,bodyN:0,sailN:0,twistNm:0,flagCoupleNm:0,stretchMS:0,
    yawBodyW:0,yawSailW:0,gripShift10cmN:0,wrenchClosureNm:0,powerClosureW:0,translationErrorJ:0,stockStrokeErrorJ:0};
  let changes=0,prior=b.wingSide,tick=0;
  for(;tick<(tack?18:11)*hz&&!b.end;tick++){
    const ka=command(tick,a,tack),kb=command(tick,b,tack);
    tape.record(b,...kb);
    step(ref??local,a,ka);step(local,b,kb);
    tape.commit(b);
    assert.deepEqual(stable(b),stable(a));
    assert.equal(a.gripLoad,undefined);
    if(tick%83===11)witnesses.set(tick+1,b.gripLoad);
    if(b.wingSide!==prior){changes++;prior=b.wingSide;}
    if(!b.gripLoad)continue;
    const {last:q,workJ:work}=b.gripLoad;
    const air=b.fluidBudget.map(t=>t.air).filter(Boolean);
    const kg=b.board.kg||88;
    // Contact can bisect just one of the three substeps. Compare the
    // two independent work channels using actual accepted durations.
    near(b.fluidBudget.reduce((time,r)=>time+r.dt,0),dt);
    const airStroke=b.fluidBudget.reduce((sum,r)=>sum+(r.air?.wingStrokeWkg??0)*kg*r.dt,0);
    const bodyTranslationError=Math.abs(work.bodyTranslation+work.sailTranslation-(b.work.wing||0)*kg);
    counts[q.mode]++;
    peak.translationErrorJ=Math.max(peak.translationErrorJ,bodyTranslationError);
    peak.stockStrokeErrorJ=Math.max(peak.stockStrokeErrorJ,Math.abs(work.stroke-airStroke));
    peak.wrenchClosureNm=Math.max(peak.wrenchClosureNm,q.momentClosureNm,q.momentResidualNm??0);
    peak.powerClosureW=Math.max(peak.powerClosureW,Math.abs(q.rotationResidualW??0),Math.abs(q.strokeClosureW));
    for(const key of ['frontN','rearN','flagN','bodyN','sailN'])
      peak[key]=Math.max(peak[key],Math.hypot(...q[key]??[]));
    if(q.mode==='two'){
      peak.twistNm=Math.max(peak.twistNm,Math.hypot(...q.unresolvedNm));
      peak.stretchMS=Math.max(peak.stretchMS,Math.abs(q.chordRateMS));
      const sail=V(...q.sailN),moment=V(...q.sailMomentAtMidpointNm);
      for(const shift of [V(.1,0,0),V(0,.1,0),V(0,0,.1)]){
        const next=splitGrip(sail,moment.clone().sub(shift.cross(sail)),V(...q.frontM),V(...q.rearM));
        peak.gripShift10cmN=Math.max(peak.gripShift10cmN,next.frontForce.distanceTo(V(...q.frontN)));
      }
    }else if(q.mode==='flagged')peak.flagCoupleNm=Math.max(peak.flagCoupleNm,Math.hypot(...q.unresolvedNm));
    peak.yawBodyW=Math.max(peak.yawBodyW,Math.abs(q.bodyAppliedYawW));
    peak.yawSailW=Math.max(peak.yawSailW,Math.abs(q.sailAppliedYawW));
    for(const [key,v] of Object.entries(work))total[key]=(total[key]??0)+v;
    near(bodyTranslationError,0);near(q.forceResidualN??0,0);near(q.momentResidualNm??0,0);
    near(q.momentClosureNm,0);near(q.rotationResidualW??0,0);near(q.strokeClosureW,0);
    near(Math.abs(work.stroke-airStroke),0);
    near(q.sailMomentNm[2]/kg,air.at(-1).sailYawNmKg);
    near(q.bodyMomentNm[2]/kg,air.at(-1).bodyYawNmKg);
    assert.equal(sample(b,...kb).gripLoad,b.gripLoad);
  }
  for(const [at,expected] of witnesses)assert.deepEqual(tape.seek(at).state.gripLoad,expected,at+' replay');
  if(tack)assert(changes>0&&counts.exchange>0);
  assert(counts.two>100&&counts.flagged>0);
  results.push({site:id,custom,area:b.board.design?.wing??5.4,ticks:tick,changes,counts,peak,total,
    replayWitnesses:witnesses.size,identicalStateAndExistingWork:true});
}
console.log(JSON.stringify(results,null,2));
