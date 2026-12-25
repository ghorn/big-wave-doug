const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
runBrowser(async browser=>{
 for(const spot of ['mavericks','teahupoo','wedge','jaws','nazare']){
  const touch=spot==='teahupoo'||spot==='nazare',exit=spot==='wedge';
  const [pop,on,off,finish,distance]={
    mavericks:[1089,1261,1393,2740,160],teahupoo:[1111,1269,1419,2280,85],
    wedge:[1133,1291,1411],jaws:[1116,1281,1401,2900,200],nazare:[1416,1644,1722,2820,210]
  }[spot];
  const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:1040,height:560});
  const tick=await manualClock(page,{maxTicks:24,leadMs:240}),key=page.keyboard;
  const errors=browserErrors(page);
  const shot=name=>process.env.CAPTURES?page.screenshot({path:process.env.CAPTURES+'/single-'+spot+'-'+name+'.jpg',quality:93}):null;
  const press=q=>touch?page.tap(q,{timeout:4500}):page.click(q,{timeout:4500});
  await initialSetup(page,{spot,gear:'surf',launch:'paddle',disableFullscreen:true});
  await page.goto(site+'?trace&spot='+spot+'&surfer='+(exit?'Uncle%20Doug':'Fabriel'));
  await waitForTrace(page,40,20000);await tick(48);
  await press('#openSetup');await press('[data-menu=launch]');
  assert(!await page.isVisible('#waveSets')&&!await page.isChecked('#startOutside'));
  await press('#startOutside');await shot('menu');
  assert(await page.isChecked('#startOutside'));
  await press('#setupBack');await press('#confirmBreak');await tick(24);
  const saved=await page.evaluate(id=>JSON.parse(localStorage.getItem('doug.setup.'+id)),spot);
  assert(saved.startOutside&&!saved.sets);
  await press('#start');let step=0;
  const go=async i=>{const p=await tick(i-step);step=i;assert(!p.member&&!p.end,p.end);return p};
  const prior=await go(600);assert(!prior.caughtAt);
  await shot('waiting');
  if(touch){
    const c=await page.context().newCDPSession(page);
    const box=await page.locator('#stick').boundingBox(),b=await page.locator('#stance').boundingBox();
    const up={id:1,x:box.x+box.width*.5,y:box.y+box.height*.16};
    const left={...up,x:box.x+box.width*.14},stand={id:2,x:b.x+b.width/2,y:b.y+b.height/2};
    const send=async(type,...touchPoints)=>{await c.send('Input.dispatchTouchEvent',{type,touchPoints});await page.evaluate(()=>layout())};
    await send('touchStart',up);
    assert((await go(pop)).caughtAt>5);
    await send('touchStart',up,stand);await send('touchEnd');await send('touchStart',up);
    await go(on);await send('touchMove',left);
    await go(off);await send('touchMove',up);
    const r=await go(finish);await send('touchEnd');
    assert(r.completedAt&&r.stand>.94&&r.distance>=distance);
  }else{
    const dir=exit?'ArrowLeft':'ArrowRight';
    await key.down('ArrowUp');
    assert((await go(pop)).caughtAt>5);
    await key.press('Space');await go(on);await key.down(dir);
    await go(off);await key.up(dir);
    if(exit){
      await go(1867);await key.up('ArrowUp');await key.down(dir);
      await go(1975);await key.up(dir);await key.down('ArrowUp');
      const landed=await go(2460);
      assert(landed.win?.kind==='launch'&&landed.win.t>landed.completedAt&&landed.rawLoad>0);
      await key.up('ArrowUp');await key.press('Space');
      const end=await tick(660);
      assert(end.win?.kind==='launch'&&end.end==='rest');
    }else{
      const r=await go(finish);await key.up('ArrowUp');
      assert(r.completedAt&&r.stand>.94&&r.distance>=distance);
    }
  }
  await shot('ride');
  const last=await page.evaluate(()=>dougTrace.at(-1));
  console.log(spot,{lead:last.lead,catch:last.caughtAt,split:last.completedAt,distance:last.distance,win:last.win,end:last.end});
  assert.deepEqual(errors,[]);await page.close();
 }
});
