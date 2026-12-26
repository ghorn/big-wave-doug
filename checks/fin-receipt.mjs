// Accepted-substep receipts for air steering and finite fin water contact.
// This supplements both dry-turn.mjs and the archived air-turn.mjs replay.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {getSetup,setSetup,seaSample} from '../conditions.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {releaseTow} from '../equipment.js';
import {energy,inertia} from '../dynamics.js';
import {g} from '../draft.js';
import {boardFins} from '../hull.js';
import {softRail,assistedRail} from '../steering.js';
import {Vector3} from '../vendor/three.module.min.js';

const deg=Math.PI/180;
const vec=a=>new Vector3(...a);
const sum=a=>a.reduce((s,v)=>s+v,0);
const close=(a,b,label)=>assert(Math.abs(a-b)<1e-8,label+': '+a+' vs '+b);
const vectorClose=(a,b,label)=>close(vec(a).distanceTo(vec(b)),0,label);
const pick=id=>setBreak(breaks.find(b=>b.id===id).index);
const onFlat=()=>{pick('crissy');setSetup({
  gear:'surf',launch:'tow',weather:{wind:0,waves:0,current:0,angle:0,period:6}
},true)};
const onSwell=()=>{pick('third');setSetup({
  gear:'surf',launch:'tow',weather:{wind:0,waves:3.8,current:0,angle:0,period:4}
},true)};
const phase=r=>r.touch>0?'hull':r.finWet>0?'fin':'dry';
const physicalState=s=>({p:s.position.toArray(),v:s.velocity.toArray(),omega:s.angular,heading:s.turn});
const work=s=>sum(Object.values(s.work));

function watch(s){
  const I=inertia(s.board),trace=[];
  let maxImpulseResidual=0,maxMomentResidual=0,wetImpulse=vec([0,0,0]),yawImpulse=0;
  let finWorld=0,finRelative=0,peakArea=0,peakForce=0,positiveWorld=0,partial=0;
  s.inspectFinReceipt=row=>{
    trace.push(row);
    assert(!row.external,'tank includes a separate external force');
    const kind=phase(row);
    const impulse=vec(row.v1).sub(vec(row.v0));
    maxImpulseResidual=Math.max(maxImpulseResidual,
      impulse.distanceTo(vec(row.net).multiplyScalar(row.dt)));
    const actualMoment=I*(row.omega1-row.omega0)/row.dt;
    close(actualMoment,I*row.netAlpha,'common-spin angular impulse');
    close(row.angularWork,.5*I*(row.omega1**2-row.omega0**2),'angular work');
    if(kind==='hull')return;
    close(row.normal,0,'no hull support');
    assert(row.hullClearance>=0,'classified hull-clear with a penetrating hull');
    row.sources.forEach(source=>close(source,0,'no hull or propulsion work'));
    if(kind==='dry'){
      close(vec(row.fin).length()+Math.abs(row.finAlpha),0,'dry fin force and torque');
      vectorClose(row.net,[0,-g,0],'dry gravity only');
      close(actualMoment,0,'no dry external moment');
      close(row.lateralWork,0,'no dry lateral work');
      return;
    }

    assert(row.finWet>0&&row.finWet<=1);
    const force=vec(row.fin);
    peakArea=Math.max(peakArea,row.finWet);
    peakForce=Math.max(peakForce,force.length());
    if(row.finWet<1)partial++;
    const wetImpulseExpected=force.clone().multiplyScalar(row.dt);
    const totalNonGravity=impulse.clone().add(new Vector3(0,g*row.dt,0));
    maxImpulseResidual=Math.max(maxImpulseResidual,
      totalNonGravity.distanceTo(wetImpulseExpected));
    close(totalNonGravity.distanceTo(wetImpulseExpected),0,'fin-only translation receipt');
    close(force.dot(vec(row.normalAxis)),0,'fin force tangent to the water chart');

    // Independently form the expected moment from the actual load
    // point(s), using the signed fore–aft arms in the board frame.
    const arm=(.31+.021*row.trim)*s.board.length;
    const {fins,panels}=row;
    const total=row.finLat;
    const side=-arm+(fins?.advance??0)/3;
    const fore=[side+(fins?.portShift??0),side-(fins?.advance??0)+(fins?.centerShift??0),
      side+(fins?.starboardShift??0)];
    const predicted=fins?sum(fore.map((x,i)=>x*panels[i])):-arm*total;
    if(fins){
      close(sum(panels),total,'three fins sum to total signed side load');
      for(const [i,wet] of ['port','center','starboard'].map(k=>fins[k]).entries()){
        if(!wet)close(panels[i],0,'dry individual fin has no force');
        assert(panels[i]*(row.slip+fore[i]*row.midYaw)<=1e-8,
          'each fin dissipates lateral motion at its own arm');
      }
    }else assert(total*(row.slip-arm*row.midYaw)<=1e-8,'lumped fin dissipates at its arm');
    close(predicted,I*row.finAlpha,'moment from water force and its measured arms');
    close(predicted,actualMoment,'no extra fin or hull yaw torque');
    maxMomentResidual=Math.max(maxMomentResidual,Math.abs(predicted-actualMoment));

    const relativePower=force.dot(vec(row.relative))+predicted*row.midYaw;
    assert(relativePower<=1e-8,'fin-only work in the water frame must dissipate');
    const worldWork=force.dot(vec(row.avg))*row.dt+row.angularWork;
    if(worldWork>0)positiveWorld++;
    close(force.dot(vec(row.avg))*row.dt,row.lateralWork,'actual fin translational work');
    finRelative+=relativePower*row.dt;
    finWorld+=worldWork;
    wetImpulse.add(wetImpulseExpected);
    yawImpulse+=predicted*row.dt;
  };
  return {
    trace,
    stats(){
      assert(maxImpulseResidual<1e-8,'linear impulse ledger did not close');
      return {maxImpulseResidual,maxMomentResidual,wetImpulse:wetImpulse.toArray(),
        yawImpulse,finWorld,finRelative,peakArea,peakForce,positiveWorld,partial};
    },
  };
}

