// Companion to outcomes.cjs. Keep the historical exact-timing assertion
// there. Here sample several lines around it and require real coverage of
// each physical outcome. The original launch and bail are also mandatory.
const {initialSetup,site,runBrowser,manualClock,waitForTrace,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
runBrowser(async browser=>{
  const seen=new Set(),titles=new Set();
  for(const [ticks,action] of [[90,'stay'],[95,'stay'],[100,'stay'],[105,'stay'],[120,'clear'],[120,'bail']]){
    const page=await browser.newPage({viewport:{width:960,height:552}});
    const errors=browserErrors(page),key=page.keyboard;
    const tick=await manualClock(page,{maxTicks:24,leadMs:250});
    // This fixed-tick path starts at the original Quick station.
    await initialSetup(page,{spot:'wedge',gear:'surf',launch:'paddle'});
    await page.goto(site+'?trace&spot=wedge&surfer=Uncle%20Doug');
    await waitForTrace(page,40);
    await tick(48);await key.press('Enter');await key.down('ArrowUp');
    await tick(618);await key.press('Space');await tick(245);
    await key.down('ArrowLeft');await key.down('ArrowDown');await tick(ticks);
    await key.up('ArrowLeft');await key.up('ArrowDown');
    const split=await page.evaluate(()=>{
      let state=dougTrace.at(-1);
      for(let i=0;i<150&&!state.end&&!state.completedAt;i++)state=step(state.distance<58?21:1);
      return state;
    });
    assert(split.completedAt&&split.distance>=60&&!split.win&&!split.end);
    if(action==='bail'){
      await key.down('Space');await tick(48);await key.up('Space');
    }else if(action==='clear'){
      await page.evaluate(()=>{for(let i=0;i<120&&dougTrace.at(-1).distance<62;i++)step(1)});
      await key.up('ArrowUp');await key.down('ArrowLeft');
      const air=await page.evaluate(()=>{
        for(let i=0;i<390&&!dougTrace.at(-1).end&&!dougTrace.at(-1).win;i++)step(1);
        return dougTrace.at(-1);
      });
      assert(air.win?.kind==='launch'&&air.win.clearance>0&&!air.end);
      await key.up('ArrowLeft');
    }else{
      await key.up('ArrowUp');await key.down('ArrowDown');
    }
    const result=await page.evaluate(()=>{
      for(let i=0;i<180&&!dougTrace.at(-1).end;i++)step(16);
      const last=dougTrace.at(-1);
      const premature=dougTrace.some(s=>s.win&&(!s.completedAt||s.win.t<s.completedAt));
      const lost=dougTrace.some(s=>s.win&&s.win.kind!==last.win?.kind);
      // posture() samples the end of the PREVIOUS heave integration.
      // Trace records the trim just applied and the next pressure limit.
      const outOfRange=dougTrace.some((s,i,a)=>Math.abs(s.railTrim)>(i?a[i-1].railLimit:0)+1e-10);
      let cue=null;
      for(let i=0;i<200&&document.body.dataset.mode==='fall';i++){
        step(24);
        const layer=document.getElementById('verdict');
        if(!cue&&!layer.hidden){
          const {age,hit,contact,under,depth}=dougFallTrace.at(-1);
          cue={age,hit,contact,under,depth,word:layer.textContent.trim()};
        }
      }
      const reset=document.getElementById('verdict').hidden;
      return {cue,reset,cause:last.cause,win:last.win,split:last.completedAt,mode:document.body.dataset.mode,
        reason:reading.textContent,events:aftermath.textContent,premature,lost,outOfRange};
    });
    const {cause,win,reason,events}=result;
    console.log(ticks,action,result.split,cause?.kind,cause?.value,win?.kind,reason,events);
    const cue=result.cue;
    assert(result.reset);
    if(cue){
      assert(cue?.under&&cue.depth>0&&cue.contact>0);
      assert(cue.hit?cue.age-cue.hit>=.78:cue.age-cue.contact>3);
      assert.equal(cue.word,cause.kind==='impact'?'Slammed':action==='bail'?'Bailed':'Crushed');
      titles.add(win?.kind||cause.kind);
    }
    assert.equal(result.split,split.completedAt);
    assert(!result.premature&&!result.lost&&!result.outOfRange);
    assert.equal(result.mode,'end');
    assert.equal(/beat The Wedge/i.test(events),action!=='stay');
    if(action==='stay'){
      assert(!win&&['impact','closeout'].includes(cause.kind));
      if(cause.kind==='closeout')assert(cause.value>0&&/closeout/i.test(reason));
      if(cause.kind==='impact')assert(cause.value>=cause.limit&&/hard landing/i.test(reason));
      seen.add(cause.kind);
    }else if(action==='clear'){
      assert(win?.kind==='launch'&&cause.kind==='impact'&&win.t<cause.t);
      assert(cause.value>=cause.limit&&/hard landing/i.test(reason));
    }else assert(win?.kind==='bail'&&cause.kind==='bail'&&/jumped clear/i.test(reason));
    assert.deepEqual(errors,[]);
    await page.close();
  }
  for(const key of ['launch','bail','closeout'])assert(titles.has(key),'No late '+key+' title');
  assert(seen.has('closeout')&&seen.has('impact'),'Exercise both trapped and failed landing trajectories');
});
