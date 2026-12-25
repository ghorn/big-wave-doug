const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch),tick=await manualClock(page,{maxTicks:24,leadMs:240});
    const errors=browserErrors(page),key=page.keyboard;
    await page.addInitScript(()=>{
      Object.defineProperty(document,'fullscreenEnabled',{value:false});
      localStorage.setItem('doug.setup.third',JSON.stringify({gear:'wing',launch:'sail',seaVersion:2,
        weather:{wind:30,waves:2.5,current:-2,period:5,angle:12}}));
    });
    await page.goto(site+'?spot=third&surfer=Elsa&freeFeet&trace&pumpWork');
    await waitForTrace(page,50,20000);await tick(48);
    if(touch)await page.tap('#start');else await key.press('Enter');
    const p=await tick(840);
    assert(p.wing&&p.sole&&!p.end);
    if(touch)await page.tap('#stance');else await key.press('Space');
    const flagged=await tick(7);
    assert(flagged.flagged);
    const b=await page.locator('#stick').boundingBox();
    for(let k=0;k<7;k++){
      if(touch)await page.touchscreen.tap(b.x+b.width/2,b.y+b.height*.05);
      else await key.press('ArrowUp');
      const q=await tick(1);
      assert(q.flagged&&q.power);
      await tick(89);
    }
    if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/plant-'+(touch?'touch':'keys')+'.jpg',quality:92});
    const report=await page.evaluate(()=>{
      const waves=window.dougTrace.filter(p=>p.sole),sum=k=>waves.reduce((n,t)=>n+t.sole[k],0);
      const high=k=>Math.max(...waves.map(p=>p.sole[k]));
      return {free:sum('free'),landings:sum('landings'),loss:sum('loss'),gap:high('maxGap'),
        error:high('maxWorkError'),samples:waves.length,end:waves.at(-1).end};
    });
    console.log(touch?'touch':'keys',report);
    assert(!report.end&&report.landings>0&&report.loss>0&&report.gap>0&&report.error<1e-7);
    assert.deepEqual(errors,[]);await page.close();
  }
});
