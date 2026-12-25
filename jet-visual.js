// Render-only transfer of accumulated jet perturbation to the velocity of
// existing detached spray. The native routines stage and sample the same
// release chart as the collision solver.
import {wasm} from './native.js';
import {jetTrial,defaultCells,visualBins} from './jet-feedback.js';
import {DataTexture,RGBAFormat,FloatType,Vector4} from './vendor/three.module.min.js';

const params=new URLSearchParams(globalThis.location?.search);
export const showJetFeedback=jetTrial&&params.get('jetVisual')!=='0';
const capacity=defaultCells.capacity;
export const feedbackSampleBudget=8192;
const row=new Int32Array(wasm.memory.buffer,wasm.spray_feedback_rows(),capacity*4);
const samples=new Float32Array(wasm.memory.buffer,wasm.spray_feedback_history(),feedbackSampleBudget*4);
let lastState,lastGrid,activeSeries,count=0;

export function stageJetVisual(s,enabled=showJetFeedback) {
  const state=enabled?s.jetFeedback:null;
  const grid=s.jetFeedbackGrid??defaultCells, series=s.series??0;
  if(state===lastState&&grid===lastGrid&&series===activeSeries)return count;
  lastState=state;lastGrid=grid;activeSeries=series;
  if(!state?.cells.size){
    if(count)wasm.spray_feedback(0,0,0,0,0);
    return count=0;
  }
  const cells=[...state.cells.values()]
    .filter(cell=>cell.series===series&&cell.history?.length)
    .sort((a,b)=>a.a-b.a||a.b-b.b).slice(0,capacity);
  const wanted=cells.reduce((n,cell)=>n+cell.history.length,0);
  // Only the staging table is compressed if a long multi-contact event
  // fills it. Keep both ends and as many interior causal gates as fit.
  const quota=wanted<=feedbackSampleBudget?visualBins:Math.floor(feedbackSampleBudget/cells.length);
  let start=0;
  for(let i=0;i<cells.length;i++){
    const cell=cells[i],history=cell.history,len=Math.min(quota,history.length);
    row.set([cell.a,cell.b,start,len],4*i);
    for(let j=0;j<len;j++){
      const k=len===history.length?j:Math.round(j*(history.length-1)/(len-1));
      samples.set(history[k],4*(start+j));
    }
    start+=len;
  }
  count=cells.length;
  wasm.spray_feedback(count,grid.width,grid.release,grid.shiftX??0,grid.shiftT??0);
  return count;
}

// The crest texture remains on the prescribed geometry. Translate only
// existing entrained-air detail by the time integral of p/m on each label.
export function integratedSlip(history,now){
  const d=[0,0,0];
  for(let i=0;i<history.length;i++){
    const [t,x,y,z]=history[i];
    if(t>=now)break;
    const dt=Math.min(now,history[i+1]?.[0]??now)-t;
    d[0]+=dt*x;d[1]+=dt*y;d[2]+=dt*z;
  }
  return d;
}

const skinSize=64;
export function makeJetSkin(uniforms){
  const data=new Float32Array(4*skinSize*skinSize);
  const texture=new DataTexture(data,skinSize,skinSize,RGBAFormat,FloatType);
  const chart=new Vector4();
  uniforms.jetSkin={value:texture};
  uniforms.jetSkinChart={value:chart};
  let previous,clock;
  return function update(s){
    const state=s.jetFeedback, now=s.t-1, series=s.series??0;
    if(state===previous&&clock===now)return;
    previous=state;clock=now;
    const cells=state?.cells;
    if(!cells?.size){
      chart.z=0;
      return;
    }
    const latest=Array.from(cells.values()).at(-1);
    if(latest.series!==series){
      chart.z=0;
      return;
    }
    const grid=s.jetFeedbackGrid??defaultCells;
    const a0=latest.a-skinSize/2,b0=latest.b-skinSize/2;
    data.fill(0);
    let active=0;
    for(const cell of cells.values()){
      const a=cell.a-a0,b=cell.b-b0;
      if(a<1||b<1||a>=skinSize-1||b>=skinSize-1||cell.series!==series||!cell.history?.length)continue;
      const slip=integratedSlip(cell.history,now);
      if(!slip.some(Boolean))continue;
      data.set(slip,4*(a+b*skinSize));
      active++;
    }
    if(!active){
      chart.z=0;
      return;
    }
    chart.set((grid.shiftX??0)+(a0+.5)*grid.width,(grid.shiftT??0)+(b0+.5)*grid.release,
      1/grid.width,1/grid.release);
    texture.needsUpdate=true;
  };
}

export const jetSkinSampling=/*glsl*/`
#ifdef JET_SKIN
uniform highp sampler2D jetSkin;
uniform vec4 jetSkinChart;
vec3 jetSlip(vec2 label){
  if(jetSkinChart.z<=0.)return vec3(0.);
  vec2 p=(label-jetSkinChart.xy)*jetSkinChart.zw;
  if(any(lessThan(p,vec2(0.)))||any(greaterThanEqual(p,vec2(${skinSize-1}.))))return vec3(0.);
  ivec2 i=ivec2(floor(p));
  vec2 t=fract(p);
  vec3 a=mix(texelFetch(jetSkin,i,0).rgb,texelFetch(jetSkin,i+ivec2(1,0),0).rgb,t.x);
  vec3 b=mix(texelFetch(jetSkin,i+ivec2(0,1),0).rgb,texelFetch(jetSkin,i+ivec2(1,1),0).rgb,t.x);
  return mix(a,b,t.y);
}
#endif
`;
