import {lbf} from './force-sample.js';
import {polarPanel} from './polar-panel.js';
import {feedback} from './power.js';
import {begin,end as finishTiming,nextFrame} from './native.js';
import {makeStick,screenMode,multiTouchButtons} from './touch.js';
import {makeGPS} from './gps.js';
import {knot,getSetup,recordSuffix} from './conditions.js';
import {releaseTow} from './equipment.js';
import {locals,riderIndex} from './lineup.js';
import {assistedRail,softRail} from './steering.js';
import {sheetPages} from './sheet-pages.js';
import {titleCamera} from './title-camera.js';
import {display} from './display.js';
import {makePilotRide,autopilot,shouldReset} from './pilot.js';
import {makeRide,ride,clamp,onFoil,airborne as inFlight} from './ride.js';
import {bail,holdTicks} from './bail.js';
import {wipeout} from './fall.js';
import {sample} from './trace.js';
import {explain} from './cause.js';
import {section} from './shape.js';
import {activeBreak,courseLength} from './breaks.js';
import {makeBreakPicker} from './break-picker.js';
const trace=new URLSearchParams(location.search).has('trace')?(window.dougTrace=[]):null;
const fallTrace=trace?(window.dougFallTrace=[]):null;
const $=id=>document.getElementById(id);
const canvas=$('scene'),sheet=$('sheet'),sound=window.surfAudio;
const pages=sheetPages(sheet);
const options={front:0,audio:false,preview:1};
const basicViews=['Wide view','Chase view','View from the shoulder'];
const wingViews=[...basicViews,'Reverse chase'],surfViews=[...basicViews,'Waterline','Aerial'];
const ridingViews=s=>s.wing?wingViews:s.open?basicViews:surfViews;
const keymap={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'forward',KeyW:'forward',ArrowDown:'back'};
const gps=makeGPS(),inputs=new Map();
// Queue edges separately so a quick tap between frames survives until a
// simulation step. Restarts and modal dialogs cannot inherit a pending tap.
let stanceTaps=0,stanceTicks=0,pendingKick=false,pendingBrake=false;
const touchControls=matchMedia('(pointer: coarse)');
const handOnWing=()=>s.wing&&s.wantStand&&!s.driver;
const stick=makeStick($('stick'),{press,release,
  // The stick rearms this edge only near center. The throw that flags
  // the wing can't also start a leg stroke, even if the thumb stays up.
  flag(){
    if(!handOnWing())return;
    if(s.flagged)pendingKick=true;
    else toggleWing();
  },
  pump(){if(handOnWing()&&!inputs.has('ArrowDown'))queuePump()},
  enabled:()=>touchControls.matches&&mode==='play'&&!sheet.open&&!destinations.open});
