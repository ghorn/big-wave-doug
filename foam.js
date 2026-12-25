// Advect bubble density and the displacement of surface tracers over a
// local patch around the break. The board samples the particle velocities
// directly, so screen resolution, draw frequency and camera never steer.
import {ARC,particles,current} from './eddies.js';
import {foamAdvection} from './foam-advection.js';
import {smooth} from './shape.js';
import {swell} from './swell.js';
import {plunge,ventRafts} from './plunge.js';
import {sprayState} from './spray-state.js';
import {wasm,begin,end} from './native.js';
const {min,floor}=Math;
export const W=256,H=192,SCALE=4,BASE=10;
const span=4*W;
const mean=Float32Array.from({length:H},(_,j)=>current(j/SCALE-BASE));
const columnFade=Float64Array.from({length:W},(_,i)=>smooth(min(i,W-1-i)/15));
const rowFade=Float64Array.from({length:H},(_,j)=>smooth(min(j,H-1-j)/12));
const maps=new WeakMap();
export function patch(s){return maps.get(s)}
function bilinear(buf,i,u,v){
  const a=buf[i]+u*(buf[i+4]-buf[i]),b=buf[i+span]+u*(buf[i+span+4]-buf[i+span]);
  return a+(b-a)*v;
}
// Mirror native/src/water.rs Foam. The renderer holds views directly
// into the active patch. Snapshot on a switch between independent replays.
const size=W*H*4, pointer=wasm.foam_ptr(), memory=wasm.memory.buffer;
const flow=new Float32Array(memory,pointer,size);
const fields=[1,2].map(i=>new Float32Array(memory,pointer+i*size*4,size));
const packed=new Uint8ClampedArray(memory,pointer+12*size,size);
const seeds=new Float32Array(memory,packed.byteOffset+size,8*2048);
const rows=new Float32Array(memory,seeds.byteOffset+seeds.byteLength,H);
const fades=new Float64Array(memory,rows.byteOffset+rows.byteLength,W+H);
const plumes=[0,1].map(i=>new Float32Array(memory,
  fades.byteOffset+fades.byteLength+i*W*H*4,W*H));
rows.set(mean);fades.set(columnFade);fades.set(rowFade,W);
let active;
export function makeFoam(renderer=null){
  const ventRows=ventRafts?wasm.gas_rows():0;
  const flux=ventRows?plumes.map(layer=>layer.subarray(0,W*ventRows)):null;
  const transport=renderer?foamAdvection(renderer,W,H,SCALE,mean,columnFade,rowFade,ventRows):null;
  let prev,gas,velocity,index=0,last=null,clock=-1,left=0,tick=0;
  const pixels=new Uint8ClampedArray(size);
  function activate(){
    if(active===region)return;
    active?.save();
    if(prev){fields[index].set(prev);plumes[index].set(gas);flow.set(velocity)}
    else{fields[index].fill(0);plumes[index].fill(0);flow.fill(0)}
    prev=fields[index];gas=plumes[index];velocity=flow;active=region;
  }
  const region={pixels,offset:0,
    get velocity(){activate();return velocity},
    get velocityPtr(){activate();return velocity.byteOffset},
    get meshPtr(){activate();return prev.byteOffset},
    get plume(){activate();return gas},
    save(){prev=prev.slice();gas=gas.slice();velocity=velocity.slice()},
    sample(d,a){return samplePatch(d,a,true)},
    height(d,a){return samplePatch(d,a,false)}
  };
  function samplePatch(d,a,flow){
    const x=(d-region.offset)*SCALE,y=(a*ARC+BASE)*SCALE;
    if(!prev||x<1||x>=W-2||y<1||y>=H-2)return flow?null:0;
    const i=floor(x),j=floor(y),k=4*(i+j*W);
    if(!flow)return bilinear(prev,k+3,x-i,y-j);
    return {u:bilinear(velocity,k,x-i,y-j),v:bilinear(velocity,k+1,x-i,y-j)};
  }
  function prepare(s){
    activate();
    if(last===s&&s.t===clock)return region;
    const t0=begin();
    // Use the same 60 Hz tracer clock at 30, 60 and 120 Hz display
    // rates. The patch follows the peel in world X, never the camera.
    const target=floor(60*(s.t-1)+1e-7);
    const reset=last!==s||target<tick||target>tick+18;
    if(reset)tick=target-1;
    if(last!==s&&last)maps.delete(last);
    maps.set(s,region);clock=s.t;last=s;
    while(tick<target){
      ++tick;
      const state=s.stage==='preview'?s:swell(tick/60,s.travel,s);
      advance(state,reset);
    }
    // Account for any fractional motion since the last fixed tick.
    region.offset=left/SCALE-(s.travel-s.pocket);
    end('water.foam',t0);
    return region;
  }
  function advance(s,init){
    const center=s.travel-s.pocket;
    const origin=floor(center*SCALE)-W/2;
    region.offset=origin/SCALE-center;
    const dx=origin-left,dt=1/60;
    left=origin;
    const {a,f}=particles((s.t-1)*(s.stage==='preview'?.2:1));
    seeds.set(a);
    index=1-index;
    // Update the wave chart before projecting the moving patch, even
    // during a manual seek where the camera hasn't drawn a frame yet.
    const layers=s.developed>=.48?plunge(s)?.mesh:null;
    if(layers)sprayState(s);
    const nx=layers?.nx||0,la=layers?.leftA||0,lb=layers?.leftB||0,mix=layers?.f||0;
    prev=fields[index];gas=plumes[index];
    if(transport){
      wasm.foam_forcing(index,a.length/8,f,s.developed,region.offset,nx,la,lb,mix);
      transport.step(prev,dx,init,flux?.[index]);
    }else{
      wasm.foam_step(index,a.length/8,f,s.developed,region.offset,dx,dt,init,nx,la,lb,mix);
      pixels.set(packed);
    }
  }
  return {prepare,region,transport};
}
