const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const {mkdirSync}=require('node:fs');
const captures=process.env.CAPTURES;
if(captures)mkdirSync(captures,{recursive:true});
const configurations=[
  ['crissy','wing','sail',852,393,true],
  ['third','foil','tow',1280,800,false],
  ['blacks','foil','tow',852,393,true],
  ['mavericks','surf','paddle',568,320,true],
];
runBrowser(async browser=>{
  for(const [spot,gear,launch,width,height,touch] of configurations){
    const page=await ridePage(browser,touch,{width,height});
    const errors=browserErrors(page);
    const tick=await manualClock(page,{maxTicks:24,leadMs:10});
    await initialSetup(page,{spot,gear,launch,disableFullscreen:true});
    const url=new URL(site);
    url.search='?trace&fps=1&spot='+spot+'&surfer=Uncle%20Doug';
    await page.goto(url.href);
    await waitForTrace(page,25,20000);
    if(width===852)await page.evaluate(()=>{
      for(const v of ['--ls','--rs'])document.documentElement.style.setProperty(v,'68px');
    });
    const snap=async label=>{if(captures)await page.screenshot({path:captures+'/'+spot+'-'+label+'.jpg',quality:93})};
    const panel=page.locator('#foilAltitude');
    await tick(12);
    assert(!await panel.isVisible());
    await page.keyboard.press('Enter');
    if(gear==='wing')await page.keyboard.down('ArrowDown');
    let max=0,min=Infinity;
    for(let n=24;n<=(gear==='surf'?48:1200);n+=24){
      if(launch==='tow'&&n===744)await page.keyboard.press('Space');
      const t=await tick(24);
      assert.equal(await panel.isVisible(),gear!=='surf',spot+' '+n);
      if(n===72||n===960||n===1200)await snap(n);
      if(gear==='surf')continue;
      const rc=await panel.evaluate(p=>{
        const r=p.getBoundingClientRect(),stats=document.querySelector('.stats').getBoundingClientRect();
        return {cm:p.querySelector('b').textContent,pos:parseFloat(p.style.getPropertyValue('--board-height')),
          breach:p.classList.contains('breaching'),fits:r.left>=0&&r.top>=0&&r.bottom<=innerHeight&&r.right<=stats.left+1};
      });
      assert(rc.fits,spot+' '+n+' '+JSON.stringify(rc));
      assert.equal(rc.breach,t.foilTipCover<=0);
      const cm=Math.round(100*(t.gap>0?t.gap:-t.sink));
      assert.equal(Number(rc.cm.replace('−','-')),cm||0,spot+' '+n);
      max=Math.max(max,cm);min=Math.min(min,cm);
      if(t.gap>0)assert(Math.abs(rc.pos-(22+78*t.gap/(t.gap+Math.max(0,t.foilTipCover))))<.01);
      else assert(rc.pos<=22);
    }
    if(gear!=='surf')assert(min<0&&max>0,spot+' '+[min,max]);
    await page.keyboard.up('ArrowDown');
    await page.click('#pause');await tick(4);
    await snap('pause');
    for(const alpha of [20,65,85,40,20]){
      await page.click('#hudGlass');
      assert.equal(await page.textContent('#hudGlass'),'HUD '+alpha+'%');
    }
    await page.reload();await waitForTrace(page,25,20000);await tick(4);
    assert.equal(await page.textContent('#hudGlass'),'HUD 20%');
    assert.deepEqual(errors,[]);
    console.log({spot,cm:gear==='surf'?'hidden':[min,max],width,height,touch});
    await page.close();
  }
});
