import {frameResult} from './camera.js';
import {rearPoint} from './rear.js';
import * as T from './vendor/three.module.min.js';
import {separate} from './bail.js';
import {makeDoll} from './ragdoll.js';
import {looseBoard} from './loose-board.js';
import {wash,immersed,drag} from './wash.js';
import {waveSpeed,activeBreak} from './breaks.js';
import {frame} from './dynamics.js';
import {g} from './draft.js';
import {smooth} from './shape.js';
import {clamp,mix} from './ride.js';

const V=(...a)=>new T.Vector3(...a);
const {exp,min,max}=Math;
export function wipeout(view,s,front,trace=null) {
  const {reef,camera,scene,renderer,doug}=view;
  const rig=doug.rig,board=rig.board;
  const root=rig.group.position.clone();
  // The riding scene follows Doug. Translate its local X and Z into
  // fixed bottom coordinates once at release. Never reattach the bed
  // to the wave as the body and free board separate.
  const site=activeBreak(),originX=s.position.x-root.x,originZ=s.position.z;
  const terrain=reef.locate(site.id,originX,originZ);
  const impactName=terrain.name+' impact';
  const inverse=rig.group.matrixWorld.clone().invert();
  const q={x:s.travel,a:s.a,t:s.elapsed-(s.lead||0),vx:s.vx,va:s.va};
  const axis=s.kick?V(0,1,0).applyQuaternion(rig.group.quaternion):frame(q,s.backside?rearPoint:undefined).n;
  if(s.open)axis.copy(frame({...q,weather:s.weather}).n);
  const spin=axis.multiplyScalar(s.angular);
  // Preserve the relative motion that already exists on release.
  const riderVelocity=s.footGap>0?V(0,s.footSpeed,0).applyQuaternion(rig.group.quaternion).add(s.velocity):s.velocity;
  const doll=makeDoll(T,rig,riderVelocity,spin);
  const free=s.body?null:looseBoard(rig,s.velocity,spin,doll);
  const push=free&&s.end==='bail'?separate(s.cause,doll,free,rig.group.scale.z):null;
  const flow=wash(s),wave=flow.wave;
  // Only the separated rider and board continue on ballistic paths.
  wave.kick=null;
  const start=doll.center.clone(),anchor=start.clone();
  const firstEye=camera.position.clone().sub(start),firstAim=V();
  camera.getWorldDirection(firstAim).multiplyScalar(firstEye.length()).add(firstEye);
  const firstFov=camera.fov;
  const eye=V(),aim=V(),shift=V(),separation=V();
  rig.leash.visible=false;
  const tether=new T.Line(new T.BufferGeometry().setFromPoints(Array.from({length:17},()=>V())),
    new T.LineBasicMaterial({color:0x252c2d}));
  tether.frustumCulled=false;
  tether.visible=!!free?.tetherLength;scene.add(tether);
  let cameraLift=0,cameraAt=0;
  let outside=false,age=0,wet=0,soaked=0,hit=0,depth=0,covered=0,splash=0,timer=0,under=false,contact=0;
  // The seabed, body and board share one inertial frame. Only the
  // drawing origin changes on entry into the underwater view.
  const bedOffset=V(0,0,root.z);
  const floor=(x,z)=>reef.floor(x,z-bedOffset.z);
  // Keep following a submerged, descending rider through bottom contact.
  const complete=()=>outside&&(hit?age-hit>=1.66:wet>=3.95&&doll.velocity.y>-.45||age>=5.5);
  function record(){
    if(!trace)return;
    // Save the actual first contacting body particle. A head or heel
    // can hit a ledge long before the centre of mass reaches that height.
    let strike=null;
    if(hit&&age===hit){
      const limb=doll.particles.reduce((a,b)=>a.hit>b.hit?a:b);
      const p=limb.p;
      strike={x:p.x+originX,z:p.z-bedOffset.z+originZ,y:p.y,
        floor:floor(p.x,p.z),radius:limb.radius,normal:limb.n.y};
    }
    trace.push({age,strike,push:age===0?push:undefined,position:doll.center.toArray(),velocity:doll.velocity.toArray(),
      boardFloor:free?floor(free.position.x,free.position.z):null,board:free?.position.toArray()??null,boardV:free?.v.toArray(),omega:free?.omega.toArray(),
      covered,under,depth,outside,bed:terrain.name,floorY:floor(doll.center.x,doll.center.z),
      bedX:doll.center.x+originX,bedZ:doll.center.z-bedOffset.z+originZ,impact:doll.impact,hit,peakHit:doll.peakHit,lost:doll.lost.length,
      leash:rig.float?0:free?.plug().distanceTo(doll.ankle.p)??0,orientation:free?.rotation.toArray()});
  }
  record();
  function loads(a,dt){
    const water=flow.at(a.p);
    a.wet=immersed(water.depth,a.radius);
    const buoyancy=a.wet*(1.035+(a.wingLift||0))*(1-.28*water.foam);
    a.v.y+=dt*g*(buoyancy-1);
    // Effective area per mass increases toward the extremities. Water
    // acts on wet limbs independently, creating turning moments on entry.
    drag(a.v,water.velocity,a.wet,.36+1.6*a.radius*a.radius/a.mass*25,dt);
    covered+=a.wet*a.mass;
  }
  const total=doll.particles.reduce((sum,p)=>sum+p.mass,0);
  function step(dt){
    age+=dt;
    flow.update(age,doll.center);
    free?.step(dt,flow.at,floor);
    covered=0;
    doll.step(dt,loads,floor);
    covered/=total;
    const water=flow.at(doll.center);
    depth=water.depth;outside=water.outside;
    wave.a=water.angle;
    wave.wash=s.wash*exp(-age*5);
    if(!contact&&covered>.19){contact=age;globalThis.surfAudio?.cue('splash')}
    soaked=covered>.53?soaked+dt:0;
    if(!under&&covered>.64&&doll.ribs.wet>.5&&(doll.center.y<3.5||soaked>.38))under=true;
    if(under)wet+=dt;
    if(doll.impact>.035&&!hit){hit=age;globalThis.surfAudio?.cue('impact')}
    const torso=doll.hip.p.clone().lerp(doll.ribs.p,.58);
    anchor.lerp(torso,1-exp(-dt*17));
    if(free)separation.lerp(free.position.clone().sub(torso),1-exp(-dt*5));
    record();
  }
  function advance(dt){
    timer+=dt;
    // Spend more wall time on the separation, splash and bottom strike.
    // Keep the same fixed physics steps, trajectory and impact velocities.
    // This clock starts only after the simulation commits a real fall.
    while(!complete()){
      const entry=smooth((age-.58)/.66);
      const splashTime=contact?smooth((age-contact-.16)/.48):1;
      const bottom=hit?smooth((age-hit-.16)/.41):1;
      const speed=.38+.62*Math.min(entry,splashTime,bottom);
      const frame=1/(120*speed);
      if(timer<frame)break;
      timer-=frame;
      step(1/120);
    }
  }
  function draw() {
    const narrow=clamp((1.1-camera.aspect)*1.3);
    const f=smooth(age/.87);
    doll.draw();
    rig.deckContact(smooth(age/.22));
    if(free){
      board.position.copy(free.position).applyMatrix4(inverse);
    // Conjugate by the stance reflection only on the frontside rig.
    board.quaternion.copy(rig.group.quaternion).invert().multiply(free.rotation);
    board.quaternion.x*=rig.group.scale.z;board.quaternion.y*=rig.group.scale.z;
    }
    const world=under?reef.scene:scene;
    if(rig.group.parent!==world)world.add(rig.group,tether);
    if(under)shift.copy(bedOffset);
    else if(s.open)shift.set(0,0,0);
    else shift.set(wave.travel-s.travel,0,waveSpeed()*age);
    rig.group.position.copy(root).sub(shift);
    if(tether.visible){
      const cord=tether.geometry.attributes.position,tail=free.plug(),ankle=doll.ankle.p;
    const sag=.18*max(0,(free.tetherLength??2.75)-tail.distanceTo(ankle)),p=V();
    for(let i=0;i<cord.count;i++){
      const u=i/(cord.count-1);
      p.lerpVectors(ankle,tail,u).sub(shift);
      cord.setXYZ(i,p.x,p.y-4*u*(1-u)*sag,p.z);
    }
      cord.needsUpdate=true;
    }
    const side=front===1?-1:1;
    const close=1+narrow*.45;
    if(!under){
      // Start with the exact riding camera. Move alongside the fall
      // instead of cutting to a new angle or popping to another FOV.
      const high=smooth((s.a-2.02)/.85);
      const orbit=smooth(age/(.87-.42*high));
      eye.set(side*5.15,1.15+high*4.3,3.15-7.85*high).multiplyScalar(close).lerp(firstEye,1-orbit);
      aim.copy(anchor).addScaledVector(firstAim,1-orbit);
      camera.position.copy(anchor).add(eye).sub(shift);
      camera.fov=mix(firstFov,61+narrow*11,f);
      camera.lookAt(aim.sub(shift));camera.updateProjectionMatrix();
      // Spray visibility follows the separated rider. The board
      // keeps its own waterline, shadow and independent trajectory.
      (wave.fallFocus??=V()).copy(doll.center).sub(shift);
      view.ocean(wave,(free?.position||doll.center).clone().sub(shift),side);
      if(complete())frameResult(camera,s.handedness);
      view.transmit?.(camera,rig,wave,aim.copy(doll.center).sub(shift));
      renderer.render(scene,camera);
      splash=.82*smooth((covered-.18)/.57);
    }else{
      const focus=doll.hip.p.clone().lerp(doll.ribs.p,.58).sub(shift);
      // Leave room for the buoyant board as the leash stretches.
      const off=(3.69+.39*min(separation.length(),4))*close;
      aim.copy(focus).addScaledVector(separation,.17);
      eye.set(side*off*.81,.52,off*.59);
      camera.position.copy(anchor).sub(shift).add(eye);
      // Clear intervening reef spurs as well as the ground at the eye.
      // Raise the line of sight promptly, ease back down after the ledge.
      let rise=.68;
      for(let i=2;i<=20;i++){
        const t=i/20;
        const x=mix(focus.x,camera.position.x,t),z=mix(focus.z,camera.position.z,t);
        const level=reef.floor(x,z)+.46*t;
        rise=max(rise,(level-focus.y)/t);
      }
      const dt=age-cameraAt;
      cameraAt=age;
      cameraLift=max(rise,cameraLift+(rise-cameraLift)*(1-exp(-dt*4.5)));
      camera.position.y=focus.y+cameraLift;
      camera.fov=61+narrow*13;camera.updateProjectionMatrix();
      camera.lookAt(aim);
      reef.update(wave.t,focus,camera,doll.impact,max(focus.y+.18,doll.center.y+depth));
      if(complete())frameResult(camera,s.handedness);
      renderer.render(reef.scene,camera);
      splash=.85*(1-smooth(wet/.31));
    }
    const hits=doll.lost.length;
    const consequence=hits>1?'Lost '+hits+' limbs':hits?'Lost '+(doll.lost[0].part==='leg'?'a leg':'an arm'):'';
    return {label:consequence?(impactName+' · '+consequence):under?(hit?impactName:'Underwater'):'Wipeout',splash,under,done:complete(),hit,impact:doll.impact};
  }
  function clear(){
    tether.removeFromParent();tether.material.dispose();tether.geometry.dispose();
    scene.add(rig.group);rig.group.position.copy(root);
    rig.deckContact(0);board.visible=!!free;rig.leash.visible=!!free?.tetherLength;
  }
  return {advance,draw,clear,get time(){return wave.t},get collision(){
    if(!hit)return '';
    const count=doll.lost.length;
    const loss=count>1?' · '+count+' limbs lost':count?' · '+(doll.lost[0].part==='leg'?'Leg':'Arm')+' lost':'';
    return impactName+' at '+doll.peakHit.toFixed(1)+' m/s'+loss;
  }};
}
