import {$} from './dom.js';
import {activeBreak,courseLength} from './breaks.js';
import {getSetup,fixedLaunch} from './conditions.js';

// Learn from player actions only. A title demo or steering forecast can
// run full rides, but neither should teach the player a control.
export function takeoffHelp({rideClock=true}={}){
  let paddled=false,stood=false;
  const due=seconds=>seconds>=5-1e-9&&seconds<8;
  return {
    press(s,key){
      if(s.open||s.tow||s.wing||s.wantStand)return;
      if(key==='forward')paddled=true;
      if(key==='stance'&&!fixedLaunch(s.gear))stood=true;
    },
    hint(s,touch){
      if(s.open||s.tow||s.wing||s.outside||s.backside||s.kick||s.end||s.wantStand)return '';
      if(s.stage==='paddle'&&!paddled&&due(s.elapsed)){
        const action=s.body?'swim':s.float||s.bodyboard?'kick':'paddle';
        return (touch?'Push ↑':'↑')+' to '+action;
      }
      // Share one quiet period with the paddle hint. A second five
      // seconds after capture can put the first cue behind the closeout.
      // Retain the old clock for matched tutorial comparisons.
      const standCueAt=rideClock?Math.max(5,s.caughtAt):s.caughtAt+5;
      const sinceStandCue=s.elapsed-standCueAt;
      if(!stood&&s.stage==='prone'&&s.caughtAt&&!fixedLaunch(s.gear)&&
        sinceStandCue>=-1e-9&&sinceStandCue<3){
        return touch?'Tap Stand':'Space to stand';
      }
      return '';
    }
  };
}

