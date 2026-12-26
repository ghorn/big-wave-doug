// Check encounter geometry independently of any particular course or time to foil.
import assert from 'node:assert/strict';
import {coverMargin} from '../foil.js';
import {breaks,setBreak} from '../breaks.js';
import {presets,defaultSetup,setSetup,spectrum} from '../conditions.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {assistedRail} from '../steering.js';
import {fixedStep as dt,simulationHz} from '../clock.js';

const wave={a:.43,kx:.5,kz:.25,w:2};
assert.equal(coverMargin([wave],{x:3,z:2}),0,'the board matches the crest');
const board={x:2,z:-1},buffer=coverMargin([wave],board);
assert(buffer>0);
assert.equal(coverMargin([{...wave,w:5}],{...board,x:8}),buffer,'uniform advection cancels');
assert.equal(coverMargin([{...wave,a:0}],board),0);
const lag=18/115+.25,rate=wave.kx*board.x+wave.kz*board.z-wave.w;
let variance=0;
for(let i=0;i<120;i++){
  const phase=i*2*Math.PI/120;
  const tangent=Math.cos(phase)-lag*rate*Math.sin(phase);
  const actual=Math.cos(phase+lag*rate);
  variance+=(wave.a*(actual-tangent))**2/120;
}
assert(Math.abs(2*Math.sqrt(variance)-buffer)<1e-12);
for(const b of breaks.filter(b=>b.open)){
 const spot=setBreak(b.index);
 for(const {weather} of presets(spot)){
   assert(Number.isFinite(coverMargin(spectrum(weather),board)));
 }
}
const third=setBreak(breaks.find(b=>b.id==='third').index);
setSetup({...defaultSetup(third),weather:presets(third)[1].weather},true);
const s=makeRide(false,locals[3]);
s.highFoil=true;
const heights=[];
for(let i=0;i<12*simulationHz;i++){
  ride(s,dt,assistedRail(s,0,false,false),false,false,false);
  assert(!s.end);
  if(i>6*simulationHz&&s.foilForward>1.25*s.foilStall){
    heights.push(1-(s.foilDepth+.319*Math.sin(s.foilPitch))/(.85*Math.cos(s.foilBank)));
  }
}
assert(heights.length>simulationHz,'unassisted flat-water reach should sustain flight');
const exposed=heights.sort((a,b)=>a-b)[Math.floor(heights.length/2)];
console.log({buffer,exposed,samples:heights.length});
assert(Math.abs(exposed-2/3)<.1,'fly near the requested height in calm water');
