// Transport optical tracers on the GPU. Height, eddy velocities and impact
// forcing stay authoritative in Rust, even when stepping without a draw.
import * as T from './vendor/three.module.min.js';

const vertexShader=`
void main(){gl_Position=vec4(position.xy,0.,1.);}`;
const fragmentShader=`
uniform highp sampler2D forceField,prior,lines;
uniform vec4 transfer;
#ifdef VENT_RAFTS
  uniform highp sampler2D rafts;
  uniform float lifetime;
#endif
uniform vec3 dtFactors;
uniform int shiftCells;
uniform bool resetField;
layout(location=0) out vec4 state;
layout(location=1) out vec4 packedField;
vec2 packDrift(vec2 uv){
  vec2 e=max(abs(uv)-.85,vec2(0.));
  return sign(uv)*(min(abs(uv),vec2(.85))+e/(1.+e/.76));
}
void main(){
  ivec2 ij=ivec2(gl_FragCoord.xy);
  vec4 v=texelFetch(forceField,ij,0);
  vec2 line=texelFetch(lines,ivec2(ij.y,0),0).xy;
  float edge=texelFetch(lines,ivec2(ij.x,0),0).z*line.y;
  // Split off the integer translation before adding the velocity. Keep
  // subpixel motion precise on the right and top of the moving patch.
  vec2 stepBack=-dtFactors.x*vec2(v.x,v.y+line.x);
  ivec2 src=ij+ivec2(shiftCells,0)+ivec2(floor(stepBack));
  vec4 old=vec4(0.);
  if(!resetField && all(greaterThanEqual(src,ivec2(0))) &&
      all(lessThan(src,textureSize(prior,0)-1))){
    vec2 f=fract(stepBack);
    vec4 a=mix(texelFetch(prior,src,0),texelFetchOffset(prior,src,0,ivec2(1,0)),f.x);
    vec4 b=mix(texelFetchOffset(prior,src,0,ivec2(0,1)),texelFetchOffset(prior,src,0,ivec2(1,1)),f.x);
    old=mix(a,b,f.y);
  }
  state.xy=edge*(old.xy*dtFactors.y+v.xy*dtFactors.z);
  state.z=edge*(old.z*transfer.y+old.w*transfer.z+v.z*transfer.w);
  #ifdef VENT_RAFTS
    // This air is already emerging. A second rise delay would
    // shift the surface trace away from the simulated cloud.
    if(ij.y<textureSize(rafts,0).y){
      state.z+=edge*texelFetch(rafts,ij,0).r*lifetime;
    }
  #endif
  state.w=edge*(old.w*transfer.x+v.z*(1.-transfer.x)*.5);
  vec4 pixels=vec4(128.+78.*packDrift(state.xy),255.*state.z/(1.+state.z),128.+550.*v.w);
  packedField=roundEven(clamp(pixels,0.,255.))/255.;
}`;

// Each region owns independent ping-pong history. Switching between a
// replay and a paused ride never needs to read pixels back to the CPU.
export function foamAdvection(renderer,w,h,scale,mean,xFade,yFade,rows=0){
  if(!renderer.getContext().getExtension('EXT_color_buffer_float'))return null;
  const targets=[0,1].map(()=>{
    const rt=new T.WebGLRenderTarget(w,h,{count:2,depthBuffer:false,generateMipmaps:false});
    const history=rt.textures[0];
    history.type=T.FloatType;
    history.minFilter=history.magFilter=T.NearestFilter;
    return rt;
  });
  const W=Math.max(w,h),data=new Float32Array(W*4);
  for(let i=0;i<W;i++){
    if(i<h){data[i*4]=mean[i];data[i*4+1]=yFade[i]}
    if(i<w)data[i*4+2]=xFade[i];
  }
  const lines=new T.DataTexture(data,W,1,T.RGBAFormat,T.FloatType);
  lines.needsUpdate=true;
  const forceField=new T.DataTexture(null,w,h,T.RGBAFormat,T.FloatType);
  // Same exact two-reservoir integration as water.rs over one 60 Hz tick.
  const dt=1/60,rise=.24/.12,loss=1/1.6;
  const vent=Math.exp(-rise*dt),fade=Math.exp(-loss*dt);
  const transfer=rise*(fade-vent)/(rise-loss);
  const rafts=rows?new T.DataTexture(null,w,rows,T.RedFormat,T.FloatType):null;
  const uniforms={
    ...rafts&&{rafts:{value:rafts},lifetime:{value:(1-fade)/loss}},
    forceField:{value:forceField},lines:{value:lines},
    transfer:{value:new T.Vector4(vent,fade,transfer,(1-fade)/loss-transfer/rise)},
    dtFactors:{value:new T.Vector3(scale*dt,Math.exp(-.88*dt),dt)},
    prior:{value:targets[0].texture},shiftCells:{value:0},resetField:{value:true}
  };
  const mat=new T.ShaderMaterial({defines:rafts?{VENT_RAFTS:1}:{},glslVersion:T.GLSL3,vertexShader,fragmentShader,uniforms,
    depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false});
  const scene=new T.Scene(),camera=new T.Camera(),tri=new T.BufferGeometry();
  tri.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  const mesh=new T.Mesh(tri,mat);
  mesh.frustumCulled=false;scene.add(mesh);
  let dest=0;
  function step(input,dx,init,area){
    if(rafts){rafts.image.data=area;rafts.needsUpdate=true}
    forceField.image.data=input;
    forceField.needsUpdate=true;
    uniforms.prior.value=targets[dest].texture;
    uniforms.shiftCells.value=dx;
    uniforms.resetField.value=init;
    const previous=renderer.getRenderTarget(),auto=renderer.autoClear;
    try{
      renderer.autoClear=false;
      renderer.setRenderTarget(targets[1-dest]);
      renderer.render(scene,camera);
      dest=1-dest;
    }finally{
      renderer.setRenderTarget(previous);
      renderer.autoClear=auto;
    }
  }
  return {step,get target(){return targets[dest]},get texture(){return targets[dest].textures[1]}};
}
