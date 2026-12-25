import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,getSetup,recordSuffix,setSetup} from '../conditions.js';
import {outerStart,hasSets} from '../arrival.js';
import {makeRide,ride} from '../ride.js';
import {locals} from '../lineup.js';
import {fixedStep as dt} from '../clock.js';

const fabriel=locals.find(r=>r.name==='Fabriel');
const pose=r=>[r.a,r.lead,r.turn,r.stage,r.lean,r.caughtAt,r.end,...r.position.toArray(),...r.velocity.toArray()];
for(const site of breaks.filter(s=>!s.open)){
  setBreak(site.index);
  const normal={...defaultSetup(site),gear:'surf',launch:'paddle'};
  setSetup(normal,true);
  const quick=makeRide(false,fabriel);
  const quickKey=recordSuffix();
  setSetup({...normal,startOutside:true},true);
  const far=makeRide(false,fabriel);
  const farKey=recordSuffix();
  assert.equal(far.lead,outerStart(site)[1]);

  setSetup({...normal,startApproach:true},true);
  const approach=makeRide(false,fabriel);
  assert(getSetup().startApproach&&!getSetup().startOutside);
  assert.equal(approach.a,quick.a);
  // The farther Early station at Mavericks has its own score key.
  if(site.id==='mavericks'){
    assert.equal(approach.lead,10.66875);
    assert.match(recordSuffix(),/approach5of8/);
  }else assert.equal(approach.lead,(quick.lead+far.lead)/2);
  assert(quick.lead<approach.lead&&approach.lead<far.lead);
  assert.match(recordSuffix(),/approach/);
  assert.notEqual(recordSuffix(),farKey);
  assert.notEqual(recordSuffix(),quickKey);
  const explicit=makeRide(false,fabriel,{a:quick.a,lead:approach.lead,speed:1.45,turn:quick.turn});
  assert.deepEqual(pose(approach),pose(explicit));
  for(let i=0;i<8/dt&&!approach.end;i++){
    ride(approach,dt,0,true);
    ride(explicit,dt,0,true);
    assert.deepEqual(pose(approach),pose(explicit));
  }

  const cases=[{launch:'tow'},{gear:'foil'},{startOutside:true},...(hasSets(site)?
    [{sets:true},{sets:true,startOutside:true}]:[])];
  for(const extra of cases){
    setSetup({...normal,...extra},true);
    const baseline=makeRide(false,fabriel),key=recordSuffix();
    setSetup({...normal,...extra,startApproach:true},true);
    assert(!getSetup().startApproach);
    assert.deepEqual(pose(makeRide(false,fabriel)),pose(baseline));
    assert.equal(recordSuffix(),key);
  }
  // A fixed rider who shares a surfboard player's saved setup uses
  // that rider's own start when switching outside the setup dialog.
  const fixed=locals.find(r=>r.float);
  setSetup(normal,true);
  const fixedBaseline=makeRide(false,fixed);
  setSetup({...normal,startApproach:true},true);
  assert.deepEqual(pose(makeRide(false,fixed)),pose(fixedBaseline));
}
for(const site of breaks.filter(s=>s.open)){
  setBreak(site.index);
  setSetup({...defaultSetup(site),startApproach:true},true);
  assert(!getSetup().startApproach);
}
console.log('Eight Early starts match explicit coordinates and trajectories; legacy, non-surf and sets exclusions passed.');
