import {seededRandom} from './random.js';
import {wasm,begin,end} from './native.js';
import {sprayAir,publish,preparePeel,prepareSources} from './spray-state.js';
import * as T from './vendor/three.module.min.js';
import {droplets} from './daylight.js';
import {localAir} from './local-wind.js';
import {waveSpeed} from './breaks.js';
import {plunge} from './plunge.js';
import {patch} from './foam.js';
import {makeJets} from './jets.js';
import {showJetFeedback,stageJetVisual} from './jet-visual.js';
import {wakeFrame,SPRAY_HZ} from './wake.js';

const {sin,cos,pow,max}=Math;
const white='vec3(.99,1.,1.)';

function makeSpray(scene,uniforms,count,order,billows=false,sheet=false) {
  const microdrops=!billows&&!sheet;
  const geometry=new T.BufferGeometry();
  const xyz=new T.BufferAttribute(new Float32Array(count*3),3);
  const data=new T.BufferAttribute(new Float32Array(count*4),4);
  xyz.setUsage(T.DynamicDrawUsage); data.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',xyz);geometry.setAttribute('fx',data);
  // Fade the billboards into the local tangent plane, so a large
  // puff intersecting the face doesn't leave a straight edge.
  let plane;
  if(billows||sheet){
    plane=new T.BufferAttribute(new Float32Array(count*3),3);
    plane.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('bank',plane);
  }
  const points=new T.Points(geometry,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,
    vertexShader:`
      uniform float frameHeight; uniform vec3 sprayFocus;
      attribute vec4 fx; varying vec4 vfx;varying float distanceM;
      ${microdrops?'uniform float frameWidth; varying vec3 microdrop;':''}
      ${billows?'attribute vec3 bank; uniform vec4 surf; uniform float lead; varying float shadow; varying vec3 tangent; varying vec4 focus;':''}
      ${sheet?'attribute vec3 bank; varying vec3 strand;':''}
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;distanceM=length(p.xyz);
        float size=fx.x*frameHeight*projectionMatrix[1][1]*.5/max(.01,-p.z);
        vfx=vec4(fx.w,fx.y*clamp(size,0.,1.),fx.z,fx.x);
        gl_PointSize=clamp(size,1.,frameHeight*.52);
        ${sheet?`
        // Both ends in eye space. Clip length before projection near the
        // lens, then center a tightly bounded sprite over the visible arc.
        vec3 delta=mat3(viewMatrix)*bank;
        vec4 root=p-vec4(delta,0.);
        vec4 tail=projectionMatrix*root;
        vec2 extent=(gl_Position.xy/max(.01,gl_Position.w)-tail.xy/max(.01,tail.w));
        extent*=vec2(projectionMatrix[1][1]/projectionMatrix[0][0],-1.)*.5*frameHeight;
        float span=length(extent);
        float fraction=min(1.,min(6.*size,frameHeight*.12)/max(.001,span))*smoothstep(.1,.3,-root.z);
        float lengthPx=span*fraction;
        strand=vec3(extent*fraction/max(.001,size+lengthPx),size/max(.001,size+lengthPx));
        if(lengthPx>.001){
          gl_Position.xy-=.5*fraction*(gl_Position.xy-tail.xy*gl_Position.w/max(.01,tail.w));
          gl_PointSize=clamp(size+lengthPx,1.,frameHeight*.52);
        }
        `:''}
        vec3 view=position-cameraPosition,ray=sprayFocus-cameraPosition;
        float f=clamp(dot(ray,view)/max(.01,dot(ray,ray)),0.,1.);
        float corridor=length(view-f*ray);
        vfx.y*=mix(.09,1.,smoothstep(.34,.97+.31*fx.x,corridor));
        vfx.y*=smoothstep(.18,.67+.25*fx.x,-p.z);
        ${microdrops?`
        microdrop=vec3(0.);
        if (fx.x<=.069 && size>0. && size<2. && vfx.y>0.) {
          // Integrate the speck over the four raster samples neighboring
          // its subpixel center. The spray corridor still uses world space.
          vec2 viewport=vec2(frameWidth,frameHeight);
          vec2 center=(.5*gl_Position.xy/gl_Position.w+.5)*viewport;
          vec2 block=floor(center-.5)+1.;
          gl_Position.xy=(2.*block/viewport-1.)*gl_Position.w;
          gl_PointSize=2.;
          microdrop=vec3(center,size);
          vfx.y/=min(1.,size);
        }
        `:''}
        // Zero-weight particles still cost one fragment per covered
        // pixel on tiled GPUs. Cull them before rasterization.
        if(vfx.y<=0.)gl_Position=vec4(2.,2.,2.,1.);
        ${billows?`
        // Approximate sky occlusion in the lee of the collapsing
        // crest. surf.w is its cross-shore length scale. Brightness
        // recovers on the forward splash as it clears the overhang.
        float back=1.-smoothstep(.79,1.97,position.z/max(.5,surf.w));
        float below=1.-smoothstep(.46,.98,position.y/max(.5,12.*surf.z));
        shadow=(1.-surf.y)*back*below*smoothstep(.0,4.,-lead-position.x);
        vec3 face=mat3(viewMatrix)*vec3(0.,bank.xy);
        tangent=vec3(face.xy*vec2(1.,-1.)*fx.x,bank.z);
        // Project the front bank of mist to the plane through Doug.
        // Keep a thin veil in front of him as it passes the camera.
        vec4 rider=modelViewMatrix*vec4(sprayFocus,1.);
        float ratio=rider.z/min(-.01,p.z);
        float veil=smoothstep(-.3,.45,p.z-rider.z);
        focus=vec4(p.xy*ratio-rider.xy,fx.x*ratio,veil);
        vfx.y*=smoothstep(.32,.96+fx.x*.52,-p.z);
        `:''}
      }`,
    fragmentShader:`
      ${droplets}${sprayAir}
      uniform sampler2D uNoise;
      uniform float time;
      uniform float flipped;
      varying vec4 vfx;varying float distanceM;
      ${microdrops?'varying vec3 microdrop;':''}
      ${billows?'varying float shadow; varying vec3 tangent; varying vec4 focus;':''}
      ${sheet?'varying vec3 strand;':''}
      void main(){
        vec2 p=gl_PointCoord-.5;
        ${sheet?`
        float area=1.;
        if(strand.z<.999){
          float phase=clamp(dot(p,strand.xy)/max(.00001,dot(strand.xy,strand.xy))+.5,0.,1.);
          float beads=.5+.5*cos(6.283*(3.1*phase+vfx.x));
          // Dilution and breakup along an extending column. The head
          // stays rounded as it pinches off from the narrower stem.
          vec2 local=(p-(phase-.5)*strand.xy)/max(.001,strand.z);
          float waist=mix(.44+.36*beads,1.,smoothstep(.68,.97,phase));
          p=local/waist;
          area=mix(.36+.46*beads,1.,smoothstep(.62,.97,phase));
        }
        `:''}
        float r2=dot(p,p)*4.;
        ${sheet?'if(r2>=1.)discard;':''}
        float alpha=1.-smoothstep(.03,.99,r2);
        ${microdrops?`
        if (microdrop.z>0.) {
          vec2 d=abs(gl_FragCoord.xy-microdrop.xy);
          vec2 weight=max(vec2(0.),1.-d);
          float size=microdrop.z;
          // Integral of the stock radial alpha over the point square:
          // pi/4 times 0.5*(.03+.99). Preserve projected area and flux.
          float filtered=.40055306*size*size*weight.x*weight.y;
          float resolved=1.-smoothstep(.03,.99,4.*dot(d,d)/(size*size));
          alpha=mix(filtered,resolved,smoothstep(1.,2.,size));
        }
        `:''}
        vec3 color=mix(vec3(.557,.783,.87),${white},vfx.z);
        ${billows?`
        if(vfx.w<.15){
          // Pinpricks of specular light on the heavier falling drops.
          alpha=(1.-smoothstep(.12,1.,r2))*smoothstep(-.02,.10,tangent.z);
          color=mix(vec3(.81,.93,.99),vec3(1.,1.,.95),vfx.z);
        }else{
          vec3 n=texture2D(uNoise,gl_PointCoord*.185+vfx.x).rgb;
          // Shape and light the front of the tumbling cloud. The extra
          // fine mist thins at the fringes of the large rolling eddies.
          // Let adjacent clouds shear in both directions instead of
          // scrolling the same pattern vertically across all of them.
          // The seed lives on the droplet, independent of draw order.
          vec2 drift=fract(vec2(17.,31.)*vfx.x)-.5;
          vec2 uv=gl_PointCoord*.073+vec2(vfx.x,vfx.x*.3)+drift*(time*.032);
          vec3 roll=texture2D(uNoise,uv+.011*n.rg).rgb;
          vec3 grains=texture2D(uNoise,uv*4.1-.022*roll.gr).rgb;
          float vapor=.33*roll.r+.24*roll.g+.22*n.g+.21*grains.r;
          // Shear each rising eddy, then distort it with the same two
          // scales of mist that shade it. A soft border hides the sprite
          // boundary without stamping a circular highlight on every puff.
          vec2 eddy=p+.24*(roll.gr-.5)+.12*(n.rg-.5);
          eddy.x+=p.y*drift.x;
          float contour=4.*dot(eddy,eddy)+2.55*(.5-vapor);
          float cloud=1.-smoothstep(-.085,.95,contour);
          float falloff=1.-smoothstep(.29,.5,max(abs(p.x),abs(p.y)));
          float key=clamp(.19+.59*vfx.z-.28*p.y-.09*p.x*flipped+.67*(roll.r-.5),0.,1.);
          color=mix(vec3(.116,.395,.57),vec3(1.,.994,.98),key);
          color+=.43*(vapor-.5)+.22*(grains.g-.5);
          color*=1.-shadow*vec3(.43,.34,.27);
          float gap=dot(tangent.xy,p)+tangent.z+.34*(grains.x-.5);
          alpha=cloud*falloff*(.23+.73*vapor)*smoothstep(-.15,.68,gap);
        }
        float distanceToRider=length(focus.xy+focus.z*vec2(p.x,-p.y));
        alpha*=mix(1.,.045+.955*smoothstep(.74,2.22,distanceToRider),focus.w);
        `:`
        if(vfx.w>.069){
          vec3 n=texture2D(uNoise,gl_PointCoord*.185+vfx.x).rgb;
          float density=dot(n,vec3(.46,.33,.21));
          // Larger mist puffs disperse into a veil. Reduce repeated
          // bright circles where old crest plumes overlap.
          float diffuse=smoothstep(.85,2.9,vfx.w);
          alpha*=mix(1.,.41,diffuse)*smoothstep(.15,.72,density+.08-.25*r2);
          color+=.19*(density-.47)-.07*diffuse;
        }
        `}
        float visibility=1.-.58*smoothstep(44.,168.,distanceM);
        gl_FragColor=vec4(sprayLight(color,distanceM),vfx.y*alpha*visibility${sheet?'*area':''});
      }`
  }));
  points.frustumCulled=false;
  points.renderOrder=order;
  scene.add(points);
  return {xyz,data,plane,geometry};
}

