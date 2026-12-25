import * as T from './vendor/three.module.min.js';

// A metre-scale height field, pre-differentiated once so the three
// projections need just one filtered read each. Store signed slopes in RG
// and independent, slower bands for suspended air and foam in BA. Wrap the
// derivative stencil too, otherwise every repeat leaves a line in the sun.
let map;
export function surfaceTile(noise){
  if(map)return map;
  const {data,width:n}=noise.image,mask=n-1;
  const packed=new Uint8Array(n*n*4);
  const h=(x,y)=>{
    const index=4*((y&mask)*n+(x&mask));
    return data[index]+.47*data[index+1]+.13*data[index+2];
  };
  const encode=s=>Math.min(255,Math.max(0,Math.round(128+s)));
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=4*(y*n+x);
    packed[i]=encode(1.15*(h(x+1,y)-h(x-1,y))+.61*(h(x+4,y)-h(x-4,y)));
    packed[i+1]=encode(1.15*(h(x,y+1)-h(x,y-1))+.61*(h(x,y+4)-h(x,y-4)));
    packed[i+2]=data[i];
    packed[i+3]=data[i+1];
  }
  map=new T.DataTexture(packed,n,n);
  map.userData.variance=slopeVariance(packed,n);
  map.generateMipmaps=true;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// Average unresolved slope variance per axis at each mip, in tile units.
// Account for the slopes actually stored after RG8 quantization. This
// table trades LEAN's spatially varying covariance for no extra reads.
// The 512-pixel periodic tile has exactly ten levels including level 0.
export function slopeVariance(bytes,n){
  const levels=new Float32Array(1+Math.log2(n));
  const data=new Float32Array(n*n*2);
  for(let k=0;k<n*n;k++)for(let c=0;c<2;c++)data[2*k+c]=(bytes[4*k+c]-128)/255;
  let base=0;
  for(let m=0;m<levels.length;m++){
    let sum=0;
    for(let i=0;i<2*n*n;i++)sum+=data[i]**2;
    const second=sum/(2*n*n);
    if(!m)base=second;
    levels[m]=Math.max(0,base-second);
    for(let y=0;y<n>>1;y++)for(let x=0;x<n>>1;x++)for(let c=0;c<2;c++){
      const j=4*(y*n+x)+c;
      data[y*n+2*x+c]=.25*(data[j]+data[j+2]+data[j+2*n]+data[j+2*n+2]);
    }
    n>>=1;
  }
  return levels;
}

export const surfaceLight=/* glsl */`
uniform sampler2D skinTile;
uniform float slopeLoss[10];
// Estimate the footprint before view-dependent branches. Rotating the
// triplanar frame leaves the footprint length unchanged. A tilted mirror
// deflects a ray through twice the tilt, giving four times the variance.
float reflectedVariance(vec3 p,float amplitude){
  vec3 dx=dFdx(p),dy=dFdy(p);
  float extent=max(dot(dx,dx),dot(dy,dy));
  float lod=clamp(.5*log2(max(1.,extent*(512./10.7)*(512./10.7))),0.,9.);
  int lo=min(8,int(lod));
  return 4.*amplitude*amplitude*mix(slopeLoss[lo],slopeLoss[lo+1],lod-float(lo));
}
// Convolve the small-angle highlight with the missing slope distribution.
// Preserve the integral of cos(theta)^p over the reflection hemisphere.
float glintLobe(float cosine,float power,float variance){
  float filtered=power/(1.+variance*power);
  return (filtered+1.)/(power+1.)*pow(clamp(cosine,0.,1.),filtered);
}
// Local slab approximation. Snell gives the angle inside water, avoiding
// both an infinite grazing path and attenuation by the air of the cavity.
float inWaterPath(float thickness,float cosine){
  return thickness*inversesqrt(1.-(1.-cosine*cosine)/(1.333*1.333));
}
// Schlick approximation for air to water (index about 1.33).
float waterFresnel(float cosine){
  float q=1.-clamp(cosine,0.,1.);
  return .0204+.9796*q*q*q*q*q;
}
// Rotate the entire basis, so the repeat axes don't line up with the crest.
// Weight by the geometric normal, never the view direction or a bumped normal.
const mat3 axes=mat3(.36,.48,-.80, .80,-.60,0., .48,.64,.60);
struct Skin { vec3 gradient; vec2 air; };
Skin projectedSkin(vec3 p,vec3 weights){
  vec3 uv=axes*p*(1./10.7);
  vec4 x=texture2D(skinTile,uv.yz+vec2(.17,.63));
  vec4 y=texture2D(skinTile,uv.zx+vec2(.52,.34));
  vec4 z=texture2D(skinTile,uv.xy);
  vec2 gx=x.rg-128./255.,gy=y.rg-128./255.,gz=z.rg-128./255.;
  // Lift the planar derivatives into a common frame before blending.
  vec3 gradient=vec3(0.,gx)*weights.x+vec3(gy.y,0.,gy.x)*weights.y+vec3(gz,0.)*weights.z;
  return Skin(gradient*axes,x.ba*weights.x+y.ba*weights.y+z.ba*weights.z);
}
vec3 planeWeights(vec3 n){
  vec3 w=axes*n;
  w*=w; w*=w;
  return w/max(.0001,w.x+w.y+w.z);
}
Skin tangentSkin(Skin layer,vec3 n,float gain){
  layer.gradient=gain*(layer.gradient-n*dot(n,layer.gradient));
  layer.air=clamp(.5+(layer.air-.5)*gain,0.,1.);
  return layer;
}
`;

