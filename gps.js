import {focusGame} from './dom.js';
import {activeBreak} from './breaks.js';
import {shores,southPier,northPier,span as bridge,rock} from './strait.js';
// GPS uses horizontal position and ground speed. The water and the camera can
// move independently. The Bay uses north up. Other plots map +Z up
// the chart and mirror X according to the break's handedness.
const {cos,sin,PI,min,max,hypot,round,abs}=Math;
const mph=3600/1609.344;
const ramp=['#62aaff','#24f4ec','#83f399','#ffde50','#ff7056'];
const colors=Array.from({length:41},(_,i)=>{
  const j=min(3,Math.floor(i/10));
  const channels=[1,3,5].map(k=>{
    const v=p=>parseInt(ramp[p].slice(k,k+2),16);
    return round(v(j)+(v(j+1)-v(j))*(i/10-j));
  });
  return 'rgb('+channels.join(',')+')';
});
const ink='#032238',aqua='#70f6df',sky='#94d6ff';

export function makeGPS(){
  const button=document.createElement('button'),canvas=document.createElement('canvas');
  button.type='button';
  button.id='gps';
  button.append(canvas);
  document.querySelector('main').append(button);
  const ctx=canvas.getContext('2d');
  let w=0,h=0,bay=false,overview=false;
  // The other HUD elements also change every frame. Avoid forcing layout
  // after each of those updates just to measure this canvas.
  const resize=new ResizeObserver(([entry])=>{
    w=entry.contentRect.width;h=entry.contentRect.height;
  });
  resize.observe(canvas);
  function expand(on){
    button.setAttribute('aria-expanded',String(on));
    button.setAttribute('aria-label',!on?'Show GPS track':overview?'Zoom in on GPS track':'Minimize GPS track');
    button.title=on&&overview?'San Francisco Bay · North up · Click to zoom to the local track':on?'GPS · Launch ring, board heading and speed over ground. Wind points downwind. Click to minimize.':'Show GPS track';
  }
  // Start folded on phones so the player can see past the right thumb.
  expand(!matchMedia('(pointer:coarse) and (max-height:550px), (pointer:coarse) and (max-width:550px)').matches);
  button.onclick=()=>{
    const opening=button.getAttribute('aria-expanded')==='false';
    const zoom=overview&&!opening;
    overview=bay&&opening;
    expand(zoom||opening);
    focusGame();
  };

  // Keep eight minutes of fixes at 5 Hz. The launch point and extent survive
  // indefinitely, even after the rolling window wraps during a long session.
  const fixes=new Array(2400),passage=[];
  // Keep decimated fixes on long Bay trips after the detailed plot wraps.
  // Thin in place when the history fills, keeping the original launch.
  let interval;
  let count,next,launch,x0,x1,y0,y1;
  function reset(){
    count=next=0;launch=null;interval=10;passage.length=0;
    bay=activeBreak().id==='crissy';overview=bay;
    button.removeAttribute('aria-description');
    expand(button.getAttribute('aria-expanded')==='true');
  }
  reset();
  const chartX=s=>bay?1:-s.handedness;
  const fix=s=>({x:chartX(s)*s.position.x,y:bay?s.position.z:-s.position.z,
    speed:hypot(s.velocity.x,s.velocity.z)*mph});
  function indicator(label,color,x,y,direction){
    ctx.fillStyle=color;
    if(direction!=null){
      ctx.save();ctx.translate(x,y);ctx.rotate(direction);
      ctx.strokeStyle=color;ctx.lineWidth=2;
      ctx.beginPath();ctx.moveTo(-5,0);ctx.lineTo(5,0);
      ctx.moveTo(1,-4);ctx.lineTo(5,0);ctx.lineTo(1,4);ctx.stroke();ctx.restore();
      x-=10;
    }
    ctx.textAlign='right';ctx.fillText(label,x,y+.7);ctx.textAlign='left';
  }
  function record(s){
    if(s.elapsed+1e-7<next)return;
    const p=fix(s);
    if(!launch){
      launch=p;
      x0=x1=p.x;y0=y1=p.y;
      if(s.open){
        const drift=chartX(s)*s.weather.current;
        button.setAttribute('aria-description',drift?
          'Current '+abs(drift).toFixed(1)+' knots toward the '+(drift>0?'right':'left')+' of the chart':'Slack current');
      }
    }
    if(bay&&count%interval===0){
      if(passage.length>=2400){
        for(let i=0;i<1200;i++)passage[i]=passage[2*i];
        passage.length=1200;interval*=2;
      }
      passage.push(p);
    }
    fixes[count++%fixes.length]=p;
    next=s.elapsed+.2;
    x0=min(x0,p.x);x1=max(x1,p.x);y0=min(y0,p.y);y1=max(y1,p.y);
  }

  function draw(s){
    if(button.getAttribute('aria-expanded')==='false')return;
    if(!launch)record(s);
    const dpr=min(2,devicePixelRatio);
    if(!w||!h){w=canvas.clientWidth;h=canvas.clientHeight}
    if(!w||!h)return;
    if(canvas.width!==round(w*dpr)||canvas.height!==round(h*dpr)){
      canvas.width=round(w*dpr);canvas.height=round(h*dpr);
    }
    ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    ctx.clearRect(0,0,w,h);
    const small=w<140,band=small?18:25,header=s.open?(small?26:34):band;
    const plot=h-header-band;
    const here=fix(s);
    // Fit the ride until zooming farther out would erase the shape of turns.
    // Then follow Doug, keeping as much of the earlier route in view as fits.
    const width=w-28,height=max(1,plot-26);
    const left=min(x0,here.x),right=max(x1,here.x),topY=min(y0,here.y),base=max(y1,here.y);
    const fit=min(width/max(28,right-left),height/max(28,base-topY));
    const scale=overview?min((w-17)/max(6210,2*abs(here.x)+600),
      max(1,plot-9)/max(3890,2*abs(here.y+1300)+400)):max(min(width,height)/260,fit);
    const follow=max(.35,fit/scale);
    const center=(a,b,v,span)=>v+max(-span/2,min((a+b)/2-v,span/2))*follow;
    const cx=overview?0:center(left,right,here.x,width/scale),cy=overview?-1300:center(topY,base,here.y,height/scale);
    const X=x=>w/2+(x-cx)*scale,Y=y=>header+plot/2+(y-cy)*scale;
    const x=X(here.x),y=Y(here.y),ox=X(launch.x),oy=Y(launch.y);
    const span=(small?21:34)/scale;
    const step=10**Math.floor(Math.log10(span));
    const metres=step*(span>=5*step?5:span>=2*step?2:1);
    const grid=metres*scale;
    ctx.lineCap='round';ctx.lineJoin='round';
    ctx.save();ctx.beginPath();ctx.rect(0,header,w,plot);ctx.clip();
    ctx.beginPath();
    for(let i=ox%grid;i<w;i+=grid){ctx.moveTo(i,header);ctx.lineTo(i,h-band)}
    for(let i=oy%grid;i<h;i+=grid){ctx.moveTo(0,i);ctx.lineTo(w,i)}
    ctx.lineWidth=1;ctx.strokeStyle='#a7f3f527';ctx.stroke();
    if(bay){
      const pen=(p,move=false)=>ctx[move?'moveTo':'lineTo'](X(p[0]),Y(p[1]));
      ctx.strokeStyle='#86b6af';ctx.lineWidth=1.15;ctx.fillStyle='#54807888';
      shores.forEach(path=>{
        ctx.beginPath();pen(path[0],true);
        for(const p of path)pen(p);
        ctx.closePath();ctx.fill();ctx.stroke();
      });
      ctx.beginPath();pen(bridge(-1145),true);pen(bridge(900));
      ctx.strokeStyle='#ff8d57';ctx.lineWidth=2;ctx.stroke();
      for(const [px,py] of [southPier,northPier]){
        ctx.fillStyle='#ffb349';
        ctx.fillRect(X(px)-2,Y(py)-1,4,3);
      }
      if(overview){
        ctx.font='bold '+(w<140?9:11)+'px system-ui';ctx.fillStyle='#fff';
        ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText('Gate',max(13,min(X(southPier[0]),X(0)-30)),Y(southPier[1])+8);
        ctx.fillText('Alcatraz',min(w-(w<140?20:26),X(rock[0])),Y(rock[1])-10);
        ctx.fillText('Crissy',X(0),min(h-band-6,Y(0)+13));
      }
    }
    const sailing=s.wing||s.open;
    const windy=sailing&&s.weather.wind>0,angle=s.weather.angle*PI/180;
    const wind=bay?angle:Math.atan2(-sin(angle),-s.handedness*cos(angle));
    if(windy){
      ctx.save();ctx.translate(x,y);ctx.rotate(wind);
      ctx.setLineDash([4,5]);ctx.strokeStyle='#7bffe185';
      ctx.beginPath();ctx.moveTo(-2*w,0);ctx.lineTo(2*w,0);ctx.stroke();
      ctx.setLineDash([]);ctx.strokeStyle='#7bffe1b5';ctx.lineWidth=1.5;
      for(const d of [-1,1]){
        const dx=(small?21:31)*d;
        ctx.beginPath();ctx.moveTo(dx-3,-3);ctx.lineTo(dx,0);ctx.lineTo(dx-3,3);ctx.stroke();
      }
      ctx.restore();
    }

    // Batch adjacent segments with the same speed swatch.
    let prev=null,px,py,paint=null;
    ctx.lineWidth=small?2.7:3.6;
    const total=overview?passage.length:count;
    for(let i=max(0,total-fixes.length);i<=total;i++){
      const p=i===total?here:overview?passage[i]:fixes[i%fixes.length];
      const nx=X(p.x),ny=Y(p.y);
      // Skip invisible segments of old tracks on long runs.
      if(prev&&max(nx,px)>=0&&min(nx,px)<=w&&max(ny,py)>=header&&min(ny,py)<=h-band){
        const color=colors[min(40,round((prev.speed+p.speed)/2))];
        if(color!==paint){
          if(paint)ctx.stroke();
          ctx.beginPath();ctx.moveTo(px,py);
          ctx.strokeStyle=paint=color;
        }
        ctx.lineTo(nx,ny);
      }else if(paint){
        ctx.stroke();paint=null;
      }
      prev=p;px=nx;py=ny;
    }
    if(paint)ctx.stroke();
    ctx.lineWidth=2;
    // Off the chart, the launch ring becomes a return bearing at the edge.
    const limitX=ox>x?w-7:7,limitY=oy>y?h-band-7:header+7;
    const portion=min(1,ox===x?1:(limitX-x)/(ox-x),oy===y?1:(limitY-y)/(oy-y));
    ctx.save();ctx.translate(x+(ox-x)*portion,y+(oy-y)*portion);
    if(portion<1){
      ctx.rotate(Math.atan2(oy-y,ox-x));
      ctx.beginPath();ctx.moveTo(6,0);ctx.lineTo(-2,-4);ctx.lineTo(-2,4);
      ctx.fillStyle='white';ctx.fill();ctx.translate(-3,0);
    }
    ctx.beginPath();ctx.arc(0,0,small?3:4,0,2*PI);
    ctx.fillStyle=ink;ctx.fill();ctx.strokeStyle='white';ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(x,y);ctx.rotate(bay?PI/2-s.turn:-(s.turn+PI/2)*s.handedness);
    if(small)ctx.scale(.78,.78);
    ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(6,7);ctx.lineTo(0,4);ctx.lineTo(-6,7);
    ctx.closePath();ctx.strokeStyle=ink;ctx.stroke();ctx.fillStyle='white';ctx.fill();
    ctx.restore();
    ctx.restore();

    ctx.fillStyle='#021e3357';
    ctx.fillRect(0,0,w,header);ctx.fillRect(0,h-band,w,band);
    ctx.textBaseline='middle';
    ctx.font='bold '+(small?9:11)+'px "Avenir Next",Arial,sans-serif';
    ctx.fillStyle='white';
    const pad=small?6:11,top=s.open?header/4:band/2,bottom=h-band/2;
    ctx.fillText(overview?'N ↑':'GPS',pad,top+.7);
    const wx=w-(s.open&&w<98?24:small?27:37);
    const label=!sailing?'SHORE':!windy?'CALM':w>=165?'WIND '+s.weather.wind+' kt':'WIND';
    indicator(label,aqua,wx,top,windy?wind:sailing?null:-PI/2);
    if(s.open){
      // The prescribed drift is always along the simulation X axis.
      // Show the same vector on the overview and the zoomed chart.
      const drift=chartX(s)*s.weather.current;
      const value=drift?abs(drift).toFixed(1)+' kt':'SLACK';
      indicator((w<112?'CUR ':'CURRENT ')+value,sky,wx,3*top,drift?(drift>0?0:PI):null);
    }
    ctx.lineWidth=1.7;ctx.strokeStyle='white';
    ctx.beginPath();if(overview){ctx.moveTo(w-pad-4,top-4);ctx.lineTo(w-pad-4,top+4)}ctx.moveTo(w-pad-8,top);ctx.lineTo(w-pad,top);ctx.stroke();

    // Exact scale bar and speed ramp. GPS speeds are mph like the main HUD.
    ctx.fillStyle='white';ctx.strokeStyle='#d8ffff';
    ctx.lineWidth=1.2;
    const mid=small?16:29,bar=bottom+(small?6:8);
    ctx.beginPath();ctx.moveTo(mid-grid/2,bar-2);ctx.lineTo(mid-grid/2,bar);
    ctx.lineTo(mid+grid/2,bar);ctx.lineTo(mid+grid/2,bar-2);ctx.stroke();
    ctx.textAlign='center';ctx.fillText(metres>=1000?metres/1000+'km':metres+'m',mid,bottom-1.5);
    if(small){
      ctx.fillText('40+',w-14,bottom-3);
      ctx.fillText('mph',w-14,bottom+4);
    }else{
      ctx.textAlign='right';ctx.fillText('40+ mph',w-pad,bottom+.7);
    }
    ctx.textAlign='right';
    const lo=small?43:64,hi=small?w-29:w-pad-ctx.measureText('40+ mph').width-6;
    ctx.fillText('0',lo-6,bottom+.7);
    ctx.textAlign='left';
    const gradient=ctx.createLinearGradient(lo,bottom,hi,bottom);
    ramp.forEach((color,i)=>gradient.addColorStop(i/4,color));
    ctx.strokeStyle=gradient;ctx.lineWidth=4;
    ctx.beginPath();ctx.moveTo(lo,bottom);ctx.lineTo(hi,bottom);ctx.stroke();
    if(!small){
      ctx.beginPath();ctx.arc(lo+(hi-lo)*min(1,here.speed/40),bottom,3.5,0,2*PI);
      ctx.lineWidth=1;ctx.strokeStyle=ink;ctx.fill();ctx.stroke();
    }
  }
  return {reset,record,draw};
}
