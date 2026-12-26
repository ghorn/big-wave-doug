// Independent actuator, force and replay checks. None are field calibration.
import assert from 'node:assert/strict';
import {wasm} from '../native.js';
import {ride,makeRide} from '../ride.js';
import {rideTape} from '../replay.js';
import {locals} from '../lineup.js';
import {breaks,setBreak} from '../breaks.js';
import {setSetup,defaultSetup} from '../conditions.js';
import {assistedRail} from '../steering.js';
import {setSurfStance} from '../surf-stance.js';
import {fixedStep} from '../clock.js';

const close=(a,b,msg)=>assert(Math.abs(a-b)<1e-8,msg+' '+a+' '+b);
const data=new Float64Array(wasm.memory.buffer,wasm.foil_ptr(),32);
function force(cant,side,flag=false,slide=0){
  data.set([6,0,0,1,0,0,0,0,1,0,1,0]);
  wasm.foil_aero_control(side*Math.PI/2,11,90,1,flag,0,.75,side,1,
    0,0,0,0,0,0,0,5.4,0,slide,cant);
  const [x,y,z,stroke,drag]=data.subarray(5,10);
  const speed=Math.hypot(6+slide,11);
  close(drag,(-(6+slide)*x+11*side*z)/speed,'flow projection');
  close(stroke,-slide*x,'slide work');
  if(flag)close(drag,.5*1.225*.17*speed*speed,'flag drag');
  return {x,y,z,drag,total:Math.hypot(x,y,z)};
}
for(const side of [-1,1]){
  const [low,base,high]=[-.18,0,.3].map(c=>force(c,side));
  for(const sample of [low,high]){
    close(sample.total,base.total,'same air load');
    close(sample.drag,base.drag,'same profile and induced drag');
  }
  assert(low.x>base.x&&base.x>high.x&&low.y<base.y&&base.y<high.y);
  console.log('drive/support N',side,...[low,base,high].map(f=>[f.x,f.y].map(v=>v.toFixed(2))));
  for(const rate of [-1,0,1])force(0,side,true,rate);
}

const digest=s=>JSON.stringify([s.position,s.velocity,s.turn,s.angular,s.edge,s.trim,s.legExtension,
  s.waistYaw,s.surfHip,s.surfStance,s.leanError,s.leanTarget,s.leanMoment,s.leanRate,s.cant,s.rigShift,s.rigRate,
  s.sheeting,s.footSide,s.flagged,s.stand,s.end]);
let peak=0,readings=0,seeks=0;
for(const style of ['lean','sweep','assist','twist','feet']){
  const surf=style==='twist'||style==='feet';
  const site=setBreak(breaks.find(b=>b.id===(surf?'wedge':'third')).index);
  setSetup({...defaultSetup(site),startOutside:false},true);
  const s=makeRide(false,locals.find(r=>r.name==='Uncle Doug'));
  s.inspectFluidBudget=!surf;
  const tape=rideTape(10),actual=[digest(s)];
  tape.reset(s);
  let active=0;
  for(let i=0;i<(surf?1040:700)&&!s.end;i++){
    const input=i>(surf?682:320)&&i<(surf?880:560);
    const x=input?.61*Math.cos(i*.043):0;
    const y=input?.4*Math.sin(i*.062):0;
    if(surf){
      if(s.wantStand)setSurfStance(s,x,y,.8*x,.65*y,style==='twist');
    }else{
      s.pitchStick=y;
      if(style==='lean')s.bodyStick=x;
      if(style==='sweep')s.sweepStick=x;
      if(style==='assist')s.cantStick=x;
      if(i===515)s.flagged=true;
    }
    const command=surf?0:x*.35,up=surf&&i<=682,back=surf?false:.65,toggle=surf&&i===618;
    tape.record(s,command,up,toggle,back,false);
    ride(s,fixedStep,assistedRail(s,command,up,back),up,toggle,back);
    if(surf?Math.abs(style==='twist'?s.waistYaw:s.surfHip)>.002:
      Math.abs(style==='assist'?s.cant:style==='lean'?s.leanError:s.rigShift)>.002)active++;
    for(const row of s.fluidBudget||[]){
      const b=row.air;
      if(!b)continue;
      const residual=b.wingWorldTranslationWkg+b.wingLossWkg+b.sailAppliedYawWkg-b.wingAmbientWkg-b.wingStrokeWkg+b.wingLegWkg;
      assert(Number.isFinite(residual)&&b.wingLossWkg>=-1e-8);
      peak=Math.max(peak,Math.abs(residual));readings++;
    }
    if(s.fluidBudget)s.fluidBudget.length=0;
    tape.commit(s);actual.push(digest(s));
  }
  assert(active>60,style+' active samples '+active);
  for(let k=tape.last;k>=tape.first;k-=29){
    assert.equal(digest(tape.seek(k).state),actual[k],style+' rewind '+k);
    seeks++;
  }
  console.log(style,{active,ticks:tape.last,end:s.end});
}
console.log({peak,readings,seeks});
assert(readings>=1500&&peak<1e-7);
