// PW=/path/to/playwright-core PORT=8538 node checks/menu.cjs
const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const {PORT=8538,CAPTURES}=process.env;

async function check(browser,width,height,touch){
  const page=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch});
  const errors=[],key=page.keyboard;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  const activate=sel=>touch?page.locator(sel).tap():page.locator(sel).click();
  const focus=()=>page.evaluate(()=>document.activeElement.id);
  // A page load can finish before asynchronous Wasm startup on reload.
  // Poll by timer because this test deliberately owns requestAnimationFrame.
  const ready=()=>page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:20});
  const frame=()=>page.evaluate(()=>advance());
  await page.addInitScript(()=>{
    let pending=[],now;
    window.requestAnimationFrame=f=>pending.push(f);
    window.advance=()=>{
      now??=performance.now();
      const next=pending;pending=[];now+=100.001;
      for(const f of next)f(now);
      return dougTrace.at(-1);
    };
  });
  await page.goto((process.argv[2]||'http://127.0.0.1:'+PORT+'/')+'?trace');
  await ready();
  if(touch&&height>width){
    await frame();
    assert(await page.locator('#turnDevice').isVisible());
    await page.setViewportSize({width:height,height:width});
    await page.waitForFunction(()=>!document.getElementById('turnDevice').open,null,{polling:20});
  }
  async function screen(mode,surfer,spot){
    const row=await frame();
    assert.equal(await page.getAttribute('body','data-mode'),mode);
    assert.equal(await page.locator('dialog[open]').count(),0);
    const ids=mode==='ready'?['surferName','breakName']:['rideSurfer','rideBreak'];
    for(const [i,id] of ids.entries())
      assert.equal(await page.textContent('#'+id),[surfer,spot][i]);
    if(mode==='play'){
      assert.equal(row.stage,'paddle');
      assert(row.heave&&!row.wantStand&&!row.power);
      assert.equal(row.hand,spot==='Mavericks'?-1:1);
      return;
    }
    assert.equal(await page.locator('.launch button[aria-controls="breaks"]').count(),1);
    assert.equal(await page.locator('.launch button').count(),2);
    const clipped=await page.evaluate(()=>['start','openSetup'].filter(id=>{
      const b=document.getElementById(id),r=b.getBoundingClientRect();
      const keys=document.querySelector('.controls').getBoundingClientRect();
      return (r.left<keys.right&&r.bottom>keys.top&&r.top<keys.bottom)||b.scrollWidth>b.clientWidth||r.left<0||r.top<0||r.bottom>innerHeight||r.right>innerWidth||
        !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }));
    assert.deepEqual(clipped,[],'Title buttons must be on screen and reachable');
  }
  const home=async()=>{await activate('#pause');await activate('#home')};
  await screen('ready','Uncle Doug','Black’s Beach');
  assert.equal((await page.textContent('#start')).trim(),'Play');
  if(CAPTURES)await page.screenshot({path:CAPTURES+'/menu-'+width+'.jpg',quality:93});
  if(!touch){
    await key.press('Enter');
    await screen('play','Uncle Doug','Black’s Beach');
    await home();
  }
  await activate('#start');
  await screen('play','Uncle Doug','Black’s Beach');
  // Check end framing with a real bail after mobile rotation.
  await key.down('Space');
  for(let i=0;i<5;i++)await frame();
  await key.up('Space');
  assert.equal(await page.getAttribute('body','data-mode'),'fall');
  await page.evaluate(()=>{
    for(let i=0;i<160&&document.body.dataset.mode==='fall';i++)advance();
  });
  assert.equal(await page.getAttribute('body','data-mode'),'end');
  assert.equal(await page.textContent('#heading'),'Bailed out');
  assert(!(await page.locator('.controls').isVisible()));
  assert(!(await page.locator('.ridePanel').isVisible()));
  assert(await page.evaluate(()=>{
    const sheet=document.getElementById('sheet'),r=sheet.getBoundingClientRect();
    const backdrop=getComputedStyle(sheet,'::backdrop');
    return (innerWidth>innerHeight?r.right<=innerWidth*.5:r.top>=innerHeight*.44)
      &&sheet.scrollWidth<=sheet.clientWidth+1&&backdrop.backdropFilter==='none'
      &&backdrop.backgroundColor==='rgba(0, 0, 0, 0)';
  }),'The result must leave the other half clear for the rider');
  if(CAPTURES)await page.screenshot({path:CAPTURES+'/end-'+width+'.jpg',quality:93});
  await activate('#continue');await screen('play','Uncle Doug','Black’s Beach');
  await home();
  await activate('#openSetup');
  assert.equal(await page.locator('#breaks [role=tab]').count(),0);
  await activate('[data-mode-choice=open]');await activate('[data-menu=location]');await activate('[data-site=third]');
  assert.equal(await page.getAttribute('#breaks','data-page'),'setup');
  await activate('[data-menu=feedback]');
  await activate('[data-feedback=work]');await activate('#setupBack');
  await activate('[data-menu=weather]');
  assert.equal(await page.locator('[data-preset]:visible').count(),6);
  await activate('[data-preset="2"]');
  assert.equal(await page.inputValue('#weather-wind'),'30');
  await page.focus('#weather-wind');await key.press('ArrowRight');
  assert.equal(await page.locator('[data-preset][aria-pressed=true]').count(),0);
  assert.equal(await page.textContent('#breakTitle'),'Custom weather');
  await activate('#setupBack');
  await activate('[data-mode-choice=open]');await activate('[data-menu=location]');await activate('[data-site=crissy]');
  assert.equal(await page.getAttribute('#breaks','data-page'),'setup');
  await activate('[data-menu=weather]');
  assert.equal(await page.locator('[data-preset]:visible').count(),7);
  await activate('[data-preset="6"]');
  assert.equal(await page.inputValue('#weather-period'),'4');
  await activate('#setupBack');
  await activate('#cancelBreak');
  assert.equal(await page.evaluate(()=>localStorage.getItem('doug.feedback')),null);
  await activate('#openSetup');await activate('[data-menu=surfer]');await activate('.rider:first-child');
  if(touch)await activate('#confirmBreak');else await key.press('Enter');
  await screen('ready','Ryan','Black’s Beach');
  if(!touch)assert.equal(await focus(),'start');
  await activate('#openSetup');await activate('[data-menu=location]');await activate('[data-site="mavericks"]');await activate('#confirmBreak');
  await screen('ready','Ryan','Mavericks');
  await activate('#openSetup');await activate('[data-menu=surfer]');
  assert.equal(await page.locator('.rider:visible').count(),8);
  await activate('.rider:last-child');
  assert.equal(await page.getAttribute('#breaks','data-page'),'setup');
  if(touch)await activate('#cancelBreak');else await key.press('Escape');
  await activate('#openSetup');await activate('[data-menu=location]');
  assert.equal(await page.locator('.breakCard:visible').count(),8);
  await activate('[data-site="pipeline"]');
  assert.equal(await page.getAttribute('#breaks','data-page'),'setup');
  await activate('#cancelBreak');
  await screen('ready','Ryan','Mavericks');
  await activate('#start');
  await screen('play','Ryan','Mavericks');
  await home();
  await screen('ready','Ryan','Mavericks');
  await page.reload();await ready();
  await screen('ready','Ryan','Mavericks');
  if(!touch){
    await key.press('s');await key.press('ArrowRight');await key.press('NumpadEnter');
    await screen('ready','Old Fat Laird','Mavericks');
    await key.press('Enter');
    await screen('play','Old Fat Laird','Mavericks');
    await key.down('ArrowUp');
    let row=await frame();
    for(let i=0;i<95&&row.stage==='paddle'&&!row.end;i++)row=await frame();
    assert(row.caughtAt&&!row.wantStand&&row.stage==='prone');
    await key.press('Space');row=await frame();
    assert(row.wantStand&&row.stage==='drop');
    await key.up('ArrowUp');
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(width+'x'+height,'direct play, selections, cancel and home passed');
}
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
  try{
    await check(browser,1152,720,false);
    await check(browser,800,600,true);
    await check(browser,320,568,true);
    await check(browser,568,320,true);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
