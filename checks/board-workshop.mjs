import assert from 'node:assert/strict';
import * as T from '../vendor/three.module.min.js';
import {createDoug} from '../surfer.js';
import {outline,tunedBoard,waterline,finArea,railStations} from '../hull.js';
import {locals} from '../lineup.js';
import {cleanDesign,activeDesign} from '../design.js';
import {getSetup,setSetup,recordSuffix} from '../conditions.js';
import {setBreak,breaks} from '../breaks.js';
import {makeRide,ride} from '../ride.js';
import {energy} from '../dynamics.js';
import {assistedRail,softRail} from '../steering.js';
const near=(a,b,e)=>assert(Math.abs(a-b)<e,JSON.stringify({a,b,e}));
assert.equal(cleanDesign({lengthScale:1,beamScale:-1,foamScale:NaN,fins:2,frontArea:1240}),undefined);
assert.equal(activeDesign('surf',{mast:60}),undefined);
assert.equal(activeDesign('foil',{wing:6}),undefined);
assert.equal(activeDesign('float',{lengthScale:1.1}),undefined);
let models=0;
for(let i=0;i<5;i++){
 const stock=locals[i];
 for(const [lengthScale,beamScale,foamScale,rockerScale,finScale] of [[.9,.9,.8,.6,.7],[1.1,1.1,1.2,1.4,1.3]]){
   for(const fins of [0,1,3]){
     const design=cleanDesign({lengthScale,beamScale,foamScale,rockerScale,finScale,fins});
     const board=tunedBoard(stock,design),model=createDoug(T,i,false,design);
     const plan=outline(board.hull,design);
     near(board.length,2*plan.half,1e-8);
     near(model.rig.hull.half,plan.half,1e-8);
     const ratio=waterline(board,1).volume/waterline(stock,1).volume;
     near(ratio,beamScale*lengthScale*foamScale,.002);
     near(railStations(board)[3],railStations(stock)[3]*beamScale,1e-8);
     const arm=railStations(board)[0];
     assert.equal(finArea(board,.1,.1,arm,1),+!!fins);
     assert.equal(finArea(board,-.4,-.4,arm,1),0);
     const geom=model.rig.deck.children[0].geometry;
     for(const a of [geom.attributes.position,geom.attributes.normal])assert(a.array.every(Number.isFinite),stock.name);
     geom.computeBoundingBox();
     near(geom.boundingBox.max.x,plan.half,1e-5);
     near(geom.boundingBox.min.x,-plan.half,1e-5);
     model.dispose();models++;
   }
 }
}
console.log('Bounded geometry and immersed volume',models);
setBreak(breaks.find(b=>b.id==='wedge').index);
const rider=locals[2];
function run(design){
 setSetup({gear:'surf',launch:'paddle',design},true);
 const s=makeRide(false,rider);
 assert.deepEqual(getSetup().design,cleanDesign(design));
 assert.equal(!!recordSuffix(),!!cleanDesign(design));
 const start=energy(s.position,s.velocity,s);
 let work=0,peak=0,maxError=0;
 for(let i=0;i<860&&!s.end;i++){
   const turn=i>680&&i<768;
   ride(s,1/120,assistedRail(s,turn?-softRail:0,true,turn),true,i===610,turn);
   peak=Math.max(peak,Math.abs(s.fin||0));
   work+=Object.values(s.work).reduce((a,b)=>a+b,0);
   maxError=Math.max(maxError,Math.abs(energy(s.position,s.velocity,s)-start-work));
   assert(maxError<1e-6);
 }
 return {speed:s.speed,turn:s.turn,peak,maxError,caught:s.caughtAt,end:s.end};
}
const control=run(undefined),free=run({fins:0}),small=run({lengthScale:.91,beamScale:.93,finScale:.8,rockerScale:1.2,foamScale:.9});
console.log({control,free,small});
assert(control.peak>0&&free.peak===0&&control.caught&&free.caught);
assert(Math.abs(free.turn-control.turn)>.001);
assert.notEqual(small.speed,control.speed);
assert.deepEqual(run(undefined),control);
