// PW=/path/to/playwright-core [CAPTURES=/directory] node picker.cjs [site-url]
// Each run gets a fresh profile. Use the actual menu controls and wait for the first rendered frame.
const {site,runBrowser,ridePage}=require('./browser.cjs');
const assert=require('node:assert/strict');
const sites={
  break:['blacks','nazare','mavericks','wedge','pipeline','teahupoo','swamis','jaws'],
  open:['crissy','third','hookipa']
};
const menu=name=>'[data-menu="'+name+'"]';
const mode=name=>'[data-mode-choice="'+name+'"]';

// Check before tapping. Playwright auto-scroll can otherwise conceal an offscreen control.
function inspectLayout(dialog){
  const issues=[];
  const visible=el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden';
  const controls=[...dialog.querySelectorAll('button,input')].filter(visible);
  const name=el=>el.id||Object.values(el.dataset)[0]||el.innerText;
  const rect=el=>el.getBoundingClientRect();
  const box=rect(dialog);
  if(box.left<0||box.top<0||box.bottom>innerHeight||box.right>innerWidth||
      dialog.scrollWidth>dialog.clientWidth+1||dialog.scrollHeight>dialog.clientHeight+1)issues.push('dialog overflow');
  for(const [index,el] of controls.entries()){
    const r=rect(el);
    if(r.left<box.left-1||r.top<box.top-1||r.right>box.right+1||r.bottom>box.bottom+1||
       !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))issues.push('unreachable '+name(el));
    for(const other of controls.slice(0,index)){
      const b=rect(other);
      if(Math.min(r.right,b.right)-Math.max(r.left,b.left)>1&&Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>1)
        issues.push('overlap '+name(el)+' and '+name(other));
    }
    if(el.matches('[data-mode-choice],[data-menu]')&&(el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1))
      issues.push('content overflows '+name(el));
    for(const label of el.querySelectorAll('small,strong,#surferDetail,#locationDetail')){
      if(!visible(label))continue;
      const b=rect(label);
      if(b.left<r.left-1||b.right>r.right+1||b.top<r.top-1||b.bottom>r.bottom+1||label.scrollWidth>label.clientWidth+1)
        issues.push('clipped '+name(el)+' '+label.innerText);
    }
  }
  const modes=controls.filter(el=>el.hasAttribute('data-mode-choice'));
  const cards=controls.filter(el=>el.hasAttribute('data-menu'));
  if(modes.length&&cards.length&&Math.max(...modes.map(el=>rect(el).bottom))>Math.min(...cards.map(el=>rect(el).top))+1)
    issues.push('wave types below cards');
  if(cards.length){
    const [who,where]=['surfer','location'].map(id=>rect(cards.find(el=>el.dataset.menu===id)));
    if(Math.abs(who.width-where.width)>1)issues.push('uneven surfer and location widths');
    if(innerHeight<=390&&Math.abs(who.top-where.top)>1)issues.push('surfer and location on separate rows');
    for(const selector of ['#previewSurfer canvas','#previewLocation svg']){
      const art=dialog.querySelector(selector);
      if(!art||!visible(art)||!rect(art).height||!rect(art).width)issues.push('missing art '+selector);
    }
  }
  return issues;
}

