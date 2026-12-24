// Real UI toggles, a fixed animation clock and the game's read-only trace.
// PW=/path/to/playwright-core node checks/polars.cjs http://127.0.0.1:8538/
const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:8538/';
const errors=[];
const fine=[[1280,800],[1024,768],[960,540],[768,540]];
const coarse=[[844,390,55],[874,402,70],[812,375,55],[740,280,16],[667,375,16],[568,265,16],[1024,768,16]];
const cases=[['crissy','wing','sail'],['wedge','surf','paddle'],['pipeline','foil','paddle']];
async function run(browser,[spot,gear,launch],touch){
  const sizes=touch?coarse:fine;
  const page=await browser.newPage({hasTouch:touch,isMobile:touch,viewport:{width:sizes[0][0],height:sizes[0][1]}});
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(({spot,gear,launch})=>{
    Object.defineProperty(document,'fullscreenEnabled',{value:false});
    localStorage.setItem('doug.setup.'+spot,JSON.stringify({gear,launch}));
    const frame=requestAnimationFrame,q=[];
    let t;
    window.layout=()=>new Promise(r=>frame(()=>frame(()=>r(true))));
    window.requestAnimationFrame=f=>q.push(f);
    window.step=n=>{
      t??=performance.now()+200;
      while(n>0){
        const k=Math.min(n,20);n-=k;t+=1000*k/120+.0001;
        for(const f of q.splice(0))f(t);
      }
      return dougTrace.length;
    };
  },{spot,gear,launch});
  const key=k=>page.keyboard.press(k),tap=id=>touch?page.tap('#'+id):page.click('#'+id);
  const tick=n=>page.evaluate(n=>step(n),n);
  const shot=(width,mode)=>process.env.CAPTURES&&page.screenshot({
    path:process.env.CAPTURES+'/polars-'+gear+'-'+(touch?'touch':'desktop')+'-'+width+'-'+mode+'.jpg',quality:94});
  const resize=async([width,height,x])=>{
    await page.setViewportSize({width,height});
    await page.evaluate(async x=>{
      if(x){
        const s=document.documentElement.style;
        s.setProperty('--ls',x+'px');s.setProperty('--rs',x+'px');
        s.setProperty('--bs',(x>16?28:15)+'px');
      }
      await layout();
    },x);
    await tick(1);
  };
  const inspect=async(width,height,mode)=>{
    const issues=await page.evaluate(({mode,wing})=>{
      const el=id=>document.querySelector(id);
      const rect=id=>{
        const node=el(id),r=node?.getBoundingClientRect();
        return r&&r.width&&r.height&&getComputedStyle(node).visibility==='visible'?r:null;
      };
      const bad=[];
      const polar=el('#forcePolars');
      const tests=mode==='pause'?['#flowToggle','#polarToggle','#flowFrame','#flowStyle','#continue','#changeSetup','#home','#instructions','#restart']:
        ['#forcePolars','#flowKey'];
      const against=mode==='pause'?tests:['.stats','#readout','#speedTarget','#trimPanel','nav','#gps','#bearing','#stick','#stance','#warning','#flowKey','#left','#right','#pump','#hard'];
      for(const id of tests){
        const a=rect(id);
        const expected=mode==='pause'||mode==='both'||(id==='#forcePolars'?mode==='polar':mode==='flow');
        if(!!a!==expected)bad.push(id+' visibility');
        if(!a)continue;
        if(a.left<-.5||a.top<-.5||a.right>innerWidth+.5||a.bottom>innerHeight+.5)bad.push(id+' clipped');
        if(mode==='pause'&&!document.elementFromPoint(a.x+a.width/2,a.y+a.height/2)?.closest(id))bad.push(id+' unreachable');
        for(const other of against){
          if(other===id)continue;
          const b=rect(other);
          if(!b)continue;
          const x=Math.min(a.right,b.right)-Math.max(a.left,b.left),y=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
          if(x>1&&y>1)bad.push(id+' overlaps '+other+' by '+Math.round(x)+'×'+Math.round(y));
        }
      }
      if(mode==='pause'){
        const sheet=el('#sheet');
        if(sheet.scrollHeight>sheet.clientHeight+1)bad.push('pause overflow '+(sheet.scrollHeight-sheet.clientHeight));
      }else if(rect('#forcePolars')){
        if(polar.dataset.plots!==(wing?'2':'1'))bad.push('plot count '+polar.dataset.plots);
        const label=polar.getAttribute('aria-label')||'';
        if(!/lbf/i.test(label)||!/hull lift [-.0-9]+ drag [-.0-9]+/i.test(label)||
           wing&&!/wing lift [-.0-9]+ drag [-.0-9]+/i.test(label)||
           dougTrace.at(-1).foil&&!/foil lift [-.0-9]+ drag [-.0-9]+/i.test(label)||
           /NaN|undefined|Infinity/.test(label))bad.push('readout '+label);
        if(!polar.width||!polar.height)bad.push('empty canvas');
        else {
          const pixels=polar.getContext('2d').getImageData(0,0,polar.width,polar.height).data;
          let ink=0;
          for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>64&&pixels[i+1]>110)ink++;
          if(!ink)bad.push('no plotted pixels');
        }
      }
      return [...new Set(bad)];
    },{mode,wing:gear==='wing'});
    if(issues.length){
      const report=[gear,touch?'touch':'desktop',width,height,mode,...issues];
      console.log(report.join(' '));errors.push(report);
    }
  };
  await page.goto(site+'?trace&spot='+spot+'&surfer=Fabriel'+(touch?'&polar':''));
  await page.waitForFunction(()=>Array.isArray(window.dougTrace),null,{polling:30});
  await tick(12);
  await tap('start');
  // Same reset, same controller sequence, every fixed step compared.
  const route=async()=>{
    const drive=launch==='paddle'?'ArrowUp':'ArrowDown';
    await page.keyboard.down(drive);await tick(240);
    await page.keyboard.up(drive);
    await page.keyboard.down('ArrowRight');await tick(26);await page.keyboard.up('ArrowRight');
    await tick(72);
    return page.evaluate(()=>dougTrace.map(s=>[s.t,s.x,s.y,s.z,s.vx,s.vy,s.vz,s.turn,s.angular,s.edge,s.sink,s.foilLift,s.sheeting,s.end]));
  };
  const a=await route();
  assert.equal(await page.isVisible('#forcePolars'),touch,'initial visibility');
  assert(a.length>=337&&!a.at(-1).at(-1));
  await key('l');await key('r');
  const b=await route();
  assert.equal(await page.isVisible('#forcePolars'),!touch);
  assert.equal(b.length,a.length);
  for(let i=0;i<a.length;i++)assert.deepEqual(b[i],a[i],spot+' trajectory diverged at '+i);
  if(touch)await key('l');
  await tick(1);
  for(const mode of ['polar','both','flow']){
    if(mode==='both')await key('v');
    if(mode==='flow')await key('l');
    for(const size of sizes){
      await resize(size);await inspect(size[0],size[1],mode);
      if(mode==='both')await shot(size[0],mode);
    }
  }
  await tap('pause');
  const paused=await tick(1);
  assert.equal(await page.getAttribute('#polarToggle','aria-pressed'),'false');
  await tap('polarToggle');
  assert.equal(await page.getAttribute('#polarToggle','aria-pressed'),'true');
  for(const size of sizes){
    await resize(size);await inspect(size[0],size[1],'pause');
    if(gear==='wing')await shot(size[0],'pause');
  }
  assert.equal(await tick(60),paused);
  await tap('flowToggle');await tap('continue');await tick(3);
  assert(await page.isVisible('#forcePolars'));
  assert(!await page.isVisible('#flowKey'));
  console.log(gear,touch?'touch':'desktop',a.length,'identical steps,',sizes.length,'sizes,',await page.getAttribute('#forcePolars','aria-label'));
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
  try{
    for(const rig of cases)for(const touch of [false,true])await run(browser,rig,touch);
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
