// Two actual input paths on Black’s outside set. First accept the tutorial,
// then deliberately miss and retry from the next handoff.
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const touch of [true,false]){
  const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:1024,height:640});
  try{
    const tick=await manualClock(page,{maxTicks:24,leadMs:240}),k=page.keyboard;
    const errors=browserErrors(page);
    const hit=q=>touch?page.tap(q,{timeout:5000}):page.click(q,{timeout:5000});
    await initialSetup(page,{spot:'blacks',gear:'surf',launch:'paddle',disableFullscreen:true});
    await page.goto(site+'?trace&spot=blacks&surfer=Fabriel');
    await waitForTrace(page,32,20000);await tick(48);
    await hit('#openSetup');await hit('[data-menu=launch]');await hit('#waveSets');
    await hit('#startOutside');await hit('#variedSets');
    await hit('#setupBack');await hit('#confirmBreak');await tick(24);
    await hit('#start');
    let step=0;
    const go=async t=>{const p=await tick(t-step);step=t;assert(!p.end,p.end);return p};
    const warning=()=>page.locator('#warning').innerText();
    const before=await go(600);assert.equal(before.lead,11.73);
    assert.equal(await warning(),touch?'Push ↑ to paddle':'↑ to paddle');
    await go(630);
    if(touch){
      const c=await page.context().newCDPSession(page);
      const box=await page.locator('#stick').boundingBox();
      const b=await page.locator('#stance').boundingBox();
      const up={id:1,x:box.x+.5*box.width,y:box.y+.16*box.height};
      const left={...up,x:box.x+.14*box.width};
      const stand={id:2,x:b.x+b.width/2,y:b.y+b.height/2};
      const send=async(type,...touchPoints)=>{await c.send('Input.dispatchTouchEvent',{type,touchPoints});await page.evaluate(()=>layout())};
      await send('touchStart',up);
      const catch1=await go(1281);
      assert(catch1.caughtAt>9&&catch1.member===1);
      assert.equal(await warning(),'Tap Stand');
      await send('touchStart',up,stand);await send('touchEnd');await send('touchStart',up);
      await go(1419);await send('touchMove',left);await go(1539);await send('touchMove',up);
      const made=await go(2760);
      assert(made.completedAt&&made.member===1&&made.stand>.94&&made.distance>=105);
      console.log('Touch first wave',made.caughtAt,made.completedAt,made.distance,made.stand);
      await send('touchEnd');
    }else{
      await k.down('ArrowUp');await go(720);await k.up('ArrowUp');
      const missed=await go(2102);
      assert(missed.member===2&&!missed.caughtAt&&!missed.lastWave.caught);
      await k.down('ArrowUp');const caught=await go(3184);
      assert.equal(caught.member,2);assert(!caught.lastWave.caught&&caught.caughtAt>caught.lastWave.t);
      assert.equal(await warning(),'Space to stand');
      await k.press('Space');await go(3256);await k.down('ArrowLeft');await go(3358);await k.up('ArrowLeft');
      const made=await go(4830);await k.up('ArrowUp');
      assert(made.completedAt>caught.caughtAt&&made.stand>.94&&made.distance>=105&&made.member===2);
      console.log('Keyboard second wave',made.caughtAt,made.completedAt,made.distance,made.stand);
    }
    if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/backline-'+(touch?'tap':'keys')+'.jpg',quality:90});
    assert.deepEqual(errors,[]);
  }finally{await page.close()}
 }
});
