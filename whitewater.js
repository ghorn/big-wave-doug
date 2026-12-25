import {wasm,begin,end} from './native.js';
import {sprayAir,publish,prepareSources} from './spray-state.js';
import {droplets} from './daylight.js';
import {surfaceLight,movingSkin} from './surface-light.js';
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
      varying vec3 world,dir; varying float fringe;
      varying vec4 mass;
      void main(){
        dir=normal;world=position;mass=foam;fringe=uv.y;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:droplets+sprayAir+transmission+surfaceLight+movingSkin+`
      varying vec3 world,dir; varying float fringe;
      varying vec4 mass;
      uniform float time,travel;
      uniform sampler2D uNoise;
      uniform vec4 coastMix,surf;
      uniform vec3 uSun;
      void main(){
        vec3 eye=cameraPosition-world;
        vec3 V=normalize(eye);
        // The active roller can fold several metres within one mesh
        // column. A UV attached to row numbers stretches into long white
        // bars there. Work in metres, projecting on all three axes just
        // as on the parent sea. No dependence on eye or vertex numbering.
        vec3 N=dir*inversesqrt(max(.000001,dot(dir,dir)));
        vec3 weights=planeWeights(dot(N,N)<.01?vec3(0.,1.,0.):N);
        vec3 p=vec3(world.x+travel,world.y,world.z);
        // Use the native roller's nominal phase speed. Swirls drift
        // shoreward in the moving wave frame while their fronts descend.
        float c=.89*sqrt(9.81*(.25+12.*surf.z*.29));
        vec3 advected=p+vec3(0.,.36,-.69)*c*time;
        vec3 cloud=suspendedAir(uNoise,advected*.86,weights);
        vec3 folds=advected+.98*(cloud.gbr-.5);
        vec3 fold=suspendedAir(uNoise,folds*2.84,weights);
        vec3 fizz=suspendedAir(uNoise,(folds+.28*(fold.brg-.5))*6.2,weights);
        float gas=.27*cloud.r+.22*fold.r+.20*fold.g+.17*fizz.r+.14*fizz.g;
        float air=mass.w*.26+.55*gas+.19*mass.z;
        // Thin on the return side and break up silhouette tangencies.
        // Keep the whole dense core visible even inside the barrel.
        float view=dot(N,V);
        float wet=smoothstep(.09,.83,mass.x+1.08*(gas-.52));
        float edge=smoothstep(.01,.18,fringe+.135*(air-.5));
        float fringeNoise=smoothstep(.21,.73,gas+.26*(fold.b-.5)+.12*(air-.5));
        float coverage=wet*edge*mix(.21+.79*fringeNoise,1.,smoothstep(.0,.48,abs(view)));
        if(coverage<.025)discard;
        // Foam lit from above, with denser blue-green shadow in the
        // sheltered rear of the breaking tube. The crest faces +Z.
        float high=smoothstep(.28,4.2,mass.y);
        // The native section spans the bore from the offshore bank
        // (fringe 1) to the run-out (fringe 0). Its inner slope and
        // peeling end (+X) get less incident skylight beneath the lip.
        float shelter=smoothstep(.26,.72,fringe);
        float inside=max(1.-smoothstep(-.5,.38,N.z),shelter);
        float aperture=inside*smoothstep(.28,.91,N.x);
        float fill=clamp(.45+.31*N.y+.15*dot(N,uSun)+.11*high-.20*inside-.19*aperture,0.,1.);
        float scatter=clamp(.11+.73*fill+.61*(gas-.5)+.15*air
                            +.15*(fizz.g-.5)+.22*(fold.b-.5),0.,1.);
        vec3 shadow=mix(vec3(.075,.29,.39),vec3(.04,.15,.225),inside);
        vec3 pale=mix(shadow,vec3(1.,.995,.97),scatter);
        pale+=vec3(.047,.022,-.026)*coastMix.z;
        float rim=.15*pow(max(0.,1.-abs(view)),3.)*fill;
        pale+=vec3(.78,.97,1.)*(rim+.15*fringeNoise+.21*(fizz.b-.5));
        pale*=vec3(.90,.979,1.)+vec3(.09,.021,0.)*high;
        pale*=1.-.16*aperture;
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
