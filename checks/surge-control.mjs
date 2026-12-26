import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const forced=process.argv[2];
assert([undefined,'0','1'].includes(forced));
globalThis.location={search:forced===undefined?'':'?surge='+forced};
const {breaks,setBreak}=await import('../breaks.js');
const {selectCrest}=await import('../approach.js');
const {getSetup,defaultSetup,setSetup,recordSuffix}=await import('../conditions.js');
const {surgeActive}=await import('../surge-option.js');
const {plunge}=await import('../plunge.js');
const {swell}=await import('../swell.js');
const mav=breaks.find(b=>b.id==='mavericks');
const pipeline=breaks.find(b=>b.id==='pipeline');
const tick=8.20001;
const change=highSplash=>setSetup({...defaultSetup(mav),startOutside:false,highSplash,varySwell:true});

function read(stage='ride',t=tick){
  const result=plunge({...swell(t,25),stage});
  const hash=createHash('sha256');
  for(const source of [result.frame.grid,result.frame.risers]){
    if(source)hash.update(Buffer.from(source.buffer,source.byteOffset,source.byteLength));
  }
  return {nx:result.mesh.nx,puffs:result.frame.risers?.length??0,hash:hash.digest('hex')};
}

setBreak(mav.index);
assert.equal(getSetup().highSplash,false);
const results=[];
for(const setting of [false,true,false,true]){
  change(setting);
  const effective=forced===undefined?setting:forced==='1';
  assert.equal(getSetup().highSplash,setting,'saved preference remains independent from URL');
  assert.equal(surgeActive(mav),effective);
  assert(recordSuffix(true).includes('swell-varied'));
  assert.equal(recordSuffix(true).includes('_surge'),effective);
  selectCrest(mav,1949);
  const ride=read();
  assert.equal(ride.nx,effective?96:64);
  assert.equal(ride.puffs>0,effective);
  read('preview');
  read('ride',10.25001);
  assert.deepEqual(read(),ride);
  selectCrest(mav,4029);
  assert.notEqual(read().hash,ride.hash);
  selectCrest(mav,1949);
  assert.deepEqual(read(),ride);
  results.push(ride);
}
assert.deepEqual(results[0],results[2]);
assert.deepEqual(results[1],results[3]);
assert.equal(results[0].hash===results[1].hash,forced!==undefined);
setBreak(pipeline.index);
assert.equal(getSetup().highSplash,undefined);
assert.equal(surgeActive(pipeline),false);
assert(!recordSuffix().includes('_surge'));
assert.equal(read().nx,64);
assert.equal(read().puffs,0);
console.log(JSON.stringify({forced:forced??null,results}));
