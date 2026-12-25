const {site,runBrowser,ridePage,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
const {CAPTURES}=process.env;
runBrowser(async browser=>{
 for(const [spot,width,height,touch] of [['wedge',568,265,true],['crissy',844,390,true],['mavericks',1180,720,false],['third',568,265,true],['blacks',390,844,false]]){
   const surf=!['crissy','third'].includes(spot);
   const page=await ridePage(browser,touch,{width,height});
   const errors=browserErrors(page),tick=await manualClock(page);
   const hit=selector=>touch?page.tap(selector,{timeout:5000}):page.click(selector,{timeout:5000});
   const shot=label=>CAPTURES?page.screenshot({path:CAPTURES+'/shape-'+spot+'-'+label+'.jpg',quality:90}):null;
   await page.addInitScript(()=>{Object.defineProperty(document,'fullscreenEnabled',{value:false});localStorage.setItem('doug.surfer','Fabriel')});
   await page.goto(site+'?trace&spot='+spot);
   await waitForTrace(page,25,10000);await tick(8);
   const open=async()=>{await hit('#openSetup');await hit('[data-menu=gear]');await hit('#shapeBoard')};
   const saved=()=>page.evaluate(spot=>JSON.parse(localStorage.getItem('doug.setup.'+spot))?.design,spot);
   await open();
   assert.equal(await page.locator('#shapeInputs input').count(),5);
   const stock=await page.textContent('#shapeMetric'),id=surf?'lengthScale':'frontArea';
   const selector='#shape-'+id;
   if(touch)await page.tap(selector,{position:{x:20,y:9}});
   else{await page.focus(selector);await page.keyboard.press('End')}
   assert.notEqual(stock,await page.textContent('#shapeMetric'));
   if(surf)await hit('[data-fins="0"]');
   else {await page.focus('#shape-wing');await page.keyboard.press('ArrowRight')}
   await page.evaluate(()=>layout());
   await shot('setup');
   const clipped=await page.evaluate(()=>{
     const dialog=document.getElementById('breaks'),bounds=dialog.getBoundingClientRect();
     return [...dialog.querySelectorAll('#workshop,#workshop label,#workshop input,#workshop button,.setupHeader button,.setupHeader h2,#confirmBreak')].filter(e=>{
       const r=e.getBoundingClientRect();
       return r.width&&r.height&&(r.left<bounds.left-1||r.top<bounds.top-1||r.right>bounds.right+1||r.bottom>bounds.bottom+1||
         e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+2);
     }).map(e=>[e.id||e.innerText,e.scrollWidth,e.clientWidth,e.scrollHeight,e.clientHeight]);
   });
   assert.deepEqual(clipped,[]);
   const shape=await page.textContent('#shapeMetric');
   await hit('#confirmBreak');await tick(16);
   const data=await saved();assert.ok(data[id]);
   if(surf)assert.equal(data.fins,0);else assert.equal(data.wing,5.5);
   await page.reload();await waitForTrace(page,25,10000);await tick(8);
   await open();assert.equal(await page.textContent('#shapeMetric'),shape);
   await hit('#resetShape');assert.equal(await page.textContent('#shapeMetric'),stock);
   await hit('#cancelBreak');assert.deepEqual(await saved(),data);
   await hit('#start');
   if(surf)await page.keyboard.down('ArrowUp');
   const sample=await tick(420);
   if(surf)await page.keyboard.up('ArrowUp');
   assert(!sample.end);await shot('play');
   await hit('#pause');await hit('#home');await tick(8);
   await open();await hit('#resetShape');await hit('#setupBack');
   assert(await page.isVisible('#gearSet'));
   await hit('#confirmBreak');await tick(8);assert.equal(await saved(),undefined);
   assert.deepEqual(errors,[]);console.log(spot,width,touch?'emulated':'desktop',stock,shape,data);
   await page.close();
 }
});
