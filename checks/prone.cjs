// Paired control checks on a breaking wave and via the open-water stick.
// Advance the game's normal fixed-step loop, with no simulated ride state.
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function play(browser,touch){
  const page=await ridePage(browser,touch);
  const errors=[],key=page.keyboard;
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(9000);
  await initialSetup(page,{disableFullscreen:true});
  const tick=await manualClock(page,{maxTicks:16,epsilonMs:.00001});
  const dev=await page.context().newCDPSession(page);
  for(const rider of ['Eleanor','Brent','Savannah']){
    const spot=touch?'crissy':'wedge';
    await page.goto(site+'?trace&spot='+spot+'&surfer='+rider);
    await waitForTrace(page,30);
    await tick(40);
    if(touch)await page.tap('#start');else await key.press('Enter');
    await tick(6);
    assert.equal(await page.textContent('#rideSurfer'),rider);
    assert(!(await page.isVisible('#stance')));
    const stick=await page.locator('#stick').boundingBox();
    const up=on=>touch?dev.send('Input.dispatchTouchEvent',{type:on?'touchStart':'touchEnd',
      touchPoints:on?[{id:1,x:stick.x+stick.width*.5,y:stick.y+stick.height*.12}]:[]}):on?key.down('ArrowUp'):key.up('ArrowUp');
    await key.press('Space');await tick(40);
    await key.down('Space');const held=await tick(75);await key.up('Space');await tick(2);
    assert.equal(held.sip,0);assert(!held.end);
    await up(true);
    const active=await tick(100);
    assert(active.effort>.92&&!active.gliding&&!active.end,rider+' paddle '+active.effort);
    if(rider==='Savannah')assert(active.sip>.8);
    if(rider==='Eleanor')assert(active.grab<.05);
    await up(false);
    const coast=await tick(102);
    assert(coast.effort<.02&&!coast.end,rider+' coast '+coast.effort);
    if(rider==='Brent')assert(coast.gliding&&coast.trim<-.9);
    if(rider==='Eleanor')assert(coast.grab>.98);
    if(rider==='Savannah')assert(coast.sip<.05);
    if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/'+spot+'-'+rider+'-coast.jpg'});
    await up(true);
    const again=await tick(94);
    assert(again.effort>.92&&!again.gliding&&!again.end,rider+' restart '+again.effort);
    await up(false);
    const valid=await page.evaluate(()=>dougTrace.every(s=>!s.toggle&&!s.wantStand&&!s.stand&&!s.bailHold&&!s.end));
    assert(valid,rider+' action leaked');
    await key.press('h');
    const help=await page.innerText('#guide');
    assert(!/Space|bail|action button/i.test(help)&&/Release/i.test(help),help);
    console.log(spot,rider,'effort',...[active,coast,again].map(x=>x.effort.toFixed(3)),'Space ignored');
  }
  assert.deepEqual(errors,[]);
  await page.close();
}
runBrowser(async browser=>{
  for(const touch of [false,true])await play(browser,touch);
});
