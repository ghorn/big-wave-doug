const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors,initialSetup}=require('./browser.cjs');

const captures=process.env.CAPTURES;

async function check(browser,touch,big,small){
  const page=await ridePage(browser,touch,{width:big[0],height:big[1]});
  const errors=browserErrors(page);
  const tick=await manualClock(page,{maxTicks:20});
  const tap=selector=>touch?page.locator(selector).tap():page.locator(selector).click();
  const visible=selector=>page.locator(selector).isVisible();
  const view=async ([width,height])=>{
    await page.setViewportSize({width,height});
    await page.evaluate(()=>layout());
    await tick(2);
  };
  try{
    await initialSetup(page,{disableFullscreen:true,spot:'third',gear:'wing',launch:'sail'});
    await page.addInitScript(()=>localStorage.setItem('doug.feedback','off'));
    await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(site).origin?route.continue():route.abort());
    await page.goto(site+'?trace&spot=third');
    await waitForTrace(page,40,24000);await tick(12);
    await tap('#openSetup');
    assert.equal(await visible('[data-menu=feedback]'),false);
    await tap('#cancelBreak');
    await tap('#start');await tick(4);
    assert(await visible('#gps'));
    assert(await visible('#wingFeedback'));
    assert.equal(await visible('#powerGauge'),false);
    assert.equal(await visible('#vmg'),false,'wide readout should display VMG once');
    const plots=page.locator('#wingFeedback canvas');
    assert.deepEqual(await plots.evaluateAll(els=>els.map(el=>el.dataset.feedbackPlot)),['pull','work','upwind']);
    const labels=()=>plots.evaluateAll(els=>els.map(el=>el.getAttribute('aria-label')));
    const initial=await labels();
    await page.keyboard.down('ArrowDown');await tick(132);await page.keyboard.up('ArrowDown');
    const powered=await labels();
    assert.notDeepEqual(powered,initial);
    for(const [i,pattern] of [/Pull .*pounds-force/,/Wing power .* watts\. Arm power .* watts/,/Signed upwind speed .*knots/].entries())
      assert.match(powered[i],pattern);

    const geometry=()=>page.evaluate(()=>{
      const box=id=>document.querySelector(id).getBoundingClientRect();
      const panel=box('#wingFeedback'),clashes=[];
      const intersects=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1
        &&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
      for(const id of ['#gps','nav','#bearing','#foilAltitude','#windText','#lieDown','#rideSetup','#readout',
        '#speedTarget','#stance','#stick','#wingPad','#forcePolars','#flowKey']){
        if(intersects(panel,box(id)))clashes.push(id);
      }
      if(panel.left<0||panel.top<0||panel.bottom>innerHeight*.42||panel.right>innerWidth)clashes.push('viewport');
      for(const c of document.querySelectorAll('#wingFeedback canvas')){
        const r=c.getBoundingClientRect();
        if(r.width<125||r.height<32||r.left<panel.left||r.right>panel.right)clashes.push(c.dataset.feedbackPlot);
      }
      return {clashes,bounds:[panel.left,panel.top,panel.width,panel.height].map(Math.round)};
    });
    let drawn=await geometry();
    assert.deepEqual(drawn.clashes,[],JSON.stringify(drawn));
    if(captures)await page.screenshot({path:captures+'/wing-'+big.join('x')+'.png'});
    await page.keyboard.press('l');await tick(2);
    assert(await visible('#forcePolars'));
    drawn=await geometry();
    assert.deepEqual(drawn.clashes,[],JSON.stringify(drawn));
    await page.keyboard.press('l');await tick(2);
    await view(small);
    assert(!await visible('#wingFeedback'));
    assert(!await visible('#powerGauge'),'phone keeps its stored Off selection');
    assert(await visible('#vmg'));
    await tap('#rideSetup');
    assert(await visible('[data-menu=feedback]'));
    await tap('[data-menu=feedback]');
    await view(big);
    assert.equal(await page.getAttribute('#breaks','data-page'),'setup');
    assert(!await visible('[data-menu=feedback]'));
    await view(small);
    await tap('[data-menu=feedback]');
    await tap('[data-feedback=work]');
    await tap('#setupBack');await tap('#confirmBreak');
    await tick(4);
    // Applying a compact preference keeps the live ride and should not
    // reinitialize meters at the next breakpoint.
    assert(await visible('#powerGauge'));
    assert.match(await page.getAttribute('#powerGauge','aria-label'),/^Work/);
    await tap('#powerGauge');await tick(4);
    assert.match(await page.getAttribute('#powerGauge','aria-label'),/^Upwind/);
    if(captures&&touch)await page.screenshot({path:captures+'/wing-compact-'+small.join('x')+'.png'});
    await view(big);
    assert(await visible('#wingFeedback'));
    assert.equal(await page.evaluate(()=>localStorage.getItem('doug.feedback')),'upwind');
    if(touch){
      await view([big[1],big[0]]);
      assert(await visible('#turnDevice'),'tablet portrait preserves the rotation screen');
      await view(big);await tap('#continue');await tick(2);
      assert(await visible('#wingFeedback'));
    }
    await view(small);
    assert.match(await page.getAttribute('#powerGauge','aria-label'),/^Upwind/);
    assert.deepEqual(errors,[]);
    console.log(`${touch?'touch':'desktop'} ${big.join('x')} to ${small.join('x')}: three live plots, compact settings, no overlaps`);
  }finally{await page.close()}
}
async function stockTapes(browser){
  const tapes=[];
  for(const width of [976,900]){
    const page=await ridePage(browser,false,{width,height:578});
    try{
      const errors=browserErrors(page),tick=await manualClock(page,{maxTicks:20});
      await initialSetup(page,{disableFullscreen:true,spot:'third',gear:'wing',launch:'sail'});
      await page.goto(site+'?trace&spot=third');
      await waitForTrace(page,40,24000);await tick(12);
      await page.locator('#start').click();await tick(4);
      assert.equal(await page.locator('#wingFeedback').isVisible(),width>=920);
      await page.keyboard.down('ArrowDown');await tick(132);await page.keyboard.up('ArrowDown');
      await page.keyboard.press('Space');await tick(40);
      await page.keyboard.down('ArrowDown');await tick(46);await page.keyboard.up('ArrowDown');
      tapes.push(await page.evaluate(()=>JSON.stringify(window.dougTrace)));
      assert.deepEqual(errors,[]);
    }finally{await page.close()}
  }
  assert.equal(tapes[0],tapes[1],'feedback layout must preserve the committed trace');
  console.log(JSON.parse(tapes[0]).length,'identical fixed steps in wide and compact mode');
}

runBrowser(async browser=>{
  await check(browser,false,[1440,850],[860,560]);
  await check(browser,false,[920,520],[900,504]);
  await check(browser,true,[960,600],[844,390]);
  await check(browser,true,[1024,768],[844,390]);
  await stockTapes(browser);
});
