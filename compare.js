import {$} from './dom.js';

// Plan-view path and full ride speed at the same ride time. The disappearing marker
// signifies that one line has ended. Never extrapolate a successful ride.
export function compareLines(){
  const box=$('lineChart'),button=$('compareLines');
  const canvas=/** @type {HTMLCanvasElement} */($('replayPlot'));
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  const layer=document.createElement('canvas');
  layer.width=w;layer.height=h;
  const ink=layer.getContext('2d');
  const colors=['#ffce68','#6cf6e6'];
  let tick,paths,project;
  function draw(at){
    tick=at;
    if(box.hidden)return;
    ctx.drawImage(layer,0,0);
    paths.forEach((path,i)=>{
      // Uniform 100 ms samples apart from the clipped endpoints.
      const j=path.findIndex(p=>p.tick>=at);
      let speed='—';
      if(j>=0&&at>=path[0].tick){
        const a=path[Math.max(0,j-1)],b=path[j],u=(at-a.tick)/(b.tick-a.tick||1);
        const [x,z]=project(a.x+(b.x-a.x)*u,a.z+(b.z-a.z)*u);
        ctx.beginPath();ctx.arc(x,z,i?7:10,0,2*Math.PI);
        ctx.fillStyle=colors[i];ctx.fill();ctx.strokeStyle='#052434';ctx.lineWidth=2;ctx.stroke();
        speed=Math.round(a.mph+(b.mph-a.mph)*u)+' mph';
      }
      $(i?'practiceSpeed':'originalSpeed').textContent=(i?'Retry ':'Prior ')+speed;
    });
  }
  function setup(lines){
    box.hidden=true;
    button.hidden=!lines;
    button.setAttribute('aria-pressed','false');
    paths=null;
    if(!lines)return;
    paths=[lines.original,lines.trial];
    const points=paths.flat();
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for(const {x,z} of points){
      x0=Math.min(x,x0);x1=Math.max(x,x1);z0=Math.min(z,z0);z1=Math.max(z,z1);
    }
    const k=Math.min((w-36)/Math.max(1,x1-x0),(h-36)/Math.max(1,z1-z0));
    project=(x,z)=>[(x-(x0+x1)/2)*k+w/2,(z-(z0+z1)/2)*k+h/2];
    ink.fillStyle='#062338';ink.fillRect(0,0,w,h);
    const pitch=10**Math.floor(Math.log10(w/k/3));
    const scale=pitch*k<32?5*pitch:pitch;
    ink.strokeStyle='#83bbd025';ink.lineWidth=1;ink.beginPath();
    for(let x=w/2%(scale*k);x<w;x+=scale*k){ink.moveTo(x,0);ink.lineTo(x,h)}
    for(let y=h/2%(scale*k);y<h;y+=scale*k){ink.moveTo(0,y);ink.lineTo(w,y)}
    ink.stroke();
    ink.fillStyle='#bfe2ec';ink.font='bold 21px "Avenir Next",sans-serif';
    ink.fillText(scale+' m grid',14,26);
    paths.forEach((path,i)=>{
      ink.beginPath();
      for(const {x,z} of path){
        const [a,b]=project(x,z);
        ink.lineTo(a,b);
      }
      ink.setLineDash(i?[10,7]:[]);ink.lineWidth=i?4:6;
      ink.strokeStyle=colors[i];ink.stroke();
    });
  }
  button.onclick=()=>{
    box.hidden=!box.hidden;
    button.setAttribute('aria-pressed',String(!box.hidden));draw(tick);
  };
  return {setup,draw};
}
