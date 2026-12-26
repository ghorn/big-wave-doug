// Exercise both camera buttons and the rig-specific camera cycle in a live ride.
const {site,runBrowser,ridePage,initialSetup,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function run(browser,spot,rider,touch,gear='wing'){
  const page=await ridePage(browser,touch);
  page.setDefaultTimeout(9000);
  const errors=browserErrors(page);
  await initialSetup(page,{spot,gear,launch:gear==='wing'?'sail':spot==='third'?'tow':'paddle'});
  const tick=await manualClock(page);
  await page.goto(site+'?trace&spot='+spot+'&surfer='+encodeURIComponent(rider));
  await waitForTrace(page,30);
  const shot=tag=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/camera-'+spot+'-'+tag+'.jpg',quality:90});
  const cycle=async expected=>{
    if(touch)await page.tap('#camera');else await page.keyboard.press('c');
    await tick(4);
    assert.equal(await page.textContent('#status'),expected);
    assert.equal(await page.getAttribute('body','data-mode'),'play');
    await shot(expected);
  };
  await tick(24);
  if(touch)await page.tap('#start');else await page.click('#start');
  const row=await tick(spot==='crissy'||spot==='hookipa'?800:60);
  assert.equal(row.wing,gear==='wing');
  assert.equal(row.foil,gear!=='surf');
  await shot('first');
  // Foils default to chase, other boards to wide. The next view
  // distinguishes the two starting positions in the same cycle.
  if(!row.foil)await cycle('Chase view');
  await cycle('View from the shoulder');
  if(row.wing){
    await cycle('Reverse chase');
    await tick(190);
    await shot('reverse-later');
  }else if(!row.open){
    await cycle('Waterline');
    await cycle('Aerial');
  }
  if(row.open){
    await cycle('Swell view');await tick(84);await shot('swell-later');
  }
  // A restart must retain the last selection, including the last
  // slot, whose meaning differs between a wing and a surfboard.
  await page.keyboard.press('r');
  await tick(24);
  await cycle('Wide view');
  if(row.foil)await cycle('Chase view');
  if(spot==='blacks'){
    // Change equipment via the actual setup menu. The title's camera
    // cycle should leave all three in-ride choices intact.
    const change=async rig=>{
      await page.click('#rideSetup');
      await page.click('[data-menu="gear"]');
      await page.click('[data-gear="'+rig+'"]');
      assert(await page.isVisible('#breaks[data-page=setup] #setupHome'));
      assert.equal(await page.innerText('#rideName'),'Launch');
      assert(!await page.isVisible('#cancelBreak'));
      await page.click('#confirmBreak');
      const launched=await tick(12);
      assert.equal(await page.getAttribute('body','data-mode'),'play');
      assert.equal(launched.foil,rig!=='surf');
      assert.equal(launched.wing,rig==='wing');
      // The setup change launches directly. Visit the title explicitly
      // to keep testing that the preview leaves all three cameras alone.
      await page.click('#pause');
      await page.click('#home');
      await tick(12);
      assert.equal(await page.getAttribute('body','data-mode'),'ready');
      await page.click('#camera');
      await page.click('#start');
      const result=await tick(16);
      assert.equal(result.foil,rig!=='surf');
      assert.equal(result.wing,rig==='wing');
    };
    await cycle('View from the shoulder');
    await cycle('Reverse chase');
    await change('surf');await cycle('Chase view');await cycle('View from the shoulder');
    await change('foil');await cycle('View from the shoulder');await cycle('Waterline');await cycle('Aerial');
    await change('surf');await cycle('Waterline');
    await change('wing');await cycle('Wide view');
    await change('foil');await cycle('Wide view');
    console.log('Separate camera memory across rig changes and title previews passed');
  }
  // A label alone wouldn't catch a camera still tracking from behind.
  if(spot==='crissy')await page.evaluate(async()=>{
    const {ridingCamera}=await import('./camera.js');
    const {PerspectiveCamera,Vector3}=await import('./vendor/three.module.min.js');
    const camera=new PerspectiveCamera(60,16/9);
    const follow=ridingCamera(camera);
    const weather={wind:0,waves:0,current:0,angle:0,period:6};
    for(const wingSide of [-1,1])for(let i=0;i<8;i++){
      const turn=i*Math.PI/4,dir=new Vector3(Math.cos(turn),0,-Math.sin(turn));
      const s={open:true,wing:true,elapsed:0,position:new Vector3(),turn,wingSide,weather};
      follow(s,1,1/60,s.position);
      const chase=camera.position.clone();
      follow(s,3,1/60,s.position);
      const eye=camera.position;
      if(!(chase.dot(dir)<-5&&eye.dot(dir)>5&&eye.y>.3&&eye.y<.8&&
           camera.getWorldDirection(new Vector3()).dot(dir)<-.93))
        throw Error('incorrect lens geometry on turn '+turn+' tack '+wingSide);
    }
  });
  assert.deepEqual(errors,[]);
  console.log(spot,rider,touch?'touch':'desktop',row.open?(row.wing?5:4):row.wing?4:5,'views ok');
  await page.close();
}
runBrowser(async browser=>{
    await run(browser,'crissy','Fabriel',false);
    await run(browser,'hookipa','Elsa',true);
    await run(browser,'third','Fabriel',false,'foil');
    await run(browser,'blacks','Uncle Doug',false,'wing');
    await run(browser,'jaws','Fabriel',false,'foil');
    await run(browser,'wedge','Florida Ryan',false,'surf');
});
