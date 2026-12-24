// Local rendered browser smoke at the real 120 Hz game tick. Only keyboard inputs and the frame clock.
const {chromium}=require(process.env.PW||'playwright-core'),assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
try{
for(const spot of ['nazare','mavericks','wedge','pipeline','teahupoo','swamis','jaws','blacks']){
 const page=await browser.newPage({viewport:{width:960,height:540}}),key=page.keyboard,errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await page.addInitScript(()=>{
  let queue=[],time; window.requestAnimationFrame=f=>queue.push(f);
  window.advance=ticks=>{time??=performance.now()+250;
    while(ticks>0){const n=Math.min(ticks,20);time+=n*1000/120+.0001;ticks-=n;const pending=queue;queue=[];for(const f of pending)f(time)}
    return dougTrace.at(-1);
  }
 });
 await page.goto('http://127.0.0.1:'+(process.env.PORT||8538)+'/?spot='+spot+'&surfer=Fabriel&trace');
 await page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:50});
 const tick=n=>page.evaluate(n=>advance(n),n);
 await tick(36);await key.press('Enter');await key.down('ArrowUp');
 const first=await tick(12),tow=['nazare','jaws'].includes(spot);assert.equal(!!first.rope,tow,spot);
 let pop=false,turn=false,release=0,record=0,r;
 const save=n=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/play-'+spot+'-'+n+'.jpg',quality:86});
 for(let i=0;i<240;i++){
   r=await tick(12);
   if(!pop&&(tow?r.t>=5.249:!!r.caughtAt)){await key.press('Space');pop=true;release=r.t}
   if(spot!=='nazare'&&!turn&&pop&&r.t>release+1.4){await key.down(['mavericks','swamis','jaws'].includes(spot)?'ArrowRight':'ArrowLeft');turn=r.t}
   if(turn&&r.t>=turn+1){await key.up(['mavericks','swamis','jaws'].includes(spot)?'ArrowRight':'ArrowLeft');turn=Infinity}
   if(record<5&&r.t>=[1,5,7,9,13][record])await save(record++);
   if(r.end||r.t>=18)break;
 }
 const report=await page.evaluate(()=>({ticks:dougTrace.length,finite:dougTrace.every(s=>Number.isFinite(s.vx+s.vy+s.vz+s.y+s.a+s.wave+s.energy)),max:Math.max(...dougTrace.map(s=>Math.hypot(s.vx,s.vz)/.44704)),stood:dougTrace.some(s=>s.stand===1),split:dougTrace.at(-1).completedAt}));
 console.log(spot,JSON.stringify({...report,launch:release,end:r.end,errors}));assert(report.finite&&pop&&report.stood);assert.deepEqual(errors,[]);
 await page.close()
}
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
