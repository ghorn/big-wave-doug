// World-space position-based ragdoll. Distances are in metres. The chest and
// hips make a stiff cage, the head, elbows, knees and extremities lag behind.
import {wasm,begin,end} from './native.js';
// Corresponds to the f64 fields in native/src/doll.rs::Buffer.
const stride=18,linkOffset=stride*20,chainOffset=linkOffset+128*4;
const stopOffset=chainOffset+4*6,result=stopOffset+15*2;
const data=new Float64Array(wasm.memory.buffer,wasm.doll_ptr(),wasm.doll_size());
if(data.length!==result+7)throw new Error('Rebuild ocean.wasm for the current ragdoll layout');
export function makeDoll(THREE, rig, initialVelocity, spin) {
  const {body,pelvis,chest,head,limbs}=rig;
  // Contacts and distance constraints are measured in world metres.
  // draw() solves the arms and legs in the unscaled joint frame.
  const scale=body.scale.x;
  const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z), Q=()=>new THREE.Quaternion();
  const center=V(), velocity=V(), particles=[], links=[], chains=[];
  const {min,max,exp,sqrt}=Math;
  const clamp=(x,a,b)=>min(b,max(a,x));
  const axes=new THREE.Matrix4();
  body.updateWorldMatrix(true,true);
  // Work in the fixed parent frame when rebuilding the pose. This also
  // handles a mirrored stance without extracting a quaternion from a reflection.
  const inverse=body.matrixWorld.clone().invert();
  const local=a=>a.p.clone().applyMatrix4(inverse);
  let total=0, age=0, impact=0;
  function point(node,mass,radius,offset=V()) {
    const p=offset.applyMatrix4(node.matrixWorld);
    radius*=scale*node.scale.x;
    total+=mass;
    const a={id:particles.length,p,mass,w:1/mass,radius,wet:0,old:p.clone(),v:V(),n:V(),ground:V(),hit:0};
    particles.push(a);
    return a;
  }
  function link(a,b,lo=a.p.distanceTo(b.p),hi=lo) {
    // Admit the actual starting reach, including crouched knees and
    // close-together feet. A pose mismatch must not inject kinetic energy.
    const d=a.p.distanceTo(b.p);
    links.push({a,b,lo:min(lo,d),hi:max(hi,d)});
  }
  const hip=point(pelvis,14,.147);
  const ribs=point(chest,12,.155,V(0,.255,.02));
  const skull=point(head,5,.138);
  const shoulders=[],hips=[];
  const cage=[hip,ribs];
  for(const side of limbs) {
    const i=side.s>0?1:0;
    const shoulder=shoulders[i]=point(side.upper,6,.105);
    const socket=hips[i]=point(side.thigh,5,.102);
    cage.push(shoulder,socket);
    for(const leg of [true,false]) {
      const root=leg?socket:shoulder;
      const mid=point(leg?side.shin:side.lower,leg?5:2.1,leg?.079:.06);
      const end=point(leg?side.foot:side.hand,leg?2.8:1.15,leg?.114:.086);
      const a=leg?.445:.308,b=leg?.43:.266;
      link(root,mid); link(mid,end);
      // Flexion and extension stops, expressed as a range of reaches.
      link(root,end,scale*(leg?.31:.18),scale*(a+b-.009));
      const initial=root.p.distanceTo(end.p)/scale;
      chains.push({side,leg,root,mid,end,a,b,bones:links.slice(-3),
        minReach:min(leg?.31:.18,initial),
        maxReach:max(a+b-.006,initial)});
    }
  }
  if(rig.riderMass){
    for(const a of particles){
      a.mass*=rig.riderMass/total;
      a.w=1/a.mass;
    }
    total=rig.riderMass;
  }
  if(rig.bodyboard){
    // Approximate each cuff as 1.35 litres of extra displacement.
    // Lump its immersion and buoyancy at the upper arm's particle.
    for(const a of shoulders){
      a.radius=.132*scale;
      a.wingLift=1.35/a.mass;
    }
  }
  for(let i=0;i<cage.length;i++) for(let j=0;j<i;j++) link(cage[i],cage[j]);
  link(skull,hip,scale*.606,scale*.664);
  link(skull,ribs,scale*.358,scale*.41);
  for(const shoulder of shoulders) link(skull,shoulder,scale*.237,scale*.328);
  // Prevent distal joints tunnelling through the torso or one another.
  const free=chains.flatMap(c=>[c.mid,c.end]);
  for(let i=0;i<free.length;i++) {
    const p=free[i];
    for(const q of [...cage,skull,...free.slice(0,i)]) link(p,q,p.radius+q.radius,Infinity);
  }

  const delta=V();
  function updateCenter(){
    center.set(0,0,0);velocity.set(0,0,0);
    for(const a of particles){
      center.addScaledVector(a.p,a.mass/total);
      velocity.addScaledVector(a.v,a.mass/total);
    }
  }
  updateCenter();
  // Preserve the rider's incoming translation and rotation about the
  // mass centre. Release the stance without an animation impulse.
  for(const a of particles)a.v.crossVectors(spin,delta.subVectors(a.p,center)).add(initialVelocity);
  updateCenter();

  // A deliberate push is spread across the starting pose as a rigid
  // translation and rotation. Point impulses on a single ankle would
  // spend most of their energy stretching the joint constraints.
  const inverseI=new THREE.Matrix3();
  function distribute(points,origin,mass,impulse,moment){
    let xx=0,yy=0,zz=0,xy=0,xz=0,yz=0;
    for(const a of points){
      const {x,y,z}=delta.subVectors(a.p,origin),m=a.mass;
      xx+=m*(y*y+z*z);yy+=m*(x*x+z*z);zz+=m*(x*x+y*y);
      xy-=m*x*y;xz-=m*x*z;yz-=m*y*z;
    }
    inverseI.set(xx,xy,xz,xy,yy,yz,xz,yz,zz).invert();
    const spin=moment.applyMatrix3(inverseI);
    for(const a of points){
      delta.subVectors(a.p,origin).cross(spin);
      a.v.addScaledVector(impulse,1/mass).sub(delta);
    }
  }
  function impulseAt(impulse,at){
    distribute(particles,center,total,impulse,V().subVectors(at,center).cross(impulse));
    updateCenter();
  }

  const mirror=body.matrixWorld.determinant()<0?-1:1;
  const left=shoulders[0].id,right=shoulders[1].id;
  // The rig owns its release limits, so multiple dolls may alternate
  // between ticks without retaining any per-rider state inside Wasm.
  const layout=new Float64Array(result-linkOffset);
  function topology(){
    if(chains.length!==4||links.length>128||particles.length>20)
      throw new RangeError('Unexpected rider topology');
    let i=0;
    for(const {a,b,lo,hi} of links){
      layout[i++]=a.id;layout[i++]=b.id;layout[i++]=lo;layout[i++]=hi;
    }
    i=chainOffset-linkOffset;
    for(const {root,mid,end,leg,side,loose} of chains){
      layout[i++]=root.id;layout[i++]=mid.id;layout[i++]=end.id;
      layout[i++]=side.s;layout[i++]=+leg;layout[i++]=+!!loose;
    }
  }
  topology();
  data.set(layout,linkOffset);
  for(const a of particles)a.p.toArray(data,stride*a.id);
  wasm.doll_init(scale,mirror,left,right);
  layout.set(data.subarray(stopOffset,result),stopOffset-linkOffset);

  // Arcade breakaway joints. Split the socket mass without changing its
  // velocity. The limb keeps its two articulated links and its contacts.
  // No kick, spawned copies of the meshes or hidden reset of momentum.
  const lost=[];
  let peakHit=0;
  function breakaway(){
    const speed=Math.max(...particles.map(a=>a.hit));
    peakHit=max(peakHit,speed);
    // Keep impacts and their readout for every rider. Only the two arm
    // and two leg chains can split. All head and cage links stay intact.
    if(!rig.breakawayLimbs)return;
    for(const c of chains){
      if(c.loose)continue;
      const hit=max(c.mid.hit,c.end.hit,c.root.hit);
      if(hit<(c.leg?4.35:3.25))continue;
      const old=c.root,mass=c.leg?1.9:1.35;
      const joint={...old,id:particles.length,p:old.p.clone(),v:old.v.clone(),old:old.p.clone(),
        n:V(),ground:V(),mass,w:1/mass,hit:0,radius:c.leg?.095:.076};
      old.mass-=mass;old.w=1/old.mass;
      particles.push(joint);
      c.loose=true;c.root=joint;
      for(const link of c.bones)if(link.a===old)link.a=joint;
      topology();
      lost.push({part:c.leg?'leg':'arm',side:c.side.s,age,speed:hit});
    }
  }
  function basis(y,x) {
    y.normalize();
    const z=V().crossVectors(x,y).normalize();
    return Q().setFromRotationMatrix(axes.makeBasis(V().crossVectors(y,z),y,z));
  }
  function orientation(){
    const l=local(shoulders[0]),r=local(shoulders[1]);
    return basis(l.clone().lerp(r,.5).sub(local(hip)),r.clone().sub(l));
  }
  const invStart=orientation().invert();
  const pelvisRest=invStart.clone().multiply(pelvis.quaternion);
  const chestRest=invStart.clone().multiply(chest.quaternion);
  const faceRest=chest.quaternion.clone().invert().multiply(head.quaternion);
  // Retain the animated twist at release. The ankle, wrist and head
  // gradually relax into their unconstrained orientations as they move.
  const posed=[head,...limbs.flatMap(s=>[s.upper,s.lower,s.hand,s.thigh,s.shin,s.foot])]
    .map(node=>({node,q:invStart.clone().multiply(node.quaternion)}));
  const startingHead=local(skull);
  const headRest=startingHead.sub(pelvis.position).applyQuaternion(invStart);
  function draw(){
    const base=orientation();
    chest.position.copy(local(hip));
    pelvis.position.copy(chest.position);
    chest.quaternion.copy(base).multiply(chestRest);
    pelvis.quaternion.copy(base).multiply(pelvisRest);
    const right=V(1).applyQuaternion(chest.quaternion);
    const forward=V(0,0,1).applyQuaternion(chest.quaternion);
    const neck=V(0,.495,.008).applyQuaternion(chest.quaternion).add(chest.position);
    const offset=local(skull).sub(neck).normalize();
    head.position.copy(neck).addScaledVector(offset,.15);
    head.quaternion.copy(chest.quaternion).slerp(basis(offset,right),.62)
      .multiply(faceRest.clone().slerp(Q(),1-exp(-age*4)));
    for(const {side,leg,root,mid,end,a,b,minReach,maxReach,loose} of chains) {
      const s=side.s;
      const start=loose?local(root):leg ? V(s*.096).applyQuaternion(pelvis.quaternion).add(pelvis.position)
        : V(s*.209,.44,.009).applyQuaternion(chest.quaternion).add(chest.position);
      // Solve exact-length bones even when a contact interrupts projection.
      const axis=local(end).sub(start);
      const d=clamp(axis.length(),minReach,maxReach);
      axis.normalize();
      const reach=(a*a-b*b+d*d)/(2*d);
      const radial=sqrt(max(0,a*a-reach*reach));
      const pole=local(mid).sub(start);
      pole.addScaledVector(axis,-pole.dot(axis)).normalize();
      if(leg&&!loose) {
        // A knee hinges forward. Allow some outward rotation at the hip.
        const aim=V(.37*s,0,1).applyQuaternion(pelvis.quaternion);
        aim.addScaledVector(axis,-aim.dot(axis)).normalize();
        pole.lerp(aim,.08*(1-exp(-age*5))).normalize();
      } else if(!loose) {
        const aim=forward.clone().multiplyScalar(-1).addScaledVector(right,.5*s);
        aim.addScaledVector(axis,-aim.dot(axis)).normalize();
        pole.lerp(aim,.12*(1-exp(-age*5))).normalize();
      }
      const bend=start.clone().addScaledVector(axis,reach).addScaledVector(pole,radial);
      const tip=start.clone().addScaledVector(axis,d);
      const first=leg?side.thigh:side.upper, second=leg?side.shin:side.lower;
      const dir1=bend.clone().sub(start),dir2=tip.clone().sub(bend);
      const hinge=leg?V().crossVectors(dir1,dir2).normalize():V().crossVectors(dir2,dir1).normalize();
      first.position.copy(start); first.quaternion.copy(basis(dir1,hinge));
      second.position.copy(bend); second.quaternion.copy(basis(dir2,hinge));
      if(leg){
        side.foot.position.copy(tip);
        side.foot.quaternion.copy(basis(dir2.negate(),hinge));
        side.foot.rotateX(.41);

      } else {
        side.hand.position.copy(tip);
        side.hand.quaternion.copy(second.quaternion);
        side.hand.rotateX(.16);
      }
    }
    const retained=exp(-age*age*39);
    if(retained>.0001){
      head.position.lerp(headRest.clone().applyQuaternion(base).add(pelvis.position),retained);
      for(const {node,q} of posed)node.quaternion.slerp(Q().multiplyQuaternions(base,q),retained);
    }
  }

  function step(dt,apply,floor) {
    if(!(dt>0))return;
    age+=dt;
    // External loads use the same JS water and seabed samples as the board.
    for(const a of particles){
      a.old.copy(a.p);
      apply(a,dt);
      a.p.addScaledVector(a.v,dt);
      a.hit=0; a.ground.y=-Infinity;
      if(!floor) continue;
      const {x,y,z}=a.p, h=floor(x,z);
      if(y>h+a.radius+.11 || !Number.isFinite(h))continue;
      const r=.06;
      a.n.set(floor(x-r,z)-floor(x+r,z),2*r,floor(x,z-r)-floor(x,z+r)).normalize();
      a.ground.set(x,h+a.radius/max(.65,a.n.y),z);
    }
    const start=begin();
    data.set(layout,linkOffset);
    for(const a of particles){
      const i=stride*a.id;
      a.p.toArray(data,i);a.v.toArray(data,i+3);a.old.toArray(data,i+6);
      a.ground.toArray(data,i+9);a.n.toArray(data,i+12);
      data[i+15]=a.mass;data[i+16]=a.w;data[i+17]=0;
    }
    const contact=wasm.doll_solve(dt,scale,mirror,left,right,particles.length,links.length,total,impact);
    center.fromArray(data,result);velocity.fromArray(data,result+3);impact=data[result+6];
    for(const a of particles){
      const i=stride*a.id;
      a.p.fromArray(data,i);a.v.fromArray(data,i+3);a.hit=data[i+17];
    }
    end('physics.doll',start);
    if(contact)breakaway();
  }
  return {distribute,shoulders,cage,chains,scale,center,velocity,mass:total,impulseAt,step,draw,particles,ribs,hip,skull,lost,get peakHit(){return peakHit;},
    ankle:chains.find(c=>c.leg&&c.side.s<0).end,get impact(){return impact;}};
}
