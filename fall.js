import {cpuPhase} from './fps-meter.js';
import {boardMass,mass} from './draft.js';
import {fixedStep} from './clock.js';
import {frameResult} from './camera.js';
import {rearPoint} from './rear.js';
import * as T from './vendor/three.module.min.js';
import {prepareBail} from './bail-brace.js';
import {separate} from './bail.js';
import {makeDoll} from './ragdoll.js';
import {looseBoard} from './loose-board.js';
import {spacing} from './water-window.js';
import {wash} from './wash.js';
import {releaseGasPath} from './release-mixture.js';
import {observeAscent} from './airway-probe.js';
import {bodyWater} from './body-water.js';
import {bubbleCloud,entryAir} from './entry-air.js';
import {entrySplash} from './entry-splash.js';
import {waveSpeed,activeBreak} from './breaks.js';
import {frame} from './dynamics.js';
import {smooth} from './shape.js';
import {clamp,mix} from './math.js';

const V=(...a)=>new T.Vector3(...a);
const {exp,min,max}=Math;
export function releaseVelocity(s,orientation) {
  if(s.footDrift)return s.velocity.clone().add(s.footDrift).add(V(0,s.legRate||0,0));
  const velocity=s.footGap>0?V(0,s.footSpeed,0).applyQuaternion(orientation).add(s.velocity):s.velocity;
  // The sole drift excludes the moving leg target, even when the feet
  // are planted. The leg drive uses the inertial vertical.
  return s.foil&&s.legRate?velocity.clone().add(V(0,s.legRate,0)):velocity;
}

