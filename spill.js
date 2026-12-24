import {wasm,begin,end} from './native.js';
import {sprayAir,publish} from './spray-state.js';
// Cosmetic entrained air on spilling sections. Use the water profile and
// its local tangent, including when a small collapsing lip lands on the
// face. The frothy cap carries no additional board support.
import {transmission} from './transmission.js';
import {droplets} from './daylight.js';
import * as T from './vendor/three.module.min.js';
import {smooth,flatAngle} from './shape.js';
const {sin,PI}=Math;

export function spillEdge(r,t,ripple=1){
  const {u,spillAge:age}=r;
  const tongues=.085*sin(.79*u+1.17*t)+.048*sin(1.77*u-.94*t)+.019*sin(3.25*u+3.1*t);
  // A steepening, spilling crest, then a bore running ahead of the
  // trough. Track position independently from the remaining strength
  // so that fading foam never appears to travel back up the face.
  const front=age<7.2 ? PI*(1-smooth(age/7.2)) :
    flatAngle(3.8*(age-7.2)**2/(age-7.2+1.8),r);
  return front-ripple*tongues*smooth(age/2);
}
export function aeration(r,a,t){
  const front=spillEdge(r,t,0);
  return r.breaking*smooth((a-front+.16)/.48)*(1-smooth((a-PI)/.55));
}

export function makeSpill(scene,uniforms){
  const nx=192,ny=40;
  const grid=new T.PlaneGeometry(1,1,nx,ny);
  const pos=grid.attributes.position;
  const fx=new T.BufferAttribute(new Float32Array(pos.count*4),4);
  grid.setAttribute('fx',fx);
  const sheet=new T.Mesh(grid,new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,transparent:true,depthWrite:true,forceSinglePass:true,
    vertexShader:`
      attribute vec4 fx;
      varying vec4 v;
      varying vec3 p;
      void main(){
        v=fx;p=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:droplets+sprayAir+transmission+`
      uniform sampler2D uNoise;
      uniform vec3 uSun;
      uniform float time,travel;
      varying vec4 v;
      varying vec3 p;
      void main(){
        // v.y measures distance up the spill. A positive time term
        // carries the bubbles downhill even on the reclining sections.
        float lift=.78*p.y-.62*p.z;
        vec2 flow=vec2(p.x+travel+.14*lift,mix(v.y+23.,lift,.73)+time*5.);
        vec3 pulse=texture2D(uNoise,flow*.03+vec2(-.01,.018)*time).rgb;
        vec2 fold=flow+.85*(pulse.gr-.5);
        vec3 roll=texture2D(uNoise,fold*.066).rgb;
        vec3 froth=texture2D(uNoise,fold*.19+.035*roll.rg).rgb;
        vec3 mist=texture2D(uNoise,flow*.53+.049*froth.gb).rgb;
        vec3 crossFlow=texture2D(uNoise,.091*vec2(p.x+travel-.4*p.z,p.y+.64*p.z+1.83*time)+.024*roll.gr).rgb;
        float turbulence=.41*pulse.g+.31*roll.r+.28*froth.r;
        float aeration=v.w-.72+1.03*turbulence+.23*mist.r+.24*roll.g;
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        n=normalize(mix(n,vec3(0.,.6,.8),.72)+.43*(roll-.5)+.39*(crossFlow-.5));
        float coverage=smoothstep(.24,.95,aeration+crossFlow.r*.23)
          *smoothstep(.025,.31,v.x+.11*(turbulence-.5))*smoothstep(.04,.24,1.-v.x);
        if(coverage<.03)discard;
        float scatter=.076+.21*n.y+.29*max(dot(n,uSun),0.)+.16*v.z+.43*turbulence+.34*crossFlow.r;
        // Dense, cold Atlantic foam streaking vertically below the lobes.
        float ribbon=texture2D(uNoise,vec2(.11*flow.x,.008*flow.y)+.012*pulse.gr).r;
        float stripe=.50*(ribbon-.5)*smoothstep(.08,.66,v.x);
        float plume=texture2D(uNoise,flow*vec2(.018,.009)+.009*roll.gr).r;
        scatter+=.45*(plume-.53)-.10;
        scatter+=.27*(pulse.r-.5)-.10*smoothstep(.61,.97,v.x);
        vec3 color=mix(vec3(.212,.356,.521),vec3(.98,1.,1.),clamp(scatter+stripe,0.,1.));
        color+=.16*(mist.r-.5)+.14*(froth.g-.5)+.19*(roll.g-.5)+.15*(crossFlow.g-.5);
        color=mix(vec3(.063,.203,.307),color,smoothstep(.09,.47,aeration));
        color*=vec3(.93,.975,1.)+.06*max(0.,dot(n,uSun));
        gl_FragColor=vec4(throughWater(sprayLight(color,length(cameraPosition-p)),p,aeration),coverage);
      }`
  }));
  sheet.frustumCulled=false;
  sheet.renderOrder=-1;
  scene.add(sheet);

  return function update(s){
    sheet.visible=uniforms.coastMix.value.x>.5&&s.developed>.15;
    if(!sheet.visible)return;
    const start=begin();
    wasm.spray_spill();
    publish(pos.count,pos,fx);
    end('spray.spill',start);
  };
}
