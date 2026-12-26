import {readSetting,writeSetting} from './storage.js';
import {dockFrameRate} from './fps-dock.js';

const historyMs=5000,sampleMs=100;
const capacity=Math.ceil(historyMs/sampleMs)+1;
const key='doug.fps';
const names=['simulation','water','spray','submit','other'];
export const cpuPhase=Object.freeze({simulation:0,water:1,spray:2,submit:3,other:4});

// Exclusive time between marks. A nested phase (e.g. a renderer pass
// called by water preparation) suspends its parent until it returns.
export function frameCosts(now=()=>performance.now()){
  const sums=new Float64Array(names.length);
  let current=-1,stamp=0,frames=0;
  function start(){current=cpuPhase.other;stamp=now();}
  function enter(phase){
    const previous=current;
    if(phase<0||previous<0||previous===phase)return previous;
    const at=now();
    sums[previous]+=at-stamp;
    stamp=at;current=phase;
    return previous;
  }
  function finish(){
    if(current<0)return;
    sums[current]+=now()-stamp;
    current=-1;frames++;
  }
  function read(){
    if(!frames)return null;
    const average=Array.from(sums,value=>value/frames);
    sums.fill(0);frames=0;
    return average;
  }
  function reset(){current=-1;stamp=frames=0;sums.fill(0);}
  return {start,enter,finish,read,reset};
}

// Average callback rate per elapsed wall interval. Retain only about
// five seconds of history, regardless of the display's refresh rate.
export function frameHistory(){
  const times=new Float64Array(capacity),values=new Float64Array(capacity);
  let start=0,size=0,last,age=0,frames=0;
  function reset(){
    start=size=age=frames=0;
    last=undefined;
  }
  function record(now){
    if(last===undefined){last=now;return false}
    const elapsed=now-last;
    if(elapsed===0)return false;
    if(!Number.isFinite(elapsed)||elapsed<0||elapsed>2000){
      reset();last=now;
      return true;
    }
    last=now;age+=elapsed;frames++;
    if(age+1e-8<sampleMs)return false;
    while(size&&(size===capacity||now-times[start]>historyMs)){
      start=(start+1)%capacity;
      size--;
    }
    const tail=(start+size)%capacity;
    times[tail]=now;values[tail]=1000*frames/age;
    size++;age=frames=0;
    return true;
  }
  function visit(fn){
    for(let i=0;i<size;i++){
      const j=(start+i)%capacity;
      fn(times[j],values[j]);
    }
  }
  return {record,reset,visit,window:historyMs,get size(){return size;}};
}

export function fpsMeter(panel,button,params,renderer){
  const query=params.get('fps');
  let enabled=query===null?readSetting(key)==='1':query!=='0';
  let history,ctx,shown=false;
  const output=panel.querySelector('#fpsValue'),range=panel.querySelector('#fpsRange');
  const chart=panel.querySelector('canvas');
  const details=panel.querySelector('#fpsDetails'),disclosure=panel.querySelector('#fpsDetailsToggle');
  const dock=dockFrameRate(panel);
  disclosure.onclick=event=>{
    const expanded=details.hidden;
    details.hidden=!expanded;
    disclosure.setAttribute('aria-expanded',String(expanded));
    disclosure.setAttribute('aria-describedby',expanded?'fpsReading fpsRange fpsDetails':'fpsReading fpsRange');
    if(event.detail||event.pointerType)document.getElementById('scene').focus({preventScroll:true});
  };
  const cpu=frameCosts(),total=panel.querySelector('#fpsCpuTotal');
  const cells=names.map(name=>panel.querySelector('#fpsCpu-'+name));
  const render=renderer.render;
  function timedRender(scene,camera){
    const previous=cpu.enter(cpuPhase.submit);
    try{return render.call(this,scene,camera);}
    finally{cpu.enter(previous);}
  }
  function setRenderer(){renderer.render=enabled?timedRender:render;}
  setRenderer();
  function reset(){
    if(!shown)return;
    shown=false;
    panel.hidden=true;
    dock.stop();
    history?.reset();
    cpu.reset();
    total.textContent='—';
    for(const cell of cells)cell.textContent='—';
    output.textContent='—';
    range.textContent='';
    ctx?.clearRect(0,0,chart.width,chart.height);
  }
  function toggle(){
    enabled=!enabled;
    writeSetting(key,enabled?'1':'0');
    setRenderer();
    button.setAttribute('aria-pressed',String(enabled));
    if(!enabled)reset();
  }
  button.setAttribute('aria-pressed',String(enabled));
  button.onclick=toggle;

  function draw(now){
    const {width,height}=chart;
    let latest,low=Infinity,high=0,first=true;
    if(ctx){ctx.clearRect(0,0,width,height);ctx.beginPath();}
    history.visit((at,fps)=>{
      latest=fps;low=Math.min(low,fps);high=Math.max(high,fps);
      if(!ctx)return;
      const x=1+(width-2)*(1-(now-at)/history.window);
      const y=1+(height-2)*(1-Math.min(120,fps)/120);
      if(first){ctx.moveTo(x,y);first=false;}
      else ctx.lineTo(x,y);
    });
    if(ctx)ctx.stroke();
    output.textContent=latest===undefined?'—':String(Math.round(latest));
    range.textContent=latest===undefined?'':Math.round(low)+'–'+Math.round(high);
    const average=cpu.read();
    total.textContent=average?average.reduce((sum,ms)=>sum+ms,0).toFixed(1):'—';
    cells.forEach((cell,i)=>{cell.textContent=average?average[i].toFixed(1):'—';});
  }
  function frame(now,running){
    if(!running){reset();return;}
    if(!shown){
      if(!history){
        history=frameHistory();
        ctx=chart.getContext('2d');
        if(ctx){ctx.strokeStyle='#8ff5ea';ctx.lineWidth=3;ctx.lineJoin='round';}
      }
      shown=true;
      panel.hidden=false;
      dock.start();
    }
    const refresh=history.record(now);
    if(refresh&&!history.size)cpu.reset();
    cpu.start();
    if(refresh)draw(now);
    return cpu;
  }
  return {get enabled(){return enabled},frame,reset,toggle};
}
