// Compare GPU history, displayed RGBA8 and the exact pressure field.
// Exercise restarts, ordinary 60 Hz advection, skipped frames and rewinds.
const {site,runBrowser,ridePage,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function compare(base){
  const mod=name=>import(new URL(name+'.js',base));
  const [T,{breaks,setBreak},{swell},{makeFoam,W,H},{wasm}]=await Promise.all(
    ['vendor/three.module.min','breaks','swell','foam','native'].map(mod));
  const renderer=new T.WebGLRenderer({alpha:false});
  const cpu=makeFoam(),gpu=makeFoam(renderer);
  const bad=makeFoam({getContext:()=>({getExtension:()=>null})});
  if(!gpu.transport||bad.transport)throw Error('unexpected extension support');
  const bytes=new Uint8Array(W*H*4),state=new Float32Array(bytes.length);
  const mesh=r=>new Float32Array(wasm.memory.buffer,r.meshPtr,bytes.length);
  const err={velocity:0,heights:0,tracer:0,gas:0,bytes:0,mean:0,changed:0};
  const samples={gas:0,height:0,turbulent:0,frames:0};
  for(const [spot,t] of [['blacks',-4],['mavericks',9],['wedge',11],['pipeline',8],['teahupoo',8],['nazare',12]]){
    setBreak(breaks.find(b=>b.id===spot).index);
    const cs={},gs={};
    for(let tick of [0,1,2,4,7,16,34,43,83,44,56]){
      const s=swell(t+tick/60,10*t+tick*.1);
      const c=cpu.prepare(Object.assign(cs,s)),ref=mesh(c).slice(),air=c.plume.slice(),flow=c.velocity.slice();
      const g=gpu.prepare(Object.assign(gs,s)),field=mesh(g);
      const rt=gpu.transport.target;
      renderer.readRenderTargetPixels(rt,0,0,W,H,state,0,0);
      renderer.readRenderTargetPixels(rt,0,0,W,H,bytes,0,1);
      const velocity=g.velocity;
      for(let k=0;k<bytes.length;k++){
        if(flow[k]!==velocity[k])err.velocity++;
        if(k%4===3){
          if(ref[k]!==field[k])err.heights++;
          err.gas=Math.max(err.gas,Math.abs(state[k]-air[k>>2]));
          samples.height=Math.max(samples.height,Math.abs(field[k]));
          samples.gas=Math.max(samples.gas,state[k]);
        }else err.tracer=Math.max(err.tracer,Math.abs(state[k]-ref[k]));
        if(k%4===2&&state[k]>.001)samples.turbulent++;
        const b=Math.abs(c.pixels[k]-bytes[k]);
        err.bytes=Math.max(err.bytes,b);
        err.mean+=b;
        if(b)err.changed++;
      }
      samples.frames++;
    }
  }
  err.mean/=samples.frames*bytes.length;
  return {err,samples};
}
async function check(browser,query){
  const page=await ridePage(browser,false),errors=browserErrors(page);
  page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text().slice(0,1400))});
  await page.goto(site+'native.js'+query);
  const {err,samples}=await page.evaluate(compare,site);
  console.log({query,err,samples});
  assert.deepEqual(errors,[]);
  assert(samples.frames===66&&samples.turbulent>10000&&samples.gas>.01&&samples.height>.01);
  assert(err.heights===0&&err.velocity===0);
  assert(err.bytes<=1&&err.mean<.001);
  assert(err.tracer<.0001&&err.gas<.0001);
  await page.close();
}
runBrowser(async browser=>{
  await check(browser,'');
  await check(browser,'?bulk');
});
