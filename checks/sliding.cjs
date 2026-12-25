// Same factor, two weather presets. No injected ride states or forced hits.
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch),tick=await manualClock(page,{maxTicks:24,leadMs:240});
    const errors=browserErrors(page),key=page.keyboard;
    const shot=name=>process.env.CAPTURES?page.screenshot({path:process.env.CAPTURES+'/traction-'+name+'.jpg',quality:93}):null;
    await page.addInitScript(ebb=>{
      Object.defineProperty(document,'fullscreenEnabled',{value:false});
      const weather=ebb?{wind:30,waves:2.5,current:-2,period:5,angle:12}:
        {wind:22,waves:1.3,current:-.8,period:4,angle:8};
      localStorage.setItem('doug.setup.third',JSON.stringify({gear:'wing',launch:'sail',weather,seaVersion:2}));
    },!touch);
    await page.goto(site+'?spot=third&surfer=Elsa&freeFeet&soleGrip=0.9&trace&pumpWork');
    await waitForTrace(page,50,20000);await tick(48);
    if(touch)await page.tap('#start');else await key.press('Enter');
    const t=await tick(540);
    assert(t.traction===.9&&t.sole?.placement&&t.wing&&!t.end);
    if(touch){
      await tick(300);
      await page.tap('#stance');
      const flag=await tick(7);assert(flag.flagged);
      const b=await page.locator('#stick').boundingBox();
      for(let i=0;i<9;i++){
        await page.touchscreen.tap(b.x+b.width/2,b.y+b.height*.05);
        const q=await tick(1);assert(q.flagged&&q.power&&!q.end);
        await tick(89);
      }
      await shot('touch');
      const end=await tick(60);
      assert(!end.end&&end.sole.placement.held===2);
    }else{
      await tick(60);await shot('slide');
      const end=await tick(270);
      assert.equal(end.cause?.kind,'missedDeck');assert(!end.cause.placement.held);
      await tick(2400);
      assert.match(await page.innerText('#reading'),/Slipped off the board/);
      await shot('finish');
    }
    const data=await page.evaluate(()=>{
      const r=dougTrace.filter(p=>p.sole);
      const sum=k=>r.reduce((n,p)=>n+p.sole[k],0);
      const max=fn=>Math.max(...r.map(fn));
      return {count:r.length,end:r.at(-1).end,loss:sum('slideLoss'),strikes:sum('landings'),
        advance:max(p=>Math.abs(p.soleFore)),side:max(p=>Math.abs(p.soleLeft)),
        excess:max(p=>p.sole.excess),work:max(p=>p.sole.maxWorkError)};
    });
    console.log(touch?'touch':'keyboard',data);
    assert(data.loss>0&&data.excess<1e-9&&data.work<1e-7&&(!touch||data.strikes>0));
    assert.deepEqual(errors,[]);await page.close();
  }
});
