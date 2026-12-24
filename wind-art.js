// Visual tracers only. Air velocity is the velocity *to*, in the
// unmirrored world frame. A still observer sees only true wind.
import * as T from './vendor/three.module.min.js';
import {knot} from './conditions.js';
const {PI,cos,sin,min,max}=Math;
const V=(...p)=>new T.Vector3(...p);
const ease=x=>(x=max(0,min(1,x)),x*x*(3-2*x));
export function airVelocity(w,out){
  const a=w.angle*PI/180;
  return out.set(cos(a),0,sin(a)).multiplyScalar(w.wind*knot);
}

// These short streamers are exaggerated for visibility. Their mean
// direction shows free-stream apparent wind plus a little droop under
// gravity. There is no boundary layer / flow separation solver here.
export function windMarks(scene,roots,threads){
  const n=14,lines=5,stride=2*(n+1),count=lines*stride;
  const attr=dim=>new T.BufferAttribute(new Float32Array(count*dim),dim).setUsage(T.DynamicDrawUsage);
  const geo=new T.BufferGeometry(),xyz=attr(3),along=attr(3),style=attr(4),tri=[];
  geo.setAttribute('position',xyz);geo.setAttribute('along',along);geo.setAttribute('style',style);
  for(let j=0;j<lines;j++)for(let i=0;i<n;i++){
    const k=j*stride+i*2;
    tri.push(k,k+1,k+2,k+2,k+1,k+3);
  }
  geo.setIndex(tri);
  // One draw for three striped telltales and two fading tip traces.
  // Extrude across the projected tangent, so a turn or a change of
  // tack never presents a paper-thin edge to the camera.
  const mesh=new T.Mesh(geo,new T.ShaderMaterial({
    uniforms:threads,
    side:T.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,
    vertexShader:`
      attribute vec3 along;
      attribute vec4 style;
      varying vec4 line;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vec3 v=mat3(modelViewMatrix)*along;
        vec2 tangent=v.xy*p.z-p.xy*v.z;
        vec2 axis=vec2(-tangent.y,tangent.x)/max(.00001,length(tangent));
        float radius=style.z>.5 ? .038+.066*style.x : .028-.012*style.x;
        p.xy+=axis*style.y*radius;
        line=style;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform vec3 ink,mid,light,accent;
      varying vec4 line;
      void main(){
        float d=abs(line.y),s=line.x;
        if(line.z>.5){
          float core=1.-smoothstep(.0,.54,d);
          vec3 tint=mix(vec3(.32,.85,.98),vec3(1.),core);
          gl_FragColor=vec4(tint,line.w*(.39+.43*core)*(1.-d)*(1.-s)*(1.-.58*s));
        }else{
          // Bright binding and center stripe, with a dark stitched edge.
          vec3 tint=mix(light,mid,smoothstep(.08,.11,s));
          tint=mix(tint,light,smoothstep(.37,.40,s));
          tint=mix(tint,accent,smoothstep(.62,.65,s));
          tint=mix(tint,ink,smoothstep(.52,.88,d));
          gl_FragColor=vec4(tint,line.w*(1.-smoothstep(.83,1.,d)));
          #include <colorspace_fragment>
        }
      }`
  }));
  mesh.name='Wing telltales and tip trails';
  mesh.frustumCulled=false;mesh.renderOrder=2;scene.add(mesh);
  const curve=Array.from({length:n+1},()=>V());
  const tangent=V(),side=V(),second=V(),wind=V(),down=V(),tip=V();
  function strip(j,alpha){
    for(let i=0;i<=n;i++){
      const p=curve[i],k=j*stride+2*i;
      tangent.subVectors(curve[min(n,i+1)],curve[max(0,i-1)]);
      for(let a=0;a<2;a++){
        xyz.setXYZ(k+a,p.x,p.y,p.z);
        along.setXYZ(k+a,tangent.x,tangent.y,tangent.z);
        style.setXYZW(k+a,i/n,2*a-1,j>=3?1:0,alpha);
      }
    }
  }
  // Historic tip positions in a frame translating with the air.
  // Store relative to the rider, since both sea views rebase the
  // scene continuously. This includes tip motion during a gybe.
  const life=.34;
  const stamps=Array.from({length:48},()=>({a:V(),b:V(),t:0}));
  const distance=V(),last=V(),now=[V(),V()];
  let run=null,clock=0,used=0,head=0,phase=0;
  const hide=()=>{mesh.visible=false;run=null};
  function draw(s,wing,center,air,opacity){
    if(!opacity){hide();return}
    mesh.visible=true;
    const t=s.t,dt=t-clock,speed=air.length();
    if(s!==run||dt<0||dt>life){
      distance.set(0,0,0);used=phase=0;
    }else if(dt>0){
      distance.addScaledVector(last,.5*dt).addScaledVector(air,.5*dt);
      phase+=dt*(15+.43*min(speed,20));
    }
    last.copy(air);clock=t;run=s;
    wing.updateWorldMatrix(true,false);
    const get=(out,i)=>out.copy(roots[i]).applyMatrix4(wing.matrixWorld);
    wind.copy(air).multiplyScalar(1/max(2,speed));
    down.set(0,-1,0);
    side.set(-wind.z,0,wind.x);
    second.crossVectors(side,wind);
    const flutter=.27/(1+.037*speed);
    for(let j=0;j<3;j++){
      get(curve[0],j);
      const len=j===2?.62:.54;
      for(let i=1;i<=n;i++){
        const u=i/n,wave=phase-7*u+2.4*j;
        tangent.copy(wind).addScaledVector(down,(.82+1.52*u)/max(2,speed))
          .addScaledVector(side,flutter*(.24+u)*cos(wave))
          .addScaledVector(second,flutter*(.36+u)*sin(1.33*wave+j)).normalize();
        curve[i].copy(curve[i-1]).addScaledVector(tangent,len/n);
      }
      strip(j,opacity);
    }
    get(now[0],3).sub(center).sub(distance);
    get(now[1],4).sub(center).sub(distance);
    if(!used||t-stamps[head].t>=.008){
      head=(head+1)%stamps.length;used=min(used+1,stamps.length);
      stamps[head].a.copy(now[0]);stamps[head].b.copy(now[1]);stamps[head].t=t;
    }
    const strength=opacity*ease((s.speed-3)/6)*ease((speed-4)/7);
    for(let j=0;j<2&&strength;j++){
      const key=j?'b':'a';
      let k=0,newer=t,high=now[j];
      for(let i=0;i<=n;i++){
        const time=t-life*i/n;
        let low=stamps[(head-k+stamps.length)%stamps.length];
        while(k<used-1&&low.t>time){
          high=low[key];newer=low.t;
          low=stamps[(head-(++k)+stamps.length)%stamps.length];
        }
        tip.lerpVectors(high,low[key],min(1,(newer-time)/max(.00001,newer-low.t)));
        curve[i].copy(tip).add(center).add(distance);
      }
      strip(j+3,strength);
    }
    geo.setDrawRange(0,6*n*(strength?5:3));
    xyz.needsUpdate=along.needsUpdate=style.needsUpdate=true;
  }
  return {draw,hide};
}
