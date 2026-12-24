// Exercise both camera buttons and the rig-specific camera cycle in a live ride.
const {site,runBrowser,ridePage,initialSetup,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function run(browser,spot,rider,touch,gear){
  const page=await ridePage(browser,touch);
  page.setDefaultTimeout(9000);
  const errors=browserErrors(page);
  await initialSetup(page,{spot,gear,launch:gear==='wing'?'sail':'paddle'});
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
  assert.equal(row.wing,gear!=='surf');
  await shot('first');
  await cycle('Chase view');
  await cycle('View from the shoulder');
  if(row.wing){
    await cycle('Reverse chase');
    await tick(190);
    await shot('reverse-later');
  }else{
    await cycle('Waterline');
    await cycle('Aerial');
  }
  await cycle('Wide view');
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
  console.log(spot,rider,touch?'touch':'desktop',row.wing?4:5,'views ok');
  await page.close();
}
runBrowser(async browser=>{
    await run(browser,'crissy','Fabriel',false);
    await run(browser,'hookipa','Elsa',true);
    await run(browser,'blacks','Uncle Doug',false,'wing');
    await run(browser,'wedge','Ryan',false,'surf');
});
