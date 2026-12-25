// Each instance represents one crest release. Previous 480 ms of releases
// come from the same native reconstruction as the CPU comparison. The
// vertex pass handles only subsequent optical fragments and air exchange.
import {wasm} from './native.js';
import * as T from './vendor/three.module.min.js';

// Seven LCG draws per vertex in fragments.rs. Compose the affine jump
// ahead once so every vertex gets the same random stream in any draw order.
export function jumps(count){
  const jump=new Uint32Array(2*count);
  let a=1,b=0;
  for(let i=0;i<count;i++){
    jump[2*i]=a;jump[2*i+1]=b;
    for(let k=0;k<7;k++){
      a=Math.imul(a,1664525);
      b=Math.imul(b,1664525)+1013904223;
    }
  }
  return jump;
}

export function makeFlight(){
  const n=wasm.fragments_per_launch(),max=wasm.fragments_capacity()/n;
  const g=new T.InstancedBufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(3*n),3));
  const skip=new T.BufferAttribute(jumps(n),2);
  skip.gpuType=T.IntType;
  g.setAttribute('skipAhead',skip);
  const buf=wasm.memory.buffer;
  const stream=new T.InstancedInterleavedBuffer(
    new Float32Array(buf,wasm.fragments_packets(),14*max),14);
  stream.setUsage(T.DynamicDrawUsage);
  for(const [i,name] of ['launch','velocityMass','dispersion','seedPair'].entries())
    g.setAttribute(name,new T.InterleavedBufferAttribute(stream,i===3?2:4,4*i));
  // Alias the same 32-bit positions as Mesh::water. No resampling or
  // single-valued approximation to the lip. bed() ends on the lower face.
  const w=wasm.sea_width(),h=wasm.sea_bed_rows();
  const texture=new T.DataTexture(new Float32Array(buf,wasm.sea_xyz(),3*w*h),w,h,T.RGBFormat,T.FloatType);
  texture.internalFormat='RGB32F';
  const air=new T.Vector2();
  function step(wx,wz){
    const count=g.instanceCount=wasm.fragments_launch();
    if(count){
      stream.clearUpdateRanges();stream.addUpdateRange(0,count*14);
      stream.needsUpdate=texture.needsUpdate=true;
      air.set(wx,wz);
    }
    return count;
  }
  return {g,step,bindings:{jetBed:{value:texture},jetAir:{value:air},dropCount:{value:n}}};
}

export const flightShader=`
  in vec4 launch,velocityMass,dispersion;
  in vec2 seedPair;
  in uvec2 skipAhead;
  uniform highp sampler2D jetBed;
  uniform vec2 jetAir;
  uniform float dropCount;
  float nextFloat(inout uint seed){
    seed=seed*1664525u+1013904223u;
    return float(seed)*(1./4294967296.);
  }
  float bound01(float x){return clamp(x,0.,1.);}
  vec3 nodeAt(int col,int row){return texelFetch(jetBed,ivec2(col,row),0).xyz;}
  float bedColumn(int col,int endRow,float z){
    int lo=0,hi=endRow;
    while(hi-lo>1){
      int j=(lo+hi)>>1;
      if(nodeAt(col,j).z>z)lo=j;else hi=j;
    }
    vec2 a=nodeAt(col,lo).yz,b=nodeAt(col,hi).yz;
    return mix(a.x,b.x,bound01((a.y-z)/max(.001,a.y-b.y)));
  }
  float waterAt(float x,float z){
    ivec2 last=textureSize(jetBed,0)-ivec2(1);
    int lo=0,hi=last.x;
    while(hi-lo>1){
      int i=(lo+hi)>>1;
      if(nodeAt(i,0).x<x)lo=i;else hi=i;
    }
    float l=nodeAt(lo,0).x;
    float f=bound01((x-l)/(nodeAt(hi,0).x-l));
    return mix(bedColumn(lo,last.y,z),bedColumn(hi,last.y,z),f);
  }
  bool dropFlight(out vec3 pos,out vec3 vel,out vec4 parcel){
    uint seed=(uint(seedPair.x)<<16)|uint(seedPair.y);
    seed=skipAhead.x*seed+skipAhead.y;
    int j=gl_VertexID;
    float age=launch.w;
    float a=age-.115*(float(j)+nextFloat(seed))/dropCount;
    if(a<=0.)return false;
    float tiny=nextFloat(seed);
    float sizeRand=nextFloat(seed);
    float tint=nextFloat(seed);
    float side=nextFloat(seed)-.5;
    float height=nextFloat(seed)-.5;
    float outward=nextFloat(seed)-.32;
    bool mist=j%3==0||(j==7&&dispersion.w>.5);
    float diam=mist?(.19+.57*tiny)*sqrt(dispersion.x):.021+.112*sizeRand*sizeRand;
    float gain=dispersion.y*(.44+2.33*tiny);
    float tau=mist?.22+.56*sizeRand:.46+.95*tiny;
    float decay=exp(-a/tau);
    vec3 terminal=vec3(jetAir.x,-9.81*tau,jetAir.y);
    vec3 delta=velocityMass.xyz+gain*vec3(side,height,outward)-terminal;
    pos=launch.xyz+terminal*a+delta*(tau*(1.-decay));
    pos.x+=side*diam*.41;
    float gap=pos.y-waterAt(pos.x,pos.z);
    if(gap<=0.)return false;
    float dilution=mist?(.13+.52*dispersion.z+.71*(1.-smoothstep(0.,1.7,gap)))*exp(-3.1*a):.77;
    float alpha=velocityMass.w*dilution*smoothstep(0.,.043,a)*smoothstep(0.,.115,.48-age)
      *smoothstep(0.,.12+diam*.4,gap);
    if(alpha<.008)return false;
    vel=terminal+decay*delta;
    parcel=vec4(diam,alpha,tint,mist?1.:0.);
    return true;
  }
`;
