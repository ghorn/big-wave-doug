import {wasm,begin,end} from './native.js';
import {sprayAir,publish,prepareSources} from './spray-state.js';
// The outer and inner splash-up sheets are cross sections of the same
// volume flux as the solver's airborne parcels, sampled at finer X spacing.
// Age runs across each sheet. An empty launch leaves an actual hole.
import {droplets} from './daylight.js';
import * as T from './vendor/three.module.min.js';
const cols=225,rows=44,size=rows*cols+1220;
export function makeSplash(scene,uniforms){
  const g=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(2*size*3),3);
  const flux=new T.BufferAttribute(new Float32Array(2*size*4),4);

  g.setAttribute('position',pos);g.setAttribute('flux',flux);
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`
      uniform float frameHeight;
      uniform vec3 sprayFocus,uSun;
      varying vec3 lightDir;
      varying float distanceM,visible;
      attribute vec4 flux;
      varying vec4 water;
      varying vec3 p;
      void main(){
        water=flux;p=position;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        float diameter=.61+.43*flux.y+.19*flux.x;
        gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(diameter*frameHeight*.5*projectionMatrix[1][1]/max(.01,-mv.z),1.,.42*frameHeight);
        // Eye distance and spray-focus attenuation are constant
        // across each packet. Express the light in billboard axes.
        lightDir=mat3(viewMatrix)*uSun;
        vec3 ray=sprayFocus-cameraPosition;
        vec3 view=position-cameraPosition;
        distanceM=length(view);
        float f=clamp(dot(view,ray)/max(dot(ray,ray),.01),0.,1.);
        water.y*=smoothstep(.36,2.67,-mv.z);
        visible=smoothstep(-.24,.23,water.z)
                *(.06+.94*smoothstep(.45,1.59,length(view-f*ray)));
        // The stationary seam samples the whole footprint. Preserve
        // optical weight independently of point diameter and colour.
        if(flux.w<0.){visible*=-flux.w;water.w=.84;}
        if(water.y*visible<=0.)gl_Position=vec4(2.,2.,2.,1.);
      }`,
    fragmentShader:droplets+sprayAir+`
      uniform vec3 foamTint;
      varying float distanceM,visible;
      varying vec3 lightDir;
      uniform sampler2D uNoise;
      uniform float time,travel;
      varying vec4 water;
      varying vec3 p;
      void main(){
        // Advect detail with launch time, distinct from the jet behind it.
        vec2 q=gl_PointCoord*2.-1.;
        float rad=dot(q,q);
        if(rad>1.)discard;
        vec2 uv=vec2(p.x+travel,(time-water.x)*5.)+.69*q;
        vec3 warp=texture2D(uNoise,.048*uv).rgb;
        vec3 grains=texture2D(uNoise,.135*uv+.044*warp.xy).rgb;
        float lace=.43*warp.g+.28*grains.r+.18*grains.g+.11*grains.b;
        float fragments=smoothstep(.32,.64,lace+.15*water.y-.12*water.x);
        float opacity=.41*water.y*(.06+.94*fragments)*visible;
        opacity*=1.-smoothstep(.04,.95,rad+.38*(.52-lace));
        vec3 N=vec3(q.x,-q.y,sqrt(1.-rad));
        float light=.23*max(0.,dot(N,lightDir))+.19*N.y+.22*water.w+.88*lace;
        vec3 white=mix(vec3(.078,.42,.48),vec3(.99,1.,.987),smoothstep(.15,.97,light));
        white+=.14*(grains.g-.48);
        gl_FragColor=vec4(sprayLight(white*foamTint,distanceM),opacity);

      }`
  });
  const mesh=new T.Points(g,material);
  mesh.name='Splash-up';mesh.frustumCulled=false;mesh.renderOrder=1;
  scene.add(mesh);

  return (s,state,contacts)=>{
    mesh.visible=false;
    if(!state||s.developed<.48)return;
    const start=begin();
    prepareSources(state);
    const count=wasm.spray_splash(contacts);
    if(count){
      mesh.visible=true;
      g.setDrawRange(0,count);
      publish(count,pos,flux);
    }
    end('spray.splash',start);
  };
}
