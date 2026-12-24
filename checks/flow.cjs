const {chromium}=require(process.env.PW||'playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal','--ignore-gpu-blocklist']});
 try{
  const page=await browser.newPage({viewport:{width:1100,height:700}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.route('**/flow.html*',route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><style>body{margin:0}</style><canvas></canvas>'}));
  await page.goto('http://127.0.0.1:'+(process.env.PORT||8538)+'/flow.html?timings');
  await page.evaluate(async()=>{
    const [{display},{makePilotRide,autopilot},{locals},{breaks,setBreak},{physics},{nextFrame}]=await Promise.all(['display','pilot','lineup','breaks','draft','native'].map(x=>import('./'+x+'.js')));
    const {surfaceComponent,proximity,arrowLength}=await import('./velocity-field.js');
    const {Vector3}=await import('./vendor/three.module.min.js');
    const u=new Vector3(3,4,5),n=new Vector3(.6,.8,0);
    const tangent=surfaceComponent(u,n,new Vector3());
    if(Math.abs(tangent.dot(n))>1e-9||Math.abs(tangent.length()-5)>1e-8||!u.equals(new Vector3(3,4,5)))throw Error('tangent projection');
    for(let i=1;i<=500;i++){
      const d=i/100,delta=proximity(d)-proximity(d-.01);
      if(delta< -1e-9||delta>.007||arrowLength(d)<=arrowLength(d-.01))throw Error('fade or length');
    }
    if(proximity(.5)!==0||proximity(3)!==1)throw Error('fade bounds');
    const canvas=document.querySelector('canvas');
    const view=display(canvas);
    window.testCurrent=async current=>{
      const {makeRide}=await import('./ride.js');
      const {knot}=await import('./conditions.js');
      setBreak(breaks.findIndex(b=>b.id==='crissy'));
      const s=makeRide(false,locals[3]);
      s.weather={...s.weather,waves:0,wind:0,current};
      s.position.set(290.1,0,-164.3);
      s.velocity.set(-6,0,3);s.elapsed=17;
      view.setFlowVisible(true);view.draw(s,0,1/60);
      const f=view.scene.getObjectByName('Surface velocity');
      const a=f.instanceMatrix.array;
      if(f.visible!==!!current || !!f.count!==!!current)throw Error('stationary water test');
      for(let i=0;i<f.count*16;i+=16){
        const length=Math.sign(current)*(2.35*Math.abs(knot*current)/(4+Math.abs(knot*current)));
        if(Math.abs(a[i]-length)>1e-5 || a[i+1] || a[i+2])throw Error('wrong current vector '+[a[i],a[i+1],a[i+2]]);
      }
      return f.count;
    }
    window.check=id=>{
      setBreak(breaks.findIndex(b=>b.id===id));
      let s=makePilotRide(locals[3]);
      const test=makePilotRide(locals[3]);
      const field=()=>view.scene.getObjectByName('Surface velocity');
      view.setFlowVisible(false);view.draw(s,0,1/60);
      if(field()?.visible)throw Error('visible before enabling');
      view.setFlowVisible(true);
      for(let i=0;i<9;i++){
        for(let j=0;j<5&&!s.end;j++){autopilot(s,1/120);autopilot(test,1/120)}
        const snap=physics.slice();
        view.draw(s,0,1/60);nextFrame();
        if(!snap.every((n,i)=>Object.is(physics[i],n)))throw Error('modified physics scratch '+id);
        if(!s.position.equals(test.position)||!s.velocity.equals(test.velocity)||s.turn!==test.turn)throw Error('divergent ride '+id);
      }
      const arrows=field();
      if(!arrows?.visible||arrows.count===0||!arrows.instanceMatrix.array.every(Number.isFinite))throw Error('bad arrows '+id);
      const onCalls=view.renderer.info.render.calls;
      view.setFlowVisible(false);
      view.renderer.render(view.scene,view.camera);
      const addedCalls=onCalls-view.renderer.info.render.calls;
      if(addedCalls!==1)throw Error('unexpected draw count '+addedCalls);
      view.setFlowVisible(true);view.draw(s,0,1/60);
      view.setFlowVisible(false);
      if(arrows.visible)throw Error('still on');
      let segments=0;
      for(const surface of [true,false])for(const lines of [false,true]){
        const snap=physics.slice();
        view.setFlowVisible(true,{surface,lines});view.draw(s,0,1/60);nextFrame();
        const style=arrows.geometry.getAttribute('appearance');
        if(!snap.every((n,i)=>Object.is(physics[i],n))||!s.position.equals(test.position)||!s.velocity.equals(test.velocity))throw Error('mode altered physics '+id);
        if(!arrows.count||!arrows.instanceMatrix.array.every(Number.isFinite)||!arrows.instanceColor.array.every(Number.isFinite))throw Error('invalid stream geometry '+id);
        segments=0;
        for(let i=0;i<arrows.count;i++){
          if(style.getZ(i))segments++;
          if(!(style.getX(i)>=0&&style.getY(i)<=.77))throw Error('bad alpha');
        }
        if(lines!==!!segments)throw Error('incorrect stream count '+[id,segments]);
      }
      const stats=window.dougTimings.report()['water.velocity'];window.dougTimings.reset();
      return {count:arrows.count,segments,ms:stats.perCall,hand:canvas.style.transform,addedCalls};
    }
  });
  for(const id of ['blacks','crissy','mavericks','nazare','wedge','teahupoo','jaws','third','hookipa','swamis','pipeline']){
    console.log(id,await page.evaluate(id=>check(id),id));
    assert.deepEqual(errors,[]);
    if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/flow-'+id+'.jpg',quality:94});
  }
  for(const current of [0,.1,-1,3]){
    console.log('current (kn)',current,await page.evaluate(c=>testCurrent(c),current));
    assert.deepEqual(errors,[]);
    if(process.env.CAPTURES)await page.screenshot({path:process.env.CAPTURES+'/flow-current-'+current+'.jpg',quality:94});
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
