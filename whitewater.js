import {wasm,begin,end} from './native.js';
import {sprayAir,publish,prepareSources} from './spray-state.js';
import {droplets} from './daylight.js';
import {transmission} from './transmission.js';
import * as T from './vendor/three.module.min.js';

// Match the lateral mixing kernel in spray.rs, then query the same
// return-plume section used for the skin and shedding droplets.
export function rollerTop(r,water,z){
  if(!water||!r.broken||r.d<=-51)return 0;
  const d=.85+.13*r.h;
  const mixed=.5*water.mixed(r.u)+.25*(water.mixed(r.u-d)+water.mixed(r.u+d));
  return wasm.roller_top(r.h,r.broken,r.d,mixed,z/r.rz);
}

export function makeWhitewater(scene,uniforms){
  const geometry=new T.PlaneGeometry(1,1,136,52);
  const p=geometry.attributes.position;
  const foam=new T.BufferAttribute(new Float32Array(4*p.count),4);
  geometry.setAttribute('foam',foam);
  for(const a of [p,foam,geometry.attributes.normal]){
    const buffer=a instanceof T.InterleavedBufferAttribute?a.data:a;
    buffer.setUsage(T.DynamicDrawUsage);
  }
  const mat=new T.ShaderMaterial({side:T.DoubleSide,uniforms,
    transparent:true,depthWrite:true,forceSinglePass:true,
    vertexShader:`
      attribute vec4 foam;
      varying vec3 world,dir; varying vec2 flow;
      varying vec4 mass;
      void main(){
        dir=normal;world=position;mass=foam;flow=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:droplets+sprayAir+transmission+`
      varying vec3 world,dir; varying vec2 flow;
      varying vec4 mass;
      uniform float time,travel;
      uniform sampler2D uNoise;
      uniform vec4 coastMix,surf;
      uniform vec3 uSun;
      void main(){
        vec3 eye=cameraPosition-world;
        vec3 V=normalize(eye);
        vec3 N=normalize(dir);
        if(dot(N,V)<0.)N=-N;
        // Two crossing projections keep bubbles round over the folding
        // surface. Advect large curls ahead of the returning small foam.
        vec3 uv=vec3(world.x+travel,world.y+time*2.15,world.z-time*3.65);
        vec2 a=vec2(uv.x,(.5-flow.y)*3.23*surf.w-3.91*time);
        vec2 b=mat2(.86,-.51,.51,.86)*a+.37*uv.xy;
        vec3 cloud=texture2D(uNoise,a*.022).rgb;
        vec3 fold=texture2D(uNoise,.062*b+.039*cloud.gr).rgb;
        vec3 fizz=texture2D(uNoise,.163*a+.041*fold.br).rgb;
        vec3 grain=texture2D(uNoise,.37*b+.026*fizz.gr).rgb;
        float gas=.27*cloud.r+.2*fold.r+.21*fold.g+.18*fizz.r+.14*grain.g;
        float air=mass.w*.26+.55*gas+.19*mass.z;
        float coverage=smoothstep(.09,.83,mass.x+1.08*(gas-.52))*smoothstep(.01,.18,flow.y+.135*(air-.5));
        if(coverage<.025)discard;
        float high=smoothstep(.28,4.2,mass.y);
        float scatter=clamp(.38+.17*N.y+.121*dot(N,uSun)+.12*high
          +.46*(gas-.5)+.17*air+.16*(fizz.g-.5)+.16*(grain.r-.5),0.,1.);
        vec3 pale=mix(vec3(.092,.32,.47),vec3(1.,.996,.966),scatter);
        pale+=vec3(.047,.022,-.026)*coastMix.z;
        float rim=.17*pow(1.-max(0.,dot(N,V)),3.);
        pale+=vec3(.78,.97,1.)*(rim+.24*smoothstep(.47,.78,gas)+.12*(grain.g-.5));
        pale*=vec3(.90,.979,1.)+vec3(.09,.021,0.)*high;
        vec3 color=throughWater(sprayLight(pale,length(eye)),world,.65+.3*air);
        gl_FragColor=vec4(color,coverage*(.88+.12*smoothstep(.17,.7,air)));
      }`
  });
  const mesh=new T.Mesh(geometry,mat);
  mesh.frustumCulled=false;mesh.renderOrder=-1;scene.add(mesh);
  return (s,water)=>{
    mesh.visible=!!water&&s.developed>.46&&Math.abs(s.pocket+21)<112;
    if(!mesh.visible)return;
    const start=begin();
    prepareSources(water);
    wasm.spray_whitewater();
    publish(p.count,p,foam,geometry.attributes.normal);
    end('spray.whitewater',start);
  };
}
