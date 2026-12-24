const {site,runBrowser,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  const page=await browser.newPage({viewport:{width:1200,height:740}});
  const errors=browserErrors(page);
  const tick=await manualClock(page,{maxTicks:24,leadMs:0});
  for(const id of ['wedge','crissy','mavericks']){
    await page.goto(site+'?spot='+id+'&trace&timings&flow');
    await waitForTrace(page,20,8000);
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
},{mute:false});
