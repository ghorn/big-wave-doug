import {wasm,begin,end} from './native.js';
import {publish} from './spray-state.js';
// Narrow torn sheets at the nose of the breaker. A short arc of moving
// vertices per filament keeps the silhouette independent of point size.
import {droplets} from './daylight.js';
import * as T from './vendor/three.module.min.js';

export function makeJets(scene,uniforms){
  const count=370,slices=7;
  const mesh=new T.BufferGeometry();
  const n=2*count*(slices+1);
  const pos=new T.BufferAttribute(new Float32Array(n*3),3).setUsage(T.DynamicDrawUsage);
  const fx=new T.BufferAttribute(new Float32Array(n*4),4).setUsage(T.DynamicDrawUsage);
  const indices=[];
  for(let i=0;i<count;i++){
    for(let j=0;j<slices;j++){
      const k=2*((slices+1)*i+j);
      indices.push(k,k+1,k+2,k+1,k+3,k+2);
    }
  }
  mesh.setAttribute('position',pos);mesh.setAttribute('fx',fx);
  mesh.setIndex(indices);
  const streams=new T.Mesh(mesh,new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec4 fx;
      varying vec4 arc;
      void main(){
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        arc=fx;
        arc.w*=smoothstep(1.7,5.,gl_Position.w);
      }`,
    fragmentShader:droplets+`
      uniform sampler2D uNoise;
      varying vec4 arc;
      void main(){
        vec3 grain=texture2D(uNoise,arc.xy*vec2(.031,.112)+arc.z).rgb;
        float beads=dot(grain,vec3(.35,.4,.25));
        float edge=1.-smoothstep(.12,.54,abs(arc.x-.5));
        float holes=smoothstep(.14,.5,beads-.15*arc.y+.1*edge);
        vec3 hue=mix(vec3(.23,.61,.68),vec3(1.,1.,.94),smoothstep(.22,.66,beads+.08*arc.y));
        gl_FragColor=vec4(mistLight(hue),arc.w*holes*(.34+.66*edge));
      }`
  }));
  streams.frustumCulled=false;
  streams.renderOrder=3;
  scene.add(streams);

  return function update(water){
    const start=begin();
    const k=wasm.spray_jets(water?.velocityPtr??0,water?.offset??0);
    mesh.setDrawRange(0,k/(2*(slices+1))*6*slices);
    publish(k,pos,fx);
    end('spray.jets',start);
  };
}
