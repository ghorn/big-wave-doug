import {$} from './dom.js';
import {smooth} from './math.js';
// Right stick and Space have independent pointer owners. Use the ordinary
// input path for fore/aft edges (kicks, braking and sipping). Wing trim
// also has a continuous axis. Positive values pull the rear hand in.
export function sheetAxis(y){
  // Leave a small center for steering. Reach full pull at the arrow,
  // including a diagonal pull. Limit distinct forecasts to thumb resolution.
  const travel=(Math.abs(y)-.13)/.60;
  // Ease into trim around center and flatten near the edge, where
  // a diagonal carve would otherwise need very precise thumb placement.
  const pressure=smooth(travel);
  return Math.sign(y)*Math.round(64*pressure)/64;
}
export function makeStick(pad, {press,release,enabled,pump,kick,horizontal=()=>false},sheetOnly=false){
  const knob=pad.querySelector('.stickGrip');
  let owner=null, box, steer=0, fore=0, sheet=0, pumped=false, pushed=false;
  let clientX=0,clientY=0,rawX=0,rawY=0,origin=null;
  function vertical(next){
    if(next===fore)return;
    if(fore)release('stickY');
    fore=next;
    if(next)press('stickY',next>0?'forward':'back');
  }
  function move(e){
    if(e.pointerId!==owner)return;
    const radius=box.height/2;
    clientX=e.clientX;clientY=e.clientY;
    const dx=sheetOnly&&!horizontal()?0:origin?origin.x+(clientX-origin.clientX)/radius:(clientX-box.left-box.width/2)/radius;
    const dy=origin?origin.y+(clientY-origin.clientY)/radius:(clientY-box.top-radius)/radius;
    rawX=dx;rawY=dy;
    const norm=Math.max(1,Math.hypot(dx,dy));
    const x=dx/norm,y=dy/norm;
    // Forgive sideways wobble while paddling. A diagonal can still reach
    // full rail pressure. Quantization limits needless new load forecasts.
    const pressure=Math.min(1,Math.max(0,(Math.abs(x)-.16)/.51));
    steer=-Math.sign(x)*Math.round(pressure*24)/24;
    // Use screen Y independently of X. Carving past the edge of the
    // circle must not unintentionally ease a held wing. A deliberate
    // full stroke survives a tap between frames. Re-arm near center.
    sheet=sheetAxis(dy);
    // Use the full upward stroke for a leg pump only when already flagged.
    if(y>-.23)pushed=false;
    if(y<=-.90&&!pushed){pushed=true;kick()}
    if(dy<.23)pumped=false;
    if(sheet===1&&!pumped){pumped=true;pump()}
    // Digital paddling and fore/aft weight transfer keep their hysteresis.
    const upThreshold=fore===1 ? .23 : .38;
    const downThreshold=fore===-1 ? .23 : .38;
    if(!sheetOnly)vertical(y < -upThreshold ? 1 : y > downThreshold ? -1 : 0);
    knob.style.transform=sheetOnly?'translate('+x*box.width*.23+'px,'+y*box.height*.31+'px)':'translate('+x*85+'%,'+y*85+'%)';
  }
  function reset(){
    origin=null;rawX=rawY=steer=sheet=0;pumped=pushed=false;vertical(0);
    pad.classList.remove('tracking');
    knob.style.transform='';
  }
  function clear(){
    if(owner===null)return;
    const id=owner;
    owner=null;
    reset();
    if(pad.hasPointerCapture(id))pad.releasePointerCapture(id);
  }
  function takePointer(){
    if(owner===null)return null;
    const pointer={id:owner,clientX,clientY};
    // Ignore the old target's later lostpointercapture. The other pad
    // claims this captured, still-down pointer in the same event turn.
    owner=null;
    return pointer;
  }
  function receivePointer(pointer){
    if(!pointer){reset();return;}
    box=pad.getBoundingClientRect();
    // Preserve this role's value throughout transfer. Live motion starts
    // from the new thumb position and a fresh touch recenters normally.
    origin={...pointer,x:rawX,y:rawY};
    clientX=pointer.clientX;clientY=pointer.clientY;
    pad.setPointerCapture(pointer.id);
    if(!pad.hasPointerCapture(pointer.id)){reset();return;}
    owner=pointer.id;
    pad.classList.add('tracking');
  }
  pad.addEventListener('pointerdown',e=>{
    if(!enabled()||e.button!==0||owner!==null)return;
    e.preventDefault();
    box=pad.getBoundingClientRect();
    origin=null;
    pad.setPointerCapture(e.pointerId);
    owner=e.pointerId;
    pad.classList.add('tracking');
    move(e);
  });
  pad.addEventListener('pointermove',move);
  for(const event of ['pointerup','pointercancel','lostpointercapture']){
    pad.addEventListener(event,e=>{if(e.pointerId===owner)clear()});
  }
  pad.addEventListener('contextmenu',e=>e.preventDefault());
  return {clear,takePointer,receivePointer,get active(){return owner!==null},
    get neutral(){return steer===0&&fore===0&&sheet===0},
    get steer(){return steer},get sheet(){return sheet},get lean(){return -steer||0}};
}

