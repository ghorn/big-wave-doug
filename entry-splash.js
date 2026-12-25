import {waveSpeed} from './breaks.js';
import {section} from './shape.js';
import {seededRandom} from './random.js';
import * as T from './vendor/three.module.min.js';

// All contacts share one draw call. The emitter spends impulse, so splitting
// a contact over more solver ticks doesn't multiply the splash. Sizes, air
// drag and the fraction of momentum visible as spray are art-directed.
export function entrySplash(scene){
  const cap=640, particles=[];
  const geometry=new T.BufferGeometry();
  function attribute(name,n){
    const a=new T.BufferAttribute(new Float32Array(cap*n),n);
    geometry.setAttribute(name,a.setUsage(T.DynamicDrawUsage));
    return a;
  }
  const pos=attribute('position',3), drift=attribute('drift',3), drop=attribute('drop',4);
  const size=new T.Vector2(), frameHeight={value:1};
  const sky=scene.children.find(o=>o.isHemisphereLight);
  const tint=new T.Color(.84,.94,1);
  if(sky)tint.lerp(sky.color,.37);
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{frameHeight,tint:{value:tint}},
    vertexShader:`
      uniform float frameHeight;
      attribute vec3 drift;
      attribute vec4 drop;
      varying vec4 plume;
      varying vec3 axis;
      void main(){
        vec4 mv=modelViewMatrix*vec4(position,1.);
        vec3 vel=mat3(modelViewMatrix)*drift;
        vec2 across=vel.xy+mv.xy*vel.z/max(.1,-mv.z);
        float speed=length(across);
        float stretch=1.+min(2.6,speed*.17)*(1.-drop.z);
        axis=vec3(speed>.001?across/speed:vec2(0.,1.),stretch);
        gl_Position=projectionMatrix*mv;
        float footprint=drop.x*frameHeight*.5*projectionMatrix[1][1]/max(.01,-mv.z);
        gl_PointSize=clamp(footprint*stretch,1.,max(1.,.22*frameHeight));
        plume=drop;
        plume.y*=smoothstep(.4,1.9,-mv.z)*min(1.,footprint);
      }`,
    fragmentShader:`
      uniform vec3 tint;
      varying vec4 plume;
      varying vec3 axis;
      void main(){
        vec2 uv=(gl_PointCoord-.5)*vec2(2.,-2.);
        vec2 p=vec2(dot(uv,axis.xy),dot(uv,vec2(-axis.y,axis.x))*axis.z);
        float r2=dot(p,p);
        if(r2>=1.) discard;
        float a=1.-smoothstep(.12,1.,r2);
        if(plume.z>.5){
          // Co-moving, feathered flecks rather than a disc at the waterline.
          vec2 f=uv*11.+plume.w;
          float flake=.58+.22*sin(f.x+sin(f.y))+.2*cos(f.y*1.7+sin(f.x*2.));
          a*=a*flake;
        }
        gl_FragColor=vec4(tint+vec3(.16,.1,.06)*(1.-r2),a*plume.y);
      }`
  });
  const points=new T.Points(geometry,material);
  points.frustumCulled=false;
  points.visible=false;
  points.renderOrder=5;
  points.onBeforeRender=renderer=>{frameHeight.value=renderer.getDrawingBufferSize(size).y};
  scene.add(points);

  const forward=new T.Vector3(), side=new T.Vector3(), radial=new T.Vector3();
  let count=0, budget=0;
  // Local sequence keeps visual randomness out of gameplay.
  const random=seededRandom(18793);
  function emit(p,normal,velocity,relative,impulse,radius){
    if(!(impulse>0))return;
    const vn=relative.dot(normal);
    forward.copy(relative).addScaledVector(normal,-vn);
    const slip=forward.length(), entry=Math.max(0,-vn);
    const speed=Math.hypot(entry,.42*slip);
    if(!speed)return;
    // Gentle settling mostly wets the body. Fast oblique entries shed
    // forward-moving fans, steep entries throw a more symmetric crown.
    budget+=impulse*.69*speed/(speed+1.65);
    if(budget<1)return;
    if(slip<1e-5){
      forward.set(Math.abs(normal.x)<.8?1:0,Math.abs(normal.x)<.8?0:1,0);
      forward.addScaledVector(normal,-forward.dot(normal));
    }
    forward.normalize();
    side.crossVectors(normal,forward);
    const scale=Math.sqrt(Math.max(.025,radius)/.1);
    const jet=Math.min(10,speed);
    const n=Math.min(Math.floor(budget),cap-count);
    budget%=1;
    for(let i=0;i<n;i++){
      const a=particles[count]??={p:new T.Vector3(),v:new T.Vector3()};
      count++;
      const theta=random()*Math.PI*2, foam=random()<.32;
      radial.copy(forward).multiplyScalar(Math.cos(theta)).addScaledVector(side,Math.sin(theta));
      const lift=jet*(foam?.055+.09*random():.22+.63*random());
      const spread=jet*(.17+.45*random())*(foam?.72:1);
      a.p.copy(p).addScaledVector(radial,radius*(.4+random())).addScaledVector(normal,.03+radius*.35);
      a.v.copy(velocity).addScaledVector(forward,slip*(.12+.32*random()))
         .addScaledVector(radial,spread).addScaledVector(normal,lift);
      a.age=0;
      a.life=foam?.23+.19*random():Math.min(.92,.13+lift*.16);
      a.diameter=scale*(foam?.19+.2*random():.014+.04*random());
      a.alpha=foam?.43:.65+.34*random();
      a.foam=foam;
      a.phase=6.28*random();
    }
  }
  function advance(dt){
    const air=Math.exp(-1.15*dt);
    for(let i=count-1;i>=0;i--){
      const a=particles[i];
      a.age+=dt;
      if(a.age>=a.life){
        particles[i]=particles[--count];particles[count]=a;
        continue;
      }
      // Low froth advects with the impact flow over its short lifetime.
      // Detached drops decelerate in air and fall under gravity.
      if(!a.foam){
        a.v.multiplyScalar(air);
        a.v.y-=9.81*dt;
      }
      a.p.addScaledVector(a.v,dt);
    }
  }
  function draw(shift){
    points.visible=count>0;
    if(!count)return;
    points.position.copy(shift).negate();
    for(let i=0;i<count;i++){
      const a=particles[i], t=a.age/a.life;
      pos.setXYZ(i,a.p.x,a.p.y,a.p.z);
      drift.setXYZ(i,a.v.x,a.v.y,a.v.z);
      drop.setXYZW(i,a.diameter*(a.foam?1+1.5*t:1-.33*t),a.alpha*(1-t*t),+a.foam,a.phase);
    }
    geometry.setDrawRange(0,count);
    pos.needsUpdate=drift.needsUpdate=drop.needsUpdate=true;
  }
  function clear(){
    count=particles.length=0;
    budget=0;
    scene.remove(points);
    geometry.dispose();material.dispose();
  }
  return {emit,advance,draw,clear,hide(){points.visible=false},get count(){return count}};
}

// Reuse the water-entry spray model at the moving point of jet impact.
// Particles travel in shore coordinates, independent of rider slowdown.
export function contactSpray(scene){
  const shift=new T.Vector3();
  let cloud,last,source;
  return s=>{
    if(!s||source!==s.jetSpray||s.elapsed<last){
      cloud?.clear();cloud=null;
      source=s?.jetSpray;
      last=-Infinity;
    }
    if(!source||last===s.elapsed)return;
    for(const event of source){
      if(event.t<=last)continue;
      if(cloud)cloud.advance(event.t-last);
      else cloud=entrySplash(scene);
      cloud.emit(event.position,event.direction,event.current,event.relative,event.impulse,.14);
      last=event.t;
    }
    if(!cloud)return;
    cloud.advance(s.elapsed-last);
    last=s.elapsed;
    const r=section(0,s,false,true);
    shift.set(s.travel,0,waveSpeed()*(s.elapsed-s.lead)-r.rz-r.shift);
    cloud.draw(shift);
    if(!cloud.count&&s.elapsed-source.at(-1).t>1){cloud.clear();cloud=null}
  };
}
