import {surgeWest} from './surge-window.js';
import * as T from './vendor/three.module.min.js';
import {wasm,begin,end} from './native.js';
import {droplets} from './daylight.js';
import {sprayAir} from './spray-state.js';
import {transmission} from './transmission.js';

import {surgeNoise} from './surge-noise.js';
let turbulence;
function turbulenceTexture(){
  if(turbulence)return turbulence;
  const n=48;
  turbulence=new T.Data3DTexture(surgeNoise(n),n,n,n);
  turbulence.format=T.RGBAFormat;
  turbulence.type=T.UnsignedByteType;
  turbulence.wrapS=turbulence.wrapT=turbulence.wrapR=T.RepeatWrapping;
  turbulence.magFilter=turbulence.minFilter=T.LinearFilter;
  turbulence.generateMipmaps=false;
  turbulence.needsUpdate=true;
  return turbulence;
}

export function makeSurge(scene,uniforms){
  const nx=96,ny=28,nz=36;
  const packed=new Float32Array(wasm.memory.buffer,wasm.surge_ptr(),7*4096);
  const texels=new Uint8Array(wasm.memory.buffer,wasm.surge_grid(),2*nx*ny*nz);
  const span=new Float32Array(wasm.memory.buffer,wasm.surge_span(),6);
  const low=new T.Vector3(),high=new T.Vector3();
  const field=new T.Data3DTexture(texels,nx,ny,nz);
  field.format=T.RGFormat;field.type=T.UnsignedByteType;
  field.magFilter=field.minFilter=T.LinearFilter;
  field.generateMipmaps=false;field.unpackAlignment=1;
  const corner=new T.Vector3(),size=new T.Vector3(nx,ny,nz);
  const world=new T.Vector3();
  const mat=new T.ShaderMaterial({
    uniforms:{...uniforms,low:{value:low},high:{value:high},fan:{value:field},corner:{value:corner},extent:{value:size},
      turbulence:{value:turbulenceTexture()},fanWorld:{value:world}},
    depthWrite:false,transparent:true,side:T.BackSide,
    vertexShader:`varying vec3 boundary;
      void main(){boundary=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(boundary,1.);}`,
    fragmentShader:droplets+sprayAir+transmission+`
      uniform highp sampler3D fan;
      uniform sampler2D seaDepth,uNoise;
      uniform vec4 seaPixel;
      uniform mat4 projectionMatrix;
      uniform vec3 low,high,corner,extent,uSun,sprayFocus;
      uniform float time,travel;
      varying vec3 boundary;
      uniform highp sampler3D turbulence;
      uniform vec3 fanWorld;
      float depthAt(float z){
        return projectionMatrix[3].z/(2.*z-1.+projectionMatrix[2].z);
      }
      void main(){
        vec3 ray=normalize(boundary-cameraPosition);
        vec3 inv=sign(ray)/max(abs(ray),vec3(.00001));
        vec3 p0=(corner-cameraPosition)*inv,p1=(corner+extent-cameraPosition)*inv;
        vec3 lo=min(p0,p1);
        float start=max(.10,max(lo.x,max(lo.y,lo.z)));
        float farM=distance(cameraPosition,boundary);
        float eyeDir=max(.0001,-(mat3(viewMatrix)*ray).z);
        if(seaPixel.x>0.)farM=min(farM,depthAt(texture2D(seaDepth,gl_FragCoord.xy*seaPixel.xy).r)/eyeDir+.12);
        if(farM<=start)discard;
        float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        float stride=max(.38,(farM-start)/52.);
        // The unwarped sample gates every density lookup. Clip only
        // empty space, preserving the original step size and phase.
        float first=start,last=farM;
        if(all(greaterThan(abs(ray),vec3(.00001)))){
          vec3 entry=(low-cameraPosition)*inv,exitPlane=(high-cameraPosition)*inv;
          vec3 a=min(entry,exitPlane),b=max(entry,exitPlane);
          first=max(start,max(a.x,max(a.y,a.z)));
          last=min(farM,min(b.x,min(b.y,b.z)));
        }
        if(first>last)discard;
        int offset=int(floor((first-start)/stride));
        float t,opacity=0.,depth=farM;
        vec3 rgb=vec3(0.);
        float moment=0.;
        vec3 rig=sprayFocus-cameraPosition;
        float along=dot(rig,ray);
        float clear=smoothstep(.48,1.8,length(rig-ray*along));
        for(int i=offset;i<54;i++){
          float left=start+float(i)*stride;
          if(left>=last||opacity>.992)break;
          float ds=min(stride,farM-left);
          t=left+ds*mix(.375,.625,jitter);
          vec3 w=cameraPosition+t*ray;
          vec3 tex=(w-corner)/extent;
          vec2 value=texture(fan,tex).rg;
          // Advect a smooth periodic volume in shore coordinates.
          // The field's outer cover is porous, while dense cores keep
          // their integrated opacity and the upstream native shadow.
          if(value.r>.002){
            vec3 p=w+fanWorld-vec3(.75,3.,2.7)*time;
            vec4 coarse=texture(turbulence,p/25.)-.5;
            vec3 pore=(p+2.*coarse.xyz)/8.4+vec3(.19,.31,.47);
            vec4 fine=texture(turbulence,pore)-.5;
            vec3 warp=2.4*coarse.xyz+.65*fine.xyz;
            vec2 phase=texture(fan,tex+warp/extent).rg;
            float outer=1.-smoothstep(.20,.68,phase.r);
            float porosity=smoothstep(-.20,.19,coarse.a+.68*fine.a);
            float clump=clamp(.94+2.4*coarse.g+1.65*fine.a,.17,1.78);
            float body=phase.r*phase.r*mix(clump,porosity,outer);
            vec3 walls=min(w-corner,corner+extent-w);
            float aperture=smoothstep(0.,2.2,min(walls.x,walls.z))*smoothstep(0.,2.4,walls.y);
            float sigma=18.*body*aperture*smoothstep(.004,.045,value.r);
            float veil=mix(1.,clear,smoothstep(0.,1.,along-t));
            float alpha=(1.-exp(-sigma*ds))*(1.-opacity)*mix(.035,1.,veil);
            if(alpha>.000025){
              // Resample the next half metre toward the sun. Use the
              // original integrated shadow for the wide dark side.
              float sunward=texture(fan,tex+(warp+.72*uSun)/extent).r;
              float lightPore=texture(turbulence,pore+.054*uSun).a-.5;
              float shape=clamp((phase.r-sunward)*3.1+2.1*(fine.a-lightPore),-.32,.55);
              float incident=clamp(pow(phase.g,.65)+shape+.30*coarse.g+.13*fine.z,0.,1.);
              float fill=clamp((w.y+.7)/16.,0.,1.);
              vec3 shade=mix(vec3(.34,.43,.54),vec3(.66,.72,.80),fill);
              vec3 c=mix(shade,vec3(1.045,1.053,1.063),incident);
              rgb+=alpha*c;
              opacity+=alpha;
              moment+=alpha*t;
            }
          }
        }
        if(opacity<.0005)discard;
        depth=moment/opacity;
        float z=depth*eyeDir;
        gl_FragDepth=.5*(projectionMatrix[3].z/z-projectionMatrix[2].z+1.);
        vec3 light=sprayLight(rgb/opacity,depth);
        gl_FragColor=vec4(throughWater(light,cameraPosition+depth*ray,.86),opacity);
      }`
  });
  const mesh=new T.Mesh(new T.BoxGeometry(nx,ny,nz),mat);
  mesh.name='Impact cloud';mesh.renderOrder=2;scene.add(mesh);
  return (s,state)=>{
    const a=state?.risersA,b=state?.risersB;
    mesh.visible=!!(a?.length||b?.length);
    if(!mesh.visible)return;
    const start=begin();
    // Anchor detail in shore coordinates, independent of voxel origin.
    world.set(s.travel,0,(s.t-1)*uniforms.shoreSpeed.value);
    const baseWest=Math.floor(s.travel-s.pocket)-85;
    const west=surgeWest(baseWest,nx,a,b,state.phase);
    const put=(source,fraction,reset)=>{
      for(let i=0;i<source.length||!i;i+=packed.length){
        const n=Math.min(packed.length,source.length-i);
        if(n)packed.set(source.subarray(i,i+n));
        wasm.surge_add(n/7,fraction,west,reset&&!i);
      }
    };
    put(a,1-state.phase,true);
    if(state.phase)put(b,state.phase,false);
    const sun=uniforms.uSun.value;
    mesh.visible=wasm.surge_light(sun.x,sun.y,sun.z)>.0001;
    corner.set(west-s.travel,-3,-2);
    low.fromArray(span).add(corner);high.fromArray(span,3).add(corner);
    mesh.position.copy(corner).addScaledVector(size,.5);
    field.needsUpdate=true;
    end('spray.cloud',start);
  };
}
