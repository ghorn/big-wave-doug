import {fixedStep} from './clock.js';
// Passive wake in moving wave coordinates. Each fixed physics step leaves
// a source with its own heading, water-relative velocity and local metric.
// Drawing reconstructs transport from these samples, never from camera FPS.
import {section,slopeAt,smooth} from './shape.js';
import {wasm,begin,end} from './native.js';
import {sprayState} from './spray-state.js';
import {outline,loungeHull} from './hull.js';
const beams=[0,1,2,3,4,5,6,7,8].map(hull=>hull===8?loungeHull.beam:hull===5?.19:outline(hull).sections.find(row=>row[0]===0)[1]);
const {hypot,abs,min,max,exp}=Math;
// ACROSS sets texel density only. Physical distances use each sample's
// tangent frame. Retain three seconds of the 120 Hz physics history.
export const ACROSS=8,RANGE=21,SIZE=352,SPRAY_HZ=60;
const N=384,life=3;
export const wakePackets=()=>new Float32Array(wasm.memory.buffer,wasm.wake_packets(),N*24);
export function newWake(){
  return {i:0,count:0,history:[]};
}

export function track(s,dt=fixedStep){
  if(dt<=0||s.stage==='preview')return;
  // A loaded rail traps a small moving wedge of water. Estimate its
  // cross-section from immersion, bank and pressure. It drains through
  // the tail during a steady carve and spills out faster on unloading.
  // This diagnostic never reads the assist, steering keys or HUD.
  const wet=!s.kick&&!s.gap&&s.rawLoad>0;
  const edge=abs(s.edge),side=Math.sign(s.edge);
  const speed=hypot(s.forward,s.slip);
  const q=wet?smooth(speed/6)*smooth(edge/.54):0;
  const lateral=abs(s.side||0);
  const load=max(0,s.load-6)+.84*lateral;
  const head=q*min(1.4,load/18)*min(1,.52+6*s.sink+.44*edge);
  const prior=s.pool||0;
  const spill=wet?max(0,prior-head):0;
  const drain=1-exp(-dt/(head>prior ? .10 : .055));
  s.pool=prior+(head-prior)*drain;
  const rollOff=max(0,-side*s.edgeRate);
  const released=spill*(1+.48*min(4,rollOff));
  const jet=wet?min(1,.28*head+.79*released):0;
  s.fan=wet?(s.fan||0)+(jet-(s.fan||0))*(1-exp(-dt/(jet>(s.fan||0) ? .029 : .13))):0;
  const w=s.wake,i=w.i;
  // Published release samples may be shared by live and replay histories.
  w.history[i]={};
  const point=w.history[i];
  point.fan=s.fan;point.bank=side||s.lastBank||0;
  if(side&&edge>.035)s.lastBank=side;
  point.t=s.t;point.x=s.travel;point.a=s.a;point.turn=s.turn;
  point.f=s.forward;point.l=s.slip;point.w=s.angular;
  point.stand=s.stand;point.edge=s.edge;point.force=s.side||0;
  point.rear=!!s.backside;
  point.contact=!s.kick&&!s.gap&&s.load!==0;point.depth=s.sink||0;
  point.mast=s.foil&&!point.contact&&!s.kick?min(1,s.foilWet||0):0;
  point.radius=s.wakeRadius||ACROSS;
  point.line=s.wakeLine||1;point.skew=s.wakeSkew||0;
  point.u=s.eddyU||0;point.v=s.eddyV||0;point.stream=s.catchNeed??4.4;
  w.i=(i+1)%N;w.count=min(N,w.count+1);
}


