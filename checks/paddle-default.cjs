// No saved settings. Check both visible launch and actual ride. Changing
// to Quick and reloading must keep the player's explicit choice.
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:1080,height:640});
    const errors=browserErrors(page);
    await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
    const tick=await manualClock(page,{maxTicks:24});
    const url=site+'?trace&spot=wedge&surfer=Uncle%20Doug';
    const hit=q=>touch?page.tap(q,{timeout:5000}):page.click(q,{timeout:5000});
    const load=async()=>{
      await page.goto(url);
      await waitForTrace(page,40,20000);await tick(48);
    };
    await load();
    await hit('#start');const before=await tick(600);
    assert.equal(before.lead,9.5);assert(!before.caughtAt&&!before.end);
    await hit('#pause');await hit('#changeSetup');await hit('[data-menu=launch]');
    assert(await page.isChecked('#startOutside'));
    await hit('#startQuick');await hit('#setupBack');await hit('#confirmBreak');
    await tick(12);
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('doug.setup.wedge')));
    assert.equal(saved.startOutside,false);
    await load();
    await hit('#start');const after=await tick(12);assert.equal(after.lead,6.1);
    console.log(touch?'touch':'desktop',before.lead,after.lead);
    assert.deepEqual(errors,[]);await page.close();
  }
});
