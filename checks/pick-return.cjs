// PW=/path/to/playwright-core node checks/pick-return.cjs [site-url]
const {site,runBrowser,ridePage}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function run(browser,touch){
  const page=await ridePage(browser,touch,touch?{width:568,height:320}:undefined);
  const errors=[],key=page.keyboard;
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));
  const click=sel=>touch?page.tap(sel):page.click(sel);
  const group=name=>'[data-menu='+name+']';
  const pick=async(name,card)=>{
    await click(group(name));await click(card);
    assert(await page.isVisible('#breaks[open][data-page=setup] #setupHome'));
    assert(!await page.isVisible('#setupBack'));
  };
  const selected=async(name,value)=>assert.equal(await page.textContent(group(name)+' strong'),value);
  const focus=async selector=>assert(await page.locator(selector+':focus').count(),selector+' should have focus');
  const saved=()=>page.evaluate(()=>[localStorage.getItem('doug.surfer'),localStorage.getItem('doug.break')]);
  await page.goto(new URL('?trace',site).href);
  await page.waitForFunction(()=>Array.isArray(window.dougTrace));
  const initial=await saved();
  await click('#openSetup');
  await pick('surfer','[data-rider="3"]');
  await focus(group('surfer'));
  assert(!await page.isVisible('#confirmBreak'));
  await pick('surfer','[data-rider="7"]');
  await selected('surfer','Savannah');
  assert(!await page.isVisible(group('gear')));
  await click('[data-mode-choice=open]');await pick('location','[data-site=third]');
  await selected('location','3rd Ave');
  await selected('surfer','Savannah');
  assert(!await page.isVisible(group('gear')));
  assert(await page.isVisible(group('weather')));
  await pick('surfer','[data-rider="2"]');
  await selected('surfer','Fabriel');
  assert(await page.isVisible(group('gear')));
  await click('[data-mode-choice=break]');await pick('location','[data-site=nazare]');
  await selected('surfer','Fabriel');
  await selected('location','Nazaré');await focus('#confirmBreak');
  assert(!await page.isVisible(group('weather')));
  assert.deepEqual(await saved(),initial);
  await click('#cancelBreak');assert.deepEqual(await saved(),initial);
  if(!touch){
    await key.press('b');
    for(const k of ['ArrowRight','ArrowRight','ArrowLeft','ArrowLeft']){
      await key.press(k);await focus('.breakCard[aria-pressed=true]');
    }
    await page.focus('[data-site=pipeline]');await key.press('NumpadEnter');
    assert.equal(await page.textContent('#breakName'),'Pipeline');
    await focus('#start');
    await key.press('s');await key.press('ArrowLeft');await focus('[data-rider="2"]');
    await key.press('Space');await focus('#confirmBreak');await key.press('Enter');
    assert.equal(await page.textContent('#surferName'),'Fabriel');
    await focus('#start');
  }
  assert.equal(await page.getAttribute('body','data-mode'),'ready');
  async function abandonRideEdit(){
    assert.equal(await page.textContent('#rideName'),'Launch');
    assert(!await page.isVisible('#cancelBreak'));
    const before=await saved();
    await key.press('Escape');
    assert.deepEqual(await saved(),before);
  }
  await click('#start');await click('#rideSetup');
  await click('[data-mode-choice=open]');await pick('location','[data-site=crissy]');await selected('location','Crissy Field');
  await abandonRideEdit();
  assert.equal(await page.getAttribute('body','data-mode'),'play');
  await click('#pause');await click('#changeSetup');
  await pick('surfer','[data-rider="6"]');await selected('surfer','Eleanor');
  await abandonRideEdit();
  assert(await page.isVisible('#sheet[open] #continue'));
  await click('#continue');assert.equal(await page.getAttribute('body','data-mode'),'play');
  await page.close();assert.deepEqual(errors,[]);
  console.log(touch?'Touch':'Keyboard and mouse','title, HUD and pause returns passed');
}
runBrowser(async browser=>{
  for(const touch of [false,true])await run(browser,touch);
},{mute:false});
