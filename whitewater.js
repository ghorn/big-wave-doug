import {visiblePlume} from './roller-depth.js';
import {carryJet} from './detached.js';
import {makeVeil} from './veil.js';
import {wasm,begin,end} from './native.js';
import {sprayAir,publish,prepareSources} from './spray-state.js';
import {droplets} from './daylight.js';
import {surfaceLight,movingSkin} from './surface-light.js';
import {transmission} from './transmission.js';
import * as T from './vendor/three.module.min.js';

let makeCloud,loading;
export function preloadSurge(){
  return loading??=import('./surge.js').then(module=>{makeCloud=module.makeSurge},error=>{
    console.warn('High splash rendering unavailable',error);
  });
}

// Match the lateral mixing kernel in spray.rs, then query the same
// return-plume section used for the skin and shedding droplets.
export function rollerTop(r,water,z){
  if(!water||!r.broken||r.d<=-51)return 0;
  const d=.85+.13*r.h;
  const mixed=.5*water.mixed(r.u)+.25*(water.mixed(r.u-d)+water.mixed(r.u+d));
  return wasm.roller_top(r.h,r.broken,r.d,mixed,z/r.rz);
}

export function makeWhitewater(scene,uniforms){
  let cloud;
  const veil=carryJet?makeVeil(scene,uniforms):null;
  const geometry=new T.PlaneGeometry(1,1,136,52);
  const p=geometry.attributes.position;
  const foam=new T.BufferAttribute(new Float32Array(4*p.count),4);
  geometry.setAttribute('foam',foam);
  for(const a of [p,foam,geometry.attributes.normal]){
    const buffer=a instanceof T.InterleavedBufferAttribute?a.data:a;
    buffer.setUsage(T.DynamicDrawUsage);
  }
  const borePhase={value:0};
  const mat=new T.ShaderMaterial({side:T.DoubleSide,uniforms:{...uniforms,borePhase},
    // The roller is a translucent layer of the spray volume. Writing
    // depth here cuts a hard silhouette through the following droplets.
    // Draw exits first so a rear sheet cannot paint over its own
    // entrance where the shell folds. Opaque water occludes both.
    transparent:true,depthWrite:false,forceSinglePass:false,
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
      uniform float borePhase,travel;
      ${visiblePlume}
      uniform sampler2D uNoise;
      uniform vec4 coastMix;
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
        vec3 advected=p+vec3(0.,.36,-.69)*borePhase;
        vec3 cloud=suspendedAir(uNoise,advected*.86,weights);
        vec3 folds=advected+.31*(cloud.gbr-.5);
        vec3 fold=suspendedAir(uNoise,folds*2.84,weights);
        // Foam clusters break into finer bubbles without repeatedly
        // folding high frequencies back into the advection coordinates.
        vec3 fizz=suspendedAir(uNoise,(advected+.095*(fold.brg-.5))*9.7,weights);
        float film=fizz.g-.5;
        float gas=.27*cloud.r+.22*fold.r+.20*fold.g+.17*fizz.r+.14*fizz.g;
        float air=mass.w*.26+.55*gas+.19*mass.z;
        // Thin on the return side and break up silhouette tangencies.
        // Keep the whole dense core visible even inside the barrel.
        float view=dot(N,V);
        float wet=smoothstep(.09,.83,mass.x+1.08*(gas-.52));
        float edge=smoothstep(.01,.18,fringe+.135*(air-.5));
        float fringeNoise=smoothstep(.21,.73,gas+.26*(fold.b-.5)+.12*(air-.5));
        // Let the airborne spray carry the silhouette at glancing
        // angles. The wet foot of the bore retains its opaque core.
        float loft=smoothstep(.04,1.25,mass.y);
        // Aeration under the roller is a proxy for optical fill.
        // Expose holes in lofted mist also face-on where that water
        // has little entrained air. Keep this art blend off the contact.
        float density=mix(.65,1.,clamp(mass.w,0.,1.));
        float veil=loft*(1.-density*smoothstep(.02,.66,abs(view)));
        float coverage=wet*edge*mix(1.,fringeNoise*fringeNoise,veil);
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
        // Light across the aerated roller. Reuse the supported water
        // height above the skin as a thickness proxy. Only the direct
        // light travels this short path. Diffuse skylight still fills
        // the lee and softens the large facets of the roller.
        float direct=max(0.,dot(N,uSun));
        float column=min(1.6,max(0.,mass.x))*(.94-.42*clamp(mass.w,0.,1.));
        float lit=exp(-inWaterPath(column*(.23+.51*inside+.31*aperture),direct));
        float fill=clamp(.45+.24*N.y+.11*high-.15*inside-.10*aperture,0.,1.);
        // Subtle small-scale colour in the bubbles. Density changes
        // visibility above, so do not also paint it as bright clumps.
        float scatter=clamp(.19+.62*fill+.18*direct*lit+.13*air
                            +.24*(gas-.5)+.19*film+.08*(fold.b-.5),0.,1.);
        vec3 shadow=mix(vec3(.075,.29,.39),vec3(.045,.18,.255),inside);
        vec3 pale=mix(shadow,vec3(1.,.995,.97),scatter);
        pale+=vec3(.047,.022,-.026)*coastMix.z;
        float rim=.065*pow(max(0.,1.-abs(view)),3.)*fill*fringeNoise;
        pale+=vec3(.78,.97,1.)*(rim+.09*fringeNoise+.13*(fizz.b-.5));
        pale*=vec3(.90,.979,1.)+vec3(.09,.021,0.)*high;
        pale*=1.-(1.-lit)*vec3(.20,.12,.075)-.05*aperture;
        vec3 color=throughWater(sprayLight(pale,length(eye)),world,.65+.3*air);
        // The opaque sea can cut through the roller before its nominal
        // optical thickness. Scale extinction along the visible segment.
        // The mixing length is a visual estimate in metres, not a depth
        // passed back to the plunging-jet solver.
        float thickness=clamp(mass.x,.12,1.2);
        float path=exposedPath(length(eye),thickness);
        // The back side is an exit from the foam. Constrain the path
        // by the distance to the eye as it passes through the froth.
        #ifdef FLIP_SIDED
          path=min(path,length(eye)/thickness);
        #endif
        float opacity=coverage*(.88+.12*smoothstep(.17,.7,air));
        if(path<1.)opacity=1.-pow(max(.002,1.-opacity),path);
        gl_FragColor=vec4(color,opacity);
      }`
  });
  const mesh=new T.Mesh(geometry,mat);
  mesh.frustumCulled=false;mesh.renderOrder=-1;scene.add(mesh);
  return (s,water)=>{
    // The pressure model only provides risers for High splash. Wait for
    // them before allocating the cloud textures and turbulence.
    if(makeCloud&&(water?.risersA?.length||water?.risersB?.length)){
      cloud??=makeCloud(scene,uniforms);
      cloud(s,water);
    }else cloud?.(s,null);
    veil?.(s,water);
    mesh.visible=!!water&&s.developed>.46&&Math.abs(s.pocket+21)<112;
    if(!mesh.visible)return false;
    const start=begin();
    prepareSources(water);
    borePhase.value=wasm.spray_whitewater();
    publish(p.count,p,foam,geometry.attributes.normal);
    end('spray.whitewater',start);
    return true;
  };
}