export function makeSpraySystem(scene,uniforms) {
  uniforms.frameHeight={value:innerHeight};
  uniforms.frameWidth={value:innerWidth};
  const N=2400, L=4400, C=1800;
  const tails=makeSpray(scene,uniforms,N,5);
  const spray=makeSpray(scene,uniforms,L,4);
  const rolling=makeSpray(scene,uniforms,4100,4,true);
  const curtain=makeSpray(scene,uniforms,C,4,false,true);
  const rnd=seededRandom(82781);
  const pool=new Float64Array(wasm.memory.buffer,wasm.spray_seed(),L*7);
  for(let i=0;i<pool.length;i++)pool[i]=rnd();
  const foam=makeSpray(scene,uniforms,4150,3,true);
  const jets=makeJets(scene,uniforms);
  const air=new T.Vector3();
  function draw(set,count){
    set.geometry.setDrawRange(0,count);
    publish(count,set.xyz,set.data,set.plane);
  }
  function update(s,h,w){
    const start=begin();
    uniforms.frameHeight.value=h;
    uniforms.frameWidth.value=w;
    localAir(s.weather,s.position?.x??0,s.position?.z??0,s.elapsed,air);
    // The wake kernel leaves the transported rail releases in Wasm.
    const {count,length,beam}=wakeFrame(s);
    wasm.spray_tails(count,SPRAY_HZ,length,beam,air.x,air.z-waveSpeed());
    draw(tails,N);
    const sheet=plunge(s),active=sheet&&s.developed>.48;
    if(active)prepareSources(sheet);
    draw(rolling,active&&Math.abs(s.pocket+18)<80?wasm.spray_roller():0);
    const wind=uniforms.surf.value.x,spilling=uniforms.coastMix.value.x>.5;
    preparePeel();
    if(showJetFeedback){
      const visual=begin();
      stageJetVisual(s);
      end('spray.jetFeedback',visual);
    }
    wasm.spray_rim(wind,spilling);
    draw(spray,L);
    const water=patch(s);
    wasm.spray_curtain(spilling,water?.velocityPtr??0,water?.offset??0);
    draw(curtain,C);
    if(spilling){
      draw(foam,wasm.spray_front(wind));
    }else draw(foam,active?wasm.spray_impacts(wind,!!s.cross):0);
    end('spray.particles',start);
    jets(s,air.x,air.z-waveSpeed());
  }
  return {update};
}

