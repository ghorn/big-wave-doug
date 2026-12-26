// PW=/absolute/path/to/playwright-core node checks/control-modes.cjs http://127.0.0.1:8592/
const assert=require('node:assert/strict');
const {site,runBrowser,manualClock,waitForTrace,initialSetup,browserErrors}=require('./browser.cjs');
assert(['127.0.0.1','localhost'].includes(new URL(site).hostname),'Use an isolated loopback server');
const origin=new URL(site).origin;
const close=(a,b,description)=>assert(Math.abs(Number(a)-Number(b))<1e-7,description);
const signed=(a,b,name)=>assert(a*b<-.035,name+' should reverse on opposite touches: '+JSON.stringify([a,b]));
const fields='t stage end wing wantStand stand caughtAt steer edge pitchStick back power flagFraction bodyStick leanTarget leanError leanRate leanPressure sweepStick rigShift cantStick cant surfStance surfHip waistYaw gap deckG'.split(' ');

async function run(browser,scenario){
  const {mode,spot,side,width,height}=scenario;
  const surf=mode==='feet'||mode==='twist';
  const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const errors=browserErrors(page);
  const loc=id=>page.locator('#'+id);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await initialSetup(page,{disableFullscreen:true});
  if(surf)await page.addInitScript(spot=>{
    localStorage.setItem('doug.setup.'+spot,JSON.stringify({
      gear:'surf',launch:'paddle',startOutside:false,startApproach:false
    }));
  },spot);
  const tick=await manualClock(page,{maxTicks:24,leadMs:4});
  const get=async(n=1)=>{
    await tick(n);
    const row=await page.evaluate(keys=>{
      const a=window.dougTrace.at(-1);
      return {...Object.fromEntries(keys.map(key=>[key,a?.[key]])),
        side:document.body.dataset.boardThumb,mode:document.body.dataset.thumbs,
        active:['stick','wingPad'].map(id=>document.getElementById(id).classList.contains('tracking'))};
    },fields);
    assert(row.t&&!row.end,JSON.stringify(row));
    return row;
  };
  const cdp=await page.context().newCDPSession(page);
  const touch=async(type,...touchPoints)=>{
    await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    await page.evaluate(()=>layout());
  };
  const pad=async(id,number)=>{
    const r=await loc(id).boundingBox();
    assert(r,id+' must be visible');
    return {center:r.x+r.width/2,point:(x,y)=>({id:number,x:r.x+r.width*(1+x)/2,y:r.y+r.height*(1+y)/2})};
  };
  try{
    const url=new URL(site);
    url.search=new URLSearchParams({trace:'1',spot,surfer:surf?'Uncle Doug':'Old Fat Laird'});
    await page.goto(url.href);await waitForTrace(page,50,12000);
    await tick(16);await loc('start').tap();await tick(2);
    await loc('pause').tap();await tick(1);
    assert.equal(await loc('twoThumbs').getAttribute('aria-pressed'),'false');
    await loc('twoThumbs').tap();await loc('thumbMode').selectOption(mode);
    await loc('continue').tap();await tick(2);
    if(surf){
      assert(!(await loc('wingPad').isVisible()),'Prone retains the original single paddle');
      const paddle=await pad('stick',10);
      await touch('touchStart',paddle.point(0,-.78));await tick(616);
      const caught=await get();
      assert(caught.caughtAt&&caught.power&&!caught.surfStance,'Normal one-thumb paddle reaches capture');
      await touch('touchEnd');await loc('stance').tap();await tick(190);
    }
    const ready=await get();
    assert.equal(ready.mode,mode);
    assert.equal(ready.side,side);
    const board=await pad('stick',11),rear=await pad('wingPad',12);
    assert.equal(board.center<rear.center,side==='left');
    const drive=(type,bx,by,rx,ry)=>touch(type,board.point(bx,by),rear.point(rx,ry));
    let a,b,c,d;
    if(surf){
      // Reverse only rear X. The sampled steer is the front input.
      await drive('touchStart',-.55,.41,-.55,-.44);a=await get(21);
      await drive('touchMove',-.55,.41,.59,-.44);b=await get(45);
      assert(a.active.every(Boolean)&&b.active.every(Boolean));
      close(a.surfStance.frontRail,b.surfStance.frontRail,'isolated rear X front X stable');
      close(a.surfStance.frontDrive,b.surfStance.frontDrive,'isolated rear X front Y stable');
      close(a.surfStance.rearDrive,b.surfStance.rearDrive,'isolated rear X rear Y stable');
      signed(a.surfStance.rearRail,b.surfStance.rearRail,'rear pad X');
      if(mode==='feet'){
        signed(a.surfStance.rail,b.surfStance.rail,'feet signed pressure resultant');
        assert(a.edge>.06&&b.edge<-.03,'Feet reversal reaches actual board bank '+JSON.stringify([a.edge,b.edge]));
      }else{
        close(a.surfStance.rail,b.surfStance.rail,'twist rear X does not override front rail');
        assert(Math.abs(a.waistYaw-b.waistYaw)>.30,'twist rear X changes actual waist yaw');
      }
      await drive('touchMove',.55,-.41,.59,.44);c=await get(9);
      signed(a.surfStance.frontRail,c.surfStance.frontRail,'front pad X');
      signed(a.surfStance.frontDrive,c.surfStance.frontDrive,'front pad Y');
      signed(a.surfStance.rearDrive,c.surfStance.rearDrive,'rear pad Y');
      assert(c.surfHip<a.surfHip,'Rear pad flex changes actual hip state');
    }else{
      await drive('touchStart',-.54,-.43,0,.43);a=await get(8);
      await drive('touchMove',.54,-.43,0,.43);b=await get(8);
      assert(a.active.every(Boolean)&&b.active.every(Boolean));
      signed(a.steer,b.steer,'board pad X');
      close(a.pitchStick,b.pitchStick,'board X leaves pitch');
      close(a.back,b.back,'board X leaves sheet');
      await drive('touchMove',0,.43,0,-.43);c=await get(9);
      signed(a.pitchStick,c.pitchStick,'board pad Y');
      assert(a.back>.3&&c.power>.3&&!c.back,'rear pad Y spans pull and ease');
      await drive('touchMove',0,0,.62,.40);const right=await get(48);
      await drive('touchMove',0,0,-.62,.40);const left=await get(53);
      assert(right.active.every(Boolean)&&left.active.every(Boolean));
      close(right.back,left.back,'rear X leaves sheet');
      close(right.pitchStick,left.pitchStick,'rear X leaves board pitch');
      if(mode==='assist'){
        signed(right.cantStick,left.cantStick,'assist rear cant input');
        assert(right.cant*left.cant<0&&Math.abs(right.cant-left.cant)>.015,'assist rear X reverses physical cant');
        assert(right.bodyStick===undefined&&right.sweepStick===undefined);
      }else if(mode==='lean'){
        signed(right.bodyStick,left.bodyStick,'lean rear X');
        assert((left.leanTarget-right.leanTarget)*(left.bodyStick-right.bodyStick)>0.003,
          'lean target responds to rear X in the commanded direction '+JSON.stringify([right.leanTarget,left.leanTarget]));
        // During the reversal the body can pass its starting position
        // at 53 ticks. Require velocity toward the new target there,
        // then real displacement in that direction over a one-second hold.
        assert(left.leanRate*left.bodyStick>0,'torso reverses under the new ankle load');
        const held=await get(67);
        assert((held.leanError-right.leanError)*Math.sign(left.bodyStick)>.04,
          'rear X moves the body by more than 4 cm toward the new side');
        close(held.back,left.back,'rear X hold leaves sheet');
        close(held.pitchStick,left.pitchStick,'rear X hold leaves board pitch');
      }else{
        signed(right.sweepStick,left.sweepStick,'sweep rear X');
        assert(right.rigShift*left.rigShift<0&&Math.abs(right.rigShift-left.rigShift)>.040,'sweep rear X reverses actual rig displacement');
      }
      d={right,left};
    }
    await touch('touchEnd');const reset=await get(4);
    assert(!reset.active.some(Boolean)&&!reset.steer&&!reset.back&&!reset.pitchStick,'Both touch owners and inputs release');
    if(reset.surfStance)assert(!reset.surfStance.rail&&!reset.surfStance.trim);
    if(mode==='assist')assert(!reset.cantStick);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({scenario,first:a,second:b,third:c,rearX:d,reset}));
  }finally{await page.close();}
}
runBrowser(async browser=>{
  const scenarios=[];
  for(const mode of ['assist','lean','sweep']){
    scenarios.push({mode,spot:'crissy',side:'left',width:568,height:265});
    scenarios.push({mode,spot:'third',side:'right',width:852,height:393});
  }
  for(const mode of ['feet','twist'])scenarios.push({mode,spot:'wedge',side:'right',width:740,height:280});
  for(const scenario of scenarios){
    if(process.env.MODE&&process.env.MODE!==scenario.mode)continue;
    if(process.env.SPOT&&process.env.SPOT!==scenario.spot)continue;
    await run(browser,scenario);
  }
});
