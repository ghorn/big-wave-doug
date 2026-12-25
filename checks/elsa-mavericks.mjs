// A diagnostic comparison, not a speed calibration. This replay uses only
// standard game inputs. The second test removes wave trajectory differences
// by measuring steady resistance at equal relative speeds and normal load.
import assert from 'node:assert/strict';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {setBreak,breaks} from '../breaks.js';
import {makeRide,ride,onFoil} from '../ride.js';
import {locals} from '../lineup.js';
import {setSetup} from '../conditions.js';
import {assistedRail,softRail} from '../steering.js';
import {energy,forces} from '../dynamics.js';
import {g,mass,density,supportAt} from '../draft.js';
import {equipment} from '../equipment.js';
import {lbf,splitForce} from '../force-sample.js';
import {sections} from '../foil.js';

setBreak(breaks.find(s=>s.id==='mavericks').index);
const elsa=locals.find(s=>s.name==='Elsa');
const kg=elsa.kg||mass,dt=1/120,mph=2.23694,rad=Math.PI/180;
function start(gear){
  setSetup({gear,launch:'paddle'},true);
  const s=makeRide(false,elsa);
  assert.equal(s.gear,gear);
  s.inspectForces=true;
  return s;
}
function rounded(row){
  return Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='number'?+v.toFixed(3):v]));
}
// Up held from the start. Tap Space at the reference takeoff and
// optionally hold Right for 1 s, 1.4 s later, on both rigs.
function replay(gear,turn,pop){
  const s=start(gear),e0=energy(s.position,s.velocity,s),work={};
  let flying=0,negative=0,maxError=0,peak=0,minFoil=Infinity,worst;
  const rows=[];
  for(let i=0;i<120*18&&!s.end;i++){
    if(pop===undefined&&s.caughtAt)pop=i;
    const steer=turn&&i>=pop+168&&i<pop+288?-softRail:0;
    ride(s,dt,assistedRail(s,steer,true),true,i===pop,false);
    for(const pair of Object.values(s.forceSample))assert(Number.isFinite(pair.lift+pair.drag));
    for(const [k,v] of Object.entries(s.work))work[k]=(work[k]||0)+v;
    const error=energy(s.position,s.velocity,s)-e0-Object.values(work).reduce((a,b)=>a+b,0);
    maxError=Math.max(maxError,Math.abs(error));
    peak=Math.max(peak,s.speed*mph);
    if(onFoil(s))flying+=dt;
    if(s.stand===1&&s.foilLift<0){
      negative+=dt;
      if(s.foilLift*kg<minFoil){
        minFoil=s.foilLift*kg;
        worst=rounded({t:s.elapsed,foilNormalLbf:lbf(minFoil),pitchDeg:s.foilPitch/rad,
          frontAlphaDeg:s.aoa/rad,forward:s.foilForward,depth:s.foilDepth,foilWet:s.foilWet});
      }
    }
    if([4,6,8,12,16].includes((i+1)/120)){
      rows.push(rounded({gear,t:s.elapsed,speed3Dmph:s.speed*mph,waterMph:s.wet*mph,
        downDeg:-s.turn/rad,meters:s.distance,peakMph:peak,foilSec:flying,
        negLiftSec:negative,minLiftLbf:Number.isFinite(minFoil)?lbf(minFoil):undefined,
        supportJkg:work.support,foilJkg:work.foil,dragJkg:work.drag,
        combinedJkg:work.support+(work.foil||0)+work.drag}));
    }
  }
  assert(Number.isFinite(peak)&&maxError<1e-6);
  return {pop,rows,worst,summary:rounded({gear,standCommand:pop/120,caught:s.caughtAt,
    elapsed:s.elapsed,peakMph:peak,split:s.completedAt||'—',outcome:s.end||'ongoing',maxError})};
}
for(const turn of [false,true]){
  const surf=replay('surf',turn),foil=replay('foil',turn,surf.pop);
  console.log(turn?'Right turn':'Straight');
  console.table([...surf.rows,...foil.rows]);
  console.table([surf.summary,foil.summary]);
  console.log('Most negative normal force on standing foil',foil.worst);
}
// Straight steady water, full forward trim, no wind or tow. Solve for a
// loaded surfboard draft and the foil pitch that supports the same weight.
// These are force samples, not prescribed in-game attitudes or takeoff rules.
function balance(read,lo,hi){
  assert(read(lo)<g&&read(hi)>g);
  for(let i=0;i<42;i++){
    const mid=(lo+hi)*.5;
    if(read(mid)<g)lo=mid;
    else hi=mid;
  }
  const mid=(lo+hi)*.5;
  assert(Math.abs(read(mid)-g)<1e-6);
  return mid;
}
function tank(speed){
  const s=start('surf'),r=start('foil');
  const q={x:0,t:0,a:0,turn:0,angular:0};
  const f={line:new V(1,0,0),up:new V(0,0,-1),A:new V(0,0,-1),n:new V(0,1,0),T:new V(),
    v:new V(speed,0,0),load:g};
  for(const rider of [s,r])Object.assign(rider,{stage:'ride',stand:1,trim:1,turn:0,angular:0});
  const b=forces(s,q,f,0);
  // Match the keel ventilation factor applied by physics_step.
  const draft=balance(d=>{
    const w=supportAt(s,d,g,b.lift,1,1);
    s.displacement=w.line.volume;
    s.buoyancy=w.buoyancy;
    s.freeboard=w.line.deck-d;
    return w.buoyancy+w.planing*d/(.012+d);
  },0,.3);
  const hull=forces(s,q,f,0);
  const bf=forces(r,q,f,0);
  let loads;
  const pitch=balance(a=>{
    r.foilAttitude=a;
    loads=equipment(r,q,bf,f,new V(),f.v,.27);
    return loads.lift;
  },-.1,.18);
  const hullN=-hull.drag.x*kg,foilN=-loads.foil.x*kg;
  // At zero yaw, slip and heave the horizontal resistances add directly.
  // Infer the rest by subtraction so changes in the solver remain visible.
  const pressure=.5*density*speed**2;
  const bladesN=pressure*(sections.front.area*loads.sections.main.cd*loads.foilWet+
    sections.tail.area*loads.sections.stabilizer.cd);
  // In this upright tank the mast is 319 mm aft of the front blade.
  // Their depths differ when the deck pitches about the trim point.
  const length=Math.max(0,Math.min(sections.mast.span,loads.foilDepth+.319*Math.sin(pitch)));
  const mastN=pressure*sections.mast.chord*length*loads.sections.mast.cd;
  assert(hullN>0&&foilN>0);
  const fs=splitForce(loads.foil.clone().multiplyScalar(kg),loads.foilRelative,f.n);
  assert(Math.abs(fs.lift-lbf(kg*g))<1e-6&&Math.abs(fs.drag-lbf(foilN))<1e-6);
  return rounded({mps:speed,mph:speed*mph,draftCm:100*draft,foilPitchDeg:pitch/rad,
    hullLbf:lbf(hullN),foilLbf:lbf(foilN),bladesLbf:lbf(bladesN),mastLbf:lbf(mastN),
    otherLbf:lbf(foilN-bladesN-mastN),ratio:foilN/hullN});
}
console.log('Equal support tank at',lbf(kg*g),'lbf');
console.table([6,8,10,12,14,16].map(tank));
