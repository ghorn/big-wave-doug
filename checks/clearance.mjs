import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {presets,setSetup} from '../conditions.js';
import {fixedStep} from '../clock.js';
import {sections} from '../foil.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {rideTape} from '../replay.js';
import {assistedRail} from '../steering.js';
import {sample,workChannels} from '../trace.js';

const eps=1e-9;
const close=(a,b,tolerance=eps)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);
const omit=new Set(['inspectClearance','clearance','inspectFluidBudget','fluidBudget','inspectFootLoads']);
const dynamics=s=>JSON.stringify(s,(k,v)=>{
  if(omit.has(k))return undefined;
  if(v&&typeof v==='object'&&!Array.isArray(v))return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)));
  return v;
});
const elsa=locals.find(r=>r.name==='Elsa');
const results=[];
for(const [site,preset,flat] of [['crissy',0,false],['third',0,false],['crissy',1,true]]){
  const chosen=setBreak(breaks.find(b=>b.id===site).index);
  let weather=presets(chosen)[preset].weather;
  if(flat)weather={wind:0,waves:0,current:0,angle:0,period:6};
  setSetup({gear:'wing',launch:'sail',weather},true);
  function start(){
    const s=makeRide(false,elsa);
    // Seed a loaded reach to cover wet-to-dry margins within a small test.
    s.turn=site==='third'?-1.3:1.36;
    s.position.y+=.49;
    s.velocity.set(5.8*Math.cos(s.turn),0,-5.8*Math.sin(s.turn));
    return s;
  }
  const live=start(),plain=start(),tape=rideTape(1);
  const track=[null],powerLog=[null],digests=[dynamics(plain)];
  tape.reset(plain);
  live.inspectClearance=live.inspectFluidBudget=true;
  const stats={site,flat,ticks:0,frontSamples:0,maxWaterClosure:0,maxDragClosure:0,
    maxHullRate:0,maxFrontRate:0,maxFlatRateDifference:0,minHull:Infinity,maxHull:-Infinity,minCover:Infinity,maxCover:-Infinity,
    ambientJkg:0,dragJkg:0};
  for(let i=0;i<210&&!plain.end;i++){
    const steer=i>55&&i<122?.28:0,power=i%77<36?.38:false,back=i%77>56?.5:false;
    const applied=assistedRail(plain,steer,power,back);
    tape.record(plain,steer,power,false,back,false);
    ride(plain,fixedStep,applied,power,false,back);
    tape.commit(plain);
    ride(live,fixedStep,assistedRail(live,steer,power,back),power,false,back);
    assert.equal(dynamics(live),dynamics(plain),`opt-in changed ${site}/${i}`);
    assert.equal(plain.clearance,undefined);
    assert.equal(sample(plain,steer,power).clearance,undefined);
    const trace=sample(live,steer,power,false,back);
    const clear=trace.clearance;
    assert.deepEqual(clear,live.clearance);
    assert.notEqual(clear,live.clearance);
    assert.ok(clear.t<live.elapsed&&clear.t>live.elapsed-fixedStep);
    assert.ok(clear.rateDt>0&&clear.rateDt<fixedStep);
    close(Math.max(0,clear.hullM),live.gap);
    if(flat){
      // In glass, the keel probe controls hull clearance and the backward
      // midpoint difference should approximate the instantaneous normal rate.
      const difference=Math.abs(clear.hullRateMps-live.normalSpeed);
      stats.maxFlatRateDifference=Math.max(stats.maxFlatRateDifference,difference);
      assert.ok(difference<.02);
    }
    stats.minHull=Math.min(stats.minHull,clear.hullM);
    stats.maxHull=Math.max(stats.maxHull,clear.hullM);
    stats.maxHullRate=Math.max(stats.maxHullRate,Math.abs(clear.hullRateMps));
    if(clear.frontCoverM!==null){
      if(flat)close(clear.frontCoverM,live.foilDepth-.5*sections.front.span*Math.abs(Math.sin(live.foilBank)));
      stats.minCover=Math.min(stats.minCover,clear.frontCoverM);
      stats.maxCover=Math.max(stats.maxCover,clear.frontCoverM);
      stats.maxFrontRate=Math.max(stats.maxFrontRate,Math.abs(clear.frontCoverRateMps??0));
      stats.frontSamples++;
    }else assert.equal(clear.frontCoverRateMps,null);
    const w=trace.powerWkg.water;
    const drag=w.profile+w.induced+w.separated+w.freeSurface+w.residual;
    stats.maxWaterClosure=Math.max(stats.maxWaterClosure,Math.abs(w.point-w.ambient-w.relative));
    stats.maxDragClosure=Math.max(stats.maxDragClosure,Math.abs(w.relative+drag));
    if(flat)close(w.ambient,0);
    assert.ok(w.relative<=eps&&drag>=0);
    close(w.point,w.ambient+w.relative);
    close(w.relative,-drag);
    stats.ambientJkg+=w.ambient*fixedStep;
    stats.dragJkg+=drag*fixedStep;
    track.push(clear);
    powerLog.push(trace.powerWkg);
    digests.push(dynamics(plain));
    stats.ticks++;
  }
  let cursor;
  for(let i=tape.first;i<=tape.last;i+=3){
    cursor=tape.seek(i,cursor,'Clearance');
    const got=JSON.parse(dynamics(cursor.state)),want=JSON.parse(digests[i]);
    for(const k of new Set([...Object.keys(got),...Object.keys(want)]))
      assert.deepEqual(got[k],want[k],`replay ${site}/${i}/${k}`);
    // The retained first state lacks the transition from the discarded tick.
    assert.deepEqual(cursor.state.clearance,i===tape.first?null:track[i]);
  }
  for(let i=tape.last;i>tape.first;i-=11){
    assert.deepEqual(tape.seek(i,null,'Clearance').state.clearance,track[i]);
    assert.deepEqual(workChannels(tape.seek(i,null,'Power').state.fluidBudget),powerLog[i]);
    assert.equal(tape.seek(i).state.clearance,undefined);
  }
  assert.ok(stats.ticks>60&&stats.frontSamples>40);
  assert.ok(Number.isFinite(stats.minHull)&&stats.maxHull>0);
  assert.ok(stats.maxHullRate>.05&&stats.maxFrontRate>.05);
  if(!flat)assert.ok(Math.abs(stats.ambientJkg)>.1);
  results.push(stats);

  if(flat){
    const reverse=start();
    reverse.velocity.multiplyScalar(-1);
    reverse.position.y=-.04;
    reverse.inspectClearance=true;
    ride(reverse,1/360,0,false);
    assert.ok(reverse.clearance.hullM<0);
    assert.equal(reverse.clearance.rateDt,null);
    assert.equal(reverse.clearance.hullRateMps,null);
    assert.equal(reverse.clearance.frontCoverM,null);
    assert.equal(reverse.clearance.frontCoverRateMps,null);
    reverse.end='balance';
    ride(reverse,fixedStep,0,false);
    assert.equal(reverse.clearance,null);
  }
}
console.log(JSON.stringify(results,null,2));
