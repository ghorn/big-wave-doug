// Real keyboard and touch edges. A tap can begin and end between frames.
const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:8538/';
async function run(browser,touch){
  const page=await browser.newPage({isMobile:touch,hasTouch:touch,
    viewport:touch?{width:844,height:390}:{width:1180,height:750}});
  const errors=[],key=page.keyboard;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(()=>{
    let q=[],clock;
    window.requestAnimationFrame=f=>q.push(f);
    window.playTicks=n=>{
      clock??=performance.now()+200;
      while(n>0){
        const step=Math.min(10,n);n-=step;clock+=1000*step/120+.00001;
        const calls=q;q=[];for(const f of calls)f(clock);
      }
      return dougTrace.at(-1);
    };
  });
  await page.goto(new URL('?spot=third&surfer=Uncle%20Doug&trace',site).href);
  await page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:50});
  const tick=n=>page.evaluate(t=>playTicks(t),n);
  const shot=async name=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/'+(touch?'touch-':'keys-')+name+'.jpg'});
  await tick(24);
  if(touch)await page.tap('#start');else await key.press('Enter');
  await tick(24);
  const dev=await page.context().newCDPSession(page);
  const stick=await page.locator('#stick').boundingBox();
  const point=()=>({id:1,x:stick.x+stick.width*.5,y:stick.y+stick.height*.87});
  const down=()=>touch?dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point()]}):key.down('ArrowDown');
  const up=()=>touch?dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}):key.up('ArrowDown');
  const flag=()=>touch?page.tap('#flag'):key.press('ArrowUp');
  await down();
  const a=await tick(530);
  assert(a.wing&&a.handPull>.98&&a.sheeting>.98);
  if(!touch){
    assert.equal(await page.getAttribute('#flag','aria-keyshortcuts'),'ArrowUp W');
    assert.equal(await page.getAttribute('#pump','aria-keyshortcuts'),'E');
    await key.press('g');
    assert.equal(await page.getAttribute('#flag','aria-pressed'),'false');
    await key.down('ArrowUp');await tick(9);
    await key.down('ArrowUp');await tick(9); // OS key repeat must not regrip
    await key.up('ArrowUp');await key.down('ArrowDown');
  }
  else {
    // Tap Flag with a second finger while holding the stick down.
    const box=await page.locator('#flag').boundingBox();
    const button={id:2,x:box.x+box.width/2,y:box.y+box.height/2};
    await dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(),button]});
    await dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[button]});
  }
  const b=await tick(100);
  assert(b.flagged&&b.flagFraction===1&&!b.pumpPower&&b.handPull<.005);
  assert.equal(await page.locator('#hard span').last().textContent(),'Grab');
  assert.match(await page.locator('#warning').innerText(),touch?/Center/:/Release/);
  await shot('loose');
  if(touch){
    const move=pos=>dev.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[pos]});
    await move({...point(),y:stick.y+stick.height*.5});
    await move(point());
  }else{
    await up();await down();
  }
  await up();
  const c=await tick(1);
  assert(!c.flagged&&c.gripPower<.1&&c.handPull<.01);
  await tick(42);await shot('reach');
  const d=await tick(36);await shot('pull');
  const e=await tick(106);
  const report=await page.evaluate(start=>{
    const trace=dougTrace.filter(f=>f.t>start);
    const positive=trace.filter(f=>f.pumpPower>5);
    return {first:positive[0]?.t-start,peak:Math.max(...positive.map(f=>f.pumpPower)),
      strokes:trace.filter((f,i)=>f.handPull>.5&&trace[i-1]?.handPull<=.5).length,
      maxPull:Math.max(...trace.map(f=>f.handPull))};
  },b.t);
  console.log(touch?'touch':'keyboard',report);
  assert(!d.flagged&&d.handPull>.5&&e.handPull<.01&&!e.end);
  assert(report.strokes===1&&report.maxPull>.68&&report.first>.25&&report.first<.65&&report.peak>20);
  // Regrip without the extra pump remains available.
  await flag();assert((await tick(90)).flagged);
  if(touch)await page.tap('#flag');else await page.click('#flag');
  const f=await tick(120);
  assert(!f.flagged&&f.handPull<.01&&f.gripPower>.95);
  // Holding after a regrab maintains a sheeted wing with no auto-pumping.
  await flag();await tick(90);await down();const g=await tick(208);
  assert(!g.flagged&&g.handPull>.99&&g.sheeting>.99&&Math.abs(g.pumpPower)<1);
  await up();
  if(!touch){
    await key.press('g');assert(!(await tick(1)).flagged);
    await key.down('e');const eased=await tick(132);await key.up('e');
    assert(!eased.flagged&&eased.sheeting<.01);
    await key.press('Space');const prone=await tick(135);
    assert(!prone.wantStand);
    await key.down('ArrowUp');const paddle=await tick(4);await key.up('ArrowUp');
    assert(paddle.power&&!paddle.flagged);
    console.log('Up repeat, old G removed, E Ease and prone Up passed');
  }
  await page.close();
  assert.deepEqual(errors,[]);
}
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
  try{for(const touch of [false,true])await run(browser,touch)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
