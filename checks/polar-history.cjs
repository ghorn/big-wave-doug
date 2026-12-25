// Isolate the chart from ride physics. Feed signed loads and draw after the
// recent trail has completely expired. The normal gameplay test is polars.cjs.
const {site,runBrowser,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');

runBrowser(async browser=>{
  const page=await browser.newPage(),errors=browserErrors(page);
  await page.route('**/polar-test.html',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><canvas style="width:244px;height:374px"></canvas><button></button>'}));
  await page.goto(new URL('polar-test.html',site).href);
  const result=await page.evaluate(async()=>{
    const {polarPanel}=await import('./polar-panel.js');
    const canvas=document.querySelector('canvas'),button=document.querySelector('button');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const panel=polarPanel(canvas,button,new URLSearchParams());
    const pixels=()=>ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const old={hull:{drag:4,lift:52},foil:{drag:17,lift:85},wing:{drag:5,lift:15}};
    const expand={hull:{drag:-24,lift:-40},foil:{drag:72,lift:230},wing:{drag:25,lift:47}};
    const recent={hull:{drag:12,lift:171},foil:{drag:41,lift:202},wing:{drag:18,lift:39}};
    const run=(count,reverse=false)=>{
      const s={elapsed:0,wing:true,foil:true};
      panel.reset(s);
      if(!button.getAttribute('aria-pressed')||!canvas.hidden||!s.inspectForces)throw Error('hidden recording unavailable');
      function feed(frame,n){
        s.forceSample=frame;
        for(let i=0;i<n;i++){s.elapsed+=1/120;panel.record(s)}
      }
      if(!reverse)feed(old,count);
      // First look at the plot after departure. Resume with it hidden.
      button.click();panel.draw(s);button.click();
      feed(expand,120);
      if(reverse)feed(old,count);
      feed(recent,120*3600);
      button.click();panel.draw(s);
      const a=pixels();
      canvas.style.width='320px';canvas.style.height='92px';panel.draw(s);
      canvas.style.width='244px';canvas.style.height='374px';panel.draw(s);
      if(!pixels().every((v,i)=>a[i]===v))throw Error('resize lost history');
      button.click();
      return a;
    };
    const many=run(120),single=run(1),empty=run(0),reordered=run(120,true);
    if(!many.every((v,i)=>v===reordered[i]))throw Error('rebinned samples differ after signed range growth');
    function energy(a){
      const ink=[0,0,0];
      for(let i=0;i<a.length;i+=4){
        const da=a[i+3]-empty[i+3];
        if(da<=0)continue;
        const k=i>=a.length/2?2:a[i]>a[i+1]?1:0;
        ink[k]+=da;
      }
      return ink;
    }
    return {single:energy(single),many:energy(many)};
  });
  for(let i=0;i<3;i++){
    assert(result.single[i]>0,'lost an old force sample in series '+i);
    assert(result.many[i]>result.single[i],'repeated exposure must brighten series '+i);
  }
  assert.deepEqual(errors,[]);await page.close();
  console.log('Three series retained past 432,000 subsequent ticks, signed expansion, hide/show and resize',result);
});
