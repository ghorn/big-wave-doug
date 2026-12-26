import {setSurfStance} from './surf-stance.js';
/// <reference path="./globals.d.ts" />
import {$,buttons,focusGame} from './dom.js';
import {Vector3} from './vendor/three.module.min.js';
import {clamp} from './math.js';
import {localAir,hasLocalWind} from './local-wind.js';
import {fixedStep} from './clock.js';
import {rideTape} from './replay.js';
import {replayPanel} from './review.js';
import {drawFoilHeight,drawDeckFeet} from './foil-altitude.js';
import {dressForRide} from './doug-closet.js';
import {readSetting,writeSetting} from './storage.js';
import {lbf} from './force-sample.js';
import {polarPanel} from './polar-panel.js';
import {feedback} from './power.js';
import {begin,end as finishTiming,nextFrame} from './native.js';
import {cpuPhase,fpsMeter} from './fps-meter.js';
import {makeThumbOptions} from './thumb-options.js';
import {makeStanceTouch} from './stance-touch.js';
import {makeStick,exchangeStickOwners,screenMode,multiTouchButtons} from './touch.js';
import {makeGPS} from './gps.js';
import {knot,getSetup,recordSuffix,fixedLaunch} from './conditions.js';
import {releaseTow} from './equipment.js';
import {locals,riderIndex} from './lineup.js';
import {assistedRail,softRail} from './steering.js';
import {sheetPages,takeoffHelp} from './sheet-pages.js';
import {watchWaves} from './watch.js';
import {titleCamera} from './title-camera.js';
import {display} from './display.js';
import {makePilotRide,autopilot,shouldReset} from './pilot.js';
import {makeRide,ride,onFoil,catchProgress,airborne as inFlight} from './ride.js';
import {bail,holdTicks} from './bail.js';
import {wipeout} from './fall.js';
import {bailHeading} from './bail-mark.js';
import {verdictOverlay} from './verdict.js';
import {sample} from './trace.js';
import {explain} from './cause.js';
import {section} from './shape.js';
import {activeBreak,courseLength} from './breaks.js';
import {makeBreakPicker} from './break-picker.js';
import {selectCrest} from './approach.js';
import {fixedSwellId,swellDraw} from './swell-selection.js';
import {surgeActive} from './surge-option.js';
import {preloadSurge} from './whitewater.js';
const traceOptions=new URLSearchParams(location.search);
const swellOverride=fixedSwellId(traceOptions),drawSwell=swellDraw(swellOverride);
const trace=traceOptions.has('trace')?(window.dougTrace=[]):null;
const inspectWork=trace&&traceOptions.has('work');
const inspectClearance=trace&&traceOptions.has('clearance');
const inspectPumpWork=trace&&traceOptions.has('pumpWork');
const inspectGripLoad=trace&&traceOptions.has('gripLoad');
const fallTrace=trace?(window.dougFallTrace=[]):null;
const canvas=$('scene'),sheet=$('sheet'),sound=window.surfAudio;
const verdict=verdictOverlay(canvas,$('verdict'));
const pages=sheetPages(sheet),tutorial=takeoffHelp({rideClock:traceOptions.get('readyStand')!=='late'});
const options={front:0,audio:false,preview:1};
const basicViews=['Wide view','Chase view','View from the shoulder'];
const wingViews=[...basicViews,'Reverse chase'],surfViews=[...basicViews,'Waterline','Aerial'];
// The same index can mean reverse chase or waterline. Keep manual views
// per rig in this tab. A menu orbit never overrides a gameplay choice.
const cameras={surf:0,foil:1,wing:1,openSurf:0,openFoil:1,openWing:1};
const openViews=[...basicViews,'Swell view'],openWingViews=[...wingViews,'Swell view'];
const cameraRig=s=>s.open?(s.wing?'openWing':s.foil?'openFoil':'openSurf'):
  s.wing?'wing':s.foil?'foil':'surf';
const ridingViews=s=>s.open?(s.wing?openWingViews:openViews):s.wing?wingViews:surfViews;
const keymap={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'forward',KeyW:'forward',ArrowDown:'back'};
const gps=makeGPS(),inputs=new Map();
// Queue edges separately so a quick tap between frames survives until a
// simulation step. Restarts and modal dialogs cannot inherit a pending tap.
let stanceTaps=0,stanceTicks=0,pendingKick=false,pendingBrake=false;
const touchControls=matchMedia('(pointer: coarse)');
const handOnWing=()=>s.wing&&s.wantStand&&!s.driver;
const glassButton=$('hudGlass');
const glassLevels=[40,20,65,85];
let glassIndex=Math.max(0,glassLevels.indexOf(Number(readSetting('doug.hudOpacity'))));
function applyGlass(){
  const alpha=glassLevels[glassIndex];
  document.body.style.setProperty('--hud-bg','rgba(2, 26, 45, '+alpha/100+')');
  glassButton.textContent='HUD '+alpha+'%';
  glassButton.setAttribute('aria-label','HUD background opacity '+alpha+' percent. Press to change.');
}
applyGlass();
glassButton.onclick=()=>{
  glassIndex=(glassIndex+1)%glassLevels.length;
  writeSetting('doug.hudOpacity',String(glassLevels[glassIndex]));
  applyGlass();
};
const stanceTouch=makeStanceTouch();
const thumbOptions=makeThumbOptions(()=>{clearInputs();dirty=true});
const separatePitch=()=>!!thumbOptions.current&&touchControls.matches&&handOnWing();
const separateSurf=()=>!!thumbOptions.current&&touchControls.matches&&!s.foil&&!fixedRider()&&s.wantStand&&!s.driver;
const splitControls=()=>separatePitch()||separateSurf();
const stickEnabled=()=>touchControls.matches&&!review.active&&mode==='play'&&!sheet.open&&!destinations.open;
const wingPad=makeStick($('wingPad'),{
  press,release,enabled:()=>splitControls()&&stickEnabled(),
  kick(){},pump(){if(handOnWing()&&!inputs.has('ArrowDown'))queuePump()}
},true);
const stick=makeStick($('stick'),{press,release,
  kick(){if(handOnWing()&&s.flagged)pendingKick=true},
  pump(){if(!separatePitch()&&handOnWing()&&!inputs.has('ArrowDown'))queuePump()},
  enabled:stickEnabled});
