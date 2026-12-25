// Use the ordinary controls to see the wave pass, then re-engage the
// remnant. Evidence for the HUD only, not a prescribed catch time.
const {site,runBrowser,ridePage,initialSetup,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const touch of [false,true]){
  const page=await ridePage(browser,touch);
  try{
   const tick=await manualClock(page,{maxTicks:24,leadMs:240});
   const errors=browserErrors(page);
   await initialSetup(page,{spot:'swamis',gear:'surf',launch:'paddle',disableFullscreen:true});
   await page.goto(site+'?trace&spot=swamis&surfer=Fabriel');
   await waitForTrace(page,48,20000);
   await tick(48);
   if(touch)await page.tap('#start');else await page.keyboard.press('Enter');
   const ui=()=>page.evaluate(()=>{
    const e=id=>document.getElementById(id);
    return {label:e('phase').textContent,hidden:e('catchBar').hidden,
      progress:parseFloat(e('catchFill').style.width),gauge:e('contactReading').textContent};
   });
   const before=await tick(600);
   const waiting=await ui();
   assert(!waiting.hidden&&waiting.progress>0&&waiting.progress<=100);
   const c=touch?await page.context().newCDPSession(page):null;
   if(touch){
    const b=await page.locator('#stick').boundingBox();
    await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x:b.x+.5*b.width,y:b.y+.14*b.height}]});
   }else await page.keyboard.down('ArrowUp');
   const late=await tick(600),passed=await ui();
   const after=await tick(1680),remnant=await ui();
   console.log({touch,waiting,passed,remnant,effort:after.effort,interval:[before.t,late.t,after.t]});
   assert(late.outside&&passed.hidden&&!passed.gauge.includes('Downhill'));
   assert(after.effort>.9&&after.stage==='paddle'&&!after.outside);
   assert(!remnant.hidden&&remnant.progress>0&&remnant.progress<80);
   if(touch)await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   else await page.keyboard.up('ArrowUp');
   assert.deepEqual(errors,[]);
  }finally{await page.close();}
 }
});
