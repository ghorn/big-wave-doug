import {fixedStep} from './clock.js';
import {frameResult} from './camera.js';
import {rearPoint} from './rear.js';
import * as T from './vendor/three.module.min.js';
import {prepareBail} from './bail-brace.js';
import {separate} from './bail.js';
import {makeDoll} from './ragdoll.js';
import {looseBoard} from './loose-board.js';
import {wash} from './wash.js';
import {bodyWater} from './body-water.js';
import {entrySplash} from './entry-splash.js';
import {waveSpeed,activeBreak} from './breaks.js';
import {frame} from './dynamics.js';
import {smooth} from './shape.js';
import {clamp,mix} from './math.js';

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
  const flow=wash(s),wave=flow.wave;
  // Only the separated rider and board continue on ballistic paths.
  wave.kick=null;
  flow.update(0,doll.center);
  const relative=riderVelocity.clone().sub(flow.at(root).velocity);
  const nose=V(1,0,0).applyQuaternion(free?.rotation??rig.group.quaternion);
  const brace=prepareBail(doll,relative,spin,s.cause?.feet??s.stand,nose);
  // Everyone tries to protect their head. Only a deliberate bail can
  // supply an extra push against the deck.
  const push=free&&s.end==='bail'?separate(s.cause,doll,free,rig.group.scale.z,brace.effort):null;
  const spray=entrySplash(scene),hydro=bodyWater(doll,spray.emit);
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
    trace.push({age,strike,brace:brace.control,slammed:brace.slammed,
      entry:hydro.entry,skips:hydro.skips,spray:spray.count,contact,
      axis:brace?doll.skull.p.clone().sub(doll.hip.p).normalize().toArray():undefined,
      reach:brace?doll.chains.map(c=>c.end.p.distanceTo(c.root.p)):undefined,
      push:age===0?push:undefined,position:doll.center.toArray(),velocity:doll.velocity.toArray(),
      boardFloor:free?floor(free.position.x,free.position.z):null,board:free?.position.toArray()??null,boardV:free?.v.toArray(),omega:free?.omega.toArray(),
      covered,under,depth,outside,bed:terrain.name,floorY:floor(doll.center.x,doll.center.z),
      bedX:doll.center.x+originX,bedZ:doll.center.z-bedOffset.z+originZ,impact:doll.impact,hit,peakHit:doll.peakHit,lost:doll.lost.length,
      leash:rig.float?0:free?.plug().distanceTo(doll.ankle.p)??0,orientation:free?.rotation.toArray()});
  }
  record();
  function loads(a,dt){hydro.load(a,flow.at(a.p),dt)}
  function step(dt){
    age+=dt;
    flow.update(age,doll.center);
    spray.advance(dt);
    free?.step(dt,flow.at,floor);
    brace.brace(dt,flow.at(doll.center).velocity);
    hydro.prepare();
    doll.step(dt,loads,floor);
    hydro.finish(dt);
    covered=hydro.wet;
    const water=flow.at(doll.center);
    depth=water.depth;outside=water.outside;
    wave.a=water.angle;
    wave.wash=s.wash*exp(-age*5);
    if(!contact&&covered>.19){contact=age;globalThis.surfAudio?.cue('splash')}
    soaked=covered>.53?soaked+dt:0;
    // Hold the surface camera through the initial spray and shallow skips.
    if(!under&&covered>.64&&doll.ribs.wet>.5&&soaked>(doll.center.y<3.5?.16:.38))under=true;
    if(under&&covered<.12&&doll.ribs.wet===0){under=false;wet=0}
    if(under)wet+=dt;
    if(doll.impact>.035&&!hit){hit=age;globalThis.surfAudio?.cue('impact')}
    const torso=doll.hip.p.clone().lerp(doll.ribs.p,.58);
    anchor.lerp(torso,1-exp(-dt*17));
    if(free)separation.lerp(free.position.clone().sub(torso),1-exp(-dt*5));
    record();
  }
  function advance(dt){
    timer+=dt;
    while(timer+1e-10>=fixedStep&&!complete()){
      timer-=fixedStep;
      step(fixedStep);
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
      view.ocean(wave,(free?.position||doll.center).clone().sub(shift));
      if(complete())frameResult(camera,s.handedness);
      view.transmit?.(camera,rig,wave,aim.copy(doll.center).sub(shift));
      spray.draw(shift);
      renderer.render(scene,camera);
      splash=.15*smooth((covered-.18)/.57);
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
      reef.update(wave.t,focus,doll.impact,max(focus.y+.18,doll.center.y+depth));
      if(complete())frameResult(camera,s.handedness);
      renderer.render(reef.scene,camera);
      splash=.22*(1-smooth(wet/.19));
    }
    const hits=doll.lost.length;
    const consequence=hits>1?'Lost '+hits+' limbs':hits?'Lost '+(doll.lost[0].part==='leg'?'a leg':'an arm'):'';
    return {label:consequence?(impactName+' · '+consequence):under?(hit?impactName:'Underwater'):'Wipeout',splash,under,done:complete(),hit,impact:doll.impact};
  }
  function clear(){
    spray.clear();
    tether.removeFromParent();tether.material.dispose();tether.geometry.dispose();
    scene.add(rig.group);rig.group.position.copy(root);
    rig.deckContact(0);board.visible=!!free;rig.leash.visible=!!free?.tetherLength;
  }
  return {advance,draw,clear,get time(){return wave.t},get collision(){
    const items=[],e=hydro.entry;
    if(e){
      const name={submerged:'Already in the water',wash:'Caught by the wash',dive:'Headfirst dive',flat:'Flat entry',feet:'Feet first',side:'Oblique entry'}[e.kind];
      items.push(name);
    }
    if(hydro.skips)items.push(hydro.skips+(hydro.skips===1?' skip':' skips'));
    if(brace.slammed)items.push('Lost form');
    if(!hit)return items.join(' · ');
    const count=doll.lost.length;
    const loss=count>1?' · '+count+' limbs lost':count?' · '+(doll.lost[0].part==='leg'?'Leg':'Arm')+' lost':'';
    items.push(impactName+' at '+doll.peakHit.toFixed(1)+' m/s'+loss);
    return items.join(' · ');
  }};
}
