import * as T from './vendor/three.module.min.js';
import {begin,end} from './native.js';

// Opaque sea only. Keep the folded jet in camera depth. A single-valued
// surface-height lookup would miss the roof and hanging edge. The depth
// image is optical only and cannot feed back into support or contacts.
export function rollerDepth(mesh,uniforms){
  const off=new URLSearchParams(globalThis.location?.search).get('rollerDepth')==='off';
  const depth={value:null},texel={value:new T.Vector4()};
  Object.assign(uniforms,{seaDepth:depth,seaPixel:texel});
  const shell=new T.Mesh(mesh.geometry,new T.ShaderMaterial({
    side:T.DoubleSide,colorWrite:false,
    vertexShader:'void main(){gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
    fragmentShader:'void main(){gl_FragColor=vec4(0.);}'
  }));
  shell.frustumCulled=false;
  const pass=new T.Scene(),size=new T.Vector2();
  pass.add(shell);
  let target;
  return (renderer,camera,visible)=>{
    const uv=texel.value;
    uv.x=0;
    if(!visible||off)return;
    const start=begin();
    renderer.getDrawingBufferSize(size);
    const scale=Math.min(.5,800/size.width,520/size.height);
    const w=Math.max(1,Math.round(size.width*scale)),h=Math.max(1,Math.round(size.height*scale));
    if(!target){
      target=new T.WebGLRenderTarget(w,h,{generateMipmaps:false,depthTexture:new T.DepthTexture(w,h,T.UnsignedIntType)});
      depth.value=target.depthTexture;
    }else if(target.width!==w||target.height!==h){
      target.setSize(w,h);
    }
    uv.set(1/size.width,1/size.height,w,h);
    const prev=renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(pass,camera);
    renderer.setRenderTarget(prev);
    end('water.rollerDepth',start);
  };
}

// Compare four neighbouring samples in metric eye distance *before*
// interpolation. Filtering depths directly would invent a wall between
// the lip and the distant ocean. Outside the footprint, clamp to the edge.
export const visiblePlume=/* glsl */`
uniform highp sampler2D seaDepth;
uniform highp vec4 seaPixel;
uniform highp mat4 projectionMatrix;
float pathSample(vec2 q,float z,float rate){
  float raw=texture2D(seaDepth,q).r;
  float stop=projectionMatrix[3].z/(2.*raw-1.+projectionMatrix[2].z);
  return clamp((stop-z)*rate,0.,1.);
}
float exposedPath(float range,float thickness){
  if(seaPixel.x==0.)return 1.;
  float z=1./gl_FragCoord.w;
  float rate=range/(thickness*z);
  vec2 pixel=gl_FragCoord.xy*seaPixel.xy*seaPixel.zw-.5;
  vec2 off=1./seaPixel.zw;
  vec2 f=fract(pixel),q=(floor(pixel)+.5)*off;
  return mix(mix(pathSample(q,z,rate),pathSample(q+vec2(off.x,0.),z,rate),f.x),
             mix(pathSample(q+vec2(0.,off.y),z,rate),pathSample(q+off,z,rate),f.x),f.y);
}
`;
