// Exercise the actual flag/grab controls and check air work while turning.
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const touch of [false,true]){
    const page=await ridePage(browser,touch),tick=await manualClock(page,{maxTicks:24,leadMs:240});
    const errors=browserErrors(page),key=page.keyboard;
    await initialSetup(page,{disableFullscreen:true});
    await page.goto(site+'?trace&work&gripLoad&spot=crissy&surfer=Uncle%20Doug&wingSpan=yaw');
    await waitForTrace(page,40,20000);await tick(48);
    const stance=()=>touch?page.tap('#stance'):key.press('Space');
    if(touch)await page.tap('#start');else await key.press('Enter');
    const up=await tick(720);
    assert(up.wing&&up.wingBlades==='yaw'&&!up.end);
    if(touch){
      const c=await page.context().newCDPSession(page);
      const b=await page.locator('#stick').boundingBox();
      await c.send('Input.dispatchTouchEvent',{type:'touchStart',
        touchPoints:[{id:1,x:b.x+b.width*.8,y:b.y+b.height*.65}]});
      await tick(82);
      await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else{
      await key.down('ArrowLeft');await tick(82);await key.up('ArrowLeft');
    }
    if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/yaw-'+touch+'.jpg'});
    await stance();const flag=await tick(105);
    assert(flag.flagged&&flag.powerWkg.air?.wingSpanYawNmKg===undefined);
    await stance();const grab=await tick(145);
    assert(!grab.flagged&&!grab.end&&grab.gripLoad&&grab.powerWkg.air?.wingSpanYawNmKg!==undefined);
    const data=await page.evaluate(()=>{
      let samples=0,turn=0,residual=0,wrench=0;
      for(const p of dougTrace){
        const a=p.powerWkg?.air;
        if(a?.wingSpanYawNmKg===undefined)continue;
        const sum=a.wingAmbientWkg+a.bodyAmbientWkg-a.wingLossWkg-a.bodyLossWkg-
          a.wingWorldTranslationWkg-a.bodyWorldTranslationWkg+a.wingStrokeWkg-a.wingLegWkg-
          a.sailAppliedYawWkg-a.bodyAppliedYawWkg;
        samples++;
        residual=Math.max(residual,Math.abs(sum));
        if(p.steer)turn=Math.max(turn,Math.abs(a.wingSpanYawNmKg));
        if(p.gripLoad)wrench=Math.max(wrench,p.gripLoad.last.momentClosureNm);
      }
      return {samples,turn,residual,wrench};
    });
    console.log({touch,...data});
    assert(data.samples>0&&data.turn>0&&data.residual<1e-9&&data.wrench<1e-8);
    assert.deepEqual(errors,[]);await page.close();
  }
});
