import assert from 'node:assert/strict';
globalThis.location={search:'?windage=body'};
const {riderAir,releaseTow}=await import('../equipment.js');
const {knot,setSetup,defaultSetup,recordSuffix}=await import('../conditions.js');
const {breaks,setBreak}=await import('../breaks.js');
const {locals}=await import('../lineup.js');
const {makeRide,ride}=await import('../ride.js');
const {fixedStep:dt}=await import('../clock.js');
const {energy}=await import('../dynamics.js');
const {Vector3:V}=await import('../vendor/three.module.min.js');

const s0={stand:1,board:{kg:90},weather:{wind:0,angle:0},riderWind:'body'};
const air=(v,s=s0,d=null)=>riderAir(s,new V(),v,0,d);
const v=new V(16,-3,-4),p=air(v);
assert(p.load.dot(v)<0);
assert(Math.abs(p.load.length()*90-.5*1.225*.38*v.lengthSq())<1e-12);
assert.equal(air(new V()).load.length(),0);
assert.equal(air(v,{...s0,stand:0}),null);
assert.equal(air(v,{...s0,wing:true,flagged:true}),null);
assert.equal(air(v,{...s0,riderWind:null}),null);
const plus={...s0,weather:{wind:10/knot,angle:0}};
assert(p.load.distanceTo(air(v.clone().add(new V(10,0,0)),plus).load)<1e-12);
assert.equal(air(new V(10,0,0),plus).load.length(),0);
assert(air(new V(5,0,0),plus).load.x>0);
assert(p.load.distanceTo(air(v.clone().subScalar(2),s0,new V(2,2,2)).load)<1e-12);

for(const [id,gear,launch,free] of [['pipeline','surf','paddle'],['nazare','surf','tow'],['jaws','foil','tow'],['third','foil','tow',true],['crissy','wing','sail']]){
 const site=breaks.find(b=>b.id===id);setBreak(site.index);
 setSetup({...defaultSetup(site),gear,launch},true);
 const s=makeRide(false,locals.find(r=>r.name==='Fabriel'));
 assert.equal(recordSuffix().includes('windage-body'),gear!=='wing');
 if(free)s.freeFeet=true;
 s.inspectFluidBudget=s.inspectFootLoads=s.inspectWindage=true;
 let loss=0,maxError=0,peak=0,work=0,steps=0;
 for(let i=0;i<996&&!s.end;i++){
   if(i===426&&s.driver)releaseTow(s);
   const pre=energy(s.position,s.velocity,s);
   ride(s,dt,0,gear!=='wing',launch==='paddle'&&i===680);
   steps++;
   const bill=Object.values(s.work).reduce((a,b)=>a+b,0);
   maxError=Math.max(maxError,Math.abs(energy(s.position,s.velocity,s)-pre-bill));
   work+=s.work.windage||0;
   if(gear==='wing'){assert(s.work.windage===undefined);continue}
   for(const {air:a,dt:h} of s.fluidBudget){
     if(!a)continue;
     assert(a.bodyLossWkg>=0);
     assert(Math.abs(a.bodyWorldTranslationWkg+a.bodyDriftWkg+a.bodyLossWkg-a.bodyAmbientWkg)<1e-9);
     loss+=a.bodyLossWkg*h;peak=Math.max(peak,a.bodyLossWkg);
   }
 }
 console.log({id,gear,steps,maxError,loss,peak,work,end:s.end});
 assert(maxError<1e-7);
 if(gear==='wing')assert(!s.airAudit);
 else{
   assert(loss>0&&steps>680);
   assert(Math.abs(loss-s.airAudit.loss)<1e-8);
   assert(Math.abs(work-s.airAudit.translation)<1e-8);
 }
}
