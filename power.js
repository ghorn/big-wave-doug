// These instruments observe the committed simulation. They never feed
// steering, sail trim or the foil solver. Force is in the shore frame.
import {Vector3} from './vendor/three.module.min.js';
import {knot} from './conditions.js';
const {atan2,cos,sin,exp,abs,min,max,round,PI}=Math;
const types=['pull','work','upwind','off'];
const names=['Pull','Work','Upwind','Off'];
const tips=[
  'Pull at the hands in newtons. The arrow shows the projected force. Gold shows the forward share.',
  'Wing power over ground in aqua. Your hand stroke in gold. Below the line means braking.',
  'Signed upwind speed over ground. Gold marks the best sustained wind angle on this tack.',
  'Wing feedback is off.'
];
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
export function feedback(view){
  const button=document.createElement('button'),plot=document.createElement('canvas');
  button.id='powerGauge';button.type='button';button.append(plot);
  const summary=document.createElement('span'),label=document.createElement('span'),value=document.createElement('b');
  summary.className='powerSummary';summary.append(label,value);button.append(summary);
  document.getElementById('trimPanel').append(button);
  plot.width=320;plot.height=88;
  const ctx=plot.getContext('2d');
  ctx.scale(2,2);
  ctx.textBaseline='middle';ctx.lineJoin=ctx.lineCap='round';
  const marker=document.createElement('div');
  marker.id='gripForce';marker.setAttribute('aria-hidden','true');
  document.querySelector('main').append(marker);
  const from=new Vector3(),to=new Vector3(),force=new Vector3();
  let mode,run,t,mean,last,steady=0;
  const recent=[],best=[null,null];
  function choose(type){
    mode=max(0,types.indexOf(type));
    label.textContent=names[mode]+' ›';
    button.hidden=mode===3;
    marker.hidden=true;
    button.title=tips[mode]+' Tap for '+names[(mode+1)%3]+'.';
    button.setAttribute('aria-label',names[mode]+' · '+button.title);
  }
  let saved;
  try{saved=localStorage.getItem('doug.feedback')}catch{}
  choose(saved);
  window.addEventListener('doug-feedback',e=>choose(e.detail));
  button.onclick=()=>{
    const type=types[(mode+1)%3];
    choose(type);
    try{localStorage.setItem('doug.feedback',type)}catch{}
    document.getElementById('scene').focus({preventScroll:true});
  };
  function text(x,y,label,color='#fff',size=13,align='left'){
    ctx.fillStyle=color;ctx.font='800 '+size+'px system-ui,sans-serif';
    ctx.textAlign=align;ctx.fillText(label,x,y);
  }
  function line(x,y,u,v,c,w=2){
    ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
  }
  function field(s){
    const wing=view.doug.rig.windGrip;
    if(!wing?.visible||s.stand<.46||mean.pull<4||s.flagged)return;
    wing.getWorldPosition(from);
    to.copy(from).addScaledVector(force,1.1/(135+mean.pull));
    from.project(view.camera);to.project(view.camera);
    if(abs(from.z)>1||abs(from.x)>.95||abs(from.y)>.91)return;
    const dx=(to.x-from.x)*innerWidth*.5*s.handedness,dy=(from.y-to.y)*innerHeight*.5;
    const length=min(109,Math.hypot(dx,dy));
    if(length<7)return;
    marker.hidden=false;
    const x=(1+from.x*s.handedness)*innerWidth*.5,y=(1-from.y)*innerHeight*.5;
    marker.style.transform='translate('+x+'px,'+y+'px) rotate('+atan2(dy,dx)+'rad)';
    marker.style.width=length+'px';
    marker.style.color=mean.forward>0?aqua:red;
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
    marker.hidden=true;
    if(!playing||!s.wing||s.rope)return;
    const now=readings(s),reset=run!==s||s.elapsed<t;
    if(reset){
      run=s;t=s.elapsed;last=-1;mean={...now};steady=0;
      recent.length=0;best.fill(null);force.set(0,0,0);
    }
    const dt=s.elapsed-t,k=1-exp(-dt/.12);
    t=s.elapsed;
    for(const key in now)mean[key]+=(now[key]-mean[key])*k;
    if(s.wingNewtons)force.lerp(s.wingNewtons,k);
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
    if(mode===3)return;
    const reading=mode===0?round(mean.pull)+' N':mode===1?round(mean.drive)+' W':mean.vmg.toFixed(1)+' kt';
    if(value.textContent!==reading)value.textContent=reading;
    ctx.clearRect(0,0,160,44);
    if(mode===0){
      field(s);
      text(4,10,'PULL',aqua,12);text(154,10,round(mean.pull)+' N','#fff',15,'right');
      line(6,24,154,24,'#456578',5);
      const bar=v=>6+148*min(1,abs(v)/500);
      if(mean.pull>1)line(6,24,bar(mean.pull),24,aqua,5);
      if(abs(mean.forward)>1)line(6,24,bar(mean.forward),24,mean.forward<0?red:gold,5);
      text(4,37,(mean.forward<0?'Brake ':'Drive ')+round(abs(mean.forward))+' N',gold,11);
      text(154,37,'Tap ›',muted,10,'right');
    }else if(mode===1){
      text(4,10,'Drive '+round(mean.drive)+' W',aqua,11);
      text(158,10,'Arm '+round(mean.stroke)+' W',gold,11,'right');
      line(5,34,157,34,'#8097a9',1);
      const range=max(480,...recent.map(row=>max(abs(row.drive),abs(row.stroke))));
      chart('drive',16/range,aqua);chart('stroke',16/range,gold);
    }else{
      if(!s.weather.wind){text(4,22,'Calm · no wind angle',muted,12);return}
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