// Small gliding seabirds at different distances from the point.
export function seabirds(scene) {
  const g=new T.BufferGeometry(), n=6;
  const pos=new T.BufferAttribute(new Float32Array(n*8*3*3),3);
  g.setAttribute('position',pos);
  const birds=new T.Mesh(g,new T.MeshBasicMaterial({color:0x5b4551,side:T.DoubleSide}));
  birds.renderOrder=3;birds.frustumCulled=false;
  scene.add(birds);
  const offsets=[[0,0,1],[3.4,1.55,.75],[4.6,-1.1,.67],[7.6,.5,.53],[-3.8,-.83,.72],[-5.78,.6,.49]];
  // Fly a fixed arc along the coast. Camera angle is not a position.
  return function draw(s){
    const t=s.t,phase=(t-1)*.083;
    const originX=-65+80*sin(phase)-s.travel;
    const originZ=5+52*(1-cos(phase))-waveSpeed()*(t-1);
    let j=0;
    for(let i=0;i<n;i++){
      const [dx,dy,size]=offsets[i];
      const x=originX-.48*Math.abs(dx),y=(s.shoreward?42:22)+dy+1.48*sin(t*.31+i)+cos(t*.09+i);
      const z=originZ+dx+sin(t*.16)*3.58;
      const sweep=sin(i*2+t*.45)*.82;
      const tilt=sin(t*.72+i)*.21;
      const flap=.21+pow(max(0.,sin(t*1.3+i)),5)*.55*sin(t*5.8+i);
      for(const sign of [1,-1]){
        const span=size*sign*1.21;
        const pitch=flap+tilt*sign;
        const pts=[[0,-.074],[0,.122],[.5,pitch*.61+.114],[.54,pitch*.61+.245],[1,pitch]];
        for(let k of [0,1,2,2,3,1,2,3,4,0,2,4]){
          const [u,v]=pts[k];
          pos.setXYZ(j++,x+sweep*span*u,y+v*size,z+span*u);
        }
      }
    }
    pos.needsUpdate=true;
  };
}
