// All the active controls share one card. The picker already chooses
// the applicable rows, key labels and direction for this break.
export function sheetPages(sheet){
  const find=id=>document.getElementById(id);
  function controls(){
    const touch=!find('thumbHelp').hidden;
    const tow=!find('towHelp').hidden;
    const wing=!find('wingHelp').hidden;
    const open=!find('openHint').hidden;
    const paddle=!tow&&!wing;
    if(tow&&!wing)find('summary').textContent='Build speed behind the ski, then release.';
    if(tow&&touch)find('towKey').textContent='Release';
    const body=!find('bodyHelp').hidden;
    find('thumbHelp').textContent=body?'Right thumb steers and swims.':
      'Steer on the right. Tap or hold on the left.';
    find('powerHint').textContent=paddle?'Paddle 4–7 s. Drive forward once up.':'Drive forward to carry speed.';
    find('stanceHint').textContent='Tap to stand'+(open?' or lie down':', lie down or grab midair')+'. Hold to bail.';
    find('cueHint').textContent=open?' to carve.':' at the cue.';
    if(!touch)find('guideStance').textContent='Space';
    if(wing)find('summary').textContent=open?'Turn downwind onto a swell, flag the wing and surf across the face.':'Ease the wing on the drop. Carve across the face.';
    if(body)find('summary').textContent='Brent bodysurfs with fins. No stance button needed.';
    if(!find('floatHelp').hidden)find('summary').textContent='Savannah also sips when you kick or brake.';
  }
  function fitResult(){
    if(!sheet.open||sheet.dataset.card!=='end')return;
    delete sheet.dataset.compact;
    for(const key of ['place','record','tip']){
      if(sheet.scrollHeight<=sheet.clientHeight+1)break;
      sheet.dataset.compact=key;
    }
  }
  window.addEventListener('resize',fitResult);
  return {open(type){
    sheet.dataset.card=type;
    if(type==='help')controls();
    if(type==='end')fitResult();
  }};
}
