// Ordinary touch controls in a disposable Chromium context. No injected rig pose.
const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,manualClock,initialSetup,browserErrors,waitForTrace}=require('./browser.cjs');
async function run(browser,trial){
  const page=await ridePage(browser,true,{width:852,height:393});
  const errors=browserErrors(page);
  await initialSetup(page,{disableFullscreen:true});
  await page.addInitScript(trial=>{
    localStorage.setItem('doug.twoThumbs','1');
    localStorage.setItem('doug.setup.crissy',JSON.stringify({gear:'wing',launch:'sail',tipDrag:true,freeDeck:!!trial}));
  },trial);
  const tick=await manualClock(page,{maxTicks:24,leadMs:20});
  const cdp=await page.context().newCDPSession(page);
  const touch=async(type,...touchPoints)=>{
    await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    await page.evaluate(()=>window.layout());
  };
  const shot=async label=>{
    if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/tip-'+label+'.jpg',quality:96});
  };
  await page.goto(site+'?trace&spot=crissy&surfer=Elsa');
  await waitForTrace(page,40);await tick(36);await page.tap('#start');const init=await tick(1);
  await page.evaluate(()=>layout());
  const point=async(id,num)=>{
    const r=await page.locator('#'+id).boundingBox();
    assert(r,id);
    return (x,y)=>({id:num,x:r.x+r.width*(1+x)/2,y:r.y+r.height*(1+y)/2});
  };
  const board=await point('stick',7),wing=await point('wingPad',8);
  await touch('touchStart',board(0,0),wing(0,.55));
  const straight=await tick(480-Math.round(init.t*120));
  assert(straight.wingCatch&&straight.highFoil&&!straight.wingWater&&!straight.end);
  assert(Math.abs(straight.back-.78125)<.025,JSON.stringify(straight.back));
  await touch('touchMove',board(0,0),wing(-.76,.55));
  if(trial){
    // The same turn into chop. Lift the rear thumb and tap Flag in
    // the second run as soon as the actual rig touches the crest.
    assert(straight.freeDeck);
    await tick(144);
    await touch('touchMove',board(-.78,.48),wing(-.76,.55));
    const carve=await tick(180);
    await touch('touchMove',board(0,0),wing(-.76,.55));
    const wet=await tick(20);
    const markers=page.locator('#boardIcon[data-grip] .footNeedle circle');
    assert.equal(await markers.count(),2);
    assert(await markers.first().isVisible());
    if(trial==='flag'){
      await touch('touchEnd');
      await page.tap('#stance');
    }
    const slide=await tick(18);
    await shot('slide-'+trial);
    if(trial==='hold')assert(await markers.evaluateAll(dots=>dots.some(dot=>dot.getAttribute('fill')==='#ff9347')));
    const exit=await tick(260);
    console.log(trial,{carve:carve.steer,pitch:carve.pitchStick,lossW:wet.wingWater?.lossW,
      grip:slide.traction,offset:slide.soleLeft,flagged:exit.flagged,t:exit.t,end:exit.end,cause:exit.cause?.kind});
    assert(wet.wingWater?.lossW>0);
    if(trial==='flag')assert(exit.flagged&&!exit.end);
    else assert(exit.cause?.kind==='missedDeck'&&exit.end==='separated');
    assert.deepEqual(errors,[]);await page.close();return;
  }
  const bank=await tick(202);
  assert.equal(bank.cantStick,-1);
  await shot('approach');
  const strikes=[];
  for(const t of [14,9,9,9,9,9,9,9,9,9,9,9]){
    const a=await tick(t);
    if(a.wingWater){
      const w=a.wingWater;
      strikes.push([a.t,w.lossW,w.tipDrops,Math.hypot(...w.force)]);
      if(strikes.length===1||strikes.length===4||strikes.length===6)await shot('strike'+strikes.length);
    }
  }
  await touch('touchEnd');
  const exit=await tick(170);
  await shot('exit');
  console.log(JSON.stringify({sheet:straight.back,bank:bank.cantStick,strikes,exit:exit.stage,gap:exit.gap}));
  assert(strikes.length>=2&&strikes.some(q=>q[1]>0&&q[2]>0));
  assert(!exit.end&&!exit.wingWater&&!exit.cantStick);
  assert.deepEqual(errors,[]);await page.close();
}

runBrowser(async browser=>{
  for(const trial of ['','hold','flag'])await run(browser,trial);
});
