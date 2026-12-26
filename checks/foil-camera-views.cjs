const assert=require('node:assert/strict');
const {readFileSync,mkdirSync}=require('node:fs');
const {join}=require('node:path');
const {site,runBrowser,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');

const origin=new URL(site).origin;
assert(['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname),'use a staging server on loopback');
const targetCamera=join(__dirname,'../camera.js');
const baseCamera=process.env.CAMERA_BASE;
const captures=process.env.CAPTURES;
if(captures)mkdirSync(captures,{recursive:true});

function cameraReceipt(file){
  const source=readFileSync(file,'utf8')
    .replace('export function ridingCamera(','function originalRidingCamera(')
    .replace('export function clearSight(','function originalClearSight(');
  // Instrument the final camera only. Rendering, timing and physics still
  // use the normal camera, hull and obstruction code.
  return source+`
let tracking=null;
export function ridingCamera(camera,waterAt){
  const apply=originalRidingCamera(camera,waterAt);
  return (s,mode,dt,p,side)=>{
    tracking=p.clone();
    return apply(s,mode,dt,p,side);
  };
}
export function clearSight(camera,limit){
  const apply=originalClearSight(camera,limit);
  return (s,mode,dt,chest)=>{
    apply(s,mode,dt,chest);
    camera.updateMatrixWorld();
    const eye=camera.position,board=tracking.clone().project(camera);
    const flat=Math.hypot(eye.x-tracking.x,eye.z-tracking.z);
    window.foilView={mode,eye:eye.toArray(),tracking:tracking.toArray(),board:board.toArray(),fov:camera.fov,
      elevation:Math.atan2(eye.y-tracking.y,flat)*180/Math.PI};
  };
}`;
}
const routes=[
  {name:'crissy-wing',spot:'crissy',gear:'wing',launch:'sail',frames:[
    [38,1,'surface-chase'],[520,1,'flight-chase'],[521,2,'flight-shoulder'],
    [522,3,'flight-reverse'],[523,4,'flight-swell'],[524,0,'flight-wide']
  ]},
  {name:'third-open-foil',spot:'third',gear:'foil',launch:'tow',frames:[
    [42,1,'surface-chase'],[840,1,'flight-chase'],[841,2,'flight-shoulder'],
    [842,3,'flight-swell'],[843,0,'flight-wide']
  ]},
  {name:'jaws-surf-foil',spot:'jaws',gear:'foil',launch:'tow',frames:[
    [42,1,'surface-chase'],[835,1,'face-chase'],[836,2,'face-shoulder'],
    [837,3,'face-waterline'],[838,4,'face-aerial'],[839,0,'face-wide']
  ]},
  {name:'blacks-surf-foil',spot:'blacks',gear:'foil',launch:'tow',frames:[
    [835,1,'touchdown-chase'],[1200,1,'flight-chase'],[1201,2,'flight-shoulder'],
    [1202,3,'flight-waterline'],[1203,4,'flight-aerial'],[1204,0,'flight-wide']
  ]}
];
async function run(browser,route,variant,file){
  const portrait=process.env.PORTRAIT==='1',viewport=portrait?{width:430,height:760}:{width:1180,height:720};
  const context=await browser.newContext({viewport,serviceWorkers:'block'});
  const page=await context.newPage(),errors=browserErrors(page),blocked=[];
  const receipt=cameraReceipt(file);
  await context.route('**/*',r=>{
    const address=new URL(r.request().url());
    if(address.origin!==origin){blocked.push(address.origin);return r.abort('blockedbyclient');}
    if(address.pathname.endsWith('/camera.js'))return r.fulfill({contentType:'application/javascript',body:receipt});
    return r.continue();
  });
  const tick=await manualClock(page,{maxTicks:24,leadMs:100});
  await initialSetup(page,{spot:route.spot,gear:route.gear,launch:route.launch,disableFullscreen:true});
  const url=new URL(site);
  url.search='?trace&spot='+route.spot+'&surfer=Uncle%20Doug';
  try{
    await page.goto(url.href);
    await waitForTrace(page,32,20000);
    await tick(1);
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('body').getAttribute('data-mode'),'play');
    if(route.gear==='wing')await page.keyboard.down('ArrowDown');
    let elapsed=0,mode=1,released=false;
    const rows=[];
    for(const [step,view,label] of route.frames){
      if(route.launch==='tow'&&!released&&step>720){
        await tick(720-elapsed);
        await page.keyboard.press('Space');
        elapsed=720;
        released=true;
      }
      while(mode!==view){
        await page.keyboard.press('KeyC');
        mode=(mode+1)%(route.name==='third-open-foil'?4:5);
      }
      const s=await tick(step-elapsed);
      elapsed=step;
      assert(s?.foil&&!s.end,JSON.stringify({route:route.name,label,end:s?.end}));
      const frame=await page.evaluate(()=>window.foilView);
      assert.equal(frame.mode,view);
      assert(frame.eye.every(Number.isFinite)&&Number.isFinite(frame.fov));
      assert(Math.abs(frame.board[0])<1&&Math.abs(frame.board[1])<1,'tracked board offscreen');
      const {t,x,y,z,gap,sink,foilWet,foilDepth,stand,flagged,rope,power,back}=s;
      const state={t,x,y,z,gap,sink,foilWet,foilDepth,stand,flagged,rope:!!rope,power,back};
      rows.push({label,frame,state});
      if(captures)await page.screenshot({path:join(captures,`${route.name}-${label}-${variant}${portrait?'-portrait':''}.jpg`),quality:90});
    }
    if(route.gear==='wing')await page.keyboard.up('ArrowDown');
    assert.deepEqual(errors,[]);
    assert.deepEqual(blocked,[]);
    return rows;
  }finally{await context.close()}
}

runBrowser(async browser=>{
  for(const route of routes.filter(r=>new RegExp(process.env.ROUTES??'.').test(r.name))){
    const after=await run(browser,route,'low',targetCamera);
    if(!baseCamera){
      console.log(JSON.stringify({route:route.name,after}));
      continue;
    }
    const before=await run(browser,route,'stock',baseCamera);
    assert.deepEqual(after.map(r=>r.state),before.map(r=>r.state),'camera must leave matched ride dynamics identical');
    for(const [i,r] of after.entries()){
      if(r.label.endsWith('aerial'))assert.deepEqual(r.frame,before[i].frame,'keep the separate aerial camera');
      if(r.label.endsWith('chase'))assert(r.frame.elevation<=before[i].frame.elevation+1e-8);
    }
    console.log(JSON.stringify({route:route.name,before,after}));
  }
});
