// Decorative traffic. Fixed lanes travel across the wind in world space,
// passing through the same moving sea as the player. No collision bodies.
import * as T from './vendor/three.module.min.js';
import {seaHeight,seaSample,knot} from './conditions.js';
import {landAt} from './strait.js';
const {PI,cos,sin,abs,hypot,floor,min,max}=Math;
const random=x=>{const y=sin(x*787.726+13)*43758.55;return y-floor(y)};
const fade=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const V=(...a)=>new T.Vector3(...a);
const palettes=[[0xff593d,0xffca49],[0x33cabf,0xf5fae9],[0xf4c63e,0xff6547],[0xbacd32,0xeefff6]];
// Distances are metres. Realize only nearby cells, even on long crossings.
// A change of observer must never change a particular sailor's track.
const laneSpeed=(j,w)=>min(12,w.wind*knot*(.76+.20*random(j*41)));
export function reachPath(i,j,t,w){
  const seed=57*i+109*j-8,angle=w.angle*PI/180;
  const a=cos(angle),b=sin(angle);
  const kite=(i+j)%2!==0,direction=j%2===0?-1:1;
  const speed=laneSpeed(j,w);
  const cross=154*i+18+63*(random(seed+3)-.5)+speed*t*direction;
  const swing=.29*sin(cross/64+seed),drift=110*j+42+42*(random(seed+5)-.5);
  const along=drift-18.56*cos(cross/64+seed);
  const dx=direction*(a*swing-b),dz=direction*(b*swing+a);
  return {x:a*along-b*cross,z:b*along+a*cross,dx,dz,kite,side:-direction,
    style:(floor(random(seed+7)*palettes.length)+2*i+j)&3,phase:seed+t*.69};
}

