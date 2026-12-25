// A player waits for the first prompt, presses Up, and uses the stance
// button as soon as the second prompt appears. Check both timing modes.
const {site,runBrowser,ridePage,initialSetup,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const touch of [false,true])for(const early of [false,true]){
    const page=await ridePage(browser,touch);
    try{
      const tick=await manualClock(page,{maxTicks:24,leadMs:240});
      const errors=browserErrors(page);
      await initialSetup(page,{spot:'pipeline',gear:'surf',launch:'paddle',disableFullscreen:true});
      await page.goto(site+'?trace&spot=pipeline&surfer=Fabriel'+(early?'':'&readyStand=late'));
      await waitForTrace(page,48,20000);
      await tick(48);
      if(touch)await page.tap('#start');else await page.keyboard.press('Enter');
      const message=()=>page.evaluate(()=>{
        const el=document.getElementById('warning');
        return el.hidden?'':el.textContent;
      });
      await tick(599);assert.equal(await message(),'');
      await tick(1);assert.equal(await message(),touch?'Push ↑ to paddle':'↑ to paddle');
      const dev=touch?await page.context().newCDPSession(page):null;
      const event=(type,...touchPoints)=>dev.send('Input.dispatchTouchEvent',{type,touchPoints});
      let up;
      if(touch){
        const b=await page.locator('#stick').boundingBox();
        up={id:1,x:b.x+.5*b.width,y:b.y+.12*b.height};
        await event('touchStart',up);
      }else await page.keyboard.down('ArrowUp');
      const catchState=await page.evaluate(()=>{
        let s=window.step(1);
        for(let j=0;j<360&&!s.caughtAt&&!s.end;j++)s=window.step(1);
        return s;
      });
      assert(catchState.caughtAt>5&&catchState.stage==='prone');
      if(!early){
        await tick(599);assert.equal(await message(),'');await tick(1);
      }
      const cue=await message();
      assert.equal(cue,touch?'Tap Stand':'Space to stand');
      if(touch){
        const b=await page.locator('#stance').boundingBox();
        const tap={id:2,x:b.x+.5*b.width,y:b.y+.5*b.height};
        await event('touchStart',up,tap);await tick(6);await event('touchEnd',tap);
      }else await page.keyboard.press('Space');
      const result=await tick(120);
      const observed=await message();
      console.log({touch,early,caughtAt:catchState.caughtAt,cue,observed,stand:result.stand,end:result.end});
      assert.equal(observed,'');
      if(early)assert(result.stand>.95&&!result.end);
      if(touch)await event('touchEnd');else await page.keyboard.up('ArrowUp');
      assert.deepEqual(errors,[]);
    }finally{await page.close()}
  }
});
