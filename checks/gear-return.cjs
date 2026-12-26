// Selecting a gear card edits the draft and returns to setup. Opening
// Gear again reveals the new rig's workshop and any flight settings.
const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,manualClock,initialSetup,browserErrors,waitForTrace}=require('./browser.cjs');

runBrowser(async browser=>{
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch,touch?{width:667,height:320}:{width:1307,height:982});
    page.setDefaultTimeout(7000);
    const hit=s=>touch?page.tap(s):page.click(s);
    const errors=browserErrors(page),tick=await manualClock(page);
    await initialSetup(page,{disableFullscreen:true});
    const open='[data-menu=gear]',home='#breaks[open][data-page=setup] #setupHome';
    const current=()=>page.locator(open+' strong').textContent();
    const check=async gear=>{
      assert(await page.isVisible(home),'gear pick should return to setup');
      assert(!await page.isVisible('#setupBack'));
      assert.equal(await current(),gear);
    };
    const select=async id=>{await hit(open);await hit('[data-gear='+id+']')};
    const shot=key=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/gear-'+key+(touch?'-touch':'-desktop')+'.jpg'});
    await page.goto(site+'?trace&spot=blacks&surfer=Uncle%20Doug');
    await waitForTrace(page,30);
    await tick(30);
    await hit('#openSetup');await select('wing');
    await check('Wingfoil');
    assert.equal(await page.locator('[data-menu=launch] strong').textContent(),'Wing start');
    await shot('blacks');
    assert.equal(await page.locator('#rigName').textContent(),'Surfboard','change should still be a draft');
    await select('wing');await check('Wingfoil');
    await hit(open);await hit('#shapeBoard');
    assert(await page.isVisible('#workshop'));
    await hit('#setupBack');await hit('#setupBack');
    if(!touch){
      await hit(open);
      await page.keyboard.press('ArrowLeft');
      assert(await page.locator('#gearSet [data-gear=foil]:focus[aria-pressed=true]').count());
      await page.keyboard.press('ArrowRight');
      assert(await page.locator('#gearSet [data-gear=wing]:focus[aria-pressed=true]').count());
      await page.keyboard.press('Enter');await check('Wingfoil');
      assert(await page.locator('#confirmBreak:focus').count());
    }
    await hit('#cancelBreak');
    assert.equal(await page.locator('#rigName').textContent(),'Surfboard');
    await hit('#openSetup');await hit('[data-mode-choice=open]');
    await select('wing');await check('Wingfoil');
    await hit(open);
    assert(await page.isVisible('#flightLevel'));
    await hit('#setupBack');
    await hit('[data-menu=launch]');await hit('[data-launch=tow]');await hit('#setupBack');
    await select('wing');await check('Wingfoil');
    assert.equal(await page.locator('[data-menu=launch] strong').textContent(),'Tow in','reselecting Wingfoil must keep the chosen tow');
    await shot('tow');
    await hit('#confirmBreak');await tick(24);await hit('#start');await tick(12);
    await hit('#rideSetup');await select('foil');await check('Hydrofoil · Tow in');
    assert.equal(await page.innerText('#rideName'),'Launch');
    await select('wing');await check('Wingfoil');await shot('inride');
    assert.equal(await page.innerText('#rideName'),'Launch');
    await hit('#confirmBreak');const state=await tick(14);
    assert(state.wing&&state.foil&&!state.end);
    assert.equal(await page.getAttribute('body','data-mode'),'play');
    assert.deepEqual(errors,[]);
    console.log(touch?'touch':'desktop','passed gear return, draft, workshop, tow and in-ride wing launch');
    await page.close();
  }
});