// One combined coloured silhouette per sailor. +X along the hull,
// +Z toward the wing. Two fine flying lines tie each kite to the bar.
function makeModel(kite,style){
  const [cloth,tip]=palettes[style],ink=0x17253e,ivory=0xfff7e6;
  const pos=[],colors=[],lines=[];
  const col=new T.Color();
  function tri(a,b,c,color){
    col.setHex(color);
    for(const v of [a,b,c]){pos.push(v.x,v.y,v.z);colors.push(col.r,col.g,col.b)}
  }
  function quad(a,b,c,d,color){tri(a,b,c,color);tri(a,c,d,color)}
  function bar(a,b,r,color,r2=r){
    const w=b.clone().sub(a).normalize();
    const u=w.clone().cross(abs(w.y)>.85?V(0,0,1):V(0,1,0)).normalize();
    const v=w.clone().cross(u);
    let x,y;
    for(let i=0;i<=5;i++){
      const n=u.clone().multiplyScalar(cos(i*2*PI/5)).addScaledVector(v,sin(i*2*PI/5));
      const p=a.clone().addScaledVector(n,r),q=b.clone().addScaledVector(n,r2);
      if(i)quad(x,y,q,p,color);
      x=p;y=q;
    }
  }
  const h=kite?.05:.43,shoulder=V(.06,h+1.12,-.33),hip=V(-.09,h+.57,-.24);
  const grip=kite?V(.25,h+1.28,.24):V(.19,h+1.53,.29);
  bar(V(-.8,h+.06,0),V(.8,h+.08,0),.13,ivory,.11);
  if(!kite)bar(V(-.31,h,0),V(-.31,-.28,0),.055,ink);
  bar(hip,shoulder,.145,ink,.20);
  bar(shoulder,V(.13,h+1.46,-.24),.12,ink,.072);
  for(const d of [-1,1]){
    const knee=V(.21+.26*d,h+.33,-.03);
    bar(hip,knee,.092,ink,.071);
    bar(knee,V(d*.34,h+.09,0),.071,ink,.052);
    bar(shoulder.clone().addScaledVector(V(1,0,0),d*.16),grip.clone().addScaledVector(V(1,0,0),d*.19),.059,ink,.047);
  }
  const panel=(u,v)=>{
    const a=u*1.22;
    // Kites in different parts of their wind windows. Tilt the arc
    // with the lines as the pilot moves it toward the water.
    const tilt=[.24,-.31,.48,-.17][style];
    const span=4.6+(3.65+.18*style)*sin(a),height=18.9-3.7*(1-cos(a))-.66*v;
    return kite ? V(span*cos(tilt)+height*sin(tilt),height*cos(tilt)-span*sin(tilt),8.7-2.25*v+.56*sin(v*PI)) :
      V(.98-1.65*v-.64*u*u,h+1.82+u*1.28+.51*(1-u*u),.54+u*1.16+.18*sin(PI*v));
  };
  for(let i=0;i<14;i++){
    const u=i/7-1,v=(i+1)/7-1,color=i===0||i===13||i===4?tip:i===1||i===12||i===6?ink:cloth;
    for(const [a,b,c] of [[0,.115,ink],[.115,.74,color],[.74,1,i%3===0?ivory:color]])
      quad(panel(u,a),panel(v,a),panel(v,b),panel(u,b),c);
  }
  if(kite)for(const u of [-1,1])lines.push(grip,panel(u,0));
  else bar(grip,panel(0,.42),.066,ink);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.computeBoundingSphere();
  return {geo,lines:kite?new T.BufferGeometry().setFromPoints(lines):null};
}
export function windFleet(scene){
  const models=[],pool=[];
  function create(){
    const mesh=new T.Mesh(undefined,new T.MeshBasicMaterial({
      side:T.DoubleSide,vertexColors:true,transparent:true,depthWrite:false,forceSinglePass:true}));
    mesh.renderOrder=1;
    const strings=new T.LineSegments(undefined,new T.LineBasicMaterial({color:0x253740,transparent:true,depthWrite:false}));
    mesh.add(strings);scene.add(mesh);
    const g=new T.BufferGeometry(),attr=new T.BufferAttribute(new Float32Array(18*3),3);
    g.setAttribute('position',attr);
    const trail=new T.Mesh(g,new T.MeshBasicMaterial({color:0xd4ecfa,transparent:true,side:T.DoubleSide,forceSinglePass:true,depthWrite:false}));
    trail.frustumCulled=false;
    scene.add(trail);
    return {mesh,strings,trail,attr};
  }
  return (s,site,day)=>{
    const t=s.elapsed,w=s.weather,a=w.angle*PI/180,origin=s.position;
    const x=origin.x*cos(a)+origin.z*sin(a),z=origin.z*cos(a)-origin.x*sin(a);
    let n=0;
    const breeze=fade((w.wind-8)/7);
    // Invert the lane velocity to find the same moving riders even
    // far from the launch point or an hour into the session.
    if(breeze)for(let j=floor(x/110)-3;j<=floor(x/110)+3;j++){
      const mid=floor((z-laneSpeed(j,w)*t*(j%2===0?-1:1))/154);
      for(let i=mid-3;i<=mid+3;i++){
        const r=reachPath(i,j,t,w),dx=r.x-origin.x,dz=r.z-origin.z,d=hypot(dx,dz);
        if(d>328||d<44)continue;
        if(site==='crissy'&&landAt(r.x,r.z))continue;
        const alpha=breeze*fade((d-44)/38)*fade((328-d)/108);
        if(alpha<.01)continue;
        const sea=seaSample(r.x,r.z,t,w);
        const index=2*r.style+Number(r.kite);
        const model=models[index]??=makeModel(r.kite,r.style);
        const {mesh,strings,trail,attr}=pool[n++]??=create();
        mesh.name=r.kite?'Distant kiteboarder':'Distant wingfoiler';
        mesh.geometry=model.geo;mesh.visible=true;
        mesh.position.set(dx,sea.y,dz);
        mesh.scale.z=r.side;
        mesh.rotation.set(.074*sin(r.phase),-Math.atan2(r.dz,r.dx),
          (r.kite?.52:.24)*(sea.dx*r.dx+sea.dz*r.dz),'YZX');
        mesh.material.opacity=alpha;mesh.material.color.setScalar(day===0?1:.83);
        // Short tapered foam tongue following the swell under the hull.
        // Sample the moving surface so the stern never drags a flat quad.
        const back=r.kite?4.8:2.7;
        let px=dx,pz=dz,py=sea.y+.035,prior=.065;
        for(let k=0;k<3;k++){
          const x=px-r.dx*back/3,z=pz-r.dz*back/3;
          const y=seaHeight(origin.x+x,origin.z+z,t,w)+.035;
          const half=(r.kite?.42:.21)*[.73,1,0][k],m=k*6;
          attr.setXYZ(m,px+prior*r.dz,py,pz-prior*r.dx);
          attr.setXYZ(m+1,px-prior*r.dz,py,pz+prior*r.dx);
          attr.setXYZ(m+2,x+half*r.dz,y,z-half*r.dx);
          attr.copyAt(m+3,attr,m+2);attr.copyAt(m+4,attr,m+1);
          attr.setXYZ(m+5,x-half*r.dz,y,z+half*r.dx);
          prior=half;px=x;py=y;pz=z;
        }
        attr.needsUpdate=true;
        trail.visible=true;trail.material.opacity=.58*alpha;
        strings.visible=r.kite;
        if(r.kite){strings.geometry=model.lines;strings.material.opacity=.27*alpha}
      }
    }
    for(;n<pool.length;n++)pool[n].trail.visible=pool[n].mesh.visible=false;
  };
}
