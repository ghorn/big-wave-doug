const assert=require('node:assert/strict');
const {site,runBrowser,ridePage,manualClock,waitForTrace,browserErrors,initialSetup}=require('./browser.cjs');
const names={third:['Coyote Pt','Marker 8A','Light 8','San Mateo Br.'],regional:['Bay Bridge','SFO'],shore:['Baywinds','Lower ramp'],crissy:['Golden Gate','Alcatraz','Crissy Field'],hookipa:['Ho‘okipa','Kūʻau Cove']};
runBrowser(async browser=>{
  for(const touch of [false,true])for(const spot of ['third','crissy','hookipa']){
    const page=await ridePage(browser,touch,touch?{width:1024,height:768}:{width:1440,height:880});
    const errors=browserErrors(page),tick=await manualClock(page),gps=page.locator('#gps');
    const tap=position=>gps[touch?'tap':'click']({position});
    await initialSetup(page,{spot,gear:'wing',launch:'sail',disableFullscreen:true});
    await page.addInitScript(()=>{
      const p=CanvasRenderingContext2D.prototype,paint=p.fillText,clear=p.clearRect;
      window.chartLabels=[];
      p.clearRect=function(...args){
        if(this.canvas.parentElement?.id==='gps')window.chartLabels=[];
        return clear.apply(this,args);
      };
      p.fillText=function(label,...args){
        if(this.canvas.parentElement?.id==='gps')window.chartLabels.push(label);
        return paint.call(this,label,...args);
      };
    });
    await page.goto(site+'?trace&spot='+spot+'&surfer=Uncle%20Doug');
    await waitForTrace(page,32);
    await tick(20);await page.click('#start');await tick(8);
    for(const [width,height] of touch?[[1024,768],[844,390],[568,265]]:[[1440,880],[780,620]]){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>layout());await tick(8);
      if(await gps.getAttribute('aria-expanded')==='false')await tap();
      for(const id of [spot,...spot==='third'?['regional','shore']:[],'track']){
        await tick(8);
        assert.equal(await gps.getAttribute('data-chart'),id);
        const {width:w,height:h}=await gps.boundingBox();
        if(width>=1024)assert(w>(touch?185:240)&&h>(touch?148:202));
        const labels=await page.evaluate(()=>window.chartLabels);
        const text=labels.join(' ');
        assert.match(text,id==='track'?/GPS/:/N ↑/);
        assert.match(text,/CUR/);assert.match(text,/WIND/);assert.match(text,/mph/);
        if(width>=1024&&id!=='track')for(const label of names[id])assert(labels.includes(label),width+' '+id+' '+label+' '+text);
        if(process.env.CAPTURES)await gps.screenshot({path:process.env.CAPTURES+'/chart-'+width+'-'+id+'.png'});
        await tap();
      }
      assert.equal(await gps.getAttribute('aria-expanded'),'false');
      await tap();await tick(6);
      assert.equal(await gps.getAttribute('data-chart'),spot);
      await tap({x:(await gps.boundingBox()).width-13,y:12});
      assert.equal(await gps.getAttribute('aria-expanded'),'false');
      console.log(spot,width,'landmarks, wind, current, track, collapse');
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
