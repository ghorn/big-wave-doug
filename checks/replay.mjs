// Re-run exact inputs through the production time step, including fractional
// thumb pressure, edge-triggered wing grabs, wet fins and a tow release.
import assert from 'node:assert/strict';
import {rideTape} from '../replay.js';
import {ride,makeRide} from '../ride.js';
import {locals} from '../lineup.js';
import {breaks,setBreak} from '../breaks.js';
import {defaultSetup,setSetup} from '../conditions.js';
import {releaseTow} from '../equipment.js';
import {assistedRail} from '../steering.js';
import {fixedStep} from '../clock.js';
import {bail} from '../bail.js';

for(const [id,rider,launch,gear] of [
  ['wedge',3,'paddle','surf'],['crissy',2,'wing','wing'],['jaws',1,'tow','surf'],
  ['mavericks',0,'paddle','foil'],['teahupoo',2,'paddle','surf']]){
  const site=setBreak(breaks.find(x=>x.id===id).index);
  const setup=defaultSetup(site);
  setSetup({...setup,gear,launch:gear==='wing'?setup.launch:launch});
  const s=makeRide(false,locals[rider]);
  const tape=rideTape(6);
  s.inspectForces=true;
  tape.reset(s);
  let visits=0;
  function key(i,s){
    if(s.wing){
      if(i===710||i===905){s.flagged=!s.flagged;s.grabPump=s.pullTime=s.strokeTime=0;s.backHeld=false}
      if(i===948)s.pullTime=.19;
    }
    if(s.tow&&i===723)releaseTow(s);
    const toggle=i===618&&!s.tow&&!s.wing;
    const power=s.wing?i%140<40?.38:false:true;
    const back=s.wing?i%140>90?.67:false:i>=863&&i<983;
    const steer=i>=863&&i<983?(id==='mavericks'?-.65:.65):0;
    const release=i===1667;
    s.bailHold=Math.max(0,i-1619)/48;
    return [steer,power,toggle,back,release];
  }
  const digest=s=>JSON.stringify([s.elapsed,s.position,s.velocity,s.turn,s.stand,s.t,s.angular,s.load,s.stability,
    s.forceSample,s.work,s.wake.i,s.wake.history[(s.wake.i+301)%384],s.footGap,s.end,s.cause,s.flagged,s.wingSide,s.flagHeading,s.flagHand,s.flagElevation,s.aimTarget,s.loadTarget,
    s.trim,s.towExit,s.rope,s.hand,s.win,s.completedAt,s.planing,s.apparentVector,s.legExtension,s.foilPitch,s.ventilation]);
  const match=[digest(s)];
  for(let i=0;i<1668&&!s.end;i++){
    const [command,power,toggle,back,release]=key(i,s);
    tape.record(s,command,power,toggle,back,release);
    ride(s,fixedStep,assistedRail(s,command,power,back),power,toggle,back);
    if(release)bail(s);
    tape.commit(s);match.push(digest(s));
  }
  assert(tape.first>0&&tape.last-tape.first>=720);
  const last=tape.last;
  let cursor;
  for(let i=tape.first;i<=last;i+=5){
    cursor=tape.seek(i,cursor);
    assert.equal(digest(cursor.state),match[i],id+' playback '+i);
    visits++;
  }
  for(let i=last;i>=tape.first;i-=17){
    assert.equal(digest(tape.seek(i).state),match[i],id+' backwards '+i);
    visits++;
  }
  const start=last-587;
  const p=tape.cut(start);
  assert.equal(tape.last,start);
  assert.equal(digest(p),match[start]);
  assert.equal(tape.seek(last).tick,start);
  for(let i=start;i<last;i++){
    const [command,power,toggle,back,release]=key(i,p);
    tape.record(p,command,power,toggle,back,release);
    ride(p,fixedStep,assistedRail(p,command,power,back),power,toggle,back);
    if(release)bail(p);
    tape.commit(p);
    assert.equal(digest(p),match[i+1],id+' resume '+i);
  }
  assert.equal(digest(s),match[last]);
  console.log(id,visits,'seeks,',last-start,'continued ticks match');
}
