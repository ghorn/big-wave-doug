// PW=/path/to/playwright-core node checks/portrait-switch.cjs [site-url]
const {site,runBrowser}=require('./browser.cjs');
const assert=require('node:assert/strict');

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

runBrowser(async browser=>{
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
        const climate=spot==='blacks'?'cold':spot==='hookipa'?'island':['third','crissy'].includes(spot)?'bay':'warm';
        // The home row draws one avatar. Visit Surfer to materialize the
        // seven other canvases, then compare every pixel with that outfit.
        const home=await page.locator('#previewSurfer canvas').evaluate(c=>c.toDataURL());
        await page.click('[data-menu=surfer]');
        assert.equal(await page.locator('#previewSurfer canvas').evaluate(c=>c.toDataURL()),home);
        const cards=await page.evaluate(readPortraits);
        assert.equal(cards.length,8);
        reference[climate]??=cards;
        // A climate painted second should match a fresh page starting
        // there, even if the same rider remains selected throughout.
        assert.deepEqual(cards,reference[climate],rider+' at '+spot+' has stale pixels');
        await page.click('#setupBack');
        if(process.env.CAPTURES&&step<3)await page.screenshot({path:process.env.CAPTURES+'/outfit-'+rider+'-'+step+'-'+spot+'.jpg'});
      }
      console.log(rider,route.join(' → '),'preview and all eight portraits match');
      await page.close();
    }
    reference.cold.forEach((data,i)=>assert.notDeepEqual(data,reference.warm[i],'unchanged outfit '+i));
    reference.bay.forEach((data,i)=>assert.notDeepEqual(data,reference.island[i],'unchanged Bay suit '+i));
    for(let i=0;i<5;i++)assert.notDeepEqual(reference.warm[i],reference.island[i],'unchanged wing equipment '+i);
    for(let i=5;i<8;i++)assert.deepEqual(reference.warm[i],reference.island[i],'changed locked gear '+i);
    assert.deepEqual(errors,[]);
});
