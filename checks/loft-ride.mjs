import assert from 'node:assert/strict';
globalThis.location={search:'?sectional'};
const {breaks,setBreak}=await import('../breaks.js');
const {makeRide,ride}=await import('../ride.js');
const {recordSuffix,defaultSetup,setSetup}=await import('../conditions.js');
const {fixedStep}=await import('../clock.js');
const {locals}=await import('../lineup.js');
const local=locals.find(r=>r.name==='Fabriel');
for(const id of ['wedge','pipeline','mavericks']){
  const spot=setBreak(breaks.find(b=>b.id===id).index);
  for(const gear of ['foil','surf']){
    setSetup({...defaultSetup(spot),gear,launch:'paddle'},true);
    const s=makeRide(false,local);
    assert.equal(s.sectional,gear==='surf');
    assert.equal(recordSuffix().includes('sectional'),s.sectional);
    let wet=0;
    for(let i=0;i<960&&!s.end;i++){
      ride(s,fixedStep,0,true,false,false);
      if(!s.sectional){assert.equal(s.waterplane,undefined);continue}
      assert(s.waterplane>=0&&Number.isFinite(s.waterplane));
      assert(s.displacement>=0&&Number.isFinite(s.displacement));
      assert(Math.abs(s.railRestoring)<=s.railLimit+1e-10);
      if(s.waterplane>0&&s.displacement>0&&s.buoyancy>0)wet++;
    }
    console.log(id,gear,wet);
    if(s.sectional)assert(wet>0);
  }
}
