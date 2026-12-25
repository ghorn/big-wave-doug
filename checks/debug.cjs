const {site,runBrowser,ridePage,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
 for(const [width,height,touch,spot] of [[568,265,true,'crissy'],[844,390,true,'wedge'],[1280,800,false,'mavericks'],[960,540,false,'nazare']]){
 const page=await ridePage(browser,touch,{width,height});
 page.setDefaultTimeout(9000);
 const errors=browserErrors(page);
 const press=id=>touch?page.tap('#'+id):page.click('#'+id);
 const shot=key=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/debug-'+width+'-'+key+'.jpg',quality:88});
 const state=()=>page.getAttribute('#flowToggle','aria-pressed');
 await page.goto(site+'?trace&spot='+spot+(touch?'':'&flow=1'));
 await page.waitForFunction(()=>Array.isArray(window.dougTrace)&&document.getElementById('loading').hidden);
 assert.equal(await state(),String(!touch));
 if(!touch){
   await shot('title');await page.keyboard.press('v');assert.equal(await state(),'false');
 }
 await press('start');await page.waitForTimeout(490);await press('pause');
 await page.waitForTimeout(250);await shot('pause');
 const n=await page.evaluate(()=>dougTrace.length);
 assert.equal(await page.isVisible('#flowToggle'),true);
 const fits=await page.evaluate(()=>document.querySelector('#sheet').scrollHeight-document.querySelector('#sheet').clientHeight);
 assert(fits<2,'pause overflow on '+width+' by '+fits);
 await press('flowToggle');assert.equal(await state(),'true');
 assert(await page.isVisible('#flowOptions'));
 assert.equal(await page.isVisible('#currentToggle'),spot==='crissy');
 await page.selectOption('#flowMode','surface');
 await page.selectOption('#flowMode','lines');
 assert.equal(await page.textContent('#flowLabel'),'Water · Tangent · Lines');
 await shot('options');
 const overflow=await page.evaluate(()=>document.querySelector('#sheet').scrollHeight-document.querySelector('#sheet').clientHeight);
 assert(overflow<2,'options overrun by '+overflow);
 assert.equal(await page.evaluate(()=>dougTrace.length),n);
 await press('continue');await page.waitForTimeout(780);
 assert(await page.isVisible('#flowKey'));await shot('play');
 if(touch){await press('pause');await press('flowToggle');await press('continue')}
 else await page.keyboard.press('v');
 assert.equal(await state(),'false');assert(!await page.isVisible('#flowKey'));
 assert.deepEqual(errors,[]);
 console.log(width,height,spot,'toggle, pause, resume, errors OK');await page.close();
 }
});
