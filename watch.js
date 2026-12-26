// No board trajectory or pilot. Time drives the same breaking surface and
// pressure history used by a ride. All camera bookkeeping is shore-fixed.
import {Vector3} from './vendor/three.module.min.js';
import {activeBreak, waveSpeed} from './breaks.js';
import {getSetup, prepareBed, primarySwell} from './conditions.js';
import {crissyLaunch} from './strait.js';
import {swell} from './swell.js';
import {surgeActive} from './surge-option.js';
import {newWake} from './wake.js';
import {watchOrbit} from './watch-orbit.js';
import {$,focusGame} from './dom.js';

export function waveTrack(site,weather,frameImpact=false){
  if(site.open){
    const [x,z]=site.id==='crissy'?crissyLaunch:[0,0];
    const p=primarySwell(weather,x,z),speed=p.w/Math.hypot(p.kx,p.kz);
    return {duration:60,height:Math.max(.45,.37*weather.waves),distance:19+3*weather.waves,
      yaw:Math.atan2(p.x,p.z)+.48,at:(t,v)=>v.set(x+t*p.x*speed,0,z+t*p.z*speed)};
  }
  // Follow the average peel, not the instantaneous spray centroid. On
  // the two-way peak, stay between the shoulders as the wall advances.
  const peel=t=>site.shoreward?0:10-swell(t,0).pocket;
  let duration=site.shoreward?30:14;
  if(!site.shoreward)while(duration<42&&peel(duration)<site.length+50)duration++;
  const height=site.meters*.47,distance=site.meters*2.7+10;
  // The late plume remains behind the peeling corner. In a narrow
  // Follow view keep part of both in frame without following particles.
  const offset=frameImpact&&site.id==='mavericks'?.35*distance:0;
  return {duration,height,distance,yaw:site.shoreward?.35:.70,at(t,v){
    const x=(peel(t-1.25)+2*peel(t)+peel(t+1.25))*.25-offset;
    return v.set(x,0,site.rz*.8+waveSpeed(site)*t);
  }};
}

export function watchWaves(canvas,view,enabled,exit,debug){
  const orbit=watchOrbit(canvas,enabled);
  const center=new Vector3(),target=new Vector3(),delta=new Vector3(),pin=new Vector3();
  const seek=$('watchTime'),toggle=$('watchPause'),rate=$('watchSpeed');
  const speeds=[1,.5,.25];
  let s,track,rendered,t=0,speed=0,follow=true,paused=false,dragging=false;
  canvas.addEventListener('webglcontextrestored',()=>{rendered=null});
  function pause(value){
    paused=value;
    toggle.setAttribute('aria-pressed',String(value));
    toggle.setAttribute('aria-label',value?'Play wave':'Pause wave');
    toggle.querySelector('use').setAttribute('href',value?'#i-play':'#i-pause');
  }
  function position(){
    if(follow)track.at(t,center).add(delta);
    else center.copy(pin);
  }
  function anchor(value){
    if(value!==follow){
      position();
      if(value)delta.copy(center).sub(track.at(t,target));
      else pin.copy(center);
      follow=value;
    }
    $('watchFollow').setAttribute('aria-pressed',String(follow));
    $('watchFixed').setAttribute('aria-pressed',String(!follow));
  }
  function recenter(){
    orbit.reset();
    delta.setScalar(0);
    track.at(t,pin);
  }
  function start(locked,code){
    const site=activeBreak(),{weather,time}=getSetup(site);
    prepareBed(site,weather);
    // Set framing only at launch. Rotating a window or changing
    // between Follow and Fixed must never snap an existing anchor.
    track=waveTrack(site,weather,!locked&&view.camera.aspect<1&&surgeActive(site));
    s={watch:true,stage:'watch',position:new Vector3(),velocity:new Vector3(),
      weather,timeOfDay:time,open:!!site.open,handedness:site.hand,shoreward:!!site.shoreward,
      wake:newWake(),board:{},wash:0,a:0,turn:0,stand:0,speed:0,lead:0,elapsed:0};
    $('watchPlace').textContent=site.name+(code===null?'':' · '+code);
    seek.max=String(track.duration);
    rendered=null;dragging=false;t=0;follow=!locked;
    recenter();anchor(follow);pause(false);
    speed=0;rate.textContent='1×';
    focusGame();
  }
  function draw(dt,cpu,dirty){
    if(!paused&&!dragging){
      t+=dt*speeds[speed];
      if(t>track.duration)t%=track.duration;
    }
    position();
    const rig=orbit.state(),x=center.x+rig.panX,z=center.z+rig.panZ;
    const frozen=paused||dragging;
    // The static watch scene depends only on the wave clock, camera pose
    // and viewport. Keep the last presented frame until one changes.
    if(!frozen||dirty||!rendered||rendered.t!==t||rendered.x!==x||rendered.z!==z||
      rendered.panX!==rig.panX||rendered.panZ!==rig.panZ||rendered.zoom!==rig.zoom||
      rendered.yaw!==rig.yaw||rendered.pitch!==rig.pitch){
      // In a breaking scene the rendered section travels shoreward.
      Object.assign(s,swell(t,x));
      s.elapsed=t;
      s.position.set(x,0,z);
      target.set(-rig.panX,track.height,s.open?-rig.panZ:center.z-waveSpeed()*t);
      const cam=view.camera, fov=cam.aspect<1?63:46;
      if(cam.fov!==fov){cam.fov=fov;cam.updateProjectionMatrix()}
      view.observe(s,()=>orbit.apply(cam,target,track.distance,track.yaw),cpu);
      rendered={t,x,z,...rig};
    }
    if(!dragging)seek.value=String(t);
    const label=t.toFixed(1)+' s';
    if($('watchClock').textContent!==label)$('watchClock').textContent=label;
    if(debug)window.dougWatch={...rig,worldX:x,worldZ:z,t,paused,follow,visible:view.doug.group.visible};
    return {paused:paused||dragging,t:s.t,danger:s.developed};
  }
  function slower(){
    speed=(speed+1)%speeds.length;
    rate.textContent=speeds[speed]+'×';
  }
  function control(id,action){
    $(id).onclick=e=>{action();if(e.detail&&enabled())focusGame()};
  }
  control('watchPause',()=>pause(!paused));
  control('watchExit',()=>{orbit.cancel();exit()});
  control('watchReset',recenter);
  control('watchRestart',()=>{t=0;pause(false)});
  control('watchFollow',()=>anchor(true));
  control('watchFixed',()=>anchor(false));
  control('watchSpeed',slower);
  seek.oninput=()=>{t=+seek.value};
  seek.onpointerdown=()=>{dragging=true};
  const release=()=>{dragging=false};
  seek.onpointercancel=seek.onlostpointercapture=seek.onpointerup=release;
  function key(e){
    if(e.code==='Escape')return $('watchExit').click();
    if((e.code==='Enter'||e.code==='Space')&&e.target.closest('button'))return;
    if(e.target===seek&&e.code.startsWith('Arrow'))return;
    const actions={Space:()=>pause(!paused),KeyP:()=>pause(!paused),KeyC:()=>anchor(!follow),
      KeyR:()=>{t=0;pause(false)},Home:recenter,ArrowLeft:()=>{t=Math.max(t-.25,0);pause(true)},
      ArrowRight:()=>{t=Math.min(t+.25,track.duration);pause(true)}};
    const run=actions[e.code];
    if(run){e.preventDefault();if(!e.repeat||e.code.startsWith('Arrow'))run()}
  }
  return {start,draw,key,away(){orbit.cancel();release();pause(true)}};
}
