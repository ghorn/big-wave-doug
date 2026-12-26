import {cpuPhase} from './fps-meter.js';
import {contactSpray} from './entry-splash.js';
import {bankAngle} from './contact.js';
import {breeze} from './breeze.js';
import {velocityField} from './velocity-field.js';
import {transmissionView} from './transmission.js';
import {drinkPose} from './refreshment.js';
import {begin,end,wasm} from './native.js';
import {makeFlock} from './flock.js';
import {sceneLight} from './daylight.js';
import {gearArt} from './gear-art.js';
import {offshore} from './offshore.js';
import {seaSample} from './conditions.js';
import {traffic} from './traffic.js';
import {adjacentRides} from './adjacent-rides.js';
import {rearPoint} from './rear.js';
import {activeBreak,waveSpeed} from './breaks.js';
import {frameResult,ridingCamera,clearSight} from './camera.js';
import * as T from './vendor/three.module.min.js';
import {makeSea,surface} from './sea.js';
import {profile,slopeAt,section,smooth} from './shape.js';
import {clamp,mix} from './math.js';
import {paintCoast} from './coast.js';
import {deckAxis} from './balance.js';
import {frame} from './dynamics.js';
import {designKey} from './design.js';
import {createDoug,tropicalSite,baySuit} from './surfer.js';
import {makeSpraySystem,seabirds} from './spray.js';
import {makeReef} from './reef.js';