function summary(site,gear,launch){
  switch(gear){
    case 'body':return 'Brent glides with one arm out in front.';
    case 'float':return 'Savannah also sips when you kick or brake.';
    case 'boogie':return 'Kick into the swell. Release to hold the rails.';
    case 'wing':return site.open?'Turn downwind onto a swell, flag the wing and surf across the face.':'Ease the wing on the drop. Carve across the face.';
  }
  if(launch==='tow')return 'Build speed behind the ski, then release.';
  const goal=site.shoreward?'The peak breaks both ways. Turn left or right into clean water. Ride toward shore':
    'Paddle into the swell and ride down the line';
  return goal+' for the '+courseLength(site)+' m split.';
}
function stance(site,wing){
  if(wing)return 'Face the wing. Your feet switch after the turn settles on the new tack.';
  if(site.open)return 'In the weather settings, ↑ is straight ahead at launch.';
  if(site.id==='wedge')return 'Goofy, frontside. Lean back and turn up the face to kick out before the closeout.';
  if(site.shoreward)return 'Goofy, shoreward drop.';
  return site.hand<0?'Goofy, backside.':'Goofy, frontside.';
}
// Build the guide from the committed setup on open. Picker drafts and
// the visibility of rows left by the previous ride are never inputs.
function controls(touch){
  const site=activeBreak(),{gear,launch}=getSetup(site);
  const fixed=!!fixedLaunch(gear),wing=gear==='wing',foil=gear==='foil',paddle=launch==='paddle';
  const right=site.hand<0;
  $('summary').textContent=summary(site,gear,launch);
  $('thumbHelp').hidden=!touch;
  const mode=touch&&!fixed&&!foil?$('twoThumbs').dataset.style:'';
  const split=wing&&['assist','lean','sweep'].includes(mode);
  const feet=gear==='surf'&&mode==='feet',twist=gear==='surf'&&mode==='twist';
  $('thumbHelp').textContent=split?'Front foot side trims height. Pads swap with feet.':
    feet?'Once standing, work one foot with each thumb.':
    twist?'Once standing, steer with the board and shoulders.':
    fixed?'Use the right stick. Slide sideways to steer.':'Steer on the right. Tap or hold on the left.';
  $('wingTurnHint').textContent=split?{
    assist:'Board turns. Tilt Wing left for drive, right for lift.',
    lean:'Turn on Board. Lean with the turn on Wing.',
    sweep:'Slide Wing to Nose or Tail. Lean on Balance.'
  }[mode]:'Carve across the wind to build speed.';
  $('bodyHelp').hidden=gear!=='body';
  $('boogieHelp').hidden=gear!=='boogie';
  $('floatHelp').hidden=gear!=='float';
  $('floatKick').textContent=$('kickKey').textContent=touch?'Kick':'↑';
  $('floatBrake').textContent=touch?'Brake':'↓';
  $('trimKey').textContent=touch?'Back':'↓';
  $('towHelp').hidden=launch!=='tow';
  $('towKey').textContent=touch?'Release':'Space';
  $('openHint').hidden=!site.open;
  $('wingNote').hidden=$('wingHelp').hidden=!wing;
  $('foilHelp').hidden=!foil&&!wing;
  $('sheetKey').textContent=touch?'Sheet in':'↓';
  $('easeKey').textContent=touch?'Ease':'↑';
  $('flagKey').textContent=touch?'Flag':'Space';
  $('flagHint').textContent=split?'Flag or grab. Full ↑ on front pad pumps legs.':'Flag or grab. While flagged, ↑ pumps legs.';
  $('draftHint').hidden=$('splitHint').hidden=fixed||!!site.open;
  $('stanceInfo').parentElement.hidden=$('railHint').hidden=$('guideStance').parentElement.hidden=fixed;
  $('stanceInfo').textContent=stance(site,wing);
  $('guideStance').textContent=wing?(touch?'Prone':'X'):touch?(paddle?'Stand':'Get down'):'Space';
  $('stanceHint').textContent=wing?(touch?'Lie down. Hold the action button to bail.':'Lie down. Hold Space to bail.'):'Tap to stand'+(site.open?' or lie down':', lie down or grab midair')+'. Hold to bail.';
  for(const id of ['guidePower','guideBack','guideDrop','guideCarve'])$(id).parentElement.hidden=wing||fixed;
  $('guidePower').textContent=touch?(paddle?'Paddle':foil?'Pump':'Drive'):'↑';
  $('powerHint').textContent=foil?(paddle?'Paddle into the wave. ':'')+'Once up, tap ↑ to pump forward.':
    paddle?'Paddle until Prone. Drive forward once up.':'Drive forward to carry speed.';
  $('guideBack').textContent=touch?(foil?'Back':'Dig'):'↓';
  $('guideBack').nextElementSibling.textContent=foil?'Shift back. Alternate ↑ and ↓ for a stronger leg pump.':'Brake. Add ↓ to cut hard or ↑ to carve wide.';
  $('guideCarve').textContent=site.shoreward?'← / →':right?'→':'←';
  $('guideDrop').textContent=site.shoreward?'↑':right?'←':'→';
  $('guideFirst').textContent=site.shoreward?'Hold either rail':'Weight the '+(right?'right':'left')+' rail';
  $('guideOther').textContent=site.shoreward?'Lean forward':'Weight the '+(right?'left':'right')+' rail';
  $('cueHint').textContent=site.open?' to carve.':' near the bottom of the drop.';
  if(feet||twist){
    $('powerHint').textContent=paddle?'Paddle until you catch the wave.':'Push up on the front pad to load the nose.';
    $('guideCarve').textContent='Front';
    $('guideFirst').textContent='Press up';
    $('cueHint').textContent=' for nose weight. Move sideways to carve.';
    $('guideDrop').textContent=feet?'Back':'Twist';
    $('guideOther').textContent=feet?'Roll both feet':'Wind your shoulders';
    $('guideTip').textContent=feet?' onto the same rail to turn harder.':' sideways, then unwind into the turn.';
    $('guideBack').textContent='↑ ↓';
    $('guideBack').nextElementSibling.textContent=feet?'Push up on Back to load the tail. Pull down to flex.':'Pull down on Shoulders to crouch. Push up to extend.';
    return;
  }
  $('guideTip').textContent=site.open?' to carve right.':site.shoreward?' toward either open shoulder. Distance counts toward shore.':' to drop for speed or correct the turn.';
}

export function sheetPages(sheet){
  function fitResult(){
    if(!sheet.open||sheet.dataset.card!=='end')return;
    delete sheet.dataset.compact;
    for(const key of ['place','record','tip']){
      if(sheet.scrollHeight<=sheet.clientHeight+1)break;
      sheet.dataset.compact=key;
    }
  }
  window.addEventListener('resize',fitResult);
  return {open(type,touch){
    sheet.dataset.card=type;
    if(type==='help')controls(touch);
    if(type==='end')fitResult();
  }};
}
