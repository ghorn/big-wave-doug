// Same ordinary paddle, pop, hold to bail. Neither marker gets to steer
// a trajectory. The optional follow shot can see later reimmersion.
const {site,runBrowser,ridePage,browserErrors,manualClock,waitForTrace,initialSetup}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const extended of [false,true]){
  const page=await ridePage(browser,false,{width:900,height:540});
  const errors=browserErrors(page),key=page.keyboard;
  const tick=await manualClock(page,{maxTicks:24,leadMs:310});
  await initialSetup(page,{spot:'jaws',gear:'surf',launch:'paddle',disableFullscreen:true});
  await page.goto(site+'?trace&spot=jaws&surfer=Fabriel&clearSpan'+(extended?'&ascent':''));
  await waitForTrace(page,40,20000);await tick(48);
  await key.press('Enter');await key.down('ArrowUp');
  const start=await page.evaluate(()=>{
    step(240);for(let n=240;n<1800;n++){const s=step(1);if(s.end||s.caughtAt)return [s.t,s.caughtAt,s.end,!!s.clearSpan]}
  });
  assert(start?.[1]&&!start[2]&&!start[3]);
  await key.press('Space');await tick(360);
  await key.down('Space');const bail=await tick(48);
  await key.up('Space');await key.up('ArrowUp');
  assert.equal(bail.end,'bail');
  for(let n=0;n<110;n++){
    const info=await page.evaluate(()=>{
      step(22);
      const r=dougFallTrace.at(-1);
      return [r.age,document.body.dataset.mode,r.stroke,r.stagger];
    });
    if(process.env.CAPTURES&&extended&&[46,66,78,84,87,88].includes(n))
      await page.screenshot({path:process.env.CAPTURES+'/ascent-'+n+'.jpg'});
    if(info[1]!=='fall')break;
  }
  const stats=await page.evaluate(()=>{
    const a=dougFallTrace,last=a.at(-1);
    return {end:last.age,entry:last.entry?.kind,exposed:last.exposed,until:last.extraUntil,
     stroke:Math.max(...a.map(r=>r.stroke)),stagger:Math.max(...a.map(r=>r.stagger)),
     tension:Math.max(...a.map(r=>r.leashLoad.newtons)),finite:a.every(r=>Number.isFinite(r.airway.openDepth)),
     above:last.above,peakHit:last.peakHit,mode:document.body.dataset.mode};
  });
  console.log({extended,start,stats});
  assert.equal(stats.mode,'end');
  assert.equal(stats.entry,'dive');
  assert(stats.tension>0&&stats.finite);
  if(extended)assert(stats.above&&stats.exposed>=1&&stats.stagger>0&&stats.until>0&&stats.end<stats.until+.01);
  assert.deepEqual(errors,[]);
  await page.close();
 }
});
