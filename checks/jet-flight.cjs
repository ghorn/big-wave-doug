// Transform feedback compares actual WebGL2 per-drop values with the
// retained f64 reference. No pixel matching or visibility heuristics.
const {site,runBrowser,ridePage,browserErrors}=require('./browser.cjs');
const assert=require('node:assert/strict');
async function compare(base){
  const mod=name=>import(new URL(name+'.js',base));
  const [{wasm:w},{swell},{breaks,setBreak},{makeFoam},{sprayState,prepareSources},{plunge},
    {makeFlight,flightShader}]=await Promise.all(['native','swell','breaks','foam','spray-state','plunge','jet-flight'].map(mod));
  const {g,step,bindings}=makeFlight();
  const gl=document.createElement('canvas').getContext('webgl2');
  const program=gl.createProgram();
  function compile(type,src){
    const obj=gl.createShader(type);
    gl.shaderSource(obj,'#version 300 es\nprecision highp float;precision highp int;\n'+src);
    gl.compileShader(obj);
    if(!gl.getShaderParameter(obj,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(obj));
    gl.attachShader(program,obj);
  }
  compile(gl.VERTEX_SHADER,flightShader+`
    out vec3 center,v;
    out vec4 f;
    void main(){
      if(!dropFlight(center,v,f)){center=v=vec3(0.);f=vec4(0.);}
      gl_Position=vec4(0.,0.,0.,1.);
    }`);
  compile(gl.FRAGMENT_SHADER,'out vec4 rgb; void main(){rgb=vec4(0.);}');
  gl.transformFeedbackVaryings(program,['center','v','f'],gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const location=name=>gl.getUniformLocation(program,name);
  gl.uniform1i(location('jetBed'),0);
  const per=w.fragments_per_launch(),capacity=w.fragments_capacity();
  gl.uniform1f(location('dropCount'),per);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  const a=gl.getAttribLocation(program,'skipAhead');
  gl.bufferData(gl.ARRAY_BUFFER,g.attributes.skipAhead.array,gl.STATIC_DRAW);
  gl.vertexAttribIPointer(a,2,gl.UNSIGNED_INT,0,0);
  gl.enableVertexAttribArray(a);
  const data=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,data);
  for(const name of ['launch','velocityMass','dispersion','seedPair']){
    const attr=g.attributes[name],b=gl.getAttribLocation(program,name);
    gl.vertexAttribPointer(b,attr.itemSize,gl.FLOAT,false,4*attr.data.stride,4*attr.offset);
    gl.enableVertexAttribArray(b);
    gl.vertexAttribDivisor(b,1);
  }
  const out=new Float32Array(capacity*10),target=gl.createBuffer();
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,target);
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,out.byteLength,gl.STREAM_READ);
  gl.enable(gl.RASTERIZER_DISCARD);
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  for(const m of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,m,gl.NEAREST);
  const floats=(p,n)=>new Float32Array(w.memory.buffer,p,capacity*n);
  const xyz=floats(w.fragments_xyz(),3),v=floats(w.fragments_velocity(),3),tint=floats(w.fragments_tint(),4);
  const history=new Float64Array(w.memory.buffer,w.fragments_source(),39);
  let checked=0,packets=0,released=0,compared=0,unmatched=0,largestMiss=0,prior=null;
  let peak={position:0,velocity:0,size:0,opacity:0,tint:0,mist:0};
  for(const b of breaks.filter(s=>['teahupoo','wedge','pipeline','mavericks','blacks'].includes(s.id))){
    setBreak(b.index);
    const {prepare,region}=makeFoam();
    for(const t of [2.5,5,8.65,10,14,3,8.65,7.1,12.9]){
      const wave=swell(t,-swell(t,0).pocket-6),water=plunge(wave),f=water.mesh;
      prepare(wave);sprayState(wave);prepareSources(water);
      w.sea_build(wave.t,wave.developed,false,region.meshPtr,region.offset,f.a,f.b,f.leftA,f.leftB,f.nx,f.f,0,0,0,0);
      for(let i=0;i<13;i++){
        const p=swell(t-i/25,wave.travel);
        history.set([p.pocket,p.height,p.developed],3*i);
      }
      const wx=5*Math.sin(t),wz=-7-4*Math.cos(t);
      const n=w.fragments_step(wx,wz),launches=step(wx,wz);
      ++checked;packets+=launches;released+=n;
      if(!launches){if(n)throw Error('skipped releases');continue;}
      gl.uniform2f(location('jetAir'),wx,wz);
      gl.bufferData(gl.ARRAY_BUFFER,g.attributes.launch.data.array,gl.DYNAMIC_DRAW);
      const {width,height,data:raster}=bindings.jetBed.value.image;
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB32F,width,height,0,gl.RGB,gl.FLOAT,raster);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArraysInstanced(gl.POINTS,0,per,launches);
      gl.endTransformFeedback();
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER,0,out,0,10*per*launches);
      const err=gl.getError();if(err)throw Error('WebGL '+err);
      const active=[];
      for(let k=0;k<10*per*launches;k+=10){
        for(let j=k;j<k+10;j++)if(!Number.isFinite(out[j]))throw Error('nonfinite');
        if(out[k+7])active.push(k);
      }
      // The only legitimate membership difference is a value rounded
      // across the .008 alpha cutoff. Match by the generated tint seed.
      let j=0,i=0;
      while(i<n||j<active.length){
        const k=active[j],id=tint[4*i+2];
        if(i>=n||j>=active.length||id!==out[k+8]){
          unmatched++;
          if(i>=n||(j+1<active.length&&id===out[active[j+1]+8])){
            largestMiss=Math.max(largestMiss,out[k+7]);j++;
          }else{largestMiss=Math.max(largestMiss,tint[4*i+1]);i++;}
          continue;
        }
        for(let q=0;q<3;q++){
          peak.position=Math.max(peak.position,Math.abs(out[k+q]-xyz[3*i+q]));
          peak.velocity=Math.max(peak.velocity,Math.abs(out[k+3+q]-v[3*i+q]));
        }
        for(const [q,key] of ['size','opacity','tint','mist'].entries())
          peak[key]=Math.max(peak[key],Math.abs(out[k+6+q]-tint[4*i+q]));
        ++i;++j;++compared;
      }
      prior=b.id;
    }
  }
  return {checked,packets,released,compared,unmatched,largestMiss,peak,last:prior};
}
runBrowser(async browser=>{
  const page=await ridePage(browser,false),errors=browserErrors(page);
  await page.goto(site+'native.js');
  const result=await page.evaluate(compare,site);
  console.log(JSON.stringify(result,null,2));
  assert.deepEqual(errors,[]);
  assert(result.checked>=45&&result.compared>10000);
  assert(result.peak.position<.0001&&result.peak.velocity<.0001);
  assert(result.peak.opacity<.001&&result.peak.size<1e-6);
  assert(result.peak.tint===0&&result.peak.mist===0);
  assert(result.unmatched<result.compared*.0001&&result.largestMiss<.009);
});
