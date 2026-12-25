// Cosmetic craft wakes in a fixed horizontal world frame. A packet uses
// its launch pose and is sampled on the current rendered water surface.
import * as T from './vendor/three.module.min.js';
import {clamp,smooth} from './math.js';
import {droplets} from './daylight.js';

const {cos,sin,sqrt,hypot,exp,max,min}=Math;
const gravity=9.81;
const cuspCos=sqrt(2/3);
const cuspAcross=sqrt(2)/6;
export const profiles={
  ski:{stern:1.42,beam:.53,life:8.4,step:.60,kelvin:true,decay:3.8},
  rescue:{stern:1.42,beam:.55,life:10.1,step:.32,kelvin:true,decay:4.8,soft:true},
  kite:{stern:.68,beam:.18,life:2.8,step:.46,kelvin:false,decay:1.35},
  foil:{stern:.34,beam:.067,life:2.4,step:.40,kelvin:false,decay:1.12},
};

// A smooth runout arc continuous in position and velocity at release
// and where the spotter resumes a straight course.
export function skiRunout(course,age){
  const rate=.42,u=min(max(0,age),2.4);
  const initial=Math.atan2(-course.dz,course.dx);
  const angle=initial-rate*u,c=cos(angle),q=sin(angle);
  return {
    x:course.x+course.speed*((sin(initial)-q)/rate+(age-u)*c),
    z:course.z+course.speed*((cos(initial)-c)/rate-(age-u)*q),
    dx:c,dz:-q,speed:course.speed,angle,
    turnRate:rate*smooth(age/.24)*smooth((2.4-age)/.36),
  };
}

// Deep-water stationary wave packets at the Kelvin cusp. Their
// intrinsic group velocity is U/3 forward and U*sqrt(2)/6 outward.
// Behind a straight track this gives tan(half angle)=1/sqrt(8).
// The center is turbulent prop/rail wash and uses its own decay.
export function wakePoint(p,age,side,profile,currentX=0,currentZ=0,out={}){
  const norm=hypot(p.dx,p.dz)||1,dx=p.dx/norm,dz=p.dz/norm;
  const vx=p.speed*dx-currentX,vz=p.speed*dz-currentZ,u=hypot(vx,vz);
  const headingX=u>1e-6?vx/u:dx,headingZ=u>1e-6?vz/u:dz;
  const sideX=-headingZ,sideZ=headingX;
  // Lateral acceleration makes the outside of a powered turn shed a
  // wider, brighter band. Limit this unresolved planing effect.
  const bank=clamp((p.turnRate??0)*u/gravity,-.6,.6);
  const turnGain=side?1-.52*side*bank:1+.37*Math.abs(bank);
  const power=smooth((u-(profile.kelvin?1.35:1.65))/(profile.kelvin?7:7.8));
  const fade=1-smooth((age-.68*profile.life)/(.32*profile.life));
  const drift=side?u*age/3:-u*.092*(1-exp(-age/.68));
  const spread=side*(profile.beam*.72+cuspAcross*u*age);
  out.x=p.x-profile.stern*dx+currentX*age+drift*headingX+spread*sideX;
  out.z=p.z-profile.stern*dz+currentZ*age+drift*headingZ+spread*sideZ;
  out.sideX=sideX;out.sideZ=sideZ;
  out.half=(side?(.18+.10*sqrt(age)+.008*u*age):profile.beam*(.60+.19*u**.45)+
    (profile.kelvin?.24:.07)*sqrt(age))*turnGain;
  out.phase=side?gravity*age/(max(1.35,u)*cuspCos):age*(3.6+.22*u);
  out.alpha=power*fade*exp(-age/profile.decay)*(side?.40:(profile.kelvin?.82:.48))*turnGain;
  if(profile.soft&&!side)out.alpha*=1-.58*smooth(Math.abs(bank)/.6);
  return out;
}

