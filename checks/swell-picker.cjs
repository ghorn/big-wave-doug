const assert=require('node:assert/strict');
const {mkdirSync}=require('node:fs');
const {site,runBrowser,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');

const origin=new URL(site).origin;
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname),'use a local test server');
const mav='mavericks';
const key='doug.setup.'+mav;
const standard='doug.heave.best.mavericks.160';
const varied=standard+'.surf_paddle_swell-varied';
const captures=process.env.CAPTURES;
if(captures)mkdirSync(captures,{recursive:true});
const shot=(p,name)=>captures?p.screenshot({path:captures+'/'+name+'.jpg',quality:88}):null;

async function fixture(browser,{touch=false,viewport={width:1180,height:720},url='',saved=false}={}){
  const context=await browser.newContext({viewport,isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
  const denied=[];
  await context.route('**/*',route=>{
    const address=new URL(route.request().url());
    if(address.origin===origin)return route.continue();
    denied.push(address.origin);
    return route.abort('blockedbyclient');
  });
  const page=await context.newPage(),errors=browserErrors(page);
  await page.addInitScript(({key,saved,standard,varied})=>{
    Object.defineProperty(document,'fullscreenEnabled',{value:false});
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({gear:'surf',launch:'paddle',startOutside:false,varySwell:saved}));
    if(!localStorage.getItem(standard))localStorage.setItem(standard,'223');
    if(!localStorage.getItem(varied))localStorage.setItem(varied,'113');
    window.scoreWrites=[];
    const put=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value){
      if(name.startsWith('doug.heave.'))window.scoreWrites.push(name);
      return put.call(this,name,value);
    };
  },{key,saved,standard,varied});
  const tick=await manualClock(page,{maxTicks:24,leadMs:240});
  const ready=()=>{
    assert.deepEqual(errors,[]);
    assert.deepEqual(denied,[]);
  };
  const hit=async selector=>{
    const el=page.locator(selector);
    if(touch)await el.tap({timeout:7000});
    else await el.click({timeout:7000});
  };
  await page.goto(site+'?trace&spot=mavericks&surfer=Fabriel'+url);
  await waitForTrace(page,40,20000);
  await page.waitForFunction(()=>document.body.dataset.mode==='ready',null,{polling:25});
  await tick(24);
  const currentCrest=()=>page.evaluate(async ()=>{
    const {selectedCrest}=await import('./approach.js');
    const {activeBreak}=await import('./breaks.js');
    return selectedCrest(activeBreak());
  });
  const savedSwell=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).varySwell,key);
  const assertFits=async selector=>{
    const rect=await page.locator(selector).evaluate(node=>{
      const b=node.getBoundingClientRect();
      const panel=node.closest('dialog').getBoundingClientRect();
      return {left:b.left,top:b.top,right:b.right,bottom:b.bottom,width:b.width,height:b.height,
        inside:b.left>=Math.max(0,panel.left)-1&&b.top>=Math.max(0,panel.top)-1&&
          b.right<=Math.min(innerWidth,panel.right)+1&&b.bottom<=Math.min(innerHeight,panel.bottom)+1,
        overflow:node.scrollWidth>node.clientWidth+1,
        centered:node.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))};
    });
    assert(rect.inside&&!rect.overflow,JSON.stringify(rect));
    return rect;
  };
  const start=async ()=>{
    await hit('#start');await tick(24);
    return page.evaluate(()=>dougTrace.at(-1)?.swellId);
  };
  const mode=()=>page.getAttribute('body','data-mode');
  const finish=async ()=>{
    const state=await page.evaluate(()=>{
      for(let frame=0;frame<230&&document.body.dataset.mode!=='end';frame++)step(24);
      return {mode:document.body.dataset.mode,trace:dougTrace.at(-1)};
    });
    assert.equal(state.mode,'end',JSON.stringify(state.trace));
    return state.trace;
  };
  return {page,context,tick,ready,hit,start,mode,finish,currentCrest,savedSwell,assertFits};
}

