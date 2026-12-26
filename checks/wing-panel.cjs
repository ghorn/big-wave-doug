// On laptop-size windows reserve the center of the view while sailing.
// Measure the text bounds too, since a long depth can spill out of its grid cell.
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors,initialSetup}=require('./browser.cjs');
const assert=require('node:assert/strict');
const sizes=[[1056,628],[860,560],[900,504],[1150,760],[770,592],[855,450],[976,578],[670,504],[806,768],[1240,735]];
runBrowser(async browser=>{
  const page=await ridePage(browser,false,{width:1056,height:628}),errors=browserErrors(page);
  const tick=await manualClock(page,{maxTicks:20,leadMs:240});
  await initialSetup(page,{disableFullscreen:true});
  await page.goto(site+'?trace&spot=third&surfer=Old%20Fat%20Laird');
  await waitForTrace(page,40,24000);await tick(48);
  const k=page.keyboard;await k.press('Enter');
  for(const state of ['start','on foil','flag']){
    if(state==='on foil'){await k.down('ArrowDown');await tick(580);await k.up('ArrowDown')}
    if(state==='flag'){await k.press('Space');await tick(90)}
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>layout());await tick(2);
      const issue=await page.evaluate(()=>{
        const el=id=>document.querySelector(id),rect=id=>el(id).getBoundingClientRect();
        const panel=rect('.ridePanel'),bad=[];
        if(panel.bottom>innerHeight*.42&&panel.right>innerWidth*.4)bad.push('center');
        const feedback=rect('#wingFeedback');
        if(feedback.bottom>innerHeight*.42&&feedback.right>innerWidth*.4)bad.push('feedback center');
        const items=['#rideSetup','#waterGauge','#phase','#foilDepth','.windDial','.windReading','#lieDown','#powerGauge','#wingFeedback','nav','#gps'];
        for(const [i,id] of items.entries()){
          const a=rect(id);
          if(!a.width)continue;
          if(a.left<0||a.right>innerWidth||a.bottom>innerHeight)bad.push(id+' clipped');
          if(i<8&&a.right>panel.right+1)bad.push(id+' spills');
          if(el(id).scrollWidth>el(id).clientWidth+1)bad.push(id+' overflows');
          for(const b of items.slice(i+1)){
            const r=rect(b);
            if(Math.min(a.right,r.right)-Math.max(a.left,r.left)>1&&
               Math.min(a.bottom,r.bottom)-Math.max(a.top,r.top)>1)bad.push(id+' covers '+b);
          }
          if(el(id).tagName==='BUTTON'&&!document.elementFromPoint(a.left+a.width/2,a.top+a.height/2)?.closest(id))bad.push(id+' unreachable');
        }
        return bad;
      });
      if(issue.length)errors.push([state,width,height,...issue]);
    }
  }
  console.log('desktop sail panel',sizes.length,'sizes x 3 states',errors);
  assert.deepEqual(errors,[]);await page.close();
});
