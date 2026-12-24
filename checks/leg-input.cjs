// Exercise real key/touch edges, including taps entirely between frames.
// No direct changes to the game state or physics.
const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:8538/';
async function run(browser,touch,wing){
  const page=await browser.newPage({isMobile:touch,hasTouch:touch,
    viewport:touch?{width:844,height:390}:{width:1180,height:750}});
  const errors=[],key=page.keyboard;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(wing=>{
    if(!wing)localStorage.setItem('doug.setup.jaws',JSON.stringify({gear:'foil',launch:'tow'}));
    let q=[],clock;
    window.requestAnimationFrame=f=>q.push(f);
    window.playTicks=n=>{
      clock??=performance.now()+200;
      while(n>0){
        const step=Math.min(16,n);n-=step;clock+=1000*step/120+.00001;
        const calls=q;q=[];for(const f of calls)f(clock);
      }
      return dougTrace.at(-1);
    };
  },wing);
  const spot=wing?'crissy':'jaws';
  await page.goto(new URL('?spot='+spot+'&surfer=Fabriel&trace',site).href);
  await page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:50});
  const tick=n=>page.evaluate(t=>playTicks(t),n);
  await tick(24);
  if(!touch&&wing)await page.evaluate(async()=>{await import('./checks/leg-pose.mjs')});
  if(touch)await page.tap('#start');else await key.press('Enter');
  const start=await tick(wing?420:180);
  assert(start.foil&&start.wing===wing&&start.stand===1&&!start.flagged);
  const dev=await page.context().newCDPSession(page);
  const box=await page.locator('#stick').boundingBox();
  const move=(y,type='touchStart')=>dev.send('Input.dispatchTouchEvent',{
    type,touchPoints:y==null?[]:[{id:1,x:box.x+box.width*.5,y:box.y+box.height*(1+y)/2}]});
  const lift=()=>move(null,'touchEnd');
  const tap=async code=>{
    if(!touch)return key.press(code);
    await move(code==='ArrowDown'?.88:-.96);await lift();
  };
  if(wing){
    if(touch)await move(-.96);else await key.down('ArrowUp');
    const first=await tick(2);
    assert(first.flagged&&!first.power);
    if(touch){
      await move(-.64,'touchMove');await move(-.96,'touchMove');
    }else await key.down('ArrowUp'); // OS repeat
    await tick(48);
    assert(await page.evaluate(()=>dougTrace.slice(-50).every(t=>t.flagged&&!t.power)));
    if(touch)await lift();else await key.up('ArrowUp');
    assert.equal(await page.getAttribute('#flag','aria-keyshortcuts'),null);
  }else{
    await key.press('Space');
    assert(!(await tick(2)).rope);
  }
  assert.equal(await page.innerText('#action'),'Pump');
  const begin=await page.evaluate(()=>dougTrace.length);
  for(const code of ['ArrowUp','w','ArrowUp']){
    await tap(code);
    const edge=await tick(1),clear=await tick(36);
    assert(edge.power&&!edge.back&&!clear.power&&!clear.end);
    if(wing){
      assert(edge.flagged&&clear.flagged&&!clear.pumpPower);
    }else{
      await tap('ArrowDown');
      const rear=await tick(1);
      assert(rear.back&&!rear.power&&!(await tick(3)).back);
    }
  }
  const leg=await page.evaluate(start=>dougTrace.slice(start).map(t=>t.legExtension),begin);
  const range=Math.max(...leg)-Math.min(...leg);
  assert(range>0,'no leg response to forward');
  console.log('Leg travel during quick taps (cm)',range*100);
  if(wing){
    await tap('ArrowDown');
    assert(!(await tick(1)).flagged);
    assert((await tick(70)).handPull>.2);
  }
  await key.press('h');
  const help=await page.innerText('#guide');
  assert.match(help,wing?/pump(s)? legs/i:/leg pump/i);
  if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/pump-'+spot+'-'+(touch?'touch':'desktop')+'.jpg',quality:94});
  await page.close();
  assert.deepEqual(errors,[]);
  console.log(spot,touch?'touch':'keyboard',wing?'flag edge, leg pumps, Down regrip':'forward and rear weight taps','passed');
}
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
  try{for(const wing of [true,false])for(const touch of [false,true])await run(browser,touch,wing)}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
