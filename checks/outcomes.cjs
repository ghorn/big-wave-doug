// Additional keyboard paths. Run separately from the original, unchanged timing fixtures.
const {chromium}=require(process.env.PW||'playwright-core'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
 try{
 for(const mode of ['bail','clear','closeout']){
 const page=await browser.newPage({viewport:{width:960,height:552}}),key=page.keyboard;
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  let queue=[],time;
  window.requestAnimationFrame=f=>queue.push(f);
  window.step=n=>{time??=performance.now()+250;
    while(n>0){const k=Math.min(n,24);n-=k;time+=k*1000/120+.0001;const a=queue;queue=[];for(const f of a)f(time)}
    return dougTrace.at(-1);
  }
 });
 await page.goto('http://127.0.0.1:'+(process.env.PORT||8538)+'/?trace&spot=wedge&surfer=Uncle%20Doug');
 await page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:40});
 const tick=n=>page.evaluate(n=>step(n),n);
 await tick(48);await key.press('Enter');await key.down('ArrowUp');await tick(618);await key.press('Space');await tick(863-618);
 await key.down('ArrowLeft');await key.down('ArrowDown');await tick(mode==='closeout'?100:120);
 await key.up('ArrowLeft');await key.up('ArrowDown');
 const split=await page.evaluate(()=>{
   for(let i=0;i<150&&!dougTrace.at(-1).end&&!dougTrace.at(-1).completedAt;i++)step(dougTrace.at(-1).distance<58?21:1);
   return dougTrace.at(-1);
 });
 assert(split.completedAt&&split.distance>=60&&!split.win&&!split.end);
 if(mode==='bail'){await key.down('Space');await tick(48);await key.up('Space')}
 else if(mode==='clear'){
   await page.evaluate(()=>{for(let i=0;i<120&&dougTrace.at(-1).distance<62;i++)step(1)});
   await key.up('ArrowUp');await key.down('ArrowLeft');
   const air=await page.evaluate(()=>{for(let k=0;k<390&&!dougTrace.at(-1).end&&!dougTrace.at(-1).win;k++)step(1);return dougTrace.at(-1)});
   console.log('clearance',air.distance,air.win);assert(air.win?.kind==='launch'&&air.win.clearance>0&&!air.end);
   await key.up('ArrowLeft');
 }else{await key.up('ArrowUp');await key.down('ArrowDown')}
 const finish=await page.evaluate(()=>{for(let i=0;i<180&&!dougTrace.at(-1).end;i++)step(16);return dougTrace.at(-1)});
 console.log(mode,split.t,finish.t,finish.distance,finish.win,finish.cause);
 assert.equal(finish.completedAt,split.completedAt);
 assert.equal(finish.cause.kind,mode==='clear'?'impact':mode);
 if(mode==='closeout')assert(!finish.win);else assert.equal(finish.win.kind,mode==='clear'?'launch':'bail');
 const elapsed=await page.evaluate(()=>{
   const t=dougFallTrace.at(-1).age;
   step(12);
   return dougFallTrace.at(-1).age-t;
 });
 assert(Math.abs(elapsed-.1)<1e-6,'Entry should run at normal speed');
 await page.evaluate(()=>{for(let i=0;i<200&&document.body.dataset.mode==='fall';i++)step(24)});
 const result=await page.evaluate(()=>({
   title:heading.textContent,reason:reading.textContent,events:aftermath.textContent,
   entry:dougFallTrace.at(-1).entry,spray:Math.max(...dougFallTrace.map(f=>f.spray)),
   time:dougFallTrace.at(-1).age,mode:document.body.dataset.mode,
   above:dougFallTrace.some(f=>!f.under&&f.spray>0)
 }));
 console.log(result);
 assert.equal(result.mode,'end');
 assert.equal(result.title,mode==='bail'?'Bailed out':'Wipeout');
 assert.match(result.reason,mode==='closeout'?/closeout/i:mode==='clear'?/hard landing/i:/jumped clear/i);
 assert.equal(/beat The Wedge/i.test(result.events),mode!=='closeout');
 if(mode==='bail')assert(result.above&&result.entry&&result.spray>0);
 assert.deepEqual(errors,[]);await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
