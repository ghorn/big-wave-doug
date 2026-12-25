// Gate diffraction must be selected explicitly, retained on preset change and
// committed by Apply. Use isolated Chromium profiles and actual UI controls.
const {site,runBrowser,ridePage,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
const {CAPTURES}=process.env;
runBrowser(async browser=>{
  for(const [spot,width,height,touch] of [['crissy',1180,720,false],['crissy',568,265,true],['crissy',844,390,true],['hookipa',844,390,true]]){
    const page=await ridePage(browser,touch,{width,height});
    const errors=browserErrors(page);
    const tick=await manualClock(page);
    const hit=sel=>touch?page.tap(sel,{timeout:5500}):page.click(sel,{timeout:5500});
    await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
    await page.goto(site+'?trace&wind=lines&spot='+spot);
    await waitForTrace(page,25,10000);await tick(8);
    const open=async()=>{await hit('#openSetup');await hit('[data-menu=weather]')};
    await open();
    if(spot==='hookipa'){
      assert.equal(await page.locator('#gateField').count(),0);assert.deepEqual(errors,[]);
      await page.close();continue;
    }
    assert(!await page.isChecked('#gateField'));
    if(touch)await hit('.gateOption');else {await page.focus('#gateField');await page.keyboard.press('Space')}
    assert(await page.isChecked('#gateField'));
    await hit('.windOption');
    await hit('[data-preset="'+(spot==='third'?0:6)+'"]');
    assert(await page.isChecked('#gateField'));
    assert(await page.isChecked('#localWind'));
    await page.evaluate(()=>layout());
    const clipped=await page.evaluate(()=>{
      const modal=document.getElementById('breaks'),box=modal.getBoundingClientRect();
      return [...modal.querySelectorAll('#weatherBlock button,#weatherBlock input,#weatherBlock label')].filter(e=>{
        const r=e.getBoundingClientRect();
        return r.left<box.left-1||r.top<box.top-1||r.right>box.right+1||r.bottom>box.bottom+1||
          e.clientHeight+1<e.scrollHeight||e.clientWidth+1<e.scrollWidth;
      }).map(e=>e.id||e.innerText);
    });
    assert.deepEqual(clipped,[]);
    const shot=label=>CAPTURES?page.screenshot({path:CAPTURES+'/diffraction-'+width+'-'+label+'.jpg',quality:90}):null;
    await shot('setup');
    await hit('#setupBack');await hit('#confirmBreak');await tick(12);
    const saved=()=>page.evaluate(spot=>JSON.parse(localStorage.getItem('doug.setup.'+spot)).weather,spot);
    assert.equal((await saved()).gateField,true);
    await open();await hit('.gateOption');await hit('#cancelBreak');assert.equal((await saved()).gateField,true);
    await page.reload();await waitForTrace(page,25,10000);await tick(12);
    await open();assert(await page.isChecked('#gateField'));await hit('#cancelBreak');
    await hit('#start');
    const a=await tick(20),b=await tick(380);
    for(const sample of [a,b]){
      assert(sample.trueAir.every(Number.isFinite));assert.equal(sample.trueAir[1],0);
      assert(!sample.end);
    }
    assert.notDeepEqual(a.trueAir,b.trueAir);
    const text=await page.textContent('#flowLabel');
    assert(text.includes('Wind '+Math.round(Math.hypot(...b.trueAir)*3600/1852)+' kt'),text);
    await shot('play');
    await hit('#pause');await hit('#reviewRide');await tick(12);
    assert(await page.isVisible('#review'));await hit('#replayBack');await tick(12);
    assert.deepEqual(errors,[]);
    console.log(spot,width,touch?'simulated touch':'keyboard',text,a.trueAir,b.trueAir);
    await page.close();
  }
});
