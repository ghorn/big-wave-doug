// PW=/path/to/playwright-core PORT=8543 node checks/air-flow.cjs
// Separate contexts for real pause controls and instrumented mesh checks.
const {site,runBrowser,ridePage,initialSetup,browserErrors,manualClock,waitForTrace}=require('./browser.cjs');
const assert=require('node:assert/strict');

async function controls(browser,touch,viewport){
  const page=await ridePage(browser,touch,viewport),errors=browserErrors(page);
  page.setDefaultTimeout(8000);
  await initialSetup(page,{disableFullscreen:true});
  const tick=await manualClock(page);
  const click=async id=>{if(touch)await page.tap('#'+id);else await page.click('#'+id)};
  const key=k=>page.keyboard.press(k);
  const check=async(water,wind,current='')=>{
    assert.equal(await page.getAttribute('#currentToggle','aria-pressed'),String(!!current));
    assert.equal(await page.getAttribute('#flowToggle','aria-pressed'),String(!!water));
    assert.equal(await page.getAttribute('#windToggle','aria-pressed'),String(!!wind));
    const label=[water&&'Water · '+water,wind&&'Wind · '+wind,current&&'Current · '+current].filter(Boolean).join('\n');
    assert.equal(await page.textContent('#flowLabel'),label);
  };
  await page.goto(new URL('?trace&spot=crissy&surfer=Uncle%20Doug',site).href);
  await waitForTrace(page,50);
  await tick(36);await click('start');await tick(48);
  await check('','');
  const before=await tick(1);
  await click('pause');await tick(12);
  assert(await page.isVisible('#flowOptions'));
  assert.equal(await page.isVisible('#twoThumbs'),touch,'two-thumb mode is touch-only');
  assert.deepEqual(await page.evaluate(()=>{
    const bad=[];
    for(const el of document.querySelectorAll('#flowOptions button,#flowOptions select,#continue')){
      if(el.id==='twoThumbs'&&el.hidden)continue;
      const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if(!el.contains(hit)||r.top<0||r.left<0||r.right>innerWidth+.5||r.bottom>innerHeight+.5)bad.push(el.id);
    }
    return bad;
  }),[]);
  for(const [field,shortcut] of [['flow','V'],['wind','N'],['current','U']]){
    assert.equal(await page.getAttribute('#'+field+'Toggle','aria-keyshortcuts'),shortcut);
    const ctrl=page.locator('#'+field+'Mode');
    const values=['arrows','surface','lines'];
    if(field==='wind')values.push('air');
    assert.equal(await ctrl.inputValue(),values[0]);
    assert.deepEqual(await ctrl.locator('option').evaluateAll(els=>els.map(el=>el.value)),values);
  }
  const arrows='Absolute · Arrows',lines='Tangent · Lines';
  await click('windToggle');await check('',arrows);
  await page.selectOption('#windMode','surface');await page.selectOption('#windMode','lines');
  await check('',lines);
  await click('flowToggle');await check(arrows,lines);
  await click('windToggle');await check(arrows,'');
  await page.selectOption('#windMode','air');await check(arrows,'Absolute · Lines');
  await page.selectOption('#flowMode','surface');await check('Tangent · Arrows','Absolute · Lines');
  await page.selectOption('#flowMode','lines');await check(lines,'Absolute · Lines');
  await click('currentToggle');await check(lines,'Absolute · Lines',arrows);
  await page.selectOption('#currentMode','surface');await check(lines,'Absolute · Lines','Tangent · Arrows');
  await page.selectOption('#currentMode','lines');await check(lines,'Absolute · Lines',lines);
  await tick(60);
  assert.equal(await page.evaluate(()=>dougTrace.at(-1).t),before.t,'simulation advanced during pause');
  const shot=stage=>process.env.CAPTURES&&page.screenshot({path:process.env.CAPTURES+'/fields-'+page.viewportSize().width+'-'+stage+'.jpg'});
  await shot('pause');
  await click('continue');await tick(36);
  await shot('both');
  assert(await page.isVisible('#flowKey'));
  assert(await page.evaluate(()=>{
    const r=document.querySelector('#flowKey').getBoundingClientRect();
    return r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5;
  }),'speed key outside viewport');
  if(touch)assert(await page.evaluate(()=>{
    const key=document.querySelector('#flowKey').getBoundingClientRect();
    const message=document.querySelector('#warning');
    return message.hidden||message.getBoundingClientRect().bottom<=key.top;
  }),'field legend covers the hint');
  // External keyboards should work in a touch profile as well.
  await key('u');await check(lines,'Absolute · Lines');
  await key('n');await check(lines,'');
  await key('v');await check('','');assert(!await page.isVisible('#flowKey'));
  await key('n');await check('','Absolute · Lines');
  await key('v');await check(lines,'Absolute · Lines');await tick(24);
  assert.deepEqual(errors,[]);
  console.log(touch?'Emulated touch':'Desktop',page.viewportSize(),'pause controls and keyboard passed');
  await page.close();
}

