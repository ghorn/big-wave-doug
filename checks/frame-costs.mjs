import assert from 'node:assert/strict';
import {cpuPhase,frameCosts,fpsMeter} from '../fps-meter.js';

let tick=0,calls=0;
const cost=frameCosts(()=>{calls++;return tick;});
const {other,simulation,water,spray,submit}=cpuPhase;
assert.equal(cost.enter(submit),-1);
cost.finish();
assert.equal(calls,0);
cost.start();
tick=2;
cost.enter(simulation);
tick=3;
const sim=cost.enter(spray);
assert.equal(sim,simulation);
tick=5;
cost.enter(sim);
tick=8;
cost.enter(water);
tick=9;
const preparation=cost.enter(submit);
assert.equal(preparation,water);
tick=13;
cost.enter(preparation);
tick=15;
cost.enter(other);
tick=16;
cost.finish();
assert.deepEqual(cost.read(),[4,3,2,4,3]);
assert.equal(cost.read(),null);
cost.start();
tick=20;
cost.finish();
cost.start();
tick=26;
cost.finish();
assert.deepEqual(cost.read(),[0,0,0,0,5]);
cost.start();
tick=30;
cost.enter(water);
cost.reset();
tick=5000;
cost.finish();
assert.equal(cost.read(),null);
assert.equal(cost.enter(water),-1);

const make=()=>({
  textContent:'—',hidden:true,attributes:new Map(),
  setAttribute(name,value){this.attributes.set(name,value);}
});
const labels=new Map(['#fpsValue','#fpsRange','#fpsCpuTotal','#fpsCpu-simulation',
  '#fpsCpu-water','#fpsCpu-spray','#fpsCpu-submit','#fpsCpu-other',
  '#fpsDetails','#fpsDetailsToggle','canvas'].map(id=>[id,make()]));
labels.get('canvas').getContext=()=>null;
const view={matchMedia:()=>({matches:false}),addEventListener(){},removeEventListener(){}};
const main={ownerDocument:{defaultView:view},querySelectorAll:()=>[]};
const panel={hidden:true,offsetWidth:0,closest:()=>main,querySelector:id=>labels.get(id)};
const previousObserver=globalThis.ResizeObserver;
const observed=new Set();
globalThis.ResizeObserver=class{
  observe(element){observed.add(element);}
  disconnect(){observed.clear();}
};
let renders=0;
const renderer={render(){renders++;return this;}};
const original=renderer.render;
try{
  const meter=fpsMeter(panel,make(),new URLSearchParams('fps=0'),renderer);
  assert.equal(renderer.render,original);
  assert.equal(meter.enabled,false);
  meter.toggle();
  assert(meter.enabled&&renderer.render!==original);
  const cpu=meter.frame(100,true);
  assert.equal(panel.hidden,false);
  assert(observed.has(panel));
  const details=labels.get('#fpsDetails'),disclosure=labels.get('#fpsDetailsToggle');
  assert(details.hidden);
  disclosure.onclick({detail:0});
  assert.equal(details.hidden,false);
  assert.equal(disclosure.attributes.get('aria-expanded'),'true');
  disclosure.onclick({detail:0});
  assert(details.hidden);
  assert.equal(disclosure.attributes.get('aria-expanded'),'false');
  assert.equal(renderer.render(),renderer);
  assert.equal(renders,1);
  cpu.finish();
  meter.frame(220,true).finish();
  assert.match(labels.get('#fpsCpuTotal').textContent,/^\d+\.\d$/);
  meter.frame(720,false);
  assert.equal(panel.hidden,true);
  assert.equal(observed.size,0);
  assert.equal(labels.get('#fpsCpuTotal').textContent,'—');
  assert.equal(labels.get('#fpsCpu-submit').textContent,'—');
  meter.toggle();
  assert.equal(renderer.render,original);
}finally{
  if(previousObserver===undefined)delete globalThis.ResizeObserver;
  else globalThis.ResizeObserver=previousObserver;
}
console.log('Exclusive CPU phases, nested render, frame averages, pause and opt-out passed.');
