import {waveSpeed} from './breaks.js';
import {stageWave} from './shape.js';
import {wasm} from './native.js';

// Staged once per breaking-water frame before sampling any section.
export function sprayState(s){
  stageWave(wasm.spray_state,s);
}

// Launches evaluate the same continuous history as the board.
export function preparePeel(){
  wasm.spray_origin(waveSpeed());
}

// Render buffers share a staging area, so copy each completed batch before
// asking the next kernel to write there. Three.js owns the published views.
const view=(address,n)=>new Float32Array(wasm.memory.buffer,address,n);
const pos=view(wasm.spray_xyz(),22200*3);
const fx=view(wasm.spray_fx(),22200*4);
const bank=view(wasm.spray_plane(),(137*53)*3);
export function publish(n,xyz,data,plane){
  if(!n)return;
  xyz.array.set(pos.subarray(0,n*3));xyz.needsUpdate=true;
  if(data){data.array.set(fx.subarray(0,n*4));data.needsUpdate=true;}
  if(plane){plane.array.set(bank.subarray(0,n*3));plane.needsUpdate=true;}
}

// Keep the most recent 2.3 seconds of launch history (longest parcel
// lifetime 2.024 s). Solver frames are immutable, including across seeks.
const stride=2+112*9;
const history=new Float64Array(wasm.memory.buffer,wasm.spray_history(0,0),48*stride);
const saved=new Array(48);
let previous=null;
export function prepareSources(state){
  if(previous===state)return;
  previous=state;
  const {q,first,ticks}=state;
  const last=Math.floor(q)+1,lo=Math.max(first,last-47);
  wasm.spray_history(q,lo);
  for(let k=lo;k<=last;k++){
    const frame=ticks[k-first],i=((k%48)+48)%48;
    if(saved[i]===frame)continue;
    saved[i]=frame;
    const {left,sources,spent}=frame;
    let j=i*stride;
    history[j++]=left;history[j++]=sources.length;
    for(let n=0;n<sources.length;n++){
      const h=sources[n];
      if(h){
        history[j++]=h.back;history[j++]=h.z;history[j++]=h.y;
        history[j++]=h.vn;history[j++]=h.reach;history[j++]=h.up;
        history[j++]=h.rate;history[j++]=h.energy;
      }else{history.fill(0,j,j+8);j+=8;}
      history[j++]=spent[n];
    }
  }
}

// Condensed form of the same marine haze as the ocean shader. Apply
// this to the dense body and the finer detached mist in one colour space.
export const sprayAir=/*glsl*/`
uniform float haze;
vec3 sprayLight(vec3 foam, float distanceM){
  vec3 horizon=tint(vec3(.755,.834,.912),vec3(.74,.486,.576),vec3(.768,.655,.758));
  float fog=smoothstep(40.,180.,distanceM)*(.50+.48*haze);
  return mix(mistLight(foam),horizon,fog);
}
`;
