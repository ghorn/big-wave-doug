// Equal starts in a synthetic flat-water tank. Sample the complete
// board/foil solver at 120 Hz. The three regimes use the same legs.
import assert from 'node:assert/strict';
import {setBreak,breaks} from '../breaks.js';
import {makeRide,ride,onFoil} from '../ride.js';
import {locals} from '../lineup.js';
import {setSetup,defaultSetup,knot} from '../conditions.js';
import {energy} from '../dynamics.js';
import {releaseTow} from '../equipment.js';

setBreak(breaks.find(s=>s.id==='crissy').index);
const dt=1/120;
let residual=0,count=0;
function run(speed,type,pattern,{cycle=90,n=3*cycle,tack=1,sea=false}={}){
  const wing=type!=='foil';
  const weather=sea?defaultSetup().weather:{wind:type==='wing'?23:0,waves:0,current:0,angle:0,period:6};
  setSetup({gear:wing?'wing':'foil',launch:wing?'sail':'tow',weather},true);
  const s=makeRide(false,locals.find(l=>l.name==='Elsa'));
  if(!wing)releaseTow(s);
  if(type==='flag')Object.assign(s,{flagged:true,flagFraction:1,gripPower:0,sheeting:0});
  if(!sea){
    s.turn=tack*Math.PI/2;
    s.velocity.set(0,0,-tack*speed);
    if(speed>3.2){
      // Initialize in flight. Let the controller find its own trim.
      s.position.y=s.keel=.4;s.sink=0;
      s.foilPitch=s.foilAttitude=.18*16/(speed*speed)-.035;
    }
  }
  const start=energy(s.position,s.velocity,s);
  let min=0,max=0,work=0,legs=0,pickup=0,settled=0,takeoff=null,stall;
  for(let i=0;i<n;i++){
    const t=i%cycle,stroke=pattern==='hold'||pattern!=='idle'&&t===0;
    const back=pattern==='alt'&&t===cycle/2;
    const v=s.velocity.z;
    ride(s,dt,0,type!=='wing'&&stroke,false,type==='wing'?stroke:back);
    assert(!s.end,s.end+' '+[speed,type,pattern,i]);
    for(const q of Object.values(s.work))work+=q;
    legs+=s.work.legs||0;
    pickup+=Math.max(0,(v-s.velocity.z)*tack);
    const err=Math.abs(energy(s.position,s.velocity,s)-start-work);
    residual=Math.max(residual,err);
    assert(err<1e-6,'unaccounted board-frame work '+err);
    min=Math.min(min,s.legExtension);max=Math.max(max,s.legExtension);
    if(i>n-120)settled=Math.max(settled,Math.abs(s.legExtension));
    if(onFoil(s))takeoff??=s.elapsed;
    stall??=s.foilStall;
    if(type==='wing')assert.equal(s.trim,0);
    if(type==='flag')assert(s.flagged&&!s.pumpPower);
  }
  count++;
  const lean=s.balance.dot(s.airAcross),pull=s.wingNewtons?.dot(s.airAcross);
  return {speed,end:-s.velocity.z*tack,stroke:max-min,legs,settled,lean,pull,pickup,takeoff,stall,forward:s.foilForward};
}
const fmt=x=>x.toFixed(3);
let last=Infinity;
for(const v of [0,1.5,2.8,3.2,3.5,4.5,6,8,12,14]){
  const {stroke,stall,end,legs}=run(v,'wing','tap');
  const coast=run(v,'wing','idle');
  console.log('Wing, start/stall/end (m/s), range (cm), leg work (J/kg)',...[v,stall,end,100*stroke,legs].map(fmt));
  assert(end>coast.end&&stroke<=last+.005);
  if(v<3.3)assert(stroke>.07);
  if(v>=8)assert(stroke<.01);
  last=stroke;
}
for(const tack of [-1,1]){
  const hold=run(0,'wing','hold',{tack,n:720});
  console.log('Held, tack, pull (N), lateral lean projection, final second travel bound (m)',tack,hold.pull,hold.lean,hold.settled);
  assert(hold.pull*hold.lean<0&&Math.abs(hold.lean)>.3&&hold.settled<.001&&hold.takeoff);
}
for(const v of [0,1.5,2.8,3.5,4,4.5,5,6,8,10,14]){
  const [flag,up]=['idle','tap'].map(p=>run(v,'flag',p));
  const [coast,front,both]=['idle','tap','alt'].map(p=>run(v,'foil',p));
  console.log('No wind, start | flag idle/up | foil idle/up/alt (m/s)',...[v,flag.end,up.end,coast.end,front.end,both.end].map(fmt));
  if(!v)assert(Math.max(up.end,both.end)<.001,'no free propulsion at rest');
  // A deep stroke can cause a touchdown near stall. Compare in
  // sustained flight, with identical start heights and full cycles.
  if(v>=4.5&&v<=8){
    assert(up.end>flag.end&&front.end>coast.end&&both.end>front.end);
    assert(up.legs>0&&both.legs>front.legs&&both.stroke>front.stroke);
    if(v===5)assert(up.pickup>0&&both.pickup>up.pickup);
  }
}
for(const cycle of [66,78,102]){
  const [a,b,c]=['idle','tap','alt'].map(p=>run(5,'foil',p,{cycle}));
  assert(b.end>a.end&&c.end>b.end);
}
for(const pattern of ['idle','tap','hold']){
  const r=run(0,'wing',pattern,{sea:true,n:960});
  console.log('Crissy default, 8s',pattern,'takeoff (s)',r.takeoff,'foil kt',fmt(r.forward/knot));
  assert(r.takeoff);
}
console.log(count,'trials, max work residual (J/kg)',residual);
