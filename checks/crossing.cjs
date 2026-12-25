const {site,runBrowser,ridePage,browserErrors,initialSetup,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
const {CAPTURES}=process.env;
runBrowser(async browser=>{
 for(const [spot,width,height,touch] of [['hookipa',568,265,true],['pipeline',568,265,true],['hookipa',1180,720,false],['pipeline',1180,720,false]]){
  const page=await ridePage(browser,touch,{width,height}),errors=browserErrors(page);
  const tick=await manualClock(page,{maxTicks:12,leadMs:240}),reef=spot==='hookipa';
  await initialSetup(page,{spot,disableFullscreen:true});
  let takes=0;
  page.on('request',r=>{if(r.url().includes('/adjacent-takes.js'))takes++});
  const hit=sel=>touch?page.tap(sel,{timeout:3000}):page.click(sel,{timeout:3000});
  const shot=label=>CAPTURES?page.screenshot({path:CAPTURES+'/cross-'+width+'-'+spot+'-'+label+'.png'}):null;
  const load=async()=>{await page.goto(site+'?trace&spot='+spot+'&surfer=Uncle%20Doug');await waitForTrace(page,25,20000);await tick(24)};
  const open=async()=>{await hit('#openSetup');await hit('[data-menu='+(reef?'weather':'launch')+']')};
  const box=reef?'#reefTransit':'#neighbors';
  await load();await open();
  assert(!await page.isChecked(box));
  if(touch)await hit(box);else {await page.focus(box);await page.keyboard.press('Space')}
  if(reef)await hit('[data-preset="'+(touch?0:2)+'"]');
  assert(await page.isChecked(box));
  await shot('setup');
  const clipped=await page.evaluate(()=>{
   const modal=document.getElementById('breaks'),rect=modal.getBoundingClientRect();
   return [...modal.querySelectorAll('button,input,label')].filter(e=>{
    const r=e.getBoundingClientRect();
    return r.width&&r.height&&(r.left<rect.left-1||r.top<rect.top-1||r.right>rect.right+1||r.bottom>rect.bottom+1||
      e.clientHeight+2<e.scrollHeight||e.clientWidth+2<e.scrollWidth);
   }).map(e=>e.id||e.innerText);
  });assert.deepEqual(clipped,[]);
  await hit('#setupBack');await hit('#confirmBreak');await tick(12);
  const saved=()=>page.evaluate(spot=>JSON.parse(localStorage.getItem('doug.setup.'+spot)),spot);
  const state=await saved();
  assert(reef?state.weather.reef:state.neighbors);
  await open();await hit(box);await hit('#cancelBreak');assert.deepEqual(await saved(),state);
  await load();await open();assert(await page.isChecked(box));await hit('#cancelBreak');
  assert.equal(takes,0);
  await hit('#start');
  const key=reef?'ArrowDown':'ArrowUp';
  await page.keyboard.down(key);await tick(24);await page.waitForTimeout(100);const row=await tick(reef?713:400);await page.keyboard.up(key);
  console.log({spot,width,takes,t:row.t,end:row.end,stage:row.stage});
  await shot('ride');
  if(reef&&!touch){
   assert.equal(row.end,'grounding');
   await tick(1400);
   assert.match(await page.locator('body').innerText(),/Foil struck the reef/i);
   await shot('result');
  }else assert(!row.end);
  assert.equal(takes,reef?0:1);assert.deepEqual(errors,[]);
  await page.close();
 }
});
