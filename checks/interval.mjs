// Live set handoffs and replay through ordinary keyboard input.
import assert from 'node:assert/strict';
import {arrival,incidentPeriod} from '../arrival.js';
import {breaks,setBreak,waveSpeed} from '../breaks.js';
import {fixedStep as dt,simulationHz} from '../clock.js';
import {defaultSetup,recordSuffix,setSetup} from '../conditions.js';
import {g} from '../draft.js';
import {locals} from '../lineup.js';
import {rideTape} from '../replay.js';
import {makeRide,ride} from '../ride.js';
import {runout,section} from '../shape.js';
import {assistedRail,softRail} from '../steering.js';

const tau=2*Math.PI;
const tick=t=>Math.round(t*simulationHz);
function close(a,b,tolerance,message){
  assert(Math.abs(a-b)<=tolerance,`${message}: ${a} vs ${b}`);
}
for(const period of new Set(Object.values(incidentPeriod))){
  const varied=Array.from({length:101},(_,n)=>arrival(period,n,true));
  const repeats=varied.map((_,n)=>arrival(period,n,true));
  assert.deepEqual(repeats,varied);
  assert.equal(varied[0],0);
  for(let n=1;n<varied.length;n++){
    const regular=arrival(period,n,false);
    assert.equal(regular,period*n);
    const phase=tau*varied[n]/period;
    const delta=varied[n]-varied[n-1];
    assert(delta>0);
    assert(Math.abs(phase-tau*n)<.5);
    const slope=Math.sin(phase)+.2*Math.sin(.8*phase)+.2034*Math.sin(1.13*phase);
    close(slope,0,2e-12,'crest stationary point');
    const curvature=Math.cos(phase)+.16*Math.cos(.8*phase)+.229842*Math.cos(1.13*phase);
    assert(curvature>0,'arrival must select a crest');
  }
  const gaps=varied.slice(1).map((t,n)=>t-varied[n]);
  assert(Math.max(...gaps)-Math.min(...gaps)>dt,'varied intervals must vary');
}

