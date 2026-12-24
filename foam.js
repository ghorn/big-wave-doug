// Advect bubble density and the displacement of surface tracers over a
// local patch around the break. The board samples the particle velocities
// directly, so screen resolution, draw frequency and camera never steer.
import {ARC,particles,current} from './eddies.js';
import {smooth} from './shape.js';
import {plunge} from './plunge.js';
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
rows.set(mean);fades.set(columnFade);fades.set(rowFade,W);
let active;
export function makeFoam(){
  let prev,velocity,index=0,last=null,clock=-1,left=0;
  const pixels=new Uint8ClampedArray(size);
  function activate(){
    if(active===region)return;
    active?.save();
    if(prev){fields[index].set(prev);flow.set(velocity)}
    else{fields[index].fill(0);flow.fill(0)}
    prev=fields[index];velocity=flow;active=region;
  }
  const region={pixels,offset:0,
    get velocity(){activate();return velocity},
    get velocityPtr(){activate();return velocity.byteOffset},
    get meshPtr(){activate();return prev.byteOffset},
    save(){prev=prev.slice();velocity=velocity.slice()},
    sample(d,a){
    if(!velocity)return null;
    const x=(d-region.offset)*SCALE,y=(a*ARC+BASE)*SCALE;
    if(x<1||x>=W-2||y<1||y>=H-2)return null;
    const i=floor(x),j=floor(y),k=4*(i+j*W);
    return {u:bilinear(velocity,k,x-i,y-j),v:bilinear(velocity,k+1,x-i,y-j)};
  },height(d,a){
    if(!prev)return 0;
    const x=(d-region.offset)*SCALE,y=(a*ARC+BASE)*SCALE;
    if(x<1||x>=W-2||y<1||y>=H-2)return 0;
    const i=floor(x),j=floor(y);
    return bilinear(prev,4*(i+j*W)+3,x-i,y-j);
  }};
  function prepare(s){
    activate();
    if(last===s&&s.t===clock)return region;
    const t0=begin();
    // The grid moves only in whole texels in world X. This avoids
    // diffusing tracer detail just because the camera is moving.
    const center=s.travel-s.pocket;
    const origin=floor(center*SCALE)-W/2;
    const init=s!==last||clock>s.t||s.t-clock>.3;
    const dt=init?.04:s.t-clock;
    if(init)prev.fill(0);
    region.offset=origin/SCALE-center;
    const dx=origin-left;
    left=origin;
    if(last!==s&&last)maps.delete(last);
    maps.set(s,region);clock=s.t;last=s;
    const {a,f}=particles((s.t-1)*(s.stage==='preview'?.2:1));
    seeds.set(a);
    index=1-index;
    // Update the wave chart before projecting the moving patch, even
    // during a manual seek where the camera hasn't drawn a frame yet.
    const layers=s.developed>=.48?plunge(s)?.mesh:null;
    if(layers)sprayState(s);
    wasm.foam_step(index,a.length/8,f,s.developed,region.offset,dx,dt,init,
      layers?.nx||0,layers?.leftA||0,layers?.leftB||0,layers?.f||0);
    prev=fields[index];
    pixels.set(packed);
    end('water.foam',t0);
    return region;
  }
  return {prepare,region};
}
