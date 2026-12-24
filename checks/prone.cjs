// Paired control checks on a breaking wave and via the open-water stick.
// Advance the game's normal fixed-step loop, with no simulated ride state.
const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:8538/';
async function play(browser,touch){
  const page=await browser.newPage({viewport:touch?{width:844,height:390}:{width:1180,height:720},
    isMobile:touch,hasTouch:touch});
  const errors=[],key=page.keyboard;
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(9000);
  await page.addInitScript(()=>{
    Object.defineProperty(document,'fullscreenEnabled',{value:false});
    let q=[],clock;
    window.requestAnimationFrame=f=>q.push(f);
    window.advance=n=>{
      clock??=performance.now()+200;
      while(n>0){
        const k=Math.min(n,16);n-=k;clock+=1000*k/120+.00001;
        for(const cb of q.splice(0))cb(clock);
      }
      return dougTrace.at(-1);
    };
  });
  const tick=n=>page.evaluate(n=>advance(n),n);
  const dev=await page.context().newCDPSession(page);
  for(const rider of ['Eleanor','Brent','Savannah']){
    const spot=touch?'crissy':'wedge';
    await page.goto(site+'?trace&spot='+spot+'&surfer='+rider);
    await page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:30});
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
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
  try{for(const touch of [false,true])await play(browser,touch)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
