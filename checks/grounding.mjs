import assert from 'node:assert/strict';
globalThis.location={search:'?reefTransit=1'};
const {setBreak,breaks}=await import('../breaks.js');
const {setSetup,defaultSetup,presets}=await import('../conditions.js');
const {makeRide,ride}=await import('../ride.js');
const {locals}=await import('../lineup.js');
const {beds,bedHeight}=await import('../bathymetry.js');
const {reefPose,resolveReef,sweepVertex,reefClearance,groundImpulse}=await import('../reef-contact.js');
const {Vector3:V}=await import('../vendor/three.module.min.js');
const {energy}=await import('../dynamics.js');
const {explain}=await import('../cause.js');
const site=setBreak(breaks.find(b=>b.id==='hookipa').index);
const bed=beds.hookipa,w=presets(site)[3].weather,dt=1/360;
const fixture=(board={})=>({position:new V(.058,.42,60.081),velocity:new V(3,0,0),turn:0,
  weather:w,foilWet:1,foilBank:0,foilPitch:0,stand:1,edge:0,board,angular:0,work:{}});
const close=(a,b,limit=1e-9)=>assert(Math.abs(a-b)<limit,`${a}, ${b}`);
// Verify ray crossing on the renderer's actual terrain triangle, including
// a midsegment ridge that both endpoints miss.
const n=new V(),x=.058,z=60.081,y=bedHeight(bed,x,z,n);
const hit=sweepVertex(new V(x,y+.5,z),new V(x,y-.5,z));
close(hit.t,.5);close(hit.hit.y,y);close(hit.normal.distanceTo(n),0);
let hill;
for(let j=0;j<60&&!hill;j++){
  const x=j/6,yPos=60.04;
  const l=bedHeight(bed,x,yPos),m=bedHeight(bed,x+1/6,yPos),r=bedHeight(bed,x+2/6,yPos);
  if(m>Math.max(l,r)+.008){
    const y=(m+Math.max(l,r))/2;
    hill=sweepVertex(new V(x,y,yPos),new V(x+2/6,y,yPos));
  }
}
assert(hill&&hill.t>0&&hill.t<.5);
// Actual calibrated custom geometry affects dry ground clearance.
const center=fixture();
const above=reefClearance(center,0);
const longer=reefClearance(fixture({design:{mast:105}}),0);
close(above-longer,.2);
const wider=fixture({design:{frontArea:1850,aspect:9}});
wider.foilBank=.45;
const stockBank=fixture();stockBank.foilBank=.45;
assert(reefClearance(wider,0)<reefClearance(stockBank,0)-.04);

for(const closing of [0,.2,1,5]){
  const v=new V(4,-closing,0),e0=.5*v.lengthSq();
  const report=groundImpulse(v,new V(0,1,0));
  close(v.y,0);close(report.normalImpulse,closing);
  close(report.loss,e0-.5*v.lengthSq());
  assert(report.loss>=0);
}
const fixtures=[];
for(const [mode,closing,initial,expectEnd] of [['clear',.3,.1,false],['graze',.3,.0002,false],
  ['settling',.08,.00001,false],['recover',-.2,-.001,false],['impact',5,.004,true]]){
  const s=fixture();
  s.velocity.set(mode==='recover'?0:3,-closing,0);
  s.position.y+=initial-reefClearance(s,0);
  const start=reefPose(s,0);
  const beforeProbe=s.position.clone().addScaledVector(s.velocity,dt);
  const before=energy(beforeProbe,s.velocity,s);
  s.position=beforeProbe;
  resolveReef(s,start,dt,dt);
  const balance=energy(s.position,s.velocity,s)-before;
  close(balance,(s.work.reef||0)+(s.work.reefProjection||0));
  assert((s.work.reef||0)<=0);
  assert(reefClearance(s,dt)>-1e-10);
  assert.equal(!!s.end,expectEnd);
  if(s.end)assert.equal(explain(s).heading,'Foil struck the reef');
  fixtures.push({mode,closing,clearance:reefClearance(s,dt),impact:s.cause,work:s.work,
    velocity:s.velocity.toArray(),net:balance});
}
assert(fixtures[1].work.reef<0);
assert(fixtures[3].work.reef===0);
assert(fixtures[3].velocity[1]>0);
assert(fixtures[4].work.reef<-5);
// Start from the normal ride state and arrange one controlled impact near
// the actual reef. No mutation occurs after the control tick begins.
setSetup({...defaultSetup(site),weather:w},true);
const s=makeRide(false,locals[3]);
s.position.set(x,0,z);s.travel=x;s.a=-z/8;
s.foilWet=1;s.foilPitch=0;s.foilBank=0;s.foilAttitude=0;
s.position.y+=.001-reefClearance(s,0);
s.velocity.set(2,-6,0);s.vx=2;s.va=0;
const initialEnergy=energy(s.position,s.velocity,s);
ride(s,1/120,0,false);
assert.equal(s.end,'grounding');
assert.equal(s.cause.kind,'grounding');
assert(reefClearance(s,s.elapsed)>=-1e-10);
const total=Object.values(s.work).reduce((a,b)=>a+b,0);
close(energy(s.position,s.velocity,s)-initialEnergy,total,1e-7);
console.log(JSON.stringify({fixtures,inGame:{cause:s.cause,work:s.work,clearance:reefClearance(s,s.elapsed)}},null,2));
