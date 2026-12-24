const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:740}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(()=>{
    let queue=[],time;
    window.requestAnimationFrame=f=>queue.push(f);
    window.advance=ticks=>{
      time??=performance.now();
      do{
        const n=Math.min(ticks,24);
        time+=n*1000/120+.0001;ticks-=n;
        const pending=queue;queue=[];
        for(const f of pending)f(time);
      }while(ticks>0);
      return dougTrace.at(-1);
    };
  });
  for(const id of ['wedge','crissy','mavericks']){
    await page.goto('http://127.0.0.1:'+(process.env.PORT||8538)+'/?spot='+id+'&trace&timings&flow');
    await page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:20,timeout:8000});
    const tick=ticks=>page.evaluate(n=>advance(n),ticks);
    const shot=label=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/flow-title-'+id+'-'+label+'.jpg',quality:94});
    await tick(48);
    assert(await page.isVisible('#flowKey'));
    await shot('first');
    await tick(384);
    await shot('later');
    await page.keyboard.press('v');
    await tick(12);
    assert(!await page.isVisible('#flowKey'));
    const mark=await page.evaluate(()=>dougTimings.report()['water.velocity'].calls);
    await tick(12);
    assert.equal(await page.evaluate(()=>dougTimings.report()['water.velocity'].calls),mark);
    await page.keyboard.press('v');
    await tick(12);
    assert(await page.evaluate(()=>dougTimings.report()['water.velocity'].calls)>mark);
    assert.deepEqual(errors,[]);
    console.log('title',id,'ok');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
