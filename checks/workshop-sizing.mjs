import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Vector3 as V} from '../vendor/three.module.min.js';
import {stockDesign,designBounds} from '../design.js';
import {wasm} from '../native.js';
import {aero,equipment} from '../equipment.js';
import {setBreak,breaks} from '../breaks.js';
import {defaultSetup,setSetup} from '../conditions.js';
import {fixedStep} from '../clock.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {assistedRail,softRail} from '../steering.js';

const frame={line:new V(1,0,0),up:new V(0,0,-1),n:new V(0,1,0)};
const section={water:new V(),contact:1};
const angular=.18,keel=.23,selected=new V(6,.1,.25);
function fixture(design){
  return {board:{design,kg:88},stand:1,foil:true,edge:.24,trim:0,foam:0,foilPitchRate:.2,foilAttitude:.09,
    weather:{wind:23,angle:65},wingSide:-1,gripPower:1,sheeting:.8,pullRate:.2,legRate:.05};
}
function water(design,z=keel,solver=equipment){
  return solver(fixture(design),{turn:0,angular},section,frame,new V(),selected,z);
}
function wing(design,flagged=false,solver=aero){
  return solver({...fixture(design),flagged},selected,frame.line,frame.up,frame.n);
}

const control=water(),baseAir=wing();
const here={breaks,setBreak,defaultSetup,setSetup,locals,makeRide,ride,assistedRail,softRail};
let ref;
if(process.argv[2]&&!process.argv[2].startsWith('http')){
  const from=file=>import(pathToFileURL(resolve(process.argv[2],file)));
  const [equipmentApi,...others]=await Promise.all([
    from('equipment.js'),from('breaks.js'),from('conditions.js'),from('lineup.js'),
    from('ride.js'),from('steering.js')
  ]);
  ref=Object.assign({},...others);
  assert.deepEqual(structuredClone(control),structuredClone(water(undefined,keel,equipmentApi.equipment)),
    'Legacy water force and moments changed.');
  assert.deepEqual(structuredClone(baseAir),structuredClone(wing(undefined,false,equipmentApi.aero)),
    'Legacy wing force changed.');
}
for(const design of [{},stockDesign,{wing:5.4},{frontArea:1240},null,{mast:null,frontArea:NaN,aspect:'7'}]){
  assert.deepEqual(water(design),control);
  assert.deepEqual(wing(design),baseAir);
}
const large=water(Object.freeze({frontArea:1650}));
const high=water({aspect:9});
const tail=water({tailAngle:0});
const long=water({mast:102});
const short=water({mast:62},.64);
assert(large.lift>control.lift&&large.stall<control.stall);
assert(high.sections.main.cl>control.sections.main.cl&&high.stall<control.stall);
assert(Math.abs(tail.sections.stabilizer.alpha-control.sections.stabilizer.alpha-.026)<1e-12);
assert(long.foilDepth>control.foilDepth&&long.pitchMoment!==control.pitchMoment&&long.roll!==control.roll);
assert(short.foilWet<water(undefined,.64).foilWet);
assert.deepEqual(water({mast:500}),water({mast:105}));
assert.deepEqual(water({aspect:0}),water({aspect:5}));
assert.deepEqual(water({frontArea:-1}),water({frontArea:850}));
assert.deepEqual(water({tailAngle:5}),water({tailAngle:1}));

const air=wing({wing:6.8}),drag=wing({wing:6.8},true),stockDrag=wing(undefined,true);
assert(air.wingNewtons.length()>baseAir.wingNewtons.length());
assert(Math.abs(drag.wingNewtons.length()/stockDrag.wingNewtons.length()-6.8/5.4)<1e-12);
assert(drag.wing.clone().addScaledVector(drag.wingNewtons,-1/88)
  .distanceTo(stockDrag.wing.clone().addScaledVector(stockDrag.wingNewtons,-1/88))<1e-12);
assert.deepEqual(wing({wing:10}),wing({wing:7}));
assert.deepEqual(water(),control,'A prior custom water sample leaked into stock.');
assert.deepEqual(wing(),baseAir,'A prior custom sail sample leaked into stock.');

function live(design,game=here){
  const site=game.setBreak(game.breaks.find(b=>b.id==='third').index);
  game.setSetup(game.defaultSetup(site),true);
  const rider=game.locals.find(l=>l.name==='Uncle Doug');
  const s=game.makeRide(false,{...rider,design});
  const fixes=[];
  for(let i=0;i<120*12&&!s.end;i++){
    const rail=i>=840&&i<1080?-game.softRail:0;
    game.ride(s,fixedStep,game.assistedRail(s,rail,false,true),false,false,true);
    if(i%120===119)fixes.push({
      speed:s.speed,gap:s.gap,wingForce:s.wingForce,stall:s.foilStall,
      x:s.position.x,z:s.position.z,turn:s.turn,work:s.work,end:s.end||null
    });
  }
  return fixes;
}
const stockRun=live();
if(ref)assert.deepEqual(stockRun,live(undefined,ref),'The rebuilt stock trajectory changed.');
const extremes=Object.entries(designBounds).reduce((designs,[key,range])=>
  designs.flatMap(design=>range.map(value=>({...design,[key]:value}))),[{}]);
const slots=new Float64Array(wasm.memory.buffer,wasm.foil_ptr(),32);
let maxWorkResidual=0;
for(const design of extremes){
  const e=water(design,.55);
  const drag=slots[30],sectionCouple=slots[31];
  const work=e.foil.dot(selected)+e.foilMoment*angular+(e.pitchMoment-sectionCouple)*.2;
  maxWorkResidual=Math.max(maxWorkResidual,Math.abs(work+drag));
  const a=wing(design);
  assert([...e.foil.toArray(),e.stall,e.foilMoment,e.pitchMoment,e.roll,...a.wing.toArray()].every(Number.isFinite));
}
assert(maxWorkResidual<1e-9);
const customRun=live(Object.freeze({frontArea:1650,aspect:9,mast:90,tailAngle:-2.5,wing:6.2}));
assert(stockRun.length===12&&customRun.length===12&&customRun.every(row=>!row.end));
assert.notDeepEqual(customRun,stockRun);
assert.deepEqual(live(stockDesign),stockRun,'Switching back to stock changed its trajectory.');

const wet=e=>({foilForce:e.foil.toArray(),stall:e.stall,depth:e.foilDepth,wet:e.foilWet,
  mainCL:e.sections.main.cl,tailIncidence:e.sections.stabilizer.alpha,
  pitch:e.pitchMoment,roll:e.roll,yaw:e.foilMoment});
console.log(JSON.stringify({stockDesign,designBounds,finiteExtremes:extremes.length,maxWorkResidual,comparedReference:!!ref,
  synthetic:{stock:wet(control),large:wet(large),highAspect:wet(high),tailNeutral:wet(tail),
    longMast:wet(long),shortMastHighRide:wet(short),poweredPull:[baseAir.wingNewtons.length(),air.wingNewtons.length()],
    flaggedPull:[stockDrag.wingNewtons.length(),drag.wingNewtons.length()]},
  stockRun,customRun},null,2));