export function poseRider(s,doug,stance){
  const face=s.kick||s;
  const r=section(0,face,false,s.keel!=null),slope=slopeAt(face.a,r);
  const base=(x,a)=>s.keel==null ? surface(x,a,face) : profile(a,section(x,face,false,true),face,new T.Vector3(),true);
  const p=base(0,face.a);
  // Sample fore and aft contacts along the current board heading, so
  // a turn on a steep face pitches and banks the deck along the slope.
  const contact=(s.board.length||2.52)*.345;
  const radius=Math.max(3,slope.radius);
  const dx=contact*Math.cos(face.turn),da=contact*Math.sin(face.turn)/radius;
  const ahead=base(dx,face.a+da),tail=base(-dx,face.a-da);
  const f=ahead.clone().sub(tail).normalize();
  // Build the deck frame directly. A yaw / pitch decomposition becomes
  // singular if the nose points straight up or down on a vertical face.
  const normal=new T.Vector3(0,slope.cosine,slope.sine);
  // At the crest the front and back of the art mesh meet in a sharp fold.
  // Use the solver's rounded tangent there so crossing it cannot flip us.
  const rim=smooth((face.a-2.25)/.6);
  if(rim){
    const m=frame({x:face.travel,a:face.a,t:face.elapsed-(face.lead||0),vx:s.vx,va:s.va});
    f.lerp(m.line.multiplyScalar(Math.cos(face.turn)).addScaledVector(m.up,Math.sin(face.turn)),rim).normalize();
    normal.lerp(m.n,rim).normalize();
  }
  if(s.kick&&!s.backside){
    // Draw the free trajectory in the wave's moving frame, independent
    // of subsequent curl. The rider leveling the deck is animated.
    const dt=s.elapsed-face.elapsed,level=smooth(dt/(.75*face.rise));
    const now=section(0,s,false,true);
    p.set(0,s.position.y,s.position.z-waveSpeed()*(s.elapsed-(s.lead||0))+now.rz+now.shift);
    normal.lerp(new T.Vector3(0,1,0),level).normalize();
    f.lerp(new T.Vector3(Math.cos(s.turn),0,-Math.sin(s.turn)),level).normalize();
  }
  if(s.backside){
    const m=frame({x:s.travel,a:s.a,t:s.elapsed-(s.lead||0),vx:s.vx,va:s.va},rearPoint);
    const sheet=section(0,s,false,true);
    const z=s.position.z-waveSpeed()*(s.elapsed-(s.lead||0))+sheet.rz+sheet.shift;
    // Blend the art mesh's small shoreline offset while still airborne.
    // Change of contact coordinates at the apex must not move the rider.
    p.set(0,s.position.y,z);
    const level=s.launch?smooth((s.elapsed-s.backAt)/.42):1;
    normal.set(0,1,0).lerp(m.n,level).normalize();
    f.set(Math.cos(s.turn),0,-Math.sin(s.turn)).lerp(
      m.line.multiplyScalar(Math.cos(s.turn)).addScaledVector(m.up,Math.sin(s.turn)),level).normalize();
  }
  if(s.open){
    const {dx,dz}=seaSample(s.position.x,s.position.z,s.elapsed,s.weather);
    normal.set(-dx,1,-dz).normalize();
    const up=new T.Vector3(0,-dz,-1).normalize(),line=up.clone().cross(normal);
    f.copy(line).multiplyScalar(Math.cos(s.turn)).addScaledVector(up,Math.sin(s.turn));
    p.set(0,s.position.y,0);
  }
  const group=doug.group;
  // A right puts the wave at Doug's back. Counter-reflect his stance
  // in wave coordinates so his right foot still leads on screen.
  group.scale.z=-s.handedness;
  // Locate the keel on the wave normal. Roll about this contact, then
  // place the deck and rider together above it in board coordinates.
  group.position.copy(p);
  if(!s.open&&!s.kick&&!s.backside)group.position.addScaledVector(normal,s.keel??(s.gap-(s.sink||0)));
  // The top of the render mesh sharpens the carrier. As a rising
  // line leaves it, blend to the actual heave trajectory to avoid
  // towing the rider through the lip with the moving art mesh.
  if(!s.open&&!s.backside&&!s.kick&&s.position){
    // In free flight the chart can be metres away sideways as well as
    // vertically. Stay with the physical keel through descent and rejoin
    // the local ripple surface only as the gap closes.
    const air=smooth((s.gap-.04)/.5);
    const ascent=s.stage==='ride'&&(s.caughtAt||s.wing||s.tow)?smooth((s.a-1.48)/.55)*smooth(s.velocity.y/2):0;
    const release=s.pastEdge>0?1:Math.max(air,ascent);
    group.position.x=(s.position.x-s.travel)*air;
    group.position.y=mix(group.position.y,s.position.y,release);
    group.position.z=mix(group.position.z,s.position.z-waveSpeed()*(s.elapsed-(s.lead||0))+r.rz+r.shift,release);
  }
  const side=new T.Vector3().crossVectors(f,normal).normalize();
  normal.crossVectors(side,f);
  const pitch=Math.asin(clamp(f.y,-1,1));
  const bank=-Math.asin(clamp(side.y,-1,1));
  // Keep some rail clear of the slope. The weighted edge tips the deck
  // even during a skid, while the rider's mass follows the actual load.
  const roll=bank-bankAngle(s,bank);
  group.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(f,normal,side));
  group.rotateX(roll-bank);
  if(s.foil&&s.foilWet)group.rotateZ(s.foilPitch||0);
  if(!s.body)group.translateY(s.foil?.07:(doug.rig?.hull.keel??.043));
  const balance=s.stand&&s.balance&&!s.kick?deckAxis(group,s.balance):null;
  const trim=s.trim||0;
  const brace=s.stand*Math.max(1-(s.stability??1),s.kneeBend||0);
  // Compress into a held push, then extend just before the deck
  // separates. This is pose only, with no change in trim or trajectory.
  const held=s.bailHold||0;
  const preload=smooth((held-.22)/.48)*(.32-.58*smooth((held-.72)/.28));
  const separation=s.footGap||0;
  const reach=smooth(separation/.16)*s.stand;
  const flex=Math.min(.42,(s.replant||0)/.305)*s.stand;
  // Foil trim shifts pressure fore/aft. Vertical travel comes from the
  // same leg stroke that loads the board, including with the wing flagged.
  const legExtension=s.stand?(s.foil?s.legExtension:(s.surfHip||0)*s.stand):0;
  doug.update({t:s.t+(s.waveOffset||0),lean:s.lean,balance,airTuck:s.airTuck,brace:Math.max(brace,reach),trim,stance,legExtension,
    ...(s.tractionLimit!==undefined&&{footX:s.soleFore,footZ:s.soleLeft*s.handedness}),
    armSweep:(s.armSweep||0)*s.handedness*s.stand,
    twist:(s.airTwist||0)*s.handedness*s.stand,separation,crouch:.54+preload+flex-.19*reach-.09*(s.foil?0:trim)+.18*Math.abs(Math.asin(Math.sin(s.turn))),
    roll,pitch,stand:s.stand,grab:s.grab,sip:s.sip,glass:s.float?drinkPose(s,group):null,brake:s.brake,effort:s.effort,stroke:s.stroke,riding:s.stage==='preview'||(s.body?s.gliding:!!s.caughtAt),turnInput:s.edge||s.hand||0});
  return p;
}

