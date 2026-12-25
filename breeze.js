import {seededRandom} from './random.js';
import * as T from './vendor/three.module.min.js';
import {airVelocity} from './conditions.js';
import {hasLocalWind,localAir} from './local-wind.js';

// Sparse virtual tracers, distinct from the apparent-wind ribbons on the
// wing. Uniform advection gives an exact path x(t) = x(0) + wind * t.
// Recycle a finite volume around the rider, fading before each wrap.
export function breeze(scene){
  const count=540,seeds=new Float32Array(count*4);
  const random=seededRandom(13525);
  for(let j=0;j<seeds.length;j++)seeds[j]=random();
  const geometry=new T.InstancedBufferGeometry();
  geometry.instanceCount=count;
  geometry.setAttribute('seed',new T.InstancedBufferAttribute(seeds,4));
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,-1,0,0,1,0,1,-1,0,1,1,0],3));
  geometry.setIndex([0,1,2,1,3,2]);
  const uniforms={
    wind:{value:new T.Vector3()},shift:{value:new T.Vector3()},rider:{value:new T.Vector3()},
    pixel:{value:0}
  };
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec4 seed;
      uniform vec3 wind,shift,rider;
      uniform float pixel;
      varying vec3 line;
      void main(){
        vec3 box=vec3(46.,12.,46.);
        vec3 offset=(fract(seed.xyz+shift/box)-.5)*box;
        vec3 head=rider+offset;
        float speed=length(wind);
        vec3 along=wind*(.036+.058*seed.w);
        vec4 eye=modelViewMatrix*vec4(head-position.x*along,1.);
        vec3 v=mat3(modelViewMatrix)*along;
        vec2 tangent=v.xy*eye.z-eye.xy*v.z;
        vec2 ortho=vec2(-tangent.y,tangent.x)/max(.000001,length(tangent));
        float width=1.1+.68*seed.w;
        eye.xy+=ortho*position.y*max(.008,pixel*(-eye.z)*width)/projectionMatrix[1][1];
        float alpha=smoothstep(2.3,6.,-eye.z)*(1.-smoothstep(17.,30.,-eye.z));
        alpha*=smoothstep(1.6,3.6,length(offset))*(1.-smoothstep(13.,22.,length(offset.xz)));
        alpha*=1.-smoothstep(3.,5.9,abs(offset.y));
        alpha*=smoothstep(.25,4.,speed)*(.34+.39*seed.w);
        line=vec3(position.xy,alpha);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec3 line;
      void main(){
        float edge=1.-smoothstep(.21,1.,abs(line.y));
        float tail=1.-smoothstep(.0,1.,line.x);
        vec3 ink=mix(vec3(.07,.37,.49),vec3(.88,1.,1.),smoothstep(.18,.63,edge));
        gl_FragColor=vec4(ink,line.z*edge*tail*tail);
      }`
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.name='True wind tracers';
  mesh.visible=false;mesh.frustumCulled=false;mesh.renderOrder=1;
  scene.add(mesh);
  return (s,p,hull)=>{
    mesh.visible=!!(hull&&s.wing&&s.position&&s.weather.wind>0);
    if(!mesh.visible)return;
    // Recycle the plotting seeds with the prevailing wind, and draw
    // each rider-centered streak in the actual local wind direction.
    const wind=airVelocity(s.weather,uniforms.wind.value);
    uniforms.shift.value.copy(wind).multiplyScalar(s.elapsed).sub(s.position);
    if(hasLocalWind(s.weather))localAir(s.weather,s.position.x,s.position.z,s.elapsed,wind);
    // The same offset maps absolute particle positions to both camera
    // frames. On a break p.z already includes the translating wave.
    uniforms.rider.value.copy(p);
    uniforms.pixel.value=2/innerHeight;
  };
}
