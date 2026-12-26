import {footPrint} from './deck-space.js';
import {outline} from './hull.js';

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

// Use the existing compass, with the board scaled to its actual deck
// outline. Colors are supplemental. A lifted ankle is hollow and the
// markers can pass outside the silhouette. The red trim dot stays visible.
const units=36;
const project=(x,z)=>[60+units*z,60-units*x];
const {sections}=outline(4);
const plan=[...sections.map(([x,w])=>project(x,w)),...sections.map(([x,w])=>project(x,-w)).reverse()];
const path='M'+plan.join('L')+'Z';
export function drawDeckFeet(icon,s){
  const enabled=!!(s.open&&s.foil&&s.stand&&s.tractionLimit!==undefined&&!s.kick);
  if(!enabled&&!icon.hasAttribute('data-grip'))return;
  if(enabled!==icon.hasAttribute('data-grip')){
    icon.toggleAttribute('data-grip',enabled);
    icon.querySelector('.stockNeedle').setAttribute('display',enabled?'none':'inline');
    const planView=icon.querySelector('.footNeedle');
    planView.setAttribute('display',enabled?'inline':'none');
    planView.querySelector('path').setAttribute('d',path);
  }
  if(!enabled)return;
  const {left,right}=footPrint(s);
  const place=(mark,p)=>{
    const [x,y]=project(p.x,p.z);
    mark.setAttribute('cx',x.toFixed(2));mark.setAttribute('cy',y.toFixed(2));
    const lifted=p.lift>1e-9||s.footGap>0;
    mark.setAttribute('fill',lifted?'none':s.sliding||p.margin<0?'#ff9347':'#85fff1');
    mark.setAttribute('stroke',lifted?'white':'#031827');
  };
  place(icon.querySelector('.portFoot'),left);
  place(icon.querySelector('.starFoot'),right);
}