// Draw all marks in a group in one indexed mesh. Reuse everything
// across set changes and omit a strip at a dry, crest-facing, or
// protected row rather than bridging the gap.
export function craftWakes(group,craftLimit,label,range=184){
  const sections=1+max(...Object.values(profiles).map(p=>Math.ceil(p.life/p.step)));
  const bands=3,maxRows=sections*bands*craftLimit;
  const geometry=new T.BufferGeometry();
  const attribute=(n,dim)=>new T.BufferAttribute(new Float32Array(n*dim),dim).setUsage(T.DynamicDrawUsage);
  const positions=attribute(maxRows*3,3),gains=attribute(maxRows*3,4),caps=attribute(maxRows*3,2);
  const index=new T.BufferAttribute(new Uint16Array(maxRows*12),1).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',positions);
  geometry.setAttribute('wakeGain',gains);
  geometry.setAttribute('wakeCaps',caps);
  geometry.setIndex(index);
  geometry.setDrawRange(0,0);
  const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
    side:T.DoubleSide,forceSinglePass:true,transparent:true,depthWrite:false,
    uniforms:{hour:{value:0},softWake:{value:0},wakeOrigin:{value:new T.Vector2()}},
    vertexShader:`
      attribute vec4 wakeGain;
      attribute vec2 wakeCaps;
      uniform vec2 wakeOrigin;
      varying vec4 mark;
      varying vec2 caps,bankPoint;
      varying float distanceToEye;
      void main(){
        mark=wakeGain;
        caps=wakeCaps;
        bankPoint=position.xz+wakeOrigin;
        vec4 p=modelViewMatrix*vec4(position,1.);
        distanceToEye=length(p.xyz);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      ${droplets}
      varying vec4 mark;
      varying vec2 caps,bankPoint;
      varying float distanceToEye;
      uniform float softWake;
      float fleck(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        vec4 q=fract(sin(vec4(dot(i,vec2(127.1,311.7)))+vec4(0.,127.1,311.7,438.8))*43758.5453);
        return mix(mix(q.x,q.y,f.x),mix(q.z,q.w,f.x),f.y);
      }
      void main(){
        float side=abs(mark.x);
        float phase=mark.y;
        float churn=mark.w;
        float edge=1.-smoothstep(.36,1.,side);
        float rib=sin(phase+.62*side+.21*sin(phase*1.43));
        float peaks=smoothstep(-.14,.86,rib);
        float filaments=.61+.24*sin(phase*3.31+80.*mark.x)
          +.15*sin(phase*5.63-51.*mark.x);
        float envelope=mix(.19+.81*peaks,.56+.44*filaments,churn);
        float ends=1.;
        if(softWake>.5){
          // Foam breaks into irregular patches anchored in water
          // coordinates instead of periodic bands across the ribbon.
          float bed=fleck(bankPoint*.43);
          float foam=.64*bed+.36*fleck(bankPoint*1.85+vec2(0.,11.));
          float islands=smoothstep(.16,.78,foam);
          float fray=abs(mark.x)+.38*(bed-.36);
          edge=1.-smoothstep(.17,.99,fray);
          peaks=smoothstep(.03,.95,sin(phase+.98*bed));
          envelope=mix((.16+.35*peaks)*(.61+.39*islands),.18+.72*islands,churn);
          // Fade both ends of every run, including where the
          // projection breaks against a lip or missing surface row.
          ends=smoothstep(0.,mix(3.9,1.30,churn),caps.x)
             *smoothstep(0.,mix(6.9,4.0,churn),caps.y);
        }
        float far=1.-smoothstep(224.,370.,distanceToEye);
        float alpha=mark.z*edge*envelope*far*ends;
        if(alpha<.004)discard;
        vec3 water=vec3(.37,.62,.68);
        vec3 bubbles=vec3(.76,.92,.94);
        gl_FragColor=vec4(mistLight(mix(water,bubbles,mix(.50*peaks,.86,churn))),alpha);
        #include <colorspace_fragment>
      }`
  }));
  mesh.frustumCulled=false;mesh.visible=false;mesh.name=label;
  group.add(mesh);
  const rows=Array.from({length:sections},()=>({pose:null,age:0}));
  const m={},indices=index.array;
  let n=0,k=0,craft=0,probes=0,soft=false;
  function add(path,time,height,view,profile,{from=0,to=Infinity,opacity=1,room=null,
    currentX=0,currentZ=0}={}){
    if(craft>=craftLimit||opacity<=0||time<from||time-profile.life>to)return;
    soft=!!profile.soft;
    if(soft)mesh.material.uniforms.wakeOrigin.value.set(view.x-currentX*time,view.z-currentZ*time);
    // Draw the visible tip then stable release-time grid samples.
    const now=min(time,to);
    let count=0,release=now;
    for(let j=0;j<sections&&release>=from&&time-release<profile.life;j++){
      rows[count].pose=path(release);
      rows[count++].age=time-release;
      release=j?release-profile.step:(Math.ceil(now/profile.step)-1)*profile.step;
    }
    craft++;
    for(const side of profile.kelvin?[-1,0,1]:[0]){
      let prior=-1,prevY=0,prevX=0,prevZ=0,prevAlpha=0;
      let first=0,length=0;
      function finish(){
        if(soft&&prior>=0)for(let i=first;i<=prior+2;i++){
          const along=caps.getX(i);
          caps.setY(i,max(0,length-along));
        }
        prior=-1;length=0;
      }
      for(let j=0;j<count;j++){
        const {pose,age}=rows[j];
        wakePoint(pose,age,side,profile,currentX,currentZ,m);
        const X=m.x-view.x,Z=m.z-view.z,w=m.half;
        if(m.alpha*opacity<.004||max(Math.abs(X),Math.abs(Z))>range){finish();continue}
        const ax=w*m.sideX,az=w*m.sideZ;
        const opening=room?min(room(m.x-ax,m.z-az),room(m.x+ax,m.z+az)):1;
        if(opening<=0){finish();continue}
        probes+=2;
        const ya=height(X-ax,Z-az),yb=height(X+ax,Z+az);
        if(!Number.isFinite(ya+yb)){finish();continue}
        if(soft)probes++;
        const center=soft?height(X,Z):.5*(ya+yb),dist=hypot(X-prevX,Z-prevZ);
        if(!Number.isFinite(center)){finish();continue}
        // The fins and the rider are separate. Fade a strand whose
        // projection crosses a vertical lip or a dry mesh boundary.
        const crossSlope=Math.abs(ya-yb)/max(.16,2*w);
        const slopeFade=soft?smooth((crossSlope-.28)/.62):smooth((crossSlope-.39)/.74);
        const alpha=m.alpha*opacity*opening*(1-slopeFade);
        if(alpha<.004){finish();continue}
        const connect=prior>=0&&Math.abs(center-prevY)<.43+.72*dist&&max(alpha,prevAlpha)>.005;
        if(soft){
          if(connect)length+=dist;
          else{finish();first=n}
          caps.setXY(n,length,0);
          caps.setXY(n+1,length,0);
          caps.setXY(n+2,length,0);
        }
        const v=n;
        // The surface is sampled at the edges of each quad. A small
        // offset avoids zippering against the finer broken-wave mesh.
        const lift=soft?.06+.06*smooth(crossSlope/1.07):.029;
        positions.setXYZ(n,X-ax,ya+lift,Z-az);
        gains.setXYZW(n++,-1,m.phase,alpha,side?0:1);
        if(soft){
          positions.setXYZ(n,X,center+lift,Z);
          gains.setXYZW(n++,0,m.phase,alpha,side?0:1);
        }
        positions.setXYZ(n,X+ax,yb+lift,Z+az);
        gains.setXYZW(n++,1,m.phase,alpha,side?0:1);
        if(connect)for(let i=0;i<(soft?2:1);i++){
          const a=prior+i,b=v+i;
          indices[k++]=a;indices[k++]=a+1;indices[k++]=b;
          indices[k++]=b;indices[k++]=a+1;indices[k++]=b+1;
        }
        prior=v;prevY=center;prevX=X;prevZ=Z;prevAlpha=alpha;
      }
      finish();
    }
  }
  function draw(hour=0){
    geometry.setDrawRange(0,k);
    mesh.visible=k>0;
    if(k){
      positions.needsUpdate=gains.needsUpdate=index.needsUpdate=true;
      mesh.material.uniforms.hour.value=hour;
      mesh.material.uniforms.softWake.value=+soft;
      if(soft)caps.needsUpdate=true;
    }
    const counts={craft,probes,vertices:n,triangles:k/3};
    n=k=craft=probes=0;
    return counts;
  }
  return {add,draw};
}

// A protected launch corridor in world coordinates. Do not let a
// cosmetic patrol wake obscure the board's initial line. The rescue
// craft's own wake follows the tow and is intentionally excluded.
export function wakeRoom(x,z,segments,radius=7){
  let nearest=Infinity;
  for(let i=1;i<segments.length;i++){
    const a=segments[i-1],b=segments[i],dx=b.x-a.x,dz=b.z-a.z;
    const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/max(.001,dx*dx+dz*dz));
    nearest=min(nearest,hypot(x-a.x-t*dx,z-a.z-t*dz));
  }
  return smooth((nearest-radius)/5);
}

export function patrolPath(craft,launchZ,time){
  const dx=cos(craft.angle),dz=-sin(craft.angle);
  return {x:craft.x+dx*craft.speed*time,z:launchZ+craft.z+dz*craft.speed*time,
    dx,dz,speed:craft.speed};
}
