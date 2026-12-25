// Entry camera, moving bubbles and optics. Read the lens at render
// time without writing to the solver or moving the camera.
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors,initialSetup}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const [spot,touch] of [['wedge',false],['third',true],['crissy',true]]){
    const page=await ridePage(browser,touch,touch?{width:667,height:306}:{width:960,height:540});
    const errors=browserErrors(page),key=page.keyboard;
    await initialSetup(page,{spot,disableFullscreen:true,...(!touch?{gear:'surf',launch:'paddle'}:{})});
    const tick=await manualClock(page,{maxTicks:18,leadMs:250});
    await page.route('**/fall.js*',async r=>{
      const res=await r.fetch(),src=await res.text();
      const draw='renderer.render(reef.scene,camera);';
      assert(src.includes(draw));
      await r.fulfill({response:res,body:src.replace(draw,`
        const actualDepth=flow.at(camera.position.clone().add(shift)).depth;
        (window.diveFrames??=[]).push({
          depth:actualDepth,bed:camera.position.y-reef.floor(camera.position.x,camera.position.z),
          time:age,parcels:air.active.length,near:camera.near,
          error:renderer.getContext().getError()
        });
        ${draw}`)});
    });
    await page.goto(site+'?trace&pumpWork&spot='+spot+'&surfer=Fabriel');
    await waitForTrace(page,40,16000);await tick(48);
    if(!touch){
      await key.press('Enter');await key.down('ArrowUp');await tick(102);
      await key.press('Space');await tick(160);
      await key.up('ArrowUp');
    }else{
      await page.tap('#start');
      const c=await page.context().newCDPSession(page);
      const point=async(id,n,where)=>{
        const box=await page.locator(id).boundingBox();
        return {x:box.x+box.width/2,y:box.y+box.height*where,id:n};
      };
      const press=touchPoints=>c.send('Input.dispatchTouchEvent',{type:touchPoints.length?'touchStart':'touchEnd',touchPoints});
      await tick(24);
      await press([await point('#stick',1,.85)]);
      const ride=await tick(530);await press([]);
      assert(ride.pumpWork?.samples>0&&ride.wing&&ride.stand);
      const hand=await point('#stance',2,.5);
      await press([hand]);
      assert(!(await tick(47)).end);
      assert.equal((await tick(1)).end,'bail');await press([]);
    }
    assert.equal(await page.getAttribute('body','data-mode'),'fall');
    const out=await page.evaluate(()=>{
      for(let i=0;i<170&&document.body.dataset.mode==='fall';i++)step(7);
      const d=window.diveFrames??[];
      return {count:d.length,dry:d.filter(f=>f.depth<=0).length,
        minBed:Math.min(...d.map(f=>f.bed)),peak:Math.max(...dougFallTrace.map(f=>f.airParcels)),
        gl:d.some(f=>f.error),recorded:dougFallTrace.length,
        detached:dougFallTrace.some(f=>!f.airParcels&&f.age>3.25)};
    });
    console.log(spot,out);
    assert.deepEqual(errors,[]);
    assert(out.count>10&&out.minBed>.35&&out.dry===0&&!out.gl);
    assert(out.peak>0&&out.peak<=28);
    await page.close();
  }
});