async function toggleDesktop(browser){
  const f=await fixture(browser);
  const {page,tick,hit,start,finish,currentCrest,savedSwell,assertFits}=f;
  const visible=q=>page.locator(q).isVisible(),checked=q=>page.locator(q).isChecked();
  const code=()=>page.locator('#swellCode').textContent();
  const launch=async (open='#openSetup')=>{await hit(open);await hit('[data-menu=launch]');};
  const quitSetup=async()=>{await hit('#setupBack');await hit('#cancelBreak');};
  assert.equal(await currentCrest(),null);
  await launch();
  assert.equal(await checked('#varySwell'),false);
  assert(await visible('#neighbors'));
  assert(await visible('#startApproach'));
  assert(await visible('#startOutside'));
  assert(!await visible('#waveSets'));
  assert((await assertFits('#swellRow')).centered);
  await page.locator('#varySwell').focus();
  await page.keyboard.press('Enter');
  assert(await checked('#varySwell'));
  await quitSetup();
  assert.equal(await savedSwell(),false,'discarding a draft must not persist it');

  await launch();
  await hit('#swellRow');
  assert(await checked('#varySwell'));
  await shot(page,'launch-desktop');
  await hit('#confirmBreak');
  assert.equal(await savedSwell(),true);
  assert.equal(await f.mode(),'ready');
  assert.equal(await currentCrest(),null,'title must keep the standard swell');
  const first=await start(),report=()=>page.evaluate(()=>dougTrace.at(-1));
  assert(Number.isInteger(first)&&first>=0&&first<=4095);
  assert.equal(await currentCrest(),first);
  await tick(90);
  const before=await report();
  await hit('#pause');
  assert.equal(await code(),' · Swell '+first);
  await assertFits('#swellCode');
  await shot(page,'pause-desktop');
  await hit('#reviewRide');
  await tick(4);
  assert(await visible('#review'));
  await page.locator('#replaySeek').evaluate(el=>{
    el.value=36;
    el.dispatchEvent(new Event('input'));
  });
  await tick(2);
  assert.equal(await currentCrest(),first);
  await hit('#replayBack');
  assert.equal(await code(),' · Swell '+first);
  assert.deepEqual(await report(),before);
  await hit('#reviewRide');
  await page.locator('#replaySeek').evaluate(el=>{
    el.value=36;
    el.dispatchEvent(new Event('input'));
  });
  await tick(2);
  await hit('#replayBranch');
  await tick(24);
  assert.equal((await report()).swellId,first);
  assert.equal(await currentCrest(),first);
  assert.match(await page.locator('#phase').textContent(),/Practice/);
  await finish();
  assert.equal(await code(),' · Swell '+first);
  assert.match(await page.locator('#record').textContent(),/Practice ride/);
  assert.deepEqual(await page.evaluate(()=>scoreWrites),[],'a replay branch cannot write either score family');

  await page.keyboard.press('r');
  await tick(24);
  const second=(await report()).swellId;
  assert(Number.isInteger(second)&&second>=0&&second<4096);
  assert.notEqual(second,first);
  const end=await finish();
  assert.equal(end.swellId,second);
  assert.equal(await code(),' · Swell '+second);
  await assertFits('#swellCode');
  await shot(page,'results-desktop');
  assert.match(await page.locator('#record').textContent(),/113 m/);
  const used=()=>page.evaluate(()=>window.scoreWrites);
  let writes=await used();
  assert(writes.includes(varied));
  assert(!writes.includes(standard));

  await hit('#continue');
  await tick(24);
  assert.notEqual((await report()).swellId,second,'Ride again draws a new swell');
  await hit('#pause');
  await launch('#changeSetup');
  await hit('#swellRow');
  assert.equal(await checked('#varySwell'),false);
  await hit('#confirmBreak');
  await tick(24);
  assert.equal(await f.mode(),'play','a committed in-ride change starts a new ride');
  assert.equal(await savedSwell(),false);
  assert.equal((await report()).swellId,undefined);
  assert.equal(await currentCrest(),null);
  await finish();
  assert(!await visible('#swellCode'));
  assert.match(await page.locator('#record').textContent(),/223 m/);
  writes=await used();
  assert(writes.includes(varied)&&writes.includes(standard));
  assert.deepEqual([...new Set(writes)].sort(),[
    standard,varied,'doug.heave.time.mavericks.160.full',
    'doug.heave.time.mavericks.160.surf_paddle_swell-varied.full',
  ].sort());
  f.ready();
  await f.context.close();
  console.log('Desktop draft, launch, pause, rewind, branch, reset, finish and score families pass.');
}

