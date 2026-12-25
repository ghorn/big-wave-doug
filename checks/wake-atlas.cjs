// Observe complete wake textures on real runs. Intercept the draw and
// compare with the Rust rasterizer using the exact same release history.
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors,initialSetup}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const [spot,gear,launch,rider,touch] of [
    ['wedge','surf','paddle','Uncle Doug',false],['jaws','foil','tow','Fabriel',true]
  ]){
    const page=await ridePage(browser,touch);
    const errors=browserErrors(page),key=page.keyboard;
    await initialSetup(page,{spot,gear,launch,disableFullscreen:true});
    const tick=await manualClock(page,{maxTicks:24,leadMs:250});
    const hook=(file,a,b)=>page.route('**/'+file+'*',async r=>{
      const res=await r.fetch();
      const code=await res.text();
      assert.ok(code.includes(a),file);
      await r.fulfill({response:res,body:code.replace(a,b)});
    });
    await hook('wake-atlas.js','return {texture:target.texture,draw};',`
      window.readAtlas=out=>renderer.readRenderTargetPixels(target,0,0,SIZE,SIZE,out);
      window.assertBlank=()=>{
        draw(0);
        const data=new Uint8Array(SIZE*SIZE*4);window.readAtlas(data);
        if(data.some((v,i)=>v!==((i&2)?128:0)))throw Error('Stale pixels on a dry deck');
      };
      return {texture:target.texture,draw};
    `);
    await hook('wake.js','if(drawPackets)drawPackets(packets);',`
      if(drawPackets){
        drawPackets(packets);
        const stats=window.wakeStats??={frames:0,empty:0,wet:0,total:0,mismatch:0,aboveOne:0,
          max:0,sum:0,mast:0,peak:0};
        if(s.foil&&s.foilWet>0)stats.mast++;
        stats.frames++;
        stats.peak=Math.max(packets,stats.peak);
        if(!packets)stats.empty++;
        window.readAtlas(data);
        const before=trackView.slice(0,count*23);
        wasm.wake_paint(0,count,length,beam,s.a,s.developed,s.travel);
        for(let i=0;i<before.length;i++)if(!Object.is(before[i],trackView[i]))throw Error('Track mismatch');
        for(let i=0;i<data.length;i++){
          const diff=Math.abs(data[i]-pixels[i]);
          if(diff>0){
            if(!packets)throw Error('Stale texture in a dry frame');
            if(diff>1)stats.aboveOne++;
            stats.sum+=diff;stats.max=Math.max(stats.max,diff);stats.mismatch++;
          }
          if(pixels[i]!==((i&2)?128:0))stats.wet++;
        }
        stats.total+=data.length;
      }
    `);
    await page.goto(site+'?trace&spot='+spot+'&surfer='+encodeURIComponent(rider));
    await waitForTrace(page,40,20000);
    await tick(36);await key.press('Enter');
    if(!touch){
      await key.down('ArrowUp');await tick(618);await key.press('Space');await tick(245);
      await key.down('ArrowLeft');await key.down('ArrowDown');await tick(120);
      await key.up('ArrowLeft');await key.up('ArrowDown');await tick(330);
      await key.press('j');await tick(1);
      assert.ok(await page.locator('#replaySeek').isVisible());
      for(const k of [600,1240,900]){
        await page.locator('#replaySeek').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},k);
        await tick(1);
        assert.equal(await page.locator('#replaySeek').evaluate(el=>+el.value),k);
      }
    }else{
      await key.down('ArrowDown');await tick(730);await key.up('ArrowDown');
      await key.down('ArrowRight');await tick(330);await key.up('ArrowRight');await tick(220);
    }
    const s=await page.evaluate(()=>{window.assertBlank();return window.wakeStats});
    console.log(spot,s);
    assert.deepEqual(errors,[]);
    assert.ok(s.frames>40 && s.wet>1000 && s.peak>20);
    if(touch)assert.ok(s.mast>30);
    // Float projection and depth ties can differ by a byte or choose an
    // adjacent packet. Guard on active channels as well as empty frames.
    assert.ok(s.aboveOne/s.wet<.0002 && s.sum/s.wet<.005);
    await page.close();
  }
});
