const colors={hull:'#65f3e5',foil:'#ffc762',wing:'#e1bcff'};
function end(x){
  const p=10**Math.floor(Math.log10(x));
  return p*([1,1.5,2,2.5,3,4,6,8].find(y=>y*p>=x)||10);
}
const value=x=>Math.abs(x)<10?x.toFixed(1):String(Math.round(x));
const font=' "Avenir Next",system-ui,sans-serif';

// Every committed force sample contributes one fixed simulation tick to
// a bin in lbf. The small canvas is a density texture, independent of HUD
// size and DPR. Only an outlying force can coarsen the physical bins.
// Merge exact pairs on that axis so the count survives every expansion.
const nx=128,ny=96;
function history(key){
  const wing=key==='wing',counts=new Float64Array(nx*ny);
  let xSpan=wing?10:20,ySpan=wing?25:100,xMin=0,yMin=0;
  let peak=0,dirty=false,layer,ink,image;
  const bounds={left:0,right:xSpan,low:0,high:ySpan};

  function grow(drag,lift){
    const west=drag<xMin,south=lift<yMin;
    const dx=west||drag>=xMin+xSpan,dy=south||lift>=yMin+ySpan;
    const old=counts.slice();
    counts.fill(0);
    for(let i=0;i<old.length;i++){
      if(!old[i])continue;
      let x=i%nx,y=Math.floor(i/nx);
      if(dx)x=Math.floor(x/2)+(west?nx/2:0);
      if(dy)y=Math.floor(y/2)+(south?ny/2:0);
      const n=counts[x+y*nx]+=old[i];
      peak=Math.max(peak,n);
    }
    if(west)xMin-=xSpan;
    if(south)yMin-=ySpan;
    if(dx)xSpan*=2;
    if(dy)ySpan*=2;
  }
  function add({drag,lift}){
    if(!Number.isFinite(drag)||!Number.isFinite(lift))return;
    bounds.left=Math.min(bounds.left,drag);
    bounds.right=Math.max(bounds.right,drag);
    bounds.low=Math.min(bounds.low,lift);
    bounds.high=Math.max(bounds.high,lift);
    while(drag<xMin||drag>=xMin+xSpan||lift<yMin||lift>=yMin+ySpan)grow(drag,lift);
    const i=Math.min(nx-1,Math.floor(nx*(drag-xMin)/xSpan));
    const j=Math.min(ny-1,Math.floor(ny*(lift-yMin)/ySpan));
    peak=Math.max(peak,++counts[j*nx+i]);
    dirty=true;
  }
  function paint(ctx,x,y){
    if(!peak)return;
    if(!layer){
      layer=document.createElement('canvas');
      layer.width=nx;layer.height=ny;ink=layer.getContext('2d');
      ink.fillStyle=colors[key];ink.fillRect(0,0,nx,ny);
      image=ink.getImageData(0,0,nx,ny);
    }
    if(dirty){
      // A logarithmic response keeps brief visits visible beside a long
      // cruise. Resolve physical bins only when the plot is on screen.
      const scale=136/Math.log1p(Math.max(120,peak));
      for(let i=0;i<counts.length;i++){
        image.data[4*i+3]=counts[i]?52+scale*Math.log1p(counts[i]):0;
      }
      ink.putImageData(image,0,0);
      dirty=false;
    }
    // The first row is the lowest lift. Flip the image to match the plot.
    ctx.save();ctx.scale(1,-1);
    ctx.drawImage(layer,x(xMin),-y(yMin),x(xMin+xSpan)-x(xMin),y(yMin)-y(yMin+ySpan));
    ctx.restore();
  }
  return {bounds,add,paint};
}

export function polarPanel(canvas,button,params){
  const ctx=canvas.getContext('2d');
  let active=params.has('polar')&&params.get('polar')!=='0',run,last=-1;
  const trail=[];
  let heat;
  function visibility(){
    button.setAttribute('aria-pressed',String(active));
    canvas.hidden=!active||!run;
  }
  function reset(s){
    run=s;trail.length=0;last=-1;
    heat={};
    // A first look midway through a ride includes the launch. Hiding
    // the panel suspends drawing only. A new ride clears all samples.
    if(s){s.inspectForces=true;s.forceSample=null}
    visibility();
    canvas.dataset.plots=s?.wing?'2':'1';
  }
  function toggle(){active=!active;visibility()}
  button.onclick=toggle;
  reset(null);
  function record(s){
    if(!s.forceSample)return;
    for(const k in s.forceSample){
      const p=s.forceSample[k];
      if(p)(heat[k]??=history(k)).add(p);
    }
    if(s.elapsed-last>.049){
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
    for(const k of keys){
      const p=heat[k]?.bounds;if(!p)continue;
      right=Math.max(right,p.right);left=Math.min(left,p.left);
      high=Math.max(high,p.high);low=Math.min(low,p.low);
    }
    high=end(high);low=low<0?-end(Math.max(1,-low)):0;
    right=end(right);left=left<0?-end(Math.max(1,-left)):0;
    // A very short phone has room for a sparkline beside the values.
    const mini=height<94;
    const x0=mini?pad+2:pad+size*2.25,x1=mini?width*.30:width-pad,y0=pad+3;
    const y1=mini?height-pad-3:height-pad-(keys.length+1)*lh-12;
    const x=d=>x0+(d-left)*(x1-x0)/(right-left);
    const y=l=>y1-(l-low)*(y1-y0)/(high-low);
    function line(a,b,c,d,color){
      ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.strokeStyle=color;ctx.stroke();
    }
    ctx.save();
    ctx.beginPath();ctx.rect(x0,y0,x1-x0,y1-y0);ctx.clip();
    ctx.globalCompositeOperation='lighter';
    for(const k of keys)heat[k]?.paint(ctx,x,y);
    ctx.restore();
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
    if(!active)return;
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
    canvas.setAttribute('aria-label','Forces in lbf · '+values.join(' · ')+' · Brighter areas show more time at that load this ride. White rings mark current forces.');
  }
  return {draw,record,toggle,reset};
}