async function mobile(browser){
  const f=await fixture(browser,{touch:true,viewport:{width:568,height:265},url:'&swellId=0'});
  const {page,hit,tick,start,assertFits,currentCrest}=f;
  assert.equal(await currentCrest(),null);
  await hit('#openSetup');await hit('[data-menu=launch]');
  assert(await page.locator('#varySwell').isDisabled());
  assert(await page.locator('#varySwell').isChecked());
  assert((await assertFits('#swellRow')).centered);
  await shot(page,'launch-landscape');
  await page.setViewportSize({width:393,height:852});
  await page.waitForSelector('#turnDevice[open]');
  // The ordinary mobile rotation guard remains in charge. The picker
  // layout is still measured behind the cue; no modal is bypassed.
  await assertFits('#swellRow');
  await shot(page,'launch-portrait-guard');
  await page.setViewportSize({width:568,height:265});
  await page.waitForSelector('#turnDevice[open]',{state:'detached',timeout:7000});
  assert(await page.locator('#varySwell').isChecked());
  await hit('#setupBack');await hit('#cancelBreak');
  assert.equal(await start(),0);
  assert.equal(await currentCrest(),0);
  await hit('#pause');
  await assertFits('#swellCode');
  await shot(page,'pause-mobile');
  await hit('#restart');await tick(24);
  assert.equal(await currentCrest(),0,'fixed codes deliberately repeat');
  await f.finish();
  assert.equal(await page.locator('#swellCode').textContent(),' · Swell 0');
  await assertFits('#swellCode');
  await shot(page,'results-mobile');
  assert.equal(await f.savedSwell(),false,'link overrides must not persist');
  await page.setViewportSize({width:852,height:393});
  await page.goto(site+'?trace&spot=mavericks');
  await waitForTrace(page,40,20000);await tick(24);
  await hit('#openSetup');await hit('[data-menu=launch]');
  assert(!(await page.locator('#varySwell').isChecked()));
  await hit('[data-launch=tow]');
  assert(!await page.locator('#neighbors').isVisible());
  assert(!await page.locator('#startStations').isVisible());
  await hit('#swellRow');
  assert((await assertFits('#swellRow')).centered);
  await shot(page,'launch-tow-mobile');
  await page.setViewportSize({width:393,height:852});
  await page.waitForSelector('#turnDevice[open]');
  await assertFits('#swellRow');
  await page.setViewportSize({width:852,height:393});
  await page.waitForSelector('#turnDevice[open]',{state:'detached',timeout:7000});
  assert(await page.locator('#varySwell').isChecked());
  await hit('#confirmBreak');
  assert.equal(await f.savedSwell(),true);
  const random=await start();
  assert(Number.isInteger(random)&&random>=0&&random<4096);
  assert.equal(await currentCrest(),random);
  assert(await page.evaluate(()=>dougTrace.at(-1).tow));
  f.ready();
  await f.context.close();
  console.log('Mobile landscape, portrait rotation, compact results, and fixed code zero pass.');
}

async function visitOnly(browser){
  const f=await fixture(browser,{url:'&swellId=4095',saved:true});
  const {page,hit,tick,start,currentCrest}=f;
  assert.equal(await start(),4095);
  const sample=()=>page.evaluate(()=>{const {x,z,a,wave,breaking}=dougTrace.at(-1);return {x,z,a,wave,breaking};});
  const control=await sample();
  await page.keyboard.press('r');await tick(24);
  assert.equal(await currentCrest(),4095);
  assert.deepEqual(await sample(),control,'same code and input reproduce the first 24 ticks');
  await hit('#pause');await hit('#changeSetup');await hit('[data-menu=location]');
  await hit('[data-site=wedge]');await hit('#confirmBreak');await tick(24);
  assert.equal(await currentCrest(),null);
  await hit('#pause');await hit('#changeSetup');await hit('[data-menu=launch]');
  assert(!await page.locator('#varySwell').isVisible());
  assert(await page.locator('#neighbors').isVisible());
  await hit('#setupBack');await hit('#cancelBreak');
  await page.goto(site+'?trace&spot=mavericks&swellId=4096');
  await waitForTrace(page,40,20000);await tick(24);
  await hit('#openSetup');await hit('[data-menu=launch]');
  assert(await page.locator('#varySwell').isChecked(),'valid preference survives location and reload');
  assert(!(await page.locator('#varySwell').isDisabled()),'invalid query leaves the saved option active');
  assert.equal(await currentCrest(),null);
  f.ready();
  await f.context.close();
  console.log('Fixed high code, deterministic trajectory, site isolation and invalid link pass.');
}

runBrowser(async browser=>{
  await toggleDesktop(browser);
  await mobile(browser);
  await visitOnly(browser);
});
