// Exercises the real table upload and the production cross-section API.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {wasm} from '../native.js';
import {section} from '../shape.js';
import {swell} from '../swell.js';
import {approach} from '../approach.js';
import {applyRidge,offshoreRidge} from '../ridge.js';
import {ridgeTransects} from '../ridge-transects.js';

const mav=breaks.find(b=>b.id==='mavericks'),idx=mav.index;
const weak=breaks.find(b=>b.id==='blacks').index;
const first=-360,dx=3;
setBreak(idx);
const sample=(x,t,origin=0)=>section(x-origin,swell(t,origin),true);
const game=sample(20,8);
const bank=approach(mav);
const native=new Float64Array(wasm.memory.buffer,wasm.approach_ptr(idx),bank.length);
const restore=native.slice();
const base=[];
for(let u=-360;u<=360;u+=3)base.push(sample(u,8));
assert.throws(()=>applyRidge(bank,first,dx,'unknown'),RangeError);
for(const mode of ['west','spread']){
  const curve=ridgeTransects[mode];
  const center=offshoreRidge(curve,0);
  assert.equal(center.amplitude,1);
  assert.equal(Math.abs(center.delay),0);
  const table=bank.slice();
  applyRidge(table,first,dx,mode);
  for(let j=0;j<table.length;j+=3){
    const x=first+dx*(j/3);
    if(!x||Math.abs(x)>=348)assert.deepEqual(table.slice(j,j+3),bank.slice(j,j+3));
    assert.equal(table[j+2],bank[j+2]);
    assert.ok(table[j+1]>0);
    if(Math.abs(x)<=180){
      const s=offshoreRidge(curve,Math.abs(x));
      assert.ok(Math.abs(table[j+1]/bank[j+1]-s.amplitude)<1e-10);
      assert.ok(Math.abs(table[j]-bank[j]-s.delay)<1e-10);
    }
  }
  const pin=offshoreRidge(curve,150);
  if(mode==='west'){
    assert.ok(Math.abs(pin.delay+.3096)<.001);
    assert.ok(Math.abs(pin.amplitude-.5311)<.001);
  }else assert.ok(pin.amplitude>.7&&pin.amplitude<.8);
  native.set(table);wasm.mavericks_incident(true);
  let samples=0,maxdelta=0,minH=Infinity;
  for(let t=-7;t<=23;t+=.5)for(let u=-354;u<=354;u+=2){
    const a=sample(u,t),b=sample(u,t,113);
    for(const f of ['h','shape','arc','shift','breaking','supply','edge']){
      assert.ok(Number.isFinite(a[f])&&Number.isFinite(b[f]));
      maxdelta=Math.max(maxdelta,Math.abs(a[f]-b[f]));
    }
    assert.ok(a.h>0&&a.supply>0);
    minH=Math.min(minH,a.h);samples++;
  }
  assert.ok(maxdelta<1e-9);
  // Near the takeoff and in the far-field continuation. Local shelf
  // and ledges survive, the broad shoulder fade must be applied once.
  for(const u of [0,48,90,120,150,354,-354]){
    const j=(u-first)/dx;
    const ratio=sample(u,8).supply/base[j].supply;
    if(Math.abs(u)>=354){assert.equal(ratio,1);continue}
    const shelf=.94+.13*(Math.exp(-((u-25)**2/441))+.78*Math.exp(-((u-88)**2/400)))-.09*Math.exp(-((u-58)**2/225));
    const s=Math.max(0,Math.min(1,(u-117)/62));
    const old=shelf-.25*s*s*(3-2*s);
    assert.ok(Math.abs(ratio-offshoreRidge(curve,u).amplitude*shelf/old)<.001);
  }
  setBreak(weak);const a=sample(25,6);
  wasm.mavericks_incident(false);assert.deepEqual(sample(25,6),a);
  setBreak(idx);native.set(restore);assert.deepEqual(sample(20,8),game);
  console.log({mode,pin,minH,samples,maxdelta});
}