function periods(trace){
  const bands=[];
  for(const r of trace){
    const kind=phase(r);
    if(bands.at(-1)?.kind!==kind)bands.push({kind,steps:0,time:0});
    const phaseBand=bands.at(-1);
    phaseBand.steps++;
    phaseBand.time+=r.dt;
  }
  return bands;
}
function run(s,seconds,hz,input,tank){
  const dt=1/hz,probe=watch(s),rows=[physicalState(s)],E=energy(s.position,s.velocity,s);
  let W=0,maxEnergyResidual=0,beforeRegrip=null,regrip;
  for(let tick=0;tick<hz*seconds&&!s.end;tick++){
    const current=s.rawLoad;
    const before={turn:s.turn,twist:s.twistRate??0,sweep:s.armSweepRate??0};
    ride(s,dt,input(tick*dt)*softRail,false);
    if(!current&&s.rawLoad&&!regrip){
      beforeRegrip=before;
      regrip={angle:before.turn/deg,slip:s.slip,twist:s.twistRate??0,
        sweep:s.armSweepRate??0,load:s.rawLoad};
    }
    W+=work(s);
    const error=Math.abs(energy(s.position,s.velocity,s)-E-W);
    maxEnergyResidual=Math.max(maxEnergyResidual,error);
    rows.push(physicalState(s));
  }
  assert(maxEnergyResidual<1e-7,tank+' energy receipt '+maxEnergyResidual);
  const bands=periods(probe.trace);
  const firstHull=probe.trace.find(r=>r.touch>0&&r.normal>0);
  const firstReceipt=firstHull&&{angle:firstHull.heading/deg,slip:firstHull.slip,load:firstHull.normal};
  const stats=probe.stats();
  const end=s.end??'';
  return {rows,bands,stats,end,maxEnergyResidual,beforeRegrip,regrip,firstReceipt,
    dryFrames:Math.floor(bands[0].time*hz+1e-7),turn:s.turn/deg};
}
function commonDry(a,b){
  const shared=Math.min(a.dryFrames,b.dryFrames);
  assert(shared>0);
  for(let i=0;i<=shared;i++){
    vectorClose(a.rows[i].p,b.rows[i].p,'same dry board/rider COM');
    vectorClose(a.rows[i].v,b.rows[i].v,'same dry COM velocity');
    close(a.rows[i].omega,b.rows[i].omega,'same dry common spin');
  }
}

