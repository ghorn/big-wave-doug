import * as T from './vendor/three.module.min.js';
import {HZ} from './plunge.js';
import {droplets} from './daylight.js';
import {sprayAir} from './spray-state.js';
import {transmission} from './transmission.js';
export function makeVeil(scene,uniforms){
  const g=new T.InstancedBufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(new Float32Array([
    -1,-1,0,1,-1,0,-1,1,0,1,1,0
  ]),3));
  g.setIndex([0,1,2,2,1,3]);
  const stream=new T.InstancedInterleavedBuffer(new Float32Array(8192*8),8);
  stream.setUsage(T.DynamicDrawUsage);
  g.setAttribute('parcel',new T.InterleavedBufferAttribute(stream,4,0));
  g.setAttribute('flow',new T.InterleavedBufferAttribute(stream,4,4));
  const mat=new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec4 parcel,flow;
      uniform vec3 sprayFocus;
      varying vec3 world;
      varying vec2 uvFlow;
      varying vec4 data;
      void main(){
        vec4 p=viewMatrix*vec4(parcel.xyz,1.);
        float speed=length(flow.yz);
        // Smooth sampling over the x grid and projected falling parcel interval.
        float radius=max(.28, .50*min(1.7,speed*.05)+.26);
        float scale=2.55*radius;
        world=parcel.xyz;
        p.xy+=position.xy*scale;
        gl_Position=projectionMatrix*p;
        uvFlow=position.xy*scale;
        vec3 ray=sprayFocus-cameraPosition,view=world-cameraPosition;
        float f=clamp(dot(ray,view)/max(.01,dot(ray,ray)),0.,1.);
        float trans=smoothstep(.35,1.6,-p.z)*(.25+.75*smoothstep(.25,.75,length(view-ray*f)));
        float sigma=1./(radius*radius);
        data=vec4(trans*parcel.w*sigma*.15915494,flow.w,flow.x,sigma);
      }`,
    fragmentShader:droplets+sprayAir+transmission+`
      uniform sampler2D uNoise;
      uniform vec4 coastMix;
      uniform vec3 uSun;
      varying vec3 world;
      varying vec4 data;
      varying vec2 uvFlow;
      void main(){
        vec2 q=uvFlow;
        float r2=dot(q,q)*data.w;
        if(r2>6.5)discard;
        vec2 a=vec2(data.y*.13,data.z*.82);
        vec3 n=texture2D(uNoise,a+q*vec2(.065,.109)).rgb;
        vec3 grain=texture2D(uNoise,a*1.87+q*vec2(.25,.32)+.09*n.bg).rgb;
        float path=data.x*exp(-.5*r2)*(1.-smoothstep(4.,6.5,r2));
        vec3 look=world-cameraPosition;
        float light=max(0.,dot(normalize(look),uSun));
        float scatter=.43+.46*n.r+.27*(grain.g-.5)+.12*light;
        vec3 pale=mix(vec3(.05,.33,.41),vec3(.92,.99,1.),scatter);
        pale+=coastMix.z*vec3(.06,.026,-.025);
        vec3 col=throughWater(sprayLight(pale,length(look)),world,.75);
        float optical=path*(.4+1.72*n.g+.76*grain.r);
        gl_FragColor=vec4(col,1.-exp(-optical));
      }`
  });
  const mesh=new T.Mesh(g,mat);
  mesh.name='Released foam';mesh.frustumCulled=false;mesh.renderOrder=0;
  scene.add(mesh);
  const slots=stream.array;
  return (s,water)=>{
    mesh.visible=false;
    if(!water?.veilA)return;
    let n=0;
    function feed(rows,f){
      if(Math.abs(f)>=1)return;
      const dt=f/HZ;
      for(let k=0;k<rows.length&&n<slots.length;k+=7){
        const x=rows[k],v=rows[k+5],w=rows[k+6];
        slots[n++]=x-s.travel;
        slots[n++]=rows[k+1]+(v-4.905*dt)*dt;
        slots[n++]=rows[k+2]+w*dt;
        slots[n++]=rows[k+3]*(1-Math.abs(f));
        slots[n++]=rows[k+4];
        slots[n++]=v-9.81*dt;
        slots[n++]=w;
        slots[n++]=x;
      }
    }
    const moved=water.strikeVeil;
    if(moved){
      feed(moved.a,moved.phase);
      feed(moved.b,moved.phase-1);
      feed(moved.exact,0);
    }else{
      feed(water.veilA,water.phase);
      feed(water.veilB,water.phase-1);
    }
    if(!n)return;
    g.instanceCount=n/8;
    stream.clearUpdateRanges();stream.addUpdateRange(0,n);stream.needsUpdate=true;
    mesh.visible=true;
  };
}