const ranges=(i,from,to)=>i>=from&&i<to;
function take(s){
  const w=s.wake,last=w.history[(w.i+w.history.length-1)%w.history.length];
  return [s.series,s.t,s.elapsed,s.lead,s.waveOffset,s.previousInterval,s.nextInterval,
    ...s.position.toArray(),...s.velocity.toArray(),s.a,s.va,s.turn,s.stand,s.stage,
    s.load,s.caughtAt,s.distance,s.completedAt,s.lastWave,s.setDistance,s.longestWave,
    w.i,w.count,last];
}
function cadenceIs(site,s,baseLead){
  const T=incidentPeriod[site.id],i=s.series-1;
  const at=n=>arrival(T,n,s.varied);
  close(s.waveOffset,at(i),1e-10,'cumulative interval');
  close(s.nextInterval,at(i+1)-at(i),1e-10,'next gap');
  close(s.previousInterval,i?at(i)-at(i-1):0,1e-10,'previous gap');
  close(s.lead,baseLead+s.waveOffset,1e-10,'chart origin');
  close(s.t-1,s.elapsed-s.lead,1e-10,'local wave clock');
}
function run({name,id,rider,varied=false,keys,until,lastMember=2,makeSplit=false}){
  const site=setBreak(breaks.find(b=>b.id===id).index);
  const local=locals.find(b=>b.name===rider);
  const setup={...defaultSetup(site),gear:'surf',launch:'paddle'};
  setSetup({...setup,varied:true},true);
  const solo=recordSuffix(),disabled=makeRide(false,local);
  assert.equal(disabled.series,0);
  assert.equal(disabled.varied,false);
  setSetup({...setup,sets:true,varied:false},true);
  const regular=recordSuffix();
  assert.notEqual(regular,solo);
  setSetup({...setup,sets:true,varied},true);
  if(varied)assert.notEqual(recordSuffix(),regular);
  const s=makeRide(false,local),tape=rideTape(until+1);
  const baseLead=s.lead,events=[],catches=[],states=[];
  assert.equal(s.series,1);
  assert.equal(s.varied,varied);
  cadenceIs(site,s,baseLead);
  let duration=0,longestSupport=0,support=0;
  tape.reset(s);
  states.push(take(s));
  for(let i=0;i<tick(until);i++){
    const [up,rail,tap,back=false]=keys(i,s);
    const previous=s.series,wasCaught=s.caughtAt,oldGap=s.nextInterval,oldLead=s.lead;
    const p=s.position.clone(),v=s.velocity.clone();
    const w=s.wake,n=w.history.length,old=w.history[(w.i+n-1)%n];
    const command=rail*(s.stand?softRail:1);
    tape.record(s,command,up,tap,back,false);
    ride(s,dt,assistedRail(s,command,up,back),up,tap,back);
    tape.commit(s);
    states.push(take(s));
    assert(Number.isFinite(s.position.lengthSq()+s.velocity.lengthSq()+s.a),name);
    assert(!s.end,`${name}: ${s.end} on wave ${s.series}`);
    if(!wasCaught&&s.caughtAt)catches.push({wave:s.series,t:s.caughtAt});
    if(s.series!==previous){
      assert.equal(s.series,previous+1,name);
      assert(!s.backside&&!s.caughtAt&&!s.completedAt,name);
      cadenceIs(site,s,baseLead);
      close(s.previousInterval,oldGap,1e-10,'handoff consumed one gap');
      close(s.lead-oldLead,oldGap,1e-10,'handoff changed local chart only');
      const {clear,tail,caught}=s.lastWave;
      assert.equal(caught,0,`${name}: skipped wave was caught`);
      assert(clear>=0&&clear<=10&&tail<=.006,name);
      const z=s.position.z-waveSpeed(site)*(s.elapsed-s.lead);
      close(z,runout(s.a,section(0,s,true)),1e-6,'new chart projects to the same point');
      const dv=s.velocity.distanceTo(v),error=p.addScaledVector(v,dt).distanceTo(s.position);
      assert(dv<.25&&error<.005,`${name}: handoff advanced the board discontinuously`);
      assert(w.count>180&&old?.rear,name);
      const next=w.history[(w.i+n-2)%n];
      assert(!next.rear,name);
      close(next.t,old.t-oldGap,1e-8,'wake timestamp follows handoff spacing');
      events.push({at:i+1,member:s.series,dv,error,gap:oldGap});
    }
    const stable=s.series===2&&s.stand>=.94&&s.rawLoad>.2*g&&s.railWet>.02
      &&s.gap<.055&&!s.kick&&!s.inverted;
    support=stable?support+dt:0;
    longestSupport=Math.max(support,longestSupport);
    duration=s.elapsed;
    if(!makeSplit&&s.series===lastMember&&i+1>=events.at(-1)?.at+tick(.5))break;
  }
  assert.equal(s.series,lastMember,name);
  assert.equal(events.length,lastMember-1,name);
  if(makeSplit){
    assert.equal(catches.length,1,name);
    assert.equal(catches[0].wave,2,name);
    assert(s.completedAt>catches[0].t&&s.distance>=s.target,name);
    assert(s.stand>=.94&&longestSupport>=3,`${name}: no sustained wave-two ride`);
  }else{
    assert.equal(catches.length,0,name);
    assert.equal(s.stand,0,name);
    if(varied)assert(Math.abs(events[1].gap-events[0].gap)>dt,'third wave reused the first gap');
  }
  let seen=0;
  for(const handoff of events){
    const first=handoff.at-tick(.5),last=handoff.at+tick(.5);
    for(let i=first;i<=last;i++){
      const frame=tape.seek(i);
      assert.equal(frame.tick,i);
      assert.deepEqual(take(frame.state),states[i],`${name} replay at tick ${i}`);
      seen++;
    }
    // Seek forward into the new wave, then back across the seam.
    assert.deepEqual(take(tape.seek(first,tape.seek(last)).state),states[first]);
  }
  console.log({name,duration,events,catches,stood:longestSupport,split:s.completedAt,distance:s.distance,replay:seen});
}

// Fixed normal-key fixtures. Catches, splits and handoffs are outcomes,
// checked in order and against physical bounds rather than exact ticks.
function fixed(prep,rail,up,pop,left,end){
  return i=>[i<prep||i>=up,i<prep?rail:ranges(i,left,end)?1:0,i===pop];
}
run({name:'Black’s Fabriel wave two',id:'blacks',rider:'Fabriel',until:42,makeSplit:true,
  keys:fixed(840,1,1884,2293,2456,2576)});
run({name:'Black’s Doug wave two',id:'blacks',rider:'Uncle Doug',until:42,makeSplit:true,
  keys:fixed(600,-1,2158,2478,2641,2761)});
run({name:'Pipeline Laird wave two',id:'pipeline',rider:'Old Fat Laird',until:38,makeSplit:true,
  keys:fixed(582,1,2497,2722,2763,2913)});

run({name:'Swami’s varied wave two',id:'swamis',rider:'Uncle Doug',varied:true,until:44,makeSplit:true,
  keys:(i,s)=>{
    const phase=s.series===1?s.nextInterval-incidentPeriod.swamis:s.waveOffset-incidentPeriod.swamis;
    const take=from=>tick(from+phase);
    const up=i>=tick(7),turn=ranges(i,take(25.8),take(26.85));
    const rail=Number(ranges(i,take(15.5),take(18)))-Number(ranges(i,tick(7),tick(10))||turn);
    return [up,rail,i===take(24.65),turn&&i<take(26.6)];
  }});
run({name:'Swami’s varied wave three',id:'swamis',rider:'Uncle Doug',varied:true,until:38,lastMember:3,
  keys:i=>{
    const up=ranges(i,tick(16),tick(20));
    return [up,Number(up),false];
  }});
