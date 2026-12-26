// Complement air-turn.mjs without changing its original trajectory gate.
// Steering can move the COM via immersed fins before the hull carries load.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {setSetup,presets} from '../conditions.js';
import {releaseTow} from '../equipment.js';
import {energy} from '../dynamics.js';
import {softRail,assistedRail} from '../steering.js';

const dt=1/120,deg=180/Math.PI;
const pick=id=>setBreak(breaks.find(b=>b.id===id).index);
const state=s=>({p:s.position.clone(),v:s.velocity.clone(),omega:s.angular});
const measured=s=>energy(s.position,s.velocity,s);

const site=pick('crissy');
setSetup({gear:'surf',launch:'tow',weather:{...presets(site)[0].weather,wind:0,waves:0,current:0}},true);
function drop(input){
  const s=makeRide(false,locals[3]);
  releaseTow(s);
  s.turn=-17/deg;
  s.position.y=s.keel=s.gap=1;
  s.velocity.set(10,0,0);
  s.vx=10;s.va=0;
  const dry=[],start=measured(s);
  let work=0,finWork=0,wet=0;
  for(let i=0;i<90&&!s.end;i++){
    const angle=s.turn*deg,omega=s.angular;
    ride(s,dt,i<46?input*softRail:0,false);
    work+=Object.values(s.work).reduce((a,b)=>a+b,0);
    assert(Math.abs(measured(s)-start-work)<1e-7);
    if(s.rawLoad){
      assert(dry.length&&wet,'expected dry then fin-only entry before hull load');
      console.log('drop',input,{dry:dry.length,finOnly:wet,finWork,angle,slip:s.slip});
      return {dry,angle,slip:s.slip};
    }
    assert(!s.railWet&&!s.jetWet);
    if(!s.finWet){
      assert(!wet&&!s.fin&&!s.side&&!s.angular);
      dry.push(state(s));
    }else{
      // A partially immersed fin opposes slip and acts aft of the COM.
      assert(s.finWet>0&&s.finWet<=1&&s.fin*s.slip<0);
      assert(Math.abs(s.side-s.fin)<1e-10&&s.fin*(s.angular-omega)<0);
      assert(s.work.slip+s.work.yaw<0,'wet fin must dissipate mechanical energy here');
      finWork+=s.work.slip+s.work.yaw;
      wet++;
    }
  }
  assert.fail('did not reach the water');
}
const straight=drop(0),correct=drop(1),wrong=drop(-1);
for(const attempt of [correct,wrong]){
  assert.deepEqual(attempt.dry,straight.dry,'changed COM or common spin while dry');
}
for(const key of ['angle','slip']){
  assert(Math.abs(correct[key])<Math.abs(straight[key])&&Math.abs(straight[key])<Math.abs(wrong[key]));
}

// Exercise the original Wedge case independently of the historical gate.
pick('wedge');
setSetup({gear:'surf',launch:'paddle',startOutside:false},true);
function launch(side){
  const s=makeRide(false,locals[3]),dry=[];
  function tick(dir=0,up=false,tap=false,down=false){
    const input=dir*(s.stand?softRail:1);
    ride(s,dt,assistedRail(s,input,up,down),up,tap,down);
  }
  for(let i=0;i<863;i++)tick(0,true,i===618);
  for(let i=0;i<120;i++)tick(1,true,false,true);
  for(let i=0;i<960&&s.distance<62&&!s.end;i++)tick(0,true);
  for(let i=0;i<390&&!s.win&&!s.end;i++)tick(1);
  assert.equal(s.win?.kind,'launch');
  let turn;
  for(let i=0;i<360&&!s.end;i++){
    tick(i>=32&&i<100?side:0);
    if(i<200){
      assert(!s.rawLoad&&!s.finWet&&!s.railWet&&!s.jetWet);
      dry.push(state(s));
      turn=s.turn;
    }
  }
  assert.equal(dry.length,200);
  assert.equal(s.win?.kind,'launch');
  assert.equal(s.cause?.kind,'impact');
  console.log('Wedge',side,{heading:turn*deg,impact:s.cause.value});
  return {dry,turn};
}
const base=launch(0);
for(const sign of [-1,1]){
  const trial=launch(sign);
  assert.deepEqual(trial.dry,base.dry);
  const yaw=sign*(trial.turn-base.turn);
  assert(yaw>0&&yaw<Math.PI/2);
}
