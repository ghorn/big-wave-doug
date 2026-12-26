const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,manualClock,initialSetup,browserErrors,waitForTrace}=require('./browser.cjs');
runBrowser(async browser=>{
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:1024,height:610});
    const errors=browserErrors(page);
    const tick=await manualClock(page,{maxTicks:24});
    const hit=sel=>touch?page.tap(sel,{timeout:5000}):page.click(sel,{timeout:5000});
    await initialSetup(page,{disableFullscreen:true});
    const visit=async (spot,params='')=>{
      await page.goto(site+'?trace&spot='+spot+'&surfer=Elsa'+params);
      await waitForTrace(page,38);await tick(48);
      await hit('#openSetup');await hit('[data-menu=gear]');
    };
    const change=async gear=>{
      await hit('[data-gear='+gear+']');
      assert(await page.isVisible('#breaks[data-page=setup] #setupHome'));
      await hit('[data-menu=gear]');
      assert.equal(await page.locator('[data-gear='+gear+']').getAttribute('aria-pressed'),'true');
    };
    const level=page.locator('#flightLevel'),drag=page.locator('#tipDrag'),feet=page.locator('#freeDeck');
    await visit('crissy');
    assert.equal(await level.inputValue(),'high');
    assert(await drag.isVisible()&&!await drag.isChecked());
    for(const [width,height] of (touch?[[844,390],[667,320],[568,265]]:[[1280,720]])){
      await page.setViewportSize({width,height});await page.evaluate(()=>window.layout());
      const checks=await page.evaluate(()=>[...document.querySelectorAll('#gearSet button,#flightLevel,#tipDrag,#freeDeck,#setupBack')].map(el=>{
        const b=el.getBoundingClientRect();
        if(!b.width)return true;
        const v=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
        return b.y>=0&&b.x>=0&&b.bottom<=innerHeight&&b.right<=innerWidth&&el.contains(v);
      }));
      if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/rig-'+width+'.jpg'});
      assert(checks.every(Boolean),JSON.stringify({width,height,checks}));
    }
    await change('foil');assert(await feet.isVisible()&&!await feet.isChecked());await hit('#freeDeck');assert(!(await drag.isVisible())&&await level.isVisible());
    await change('surf');assert(!(await level.isVisible()));
    await change('wing');
    await level.selectOption('deep');await hit('#tipDrag');
    await hit('#setupBack');await hit('#confirmBreak');await tick(12);await hit('#start');
    const active=await tick(80);
    assert(active.wing&&!active.highFoil&&active.wingCatch&&active.freeDeck&&!active.end);
    await visit('crissy');
    assert.equal(await level.inputValue(),'deep');assert(await drag.isChecked()&&await feet.isChecked());
    await visit('third');assert(!(await feet.isChecked()));
    assert.equal(await level.inputValue(),'high');assert(!(await drag.isChecked()));
    await visit('crissy','&highFoil=1&wingCatch=0');
    assert.equal(await level.inputValue(),'high');assert(!(await drag.isChecked()));
    assert(await level.isDisabled()&&await drag.isDisabled());
    await visit('wedge');await change('wing');assert(!(await level.isVisible()));
    assert.deepEqual(errors,[]);await page.close();
    console.log(touch?'touch':'desktop','Gear, ride, persistence, spot isolation, override');
  }
});
