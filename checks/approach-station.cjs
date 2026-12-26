// Actual desktop keys and phone taps on the launch picker and paddle prompts.
const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');

runBrowser(async browser=>{
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:1080,height:640});
    try{
      const errors=browserErrors(page);
      const tick=await manualClock(page,{maxTicks:24,leadMs:240});
      const hit=q=>touch?page.tap(q,{timeout:5000}):page.click(q,{timeout:5000});
      const visible=q=>page.isVisible(q);
      const checked=q=>page.isChecked(q);
      const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('doug.setup.pipeline')));
      const guide=()=>page.locator('#warning').innerText();
      const reload=async()=>{
        await page.reload();
        await waitForTrace(page,40,20000);
        await tick(48);
      };
      const apply=async()=>{await hit('#setupBack');await hit('#confirmBreak');};
      const push=async()=>{
        if(!touch){
          await page.keyboard.down('ArrowUp');
          return ()=>page.keyboard.up('ArrowUp');
        }
        const cdp=await page.context().newCDPSession(page);
        const box=await page.locator('#stick').boundingBox();
        const event=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
        await event('touchStart',[{id:1,x:box.x+box.width*.5,y:box.y+box.height*.12}]);
        return ()=>event('touchEnd',[]);
      };
      const catchBoard=()=>page.evaluate(()=>{
        let s=window.step(1);
        for(let i=0;i<1200&&!s.caughtAt&&!s.end;i++)s=window.step(1);
        return s;
      });
      await page.addInitScript(()=>{
        Object.defineProperty(document,'fullscreenEnabled',{value:false});
        if(!localStorage.getItem('doug.setup.pipeline')){
          localStorage.setItem('doug.setup.pipeline',JSON.stringify({gear:'surf',launch:'paddle',startOutside:false}));
        }
      });
      await page.goto(site+'?trace&spot=pipeline&surfer=Fabriel');
      await waitForTrace(page,40,20000);
      await tick(48);
      const launchPage=async()=>{await hit('#openSetup');await hit('[data-menu=launch]');};
      await launchPage();
      assert(await checked('#startQuick')&&!await checked('#startApproach')&&!await checked('#startOutside'));
      assert(await visible('#startApproach'));
      const before=await saved();
      const geometry=async()=>page.locator('#startStations label:not([hidden])').evaluateAll(labels=>labels.map(el=>{
        const r=el.getBoundingClientRect();
        const point=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return {w:r.width,h:r.height,reachable:el.contains(point)};
      }));
      const boxes=await geometry();
      assert.equal(boxes.length,3);
      assert(boxes.every(b=>b.reachable&&b.w>75&&b.h>=32),JSON.stringify(boxes));
      if(touch)await hit('#startApproach');
      else {
        await page.locator('#startQuick').focus();
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Enter');
        assert(await visible('#startStations'));
      }
      assert(await checked('#startApproach')&&!await checked('#startQuick')&&!await checked('#startOutside'));
      assert.deepEqual(await saved(),before);
      await hit('#cancelBreak');
      assert.deepEqual(await saved(),before);
      await launchPage();
      assert(await checked('#startQuick'));

      // Tow never has station inputs. A temporary set edit hides and
      // disables the middle radio, and the draft can return to singles.
      await hit('[data-launch=tow]');
      assert(!await visible('#startStations'));
      await hit('[data-launch=paddle]');
      await hit('#startApproach');
      await hit('#waveSets');
      assert(!await visible('#startApproach')&&await checked('#startQuick'));
      assert.equal(await page.locator('#startApproach').isDisabled(),true);
      await hit('#waveSets');
      assert(await visible('#startApproach')&&await checked('#startApproach'));
      await hit('#setupBack');
      await hit('#confirmBreak');
      const selected=await saved();
      assert.equal(selected.startApproach,true);
      assert(!selected.startOutside&&!selected.sets);
      await reload();
      await launchPage();
      assert(await checked('#startApproach'));
      assert.deepEqual(await saved(),selected);
      if(process.env.CAPTURES){
        await page.screenshot({path:process.env.CAPTURES+'/station-'+(touch?'touch':'desktop')+'.jpg',quality:92});
      }
      await hit('#cancelBreak');

      await hit('#start');
      await tick(599);
      assert.equal(await guide(),'');
      const waiting=await tick(1);
      assert.equal(await guide(),touch?'Push ↑ to paddle':'↑ to paddle');
      assert.equal(waiting.lead,(6.1+13.35)/2);
      assert(!waiting.member&&!waiting.caughtAt);
      await tick(30);
      const release=await push();
      const caught=await catchBoard();
      assert(caught.caughtAt>5.25&&caught.stage==='prone');
      assert.equal(await guide(),touch?'Tap Stand':'Space to stand');
      await release();
      if(touch)await hit('#stance');else await page.keyboard.press('Space');
      const stood=await tick(108);
      assert(stood.stand>.94&&!stood.end,JSON.stringify({end:stood.end,stand:stood.stand}));
      assert.equal(await guide(),'');
      await reload();
      await hit('#start');
      const releaseEarly=await push();
      const early=await catchBoard();
      await releaseEarly();
      assert(early.caughtAt>=4&&early.caughtAt<=7&&early.stage==='prone');

      await reload();
      await launchPage();
      await hit('#startOutside');
      await apply();
      const far=await saved();
      assert(far.startOutside&&!far.startApproach&&!far.sets);
      await reload();
      await launchPage();
      assert(await checked('#startOutside')&&!await checked('#startApproach'));
      await hit('#startQuick');
      await apply();
      const quick=await saved();
      assert(!quick.startOutside&&!quick.startApproach);
      await reload();
      await launchPage();
      assert(await checked('#startQuick'));
      assert.deepEqual(errors,[]);
      console.log({touch,boxes,lead:waiting.lead,cueCatch:caught.caughtAt,earlyCatch:early.caughtAt,stand:stood.stand});
    }finally{await page.close();}
  }
});