export function wipeout(view,s,front,trace=null,review=false) {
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
  const riderVelocity=releaseVelocity(s,rig.group.quaternion);
  // The ride carries rider and equipment as one mass. Keep it intact
  // when handing off to the submerged rider and independent board.
  const riderMass=(s.board.kg||mass)-(s.body?0:boardMass(rig));
  const doll=makeDoll(T,rig,riderVelocity,spin,riderMass);
  const free=s.body?null:looseBoard(rig,s.velocity,spin,doll);
  const options=new URLSearchParams(globalThis.location?.search);
  const shared=view.sharedReleaseMixture??options.has('releaseMixture');
  // Research view. Extend the shot of a dive without changing when
  // the rider starts swimming, slowing the clock, or changing a score.
  const watch=options.has('ascent')&&s.end==='bail'&&!s.open&&!s.foil;
  const flow=wash(s,shared),wave=flow.wave;
  const observe=trace||watch||review?observeAscent(doll,flow.at):null;
  // Only the separated rider and board continue on ballistic paths.
  wave.kick=null;
  flow.update(0,doll.center);
  const relative=riderVelocity.clone().sub(flow.at(root).velocity);
  const nose=V(1,0,0).applyQuaternion(free?.rotation??rig.group.quaternion);
  const softBalance=s.end==='balance'&&!s.open&&!s.foil&&!s.body&&!s.bodyboard&&!s.float;
  const brace=prepareBail(doll,relative,spin,s.cause?.feet??s.stand,nose,softBalance);
  // Everyone tries to protect their head. Only a deliberate bail can
  // supply an extra push against the deck.
  const push=free&&s.end==='bail'?separate(s.cause,doll,free,rig.group.scale.z,brace.effort,flow.at(doll.center)):null;
  const spray=entrySplash(scene),air=entryAir(),bubbles=bubbleCloud(reef.scene,air);
  const hydro=bodyWater(doll,(p,n,w,u,j,r)=>{
    spray.emit(p,n,w,u,j,r);
    air.emit(p,n,w,u,j,r);
  });
  const start=doll.center.clone(),anchor=start.clone();
  const firstEye=camera.position.clone().sub(start),firstAim=V();
  camera.getWorldDirection(firstAim).multiplyScalar(firstEye.length()).add(firstEye);
  const firstFov=camera.fov;
  const eye=V(),aim=V(),shift=V(),separation=V(),relativeWater=V();
  rig.leash.visible=false;
  const tether=new T.Line(new T.BufferGeometry().setFromPoints(Array.from({length:17},()=>V())),
    new T.LineBasicMaterial({color:0x252c2d}));
  tether.frustumCulled=false;
  tether.visible=!!free?.tetherLength;scene.add(tether);
  let cameraLift=0,cameraAt=0,underShot=false;
  const lensProbe=V();
  let outside=false,age=0,wet=0,soaked=0,hit=0,depth=0,covered=0,splash=0,timer=0,under=false,contact=0;
  // The seabed, body and board share one inertial frame. Only the
  // drawing origin changes on entry into the underwater view.
  const bedOffset=V(0,0,root.z);
  const floor=(x,z)=>reef.floor(x,z-bedOffset.z);

  let surfaceDeadline=0,airwayTime=0;
  const surfaceAxis=V();
  // Keep following a submerged, descending rider through bottom contact.
  const finishDue=()=>outside&&(hit?age-hit>=1.66:wet>=3.95&&doll.velocity.y>-.45||age>=5.5);
  const normalFinish=()=>{
    if(surfaceDeadline&&!hit)return outside&&airwayTime>=.20||age>=surfaceDeadline;
    return finishDue();
  };
  let extraUntil=0,exposed=0,above=false;
  const complete=()=>extraUntil&&!hit&&!brace.slammed&&!doll.lost.length?
    exposed>=1||age>=extraUntil:normalFinish();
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
    const gas=shared?flow.at(doll.center).voidFraction:undefined;
    trace.push({age,strike,riderKg:doll.mass,deckKg:free?.mass??0,airway:observe(),stroke:brace.stroke,stagger:brace.stagger,...watch&&{extraUntil,exposed,above},...shared&&{voidFraction:gas,headDepth:flow.at(doll.skull.p).depth},brace:brace.control,slammed:brace.slammed,
      entry:hydro.entry,skips:hydro.skips,spray:spray.count,airParcels:air.active.length,contact,
      hip:doll.hip.p.toArray(),skull:doll.skull.p.toArray(),
      limbs:doll.chains.map(c=>[...c.end.p.toArray(),c.end.wet]),fold:brace.fold,
      axis:brace?doll.skull.p.clone().sub(doll.hip.p).normalize().toArray():undefined,
      reach:brace?doll.chains.map(c=>c.end.p.distanceTo(c.root.p)):undefined,
      push:age===0?push:undefined,position:doll.center.toArray(),velocity:doll.velocity.toArray(),
      ...free?.tetherLength&&{leashLoad:{length:free.leashLength,rest:free.tetherLength,newtons:free.tension}},
      boardFloor:free?floor(free.position.x,free.position.z):null,board:free?.position.toArray()??null,boardV:free?.v.toArray(),omega:free?.omega.toArray(),
      covered,under,depth,outside,bed:terrain.name,floorY:floor(doll.center.x,doll.center.z),
      bedX:doll.center.x+originX,bedZ:doll.center.z-bedOffset.z+originZ,impact:doll.impact,hit,peakHit:doll.peakHit,lost:doll.lost.length,
      leash:rig.float?0:free?.plug().distanceTo(doll.ankle.p)??0,orientation:free?.rotation.toArray()});
  }
  record();
  function loads(a,dt){hydro.load(a,flow.at(a.p),dt)}
  function step(dt,steer,cpu){
    age+=dt;
    flow.update(age,doll.center);
    const previous=cpu?.enter(cpuPhase.spray);
    spray.advance(dt);
    air.step(dt,flow.at,floor);
    cpu?.enter(previous);
    free?.step(dt,flow.at,floor);
    const local=flow.at(doll.center);
    const eligible=softBalance?brace.guard:
      s.end==='bail'&&hydro.entry?.kind==='dive'&&!s.open&&!s.foil?1:0;
    const quiet=eligible&&local.outside&&!hit&&!doll.lost.length&&!brace.slammed&&
      hydro.entry&&age>hydro.entry.age+1.15;
    const pace=quiet?relativeWater.subVectors(doll.velocity,local.velocity).length():0;
    const available=quiet?eligible*smooth((.45-local.foam)/.30):0;
    const effort=available*smooth((1.8-pace)/1.15);
    // Once a deliberate entry slows, scull against the local water.
    // The hands and joint reactions supply the effort. No lift or
    // torque acts directly on the centre of mass.
    const scull=s.end==='bail'?available*smooth((covered-.20)/.45)*smooth((2.5-pace)/1.8):0;
    // wash.at returns a shared sample. Read this probe first without
    // replacing the actual center sample used by the existing brace.
    const surface=effort?effort*smooth((.27-flow.at(doll.ribs.p).depth)/.24):0;
    if(effort)flow.at(doll.center);
    brace.brace(dt,local.velocity,local,steer,surface,scull);
    hydro.prepare(s.end==='bail'?brace.control:0);
    doll.step(dt,loads,floor);
    hydro.finish(dt);
    covered=hydro.wet;
    const water=flow.at(doll.center);
    depth=water.depth;outside=water.outside;
    wave.a=water.angle;
    wave.wash=s.wash*exp(-age*5);
    if(!contact&&covered>.19){contact=age;if(!review)globalThis.surfAudio?.cue('splash')}
    soaked=covered>.53?soaked+dt:0;
    // Hold the surface camera through the initial spray and shallow skips.
    if(!under&&covered>.64&&doll.ribs.wet>.5&&soaked>(doll.center.y<3.5?.16:.38))under=true;
    if(under&&covered<.12&&doll.ribs.wet===0){under=false;wet=0}
    if(under){
      wet+=dt;
      // Switch topology out of sight. Once the camera returns above
      // water, the rear triangles follow the fixed release-contact cuts.
      if(!s.open)wave.rearSpacing=spacing;
    }
    if(doll.impact>.035&&!hit){hit=age;if(!review)globalThis.surfAudio?.cue('impact')}
    if(eligible&&outside&&!hit&&!brace.slammed&&!doll.lost.length&&(surfaceDeadline||finishDue())){
      const skullDepth=flow.at(doll.skull.p).depth;
      const up=surfaceAxis.subVectors(doll.skull.p,doll.hip.p).normalize().y;
      const waterborne=covered>.20&&up>-.20;
      // A short handoff only if recovery is already near the surface
      // when the usual shot would end. Deep and inverted paths use the
      // existing deadline rather than waiting for a complete ascent.
      if(!surfaceDeadline&&waterborne&&skullDepth>-.05&&skullDepth<.24)
        surfaceDeadline=age+.58;
      if(surfaceDeadline)airwayTime=waterborne&&skullDepth<-.04?airwayTime+dt:0;
    }
    if(watch&&eligible&&!hit&&!brace.slammed&&!doll.lost.length){
      const face=observe();
      // This measures the duration of a clear view of both markers.
      // No inference about actual breathing or recovery follows.
      const clear=age>hydro.entry.age+1.15&&covered>.20&&outside&&face.openOutside&&face.openDepth<-.02;
      exposed=clear?exposed+dt:0;
      if(!extraUntil&&normalFinish())extraUntil=age+7;
      // Return above the water only for a sustained emergence. Do
      // not reset the body's immersion timer to change the shot.
      if(above&&face.openDepth>.25)above=false;
      if(extraUntil&&exposed>=.24)above=true;
    }
    const torso=doll.hip.p.clone().lerp(doll.ribs.p,.58);
    anchor.lerp(torso,1-exp(-dt*17));
    if(free)separation.lerp(free.position.clone().sub(torso),1-exp(-dt*5));
    record();
  }
  function advance(dt,steer=0,onStep=null,beat=null,cpu){
    timer+=dt;
    while(!complete()){
      const cost=beat?fixedStep/beat.rate:fixedStep;
      if(timer+1e-10<cost)break;
      timer-=cost;
      step(fixedStep,steer,cpu);
      // Cue only after actual entry. A surface skim, the airborne
      // portion and the separate extended-ascent study stay live.
      beat?.observe(age,wet,hit,doll.velocity.y,
        contact>0&&under&&!above&&outside&&depth>0&&covered>.53&&!watch);
      onStep?.(steer);
    }
  }
  function draw(orbitCamera=null,cpu) {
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
    tether.visible=!!free?.tetherLength;
    rig.leash.visible=false;
    const below=under&&!above;
    const world=below?reef.scene:scene;
    if(rig.group.parent!==world)world.add(rig.group,tether);
    if(below)shift.copy(bedOffset);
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
    if(!below){
      underShot=false;
      // Start with the exact riding camera. Move alongside the fall
      // instead of cutting to a new angle or popping to another FOV.
      const high=smooth((s.a-2.02)/.85);
      const orbit=smooth(age/(.87-.42*high));
      eye.set(side*5.15,1.15+high*4.3,3.15-7.85*high).multiplyScalar(close).lerp(firstEye,1-orbit);
      aim.copy(anchor).addScaledVector(firstAim,1-orbit);
      if(above){
        eye.set(side*2.9,1.06,1.8).multiplyScalar(close);
        aim.lerp(doll.skull.p,.78);
      }
      camera.position.copy(anchor).add(eye).sub(shift);
      camera.fov=mix(firstFov,61+narrow*11,f);
      camera.lookAt(aim.sub(shift));camera.updateProjectionMatrix();
      // Spray visibility follows the separated rider. The board
      // keeps its own waterline, shadow and independent trajectory.
      (wave.fallFocus??=V()).copy(doll.center).sub(shift);
      view.ocean(wave,(free?.position||doll.center).clone().sub(shift),null,cpu);
      if(complete()&&!review)frameResult(camera,s.handedness);
      if(orbitCamera)orbitCamera(camera,aim.copy(doll.center).sub(shift),s.handedness);
      cpu?.enter(cpuPhase.water);
      view.transmit?.(camera,rig,wave,aim.copy(doll.center).sub(shift));
      cpu?.enter(cpuPhase.spray);
      spray.draw(shift);
      cpu?.enter(cpuPhase.other);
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
      let minimum=-Infinity;
      for(let i=2;i<=20;i++){
        const t=i/20;
        const x=mix(focus.x,camera.position.x,t),z=mix(focus.z,camera.position.z,t);
        const level=reef.floor(x,z)+.46*t;
        minimum=max(minimum,(level-focus.y)/t);
      }
      const dt=age-cameraAt;
      cameraAt=age;
      // Looking underwater from an eye in air produces streaks along
      // the pseudo-horizon. Lower the camera into the same water as the
      // rider, leaving the existing line-of-sight clearance over rock.
      const nominal=max(minimum,.68);
      let limit=nominal;
      for(let i=0;i<4&&limit>minimum;i++){
        lensProbe.copy(camera.position).add(shift);
        lensProbe.y=focus.y+limit;
        const w=flow.at(lensProbe);
        if(w.depth>=.35)break;
        limit=max(minimum,limit-(.35-w.depth)/max(.5,w.normal.y));
      }
      const desired=limit;
      cameraLift=underShot?
        max(minimum,min(limit,cameraLift+(desired-cameraLift)*(1-exp(-dt*4.5)))):desired;
      underShot=true;
      camera.position.y=focus.y+cameraLift;
      camera.fov=61+narrow*13;camera.updateProjectionMatrix();
      camera.lookAt(aim);
      cpu?.enter(cpuPhase.water);
      reef.update(wave.t,focus,doll.impact,max(focus.y+.18,doll.center.y+depth));
      cpu?.enter(cpuPhase.other);
      if(complete()&&!review)frameResult(camera,s.handedness);
      if(orbitCamera)orbitCamera(camera,focus,s.handedness);
      cpu?.enter(cpuPhase.water);
      reef.lightPath(flow,focus,bedOffset.z,wave);
      cpu?.enter(cpuPhase.other);
      reef.updateFish(site.id,age,camera,focus,bedOffset.z,flow.at,wave);
      if(trace?.length&&shared){
        // Integrated gas over the actual visible sightline. The air
        // fraction is a loading proxy, not an extinction coefficient.
        const lens=camera.position.clone().add(shift),end=focus.clone().add(shift);
        trace[trace.length-1].gasPath=releaseGasPath(lens,end,flow.at,lensProbe);
      }
      cpu?.enter(cpuPhase.spray);
      bubbles.draw(shift);
      cpu?.enter(cpuPhase.other);
      renderer.render(reef.scene,camera);
      splash=.22*(1-smooth(wet/.19));
    }
    const hits=doll.lost.length;
    const consequence=hits>1?'Lost '+hits+' limbs':hits?'Lost '+(doll.lost[0].part==='leg'?'a leg':'an arm'):'';
    return {label:consequence?(impactName+' · '+consequence):above?'At the surface':under?(hit?impactName:'Underwater'):'Wipeout',splash,under,done:complete(),hit,impact:doll.impact};
  }
  function clear(){
    spray.clear();bubbles.clear();
    tether.removeFromParent();tether.material.dispose();tether.geometry.dispose();
    scene.add(rig.group);rig.group.position.copy(root);
    rig.deckContact(0);board.visible=!!free;rig.leash.visible=!!free?.tetherLength;
  }
  function suspend(){
    tether.visible=false;spray.hide();bubbles.hide();
    scene.add(rig.group);
    rig.group.position.copy(root);
    rig.deckContact(0);board.visible=!!free;rig.leash.visible=!!free?.tetherLength;
  }
  function releaseReading(){
    return {depth:observe().openDepth,newtons:free?.tetherLength?free.tension:null};
  }
  return {advance,draw,clear,suspend,releaseReading,get speed(){return doll.velocity.length()},get time(){return wave.t},get collision(){
    const items=[],e=hydro.entry;
    if(e){
      const name={submerged:'Already in the water',wash:'Caught by the wash',dive:'Headfirst dive',pike:'Pike entry',flat:'Flat entry',feet:'Feet first',side:'Oblique entry'}[e.kind];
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
