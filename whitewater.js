import {wasm,begin,end} from './native.js';
import {publish,prepareSources} from './spray-state.js';
// Aerated roller behind a pitching front. The volume of jet water
// recently deposited per metre comes from the impact grid. Expansion,
// spreading and decay are fitted, not a second mass source for the grid.
import {smooth} from './shape.js';
import {droplets} from './daylight.js';
import * as T from './vendor/three.module.min.js';
const {max,sqrt,exp}=Math;
export function aeratedCrest(r,water){
  if(!water||!r.broken)return 0;
  const mixed=water.mixed(r.u);
  const flood=1-exp(-2.6*mixed/max(.5,r.h));
  const rise=smooth(r.broken/.45);
  return rise*(1-.49*smooth((r.broken-.55)/.45))*r.h*(.33+1.8*flood);
}
export function rollerTop(r,water,z){
  const a=(z/r.rz-.16)/1.03;
  return Math.abs(a)<1?aeratedCrest(r,water)*sqrt(1-a*a):0;
}

// Corrugated front of the same plume. The foam turns up and spills
// toward shore. Coarse lobes deform in metres, fine bubbles advect.
export function makeWhitewater(scene,uniforms){
  const nx=104,nz=44;
  const geometry=new T.PlaneGeometry(1,1,nx,nz);
  const p=geometry.attributes.position;
  const mat=new T.ShaderMaterial({side:T.DoubleSide,uniforms,
    vertexShader:`
      varying vec3 world,dir;
      void main(){
        dir=normal;world=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:droplets+`
      varying vec3 world,dir;
      uniform float time,travel;
      uniform sampler2D uNoise;
      uniform vec4 coastMix;
      void main(){
        vec3 eye=cameraPosition-world;
        float dist=length(eye);
        vec3 V=eye/max(.001,dist);
        vec3 N=normalize(dir);
        if(dot(N,V)<0.)N=-N;
        vec3 uv=vec3(world.x+travel,world.y+time*2.15,world.z-time*3.65);
        vec2 a=vec2(uv.x+.36*uv.y+.17*uv.z,uv.z-.62*uv.y);
        vec3 cloud=texture2D(uNoise,a*.019).rgb;
        vec3 fold=texture2D(uNoise,.069*a+.023*cloud.gr).rgb;
        vec3 fizz=texture2D(uNoise,.27*a+.031*fold.br).rgb;
        float fringe=.4*cloud.g+.3*fold.r+.19*fold.b+.11*fizz.g;
        float angle=clamp(.35+.42*N.y+.19*N.z+.1*N.x,0.,1.);
        float sky=smoothstep(-.45,4.,world.y);
        float tone=clamp(.27*angle+.4*sky+.35*smoothstep(.22,.78,fringe)+.26*(fizz.r-.5),0.,1.);
        vec3 foam=mix(vec3(.12,.32,.39),vec3(.96,1.,.99),tone);
        foam+=.17*pow(fold.g,3.)+.14*(fizz.g-.5);
        foam+=vec3(.07,.01,-.06)*coastMix.z;
        gl_FragColor=vec4(mistLight(foam),1.);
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
    publish(p.count,p,null,geometry.attributes.normal);
    end('spray.whitewater',start);
  };
}
