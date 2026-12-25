// Launch on a tow, drop the handle and continue riding in relative air.
const {site,runBrowser,ridePage,initialSetup,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch);
    try{
      const errors=browserErrors(page),key=page.keyboard,spot='nazare';
      const tick=await manualClock(page,{maxTicks:24,leadMs:240});
      await initialSetup(page,{spot,gear:'surf',launch:'tow',disableFullscreen:true});
      await page.goto(site+'?trace&work&spot=nazare&windage=body&surfer=Fabriel');
      await waitForTrace(page,48,20000);await tick(48);
      if(touch)await page.tap('#start');else await key.press('Enter');
      const under=await tick(426);
      assert(under.rope&&under.stand>.95&&!under.end);
      if(touch)await page.tap('#stance');else await key.press('Space');
      const after=await tick(30);
      assert(!after.rope&&after.stand>.95&&!after.end);
      for(const s of [under,after]){
        const a=s.powerWkg.air;
        assert(a.bodyLossWkg>0&&a.wingLossWkg===0&&Number.isFinite(s.work.windage));
        assert(Math.abs(a.bodyWorldTranslationWkg+a.bodyLossWkg-a.bodyAmbientWkg)<1e-8);
      }
      console.log({touch,under:under.work.windage,after:after.work.windage,speed:after.speed,loss:after.powerWkg.air.bodyLossWkg});
      assert.deepEqual(errors,[]);
    }finally{await page.close()}
  }
});
