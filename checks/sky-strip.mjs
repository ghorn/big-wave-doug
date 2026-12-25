// Check the strip approximation against the full native inner surface.
// The sky is diffuse and the receiver is horizontal. This is a test of
// projected solid angle, independent of artistic extinction and exposure.
import assert from 'node:assert/strict';
import {breaks,setBreak} from '../breaks.js';
import {swell} from '../swell.js';
import {makeFoam} from '../foam.js';
import {plunge} from '../plunge.js';
import {wasm} from '../native.js';
import {sprayState} from '../spray-state.js';
const width=wasm.sea_width(),N=width*184;
const scope=(ptr,n)=>new Float32Array(wasm.memory.buffer,ptr,n);
const field=scope(wasm.sea_field(),N*4),pos=scope(wasm.sea_xyz(),N*3);
const cap=scope(wasm.sea_cap(),N*2),skin=scope(wasm.sea_skin(),width*12);
function fraction(list,y,z){
  let lo=1,hi=-1,top=0;
  for(const [py,pz] of list){
    const a=Math.max(py-y,0),b=pz-z;
    const s=b/Math.max(.01,Math.hypot(a,b));
    if(s<lo)lo=s;
    if(s>hi)hi=s;
    if(a>top)top=a;
  }
  return top<.1?0:(hi-lo)/2;
}
const errors=[];
let samples=0,clear=0;
for(const id of ['wedge','pipeline','mavericks','teahupoo','swamis','nazare']){
  setBreak(breaks.find(x=>x.id===id).index);
  const {prepare,region}=makeFoam();
  for(const t of [5,10,13,16]){
    const w=swell(t,-swell(t,0).pocket),m=plunge(w)?.mesh||{a:0,b:0,leftA:0,leftB:0,nx:0,f:0};
    prepare(w);sprayState(w);
    wasm.sea_build(w.t,w.developed,id==='nazare',region.meshPtr,region.offset,m.a,m.b,m.leftA,m.leftB,m.nx,m.f);
    for(let i=0;i<width;i+=3){
      const tip=i+122*width,end=4*(i+width),mid=end+4*width;
      if(skin[mid+2]===0){
        clear++;
        assert.equal(skin[end],0);
        continue;
      }
      assert.notEqual(id,'nazare');
      assert.equal(skin[end+2],pos[tip*3+1]);
      assert.equal(skin[end+3],pos[tip*3+2]);
      assert.equal(skin[mid+2],cap[(i+138*width)*2+1]);
      const root=[skin[end],skin[end+1]],nose=[skin[end+2],skin[end+3]];
      const proxy=[root,[skin[mid],skin[mid+1]],nose];
      const all=[root];
      for(let k=tip;k>=i&&field[4*k]>Math.PI;k-=width)all.push([pos[3*k+1],pos[3*k+2]]);
      if(all.length<4)continue;
      for(let j=36;j<114;j+=5){
        const k=i+j*width;
        if(field[4*k]>2.35)continue;
        const y=pos[k*3+1],z=pos[k*3+2],f=fraction(proxy,y,z);
        assert(f>=0&&f<=1);
        if(f>.05)samples++;
        errors.push(Math.abs(f-fraction(all,y,z)));
      }
    }
  }
}
errors.sort((a,b)=>a-b);
const mean=errors.reduce((a,b)=>a+b,0)/errors.length,p99=errors[Math.floor(.99*errors.length)];
console.log({clear,samples,count:errors.length,mean,p99,worst:errors.at(-1)});
assert(clear>0&&samples>100&&mean<.02&&p99<.10);