export function exchangeStickOwners(board,wing,place){
  const boardThumb=board.takePointer(),wingThumb=wing.takePointer();
  place();
  board.receivePointer(wingThumb);
  wing.receivePointer(boardThumb);
}

// Fullscreen and orientation lock are requests. Only a wide viewport
// confirms that either the OS or the player actually rotated the game.
export function screenMode(touch,button,menuButton,announce,onExit){
  const root=document.documentElement;
  const turn=$('turnDevice'),turnFull=$('turnFull');
  const portrait=matchMedia('(orientation: portrait)');
  // Some phones with a paired mouse report a fine primary pointer.
  const handheld=()=>touch.matches||navigator.userAgentData?.mobile||
    /iPhone|iPad|iPod|Android/.test(navigator.userAgent)||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  function checkOrientation(){
    if(portrait.matches&&handheld()){
      if(!turn.open){
        onExit(); // pause first, then put the rotation cue above the current menu
        turn.showModal();
      }
    }else if(turn.open)turn.close();
  }
  turn.oncancel=e=>e.preventDefault();
  turnFull.onclick=()=>request(false);
  const fullscreen=()=>document.fullscreenElement||document.webkitFullscreenElement;
  const installed=()=>navigator.standalone||matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches&&!fullscreen();
  const enter=root.requestFullscreen||root.webkitRequestFullscreen;
  const exit=document.exitFullscreen||document.webkitExitFullscreen;
  const supported=!!(enter&&exit&&(document.fullscreenEnabled??document.webkitFullscreenEnabled));
  let session=0,locked=false,playing=false,wasFull=false;
  function unlock(){
    if(locked){try{screen.orientation.unlock()}catch{}}
    locked=false;
  }
  async function landscape(id){
    if(!handheld()||!screen.orientation?.lock||id!==session||locked)return;
    try{
      await screen.orientation.lock('landscape');
      locked=true;
      if(id!==session)unlock();
    }catch{} // iOS and some embedded browsers leave rotation to the player.
  }
  function update(){
    const full=!!fullscreen();
    button.hidden=!supported||installed();
    button.querySelector('use').setAttribute('href',full?'#i-shrink':'#i-expand');
    const label=full?'Exit full screen':'Full screen';
    button.setAttribute('aria-label',label);
    button.dataset.tip=menuButton.textContent=label;
    menuButton.hidden=button.hidden||!touch.matches;
    turnFull.hidden=button.hidden||full;
    if(full&&!wasFull){
      // A deferred fullscreen entry can put the canvas above an already
      // modal picker. Restore the dialog stack, including the rotate cue,
      // without reopening setup or rebuilding any drafts.
      const stack=[...document.querySelectorAll('dialog')].filter(dialog=>dialog.open);
      if(stack.length){
        const focused=document.activeElement;
        for(const dialog of [...stack].reverse())dialog.close();
        for(const dialog of stack)dialog.showModal();
        if(focused instanceof HTMLElement)focused.focus({preventScroll:true});
      }
    }
    if(!full&&wasFull){
      session++;
      unlock();
      if(playing&&handheld())onExit();
    }
    wasFull=full;
  }
  async function request(auto){
    const id=++session;
    if(supported&&!fullscreen()&&!installed()){
      try{await enter.call(root,{navigationUI:'hide'})}
      catch{
        if(turn.open)turnFull.hidden=true;
        else if(!auto)announce('Full screen unavailable');
      }
    }
    if(id===session)await landscape(id);
  }
  async function leave(){
    session++;
    unlock();
    if(fullscreen()&&exit){
      // Delayed fullscreenchange for Quit must not pause a new ride.
      wasFull=false;
      try{await exit.call(document)}catch{update()}
    }
  }
  for(const event of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(event,update);
  button.onclick=menuButton.onclick=()=>fullscreen()?leave():request(false);
  touch.addEventListener('change',update);
  touch.addEventListener('change',checkOrientation);
  portrait.addEventListener('change',checkOrientation);
  update();
  checkOrientation();
  if(installed()&&turn.open)landscape(session);
  return {
    get blocked(){return turn.open},
    setup(){
      if(!playing&&handheld()&&!fullscreen())request(true);
    },
    play(){
      if(!playing&&handheld())request(true);
      playing=true;
    },
    quit(){
      playing=false;
      if(handheld())leave();
    }
  };
}

// Only the primary touch normally gets a compatibility click. Allow a
// second thumb to operate e.g. Prone without releasing the steering thumb.
export function multiTouchButtons(buttons){
  for(const b of buttons){
    let finger=null;
    b.addEventListener('pointerdown',e=>{
      if(e.pointerType!=='touch'||e.isPrimary||finger!==null)return;
      e.preventDefault();
      finger=e.pointerId;
      b.setPointerCapture(finger);
    });
    b.addEventListener('pointerup',e=>{
      if(finger!==e.pointerId)return;
      finger=null;
      e.preventDefault();
      if(b.contains(document.elementFromPoint(e.clientX,e.clientY)))b.click();
    });
    b.addEventListener('lostpointercapture',e=>{if(finger===e.pointerId)finger=null});
  }
}
