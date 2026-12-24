// Local rendered browser smoke at the real 120 Hz game tick. Only keyboard inputs and the frame clock.
const {site,runBrowser,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const spot of ['nazare','mavericks','wedge','pipeline','teahupoo','swamis','jaws','blacks']){
 const page=await browser.newPage({viewport:{width:960,height:540}}),key=page.keyboard,errors=browserErrors(page);
 const tick=await manualClock(page,{leadMs:250});
 await page.goto(site+'?spot='+spot+'&surfer=Fabriel&trace');
 await waitForTrace(page,50);
 await tick(36);await key.press('Enter');await key.down('ArrowUp');
 const first=await tick(12),tow=['nazare','jaws'].includes(spot);assert.equal(!!first.rope,tow,spot);
 let pop=false,turn=false,release=0,record=0,r;
 const save=n=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/play-'+spot+'-'+n+'.jpg',quality:86});
 for(let i=0;i<240;i++){
   r=await tick(12);
   if(!pop&&(tow?r.t>=5.249:!!r.caughtAt)){await key.press('Space');pop=true;release=r.t}
   if(spot!=='nazare'&&!turn&&pop&&r.t>release+1.4){await key.down(['mavericks','swamis','jaws'].includes(spot)?'ArrowRight':'ArrowLeft');turn=r.t}
   if(turn&&r.t>=turn+1){await key.up(['mavericks','swamis','jaws'].includes(spot)?'ArrowRight':'ArrowLeft');turn=Infinity}
   if(record<5&&r.t>=[1,5,7,9,13][record])await save(record++);
   if(r.end||r.t>=18)break;
 }
 const report=await page.evaluate(()=>({ticks:dougTrace.length,finite:dougTrace.every(s=>Number.isFinite(s.vx+s.vy+s.vz+s.y+s.a+s.wave+s.energy)),max:Math.max(...dougTrace.map(s=>Math.hypot(s.vx,s.vz)/.44704)),stood:dougTrace.some(s=>s.stand===1),split:dougTrace.at(-1).completedAt}));
 console.log(spot,JSON.stringify({...report,launch:release,end:r.end,errors}));assert(report.finite&&pop&&report.stood);assert.deepEqual(errors,[]);
 await page.close()
}
});
