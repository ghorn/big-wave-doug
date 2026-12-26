// Watch-mode acceptance with isolated profiles and real Chromium input.
// Run against the local staging app using the same URL and PW as browser.cjs.
const assert=require('node:assert/strict');
const {site,runBrowser,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');

const url=new URL(site);
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'use only an isolated local staging server');
assert(['http:','https:'].includes(url.protocol));
url.search='?watch=1&spot=wedge&trace';
const origin=url.origin;

const panDelta=(a,b)=>Math.hypot(a.panX-b.panX,a.panZ-b.panZ);
const targetDelta=(a,b)=>Math.hypot(a.worldX-b.worldX,a.worldZ-b.worldZ);
const changed=(actual,expected,message)=>assert(Math.abs(actual-expected)>.025,message);
const sameTime=(a,b)=>assert(Math.abs(a.t-b.t)<.002,`paused clock moved from ${a.t} to ${b.t}`);

async function fixture(browser,touch){
  const viewport=touch?{width:844,height:390}:{width:1180,height:720};
  const context=await browser.newContext({viewport,isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
  const blocked=[];
  await context.route('**/*',route=>{
    const address=new URL(route.request().url());
    if(address.origin===origin)return route.continue();
    blocked.push(address.origin);
    return route.abort('blockedbyclient');
  });
  const page=await context.newPage(),errors=browserErrors(page);
  const tick=await manualClock(page,{maxTicks:12,leadMs:120});
  await initialSetup(page,{spot:'wedge',gear:'surf',launch:'paddle',disableFullscreen:true});

  const mode=()=>page.locator('body').getAttribute('data-mode');
  const is=(selector,attribute='aria-pressed')=>page.locator(selector).getAttribute(attribute);
  const hit=async (selector,options={})=>{
    const element=page.locator(selector);
    const config={timeout:5000,...options};
    if(touch)await element.tap(config);
    else await element.click(config);
  };
  const read=()=>page.evaluate(()=>window.dougWatch);
  async function draw(ticks=1){
    await tick(ticks);
    const state=await read();
    assert(state,'?trace must expose window.dougWatch');
    for(const key of ['panX','panZ','zoom','yaw','pitch','pointers','t','worldX','worldZ']){
      assert(Number.isFinite(state[key]),`watch trace ${key} must be finite`);
    }
    assert.equal(typeof state.follow,'boolean');
    assert.equal(typeof state.paused,'boolean');
    assert.equal(state.visible,false,'watch mode must hide the rider');
    assert(Number.isInteger(state.pointers)&&state.pointers>=0&&state.pointers<=2);
    return state;
  }

  async function enter(){
    if(await mode()!=='watch')await hit('#watchStart');
    assert.equal(await mode(),'watch');
    return draw();
  }

  async function camera(selector,follow){
    const before=await draw();
    assert(before.paused,'continuity is evaluated while stationary in time');
    await hit(selector);
    const after=await draw();
    assert.equal(after.follow,follow);
    assert.equal(await is('#watchFollow'),String(follow));
    assert.equal(await is('#watchFixed'),String(!follow));
    sameTime(before,after);
    assert(targetDelta(before,after)<.10,`target jumped at ${selector}`);
    assert(panDelta(before,after)<.001,'moving-camera toggle erased pan');
    assert.equal(before.zoom,after.zoom,'moving-camera toggle erased zoom');
    return after;
  }

  async function scrub(){
    const before=await draw(),slider=page.locator('#watchTime');
    assert(before.paused);
    const {min,max,value,step}=await slider.evaluate(e=>({
      min:Number(e.min||0),max:Number(e.max||100),value:e.valueAsNumber,step:Number(e.step)||0
    }));
    const box=await slider.boundingBox();
    assert(box&&max-min>1,'a visible range must offer time to scrub');
    const fraction=(value-min)/(max-min)<.5?.75:.25;
    await hit('#watchTime',{position:{x:box.width*fraction,y:box.height/2}});
    const actual=await slider.evaluate(e=>e.valueAsNumber);
    assert(Math.abs(actual-value)>.1,'native slider moved');
    const after=await draw();
    assert(after.paused,'seeking must leave a paused wave paused');
    assert(Math.abs(after.t-before.t)>.1,'expected paused seek to move wave time');
    assert(Math.abs(after.t-actual)<Math.max(.075,step+.015),'watch clock should agree with slider seconds');
    sameTime(after,await draw(16));
    return {before,after};
  }

  async function canvasPoint(){
    return page.locator('#scene').evaluate(canvas=>{
      const {left,top,width,height}=canvas.getBoundingClientRect();
      for(const fraction of [.53,.42,.64,.34,.73]){
        const x=left+width*.52,y=top+height*fraction;
        // All endpoints must land on the exposed canvas, away from UI.
        if([[-76,-24],[-40,0],[0,0],[36,0],[84,28]].every(([dx,dy])=>
          document.elementFromPoint(x+dx,y+dy)===canvas)){
          return {x:Math.round(x),y:Math.round(y)};
        }
      }
      throw Error('No exposed watch canvas patch can receive a two-finger gesture');
    });
  }

  async function touchControls(){
    const session=await context.newCDPSession(page);
    const send=async(type,touchPoints=[])=>{
      await session.send('Input.dispatchTouchEvent',{type,touchPoints});
      // Native frames flush coalesced pointer moves with the game clock frozen.
      await page.evaluate(()=>window.layout());
    };
    const {x,y}=await canvasPoint();
    const pair=(midX,midY,half)=>[
      {id:1,x:midX-half,y:midY},{id:2,x:midX+half,y:midY}
    ];
    try{
      const before=await draw();
      await send('touchStart',pair(x,y,35));
      assert.equal((await draw()).pointers,2,'both real touch pointers must be captured');
      await send('touchMove',pair(x+23,y+18,35));
      const panned=await draw();
      assert(panDelta(before,panned)>.10,'move both touches to pan on the target plane');
      assert(Math.abs(panned.zoom-before.zoom)<.01,'parallel two-finger pan changed scale');
      await send('touchMove',pair(x+23,y+18,58));
      const pinched=await draw();
      assert(pinched.zoom>panned.zoom*1.2,'spreading the fingers should zoom in');
      sameTime(before,pinched);
      await send('touchEnd');
      assert.equal((await draw()).pointers,0);

      await send('touchStart',[{id:3,x,y}]);
      await send('touchMove',[{id:3,x:x+38,y:y+17}]);
      const orbited=await draw();
      changed(orbited.yaw,pinched.yaw,'single finger should orbit');
      changed(orbited.pitch,pinched.pitch,'single finger should change elevation');
      assert(panDelta(orbited,pinched)<.001,'single-finger orbit moved the tracked target');
      await send('touchCancel');
      assert.equal((await draw()).pointers,0,'canceled contacts must release capture');
    }finally{
      await session.detach();
    }
  }

  async function mouseControls(){
    const point=await canvasPoint(),mouse=page.mouse;
    const before=await draw();
    await mouse.move(point.x,point.y);
    await mouse.down();
    await mouse.move(point.x+44,point.y+16,{steps:3});
    await mouse.up();
    const orbited=await draw();
    changed(orbited.yaw,before.yaw,'mouse drag should orbit');
    changed(orbited.pitch,before.pitch,'mouse drag should change elevation');
    await page.keyboard.down('Shift');
    try{
      await mouse.down();
      await mouse.move(point.x,point.y-19,{steps:3});
      await mouse.up();
    }finally{await page.keyboard.up('Shift')}
    const panned=await draw();
    assert(panDelta(panned,orbited)>.10,'Shift+drag should pan');
    assert.equal(panned.yaw,orbited.yaw);
    await mouse.down({button:'right'});
    await mouse.move(point.x+37,point.y-2,{steps:3});
    await mouse.up({button:'right'});
    const rightPan=await draw();
    assert(panDelta(rightPan,panned)>.10,'right drag should pan');
    assert.equal(rightPan.yaw,panned.yaw);
    await mouse.wheel(0,-112);
    await page.evaluate(()=>window.layout());
    assert((await draw()).zoom>rightPan.zoom*1.12,'wheel should zoom in');
    sameTime(before,await draw());
  }

  async function cleanExit(){
    if(touch)await hit('#watchExit');
    else{
      const {x,y}=await canvasPoint();
      await page.mouse.move(x,y);
      await page.mouse.down();
      try{
        assert.equal((await draw()).pointers,1);
        // Exit while the canvas genuinely owns a non-ended drag.
        await page.locator('#watchExit').press('Enter');
        assert.equal(await mode(),'ready');
      }finally{await page.mouse.up()}
    }
    assert.equal(await mode(),'ready');
    await enter();
    const reset=await draw();
    assert.equal(reset.pointers,0,'a previous gesture leaked through exit');
    assert(panDelta(reset,{panX:0,panZ:0})<.001);
    assert.equal(reset.zoom,1);
    await hit('#watchExit');
    assert.equal(await mode(),'ready');
    assert(await page.locator('#start').isVisible());
    if(touch)await hit('#start');
    else await page.locator('#start').press('Enter');
    assert.equal(await mode(),'play');
    await tick(4);
    let ride;
    if(touch){
      const stick=await page.locator('#stick').boundingBox();
      assert(stick,'ordinary touch controls should return after watch');
      const session=await context.newCDPSession(page);
      try{
        await session.send('Input.dispatchTouchEvent',{type:'touchStart',
          touchPoints:[{id:1,x:stick.x+stick.width/2,y:stick.y+stick.height*.18}]});
        await page.evaluate(()=>window.layout());
        ride=await tick(36);
        await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      }finally{await session.detach()}
    }else{
      await page.keyboard.down('ArrowUp');
      try{ride=await tick(36)}
      finally{await page.keyboard.up('ArrowUp')}
    }
    assert(ride&&ride.t>.10&&!ride.end&&ride.power&&ride.effort>.1,'ordinary paddling did not resume');
  }

  try{
    await page.goto(url.href);
    await waitForTrace(page,32,20000);
    await tick(4);
    const initial=await enter();
    const running=await draw(48);
    assert(!running.paused&&running.t>initial.t+.1,'watch clock should advance before pause');
    if(touch)await hit('#watchPause');
    else{
      await page.locator('#scene').focus();
      await page.keyboard.press('Space');
    }
    const pause=await draw();
    assert(pause.paused);
    assert.equal(await is('#watchPause'),'true');
    sameTime(pause,await draw(28));
    if(touch)await touchControls();
    else await mouseControls();
    await camera('#watchFixed',false);
    const fixed=await scrub();
    assert(targetDelta(fixed.before,fixed.after)<.10,'fixed camera drifted during a paused seek');
    await camera('#watchFollow',true);
    const follow=await scrub();
    assert(targetDelta(follow.before,follow.after)>.20,'follow camera did not track the scrubbed wave');
    await hit('#watchReset');
    const restored=await draw();
    assert.deepEqual([restored.panX,restored.panZ,restored.zoom,restored.yaw,restored.pitch],[0,0,1,0,0]);
    if(touch)await hit('#watchPause');
    else{
      await page.locator('#scene').focus();
      await page.keyboard.press('Space');
    }
    const resumed=await draw(28);
    assert(!resumed.paused&&resumed.t>restored.t+.05);
    assert.equal(await is('#watchPause'),'false');
    await cleanExit();
    assert.deepEqual(errors,[]);
    assert.deepEqual(blocked,[],'watch must stay local');
    console.log(touch?'Touch':'Desktop','watch, paused seeking, camera continuity, and return to paddling passed');
  }finally{await context.close()}
}

runBrowser(async browser=>{
  await fixture(browser,false);
  await fixture(browser,true);
});
