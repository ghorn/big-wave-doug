import assert from 'node:assert/strict';
globalThis.location={search:'?windage=pose'};
const {riderAir,releaseTow}=await import('../equipment.js');
const {recordSuffix,setSetup,defaultSetup}=await import('../conditions.js');
const {setBreak,breaks}=await import('../breaks.js');
const {makeRide,ride}=await import('../ride.js');
const {locals}=await import('../lineup.js');
const {Vector3:V}=await import('../vendor/three.module.min.js');
const {fixedStep:dt}=await import('../clock.js');
const {energy}=await import('../dynamics.js');
const site=breaks.find(b=>b.id==='nazare');
setBreak(site.index);
setSetup({...defaultSetup(site),gear:'surf',launch:'tow'},true);
assert(recordSuffix().includes('windage-pose'));
const roster=locals.filter(b=>b.airShape);
assert.equal(roster.length,5);
const origin=new V(),x=new V(1,0,0),y=new V(0,1,0),z=new V(0,0,1);
for(const b of roster){
  const kg=b.kg||92;
  const s={riderWind:'poseStill',stand:1,turn:0,board:{...b,kg}};
  const load=v=>riderAir(s,origin,v,0).load;
  assert.equal(load(origin).length(),0);
  for(const [i,direction] of [x,y,z].entries()){
    for(const t of [0,.2,.5,1]){
      s.airTuck=t;
      const area=Math.sqrt(b.airShape[i])*(1-t)+Math.sqrt(b.tuckShape[i])*t;
      const v=direction.clone().multiplyScalar(21);
      assert(Math.abs(load(v).length()*kg-.5*1.225*area*441)<1e-10);
      assert(load(v).dot(v)<0);
      assert(load(v).add(load(v.clone().negate())).length()<1e-10);
    }
  }
  const rotate=v=>v.clone().applyAxisAngle(z,.54);
  const v=new V(9,-8,11),before=load(v);
  s.balance=rotate(y);
  const f={line:rotate(x),up:z.clone().negate()};
  assert(riderAir(s,origin,rotate(v),0,null,f).load.distanceTo(rotate(before))<1e-11);
  s.balance=x;
  assert(Number.isFinite(load(z).length()));
}
const s=makeRide(false,roster.find(b=>b.name==='Fabriel'));
s.inspectFluidBudget=s.inspectFootLoads=s.inspectWindage=true;
let high=0,low=1,closure=0,dissipation=0;
for(let i=0;i<950&&!s.end;i++){
  if(i===426)releaseTow(s);
  const e=energy(s.position,s.velocity,s);
  ride(s,dt,0,i<670,false);
  const bill=Object.values(s.work).reduce((a,b)=>a+b,0);
  closure=Math.max(closure,Math.abs(energy(s.position,s.velocity,s)-e-bill));
  if(i<426)assert.equal(s.airTuck,0);
  else if(i<670)high=Math.max(high,s.airTuck);
  else low=Math.min(low,s.airTuck);
  for(const {air:a,dt:h} of s.fluidBudget){
    if(!a)continue;
    dissipation+=a.bodyLossWkg*h;
    assert(a.bodyLossWkg>=0);
    assert(Math.abs(a.bodyWorldTranslationWkg+a.bodyDriftWkg+a.bodyLossWkg-a.bodyAmbientWkg)<1e-9);
  }
}
console.log({high,low,closure,dissipation});
assert(high>.8&&low<.1&&closure<1e-7&&dissipation>0);
assert(Math.abs(dissipation-s.airAudit.loss)<1e-8);
