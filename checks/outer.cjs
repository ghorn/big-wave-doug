// Start outside at Black’s, Pipeline and Swami’s and miss on purpose. No state injection.
// Keyboard timings are fixed. Check a supported exit from the turn, not
// a particular catch time or speed.
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const [spot,touch] of [['blacks',true],['blacks',false],['pipeline',true],['swamis',false]]){
  const pipe=spot==='pipeline',swami=spot==='swamis';
  const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:1080,height:640});
  const tick=await manualClock(page,{maxTicks:24,leadMs:240}),k=page.keyboard;
  const shot=name=>process.env.CAPTURES?page.screenshot({path:process.env.CAPTURES+'/outside-'+(pipe?'pipe-':swami?'point-':'')+name+'.jpg',quality:91}):null;
  const hit=q=>touch?page.tap(q,{timeout:5000}):page.click(q,{timeout:5000});
  const errors=browserErrors(page);
  await initialSetup(page,{spot,gear:'surf',launch:'paddle',disableFullscreen:true});
  await page.goto(site+'?trace&spot='+spot+'&surfer=Fabriel'+
    // The original second-wave tape targets the earlier 7.45-second lane.
    // Test the longer approach with both input methods in backline.cjs.
    (spot==='blacks'&&!touch?'&setLane=short':''));
  await waitForTrace(page,32,20000);
  await tick(48);await hit('#openSetup');await hit('[data-menu=launch]');
  assert(await page.isVisible('#startOutside'));
  assert(!await page.isChecked('#startOutside'));
  assert(!await page.isVisible('#variedSets'));
  await hit('#waveSets');await hit('#startOutside');await hit('#variedSets');
  await shot(touch?'compact':'wide');
  assert(await page.isChecked('#startOutside'));
  assert(await page.locator('#swellRow').isHidden(),'Mavericks swell picker must stay out of these breaks');
  assert(await page.locator('#splashRow').isHidden(),'High splash is also Mavericks only');
  const choices=page.locator('#sessionChoices label:not(#swellRow):not(#splashRow)');
  assert.equal(await choices.count(),3);
  const fits=await choices.evaluateAll(nodes=>nodes.every(e=>{
    const r=e.getBoundingClientRect(),p=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return e.contains(p)&&r.height>=30&&r.top>=0&&r.bottom<=innerHeight&&e.scrollWidth<=r.width+1;
  }));
  assert(fits);
  await hit('#setupBack');await hit('#confirmBreak');await tick(24);
  assert((await page.evaluate(id=>JSON.parse(localStorage.getItem('doug.setup.'+id)),spot)).startOutside);
  await hit('#start');
  if(touch&&!pipe){
    const p=await tick(3200);
    assert(p.member>=2&&!p.lastWave.caught&&!p.caughtAt&&!p.end);
    console.log('Idle past the second crest',p.member,p.lastWave);
  }else{
    let step=0;
    const go=async t=>{const p=await tick(t-step);step=t;assert(!p.end,p.end);return p};
    if(pipe){
      // Drive the same stick and stance button used by two thumbs.
      const c=await page.context().newCDPSession(page);
      const box=await page.locator('#stick').boundingBox();
      const b=await page.locator('#stance').boundingBox();
      const up={id:1,x:box.x+box.width*.5,y:box.y+box.height*.16};
      const left={...up,x:box.x+box.width*.14};
      const stand={id:2,x:b.x+b.width/2,y:b.y+b.height/2};
      // Flush coalesced pointer movement before fast-forwarding physics.
      const send=async(type,...touchPoints)=>{await c.send('Input.dispatchTouchEvent',{type,touchPoints});await page.evaluate(()=>layout())};
      await go(600);await send('touchStart',up);await go(666);await send('touchEnd');
      const wave2=await go(2102);
      assert(wave2.member===2&&!wave2.lastWave.caught&&!wave2.caughtAt);
      await send('touchStart',up);const caught=await go(3307);
      assert(caught.member===2&&caught.caughtAt>wave2.lastWave.t);
      await send('touchStart',up,stand);await send('touchEnd');await send('touchStart',up);
      await go(3465);await send('touchMove',left);await go(3585);await send('touchMove',up);
      const made=await go(4830);await shot('split');await send('touchEnd');
      console.log('Pipeline',made.caughtAt,made.completedAt,made.distance,made.stand);
      assert(made.completedAt>caught.caughtAt&&made.stand>.94&&made.distance>=100);
    }else if(swami){
      // Reposition across the point to line up with the following wave.
      await go(600);await k.down('ArrowUp');await go(666);await k.up('ArrowUp');
      await go(840);await k.down('ArrowUp');await k.down('ArrowRight');
      await go(1200);await k.up('ArrowRight');
      await go(1860);await k.down('ArrowLeft');await go(2160);await k.up('ArrowLeft');
      const caught=await go(3446);
      assert(caught.member===2&&!caught.lastWave.caught&&caught.caughtAt>caught.lastWave.t);
      await k.press('Space');await go(3604);await k.down('ArrowRight');await go(3736);await k.up('ArrowRight');
      await go(4396);await k.down('ArrowRight');await go(4444);await k.up('ArrowRight');
      const made=await go(6000);await shot('split');await k.up('ArrowUp');
      console.log('Swami’s',made.caughtAt,made.completedAt,made.distance,made.stand);
      assert(made.completedAt>caught.caughtAt&&made.stand>.94&&made.distance>=175);
    }else{
      await go(600);await k.down('ArrowUp');await go(660);await k.up('ArrowUp');
      const passed=await go(1549);
      console.log('After missed half-second',passed.member,passed.t,passed.lastWave);
      assert(!passed.caughtAt);
      await k.down('ArrowUp');const caught=await go(2581);
      assert.equal(caught.member,2);assert(!caught.lastWave.caught&&caught.caughtAt>caught.lastWave.t);
      await k.press('Space');await go(2647);await k.down('ArrowLeft');await go(2749);await k.up('ArrowLeft');
      const made=await go(4190);await shot('split');await k.up('ArrowUp');
      console.log('Second wave',made.caughtAt,made.completedAt,made.distance,made.stand);
      assert(made.completedAt>caught.caughtAt&&made.stand>.94&&made.distance>=105);
    }
  }
  assert.deepEqual(errors,[]);await page.close();
 }
});
