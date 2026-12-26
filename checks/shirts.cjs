// Released art goes through the actual title, surfer grid, ride and replay.
const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,manualClock,initialSetup,browserErrors,waitForTrace}=require('./browser.cjs');
runBrowser(async browser=>{
  const prints=['woodie','baja','pineapple','sundown','colada','ukulele','hibiscus'];
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch);
    const errors=browserErrors(page),tick=await manualClock(page,{maxTicks:24,leadMs:220});
    const hit=id=>touch?page.tap('#'+id):page.click('#'+id);
    page.setDefaultTimeout(6500);
    const spot=touch?'hookipa':'blacks';
    await initialSetup(page,{spot,gear:touch?'wing':'surf',launch:touch?'sail':'paddle',disableFullscreen:true});
    await page.addInitScript(q=>localStorage.setItem('doug.shirts',JSON.stringify(q)),prints);
    await page.goto(site+'?trace&spot='+spot+'&surfer=Uncle%20Doug');
    await waitForTrace(page,32);
    await page.evaluate(async()=>{
      const {Scene}=await import('./vendor/three.module.min.js'),update=Scene.prototype.updateMatrixWorld;
      Scene.prototype.updateMatrixWorld=function(force){
        if(this.getObjectByName('Uncle Doug'))window.outfit=this.getObjectByName('Uncle Doug').userData.print;
        return update.call(this,force);
      };
    });
    const check=async id=>{
      await tick(12);
      assert.equal(await page.evaluate(()=>window.outfit),id);
      assert.deepEqual(errors,[]);
    };
    await check(prints[0]);
    await hit('openSetup');
    await page.click('[data-menu="surfer"]');
    assert.equal(await page.getAttribute('[data-rider="3"] canvas','data-print'),prints[0]);
    await page.click('[data-rider="3"]');
    await hit('cancelBreak');
    await check(prints[0]);
    for(const [i,name] of prints.entries()){
      if(!i)await hit('start');
      else await page.keyboard.press('r');
      await check(name);
      const rest=await page.evaluate(()=>JSON.parse(localStorage.getItem('doug.shirts')));
      if(i<prints.length-1)assert.deepEqual(rest,prints.slice(i+1));
      else {assert.notEqual(rest[0],name);assert.deepEqual([...rest].sort(),[...prints].sort())}
      if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/shirt-'+spot+'-'+name+'.jpg'});
    }
    await tick(180);
    await hit('pause');await hit('reviewRide');await check(prints.at(-1));
    await hit('replayBack');await check(prints.at(-1));
    console.log(spot,'setup, seven rides and replay');
    await page.close();
  }
});
