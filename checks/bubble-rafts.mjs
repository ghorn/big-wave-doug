// With eddy entrainment disabled, the only optical source should be
// the simulated vent flux. Check the curved receiver independently.
import assert from 'node:assert/strict';
globalThis.location={search:'?bulk'};
const {breaks,setBreak}=await import('../breaks.js');
const {swell}=await import('../swell.js');
const {section,smooth}=await import('../shape.js');
const {plunge,layerWeight,layerZ}=await import('../plunge.js');
const {wasm}=await import('../native.js');
const {sprayState}=await import('../spray-state.js');
const {W,H,SCALE,BASE}=await import('../foam.js');
const field=new Float32Array(wasm.memory.buffer,wasm.foam_ptr()+W*H*16,4*W*H);
const R32=.002601347964142366;
let sampled=0,active=0,maxError=0,maximum=0,origins=0;
for(const id of ['wedge','mavericks','teahupoo','pipeline','blacks','jaws','swamis']){
  setBreak(breaks.find(s=>s.id===id).index);
  let moving=0;
  for(const t of [5.03,8.075,10.018,13.412,17.85,10.018]){
    const wave=swell(t,3.2-swell(t,0).pocket);
    const water=plunge(wave);
    if(!water)continue;
    const m=water.mesh;
    if(m.leftA!==m.leftB)origins++;
    sprayState(wave);
    const offset=-31.287,dt=t<9?1/90:1/60;
    wasm.foam_step(0,0,0,0,offset,0,dt,true,m.nx,m.leftA,m.leftB,m.f);
    // Constant source over dt, one decay with no duplicate rise delay.
    const release=-Math.expm1(-dt/1.6)*1.6*.9*.75/R32;
    for(let i=1;i<W-1;i+=3){
      const d=offset+i/SCALE,x=d-wave.pocket,r=section(x,wave);
      let last=0;
      for(let j=0;j<H;j++){
        const k=(j*W+i)*4,actual=field[k+2],a=(j/SCALE-BASE)/7;
        if(a>=1.6){assert.equal(actual,0);continue}
        const z=layerZ(a,r),metric=(last-z)*SCALE;
        last=z;
        const rise=a>0?r.h*Math.sin(a)/7:0;
        const G=water.mixedColumn(wave.travel+x,z).gas;
        const area=metric>0?G*layerWeight(a)*metric/Math.hypot(metric,rise):0;
        const edge=smooth(Math.min(i,W-1-i)/15)*smooth(j/12);
        const expected=release*area*edge;
        assert(actual>=0);
        maxError=Math.max(maxError,Math.abs(actual-expected));
        maximum=Math.max(maximum,actual);
        if(expected>1e-5){moving++;active++}
        sampled++;
      }
    }
  }
  console.log(id,moving);
}
wasm.foam_step(0,0,0,0,0,0,1/60,true,0,0,0,0);
for(let i=2;i<field.length;i+=4)assert.equal(field[i],0);
console.log({sampled,active,maximum,maxError,origins});
assert(active>0&&origins>0&&maxError<1e-6);
