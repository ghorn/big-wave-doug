import {compareLines} from './compare.js';
import {$,focusGame} from './dom.js';
import {fixedStep,simulationHz as hz} from './clock.js';
import {titleCamera} from './title-camera.js';
import {wipeout} from './fall.js';
import {lbf} from './force-sample.js';
import {workChannels} from './trace.js';

function margin(name,metres,rate){
  if(metres==null)return name+' —';
  const movement=rate==null?'':'  '+(rate<0?'−':'+')+Math.abs(rate).toFixed(1)+' m/s';
  return name+' '+Math.round(metres*100)+' cm'+movement;
}
function afterRelease(fall){
  const {depth,newtons}=fall.releaseReading();
  const m=Math.abs(depth);
  return 'Face '+(m>=1?m.toFixed(1)+' m':Math.round(m*100)+' cm')+
    (depth>0?' under':' clear')+(newtons==null?'':' · leash '+Math.round(lbf(newtons))+' lbf');
}
function readings(s,kind){
  if(kind==='Clearance'){
    const c=s.clearance;
    if(!c)return 'Hull gap — · Foil cover —';
    return margin('Hull gap',c.hullM,c.hullRateMps)+' · '+margin('Foil cover',c.frontCoverM,c.frontCoverRateMps);
  }
  if(kind==='Feet'){
    const f=s.footLoad;
    if(!f?.supported)return 'Est. feet · '+(f?.reason||'no sample');
    const lbs=x=>Math.round(lbf(x));
    return 'Est. front '+lbs(f.front)+' · rear '+lbs(f.rear)+' lbf'+(f.limited?' · limit':'');
  }
  if(kind==='Power'){
    const {water:w,air}=workChannels(s.fluidBudget??[]);
    const loss=w?w.profile+w.induced+w.separated+w.freeSurface+w.residual:0;
    const sign=v=>v>0?'+'+v.toFixed(1):v.toFixed(1);
    return (w?'Foil loss '+loss.toFixed(1):'Foil loss —')+
      (air?' · wing '+sign(air.wingWorldTranslationWkg):'')+' W/kg'+
      (w?' · flow '+sign(w.ambient)+' W/kg':'');
  }
  const loads=s.forceSample;
  const force=(p,name)=>p?name+' '+Math.round(p.lift)+' / '+Math.round(p.drag):'';
  const pairs=[force(loads?.hull,'Hull'),force(loads?.foil,'Foil'),force(loads?.wing,'Wing')].filter(Boolean);
  return pairs.length?pairs.join(' · ')+' lbf · lift / drag':'Lift / drag';
}

