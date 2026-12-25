const {site,runBrowser,ridePage,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');

async function run(browser,width,height,touch){
  const page=await ridePage(browser,touch,{width,height});
  const tick=await manualClock(page,{leadMs:0,epsilonMs:.001}),errors=browserErrors(page);
  const hit=s=>touch?page.locator(s).tap():page.locator(s).click();
  const text=s=>page.locator(s).innerText();
  const seen=s=>page.locator(s).isVisible();
  const shot=async name=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/setup-'+width+'-'+name+'.jpg',quality:87});
  page.setDefaultTimeout(6000);
  await page.goto(site+'?trace&surfer=Ryan&spot=crissy');
  await waitForTrace(page,20);await tick(30);assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#surferName').textContent(),'Florida Ryan');
  await hit('#openSetup');
  await shot('crissy');
  async function climate(month,temps){
    assert(await seen('#seasonMonth')&&await seen('#seasonWeather'));
    assert.equal(await page.locator('#seasonMonth').textContent(),month);
    assert.equal(await text('#seasonWeather'),temps);
    const cropped=await page.locator('#seasonWeather').evaluate(el=>{
      const card=el.closest('button').getBoundingClientRect(),t=el.getBoundingClientRect();
      return t.bottom>card.bottom+1||t.right>card.right+1||el.scrollWidth>el.clientWidth+1||
        t.top<0||t.bottom>innerHeight||t.left<0||t.right>innerWidth;
    });
    assert(!cropped,'clipped '+width);
  }
  await climate('July','Air 72° · Water 60°F');
  await hit('#cancelBreak');
  await hit('#start');await tick(12);
  async function launch(name){
    assert.equal(await text('#rideName'),'Launch');
    assert(!await seen('#cancelBreak'));
    await shot(name);
    await hit('#confirmBreak');await tick(12);
    assert.equal(await page.getAttribute('body','data-mode'),'play');
    assert.equal(await page.locator('dialog[open]').count(),0);
  }
  await hit('#rideSetup');
  assert(await seen('#cancelBreak'));
  await hit('[data-menu=location]');await hit('[data-site=third]');
  await climate('July','Air 71° · Water 70°F');
  await launch('third');
  assert.equal(await page.locator('#rideBreak').textContent(),'3rd Ave');
  await hit('#pause');await hit('#changeSetup');await hit('[data-menu=gear]');
  await hit('[data-gear=foil]');
  if(await seen('#setupBack'))await hit('#setupBack');
  await launch('foil');
  assert.equal(await page.locator('#rideSurfer').textContent(),'Florida Ryan');
  assert(await page.evaluate(()=>dougTrace.some(s=>s.foil&&!s.wing)));
  await hit('#rideSetup');await hit('[data-menu=surfer]');
  await shot('riders');await hit('[data-rider="2"]');await launch('fabriel');
  assert.equal(await page.locator('#rideSurfer').textContent(),'Fabriel');
  await hit('#rideSetup');await hit('[data-mode-choice=break]');
  await hit('[data-menu=location]');await hit('[data-site=teahupoo]');
  await climate('August','Air 76° · Water 80°F');
  await launch('teahupoo');
  assert.equal(await page.locator('#rideBreak').textContent(),'Teahupoʻo');
  await hit('#rideSetup');await hit('[data-menu=location]');await hit('[data-site=blacks]');
  await page.keyboard.press('Escape');await tick(3);
  assert.equal(await page.locator('#rideBreak').textContent(),'Teahupoʻo');
  assert.deepEqual(errors,[]);
  console.log({width,height,touch,legacyAlias:true,launches:4});
  await page.close();
}
runBrowser(async browser=>{
 for(const [w,h,touch] of [[844,390,true],[568,320,true],[568,265,true],[1280,800,false]])await run(browser,w,h,touch);
});
