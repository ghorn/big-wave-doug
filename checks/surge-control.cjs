const assert=require('node:assert/strict');
const {mkdirSync}=require('node:fs');
const {site,runBrowser,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');

const origin=new URL(site).origin;
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const captures=process.env.CAPTURES;
if(captures)mkdirSync(captures,{recursive:true});

async function fixture(browser,{spot='mavericks',saved=false,query='',viewport={width:1180,height:720},touch=false}={}){
  const context=await browser.newContext({viewport,isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
  const blocked=[];
  await context.route('**/*',route=>{
    if(new URL(route.request().url()).origin===origin)return route.continue();
    blocked.push(route.request().url());
    return route.abort();
  });
  const page=await context.newPage(),errors=browserErrors(page),requests=[];
  page.on('request',request=>{
    const name=new URL(request.url()).pathname.split('/').at(-1);
    if(name==='surge.js'||name==='surge-noise.js')requests.push(name);
  });
  const key='doug.setup.'+spot;
  await page.addInitScript(({key,saved})=>{
    Object.defineProperty(document,'fullscreenEnabled',{value:false});
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({
      gear:'surf',launch:'paddle',startOutside:false,highSplash:saved,
    }));
    window.splashTransfers=[];
    for(const name of ['texStorage3D','texImage3D']){
      const base=WebGL2RenderingContext.prototype[name];
      WebGL2RenderingContext.prototype[name]=function(...args){
        const dims=args.slice(3,6).join('×');
        if(dims==='48×48×48'||dims==='96×28×36')window.splashTransfers.push(dims);
        return Reflect.apply(base,this,args);
      };
    }
  },{key,saved});
  const tick=await manualClock(page,{maxTicks:24,leadMs:240});
  await page.goto(site+'?trace&spot='+spot+'&surfer=Fabriel'+query);
  await waitForTrace(page,40,20000);
  await page.waitForFunction(()=>document.body.dataset.mode==='ready',null,{polling:25});
  await tick(24);
  await page.evaluate(()=>{window.splashSamePage=true;});
  const hit=selector=>touch?page.locator(selector).tap({timeout:7000}):page.locator(selector).click({timeout:7000});
  const launch=async(open='#openSetup')=>{await hit(open);await hit('[data-menu=launch]');};
  const preference=()=>page.evaluate(name=>JSON.parse(localStorage.getItem(name)).highSplash,key);
  const checks=()=>page.evaluate(async()=>{
    const {activeBreak}=await import('./breaks.js');
    const {recordSuffix}=await import('./conditions.js');
    const {selectedCrest}=await import('./approach.js');
    const {surgeActive}=await import('./surge-option.js');
    const current=activeBreak();
    return {active:surgeActive(current),reload:!window.splashSamePage,mode:document.body.dataset.mode,
      scoreSuffix:recordSuffix(selectedCrest(current)!=null),current:current.id,crest:selectedCrest(current),
      transfers:[...new Set(window.splashTransfers)],t:window.dougWatch?.t};
  });
  const close=async()=>{
    assert.deepEqual(errors,[]);
    assert.deepEqual(blocked,[]);
    await context.close();
  };
  const shot=name=>captures?page.screenshot({path:captures+'/'+name+'.jpg',quality:88}):null;
  return {page,tick,hit,launch,preference,checks,close,requests,shot};
}

async function desktop(browser){
  const {page,tick,hit,launch,preference,checks,close,requests,shot}=await fixture(browser);
  const splash=page.locator('#highSplash'),vary=page.locator('#varySwell');
  const start=await checks();
  assert.equal(start.active,false);
  assert.deepEqual(requests,[]);
  await launch();
  assert(!await splash.isChecked());
  await hit('#splashRow');
  await hit('#setupBack');
  await hit('#cancelBreak');
  assert.equal(await preference(),false);
  assert.deepEqual(requests,[]);
  await launch();
  assert(!await splash.isChecked());
  await hit('#splashRow');
  await hit('#swellRow');
  assert(await splash.isChecked()&&await vary.isChecked());
  await shot('mavericks-desktop');
  await hit('#confirmBreak');
  assert.equal(await preference(),true);
  assert.equal((await checks()).active,true);
  await pauseAndSeekWatch();
  const watch=await checks();
  assert.equal(watch.mode,'watch');
  assert.equal(watch.reload,false);
  assert.equal(watch.scoreSuffix,'.surf_paddle_swell-varied_surge');
  assert.deepEqual([...requests].sort(),['surge-noise.js','surge.js']);
  assert(watch.transfers.includes('48×48×48')&&watch.transfers.includes('96×28×36'),JSON.stringify(watch));
  await shot('mavericks-watch');
  await hit('#watchExit');
  await hit('#start');
  await tick(36);
  const live=await checks();
  assert.equal(live.mode,'play');
  assert.equal(live.reload,false);
  assert.equal(live.scoreSuffix,watch.scoreSuffix);
  await hit('#pause');
  await launch('#changeSetup');
  await hit('#splashRow');
  assert(await vary.isChecked());
  await hit('#confirmBreak');
  const reset=await tick(24);
  const off=await checks();
  assert.equal(off.mode,'play');
  assert.equal(off.reload,false);
  assert.equal(off.active,false);
  assert.equal(off.scoreSuffix,'.surf_paddle_swell-varied');
  assert.equal(await preference(),false);
  assert.notEqual(off.crest,live.crest);
  assert(reset.t>0&&reset.t<.21,'setup change should start a fresh tape');
  assert.equal(start.scoreSuffix,'');
  console.log(JSON.stringify({start,watch,live,off,resetTime:reset?.t,requests}));
  await close();

  async function pauseAndSeekWatch(){
    await hit('#watchStart');
    await tick(12);
    await hit('#watchPause');
    for(const t of [7.6,8.2,8.7,9.2,9.7,10.2,11]){
      await page.locator('#watchTime').evaluate((el,time)=>{
        el.value=String(time);
        el.dispatchEvent(new Event('input'));
      },t);
      await tick(24);
    }
  }
}

async function mobile(browser,viewport,force){
  const portrait=viewport.height>viewport.width;
  const fixed=force!==undefined;
  const saved=force==='0';
  const {page,hit,launch,checks,preference,close,shot,requests,tick}=await fixture(browser,{
    viewport:portrait?{width:viewport.height,height:viewport.width}:viewport,
    touch:true,saved,query:fixed?'&surge='+force:'',
  });
  await launch();
  const row=page.locator('#splashRow'),splash=page.locator('#highSplash');
  await row.scrollIntoViewIfNeeded();
  if(portrait){
    await page.setViewportSize(viewport);
    await page.waitForSelector('#turnDevice[open]');
  }
  const rect=await row.evaluate(node=>{
    const b=node.getBoundingClientRect();
    return {x:b.x,y:b.y,width:b.width,height:b.height,
      fits:b.left>=0&&b.top>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&node.scrollWidth<=node.clientWidth+1,
      hit:node.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
  });
  assert(rect.fits&&rect.hit!==portrait&&rect.width>=90&&rect.height>=32,JSON.stringify(rect));
  if(portrait){
    await shot('mavericks-portrait-guard');
    await page.setViewportSize({width:viewport.height,height:viewport.width});
    await page.waitForSelector('#turnDevice[open]',{state:'detached'});
  }
  assert.equal(await splash.isDisabled(),fixed);
  assert.equal(await splash.isChecked(),force==='1');
  if(fixed)await hit('#swellRow');
  else await hit('#splashRow');
  await shot('mavericks-'+viewport.width+'x'+viewport.height);
  await hit('#confirmBreak');
  await tick(12);
  assert.equal(await preference(),fixed?saved:true);
  const result=await checks();
  assert.equal(result.reload,false);
  assert.equal(result.active,force!=='0');
  if(force==='0'){
    assert.deepEqual(requests,[]);
    assert.deepEqual(result.transfers,[]);
  }
  console.log(JSON.stringify({viewport,force:force??null,rect,result}));
  await close();
}

async function elsewhere(browser){
  const {page,launch,checks,requests,close}=await fixture(browser,{spot:'pipeline',query:'&surge=1'});
  await launch();
  assert(!await page.locator('#splashRow').isVisible());
  const state=await checks();
  assert.equal(state.current,'pipeline');
  assert.equal(state.active,false);
  assert.deepEqual(state.transfers,[]);
  assert.deepEqual(requests,[]);
  await close();
}

runBrowser(async browser=>{
  await desktop(browser);
  await mobile(browser,{width:852,height:393});
  await mobile(browser,{width:740,height:280},'0');
  await mobile(browser,{width:568,height:265},'1');
  await mobile(browser,{width:393,height:852});
  await elsewhere(browser);
});
