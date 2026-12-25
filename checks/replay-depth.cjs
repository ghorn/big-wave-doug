const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors,initialSetup}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const [touch,spot] of [[false,'jaws'],[true,'third'],[false,'third']]){
  const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:960,height:540});
  const errors=browserErrors(page),key=page.keyboard,tick=await manualClock(page,{maxTicks:24,leadMs:240});
  const open=spot==='third',label=touch?'mobile':spot;
  await initialSetup(page,{spot,disableFullscreen:true,...!open&&{gear:'surf',launch:'paddle'}});
  await page.goto(site+'?trace&spot='+spot+'&surfer=Fabriel&ascent&work&clearance');
  await waitForTrace(page,40,20000);
  const shot=name=>process.env.CAPTURES?page.screenshot({path:process.env.CAPTURES+'/depth-'+label+'-'+name+'.jpg'}):null;
  const press=async id=>{
    const loc=page.locator('#'+id),b=await loc.boundingBox();
    assert(b&&await loc.isVisible(),id);
    const xy=[b.x+b.width/2,b.y+b.height/2];
    if(touch)await page.touchscreen.tap(...xy);else await page.mouse.click(...xy);
    await tick(1);
  };
  const value=()=>page.locator('#replayForces').textContent();
  const seek=async n=>{
    await page.locator('#replaySeek').evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input'))},n);
    await tick(1);
    return value();
  };
  const fits=()=>page.evaluate(()=>{
    const box=id=>document.getElementById(id).getBoundingClientRect();
    const c=box('replayData'),b=box('replayBack');
    return b.x>=c.right&&c.bottom<innerHeight*.4&&c.x>=0&&
      document.getElementById('replayData').scrollWidth<=c.width+1;
  });
  await tick(48);await key.press('Enter');
  if(open){
    await key.down('ArrowDown');await tick(742);await key.up('ArrowDown');
    const recorded=await page.evaluate(()=>dougTrace[431]);
    assert(recorded.clearance&&recorded.powerWkg.water);
    await key.press('j');await tick(1);await seek(432);
    await press('replayData');await press('replayData');
    const power=await value();
    assert(power.includes('flow')&&power.includes(recorded.powerWkg.water.ambient.toFixed(1)));
    await shot('power');assert(await fits());
    await press('replayData');
    const result=await value(),c=recorded.clearance;
    assert(result.includes('Hull gap '+Math.round(c.hullM*100)+' cm'));
    assert(result.includes('Foil cover '+Math.round(c.frontCoverM*100)+' cm'));
    assert(!/NaN|undefined/.test(result));assert(await fits());
    await shot('cover');
    await seek(11);await seek(630);assert.equal(await seek(432),result);
    await press('replayData');assert((await value()).includes('lift / drag'));
    console.log({touch,power,result});
  }else{
    await key.down('ArrowUp');await tick(308);await key.press('Space');await tick(360);
    await key.down('Space');await tick(48);await key.up('Space');await key.up('ArrowUp');
    const end=await page.evaluate(()=>{
      for(let i=0;i<120&&document.body.dataset.mode==='fall';i++)step(24);
      return {n:dougTrace.length,frames:dougFallTrace.length,last:dougFallTrace.at(-1).exposed};
    });
    assert(end.last>=1);await press('reviewRide');await seek(end.n+121);
    await press('replayData');
    const underwater=await value();
    assert(/Face .* under · leash \d+ lbf/.test(underwater),underwater);
    await shot('tether');
    const final=await seek(end.n+end.frames-9);
    assert(/Face .* clear/.test(final),final);assert(await fits());
    await shot('head');
    assert.equal(await seek(end.n+121),underwater);
    await press('replayData');assert.match(await value(),/Headfirst dive/);
    console.log({end,underwater,final});
  }
  await press('replayBack');
  assert.deepEqual(errors,[]);
  await page.close();
 }
});
