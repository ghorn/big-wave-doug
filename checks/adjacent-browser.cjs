const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

const reference=fs.readFileSync(path.resolve(__dirname,'../display.js'),'utf8')
  .replace("import {adjacentRides} from './adjacent-rides.js';\n",'')
  .replace(/^  const adjacent=adjacentRides.*\n/m,'')
  .replace('adjacent?.(s,p,camera);','')
  .replace('    adjacent?.(s,p,camera);\n','');
const paths=(process.env.MODES??'reference,disabled,setup,enabled,forcedOff').split(',');
const rows=[];
async function trial(browser,spot,mode){
  const page=await ridePage(browser,false,{width:1100,height:690});
  const errors=browserErrors(page);
  const fetched=[];
  page.on('request',r=>fetched.push(r.url()));
  if(mode==='reference')await page.route(/\/display\.js(?:\?|$)/,r=>r.fulfill({body:reference,contentType:'text/javascript'}));
  await page.addInitScript(()=>{
    let random=43;
    Math.random=()=>((random=(Math.imul(1664525,random)+1013904223)>>>0)/2**32);
  });
  await initialSetup(page,{disableFullscreen:true,spot});await page.addInitScript(({spot,mode})=>localStorage.setItem('doug.setup.'+spot,JSON.stringify({gear:'surf',launch:'paddle',startOutside:false,neighbors:mode==='setup'||mode==='forcedOff'})),{spot,mode});
  const tick=await manualClock(page,{maxTicks:18,epsilonMs:.00001});
  const override=mode==='enabled'?'&lineupRides=always':mode==='forcedOff'?'&lineupRides=off':'';
  await page.goto(site+'?trace&spot='+spot+override);
  await waitForTrace(page,25,10000);
  await page.evaluate(async()=>{
    const T=await import('/vendor/three.module.min.js');
    let scene,camera;
    const update=T.Scene.prototype.updateMatrixWorld;
    T.Scene.prototype.updateMatrixWorld=function(force){
      scene=this;
      return update.call(this,force);
    };
    const cameraUpdate=T.PerspectiveCamera.prototype.updateMatrixWorld;
    T.PerspectiveCamera.prototype.updateMatrixWorld=function(force){
      camera=this;
      return cameraUpdate.call(this,force);
    };
    window.readAdjacent=()=>{
      const model=scene?.getObjectByName('Adjacent surfer');
      if(!model?.visible)return null;
      const ndc=model.position.clone().add(new T.Vector3(0,.9,0)).project(camera).toArray();
      const trail=scene.getObjectByName('Adjacent surf trail');
      return {phase:model.userData.takePhase,stand:model.userData.stand,fade:model.userData.fade,
        position:model.position.toArray(),trail:trail?.visible?trail.geometry.drawRange.count:0,ndc};
    };
  });
  await tick(42);
  assert.equal(await page.evaluate(()=>window.readAdjacent()),null);
  await page.keyboard.press('Enter');
  for(let i=0;i<+(process.env.VIEW??'1');i++)await page.keyboard.press('c');
  await page.keyboard.down('ArrowUp');
  const activity=[];
  let bestShot=Infinity,popped=false,steering=false;
  for(let frame=0;frame<66;frame++){
    const p=await tick(24);
    const state=await page.evaluate(()=>window.readAdjacent());
    if(state){
      const shown=state.ndc.every(x=>Math.abs(x)<1);
      activity.push({...state,shown,t:p.t,frame});
      const score=Math.hypot(state.ndc[0],(state.ndc[1]-.07)*1.2);
      if(!process.env.FRAME&&shown&&state.stand>.94&&score<bestShot-.1&&process.env.CAPTURES){
        bestShot=score;
        await page.screenshot({path:path.join(process.env.CAPTURES,spot+'-v'+(process.env.VIEW??'1')+'-standing.png')});
      }
    }
    if(process.env.CAPTURES&&process.env.FRAME&&frame===+process.env.FRAME)
      await page.screenshot({path:path.join(process.env.CAPTURES,spot+'-v'+(process.env.VIEW??'1')+'-'+mode+'.png')});
    if(p?.end)break;
    if(process.env.SURF&&p?.caughtAt){
      if(!popped){
        await page.keyboard.press('Space');
        await page.keyboard.up('ArrowUp');
        popped=true;
      }
      const carve=p.stand>.25&&p.turn<-.35;
      if(carve!==steering){
        const key=p.hand<0?'ArrowRight':'ArrowLeft';
        if(carve)await page.keyboard.down(key);else await page.keyboard.up(key);
        steering=carve;
      }
    }
  }
  await page.keyboard.up('ArrowUp');
  const trace=await page.evaluate(()=>JSON.stringify(window.dougTrace));
  const d=JSON.parse(trace);
  assert(d.length>875);
  let replay=null;
  if(mode==='setup'){
    await page.locator('#pause').click();
    await page.locator('#reviewRide').click();
    await tick(2);
    const target=activity.find(a=>a.stand>.94&&a.fade>.30);
    assert(target,'No eligible replay pose: '+activity.length+' samples');
    const at=Math.round(target.t*120);
    const seek=async t=>{
      await page.locator('#replaySeek').evaluate((e,t)=>{e.value=t;e.dispatchEvent(new Event('input'));},t);
      await tick(2);
      return page.evaluate(()=>window.readAdjacent());
    };
    const first=await seek(at);
    await seek(15);
    await seek(Math.min(d.length-1,at+360));
    const again=await seek(at);
    assert(first&&again);
    const keep=({phase,stand,position})=>({phase,stand,position});
    assert.deepEqual(keep(again),keep(first));
    assert(Math.abs(first.fade-again.fade)<1e-6);
    replay={at,first:keep(first),fade:first.fade};
  }
  assert.deepEqual(errors,[]);
  const row={spot,mode,ticks:d.length,end:d.at(-1).end,
    trace:crypto.createHash('sha256').update(trace).digest('hex'),
    downloaded:fetched.some(url=>new URL(url).pathname.endsWith('/adjacent-takes.js')),
    standingDraws:activity.filter(x=>x.stand>.94).length,
    standingInFrame:activity.filter(x=>x.stand>.94&&x.shown).length,
    replay,maxTrail:Math.max(0,...activity.map(p=>p.trail)),activity};
  await page.close();
  return row;
}
runBrowser(async browser=>{
  for(const spot of (process.env.SPOTS??'pipeline').split(',')){
    const trials=[];
    for(const mode of paths)trials.push(await trial(browser,spot,mode));
    for(const trial of trials){
      assert.equal(trial.trace,trials[0].trace);
      if(trial.mode==='setup'||trial.mode==='enabled'){
        assert(trial.downloaded&&trial.standingDraws>=3&&trial.maxTrail>0);
        assert(trial.activity.some(p=>p.fade>0&&p.fade<.99));
      }else assert(!trial.downloaded&&trial.activity.length===0);
    }
    rows.push(...trials);
    console.log(trials.map(({activity,...r})=>r));
  }
  if(process.env.REPORT)fs.writeFileSync(process.env.REPORT,JSON.stringify(rows,null,2)+'\n');
});
