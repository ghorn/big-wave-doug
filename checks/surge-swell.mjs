// Crest selection, transfer ledger and old-time seeks through the actual
// plunge cache. Run with: node checks/surge-swell.mjs [0|1] [bulk]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const surge=process.argv[2]!=='0',bulk=process.argv[3]==='bulk';
globalThis.location={search:'?surge='+Number(surge)+(bulk?'&bulk':'')};
const {breaks,setBreak}=await import('../breaks.js');
const {selectCrest,selectedCrest}=await import('../approach.js');
const {incidentCrest}=await import('../cross-swell.js');
const {plunge,HZ,dx}=await import('../plunge.js');
const {swell}=await import('../swell.js');
const mav=breaks.find(b=>b.id==='mavericks'),pipeline=breaks.find(b=>b.id==='pipeline');
const dt=1/HZ,scale=dt*dx,offset=.00001;
const clock=tick=>tick*dt+offset;
const read=(t,stage='ride',physics=false)=>plunge({...swell(t,25),stage},physics);
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);

function digest(w){
  const f=w.frame,h=createHash('sha256');
  for(const field of [f.grid,f.risers,f.pressure,f.spent,f.landed,f.mixed?.gas,f.mixed?.liquid]){
    if(field)h.update(bytes(field));
  }
  h.update(JSON.stringify([w.phase,f.left,f.time,f.sources,f.fans,f.incoming,f.returned,f.out,f.aloft,f.outZ,f.airZ]));
  return h.digest('hex');
}
const choose=id=>{setBreak(mav.index);selectCrest(mav,id);assert.equal(selectedCrest(mav),id);};
const initial=[1949,4029,1168,2989,679,2506];
const rows=[];
for(const id of initial){
  choose(id);
  let old,peak=0,out=0,witness,finish;
  for(let k=0;k<=28*HZ;k++){
    const w=read(clock(k));
    const frame=w.frame;
    const m=(old?.aloft??0)+frame.incoming-frame.landing-frame.returned-frame.out-frame.aloft;
    const p=(old?.airZ??0)+frame.inputZ-frame.gridZ-frame.outZ-frame.airZ;
    assert(Math.abs(m*scale)<1e-8&&Math.abs(p*scale)<1e-8,'packet budget code '+id);
    const data=frame.risers??[];
    assert(data.length%7===0);
    let volume=0;
    for(let i=0;i<data.length;i+=7){
      assert(data[i+3]>0&&data[i+4]>=.02&&Number.isFinite(data[i]+data[i+1]+data[i+2]+data[i+3]+data[i+4]+data[i+5]+data[i+6]));
      volume+=data[i+3];
    }
    if(surge)assert(volume<=frame.aloft*scale+1e-5);
    else assert(data.length===0);
    peak=Math.max(peak,volume);
    out+=frame.out*scale;
    if(k===164||k===205||k===356){
      const snap=digest(w);
      void w.mesh;
      assert.equal(digest(read(clock(k),'ride',true)),snap);
      if(k===164)witness=snap;
    }
    if(k===28*HZ)finish=digest(w);
    old=frame;
  }
  assert(out<1e-6&&old.aloft*scale<1e-6,'tested receiver should close before the end of its window '+id);
  assert.equal(read(clock(164)).mesh.nx,surge?96:64);
  assert.equal(digest(read(clock(164))),witness,'evicted frame must regenerate '+id);
  const preview=digest(read(clock(164),'preview'));
  assert.equal(digest(read(clock(164))),witness,'preview must preserve live history '+id);
  assert.equal(digest(read(clock(28*HZ))),finish,'forward after seek '+id);
  rows.push({id,peak,out,witness,preview});
}
assert(surge?rows.every(x=>x.peak>10):rows.every(x=>x.peak===0));
assert(new Set(rows.map(x=>x.witness)).size===rows.length);
const sequence=[initial[0],initial.at(-1),initial[0],null,initial[0]];
const codes=[];
for(const id of sequence){
  choose(id);
  codes.push(digest(read(clock(164))));
}
assert.equal(codes[0],codes[2]);
assert.equal(codes[2],codes[4]);
assert.notEqual(codes[0],codes[1]);
assert.notEqual(codes[0],codes[3]);
setBreak(pipeline.index);
assert.equal(read(clock(164)).mesh.nx,64);
assert(!read(clock(164)).frame.risers);
choose(initial[0]);
assert.equal(digest(read(clock(164))),codes[0]);
assert.equal(incidentCrest(initial[0]).length,282);
console.log(JSON.stringify({surge,bulk,exactRewind:true,exactSwitch:true,rows},null,2));
