// Real keyboard and touch edges. A tap can begin and end between frames.
const {site,runBrowser,ridePage,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function run(browser,touch){
  const page=await ridePage(browser,touch,touch?undefined:{width:1180,height:750});
  const errors=browserErrors(page),key=page.keyboard;
  const tick=await manualClock(page,{maxTicks:10,epsilonMs:.00001});
  await page.goto(new URL('?spot=third&surfer=Uncle%20Doug&trace',site).href);
  await waitForTrace(page,50);
  const shot=async name=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/'+(touch?'touch-':'keys-')+name+'.jpg'});
  await tick(24);
  if(touch)await page.tap('#start');else await key.press('Enter');
  await tick(24);
  const dev=await page.context().newCDPSession(page);
  const stick=await page.locator('#stick').boundingBox();
  const point=()=>({id:1,x:stick.x+stick.width*.5,y:stick.y+stick.height*.87});
  const down=()=>touch?dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point()]}):key.down('ArrowDown');
  const up=()=>touch?dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}):key.up('ArrowDown');
  const tap=()=>touch?page.tap('#stance'):key.press('Space');
  await down();
  const a=await tick(530);
  assert(a.wing&&a.handPull>.98&&a.sheeting>.98);
  assert.equal(await page.locator('#flag').count(),0);
  assert.equal(await page.innerText('#stanceAction'),'Flag wing');
  assert.equal(await page.getAttribute('#lieDown','aria-keyshortcuts'),'X');
  assert.equal(await page.getAttribute('#stance','aria-keyshortcuts'),'Space');
  assert.equal(await page.getAttribute('#pump','aria-keyshortcuts'),'ArrowUp W');
  if(!touch){
    await key.press('g');
    await key.down('Space');await tick(9);
    await key.down('Space'); // OS repeat
    const held=await tick(9);
    assert(!held.flagged&&held.wantStand);
    await key.up('Space');await key.down('ArrowDown');
  }else{
    // Second finger taps stance while the first still pulls the stick.
    const box=await page.locator('#stance').boundingBox();
    const button={id:2,x:box.x+box.width/2,y:box.y+box.height/2};
    await dev.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(),button]});
    const held=await tick(18);
    assert(!held.flagged&&held.wantStand);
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
  await tap();assert((await tick(90)).flagged);
  await tap();
  const f=await tick(120);
  assert(!f.flagged&&f.handPull<.01&&f.gripPower>.95);
  // Holding after a regrab maintains a sheeted wing with no auto-pumping.
  await tap();await tick(90);await down();const g=await tick(208);
  assert(!g.flagged&&g.handPull>.99&&g.sheeting>.99&&Math.abs(g.pumpPower)<1);
  await up();
  if(!touch){
    await key.press('g');assert(!(await tick(1)).flagged);
    // Let the previous full pull relax to neutral while holding E.
    await key.down('e');const idle=await tick(240);await key.up('e');
    assert(await page.evaluate(()=>dougTrace.slice(-240).every(t=>!t.power&&!t.back&&!t.flagged)));
    console.log('neutral E',idle.power,idle.back,idle.flagged,idle.sheeting,idle.end);
    assert(!idle.power&&!idle.back&&!idle.flagged&&Math.abs(idle.sheeting-.63)<.01);
    await key.down('ArrowUp');await tick(12);await key.down('ArrowUp');
    const eased=await tick(132);await key.up('ArrowUp');
    assert(eased.power&&!eased.flagged&&eased.sheeting<.01);
  }
  if(touch)await page.tap('#lieDown');else await key.press('x');
  const prone=await tick(135);
  assert(!prone.wantStand&&!prone.stand);
  assert.equal(await page.innerText('#stanceAction'),'Stand');
  assert(!(await page.isVisible('#lieDown')));
  await key.down('ArrowUp');const paddle=await tick(4);await key.up('ArrowUp');
  assert(paddle.power&&!paddle.flagged);
  await tap();
  const standing=await tick(120);
  assert(standing.wantStand&&standing.stand===1&&!standing.flagged&&!standing.end);
  assert(await page.isVisible('#lieDown'));
  const rect=await page.locator('#stance').boundingBox();
  const hold=()=>touch?dev.send('Input.dispatchTouchEvent',{type:'touchStart',
    touchPoints:[{id:1,x:rect.x+rect.width/2,y:rect.y+rect.height/2}]}):key.down('Space');
  const letGo=()=>touch?dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}):key.up('Space');
  if(touch){
    // An interrupted hold has no release action and clears its timer.
    await hold();await tick(24);
    await dev.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    const canceled=await tick(35);
    assert(!canceled.flagged&&canceled.wantStand&&!canceled.end);
  }
  await hold();
  const charging=await tick(47);
  assert(!charging.flagged&&charging.wantStand&&!charging.end);
  // Just under 0.4 seconds, releasing should still be a flag tap.
  await letGo();
  const released=await tick(1);
  assert(released.flagged&&released.wantStand&&!released.end);
  if(!touch)await tap();
  await hold();
  const almost=await tick(47);
  assert(almost.flagged===touch&&almost.wantStand&&!almost.end);
  const bailed=await tick(1);
  await letGo();
  assert(bailed.flagged===touch&&bailed.cause?.kind==='bail');
  assert.equal(await page.getAttribute('body','data-mode'),'fall');
  console.log(touch?'touch':'keyboard','flag tap, prone, stand and 48-tick bail passed');
  await page.close();
  assert.deepEqual(errors,[]);
}
runBrowser(async browser=>{
  for(const touch of [false,true])await run(browser,touch);
},{mute:false});