// One input record per sampled rail release. The native track doubles as
// the launch history for spray_tails, without round-tripping over JS.
const releases=new Float64Array(wasm.memory.buffer,wasm.wake_releases(),N*22);
const trackView=new Float64Array(wasm.memory.buffer,wasm.wake_track(),N*23);
function release(i,p,age){
  let k=22*i;
  releases[k++]=age;releases[k++]=p.x;releases[k++]=p.a;
  releases[k++]=p.turn;releases[k++]=p.f;releases[k++]=p.l;
  releases[k++]=p.w;releases[k++]=p.edge;releases[k++]=p.force;
  releases[k++]=+!!p.contact;releases[k++]=p.depth;releases[k++]=p.stand;
  releases[k++]=p.radius;releases[k++]=p.line;releases[k++]=p.skew;
  releases[k++]=p.u;releases[k++]=p.v;releases[k++]=p.stream;
  releases[k++]=p.mast||0;releases[k++]=p.fan||0;releases[k++]=p.bank||0;
  releases[k++]=+!!p.rear;
}
const names=['age','edgeFade','strength','fan','bank','push','mast','broad','forward',
  'speed','c','s','line','x','a','skew','radius','waterX','waterUp','tx','ty','cross','span'];
const projection=[2,3,4,5,6,7,8,9,10,11,19,20,21,22],position=[0,1,12,13,14,15,16,17,18];
export function projectWake(p,length,beam,out={}){
  release(0,p,0);
  wasm.wake_paint(1,1,length,beam,0,0,0);
  for(const i of projection)out[names[i]]=trackView[i];
  return out;
}
export function transport(p,age,s,out={}){
  sprayState(s);
  release(0,p,age);
  wasm.wake_paint(2,1,0,0,s.a,s.developed,s.travel);
  for(const i of position)out[names[i]]=trackView[i];
  return out;
}

const frames=new WeakMap();
// Borrowed renderer state. Read the scalars after this state's paint and
// before another paint by the same map changes the field.
export const wakeFrame=s=>frames.get(s);
// Capture the latest paint of this state for diagnostics. The returned
// scalars, array and rows are owned by the caller.
export const wakeSnapshot=s=>wakeFrame(s)?.snapshot();
const pixels=new Uint8Array(wasm.memory.buffer,wasm.wake_pixels(),SIZE*SIZE*4);
export function wakeMap(drawPackets=null){
  const data=new Uint8Array(pixels.length);
  // Keep the latest rows separate from native scratch. Only an explicit
  // snapshot allocates diagnostic objects.
  const rows=new Float64Array(trackView.length);
  let currentState;
  const field={count:0,length:0,beam:0,snapshot(){
    const {count,length,beam}=field;
    const points=Array.from({length:count},(_,j)=>{
      const p={};
      for(let i=0;i<names.length;i++)p[names[i]]=rows[j*23+i];
      return p;
    });
    return {count,length,beam,points};
  }};
  function paint(s){
    const start=begin();
    sprayState(s);
    const w=s.wake,ready=s.stage==='preview';
    const length=s.board.length||2.3,beam=(beams[s.board.hull]??.237)*(s.board.design?.beamScale??1);
    const n=ready?1+life*SPRAY_HZ:w.count;
    // The title camera needs a steady synthetic wake. While playing or
    // falling, draw only releases from the simulation's circular history.
    const title=ready?{a:s.a,turn:0,f:s.speed,l:0,w:0,edge:0,
      force:0,contact:true,depth:.012,stand:1,radius:slopeAt(s.a,section(0,s)).radius,
      line:1,skew:0,u:0,v:0,stream:1.7}:null;
    let count=0,last=-1;
    for(let i=0;i<n;i++){
      const p=ready?title:w.history[(w.i-1-i+N)%N];
      const age=ready?i/SPRAY_HZ:s.t-p.t;
      if(age>life)break;
      if(age-last<1/(age>.7?40:SPRAY_HZ)-1e-6)continue;
      last=age;
      if(ready)p.x=s.travel-age*s.speed;
      release(count++,p,age);
    }
    const packets=wasm.wake_paint(drawPackets?3:0,count,length,beam,s.a,s.developed,s.travel);
    rows.set(trackView.subarray(0,count*23));
    if(drawPackets)drawPackets(packets);
    else data.set(pixels);
    field.count=count;field.length=length;field.beam=beam;
    if(currentState!==s&&frames.get(currentState)===field)frames.delete(currentState);
    currentState=s;
    frames.set(s,field);
    end('water.wake',start);
  }
  return {data,paint,field};
}