export function display(canvas) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  const camera=new T.PerspectiveCamera(65,1,.055,1000);
  function resize(){
    camera.aspect=innerWidth/innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.8,Math.sqrt(2700000/(innerWidth*innerHeight))));
    renderer.setSize(innerWidth,innerHeight);
    camera.updateProjectionMatrix();
  }
  resize();
  const scene=new T.Scene();
  const land=document.createElement('canvas');
  land.width=4096;land.height=768;
  paintCoast(land.getContext('2d'));
  const surfGroup=new T.Group(),bayGroup=new T.Group();
  scene.add(surfGroup,bayGroup);
  let bay;
  const sea=makeSea(surfGroup,land,renderer);
  function fieldLayer(kind){
    let layer,enabled=false,options;
    return {
      show(active,settings){
        enabled=!!active;
        options=settings;
        if(!enabled)layer?.hide();
      },
      draw(s,p){
        if(!enabled)return;
        if(s.stage==='preview'){layer?.hide();return}
        const start=begin();
        (layer??=velocityField(scene,sea.mesh,kind)).update(s,camera,p,options);
        end(kind+'.velocity',start);
      }
    };
  }
  const waterField=fieldLayer('water'),windField=fieldLayer('wind'),currentField=fieldLayer('current');
  function updateFlow(s,p){
    waterField.draw(s,p);
    windField.draw(s,p);
    currentField.draw(s,p);
  }
  const visitors=new T.Group();
  surfGroup.add(visitors);
  const lineup=traffic(visitors,sea.mesh);
  const adjacent=adjacentRides(visitors,new URLSearchParams(location.search).get('lineupRides'),sea.waterAt,()=>canvas.height);
  const impactSpray=contactSpray(surfGroup);
  const spray=makeSpraySystem(surfGroup,sea.uniforms),birds=seabirds(surfGroup);
  const gear=gearArt(scene,sea.mesh),windTracers=breeze(scene);
  const riders=[[],[],[]];
  let doug;
  function select(index,design=null){
    if(doug)scene.remove(doug.group);
    const site=activeBreak(),tropical=tropicalSite(site),bay=baySuit(site),cache=riders[bay?2:+tropical];
    const key=designKey(design);
    if(cache[index]?.key!==key){
      cache[index]?.model.dispose();
      cache[index]={key,model:createDoug(T,index,tropical,design,bay)};
    }
    doug=cache[index].model;
    scene.add(doug.group);
  }
  select(3);
  const light=sceneLight(scene),flock=makeFlock(bayGroup);
  const reef=makeReef(T);
  function ocean(s,p,hull=null,cpu) {
    cpu?.enter(cpuPhase.spray);
    impactSpray(hull||s.body&&!s.end?s:null);
    cpu?.enter(cpuPhase.other);
    light(s);
    // Once the board separates during a wipeout it has no shared draft.
    const {submerged}=doug.rig, depth=s.sink||0;
    submerged.visible=!s.body&&depth>0&&!!hull;
    submerged.material.uniforms.draft.value=depth;
    visitors.visible=!s.watch;
    windTracers(s,p,hull);
    bayGroup.visible=s.open;surfGroup.visible=!s.open;
    if(s.open){
      cpu?.enter(cpuPhase.water);
      bay??=offshore(bayGroup);
      const start=begin();
      bay.update(s,p);
      end('water.open',start);
      cpu?.enter(cpuPhase.other);
      flock.update(s);
      if(!hull&&!s.watch){gear.hide(s);updateFlow(s,p)}
      return;
    }
    cpu?.enter(cpuPhase.water);
    const waves=begin();
    sea.update(s,p,s.body?null:hull);
    end('water.break',waves);
    cpu?.enter(cpuPhase.spray);
    const sprayStart=begin();
    spray.update(s,canvas.height,canvas.width);
    end('spray.update',sprayStart);
    cpu?.enter(cpuPhase.other);
    birds(s);
    if(!hull&&!s.watch){gear.hide(s);lineup(s,p,camera,canvas.height);adjacent?.(s,p,camera);updateFlow(s,p)}
  }
  // No synthetic release, rider proxy, line-up, or rider-clearance
  // camera. Keep the ordinary water, lighting and depth passes.
  const absent=new T.Vector3(0,-2000,0),origin=new T.Vector3();
  function observe(s,aim,cpu){
    orient(s);
    doug.group.visible=false;
    gear.hide(null);
    aim();
    camera.updateMatrixWorld();
    ocean(s,s.open?origin:absent,null,cpu);
    if(!s.open)sea.prepareDepth(camera);
    cpu?.enter(cpuPhase.submit);
    renderer.render(scene,camera);
  }
  const transmit=transmissionView(renderer,scene,sea);
  const deck=new T.Vector3();
  const clear=clearSight(camera,wasm.sea_boom);
  const follow=ridingCamera(camera,sea.waterAt);
  function orient(s){
    // Convert the wave-local view to shore coordinates once. This
    // also covers spray, the loose board and the underwater camera.
    const direction=s.handedness<0?'scaleX(-1)':'';
    if(canvas.style.transform!==direction)canvas.style.transform=direction;
  }
  function draw(s,mode,dt,title=null,cpu) {
    orient(s);
    doug.group.visible=true;
    if(doug.group.parent!==scene)scene.add(doug.group);
    if(!s.open){
      cpu?.enter(cpuPhase.water);
      sea.prepare(s);
      cpu?.enter(cpuPhase.other);
    }
    const stance=gear.prepare(s);
    const p=poseRider(s,doug,stance);
    ocean(s,p,doug.rig.hull,cpu);
    gear.update(s,doug,stance);
    if(title)title.frame(camera,s,mode,dt,doug,stance?.side);
    else{
      if(camera.view?.enabled)camera.clearViewOffset();
      // For an ordinary heave bounce the wave contact can be several
      // metres behind the deck even though no kick-out was triggered.
      const airborne=!s.open&&!s.foil&&!s.kick&&!s.backside&&s.gap>.04;
      const tracking=airborne?deck.copy(p).lerp(doug.group.position,smooth((s.gap-.04)/.5)):p;
      follow(s,mode,dt,tracking,stance?.side);
      clear(s,mode,dt,doug.rig.chest);
      if(s.end==='rest'||s.end==='late')frameResult(camera,s.handedness);
    }
    if(!s.open)lineup(s,p,camera,canvas.height);
    adjacent?.(s,p,camera);
    updateFlow(s,p);
    cpu?.enter(cpuPhase.water);
    transmit(camera,doug.rig,s);
    cpu?.enter(cpuPhase.other);
    const submit=begin();
    renderer.render(scene,camera);
    end('three.submit',submit);
  }
  return {draw,observe,resize,setFlowVisible:waterField.show,setWindVisible:windField.show,setCurrentVisible:currentField.show,transmit,scene,reef,camera,get doug(){return doug},renderer,ocean,select};
}
