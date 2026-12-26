// All input is sent through the setup menu and the game's regular controls.
const {site,runBrowser,ridePage,browserErrors,manualClock,waitForTrace,initialSetup}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const touch of [false,true]){
  const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:924,height:510});
  const errors=browserErrors(page),k=page.keyboard;
  const tick=await manualClock(page,{maxTicks:24,leadMs:240});
  const hit=q=>touch?page.tap(q,{timeout:4200}):page.click(q,{timeout:4200});
  const shoot=label=>process.env.CAPTURES?page.screenshot({path:process.env.CAPTURES+'/sets-'+(touch?'touch-':'')+label+'.jpg',quality:89}):null;
  await initialSetup(page,{spot:'swamis',disableFullscreen:true});
  await page.goto(site+'?trace&spot=swamis&surfer=Uncle%20Doug');
  await waitForTrace(page,25,20000);await tick(48);
  await hit('#openSetup');await hit('[data-menu=launch]');
  assert(!await page.isChecked('#waveSets'));
  assert(await page.isChecked('#startOutside'));
  await hit('#startQuick'); // original second-wave timing
  await hit('#waveSets');assert(await page.isChecked('#waveSets'));
  await shoot('setup');await hit('#setupBack');await hit('#confirmBreak');await tick(24);
  await hit('#start');
  if(touch){
    for(let i=0;i<4;i++)await k.press('c');
    await tick(1775);await shoot('passing');
    const p=await tick(12);
    await shoot('next');
    assert.equal(p.member,2);assert.equal(p.lastWave.caught,0);
    assert.match(await page.locator('#phase').textContent(),/Wave 2/);
    assert(!p.end&&!p.stand&&!p.caughtAt);
    console.log('touch menu and idle handoff',p.lastWave);
  }else{
    const up='ArrowUp',right='ArrowRight',left='ArrowLeft',back='ArrowDown';
    let n=0;
    const advance=async time=>{
      const target=Math.round(time*120),p=await tick(target-n);n=target;
      console.log(n,p.t,p.member,p.stage,p.stand,p.z,p.distance,p.completedAt,p.end);
      assert(!p.end);return p;
    };
    await advance(7);await k.down(up);await k.down(right);
    await advance(10);await k.up(right);
    const before=await advance(13.8);await shoot('outside');
    const after=await advance(15.5);await shoot('next');
    assert.equal(before.member,1);assert(before.backside);assert.equal(after.member,2);
    assert(after.z<before.z);assert(!after.lastWave.caught);
    await k.down(left);await advance(18);await k.up(left);
    const takeoff=await advance(24.65);assert(takeoff.caughtAt>after.t);await k.press('Space');
    await advance(25.8);await k.down(right);await k.down(back);
    await advance(26.6);await k.up(back);
    await advance(26.85);await k.up(right);
    const made=await advance(43);await k.up(up);await shoot('split');
    assert(made.stand>.99&&made.distance>=175&&made.completedAt>made.caughtAt);
    await k.press('j');await tick(1);
    for(const time of [13.9,14.5,15.5,13.9]){
      const s=page.locator('#replaySeek');
      await s.evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input'))},time*120);
      await tick(1);assert.equal(+(await s.inputValue()),time*120);await shoot('review-'+time);
    }
  }
  assert.deepEqual(errors,[]);await page.close();
 }
});
