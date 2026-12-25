// Keep one hand through a flagged gybe. Measure deviation from the
// current air vector after a steady carry and verify the re-grip.
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors,initialSetup}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const touch of [false,true]){
   const page=await ridePage(browser,touch),errors=browserErrors(page);
   const tick=await manualClock(page,{maxTicks:24,leadMs:240});
   const shot=async label=>{
     if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/vane-'+label+'-'+touch+'.jpg',quality:88});
   };
   await initialSetup(page,{disableFullscreen:true});
   await page.goto(site+'?trace&spot=third&surfer=Fabriel');
   await waitForTrace(page,40,20000);await tick(48);
   const key=page.keyboard,flag=()=>touch?page.tap('#stance'):key.press('Space');
   if(touch)await page.tap('#start');else await key.press('Enter');
   const entry=await tick(960);
   await flag();
   const hold=await tick(120);
   await shot('hold');
   assert(hold.flagged&&hold.flagFraction>.99);
   const c=await page.context().newCDPSession(page);
   if(touch){
     const b=await page.locator('#stick').boundingBox();
     await c.send('Input.dispatchTouchEvent',{type:'touchStart',
       touchPoints:[{id:1,x:b.x+b.width*.91,y:b.y+b.height*.5}]});
   }else await key.down('ArrowRight');
   await tick(190);await shot('mid');
   await tick(170);
   if(touch)await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   else await key.up('ArrowRight');
   const out=await tick(155);await shot('out');
   const data=await page.evaluate(()=>{
     const series=dougTrace.filter(r=>r.flagFraction>.99);
     const a=series[0],x=a.air;
     return {count:series.length,flipped:series.some(r=>r.wingSide!==a.wingSide),
       fixed:series.every(r=>r.flagHand===a.flagHand&&Number.isFinite(r.flagHeading+r.flagElevation)),
       angle:Math.acos(Math.min(1,(Math.cos(a.flagElevation)*(Math.cos(a.flagHeading)*x[0]+Math.sin(a.flagHeading)*x[2])+Math.sin(a.flagElevation)*x[1])/Math.hypot(...x)))};
   });
   await flag();const back=await tick(125);
   console.log({touch,...data,from:entry.wingSide,to:out.wingSide,end:back.end});
   assert(data.flipped&&data.count>390&&data.fixed&&data.angle<.08);
   assert(hold.flagHand===Math.sign(entry.wingTravel*entry.hand)&&back.flagHand===0&&out.flagged&&!back.flagged&&back.flagFraction<.01&&!back.end);
   assert.deepEqual(errors,[]);await page.close();
 }
});