async function meshes(browser){
  const page=await ridePage(browser,false),errors=browserErrors(page);
  await page.route('**/air-test.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><canvas></canvas>'}));
  await page.goto(new URL('air-test.html',site).href);
  const stats=await page.evaluate(async()=>{
    const [{display},{makeRide},{locals},{breaks,setBreak},{defaultSetup,setSetup,knot,seaHeight},{arrowLength}]=
      await Promise.all(['display','ride','lineup','breaks','conditions','velocity-field'].map(id=>import('./'+id+'.js')));
    const view=display(document.querySelector('canvas'));
    const require=(ok,reason)=>{if(!ok)throw Error(reason)};
    let arrows=0,segments=0,projected=0,verticalError=0;
    for(const id of ['crissy','mavericks']){
      const b=setBreak(breaks.findIndex(site=>site.id===id)),cfg=defaultSetup(b);
      if(b.open)cfg.weather.angle=25;
      setSetup(cfg,true);
      const s=makeRide(false,locals[3]);
      const a=s.weather.angle*Math.PI/180,speed=s.weather.wind*knot;
      view.setFlowVisible(true,{surface:true,lines:false});
      for(const lines of [false,true])for(const surface of [false,true]){
        view.setWindVisible(true,{surface,lines});
        view.draw(s,0,1/60);
        const wind=view.scene.getObjectByName('Wind velocity'),water=view.scene.getObjectByName('Surface velocity');
        require(wind.visible&&water.visible&&wind.count&&water.count,id+' simultaneous fields');
        const m=wind.instanceMatrix.array,style=wind.geometry.getAttribute('appearance');
        let ribbons=0;
        for(let i=0;i<wind.count;i++){
          const j=i*16,segment=style.getZ(i);
          require(m.subarray(j,j+16).every(Number.isFinite),'invalid matrix');
          if(segment){ribbons++;segments++}else arrows++;
          if(surface){
            if(!segment){
              // Arrow basis stores the original surface normal in column 3.
              const normal=m[j]*m[j+8]+m[j+1]*m[j+9]+m[j+2]*m[j+10];
              require(Math.abs(normal)<1e-5,'projected wind left tangent plane');
              if(Math.abs(m[j+1])>1e-5)projected++;
            }
            continue;
          }
          require(Math.abs(m[j+1])<1e-5,'absolute wind has vertical component');
          require(Math.abs(m[j]*Math.sin(a)-m[j+2]*Math.cos(a))<1e-5,'wrong wind direction');
          if(segment)continue;
          const scale=view.camera.position.distanceTo(view.doug.group.position)/view.camera.projectionMatrix.elements[5]>22?2.5:1;
          const len=arrowLength(speed)*scale*(lines?.58:1);
          require(Math.abs(m[j]*Math.cos(a)+m[j+2]*Math.sin(a)-len)<1e-5,'wrong speed encoding');
          if(s.open){
            const h=seaHeight(s.position.x+m[j+12],s.position.z+m[j+14],s.elapsed,s.weather);
            verticalError=Math.max(verticalError,Math.abs(m[j+13]-h-1.3));
          }
        }
        require(lines===!!ribbons,'missing or unwanted wind ribbons');
        const look=water.geometry.getAttribute('appearance');
        for(let i=0;i<water.count;i++)require(!look.getZ(i),'wind changed water mode');
        view.setFlowVisible(false);require(wind.visible&&!water.visible,'water toggle changed wind');
        view.setFlowVisible(true,{surface:true,lines:false});view.draw(s,0,1/60);
        view.setWindVisible(false);require(!wind.visible&&water.visible,'wind toggle changed water');
      }
      if(s.open){
        setSetup({...cfg,weather:{...cfg.weather,wind:0}},true);
        view.setWindVisible(true,{});view.draw(makeRide(false,locals[3]),0,1/60);
        require(!view.scene.getObjectByName('Wind velocity').visible&&view.scene.getObjectByName('Surface velocity').visible,'calm test');
      }
    }
    let currents=0;
    for(const id of ['crissy','hookipa','third','mavericks']){
      const b=setBreak(breaks.findIndex(site=>site.id===id)),cfg=defaultSetup(b);
      for(const speed of [-4,-1.6,0,1.5,4]){
        setSetup({...cfg,weather:{...cfg.weather,current:speed}},true);
        const s=makeRide(false,locals[3]);
        for(const mode of [{},{surface:true},{surface:true,lines:true}]){
          view.setCurrentVisible(true,mode);view.draw(s,0,1/60);
          const field=view.scene.getObjectByName('Prevailing current');
          require(field.visible===!!(speed&&b.open),'wrong visibility '+id+' '+speed);
          if(!field.visible)continue;
          const m=field.instanceMatrix.array,style=field.geometry.getAttribute('appearance');
          let ribbons=0;
          for(let i=0;i<field.count;i++){
            const j=i*16;
            require(m.subarray(j,j+16).every(Number.isFinite),'bad current');
            if(style.getZ(i)){ribbons++;continue}
            currents++;
            require(m[j]*speed>0,'current direction');
            if(mode.surface)require(Math.abs(m[j]*m[j+8]+m[j+1]*m[j+9]+m[j+2]*m[j+10])<1e-5,'not tangent');
            else require(Math.abs(m[j]-Math.sign(speed)*arrowLength(Math.abs(speed)*knot))<1e-5&&!m[j+1]&&!m[j+2],'current should not contain orbital motion');
          }
          require(!!mode.lines===!!ribbons,'wrong current style');
        }
      }
    }
    require(currents>0,'no current arrows');
    require(projected>0&&verticalError<1e-4,'wrong projection or seed elevation');
    return {arrows,segments,projected,verticalError,currents};
  });
  assert.deepEqual(errors,[]);console.log('Wind meshes',stats);await page.close();
}
runBrowser(async browser=>{
  await controls(browser,false);
  await controls(browser,true,{width:844,height:390});
  await controls(browser,true,{width:667,height:375});
  await controls(browser,true,{width:568,height:265});
  await meshes(browser);
});
