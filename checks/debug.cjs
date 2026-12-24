const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const url=process.argv[2]||'http://127.0.0.1:8538/';
(async()=>{
const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
try{
 for(const [width,height,touch,spot] of [[568,265,true,'crissy'],[844,390,true,'wedge'],[1280,800,false,'mavericks'],[960,540,false,'nazare']]){
 const page=await browser.newPage({viewport:{width,height},isMobile:touch,hasTouch:touch});
 page.setDefaultTimeout(9000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const press=id=>touch?page.tap('#'+id):page.click('#'+id);
 const shot=key=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/debug-'+width+'-'+key+'.jpg',quality:88});
 const state=()=>page.getAttribute('#flowToggle','aria-pressed');
 await page.goto(url+'?trace&spot='+spot+(touch?'':'&flow=1'));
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
 await page.selectOption('#flowFrame','surface');
 await page.selectOption('#flowStyle','lines');
 assert.equal(await page.textContent('#flowLabel'),'Tangent · Streamlines');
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
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
