import {$,focusGame} from './dom.js';
import {readSetting,writeSetting} from './storage.js';
// These instruments observe the committed simulation. They never feed
// steering, sail trim or the foil solver. Force is in the shore frame.
import {lbf} from './force-sample.js';
import {knot} from './conditions.js';
const {atan2,cos,sin,exp,abs,min,max,round,PI}=Math;
const types=['pull','work','upwind','off'];
const names=['Pull','Work','Upwind','Off'];
const tips=[
  'Pull at the hands in pounds-force. Gold shows the forward share.',
  'Wing power over ground in aqua. Your hand stroke in gold. Below the line means braking.',
  'Signed upwind speed over ground. Gold marks the best sustained wind angle on this tack.',
  'Wing feedback is off.'
];
// Prefer the three instruments when their canvas text can remain legible
// beside the GPS. Keep narrow phone and short desktop layouts selectable.
export const wideWingFeedback=globalThis.matchMedia?.(
  '(pointer:fine) and (min-width:920px) and (min-height:520px),'+
  '(pointer:coarse) and (min-width:960px) and (min-height:600px) and (orientation:landscape)'
);
const aqua='#72f5e7',gold='#ffca58',muted='#d1e2e9',red='#ff9976';
export function readings(s){
  const f=s.wingNewtons,v=s.velocity,a=s.weather.angle*PI/180;
  const projected=f?(s.airNose&&!s.kick?f.dot(s.airNose):cos(s.turn)*f.x-sin(s.turn)*f.z):0;
  const heading=s.turn+a;
  return {
    pull:f?.length()||0,forward:projected,
    drive:f?.dot(v)||0,stroke:s.pumpPower||0,
    vmg:s.weather.wind?-(v.x*cos(a)+v.z*sin(a))/knot:0,
    angle:atan2(sin(heading),-cos(heading))*180/PI
  };
}
export function feedback(){
  const button=document.createElement('button'),plot=document.createElement('canvas');
  button.id='powerGauge';button.type='button';button.append(plot);
  const summary=document.createElement('span'),label=document.createElement('span'),value=document.createElement('b');
  summary.className='powerSummary';summary.append(label,value);button.append(summary);
  const trim=$('trimPanel'),all=document.createElement('div');
  all.id='wingFeedback';all.hidden=true;
  all.setAttribute('role','group');all.setAttribute('aria-label','Wing feedback');
  trim.append(button);trim.after(all);
  function context(canvas){
    canvas.width=320;canvas.height=88;
    const ctx=canvas.getContext('2d');
    ctx.scale(2,2);
    ctx.textBaseline='middle';ctx.lineJoin=ctx.lineCap='round';
    return ctx;
  }
  const compact=context(plot);
  const wide=types.slice(0,3).map((type,i)=>{
    const canvas=document.createElement('canvas');
    canvas.dataset.feedbackPlot=type;canvas.title=tips[i];
    canvas.setAttribute('role','img');
    all.append(canvas);
    return context(canvas);
  });
  let ctx=compact,active=false;
  let mode,run,t,mean,last,steady=0;
  const recent=[],best=[null,null];
  function layout(){
    const expanded=wideWingFeedback.matches;
    if(expanded&&document.activeElement===button)focusGame();
    button.hidden=expanded||mode===3;
    all.hidden=!expanded||!active;
  }
  function choose(type){
    mode=max(0,types.indexOf(type));
    label.textContent=names[mode]+' ›';
    layout();
    button.title=tips[mode]+' Tap for '+names[(mode+1)%3]+'.';
    button.setAttribute('aria-label',names[mode]+' · '+button.title);
  }
  choose(readSetting('doug.feedback'));
  window.addEventListener('doug-feedback',e=>choose(e.detail));
  wideWingFeedback.addEventListener('change',layout);
  button.onclick=()=>{
    const type=types[(mode+1)%3];
    choose(type);
    writeSetting('doug.feedback',type);
    focusGame();
  };
  /** @param {CanvasTextAlign} align */
  function text(x,y,label,color='#fff',size=13,align='left'){
    ctx.fillStyle=color;ctx.font='800 '+size+'px system-ui,sans-serif';
    ctx.textAlign=align;ctx.fillText(label,x,y);
  }
  function line(x,y,u,v,c,w=2){
    ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
  }
  function chart(key,k,color){
    ctx.beginPath();
    for(const row of recent){
      const x=157-(t-row.t)*43;
      const y=34-max(-7,min(16,row[key]*k));
      ctx.lineTo(x,y);
    }
    ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.stroke();
  }
  function update(s,playing){
    const showing=playing&&!!s.wing&&!s.rope;
    if(showing!==active){active=showing;layout()}
    if(!active)return;
    const now=readings(s),reset=run!==s||s.elapsed<t;
    if(reset){
      run=s;t=s.elapsed;last=-1;mean={...now};steady=0;
      recent.length=0;best.fill(null);
    }
    const dt=s.elapsed-t,k=1-exp(-dt/.12);
    t=s.elapsed;
    for(const key in now)mean[key]+=(now[key]-mean[key])*k;
    if(t-last>=.025){
      last=t;
      recent.push({t,drive:mean.drive,stroke:mean.stroke,angle:now.angle,vmg:mean.vmg});
      while(recent[0].t<t-3.52)recent.shift();
    }
    // Learn from sustained runs on the same tack. A transient burst
    // coming out of a gybe does not define a better upwind heading.
    const side=+(now.angle>0);
    const target=best[side];
    steady=abs(now.angle)<90&&abs(s.angular)<.14&&s.weather.wind&&!s.flagged&&s.stand>.9?steady+dt:0;
    if(steady>=3&&recent.length){
      let sum=0,weight=0,bearing=0;
      for(let i=1;i<recent.length;i++){
        const row=recent[i],span=row.t-max(t-3,recent[i-1].t);
        if(span<=0)continue;
        sum+=row.vmg*span;bearing+=row.angle*span;weight+=span;
      }
      if(weight>2.8&&sum/weight>(target?.speed||0))best[side]={speed:sum/weight,angle:abs(bearing/weight)};
    }
    const wind=!!s.weather.wind;
    if(wideWingFeedback.matches){
      const hasWind=String(wind);
      if(all.dataset.wind!==hasWind)all.dataset.wind=hasWind;
      for(let i=0;i<wide.length;i++)draw(wide[i],i,now,target,wind,false);
    }else if(mode!==3){
      const reading=mode===0?round(lbf(mean.pull))+' lbf':mode===1?round(mean.drive)+' W':mean.vmg.toFixed(1)+' kt';
      if(value.textContent!==reading)value.textContent=reading;
      draw(compact,mode,now,target,wind,true);
    }
  }
  function draw(destination,i,now,target,wind,cycle){
    ctx=destination;
    ctx.clearRect(0,0,160,44);
    if(!cycle){
      const label=i===0?`Pull ${round(lbf(mean.pull))} pounds-force. ${mean.forward<0?'Brake':'Forward pull'} ${round(lbf(abs(mean.forward)))} pounds-force.`:
        i===1?`Wing power ${round(mean.drive)} watts. Arm power ${round(mean.stroke)} watts.`:
        wind?`Signed upwind speed ${mean.vmg.toFixed(1)} knots. Heading ${round(abs(now.angle))} degrees off wind.`:'Calm. No wind angle.';
      if(ctx.canvas.getAttribute('aria-label')!==label)ctx.canvas.setAttribute('aria-label',label);
    }
    if(i===0){
      text(4,10,'PULL',aqua,12);text(154,10,round(lbf(mean.pull))+' lbf','#fff',15,'right');
      line(6,24,154,24,'#456578',5);
      const bar=v=>6+148*min(1,abs(v)/500);
      if(mean.pull>1)line(6,24,bar(mean.pull),24,aqua,5);
      if(abs(mean.forward)>1)line(6,24,bar(mean.forward),24,mean.forward<0?red:gold,5);
      text(4,37,(mean.forward<0?'Brake ':'Drive ')+round(lbf(abs(mean.forward)))+' lbf',gold,11);
      if(cycle)text(154,37,'Tap ›',muted,10,'right');
    }else if(i===1){
      text(4,10,(cycle?'Drive ':'Wing ')+round(mean.drive)+' W',aqua,11);
      text(158,10,'Arm '+round(mean.stroke)+' W',gold,11,'right');
      line(5,34,157,34,'#8097a9',1);
      const range=max(480,...recent.map(row=>max(abs(row.drive),abs(row.stroke))));
      chart('drive',16/range,aqua);chart('stroke',16/range,gold);
    }else{
      if(!wind){text(4,22,'Calm · no wind angle',muted,12);return}
      text(4,9,'UPWIND',aqua,11);
      text(156,9,mean.vmg.toFixed(1)+' kt',mean.vmg<0?red:'#fff',14,'right');
      const at=a=>6+148*min(1,a/100);
      line(6,24,154,24,'#537589',3);
      for(const n of [0,30,60,90])line(at(n),22,at(n),26,muted,1);
      if(target)line(at(target.angle),18,at(target.angle),29,gold,3);
      const x=at(abs(now.angle));line(x,19,x,28,aqua,4);
      text(4,37,round(abs(now.angle))+'°',aqua,11);
      text(156,37,target?'Best '+round(target.angle)+'° · '+target.speed.toFixed(1)+' kt':'Hold upwind 3s',gold,11,'right');
    }
  }
  return {update};
}
