// Check both earlier shares and the new roster in real rides.
const {site,runBrowser,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
    const page=await browser.newPage({viewport:{width:1180,height:720}});
    const errors=browserErrors(page);
    page.setDefaultTimeout(9000);
    const shot=name=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/lineup-'+name+'.jpg',quality:93});
    const tick=await manualClock(page);
    const start=async query=>{
      await page.goto(site+'?trace&'+query);
      await waitForTrace(page,30);
      await tick(30);
    };
    for(const [old,name,spot] of [['Kai','Florida Ryan','mavericks'],['Maya','Elsa','wedge'],['Chip','Fabriel','crissy']]){
      await start('spot='+spot+'&surfer='+old);
      assert.equal(await page.textContent('#surferName'),name);
      await page.evaluate(old=>localStorage.setItem('doug.surfer',old),old);
      await start('spot='+spot);
      assert.equal(await page.textContent('#surferName'),name);
      await start('spot='+spot+'&surfer='+name);
      await page.click('#openSetup');await page.click('[data-menu=surfer]');
      assert.equal(await page.textContent('.rider[aria-pressed=true] strong'),name);
      await shot(name+'-setup');await page.click('#cancelBreak');
      await page.click('#start');
      const wing=spot==='crissy';
      await page.keyboard.down(wing?'ArrowDown':'ArrowUp');
      let row=await tick(12);
      if(!wing){
        for(let i=0;i<120&&!row.caughtAt;i++)row=await tick(12);
        assert(row.caughtAt);
        await page.keyboard.press('Space');
      }
      await tick(wing?950:255);
      await page.keyboard.up(wing?'ArrowDown':'ArrowUp');
      for(let i=0;i<3;i++){
        await page.keyboard.press('c');await tick(48);
        await shot(name+'-'+i);
      }
      assert.equal(await page.textContent('#rideSurfer'),name);
      assert(await page.evaluate(()=>dougTrace.some(s=>s.stand===1)&&dougTrace.every(s=>Number.isFinite(s.x+s.vy+s.vz+s.energy))));
      console.log(old,'->',name,'saved choice, links, setup and riding cameras OK');
    }
    assert.deepEqual(errors,[]);
});
