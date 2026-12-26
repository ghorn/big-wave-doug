const assert=require('node:assert/strict');
const fs=require('node:fs');
const {site:url,runBrowser,manualClock,initialSetup,waitForTrace,browserErrors}=require('./browser.cjs');
const origin=new URL(url).origin;
assert(['127.0.0.1','localhost'].includes(new URL(url).hostname),'Use isolated loopback');
const settings=new URL(url);
settings.search=new URLSearchParams({trace:'1',spot:'third',surfer:'Uncle Doug'});
const px=(x,y,id)=>({x,y,id,radiusX:4,radiusY:4});
const near=(actual,expected,label)=>assert(Math.abs(actual-expected)<1e-6,label+' '+actual+' / '+expected);

async function check(browser){
 const page=await browser.newPage({
   viewport:{width:852,height:393},isMobile:true,hasTouch:true,serviceWorkers:'block'
 });
 const errors=browserErrors(page);
 await initialSetup(page,{disableFullscreen:true});
 const tick=await manualClock(page,{maxTicks:16,leadMs:4});
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await page.addInitScript(()=>{
   window.jibeTouchEvents=[];
   for(const name of ['pointerdown','pointerup','pointercancel','gotpointercapture','lostpointercapture']){
     addEventListener(name,event=>{
       const pad=event.target.closest?.('#stick,#wingPad');
       if(event.pointerType==='touch'&&pad)jibeTouchEvents.push({name,id:event.pointerId,pad:pad.id});
     },true);
   }
 });
 await page.goto(settings.href);
 await waitForTrace(page,40,12000);
 await tick(10);await page.locator('#start').tap();
 await tick(3);await page.locator('#pause').tap();await tick(2);
 const enabled=page.locator('#twoThumbs');
 assert(await enabled.isVisible(),'Two thumbs must be exposed via Pause');
 if(await enabled.getAttribute('aria-pressed')!=='true')await enabled.tap();
 assert.equal(await enabled.getAttribute('aria-pressed'),'true');
 await page.locator('#continue').tap();await tick(2);
 assert(await page.locator('#wingPad').isVisible());

 const cdp=await page.context().newCDPSession(page);
 const touch=async(type,...touchPoints)=>{
   await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
   await page.evaluate(()=>layout());
 };
 const box=async id=>{
   const a=await page.locator('#'+id).boundingBox();
   return {x:a.x+a.width/2,y:a.y+a.height/2,r:a.height/2};
 };
 const watch=()=>page.evaluate(()=>{
   const row=window.dougTrace.at(-1);
   if(!row)return null;
   const {t,hand,footSide,wingSide,pitchStick,cantStick,cant,back,power,steer,turn,speed,end,wing}=row;
   return {t,hand,footSide,wingSide,pitchStick,cantStick,cant,back,power,steer,turn,speed,end,wing,
     assigned:document.body.dataset.boardThumb,
     mode:document.body.dataset.mode,pending:document.body.hasAttribute('data-board-thumb-pending'),
     active:['stick','wingPad'].map(id=>document.getElementById(id).classList.contains('tracking'))};
 });
 const capturedOwners=()=>page.evaluate(()=>{
   const pads=['stick','wingPad'].map(id=>document.getElementById(id));
   return window.jibeTouchEvents.filter(e=>e.name==='pointerdown').map(e=>({
     id:e.id,owner:pads.find(pad=>pad.hasPointerCapture(e.id))?.id??null
   }));
 });
 const owners=rows=>rows.map(row=>row.owner);
 const advance=async n=>{await tick(n);const s=await watch();assert(s?.wing&&s.mode==='play'&&!s.end,JSON.stringify(s));return s};
 const center=await box('stick'),rear=await box('wingPad');
 const initial=await advance(1);
 assert.equal(initial.assigned,initial.footSide*initial.hand>0?'right':'left');
 assert.equal(initial.assigned,'right','Third Avenue Channel Reach starts with right foot forward');
 let frontPoint=px(center.x,center.y,11);
 let rearPoint=px(rear.x,rear.y+.53*rear.r,22);
 await touch('touchStart',frontPoint);
 await touch('touchStart',frontPoint,rearPoint);
 let now=await advance(2);
 assert.deepEqual(now.active,[true,true]);
 assert.deepEqual(owners(await capturedOwners()),['stick','wingPad']);
 assert(now.back>.6&&now.back<.85,'fractional rear-thumb pressure');
 assert.equal(now.steer,0);
 while(now.t<3)now=await advance(16);
 const frameEvents=[];
 const shot=async name=>{
   if(process.env.CAPTURES){
     fs.mkdirSync(process.env.CAPTURES,{recursive:true});
     await page.screenshot({path:process.env.CAPTURES+'/'+name+'.jpg',quality:90});
   }
 };
 async function turn(direction,goal,number){
   const start=await watch(),initialPoint=frontPoint;
   const role=await box('stick');
   frontPoint={...initialPoint,x:initialPoint.x-.57*role.r*direction};
   await touch('touchMove',frontPoint,rearPoint);
   let current=await advance(2);
   assert(Math.sign(current.steer)===direction,'front thumb actually steers toward requested jibe');
   assert(current.back>.6);
   for(let i=0;current.wingSide!==goal&&i<60;i++)current=await advance(12);
   assert.equal(current.wingSide,goal,'actual wing side changed on the jibe');
   const hands=current;
   assert.equal(hands.assigned,start.assigned,'hand exchange alone must not move the controls');
   assert(Math.cos(hands.turn+8*Math.PI/180)>0,'registered pass is downwind');
   frontPoint=initialPoint;
   await touch('touchMove',frontPoint,rearPoint);
   current=await advance(1);
   assert.equal(current.steer,0);
   const nextSide=goal*current.hand>0?'right':'left';
   let before=current;
   for(let i=0;current.assigned!==nextSide&&i<65;i++){
     before=current;
     current=await advance(12);
     if(Math.abs(current.footSide)<1-1e-6)assert.equal(current.assigned,start.assigned);
   }
   assert.equal(current.assigned,nextSide,'settled feet activate the new thumb assignment');
   assert(Math.abs(current.footSide-goal)<1e-6);
   assert.deepEqual(current.active,[true,true]);
   assert(!current.pending,'both held thumbs must exchange immediately');
   const channels=['steer','pitchStick','back','power'];
   for(const k of channels)near(current[k],before[k],k+' through held exchange');
   const steps=await page.evaluate(([from,to,keys])=>window.dougTrace.filter(
     r=>r.t>=from-1e-9&&r.t<=to+1e-9).map(row=>keys.map(key=>row[key])),
     [before.t,current.t,channels]);
   assert(steps.length>=2);
   for(const row of steps)steps[0].forEach((expected,i)=>near(row[i],expected,channels[i]+' at every swap physics tick'));
   const captured=await capturedOwners();
   assert.deepEqual(owners(captured),number===1?['wingPad','stick']:['stick','wingPad']);
   await shot('jibe-'+number+'-'+nextSide);
   [frontPoint,rearPoint]=[rearPoint,frontPoint];
   // Deliver another contact frame so Chromium flushes the capture events.
   // The same physical coordinates must produce the same role pressures.
   await touch('touchMove',frontPoint,rearPoint);
   const stable=await advance(1);
   for(const k of ['steer','pitchStick','back','power'])near(stable[k],current[k],k+' after capture transfer');
   frameEvents.push({start,hands,before,switched:current,stable,captured,continuityTicks:steps.length});
   return stable;
 }
 await turn(1,-1,1);
 const back=await turn(-1,1,2);
 assert.equal(back.assigned,initial.assigned);
 // On the returned tack, exercise the board's Y and wing's X/Y with
 // the still-held contacts rather than taking a shortcut via keyboard.
 const boardBox=await box('stick'),wingBox=await box('wingPad');
 await touch('touchMove', {...frontPoint,y:frontPoint.y-.39*boardBox.r},
   {...rearPoint,x:rearPoint.x+.56*wingBox.r,y:rearPoint.y-.30*wingBox.r});
 const inputs=await advance(2);
 assert(inputs.pitchStick>.15,'front physical thumb controls deck pitch after return');
 assert(inputs.back<back.back,'rear physical thumb eases sheet after return');
 const wingGripX=await page.locator('#wingPad .stickGrip').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41);
 assert(wingGripX>3&&inputs.cantStick>.25&&inputs.cant>0,'rear X tips the rig toward lift after the second exchange');
 await touch('touchEnd');
 const released=await advance(2);
 assert.deepEqual(released.active,[false,false]);
 assert(released.back===false||released.back===0);
 assert.equal(released.steer,0);
 near(released.cantStick,0,'released wing cant');
 near(released.pitchStick,0,'released board pitch');
 const captures=await page.evaluate(()=>window.jibeTouchEvents);
 const downs=captures.filter(r=>r.name==='pointerdown');
 const grabs=captures.filter(r=>r.name==='gotpointercapture');
 assert.equal(downs.length,2,'only the two original physical touches');
 assert.equal(new Set(grabs.map(r=>r.id)).size,2);
 assert.deepEqual(owners(await capturedOwners()),[null,null]);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({initial,frameEvents,inputs,wingGripX,released,captures},null,2));
 await page.close();
}
runBrowser(check);
