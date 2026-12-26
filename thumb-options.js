import {$} from './dom.js';
import {readSetting,writeSetting} from './storage.js';

// Keep an independent, reversible choice for each sport. Toggling the
// second pad never forgets the selected way of using it.
const styles={
  wing:[
    ['assist','Assist','Front thumb steers and trims. Rear sheets and tilts the wing.'],
    ['lean','Lean','Steer with the front thumb. Lean and sheet with the rear.'],
    ['sweep','Sweep','Front balances and trims. Slide the wing toward Nose or Tail to steer.']
  ],
  surf:[
    ['feet','Feet','Each pad loads one foot. Roll onto the same rail to carve.'],
    ['twist','Twist','Front controls the board. Rear controls the shoulders.']
  ]
};
export function makeThumbOptions(reset){
  const button=$('twoThumbs');
  const menu=document.createElement('select');
  menu.id='thumbMode';
  menu.setAttribute('aria-label','Two-thumb control style');
  let sport='',enabled=false,style='';
  function show(){
    const description=styles[sport].find(row=>row[0]===style)[2];
    button.setAttribute('aria-pressed',String(enabled));
    button.title='Two thumbs · '+description;
    menu.title=description;
    if(enabled&&!button.hidden){
      if(menu.previousElementSibling!==button)button.after(menu);
      menu.value=style;
    }else menu.remove();
    button.dataset.style=enabled?style:'';
  }
  const key=()=>sport==='wing'?'doug.twoThumbs':'doug.surfThumbs';
  button.onclick=()=>{
    reset();
    enabled=!enabled;
    writeSetting(key(),enabled?'1':'0');
    show();
  };
  menu.onchange=()=>{
    reset();
    style=menu.value;
    writeSetting(key()+'.style',style);
    show();
  };
  function sync(wing,visible){
    const use=wing?'wing':'surf';
    if(sport!==use){
      sport=use;
      enabled=readSetting(key())==='1';
      const value=readSetting(key()+'.style');
      const options=styles[sport];
      style=options.find(r=>r[0]===value)?.[0]??options[0][0];
      menu.replaceChildren(...options.map(([id,label])=>new Option(label,id)));
    }
    button.hidden=!visible;
    show();
  }
  return {sync,get current(){return enabled?style:''},get sport(){return sport}};
}
