import assert from 'node:assert/strict';
globalThis.location={search:'?bulk&carryJet&detachedStrike&jetFeedback=1'};
const [{breaks,setBreak},{defaultSetup,setSetup},{makeRide,ride},{locals},{fixedStep},
  {assistedRail,softRail,forecast},{rideTape},{swell},{plunge,HZ,dx}]=await Promise.all([
  import('../breaks.js'),import('../conditions.js'),import('../ride.js'),import('../lineup.js'),
  import('../clock.js'),import('../steering.js'),import('../replay.js'),import('../swell.js'),import('../plunge.js'),
]);
const site=setBreak(breaks.find(b=>b.id==='wedge').index);
setSetup({...defaultSetup(site),gear:'surf',launch:'paddle',sets:false},true);
const s=makeRide(false,locals.find(r=>r.name==='Uncle Doug')),tape=rideTape(),poses=[];
tape.reset(s);
let afterFirst=0,forecastChecked=false;

function pose(p){
  return [p.position.toArray(),p.velocity.toArray(),p.turn,p.angular,p.detachedState?.total,p.detachedState?.steps];
}
for(let i=0;i<2200&&!s.end;i++){
  const back=i>=838&&i<943,pop=i===618;
  const rail=back*(s.stand?softRail:1)*site.hand;
  tape.record(s,rail,true,pop,back,false);
  ride(s,fixedStep,assistedRail(s,rail,true,back),true,pop,back);
  tape.commit(s);
  poses.push(pose(s));
  if(s.detachedState?.steps>=4&&!forecastChecked){
    afterFirst=i+1;
    const before=structuredClone(s);
    assert(Number.isFinite(forecast(s,rail,true,back,24)));
    assert.deepEqual(structuredClone(s),before,'forecast changed committed strikes');
    forecastChecked=true;
  }
}
assert(forecastChecked&&s.detachedState?.steps>0&&s.completedAt>0);
const last=tape.last,at=(time)=>plunge(swell(time,s.travel,s));
assert.deepEqual(pose(tape.seek(last).state),poses[last-1]);
assert.deepEqual(pose(tape.seek(afterFirst).state),poses[afterFirst-1]);
assert.deepEqual(pose(tape.seek(last).state),poses[last-1]);

const history=s.detachedState,scale=1025*dx/HZ;
const begin=Math.floor(history.first*HZ)-1,end=Math.ceil((history.last+1.75)*HZ);
let previous=at((begin-1)/HZ+1e-10).frame,retimed=0,lateral=0;
const applied=[0,0,0];
for(let k=begin;k<=end;k++){
  const frame=at(k/HZ+1e-10).frame,now=frame.strikeLedger,old=previous.strikeLedger;
  for(let i=0;i<3;i++)applied[i]+=now.applied[i];
  const liquid=old.airborneRate+frame.released-now.airborneRate-now.landed-now.lostRate;
  const x=(old.airborne[0]-now.airborne[0]-now.received[0]-now.lost[0])*scale+now.applied[0];
  assert(Math.abs(liquid)*scale<1e-6&&Math.abs(x)<1e-6);
  assert(now.disputed<1e-6,'a committed physical donor went missing');
  retimed+=now.struckRate*scale;
  lateral+=now.received[0]*scale;
  previous=frame;
}
assert(retimed>0&&Math.abs(lateral)>1e-6,'struck flow did not reach its receiver');
assert(Math.hypot(...applied.map((v,i)=>v-history.total[i]))<1e-6);
assert(Math.abs(lateral-history.total[0])<1e-6);
console.log('Detached board contact, forecast/replay isolation and liquid/lateral receipt closure passed');