// A second cursor shares the renderer, never the live rider or input queue.
// Only the explicit practice button discards the original future.
export function replayPanel(view,tape,finish){
  const comparison=compareLines();
  const panel=$('review'),slider=$('replaySeek'),canvas=$('scene');
  const play=$('replayPlay'),take=$('replayBranch'),angle=$('replayView');
  let index=0,metrics=[],detail=false;
  const data=$('replayData');
  data.onclick=()=>{
    if(fall)detail=!detail;
    else{index=(index+1)%metrics.length;cursor=null}
    stale=true;focusGame();
  };
  let cursor,choices,mode,rate=1,tick=0,last=-1,playing=false,stale=false;
  let fall,fallStep=0,steering=[];
  const lens=titleCamera(canvas,()=>!panel.hidden,true);
  const orbit=()=>mode===choices.length;
  function label(){
    angle.querySelector('span').textContent=orbit()?'Orbit':choices[mode].replace('View from the shoulder','Shoulder').replace(' view','');
    angle.setAttribute('aria-label','Replay camera · '+angle.textContent.trim());
    stale=true;
  }
  for(const event of ['pointerdown','wheel','pointermove','pointerup']){
    canvas.addEventListener(event,e=>{
      if(panel.hidden||event==='pointermove'&&!(e instanceof PointerEvent&&e.buttons))return;
      mode=choices.length;label();
    });
  }
  function pause(on=true){
    playing=!on;
    play.setAttribute('aria-label',playing?'Pause replay':'Play replay');
    play.querySelector('use').setAttribute('href',playing?'#i-pause':'#i-play');
  }
  function stopFall(){
    if(fall)fall.clear();
    fall=null;fallStep=0;
  }
  function select(next){
    tick=Math.max(tape.first,Math.min(+slider.max,next));
    pause();
    stale=true;
  }
  function start(views,front,post){
    comparison.setup(tape.comparison());
    choices=views;mode=front;
    const {body,bodyboard,float,foil,open}=tape.seek(tape.first).state;
    metrics=['Forces'];
    if(!(body||bodyboard||float))metrics.push('Feet');
    if(foil)metrics.push('Power');
    if(foil&&open)metrics.push('Clearance');
    detail=false;
    index=0;
    steering=post;
    lens.reset();cursor=null;last=-1;
    rate=1;$('replayRate').textContent='1×';
    slider.min=String(tape.first);slider.max=String(tape.last+post.length);
    $('replayLength').textContent=(+slider.max/hz).toFixed(2)+' s';
    panel.hidden=false;document.body.classList.add('reviewing');
    label();
    select(tape.last-5*hz);
    pause(false);
    focusGame();
  }
  function close(branch){
    const at=Math.round(tick);
    if(branch&&at>=tape.last)return;
    stopFall();
    panel.hidden=true;document.body.classList.remove('reviewing');
    lens.reset();
    pause();
    cursor=null;steering=[];
    finish(branch?at:null);
  }
  function update(dt,dirty){
    if(playing){
      tick=Math.min(tick+dt*hz*rate,+slider.max);
      if(tick>=+slider.max)pause();
    }
    const at=Math.round(tick),after=Math.max(0,at-tape.last);
    if(at===last&&!dirty&&!stale)return;
    if(after<fallStep)stopFall();
    // Jump cuts reset chase smoothing. Contiguous playback keeps its own
    // tracking camera, while large scrubs use the nearest 100 ms checkpoint.
    cursor=tape.seek(at,stale&&last!==at?null:cursor,index?metrics[index]:'');
    const s=cursor.state;
    if(!fall){
      view.draw(s,orbit()?0:mode,dt,orbit()?lens:null);
      if(after)fall=wipeout(view,s,mode,null,true);
    }
    if(fall){
      while(fallStep<after)fall.advance(fixedStep,steering[fallStep++]);
      fall.draw(orbit()?lens.orbit:null);
    }
    const speed=fall?fall.speed:s.speed;
    $('replaySpeed').textContent=(speed*2.23694).toFixed(1)+' mph';
    data.disabled=!fall&&metrics.length<2;
    const next=metrics[(index+1)%metrics.length];
    data.title=fall?(detail?'Show water entry':'Show face clearance and leash load'):
      data.disabled?'Replay':'Show '+next.toLowerCase()+' in replay';
    $('replayForces').textContent=fall?(detail?afterRelease(fall):fall.collision||'Airborne'):readings(s,metrics[index]);
    data.dataset.measure=fall?'fall':metrics[index];
    $('replayTime').textContent=(at/hz).toFixed(2)+' s';
    slider.value=String(at);
    slider.setAttribute('aria-valuetext',(at/hz).toFixed(2)+' seconds');
    take.disabled=at>=tape.last;
    comparison.draw(at);
    last=at;stale=false;
  }
  slider.oninput=()=>select(+slider.value);
  $('replayBack').onclick=()=>close(false);
  take.onclick=()=>close(true);
  $('replayFive').onclick=()=>select(tick-5*hz);
  play.onclick=()=>{
    if(!playing&&tick>=+slider.max)select(tape.first);
    pause(playing);
  };
  $('replayRate').onclick=()=>{
    rate=rate===1?.5:rate===.5?.25:1;
    $('replayRate').textContent=rate+'×';
  };
  angle.onclick=()=>{
    mode=(mode+1)%(choices.length+1);stopFall();lens.reset();cursor=null;label();
  };
  function key(e){
    if(e.code==='Tab'||e.code==='Enter')return;
    e.preventDefault();
    if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
      select(Math.round(tick)+(e.shiftKey?hz:1)*(e.code==='ArrowRight'?1:-1));
    }else if(!e.repeat){
      if(e.code==='Escape'||e.code==='KeyJ')close(false);
      if(e.code==='KeyC')angle.click();
      if(e.code==='Space')play.click();
    }
  }
  return {start,update,pause,key,get active(){return !panel.hidden}};
}
