// All checks use the explicit URL first, then PORT, then the local game.
// PW points at an existing Playwright installation.
const {chromium}=require(process.env.PW||'playwright-core');
const site=process.argv[2]||'http://127.0.0.1:'+(process.env.PORT||8538)+'/';

async function runBrowser(check,{mute=true,ignoreBlocklist=true}={}){
  const args=['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal'];
  if(mute)args.unshift('--mute-audio');
  if(ignoreBlocklist)args.push('--ignore-gpu-blocklist');
  try{
    const browser=await chromium.launch({headless:true,args});
    try{await check(browser)}
    finally{await browser.close()}
  }catch(error){
    console.error(error);
    process.exitCode=1;
  }
}

function ridePage(browser,touch,viewport=touch?{width:844,height:390}:{width:1180,height:720}){
  return browser.newPage({viewport,isMobile:touch,hasTouch:touch});
}

// Only seed settings the user can choose. Never inject ride state.
function initialSetup(page,{spot,gear,launch,disableFullscreen=false}){
  return page.addInitScript(({spot,gear,launch,disableFullscreen})=>{
    if(disableFullscreen)Object.defineProperty(document,'fullscreenEnabled',{value:false});
    if(gear)localStorage.setItem('doug.setup.'+spot,JSON.stringify({gear,launch,startOutside:false}));
  },{spot,gear,launch,disableFullscreen});
}

function browserErrors(page,errors=[]){
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
  return errors;
}

// Install before navigation. Tick at the game's 120 Hz in batches matching
// each fixture's original input cadence. The small epsilon avoids rounding
// down an exact tick. Native frames still let touch tests wait for layout.
async function manualClock(page,options={}){
  await page.addInitScript(({maxTicks=20,leadMs=200,epsilonMs=.0001})=>{
    const frame=window.requestAnimationFrame.bind(window);
    window.layout=()=>new Promise(done=>frame(()=>frame(()=>done(true))));
    const queue=[];
    let clock;
    window.requestAnimationFrame=callback=>queue.push(callback);
    window.step=ticks=>{
      clock??=performance.now()+leadMs;
      while(ticks>0){
        const n=Math.min(ticks,maxTicks);
        ticks-=n;
        clock+=1000*n/120+epsilonMs;
        // Callbacks added by a frame run on the next frame.
        for(const callback of queue.splice(0))callback(clock);
      }
      return window.dougTrace.at(-1);
    };
  },options);
  return ticks=>page.evaluate(n=>window.step(n),ticks);
}

// Wasm startup can finish after page load. Timer polling works while the
// manual clock is frozen, including between reloads of the same page.
function waitForTrace(page,polling,timeout){
  return page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling,timeout});
}

module.exports={site,runBrowser,ridePage,initialSetup,browserErrors,manualClock,waitForTrace};
