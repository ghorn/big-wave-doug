// Measure optical distance through foam before meeting the opaque wave.
// A plane has a known eye-space intersection, including off-axis views.
const {site,runBrowser,ridePage,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function probe(base){
  const T=await import(new URL('vendor/three.module.min.js',base));
  const {rollerDepth,visiblePlume}=await import(new URL('roller-depth.js',base));
  const renderer=new T.WebGLRenderer({antialias:false});
  const gl=renderer.getContext(),pixel=new Uint8Array(4);
  const plane=new T.PlaneGeometry(200,200),water=new T.Mesh(plane),uniforms={};
  const depth=rollerDepth(water,uniforms);
  const screen=new T.WebGLRenderTarget(1,1);
  const scene=new T.Scene();
  const fog=new T.Mesh(new T.PlaneGeometry(200,200),new T.ShaderMaterial({
    uniforms,
    vertexShader:'varying vec3 eye;void main(){vec4 p=modelViewMatrix*vec4(position,1.);eye=p.xyz;gl_Position=projectionMatrix*p;}',
    fragmentShader:visiblePlume+'varying vec3 eye;void main(){float p=exposedPath(length(eye),1.);gl_FragColor=vec4(p,0.,0.,1.);}'
  }));
  scene.add(fog);
  const samples=[];
  let max=0;
  for(const [w,h,near,fov,z] of [[345,191,.06,64,6],[873,403,.03,71,2],[1633,1043,.07,55,11],[341,700,.04,48,1]]){
    renderer.setSize(w,h);
    screen.setSize(w,h);
    const camera=new T.PerspectiveCamera(fov,w/h,near,1100);
    fog.position.z=-z;
    for(const gap of [-.12,0,.2,.6,2,Infinity,null]){
      plane.translate(0,0,-z-(Number.isFinite(gap)?gap:0)-plane.attributes.position.getZ(0));
      // With no ocean between viewer and horizon, read clear depth.
      if(gap===Infinity)plane.translate(0,0,-1500);
      renderer.setRenderTarget(screen);
      depth(renderer,camera,gap!==null);
      if(renderer.getRenderTarget()!==screen)throw Error('lost render target');
      renderer.render(scene,camera);
      for(const u of [.5,.84]){
        const x=Math.floor(w*u),y=Math.floor(h/2);
        renderer.readRenderTargetPixels(screen,x,y,1,1,pixel);
        const q=new T.Vector3((x+.5)*2/w-1,(y+.5)*2/h-1,0).unproject(camera);
        const p=gap===null?1:Math.max(0,Math.min(1,gap*q.length()/(-q.z)));
        max=Math.max(max,Math.abs(pixel[0]/255-p));
        samples.push(pixel[0]);
      }
      if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');
    }
  }
  renderer.dispose();
  return {max,samples};
}
runBrowser(async browser=>{
  const page=await ridePage(browser,false),errors=browserErrors(page);
  await page.goto(site+'native.js');
  const result=await page.evaluate(probe,site);
  console.log(result);
  assert.deepEqual(errors,[]);
  assert(result.samples.length===56&&result.max<.006);
});
