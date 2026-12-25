// Opt in through the same menu on a compact touch viewport and desktop.
const {site,runBrowser,ridePage,initialSetup,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  for(const [spot,rider,touch] of [['pipeline','Old Fat Laird',true],['blacks','Fabriel',false]]){
    const page=await ridePage(browser,touch,touch?{width:568,height:265}:{width:960,height:540});
    const tick=await manualClock(page,{maxTicks:24,leadMs:240}),k=page.keyboard;
    const shot=name=>process.env.CAPTURES?page.screenshot({path:process.env.CAPTURES+'/interval-'+spot+'-'+name+'.jpg',quality:90}):null;
    const hit=q=>touch?page.tap(q,{timeout:5000}):page.click(q,{timeout:5000});
    const errors=browserErrors(page);
    await initialSetup(page,{spot,gear:'surf',launch:'paddle',disableFullscreen:true});
    await page.goto(site+'?trace&spot='+spot+'&surfer='+encodeURIComponent(rider));
    await waitForTrace(page,32,20000);
    await page.evaluate(async()=>{
      const T=await import('/vendor/three.module.min.js');
      let scene;
      const update=T.Scene.prototype.updateMatrixWorld;
      T.Scene.prototype.updateMatrixWorld=function(force){scene=this;return update.call(this,force)};
      window.shoulder=()=>{
        const group=scene?.getObjectByName('Adjacent surfer');
        return group?.visible?group.userData.rider:null;
      };
    });
    await tick(48);await hit('#openSetup');await hit('[data-menu=launch]');
    assert(!await page.isVisible('#variedSets'));
    await hit('#waveSets');await hit('#variedSets');await hit('#neighbors');
    await shot('menu');
    for(const id of ['waveSets','variedSets','neighbors']){
      const q='#'+id;
      assert(await page.isChecked(q));
      assert(await page.locator(q).evaluate(e=>{
        const r=e.parentElement.getBoundingClientRect();
        return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&e.parentElement.scrollWidth<=r.width+1;
      }),id);
    }
    if(!touch)await hit('#variedSets');
    await hit('#setupBack');await hit('#confirmBreak');await tick(24);await hit('#start');
    let n=0;
    const neighbors=new Map();
    const advance=async t=>{
      let p;
      while(n<t){
        const step=Math.min(48,t-n);
        p=await tick(step);n+=step;
        const rider=await page.evaluate(()=>window.shoulder());
        if(rider!=null&&!neighbors.has(p.member)){
          neighbors.set(p.member,rider);
          await shot('surfer-'+p.member);
        }
      }
      assert(!p.end);
      return p;
    };
    if(touch){
      const p=await advance(960);
      assert.equal(p.member,1);await shot('approach');
    }else{
      const up='ArrowUp',left='ArrowLeft';
      await k.down(up);await k.down(left);
      await advance(840);await k.up(up);await k.up(left);
      const before=await advance(1522);await shot('outside');
      const next=await advance(1526);await shot('inside');
      console.log(spot,before.member,next.member,next.lastWave);
      await advance(1884);await k.down(up);
      const catch2=await advance(2293);await k.press('Space');
      assert.equal(catch2.member,2);
      assert(!catch2.lastWave.caught&&catch2.caughtAt>catch2.lastWave.t);
      await advance(2456);await k.down(left);await advance(2576);await k.up(left);
      const made=await advance(4020);await k.up(up);await shot('split');
      console.log(spot,made.distance,made.completedAt,neighbors);
      assert(made.completedAt>catch2.caughtAt&&made.stand>.94&&made.distance>=105);
      assert.equal(neighbors.get(2),0);
    }
    assert.equal(neighbors.get(1),2);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
