// Check actual values from the fixed-step logger against the published meter.
// No writes to rider state. Set PW to an existing playwright-core folder.
const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:8538/';
async function run(browser,spot,rider,gear,launch,touch){
  const page=await browser.newPage({hasTouch:touch,isMobile:touch,
    viewport:touch?{width:844,height:390}:{width:1180,height:720}});
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({spot,gear,launch})=>{
    Object.defineProperty(document,'fullscreenEnabled',{value:false});
    if(gear)localStorage.setItem('doug.setup.'+spot,JSON.stringify({gear,launch}));
    const q=[];let t;
    const frame=requestAnimationFrame;
    window.layout=()=>new Promise(r=>frame(()=>frame(()=>r(true))));
    window.requestAnimationFrame=f=>q.push(f);
    window.step=n=>{
      t??=performance.now()+200;
      while(n>0){
        const k=Math.min(n,20);n-=k;t+=1000*k/120+.0001;
        for(const f of q.splice(0))f(t);
      }
      return dougTrace.at(-1);
    };
  },{spot,gear,launch});
  await page.goto(site+'?trace&spot='+spot+'&surfer='+encodeURIComponent(rider));
  await page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:30});
  const tick=n=>page.evaluate(n=>window.step(n),n);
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
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
  const issues=[];
  try{
    for(const touch of [false,true])for(const rig of [
      ['crissy','Old Fat Laird','wing','sail'],['wedge','Fabriel','surf','paddle'],
      ['pipeline','Elsa','foil','paddle'],['jaws','Ryan','foil','tow'],['blacks','Brent']
    ])issues.push(...await run(browser,...rig.slice(0,2),rig[2],rig[3],touch));
    assert.deepEqual(issues,[]);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
