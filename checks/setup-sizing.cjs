// Compare an unchanged setup with a pending one, before automation can scroll it into view.
const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const url=process.argv[2]||'http://127.0.0.1:8538/';

function dimensions(){
  const dialog=document.getElementById('breaks');
  const visible=el=>el.getClientRects().length;
  const rect=el=>el.getBoundingClientRect();
  const problems=[];
  const buttons=[...dialog.querySelectorAll('button')].filter(visible);
  if(dialog.scrollHeight>dialog.clientHeight+1||dialog.scrollWidth>dialog.clientWidth+1)problems.push('dialog overflow');
  for(const el of buttons){
    const box=rect(el);
    const what=el.id||el.dataset.menu||el.innerText;
    if(!el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)))problems.push(what+' blocked');
    if(dialog.dataset.page==='setup'&&box.height<43.9)problems.push(what+' below 44px');
    for(const node of [...el.querySelectorAll('small,strong,#surferDetail,#locationDetail')].filter(visible)){
      const b=rect(node);
      if(b.top<box.top-1||b.bottom>box.bottom+1||b.left<box.left-1||b.right>box.right+1||node.scrollWidth>node.clientWidth+1)problems.push(what+' clips '+node.innerText);
    }
  }
  const apply=document.getElementById('confirmBreak');
  if(dialog.dataset.page==='setup'&&visible(apply)&&rect(apply).left<rect(document.getElementById('breakTitle')).right)problems.push('title overlap');
  const label=dialog.querySelector('#rideOptions strong');
  const shapes=['#waterChoice','[data-menu=surfer]','[data-menu=location]','#rideOptions'].map(s=>{
    const b=rect(dialog.querySelector(s));return [b.x,b.y,b.width,b.height];
  });
  const first=buttons.find(el=>el.matches('.breakCard,.rider,.segment button'));
  const size=first?[first.offsetWidth,first.offsetHeight]:null;
  return {problems,shapes,font:getComputedStyle(label).fontSize,size};
}

(async()=>{
  const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
  try{
    const page=await browser.newPage();
    await page.goto(url);
    await page.locator('#loading').waitFor({state:'hidden'});
    await page.locator('#openSetup').click();
    for(const [width,height] of [[1280,800],[1024,600],[844,390],[812,375],[740,440],[667,375],[568,320],[568,265],[390,844],[320,480]]){
      await page.setViewportSize({width,height});
      const inspect=async label=>{
        const {problems,...layout}=await page.evaluate(dimensions);
        assert.deepEqual(problems,[],width+' '+label+' '+problems);
        return layout;
      };
      const click=selector=>page.evaluate(s=>document.querySelector(s).click(),selector);
      const measure=async mode=>{
        await click('[data-mode-choice='+mode+']');
        const geometry=await inspect(mode);
        for(const menu of ['surfer','location','gear','time']){
          await click('[data-menu='+menu+']');
          geometry[menu]=(await inspect(mode+' '+menu)).size;
          await click('#setupBack');
        }
        return geometry;
      };
      assert.deepEqual(await measure('break'),await measure('open'),width+' × '+height);
      console.log(width+' × '+height+' mode switch stable');
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
