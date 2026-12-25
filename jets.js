import {wasm,begin,end} from './native.js';
import {makeFlight,flightShader} from './jet-flight.js';
import {swell} from './swell.js';
import {daylight} from './daylight.js';
import * as T from './vendor/three.module.min.js';

// Replace the stretched two-triangle strips with velocity-oriented spray.
// Fixed Wasm memory, a bounded population, and one alpha-blended draw.
function referenceFlight(){
  const count=wasm.fragments_capacity(),memory=wasm.memory.buffer;
  const g=new T.BufferGeometry();
  const attributes=[];
  /** @type {[string,number,number][]} */
  const channels=[
    ['position',wasm.fragments_xyz(),3],['velocity',wasm.fragments_velocity(),3],['parcel',wasm.fragments_tint(),4]
  ];
  for(const [key,addr,size] of channels){
    const attribute=new T.BufferAttribute(new Float32Array(memory,addr,count*size),size);
    attribute.setUsage(T.DynamicDrawUsage);
    attributes.push(attribute);
    g.setAttribute(key,attribute);
  }
  function step(wx,wz){
    const n=wasm.fragments_step(wx,wz);
    if(n){
      for(const a of attributes){
        a.clearUpdateRanges();a.addUpdateRange(0,n*a.itemSize);a.needsUpdate=true;
      }
      g.setDrawRange(0,n);
    }
    return n;
  }
  return {g,step,bindings:{}};
}

export function makeJets(scene,uniforms){
  const source=new Float64Array(wasm.memory.buffer,wasm.fragments_source(),13*3);
  const cpu=new URLSearchParams(globalThis.location?.search).has('jetCPU');
  const {g,step,bindings}=cpu?referenceFlight():makeFlight();
  const drops=new T.Points(g,new T.ShaderMaterial({
    uniforms:{...uniforms,...bindings},transparent:true,depthWrite:false,
    vertexShader:`
      ${cpu?'attribute vec3 velocity; attribute vec4 parcel;':flightShader}
      uniform float frameHeight;
      uniform vec3 uSun,sprayFocus;
      varying vec4 props;
      varying vec3 axis;
      void main(){
        ${cpu?'vec3 center=position;':`
        vec3 center,velocity;
        vec4 parcel;
        if(!dropFlight(center,velocity,parcel)){
          gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;
        }`}
        vec4 p=viewMatrix*vec4(center,1.);
        gl_Position=projectionMatrix*p;
        vec3 v=mat3(viewMatrix)*velocity;
        vec2 flow=v.xy-p.xy*v.z/min(-.01,p.z);
        float speed=length(flow);
        float blur=min(3.4*parcel.x,speed*mix(.012,.006,parcel.w));
        float lengthM=parcel.x+blur;
        float px=lengthM*.5*frameHeight*projectionMatrix[1][1]/max(.01,-p.z);
        gl_PointSize=clamp(px,1.,120.);
        axis=vec3(speed<.001?vec2(1.,0.):vec2(flow.x,-flow.y)/speed,lengthM/parcel.x);
        float a=smoothstep(.45,1.9,-p.z)*(1.-smoothstep(34.,132.,-p.z));
        vec3 ray=sprayFocus-cameraPosition;
        vec3 view=center-cameraPosition;
        float f=clamp(dot(ray,view)/max(.01,dot(ray,ray)),0.,1.);
        a*=.14+.86*smoothstep(.37,1.1,length(view-f*ray));
        props=vec4(parcel.y*a*min(1.,px/axis.z),parcel.zw,max(0.,dot(uSun,normalize(center-cameraPosition))));
      }`,
    fragmentShader:daylight+`
      varying vec4 props;
      varying vec3 axis;
      uniform sampler2D uNoise;
      void main(){
        vec2 q=gl_PointCoord*2.-1.;
        vec2 p=vec2(dot(q,axis.xy),dot(q,vec2(-axis.y,axis.x))*axis.z);
        float radius=dot(p,p);
        vec3 small=texture2D(uNoise,vec2(.71,.58)*props.y+p*vec2(.096,.041)).rgb;
        float fringe=radius+props.z*.84*(.5-dot(small,vec3(.52,.3,.18)));
        float alpha=props.x*(1.-smoothstep(.04,.99,fringe))*(1.-smoothstep(.6,1.,radius));
        float k=.62+.18*props.w+.25*small.g-.16*p.y;
        vec3 light=mix(vec3(.13,.41,.52),vec3(.97,1.,1.),k);
        light+=lightTint()*(.08+.43*props.w)*pow(max(0.,1.-radius),3.);
        gl_FragColor=vec4(mistLight(light),alpha*mix(.83,.44,props.z));
      }`
  }));
  drops.name='Lip droplets';
  drops.frustumCulled=false;
  drops.renderOrder=3;
  scene.add(drops);
  return function update(s,wx=0,wz=-4){
    drops.visible=false;
    if(uniforms.coastMix.value.x>.5||uniforms.formation.value<.42)return;
    const start=begin();
    const t=uniforms.time.value-1,travel=uniforms.travel.value;
    for(let i=0;i<13;i++){
      const wave=s?.stage==='preview'?s:swell(t-i/25,travel);
      source[i*3]=wave.pocket;
      source[i*3+1]=wave.height;
      source[i*3+2]=wave.developed;
    }
    drops.visible=step(wx,wz)>0;
    end('spray.jets',start);
  };
}
