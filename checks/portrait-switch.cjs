// PW=/path/to/playwright-core node checks/portrait-switch.cjs [site-url]
const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
const site=process.argv[2]||'http://127.0.0.1:8538/';

// Compare all RGBA pixels, including antialiased edges. A preview painted
// over the previous outfit would leave pixels outside the new silhouette.
async function readPortraits(){
  const read=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  const preview=read(document.querySelector('#previewSurfer canvas'));
  const cards=[...document.querySelectorAll('[data-rider]')];
  return Promise.all(cards.map(async card=>{
    const name=card.querySelector('strong').textContent;
    const data=read(card.querySelector('canvas'));
    if(!data.some(v=>v))throw new Error('Empty portrait '+name);
    if(card.matches('[aria-pressed=true]')&&(data.length!==preview.length||data.some((v,i)=>v!==preview[i])))
      throw new Error('Setup preview differs from selected card '+name);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256',data))];
  }));
}

(async()=>{
  const browser=await chromium.launch({headless:true,args:['--mute-audio','--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
  try{
    const errors=[];
    const reference={};
    for(const [rider,route] of [
      ['Fabriel',['blacks','teahupoo','blacks','pipeline','jaws','blacks']],
      ['Elsa',['hookipa','crissy','hookipa','third','crissy']]
    ]){
      const page=await browser.newPage({viewport:{width:1180,height:720}});
      page.setDefaultTimeout(12000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(site+'?spot='+route[0]+'&surfer='+rider);
      await page.click('#openSetup');
      for(const [step,spot] of route.entries()){
        if(step){
          await page.click('[data-menu=location]');
          await page.click('[data-site='+spot+']');
        }
        assert.equal(await page.textContent('[data-menu=surfer] strong'),rider);
        assert.equal(await page.textContent('[data-rider][aria-pressed=true] strong'),rider);
        assert.equal(await page.getAttribute('[data-site][aria-pressed=true]','data-site'),spot);
        const climate=['blacks','third','crissy'].includes(spot)?'cold':'warm';
        const cards=await page.evaluate(readPortraits);
        assert.equal(cards.length,8);
        reference[climate]??=cards;
        // A climate painted second should match a fresh page starting
        // there, even if the same rider remains selected throughout.
        assert.deepEqual(cards,reference[climate],rider+' at '+spot+' has stale pixels');
        if(process.env.CAPTURES&&step<3)await page.screenshot({path:process.env.CAPTURES+'/outfit-'+rider+'-'+step+'-'+spot+'.jpg'});
      }
      console.log(rider,route.join(' → '),'preview and all eight portraits match');
      await page.close();
    }
    reference.cold.forEach((data,i)=>assert.notDeepEqual(data,reference.warm[i],'unchanged outfit '+i));
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