function flat(hz){
  onFlat();
  return [-1,0,1].map(steer=>{
    const s=makeRide(false,locals[3]);
    releaseTow(s);
    s.turn=-17*deg;
    s.position.y=s.keel=s.gap=1;
    s.velocity.set(10,0,0);
    s.vx=10;s.va=0;
    const r=run(s,.68,hz,t=>t<.4?steer:0,'flat drop');
    assert.deepEqual(r.bands.slice(0,3).map(x=>x.kind),['dry','fin','hull']);
    assert(r.stats.partial&&r.stats.finRelative<0&&r.stats.finWorld<0);
    assert(r.regrip&&r.regrip.load>0,'regrip needs an actual hull-normal load');
    assert(!r.regrip.twist&&!r.regrip.sweep,'contact must quiet internal rates');
    if(steer)assert(r.beforeRegrip.twist||r.beforeRegrip.sweep);
    return r;
  });
}

// The crest positions are witnesses selected by searching the unmodified
// spectrum for negative encounter acceleration beyond free fall. The
// crest-relative tangent velocity and half a measured fin span set the
// initial ballistic aim. No water levels or states are edited after start.
function skim({x,z,speed,slot=2,multiplier=.54,heading=-17},hz,steer,resolved=false){
  onSwell();
  const s=makeRide(false,locals[slot]);
  releaseTow(s);
  s.finArray=resolved;
  s.turn=heading*deg;
  const weather=getSetup(breaks.find(b=>b.id==='third'),true).weather;
  const dt=.15,crest=seaSample(x,z,dt,weather,speed);
  const fin=boardFins(s.board.hull,s.board.design);
  const span=-.043-Math.min(...fin.rows.map(r=>r[0]));
  const height=multiplier*span,vY=crest.dt+speed*crest.dx;
  s.a=-z/8;s.travel=x-speed*dt;
  s.position.set(s.travel,crest.y+height-vY*dt-.5*g*dt*dt,z);
  s.vx=speed;s.va=0;
  s.velocity.set(speed,vY+g*dt,0);
  return run(s,.4,hz,()=>steer,'crest skim');
}

const summary=[];
for(const hz of [120,240]){
  const [left,straight,right]=flat(hz);
  commonDry(left,straight);commonDry(right,straight);
  for(const key of ['angle','slip'])assert(
    Math.abs(right.firstReceipt[key])<Math.abs(straight.firstReceipt[key])&&
    Math.abs(straight.firstReceipt[key])<Math.abs(left.firstReceipt[key]),key+' ordering at regrip');
  const dryPoint=Math.floor(.21*hz);
  assert(left.rows[dryPoint].heading<straight.rows[dryPoint].heading);
  assert(right.rows[dryPoint].heading>straight.rows[dryPoint].heading);
  summary.push({scenario:'flat',hz,runs:[left,straight,right]});

  const crest={x:-34.75,z:-5,speed:26};
  const runs=[-1,0,1].map(steer=>skim(crest,hz,steer));
  commonDry(runs[0],runs[1]);commonDry(runs[2],runs[1]);
  for(const [i,r] of runs.entries()){
    assert.deepEqual(r.bands.map(b=>b.kind),['dry','fin','dry'],'brief real contact then dry, steer '+(i-1));
    assert(r.stats.partial&&r.stats.peakArea<1&&r.stats.finRelative<0);
    assert(r.stats.wetImpulse.some(x=>x!==0)&&r.stats.yawImpulse!==0);
  }
  const clear=skim({...crest,multiplier:1.6},hz,0);
  assert.deepEqual(clear.bands.map(b=>b.kind),['dry'],'higher ballistic clearance makes no fin contact');
  const resolved=skim({...crest,x:-115.75,z:7},hz,0,true);
  assert.deepEqual(resolved.bands.map(b=>b.kind),['dry','fin','dry'],
    'held-out crest with resolved fin lengths also makes finite graze');
  assert(resolved.stats.partial&&resolved.stats.finRelative<0);
  summary.push({scenario:'crest',hz,runs:[...runs,clear,resolved]});
  // In this near-aligned launch the same moving water does positive
  // world-frame work while each fin still dissipates relative motion.
  const moving=skim({...crest,heading:-1},hz,0);
  assert.deepEqual(moving.bands.map(b=>b.kind),['dry','fin','dry']);
  assert(moving.stats.finWorld>0&&moving.stats.finRelative<0);
  summary.push({scenario:'moving-water',hz,runs:[moving]});
}

for(const group of summary){
  for(const row of group.runs)delete row.rows;
  console.log(JSON.stringify(group));
}
