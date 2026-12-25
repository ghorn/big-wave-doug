const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors,initialSetup}=require('./browser.cjs');
const assert=require('node:assert/strict');
const shot=(p,id)=>process.env.CAPTURES?p.screenshot({path:process.env.CAPTURES+'/living-'+id+'.png'}):Promise.resolve();
runBrowser(async browser=>{
 const results=[];
 for(const [spot,touch,work] of [['third',true,true],['third',false,false],['jaws',false,false]]){
   const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:960,height:540});
   const errors=browserErrors(page),key=page.keyboard,tick=await manualClock(page,{maxTicks:12,leadMs:240});
   await initialSetup(page,{spot,disableFullscreen:true});
   await page.addInitScript(()=>{let seed=2026;Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)});
   await page.goto(site+'?trace&spot='+spot+'&surfer=Fabriel'+(work?'&work':''));
   await waitForTrace(page,40,18000);
   await tick(48);await key.press('Enter');
   const tap=async id=>{
     const el=page.locator('#'+id),b=await el.boundingBox();
     assert(b&&await el.isVisible(),id+' must be visible');
     const pt=[b.x+b.width/2,b.y+b.height/2];
     if(touch)await page.touchscreen.tap(...pt);else await page.mouse.click(...pt);
   };
   const display=()=>page.locator('#replayForces').textContent();
   const seek=async k=>{
     await page.locator('#replaySeek').evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input'));},k);
     await tick(1);
   };
   if(spot==='third'){
     await key.down('ArrowDown');const r=await tick(525);await key.up('ArrowDown');
     assert(!r.end&&r.foil&&r.wing);
     if(work){
       const [n,residual]=await page.evaluate(()=>{
         const rows=dougTrace.map(s=>s.powerWkg).filter(s=>s?.water);
         let residual=0;
         for(const {water:w} of rows)residual=Math.max(residual,Math.abs(w.point-w.ambient+w.profile+w.induced+w.separated+w.residual+w.freeSurface));
         return [rows.length,residual];
       });
       assert(n>500&&residual<1e-8&&r.powerWkg.water.profile>0&&Number.isFinite(r.powerWkg.air.wingWorldTranslationWkg));
       console.log({n,residual});
     }else assert(!r.footLoad&&!r.powerWkg);
     await key.press('j');await tick(1);await seek(432);
     await tap('replayData');await tick(1);
     assert.match(await display(),/Est. front .* rear .*lbf/);
     const load=await display();
     await shot(page,'feet-'+touch);
     await tap('replayData');await tick(1);const budget=await display();
     assert.match(budget,/Foil loss [\d.]+ · wing [+-]?[\d.]+ W\/kg/);
     assert(!budget.includes('NaN'));
     await shot(page,'power-'+touch);
     await seek(298);await seek(432);assert.equal(await display(),budget);
     if(work){
       const matched=await page.evaluate(()=>window.dougTrace[431]);
       assert(load.includes('front '+Math.round(matched.footLoad.front/4.4482216152605)+' ·'));
       assert(budget.includes(matched.powerWkg.air.wingWorldTranslationWkg.toFixed(1)));
     }
     const fits=await page.evaluate(()=>[...document.querySelectorAll('#review button:not([hidden])')].every(e=>{
       const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&e.scrollWidth<=e.clientWidth+2;
     }));assert(fits);
     await tap('replayBack');await tick(1);
     if(await page.isVisible('#sheet'))await tap('continue');
     await key.down('Space');await tick(64);await key.up('Space');const last=await tick(405);
     assert.equal(last.end,'bail');
     assert((await page.evaluate(()=>dougFallTrace.length))>0);
     results.push({load,budget,position:[last.x,last.y,last.z]});
   }else{
     const first=await tick(630);assert(first.rope);
     await key.press('Space');const after=await tick(92);assert(!after.rope);
     await shot(page,'tow');
     await key.press('j');await tick(1);
     for(const k of [705,410,631,520])await seek(k);
     await tap('replayData');await tick(1);assert.match(await display(),/Est\./);
     await tap('replayBack');await tick(1);
     assert.equal(await page.evaluate(()=>dougTrace.at(-1).t),after.t);
   }
   await page.evaluate(()=>layout());
   assert.deepEqual(errors,[]);await page.close();
 }
 console.log(results);assert.deepEqual(results[0],results[1]);
});
