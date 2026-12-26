// The dry interval uses the same accepted water sample as the solver. A
// banked foil can ventilate even with the center of the wing submerged.
// The lower part is a magnified draft scale, ending at one board thickness.
export function foilHeight(s){
  const {gap,sink,thickness,foilTipCover:cover}=s;
  if(s.kick||s.pastEdge>0||![gap,sink,cover,thickness].every(Number.isFinite)||thickness<=0)return null;
  const dry=gap>0;
  const fraction=dry?gap/(gap+Math.max(0,cover)):-Math.min(1,Math.max(0,sink)/thickness);
  return {fraction,cm:Math.round(100*(dry?gap:-Math.max(0,sink))),breach:cover<=0};
}

export function drawFoilHeight(panel,s){
  if(!s?.foil){
    if(!panel.hidden)panel.hidden=true;
    return;
  }
  if(panel.hidden)panel.hidden=false;
  const sample=foilHeight(s);
  const value=sample?(sample.cm<0?'−'+Math.abs(sample.cm):String(sample.cm)):s.kick?'Air':'—';
  const number=panel.querySelector('b');
  if(number.textContent!==value)number.textContent=value;
  panel.classList.toggle('offline',!sample);
  panel.classList.toggle('breaching',!!sample?.breach);
  if(sample){
    const f=sample.fraction;
    panel.style.setProperty('--board-height',(f<0?22*(1+f):22+78*f).toFixed(2)+'%');
  }
}
