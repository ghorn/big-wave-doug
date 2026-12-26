const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');

const fields=['simulation','water','spray','submit','other'];
async function open(browser,{touch=false,width=1440,height=900,spot='mavericks',fps=1}={}){
  const page=await ridePage(browser,touch,{width,height});
  const errors=browserErrors(page);
  const origin=new URL(site).origin;
  assert(['127.0.0.1','localhost'].includes(new URL(site).hostname),'Use an isolated local server');
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await initialSetup(page,{spot,gear:spot==='crissy'?'wing':'surf',launch:spot==='crissy'?'sail':'paddle',disableFullscreen:true});
  const tick=await manualClock(page,{maxTicks:24,leadMs:10});
  const url=new URL(site);
  url.search=new URLSearchParams({trace:'1',spot,fps,flow:'1',current:'1',wind:'1'});
  await page.goto(url.href);
  await waitForTrace(page,20);
  if(touch&&width>=800){
    await page.evaluate(()=>{
      const safe=document.documentElement.style;
      safe.setProperty('--ls','50px');safe.setProperty('--rs','50px');
      safe.setProperty('--bs','25px');
    });
  }
  return {page,tick,errors};
}
const boxIssues=page=>page.evaluate(()=>{
  const meter=document.querySelector('#fpsMeter');
  const items=['#warning','#flowKey','#stick','#stance','#lieDown','#powerGauge','#trimPanel',
    '#gps','#bearing','#speedTarget','.stats','nav button','#fallReading','#skip'];
  const checks=[];
  const r=meter.getBoundingClientRect();
  const pretty=b=>[b.left,b.top,b.right,b.bottom].map(Math.round);
  if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)checks.push(['viewport',pretty(r)]);
  if(meter.scrollWidth>meter.clientWidth+1)checks.push(['internal width',meter.scrollWidth,meter.clientWidth]);
  for(const row of meter.querySelectorAll('#fpsDetails:not([hidden]) .fpsCosts > span')){
    const [label,value]=row.children;
    if(label.getBoundingClientRect().right>value.getBoundingClientRect().left+.1)checks.push(['row',label.textContent]);
  }
  const visible=e=>{
    const r=e.getBoundingClientRect();
    return !e.hidden&&getComputedStyle(e).visibility==='visible'&&r.width&&r.height;
  };
  for(const item of [meter,document.querySelector('#flowKey'),document.querySelector('#warning')].filter(visible)){
    const r=item.getBoundingClientRect();
    for(const selector of items)for(const el of document.querySelectorAll(selector)){
      if(el===item||!visible(el))continue;
      const b=el.getBoundingClientRect();
      const dy=Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top);
      const dx=Math.min(r.right,b.right)-Math.max(r.left,b.left);
      if(dx>1&&dy>1)checks.push([item.id,selector,pretty(r),pretty(b)]);
    }
  }
  return checks;
});
async function cpu(page){
  const ms=await page.locator('#fpsCpuTotal').textContent();
  const cells=await Promise.all(fields.map(key=>page.locator('#fpsCpu-'+key).textContent()));
  assert.notEqual(ms,'—','CPU readout has no completed frames');
  for(const cell of [ms,...cells])assert.match(cell,/^\d+\.\d$/);
  const values=cells.map(Number),total=+ms;
  assert(total>=0&&values.every(n=>Number.isFinite(n)&&n>=0));
  assert(Math.abs(total-values.reduce((a,b)=>a+b,0))<=.31,'rounding must explain total minus bucket sum');
  return {total,...Object.fromEntries(fields.map((key,i)=>[key,values[i]]))};
}
async function readoutState(page,expanded){
  assert(await page.locator('#fpsMeter canvas').isVisible(),'FPS graph should remain visible');
  assert.equal(await page.locator('#fpsDetailsToggle').getAttribute('aria-expanded'),String(expanded));
  assert.equal(await page.locator('#fpsDetails').isVisible(),expanded);
  if(expanded){
    assert.equal(await page.locator('#fpsDetails .fpsCosts > span').count(),fields.length);
    for(const key of fields)assert(await page.locator('#fpsCpu-'+key).isVisible());
  }
}
async function burst(page,frames){
  return page.evaluate(n=>{
    const costs=[];
    for(let i=0;i<n;i++){
      const before=performance.now();
      step(2);
      costs.push(performance.now()-before);
    }
    costs.sort((a,b)=>a-b);
    const p=q=>+costs[Math.floor((costs.length-1)*q)].toFixed(3);
    return {p50:p(.5),p90:p(.9),p95:p(.95)};
  },frames);
}

