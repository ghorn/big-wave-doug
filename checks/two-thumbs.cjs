// PW=/path/to/playwright-core node checks/two-thumbs.cjs http://127.0.0.1:8551/
// Chromium touch emulation. Only advance the clock and model OS safe insets.
// Use real pointer capture via CDP and read the game's opt-in simulation trace.
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');
const screens=[[874,402,70],[844,390,55],[812,375,55],[932,430,67],
  [896,414,52],[780,320,55],[740,280,16],[844,310,55],[720,334,16],
  [667,375,16],[667,306,16],[640,360,16],[600,280,16],[568,320,16],
  [568,265,16],[1024,768,16]];
async function run(browser){
 const page=await ridePage(browser,true,{width:874,height:402});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
 await initialSetup(page,{disableFullscreen:true});
 await manualClock(page,{maxTicks:24,leadMs:250,epsilonMs:.00001});
 const tick=n=>page.evaluate(n=>window.step(n),n);
 const shot=async name=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/'+name+'.jpg',quality:94});
 const c=await page.context().newCDPSession(page);
 const size=async(width,height,x)=>{
   await page.setViewportSize({width,height});
   await page.evaluate(async x=>{
     const r=document.documentElement.style;
     r.setProperty('--ls',x+'px');r.setProperty('--rs',x+'px');
     r.setProperty('--bs',(x>16?28:15)+'px');
     await layout();
   },x);
 };
 await page.goto(new URL('?trace&spot=crissy&surfer=Old%20Fat%20Laird',site).href);
 await waitForTrace(page,40);
 await size(...screens[0]);await tick(24);await page.tap('#start');await tick(565);
 await page.tap('#pause');await tick(1);
 await shot('dual-pause');
 await page.tap('#twoThumbs');
 await page.tap('#continue');await tick(1);
 await shot('dual');
 for(const debug of [false,true]){
 if(debug){
   await page.tap('#pause');
   for(const id of ['fpsToggle','flowToggle','windToggle','currentToggle'])await page.tap('#'+id);
   await page.tap('#continue');await tick(12);
 }
 for(const [w,h,x] of screens){
   await size(w,h,x);await tick(1);
   const issues=await page.evaluate(debug=>{
     const rect=s=>document.querySelector(s).getBoundingClientRect();
     const bad=[];
     const wide=innerWidth>=960&&innerHeight>=600;
     const touchGauge=wide?[]:['#powerGauge'];
     const feedback=wide?'#wingFeedback':'#powerGauge';
     const gps=document.getElementById('gps');
     const setGPS=expanded=>{
       for(let k=0;k<5&&gps.getAttribute('aria-expanded')!==String(expanded);k++)gps.click();
       if(gps.getAttribute('aria-expanded')!==String(expanded))bad.push('cannot change map visibility');
     };
     for(const expanded of [false,true]){
       setGPS(expanded);
       const items=['#fpsMeter','#flowKey','#wingPad','#foilAltitude','.stats','#readout','#speedTarget','.windDial','.windReading','#lieDown',feedback,'nav','#gps','#bearing','#stance','#stick','#warning'];
       for(const [i,id] of items.entries()){
         const a=rect(id);
         if(!a.width)continue;
         if(a.left<0||a.top<0||a.right>innerWidth+.5||a.bottom>innerHeight+.5)bad.push('clip '+id);
         for(const b of items.slice(i+1)){
           const r=rect(b);
           const overlap=Math.min(a.right,r.right)-Math.max(a.left,r.left);
           if(overlap>1&&Math.min(a.bottom,r.bottom)-Math.max(a.top,r.top)>1)bad.push(id+' '+b+' '+Math.ceil(overlap));
         }
       }
       for(const s of ['#lieDown',...touchGauge,'#rideSetup','#stance','#wingPad','#stick']){
         const r=rect(s),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
         if(!e?.closest(s))bad.push(s+' unreachable');
       }
     }
     setGPS(false);
     // The old top strip had to stay above the rider. A vertical stack must
     // leave the entire central third clear, including on short displays.
     const hull=rect('.ridePanel');
     const above=hull.bottom<=innerHeight*(innerHeight>=375?.34:.46);
     if(!above&&hull.right>innerWidth/3)bad.push('stats cover wing');
     const height=rect('#foilAltitude');
     if(!height.width||height.right>innerWidth/3)bad.push('missing or intrusive foil altitude');

     if(wide){
       for(const mode of ['pull','work','upwind']){
         const graph=rect(`#wingFeedback [data-feedback-plot=${mode}]`);
         if(graph.width<125||graph.height<32)bad.push('unreadable '+mode);
       }
     }else if(!rect('#powerGauge canvas').width&&!rect('.powerSummary').width)bad.push('unreadable graph');
     for(const id of ['#rideSetup','#lieDown',...touchGauge]){
       if(rect(id).height<(id==='#rideSetup'?30:debug?38:40))bad.push(id+' tap height');
     }
     for(const id of ['#rideBreak','#rideSurfer','#speed','#height',...(wide?[]:['#vmg']),'#waterSpeed','#foilEstimate',
       '#planeEstimate','#phase','#foilDepth','#sheetBar','#windSpeed','#sheetValue']){
       if(!rect(id).width||!rect(id).height)bad.push('missing '+id);
     }
     for(const sel of ['#fpsMeter','#flowKey','#wingPad']){
       const el=document.querySelector(sel);
       if(el.scrollWidth>el.clientWidth+2)bad.push(sel+' contents clipped');
     }
     return [...new Set(bad)];
   },debug);
   if(issues.length)errors.push([debug,w,h,issues]);
   if([568,667,812,844,932].includes(w))await shot('dual-'+debug+'-'+w+'x'+h);
 }
 console.log('landscape',screens.length,'sizes, GPS open and closed, debug',debug,JSON.stringify(errors));
 }
 await size(...screens[0]);await tick(1);
 await page.tap('#pause');
 for(const id of ['fpsToggle','flowToggle','windToggle','currentToggle'])await page.tap('#'+id);
 await page.tap('#continue');await tick(1);
 const pad=await page.locator('#wingPad').boundingBox(),stick=await page.locator('#stick').boundingBox();
 function point(id,rect,y,x=0){
  return {id,x:rect.x+rect.width*(1+x)/2,y:rect.y+rect.height*(1+y)/2};
 }
 const event=async(type,...touchPoints)=>{
   await c.send('Input.dispatchTouchEvent',{type,touchPoints});
   await page.evaluate(()=>layout());
 };
 const left=y=>point(1,pad,y),right=(y,x=0)=>point(2,stick,y,x);
 await event('touchStart',left(.43),right(.6));
 let a=await tick(100);
 console.log('initial',a.back,a.power,a.pitchStick,a.sheeting,a.trimBias,a.trim,a.foilDepth);
 await shot('dual-both');
 assert(a.back>0&&a.back<1&&!a.power&&a.pitchStick<-.6&&a.trim<-.4&&a.trimBias<-.32);
 const pressure=a.back;
 await event('touchMove',left(.43),right(-.6,-.6));
 a=await tick(30);console.log('opposite pitch + steer',a.steer,a.back,a.pitchStick,a.trim,a.trimBias);
 assert(a.back===pressure&&a.steer>0&&a.pitchStick>.6&&a.trim>0);
 await event('touchMove',left(-.56),right(-.6));
 a=await tick(80);console.log('both up',a.power,a.pitchStick,a.sheeting,a.trim,a.trimBias);
 assert(a.power>.5&&!a.back&&a.trim>.3&&a.sheeting<.28);
 await event('touchCancel');a=await tick(26);
 assert(!a.steer&&!a.power&&!a.back&&!a.pitchStick&&a.trimBias>0&&a.trim>0);
 console.log('release',a.trim,a.trimBias,a.pitchStick,a.power,a.back);
 await page.tap('#stance');assert((await tick(60)).flagged);
 await event('touchStart',right(.88));a=await tick(8);
 assert(a.flagged&&!a.back&&!a.power);
 await event('touchEnd');
 await event('touchStart',left(.87));a=await tick(12);
 assert(!a.flagged);
 await size(402,874,16);await tick(1);
 assert(await page.isVisible('#turnDevice'));
 await event('touchEnd');
 await size(...screens[0]);await page.tap('#continue');a=await tick(3);
 assert(!a.pitchStick&&!a.back&&!a.power&&!a.steer);
 await page.tap('#pause');await page.tap('#twoThumbs');await page.tap('#continue');a=await tick(5);
 assert(!await page.isVisible('#wingPad')&&a.pitchStick===undefined);
 // The single stick returns to its own footprint after the two pads disappear.
 const single=await page.locator('#stick').boundingBox();
 assert(single.x>screens[0][0]/2);
 await event('touchStart',point(2,single,.56));a=await tick(36);assert(a.back>.55&&!a.power);await event('touchEnd');
 assert.deepEqual(errors,[]);
 await page.close();
}
runBrowser(run);
