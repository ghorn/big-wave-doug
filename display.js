import {bankAngle} from './contact.js';
import {breeze} from './breeze.js';
import {velocityField} from './velocity-field.js';
import {transmissionView} from './transmission.js';
import {drinkPose} from './refreshment.js';
import {begin,end} from './native.js';
import {makeFlock} from './flock.js';
import {sceneLight} from './daylight.js';
import {gearArt} from './gear-art.js';
import {offshore} from './offshore.js';
import {seaSample} from './conditions.js';
import {traffic} from './traffic.js';
import {rearPoint} from './rear.js';
import {activeBreak,waveSpeed} from './breaks.js';
import {frameResult,ridingCamera} from './camera.js';
import * as T from './vendor/three.module.min.js';
import {makeSea,surface} from './sea.js';
import {profile,slopeAt,section,smooth} from './shape.js';
import {clamp,mix} from './math.js';
import {paintCoast} from './coast.js';
import {deckAxis} from './balance.js';
import {frame} from './dynamics.js';
import {createDoug,tropicalSite} from './surfer.js';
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
    const release=s.pastEdge>0?1:s.stage==='ride'&&(s.caughtAt||s.wing||s.tow)?smooth((s.a-1.48)/.55)*smooth(s.velocity.y/2):0;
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
  const legExtension=s.foil&&s.stand?s.legExtension:0;
  doug.update({t:s.t,lean:s.lean,balance,brace:Math.max(brace,reach),trim,stance,legExtension,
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
  const sea=makeSea(surfGroup,land);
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
  const lineup=traffic(surfGroup,sea.mesh);
  const spray=makeSpraySystem(surfGroup,sea.uniforms),birds=seabirds(surfGroup);
  const gear=gearArt(scene,sea.mesh),windTracers=breeze(scene);
  const riders=[[],[]];
  let doug;
  function select(index){
    if(doug)scene.remove(doug.group);
    const tropical=tropicalSite(activeBreak());
    doug=(riders[+tropical][index]??=createDoug(T,index,tropical));
    scene.add(doug.group);
  }
  select(3);
  const light=sceneLight(scene),flock=makeFlock(bayGroup);
  const reef=makeReef(T);
  function ocean(s,p,hull=null) {
    light(s);
    // Once the board separates during a wipeout it has no shared draft.
    const {submerged}=doug.rig, depth=s.sink||0;
    submerged.visible=!s.body&&depth>0&&!!hull;
    submerged.material.uniforms.draft.value=depth;
    if(!hull)gear.hide(s);
    windTracers(s,p,hull);
    bayGroup.visible=s.open;surfGroup.visible=!s.open;
    if(s.open){
      bay??=offshore(bayGroup);
      const start=begin();
      bay.update(s,p);
      end('water.open',start);
      flock.update(s);
      if(!hull)updateFlow(s,p);
      return;
    }
    const waves=begin();
    sea.update(s,p,s.body?null:hull);
    end('water.break',waves);
    const sprayStart=begin();
    spray.update(s,canvas.height);
    end('spray.update',sprayStart);
    birds(s);
    if(!hull){lineup(s,p,camera,canvas.height);updateFlow(s,p)}
  }
  const transmit=transmissionView(renderer,scene,sea);
  const follow=ridingCamera(camera,sea.waterAt);
  function draw(s,mode,dt,title=null) {
    // Convert the wave-local view to shore coordinates once. This
    // also covers spray, the loose board and the underwater camera.
    const direction=s.handedness<0?'scaleX(-1)':'';
    if(canvas.style.transform!==direction)canvas.style.transform=direction;
    if(doug.group.parent!==scene)scene.add(doug.group);
    if(!s.open)sea.prepare(s);
    const stance=gear.prepare(s);
    const p=poseRider(s,doug,stance);
    ocean(s,p,doug.rig.hull);
    gear.update(s,doug,stance);
    if(title)title.frame(camera,s,mode,dt,doug,stance?.side);
    else{
      if(camera.view?.enabled)camera.clearViewOffset();
      follow(s,mode,dt,p,stance?.side);
      if(s.end==='rest'||s.end==='late')frameResult(camera,s.handedness);
    }
    if(!s.open)lineup(s,p,camera,canvas.height);
    updateFlow(s,p);
    transmit(camera,doug.rig,s);
    const submit=begin();
    renderer.render(scene,camera);
    end('three.submit',submit);
  }
  return {draw,resize,setFlowVisible:waterField.show,setWindVisible:windField.show,setCurrentVisible:currentField.show,transmit,scene,reef,camera,get doug(){return doug},renderer,ocean,select};
}
