// Same wingfoil launch, keyboard and touch. The alternate surface
// intersection is local to an open-water board, never a launch assist.
const {site,runBrowser,ridePage,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const touch of [false,true]){
  const digests=[];
  for(const flag of [false,true]){
   const page=await ridePage(browser,touch,touch?{width:740,height:340}:{width:1032,height:620});
   const err=browserErrors(page),tick=await manualClock(page,{maxTicks:20,leadMs:280});
   await page.addInitScript(()=>localStorage.setItem('doug.setup.third',JSON.stringify({
    gear:'wing',launch:'sail',weather:{wind:30,waves:2.5,current:-2,period:5,angle:12}
   })));
   await page.goto(site+'?trace&spot=third&surfer=Uncle%20Doug'+(flag?'&clearSpan':''));
   await waitForTrace(page,40,20000);await tick(48);
   const tap=()=>touch?page.tap('#stance'):page.keyboard.press('Space');
   if(touch)await page.tap('#start');else await page.keyboard.press('Enter');
   await tick(24);
   const dev=await page.context().newCDPSession(page);
   const action=async down=>{
    if(!touch)return page.keyboard[down?'down':'up']('ArrowDown');
    const b=await page.locator('#stick').boundingBox();
    const point={id:1,x:b.x+b.width*.5,y:b.y+b.height*.87};
    return dev.send('Input.dispatchTouchEvent',{type:down?'touchStart':'touchEnd',touchPoints:down?[point]:[]});
   };
   await action(true);const p=await tick(680);
   assert.equal(!!p.clearSpan,flag);assert(!p.end&&p.wing&&p.stand>.95);
   if(flag&&process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/clear-'+touch+'.jpg'});
   await action(false);await tap();const coast=await tick(100);
   assert(coast.flagged);
   await action(true);const re=await tick(163);await action(false);
   assert(!re.end&&!re.flagged&&re.handPull>.8);
   await tick(950);
   const depths=await page.evaluate(()=>dougTrace.filter(r=>r.t>0).map(r=>r.foilDepth));
   assert(depths.every(Number.isFinite));
   digests.push(depths);
   console.log({touch,flag,lowest:Math.min(...depths),speed:re.foilForward,pull:re.handPull});
   assert.deepEqual(err,[]);
   await page.close();
  }
  assert.equal(digests[0].length,digests[1].length);
  assert(digests[0].some((x,i)=>Math.abs(x-digests[1][i])>1e-6));
 }
});