runBrowser(async browser=>{
  const results=[],problems=[];
  for(const [width,height,touch,spot] of [[1440,900,false,'mavericks'],[1050,680,false,'mavericks'],[844,390,true,'crissy'],[780,320,true,'mavericks'],[844,310,true,'crissy'],[667,306,true,'mavericks'],[568,265,true,'crissy']]){
    const {page,tick,errors}=await open(browser,{width,height,touch,spot});
    try{
      await tick(48);
      const interact=selector=>page.locator(selector)[touch?'tap':'click']();
      const settle=()=>page.evaluate(()=>layout());
      const preview=await cpu(page);
      await readoutState(page,false);
      // Verify the widget in preview without assuming a launch mode or catch.
      const disclosure=page.locator('#fpsDetailsToggle');
      if(touch)await disclosure.tap();
      else await disclosure.press('Enter');
      await readoutState(page,true);
      await interact('#fpsDetailsToggle');
      await readoutState(page,false);
      await interact('#start');
      await tick(52);
      assert.equal(await page.locator('body').getAttribute('data-mode'),'play');
      const play=await cpu(page);
      const gpsButton=page.locator('#gps');
      const gpsStates=await gpsButton.isVisible()?[false,true]:[null];
      for(const gps of gpsStates){
        if(gps!==null&&(await gpsButton.getAttribute('aria-expanded'))!==String(gps))await interact('#gps');
        if(gps!==null)assert.equal(await gpsButton.getAttribute('aria-expanded'),String(gps));
        for(const expanded of [false,true]){
          if((await disclosure.getAttribute('aria-expanded'))!==String(expanded))await interact('#fpsDetailsToggle');
          await settle();
          await readoutState(page,expanded);
          const boxes=await boxIssues(page);
          if(boxes.length)problems.push({width,height,touch,spot,gps,expanded,boxes});
          if(process.env.CAPTURES&&!gps){
            const suffix=expanded?'-details':'';
            await page.screenshot({path:process.env.CAPTURES+'/meter-'+width+'x'+height+suffix+'.png'});
          }
        }
      }
      await interact('#fpsDetailsToggle');
      if(await gpsButton.getAttribute('aria-expanded')==='true')await interact('#gps');
      await page.locator('#pause')[touch?'tap':'click']();
      await tick(16);
      assert(!(await page.locator('#fpsMeter').isVisible()));
      assert.equal(await page.locator('#fpsCpuTotal').textContent(),'—');
      await page.locator('#fpsToggle')[touch?'tap':'click']();
      await page.locator('#continue')[touch?'tap':'click']();
      await tick(24);
      assert(!(await page.locator('#fpsMeter').isVisible()));
      await page.keyboard.press('f');
      await tick(1);
      assert.equal(await page.locator('#fpsCpuTotal').textContent(),'—');
      await tick(52);
      const resumed=await cpu(page);
      let fall;
      if(!touch&&width===1440){
        await page.keyboard.down('Space');
        for(let i=0;i<5;i++)await tick(12);
        await page.keyboard.up('Space');
        assert.equal(await page.locator('body').getAttribute('data-mode'),'fall');
        await tick(48);
        fall=await cpu(page);
      }
      assert.deepEqual(errors,[]);
      results.push({width,height,touch,spot,preview,play,resumed,fall});
    }finally{await page.close();}
  }
  console.log(JSON.stringify({results,problems},null,2));

  if(process.env.PAIR==='1'){
    const rows=[];
    for(const fps of [0,1,1,0]){
      const {page,tick,errors}=await open(browser,{fps});
      try{
        await tick(48);
        await page.locator('#start').click();
        await tick(48);
        assert.equal(await page.locator('#fpsMeter').isVisible(),!!fps);
        const frame=await burst(page,96);
        const readout=fps?await cpu(page):null;
        const trace=await page.evaluate(()=>JSON.stringify(window.dougTrace));
        const digest=createHash('sha256').update(trace).digest('hex');
        assert.deepEqual(errors,[]);
        rows.push({fps,frame,readout,digest});
      }finally{await page.close();}
    }
    assert.equal(new Set(rows.map(r=>r.digest)).size,1,'overlay changed the fixed-clock trace');
    console.log(JSON.stringify({paired:rows},null,2));
  }
  assert.deepEqual(problems,[]);
});
