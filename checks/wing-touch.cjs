// PW=/path/to/playwright-core node checks/wing-touch.cjs http://127.0.0.1:8542/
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
 const tick=n=>page.evaluate(n=>{
   const a=window.step(n);
   if(a)return {t:a.t,sheet:a.sheeting,hand:a.handPull,force:a.handForce,pump:a.pumpPower,
     flagged:a.flagged,steer:a.steer,back:a.back,power:a.power,end:a.end};
 },n);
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
 await shot('wing-neutral');
 for(const [w,h,x] of screens){
   await size(w,h,x);await tick(1);
   const issues=await page.evaluate(()=>{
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
       const items=['#foilAltitude','.stats','#readout','#speedTarget','.windDial','.windReading','#lieDown',feedback,'nav','#gps','#bearing','#stance','#stick','#warning'];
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
       for(const s of ['#lieDown',...touchGauge,'#rideSetup']){
         const r=rect(s),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
         if(!e?.closest(s))bad.push(s+' unreachable');
       }
     }
     setGPS(false);
     // A vertical stack can extend down the left edge. The horizontal strip
     // must still lie above the rider, or in the gap between the thumb pads.
     const hull=rect('.ridePanel'),wind=rect('#trimPanel'),height=rect('#foilAltitude');
     const above=hull.bottom<=innerHeight*(innerHeight>=375?.34:.46);
     if(!above&&hull.right>innerWidth/3)bad.push('stats cover wing');
     if(!height.width||height.right>innerWidth/3)bad.push('missing or intrusive foil altitude');
     const inGap=wind.top>=innerHeight*.72&&wind.left>=rect('#stance').right+5&&
       wind.right<=rect('#stick').left-5;
     const side=wind.right<=innerWidth*.425;
     const upperLeft=wind.bottom<=innerHeight*.44&&wind.right<=innerWidth*.46;
     if(!inGap&&!side&&!upperLeft)bad.push('wind overlaps rider corridor');
     if(wide){
       for(const mode of ['pull','work','upwind']){
         const graph=rect(`#wingFeedback [data-feedback-plot=${mode}]`);
         if(graph.width<125||graph.height<32)bad.push('unreadable '+mode);
       }
     }else if(rect('#powerGauge canvas').width<100)bad.push('unreadable graph');
     for(const id of ['#rideSetup','#lieDown',...touchGauge]){
       if(rect(id).height<(id==='#rideSetup'?30:40))bad.push(id+' tap height');
     }
     for(const id of ['#rideBreak','#rideSurfer','#speed','#height',...(wide?[]:['#vmg']),'#waterSpeed','#foilEstimate',
       '#planeEstimate','#phase','#foilDepth','#sheetBar','#windSpeed','#sheetValue']){
       if(!rect(id).width||!rect(id).height)bad.push('missing '+id);
     }
     return [...new Set(bad)];
   });
   if(issues.length)errors.push([w,h,issues]);
   if([568,667,812,844,932].includes(w))await shot('wing-'+w+'x'+h);
 }
 console.log('landscape',screens.length,'sizes, GPS open and closed',errors);
 await size(...screens[0]);await tick(1);
 const box=await page.locator('#stick').boundingBox();
 let active=false;
 async function drag(y,x=0){
   const point={id:1,x:box.x+box.width*(1+x)/2,y:box.y+box.height*(1+y)/2};
   await c.send('Input.dispatchTouchEvent',{type:active?'touchMove':'touchStart',touchPoints:[point]});
   active=true;await page.evaluate(()=>layout());
 }
 const release=async type=>{await c.send('Input.dispatchTouchEvent',{type,touchPoints:[]});active=false;await page.evaluate(()=>layout())};
 const rows=[];
 for(const y of [0,.23,.33,.43,.53,.63,.78,.43,0,-.28,-.43,-.58,-.78]){
   await drag(y);
   const a=await tick(168);
   rows.push({y,sheet:+a.sheet.toFixed(3),hand:+a.hand.toFixed(3),pull:Math.round(a.force)});
   assert(!a.end&&!a.flagged&&Math.abs(a.pump)<1);
   assert.equal(await page.textContent('#sheetValue'),Math.round(a.sheet*100)+'%');
   if(y===.53)await shot('wing-partial');
 }
 console.table(rows);
 assert(Math.abs(rows[0].sheet-.63)<.01&&rows[6].sheet>.99&&rows[12].sheet<.01);
 for(let i=1;i<rows.length;i++)assert((rows[i].sheet-rows[i-1].sheet)*(i<=6?1:-1)>.01);
 assert(Math.abs(rows[7].sheet-rows[3].sheet)<.01);
 await drag(.43);const straight=await tick(144);
 await drag(.43,-.75);const turn=await tick(12);
 assert(turn.steer>0&&turn.back===straight.back&&Math.abs(turn.sheet-straight.sheet)<.005);
 await release('touchCancel');const canceled=await tick(1);
 assert(!canceled.steer&&!canceled.power&&!canceled.back);
 for(const mode of ['Work','Upwind','Pull']){
   await page.tap('#powerGauge');await tick(5);
   assert((await page.getAttribute('#powerGauge','aria-label')).startsWith(mode));
 }
 await drag(.53);await tick(15);
 await size(402,874,16);
 assert(await page.isVisible('#turnDevice'));
 const paused=await tick(1);await shot('wing-portrait');
 assert.equal((await tick(60)).t,paused.t);
 // Rotation clears the game's pointer owner. Lift the emulated thumb too,
 // so the next drag starts with a fresh contact inside the stick.
 await release('touchEnd');
 await size(...screens[0]);await page.tap('#continue');const resumed=await tick(1);
 assert(!resumed.steer&&!resumed.power&&!resumed.back);
 await drag(0);
 await drag(-.96,.85);const diagonal=await tick(2);
 assert(!diagonal.flagged&&diagonal.steer<0&&diagonal.power===1,'a diagonal should stay eased');
 await drag(-.97);const eased=await tick(132);
 assert(!eased.flagged&&eased.sheet<.01&&eased.power===1);
 await drag(-.82);await drag(-.96);assert(!(await tick(30)).flagged);
 await release('touchEnd');assert(!(await tick(40)).flagged);
 assert.equal(await page.innerText('#stanceAction'),'Flag wing');
 await page.tap('#stance');assert((await tick(90)).flagged);
 assert.equal(await page.innerText('#stanceAction'),'Grab wing');
 await drag(.88);const grip=await tick(150);await release('touchEnd');
 assert(!grip.flagged&&grip.sheet>.98);
 console.log('Touch Ease, diagonal, full Up Ease, tap to flag and Down regrip passed');
 assert.deepEqual(errors,[]);
 console.log('Sheet ramp, steady pull, diagonal, cancel, gauge modes, rotation pause and resume passed');
}
runBrowser(run,{mute:false});
