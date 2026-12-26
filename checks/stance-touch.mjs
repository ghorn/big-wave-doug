import assert from 'node:assert/strict';
import {makeStanceTouch,plantedBoardThumb} from '../stance-touch.js';
import {footTarget} from '../deck-space.js';

for(const simulationFoot of [-1,1]){
  for(const handedness of [-1,1]){
    const feet=simulationFoot*handedness;
    const lead=footTarget(1,feet).x>footTarget(-1,feet).x?'right':'left';
    assert.equal(plantedBoardThumb({footSide:simulationFoot,handedness}),lead);
  }
}
const state=(footSide,wingSide=-1)=>({footSide,wingSide,footTarget:-1,handedness:1});
const control=(active=false,neutral=true)=>({active,neutral});
const free=control(),centered=control(true),pressed=control(true,false);
const mode=makeStanceTouch();
const step=(feet,board=free,wing=free,enabled=true)=>mode.update(enabled,state(feet),board,wing);
assert.equal(step(1),'right');
for(const intermediate of [.99,.20,0,-.25,-.99])assert.equal(step(intermediate,pressed,pressed),'right');
assert.equal(mode.exchanged,false);
assert.equal(step(-1,pressed,pressed),'left');
assert.equal(mode.exchanged,true);
assert.equal(step(-1,pressed,pressed),'left');
assert.equal(mode.exchanged,false);
assert.equal(step(1,pressed),'left');
assert.equal(mode.pending,'right');
assert.equal(step(1,centered),'right');
assert.equal(mode.pending,null);
assert.equal(mode.exchanged,true);
assert.equal(step(-1,free,pressed),'right');
assert.equal(step(-.61,free,pressed),'right');
assert.equal(mode.pending,null);
assert.equal(step(1,free,pressed),'right');
assert.equal(step(-1,free,pressed),'right');
assert.equal(step(-1),'left');
assert.equal(step(1,pressed,pressed,false),null);
assert.equal(mode.pending,null);
assert.equal(step(1),'right');
console.log('Anatomical reflection, planted foot confirmation, reversal, two-thumb and centered/released one-thumb handoffs passed.');

// Run an actual native jibe and back. Hand-side confirmation and the
// target step both occur before the anatomically planted side changes.
const {wasm}=await import('../native.js');
const out=new Float64Array(wasm.memory.buffer,wasm.foil_ptr(),8);
let turnState=[1,0,1,0,1,1,0,1];
for(const requested of [-1,1]){
  const thumb=requested>0?'right':'left';
  const previous=requested>0?'left':'right';
  const router=makeStanceTouch();
  assert.equal(router.update(true,state(-requested),pressed,pressed),previous);
  let handsAt=null,targetAt=null,feetAt=null;
  for(let i=1;i<=480;i++){
    const [wingSide,changeTime,travel,flag,footSide,target,wait,grip]=turnState;
    wasm.foil_transfer(1/120,-requested*.82,12,9*requested,true,false,
      wingSide,changeTime,travel,flag,footSide,target,wait,true,grip);
    turnState=Array.from(out);
    if(turnState[0]===requested)handsAt??=i;
    if(turnState[5]===requested)targetAt??=i;
    const side=router.update(true,state(turnState[4],turnState[0]),pressed,pressed);
    if(side===thumb){feetAt=i;break;}
  }
  assert(handsAt!==null&&targetAt>handsAt&&feetAt>targetAt);
  console.log({requested,handsAt,targetAt,feetAt});
}