function clearInputs(){
  title.cancel();
  stick.clear();
  inputs.clear();pendingKick=pendingBrake=false;stanceTaps=stanceTicks=0;
  s.bailHold=0;s.pullTime=0;s.grabPump=0;
}
function release(code,cancel=false){
  if(inputs.get(code)==='stance'){
    if(!cancel)stanceTaps++;
    stanceTicks=0;
  }
  inputs.delete(code);
}
const held=id=>[...inputs.values()].includes(id);
let surfer=3;
try{
  const saved=localStorage.getItem('doug.surfer');
  const index=riderIndex(saved);
  if(index>=0)surfer=index;
}catch{}
// Like ?spot=, a shared rider link applies only to this visit.
const link=new URL(location.href);
const riderName=link.searchParams.get('surfer')?.toLowerCase();
const linkedRider=riderIndex(riderName);
if(linkedRider>=0){
  surfer=linkedRider;
  link.searchParams.delete('surfer');
  history.replaceState(history.state,'',link);
}
const destinations=makeBreakPicker({
  temporaryRider:linkedRider>=0,
  current:()=>surfer,
  audition:i=>{if(i===3)sound.cue('doug')},
  onChange(i,restart,paddle){
    surfer=i;
    try{localStorage.setItem('doug.surfer',locals[i].name)}catch{}
    loadRecords();
    reset(!restart);
    if(paddle)press('ArrowUp',keymap.ArrowUp);
  }
});
let view;
try {view=display(canvas);}
catch(err){$('loading').textContent='Unable to load the 3D scene. Try a WebGL 2 browser.';throw err;}
const meters=feedback();
function showSurfer(){
  const rider=locals[surfer];
  $('surferName').textContent=rider.name;
  $('bearing').setAttribute('aria-label',(rider.float?'Float':rider.body?'Swimmer':'Board')+' angle relative to the wave');
  $('swimmerIcon').setAttribute('display',rider.body?'inline':'none');
  $('floatIcon').setAttribute('display',rider.float?'inline':'none');
  $('boardIcon').setAttribute('display',rider.body||rider.float?'none':'inline');
  $('boardName').textContent=rider.float||rider.body||rider.bodyboard||getSetup().gear==='surf'?rider.board:'1.95 m · 140 L foil board';
}
showSurfer();
if(surfer!==3)view.select(surfer);
let s=makePilotRide(locals[surfer]),mode='ready',last=performance.now(),clock=0;
const fixedRider=()=>s.body||s.bodyboard||s.float;
const title=titleCamera(canvas,()=>mode==='ready'&&!sheet.open&&!destinations.open);
let fall,dialog='',returnTo='',notice=0,dirty=true;
// A diagnostic view only. Keep it for the session, without saving it as
// a ride preference or touching the simulation clock when paused.
const polars=polarPanel($('forcePolars'),$('polarToggle'),link.searchParams);
const flowToggle=$('flowToggle'),frameChoice=$('flowFrame'),styleChoice=$('flowStyle');
function setFlow(enabled){
  const surface=frameChoice.value==='surface',lines=styleChoice.value==='lines';
  view.setFlowVisible(enabled,{surface,lines});
  flowToggle.setAttribute('aria-pressed',String(enabled));
  $('flowOptions').hidden=flowToggle.hidden||!enabled;
  $('flowLabel').textContent=(surface?'Tangent':'Absolute')+' · '+(lines?'Streamlines':'Arrows');
  $('flowKey').hidden=!enabled;
  dirty=true;
}
flowToggle.onclick=()=>setFlow($('flowKey').hidden);
frameChoice.onchange=styleChoice.onchange=()=>setFlow(true);
if(link.searchParams.get('component')==='surface')frameChoice.value='surface';
if(link.searchParams.get('flow')==='lines')styleChoice.value='lines';
setFlow(link.searchParams.has('flow')&&link.searchParams.get('flow')!=='0');
function openSetup(group,event){
  if(mode==='ready')screenView.setup();
  if(event?.currentTarget?.closest('.rideIdentity')){
    if(mode!=='play')return;
    // After pointer cancellation, Space must still control the rider.
    // Keyboard users get native focus restoration to their exact shortcut.
    if(event.detail||event.pointerType)canvas.focus({preventScroll:true});
  }
  clearInputs();
  sound.update({paused:true,t:s.t});
  destinations.show(mode==='play'||mode==='fall',group);
}
for(const id of ['openSetup','changeSetup','rideSetup']){
  $(id).onclick=event=>openSetup('setup',event);
}
let best=0,fastest=0,record='',splitBest=false;
// Keep earlier Heave records separate from the new San Diego breaks.
function scoreKey(stat){
  const site=activeBreak(),key='doug.heave.'+stat;
  const suffix='.'+courseLength();
  // A long run-up changes the clock, so retain old records separately.
  return key+'.'+site.id+suffix+recordSuffix()+(stat==='time'&&!s.legacy?'.full':'');
}
function loadRecords(){
  best=fastest=0;record='';
  if(activeBreak().open)return;
  try{
    best=Number(localStorage.getItem(scoreKey('best')))||0;
    fastest=Number(localStorage.getItem(scoreKey('time')))||0;
  }catch{}
}
loadRecords();
const mph=v=>Math.round(v*2.23694);
const settled=()=>s.end==='late'||s.end==='land'||s.end==='rest';
function set(m){
  mode=m;document.body.dataset.mode=m;
  polars.reset(m==='play'?s:null);
  clearInputs();dirty=true;
  $('warning').hidden=true;$('status').hidden=true;$('wash').style.opacity=0;
  $('skip').hidden=$('fallReading').hidden=m!=='fall';
  $('phase').hidden=m!=='fall';
  $('immersion').hidden=true;
  $('trimPanel').hidden=true;
  if(m==='fall'){
    const {heading,metric}=explain(s);
    $('phase').textContent=s.end==='bail'?heading:'Wipeout · '+heading;
    $('fallReading').textContent=metric;
  }
}
function reset(home=false){
  title.reset();
  if(!home)screenView.play();
  showSurfer();splitBest=false;
  if(trace){trace.length=0;fallTrace.length=0}
  if(fall)fall.clear();
  gps.reset();
  const previousViews=ridingViews(s);
  fall=null;s=home?makePilotRide(locals[surfer]):makeRide(false,locals[surfer]);view.select(surfer);clock=0;
  if(options.front>=basicViews.length&&previousViews!==ridingViews(s))options.front=0;
  if(sheet.open)sheet.close();
  $('rideBreak').textContent=activeBreak().name;
  $('ridePlace').textContent=activeBreak().place;
  $('rideSurfer').textContent=locals[surfer].name;
  $('distanceLabel').textContent='Split';
  set(home?'ready':'play');
  if(!home)gps.record(s);
  (home?$('start'):canvas).focus({preventScroll:true});
  if(!home)sound.cue(surfer===3?'doug':'start');
}
function saveRecords(){
  try{
    localStorage.setItem(scoreKey('best'),String(best));
    localStorage.setItem(scoreKey('time'),String(fastest));
  }catch{}
}
// Keep the timed crossing on every break, even if the
// player restarts before the runout. The actual ending still matters.
function bankSplit(){
  splitBest=!fastest||s.completedAt<fastest;
  if(splitBest)fastest=s.completedAt;
  best=Math.max(best,s.target);
  saveRecords();
  sound.cue(splitBest?'best':'finish');
}
function award(){
  if(s.open)return;
  best=Math.max(best,s.distance);
  saveRecords();
  record='Longest ride · '+Math.floor(best)+' m';
  if(fastest)record+=' · '+(splitBest?'New best':'Best')+' '+s.target+' m in '+fastest.toFixed(1)+' s';
}
function show(type){
  clearInputs();
  returnTo=type==='help'&&sheet.open?dialog:'';
  dialog=type;
  const info=type==='help',end=type==='end';
  const cause=end&&s.cause?explain(s):null;
  const kicked=s.exit==='kickout';
  // Classify the exit at release. Neither a later impact nor a split
  // changes whether the rider deliberately let go.
  const wipe=end&&!settled()&&s.end!=='bail',clean=end&&s.end==='rest';
  $('heading').textContent=info?'How to play':!end?'Paused':wipe?'Wipeout':
    clean?kicked?'Clean kickout!':'Nice ride!':cause?.heading||'Ride over';
  $('reading').hidden=!cause?.metric;
  $('reading').textContent=cause?((wipe||clean&&!kicked)?cause.heading+' · ':'')+cause.metric:'';
  const achievement=end&&s.win?'You beat The Wedge!':'';
  const details=[end&&fall?.collision,achievement].filter(Boolean).join(' · ');
  $('aftermath').hidden=!details;
  $('aftermath').textContent=details;
  const intro=s.float?'Paddle and kick. Release to lounge.':s.bodyboard?'Kick into the swell. Release to hold the rails.':s.body?'Swim into the swell. Release to glide.':s.open?'Explore freely. The GPS trail shows ground speed. Rest prone as long as you like, then stand to continue.'+(s.wing?' The map arrow points downwind. The small dial shows air flowing past the board, with the nose up.':''):
    s.tow?'Let the ski build speed, then release and carve across the wave.':
    s.wing?'Experimental wave session. Ease the wing on the drop and carve across the face.':s.shoreward?'The peak breaks both ways. Turn left or right into clean water. Ride toward shore for the '+s.target+' m split.':
    'Paddle into the swell and ride down the line for the '+s.target+' m split.';
  const split=s.completedAt?s.target+' m split in '+s.completedAt.toFixed(1)+' s. ':'';
  const landing=s.win?.kind==='launch'&&s.end!=='rest'?'You cleared the lip. ':
    kicked&&s.end!=='rest'?'You cleared the lip and landed out back. ':'';
  $('summary').textContent=info?intro:split+landing+(!end?(s.open?'Your ride is paused.':'The wave is paused.'):cause?.summary||'You’re clear of the wave.');
  $('guide').hidden=!info;
  $('polarToggle').hidden=flowToggle.hidden=type!=='pause';
  $('flowOptions').hidden=flowToggle.hidden||$('flowKey').hidden;
  // Help has one way back. Pause and results already have explicit
  // Resume / Quit actions, so an extra close button would duplicate one.
  $('close').hidden=!info;
  $('summary').hidden=!info&&!end&&!split;
  document.querySelector('.sheetActions').hidden=info;
  $('result').hidden=info;
  $('record').hidden=!end||best<1;
  $('record').textContent=record;
  $('endDist').parentElement.hidden=s.open;
  $('endDist').textContent=s.open?'':Math.floor(s.distance)+' m';
  $('peak').textContent=mph(s.maxSpeed)+' mph';
  $('endTime').textContent=s.elapsed.toFixed(1)+' s';
  $('continue').lastElementChild.textContent=mode==='ready'?'Start ride':mode==='end'?'Ride again':'Resume';
  $('restart').hidden=mode==='ready'||mode==='end';
  $('instructions').hidden=info||mode==='fall';
  $('home').hidden=mode==='ready';
  $('home').textContent=touchControls.matches?'Quit ride':'Main menu';
  $('thumbHelp').textContent=touchControls.matches?
    (s.wing?'Drag down for power, up to ease. Full ↑ flags. Tap ↓ to pump.':
    'Right thumb · Push the stick up or down. Slide sideways to steer or diagonally to combine both.')+
    (fixedRider()?'':' Left thumb · Tap the action button or hold it to bail.'):'';
  $('thumbHelp').hidden=!touchControls.matches;
  $('changeSetup').hidden=info;
  $('spotName').textContent=locals[surfer].name+' · '+activeBreak().name;
  $('spotPlace').textContent=' · '+activeBreak().place;
  if(!sheet.open)sheet.showModal();
  pages.open(type);
  $('heading').focus({preventScroll:true});
  sound.update({paused:true,t:s.t});
}
function closeSheet(){
  sheet.close();
  if(mode==='play')canvas.focus({preventScroll:true});
}
function dismiss(){
  if(dialog==='help'&&returnTo)return show(returnTo);
  if(mode==='end')quitRide();
  else closeSheet();
  dirty=true;
}
function resume(){
  if(dialog==='help')return dismiss();
  if(mode==='ready'||mode==='end')reset();
  else closeSheet();
}
sheet.oncancel=e=>{e.preventDefault();dismiss()};
$('start').onclick=()=>reset();
$('skip').onclick=$('restart').onclick=()=>reset();
$('continue').onclick=resume;
$('close').onclick=dismiss;
// Switching gear may return to the title while staying in the same
// fullscreen session. Only an explicit quit gives up the screen.
function quitRide(){screenView.quit();reset(true)}
$('home').onclick=quitRide;
$('help').onclick=$('instructions').onclick=()=>show('help');
$('pause').onclick=()=>show('pause');
function announce(message){
  $('status').textContent=message;$('status').hidden=false;notice=performance.now()+1250;
}
$('camera').onclick=()=>{
  if(mode==='fall')return;
  if(mode==='ready')title.reset();
  const cameraMode=mode==='ready'?'preview':'front';
  const views=mode==='play'?ridingViews(s):basicViews;
  options[cameraMode]=(options[cameraMode]+1)%views.length;dirty=true;
  announce(views[options[cameraMode]]);
};
$('sound').onclick=()=>{
  const active=options.audio=sound.enable(!options.audio);
  $('sound').querySelector('use').setAttribute('href',active?'#i-on':'#i-off');
  $('sound').setAttribute('aria-pressed',String(active));
  $('sound').setAttribute('aria-label',active?'Mute sound':'Enable sound');
};
$('flag').onclick=toggleWing;
function toggleWing(){
  if(mode!=='play'||!s.wing||s.rope||!s.wantStand||sheet.open||destinations.open)return;
  pendingKick=false;
  s.flagged=!s.flagged;s.pullTime=0;s.grabPump=0;s.strokeTime=0;s.backHeld=held('back');
  announce(s.flagged?'Wing flagged':'Wing in hand');
  canvas.focus({preventScroll:true});
}
function queuePump(){
  s.pullTime=.19;
  if(s.flagged&&s.wantStand&&!s.rope){
    pendingKick=false;
    announce('Grabbing wing');
  }
}
function press(code,key){
  if(key==='back'&&mode!=='play'&&!s.wing&&!s.float)return;
  if(mode==='ready')reset();
  if(mode!=='play'||sheet.open||destinations.open)return;
  // A tap changes stance only upon release. A hold never performs
  // the tap first, even if the board takes off while Space is down.
  if(key==='stance'&&fixedRider())return;
  if(key==='stance'){
    if(held('stance')||held('towRelease'))return;
    if(s.rope){
      releaseTow(s);
      inputs.set(code,'towRelease');
      announce('Tow released');
      return;
    }
  }
  // A short tap can start and finish between display frames.
  const legTrim=s.foil&&!s.wing&&s.wantStand;
  if(key==='forward'&&(s.float||legTrim||handOnWing()&&s.flagged&&code!=='stickY'))pendingKick=true;
  if(key==='back'&&(s.float||legTrim))pendingBrake=true;
  if(key==='back'&&s.wing&&code!=='stickY'&&!inputs.has('ArrowDown'))queuePump();
  inputs.set(code,key);
}
window.addEventListener('keydown',e=>{
  if(screenView.blocked||e.altKey||e.metaKey||e.ctrlKey)return;
  const code=e.key==='Enter'||e.code==='NumpadEnter'?'Enter':e.code;
  if(destinations.open||sheet.open&&e.target.closest('select')&&code!=='KeyP')return;
  if(code==='KeyL'){
    e.preventDefault();
    if(!e.repeat)polars.toggle();
    return;
  }
  if(code==='KeyV'){
    e.preventDefault();
    if(!e.repeat)setFlow($('flowKey').hidden);
    return;
  }
  if(code==='KeyS'&&!e.repeat&&(sheet.open?!$('changeSetup').hidden:mode==='ready')){
    e.preventDefault();openSetup('surfer');return;
  }
  if(code==='KeyB'&&!e.repeat&&(sheet.open?!$('changeSetup').hidden:mode==='ready')){
    e.preventDefault();openSetup('location');return;
  }
  if(code==='KeyR'&&!e.repeat){e.preventDefault();reset();return}
  if(sheet.open){
    if(code==='KeyP'||((code==='Enter'||code==='Space')&&!e.target.closest('button'))){
      e.preventDefault();if(!e.repeat)resume();
    }
    return;
  }
  if(code==='Enter'&&e.target.closest('button'))return;
  if(code==='Space'&&mode==='play'){
    // Respect a button focused with Tab. Pointer actions leave focus on
    // the scene, so a subsequent Space always controls the board.
    if(e.target.closest('button:not([data-ride])'))return;
    e.preventDefault();
    if(!e.repeat)press(code,'stance');
    return;
  }
  if(code in keymap||code==='Enter'||code==='Escape')e.preventDefault();
  if(e.repeat)return;
  // Once flagged, forward goes to the legs. Regrip is explicit via the
  // button, or a new Down stroke. Prone paddling always keeps forward.
  if(mode==='play'&&handOnWing()&&!s.flagged){
    if(keymap[code]==='forward')return toggleWing();
    if(code==='KeyE'){e.preventDefault();return press(code,'ease')}
  }
  if(code in keymap)return press(code,keymap[code]);
  if(code==='Enter'&&mode==='ready')reset();
  if(code==='KeyC')$('camera').click();
  if(code==='KeyM')$('sound').click();
  if(code==='KeyH'&&mode!=='fall')show('help');
  if((code==='KeyP'||code==='Escape')&&mode!=='ready')show('pause');
});
window.addEventListener('keyup',e=>release(e.code));
document.addEventListener('click',e=>{
  if(mode==='play'&&!sheet.open&&(e.detail||e.pointerType)&&e.target.closest('nav button'))canvas.focus({preventScroll:true});
});
// Non-pointer activation (keyboard or assistive technologies).
$('stance').onclick=e=>{
  if(!e.detail&&!e.pointerType&&mode==='play'&&!sheet.open&&!destinations.open){press('click','stance');release('click')}
};
multiTouchButtons(document.querySelectorAll('nav button,#flag,#gps,#rideSetup,#powerGauge'));
const controls=document.querySelectorAll('[data-ride]');
for(const b of controls){
  b.onpointerdown=e=>{
    if(e.button!==0||touchControls.matches&&b.parentElement.id==='stick')return;
    e.preventDefault();
    b.setPointerCapture(e.pointerId);press(e.pointerId,b.dataset.ride);
  };
  b.onpointerup=e=>release(e.pointerId);
  b.onlostpointercapture=b.onpointercancel=e=>release(e.pointerId,true);
  b.oncontextmenu=e=>e.preventDefault();
}
window.onresize=()=>{view.resize();dirty=true};
matchMedia('(orientation: landscape)').addEventListener('change',()=>{
  if(touchControls.matches)clearInputs();
});
touchControls.addEventListener('change',clearInputs);
function away(){
  clearInputs();
  if((mode==='play'||mode==='fall')&&!sheet.open&&!destinations.open)show('pause');
}
const screenView=screenMode(touchControls,$('full'),$('screenMode'),announce,away);
window.onblur=away;
document.addEventListener('visibilitychange',()=>{if(document.hidden)away()});
const write=(id,value)=>{if($(id).textContent!==String(value))$(id).textContent=value};
function hud(){
  const paddle=s.stage==='paddle',free=s.stage==='ride';
  const up=s.wantStand;
  for(const b of controls)b.classList.toggle('active',held(b.dataset.ride)||
    handOnWing()&&(b.id==='hard'&&stick.sheet>0||b.id==='pump'&&(stick.sheet<0||held('ease')))||
    b.id==='left'&&stick.steer>0||b.id==='right'&&stick.steer<0);
  $('bearing').classList.toggle('easing',s.assist<.95&&!s.end);
  const sailing=handOnWing(),legPump=s.foil&&s.wantStand&&(!s.wing||sailing&&s.flagged);
  const touch=touchControls.matches;
  const boardTrim=touch&&!s.float&&!s.body&&!s.bodyboard&&!s.wing;
  const paddling=paddle||s.stage==='prone'||s.stage==='down'||mode==='ready'&&!s.tow;
  const upper=s.float||s.bodyboard?'Kick':s.body?'Swim':legPump?'Pump':sailing?'Ease':paddling?'Paddle':boardTrim?'Drive':'Forward';
  const lower=s.float?'Brake':s.body?'Glide':sailing?(s.flagged?'Grab':'Sheet in'):legPump?'Back':boardTrim?'Dig':'Back';
  const aft=$('hard'),fore=$('pump');
  aft.classList.toggle('playing',!sailing);
  write('action',upper);
  if(aft.lastElementChild.textContent!==lower)aft.lastElementChild.textContent=lower;
  aft.title=s.float?'Drag your feet to slow down':s.body?'Streamline and glide':sailing?(s.flagged?'Grab the wing and pump':'Pull in the wing · Tap repeatedly to pump'):'Shift weight onto the tail';
  aft.setAttribute('aria-label',lower+' · '+aft.title+' · ↓');
  const easeKey=sailing&&!s.flagged&&!touch;
  $('forwardKey').hidden=easeKey;
  $('trimEaseKey').hidden=!easeKey;
  fore.setAttribute('aria-keyshortcuts',sailing&&!s.flagged?'E':'ArrowUp W');
  fore.setAttribute('aria-label',legPump?(s.wing?'Pump legs · Full ↑':'Shift forward and pump · ↑'):sailing?(touch?'Ease wing · Full up to flag':'Ease wing · E'):
    upper+(s.body?' · Swim, release to glide':boardTrim&&!paddling?' · Shift weight forward':'')+' · ↑');
  $('trimPanel').hidden=mode!=='play'||!s.wing||!!s.rope;
  if(s.wing){
    const air=s.apparentVector;
    const onSheet=s.airNose&&!s.kick;
    const fore=onSheet?air.dot(s.airNose):air.x*Math.cos(s.turn)-air.z*Math.sin(s.turn);
    const cross=onSheet?air.dot(s.airAcross):-air.x*Math.sin(s.turn)-air.z*Math.cos(s.turn);
    const wind=document.querySelector('.windDial svg');
    wind.style.transform='rotate('+(-Math.atan2(cross,fore)*180/Math.PI*s.handedness)+'deg)';
    wind.style.opacity=Math.hypot(fore,cross)<.05?0:1;
    write('windSpeed',Math.round(air.length()/knot)+' kt');
    if(touch)write('sheetValue',Math.round(100*s.sheeting)+'%');
    $('flag').hidden=!s.wantStand;
    $('flag').setAttribute('aria-pressed',String(s.flagged));
    $('flag').firstElementChild.hidden=s.flagged;
    if(s.flagged)$('flag').removeAttribute('aria-keyshortcuts');
    else $('flag').setAttribute('aria-keyshortcuts','ArrowUp W');
    $('flag').lastElementChild.textContent=s.flagged?'Regrip':'Flag';
    $('sheetBar').title='Sheet '+Math.round(100*s.sheeting)+'%';
    document.querySelector('#sheetBar i').style.width=(100*s.sheeting)+'%';
  }
  const charging=s.bailHold>.2;
  $('stance').hidden=fixedRider();
  const tap=s.rope?'Release tow':!up?'Stand':paddle?'Cancel':s.kick?'Grab':'Get down';
  write('stanceAction',tap);
  $('stance').classList.toggle('charging',charging);
  $('stance').classList.toggle('towing',!!s.rope);
  $('stance').querySelector('small').hidden=s.body||!!s.rope;
  $('stance').title=s.rope?'Space to release tow':'Tap Space to change stance or grab · Hold to bail';
  $('stance').setAttribute('aria-label',s.rope?'Release tow · Space':tap+' · Hold to bail');
  $('bailMeter').hidden=!charging;
  $('bailFill').style.width=100*(s.bailHold||0)+'%';
  // Draw attention to the cue, never to standing back up during a grab.
  $('stance').classList.toggle('prompt',s.kick||s.backside?!!up:s.stage==='prone'&&!s.outside);
  $('stance').classList.toggle('lower',!!up);
  // Keep the needle continuous. Read the shortest angle from down the line.
  const degrees=(s.turn+(s.shoreward||s.open?Math.PI/2:0))*180/Math.PI;
  $('nose').setAttribute('transform','rotate('+(-degrees*s.handedness)+' 60 60)');
  // The board can slip sideways. Show the course through water only in contact.
  // Suppress HUD flicker on brief skips over chop.
  const flying=onFoil(s),airborne=inFlight(s);
  const gauge=$('waterGauge');
  gauge.hidden=mode!=='play';
  if(!gauge.hidden){
    // A single water scale. Foils use the axial flow sampled at foil depth,
    // boards the flow at the hull. Plane is the hull-only straight-ahead
    // estimate at current load and trim. Foil stall is independent and can
    // be lower. Neither is a gate for takeoff, ride state or wipeout.
    const unit=s.foil?1/knot:2.23694;
    const speed=(s.foil?s.foilForward:s.wet)*unit;
    const plane=s.minimum*unit,stall=s.foilStall*unit;
    const valid=!airborne&&Number.isFinite(speed);
    const hull=valid&&Number.isFinite(plane)&&plane>0;
    const foil=valid&&s.foil&&Number.isFinite(stall)&&stall>0;
    const range=Math.max(s.foil?30:40,valid?1.08*speed:0,hull?1.12*plane:0,foil?1.12*stall:0);
    write('flowSpeedLabel',s.foil?'Foil fwd':'Water');
    write('speedUnit',s.foil?'kt':'mph');
    write('waterSpeed',valid?(Math.round(speed*10)/10).toFixed(1):'—');
    write('planeSpeed',hull?plane.toFixed(1):'—');
    write('foilStall',foil?stall.toFixed(1):'—');
    $('foilEstimate').hidden=!s.foil;
    $('waterFill').style.transform='scaleX('+(valid?Math.max(0,speed/range):0).toFixed(4)+')';
    $('planeMark').hidden=!hull;
    $('foilMark').hidden=!foil;
    if(hull)$('planeMark').style.left=(100*plane/range).toFixed(2)+'%';
    if(foil)$('foilMark').style.left=(100*stall/range).toFixed(2)+'%';
  }
  const moving=!airborne&&Math.hypot(s.forward,s.slip)>.05;
  $('course').style.display=moving?'':'none';
  if(moving){
    const course=s.turn+(s.shoreward||s.open?Math.PI/2:0)+Math.atan2(s.slip,s.forward);
    $('course').setAttribute('transform','rotate('+(-course*180/Math.PI*s.handedness)+' 60 60)');
  }
  $('edge').style.transform='scaleX('+(-s.edge*s.handedness)+')';
  const bearing=((Math.round(degrees)%360+540)%360)-180;
  write('angle',Math.abs(bearing)<3?'On line':bearing===-180?'180° back':Math.abs(bearing)+'° '+(s.shoreward||s.open?(bearing<0?'right':'left'):bearing<0?'down':'up'));
  // This marker follows the weight transfer, including settling after release.
  $('trimDot').setAttribute('cy',54-20*(s.trim||0));
  $('trimDot').style.display=s.stand?'':'none';
  const local=section(0,s,true);
  write('speed',mph(s.speed));write('height',s.open?Number(s.weather.waves.toFixed(2)):Math.round(2*local.h*3.281));
  write('waterLabel',s.open?'Swell':'Wave');write('waterUnit',s.open?'m':'ft');
  $('distance').parentElement.hidden=$('progress').parentElement.hidden=s.open;
  $('vmg').hidden=!s.open;
  if(s.open){
    const a=s.weather.angle*Math.PI/180;
    const down=(s.velocity.x*Math.cos(a)+s.velocity.z*Math.sin(a))/knot;
    const calm=!s.weather.wind;
    write('vmgLabel',calm?'Current':Math.abs(down)<.5?'Crosswind':down>0?'Downwind':'Upwind');
    write('vmgSpeed',Math.abs(calm?s.weather.current:down).toFixed(1));
  }
  write('distance',s.open?'':Math.floor(s.distance));
  const split=!!s.completedAt;
  $('distanceLabel').hidden=$('goalRatio').hidden=split;
  $('splitTime').hidden=!split;
  write('splitTime',split?s.target+' m in '+s.completedAt.toFixed(1)+' s':'');
  $('progress').style.width=(s.open?0:split?100:clamp(s.distance/s.target)*100)+'%';
  $('catchBar').hidden=!paddle;
  // Sliding downhill alone can fill less than half the meter. The
  // remainder measures actual distance gained on the moving section.
  if(paddle)$('catchFill').style.width=100*(.45*clamp(s.downhill/Math.max(.1,s.catchNeed))**2+.55*clamp(s.run/(.11*s.board.length)))+'%';
  const low=!s.body&&free&&(s.freeboard<.026||s.stability<.65);
  $('warning').hidden=mode!=='play'||(!s.message&&!charging);
  const kick=s.message.includes('Hold left to kick out');
  let tip=kick?(touch?'Hold Left alone to kick out':'Hold ← alone to kick out'):s.message;
  if(touch)tip=tip.replace('Space releases','Tap Release tow').replace('Hold ↑ to kick','Push ↑ to kick')
    .replace('Hold ↑ to swim','Push ↑ to swim').replace('Hold ↑ to paddle','Push ↑ to paddle')
    .replace('Space to stand','Tap Stand').replace('Space to get down','Tap Get down')
    .replace('Space to grab the board','Tap Grab').replace('Space to release the line','Tap Release tow')
    .replace('Space to release','Tap Release tow').replace('↑ to flag','Full ↑ to flag')
    .replace('↓ Sheet in · E Ease · ↑ Flag','Drag for trim · Full ↑ to flag');
  if(s.flagged&&s.wing&&s.wantStand&&tip.startsWith('Wing flagged')){
    if(held('back')||stick.sheet>0)tip=touch?'Center, then pull down':'Release ↓, then tap ↓ to grab';
    else if(touch)tip='Full ↑ Leg pump · ↓ Grab';
  }
  if(boardTrim&&!paddling&&tip==='Lean forward for speed')tip='Drive ↑ to carry speed';
  if(charging)tip='Release to '+(tap==='Cancel'?'cancel pop-up':tap.toLowerCase())+' · Hold to bail';
  write('warning',tip);
  $('phase').hidden=mode!=='play';
  const state=s.float?(s.sip>.45?'Sipping':s.brake>.3?'Braking':s.effort>.2?'Kicking':s.caughtAt?'Riding the wave':'Floating'):s.bodyboard?(s.caughtAt?'Boogie boarding':s.effort>.2?'Kicking':'Boogie board'):s.body?(s.effort>.2?'Swimming':s.caughtAt||s.open?'Gliding':'Bodysurfing'):s.rope?'Under tow':flying?'On foil':airborne?'Airborne':s.open&&free?'On the water':paddle?(s.outside?'Swell passed':'Catch the swell'):s.stage==='down'?'Getting down':
    s.stage==='prone'?'Prone':s.backside?'Out back':
    s.freeboard<=0?'Deck awash':s.freeboard<.04?'Riding low':s.a<0?'On the flats':s.shoreward&&s.a>Math.PI?'Over the back':!free?'The drop':s.covered?'Inside the barrel':'Open face';
  write('phase',s.win?'Wedge win · '+state:state);
  const draft=s.sink<.005?'<1':Math.round(s.sink*100);
  let target='';
  if(s.rope)target=Math.round(lbf(s.rope.tension))+' lbf tension';
  else if(!airborne&&paddle&&!s.outside)target='Downhill · '+mph(s.downhill)+' / '+mph(s.catchNeed)+' mph';
  else if(!airborne&&!s.foil)target='Draft '+draft+' cm';
  write('contactReading',target);
  $('contactReading').hidden=!target;
  $('foilDepth').hidden=!s.foil;
  if(s.foil){
    // Solver depth is signed along the local surface normal, including
    // bank and the loaded keel. A free ballistic exit has no water sample.
    const cm=s.kick?NaN:Math.round(s.foilDepth*100);
    write('depthLabel',cm<0?'Out':'Depth');
    write('depthValue',Number.isFinite(cm)?Math.abs(cm):'—');
  }
  $('speedTarget').classList.toggle('danger',low);
}
function frame(now){
  const dt=clamp((now-last)/1000,0,.25);last=now;
  if(now>notice)$('status').hidden=true;
  if(!destinations.open&&((!sheet.open&&!screenView.blocked)||dirty)){
    const frameStart=begin();
    const tick=sheet.open||screenView.blocked?0:dt;
    let wet=false;
    if(mode==='ready'){
      const step=begin();
      clock+=tick;
      while(clock>=1/120){
        autopilot(s,1/120);
        if(shouldReset(s))s=makePilotRide(locals[surfer]);
        clock-=1/120;
      }
      finishTiming('simulation.pilot',step);
    }
    if(mode==='play'){
      const physical=begin();
      clock+=tick;
      const previousSplit=s.completedAt;
      while(clock>=1/120&&!s.end){
        const keys=Number(held('left'))-Number(held('right'));
        const direction=keys||stick.steer||0;
        // Pass the same fractional command to the load forecast and the
        // live step. The keyboard retains its original boolean controls.
        const loose=handOnWing()&&s.flagged;
        const ease=handOnWing()&&!loose&&held('ease');
        const trim=touchControls.matches&&handOnWing()&&!ease&&!inputs.has('ArrowUp')&&!inputs.has('KeyW')&&!inputs.has('ArrowDown');
        const power=trim?(loose?pendingKick:stick.sheet<0&&-stick.sheet):pendingKick||held('forward')||ease;
        const back=trim?stick.sheet>0&&stick.sheet:pendingBrake||held('back');
        pendingKick=pendingBrake=false;
        if(held('stance'))stanceTicks++;
        s.bailHold=stanceTicks/holdTicks;
        const toggle=stanceTaps>0;
        if(toggle)stanceTaps--;
        // Steering biases the paddle strokes while prone. Standing trim
        // is a separate degree of control from the rail command.
        const steer=direction*(s.stand?softRail:1);
        ride(s,1/120,assistedRail(s,steer,power,back),power,toggle,back);
        if(s.inspectForces)polars.record(s);
        gps.record(s);
        if(stanceTicks>=holdTicks&&!fixedRider())bail(s);
        if(trace&&trace.length<14400)trace.push(sample(s,steer,power,toggle,back));
        clock-=1/120;
      }
      finishTiming('simulation.update',physical);
      if(!previousSplit&&s.completedAt)bankSplit();
    }
    if(fall){
      const physical=begin();
      fall.advance(tick);
      finishTiming('simulation.fall',physical);
      const fx=fall.draw();
      $('wash').style.opacity=fx.splash;
      $('immersion').hidden=!fx.under;
      if(fx.under)write('immersion',fx.label);
      wet=fx.under;
      if(fx.done&&mode==='fall'){set('end');show('end')}
    }else{
      const drawStart=begin();
      view.draw(s,mode==='ready'?options.preview:options.front,tick,mode==='ready'?title:null);
      finishTiming('scene.draw',drawStart);
      hud();
      meters.update(s,mode==='play');
      if(mode==='play'){
        gps.draw(s);
        if(s.inspectForces)polars.draw(s);
      }
      if(s.end&&mode==='play'){
        award();
        if(settled()){set('end');show('end')}
        else{set('fall');fall=wipeout(view,s,options.front,fallTrace)}
      }
    }
    sound.update({underwater:wet,speed:s.speed/20,barrel:wet||s.covered?1:clamp(1-s.pocket/16)*s.developed*.55,
      carve:Math.abs(s.va),danger:s.risk,t:fall?.time??s.t,paused:sheet.open||screenView.blocked});
    dirty=false;
    $('loading').hidden=true;
    finishTiming('frame.cpu',frameStart);
    nextFrame();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