// Moving the wing and actually changing feet are separate actions.
// Switch pad roles at foot plant, rebasing held touches on their new pads.
function thumbLabels(style,flagged){
  const body=document.body;
  if(style==='assist'||style==='sweep'||style==='lean')write('wingPull',flagged?'Grab ↓':'Sheet in ↓');
  if((body.dataset.thumbs||'')===style)return;
  body.dataset.thumbs=style;
  body.toggleAttribute('data-balance',!!style);
  if(!style)return;
  const [front,rear,top,bottom,left,right]={
    assist:['Board','Wing','↑ Ease','Sheet in ↓','Drive','Lift'],
    sweep:['Balance','Wing','↑ Ease','Sheet in ↓','Tail','Nose'],
    lean:['Board','Wing + lean','↑ Ease','Sheet in ↓','←','→'],
    feet:['Front foot','Back foot','↑ Extend','Flex ↓','←','→'],
    twist:['Board','Shoulders','↑ Extend','Tuck ↓','←','→']
  }[style];
  const pad=$('wingPad');
  pad.setAttribute('aria-label',[rear,top,bottom,left,right].join(' '));
  pad.querySelector('.thumbRole').textContent=rear;
  $('stick').querySelector('.thumbRole').textContent=front;
  pad.querySelector('span').textContent=top;
  write('wingPull',s.wing&&flagged?'Grab ↓':bottom);
  const arrows=pad.querySelectorAll('.thumbLean');
  arrows[0].textContent=left;arrows[1].textContent=right;
}
function placeThumbs(dual){
  const body=document.body;
  const side=stanceTouch.update(dual,s,stick,wingPad);
  body.toggleAttribute('data-board-thumb-pending',!!stanceTouch.pending);
  if(!side){
    if(body.dataset.boardThumb){stick.clear();wingPad.clear();delete body.dataset.boardThumb}
    return;
  }
  if(side===body.dataset.boardThumb)return;
  const place=()=>{body.dataset.boardThumb=side};
  if(stanceTouch.exchanged)exchangeStickOwners(stick,wingPad,place);
  else place();
}
function clearInputs(){
  title.cancel();
  stick.clear();wingPad.clear();
  inputs.clear();pendingKick=pendingBrake=false;stanceTaps=stanceTicks=0;
  s.bailHold=0;s.pullTime=0;s.grabPump=0;
}
function release(code,cancel=false){
  if(inputs.get(code)==='stance'){
    if(!cancel){
      if(handOnWing())toggleWing();
      else stanceTaps++;
    }
    stanceTicks=0;
  }
  inputs.delete(code);
}
function held(id){
  for(const action of inputs.values())if(action===id)return true;
  return false;
}
const savedRider=riderIndex(readSetting('doug.surfer'));
let surfer=savedRider>=0?savedRider:3;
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
  swellOverride,
  current:()=>surfer,
  audition:i=>{if(i===3)sound.cue('doug')},
  onChange(i,restart,paddle){
    surfer=i;
    writeSetting('doug.surfer',locals[i].name);
    reset(!restart);
    if(paddle)press('ArrowUp',keymap.ArrowUp);
  }
});
let view;
try {view=display(canvas);}
catch(err){$('loading').textContent='Unable to load the 3D scene. Try a WebGL 2 browser.';throw err;}
const meters=feedback();
const tape=rideTape(),fallKeys=[];
const noteTurn=direction=>fallKeys.push(direction);
let practice=false;
const review=replayPanel(view,tape,at=>{
  dirty=true;
  if(at===null){
    if(fall)fall.draw();
    else view.draw(s,options.front,0);
    show(mode==='end'?'end':'pause');
    return;
  }
  // Keep the best from the uninterrupted ride. A retry has its own GPS,
  // force history and result, and cannot bank a new personal record.
  if(fall)fall.clear();
  fall=null;fallKeys.length=0;
  s=tape.cut(at);clock=0;practice=true;splitBest=false;record='';
  if(trace){trace.length=Math.min(trace.length,at);fallTrace.length=0}
  set('play');gps.reset();gps.record(s);
  focusGame();
  announce('Practice · Records paused');
});
function openReplay(){
  if(!tape.last||mode==='ready'||mode==='fall')return;
  clearInputs();
  if(sheet.open)sheet.close();
  fall?.suspend();
  sound.update({paused:true,t:s.t});
  review.start(ridingViews(s),options.front,fallKeys);
}
$('reviewRide').onclick=openReplay;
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
let s=makePilotRide(locals[surfer]),mode='ready',last=performance.now(),clock=0;
function fitBoard(){
  view.select(surfer,s.foil?null:s.board.design);
  if(s.board.design)$('boardName').textContent=s.foil?
    'Custom · '+(s.board.design.frontArea??1240)+' cm² foil':
    'Custom · '+s.board.length.toFixed(2)+' m';
}
fitBoard();
const fixedRider=()=>!!fixedLaunch(s.gear);
const watch=watchWaves(canvas,view,()=>mode==='watch',()=>{
  view.doug.group.visible=true;
  reset(true);
  $('watchStart').focus({preventScroll:true});
},!!trace);
function openWatch(locked=false){
  if(mode!=='ready'||sheet.open||destinations.open)return;
  title.reset();screenView.play();
  const site=activeBreak(),code=drawSwell(site,getSetup(site).varySwell);
  selectCrest(site,code);
  warmSplash(site);
  set('watch');
  watch.start(locked,code);
}
$('watchStart').onclick=()=>openWatch();
const title=titleCamera(canvas,()=>mode==='ready'&&!sheet.open&&!destinations.open);
let fall,dialog='',returnTo='',notice=0,dirty=true;
function warmSplash(site){
  if(surgeActive(site))void preloadSurge().then(()=>{dirty=true});
}
warmSplash(activeBreak());
// A diagnostic view only. Keep it for the session, without saving it as
// a ride preference or touching the simulation clock when paused.
const polars=polarPanel($('forcePolars'),$('polarToggle'),link.searchParams);
const fps=fpsMeter($('fpsMeter'),$('fpsToggle'),link.searchParams,view.renderer);
const fields=[
  {id:'flow',name:'Water',key:'KeyV',render:view.setFlowVisible},
  {id:'wind',name:'Wind',key:'KeyN',render:view.setWindVisible},
  {id:'current',name:'Current',key:'KeyU',render:view.setCurrentVisible}
].map(({id,name,key,render})=>{
  const button=$(id+'Toggle');
  const menu=$(/** @type {'flowMode'|'windMode'|'currentMode'} */(id+'Mode'));
  const preset=link.searchParams.get(id);
  const surface=link.searchParams.get(id==='flow'?'component':id+'Component')==='surface';
  // Older links used two selectors. Surface water lines always integrate
  // the tangent field, while free-air paths may also leave that surface.
  if(preset==='lines')menu.value=id==='wind'&&!surface?'air':'lines';
  else if(surface||preset==='surface')menu.value='surface';
  let enabled=preset!==null&&preset!=='0';
  const available=()=>id!=='current'||s.open;
  function toggle(){
    if(!available())return;
    enabled=!enabled;
    refreshFields();
  }
  button.onclick=toggle;
  menu.onchange=()=>{enabled=true;refreshFields()};
  function update(){
    const active=enabled&&available(),v=menu.value;
    button.hidden=menu.hidden=!available();
    button.setAttribute('aria-pressed',String(active));
    const surface=v==='surface'||v==='lines',lines=v==='lines'||v==='air';
    render(active,{surface,lines});
    if(!active)return '';
    if(id==='current'&&!s.weather.current)return 'Current · Slack';
    return name+' · '+(surface?'Tangent':'Absolute')+' · '+(lines?'Lines':'Arrows');
  }
  return {key,toggle,update};
});
const airSample=new Vector3();
let fieldLabels='',showLocal=false;
function labelFields(){
  let label=fieldLabels;
  if(showLocal){
    const local=s.trueAir||localAir(s.weather,s.position.x,s.position.z,s.elapsed,airSample);
    label=label.replace('Wind ·','Wind '+Math.round(local.length()/knot)+' kt ·');
  }
  const text=$('flowLabel');
  if(text.textContent!==label)text.textContent=label;
}
function refreshFields(){
  const labels=fields.map(f=>f.update()).filter(Boolean);
  const legend=$('flowKey');
  fieldLabels=labels.join('\n');
  showLocal=fieldLabels.includes('Wind ·')&&hasLocalWind(s.weather);
  labelFields();
  legend.hidden=!labels.length;
  legend.dataset.rows=String(labels.length);
  dirty=true;
}
refreshFields();
function openSetup(group,event){
  if(mode==='ready')screenView.setup();
  if(event?.currentTarget?.closest('.rideIdentity')){
    if(mode!=='play')return;
    // After pointer cancellation, Space must still control the rider.
    // Keyboard users get native focus restoration to their exact shortcut.
    if(event.detail||event.pointerType)focusGame();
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
  return key+'.'+site.id+suffix+recordSuffix(s.swellId!=null)+(stat==='time'&&!s.legacy?'.full':'');
}
function readScore(stat){
  const value=Number(readSetting(scoreKey(stat)));
  return Number.isFinite(value)&&value>0?value:0;
}
function loadRecords(){
  record='';
  best=activeBreak().open?0:readScore('best');
  fastest=activeBreak().open?0:readScore('time');
}
loadRecords();
const mph=v=>Math.round(v*2.23694);
const settled=()=>s.end==='late'||s.end==='land'||s.end==='rest';
function set(m){
  verdict.clear();
  mode=m;document.body.dataset.mode=m;
  thumbOptions.sync(s.wing,false);
  if(m!=='play')$('foilAltitude').hidden=true;
  polars.reset(m==='play'?s:null);
  // The arms can continue an airborne steering effort during release.
  const turning=m==='fall'&&s.end==='bail'
    ?[...inputs].filter(([,key])=>key==='left'||key==='right'):[];
  clearInputs();dirty=true;
  for(const [code,key] of turning)inputs.set(code,key);
  $('warning').hidden=true;$('status').hidden=true;$('wash').style.opacity='0';
  $('skip').hidden=$('fallReading').hidden=m!=='fall';
  $('phase').hidden=m!=='fall';
  $('immersion').hidden=true;
  $('trimPanel').hidden=true;
  if(m==='fall'){
    const {heading,metric}=explain(s);
    $('phase').textContent=s.end==='bail'?'Board released':heading;
    if(traceOptions.get('finish')!=='live')verdict.start(s.end==='bail'?'bail':s.cause?.kind||s.end);
    $('fallReading').textContent=metric;
  }
}
function reset(home=false){
  title.reset();
  practice=false;fallKeys.length=0;
  if(!home)screenView.play();
  dressForRide(surfer,home);
  showSurfer();splitBest=false;
  if(trace){trace.length=0;fallTrace.length=0}
  if(fall)fall.clear();
  gps.reset();
  const site=activeBreak(),swellId=drawSwell(site,getSetup(site).varySwell,home);
  selectCrest(site,swellId);
  warmSplash(site);
  fall=null;s=home?makePilotRide(locals[surfer]):makeRide(false,locals[surfer]);
  if(swellId!==null)s.swellId=swellId;
  loadRecords();fitBoard();clock=0;
  refreshFields();
  const preferred=cameras[cameraRig(s)];
  options.front=preferred<ridingViews(s).length?preferred:+!!s.foil;
  if(sheet.open)sheet.close();
  $('rideBreak').textContent=activeBreak().name;
  $('ridePlace').textContent=activeBreak().place;
  $('rideSurfer').textContent=locals[surfer].name;
  $('distanceLabel').textContent='Split';
  set(home?'ready':'play');
  // Scrubbing should revisit the same lineup, even across wave boundaries.
  if(!home&&!s.open)s.lineupSeed=Math.random()*4294967296;
  tape.reset(home?null:s);
  if(!home)gps.record(s);
  (home?$('start'):canvas).focus({preventScroll:true});
  if(!home)sound.cue(surfer===3?'doug':'start');
}
function saveRecords(){
  writeSetting(scoreKey('best'),String(best));
  writeSetting(scoreKey('time'),String(fastest));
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
  if(practice||s.open)return;
  best=Math.max(best,s.distance,s.longestWave||0);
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
  if(end&&s.end==='bail')bailHeading($('heading'));
  $('reading').hidden=!cause?.metric;
  $('reading').textContent=cause?((wipe||clean&&!kicked)?cause.heading+' · ':'')+cause.metric:'';
  const achievement=end&&s.win?'You beat The Wedge!':'';
  const details=[end&&fall?.collision,achievement].filter(Boolean).join(' · ');
  $('aftermath').hidden=!details;
  $('aftermath').textContent=details;
  const member=s.series?'Wave '+s.series+(s.series>1?' · '+Math.floor(s.distance)+' m this wave':'')+'. ':'';
  const split=member+(s.completedAt?s.target+' m split in '+s.completedAt.toFixed(1)+' s. ':'');
  const landing=s.win?.kind==='launch'&&s.end!=='rest'?'You cleared the lip. ':
    kicked&&s.end!=='rest'?'You cleared the lip and landed out back. ':'';
  if(!info)$('summary').textContent=split+landing+(!end?(s.open?'Your ride is paused.':'The wave is paused.'):cause?.summary||'You’re clear of the wave.');
  $('guide').hidden=!info;
  thumbOptions.sync(s.wing,type==='pause'&&touchControls.matches&&mode==='play'&&(s.wing||!s.foil&&!fixedRider()));
  $('polarToggle').hidden=$('flowOptions').hidden=type!=='pause';
  // Help has one way back. Pause and results already have explicit
  // Resume / Quit actions, so an extra close button would duplicate one.
  $('close').hidden=!info;
  $('summary').hidden=!info&&!end&&!split;
  const actions=document.querySelector('.sheetActions');
  if(actions instanceof HTMLElement)actions.hidden=info;
  $('result').hidden=info;
  $('record').hidden=!end||!practice&&best<1;
  $('record').textContent=practice?'Practice ride · Personal records unchanged':record;
  $('reviewRide').hidden=info||!tape.last||mode==='fall'||mode==='ready';
  $('endDist').parentElement.hidden=s.open;
  $('endDist').textContent=s.open?'':Math.floor(s.distance+(s.setDistance||0))+' m';
  $('peak').textContent=mph(s.maxSpeed)+' mph';
  $('endTime').textContent=s.elapsed.toFixed(1)+' s';
  $('continue').lastElementChild.textContent=mode==='ready'?'Start ride':mode==='end'?'Ride again':'Resume';
  $('restart').hidden=mode==='ready'||mode==='end';
  $('instructions').hidden=info||mode==='fall';
  $('home').hidden=mode==='ready';
  $('home').textContent=touchControls.matches?'Quit ride':'Main menu';
  $('changeSetup').hidden=info;
  $('spotName').textContent=locals[surfer].name+' · '+activeBreak().name;
  $('spotPlace').textContent=' · '+activeBreak().place;
  const swellCode=$('swellCode');
  swellCode.hidden=info||s.swellId==null;
  swellCode.textContent=s.swellId==null?'':' · Swell '+s.swellId;
  if(!sheet.open)sheet.showModal();
  pages.open(type,touchControls.matches);
  $('heading').focus({preventScroll:true});
  sound.update({paused:true,t:s.t});
}
function closeSheet(){
  sheet.close();
  if(mode==='play')focusGame();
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
  if(mode==='play')cameras[cameraRig(s)]=options.front;
  announce(views[options[cameraMode]]);
};
$('sound').onclick=()=>{
  const active=options.audio=sound.enable(!options.audio);
  $('sound').querySelector('use').setAttribute('href',active?'#i-on':'#i-off');
  $('sound').setAttribute('aria-pressed',String(active));
  $('sound').setAttribute('aria-label',active?'Mute sound':'Enable sound');
};
$('lieDown').onclick=lieDown;
function lieDown(){
  if(mode!=='play'||sheet.open||destinations.open||!handOnWing()||held('stance'))return;
  stanceTaps=1;
  focusGame();
}
function toggleWing(){
  if(mode!=='play'||!s.wing||s.rope||!s.wantStand||sheet.open||destinations.open)return;
  pendingKick=false;
  // Holding Ease through a flag must not inject a foot stroke.
  if(!s.flagged)for(const [id,action] of inputs)if(action==='forward')inputs.set(id,'waitForRelease');
  s.flagged=!s.flagged;s.pullTime=0;s.grabPump=0;s.strokeTime=0;s.backHeld=held('back');
  announce(s.flagged?'Wing flagged':'Wing in hand');
  focusGame();
}
function queuePump(){
  s.pullTime=.19;
  if(s.flagged&&s.wantStand&&!s.rope){
    pendingKick=false;
    announce('Grabbing wing');
  }
}
function press(code,key){
  if(mode==='fall'&&s.end==='bail'&&!sheet.open&&(key==='left'||key==='right')){
    inputs.set(code,key);
    return;
  }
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
  tutorial.press(s,key);
  inputs.set(code,key);
}
window.addEventListener('keydown',e=>{
  if(screenView.blocked||e.altKey||e.metaKey||e.ctrlKey)return;
  if(mode==='watch'){
    if(e.code==='KeyF'){e.preventDefault();if(!e.repeat)fps.toggle();return}
    if(e.code==='KeyM'){if(!e.repeat)$('sound').click();return}
    return watch.key(e);
  }
  if(review.active)return review.key(e);
  if(e.code==='KeyJ'&&!destinations.open&&(!sheet.open||dialog!=='help')&&!e.repeat){
    e.preventDefault();openReplay();return;
  }
  const target=e.target instanceof Element?e.target:document.body;
  const code=e.key==='Enter'||e.code==='NumpadEnter'?'Enter':e.code;
  if(destinations.open||sheet.open&&target.closest('select')&&code!=='KeyP')return;
  if(code==='KeyF'){
    e.preventDefault();
    if(!e.repeat)fps.toggle();
    return;
  }
  if(code==='KeyL'){
    e.preventDefault();
    if(!e.repeat)polars.toggle();
    return;
  }
  const field=fields.find(f=>f.key===code);
  if(field){
    e.preventDefault();
    if(!e.repeat)field.toggle();
    return;
  }
  if((code==='KeyS'||code==='KeyB')&&!e.repeat&&(sheet.open?!$('changeSetup').hidden:mode==='ready')){
    e.preventDefault();
    openSetup(code==='KeyS'?'surfer':'location');
    return;
  }
  if(code==='KeyR'&&!e.repeat){e.preventDefault();reset();return}
  if(sheet.open){
    if(code==='KeyP'||((code==='Enter'||code==='Space')&&!target.closest('button'))){
      e.preventDefault();if(!e.repeat)resume();
    }
    return;
  }
  if(code==='Enter'&&target.closest('button'))return;
  if(code==='Space'&&mode==='play'){
    // Respect a button focused with Tab. Pointer actions leave focus on
    // the scene, so a subsequent Space always controls the board.
    if(target.closest('button:not([data-ride])'))return;
    e.preventDefault();
    if(!e.repeat)press(code,'stance');
    return;
  }
  if(code in keymap||code==='Enter'||code==='Escape')e.preventDefault();
  if(e.repeat)return;
  if(code==='KeyX'&&mode==='play'&&handOnWing())return lieDown();
  if(code in keymap)return press(code,keymap[code]);
  if(code==='Enter'&&mode==='ready')reset();
  if(code==='KeyC')$('camera').click();
  if(code==='KeyM')$('sound').click();
  if(code==='KeyH'&&mode!=='fall')show('help');
  if((code==='KeyP'||code==='Escape')&&mode!=='ready')show('pause');
});
window.addEventListener('keyup',e=>release(e.code));
document.addEventListener('click',e=>{
  if(mode==='play'&&!sheet.open&&(e.detail||e.pointerType)&&e.target instanceof Element&&e.target.closest('nav button'))focusGame();
});
// Non-pointer activation (keyboard or assistive technologies).
$('stance').onclick=e=>{
  if(!e.detail&&!e.pointerType&&mode==='play'&&!sheet.open&&!destinations.open){press('click','stance');release('click')}
};
multiTouchButtons(document.querySelectorAll('nav button,#lieDown,#gps,#rideSetup,#powerGauge'));
const controls=buttons(document,'[data-ride]');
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
  if(fps.enabled)fps.reset();
  if(mode==='watch'){watch.away();sound.update({paused:true,t:s.t});return}
  if(review.active)return review.pause();
  clearInputs();
  if((mode==='play'||mode==='fall')&&!sheet.open&&!destinations.open)show('pause');
}
const screenView=screenMode(touchControls,$('full'),$('screenMode'),announce,away);
window.onblur=away;
document.addEventListener('visibilitychange',()=>{if(document.hidden)away()});
const write=(id,value)=>{if($(id).textContent!==String(value))$(id).textContent=value};
function ridePhase(s,flying,airborne){
  if(s.float){
    if(s.sip>.45)return 'Sipping';
    if(s.brake>.3)return 'Braking';
    if(s.effort>.2)return 'Kicking';
    return s.caughtAt?'Riding the wave':'Floating';
  }
  if(s.bodyboard)return s.caughtAt?'Boogie boarding':s.effort>.2?'Kicking':'Boogie board';
  if(s.body)return s.effort>.2?'Swimming':s.caughtAt||s.open?'Gliding':'Bodysurfing';
  if(s.rope)return 'Under tow';
  if(flying)return 'On foil';
  if(airborne)return 'Airborne';
  if(s.open&&s.stage==='ride')return 'On the water';
  if(s.stage==='paddle')return s.outside?'Swell passed':s.effort>.2?'Paddling':'Waiting';
  if(s.stage==='down')return 'Getting down';
  if(s.stage==='prone')return 'Prone';
  if(s.backside)return 'Out back';
  if(s.freeboard<=0)return 'Deck awash';
  if(s.freeboard<.04)return 'Riding low';
  if(s.a<0)return 'On the flats';
  if(s.shoreward&&s.a>Math.PI)return 'Over the back';
  if(s.stage!=='ride')return 'The drop';
  return s.covered?'Inside the barrel':'Open face';
}
function hud(){
  if(showLocal)labelFields();
  const paddle=s.stage==='paddle',free=s.stage==='ride';
  const up=s.wantStand,dual=separatePitch();
  const two=mode==='play'&&(dual||separateSurf());
  placeThumbs(two);
  $('wingPad').hidden=!two;
  thumbLabels(two?thumbOptions.current:'',s.flagged);
  for(const b of controls)b.classList.toggle('active',held(b.dataset.ride)||
    handOnWing()&&(b.id==='hard'&&stick.sheet>0||b.id==='pump'&&stick.sheet<0)||
    b.id==='left'&&stick.steer>0||b.id==='right'&&stick.steer<0);
  $('bearing').classList.toggle('easing',s.assist<.95&&!s.end);
  const sailing=handOnWing(),legPump=s.foil&&s.wantStand&&(!s.wing||sailing&&s.flagged);
  const touch=touchControls.matches;
  const boardTrim=touch&&!fixedRider()&&!s.wing;
  const paddling=paddle||s.stage==='prone'||s.stage==='down'||mode==='ready'&&!s.tow;
  const upper=dual?'Lower':separateSurf()?'Press':s.float||s.bodyboard?'Kick':s.body?'Swim':legPump?'Pump':sailing?'Ease':paddling?'Paddle':boardTrim?'Drive':'Forward';
  const lower=dual?'Rise':separateSurf()?'Lighten':s.float?'Brake':s.body?'Glide':sailing?(s.flagged?'Grab':'Sheet in'):legPump?'Back':boardTrim?'Dig':'Back';
  const aft=$('hard'),fore=$('pump');
  aft.classList.toggle('playing',!sailing);
  write('action',upper);
  if(aft.lastElementChild.textContent!==lower)aft.lastElementChild.textContent=lower;
  aft.title=dual?'Weight back to raise the nose':s.float?'Drag your feet to slow down':s.body?'Streamline and glide':sailing?(s.flagged?'Grab the wing and pump':'Pull in the wing · Tap repeatedly to pump'):'Shift weight onto the tail';
  aft.setAttribute('aria-label',lower+' · '+aft.title+' · ↓');
  fore.setAttribute('aria-keyshortcuts','ArrowUp W');
  fore.setAttribute('aria-label',dual?'Weight forward to lower the nose':legPump?(s.wing?'Pump legs · Full ↑':'Shift forward and pump · ↑'):sailing?'Ease wing · ↑':
    upper+(s.body?' · Swim, release to glide':boardTrim&&!paddling?' · Shift weight forward':'')+' · ↑');
  $('trimPanel').hidden=mode!=='play'||!s.wing||!!s.rope;
  if(s.wing){
    const air=s.apparentVector;
    const onSheet=s.airNose&&!s.kick;
    const fore=onSheet?air.dot(s.airNose):air.x*Math.cos(s.turn)-air.z*Math.sin(s.turn);
    const cross=onSheet?air.dot(s.airAcross):-air.x*Math.sin(s.turn)-air.z*Math.cos(s.turn);
    const wind=document.querySelector('.windDial').querySelector('svg');
    wind.style.transform='rotate('+(-Math.atan2(cross,fore)*180/Math.PI*s.handedness)+'deg)';
    wind.style.opacity=Math.hypot(fore,cross)<.05?'0':'1';
    write('windSpeed',Math.round(air.length()/knot)+' kt');
    if(touch)write('sheetValue',Math.round(100*s.sheeting)+'%');
    $('lieDown').hidden=!sailing;
    $('sheetBar').title='Sheet '+Math.round(100*s.sheeting)+'%';
    $('sheetBar').querySelector('i').style.width=(100*s.sheeting)+'%';
  }
  const charging=s.bailHold>.2;
  $('stance').hidden=fixedRider();
  const tap=s.rope?'Release tow':!up?'Stand':sailing?(s.flagged?'Grab wing':'Flag wing'):paddle?'Cancel':s.kick?'Grab':'Get down';
  write('stanceAction',tap);
  $('stance').classList.toggle('charging',charging);
  $('stance').classList.toggle('towing',!!s.rope);
  $('stance').querySelector('small').hidden=s.body||!!s.rope;
  $('stance').title=s.rope?'Space to release tow':tap+' · Space · Hold to bail';
  $('stance').setAttribute('aria-label',s.rope?'Release tow · Space':tap+' · Hold to bail');
  $('bailMeter').hidden=!charging;
  $('bailFill').style.width=100*(s.bailHold||0)+'%';
  const hint=mode==='play'?tutorial.hint(s,touch):'';
  $('stance').classList.toggle('prompt',s.stage==='prone'&&!!hint);
  $('stance').classList.toggle('lower',!!up);
  // Keep the needle continuous. Read the shortest angle from down the line.
  const heading=s.turn+(s.shoreward||s.open?Math.PI/2:0);
  const degrees=heading*180/Math.PI;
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
    const course=heading+Math.atan2(s.slip,s.forward);
    $('course').setAttribute('transform','rotate('+(-course*180/Math.PI*s.handedness)+' 60 60)');
  }
  $('edge').style.transform='scaleX('+(-s.edge*s.handedness)+')';
  const bearing=((Math.round(degrees)%360+540)%360)-180;
  write('angle',Math.abs(bearing)<3?'On line':bearing===-180?'180° back':Math.abs(bearing)+'° '+(s.shoreward||s.open?(bearing<0?'right':'left'):bearing<0?'down':'up'));
  // This marker follows the weight transfer, including settling after release.
  drawDeckFeet($('boardIcon'),s);
  $('trimDot').setAttribute('cy',String(54-20*(s.trim||0)));
  $('trimDot').style.display=s.stand?'':'none';
  write('speed',mph(s.speed));
  write('height',s.open?Number(s.weather.waves.toFixed(2)):Math.round(2*section(0,s,true).h*3.281));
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
  const progress=catchProgress(s);
  $('catchBar').hidden=progress===null;
  $('catchFill').style.width=100*(progress??0)+'%';
  const low=!s.body&&free&&(s.freeboard<.026||s.stability<.65);
  $('warning').hidden=!hint;
  write('warning',hint);
  $('phase').hidden=mode!=='play';
  const state=ridePhase(s,flying,airborne);
  write('phase',(practice?'Practice · ':'')+(s.series?'Wave '+s.series+' · ':'')+(s.win?'Wedge win · ':'')+state);
  const draft=s.sink<.005?'<1':Math.round(s.sink*100);
  let target='';
  if(s.rope)target=Math.round(lbf(s.rope.tension))+' lbf tension';
  else if(!airborne&&progress!==null)target='Downhill · '+mph(s.downhill)+' / '+mph(s.catchNeed)+' mph';
  else if(!airborne&&!s.foil)target='Draft '+draft+' cm';
  write('contactReading',target);
  $('contactReading').hidden=!target;
  drawFoilHeight($('foilAltitude'),mode==='play'?s:null);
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
  const cpu=fps.enabled?fps.frame(now,!document.hidden&&!sheet.open&&!destinations.open&&!screenView.blocked&&!review.active):undefined;
  const dt=clamp((now-last)/1000,0,.25);last=now;
  if(now>notice)$('status').hidden=true;
  if(mode==='watch'){
    if(!screenView.blocked){
      const start=begin();
      const wave=watch.draw(dt,cpu,dirty);
      dirty=false;
      sound.update({...wave,speed:0,carve:0,barrel:0,underwater:false});
      $('loading').hidden=true;
      finishTiming('frame.cpu',start);nextFrame();
    }
    cpu?.finish();
    requestAnimationFrame(frame);
    return;
  }
  if(review.active){
    if(!screenView.blocked){review.update(dt,dirty);dirty=false}
    requestAnimationFrame(frame);
    return;
  }
  if(!destinations.open&&((!sheet.open&&!screenView.blocked)||dirty)){
    const frameStart=begin();
    const tick=sheet.open||screenView.blocked?0:dt;
    let wet=false;
    if(mode==='ready'){
      cpu?.enter(cpuPhase.simulation);
      const step=begin();
      clock+=tick;
      while(clock>=fixedStep){
        autopilot(s,fixedStep);
        if(shouldReset(s))s=makePilotRide(locals[surfer]);
        clock-=fixedStep;
      }
      finishTiming('simulation.pilot',step);
      cpu?.enter(cpuPhase.other);
    }
    if(mode==='play'){
      cpu?.enter(cpuPhase.simulation);
      const physical=begin();
      clock+=tick;
      const previousSplit=s.completedAt;
      while(clock>=fixedStep&&!s.end){
        const keys=Number(held('left'))-Number(held('right'));
        const direction=keys||stick.steer||0;
        // Pass the same fractional command to the load forecast and the
        // live step. The keyboard retains its original boolean controls.
        const loose=handOnWing()&&s.flagged;
        const trim=touchControls.matches&&handOnWing()&&!inputs.has('ArrowUp')&&!inputs.has('KeyW')&&!inputs.has('ArrowDown');
        const dual=separatePitch(),axis=dual?wingPad.sheet:stick.sheet;
        if(separateSurf()&&!keys&&!inputs.has('ArrowUp')&&!inputs.has('KeyW')&&!inputs.has('ArrowDown'))
          setSurfStance(s,stick.steer,-stick.sheet,wingPad.steer,-wingPad.sheet,thumbOptions.current==='twist');
        else if(s.surfStance)setSurfStance(s,null);
        const power=trim?(loose?pendingKick:axis<0&&-axis):pendingKick||held('forward');
        const back=trim?axis>0&&axis:pendingBrake||held('back');
        // Front thumb down loads the tail. The rear thumb keeps the
        // original hand-pump and regrip edges. Keyboard remains independent.
        if(s.wing){
          s.pitchStick=dual?-stick.sheet:undefined;
          s.cantStick=dual&&thumbOptions.current==='assist'?wingPad.lean:undefined;
          s.sweepStick=dual&&thumbOptions.current==='sweep'?wingPad.lean:undefined;
          s.bodyStick=dual&&thumbOptions.current==='lean'?-wingPad.lean*s.handedness:undefined;
        }
        pendingKick=pendingBrake=false;
        if(held('stance'))stanceTicks++;
        s.bailHold=stanceTicks/holdTicks;
        const toggle=stanceTaps>0;
        if(toggle)stanceTaps--;
        // Steering biases the paddle strokes while prone. Standing trim
        // is a separate degree of control from the rail command.
        const steer=direction*(s.stand?softRail:1);
        const releaseNow=stanceTicks>=holdTicks&&!fixedRider();
        if(trace&&s.railRate)s.inspectRail=trace.length<14400;
        if(inspectGripLoad)s.inspectGripLoad=trace.length<14400;
        if(inspectClearance&&s.open&&s.foil)s.inspectClearance=trace.length<14400;
        if(inspectWork||inspectPumpWork){
          s.inspectFootLoads=trace.length<14400;
          if(s.foil||s.riderWind)s.inspectFluidBudget=!!inspectWork&&s.inspectFootLoads;
          if(s.foil){
            s.inspectPumpWork=!!inspectPumpWork&&s.inspectFootLoads;
          }
        }
        tape.record(s,steer,power,toggle,back,releaseNow);
        ride(s,fixedStep,assistedRail(s,steer,power,back),power,toggle,back);
        if(s.inspectForces)polars.record(s);
        gps.record(s);
        if(releaseNow)bail(s);
        tape.commit(s);
        if(trace&&trace.length<14400)trace.push(sample(s,steer,power,toggle,back));
        clock-=fixedStep;
      }
      finishTiming('simulation.update',physical);
      cpu?.enter(cpuPhase.other);
      if(!practice&&!previousSplit&&s.completedAt)bankSplit();
    }
    if(fall){
      cpu?.enter(cpuPhase.simulation);
      const physical=begin();
      fall.advance(tick,Number(held('left'))-Number(held('right')),noteTurn,verdict.clock,cpu);
      finishTiming('simulation.fall',physical);
      cpu?.enter(cpuPhase.other);
      const fx=fall.draw(null,cpu);
      $('wash').style.opacity=fx.splash;
      $('immersion').hidden=!fx.under;
      if(fx.under)write('immersion',fx.label);
      wet=fx.under;
      verdict.draw();
      if(fx.done&&mode==='fall'){set('end');show('end')}
    }else{
      const drawStart=begin();
      view.draw(s,mode==='ready'?options.preview:options.front,tick,mode==='ready'?title:null,cpu);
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
        else{
          cpu?.enter(cpuPhase.simulation);
          set('fall');fall=wipeout(view,s,options.front,fallTrace);
          cpu?.enter(cpuPhase.other);
        }
      }
    }
    sound.update({underwater:wet,speed:s.speed/20,barrel:wet||s.covered?1:clamp(1-s.pocket/16)*s.developed*.55,
      carve:Math.abs(s.va),danger:s.risk,t:fall?.time??s.t,paused:sheet.open||screenView.blocked});
    dirty=false;
    $('loading').hidden=true;
    finishTiming('frame.cpu',frameStart);
    nextFrame();
  }
  cpu?.finish();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if(traceOptions.has('watch'))openWatch(traceOptions.get('watch')==='fixed');