async function check(browser,width,height,touch){
  const page=await ridePage(browser,touch,{width,height});
  page.setDefaultTimeout(8500);
  const errors=new Set();
  page.on('pageerror',e=>errors.add(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.add(m.text())});
  const tap=sel=>touch?page.locator(sel).tap():page.locator(sel).click();
  const text=sel=>page.locator(sel).textContent();
  // Fullscreen can paint the game above a modal that still passes DOM visibility and hit tests.
  // Confirm the selected button's background really appears in the composited frame.
  async function capture(tag){
    const path=process.env.CAPTURES?process.env.CAPTURES+'/picker-'+width+'-'+tag+'.png':undefined;
    const frame=await page.screenshot({path});
    const coverage=await page.locator(mode(tag)).evaluate(async (button,png)=>{
      const shot=new Image();
      shot.src='data:image/png;base64,'+png;
      await shot.decode();
      const {x,y,width,height}=button.getBoundingClientRect();
      const canvas=document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(shot,-Math.round(x),-Math.round(y));
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      const style=getComputedStyle(button);
      ctx.fillStyle=style.backgroundColor;
      ctx.filter=style.filter;
      ctx.fillRect(0,0,1,1);
      const [r,g,b]=ctx.getImageData(0,0,1,1).data;
      let matches=0;
      for(let i=0;i<pixels.length;i+=4){
        if(Math.abs(pixels[i]-r)+Math.abs(pixels[i+1]-g)+Math.abs(pixels[i+2]-b)<15)matches++;
      }
      return 4*matches/pixels.length;
    },frame.toString('base64'));
    if(coverage<.25)errors.add(tag+' selected button obscured ('+Math.round(coverage*100)+'% visible)');
  }
  const saved=()=>page.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith('doug.'))));
  const layout=async label=>{
    for(const problem of await page.locator('#breaks[open]').evaluate(inspectLayout))errors.add(label+' '+problem);
  };
  const visibleValues=attr=>page.locator('[data-'+attr+']:visible').evaluateAll(
    (buttons,key)=>buttons.map(b=>b.getAttribute('data-'+key)).sort(),attr);
  const simultaneous=touch?width>=960&&height>=600&&width>height:width>=920&&height>=520;
  async function overview(kind,expected){
    if(simultaneous&&expected.feedback){
      expected={...expected};
      delete expected.feedback;
      assert(!await page.isVisible(menu('feedback')));
    }
    assert(await page.isVisible('#breaks[open][data-page=setup] #setupHome'),'should return to the overview');
    assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight]),[width,height],'effective viewport');
    assert(!await page.isVisible('#setupBack'));
    assert.deepEqual(await visibleValues('mode-choice'),['break','open']);
    for(const choice of ['break','open'])assert.equal(await page.getAttribute(mode(choice),'aria-pressed'),String(choice===kind));
    assert.deepEqual(await visibleValues('menu'),Object.keys(expected).sort());
    for(const [key,value] of Object.entries(expected))assert.equal(await text(menu(key)+' strong'),value,key);
    await layout(kind+' / '+expected.surfer);
  }
  async function pickSpot(kind,id){
    await tap(menu('location'));
    assert.deepEqual(await visibleValues('site'),[...sites[kind]].sort());
    assert.equal(await page.locator('[data-site][aria-pressed=true]:visible').count(),1);
    await layout(kind+' locations');
    await tap('[data-site="'+id+'"]');
    assert(await page.isVisible('#setupHome'),'choosing a spot returns to setup');
  }
  async function pickSurfer(index){
    await tap(menu('surfer'));
    assert.equal(await page.locator('[data-rider]:visible').count(),8);
    await layout('riders');
    await tap('[data-rider="'+index+'"]');
    assert(await page.isVisible('#setupHome'),'choosing a rider returns to setup');
  }
  async function setOption(key,value,choices){
    await tap(menu(key));
    const attr=key==='weather'?'preset':key;
    if(choices)assert.deepEqual(await visibleValues(attr),choices.sort());
    await layout(key);
    const selector='[data-'+attr+'="'+value+'"]';
    await tap(selector);
    assert.equal(await page.getAttribute(selector,'aria-pressed'),'true');
    if(key==='gear')assert(!await page.isVisible('#setupBack'));
    else await tap('#setupBack');
    assert(await page.isVisible('#setupHome'));
  }
  async function title(site,rider,gear,launch){
    await page.locator('#loading').waitFor({state:'hidden',timeout:20000});
    assert.equal(await page.getAttribute('body','data-mode'),'ready');
    assert(!await page.isVisible('#breaks'));
    assert.deepEqual(await Promise.all(['#breakName','#surferName','#rigName','#launchName'].map(text)),[site,rider,gear,launch]);
  }
  try{
    const defaults={location:'Black’s Beach',surfer:'Uncle Doug',gear:'Surfboard',launch:'Paddle in',time:'Sunset'};
    const ocean={location:'3rd Ave',surfer:'Uncle Doug',gear:'Wingfoil',launch:'Wing start',time:'Sunset',weather:'22 kt',feedback:'Pull'};
    await page.goto(site);
    await title('Black’s Beach','Uncle Doug','Surfboard','Paddle in');
    const initial=await saved();
    await tap('#openSetup');
    await overview('break',defaults);
    assert(!await page.isVisible('#confirmBreak'));
    await capture('break');
    await pickSpot('break','pipeline');
    await pickSurfer(2);
    await setOption('gear','foil',['surf','foil','wing']);
    await setOption('launch','tow',['paddle','tow']);
    await setOption('time','dawn');
    const surfDraft={location:'Pipeline',surfer:'Fabriel',gear:'Hydrofoil',launch:'Tow in',time:'Dawn'};
    await overview('break',surfDraft);
    await tap(mode('open'));
    await overview('open',{...ocean,surfer:'Fabriel',location:'Crissy Field',weather:'23 kt'});
    await capture('open');
    await pickSpot('open','third');
    await overview('open',{...ocean,surfer:'Fabriel'});
    await pickSurfer(1);
    await setOption('gear','surf');
    await overview('open',{location:'3rd Ave',surfer:'Old Fat Laird',gear:'Surfboard · Tow in',time:'Sunset',weather:'22 kt'});
    await setOption('gear','wing');
    await setOption('weather',2);
    if(!simultaneous)await setOption('feedback','upwind');
    await setOption('launch','tow',['sail','tow']);
    const openDraft={...ocean,surfer:'Old Fat Laird',launch:'Tow in',weather:'30 kt',feedback:'Upwind'};
    await overview('open',openDraft);
    await pickSurfer(7);
    await overview('open',{location:'3rd Ave',surfer:'Savannah',time:'Sunset',weather:'30 kt'});
    await pickSurfer(1);
    await overview('open',openDraft);
    await tap(mode('break'));
    await overview('break',{...surfDraft,surfer:'Old Fat Laird'});
    await tap(mode('open'));
    await overview('open',openDraft);
    assert.deepEqual(await saved(),initial);
    await tap('#cancelBreak');
    await title('Black’s Beach','Uncle Doug','Surfboard','Paddle in');
    assert.deepEqual(await saved(),initial);
    await tap('#openSetup');
    await overview('break',defaults);
    await tap(mode('open'));
    await pickSpot('open','third');
    await overview('open',ocean);
    await pickSurfer(2);
    if(!simultaneous)await setOption('feedback','work');
    await setOption('weather',2);
    await setOption('time','day');
    await setOption('launch','tow',['sail','tow']);
    const applied={...ocean,surfer:'Fabriel',launch:'Tow in',feedback:'Work',weather:'30 kt',time:'Day'};
    await overview('open',applied);
    await tap('#confirmBreak');
    await title('3rd Ave','Fabriel','Wingfoil','Tow in');
    assert.equal((await saved())['doug.setup.pipeline'],initial['doug.setup.pipeline']);
    await page.reload();
    await title('3rd Ave','Fabriel','Wingfoil','Tow in');
    await tap('#openSetup');
    await overview('open',applied);
    assert(!await page.isVisible('#confirmBreak'));
    await tap(mode('break'));
    await overview('break',{...defaults,surfer:'Fabriel'});
    await pickSpot('break','pipeline');
    await overview('break',{...defaults,location:'Pipeline',surfer:'Fabriel'});
    await setOption('gear','foil');
    await setOption('launch','tow');
    await tap('#confirmBreak');
    await title('Pipeline','Fabriel','Hydrofoil','Tow in');
    await tap('#openSetup');
    await tap(mode('open'));
    await overview('open',applied);
    await tap('#cancelBreak');
  }finally{
    await page.close();
    if(errors.size)console.error(width+'x'+height,[...errors]);
  }
  assert.equal(errors.size,0,'layout or browser errors');
  console.log(width+'x'+height,touch?'touch':'mouse','layout, locations, drafts, cancellation, apply and reload passed');
}
runBrowser(async browser=>{
    for(const [w,h,touch] of [[568,265,true],[844,390,true],[1280,800,false]]){
      try{await check(browser,w,h,touch)}catch(e){console.error(w+'x'+h,e);process.exitCode=1}
    }
});
