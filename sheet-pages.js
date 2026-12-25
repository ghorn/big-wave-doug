import {$} from './dom.js';
import {activeBreak,courseLength} from './breaks.js';
import {getSetup,fixedLaunch} from './conditions.js';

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
  $('thumbHelp').textContent=fixed?'Use the right stick. Slide sideways to steer.':'Steer on the right. Tap or hold on the left.';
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
  $('flagHint').textContent='Flag or grab. While flagged, ↑ pumps legs.';
  $('draftHint').hidden=$('splitHint').hidden=fixed||!!site.open;
  $('stanceInfo').parentElement.hidden=$('railHint').hidden=$('guideStance').parentElement.hidden=fixed;
  $('stanceInfo').textContent=stance(site,wing);
  $('guideStance').textContent=wing?(touch?'Prone':'X'):touch?(paddle?'Stand':'Get down'):'Space';
  $('stanceHint').textContent=wing?(touch?'Lie down. Hold the action button to bail.':'Lie down. Hold Space to bail.'):'Tap to stand'+(site.open?' or lie down':', lie down or grab midair')+'. Hold to bail.';
  for(const id of ['guidePower','guideBack','guideDrop','guideCarve'])$(id).parentElement.hidden=wing||fixed;
  $('guidePower').textContent=touch?(paddle?'Paddle':foil?'Pump':'Drive'):'↑';
  $('powerHint').textContent=foil?(paddle?'Paddle into the wave. ':'')+'Once up, tap ↑ to pump forward.':
    paddle?'Paddle 4–7 s. Drive forward once up.':'Drive forward to carry speed.';
  $('guideBack').textContent=touch?(foil?'Back':'Dig'):'↓';
  $('guideBack').nextElementSibling.textContent=foil?'Shift back. Alternate ↑ and ↓ for a stronger leg pump.':'Brake. Add ↓ to cut hard or ↑ to carve wide.';
  $('guideCarve').textContent=site.shoreward?'← / →':right?'→':'←';
  $('guideDrop').textContent=site.shoreward?'↑':right?'←':'→';
  $('guideFirst').textContent=site.shoreward?'Hold either rail':'Weight the '+(right?'right':'left')+' rail';
  $('guideOther').textContent=site.shoreward?'Lean forward':'Weight the '+(right?'left':'right')+' rail';
  $('cueHint').textContent=site.open?' to carve.':' at the cue.';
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