export const movingSkin=/* glsl */`
// Slower swirls under the surface have a different repeat and drift.
// They carry colour, leaving the optical normal to the moving skin.
vec3 suspendedAir(sampler2D noiseMap,vec3 p,vec3 w){
  vec3 q=(axes*p)*.036;
  vec3 a=texture2D(noiseMap,q.yz).rgb*w.x
       + texture2D(noiseMap,q.zx+vec2(.09,.35)).rgb*w.y
       + texture2D(noiseMap,q.xy+vec2(.57,.21)).rgb*w.z;
  return .5+(a-.5)*inversesqrt(dot(w,w));
}
// A short local backtrace. Retire each projection at zero weight before
// restarting it, bounding shear even on the fastest part of the curling jet.
Skin traceSkin(vec3 p,vec3 n,vec3 w,vec3 speed,float drop,float clock){
  const float period=.84;
  vec2 ages=fract(clock/period+vec2(.5,0.))-.5;
  float blend=smoothstep(0.,.5,abs(ages.x));
  ages*=period;
  vec3 halfGravity=vec3(0.,-4.905*drop,0.);
  Skin a=projectedSkin(p-ages.x*(speed-ages.x*halfGravity),w);
  Skin b=projectedSkin(p-ages.y*(speed-ages.y*halfGravity),w);
  // Preserve variance where independent samples overlap. Slow water
  // retraces nearly the same patch, so needs no phase compensation.
  float independence=smoothstep(0.,2.,dot(speed,speed));
  float gain=inversesqrt(dot(w,w)*(1.-2.*independence*blend*(1.-blend)));
  return tangentSkin(Skin(mix(a.gradient,b.gradient,blend),mix(a.air,b.air,blend)),n,gain);
}
`;

// The native mesh is translated around the rider. Undo that origin and the
// cosmetic column offsets before projecting. Approximate the transport from
// dynamics.flow with the mean translation of the wave plus the resolved
// uphill tangent. Fine turbulence is supplied by the tracer field separately.
export const waveTransport=/* glsl */`
uniform sampler2D columns;
uniform float time,shoreSpeed;
uniform vec4 surf;
varying vec4 vFlow; // wave Z, shore-frame velocity YZ, ballistic fraction
void transport(vec3 p,vec3 n,float a,float age,float releaseSpeed){
  vec4 column=texelFetch(columns,ivec2(gl_VertexID%textureSize(columns,0).x,0),0);
  float z=p.z-column.x-column.y*clamp(1.+a*.14,0.,1.);
  float t=time-1.;
  vec2 up=vec2(-n.z,n.y)/max(.0001,length(n.yz));
  float translation=-shoreSpeed*up.y;
  float upper=smoothstep(2.36,2.81,a);
  float drain=2.85*smoothstep(2.1,5.1,t);
  float stream=mix(translation,shoreSpeed,smoothstep(0.,.55,a))
              +1.65*upper-drain*smoothstep(0.,1.18,a);
  float jet=0.;
  if(surf.y>.5){
    float shoulder=2.7-.52*smoothstep(1.15,3.75,t);
    float power=smoothstep(1.1,13.1,column.w)*(1.-smoothstep(shoulder,shoulder+.88,a));
    stream=mix(translation,5.1+1.15*upper-1.9*smoothstep(2.6,5.6,t),power*smoothstep(0.,1.06,a));
  }else if(age<0.){
    stream=translation+up.y*(drain-1.65)*exp(age/max(1.,column.w));
  }else{
    jet=smoothstep(2.91,3.16,a)*smoothstep(0.,.12,age);
  }
  vec2 flow=mix(up*stream,vec2(-9.81*max(0.,age),releaseSpeed>0.?releaseSpeed:column.z),jet);
  vFlow=vec4(z,flow.x,flow.y+shoreSpeed,jet);
}
`;
