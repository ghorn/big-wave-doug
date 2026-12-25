// Check actual values from the fixed-step logger against the published meter.
// No writes to rider state. Set PW to an existing playwright-core folder.
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function run(browser,spot,rider,gear,launch,touch){
  const page=await ridePage(browser,touch);
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await initialSetup(page,{spot,gear,launch,disableFullscreen:true});
  const tick=await manualClock(page);
  await page.goto(site+'?trace&spot='+spot+'&surfer='+encodeURIComponent(rider));
  await waitForTrace(page,30);
  await tick(12);
  if(touch)await page.tap('#start');else await page.keyboard.press('Enter');
  if(launch==='paddle')await page.keyboard.down('ArrowUp');
  const sizes=touch?[[844,390],[568,265],[667,375],[812,375]]:[[1180,720],[768,540]];
  let reads=0;
  for(const [w,h] of sizes){
    await page.setViewportSize({width:w,height:h});
    await page.evaluate(()=>layout());
    const s=await tick(reads?20:gear==='wing'?530:140);
    assert(!s.end);
    const result=await page.evaluate(()=>{
      const el=id=>document.getElementById(id);
      const pos=id=>el(id).getBoundingClientRect();
      const labels=['waterGauge','foilEstimate','planeEstimate','speedTarget','phase'];
      const overlap=[];
      for(const id of labels){
        const r=pos(id);
        if(!r.width)continue;
        if(r.right>innerWidth||r.bottom>innerHeight)overlap.push('off-screen '+id);
        if(id==='waterGauge'&&el(id).scrollWidth>r.width+1)overlap.push('clipped '+id);
      }
      for(const id of ['phase','speedTarget']){
        const a=pos(id);
        for(const b of ['stick','stance','trimPanel','stats','bearing']){
          const r=document.querySelector(b==='stats'?'.stats':'#'+b).getBoundingClientRect();
          if(Math.min(a.right,r.right)-Math.max(a.left,r.left)>1&&
             Math.min(a.bottom,r.bottom)-Math.max(a.top,r.top)>1)overlap.push(id+' '+b);
        }
      }
      const marker=id=>el(id).hidden?null:parseFloat(el(id).style.left);
      return {overlap,unit:el('speedUnit').textContent,water:+el('waterSpeed').textContent,
        plane:+el('planeSpeed').textContent,pm:marker('planeMark'),fm:marker('foilMark'),
        fill:new DOMMatrix(el('waterFill').style.transform).a*100,
        depth:pos('foilDepth').width?+el('depthValue').textContent:null,
        stall:el('foilEstimate').hidden?null:+el('foilStall').textContent,
        target:el('speedTarget').innerText,lip:!!document.querySelector('.face')};
    });
    const unit=s.foil?3600/1852:2.23694,speed=s.foil?s.foilForward:s.wet;
    if(!reads)console.log(spot,rider,gear||'fixed',touch?'touch':'desktop',result);
    assert(!result.lip&&!/Water/.test(result.target));
    assert.equal(result.unit,s.foil?'kt':'mph');
    assert(Math.abs(result.water-speed*unit)<=.051);
    assert(Math.abs(result.plane-s.minimum*unit)<=.051);
    assert(Math.abs(result.fill/result.pm-speed/s.minimum)<.005);
    if(s.foil){
      assert.equal(result.depth,Math.abs(Math.round(s.foilDepth*100)));
      assert(Math.abs(result.stall-s.foilStall*unit)<=.051);
      assert(Math.abs(result.fill/result.fm-speed/s.foilStall)<.005);
    }else assert(result.fm===null&&result.stall===null&&result.depth===null);
    if(result.overlap.length)errors.push({w,h,issue:result.overlap});
    if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/gauge-'+spot+'-'+rider+'-'+w+'.jpg',quality:96});
    reads++;
  }
  await page.close();
  return errors.map(e=>({spot,rider,...e}));
}
runBrowser(async browser=>{
    const issues=[];
    for(const touch of [false,true])for(const rig of [
      ['crissy','Old Fat Laird','wing','sail'],['wedge','Fabriel','surf','paddle'],
      ['pipeline','Elsa','foil','paddle'],['jaws','Florida Ryan','foil','tow'],['blacks','Brent']
    ])issues.push(...await run(browser,...rig.slice(0,2),rig[2],rig[3],touch));
    assert.deepEqual(issues,[]);
});
