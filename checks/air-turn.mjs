// Controlled drop on flat water. Vary only steering while airborne.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {locals} from '../lineup.js';
import {makeRide,ride} from '../ride.js';
import {setSetup,presets} from '../conditions.js';
import {releaseTow} from '../equipment.js';
import {energy} from '../dynamics.js';
import {softRail,assistedRail} from '../steering.js';

const site=setBreak(breaks.find(b=>b.id==='crissy').index);
setSetup({gear:'surf',launch:'tow',weather:{...presets(site)[0].weather,wind:0,waves:0,current:0}},true);
const deg=180/Math.PI;
function landing(input){
  const s=makeRide(false,locals[3]);
  releaseTow(s);
  s.turn=-17/deg;
  s.position.y=s.keel=s.gap=1;
  s.velocity.set(10,0,0);
  s.vx=10;s.va=0;
  const start=energy(s.position,s.velocity,s);
  let work=0,previous,contact;
  for(let i=0;i<90&&!s.end;i++){
    const steering=i<46?input*softRail:0;
    ride(s,1/120,steering,false);
    if(s.rawLoad&&!contact)contact={...previous,slip:s.slip};
    if(!contact){
      work+=Object.values(s.work).reduce((a,b)=>a+b,0);
      assert(Math.abs(energy(s.position,s.velocity,s)-start-work)<1e-7);
      previous={angle:s.turn*deg,twist:(s.airTwist||0)*deg,omega:s.angular,
        pos:s.position.toArray(),vel:s.velocity.toArray()};
    }
  }
  assert(contact);
  console.log('drop',input,contact.angle,contact.twist,contact.slip,s.end);
  return contact;
}
const straight=landing(0),correct=landing(1),wrong=landing(-1);
for(const b of [correct,wrong]){
  assert.deepEqual(b.pos,straight.pos);
  assert.deepEqual(b.vel,straight.vel);
  assert.equal(b.omega,straight.omega);
}
assert(Math.abs(correct.angle)<Math.abs(straight.angle)&&Math.abs(straight.angle)<Math.abs(wrong.angle));
assert(Math.abs(correct.slip)<Math.abs(straight.slip)&&Math.abs(straight.slip)<Math.abs(wrong.slip));

// Repeat the deliberate Wedge exit, with and without a steering pulse
// after clearance. Compare before landing, then let actual impacts decide.
setBreak(breaks.find(b=>b.id==='wedge').index);
function launch(side){
  const s=makeRide(false,locals[3]);
  function tick(dir=0,up=false,tap=false,down=false){
    const input=dir*(s.stand?softRail:1);
    ride(s,1/120,assistedRail(s,input,up,down),up,tap,down);
  }
  for(let i=0;i<863;i++)tick(0,true,i===618);
  for(let i=0;i<120;i++)tick(1,true,false,true);
  for(let i=0;i<960&&s.distance<62&&!s.end;i++)tick(0,true);
  for(let i=0;i<390&&!s.win&&!s.end;i++)tick(1);
  assert.equal(s.win?.kind,'launch');
  const log=[];
  for(let i=0;i<360&&!s.end;i++){
    tick(i>=32&&i<100?side:0);
    if(i<200){
      assert(!s.rawLoad);
      log.push({p:s.position.clone(),v:s.velocity.clone(),turn:s.turn,rate:s.angular});
    }
  }
  assert.equal(s.win.kind,'launch');
  assert.equal(s.cause.kind,'impact');
  console.log('Wedge',side,'heading at +1.67 s',log.at(-1).turn*deg,'landing m/s',s.cause.value);
  return log;
}
const base=launch(0);
for(const side of [-1,1]){
  const result=launch(side);
  assert.equal(result.length,base.length);
  result.forEach((b,i)=>{
    assert.deepEqual(b.p,base[i].p);
    assert.deepEqual(b.v,base[i].v);
    assert.equal(b.rate,base[i].rate);
  });
  const change=side*(result.at(-1).turn-base.at(-1).turn);
  assert(change>0&&change<Math.PI/2);
}
