import {cpuPhase} from './fps-meter.js';
import {contactSpray} from './entry-splash.js';
import {breeze} from './breeze.js';
import {velocityField} from './velocity-field.js';
import {transmissionView} from './transmission.js';
import {begin,end,wasm} from './native.js';
import {makeFlock} from './flock.js';
import {sceneLight} from './daylight.js';
import {gearArt} from './gear-art.js';
import {offshore} from './offshore.js';
import {traffic} from './traffic.js';
import {adjacentRides} from './adjacent-rides.js';
import {activeBreak} from './breaks.js';
import {frameResult,ridingCamera,clearSight} from './camera.js';
import * as T from './vendor/three.module.min.js';
import {makeSea} from './sea.js';
import {smooth} from './shape.js';
import {poseRider} from './rider-pose.js';
export {poseRider} from './rider-pose.js';
import {paintCoast} from './coast.js';
import {designKey} from './design.js';
import {currentPrint} from './doug-closet.js';
import {createDoug,tropicalSite,baySuit} from './surfer.js';
import {makeSpraySystem,seabirds} from './spray.js';
import {makeReef} from './reef.js';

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
    const print=index===3?currentPrint():'hibiscus';
    const key=designKey(design)+'/'+print;
    if(cache[index]?.key!==key){
      cache[index]?.model.dispose();
      cache[index]={key,model:createDoug(T,index,tropical,design,bay,false,print)};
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
