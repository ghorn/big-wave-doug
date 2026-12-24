// A short history of measured operating points. Each point is sampled
// from a real midpoint force evaluation. No angle sweep or replay.
const colors={hull:'#65f3e5',foil:'#ffc762',wing:'#e1bcff'};
function end(x){
  const p=10**Math.floor(Math.log10(x));
  return p*([1,2,4,6,8].find(y=>y*p>=x)||10);
}
const value=x=>Math.abs(x)<10?x.toFixed(1):String(Math.round(x));
const font=' "Avenir Next",system-ui,sans-serif';

export function polarPanel(canvas,button,params){
  const ctx=canvas.getContext('2d');
  let active=params.has('polar')&&params.get('polar')!=='0',run,last=-1;
  const trail=[];
  function reset(s){
    run=s;trail.length=0;last=-1;
    if(s){s.inspectForces=active;s.forceSample=null}
    button.setAttribute('aria-pressed',String(active));
    canvas.hidden=!active||!s;
    canvas.dataset.plots=s?.wing?'2':'1';
  }
  function toggle(){active=!active;reset(run)}
  button.onclick=toggle;
  reset(null);
  function record(s){
    if(s.forceSample&&s.elapsed-last>.049){
      trail.push(s.forceSample);
      if(trail.length>100)trail.shift();
      last=s.elapsed;
    }
  }
  function text(x,y,msg,color,size,align='left'){
    ctx.textAlign=align;ctx.fillStyle=color;ctx.font='bold '+size+'px'+font;
    ctx.fillText(msg,x,y);
  }
  function chart(s,keys,width,height){
    const tiny=height<108||width<147;
    const size=tiny?9:width<188?10:12,lh=size+4,pad=tiny?6:11;
    const now=s.forceSample||{};
    let left=0,right=keys[0]==='wing'?10:20,high=keys[0]==='wing'?25:100,low=0;
    for(const frame of [...trail,now])for(const k of keys){
      const p=frame[k];if(!p)continue;
      right=Math.max(right,p.drag);left=Math.min(left,p.drag);
      high=Math.max(high,p.lift);low=Math.min(low,p.lift);
    }
    high=end(high);low=low<-.5?-end(-low):0;
    right=end(right);left=left<-.5?-end(-left):0;
    // A very short phone has room for a sparkline beside the values.
    const mini=height<94;
    const x0=mini?pad+2:pad+size*2.25,x1=mini?width*.30:width-pad,y0=pad+3;
    const y1=mini?height-pad-3:height-pad-(keys.length+1)*lh-12;
    const x=d=>x0+(d-left)*(x1-x0)/(right-left);
    const y=l=>y1-(l-low)*(y1-y0)/(high-low);
    function line(a,b,c,d,color){
      ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.strokeStyle=color;ctx.stroke();
    }
    const grid='#bce6ff31',axis='#c6ebfa85',pale='#afcfde';
    for(let i=0;i<=4;i++){
      const a=x0+(x1-x0)*i/4,b=y0+(y1-y0)*i/4;
      line(a,y0,a,y1,grid);line(x0,b,x1,b,grid);
    }
    line(x(0),y0,x(0),y1,axis);line(x0,y(0),x1,y(0),axis);
    if(!mini){
      text(x0-5,y0,high,pale,size-1,'right');text(x0-5,y1,low,pale,size-1,'right');
      text(x1,y1+size*.84,right,pale,size-1,'right');
      text(x0,y1+size*.84,left,pale,size-1);
    }
    for(const k of keys){
      const c=colors[k];ctx.fillStyle=c;
      for(let i=0;i<trail.length;i++){
        const p=trail[i][k];if(!p)continue;
        ctx.globalAlpha=.13+.61*(i+100-trail.length)/100;
        ctx.beginPath();ctx.arc(x(p.drag),y(p.lift),tiny?1.15:1.8,0,2*Math.PI);ctx.fill();
      }
      ctx.globalAlpha=1;
      const p=now[k];
      if(p){
        ctx.beginPath();ctx.arc(x(p.drag),y(p.lift),tiny?2.8:4,0,2*Math.PI);
        ctx.fill();ctx.strokeStyle='#fff';ctx.stroke();
      }
    }
    const base=mini?(height-keys.length*lh)/2:height-pad-(keys.length+.32)*lh;
    const row=(i,label,a,b,c)=>{
      const cy=base+i*lh;
      text(mini?x1+6:pad,cy,label,c,size);
      text(width*(mini?.73:.595),cy,a,c,size,'right');
      text(width-pad,cy,b,c,size,'right');
    };
    row(0,'lbf',mini?'L↑':'Lift ↑',mini?'D→':'Drag →',pale);
    keys.forEach((k,i)=>{
      const title=k==='hull'?s.body?'Body':s.float?'Float':'Hull':k==='foil'?'Foil':'Wing';
      const p=now[k];
      row(i+1,title,p?value(p.lift):'—',p?value(p.drag):'—',colors[k]);
    });
  }
  function draw(s){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    if(canvas.width!==2*w||canvas.height!==2*h){canvas.width=2*w;canvas.height=2*h}
    ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,w,h);ctx.textBaseline='middle';
    const side=s.wing&&w>h,dx=side?w/2:w,dy=s.wing&&!side?h/2:h;
    chart(s,s.foil?['hull','foil']:['hull'],dx,dy);
    if(s.wing){
      ctx.translate(side?dx:0,side?0:dy);
      chart(s,['wing'],dx,dy);
    }
    const values=Object.entries(s.forceSample||{}).filter(([,p])=>p)
      .map(([k,p])=>k+' lift '+value(p.lift)+' drag '+value(p.drag));
    canvas.setAttribute('aria-label','Forces in lbf · '+values.join(' · '));
  }
  return {draw,record,toggle,reset};
}
