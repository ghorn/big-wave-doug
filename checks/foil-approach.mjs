// Additional live diagnostics alongside the unmodified archived foil.mjs and
// gate-face.mjs. All actions are timed by simulation ticks at the game rate.
// Run with node checks/foil-approach.mjs.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {presets,defaultSetup,setSetup,primarySwell,seaSample} from '../conditions.js';
import {locals} from '../lineup.js';
import {energy} from '../dynamics.js';
import {makeRide,ride} from '../ride.js';
import {softRail,assistedRail} from '../steering.js';
import {simulationHz as hz,fixedStep as dt} from '../clock.js';

const site=id=>setBreak(breaks.find(b=>b.id===id).index);
const nazare=site('nazare');
setSetup({...defaultSetup(nazare),gear:'foil',launch:'paddle'});
// Start on the live approach and paddle through the swell. Only stand after
// catching. Pair every rider with an unpowered run in the same conditions.
for(const b of locals.slice(0,5)){
  const times=[];
  for(const up of [true,false]){
    const s=makeRide(false,b);
    for(let i=0;i<16*hz&&!s.end;i++)ride(s,dt,0,up,s.caughtAt>0&&!s.wantStand,false);
    assert(Number.isFinite(s.speed+s.sink+s.position.z));
    times.push(s.caughtAt);
  }
  console.log('Nazaré paddle foil',b.name,'powered / idle catch times',...times);
  assert(times[0]>0&&!times[1],b.name+' must need and be able to paddle in');
}

const gate=site('crissy');
function line(period,reach,turn){
  const setup=defaultSetup(gate);
  if(period===4)setup.weather=presets(gate).find(p=>p.id==='downwind').weather;
  setSetup(setup);
  const s=makeRide(false,locals.find(r=>r.name==='Uncle Doug'));
  const fixed=primarySwell(s.weather),right=Math.round(reach*hz);
  const straight=right+Math.round(turn*hz),release=straight+Math.round(.4*hz);
  let startEnergy,work=0,releaseSlope;
  const historical={best:0},local={best:0};
  function score(streak,w,i,water){
    const {x,z}=s.position;
    const phase=x*w.kx+z*w.kz-s.elapsed*w.w+w.phase;
    const forward=s.velocity.x*w.x+s.velocity.z*w.z;
    const slope=water.dx*w.x+water.dz*w.z;
    const cycle=Math.floor(phase/(2*Math.PI));
    if(forward<=4||s.gap<=.06||s.foilWet<=.25||Math.sin(phase)<=0||slope>=0){
      streak.cycle=null;
    }else{
      if(streak.cycle!==cycle){streak.start=i;streak.cycle=cycle}
      streak.best=Math.max(streak.best,(i-streak.start)*dt);
    }
    return slope;
  }
  for(let i=0;i<release+45*hz&&!s.end;i++){
    if(i===release){
      startEnergy=energy(s.position,s.velocity,s);
      s.flagged=true;s.pullTime=0;
    }
    const helm=i>=right&&i<straight?-softRail:0;
    const back=i<release;
    ride(s,dt,assistedRail(s,helm,false,back),false,false,back);
    if(back)continue;
    assert(s.flagged&&Math.abs(s.pumpPower)<1e-8);
    for(const value of Object.values(s.work))work+=value;
    const {x,z}=s.position;
    const water=seaSample(x,z,s.elapsed,s.weather);
    // The depth-dependent phase gradient changes along the strait. Sample
    // the unwrapped phase at the actual station, keeping every other test.
    const slope=score(local,primarySwell(s.weather,x,z),i,water);
    releaseSlope??=slope;
    score(historical,fixed,i,water);
  }
  const residual=energy(s.position,s.velocity,s)-startEnergy-work;
  assert(!s.end&&Math.abs(residual)<1e-7);
  console.log('Crissy flagged',JSON.stringify({period,reach,turn,releaseSlope,
    originPlane:historical.best,local:local.best,residual}));
  return local.best;
}
// Record each original timing, then separately test whether a sustained
// flagged ride exists at either side of the sampled crest. No speed commands.
for(const [period,turn,reaches] of [[5,2,[20.5,18.5,24]],[4,1.7,[16,15.5,16.5]]]){
  const times=reaches.map(reach=>line(period,reach,turn));
  assert(Math.max(...times)>=30,period+' s swell should support a 30 s flagged ride');
}
