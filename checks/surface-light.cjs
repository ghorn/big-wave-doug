// Run against a local game server. Test the shipping GLSL directly, with
// the camera, geometry, sky and spray held out of the phase comparison.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PW||'playwright-core');
const site=process.argv[2]||'http://127.0.0.1:8538/';
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader','--use-angle=metal']});
  try{
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    const url=new URL('surface-check.html',site).href;
    await page.route(url,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Water check</title>'}));
    await page.goto(url);
    const result=await page.evaluate(async()=>{
      const T=await import('./vendor/three.module.min.js');
      const {oceanNoise}=await import('./sea.js');
      const {surfaceLight,surfaceTile,movingSkin}=await import('./surface-light.js');
      const renderer=new T.WebGLRenderer(),W=192,H=96;
      renderer.setSize(W,H,false);
      const scene=new T.Scene(),camera=new T.Camera();
      const uniforms={skinTile:{value:surfaceTile(oceanNoise())},clock:{value:0},side:{value:1}};
      const material=new T.ShaderMaterial({
        uniforms,
        vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader:surfaceLight+movingSkin+`
          uniform float clock,side;
          void main(){
            vec2 q=gl_FragCoord.xy;
            float a=q.x*.033;
            vec3 n=side*normalize(vec3(sin(q.y*.11),cos(a),sin(a)));
            vec3 w=planeWeights(n);
            vec3 p=vec3(q*.031,sin(a)*2.);
            vec3 v=vec3(0.,-q.y*.15,q.y*.11);
            Skin s=traceSkin(p,n,w,v,smoothstep(20.,70.,q.y),clock);
            bool valid=abs(dot(n,s.gradient))<.00001 && abs(w.x+w.y+w.z-1.)<.00001
              && waterFresnel(0.)>.999 && abs(waterFresnel(1.)-.0204)<.00001;
            gl_FragColor=vec4(s.air,.5+.45*s.gradient.z,valid?1.:0.);
          }`
      });
      const mesh=new T.Mesh(new T.PlaneGeometry(2,2),material);
      mesh.frustumCulled=false;scene.add(mesh);
      const gl=renderer.getContext();
      function sample(clock,side=1){
        uniforms.clock.value=clock;uniforms.side.value=side;
        renderer.render(scene,camera);
        const pixels=new Uint8Array(W*H*4);
        gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255)throw Error('Invalid water basis');
        return pixels;
      }
      function diff(a,b){
        let total=0;
        for(let i=0;i<a.length;i++)total+=Math.abs(a[i]-b[i]);
        return total/(W*H*3);
      }
      const resets=[-.42,0,.42,.84,1.26].map(t=>diff(sample(t-1e-5),sample(t+1e-5)));
      return {resets,reverse:diff(sample(.28),sample(.28,-1)),moving:diff(sample(.28),sample(.30)),error:gl.getError()};
    });
    console.log(result);
    assert.deepEqual(errors,[]);
    assert.equal(result.error,0);
    assert(result.moving>1,'Advection should move the pattern');
    assert(result.reverse<.01,'Viewing the same surface from inside must preserve its coordinates');
    assert(Math.max(...result.resets)<.25,'Phase resets must not pop');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
